// HeartLink: the single owner of the Bluetooth connection to a chest strap.
//
// Rules this controller enforces (each one fixes a failure seen in the field):
//  1. ONE connection loop at a time. A disconnect that happens while a setup is
//     in flight is handled by that loop; it never spawns a second retry chain.
//  2. ONE GATT operation at a time, through one queue (see gattLink.ts).
//  3. The gattserverdisconnected listener is attached once per device.
//  4. Heart rate + RR come first and survive anything raw ECG does. If the link
//     keeps dropping while raw ECG/ACC is being started, the strap is
//     reconnected with those streams switched off instead of looping forever.
//  5. Teardown never writes to the strap; the link is simply closed.
//  6. A strap that was up and drops out is looked for until it is back: a few
//     quick tries, then a slow one every few seconds, for as long as a recording
//     runs and otherwise for `keepLookingMs`. Only a first connect gives up fast.

import { GattQueue, LinkLostError, LinkSession } from './gattLink.ts';
import { PolarPmdClient } from './polarPmd.ts';
import type { PolarAccSample, PolarEcgSample, PolarPmdStats } from './polarPmd.ts';

export const HR_SERVICE_UUID = 'heart_rate';
export const HR_MEASUREMENT_CHAR = 'heart_rate_measurement';

export type HeartLinkState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

export interface HeartLinkStatus {
  state: HeartLinkState;
  /** Plain-language note for the user, or null when all is well. */
  message: string | null;
  deviceName: string;
  /** What the raw streams are allowed to do on this connection. */
  rawMode: 'full' | 'ecg-only' | 'hr-only';
}

export interface HeartLinkCallbacks {
  onHeartRate: (event: any) => void;
  onEcgBatch: (samples: PolarEcgSample[]) => void;
  onAccBatch: (samples: PolarAccSample[]) => void;
  onPmdStats: (stats: PolarPmdStats | null) => void;
  onStatus: (status: HeartLinkStatus) => void;
}

export interface HeartLinkOptions {
  /** Delay before each retry, by retry index. */
  backoffMs?: number[];
  /** Pause between heart rate going live and raw-stream setup. */
  settleMs?: number;
  /** A drop this soon after raw streams start counts against the raw streams. */
  rawProbationMs?: number;
  connectTimeoutMs?: number;
  opTimeoutMs?: number;
  /** Pause after closing an old GATT link before starting a fresh connect. */
  disconnectSettleMs?: number;
  /** Give up when the link drops this many times inside `flapWindowMs` (or slow down if it must go on). */
  maxFlaps?: number;
  flapWindowMs?: number;
  /** After the quick retries, pause this long between looks for a strap that was up before. */
  lookEveryMs?: number;
  /** How long to look for it when `mustKeepLooking` does not ask for more. */
  keepLookingMs?: number;
  /** True while the person would lose something if the search ended, such as a running recording. */
  mustKeepLooking?: () => boolean;
}

const DEFAULTS: Required<HeartLinkOptions> = {
  backoffMs: [1000, 2000, 4000, 8000, 8000],
  settleMs: 400,
  rawProbationMs: 10000,
  connectTimeoutMs: 20000,
  opTimeoutMs: 15000,
  disconnectSettleMs: 250,
  maxFlaps: 8,
  flapWindowMs: 120000,
  lookEveryMs: 12000,
  keepLookingMs: 20 * 60_000,
  mustKeepLooking: () => false
};

const GAVE_UP = 'Sensor disconnected. Check the strap is worn and moist, then tap Connect.';
const FLAPPING = 'The sensor keeps disconnecting. Check the strap is snug and moist, then tap Connect.';
const LOOKING = 'The strap dropped out. It reconnects by itself as soon as it is snug, moist and in reach.';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export class HeartLink {
  private cb: HeartLinkCallbacks;
  private opt: Required<HeartLinkOptions>;
  private queue = new GattQueue();
  private listening = new WeakSet<object>();

  private device: any = null;
  /** Bumped on every user connect/disconnect; stale loops see it and stop. */
  private token = 0;
  private loop: Promise<void> | null = null;
  private session: LinkSession | null = null;
  /** Active graceful-disconnect session, killed immediately if the user reconnects. */
  private goodbyeSession: LinkSession | null = null;
  private serverRef: any = null;
  private hrServiceRef: any = null;
  private hrChar: any = null;
  private pmd: PolarPmdClient | null = null;

  private state: HeartLinkState = 'idle';
  private message: string | null = null;
  /** The running loop looks for a strap that was up before. */
  private isLooking = false;
  /** Link drops blamed on raw-stream setup (ECG side / ACC side). */
  private rawStrikes = 0;
  private accStrikes = 0;
  private rawStartedAt = 0;
  private rawPhaseAtStart = '';
  private dropTimes: number[] = [];
  private firmware: string | null = null;

  constructor(callbacks: HeartLinkCallbacks, options: HeartLinkOptions = {}) {
    this.cb = callbacks;
    this.opt = { ...DEFAULTS, ...options };
  }

  private readonly hrListener = (event: any) => this.cb.onHeartRate(event);

  getState(): HeartLinkState {
    return this.state;
  }

  getDevice(): any {
    return this.device;
  }

  private rawMode(): HeartLinkStatus['rawMode'] {
    if (this.rawStrikes >= 2) return 'hr-only';
    if (this.accStrikes >= 1) return 'ecg-only';
    return 'full';
  }

  private emit(state: HeartLinkState, message: string | null) {
    // Said once: a note the person dismissed must not come back with every try
    if (state === 'reconnecting' && this.state === state && this.message === message) return;
    this.state = state;
    this.message = message;
    this.cb.onStatus({
      state,
      message,
      deviceName: this.device?.name || 'BLE HRM',
      rawMode: this.rawMode()
    });
  }

  /**
   * User-initiated connect. Resolves when the strap is connected or the
   * attempts are exhausted (status callbacks carry the outcome). Calling it
   * again while it is already working on the same device is a no-op, except
   * during the slow search for a lost strap: then it tries at once.
   */
  connect(device: any): Promise<void> {
    if (this.loop && this.device === device && !this.isLooking) return this.loop;
    // Cancel any graceful goodbye still in progress so it cannot collide with the new link.
    if (this.goodbyeSession) {
      this.goodbyeSession.kill();
      this.goodbyeSession = null;
    }
    const hadConnectedGatt = Boolean(this.device?.gatt?.connected || device?.gatt?.connected);
    this.release();
    if (device?.gatt?.connected) {
      try {
        device.gatt.disconnect();
      } catch (e) {
        console.warn('[Bluetooth] Pre-connect disconnect error:', e);
      }
    }
    this.token++;
    this.device = device;
    this.rawStrikes = 0;
    this.accStrikes = 0;
    this.dropTimes = [];
    this.firmware = null;
    if (!this.listening.has(device)) {
      this.listening.add(device);
      device.addEventListener('gattserverdisconnected', () => this.onDisconnected(device));
    }
    return this.startLoop(device, false, hadConnectedGatt);
  }

  /**
   * User-initiated disconnect. Stops any retry, asks the strap to stop its raw
   * streams (it would otherwise keep them, and itself, running), then closes
   * the link.
   */
  disconnect() {
    this.token++;
    const session = this.session;
    const pmd = this.pmd;
    const device = this.device;
    if (session?.alive() && pmd && device?.gatt?.connected && !this.loop) {
      // Hand the live connection to a short goodbye; nothing else references it now.
      this.session = null;
      this.goodbyeSession = session;
      this.pmd = null;
      this.device = null;
      if (this.hrChar) {
        try {
          this.hrChar.removeEventListener('characteristicvaluechanged', this.hrListener);
        } catch {
          // Ignore
        }
        this.hrChar = null;
      }
      this.hrServiceRef = null;
      this.serverRef = null;
      this.rawStartedAt = 0;
      void pmd
        .stopStreams(session)
        .catch(() => {})
        .then(() => {
          if (this.goodbyeSession === session) this.goodbyeSession = null;
          session.kill();
          pmd.detach();
          // Skip the close if the user already reconnected to this strap.
          if (this.device !== device) {
            try {
              if (device.gatt?.connected) device.gatt.disconnect();
            } catch (e) {
              console.warn('[Bluetooth] Disconnect error:', e);
            }
          }
        });
    } else {
      if (this.goodbyeSession) {
        this.goodbyeSession.kill();
        this.goodbyeSession = null;
      }
      this.release();
      this.device = null;
    }
    this.cb.onPmdStats(null);
    this.emit('idle', null);
  }

  /** Drop every reference to the current connection and close the link. No GATT writes. */
  private release() {
    this.session?.kill();
    this.session = null;
    if (this.pmd) {
      if (this.pmd.firmware) this.firmware = this.pmd.firmware;
      this.pmd.detach();
      this.pmd = null;
    }
    if (this.hrChar) {
      try {
        this.hrChar.removeEventListener('characteristicvaluechanged', this.hrListener);
      } catch {
        // Ignore: characteristic may already be invalid
      }
      this.hrChar = null;
    }
    this.hrServiceRef = null;
    this.serverRef = null;
    this.rawStartedAt = 0;
    try {
      if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    } catch (e) {
      console.warn('[Bluetooth] Disconnect error:', e);
    }
  }

  private onDisconnected(device: any) {
    if (device !== this.device) return;
    // A late event for a link we already replaced: the device is connected again.
    if (device.gatt?.connected) return;
    const session = this.session;
    session?.kill();
    // A setup is in flight: its own loop notices the dead session and retries.
    if (this.loop) return;
    if (!session) return; // we closed the link ourselves

    // Unexpected drop of an established connection.
    console.warn('[Bluetooth] Link dropped while streaming');
    if (this.rawStartedAt && Date.now() - this.rawStartedAt < this.opt.rawProbationMs) {
      this.blameRaw(this.rawPhaseAtStart || 'pmd-streaming');
    }
    this.release();
    this.cb.onPmdStats(null);
    this.noteDrop();
    void this.startLoop(device, true);
  }

  private noteDrop() {
    this.dropTimes.push(Date.now());
  }

  private isFlapping(): boolean {
    const now = Date.now();
    this.dropTimes = this.dropTimes.filter(t => now - t < this.opt.flapWindowMs);
    return this.dropTimes.length >= this.opt.maxFlaps;
  }

  private blameRaw(phase: string) {
    if (phase === 'pmd-acc-start') this.accStrikes++;
    else this.rawStrikes++;
    console.warn(
      `[Bluetooth] Link dropped during ${phase}; raw mode is now ${this.rawMode()} ` +
        `(raw strikes ${this.rawStrikes}, motion strikes ${this.accStrikes})`
    );
  }

  private startLoop(device: any, isReconnect: boolean, settleBeforeFirstAttempt = false): Promise<void> {
    const token = this.token;
    this.isLooking = isReconnect;
    const loop = this.runLoop(device, token, isReconnect, settleBeforeFirstAttempt).finally(() => {
      if (this.loop === loop) this.loop = null;
    });
    this.loop = loop;
    return loop;
  }

  private async runLoop(
    device: any,
    token: number,
    isReconnect: boolean,
    settleBeforeFirstAttempt: boolean
  ): Promise<void> {
    const delays = this.opt.backoffMs;
    const maxAttempts = delays.length + 1;
    const lookUntil = isReconnect ? Date.now() + this.opt.keepLookingMs : 0;
    let reconnecting = isReconnect;
    let retries = 0;

    for (let attempt = 1; ; attempt++) {
      const flapping = this.isFlapping();
      const isQuick = attempt <= maxAttempts && !flapping;
      const mayGiveUp = !isReconnect || !this.opt.mustKeepLooking();
      if (mayGiveUp && (flapping || (!isQuick && Date.now() >= lookUntil))) {
        this.emit('failed', flapping ? FLAPPING : GAVE_UP);
        return;
      }
      if (reconnecting) {
        this.emit(
          'reconnecting',
          isReconnect ? LOOKING : `Sensor connection lost. Reconnecting (${attempt}/${maxAttempts})...`
        );
        await sleep(isQuick ? delays[Math.min(retries++, delays.length - 1)] : this.opt.lookEveryMs);
      } else {
        this.emit('connecting', null);
        if (attempt === 1 && settleBeforeFirstAttempt && this.opt.disconnectSettleMs > 0) {
          await sleep(this.opt.disconnectSettleMs);
        }
      }
      if (token !== this.token) return;

      const session = new LinkSession(this.queue, this.opt.opTimeoutMs);
      this.session = session;
      try {
        await this.setup(device, session);
        if (token !== this.token) return;
        return; // connected; later drops start a fresh loop via onDisconnected
      } catch (e: any) {
        if (token !== this.token) return;
        const phase = session.phase;
        const lost = e instanceof LinkLostError || !device.gatt?.connected;
        console.warn(`[Bluetooth] Attempt ${attempt} failed during ${phase}:`, e?.message || e);
        if (lost && phase.startsWith('pmd-')) this.blameRaw(phase);
        this.release();
        this.cb.onPmdStats(null);

        // The strap has no heart-rate service or the browser blocked it: retrying cannot help.
        if (!lost && (e?.name === 'NotFoundError' || e?.name === 'SecurityError')) {
          this.emit('failed', e?.message || 'This sensor does not offer heart rate over Bluetooth.');
          return;
        }
        this.noteDrop();
        reconnecting = true;
      }
    }
  }

  /** One connection attempt: link, heart rate, then (optionally) raw streams. */
  private async setup(device: any, session: LinkSession): Promise<void> {
    session.setPhase('gatt-connect');
    const server: any = await session.op(() => device.gatt.connect(), this.opt.connectTimeoutMs);
    this.serverRef = server;

    session.setPhase('hr-service');
    const service: any = await session.op(() => server.getPrimaryService(HR_SERVICE_UUID));
    this.hrServiceRef = service;
    const char: any = await session.op(() => service.getCharacteristic(HR_MEASUREMENT_CHAR));

    session.setPhase('hr-notify');
    this.hrChar = char;
    char.addEventListener('characteristicvaluechanged', this.hrListener);
    await session.op(() => char.startNotifications());

    // Heart rate + RR are live from here on.
    const mode = this.rawMode();
    // A strap that closes the link the moment a raw stream is requested is
    // refusing an unpaired host: Polar firmware 4.1.10+ requires the link to
    // be paired (encrypted), and a web page cannot start pairing itself.
    const hrOnlyNote =
      'Heart rate and RR are live. Raw ECG is off because the strap closed the link when it was requested' +
      (this.firmware ? ` (strap firmware ${this.firmware})` : '') +
      '. Newer Polar firmware needs the strap paired with this device first: add the Polar H10 in your ' +
      'system Bluetooth settings and accept the pairing request, then tap Connect.';
    this.emit('connected', mode === 'hr-only' ? hrOnlyNote : null);

    session.setPhase('settle');
    await session.wait(this.opt.settleMs);

    const pmd = new PolarPmdClient({
      onEcgBatch: this.cb.onEcgBatch,
      onAccBatch: this.cb.onAccBatch,
      onStatsUpdate: stats => {
        if (this.pmd === pmd) this.cb.onPmdStats(stats);
      }
    });
    this.pmd = pmd;
    let stats: PolarPmdStats | null = null;
    try {
      stats = await pmd.attach(server, device.name || 'BLE HRM', session, {
        ecg: mode !== 'hr-only',
        acc: mode === 'full'
      });
    } catch (e) {
      if (e instanceof LinkLostError || !session.alive()) throw e;
      // Raw streams are a bonus; a non-fatal error here must not take down heart rate.
      console.warn('[PolarPMD] attach failed, continuing with heart rate only:', e);
    }
    session.check();
    session.setPhase('streaming');
    if (stats?.ecgActive || stats?.accActive) {
      this.rawStartedAt = Date.now();
      // When both ECG and ACC are running, shed ACC first if combined bandwidth
      // drops the link so 130 Hz ECG can survive; blame ECG only when ACC is off.
      this.rawPhaseAtStart = stats.accActive ? 'pmd-acc-start' : 'pmd-ecg-start';
    }

    const isPolarPmdCapable =
      /polar/i.test(device.name || '') && !/polar\s+(h9|h7|oh1|verity)/i.test(device.name || '');
    let message: string | null = null;
    if (mode === 'hr-only') {
      message = hrOnlyNote;
    } else if (mode === 'ecg-only' && stats?.ecgActive) {
      message = 'Motion sensor kept dropping the link, so it is switched off. ECG and heart rate are live.';
    } else if (stats?.pmdMessage && (isPolarPmdCapable || stats.pmdStatus !== 'unavailable')) {
      // Only nag about degraded raw streams on PMD-capable Polar straps; H9/generic HRMs lack PMD.
      message = stats.pmdMessage;
    }
    this.emit('connected', message);
  }
}
