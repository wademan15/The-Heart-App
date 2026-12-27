/**
 * Resonance Frequency analysis (Lehrer–Vaschillo protocol).
 *
 * Pure functions that score one paced-breathing step from beat-to-beat RR
 * intervals. All timestamps are in milliseconds on the performance.now() clock,
 * with t = 0 meaning the start of the step's breath cycle (inhale onset).
 */

import { earlyBeats, inSmoothSwing } from './beatSwing.ts';

export interface Beat {
  /** Beat time (ms, performance.now() clock). */
  t: number;
  /** RR interval ending at this beat (ms). */
  rr: number;
}

export interface StepAnalysis {
  /** Mean per-breath peak-to-trough heart-rate swing (BPM). */
  rsaAmplitude: number;
  /** Standard error of that mean, from how much the breaths differ (BPM). */
  swingError: number;
  /** Low-frequency (0.04–0.15 Hz) RR power, Lomb–Scargle (ms²). */
  lfPower: number;
  /** Phase of HR relative to lung volume at the breathing frequency (degrees, −180..180). */
  phaseDeg: number;
  /** Sinusoidal waveform smoothness (R² goodness-of-fit 0..1 at the paced breath frequency). */
  smoothness: number;
  /** RMSSD over accepted beats (ms). */
  rmssd: number;
  /** Mean heart rate (BPM). */
  meanHr: number;
  /** Signal quality 0–1 (artifact-free fraction × time coverage). */
  quality: number;
  /** Number of complete breath cycles analyzed. */
  cycles: number;
  /** Number of accepted beats. */
  beats: number;
}

export const QUALITY_THRESHOLD = 0.6;

function medianOf(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

/**
 * Local 5-beat rolling-median ectopic filter.
 * Prevents lockout on an initial artifact beat and adapts tolerance
 * [120 ms, 260 ms] (~28% of local median) to preserve genuine deep resonance RSA.
 */
export function rejectArtifacts(beats: Beat[]): { clean: Beat[]; rejected: number } {
  const physValid: Beat[] = [];
  let rejected = 0;
  for (const b of beats) {
    if (!Number.isFinite(b.rr) || b.rr < 300 || b.rr > 2000) {
      rejected++;
      continue;
    }
    physValid.push(b);
  }

  const clean: Beat[] = [];
  const n = physValid.length;
  const rrs = physValid.map(b => b.rr);
  const early = earlyBeats(rrs);
  for (let i = 0; i < n; i++) {
    const winStart = Math.max(0, Math.min(Math.max(0, n - 5), i - 2));
    const winEnd = Math.min(n, winStart + 5);
    const locRrs: number[] = [];
    for (let j = winStart; j < winEnd; j++) {
      locRrs.push(physValid[j].rr);
    }
    const locMed = medianOf(locRrs);
    const tol = Math.min(260, Math.max(120, 0.28 * locMed));
    if (early[i] || (Math.abs(rrs[i] - locMed) > tol && !inSmoothSwing(rrs, i, locMed))) {
      rejected++;
      continue;
    }
    clean.push(physValid[i]);
  }
  return { clean, rejected };
}

function rmssdOf(beats: Beat[]): number {
  if (beats.length < 3) return 0;
  let s = 0;
  let pairs = 0;
  for (let i = 1; i < beats.length; i++) {
    const gap = beats[i].t - beats[i - 1].t;
    // Skip non-adjacent beat pairs separated by dropped/rejected beats
    if (gap <= 0 || gap > beats[i].rr * 1.4) continue;
    const d = beats[i].rr - beats[i - 1].rr;
    s += d * d;
    pairs++;
  }
  return pairs >= 2 ? Math.sqrt(s / pairs) : 0;
}

/**
 * Parseval-normalized Lomb–Scargle periodogram of RR(t), integrated over [fLo, fHi] Hz.
 * Returns true band variance in ms² (so a sinusoid of amplitude A yields A²/2 ms²).
 */
export function lombBandPower(beats: Beat[], fLo = 0.04, fHi = 0.15, df = 0.0025): number {
  const n = beats.length;
  if (n < 8) return 0;
  const ts = beats.map((b) => b.t / 1000);
  const T = Math.max(1, ts[n - 1] - ts[0]);
  const mean = beats.reduce((a, b) => a + b.rr, 0) / n;
  const ys = beats.map((b) => b.rr - mean);
  // Ensure main-lobe peak (width ~1/T) is always adequately sampled on long windows
  const stepDf = Math.min(df, Math.max(0.0005, 1 / (4 * T)));
  let power = 0;
  for (let f = fLo; f <= fHi + 1e-9; f += stepDf) {
    const w = 2 * Math.PI * f;
    let s2 = 0;
    let c2 = 0;
    for (let i = 0; i < n; i++) {
      s2 += Math.sin(2 * w * ts[i]);
      c2 += Math.cos(2 * w * ts[i]);
    }
    const tau = Math.atan2(s2, c2) / (2 * w);
    let yc = 0;
    let ys2 = 0;
    let cc = 0;
    let ss = 0;
    for (let i = 0; i < n; i++) {
      const arg = w * (ts[i] - tau);
      const c = Math.cos(arg);
      const s = Math.sin(arg);
      yc += ys[i] * c;
      ys2 += ys[i] * s;
      cc += c * c;
      ss += s * s;
    }
    // Parseval one-sided PSD scaling: p_bin * (T / 2), integrated with 2 * df => true band variance in ms²
    const p = (((cc > 0 ? (yc * yc) / cc : 0) + (ss > 0 ? (ys2 * ys2) / ss : 0)) / n) * (T / 2);
    power += p * stepDf * 2;
  }
  return power;
}

/**
 * Least-squares sinusoid fit of HR at the breathing frequency.
 * Returns both individual HR–breath phase (degrees) and sinusoidal smoothness R² (0..1)
 * so scoring never enforces a rigid 0° breath–HR phase lock (baroreflex lock occurs at 180° HR–BP).
 */
function breathPhaseAndSmoothness(
  beats: Beat[],
  periodMs: number,
  breathSamples?: readonly { t: number; v: number }[]
): { phaseDeg: number; smoothness: number } {
  if (beats.length < 6) return { phaseDeg: 0, smoothness: 0 };
  const w = (2 * Math.PI) / periodMs;
  const M = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0]
  ];
  const v = [0, 0, 0];
  const hrs: number[] = [];
  for (const b of beats) {
    const tc = b.t - b.rr / 2;
    const x = [Math.cos(w * tc), Math.sin(w * tc), 1];
    const hr = 60000 / b.rr;
    hrs.push(hr);
    for (let i = 0; i < 3; i++) {
      v[i] += x[i] * hr;
      for (let j = 0; j < 3; j++) M[i][j] += x[i] * x[j];
    }
  }
  const sol = solve3(M, v);
  if (!sol) return { phaseDeg: 0, smoothness: 0 };
  const [a, bCoef, c0] = sol;
  const phiHr = Math.atan2(bCoef, a);

  let phiVol = Math.PI; // -cos(w*t) default when pacer breath curve omitted
  if (breathSamples && breathSamples.length >= 8) {
    const Mv = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0]
    ];
    const vv = [0, 0, 0];
    for (const s of breathSamples) {
      const x = [Math.cos(w * s.t), Math.sin(w * s.t), 1];
      for (let i = 0; i < 3; i++) {
        vv[i] += x[i] * s.v;
        for (let j = 0; j < 3; j++) Mv[i][j] += x[i] * x[j];
      }
    }
    const solVol = solve3(Mv, vv);
    if (solVol && Math.hypot(solVol[0], solVol[1]) > 1e-4) {
      phiVol = Math.atan2(solVol[1], solVol[0]);
    }
  }

  let lag = ((phiVol - phiHr) * 180) / Math.PI;
  while (lag > 180) lag -= 360;
  while (lag < -180) lag += 360;

  const meanHr = hrs.reduce((s, h) => s + h, 0) / hrs.length;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < beats.length; i++) {
    const tc = beats[i].t - beats[i].rr / 2;
    const pred = a * Math.cos(w * tc) + bCoef * Math.sin(w * tc) + c0;
    ssTot += (hrs[i] - meanHr) * (hrs[i] - meanHr);
    ssRes += (hrs[i] - pred) * (hrs[i] - pred);
  }
  const smoothness = ssTot > 1e-6 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 0;
  return { phaseDeg: lag, smoothness };
}

function solve3(M: number[][], v: number[]): number[] | null {
  const A = M.map((row, i) => [...row, v[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-9) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 4; k++) A[r][k] -= f * A[c][k];
    }
  }
  return [A[0][3] / A[0][0], A[1][3] / A[1][1], A[2][3] / A[2][2]];
}

/**
 * Analyze one step. `beats` must already exclude the settle window and use
 * t relative to the step's breath-cycle origin. `windowMs` is the analyzed span.
 */
export function analyzeStep(
  beats: Beat[],
  breathBpm: number,
  windowMs: number,
  breathSamples?: readonly { t: number; v: number }[]
): StepAnalysis {
  const { clean, rejected } = rejectArtifacts(beats);
  const total = clean.length + rejected;
  const artifactFree = total > 0 ? clean.length / total : 0;
  const covered = clean.reduce((a, b) => a + b.rr, 0);
  const coverage = windowMs > 0 ? Math.min(1, covered / windowMs) : 0;
  const quality = artifactFree * coverage;

  const periodMs = 60000 / breathBpm;
  const swings: number[] = [];
  if (clean.length > 0) {
    // Anchor cycle windows to actual interval span so discrete beat edges and settle boundaries
    // never truncate whole breath cycles (e.g. Quick 60 s at 4.0 BPM).
    const spanStart = Math.max(0, clean[0].t - clean[0].rr);
    const spanEnd = clean[clean.length - 1].t;
    const numCycles = Math.floor((spanEnd - spanStart + 120) / periodMs);
    for (let c = 0; c < numCycles; c++) {
      const t0 = spanStart + c * periodMs;
      const t1 = t0 + periodMs;
      let lo = Infinity;
      let hi = -Infinity;
      let count = 0;
      for (const b of clean) {
        const tc = b.t - b.rr * 0.5;
        if (tc < t0 || tc >= t1) continue;
        const hr = 60000 / b.rr;
        if (hr < lo) lo = hr;
        if (hr > hi) hi = hr;
        count++;
      }
      if (count >= 3 && hi - lo < 45) swings.push(hi - lo);
    }
  }
  const rsaAmplitude = swings.length ? swings.reduce((a, b) => a + b, 0) / swings.length : 0;
  const swingVariance = swings.reduce((a, v) => a + (v - rsaAmplitude) ** 2, 0) / Math.max(1, swings.length - 1);
  const meanHr = clean.length ? clean.reduce((a, b) => a + 60000 / b.rr, 0) / clean.length : 0;
  const { phaseDeg, smoothness } = breathPhaseAndSmoothness(clean, periodMs, breathSamples);

  return {
    rsaAmplitude,
    swingError: Math.sqrt(swingVariance / Math.max(1, swings.length)),
    lfPower: lombBandPower(clean),
    phaseDeg,
    smoothness,
    rmssd: rmssdOf(clean),
    meanHr,
    quality,
    cycles: swings.length,
    beats: clean.length
  };
}

export interface ScoredStep {
  frequency: number;
  score: number;
}

/**
 * Composite resonance score per step (0–1):
 * 50 % LF spectral gain + 30 % RSA amplitude + 20 % sinusoidal smoothness (R²).
 * Explicitly avoids forcing a rigid 0° breath–HR phase lock (since true baroreflex resonance
 * locks HR–BP at 180° while individual HR–breath phase varies across physiology).
 */
export function compositeScores<T extends { frequency: number; analysis: StepAnalysis; valid: boolean }>(
  steps: T[]
): Map<number, number> {
  const valid = steps.filter((s) => s.valid);
  const maxAmp = Math.max(1e-6, ...valid.map((s) => s.analysis.rsaAmplitude));
  const maxLf = Math.max(1e-6, ...valid.map((s) => s.analysis.lfPower));
  const out = new Map<number, number>();
  for (const s of steps) {
    if (!s.valid) {
      out.set(s.frequency, 0);
      continue;
    }
    const a = s.analysis;
    const score =
      0.5 * (a.lfPower / maxLf) + 0.3 * (a.rsaAmplitude / maxAmp) + 0.2 * a.smoothness;
    out.set(s.frequency, score);
  }
  return out;
}

/** The highest step, and the parabolic peak between its two neighbours (breaths per minute). */
function highestRate(scored: ScoredStep[]): { best: number; refined: number } | null {
  const sorted = scored.filter((s) => s.score > 0).sort((a, b) => a.frequency - b.frequency);
  if (!sorted.length) return null;
  let bi = 0;
  sorted.forEach((s, i) => {
    if (s.score > sorted[bi].score) bi = i;
  });
  const best = sorted[bi];
  let refined = best.frequency;
  if (bi > 0 && bi < sorted.length - 1) {
    const l = sorted[bi - 1];
    const r = sorted[bi + 1];
    // Exact 3-point Lagrange quadratic vertex over arbitrary non-uniform spacing (x1, y1), (x2, y2), (x3, y3)
    const u1 = l.frequency - best.frequency;
    const u3 = r.frequency - best.frequency;
    const d1 = l.score - best.score;
    const d3 = r.score - best.score;
    const denomSpan = u1 * u3 * (u3 - u1);
    if (Math.abs(denomSpan) > 1e-12) {
      const quadA = (u1 * d3 - u3 * d1) / denomSpan;
      if (quadA < -1e-9) {
        const quadB = (u3 * u3 * d1 - u1 * u1 * d3) / denomSpan;
        const vertexOffset = -quadB / (2 * quadA);
        const clampedOffset = Math.max(u1 * 0.5, Math.min(u3 * 0.5, vertexOffset));
        refined = best.frequency + clampedOffset;
      }
    }
  }
  return { best: best.frequency, refined };
}

const REDRAWS = 400;
/** A redraw agrees with the answer when its own lies this close (breaths per minute). */
const SAME_RATE = 0.3;

export interface ResonanceOutcome {
  /** The step with the highest score (breaths per minute). */
  best: number;
  /** The peak between the steps. */
  refined: number;
  /** Share of the redraws that name the same rate (0-1). */
  confidence: number;
  /** Nine redraws in ten fall between these two rates. */
  low: number;
  high: number;
}

/**
 * Names the resonance rate and says how firmly it stands.
 *
 * Confidence is the share of redraws that agree. Breaths differ, so each step's score is known
 * only to within the scatter of its breaths. The steps are first drawn together by the part of their
 * differences that this scatter explains, then every redraw moves each step at random within it and
 * looks for the peak anew. A clear peak comes back nearly every time; on a flat curve the winner is
 * luck, and the redraws scatter over all the steps.
 */
export function pickResonance<T extends { frequency: number; analysis: StepAnalysis; valid: boolean }>(
  steps: readonly T[]
): ResonanceOutcome | null {
  const valid = steps.filter((s) => s.valid);
  const byRate = compositeScores(valid);
  const scores = valid.map((s) => byRate.get(s.frequency) ?? 0);
  const peakOf = (list: number[]) => highestRate(valid.map((s, i) => ({ frequency: s.frequency, score: list[i] })));
  const answer = peakOf(scores);
  if (!answer) return null;

  const top = (of: (a: StepAnalysis) => number) => Math.max(1e-6, ...valid.map((s) => of(s.analysis)));
  const topPower = top((a) => a.lfPower);
  const topSwing = top((a) => a.rsaAmplitude);
  // Power goes with the square of the swing, so a swing 1 % larger is 2 % more power
  const scatter = valid.map(({ analysis: a }) =>
    a.rsaAmplitude > 0 ? ((a.lfPower / topPower + (0.3 * a.rsaAmplitude) / topSwing) * a.swingError) / a.rsaAmplitude : 0
  );
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const middle = mean(scores);
  const spread = scores.reduce((a, v) => a + (v - middle) ** 2, 0) / Math.max(1, scores.length - 1);
  const real = spread > 0 ? Math.max(0, 1 - mean(scatter.map((e) => e * e)) / spread) : 0;

  // Always the same draws, so the same scan always gives the same confidence
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const rates: number[] = [];
  for (let k = 0; k < REDRAWS; k++) {
    const peak = peakOf(scores.map((v, i) => Math.max(1e-6, middle + real * (v - middle) + scatter[i] * normal())));
    rates.push(peak?.refined ?? answer.refined);
  }
  rates.sort((a, b) => a - b);
  const refined = Math.round(answer.refined * 20) / 20;
  return {
    best: answer.best,
    refined,
    confidence: rates.filter((r) => Math.abs(r - answer.refined) <= SAME_RATE).length / REDRAWS,
    low: Math.min(refined, rates[Math.floor(0.05 * REDRAWS)]),
    high: Math.max(refined, rates[Math.floor(0.95 * REDRAWS)])
  };
}
