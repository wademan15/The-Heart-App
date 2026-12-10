/**
 * Dedicated Precision Web Audio Synth for the Interoception & HEP Lab.
 *
 * Design invariants:
 * - Strictly opt-in: never starts or creates an AudioContext on mount.
 * - Registers with the shared `audioArbiter` under channel group `'SYNTH'`, which:
 *   (a) respects global master mute unconditionally,
 *   (b) stops competing heartbeat/ECG click synths so blind interoception trials never leak pulse sound,
 *   (c) preserves `'PACER'` breath audio so Exhale-Gated HEP works smoothly alongside the Breath Pacer.
 * - Syncs output gain continuously to `sensoryCueEngine` `masterVolume`.
 * - Tracks every scheduled oscillator so Cancel / Power-Off / Hide / Mute immediately silences pending tones.
 * - Suspends its AudioContext cleanly when stopped or idle.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

export type InteroChimeKind = 'open' | 'close' | 'hit' | 'miss' | 'lock';

const CHANNEL_ID = 'interoception-lab';

interface TrackedVoice {
  osc: OscillatorNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
}

class InteroceptionLabAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private activeVoices = new Set<TrackedVoice>();
  private idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  private preemptListeners = new Set<(reason: 'MUTED' | 'PREEMPTED') => void>();

  constructor() {
    audioArbiter.register(
      CHANNEL_ID,
      'SOLO_LAB',
      () => {
        this.stopInternal(true, 'PREEMPTED');
      },
      { label: 'Interoception Trial', moduleId: 'interoception_lab' },
    );

    audioArbiter.subscribeMute(muted => {
      if (muted) {
        this.stopInternal(true, 'MUTED');
      }
    });

    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain();
    });
  }

  public isMuted(): boolean {
    return audioArbiter.isMuted();
  }

  public subscribePreempt(listener: (reason: 'MUTED' | 'PREEMPTED') => void): () => void {
    this.preemptListeners.add(listener);
    return () => {
      this.preemptListeners.delete(listener);
    };
  }

  private notifyPreempt(reason: 'MUTED' | 'PREEMPTED'): void {
    this.preemptListeners.forEach(fn => fn(reason));
  }

  private syncMasterGain(): void {
    if (!this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      const target = audioArbiter.isMuted() ? 0.0001 : Math.max(0.0001, this.masterVolume);
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    } catch {
      // Ignore AudioParam race
    }
  }

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      const created = createAudioContext();
      if (!created) return null;
      this.ctx = created;
      const mg = created.createGain();
      mg.gain.setValueAtTime(Math.max(0.0001, this.masterVolume), created.currentTime);
      mg.connect(created.destination);
      this.masterGain = mg;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }

    return this.ctx;
  }

  private scheduleIdleSuspend(afterMs = 1800): void {
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
    }
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = null;
      if (this.activeVoices.size === 0 && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
        audioArbiter.release(CHANNEL_ID);
      }
    }, Math.max(300, afterMs));
  }

  private spawnPartial(
    ctx: AudioContext,
    startSec: number,
    freqHz: number,
    peakGain: number,
    attackSec: number,
    decaySec: number,
    type: OscillatorType = 'sine',
    pan = 0
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqHz, startSec);

    gain.gain.setValueAtTime(0.0001, startSec);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startSec + attackSec);
    gain.gain.exponentialRampToValueAtTime(0.0001, startSec + attackSec + decaySec);

    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.001) {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startSec);
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(this.masterGain);
    } else {
      osc.connect(gain);
      gain.connect(this.masterGain);
    }

    const voice: TrackedVoice = { osc, gain, panner };
    this.activeVoices.add(voice);

    osc.onended = () => {
      this.activeVoices.delete(voice);
      try {
        osc.disconnect();
        gain.disconnect();
        panner?.disconnect();
      } catch {
        // Already disconnected
      }
    };

    osc.start(startSec);
    osc.stop(startSec + attackSec + decaySec + 0.03);
  }

  /**
   * Claim the SYNTH channel so competing heartbeat click synths stop during blind tests
   * without touching the running Breath Pacer ('PACER' channel).
   */
  public claimForTrial(): boolean {
    if (audioArbiter.isMuted()) return false;
    audioArbiter.claim(CHANNEL_ID, 'SOLO_LAB');
    audioArbiter.setBlindTrialLock('interoception-lab', true);
    return true;
  }

  /**
   * Schedule an exact Whitehead R-peak acoustic pulse at `offsetMs` from now.
   * Returns false if muted or audio context unavailable.
   */
  public scheduleWhiteheadTone(
    offsetMs: number,
    freqHz = 587.33,
    durationMs = 60,
    pan = 0
  ): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    audioArbiter.claim(CHANNEL_ID, 'SOLO_LAB');
    audioArbiter.setBlindTrialLock('interoception-lab', true);
    this.syncMasterGain();

    const clampedOffsetMs = Math.max(0, Math.min(1800, offsetMs));
    const startSec = ctx.currentTime + clampedOffsetMs / 1000;
    const durSec = Math.max(0.025, durationMs / 1000);
    const attackSec = 0.006;
    const decaySec = Math.max(0.02, durSec - attackSec);

    this.spawnPartial(ctx, startSec, freqHz, 0.24, attackSec, decaySec, 'sine', pan);
    this.scheduleIdleSuspend(clampedOffsetMs + durationMs + 1600);
    return true;
  }

  /**
   * Play a gentle, opt-in protocol chime (opening crystal, closing singing bowl, or trial lock/release).
   */
  public playChime(kind: InteroChimeKind): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    audioArbiter.claim(CHANNEL_ID, 'SOLO_LAB');
    audioArbiter.setBlindTrialLock('interoception-lab', true);
    this.syncMasterGain();
    const now = ctx.currentTime;

    switch (kind) {
      case 'open': {
        this.spawnPartial(ctx, now, 528, 0.16, 0.012, 1.05, 'sine');
        this.spawnPartial(ctx, now, 1056, 0.04, 0.01, 0.65, 'sine');
        this.scheduleIdleSuspend(1600);
        break;
      }
      case 'close': {
        this.spawnPartial(ctx, now, 256, 0.21, 0.032, 2.0, 'sine');
        this.spawnPartial(ctx, now, 256 * 2.756, 0.06, 0.02, 1.3, 'sine');
        this.spawnPartial(ctx, now, 256 * 1.004, 0.075, 0.035, 1.85, 'sine');
        this.scheduleIdleSuspend(2400);
        break;
      }
      case 'hit':
      case 'lock': {
        const f = kind === 'hit' ? 528 : 440;
        this.spawnPartial(ctx, now, f, 0.13, 0.018, 0.95, 'sine');
        this.spawnPartial(ctx, now + 0.07, f * 1.25, 0.11, 0.018, 1.0, 'sine');
        this.spawnPartial(ctx, now + 0.14, f * 1.5, 0.12, 0.018, 1.15, 'sine');
        this.scheduleIdleSuspend(1700);
        break;
      }
      case 'miss': {
        this.spawnPartial(ctx, now, 396, 0.11, 0.015, 0.6, 'sine');
        this.spawnPartial(ctx, now + 0.11, 330, 0.13, 0.02, 0.95, 'sine');
        this.scheduleIdleSuspend(1500);
        break;
      }
    }
    return true;
  }

  private stopInternal(notify: boolean, reason: 'MUTED' | 'PREEMPTED' = 'PREEMPTED'): void {
    audioArbiter.setBlindTrialLock('interoception-lab', false);
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }

    const hadVoices = this.activeVoices.size > 0;
    this.activeVoices.forEach(v => {
      try {
        v.osc.onended = null;
        v.osc.stop();
        v.osc.disconnect();
        v.gain.disconnect();
        v.panner?.disconnect();
      } catch {
        // Already stopped/disconnected
      }
    });
    this.activeVoices.clear();

    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }

    if (notify && (hadVoices || reason === 'MUTED')) {
      this.notifyPreempt(reason);
    }
  }

  /** Stop all scheduled & sounding voices immediately and suspend the AudioContext. */
  public stop(): void {
    this.stopInternal(false);
    audioArbiter.release(CHANNEL_ID);
  }

  /** Suspend AudioContext immediately if idle (called on trial end, hide, or power-off). */
  public suspendIfIdle(): void {
    if (this.activeVoices.size === 0 && this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
      audioArbiter.setBlindTrialLock('interoception-lab', false);
      audioArbiter.release(CHANNEL_ID);
    }
  }
}

export const interoceptionAudio = new InteroceptionLabAudio();
