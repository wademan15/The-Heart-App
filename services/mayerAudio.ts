/**
 * Eyes-Closed Harmonic Biofeedback Audio Engine for the Mayer Wave Module.
 * Registers with the shared AudioArbiter under the 'DRONE' channel group and
 * respects master mute unconditionally.
 *
 * Acoustic mapping:
 * - Warm root drone (~144 Hz) provides calm grounding.
 * - As Mayer coherence/lock rises and stabilizes (independent of individual HR-to-breath
 *   phase offset), a consonant perfect fifth (1.5x) and octave shimmer (2x) smoothly
 *   bloom while a warm low-pass filter opens gently.
 * - Optional breath-envelope modulation subtly breathes gain with the pacer.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

class MayerHarmonicAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private active = false;
  private lastBreathVol: number | null = null;
  private lastBreathVolAtMs = 0;
  private emaLock = 0;
  private emaPrimed = false;
  private lastUpdateMs = 0;
  private lastResonance = 0;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register('mayer-harmonic', 'DRONE', () => {
      this.stopInternal();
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
    const breathMod = this.lastBreathVol !== null ? 0.85 + 0.25 * this.lastBreathVol : 1;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.085 * this.masterVolume * (0.85 + 0.35 * this.lastResonance) * breathMod);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.12);
    } catch {
      // Ignore AudioParam race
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

  private notify() {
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

    audioArbiter.claim('mayer-harmonic', 'DRONE');

    const now = ctx.currentTime;
    const baseHz = 144; // Warm low D-register grounding tone

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(baseHz, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(baseHz * 1.5, now);

    const octOsc = ctx.createOscillator();
    octOsc.type = 'triangle';
    octOsc.frequency.setValueAtTime(baseHz * 2, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.52, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.05, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.01, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.085 * this.masterVolume * 0.85);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.8);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    octOsc.connect(octGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    octGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    octOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.octOsc = octOsc;
    this.fifthGain = fifthGain;
    this.octGain = octGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastBreathVol = null;
    this.lastBreathVolAtMs = 0;
    this.emaLock = 0;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly modulate timbre from live Mayer biofeedback.
   * Rewards coherence/lock stability rather than penalizing individual HR-breath phase offsets,
   * and preserves recent breath volume modulation when 1 Hz ticks pass `breathVol = null`.
   * @param lockPct 0..100
   * @param _phaseDeg -180..180 or null (informational; individual baroreflex HR-breath offset is not penalized)
   * @param breathVol 0..1 optional breath swell (null preserves last recent pacer value)
   */
  public update(lockPct: number, _phaseDeg: number | null, breathVol?: number | null): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const nowMs = Date.now();
    const lockNorm = Math.max(0, Math.min(1, lockPct / 100));

    // Time-invariant lock stability EMA (~6 s tau) so 1 Hz and 4 Hz callers yield identical smoothing
    if (!this.emaPrimed || this.lastUpdateMs <= 0) {
      this.emaLock = lockNorm;
      this.emaPrimed = true;
    } else {
      const dtSec = Math.max(0, Math.min(5, (nowMs - this.lastUpdateMs) / 1000));
      const alpha = 1 - Math.exp(-dtSec / 6.0);
      this.emaLock += (lockNorm - this.emaLock) * alpha;
    }
    this.lastUpdateMs = nowMs;
    const lockStability = Math.max(0, Math.min(1, 1 - Math.abs(lockNorm - this.emaLock) * 2.5));
    const resonance = 0.8 * lockNorm + 0.2 * (lockNorm * lockStability);
    this.lastResonance = resonance;

    if (breathVol !== undefined && breathVol !== null && Number.isFinite(breathVol)) {
      this.lastBreathVol = Math.max(0, Math.min(1, breathVol));
      this.lastBreathVolAtMs = nowMs;
    } else if (this.lastBreathVol !== null && nowMs - this.lastBreathVolAtMs > 3000) {
      this.lastBreathVol = null;
    }
    const breathMod = this.lastBreathVol !== null ? 0.85 + 0.25 * this.lastBreathVol : 1;

    this.fifthGain?.gain.setTargetAtTime(0.04 + 0.34 * resonance, now, 0.35);
    this.octGain?.gain.setTargetAtTime(0.008 + 0.14 * Math.pow(resonance, 1.6), now, 0.35);
    this.filter?.frequency.setTargetAtTime(280 + 520 * resonance, now, 0.4);
    const gainTarget = Math.max(0.0001, 0.085 * this.masterVolume * (0.85 + 0.35 * resonance) * breathMod);
    this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.25);
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastBreathVol = null;
    this.lastBreathVolAtMs = 0;
    this.emaLock = 0;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    const ctx = this.ctx;
    const root = this.rootOsc;
    const fifth = this.fifthOsc;
    const oct = this.octOsc;
    const master = this.masterGain;
    const filter = this.filter;
    const fg = this.fifthGain;
    const og = this.octGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.fifthGain = null;
    this.octGain = null;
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
        [root, fifth, oct].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [fg, og, filter, master].forEach(n => {
          try {
            n?.disconnect();
          } catch {
            // Already disconnected
          }
        });
        // Suspend idle AudioContext when no longer active to save battery/CPU
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 260);
    } else {
      [root, fifth, oct].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Ignore
        }
      });
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release('mayer-harmonic');
  }
}

export const mayerHarmonicAudio = new MayerHarmonicAudio();
