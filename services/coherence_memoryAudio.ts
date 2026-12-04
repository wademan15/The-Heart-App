/**
 * Opt-in Acoustic Confirmation Engine for CoherenceMemoryModule.
 *
 * Audio Hygiene Guarantees:
 * - Strictly OFF by default on mount.
 * - Registered with the shared AudioArbiter and subscribed to master mute
 *   so toggling global mute immediately disarms UI state (zero UI desync).
 * - Synced in real time with sensoryCueEngine.masterVolume.
 * - Suspends its tracked AudioContext automatically when idle, hidden,
 *   powered off, or stopped.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

export type CoherenceMemoryCueKind = 'snapshot' | 'cadence' | 'sync' | 'export';

const CHANNEL_ID = 'coherence-memory-cues';
const IDLE_SUSPEND_MS = 1800;

class CoherenceMemoryAudioService {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(enabled: boolean) => void>();

  constructor() {
    audioArbiter.register(CHANNEL_ID, 'SYNTH', () => {
      this.disableInternal();
    });

    audioArbiter.subscribeMute(muted => {
      if (muted) {
        this.disableInternal();
      }
    });

    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
    });
  }

  public isEnabled(): boolean {
    return this.enabled && !audioArbiter.isMuted();
  }

  public subscribe(listener: (enabled: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.isEnabled());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const active = this.isEnabled();
    this.listeners.forEach(fn => {
      try {
        fn(active);
      } catch {
        // Isolate subscriber errors
      }
    });
  }

  /**
   * Arms opt-in confirmation chimes. Returns false if global master mute is on
   * so callers can surface feedback without UI desync.
   */
  public enable(): boolean {
    if (audioArbiter.isMuted()) {
      if (this.enabled) this.disableInternal();
      return false;
    }
    if (!this.enabled) {
      this.enabled = true;
      this.notify();
    }
    return true;
  }

  public disable(): void {
    this.disableInternal();
    audioArbiter.release(CHANNEL_ID);
  }

  public suspendIfIdle(): void {
    this.clearIdleTimer();
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private disableInternal(): void {
    const wasEnabled = this.enabled;
    this.enabled = false;
    this.suspendIfIdle();
    if (wasEnabled) {
      this.notify();
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || audioArbiter.isMuted()) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playCue(kind: CoherenceMemoryCueKind): boolean {
    if (!this.enabled || audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    const now = ctx.currentTime;
    const vol = Math.max(0.015, Math.min(0.35, 0.22 * this.masterVolume));

    const triggerPartial = (
      freqHz: number,
      peakScale: number,
      attackSec: number,
      decaySec: number,
      delaySec = 0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz, now + delaySec);

      gain.gain.setValueAtTime(0.0001, now + delaySec);
      gain.gain.linearRampToValueAtTime(vol * peakScale, now + delaySec + attackSec);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delaySec + attackSec + decaySec);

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
      osc.start(now + delaySec);
      osc.stop(now + delaySec + attackSec + decaySec + 0.04);
    };

    switch (kind) {
      case 'snapshot': {
        // Warm rising triad (432 Hz root, fifth, octave)
        triggerPartial(432, 0.72, 0.018, 0.95, 0);
        triggerPartial(540, 0.56, 0.018, 1.0, 0.065);
        triggerPartial(648, 0.62, 0.02, 1.15, 0.13);
        break;
      }
      case 'cadence': {
        // Crisp crystalline fifth
        triggerPartial(528, 0.72, 0.012, 0.95, 0);
        triggerPartial(792, 0.32, 0.012, 0.75, 0.04);
        break;
      }
      case 'sync': {
        // Resonant harmonic double-chime confirming RF profile sync
        triggerPartial(440, 0.64, 0.016, 0.85, 0);
        triggerPartial(660, 0.58, 0.016, 1.05, 0.11);
        break;
      }
      case 'export':
      default: {
        triggerPartial(587.33, 0.58, 0.012, 0.75, 0);
        break;
      }
    }

    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, IDLE_SUSPEND_MS);

    return true;
  }
}

export const coherenceMemoryAudio = new CoherenceMemoryAudioService();
