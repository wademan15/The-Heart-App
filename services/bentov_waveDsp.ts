/**
 * Pure DSP, Warmup, SQI Gate, Phase-Lock Oscilloscope & Record Helpers
 * for the Bentov Standing Wave (`bentov_wave`) instrument.
 *
 * Kept strictly DOM/React-free so every calculation is deterministic and
 * directly verifiable in Node unit tests.
 */

export interface BentovAccPoint {
  t: number; // ms
  x: number; // G
  y: number; // G
  z: number; // G
}

export const BENTOV_LOCKED_CYCLES = 4;
export const BENTOV_PHASE_GRID_POINTS = 112;
export const BENTOV_WARMUP_SEC = 4.0;
export const BENTOV_WARMUP_READY_RATIO = 0.9; // >= 3.6 s of the 4.0 s narrowband window
export const BENTOV_SIGNAL_STALE_MS = 6000;
export const BENTOV_ARTIFACT_GATE_RATE = 0.20;
export const BENTOV_MOTION_RMS_GATE_G = 0.45;
export const BENTOV_LOCK_CONFIRM_TICKS = 2;

export interface PhaseLockExtractResult {
  locked: boolean;
  triggerT: number;
  spanMs: number;
  rms: number;
  peakAbs: number;
}

/**
 * Extracts a 4-cycle rising-edge zero-crossing phase-locked window from the
 * zero-phase filtered thoracic waveform onto a fixed normalized phase grid.
 * Anchors the standing wave horizontally with zero sideways drift.
 */
export function extractPhaseLockedWindow(
  trace: ArrayLike<number>,
  traceTimes: ArrayLike<number>,
  peakFreqHz: number,
  outTarget: Float32Array
): PhaseLockExtractResult {
  const n = trace.length;
  const gridLen = outTarget.length;
  if (n < 12 || traceTimes.length !== n || gridLen < 4) {
    return { locked: false, triggerT: 0, spanMs: 0, rms: 0, peakAbs: 0 };
  }

  const firstT = traceTimes[0];
  const lastT = traceTimes[n - 1];
  if (!Number.isFinite(firstT) || !Number.isFinite(lastT)) {
    return { locked: false, triggerT: 0, spanMs: 0, rms: 0, peakAbs: 0 };
  }

  const totalSpan = lastT - firstT;
  if (totalSpan < 80) {
    return { locked: false, triggerT: 0, spanMs: 0, rms: 0, peakAbs: 0 };
  }

  const f0 = Math.max(4.5, Math.min(9.5, Number.isFinite(peakFreqHz) && peakFreqHz > 0 ? peakFreqHz : 7.0));
  const desiredSpanMs = (BENTOV_LOCKED_CYCLES / f0) * 1000;
  const spanMs = Math.min(desiredSpanMs, totalSpan * 0.92);
  const maxStartT = lastT - spanMs;
  const minSearchT = Math.max(firstT, maxStartT - 1500 / f0);

  let sumSq = 0;
  let finiteCount = 0;
  for (let i = 0; i < n; i++) {
    const v = trace[i];
    if (Number.isFinite(v)) {
      sumSq += v * v;
      finiteCount++;
    }
  }
  if (finiteCount < 12) {
    return { locked: false, triggerT: 0, spanMs: 0, rms: 0, peakAbs: 0 };
  }
  const rms = Math.sqrt(sumSq / finiteCount);
  const minSlope = rms * 0.18;

  // Locate most recent clean rising zero-crossing leaving at least spanMs ahead
  let bestIdx = -1;
  let fallbackIdx = -1;
  let fallbackSlope = -1;

  for (let i = n - 2; i >= 0; i--) {
    const t0 = traceTimes[i];
    if (!Number.isFinite(t0)) continue;
    if (t0 > maxStartT) continue;
    if (t0 < minSearchT) break;
    const v0 = trace[i];
    const v1 = trace[i + 1];
    if (!Number.isFinite(v0) || !Number.isFinite(v1)) continue;
    if (v0 <= 0 && v1 > 0) {
      const slope = v1 - v0;
      if (slope >= minSlope) {
        bestIdx = i;
        break;
      }
      if (slope > fallbackSlope) {
        fallbackSlope = slope;
        fallbackIdx = i;
      }
    }
  }

  const trigIdx = bestIdx >= 0 ? bestIdx : fallbackIdx;
  let triggerT = maxStartT;
  if (trigIdx >= 0) {
    const v0 = trace[trigIdx];
    const v1 = trace[trigIdx + 1];
    const t0 = traceTimes[trigIdx];
    const t1 = traceTimes[trigIdx + 1];
    const frac = Math.max(0, Math.min(1, -v0 / Math.max(1e-6, v1 - v0)));
    triggerT = t0 + frac * Math.max(0, t1 - t0);
  }

  let src = 0;
  let peakAbs = 0;
  for (let k = 0; k < gridLen; k++) {
    const targetT = triggerT + (k / (gridLen - 1)) * spanMs;
    while (src < n - 2 && traceTimes[src + 1] < targetT) src++;
    const tA = traceTimes[src];
    const tB = traceTimes[src + 1];
    const denom = Math.max(1e-6, tB - tA);
    const alpha = Math.max(0, Math.min(1, (targetT - tA) / denom));
    const vA = Number.isFinite(trace[src]) ? trace[src] : 0;
    const vB = Number.isFinite(trace[src + 1]) ? trace[src + 1] : vA;
    const sample = vA + (vB - vA) * alpha;
    outTarget[k] = sample;
    const a = Math.abs(sample);
    if (a > peakAbs) peakAbs = a;
  }

  return { locked: true, triggerT, spanMs, rms, peakAbs };
}

/**
 * Identifies prominent local crest and trough indices (mechanical turning / rest points)
 * along a phase-locked oscilloscope grid with minimum index separation.
 */
export function detectStandingWaveRestPoints(
  samples: ArrayLike<number>,
  minProminence: number,
  minIndexSep = 5
): number[] {
  const n = samples.length;
  if (n < 5) return [];
  const thresh = Math.max(0, Number.isFinite(minProminence) ? minProminence : 0);
  const sep = Math.max(1, Math.round(minIndexSep));
  const indices: number[] = [];
  let lastIdx = -sep - 1;

  for (let i = 2; i < n - 2; i++) {
    const vPrev = samples[i - 1];
    const vCur = samples[i];
    const vNext = samples[i + 1];
    const isPeak = vCur >= vPrev && vCur > vNext && vCur > thresh;
    const isTrough = vCur <= vPrev && vCur < vNext && vCur < -thresh;
    if ((isPeak || isTrough) && i - lastIdx >= sep) {
      indices.push(i);
      lastIdx = i;
    }
  }
  return indices;
}

export interface AccWindowStats {
  sampleCount: number;
  spanSec: number;
  latestT: number;
  warmupPct: number;
  isWarmedUp: boolean;
  dynamicRmsG: number;
  excessiveMotion: boolean;
}

/**
 * Computes ACC buffer span, 4.0 s narrowband warmup readiness, and 3-axis
 * gravity-removed dynamic acceleration RMS (G) for gross thoracic motion gating.
 */
export function computeAccWindowStats(
  samples: ArrayLike<BentovAccPoint> | null | undefined,
  windowSec = BENTOV_WARMUP_SEC
): AccWindowStats {
  const total = samples ? samples.length : 0;
  if (total < 2 || !samples) {
    return {
      sampleCount: total,
      spanSec: 0,
      latestT: total === 1 && samples && Number.isFinite(samples[0].t) ? samples[0].t : 0,
      warmupPct: 0,
      isWarmedUp: false,
      dynamicRmsG: 0,
      excessiveMotion: false
    };
  }

  const latestT = samples[total - 1].t;
  const firstT = samples[0].t;
  if (!Number.isFinite(latestT) || !Number.isFinite(firstT)) {
    return {
      sampleCount: total,
      spanSec: 0,
      latestT: 0,
      warmupPct: 0,
      isWarmedUp: false,
      dynamicRmsG: 0,
      excessiveMotion: false
    };
  }

  const fullSpanSec = Math.max(0, (latestT - firstT) / 1000);
  const cutoffT = latestT - windowSec * 1000;
  let startIdx = total - 1;
  while (startIdx > 0 && samples[startIdx].t >= cutoffT) {
    startIdx--;
  }
  const n = total - startIdx;
  const effectiveSpanSec = Math.min(windowSec, Math.max(0, (latestT - samples[startIdx].t) / 1000));

  let meanX = 0;
  let meanY = 0;
  let meanZ = 0;
  for (let i = startIdx; i < total; i++) {
    meanX += samples[i].x;
    meanY += samples[i].y;
    meanZ += samples[i].z;
  }
  meanX /= n;
  meanY /= n;
  meanZ /= n;

  let sqSum = 0;
  for (let i = startIdx; i < total; i++) {
    const dx = samples[i].x - meanX;
    const dy = samples[i].y - meanY;
    const dz = samples[i].z - meanZ;
    sqSum += dx * dx + dy * dy + dz * dz;
  }
  const dynamicRmsG = Math.sqrt(Math.max(0, sqSum / n));
  const clampedSpan = Math.min(windowSec, fullSpanSec);
  const warmupPct = Math.min(100, Math.max(0, (clampedSpan / Math.max(0.5, windowSec)) * 100));
  const isWarmedUp = n >= 40 && effectiveSpanSec >= windowSec * BENTOV_WARMUP_READY_RATIO;

  return {
    sampleCount: n,
    spanSec: +clampedSpan.toFixed(2),
    latestT,
    warmupPct: Math.round(warmupPct),
    isWarmedUp,
    dynamicRmsG: +dynamicRmsG.toFixed(3),
    excessiveMotion: dynamicRmsG > BENTOV_MOTION_RMS_GATE_G
  };
}

export type BentovSqiReason = 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT' | 'EXCESSIVE_MOTION';

export interface BentovSqiGate {
  gated: boolean;
  reason: BentovSqiReason;
  artifactPct: number;
}

/**
 * Evaluates unified Signal Quality Index (SQI) gating across beat-sanitizer
 * rejection, >20% artifact rate, and gross thoracic motion (>0.45 G dynamic RMS).
 */
export function evaluateBentovSqiGate(input: {
  epochRejected?: boolean;
  artifactRate?: number;
  excessiveMotion?: boolean;
}): BentovSqiGate {
  const safeRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? Math.max(0, Math.min(1, input.artifactRate))
      : 0;
  const artifactPct = Math.round(safeRate * 100);

  if (input.epochRejected) {
    return { gated: true, reason: 'EPOCH_REJECTED', artifactPct };
  }
  if (safeRate > BENTOV_ARTIFACT_GATE_RATE) {
    return { gated: true, reason: 'HIGH_ARTIFACT', artifactPct };
  }
  if (input.excessiveMotion) {
    return { gated: true, reason: 'EXCESSIVE_MOTION', artifactPct };
  }
  return { gated: false, reason: 'NONE', artifactPct };
}

export interface BentovLockState {
  locked: boolean;
  pending: number;
}

export const INITIAL_BENTOV_LOCK_STATE: BentovLockState = {
  locked: false,
  pending: 0
};

/**
 * Hysteresis lock state machine for the 6.5-7.8 Hz aortic standing-wave corridor.
 * Prevents frame-to-frame badge flicker and immediately unlocks on warmup, staleness,
 * or SQI contamination.
 */
export function stepBentovLockHysteresis(
  prev: BentovLockState,
  input: {
    hasFreshData: boolean;
    isWarmedUp: boolean;
    sqiGated: boolean;
    peakFreqHz: number;
    spectralPurity: number;
    bandAmplitudeMg: number;
  }
): BentovLockState {
  if (!input.hasFreshData || !input.isWarmedUp || input.sqiGated) {
    return { locked: false, pending: 0 };
  }

  const f = input.peakFreqHz;
  const p = input.spectralPurity;
  const amp = input.bandAmplitudeMg;

  const enterCondition = f >= 6.5 && f <= 7.8 && p >= 45 && amp >= 0.45;
  const stayCondition = f >= 6.35 && f <= 7.95 && p >= 34 && amp >= 0.30;
  const wantLocked = prev.locked ? stayCondition : enterCondition;

  if (wantLocked === prev.locked) {
    return { locked: prev.locked, pending: 0 };
  }

  const nextPending = prev.pending + 1;
  if (nextPending >= BENTOV_LOCK_CONFIRM_TICKS) {
    return { locked: wantLocked, pending: 0 };
  }
  return { locked: prev.locked, pending: nextPending };
}

/**
 * Computes exhale-pause standing-wave amplification ratio (pause / baseline).
 * Returns null if baseline is invalid or near zero.
 */
export function computeProtocolGainRatio(
  baselineAmp: number | null | undefined,
  pauseAmp: number | null | undefined
): number | null {
  if (
    typeof baselineAmp !== 'number' ||
    typeof pauseAmp !== 'number' ||
    !Number.isFinite(baselineAmp) ||
    !Number.isFinite(pauseAmp) ||
    baselineAmp <= 0.05 ||
    pauseAmp <= 0
  ) {
    return null;
  }
  return +(pauseAmp / baselineAmp).toFixed(2);
}

export interface BentovProtocolSummary {
  baselineAmp: number;
  pauseAmp: number;
  gainRatio: number | null;
  sustainPurityPeak: number;
  meanPeakFreqHz: number;
  pauseDurationSec: number;
  sqiClean: boolean;
  demoUnsaved: boolean;
}

function finiteMean(values: number[]): number | null {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v) && v > 0) {
      sum += v;
      count++;
    }
  }
  return count > 0 ? sum / count : null;
}

export function buildProtocolSummary(input: {
  baselineSamples: number[];
  pauseSamples: number[];
  peakFreqSamples: number[];
  sustainPurityPeak: number;
  baselineAmpFallback: number | null;
  pauseAmpFallback: number | null;
  liveBandAmplitudeMg: number;
  liveFastAmplitudeMg: number;
  livePeakFreqHz: number;
  pauseDurationSec: number;
  noisySampleCount: number;
  demoUnsaved: boolean;
}): BentovProtocolSummary {
  const meanBase = finiteMean(input.baselineSamples);
  const meanPause = finiteMean(input.pauseSamples);
  const meanFreq = finiteMean(input.peakFreqSamples);

  const safeBase = +(
    meanBase ??
    input.baselineAmpFallback ??
    Math.max(0, Number.isFinite(input.liveBandAmplitudeMg) ? input.liveBandAmplitudeMg : 0)
  ).toFixed(2);

  const safePause = +(
    meanPause ??
    input.pauseAmpFallback ??
    Math.max(0, Number.isFinite(input.liveFastAmplitudeMg) ? input.liveFastAmplitudeMg : 0)
  ).toFixed(2);

  const safePeakFreq = +(
    meanFreq ?? (Number.isFinite(input.livePeakFreqHz) ? input.livePeakFreqHz : 0)
  ).toFixed(2);

  const totalCollected = input.baselineSamples.length + input.pauseSamples.length;
  const sqiClean =
    input.baselineSamples.length >= 2 &&
    input.pauseSamples.length >= 2 &&
    input.noisySampleCount <= Math.max(2, Math.floor(totalCollected * 0.25));

  return {
    baselineAmp: safeBase,
    pauseAmp: safePause,
    gainRatio: computeProtocolGainRatio(safeBase, safePause),
    sustainPurityPeak: Math.max(0, Math.min(100, Math.round(input.sustainPurityPeak || 0))),
    meanPeakFreqHz: safePeakFreq,
    pauseDurationSec: input.pauseDurationSec,
    sqiClean,
    demoUnsaved: input.demoUnsaved
  };
}

/**
 * Strict persistence gate: localStorage records & Coherence Memory entries may
 * ONLY persist during connected real-hardware sessions with clean, fresh, warmed-up data.
 */
export function canPersistBentovData(input: {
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

export interface BentovPersonalRecords {
  bestGainRatio: number;
  bestSustainPurity: number;
  longestLockStreakSec: number;
  totalLockedSec: number;
}

export const EMPTY_BENTOV_RECORDS: BentovPersonalRecords = {
  bestGainRatio: 0,
  bestSustainPurity: 0,
  longestLockStreakSec: 0,
  totalLockedSec: 0
};

export function sanitizeBentovRecords(raw: unknown): BentovPersonalRecords {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<BentovPersonalRecords>;
  return {
    bestGainRatio:
      typeof r.bestGainRatio === 'number' && Number.isFinite(r.bestGainRatio) && r.bestGainRatio >= 0 && r.bestGainRatio <= 20
        ? +r.bestGainRatio.toFixed(2)
        : 0,
    bestSustainPurity:
      typeof r.bestSustainPurity === 'number' && Number.isFinite(r.bestSustainPurity) && r.bestSustainPurity >= 0 && r.bestSustainPurity <= 100
        ? Math.round(r.bestSustainPurity)
        : 0,
    longestLockStreakSec:
      typeof r.longestLockStreakSec === 'number' && Number.isFinite(r.longestLockStreakSec) && r.longestLockStreakSec >= 0
        ? Math.floor(r.longestLockStreakSec)
        : 0,
    totalLockedSec:
      typeof r.totalLockedSec === 'number' && Number.isFinite(r.totalLockedSec) && r.totalLockedSec >= 0
        ? Math.floor(r.totalLockedSec)
        : 0
  };
}

export function mergeBentovRecords(
  prev: BentovPersonalRecords,
  update: {
    gainRatio?: number | null;
    sustainPurityPct?: number;
    currentStreakSec?: number;
    lockedTickIncrement?: number;
    allowPersist: boolean;
  }
): {
  records: BentovPersonalRecords;
  changed: boolean;
  newBestGain: boolean;
  newBestPurity: boolean;
  newBestStreak: boolean;
} {
  if (!update.allowPersist) {
    return {
      records: prev,
      changed: false,
      newBestGain: false,
      newBestPurity: false,
      newBestStreak: false
    };
  }

  let changed = false;
  let newBestGain = false;
  let newBestPurity = false;
  let newBestStreak = false;
  const next: BentovPersonalRecords = { ...prev };

  if (
    typeof update.gainRatio === 'number' &&
    Number.isFinite(update.gainRatio) &&
    update.gainRatio > next.bestGainRatio &&
    update.gainRatio <= 15
  ) {
    next.bestGainRatio = +update.gainRatio.toFixed(2);
    newBestGain = true;
    changed = true;
  }

  if (
    typeof update.sustainPurityPct === 'number' &&
    Number.isFinite(update.sustainPurityPct) &&
    Math.round(update.sustainPurityPct) > next.bestSustainPurity &&
    update.sustainPurityPct <= 100
  ) {
    next.bestSustainPurity = Math.round(update.sustainPurityPct);
    newBestPurity = true;
    changed = true;
  }

  if (
    typeof update.currentStreakSec === 'number' &&
    Number.isFinite(update.currentStreakSec) &&
    Math.floor(update.currentStreakSec) > next.longestLockStreakSec
  ) {
    next.longestLockStreakSec = Math.floor(update.currentStreakSec);
    newBestStreak = true;
    changed = true;
  }

  if (
    typeof update.lockedTickIncrement === 'number' &&
    Number.isFinite(update.lockedTickIncrement) &&
    update.lockedTickIncrement > 0
  ) {
    next.totalLockedSec += Math.floor(update.lockedTickIncrement);
    changed = true;
  }

  return { records: next, changed, newBestGain, newBestPurity, newBestStreak };
}

/**
 * Smooth EMA retuning helper for the stereo binaural beat frequency tracking
 * the live parabolic-interpolated aortic resonance peak (clamped to 5.5-8.5 Hz).
 */
export function computeBinauralTargetHz(
  prevBeatHz: number,
  livePeakHz: number,
  hasFreshData: boolean,
  alpha = 0.28
): number {
  const safePrev =
    Number.isFinite(prevBeatHz) && prevBeatHz >= 5.5 && prevBeatHz <= 8.5 ? prevBeatHz : 7.12;
  if (!hasFreshData || !Number.isFinite(livePeakHz) || livePeakHz <= 0) {
    return +safePrev.toFixed(2);
  }
  const clampedTarget = Math.max(5.5, Math.min(8.5, livePeakHz));
  const safeAlpha = Math.max(0.05, Math.min(1, alpha));
  const smoothed = safePrev * (1 - safeAlpha) + clampedTarget * safeAlpha;
  return +smoothed.toFixed(2);
}
