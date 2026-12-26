/**
 * 2024-2026 Frontier HRV DSP Engine
 *
 * Pure, dependency-free TypeScript algorithms implementing:
 *  1. Dynamical Detrended Fluctuation Analysis (DDFA alpha_tilde(t)) + HRVT1/HRVT2
 *     thresholds (0.75 / 0.50) & Long COVID PEM overexertion pacing flag
 *     (PMC13778182, PMC10875128, PMC13759688)
 *  2. Threshold-free Distribution Entropy (DistEn / mDE) separating cardiovascular
 *     complexity from SampEn randomness, plus normalization-invariant Multiscale
 *     Entropy Rate (h) decay slope (PMC9954876, arXiv:2603.04074v1)
 *  3. High-Order Network Physiology: Multivariate Gaussian O-Information (Omega),
 *     channel gradients, and MMI Partial Information Decomposition (PID) across
 *     RR, Respiration, and Vascular/Mayer dynamics (PMC10803408, PMC11573414,
 *     PMC12511034, PMC7512533)
 *  4. Dynamic Second-Order HRV (IQRRMSSD) low-burden ectopy sensitivity & C-GRASP
 *     clinical guardrails (Individualized Delta Z-score priority, RSA-in-LF < 9 bpm,
 *     short-window nonlinear gate, optical PRV posture divergence, single-shot
 *     stress exclusion notice) (arXiv:2610.35843v2, arXiv:2601.10342v1,
 *     arXiv:2502.07535v1, arXiv:2602.03886v4, PMC11539922)
 */

import { TASK_FORCE_LF_HF_BOUNDARY_BPM } from './rhythmSmoothness.ts';
import type {
  DdfaMetrics,
  DistEntropyMetrics,
  DynamicHrvGuardrailMetrics,
  HighOrderInfoMetrics
} from '../types';

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

function sanitizeRr(rrMs: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < rrMs.length; i++) {
    const v = rrMs[i];
    if (Number.isFinite(v) && v >= 280 && v <= 2200) out.push(v);
  }
  return out;
}

function meanArr(a: ArrayLike<number>): number {
  const n = a.length;
  if (n === 0) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i];
  return s / n;
}

function stdDevArr(a: ArrayLike<number>): number {
  const n = a.length;
  if (n < 2) return 0;
  const m = meanArr(a);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i] - m;
    s += d * d;
  }
  return Math.sqrt(s / (n - 1));
}

function olsSlope(xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const mx = meanArr(xs);
  const my = meanArr(ys);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    sxx += dx * dx;
    sxy += dx * (ys[i] - my);
  }
  return sxx > 1e-12 ? sxy / sxx : 0;
}

/**
 * Short-scale DFA-1 exponent alpha_1 over scales n in [4..16] beats
 * using forward + backward non-overlapping linear detrending.
 */
export function dfaAlpha1(segment: ArrayLike<number>): number {
  const N = segment.length;
  if (N < 16) return 1.0;

  let m = 0;
  for (let i = 0; i < N; i++) m += segment[i];
  m /= N;

  const Y = new Float64Array(N);
  let acc = 0;
  for (let i = 0; i < N; i++) {
    acc += segment[i] - m;
    Y[i] = acc;
  }

  const maxBox = Math.min(16, Math.floor(N / 4));
  if (maxBox < 4) return 1.0;

  const logScales: number[] = [];
  const logFlucts: number[] = [];

  for (let box = 4; box <= maxBox; box++) {
    const nSeg = Math.floor(N / box);
    if (nSeg < 2) continue;

    // OLS constants for x = 0 .. box-1
    const mx = 0.5 * (box - 1);
    const varX = (box * (box * box - 1)) / 12;

    let sqErrSum = 0;
    let totalPts = 0;

    // Forward pass + backward pass to avoid losing tail samples on short windows
    for (let dir = 0; dir < 2; dir++) {
      const baseOffset = dir === 0 ? 0 : N - nSeg * box;
      if (dir === 1 && baseOffset === 0) continue;
      for (let s = 0; s < nSeg; s++) {
        const start = baseOffset + s * box;
        let sy = 0;
        let sxy = 0;
        for (let k = 0; k < box; k++) {
          const y = Y[start + k];
          sy += y;
          sxy += k * y;
        }
        const my = sy / box;
        // varX = (box * (box^2 - 1)) / 12 is already S_xx = sum((k - mx)^2); do NOT multiply by box again.
        const slope = varX > 1e-12 ? (sxy - box * mx * my) / varX : 0;
        const intercept = my - slope * mx;
        for (let k = 0; k < box; k++) {
          const err = Y[start + k] - (intercept + slope * k);
          sqErrSum += err * err;
        }
        totalPts += box;
      }
    }

    const rms = totalPts > 0 ? Math.sqrt(sqErrSum / totalPts) : 0;
    if (rms > 1e-9) {
      logScales.push(Math.log(box));
      logFlucts.push(Math.log(rms));
    }
  }

  if (logScales.length < 3) return 1.0;
  return clamp(olsSlope(logScales, logFlucts), 0.1, 2.2);
}

/**
 * Short-scale DFA-2 (quadratic orthogonal polynomial detrending) over scales n in [4..16] beats
 * using forward + backward non-overlapping windows.
 *
 * Orthogonal discrete Legendre basis on u_k = k - (L-1)/2:
 *   phi_0(k) = 1,  ||phi_0||^2 = L
 *   phi_1(k) = u_k, ||phi_1||^2 = L(L^2 - 1) / 12
 *   phi_2(k) = u_k^2 - (L^2 - 1)/12, ||phi_2||^2 = L(L^2 - 1)(L^2 - 4) / 180
 *
 * Eliminates both linear and parabolic mean-HR ramp bias during rapid 60->145 BPM exercise
 * transitions while preserving alpha ~ 1.0 on 1/f pink and alpha ~ 0.5 on white noise.
 */
export function dfaAlpha2(segment: ArrayLike<number>): number {
  const N = segment.length;
  if (N < 16) return 1.0;

  let m = 0;
  for (let i = 0; i < N; i++) m += segment[i];
  m /= N;

  const Y = new Float64Array(N);
  let acc = 0;
  for (let i = 0; i < N; i++) {
    acc += segment[i] - m;
    Y[i] = acc;
  }

  const maxBox = Math.min(20, Math.floor(N / 4));
  if (maxBox < 8) return dfaAlpha1(segment);

  const logScales: number[] = [];
  const logFlucts: number[] = [];

  // Kantelhardt et al. (2001): DFA-2 starts at s >= p + 4 = 6 with standard 1/s self-similar scaling
  for (let box = 6; box <= maxBox; box++) {
    const nSeg = Math.floor(N / box);
    if (nSeg < 2) continue;

    const mid = 0.5 * (box - 1);
    const mu2 = (box * box - 1) / 12;
    const norm1 = box * mu2;
    const norm2 = (box * (box * box - 1) * (box * box - 4)) / 180;

    let sqErrSum = 0;
    let totalPts = 0;

    for (let dir = 0; dir < 2; dir++) {
      const baseOffset = dir === 0 ? 0 : N - nSeg * box;
      if (dir === 1 && baseOffset === 0) continue;
      for (let s = 0; s < nSeg; s++) {
        const start = baseOffset + s * box;
        let sy = 0;
        let su1 = 0;
        let su2 = 0;
        for (let k = 0; k < box; k++) {
          const y = Y[start + k];
          const u = k - mid;
          sy += y;
          su1 += u * y;
          su2 += (u * u - mu2) * y;
        }
        const c0 = sy / box;
        const c1 = norm1 > 1e-12 ? su1 / norm1 : 0;
        const c2 = norm2 > 1e-12 ? su2 / norm2 : 0;
        for (let k = 0; k < box; k++) {
          const u = k - mid;
          const fit = c0 + c1 * u + c2 * (u * u - mu2);
          const err = Y[start + k] - fit;
          sqErrSum += err * err;
        }
        totalPts += box;
      }
    }

    const rms = totalPts > 0 ? Math.sqrt(sqErrSum / totalPts) : 0;
    if (rms > 1e-9) {
      logScales.push(Math.log(box));
      logFlucts.push(Math.log(rms));
    }
  }

  if (logScales.length < 3) return 1.0;
  return clamp(olsSlope(logScales, logFlucts), 0.1, 2.2);
}

/**
 * 1. Dynamical Detrended Fluctuation Analysis (DDFA) with HRVT1 (0.75) / HRVT2 (0.50)
 * thresholds, DFA-2 quadratic ramp immunity, and slow-breathing pacing zone awareness.
 */
export function computeDdfa(
  rrMs: ArrayLike<number>,
  options: {
    windowBeats?: number;
    stepBeats?: number;
    detrendOrder?: 1 | 2;
    respRateBpm?: number;
    pacerActive?: boolean;
    /** Effort zones come from exercise tests. At rest the same alpha says nothing about strain. */
    exercising?: boolean;
  } = {}
): DdfaMetrics {
  const detrendOrder: 1 | 2 = options.detrendOrder ?? 2;
  const empty: DdfaMetrics = {
    ready: false,
    alphaT: 0,
    alphaSlopePerMin: 0,
    hrvtZone: 'CALIBRATING',
    pemOverexertionRisk: false,
    belowVt1Pct: 0,
    detrendOrder,
    zoneSuppressedByPacing: false,
    provisionalWindow: true,
    trajectory: []
  };

  const clean = sanitizeRr(rrMs);
  if (clean.length < 36) return empty;

  const evalDfa = detrendOrder === 2 ? dfaAlpha2 : dfaAlpha1;
  const series = clean.length > 300 ? clean.slice(-300) : clean;
  const N = series.length;
  const provisionalWindow = clean.length < 120;
  const winBeats = Math.min(options.windowBeats ?? 60, N);
  const stepBeats = Math.max(4, options.stepBeats ?? 10);

  // Cumulative beat timestamps in seconds (relative to start of working series)
  const beatTSec = new Float64Array(N);
  let tAcc = 0;
  for (let i = 0; i < N; i++) {
    tAcc += series[i] / 1000;
    beatTSec[i] = tAcc;
  }

  const trajectory: { tSec: number; alpha: number }[] = [];
  if (N < 60) {
    const a = evalDfa(series);
    trajectory.push({ tSec: Number(beatTSec[N - 1].toFixed(2)), alpha: Number(a.toFixed(4)) });
  } else {
    for (let end = winBeats; end <= N; end += stepBeats) {
      const seg = series.slice(end - winBeats, end);
      const a = evalDfa(seg);
      trajectory.push({
        tSec: Number(beatTSec[end - 1].toFixed(2)),
        alpha: Number(a.toFixed(4))
      });
    }
    // Ensure final tail beat is always represented
    const lastCovered = winBeats + Math.floor((N - winBeats) / stepBeats) * stepBeats;
    if (lastCovered < N) {
      const seg = series.slice(N - winBeats, N);
      const a = evalDfa(seg);
      trajectory.push({
        tSec: Number(beatTSec[N - 1].toFixed(2)),
        alpha: Number(a.toFixed(4))
      });
    }
  }

  const capped = trajectory.length > 24 ? trajectory.slice(-24) : trajectory;
  const mLen = capped.length;
  const alphaT =
    mLen >= 3
      ? 0.2 * capped[mLen - 3].alpha + 0.3 * capped[mLen - 2].alpha + 0.5 * capped[mLen - 1].alpha
      : capped[mLen - 1].alpha;

  let alphaSlopePerMin = 0;
  if (mLen >= 2) {
    const tail = capped.slice(-Math.min(6, mLen));
    const xs = tail.map(p => p.tSec);
    const ys = tail.map(p => p.alpha);
    alphaSlopePerMin = clamp(olsSlope(xs, ys) * 60, -5, 5);
  }

  let belowCnt = 0;
  for (let i = 0; i < mLen; i++) {
    if (capped[i].alpha < 0.75) belowCnt++;
  }
  const belowVt1Pct = (belowCnt / mLen) * 100;

  const slowBreathingActive =
    Boolean(options.pacerActive) ||
    (options.respRateBpm !== undefined && options.respRateBpm > 2 && options.respRateBpm < TASK_FORCE_LF_HF_BOUNDARY_BPM);

  const lastThreeBelow =
    mLen >= 3 &&
    capped[mLen - 1].alpha < 0.75 &&
    capped[mLen - 2].alpha < 0.75 &&
    capped[mLen - 3].alpha < 0.75;
  const exercising = options.exercising ?? true;
  const pemOverexertionRisk =
    exercising && !slowBreathingActive && (lastThreeBelow || (mLen >= 4 && belowVt1Pct >= 60));

  let hrvtZone: DdfaMetrics['hrvtZone'] = 'AEROBIC_BELOW_VT1';
  let zoneSuppressedByPacing = false;
  if (!exercising) {
    hrvtZone = 'RESTING';
    zoneSuppressedByPacing = slowBreathingActive && alphaT > 1.25;
  } else if (alphaT > 1.25) {
    if (slowBreathingActive) {
      // Coherent 0.08-0.10 Hz RSA naturally elevates short-scale alpha(t) > 1.25; never mislabel as RIGID_OVERLOAD
      hrvtZone = 'AEROBIC_BELOW_VT1';
      zoneSuppressedByPacing = true;
    } else {
      hrvtZone = 'RIGID_OVERLOAD';
    }
  } else if (alphaT >= 0.75) {
    hrvtZone = 'AEROBIC_BELOW_VT1';
  } else if (alphaT >= 0.5) {
    hrvtZone = 'TRANSITION_VT1_VT2';
  } else {
    hrvtZone = 'ANAEROBIC_ABOVE_VT2';
  }

  return {
    ready: true,
    alphaT,
    alphaSlopePerMin,
    hrvtZone,
    pemOverexertionRisk,
    belowVt1Pct,
    detrendOrder,
    zoneSuppressedByPacing,
    provisionalWindow,
    trajectory: capped
  };
}

/**
 * 2A. Threshold-Free Distribution Entropy (DistEn, Li et al. / PMC9954876).
 * Strictly invariant to affine rescaling (y = a*x + b for a > 0) because distances
 * are normalized by empirical [minD, maxD].
 */
export function computeDistributionEntropy(
  data: ArrayLike<number>,
  m = 2,
  bins = 64
): number {
  const rawN = data.length;
  if (rawN < m + 6) return 0;

  const N = Math.min(rawN, 240);
  const start = rawN - N;
  const limit = N - m + 1;
  if (limit < 4) return 0;

  const nPairs = (limit * (limit - 1)) / 2;
  const dists = new Float64Array(nPairs);
  let idx = 0;
  let minD = Infinity;
  let maxD = -Infinity;

  for (let i = 0; i < limit; i++) {
    for (let j = i + 1; j < limit; j++) {
      let dMax = 0;
      for (let k = 0; k < m; k++) {
        const d = Math.abs(data[start + i + k] - data[start + j + k]);
        if (d > dMax) dMax = d;
      }
      dists[idx++] = dMax;
      if (dMax < minD) minD = dMax;
      if (dMax > maxD) maxD = dMax;
    }
  }

  const spanFull = maxD - minD;
  if (!Number.isFinite(spanFull) || spanFull <= 1e-12) return 0;

  // Winsorize pairwise distances to [p01, p94] for N_pairs >= 50 (preserves positive affine invariance
  // while excluding up to 4/N (~3-6%) distance pairs contaminated by a single ectopic/outlier beat).
  let loD = minD;
  let hiD = maxD;
  if (nPairs >= 50) {
    const sorted = Float64Array.from(dists).sort();
    const p01 = sorted[Math.floor(0.01 * (nPairs - 1))];
    const p94 = sorted[Math.floor(0.94 * (nPairs - 1))];
    if (p94 - p01 > 1e-12) {
      loD = p01;
      hiD = p94;
    }
  }
  const span = hiD - loD;
  if (!Number.isFinite(span) || span <= 1e-12) return 0;

  // Affine-invariant count of distinct normalized distance levels to prevent 130 Hz
  // discretization bin-sparsity collapse when uniqueDistances < bins.
  const normLevels = new Set<number>();
  for (let i = 0; i < nPairs; i++) {
    const dClamp = Math.max(loD, Math.min(hiD, dists[i]));
    normLevels.add(Math.round(((dClamp - loD) / span) * 1_000_000));
    if (normLevels.size >= bins) break;
  }
  const effBins = Math.min(bins, Math.max(8, normLevels.size));

  const counts = new Uint32Array(effBins);
  for (let i = 0; i < nPairs; i++) {
    const dClamp = Math.max(loD, Math.min(hiD, dists[i]));
    const norm = (dClamp - loD) / span;
    const b = Math.min(effBins - 1, Math.max(0, Math.floor(norm * effBins)));
    counts[b]++;
  }

  let shannon = 0;
  for (let b = 0; b < effBins; b++) {
    if (counts[b] > 0) {
      const p = counts[b] / nPairs;
      shannon -= p * Math.log2(p);
    }
  }
  const denom = Math.log2(effBins);
  return denom > 0 ? clamp(shannon / denom, 0, 1) : 0;
}

/**
 * Quantile-symbolized conditional entropy rate h(tau) in [0, 1].
 * Mid-rank tie assignment makes h strictly invariant to positive affine scaling AND
 * immune to artificial monotonic rank ramps on quantized ties (e.g. 130 Hz steps).
 */
function quantileEntropyRate(series: ArrayLike<number>, qAlphabet = 6): number {
  const N = series.length;
  if (N < 16) return 0;

  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < N; i++) {
    if (series[i] < minV) minV = series[i];
    if (series[i] > maxV) maxV = series[i];
  }
  const span = maxV - minV;
  if (!Number.isFinite(span) || span <= 1e-12) return 0;
  const tieTol = span * 1e-9;

  const order = new Array<number>(N);
  for (let i = 0; i < N; i++) order[i] = i;
  order.sort((a, b) => series[a] - series[b]);

  // Assign mean rank (firstRank + lastRank) / 2 to all tied values
  const sym = new Uint8Array(N);
  let rStart = 0;
  while (rStart < N) {
    let rEnd = rStart;
    const refVal = series[order[rStart]];
    while (rEnd + 1 < N && Math.abs(series[order[rEnd + 1]] - refVal) <= tieTol) {
      rEnd++;
    }
    const midRank = 0.5 * (rStart + rEnd);
    const q = Math.min(qAlphabet - 1, Math.floor((midRank * qAlphabet) / N));
    for (let r = rStart; r <= rEnd; r++) {
      sym[order[r]] = q;
    }
    rStart = rEnd + 1;
  }

  const margCounts = new Uint32Array(qAlphabet);
  const jointCounts = new Uint32Array(qAlphabet * qAlphabet);
  const transitions = N - 1;
  for (let i = 0; i < transitions; i++) {
    const s0 = sym[i];
    const s1 = sym[i + 1];
    margCounts[s0]++;
    jointCounts[s0 * qAlphabet + s1]++;
  }

  let hMarg = 0;
  let kMarg = 0;
  for (let a = 0; a < qAlphabet; a++) {
    if (margCounts[a] > 0) {
      kMarg++;
      const p = margCounts[a] / transitions;
      hMarg -= p * Math.log2(p);
    }
  }

  let hJoint = 0;
  let kJoint = 0;
  for (let idx = 0; idx < qAlphabet * qAlphabet; idx++) {
    if (jointCounts[idx] > 0) {
      kJoint++;
      const p = jointCounts[idx] / transitions;
      hJoint -= p * Math.log2(p);
    }
  }

  // Miller-Madow finite-sample correction for discrete transitions
  const mmBias = (kJoint - kMarg) / (2 * transitions * Math.LN2);
  const condEntropyBits = Math.max(0, hJoint - hMarg + mmBias);
  return clamp(condEntropyBits / Math.log2(qAlphabet), 0, 1);
}

/**
 * 2B. Multiscale DistEn (complexity) vs SampEn (randomness) + Normalization-Invariant
 * Multiscale Entropy Rate (h) Decay Slope.
 */
export function computeDistAndRateEntropy(
  rrMs: ArrayLike<number>,
  sampEn = 0,
  maxScale = 5,
  alpha1?: number
): DistEntropyMetrics {
  const empty: DistEntropyMetrics = {
    ready: false,
    distEn: 0,
    scales: [],
    mde: [],
    entropyRateScales: [],
    entropyRateH: [],
    entropyRateDecaySlope: 0,
    quantizationFloorWarning: false,
    uniqueRrLevels: 0,
    provisionalWindow: true,
    quadrant: 'CALIBRATING'
  };

  const clean = sanitizeRr(rrMs);
  if (clean.length < 28) return empty;

  const series = clean.length > 400 ? clean.slice(-400) : clean;
  const N = series.length;
  const provisionalWindow = clean.length < 120;

  // Count distinct normalized RR levels (affine-invariant) to detect 130 Hz quantization floor
  let minS = Infinity;
  let maxS = -Infinity;
  for (let i = 0; i < N; i++) {
    if (series[i] < minS) minS = series[i];
    if (series[i] > maxS) maxS = series[i];
  }
  const sSpan = maxS - minS;
  const rrLevels = new Set<number>();
  if (sSpan > 1e-9) {
    for (let i = 0; i < N; i++) {
      rrLevels.add(Math.round(((series[i] - minS) / sSpan) * 100_000));
    }
  }
  const uniqueRrLevels = rrLevels.size;
  const quantizationFloorWarning = uniqueRrLevels > 0 && uniqueRrLevels < 10;

  const scales: number[] = [];
  const mde: number[] = [];
  const entropyRateScales: number[] = [];
  const entropyRateH: number[] = [];

  for (let tau = 1; tau <= maxScale; tau++) {
    const len = Math.floor(N / tau);
    if (len < 16) break;
    const cg = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      let s = 0;
      const base = i * tau;
      for (let j = 0; j < tau; j++) s += series[base + j];
      cg[i] = s / tau;
    }

    const de = computeDistributionEntropy(cg, 2, 64);
    scales.push(tau);
    mde.push(Number(de.toFixed(4)));

    if (len >= 18) {
      const hTau = quantileEntropyRate(cg, 6);
      entropyRateScales.push(tau);
      entropyRateH.push(Number(hTau.toFixed(4)));
    }
  }

  if (scales.length === 0) return empty;
  const distEn = mde[0];
  const h1 = entropyRateH.length > 0 ? entropyRateH[0] : 0;
  const entropyRateDecaySlope =
    entropyRateScales.length >= 3 ? olsSlope(entropyRateScales, entropyRateH) : 0;
  const effAlpha1 =
    alpha1 !== undefined && alpha1 > 0 ? alpha1 : Math.min(dfaAlpha1(series), dfaAlpha2(series));

  let quadrant: DistEntropyMetrics['quadrant'] = 'CALIBRATING';
  if (quantizationFloorWarning) {
    quadrant = 'CALIBRATING';
  } else if (effAlpha1 < 0.65 && (h1 >= 0.86 || sampEn >= 1.25)) {
    // Uncorrelated white-noise / erratic rhythm (DFA alpha ~ 0.5 + high fine-scale entropy rate)
    quadrant = 'RANDOM_DECOUPLED';
  } else {
    const effEntropy = sampEn > 0 ? sampEn : h1 * 1.45;
    if (distEn >= 0.72 && effEntropy >= 1.0) quadrant = 'COMPLEX_ADAPTIVE';
    else if (distEn >= 0.72 && effEntropy < 1.0) quadrant = 'COMPLEX_ORDERED';
    else if (distEn < 0.72 && effEntropy >= 1.0) quadrant = 'RANDOM_DECOUPLED';
    else quadrant = 'RIGID_COLLAPSED';
  }

  return {
    ready: !quantizationFloorWarning,
    distEn,
    scales,
    mde,
    entropyRateScales,
    entropyRateH,
    entropyRateDecaySlope,
    quantizationFloorWarning,
    uniqueRrLevels,
    provisionalWindow,
    quadrant
  };
}

/**
 * 3. Direct Multivariate Gaussian O-Information (Omega) & MMI Partial Information Decomposition (PID).
 *
 * Omega > 0 => Redundancy-dominated (shared common-driver / fault-tolerant pacing).
 * Omega < 0 => Synergy-dominated (emergent multi-channel integration).
 * Channel gradients split Omega proportionally by each variable's Markov blanket coupling I(V_i; V_{-i})
 * so gradRr + gradResp + gradVascular == oInfoNats.
 */
export function computeGaussianOInfoAndPid(
  targetRr: ArrayLike<number>,
  driverResp: ArrayLike<number>,
  driverVasc: ArrayLike<number>,
  source: HighOrderInfoMetrics['source'] = 'TRIVARIATE_MAYER_PROXY'
): HighOrderInfoMetrics {
  const empty: HighOrderInfoMetrics = {
    ready: false,
    source,
    oInfoNats: 0,
    gradRr: 0,
    gradResp: 0,
    gradVascular: 0,
    pidUniqueResp: 0,
    pidUniqueVascular: 0,
    pidRedundancy: 0,
    pidSynergy: 0,
    totalTargetInfo: 0,
    regime: 'CALIBRATING'
  };

  const n = Math.min(targetRr.length, driverResp.length, driverVasc.length);
  if (n < 20) return empty;

  const s0 = targetRr.length - n;
  const s1 = driverResp.length - n;
  const s2 = driverVasc.length - n;

  const X = new Float64Array(n);
  const Y = new Float64Array(n);
  const Z = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const xv = targetRr[s0 + i];
    const yv = driverResp[s1 + i];
    const zv = driverVasc[s2 + i];
    if (!Number.isFinite(xv) || !Number.isFinite(yv) || !Number.isFinite(zv)) return empty;
    X[i] = xv;
    Y[i] = yv;
    Z[i] = zv;
  }

  const sdX = stdDevArr(X);
  const sdY = stdDevArr(Y);
  const sdZ = stdDevArr(Z);
  if (!(sdX > 1e-9) || !(sdY > 1e-9) || !(sdZ > 1e-9)) return empty;

  const mX = meanArr(X);
  const mY = meanArr(Y);
  const mZ = meanArr(Z);

  let rXY = 0;
  let rXZ = 0;
  let rYZ = 0;
  for (let i = 0; i < n; i++) {
    const zx = (X[i] - mX) / sdX;
    const zy = (Y[i] - mY) / sdY;
    const zz = (Z[i] - mZ) / sdZ;
    rXY += zx * zy;
    rXZ += zx * zz;
    rYZ += zy * zz;
  }
  const denom = n - 1;
  rXY = clamp(rXY / denom, -0.999, 0.999);
  rXZ = clamp(rXZ / denom, -0.999, 0.999);
  rYZ = clamp(rYZ / denom, -0.999, 0.999);

  // Tikhonov ridge guarantees strict positive-definiteness of 2x2 and 3x3 correlation matrices
  const ridge = 1e-4;
  const diag = 1 + ridge;
  const det2 = (r: number) => Math.max(1e-8, diag * diag - r * r);
  const detXY = det2(rXY);
  const detXZ = det2(rXZ);
  const detYZ = det2(rYZ);

  const detXYZ = Math.max(
    1e-9,
    diag * diag * diag +
      2 * rXY * rXZ * rYZ -
      diag * (rXY * rXY + rXZ * rXZ + rYZ * rYZ)
  );

  // Gaussian O-Information: Omega = TC - DTC = 0.5 * ln(detXYZ / (detXY * detXZ * detYZ))
  const oInfoNats = clamp(0.5 * Math.log(detXYZ / (detXY * detXZ * detYZ)), -6, 6);

  // Pairwise and total mutual informations (nats) with target X = RR
  const iXY = Math.max(0, 0.5 * Math.log((diag * diag) / detXY));
  const iXZ = Math.max(0, 0.5 * Math.log((diag * diag) / detXZ));
  const iXGivenYZ = Math.max(0, 0.5 * Math.log((diag * detYZ) / detXYZ));
  const iYGivenXZ = Math.max(0, 0.5 * Math.log((diag * detXZ) / detXYZ));
  const iZGivenXY = Math.max(0, 0.5 * Math.log((diag * detXY) / detXYZ));

  const sumBlanket = iXGivenYZ + iYGivenXZ + iZGivenXY;
  const gradRr = sumBlanket > 1e-9 ? oInfoNats * (iXGivenYZ / sumBlanket) : 0;
  const gradResp = sumBlanket > 1e-9 ? oInfoNats * (iYGivenXZ / sumBlanket) : 0;
  const gradVascular = sumBlanket > 1e-9 ? oInfoNats * (iZGivenXY / sumBlanket) : 0;

  // Barrett (2015) MMI Gaussian PID
  const pidRedundancy = Math.min(iXY, iXZ);
  const pidUniqueResp = Math.max(0, iXY - pidRedundancy);
  const pidUniqueVascular = Math.max(0, iXZ - pidRedundancy);
  const pidSynergy = Math.max(0, iXGivenYZ - iXY - iXZ + pidRedundancy);

  let regime: HighOrderInfoMetrics['regime'] = 'BALANCED';
  if (iXGivenYZ < 0.03) regime = 'DECOUPLED';
  else if (oInfoNats > 0.04) regime = 'REDUNDANCY_DOMINANT';
  else if (oInfoNats < -0.04) regime = 'SYNERGY_DOMINANT';

  return {
    ready: true,
    source,
    oInfoNats,
    gradRr,
    gradResp,
    gradVascular,
    pidUniqueResp,
    pidUniqueVascular,
    pidRedundancy,
    pidSynergy,
    totalTargetInfo: iXGivenYZ,
    regime
  };
}

/**
 * Resample a uniformly time-sampled respiratory trace (e.g. 4 Hz chest ACC)
 * onto the exact beat timestamps of the trailing NN interval array so every
 * beat index i correlates with the concurrent respiratory phase (preventing
 * index-by-index 4 Hz vs ~1.1 Hz beat timescale distortion).
 *
 * Returns only the trailing beats covered by the uniform series without flat
 * extrapolation (alignedCount >= 0).
 */
export function resampleUniformSeriesToBeats(
  uniformSeries: ArrayLike<number>,
  sampleRateHz: number,
  rrTailMs: ArrayLike<number>
): { alignedResp: Float64Array; startBeatIdx: number } {
  const nU = uniformSeries.length;
  const nB = rrTailMs.length;
  if (nU < 4 || nB < 4 || !Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    return { alignedResp: new Float64Array(0), startBeatIdx: nB };
  }
  for (let i = 0; i < nU; i++) {
    if (!Number.isFinite(uniformSeries[i])) {
      return { alignedResp: new Float64Array(0), startBeatIdx: nB };
    }
  }
  for (let i = 0; i < nB; i++) {
    const rr = rrTailMs[i];
    if (!Number.isFinite(rr) || rr <= 0) {
      return { alignedResp: new Float64Array(0), startBeatIdx: nB };
    }
  }

  // Cumulative beat timestamps in seconds (ending at t = 0 for the most recent beat)
  const ageFromEndSec = new Float64Array(nB);
  let acc = 0;
  ageFromEndSec[nB - 1] = 0;
  for (let i = nB - 2; i >= 0; i--) {
    acc += rrTailMs[i + 1] / 1000;
    ageFromEndSec[i] = acc;
  }

  const maxUniformSpanSec = (nU - 1) / sampleRateHz;
  let startBeatIdx = nB;
  for (let i = nB - 1; i >= 0; i--) {
    if (ageFromEndSec[i] <= maxUniformSpanSec + 1e-6) {
      startBeatIdx = i;
    } else {
      break;
    }
  }

  const alignedLen = nB - startBeatIdx;
  if (alignedLen < 4) {
    return { alignedResp: new Float64Array(0), startBeatIdx: nB };
  }

  const alignedResp = new Float64Array(alignedLen);
  const lastU = nU - 1;
  for (let j = 0; j < alignedLen; j++) {
    const ageSec = ageFromEndSec[startBeatIdx + j];
    const uPos = clamp(lastU - ageSec * sampleRateHz, 0, lastU);
    const i0 = Math.floor(uPos);
    const i1 = Math.min(lastU, i0 + 1);
    const frac = uPos - i0;
    alignedResp[j] = uniformSeries[i0] * (1 - frac) + uniformSeries[i1] * frac;
  }

  return { alignedResp, startBeatIdx };
}

/**
 * Construct beat-aligned RR, Respiration, and Vascular (PTT or Mayer proxy) channels
 * and compute High-Order Gaussian O-Information & PID.
 */
export function computeHighOrderNetworkInfo(
  rrMs: ArrayLike<number>,
  options: {
    respRateBpm?: number;
    pttBeatsMs?: ArrayLike<number>;
    accRespSeries?: ArrayLike<number>;
    /** Sample rate (Hz) of accRespSeries when uniformly time-sampled (e.g. 4 Hz chest ACC). Omit if already beat-aligned. */
    accRespSampleRateHz?: number;
    requireIndependentChannels?: boolean;
  } = {}
): HighOrderInfoMetrics {
  const clean = sanitizeRr(rrMs);
  if (clean.length < 32) {
    return { ...computeGaussianOInfoAndPid([], [], []), independentChannels: 1, isSurrogateProxy: true };
  }

  const pttRaw = options.pttBeatsMs;
  const pttValid: number[] = [];
  if (pttRaw) {
    for (let i = 0; i < pttRaw.length; i++) {
      const v = pttRaw[i];
      if (Number.isFinite(v) && v >= 80 && v <= 600) pttValid.push(v);
    }
  }
  const hasPtt = pttValid.length >= 24 && stdDevArr(pttValid) > 1e-4;
  let workLen = hasPtt ? Math.min(clean.length, pttValid.length, 160) : Math.min(clean.length, 160);
  let rrTail = clean.slice(-workLen);

  // Respiratory driver Y: align uniform-time chest ACC respiration onto exact beat timestamps
  // when accRespSampleRateHz is provided, or consume beat-aligned accRespSeries directly.
  const extResp = options.accRespSeries;
  const accFs = options.accRespSampleRateHz ?? 0;
  let alignedAccResp: Float64Array | null = null;
  if (extResp && extResp.length >= 20 && stdDevArr(extResp) > 1e-6) {
    if (accFs > 0) {
      const resampled = resampleUniformSeriesToBeats(extResp, accFs, rrTail);
      if (resampled.alignedResp.length >= 20 && stdDevArr(resampled.alignedResp) > 1e-6) {
        alignedAccResp = resampled.alignedResp;
        rrTail = rrTail.slice(resampled.startBeatIdx);
        workLen = rrTail.length;
      }
    } else if (extResp.length >= workLen) {
      const tmp = new Float64Array(workLen);
      const off = extResp.length - workLen;
      for (let i = 0; i < workLen; i++) tmp[i] = extResp[off + i];
      if (stdDevArr(tmp) > 1e-6) alignedAccResp = tmp;
    }
  }

  const hasExtResp = alignedAccResp !== null;
  const independentChannels: 1 | 2 | 3 = (1 + (hasExtResp ? 1 : 0) + (hasPtt ? 1 : 0)) as 1 | 2 | 3;
  const isSurrogateProxy = independentChannels < 3;
  const provisionalWindow = clean.length < 120;

  // Linearly center RR target over the final aligned beat window
  const mRr = meanArr(rrTail);
  const X = new Float64Array(workLen);
  for (let i = 0; i < workLen; i++) X[i] = rrTail[i] - mRr;

  // Genuine Bivariate Cardiorespiratory Mutual Information I(RR; ACC) in nats when real chest ACC is live
  // Sweep lags [-3..+3] beats so ~90 deg phase-lagged RSA is captured while subtracting finite-sample null bias.
  let bivariateRespReady = false;
  let bivariateRespMiNats = 0;
  if (hasExtResp && alignedAccResp && workLen >= 32) {
    let maxAbsR = 0;
    for (let lag = -3; lag <= 3; lag++) {
      const iStart = Math.max(0, -lag);
      const iEnd = Math.min(workLen, workLen - lag);
      const ov = iEnd - iStart;
      if (ov < 24) continue;
      let mx = 0;
      let my = 0;
      for (let i = iStart; i < iEnd; i++) {
        mx += X[i];
        my += alignedAccResp[i + lag];
      }
      mx /= ov;
      my /= ov;
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      for (let i = iStart; i < iEnd; i++) {
        const dx = X[i] - mx;
        const dy = alignedAccResp[i + lag] - my;
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
      }
      if (sxx > 1e-12 && syy > 1e-12) {
        const absR = Math.abs(sxy / Math.sqrt(sxx * syy));
        if (absR > maxAbsR) maxAbsR = absR;
      }
    }
    const rXY = clamp(maxAbsR, 0, 0.999);
    const ridge = 1e-4;
    const diag = 1 + ridge;
    const detXY = Math.max(1e-8, diag * diag - rXY * rXY);
    const rawMi = Math.max(0, 0.5 * Math.log((diag * diag) / detXY));
    const nullBias = 1.35 / workLen;
    bivariateRespMiNats = Math.max(0, rawMi - nullBias);
    bivariateRespReady = true;
  }

  // Production guardrail (P0-4): Trivariate O-Information & PID strictly require ALL 3 independent
  // physical channels (RR + Chest ACC + Optical PPG/PTT) AND N >= 120 beats to avoid phantom synergy
  // from linear MA surrogates and finite-sample covariance bias.
  if (options.requireIndependentChannels && (independentChannels < 3 || clean.length < 120)) {
    return {
      ...computeGaussianOInfoAndPid([], [], [], bivariateRespReady ? 'BIVARIATE_RESP_MI' : 'TRIVARIATE_MAYER_PROXY'),
      independentChannels,
      isSurrogateProxy: true,
      bivariateRespReady,
      bivariateRespMiNats,
      provisionalWindow
    };
  }

  let Y: Float64Array;
  if (hasExtResp && alignedAccResp) {
    Y = alignedAccResp;
  } else {
    const respHz = clamp((options.respRateBpm && options.respRateBpm > 3 ? options.respRateBpm : 12) / 60, 0.05, 0.45);
    const tSec = new Float64Array(workLen);
    let acc = 0;
    for (let i = 0; i < workLen; i++) {
      acc += rrTail[i] / 1000;
      tSec[i] = acc;
    }
    let cosProj = 0;
    let sinProj = 0;
    for (let i = 0; i < workLen; i++) {
      const ang = 2 * Math.PI * respHz * tSec[i];
      cosProj += X[i] * Math.cos(ang);
      sinProj += X[i] * Math.sin(ang);
    }
    const phi = Math.atan2(sinProj, cosProj);
    Y = new Float64Array(workLen);
    for (let i = 0; i < workLen; i++) {
      Y[i] = Math.cos(2 * Math.PI * respHz * tSec[i] - phi);
    }
  }

  // Vascular driver Z: true beat-to-beat PTT when available; strictly causal k < i lag otherwise (zero lag-0 X[i] leak)
  let Z: Float64Array;
  let source: HighOrderInfoMetrics['source'] = 'TRIVARIATE_MAYER_PROXY';
  if (hasPtt) {
    source = 'TRIVARIATE_PTT';
    Z = new Float64Array(workLen);
    const off = pttValid.length - workLen;
    for (let i = 0; i < workLen; i++) Z[i] = pttValid[off + i];
  } else {
    Z = new Float64Array(workLen);
    Z[0] = 0;
    for (let i = 1; i < workLen; i++) {
      const hi = i - 1;
      const lo = Math.max(0, i - 5);
      let s = 0;
      let c = 0;
      for (let k = lo; k <= hi; k++) {
        s += X[k];
        c++;
      }
      Z[i] = c > 0 ? s / c : 0;
    }
  }

  return {
    ...computeGaussianOInfoAndPid(X, Y, Z, source),
    independentChannels,
    isSurrogateProxy,
    bivariateRespReady,
    bivariateRespMiNats,
    provisionalWindow
  };
}

/**
 * 4A. Dynamic Second-Order HRV: IQR of overlapping rolling-window RMSSD (arXiv:2610.35843v2).
 * Sensitive to low-burden (~1%) ectopic/arrhythmic variability spikes that average out of global RMSSD.
 */
export function computeIqrRmssd(
  rrMs: ArrayLike<number>,
  winBeats = 20,
  stepBeats = 5
): {
  ready: boolean;
  iqrRmssdMs: number;
  medianWindowRmssdMs: number;
  windowCount: number;
  lowBurdenEctopyAlert: boolean;
} {
  const clean: number[] = [];
  for (let i = 0; i < rrMs.length; i++) {
    const v = rrMs[i];
    if (Number.isFinite(v) && v >= 250 && v <= 2500) clean.push(v);
  }
  const series = clean.length > 300 ? clean.slice(-300) : clean;
  if (series.length < winBeats + stepBeats * 2) {
    return {
      ready: false,
      iqrRmssdMs: 0,
      medianWindowRmssdMs: 0,
      windowCount: 0,
      lowBurdenEctopyAlert: false
    };
  }

  const winRmssds: number[] = [];
  for (let start = 0; start + winBeats <= series.length; start += stepBeats) {
    let sq = 0;
    for (let i = 1; i < winBeats; i++) {
      const d = series[start + i] - series[start + i - 1];
      sq += d * d;
    }
    winRmssds.push(Math.sqrt(sq / (winBeats - 1)));
  }

  winRmssds.sort((a, b) => a - b);
  const quantile = (p: number) => {
    const pos = p * (winRmssds.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return winRmssds[lo];
    const frac = pos - lo;
    return winRmssds[lo] * (1 - frac) + winRmssds[hi] * frac;
  };

  const q25 = quantile(0.25);
  const medianWindowRmssdMs = quantile(0.5);
  const q75 = quantile(0.75);
  const iqrRmssdMs = Math.max(0, q75 - q25);

  // Detect sustained bigeminy / trigeminy (uniform across windows => IQR ~ 0 despite severe ectopy)
  let sustainedPatternEctopy = false;
  if (medianWindowRmssdMs > 55 && series.length >= 24) {
    const diffs = new Float64Array(series.length - 1);
    let dVar = 0;
    for (let i = 0; i < diffs.length; i++) {
      diffs[i] = series[i + 1] - series[i];
      dVar += diffs[i] * diffs[i];
    }
    if (dVar > 1e-6) {
      let c1 = 0;
      let c2 = 0;
      let c3 = 0;
      for (let i = 0; i < diffs.length - 3; i++) {
        c1 += diffs[i] * diffs[i + 1];
        c2 += diffs[i] * diffs[i + 2];
        c3 += diffs[i] * diffs[i + 3];
      }
      const r1 = c1 / dVar;
      const r2 = c2 / dVar;
      const r3 = c3 / dVar;
      if ((r1 < -0.55 && r2 > 0.42) || (r3 > 0.42 && r1 < -0.25)) {
        sustainedPatternEctopy = true;
      }
    }
  }

  const lowBurdenEctopyAlert =
    sustainedPatternEctopy ||
    (winRmssds.length >= 6 &&
      (iqrRmssdMs > Math.max(25, medianWindowRmssdMs * 0.65) || iqrRmssdMs > 45));

  return {
    ready: true,
    iqrRmssdMs,
    medianWindowRmssdMs,
    windowCount: winRmssds.length,
    lowBurdenEctopyAlert
  };
}

export interface CGraspGuardrailInputs {
  rawRr: ArrayLike<number>;
  cleanBeatCount: number;
  rmssdMs: number;
  respRateBpm: number;
  personalBaselineRmssd: number | null;
  isOpticalPpgActive: boolean;
  prvDivergenceFlag: boolean;
  postureAngleDeg: number;
  prevPostureAngleDeg: number;
  artifactPct?: number;
}

/**
 * 4B. C-GRASP Clinical Guardrails (arXiv:2601.10342v1, arXiv:2502.07535v1, arXiv:2602.03886v4).
 */
export function evaluateCGraspGuardrails(
  inputs: CGraspGuardrailInputs
): DynamicHrvGuardrailMetrics {
  const iqr = computeIqrRmssd(inputs.rawRr);

  const hasBaseline =
    inputs.personalBaselineRmssd !== null &&
    Number.isFinite(inputs.personalBaselineRmssd) &&
    inputs.personalBaselineRmssd > 5 &&
    inputs.rmssdMs > 1;
  const personalDeltaZRmssd = hasBaseline
    ? clamp(
        (Math.log(inputs.rmssdMs) - Math.log(inputs.personalBaselineRmssd as number)) / 0.28,
        -5,
        5
      )
    : null;

  const rsaInLfContaminated = inputs.respRateBpm > 0 && inputs.respRateBpm < TASK_FORCE_LF_HF_BOUNDARY_BPM;
  const shortWindowNonlinearInvalid = inputs.cleanBeatCount < 120;
  const prvPostureDivergenceWarning =
    inputs.isOpticalPpgActive &&
    (inputs.prvDivergenceFlag ||
      Math.abs(inputs.postureAngleDeg) > 25 ||
      Math.abs(inputs.postureAngleDeg - inputs.prevPostureAngleDeg) > 15);

  const activeWarnings: string[] = [];
  let reliability = 100;

  if (rsaInLfContaminated) {
    activeWarnings.push(
      `RSA-in-LF contamination (${inputs.respRateBpm.toFixed(1)} bpm < 9): LF/HF is not a sympathetic index.`
    );
  }
  if (shortWindowNonlinearInvalid) {
    activeWarnings.push(
      `Window settling (${inputs.cleanBeatCount}/120 clean beats): nonlinear metrics warming up.`
    );
  }
  if (iqr.lowBurdenEctopyAlert) {
    activeWarnings.push(
      `Low-burden ectopic dispersion detected (IQRRMSSD ${iqr.iqrRmssdMs.toFixed(1)} ms).`
    );
    reliability -= 15;
  }
  if (prvPostureDivergenceWarning) {
    activeWarnings.push(
      'Optical PRV posture shift: vascular pulse transit diverges from ECG HRV.'
    );
    reliability -= 16;
  }
  if ((inputs.artifactPct ?? 0) > 5) {
    reliability -= clamp(((inputs.artifactPct ?? 0) - 5) * 2, 0, 25);
  }

  return {
    ready: iqr.ready || inputs.cleanBeatCount >= 16,
    iqrRmssdMs: iqr.iqrRmssdMs,
    medianWindowRmssdMs: iqr.medianWindowRmssdMs,
    windowCount: iqr.windowCount,
    lowBurdenEctopyAlert: iqr.lowBurdenEctopyAlert,
    zScorePriorityActive: hasBaseline,
    personalDeltaZRmssd,
    rsaInLfContaminated,
    shortWindowNonlinearInvalid,
    prvPostureDivergenceWarning,
    stressExclusionActive: true,
    reliabilityScore: Math.round(clamp(reliability, 0, 100)),
    activeWarnings
  };
}
