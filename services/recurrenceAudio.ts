/**
 * Opt-In Native Web Audio Engine for the Recurrence Quantification Analysis (RQA) Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registered with shared `audioArbiter` under the 'DRONE' channel group.
 * - Unconditionally respects `audioArbiter.isMuted()` (returns false on start
 *   while muted, and stops immediately on master mute change without UI desync).
 * - Dynamically syncs `sensoryCueEngine.masterVolume`.
 * - Suspends its idle AudioContext cleanly after fade-out on stop / hide / power-off.
 *
 * Acoustic mapping:
 * - Warm 162 Hz sine root grounds the recurrence plot baseline.
 * - PERIODIC (diagonal stripes): pure 3:2 perfect fifth (243 Hz) and soft octave
 *   shimmer (324 Hz) bloom smoothly as Determinism rises and beats shuffled surrogates.
 * - LAMINAR (vertical dwell blocks): interval shifts smoothly to a mellow suspended
 *   4:3 fourth (216 Hz) with a darker low-pass filter so lingering states feel audibly distinct.
 * - CHAOS / CALIBRATING / SQI_GATED / STALE: recedes gently to a calm low-level hum.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import type { RecurrenceEffectiveState } from './recurrenceDsp';

export interface RecurrenceAudioTelemetry {
  state: RecurrenceEffectiveState;
  det: number;
  lam: number;
  trapping: number;
  surrogateSignificant: boolean;
  ready: boolean;
  sqiGated: boolean;
  stale: boolean;
}

const CHANNEL_ID = 'recurrence-harmonic';
const BASE_HZ = 162;

class RecurrenceHarmonicAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private intervalOsc: OscillatorNode | null = null;
  private shimmerOsc: OscillatorNode | null = null;
  private intervalGain: GainNode | null = null;
  private shimmerGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimer: number | null = null;
  private active = false;
  private lastLevelScale = 0.65;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(CHANNEL_ID, 'DRONE', () => {
      this.stopInternal();
    });
    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
        this.stopInternal();
      }
    });
    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain();
    });
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.072 * this.masterVolume * this.lastLevelScale);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.14);
    } catch {
      // Ignore AudioParam teardown race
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

  public start(): boolean {
    if (audioArbiter.isMuted()) {
      if (this.active) this.stopInternal();
      return false;
    }
    if (this.active) return true;

    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(CHANNEL_ID, 'DRONE');

    const now = ctx.currentTime;

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(BASE_HZ, now);

    const intervalOsc = ctx.createOscillator();
    intervalOsc.type = 'sine';
    intervalOsc.frequency.setValueAtTime(BASE_HZ * 1.5, now);

    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.type = 'triangle';
    shimmerOsc.frequency.setValueAtTime(BASE_HZ * 2, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.56, now);

    const intervalGain = ctx.createGain();
    intervalGain.gain.setValueAtTime(0.08, now);

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.01, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.072 * this.masterVolume * 0.65);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.7);

    rootOsc.connect(rootGain);
    intervalOsc.connect(intervalGain);
    shimmerOsc.connect(shimmerGain);
    rootGain.connect(filter);
    intervalGain.connect(filter);
    shimmerGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    intervalOsc.start(now);
    shimmerOsc.start(now);

    this.rootOsc = rootOsc;
    this.intervalOsc = intervalOsc;
    this.shimmerOsc = shimmerOsc;
    this.intervalGain = intervalGain;
    this.shimmerGain = shimmerGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastLevelScale = 0.65;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: RecurrenceAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;

    const cleanReady = telemetry.ready && !telemetry.sqiGated && !telemetry.stale;
    if (!cleanReady) {
      this.lastLevelScale = 0.45;
      try {
        this.intervalOsc?.frequency.setTargetAtTime(BASE_HZ * 1.5, now, 0.5);
        this.intervalGain?.gain.setTargetAtTime(0.05, now, 0.45);
        this.shimmerGain?.gain.setTargetAtTime(0.004, now, 0.45);
        this.filter?.frequency.setTargetAtTime(240, now, 0.45);
        const gainTarget = Math.max(0.0001, 0.072 * this.masterVolume * this.lastLevelScale);
        this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.35);
      } catch {
        // Ignore AudioParam race
      }
      return;
    }

    const detNorm = Math.max(0, Math.min(1, (telemetry.det - 40) / 58));
    const lamNorm = Math.max(0, Math.min(1, (telemetry.lam - 40) / 58));
    const sigBoost = telemetry.surrogateSignificant ? 1 : 0.45;

    let intervalRatio = 1.5;
    let intervalLevel = 0.08 + 0.24 * detNorm * sigBoost;
    let shimmerLevel = 0.008 + 0.11 * Math.pow(detNorm, 1.5) * sigBoost;
    let cutoffHz = 300 + 360 * detNorm * sigBoost;
    let levelScale = 0.78 + 0.24 * detNorm * sigBoost;

    if (telemetry.state === 'PERIODIC') {
      intervalRatio = 1.5; // Pure 3:2 consonance for diagonal periodic stripes
      intervalLevel = 0.14 + 0.24 * detNorm;
      shimmerLevel = 0.03 + 0.11 * detNorm;
      cutoffHz = 380 + 340 * detNorm;
      levelScale = 0.9 + 0.18 * detNorm;
    } else if (telemetry.state === 'LAMINAR') {
      intervalRatio = 4 / 3; // Warm suspended fourth for vertical laminar dwell
      intervalLevel = 0.12 + 0.16 * lamNorm;
      shimmerLevel = 0.012;
      cutoffHz = 270 + 140 * lamNorm;
      levelScale = 0.78 + 0.1 * lamNorm;
    } else if (telemetry.state === 'CHAOS') {
      intervalRatio = 1.5;
      intervalLevel = 0.06;
      shimmerLevel = 0.005;
      cutoffHz = 260;
      levelScale = 0.65;
    }

    this.lastLevelScale = levelScale;

    try {
      this.intervalOsc?.frequency.setTargetAtTime(BASE_HZ * intervalRatio, now, 0.55);
      this.intervalGain?.gain.setTargetAtTime(intervalLevel, now, 0.45);
      this.shimmerGain?.gain.setTargetAtTime(shimmerLevel, now, 0.45);
      this.filter?.frequency.setTargetAtTime(cutoffHz, now, 0.45);
      const gainTarget = Math.max(0.0001, 0.072 * this.masterVolume * this.lastLevelScale);
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.3);
    } catch {
      // Ignore AudioParam race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;

    const ctx = this.ctx;
    const root = this.rootOsc;
    const interval = this.intervalOsc;
    const shimmer = this.shimmerOsc;
    const ig = this.intervalGain;
    const sg = this.shimmerGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.intervalOsc = null;
    this.shimmerOsc = null;
    this.intervalGain = null;
    this.shimmerGain = null;
    this.filter = null;
    this.masterGain = null;

    if (master && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // Ignore teardown race
      }
      this.stopTimer = window.setTimeout(() => {
        this.stopTimer = null;
        [root, interval, shimmer].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [ig, sg, filter, master].forEach(n => {
          try {
            n?.disconnect();
          } catch {
            // Already disconnected
          }
        });
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 250);
    } else {
      [root, interval, shimmer].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Ignore
        }
      });
      if (!this.active && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(CHANNEL_ID);
  }
}

export const recurrenceAudio = new RecurrenceHarmonicAudio();
