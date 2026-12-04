/**
 * Voice pitch & perturbation analysis for the Sonic Mirror module.
 *
 * - YIN fundamental-frequency estimator (de Cheveigné & Kawahara, 2002) with
 *   parabolic sub-sample refinement (~1–2 cent resolution on sustained hums).
 * - Cycle-to-cycle local jitter / shimmer via glottal-cycle peak picking.
 * - HNR from the normalized autocorrelation at the detected period (Boersma, 1993).
 * - LPC spectral envelope (Levinson–Durbin) for F1/F2 formant estimates.
 *
 * Pure functions + a small stateful tracker; no DOM or audio dependencies.
 */

export interface PitchFrame {
  /** Fundamental frequency in Hz, 0 when unvoiced. */
  f0: number;
  /** Periodicity 0..1 (1 − YIN aperiodicity). */
  clarity: number;
  /** Frame RMS (linear, full-scale = 1). */
  rms: number;
  voiced: boolean;
}

export interface Perturbation {
  /** Local jitter: mean |T_i − T_{i−1}| / mean T, in %. */
  jitter: number;
  /** Local shimmer: mean |A_i − A_{i−1}| / mean A, in %. */
  shimmer: number;
  /** Harmonics-to-noise ratio in dB. */
  hnr: number;
  cycles: number;
}

export interface FormantEstimate {
  f1: number;
  f2: number;
  /** Envelope in dB at `freqs` (same length). */
  envelopeDb: Float32Array;
  freqs: Float32Array;
}

const MIN_RMS = 0.006; // ≈ −44 dBFS silence gate
const YIN_THRESHOLD = 0.15;

/** Scratch buffer reused between calls to avoid per-frame allocation. */
let yinScratch = new Float32Array(0);

export function detectPitchYin(
  buf: Float32Array,
  sampleRate: number,
  fMin = 70,
  fMax = 500
): PitchFrame {
  const N = buf.length;
  let energy = 0;
  for (let i = 0; i < N; i++) energy += buf[i] * buf[i];
  const rms = Math.sqrt(energy / Math.max(1, N));
  if (rms < MIN_RMS || sampleRate <= 0) return { f0: 0, clarity: 0, rms, voiced: false };

  const tauMin = Math.max(2, Math.floor(sampleRate / fMax));
  const tauMax = Math.min(Math.floor(N / 2), Math.ceil(sampleRate / fMin));
  const W = N - tauMax;
  if (W < 64 || tauMax <= tauMin + 2) return { f0: 0, clarity: 0, rms, voiced: false };

  if (yinScratch.length < tauMax + 2) yinScratch = new Float32Array(tauMax + 2);
  const d = yinScratch;
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      const diff = buf[i] - buf[i + tau];
      sum += diff * diff;
    }
    running += sum;
    d[tau] = running > 0 ? (sum * tau) / running : 1;
  }

  // First dip below threshold (then walk to its local minimum); else global minimum.
  let tauEst = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (d[tau] < YIN_THRESHOLD) {
      while (tau + 1 <= tauMax && d[tau + 1] < d[tau]) tau++;
      tauEst = tau;
      break;
    }
  }
  if (tauEst < 0) {
    let best = Infinity;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (d[tau] < best) {
        best = d[tau];
        tauEst = tau;
      }
    }
  }
  const aperiodicity = d[tauEst];
  const clarity = Math.max(0, Math.min(1, 1 - aperiodicity));

  // Parabolic interpolation for sub-sample period.
  let refined = tauEst;
  if (tauEst > 1 && tauEst < tauMax) {
    const a = d[tauEst - 1];
    const b = d[tauEst];
    const c = d[tauEst + 1];
    const denom = a - 2 * b + c;
    if (Math.abs(denom) > 1e-9) refined = tauEst + (0.5 * (a - c)) / denom;
  }
  const f0 = sampleRate / refined;
  const voiced = clarity >= 0.65 && f0 >= fMin && f0 <= fMax;
  return { f0: voiced ? f0 : 0, clarity, rms, voiced };
}

/**
 * Local jitter/shimmer across glottal cycles inside one buffer, plus HNR.
 * Requires a known f0 from detectPitchYin.
 */
export function measurePerturbation(buf: Float32Array, sampleRate: number, f0: number): Perturbation {
  const empty: Perturbation = { jitter: 0, shimmer: 0, hnr: 0, cycles: 0 };
  if (f0 <= 0) return empty;
  const N = buf.length;
  const T = sampleRate / f0;
  if (T < 4 || N < T * 4) return empty;
  const raw = buf;
  buf = zeroPhaseLowpass(raw, sampleRate, Math.min(1200, f0 * 3));

  // Choose polarity with the larger extreme in the first period.
  let maxPos = 0;
  let maxNeg = 0;
  let start = 0;
  for (let i = 0; i < Math.min(N, Math.ceil(T)); i++) {
    if (buf[i] > maxPos) maxPos = buf[i];
    if (-buf[i] > maxNeg) maxNeg = -buf[i];
  }
  const sign = maxPos >= maxNeg ? 1 : -1;
  let peakVal = -Infinity;
  for (let i = 0; i < Math.min(N, Math.ceil(T)); i++) {
    const v = sign * buf[i];
    if (v > peakVal) {
      peakVal = v;
      start = i;
    }
  }

  const peaks: number[] = [];
  let pos = start;
  while (pos < N - 1) {
    // Parabolic refinement of cycle anchor timing on low-passed trace (robust for jitter)
    let p = pos;
    if (pos > 0 && pos < N - 1) {
      const a = sign * buf[pos - 1];
      const b = sign * buf[pos];
      const c = sign * buf[pos + 1];
      const denom = a - 2 * b + c;
      if (Math.abs(denom) > 1e-12) {
        const off = (0.5 * (a - c)) / denom;
        if (Math.abs(off) <= 1) {
          p = pos + off;
        }
      }
    }
    peaks.push(p);
    const lo = Math.round(pos + 0.8 * T);
    const hi = Math.min(N - 1, Math.round(pos + 1.2 * T));
    if (lo >= N - 1 || hi <= lo) break;
    let next = lo;
    let nv = -Infinity;
    for (let i = lo; i <= hi; i++) {
      const v = sign * buf[i];
      if (v > nv) {
        nv = v;
        next = i;
      }
    }
    // Stop at the edge if the window was truncated and the peak sits on its border
    if (next === hi && hi === N - 1) break;
    pos = next;
  }

  if (peaks.length < 4) return { ...empty, hnr: hnrAtPeriod(raw, T) };

  // Measure shimmer on DC-removed unfiltered/wider-band pitch-synchronous peak-to-peak envelope
  let rawMean = 0;
  for (let i = 0; i < N; i++) rawMean += raw[i];
  rawMean /= N;
  const halfT = Math.max(2, Math.round(T * 0.5));
  const amps: number[] = [];
  for (let i = 0; i < peaks.length; i++) {
    const center = Math.round(peaks[i]);
    const wLo = Math.max(0, center - halfT);
    const wHi = Math.min(N - 1, center + halfT);
    let cycHi = -Infinity;
    let cycLo = Infinity;
    for (let j = wLo; j <= wHi; j++) {
      const v = raw[j] - rawMean;
      if (v > cycHi) cycHi = v;
      if (v < cycLo) cycLo = v;
    }
    const p2p = cycHi - cycLo;
    if (Number.isFinite(p2p) && p2p > 0) amps.push(p2p);
  }

  const periods: number[] = [];
  for (let i = 1; i < peaks.length; i++) periods.push(peaks[i] - peaks[i - 1]);
  let dp = 0;
  for (let i = 1; i < periods.length; i++) dp += Math.abs(periods[i] - periods[i - 1]);
  const meanP = periods.reduce((s, v) => s + v, 0) / periods.length;
  const jitter = periods.length > 1 && meanP > 0 ? (dp / (periods.length - 1) / meanP) * 100 : 0;

  let da = 0;
  for (let i = 1; i < amps.length; i++) da += Math.abs(amps[i] - amps[i - 1]);
  const meanA = amps.length ? amps.reduce((s, v) => s + v, 0) / amps.length : 0;
  const shimmer = amps.length > 1 && meanA > 1e-6 ? (da / (amps.length - 1) / meanA) * 100 : 0;

  return {
    jitter: Math.min(20, jitter),
    shimmer: Math.min(60, shimmer),
    hnr: hnrAtPeriod(raw, T),
    cycles: periods.length
  };
}

let lpScratch = new Float32Array(0);

/** Forward–backward 2-pass one-pole lowpass (zero phase) to steady cycle peak picking against breath noise. */
function zeroPhaseLowpass(src: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  if (lpScratch.length !== src.length) lpScratch = new Float32Array(src.length);
  const y = lpScratch;
  const a = Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  const b = 1 - a;
  for (let pass = 0; pass < 2; pass++) {
    let z = src[0];
    for (let i = 0; i < src.length; i++) {
      z = b * (pass === 0 ? src[i] : y[i]) + a * z;
      y[i] = z;
    }
    z = y[src.length - 1];
    for (let i = src.length - 1; i >= 0; i--) {
      z = b * y[i] + a * z;
      y[i] = z;
    }
  }
  return y;
}

/** HNR from DC-removed normalized autocorrelation using 3-point parabolic lag interpolation. */
function hnrAtPeriod(buf: Float32Array, T: number): number {
  const N = buf.length;
  const k = Math.max(2, Math.min(N - 18, Math.round(T)));
  const rm = normAutocorr(buf, k - 1, N);
  const r0 = normAutocorr(buf, k, N);
  const rp = normAutocorr(buf, k + 1, N);
  const denom = rm - 2 * r0 + rp;
  let r: number;
  if (denom < -1e-9) {
    // 3-point parabolic apex removes linear-interpolation peak-clipping bias (-2 to -3 dB)
    const off = Math.max(-0.5, Math.min(0.5, (0.5 * (rm - rp)) / denom));
    r = r0 - 0.25 * (rm - rp) * off;
  } else {
    const d = T - k;
    r = r0 + 0.5 * (rp - rm) * d + 0.5 * (rp - 2 * r0 + rm) * d * d;
  }
  r = Math.max(0, Math.min(0.9999, r));
  if (r <= 0.01) return 0;
  return Math.max(-5, Math.min(40, 10 * Math.log10(r / (1 - r))));
}

/** Normalized autocorrelation with per-segment DC mean subtraction (eliminates DC-offset HNR inflation). */
function normAutocorr(buf: Float32Array, lag: number, N: number): number {
  const limit = N - lag;
  if (limit <= 16) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < limit; i++) {
    meanA += buf[i];
    meanB += buf[i + lag];
  }
  meanA /= limit;
  meanB /= limit;
  let num = 0;
  let a2 = 0;
  let b2 = 0;
  for (let i = 0; i < limit; i++) {
    const a = buf[i] - meanA;
    const b = buf[i + lag] - meanB;
    num += a * b;
    a2 += a * a;
    b2 += b * b;
  }
  const den = Math.sqrt(a2 * b2);
  return den > 0 ? num / den : 0;
}

/* ------------------------------------------------------------------ */
/* LPC spectral envelope & formants                                    */
/* ------------------------------------------------------------------ */

export const ENVELOPE_POINTS = 160;
export const ENVELOPE_MIN_HZ = 60;
export const ENVELOPE_MAX_HZ = 4000;

/** Log-spaced frequency grid shared by envelope + display. */
export const ENVELOPE_FREQS: Float32Array = (() => {
  const f = new Float32Array(ENVELOPE_POINTS);
  const lmin = Math.log(ENVELOPE_MIN_HZ);
  const lmax = Math.log(ENVELOPE_MAX_HZ);
  for (let i = 0; i < ENVELOPE_POINTS; i++) {
    f[i] = Math.exp(lmin + ((lmax - lmin) * i) / (ENVELOPE_POINTS - 1));
  }
  return f;
})();

export function estimateFormants(buf: Float32Array, sampleRate: number, order = 12): FormantEstimate | null {
  // Decimate to ~11 kHz with a boxcar pre-filter (adequate for F1/F2 < 3 kHz).
  const factor = Math.max(1, Math.floor(sampleRate / 11025));
  const fs = sampleRate / factor;
  const M = Math.floor(buf.length / factor);
  if (M < order * 8) return null;
  const x = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += buf[i * factor + k];
    x[i] = s / factor;
  }
  // Pre-emphasis + Hamming window
  for (let i = M - 1; i > 0; i--) x[i] = x[i] - 0.94 * x[i - 1];
  for (let i = 0; i < M; i++) x[i] *= 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (M - 1));

  const R = new Float64Array(order + 1);
  for (let lag = 0; lag <= order; lag++) {
    let s = 0;
    for (let i = 0; i < M - lag; i++) s += x[i] * x[i + lag];
    R[lag] = s;
  }
  if (R[0] <= 1e-12) return null;
  R[0] *= 1.0001; // white-noise correction for stability

  // Levinson–Durbin
  const a = new Float64Array(order + 1);
  const tmp = new Float64Array(order + 1);
  a[0] = 1;
  let err = R[0];
  for (let i = 1; i <= order; i++) {
    let acc = R[i];
    for (let j = 1; j < i; j++) acc += a[j] * R[i - j];
    const k = -acc / err;
    tmp.set(a);
    for (let j = 1; j < i; j++) a[j] = tmp[j] + k * tmp[i - j];
    a[i] = k;
    err *= 1 - k * k;
    if (err <= 0) return null;
  }

  const env = new Float32Array(ENVELOPE_POINTS);
  for (let p = 0; p < ENVELOPE_POINTS; p++) {
    const w = (2 * Math.PI * ENVELOPE_FREQS[p]) / fs;
    let re = 0;
    let im = 0;
    for (let j = 0; j <= order; j++) {
      re += a[j] * Math.cos(w * j);
      im -= a[j] * Math.sin(w * j);
    }
    const mag2 = re * re + im * im;
    env[p] = 10 * Math.log10(err / Math.max(1e-12, mag2));
  }

  // Formant peaks: local maxima above 200 Hz
  const peaks: number[] = [];
  for (let p = 1; p < ENVELOPE_POINTS - 1; p++) {
    if (ENVELOPE_FREQS[p] < 200) continue;
    if (env[p] > env[p - 1] && env[p] >= env[p + 1]) peaks.push(ENVELOPE_FREQS[p]);
  }
  return {
    f1: peaks[0] ?? 0,
    f2: peaks[1] ?? 0,
    envelopeDb: env,
    freqs: ENVELOPE_FREQS
  };
}

/** Rough vowel/hum shape hint from F1/F2 (adult averages, Peterson & Barney 1952). */
export function vowelHint(f1: number, f2: number): string {
  if (f1 <= 0) return '--';
  if (f2 <= 0 || (f1 < 330 && f2 < 1100)) return f1 < 300 ? 'mm / oo' : 'oo';
  const refs: Array<[string, number, number]> = [
    ['oo', 300, 870],
    ['oh', 500, 900],
    ['ah', 730, 1100],
    ['eh', 530, 1850],
    ['ee', 270, 2300]
  ];
  let best = refs[0][0];
  let bestD = Infinity;
  for (const [label, r1, r2] of refs) {
    const dd = Math.hypot(Math.log(f1 / r1) * 2, Math.log(f2 / r2));
    if (dd < bestD) {
      bestD = dd;
      best = label;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Pitch tracker with octave guard + hum segmentation                  */
/* ------------------------------------------------------------------ */

export interface HumRecord {
  id: number;
  endedAt: number;
  durationSec: number;
  meanF0: number;
  /** SD of cents around the hum's own mean (pitch steadiness). */
  centsSd: number;
  /** Mean offset from target in cents. */
  meanCentsVsTarget: number;
  /** Fraction of voiced frames within ±LOCK_CENTS of target. */
  lockFraction: number;
  hnr: number;
  jitter: number;
  shimmer: number;
  steadiness: number;
}

export const LOCK_CENTS = 25;

export const centsBetween = (f: number, ref: number) => (f > 0 && ref > 0 ? 1200 * Math.log2(f / ref) : 0);

/** 0–100 steadiness score: 100 at 0¢ SD, ~50 at 20¢ SD; penalised by jitter. */
export const steadinessScore = (centsSd: number, jitterPct: number) =>
  Math.max(0, Math.min(100, 100 * Math.exp(-centsSd / 29) * Math.exp(-Math.max(0, jitterPct - 0.5) / 4)));

interface HumAccumulator {
  startedAt: number;
  lastVoicedAt: number;
  f0s: number[];
  cents: number[];
  hnr: number[];
  jitter: number[];
  shimmer: number[];
}

/**
 * Smooths f0 with a short median, corrects octave jumps relative to the
 * running estimate, and segments the stream into discrete hums.
 */
export class HumTracker {
  private recent: number[] = [];
  private smoothed = 0;
  private acc: HumAccumulator | null = null;
  private nextId = 1;
  private onsetCandidateAt = 0;

  static MIN_HUM_SEC = 0.6;
  static END_GAP_SEC = 0.45;

  reset() {
    this.recent = [];
    this.smoothed = 0;
    this.acc = null;
    this.onsetCandidateAt = 0;
  }

  get currentF0() {
    return this.smoothed;
  }

  get activeHumSec() {
    return this.acc ? (this.acc.lastVoicedAt - this.acc.startedAt) / 1000 : 0;
  }

  /**
   * Feed one analysis frame. Returns a finished HumRecord when a hum ends.
   */
  push(
    tMs: number,
    frame: PitchFrame,
    pert: Perturbation | null,
    targetHz: number
  ): { f0: number; finished: HumRecord | null } {
    let finished: HumRecord | null = null;

    if (frame.voiced) {
      let f = frame.f0;
      // Octave guard: snap ×2 / ×½ jumps back toward the running estimate
      if (this.smoothed > 0) {
        const ratio = f / this.smoothed;
        if (Math.abs(ratio - 2) < 0.08) f /= 2;
        else if (Math.abs(ratio - 0.5) < 0.04) f *= 2;
      }
      this.recent.push(f);
      if (this.recent.length > 3) this.recent.shift();
      const sorted = [...this.recent].sort((x, y) => x - y);
      const med = sorted[Math.floor(sorted.length / 2)];
      this.smoothed = this.smoothed > 0 ? this.smoothed * 0.55 + med * 0.45 : med;

      if (!this.acc) {
        if (!this.onsetCandidateAt) this.onsetCandidateAt = tMs;
        this.acc = {
          startedAt: this.onsetCandidateAt,
          lastVoicedAt: tMs,
          f0s: [],
          cents: [],
          hnr: [],
          jitter: [],
          shimmer: []
        };
      }
      const acc = this.acc;
      acc.lastVoicedAt = tMs;
      acc.f0s.push(this.smoothed);
      acc.cents.push(centsBetween(this.smoothed, targetHz));
      if (pert && pert.cycles >= 3) {
        acc.hnr.push(pert.hnr);
        acc.jitter.push(pert.jitter);
        acc.shimmer.push(pert.shimmer);
      }
    } else {
      this.onsetCandidateAt = 0;
      if (this.acc && tMs - this.acc.lastVoicedAt > HumTracker.END_GAP_SEC * 1000) {
        finished = this.finish(tMs);
      }
      if (!this.acc) {
        this.recent = [];
        this.smoothed = 0;
      }
    }
    return { f0: frame.voiced ? this.smoothed : 0, finished };
  }

  /** Force-close the active hum (e.g. mic turned off). */
  flush(tMs: number): HumRecord | null {
    return this.acc ? this.finish(tMs) : null;
  }

  private finish(tMs: number): HumRecord | null {
    const acc = this.acc;
    this.acc = null;
    if (!acc) return null;
    const dur = (acc.lastVoicedAt - acc.startedAt) / 1000;
    if (dur < HumTracker.MIN_HUM_SEC || acc.f0s.length < 4) return null;
    // Trim onset/offset glides (first/last 10%)
    const trim = Math.floor(acc.f0s.length * 0.1);
    const f0s = acc.f0s.slice(trim, acc.f0s.length - trim || undefined);
    const tc = acc.cents.slice(trim, acc.cents.length - trim || undefined);
    const meanF0 = mean(f0s);
    const selfCents = f0s.map(f => centsBetween(f, meanF0));
    const centsSd = Math.sqrt(mean(selfCents.map(c => c * c)));
    const jitter = mean(acc.jitter);
    const rec: HumRecord = {
      id: this.nextId++,
      endedAt: tMs,
      durationSec: dur,
      meanF0,
      centsSd,
      meanCentsVsTarget: mean(tc),
      lockFraction: tc.length ? tc.filter(c => Math.abs(c) <= LOCK_CENTS).length / tc.length : 0,
      hnr: mean(acc.hnr),
      jitter,
      shimmer: mean(acc.shimmer),
      steadiness: steadinessScore(centsSd, jitter)
    };
    return rec;
  }
}

function mean(a: number[]) {
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
}
