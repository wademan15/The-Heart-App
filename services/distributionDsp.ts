/**
 * Pure DSP, quality-gating, provenance, per-beat render caching, and
 * hardware-gated persistence helpers for the RR Distribution & Baevsky Stress module.
 *
 * Dependency-free (type-only imports) so it runs identically in Vite,
 * TypeScript typecheck, and Node `--experimental-strip-types` unit tests.
 */

import type { BaevskyMetrics, SanitizerReport } from '../types';
import type { DistributionStats, DistributionWindow } from './distributionTopology';

export const DISTRIBUTION_MIN_BEATS = 20;
export const DISTRIBUTION_GEOMETRIC_MIN_MINUTES = 5;
export const DISTRIBUTION_ARTIFACT_GATE_RATE = 0.2;
export const DISTRIBUTION_SIGNAL_STALE_MS = 8000;
export const DISTRIBUTION_BASELINE_STORAGE_KEY = 'heart.distribution.baseline.v1';

export type DistributionLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type DistributionProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type DistributionMetricKind = 'DIRECT' | 'MODEL' | 'EXPLORATORY';
export type SiMode = 'classic' | 'robust';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface DistributionBaselineSnapshot {
  savedAt: number;
  binWidth: number;
  kde: { x: number; density: number }[];
  moMs: number;
  si: number;
  robustSi: number;
  widthMs: number;
}

export interface PersistResult {
  persisted: boolean;
  reason?: 'SIMULATING' | 'DISCONNECTED' | 'SQI_GATED' | 'WARMUP' | 'STALE' | 'INVALID' | 'STORAGE_ERROR';
}

export interface RrBufferFingerprint {
  length: number;
  head: number;
  tail1: number;
  tail2: number;
  tail3: number;
}

export type RrBufferTransition = 'EMPTY' | 'RESET' | 'NEW_BEAT' | 'UNCHANGED';

export interface DistributionQualityParams {
  stats: DistributionStats;
  rawRr: ArrayLike<number>;
  windowSel: DistributionWindow;
  sanitizerReport?: SanitizerReport;
  externalEpochRejected?: boolean;
  externalArtifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen?: boolean;
  lastBeatAtMs?: number;
  nowMs?: number;
}

export interface DistributionQualityState {
  hasSignal: boolean;
  hasData: boolean;
  geometricValid: boolean;
  rawWindowCount: number;
  localArtifactRate: number;
  sanitizerArtifactRate: number;
  effectiveArtifactRate: number;
  epochRejected: boolean;
  sqiGated: boolean;
  isStale: boolean;
  warmupBeatsPct: number;
  warmupGeometricPct: number;
  canPersistHardware: boolean;
  canRecordTrend: boolean;
  canSaveBaseline: boolean;
}

export interface DistributionRenderCache {
  hasData: boolean;
  kdeX: Float32Array;
  kdePct: Float32Array;
  binCenters: Float32Array;
  binPcts: Float32Array;
  baseKdeX: Float32Array;
  baseKdePct: Float32Array;
  outliers: Float32Array;
  targetMinX: number;
  targetMaxX: number;
  peakVal: number;
  targetMoMs: number;
  modalBinIdx: number;
}

export interface DistributionEnrichment {
  shannonEntropyBits: number | null;
  evennessPct: number | null;
  occupiedBins: number;
  relativeBandwidthPct: number | null;
  isFlatline: boolean;
}

export interface BaselineDelta {
  moMs: number;
  si: number;
  widthMs: number;
  widthPct: number | null;
}

export interface DistributionTrendPoint {
  t: number;
  si: number;
  robustSi: number;
}

export interface DistributionTrendSummary {
  count: number;
  minSi: number;
  meanSi: number;
  maxSi: number;
  calmPct: number;
  direction: 'WIDENING' | 'STEADY' | 'TIGHTENING' | 'INSUFFICIENT';
}

export interface DistributionAudioParams {
  openness: number;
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
 * connected to real sensor hardware and NOT simulating.
 */
export function canPersistHardware(isConnected?: boolean, isSimulating?: boolean): boolean {
  return isConnected === true && !isSimulating;
}

/**
 * Honest MetricReadout provenance resolver.
 * Simulated or disconnected streams are NEVER labeled MEASURED.
 */
export function resolveDistributionProvenance(
  kind: DistributionMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean
): DistributionProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  return canPersistHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

/** Canonical Baevsky SI zone classification (Baevsky & Chernikova 2017). */
export function classifyBaevskyZone(si: number, hasData: boolean): BaevskyMetrics['zone'] {
  if (!hasData || !(si > 0)) return 'READY'; // no spread at all is a stuck signal, not an athlete
  if (si > 150) return 'STRESS';
  if (si > 100) return 'LOAD';
  if (si < 50) return 'ATHLETE';
  return 'READY';
}

/**
 * Counts plausible raw RR intervals falling inside the selected time window
 * so local in-window artifact rate is exact.
 */
export function countPlausibleInWindow(rawRr: ArrayLike<number>, win: DistributionWindow): number {
  const plausible: number[] = [];
  for (let i = 0; i < rawRr.length; i++) {
    const r = rawRr[i];
    if (Number.isFinite(r) && r >= 150 && r <= 4000) plausible.push(r);
  }
  if (plausible.length === 0 || win === 'all') return plausible.length;
  const targetMs = win * 60000;
  let acc = 0;
  let count = 0;
  for (let i = plausible.length - 1; i >= 0; i--) {
    acc += plausible[i];
    count++;
    if (acc >= targetMs) break;
  }
  return count;
}

/**
 * Detects transitions of a rolling or growing RR interval array:
 * - EMPTY: cleared to 0 beats
 * - RESET: abrupt drop in length (session reset / disconnect / preset change)
 * - NEW_BEAT: growing length or shifted rolling-cap tail
 * - UNCHANGED: identical snapshot on re-render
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
 * Evaluates warmup readiness, SQI protection (>20% artifact rate or rejected epoch),
 * signal freshness (>8 s stall), and recording / persistence permissions.
 */
export function evaluateDistributionQuality({
  stats,
  rawRr,
  windowSel,
  sanitizerReport,
  externalEpochRejected = false,
  externalArtifactRate = 0,
  isConnected = false,
  isSimulating = false,
  isFrozen = false,
  lastBeatAtMs = 0,
  nowMs = Date.now()
}: DistributionQualityParams): DistributionQualityState {
  const rawWindowCount = countPlausibleInWindow(rawRr, windowSel);
  const hasSignal = rawRr.length > 0 || stats.sampleCount > 0;
  const hasData = stats.bins.length > 0 && stats.sampleCount >= DISTRIBUTION_MIN_BEATS;
  const geometricValid = hasData && stats.geometricValid;

  const localArtifactRate =
    rawWindowCount >= DISTRIBUTION_MIN_BEATS
      ? clamp01(stats.corrections / rawWindowCount)
      : 0;

  const sanitizerArtifactRate =
    sanitizerReport && sanitizerReport.totalRawBeats >= DISTRIBUTION_MIN_BEATS
      ? clamp01(1 - sanitizerReport.validEpochPct / 100)
      : 0;

  const extRate = clamp01(externalArtifactRate);
  const effectiveArtifactRate = Math.max(extRate, sanitizerArtifactRate, localArtifactRate);

  const epochRejected = Boolean(externalEpochRejected || sanitizerReport?.epochRejected);
  const sqiGated = epochRejected || effectiveArtifactRate > DISTRIBUTION_ARTIFACT_GATE_RATE;

  const isStale =
    hasSignal &&
    !isFrozen &&
    lastBeatAtMs > 0 &&
    nowMs - lastBeatAtMs > DISTRIBUTION_SIGNAL_STALE_MS;

  const warmupBeatsPct = Math.min(100, (stats.sampleCount / DISTRIBUTION_MIN_BEATS) * 100);
  const warmupGeometricPct = Math.min(100, (stats.durationMin / DISTRIBUTION_GEOMETRIC_MIN_MINUTES) * 100);

  const hardwarePersist = canPersistHardware(isConnected, isSimulating);
  const canRecordTrend = hasData && !isFrozen && !sqiGated && !isStale;
  const canSaveBaseline = hasData && !sqiGated && !isStale;

  return {
    hasSignal,
    hasData,
    geometricValid,
    rawWindowCount,
    localArtifactRate,
    sanitizerArtifactRate,
    effectiveArtifactRate,
    epochRejected,
    sqiGated,
    isStale,
    warmupBeatsPct,
    warmupGeometricPct,
    canPersistHardware: hardwarePersist,
    canRecordTrend,
    canSaveBaseline
  };
}

function isValidBaselineSnapshot(v: unknown): v is DistributionBaselineSnapshot {
  if (!v || typeof v !== 'object') return false;
  const b = v as Partial<DistributionBaselineSnapshot>;
  if (
    !Number.isFinite(b.savedAt) ||
    !Number.isFinite(b.binWidth) ||
    !(b.binWidth! > 0) ||
    !Number.isFinite(b.moMs) ||
    !(b.moMs! > 0) ||
    !Number.isFinite(b.si) ||
    !Number.isFinite(b.robustSi) ||
    !Number.isFinite(b.widthMs) ||
    b.widthMs! < 0 ||
    !Array.isArray(b.kde) ||
    b.kde.length < 2
  ) {
    return false;
  }
  for (let i = 0; i < b.kde.length; i++) {
    const pt = b.kde[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.density) || pt.density < 0) {
      return false;
    }
  }
  return true;
}

/** Read-only hardware baseline load (never mutates storage). */
export function readDistributionBaseline(storage?: StorageLike): DistributionBaselineSnapshot | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(DISTRIBUTION_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidBaselineSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Real-hardware-only baseline persistence.
 * Strictly blocks writes during simulation, disconnection, warmup, staleness, or active SQI gate.
 */
export function persistHardwareBaseline(
  snapshot: DistributionBaselineSnapshot,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated: boolean;
    hasData: boolean;
    isStale?: boolean;
    storage?: StorageLike;
  }
): PersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };
  if (opts.isStale) return { persisted: false, reason: 'STALE' };
  if (!opts.hasData) return { persisted: false, reason: 'WARMUP' };
  if (!isValidBaselineSnapshot(snapshot)) return { persisted: false, reason: 'INVALID' };

  const store = resolveStorage(opts.storage);
  if (!store) return { persisted: false, reason: 'STORAGE_ERROR' };
  try {
    store.setItem(DISTRIBUTION_BASELINE_STORAGE_KEY, JSON.stringify(snapshot));
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

export function clearHardwareBaseline(storage?: StorageLike): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    if (store.removeItem) {
      store.removeItem(DISTRIBUTION_BASELINE_STORAGE_KEY);
    } else {
      store.setItem(DISTRIBUTION_BASELINE_STORAGE_KEY, '');
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Per-beat cached render preparation for the 60 fps histogram + KDE + TINN + baseline canvas.
 * Eliminates all per-frame array allocations, filtering, and mapping inside the rAF loop.
 */
export function prepareDistributionRenderData(
  stats: DistributionStats,
  binWidth: number,
  baseline: DistributionBaselineSnapshot | null
): DistributionRenderCache {
  const nBins = stats.bins.length;
  const nKde = stats.kde.length;
  if (nBins === 0 || nKde === 0) {
    return {
      hasData: false,
      kdeX: new Float32Array(0),
      kdePct: new Float32Array(0),
      binCenters: new Float32Array(0),
      binPcts: new Float32Array(0),
      baseKdeX: new Float32Array(0),
      baseKdePct: new Float32Array(0),
      outliers: new Float32Array(0),
      targetMinX: 600,
      targetMaxX: 1100,
      peakVal: 5,
      targetMoMs: 850,
      modalBinIdx: -1
    };
  }

  const bw = Math.max(1, binWidth);
  const kdeX = new Float32Array(nKde);
  const kdePct = new Float32Array(nKde);
  let peakVal = 5;

  for (let i = 0; i < nKde; i++) {
    kdeX[i] = stats.kde[i].x;
    const pct = Math.max(0, stats.kde[i].density * bw * 100);
    kdePct[i] = pct;
    if (pct > peakVal) peakVal = pct;
  }

  const binCenters = new Float32Array(nBins);
  const binPcts = new Float32Array(nBins);
  for (let i = 0; i < nBins; i++) {
    binCenters[i] = stats.bins[i].center;
    const pct = Math.max(0, stats.bins[i].pct);
    binPcts[i] = pct;
    if (pct > peakVal) peakVal = pct;
  }

  let targetMinX = stats.minX;
  let targetMaxX = stats.maxX;

  let baseKdeX = new Float32Array(0);
  let baseKdePct = new Float32Array(0);
  if (baseline && baseline.kde.length > 1) {
    const nb = baseline.kde.length;
    baseKdeX = new Float32Array(nb);
    baseKdePct = new Float32Array(nb);
    for (let i = 0; i < nb; i++) {
      const bx = baseline.kde[i].x;
      const bp = Math.max(0, baseline.kde[i].density * bw * 100);
      baseKdeX[i] = bx;
      baseKdePct[i] = bp;
      if (bp > peakVal) peakVal = bp;
      if (bp > 0.2) {
        if (bx < targetMinX) targetMinX = bx;
        if (bx > targetMaxX) targetMaxX = bx;
      }
    }
  }

  // Pre-extract outlier beats outside [p025, p975] for zero-scan rug plotting
  let outCount = 0;
  for (let i = 0; i < stats.rr.length; i++) {
    const r = stats.rr[i];
    if (r < stats.p025 || r > stats.p975) outCount++;
  }
  const outliers = new Float32Array(outCount);
  let oi = 0;
  for (let i = 0; i < stats.rr.length; i++) {
    const r = stats.rr[i];
    if (r < stats.p025 || r > stats.p975) outliers[oi++] = r;
  }

  const modalBinIdx =
    stats.modalBinIdx >= 0 && stats.modalBinIdx < nBins ? stats.modalBinIdx : 0;

  return {
    hasData: true,
    kdeX,
    kdePct,
    binCenters,
    binPcts,
    baseKdeX,
    baseKdePct,
    outliers,
    targetMinX,
    targetMaxX,
    peakVal,
    targetMoMs: stats.baevsky.mo * 1000,
    modalBinIdx
  };
}

/**
 * Enriched topology metrics derived from the active RR distribution:
 * - Shannon bin entropy (bits) & normalized evenness (%)
 * - Heart-rate-normalized 95% adaptive bandwidth (% of modal RR)
 * - Flatline rigidity detector
 */
export function computeDistributionEnrichment(stats: DistributionStats): DistributionEnrichment {
  if (stats.bins.length === 0 || stats.sampleCount < DISTRIBUTION_MIN_BEATS) {
    return {
      shannonEntropyBits: null,
      evennessPct: null,
      occupiedBins: 0,
      relativeBandwidthPct: null,
      isFlatline: false
    };
  }

  let h = 0;
  let occupiedBins = 0;
  for (let i = 0; i < stats.bins.length; i++) {
    const count = stats.bins[i].count;
    if (count > 0) {
      occupiedBins++;
      const p = count / stats.sampleCount;
      h -= p * Math.log2(p);
    }
  }

  const evennessPct =
    occupiedBins > 1 ? clamp((h / Math.log2(occupiedBins)) * 100, 0, 100) : 0;

  const moMs = stats.baevsky.mo * 1000;
  const relativeBandwidthPct =
    moMs > 0 && Number.isFinite(stats.robustRangeMs)
      ? Math.max(0, (stats.robustRangeMs / moMs) * 100)
      : null;

  const isFlatline = stats.baevsky.mxdm <= 1e-6 || stats.std < 1e-3;

  return {
    shannonEntropyBits: h,
    evennessPct,
    occupiedBins,
    relativeBandwidthPct,
    isFlatline
  };
}

/** Computes signed deltas between live distribution stats and an active baseline snapshot. */
export function computeBaselineDelta(
  stats: DistributionStats,
  baseline: DistributionBaselineSnapshot | null,
  siMode: SiMode
): BaselineDelta | null {
  if (!baseline || stats.bins.length === 0 || stats.sampleCount < DISTRIBUTION_MIN_BEATS) {
    return null;
  }
  const liveMo = stats.baevsky.mo * 1000;
  const liveSi = siMode === 'robust' ? stats.robustSi : stats.baevsky.si;
  const baseSi = siMode === 'robust' ? baseline.robustSi : baseline.si;
  const widthDelta = stats.robustRangeMs - baseline.widthMs;
  const widthPct =
    baseline.widthMs > 1 ? Math.round((widthDelta / baseline.widthMs) * 100) : null;

  return {
    moMs: Math.round(liveMo - baseline.moMs),
    si: Math.round(liveSi - baseSi),
    widthMs: Math.round(widthDelta),
    widthPct
  };
}

/** Summarizes session SI trajectory and detects recent relaxation (widening) vs tension (tightening). */
export function summarizeTrend(
  points: readonly DistributionTrendPoint[],
  siMode: SiMode
): DistributionTrendSummary {
  const n = points.length;
  if (n === 0) {
    return {
      count: 0,
      minSi: 0,
      meanSi: 0,
      maxSi: 0,
      calmPct: 0,
      direction: 'INSUFFICIENT'
    };
  }

  let minSi = Infinity;
  let maxSi = -Infinity;
  let sum = 0;
  let calm = 0;
  const vals = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const raw = siMode === 'robust' ? points[i].robustSi : points[i].si;
    const v = Number.isFinite(raw) ? Math.min(999, Math.max(0, raw)) : 0;
    vals[i] = v;
    if (v < minSi) minSi = v;
    if (v > maxSi) maxSi = v;
    sum += v;
    if (v <= 100) calm++;
  }

  let direction: DistributionTrendSummary['direction'] = 'INSUFFICIENT';
  if (n >= 12) {
    const recentLen = Math.min(20, Math.floor(n / 2));
    let recentSum = 0;
    let prevSum = 0;
    for (let i = 0; i < recentLen; i++) {
      recentSum += vals[n - 1 - i];
      prevSum += vals[n - 1 - recentLen - i];
    }
    const diff = recentSum / recentLen - prevSum / recentLen;
    // Lower SI = wider, calmer distribution
    direction = diff <= -8 ? 'WIDENING' : diff >= 8 ? 'TIGHTENING' : 'STEADY';
  }

  return {
    count: n,
    minSi: Math.round(minSi),
    meanSi: Math.round(sum / n),
    maxSi: Math.round(maxSi),
    calmPct: Math.round((calm / n) * 100),
    direction
  };
}

/**
 * Pure acoustic parameter mapping for the opt-in Distribution Harmonic Mirror.
 * Lower Baevsky SI & wider 95% RR spread open the harmonic fifth, octave, and low-pass warmth;
 * high SI (rigid narrow peak) narrows timbre toward a calm single-tone focus.
 */
export function computeDistributionAudioParams(
  si: number,
  robustRangeMs: number,
  ready: boolean
): DistributionAudioParams {
  if (!ready || !Number.isFinite(si) || !Number.isFinite(robustRangeMs)) {
    return {
      openness: 0.25,
      filterHz: 320,
      fifthGain: 0.08,
      octGain: 0.02,
      detuneHz: 0.35
    };
  }
  // SI 35 -> 1.0 (very open/relaxed), SI 220 -> 0.0 (tight/stressed)
  const siCalm = clamp01((220 - si) / 185);
  // 95% RR width 60 ms -> 0.0, 320 ms -> 1.0
  const widthOpen = clamp01((robustRangeMs - 60) / 260);
  const openness = clamp01(0.65 * siCalm + 0.35 * widthOpen);

  return {
    openness,
    filterHz: 250 + 490 * openness,
    fifthGain: 0.04 + 0.29 * openness,
    octGain: 0.008 + 0.13 * Math.pow(openness, 1.5),
    detuneHz: (1 - openness) * 1.4
  };
}
