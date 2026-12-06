/**
 * Studio-Grade Generative Acoustic Biofeedback Engine
 * for The he'ART App — Alien Mode (All 5 Chambers).
 *
 * Architecture (Zero Continuous Synth Drone):
 *  - Warm, clearly audible low-passed pink-noise breath ocean tide swelling with inhale and settling into rest at exhale
 *  - Expressive decaying felt-piano / singing-bowl notes triggered on start, breath turnarounds, heartbeats, and lock milestones
 *  - Warm dual-band cardiac pulse option (62 Hz body + 124 Hz speaker harmonic so small speakers reproduce it cleanly)
 *  - Warm acoustic room reverb + DynamicsCompressor & full AudioArbiter coordination
 */

import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import type { AlienChamberId } from '../components/alien/alienTypes.ts';

export type AlienAudioMode = 'chimes' | 'air' | 'pulse';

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
 * Computes Chamber I (The Horizon Harp) non-droning dynamic breath air curve and
 * clean phase-lock ignition hysteresis for sparse acoustic chime rewards.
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

  const breathCurve = Math.pow(breath, 1.25);
  const noiseFreqHz = 240 + Math.pow(breath, 1.2) * 980 + smoothLock * 180;
  const noiseGain = 0.032 + breathCurve * 0.36;

  return {
    ignited,
    justIgnited,
    ratios: [1.0, 1.5, 2.0, 2.5, 3.0],
    amps: [0, 0, 0, 0, 0],
    detuneSpread: 0,
    lpfHz: noiseFreqHz,
    noiseFreqHz,
    noiseGain,
    padBreathGain: 0,
    binBeatHz: 0,
    binAmp: 0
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
      const attack = Math.min(1, i / (sr * 0.028));
      const decay = 0.65 * Math.exp(-t * 4.4) + 0.35 * Math.exp(-t * 1.9);
      const alpha = 0.08 + 0.24 * (1 - t);
      lp += alpha * (rand() - lp);
      data[i] = lp * attack * decay * 0.42;
    }
  }
  return buf;
}

/**
 * Generates seamless looping stereo Pink Noise (Paul Kellet's 3-pole filter)
 * normalized for clean, audible breath ocean tides on both speakers and headphones.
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
      const pink = clamp((b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.30, -0.95, 0.95);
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
  private volume = 0.78;
  private mode: AlienAudioMode = 'chimes';
  private chamber: AlienChamberId = 'horizon';
  private unregisterArbiter: (() => void) | null = null;
  private listeners = new Set<(active: boolean, volume: number, mode: AlienAudioMode) => void>();

  // Master graph nodes (zero continuous oscillator pad or held drone!)
  private compNode: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private wetBus: GainNode | null = null;

  // Pink-noise breath air tide
  private noiseSrc: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;

  private lastHarpIndex = 0;
  private lastBeatToneAt = 0;
  private horizonIgnited = false;
  private prevBreathVal = 0.5;
  private breathRising = true;
  private lastTurnChimeAt = 0;
  private lastResumeTryAt = 0;

  isActive(): boolean {
    return this.running;
  }

  getVolume(): number {
    return this.volume;
  }

  getMode(): AlienAudioMode {
    return this.mode;
  }

  setMode(mode: AlienAudioMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.emit();
  }

  subscribe(fn: (active: boolean, volume: number, mode: AlienAudioMode) => void): () => void {
    this.listeners.add(fn);
    fn(this.running, this.volume, this.mode);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.listeners.forEach(fn => fn(this.running, this.volume, this.mode));
  }

  setVolume(vol: number) {
    this.volume = clamp(vol, 0, 1);
    if (this.ctx && this.masterGain && this.running) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.92, this.ctx.currentTime, 0.08);
    }
    this.emit();
  }

  start(chamber: AlienChamberId): boolean {
    this.chamber = chamber;
    this.mode = 'chimes';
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
    // Resume synchronously while inside the user click gesture
    ctx.resume().catch(() => {});

    if (!this.unregisterArbiter) {
      this.unregisterArbiter = audioArbiter.register(CHANNEL_ID, 'DRONE', () => this.stop());
    }
    audioArbiter.claim(CHANNEL_ID, 'DRONE');

    const now = ctx.currentTime;

    // Master Compressor -> Master Gain -> Destination
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, now);
    comp.knee.setValueAtTime(18, now);
    comp.ratio.setValueAtTime(3.0, now);
    comp.attack.setValueAtTime(0.015, now);
    comp.release.setValueAtTime(0.22, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.setTargetAtTime(this.volume * 0.92, now, 0.05);
    comp.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.compNode = comp;
    this.masterGain = masterGain;

    // Warm 2.6 s Acoustic Room Reverb Bus for decaying notes & breath air
    const convolver = ctx.createConvolver();
    convolver.buffer = buildHallReverbIR(ctx, 2.6);
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0.48, now);
    convolver.connect(wetGain);
    wetGain.connect(comp);
    this.wetBus = ctx.createGain();
    this.wetBus.gain.setValueAtTime(1.0, now);
    this.wetBus.connect(convolver);

    // Warm Low-Passed Pink-Noise Breath Ocean Tide (swells cleanly on inhale -> settles on exhale)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buildStereoPinkNoise(ctx, 8.0);
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.setValueAtTime(480, now);
    noiseFilter.Q.setValueAtTime(0.7, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.14, now);

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(comp);
    noiseGain.connect(this.wetBus);
    noiseSrc.start(now);

    this.noiseSrc = noiseSrc;
    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;

    this.prevBreathVal = 0.5;
    this.breathRising = true;
    this.lastTurnChimeAt = now - 1.5;
    this.lastBeatToneAt = now - 0.8;
    this.lastResumeTryAt = now;

    this.running = true;
    ctx.resume().catch(() => {});
    this.emit();

    const root = CHAMBER_ROOT_HZ[chamber];
    this.triggerFeltTone(root * 2, 0.38, 2.4, 0.06);
    this.triggerFeltTone(root * 3, 0.28, 2.5, 0.24);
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
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.12);
      } catch {
        // ignore
      }
      const toClose = ctx;
      const nSrc = this.noiseSrc;
      setTimeout(() => {
        try {
          nSrc?.stop();
        } catch {
          // ignore
        }
        toClose.close().catch(() => {});
      }, 420);
    }

    this.ctx = null;
    this.compNode = null;
    this.masterGain = null;
    this.wetBus = null;
    this.noiseSrc = null;
    this.noiseFilter = null;
    this.noiseGain = null;
    this.horizonIgnited = false;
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
   * Continuously shapes the breath ocean tide (~15-20 Hz) and triggers sparse,
   * naturally decaying felt-piano/singing-bowl notes on breath turnarounds and coherence ignition.
   */
  update(t: AlienAudioTelemetry) {
    if (!this.running || !this.ctx || !this.noiseFilter || !this.noiseGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (ctx.state === 'suspended' && !audioArbiter.isMuted() && now - this.lastResumeTryAt > 1.0) {
      this.lastResumeTryAt = now;
      ctx.resume().catch(() => {});
    }

    const prevChamber = this.chamber;
    this.chamber = t.chamber;

    const root = CHAMBER_ROOT_HZ[t.chamber];
    const coh = clamp(t.coherence, 0, 1);
    const lock = clamp(t.mayerLock, 0, 1);
    const breath = clamp(t.breathVal, 0, 1);
    const still = clamp(t.stillness, 0, 1);

    let horizonState: HorizonAudioState | null = null;
    if (t.chamber === 'horizon') {
      horizonState = evaluateHorizonAudioState(Math.max(lock, coh), this.horizonIgnited, breath);
      this.horizonIgnited = horizonState.ignited;
    } else {
      this.horizonIgnited = false;
    }

    // 1. Dynamic Breath Ocean Tide: warm audible swell on inhale -> soft rest at bottom of exhale
    const breathCurve = Math.pow(breath, 1.25);
    const targetFreq = horizonState
      ? horizonState.noiseFreqHz
      : 240 + Math.pow(breath, 1.2) * 920 + Math.max(coh, still) * 160;
    const targetGain = horizonState
      ? horizonState.noiseGain
      : t.chamber === 'vessel'
        ? 0.032 + breathCurve * 0.26 + (1 - still) * 0.08
        : 0.032 + breathCurve * 0.34;
    this.noiseFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);
    this.noiseGain.gain.setTargetAtTime(targetGain, now, 0.14);

    if (this.mode !== 'air') {
      // 2. Acoustic Turnaround Notes (inhale peak & exhale trough -> decays cleanly into reverb tail)
      const deltaB = breath - this.prevBreathVal;
      if (Math.abs(deltaB) > 0.003) {
        const nextRising = deltaB > 0;
        const turnaround = nextRising !== this.breathRising && now - this.lastTurnChimeAt >= 2.2;
        if (turnaround) {
          const isCrest = !nextRising && breath > 0.70;
          const isNadir = nextRising && breath < 0.30;
          if (isCrest) {
            this.lastTurnChimeAt = now;
            const mult = lock >= 0.72 || coh >= 0.72 ? 3.0 : 2.5;
            this.triggerFeltTone(root * mult, 0.26 + Math.max(lock, coh) * 0.14, 2.0);
          } else if (isNadir) {
            this.lastTurnChimeAt = now;
            this.triggerFeltTone(root * 2.0, 0.22 + Math.max(lock, coh) * 0.12, 2.2);
          }
        }
        this.breathRising = nextRising;
      }

      // 3. Soft felt lock triad on first ignition
      if (horizonState?.justIgnited) {
        this.lastTurnChimeAt = now;
        this.triggerFeltTone(root * 2, 0.32, 2.3, 0);
        this.triggerFeltTone(root * 2.5, 0.24, 2.3, 0.14);
        this.triggerFeltTone(root * 3, 0.28, 2.4, 0.28);
      }

      if (prevChamber !== t.chamber) {
        this.triggerFeltTone(root * 2, 0.26, 2.0);
      }
    }
    this.prevBreathVal = breath;
  }

  /**
   * Called on live detected heartbeats across all 5 chambers.
   */
  onHeartbeat(chamber: AlienChamberId, ratio = 1.0, coherence = 0.5, stillness = 0.8) {
    if (!this.running || !this.ctx || !this.wetBus || !this.masterGain) return;
    if (this.mode === 'air') return;

    const now = this.ctx.currentTime;
    const minInterval = this.mode === 'chimes' && chamber !== 'mind' && chamber !== 'vessel' ? 1.35 : 0.28;
    if (now - this.lastBeatToneAt < minInterval) return;
    this.lastBeatToneAt = now;

    const root = CHAMBER_ROOT_HZ[chamber];

    if (this.mode === 'pulse') {
      const amp = 0.34 * (0.6 + 0.4 * stillness);
      this.triggerSubPulse(64, amp, 0.15, 0);
      if (chamber === 'vessel') {
        this.triggerSubPulse(82, amp * 0.65, 0.12, 0.22);
      }
      return;
    }

    if (chamber === 'vessel') {
      this.triggerSubPulse(62, 0.34 * (0.6 + 0.4 * stillness), 0.15, 0);
      this.triggerSubPulse(82, 0.22 * (0.6 + 0.4 * stillness), 0.12, 0.22);
    } else if (chamber === 'mind') {
      const norm = clamp((ratio - 0.85) / 0.35, 0, 1);
      const targetIdx = Math.round(norm * (JI_PENTATONIC_RATIOS.length - 1));
      const stepIdx =
        Math.abs(targetIdx - this.lastHarpIndex) > 3
          ? this.lastHarpIndex + Math.sign(targetIdx - this.lastHarpIndex) * 2
          : targetIdx;
      this.lastHarpIndex = clamp(stepIdx, 0, JI_PENTATONIC_RATIOS.length - 1);
      const freq = root * 2 * JI_PENTATONIC_RATIOS[this.lastHarpIndex];
      this.triggerFeltTone(freq, 0.24 + coherence * 0.14, 1.9);
    } else {
      const mult = coherence >= 0.75 ? (chamber === 'peace' ? 3.5 : 4.0) : coherence >= 0.45 ? 3.0 : 2.0;
      this.triggerFeltTone(root * mult, 0.16 + coherence * 0.14, 1.65);
    }
  }

  /** Plays a gentle crystal decode harmonic ping when a visual tutorial beat starts decoding. */
  triggerDecodeTick(beatIndex: number) {
    if (!this.running || !this.ctx || this.mode === 'air') return;
    const intervals = [1, 1.125, 1.25, 1.5, 1.875];
    const mult = intervals[((beatIndex % intervals.length) + intervals.length) % intervals.length];
    this.triggerFeltTone(544.4 * mult, 0.14, 0.9);
  }

  /** Called when a synchronized breath cycle locks or an interoceptive hit lands. */
  triggerResonanceBloom(chamber: AlienChamberId, streak = 1) {
    if (!this.running || !this.ctx || this.mode !== 'chimes') return;
    const root = CHAMBER_ROOT_HZ[chamber];
    const scale = [2, 3, 2.5, 4, 3, 4.5];
    const mult = scale[Math.max(0, (streak - 1) % scale.length)];
    this.triggerFeltTone(root * mult, 0.30, 2.3, 0);
    if (streak >= 3) {
      this.triggerFeltTone(root * mult * 1.5, 0.22, 2.1, 0.18);
    }
  }

  /** Called on accurate interoceptive Space/click hit in Chamber IV. */
  triggerInteroStarChime(accuracy: number) {
    if (!this.running || !this.ctx) return;
    if (this.mode === 'air') return;
    if (this.mode === 'pulse') {
      this.triggerSubPulse(72, 0.28 + accuracy * 0.14, 0.15, 0);
      return;
    }
    const root = CHAMBER_ROOT_HZ.mind;
    const freq = accuracy >= 0.75 ? root * 3 : root * 2.5;
    this.triggerFeltTone(freq, 0.26 + accuracy * 0.14, 1.9);
  }

  private triggerSubPulse(freqHz: number, peakGain: number, decaySec: number, delaySec: number) {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const outNode = this.compNode ?? this.masterGain;
    const t0 = ctx.currentTime + delaySec;

    // Layer fundamental sub-thump + 2x warm body overtone so beats cut cleanly on laptop/phone speakers
    const bands = [
      { mult: 1.0, amp: peakGain },
      { mult: 2.0, amp: peakGain * 0.55 }
    ];
    for (const band of bands) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz * band.mult * 1.32, t0);
      osc.frequency.exponentialRampToValueAtTime(freqHz * band.mult, t0 + decaySec);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(band.amp, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decaySec);

      osc.connect(g);
      g.connect(outNode);
      osc.start(t0);
      osc.stop(t0 + decaySec + 0.05);
    }
  }

  /** Warm damped felt-piano / wooden-marimba acoustic tone that decays cleanly into silence. */
  private triggerFeltTone(freqHz: number, peakGain: number, decaySec: number, delaySec = 0) {
    if (!this.ctx || !this.wetBus || !this.masterGain) return;
    const ctx = this.ctx;
    const outNode = this.compNode ?? this.masterGain;
    const t0 = ctx.currentTime + delaySec;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(freqHz * 4.5, 680, 2600), t0);
    lpf.frequency.exponentialRampToValueAtTime(clamp(freqHz * 1.4, 340, 960), t0 + decaySec * 0.65);
    lpf.connect(outNode);
    lpf.connect(this.wetBus);

    const partials = [
      { mult: 1.0, amp: peakGain },
      { mult: 2.0, amp: peakGain * 0.32 },
      { mult: 3.0, amp: peakGain * 0.12 }
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz * p.mult, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(p.amp, t0 + 0.016);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decaySec / p.mult);

      osc.connect(g);
      g.connect(lpf);
      osc.start(t0);
      osc.stop(t0 + decaySec + 0.08);
    }
  }
}

export const alienAudioEngine = new AlienMeditativeAudioEngine();
