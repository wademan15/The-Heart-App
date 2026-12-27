/**
 * Earth field DSP: slow ripples (geomagnetic pulsations) in a magnetometer series, and whether
 * the heart rhythm and the Earth's field move together.
 *
 * Every series here is evenly spaced, in UTC order, with null for a missing sample.
 */
import { inSmoothSwing } from './beatSwing.ts';
import { fftRadix2 } from './signalProcessing.ts';

export type PulsationBandId = 'PC5' | 'PC4' | 'PC3';

export interface PulsationBand {
  id: PulsationBandId;
  lo: number;
  hi: number;
  /** Newest stretch of field used for this band. Always several cycles of its slowest ripple. */
  windowSec: number;
}

/** Standard continuous-pulsation bands (IAGA), in Hz. */
export const PULSATION_BANDS: readonly PulsationBand[] = [
  { id: 'PC5', lo: 0.0017, hi: 0.0067, windowSec: 1800 },
  { id: 'PC4', lo: 0.0067, hi: 0.022, windowSec: 900 },
  { id: 'PC3', lo: 0.022, hi: 0.1, windowSec: 600 }
];

export interface Pulsation {
  band: PulsationBandId;
  mHz: number;
  /** Size of the ripple, zero to peak. */
  nT: number;
  /** Peak power over the median power around it, relative to the tallest peak chance alone gives. */
  prominence: number;
}

export interface EarthPulsations {
  bands: Pulsation[];
  /** The largest ripple that stands out from its surroundings, or null in a still field. */
  strongest: Pulsation | null;
}

const MAX_FILL_SEC = 5;
/** Two steps of the stations' 0.01 nT readout. Anything smaller is the sensor, not the field. */
const MIN_RIPPLE_NT = 0.02;

/** Fills gaps up to `maxGap` samples with a straight line and leaves longer ones null. */
export function fillShortGaps(x: readonly (number | null)[], maxGap: number): (number | null)[] {
  const out = x.slice();
  let last = -1;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === null) continue;
    const gap = i - last - 1;
    if (last >= 0 && gap > 0 && gap <= maxGap) {
      const a = out[last] as number;
      const step = ((out[i] as number) - a) / (gap + 1);
      for (let k = 1; k <= gap; k++) out[last + k] = a + step * k;
    }
    last = i;
  }
  return out;
}

function detrend(x: Float64Array): void {
  const n = x.length;
  const mid = (n - 1) / 2;
  let mean = 0;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n;
  for (let i = 0; i < n; i++) {
    sxy += (i - mid) * (x[i] - mean);
    sxx += (i - mid) * (i - mid);
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  for (let i = 0; i < n; i++) x[i] -= mean + slope * (i - mid);
}

const hann = (i: number, n: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Strongest ripple in each band the sampling rate can resolve. A band with gaps is left out. */
export function findPulsations(nT: readonly (number | null)[], periodSec: number): EarthPulsations {
  const filled = fillShortGaps(nT, Math.max(1, Math.round(MAX_FILL_SEC / periodSec)));
  const bands: Pulsation[] = [];
  for (const band of PULSATION_BANDS) {
    if (band.hi >= 0.5 / periodSec) continue;
    const n = Math.round(band.windowSec / periodSec);
    const tail = filled.slice(-n);
    if (tail.length < n || tail.some(v => v === null)) continue;
    const x = Float64Array.from(tail as number[]);
    detrend(x);
    let nfft = 1;
    while (nfft < n * 4) nfft *= 2;
    const re = new Float64Array(nfft);
    const im = new Float64Array(nfft);
    let gain = 0;
    for (let i = 0; i < n; i++) {
      const w = hann(i, n);
      re[i] = x[i] * w;
      gain += w;
    }
    fftRadix2(re, im);
    const df = 1 / (nfft * periodSec);
    const power = (k: number) => re[k] * re[k] + im[k] * im[k];
    // Judged against its own neighbourhood (half an octave each way, and always wider than one ripple), because the quiet spectrum
    // falls steeply and then flattens into sensor noise.
    const reach = Math.round(5 / band.windowSec / df);
    const around = (k: number) => {
      const xs: number[] = [];
      const from = Math.max(1, Math.min(Math.round(k / Math.SQRT2), k - reach));
      const to = Math.min(nfft / 2 - 1, Math.max(Math.round(k * Math.SQRT2), k + reach));
      const step = Math.max(1, Math.floor((to - from) / 64));
      for (let j = from; j <= to; j += step) xs.push(power(j));
      return median(xs);
    };
    const kLo = Math.ceil(band.lo / df);
    const kHi = Math.floor(band.hi / df);
    let best = -1;
    let prominence = 0;
    for (let k = kLo; k <= kHi; k++) {
      if (power(k) < power(k - 1) || power(k) < power(k + 1)) continue;
      const floor = around(k);
      const ratio = floor > 0 ? power(k) / floor : 0;
      if (ratio > prominence) {
        best = k;
        prominence = ratio;
      }
    }
    if (best < 0) continue;
    // A wide band holds more bins, so its tallest one stands higher by chance alone.
    const independent = Math.max(2, ((band.hi - band.lo) * band.windowSec) / 1.5);
    bands.push({
      band: band.id,
      mHz: best * df * 1000,
      nT: (2 * Math.sqrt(power(best))) / gain,
      prominence: prominence / Math.log2(independent)
    });
  }
  let strongest: Pulsation | null = null;
  const real = bands.filter(b => b.nT >= MIN_RIPPLE_NT);
  const clear = real.filter(b => b.prominence >= 1);
  for (const b of clear.length > 0 ? clear : real) if (!strongest || b.nT > strongest.nT) strongest = b;
  return { bands, strongest };
}

// ---------------------------------------------------------------------------
// Heart and Earth together
// ---------------------------------------------------------------------------

export const COUPLING_BAND: readonly [number, number] = [0.01, 0.1];
export const SEGMENT_SEC = 256;
const HOP_SEC = SEGMENT_SEC / 2;
export const MIN_COUPLING_SEC = 600;
export const MAX_COUPLING_SEC = 3600;
export const SCRAMBLED_COPIES = 200;

export interface HeartEarthCoupling {
  /** Magnitude-squared coherence averaged over the band, 0 to 1. */
  coherence: number;
  /** Share of the scrambled heart copies with lower coherence, 0 to 1. */
  beatsShare: number;
  copies: number;
  /** Unbroken minutes where real beats and real field overlap. */
  minutes: number;
  startSec: number;
}

export interface BeatPoint {
  /** Beat time, epoch ms. */
  t: number;
  /** Interval that ended at this beat, ms. */
  rr: number;
}

/** Beat intervals read at whole UTC seconds. Null where the nearest beats are more than 5 s apart. */
export function resampleBeats(beats: readonly BeatPoint[], startSec: number, count: number): (number | null)[] {
  const rrs = beats.map(b => b.rr);
  const good = beats.filter((b, i) => {
    if (b.rr < 300 || b.rr > 2000) return false;
    const near = median(rrs.slice(Math.max(0, i - 5), i + 6));
    return Math.abs(b.rr - near) <= 0.25 * near || inSmoothSwing(rrs, i, near);
  });
  const out = new Array<number | null>(count).fill(null);
  let j = 0;
  for (let i = 0; i < count; i++) {
    const t = (startSec + i) * 1000;
    while (j < good.length && good[j].t < t) j++;
    if (j === 0 || j >= good.length) {
      if (j < good.length && good[j].t === t) out[i] = good[j].rr;
      continue;
    }
    const a = good[j - 1];
    const b = good[j];
    if (b.t - a.t > MAX_FILL_SEC * 1000) continue;
    out[i] = a.rr + ((b.rr - a.rr) * (t - a.t)) / (b.t - a.t);
  }
  return out;
}

/** Forward DFT of any length (Bluestein), built on the shared radix-2 FFT. */
function makeDft(n: number): (re: Float64Array, im: Float64Array) => void {
  let m = 1;
  while (m < 2 * n) m *= 2;
  const cos = new Float64Array(n);
  const sin = new Float64Array(n);
  const br = new Float64Array(m);
  const bi = new Float64Array(m);
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * ((i * i) % (2 * n))) / n;
    cos[i] = Math.cos(a);
    sin[i] = Math.sin(a);
    br[i] = br[(m - i) % m] = cos[i];
    bi[i] = bi[(m - i) % m] = sin[i];
  }
  fftRadix2(br, bi);
  const ar = new Float64Array(m);
  const ai = new Float64Array(m);
  return (re, im) => {
    ar.fill(0);
    ai.fill(0);
    for (let i = 0; i < n; i++) {
      ar[i] = re[i] * cos[i] + im[i] * sin[i];
      ai[i] = im[i] * cos[i] - re[i] * sin[i];
    }
    fftRadix2(ar, ai);
    // Multiply, then invert by swapping the real and imaginary parts.
    for (let i = 0; i < m; i++) {
      const r = ar[i] * br[i] - ai[i] * bi[i];
      ar[i] = ar[i] * bi[i] + ai[i] * br[i];
      ai[i] = r;
    }
    fftRadix2(ar, ai);
    for (let i = 0; i < n; i++) {
      const r = ai[i] / m;
      const q = ar[i] / m;
      re[i] = r * cos[i] + q * sin[i];
      im[i] = q * cos[i] - r * sin[i];
    }
  };
}

const WINDOW = Float64Array.from({ length: SEGMENT_SEC }, (_, i) => hann(i, SEGMENT_SEC));
const K_LO = Math.ceil(COUPLING_BAND[0] * SEGMENT_SEC);
const K_HI = Math.floor(COUPLING_BAND[1] * SEGMENT_SEC);
const BINS = K_HI - K_LO + 1;

interface PairSpectra {
  aRe: Float64Array;
  aIm: Float64Array;
  bRe: Float64Array;
  bIm: Float64Array;
}

/** Band spectra of every 256 s segment for two real series at once (segment x bin). */
function segmentSpectra(a: Float64Array, b: Float64Array): PairSpectra {
  const segments = Math.floor((a.length - SEGMENT_SEC) / HOP_SEC) + 1;
  const make = () => new Float64Array(segments * BINS);
  const out: PairSpectra = { aRe: make(), aIm: make(), bRe: make(), bIm: make() };
  for (let s = 0; s < segments; s++) {
    const re = a.slice(s * HOP_SEC, s * HOP_SEC + SEGMENT_SEC);
    const im = b.slice(s * HOP_SEC, s * HOP_SEC + SEGMENT_SEC);
    detrend(re);
    detrend(im);
    for (let i = 0; i < SEGMENT_SEC; i++) {
      re[i] *= WINDOW[i];
      im[i] *= WINDOW[i];
    }
    fftRadix2(re, im);
    for (let k = 0; k < BINS; k++) {
      const p = K_LO + k;
      const q = SEGMENT_SEC - p;
      const o = s * BINS + k;
      out.aRe[o] = (re[p] + re[q]) / 2;
      out.aIm[o] = (im[p] - im[q]) / 2;
      out.bRe[o] = (im[p] + im[q]) / 2;
      out.bIm[o] = (re[q] - re[p]) / 2;
    }
  }
  return out;
}

function bandCoherence(hRe: Float64Array, hIm: Float64Array, eRe: Float64Array, eIm: Float64Array): number {
  let sum = 0;
  for (let k = 0; k < BINS; k++) {
    let cr = 0;
    let ci = 0;
    let hh = 0;
    let ee = 0;
    for (let o = k; o < hRe.length; o += BINS) {
      cr += hRe[o] * eRe[o] + hIm[o] * eIm[o];
      ci += hIm[o] * eRe[o] - hRe[o] * eIm[o];
      hh += hRe[o] * hRe[o] + hIm[o] * hIm[o];
      ee += eRe[o] * eRe[o] + eIm[o] * eIm[o];
    }
    if (hh > 0 && ee > 0) sum += (cr * cr + ci * ci) / (hh * ee);
  }
  return sum / BINS;
}

/**
 * Welch coherence between the heart's beat intervals and the field, both at 1 Hz on the same UTC
 * seconds, tested against 200 copies of the same heart series with its timing scrambled: same
 * rhythms at the same strength, random phases. Null before 10 unbroken minutes of both.
 *
 * A generator, so a caller on the main thread can spread the copies over several frames.
 */
export function* heartEarthCouplingSteps(
  heart: readonly (number | null)[],
  earth: readonly (number | null)[],
  startSec = 0,
  random: () => number = Math.random
): Generator<void, HeartEarthCoupling | null> {
  const h = fillShortGaps(heart, MAX_FILL_SEC);
  const e = fillShortGaps(earth, MAX_FILL_SEC);
  const run = longestSharedRun(h, e);
  if (run.length < MIN_COUPLING_SEC) return null;
  const n = Math.min(run.length, MAX_COUPLING_SEC);
  const from = run.from + run.length - n;
  const hx = Float64Array.from({ length: n }, (_, i) => h[from + i] as number);
  // Differences, not levels: coherence is unchanged and the field's steep slope stops leaking across bins.
  const ex = Float64Array.from({ length: n }, (_, i) => {
    const j = from + Math.max(1, i);
    return (e[j] as number) - (e[j - 1] as number);
  });
  if (isFlat(hx) || isFlat(ex)) return null;
  detrend(hx);

  const live = segmentSpectra(hx, ex);
  const coherence = bandCoherence(live.aRe, live.aIm, live.bRe, live.bIm);

  const dft = makeDft(n);
  const fr = hx.slice();
  const fi = new Float64Array(n);
  dft(fr, fi);
  const half = Math.floor((n - 1) / 2);
  let below = 0;
  for (let c = 0; c < SCRAMBLED_COPIES; c += 2) {
    yield;
    // Two copies per transform: one in the real part, one in the imaginary part.
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let k = 1; k <= half; k++) {
      const mag = Math.hypot(fr[k], fi[k]);
      const p = 2 * Math.PI * random();
      const q = 2 * Math.PI * random();
      const pr = mag * Math.cos(p);
      const pi = mag * Math.sin(p);
      const qr = mag * Math.cos(q);
      const qi = mag * Math.sin(q);
      re[k] = pr - qi;
      im[k] = pi + qr;
      re[n - k] = pr + qi;
      im[n - k] = qr - pi;
    }
    dft(re, im);
    const s = segmentSpectra(re, im);
    if (bandCoherence(s.aRe, s.aIm, live.bRe, live.bIm) < coherence) below++;
    if (bandCoherence(s.bRe, s.bIm, live.bRe, live.bIm) < coherence) below++;
  }
  return {
    coherence,
    beatsShare: below / SCRAMBLED_COPIES,
    copies: SCRAMBLED_COPIES,
    minutes: n / 60,
    startSec: startSec + from
  };
}

/** Runs every step at once. */
export function heartEarthCoupling(...args: Parameters<typeof heartEarthCouplingSteps>): HeartEarthCoupling | null {
  const steps = heartEarthCouplingSteps(...args);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

function isFlat(x: Float64Array): boolean {
  for (let i = 1; i < x.length; i++) if (x[i] !== x[0]) return false;
  return true;
}

/** Longest stretch where both series have a value. The newest wins a tie. */
export function longestSharedRun(
  a: readonly (number | null)[],
  b: readonly (number | null)[]
): { from: number; length: number } {
  const best = { from: 0, length: 0 };
  let from = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i <= n; i++) {
    if (i < n && a[i] !== null && b[i] !== null) continue;
    if (i - from >= best.length && i > from) {
      best.from = from;
      best.length = i - from;
    }
    from = i + 1;
  }
  return best;
}
