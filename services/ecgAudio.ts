/**
 * Opt-In QRS Beat Click Audio Engine for the Live ECG Module.
 *
 * Strictly silent on mount until explicitly toggled on by the user.
 * - Registers with the shared `audioArbiter` under the 'SYNTH' channel group.
 * - Honors `audioArbiter.isMuted()` unconditionally without UI desync.
 * - Tracks `sensoryCueEngine` masterVolume dynamically.
 * - Suspends its idle AudioContext immediately on stop, power-off, or hide.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

const AUDIO_ID = 'ecg_qrs_click';

class EcgBeatAudioService {
  private ctx: AudioContext | null = null;
  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      AUDIO_ID,
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: 'ECG QRS Click', moduleId: 'ecg' }
    );
    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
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

  /**
   * Enable opt-in QRS click audio. Returns false if global master mute is active
   * or Web Audio is unavailable, preventing UI state desync.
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
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(AUDIO_ID, 'PROBE');
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Emit a soft, warm note in the chosen key on each measured beat, never a monitor beep; volume follows `sensoryCueEngine.masterVolume`.
   */
  public triggerBeat(): void {
    if (!this.active || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const peakGain = Math.max(0.0002, 0.08 * this.masterVolume);
    if (peakGain <= 0.0003) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(alienAudioEngine.getActiveRootHz() * 2, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected
        }
      };

      osc.start(now);
      osc.stop(now + 0.26);
    } catch {
      // Ignore Web Audio teardown races
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    const ctx = this.ctx;
    if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(AUDIO_ID);
  }
}

export const ecgBeatAudio = new EcgBeatAudioService();
