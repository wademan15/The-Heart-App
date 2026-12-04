/**
 * Module-local spectral DSP for the Spectral Coherence instrument (#17).
 *
 * Pipeline (all units ms, s, Hz, ms²/Hz):
 *  1. Artifact-correct the beat-to-beat RR series.
 *  2. Place each RR value at its beat time and resample to an even 4 Hz grid
 *     with a natural cubic spline (linear interpolation would attenuate HF).
 *  3. Welch PSD over a FIXED analysis window: 64 s Hann segments, >= 50 %
 *     overlap, per-segment linear detrend, zero-padded FFT, segment average.
 *     The segment length is always 64 s, so frequency resolution (and therefore
 *     the coherence ratio) is identical for every window choice; a longer
 *     window only adds segments, which lowers the variance of the estimate.
 *  4. Band powers by exact piecewise-linear integration of the PSD.
 *  5. Coherence ratio as published by McCraty & Childre:
 *     peak power in a 0.030 Hz window centred on the tallest 0.04-0.26 Hz peak,
 *     divided by (total power - peak power).
 *  6. VLF is taken from a separate 5-minute periodogram, because 64 s segments
 *     cannot resolve anything slower than about 0.016 Hz. It is reported only
 *     once 5 minutes of data exist.
 */
import { fftRadix2, PHI } from './signalProcessing';
import { reconstructBeatsKamath } from './beatReconstruction';

export const FS = 4; // Hz, even resampling rate
export const SEGMENT_SEC = 64; // Welch segment length (HeartMath 64 s convention)
export const NFFT = 1024; // zero-padded FFT length -> bin spacing 0.0039 Hz
export const VLF_SEC = 300; // data needed for a meaningful VLF estimate
const VLF_NFFT = 2048;
export const MAX_FREQ = 0.5;

/** Task Force (1996) band limits. Single source of truth for chart, legend and math. */
export const BANDS = {
  VLF: [0.0033, 0.04] as [number, number],
  LF: [0.04, 0.15] as [number, number],
  HF: [0.15, 0.4] as [number, number]
};
export const TOTAL_BAND: [number, number] = [BANDS.VLF[0], BANDS.HF[1]];

/** The coherence peak is searched in 0.04-0.26 Hz and integrated over a 0.030 Hz window. */
export const PEAK_SEARCH: [number, number] = [0.04, 0.26];
export const PEAK_HALF_WIDTH = 0.015;
/** Below this share of total power the tallest in-range bump is reported as "no clear peak". */
export const MIN_PEAK_SHARE = 0.05;

/** -3 dB width of a Hann window of SEGMENT_SEC: the narrowest peak this estimator can show. */
export const RESOLUTION_HZ = 1.44 / SEGMENT_SEC;

export type AnalysisWindow = 64 | 150 | 300;

export interface PhiCascade {
  /** Dominant-peak frequency measured from this spectrum. Null when there is no usable peak. */
  f0: number | null;
  f1: number | null;
  f2: number | null;
  /** Share (0-1) of off-peak power lying within +/-0.015 Hz of PHI*f0 and PHI^2*f0. */
  share: number | null;
  /** The share a perfectly flat off-peak spectrum would give (bandwidth fraction). */
  chance: number | null;
}

export interface SpectralSummary {
  /** VLF power (ms²) from the 5-minute periodogram, or null until 5 minutes of data exist. */
  vlf: number | null;
  lf: number;
  hf: number;
  /** Welch power 0.0033-0.40 Hz (the coherence denominator base). */
  total: number;
  lnVlf: number | null;
  lnLf: number | null;
  lnHf: number | null;
  lfNu: number;
  hfNu: number;
  lfHf: number | null;
  peakFreq: number | null;
  peakPower: number;
  /** peak / (total - peak). Unbounded above; 1 means the peak equals everything else. */
  coherenceRatio: number;
  /** peak / total, 0-1. Equals ratio / (1 + ratio). */
  peakShare: number;
  /** Full width at half maximum of the dominant peak (Hz); cannot be below RESOLUTION_HZ. */
  peakFwhm: number | null;
  phi: PhiCascade;
}

export interface SpectralAnalysis {
  ready: boolean;
  /** Seconds of evenly resampled data inside the analysis window. */
  dataSec: number;
  /** Seconds of data available for the 5-minute VLF estimate (capped at VLF_SEC). */
  vlfDataSec: number;
  vlfValid: boolean;
  segments: number;
  artifacts: number;
  artifactPct: number;
  beats: number;
  freqs: number[];
  psd: number[];
  summary: SpectralSummary | null;
}

// ---------------------------------------------------------------------------
// Resampling
// ---------------------------------------------------------------------------

/**
 * Natural cubic spline through (x[i], y[i]) evaluated on an even grid that ends
 * exactly at the newest beat and runs backwards for at most maxSec seconds.
 * Returns samples ordered oldest to newest.
 */
export function splineResample(x: Float64Array, y: Float64Array, fs: number, maxSec: number): Float64Array {
  const n = x.length;
  if (n < 4) return new Float64Array(0);

  // Second derivatives (natural boundary conditions) via the Thomas algorithm.
  const m = new Float64Array(n);
  const c = new Float64Array(n);
  const d = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const h0 = x[i] - x[i - 1];
    const h1 = x[i + 1] - x[i];
    const diag = 2 * (h0 + h1);
    const rhs = 6 * ((y[i + 1] - y[i]) / h1 - (y[i] - y[i - 1]) / h0);
    const denom = diag - h0 * c[i - 1];
    c[i] = h1 / denom;
    d[i] = (rhs - h0 * d[i - 1]) / denom;
  }
  for (let i = n - 2; i >= 1; i--) m[i] = d[i] - c[i] * m[i + 1];

  const tEnd = x[n - 1];
  const span = Math.min(maxSec, tEnd - x[0]);
  const count = Math.floor(span * fs + 1e-9) + 1;
  const out = new Float64Array(count);
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const t = tEnd - (count - 1 - k) / fs;
    while (seg < n - 2 && t > x[seg + 1]) seg++;
    const h = x[seg + 1] - x[seg];
    const a = (x[seg + 1] - t) / h;
    const b = (t - x[seg]) / h;
    out[k] =
      a * y[seg] + b * y[seg + 1] + ((a * a * a - a) * m[seg] + (b * b * b - b) * m[seg + 1]) * (h * h) / 6;
  }
  return out;
}

// ---------------------------------------------------------------------------
// PSD
// ---------------------------------------------------------------------------

const hannCache = new Map<number, { w: Float64Array; power: number }>();
function hann(len: number) {
  let h = hannCache.get(len);
  if (!h) {
    // Periodic ("DFT-even") Hann, the form intended for spectral estimation.
    const w = new Float64Array(len);
    let power = 0;
    for (let i = 0; i < len; i++) {
      w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / len));
      power += w[i] * w[i];
    }
    h = { w, power };
    hannCache.set(len, h);
  }
  return h;
}

/** Adds the one-sided, Hann-windowed, linearly detrended periodogram of sig[start..start+len) to acc. */
function accumulatePeriodogram(
  sig: Float64Array,
  start: number,
  len: number,
  nfft: number,
  fs: number,
  acc: Float64Array
) {
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < len; i++) {
    const v = sig[start + i];
    sx += i; sy += v; sxx += i * i; sxy += i * v;
  }
  const den = len * sxx - sx * sx;
  const slope = den !== 0 ? (len * sxy - sx * sy) / den : 0;
  const icpt = (sy - slope * sx) / len;

  const { w, power } = hann(len);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < len; i++) re[i] = (sig[start + i] - (icpt + slope * i)) * w[i];
  fftRadix2(re, im);

  // PSD = |X|² / (fs · Σw²); doubled for the one-sided spectrum except at DC and Nyquist.
  const norm = fs * power;
  const half = nfft >> 1;
  for (let k = 0; k < acc.length; k++) {
    const oneSided = k === 0 || k === half ? 1 : 2;
    acc[k] += (oneSided * (re[k] * re[k] + im[k] * im[k])) / norm;
  }
}

/** Evenly spread segment starts with at least 50 % overlap that cover the whole signal. */
export function segmentStarts(n: number, len: number): number[] {
  if (n <= len) return [0];
  const k = Math.ceil((n - len) / (len / 2)) + 1;
  const starts: number[] = [];
  for (let i = 0; i < k; i++) starts.push(Math.round((i * (n - len)) / (k - 1)));
  return starts;
}

export function welchPsd(sig: Float64Array, fs: number, segLen: number, nfft: number, maxFreq: number) {
  const df = fs / nfft;
  const nBins = Math.min(nfft >> 1, Math.floor(maxFreq / df + 1e-9)) + 1;
  const acc = new Float64Array(nBins);
  const starts = segmentStarts(sig.length, segLen);
  const len = Math.min(segLen, sig.length);
  for (const s of starts) accumulatePeriodogram(sig, s, len, nfft, fs, acc);
  const freqs: number[] = new Array(nBins);
  const psd: number[] = new Array(nBins);
  for (let k = 0; k < nBins; k++) {
    freqs[k] = k * df;
    psd[k] = acc[k] / starts.length;
  }
  return { freqs, psd, segments: starts.length };
}

/** Exact integral of the piecewise-linear PSD between lo and hi (Hz). Result in ms². */
export function bandPower(freqs: ArrayLike<number>, psd: ArrayLike<number>, lo: number, hi: number): number {
  const n = freqs.length;
  if (n < 2) return 0;
  const a = Math.max(lo, freqs[0]);
  const b = Math.min(hi, freqs[n - 1]);
  if (b <= a) return 0;
  const df = freqs[1] - freqs[0];
  const at = (f: number) => {
    const pos = (f - freqs[0]) / df;
    const i = Math.min(n - 2, Math.max(0, Math.floor(pos)));
    const t = pos - i;
    return psd[i] + (psd[i + 1] - psd[i]) * t;
  };
  let sum = 0;
  let fPrev = a;
  let pPrev = at(a);
  for (let i = Math.floor((a - freqs[0]) / df) + 1; i < n && freqs[i] < b; i++) {
    sum += 0.5 * (pPrev + psd[i]) * (freqs[i] - fPrev);
    fPrev = freqs[i];
    pPrev = psd[i];
  }
  sum += 0.5 * (pPrev + at(b)) * (b - fPrev);
  return sum;
}

const lnOrNull = (v: number | null) => (v !== null && v > 0 ? Math.log(v) : null);

export function summarize(freqs: number[], psd: number[], vlf: number | null): SpectralSummary {
  const lf = bandPower(freqs, psd, BANDS.LF[0], BANDS.LF[1]);
  const hf = bandPower(freqs, psd, BANDS.HF[0], BANDS.HF[1]);
  const total = bandPower(freqs, psd, TOTAL_BAND[0], TOTAL_BAND[1]);
  const lfhf = lf + hf;

  // Tallest genuine local maximum inside the search range.
  let peakIdx = -1;
  let maxP = 0;
  for (let i = 1; i < freqs.length - 1; i++) {
    const f = freqs[i];
    if (f < PEAK_SEARCH[0] || f > PEAK_SEARCH[1]) continue;
    if (psd[i] > maxP && psd[i] >= psd[i - 1] && psd[i] >= psd[i + 1]) {
      maxP = psd[i];
      peakIdx = i;
    }
  }
  let hasPeak = peakIdx > 0 && total > 1e-9;

  let peakFreq: number | null = null;
  let peakPower = 0;
  let peakFwhm: number | null = null;
  if (hasPeak) {
    // A bump holding under MIN_PEAK_SHARE of total power is not a rhythm worth naming.
    const rough = bandPower(freqs, psd, freqs[peakIdx] - PEAK_HALF_WIDTH, freqs[peakIdx] + PEAK_HALF_WIDTH);
    if (rough < MIN_PEAK_SHARE * total) hasPeak = false;
  }
  if (hasPeak) {
    // Parabolic refinement of the peak position between bins.
    const df = freqs[1] - freqs[0];
    const y0 = psd[peakIdx - 1], y1 = psd[peakIdx], y2 = psd[peakIdx + 1];
    const curv = y0 - 2 * y1 + y2;
    const shift = curv < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / curv)) : 0;
    peakFreq = freqs[peakIdx] + shift * df;
    peakPower = bandPower(freqs, psd, peakFreq - PEAK_HALF_WIDTH, peakFreq + PEAK_HALF_WIDTH);

    const half = maxP / 2;
    let l = peakIdx;
    while (l > 0 && psd[l] > half) l--;
    let r = peakIdx;
    while (r < psd.length - 1 && psd[r] > half) r++;
    const cross = (i0: number, i1: number) => {
      const p0 = psd[i0], p1 = psd[i1];
      const t = p1 !== p0 ? (half - p0) / (p1 - p0) : 0;
      return freqs[i0] + (freqs[i1] - freqs[i0]) * t;
    };
    if (psd[l] <= half && psd[r] <= half) peakFwhm = cross(r - 1, r) - cross(l, l + 1);
  }

  const rest = total - peakPower;
  const coherenceRatio = hasPeak && rest > 0 ? peakPower / rest : 0;
  const peakShare = hasPeak && total > 0 ? Math.min(1, peakPower / total) : 0;

  // Golden-ratio cascade measured from this spectrum's own dominant peak.
  const phi: PhiCascade = { f0: null, f1: null, f2: null, share: null, chance: null };
  if (hasPeak && peakFreq !== null) {
    const f0 = peakFreq;
    const f1 = f0 * PHI;
    const f2 = f0 * PHI * PHI;
    phi.f0 = f0;
    phi.f1 = f1;
    phi.f2 = f2;
    const peakHi = f0 + PEAK_HALF_WIDTH;
    const w1: [number, number] = [Math.max(peakHi, f1 - PEAK_HALF_WIDTH), Math.min(TOTAL_BAND[1], f1 + PEAK_HALF_WIDTH)];
    const w2: [number, number] = [Math.max(w1[1], f2 - PEAK_HALF_WIDTH), Math.min(TOTAL_BAND[1], f2 + PEAK_HALF_WIDTH)];
    const width = Math.max(0, w1[1] - w1[0]) + Math.max(0, w2[1] - w2[0]);
    const offPeakWidth =
      TOTAL_BAND[1] - TOTAL_BAND[0] - (Math.min(TOTAL_BAND[1], peakHi) - Math.max(TOTAL_BAND[0], f0 - PEAK_HALF_WIDTH));
    if (rest > 0 && width > 0 && offPeakWidth > 0) {
      const p = (w1[1] > w1[0] ? bandPower(freqs, psd, w1[0], w1[1]) : 0) + (w2[1] > w2[0] ? bandPower(freqs, psd, w2[0], w2[1]) : 0);
      phi.share = Math.min(1, p / rest);
      phi.chance = width / offPeakWidth;
    }
  }

  return {
    vlf,
    lf,
    hf,
    total,
    lnVlf: lnOrNull(vlf),
    lnLf: lnOrNull(lf),
    lnHf: lnOrNull(hf),
    lfNu: lfhf > 0 ? (lf / lfhf) * 100 : 0,
    hfNu: lfhf > 0 ? (hf / lfhf) * 100 : 0,
    lfHf: hf > 0 ? lf / hf : null,
    peakFreq,
    peakPower,
    coherenceRatio,
    peakShare,
    peakFwhm,
    phi
  };
}

/** Full analysis of a beat-to-beat RR series (ms) on a fixed window. */
export function analyzeRr(rrMs: number[], windowSec: AnalysisWindow): SpectralAnalysis {
  const empty: SpectralAnalysis = {
    ready: false,
    dataSec: 0,
    vlfDataSec: 0,
    vlfValid: false,
    segments: 0,
    artifacts: 0,
    artifactPct: 0,
    beats: rrMs ? rrMs.length : 0,
    freqs: [],
    psd: [],
    summary: null
  };
  if (!rrMs || rrMs.length < 8) return empty;

  const rec = reconstructBeatsKamath(rrMs);
  const clean = rec.nnIntervals;
  const repaired = rec.typeACount + rec.typeBCount + rec.splineRepairedCount;
  const artifactPct = Math.max(0, 100 - rec.validEpochPct);
  const corrections = Math.max(repaired, Math.round((artifactPct / 100) * rrMs.length));
  const n = clean.length;
  if (n < 8) {
    return {
      ...empty,
      artifacts: corrections,
      artifactPct
    };
  }
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  let t = 0;
  for (let i = 0; i < n; i++) {
    t += clean[i] / 1000;
    x[i] = t;
    y[i] = clean[i];
  }

  const longSig = splineResample(x, y, FS, Math.max(windowSec, VLF_SEC));
  const want = windowSec * FS;
  const sig = longSig.length > want ? longSig.subarray(longSig.length - want) : longSig;
  const dataSec = sig.length / FS;
  const vlfDataSec = Math.min(VLF_SEC, longSig.length / FS);
  const base = {
    ...empty,
    dataSec,
    vlfDataSec,
    artifacts: corrections,
    artifactPct
  };
  const segLen = SEGMENT_SEC * FS;
  if (sig.length < segLen) return base;

  const { freqs, psd, segments } = welchPsd(sig, FS, segLen, NFFT, MAX_FREQ);

  let vlf: number | null = null;
  const vlfLen = VLF_SEC * FS;
  const vlfValid = longSig.length >= vlfLen;
  if (vlfValid) {
    const long = welchPsd(longSig.subarray(longSig.length - vlfLen), FS, vlfLen, VLF_NFFT, 0.06);
    vlf = bandPower(long.freqs, long.psd, BANDS.VLF[0], BANDS.VLF[1]);
  }

  return { ...base, ready: true, vlfValid, segments, freqs, psd, summary: summarize(freqs, psd, vlf) };
}
