/**
 * Opt-in Acoustic Cue Engine for the Pre-Stimulus Anticipation Lab (eyes-closed runs).
 *
 * Design invariants:
 * - Strictly opt-in: never creates or resumes an AudioContext until explicitly triggered.
 * - Registers with `audioArbiter` under `'SYNTH'` and unconditionally enforces `audioArbiter.isMuted()`.
 * - Subscribes to `audioArbiter.subscribeMute` and channel preemption so React UI never desyncs.
 * - Syncs effective output gain live with `sensoryCueEngine` `masterVolume` * local `volume`.
 * - Tracks all scheduled oscillators/noise sources for immediate silence on stop/mute/hide/power-off.
 * - Suspends its AudioContext cleanly when stopped or after cue tails finish.
 */
import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import { sensoryCueEngine } from './sensoryCueEngine.ts';

const CHANNEL_ID = 'prestimulus-lab-stimuli';

interface TrackedNode {
  source: AudioScheduledSourceNode;
  nodes: AudioNode[];
}

export type PreStimulusAudioInterruptReason = 'MUTED' | 'PREEMPTED';

class PreStimulusLabAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private localVolume = 0.5;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private activeNodes = new Set<TrackedNode>();
  private idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  private interruptListeners = new Set<(reason: PreStimulusAudioInterruptReason) => void>();

  constructor() {
    audioArbiter.register(
      CHANNEL_ID,
      'SOLO_LAB',
      () => {
        this.stopInternal(true, 'PREEMPTED');
      },
      { label: 'Pre-Stimulus Cues', moduleId: 'prestimulus_lab' },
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
      this.syncGain();
    });
  }

  public setBlindLock(locked: boolean): void {
    audioArbiter.setBlindTrialLock('prestimulus-lab', locked);
  }

  public isMuted(): boolean {
    return audioArbiter.isMuted();
  }

  public subscribeInterrupt(listener: (reason: PreStimulusAudioInterruptReason) => void): () => void {
    this.interruptListeners.add(listener);
    return () => {
      this.interruptListeners.delete(listener);
    };
  }

  private notifyInterrupt(reason: PreStimulusAudioInterruptReason): void {
    this.interruptListeners.forEach(fn => fn(reason));
  }

  private effectiveGain(): number {
    if (audioArbiter.isMuted()) return 0.0001;
    return Math.max(0.0001, this.localVolume * this.masterVolume);
  }

  private syncGain(): void {
    if (!this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    try {
      this.masterGain.gain.setTargetAtTime(this.effectiveGain(), this.ctx.currentTime, 0.04);
    } catch {
      // Ignore AudioParam timing race
    }
  }

  public setVolume(v: number): void {
    this.localVolume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
    this.syncGain();
  }

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      const created = createAudioContext();
      if (!created) return null;
      this.ctx = created;
      const mg = created.createGain();
      mg.gain.setValueAtTime(this.effectiveGain(), created.currentTime);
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

  private scheduleIdleSuspend(afterMs = 1500): void {
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
    }
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = null;
      if (this.activeNodes.size === 0 && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
        audioArbiter.release(CHANNEL_ID);
      }
    }, Math.max(300, afterMs));
  }

  private track(source: AudioScheduledSourceNode, extraNodes: AudioNode[]): void {
    const entry: TrackedNode = { source, nodes: extraNodes };
    this.activeNodes.add(entry);
    source.onended = () => {
      this.activeNodes.delete(entry);
      try {
        source.disconnect();
        extraNodes.forEach(n => n.disconnect());
      } catch {
        // Already disconnected
      }
    };
  }

  private playTone(freq: number, startOffset: number, dur: number, peak: number, attack: number): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;

    audioArbiter.claim(CHANNEL_ID, 'SOLO_LAB');
    audioArbiter.setSoundscapeDuck('prestimulus-lab', 0.12);
    this.syncGain();

    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    this.track(osc, [g]);
    return true;
  }

  /** Identical neutral 396 Hz anchor marking the start of every 5 s blind anticipation window. */
  public playAnchor(): boolean {
    const ok = this.playTone(396, 0, 0.18, 0.08, 0.02);
    if (ok) this.scheduleIdleSuspend(650);
    return ok;
  }

  /** Soft two-tone sine swell for Calm reveals. */
  public playCalm(): boolean {
    const a = this.playTone(264, 0, 2.4, 0.16, 0.45);
    const b = this.playTone(396, 0.05, 2.2, 0.1, 0.5);
    if (a || b) this.scheduleIdleSuspend(2800);
    return a || b;
  }

  /** Distinct but non-shrill band-passed noise whoosh for Arousing reveals. */
  public playArousing(): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;

    audioArbiter.claim(CHANNEL_ID, 'SOLO_LAB');
    audioArbiter.setSoundscapeDuck('prestimulus-lab', 0.12);
    this.syncGain();

    const dur = 0.7;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 1.2;

    const g = ctx.createGain();
    const t0 = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.32, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
    this.track(src, [bp, g]);
    this.scheduleIdleSuspend(1150);
    return true;
  }

  private stopInternal(notify: boolean, reason: PreStimulusAudioInterruptReason = 'PREEMPTED'): void {
    audioArbiter.setBlindTrialLock('prestimulus-lab', false);
    audioArbiter.clearSoundscapeDuck('prestimulus-lab');
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }

    const hadActive = this.activeNodes.size > 0;
    this.activeNodes.forEach(({ source, nodes }) => {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
        nodes.forEach(n => n.disconnect());
      } catch {
        // Already stopped/disconnected
      }
    });
    this.activeNodes.clear();

    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }

    if (notify && (hadActive || reason === 'MUTED')) {
      this.notifyInterrupt(reason);
    }
  }

  /** Stop all sounding cues immediately, release arbiter channel, and suspend AudioContext. */
  public stopAll(): void {
    this.stopInternal(false);
    audioArbiter.release(CHANNEL_ID);
  }

  /** Suspend AudioContext immediately if idle (called on hide, power-off, or stop). */
  public suspendIfIdle(): void {
    if (this.activeNodes.size === 0 && this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
      audioArbiter.clearSoundscapeDuck('prestimulus-lab');
      audioArbiter.release(CHANNEL_ID);
    }
  }
}

export const prestimulusLabAudio = new PreStimulusLabAudioEngine();
