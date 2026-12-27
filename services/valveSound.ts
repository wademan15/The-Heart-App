/**
 * The sound of Valve Motion: a radio finding its station, and the station is your own heart.
 *   noise   warm static that follows the chest's real movement
 *   heart   the lub and the dub, placed at the moment each pair of valves was measured to shut.
 *           Far from the station they are washed out in reverb and warm distortion; on it, crisp and close
 *   blood   the rush between them, the last thing to be heard
 *   breath  air moving in the lungs on either side, only while the breath guide runs
 *
 * Clarity is the only feedback. Nothing startles: every sound eases in, the static is rounded off above
 * 2 kHz and has a low ceiling, and nothing marks a failure or a goal: hearing the heart clearly is the
 * reward. Off until asked for.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { clarityOf } from './valvePlayhead';

export type ValveLayer = 'noise' | 'heart' | 'blood' | 'breath';

/**
 * Staying still lets a person hear deeper: the lub from the start, then the dub in its own voice,
 * then the blood between them, all there by the time they reach their goal.
 */
export function depthOf(quietSec: number, goalSec: number): { dub: number; blood: number } {
  const way = Math.max(0, Math.min(1, quietSec / Math.max(1, goalSec)));
  return { dub: Math.min(1, way / 0.35), blood: Math.max(0, Math.min(1, (way - 0.3) / 0.55)) };
}

/**
 * How loud the noise is, 0 to 1, for a chest that moves by this much. Even steps of loudness from a
 * still chest (12 mG) to one that does nothing but move (150 mG), and never quite silent while closed.
 */
export function noiseLevel(motionMg: number, open: number): number {
  const louder = Math.log(Math.max(motionMg, 1) / 12) / Math.log(150 / 12);
  const moving = Math.max(0, Math.min(1, louder));
  return Math.max(0, Math.min(1, 0.75 * moving + 0.4 * (1 - open))) * (1 - 0.94 * open * (1 - moving));
}

export interface ValveSoundFrame {
  open: number;
  /** How much the chest moves right now, in mG. */
  motionMg: number;
  /** Quiet seconds of this visit. */
  quietSec: number;
  goalSec: number;
  /** The breath guide: how far through this breath, and whether it goes out. Null when it is off. */
  air: { through: number; out: boolean } | null;
}

const CHANNEL_ID = 'valve-motion';
/** D3. Everything is tuned to it. */
const HOME = 146.83;
/** The nodes of one playing instrument. Built on start, thrown away on stop. */
export class ValveMix {
  readonly layers: Record<ValveLayer, GainNode>;
  readonly level: Record<ValveLayer, number> = { noise: 1, heart: 1, blood: 1, breath: 1 };
  private readonly master: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly thin: BiquadFilterNode;
  private readonly clean: GainNode;
  private readonly worn: GainNode;
  private readonly noise: AudioBuffer;
  private readonly near: GainNode;
  private readonly room: GainNode;
  private readonly rush: { band: BiquadFilterNode; gain: GainNode };
  private readonly dial: { band: BiquadFilterNode; gain: GainNode }[];
  private readonly air: { band: BiquadFilterNode; gain: GainNode }[];
  private open = 0;
  private clarity = 0;
  private depth = { dub: 0, blood: 0 };
  private lastNoise = 0;

  constructor(readonly ctx: BaseAudioContext) {
    const gain = (value: number, to: AudioNode) => {
      const node = ctx.createGain();
      node.gain.value = value;
      node.connect(to);
      return node;
    };
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 4;
    limit.attack.value = 0.02;
    limit.release.value = 0.4;
    limit.connect(ctx.destination);
    this.master = gain(0, limit);

    // A small warm room: far away while the heart is closed, close by when it is open
    const length = Math.round(ctx.sampleRate * 2.2);
    const echo = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = echo.getChannelData(c);
      let soft = 0;
      for (let i = 0; i < length; i++) {
        const f = i / length;
        soft += (Math.random() * 2 - 1 - soft) * (0.3 - 0.22 * f);
        d[i] = soft * (1 - f) ** 3 * Math.min(1, i / 500);
      }
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = echo;
    reverb.connect(this.master);
    this.room = gain(0.5, reverb);
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 260;
    this.muffle.Q.value = -3;
    this.thin = ctx.createBiquadFilter();
    this.thin.type = 'highpass';
    this.thin.frequency.value = 150;
    this.thin.Q.value = -3;
    this.thin.connect(this.muffle);
    this.clean = gain(0, this.thin);
    // A valve set's soft overdrive: round and warm, lopsided for the even overtones, never a hard edge
    const tube = ctx.createWaveShaper();
    tube.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = (i / 512 - 1) * 5;
      return (Math.tanh(x + 0.35) - Math.tanh(0.35)) * 0.42;
    });
    tube.oversample = '4x';
    this.worn = gain(1, this.thin);
    tube.connect(this.worn);
    this.near = gain(0.1, this.master);
    this.muffle.connect(this.near);
    this.muffle.connect(this.room);
    this.layers = {
      heart: gain(1, this.clean),
      blood: gain(1, this.muffle),
      noise: gain(1, this.master),
      breath: gain(1, this.master)
    };

    this.layers.heart.connect(tube);

    const noise = (this.noise = this.warmStatic());
    const stream = (hz: number, q: number, to: AudioNode, pan: number) => {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = hz;
      band.Q.value = q;
      const side = ctx.createStereoPanner();
      side.pan.value = pan;
      side.connect(to);
      const level = gain(0, side);
      source.connect(band).connect(level);
      source.start(0, Math.random() * 2);
      return { band, gain: level };
    };
    this.rush = stream(260, 0.7, this.layers.blood, 0);
    // The dial between stations: two bands, one in each ear, that close in on the heart as it is found
    this.dial = [stream(520, 0.4, this.layers.noise, -0.5), stream(900, 0.4, this.layers.noise, 0.5)];
    this.air = [stream(420, 0.5, this.layers.breath, -0.75), stream(420, 0.5, this.layers.breath, 0.75)];
  }

  /** Four seconds of static that breathes and crumbles softly. Its ends cross over, so the loop has no seam. */
  private warmStatic(): AudioBuffer {
    const { ctx } = this;
    const fade = 4000;
    const n = Math.round(ctx.sampleRate * 4);
    const raw = new Float32Array(n + fade);
    const round = 1 - Math.exp((-2 * Math.PI * 1500) / ctx.sampleRate);
    let a = 0;
    let b = 0;
    let grain = 0;
    let grainTo = 0;
    for (let i = 0; i < raw.length; i++) {
      // Crumbs a few milliseconds long, eased in and out: the crackle of a warm set without its clicks
      if (Math.random() < 28 / ctx.sampleRate) grainTo = 0.5 + Math.random();
      grainTo *= 1 - 55 / ctx.sampleRate;
      grain += (grainTo - grain) * (160 / ctx.sampleRate);
      const drift = 0.8 + 0.2 * Math.sin((2 * Math.PI * 3 * i) / n);
      a += (Math.random() * 2 - 1 - a) * round;
      b += (a - b) * round;
      raw[i] = Math.tanh(b * 2.6 * drift * (0.75 + 1.1 * grain)) * 0.75;
    }
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = i < fade ? raw[i] * (i / fade) + raw[n + i] * (1 - i / fade) : raw[i];
    return buffer;
  }

  volume(value: number, seconds: number): void {
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(value, now, seconds);
  }

  /** A pair of valves shutting: a warm tone, and once it is tuned in, the fine grain of the knock itself. */
  private tap(at: number, hz: number, loud: number, length: number, pan: number): void {
    const { ctx, clarity } = this;
    const envelope = ctx.createGain();
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    const rise = 0.028 - 0.016 * clarity;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(loud, at + rise);
    envelope.gain.setTargetAtTime(0, at + rise + 0.008, length / (3.6 + 1.6 * clarity));
    envelope.connect(side).connect(this.layers.heart);
    // Off the station the pitch wanders a little, as it does on a dial
    const drift = 1 + 0.03 * (1 - clarity) * Math.sin(at * 0.9);
    // The upper parts are what a phone's small speaker can play
    const parts: [number, number][] = [[0.5, 0.45], [1, 0.75], [2, 0.1 + 0.26 * clarity], [3, 0.14 * clarity], [4, 0.07 * clarity]];
    for (const [k, amount] of parts) {
      const tone = ctx.createOscillator();
      const level = ctx.createGain();
      tone.frequency.setValueAtTime(hz * k * drift * 1.1, at);
      tone.frequency.exponentialRampToValueAtTime(hz * k * drift, at + 0.07);
      level.gain.value = amount;
      tone.connect(level).connect(envelope);
      tone.start(at);
      tone.stop(at + length + 0.5);
    }
    if (clarity < 0.05) return;
    const grain = ctx.createBufferSource();
    const band = ctx.createBiquadFilter();
    const level = ctx.createGain();
    grain.buffer = this.noise;
    band.type = 'bandpass';
    band.frequency.value = hz * 9;
    band.Q.value = 0.8;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(loud * 1.5 * clarity, at + 0.012);
    level.gain.setTargetAtTime(0, at + 0.013, 0.014);
    grain.connect(band).connect(level).connect(side);
    grain.start(at, Math.random() * 3);
    grain.stop(at + 0.2);
  }

  lub(at: number): void {
    this.tap(at, HOME * 0.75, 0.42 + 0.26 * this.clarity, 0.34, -0.12);
  }

  /** Blood leaving, from the moment the aortic valve opens until it shuts. */
  rushOut(at: number, seconds: number): void {
    const { gain, band } = this.rush;
    gain.gain.setTargetAtTime(this.clarity * this.clarity * this.depth.blood, at, 0.045);
    gain.gain.setTargetAtTime(0, at + seconds * 0.62, 0.07);
    band.frequency.setTargetAtTime(380, at, 0.06);
    band.frequency.setTargetAtTime(220, at + seconds * 0.5, 0.09);
  }

  dub(at: number): void {
    this.tap(at, HOME * 1.125, 0.16 + (0.08 + 0.22 * this.depth.dub) * this.clarity, 0.24, 0.12);
  }

  move(frame: ValveSoundFrame): void {
    const now = this.ctx.currentTime;
    const toward = (p: AudioParam, value: number, seconds: number) => p.setTargetAtTime(value, now, seconds);
    const { open, air } = frame;
    this.open = open;
    this.depth = depthOf(frame.quietSec, frame.goalSec);
    const clarity = clarityOf(frame.motionMg, open);
    // Drifting off is heard at once; the station comes in slowly
    const pace = clarity < this.clarity ? 0.22 : 0.6;
    this.clarity = clarity;
    toward(this.muffle.frequency, 620 * 9 ** clarity, pace);
    toward(this.thin.frequency, 150 * 0.17 ** clarity, pace);
    toward(this.clean.gain, 0.95 * clarity, pace);
    toward(this.worn.gain, 1.5 * (1 - clarity), pace);
    toward(this.near.gain, 0.12 + 0.76 * clarity, pace);
    toward(this.room.gain, 1.15 * (1 - clarity) + 0.07, pace);
    const noise = noiseLevel(frame.motionMg, open);
    this.dial.forEach((side, i) => {
      toward(side.gain.gain, 0.42 * noise, noise > this.lastNoise ? 0.18 : 0.7);
      // Both ears slide to the same place on the dial as the heart is found
      toward(side.band.frequency, (i ? 900 : 520) + ((i ? 640 : 700) - (i ? 900 : 520)) * clarity + 140 * noise, 0.5);
      toward(side.band.Q, 0.4 + 2.2 * clarity, 0.5);
    });
    this.lastNoise = noise;
    for (const side of this.air) {
      const swell = air ? Math.sin(Math.PI * air.through) * (air.out ? 0.16 : 0.12) : 0;
      toward(side.gain.gain, swell, 0.25);
      toward(side.band.frequency, air ? (air.out ? 560 - 260 * air.through : 330 + 260 * air.through) : 400, 0.2);
    }
    for (const name of Object.keys(this.layers) as ValveLayer[]) {
      toward(this.layers[name].gain, this.level[name], 0.4);
    }
  }

  /** The averaged beat itself, carried on one steady tone so that it can be heard. */
  wave(ensemble: ArrayLike<number>, stepMs: number): void {
    const { ctx } = this;
    const rate = ctx.sampleRate;
    const n = Math.round((ensemble.length - 1) * (stepMs / 1000) * rate);
    const buffer = ctx.createBuffer(1, n, rate);
    const d = buffer.getChannelData(0);
    let top = 1e-9;
    for (let k = 0; k < ensemble.length; k++) top = Math.max(top, Math.abs(ensemble[k]));
    for (let i = 0; i < n; i++) {
      const x = (i / rate) * (1000 / stepMs);
      const k = Math.min(ensemble.length - 2, Math.floor(x));
      const v = ensemble[k] + (ensemble[k + 1] - ensemble[k]) * (x - k);
      d[i] = (v / top) * Math.sin((2 * Math.PI * 196 * i) / rate) * Math.min(1, i / 1200, (n - i) / 1200);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const level = ctx.createGain();
    level.gain.value = 0.5;
    source.connect(level).connect(this.master);
    source.start(ctx.currentTime + 0.01);
  }
}

class ValveSoundService {
  private mix: ValveMix | null = null;
  private volume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(on: boolean) => void>();
  private solo: ValveLayer | null = null;

  constructor() {
    audioArbiter.register(CHANNEL_ID, 'SOUNDSCAPE', () => this.stop(), { label: 'Valve Motion', moduleId: 'seismic' });
    audioArbiter.subscribeMute(muted => {
      if (muted) this.stop();
    });
    sensoryCueEngine.subscribe(config => {
      this.volume = config.masterVolume;
      this.mix?.volume(this.loudness(), 0.2);
    });
  }

  private loudness(): number {
    return 1.4 * Math.max(0, Math.min(1, this.volume));
  }

  isActive(): boolean {
    return this.mix !== null;
  }

  subscribe(fn: (on: boolean) => void): () => void {
    this.listeners.add(fn);
    fn(this.isActive());
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** False when the app is muted or the browser has no sound. */
  start(): boolean {
    if (this.mix) return true;
    if (audioArbiter.isMuted()) return false;
    const ctx = createAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    audioArbiter.claim(CHANNEL_ID, 'SOUNDSCAPE');
    this.mix = new ValveMix(ctx);
    this.setSolo(this.solo);
    this.mix.volume(this.loudness(), 0.9);
    this.listeners.forEach(fn => fn(true));
    return true;
  }

  stop(): void {
    const { mix } = this;
    if (!mix) return;
    this.mix = null;
    mix.volume(0, 0.35);
    window.setTimeout(() => void (mix.ctx as AudioContext).close().catch(() => {}), 1800);
    audioArbiter.release(CHANNEL_ID);
    this.listeners.forEach(fn => fn(false));
  }

  move(frame: ValveSoundFrame): void {
    this.mix?.move(frame);
  }

  /** A valve shuts this many seconds from now. */
  beat(kind: 'lub' | 'dub', inSec: number): void {
    const { mix } = this;
    if (mix && mix.ctx.state === 'running') mix[kind](mix.ctx.currentTime + Math.max(0.005, inSec));
  }

  /** Blood starts to leave this many seconds from now, for this long. */
  outflow(inSec: number, seconds: number): void {
    const { mix } = this;
    if (mix && mix.ctx.state === 'running') mix.rushOut(mix.ctx.currentTime + Math.max(0.005, inSec), seconds);
  }

  wave(ensemble: ArrayLike<number>, stepMs: number): void {
    this.mix?.wave(ensemble, stepMs);
  }

  setSolo(layer: ValveLayer | null): void {
    this.solo = layer;
    if (!this.mix) return;
    for (const name of Object.keys(this.mix.level) as ValveLayer[]) {
      this.mix.level[name] = layer === null || layer === name ? 1 : 0;
    }
  }
}

export const valveSound = new ValveSoundService();
