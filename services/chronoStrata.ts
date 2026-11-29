// Chrono-Strata: sample-rate-aware Haar multiresolution decomposition of the raw ECG.
//
// For an orthonormal Haar DWT at sample rate fs, detail level j covers roughly
// [fs / 2^(j+1), fs / 2^j] Hz and the final approximation covers [0, fs / 2^(L+1)].
// Levels are grouped into four physiological strata by their centre frequency,
// so labels stay honest whether the stream is the Polar H10 (130 Hz) or the simulator.

export type StratumKey = 'SURFACE' | 'QRS' | 'SLOPE' | 'SLOW';

export const STRATUM_ORDER: StratumKey[] = ['SURFACE', 'QRS', 'SLOPE', 'SLOW'];

export interface EcgPoint {
  i: number; // timestamp (ms)
  v: number; // voltage
}

export interface StrataLevel {
  name: string; // e.g. "D3" or "A5"
  loHz: number;
  hiHz: number;
  stratum: StratumKey;
  coeffs: Float32Array;
  energy: number;
}

export interface StrataFrame {
  fs: number;
  windowSec: number;
  levels: StrataLevel[];
  energy: Record<StratumKey, number>;
  share: Record<StratumKey, number>; // 0..1, NaN-free; SURFACE is 0 when unobservable
  bandHz: Record<StratumKey, [number, number] | null>;
  surfaceObservable: boolean;
  totalRms: number;
  signal: Float32Array; // mean-removed analysis window
}

export type SignalQuality = 'NO_ECG' | 'FLAT' | 'CLEAN' | 'MUSCLE' | 'MOTION';

const SURFACE_MIN_HZ = 20;
const QRS_MIN_HZ = 7;
const SLOPE_MIN_HZ = 2.5;

const classify = (centerHz: number): StratumKey =>
  centerHz >= SURFACE_MIN_HZ ? 'SURFACE' : centerHz >= QRS_MIN_HZ ? 'QRS' : centerHz >= SLOPE_MIN_HZ ? 'SLOPE' : 'SLOW';

/** Sample rate from the timestamp span of the recent buffer (robust to bursty BLE packets). */
export function estimateSampleRate(points: EcgPoint[]): number {
  const n = Math.min(points.length, 520);
  if (n < 8) return 0;
  const start = points.length - n;
  const span = points[points.length - 1].i - points[start].i;
  if (!(span > 0) || !Number.isFinite(span)) return 0;
  return Math.max(20, Math.min(1000, ((n - 1) * 1000) / span));
}

const haarStep = (arr: Float32Array) => {
  const half = arr.length >> 1;
  const a = new Float32Array(half);
  const d = new Float32Array(half);
  for (let k = 0; k < half; k++) {
    const x0 = arr[2 * k];
    const x1 = arr[2 * k + 1];
    a[k] = (x0 + x1) * Math.SQRT1_2;
    d[k] = (x0 - x1) * Math.SQRT1_2;
  }
  return { a, d };
};

const haarInverseStep = (a: Float32Array, d: Float32Array) => {
  const out = new Float32Array(a.length * 2);
  for (let k = 0; k < a.length; k++) {
    out[2 * k] = (a[k] + d[k]) * Math.SQRT1_2;
    out[2 * k + 1] = (a[k] - d[k]) * Math.SQRT1_2;
  }
  return out;
};

const sumSq = (arr: Float32Array) => {
  let s = 0;
  for (let k = 0; k < arr.length; k++) s += arr[k] * arr[k];
  return s;
};

const emptyRecord = (): Record<StratumKey, number> => ({ SURFACE: 0, QRS: 0, SLOPE: 0, SLOW: 0 });

/**
 * Decompose the most recent ~4 s of ECG. Returns null when there is not enough signal.
 */
export function analyzeStrata(points: EcgPoint[], targetSec = 4): StrataFrame | null {
  const fs = estimateSampleRate(points);
  if (!fs) return null;

  // Enough levels that the final approximation sits below ~2.5 Hz.
  let L = 1;
  while (fs / 2 ** (L + 1) > SLOPE_MIN_HZ && L < 8) L++;

  const want = Math.min(points.length, Math.round(fs * targetSec));
  let N = 1;
  while (N * 2 <= want) N *= 2;
  if (N < 2 ** L * 4) return null;

  const raw = points.slice(-N);
  let mean = 0;
  for (let k = 0; k < N; k++) mean += raw[k].v;
  mean /= N;
  const signal = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const v = raw[k].v - mean;
    signal[k] = Number.isFinite(v) ? v : 0;
  }

  const levels: StrataLevel[] = [];
  let approx = signal;
  for (let j = 1; j <= L; j++) {
    const { a, d } = haarStep(approx);
    const lo = fs / 2 ** (j + 1);
    const hi = fs / 2 ** j;
    levels.push({ name: `D${j}`, loHz: lo, hiHz: hi, stratum: classify((lo + hi) / 2), coeffs: d, energy: sumSq(d) });
    approx = a;
  }
  const aHi = fs / 2 ** (L + 1);
  levels.push({ name: `A${L}`, loHz: 0, hiHz: aHi, stratum: 'SLOW', coeffs: approx, energy: sumSq(approx) });

  const energy = emptyRecord();
  const bandHz: Record<StratumKey, [number, number] | null> = { SURFACE: null, QRS: null, SLOPE: null, SLOW: null };
  for (const lv of levels) {
    energy[lv.stratum] += lv.energy;
    const cur = bandHz[lv.stratum];
    bandHz[lv.stratum] = cur ? [Math.min(cur[0], lv.loHz), Math.max(cur[1], lv.hiHz)] : [lv.loHz, lv.hiHz];
  }
  const total = STRATUM_ORDER.reduce((s, k) => s + energy[k], 0);
  const share = emptyRecord();
  if (total > 0) for (const k of STRATUM_ORDER) share[k] = energy[k] / total;

  return {
    fs,
    windowSec: N / fs,
    levels,
    energy,
    share,
    bandHz,
    surfaceObservable: bandHz.SURFACE !== null,
    totalRms: Math.sqrt(total / N),
    signal
  };
}

/** Reconstruct the time-domain contribution of one stratum (all other coefficients zeroed). */
export function reconstructStratum(frame: StrataFrame, key: StratumKey): Float32Array {
  const details = frame.levels.slice(0, -1);
  const approxLv = frame.levels[frame.levels.length - 1];
  let a = approxLv.stratum === key ? approxLv.coeffs : new Float32Array(approxLv.coeffs.length);
  for (let j = details.length - 1; j >= 0; j--) {
    const lv = details[j];
    const d = lv.stratum === key ? lv.coeffs : new Float32Array(lv.coeffs.length);
    a = haarInverseStep(a, d);
  }
  return a;
}

/** Exponential smoothing of shares (tau in seconds, dt in seconds). */
export function smoothShares(
  prev: Record<StratumKey, number> | null,
  next: Record<StratumKey, number>,
  dt: number,
  tau = 4
): Record<StratumKey, number> {
  if (!prev) return { ...next };
  const alpha = 1 - Math.exp(-Math.max(0, dt) / tau);
  const out = emptyRecord();
  for (const k of STRATUM_ORDER) out[k] = prev[k] + alpha * (next[k] - prev[k]);
  return out;
}

/** Signal-quality state from smoothed shares + amplitude. */
export function assessQuality(
  frame: StrataFrame | null,
  shares: Record<StratumKey, number> | null
): SignalQuality {
  if (!frame || !shares) return 'NO_ECG';
  if (!(frame.totalRms > 1e-6)) return 'FLAT';
  if (frame.surfaceObservable && shares.SURFACE > 0.18) return 'MUSCLE';
  if (shares.SLOW > 0.72) return 'MOTION';
  return 'CLEAN';
}

/** EMG contamination index 0..100 (surface share relative to QRS core). */
export function emgIndex(shares: Record<StratumKey, number> | null, observable: boolean): number | null {
  if (!shares || !observable) return null;
  const denom = shares.SURFACE + shares.QRS;
  return denom > 0 ? Math.min(100, (shares.SURFACE / denom) * 100) : 0;
}

export const formatHz = (band: [number, number] | null) => {
  if (!band) return 'n/a';
  const f = (x: number) => (x >= 10 ? x.toFixed(0) : x.toFixed(1));
  return band[0] <= 0 ? `0–${f(band[1])} Hz` : `${f(band[0])}–${f(band[1])} Hz`;
};
