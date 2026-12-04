/**
 * Opt-In Native Web Audio Engine for the Heart Rate Fragmentation Lens Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registered with shared AudioArbiter under the 'DRONE' channel group.
 * - Unconditionally respects audioArbiter.isMuted() (returns false on start
 *   while muted, and stops immediately on master mute change without UI desync).
 * - Syncs sensoryCueEngine masterVolume dynamically.
 * - Suspends its idle AudioContext cleanly after fade-out on stop / hide / power-off.
 *
 * Acoustic mapping:
 * - Warm 174 Hz sine root anchors attention calmly.
 * - Smooth, multi-beat respiratory waves (low PAS & PIP below the 66.7% random ceiling)
 *   open the low-pass filter and bloom a consonant perfect fifth (1.5x) and gentle octave (2.0x).
 * - Elevated beat-to-beat alternation narrows overtones smoothly so choppiness is audible
 *   eyes-closed without ever sounding harsh or startling.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { computeLensAudioParams } from './lensDsp';

export interface LensAudioTelemetry {
  pas: number;
  pip: number;
  ready: boolean;
}

const CHANNEL_ID = 'lens-fluency';
const BASE_HZ = 174;

class LensFluencyAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimer: number | null = null;
  private pendingCleanup: (() => void) | null = null;
  private active = false;
  private lastFluency = 0.35;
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
      : Math.max(0.0001, 0.075 * this.masterVolume * (0.82 + 0.30 * this.lastFluency));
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
    if (this.pendingCleanup) {
      this.pendingCleanup();
      this.pendingCleanup = null;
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
    fifthGain.gain.setValueAtTime(0.07, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.015, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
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
    this.lastFluency = 0.35;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: LensAudioTelemetry): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const params = computeLensAudioParams(telemetry.pas, telemetry.pip, telemetry.ready);
    this.lastFluency = params.fluency;

    try {
      this.fifthOsc?.frequency.setTargetAtTime(BASE_HZ * 1.5 + params.detuneHz, now, 0.45);
      this.fifthGain?.gain.setTargetAtTime(params.fifthGain, now, 0.4);
      this.octGain?.gain.setTargetAtTime(params.octGain, now, 0.45);
      this.filter?.frequency.setTargetAtTime(params.filterHz, now, 0.45);
      const gainTarget = Math.max(
        0.0001,
        0.075 * this.masterVolume * (0.82 + 0.30 * params.fluency)
      );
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
    const oct = this.octOsc;
    const fg = this.fifthGain;
    const og = this.octGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.fifthGain = null;
    this.octGain = null;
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
      const teardownNodes = () => {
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
      };
      this.pendingCleanup = teardownNodes;
      this.stopTimer = window.setTimeout(() => {
        this.stopTimer = null;
        this.pendingCleanup = null;
        teardownNodes();
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 250);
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

export const lensFluencyAudio = new LensFluencyAudio();
