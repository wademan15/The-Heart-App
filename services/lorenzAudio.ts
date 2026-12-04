/**
 * Opt-In Native Web Audio Engine for the Takens Phase-Space Attractor Module (`lorenz`).
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registered with shared AudioArbiter under the 'DRONE' channel group.
 * - Unconditionally respects audioArbiter.isMuted() (returns false on start
 *   while muted, and stops immediately on master mute change without UI desync).
 * - Syncs sensoryCueEngine masterVolume dynamically.
 * - Suspends its idle AudioContext cleanly after fade-out on stop / power-off / hide.
 *
 * Acoustic mapping:
 * - 162 Hz warm sine root grounds the 3D phase-space attractor.
 * - Perfect fifth (1.5x = 243 Hz) and ninth shimmer (2.25x = 364.5 Hz) bloom as
 *   correlation dimension D2 condenses toward a clean limit cycle and predictability rises.
 * - Subtle detune on the fifth converges smoothly toward pure 3:2 just intonation as
 *   the attractor locks into an orbit; settles gently to neutral when warming up or SQI-gated.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { mapLorenzAudioParams, type LorenzAudioTelemetry } from './lorenzDsp';

const CHANNEL_ID = 'lorenz-harmonic';
const BASE_HZ = 162;

class LorenzHarmonicAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private ninthOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private ninthGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimer: number | null = null;
  private active = false;
  private lastGainScale = 0.78;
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
      : Math.max(0.0001, 0.075 * this.masterVolume * this.lastGainScale);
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
    fifthOsc.type = 'triangle';
    fifthOsc.frequency.setValueAtTime(BASE_HZ * 1.5, now);

    const ninthOsc = ctx.createOscillator();
    ninthOsc.type = 'sine';
    ninthOsc.frequency.setValueAtTime(BASE_HZ * 2.25, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.06, now);

    const ninthGain = ctx.createGain();
    ninthGain.gain.setValueAtTime(0.015, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(310, now);
    filter.Q.setValueAtTime(0.75, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.075 * this.masterVolume * 0.78);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.75);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    ninthOsc.connect(ninthGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    ninthGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    ninthOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.ninthOsc = ninthOsc;
    this.fifthGain = fifthGain;
    this.ninthGain = ninthGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastGainScale = 0.78;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: LorenzAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const p = mapLorenzAudioParams(telemetry);
    this.lastGainScale = p.masterGainScale;

    try {
      this.fifthOsc?.frequency.setTargetAtTime(BASE_HZ * 1.5 + p.detuneHz, now, 0.45);
      this.fifthGain?.gain.setTargetAtTime(0.05 + 0.28 * p.warmth, now, 0.4);
      this.ninthGain?.gain.setTargetAtTime(0.01 + 0.13 * Math.pow(p.warmth, 1.5), now, 0.45);
      this.filter?.frequency.setTargetAtTime(p.filterHz, now, 0.45);
      const gainTarget = Math.max(0.0001, 0.075 * this.masterVolume * p.masterGainScale);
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
    const ninth = this.ninthOsc;
    const fg = this.fifthGain;
    const ng = this.ninthGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.ninthOsc = null;
    this.fifthGain = null;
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
        [root, fifth, ninth].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [fg, ng, filter, master].forEach(n => {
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
      [root, fifth, ninth].forEach(o => {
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

export const lorenzHarmonicAudio = new LorenzHarmonicAudio();
