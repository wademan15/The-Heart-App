/**
 * Opt-In Native Electromechanical S1/S2 & Helical Harmonic Audio Engine (`hvmb_heart`).
 *
 * - Strictly OFF by default on mount (never plays until explicitly enabled).
 * - Registers with shared `audioArbiter` under the 'DRONE' channel group.
 * - Obeys `audioArbiter.isMuted()` unconditionally without UI desync.
 * - Stays synced to `sensoryCueEngine.masterVolume`.
 * - Schedules real beat-locked S1 (IVC / mitral closure at PEP) and S2
 *   (end-systole / aortic closure at PEP + LVET) acoustic valve taps over
 *   a serene low-passed harmonic fifth bed.
 * - Suspends its AudioContext cleanly when stopped, hidden, powered off, or preempted.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

export interface HvmbAudioState {
  active: boolean;
  valveCadenceEnabled: boolean;
  lastPepMs: number;
  lastLvetMs: number;
}

class HvmbHeartAudioEngine {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private bedGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private stopTimerId: number | null = null;
  private pendingCleanup: ((suspendIfIdle: boolean) => void) | null = null;

  private active = false;
  private valveCadenceEnabled = true;
  private lastPepMs = 92;
  private lastLvetMs = 285;
  private coherenceNorm = 0.5;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(state: HvmbAudioState) => void>();

  constructor() {
    audioArbiter.register(
      'hvmb-heart-audio',
      'PROBE',
      () => {
        this.stopInternal();
      },
      { label: '3D HVMB Valves', moduleId: 'hvmb_heart' }
    );
    alienAudioEngine.subscribeConfig(() => this.syncMasterGain());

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

  public getState(): HvmbAudioState {
    return {
      active: this.active,
      valveCadenceEnabled: this.valveCadenceEnabled,
      lastPepMs: this.lastPepMs,
      lastLvetMs: this.lastLvetMs
    };
  }

  public subscribe(listener: (state: HvmbAudioState) => void): () => void {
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
    const target =
      audioArbiter.isMuted() || alienAudioEngine.isActive()
        ? 0.0001
        : Math.max(0.0001, 0.075 * this.masterVolume * (0.85 + 0.25 * this.coherenceNorm));
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.14);
    } catch {
      // Ignore AudioParam scheduling race
    }
  }

  public setValveCadenceEnabled(enabled: boolean): void {
    if (this.valveCadenceEnabled === enabled) return;
    this.valveCadenceEnabled = enabled;
    this.notify();
  }

  public start(opts?: { valveCadenceEnabled?: boolean; coherencePct?: number }): boolean {
    if (audioArbiter.isMuted()) return false;

    if (typeof opts?.valveCadenceEnabled === 'boolean') {
      this.valveCadenceEnabled = opts.valveCadenceEnabled;
    }
    if (typeof opts?.coherencePct === 'number' && Number.isFinite(opts.coherencePct)) {
      this.coherenceNorm = Math.max(0, Math.min(1, opts.coherencePct / 100));
    }

    if (this.active) {
      this.syncMasterGain();
      this.notify();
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

    audioArbiter.claim('hvmb-heart-audio', 'PROBE');

    const now = ctx.currentTime;
    const rootOsc = ctx.createOscillator();
    const fifthOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    fifthOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(128, now);
    fifthOsc.frequency.setValueAtTime(192, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.45, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340 + this.coherenceNorm * 260, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.65, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.075 * this.masterVolume);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.55);

    rootOsc.connect(filter);
    fifthOsc.connect(fifthGain);
    fifthGain.connect(filter);
    filter.connect(bedGain);
    bedGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.fifthGain = fifthGain;
    this.filter = filter;
    this.bedGain = bedGain;
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly updates the harmonic warmth from live helical coherence (0..100).
   */
  public updateCoherence(coherencePct: number): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    if (!Number.isFinite(coherencePct)) return;
    this.coherenceNorm = Math.max(0, Math.min(1, coherencePct / 100));
    const now = this.ctx.currentTime;
    try {
      this.filter?.frequency.setTargetAtTime(340 + this.coherenceNorm * 260, now, 0.35);
      this.syncMasterGain();
    } catch {
      // Ignore AudioParam race
    }
  }

  /**
   * Triggers a single physiological S1 ("lub" at PEP) -> S2 ("dub" at PEP + LVET)
   * electromechanical valve pair anchored to the incoming R-peak.
   */
  public triggerBeat(pepMs: number, lvetMs: number, coherencePct?: number): void {
    if (!this.active || !this.valveCadenceEnabled || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const safePep = Math.max(40, Math.min(180, Number.isFinite(pepMs) && pepMs > 0 ? pepMs : 92));
    const safeLvet = Math.max(160, Math.min(380, Number.isFinite(lvetMs) && lvetMs > 0 ? lvetMs : 285));
    this.lastPepMs = Math.round(safePep);
    this.lastLvetMs = Math.round(safeLvet);

    if (typeof coherencePct === 'number' && Number.isFinite(coherencePct)) {
      this.updateCoherence(coherencePct);
    }

    const now = ctx.currentTime;
    const vol = Math.max(0.005, this.masterVolume * 0.16);
    this.scheduleValveTap(ctx, now + safePep / 1000, 68, 0.085, vol);
    this.scheduleValveTap(ctx, now + (safePep + safeLvet) / 1000, 112, 0.065, vol * 0.78);
  }

  /**
   * One-shot preview of the S1 -> S2 electromechanical valve cadence for the audio drawer.
   * Respects global master mute and suspends idle context after playback if drone is inactive.
   */
  public previewValvePair(pepMs = 92, lvetMs = 285): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const safePep = Math.max(40, Math.min(180, Number.isFinite(pepMs) && pepMs > 0 ? pepMs : 92));
    const safeLvet = Math.max(160, Math.min(380, Number.isFinite(lvetMs) && lvetMs > 0 ? lvetMs : 285));
    const now = ctx.currentTime + 0.02;
    const vol = Math.max(0.01, this.masterVolume * 0.18);

    this.scheduleValveTap(ctx, now + safePep / 1000, 68, 0.09, vol);
    this.scheduleValveTap(ctx, now + (safePep + safeLvet) / 1000, 112, 0.07, vol * 0.8);

    if (!this.active) {
      const suspendAfterMs = Math.round(safePep + safeLvet + 260);
      window.setTimeout(() => {
        if (!this.active && this.ctx === ctx && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, suspendAfterMs);
    }
    return true;
  }

  private scheduleValveTap(
    ctx: AudioContext,
    startTime: number,
    freqHz: number,
    decaySec: number,
    peakGain: number
  ): void {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz * 1.18, startTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(36, freqHz * 0.78), startTime + decaySec);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);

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
      osc.start(startTime);
      osc.stop(startTime + decaySec + 0.02);
    } catch {
      // Ignore scheduling errors on teardown
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;

    const ctx = this.ctx;
    const rootOsc = this.rootOsc;
    const fifthOsc = this.fifthOsc;
    const fifthGain = this.fifthGain;
    const filter = this.filter;
    const bedGain = this.bedGain;
    const masterGain = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.fifthGain = null;
    this.filter = null;
    this.bedGain = null;
    this.masterGain = null;

    const cleanupNodes = (suspendIfIdle: boolean) => {
      [rootOsc, fifthOsc].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Already stopped
        }
      });
      [fifthGain, filter, bedGain, masterGain].forEach(n => {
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
        masterGain.gain.setTargetAtTime(0.0001, now, 0.07);
      } catch {
        // Ignore teardown race
      }
      this.pendingCleanup = cleanupNodes;
      this.stopTimerId = window.setTimeout(() => {
        this.stopTimerId = null;
        this.pendingCleanup = null;
        cleanupNodes(true);
      }, 240);
    } else {
      cleanupNodes(true);
    }

    if (wasActive) {
      this.notify();
    }
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('hvmb-heart-audio');
  }
}

export const hvmbHeartAudio = new HvmbHeartAudioEngine();
