/**
 * Mayer Wave (0.10 Hz) baroreflex DSP helpers.
 * Pure, allocation-light functions shared by the bio worker (MayerAnalyzer)
 * and MayerModule (band-aware analysis, short-window spectra, HR swing,
 * breath-to-HR phase estimation).
 */

export interface MayerBandAnalysis {
  /** Integrated power inside the band (ms²) */
  power: number;
  /** Parabolic-interpolated dominant frequency inside the band (Hz) */
  peakFreq: number;
  /** Peak PSD density (ms²/Hz) */
  peakDensity: number;
  /** Band power / total 0.02–0.40 Hz power (0–1) */
  bandFraction: number;
  /** Peak density / median density over 0.02–0.40 Hz */
  prominence: number;
  /** Q factor = peakFreq / half-power bandwidth */
  q: number;
  /** Composite 0–100 lock score (band fraction + sharpness + prominence) */
  lockScore: number;
}

export const EMPTY_BAND_ANALYSIS: MayerBandAnalysis = {
  power: 0,
  peakFreq: 0,
  peakDensity: 0,
  bandFraction: 0,
  prominence: 0,
  q: 0,
  lockScore: 0
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const finite = (v: number) => (Number.isFinite(v) ? v : 0);

/**
 * Band-aware Mayer analysis over an arbitrary PSD (freqs ascending, uniform spacing).
 */
export function analyzeMayerBand(
  freqs: ArrayLike<number>,
  psd: ArrayLike<number>,
  band: [number, number]
): MayerBandAnalysis {
  const n = Math.min(freqs.length, psd.length);
  if (n < 4) return EMPTY_BAND_ANALYSIS;
  const df = freqs[1] - freqs[0];
  if (!(df > 0)) return EMPTY_BAND_ANALYSIS;

  let total = 0;
  let power = 0;
  let peakIdx = -1;
  let peakP = 0;
  const refVals: number[] = [];

  for (let i = 0; i < n; i++) {
    const f = freqs[i];
    const p = Math.max(0, finite(psd[i]));
    if (f >= 0.02 && f <= 0.4) {
      total += p * df;
      refVals.push(p);
    }
    if (f >= band[0] && f <= band[1]) {
      power += p * df;
      if (p > peakP) {
        peakP = p;
        peakIdx = i;
      }
    }
  }

  if (peakIdx < 0 || peakP <= 0 || total <= 0) {
    return { ...EMPTY_BAND_ANALYSIS, power };
  }

  // Parabolic interpolation of the peak bin
  let peakFreq = freqs[peakIdx];
  if (peakIdx > 0 && peakIdx < n - 1) {
    const a = Math.max(0, psd[peakIdx - 1]);
    const b = peakP;
    const c = Math.max(0, psd[peakIdx + 1]);
    const denom = a - 2 * b + c;
    if (denom < 0) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom));
      peakFreq = freqs[peakIdx] + delta * df;
    }
  }

  // Half-power bandwidth (linear interpolation on each flank)
  const half = peakP / 2;
  let lo = peakIdx;
  while (lo > 0 && psd[lo] > half) lo--;
  let hi = peakIdx;
  while (hi < n - 1 && psd[hi] > half) hi++;
  const interp = (i0: number, i1: number) => {
    const p0 = psd[i0];
    const p1 = psd[i1];
    if (p1 === p0) return freqs[i0];
    return freqs[i0] + ((half - p0) / (p1 - p0)) * (freqs[i1] - freqs[i0]);
  };
  const fLo = lo < peakIdx ? interp(lo, lo + 1) : freqs[peakIdx] - df / 2;
  const fHi = hi > peakIdx ? interp(hi - 1, hi) : freqs[peakIdx] + df / 2;
  const fwhm = Math.max(df / 2, fHi - fLo);
  const q = peakFreq / fwhm;

  refVals.sort((x, y) => x - y);
  const median = refVals.length ? refVals[refVals.length >> 1] : 0;
  const prominence = median > 0 ? peakP / median : 0;

  const bandFraction = clamp01(power / total);
  const qScore = clamp01(q / 8);
  const promScore = clamp01(Math.log10(Math.max(1, prominence)) / 2);
  const lockScore = 100 * (0.5 * bandFraction + 0.25 * qScore + 0.25 * promScore);

  return {
    power: finite(power),
    peakFreq: finite(peakFreq),
    peakDensity: finite(peakP),
    bandFraction: finite(bandFraction),
    prominence: finite(prominence),
    q: finite(q),
    lockScore: finite(lockScore)
  };
}

/** Least-squares linear detrend (returns new array). */
export function detrend(signal: ArrayLike<number>): Float64Array {
  const n = signal.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const y = finite(signal[i]);
    sx += i;
    sy += y;
    sxx += i * i;
    sxy += i * y;
  }
  const denom = n * sxx - sx * sx;
  const slope = denom !== 0 ? (n * sxy - sx * sy) / denom : 0;
  const icpt = (sy - slope * sx) / n;
  for (let i = 0; i < n; i++) out[i] = finite(signal[i]) - (icpt + slope * i);
  return out;
}

/**
 * Short-window Hann-windowed direct DFT PSD over [fMin, fMax] (ms²/Hz).
 * Direct evaluation keeps fine frequency spacing without zero-pad FFT buffers.
 */
export function shortWindowPsd(
  signal: ArrayLike<number>,
  fs: number,
  fMin = 0.02,
  fMax = 0.35,
  df = 0.0025
): { freqs: number[]; psd: number[] } {
  const n = signal.length;
  if (n < 32) return { freqs: [], psd: [] };
  const x = detrend(signal);
  let wPow = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    x[i] *= w;
    wPow += w * w;
  }
  const norm = fs * wPow;
  const freqs: number[] = [];
  const psd: number[] = [];
  for (let f = fMin; f <= fMax + 1e-9; f += df) {
    const omega = (2 * Math.PI * f) / fs;
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      re += x[i] * Math.cos(omega * i);
      im -= x[i] * Math.sin(omega * i);
    }
    freqs.push(f);
    psd.push((2 * (re * re + im * im)) / norm);
  }
  return { freqs, psd };
}

/**
 * Mean peak-to-trough heart-rate swing (BPM) over consecutive windows
 * of `cycleSec` seconds within an RR (ms) series sampled at fs.
 */
export function heartRateSwing(rrMs: ArrayLike<number>, fs: number, cycleSec = 10): number {
  const win = Math.max(4, Math.round(cycleSec * fs));
  const n = rrMs.length;
  if (n < win) return 0;
  let sum = 0;
  let count = 0;
  for (let start = n - win; start >= 0; start -= win) {
    let mx = -Infinity;
    let mn = Infinity;
    for (let i = start; i < start + win; i++) {
      const rr = rrMs[i];
      if (!(rr > 250 && rr < 2500)) continue;
      const hr = 60000 / rr;
      if (hr > mx) mx = hr;
      if (hr < mn) mn = hr;
    }
    if (mx > mn) {
      sum += mx - mn;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

/** Projects a signal onto a fixed-frequency sinusoid: returns amplitude & phase (rad). */
export function fitSinusoid(
  signal: ArrayLike<number>,
  fs: number,
  freq: number
): { amp: number; phase: number } {
  const n = signal.length;
  if (n < 8 || !(freq > 0)) return { amp: 0, phase: 0 };
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * freq * i) / fs;
    a += signal[i] * Math.cos(t);
    b += signal[i] * Math.sin(t);
  }
  a = (2 * a) / n;
  b = (2 * b) / n;
  return { amp: Math.sqrt(a * a + b * b), phase: Math.atan2(b, a) };
}

/**
 * Phase angle (degrees, −180..180) of heart rate relative to breathing volume
 * at the breathing frequency. Positive = HR leads breathing.
 * Both inputs must share sample rate and time alignment.
 */
export function heartBreathPhaseDeg(
  hrSignal: ArrayLike<number>,
  breathSignal: ArrayLike<number>,
  fs: number,
  breathHz: number
): number | null {
  const n = Math.min(hrSignal.length, breathSignal.length);
  if (n < fs * 20 || !(breathHz > 0)) return null;
  const hr = detrend(Array.prototype.slice.call(hrSignal, -n));
  const br = detrend(Array.prototype.slice.call(breathSignal, -n));
  const h = fitSinusoid(hr, fs, breathHz);
  const b = fitSinusoid(br, fs, breathHz);
  if (h.amp <= 0 || b.amp <= 0) return null;
  // signal ≈ amp·cos(ωt − phase): a larger phase means a later peak.
  let d = ((b.phase - h.phase) * 180) / Math.PI;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/** Estimate breathing rate (breaths/min) from a lung-volume proxy via upward mean crossings. */
export function estimateBreathRate(signal: ArrayLike<number>, fs: number): number {
  const n = signal.length;
  if (n < fs * 15) return 0;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += signal[i];
  mean /= n;
  const crossings: number[] = [];
  for (let i = 1; i < n; i++) {
    if (signal[i - 1] < mean && signal[i] >= mean) crossings.push(i);
  }
  if (crossings.length < 2) return 0;
  const periodSamples = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
  return periodSamples > 0 ? (60 * fs) / periodSamples : 0;
}
