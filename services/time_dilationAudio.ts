/**
 * Opt-In Native Stereo Theta Binaural Audio Engine for the Time-Dilation Lab.
 *
 * Gold Standard hygiene:
 * - Strictly OFF on mount; never auto-starts.
 * - Registered with shared AudioArbiter under the 'DRONE' channel group.
 * - Unconditionally honors audioArbiter.isMuted() and subscribeMute() without UI desync.
 * - Dynamically tracks sensoryCueEngine masterVolume.
 * - Smoothly fades out, disconnects nodes, and suspends idle AudioContext on stop/power-off.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

const DEFAULT_BASE_HZ = 144;
const DEFAULT_BEAT_HZ = 7.1;
const GAIN_SCALE = 0.085;

class TimeDilationAudioEngine {
  private ctx: AudioContext | null = null;
  private leftOsc: OscillatorNode | null = null;
  private rightOsc: OscillatorNode | null = null;
  private leftPan: StereoPannerNode | null = null;
  private rightPan: StereoPannerNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private active = false;
  private baseHz = DEFAULT_BASE_HZ;
  private beatHz = DEFAULT_BEAT_HZ;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      'time-dilation-theta',
      'BINAURAL',
      () => {
        this.stopInternal();
      },
      { label: 'Theta Binaural Drift', moduleId: 'time_dilation' }
    );

    alienAudioEngine.subscribeConfig(() => {
      if (this.active && this.ctx && this.ctx.state !== 'closed') {
        const rootHz = alienAudioEngine.getActiveRootHz();
        this.baseHz = rootHz;
        const now = this.ctx.currentTime;
        this.leftOsc?.frequency.setTargetAtTime(rootHz, now, 0.15);
        this.rightOsc?.frequency.setTargetAtTime(rootHz + this.beatHz, now, 0.15);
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

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, GAIN_SCALE * this.masterVolume);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.12);
    } catch {
      // Ignore AudioParam scheduling race
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public getTuning(): { baseHz: number; beatHz: number } {
    return { baseHz: this.baseHz, beatHz: this.beatHz };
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

  /**
   * Start or retune the stereo theta binaural bed.
   * Returns false if global master mute is active or Web Audio is unavailable.
   */
  public start(baseHz: number = DEFAULT_BASE_HZ, beatHz: number = DEFAULT_BEAT_HZ): boolean {
    if (audioArbiter.isMuted()) return false;

    const fallbackBase = alienAudioEngine.getActiveRootHz();
    const clampedBase = Math.max(90, Math.min(440, Number.isFinite(baseHz) ? baseHz : fallbackBase));
    const clampedBeat = Math.max(0.5, Math.min(20, Number.isFinite(beatHz) ? beatHz : DEFAULT_BEAT_HZ));
    this.baseHz = clampedBase;
    this.beatHz = clampedBeat;

    if (this.active && this.ctx && this.ctx.state !== 'closed' && this.leftOsc && this.rightOsc) {
      const now = this.ctx.currentTime;
      this.leftOsc.frequency.setTargetAtTime(clampedBase, now, 0.15);
      this.rightOsc.frequency.setTargetAtTime(clampedBase + clampedBeat, now, 0.15);
      this.syncMasterGain();
      return true;
    }

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim('time-dilation-theta', 'BINAURAL');

    const now = ctx.currentTime;
    const leftOsc = ctx.createOscillator();
    const rightOsc = ctx.createOscillator();
    leftOsc.type = 'sine';
    rightOsc.type = 'sine';
    leftOsc.frequency.setValueAtTime(clampedBase, now);
    rightOsc.frequency.setValueAtTime(clampedBase + clampedBeat, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, GAIN_SCALE * this.masterVolume);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.65);

    let leftPan: StereoPannerNode | null = null;
    let rightPan: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      leftPan = ctx.createStereoPanner();
      rightPan = ctx.createStereoPanner();
      leftPan.pan.setValueAtTime(-0.85, now);
      rightPan.pan.setValueAtTime(0.85, now);
      leftOsc.connect(leftPan);
      rightOsc.connect(rightPan);
      leftPan.connect(filter);
      rightPan.connect(filter);
    } else {
      leftOsc.connect(filter);
      rightOsc.connect(filter);
    }

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    leftOsc.start(now);
    rightOsc.start(now);

    this.leftOsc = leftOsc;
    this.rightOsc = rightOsc;
    this.leftPan = leftPan;
    this.rightPan = rightPan;
    this.filter = filter;
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;

    const ctx = this.ctx;
    const left = this.leftOsc;
    const right = this.rightOsc;
    const lPan = this.leftPan;
    const rPan = this.rightPan;
    const filter = this.filter;
    const master = this.masterGain;

    this.leftOsc = null;
    this.rightOsc = null;
    this.leftPan = null;
    this.rightPan = null;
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
        [left, right].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [lPan, rPan, filter, master].forEach(n => {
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
      [left, right].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Ignore
        }
      });
      [lPan, rPan, filter, master].forEach(n => {
        try {
          n?.disconnect();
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
    audioArbiter.release('time-dilation-theta');
  }
}

export const timeDilationAudio = new TimeDilationAudioEngine();
