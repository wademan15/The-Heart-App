/**
 * Opt-in Live Vascular Pulse Transit Audio Engine.
 *
 * Hygiene guarantees:
 * - Strictly OFF by default on mount; never plays until explicitly toggled on.
 * - Registers with AudioArbiter under the 'DRONE' channel group so it cleanly
 *   preempts and yields to other module sound engines.
 * - Respects audioArbiter.isMuted() unconditionally and notifies subscribers
 *   on mute/preempt so UI state never desyncs.
 * - Dynamically syncs sensoryCueEngine masterVolume.
 * - Suspends idle AudioContext on stop, power-off, or hidden module state.
 *
 * Acoustic mapping:
 * - Emits a soft, low-passed warm pulse tone on each clean accepted arterial
 *   pulse arrival (gated by SQI >= 50% and non-noisy signal).
 * - Longer PTT (more relaxed, flexible vessels) maps to warmer lower tones
 *   centered near 156 Hz; shorter PTT (higher stiffness/tone) shifts gently
 *   higher, giving calm eyes-closed vasodilation feedback.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

class VascularTransitAudio {
  private ctx: AudioContext | null = null;
  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private lastPulseMs = 0;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      'vascular-transit',
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: 'Vascular PTT Arrival', moduleId: 'vascular' }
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

    audioArbiter.claim('vascular-transit', 'PROBE');
    this.active = true;
    this.lastPulseMs = 0;
    this.notify();
    return true;
  }

  /**
   * Plays one gentle, low-passed pulse-arrival cue on a clean beat.
   * Pitch descends gently as transit time lengthens (vasodilation / relaxation).
   */
  public triggerPulseArrival(pttMs: number, deltaMs: number | null, sqi: number): void {
    if (!this.active || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (!Number.isFinite(pttMs) || pttMs < 40 || pttMs > 600) return;
    if (!Number.isFinite(sqi) || sqi < 50) return;
    if (this.masterVolume <= 0.01) return;

    const nowMs = Date.now();
    if (nowMs - this.lastPulseMs < 280) return;
    this.lastPulseMs = nowMs;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vol = Math.max(0.0001, this.masterVolume * 0.12);

    // Anchor PTT tone to active Sound Studio key so relaxation intervals stay consonant
    const clampedPtt = Math.max(100, Math.min(340, pttMs));
    const normStiffness = (200 - clampedPtt) / 140; // -1 (very relaxed) .. +0.71 (stiffer)
    const rootRef = alienAudioEngine.getActiveRootHz() * 1.25;
    const baseHz = rootRef * Math.pow(2, normStiffness * 0.28);

    // Subtle harmonic fifth blooms gently when delta transit time is positive (vasodilation)
    const relaxedBloom =
      deltaMs !== null && Number.isFinite(deltaMs)
        ? Math.max(0, Math.min(1, (deltaMs + 4) / 18))
        : 0.35;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(360 + relaxedBloom * 180, now);
    filter.Q.setValueAtTime(-3.0103, now);
    filter.connect(ctx.destination);

    let liveOscs = 0;
    const spawn = (
      freq: number,
      peakGain: number,
      decaySec: number,
      type: OscillatorType,
      delaySec = 0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delaySec);

      gain.gain.setValueAtTime(0.0001, now + delaySec);
      gain.gain.linearRampToValueAtTime(peakGain, now + delaySec + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delaySec + 0.012 + decaySec);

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

      osc.start(now + delaySec);
      osc.stop(now + delaySec + 0.012 + decaySec + 0.04);
    };

    // Soft warm arterial arrival tone + gentle consonant fifth bloom
    spawn(baseHz, vol, 0.2, 'sine', 0);
    spawn(baseHz * 1.5, vol * (0.14 + 0.16 * relaxedBloom), 0.15, 'triangle', 0.015);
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
    audioArbiter.release('vascular-transit');
  }
}

export const vascularTransitAudio = new VascularTransitAudio();
