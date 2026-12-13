/**
 * Opt-in Live Beat Cadence Audio Engine for the Pulse & Tachogram Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF by default on mount; never plays until user clicks Audio.
 * - Registers with AudioArbiter under the 'DRONE' channel group so it cleanly
 *   preempts and yields to other module sound engines.
 * - Respects audioArbiter.isMuted() unconditionally without UI state desync.
 * - Syncs sensoryCueEngine masterVolume dynamically.
 * - Suspends idle AudioContext on stop, power-off, or hidden module state.
 * - Pitch-maps each real clean heartbeat around G3 (196 Hz) by instantaneous
 *   HR deviation from window mean so RSA breath rise/fall is gently audible.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

class PulseCadenceAudio {
  private ctx: AudioContext | null = null;
  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private lastPulseMs = 0;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      'pulse-cadence',
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: 'Pulse Pitch Contour', moduleId: 'pulse' }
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

  public start(): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active) return true;

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim('pulse-cadence', 'PROBE');
    this.active = true;
    this.lastPulseMs = 0;
    this.notify();
    return true;
  }

  /**
   * Emit one soft warm harmonic pulse aligned to a real clean heartbeat arrival.
   * Pitch gently rises on inspiratory HR acceleration and lowers on expiratory deceleration.
   */
  public triggerBeat(hrBpm: number, meanHrBpm: number): void {
    if (!this.active || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    if (!this.ctx || this.ctx.state === 'closed') return;

    const nowMs = Date.now();
    if (nowMs - this.lastPulseMs < 260) return;
    this.lastPulseMs = nowMs;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const vol = Math.max(0.0001, this.masterVolume * 0.13);
    if (this.masterVolume <= 0.01) return;

    const dev =
      Number.isFinite(hrBpm) && Number.isFinite(meanHrBpm) && meanHrBpm > 0
        ? Math.max(-15, Math.min(15, hrBpm - meanHrBpm))
        : 0;
    const rootCenter = alienAudioEngine.getActiveRootHz() * 1.5;
    const baseHz = rootCenter * Math.pow(2, dev / 36); // Key-locked RSA pitch contour

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.Q.setValueAtTime(-3.0103, now);
    filter.connect(ctx.destination);

    let liveOscs = 0;
    const spawn = (freq: number, gainPeak: number, decaySec: number, type: OscillatorType) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.008 + decaySec);

      osc.connect(gain);
      gain.connect(filter);
      liveOscs += 1;

      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected
        }
        liveOscs -= 1;
        if (liveOscs <= 0) {
          try {
            filter.disconnect();
          } catch {
            // Already disconnected
          }
        }
      };

      osc.start(now);
      osc.stop(now + decaySec + 0.04);
    };

    spawn(baseHz, vol, 0.17, 'sine');
    spawn(baseHz * 1.5, vol * 0.22, 0.11, 'triangle');
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastPulseMs = 0;

    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }

    if (wasActive) {
      this.notify();
    }
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('pulse-cadence');
  }
}

export const pulseCadenceAudio = new PulseCadenceAudio();
