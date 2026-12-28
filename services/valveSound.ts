/**
 * The sound of Valve Motion: a stethoscope finding a heart.
 *   heart   a real person's lub and dub, recorded through the chest wall (public/heart/LICENSE.md),
 *           each played at the moment the listener's own valves shut. Far off they are washed out in
 *           reverb and warm distortion; found, they are crisp, close, and there is silence between them
 *   noise   the soft hush a stethoscope picks up from a moving chest, as dark as the real thing
 *   breath  air moving in the lungs on either side, only while the breath guide runs
 *
 * Clarity is the only feedback. Nothing startles: every sound eases in, the hush stays under the heart,
 * and nothing marks a failure or a goal: hearing the heart clearly is the reward. Off until asked for.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { clarityOf } from './valvePlayhead';

export type ValveLayer = 'noise' | 'heart' | 'breath';

/** Staying still lets a person hear deeper: the lub from the start, then the dub as strong as it really is. */
export function dubDepth(quietSec: number, goalSec: number): number {
  return Math.max(0, Math.min(1, quietSec / Math.max(1, goalSec) / 0.35));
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
/** The recording: eight lubs, then eight dubs, each in a slot of its own that starts and ends in silence. */
const SLOT_SEC = 0.3;
/** How far into its slot each valve shuts. */
const LEAD_SEC = 0.05;
const TAKES = 8;

let recording: Promise<AudioBuffer> | null = null;
export function loadBeats(ctx: BaseAudioContext): Promise<AudioBuffer> {
  recording ??= fetch(`${import.meta.env?.BASE_URL ?? '/'}heart/beats.wav`)
    .then(file => {
      if (!file.ok) throw new Error(`The heart recording did not load (${file.status})`);
      return file.arrayBuffer();
    })
    .then(bytes => ctx.decodeAudioData(bytes))
    .catch(error => {
      recording = null;
      throw error;
    });
  return recording;
}

/** The nodes of one playing instrument. Built on start, thrown away on stop. */
export class ValveMix {
  readonly layers: Record<ValveLayer, GainNode>;
  readonly level: Record<ValveLayer, number> = { noise: 1, heart: 1, breath: 1 };
  private readonly master: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly thin: BiquadFilterNode;
  private readonly clean: GainNode;
  private readonly worn: GainNode;
  private readonly near: GainNode;
  private readonly room: GainNode;
  private readonly hush: { band: BiquadFilterNode; gain: GainNode }[];
  private readonly air: { band: BiquadFilterNode; gain: GainNode }[];
  private open = 0;
  private clarity = 0;
  private depth = 0;
  private last = { lub: 0, dub: 0 };
  private lastNoise = 0;

  constructor(readonly ctx: BaseAudioContext, public beats: AudioBuffer | null = null) {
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
    const length = Math.round(ctx.sampleRate * 1.5);
    const echo = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = echo.getChannelData(c);
      let soft = 0;
      for (let i = 0; i < length; i++) {
        const f = i / length;
        soft += (Math.random() * 2 - 1 - soft) * (0.16 - 0.12 * f);
        d[i] = soft * (1 - f) ** 4 * Math.min(1, i / 500);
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
      const x = (i / 512 - 1) * 2.6;
      return (Math.tanh(x + 0.35) - Math.tanh(0.35)) * 0.6;
    });
    tube.oversample = '4x';
    this.worn = gain(1, this.thin);
    tube.connect(this.worn);
    this.near = gain(0.1, this.master);
    this.muffle.connect(this.near);
    this.muffle.connect(this.room);
    this.layers = {
      heart: gain(1, this.clean),
      noise: gain(1, this.master),
      breath: gain(1, this.master)
    };

    this.layers.heart.connect(tube);

    const noise = this.chestHush();
    const stream = (type: BiquadFilterType, hz: number, q: number, to: AudioNode, pan: number) => {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = type;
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
    this.hush = [stream('lowpass', 900, -3, this.layers.noise, -0.6), stream('lowpass', 900, -3, this.layers.noise, 0.6)];
    this.air = [stream('bandpass', 420, 0.5, this.layers.breath, -0.75), stream('bandpass', 420, 0.5, this.layers.breath, 0.75)];
  }

  /**
   * Six seconds of what a stethoscope hears between beats: no hiss and no crackle, falling 12 dB an octave
   * above 200 Hz as it does in the recording, swelling slowly. Its ends cross over, so the loop has no seam.
   */
  private chestHush(): AudioBuffer {
    const { ctx } = this;
    const n = Math.round(ctx.sampleRate * 6);
    const fade = Math.round(ctx.sampleRate * 0.5);
    const raw = new Float32Array(n + fade);
    const round = 1 - Math.exp((-2 * Math.PI * 200) / ctx.sampleRate);
    const floor = 1 - Math.exp((-2 * Math.PI * 90) / ctx.sampleRate);
    let a = 0;
    let b = 0;
    let low = 0;
    for (let i = 0; i < raw.length; i++) {
      a += (Math.random() * 2 - 1 - a) * round;
      b += (a - b) * round;
      low += (b - low) * floor;
      raw[i] = (b - low) * 9 * (0.85 + 0.15 * Math.sin((2 * Math.PI * 2 * i) / n));
    }
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const way = (i / fade) * (Math.PI / 2);
      d[i] = i < fade ? raw[i] * Math.sin(way) + raw[n + i] * Math.cos(way) : raw[i];
    }
    return buffer;
  }

  volume(value: number, seconds: number): void {
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(value, now, seconds);
  }

  /** One recorded valve sound, never the same take twice in a row. */
  private play(kind: 'lub' | 'dub', at: number, loud: number, pan: number): void {
    const { ctx, beats } = this;
    if (!beats) return;
    const take = (this.last[kind] + 1 + Math.floor(Math.random() * (TAKES - 1))) % TAKES;
    this.last[kind] = take;
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    const side = ctx.createStereoPanner();
    source.buffer = beats;
    level.gain.value = loud;
    side.pan.value = pan;
    source.connect(level).connect(side).connect(this.layers.heart);
    // Each take starts a little before its valve shuts; when time is short, skip into its silent lead
    const early = Math.min(LEAD_SEC, Math.max(0, at - ctx.currentTime));
    source.start(at - early, (take + (kind === 'dub' ? TAKES : 0)) * SLOT_SEC + LEAD_SEC - early, SLOT_SEC - LEAD_SEC + early);
  }

  lub(at: number): void {
    this.play('lub', at, 1.55, -0.08);
  }

  dub(at: number): void {
    this.play('dub', at, 0.65 + 0.65 * this.depth, 0.08);
  }

  /** `atOnce` skips the slow glide: for a sound that starts already clear. */
  move(frame: ValveSoundFrame, atOnce = false): void {
    const now = this.ctx.currentTime;
    const toward = (p: AudioParam, value: number, seconds: number) =>
      atOnce ? p.setValueAtTime(value, now) : p.setTargetAtTime(value, now, seconds);
    const { open, air } = frame;
    this.open = open;
    this.depth = dubDepth(frame.quietSec, frame.goalSec);
    const clarity = clarityOf(frame.motionMg, open);
    // Drifting off is heard at once; the station comes in slowly
    const pace = clarity < this.clarity ? 0.22 : 0.6;
    this.clarity = clarity;
    toward(this.muffle.frequency, 480 * 10 ** clarity, pace);
    toward(this.thin.frequency, 110 * 0.2 ** clarity, pace);
    toward(this.clean.gain, clarity, pace);
    toward(this.worn.gain, 1.3 * (1 - clarity), pace);
    toward(this.near.gain, 0.25 + 0.75 * clarity, pace);
    toward(this.room.gain, 0.9 * (1 - clarity) + 0.03, pace);
    const noise = noiseLevel(frame.motionMg, open);
    for (const side of this.hush) {
      toward(side.gain.gain, 0.3 * noise * (1 - 0.8 * clarity), noise > this.lastNoise ? 0.5 : 0.9);
      toward(side.band.frequency, 900 - 550 * clarity, 0.6);
    }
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

}

/** A chest that is still and a heart that is fully clear. */
export const CLEAR_HEART: ValveSoundFrame = { open: 1, motionMg: 0, quietSec: 1, goalSec: 1, air: null };

class ValveSoundService {
  private mix: ValveMix | null = null;
  private volume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(on: boolean) => void>();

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
    const mix = (this.mix = new ValveMix(ctx));
    loadBeats(ctx).then(
      beats => (mix.beats = beats),
      error => console.warn(error)
    );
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

  /** Two clear beats at this pace. False when the app is muted or the browser has no sound. */
  preview(beatSec: number, gapSec: number): boolean {
    if (audioArbiter.isMuted()) return false;
    const ctx = createAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const mix = new ValveMix(ctx);
    mix.volume(this.loudness(), 0.01);
    mix.move(CLEAR_HEART, true);
    const close = () => void ctx.close().catch(() => {});
    loadBeats(ctx).then(
      beats => {
        mix.beats = beats;
        for (const at of [0.1, 0.1 + beatSec]) {
          mix.lub(ctx.currentTime + at);
          mix.dub(ctx.currentTime + at + gapSec);
        }
        window.setTimeout(close, (beatSec + gapSec + 1.5) * 1000);
      },
      error => {
        console.warn(error);
        close();
      }
    );
    return true;
  }
}

export const valveSound = new ValveSoundService();
