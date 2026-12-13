/**
 * Opt-In Biophysical Audio Engine for Thoracic Biomechanics, Posture & Sway.
 *
 * Audio hygiene invariants:
 * - Strictly OFF by default on mount (both Horizon Drone and Posture/Stillness Cues).
 * - Registers with the shared `audioArbiter` ('DRONE' for Posture Horizon Drone,
 *   'SYNTH' for drift/calibration/completion chimes).
 * - Respects `audioArbiter.isMuted()` unconditionally and subscribes to mute transitions
 *   so UI toggles never desync from actual playback.
 * - Syncs `masterVolume` live from `sensoryCueEngine`.
 * - Suspends its idle `AudioContext` cleanly on stop, hide, power-off, or chime end.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

export type BiomechCueKind = 'lock' | 'release' | 'crystal';

export interface BiomechAudioTelemetry {
  /** Whether live ACC posture stream is active and warmed up. */
  postureReady: boolean;
  /** Unsigned tilt magnitude from neutral/vertical (deg). */
  tiltDeg: number;
  /** Signed mediolateral roll (deg) for subtle horizon stereo balance. */
  rollDeg: number;
  /** User posture tolerance gate (deg). */
  toleranceDeg: number;
  /** True during gross movement (>40 mG). */
  moving: boolean;
  /** True when SQI gate detects elevated artifacts or rejected epoch. */
  sqiDegraded: boolean;
}

const DRONE_ID = 'biomechanical-horizon';
const CUES_ID = 'biomechanical-cues';

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

class BiomechanicalAudioService {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private panner: StereoPannerNode | null = null;
  private masterGain: GainNode | null = null;

  private droneActive = false;
  private cuesArmed = false;
  private activeChimes = 0;
  private sessionGen = 0;

  private lastAlignment = 0.5;
  private lastPan = 0;
  private lastDamped = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;

  private droneListeners = new Set<(active: boolean) => void>();
  private cuesListeners = new Set<(armed: boolean) => void>();

  constructor() {
    audioArbiter.register(
      DRONE_ID,
      'PROBE',
      () => {
        this.stopDroneInternal();
      },
      { label: 'Posture & Stillness', moduleId: 'biomechanical' }
    );

    audioArbiter.register(
      CUES_ID,
      'SYNTH',
      () => {
        this.activeChimes = 0;
        if (this.cuesArmed) {
          this.cuesArmed = false;
          this.notifyCues();
        }
        this.suspendIfIdle();
      },
      { label: 'Posture Cues', moduleId: 'biomechanical' }
    );

    alienAudioEngine.subscribeConfig(() => this.syncMasterGain());

    audioArbiter.subscribeMute(muted => {
      if (muted) {
        if (this.droneActive) this.stopDroneInternal();
        if (this.cuesArmed) {
          this.cuesArmed = false;
          this.notifyCues();
        }
        this.suspendIfIdle();
      }
    });

    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? clamp(cfg.masterVolume, 0, 1)
        : 0.65;
      this.syncMasterGain();
    });
  }

  private targetDroneGain(): number {
    if (audioArbiter.isMuted() || alienAudioEngine.isActive()) return 0.0001;
    const damp = this.lastDamped ? 0.55 : 1;
    return Math.max(
      0.0001,
      0.075 * this.masterVolume * (0.78 + 0.32 * this.lastAlignment) * damp
    );
  }

  private syncMasterGain(): void {
    if (!this.droneActive || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      this.masterGain.gain.setTargetAtTime(this.targetDroneGain(), this.ctx.currentTime, 0.14);
    } catch {
      // Ignore AudioParam race
    }
  }

  private suspendIfIdle(): void {
    if (!this.droneActive && this.activeChimes <= 0 && this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isDroneActive(): boolean {
    return this.droneActive;
  }

  public isCuesArmed(): boolean {
    return this.cuesArmed;
  }

  public subscribeDrone(listener: (active: boolean) => void): () => void {
    this.droneListeners.add(listener);
    listener(this.droneActive);
    return () => {
      this.droneListeners.delete(listener);
    };
  }

  public subscribeCues(listener: (armed: boolean) => void): () => void {
    this.cuesListeners.add(listener);
    listener(this.cuesArmed);
    return () => {
      this.cuesListeners.delete(listener);
    };
  }

  private notifyDrone(): void {
    this.droneListeners.forEach(fn => fn(this.droneActive));
  }

  private notifyCues(): void {
    this.cuesListeners.forEach(fn => fn(this.cuesArmed));
  }

  public setCuesArmed(armed: boolean): boolean {
    if (armed) {
      if (audioArbiter.isMuted()) {
        if (this.cuesArmed) {
          this.cuesArmed = false;
          this.notifyCues();
        }
        return false;
      }
      this.cuesArmed = true;
      this.notifyCues();
      return true;
    }
    this.cuesArmed = false;
    audioArbiter.release(CUES_ID);
    this.notifyCues();
    this.suspendIfIdle();
    return true;
  }

  public startDrone(): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.droneActive) return true;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    audioArbiter.claim(DRONE_ID, 'PROBE');
    this.sessionGen += 1;

    const now = ctx.currentTime;
    const baseHz = 128; // Grounded C3-octave warm somatic reference

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(baseHz, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(baseHz * 1.5, now);

    const octOsc = ctx.createOscillator();
    octOsc.type = 'triangle';
    octOsc.frequency.setValueAtTime(baseHz * 2, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.55, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.05 + 0.28 * this.lastAlignment, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.008 + 0.1 * Math.pow(this.lastAlignment, 1.5), now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240 + 420 * this.lastAlignment, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(this.lastPan, now);
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.targetDroneGain(), now + 0.7);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    octOsc.connect(octGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    octGain.connect(filter);
    if (panner) {
      filter.connect(panner);
      panner.connect(masterGain);
    } else {
      filter.connect(masterGain);
    }
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    octOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.octOsc = octOsc;
    this.fifthGain = fifthGain;
    this.octGain = octGain;
    this.filter = filter;
    this.panner = panner;
    this.masterGain = masterGain;
    this.droneActive = true;
    this.notifyDrone();
    return true;
  }

  public update(telemetry: BiomechAudioTelemetry): void {
    const gate = Math.max(2, telemetry.toleranceDeg);
    const alignment = telemetry.postureReady
      ? clamp(1 - telemetry.tiltDeg / (gate * 1.45), 0, 1)
      : 0.35;
    const damped = !telemetry.postureReady || telemetry.moving || telemetry.sqiDegraded;
    const pan = telemetry.postureReady ? clamp(telemetry.rollDeg / 25, -0.35, 0.35) : 0;

    this.lastAlignment = alignment;
    this.lastPan = pan;
    this.lastDamped = damped;

    if (!this.droneActive || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) {
      return;
    }

    const now = this.ctx.currentTime;
    const eff = damped ? alignment * 0.35 : alignment;
    try {
      this.fifthGain?.gain.setTargetAtTime(0.04 + 0.3 * eff, now, 0.35);
      this.octGain?.gain.setTargetAtTime(0.006 + 0.11 * Math.pow(eff, 1.6), now, 0.35);
      this.filter?.frequency.setTargetAtTime(220 + 460 * eff, now, 0.35);
      this.panner?.pan.setTargetAtTime(pan, now, 0.25);
      this.masterGain?.gain.setTargetAtTime(this.targetDroneGain(), now, 0.25);
    } catch {
      // Ignore AudioParam transition race
    }
  }

  /**
   * Soft opt-in chime for neutral calibration (`lock`), sustained posture drift (`release`),
   * or stillness hold completion (`crystal`). Scaled by `sensoryCueEngine.masterVolume`
   * and strictly gated by `cuesArmed` and `audioArbiter.isMuted()`.
   */
  public playCue(kind: BiomechCueKind, freqHz?: number, gainScale = 0.45): void {
    if (!this.cuesArmed || audioArbiter.isMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    audioArbiter.claim(CUES_ID, 'SYNTH');
    const now = ctx.currentTime;
    const vol = Math.max(0.0005, this.masterVolume * clamp(gainScale, 0.05, 1));

    const partials: Array<{ freq: number; peak: number; attack: number; decay: number; delay: number }> =
      kind === 'lock'
        ? [
            { freq: freqHz ?? 432, peak: 0.12, attack: 0.02, decay: 1.05, delay: 0 },
            { freq: (freqHz ?? 432) * 1.25, peak: 0.09, attack: 0.02, decay: 1.15, delay: 0.07 },
            { freq: (freqHz ?? 432) * 1.5, peak: 0.1, attack: 0.02, decay: 1.3, delay: 0.14 }
          ]
        : kind === 'release'
          ? [
              { freq: (freqHz ?? 396) * 1.2, peak: 0.09, attack: 0.015, decay: 0.65, delay: 0 },
              { freq: freqHz ?? 396, peak: 0.11, attack: 0.02, decay: 1.05, delay: 0.11 }
            ]
          : [
              { freq: freqHz ?? 528, peak: 0.13, attack: 0.015, decay: 1.1, delay: 0 },
              { freq: (freqHz ?? 528) * 1.5, peak: 0.07, attack: 0.015, decay: 0.9, delay: 0.08 }
            ];

    let remaining = partials.length;
    this.activeChimes += 1;

    partials.forEach(p => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now + p.delay);
      gain.gain.setValueAtTime(0.0001, now + p.delay);
      gain.gain.linearRampToValueAtTime(p.peak * vol, now + p.delay + p.attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + p.delay + p.attack + p.decay);

      osc.connect(gain).connect(ctx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected
        }
        remaining -= 1;
        if (remaining <= 0) {
          this.activeChimes = Math.max(0, this.activeChimes - 1);
          if (this.activeChimes === 0) {
            audioArbiter.release(CUES_ID);
            this.suspendIfIdle();
          }
        }
      };
      osc.start(now + p.delay);
      osc.stop(now + p.delay + p.attack + p.decay + 0.04);
    });
  }

  private stopDroneInternal(): void {
    const wasActive = this.droneActive;
    this.droneActive = false;
    const stopGen = ++this.sessionGen;

    const ctx = this.ctx;
    const oscs = [this.rootOsc, this.fifthOsc, this.octOsc];
    const nodes = [this.fifthGain, this.octGain, this.filter, this.panner, this.masterGain];
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.fifthGain = null;
    this.octGain = null;
    this.filter = null;
    this.panner = null;
    this.masterGain = null;

    const cleanup = () => {
      oscs.forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Already stopped
        }
      });
      nodes.forEach(n => {
        try {
          n?.disconnect();
        } catch {
          // Already disconnected
        }
      });
      if (
        !this.droneActive &&
        this.sessionGen === stopGen &&
        this.activeChimes <= 0 &&
        ctx &&
        ctx.state === 'running'
      ) {
        ctx.suspend().catch(() => {});
      }
    };

    if (master && ctx && ctx.state !== 'closed' && typeof window !== 'undefined') {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.07);
      } catch {
        // Ignore teardown race
      }
      window.setTimeout(cleanup, 230);
    } else {
      cleanup();
    }

    if (wasActive) this.notifyDrone();
  }

  public stopDrone(): void {
    this.stopDroneInternal();
    audioArbiter.release(DRONE_ID);
  }

  /** Pause/suspend all audio cleanly when module is hidden, minimized, or powered off. */
  public pauseForVisibility(): void {
    this.stopDrone();
    audioArbiter.release(CUES_ID);
    this.suspendIfIdle();
  }
}

export const biomechanicalAudio = new BiomechanicalAudioService();
