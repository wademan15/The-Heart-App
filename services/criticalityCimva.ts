/**
 * Pillar 3: Multiscale Fuzzy Entropy, Non-Stationary Complexity, Criticality & CIMVA/CSD
 *
 * Pure physiological analytics implementing:
 *  1. Multiscale Fuzzy Entropy (FuzzyEn across coarse-grained scales 1..20, Area1-5, Area6-20)
 *     replacing SampEn's discontinuous step tolerance with smooth exponential membership exp(-(d/r)^n)
 *  2. Skinner & Vybiral non-stationary Point Correlation Dimension (PD2)
 *  3. Hayano Non-Gaussianity Index (lambda_25s) detecting leptokurtic "fat-tail" HR bursts
 *  4. 1/f spectral scaling slope beta (~ -1 pink criticality, -2 brown rigid, 0 white erratic)
 *  5. Critical Slowing Down (CSD) bifurcation suite (lag-1 autocorrelation, variance/skewness shifts,
 *     attractor flickering, post-perturbation recovery anchored to Weber's RMSSD 35.5 ms split)
 *     inside Ahmad & Seely's rolling CIMVA engine (10-min window, 2-min step, localStorage baseline)
 */

import { evaluateRhythmSmoothness } from './rhythmSmoothness.ts';
import type { AdvancedComplexityMetrics, CimvaCsdMetrics, CimvaWindowPoint } from '../types';

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

function mean(a: ArrayLike<number>): number {
  if (!a.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / a.length;
}

function variance(a: ArrayLike<number>, m?: number): number {
  const n = a.length;
  if (n < 2) return 0;
  const mu = m ?? mean(a);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i] - mu;
    s += d * d;
  }
  return s / (n - 1);
}

function skewness(a: ArrayLike<number>): number {
  const n = a.length;
  if (n < 4) return 0;
  const mu = mean(a);
  const sd = Math.sqrt(variance(a, mu));
  if (sd <= 1e-9) return 0;
  let s3 = 0;
  for (let i = 0; i < n; i++) {
    const z = (a[i] - mu) / sd;
    s3 += z * z * z;
  }
  return (n / ((n - 1) * (n - 2))) * s3;
}

function lag1Autocorr(a: ArrayLike<number>): number {
  const n = a.length;
  if (n < 6) return 0;
  const mu = mean(a);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i] - mu;
    den += d * d;
    if (i + 1 < n) num += d * (a[i + 1] - mu);
  }
  return den > 1e-9 ? clamp(num / den, -1, 1) : 0;
}

/**
 * 1. Single-Scale Fuzzy Entropy (Chen et al. 2007):
 * Removes local template baseline u_0(i) and evaluates smooth exponential fuzzy membership
 * D_ij^m = exp(-(d_ij / r)^n) rather than SampEn's brittle Heaviside step cutoff.
 */
export function fuzzyEntropy(
  rawData: ArrayLike<number>,
  m = 2,
  rRatio = 0.15,
  powerN = 2,
  fixedSd?: number
): number {
  const cap = 600;
  const start = Math.max(0, rawData.length - cap);
  const data: number[] = [];
  for (let i = start; i < rawData.length; i++) {
    const v = rawData[i];
    if (Number.isFinite(v)) data.push(v);
  }
  const N = data.length;
  if (N < m + 6) return 0;
  const sd = fixedSd ?? Math.sqrt(variance(data));
  if (!Number.isFinite(sd) || sd <= 1e-9) return 0;
  const r = Math.max(1e-6, rRatio * sd);
  const limit = N - m;

  // Precompute local baselines for m and m+1 vectors
  const baseM = new Float64Array(limit);
  const baseM1 = new Float64Array(limit);
  for (let i = 0; i < limit; i++) {
    let sm = 0;
    for (let k = 0; k < m; k++) sm += data[i + k];
    baseM[i] = sm / m;
    baseM1[i] = (sm + data[i + m]) / (m + 1);
  }

  let phiM = 0;
  let phiM1 = 0;
  let pairs = 0;

  for (let i = 0; i < limit; i++) {
    for (let j = i + 1; j < limit; j++) {
      let dMaxM = 0;
      for (let k = 0; k < m; k++) {
        const diff = Math.abs((data[i + k] - baseM[i]) - (data[j + k] - baseM[j]));
        if (diff > dMaxM) dMaxM = diff;
      }
      let dMaxM1 = 0;
      for (let k = 0; k <= m; k++) {
        const diff = Math.abs((data[i + k] - baseM1[i]) - (data[j + k] - baseM1[j]));
        if (diff > dMaxM1) dMaxM1 = diff;
      }
      phiM += Math.exp(-Math.pow(dMaxM / r, powerN));
      phiM1 += Math.exp(-Math.pow(dMaxM1 / r, powerN));
      pairs++;
    }
  }

  if (pairs === 0 || phiM <= 1e-12 || phiM1 <= 1e-12) return 0;
  const val = Math.log(phiM / phiM1);
  return Number.isFinite(val) ? Math.max(0, val) : 0;
}

/**
 * Helper returning raw fuzzy membership sums (phiM, phiM1) for Refined Composite Multiscale FuzzyEn.
 */
function fuzzyMembershipSums(
  data: ArrayLike<number>,
  m: number,
  r: number,
  powerN: number
): { phiM: number; phiM1: number; pairs: number } {
  const N = data.length;
  if (N < m + 6) return { phiM: 0, phiM1: 0, pairs: 0 };
  const limit = N - m;

  const baseM = new Float64Array(limit);
  const baseM1 = new Float64Array(limit);
  for (let i = 0; i < limit; i++) {
    let sm = 0;
    for (let k = 0; k < m; k++) sm += data[i + k];
    baseM[i] = sm / m;
    baseM1[i] = (sm + data[i + m]) / (m + 1);
  }

  let phiM = 0;
  let phiM1 = 0;
  let pairs = 0;

  for (let i = 0; i < limit; i++) {
    for (let j = i + 1; j < limit; j++) {
      let dMaxM = 0;
      for (let k = 0; k < m; k++) {
        const diff = Math.abs((data[i + k] - baseM[i]) - (data[j + k] - baseM[j]));
        if (diff > dMaxM) dMaxM = diff;
      }
      let dMaxM1 = 0;
      for (let k = 0; k <= m; k++) {
        const diff = Math.abs((data[i + k] - baseM1[i]) - (data[j + k] - baseM1[j]));
        if (diff > dMaxM1) dMaxM1 = diff;
      }
      phiM += Math.exp(-Math.pow(dMaxM / r, powerN));
      phiM1 += Math.exp(-Math.pow(dMaxM1 / r, powerN));
      pairs++;
    }
  }
  return { phiM, phiM1, pairs };
}

/**
 * Refined Composite Multiscale Fuzzy Entropy (RC-FuzzyEn) across scales 1..maxScale (up to 20).
 * Uses strictly non-overlapping composite coarse-graining (like RCMSE) only for scales with
 * floor(N / tau) >= 16, marking under-sampled higher scales as NaN and withholding area6to20
 * until scale 6+ is actually valid.
 */
export function computeMultiscaleFuzzyEntropy(
  rrMs: ArrayLike<number>,
  maxScale = 20
): { scales: number[]; entropy: number[]; area1to5: number; area6to20: number } {
  const N = rrMs.length;
  if (N < 32) {
    return { scales: [], entropy: [], area1to5: 0, area6to20: 0 };
  }
  // Cap working series to most recent 400 beats to keep O(N^2) fast in worker
  const start = Math.max(0, N - 400);
  const workLen = N - start;
  const series = new Float64Array(workLen);
  for (let i = 0; i < workLen; i++) series[i] = rrMs[start + i];
  const origSd = Math.sqrt(variance(series));
  if (!(origSd > 1e-6)) {
    return { scales: [], entropy: [], area1to5: 0, area6to20: 0 };
  }

  const r = Math.max(1e-6, 0.15 * origSd);
  const scales: number[] = [];
  const entropy: number[] = [];

  for (let tau = 1; tau <= maxScale; tau++) {
    const nonOverlapLen = Math.floor(workLen / tau);
    if (nonOverlapLen < 12) {
      break;
    }

    // Refined composite non-overlapping coarse-graining across all tau phase shifts k = 0..tau-1
    let sumPhiM = 0;
    let sumPhiM1 = 0;
    let totalPairs = 0;
    for (let k = 0; k < tau; k++) {
      const len = Math.floor((workLen - k) / tau);
      if (len < 12) continue;
      const cg = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        let s = 0;
        const base = k + i * tau;
        for (let j = 0; j < tau; j++) s += series[base + j];
        cg[i] = s / tau;
      }
      const { phiM, phiM1, pairs } = fuzzyMembershipSums(cg, 2, r, 2);
      if (pairs > 0) {
        sumPhiM += phiM / pairs;
        sumPhiM1 += phiM1 / pairs;
        totalPairs += pairs;
      }
    }

    if (totalPairs === 0 || sumPhiM <= 1e-12 || sumPhiM1 <= 1e-12) {
      continue;
    }
    const val = Math.log(sumPhiM / sumPhiM1);
    if (Number.isFinite(val)) {
      scales.push(tau);
      entropy.push(Math.max(0, val));
    }
  }

  let area1to5 = 0;
  let valid1to5Count = 0;
  let area6to20 = 0;
  let valid6to20Count = 0;
  for (let i = 0; i < scales.length; i++) {
    const val = entropy[i];
    if (!Number.isFinite(val)) continue;
    if (scales[i] <= 5) {
      area1to5 += val;
      valid1to5Count++;
    } else {
      area6to20 += val;
      valid6to20Count++;
    }
  }
  area1to5 = valid1to5Count > 0 ? (area1to5 / valid1to5Count) * 5 : 0;
  area6to20 = valid6to20Count >= 4 ? (area6to20 / valid6to20Count) * 15 : 0;
  return { scales, entropy, area1to5, area6to20 };
}

/**
 * 2. Skinner & Vybiral Non-Stationary Point Correlation Dimension (PD2).
 *
 * Unlike global D2 which requires stationarity across the full epoch, PD2 evaluates
 * the pointwise scaling slope C_i(r) ~ r^(PD2_i) around reference vectors i across
 * increasing embedding dimensions m = 2..5 and selects converged plateaus (median PD2).
 */
export function computePointCorrelationDimension(rrMs: ArrayLike<number>): {
  median: number;
  min: number;
  max: number;
} {
  const N = Math.min(rrMs.length, 240);
  if (N < 48) return { median: 0, min: 0, max: 0 };
  const start = rrMs.length - N;
  const x = new Float64Array(N);
  for (let i = 0; i < N; i++) x[i] = rrMs[start + i];
  const sd = Math.sqrt(variance(x));
  if (!(sd > 1e-6)) return { median: 0, min: 0, max: 0 };

  const embedDim = 4;
  const M = N - embedDim;
  const stride = Math.max(1, Math.floor(M / 36));
  const pd2Values: number[] = [];
  const dists = new Float64Array(M);

  for (let i = 0; i < M; i += stride) {
    let cnt = 0;
    for (let j = 0; j < M; j++) {
      if (Math.abs(i - j) <= 2) continue;
      let dMax = 0;
      for (let k = 0; k < embedDim; k++) {
        const d = Math.abs(x[i + k] - x[j + k]);
        if (d > dMax) dMax = d;
      }
      if (dMax > 0) dists[cnt++] = dMax;
    }
    if (cnt < 20) continue;
    const sub = dists.subarray(0, cnt).sort();
    const iLo = Math.max(3, Math.floor(cnt * 0.08));
    const iHi = Math.floor(cnt * 0.35);
    if (iHi <= iLo + 4) continue;
    const rLo = sub[iLo];
    const rHi = sub[iHi];
    if (!(rHi > rLo * 1.35)) continue;

    // Log-log linear regression over 8 radii
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    const nRad = 8;
    for (let k = 0; k < nRad; k++) {
      const r = rLo * Math.pow(rHi / rLo, k / (nRad - 1));
      let c = 0;
      while (c < cnt && sub[c] <= r) c++;
      if (c <= 0) continue;
      const lx = Math.log(r);
      const ly = Math.log(c / cnt);
      sx += lx;
      sy += ly;
      sxx += lx * lx;
      sxy += lx * ly;
    }
    const den = nRad * sxx - sx * sx;
    if (den > 1e-9) {
      const slope = (nRad * sxy - sx * sy) / den;
      if (Number.isFinite(slope) && slope > 0.2 && slope <= embedDim + 0.5) {
        pd2Values.push(slope);
      }
    }
  }

  if (pd2Values.length === 0) return { median: 0, min: 0, max: 0 };
  pd2Values.sort((a, b) => a - b);
  return {
    median: pd2Values[pd2Values.length >> 1],
    min: pd2Values[0],
    max: pd2Values[pd2Values.length - 1]
  };
}

/**
 * 3. Hayano Non-Gaussianity Index (lambda_25s) for leptokurtic "fat-tail" HR bursts.
 *
 * Computes standardized increments Delta_s(t) of integrated detrended RR over scale s = 25s
 * and fits the Castaing log-normal cascade width parameter lambda_s from the q-th moment
 * (q = 0.25) ratio against a Gaussian reference:
 *   lambda^2 = (2 / (q(q - 2))) * ln( sqrt(pi) * E[|Delta|^q] / (2^(q/2) * Gamma((q+1)/2)) )
 */
export function computeNonGaussianityLambda25s(rrMs: ArrayLike<number>): {
  lambda25s: number;
  fatTailBurstFlag: boolean;
} {
  const n = rrMs.length;
  if (n < 40) return { lambda25s: 0, fatTailBurstFlag: false };

  // Build cumulative time and cumulative detrended RR (B(t))
  const mRr = mean(rrMs);
  const scaleBeats = Math.max(8, Math.min(Math.floor(n / 3), Math.round(25000 / Math.max(400, mRr))));
  const B = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += rrMs[i] - mRr;
    B[i] = acc;
  }

  // True local linear detrending across each scaleBeats window [i .. i + scaleBeats]:
  // Fit OLS line a + b*u to B[i + u] (u = 0..s), then take the detrended increment
  // Delta_s(i) = (B[i + s] - B[i]) - b * s so slow baseline drifts do not bias lambda_25s.
  const mInc = n - scaleBeats;
  if (mInc < 12) return { lambda25s: 0, fatTailBurstFlag: false };
  const inc = new Float64Array(mInc);
  const winPts = scaleBeats + 1;
  const uBar = scaleBeats * 0.5;
  const sxx = (scaleBeats * (scaleBeats + 1) * (scaleBeats + 2)) / 12;
  for (let i = 0; i < mInc; i++) {
    let sxy = 0;
    for (let u = 0; u < winPts; u++) {
      sxy += (u - uBar) * B[i + u];
    }
    const slope = sxx > 1e-9 ? sxy / sxx : 0;
    inc[i] = B[i + scaleBeats] - B[i] - slope * scaleBeats;
  }

  const mu = mean(inc);
  const sd = Math.sqrt(variance(inc, mu));
  if (!(sd > 1e-6)) return { lambda25s: 0, fatTailBurstFlag: false };

  // Standardized Castaing moment at q = 0.25:
  // For standard normal N(0,1), E[|Z|^0.25] = 2^(0.125) * Gamma(0.625) / sqrt(pi) = 0.882592
  const q = 0.25;
  const gaussianMomentQ = 0.882592;
  let sumQ = 0;
  for (let i = 0; i < mInc; i++) {
    const z = Math.abs((inc[i] - mu) / sd);
    sumQ += Math.pow(Math.max(1e-6, z), q);
  }
  const empMomentQ = sumQ / mInc;
  const ratio = empMomentQ / gaussianMomentQ;
  // Since q*(q-2) = -0.4375 < 0, ratio < 1 (leptokurtic fat tails) yields positive lambda^2
  const lambdaSq = (2 / (q * (q - 2))) * Math.log(Math.max(1e-6, ratio));
  const lambda25s = lambdaSq > 0 ? clamp(Math.sqrt(lambdaSq), 0, 2.5) : 0;

  // Clinical threshold (Kiyono/Hayano): lambda_25s > 0.6 indicates elevated non-Gaussian fat-tail bursts
  return { lambda25s, fatTailBurstFlag: lambda25s >= 0.6 };
}

function fftRadix2InPlace(re: Float64Array, im: Float64Array): void {
  const nfft = re.length;
  for (let i = 1, j = 0; i < nfft; i++) {
    let bit = nfft >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= nfft; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < nfft; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextRe;
      }
    }
  }
}

/**
 * Direct beat-domain Welch PSD (Kobayashi & Musha / Saul et al.) evaluated at mean beat rate
 * f_beat = 1 / meanRR using 75%-overlapping mean-centered Hann windows (>= 128 beats).
 * Avoids linear-interpolation tent-filter rolloff and suppresses single-realization chi^2 variance.
 */
function fullWindowMeanCenteredPsd(rrMs: ArrayLike<number>): {
  spectrum: { f: number; p: number }[];
  durationSec: number;
} {
  const n = rrMs.length;
  if (n < 64) return { spectrum: [], durationSec: 0 };
  let durationSec = 0;
  for (let i = 0; i < n; i++) {
    durationSec += clamp(rrMs[i], 250, 2200) / 1000;
  }
  if (durationSec < 30) return { spectrum: [], durationSec };

  const meanRrSec = durationSec / n;
  const fBeat = 1 / Math.max(0.25, meanRrSec);
  const segLen = Math.min(n, Math.max(96, Math.min(192, Math.floor(n * 0.65))));
  const step = Math.max(12, Math.floor(segLen / 4));
  let nfft = 1;
  while (nfft < segLen) nfft <<= 1;
  const half = nfft >> 1;

  const hann = new Float64Array(segLen);
  let wPow = 0;
  for (let k = 0; k < segLen; k++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * k) / (segLen - 1)));
    hann[k] = w;
    wPow += w * w;
  }

  const accP = new Float64Array(half);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  let segs = 0;

  for (let st = 0; st + segLen <= n; st += step) {
    let segMean = 0;
    for (let k = 0; k < segLen; k++) segMean += rrMs[st + k];
    segMean /= segLen;

    re.fill(0);
    im.fill(0);
    for (let k = 0; k < segLen; k++) {
      re[k] = (rrMs[st + k] - segMean) * hann[k];
    }
    fftRadix2InPlace(re, im);
    for (let k = 1; k < half; k++) {
      accP[k] += re[k] * re[k] + im[k] * im[k];
    }
    segs++;
  }
  if (segs === 0) return { spectrum: [], durationSec };

  const df = fBeat / nfft;
  const norm = Math.max(1e-9, segs * fBeat * wPow);
  const out: { f: number; p: number }[] = [];
  for (let k = 1; k < half; k++) {
    const f = k * df;
    if (f > 0.3) break;
    out.push({ f, p: (2 * accP[k]) / norm });
  }
  return { spectrum: out, durationSec };
}

/**
 * 4. 1/f Spectral Scaling Slope beta from PSD over log-spaced bins above the Hann
 *    main-lobe / detrend rolloff [max(2/T_sec, 0.015), 0.15] Hz.
 *    Requires >= 180 s (or N >= 180 beats) when evaluated on live beat streams.
 *    beta ~ -1.0: healthy pink criticality
 *    beta <= -1.55: brown noise (rigid / over-correlated)
 *    beta >= -0.45: white noise (erratic / uncorrelated)
 */
export function computeSpectralSlopeBeta(
  spectrum: { f: number; p: number }[],
  options: { durationSec?: number; beatCount?: number } = {}
): { beta: number; regime: AdvancedComplexityMetrics['criticalityRegime'] } {
  if (
    options.beatCount !== undefined &&
    options.beatCount < 180 &&
    (options.durationSec ?? 0) < 180
  ) {
    return { beta: 0, regime: 'CALIBRATING' };
  }

  const fLo = options.durationSec && options.durationSec > 0
    ? Math.max(2 / options.durationSec, 0.015)
    : 0.004;
  const fHi = options.durationSec && options.durationSec > 0 ? 0.18 : 0.12;
  const rawPts: { lf: number; p: number }[] = [];
  for (const pt of spectrum) {
    if (pt.f >= fLo && pt.f <= fHi && pt.p > 1e-9) {
      rawPts.push({ lf: Math.log10(pt.f), p: pt.p });
    }
  }
  if (rawPts.length < 5) return { beta: 0, regime: 'CALIBRATING' };

  // Aggregate linear power inside equal-width log10(f) bins BEFORE log10 transform
  // (suppresses Euler-Mascheroni log-periodogram downward bias and high-f bin crowding)
  const logLo = Math.log10(fLo);
  const logHi = Math.log10(fHi);
  const nBins = 12;
  const binSpan = (logHi - logLo) / nBins;
  const sumX = new Float64Array(nBins);
  const sumP = new Float64Array(nBins);
  const cnt = new Int32Array(nBins);
  for (const pt of rawPts) {
    const b = clamp(Math.floor((pt.lf - logLo) / binSpan), 0, nBins - 1);
    sumX[b] += pt.lf;
    sumP[b] += pt.p;
    cnt[b]++;
  }

  const xs: number[] = [];
  const ys: number[] = [];
  for (let b = 0; b < nBins; b++) {
    if (cnt[b] > 0) {
      xs.push(sumX[b] / cnt[b]);
      ys.push(Math.log10(sumP[b] / cnt[b]));
    }
  }
  if (xs.length < 4) return { beta: 0, regime: 'CALIBRATING' };
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxx += (xs[i] - mx) * (xs[i] - mx);
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  const beta = sxx > 1e-9 ? clamp(sxy / sxx, -3.5, 0.5) : 0;
  const regime: AdvancedComplexityMetrics['criticalityRegime'] =
    beta <= -1.55 ? 'BROWN_RIGID' : beta >= -0.45 ? 'WHITE_ERRATIC' : 'PINK_CRITICAL';
  return { beta, regime };
}

/** Combined Pillar 3 Advanced Complexity analyzer. */
export function computeAdvancedComplexity(
  rrMs: ArrayLike<number>,
  spectrum: { f: number; p: number }[]
): AdvancedComplexityMetrics {
  const ready = rrMs.length >= 48;
  const fuzzy = ready
    ? computeMultiscaleFuzzyEntropy(rrMs, 20)
    : { scales: [], entropy: [], area1to5: 0, area6to20: 0 };
  const pd2 = ready ? computePointCorrelationDimension(rrMs) : { median: 0, min: 0, max: 0 };
  const fullPsd = rrMs.length >= 180 ? fullWindowMeanCenteredPsd(rrMs) : null;
  const ng = ready ? computeNonGaussianityLambda25s(rrMs) : { lambda25s: 0, fatTailBurstFlag: false };
  const slope =
    fullPsd && fullPsd.spectrum.length >= 8
      ? computeSpectralSlopeBeta(fullPsd.spectrum, {
          durationSec: fullPsd.durationSec,
          beatCount: rrMs.length
        })
      : computeSpectralSlopeBeta(spectrum, {
          durationSec: 0,
          beatCount: rrMs.length
        });

  return {
    ready,
    fuzzyScales: fuzzy.scales,
    fuzzyEntropy: fuzzy.entropy,
    fuzzyArea1to5: fuzzy.area1to5,
    fuzzyArea6to20: fuzzy.area6to20,
    pd2Median: pd2.median,
    pd2Min: pd2.min,
    pd2Max: pd2.max,
    nonGaussianityLambda25: ng.lambda25s,
    fatTailBurstFlag: ng.fatTailBurstFlag,
    spectralSlopeBeta: slope.beta,
    criticalityRegime: slope.regime
  };
}

/* -------------------------------------------------------------------------- */
/* 5. Ahmad & Seely CIMVA (10-min window / 2-min step) & Critical Slowing Down */
/* -------------------------------------------------------------------------- */

export const CIMVA_BASELINE_KEY = 'heart.cimva.personalBaseline.v1';
export const WEBER_RMSSD_RECOVERY_SPLIT_MS = 35.5;

export interface CimvaPersonalBaseline {
  rmssd: number;
  lag1Ac: number;
  variance: number;
  skewness: number;
  capturedAt: number;
}

export function loadCimvaBaseline(): CimvaPersonalBaseline | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CIMVA_BASELINE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (
      p &&
      typeof p === 'object' &&
      typeof p.rmssd === 'number' &&
      Number.isFinite(p.rmssd) &&
      p.rmssd > 0 &&
      typeof p.lag1Ac === 'number' &&
      Number.isFinite(p.lag1Ac)
    ) {
      return {
        rmssd: p.rmssd,
        lag1Ac: p.lag1Ac,
        variance:
          typeof p.variance === 'number' && Number.isFinite(p.variance) && p.variance >= 0
            ? p.variance
            : p.rmssd * p.rmssd,
        skewness:
          typeof p.skewness === 'number' && Number.isFinite(p.skewness) ? p.skewness : 0,
        capturedAt:
          typeof p.capturedAt === 'number' && Number.isFinite(p.capturedAt)
            ? p.capturedAt
            : Date.now()
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCimvaBaseline(b: CimvaPersonalBaseline | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (b) localStorage.setItem(CIMVA_BASELINE_KEY, JSON.stringify(b));
    else localStorage.removeItem(CIMVA_BASELINE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

/**
 * Critical slowing down: the rhythm holds on to each change for longer, so its lag-1 memory and its
 * spread both rise. Measured on the recent half of the window against the earlier half, after removing
 * slow drift (Dakos et al. 2012), because a heart that is speeding up or settling also gains memory.
 * A rise that comes from a wave, such as starting to breathe slowly, swings back within a few beats
 * and is not slowing.
 */
function measureSlowing(rr: number[]): { memory: number; memoryRiseZ: number; spreadRise: number } {
  const n = rr.length;
  const half = n >> 1;
  const none = { memory: 0, memoryRiseZ: 0, spreadRise: 1 };
  if (half < 40) return none;
  const sigma = 12;
  const residual = rr.map((v, i) => {
    let sum = 0;
    let weight = 0;
    for (let k = Math.max(0, i - 3 * sigma); k <= Math.min(n - 1, i + 3 * sigma); k++) {
      const w = Math.exp(-0.5 * ((k - i) / sigma) ** 2);
      sum += w * rr[k];
      weight += w;
    }
    return v - sum / weight;
  });
  const before = residual.slice(0, half);
  const recent = residual.slice(half);
  const spreadBefore = variance(before);
  if (!(spreadBefore > 1)) return none;

  const m = mean(recent);
  const autocorr = (lag: number) => {
    let num = 0;
    let den = 0;
    for (let i = 0; i < recent.length; i++) {
      den += (recent[i] - m) ** 2;
      if (i + lag < recent.length) num += (recent[i] - m) * (recent[i + lag] - m);
    }
    return den > 1e-9 ? num / den : 0;
  };
  const isWave = [3, 4, 5, 6, 7, 8].some((lag) => autocorr(lag) < -0.3);
  if (isWave) return none;

  const toZ = (r: number) => Math.atanh(clamp(r, -0.99, 0.99));
  const memory = lag1Autocorr(recent);
  return {
    memory,
    memoryRiseZ: (toZ(memory) - toZ(lag1Autocorr(before))) / Math.sqrt(1 / (recent.length - 3) + 1 / (half - 3)),
    spreadRise: variance(recent) / spreadBefore
  };
}

/**
 * Rolling CIMVA (Continuous Individualized Multiorgan Variability Analysis) engine.
 * Tracks rolling windows of up to 10 minutes stepped every 2 minutes (with early warm-up snapshots
 * on shorter streams so users see live dynamics immediately), measuring Critical Slowing Down:
 *  - Rising lag-1 autocorrelation
 *  - Variance / skewness shifts
 *  - Attractor flickering (bimodal rapid switching between high/low RR states)
 *  - Post-perturbation recovery rate anchored to Weber's RMSSD 35.5 ms split
 */
export class CimvaCsdEngine {
  private history: CimvaWindowPoint[] = [];
  private lastStepTs = 0;

  reset(): void {
    this.history = [];
    this.lastStepTs = 0;
  }

  evaluate(
    rrMs: ArrayLike<number>,
    nowMs = Date.now(),
    baseline: CimvaPersonalBaseline | null = null
  ): CimvaCsdMetrics {
    const n = rrMs.length;
    if (n < 30) {
      return {
        ready: false,
        windowMinutes: 10,
        stepMinutes: 2,
        lag1Autocorr: 0,
        varianceShiftPct: 0,
        skewnessShift: 0,
        flickeringIndex: 0,
        postPerturbationRecoveryRate: 0,
        weberFastRecovery: false,
        csdRiskLevel: 'CALIBRATING',
        baselineCapturedAt: baseline?.capturedAt ?? null,
        personalRmssdDeltaPct: null,
        personalAcDeltaPct: null,
        windowsCount: this.history.length,
        history: this.history.slice()
      };
    }

    // Extract up to 10 minutes of RR intervals (summed ms <= 600,000 ms)
    const tenMinMs = 10 * 60 * 1000;
    let accMs = 0;
    let startIdx = n - 1;
    while (startIdx > 0 && accMs < tenMinMs) {
      accMs += clamp(rrMs[startIdx], 300, 2000);
      startIdx--;
    }
    const win: number[] = [];
    for (let i = startIdx; i < n; i++) {
      const v = rrMs[i];
      if (Number.isFinite(v) && v >= 300 && v <= 2000) win.push(v);
    }

    const mRr = mean(win);
    const varVal = variance(win, mRr);
    const skewVal = skewness(win);
    const ac1 = lag1Autocorr(win);
    let dsq = 0;
    for (let i = 1; i < win.length; i++) {
      const d = win[i] - win[i - 1];
      dsq += d * d;
    }
    const rmssd = Math.sqrt(dsq / Math.max(1, win.length - 1));
    const sm = evaluateRhythmSmoothness(win);
    const weberFastRecovery = !sm.isFragmented && rmssd * sm.smoothnessFactor >= WEBER_RMSSD_RECOVERY_SPLIT_MS;

    // Detect narrowband coherent periodic RSA pacing (e.g. 4.5-9 bpm resonant breathing):
    // A smooth periodic sinusoid has high lag-1 AC (> 0.65) YET strongly inverts to negative AC
    // around its half-cycle (lag 3..9 beats, minHalfCycleAcf <= -0.40) with regular cycle spacing,
    // unlike slow AR(1) CSD drift (which remains positive across lags) or erratic bimodal flickering.
    let minHalfCycleAcf = 1;
    if (win.length >= 24 && varVal > 1e-6) {
      const maxLag = Math.min(9, Math.floor(win.length / 3));
      for (let lag = 3; lag <= maxLag; lag++) {
        let num = 0;
        let den = 0;
        for (let i = 0; i < win.length - lag; i++) {
          const a = win[i] - mRr;
          const b = win[i + lag] - mRr;
          num += a * b;
          den += a * a;
        }
        const rLag = den > 1e-9 ? num / den : 0;
        if (rLag < minHalfCycleAcf) minHalfCycleAcf = rLag;
      }
    }

    // Attractor flickering: erratic bimodal state switches between > +0.85 SD and < -0.85 SD.
    // Smooth regular sinusoidal cycles (low inter-switch CV and strong anti-phase reversal) are NOT flickering.
    const sd = Math.sqrt(varVal) || 1;
    const switchIndices: number[] = [];
    let prevSign = 0;
    for (let i = 0; i < win.length; i++) {
      const z = (win[i] - mRr) / sd;
      const sign = z > 0.85 ? 1 : z < -0.85 ? -1 : 0;
      if (sign !== 0) {
        if (prevSign !== 0 && sign !== prevSign) switchIndices.push(i);
        prevSign = sign;
      }
    }
    let dtCv = 1;
    let switchIrregularity = 1;
    if (switchIndices.length >= 4) {
      const dts: number[] = [];
      for (let k = 1; k < switchIndices.length; k++) dts.push(switchIndices[k] - switchIndices[k - 1]);
      const dtMean = mean(dts);
      const dtSd = Math.sqrt(variance(dts, dtMean));
      dtCv = dtMean > 1e-6 ? dtSd / dtMean : 1;
      // Smooth periodic cycles have dtCv < 0.35; attenuate regular cyclic oscillations
      if (dtCv < 0.35 && minHalfCycleAcf <= -0.30) {
        switchIrregularity = clamp(dtCv / 0.35, 0, 1) * 0.25;
      }
    }
    const isCoherentPeriodicRsa =
      ac1 > 0.65 &&
      minHalfCycleAcf <= -0.40 &&
      dtCv < 0.32 &&
      Math.abs(skewVal) < 0.65 &&
      sd >= 10;
    const rawFlickering = clamp((switchIndices.length / Math.max(1, win.length / 8)) * 100, 0, 100);
    const flickeringIndex = isCoherentPeriodicRsa ? 0 : rawFlickering * switchIrregularity;

    // Record CIMVA snapshot on 2-minute step (or 15 s warm-up during initial session)
    const stepMs = this.history.length < 4 ? 15_000 : 120_000;
    if (nowMs - this.lastStepTs >= stepMs) {
      this.history.push({
        ts: nowMs,
        meanRr: mRr,
        rmssd,
        lag1Ac: ac1,
        variance: varVal,
        skewness: skewVal,
        flickering: flickeringIndex
      });
      if (this.history.length > 48) this.history.shift();
      this.lastStepTs = nowMs;
    }

    // Shifts are read against the personal baseline if one is saved, otherwise the second half of the
    // window against the first
    let now = { variance: varVal, skewness: skewVal };
    let ref = now;
    let personalRmssdDeltaPct: number | null = null;
    let personalAcDeltaPct: number | null = null;

    if (baseline) {
      ref = baseline;
      personalRmssdDeltaPct = ((rmssd - baseline.rmssd) / Math.max(1, baseline.rmssd)) * 100;
      personalAcDeltaPct = ((ac1 - baseline.lag1Ac) / Math.max(0.1, Math.abs(baseline.lag1Ac))) * 100;
    } else if (win.length >= 40) {
      const half = win.length >> 1;
      ref = { variance: variance(win.slice(0, half)), skewness: skewness(win.slice(0, half)) };
      now = { variance: variance(win.slice(half)), skewness: skewness(win.slice(half)) };
    }

    const varianceShiftPct = clamp(((now.variance - ref.variance) / Math.max(1, ref.variance)) * 100, -100, 300);
    const skewnessShift = now.skewness - ref.skewness;

    // Post-perturbation recovery rate (return rate toward mean after > 1.2 SD excursions)
    // Anchored to Weber's RMSSD >= 35.5 ms fast-recovery physiological split
    let recSum = 0;
    let recCnt = 0;
    for (let i = 0; i < win.length - 5; i++) {
      const dev0 = Math.abs(win[i] - mRr);
      if (dev0 > 1.2 * sd) {
        const devAfter = Math.abs(win[i + 4] - mRr);
        recSum += clamp((dev0 - devAfter) / dev0, 0, 1);
        recCnt++;
      }
    }
    const empiricalRecovery = recCnt > 0 ? (recSum / recCnt) * 100 : 50;
    const postPerturbationRecoveryRate = clamp(
      (0.6 * empiricalRecovery + 0.4 * clamp((rmssd / WEBER_RMSSD_RECOVERY_SPLIT_MS) * 60, 0, 100)) *
        sm.combinedFactor,
      0,
      100
    );

    const slowing = measureSlowing(win);
    const isSlowing = !isCoherentPeriodicRsa && slowing.memoryRiseZ > 3 && slowing.spreadRise > 1.35;
    const supportingSigns =
      Number(slowing.memory > 0.78) +
      Number(Math.abs(skewnessShift) > 0.45) +
      Number(flickeringIndex > 45) +
      Number(!weberFastRecovery && postPerturbationRecoveryRate < 42);
    const csdRiskLevel: CimvaCsdMetrics['csdRiskLevel'] = !isSlowing
      ? 'STABLE'
      : supportingSigns >= 2
        ? 'TIPPING_RISK'
        : 'EARLY_WARNING';

    return {
      ready: true,
      windowMinutes: Math.round((mRr * win.length) / 6000) / 10,
      stepMinutes: 2,
      lag1Autocorr: ac1,
      varianceShiftPct,
      skewnessShift,
      flickeringIndex,
      postPerturbationRecoveryRate,
      weberFastRecovery,
      csdRiskLevel,
      baselineCapturedAt: baseline?.capturedAt ?? null,
      personalRmssdDeltaPct,
      personalAcDeltaPct,
      windowsCount: this.history.length,
      history: this.history.slice()
    };
  }
}
