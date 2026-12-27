// McSharry-Clifford Dynamical ECG + Multi-Sensor Physiological Simulator
// Supports selectable autonomic regimes with 3-axis thoracic SCG/respiration/sway and optical PPG.
// Every wave of a beat sits at its own time from the R peak, as in a body: when the heart speeds up
// the gap after T shrinks, while PR, QRS and the push of the chest keep their pace.

import type { SimPreset } from '../types';
import { shortestTurn } from './guideLock.ts';
import { StrapFilter } from './strapFilter.ts';

export interface SimulationState {
  voltage: number;
  trajectory: { x: number; y: number; z: number };
  bpm: number;
  phase: number;
  acc: { x: number; y: number; z: number };
  ppg: { val: number; redness: number };
}

interface Wave {
  mv: number;
  /** Centre from the R peak, ms. */
  at: number;
  /** Width (one standard deviation) before and after the centre, ms. */
  rise: number;
  fall: number;
}

interface PresetProfile {
  baseHr: number;
  respHz: number;      // Respiratory frequency (Hz)
  rsaGain: number;     // BPM swing from respiration
  mayerGain: number;   // BPM swing from 0.10 Hz Mayer baroreflex wave
  phiHarmonic: number; // Secondary golden-ratio modulation (0.1618 Hz)
  pepMs: number;       // Pre-Ejection Period: start of the QRS to the aortic valve opening (ms)
  scgGain: number;     // Push of the opening aortic valve on the chest (G)
  emgNoise: number;    // Baseline neuromuscular noise (mV)
  tremorGain: number;  // Micro-tremor amplitude on ACC (G)
  swayGain: number;    // Postural lateral sway amplitude (G)
}

const PHI = 1.61803398875;

export const SIM_PRESET_PROFILES: Record<SimPreset, PresetProfile> = {
  RESONANCE_FLOW: {
    baseHr: 62,
    respHz: 0.10, // 6 breaths/min resonant breathing
    rsaGain: 8.0,
    mayerGain: 4.0,
    phiHarmonic: 1.2,
    pepMs: 92,
    scgGain: 0.024,
    emgNoise: 0.01,
    tremorGain: 0.006,
    swayGain: 0.035
  },
  SYMPATHETIC_SURGE: {
    baseHr: 94,
    respHz: 0.30, // 18 breaths/min shallow rapid breathing
    rsaGain: 3.2,
    mayerGain: 1.5,
    phiHarmonic: 0.2,
    pepMs: 68, // Faster sympathetic contractility shortens PEP
    scgGain: 0.036,
    emgNoise: 0.032,
    tremorGain: 0.028,
    swayGain: 0.065
  },
  VAGAL_RECOVERY: {
    baseHr: 54,
    respHz: 0.14, // ~8.4 breaths/min deep rest
    rsaGain: 7.0,
    mayerGain: 2.0,
    phiHarmonic: 0.6,
    pepMs: 104,
    scgGain: 0.02,
    emgNoise: 0.008,
    tremorGain: 0.004,
    swayGain: 0.02
  },
  DEEP_SYNTROPY: {
    baseHr: 58,
    respHz: 0.10, // Exact 0.10 Hz Mayer lock + Phi overtone cascade
    rsaGain: 7.0,
    mayerGain: 4.5,
    phiHarmonic: 2.8, // 0.1618 Hz & 0.2618 Hz coherent golden cascade
    pepMs: 96,
    scgGain: 0.026,
    emgNoise: 0.005,
    tremorGain: 0.003,
    swayGain: 0.018
  },
  DONG_CHIRP_BENCHMARK: {
    baseHr: 68,
    respHz: 0.25, // Modulated dynamically: f_hf(t) = 0.25 + 0.02*sin(0.008*pi*t)
    rsaGain: 6.2,
    mayerGain: 7.4, // Modulated dynamically: f_lf(t) = 0.09 + 0.02*sin(0.008*pi*t)
    phiHarmonic: 0.0,
    pepMs: 88,
    scgGain: 0.024,
    emgNoise: 0.008,
    tremorGain: 0.005,
    swayGain: 0.025
  },
  PVC_ECTOPIC_STRESS: {
    baseHr: 78,
    respHz: 0.22,
    rsaGain: 4.5,
    mayerGain: 3.2,
    phiHarmonic: 0.2,
    pepMs: 74, // Sympathetic contractility shortening PEP
    scgGain: 0.033,
    emgNoise: 0.022,
    tremorGain: 0.018,
    swayGain: 0.045
  }
};

const WAVES: Wave[] = [
  { mv: 0.13, at: -152, rise: 19, fall: 19 }, // P
  { mv: -0.12, at: -24, rise: 6.5, fall: 6.5 }, // Q
  { mv: 1.25, at: 0, rise: 9.5, fall: 9.5 }, // R
  { mv: -0.3, at: 24, rise: 7.5, fall: 7.5 } // S
];
/** An extra beat starts in the muscle itself: no P wave, a wide QRS, and its T wave upside down. */
const EXTRA_BEAT: Wave[] = [
  { mv: 1.45, at: 0, rise: 24, fall: 26 },
  { mv: -0.55, at: 85, rise: 24, fall: 30 }
];
/** The QRS starts this long before the R peak. */
const QRS_LEAD_MS = 40;
/** From the start of the QRS to the closing of the mitral valve. */
const MITRAL_DELAY_MS = 34;
/** QT at one beat a second; it follows the heart rate of the last half minute, not each breath. */
const QTC_MS = 398;
const QT_LAG_SEC = 30;
/** With "Skipped beats", this beat of every round is the extra one. */
const EXTRA_BEAT_NR = 23;
/** A started guide is caught up with to a twentieth in three times this, about 8 s. */
const GUIDE_PULL_SEC = 2.7;
/** Bend of a wave: the tangent of its falling side meets the line two widths after the top. */
const T_WAVE = { mv: 0.34, rise: 48, fall: 32 };

const wave = (w: Wave, ms: number): number => {
  const d = ms - w.at;
  const width = d < 0 ? w.rise : w.fall;
  return Math.abs(d) > 5 * width ? 0 : w.mv * Math.exp(-(d * d) / (2 * width * width));
};

/** A valve tap: a short ring of `hz` under a bell `widthMs` wide. */
const tap = (ms: number, hz: number, widthMs: number): number =>
  Math.abs(ms) > 4 * widthMs
    ? 0
    : Math.sin((2 * Math.PI * hz * ms) / 1000) * Math.exp(-(ms * ms) / (2 * widthMs * widthMs));

export class BioSimEngine {
  private theta = 0;
  private z = 0;
  /** Time since the last R peak, and the beat length and QT the heart is running on. */
  private sinceR = 0;
  private slowRr: number;
  private qtMs = QTC_MS;
  private readonly strap: StrapFilter;

  // Autonomic phase accumulators
  private breathPhase = 0;
  private mayerPhase = 0;
  private phiPhase = 0;
  private phi2Phase = 0;
  private swayPhase = 0;
  private mainsPhase = 0;
  private aorticWavePhase = 0;
  private pinkNoiseState = 0;
  private elapsedSec = 0;
  private vlfPhase = 0;
  private pvcCycleBeat = 0;
  private pvcPostReboundBeats = 0;
  private prevTheta = 0;
  private pauseEnvelope = 0; // Smooth 0..1 Q-factor buildup during exhale-pause
  private static breathPauseMode: 'NONE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN' = 'NONE';

  public static setBreathPauseMode(mode: 'NONE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN') {
    BioSimEngine.breathPauseMode = mode;
  }

  public static setBreathPauseActive(active: boolean) {
    BioSimEngine.breathPauseMode = active ? 'EXHALE_PAUSE' : 'NONE';
  }

  /** Lung angle of the running breathing guide, now and one sample ago (services/guideLock.ts `lungAngle`). */
  private guide: number | null = null;
  private guideBefore: number | null = null;
  /** How far a slow guided breath has taken over the blood-pressure wave, 0 to 1. */
  private guided = 0;

  /** The demo heart breathes with a running guide. Set it before every sample; null when no guide runs. */
  public followGuide(lungRad: number | null): void {
    this.guide = lungRad;
  }

  // Smoothly interpolated live parameters
  private preset: SimPreset = 'RESONANCE_FLOW';
  private baseHr: number;
  private respHz: number;
  private rsaGain: number;
  private mayerGain: number;
  private phiHarmonic: number;
  private pepMs: number;
  private scgGain: number;
  private emgNoise: number;
  private tremorGain: number;
  private swayGain: number;

  private sampleRate: number;

  constructor(sampleRate: number = 130, initialPreset: SimPreset = 'RESONANCE_FLOW') {
    this.sampleRate = sampleRate;
    this.preset = initialPreset;
    const p = SIM_PRESET_PROFILES[initialPreset];
    this.baseHr = p.baseHr;
    this.respHz = p.respHz;
    this.rsaGain = p.rsaGain;
    this.mayerGain = p.mayerGain;
    this.phiHarmonic = p.phiHarmonic;
    this.pepMs = p.pepMs;
    this.scgGain = p.scgGain;
    this.emgNoise = p.emgNoise;
    this.tremorGain = p.tremorGain;
    this.swayGain = p.swayGain;
    this.slowRr = 60 / p.baseHr;
    this.strap = new StrapFilter(sampleRate);
  }

  public setPreset(preset: SimPreset) {
    this.preset = preset;
  }

  public getPreset(): SimPreset {
    return this.preset;
  }

  public setBaseHeartRate(bpm: number) {
    this.baseHr = Math.max(40, Math.min(160, bpm));
  }

  public getSampleRate(): number {
    return this.sampleRate;
  }

  /** Runs the heart ahead and returns the beat intervals (ms) of that stretch, oldest first. */
  public warmUp(seconds: number): number[] {
    const dt = 1 / this.sampleRate;
    const intervals: number[] = [];
    let prevPhase = this.theta;
    let lastBeatSec = -1;
    for (let t = dt; t <= seconds; t += dt) {
      const { phase } = this.nextSample(dt);
      if (prevPhase <= 0 && prevPhase > -1.5 && phase > 0) {
        const beatSec = t - (phase / (phase - prevPhase)) * dt;
        if (lastBeatSec >= 0) intervals.push((beatSec - lastBeatSec) * 1000);
        lastBeatSec = beatSec;
      }
      prevPhase = phase;
    }
    return intervals;
  }

  public nextSample(dt: number): SimulationState {
    // 1. Smoothly ease physiological state toward active preset target
    const target = SIM_PRESET_PROFILES[this.preset];
    const alpha = Math.min(1, dt * 0.8);
    this.baseHr += (target.baseHr - this.baseHr) * alpha;
    this.respHz += (target.respHz - this.respHz) * alpha;
    this.rsaGain += (target.rsaGain - this.rsaGain) * alpha;
    this.mayerGain += (target.mayerGain - this.mayerGain) * alpha;
    this.phiHarmonic += (target.phiHarmonic - this.phiHarmonic) * alpha;
    this.pepMs += (target.pepMs - this.pepMs) * alpha;
    this.scgGain += (target.scgGain - this.scgGain) * alpha;
    this.emgNoise += (target.emgNoise - this.emgNoise) * alpha;
    this.tremorGain += (target.tremorGain - this.tremorGain) * alpha;
    this.swayGain += (target.swayGain - this.swayGain) * alpha;

    // 2. Advance autonomic oscillators
    this.elapsedSec += dt;
    const isDongChirp = this.preset === 'DONG_CHIRP_BENCHMARK';
    const isPvcStress = this.preset === 'PVC_ECTOPIC_STRESS';

    // Exact Dong et al. (2012) sinusoidal non-stationary IF trajectories
    const dongMod = Math.sin(0.008 * Math.PI * this.elapsedSec);
    const activeLfHz = isDongChirp ? 0.09 + 0.02 * dongMod : 0.10;
    const activeHfHz = isDongChirp ? 0.25 + 0.02 * dongMod : this.respHz;

    if (this.guide !== null && this.guideBefore !== null) {
      // Move as the guide moves, and close the distance to it over a breath. The lungs are empty at -90 degrees here.
      const turn = (rad: number) => 2 * Math.PI * shortestTurn(rad / (2 * Math.PI));
      this.breathPhase += turn(this.guide - this.guideBefore);
      this.breathPhase += turn(this.guide - Math.PI / 2 - this.breathPhase) * Math.min(1, dt / GUIDE_PULL_SEC);
    } else {
      this.breathPhase += 2 * Math.PI * activeHfHz * dt;
    }
    this.guided += ((this.guide !== null ? 1 : 0) - this.guided) * Math.min(1, dt / GUIDE_PULL_SEC);
    this.guideBefore = this.guide;
    this.mayerPhase += 2 * Math.PI * activeLfHz * dt;
    this.vlfPhase += 2 * Math.PI * 0.018 * dt;
    this.phiPhase += 2 * Math.PI * (0.10 * PHI) * dt;
    this.phi2Phase += 2 * Math.PI * (0.10 * PHI * PHI) * dt;
    this.swayPhase += 2 * Math.PI * 0.18 * dt;
    this.mainsPhase += 2 * Math.PI * 50.0 * dt;
    const aorticHz =
      this.preset === 'DEEP_SYNTROPY'
        ? 7.22
        : this.preset === 'RESONANCE_FLOW'
          ? 7.08
          : this.preset === 'VAGAL_RECOVERY'
            ? 6.94
            : 6.15;
    this.aorticWavePhase += 2 * Math.PI * aorticHz * dt;

    // Subtle 1/f-like colored autonomic drift
    this.pinkNoiseState = this.pinkNoiseState * 0.985 + (Math.random() - 0.5) * 0.16;

    // Smooth physiological Q-factor buildup during exhale-pause & gentle shallow meditative sustain
    const targetEnvelope =
      BioSimEngine.breathPauseMode === 'EXHALE_PAUSE'
        ? 1.0
        : BioSimEngine.breathPauseMode === 'MEDITATIVE_SUSTAIN'
          ? 0.42
          : 0.0;
    const envTauSec = BioSimEngine.breathPauseMode === 'EXHALE_PAUSE' ? 2.2 : 1.8;
    const envAlpha = 1 - Math.exp(-dt / envTauSec);
    this.pauseEnvelope += (targetEnvelope - this.pauseEnvelope) * envAlpha;

    // Consistent respiratory mechanical/autonomic damping across ECG, RSA, and ACC
    const respDamp = 1 - this.pauseEnvelope * 0.85;

    // Instantaneous Heart Rate (BPM)
    // Near its own pace, slow breathing carries the blood-pressure wave along
    const carried = 0.7 * this.guided * this.mayerGain;
    const rsaMod = Math.sin(this.breathPhase) * (this.rsaGain + carried) * respDamp;
    const mayerMod = Math.sin(this.mayerPhase) * (this.mayerGain - carried);
    const vlfMod = isDongChirp ? Math.sin(this.vlfPhase) * 2.8 : 0;
    const phiMod =
      (Math.sin(this.phiPhase) * 0.65 + Math.sin(this.phi2Phase) * 0.35) * this.phiHarmonic;

    // Synthetic PVC + compensatory pause + Heart Rate Turbulence rebound for PVC_ECTOPIC_STRESS
    let pvcHrOffset = 0;
    if (isPvcStress) {
      if (this.pvcCycleBeat === EXTRA_BEAT_NR - 1) {
        // Premature ventricular contraction (~32% shorter coupling interval => higher instantaneous rate)
        pvcHrOffset = 34;
      } else if (this.pvcCycleBeat === EXTRA_BEAT_NR) {
        // Compensatory pause (~32% longer RR => slower instantaneous rate)
        pvcHrOffset = -24;
      } else if (this.pvcPostReboundBeats > 0) {
        // Normal physiological HRT: brief early acceleration (TO < 0%) followed by baroreflex deceleration (TS > 2.5)
        const bIdx = 16 - this.pvcPostReboundBeats;
        pvcHrOffset = bIdx <= 2 ? 5.5 - bIdx * 1.4 : -Math.min(5.5, (bIdx - 2) * 0.8);
      }
    }

    const instHr = Math.max(
      42,
      Math.min(165, this.baseHr + rsaMod + mayerMod + vlfMod + phiMod + pvcHrOffset + this.pinkNoiseState * 2.5)
    );

    // 3. Angular Velocity (rad/s) on cardiac limit cycle
    const angularVelocity = (2 * Math.PI * instHr) / 60;
    this.prevTheta = this.theta;
    this.theta += angularVelocity * dt;
    if (this.theta > Math.PI) this.theta -= 2 * Math.PI;
    this.sinceR += dt;
    this.slowRr += (60 / instHr - this.slowRr) * Math.min(1, dt / QT_LAG_SEC);
    // Detect R-peak crossing (theta crosses 0 upward) to start the next beat
    if (this.prevTheta < 0 && this.theta >= 0) {
      this.sinceR = this.theta / angularVelocity;
      this.qtMs = QTC_MS * Math.cbrt(this.slowRr) + (Math.random() - 0.5) * 6;
      if (isPvcStress) {
        this.pvcCycleBeat = (this.pvcCycleBeat + 1) % (EXTRA_BEAT_NR + 1);
        if (this.pvcCycleBeat === 0) this.pvcPostReboundBeats = 15;
        else if (this.pvcPostReboundBeats > 0) this.pvcPostReboundBeats--;
      } else {
        this.pvcCycleBeat = 0;
        this.pvcPostReboundBeats = 0;
      }
    }

    // 4. ECG: the waves of this beat, and the P and Q that lead into the next one
    const afterR = this.sinceR * 1000;
    const toNextR = ((this.theta < 0 ? this.theta : this.theta - 2 * Math.PI) / angularVelocity) * 1000;
    const tTop = this.qtMs - QRS_LEAD_MS - 2 * T_WAVE.fall;
    const extra = this.pvcCycleBeat === EXTRA_BEAT_NR;
    const extraNext = this.pvcCycleBeat === EXTRA_BEAT_NR - 1;
    let z0 = wave({ ...T_WAVE, mv: extra ? -T_WAVE.mv : T_WAVE.mv, at: tTop }, afterR);
    for (const w of extra ? EXTRA_BEAT : WAVES) z0 += wave(w, afterR);
    for (const w of extraNext ? EXTRA_BEAT : WAVES) z0 += wave(w, toNextR);
    // Each breath lifts and turns the heart a little under the electrodes
    z0 *= 1 + 0.04 * Math.sin(this.breathPhase) * respDamp;

    const respWander = Math.sin(this.breathPhase) * 0.045 * respDamp;
    const mainsHum = Math.sin(this.mainsPhase) * 0.004;
    const emg = (Math.random() - 0.5) * this.emgNoise;
    this.z = z0 + respWander + mainsHum + emg;

    const x = Math.cos(this.theta);
    const y = Math.sin(this.theta);

    // 5. Seismocardiogram: the mitral valve closes MITRAL_DELAY_MS after the QRS starts, the aortic valve
    // opens one PEP after it and closes after the ejection time that goes with this heart rate (Weissler)
    const opensAt = this.pepMs - QRS_LEAD_MS;
    const closesAt = opensAt + 413 - 1.7 * (60 / this.slowRr);
    // The mitral tap begins before the R peak, so the coming beat has a part in it too
    const mitralAt = MITRAL_DELAY_MS - QRS_LEAD_MS;
    const mitral = tap(afterR - mitralAt, 26, 8) + tap(toNextR - mitralAt, 26, 8);
    let accZ =
      this.scgGain * (tap(afterR - opensAt, 28, 11) + 0.4 * tap(afterR - closesAt, 34, 8) + 0.35 * mitral);

    // Bentov ~7 Hz aortic half-wavelength standing wave (smooth Q-factor buildup up to ~2.75x during exhale-pause)
    const pauseBoost = 1.0 + this.pauseEnvelope * 1.75;
    const baseAorticAmp =
      this.preset === 'DEEP_SYNTROPY'
        ? 0.011
        : this.preset === 'RESONANCE_FLOW'
          ? 0.008
          : this.preset === 'VAGAL_RECOVERY'
            ? 0.0065
            : 0.0025;
    const aorticSignal = Math.sin(this.aorticWavePhase) * baseAorticAmp * pauseBoost;

    accZ +=
      Math.sin(this.breathPhase) * 0.04 * respDamp +
      aorticSignal * 0.15 +
      (Math.random() - 0.5) * this.tremorGain;

    // Thoracic respiration (X) & postural sway + aortic vertical recoil + gravity (Y)
    const accX =
      Math.sin(this.breathPhase) * 0.09 * respDamp + (Math.random() - 0.5) * this.tremorGain * 0.5;
    const accY =
      0.98 +
      Math.sin(this.swayPhase) * this.swayGain +
      aorticSignal +
      (Math.random() - 0.5) * this.tremorGain * 0.5;

    // 6. Optical PPG waveform, its peak about 240 ms after the R peak
    const pttDelayRad = ((this.pepMs + 145) / 1000) * angularVelocity;
    let ppgPhase = this.theta - pttDelayRad;
    if (ppgPhase > Math.PI) ppgPhase -= 2 * Math.PI;
    if (ppgPhase < -Math.PI) ppgPhase += 2 * Math.PI;

    let ppgVal = 0;
    if (ppgPhase > -0.9 && ppgPhase < 1.1) {
      const systolicPeak = Math.exp(-(ppgPhase * ppgPhase) / (2 * 0.22 * 0.22)) * 95;
      const dicroticNotch = Math.exp(-Math.pow(ppgPhase - 0.55, 2) / (2 * 0.18 * 0.18)) * 32;
      ppgVal = systolicPeak + dicroticNotch;
    }
    ppgVal += Math.random() * 1.5;

    return {
      voltage: this.strap.process(this.z),
      trajectory: { x, y, z: this.z },
      bpm: instHr,
      phase: this.theta,
      acc: { x: accX, y: accY, z: accZ },
      ppg: { val: ppgVal, redness: 0.96 }
    };
  }
}
