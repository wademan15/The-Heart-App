/**
 * Takens delay-embedding analytics for the Phase-Space Attractor module (#27).
 *
 * Pure functions on a beat-to-beat RR series (ms). No DOM, no globals, and a
 * seeded RNG, so the same beats always give the same numbers.
 *
 *  - Delay τ      first local minimum of average mutual information on
 *                 equiprobable (rank) bins, with a chance-level floor and an
 *                 autocorrelation 1/e fallback (Fraser & Swinney 1986).
 *  - D₂           Grassberger–Procaccia correlation sum in max-norm with a
 *                 Theiler window; the slope is fit over radii placed at fixed
 *                 quantiles of the pair-distance distribution, so the fit
 *                 region adapts to the data instead of to a fixed ms scale.
 *  - λ₁           Rosenstein (1993) mean log-divergence slope, per beat.
 *  - Surrogates   IAAFT surrogates (Schreiber & Schmitz 1996) on an
 *                 endpoint-matched power-of-two segment, compared by a
 *                 one-sided rank test on nonlinear prediction error.
 *
 * Honest limits: with ≤256 beats these are finite-sample estimates. In a
 * 3-dimensional embedding D₂ cannot exceed 3 and edge effects pull pure noise
 * down to roughly 2.6–2.7. A passed surrogate test rejects "linearly filtered
 * noise"; it is not proof of deterministic chaos.
 */

import type { TakensInfoFlowMetrics } from '../types';

export const EMBED_DIM = 3;
export const MIN_ANALYSIS_BEATS = 64;
export const WINDOW_OPTIONS = [64, 128, 256] as const;
export type TakensWindow = (typeof WINDOW_OPTIONS)[number];
export type TauSetting = 'auto' | 1 | 2 | 3;

export type TakensState = 'CALIBRATING' | 'ORBIT' | 'STRUCTURED' | 'DIFFUSE';

/** D₂ boundaries between ORBIT | STRUCTURED | DIFFUSE (see header for why not 1/2/3). */
export const D2_ORBIT_MAX = 1.6;
export const D2_DIFFUSE_MIN = 2.3;

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------

/** Mulberry32 seeded PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
}

function stdDev(a: ArrayLike<number>): number {
  const n = a.length;
  if (n < 2) return 0;
  const m = mean(a);
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - m) * (a[i] - m);
  return Math.sqrt(s / (n - 1));
}

interface LineFit {
  slope: number;
  intercept: number;
  r2: number;
}

function fitLine(xs: ArrayLike<number>, ys: ArrayLike<number>): LineFit {
  const n = xs.length;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) * (xs[i] - mx);
    syy += (ys[i] - my) * (ys[i] - my);
  }
  if (!(sxx > 0)) return { slope: 0, intercept: my, r2: 0 };
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 0 };
}

function largestPow2AtMost(n: number): number {
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

/** Number of sorted values ≤ r. */
function countAtMost(sorted: Float64Array, r: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] <= r) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------------------------
// Segment selection and conditioning
// ---------------------------------------------------------------------------

export interface Segment {
  start: number;
  length: number;
}

/**
 * Picks the analysis segment: a power-of-two length (radix-2 FFT for the
 * surrogates) ending within the last `slack` beats, chosen so that its two
 * ends match in value and slope. Without endpoint matching the periodic
 * extension implied by the FFT adds spurious high-frequency power to the
 * surrogates and inflates false positives.
 */
export function selectSegment(rr: ArrayLike<number>, maxLen: number, slack = 12): Segment | null {
  const n = rr.length;
  const length = largestPow2AtMost(Math.min(maxLen, n));
  if (length < MIN_ANALYSIS_BEATS) return null;
  const maxOffset = Math.min(slack, n - length);
  let bestStart = n - length;
  let bestCost = Infinity;
  for (let off = 0; off <= maxOffset; off++) {
    const s = n - length - off;
    const e = s + length - 1;
    const jump = Math.abs(rr[s] - rr[e]);
    const slopeJump = Math.abs(rr[s + 1] - rr[s] - (rr[e] - rr[e - 1]));
    // Small preference for the most recent segment when costs tie.
    const cost = jump + slopeJump + off * 1e-6;
    if (cost < bestCost) {
      bestCost = cost;
      bestStart = s;
    }
  }
  return { start: bestStart, length };
}

/**
 * RR from most sensors arrives quantised (1 ms or 1/1024 s). Ties make the
 * correlation sum a staircase at small radii, so integer-valued series get a
 * uniform ±0.5 ms dither (the standard remedy for digitised data).
 */
export function conditionSeries(rr: ArrayLike<number>, seg: Segment, seed = 0x51ed270b): Float64Array {
  const x = new Float64Array(seg.length);
  let allInteger = true;
  for (let i = 0; i < seg.length; i++) {
    x[i] = rr[seg.start + i];
    if (x[i] !== Math.round(x[i])) allInteger = false;
  }
  if (allInteger) {
    const rng = mulberry32(seed);
    for (let i = 0; i < x.length; i++) x[i] += rng() - 0.5;
  }
  return x;
}

// ---------------------------------------------------------------------------
// Delay selection
// ---------------------------------------------------------------------------

function ranksOf(x: ArrayLike<number>): Int32Array {
  const n = x.length;
  const idx = new Int32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  const order = Array.from(idx).sort((a, b) => x[a] - x[b] || a - b);
  const ranks = new Int32Array(n);
  for (let r = 0; r < n; r++) ranks[order[r]] = r;
  return ranks;
}

/** Mutual information (nats) between x(n) and x(n+lag) on equiprobable bins. */
export function mutualInformation(x: ArrayLike<number>, lag: number, bins: number, ranks?: Int32Array): number {
  const n = x.length;
  const pairs = n - lag;
  if (pairs < 8) return 0;
  const rk = ranks ?? ranksOf(x);
  const joint = new Float64Array(bins * bins);
  const pa = new Float64Array(bins);
  const pb = new Float64Array(bins);
  for (let i = 0; i < pairs; i++) {
    const a = Math.min(bins - 1, Math.floor((rk[i] * bins) / n));
    const b = Math.min(bins - 1, Math.floor((rk[i + lag] * bins) / n));
    joint[a * bins + b]++;
    pa[a]++;
    pb[b]++;
  }
  let mi = 0;
  for (let a = 0; a < bins; a++) {
    for (let b = 0; b < bins; b++) {
      const c = joint[a * bins + b];
      if (c > 0) mi += (c / pairs) * Math.log((c * pairs) / (pa[a] * pb[b]));
    }
  }
  return mi;
}

/** Autocorrelation at one lag. */
export function autocorrelation(x: ArrayLike<number>, lag: number): number {
  const n = x.length;
  const m = mean(x);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    den += (x[i] - m) * (x[i] - m);
    if (i + lag < n) num += (x[i] - m) * (x[i + lag] - m);
  }
  return den > 0 ? num / den : 0;
}

/** First lag at which the autocorrelation drops below 1/e (capped at maxLag). */
export function decorrelationLag(x: ArrayLike<number>, maxLag: number): number {
  for (let lag = 1; lag <= maxLag; lag++) {
    if (autocorrelation(x, lag) < 1 / Math.E) return lag;
  }
  return maxLag;
}

export type DelayMethod = 'ami-minimum' | 'acf-1/e' | 'no-dependence';

export interface DelayResult {
  tau: number;
  method: DelayMethod;
  /** ami[k] is the mutual information at lag k+1, in nats. */
  ami: number[];
}

export const MAX_TAU = 6;

/**
 * Delay by the first local minimum of average mutual information. If lag-1
 * information is not above what independent samples give by chance, τ = 1.
 * If there is no genuine minimum, falls back to the 1/e autocorrelation lag.
 */
export function autoDelay(x: ArrayLike<number>, maxLag = 8): DelayResult {
  const n = x.length;
  const bins = Math.max(4, Math.min(8, Math.floor(Math.sqrt(n / 5))));
  const ranks = ranksOf(x);
  const ami: number[] = [];
  for (let lag = 1; lag <= maxLag; lag++) ami.push(mutualInformation(x, lag, bins, ranks));

  // Under independence 2·N·MI ~ χ² with (bins−1)² d.o.f.; 95th percentile by Wilson–Hilferty.
  const df = (bins - 1) * (bins - 1);
  const chi95 = df * Math.pow(1 - 2 / (9 * df) + 1.645 * Math.sqrt(2 / (9 * df)), 3);
  const floor = chi95 / (2 * (n - 1));
  if (ami[0] < floor) return { tau: 1, method: 'no-dependence', ami };

  // A minimum only counts if it is a real dip (≥15 % below lag 1) reached while
  // dependence is still above chance. Otherwise the curve has simply decayed
  // (maps, red noise) or is flat (clean periodic signals), and the 1/e
  // autocorrelation lag is the better-behaved choice.
  for (let k = 1; k < ami.length - 1; k++) {
    if (ami[k] <= ami[k - 1] && ami[k] < ami[k + 1]) {
      if (ami[k] > floor && ami[k] <= 0.85 * ami[0]) {
        return { tau: Math.min(MAX_TAU, k + 1), method: 'ami-minimum', ami };
      }
      break;
    }
    if (ami[k] > ami[k - 1]) break;
  }
  return { tau: Math.min(MAX_TAU, decorrelationLag(x, maxLag)), method: 'acf-1/e', ami };
}

// ---------------------------------------------------------------------------
// Correlation dimension
// ---------------------------------------------------------------------------

/** Number of delay vectors for a series of length n. */
export function embedCount(n: number, tau: number): number {
  return Math.max(0, n - (EMBED_DIM - 1) * tau);
}

function maxNormDist(x: ArrayLike<number>, i: number, j: number, tau: number): number {
  let d = Math.abs(x[i] - x[j]);
  const d1 = Math.abs(x[i + tau] - x[j + tau]);
  if (d1 > d) d = d1;
  const d2 = Math.abs(x[i + 2 * tau] - x[j + 2 * tau]);
  return d2 > d ? d2 : d;
}

export interface D2Result {
  d2: number;
  /** R² of the log–log fit: how straight the scaling region is. */
  r2: number;
  valid: boolean;
  pairs: number;
  logR: number[];
  logC: number[];
}

const D2_Q_LO = 0.02;
const D2_Q_HI = 0.25;
const D2_RADII = 12;

/**
 * Grassberger–Procaccia D₂ for the m=3 delay embedding.
 * Pairs closer in time than the Theiler window are excluded so that serial
 * correlation is not mistaken for geometry. The slope of ln C(r) vs ln r is
 * fit over 12 log-spaced radii between the 2 % and 25 % quantiles of the pair
 * distances. On synthetic 64–256 beat series that range separated a noisy
 * breathing loop (≈1.3–1.5) from noise of any colour (≈2.6–2.7) best; smaller
 * radii mostly measure the noise on the loop, larger ones the cloud's edge.
 */
export function correlationDimension(
  rawX: ArrayLike<number>,
  tau: number,
  theiler: number,
  qLo = D2_Q_LO,
  qHi = D2_Q_HI
): D2Result {
  const bad: D2Result = { d2: 0, r2: 0, valid: false, pairs: 0, logR: [], logC: [] };
  const start = Math.max(0, rawX.length - 512);
  const x: number[] = [];
  for (let i = start; i < rawX.length; i++) {
    if (Number.isFinite(rawX[i])) x.push(rawX[i]);
  }
  const M = embedCount(x.length, tau);
  const w = Math.max(0, Math.floor(theiler));
  const span = M - w - 1;
  if (span < 20) return bad;
  const pairs = (span * (span + 1)) / 2;
  const dist = new Float64Array(pairs);
  let p = 0;
  for (let i = 0; i < M; i++) {
    for (let j = i + w + 1; j < M; j++) dist[p++] = maxNormDist(x, i, j, tau);
  }
  dist.sort();

  let iLo = Math.max(Math.floor(qLo * pairs), 20);
  while (iLo < pairs && !(dist[iLo] > 0)) iLo++;
  const iHi = Math.floor(qHi * pairs);
  if (iHi - iLo < 30) return { ...bad, pairs };
  const rLo = dist[iLo];
  const rHi = dist[iHi];
  if (!(rHi > rLo * 1.5)) return { ...bad, pairs };

  const logR: number[] = [];
  const logC: number[] = [];
  for (let k = 0; k < D2_RADII; k++) {
    const r = rLo * Math.pow(rHi / rLo, k / (D2_RADII - 1));
    const c = countAtMost(dist, r) / pairs;
    if (c > 0) {
      logR.push(Math.log(r));
      logC.push(Math.log(c));
    }
  }
  if (logR.length < 6) return { ...bad, pairs };
  const fit = fitLine(logR, logC);
  const ok = Number.isFinite(fit.slope) && fit.slope > 0;
  return {
    d2: ok ? Math.min(EMBED_DIM, fit.slope) : 0,
    r2: fit.r2,
    valid: ok,
    pairs,
    logR,
    logC
  };
}

// ---------------------------------------------------------------------------
// Nonlinear prediction error
// ---------------------------------------------------------------------------

/**
 * Leave-out, one-beat-ahead, locally constant predictor in the m=3 embedding:
 * the next RR after each delay vector is predicted as the mean of what
 * followed its k nearest neighbours (Theiler-excluded). Returns RMS error
 * divided by the series SD: 0 is perfect, ~1 is no better than the mean.
 */
export function predictionError(x: ArrayLike<number>, tau: number, theiler: number, k = 4): number {
  const span = (EMBED_DIM - 1) * tau;
  const n = x.length - span - 1;
  const sd = stdDev(x);
  if (n < 20 || !(sd > 0)) return 1;
  const nd = new Float64Array(k);
  const nj = new Int32Array(k);
  let se = 0;
  let cnt = 0;
  for (let i = 0; i < n; i++) {
    let found = 0;
    for (let j = 0; j < n; j++) {
      if (Math.abs(i - j) <= theiler) continue;
      const d = maxNormDist(x, i, j, tau);
      if (found < k || d < nd[found - 1]) {
        let pos = found < k ? found : k - 1;
        while (pos > 0 && nd[pos - 1] > d) {
          nd[pos] = nd[pos - 1];
          nj[pos] = nj[pos - 1];
          pos--;
        }
        nd[pos] = d;
        nj[pos] = j;
        if (found < k) found++;
      }
    }
    if (!found) continue;
    let pred = 0;
    for (let q = 0; q < found; q++) pred += x[nj[q] + span + 1];
    pred /= found;
    const e = x[i + span + 1] - pred;
    se += e * e;
    cnt++;
  }
  return cnt ? Math.sqrt(se / cnt) / sd : 1;
}

// ---------------------------------------------------------------------------
// Largest Lyapunov exponent (Rosenstein)
// ---------------------------------------------------------------------------

export interface LyapunovResult {
  /** Mean log-divergence slope per beat (nats/beat). */
  perBeat: number;
  /** Mean ln distance after k beats. */
  curve: number[];
  valid: boolean;
}

/**
 * Rosenstein et al. (1993): follow each point's nearest neighbour (outside the
 * Theiler window) forward and fit the initial slope of the mean log distance.
 * Noise also gives a positive slope, so this is only a Lyapunov exponent when
 * the surrogate test supports deterministic structure.
 */
export function lyapunovRosenstein(rawX: ArrayLike<number>, tau: number, theiler: number, horizon = 8, fitSteps = 4): LyapunovResult {
  const start = Math.max(0, rawX.length - 512);
  const x: number[] = [];
  for (let i = start; i < rawX.length; i++) {
    if (Number.isFinite(rawX[i])) x.push(rawX[i]);
  }
  const M = embedCount(x.length, tau);
  const limit = M - horizon;
  const bad: LyapunovResult = { perBeat: 0, curve: [], valid: false };
  if (limit < 30) return bad;
  const sums = new Float64Array(horizon + 1);
  const nums = new Float64Array(horizon + 1);
  for (let i = 0; i < limit; i++) {
    let best = -1;
    let bestD = Infinity;
    for (let j = 0; j < limit; j++) {
      if (Math.abs(i - j) <= theiler) continue;
      const d = maxNormDist(x, i, j, tau);
      if (d > 0 && d < bestD) {
        bestD = d;
        best = j;
      }
    }
    if (best < 0) continue;
    for (let k = 0; k <= horizon; k++) {
      const d = maxNormDist(x, i + k, best + k, tau);
      if (d > 0) {
        sums[k] += Math.log(d);
        nums[k]++;
      }
    }
  }
  const curve: number[] = [];
  for (let k = 0; k <= horizon; k++) {
    if (!nums[k]) return bad;
    curve.push(sums[k] / nums[k]);
  }
  const ks: number[] = [];
  const ys: number[] = [];
  for (let k = 0; k <= Math.min(fitSteps, horizon); k++) {
    ks.push(k);
    ys.push(curve[k]);
  }
  const fit = fitLine(ks, ys);
  return { perBeat: fit.slope, curve, valid: Number.isFinite(fit.slope) };
}

// ---------------------------------------------------------------------------
// FFT + IAAFT surrogates
// ---------------------------------------------------------------------------

/** In-place radix-2 FFT. `inverse` includes the 1/N scaling. */
export function fftRadix2(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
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
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let s = 0; s < n; s += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = s + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Iterative amplitude-adjusted Fourier-transform surrogate: keeps the exact
 * value distribution and (to convergence) the power spectrum of x while
 * destroying any other structure. Length must be a power of two.
 */
export function iaaftSurrogate(x: Float64Array, rng: () => number, maxIter = 100): Float64Array {
  const n = x.length;
  const sorted = Float64Array.from(x).sort();
  const re = Float64Array.from(x);
  const im = new Float64Array(n);
  fftRadix2(re, im);
  const amp = new Float64Array(n);
  for (let k = 0; k < n; k++) amp[k] = Math.hypot(re[k], im[k]);

  let s = Float64Array.from(x);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = s[i];
    s[i] = s[j];
    s[j] = t;
  }
  const order = new Int32Array(n);
  let prevOrder = new Int32Array(n).fill(-1);
  const idx: number[] = new Array(n);
  for (let it = 0; it < maxIter; it++) {
    re.set(s);
    im.fill(0);
    fftRadix2(re, im);
    for (let k = 0; k < n; k++) {
      const a = Math.hypot(re[k], im[k]);
      if (a > 0) {
        re[k] = (re[k] / a) * amp[k];
        im[k] = (im[k] / a) * amp[k];
      } else {
        re[k] = amp[k];
        im[k] = 0;
      }
    }
    fftRadix2(re, im, true);
    for (let i = 0; i < n; i++) idx[i] = i;
    idx.sort((a, b) => re[a] - re[b] || a - b);
    const next = new Float64Array(n);
    let same = true;
    for (let r = 0; r < n; r++) {
      order[r] = idx[r];
      if (order[r] !== prevOrder[r]) same = false;
      next[idx[r]] = sorted[r];
    }
    s = next;
    if (same) break;
    prevOrder = Int32Array.from(order);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Fast analysis (per update)
// ---------------------------------------------------------------------------

export interface TakensAnalysis {
  ready: boolean;
  beatsAvailable: number;
  beatsUsed: number;
  segment: Segment | null;
  tau: number;
  autoTau: number;
  tauMethod: DelayMethod;
  ami: number[];
  theiler: number;
  meanRR: number;
  sdRR: number;
  d2: D2Result;
  /** Normalised one-beat prediction error (0 perfect, ~1 none). */
  npe: number;
  /** max(0, 1 − npe²): share of beat-to-beat variance the last 3 delayed beats explain. */
  predictability: number;
  lyapunov: LyapunovResult;
  /** The conditioned series the numbers were computed on (for the surrogate test). */
  series: Float64Array | null;
}

const EMPTY_D2: D2Result = { d2: 0, r2: 0, valid: false, pairs: 0, logR: [], logC: [] };
const EMPTY_LLE: LyapunovResult = { perBeat: 0, curve: [], valid: false };

export function theilerWindow(x: ArrayLike<number>, tau: number): number {
  const M = embedCount(x.length, tau);
  const w = Math.max((EMBED_DIM - 1) * tau, decorrelationLag(x, 12));
  return Math.max(1, Math.min(w, Math.floor(M / 8)));
}

export function analyzeTakens(rr: ArrayLike<number>, windowBeats: number, tauSetting: TauSetting, tauOverride?: number): TakensAnalysis {
  const segment = selectSegment(rr, windowBeats);
  if (!segment) {
    return {
      ready: false,
      beatsAvailable: rr.length,
      beatsUsed: 0,
      segment: null,
      tau: typeof tauSetting === 'number' ? tauSetting : 1,
      autoTau: 1,
      tauMethod: 'no-dependence',
      ami: [],
      theiler: 0,
      meanRR: mean(rr),
      sdRR: stdDev(rr),
      d2: EMPTY_D2,
      npe: 1,
      predictability: 0,
      lyapunov: EMPTY_LLE,
      series: null
    };
  }
  const x = conditionSeries(rr, segment);
  const delay = autoDelay(x);
  const tau = tauOverride ?? (tauSetting === 'auto' ? delay.tau : tauSetting);
  const theiler = theilerWindow(x, tau);
  const npe = predictionError(x, tau, theiler);
  return {
    ready: true,
    beatsAvailable: rr.length,
    beatsUsed: segment.length,
    segment,
    tau,
    autoTau: delay.tau,
    tauMethod: delay.method,
    ami: delay.ami,
    theiler,
    meanRR: mean(x),
    sdRR: stdDev(x),
    d2: correlationDimension(x, tau, theiler),
    npe,
    predictability: Math.max(0, 1 - npe * npe),
    lyapunov: lyapunovRosenstein(x, tau, theiler),
    series: x
  };
}

// ---------------------------------------------------------------------------
// Surrogate test (incremental so it never blocks a frame)
// ---------------------------------------------------------------------------

export interface SurrogateResult {
  count: number;
  /** Prediction error of the real beats. */
  realNpe: number;
  surrogateNpeMean: number;
  surrogateNpeMin: number;
  /** One-sided rank p-value: (1 + #surrogates at least as predictable) / (count + 1). */
  pValue: number;
  /** True when the real series is more predictable than every surrogate (p = 1/(count+1)). */
  significant: boolean;
  realD2: number;
  surrogateD2Mean: number;
  surrogateD2Sd: number;
}

export interface SurrogateJob {
  /** Computes one more surrogate. Returns true while work remains. */
  step: () => boolean;
  readonly done: boolean;
  result: () => SurrogateResult | null;
}

export const SURROGATE_COUNT = 19;

/**
 * Null hypothesis: the beats are a stationary linear Gaussian process seen
 * through a static monotone distortion. With 19 surrogates, a real series
 * that predicts better than all of them rejects that at p = 0.05 (one-sided).
 */
export function createSurrogateJob(
  series: Float64Array,
  tau: number,
  theiler: number,
  count = SURROGATE_COUNT,
  seed = 0x7a6b3c1d
): SurrogateJob {
  const rng = mulberry32(seed);
  const realNpe = predictionError(series, tau, theiler);
  const realD2 = correlationDimension(series, tau, theiler);
  const npes: number[] = [];
  const d2s: number[] = [];
  let made = 0;
  return {
    step() {
      if (made >= count) return false;
      const s = iaaftSurrogate(series, rng);
      npes.push(predictionError(s, tau, theiler));
      const d = correlationDimension(s, tau, theiler);
      if (d.valid) d2s.push(d.d2);
      made++;
      return made < count;
    },
    get done() {
      return made >= count;
    },
    result() {
      if (made < count) return null;
      let atLeastAsGood = 0;
      let min = Infinity;
      for (const e of npes) {
        if (e <= realNpe) atLeastAsGood++;
        if (e < min) min = e;
      }
      return {
        count,
        realNpe,
        surrogateNpeMean: mean(npes),
        surrogateNpeMin: min,
        pValue: (1 + atLeastAsGood) / (count + 1),
        significant: atLeastAsGood === 0,
        realD2: realD2.valid ? realD2.d2 : 0,
        surrogateD2Mean: mean(d2s),
        surrogateD2Sd: stdDev(d2s)
      };
    }
  };
}

export function runSurrogateTest(series: Float64Array, tau: number, theiler: number, count = SURROGATE_COUNT, seed?: number): SurrogateResult {
  const job = createSurrogateJob(series, tau, theiler, count, seed);
  while (job.step());
  return job.result() as SurrogateResult;
}

// ---------------------------------------------------------------------------
// Hysteresis
// ---------------------------------------------------------------------------

export function classifyD2(d2: number): TakensState {
  if (!(d2 > 0)) return 'CALIBRATING';
  if (d2 < D2_ORBIT_MAX) return 'ORBIT';
  if (d2 > D2_DIFFUSE_MIN) return 'DIFFUSE';
  return 'STRUCTURED';
}

/**
 * Keeps the state label from flickering: D₂ must clear a boundary by `margin`
 * to leave the current state, and the new state must be proposed on `dwell`
 * consecutive updates before it is shown.
 */
export class StateGate {
  private current: TakensState = 'CALIBRATING';
  private candidate: TakensState = 'CALIBRATING';
  private streak = 0;
  private readonly dwell: number;
  private readonly margin: number;

  constructor(dwell = 3, margin = 0.12) {
    this.dwell = dwell;
    this.margin = margin;
  }

  get state(): TakensState {
    return this.current;
  }

  reset(): void {
    this.current = 'CALIBRATING';
    this.candidate = 'CALIBRATING';
    this.streak = 0;
  }

  update(d2: number): TakensState {
    if (!(d2 > 0)) return this.current;
    let next = classifyD2(d2);
    const m = this.margin;
    if (this.current === 'ORBIT' && d2 < D2_ORBIT_MAX + m) next = 'ORBIT';
    else if (this.current === 'DIFFUSE' && d2 > D2_DIFFUSE_MIN - m) next = 'DIFFUSE';
    else if (this.current === 'STRUCTURED' && d2 >= D2_ORBIT_MAX - m && d2 <= D2_DIFFUSE_MIN + m) next = 'STRUCTURED';

    if (this.current === 'CALIBRATING') {
      this.current = next;
      this.candidate = next;
      this.streak = 0;
    } else if (next === this.current) {
      this.candidate = next;
      this.streak = 0;
    } else if (next === this.candidate) {
      if (++this.streak >= this.dwell) {
        this.current = next;
        this.streak = 0;
      }
    } else {
      this.candidate = next;
      this.streak = 1;
    }
    return this.current;
  }
}

/** Generic "must repeat N times before it changes" gate, used for the auto delay. */
export class DwellGate<T> {
  private current: T;
  private candidate: T;
  private streak = 0;
  private readonly dwell: number;
  constructor(current: T, dwell = 3) {
    this.current = current;
    this.candidate = current;
    this.dwell = dwell;
  }
  get value(): T {
    return this.current;
  }
  update(next: T, immediate = false): T {
    if (immediate || next === this.current) {
      this.current = immediate ? next : this.current;
      this.candidate = this.current;
      this.streak = 0;
    } else if (next === this.candidate) {
      if (++this.streak >= this.dwell) {
        this.current = next;
        this.streak = 0;
      }
    } else {
      this.candidate = next;
      this.streak = 1;
    }
    return this.current;
  }
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

/** Linear up to `knee`, then eases smoothly toward `limit` so outliers stay visible but ordered. */
export function softCompress(u: number, knee = 1.2, limit = 1.55): number {
  const a = Math.abs(u);
  if (a <= knee) return u;
  const room = limit - knee;
  return Math.sign(u) * (knee + room * (1 - Math.exp(-(a - knee) / room)));
}

export interface ViewFrame {
  centre: number;
  scale: number;
}

/**
 * Anchored display frame: the centre and scale only move when the data has
 * drifted clearly out of the current frame, so the cloud does not breathe
 * with every beat.
 */
export function updateViewFrame(prev: ViewFrame | null, rr: ArrayLike<number>): ViewFrame {
  const n = rr.length;
  if (n < 2) return prev ?? { centre: 850, scale: 60 };
  const m = mean(rr);
  const dev = new Float64Array(n);
  for (let i = 0; i < n; i++) dev[i] = Math.abs(rr[i] - m);
  dev.sort();
  const want = Math.max(15, dev[Math.min(n - 1, Math.floor(0.97 * n))]);
  if (!prev) return { centre: m, scale: want };
  let { centre, scale } = prev;
  if (want > scale * 1.2 || want < scale * 0.65) scale = want;
  if (Math.abs(m - centre) > 0.2 * scale) centre = m;
  return centre === prev.centre && scale === prev.scale ? prev : { centre, scale };
}

// ---------------------------------------------------------------------------
// Pillar 3: Pointwise Scaling Index alpha_i (Schmidt & Morfill) &
//           40 ms Coarse-Grained 3D Markov Net Information Flow Delta_i
// ---------------------------------------------------------------------------

/**
 * Computes Schmidt & Morfill local Scaling Index (N_i(r) ~ r^(alpha_i)) and
 * 40 ms coarse-grained 3D Markov Net Information Flow (Delta_i) in the
 * 3D Takens embedding (RR_i, RR_{i+tau}, RR_{i+2*tau}).
 *
 * - alpha_i separates tight sinus-core attractor points from sparse ectopic/arrhythmic
 *   clusters via Delta_alpha (90th - 10th percentile spread).
 * - Delta_i measures local thermodynamic information creation (>0, active perturbation
 *   leaving dense states into rarer states) vs dissipation (<0, return-to-attractor relaxation):
 *     Delta_i = sum_j P_{i->j} * log2(P_i / P_j)  (in bits)
 */
export function computeTakensInfoFlow(
  rr: ArrayLike<number>,
  tau = 1,
  cellSizeMs = 40
): TakensInfoFlowMetrics {
  const stepTau = Math.max(1, Math.floor(tau));
  const nRaw = rr.length;
  const maxUse = 256;
  const start = Math.max(0, nRaw - maxUse);
  const len = nRaw - start;
  const M = len - 2 * stepTau;

  if (M < 36) {
    return {
      ready: false,
      pointAlphas: [],
      meanAlpha: 0,
      deltaAlpha: 0,
      ectopicClusterCount: 0,
      pointDeltaI: [],
      netInfoFlow: 0,
      creationFlow: 0,
      dissipationFlow: 0,
      occupiedCells: 0,
      cellSizeMs
    };
  }

  // Build 3D delay vectors (x_i, y_i, z_i) = (RR_i, RR_{i+tau}, RR_{i+2*tau})
  const vx = new Float64Array(M);
  const vy = new Float64Array(M);
  const vz = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    vx[i] = rr[start + i];
    vy[i] = rr[start + i + stepTau];
    vz[i] = rr[start + i + 2 * stepTau];
  }

  // 1. Pointwise Scaling Index alpha_i using smooth Gaussian kernel weighting
  //    alpha_i(r) = sum_j [2 * (d_ij / r)^2 * exp(-(d_ij/r)^2)] / sum_j [exp(-(d_ij/r)^2)]
  //    Choosing adaptive radius r from the 25th percentile of pairwise Euclidean distances
  const sampleDists: number[] = [];
  const stride = Math.max(1, Math.floor(M / 48));
  for (let i = 0; i < M; i += stride) {
    for (let j = i + 1; j < M; j += stride) {
      const d = Math.hypot(vx[i] - vx[j], vy[i] - vy[j], vz[i] - vz[j]);
      if (d > 0) sampleDists.push(d);
    }
  }
  sampleDists.sort((a, b) => a - b);
  const rScale = Math.max(
    12,
    sampleDists.length > 0 ? sampleDists[Math.floor(sampleDists.length * 0.28)] : 45
  );
  const invR2 = 1 / (rScale * rScale);

  const pointAlphas = new Array<number>(M);
  for (let i = 0; i < M; i++) {
    let num = 0;
    let den = 0;
    for (let j = 0; j < M; j++) {
      if (i === j) continue;
      const dx = vx[i] - vx[j];
      const dy = vy[i] - vy[j];
      const dz = vz[i] - vz[j];
      const q = (dx * dx + dy * dy + dz * dz) * invR2;
      if (q > 14) continue;
      const w = Math.exp(-q);
      num += 2 * q * w;
      den += w;
    }
    // Isolated points with zero Gaussian-kernel neighbors map to 0.1 (sparse ectopic outlier), not 3.0 (core)
    pointAlphas[i] = den > 1e-9 ? Math.min(3.5, Math.max(0.1, num / den)) : 0.1;
  }

  const sortedAlpha = pointAlphas.slice().sort((a, b) => a - b);
  const meanAlpha = mean(pointAlphas);
  const p10 = sortedAlpha[Math.floor(sortedAlpha.length * 0.1)];
  const p90 = sortedAlpha[Math.min(sortedAlpha.length - 1, Math.floor(sortedAlpha.length * 0.9))];
  const deltaAlpha = Math.max(0, p90 - p10);
  // Sparse outlier points with alpha_i < 0.75 (isolated ectopic islands) or > mean + 2 SD
  const sdAlpha = stdDev(pointAlphas);
  let ectopicClusterCount = 0;
  for (let i = 0; i < M; i++) {
    if (pointAlphas[i] < 0.72 || pointAlphas[i] > meanAlpha + Math.max(0.65, 2.0 * sdAlpha)) {
      ectopicClusterCount++;
    }
  }

  // 2. 40 ms Coarse-Grained 3D Cube Markov Net Information Flow Delta_i
  const invCell = 1 / Math.max(10, cellSizeMs);
  const cellKeys = new Array<string>(M);
  const cellCounts = new Map<string, number>();
  const transitions = new Map<string, Map<string, number>>();

  for (let i = 0; i < M; i++) {
    const cx = Math.floor(vx[i] * invCell);
    const cy = Math.floor(vy[i] * invCell);
    const cz = Math.floor(vz[i] * invCell);
    const key = `${cx},${cy},${cz}`;
    cellKeys[i] = key;
    cellCounts.set(key, (cellCounts.get(key) ?? 0) + 1);
  }

  for (let i = 0; i < M - 1; i++) {
    const from = cellKeys[i];
    const to = cellKeys[i + 1];
    let row = transitions.get(from);
    if (!row) {
      row = new Map<string, number>();
      transitions.set(from, row);
    }
    row.set(to, (row.get(to) ?? 0) + 1);
  }

  // Precompute outgoing transition totals per cell for forward P(j|i) and reverse P(i|j)
  const outTotals = new Map<string, number>();
  transitions.forEach((row, cellI) => {
    let total = 0;
    row.forEach(c => {
      total += c;
    });
    outTotals.set(cellI, total);
  });

  // Compute Shaw stationary-density state information flow (matches docstring & lorenzDsp):
  //   Delta_i = sum_j P(j|i) * log2((P_i + eps) / (P_j + eps)),  eps = 0.5 / M
  // Positive Delta_i: trajectory leaves dense attractor core into rarer outer state;
  // Negative Delta_i: return-to-attractor relaxation into denser core state.
  const eps = 0.5 / Math.max(1, M);
  const cellDelta = new Map<string, number>();
  let creationFlow = 0;
  let dissipationFlow = 0;

  cellCounts.forEach((cntI, cellI) => {
    const pI = cntI / M;
    const row = transitions.get(cellI);
    const outI = outTotals.get(cellI) ?? 0;
    if (!row || outI <= 0) {
      cellDelta.set(cellI, 0);
      return;
    }
    let deltaI = 0;
    row.forEach((cIJ, cellJ) => {
      const pIJ = cIJ / outI;
      const pJ = (cellCounts.get(cellJ) ?? 0) / M;
      deltaI += pIJ * Math.log2((pI + eps) / (pJ + eps));
    });
    cellDelta.set(cellI, deltaI);
    if (deltaI > 0) creationFlow += deltaI * pI;
    else dissipationFlow += Math.abs(deltaI) * pI;
  });

  const pointDeltaI = new Array<number>(M);
  let sumDelta = 0;
  for (let i = 0; i < M; i++) {
    const cellI = cellKeys[i];
    const cellVal = cellDelta.get(cellI) ?? 0;
    let stepDelta = 0;
    if (i + 1 < M) {
      const cellJ = cellKeys[i + 1];
      const pI = (cellCounts.get(cellI) ?? 0) / M;
      const pJ = (cellCounts.get(cellJ) ?? 0) / M;
      stepDelta = Math.log2((pI + eps) / (pJ + eps));
    }
    const blended = 0.65 * cellVal + 0.35 * stepDelta;
    pointDeltaI[i] = blended;
    sumDelta += blended;
  }

  return {
    ready: true,
    pointAlphas,
    meanAlpha,
    deltaAlpha,
    ectopicClusterCount,
    pointDeltaI,
    netInfoFlow: sumDelta / M,
    creationFlow,
    dissipationFlow,
    occupiedCells: cellCounts.size,
    cellSizeMs
  };
}

