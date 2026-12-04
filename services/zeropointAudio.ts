/**
 * Eyes-Closed Stillness Biofeedback Audio Engine for the Diastolic Zero-Point Module.
 *
 * Hygiene guarantees:
 * - Strictly opt-in: never starts automatically on mount.
 * - Registers with the shared AudioArbiter under the 'DRONE' group so competing
 *   drones cleanly preempt each other and master mute stops playback immediately.
 * - Respects audioArbiter.isMuted() unconditionally (start() returns false when muted
 *   so module UI toggles never desync from actual audio state).
 * - Syncs continuously with sensoryCueEngine masterVolume.
 * - Suspends idle AudioContext after fade-out on stop, power-off, or hide.
 *
 * Acoustic mapping:
 * - Warm 108 Hz grounding sine root + 162 Hz fifth + 216 Hz octave shimmer.
 * - As stillness deepens toward Zero-Point Lock (>= 82%), the sound softens in
 *   level while opening into a pure, transparent harmonic cushion.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

const CHANNEL_ID = 'zeropoint-stillness';
const BASE_HZ = 108;

class ZeroPointStillnessAudio {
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
  private emaStillness = 0.5;
  private emaPrimed = false;
  private lastUpdateMs = 0;
  private lastLocked = false;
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
    // Softens slightly as stillness deepens so deep Zero-Point Lock feels effortless and quiet
    const stillness = this.lastGated ? 0.35 : this.emaStillness;
    const cushionScale = 1.0 - 0.24 * stillness;
    return Math.max(0.0001, 0.072 * this.masterVolume * cushionScale);
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    try {
      this.masterGain.gain.setTargetAtTime(this.computeTargetMasterGain(), now, 0.14);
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
    rootGain.gain.setValueAtTime(0.56, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.06, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.01, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(310, now);
    filter.Q.setValueAtTime(0.65, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.computeTargetMasterGain(), now + 0.85);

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
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly modulates harmonic clarity and quietness from live Zero-Point stillness.
   * @param vacuumScore 0..100 composite stillness
   * @param isLocked true when inside Zero-Point Lock hysteresis zone
   * @param isGated true during warmup, SQI gate, high-BPM gate, or stale/no-ECG state
   */
  public update(vacuumScore: number, isLocked: boolean, isGated: boolean): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;

    const now = this.ctx.currentTime;
    const nowMs = Date.now();
    const rawNorm = isGated ? 0.35 : Math.max(0, Math.min(1, vacuumScore / 100));

    if (!this.emaPrimed || this.lastUpdateMs <= 0) {
      this.emaStillness = rawNorm;
      this.emaPrimed = true;
    } else {
      const dtSec = Math.max(0, Math.min(5, (nowMs - this.lastUpdateMs) / 1000));
      const alpha = 1 - Math.exp(-dtSec / 4.5);
      this.emaStillness += (rawNorm - this.emaStillness) * alpha;
    }
    this.lastUpdateMs = nowMs;
    this.lastLocked = isLocked && !isGated;
    this.lastGated = isGated;

    const s = this.emaStillness;
    const fifthTarget = isGated ? 0.05 : 0.04 + 0.28 * s;
    const octTarget = this.lastLocked ? 0.09 + 0.06 * s : 0.008 + 0.04 * s * s;
    const cutoffHz = isGated ? 270 : 250 + 340 * s + (this.lastLocked ? 80 : 0);

    try {
      this.fifthGain?.gain.setTargetAtTime(fifthTarget, now, 0.4);
      this.octGain?.gain.setTargetAtTime(octTarget, now, 0.45);
      this.filter?.frequency.setTargetAtTime(cutoffHz, now, 0.45);
      this.masterGain?.gain.setTargetAtTime(this.computeTargetMasterGain(), now, 0.3);
    } catch {
      // Ignore AudioParam race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    this.lastLocked = false;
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

export const zeroPointStillnessAudio = new ZeroPointStillnessAudio();
