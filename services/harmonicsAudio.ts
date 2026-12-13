/**
 * Opt-In Native Bio-Harmonic Drone & Beat-Pluck Audio Engine for HarmonicsModule.
 *
 * Audio hygiene guarantees:
 * - Strictly OFF by default on mount; never auto-starts.
 * - Registers with shared AudioArbiter under the 'DRONE' exclusive group so
 *   competing ambient drones preempt cleanly and master mute stops playback immediately.
 * - Respects audioArbiter.isMuted() unconditionally: start() returns false when muted
 *   so module UI state never desyncs from actual playback.
 * - Continuously tracks sensoryCueEngine masterVolume and scales local drone volume.
 * - Reuses a single AudioContext with cached hall impulse buffer and suspends the
 *   idle AudioContext on stop, power-off, minimize/hide, preemption, or mute.
 * - Cleans up and disconnects every per-beat pluck oscillator onended (zero node leaks).
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { alienAudioEngine } from './alienAudioEngine';
import { InstrumentSampleEngine } from './instrumentSampleEngine';
import { sensoryCueEngine } from './sensoryCueEngine';

const CHANNEL_ID = 'harmonics_drone';
const DEFAULT_ROOT_HZ = 256;

const clampFreq = (hz: number, fallback: number): number =>
  Number.isFinite(hz) && hz >= 40 && hz <= 2400 ? hz : fallback;

const clampUnit = (v: number, fallback: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;

const createHallImpulse = (ctx: AudioContext, duration = 2.6, decay = 2.4): AudioBuffer => {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * duration));
  const impulse = ctx.createBuffer(2, length, rate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);
  // Deterministic PRNG for clean repeatable hall tail
  let seed = 0x51a7b3cd;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };
  for (let i = 0; i < length; i++) {
    const env = Math.pow(1 - i / length, decay);
    left[i] = nextRand() * env;
    right[i] = nextRand() * env;
  }
  return impulse;
};

class HarmonicsAudioEngine {
  private ctx: AudioContext | null = null;
  private hallBuffer: AudioBuffer | null = null;
  private rootOsc: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private harmonicOsc: OscillatorNode | null = null;
  private rootGain: GainNode | null = null;
  private subGain: GainNode | null = null;
  private harmonicGain: GainNode | null = null;
  private warmthFilter: BiquadFilterNode | null = null;
  private reverb: ConvolverNode | null = null;
  private wetGain: GainNode | null = null;
  private masterGain: GainNode | null = null;

  private active = false;
  private localVolume = 0.35;
  private masterVolume = clampUnit(sensoryCueEngine.getConfig().masterVolume, 0.65);
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingCleanup: ((allowSuspend: boolean) => void) | null = null;
  private listeners = new Set<(active: boolean) => void>();
  private readonly sampleEngine = new InstrumentSampleEngine();
  private unsubLayers: (() => void) | null = null;

  constructor() {
    audioArbiter.register(
      CHANNEL_ID,
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: 'Cardiac Musical Harmonics', moduleId: 'harmonics' },
    );
    this.unsubLayers = audioArbiter.subscribeLayers(() => {
      this.syncDroneBedMix();
    });
    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
        this.stopInternal();
      } else {
        this.syncMasterGain();
      }
    });
    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = clampUnit(cfg.masterVolume, 0.65);
      this.syncMasterGain();
    });
  }

  private syncDroneBedMix(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    // Attenuate continuous harmonic drone when global Sound Studio is active so the
    // CC0 harp plucks layer cleanly on top without muddying the ambient bed.
    const bedScale = alienAudioEngine.isActive() ? 0.08 : 1.0;
    this.rootGain?.gain.setTargetAtTime(0.2 * bedScale, now, 0.18);
    this.subGain?.gain.setTargetAtTime(0.32 * bedScale, now, 0.18);
    this.harmonicGain?.gain.setTargetAtTime(0.18 * bedScale, now, 0.18);
  }

  private computeEffectiveGain(): number {
    if (audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return 0.0001;
    // Scale local slider (0..0.8) by global masterVolume (0..1) with comfortable headroom
    return Math.max(0.0001, this.localVolume * this.masterVolume * 0.55);
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      this.masterGain.gain.setTargetAtTime(this.computeEffectiveGain(), this.ctx.currentTime, 0.14);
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

  public start(rootHz: number, harmonicHz: number, localVolume?: number): boolean {
    if (audioArbiter.isMuted()) return false;
    if (localVolume !== undefined && Number.isFinite(localVolume)) {
      this.localVolume = Math.max(0, Math.min(0.8, localVolume));
    }
    if (this.active) {
      this.setTuning(rootHz, harmonicHz);
      this.syncMasterGain();
      return true;
    }

    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.pendingCleanup) {
      const flush = this.pendingCleanup;
      this.pendingCleanup = null;
      flush(false);
    }

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    if (this.ctx !== ctx) {
      this.ctx = ctx;
      this.hallBuffer = null;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(CHANNEL_ID, 'PROBE');
    void this.sampleEngine.preloadInstrument(ctx, 'concert_harp');

    const now = ctx.currentTime;
    const safeRoot = clampFreq(rootHz, DEFAULT_ROOT_HZ);
    const safeHarm = clampFreq(harmonicHz, safeRoot);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.connect(ctx.destination);

    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.setValueAtTime(1450, now);
    warmthFilter.Q.setValueAtTime(-3.0103, now);
    warmthFilter.connect(masterGain);

    const reverb = ctx.createConvolver();
    if (!this.hallBuffer || this.hallBuffer.sampleRate !== ctx.sampleRate) {
      this.hallBuffer = createHallImpulse(ctx);
    }
    reverb.buffer = this.hallBuffer;

    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0.32, now);
    reverb.connect(wetGain);
    wetGain.connect(masterGain);

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'triangle';
    rootOsc.frequency.setValueAtTime(safeRoot, now);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(Math.max(40, safeRoot * 0.5), now);

    const harmonicOsc = ctx.createOscillator();
    harmonicOsc.type = 'sine';
    harmonicOsc.frequency.setValueAtTime(safeHarm, now);

    const bedScale = alienAudioEngine.isActive() ? 0.08 : 1.0;

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.2 * bedScale, now);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.32 * bedScale, now);

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.setValueAtTime(0.18 * bedScale, now);

    rootOsc.connect(rootGain);
    subOsc.connect(subGain);
    harmonicOsc.connect(harmonicGain);

    rootGain.connect(warmthFilter);
    subGain.connect(warmthFilter);
    harmonicGain.connect(warmthFilter);

    rootGain.connect(reverb);
    subGain.connect(reverb);
    harmonicGain.connect(reverb);

    rootOsc.start(now);
    subOsc.start(now);
    harmonicOsc.start(now);

    masterGain.gain.setTargetAtTime(this.computeEffectiveGain(), now, 0.55);

    this.rootOsc = rootOsc;
    this.subOsc = subOsc;
    this.harmonicOsc = harmonicOsc;
    this.rootGain = rootGain;
    this.subGain = subGain;
    this.harmonicGain = harmonicGain;
    this.warmthFilter = warmthFilter;
    this.reverb = reverb;
    this.wetGain = wetGain;
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  public setTuning(rootHz: number, harmonicHz: number): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const safeRoot = clampFreq(rootHz, DEFAULT_ROOT_HZ);
    const safeHarm = clampFreq(harmonicHz, safeRoot);
    try {
      this.rootOsc?.frequency.setTargetAtTime(safeRoot, now, 0.9);
      this.subOsc?.frequency.setTargetAtTime(Math.max(40, safeRoot * 0.5), now, 0.9);
      this.harmonicOsc?.frequency.setTargetAtTime(safeHarm, now, 0.7);
    } catch {
      // Ignore AudioParam race
    }
  }

  public setLocalVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.localVolume = Math.max(0, Math.min(0.8, volume));
    this.syncMasterGain();
  }

  public triggerPluck(freqHz: number): void {
    if (
      !this.active ||
      !this.ctx ||
      this.ctx.state === 'closed' ||
      audioArbiter.isMuted() ||
      audioArbiter.isBlindTrialLocked() ||
      !this.masterGain ||
      !this.reverb
    ) {
      return;
    }
    const safeFreq = clampFreq(freqHz, DEFAULT_ROOT_HZ * 2);
    const playedSample = this.sampleEngine.playSampledNote({
      ctx: this.ctx,
      instrument: 'concert_harp',
      targetHz: safeFreq,
      peakGain: 0.34,
      destBus: this.masterGain,
      wetBus: this.reverb,
      wetSend: 0.32,
      lpfHz: 3200,
      pan: 0,
      delaySec: 0,
      attackSec: 0.015,
      releaseSec: 1.75,
    });
    if (playedSample) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(safeFreq, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.075, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0004, now + 1.35);

      osc.connect(g);
      g.connect(this.masterGain);
      g.connect(this.reverb);

      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // Already disconnected
        }
      };

      osc.start(now);
      osc.stop(now + 1.42);
    } catch {
      // Ignore transient Web Audio race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;

    const ctx = this.ctx;
    const rootOsc = this.rootOsc;
    const subOsc = this.subOsc;
    const harmonicOsc = this.harmonicOsc;
    const rootGain = this.rootGain;
    const subGain = this.subGain;
    const harmonicGain = this.harmonicGain;
    const warmthFilter = this.warmthFilter;
    const reverb = this.reverb;
    const wetGain = this.wetGain;
    const masterGain = this.masterGain;

    this.rootOsc = null;
    this.subOsc = null;
    this.harmonicOsc = null;
    this.rootGain = null;
    this.subGain = null;
    this.harmonicGain = null;
    this.warmthFilter = null;
    this.reverb = null;
    this.wetGain = null;
    this.masterGain = null;

    const cleanupNodes = (allowSuspend: boolean) => {
      [rootOsc, subOsc, harmonicOsc].forEach(osc => {
        try {
          osc?.stop();
          osc?.disconnect();
        } catch {
          // Already stopped
        }
      });
      [rootGain, subGain, harmonicGain, warmthFilter, reverb, wetGain, masterGain].forEach(node => {
        try {
          node?.disconnect();
        } catch {
          // Already disconnected
        }
      });
      if (allowSuspend && !this.active && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    };

    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.pendingCleanup) {
      const flush = this.pendingCleanup;
      this.pendingCleanup = null;
      flush(false);
    }

    if (masterGain && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(0.0001, now, 0.075);
      } catch {
        // Ignore teardown race
      }
      this.pendingCleanup = cleanupNodes;
      this.stopTimer = setTimeout(() => {
        this.stopTimer = null;
        const flush = this.pendingCleanup;
        this.pendingCleanup = null;
        flush?.(true);
      }, 250);
    } else {
      cleanupNodes(true);
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(CHANNEL_ID);
  }
}

export const harmonicsAudio = new HarmonicsAudioEngine();
