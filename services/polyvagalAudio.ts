/**
 * Opt-In Native Web Audio Engine for the Autonomic Polyvagal Compass Module.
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
 * - 136.1 Hz warm sine grounding root (ventral safety anchor).
 * - Major third (1.25x) & perfect fifth (1.5x) harmonic voices bloom smoothly
 *   as parasympathetic dominance rises into reciprocal vagal calm.
 * - Elevated sympathetic activation gently lowers the low-pass filter cutoff
 *   so sound stays soothing and grounding rather than bright or agitating.
 * - Optional breath-volume envelope (0..1) from the unified Breath Pacer
 *   modulates gain smoothly with each breath cycle.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

export interface PolyvagalAudioTelemetry {
  /** Normalized parasympathetic reserve 0..1 */
  paraNorm: number;
  /** Normalized sympathetic drive 0..1 */
  sympNorm: number;
  /** True when live signal is warm and non-noisy */
  ready: boolean;
  /** Optional 0..1 breath swell from the unified Breath Pacer */
  breathVol?: number | null;
}

const CHANNEL_ID = 'polyvagal-harmonic';
const BASE_HZ = 136.1;

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

class PolyvagalHarmonicAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private thirdOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private thirdGain: GainNode | null = null;
  private fifthGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimer: number | null = null;
  private active = false;
  private lastCalm = 0.4;
  private lastBreathVol: number | null = null;
  private lastBreathAtMs = 0;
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
    const breathMod = this.lastBreathVol !== null ? 0.86 + 0.24 * this.lastBreathVol : 1;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.082 * this.masterVolume * (0.82 + 0.3 * this.lastCalm) * breathMod);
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

    const thirdOsc = ctx.createOscillator();
    thirdOsc.type = 'sine';
    thirdOsc.frequency.setValueAtTime(BASE_HZ * 1.25, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(BASE_HZ * 1.5, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.55, now);

    const thirdGain = ctx.createGain();
    thirdGain.gain.setValueAtTime(0.06, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.08, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.082 * this.masterVolume * 0.85);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.75);

    rootOsc.connect(rootGain);
    thirdOsc.connect(thirdGain);
    fifthOsc.connect(fifthGain);
    rootGain.connect(filter);
    thirdGain.connect(filter);
    fifthGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    thirdOsc.start(now);
    fifthOsc.start(now);

    this.rootOsc = rootOsc;
    this.thirdOsc = thirdOsc;
    this.fifthOsc = fifthOsc;
    this.thirdGain = thirdGain;
    this.fifthGain = fifthGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastCalm = 0.4;
    this.lastBreathVol = null;
    this.lastBreathAtMs = 0;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: PolyvagalAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const nowMs = Date.now();

    const para = telemetry.ready ? clamp01(telemetry.paraNorm) : 0.45;
    const symp = telemetry.ready ? clamp01(telemetry.sympNorm) : 0.35;
    const calmBalance = clamp01(0.65 * para + 0.35 * (1 - symp));
    this.lastCalm = calmBalance;

    if (
      telemetry.breathVol !== undefined &&
      telemetry.breathVol !== null &&
      Number.isFinite(telemetry.breathVol)
    ) {
      this.lastBreathVol = clamp01(telemetry.breathVol);
      this.lastBreathAtMs = nowMs;
    } else if (this.lastBreathVol !== null && nowMs - this.lastBreathAtMs > 3000) {
      this.lastBreathVol = null;
    }
    const breathMod = this.lastBreathVol !== null ? 0.86 + 0.24 * this.lastBreathVol : 1;

    try {
      // Consonant major third & fifth bloom smoothly with ventral/parasympathetic dominance
      this.thirdGain?.gain.setTargetAtTime(0.03 + 0.22 * calmBalance, now, 0.45);
      this.fifthGain?.gain.setTargetAtTime(0.05 + 0.26 * para, now, 0.45);
      // Warm filter opens in calm states and gently softens under high sympathetic arousal
      this.filter?.frequency.setTargetAtTime(240 + 420 * calmBalance, now, 0.5);
      const gainTarget = Math.max(
        0.0001,
        0.082 * this.masterVolume * (0.82 + 0.3 * calmBalance) * breathMod
      );
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.3);
    } catch {
      // Ignore AudioParam race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastBreathVol = null;
    this.lastBreathAtMs = 0;

    const ctx = this.ctx;
    const root = this.rootOsc;
    const third = this.thirdOsc;
    const fifth = this.fifthOsc;
    const tg = this.thirdGain;
    const fg = this.fifthGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.thirdOsc = null;
    this.fifthOsc = null;
    this.thirdGain = null;
    this.fifthGain = null;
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
        [root, third, fifth].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [tg, fg, filter, master].forEach(n => {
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
      [root, third, fifth].forEach(o => {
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

export const polyvagalHarmonicAudio = new PolyvagalHarmonicAudio();
