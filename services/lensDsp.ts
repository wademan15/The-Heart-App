/**
 * Pure DSP, Kamath SQI gating, freshness/reset detection, hardware-only baseline
 * persistence, provenance resolution, per-beat render caching, and acoustic mapping
 * for the Heart Rate Fragmentation Lens module (Costa, Davis & Goldberger 2017).
 *
 * Uses explicit `.ts` / type-only imports so it runs identically in Vite,
 * TypeScript typecheck, and Node `--experimental-strip-types` unit tests.
 */

import type { DiagnosticsMetrics, SanitizerReport } from '../types';
import { reconstructBeatsKamath } from './beatReconstruction.ts';
import type { KamathReconstructionResult } from './beatReconstruction.ts';
import { turnsAreBreaths } from './rhythmSmoothness.ts';
import { smoothGaussian1D } from './superfluidSpectrum.ts';

export type LensWindowMode = '2M' | '5M' | 'ALL';
export type LensProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type LensMetricKind = 'DIRECT' | 'MODEL' | 'EXPLORATORY';
export type LensStatusKey =
  | 'AWAITING'
  | 'CAL'
  | 'STALE'
  | 'SQI'
  | 'FLATLINE'
  | 'ART'
  | 'LOW'
  | 'MID'
  | 'HIGH';

export const LENS_WINDOW_MS: Record<LensWindowMode, number> = {
  '2M': 120_000,
  '5M': 300_000,
  ALL: Infinity
};

/** Minimum Kamath-sanitized NN beats before Costa HRF indices exit warmup. */
export const LENS_MIN_BEATS = 60;
/** Minimum non-zero successive NN transitions required to distinguish live rhythm from flatline. */
export const LENS_MIN_NONZERO_TRANSITIONS = 8;
/** Number of radial beat slots displayed on the fragmentation ring. */
export const LENS_RING_BEATS = 72;
/** Slow trend sampling cadence (ms): 360 points x 5 s = 30 min window. */
export const LENS_TREND_INTERVAL_MS = 5_000;
export const LENS_TREND_MAX = 360;
/** Pause trend recording & baseline saving if beat feed stalls longer than 8 s. */
export const LENS_SIGNAL_STALE_MS = 8_000;
/** Costa HRF sensitivity caution: >5% beat interpolation begins distorting alternation counts. */
export const LENS_ARTIFACT_WARN_RATE = 0.05;
/** Mayer / Kamath hard SQI gate: >20% artifacts or rejected epoch pauses trends & baselines. */
export const LENS_ARTIFACT_GATE_RATE = 0.2;
/** Expected PIP (%) for an uncorrelated (white-noise) series: 2/3 of points are turning points. */
export const LENS_RANDOM_PIP = 66.7;
/** Floating-point epsilon (ms) below which successive NN differences count as flat ties. */
export const LENS_TIE_EPS_MS = 1e-6;
/** localStorage key for real-hardware-only HRF reference baseline. */
export const LENS_BASELINE_STORAGE_KEY = 'heart.lens.baseline.v1';

// Beat transition classes for the radial fragmentation ring
export const SEG_FLAT = 0;
export const SEG_DECEL = 1;
export const SEG_ACCEL = 2;
export const SEG_ALT = 3;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface HrfRunBreakdown {
  /** % of non-zero delta-NN in length-1 runs (single-beat flips). */
  len1Pct: number;
  /** % of non-zero delta-NN in length-2 runs (short 2-beat swings). */
  len2Pct: number;
  /** % of non-zero delta-NN in smooth runs of length >= 3 beats. */
  len3PlusPct: number;
}

export interface HrfMetrics {
  pip: number;
  ials: number;
  pss: number;
  pas: number;
  nBeats: number;
  /** Count of non-zero successive NN transitions (|delta-NN| > eps). */
  nonZeroCount: number;
  /** Mean monotonic acceleration/deceleration run length (beats, 1 / IALS). */
  meanRunLength: number;
  /** Structured multi-beat order below the 66.7% white-noise PIP limit (0..100%). */
  wavefrontOrderPct: number;
  /** True when beat count is sufficient but nearly all delta-NN transitions are flat ties. */
  isFlatline: boolean;
  /** Per-delta-NN class for the most recent beats (SEG_* constants). */
  classes: number[];
  /** Signed delta-NN (ms) aligned 1:1 with `classes` for radial waveform rendering. */
  deltaNnTail: number[];
  /** Segment-length breakdown across non-zero transitions. */
  runBreakdown: HrfRunBreakdown;
}

export interface LensWindowAnalysis {
  metrics: HrfMetrics;
  rawWindowBeats: number;
  typeACount: number;
  typeBCount: number;
  splineRepairedCount: number;
  maxConsecutiveEctopic: number;
  pvcCount: number;
  validEpochPct: number;
  localArtifactRate: number;
  kamathEpochRejected: boolean;
  windowRmssd: number;
}

export interface RrBufferFingerprint {
  length: number;
  head: number;
  tail1: number;
  tail2: number;
  tail3: number;
}

export type RrBufferTransition = 'EMPTY' | 'RESET' | 'NEW_BEAT' | 'UNCHANGED';

export interface LensQualityParams {
  analysis: LensWindowAnalysis;
  rawRrCount: number;
  usingLegacy: boolean;
  legacyPas?: number;
  diagnostics?: DiagnosticsMetrics;
  sanitizerReport?: SanitizerReport;
  externalEpochRejected?: boolean;
  externalArtifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen?: boolean;
  lastBeatAtMs?: number;
  nowMs?: number;
}

export interface LensQualityState {
  hasSignal: boolean;
  calibrated: boolean;
  isFlatline: boolean;
  isStale: boolean;
  localArtifactRate: number;
  sanitizerArtifactRate: number;
  effectiveArtifactRate: number;
  artifactPct: number;
  epochRejected: boolean;
  sqiGated: boolean;
  artifactWarn: boolean;
  warmupPct: number;
  beatsRemaining: number;
  paradoxFlag: boolean;
  paradoxReason: string;
  canPersistHardware: boolean;
  canRecordTrend: boolean;
  canSaveBaseline: boolean;
}

export interface LensBaselineSnapshot {
  savedAt: number;
  pas: number;
  pip: number;
  pss: number;
  ials: number;
  windowMode: LensWindowMode;
  nBeats: number;
  windowRmssd: number;
}

export interface LensPersistResult {
  persisted: boolean;
  reason?:
    | 'SIMULATING'
    | 'DISCONNECTED'
    | 'SQI_GATED'
    | 'WARMUP'
    | 'STALE'
    | 'FLATLINE'
    | 'INVALID'
    | 'STORAGE_ERROR';
}

export interface LensTrendPoint {
  t: number;
  pas: number;
  pip: number;
  pss: number;
}

export interface LensTrendSummary {
  count: number;
  meanPas: number;
  minPas: number;
  maxPas: number;
  smoothPct: number;
  direction: 'SMOOTHING' | 'STEADY' | 'FRAGMENTING' | 'INSUFFICIENT';
}

export interface LensRingRenderCache {
  count: number;
  classes: Uint8Array;
  /** Signed delta-NN normalized to [-1, 1] by robust 90th-percentile amplitude. */
  normDelta: Float32Array;
  /** Raw signed delta-NN (ms) aligned with slot indices. */
  rawDeltaMs: Float32Array;
  scaleMs: number;
}

export interface LensTrendRenderCache {
  count: number;
  pasSmooth: Float64Array;
  pipSmooth: Float64Array;
  peakY: number;
}

export interface LensAudioParams {
  /** Normalized rhythm fluency: 1 = smooth multi-beat waves, 0 = highly fragmented. */
  fluency: number;
  filterHz: number;
  fifthGain: number;
  octGain: number;
  detuneHz: number;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

const clamp01 = (v: number): number => clamp(v, 0, 1);

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

/**
 * Hardware persistence gate: localStorage baselines may ONLY persist when
 * connected to live physical sensor hardware and NOT simulating.
 */
export function canPersistLensHardware(isConnected?: boolean, isSimulating?: boolean): boolean {
  return isConnected === true && !isSimulating;
}

/**
 * Honest MetricReadout provenance resolver.
 * Simulated, disconnected, or legacy streams are NEVER labeled MEASURED.
 */
export function resolveLensProvenance(
  kind: LensMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean,
  usingLegacy = false
): LensProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  if (usingLegacy) return 'MODEL';
  return canPersistLensHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

/**
 * Slices the trailing `windowMs` duration from an RR interval array safely,
 * ignoring any non-finite or non-positive entries when accumulating duration.
 */
export function sliceWindow(rr: ArrayLike<number>, windowMs: number): number[] {
  const n = rr.length;
  if (n === 0) return [];
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = rr[i];
      if (Number.isFinite(v) && v > 0) out.push(v);
    }
    return out;
  }
  let acc = 0;
  let startIdx = 0;
  for (let i = n - 1; i >= 0; i--) {
    const v = rr[i];
    if (Number.isFinite(v) && v > 0) {
      acc += v;
      if (acc >= windowMs) {
        startIdx = i;
        break;
      }
    }
  }
  const out: number[] = [];
  for (let i = startIdx; i < n; i++) {
    const v = rr[i];
    if (Number.isFinite(v) && v > 0) out.push(v);
  }
  return out;
}

/**
 * Costa, Davis & Goldberger (2017) Heart Rate Fragmentation (HRF) indices.
 * Non-zero delta-NN signs are grouped into monotonic acceleration/deceleration runs;
 * zero (and sub-microsecond floating-point tie) increments are excluded consistently
 * across PIP, IALS, PSS, and PAS so quantization ties never artificially inflate IALS/PSS.
 *
 *  - PIP: % of consecutive non-zero delta-NN transitions that change sign (denominator mNz - 1)
 *  - IALS: 1 / mean monotonic segment length (= numRuns / mNz)
 *  - PSS: % of non-zero delta-NN in short segments (length < 3)
 *  - PAS: % of non-zero delta-NN in alternation segments (maximal stretches of >= 4 length-1 runs)
 */
export function computeHrf(nn: ArrayLike<number>): HrfMetrics {
  const n = nn.length;
  const empty: HrfMetrics = {
    pip: 0,
    ials: 0,
    pss: 0,
    pas: 0,
    nBeats: n,
    nonZeroCount: 0,
    meanRunLength: 0,
    wavefrontOrderPct: 0,
    isFlatline: false,
    classes: [],
    deltaNnTail: [],
    runBreakdown: { len1Pct: 0, len2Pct: 0, len3PlusPct: 0 }
  };
  if (n < 5) return empty;

  const m = n - 1;
  const sign = new Int8Array(m);
  const delta = new Float64Array(m);
  const nzIdx: number[] = [];

  for (let i = 0; i < m; i++) {
    const a = nn[i];
    const b = nn[i + 1];
    const d = Number.isFinite(a) && Number.isFinite(b) ? b - a : 0;
    delta[i] = d;
    const s = d > LENS_TIE_EPS_MS ? 1 : d < -LENS_TIE_EPS_MS ? -1 : 0;
    sign[i] = s;
    if (s !== 0) nzIdx.push(i);
  }

  const mNz = nzIdx.length;
  const tail = Math.min(m, LENS_RING_BEATS);
  const tailStart = m - tail;

  if (mNz < 4) {
    const classes: number[] = [];
    const deltaNnTail: number[] = [];
    for (let i = tailStart; i < m; i++) {
      classes.push(sign[i] > 0 ? SEG_DECEL : sign[i] < 0 ? SEG_ACCEL : SEG_FLAT);
      deltaNnTail.push(delta[i]);
    }
    return {
      ...empty,
      nonZeroCount: mNz,
      isFlatline: n >= LENS_MIN_BEATS && mNz < LENS_MIN_NONZERO_TRANSITIONS,
      classes,
      deltaNnTail
    };
  }

  // Inflection points across consecutive non-zero delta-NN transitions (denominator mNz - 1)
  let inflections = 0;
  for (let i = 1; i < mNz; i++) {
    if (sign[nzIdx[i]] * sign[nzIdx[i - 1]] < 0) inflections++;
  }

  // Monotonic runs over non-zero delta-NN stream
  const runLen: number[] = [];
  const runOfNz = new Int32Array(mNz);
  let start = 0;
  for (let i = 1; i <= mNz; i++) {
    if (i === mNz || sign[nzIdx[i]] !== sign[nzIdx[start]]) {
      const len = i - start;
      const runId = runLen.length;
      for (let k = start; k < i; k++) runOfNz[k] = runId;
      runLen.push(len);
      start = i;
    }
  }

  let len1Count = 0;
  let len2Count = 0;
  let len3PlusCount = 0;
  for (let r = 0; r < runLen.length; r++) {
    const len = runLen[r];
    if (len === 1) len1Count += len;
    else if (len === 2) len2Count += len;
    else len3PlusCount += len;
  }
  const shortCount = len1Count + len2Count;

  // Alternation segments: maximal stretches of >= 4 consecutive length-1 monotonic runs
  const inAlt = new Uint8Array(m);
  let altCount = 0;
  let a = 0;
  while (a < mNz) {
    if (runLen[runOfNz[a]] !== 1) {
      a++;
      continue;
    }
    let b = a;
    while (
      b + 1 < mNz &&
      runLen[runOfNz[b + 1]] === 1 &&
      sign[nzIdx[b + 1]] === -sign[nzIdx[b]]
    ) {
      b++;
    }
    const len = b - a + 1;
    if (len >= 4) {
      for (let k = a; k <= b; k++) inAlt[nzIdx[k]] = 1;
      altCount += len;
    }
    a = b + 1;
  }

  const classes: number[] = [];
  const deltaNnTail: number[] = [];
  for (let i = tailStart; i < m; i++) {
    classes.push(
      inAlt[i] ? SEG_ALT : sign[i] > 0 ? SEG_DECEL : sign[i] < 0 ? SEG_ACCEL : SEG_FLAT
    );
    deltaNnTail.push(delta[i]);
  }

  const pip = clamp((inflections / Math.max(1, mNz - 1)) * 100, 0, 100);
  const ials = runLen.length > 0 ? clamp(runLen.length / mNz, 0, 1) : 0;
  const pss = clamp((shortCount / mNz) * 100, 0, 100);
  const pas = clamp((altCount / mNz) * 100, 0, 100);
  const meanRunLength = ials > 0 ? 1 / ials : 0;
  const wavefrontOrderPct = clamp(((LENS_RANDOM_PIP - pip) / LENS_RANDOM_PIP) * 100, 0, 100);
  const isFlatline = n >= LENS_MIN_BEATS && mNz < LENS_MIN_NONZERO_TRANSITIONS;

  return {
    pip,
    ials,
    pss,
    pas,
    nBeats: n,
    nonZeroCount: mNz,
    meanRunLength,
    wavefrontOrderPct,
    isFlatline,
    classes,
    deltaNnTail,
    runBreakdown: {
      len1Pct: (len1Count / mNz) * 100,
      len2Pct: (len2Count / mNz) * 100,
      len3PlusPct: (len3PlusCount / mNz) * 100
    }
  };
}

/**
 * Full per-beat window pipeline: slices trailing window, runs Kamath Type A/B &
 * bounded linear-spline sanitizer, computes Costa HRF indices and window RMSSD.
 */
export function analyzeLensWindow(
  rawRr: ArrayLike<number>,
  windowMode: LensWindowMode
): LensWindowAnalysis {
  const windowed = sliceWindow(rawRr, LENS_WINDOW_MS[windowMode]);
  const kamath: KamathReconstructionResult = reconstructBeatsKamath(windowed);
  const nn = kamath.nnIntervals;
  const metrics = computeHrf(nn);

  let dsq = 0;
  for (let i = 1; i < nn.length; i++) {
    const d = nn[i] - nn[i - 1];
    dsq += d * d;
  }
  const windowRmssd = nn.length >= 2 ? Math.sqrt(dsq / (nn.length - 1)) : 0;
  const localArtifactRate = windowed.length > 0 ? clamp01(1 - kamath.validEpochPct / 100) : 0;

  return {
    metrics,
    rawWindowBeats: windowed.length,
    typeACount: kamath.typeACount,
    typeBCount: kamath.typeBCount,
    splineRepairedCount: kamath.splineRepairedCount,
    maxConsecutiveEctopic: kamath.maxConsecutiveEctopic,
    pvcCount: kamath.pvcRawIndices.length,
    validEpochPct: kamath.validEpochPct,
    localArtifactRate,
    kamathEpochRejected: kamath.epochRejected,
    windowRmssd
  };
}

/**
 * Detects transitions of a rolling or growing RR interval buffer:
 * - EMPTY: cleared to 0 beats
 * - RESET: abrupt drop in length (disconnect / session reset / simulator preset switch)
 * - NEW_BEAT: growing length or shifted rolling-cap tail
 * - UNCHANGED: identical snapshot across React re-renders
 */
export function detectRrBufferChange(
  prev: RrBufferFingerprint | null,
  next: ArrayLike<number>
): { transition: RrBufferTransition; fingerprint: RrBufferFingerprint | null } {
  const len = next.length;
  if (len === 0) {
    return { transition: 'EMPTY', fingerprint: null };
  }
  const fp: RrBufferFingerprint = {
    length: len,
    head: next[0] ?? 0,
    tail1: next[len - 1] ?? 0,
    tail2: len >= 2 ? (next[len - 2] ?? 0) : 0,
    tail3: len >= 3 ? (next[len - 3] ?? 0) : 0
  };
  if (!prev) {
    return { transition: 'NEW_BEAT', fingerprint: fp };
  }
  if (len < prev.length) {
    return { transition: 'RESET', fingerprint: fp };
  }
  if (
    len > prev.length ||
    fp.tail1 !== prev.tail1 ||
    fp.tail2 !== prev.tail2 ||
    fp.tail3 !== prev.tail3 ||
    fp.head !== prev.head
  ) {
    return { transition: 'NEW_BEAT', fingerprint: fp };
  }
  return { transition: 'UNCHANGED', fingerprint: fp };
}

/**
 * Evaluates warmup readiness, Kamath & global SQI gating (>20% artifact or rejected epoch),
 * Costa 5% interpolation advisory, freshness stall (>8 s), HRF-vs-RMSSD paradox, and
 * recording / hardware-persistence permissions.
 */
export function evaluateLensQuality({
  analysis,
  rawRrCount,
  usingLegacy,
  legacyPas,
  diagnostics,
  sanitizerReport,
  externalEpochRejected = false,
  externalArtifactRate = 0,
  isConnected = false,
  isSimulating = false,
  isFrozen = false,
  lastBeatAtMs = 0,
  nowMs = Date.now()
}: LensQualityParams): LensQualityState {
  const m = analysis.metrics;
  const hasLegacyValue = usingLegacy && typeof legacyPas === 'number' && Number.isFinite(legacyPas);
  const hasSignal = usingLegacy ? hasLegacyValue : rawRrCount > 0 || m.nBeats > 0;
  const isFlatline = !usingLegacy && m.isFlatline;
  const calibrated = usingLegacy
    ? hasLegacyValue
    : m.nBeats >= LENS_MIN_BEATS && !isFlatline;

  const rep = sanitizerReport ?? diagnostics?.sanitizerReport;
  const sanitizerArtifactRate =
    rep && rep.totalRawBeats >= 20 ? clamp01(1 - rep.validEpochPct / 100) : 0;
  const localRate =
    !usingLegacy && analysis.rawWindowBeats >= 20 ? analysis.localArtifactRate : 0;
  const extRate = clamp01(externalArtifactRate);
  const effectiveArtifactRate = usingLegacy
    ? extRate
    : Math.max(extRate, sanitizerArtifactRate, localRate);

  const epochRejected = Boolean(
    externalEpochRejected ||
      rep?.epochRejected ||
      (!usingLegacy && analysis.kamathEpochRejected)
  );
  const sqiGated = epochRejected || effectiveArtifactRate > LENS_ARTIFACT_GATE_RATE;
  const artifactWarn =
    !usingLegacy && !sqiGated && effectiveArtifactRate > LENS_ARTIFACT_WARN_RATE;

  const isStale =
    !usingLegacy &&
    hasSignal &&
    !isFrozen &&
    lastBeatAtMs > 0 &&
    nowMs - lastBeatAtMs > LENS_SIGNAL_STALE_MS;

  const warmupPct = usingLegacy
    ? hasLegacyValue
      ? 100
      : 0
    : clamp((m.nBeats / LENS_MIN_BEATS) * 100, 0, 100);
  const beatsRemaining = usingLegacy ? 0 : Math.max(0, LENS_MIN_BEATS - m.nBeats);

  // Unified HRF-vs-RMSSD paradox detection (strictly suppressed when SQI-gated, flatline, or warming up)
  const highVagalAppearance = analysis.windowRmssd >= 42 || (diagnostics?.hf ?? 0) >= 400;
  const pipCounts =
    Boolean(diagnostics?.sanitizerReport?.irregularRhythmDetected) ||
    !turnsAreBreaths(diagnostics?.meanHr ?? 0, diagnostics?.respRate ?? 0);
  const highFragmentation = m.pas >= 24 || (pipCounts && (m.pip >= 60 || (m.pss >= 78 && m.pip >= 58)));
  const paradoxFlag =
    !usingLegacy &&
    calibrated &&
    !sqiGated &&
    !artifactWarn &&
    !isStale &&
    highVagalAppearance &&
    highFragmentation;
  const paradoxReason = paradoxFlag
    ? `HRF Paradox: Window RMSSD (${analysis.windowRmssd.toFixed(0)} ms) appears elevated while PIP (${m.pip.toFixed(1)}%) / PAS (${m.pas.toFixed(1)}%) indicates erratic sinoatrial fragmentation rather than smooth respiratory vagal modulation.`
    : '';

  const hardwarePersist = canPersistLensHardware(isConnected, isSimulating);
  const canRecordTrend = calibrated && !isFrozen && !sqiGated && !isStale && !isFlatline;
  const canSaveBaseline = calibrated && !sqiGated && !isStale && !isFlatline;

  return {
    hasSignal,
    calibrated,
    isFlatline,
    isStale,
    localArtifactRate: localRate,
    sanitizerArtifactRate,
    effectiveArtifactRate,
    artifactPct: effectiveArtifactRate * 100,
    epochRejected,
    sqiGated,
    artifactWarn,
    warmupPct,
    beatsRemaining,
    paradoxFlag,
    paradoxReason,
    canPersistHardware: hardwarePersist,
    canRecordTrend,
    canSaveBaseline
  };
}

/** Pure status classifier prioritizing signal integrity before PAS threshold bands. */
export function classifyLensStatus(params: {
  hasSignal: boolean;
  calibrated: boolean;
  isFlatline: boolean;
  isStale: boolean;
  sqiGated: boolean;
  artifactWarn: boolean;
  pasValue: number;
  alertGate: number;
}): LensStatusKey {
  const { hasSignal, calibrated, isFlatline, isStale, sqiGated, artifactWarn, pasValue, alertGate } =
    params;
  if (!hasSignal) return 'AWAITING';
  if (isStale) return 'STALE';
  if (isFlatline) return 'FLATLINE';
  if (!calibrated) return 'CAL';
  if (sqiGated) return 'SQI';
  if (artifactWarn) return 'ART';
  if (pasValue < alertGate * 0.6) return 'LOW';
  if (pasValue < alertGate) return 'MID';
  return 'HIGH';
}

function isValidLensBaseline(v: unknown): v is LensBaselineSnapshot {
  if (!v || typeof v !== 'object') return false;
  const b = v as Partial<LensBaselineSnapshot>;
  return (
    Number.isFinite(b.savedAt) &&
    Number.isFinite(b.pas) &&
    b.pas! >= 0 &&
    b.pas! <= 100 &&
    Number.isFinite(b.pip) &&
    b.pip! >= 0 &&
    b.pip! <= 100 &&
    Number.isFinite(b.pss) &&
    b.pss! >= 0 &&
    b.pss! <= 100 &&
    Number.isFinite(b.ials) &&
    b.ials! >= 0 &&
    b.ials! <= 1 &&
    (b.windowMode === '2M' || b.windowMode === '5M' || b.windowMode === 'ALL') &&
    Number.isFinite(b.nBeats) &&
    b.nBeats! >= 0 &&
    Number.isFinite(b.windowRmssd) &&
    b.windowRmssd! >= 0
  );
}

/** Read-only hardware baseline load (never mutates localStorage). */
export function readLensBaseline(storage?: StorageLike): LensBaselineSnapshot | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(LENS_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidLensBaseline(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Real-hardware-only baseline persistence.
 * Strictly blocks writes during simulation, disconnection, warmup, staleness, flatline, or SQI gate.
 */
export function persistLensBaseline(
  snapshot: LensBaselineSnapshot,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated: boolean;
    calibrated: boolean;
    isStale?: boolean;
    isFlatline?: boolean;
    storage?: StorageLike;
  }
): LensPersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };
  if (opts.isStale) return { persisted: false, reason: 'STALE' };
  if (opts.isFlatline) return { persisted: false, reason: 'FLATLINE' };
  if (!opts.calibrated) return { persisted: false, reason: 'WARMUP' };
  if (!isValidLensBaseline(snapshot)) return { persisted: false, reason: 'INVALID' };

  const store = resolveStorage(opts.storage);
  if (!store) return { persisted: false, reason: 'STORAGE_ERROR' };
  try {
    store.setItem(LENS_BASELINE_STORAGE_KEY, JSON.stringify(snapshot));
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

export function clearLensBaseline(storage?: StorageLike): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    if (store.removeItem) {
      store.removeItem(LENS_BASELINE_STORAGE_KEY);
    } else {
      store.setItem(LENS_BASELINE_STORAGE_KEY, '');
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Per-beat cached render preparation for the 60 fps radial fragmentation ring.
 * Normalizes signed delta-NN against a robust 90th-percentile scale so zero
 * sorting or array allocations happen inside the rAF draw loop.
 */
export function prepareLensRingCache(metrics: HrfMetrics): LensRingRenderCache {
  const count = Math.min(metrics.classes.length, LENS_RING_BEATS);
  if (count === 0) {
    return {
      count: 0,
      classes: new Uint8Array(0),
      normDelta: new Float32Array(0),
      rawDeltaMs: new Float32Array(0),
      scaleMs: 40
    };
  }

  const classes = new Uint8Array(count);
  const rawDeltaMs = new Float32Array(count);
  const absDeltas: number[] = [];

  for (let i = 0; i < count; i++) {
    classes[i] = metrics.classes[i] ?? SEG_FLAT;
    const d = metrics.deltaNnTail[i] ?? 0;
    const safeD = Number.isFinite(d) ? d : 0;
    rawDeltaMs[i] = safeD;
    const ad = Math.abs(safeD);
    if (ad > 0) absDeltas.push(ad);
  }

  let scaleMs = 40;
  if (absDeltas.length > 0) {
    absDeltas.sort((a, b) => a - b);
    const p90 = absDeltas[Math.min(absDeltas.length - 1, Math.floor(absDeltas.length * 0.9))];
    scaleMs = Math.max(18, Math.min(180, p90));
  }

  const normDelta = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    normDelta[i] = clamp(rawDeltaMs[i] / scaleMs, -1, 1);
  }

  return { count, classes, normDelta, rawDeltaMs, scaleMs };
}

/**
 * Precomputes Gaussian-smoothed PAS & PIP curves and dynamic Y peak outside
 * the 60 fps canvas loop (visual-only smoothing; DSP telemetry remains raw).
 */
export function prepareLensTrendCache(
  points: readonly LensTrendPoint[],
  alertGate: number,
  baselinePas: number | null
): LensTrendRenderCache {
  const n = points.length;
  if (n === 0) {
    return {
      count: 0,
      pasSmooth: new Float64Array(0),
      pipSmooth: new Float64Array(0),
      peakY: Math.max(80, alertGate + 10)
    };
  }

  const rawPas = new Float64Array(n);
  const rawPip = new Float64Array(n);
  let peakY = Math.max(80, alertGate + 10, baselinePas !== null ? baselinePas + 10 : 80);

  for (let i = 0; i < n; i++) {
    const p = clamp(points[i].pas, 0, 100);
    const q = clamp(points[i].pip, 0, 100);
    rawPas[i] = p;
    rawPip[i] = q;
    if (p > peakY) peakY = p;
    if (q > peakY) peakY = q;
  }

  const pasSmooth = n >= 4 ? smoothGaussian1D(rawPas, 0.9) : rawPas;
  const pipSmooth = n >= 4 ? smoothGaussian1D(rawPip, 0.9) : rawPip;
  const ceiling = Math.min(100, Math.ceil(peakY / 10) * 10);

  return {
    count: n,
    pasSmooth,
    pipSmooth,
    peakY: Math.max(80, ceiling)
  };
}

/** Summarizes recent PAS trajectory to indicate whether rhythm is smoothing or fragmenting. */
export function summarizeLensTrend(
  points: readonly LensTrendPoint[],
  alertGate: number
): LensTrendSummary {
  const n = points.length;
  if (n === 0) {
    return {
      count: 0,
      meanPas: 0,
      minPas: 0,
      maxPas: 0,
      smoothPct: 0,
      direction: 'INSUFFICIENT'
    };
  }

  let minPas = Infinity;
  let maxPas = -Infinity;
  let sum = 0;
  let smooth = 0;
  const smoothCut = alertGate * 0.6;

  for (let i = 0; i < n; i++) {
    const v = clamp(points[i].pas, 0, 100);
    if (v < minPas) minPas = v;
    if (v > maxPas) maxPas = v;
    sum += v;
    if (v < smoothCut) smooth++;
  }

  let direction: LensTrendSummary['direction'] = 'INSUFFICIENT';
  if (n >= 8) {
    const half = Math.min(12, Math.floor(n / 2));
    let recent = 0;
    let prior = 0;
    for (let i = 0; i < half; i++) {
      recent += clamp(points[n - 1 - i].pas, 0, 100);
      prior += clamp(points[n - 1 - half - i].pas, 0, 100);
    }
    const delta = recent / half - prior / half;
    direction = delta <= -3.0 ? 'SMOOTHING' : delta >= 3.0 ? 'FRAGMENTING' : 'STEADY';
  }

  return {
    count: n,
    meanPas: sum / n,
    minPas,
    maxPas,
    smoothPct: Math.round((smooth / n) * 100),
    direction
  };
}

/**
 * Pure acoustic parameter mapping for the opt-in HRF Fluency Mirror.
 * Low fragmentation (low PAS and PIP well below the 66.7% white-noise ceiling) opens
 * a warm low-pass filter and consonant perfect-fifth / octave bloom; elevated
 * fragmentation narrows overtones smoothly without harshness.
 */
export function computeLensAudioParams(
  pas: number,
  pip: number,
  ready: boolean
): LensAudioParams {
  if (!ready || !Number.isFinite(pas) || !Number.isFinite(pip)) {
    return {
      fluency: 0.35,
      filterHz: 340,
      fifthGain: 0.08,
      octGain: 0.018,
      detuneHz: 0.25
    };
  }
  // PAS 0% -> 1.0 (smooth), PAS 45%+ -> 0.0 (choppy alternation)
  const pasFluency = clamp01((45 - pas) / 45);
  // PIP 30% -> 1.0 (long multi-beat waves), PIP 66.7% (white-noise limit) -> 0.0
  const pipFluency = clamp01((LENS_RANDOM_PIP - pip) / (LENS_RANDOM_PIP - 30));
  const fluency = clamp01(0.6 * pasFluency + 0.4 * pipFluency);

  return {
    fluency,
    filterHz: 260 + 480 * fluency,
    fifthGain: 0.04 + 0.28 * fluency,
    octGain: 0.008 + 0.12 * Math.pow(fluency, 1.5),
    detuneHz: (1 - fluency) * 1.15
  };
}

/** Builds a clean RFC-4180 CSV export of the current HRF summary and session trend. */
export function buildLensCsv(
  points: readonly LensTrendPoint[],
  analysis: LensWindowAnalysis,
  windowMode: LensWindowMode
): string {
  const m = analysis.metrics;
  const header = [
    `# Heart Rate Fragmentation (Costa 2017) Export`,
    `# Window=${windowMode},CleanNN=${m.nBeats},PAS=${m.pas.toFixed(2)}%,PIP=${m.pip.toFixed(2)}%,PSS=${m.pss.toFixed(2)}%,IALS=${m.ials.toFixed(3)},WindowRMSSD=${analysis.windowRmssd.toFixed(1)}ms,KamathValidPct=${analysis.validEpochPct.toFixed(1)}%`,
    'timestamp_iso,pas_pct,pip_pct,pss_pct'
  ];
  const nFin = (v: number, d: number) => (Number.isFinite(v) ? v.toFixed(d) : '');
  const rows = points.map(pt => {
    const iso =
      Number.isFinite(pt.t) && pt.t >= -8.64e15 && pt.t <= 8.64e15
        ? new Date(pt.t).toISOString()
        : '';
    return `${iso},${nFin(pt.pas, 2)},${nFin(pt.pip, 2)},${nFin(pt.pss, 2)}`;
  });
  return [...header, ...rows].join('\n');
}
