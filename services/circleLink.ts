/**
 * One heart circle for the whole app: who is in it, their live beats on this
 * device's clock, and how closely the hearts move together.
 *
 * Nothing is sent before create() or join() and nothing after leave(). The network
 * sits behind CircleTransport so tests can join two links in memory.
 */

import {
  CIRCLE_BACKFILL_BEATS,
  CIRCLE_MAX_BATCH,
  CIRCLE_MAX_GAP_MS,
  CIRCLE_RR_MAX_MS,
  CIRCLE_RR_MIN_MS,
  ClockEstimator,
  circleNow,
  cleanCircleName,
  createCircleCode,
  diffRrBuffer,
  parseBeatBatch,
  parseCircleCode,
  parseCircleRequest,
  parseClockReply,
  parseHeartState,
  type BeatBatch,
  type CircleRequest,
  type HeartSource,
  type HeartState
} from './circleProtocol.ts';
import { computeCircleSync, EMPTY_CIRCLE_SYNC, type CircleSync } from './circleSyncDsp.ts';
import { computeDyadicSync } from './dyadicSync.ts';
import { DYADIC_STALE_MS } from './dyadic_syncDsp.ts';
import { liveSessionGate } from './liveSessionGate.ts';

export interface CircleTransportHandlers {
  onJoin(peerId: string): void;
  onLeave(peerId: string): void;
  onState(peerId: string, raw: unknown): void;
  onBeats(peerId: string, raw: unknown): void;
  onRequest(peerId: string, raw: unknown): unknown;
  /** The two networks refused a direct line. */
  onBlocked(peerId: string): void;
  onFull(): void;
}

export interface CircleTransport {
  /** `to` omitted means everyone. */
  sendState(state: HeartState, to?: string): void;
  sendBeats(batch: BeatBatch): void;
  request(peerId: string, request: CircleRequest): Promise<unknown>;
  /** True while at least one meeting-point relay is connected. */
  relayOpen(): boolean;
  leave(): void;
}

export type CircleTransportFactory = (code: string, handlers: CircleTransportHandlers) => Promise<CircleTransport>;

export type CircleStatus = 'off' | 'finding' | 'linked' | 'unreachable' | 'full';

export interface CircleMember {
  id: string;
  name: string;
  source: HeartSource;
  bpm: number;
  coherence01: number;
  /** A beat arrived within the last 8 seconds. */
  live: boolean;
  rr: readonly number[];
  /** Last beat on this device's circleNow() clock. 0 until the clocks are matched. */
  lastBeatAt: number;
  rttMs: number | null;
  clockErrorMs: number | null;
}

export interface CircleSnapshot {
  status: CircleStatus;
  code: string | null;
  name: string;
  members: readonly CircleMember[];
  /** The member the two-heart numbers compare against. */
  partnerId: string | null;
  /** People who have the code but whose network refused a direct line. */
  blocked: number;
  pair: { ready: boolean; plv: number; crossCoherence: number };
  /** Physical sensors only, this device included. */
  circle: CircleSync;
}

export interface SelfFrame {
  source: HeartSource;
  bpm: number;
  coherence01: number;
  rrIntervals: readonly number[];
  /** Date.now() time of the latest beat, as the app stores it. */
  lastBeatWallMs: number;
}

const TICK_MS = 1000;
const RELAY_PATIENCE_MS = 8000;
const CLOCK_EVERY_MS = 10000;
const CLOCK_WARMUP_SAMPLES = 4;
const RETRY_MS = 1000;
const NO_PAIR = { ready: false, plv: 0, crossCoherence: 0 };

const OFF: CircleSnapshot = {
  status: 'off',
  code: null,
  name: '',
  members: [],
  partnerId: null,
  blocked: 0,
  pair: NO_PAIR,
  circle: EMPTY_CIRCLE_SYNC
};

const isPhysical = (s: HeartSource) => s === 'strap' || s === 'camera';

interface Peer {
  id: string;
  state: HeartState | null;
  clock: ClockEstimator;
  clockAskedAt: number;
  clockSamples: number;
  stream: number;
  seq: number;
  source: HeartSource;
  rr: number[];
  lastBeatRemote: number;
  needBackfill: boolean;
  backfillAskedAt: number;
}

export class CircleLink {
  private readonly now: () => number;
  private readonly wallNow: () => number;
  private readonly createTransport: CircleTransportFactory;
  private readonly autoTick: boolean;

  private listeners = new Set<() => void>();
  private snapshot: CircleSnapshot = OFF;
  private session = 0;
  private transport: CircleTransport | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private code: string | null = null;
  private full = false;
  private failed = false;
  private relaySeenAt = 0;
  private peers = new Map<string, Peer>();
  private blocked = new Set<string>();
  private chosenPartner: string | null = null;
  private pair = NO_PAIR;
  private circle: CircleSync = EMPTY_CIRCLE_SYNC;

  private name = '';
  private self: Omit<HeartState, 'v' | 'name' | 'updatedAt'> = { source: 'none', bpm: 0, coherence01: 0, lastBeatAt: 0 };
  private selfBuffer: readonly number[] = [];
  private selfRr: number[] = [];
  private selfStream = 1;
  private selfSeq = 0;

  constructor(opts: {
    createTransport: CircleTransportFactory;
    now?: () => number;
    wallNow?: () => number;
    autoTick?: boolean;
  }) {
    this.createTransport = opts.createTransport;
    this.now = opts.now ?? circleNow;
    this.wallNow = opts.wallNow ?? Date.now;
    this.autoTick = opts.autoTick ?? true;
  }

  // ---- Public API --------------------------------------------------------------------

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  getSnapshot = (): CircleSnapshot => this.snapshot;

  /** Zeros unless both hearts come from physical sensors. */
  getCircleSyncForVisuals(): { pairPlv: number; groupSync: number; liveMembers: number } {
    const partner = this.snapshot.members.find(m => m.id === this.snapshot.partnerId);
    const real = this.pair.ready && isPhysical(this.self.source) && !!partner && isPhysical(partner.source);
    return {
      pairPlv: real ? this.pair.plv : 0,
      groupSync: this.circle.ready ? this.circle.r : 0,
      liveMembers: this.circle.ready ? this.circle.members : 0
    };
  }

  /** Starts a new circle and returns its code. */
  create(): string {
    const code = createCircleCode();
    void this.start(code);
    return code;
  }

  /** Returns false when the text is not a circle code. */
  join(text: string): boolean {
    const code = parseCircleCode(text);
    if (!code) return false;
    if (code !== this.code) void this.start(code);
    return true;
  }

  leave(): void {
    this.session++;
    this.transport?.leave();
    this.transport = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.code = null;
    this.full = false;
    this.failed = false;
    this.peers.clear();
    this.blocked.clear();
    this.chosenPartner = null;
    this.pair = NO_PAIR;
    this.circle = EMPTY_CIRCLE_SYNC;
    liveSessionGate.set('circle', false);
    this.emit();
  }

  setName(raw: string): void {
    this.name = cleanCircleName(raw);
    this.emit();
  }

  choosePartner(id: string): void {
    if (!this.peers.has(id)) return;
    this.chosenPartner = id;
    this.analyse();
    this.emit();
  }

  /** Called on every new beat. Keeps the last beats at hand; sends only inside a circle. */
  publishSelf(frame: SelfFrame): void {
    const sourceChanged = frame.source !== this.self.source;
    const { added, restarted } = diffRrBuffer(this.selfBuffer, frame.rrIntervals);
    this.selfBuffer = frame.rrIntervals;

    const lastBeatAt =
      frame.rrIntervals.length > 0 && frame.lastBeatWallMs > 0
        ? this.now() - (this.wallNow() - frame.lastBeatWallMs)
        : 0;
    // Same limits the two-heart analysis applies to this device's own beats.
    const rr = added.map(v => Math.max(CIRCLE_RR_MIN_MS, Math.min(CIRCLE_RR_MAX_MS, v)));
    const covered = rr.reduce((sum, v) => sum + v, 0);
    const gap =
      rr.length > 0 && this.self.lastBeatAt > 0 && lastBeatAt - this.self.lastBeatAt - covered > CIRCLE_MAX_GAP_MS;

    if (restarted || sourceChanged || gap) {
      this.selfStream++;
      this.selfSeq = 0;
      this.selfRr = [];
    }
    this.self = { source: frame.source, bpm: frame.bpm, coherence01: frame.coherence01, lastBeatAt };
    if (rr.length === 0) return;
    this.selfRr = [...this.selfRr, ...rr].slice(-CIRCLE_BACKFILL_BEATS);
    this.selfSeq++;

    if (this.transport && this.peers.size > 0 && frame.source !== 'none') {
      // A longer burst skips a number, which makes the others ask for the full window.
      if (rr.length > CIRCLE_MAX_BATCH) this.selfSeq++;
      this.transport.sendBeats(this.selfBatch(rr.slice(-CIRCLE_MAX_BATCH)));
    }
  }

  // ---- Session -----------------------------------------------------------------------

  private async start(code: string): Promise<void> {
    this.leave();
    const session = this.session;
    this.code = code;
    this.relaySeenAt = this.now();
    liveSessionGate.set('circle', true);
    this.emit();
    const mine = () => session === this.session;
    if (this.autoTick) this.timer = setInterval(() => this.tick(), TICK_MS);
    try {
      const transport = await this.createTransport(code, {
        onJoin: id => mine() && this.onJoin(id),
        onLeave: id => mine() && this.onLeave(id),
        onState: (id, raw) => mine() && this.onState(id, raw),
        onBeats: (id, raw) => mine() && this.onBeats(id, raw),
        onRequest: (_id, raw) => (mine() ? this.onRequest(raw) : null),
        onBlocked: id => {
          if (!mine() || this.peers.has(id)) return;
          this.blocked.add(id);
          this.emit();
        },
        onFull: () => {
          if (!mine() || this.peers.size > 0) return;
          this.full = true;
          this.emit();
        }
      });
      if (!mine()) {
        transport.leave();
        return;
      }
      this.transport = transport;
      this.relaySeenAt = this.now();
      for (const peer of this.peers.values()) this.greet(peer);
    } catch (err) {
      if (!mine()) return;
      console.error('Heart circle could not start', err);
      this.failed = true;
      this.emit();
    }
  }

  /** Once a second while in a circle. */
  tick(): void {
    if (!this.transport) return;
    const now = this.now();
    if (this.transport.relayOpen()) this.relaySeenAt = now;
    if (this.peers.size > 0) this.transport.sendState(this.selfState());
    for (const peer of this.peers.values()) {
      const wait = peer.clockSamples < CLOCK_WARMUP_SAMPLES ? RETRY_MS : CLOCK_EVERY_MS;
      if (now - peer.clockAskedAt >= wait) void this.askClock(peer);
      if (peer.needBackfill && now - peer.backfillAskedAt >= RETRY_MS) void this.askBackfill(peer);
    }
    this.analyse();
    this.emit();
  }

  private selfState(): HeartState {
    return { v: 1, name: this.name, ...this.self, updatedAt: this.now() };
  }

  private selfBatch(rr: number[]): BeatBatch {
    return {
      v: 1,
      stream: this.selfStream,
      seq: this.selfSeq,
      source: this.self.source,
      lastBeatAt: this.self.lastBeatAt,
      rr
    };
  }

  // ---- Messages from others ----------------------------------------------------------

  private onJoin(id: string): void {
    this.blocked.delete(id);
    this.full = false;
    const peer: Peer = {
      id,
      state: null,
      clock: new ClockEstimator(),
      clockAskedAt: 0,
      clockSamples: 0,
      stream: -1,
      seq: -1,
      source: 'none',
      rr: [],
      lastBeatRemote: 0,
      needBackfill: true,
      backfillAskedAt: 0
    };
    this.peers.set(id, peer);
    this.greet(peer);
    this.emit();
  }

  private greet(peer: Peer): void {
    if (!this.transport) return;
    this.transport.sendState(this.selfState(), peer.id);
    void this.askClock(peer);
    void this.askBackfill(peer);
  }

  private onLeave(id: string): void {
    this.peers.delete(id);
    if (this.chosenPartner === id) this.chosenPartner = null;
    this.analyse();
    this.emit();
  }

  private onState(id: string, raw: unknown): void {
    const peer = this.peers.get(id);
    const state = parseHeartState(raw);
    if (!peer || !state || state.updatedAt <= (peer.state?.updatedAt ?? 0)) return;
    peer.state = state;
    this.emit();
  }

  private onBeats(id: string, raw: unknown): void {
    const peer = this.peers.get(id);
    const batch = parseBeatBatch(raw);
    if (!peer || !batch) return;
    if (batch.stream < peer.stream || (batch.stream === peer.stream && batch.seq <= peer.seq)) return;
    if (batch.stream !== peer.stream || batch.seq !== peer.seq + 1) {
      peer.needBackfill = true;
      void this.askBackfill(peer);
      return;
    }
    peer.seq = batch.seq;
    peer.lastBeatRemote = batch.lastBeatAt;
    peer.rr = [...peer.rr, ...batch.rr].slice(-CIRCLE_BACKFILL_BEATS);
    this.emit();
  }

  private onRequest(raw: unknown): unknown {
    const request = parseCircleRequest(raw);
    if (request?.kind === 'clock') return { t: this.now() };
    if (request?.kind === 'backfill' && this.self.source !== 'none' && this.selfRr.length > 0) {
      return this.selfBatch(this.selfRr);
    }
    return null;
  }

  private async askClock(peer: Peer): Promise<void> {
    if (!this.transport) return;
    const t0 = this.now();
    peer.clockAskedAt = t0;
    try {
      const reply = await this.transport.request(peer.id, { v: 1, kind: 'clock' });
      const t1 = this.now();
      const tRemote = parseClockReply(reply);
      if (tRemote === null || this.peers.get(peer.id) !== peer) return;
      peer.clock.add({ t0, tRemote, t1 });
      peer.clockSamples++;
      this.emit();
    } catch {
      // No answer in time. The next tick asks again.
    }
  }

  private async askBackfill(peer: Peer): Promise<void> {
    if (!this.transport || this.now() - peer.backfillAskedAt < RETRY_MS) return;
    peer.backfillAskedAt = this.now();
    try {
      const reply = await this.transport.request(peer.id, { v: 1, kind: 'backfill' });
      const batch = parseBeatBatch(reply, CIRCLE_BACKFILL_BEATS);
      if (!batch || this.peers.get(peer.id) !== peer) return;
      if (batch.stream < peer.stream || (batch.stream === peer.stream && batch.seq < peer.seq)) return;
      peer.stream = batch.stream;
      peer.seq = batch.seq;
      peer.source = batch.source;
      peer.rr = batch.rr;
      peer.lastBeatRemote = batch.lastBeatAt;
      peer.needBackfill = false;
      this.analyse();
      this.emit();
    } catch {
      // No answer in time. The next tick asks again.
    }
  }

  // ---- Numbers -----------------------------------------------------------------------

  private viewOf(peer: Peer): CircleMember {
    const clock = peer.clock.get();
    const lastBeatAt = clock && peer.lastBeatRemote > 0 ? peer.lastBeatRemote - clock.offsetMs : 0;
    const age = this.now() - lastBeatAt;
    // A beat from the future means a broken clock on the other side, not a live heart.
    const live = lastBeatAt > 0 && age < DYADIC_STALE_MS && age > -DYADIC_STALE_MS / 4;
    return {
      id: peer.id,
      name: peer.state?.name ?? '',
      source: peer.rr.length > 0 ? peer.source : (peer.state?.source ?? 'none'),
      bpm: live ? (peer.state?.bpm ?? 0) : 0,
      coherence01: live ? (peer.state?.coherence01 ?? 0) : 0,
      live,
      rr: peer.rr,
      lastBeatAt,
      rttMs: peer.clock.latestRttMs(),
      clockErrorMs: clock ? clock.errorMs : null
    };
  }

  private pickPartner(members: readonly CircleMember[]): CircleMember | null {
    const current = members.find(m => m.id === this.chosenPartner);
    if (current) return current;
    const next = members.find(m => m.live) ?? members[0] ?? null;
    this.chosenPartner = next?.id ?? null;
    return next;
  }

  private analyse(): void {
    const now = this.now();
    const selfLive = this.self.lastBeatAt > 0 && now - this.self.lastBeatAt < DYADIC_STALE_MS;
    const members = [...this.peers.values()].map(p => this.viewOf(p));
    const partner = this.pickPartner(members);

    if (selfLive && partner?.live) {
      const m = computeDyadicSync(this.selfRr, partner.rr.slice(), {
        endTimeA: this.self.lastBeatAt,
        endTimeB: partner.lastBeatAt
      });
      this.pair = { ready: m.ready, plv: m.plv, crossCoherence: m.crossCoherence };
    } else {
      this.pair = NO_PAIR;
    }

    const hearts = members
      .filter(m => m.live && isPhysical(m.source))
      .map(m => ({ rr: m.rr, lastBeatAt: m.lastBeatAt }));
    if (selfLive && isPhysical(this.self.source)) {
      hearts.push({ rr: this.selfRr, lastBeatAt: this.self.lastBeatAt });
    }
    this.circle = computeCircleSync(hearts);
  }

  private emit(): void {
    const members = [...this.peers.values()].map(p => this.viewOf(p));
    this.snapshot = {
      status: this.currentStatus(),
      code: this.code,
      name: this.name,
      members,
      partnerId: this.pickPartner(members)?.id ?? null,
      blocked: this.blocked.size,
      pair: this.pair,
      circle: this.circle
    };
    for (const cb of [...this.listeners]) cb();
  }

  private currentStatus(): CircleStatus {
    if (this.code === null) return 'off';
    if (this.peers.size > 0) return 'linked';
    if (this.full) return 'full';
    if (this.failed || (this.transport && this.now() - this.relaySeenAt >= RELAY_PATIENCE_MS)) return 'unreachable';
    return 'finding';
  }
}

export const circleLink = new CircleLink({
  createTransport: async (code, handlers) => {
    const { createTrysteroTransport } = await import('./circleTransportTrystero.ts');
    return createTrysteroTransport(code, handlers);
  }
});

export const getCircleSyncForVisuals = () => circleLink.getCircleSyncForVisuals();
