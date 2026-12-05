/**
 * Studio-Grade Generative Meditative Eyes-Closed Audio Biofeedback Engine
 * for The he'ART App — Alien Mode (All 5 Chambers).
 *
 * Architecture:
 *  - Synthesized 4.2-second lush stereo Hall Reverb (ConvolverNode) + soft DynamicsCompressor
 *  - Filtered stereo Pink-Noise Ocean Breath Tide tracking real-time breath volume (0..1)
 *  - 5-voice warm harmonic oscillator bank with subtle chorus detune + stereo width + breath LPF
 *  - Chamber-specific binaural resonance carrier (7.83 Hz Schumann / 0.10 Hz tide / Just Intonation)
 *  - Expressive modal bells / singing-bowl chimes + intimate low-passed cardiac sub-pulse
 *  - Zero-click exponential parameter smoothing (setTargetAtTime) & full AudioArbiter coordination
 */

import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import type { AlienChamberId } from '../components/alien/alienTypes.ts';

export interface AlienAudioTelemetry {
  chamber: AlienChamberId;
  bpm: number;
  breathVal: number; // 0..1
  coherence: number; // 0..1
  mayerLock: number; // 0..1
  alphaT: number; // ~0.5..1.5
  distEn: number; // 0..1
  pip: number; // 0..100
  stillness: number; // 0..1
  consonance: number; // 0..1
  harmonicRatio: number; // ~0.8..2.0
  dyadicPlv: number; // 0..1
  neuroCap: number; // 0..1
  pacerActive: boolean;
}

const CHANNEL_ID = 'alien_meditative_synth';

// Just-Intonation meditative chord intervals (D-root / 136.1 Hz Om / 144 Hz / 128 Hz)
const JI_PENTATONIC_RATIOS = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3];

const CHAMBER_ROOT_HZ: Record<AlienChamberId, number> = {
  horizon: 136.1, // Om / Earth-Year warm C# fundamental
  cymatic: 144.0, // Pure harmonic 144 Hz (phi-friendly shimmer)
  vessel: 108.0, // Deep grounding somatic A-flat/A resonance
  mind: 162.0, // Warm crystalline listening fundamental
  peace: 128.0 // Philosophical C / planetary octave fundamental
};

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface HorizonAudioState {
  ignited: boolean;
  justIgnited: boolean;
  ratios: [number, number, number, number, number];
  amps: [number, number, number, number, number];
  detuneSpread: number;
  lpfHz: number;
  noiseFreqHz: number;
  noiseGain: number;
  padBreathGain: number;
  binBeatHz: number;
  binAmp: number;
}

/**
 * Computes Chamber I (The Horizon Harp) mono-safe + small-speaker-audible biofeedback voicing
 * paired cleanly with headphone stereo widening and 7.83 Hz binaural resonance.
 */
export function evaluateHorizonAudioState(
  lockInput: number,
  prevIgnited: boolean,
  breathInput: number
): HorizonAudioState {
  const lock = clamp(lockInput, 0, 1);
  const breath = clamp(breathInput, 0, 1);
  const smoothLock = smoothstep(0.24, 0.86, lock);
  const ignited = prevIgnited ? lock >= 0.62 : lock >= 0.78;
  const justIgnited = !prevIgnited && ignited;

  // Midrange harmonics (136.1, 272.2, 408.3, 544.4, 612.45 Hz) cut through phone & laptop speakers cleanly!
  const ratios: [number, number, number, number, number] = [1.0, 2.0, 3.0, 4.0, 4.5];
  const approach = smoothstep(0.32, 0.78, lock);
  const amps: [number, number, number, number, number] = [
    0.24 - smoothLock * 0.02,
    0.24 + smoothLock * 0.04,
    0.04 + approach * 0.12 + smoothLock * 0.08,
    0.015 + smoothLock * 0.145,
    0.005 + (ignited ? 0.115 : smoothLock * 0.045)
  ];

  const detuneSpread = 9.5 - smoothLock * 8.9;
  const lpfHz = 340 + breath * 260 + smoothLock * 1150;
  const noiseFreqHz = 260 + breath * 640 + smoothLock * 140;
  const noiseGain = 0.055 + breath * 0.105;
  const padBreathGain = 0.46 + breath * 0.16;
  const binBeatHz = 4.5 + lock * 3.33;
  // Gentle binaural amplitude so headphone listeners feel spatial depth while mono sums cleanly
  const binAmp = 0.03 + lock * 0.035;

  return {
    ignited,
    justIgnited,
    ratios,
    amps,
    detuneSpread,
    lpfHz,
    noiseFreqHz,
    noiseGain,
    padBreathGain,
    binBeatHz,
    binAmp
  };
}

/**
 * Generates an organic stereo hall impulse response with smooth high-frequency air damping
 * and zero metallic flutter, ideal for eyes-closed meditation.
 */
function buildHallReverbIR(ctx: AudioContext, durationSec = 4.2): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    let seed = ch === 0 ? 0x2a7f13 : 0x9c4e71;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Smooth pre-delay attack (first 25 ms) + rich double-exponential tail
      const attack = Math.min(1, i / (sr * 0.028));
      const decay = 0.65 * Math.exp(-t * 4.4) + 0.35 * Math.exp(-t * 1.9);
      // Progressive HF damping as tail decays (sounds like warm stone temple hall)
      const alpha = 0.08 + 0.24 * (1 - t);
      lp += alpha * (rand() - lp);
      data[i] = lp * attack * decay * 0.42;
    }
  }
  return buf;
}

/**
 * Generates seamless looping stereo Pink Noise (Paul Kellet's 3-pole filter)
 * for an ultra-soft ocean breath tide.
 */
function buildStereoPinkNoise(ctx: AudioContext, durationSec = 8.0): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let seed = ch === 0 ? 0x13579bdf : 0x2468ace1;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };
    for (let i = 0; i < len; i++) {
      const white = rand();
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
      b6 = white * 0.115926;
      data[i] = pink;
    }
    // Crossfade last 0.25s into start for clickless loop
    const xf = Math.floor(sr * 0.25);
    for (let i = 0; i < xf; i++) {
      const w = i / xf;
      data[i] = data[i] * w + data[len - xf + i] * (1 - w);
    }
  }
  return buf;
}

class AlienMeditativeAudioEngine {
  private ctx: AudioContext | null = null;
  private running = false;
  private volume = 0.72;
  private chamber: AlienChamberId = 'horizon';
  private unregisterArbiter: (() => void) | null = null;
  private listeners = new Set<(active: boolean, volume: number) => void>();

  // Master graph nodes
  private masterGain: GainNode | null = null;
  private padBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;

  // 5-voice harmonic pad oscillators + gains + stereo panners
  private voiceOscs: OscillatorNode[] = [];
  private voiceGains: GainNode[] = [];
  private voicePans: StereoPannerNode[] = [];

  // Binaural stillness/planetary pair (Left / Right)
  private binOscL: OscillatorNode | null = null;
  private binOscR: OscillatorNode | null = null;
  private binGain: GainNode | null = null;

  // Pink-noise ocean breath tide
  private noiseSrc: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;

  private lastHarpIndex = 0;
  private lastBeatToneAt = 0;
  private horizonIgnited = false;
  private horizonDropletStep = 0;

  isActive(): boolean {
    return this.running;
  }

  getVolume(): number {
    return this.volume;
  }

  subscribe(fn: (active: boolean, volume: number) => void): () => void {
    this.listeners.add(fn);
    fn(this.running, this.volume);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.listeners.forEach(fn => fn(this.running, this.volume));
  }

  setVolume(vol: number) {
    this.volume = clamp(vol, 0, 1);
    if (this.ctx && this.masterGain && this.running) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.42, this.ctx.currentTime, 0.12);
    }
    this.emit();
  }

  start(chamber: AlienChamberId): boolean {
    this.chamber = chamber;
    if (audioArbiter.isMuted()) {
      audioArbiter.setMuted(false);
    }
    if (this.running && this.ctx) {
      this.ctx.resume().catch(() => {});
      return true;
    }

    const ctx = createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;

    if (!this.unregisterArbiter) {
      this.unregisterArbiter = audioArbiter.register(CHANNEL_ID, 'DRONE', () => this.stop());
    }
    audioArbiter.claim(CHANNEL_ID, 'DRONE');

    const now = ctx.currentTime;

    // Master Compressor -> Master Gain -> Destination
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-16, now);
    comp.knee.setValueAtTime(24, now);
    comp.ratio.setValueAtTime(3.2, now);
    comp.attack.setValueAtTime(0.02, now);
    comp.release.setValueAtTime(0.25, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.setTargetAtTime(this.volume * 0.42, now + 0.04, 0.55);
    comp.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    // Lush Stereo Hall Reverb Bus
    const convolver = ctx.createConvolver();
    convolver.buffer = buildHallReverbIR(ctx, 4.2);
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0.68, now);
    convolver.connect(wetGain);
    wetGain.connect(comp);
    this.wetBus = ctx.createGain();
    this.wetBus.gain.setValueAtTime(1.0, now);
    this.wetBus.connect(convolver);

    // Warm Breath-Modulated Lowpass Filter for Harmonic Pad
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(620, now);
    padFilter.Q.setValueAtTime(0.85, now);

    const padBus = ctx.createGain();
    padBus.gain.setValueAtTime(0.55, now);
    padBus.connect(padFilter);
    padFilter.connect(comp); // dry warmth
    padFilter.connect(this.wetBus); // lush reverb send
    this.padBus = padBus;
    this.padFilter = padFilter;

    // 5 Harmonic Singing-Bowl / Warm Pad Voices (Root, Sub-Octave, Pure 5th, Octave, Golden Shimmer)
    const root = CHAMBER_ROOT_HZ[chamber];
    const baseRatios = [0.5, 1.0, 1.5, 2.0, 3.0];
    const basePans = [0.0, -0.18, 0.24, -0.35, 0.38];
    const baseTypes: OscillatorType[] = ['sine', 'sine', 'triangle', 'sine', 'sine'];
    const baseAmps = [0.22, 0.34, 0.16, 0.10, 0.04];

    this.voiceOscs = [];
    this.voiceGains = [];
    this.voicePans = [];

    for (let i = 0; i < 5; i++) {
      const osc = ctx.createOscillator();
      osc.type = baseTypes[i];
      osc.frequency.setValueAtTime(root * baseRatios[i], now);
      // Subtle organic chorusing detune (cents) so oscillators feel acoustic, not sterile
      osc.detune.setValueAtTime((i - 2) * 1.6, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(baseAmps[i], now);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(basePans[i], now);

      osc.connect(g);
      g.connect(pan);
      pan.connect(padBus);
      osc.start(now);

      this.voiceOscs.push(osc);
      this.voiceGains.push(g);
      this.voicePans.push(pan);
    }

    // Pure Stereo Binaural Layer (e.g. 7.83 Hz Schumann / 4.5 Hz Theta stillness)
    const binGain = ctx.createGain();
    binGain.gain.setValueAtTime(0.06, now);
    binGain.connect(comp);
    this.binGain = binGain;

    const binL = ctx.createOscillator();
    const binR = ctx.createOscillator();
    binL.type = 'sine';
    binR.type = 'sine';
    binL.frequency.setValueAtTime(root, now);
    binR.frequency.setValueAtTime(root + 7.83, now);
    const panL = ctx.createStereoPanner();
    const panR = ctx.createStereoPanner();
    panL.pan.setValueAtTime(-0.92, now);
    panR.pan.setValueAtTime(0.92, now);
    binL.connect(panL);
    binR.connect(panR);
    panL.connect(binGain);
    panR.connect(binGain);
    binL.start(now);
    binR.start(now);
    this.binOscL = binL;
    this.binOscR = binR;

    // Organic Pink-Noise Breath Ocean Tide
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buildStereoPinkNoise(ctx, 8.0);
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(280, now);
    noiseFilter.Q.setValueAtTime(0.65, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.08, now);

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(comp);
    noiseGain.connect(this.wetBus);
    noiseSrc.start(now);

    this.noiseSrc = noiseSrc;
    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;

    this.running = true;
    ctx.resume().catch(() => {});
    this.emit();

    // Gentle welcoming singing-bowl harmonic opening
    this.triggerBowlBloom(root * 2, 0.22, 3.2);
    return true;
  }

  stop() {
    const ctx = this.ctx;
    this.running = false;
    audioArbiter.release(CHANNEL_ID);

    if (ctx && this.masterGain) {
      const now = ctx.currentTime;
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.14);
      } catch {
        // ignore
      }
      const toClose = ctx;
      const oscs = [...this.voiceOscs, this.binOscL, this.binOscR].filter(Boolean) as OscillatorNode[];
      const nSrc = this.noiseSrc;
      setTimeout(() => {
        oscs.forEach(o => {
          try {
            o.stop();
          } catch {
            // ignore
          }
        });
        try {
          nSrc?.stop();
        } catch {
          // ignore
        }
        toClose.close().catch(() => {});
      }, 480);
    }

    this.ctx = null;
    this.masterGain = null;
    this.padBus = null;
    this.wetBus = null;
    this.padFilter = null;
    this.voiceOscs = [];
    this.voiceGains = [];
    this.voicePans = [];
    this.binOscL = null;
    this.binOscR = null;
    this.binGain = null;
    this.noiseSrc = null;
    this.noiseFilter = null;
    this.noiseGain = null;
    this.horizonIgnited = false;
    this.horizonDropletStep = 0;
    this.emit();
  }

  toggle(chamber: AlienChamberId): boolean {
    if (this.running) {
      this.stop();
      return false;
    }
    return this.start(chamber);
  }

  /**
   * Continuously updates harmonic timbre, breath tide, binaural spacing, and stereo bloom
   * (~15–20 Hz safe; all updates smoothed via setTargetAtTime).
   */
  update(t: AlienAudioTelemetry) {
    if (!this.running || !this.ctx || !this.padFilter) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const prevChamber = this.chamber;
    this.chamber = t.chamber;

    const root = CHAMBER_ROOT_HZ[t.chamber];
    const coh = clamp(t.coherence, 0, 1);
    const lock = clamp(t.mayerLock, 0, 1);
    const breath = clamp(t.breathVal, 0, 1);
    const still = clamp(t.stillness, 0, 1);

    // 1. Breath Ocean Tide: rises warmly on inhale, exhales into velvet calm
    let horizonState: HorizonAudioState | null = null;
    if (t.chamber === 'horizon') {
      horizonState = evaluateHorizonAudioState(Math.max(lock, coh), this.horizonIgnited, breath);
      this.horizonIgnited = horizonState.ignited;
    } else {
      this.horizonIgnited = false;
    }

    if (this.noiseFilter && this.noiseGain) {
      const targetFreq = horizonState
        ? horizonState.noiseFreqHz
        : 190 + breath * 430 + coh * 120;
      const tideBase = horizonState
        ? horizonState.noiseGain
        : t.chamber === 'vessel'
          ? 0.045 + (1 - still) * 0.07
          : 0.06 + breath * 0.10;
      this.noiseFilter.frequency.setTargetAtTime(targetFreq, now, 0.16);
      this.noiseGain.gain.setTargetAtTime(tideBase, now, 0.18);
    }

    if (this.padBus) {
      const targetBusGain = horizonState ? horizonState.padBreathGain : 0.55;
      this.padBus.gain.setTargetAtTime(targetBusGain, now, 0.18);
    }

    // 2. Chamber-specific harmonic voicing & biofeedback mapping
    let ratios = [0.5, 1.0, 1.5, 2.0, 3.0];
    let amps = [0.20, 0.34, 0.14 + lock * 0.14, 0.08 + coh * 0.14, 0.02 + lock * coh * 0.12];
    let detuneSpread = (1 - coh) * 4.5 + 1.2;
    let lpfHz = 360 + breath * 360 + coh * 520;
    let binBeatHz = 7.83;
    let binAmp = 0.06;

    if (horizonState) {
      ratios = horizonState.ratios;
      amps = horizonState.amps;
      detuneSpread = horizonState.detuneSpread;
      lpfHz = horizonState.lpfHz;
      binBeatHz = horizonState.binBeatHz;
      binAmp = horizonState.binAmp;

      if (horizonState.justIgnited) {
        // Unmistakable mono- and small-speaker-audible Golden Ignition Crystal Bowl Chord!
        const chord = [
          { hz: 272.2, delayMs: 0, gain: 0.15 },
          { hz: 408.3, delayMs: 85, gain: 0.12 },
          { hz: 544.4, delayMs: 175, gain: 0.10 },
          { hz: 816.6, delayMs: 270, gain: 0.07 }
        ];
        for (const note of chord) {
          if (note.delayMs === 0) {
            this.triggerBowlBloom(note.hz, note.gain, 3.4);
          } else {
            setTimeout(() => {
              this.triggerBowlBloom(note.hz, note.gain, 3.4);
            }, note.delayMs);
          }
        }
      }
    } else if (t.chamber === 'cymatic') {
      // 1/f Pink Fractality: inverted-U balance!
      // Rigid (alphaT > 1.25) -> sparse thin drone; Erratic (alphaT < 0.65) -> mild detune;
      // Pink Sweet Spot (alphaT ~ 0.95..1.05 & high distEn) -> lush 5-voice Just-Intonation shimmer!
      const alphaDist = Math.abs((t.alphaT || 1.0) - 1.0);
      const pinkPurity = clamp(1 - alphaDist / 0.35, 0, 1) * clamp(t.distEn > 0 ? t.distEn / 0.78 : 0.75, 0.25, 1);
      const isRigid = t.alphaT > 1.22;
      const isChaotic = t.alphaT < 0.68 || t.pip > 62;
      ratios = [0.5, 1.0, 5 / 4, 3 / 2, 9 / 4];
      amps = isRigid
        ? [0.12, 0.38, 0.02, 0.03, 0.005]
        : [
            0.18,
            0.28,
            0.08 + pinkPurity * 0.18,
            0.10 + pinkPurity * 0.20,
            0.03 + pinkPurity * 0.15
          ];
      detuneSpread = isChaotic ? 14.0 : isRigid ? 0.1 : 1.8;
      lpfHz = isRigid ? 260 : 380 + pinkPurity * 780 + breath * 220;
      binBeatHz = 6.0 + pinkPurity * 1.83;
      binAmp = 0.05 + pinkPurity * 0.05;
    } else if (t.chamber === 'vessel') {
      // Somatic Stillness: deep grounding bed + mirror-clear 7.83 Hz Schumann binaural
      ratios = [0.5, 1.0, 1.5, 2.0, 2.5];
      amps = [0.28, 0.32, 0.12 + still * 0.16, 0.05 + still * 0.12, 0.02 + still * 0.08];
      detuneSpread = 0.6 + (1 - still) * 11.0;
      lpfHz = 280 + still * 420 + breath * 260;
      binBeatHz = 7.83;
      binAmp = 0.04 + still * 0.10;
    } else if (t.chamber === 'mind') {
      // Inner Perception & Acoustic Flow: warm Lydian listening halo
      const cons = clamp(t.consonance, 0, 1);
      const cap = clamp(t.neuroCap, 0, 1);
      ratios = [0.5, 1.0, 5 / 4, 3 / 2, 15 / 8];
      amps = [0.16, 0.30, 0.10 + cons * 0.16, 0.12 + cap * 0.14, 0.02 + cons * 0.10];
      detuneSpread = 1.0 + (1 - cons) * 6.0;
      lpfHz = 360 + cap * 440 + breath * 300;
      binBeatHz = 5.5 + cons * 2.33;
      binAmp = 0.05 + cons * 0.05;
    } else if (t.chamber === 'peace') {
      // Planetary Peace Loom: wide octave choir converging stereo phase into warm unison
      const plv = clamp(Math.max(t.dyadicPlv, coh), 0, 1);
      ratios = [0.5, 1.0, 1.5, 2.0, 3.0];
      amps = [0.26, 0.32, 0.16 + plv * 0.16, 0.12 + plv * 0.16, 0.04 + plv * 0.14];
      detuneSpread = 0.7 + (1 - plv) * 6.5;
      lpfHz = 340 + plv * 580 + breath * 320;
      binBeatHz = 7.83 - (1 - plv) * 1.4;
      binAmp = 0.06 + plv * 0.07;
    }

    this.padFilter.frequency.setTargetAtTime(clamp(lpfHz, 180, 2200), now, 0.22);

    const tau = prevChamber !== t.chamber ? 0.55 : 0.25;
    for (let i = 0; i < this.voiceOscs.length; i++) {
      this.voiceOscs[i].frequency.setTargetAtTime(root * ratios[i], now, tau);
      this.voiceOscs[i].detune.setTargetAtTime((i - 2) * detuneSpread, now, tau);
      this.voiceGains[i].gain.setTargetAtTime(amps[i], now, tau);
      // Stereo width breathes subtly open on high coherence
      const basePan = [0.0, -0.22, 0.26, -0.45, 0.48][i];
      this.voicePans[i].pan.setTargetAtTime(basePan * (0.4 + 0.6 * Math.max(coh, still)), now, 0.3);
    }

    if (this.binOscL && this.binOscR && this.binGain) {
      this.binOscL.frequency.setTargetAtTime(root, now, tau);
      this.binOscR.frequency.setTargetAtTime(root + binBeatHz, now, tau);
      this.binGain.gain.setTargetAtTime(binAmp, now, 0.3);
    }

    if (prevChamber !== t.chamber) {
      this.triggerBowlBloom(root * 2, 0.18, 2.8);
    }
  }

  /**
   * Called on every live detected heartbeat:
   * - Chamber III (Vessel): soft intimate warm cardiac sub-pulse ("lub-dub")
   * - Chamber IV (Mind): plucked Just-Intonation singing harp tone
   * - Other chambers: subtle ultra-soft harmonic shimmer pulse when coherence is high
   */
  onHeartbeat(chamber: AlienChamberId, ratio = 1.0, coherence = 0.5, stillness = 0.8) {
    if (!this.running || !this.ctx || !this.wetBus || !this.padBus) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBeatToneAt < 0.26) return;
    this.lastBeatToneAt = now;

    const root = CHAMBER_ROOT_HZ[chamber];

    if (chamber === 'vessel') {
      // Warm velvet low-passed "lub-dub" cardiac resonance
      this.triggerSubPulse(58, 0.26 * (0.55 + 0.45 * stillness), 0.16, 0);
      this.triggerSubPulse(74, 0.15 * (0.55 + 0.45 * stillness), 0.13, 0.24);
    } else if (chamber === 'mind') {
      // Map live interval ratio cleanly onto soothing Just-Intonation pentatonic note
      const norm = clamp((ratio - 0.85) / 0.35, 0, 1);
      const targetIdx = Math.round(norm * (JI_PENTATONIC_RATIOS.length - 1));
      // Smooth melodic step so it sounds musical & meditative, never random
      const stepIdx =
        Math.abs(targetIdx - this.lastHarpIndex) > 3
          ? this.lastHarpIndex + Math.sign(targetIdx - this.lastHarpIndex) * 2
          : targetIdx;
      this.lastHarpIndex = clamp(stepIdx, 0, JI_PENTATONIC_RATIOS.length - 1);
      const freq = root * 2 * JI_PENTATONIC_RATIOS[this.lastHarpIndex];
      this.triggerHarpPluck(freq, 0.11 + coherence * 0.08, 2.2);
    } else if (chamber === 'horizon' && coherence >= 0.76) {
      // Phone-audible water-glass harmonic droplet synced to expanding NOW resonance rings
      const freq = this.horizonDropletStep++ % 2 === 0 ? 544.4 : 612.45;
      this.triggerHarpPluck(freq, 0.045 * coherence, 1.6);
    } else if (coherence > 0.65) {
      // Whisper-quiet harmonic droplet pulse during deep flow
      const freq = root * (chamber === 'peace' ? 3 : 4);
      this.triggerHarpPluck(freq, 0.035 * coherence, 1.4);
    }
  }

  /** Plays a gentle crystal decode harmonic ping when a visual tutorial beat starts decoding. */
  triggerDecodeTick(beatIndex: number) {
    if (!this.running || !this.ctx) return;
    const intervals = [1, 1.125, 1.25, 1.5, 1.875];
    const mult = intervals[((beatIndex % intervals.length) + intervals.length) % intervals.length];
    this.triggerHarpPluck(680.5 * mult, 0.045, 0.95);
  }

  /** Called when a synchronized breath cycle locks or an interoceptive hit lands. */
  triggerResonanceBloom(chamber: AlienChamberId, streak = 1) {
    if (!this.running || !this.ctx) return;
    const root = CHAMBER_ROOT_HZ[chamber];
    const scale = [2, 3, 2.5, 4, 3, 4.5];
    const mult = scale[Math.max(0, (streak - 1) % scale.length)];
    this.triggerBowlBloom(root * mult, 0.18, 3.8);
    if (streak >= 3) {
      setTimeout(() => {
        this.triggerBowlBloom(root * mult * 1.5, 0.11, 3.2);
      }, 220);
    }
  }

  /** Called on accurate interoceptive Space/click hit in Chamber IV. */
  triggerInteroStarChime(accuracy: number) {
    if (!this.running || !this.ctx) return;
    const root = CHAMBER_ROOT_HZ.mind;
    const freq = accuracy >= 0.75 ? root * 4 : root * 3;
    this.triggerBowlBloom(freq, 0.16 + accuracy * 0.1, 3.0);
  }

  private triggerSubPulse(freqHz: number, peakGain: number, decaySec: number, delaySec: number) {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz * 1.35, t0);
    osc.frequency.exponentialRampToValueAtTime(freqHz, t0 + decaySec);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decaySec);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + decaySec + 0.05);
  }

  private triggerHarpPluck(freqHz: number, peakGain: number, decaySec: number) {
    if (!this.ctx || !this.wetBus || !this.masterGain) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freqHz, t0);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(Math.min(2800, freqHz * 4), t0);
    lpf.frequency.exponentialRampToValueAtTime(Math.max(240, freqHz * 1.2), t0 + decaySec * 0.7);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decaySec);

    osc.connect(lpf);
    lpf.connect(g);
    g.connect(this.wetBus);
    g.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + decaySec + 0.08);
  }

  private triggerBowlBloom(freqHz: number, peakGain: number, decaySec: number) {
    if (!this.ctx || !this.wetBus || !this.masterGain) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;

    // Tibetan crystal singing-bowl pair (fundamental + gentle 2.756x partial)
    const partials = [
      { mult: 1.0, amp: peakGain },
      { mult: 2.002, amp: peakGain * 0.38 },
      { mult: 2.756, amp: peakGain * 0.14 }
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz * p.mult, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(p.amp, t0 + 0.045);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decaySec / Math.sqrt(p.mult));
      osc.connect(g);
      g.connect(this.wetBus);
      osc.start(t0);
      osc.stop(t0 + decaySec + 0.1);
    }
  }
}

export const alienAudioEngine = new AlienMeditativeAudioEngine();
