/**
 * Opt-In Native Web Audio Engine for the T-Wave Alternans (TWA) Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registered with shared `audioArbiter` under the 'DRONE' channel group.
 * - Unconditionally respects `audioArbiter.isMuted()` (returns false on start
 *   while muted, and stops immediately on master mute change without UI desync).
 * - Dynamically tracks `sensoryCueEngine.masterVolume`.
 * - Suspends its idle AudioContext cleanly after fade-out on stop / hide / power-off.
 *
 * Acoustic mapping:
 * - Warm 172 Hz sine root anchors steady ventricular repolarization monitoring.
 * - Pure perfect fifth (258 Hz) sits in calm consonance when alternans stays
 *   below the noise floor; as K-score climbs above noise (borderline / detected),
 *   a gentle harmonic shimmer and subtle pitch separation make the even-odd split
 *   audibly distinguishable eyes-closed without harsh alarms.
 * - Softens automatically during acquisition, SQI gating, or stale stream pauses.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import type { AlternansEffectiveVerdict } from './alternansDsp';

export interface AlternansAudioTelemetry {
  tracking: boolean;
  sqiGated: boolean;
  stale: boolean;
  deltaUv: number;
  noiseUv: number;
  kScore: number;
  verdict: AlternansEffectiveVerdict;
}

const CHANNEL_ID = 'alternans-monitor';
const BASE_HZ = 172;

class AlternansHarmonicAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private shimmerOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private shimmerGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimer: number | null = null;
  private active = false;
  private lastLevelScale = 0.72;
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
      : Math.max(0.0001, 0.068 * this.masterVolume * this.lastLevelScale);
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

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(BASE_HZ * 1.5, now);

    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.type = 'triangle';
    shimmerOsc.frequency.setValueAtTime(BASE_HZ * 2, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.58, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.14, now);

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.008, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.068 * this.masterVolume * 0.72);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.65);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    shimmerOsc.connect(shimmerGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    shimmerGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    shimmerOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.shimmerOsc = shimmerOsc;
    this.fifthGain = fifthGain;
    this.shimmerGain = shimmerGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastLevelScale = 0.72;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: AlternansAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;

    const cleanTracking = telemetry.tracking && !telemetry.sqiGated && !telemetry.stale;
    if (!cleanTracking) {
      this.lastLevelScale = 0.45;
      try {
        this.fifthOsc?.frequency.setTargetAtTime(BASE_HZ * 1.5, now, 0.45);
        this.fifthGain?.gain.setTargetAtTime(0.06, now, 0.45);
        this.shimmerGain?.gain.setTargetAtTime(0.004, now, 0.45);
        this.filter?.frequency.setTargetAtTime(250, now, 0.45);
        const gainTarget = Math.max(0.0001, 0.068 * this.masterVolume * this.lastLevelScale);
        this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.35);
      } catch {
        // Ignore AudioParam race
      }
      return;
    }

    const kVal = Number.isFinite(telemetry.kScore) ? telemetry.kScore : 0;
    const kNorm = Math.max(0, Math.min(1, (kVal - 1.2) / 3.0));
    const isDetected = telemetry.verdict === 'DETECTED';
    const isBorderline = telemetry.verdict === 'BORDERLINE';

    // Pure 3:2 consonance below noise; subtle detuned shimmer when alternans rises above noise
    const detuneHz = isDetected ? 1.8 + kNorm * 0.9 : isBorderline ? 0.65 * kNorm : 0;
    const fifthLevel = 0.16 + 0.12 * (1 - kNorm);
    const shimmerLevel = isDetected ? 0.045 + 0.065 * kNorm : isBorderline ? 0.02 + 0.03 * kNorm : 0.008;
    const cutoffHz = 360 + 280 * kNorm;
    this.lastLevelScale = 0.85 + 0.18 * kNorm;

    try {
      this.fifthOsc?.frequency.setTargetAtTime(BASE_HZ * 1.5 + detuneHz, now, 0.45);
      this.fifthGain?.gain.setTargetAtTime(fifthLevel, now, 0.4);
      this.shimmerGain?.gain.setTargetAtTime(shimmerLevel, now, 0.4);
      this.filter?.frequency.setTargetAtTime(cutoffHz, now, 0.45);
      const gainTarget = Math.max(0.0001, 0.068 * this.masterVolume * this.lastLevelScale);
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
    const fifth = this.fifthOsc;
    const shimmer = this.shimmerOsc;
    const fg = this.fifthGain;
    const sg = this.shimmerGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.shimmerOsc = null;
    this.fifthGain = null;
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
        [root, fifth, shimmer].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [fg, sg, filter, master].forEach(n => {
          try {
            n?.disconnect();
          } catch {
            // Already disconnected
          }
        });
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 240);
    } else {
      [root, fifth, shimmer].forEach(o => {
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

export const alternansAudio = new AlternansHarmonicAudio();
