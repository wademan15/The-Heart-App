/**
 * Opt-In Harmonic Braid Biofeedback Audio Engine for `heart_dna`.
 *
 * Audio & Mute Hygiene guarantees:
 * - Strictly OFF by default on mount (never auto-starts).
 * - Registers with the shared `audioArbiter` under group `'DRONE'` so competing
 *   drones cleanly preempt each other.
 * - Subscribes to `audioArbiter.subscribeMute(...)` and checks `audioArbiter.isMuted()`
 *   unconditionally on start & update so UI toggles NEVER desync from mute state.
 * - Syncs continuously with `sensoryCueEngine` `masterVolume`.
 * - Suspends its idle `AudioContext` after fade-out on stop, hide, or power-off.
 *
 * Acoustic mapping:
 * - Warm 132 Hz sine root grounding tone.
 * - Perfect-fifth harmonic cushion (198 Hz) blooming with overall coupling.
 * - Integer octave partial (264 Hz = 2x) responding to `integerHarmonicLock`.
 * - Exploratory golden-ratio partial (132 * Phi = 213.58 Hz) responding gently
 *   to `phiCascadeLock`, softened automatically during warmup or SQI gating.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { HEART_DNA_PHI } from './heart_dnaDsp';

const CHANNEL_ID = 'heart-dna-braid';
const BASE_HZ = 132;

export interface HeartDnaAudioState {
  active: boolean;
  muted: boolean;
  baseHz: number;
  integerBlend: number;
  phiBlend: number;
}

class HeartDnaBraidAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private intOsc: OscillatorNode | null = null;
  private phiOsc: OscillatorNode | null = null;

  private rootGain: GainNode | null = null;
  private fifthGain: GainNode | null = null;
  private intGain: GainNode | null = null;
  private phiGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private stopTimerId: ReturnType<typeof setTimeout> | null = null;
  private pendingCleanup: ((suspendIfIdle: boolean) => void) | null = null;

  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private lastCouplingNorm = 0.25;
  private lastIntegerNorm = 0;
  private lastPhiNorm = 0;
  private lastBreathScale: number | null = null;
  private lastBreathAtMs = 0;
  private lastGated = false;

  private listeners = new Set<(state: HeartDnaAudioState) => void>();

  constructor() {
    audioArbiter.register(CHANNEL_ID, 'DRONE', () => {
      this.stopInternal();
    });

    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
        this.stopInternal();
      } else {
        this.syncMasterGain();
        this.notify();
      }
    });

    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain();
    });
  }

  public isActive(): boolean {
    return this.active;
  }

  public getState(): HeartDnaAudioState {
    return {
      active: this.active,
      muted: audioArbiter.isMuted(),
      baseHz: BASE_HZ,
      integerBlend: this.lastIntegerNorm,
      phiBlend: this.lastPhiNorm
    };
  }

  public subscribe(listener: (state: HeartDnaAudioState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getState();
    this.listeners.forEach(fn => {
      try {
        fn(snap);
      } catch {
        // Isolate subscriber errors
      }
    });
  }

  private computeTargetMasterGain(): number {
    if (audioArbiter.isMuted()) return 0.0001;
    const gateScale = this.lastGated ? 0.45 : 1.0;
    const breathMod = this.lastBreathScale !== null ? 0.86 + 0.22 * this.lastBreathScale : 1.0;
    return Math.max(
      0.0001,
      0.075 * this.masterVolume * (0.82 + 0.30 * this.lastCouplingNorm) * breathMod * gateScale
    );
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      this.masterGain.gain.setTargetAtTime(this.computeTargetMasterGain(), this.ctx.currentTime, 0.14);
    } catch {
      // Ignore AudioParam scheduling race
    }
  }

  public start(): boolean {
    if (audioArbiter.isMuted()) {
      this.notify();
      return false;
    }
    if (this.active) return true;

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;

    if (this.stopTimerId !== null) {
      clearTimeout(this.stopTimerId);
      this.stopTimerId = null;
    }
    if (this.pendingCleanup) {
      const cleanup = this.pendingCleanup;
      this.pendingCleanup = null;
      cleanup(false);
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(CHANNEL_ID, 'DRONE');

    const now = ctx.currentTime;

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(BASE_HZ, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(BASE_HZ * 1.5, now);

    const intOsc = ctx.createOscillator();
    intOsc.type = 'sine';
    intOsc.frequency.setValueAtTime(BASE_HZ * 2, now);

    const phiOsc = ctx.createOscillator();
    phiOsc.type = 'sine';
    phiOsc.frequency.setValueAtTime(BASE_HZ * HEART_DNA_PHI, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.06, now);

    const intGain = ctx.createGain();
    intGain.gain.setValueAtTime(0.03, now);

    const phiGain = ctx.createGain();
    phiGain.gain.setValueAtTime(0.02, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.computeTargetMasterGain(), now + 0.75);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    intOsc.connect(intGain);
    phiOsc.connect(phiGain);

    rootGain.connect(filter);
    fifthGain.connect(filter);
    intGain.connect(filter);
    phiGain.connect(filter);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    intOsc.start(now);
    phiOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.intOsc = intOsc;
    this.phiOsc = phiOsc;
    this.rootGain = rootGain;
    this.fifthGain = fifthGain;
    this.intGain = intGain;
    this.phiGain = phiGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  public update(params: {
    couplingIndex: number;
    integerLock: number;
    phiLock: number;
    sqiGated?: boolean;
    isReady?: boolean;
    breathScale?: number | null;
  }): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
    if (audioArbiter.isMuted()) {
      this.stopInternal();
      return;
    }

    const now = this.ctx.currentTime;
    const nowMs = Date.now();
    const gated = Boolean(params.sqiGated) || params.isReady === false;
    this.lastGated = gated;

    const couplingNorm = gated
      ? 0.15
      : Math.max(0, Math.min(1, (Number.isFinite(params.couplingIndex) ? params.couplingIndex : 0) / 100));
    const integerNorm = gated
      ? 0.04
      : Math.max(0, Math.min(1, (Number.isFinite(params.integerLock) ? params.integerLock : 0) / 100));
    const phiNorm = gated
      ? 0.02
      : Math.max(0, Math.min(1, (Number.isFinite(params.phiLock) ? params.phiLock : 0) / 100));

    this.lastCouplingNorm = couplingNorm;
    this.lastIntegerNorm = integerNorm;
    this.lastPhiNorm = phiNorm;

    if (params.breathScale !== undefined && params.breathScale !== null && Number.isFinite(params.breathScale)) {
      this.lastBreathScale = Math.max(0, Math.min(1, params.breathScale));
      this.lastBreathAtMs = nowMs;
    } else if (this.lastBreathScale !== null && nowMs - this.lastBreathAtMs > 3000) {
      this.lastBreathScale = null;
    }

    try {
      this.fifthGain?.gain.setTargetAtTime(0.05 + 0.24 * couplingNorm, now, 0.35);
      this.intGain?.gain.setTargetAtTime(0.02 + 0.22 * integerNorm, now, 0.35);
      this.phiGain?.gain.setTargetAtTime(0.01 + 0.16 * phiNorm, now, 0.4);
      this.filter?.frequency.setTargetAtTime(280 + 420 * couplingNorm, now, 0.4);
      this.masterGain?.gain.setTargetAtTime(this.computeTargetMasterGain(), now, 0.22);
    } catch {
      // Ignore AudioParam race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastBreathScale = null;
    this.lastBreathAtMs = 0;

    const ctx = this.ctx;
    const oscs = [this.rootOsc, this.fifthOsc, this.intOsc, this.phiOsc];
    const gains = [this.rootGain, this.fifthGain, this.intGain, this.phiGain, this.filter, this.masterGain];
    const masterGain = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.intOsc = null;
    this.phiOsc = null;
    this.rootGain = null;
    this.fifthGain = null;
    this.intGain = null;
    this.phiGain = null;
    this.filter = null;
    this.masterGain = null;

    const cleanupNodes = (suspendIfIdle: boolean) => {
      oscs.forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Already stopped
        }
      });
      gains.forEach(n => {
        try {
          n?.disconnect();
        } catch {
          // Already disconnected
        }
      });
      if (suspendIfIdle && !this.active && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    };

    if (this.stopTimerId !== null) {
      clearTimeout(this.stopTimerId);
      this.stopTimerId = null;
    }
    if (this.pendingCleanup) {
      const prevFn = this.pendingCleanup;
      this.pendingCleanup = null;
      prevFn(false);
    }

    if (masterGain && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // Ignore teardown race
      }
      this.pendingCleanup = cleanupNodes;
      this.stopTimerId = setTimeout(() => {
        this.stopTimerId = null;
        this.pendingCleanup = null;
        cleanupNodes(true);
      }, 260);
    } else {
      cleanupNodes(true);
    }

    if (wasActive) {
      this.notify();
    }
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(CHANNEL_ID);
  }
}

export const heartDnaAudio = new HeartDnaBraidAudio();
