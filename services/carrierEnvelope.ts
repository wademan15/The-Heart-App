/**
 * Carrier Envelope Engine
 * -----------------------
 * Treats the beat-to-beat R-wave amplitude as an amplitude-modulated (AM)
 * carrier: the heartbeat is the carrier, chest-wall respiration is the
 * modulator. Demodulates it into ECG-derived respiration (EDR) and compares
 * the EDR rhythm against respiratory sinus arrhythmia (RSA) in the RR series.
 *
 * Pure functions, no allocation-heavy state, safe to call once per beat.
 */

export interface EnvelopeBeat {
  t: number; // beat time (ms)
  amp: number; // baseline-corrected R amplitude (mV)
  rr: number; // RR interval ending at this beat (ms)
}

export interface CarrierEnvelopeAnalysis {
  jitterPercent: number; // beat-to-beat residual jitter (% of mean)
  cvPercent: number; // raw coefficient of variation (% of mean)
  edrBpm: number; // ECG-derived respiration rate (breaths/min), 0 if unresolved
  edrPower: number; // 0..1 share of envelope variance at the EDR peak
  modulationIndex: number; // AM depth m = (max - min) / (max + min), robust percentiles
  rsaCoupling: number; // 0..1 coherence between EDR and RSA at the breath frequency
  rsaPhaseLagDeg: number; // phase of RR relative to envelope at the breath frequency
}

const EMPTY: CarrierEnvelopeAnalysis = {
  jitterPercent: 0,
  cvPercent: 0,
  edrBpm: 0,
  edrPower: 0,
  modulationIndex: 0,
  rsaCoupling: 0,
  rsaPhaseLagDeg: 0
};

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

const percentile = (a: number[], p: number) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const idx = Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))));
  return s[idx];
};

export const median = (a: number[]) => percentile(a, 0.5);

/** Least-squares detrend (removes slow strap/posture drift before spectral work). */
const detrend = (t: number[], v: number[]) => {
  const n = v.length;
  const mt = mean(t);
  const mv = mean(v);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (t[i] - mt) * (v[i] - mv);
    den += (t[i] - mt) * (t[i] - mt);
  }
  const slope = den > 0 ? num / den : 0;
  return v.map((x, i) => x - mv - slope * (t[i] - mt));
};

/** Tau-shifted Lomb-Scargle single-frequency projection (phase-invariant on uneven beat grids). */
const lombScargleAt = (tMs: number[], v: number[], fHz: number) => {
  const n = v.length;
  const w = 2 * Math.PI * fHz;
  let s2 = 0;
  let c2 = 0;
  for (let i = 0; i < n; i++) {
    const ang2 = 2 * w * (tMs[i] / 1000);
    s2 += Math.sin(ang2);
    c2 += Math.cos(ang2);
  }
  const tau = Math.atan2(s2, c2) / (2 * w);
  let yc = 0;
  let ys = 0;
  let cc = 0;
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const ph = w * (tMs[i] / 1000 - tau);
    const cosP = Math.cos(ph);
    const sinP = Math.sin(ph);
    yc += v[i] * cosP;
    ys += v[i] * sinP;
    cc += cosP * cosP;
    ss += sinP * sinP;
  }
  // Explained sum of squares SSR = yc^2 / cc + ys^2 / ss (exact because tau orthogonalizes cos & sin)
  const ssr = (cc > 1e-12 ? (yc * yc) / cc : 0) + (ss > 1e-12 ? (ys * ys) / ss : 0);
  return { ssr, tau, yc, ys, cc, ss };
};

/** Exact Hann-window autocorrelation for fractional overlap r in [0, 1]. */
const hannOverlapCorr = (r: number): number => {
  if (r <= 0) return 0;
  if (r >= 1) return 1;
  const u = 1 - r;
  return (1 / 3) * (r * (2 + Math.cos(2 * Math.PI * u)) + (3 / (2 * Math.PI)) * Math.sin(2 * Math.PI * u));
};

/** Common-tau Hann-windowed complex Fourier pair for uneven-grid cross-spectral coherence. */
const pairedSegmentSpectral = (tMs: number[], x: number[], y: number[], fHz: number) => {
  const n = x.length;
  const mx = mean(x);
  const my = mean(y);
  const w = 2 * Math.PI * fHz;
  let s2 = 0;
  let c2 = 0;
  for (let i = 0; i < n; i++) {
    const ang2 = 2 * w * (tMs[i] / 1000);
    s2 += Math.sin(ang2);
    c2 += Math.cos(ang2);
  }
  const tau = Math.atan2(s2, c2) / (2 * w);
  let xRe = 0;
  let xIm = 0;
  let yRe = 0;
  let yIm = 0;
  let cc = 0;
  let ss = 0;
  const denom = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
    const ph = w * (tMs[i] / 1000 - tau);
    const cp = Math.cos(ph);
    const sp = Math.sin(ph);
    const wx = (x[i] - mx) * win;
    const wy = (y[i] - my) * win;
    xRe += wx * cp;
    xIm -= wx * sp;
    yRe += wy * cp;
    yIm -= wy * sp;
    cc += cp * cp * win * win;
    ss += sp * sp * win * win;
  }
  const normC = Math.sqrt(Math.max(1e-12, cc));
  const normS = Math.sqrt(Math.max(1e-12, ss));
  return {
    xRe: xRe / normC,
    xIm: xIm / normS,
    yRe: yRe / normC,
    yIm: yIm / normS
  };
};

/**
 * Analyse the most recent beats. Needs ~16 clean beats for jitter and
 * >= 24 clean beats spanning at least 15 s for EDR / bias-corrected RSA coupling.
 */
export function analyzeCarrierEnvelope(beats: EnvelopeBeat[]): CarrierEnvelopeAnalysis {
  if (beats.length < 6) return EMPTY;

  const amps = beats.map(b => b.amp);
  const mu = mean(amps);
  if (!(mu > 0)) return EMPTY;

  // Raw CV (includes healthy respiratory modulation)
  const recent = amps.slice(-20);
  const muR = mean(recent);
  const sd = Math.sqrt(mean(recent.map(a => (a - muR) * (a - muR))));
  const cvPercent = (sd / muR) * 100;

  // Residual jitter: deviation of each beat from a 3-beat centred moving
  // average. Smooth breathing modulation passes through the average, so
  // what is left is contact noise, motion, and conduction irregularity.
  const resid: number[] = [];
  for (let i = 1; i < recent.length - 1; i++) {
    const ma = (recent[i - 1] + recent[i] + recent[i + 1]) / 3;
    resid.push(Math.abs(recent[i] - ma));
  }
  const jitterPercent = resid.length ? (mean(resid) / muR) * 100 * 1.5 : cvPercent;

  // AM modulation index from robust extremes
  const hi = percentile(recent, 0.9);
  const lo = percentile(recent, 0.1);
  const modulationIndex = hi + lo > 0 ? (hi - lo) / (hi + lo) : 0;

  const spanSec = (beats[beats.length - 1].t - beats[0].t) / 1000;
  if (beats.length < 24 || spanSec < 15) {
    return { ...EMPTY, jitterPercent, cvPercent, modulationIndex };
  }

  const t = beats.map(b => b.t);
  const env = detrend(t, amps);
  const rr = detrend(t, beats.map(b => b.rr));
  const n = env.length;
  const envSst = env.reduce((s, x) => s + x * x, 0);
  if (!(envSst > 1e-12)) {
    return { ...EMPTY, jitterPercent, cvPercent, modulationIndex };
  }

  // Standard tau-shifted Lomb-Scargle scan over 4.8–30 breaths/min (0.08–0.5 Hz)
  // Explained variance fraction R^2(f) = SSR(f) / SST = SSR(f) / (n * var), strictly in [0, 1].
  let bestF = 0;
  let bestSsr = 0;
  for (let f = 0.08; f <= 0.5001; f += 0.005) {
    const ls = lombScargleAt(t, env, f);
    if (ls.ssr > bestSsr) {
      bestSsr = ls.ssr;
      bestF = f;
    }
  }
  const edrPower = Math.min(1, bestSsr / envSst);
  // Scargle normalized power z = 0.5 * (n - 1) * R^2; gate rejects white-noise false peaks
  const scargleZ = 0.5 * (n - 1) * edrPower;
  const edrBpm = edrPower > 0.22 && scargleZ >= 3.5 ? bestF * 60 : 0;

  // RSA coupling: Hann-windowed Welch magnitude-squared coherence at bestF over >= 5 segments
  // with analytical overlap-adjusted degrees-of-freedom bias correction (prevents white-noise 0.4–0.8 inflation).
  let sxy_re = 0;
  let sxy_im = 0;
  let sxx = 0;
  let syy = 0;
  const kSegs = Math.min(9, Math.max(5, Math.floor(n / 5)));
  const seg = Math.max(8, Math.min(n - (kSegs - 1), Math.floor((2 * n) / (kSegs + 1))));
  const step = kSegs > 1 ? (n - seg) / (kSegs - 1) : 0;
  for (let k = 0; k < kSegs; k++) {
    const start = Math.round(k * step);
    const ts = t.slice(start, start + seg);
    const sp = pairedSegmentSpectral(ts, env.slice(start, start + seg), rr.slice(start, start + seg), bestF);
    sxy_re += sp.xRe * sp.yRe + sp.xIm * sp.yIm;
    sxy_im += sp.xIm * sp.yRe - sp.xRe * sp.yIm;
    sxx += sp.xRe * sp.xRe + sp.xIm * sp.xIm;
    syy += sp.yRe * sp.yRe + sp.yIm * sp.yIm;
  }
  const rawCoh = sxx > 0 && syy > 0 ? Math.min(1, (sxy_re * sxy_re + sxy_im * sxy_im) / (sxx * syy)) : 0;

  // Compute effective independent Welch segments kEff accounting for Hann overlap correlation
  let varInfl = 1;
  for (let m = 1; m < kSegs; m++) {
    const ov = Math.max(0, 1 - (m * step) / seg);
    if (ov <= 0) break;
    const rho = hannOverlapCorr(ov);
    varInfl += 2 * (1 - m / kSegs) * rho * rho;
  }
  const kEff = Math.max(1.5, kSegs / varInfl);
  // Benignus / Welch null-floor bias correction: null expectation is 1 / kEff
  const nullBias = 1 / kEff;
  const rsaCoupling = rawCoh > nullBias ? Math.min(1, (rawCoh - nullBias) / (1 - nullBias)) : 0;
  const rsaPhaseLagDeg = (Math.atan2(-sxy_im, sxy_re) * 180) / Math.PI;

  // When breathing is resolved, score jitter against the exact tau-shifted breath sinusoid
  // instead of the moving average, so deep slow breathing is never called noise.
  let jitterFinal = jitterPercent;
  if (edrBpm > 0) {
    const k = Math.min(n, 24);
    const tk = t.slice(-k);
    const ek = env.slice(-k);
    const fit = lombScargleAt(tk, ek, bestF);
    const w = 2 * Math.PI * bestF;
    const a = fit.cc > 1e-12 ? fit.yc / fit.cc : 0;
    const b = fit.ss > 1e-12 ? fit.ys / fit.ss : 0;
    let r = 0;
    for (let i = 0; i < k; i++) {
      const ph = w * (tk[i] / 1000 - fit.tau);
      r += Math.abs(ek[i] - (a * Math.cos(ph) + b * Math.sin(ph)));
    }
    jitterFinal = Math.min(jitterPercent, ((r / k) / muR) * 100 * 1.25);
  }

  return {
    jitterPercent: jitterFinal,
    cvPercent,
    edrBpm,
    edrPower,
    modulationIndex,
    rsaCoupling: edrBpm > 0 ? rsaCoupling : 0,
    rsaPhaseLagDeg: edrBpm > 0 ? rsaPhaseLagDeg : 0
  };
}

/** Carrier state from residual jitter. */
export function classifyCarrier(jitterPercent: number): 'LOCKED' | 'JITTER' | 'FRACTURED' {
  if (jitterPercent < 6) return 'LOCKED';
  if (jitterPercent < 15) return 'JITTER';
  return 'FRACTURED';
}

/** Integrity 0–100: 100 at zero jitter, ~50 at 15% jitter, floor near 0 by 30%. */
export function integrityFromJitter(jitterPercent: number): number {
  return Math.max(0, Math.min(100, 100 - jitterPercent * 3.33));
}
