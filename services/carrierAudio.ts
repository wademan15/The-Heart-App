/**
 * Opt-In Native AM-Carrier Harmonic Biofeedback Audio Engine for CarrierWaveModule.
 *
 * Audio hygiene guarantees:
 * - Strictly OFF by default on mount; never auto-starts.
 * - Registers with shared AudioArbiter under the 'DRONE' channel group so competing
 *   ambient tones preempt cleanly and master mute stops playback immediately.
 * - Respects audioArbiter.isMuted() unconditionally: start() returns false when muted
 *   so module UI controls never desync from actual audio playback.
 * - Continuously tracks sensoryCueEngine masterVolume.
 * - Smoothly fades out and suspends the idle AudioContext on stop, power-off, or hide.
 *
 * Acoustic mapping:
 * - Grounding 128 Hz carrier sine + 192 Hz fifth + subtle 256 Hz shimmer.
 * - High carrier integrity and EDR-RSA coherence gently open the low-pass filter and
 *   harmonic fifth; optional breath/envelope swell modulates overall gain smoothly.
 * - During warmup, SQI gating, stale stream, or noisy electrode contact, upper
 *   harmonics recede into a soft, calm grounding tone.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

const CHANNEL_ID = 'carrier-envelope';
const BASE_HZ = 128; // Scientific C3 grounding carrier

class CarrierEnvelopeAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private rootGain: GainNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private emaIntegrity = 0.5;
  private emaCoupling = 0;
  private emaPrimed = false;
  private lastUpdateMs = 0;
  private lastSwell = 0.5;
  private lastGated = false;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(CHANNEL_ID, 'DRONE', () => {
      this.stopInternal();
    });
    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
        this.stopInternal();
      } else {
        this.syncMasterGain();
      }
    });
    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain();
    });
  }

  private computeTargetMasterGain(): number {
    if (audioArbiter.isMuted()) return 0.0001;
    const swellMod = this.lastGated ? 0.8 : 0.82 + 0.30 * this.lastSwell;
    const qualityMod = this.lastGated ? 0.65 : 0.78 + 0.28 * this.emaIntegrity;
    return Math.max(0.0001, 0.072 * this.masterVolume * qualityMod * swellMod);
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
    if (audioArbiter.isMuted()) return false;
    if (this.active) return true;

    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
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
    octOsc.type = 'sine';
    octOsc.frequency.setValueAtTime(BASE_HZ * 2, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.05, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.01, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.computeTargetMasterGain(), now + 0.8);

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
    this.rootGain = rootGain;
    this.fifthGain = fifthGain;
    this.octGain = octGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    this.lastSwell = 0.5;
    this.lastGated = false;
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly modulates harmonic timbre and AM breath swell from live carrier telemetry.
   * @param integrityPct 0..100 carrier integrity
   * @param rsaCoupling 0..1 EDR-RSA coherence
   * @param swell01 0..1 instantaneous normalized envelope or breath swell
   * @param isGated true during warmup, SQI gate, stale, or no-ECG states
   */
  public update(
    integrityPct: number,
    rsaCoupling: number,
    swell01: number | null,
    isGated: boolean
  ): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;

    const now = this.ctx.currentTime;
    const nowMs = Date.now();
    const intNorm = isGated ? 0.3 : Math.max(0, Math.min(1, integrityPct / 100));
    const cohNorm = isGated ? 0 : Math.max(0, Math.min(1, rsaCoupling));

    if (!this.emaPrimed || this.lastUpdateMs <= 0) {
      this.emaIntegrity = intNorm;
      this.emaCoupling = cohNorm;
      this.emaPrimed = true;
    } else {
      const dtSec = Math.max(0, Math.min(5, (nowMs - this.lastUpdateMs) / 1000));
      const alpha = 1 - Math.exp(-dtSec / 3.5);
      this.emaIntegrity += (intNorm - this.emaIntegrity) * alpha;
      this.emaCoupling += (cohNorm - this.emaCoupling) * alpha;
    }
    this.lastUpdateMs = nowMs;
    this.lastGated = isGated;
    if (swell01 !== null && Number.isFinite(swell01)) {
      this.lastSwell = Math.max(0, Math.min(1, swell01));
    }

    const clarity = 0.6 * this.emaIntegrity + 0.4 * this.emaCoupling;
    const fifthTarget = isGated ? 0.04 : 0.05 + 0.28 * clarity;
    const octTarget = isGated ? 0.008 : 0.01 + 0.11 * Math.pow(this.emaCoupling, 1.3);
    const cutoffHz = isGated ? 250 : 270 + 380 * clarity;

    try {
      this.fifthGain?.gain.setTargetAtTime(fifthTarget, now, 0.35);
      this.octGain?.gain.setTargetAtTime(octTarget, now, 0.4);
      this.filter?.frequency.setTargetAtTime(cutoffHz, now, 0.4);
      this.masterGain?.gain.setTargetAtTime(this.computeTargetMasterGain(), now, 0.24);
    } catch {
      // Ignore AudioParam race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    this.lastGated = false;

    const ctx = this.ctx;
    const root = this.rootOsc;
    const fifth = this.fifthOsc;
    const oct = this.octOsc;
    const rg = this.rootGain;
    const fg = this.fifthGain;
    const og = this.octGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.rootGain = null;
    this.fifthGain = null;
    this.octGain = null;
    this.filter = null;
    this.masterGain = null;

    const cleanupNodes = () => {
      [root, fifth, oct].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Already stopped
        }
      });
      [rg, fg, og, filter, master].forEach(n => {
        try {
          n?.disconnect();
        } catch {
          // Already disconnected
        }
      });
      if (!this.active && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    };

    if (master && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // Ignore teardown race
      }
      this.stopTimer = setTimeout(() => {
        this.stopTimer = null;
        cleanupNodes();
      }, 260);
    } else {
      cleanupNodes();
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(CHANNEL_ID);
  }
}

export const carrierEnvelopeAudio = new CarrierEnvelopeAudio();
