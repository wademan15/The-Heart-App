/**
 * Pure DSP, Gating, Provenance & Hardware-Only Persistence Engine for the
 * Wavelet Chrono-Strata Decomposition Module (`strata`).
 *
 * Design guarantees:
 * - Median-dt sample rate estimation preferring onboard H10 crystal clock (`hwT`)
 *   when present, immune to BLE packet dropout gaps.
 * - Orthonormal Haar Discrete Wavelet Transform with exact Parseval energy
 *   conservation and perfect per-stratum inverse reconstruction.
 * - Audited frequency boundaries: Surface/EMG >= 30 Hz (D1 32.5-65 Hz at 130 Hz),
 *   QRS cardiac core 7-30 Hz (including D2 16.25-32.5 Hz), QRS-T slope 2.5-7 Hz,
 *   and final approximation SLOW < 2.5 Hz.
 * - Explicit warmup, freshness/stale, flatline, and SQI gating (`epochRejected`,
 *   `artifactRate > 0.20`, or BLE ECG packet dropout rate > 15%).
 * - Honest provenance: simulated or disconnected streams are NEVER labeled `MEASURED`.
 * - Real-hardware-only persistence: `localStorage` baseline saves are strictly blocked
 *   during demo/simulation, disconnect, non-PMD BLE HRM, warmup, stale, or SQI-gated states.
 */

import type { DiagnosticsMetrics } from '../types';

export type StratumKey = 'SURFACE' | 'QRS' | 'SLOPE' | 'SLOW';

export const STRATUM_ORDER: readonly StratumKey[] = ['SURFACE', 'QRS', 'SLOPE', 'SLOW'];

export interface StrataEcgPoint {
  /** Host epoch timestamp (ms). */
  i: number;
  /** Raw ECG voltage (mV). */
  v: number;
  /** Optional onboard Polar H10 crystal elapsed timestamp (ms). */
  hwT?: number;
}

export interface StrataLevel {
  name: string;
  loHz: number;
  hiHz: number;
  stratum: StratumKey;
  coeffs: Float32Array;
  energy: number;
}

export type StrataShares = Record<StratumKey, number>;

export interface StrataSampleRateEstimate {
  fs: number;
  medianDtMs: number;
  dropoutCount: number;
  dropoutRate: number;
  usesHwClock: boolean;
}

export interface StrataFrame {
  fs: number;
  medianDtMs: number;
  usesHwClock: boolean;
  windowSec: number;
  targetSec: number;
  sampleCount: number;
  targetPow2N: number;
  warmupProgress: number; // 0..1 toward full target power-of-two window
  isFullWindow: boolean;
  levels: StrataLevel[];
  energy: StrataShares;
  share: StrataShares; // 0..1, NaN-free, sums to 1 when total > 0
  bandHz: Record<StratumKey, [number, number] | null>;
  surfaceObservable: boolean;
  totalRms: number;
  /** Normalized Shannon wavelet entropy across levels (0..1; lower = sharper band focus). */
  waveletEntropy: number;
  /** Share of total energy carried by cardiac morphology bands (QRS + SLOPE, 0..100%). */
  cardiacPurityPct: number;
  dropoutCount: number;
  dropoutRate: number;
  lastTimestampMs: number;
  signal: Float32Array; // mean-removed analysis window
}

export type StrataQuality =
  | 'NO_ECG'
  | 'STALE'
  | 'WARMUP'
  | 'FLAT'
  | 'MUSCLE'
  | 'MOTION'
  | 'CLEAN';

export type StrataSourceMode =
  | 'POLAR_PMD_130HZ'
  | 'SIMULATOR_130HZ'
  | 'BLE_HRM_RR_ONLY'
  | 'LOW_RATE_ECG'
  | 'DISCONNECTED';

export type StrataProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export type StrataSqiReason =
  | 'EPOCH_REJECTED'
  | 'RR_ARTIFACT_RATE'
  | 'ECG_DROPOUT'
  | 'FLATLINE'
  | null;

export interface StrataBufferWarmup {
  hasFreshSamples: boolean;
  isStale: boolean;
  sampleCount: number;
  estimatedSec: number;
  targetSec: number;
  progress: number; // 0..1
  fs: number;
}

export interface StrataGateInput {
  frame: StrataFrame | null;
  shares: StrataShares | null;
  bufferWarmup: StrataBufferWarmup;
  diagnostics?: DiagnosticsMetrics;
  isConnected?: boolean;
  isSimulating?: boolean;
  pmdEcgActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  isFrozen?: boolean;
}

export interface StrataGateState {
  sourceMode: StrataSourceMode;
  isHardwarePolarPmd: boolean;
  isSimulating: boolean;
  isConnected: boolean;
  pmdEcgActive: boolean;
  sampleRateHz: number;
  deviceName: string;
  quality: StrataQuality;
  isWarmingUp: boolean;
  warmupProgress: number;
  isStale: boolean;
  hasLiveSignal: boolean;
  sqiGated: boolean;
  sqiReason: StrataSqiReason;
  effectiveArtifactRate: number;
  dropoutRate: number;
  canPersistBaseline: boolean;
}

export interface StrataHistorySample {
  tMs: number;
  SURFACE: number;
  QRS: number;
  SLOPE: number;
  SLOW: number;
  emgIndex: number | null;
  waveletEntropy: number;
  sqiGated: boolean;
}

export interface StrataHardwareBaseline {
  shares: StrataShares;
  emgIndex: number | null;
  waveletEntropy: number;
  cardiacPurityPct: number;
  sampleRateHz: number;
  windowSec: number;
  savedAt: number;
}

export type StrataBaselineSaveReason =
  | 'OK'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'NO_PMD_HARDWARE'
  | 'WARMUP'
  | 'SQI_GATED'
  | 'STALE'
  | 'NOT_CLEAN'
  | 'NO_FRAME'
  | 'STORAGE_UNAVAILABLE';

export interface StrataBaselineDelta {
  qrsDeltaPct: number;
  surfaceDeltaPct: number;
  slowDeltaPct: number;
  emgDelta: number | null;
  entropyDelta: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface AnalyzeStrataOptions {
  targetSec?: number;
  nowMs?: number;
  staleMs?: number;
}

// Audited physiological wavelet boundaries
export const STRATA_SURFACE_MIN_HZ = 30;
/** Minimum sampling rate where D1 center frequency (3*fs/8) reaches >= 30 Hz. */
export const STRATA_SURFACE_MIN_FS_HZ = 80;
export const STRATA_QRS_MIN_HZ = 7;
export const STRATA_SLOPE_MIN_HZ = 2.5;
export const STRATA_TARGET_SEC = 4.0;
export const STRATA_STALE_MS = 3000;
export const STRATA_SQI_ARTIFACT_LIMIT = 0.20;
export const STRATA_DROPOUT_LIMIT = 0.15;
export const STRATA_HISTORY_SEC = 60;
export const STRATA_BASELINE_STORAGE_KEY = 'heart.strata.hardwareBaseline.v1';

const FLAT_RMS_EPS = 1e-6;

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

export const emptyShares = (): StrataShares => ({
  SURFACE: 0,
  QRS: 0,
  SLOPE: 0,
  SLOW: 0
});

export function classifyBandHz(centerHz: number): StratumKey {
  if (centerHz >= STRATA_SURFACE_MIN_HZ) return 'SURFACE';
  if (centerHz >= STRATA_QRS_MIN_HZ) return 'QRS';
  if (centerHz >= STRATA_SLOPE_MIN_HZ) return 'SLOPE';
  return 'SLOW';
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage unavailable (private mode / SSR / Node tests)
  }
  return null;
}

/**
 * Median-dt sample rate estimator:
 * - Prefers onboard H10 crystal clock (`hwT`) when available on >= 80% of recent points.
 * - Immune to BLE packet dropout gaps (unlike total span / N).
 * - Quantifies inter-sample dropout gaps (> 2.5 * medianDt) for ECG continuity SQI.
 */
export function estimateMedianSampleRate(
  points: readonly StrataEcgPoint[]
): StrataSampleRateEstimate {
  const n = Math.min(points.length, 520);
  if (n < 8) {
    return { fs: 0, medianDtMs: 0, dropoutCount: 0, dropoutRate: 0, usesHwClock: false };
  }
  const start = points.length - n;

  let hwCount = 0;
  for (let k = start; k < points.length; k++) {
    if (typeof points[k].hwT === 'number' && Number.isFinite(points[k].hwT)) {
      hwCount++;
    }
  }
  const usesHwClock = hwCount >= Math.floor(n * 0.8);

  const getT = (idx: number): number =>
    usesHwClock && typeof points[idx].hwT === 'number' && Number.isFinite(points[idx].hwT)
      ? (points[idx].hwT as number)
      : points[idx].i;

  const validDts: number[] = [];
  const positiveDts: number[] = [];
  for (let k = start + 1; k < points.length; k++) {
    const t0 = getT(k - 1);
    const t1 = getT(k);
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) continue;
    const dt = t1 - t0;
    if (dt > 0.5 && dt < 5000) {
      positiveDts.push(dt);
      if (dt < 150) validDts.push(dt);
    }
  }

  if (validDts.length < 5) {
    return { fs: 0, medianDtMs: 0, dropoutCount: 0, dropoutRate: 0, usesHwClock };
  }

  validDts.sort((a, b) => a - b);
  const medDt = validDts[validDts.length >> 1];
  const fs = Math.max(20, Math.min(1000, 1000 / medDt));

  const gapThreshold = Math.max(medDt * 2.5, 25);
  let dropoutCount = 0;
  for (let k = 0; k < positiveDts.length; k++) {
    if (positiveDts[k] > gapThreshold) dropoutCount++;
  }
  const dropoutRate = positiveDts.length > 0 ? dropoutCount / positiveDts.length : 0;

  return { fs, medianDtMs: medDt, dropoutCount, dropoutRate, usesHwClock };
}

/**
 * Inspect raw ECG buffer freshness and warmup progress even before the first
 * minimum power-of-two Haar window completes (~1 s at 130 Hz).
 */
export function computeBufferWarmup(
  points: readonly StrataEcgPoint[],
  targetSec = STRATA_TARGET_SEC,
  nowMs = Date.now(),
  staleMs = STRATA_STALE_MS
): StrataBufferWarmup {
  if (!points.length) {
    return {
      hasFreshSamples: false,
      isStale: false,
      sampleCount: 0,
      estimatedSec: 0,
      targetSec,
      progress: 0,
      fs: 0
    };
  }

  const lastT = points[points.length - 1].i;
  if (!Number.isFinite(lastT)) {
    return {
      hasFreshSamples: false,
      isStale: true,
      sampleCount: points.length,
      estimatedSec: 0,
      targetSec,
      progress: 0,
      fs: 0
    };
  }

  const isStale = nowMs - lastT > staleMs;
  if (isStale) {
    return {
      hasFreshSamples: false,
      isStale: true,
      sampleCount: points.length,
      estimatedSec: 0,
      targetSec,
      progress: 0,
      fs: 0
    };
  }

  const rate = estimateMedianSampleRate(points);
  const effectiveFs = rate.fs > 0 ? rate.fs : 130;
  const estSec = Math.min(targetSec, points.length / effectiveFs);
  return {
    hasFreshSamples: true,
    isStale: false,
    sampleCount: points.length,
    estimatedSec: estSec,
    targetSec,
    progress: clamp01(estSec / Math.max(0.5, targetSec)),
    fs: rate.fs
  };
}

/**
 * Orthonormal Haar Discrete Wavelet Transform decomposition of recent raw ECG.
 * Returns null if the buffer is empty, stale, or below the minimum dyadic block size.
 */
export function analyzeStrataFrame(
  points: readonly StrataEcgPoint[],
  opts: AnalyzeStrataOptions = {}
): StrataFrame | null {
  if (!points.length) return null;

  const targetSec = opts.targetSec ?? STRATA_TARGET_SEC;
  const nowMs = opts.nowMs ?? Date.now();
  const staleMs = opts.staleMs ?? STRATA_STALE_MS;

  const lastT = points[points.length - 1].i;
  if (!Number.isFinite(lastT) || nowMs - lastT > staleMs) return null;

  const rate = estimateMedianSampleRate(points);
  const fs = rate.fs;
  if (!(fs > 0)) return null;

  // Choose depth L so the final approximation band sits <= STRATA_SLOPE_MIN_HZ (2.5 Hz)
  let L = 1;
  while (fs / 2 ** (L + 1) > STRATA_SLOPE_MIN_HZ && L < 8) L++;

  const targetSamples = Math.round(fs * targetSec);
  let targetPow2N = 1;
  while (targetPow2N * 2 <= targetSamples) targetPow2N *= 2;
  const minN = 2 ** L * 4;
  if (targetPow2N < minN) targetPow2N = minN;

  const want = Math.min(points.length, targetSamples);
  let N = 1;
  while (N * 2 <= want) N *= 2;
  if (N < minN) return null;

  const startIdx = points.length - N;
  let mean = 0;
  let finiteCount = 0;
  for (let k = 0; k < N; k++) {
    const v = points[startIdx + k].v;
    if (Number.isFinite(v)) {
      mean += v;
      finiteCount++;
    }
  }
  mean = finiteCount > 0 ? mean / finiteCount : 0;

  const signal = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const rawV = points[startIdx + k].v;
    const v = Number.isFinite(rawV) ? rawV - mean : 0;
    signal[k] = v;
  }

  // Forward orthonormal Haar DWT
  const levels: StrataLevel[] = [];
  let approx = signal;
  for (let j = 1; j <= L; j++) {
    const half = approx.length >> 1;
    const a = new Float32Array(half);
    const d = new Float32Array(half);
    let dEnergy = 0;
    for (let k = 0; k < half; k++) {
      const x0 = approx[2 * k];
      const x1 = approx[2 * k + 1];
      a[k] = (x0 + x1) * Math.SQRT1_2;
      const dv = (x0 - x1) * Math.SQRT1_2;
      d[k] = dv;
      dEnergy += dv * dv;
    }
    const lo = fs / 2 ** (j + 1);
    const hi = fs / 2 ** j;
    levels.push({
      name: `D${j}`,
      loHz: lo,
      hiHz: hi,
      stratum: classifyBandHz((lo + hi) / 2),
      coeffs: d,
      energy: dEnergy
    });
    approx = a;
  }

  let aEnergy = 0;
  for (let k = 0; k < approx.length; k++) aEnergy += approx[k] * approx[k];
  const aHi = fs / 2 ** (L + 1);
  levels.push({
    name: `A${L}`,
    loHz: 0,
    hiHz: aHi,
    stratum: 'SLOW',
    coeffs: approx,
    energy: aEnergy
  });

  const energy = emptyShares();
  const bandHz: Record<StratumKey, [number, number] | null> = {
    SURFACE: null,
    QRS: null,
    SLOPE: null,
    SLOW: null
  };
  for (const lv of levels) {
    energy[lv.stratum] += lv.energy;
    const cur = bandHz[lv.stratum];
    bandHz[lv.stratum] = cur
      ? [Math.min(cur[0], lv.loHz), Math.max(cur[1], lv.hiHz)]
      : [lv.loHz, lv.hiHz];
  }

  const total = STRATUM_ORDER.reduce((s, k) => s + energy[k], 0);
  const rawRms = Math.sqrt(total / N);
  const totalRms = rawRms <= FLAT_RMS_EPS ? 0 : rawRms;
  const share = emptyShares();
  if (totalRms > 0 && total > 0) {
    for (const k of STRATUM_ORDER) share[k] = energy[k] / total;
  }

  // Normalized Shannon wavelet entropy across detail + approximation levels
  let waveletEntropy = 0;
  if (totalRms > 0 && total > 0 && levels.length > 1) {
    let h = 0;
    for (const lv of levels) {
      const p = lv.energy / total;
      if (p > 1e-12) h -= p * Math.log(p);
    }
    waveletEntropy = clamp01(h / Math.log(levels.length));
  }

  const windowSec = N / fs;
  const warmupProgress = clamp01(N / Math.max(1, targetPow2N));
  const isFullWindow = N >= targetPow2N;
  const cardiacPurityPct = totalRms > 0 ? clamp01(share.QRS + share.SLOPE) * 100 : 0;

  return {
    fs,
    medianDtMs: rate.medianDtMs,
    usesHwClock: rate.usesHwClock,
    windowSec,
    targetSec,
    sampleCount: N,
    targetPow2N,
    warmupProgress,
    isFullWindow,
    levels,
    energy,
    share,
    bandHz,
    surfaceObservable: bandHz.SURFACE !== null,
    totalRms,
    waveletEntropy,
    cardiacPurityPct,
    dropoutCount: rate.dropoutCount,
    dropoutRate: rate.dropoutRate,
    lastTimestampMs: lastT,
    signal
  };
}

function haarInverseStep(a: Float32Array, d: Float32Array): Float32Array {
  const out = new Float32Array(a.length * 2);
  for (let k = 0; k < a.length; k++) {
    out[2 * k] = (a[k] + d[k]) * Math.SQRT1_2;
    out[2 * k + 1] = (a[k] - d[k]) * Math.SQRT1_2;
  }
  return out;
}

/**
 * Exact orthonormal inverse Haar DWT for a single stratum (all other bands zeroed).
 * Summing `reconstructStratum(frame, k)` across all 4 strata reproduces `frame.signal`.
 */
export function reconstructStratum(frame: StrataFrame, key: StratumKey): Float32Array {
  const details = frame.levels.slice(0, -1);
  const approxLv = frame.levels[frame.levels.length - 1];
  let a = approxLv.stratum === key ? approxLv.coeffs : new Float32Array(approxLv.coeffs.length);
  for (let j = details.length - 1; j >= 0; j--) {
    const lv = details[j];
    const d = lv.stratum === key ? lv.coeffs : new Float32Array(lv.coeffs.length);
    a = haarInverseStep(a, d);
  }
  return a;
}

/** Pre-compute all 4 stratum reconstructions ONCE per analysis tick (outside the 60 fps canvas loop). */
export function reconstructAllStrata(frame: StrataFrame): Record<StratumKey, Float32Array> {
  return {
    SURFACE: reconstructStratum(frame, 'SURFACE'),
    QRS: reconstructStratum(frame, 'QRS'),
    SLOPE: reconstructStratum(frame, 'SLOPE'),
    SLOW: reconstructStratum(frame, 'SLOW')
  };
}

/**
 * Time-invariant exponential share smoother preserving exact sum-to-1 invariant.
 */
export function smoothStrataShares(
  prev: StrataShares | null,
  next: StrataShares,
  dtSec: number,
  tauSec = 3.5
): StrataShares {
  const safeNext = emptyShares();
  let nextSum = 0;
  for (const k of STRATUM_ORDER) {
    const v = Number.isFinite(next[k]) && next[k] > 0 ? next[k] : 0;
    safeNext[k] = v;
    nextSum += v;
  }
  if (nextSum > 0) {
    for (const k of STRATUM_ORDER) safeNext[k] /= nextSum;
  }
  if (!prev) return safeNext;

  const alpha = 1 - Math.exp(-Math.max(0, Number.isFinite(dtSec) ? dtSec : 0) / Math.max(0.1, tauSec));
  const out = emptyShares();
  let sum = 0;
  for (const k of STRATUM_ORDER) {
    const pv = Number.isFinite(prev[k]) && prev[k] >= 0 ? prev[k] : safeNext[k];
    const v = Math.max(0, pv + alpha * (safeNext[k] - pv));
    out[k] = v;
    sum += v;
  }
  if (sum > 0) {
    for (const k of STRATUM_ORDER) out[k] /= sum;
  }
  return out;
}

/** EMG contamination index 0..100: Surface share relative to Surface + QRS core. */
export function computeEmgIndex(
  shares: StrataShares | null,
  surfaceObservable: boolean
): number | null {
  if (!shares || !surfaceObservable) return null;
  const surf = Number.isFinite(shares.SURFACE) ? Math.max(0, shares.SURFACE) : 0;
  const qrs = Number.isFinite(shares.QRS) ? Math.max(0, shares.QRS) : 0;
  const denom = surf + qrs;
  return denom > 0 ? Math.min(100, (surf / denom) * 100) : 0;
}

/** Signal-to-artifact energy ratio in dB: (QRS + SLOPE) vs (SURFACE + SLOW). */
export function computeCardiacSnrDb(shares: StrataShares | null): number | null {
  if (!shares) return null;
  const signalE = Math.max(0, shares.QRS) + Math.max(0, shares.SLOPE);
  const noiseE = Math.max(0, shares.SURFACE) + Math.max(0, shares.SLOW);
  if (signalE + noiseE <= 1e-9) return null;
  const ratio = Math.max(1e-6, signalE) / Math.max(1e-6, noiseE);
  return Math.max(-20, Math.min(30, 10 * Math.log10(ratio)));
}

/**
 * Assess physiological ECG wavelet signal quality with explicit warmup, stale, and flatline states.
 */
export function assessStrataQuality(
  frame: StrataFrame | null,
  shares: StrataShares | null,
  opts: { hasFreshSamples?: boolean; isStale?: boolean } = {}
): StrataQuality {
  if (opts.isStale) return 'STALE';
  if (!frame) {
    return opts.hasFreshSamples ? 'WARMUP' : 'NO_ECG';
  }
  if (!(frame.totalRms > FLAT_RMS_EPS)) return 'FLAT';
  if (!frame.isFullWindow) return 'WARMUP';
  if (!shares) return 'WARMUP';
  if (frame.surfaceObservable && shares.SURFACE > 0.18) return 'MUSCLE';
  if (shares.SLOW > 0.72) return 'MOTION';
  return 'CLEAN';
}

/**
 * Unified source provenance, warmup, freshness, SQI gating, and persistence eligibility gate.
 */
export function evaluateStrataGate(input: StrataGateInput): StrataGateState {
  const {
    frame,
    shares,
    bufferWarmup,
    diagnostics,
    isConnected: isConnectedProp,
    isSimulating: isSimulatingProp,
    pmdEcgActive: pmdEcgActiveProp,
    epochRejected: epochRejectedProp,
    artifactRate: artifactRateProp,
    isFrozen = false
  } = input;

  const telemetrySource = diagnostics?.telemetry?.source;
  const isSimulating = Boolean(isSimulatingProp || telemetrySource === 'SIMULATOR');

  const isConnected =
    isConnectedProp !== undefined
      ? Boolean(isConnectedProp)
      : telemetrySource === 'POLAR_H10_PMD' ||
        telemetrySource === 'BLE_HRM' ||
        (!isSimulating && Boolean(diagnostics?.pmdEcgActive));

  const pmdEcgActive =
    pmdEcgActiveProp !== undefined
      ? Boolean(pmdEcgActiveProp)
      : Boolean(diagnostics?.pmdEcgActive || telemetrySource === 'POLAR_H10_PMD');

  const sampleRateHz =
    frame && frame.fs > 0
      ? Math.round(frame.fs)
      : bufferWarmup.fs > 0
        ? Math.round(bufferWarmup.fs)
        : diagnostics?.ecgSampleRate && Number.isFinite(diagnostics.ecgSampleRate)
          ? Math.round(diagnostics.ecgSampleRate)
          : diagnostics?.telemetry?.ecgSampleRate && Number.isFinite(diagnostics.telemetry.ecgSampleRate)
            ? Math.round(diagnostics.telemetry.ecgSampleRate)
            : 0;

  const deviceName =
    diagnostics?.telemetry?.deviceName ||
    (isSimulating
      ? 'ODE ECG Simulator'
      : isConnected && pmdEcgActive
        ? 'Polar H10'
        : isConnected
          ? 'BLE HR Strap'
          : 'No Sensor');

  const hasBufferEcg = Boolean(frame || bufferWarmup.hasFreshSamples);

  let sourceMode: StrataSourceMode = 'DISCONNECTED';
  if (isSimulating) {
    sourceMode = 'SIMULATOR_130HZ';
  } else if (isConnected) {
    if (pmdEcgActive || hasBufferEcg) {
      sourceMode =
        sampleRateHz > 0 && sampleRateHz < STRATA_SURFACE_MIN_FS_HZ
          ? 'LOW_RATE_ECG'
          : 'POLAR_PMD_130HZ';
    } else {
      sourceMode = 'BLE_HRM_RR_ONLY';
    }
  } else if (hasBufferEcg) {
    // Hardware buffer flowing before isConnected prop propagated (safe fallback when not explicitly false)
    if (isConnectedProp === false) {
      sourceMode = 'DISCONNECTED';
    } else {
      sourceMode =
        sampleRateHz > 0 && sampleRateHz < STRATA_SURFACE_MIN_FS_HZ
          ? 'LOW_RATE_ECG'
          : 'POLAR_PMD_130HZ';
    }
  }

  const isHardwarePolarPmd =
    sourceMode === 'POLAR_PMD_130HZ' && !isSimulating && isConnectedProp !== false;

  const isStale = !isFrozen && bufferWarmup.isStale;
  const quality = assessStrataQuality(frame, shares, {
    hasFreshSamples: bufferWarmup.hasFreshSamples,
    isStale
  });
  const isWarmingUp = quality === 'WARMUP';
  const warmupProgress = frame ? frame.warmupProgress : bufferWarmup.progress;
  const hasLiveSignal = Boolean(
    frame && shares && quality !== 'NO_ECG' && quality !== 'STALE' && quality !== 'FLAT'
  );

  // SQI gate: honor explicit props with safe fallback to diagnostics.sanitizerReport + ECG dropout
  const sanitizer = diagnostics?.sanitizerReport;
  const rrArtifactRate =
    typeof artifactRateProp === 'number' && Number.isFinite(artifactRateProp)
      ? clamp01(artifactRateProp)
      : sanitizer && Number.isFinite(sanitizer.validEpochPct)
        ? clamp01(1 - sanitizer.validEpochPct / 100)
        : 0;
  const epochRejected =
    epochRejectedProp !== undefined
      ? Boolean(epochRejectedProp)
      : Boolean(sanitizer?.epochRejected);
  const dropoutRate = frame ? frame.dropoutRate : 0;
  const highDropouts = Boolean(frame && dropoutRate > STRATA_DROPOUT_LIMIT);
  const isFlat = quality === 'FLAT';

  let sqiReason: StrataSqiReason = null;
  if (isFlat) sqiReason = 'FLATLINE';
  else if (epochRejected) sqiReason = 'EPOCH_REJECTED';
  else if (rrArtifactRate > STRATA_SQI_ARTIFACT_LIMIT) sqiReason = 'RR_ARTIFACT_RATE';
  else if (highDropouts) sqiReason = 'ECG_DROPOUT';

  const sqiGated = sqiReason !== null && (hasLiveSignal || isFlat);

  const canPersistBaseline = Boolean(
    isHardwarePolarPmd &&
      isConnected &&
      !isSimulating &&
      !isWarmingUp &&
      !isStale &&
      !sqiGated &&
      quality === 'CLEAN' &&
      frame &&
      shares
  );

  return {
    sourceMode,
    isHardwarePolarPmd,
    isSimulating,
    isConnected,
    pmdEcgActive,
    sampleRateHz,
    deviceName,
    quality,
    isWarmingUp,
    warmupProgress,
    isStale,
    hasLiveSignal,
    sqiGated,
    sqiReason,
    effectiveArtifactRate: Math.max(rrArtifactRate, dropoutRate),
    dropoutRate,
    canPersistBaseline
  };
}

/**
 * Honest MetricReadout provenance resolver:
 * - Never labels simulated/demo or disconnected streams as Polar H10 `MEASURED`.
 */
export function resolveStrataProvenance(
  gate: StrataGateState,
  kind: 'DIRECT' | 'MODEL' | 'EXPLORATORY'
): StrataProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  if (gate.isHardwarePolarPmd && !gate.isSimulating && gate.isConnected) {
    return 'MEASURED';
  }
  return 'MODEL';
}

export function formatBandHz(band: [number, number] | null): string {
  if (!band) return 'n/a';
  const f = (x: number) => (x >= 10 ? x.toFixed(0) : x.toFixed(1));
  return band[0] <= 0 ? `0-${f(band[1])} Hz` : `${f(band[0])}-${f(band[1])} Hz`;
}

// ---------------------------------------------------------------------------
// Hardware-Only Clean Baseline Persistence (Strict Zero-Demo Write Guard)
// ---------------------------------------------------------------------------

function isValidBaseline(raw: unknown): raw is StrataHardwareBaseline {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Partial<StrataHardwareBaseline>;
  if (!b.shares || typeof b.shares !== 'object') return false;
  let sum = 0;
  for (const k of STRATUM_ORDER) {
    const v = b.shares[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) return false;
    sum += v;
  }
  if (sum < 0.9 || sum > 1.1) return false;
  if (typeof b.waveletEntropy !== 'number' || !Number.isFinite(b.waveletEntropy)) return false;
  if (typeof b.cardiacPurityPct !== 'number' || !Number.isFinite(b.cardiacPurityPct)) return false;
  if (typeof b.sampleRateHz !== 'number' || !Number.isFinite(b.sampleRateHz) || b.sampleRateHz <= 0) return false;
  if (typeof b.savedAt !== 'number' || !Number.isFinite(b.savedAt)) return false;
  return true;
}

export function readStrataBaseline(
  storage: StorageLike | null = resolveDefaultStorage()
): StrataHardwareBaseline | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STRATA_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidBaseline(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveStrataHardwareBaseline(
  gate: StrataGateState,
  frame: StrataFrame | null,
  shares: StrataShares | null,
  storage: StorageLike | null = resolveDefaultStorage(),
  nowMs = Date.now()
): { saved: boolean; reason: StrataBaselineSaveReason; baseline: StrataHardwareBaseline | null } {
  if (gate.isSimulating) return { saved: false, reason: 'SIMULATING', baseline: null };
  if (!gate.isConnected) return { saved: false, reason: 'DISCONNECTED', baseline: null };
  if (!gate.isHardwarePolarPmd) return { saved: false, reason: 'NO_PMD_HARDWARE', baseline: null };
  if (gate.isStale) return { saved: false, reason: 'STALE', baseline: null };
  if (gate.isWarmingUp) return { saved: false, reason: 'WARMUP', baseline: null };
  if (gate.sqiGated) return { saved: false, reason: 'SQI_GATED', baseline: null };
  if (gate.quality !== 'CLEAN') return { saved: false, reason: 'NOT_CLEAN', baseline: null };
  if (!frame || !shares) return { saved: false, reason: 'NO_FRAME', baseline: null };
  if (!storage) return { saved: false, reason: 'STORAGE_UNAVAILABLE', baseline: null };

  const baseline: StrataHardwareBaseline = {
    shares: {
      SURFACE: Number(shares.SURFACE.toFixed(4)),
      QRS: Number(shares.QRS.toFixed(4)),
      SLOPE: Number(shares.SLOPE.toFixed(4)),
      SLOW: Number(shares.SLOW.toFixed(4))
    },
    emgIndex: computeEmgIndex(shares, frame.surfaceObservable),
    waveletEntropy: Number(frame.waveletEntropy.toFixed(4)),
    cardiacPurityPct: Number(((shares.QRS + shares.SLOPE) * 100).toFixed(1)),
    sampleRateHz: Math.round(frame.fs),
    windowSec: Number(frame.windowSec.toFixed(2)),
    savedAt: nowMs
  };

  try {
    storage.setItem(STRATA_BASELINE_STORAGE_KEY, JSON.stringify(baseline));
    return { saved: true, reason: 'OK', baseline };
  } catch {
    return { saved: false, reason: 'STORAGE_UNAVAILABLE', baseline: null };
  }
}

export function clearStrataBaseline(
  storage: StorageLike | null = resolveDefaultStorage()
): void {
  if (!storage) return;
  try {
    if (storage.removeItem) {
      storage.removeItem(STRATA_BASELINE_STORAGE_KEY);
    } else {
      storage.setItem(STRATA_BASELINE_STORAGE_KEY, '');
    }
  } catch {
    // Ignore storage removal errors
  }
}

export function computeStrataBaselineDelta(
  currentShares: StrataShares | null,
  currentEntropy: number | null,
  surfaceObservable: boolean,
  baseline: StrataHardwareBaseline | null
): StrataBaselineDelta | null {
  if (!currentShares || !baseline) return null;
  const curEmg = computeEmgIndex(currentShares, surfaceObservable);
  return {
    qrsDeltaPct: (currentShares.QRS - baseline.shares.QRS) * 100,
    surfaceDeltaPct: (currentShares.SURFACE - baseline.shares.SURFACE) * 100,
    slowDeltaPct: (currentShares.SLOW - baseline.shares.SLOW) * 100,
    emgDelta: curEmg !== null && baseline.emgIndex !== null ? curEmg - baseline.emgIndex : null,
    entropyDelta: currentEntropy !== null ? currentEntropy - baseline.waveletEntropy : 0
  };
}

/**
 * Sample a history array at a specific age (seconds before `anchorMs`) using linear interpolation.
 * Returns null if `ageSec` lies outside the recorded history span.
 */
export function sampleHistoryAtAge(
  history: readonly StrataHistorySample[],
  anchorMs: number,
  ageSec: number
): StrataHistorySample | null {
  const n = history.length;
  if (n < 2) return null;
  const targetMs = anchorMs - ageSec * 1000;
  const first = history[0];
  const last = history[n - 1];
  if (targetMs < first.tMs) return null;
  if (targetMs >= last.tMs) return last;

  // Binary search for bracketing samples
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (history[mid].tMs <= targetMs) lo = mid;
    else hi = mid;
  }

  const a = history[lo];
  const b = history[hi];
  const span = b.tMs - a.tMs;
  const t = span > 0 ? Math.max(0, Math.min(1, (targetMs - a.tMs) / span)) : 0;
  const lerp = (u: number, v: number) => u + (v - u) * t;

  return {
    tMs: targetMs,
    SURFACE: lerp(a.SURFACE, b.SURFACE),
    QRS: lerp(a.QRS, b.QRS),
    SLOPE: lerp(a.SLOPE, b.SLOPE),
    SLOW: lerp(a.SLOW, b.SLOW),
    emgIndex:
      a.emgIndex !== null && b.emgIndex !== null ? lerp(a.emgIndex, b.emgIndex) : b.emgIndex,
    waveletEntropy: lerp(a.waveletEntropy, b.waveletEntropy),
    sqiGated: t < 0.5 ? a.sqiGated : b.sqiGated
  };
}

/**
 * Honest CSV export of the 60 s wavelet chrono-strata history with explicit source provenance.
 */
export function buildStrataCsvExport(
  history: readonly StrataHistorySample[],
  frame: StrataFrame | null,
  gate: StrataGateState
): string {
  const provenanceLabel =
    gate.isHardwarePolarPmd && !gate.isSimulating
      ? `MEASURED (${gate.deviceName} ${gate.sampleRateHz} Hz PMD ECG)`
      : gate.isSimulating
        ? `DEMO_MODEL (ODE Simulator ${gate.sampleRateHz || 130} Hz ECG - Not Hardware)`
        : `UNAVAILABLE (${gate.sourceMode})`;

  const lines: string[] = [
    `# HeArt App - Chrono-Strata Haar Wavelet Decomposition Export`,
    `# Source: ${provenanceLabel}`,
    `# Window: ${frame ? `${frame.windowSec.toFixed(2)}s (${frame.sampleCount} samples @ ${frame.fs.toFixed(1)} Hz)` : 'n/a'}`,
    'timestamp_iso,age_sec,surface_emg_pct,qrs_core_pct,slope_pct,slow_drift_pct,emg_index,wavelet_entropy,sqi_gated'
  ];

  const anchorMs = history.length ? history[history.length - 1].tMs : Date.now();
  for (const pt of history) {
    const iso = new Date(pt.tMs).toISOString();
    const age = ((anchorMs - pt.tMs) / 1000).toFixed(2);
    lines.push(
      [
        iso,
        age,
        (pt.SURFACE * 100).toFixed(2),
        (pt.QRS * 100).toFixed(2),
        (pt.SLOPE * 100).toFixed(2),
        (pt.SLOW * 100).toFixed(2),
        pt.emgIndex !== null ? pt.emgIndex.toFixed(1) : '',
        pt.waveletEntropy.toFixed(4),
        pt.sqiGated ? '1' : '0'
      ].join(',')
    );
  }
  return lines.join('\n');
}
