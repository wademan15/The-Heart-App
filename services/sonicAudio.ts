/**
 * Opt-In Vocal Hum Reference Audio Engine for the Sonic Mirror Module.
 *
 * Strictly silent on mount until explicitly toggled by the user.
 * - Registers with the shared `audioArbiter` under the 'DRONE' channel group.
 * - Unconditionally respects `audioArbiter.isMuted()` and subscribes to mute changes
 *   so React UI state never desyncs from actual audio output.
 * - Dynamically tracks `sensoryCueEngine` `masterVolume`.
 * - Suspends its idle AudioContext immediately after release fade on stop, cue completion,
 *   module hide, or power-off.
 * - Maintains a speaker-bleed acoustic gate timestamp (`getGateUntilMs()`) so speaker
 *   output and its decay tail are never mismeasured by the microphone as voice.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

const AUDIO_ID = 'sonic-mirror-hum';
const HUM_LEVEL = 0.13;
const DEFAULT_CUE_SEC = 3;
const RELEASE_TAU_SEC = 0.09;
const RELEASE_TAIL_MS = 480;
const ACOUSTIC_ECHO_TAIL_MS = 420;

interface HumAudioNodes {
  oscFund: OscillatorNode;
  oscOct: OscillatorNode;
  octGain: GainNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

export interface SonicAudioSnapshot {
  active: boolean;
  cueMode: boolean;
  freqHz: number;
}

type AudioListener = (snap: SonicAudioSnapshot) => void;

class SonicHumAudioService {
  private ctx: AudioContext | null = null;
  private nodes: HumAudioNodes | null = null;
  private active = false;
  private cueMode = false;
  private freqHz = 136.1;
  private gateUntilMs = 0;
  private cueTimer: number | null = null;
  private teardownTimer: number | null = null;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<AudioListener>();

  constructor() {
    audioArbiter.register(
      AUDIO_ID,
      'PROBE',
      () => {
        this.stopInternal(false);
      },
      { label: 'Sonic Mirror Reference Hum', moduleId: 'sonic' },
    );
    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
        this.stopInternal(false);
      }
    });
    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncGain();
    });
  }

  public getSnapshot(): SonicAudioSnapshot {
    return {
      active: this.active,
      cueMode: this.cueMode,
      freqHz: this.freqHz
    };
  }

  public isActive(): boolean {
    return this.active;
  }

  public getGateUntilMs(): number {
    return this.gateUntilMs;
  }

  public subscribe(listener: AudioListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach(fn => fn(snap));
  }

  private clearCueTimer(): void {
    if (this.cueTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.cueTimer);
      this.cueTimer = null;
    }
  }

  private syncGain(): void {
    if (!this.active || !this.nodes || !this.ctx || this.ctx.state === 'closed') return;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, HUM_LEVEL * this.masterVolume);
    try {
      this.nodes.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.14);
    } catch {
      // Ignore AudioParam transition race
    }
  }

  /**
   * Start the vocal reference hum or short speaker cue.
   * Returns `false` if global master mute is active or Web Audio is unavailable,
   * ensuring zero UI state desync.
   */
  public start(freqHz: number, opts?: { asCue?: boolean; cueSec?: number }): boolean {
    if (audioArbiter.isMuted()) {
      if (this.active) this.stopInternal(false);
      return false;
    }

    const safeHz = Number.isFinite(freqHz) ? Math.max(60, Math.min(600, freqHz)) : 136.1;
    const asCue = Boolean(opts?.asCue);
    const cueSec = opts?.cueSec ?? DEFAULT_CUE_SEC;

    // Tear down any previous nodes cleanly before starting fresh
    if (this.nodes) {
      this.disposeNodesImmediately(this.nodes);
      this.nodes = null;
    }
    if (this.teardownTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }
    this.clearCueTimer();

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(AUDIO_ID, 'PROBE');

    const now = ctx.currentTime;
    const oscFund = ctx.createOscillator();
    const oscOct = ctx.createOscillator();
    const octGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    oscFund.type = 'sine';
    oscFund.frequency.setValueAtTime(safeHz, now);

    oscOct.type = 'triangle';
    oscOct.frequency.setValueAtTime(safeHz * 2, now);
    octGain.gain.setValueAtTime(0.22, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const level = Math.max(0.0001, HUM_LEVEL * this.masterVolume);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.35);

    oscFund.connect(filter);
    oscOct.connect(octGain);
    octGain.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    oscFund.start(now);
    oscOct.start(now);

    this.nodes = { oscFund, oscOct, octGain, filter, gain };
    this.freqHz = safeHz;
    this.active = true;
    this.cueMode = asCue;

    if (asCue) {
      const safeCueSec = Number.isFinite(cueSec) && cueSec > 0 ? cueSec : 3;
      this.gateUntilMs = Number.POSITIVE_INFINITY;
      if (typeof window !== 'undefined') {
        this.cueTimer = window.setTimeout(() => {
          this.cueTimer = null;
          this.stop();
        }, Math.max(500, safeCueSec * 1000));
      }
    } else {
      this.gateUntilMs = 0;
    }

    this.notify();
    return true;
  }

  /** Smoothly glide an active reference hum to a new target frequency. */
  public setFrequency(freqHz: number): void {
    const safeHz = Number.isFinite(freqHz) ? Math.max(60, Math.min(600, freqHz)) : this.freqHz;
    this.freqHz = safeHz;
    if (!this.active || !this.nodes || !this.ctx || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    try {
      this.nodes.oscFund.frequency.setTargetAtTime(safeHz, now, 0.12);
      this.nodes.oscOct.frequency.setTargetAtTime(safeHz * 2, now, 0.12);
    } catch {
      // Ignore AudioParam race
    }
    this.notify();
  }

  /** Promote an active speaker cue to a continuous headphone drone mid-cue. */
  public promoteToContinuous(): void {
    if (!this.active || !this.cueMode) return;
    this.clearCueTimer();
    this.cueMode = false;
    this.gateUntilMs = 0;
    this.notify();
  }

  /** Convert an active continuous drone into a short speaker cue when mic activates in speaker mode. */
  public convertToShortCue(delayMs = 1500): void {
    if (!this.active) return;
    this.cueMode = true;
    this.gateUntilMs = Number.POSITIVE_INFINITY;
    this.clearCueTimer();
    if (typeof window !== 'undefined') {
      this.cueTimer = window.setTimeout(() => {
        this.cueTimer = null;
        this.stop();
      }, Math.max(300, delayMs));
    }
    this.notify();
  }

  private disposeNodesImmediately(nodes: HumAudioNodes): void {
    try {
      nodes.oscFund.stop();
    } catch {
      // Already stopped
    }
    try {
      nodes.oscOct.stop();
    } catch {
      // Already stopped
    }
    [nodes.oscFund, nodes.oscOct, nodes.octGain, nodes.filter, nodes.gain].forEach(n => {
      try {
        n.disconnect();
      } catch {
        // Already disconnected
      }
    });
  }

  private stopInternal(applyReleaseGate: boolean): void {
    this.clearCueTimer();
    const wasActive = this.active;
    const nodes = this.nodes;
    this.nodes = null;
    this.active = false;
    this.cueMode = false;

    const ctx = this.ctx;
    if (nodes && ctx && ctx.state !== 'closed') {
      const now = ctx.currentTime;
      try {
        nodes.gain.gain.cancelScheduledValues(now);
        nodes.gain.gain.setTargetAtTime(0.0001, now, RELEASE_TAU_SEC);
      } catch {
        // Ignore teardown race
      }
      if (applyReleaseGate && typeof performance !== 'undefined') {
        this.gateUntilMs = performance.now() + RELEASE_TAIL_MS + ACOUSTIC_ECHO_TAIL_MS;
      } else {
        this.gateUntilMs = 0;
      }
      if (typeof window !== 'undefined') {
        if (this.teardownTimer !== null) window.clearTimeout(this.teardownTimer);
        this.teardownTimer = window.setTimeout(() => {
          this.teardownTimer = null;
          this.disposeNodesImmediately(nodes);
          // Suspend idle AudioContext when inactive to conserve battery/CPU
          if (!this.active && ctx.state === 'running') {
            ctx.suspend().catch(() => {});
          }
        }, RELEASE_TAIL_MS);
      } else {
        this.disposeNodesImmediately(nodes);
      }
    } else {
      if (nodes) this.disposeNodesImmediately(nodes);
      if (ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
      this.gateUntilMs = 0;
    }

    if (wasActive) this.notify();
  }

  /** Gracefully fade out, stop oscillators, release audioArbiter, and suspend idle context. */
  public stop(opts?: { keepGateTail?: boolean }): void {
    const keepTail = opts?.keepGateTail ?? true;
    this.stopInternal(keepTail);
    audioArbiter.release(AUDIO_ID);
  }
}

export const sonicHumAudio = new SonicHumAudioService();
