/**
 * Opt-In Native Web Audio Engine for the Spark-Thud (PEP) Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF on mount; only starts on explicit user action.
 * - Registered with shared `audioArbiter` under the 'SYNTH' channel group.
 * - Unconditionally respects `audioArbiter.isMuted()` (returns false on start
 *   or one-shot preview while muted, and stops immediately on master mute change
 *   with zero UI desync).
 * - Dynamically tracks `sensoryCueEngine.masterVolume`.
 * - Tracks scheduled nodes so stop / hide / power-off immediately silences
 *   pending delayed thuds and suspends the idle AudioContext cleanly.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

const CHANNEL_ID = 'spark-beat-cue';

interface ActiveVoice {
  osc: OscillatorNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
}

class SparkBeatAudioEngine {
  private ctx: AudioContext | null = null;
  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();
  private voices = new Set<ActiveVoice>();
  private previewSuspendTimer: number | null = null;

  constructor() {
    audioArbiter.register(
      CHANNEL_ID,
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: 'PEP Spark-Thud', moduleId: 'spark' }
    );
    audioArbiter.subscribeMute(muted => {
      if (muted) {
        this.stopInternal();
      }
    });
    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
    });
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

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private cancelPreviewTimer(): void {
    if (this.previewSuspendTimer !== null) {
      window.clearTimeout(this.previewSuspendTimer);
      this.previewSuspendTimer = null;
    }
  }

  private scheduleTone(
    ctx: AudioContext,
    offsetMs: number,
    freqHz: number,
    durationMs: number,
    pan: number,
    gainScale: number,
    wave: OscillatorType = 'sine'
  ): void {
    const start = ctx.currentTime + Math.max(0, offsetMs) / 1000;
    const dur = Math.max(0.016, durationMs / 1000);
    const peak = Math.max(0.0001, this.masterVolume * gainScale);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqHz, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + Math.min(0.006, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), start);
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(ctx.destination);
    } else {
      osc.connect(gain);
      gain.connect(ctx.destination);
    }

    const voice: ActiveVoice = { osc, gain, panner };
    this.voices.add(voice);

    osc.onended = () => {
      this.voices.delete(voice);
      try {
        osc.disconnect();
        gain.disconnect();
        panner?.disconnect();
      } catch {
        // Already disconnected
      }
    };

    osc.start(start);
    osc.stop(start + dur + 0.015);
  }

  private silenceAllVoices(): void {
    const ctx = this.ctx;
    this.voices.forEach(v => {
      try {
        if (ctx && ctx.state !== 'closed') {
          const now = ctx.currentTime;
          v.gain.gain.cancelScheduledValues(now);
          v.gain.gain.setValueAtTime(0.0001, now);
        }
        v.osc.stop();
      } catch {
        // Already stopped
      }
      try {
        v.osc.disconnect();
        v.gain.disconnect();
        v.panner?.disconnect();
      } catch {
        // Already disconnected
      }
    });
    this.voices.clear();
  }

  /**
   * Enable continuous beat-triggered Spark-Thud cues.
   * Returns false if master audio is muted (preventing UI toggle desync).
   */
  public start(): boolean {
    if (audioArbiter.isMuted()) {
      if (this.active) this.stopInternal();
      return false;
    }
    if (this.active) return true;

    this.cancelPreviewTimer();
    const ctx = this.ensureContext();
    if (!ctx) return false;

    audioArbiter.claim(CHANNEL_ID, 'PROBE');
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Play a gentle stereo-panned Spark (left) -> Thud (right) pair on each accepted beat
   * when continuous beat cues are active and master audio is unmuted.
   */
  public triggerBeatPair(pepMs: number): boolean {
    if (!this.active || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return false;
    if (!Number.isFinite(pepMs)) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    const delayMs = Math.max(40, Math.min(220, Math.round(pepMs)));
    this.scheduleTone(ctx, 0, 920, 18, -0.22, 0.16, 'sine');
    this.scheduleTone(ctx, delayMs, 114, 78, 0.22, 0.24, 'triangle');
    return true;
  }

  /**
   * One-shot audition of a Spark -> Thud interval (e.g. live PEP or 95 ms example).
   * Returns false when master audio is muted; suspends idle AudioContext after completion
   * if continuous beat cues are not active.
   */
  public previewPair(delayMs: number): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    const clamped = Math.max(40, Math.min(220, Math.round(Number.isFinite(delayMs) ? delayMs : 95)));
    this.scheduleTone(ctx, 0, 1180, 26, -0.25, 0.2, 'sine');
    this.scheduleTone(ctx, clamped, 114, 92, 0.25, 0.28, 'triangle');

    if (!this.active) {
      this.cancelPreviewTimer();
      this.previewSuspendTimer = window.setTimeout(() => {
        this.previewSuspendTimer = null;
        if (!this.active && this.voices.size === 0 && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, clamped + 260);
    }
    return true;
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.cancelPreviewTimer();
    this.silenceAllVoices();
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(CHANNEL_ID);
  }
}

export const sparkAudio = new SparkBeatAudioEngine();
