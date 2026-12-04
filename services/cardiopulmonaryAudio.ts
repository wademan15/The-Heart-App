/**
 * Opt-In Biophysical Audio Engine for the Cardio-Pulmonary Phase Lock Module.
 *
 * Audio hygiene invariants:
 * - Strictly OFF by default on mount; never starts without explicit user gesture.
 * - Registers with the shared `audioArbiter` ('DRONE' for entrainment swell,
 *   'SYNTH' for lock confirmation chime).
 * - Respects `audioArbiter.isMuted()` unconditionally and subscribes to mute
 *   transitions so UI toggles never desync from actual playback.
 * - Syncs `masterVolume` live from `sensoryCueEngine`.
 * - Suspends idle `AudioContext` cleanly on stop, hide, power-off, or chime end.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

export interface CardiopulmonaryAudioTelemetry {
  /** CPC coherence at respiratory peak (0..100), or null if unavailable. */
  cpcPct: number | null;
  /** Phase stability R (0..100), or null if unavailable. */
  stabilityPct: number | null;
  /** Detected breathing frequency in Hz, or null to default to 0.10 Hz. */
  breathHz: number | null;
  /** True while phase-lock hysteresis is engaged. */
  locked: boolean;
  /** True when SQI gate detects >20% beat artifacts or rejected epoch. */
  signalNoisy: boolean;
}

class CardiopulmonaryAudioService {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private active = false;
  private chimeArmed = false;
  private activeChimes = 0;
  private sessionGen = 0;

  private lastCoupling = 0.25;
  private lastBreathHz = 0.1;
  private lastLocked = false;
  private lastNoisy = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;

  private activeListeners = new Set<(active: boolean) => void>();
  private chimeListeners = new Set<(armed: boolean) => void>();

  constructor() {
    audioArbiter.register('cardiopulmonary-lock', 'DRONE', () => {
      this.stopDroneInternal();
    });

    audioArbiter.register('cardiopulmonary-chime', 'SYNTH', () => {
      this.activeChimes = 0;
      if (this.chimeArmed) {
        this.chimeArmed = false;
        this.notifyChime();
      }
      this.suspendIfIdle();
    });

    audioArbiter.subscribeMute(muted => {
      if (muted) {
        if (this.active) this.stopDroneInternal();
        if (this.chimeArmed) {
          this.chimeArmed = false;
          this.notifyChime();
        }
        this.suspendIfIdle();
      }
    });

    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain();
    });
  }

  private targetMasterGain(): number {
    if (audioArbiter.isMuted()) return 0.0001;
    const damp = this.lastNoisy ? 0.6 : 1;
    const lockBoost = this.lastLocked ? 1.08 : 1.0;
    return Math.max(
      0.0001,
      0.08 * this.masterVolume * (0.8 + 0.35 * this.lastCoupling) * lockBoost * damp
    );
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      this.masterGain.gain.setTargetAtTime(this.targetMasterGain(), this.ctx.currentTime, 0.14);
    } catch {
      // Ignore AudioParam race
    }
  }

  private suspendIfIdle(): void {
    if (!this.active && this.activeChimes <= 0 && this.ctx && this.ctx.state === 'running') {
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

  public isActive(): boolean {
    return this.active;
  }

  public isChimeArmed(): boolean {
    return this.chimeArmed;
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    this.activeListeners.add(listener);
    listener(this.active);
    return () => {
      this.activeListeners.delete(listener);
    };
  }

  public subscribeChime(listener: (armed: boolean) => void): () => void {
    this.chimeListeners.add(listener);
    listener(this.chimeArmed);
    return () => {
      this.chimeListeners.delete(listener);
    };
  }

  private notifyActive(): void {
    this.activeListeners.forEach(fn => fn(this.active));
  }

  private notifyChime(): void {
    this.chimeListeners.forEach(fn => fn(this.chimeArmed));
  }

  public setChimeArmed(armed: boolean): boolean {
    if (armed) {
      if (audioArbiter.isMuted()) {
        if (this.chimeArmed) {
          this.chimeArmed = false;
          this.notifyChime();
        }
        return false;
      }
      this.chimeArmed = true;
      this.notifyChime();
      return true;
    }
    this.chimeArmed = false;
    audioArbiter.release('cardiopulmonary-chime');
    this.notifyChime();
    this.suspendIfIdle();
    return true;
  }

  public start(): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active) return true;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    audioArbiter.claim('cardiopulmonary-lock', 'DRONE');
    this.sessionGen += 1;

    const now = ctx.currentTime;
    const baseHz = 144;

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(baseHz, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(baseHz * 1.5, now);

    const octOsc = ctx.createOscillator();
    octOsc.type = 'triangle';
    octOsc.frequency.setValueAtTime(baseHz * 2, now);

    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.setValueAtTime(this.lastBreathHz, now);

    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0.01 * this.masterVolume, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.05 + 0.3 * this.lastCoupling, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.01 + 0.12 * Math.pow(this.lastCoupling, 1.5), now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280 + 460 * this.lastCoupling, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.targetMasterGain(), now + 0.75);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    octOsc.connect(octGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    octGain.connect(filter);
    filter.connect(masterGain);

    lfoOsc.connect(lfoGain);
    lfoGain.connect(masterGain.gain);

    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    octOsc.start(now);
    lfoOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.octOsc = octOsc;
    this.lfoOsc = lfoOsc;
    this.lfoGain = lfoGain;
    this.fifthGain = fifthGain;
    this.octGain = octGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.active = true;
    this.notifyActive();
    return true;
  }

  public update(telemetry: CardiopulmonaryAudioTelemetry): void {
    const cpcNorm =
      telemetry.cpcPct !== null && Number.isFinite(telemetry.cpcPct)
        ? Math.max(0, Math.min(1, telemetry.cpcPct / 100))
        : 0.2;
    const stabNorm =
      telemetry.stabilityPct !== null && Number.isFinite(telemetry.stabilityPct)
        ? Math.max(0, Math.min(1, telemetry.stabilityPct / 100))
        : cpcNorm;
    const coupling = 0.7 * cpcNorm + 0.3 * stabNorm;
    const breathHz =
      telemetry.breathHz !== null && Number.isFinite(telemetry.breathHz)
        ? Math.max(0.06, Math.min(0.35, telemetry.breathHz))
        : 0.1;

    this.lastCoupling = coupling;
    this.lastBreathHz = breathHz;
    this.lastLocked = telemetry.locked;
    this.lastNoisy = telemetry.signalNoisy;

    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const eff = telemetry.signalNoisy ? coupling * 0.25 : coupling;

    try {
      this.fifthGain?.gain.setTargetAtTime(0.04 + 0.34 * eff, now, 0.35);
      this.octGain?.gain.setTargetAtTime(0.008 + 0.14 * Math.pow(eff, 1.6), now, 0.35);
      this.filter?.frequency.setTargetAtTime(260 + 500 * eff, now, 0.4);
      this.lfoOsc?.frequency.setTargetAtTime(breathHz, now, 0.5);
      this.lfoGain?.gain.setTargetAtTime(0.006 + 0.015 * eff * this.masterVolume, now, 0.4);
      this.masterGain?.gain.setTargetAtTime(this.targetMasterGain(), now, 0.25);
    } catch {
      // Ignore AudioParam transition race
    }
  }

  /**
   * Play a soft harmonic lock confirmation chime (432 Hz + gentle fifth) scaled by
   * `sensoryCueEngine.masterVolume` and strictly gated by `audioArbiter.isMuted()`.
   */
  public playLockChime(): void {
    if (!this.chimeArmed || audioArbiter.isMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    audioArbiter.claim('cardiopulmonary-chime', 'SYNTH');
    const now = ctx.currentTime;
    const peak = Math.max(0.0002, 0.075 * this.masterVolume);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    const gain2 = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(432, now);
    gain1.gain.setValueAtTime(0.0001, now);
    gain1.gain.linearRampToValueAtTime(peak, now + 0.18);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 1.75);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(648, now + 0.08);
    gain2.gain.setValueAtTime(0.0001, now + 0.08);
    gain2.gain.linearRampToValueAtTime(peak * 0.42, now + 0.24);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 1.65);

    osc1.connect(gain1).connect(ctx.destination);
    osc2.connect(gain2).connect(ctx.destination);

    this.activeChimes += 1;
    osc1.start(now);
    osc2.start(now + 0.08);
    osc1.stop(now + 1.85);
    osc2.stop(now + 1.75);

    osc1.onended = () => {
      try {
        osc1.disconnect();
        osc2.disconnect();
        gain1.disconnect();
        gain2.disconnect();
      } catch {
        // Already disconnected
      }
      this.activeChimes = Math.max(0, this.activeChimes - 1);
      if (this.activeChimes === 0) {
        audioArbiter.release('cardiopulmonary-chime');
        this.suspendIfIdle();
      }
    };
  }

  private stopDroneInternal(): void {
    const wasActive = this.active;
    this.active = false;
    const stopGen = ++this.sessionGen;

    const ctx = this.ctx;
    const oscs = [this.rootOsc, this.fifthOsc, this.octOsc, this.lfoOsc];
    const nodes = [this.fifthGain, this.octGain, this.lfoGain, this.filter, this.masterGain];
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.lfoOsc = null;
    this.lfoGain = null;
    this.fifthGain = null;
    this.octGain = null;
    this.filter = null;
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
      if (!this.active && this.sessionGen === stopGen && this.activeChimes <= 0 && ctx && ctx.state === 'running') {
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
      window.setTimeout(cleanup, 240);
    } else {
      cleanup();
    }

    if (wasActive) this.notifyActive();
  }

  public stop(): void {
    this.stopDroneInternal();
    audioArbiter.release('cardiopulmonary-lock');
  }

  /** Pause/suspend all audio when the module is hidden, minimized, or powered off. */
  public pauseForVisibility(): void {
    this.stop();
    audioArbiter.release('cardiopulmonary-chime');
    this.suspendIfIdle();
  }
}

export const cardiopulmonaryAudio = new CardiopulmonaryAudioService();
