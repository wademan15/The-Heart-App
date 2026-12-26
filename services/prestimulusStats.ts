/**
 * Pre-Stimulus Lab statistics helpers.
 * Beat-accurate HR windowing, Welch t-test with Welch–Satterthwaite df,
 * Cohen's d with an approximate 95% CI, and a label-permutation p-value.
 */

export interface BeatSample {
  /** Arrival time of the beat (performance.now() ms) */
  t: number;
  /** RR interval ending at this beat (ms) */
  rr: number;
  /** False if rejected as ectopic / artifact */
  valid: boolean;
}

/** Rejects physiologically impossible RRs and >20% jumps from the previous accepted beat. */
export function classifyBeat(rr: number, prevValidRr: number | null): boolean {
  if (!(rr >= 300 && rr <= 2000)) return false;
  if (prevValidRr !== null && Math.abs(rr - prevValidRr) / prevValidRr > 0.2) return false;
  return true;
}

/**
 * Step-function instantaneous HR at time `tau`.
 * The beat interval covering tau is (beat.t - beat.rr, beat.t].
 * Returns null if no covering beat has arrived yet or the covering beat was rejected.
 */
export function hrAt(beats: BeatSample[], tau: number): number | null {
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (b.t >= tau) {
      if (b.t - b.rr > tau + 1) {
        // Gap in data before this beat (dropped packet) – no coverage
        return null;
      }
      return b.valid ? 60000 / b.rr : null;
    }
  }
  return null;
}

/** Time-weighted mean HR over [t0, t1) sampled every 250 ms; returns mean and coverage fraction. */
export function windowHr(beats: BeatSample[], t0: number, t1: number): { mean: number; coverage: number } {
  const step = 250;
  let sum = 0;
  let n = 0;
  let total = 0;
  for (let tau = t0; tau < t1; tau += step) {
    total++;
    const hr = hrAt(beats, tau);
    if (hr !== null) {
      sum += hr;
      n++;
    }
  }
  return { mean: n > 0 ? sum / n : 0, coverage: total > 0 ? n / total : 0 };
}

/**
 * Closed-window mean HR over [t0, t1): only beats that had arrived by `t1` count, so an
 * interval that ends after the window closes cannot contribute, not even its length.
 */
export function windowHrClosed(beats: BeatSample[], t0: number, t1: number): { mean: number; coverage: number } {
  return windowHr(beatsArrivedBy(beats, t1), t0, t1);
}

/** The beats whose arrival stamp is at or before `t`. */
export function beatsArrivedBy(beats: BeatSample[], t: number): BeatSample[] {
  return beats.filter(b => b.t <= t);
}

export const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
export const sampleVar = (arr: number[], m = mean(arr)) =>
  arr.length > 1 ? arr.reduce((acc, v) => acc + (v - m) * (v - m), 0) / (arr.length - 1) : 0;

// --- Student t distribution via regularized incomplete beta (Numerical Recipes) ---
function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function incompleteBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Two-tailed p-value for Student t with `df` degrees of freedom. */
export function tTwoTailedP(t: number, df: number): number {
  if (!Number.isFinite(t) || df <= 0) return 1;
  const x = df / (df + t * t);
  return Math.max(0, Math.min(1, incompleteBeta(df / 2, 0.5, x)));
}

export interface GroupComparison {
  nA: number;
  nB: number;
  meanA: number;
  meanB: number;
  /** meanA − meanB */
  diff: number;
  t: number;
  df: number;
  pWelch: number;
  cohenD: number;
  dCiLow: number;
  dCiHigh: number;
  /** Permutation p-value (null when not computed) */
  pPerm: number | null;
}

/** Deterministic seeded PRNG (Mulberry32) so permutation p-values never jitter across re-renders. */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashPermutationSeed(a: number[], b: number[]): number {
  let h = (2166136261 ^ a.length ^ (b.length << 16)) >>> 0;
  const mix = (v: number) => {
    const q = Math.round((Number.isFinite(v) ? v : 0) * 1000) | 0;
    h = Math.imul(h ^ (q & 0xffff), 16777619) >>> 0;
    h = Math.imul(h ^ ((q >>> 16) & 0xffff), 16777619) >>> 0;
  };
  for (let i = 0; i < a.length; i++) mix(a[i]);
  h = Math.imul(h ^ 0x9e3779b9, 16777619) >>> 0;
  for (let i = 0; i < b.length; i++) mix(b[i]);
  return h || 0x51f15e;
}

/** Welch two-sample t, Cohen's d (pooled SD) with approx 95% CI, optional permutation test. */
export function compareGroups(a: number[], b: number[], permutations = 0): GroupComparison | null {
  const nA = a.length;
  const nB = b.length;
  if (nA < 2 || nB < 2) return null;
  const mA = mean(a);
  const mB = mean(b);
  const vA = sampleVar(a, mA);
  const vB = sampleVar(b, mB);
  const diff = mA - mB;
  const seA = vA / nA;
  const seB = vB / nB;
  const se = Math.sqrt(seA + seB);
  const t = se > 1e-9 ? diff / se : 0;
  const dfDen = (seA * seA) / (nA - 1) + (seB * seB) / (nB - 1);
  const df = dfDen > 1e-12 ? ((seA + seB) * (seA + seB)) / dfDen : nA + nB - 2;
  const pooledSd = Math.sqrt(((nA - 1) * vA + (nB - 1) * vB) / (nA + nB - 2));
  const d = pooledSd > 1e-9 ? diff / pooledSd : 0;
  const seD = Math.sqrt((nA + nB) / (nA * nB) + (d * d) / (2 * (nA + nB)));

  let pPerm: number | null = null;
  if (permutations > 0) {
    const all = a.concat(b);
    const n = all.length;
    const obs = Math.abs(diff);
    const work = all.slice();
    const rng = mulberry32(hashPermutationSeed(a, b));
    let sumAll = 0;
    for (let i = 0; i < n; i++) sumAll += all[i];
    let extreme = 0;
    for (let p = 0; p < permutations; p++) {
      // Partial Fisher–Yates: draw nA items for group A
      let sumA = 0;
      for (let i = 0; i < nA; i++) {
        const j = i + Math.floor(rng() * (n - i));
        const tmp = work[i];
        work[i] = work[j];
        work[j] = tmp;
        sumA += work[i];
      }
      const permDiff = sumA / nA - (sumAll - sumA) / nB;
      if (Math.abs(permDiff) >= obs - 1e-12) extreme++;
    }
    pPerm = (extreme + 1) / (permutations + 1);
  }

  return {
    nA,
    nB,
    meanA: mA,
    meanB: mB,
    diff,
    t,
    df,
    pWelch: tTwoTailedP(t, df),
    cohenD: d,
    dCiLow: d - 1.96 * seD,
    dCiHigh: d + 1.96 * seD,
    pPerm
  };
}

/** True when the system random source is present. Without it no draw is made at all. */
export function hasSystemRandom(): boolean {
  return typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function';
}

/** One raw byte from the system random source. Throws when there is none: there is no fallback. */
export function cryptoDrawByte(): number {
  if (!hasSystemRandom()) throw new Error('No system random source');
  return crypto.getRandomValues(new Uint8Array(1))[0];
}

/** The coin a raw draw byte stands for (its lowest bit). */
export const coinFromByte = (byte: number): boolean => (byte & 1) === 1;

/** Fair coin from the system random source, independent on every call. */
export function cryptoCoin(): boolean {
  return coinFromByte(cryptoDrawByte());
}

/** Uniform random in [lo, hi) from the system random source. */
export function cryptoUniform(lo: number, hi: number): number {
  if (!hasSystemRandom()) throw new Error('No system random source');
  const u = crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000;
  return lo + u * (hi - lo);
}
