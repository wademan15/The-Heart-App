/**
 * Opt-In Schumann 7.83 Hz Binaural Reference Audio Engine for SpaceWeatherModule.
 *
 * Audio Hygiene Guarantees:
 * - Strictly OFF by default on mount (never auto-starts).
 * - Clean constant 7.83 Hz textbook Schumann fundamental reference bed
 *   (128 Hz left / 135.83 Hz right, gentle 520 Hz low-pass filter, no unphysical Bz pitch shift).
 * - Registered with the shared AudioArbiter under the 'DRONE' channel group and subscribed
 *   to master mute so preemption or global mute immediately resets UI state (zero UI desync).
 * - Synced continuously with sensoryCueEngine.masterVolume.
 * - Suspends its tracked AudioContext cleanly after fade-out on stop, mute, hide, or power-off.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

const CHANNEL_ID = 'space-weather-schumann';
const SCHUMANN_BEAT_HZ = 7.83;

class SpaceWeatherAudioEngine {
  private ctx: AudioContext | null = null;
  private leftOsc: OscillatorNode | null = null;
  private rightOsc: OscillatorNode | null = null;
  private leftPan: StereoPannerNode | null = null;
  private rightPan: StereoPannerNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private teardownTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      CHANNEL_ID,
      'BINAURAL',
      () => {
        this.stopInternal();
      },
      { label: '7.83 Hz Schumann Binaural', moduleId: 'space_weather' }
    );

    alienAudioEngine.subscribeConfig(() => {
      if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
      const now = this.ctx.currentTime;
      const rootHz = alienAudioEngine.getActiveRootHz();
      try {
        this.leftOsc?.frequency.setTargetAtTime(rootHz, now, 0.16);
        this.rightOsc?.frequency.setTargetAtTime(rootHz + SCHUMANN_BEAT_HZ, now, 0.16);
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
    return this.active && !audioArbiter.isMuted();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.isActive());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const state = this.isActive();
    this.listeners.forEach(fn => {
      try {
        fn(state);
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
      : Math.max(0.0001, 0.085 * this.masterVolume);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.12);
    } catch {
      // Ignore AudioParam race
    }
  }

  /**
   * Starts the constant 7.83 Hz binaural Schumann reference bed.
   * Returns false when global master mute is active so UI never desyncs.
   */
  public start(): boolean {
    if (audioArbiter.isMuted()) {
      if (this.active) this.stopInternal();
      return false;
    }
    if (this.active) return true;

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;

    if (this.teardownTimer !== null) {
      clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(CHANNEL_ID, 'BINAURAL');

    const now = ctx.currentTime;
    const carrierHz = alienAudioEngine.getActiveRootHz();

    const leftOsc = ctx.createOscillator();
    const rightOsc = ctx.createOscillator();
    leftOsc.type = 'sine';
    rightOsc.type = 'sine';
    leftOsc.frequency.setValueAtTime(carrierHz, now);
    rightOsc.frequency.setValueAtTime(carrierHz + SCHUMANN_BEAT_HZ, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(
      Math.max(0.0001, 0.085 * this.masterVolume),
      now + 0.65
    );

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

    const disconnectAll = () => {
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
      if (!this.active && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    };

    if (masterGain && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // Ignore teardown race
      }
      if (this.teardownTimer !== null) {
        clearTimeout(this.teardownTimer);
      }
      this.teardownTimer = setTimeout(() => {
        this.teardownTimer = null;
        disconnectAll();
      }, 260);
    } else {
      disconnectAll();
    }

    if (wasActive) {
      this.notify();
    }
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(CHANNEL_ID);
  }
}

export const spaceWeatherAudio = new SpaceWeatherAudioEngine();
