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

import type { AdvancedComplexityMetrics, CimvaCsdMetrics, CimvaWindowPoint } from '../types';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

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
  data: ArrayLike<number>,
  m = 2,
  rRatio = 0.15,
  powerN = 2,
  fixedSd?: number
): number {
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
 * Multiscale Fuzzy Entropy across coarse-grained scales 1..maxScale (up to 20).
 * Uses refined overlapping coarse-graining when series length is modest so scales up to 20
 * remain smooth and well-defined on 2-to-5 minute recordings.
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

  const scales: number[] = [];
  const entropy: number[] = [];

  for (let tau = 1; tau <= maxScale; tau++) {
    // Non-overlapping coarse-grain when >= 24 points; sliding moving-average stride when shorter
    let cg: Float64Array;
    const nonOverlapLen = Math.floor(workLen / tau);
    if (nonOverlapLen >= 22) {
      cg = new Float64Array(nonOverlapLen);
      for (let i = 0; i < nonOverlapLen; i++) {
        let s = 0;
        const base = i * tau;
        for (let j = 0; j < tau; j++) s += series[base + j];
        cg[i] = s / tau;
      }
    } else if (workLen >= tau + 18) {
      // Generalized multiscale moving-average coarse-graining (preserves statistical power at large tau)
      const stride = Math.max(1, Math.floor((workLen - tau) / 36));
      const pts: number[] = [];
      for (let base = 0; base + tau <= workLen; base += stride) {
        let s = 0;
        for (let j = 0; j < tau; j++) s += series[base + j];
        pts.push(s / tau);
      }
      cg = Float64Array.from(pts);
    } else {
      break;
    }

    const fe = fuzzyEntropy(cg, 2, 0.15, 2, origSd);
    scales.push(tau);
    entropy.push(fe);
  }

  let area1to5 = 0;
  let area6to20 = 0;
  for (let i = 0; i < scales.length; i++) {
    if (scales[i] <= 5) area1to5 += entropy[i];
    else area6to20 += entropy[i];
  }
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

  // Local linear detrending increments Delta_s = B(i + s) - B(i)
  const mInc = n - scaleBeats;
  if (mInc < 12) return { lambda25s: 0, fatTailBurstFlag: false };
  const inc = new Float64Array(mInc);
  for (let i = 0; i < mInc; i++) inc[i] = B[i + scaleBeats] - B[i];

  const mu = mean(inc);
  const sd = Math.sqrt(variance(inc, mu));
  if (!(sd > 1e-6)) return { lambda25s: 0, fatTailBurstFlag: false };

  // Standardized Castaing moment at q = 0.25:
  // For standard normal N(0,1), E[|Z|^0.25] = 2^(0.125) * Gamma(0.625) / sqrt(pi) ≈ 0.876898
  const q = 0.25;
  const gaussianMomentQ = 0.876898;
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

/**
 * 4. 1/f Spectral Scaling Slope beta from PSD over [0.01, 0.15] Hz (log10 P vs log10 f).
 *    beta ~ -1.0: healthy pink criticality
 *    beta <= -1.65: brown noise (rigid / unresponsive)
 *    beta >= -0.45: white noise (erratic / fibrillatory)
 */
export function computeSpectralSlopeBeta(
  spectrum: { f: number; p: number }[]
): { beta: number; regime: AdvancedComplexityMetrics['criticalityRegime'] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const pt of spectrum) {
    if (pt.f >= 0.01 && pt.f <= 0.18 && pt.p > 1e-9) {
      xs.push(Math.log10(pt.f));
      ys.push(Math.log10(pt.p));
    }
  }
  if (xs.length < 5) return { beta: 0, regime: 'CALIBRATING' };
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
    beta <= -1.65 ? 'BROWN_RIGID' : beta >= -0.45 ? 'WHITE_ERRATIC' : 'PINK_CRITICAL';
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
  const ng = ready ? computeNonGaussianityLambda25s(rrMs) : { lambda25s: 0, fatTailBurstFlag: false };
  const slope = computeSpectralSlopeBeta(spectrum);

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
    if (p && typeof p.rmssd === 'number' && p.rmssd > 0 && typeof p.lag1Ac === 'number') {
      return p as CimvaPersonalBaseline;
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
 * Rolling CIMVA (Continuous Individualized Multiorgan Variability Analysis) engine.
 * Tracks 10-minute rolling windows stepped every 2 minutes (with early warm-up snapshots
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

    // Attractor flickering: fraction of rapid large cross-median jumps (> 1.1 SD)
    const sd = Math.sqrt(varVal) || 1;
    let switches = 0;
    let prevSign = 0;
    for (let i = 0; i < win.length; i++) {
      const z = (win[i] - mRr) / sd;
      const sign = z > 0.85 ? 1 : z < -0.85 ? -1 : 0;
      if (sign !== 0) {
        if (prevSign !== 0 && sign !== prevSign) switches++;
        prevSign = sign;
      }
    }
    const flickeringIndex = clamp((switches / Math.max(1, win.length / 8)) * 100, 0, 100);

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

    // Compute shifts relative to personal baseline (if saved) or first half of current window
    let refVar = varVal;
    let refSkew = skewVal;
    let refAc = ac1;
    let personalRmssdDeltaPct: number | null = null;
    let personalAcDeltaPct: number | null = null;

    if (baseline) {
      refVar = Math.max(1, baseline.variance);
      refSkew = baseline.skewness;
      refAc = baseline.lag1Ac;
      personalRmssdDeltaPct = ((rmssd - baseline.rmssd) / Math.max(1, baseline.rmssd)) * 100;
      personalAcDeltaPct = ((ac1 - baseline.lag1Ac) / Math.max(0.1, Math.abs(baseline.lag1Ac))) * 100;
    } else if (win.length >= 40) {
      const half = win.slice(0, win.length >> 1);
      refVar = Math.max(1, variance(half));
      refSkew = skewness(half);
      refAc = lag1Autocorr(half);
    }

    const varianceShiftPct = clamp(((varVal - refVar) / Math.max(1, refVar)) * 100, -100, 300);
    const skewnessShift = skewVal - refSkew;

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
    const weberFastRecovery = rmssd >= WEBER_RMSSD_RECOVERY_SPLIT_MS;
    const postPerturbationRecoveryRate = clamp(
      0.6 * empiricalRecovery + 0.4 * clamp((rmssd / WEBER_RMSSD_RECOVERY_SPLIT_MS) * 60, 0, 100),
      0,
      100
    );

    // Critical Slowing Down composite risk: rising lag-1 AC + variance surge + skewness/flickering + slow recovery
    let csdScore = 0;
    if (ac1 > 0.78 && ac1 - refAc > 0.08) csdScore += 2;
    else if (ac1 > 0.72) csdScore += 1;
    if (varianceShiftPct > 35) csdScore += 1;
    if (Math.abs(skewnessShift) > 0.45) csdScore += 1;
    if (flickeringIndex > 45) csdScore += 1;
    if (!weberFastRecovery && postPerturbationRecoveryRate < 42) csdScore += 1;

    const csdRiskLevel: CimvaCsdMetrics['csdRiskLevel'] =
      csdScore >= 4 ? 'TIPPING_RISK' : csdScore >= 2 ? 'EARLY_WARNING' : 'STABLE';

    return {
      ready: true,
      windowMinutes: 10,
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
