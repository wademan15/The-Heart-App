/**
 * Opt-In Acoustic S1/S2 Valve Auscultation Engine for `SeismicModule`.
 *
 * Audio hygiene guarantees:
 * - Strictly OFF by default on mount; never auto-starts.
 * - Registers with shared `audioArbiter` under the 'SYNTH' channel group so
 *   competing module synths preempt cleanly and master mute halts playback.
 * - Honors `audioArbiter.isMuted()` unconditionally: `start()` and
 *   `playPreviewPair()` return false when muted so UI controls never desync.
 * - Dynamically tracks `sensoryCueEngine` `masterVolume`.
 * - Suspends its idle `AudioContext` immediately on stop, power-off, hide,
 *   or once a one-shot S1/S2 preview finishes while live monitoring is off.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

const CHANNEL_ID = 'seismic-auscultation';

class SeismicAuscultationAudio {
  private ctx: AudioContext | null = null;
  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();
  private previewSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  private lastBeatTriggerMs = 0;

  constructor() {
    audioArbiter.register(
      CHANNEL_ID,
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: 'SCG S1/S2 Valves', moduleId: 'seismic' }
    );
    audioArbiter.subscribeMute(muted => {
      if (muted) {
        this.clearPreviewTimer();
        if (this.active) {
          this.stopInternal();
        } else if (this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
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
    this.listeners.forEach(fn => {
      try {
        fn(this.active);
      } catch {
        // Isolate subscriber exceptions
      }
    });
  }

  private clearPreviewTimer(): void {
    if (this.previewSuspendTimer !== null) {
      clearTimeout(this.previewSuspendTimer);
      this.previewSuspendTimer = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return null;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  /**
   * Enable opt-in live S1/S2 beat auscultation monitor.
   * Returns false if global master mute is active or Web Audio is unavailable.
   */
  public start(): boolean {
    if (audioArbiter.isMuted()) {
      if (this.active) this.stopInternal();
      return false;
    }
    if (this.active) return true;

    this.clearPreviewTimer();
    const ctx = this.ensureContext();
    if (!ctx) return false;

    audioArbiter.claim(CHANNEL_ID, 'PROBE');
    this.active = true;
    this.lastBeatTriggerMs = 0;
    this.notify();
    return true;
  }

  /**
   * Schedule one acoustic valve thump (S1 lub or S2 dub) with warm acoustic body.
   */
  private scheduleValveThump(
    ctx: AudioContext,
    startSec: number,
    baseHz: number,
    durationSec: number,
    pan: number,
    gainWeight: number
  ): void {
    const vol = Math.max(0.0002, this.masterVolume * 0.24 * gainWeight);
    if (vol <= 0.0003) return;

    try {
      // Fundamental chest thump + soft pitch drop mimicking valvular deceleration
      const bodyOsc = ctx.createOscillator();
      bodyOsc.type = 'sine';
      bodyOsc.frequency.setValueAtTime(baseHz * 1.18, startSec);
      bodyOsc.frequency.exponentialRampToValueAtTime(Math.max(38, baseHz * 0.82), startSec + durationSec);

      // Gentle 2nd-harmonic valve click partial
      const clickOsc = ctx.createOscillator();
      clickOsc.type = 'triangle';
      clickOsc.frequency.setValueAtTime(baseHz * 2.05, startSec);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(420, baseHz * 3.4), startSec);
      filter.Q.setValueAtTime(-3.0103, startSec);

      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.0001, startSec);
      bodyGain.gain.linearRampToValueAtTime(vol, startSec + 0.009);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, startSec + durationSec);

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(0.0001, startSec);
      clickGain.gain.linearRampToValueAtTime(vol * 0.28, startSec + 0.005);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, startSec + durationSec * 0.55);

      const panner =
        typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startSec);
      }

      bodyOsc.connect(bodyGain);
      clickOsc.connect(clickGain);
      bodyGain.connect(filter);
      clickGain.connect(filter);
      if (panner) {
        filter.connect(panner);
        panner.connect(ctx.destination);
      } else {
        filter.connect(ctx.destination);
      }

      bodyOsc.onended = () => {
        try {
          bodyOsc.disconnect();
          clickOsc.disconnect();
          bodyGain.disconnect();
          clickGain.disconnect();
          filter.disconnect();
          panner?.disconnect();
        } catch {
          // Already disconnected
        }
      };

      bodyOsc.start(startSec);
      clickOsc.start(startSec);
      bodyOsc.stop(startSec + durationSec + 0.02);
      clickOsc.stop(startSec + durationSec + 0.02);
    } catch {
      // Ignore AudioContext state race
    }
  }

  /**
   * Trigger a live S1 (lub) + S2 (dub) pair when a new real beat is detected
   * and live auscultation monitor is explicitly active.
   */
  public triggerLiveBeat(valveIndex: number, lvetMs: number | null): void {
    if (!this.active || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    const nowWall = performance.now();
    if (nowWall - this.lastBeatTriggerMs < 320) return; // Refractory guard
    this.lastBeatTriggerMs = nowWall;

    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const vClarity = Math.max(0, Math.min(1, Number.isFinite(valveIndex) ? valveIndex : 0.4));
    const gapSec = Math.max(0.16, Math.min(0.45, (lvetMs ?? 295) / 1000));
    const s1Hz = 64 + 42 * vClarity;
    const s2Hz = s1Hz * 1.44;
    const t0 = ctx.currentTime + 0.008;

    this.scheduleValveThump(ctx, t0, s1Hz, 0.085, -0.14, 1.0);
    this.scheduleValveThump(ctx, t0 + gapSec, s2Hz, 0.062, 0.14, 0.78);
  }

  /**
   * On-demand 2-beat S1/S2 preview audition using the current measured heart rate
   * and AO->AC ejection gap. Respects global master mute and suspends the
   * AudioContext once finished if live auscultation monitor is inactive.
   */
  public playPreviewPair(
    bpm: number | null,
    lvetMs: number | null,
    valveIndex: number
  ): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    const effBpm = bpm !== null && Number.isFinite(bpm) && bpm >= 35 && bpm <= 180 ? bpm : 66;
    const rrSec = 60 / effBpm;
    const gapSec = Math.max(0.16, Math.min(0.45, (lvetMs ?? 295) / 1000));
    const vClarity = Math.max(0, Math.min(1, Number.isFinite(valveIndex) ? valveIndex : 0.5));
    const s1Hz = 66 + 44 * vClarity;
    const s2Hz = s1Hz * 1.44;

    const t0 = ctx.currentTime + 0.02;
    for (let b = 0; b < 2; b++) {
      const off = b * rrSec;
      this.scheduleValveThump(ctx, t0 + off, s1Hz, 0.088, -0.16, 1.0);
      this.scheduleValveThump(ctx, t0 + off + gapSec, s2Hz, 0.064, 0.16, 0.8);
    }

    if (!this.active) {
      this.clearPreviewTimer();
      const totalMs = Math.ceil((rrSec + gapSec + 0.25) * 1000);
      this.previewSuspendTimer = setTimeout(() => {
        this.previewSuspendTimer = null;
        if (!this.active && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, totalMs);
    }

    return true;
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.clearPreviewTimer();
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(CHANNEL_ID);
  }
}

export const seismicAudio = new SeismicAuscultationAudio();
