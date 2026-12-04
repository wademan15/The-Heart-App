/**
 * Opt-In Native Web Audio Engine for the Neuro-Cardiac Capacitance Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registered with shared AudioArbiter under the 'DRONE' channel group.
 * - Unconditionally respects audioArbiter.isMuted() (returns false on start
 *   while muted, and stops immediately on master mute change without UI desync).
 * - Syncs sensoryCueEngine masterVolume dynamically.
 * - Suspends its idle AudioContext cleanly after fade-out on stop / power-off.
 *
 * Acoustic mapping:
 * - 152 Hz warm sine root grounds cognitive focus without fatigue.
 * - Pure perfect fifth (228 Hz) and gentle octave (304 Hz) bloom smoothly as
 *   vagal reserve rises above the personal reserve gate.
 * - When reserve dips below gate, the low-pass filter softens to a darker,
 *   calming grounding timbre (never harsh or alarming) to invite slower exhales.
 * - Optional breath-volume envelope from the linked central Breath Pacer gently
 *   swells master gain in lockstep with paced breathing.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import type { NeuroTier } from './neuroDsp';

export interface NeuroAudioTelemetry {
  capacitance: number;
  reserveGate: number;
  tier: NeuroTier;
  calibrating: boolean;
  isOffline: boolean;
  sqiGated: boolean;
  breathVol?: number | null;
}

const CHANNEL_ID = 'neuro-capacitance';
const BASE_HZ = 152;

class NeuroCapacitanceAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimer: number | null = null;
  private active = false;
  private lastWarmth = 0.35;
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
      : Math.max(0.0001, 0.075 * this.masterVolume * (0.82 + 0.32 * this.lastWarmth) * breathMod);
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

    const octOsc = ctx.createOscillator();
    octOsc.type = 'sine';
    octOsc.frequency.setValueAtTime(BASE_HZ * 2, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.06, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.012, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.075 * this.masterVolume * 0.85);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.75);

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
    this.lastWarmth = 0.35;
    this.lastBreathVol = null;
    this.lastBreathAtMs = 0;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: NeuroAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const nowMs = Date.now();

    if (
      telemetry.breathVol !== undefined &&
      telemetry.breathVol !== null &&
      Number.isFinite(telemetry.breathVol)
    ) {
      this.lastBreathVol = Math.max(0, Math.min(1, telemetry.breathVol));
      this.lastBreathAtMs = nowMs;
    } else if (this.lastBreathVol !== null && nowMs - this.lastBreathAtMs > 3000) {
      this.lastBreathVol = null;
    }

    const mutedState = telemetry.isOffline || telemetry.calibrating || telemetry.sqiGated;
    const capNorm = Math.max(0, Math.min(1, (telemetry.capacitance || 0) / 100));
    const gateNorm = Math.max(0.4, Math.min(0.8, (telemetry.reserveGate || 65) / 100));
    const headroom = Math.max(0, Math.min(1, capNorm / gateNorm));

    let warmth = 0.24;
    if (!mutedState) {
      warmth =
        telemetry.tier === 'HIGH'
          ? 0.58 + 0.42 * capNorm
          : telemetry.tier === 'MID'
            ? 0.34 + 0.3 * headroom
            : 0.18 + 0.16 * headroom;
    }

    this.lastWarmth = warmth;
    const breathMod = this.lastBreathVol !== null ? 0.86 + 0.24 * this.lastBreathVol : 1;
    const quietScale = mutedState ? 0.62 : 1.0;

    try {
      this.fifthGain?.gain.setTargetAtTime(0.045 + 0.28 * warmth, now, 0.35);
      this.octGain?.gain.setTargetAtTime(0.008 + 0.12 * Math.pow(warmth, 1.5), now, 0.35);
      this.filter?.frequency.setTargetAtTime(260 + 500 * warmth, now, 0.4);
      const gainTarget = Math.max(
        0.0001,
        0.075 * this.masterVolume * (0.82 + 0.32 * warmth) * breathMod * quietScale
      );
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.25);
    } catch {
      // Ignore AudioParam teardown race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastBreathVol = null;
    this.lastBreathAtMs = 0;

    const ctx = this.ctx;
    const root = this.rootOsc;
    const fifth = this.fifthOsc;
    const oct = this.octOsc;
    const master = this.masterGain;
    const filter = this.filter;
    const fg = this.fifthGain;
    const og = this.octGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.fifthGain = null;
    this.octGain = null;
    this.filter = null;
    this.masterGain = null;

    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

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
        [root, fifth, oct].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [fg, og, filter, master].forEach(n => {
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
      [root, fifth, oct].forEach(o => {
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

export const neuroCapacitanceAudio = new NeuroCapacitanceAudio();
