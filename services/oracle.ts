// When the next heartbeat will come, learned from this heart's own last few minutes.
//
// The change from one beat to the next is read off the last six beats by a regression that is fitted
// again at every beat, with older beats counting less and less. The arrival follows an inverse Gaussian
// around that, as in the point-process models of the heartbeat (Barbieri 2005), as wide as the forecasts
// have lately missed by. Every beat only ever sees the beats before it, so the hits are honest.

import type { OracleMetrics } from '../types';

const ORDER = 6;
const LOOK_BACK = 240;
/** What a beat still counts for one beat later, in the regression and in the running mean. */
const KEEP = 0.99;
const KEEP_MEAN = 0.98;
/** Pull towards "the same as the last beat", as a share of the variance. */
const RIDGE = 0.02;
/** Forecasts scored for the width of the window, the hits and the fit. */
const SCORED = 32;
const MIN_SCORED = 8;
/** Half the width of a window that holds nine beats in ten, in standard deviations. */
const NINETY = 1.645;

export const NO_FORECAST: OracleMetrics = { nextBeatMs: 0, scored: 0, insideWindow: 0 };

/** Abramowitz & Stegun 7.1.26 rational approximation of erf(x), max error < 1.5e-7. */
function erfApprox(x: number): number {
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return Math.sign(x) * (1 - poly * Math.exp(-ax * ax));
}

const normCdf = (z: number): number => (z < -8 ? 0 : z > 8 ? 1 : 0.5 * (1 + erfApprox(z / Math.SQRT2)));

/** Chance that the beat has come by `x` under an inverse Gaussian with this mean and shape. */
export function inverseGaussianCdf(x: number, mean: number, shape: number): number {
  if (!(x > 0) || !(mean > 0) || !(shape > 0)) return 0;
  const root = Math.sqrt(shape / x);
  const upper = root * (x / mean + 1);
  // exp(2 shape / mean) overflows for a heartbeat, so the second term is taken as a logarithm
  const logTail = -0.5 * upper * upper - Math.log(upper * Math.sqrt(2 * Math.PI)) + Math.log1p(-1 / (upper * upper + 3));
  const second = upper < 4 ? Math.exp((2 * shape) / mean) * normCdf(-upper) : Math.exp((2 * shape) / mean + logTail);
  return Math.min(1, normCdf(root * (x / mean - 1)) + second);
}

/** Beats per second at `x` if the beat has not come before then. */
function hazardPerSec(x: number, mean: number, shape: number): number {
  const density = Math.sqrt(shape / (2 * Math.PI * x ** 3)) * Math.exp((-shape * (x - mean) ** 2) / (2 * mean * mean * x));
  return (1000 * density) / Math.max(1e-6, 1 - inverseGaussianCdf(x, mean, shape));
}

/** Solves the small symmetric system `a w = b` in place. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    for (let r = i + 1; r < n; r++) {
      const f = a[r][i] / a[i][i];
      for (let c = i; c < n; c++) a[r][c] -= f * a[i][c];
      b[r] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= a[i][c] * b[c];
    b[i] /= a[i][i];
  }
  return b;
}

/** One forecast per beat of `rr`: `out[k]` is what was expected for beat k + 1 once beat k was in. */
export function forecastBeats(rr: readonly number[]): number[] {
  const gram = Array.from({ length: ORDER }, () => new Array<number>(ORDER).fill(0));
  const cross = new Array<number>(ORDER).fill(0);
  let mean = rr[0];
  let variance = 0;
  let weight = 0;
  let seen: number[] | null = null;
  return rr.map((beat, k) => {
    if (seen) {
      const change = beat - rr[k - 1];
      weight = weight * KEEP + 1;
      for (let i = 0; i < ORDER; i++) {
        cross[i] = cross[i] * KEEP + seen[i] * change;
        for (let j = 0; j < ORDER; j++) gram[i][j] = gram[i][j] * KEEP + seen[i] * seen[j];
      }
    }
    const newest = Math.max(1 - KEEP_MEAN, 1 / (k + 1));
    mean += (beat - mean) * newest;
    variance += ((beat - mean) ** 2 - variance) * newest;
    if (k < ORDER - 1) return beat;
    const last = Array.from({ length: ORDER }, (_, i) => rr[k - i] - mean);
    seen = last;
    if (weight < ORDER + 4 || variance <= 0) return beat;
    const pull = RIDGE * weight * variance + 1e-3;
    const w = solve(gram.map((row, i) => row.map((v, j) => (i === j ? v + pull : v))), cross.slice());
    return Math.max(280, Math.min(2200, beat + w.reduce((sum, wi, i) => sum + wi * last[i], 0)));
  });
}

/** Forecast of the next beat from the cleaned beat-to-beat intervals (ms), oldest first. */
export function forecastNextBeat(intervals: readonly number[]): OracleMetrics {
  const rr = intervals.slice(-LOOK_BACK);
  if (rr.length < 2) return NO_FORECAST;
  const forecasts = forecastBeats(rr);
  const nextBeatMs = forecasts[rr.length - 1];
  const from = Math.max(ORDER + 1, rr.length - SCORED);
  const misses: number[] = [];
  for (let k = from; k < rr.length; k++) misses.push(rr[k] - forecasts[k - 1]);
  if (misses.length < MIN_SCORED) return { ...NO_FORECAST, nextBeatMs };

  const spreadMs = Math.max(2, Math.sqrt(misses.reduce((s, m) => s + m * m, 0) / misses.length));
  const shapeFor = (mean: number) => mean ** 3 / spreadMs ** 2;
  const shape = shapeFor(nextBeatMs);

  // If the window has the right width and form, the chances the beats came at fill 0..1 evenly
  const chances = misses
    .map((m, i) => inverseGaussianCdf(forecasts[from - 1 + i] + m, forecasts[from - 1 + i], shapeFor(forecasts[from - 1 + i])))
    .sort((a, b) => a - b);
  const ksStat = Math.max(...chances.map((c, i) => Math.max((i + 1) / chances.length - c, c - i / chances.length)));

  return {
    nextBeatMs,
    igLambdaMs: shape,
    ci90LowMs: Math.max(0, nextBeatMs - NINETY * spreadMs),
    ci90HighMs: nextBeatMs + NINETY * spreadMs,
    hazardRateHz: hazardPerSec(nextBeatMs, nextBeatMs, shape),
    ksStat,
    ksLimit: 1.36 / Math.sqrt(chances.length),
    scored: misses.length,
    insideWindow: misses.filter(m => Math.abs(m) <= NINETY * spreadMs).length
  };
}
