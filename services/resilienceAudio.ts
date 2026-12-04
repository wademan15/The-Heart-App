/**
 * Opt-In Native Web Audio Engine for the Multi-Scale Entropy & Resilience Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registered with shared AudioArbiter under the 'DRONE' channel group.
 * - Unconditionally respects audioArbiter.isMuted() (returns false on start
 *   while muted, and stops immediately on master mute change without UI desync).
 * - Syncs sensoryCueEngine masterVolume dynamically.
 * - Suspends its idle AudioContext cleanly after fade-out on stop / power-off / hidden.
 *
 * Acoustic mapping:
 * - Grounded 160 Hz sine root anchors the cardiovascular baseline.
 * - Nested overtones (3:2 fifth at 240 Hz, 2:1 octave at 320 Hz, 9:4 ninth at 360 Hz)
 *   bloom gently in proportion to verified multi-scale complexity (mean SampEn and
 *   positive cross-scale persistence vs shuffled surrogates).
 * - Unstructured noise (level 4) and SQI-gated noisy epochs automatically fold
 *   overtones back toward a quiet grounded hum so artifacts are never rewarded.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

export interface ResilienceAudioTelemetry {
  meanSe: number;
  persistence: number | null;
  ready: boolean;
  unstructured: boolean;
  sqiGated: boolean;
}

const CHANNEL_ID = 'resilience-canopy';
const BASE_HZ = 160;

class ResilienceCanopyAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private ninthOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private ninthGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimer: number | null = null;
  private active = false;
  private lastRichness = 0.2;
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
      : Math.max(0.0001, 0.072 * this.masterVolume * (0.8 + 0.32 * this.lastRichness));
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
    if (audioArbiter.isMuted()) return false;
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

    const octOsc = ctx.createOscillator();
    octOsc.type = 'triangle';
    octOsc.frequency.setValueAtTime(BASE_HZ * 2, now);

    const ninthOsc = ctx.createOscillator();
    ninthOsc.type = 'sine';
    ninthOsc.frequency.setValueAtTime(BASE_HZ * 2.25, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.52, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.05, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.015, now);

    const ninthGain = ctx.createGain();
    ninthGain.gain.setValueAtTime(0.005, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.072 * this.masterVolume * 0.84);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.75);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    octOsc.connect(octGain);
    ninthOsc.connect(ninthGain);

    rootGain.connect(filter);
    fifthGain.connect(filter);
    octGain.connect(filter);
    ninthGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    octOsc.start(now);
    ninthOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.octOsc = octOsc;
    this.ninthOsc = ninthOsc;
    this.fifthGain = fifthGain;
    this.octGain = octGain;
    this.ninthGain = ninthGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastRichness = 0.2;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: ResilienceAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;

    let richness = 0.15;
    let persistenceBoost = 0;

    if (telemetry.ready && !telemetry.unstructured && !telemetry.sqiGated) {
      const seNorm = Math.max(0, Math.min(1, telemetry.meanSe / 1.6));
      persistenceBoost =
        telemetry.persistence !== null && Number.isFinite(telemetry.persistence)
          ? Math.max(0, Math.min(1, (telemetry.persistence + 0.05) / 0.35))
          : 0.35;
      richness = 0.68 * seNorm + 0.32 * persistenceBoost;
    } else if (telemetry.unstructured || telemetry.sqiGated) {
      richness = 0.05;
      persistenceBoost = 0;
    }

    this.lastRichness = richness;

    try {
      this.fifthGain?.gain.setTargetAtTime(0.04 + 0.28 * richness, now, 0.45);
      this.octGain?.gain.setTargetAtTime(0.01 + 0.14 * Math.pow(richness, 1.4), now, 0.5);
      this.ninthGain?.gain.setTargetAtTime(0.004 + 0.09 * persistenceBoost * richness, now, 0.55);
      this.filter?.frequency.setTargetAtTime(250 + 510 * richness, now, 0.5);
      const gainTarget = Math.max(0.0001, 0.072 * this.masterVolume * (0.8 + 0.32 * richness));
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.35);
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
    const oct = this.octOsc;
    const ninth = this.ninthOsc;
    const fg = this.fifthGain;
    const og = this.octGain;
    const ng = this.ninthGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.ninthOsc = null;
    this.fifthGain = null;
    this.octGain = null;
    this.ninthGain = null;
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
        [root, fifth, oct, ninth].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [fg, og, ng, filter, master].forEach(n => {
          try {
            n?.disconnect();
          } catch {
            // Already disconnected
          }
        });
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 260);
    } else {
      [root, fifth, oct, ninth].forEach(o => {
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

export const resilienceCanopyAudio = new ResilienceCanopyAudio();
