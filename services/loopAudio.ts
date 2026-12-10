/**
 * Opt-In Dipole Beat Ping Audio Engine for the Cardiac Phase Loop Module.
 *
 * Strictly silent on mount until explicitly enabled by the user.
 * - Registers with the shared `audioArbiter` under the 'SYNTH' channel group.
 * - Respects `audioArbiter.isMuted()` unconditionally without UI state desync.
 * - Tracks `sensoryCueEngine` masterVolume dynamically.
 * - Suspends its idle AudioContext immediately on stop, power-off, or hide.
 *
 * Acoustic mapping:
 * - Clean beat matching morphology reference: warm crystalline sine ping (432..540 Hz
 *   scaled gently by morphology correlation) with rapid low-fatigue decay.
 * - Outlier / ectopic / noisy beat: distinct muted low-register pulse (~210 Hz) so
 *   eyes-closed users hear morphology departures immediately.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

const AUDIO_ID = 'loop_dipole_ping';

class LoopDipoleAudioService {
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
      { label: 'VCG Loop Ping', moduleId: 'loop' }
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
   * Enable opt-in Dipole Beat Ping audio. Returns false if global master mute is
   * active or Web Audio is unavailable, preventing UI state desync.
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
   * Emit a soft beat ping scaled by `sensoryCueEngine.masterVolume`.
   * @param corr Morphology Pearson correlation (0..1)
   * @param odd True when the beat was flagged as a morphology or amplitude outlier
   */
  public triggerBeat(corr: number, odd: boolean): void {
    if (!this.active || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const peakGain = Math.max(0.0002, (odd ? 0.065 : 0.072) * this.masterVolume);
    if (peakGain <= 0.0003) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      const rootHz = alienAudioEngine.getActiveRootHz();
      if (odd) {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(rootHz * 1.5, now);
        osc.frequency.exponentialRampToValueAtTime(rootHz * 1.125, now + 0.08);
      } else {
        const clampedCorr = Number.isFinite(corr) ? Math.max(0.75, Math.min(1, corr)) : 0.9;
        const norm = (clampedCorr - 0.75) / 0.25; // 0..1
        const freq = rootHz * (2.5 + norm * 0.5); // Key-locked major-third to fifth octave
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
      }

      const dur = odd ? 0.085 : 0.095;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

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
      osc.stop(now + dur + 0.01);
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

export const loopDipoleAudio = new LoopDipoleAudioService();
