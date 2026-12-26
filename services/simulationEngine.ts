// McSharry-Clifford Dynamical ECG + Multi-Sensor Physiological Simulator
// Supports selectable autonomic regimes with realistic PEP latency,
// rate-adapted QT intervals, 3-axis thoracic SCG/respiration/sway, and optical PPG.

import type { SimPreset } from '../types';

export interface SimulationState {
  voltage: number;
  trajectory: { x: number; y: number; z: number };
  bpm: number;
  phase: number;
  acc: { x: number; y: number; z: number };
  ppg: { val: number; redness: number };
}

interface WaveParameter {
  name: string;
  a: number;     // Amplitude (mV)
  b: number;     // Width (Radians)
  theta: number; // Center Angle (Radians)
}

interface PresetProfile {
  baseHr: number;
  respHz: number;      // Respiratory frequency (Hz)
  rsaGain: number;     // BPM swing from respiration
  mayerGain: number;   // BPM swing from 0.10 Hz Mayer baroreflex wave
  phiHarmonic: number; // Secondary golden-ratio modulation (0.1618 Hz)
  pepMs: number;       // Pre-Ejection Period delay (ms)
  scgGain: number;     // Aortic valve opening SCG amplitude (G)
  emgNoise: number;    // Baseline neuromuscular noise (mV)
  tremorGain: number;  // Micro-tremor amplitude on ACC (G)
  swayGain: number;    // Postural lateral sway amplitude (G)
}

const PHI = 1.61803398875;

export const SIM_PRESET_PROFILES: Record<SimPreset, PresetProfile> = {
  RESONANCE_FLOW: {
    baseHr: 62,
    respHz: 0.10, // 6 breaths/min resonant breathing
    rsaGain: 10.5,
    mayerGain: 5.5,
    phiHarmonic: 1.2,
    pepMs: 92,
    scgGain: 0.55,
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
    scgGain: 0.85,
    emgNoise: 0.032,
    tremorGain: 0.028,
    swayGain: 0.065
  },
  VAGAL_RECOVERY: {
    baseHr: 54,
    respHz: 0.14, // ~8.4 breaths/min deep rest
    rsaGain: 13.0,
    mayerGain: 3.0,
    phiHarmonic: 0.6,
    pepMs: 104,
    scgGain: 0.45,
    emgNoise: 0.008,
    tremorGain: 0.004,
    swayGain: 0.02
  },
  DEEP_SYNTROPY: {
    baseHr: 58,
    respHz: 0.10, // Exact 0.10 Hz Mayer lock + Phi overtone cascade
    rsaGain: 9.0,
    mayerGain: 6.0,
    phiHarmonic: 3.8, // 0.1618 Hz & 0.2618 Hz coherent golden cascade
    pepMs: 96,
    scgGain: 0.62,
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
    scgGain: 0.55,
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
    scgGain: 0.78,
    emgNoise: 0.022,
    tremorGain: 0.018,
    swayGain: 0.045
  }
};

// Standard Lead II Morphology Approximation
const ATTRACTORS: WaveParameter[] = [
  { name: 'P', a: 0.15, b: 0.25, theta: -Math.PI / 3 },
  { name: 'Q', a: -0.15, b: 0.09, theta: -Math.PI / 13 },
  { name: 'R', a: 1.25, b: 0.085, theta: 0 },
  { name: 'S', a: -0.25, b: 0.095, theta: Math.PI / 13 },
  { name: 'T', a: 0.32, b: 0.22, theta: Math.PI / 2 }
];

export class BioSimEngine {
  private theta = 0;
  private z = 0;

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

    this.breathPhase += 2 * Math.PI * activeHfHz * dt;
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
    const rsaMod = Math.sin(this.breathPhase) * this.rsaGain * respDamp;
    const mayerMod = Math.sin(this.mayerPhase) * this.mayerGain;
    const vlfMod = isDongChirp ? Math.sin(this.vlfPhase) * 2.8 : 0;
    const phiMod =
      (Math.sin(this.phiPhase) * 0.65 + Math.sin(this.phi2Phase) * 0.35) * this.phiHarmonic;

    // Synthetic PVC + compensatory pause + Heart Rate Turbulence rebound for PVC_ECTOPIC_STRESS
    let pvcHrOffset = 0;
    if (isPvcStress) {
      if (this.pvcCycleBeat === 22) {
        // Premature ventricular contraction (~32% shorter coupling interval => higher instantaneous rate)
        pvcHrOffset = 34;
      } else if (this.pvcCycleBeat === 23) {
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
    // Detect R-peak crossing (theta crosses 0 upward) to advance PVC cycle counter
    if (this.prevTheta < 0 && this.theta >= 0) {
      if (isPvcStress) {
        this.pvcCycleBeat = (this.pvcCycleBeat + 1) % 24;
        if (this.pvcCycleBeat === 0) this.pvcPostReboundBeats = 15;
        else if (this.pvcPostReboundBeats > 0) this.pvcPostReboundBeats--;
      } else {
        this.pvcCycleBeat = 0;
        this.pvcPostReboundBeats = 0;
      }
    }

    // Rate-adapted T-wave angular position (models physiological QT shortening at higher HR)
    const hrRatio = Math.sqrt(60 / instHr);
    const tCenterTheta = Math.min(Math.PI * 0.72, Math.max(Math.PI * 0.36, (Math.PI / 2) * hrRatio));

    // 4. McSharry-Clifford Analytic ECG Projection
    let z0 = 0;
    for (let i = 0; i < ATTRACTORS.length; i++) {
      const w = ATTRACTORS[i];
      const center = w.name === 'T' ? tCenterTheta : w.theta;
      let dTheta = this.theta - center;
      if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
      if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
      z0 += w.a * Math.exp(-(dTheta * dTheta) / (2 * w.b * w.b));
    }

    const respWander = Math.sin(this.breathPhase) * 0.045 * respDamp;
    const mainsHum = Math.sin(this.mainsPhase) * 0.004;
    const emg = (Math.random() - 0.5) * this.emgNoise;
    this.z = z0 + respWander + mainsHum + emg;

    const x = Math.cos(this.theta);
    const y = Math.sin(this.theta);

    // 5. Realistic Seismocardiogram (SCG) delayed by true PEP (ms -> radians)
    const pepDelayRad = (this.pepMs / 1000) * angularVelocity;
    let dMech = this.theta - pepDelayRad;
    if (dMech > Math.PI) dMech -= 2 * Math.PI;
    if (dMech < -Math.PI) dMech += 2 * Math.PI;

    let accZ = 0;
    if (Math.abs(dMech) < 0.24) {
      // Damped aortic valve opening (AO) mechanical impulse
      const env = Math.exp(-(dMech * dMech) / (2 * 0.075 * 0.075));
      accZ = Math.sin(dMech * 28) * this.scgGain * env;
    }
    // Secondary aortic closure (AC) near T-wave end
    let dClosure = this.theta - (tCenterTheta + 0.12);
    if (dClosure > Math.PI) dClosure -= 2 * Math.PI;
    if (dClosure < -Math.PI) dClosure += 2 * Math.PI;
    if (Math.abs(dClosure) < 0.14) {
      const env2 = Math.exp(-(dClosure * dClosure) / (2 * 0.05 * 0.05));
      accZ += Math.sin(dClosure * 34) * (this.scgGain * 0.35) * env2;
    }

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
      aorticSignal * 0.65 +
      (Math.random() - 0.5) * this.tremorGain;

    // Thoracic respiration (X) & postural sway + aortic vertical recoil + gravity (Y)
    const accX =
      Math.sin(this.breathPhase) * 0.09 * respDamp + (Math.random() - 0.5) * this.tremorGain * 0.5;
    const accY =
      0.98 +
      Math.sin(this.swayPhase) * this.swayGain +
      aorticSignal +
      (Math.random() - 0.5) * this.tremorGain * 0.5;

    // 6. Optical PPG waveform delayed by PTT + PEP (~240ms after R-peak)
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
      voltage: this.z,
      trajectory: { x, y, z: this.z },
      bpm: instHr,
      phase: this.theta,
      acc: { x: accX, y: accY, z: accZ },
      ppg: { val: ppgVal, redness: 0.96 }
    };
  }
}
