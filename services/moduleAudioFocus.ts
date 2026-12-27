/**
 * Unified Sound Studio Biometric Focus & Steering Registry
 *
 * Bridges all 24 continuous biofeedback modules (Holistic Console + 23 Tier-A instruments)
 * into `alienAudioEngine` so every instrument steers the same velvet hall soundscape,
 * CC0 acoustic instrumentation, and nature breath beds without spawning harsh raw sine drones.
 *
 * Guarantees:
 * - Tab switching or minimizing a module never interrupts active Sound Studio playback.
 * - While a module is mounted, its live local DSP telemetry steers the soundscape directly;
 *   when hidden/unmounted, global Web Worker `DiagnosticsMetrics` maintains seamless steering.
 */

import { MODULE_MAP } from '../config/moduleCatalog.ts';
import { alienAudioEngine } from './alienAudioEngine.ts';
import { audioArbiter } from './audioArbiter.ts';
import { computeDistributionAudioParams } from './distributionDsp.ts';
import { computeLensAudioParams } from './lensDsp.ts';
import { mapLorenzAudioParams } from './lorenzDsp.ts';
import type { DiagnosticsMetrics } from '../types.ts';

export interface SoundStudioSteeringVector {
  sourceId: string;
  sourceLabel: { intuitive: string; empirical: string };
  summaryText: string;
  coherence: number;            // 0..1 -> harmonic openness vs suspended mist
  mayerLock: number;            // 0..1 -> sync chime hysteresis & drone swell
  alphaT: number;               // 0.5..1.5 -> fractal motif character
  distEn: number;               // 0..1 -> harmonic richness
  pip: number;                  // 0..100 -> fragmentation / tension factor
  stillness: number;            // 0..1 -> reverb / soft dynamics
  consonance: number;           // 0..1 -> harmonic lock
  // Extended 44-module physiological bridge dimensions
  cardioRespPhaseLock: number;  // 0..1 -> Harmonic Gravity RSA voice-leading
  vagalAirRatio: number;        // 0..1 -> HF/LF vagal balance -> Living Tone EQ
  rrIntervalMs: number;         // 400..1500 -> Pulse-Sync Echo clock & S2 gap
  vascularPttMs: number;        // 120..380 -> Vascular PTT Echo offset
  postureTiltBias: number;      // -1..+1 -> Spatial Cardiac Vector subtle tilt
  dyadicPlv: number;            // 0..1 -> Dyadic two-heart convergence
  geomagneticKpNorm: number;    // 0..1 -> Space weather Kp shimmer & air
  signalQualityGate: number;    // 0..1 -> SQI < 0.45 silently freezes mod matrix
}

interface PushedModulation {
  coherence?: number;
  mayerLock?: number;
  alphaT?: number;
  distEn?: number;
  pip?: number;
  stillness?: number;
  consonance?: number;
  cardioRespPhaseLock?: number;
  vagalAirRatio?: number;
  rrIntervalMs?: number;
  vascularPttMs?: number;
  postureTiltBias?: number;
  dyadicPlv?: number;
  geomagneticKpNorm?: number;
  signalQualityGate?: number;
  summaryText?: string;
  updatedAtMs: number;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export const MODULE_FOCUS_LABELS: Record<string, { intuitive: string; empirical: string }> = {
  auto: { intuitive: 'Holistic Balance', empirical: 'Auto (Holistic Composite)' },
  holistic_dashboard: { intuitive: 'Holistic Balance', empirical: 'Holistic Biofeedback Console' },
  vagal_dynamics: { intuitive: 'Vagal Calm', empirical: 'Vagal Brake & PRSA' },
  polyvagal: { intuitive: 'Safety & Calm', empirical: 'Autonomic Polyvagal Compass' },
  poincare: { intuitive: 'Beat Scatter', empirical: 'Poincare SD1 / SD2' },
  lens: { intuitive: 'Rhythm Smoothness', empirical: 'Costa HRF Lens' },
  hysteresis: { intuitive: 'Recovery Flow', empirical: 'Autonomic Recovery Hysteresis' },
  vagal_age: { intuitive: 'Vagal Reserve', empirical: 'Vagal Age & Norms' },
  neuro: { intuitive: 'Focus Reserve', empirical: 'Neuro-Cardiac Capacitance' },
  mayer: { intuitive: '0.1 Hz Calm Wave', empirical: '0.1 Hz Mayer Baroreflex' },
  resonance: { intuitive: 'Breath Resonance', empirical: 'Resonance Frequency Sweeper' },
  spectral: { intuitive: 'Frequency Focus', empirical: 'Spectral HRV Coherence' },
  cardiopulmonary: { intuitive: 'Heart-Breath Lock', empirical: 'Cardiopulmonary Coupling' },
  alternans: { intuitive: 'Beat Steadiness', empirical: 'T-Wave Alternans (TWA)' },
  carrier: { intuitive: 'Live Chest Breath', empirical: 'ECG AM Carrier & EDR' },
  strata: { intuitive: 'Multi-Scale Rhythm', empirical: 'Wavelet Chrono-Strata' },
  resilience: { intuitive: 'Heart Adaptability', empirical: 'Multiscale Entropy & DDFA' },
  lorenz: { intuitive: '3D Rhythm Orbit', empirical: 'Takens Phase-Space Attractor' },
  recurrence: { intuitive: 'Pattern Echoes', empirical: 'Recurrence Quantification (RQA)' },
  distribution: { intuitive: 'Calm Spread', empirical: 'RR Distribution & Baevsky' },
  syntropy_wave: { intuitive: 'Natural Order', empirical: 'Syntropy & Negentropy Wave' },
  zeropoint: { intuitive: 'Resting Stillness', empirical: 'Diastolic Zero-Point' },
  heart_dna: { intuitive: 'Harmonic Braid', empirical: 'Heart-DNA Phi Coupler' },
  coherence_memory: { intuitive: 'Personal Baseline', empirical: 'Coherence Memory' },
  diagnostics: { intuitive: 'Signal Clarity', empirical: 'Master DSP Diagnostics' },
  bentov_wave: { intuitive: '7 Hz Resonance', empirical: 'Bentov Aortic Standing Wave' },
  time_dilation: { intuitive: 'Felt Time Flow', empirical: 'Subjective Time-Dilation Lab' },
  interoception_lab: { intuitive: 'Inner Heart Sense', empirical: 'Interoception & HEP Lab' },
  prestimulus_lab: { intuitive: 'Anticipation Calm', empirical: 'Pre-Stimulus HRV Lab' },
  pacer: { intuitive: 'Breath Rhythm', empirical: 'Resonant Breath Pacer' },
  hvmb_heart: { intuitive: 'Heart Twist Flow', empirical: '3D Helical Heart (HVMB)' },
  dyadic_sync: { intuitive: 'Two-Heart Sync', empirical: 'Dyadic PLV Sync Lab' },
  bioinfo_carrier: { intuitive: '4-Channel Flow', empirical: 'Bio-Information Carrier' },
  mcg_dipole: { intuitive: 'Magnetic Torus', empirical: 'MCG Magnetic Dipole' },
  space_weather: { intuitive: 'Earth & Solar Field', empirical: 'Space Weather & Kp Coupler' },
  ecg: { intuitive: 'Live Heart Wave', empirical: '130 Hz Live ECG' },
  pulse: { intuitive: 'Live Pulse Rhythm', empirical: 'Pulse & Tachogram' },
  vascular: { intuitive: 'Vascular Pulse Wave', empirical: 'Vascular Transit (PPG/PTT)' },
  telemetry: { intuitive: 'Sensor Signal', empirical: 'Hardware Telemetry & SQI' },
  loop: { intuitive: 'Electrical Loop', empirical: 'VCG Phase Loop' },
  seismic: { intuitive: 'Valve Motion', empirical: 'Seismocardiogram (SCG)' },
  spark: { intuitive: 'Heart Spark', empirical: 'Electromechanical PEP' },
  biomechanical: { intuitive: 'Posture & Stillness', empirical: 'Thoracic Biomechanics' },
  sonic: { intuitive: 'Voice Resonance', empirical: 'Sonic Voice Mirror' },
  tuner: { intuitive: 'Earth Harmonics', empirical: 'Planetary & Schumann Tuner' },
  harmonics: { intuitive: 'Harmonic Ratios', empirical: 'Cardiac Interval Harmonics' }
};

export const MODULE_SUGGESTED_PRESETS: Record<string, readonly [string, string]> = {
  auto: ['velvet_muse', 'amber_conservatory'],
  holistic_dashboard: ['velvet_muse', 'amber_conservatory'],
  master_vagal_hub: ['candlelight_strings', 'quiet_library'],
  resonance_suite: ['baroreflex_tide', 'pebble_tide_lullaby'],
  clinical_ecg_suite: ['pulse_wood_cadence', 'moonlit_upright'],
  nonlinear_suite: ['fractal_harp_lattice', 'glass_and_pendulum'],
  mechanics_somatic_suite: ['valve_aorta_pulse', 'postural_stillness'],
  acoustic_harmonic_suite: ['chest_vocal_anchor', 'pure_ratio_study'],
  contemplative_lab_suite: ['thoracic_sub_anchor', 'time_horizon_drift'],
  frontier_3d_suite: ['toroidal_stillness', 'submerged_cathedral'],
  dyadic_memory_suite: ['two_heart_orbit', 'solar_wind_choir'],
  diagnostics_telemetry_suite: ['evening_soliloquy', 'breath_only'],
  // 5 Alien Chambers
  horizon: ['baroreflex_tide', 'velvet_muse'],
  cymatic: ['fractal_harp_lattice', 'glass_and_pendulum'],
  vessel: ['thoracic_sub_anchor', 'valve_aorta_pulse'],
  mind: ['chapel_81_glass', 'chest_vocal_anchor'],
  peace: ['schumann_horizon', 'two_heart_orbit'],
  // Individual 44 Modules
  bentov_wave: ['thoracic_sub_anchor', 'open_pelagic_swell'],
  time_dilation: ['time_horizon_drift', 'ice_shelf_vibraphone'],
  interoception_lab: ['breath_only', 'woolen_dawn'],
  zeropoint: ['submerged_cathedral', 'woolen_dawn'],
  pacer: ['baroreflex_tide', 'high_meadow_brook'],
  coherence_memory: ['chrono_strata_memory', 'moonlit_upright'],
  hvmb_heart: ['candlelight_strings', 'contrabass_felt_hammer'],
  dyadic_sync: ['two_heart_orbit', 'amber_conservatory'],
  bioinfo_carrier: ['fractal_harp_lattice', 'brass_reed_vespers'],
  mcg_dipole: ['toroidal_stillness', 'monastery_nave'],
  space_weather: ['solar_wind_choir', 'schumann_horizon'],
  prestimulus_lab: ['breath_only', 'quiet_library'],
  syntropy_wave: ['chapel_81_glass', 'silver_adagio'],
  heart_dna: ['pure_ratio_study', 'chapel_81_glass'],
  ecg: ['pulse_wood_cadence', 'evening_soliloquy'],
  pulse: ['pulse_wood_cadence', 'pebble_tide_lullaby'],
  spectral: ['baroreflex_tide', 'high_ridge_flute'],
  mayer: ['baroreflex_tide', 'pebble_tide_lullaby'],
  poincare: ['harp_marimba_lattice', 'candlelight_strings'],
  vagal_dynamics: ['candlelight_strings', 'chest_vocal_anchor'],
  vagal_age: ['silver_adagio', 'chrono_strata_memory'],
  polyvagal: ['ember_descent_478', 'cozy_hearth'],
  vascular: ['valve_aorta_pulse', 'kelp_forest_drift'],
  alternans: ['moonlit_upright', 'vibraphone_mist'],
  cardiopulmonary: ['baroreflex_tide', 'high_ridge_flute'],
  telemetry: ['evening_soliloquy', 'breath_only'],
  lorenz: ['fractal_harp_lattice', 'bowed_metal_air'],
  distribution: ['quiet_library', 'silk_zither_courtyard'],
  recurrence: ['glass_and_pendulum', 'vibraphone_mist'],
  resilience: ['fractal_harp_lattice', 'glacier_pine_ridge'],
  hysteresis: ['kelp_forest_drift', 'amber_conservatory'],
  lens: ['fern_canopy_shower', 'cedar_moss_kalimba'],
  strata: ['chrono_strata_memory', 'ice_shelf_vibraphone'],
  neuro: ['quiet_library', 'harp_marimba_lattice'],
  loop: ['contrabass_felt_hammer', 'bowed_metal_air'],
  carrier: ['high_ridge_flute', 'desert_tanpura_dusk'],
  seismic: ['valve_aorta_pulse', 'thoracic_sub_anchor'],
  spark: ['valve_aorta_pulse', 'pulse_wood_cadence'],
  biomechanical: ['postural_stillness', 'cedar_moss_kalimba'],
  sonic: ['chest_vocal_anchor', 'monastery_nave'],
  resonance: ['baroreflex_tide', 'himalayan_bronze'],
  tuner: ['schumann_horizon', 'desert_tanpura_dusk'],
  harmonics: ['pure_ratio_study', 'chapel_81_glass'],
  diagnostics: ['evening_soliloquy', 'breath_only']
};

export function getFocusDisplayLabel(
  focusId: string | null,
  lens: 'INTUITIVE' | 'CLASSICAL' = 'INTUITIVE'
): string {
  const key = focusId || 'auto';
  const entry = MODULE_FOCUS_LABELS[key];
  if (entry) {
    return lens === 'INTUITIVE' ? entry.intuitive : entry.empirical;
  }
  const meta = MODULE_MAP[key];
  return meta?.shortTitle || 'Holistic Balance';
}

/**
 * Computes a normalized Sound Studio steering vector from global `DiagnosticsMetrics`
 * for any module ID (or `'auto'` holistic mode). Pure & side-effect free.
 */
export function evaluateFocusFromDiagnostics(
  focusId: string | null,
  d: DiagnosticsMetrics,
  bpm = 0
): SoundStudioSteeringVector {
  const id = focusId || 'auto';
  const sourceLabel = MODULE_FOCUS_LABELS[id] ?? {
    intuitive: MODULE_MAP[id]?.shortTitle || 'Holistic Balance',
    empirical: MODULE_MAP[id]?.title || 'Holistic Composite'
  };

  const hasLiveRr = bpm > 25 || (d.meanRr ?? 0) > 250;
  const baseCoh = hasLiveRr ? clamp((d.coherence60s || d.coherenceScore || 55) / 100, 0, 1) : 0.55;
  const baseMayer = hasLiveRr ? clamp((d.mayerPurity || d.lissajousLock || d.coherenceScore || 50) / 100, 0, 1) : 0.50;
  const baseAlpha = hasLiveRr ? clamp(d.ddfa?.alphaT || d.alpha1 || 1.0, 0.5, 1.5) : 1.0;
  const baseDistEn = hasLiveRr && (d.distEntropy?.distEn ?? 0) > 0 ? clamp(d.distEntropy!.distEn, 0, 1) : 0.65;
  const basePip = hasLiveRr && d.costaHrf?.ready ? clamp(d.costaHrf.pip, 0, 100) : 32;
  const baseStillness = clamp(
    d.accTotalPower > 0 ? 1 - clamp(d.accTotalPower / 25, 0, 0.85) : 0.78,
    0.15,
    1
  );

  let coherence = baseCoh;
  let mayerLock = baseMayer;
  let alphaT = baseAlpha;
  let distEn = baseDistEn;
  let pip = basePip;
  let stillness = baseStillness;
  let consonance = hasLiveRr && d.harmonicConsonance > 0 ? clamp(d.harmonicConsonance / 100, 0, 1) : baseCoh;
  let cardioRespPhaseLock = clamp(
    d.cardioPulmonary?.ready ? d.cardioPulmonary.phaseLockIndex : baseMayer,
    0,
    1
  );
  // Treat zeroed idle hfNu as neutral 0.5 so unconnected/warmup does not mud-boost EQ low shelf
  const hfNorm01 = hasLiveRr && (d.hfNu > 0 || d.lfNu > 0) ? clamp(d.hfNu / 100, 0, 1) : 0.5;
  let vagalAirRatio = clamp(hfNorm01 * (1 - clamp(basePip / 140, 0, 0.65)), 0, 1);
  const rrIntervalMs = clamp(bpm > 25 ? 60000 / bpm : 920, 400, 1500);
  const rawPttMs = (d.hemo?.pttMs ?? 0) > 0 ? d.hemo!.pttMs : d.pulseTransitTime > 0 ? d.pulseTransitTime : 210;
  const vascularPttMs = clamp(rawPttMs, 120, 380);
  let postureTiltBias = clamp((d.postureAngle ?? 0) / 45, -1, 1);
  let dyadicPlv = 0;
  let geomagneticKpNorm = 0.22;
  const signalQualityGate = hasLiveRr ? clamp((d.signalQualityIndex ?? 90) / 100, 0, 1) : 0.9;
  let summaryText = `${Math.round(coherence * 100)}% Sync`;

  switch (id) {
    case 'mayer': {
      mayerLock = clamp((d.mayerPurity ?? d.coherenceScore ?? 50) / 100, 0, 1);
      coherence = clamp(0.65 * mayerLock + 0.35 * baseCoh, 0, 1);
      summaryText = `Mayer Lock ${Math.round(mayerLock * 100)}%`;
      break;
    }
    case 'resonance': {
      mayerLock = clamp((d.mayerPurity ?? d.lissajousLock ?? d.coherenceScore ?? 50) / 100, 0, 1);
      coherence = clamp(Math.max(mayerLock, baseCoh), 0, 1);
      summaryText = `Resonance ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'spectral': {
      const peakCoh = clamp((d.coherenceScore ?? 50) / 100, 0, 1);
      coherence = peakCoh;
      mayerLock = clamp(Math.max(peakCoh * 0.92, baseMayer), 0, 1);
      summaryText = `Spectral Coherence ${Math.round(peakCoh * 100)}%`;
      break;
    }
    case 'cardiopulmonary': {
      const cpc = clamp(
        ((d.cardioPulmonary?.phaseLockIndex !== undefined
          ? d.cardioPulmonary.phaseLockIndex * 100
          : undefined) ?? d.cpcCoherence ?? d.lissajousLock ?? baseCoh * 100) / 100,
        0,
        1
      );
      coherence = cpc;
      mayerLock = cpc;
      summaryText = `Cardiopulmonary Lock ${Math.round(cpc * 100)}%`;
      break;
    }
    case 'vagal_dynamics': {
      const rmssd = d.rmssd30s ?? d.rmssd ?? 35;
      const vagalNorm = clamp((rmssd - 10) / 65, 0, 1);
      const prsaBonus = d.shortTermPrsa?.ready ? clamp(d.shortTermPrsa.dcMs / 18, 0, 1) : vagalNorm;
      coherence = clamp(0.55 * vagalNorm + 0.45 * prsaBonus, 0, 1);
      stillness = clamp(0.5 * baseStillness + 0.5 * coherence, 0, 1);
      summaryText = `Vagal Brake ${Math.round(rmssd)} ms`;
      break;
    }
    case 'polyvagal': {
      const ventral = clamp(
        (d.bivariateAutonomic?.ready
          ? d.bivariateAutonomic.parasympatheticAxis
          : d.coherenceScore ?? 55) / 100,
        0,
        1
      );
      const csi = clamp(d.csi ?? 2.0, 0.5, 6);
      const sympTension = clamp((csi - 1.5) / 3.5, 0, 1);
      coherence = clamp(0.65 * ventral + 0.35 * (1 - sympTension), 0, 1);
      pip = clamp(sympTension * 80, 5, 90);
      summaryText = `Ventral Tone ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'poincare': {
      const sd1Norm = clamp((d.sd1 ?? 28) / 55, 0, 1);
      const ratio = clamp(d.sd1Sd2Ratio ?? 0.5, 0.1, 1.2);
      coherence = clamp(0.6 * sd1Norm + 0.4 * clamp(ratio / 0.8, 0, 1), 0, 1);
      consonance = coherence;
      summaryText = `SD1 ${Math.round(d.sd1 ?? 0)} ms`;
      break;
    }
    case 'lens': {
      const ready = Boolean(d.costaHrf?.ready || bpm > 0);
      const lensP = computeLensAudioParams(d.costaHrf?.pas ?? d.pas ?? 18, d.costaHrf?.pip ?? 32, ready);
      coherence = clamp(lensP.fluency, 0, 1);
      pip = clamp(d.costaHrf?.pip ?? (1 - lensP.fluency) * 75, 0, 100);
      summaryText = `Fluency ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'hysteresis': {
      const elast = clamp((d.recoveryElasticity ?? baseCoh * 100) / 100, 0, 1);
      coherence = elast;
      mayerLock = clamp(0.6 * elast + 0.4 * baseMayer, 0, 1);
      summaryText = `Recovery Elasticity ${Math.round(elast * 100)}%`;
      break;
    }
    case 'vagal_age': {
      const rmssdNorm = clamp(((d.rmssd ?? 38) - 12) / 60, 0, 1);
      coherence = clamp(0.6 * rmssdNorm + 0.4 * baseCoh, 0, 1);
      stillness = clamp(0.6 + 0.4 * rmssdNorm, 0, 1);
      summaryText = d.vagalPhysioAge ? `Vagal Age ${Math.round(d.vagalPhysioAge)} yrs` : 'Vagal Age';
      break;
    }
    case 'neuro': {
      const flow = clamp(d.cognitive?.flowCoherence ?? baseCoh, 0, 1);
      const cap = clamp((d.cognitive?.capacitance ?? 65) / 100, 0, 1);
      coherence = clamp(0.6 * flow + 0.4 * cap, 0, 1);
      pip = clamp((1 - flow) * 65, 5, 85);
      summaryText = `Focus Reserve ${Math.round(cap * 100)}%`;
      break;
    }
    case 'alternans': {
      const twaMv = d.twa?.deltaUv ?? d.twa?.alternansVolts ?? 18;
      const steady = clamp(1 - twaMv / 65, 0.15, 1);
      coherence = steady;
      consonance = steady;
      pip = clamp((1 - steady) * 70, 0, 80);
      summaryText = `TWA Steadiness ${Math.round(steady * 100)}%`;
      break;
    }
    case 'carrier': {
      const integ = clamp((d.carrierIntegrity ?? 75) / 100, 0, 1);
      coherence = clamp(0.55 * integ + 0.45 * baseCoh, 0, 1);
      mayerLock = coherence;
      summaryText = `Carrier Integrity ${Math.round(integ * 100)}%`;
      break;
    }
    case 'strata': {
      const alike = d.oddBeats?.beats ? 1 - d.oddBeats.odd / d.oddBeats.beats : 0.5;
      coherence = clamp(alike * 0.5 + baseCoh * 0.5, 0, 1);
      summaryText = d.oddBeats?.beats ? `Beats Alike ${Math.round(alike * 100)}%` : 'Awaiting ECG';
      break;
    }
    case 'resilience': {
      const alphaDist = Math.abs(baseAlpha - 1.0);
      const alphaFit = clamp(1 - alphaDist / 0.55, 0.1, 1);
      coherence = clamp(0.55 * alphaFit + 0.45 * baseDistEn, 0, 1);
      summaryText = `DDFA aT ${baseAlpha.toFixed(2)} · DistEn ${baseDistEn.toFixed(2)}`;
      break;
    }
    case 'lorenz': {
      const lor = mapLorenzAudioParams({
        d2: d.lorenzDimension ?? 1.6,
        predictability: clamp((d.lorenzDensity ?? 60) / 100, 0, 1),
        netInfoFlow: d.takensInfoFlow?.netInfoFlow ?? 0,
        state: 'ORBIT',
        ready: bpm > 0,
        sqiGated: (d.signalQualityIndex ?? 100) < 60
      });
      coherence = clamp(lor.convergence, 0, 1);
      consonance = clamp(lor.warmth, 0, 1);
      pip = clamp(lor.detuneHz * 35, 5, 85);
      summaryText = `Attractor D2 ${(d.lorenzDimension ?? 0).toFixed(2)}`;
      break;
    }
    case 'recurrence': {
      const det = clamp(d.rqa?.det !== undefined ? d.rqa.det / 100 : baseCoh, 0, 1);
      const lam = clamp(d.rqa?.lam !== undefined ? d.rqa.lam / 100 : baseStillness, 0, 1);
      coherence = det;
      stillness = lam;
      summaryText = `RQA DET ${Math.round(det * 100)}%`;
      break;
    }
    case 'distribution': {
      const distP = computeDistributionAudioParams(
        d.stressIndex ?? 90,
        d.tinn ?? 180,
        bpm > 0
      );
      coherence = clamp(distP.openness, 0, 1);
      pip = clamp((1 - distP.openness) * 75, 5, 85);
      summaryText = `Baevsky SI ${Math.round(d.stressIndex ?? 0)}`;
      break;
    }
    case 'syntropy_wave': {
      const syn = clamp((d.syntropy?.syntropyIndex ?? baseCoh * 100) / 100, 0, 1);
      coherence = syn;
      mayerLock = clamp(0.7 * syn + 0.3 * baseMayer, 0, 1);
      summaryText = `Syntropy ${Math.round(syn * 100)}%`;
      break;
    }
    case 'zeropoint': {
      const zp = clamp((d.zpScore ?? 65) / 100, 0, 1);
      stillness = zp;
      coherence = clamp(0.65 * zp + 0.35 * baseCoh, 0, 1);
      mayerLock = coherence;
      summaryText = `Zero-Point ${Math.round(zp * 100)}%`;
      break;
    }
    case 'heart_dna': {
      const hd = clamp((d.heartDna?.conformationalCouplingIndex ?? baseCoh * 100) / 100, 0, 1);
      const phi = clamp((d.heartDna?.phiCascadeLock ?? baseMayer * 100) / 100, 0, 1);
      coherence = hd;
      mayerLock = phi;
      consonance = phi;
      summaryText = `Phi Braid ${Math.round(phi * 100)}%`;
      break;
    }
    case 'coherence_memory': {
      coherence = baseCoh;
      mayerLock = baseMayer;
      summaryText = `Baseline Sync ${Math.round(baseCoh * 100)}%`;
      break;
    }
    case 'diagnostics': {
      const sqi = clamp((d.signalQualityIndex ?? 85) / 100, 0, 1);
      coherence = clamp(0.5 * sqi + 0.5 * baseCoh, 0, 1);
      summaryText = `SQI ${Math.round(sqi * 100)}% · Sync ${Math.round(baseCoh * 100)}%`;
      break;
    }
    case 'bentov_wave': {
      coherence = clamp(0.6 * baseStillness + 0.4 * baseMayer, 0, 1);
      summaryText = `7 Hz Wave Lock ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'time_dilation': {
      coherence = clamp(0.55 * baseCoh + 0.45 * baseStillness, 0, 1);
      summaryText = `Temporal Stillness ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'interoception_lab': {
      // Soft and low, so the beat you feel stays louder than the music
      coherence = baseCoh;
      stillness = clamp(0.75 + 0.25 * baseStillness, 0, 1);
      pip = Math.min(basePip, 24);
      summaryText = `Interoception Focus`;
      break;
    }
    case 'prestimulus_lab': {
      // Even and quiet: the sound must not hint at the trial that comes next
      coherence = 0.6;
      mayerLock = 0.4;
      consonance = 0.6;
      stillness = 0.9;
      pip = 20;
      summaryText = `Anticipation Baseline`;
      break;
    }
    case 'pacer': {
      coherence = clamp(0.5 * baseCoh + 0.5 * baseMayer, 0, 1);
      cardioRespPhaseLock = clamp(0.5 * cardioRespPhaseLock + 0.5 * baseMayer, 0, 1);
      summaryText = `Breath Lock ${Math.round(cardioRespPhaseLock * 100)}%`;
      break;
    }
    case 'hvmb_heart': {
      const twist01 = clamp(Math.abs(d.hvmb?.apicalTwistDeg ?? 14) / 28, 0, 1);
      coherence = clamp(0.55 * baseCoh + 0.45 * twist01, 0, 1);
      summaryText = `Helical Torsion ${Math.round(twist01 * 100)}%`;
      break;
    }
    case 'dyadic_sync': {
      // Two hearts are measured on the Two-Heart Sync screen, which pushes the real values.
      dyadicPlv = 0;
      coherence = baseCoh;
      summaryText = 'Waiting for a second heart';
      break;
    }
    case 'bioinfo_carrier': {
      const integ = clamp((d.carrierIntegrity ?? 75) / 100, 0, 1);
      coherence = clamp(0.5 * integ + 0.5 * baseCoh, 0, 1);
      summaryText = `Carrier Sync ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'mcg_dipole': {
      coherence = clamp(0.6 * baseCoh + 0.4 * baseStillness, 0, 1);
      summaryText = `Dipole Field ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'space_weather': {
      coherence = baseCoh;
      summaryText = `Earth Field ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'ecg':
    case 'loop': {
      // The electrical shape leads: a clean, repeating beat opens the harmony
      const shape = d.oddBeats?.beats
        ? 1 - d.oddBeats.odd / d.oddBeats.beats
        : clamp((d.carrierIntegrity || baseCoh * 100) / 100, 0, 1);
      coherence = clamp(0.6 * shape + 0.4 * baseCoh, 0, 1);
      consonance = shape;
      summaryText = bpm > 0 ? `${Math.round(bpm)} BPM · ${Math.round(rrIntervalMs)} ms` : `ECG Ready`;
      break;
    }
    case 'pulse': {
      // The pace itself leads: a slower, easier pulse sits softer
      const ease = clamp((95 - (bpm > 25 ? bpm : 70)) / 45, 0, 1);
      coherence = clamp(0.6 * baseCoh + 0.4 * ease, 0, 1);
      stillness = clamp(0.5 * baseStillness + 0.5 * ease, 0.15, 1);
      summaryText = bpm > 0 ? `${Math.round(bpm)} BPM · ${Math.round(rrIntervalMs)} ms` : `Pulse Ready`;
      break;
    }
    case 'vascular': {
      coherence = clamp(0.5 * baseCoh + 0.5 * clamp(vascularPttMs / 320, 0.2, 1), 0, 1);
      summaryText = `Transit ${Math.round(vascularPttMs)} ms`;
      break;
    }
    case 'telemetry': {
      coherence = clamp(0.6 * signalQualityGate + 0.4 * baseCoh, 0, 1);
      summaryText = `Signal Quality ${Math.round(signalQualityGate * 100)}%`;
      break;
    }
    case 'seismic':
    case 'spark': {
      const pep01 = clamp(1 - Math.abs((d.hvmb?.pepMs ?? d.pepLatency ?? 95) - 95) / 60, 0.2, 1);
      coherence = clamp(0.5 * pep01 + 0.5 * baseStillness, 0, 1);
      summaryText = `Valve Motion ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'biomechanical': {
      stillness = baseStillness;
      coherence = clamp(0.65 * baseStillness + 0.35 * (1 - Math.abs(postureTiltBias)), 0, 1);
      summaryText = `Stillness ${Math.round(baseStillness * 100)}%`;
      break;
    }
    case 'sonic': {
      const hnr01 = clamp((d.voice?.hnr ?? 14) / 24, 0, 1);
      coherence = clamp(0.55 * hnr01 + 0.45 * baseCoh, 0, 1);
      consonance = coherence;
      summaryText = `Voice Clarity ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'tuner':
    case 'harmonics': {
      coherence = clamp(0.55 * consonance + 0.45 * baseCoh, 0, 1);
      summaryText = `Harmonic Lock ${Math.round(consonance * 100)}%`;
      break;
    }
    default: {
      // Holistic / Auto composite blend
      coherence = clamp(0.55 * baseCoh + 0.45 * baseMayer, 0, 1);
      mayerLock = baseMayer;
      summaryText = `Sync ${Math.round(coherence * 100)}%`;
      break;
    }
  }

  return {
    sourceId: id,
    sourceLabel,
    summaryText,
    coherence,
    mayerLock,
    alphaT,
    distEn,
    pip,
    stillness,
    consonance,
    cardioRespPhaseLock,
    vagalAirRatio,
    rrIntervalMs,
    vascularPttMs,
    postureTiltBias,
    dyadicPlv,
    geomagneticKpNorm,
    signalQualityGate
  };
}

class ModuleAudioFocusService {
  private focusId: string | null = null;
  private listeners = new Set<(focusId: string | null) => void>();
  private modulations = new Map<string, PushedModulation>();
  private goalProgressSource: ((id: string | null) => number | null) | null = null;
  private detectedVoicePitchHz: number | null = null;
  private detectedVoiceUpdatedAtMs = 0;

  getFocusId(): string | null {
    return this.focusId;
  }

  setDetectedVoicePitchHz(hz: number | null): void {
    if (hz === null) {
      this.detectedVoicePitchHz = null;
      this.detectedVoiceUpdatedAtMs = 0;
      return;
    }
    if (!Number.isFinite(hz) || hz < 70 || hz > 380) {
      return;
    }
    this.detectedVoicePitchHz = hz;
    this.detectedVoiceUpdatedAtMs = Date.now();
  }

  getDetectedVoicePitchHz(): number | null {
    if (this.detectedVoicePitchHz === null) return null;
    if (Date.now() - this.detectedVoiceUpdatedAtMs > 60_000) return null;
    return this.detectedVoicePitchHz;
  }

  getFocusLabel(lens: 'INTUITIVE' | 'CLASSICAL' = 'INTUITIVE'): string {
    return getFocusDisplayLabel(this.focusId, lens);
  }

  setFocus(moduleId: string | null): void {
    const normalized = moduleId && moduleId !== 'auto' ? moduleId : null;
    if (this.focusId === normalized) return;
    this.focusId = normalized;
    this.listeners.forEach((fn) => fn(this.focusId));
  }

  subscribe(listener: (focusId: string | null) => void): () => void {
    this.listeners.add(listener);
    listener(this.focusId);
    return () => {
      this.listeners.delete(listener);
    };
  }

  pushModuleModulation(
    moduleId: string,
    partial: Omit<PushedModulation, 'updatedAtMs'>
  ): void {
    this.modulations.set(moduleId, {
      ...partial,
      updatedAtMs: Date.now()
    });
  }

  clearMountedTelemetry(moduleId: string): void {
    this.modulations.delete(moduleId);
  }

  /** 0..1 toward the focused instrument's own goal, from its journey. */
  setGoalProgressSource(source: ((id: string | null) => number | null) | null): void {
    this.goalProgressSource = source;
  }

  resolveCurrentVector(diagnostics: DiagnosticsMetrics, bpm = 0): SoundStudioSteeringVector {
    return this.leanTowardGoal(this.resolveMeasuredVector(diagnostics, bpm));
  }

  /** The harmony opens and the tension eases as this instrument's own number nears its goal. */
  private leanTowardGoal(vec: SoundStudioSteeringVector): SoundStudioSteeringVector {
    const p = this.goalProgressSource?.(this.focusId) ?? null;
    if (p === null) return vec;
    return {
      ...vec,
      coherence: clamp(vec.coherence * 0.6 + p * 0.4, 0, 1),
      consonance: clamp(vec.consonance * 0.7 + p * 0.3, 0, 1),
      pip: clamp(vec.pip * (1.1 - 0.35 * p), 0, 100)
    };
  }

  private resolveMeasuredVector(diagnostics: DiagnosticsMetrics, bpm: number): SoundStudioSteeringVector {
    const base = evaluateFocusFromDiagnostics(this.focusId, diagnostics, bpm);
    const activeKey = this.focusId || 'holistic_dashboard';
    const pushed = this.modulations.get(activeKey);
    if (!pushed || Date.now() - pushed.updatedAtMs > 4500) {
      return base;
    }
    return {
      ...base,
      coherence: pushed.coherence !== undefined ? clamp(pushed.coherence, 0, 1) : base.coherence,
      mayerLock: pushed.mayerLock !== undefined ? clamp(pushed.mayerLock, 0, 1) : base.mayerLock,
      alphaT: pushed.alphaT !== undefined ? clamp(pushed.alphaT, 0.5, 1.5) : base.alphaT,
      distEn: pushed.distEn !== undefined ? clamp(pushed.distEn, 0, 1) : base.distEn,
      pip: pushed.pip !== undefined ? clamp(pushed.pip, 0, 100) : base.pip,
      stillness: pushed.stillness !== undefined ? clamp(pushed.stillness, 0, 1) : base.stillness,
      consonance: pushed.consonance !== undefined ? clamp(pushed.consonance, 0, 1) : base.consonance,
      cardioRespPhaseLock:
        pushed.cardioRespPhaseLock !== undefined
          ? clamp(pushed.cardioRespPhaseLock, 0, 1)
          : base.cardioRespPhaseLock,
      vagalAirRatio:
        pushed.vagalAirRatio !== undefined ? clamp(pushed.vagalAirRatio, 0, 1) : base.vagalAirRatio,
      rrIntervalMs:
        pushed.rrIntervalMs !== undefined ? clamp(pushed.rrIntervalMs, 400, 1500) : base.rrIntervalMs,
      vascularPttMs:
        pushed.vascularPttMs !== undefined
          ? clamp(pushed.vascularPttMs, 120, 380)
          : base.vascularPttMs,
      postureTiltBias:
        pushed.postureTiltBias !== undefined
          ? clamp(pushed.postureTiltBias, -1, 1)
          : base.postureTiltBias,
      dyadicPlv: pushed.dyadicPlv !== undefined ? clamp(pushed.dyadicPlv, 0, 1) : base.dyadicPlv,
      geomagneticKpNorm:
        pushed.geomagneticKpNorm !== undefined
          ? clamp(pushed.geomagneticKpNorm, 0, 1)
          : base.geomagneticKpNorm,
      signalQualityGate:
        pushed.signalQualityGate !== undefined
          ? clamp(pushed.signalQualityGate, 0, 1)
          : base.signalQualityGate,
      summaryText: pushed.summaryText || base.summaryText
    };
  }
}

export const moduleAudioFocus = new ModuleAudioFocusService();

export interface TierAAudioAdapter {
  isActive: () => boolean;
  subscribe: (listener: (active: boolean) => void) => () => void;
  start: () => boolean;
  stop: () => void;
  onUnmount: () => void;
  pauseForVisibility: () => void;
  push: (partial: Omit<PushedModulation, 'updatedAtMs'>) => void;
}

/**
 * Creates a standard steering adapter for any Tier-A biofeedback module.
 * - Clicking Audio on the card toggles Sound Studio focused on this module.
 * - Switching suite tabs (`onUnmount` / `pauseForVisibility`) preserves Sound Studio playback
 *   and hands steering seamlessly to global worker `DiagnosticsMetrics`.
 */
export function createTierAAudioAdapter(moduleId: string): TierAAudioAdapter {
  const listeners = new Set<(active: boolean) => void>();

  const isFocusedAndPlaying = () =>
    alienAudioEngine.isActive() && moduleAudioFocus.getFocusId() === moduleId;

  let prevActive = isFocusedAndPlaying();
  const notifyIfChanged = () => {
    const next = isFocusedAndPlaying();
    if (next !== prevActive) {
      prevActive = next;
      listeners.forEach((fn) => fn(next));
    }
  };

  alienAudioEngine.subscribeConfig(() => notifyIfChanged());
  moduleAudioFocus.subscribe(() => notifyIfChanged());

  return {
    isActive: isFocusedAndPlaying,
    subscribe(listener) {
      listeners.add(listener);
      listener(isFocusedAndPlaying());
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      if (audioArbiter.isMuted()) return false;
      moduleAudioFocus.setFocus(moduleId);
      const ok = alienAudioEngine.start('horizon');
      notifyIfChanged();
      return ok;
    },
    stop() {
      if (!isFocusedAndPlaying()) return;
      moduleAudioFocus.setFocus(null);
      if (alienAudioEngine.isActive()) {
        alienAudioEngine.stop();
      }
      notifyIfChanged();
    },
    onUnmount() {
      moduleAudioFocus.clearMountedTelemetry(moduleId);
    },
    pauseForVisibility() {
      // Sound Studio persists cleanly across suite tab switches; only clear stale local ref
      moduleAudioFocus.clearMountedTelemetry(moduleId);
    },
    push(partial) {
      moduleAudioFocus.pushModuleModulation(moduleId, partial);
    }
  };
}
