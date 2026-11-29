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
 *     day/night bimodality detector
 */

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
  typeACount: number;
  typeBCount: number;
  splineRepairedCount: number;
  maxConsecutiveEctopic: number;
  validEpochPct: number;
  epochRejected: boolean;
  /** Indices in the raw beat stream where spontaneous PVC candidates were spotted */
  pvcRawIndices: number[];
}

/**
 * 1. Kamath & Cheung Hybrid Type A / Type B Beat Reconstructor.
 *
 * Replaces naive 20% prematurity cutoffs (which clip brisk vagal jumps and fail on
 * repeated mistriggers) with structural trigger repair + bounded spline interpolation.
 */
export function reconstructBeatsKamath(rawRr: ArrayLike<number>): KamathReconstructionResult {
  const raw: number[] = [];
  for (let i = 0; i < rawRr.length; i++) {
    const v = rawRr[i];
    if (Number.isFinite(v) && v > 150 && v < 4000) raw.push(v);
  }
  const nRaw = raw.length;
  if (nRaw < 5) {
    return {
      nnIntervals: raw.filter(v => v >= 300 && v <= 2000),
      typeACount: 0,
      typeBCount: 0,
      splineRepairedCount: 0,
      maxConsecutiveEctopic: 0,
      validEpochPct: nRaw > 0 ? 100 : 0,
      epochRejected: false,
      pvcRawIndices: []
    };
  }

  // Estimate modal RR over physiologically plausible beats
  const plausible = raw.filter(v => v >= 350 && v <= 1800);
  const modalRr = plausible.length > 0 ? median(plausible) : 850;

  // Tap pre-sanitized PVCs before Type A/B repair:
  // Classic PVC signature: premature beat <= 0.80 * localRef followed by compensatory pause >= 1.15 * localRef
  const pvcRawIndices: number[] = [];
  for (let i = 2; i < nRaw - 2; i++) {
    const ref = 0.5 * (raw[i - 2] + raw[i - 1]);
    if (ref < 400 || ref > 1600) continue;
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

  // Pass 1: Hybrid Type A (false T-wave double trigger) and Type B (missed trigger ~2x modal) repair
  const stage1: number[] = [];
  const stage1Repaired: number[] = [];
  let typeACount = 0;
  let typeBCount = 0;

  let i = 0;
  while (i < nRaw) {
    const cur = raw[i];
    const localSlice = stage1.length >= 4 ? stage1.slice(-6) : plausible.slice(0, 12);
    const localRef = localSlice.length > 0 ? median(localSlice) : modalRr;

    // Type A: False T-wave trigger -> two consecutive abnormally short beats summing close to localRef
    if (
      i + 1 < nRaw &&
      cur < 0.68 * localRef &&
      raw[i + 1] < 0.78 * localRef &&
      Math.abs(cur + raw[i + 1] - localRef) <= 0.25 * localRef
    ) {
      stage1.push(cur + raw[i + 1]);
      stage1Repaired.push(1);
      typeACount++;
      i += 2;
      continue;
    }

    // Type B: Missed R-wave trigger -> merged ~2x (or 3x) modal interval -> subdivide cleanly
    if (cur >= 1.75 * localRef && cur <= 2.35 * localRef) {
      const half = cur / 2;
      stage1.push(half, half);
      stage1Repaired.push(1, 1);
      typeBCount++;
      i += 1;
      continue;
    }
    if (cur > 2.35 * localRef && cur <= 3.35 * localRef) {
      const third = cur / 3;
      stage1.push(third, third, third);
      stage1Repaired.push(1, 1, 1);
      typeBCount++;
      i += 1;
      continue;
    }

    stage1.push(cur);
    stage1Repaired.push(0);
    i += 1;
  }

  // Pass 2: Mark isolated ectopic / non-physiological beats using local median + adaptive tolerance
  // (preserves brisk legitimate vagal jumps up to ~28% while catching ectopics)
  const n1 = stage1.length;
  const isBad = new Uint8Array(n1);
  for (let k = 0; k < n1; k++) {
    const v = stage1[k];
    if (v < 300 || v > 2000) {
      isBad[k] = 1;
      continue;
    }
    const neigh: number[] = [];
    for (let j = Math.max(0, k - 3); j <= Math.min(n1 - 1, k + 3); j++) {
      if (j !== k && stage1[j] >= 300 && stage1[j] <= 2000) neigh.push(stage1[j]);
    }
    if (neigh.length >= 3) {
      const locMed = median(neigh);
      // Adaptive tolerance: 24% or 220 ms (prevents clipping deep RSA beats at slow HR)
      const tol = Math.max(0.24 * locMed, 190);
      if (Math.abs(v - locMed) > tol) isBad[k] = 1;
    }
  }

  // Pass 3: Linear-spline interpolation strictly when <= 4 consecutive beats are affected
  const nnIntervals: number[] = [];
  let splineRepairedCount = 0;
  let maxConsecutiveEctopic = 0;
  let validCount = 0;

  let idx = 0;
  while (idx < n1) {
    if (!isBad[idx]) {
      nnIntervals.push(stage1[idx]);
      if (!stage1Repaired[idx]) validCount++;
      idx++;
      continue;
    }
    let runEnd = idx;
    while (runEnd < n1 && isBad[runEnd]) runEnd++;
    const runLen = runEnd - idx;
    if (runLen > maxConsecutiveEctopic) maxConsecutiveEctopic = runLen;

    if (runLen <= 4 && idx > 0 && runEnd < n1) {
      // Linear spline across the gap
      const y0 = stage1[idx - 1];
      const y1 = stage1[runEnd];
      for (let m = 1; m <= runLen; m++) {
        nnIntervals.push(y0 + ((y1 - y0) * m) / (runLen + 1));
        splineRepairedCount++;
      }
    }
    // Runs > 4 consecutive bad beats are dropped (not synthesized)
    idx = runEnd;
  }

  // 5-minute epoch validity check (< 80% native valid NN => reject epoch)
  const validEpochPct = nRaw > 0 ? clamp((validCount / nRaw) * 100, 0, 100) : 0;
  const epochRejected = nRaw >= 40 && validEpochPct < 80;

  return {
    nnIntervals,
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

/**
 * 5. Artifact-Immune Geometric Extras:
 *  - Day/Night Bimodality Detector (Hartigan-like dual-peak KDE/histogram separation)
 *  - Negative-Exponential Interpolation of successive-difference histogram |RR_{i+1} - RR_i|
 *    estimating exponential decay constant tau (ms) robust to isolated outlier tails
 */
export function computeGeometricExtras(rrMs: ArrayLike<number>): {
  bimodalFlag: boolean;
  negExpDecayTauMs: number;
} {
  const n = rrMs.length;
  if (n < 30) return { bimodalFlag: false, negExpDecayTauMs: 0 };

  // 1. Bimodality check via 40 ms histogram smoothed with [0.25, 0.5, 0.25] kernel
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < n; i++) {
    if (rrMs[i] < minV) minV = rrMs[i];
    if (rrMs[i] > maxV) maxV = rrMs[i];
  }
  let bimodalFlag = false;
  if (maxV - minV >= 160) {
    const binW = 40;
    const nBins = Math.min(40, Math.ceil((maxV - minV) / binW) + 1);
    const hist = new Float64Array(nBins);
    for (let i = 0; i < n; i++) {
      const b = clamp(Math.floor((rrMs[i] - minV) / binW), 0, nBins - 1);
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
      if (sm[i] > prev && sm[i] >= next && sm[i] >= n * 0.06) {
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

/** Build the complete Pillar 4 SanitizerReport from raw beat arrival stream + telemetry context. */
export function buildSanitizerReport(
  rawRr: ArrayLike<number>,
  options: {
    ecgSampleRateHz?: number;
    ecgRmssdMs?: number;
    ppgPttBeatsMs?: ArrayLike<number>;
    bpm?: number;
    stressIndex?: number;
  } = {}
): { report: SanitizerReport; nnIntervals: number[] } {
  const rec = reconstructBeatsKamath(rawRr);
  const hrt = computeHeartRateTurbulence(rawRr, rec.pvcRawIndices);
  const geo = computeGeometricExtras(rec.nnIntervals);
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
      negExpDecayTauMs: geo.negExpDecayTauMs
    }
  };
}
