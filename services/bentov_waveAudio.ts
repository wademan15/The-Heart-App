/**
 * Opt-In Stereo Binaural Aortic Standing-Wave Audio Engine (`bentov_wave`).
 * Registers with the shared AudioArbiter under the 'DRONE' channel group,
 * obeys global master mute unconditionally without UI desync, stays synced
 * to sensoryCueEngine.masterVolume, and suspends its AudioContext when idle.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

export interface BentovAudioState {
  active: boolean;
  carrierHz: number;
  beatHz: number;
}

class BentovWaveBinauralAudio {
  private ctx: AudioContext | null = null;
  private leftOsc: OscillatorNode | null = null;
  private rightOsc: OscillatorNode | null = null;
  private leftPan: StereoPannerNode | null = null;
  private rightPan: StereoPannerNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimerId: number | null = null;
  private pendingCleanup: ((suspendIfIdle: boolean) => void) | null = null;

  private active = false;
  private carrierHz = 136.1;
  private beatHz = 7.12;
  private lastPurityNorm = 0.5;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(state: BentovAudioState) => void>();

  constructor() {
    audioArbiter.register(
      'bentov-wave-binaural',
      'BINAURAL',
      () => {
        this.stopInternal();
      },
      { label: '7.0 Hz Bentov Binaural', moduleId: 'bentov_wave' }
    );

    alienAudioEngine.subscribeConfig(() => {
      if (this.active && this.ctx && this.ctx.state !== 'closed') {
        const rootHz = alienAudioEngine.getActiveRootHz();
        this.update(rootHz, this.beatHz);
      }
    });

    audioArbiter.subscribeMute(muted => {
      if (muted) {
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

  public getState(): BentovAudioState {
    return {
      active: this.active,
      carrierHz: this.carrierHz,
      beatHz: this.beatHz
    };
  }

  public subscribe(listener: (state: BentovAudioState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getState();
    this.listeners.forEach(fn => {
      try {
        fn(snap);
      } catch {
        // Isolate subscriber errors
      }
    });
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.09 * this.masterVolume * (0.85 + 0.25 * this.lastPurityNorm));
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.12);
    } catch {
      // Ignore AudioParam race
    }
  }

  public start(carrierHz: number, beatHz: number): boolean {
    if (audioArbiter.isMuted()) return false;

    const fallbackCarrier = alienAudioEngine.getActiveRootHz();
    const clampedCarrier = Math.max(90, Math.min(440, Number.isFinite(carrierHz) ? carrierHz : fallbackCarrier));
    const clampedBeat = Math.max(4.5, Math.min(10.0, Number.isFinite(beatHz) ? beatHz : 7.12));

    if (this.active) {
      this.update(clampedCarrier, clampedBeat);
      return true;
    }

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;

    if (this.stopTimerId !== null) {
      window.clearTimeout(this.stopTimerId);
      this.stopTimerId = null;
    }
    if (this.pendingCleanup) {
      const fn = this.pendingCleanup;
      this.pendingCleanup = null;
      fn(false);
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim('bentov-wave-binaural', 'BINAURAL');

    const now = ctx.currentTime;
    const leftOsc = ctx.createOscillator();
    const rightOsc = ctx.createOscillator();
    leftOsc.type = 'sine';
    rightOsc.type = 'sine';
    leftOsc.frequency.setValueAtTime(clampedCarrier, now);
    rightOsc.frequency.setValueAtTime(clampedCarrier + clampedBeat, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.09 * this.masterVolume);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.6);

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
    this.carrierHz = clampedCarrier;
    this.beatHz = clampedBeat;
    this.active = true;
    this.notify();
    return true;
  }

  public update(carrierHz: number, beatHz: number, purityPct?: number): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;

    const clampedCarrier = Math.max(90, Math.min(440, Number.isFinite(carrierHz) ? carrierHz : this.carrierHz));
    const clampedBeat = Math.max(4.5, Math.min(10.0, Number.isFinite(beatHz) ? beatHz : this.beatHz));
    const now = this.ctx.currentTime;

    try {
      this.leftOsc?.frequency.setTargetAtTime(clampedCarrier, now, 0.16);
      this.rightOsc?.frequency.setTargetAtTime(clampedCarrier + clampedBeat, now, 0.16);

      if (typeof purityPct === 'number' && Number.isFinite(purityPct)) {
        this.lastPurityNorm = Math.max(0, Math.min(1, purityPct / 100));
        this.filter?.frequency.setTargetAtTime(520 + this.lastPurityNorm * 220, now, 0.35);
      }

      const targetGain = Math.max(0.0001, 0.09 * this.masterVolume * (0.85 + 0.25 * this.lastPurityNorm));
      this.masterGain?.gain.setTargetAtTime(targetGain, now, 0.2);
    } catch {
      // Ignore AudioParam race
    }

    this.carrierHz = clampedCarrier;
    this.beatHz = clampedBeat;
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;

    const ctx = this.ctx;
    const leftOsc = this.leftOsc;
    const rightOsc = this.rightOsc;
    const leftPan = this.leftPan;
    const rightPan = this.rightPan;
    const filter = this.filter;
    const masterGain = this.masterGain;

    this.leftOsc = null;
    this.rightOsc = null;
    this.leftPan = null;
    this.rightPan = null;
    this.filter = null;
    this.masterGain = null;

    const cleanupNodes = (suspendIfIdle: boolean) => {
      [leftOsc, rightOsc].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Already stopped
        }
      });
      [leftPan, rightPan, filter, masterGain].forEach(n => {
        try {
          n?.disconnect();
        } catch {
          // Already disconnected
        }
      });
      if (suspendIfIdle && !this.active && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    };

    if (this.stopTimerId !== null) {
      window.clearTimeout(this.stopTimerId);
      this.stopTimerId = null;
    }
    if (this.pendingCleanup) {
      const prevFn = this.pendingCleanup;
      this.pendingCleanup = null;
      prevFn(false);
    }

    if (masterGain && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // Ignore teardown race
      }
      this.pendingCleanup = cleanupNodes;
      this.stopTimerId = window.setTimeout(() => {
        this.stopTimerId = null;
        this.pendingCleanup = null;
        cleanupNodes(true);
      }, 260);
    } else {
      cleanupNodes(true);
    }

    if (wasActive) {
      this.notify();
    }
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('bentov-wave-binaural');
  }
}

export const bentovWaveAudio = new BentovWaveBinauralAudio();
