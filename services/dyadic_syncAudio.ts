/**
 * Opt-in Native Stereo Twin-Heart Harmonic Audio Engine for Dyadic Sync (`dyadic_sync`).
 *
 * - Strictly OFF by default on mount.
 * - Registers with the shared AudioArbiter under the 'DRONE' channel group.
 * - Subscribes to AudioArbiter master mute so muting stops playback immediately with zero UI desync.
 * - Syncs smoothly with sensoryCueEngine masterVolume.
 * - Suspends idle AudioContext on stop/hide/power-off to eliminate background CPU drain.
 *
 * Acoustic mapping (headphones recommended):
 * - Left channel (Subject A): warm 144 Hz sine root.
 * - Right channel (Partner B): harmonic fifth (216 Hz) that softly detunes when uncoupled,
 *   converges into pure 3:2 consonance as PLV and cross-coherence rise, and shifts to a
 *   reflective perfect fourth (192 Hz) under anti-phase locking.
 * - Center shimmer (288 Hz triangle through warm low-pass): blooms gently during Deep Sync.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';

class DyadicSyncAudioEngine {
  private ctx: AudioContext | null = null;
  private leftOsc: OscillatorNode | null = null;
  private rightOsc: OscillatorNode | null = null;
  private shimmerOsc: OscillatorNode | null = null;
  private leftPan: StereoPannerNode | null = null;
  private rightPan: StereoPannerNode | null = null;
  private leftGain: GainNode | null = null;
  private rightGain: GainNode | null = null;
  private shimmerGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private active = false;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private emaSync = 0;
  private lastAntiPhase = false;
  private emaPrimed = false;
  private lastUpdateMs = 0;
  private lastBreathVol: number | null = null;
  private lastBreathVolAtMs = 0;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(
      'dyadic-sync-audio',
      'BINAURAL',
      () => {
        this.stopInternal();
      },
      { label: 'Dyadic Twin-Heart Stereo', moduleId: 'dyadic_sync' }
    );

    alienAudioEngine.subscribeConfig(() => {
      if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
      const now = this.ctx.currentTime;
      const baseHz = alienAudioEngine.getActiveRootHz();
      const rightHz = this.lastAntiPhase
        ? baseHz * (4 / 3)
        : baseHz * 1.5 + (1 - this.emaSync) * 2.4;
      this.leftOsc?.frequency.setTargetAtTime(baseHz, now, 0.25);
      this.rightOsc?.frequency.setTargetAtTime(rightHz, now, 0.25);
      this.shimmerOsc?.frequency.setTargetAtTime(baseHz * 2, now, 0.25);
    });

    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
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

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const breathMod = this.lastBreathVol !== null ? 0.86 + 0.24 * this.lastBreathVol : 1;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.082 * this.masterVolume * (0.82 + 0.34 * this.emaSync) * breathMod);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.14);
    } catch {
      // Ignore AudioParam transition race
    }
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

    audioArbiter.claim('dyadic-sync-audio', 'BINAURAL');

    const now = ctx.currentTime;
    const baseHz = alienAudioEngine.getActiveRootHz();

    const leftOsc = ctx.createOscillator();
    leftOsc.type = 'sine';
    leftOsc.frequency.setValueAtTime(baseHz, now);

    const rightOsc = ctx.createOscillator();
    rightOsc.type = 'sine';
    rightOsc.frequency.setValueAtTime(baseHz * 1.5, now);

    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.type = 'triangle';
    shimmerOsc.frequency.setValueAtTime(baseHz * 2, now);

    const leftGain = ctx.createGain();
    leftGain.gain.setValueAtTime(0.46, now);

    const rightGain = ctx.createGain();
    rightGain.gain.setValueAtTime(0.42, now);

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.01, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.082 * this.masterVolume * 0.85);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.75);

    let leftPan: StereoPannerNode | null = null;
    let rightPan: StereoPannerNode | null = null;
    leftOsc.connect(leftGain);
    rightOsc.connect(rightGain);
    shimmerOsc.connect(shimmerGain);

    if (typeof ctx.createStereoPanner === 'function') {
      leftPan = ctx.createStereoPanner();
      rightPan = ctx.createStereoPanner();
      leftPan.pan.setValueAtTime(-0.76, now);
      rightPan.pan.setValueAtTime(0.76, now);
      leftGain.connect(leftPan);
      rightGain.connect(rightPan);
      leftPan.connect(filter);
      rightPan.connect(filter);
    } else {
      leftGain.connect(filter);
      rightGain.connect(filter);
    }

    shimmerGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    leftOsc.start(now);
    rightOsc.start(now);
    shimmerOsc.start(now);

    this.leftOsc = leftOsc;
    this.rightOsc = rightOsc;
    this.shimmerOsc = shimmerOsc;
    this.leftPan = leftPan;
    this.rightPan = rightPan;
    this.leftGain = leftGain;
    this.rightGain = rightGain;
    this.shimmerGain = shimmerGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.emaSync = 0;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    this.lastBreathVol = null;
    this.lastBreathVolAtMs = 0;
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly modulate twin-heart stereo consonance from live PLV, coherence, and anti-phase state.
   */
  public update(
    plv: number,
    coherencePct: number,
    antiPhase: boolean,
    breathVol?: number | null
  ): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const nowMs = Date.now();

    const plvClamped = Number.isFinite(plv) ? Math.max(0, Math.min(1, plv)) : 0;
    const cohClamped = Number.isFinite(coherencePct) ? Math.max(0, Math.min(1, coherencePct / 100)) : 0;
    const rawSync = antiPhase ? plvClamped * 0.45 : 0.6 * plvClamped + 0.4 * cohClamped;

    if (!this.emaPrimed || this.lastUpdateMs <= 0) {
      this.emaSync = rawSync;
      this.emaPrimed = true;
    } else {
      const dtSec = Math.max(0, Math.min(5, (nowMs - this.lastUpdateMs) / 1000));
      const alpha = 1 - Math.exp(-dtSec / 5.0);
      this.emaSync += (rawSync - this.emaSync) * alpha;
    }
    this.lastUpdateMs = nowMs;

    if (breathVol !== undefined && breathVol !== null && Number.isFinite(breathVol)) {
      this.lastBreathVol = Math.max(0, Math.min(1, breathVol));
      this.lastBreathVolAtMs = nowMs;
    } else if (this.lastBreathVol !== null && nowMs - this.lastBreathVolAtMs > 3000) {
      this.lastBreathVol = null;
    }
    const breathMod = this.lastBreathVol !== null ? 0.86 + 0.24 * this.lastBreathVol : 1;

    this.lastAntiPhase = antiPhase;
    const baseHz = alienAudioEngine.getActiveRootHz();
    // In-phase converges into pure 3:2 fifth; anti-phase shifts to reflective 4:3 fourth
    const rightHz = antiPhase
      ? baseHz * (4 / 3)
      : baseHz * 1.5 + (1 - this.emaSync) * 2.4;

    this.leftOsc?.frequency.setTargetAtTime(baseHz, now, 0.45);
    this.shimmerOsc?.frequency.setTargetAtTime(baseHz * 2, now, 0.45);

    this.rightOsc?.frequency.setTargetAtTime(rightHz, now, 0.45);
    this.shimmerGain?.gain.setTargetAtTime(
      antiPhase ? 0.01 : 0.008 + 0.13 * Math.pow(this.emaSync, 1.5),
      now,
      0.35
    );
    this.filter?.frequency.setTargetAtTime(300 + 460 * this.emaSync, now, 0.4);

    const targetGain = Math.max(
      0.0001,
      0.082 * this.masterVolume * (0.82 + 0.34 * this.emaSync) * breathMod
    );
    this.masterGain?.gain.setTargetAtTime(targetGain, now, 0.25);
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.emaSync = 0;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    this.lastBreathVol = null;
    this.lastBreathVolAtMs = 0;

    const ctx = this.ctx;
    const oscs = [this.leftOsc, this.rightOsc, this.shimmerOsc];
    const nodes = [
      this.leftPan,
      this.rightPan,
      this.leftGain,
      this.rightGain,
      this.shimmerGain,
      this.filter,
      this.masterGain
    ];
    const master = this.masterGain;

    this.leftOsc = null;
    this.rightOsc = null;
    this.shimmerOsc = null;
    this.leftPan = null;
    this.rightPan = null;
    this.leftGain = null;
    this.rightGain = null;
    this.shimmerGain = null;
    this.filter = null;
    this.masterGain = null;

    if (master && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // Ignore teardown race
      }
      window.setTimeout(() => {
        oscs.forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        nodes.forEach(n => {
          try {
            n?.disconnect();
          } catch {
            // Already disconnected
          }
        });
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 260);
    } else {
      oscs.forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Ignore
        }
      });
      nodes.forEach(n => {
        try {
          n?.disconnect();
        } catch {
          // Ignore
        }
      });
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('dyadic-sync-audio');
  }
}

export const dyadicSyncAudio = new DyadicSyncAudioEngine();
