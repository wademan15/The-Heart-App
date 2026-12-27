/**
 * Pure, dependency-free DSP and physiological validation helpers for VagalAgeModule.
 *
 * Key guarantees:
 * - Beat-level ectopic filtering (5-beat rolling median, +/-20% tolerance) with gap-safe RMSSD.
 * - True HR stationarity via linear drift (bpm across window) instead of beat-to-beat CV,
 *   so high-HRV individuals with strong resting RSA are never penalized as "still settling".
 * - Strict real-hardware-only and SQI persistence gating.
 * - Precomputed chart geometry caches (cohort norm splines, O(N) 7-day trend, 60 s live window)
 *   so the 60 fps canvas draw loop performs zero heavy per-frame recomputation.
 */

import { earlyBeats, inSmoothSwing } from './beatSwing.ts';
import { evaluateRhythmSmoothness } from './rhythmSmoothness.ts';

export interface TimestampedBeat {
  t: number;
  rr: number;
}

export interface CaptureBeatMetrics {
  rmssd: number;
  lnRmssd: number;
  sdnn: number;
  meanHr: number;
  hrCv: number;
  /** Absolute linear HR drift from start to end of window (bpm), without the swing of the breath. */
  hrDriftBpm: number;
  validCount: number;
  totalCount: number;
  validFrac: number;
  pairCount: number;
  pas?: number;
}

export interface ExtractRrResult {
  beats: number[];
  reset: boolean;
}

export type PersistenceDenyReason = 'OK' | 'SIMULATING' | 'DISCONNECTED' | 'NO_SIGNAL' | 'NOISY_SQI';

export interface PersistenceGuardResult {
  allowed: boolean;
  reason: PersistenceDenyReason;
}

export type ReadinessCode = 'NO_SIGNAL' | 'WARMING_UP' | 'NOISY' | 'SETTLING' | 'PACED' | 'READY';

export interface VagalReadinessState {
  ready: boolean;
  code: ReadinessCode;
  signalNoisy: boolean;
  hrCv: number;
  hrDriftBpm: number;
  count: number;
  validPct: number;
  warmupSec: number;
  warmupProgress: number; // 0..1
}

export interface RollingWindowPoint {
  t: number;
  rmssd: number;
  lnRmssd: number;
  hr: number;
}

export interface TrendLogEntryLike {
  timestamp: number;
  lnRmssd: number;
}

export interface TrendPoint {
  timestamp: number;
  lnRmssd: number;
  rollingMeanLn: number;
}

export interface CohortCurveCache {
  ages: Float32Array;
  medianLn: Float32Array;
  p10Ln: Float32Array;
  p25Ln: Float32Array;
  p75Ln: Float32Array;
  p90Ln: Float32Array;
}

export const VAGAL_WARMUP_SEC = 30;
export const VAGAL_MIN_READY_BEATS = 15;
export const VAGAL_MIN_CAPTURE_BEATS = 12;
export const VAGAL_MAX_ARTIFACT_RATE = 0.2;
export const VAGAL_MIN_VALID_FRAC = 0.8;
export const VAGAL_MAX_HR_DRIFT_BPM = 5.0;

export function median(arr: readonly number[]): number {
  const n = arr.length;
  if (n === 0) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  const m = Math.floor(n / 2);
  return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function coefficientOfVariation(arr: readonly number[]): number {
  const n = arr.length;
  if (n < 2) return 1;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += arr[i];
  const mean = sum / n;
  if (!(mean > 0)) return 1;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = arr[i] - mean;
    sq += d * d;
  }
  const sd = Math.sqrt(sq / (n - 1));
  return sd / mean;
}

/**
 * How far the heart rate drifts (bpm) from the first beat to the last: the slope of a straight line
 * fitted through all beats, with less weight towards both ends. A plain fit takes a slow breath for
 * a drift: three steady breaths in the window tilt it by up to a third of their swing, up or down
 * with the moment it is read. The tapered one leaves them out and still reads a real ramp exactly.
 */
export function computeLinearHrDriftBpm(hrs: readonly number[]): number {
  const n = hrs.length;
  if (n < 4) return 0;
  const weight = (i: number) => Math.sin((Math.PI * (i + 1)) / (n + 1));
  const meanX = (n - 1) / 2;
  let sumW = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumW += weight(i);
    sumY += weight(i) * hrs[i];
  }
  const meanY = sumY / sumW;

  let cov = 0;
  let varX = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    cov += weight(i) * dx * (hrs[i] - meanY);
    varX += weight(i) * dx * dx;
  }
  if (!(varX > 0)) return 0;
  const slopePerBeat = cov / varX;
  return Math.abs(slopePerBeat * (n - 1));
}

/**
 * Incrementally extracts only newly arrived RR intervals from a rolling or growing
 * `rrIntervals` array, detecting empty resets and abrupt stream switches.
 */
export function extractNewRrBeats(
  prev: readonly number[],
  cur: readonly number[],
  maxBatch = 12
): ExtractRrResult {
  if (!cur || cur.length === 0) {
    return { beats: [], reset: prev.length > 0 };
  }
  if (cur === prev) {
    return { beats: [], reset: false };
  }

  let newCount = 0;
  let reset = false;

  if (prev.length === 0) {
    newCount = Math.min(cur.length, 3);
  } else if (
    cur.length > prev.length &&
    cur[prev.length - 1] === prev[prev.length - 1] &&
    (prev.length < 2 || cur[prev.length - 2] === prev[prev.length - 2])
  ) {
    newCount = cur.length - prev.length;
  } else if (cur.length < prev.length - 5) {
    reset = true;
    newCount = Math.min(cur.length, 3);
  } else {
    const k = Math.min(4, prev.length, cur.length);
    const tailStart = prev.length - k;
    let found = -1;
    for (let j = cur.length - 1; j >= k - 1; j--) {
      let ok = true;
      for (let m = 0; m < k; m++) {
        if (cur[j - (k - 1) + m] !== prev[tailStart + m]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        found = j;
        break;
      }
    }
    if (found >= 0) {
      newCount = cur.length - 1 - found;
    } else {
      // No tail overlap: treat as fresh/restarted stream
      reset = true;
      newCount = Math.min(cur.length, 3);
    }
  }

  newCount = Math.min(Math.max(0, newCount), maxBatch);
  if (newCount <= 0) {
    return { beats: [], reset };
  }

  const beats: number[] = [];
  const start = cur.length - newCount;
  for (let i = start; i < cur.length; i++) {
    const v = cur[i];
    if (Number.isFinite(v) && v > 0) beats.push(v);
  }
  return { beats, reset };
}

/**
 * Ectopic-filtered beat-level RMSSD, SDNN, mean HR, HR CV, and linear HR drift
 * computed directly from raw RR intervals captured inside a target window.
 */
export function analyzeCapturedBeats(rawRrs: readonly number[]): CaptureBeatMetrics | null {
  const totalCount = rawRrs.length;
  if (totalCount < 8) return null;

  const phys: number[] = [];
  for (let i = 0; i < totalCount; i++) {
    const r = rawRrs[i];
    if (Number.isFinite(r) && r >= 300 && r <= 2000) phys.push(r);
  }
  if (phys.length < 8) return null;

  // Local 5-beat rolling median ectopic rejection (> 20% deviation from local median)
  const cleanIdx: number[] = [];
  const clean: number[] = [];
  const early = earlyBeats(phys);
  for (let i = 0; i < phys.length; i++) {
    if (early[i]) continue;
    const w0 = Math.max(0, Math.min(Math.max(0, phys.length - 5), i - 2));
    const w1 = Math.min(phys.length, w0 + 5);
    const locMed = median(phys.slice(w0, w1));
    if (locMed > 0 && (Math.abs(phys[i] - locMed) / locMed <= 0.2 || inSmoothSwing(phys, i, locMed))) {
      clean.push(phys[i]);
      cleanIdx.push(i);
    }
  }
  if (clean.length < 8) return null;

  let sqDiffSum = 0;
  let pairCount = 0;
  let rrSum = 0;
  const hrs: number[] = new Array(clean.length);
  for (let i = 0; i < clean.length; i++) {
    const rr = clean[i];
    rrSum += rr;
    hrs[i] = 60000 / rr;
    if (i > 0 && cleanIdx[i] === cleanIdx[i - 1] + 1) {
      const d = rr - clean[i - 1];
      sqDiffSum += d * d;
      pairCount++;
    }
  }
  if (pairCount < 5) return null;

  const rmssd = Math.sqrt(sqDiffSum / pairCount);
  const meanRr = rrSum / clean.length;
  let rrVarSum = 0;
  for (let i = 0; i < clean.length; i++) {
    const d = clean[i] - meanRr;
    rrVarSum += d * d;
  }
  const sdnn = Math.sqrt(rrVarSum / Math.max(1, clean.length - 1));

  let hrSum = 0;
  for (let i = 0; i < hrs.length; i++) hrSum += hrs[i];
  const meanHr = hrSum / hrs.length;
  const hrCv = coefficientOfVariation(hrs);
  const hrDriftBpm = computeLinearHrDriftBpm(hrs);

  if (!(rmssd >= 3 && rmssd <= 250 && meanHr >= 35 && meanHr <= 125)) return null;
  const smooth = evaluateRhythmSmoothness(clean);

  return {
    rmssd,
    lnRmssd: Math.log(rmssd),
    sdnn,
    meanHr,
    hrCv,
    hrDriftBpm,
    validCount: clean.length,
    totalCount,
    validFrac: clean.length / Math.max(1, totalCount),
    pairCount,
    pas: smooth.pas
  };
}

/**
 * Computes capture quality (0..100) from clean NN fraction, HR stationarity (linear drift),
 * and external epoch artifact rate. Stationary high-HRV captures score near 100.
 */
export function computeCaptureQuality(
  stats: Pick<CaptureBeatMetrics, 'validFrac' | 'hrDriftBpm'> & { rmssd?: number; pas?: number },
  externalArtifactRate = 0
): number {
  const validFrac = Math.max(0, Math.min(1, Number.isFinite(stats.validFrac) ? stats.validFrac : 0));
  const drift = Math.max(0, Number.isFinite(stats.hrDriftBpm) ? stats.hrDriftBpm : 0);
  const extArt = Math.max(0, Math.min(1, Number.isFinite(externalArtifactRate) ? externalArtifactRate : 0));

  // Allow up to 1.5 bpm harmless baseline wiggle at full credit; linearly penalize beyond that to 14 bpm
  const effectiveDrift = Math.max(0, drift - 1.5);
  const stationarityScore = Math.max(0, 1 - effectiveDrift / 12.5);
  const cleanFactor = Math.min(validFrac, 1 - extArt);
  const hrfParadoxPenalty = (stats.rmssd ?? 0) >= 42 && (stats.pas ?? 0) >= 28 ? 0.35 : 1.0;
  return Math.max(0, Math.min(100, 100 * cleanFactor * stationarityScore * hrfParadoxPenalty));
}

/**
 * Strict real-hardware-only & SQI persistence guard.
 * Never allows localStorage persistence while simulating, disconnected, stale, or noisy.
 */
export function evaluatePersistenceGuard(opts: {
  isSimulating: boolean;
  isConnected?: boolean;
  hasLiveSignal: boolean;
  signalNoisy: boolean;
  validFrac: number;
}): PersistenceGuardResult {
  if (opts.isSimulating) return { allowed: false, reason: 'SIMULATING' };
  if (opts.isConnected === false) return { allowed: false, reason: 'DISCONNECTED' };
  if (!opts.hasLiveSignal) return { allowed: false, reason: 'NO_SIGNAL' };
  if (opts.signalNoisy || !(opts.validFrac >= VAGAL_MIN_VALID_FRAC)) {
    return { allowed: false, reason: 'NOISY_SQI' };
  }
  return { allowed: true, reason: 'OK' };
}

/**
 * Evaluates 30-second stationarity readiness, explicit warmup progress, and SQI status.
 */
export function evaluateReadiness(opts: {
  beatStats: CaptureBeatMetrics | null;
  rawBeatCount: number;
  windowSpanSec: number;
  isSignalFresh: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  isPacedBreathing: boolean;
}): VagalReadinessState {
  const extArt = Number.isFinite(opts.artifactRate ?? NaN) ? Math.max(0, opts.artifactRate as number) : 0;
  const externalNoisy = Boolean(opts.epochRejected) || extArt > VAGAL_MAX_ARTIFACT_RATE;

  if (!opts.isSignalFresh || opts.rawBeatCount === 0) {
    return {
      ready: false,
      code: 'NO_SIGNAL',
      signalNoisy: externalNoisy,
      hrCv: 1,
      hrDriftBpm: 0,
      count: 0,
      validPct: 0,
      warmupSec: 0,
      warmupProgress: 0
    };
  }

  const stats = opts.beatStats;
  const count = stats ? stats.validCount : opts.rawBeatCount;
  const validPct = stats ? stats.validFrac * 100 : 0;
  const hrCv = stats ? stats.hrCv : 1;
  const hrDriftBpm = stats ? stats.hrDriftBpm : 0;
  const warmupSec = Math.max(0, Math.min(VAGAL_WARMUP_SEC, opts.windowSpanSec));
  const beatProgress = Math.min(1, count / VAGAL_MIN_READY_BEATS);
  const timeProgress = Math.min(1, warmupSec / VAGAL_WARMUP_SEC);
  const warmupProgress = Math.min(beatProgress, timeProgress);

  const localNoisy = opts.rawBeatCount >= 8 && (!stats || validPct < VAGAL_MIN_VALID_FRAC * 100);
  const signalNoisy = externalNoisy || localNoisy;

  if (signalNoisy) {
    return {
      ready: false,
      code: 'NOISY',
      signalNoisy: true,
      hrCv,
      hrDriftBpm,
      count,
      validPct,
      warmupSec,
      warmupProgress
    };
  }

  if (!stats || count < VAGAL_MIN_READY_BEATS || warmupSec < VAGAL_WARMUP_SEC * 0.65) {
    return {
      ready: false,
      code: 'WARMING_UP',
      signalNoisy: false,
      hrCv,
      hrDriftBpm,
      count,
      validPct,
      warmupSec,
      warmupProgress
    };
  }

  // Flag HR settling only on true linear drift (>5 bpm across 30s or >8% of mean HR)
  const driftThreshold = Math.max(VAGAL_MAX_HR_DRIFT_BPM, stats.meanHr * 0.08);
  if (hrDriftBpm > driftThreshold) {
    return {
      ready: false,
      code: 'SETTLING',
      signalNoisy: false,
      hrCv,
      hrDriftBpm,
      count,
      validPct,
      warmupSec,
      warmupProgress: 1
    };
  }

  if (opts.isPacedBreathing) {
    return {
      ready: true,
      code: 'PACED',
      signalNoisy: false,
      hrCv,
      hrDriftBpm,
      count,
      validPct,
      warmupSec,
      warmupProgress: 1
    };
  }

  return {
    ready: true,
    code: 'READY',
    signalNoisy: false,
    hrCv,
    hrDriftBpm,
    count,
    validPct,
    warmupSec,
    warmupProgress: 1
  };
}

/**
 * Computes a cached rolling RMSSD & HR trajectory over the recent beat history
 * (default 60 s span, 12-beat ectopic-filtered local window) for the 60 fps live canvas.
 */
export function computeRollingWindowSeries(
  beats: readonly TimestampedBeat[],
  nowMs: number,
  spanSec = 60,
  subWindowBeats = 12
): RollingWindowPoint[] {
  if (beats.length < subWindowBeats) return [];
  const cutoff = nowMs - spanSec * 1000;
  let startIdx = 0;
  while (startIdx < beats.length && beats[startIdx].t < cutoff) startIdx++;

  // Include lookback beats so the left edge of the chart already has a full sub-window when available
  const firstUsable = Math.max(subWindowBeats - 1, startIdx);
  if (firstUsable >= beats.length) return [];

  const totalPts = beats.length - firstUsable;
  const stride = Math.max(1, Math.floor(totalPts / 72));
  const out: RollingWindowPoint[] = [];

  for (let i = firstUsable; i < beats.length; i += stride) {
    const winStart = Math.max(0, i - subWindowBeats + 1);
    const slice: number[] = [];
    for (let k = winStart; k <= i; k++) slice.push(beats[k].rr);
    const stats = analyzeCapturedBeats(slice);
    if (stats) {
      out.push({
        t: beats[i].t,
        rmssd: stats.rmssd,
        lnRmssd: stats.lnRmssd,
        hr: stats.meanHr
      });
    }
  }

  // Always include the latest beat if stride skipped it
  const lastIdx = beats.length - 1;
  if (lastIdx >= firstUsable && (out.length === 0 || out[out.length - 1].t !== beats[lastIdx].t)) {
    const winStart = Math.max(0, lastIdx - subWindowBeats + 1);
    const slice: number[] = [];
    for (let k = winStart; k <= lastIdx; k++) slice.push(beats[k].rr);
    const stats = analyzeCapturedBeats(slice);
    if (stats) {
      out.push({
        t: beats[lastIdx].t,
        rmssd: stats.rmssd,
        lnRmssd: stats.lnRmssd,
        hr: stats.meanHr
      });
    }
  }

  return out;
}

/**
 * O(N) two-pointer 7-day rolling mean of ln(RMSSD) from newest-first or arbitrary entries.
 * Returned sorted chronologically (oldest -> newest).
 */
export function computeSevenDayTrend(entries: readonly TrendLogEntryLike[]): TrendPoint[] {
  if (entries.length === 0) return [];
  const sorted = [...entries].sort((a, b) => a.timestamp - b.timestamp);
  const windowMs = 7 * 86400000;
  const out: TrendPoint[] = new Array(sorted.length);
  let left = 0;
  let sum = 0;

  for (let right = 0; right < sorted.length; right++) {
    const cur = sorted[right];
    sum += cur.lnRmssd;
    while (left < right && sorted[left].timestamp <= cur.timestamp - windowMs) {
      sum -= sorted[left].lnRmssd;
      left++;
    }
    const count = right - left + 1;
    out[right] = {
      timestamp: cur.timestamp,
      lnRmssd: cur.lnRmssd,
      rollingMeanLn: sum / count
    };
  }
  return out;
}

/**
 * Precomputes smooth cohort curve knots once per sex selection so the 60 fps canvas loop
 * never calls inverse normal CDF or piecewise lookup hundreds of times per frame.
 */
export function buildCohortCurveCache(
  minAge: number,
  maxAge: number,
  evalMedian: (age: number) => number,
  evalPercentile: (age: number, pct: number) => number,
  stepYears = 2
): CohortCurveCache {
  const sampleAges: number[] = [];
  for (let a = minAge; a < maxAge; a += stepYears) sampleAges.push(a);
  sampleAges.push(maxAge);

  const n = sampleAges.length;
  const ages = new Float32Array(n);
  const medianLn = new Float32Array(n);
  const p10Ln = new Float32Array(n);
  const p25Ln = new Float32Array(n);
  const p75Ln = new Float32Array(n);
  const p90Ln = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const a = sampleAges[i];
    ages[i] = a;
    medianLn[i] = evalMedian(a);
    p10Ln[i] = evalPercentile(a, 10);
    p25Ln[i] = evalPercentile(a, 25);
    p75Ln[i] = evalPercentile(a, 75);
    p90Ln[i] = evalPercentile(a, 90);
  }

  return { ages, medianLn, p10Ln, p25Ln, p75Ln, p90Ln };
}
