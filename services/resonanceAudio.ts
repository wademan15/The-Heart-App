/**
 * Opt-In Native Biofeedback Audio Engine for Resonance Frequency Tuner (`resonance`).
 *
 * Mayer Wave Gold Standard Audio Hygiene:
 * - Strictly OFF by default on mount; never starts without explicit user action.
 * - Registers with shared `audioArbiter` under the `'DRONE'` channel group (never
 *   spawns a competing `'PACER'` engine).
 * - Respects `audioArbiter.isMuted()` unconditionally with reactive mute subscription
 *   so UI active state never desyncs.
 * - Syncs `sensoryCueEngine` `masterVolume` in real time.
 * - Suspends idle `AudioContext` cleanly on stop, hide (`isHidden`), power-off, or cue tail end.
 */

import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import { sensoryCueEngine } from './sensoryCueEngine.ts';

export interface ResonanceAudioTelemetry {
  /** Live sinusoidal smoothness R^2 or resonance response score in [0, 1]. */
  smoothness01: number;
  /** Optional linked breath volume swell in [0, 1] (null preserves recent value). */
  breathVolume01?: number | null;
  /** Softens harmonic shimmer when SQI artifact gate is active. */
  signalNoisy?: boolean;
}

class ResonanceAudioService {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private active = false;
  private sessionGen = 0;
  private lastSmoothness = 0.25;
  private lastBreathVol: number | null = null;
  private lastBreathVolAtMs = 0;
  private lastNoisy = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private activeCueVoices = 0;
  private idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  private teardownTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register('resonance-tuner-drone', 'DRONE', () => {
      this.stopInternal();
    });

    audioArbiter.subscribeMute(muted => {
      if (muted) {
        this.stopInternal();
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

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
    }
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private cancelIdleSuspend(): void {
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
  }

  private scheduleIdleSuspend(delayMs = 320): void {
    this.cancelIdleSuspend();
    if (this.active || this.activeCueVoices > 0) return;
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = null;
      if (!this.active && this.activeCueVoices <= 0 && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, delayMs);
  }

  private computeTargetMasterGain(): number {
    if (audioArbiter.isMuted()) return 0.0001;
    const breathMod = this.lastBreathVol !== null ? 0.84 + 0.28 * this.lastBreathVol : 1;
    const sqiDamp = this.lastNoisy ? 0.6 : 1;
    return Math.max(
      0.0001,
      0.08 * this.masterVolume * (0.82 + 0.34 * this.lastSmoothness) * breathMod * sqiDamp
    );
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      this.masterGain.gain.setTargetAtTime(
        this.computeTargetMasterGain(),
        this.ctx.currentTime,
        0.14
      );
    } catch {
      // Ignore AudioParam scheduling race
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.active);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach(fn => fn(this.active));
  }

  /**
   * Starts the warm 164.81 Hz (E3) harmonic resonance drone.
   * Returns `false` if global master mute is engaged or Web Audio is unavailable.
   */
  public start(): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active) return true;

    const ctx = this.ensureContext();
    if (!ctx) return false;

    this.cancelIdleSuspend();
    if (this.teardownTimer !== null) {
      clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }

    audioArbiter.claim('resonance-tuner-drone', 'DRONE');
    this.sessionGen += 1;

    const now = ctx.currentTime;
    const baseHz = 164.81; // Warm E3 grounding fundamental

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
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.05 + 0.30 * this.lastSmoothness, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.01 + 0.12 * Math.pow(this.lastSmoothness, 1.5), now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280 + 460 * this.lastSmoothness, now);
    filter.Q.setValueAtTime(0.72, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.computeTargetMasterGain(), now + 0.75);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    octOsc.connect(octGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    octGain.connect(filter);
    filter.connect(masterGain);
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
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: ResonanceAudioTelemetry): void {
    const smooth = Number.isFinite(telemetry.smoothness01)
      ? Math.max(0, Math.min(1, telemetry.smoothness01))
      : 0;
    const nowMs = Date.now();
    this.lastSmoothness = smooth;
    this.lastNoisy = Boolean(telemetry.signalNoisy);

    if (
      telemetry.breathVolume01 !== undefined &&
      telemetry.breathVolume01 !== null &&
      Number.isFinite(telemetry.breathVolume01)
    ) {
      this.lastBreathVol = Math.max(0, Math.min(1, telemetry.breathVolume01));
      this.lastBreathVolAtMs = nowMs;
    } else if (this.lastBreathVol !== null && nowMs - this.lastBreathVolAtMs > 3000) {
      this.lastBreathVol = null;
    }

    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const effectiveSmooth = this.lastNoisy ? smooth * 0.25 : smooth;

    try {
      this.fifthGain?.gain.setTargetAtTime(0.04 + 0.34 * effectiveSmooth, now, 0.32);
      this.octGain?.gain.setTargetAtTime(
        0.008 + 0.14 * Math.pow(effectiveSmooth, 1.6),
        now,
        0.35
      );
      this.filter?.frequency.setTargetAtTime(260 + 500 * effectiveSmooth, now, 0.38);
      this.masterGain?.gain.setTargetAtTime(this.computeTargetMasterGain(), now, 0.22);
    } catch {
      // Ignore AudioParam scheduling race
    }
  }

  /**
   * Plays a soft opt-in breath turn marker tone scaled by `sensoryCueEngine.masterVolume`.
   */
  public playBreathTick(isInhale: boolean, customPitchHz?: number): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    this.cancelIdleSuspend();

    try {
      const now = ctx.currentTime;
      const freq =
        customPitchHz !== undefined && Number.isFinite(customPitchHz)
          ? Math.max(110, Math.min(880, customPitchHz))
          : isInhale
            ? 440
            : 330;
      const vol = Math.max(0.0001, 0.055 * this.masterVolume);

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

      osc.connect(gain);
      gain.connect(ctx.destination);
      this.activeCueVoices += 1;
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected
        }
        this.activeCueVoices = Math.max(0, this.activeCueVoices - 1);
        this.scheduleIdleSuspend(280);
      };
      osc.start(now);
      osc.stop(now + 0.38);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Plays a gentle two-note opt-in chime when a sweep advances to the next pace or finishes.
   */
  public playStepChime(isComplete = false): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    this.cancelIdleSuspend();

    try {
      const now = ctx.currentTime;
      const vol = Math.max(0.0001, 0.07 * this.masterVolume);
      const notes = isComplete ? [396, 495, 594] : [495, 594];

      notes.forEach((hz, idx) => {
        const start = now + idx * 0.11;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(vol, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + (isComplete ? 0.95 : 0.55));
        osc.connect(gain);
        gain.connect(ctx.destination);
        this.activeCueVoices += 1;
        osc.onended = () => {
          try {
            osc.disconnect();
            gain.disconnect();
          } catch {
            // Already disconnected
          }
          this.activeCueVoices = Math.max(0, this.activeCueVoices - 1);
          this.scheduleIdleSuspend(300);
        };
        osc.start(start);
        osc.stop(start + (isComplete ? 1.0 : 0.6));
      });
      return true;
    } catch {
      return false;
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastBreathVol = null;
    this.lastBreathVolAtMs = 0;
    const stopGen = ++this.sessionGen;

    const ctx = this.ctx;
    const oscs = [this.rootOsc, this.fifthOsc, this.octOsc];
    const nodes = [this.fifthGain, this.octGain, this.filter, this.masterGain];
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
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
      if (!this.active && this.sessionGen === stopGen) {
        this.scheduleIdleSuspend(120);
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
      this.teardownTimer = setTimeout(() => {
        this.teardownTimer = null;
        cleanup();
      }, 240);
    } else {
      cleanup();
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('resonance-tuner-drone');
  }

  public suspendIfIdle(): void {
    this.cancelIdleSuspend();
    if (!this.active && this.activeCueVoices <= 0 && this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public stopAll(): void {
    this.stop();
    this.suspendIfIdle();
  }
}

export const resonanceAudio = new ResonanceAudioService();
