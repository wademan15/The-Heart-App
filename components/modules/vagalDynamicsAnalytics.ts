/**
 * Module-local analytics for the Vagal Brake & PRSA module.
 * All inputs are beat-to-beat RR intervals in milliseconds (NOT a resampled series).
 */

export const cleanBeats = (rr: number[], maxBeats = 300): number[] => {
  const out: number[] = [];
  for (const r of rr) {
    if (!Number.isFinite(r) || r < 300 || r > 2000) continue;
    out.push(r);
  }
  return out.slice(-maxBeats);
};

// ---------------------------------------------------------------------------
// PRSA (Bauer et al. 2006) with both DC and AC curves + anchor counts
// ---------------------------------------------------------------------------
export interface PrsaResult {
  dc: number;
  ac: number; // keeps its natural sign (normally negative)
  dcCurve: number[]; // centered on its own mean (ms)
  acCurve: number[]; // centered on its own mean (ms)
  dcAnchors: number;
  acAnchors: number;
}

export const PRSA_HALF_WINDOW = 10;
export const PRSA_MIN_ANCHORS = 100;

export const computePrsa = (rr: number[]): PrsaResult | null => {
  const L = PRSA_HALF_WINDOW;
  if (rr.length < 2 * L + 5) return null;
  const dcAcc = new Float64Array(2 * L + 1);
  const acAcc = new Float64Array(2 * L + 1);
  let dcN = 0;
  let acN = 0;
  for (let i = L; i < rr.length - L; i++) {
    const prev = rr[i - 1];
    if (Math.abs(rr[i] - prev) > prev * 0.2) continue; // >20% jump = artifact (Bauer)
    if (rr[i] > prev) {
      for (let k = -L; k <= L; k++) dcAcc[k + L] += rr[i + k];
      dcN++;
    } else if (rr[i] < prev) {
      for (let k = -L; k <= L; k++) acAcc[k + L] += rr[i + k];
      acN++;
    }
  }
  if (dcN === 0 && acN === 0) return null;
  const toCurve = (acc: Float64Array, n: number) => {
    if (n === 0) return [] as number[];
    const c = Array.from(acc, v => v / n);
    const m = c.reduce((s, v) => s + v, 0) / c.length;
    return c.map(v => v - m);
  };
  const dcCurve = toCurve(dcAcc, dcN);
  const acCurve = toCurve(acAcc, acN);
  const capacity = (c: number[]) =>
    c.length ? (c[L] + c[L + 1] - c[L - 1] - c[L - 2]) / 4 : 0;
  return {
    dc: capacity(dcCurve),
    ac: capacity(acCurve),
    dcCurve,
    acCurve,
    dcAnchors: dcN,
    acAnchors: acN
  };
};

// ---------------------------------------------------------------------------
// Per-breath RSA cycles (cycle = RR trough → RR trough, i.e. HR peak → HR peak)
// ---------------------------------------------------------------------------
export interface RsaCycle {
  startIdx: number;
  endIdx: number;
  amplitudeMs: number; // max RR − min RR within the breath
  meanRrMs: number;
  durationSec: number;
}

export interface RsaSummary {
  cycles: RsaCycle[];
  amplitudeMs: number; // median of recent cycles
  amplitudeBpm: number;
  breathRateBpm: number; // breaths per minute
  /** Porges-style RSA–RR coupling slope (ms of mean RR per ms of RSA). null while calibrating. */
  couplingSlope: number | null;
  couplingR2: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const RSA_MIN_CYCLES_FOR_SLOPE = 8;

export const computeRsa = (rr: number[]): RsaSummary => {
  const empty: RsaSummary = {
    cycles: [],
    amplitudeMs: 0,
    amplitudeBpm: 0,
    breathRateBpm: 0,
    couplingSlope: null,
    couplingR2: null
  };
  if (rr.length < 8) return empty;

  // 3-beat centered moving average to suppress single-beat jitter
  const s = rr.map((_, i) => {
    const a = rr[Math.max(0, i - 1)];
    const b = rr[i];
    const c = rr[Math.min(rr.length - 1, i + 1)];
    return (a + b + c) / 3;
  });

  // Local minima of RR (= HR peaks, end of inhale) with alternation + min swing
  const minima: number[] = [];
  let lastMaxSinceMin = -Infinity;
  for (let i = 1; i < s.length - 1; i++) {
    lastMaxSinceMin = Math.max(lastMaxSinceMin, s[i]);
    if (s[i] <= s[i - 1] && s[i] < s[i + 1]) {
      const prevMin = minima.length ? s[minima[minima.length - 1]] : Infinity;
      if (minima.length && lastMaxSinceMin - Math.max(prevMin, s[i]) < 8) {
        // Swing too small: keep the deeper trough instead of starting a new cycle
        if (s[i] < prevMin) minima[minima.length - 1] = i;
        continue;
      }
      minima.push(i);
      lastMaxSinceMin = -Infinity;
    }
  }

  const cycles: RsaCycle[] = [];
  for (let k = 1; k < minima.length; k++) {
    const a = minima[k - 1];
    const b = minima[k];
    let durMs = 0;
    let maxRr = -Infinity;
    let minRr = Infinity;
    let sum = 0;
    for (let i = a; i <= b; i++) {
      if (i > a) durMs += rr[i];
      maxRr = Math.max(maxRr, rr[i]);
      minRr = Math.min(minRr, rr[i]);
      sum += rr[i];
    }
    const durationSec = durMs / 1000;
    if (durationSec < 2.5 || durationSec > 15) continue; // 4–24 breaths/min
    cycles.push({
      startIdx: a,
      endIdx: b,
      amplitudeMs: maxRr - minRr,
      meanRrMs: sum / (b - a + 1),
      durationSec
    });
  }
  if (!cycles.length) return empty;

  const recent = cycles.slice(-6);
  const amplitudeMs = median(recent.map(c => c.amplitudeMs));
  const meanRr = median(recent.map(c => c.meanRrMs));
  const amplitudeBpm = meanRr > 0 ? 60000 / (meanRr - amplitudeMs / 2) - 60000 / (meanRr + amplitudeMs / 2) : 0;
  const breathRateBpm = 60 / Math.max(0.1, median(recent.map(c => c.durationSec)));

  let couplingSlope: number | null = null;
  let couplingR2: number | null = null;
  if (cycles.length >= RSA_MIN_CYCLES_FOR_SLOPE) {
    const xs = cycles.map(c => c.amplitudeMs);
    const ys = cycles.map(c => c.meanRrMs);
    const n = xs.length;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (let i = 0; i < n; i++) {
      sxx += (xs[i] - mx) ** 2;
      sxy += (xs[i] - mx) * (ys[i] - my);
      syy += (ys[i] - my) ** 2;
    }
    if (sxx > 1e-6 && syy > 1e-6) {
      couplingSlope = sxy / sxx;
      couplingR2 = (sxy * sxy) / (sxx * syy);
    }
  }

  return { cycles, amplitudeMs, amplitudeBpm, breathRateBpm, couplingSlope, couplingR2 };
};

// ---------------------------------------------------------------------------
// Lightweight RSA-band coherence (peak-band power share, 64 s window, 4 Hz)
// ---------------------------------------------------------------------------
export interface CoherenceResult {
  coherencePct: number;
  peakHz: number;
}

export const computeCoherence = (rr: number[], windowSec = 64): CoherenceResult | null => {
  if (rr.length < 10) return null;
  const t: number[] = [];
  let acc = 0;
  for (const r of rr) {
    acc += r / 1000;
    t.push(acc);
  }
  if (acc < windowSec) return null;
  const fs = 4;
  const t0 = acc - windowSec;
  const N = windowSec * fs;
  const x = new Float64Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const ti = t0 + i / fs;
    while (j < t.length - 2 && t[j + 1] < ti) j++;
    const span = t[j + 1] - t[j] || 1;
    const f = Math.min(1, Math.max(0, (ti - t[j]) / span));
    x[i] = rr[j] + (rr[j + 1] - rr[j]) * f;
  }
  // Linear detrend + Hann window
  const mi = (N - 1) / 2;
  let mx = 0;
  for (let i = 0; i < N; i++) mx += x[i];
  mx /= N;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < N; i++) {
    sxy += (i - mi) * (x[i] - mx);
    sxx += (i - mi) ** 2;
  }
  const slope = sxy / sxx;
  for (let i = 0; i < N; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    x[i] = (x[i] - mx - slope * (i - mi)) * w;
  }
  const step = 0.005;
  const freqs: number[] = [];
  const power: number[] = [];
  for (let f = 0.005; f <= 0.4; f += step) {
    let re = 0;
    let im = 0;
    const w = (2 * Math.PI * f) / fs;
    for (let i = 0; i < N; i++) {
      re += x[i] * Math.cos(w * i);
      im -= x[i] * Math.sin(w * i);
    }
    freqs.push(f);
    power.push(re * re + im * im);
  }
  const total = power.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let peakI = -1;
  for (let i = 0; i < freqs.length; i++) {
    if (freqs[i] < 0.04 || freqs[i] > 0.26) continue;
    if (peakI < 0 || power[i] > power[peakI]) peakI = i;
  }
  if (peakI < 0) return null;
  const pf = freqs[peakI];
  let peakPow = 0;
  for (let i = 0; i < freqs.length; i++) if (Math.abs(freqs[i] - pf) <= 0.015) peakPow += power[i];
  return { coherencePct: Math.min(100, (peakPow / total) * 100), peakHz: pf };
};

export const computeRmssd = (rr: number[]): number => {
  if (rr.length < 3) return 0;
  let s = 0;
  for (let i = 1; i < rr.length; i++) s += (rr[i] - rr[i - 1]) ** 2;
  return Math.sqrt(s / (rr.length - 1));
};
