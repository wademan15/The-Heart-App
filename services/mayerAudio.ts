/**
 * Eyes-Closed Harmonic Biofeedback Audio Engine for the Mayer Wave Module.
 * Registers with the shared AudioArbiter under the 'DRONE' channel group and
 * respects master mute unconditionally.
 *
 * Acoustic mapping:
 * - Warm root drone (~144 Hz) provides calm grounding.
 * - As Mayer lock rises and HR-to-breath phase approaches 0 deg, a consonant
 *   perfect fifth (1.5x) and octave shimmer (2x) smoothly bloom while a warm
 *   low-pass filter opens gently.
 * - Optional breath-envelope modulation subtly breathes gain with the pacer.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';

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
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register('mayer-harmonic', 'DRONE', () => {
      this.stopInternal();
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
    masterGain.gain.linearRampToValueAtTime(0.065, now + 0.8);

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
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly modulate timbre from live Mayer biofeedback.
   * @param lockPct 0..100
   * @param phaseDeg -180..180 or null
   * @param breathVol 0..1 optional breath swell
   */
  public update(lockPct: number, phaseDeg: number | null, breathVol?: number | null): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const lockNorm = Math.max(0, Math.min(1, lockPct / 100));
    const phaseAlign =
      phaseDeg === null ? 0.5 : Math.max(0, Math.min(1, 1 - Math.abs(phaseDeg) / 90));
    const resonance = 0.65 * lockNorm + 0.35 * phaseAlign;
    const breathMod = breathVol != null && Number.isFinite(breathVol) ? 0.85 + 0.25 * breathVol : 1;

    this.fifthGain?.gain.setTargetAtTime(0.04 + 0.34 * resonance, now, 0.35);
    this.octGain?.gain.setTargetAtTime(0.008 + 0.14 * Math.pow(resonance, 1.6), now, 0.35);
    this.filter?.frequency.setTargetAtTime(280 + 520 * resonance, now, 0.4);
    this.masterGain?.gain.setTargetAtTime(0.055 * (0.85 + 0.35 * resonance) * breathMod, now, 0.25);
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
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
