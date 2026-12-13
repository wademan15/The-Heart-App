/**
 * Pure DSP, Provenance, Gating, Spectrum & Persistence Helpers for the
 * ECG Envelope Carrier Wave Module (`carrier`).
 *
 * Strictly pure TypeScript (no DOM/WebAudio/React dependencies) so every
 * uneven-grid sinusoid fit, Lomb-Scargle AM spectrum, provenance rule,
 * SQI gate, warmup progression, and hardware-only persistence guard is
 * deterministically unit-testable under Node.
 */

import { monotoneTangents, smoothGaussian1D } from './superfluidSpectrum.ts';

export const CARRIER_MIN_ENVELOPE_BEATS = 6;
export const CARRIER_MIN_EDR_BEATS = 24;
export const CARRIER_MIN_EDR_SPAN_SEC = 15;
export const CARRIER_ARTIFACT_GATE_THRESHOLD = 0.2;
export const CARRIER_SIGNAL_STALE_MS = 8000;
export const CARRIER_WINDOW_SEC = 45;
export const CARRIER_LOCK_JITTER_ENTER = 6.0;
export const CARRIER_LOCK_JITTER_EXIT = 7.5;
export const CARRIER_SPECTRUM_MIN_HZ = 0.05;
export const CARRIER_SPECTRUM_MAX_HZ = 0.45;
export const CARRIER_SPECTRUM_STEP_HZ = 0.005;

export const CARRIER_RECORDS_STORAGE_KEY = 'heart.carrier.records.v1';
export const CARRIER_BASELINE_STORAGE_KEY = 'heart.carrier.baseline.v1';
export const CARRIER_UI_PREFS_STORAGE_KEY = 'heart.carrier.uiprefs.v1';
const LEGACY_PREFS_STORAGE_KEY = 'heart.carrier.prefs.v1';

export type CarrierSourceMode =
  | 'LIVE_PMD_ECG'
  | 'DEMO_SIMULATOR'
  | 'RR_ONLY_UNSUPPORTED'
  | 'DISCONNECTED'
  | 'UNVERIFIED_ECG_STREAM';

export type CarrierOperationalState =
  | 'DISCONNECTED'
  | 'NO_ECG'
  | 'WARMUP_ENVELOPE'
  | 'WARMUP_EDR'
  | 'STALE'
  | 'SQI_GATED'
  | 'LOCKED'
  | 'JITTER'
  | 'FRACTURED';

export type CarrierDataProvenance = 'MEASURED' | 'MODEL';

export interface CarrierProvenanceInput {
  pmdEcgActive?: boolean;
  hasEnvelopeData: boolean;
  isConnected?: boolean;
  isSimulating?: boolean;
  isAccActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  lastBeatWallMs: number;
  nowWallMs: number;
  staleMs?: number;
}

export interface CarrierProvenance {
  sourceMode: CarrierSourceMode;
  canMeasureEcg: boolean;
  isSqiGated: boolean;
  isStale: boolean;
  artifactPct: number;
  /** Strictly true ONLY for verified live, connected, non-simulated, clean, fresh Polar H10 PMD sessions. */
  canPersistRecords: boolean;
  /** Strictly 'MEASURED' ONLY on verified live Polar H10 PMD hardware; 'MODEL' in Demo/unverified/standby. */
  ecgProvenance: CarrierDataProvenance;
  accProvenance: CarrierDataProvenance;
}

export interface CarrierMetricsLike {
  status: 'BUFFERING' | 'ACTIVE' | 'ECTOPIC_IGNORED';
  amplitude_mv: number;
  jitter_percent: number;
  integrity_score: number;
  state: 'LOCKED' | 'JITTER' | 'FRACTURED' | 'BUFFERING';
  envelopeBuffer: number[];
  envelopeTimes?: number[];
  qtc?: number;
  qrsDuration?: number;
  cv_percent?: number;
  edrBpm?: number;
  edrPower?: number;
  modulationIndex?: number;
  rsaCoupling?: number;
  rsaPhaseLagDeg?: number;
  ectopicCount?: number;
  settledAmp_mv?: number;
  settledBeats?: number;
}

export interface CarrierSinusoidFit {
  originMs: number;
  freqHz: number;
  offset: number;
  cosCoeff: number;
  sinCoeff: number;
  amp: number;
  phaseRad: number;
  rSquared: number;
  evalAt: (tMs: number) => number;
}

export interface CarrierEnvelopeVisualModel {
  count: number;
  hasRealTimes: boolean;
  timesMs: Float64Array;
  timesSecRel: Float64Array; // seconds relative to latest beat (<= 0)
  rawAmps: Float64Array;
  smoothAmps: Float64Array;
  tangents: Float32Array;
  meanMv: number;
  minMv: number;
  maxMv: number;
  spanSec: number;
  latestTimeMs: number;
  edrFit: CarrierSinusoidFit | null;
}

export interface CarrierAmSpectrum {
  freqs: Float32Array;
  power: Float32Array;
  peakHz: number;
  peakBpm: number;
  peakPower: number;
  sigThreshold: number;
  isSignificant: boolean;
  ready: boolean;
}

export interface CarrierEvaluationInput {
  metrics: CarrierMetricsLike | null | undefined;
  provenance: CarrierProvenance;
  model: CarrierEnvelopeVisualModel;
  baselineMv: number | null;
  chestRespBpm?: number;
  prevLocked: boolean;
}

export interface CarrierEvaluation {
  opState: CarrierOperationalState;
  envelopeReady: boolean;
  edrReady: boolean;
  isWarmingEnvelope: boolean;
  isWarmingEdr: boolean;
  warmupEnvelopeProgress: number; // 0..1
  warmupEdrProgress: number; // 0..1
  cleanBeatCount: number;
  spanSec: number;
  isLocked: boolean;
  streakEligible: boolean;
  integrity: number;
  amplitudeMv: number;
  settledAmpMv: number;
  settledBeats: number;
  jitterPct: number;
  cvPct: number;
  edrBpm: number;
  edrPower: number;
  modIndex: number;
  rsaCoupling: number;
  rsaPhaseLagDeg: number;
  ectopicCount: number;
  qtcMs: number;
  qrsMs: number;
  deltaMv: number | null;
  chestRespValidBpm: number | null;
  edrVsAccDeltaBpm: number | null;
}

export interface CarrierPersonalRecords {
  bestLockedStreakSec: number;
  totalLockedSec: number;
  bestRsaCouplingPct: number;
  lowestJitterPct: number | null;
  updatedAt: number;
}

export interface CarrierUiPrefs {
  showCorridor: boolean;
  showEdr: boolean;
}

export const EMPTY_CARRIER_RECORDS: CarrierPersonalRecords = {
  bestLockedStreakSec: 0,
  totalLockedSec: 0,
  bestRsaCouplingPct: 0,
  lowestJitterPct: null,
  updatedAt: 0
};

export const DEFAULT_CARRIER_UI_PREFS: CarrierUiPrefs = {
  showCorridor: true,
  showEdr: true
};

export function safeNum(n: number | undefined | null, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) && !Number.isNaN(n) ? n : fallback;
}

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Solves a 3x3 linear system A * x = b via Gaussian elimination with partial pivoting.
 * Returns null if the system is near-singular.
 */
function solve3x3(a: number[][], b: number[]): [number, number, number] | null {
  const m = [
    [a[0][0], a[0][1], a[0][2], b[0]],
    [a[1][0], a[1][1], a[1][2], b[1]],
    [a[2][0], a[2][1], a[2][2], b[2]]
  ];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(m[col][col]);
    for (let r = col + 1; r < 3; r++) {
      const cand = Math.abs(m[r][col]);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = r;
      }
    }
    if (!(pivotAbs > 1e-10)) return null;
    if (pivotRow !== col) {
      const tmp = m[col];
      m[col] = m[pivotRow];
      m[pivotRow] = tmp;
    }
    const piv = m[col][col];
    for (let r = col + 1; r < 3; r++) {
      const factor = m[r][col] / piv;
      for (let c = col; c < 4; c++) {
        m[r][c] -= factor * m[col][c];
      }
    }
  }

  const x2 = m[2][3] / m[2][2];
  const x1 = (m[1][3] - m[1][2] * x2) / m[1][1];
  const x0 = (m[0][3] - m[0][1] * x1 - m[0][2] * x2) / m[0][0];
  if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(x2)) return null;
  return [x0, x1, x2];
}

/**
 * Exact uneven-grid 3-parameter ordinary least-squares sinusoid fit:
 *   y(t) = offset + cosCoeff * cos(2*pi*f*(t - t0)) + sinCoeff * sin(2*pi*f*(t - t0))
 *
 * Centering timestamps around `originMs` preserves full floating-point precision
 * even when timestamps are epoch ms (~1.7e12), and solving the full 3x3 normal
 * equations eliminates the amplitude/phase distortion that naive 2/N projections
 * suffer on non-integer respiratory cycles and uneven HRV beat grids.
 */
export function fitCarrierSinusoid(
  timesMs: ArrayLike<number>,
  values: ArrayLike<number>,
  freqHz: number
): CarrierSinusoidFit | null {
  const n = Math.min(timesMs.length, values.length);
  if (n < 4 || !(freqHz > 0.02 && freqHz < 1.0)) return null;

  const originMs = timesMs[Math.floor(n / 2)];
  const w = 2 * Math.PI * freqHz;

  let sumC = 0;
  let sumS = 0;
  let sumCC = 0;
  let sumCS = 0;
  let sumSS = 0;
  let sumY = 0;
  let sumYC = 0;
  let sumYS = 0;

  for (let i = 0; i < n; i++) {
    const dtSec = (timesMs[i] - originMs) / 1000;
    const ph = w * dtSec;
    const c = Math.cos(ph);
    const s = Math.sin(ph);
    const y = values[i];
    sumC += c;
    sumS += s;
    sumCC += c * c;
    sumCS += c * s;
    sumSS += s * s;
    sumY += y;
    sumYC += y * c;
    sumYS += y * s;
  }

  const sol = solve3x3(
    [
      [n, sumC, sumS],
      [sumC, sumCC, sumCS],
      [sumS, sumCS, sumSS]
    ],
    [sumY, sumYC, sumYS]
  );

  const mu = sumY / n;
  const offset = sol ? sol[0] : mu;
  const cosCoeff = sol ? sol[1] : 0;
  const sinCoeff = sol ? sol[2] : 0;
  const amp = Math.hypot(cosCoeff, sinCoeff);
  const phaseRad = Math.atan2(sinCoeff, cosCoeff);

  let sst = 0;
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const dtSec = (timesMs[i] - originMs) / 1000;
    const ph = w * dtSec;
    const pred = offset + cosCoeff * Math.cos(ph) + sinCoeff * Math.sin(ph);
    const dy = values[i] - mu;
    const err = values[i] - pred;
    sst += dy * dy;
    sse += err * err;
  }
  const rSquared = sst > 1e-12 ? clamp(1 - sse / sst, 0, 1) : 0;

  return {
    originMs,
    freqHz,
    offset,
    cosCoeff,
    sinCoeff,
    amp,
    phaseRad,
    rSquared,
    evalAt: (tMs: number) => {
      const ph = w * ((tMs - originMs) / 1000);
      return offset + cosCoeff * Math.cos(ph) + sinCoeff * Math.sin(ph);
    }
  };
}

/**
 * Aligns raw R-peak amplitude and beat timestamp buffers cleanly, removes invalid
 * samples without desynchronizing index pairs, enforces a monotonic trailing time
 * axis, computes a display-only zero-phase Gaussian smoothed curve + monotone cubic
 * tangents, and caches the exact OLS EDR sinusoid fit outside the 60 fps loop.
 */
export function prepareCarrierEnvelopeModel(
  rawAmps: ArrayLike<number> | null | undefined,
  rawTimes: ArrayLike<number> | null | undefined,
  edrBpm: number = 0
): CarrierEnvelopeVisualModel {
  const empty: CarrierEnvelopeVisualModel = {
    count: 0,
    hasRealTimes: false,
    timesMs: new Float64Array(0),
    timesSecRel: new Float64Array(0),
    rawAmps: new Float64Array(0),
    smoothAmps: new Float64Array(0),
    tangents: new Float32Array(0),
    meanMv: 0,
    minMv: 0,
    maxMv: 0,
    spanSec: 0,
    latestTimeMs: 0,
    edrFit: null
  };

  if (!rawAmps || rawAmps.length === 0) return empty;

  const hasTimes = Boolean(rawTimes && rawTimes.length > 0);
  const ampLen = rawAmps.length;
  const timeLen = rawTimes ? rawTimes.length : 0;
  const alignedLen = hasTimes ? Math.min(ampLen, timeLen) : ampLen;
  const ampOffset = ampLen - alignedLen;
  const timeOffset = hasTimes ? timeLen - alignedLen : 0;

  const cleanT: number[] = [];
  const cleanA: number[] = [];

  for (let i = 0; i < alignedLen; i++) {
    const a = rawAmps[ampOffset + i];
    if (!Number.isFinite(a) || a <= 0) continue;
    const t = hasTimes ? rawTimes![timeOffset + i] : i * 1000;
    if (!Number.isFinite(t)) continue;

    // If a clock reset jumped backward, restart from the fresh monotonic segment
    if (cleanT.length > 0 && t < cleanT[cleanT.length - 1] - 2000) {
      cleanT.length = 0;
      cleanA.length = 0;
    } else if (cleanT.length > 0 && t <= cleanT[cleanT.length - 1]) {
      // Skip duplicate or slightly non-monotonic timestamp
      continue;
    }

    cleanT.push(t);
    cleanA.push(a);
  }

  const n = cleanA.length;
  if (n === 0) return empty;

  const timesMs = new Float64Array(n);
  const timesSecRel = new Float64Array(n);
  const rawArr = new Float64Array(n);
  const latestTimeMs = cleanT[n - 1];

  let sum = 0;
  let minMv = Infinity;
  let maxMv = -Infinity;
  for (let i = 0; i < n; i++) {
    timesMs[i] = cleanT[i];
    timesSecRel[i] = (cleanT[i] - latestTimeMs) / 1000;
    rawArr[i] = cleanA[i];
    sum += cleanA[i];
    if (cleanA[i] < minMv) minMv = cleanA[i];
    if (cleanA[i] > maxMv) maxMv = cleanA[i];
  }

  const meanMv = sum / n;
  const spanSec = n >= 2 ? Math.max(0, (latestTimeMs - cleanT[0]) / 1000) : 0;
  const smoothAmps = n >= 3 ? smoothGaussian1D(rawArr, 0.95) : new Float64Array(rawArr);
  const tangents = monotoneTangents(timesSecRel, smoothAmps, n);

  const edrFit =
    hasTimes && n >= 8 && edrBpm > 2.5 && edrBpm < 45
      ? fitCarrierSinusoid(timesMs, rawArr, edrBpm / 60)
      : null;

  return {
    count: n,
    hasRealTimes: hasTimes,
    timesMs,
    timesSecRel,
    rawAmps: rawArr,
    smoothAmps,
    tangents,
    meanMv,
    minMv,
    maxMv,
    spanSec,
    latestTimeMs,
    edrFit
  };
}

/**
 * Evaluates the smoothed carrier envelope at a given age (seconds before the
 * latest measured beat) using Fritsch-Carlson monotone cubic Hermite interpolation.
 * Strictly zero overshoot between beats; returns null outside the measured span.
 */
export function sampleEnvelopeAtAge(
  model: CarrierEnvelopeVisualModel,
  ageSecBeforeLatestBeat: number
): number | null {
  const n = model.count;
  if (n < 2) return null;

  const relSec = -ageSecBeforeLatestBeat;
  const tMin = model.timesSecRel[0];
  const tMax = model.timesSecRel[n - 1];
  if (relSec < tMin - 1e-4 || relSec > tMax + 1e-4) return null;

  const clampedRel = Math.max(tMin, Math.min(tMax, relSec));
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (model.timesSecRel[mid] <= clampedRel) lo = mid;
    else hi = mid;
  }

  const x0 = model.timesSecRel[lo];
  const x1 = model.timesSecRel[hi];
  const h = x1 - x0;
  if (!(h > 1e-9)) return model.smoothAmps[lo];

  const t = (clampedRel - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const y0 = model.smoothAmps[lo];
  const y1 = model.smoothAmps[hi];
  const m0 = model.tangents[lo];
  const m1 = model.tangents[hi];

  return (
    (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * h * m0 +
    (-2 * t3 + 3 * t2) * y1 +
    (t3 - t2) * h * m1
  );
}

/**
 * Computes the uneven-grid tau-shifted Lomb-Scargle AM spectrum (explained variance
 * fraction R^2(f) in [0, 1]) of the R-peak amplitude envelope over 0.05-0.45 Hz
 * (3-27 breaths/min). Feeds directly into SpectrumFluid for 60 fps Lab inspection.
 */
export function computeCarrierAmSpectrum(
  timesMs: ArrayLike<number>,
  ampsMv: ArrayLike<number>
): CarrierAmSpectrum {
  const binCount =
    Math.round((CARRIER_SPECTRUM_MAX_HZ - CARRIER_SPECTRUM_MIN_HZ) / CARRIER_SPECTRUM_STEP_HZ) + 1;
  const freqs = new Float32Array(binCount);
  const power = new Float32Array(binCount);
  for (let k = 0; k < binCount; k++) {
    freqs[k] = CARRIER_SPECTRUM_MIN_HZ + k * CARRIER_SPECTRUM_STEP_HZ;
  }

  const n = Math.min(timesMs.length, ampsMv.length);
  if (n < 12) {
    return {
      freqs,
      power,
      peakHz: 0,
      peakBpm: 0,
      peakPower: 0,
      sigThreshold: 0.35,
      isSignificant: false,
      ready: false
    };
  }

  const originMs = timesMs[0];
  const spanSec = (timesMs[n - 1] - originMs) / 1000;
  if (!(spanSec >= 8)) {
    return {
      freqs,
      power,
      peakHz: 0,
      peakBpm: 0,
      peakPower: 0,
      sigThreshold: 0.35,
      isSignificant: false,
      ready: false
    };
  }

  // Linear detrend vs relative time (removes slow strap/posture drift)
  const dt = new Float64Array(n);
  let meanT = 0;
  let meanA = 0;
  for (let i = 0; i < n; i++) {
    dt[i] = (timesMs[i] - originMs) / 1000;
    meanT += dt[i];
    meanA += ampsMv[i];
  }
  meanT /= n;
  meanA /= n;

  let cov = 0;
  let varT = 0;
  for (let i = 0; i < n; i++) {
    const xt = dt[i] - meanT;
    cov += xt * (ampsMv[i] - meanA);
    varT += xt * xt;
  }
  const slope = varT > 1e-12 ? cov / varT : 0;

  const env = new Float64Array(n);
  let sst = 0;
  for (let i = 0; i < n; i++) {
    const v = ampsMv[i] - meanA - slope * (dt[i] - meanT);
    env[i] = v;
    sst += v * v;
  }

  const sigThreshold = clamp(Math.max(0.22, 7.0 / Math.max(1, n - 1)), 0.22, 0.9);
  if (!(sst > 1e-12)) {
    return {
      freqs,
      power,
      peakHz: 0,
      peakBpm: 0,
      peakPower: 0,
      sigThreshold,
      isSignificant: false,
      ready: true
    };
  }

  let peakHz = 0;
  let peakPower = 0;

  for (let k = 0; k < binCount; k++) {
    const f = freqs[k];
    const w = 2 * Math.PI * f;
    let s2 = 0;
    let c2 = 0;
    for (let i = 0; i < n; i++) {
      const ang2 = 2 * w * dt[i];
      s2 += Math.sin(ang2);
      c2 += Math.cos(ang2);
    }
    const tau = Math.atan2(s2, c2) / (2 * w);

    let yc = 0;
    let ys = 0;
    let cc = 0;
    let ss = 0;
    for (let i = 0; i < n; i++) {
      const ph = w * (dt[i] - tau);
      const cp = Math.cos(ph);
      const sp = Math.sin(ph);
      yc += env[i] * cp;
      ys += env[i] * sp;
      cc += cp * cp;
      ss += sp * sp;
    }

    const ssr = (cc > 1e-12 ? (yc * yc) / cc : 0) + (ss > 1e-12 ? (ys * ys) / ss : 0);
    const r2 = clamp(ssr / sst, 0, 1);
    power[k] = r2;
    if (r2 > peakPower) {
      peakPower = r2;
      peakHz = f;
    }
  }

  const isSignificant =
    n >= CARRIER_MIN_EDR_BEATS && spanSec >= CARRIER_MIN_EDR_SPAN_SEC && peakPower >= sigThreshold;

  return {
    freqs,
    power,
    peakHz,
    peakBpm: peakHz * 60,
    peakPower,
    sigThreshold,
    isSignificant,
    ready: true
  };
}

/**
 * Resolves strict PMD ECG provenance, SQI gate, staleness, and hardware-only
 * persistence eligibility. Guarantees simulated, disconnected, RR-only, unverified,
 * stale, or SQI-gated states NEVER impersonate live Polar H10 PMD hardware or
 * persist personal records / baselines to localStorage.
 */
export function resolveCarrierProvenance(input: CarrierProvenanceInput): CarrierProvenance {
  const artifactRate = clamp(safeNum(input.artifactRate, 0), 0, 1);
  const artifactPct = Math.round(artifactRate * 100);
  const isSqiGated = Boolean(input.epochRejected || artifactRate > CARRIER_ARTIFACT_GATE_THRESHOLD);
  const staleMs = Math.max(1000, safeNum(input.staleMs, CARRIER_SIGNAL_STALE_MS));
  const isStale = input.lastBeatWallMs > 0 && input.nowWallMs - input.lastBeatWallMs > staleMs;

  if (input.isSimulating === true) {
    return {
      sourceMode: 'DEMO_SIMULATOR',
      canMeasureEcg: input.pmdEcgActive !== false,
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: 'MODEL'
    };
  }

  if (input.isConnected === false) {
    return {
      sourceMode: 'DISCONNECTED',
      canMeasureEcg: false,
      isSqiGated: false,
      isStale: false,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: 'MODEL'
    };
  }

  if (input.pmdEcgActive === false) {
    if (input.isConnected === true) {
      return {
        sourceMode: 'RR_ONLY_UNSUPPORTED',
        canMeasureEcg: false,
        isSqiGated,
        isStale,
        artifactPct,
        canPersistRecords: false,
        ecgProvenance: 'MODEL',
        accProvenance: input.isAccActive === true ? 'MEASURED' : 'MODEL'
      };
    }
    return {
      sourceMode: input.hasEnvelopeData ? 'RR_ONLY_UNSUPPORTED' : 'DISCONNECTED',
      canMeasureEcg: false,
      isSqiGated: false,
      isStale: false,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: 'MODEL'
    };
  }

  if (input.pmdEcgActive === true && input.isConnected === true) {
    return {
      sourceMode: 'LIVE_PMD_ECG',
      canMeasureEcg: true,
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: !isSqiGated && !isStale,
      ecgProvenance: 'MEASURED',
      accProvenance: input.isAccActive === true ? 'MEASURED' : 'MODEL'
    };
  }

  if (input.pmdEcgActive === true || input.hasEnvelopeData) {
    // Active ECG stream without confirmed isConnected/isSimulating props from parent:
    // keep module fully functional, but never label as confirmed live MEASURED or persist PRs.
    return {
      sourceMode: 'UNVERIFIED_ECG_STREAM',
      canMeasureEcg: true,
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: 'MODEL'
    };
  }

  return {
    sourceMode: 'DISCONNECTED',
    canMeasureEcg: false,
    isSqiGated: false,
    isStale: false,
    artifactPct,
    canPersistRecords: false,
    ecgProvenance: 'MODEL',
    accProvenance: 'MODEL'
  };
}

/**
 * Evaluates full Carrier Wave operational state with explicit two-stage warmup
 * (6 beats for R-peak envelope, 24 beats & 15 s for EDR/RSA coherence),
 * SQI gating, staleness gating, and clean hysteresis around 6.0% / 7.5% jitter.
 */
export function evaluateCarrierState(input: CarrierEvaluationInput): CarrierEvaluation {
  const { metrics, provenance, model, baselineMv, chestRespBpm, prevLocked } = input;

  const cleanBeatCount = model.count;
  const spanSec = model.spanSec;
  const integrity = clamp(safeNum(metrics?.integrity_score, 0), 0, 100);
  const amplitudeMv = Math.max(0, safeNum(metrics?.amplitude_mv, 0));
  const settledAmpMv = Math.max(0, safeNum(metrics?.settledAmp_mv, amplitudeMv));
  const settledBeats = Math.max(0, Math.floor(safeNum(metrics?.settledBeats, cleanBeatCount)));
  const jitterPct = clamp(safeNum(metrics?.jitter_percent, 0), 0, 100);
  const cvPct = clamp(safeNum(metrics?.cv_percent, 0), 0, 100);
  const edrBpm = Math.max(0, safeNum(metrics?.edrBpm, 0));
  const edrPower = clamp(safeNum(metrics?.edrPower, 0), 0, 1);
  const modIndex = clamp(safeNum(metrics?.modulationIndex, 0), 0, 1);
  const rsaCoupling = clamp(safeNum(metrics?.rsaCoupling, 0), 0, 1);
  const rsaPhaseLagDeg = safeNum(metrics?.rsaPhaseLagDeg, 0);
  const ectopicCount = Math.max(0, Math.floor(safeNum(metrics?.ectopicCount, 0)));
  const qtcMs = Math.max(0, safeNum(metrics?.qtc, 0));
  const qrsMs = Math.max(0, safeNum(metrics?.qrsDuration, 0));

  const chestRespValidBpm =
    typeof chestRespBpm === 'number' &&
    Number.isFinite(chestRespBpm) &&
    chestRespBpm >= 3 &&
    chestRespBpm <= 35
      ? chestRespBpm
      : null;

  const baseCommon = {
    cleanBeatCount,
    spanSec,
    integrity,
    amplitudeMv,
    settledAmpMv,
    settledBeats,
    jitterPct,
    cvPct,
    edrBpm,
    edrPower,
    modIndex,
    rsaCoupling,
    rsaPhaseLagDeg,
    ectopicCount,
    qtcMs,
    qrsMs,
    chestRespValidBpm
  };

  if (provenance.sourceMode === 'DISCONNECTED') {
    return {
      ...baseCommon,
      opState: 'DISCONNECTED',
      envelopeReady: false,
      edrReady: false,
      isWarmingEnvelope: false,
      isWarmingEdr: false,
      warmupEnvelopeProgress: 0,
      warmupEdrProgress: 0,
      isLocked: false,
      streakEligible: false,
      deltaMv: null,
      edrVsAccDeltaBpm: null
    };
  }

  if (!provenance.canMeasureEcg) {
    return {
      ...baseCommon,
      opState: 'NO_ECG',
      envelopeReady: false,
      edrReady: false,
      isWarmingEnvelope: false,
      isWarmingEdr: false,
      warmupEnvelopeProgress: 0,
      warmupEdrProgress: 0,
      isLocked: false,
      streakEligible: false,
      deltaMv: null,
      edrVsAccDeltaBpm: null
    };
  }

  const isMetricsBuffering =
    !metrics || metrics.status === 'BUFFERING' || metrics.state === 'BUFFERING';
  const envelopeReady = !isMetricsBuffering && cleanBeatCount >= CARRIER_MIN_ENVELOPE_BEATS;
  const warmupEnvelopeProgress = clamp(cleanBeatCount / CARRIER_MIN_ENVELOPE_BEATS, 0, 1);

  const edrBeatFrac = clamp(cleanBeatCount / CARRIER_MIN_EDR_BEATS, 0, 1);
  const edrSpanFrac = clamp(spanSec / CARRIER_MIN_EDR_SPAN_SEC, 0, 1);
  const warmupEdrProgress = Math.min(edrBeatFrac, edrSpanFrac);
  const edrWindowMet =
    envelopeReady && cleanBeatCount >= CARRIER_MIN_EDR_BEATS && spanSec >= CARRIER_MIN_EDR_SPAN_SEC;
  const edrReady = edrWindowMet && edrBpm > 0;

  const deltaMv =
    envelopeReady && baselineMv !== null && baselineMv > 0 && settledAmpMv > 0
      ? settledAmpMv - baselineMv
      : null;

  const edrVsAccDeltaBpm =
    edrReady && chestRespValidBpm !== null ? edrBpm - chestRespValidBpm : null;

  if (provenance.isStale) {
    return {
      ...baseCommon,
      opState: 'STALE',
      envelopeReady,
      edrReady,
      isWarmingEnvelope: !envelopeReady,
      isWarmingEdr: envelopeReady && !edrWindowMet,
      warmupEnvelopeProgress,
      warmupEdrProgress,
      isLocked: false,
      streakEligible: false,
      deltaMv,
      edrVsAccDeltaBpm
    };
  }

  if (!envelopeReady) {
    return {
      ...baseCommon,
      opState: 'WARMUP_ENVELOPE',
      envelopeReady: false,
      edrReady: false,
      isWarmingEnvelope: true,
      isWarmingEdr: false,
      warmupEnvelopeProgress,
      warmupEdrProgress: 0,
      isLocked: false,
      streakEligible: false,
      deltaMv: null,
      edrVsAccDeltaBpm: null
    };
  }

  if (provenance.isSqiGated) {
    return {
      ...baseCommon,
      opState: 'SQI_GATED',
      envelopeReady: true,
      edrReady,
      isWarmingEnvelope: false,
      isWarmingEdr: !edrWindowMet,
      warmupEnvelopeProgress: 1,
      warmupEdrProgress,
      isLocked: false,
      streakEligible: false,
      deltaMv,
      edrVsAccDeltaBpm
    };
  }

  // Hysteresis carrier lock around 6.0% enter / 7.5% exit residual jitter
  const isLocked = prevLocked
    ? jitterPct <= CARRIER_LOCK_JITTER_EXIT
    : jitterPct < CARRIER_LOCK_JITTER_ENTER;

  const opState: CarrierOperationalState = !edrWindowMet
    ? 'WARMUP_EDR'
    : isLocked
      ? 'LOCKED'
      : jitterPct < 15
        ? 'JITTER'
        : 'FRACTURED';

  return {
    ...baseCommon,
    opState,
    envelopeReady: true,
    edrReady,
    isWarmingEnvelope: false,
    isWarmingEdr: !edrWindowMet,
    warmupEnvelopeProgress: 1,
    warmupEdrProgress,
    isLocked,
    streakEligible: isLocked,
    deltaMv,
    edrVsAccDeltaBpm
  };
}

/**
 * Pure personal-record merge guard.
 * Unconditionally refuses mutation whenever `allowPersist` is false.
 */
export function mergeCarrierRecord(
  prev: CarrierPersonalRecords,
  sample: {
    streakSec: number;
    lockedDeltaSec: number;
    rsaCouplingPct: number;
    jitterPct: number;
    edrReady: boolean;
    nowMs: number;
  },
  allowPersist: boolean
): { next: CarrierPersonalRecords; changed: boolean } {
  if (!allowPersist) {
    return { next: prev, changed: false };
  }

  const bestLockedStreakSec = Math.max(
    prev.bestLockedStreakSec,
    Math.max(0, Math.floor(safeNum(sample.streakSec, 0)))
  );
  const totalLockedSec =
    prev.totalLockedSec + Math.max(0, Math.floor(safeNum(sample.lockedDeltaSec, 0)));
  const bestRsaCouplingPct = sample.edrReady
    ? Math.max(prev.bestRsaCouplingPct, Math.round(clamp(safeNum(sample.rsaCouplingPct, 0), 0, 100)))
    : prev.bestRsaCouplingPct;

  const validJitter =
    Number.isFinite(sample.jitterPct) && sample.jitterPct > 0 && sample.jitterPct < 50
      ? Number(sample.jitterPct.toFixed(1))
      : null;
  const lowestJitterPct =
    validJitter !== null
      ? prev.lowestJitterPct === null
        ? validJitter
        : Math.min(prev.lowestJitterPct, validJitter)
      : prev.lowestJitterPct;

  const changed =
    bestLockedStreakSec !== prev.bestLockedStreakSec ||
    totalLockedSec !== prev.totalLockedSec ||
    bestRsaCouplingPct !== prev.bestRsaCouplingPct ||
    lowestJitterPct !== prev.lowestJitterPct;

  if (!changed) return { next: prev, changed: false };

  return {
    changed: true,
    next: {
      bestLockedStreakSec,
      totalLockedSec,
      bestRsaCouplingPct,
      lowestJitterPct,
      updatedAt: sample.nowMs
    }
  };
}

export function loadCarrierUiPrefs(): CarrierUiPrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_CARRIER_UI_PREFS };
  }
  try {
    const raw =
      window.localStorage.getItem(CARRIER_UI_PREFS_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CARRIER_UI_PREFS };
    const p = JSON.parse(raw);
    return {
      showCorridor: p?.showCorridor !== false,
      showEdr: p?.showEdr !== false
    };
  } catch {
    return { ...DEFAULT_CARRIER_UI_PREFS };
  }
}

export function saveCarrierUiPrefs(prefs: CarrierUiPrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      CARRIER_UI_PREFS_STORAGE_KEY,
      JSON.stringify({
        showCorridor: Boolean(prefs.showCorridor),
        showEdr: Boolean(prefs.showEdr)
      })
    );
  } catch {
    // storage unavailable
  }
}

export function loadHardwareBaselineMv(): number | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(CARRIER_BASELINE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.baselineMv === 'number' && Number.isFinite(parsed.baselineMv) && parsed.baselineMv > 0) {
        return parsed.baselineMv;
      }
    }
  } catch {
    // storage unavailable
  }
  return null;
}

export function saveHardwareBaselineMv(mv: number | null, allowPersist: boolean): boolean {
  if (!allowPersist) return false;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    if (mv === null) {
      window.localStorage.removeItem(CARRIER_BASELINE_STORAGE_KEY);
      return true;
    }
    if (!Number.isFinite(mv) || mv <= 0) return false;
    window.localStorage.setItem(
      CARRIER_BASELINE_STORAGE_KEY,
      JSON.stringify({ baselineMv: Number(mv.toFixed(4)), savedAt: Date.now() })
    );
    return true;
  } catch {
    return false;
  }
}

export function loadCarrierRecords(): CarrierPersonalRecords {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...EMPTY_CARRIER_RECORDS };
  }
  try {
    const raw = window.localStorage.getItem(CARRIER_RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_CARRIER_RECORDS };
    const p = JSON.parse(raw);
    return {
      bestLockedStreakSec:
        typeof p?.bestLockedStreakSec === 'number' && Number.isFinite(p.bestLockedStreakSec) && p.bestLockedStreakSec >= 0
          ? Math.floor(p.bestLockedStreakSec)
          : 0,
      totalLockedSec:
        typeof p?.totalLockedSec === 'number' && Number.isFinite(p.totalLockedSec) && p.totalLockedSec >= 0
          ? Math.floor(p.totalLockedSec)
          : 0,
      bestRsaCouplingPct:
        typeof p?.bestRsaCouplingPct === 'number' && Number.isFinite(p.bestRsaCouplingPct)
          ? Math.round(clamp(p.bestRsaCouplingPct, 0, 100))
          : 0,
      lowestJitterPct:
        typeof p?.lowestJitterPct === 'number' && Number.isFinite(p.lowestJitterPct) && p.lowestJitterPct > 0
          ? Number(p.lowestJitterPct.toFixed(1))
          : null,
      updatedAt: typeof p?.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : 0
    };
  } catch {
    return { ...EMPTY_CARRIER_RECORDS };
  }
}

export function saveCarrierRecords(records: CarrierPersonalRecords, allowPersist: boolean): boolean {
  if (!allowPersist) return false;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(CARRIER_RECORDS_STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function clearCarrierRecords(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(CARRIER_RECORDS_STORAGE_KEY);
  } catch {
    // storage unavailable
  }
}

/**
 * Formats the current beat-by-beat carrier envelope model as a clean CSV export.
 */
export function formatCarrierCsv(
  model: CarrierEnvelopeVisualModel,
  meta: { sourceMode: CarrierSourceMode; edrBpm: number; jitterPct: number; rsaCoupling: number }
): string {
  const fin = (v: number, fallback = 0) => (Number.isFinite(v) ? v : fallback);
  const fmt = (v: number, d: number) => (Number.isFinite(v) ? v.toFixed(d) : '');
  const lines = [
    `# source=${meta.sourceMode},edr_bpm=${fin(meta.edrBpm).toFixed(2)},jitter_pct=${fin(meta.jitterPct).toFixed(2)},rsa_coherence_pct=${Math.round(fin(meta.rsaCoupling) * 100)}`,
    'beat_idx,rel_sec,raw_r_mv,smooth_env_mv,edr_fit_mv'
  ];
  for (let i = 0; i < model.count; i++) {
    const edrVal = model.edrFit ? fmt(model.edrFit.evalAt(model.timesMs[i]), 4) : '';
    lines.push(
      [
        i + 1,
        fmt(model.timesSecRel[i], 3),
        fmt(model.rawAmps[i], 4),
        fmt(model.smoothAmps[i], 4),
        edrVal
      ].join(',')
    );
  }
  return lines.join('\n');
}
