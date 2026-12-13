/**
 * Opt-in Multi-Channel Bioinformation Carrier Audio Engine.
 *
 * Hygiene guarantees:
 * - Strictly OFF by default on mount; never plays until explicitly enabled.
 * - Registers with AudioArbiter under 'DRONE' so competing modules cleanly preempt each other.
 * - Honors audioArbiter.isMuted() unconditionally and notifies subscribers on mute/preempt
 *   so UI toggle state never desyncs.
 * - Dynamically syncs sensoryCueEngine masterVolume.
 * - Suspends idle AudioContext cleanly on stop, power-off, or hidden module state.
 *
 * Acoustic mapping:
 * - Gentle stereo 128 Hz reference bed with slow binaural offset (10.2 -> 6.7 Hz)
 *   gliding smoothly with composite sensor quality.
 * - Subtle centered fifth harmonic (192 Hz) blooms softly as pairwise electromechanical
 *   coupling stability tightens, and dims gently when SQI gate detects signal noise.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

const BASE_HZ = 128;

class BioinfoCarrierAudio {
  private ctx: AudioContext | null = null;
  private leftOsc: OscillatorNode | null = null;
  private rightOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private leftPan: StereoPannerNode | null = null;
  private rightPan: StereoPannerNode | null = null;
  private fifthGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private smoothedBeatHz = 9.0;
  private lastQuality = 50;
  private lastNoisy = false;
  private lastUpdateMs = 0;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      'bioinfo-carrier',
      'BINAURAL',
      () => {
        this.stopInternal();
      },
      { label: '4-Channel Carrier Binaural', moduleId: 'bioinfo_carrier' }
    );
    alienAudioEngine.subscribeConfig(() => {
      if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
      const now = this.ctx.currentTime;
      const rootHz = alienAudioEngine.getActiveRootHz();
      try {
        this.leftOsc?.frequency.setTargetAtTime(rootHz, now, 0.25);
        this.rightOsc?.frequency.setTargetAtTime(rootHz + this.smoothedBeatHz, now, 0.25);
        this.fifthOsc?.frequency.setTargetAtTime(rootHz * 1.5, now, 0.25);
      } catch {
        // Ignore AudioParam race
      }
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

  public isActive(): boolean {
    return this.active;
  }

  public getBeatHz(): number {
    return Math.round(this.smoothedBeatHz * 10) / 10;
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

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const noiseDamp = this.lastNoisy ? 0.55 : 1.0;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.075 * this.masterVolume * noiseDamp);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.14);
    } catch {
      // Ignore AudioParam teardown race
    }
  }

  public start(initialQuality = 50): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active) return true;

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim('bioinfo-carrier', 'BINAURAL');

    const safeQ = Math.max(0, Math.min(100, Number.isFinite(initialQuality) ? initialQuality : 50));
    this.lastQuality = safeQ;
    this.smoothedBeatHz = 10.2 - (safeQ / 100) * 3.5;
    this.lastUpdateMs = 0;

    const now = ctx.currentTime;
    const rootHz = alienAudioEngine.getActiveRootHz();
    const leftOsc = ctx.createOscillator();
    const rightOsc = ctx.createOscillator();
    const fifthOsc = ctx.createOscillator();
    leftOsc.type = 'sine';
    rightOsc.type = 'sine';
    fifthOsc.type = 'sine';

    leftOsc.frequency.setValueAtTime(rootHz, now);
    rightOsc.frequency.setValueAtTime(rootHz + this.smoothedBeatHz, now);
    fifthOsc.frequency.setValueAtTime(rootHz * 1.5, now);

    const hasPanner = typeof ctx.createStereoPanner === 'function';
    const leftPan = hasPanner ? ctx.createStereoPanner() : null;
    const rightPan = hasPanner ? ctx.createStereoPanner() : null;
    if (leftPan && rightPan) {
      leftPan.pan.setValueAtTime(-0.78, now);
      rightPan.pan.setValueAtTime(0.78, now);
    }

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.03, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(440, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.075 * this.masterVolume);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.7);

    if (leftPan && rightPan) {
      leftOsc.connect(leftPan);
      rightOsc.connect(rightPan);
      leftPan.connect(filter);
      rightPan.connect(filter);
    } else {
      leftOsc.connect(filter);
      rightOsc.connect(filter);
    }
    fifthOsc.connect(fifthGain);
    fifthGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    leftOsc.start(now);
    rightOsc.start(now);
    fifthOsc.start(now);

    this.leftOsc = leftOsc;
    this.rightOsc = rightOsc;
    this.fifthOsc = fifthOsc;
    this.leftPan = leftPan;
    this.rightPan = rightPan;
    this.fifthGain = fifthGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly retunes stereo carrier beat frequency and fifth shimmer from live telemetry.
   */
  public update(
    compositeQuality: number | null,
    couplingStability: number | null,
    signalNoisy: boolean
  ): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;

    const nowMs = Date.now();
    const safeQ =
      compositeQuality !== null && Number.isFinite(compositeQuality)
        ? Math.max(0, Math.min(100, compositeQuality))
        : this.lastQuality;
    const safeStab =
      couplingStability !== null && Number.isFinite(couplingStability)
        ? Math.max(0, Math.min(100, couplingStability))
        : 0;

    this.lastQuality = safeQ;
    this.lastNoisy = signalNoisy;

    const targetBeat = 10.2 - (safeQ / 100) * 3.5; // 10.2 -> 6.7 Hz as quality rises
    if (this.lastUpdateMs <= 0) {
      this.smoothedBeatHz = targetBeat;
    } else {
      const dtSec = Math.max(0, Math.min(5, (nowMs - this.lastUpdateMs) / 1000));
      const alpha = 1 - Math.exp(-dtSec / 4.0);
      this.smoothedBeatHz += (targetBeat - this.smoothedBeatHz) * alpha;
    }
    this.lastUpdateMs = nowMs;

    const now = this.ctx.currentTime;
    const qNorm = safeQ / 100;
    const stabNorm = safeStab / 100;
    const harmonicLevel = signalNoisy ? 0.015 : 0.02 + 0.16 * (0.4 * qNorm + 0.6 * stabNorm);
    const cutoffHz = signalNoisy ? 310 : 380 + 260 * qNorm;

    try {
      const rootHz = alienAudioEngine.getActiveRootHz();
      this.leftOsc?.frequency.setTargetAtTime(rootHz, now, 0.25);
      this.rightOsc?.frequency.setTargetAtTime(rootHz + this.smoothedBeatHz, now, 0.25);
      this.fifthOsc?.frequency.setTargetAtTime(rootHz * 1.5, now, 0.25);
      this.fifthGain?.gain.setTargetAtTime(harmonicLevel, now, 0.35);
      this.filter?.frequency.setTargetAtTime(cutoffHz, now, 0.35);
    } catch {
      // Ignore AudioParam race
    }
    this.syncMasterGain();
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastUpdateMs = 0;

    const ctx = this.ctx;
    const oscs = [this.leftOsc, this.rightOsc, this.fifthOsc];
    const nodes = [this.leftPan, this.rightPan, this.fifthGain, this.filter, this.masterGain];
    const master = this.masterGain;

    this.leftOsc = null;
    this.rightOsc = null;
    this.fifthOsc = null;
    this.leftPan = null;
    this.rightPan = null;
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
      window.setTimeout(() => {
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
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 260);
    } else {
      oscs.forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Ignore
        }
      });
      if (ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    }

    if (wasActive) {
      this.notify();
    }
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('bioinfo-carrier');
  }
}

export const bioinfoCarrierAudio = new BioinfoCarrierAudio();
