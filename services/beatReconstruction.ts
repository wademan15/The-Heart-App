/**
 * Pillar 4: Signal Sanitization, Beat Reconstruction, PRV Guardrails & Endogenous Turbulence
 *
 * Pure physiological signal conditioning implementing:
 *  1. Kamath & Cheung Hybrid Type A / Type B Beat Detector & Reconstructor:
 *     - Type A: False T-wave double-triggers (two consecutive short intervals summing near modal RR)
 *               -> summed back into a single physiological beat
 *     - Type B: Missed-trigger merged intervals (~2x modal RR)
 *               -> subdivided into two equal physiological intervals
 *     - Ectopic Linear-Spline Interpolation strictly when <= 4 consecutive beats are affected
 *     - 5-minute epoch validity check rejecting windows with < 80% valid NN intervals
 *  2. Pagani Parabolic R-Peak Interpolation for ECG sampling rates below 200-250 Hz
 *  3. Schafer & Vagedes Optical PRV-vs-HRV Divergence Guardrail during physical/mental stress
 *  4. Pre-Sanitized Stream Tap for Spontaneous PVC Detection & Heart Rate Turbulence (TO & TS)
 *  5. Artifact-Immune Geometric Extras: Negative-exponential successive-difference fit &
 *     a detector for two heart-rate levels in one window
 */

import { earlyBeats, inSmoothSwing } from './beatSwing.ts';
import type { SanitizerReport } from '../types';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function median(values: number[]): number {
  if (!values.length) return 850;
  const s = values.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

export interface KamathReconstructionResult {
  nnIntervals: number[];
  /** Stage-1 intervals (Type A/B hardware glitches repaired, NOT spline-smoothed) for HRF/DDFA arrhythmia fidelity */
  nnUnsmoothedIntervals: number[];
  typeACount: number;
  typeBCount: number;
  splineRepairedCount: number;
  maxConsecutiveEctopic: number;
  validEpochPct: number;
  epochRejected: boolean;
  /** Indices in the raw beat stream where spontaneous PVC candidates were spotted */
  pvcRawIndices: number[];
}

export interface KamathReconstructionOptions {
  /** Optional recent RR intervals (ms) measured directly from 130 Hz PMD ECG for Type A/B cross-validation */
  ecgRrIntervalsMs?: number[];
}

function rollingPlausibleMedian(
  arr: ArrayLike<number>,
  centerIdx: number,
  halfWin = 7,
  fallback = 850
): number {
  const win: number[] = [];
  const lo = Math.max(0, centerIdx - halfWin);
  const hi = Math.min(arr.length - 1, centerIdx + halfWin);
  let totalWeight = 0;
  for (let j = lo; j <= hi; j++) {
    const v = arr[j];
    if (v >= 260 && v <= 2100) {
      win.push(v);
      totalWeight += v;
    }
  }
  if (win.length < 3 || !(totalWeight > 0)) return fallback;
  // Time-weighted median weights each beat by its duration so rapid inspiratory beats
  // do not outvote slower expiratory vagal crests during deep resonance breathing.
  win.sort((a, b) => a - b);
  const target = totalWeight * 0.5;
  let cum = 0;
  for (let j = 0; j < win.length; j++) {
    cum += win[j];
    if (cum >= target) return win[j];
  }
  return win[win.length - 1];
}

function findImmediateNeighbor(arr: ArrayLike<number>, idx: number, dir: -1 | 1): number | null {
  for (let step = 1; step <= 2; step++) {
    const j = idx + dir * step;
    if (j < 0 || j >= arr.length) break;
    const v = arr[j];
    if (v >= 250 && v <= 2200) return v;
  }
  return null;
}

function hasMatchingEcgInterval(ecgRrs: number[], targetMs: number, relTol = 0.08): boolean {
  const tol = targetMs * relTol;
  for (let k = 0; k < ecgRrs.length; k++) {
    if (Math.abs(ecgRrs[k] - targetMs) <= tol) return true;
  }
  return false;
}

function hasMatchingEcgPair(ecgRrs: number[], r1: number, r2: number, tolMs = 28): boolean {
  for (let k = 0; k < ecgRrs.length - 1; k++) {
    if (Math.abs(ecgRrs[k] - r1) <= tolMs && Math.abs(ecgRrs[k + 1] - r2) <= tolMs) return true;
  }
  return false;
}

/**
 * Fritsch-Carlson monotone cubic Hermite (PCHIP) interpolation across 1..4 missing beats
 * between boundary anchors y0 (at x=0) and y1 (at x=runLen+1), preventing peak clipping
 * and collinear delta^2=0 distortion with strictly zero overshoot.
 */
function interpolatePchipGap(
  stage1: ArrayLike<number>,
  isBad: Uint8Array,
  idx: number,
  runEnd: number
): number[] {
  const runLen = runEnd - idx;
  const hGap = runLen + 1;
  const y0 = stage1[idx - 1];
  const y1 = stage1[runEnd];
  const dGap = (y1 - y0) / hGap;

  let m0 = dGap;
  let m1 = dGap;

  if (idx >= 2 && !isBad[idx - 2] && dGap !== 0) {
    const dLeft = y0 - stage1[idx - 2];
    m0 = dLeft * dGap <= 0 ? 0 : (dLeft + dGap) * 0.5;
  }
  if (runEnd + 1 < stage1.length && !isBad[runEnd + 1] && dGap !== 0) {
    const dRight = stage1[runEnd + 1] - y1;
    m1 = dGap * dRight <= 0 ? 0 : (dGap + dRight) * 0.5;
  }

  if (dGap === 0) {
    m0 = 0;
    m1 = 0;
  } else {
    const a = m0 / dGap;
    const b = m1 / dGap;
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      m0 = k * a * dGap;
      m1 = k * b * dGap;
    }
  }

  const out: number[] = [];
  for (let m = 1; m <= runLen; m++) {
    const t = m / hGap;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    out.push(clamp(h00 * y0 + h10 * hGap * m0 + h01 * y1 + h11 * hGap * m1, 250, 2200));
  }
  return out;
}

/**
 * 1. Kamath & Cheung Hybrid Type A / Type B Beat Reconstructor.
 *
 * Replaces naive 20% prematurity cutoffs (which clip brisk vagal jumps and fail on
 * repeated mistriggers) with structural trigger repair + PCHIP spline interpolation.
 */
export function reconstructBeatsKamath(
  rawRr: ArrayLike<number>,
  options: KamathReconstructionOptions = {}
): KamathReconstructionResult {
  const raw: number[] = [];
  for (let i = 0; i < rawRr.length; i++) {
    const v = rawRr[i];
    if (Number.isFinite(v) && v > 150 && v < 4500) raw.push(v);
  }
  const nRaw = raw.length;
  if (nRaw < 5) {
    const basic = raw.filter(v => v >= 260 && v <= 2200);
    return {
      nnIntervals: basic,
      nnUnsmoothedIntervals: basic.slice(),
      typeACount: 0,
      typeBCount: 0,
      splineRepairedCount: 0,
      maxConsecutiveEctopic: 0,
      validEpochPct: nRaw > 0 ? 100 : 0,
      epochRejected: false,
      pvcRawIndices: []
    };
  }

  // Estimate global fallback modal RR over full human physiological bounds (28.5-230 BPM)
  const plausible = raw.filter(v => v >= 260 && v <= 2100);
  const modalRr = plausible.length > 0 ? median(plausible) : 850;

  // Tap pre-sanitized PVCs before Type A/B repair:
  // Classic PVC signature: premature beat <= 0.80 * localRef followed by compensatory pause >= 1.15 * localRef
  const pvcRawIndices: number[] = [];
  for (let i = 2; i < nRaw - 2; i++) {
    const ref = 0.5 * (raw[i - 2] + raw[i - 1]);
    if (ref < 320 || ref > 1900) continue;
    const pre = raw[i];
    const pause = raw[i + 1];
    // Premature coupling interval + compensatory pause (sum close to ~2*ref)
    if (
      pre < 0.82 * ref &&
      pre > 0.42 * ref &&
      pause > 1.14 * ref &&
      pause < 1.85 * ref &&
      Math.abs(pre + pause - 2 * ref) < 0.35 * ref
    ) {
      pvcRawIndices.push(i);
    }
  }

  const ecgRrs = options.ecgRrIntervalsMs && options.ecgRrIntervalsMs.length >= 3 ? options.ecgRrIntervalsMs : null;
  const ecgTailStart = ecgRrs ? Math.max(0, nRaw - (ecgRrs.length + 4)) : nRaw;

  // Pass 1: Hybrid Type A (false T-wave double trigger) and Type B (missed trigger ~2x local median) repair
  const stage1: number[] = [];
  const stage1Repaired: number[] = [];
  const stage1RawIdx: number[] = [];
  let typeACount = 0;
  let typeBCount = 0;

  let i = 0;
  while (i < nRaw) {
    const cur = raw[i];
    const localRef = rollingPlausibleMedian(raw, i, 7, modalRr);

    // Type A: False T-wave trigger -> two consecutive short intervals summing within +-15% of localRef.
    // Skip merging if live 130 Hz PMD ECG confirms both R-peaks exist cleanly (true interpolated PVC).
    if (
      i + 1 < nRaw &&
      localRef > 450 &&
      Math.min(cur, raw[i + 1]) < 0.60 * localRef &&
      cur < 0.72 * localRef &&
      raw[i + 1] < 0.78 * localRef &&
      Math.abs(cur + raw[i + 1] - localRef) <= 0.15 * localRef &&
      !(ecgRrs && i >= ecgTailStart && cur >= 290 && raw[i + 1] >= 290 && hasMatchingEcgPair(ecgRrs, cur, raw[i + 1]))
    ) {
      stage1.push(cur + raw[i + 1]);
      stage1Repaired.push(1);
      stage1RawIdx.push(i);
      typeACount++;
      i += 2;
      continue;
    }

    // Type B: Missed R-wave trigger -> require isolation above immediate neighbors so deep
    // resonance vagal exhale peaks are never split, and respect ECG-confirmed sinus pauses.
    const prevNeigh = findImmediateNeighbor(raw, i, -1);
    const nextNeigh = findImmediateNeighbor(raw, i, 1);
    const maxNeigh = Math.max(prevNeigh ?? localRef, nextNeigh ?? localRef);
    const ecgConfirmsPause = ecgRrs && i >= ecgTailStart && cur >= 1.65 * localRef ? hasMatchingEcgInterval(ecgRrs, cur, 0.08) : false;

    if (
      !ecgConfirmsPause &&
      cur >= 1.75 * localRef &&
      cur <= 2.35 * localRef &&
      cur >= 1.55 * maxNeigh &&
      cur / 2 >= 260
    ) {
      const half = cur / 2;
      stage1.push(half, half);
      stage1Repaired.push(1, 1);
      stage1RawIdx.push(i, i);
      typeBCount++;
      i += 1;
      continue;
    }
    if (
      !ecgConfirmsPause &&
      cur > 2.35 * localRef &&
      cur <= 3.35 * localRef &&
      cur >= 1.95 * maxNeigh &&
      cur / 3 >= 260
    ) {
      const third = cur / 3;
      stage1.push(third, third, third);
      stage1Repaired.push(1, 1, 1);
      stage1RawIdx.push(i, i, i);
      typeBCount++;
      i += 1;
      continue;
    }

    stage1.push(cur);
    stage1Repaired.push(0);
    stage1RawIdx.push(i);
    i += 1;
  }

  // Unsmoothed physiological intervals (preserves AFib/ectopic beat-to-beat alternation for HRF/DDFA)
  const nnUnsmoothedIntervals = stage1.filter(v => v >= 250 && v <= 2200);

  // Pass 2: Mark isolated ectopic / non-physiological beats: mild early ones by their jump there and
  // back, the rest using local median + adaptive tolerance (preserves brisk legitimate vagal jumps up
  // to ~28% while catching ectopics)
  const n1 = stage1.length;
  const isBad = earlyBeats(stage1);
  for (let k = 0; k < n1; k++) {
    const v = stage1[k];
    if (v < 250 || v > 2200) {
      isBad[k] = 1;
      continue;
    }
    const neigh: number[] = [];
    for (let j = Math.max(0, k - 3); j <= Math.min(n1 - 1, k + 3); j++) {
      if (j !== k && stage1[j] >= 250 && stage1[j] <= 2200) neigh.push(stage1[j]);
    }
    if (neigh.length >= 3) {
      const locMed = median(neigh);
      // Proportional tolerance capped at 220 ms so fast-HR (100-120 BPM) PVCs are caught
      const tol = Math.min(220, Math.max(95, 0.22 * locMed));
      const dev = Math.abs(v - locMed);
      if (dev > tol) {
        if (!inSmoothSwing(stage1, k, locMed)) isBad[k] = 1;
      }
    }
  }

  // Pass 3: Monotone cubic Hermite (PCHIP) spline strictly when <= 4 consecutive beats are affected
  const nnIntervals: number[] = [];
  let splineRepairedCount = 0;
  let maxConsecutiveEctopic = 0;
  const rollingTailStartRaw = Math.max(0, nRaw - 300);
  const rollingRawCount = nRaw - rollingTailStartRaw;
  let validRecentCount = 0;

  let idx = 0;
  while (idx < n1) {
    if (!isBad[idx]) {
      nnIntervals.push(stage1[idx]);
      if (!stage1Repaired[idx] && stage1RawIdx[idx] >= rollingTailStartRaw) validRecentCount++;
      idx++;
      continue;
    }
    let runEnd = idx;
    while (runEnd < n1 && isBad[runEnd]) runEnd++;
    const runLen = runEnd - idx;
    if (runLen > maxConsecutiveEctopic) maxConsecutiveEctopic = runLen;

    if (runLen <= 4 && idx > 0 && runEnd < n1) {
      const vals = interpolatePchipGap(stage1, isBad, idx, runEnd);
      for (let m = 0; m < vals.length; m++) {
        nnIntervals.push(vals[m]);
        splineRepairedCount++;
      }
    }
    // Runs > 4 consecutive bad beats are dropped (not synthesized)
    idx = runEnd;
  }

  // Rolling 5-minute (<= 300 beats) epoch validity check (< 80% native valid NN => reject epoch)
  const validEpochPct = rollingRawCount > 0 ? clamp((validRecentCount / rollingRawCount) * 100, 0, 100) : 0;
  const epochRejected = rollingRawCount >= 40 && validEpochPct < 80;

  return {
    nnIntervals,
    nnUnsmoothedIntervals,
    typeACount,
    typeBCount,
    splineRepairedCount,
    maxConsecutiveEctopic,
    validEpochPct,
    epochRejected,
    pvcRawIndices
  };
}

/**
 * 2. Pagani Parabolic R-Peak Interpolation for sampling rates < 200-250 Hz.
 *
 * Fits a quadratic parabola through (y_{-1}, y_0, y_{+1}) around discrete peak index k:
 *   delta = 0.5 * (y_{-1} - y_{+1}) / (y_{-1} - 2*y_0 + y_{+1})
 * Returns refined peak timestamp (ms) and peak amplitude.
 */
export function parabolicRPeakFit(
  yPrev: number,
  yPeak: number,
  yNext: number,
  peakTimeMs: number,
  sampleRateHz: number
): { refinedTimeMs: number; refinedAmp: number; deltaSamples: number; applied: boolean } {
  if (!(sampleRateHz > 0) || sampleRateHz >= 250) {
    return { refinedTimeMs: peakTimeMs, refinedAmp: yPeak, deltaSamples: 0, applied: false };
  }
  const denom = yPrev - 2 * yPeak + yNext;
  if (denom >= -1e-12) {
    return { refinedTimeMs: peakTimeMs, refinedAmp: yPeak, deltaSamples: 0, applied: true };
  }
  const delta = clamp((0.5 * (yPrev - yNext)) / denom, -0.5, 0.5);
  const dtMs = 1000 / sampleRateHz;
  const refinedAmp = yPeak - 0.25 * (yPrev - yNext) * delta;
  return {
    refinedTimeMs: peakTimeMs + delta * dtMs,
    refinedAmp,
    deltaSamples: delta,
    applied: true
  };
}

/**
 * Highest point of the band-limited curve through the samples around index `i` (Lanczos, four samples to
 * either side, which must exist), with its offset from `i` in samples.
 *
 * At 130 Hz the top of a QRS is two or three samples wide, and a parabola through three of them reads its
 * height differently depending on where the samples happened to fall.
 */
export function bandLimitedPeak(y: ArrayLike<number>, i: number): { offset: number; value: number } {
  const sinc = (x: number) => (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
  const top = { offset: 0, value: y[i] };
  for (let step = -20; step <= 20; step++) {
    const offset = step / 20;
    let sum = 0;
    let weight = 0;
    for (let k = -4; k <= 4; k++) {
      const x = offset - k;
      if (Math.abs(x) >= 4) continue;
      const w = sinc(x) * sinc(x / 4);
      sum += w * y[i + k];
      weight += w;
    }
    if (sum / weight > top.value) {
      top.offset = offset;
      top.value = sum / weight;
    }
  }
  return top;
}

/**
 * 3. Schafer & Vagedes Optical PRV-vs-HRV Divergence Guardrail.
 *
 * During physical or mental stress, vascular compliance changes add pulse-transit-time
 * variability onto optical inter-beat intervals, inflating optical rMSSD and HF relative to ECG.
 */
export function detectPrvHrvDivergence(
  ecgRmssdMs: number,
  ppgPttBeatsMs: ArrayLike<number>,
  bpm: number,
  stressIndex: number
): { prvDivergenceFlag: boolean; prvDivergenceRatio: number } {
  if (ppgPttBeatsMs.length < 6 || !(ecgRmssdMs > 0)) {
    return { prvDivergenceFlag: false, prvDivergenceRatio: 1.0 };
  }
  // Estimate pulse-transit-time jitter RMSSD
  let dsq = 0;
  let cnt = 0;
  for (let i = 1; i < ppgPttBeatsMs.length; i++) {
    const a = ppgPttBeatsMs[i - 1];
    const b = ppgPttBeatsMs[i];
    if (Number.isFinite(a) && Number.isFinite(b)) {
      dsq += (b - a) * (b - a);
      cnt++;
    }
  }
  const pttJitterRmssd = cnt > 0 ? Math.sqrt(dsq / cnt) : 0;
  // Approximate optical PRV RMSSD = sqrt(ECG_RMSSD^2 + PTT_jitter^2)
  const estPrvRmssd = Math.hypot(ecgRmssdMs, pttJitterRmssd);
  const ratio = estPrvRmssd / Math.max(1, ecgRmssdMs);

  // Flag when PTT jitter inflates optical RMSSD by >= 15% under elevated sympathetic/stress load
  const underStress = bpm >= 82 || stressIndex >= 115;
  const prvDivergenceFlag = ratio >= 1.15 || (underStress && ratio >= 1.08);
  return { prvDivergenceFlag, prvDivergenceRatio: ratio };
}

/**
 * 4. Pre-Sanitized PVC-Triggered Heart Rate Turbulence (Schmidt et al. 1999).
 *
 * Computes:
 *  - Turbulence Onset (TO %): ((RR_+1 + RR_+2) - (RR_-2 + RR_-1)) / (RR_-2 + RR_-1) * 100
 *    Normal < 0% (fast vagal withdrawal -> early sinus acceleration)
 *  - Turbulence Slope (TS ms/RR): maximum positive regression slope over any 5 consecutive
 *    beats within the first 15 post-PVC sinus beats.
 *    Normal > 2.5 ms/RR (vagal/sympathetic baroreflex rebound)
 */
export function computeHeartRateTurbulence(
  rawRr: ArrayLike<number>,
  pvcIndices: number[]
): { pvcCount: number; turbulenceOnset: number; turbulenceSlope: number; hrtValid: boolean } {
  if (!pvcIndices.length || rawRr.length < 20) {
    return { pvcCount: pvcIndices.length, turbulenceOnset: 0, turbulenceSlope: 0, hrtValid: false };
  }

  const tos: number[] = [];
  // Build averaged post-PVC tachogram over beats -2..+15 (18 slots)
  const postAcc = new Float64Array(15);
  let validEvents = 0;

  for (const idx of pvcIndices) {
    // idx = premature PVC beat, idx+1 = compensatory pause, idx+2 = first post-PVC sinus beat (RR_+1)
    if (idx < 2 || idx + 1 + 15 >= rawRr.length) continue;
    const pre1 = rawRr[idx - 1];
    const pre2 = rawRr[idx - 2];
    const post1 = rawRr[idx + 2];
    const post2 = rawRr[idx + 3];
    if (pre1 < 350 || pre2 < 350 || post1 < 350 || post2 < 350) continue;

    const to = ((post1 + post2 - (pre1 + pre2)) / (pre1 + pre2)) * 100;
    if (Number.isFinite(to)) tos.push(to);

    let okPost = true;
    for (let k = 0; k < 15; k++) {
      const v = rawRr[idx + 2 + k];
      if (!(v >= 320 && v <= 2000)) {
        okPost = false;
        break;
      }
    }
    if (okPost) {
      for (let k = 0; k < 15; k++) postAcc[k] += rawRr[idx + 2 + k];
      validEvents++;
    }
  }

  if (validEvents === 0) {
    return {
      pvcCount: pvcIndices.length,
      turbulenceOnset: tos.length > 0 ? tos.reduce((a, b) => a + b, 0) / tos.length : 0,
      turbulenceSlope: 0,
      hrtValid: false
    };
  }

  const avgPost = Array.from(postAcc, v => v / validEvents);
  // Maximum positive regression slope over any 5 consecutive post-PVC beats (x = 0,1,2,3,4; sum(x-2)^2 = 10)
  let maxSlope = -Infinity;
  for (let start = 0; start <= 10; start++) {
    let sxy = 0;
    for (let j = 0; j < 5; j++) sxy += (j - 2) * avgPost[start + j];
    const slope = sxy / 10;
    if (slope > maxSlope) maxSlope = slope;
  }

  const turbulenceOnset = tos.length > 0 ? tos.reduce((a, b) => a + b, 0) / tos.length : 0;
  return {
    pvcCount: pvcIndices.length,
    turbulenceOnset,
    turbulenceSlope: Math.max(0, maxSlope),
    hrtValid: true
  };
}

/** Long enough to average out one slow breath. */
const LEVEL_BEATS = 15;

/**
 * 5. Artifact-Immune Geometric Extras:
 *  - Two heart-rate levels in one window, such as rest and activity
 *  - Negative-Exponential Interpolation of successive-difference histogram |RR_{i+1} - RR_i|
 *    estimating exponential decay constant tau (ms) robust to isolated outlier tails
 */
export function computeGeometricExtras(rrMs: ArrayLike<number>): {
  bimodalFlag: boolean;
  negExpDecayTauMs: number;
} {
  const n = rrMs.length;
  if (n < 30) return { bimodalFlag: false, negExpDecayTauMs: 0 };

  // 1. Two heart-rate levels in one window: 40 ms histogram smoothed with a [0.25, 0.5, 0.25] kernel.
  //    It looks at the mean of 15 beats, because a slow, deep breath spends most of its time near its
  //    two ends and would otherwise look like two states.
  const level = new Float64Array(n - LEVEL_BEATS + 1);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += rrMs[i];
    if (i >= LEVEL_BEATS) sum -= rrMs[i - LEVEL_BEATS];
    if (i >= LEVEL_BEATS - 1) level[i - LEVEL_BEATS + 1] = sum / LEVEL_BEATS;
  }
  const nLevels = level.length;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < nLevels; i++) {
    if (level[i] < minV) minV = level[i];
    if (level[i] > maxV) maxV = level[i];
  }
  let bimodalFlag = false;
  if (maxV - minV >= 160) {
    const binW = 40;
    const nBins = Math.min(40, Math.ceil((maxV - minV) / binW) + 1);
    const hist = new Float64Array(nBins);
    for (let i = 0; i < nLevels; i++) {
      const b = clamp(Math.floor((level[i] - minV) / binW), 0, nBins - 1);
      hist[b]++;
    }
    const sm = new Float64Array(nBins);
    for (let i = 0; i < nBins; i++) {
      const l = i > 0 ? hist[i - 1] : 0;
      const r = i < nBins - 1 ? hist[i + 1] : 0;
      sm[i] = 0.25 * l + 0.5 * hist[i] + 0.25 * r;
    }
    const peaks: { idx: number; val: number }[] = [];
    for (let i = 0; i < nBins; i++) {
      const prev = i > 0 ? sm[i - 1] : 0;
      const next = i < nBins - 1 ? sm[i + 1] : 0;
      if (sm[i] > prev && sm[i] >= next && sm[i] >= nLevels * 0.06) {
        peaks.push({ idx: i, val: sm[i] });
      }
    }
    peaks.sort((a, b) => b.val - a.val);
    if (peaks.length >= 2) {
      const [p1, p2] = peaks;
      const distBins = Math.abs(p1.idx - p2.idx);
      if (distBins >= 3 && p2.val >= 0.35 * p1.val) {
        const lo = Math.min(p1.idx, p2.idx);
        const hi = Math.max(p1.idx, p2.idx);
        let valley = Infinity;
        for (let k = lo + 1; k < hi; k++) if (sm[k] < valley) valley = sm[k];
        if (valley <= 0.65 * Math.min(p1.val, p2.val)) bimodalFlag = true;
      }
    }
  }

  // 2. Negative-exponential interpolation of successive-difference histogram |dRR|:
  //    P(|dRR| = x) ~ A * exp(-x / tau)  =>  log-linear slope over 10 ms bins up to 90th percentile
  const diffs: number[] = [];
  for (let i = 1; i < n; i++) diffs.push(Math.abs(rrMs[i] - rrMs[i - 1]));
  diffs.sort((a, b) => a - b);
  const p90 = diffs[Math.floor(diffs.length * 0.9)] || 50;
  const binSize = Math.max(5, p90 / 8);
  const dBins = new Float64Array(8);
  for (const d of diffs) {
    // Exclude the upper >= p90 tail instead of clamping it into bin 7 (which caused a ~4x right-edge spike)
    if (d >= p90) continue;
    const b = Math.min(7, Math.floor(d / binSize));
    dBins[b]++;
  }
  const xs: number[] = [];
  const ys: number[] = [];
  for (let b = 0; b < 8; b++) {
    if (dBins[b] >= 2) {
      xs.push((b + 0.5) * binSize);
      ys.push(Math.log(dBins[b]));
    }
  }
  let negExpDecayTauMs = 0;
  if (xs.length >= 3) {
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < xs.length; i++) {
      sxx += (xs[i] - mx) ** 2;
      sxy += (xs[i] - mx) * (ys[i] - my);
    }
    const slope = sxx > 1e-6 ? sxy / sxx : 0;
    if (slope < -1e-4) negExpDecayTauMs = clamp(-1 / slope, 1, 500);
  }
  if (negExpDecayTauMs === 0) {
    // Fallback MLE for exponential distribution = trimmed mean |dRR|
    const trimmed = diffs.slice(0, Math.max(1, Math.floor(diffs.length * 0.9)));
    negExpDecayTauMs = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
  }

  return { bimodalFlag, negExpDecayTauMs };
}

/**
 * 6. Pre-Sanitization Rhythm Irregularity & Ectopy Screen (P0-6).
 *
 * Evaluates raw / hardware-glitch-repaired intervals BEFORE Pass-3 spline smoothing so
 * Atrial Fibrillation, high-burden PVCs, bigeminy, and trigeminy are never erased by
 * spline interpolation or misdiagnosed as dry electrode noise when ECG SNR is clean.
 */
export function screenPreSanitizedRhythm(
  rawRr: ArrayLike<number>,
  rec: KamathReconstructionResult,
  rawEcgSamples?: ArrayLike<number>
): {
  irregularRhythmDetected: boolean;
  rhythmPattern: NonNullable<SanitizerReport['rhythmPattern']>;
  turningPointRatio: number;
  bigeminyScore: number;
  ecgHighFreqNoiseFlag: boolean;
} {
  // Check raw ECG for lead-off / saturation / severe high-frequency muscle/contact noise
  let ecgHighFreqNoiseFlag = false;
  if (rawEcgSamples && rawEcgSamples.length >= 130) {
    const len = Math.min(rawEcgSamples.length, 520);
    const off = rawEcgSamples.length - len;
    let sum = 0;
    let maxAbs = 0;
    let flatRun = 0;
    let maxFlat = 0;
    for (let i = 0; i < len; i++) {
      const v = rawEcgSamples[off + i];
      sum += v;
      if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      if (i > 0 && v === rawEcgSamples[off + i - 1]) {
        flatRun++;
        if (flatRun > maxFlat) maxFlat = flatRun;
      } else {
        flatRun = 0;
      }
    }
    const m = sum / len;
    let varS = 0;
    const heights: number[] = [];
    const jitter: number[] = [];
    for (let i = 0; i < len; i++) {
      const cur = rawEcgSamples[off + i];
      varS += (cur - m) ** 2;
      heights.push(Math.abs(cur - m));
      if (i >= 1 && i < len - 1) {
        jitter.push(Math.abs(cur - (rawEcgSamples[off + i - 1] + cur + rawEcgSamples[off + i + 1]) / 3));
      }
    }
    const std = Math.sqrt(varS / len);
    // Noise between beats, as a share of beat height. Taking the median keeps the steep QRS samples
    // out of it: they made a clean, fast ECG look noisy. Clean strap recordings stay under 0.03
    // even on a hard run, and noise with no heartbeat in it reads about 0.4.
    heights.sort((a, b) => a - b);
    jitter.sort((a, b) => a - b);
    const beatHeight = heights[Math.floor(0.99 * (len - 1))];
    const noiseSd = 1.82 * jitter[jitter.length >> 1];
    if (std < 0.004 || maxAbs > 8 || maxFlat > 12 || noiseSd > 0.16 * beatHeight) {
      ecgHighFreqNoiseFlag = true;
    }
  }

  const series = rec.nnUnsmoothedIntervals;
  const n = series.length;
  if (n < 24) {
    return {
      irregularRhythmDetected: false,
      rhythmPattern: ecgHighFreqNoiseFlag ? 'ELECTRODE_NOISE' : 'NORMAL_SINUS',
      turningPointRatio: 0,
      bigeminyScore: 0,
      ecgHighFreqNoiseFlag
    };
  }

  let mean = 0;
  for (let i = 0; i < n; i++) mean += series[i];
  mean /= n;

  const dRr: number[] = [];
  const nzSigns: number[] = [];
  let sqDiff = 0;
  for (let i = 1; i < n; i++) {
    const d = series[i] - series[i - 1];
    dRr.push(d);
    sqDiff += d * d;
    if (Math.abs(d) > 2.0) nzSigns.push(d > 0 ? 1 : -1);
  }
  const rawRmssd = Math.sqrt(sqDiff / Math.max(1, dRr.length));
  const cvRmssd = rawRmssd / Math.max(300, mean);

  let inflections = 0;
  for (let i = 1; i < nzSigns.length; i++) {
    if (nzSigns[i] * nzSigns[i - 1] < 0) inflections++;
  }
  const turningPointRatio = nzSigns.length >= 8 ? inflections / (nzSigns.length - 1) : 0;

  // Lag-1, Lag-2 (bigeminy), and Lag-3 (trigeminy) autocorrelation of dRR
  let dVar = 0;
  for (let i = 0; i < dRr.length; i++) dVar += dRr[i] * dRr[i];
  const acf = (lag: number) => {
    if (dVar <= 1e-6 || dRr.length <= lag + 4) return 0;
    let cov = 0;
    for (let i = 0; i < dRr.length - lag; i++) cov += dRr[i] * dRr[i + lag];
    return cov / dVar;
  };
  const r1 = acf(1);
  const r2 = acf(2);
  const r3 = acf(3);

  // A slow heart with two or three beats to a breath repeats every two or three beats as well. Early
  // beats move the interval by far more: about 20% of it for mild trigeminy, against under 13% for
  // even a very strong breathing swing.
  const isLargeJump = rawRmssd > 45 && cvRmssd > 0.13;
  const bigeminyDetected = isLargeJump && r1 < -0.58 && r2 > 0.42;
  const trigeminyDetected = isLargeJump && r3 > 0.42 && r1 < -0.25;
  const bigeminyScore = clamp(Math.max(0, -r1 * 0.5 + Math.max(r2, r3) * 0.5), 0, 1);

  const rawN = Math.max(1, rawRr.length);
  const pvcBurden = rec.pvcRawIndices.length / rawN;
  const splineRatio = rec.splineRepairedCount / Math.max(1, n);

  // AFib-like random irregularity: high beat-to-beat inflection rate (>= 0.60, white-noise limit = 0.667)
  // combined with elevated normalized RMSSD dispersion (cvRmssd >= 0.085) and absence of bigeminal lock
  // or of any repeat over the next few beats, which breathing leaves and AFib does not
  const repeats = Math.max(r2, r3, acf(4)) > 0.35;
  const afibLike =
    n >= 30 &&
    !bigeminyDetected &&
    !repeats &&
    turningPointRatio >= 0.60 &&
    cvRmssd >= 0.085;

  if (ecgHighFreqNoiseFlag) {
    return {
      irregularRhythmDetected: false,
      rhythmPattern: 'ELECTRODE_NOISE',
      turningPointRatio,
      bigeminyScore,
      ecgHighFreqNoiseFlag
    };
  }

  if (bigeminyDetected || trigeminyDetected || pvcBurden > 0.05) {
    return {
      irregularRhythmDetected: true,
      rhythmPattern: 'ECTOPY_BIGEMINY',
      turningPointRatio,
      bigeminyScore,
      ecgHighFreqNoiseFlag
    };
  }

  if (afibLike || (splineRatio > 0.12 && cvRmssd >= 0.085 && turningPointRatio >= 0.54)) {
    return {
      irregularRhythmDetected: true,
      rhythmPattern: 'IRREGULAR_AFIB_LIKE',
      turningPointRatio,
      bigeminyScore,
      ecgHighFreqNoiseFlag
    };
  }

  return {
    irregularRhythmDetected: false,
    rhythmPattern: 'NORMAL_SINUS',
    turningPointRatio,
    bigeminyScore,
    ecgHighFreqNoiseFlag
  };
}

/** Build the complete Pillar 4 SanitizerReport from raw beat arrival stream + telemetry context. */
export function buildSanitizerReport(
  rawRr: ArrayLike<number>,
  options: {
    ecgSampleRateHz?: number;
    ecgRmssdMs?: number;
    ppgPttBeatsMs?: ArrayLike<number>;
    bpm?: number;
    stressIndex?: number;
    rawEcgSamples?: ArrayLike<number>;
    ecgRrIntervalsMs?: number[];
  } = {}
): { report: SanitizerReport; nnIntervals: number[]; nnUnsmoothedIntervals: number[] } {
  const rec = reconstructBeatsKamath(rawRr, { ecgRrIntervalsMs: options.ecgRrIntervalsMs });
  const hrt = computeHeartRateTurbulence(rawRr, rec.pvcRawIndices);
  const geo = computeGeometricExtras(rec.nnIntervals);
  const screen = screenPreSanitizedRhythm(rawRr, rec, options.rawEcgSamples);
  const ecgFs = options.ecgSampleRateHz ?? 0;
  const parabolicFitActive = ecgFs > 0 && ecgFs < 250;
  const prv = detectPrvHrvDivergence(
    options.ecgRmssdMs ?? 0,
    options.ppgPttBeatsMs ?? [],
    options.bpm ?? 65,
    options.stressIndex ?? 0
  );

  return {
    nnIntervals: rec.nnIntervals,
    nnUnsmoothedIntervals: rec.nnUnsmoothedIntervals,
    report: {
      totalRawBeats: rawRr.length,
      validNnBeats: rec.nnIntervals.length,
      validEpochPct: rec.validEpochPct,
      epochRejected: rec.epochRejected,
      typeACount: rec.typeACount,
      typeBCount: rec.typeBCount,
      splineRepairedCount: rec.splineRepairedCount,
      maxConsecutiveEctopic: rec.maxConsecutiveEctopic,
      parabolicFitActive,
      ecgSampleRateHz: ecgFs,
      prvDivergenceFlag: prv.prvDivergenceFlag,
      prvDivergenceRatio: prv.prvDivergenceRatio,
      pvcCount: hrt.pvcCount,
      turbulenceOnset: hrt.turbulenceOnset,
      turbulenceSlope: hrt.turbulenceSlope,
      hrtValid: hrt.hrtValid,
      bimodalFlag: geo.bimodalFlag,
      negExpDecayTauMs: geo.negExpDecayTauMs,
      irregularRhythmDetected: screen.irregularRhythmDetected,
      rhythmPattern: screen.rhythmPattern,
      turningPointRatio: screen.turningPointRatio,
      bigeminyScore: screen.bigeminyScore,
      ecgHighFreqNoiseFlag: screen.ecgHighFreqNoiseFlag
    }
  };
}

/**
 * Lightweight post-HRV update of PRV-vs-HRV divergence fields on an already-computed
 * SanitizerReport so `runBeatPipeline` never has to run `reconstructBeatsKamath` twice per beat.
 */
export function updateSanitizerReportPrv(
  baseReport: SanitizerReport,
  ecgRmssdMs: number,
  ppgPttBeatsMs: ArrayLike<number>,
  bpm: number,
  stressIndex: number
): SanitizerReport {
  const prv = detectPrvHrvDivergence(ecgRmssdMs, ppgPttBeatsMs, bpm, stressIndex);
  return {
    ...baseReport,
    prvDivergenceFlag: prv.prvDivergenceFlag,
    prvDivergenceRatio: prv.prvDivergenceRatio
  };
}

/**
 * Variability-Preserving Imputation for fragmented wearable/BLE RR gaps (arXiv:2607.20027v1).
 *
 * Unlike plain linear interpolation (which creates flat deterministic ramps that distort
 * downstream forecasting and entropy), this augments linear gap interpolation with
 * deterministic Box-Muller stochastic jitter matched to local successive-difference SD.
 */
export function imputeRrPreservingVariance(
  rrWithGaps: ArrayLike<number | null | undefined>,
  seed = 42
): number[] {
  const n = rrWithGaps.length;
  if (n === 0) return [];

  const isValid = (v: number | null | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v > 250 && v < 2500;

  const out = new Array<number>(n);
  const validIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = rrWithGaps[i];
    if (isValid(v)) {
      out[i] = v;
      validIndices.push(i);
    } else {
      out[i] = NaN;
    }
  }

  if (validIndices.length === 0) {
    return new Array<number>(n).fill(850);
  }

  // Estimate global fallback successive-difference SD across valid adjacent pairs
  let diffSq = 0;
  let diffCnt = 0;
  for (let i = 1; i < validIndices.length; i++) {
    if (validIndices[i] === validIndices[i - 1] + 1) {
      const d = out[validIndices[i]] - out[validIndices[i - 1]];
      diffSq += d * d;
      diffCnt++;
    }
  }
  const globalSdsd = diffCnt > 0 ? Math.sqrt(diffSq / diffCnt) : 24;

  // Deterministic Mulberry32 + Box-Muller Gaussian generator
  let s = seed >>> 0;
  const randUniform = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randNormal = () => {
    const u1 = Math.max(1e-7, randUniform());
    const u2 = randUniform();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  // Fill leading & trailing gaps with nearest valid value + local jitter
  const firstIdx = validIndices[0];
  for (let i = 0; i < firstIdx; i++) {
    out[i] = clamp(out[firstIdx] + randNormal() * globalSdsd * 0.5, 300, 2000);
  }
  const lastIdx = validIndices[validIndices.length - 1];
  for (let i = lastIdx + 1; i < n; i++) {
    out[i] = clamp(out[lastIdx] + randNormal() * globalSdsd * 0.5, 300, 2000);
  }

  // Fill interior bounded gaps with linear bridge + locally scaled adaptive noise
  for (let k = 0; k < validIndices.length - 1; k++) {
    const a = validIndices[k];
    const b = validIndices[k + 1];
    const gap = b - a - 1;
    if (gap <= 0) continue;

    let localSq = 0;
    let localCnt = 0;
    for (let j = Math.max(1, a - 8); j <= Math.min(n - 1, b + 8); j++) {
      if (Number.isFinite(out[j]) && Number.isFinite(out[j - 1])) {
        const d = out[j] - out[j - 1];
        localSq += d * d;
        localCnt++;
      }
    }
    const localSdsd = localCnt >= 2 ? Math.sqrt(localSq / localCnt) : globalSdsd;
    const sigma = Math.max(4, localSdsd * 0.7);

    const vA = out[a];
    const vB = out[b];
    for (let step = 1; step <= gap; step++) {
      const frac = step / (gap + 1);
      const base = vA + (vB - vA) * frac;
      // Taper jitter near boundaries for smooth continuity
      const env = Math.sin(Math.PI * frac);
      out[a + step] = clamp(base + randNormal() * sigma * (0.55 + 0.45 * env), 300, 2000);
    }
  }

  return out;
}
