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

/** Single-frequency Fourier coefficient on unevenly sampled data (Lomb-style). */
const coeff = (t: number[], v: number[], fHz: number) => {
  let re = 0;
  let im = 0;
  const w = 2 * Math.PI * fHz;
  for (let i = 0; i < v.length; i++) {
    const ph = w * (t[i] / 1000);
    re += v[i] * Math.cos(ph);
    im -= v[i] * Math.sin(ph);
  }
  return { re, im };
};

/**
 * Analyse the most recent beats. Needs ~16 clean beats for jitter and
 * ~20 beats spanning at least 15 s for EDR / RSA coupling.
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
  if (beats.length < 20 || spanSec < 15) {
    return { ...EMPTY, jitterPercent, cvPercent, modulationIndex };
  }

  const t = beats.map(b => b.t);
  const env = detrend(t, amps);
  const rr = detrend(t, beats.map(b => b.rr));
  const envVar = env.reduce((s, x) => s + x * x, 0) || 1;

  // Scan 4.8–30 breaths/min (0.08–0.5 Hz)
  let bestF = 0;
  let bestP = 0;
  for (let f = 0.08; f <= 0.5001; f += 0.005) {
    const c = coeff(t, env, f);
    const p = c.re * c.re + c.im * c.im;
    if (p > bestP) {
      bestP = p;
      bestF = f;
    }
  }
  // Fraction of envelope variance explained at the peak (2|X|²/N / Σx²)
  const edrPower = Math.min(1, (2 * bestP) / env.length / envVar);
  const edrBpm = edrPower > 0.12 ? bestF * 60 : 0;

  // RSA coupling: magnitude-squared coherence at bestF over 3 half-overlapping segments
  let sxy_re = 0;
  let sxy_im = 0;
  let sxx = 0;
  let syy = 0;
  const n = env.length;
  const seg = Math.max(8, Math.floor(n / 2));
  const starts = [0, Math.floor((n - seg) / 2), n - seg];
  for (const s of starts) {
    const ts = t.slice(s, s + seg);
    const x = coeff(ts, env.slice(s, s + seg), bestF);
    const y = coeff(ts, rr.slice(s, s + seg), bestF);
    sxy_re += x.re * y.re + x.im * y.im;
    sxy_im += x.im * y.re - x.re * y.im;
    sxx += x.re * x.re + x.im * x.im;
    syy += y.re * y.re + y.im * y.im;
  }
  const rsaCoupling = sxx > 0 && syy > 0 ? Math.min(1, (sxy_re * sxy_re + sxy_im * sxy_im) / (sxx * syy)) : 0;
  const rsaPhaseLagDeg = (Math.atan2(-sxy_im, sxy_re) * 180) / Math.PI;

  // When breathing is resolved, score jitter against the fitted breath sinusoid
  // instead of the moving average, so deep slow breathing is never called noise.
  let jitterFinal = jitterPercent;
  if (edrBpm > 0) {
    const k = Math.min(n, 24);
    const tk = t.slice(-k);
    const ek = env.slice(-k);
    const c = coeff(tk, ek, bestF);
    const w = 2 * Math.PI * bestF;
    const a = (2 * c.re) / k;
    const b = (-2 * c.im) / k;
    let r = 0;
    for (let i = 0; i < k; i++) {
      const ph = w * (tk[i] / 1000);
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
