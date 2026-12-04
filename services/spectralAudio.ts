/**
 * Opt-In Biophysical Audio Engine for the Spectral Coherence Module.
 *
 * Audio hygiene invariants:
 * - Strictly OFF by default; only starts on explicit user action.
 * - Registers with the shared `audioArbiter` under the `'DRONE'` group.
 * - Respects `audioArbiter.isMuted()` unconditionally and subscribes to mute
 *   changes so UI state never desyncs.
 * - Syncs `masterVolume` live from `sensoryCueEngine`.
 * - Suspends idle `AudioContext` cleanly on stop, hide, or power-off.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

export interface SpectralAudioTelemetry {
  /** Normalized coherence intensity in [0, 1] (typically ratio / (1 + ratio)). */
  coherenceNorm: number;
  /** Dominant spectral peak frequency in Hz, or null when undefined. */
  peakFreqHz: number | null;
  /** Optional SQI noise gate: softens shimmer cleanly when signal is noisy. */
  signalNoisy?: boolean;
}

class SpectralCoherenceAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private active = false;
  private sessionGen = 0;
  private lastCoherence = 0.25;
  private lastPeakHz = 0.1;
  private lastNoisy = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register('spectral-coherence', 'DRONE', () => {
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

  private targetMasterGain(): number {
    if (audioArbiter.isMuted()) return 0.0001;
    const damp = this.lastNoisy ? 0.65 : 1;
    return Math.max(0.0001, 0.08 * this.masterVolume * (0.82 + 0.36 * this.lastCoherence) * damp);
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      this.masterGain.gain.setTargetAtTime(this.targetMasterGain(), this.ctx.currentTime, 0.14);
    } catch {
      // Ignore AudioParam transition races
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
    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim('spectral-coherence', 'DRONE');
    this.sessionGen += 1;

    const now = ctx.currentTime;
    const baseHz = 136.1;

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(baseHz, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(baseHz * 1.5, now);

    const octOsc = ctx.createOscillator();
    octOsc.type = 'triangle';
    octOsc.frequency.setValueAtTime(baseHz * 2, now);

    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.setValueAtTime(this.lastPeakHz, now);

    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0.012, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.06 + 0.28 * this.lastCoherence, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.01 + 0.12 * Math.pow(this.lastCoherence, 1.5), now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280 + 440 * this.lastCoherence, now);
    filter.Q.setValueAtTime(0.75, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.targetMasterGain(), now + 0.75);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    octOsc.connect(octGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    octGain.connect(filter);
    filter.connect(masterGain);

    lfoOsc.connect(lfoGain);
    lfoGain.connect(masterGain.gain);

    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    octOsc.start(now);
    lfoOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.octOsc = octOsc;
    this.lfoOsc = lfoOsc;
    this.lfoGain = lfoGain;
    this.fifthGain = fifthGain;
    this.octGain = octGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  public update(telemetry: SpectralAudioTelemetry): void {
    const coh = Number.isFinite(telemetry.coherenceNorm)
      ? Math.max(0, Math.min(1, telemetry.coherenceNorm))
      : 0;
    const peakHz =
      telemetry.peakFreqHz !== null && Number.isFinite(telemetry.peakFreqHz)
        ? Math.max(0.06, Math.min(0.2, telemetry.peakFreqHz))
        : 0.1;
    const noisy = Boolean(telemetry.signalNoisy);

    this.lastCoherence = coh;
    this.lastPeakHz = peakHz;
    this.lastNoisy = noisy;

    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const effectiveCoh = noisy ? coh * 0.25 : coh;

    try {
      this.fifthGain?.gain.setTargetAtTime(0.04 + 0.34 * effectiveCoh, now, 0.35);
      this.octGain?.gain.setTargetAtTime(0.008 + 0.14 * Math.pow(effectiveCoh, 1.6), now, 0.35);
      this.filter?.frequency.setTargetAtTime(260 + 480 * effectiveCoh, now, 0.4);
      this.lfoOsc?.frequency.setTargetAtTime(peakHz, now, 0.5);
      this.lfoGain?.gain.setTargetAtTime(0.006 + 0.016 * effectiveCoh * this.masterVolume, now, 0.4);
      this.masterGain?.gain.setTargetAtTime(this.targetMasterGain(), now, 0.25);
    } catch {
      // Ignore AudioParam race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    const stopGen = ++this.sessionGen;

    const ctx = this.ctx;
    const oscs = [this.rootOsc, this.fifthOsc, this.octOsc, this.lfoOsc];
    const nodes = [this.fifthGain, this.octGain, this.lfoGain, this.filter, this.masterGain];
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.lfoOsc = null;
    this.lfoGain = null;
    this.fifthGain = null;
    this.octGain = null;
    this.filter = null;
    this.masterGain = null;

    const cleanup = () => {
      oscs.forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Already stopped
        }
      });
      nodes.forEach(n => {
        try {
          n?.disconnect();
        } catch {
          // Already disconnected
        }
      });
      if (!this.active && this.sessionGen === stopGen && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    };

    if (master && ctx && ctx.state !== 'closed' && typeof window !== 'undefined') {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.07);
      } catch {
        // Ignore teardown race
      }
      window.setTimeout(cleanup, 240);
    } else {
      cleanup();
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('spectral-coherence');
  }
}

export const spectralCoherenceAudio = new SpectralCoherenceAudio();
