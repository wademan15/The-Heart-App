import { audioArbiter, createAudioContext } from './audioArbiter';

/**
 * Gentle, opt-in acoustic stimuli for the Pre-Stimulus Lab (eyes-closed runs).
 * - Calm: soft two-tone sine chord with a slow swell.
 * - Arousing: short band-passed noise "whoosh" — distinct but not a shrill alarm.
 * - Anchor: quiet, identical 396 Hz tick that marks the start of every anticipation window.
 * Registered with audioArbiter so global stop / teardown silences it.
 */
class PreStimulusAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.5;
  private unregister: (() => void) | null = null;
  private active = new Set<AudioScheduledSourceNode>();

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      this.ctx = createAudioContext();
      if (!this.ctx) return null;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.unregister = audioArbiter.register(
        'prestimulus-lab-stimuli',
        'SOLO_LAB',
        () => this.stopAll(),
        { label: 'Pre-Stimulus Cues', moduleId: 'prestimulus_lab' },
      );
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
  }

  private track(node: AudioScheduledSourceNode) {
    this.active.add(node);
    node.onended = () => {
      this.active.delete(node);
      try {
        node.disconnect();
      } catch {
        /* ignore */
      }
    };
  }

  private tone(freq: number, startOffset: number, dur: number, peak: number, attack: number) {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    this.track(osc);
  }

  playAnchor() {
    audioArbiter.setSoundscapeDuck('prestimulus-lab', 0.12);
    this.tone(396, 0, 0.18, 0.08, 0.02);
  }

  playCalm() {
    audioArbiter.setSoundscapeDuck('prestimulus-lab', 0.12);
    this.tone(264, 0, 2.4, 0.16, 0.45);
    this.tone(396, 0.05, 2.2, 0.1, 0.5);
  }

  playArousing() {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    audioArbiter.setSoundscapeDuck('prestimulus-lab', 0.12);
    const dur = 0.7;
    const len = Math.floor(ctx.sampleRate * dur);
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
    g.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
    this.track(src);
  }

  stopAll() {
    this.active.forEach(n => {
      try {
        n.stop();
      } catch {
        /* ignore */
      }
    });
    this.active.clear();
    audioArbiter.clearSoundscapeDuck('prestimulus-lab');
  }

  dispose() {
    this.stopAll();
    audioArbiter.clearSoundscapeDuck('prestimulus-lab');
    this.unregister?.();
    this.unregister = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.master = null;
    }
  }
}

export const createPreStimulusAudio = () => new PreStimulusAudio();
export type PreStimulusAudioEngine = PreStimulusAudio;
