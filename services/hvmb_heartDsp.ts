/**
 * Pure DSP, Cardiac-Cycle Electromechanics, Warmup, Freshness, SQI Gate,
 * Provenance Resolution & Real-Hardware-Only Record Helpers for the
 * 3D Helical Ventricular Myocardial Band (`hvmb_heart`) module.
 *
 * Strictly DOM/React/Three-free so every function is deterministic and
 * directly verifiable in Node unit tests.
 */

export type HvmbPhaseId = 'IVC' | 'EJECTION' | 'IVR' | 'FILLING' | 'DIASTASIS';
export type HvmbMobiusState =
  | 'CALIBRATING'
  | 'PHASE_CONJUGATE'
  | 'COILED_FLOW'
  | 'TURBULENT_VORTEX';

export interface HvmbCyclePhaseBounds {
  qrsEnd: number;
  ivcEnd: number;
  ejectEnd: number;
  ivrEnd: number;
  fillEnd: number;
}

export interface HvmbAccSample {
  t: number; // ms
  x: number; // G
  y: number; // G
  z: number; // G
}

export interface HvmbMetricsInput {
  qtcBazett: number;
  qtcFridericia: number;
  rawQtMs: number;
  qrsDuration: number;
  apicalTwistDeg: number;
  basalCoilRatio: number;
  scalarCancellationIndex: number;
  pepMs?: number;
  lvetMs?: number;
  shearThrustRatio?: number;
  mechanicalSource?: 'SCG_LIVE' | 'ECG_MODEL' | 'RR_ONLY';
  mobiusState: HvmbMobiusState;
}

export const HVMB_WARMUP_BEATS = 5;
export const HVMB_SIGNAL_STALE_MS = 8000;
export const HVMB_ARTIFACT_GATE_RATE = 0.20;
export const HVMB_MOTION_RMS_GATE_G = 0.45;
export const HVMB_CYCLE_CURVE_POINTS = 128;
export const HVMB_REFERENCE_TWIST_DEG = 14.5;
export const HVMB_COHERENT_CONFIRM_TICKS = 2;

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/**
 * Computes normalized [0..1] cardiac-cycle phase boundaries from live BPM,
 * QRS duration, Pre-Ejection Period (PEP), and Left Ventricular Ejection Time (LVET).
 * Guarantees strict monotonic ordering: 0 < ivcEnd < ejectEnd < ivrEnd < fillEnd < 1.
 */
export function computeHvmbPhaseBounds(
  hvmb: Pick<HvmbMetricsInput, 'qrsDuration' | 'pepMs' | 'lvetMs'>,
  bpm: number
): HvmbCyclePhaseBounds {
  const safeBpm = Number.isFinite(bpm) && bpm > 35 && bpm < 180 ? bpm : 64;
  const rrMs = 60000 / safeBpm;
  const qrsMs =
    typeof hvmb.qrsDuration === 'number' &&
    Number.isFinite(hvmb.qrsDuration) &&
    hvmb.qrsDuration >= 60 &&
    hvmb.qrsDuration <= 160
      ? hvmb.qrsDuration
      : 92;
  const pepMs =
    typeof hvmb.pepMs === 'number' &&
    Number.isFinite(hvmb.pepMs) &&
    hvmb.pepMs >= 45 &&
    hvmb.pepMs <= 185
      ? hvmb.pepMs
      : 92;
  const lvetMs =
    typeof hvmb.lvetMs === 'number' &&
    Number.isFinite(hvmb.lvetMs) &&
    hvmb.lvetMs >= 160 &&
    hvmb.lvetMs <= 390
      ? hvmb.lvetMs
      : 285;

  const qrsEnd = clamp(qrsMs / rrMs, 0.055, 0.16);
  const ivcEnd = clamp(pepMs / rrMs, 0.06, 0.18);
  const ejectEnd = clamp((pepMs + lvetMs) / rrMs, ivcEnd + 0.16, 0.56);
  const ivrEnd = clamp(ejectEnd + 0.12, ejectEnd + 0.08, 0.70);
  const fillEnd = clamp(ivrEnd + 0.20, ivrEnd + 0.12, 0.88);
  return { qrsEnd, ivcEnd, ejectEnd, ivrEnd, fillEnd };
}

/**
 * Returns a representative phase [0..1] inside the requested cardiac stage
 * for manual click-to-inspect scrubbing.
 */
export function getHvmbStageMidpoint(
  stageId: HvmbPhaseId,
  pb: HvmbCyclePhaseBounds
): number {
  switch (stageId) {
    case 'IVC':
      return pb.ivcEnd * 0.52;
    case 'EJECTION':
      return (pb.ivcEnd + pb.ejectEnd) * 0.5;
    case 'IVR':
      return (pb.ejectEnd + pb.ivrEnd) * 0.5;
    case 'FILLING':
      return (pb.ivrEnd + pb.fillEnd) * 0.5;
    case 'DIASTASIS':
      return (pb.fillEnd + 0.99) * 0.5;
  }
}

/**
 * Classifies a normalized cardiac cycle phase [0..1) into one of the 5 HVMB stages.
 */
export function getHvmbCardiacPhaseId(
  phase: number,
  pb: HvmbCyclePhaseBounds
): HvmbPhaseId {
  const p = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  if (p < pb.ivcEnd) return 'IVC';
  if (p < pb.ejectEnd) return 'EJECTION';
  if (p < pb.ivrEnd) return 'IVR';
  if (p < pb.fillEnd) return 'FILLING';
  return 'DIASTASIS';
}

const EJECTION_END_SYSTOLE = 0.22 + 0.78 * Math.sin(Math.PI * 0.84);

/**
 * C0-continuous physiological systolic wringing envelope [0..1] across the cardiac cycle.
 * Shared by both the 3D HVMB mesh mechanics and the 60 fps 2D cycle timeline.
 */
export function evaluateSystolicEnvelope(
  phase: number,
  pb: HvmbCyclePhaseBounds
): number {
  const p = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  if (p < pb.ivcEnd) {
    return clamp((p / Math.max(0.04, pb.ivcEnd)) * 0.22, 0, 1);
  }
  if (p < pb.ejectEnd) {
    const u = (p - pb.ivcEnd) / Math.max(0.1, pb.ejectEnd - pb.ivcEnd);
    return clamp(0.22 + 0.78 * Math.sin(u * Math.PI * 0.84), 0, 1);
  }
  if (p < pb.ivrEnd) {
    const u = (p - pb.ejectEnd) / Math.max(0.06, pb.ivrEnd - pb.ejectEnd);
    return clamp(EJECTION_END_SYSTOLE * (1 - u) * (1 - u), 0, 1);
  }
  return 0;
}

/**
 * His-Purkinje QRS electrical excitation pulse [0..1] spanning [0 .. 1.25 * qrsEnd].
 */
export function evaluateElectricalExcitation(
  phase: number,
  pb: HvmbCyclePhaseBounds
): number {
  const p = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  const qrsSpan = Math.max(0.04, pb.qrsEnd);
  if (p > qrsSpan * 1.35) return 0;
  const center = qrsSpan * 0.45;
  const sigma = qrsSpan * 0.28;
  const z = (p - center) / Math.max(0.01, sigma);
  return clamp(Math.exp(-0.5 * z * z), 0, 1);
}

/**
 * Active IVR elastic untwist / suction impulse [0..1] during isovolumic relaxation
 * and early rapid ventricular filling.
 */
export function evaluateUntwistRecoil(
  phase: number,
  pb: HvmbCyclePhaseBounds
): number {
  const p = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  if (p < pb.ejectEnd || p > pb.fillEnd) return 0;
  const ivrSpan = Math.max(0.05, pb.ivrEnd - pb.ejectEnd);
  if (p <= pb.ivrEnd) {
    const u = (p - pb.ejectEnd) / ivrSpan;
    return clamp(Math.sin(u * Math.PI * 0.72), 0, 1);
  }
  const fillSpan = Math.max(0.08, pb.fillEnd - pb.ivrEnd);
  const u = (p - pb.ivrEnd) / fillSpan;
  const boundaryVal = Math.sin(Math.PI * 0.72);
  return clamp(boundaryVal * Math.pow(1 - u, 1.8), 0, 1);
}

/**
 * Sequential Torrent-Guasp / Buckberg mechanical contraction crest position u in [0..1]
 * along the continuous band (RB+LB -> DS -> AS).
 */
export function evaluateContractionFrontU(
  phase: number,
  pb: HvmbCyclePhaseBounds
): { active: boolean; u: number } {
  const p = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  const active = p >= pb.qrsEnd * 0.4 && p < pb.ivrEnd;
  if (!active) return { active: false, u: 0 };

  let u = 0.25;
  if (p < pb.ivcEnd) {
    u = 0.15 + (p / Math.max(0.05, pb.ivcEnd)) * 0.30;
  } else if (p < pb.ejectEnd) {
    const frac = (p - pb.ivcEnd) / Math.max(0.1, pb.ejectEnd - pb.ivcEnd);
    u = 0.45 + frac * 0.36;
  } else {
    const frac = (p - pb.ejectEnd) / Math.max(0.06, pb.ivrEnd - pb.ejectEnd);
    u = 0.81 + frac * 0.17;
  }
  return { active: true, u: clamp(u, 0, 0.99) };
}

export interface HvmbCycleCurves {
  count: number;
  phases: Float32Array;
  electrical: Float32Array;
  systolic: Float32Array;
  untwist: Float32Array;
}

/**
 * Precomputes smooth cardiac-cycle curves outside the 60 fps canvas render loop
 * whenever phase boundaries update (zero per-frame DSP work).
 */
export function buildHvmbCycleCurves(
  pb: HvmbCyclePhaseBounds,
  points = HVMB_CYCLE_CURVE_POINTS
): HvmbCycleCurves {
  const count = Math.max(16, Math.round(points));
  const phases = new Float32Array(count);
  const electrical = new Float32Array(count);
  const systolic = new Float32Array(count);
  const untwist = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const ph = i / (count - 1);
    phases[i] = ph;
    electrical[i] = evaluateElectricalExcitation(ph, pb);
    systolic[i] = evaluateSystolicEnvelope(ph, pb);
    untwist[i] = evaluateUntwistRecoil(ph, pb);
  }
  return { count, phases, electrical, systolic, untwist };
}

export interface HvmbAccStats {
  sampleCount: number;
  latestT: number;
  localRmsG: number;
  windowRmsG: number;
  recoilBoost: number;
  excessiveMotion: boolean;
  hasAccStream: boolean;
}

/**
 * Evaluates 3-axis thoracic accelerometer gravity-removed dynamic RMS for both
 * beat-locked SCG recoil modulation and gross thoracic motion artifact gating (>0.45 G).
 * Returns neutral recoilBoost = 1.0 when empty, malformed, or motion-contaminated.
 */
export function computeHvmbAccStats(
  samples: ArrayLike<HvmbAccSample> | null | undefined,
  recentSamples = 16,
  motionWindowSamples = 320
): HvmbAccStats {
  const total = samples ? samples.length : 0;
  if (!samples || total < 4) {
    const singleT = total > 0 && samples && Number.isFinite(samples[total - 1].t) ? samples[total - 1].t : 0;
    return {
      sampleCount: total,
      latestT: singleT,
      localRmsG: 0,
      windowRmsG: 0,
      recoilBoost: 1.0,
      excessiveMotion: false,
      hasAccStream: false
    };
  }

  const latestT = Number.isFinite(samples[total - 1].t) ? samples[total - 1].t : 0;

  const computeDynamicRms = (startIdx: number, endIdx: number): { rms: number; valid: number } => {
    let mx = 0;
    let my = 0;
    let mz = 0;
    let valid = 0;
    for (let k = startIdx; k < endIdx; k++) {
      const s = samples[k];
      if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.z)) continue;
      mx += s.x;
      my += s.y;
      mz += s.z;
      valid++;
    }
    if (valid < 4) return { rms: 0, valid };
    mx /= valid;
    my /= valid;
    mz /= valid;

    let energy = 0;
    for (let k = startIdx; k < endIdx; k++) {
      const s = samples[k];
      if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.z)) continue;
      const dx = s.x - mx;
      const dy = s.y - my;
      const dz = s.z - mz;
      energy += dx * dx + dy * dy + dz * dz;
    }
    return { rms: Math.sqrt(Math.max(0, energy / valid)), valid };
  };

  const localStart = Math.max(0, total - Math.max(4, Math.round(recentSamples)));
  const winStart = Math.max(0, total - Math.max(16, Math.round(motionWindowSamples)));

  const local = computeDynamicRms(localStart, total);
  const wide = computeDynamicRms(winStart, total);

  const hasAccStream = local.valid >= 4;
  const excessiveMotion = wide.rms > HVMB_MOTION_RMS_GATE_G || local.rms > HVMB_MOTION_RMS_GATE_G * 1.35;
  const recoilBoost =
    !hasAccStream || excessiveMotion
      ? 1.0
      : clamp(0.94 + Math.min(0.24, local.rms * 3.0), 0.94, 1.18);

  return {
    sampleCount: total,
    latestT,
    localRmsG: +local.rms.toFixed(4),
    windowRmsG: +wide.rms.toFixed(4),
    recoilBoost: +recoilBoost.toFixed(3),
    excessiveMotion,
    hasAccStream
  };
}

export type HvmbSqiReason = 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT' | 'EXCESSIVE_MOTION';

export interface HvmbSqiGate {
  gated: boolean;
  reason: HvmbSqiReason;
  artifactPct: number;
}

/**
 * Unified Signal Quality Index (SQI) gate across beat-sanitizer epoch rejection,
 * >20% beat artifact rate, and gross thoracic motion (>0.45 G dynamic RMS).
 */
export function evaluateHvmbSqiGate(input: {
  epochRejected?: boolean;
  artifactRate?: number;
  excessiveMotion?: boolean;
}): HvmbSqiGate {
  const safeRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? clamp(input.artifactRate, 0, 1)
      : 0;
  const artifactPct = Math.round(safeRate * 100);

  if (input.epochRejected) {
    return { gated: true, reason: 'EPOCH_REJECTED', artifactPct };
  }
  if (safeRate > HVMB_ARTIFACT_GATE_RATE) {
    return { gated: true, reason: 'HIGH_ARTIFACT', artifactPct };
  }
  if (input.excessiveMotion) {
    return { gated: true, reason: 'EXCESSIVE_MOTION', artifactPct };
  }
  return { gated: false, reason: 'NONE', artifactPct };
}

export interface HvmbWarmupStatus {
  hasActiveSignal: boolean;
  isWarmedUp: boolean;
  warmupPct: number;
  beatsCollected: number;
  beatsRequired: number;
  beatsRemaining: number;
}

/**
 * Explicit warmup & readiness evaluator. Prevents displaying misleading zeros
 * (0.0 deg twist, 0.00 loop ratio, 0% scalar index) while calibrating or idle.
 */
export function evaluateHvmbWarmup(input: {
  hasFreshSignal: boolean;
  bpm: number;
  cleanBeatCount: number;
  mobiusState: HvmbMobiusState;
  minBeats?: number;
}): HvmbWarmupStatus {
  const beatsRequired = Math.max(1, Math.round(input.minBeats ?? HVMB_WARMUP_BEATS));
  const validBpm = Number.isFinite(input.bpm) && input.bpm > 30 && input.bpm < 220;
  const hasActiveSignal = Boolean(input.hasFreshSignal && validBpm);

  if (!hasActiveSignal) {
    return {
      hasActiveSignal: false,
      isWarmedUp: false,
      warmupPct: 0,
      beatsCollected: 0,
      beatsRequired,
      beatsRemaining: beatsRequired
    };
  }

  const beatsCollected = Math.max(0, Math.floor(Number.isFinite(input.cleanBeatCount) ? input.cleanBeatCount : 0));
  const capped = Math.min(beatsRequired, beatsCollected);
  const isWarmedUp = input.mobiusState !== 'CALIBRATING' && beatsCollected >= beatsRequired;
  const warmupPct = isWarmedUp ? 100 : Math.min(99, Math.round((capped / beatsRequired) * 100));

  return {
    hasActiveSignal: true,
    isWarmedUp,
    warmupPct,
    beatsCollected,
    beatsRequired,
    beatsRemaining: isWarmedUp ? 0 : Math.max(1, beatsRequired - capped)
  };
}

export type HvmbProvenanceTag = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type HvmbProvenanceMode =
  | 'POLAR_ECG_SCG'
  | 'POLAR_ECG_ONLY'
  | 'POLAR_HRM_ONLY'
  | 'SIMULATOR'
  | 'MODEL_STREAM'
  | 'STANDBY';

export interface HvmbProvenanceReport {
  mode: HvmbProvenanceMode;
  ecgProvenance: 'MEASURED' | 'MODEL';
  pepProvenance: 'MEASURED' | 'MODEL';
  twistProvenance: 'MODEL';
  loopBalanceProvenance: 'MODEL';
  scalarProvenance: 'EXPLORATORY';
  isRealHardware: boolean;
  hasMeasuredEcg: boolean;
  hasMeasuredScg: boolean;
}

/**
 * Honest provenance resolver for all HVMB telemetry cards and status badges.
 * - NEVER labels simulated or disconnected signals as Polar H10 MEASURED.
 * - Apical twist and basal/apical loop ratio are ALWAYS MODEL (true direct twist
 *   requires cardiac MRI or speckle-tracking echocardiography).
 * - Scalar Cancellation Index is ALWAYS EXPLORATORY.
 */
export function resolveHvmbProvenance(input: {
  isConnected?: boolean;
  isSimulating?: boolean;
  hasFreshSignal: boolean;
  qtcFridericia: number;
  qrsDuration: number;
  mechanicalSource?: 'SCG_LIVE' | 'ECG_MODEL' | 'RR_ONLY';
  isAccActive?: boolean;
}): HvmbProvenanceReport {
  const isConnected = input.isConnected === true;
  const isSimulating = input.isSimulating === true;
  const isRealHardware = isConnected && !isSimulating;

  const hasValidEcg =
    Number.isFinite(input.qtcFridericia) &&
    input.qtcFridericia > 0 &&
    Number.isFinite(input.qrsDuration) &&
    input.qrsDuration > 0;

  const hasMeasuredEcg = isRealHardware && input.hasFreshSignal && hasValidEcg;
  const hasMeasuredScg =
    isRealHardware &&
    input.hasFreshSignal &&
    input.mechanicalSource === 'SCG_LIVE' &&
    input.isAccActive !== false;

  let mode: HvmbProvenanceMode = 'STANDBY';
  if (isSimulating) {
    mode = input.hasFreshSignal ? 'SIMULATOR' : 'STANDBY';
  } else if (isConnected) {
    if (!input.hasFreshSignal) {
      mode = 'STANDBY';
    } else if (hasMeasuredEcg && hasMeasuredScg) {
      mode = 'POLAR_ECG_SCG';
    } else if (hasMeasuredEcg) {
      mode = 'POLAR_ECG_ONLY';
    } else {
      mode = 'POLAR_HRM_ONLY';
    }
  } else if (input.hasFreshSignal) {
    mode = 'MODEL_STREAM';
  }

  return {
    mode,
    ecgProvenance: hasMeasuredEcg ? 'MEASURED' : 'MODEL',
    pepProvenance: hasMeasuredScg ? 'MEASURED' : 'MODEL',
    twistProvenance: 'MODEL',
    loopBalanceProvenance: 'MODEL',
    scalarProvenance: 'EXPLORATORY',
    isRealHardware,
    hasMeasuredEcg,
    hasMeasuredScg
  };
}

export interface HvmbCoherentLockState {
  locked: boolean;
  pending: number;
}

export const INITIAL_HVMB_COHERENT_STATE: HvmbCoherentLockState = {
  locked: false,
  pending: 0
};

/**
 * 2-tick hysteresis state machine for coherent spiral lock (PHASE_CONJUGATE).
 * Prevents status chatter and immediately releases on warmup, staleness, or SQI gating.
 */
export function stepHvmbCoherentHysteresis(
  prev: HvmbCoherentLockState,
  input: {
    hasFreshData: boolean;
    isWarmedUp: boolean;
    sqiGated: boolean;
    mobiusState: HvmbMobiusState;
    scalarCancellationIndex: number;
  }
): HvmbCoherentLockState {
  if (!input.hasFreshData || !input.isWarmedUp || input.sqiGated) {
    return { locked: false, pending: 0 };
  }

  const idx = Number.isFinite(input.scalarCancellationIndex) ? input.scalarCancellationIndex : 0;
  const enterCond = input.mobiusState === 'PHASE_CONJUGATE' && idx >= 72;
  const stayCond = idx >= 64 && input.mobiusState !== 'TURBULENT_VORTEX' && input.mobiusState !== 'CALIBRATING';
  const wantLocked = prev.locked ? stayCond : enterCond;

  if (wantLocked === prev.locked) {
    return { locked: prev.locked, pending: 0 };
  }

  const nextPending = prev.pending + 1;
  if (nextPending >= HVMB_COHERENT_CONFIRM_TICKS) {
    return { locked: wantLocked, pending: 0 };
  }
  return { locked: prev.locked, pending: nextPending };
}

/**
 * Strict persistence gate: localStorage personal baselines and streaks may ONLY
 * persist during connected real-hardware sessions with clean, fresh, warmed-up data.
 */
export function canPersistHvmbData(input: {
  isConnected: boolean;
  isSimulating: boolean;
  hasFreshData: boolean;
  isWarmedUp: boolean;
  sqiGated: boolean;
}): boolean {
  return (
    input.isConnected === true &&
    input.isSimulating === false &&
    input.hasFreshData === true &&
    input.isWarmedUp === true &&
    input.sqiGated === false
  );
}

export interface HvmbPersonalRecords {
  longestCoherentStreakSec: number;
  totalCoherentSec: number;
  restingQtcFMs: number;
  restingPepMs: number;
}

export const EMPTY_HVMB_RECORDS: HvmbPersonalRecords = {
  longestCoherentStreakSec: 0,
  totalCoherentSec: 0,
  restingQtcFMs: 0,
  restingPepMs: 0
};

export function sanitizeHvmbRecords(raw: unknown): HvmbPersonalRecords {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<HvmbPersonalRecords>;
  return {
    longestCoherentStreakSec:
      typeof r.longestCoherentStreakSec === 'number' &&
      Number.isFinite(r.longestCoherentStreakSec) &&
      r.longestCoherentStreakSec >= 0
        ? Math.floor(r.longestCoherentStreakSec)
        : 0,
    totalCoherentSec:
      typeof r.totalCoherentSec === 'number' &&
      Number.isFinite(r.totalCoherentSec) &&
      r.totalCoherentSec >= 0
        ? Math.floor(r.totalCoherentSec)
        : 0,
    restingQtcFMs:
      typeof r.restingQtcFMs === 'number' &&
      Number.isFinite(r.restingQtcFMs) &&
      r.restingQtcFMs >= 250 &&
      r.restingQtcFMs <= 650
        ? Math.round(r.restingQtcFMs)
        : 0,
    restingPepMs:
      typeof r.restingPepMs === 'number' &&
      Number.isFinite(r.restingPepMs) &&
      r.restingPepMs >= 35 &&
      r.restingPepMs <= 185
        ? Math.round(r.restingPepMs)
        : 0
  };
}

export function mergeHvmbRecords(
  prev: HvmbPersonalRecords,
  update: {
    currentStreakSec?: number;
    coherentTickIncrement?: number;
    measuredQtcFMs?: number;
    measuredPepMs?: number;
    allowPersist: boolean;
  }
): {
  records: HvmbPersonalRecords;
  changed: boolean;
  newBestStreak: boolean;
} {
  if (!update.allowPersist) {
    return { records: prev, changed: false, newBestStreak: false };
  }

  let changed = false;
  let newBestStreak = false;
  const next: HvmbPersonalRecords = { ...prev };

  if (
    typeof update.currentStreakSec === 'number' &&
    Number.isFinite(update.currentStreakSec) &&
    Math.floor(update.currentStreakSec) > next.longestCoherentStreakSec
  ) {
    next.longestCoherentStreakSec = Math.floor(update.currentStreakSec);
    newBestStreak = true;
    changed = true;
  }

  if (
    typeof update.coherentTickIncrement === 'number' &&
    Number.isFinite(update.coherentTickIncrement) &&
    update.coherentTickIncrement > 0
  ) {
    next.totalCoherentSec += Math.floor(update.coherentTickIncrement);
    changed = true;
  }

  if (
    typeof update.measuredQtcFMs === 'number' &&
    Number.isFinite(update.measuredQtcFMs) &&
    update.measuredQtcFMs >= 250 &&
    update.measuredQtcFMs <= 650
  ) {
    const rounded = Math.round(update.measuredQtcFMs);
    const smoothed = next.restingQtcFMs > 0 ? Math.round(next.restingQtcFMs * 0.9 + rounded * 0.1) : rounded;
    if (smoothed !== next.restingQtcFMs) {
      next.restingQtcFMs = smoothed;
      changed = true;
    }
  }

  if (
    typeof update.measuredPepMs === 'number' &&
    Number.isFinite(update.measuredPepMs) &&
    update.measuredPepMs >= 35 &&
    update.measuredPepMs <= 185
  ) {
    const rounded = Math.round(update.measuredPepMs);
    const smoothed = next.restingPepMs > 0 ? Math.round(next.restingPepMs * 0.9 + rounded * 0.1) : rounded;
    if (smoothed !== next.restingPepMs) {
      next.restingPepMs = smoothed;
      changed = true;
    }
  }

  return { records: next, changed, newBestStreak };
}
