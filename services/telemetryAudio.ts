/**
 * Opt-In Eyes-Closed Setup & Integrity Audio Monitor for the Hardware Telemetry Module.
 *
 * Hygiene guarantees:
 * - Strictly OFF by default on mount; never plays sound until explicitly enabled.
 * - Registers with AudioArbiter under the 'DRONE' channel group so it yields cleanly
 *   to other module audio engines and preempts cleanly when claimed.
 * - Unconditionally obeys audioArbiter.isMuted() and syncs mute state to subscribers
 *   with zero UI desync.
 * - Dynamically tracks sensoryCueEngine masterVolume.
 * - Suspends idle AudioContext on stop, power-off, hide, or unmount.
 */

import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

export type TelemetryCueKind = 'clean' | 'caution' | 'alert' | 'check_pass' | 'check_fail';

class TelemetryMonitorAudio {
  private ctx: AudioContext | null = null;
  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private lastCueMs = 0;
  private previewSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      'telemetry-monitor',
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: 'Strap Signal Monitor', moduleId: 'telemetry' }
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

  public start(): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active) return true;

    const ctx = this.ensureContext();
    if (!ctx) return false;

    if (this.previewSuspendTimer) {
      clearTimeout(this.previewSuspendTimer);
      this.previewSuspendTimer = null;
    }

    audioArbiter.claim('telemetry-monitor', 'PROBE');
    this.active = true;
    this.lastCueMs = 0;
    this.notify();
    return true;
  }

  /**
   * Emit one calm acoustic cue while the monitor is active.
   * Respects master mute and masterVolume unconditionally.
   */
  public emitCue(kind: TelemetryCueKind, opts?: { forceCadence?: boolean }): boolean {
    if (!this.active || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return false;
    const nowMs = Date.now();
    if (!opts?.forceCadence && nowMs - this.lastCueMs < 900) return false;
    this.lastCueMs = nowMs;
    return this.playTonePattern(kind);
  }

  /**
   * Audition a cue from the opt-in audio drawer, then suspend the AudioContext cleanly
   * if the continuous monitor is not running.
   */
  public preview(kind: TelemetryCueKind = 'clean'): boolean {
    if (audioArbiter.isMuted()) return false;
    const played = this.playTonePattern(kind);
    if (played && !this.active && this.ctx) {
      if (this.previewSuspendTimer) clearTimeout(this.previewSuspendTimer);
      const ctxRef = this.ctx;
      this.previewSuspendTimer = setTimeout(() => {
        this.previewSuspendTimer = null;
        if (!this.active && ctxRef.state === 'running') {
          ctxRef.suspend().catch(() => {});
        }
      }, 950);
    }
    return played;
  }

  private playTonePattern(kind: TelemetryCueKind): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.masterVolume <= 0.01) return false;

    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return false;

    const now = ctx.currentTime;
    const vol = Math.max(0.0001, this.masterVolume * 0.14);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, now);
    filter.Q.setValueAtTime(-3.0103, now);
    filter.connect(ctx.destination);

    let liveOscs = 0;
    const note = (
      freqHz: number,
      gainScale: number,
      delaySec: number,
      decaySec: number,
      type: OscillatorType = 'sine'
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqHz, now + delaySec);

      gain.gain.setValueAtTime(0.0001, now + delaySec);
      gain.gain.linearRampToValueAtTime(vol * gainScale, now + delaySec + 0.012);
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
      osc.stop(now + delaySec + decaySec + 0.05);
    };

    switch (kind) {
      case 'clean':
        // Warm grounded single harmonic pulse (A3 + soft fifth E4)
        note(220, 0.85, 0, 0.24, 'sine');
        note(330, 0.35, 0.015, 0.2, 'sine');
        break;
      case 'caution':
        // Gentle mid-low amber pulse (D3)
        note(174.61, 0.75, 0, 0.22, 'triangle');
        break;
      case 'alert':
        // Soft descending two-note contact/dropout warning (F3 -> C3)
        note(174.61, 0.85, 0, 0.16, 'triangle');
        note(130.81, 0.9, 0.14, 0.24, 'sine');
        break;
      case 'check_pass':
        // Consonant rising triad (C4 -> E4 -> G4)
        note(261.63, 0.8, 0, 0.32, 'sine');
        note(329.63, 0.75, 0.09, 0.36, 'sine');
        note(392.0, 0.85, 0.18, 0.48, 'sine');
        break;
      case 'check_fail':
        // Calm neutral two-tone review signal (E3 -> D3)
        note(164.81, 0.8, 0, 0.24, 'sine');
        note(146.83, 0.8, 0.16, 0.32, 'sine');
        break;
    }

    return true;
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastCueMs = 0;

    if (this.previewSuspendTimer) {
      clearTimeout(this.previewSuspendTimer);
      this.previewSuspendTimer = null;
    }

    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }

    if (wasActive) {
      this.notify();
    }
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('telemetry-monitor');
  }
}

export const telemetryMonitorAudio = new TelemetryMonitorAudio();
