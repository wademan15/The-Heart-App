/**
 * Opt-In Native Web Audio Engine for the Autonomic Recovery Hysteresis Module.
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
 * - 164.81 Hz (E3) warm sine root anchors the resting autonomic equilibrium.
 * - Perfect fifth (247.22 Hz) carries gentle tension detune during LOAD that resolves
 *   to pure just intonation as vagal elasticity rebounds during RECOVERY.
 * - Octave shimmer (329.63 Hz) and warm low-pass filter open smoothly with recovery
 *   elasticity and settle gently when resting or SQI-gated.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import type { HysteresisPhase } from './hysteresisEngine';

export interface HysteresisAudioTelemetry {
  phase: HysteresisPhase;
  elasticity: number | null;
  hrvRecovery: number | null;
  riseBpm: number;
  sqiGated: boolean;
}

const CHANNEL_ID = 'hysteresis-recovery';
const BASE_HZ = 164.81;

class HysteresisHarmonicAudio {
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
  private lastWarmth = 0.3;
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
      : Math.max(0.0001, 0.075 * this.masterVolume * (0.8 + 0.32 * this.lastWarmth));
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
    octGain.gain.setValueAtTime(0.015, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.Q.setValueAtTime(0.72, now);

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
    this.lastWarmth = 0.3;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: HysteresisAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;

    const elast =
      telemetry.elasticity !== null && Number.isFinite(telemetry.elasticity)
        ? Math.max(0, Math.min(1, telemetry.elasticity))
        : null;
    const rec =
      telemetry.hrvRecovery !== null && Number.isFinite(telemetry.hrvRecovery)
        ? Math.max(0, Math.min(1, telemetry.hrvRecovery))
        : null;
    const loadNorm = Math.max(0, Math.min(1, (telemetry.riseBpm || 0) / 35));

    let warmth = 0.32;
    let detuneCents = 0;

    if (telemetry.sqiGated || telemetry.phase === 'CALIBRATING') {
      warmth = 0.2;
      detuneCents = 0;
    } else if (telemetry.phase === 'LOAD') {
      warmth = 0.25 + 0.2 * loadNorm;
      detuneCents = 5 + 9 * loadNorm;
    } else if (telemetry.phase === 'RECOVERY') {
      const recoveryScore = elast ?? rec ?? 0.45;
      warmth = 0.3 + 0.7 * recoveryScore;
      detuneCents = (1 - recoveryScore) * 6;
    } else {
      warmth = elast !== null ? 0.35 + 0.45 * elast : 0.35;
      detuneCents = 0;
    }

    this.lastWarmth = warmth;

    try {
      this.fifthOsc?.detune.setTargetAtTime(detuneCents, now, 0.35);
      this.fifthGain?.gain.setTargetAtTime(0.05 + 0.28 * warmth, now, 0.35);
      this.octGain?.gain.setTargetAtTime(0.01 + 0.13 * Math.pow(warmth, 1.5), now, 0.35);
      this.filter?.frequency.setTargetAtTime(280 + 480 * warmth, now, 0.4);
      const gainTarget = Math.max(
        0.0001,
        0.075 * this.masterVolume * (0.8 + 0.32 * warmth) * (telemetry.sqiGated ? 0.65 : 1)
      );
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.25);
    } catch {
      // Ignore AudioParam teardown race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;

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

export const hysteresisHarmonicAudio = new HysteresisHarmonicAudio();
