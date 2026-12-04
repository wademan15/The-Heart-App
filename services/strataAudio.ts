/**
 * Opt-In Native Web Audio Engine for the Wavelet Chrono-Strata Module (`strata`).
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registers with shared `audioArbiter` under the 'DRONE' channel group.
 * - Unconditionally respects `audioArbiter.isMuted()` (refuses to start while muted
 *   and stops cleanly on master mute change without UI desync).
 * - Tracks `sensoryCueEngine.masterVolume` dynamically.
 * - Suspends its idle AudioContext cleanly after fade-out on stop / hide / power-off.
 *
 * Acoustic mapping:
 * - Grounded 164.8 Hz (E3) sine root anchors the slow ECG wave field.
 * - Consonant perfect fifth (247.2 Hz) blooms smoothly with clean QRS/Slope purity.
 * - Subtle upper shimmer (494.4 Hz) responds to pectoral Surface/EMG energy,
 *   receding into pure consonance as shoulders and chest wall relax.
 * - Softens automatically during warmup, flatline, SQI gating, or stale pauses.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import type { StrataQuality, StrataShares } from './strataDsp';

export interface StrataAudioTelemetry {
  hasLiveSignal: boolean;
  isWarmingUp: boolean;
  sqiGated: boolean;
  isStale: boolean;
  quality: StrataQuality;
  shares: StrataShares | null;
  waveletEntropy: number;
}

const CHANNEL_ID = 'strata-layers';
const BASE_HZ = 164.81; // Warm E3 grounding tone

class StrataHarmonicAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private emgOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private emgGain: GainNode | null = null;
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
      // Ignore AudioParam race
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

    if (this.stopTimer !== null && typeof window !== 'undefined') {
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

    const emgOsc = ctx.createOscillator();
    emgOsc.type = 'triangle';
    emgOsc.frequency.setValueAtTime(BASE_HZ * 3.0, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.56, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.14, now);

    const emgGain = ctx.createGain();
    emgGain.gain.setValueAtTime(0.006, now);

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
    emgOsc.connect(emgGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    emgGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    emgOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.emgOsc = emgOsc;
    this.fifthGain = fifthGain;
    this.emgGain = emgGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastLevelScale = 0.72;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: StrataAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;

    const liveUsable =
      telemetry.hasLiveSignal &&
      !telemetry.isWarmingUp &&
      !telemetry.sqiGated &&
      !telemetry.isStale &&
      telemetry.shares !== null;

    if (!liveUsable || !telemetry.shares) {
      this.lastLevelScale = 0.42;
      try {
        this.fifthGain?.gain.setTargetAtTime(0.06, now, 0.45);
        this.emgGain?.gain.setTargetAtTime(0.004, now, 0.45);
        this.filter?.frequency.setTargetAtTime(250, now, 0.45);
        const gainTarget = Math.max(0.0001, 0.068 * this.masterVolume * this.lastLevelScale);
        this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.35);
      } catch {
        // Ignore AudioParam race
      }
      return;
    }

    const { SURFACE, QRS, SLOPE, SLOW } = telemetry.shares;
    const cardiacPurity = Math.max(0, Math.min(1, QRS + SLOPE));
    const surfaceNorm = Math.max(0, Math.min(1, SURFACE / 0.35));
    const slowNorm = Math.max(0, Math.min(1, SLOW));

    // Clean QRS+Slope opens warm fifth consonance; rising Surface EMG adds subtle upper shimmer
    const fifthLevel = 0.08 + 0.28 * cardiacPurity;
    const emgLevel = 0.004 + 0.075 * surfaceNorm;
    const cutoffHz = 280 + 440 * cardiacPurity - 90 * slowNorm;
    this.lastLevelScale = 0.78 + 0.24 * cardiacPurity;

    try {
      this.fifthGain?.gain.setTargetAtTime(fifthLevel, now, 0.4);
      this.emgGain?.gain.setTargetAtTime(emgLevel, now, 0.35);
      this.filter?.frequency.setTargetAtTime(Math.max(200, cutoffHz), now, 0.4);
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
    const emg = this.emgOsc;
    const fg = this.fifthGain;
    const eg = this.emgGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.emgOsc = null;
    this.fifthGain = null;
    this.emgGain = null;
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
      if (typeof window !== 'undefined') {
        this.stopTimer = window.setTimeout(() => {
          this.stopTimer = null;
          [root, fifth, emg].forEach(o => {
            try {
              o?.stop();
              o?.disconnect();
            } catch {
              // Already stopped
            }
          });
          [fg, eg, filter, master].forEach(n => {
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
      }
    } else {
      [root, fifth, emg].forEach(o => {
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

export const strataAudio = new StrataHarmonicAudio();
