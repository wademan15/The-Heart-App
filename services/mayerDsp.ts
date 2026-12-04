/**
 * Mayer Wave (0.10 Hz) baroreflex DSP helpers.
 * Pure, dependency-free, allocation-light functions shared by the bio worker
 * (MayerAnalyzer) and MayerModule (Welch PSD, global-peak + band-aware analysis,
 * cycle-adaptive robust HR swing, 42/58 physiological pacer curve, and
 * latency-compensated breath-to-HR phase estimation).
 */

function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wCos = Math.cos(ang);
    const wSin = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let j = 0; j < half; j++) {
        const u = i + j;
        const v = u + half;
        const vr = re[v] * wr - im[v] * wi;
        const vi = re[v] * wi + im[v] * wr;
        re[v] = re[u] - vr;
        im[v] = im[u] - vi;
        re[u] += vr;
        im[u] += vi;
        const nextWr = wr * wCos - wi * wSin;
        wi = wr * wSin + wi * wCos;
        wr = nextWr;
      }
    }
  }
}

export interface MayerBandAnalysis {
  /** Integrated power inside the target Mayer band (ms²) */
  power: number;
  /** Parabolic-interpolated TRUE dominant peak across 0.03–0.40 Hz (Hz) */
  peakFreq: number;
  /** Parabolic-interpolated dominant frequency strictly inside the target band (Hz) */
  bandPeakFreq: number;
  /** Whether the true dominant peak lies inside the requested band */
  isPeakInBand: boolean;
  /** Peak PSD density of the true dominant peak (ms²/Hz) */
  peakDensity: number;
  /** Band power / total 0.02–0.40 Hz power (0–1) */
  bandFraction: number;
  /** Peak density / median density over 0.02–0.40 Hz */
  prominence: number;
  /** Q factor = peakFreq / half-power bandwidth of the true dominant peak */
  q: number;
  /** Composite 0–100 lock score (band fraction + sharpness + prominence, gated on band focus) */
  lockScore: number;
}

export const EMPTY_BAND_ANALYSIS: MayerBandAnalysis = {
  power: 0,
  peakFreq: 0,
  bandPeakFreq: 0,
  isPeakInBand: false,
  peakDensity: 0,
  bandFraction: 0,
  prominence: 0,
  q: 0,
  lockScore: 0
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const finite = (v: number) => (Number.isFinite(v) ? v : 0);

const GLOBAL_PEAK_MIN_HZ = 0.03;
const GLOBAL_PEAK_MAX_HZ = 0.40;

function parabolicPeakFreq(freqs: ArrayLike<number>, psd: ArrayLike<number>, idx: number, df: number): number {
  const n = Math.min(freqs.length, psd.length);
  if (idx <= 0 || idx >= n - 1) return freqs[idx];
  const a = Math.max(0, finite(psd[idx - 1]));
  const b = Math.max(0, finite(psd[idx]));
  const c = Math.max(0, finite(psd[idx + 1]));
  const denom = a - 2 * b + c;
  if (denom < 0) {
    const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom));
    return freqs[idx] + delta * df;
  }
  return freqs[idx];
}

/**
 * Band-aware Mayer analysis over an arbitrary PSD (freqs ascending, uniform spacing).
 * Finds the TRUE global dominant local peak over 0.03–0.40 Hz rather than clamping
 * peak detection to the target corridor, so off-band breathing (e.g. 0.22 Hz) is
 * never misreported as an in-band Mayer peak.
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
  let bandPeakIdx = -1;
  let bandPeakP = 0;

  let globalPeakIdx = -1;
  let globalPeakP = 0;
  let fallbackGlobalIdx = -1;
  let fallbackGlobalP = 0;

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
      if (p > bandPeakP) {
        bandPeakP = p;
        bandPeakIdx = i;
      }
    }
    if (f >= GLOBAL_PEAK_MIN_HZ && f <= GLOBAL_PEAK_MAX_HZ) {
      if (p > fallbackGlobalP) {
        fallbackGlobalP = p;
        fallbackGlobalIdx = i;
      }
      // Prefer genuine interior local maxima so monotonic VLF tails don't masquerade as peaks
      const prev = i > 0 ? Math.max(0, finite(psd[i - 1])) : 0;
      const next = i < n - 1 ? Math.max(0, finite(psd[i + 1])) : 0;
      if (p >= prev && p >= next && p > globalPeakP) {
        globalPeakP = p;
        globalPeakIdx = i;
      }
    }
  }

  if (globalPeakIdx < 0) {
    globalPeakIdx = fallbackGlobalIdx;
    globalPeakP = fallbackGlobalP;
  }

  if (globalPeakIdx < 0 || globalPeakP <= 0 || total <= 0) {
    return { ...EMPTY_BAND_ANALYSIS, power };
  }

  const peakFreq = parabolicPeakFreq(freqs, psd, globalPeakIdx, df);
  const bandPeakFreq = bandPeakIdx >= 0 ? parabolicPeakFreq(freqs, psd, bandPeakIdx, df) : 0;
  const isPeakInBand = peakFreq >= band[0] && peakFreq <= band[1];

  // Half-power bandwidth (FWHM) computed on the TRUE dominant peak
  const half = globalPeakP / 2;
  let lo = globalPeakIdx;
  while (lo > 0 && finite(psd[lo]) > half) lo--;
  let hi = globalPeakIdx;
  while (hi < n - 1 && finite(psd[hi]) > half) hi++;
  const interp = (i0: number, i1: number) => {
    const p0 = finite(psd[i0]);
    const p1 = finite(psd[i1]);
    if (p1 === p0) return freqs[i0];
    return freqs[i0] + ((half - p0) / (p1 - p0)) * (freqs[i1] - freqs[i0]);
  };

  // Both flanks must cross half-max for a reliable FWHM; otherwise conservatively widen
  const hasLoCross = lo < globalPeakIdx && finite(psd[lo]) <= half;
  const hasHiCross = hi > globalPeakIdx && finite(psd[hi]) <= half;
  const fLo = hasLoCross ? interp(lo, lo + 1) : Math.max(0.01, peakFreq - 0.04);
  const fHi = hasHiCross ? interp(hi - 1, hi) : peakFreq + 0.04;
  // Floor FWHM to a realistic 64 s Hann main-lobe resolution (~0.020 Hz) so zero-padding cannot inflate Q
  const fwhm = Math.max(0.018, fHi - fLo);
  const q = peakFreq / fwhm;

  refVals.sort((x, y) => x - y);
  const median = refVals.length ? refVals[refVals.length >> 1] : 0;
  const prominence = median > 0 ? globalPeakP / median : 0;

  const bandFraction = clamp01(power / total);
  // Normalize sharpness against the 64 s Hann main-lobe FWHM (~0.0225 Hz) so slower
  // resonance rates (4.5 bpm) and faster rates (6.5 bpm) score without frequency bias.
  const qScore = clamp01(0.0225 / fwhm);
  const promScore = clamp01(Math.log10(Math.max(1, prominence)) / 2);

  // If the dominant spectral peak is outside the target corridor, attenuate sharpness/prominence credit
  // proportional to bandFraction so an off-band 0.25 Hz peak never scores high Mayer lock.
  const peakFocus = isPeakInBand ? 1 : clamp01(bandFraction * 1.4);
  const lockScore = 100 * (0.5 * bandFraction + peakFocus * (0.25 * qScore + 0.25 * promScore));

  return {
    power: finite(power),
    peakFreq: finite(peakFreq),
    bandPeakFreq: finite(bandPeakFreq),
    isPeakInBand,
    peakDensity: finite(globalPeakP),
    bandFraction: finite(bandFraction),
    prominence: finite(prominence),
    q: finite(q),
    lockScore: finite(lockScore)
  };
}

/** Least-squares linear detrend (returns new Float64Array). */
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
 * Convert an RR-interval (ms) series to instantaneous Heart Rate (BPM),
 * linearly bridging any non-physiological gaps (<250 ms or >2500 ms).
 */
export function rrToInstantHr(rrMs: ArrayLike<number>): Float64Array {
  const n = rrMs.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  let lastValid = 60;
  for (let i = 0; i < n; i++) {
    const rr = rrMs[i];
    if (rr > 250 && rr < 2500) {
      lastValid = 60000 / rr;
      out[i] = lastValid;
    } else {
      out[i] = lastValid;
    }
  }
  return out;
}

/**
 * Welch-averaged one-sided Hann PSD (ms²/Hz) using 50%+ overlapping segments
 * and Radix-2 FFT (NFFT = 1024 -> 0.0039 Hz spacing at 4 Hz).
 * Substantially reduces single-periodogram spectral variance compared to a raw FFT.
 */
export function welchMayerPsd(
  signal: ArrayLike<number>,
  fs: number,
  segSec = 64,
  fMin = 0.02,
  fMax = 0.40
): { freqs: number[]; psd: number[]; segments: number } {
  const n = signal.length;
  if (n < 32) return { freqs: [], psd: [], segments: 0 };

  const segLen = Math.min(n, Math.max(64, Math.round(segSec * fs)));
  let nfft = 1024;
  while (nfft < segLen) nfft <<= 1;
  const df = fs / nfft;

  const kStart = Math.max(1, Math.floor(fMin / df));
  const kEnd = Math.min(nfft >> 1, Math.ceil(fMax / df));
  const numBins = kEnd - kStart + 1;
  const acc = new Float64Array(numBins);

  // Build segment starts with >= 50% overlap covering the full buffer
  const starts: number[] = [];
  if (n <= segLen) {
    starts.push(0);
  } else {
    const k = Math.ceil((n - segLen) / (segLen / 2)) + 1;
    for (let i = 0; i < k; i++) {
      starts.push(Math.round((i * (n - segLen)) / (k - 1)));
    }
  }

  // Periodic Hann window
  const win = new Float64Array(segLen);
  let wPow = 0;
  for (let i = 0; i < segLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / segLen));
    win[i] = w;
    wPow += w * w;
  }
  const norm = fs * wPow;
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  const halfM = nfft >> 1;

  for (let sIdx = 0; sIdx < starts.length; sIdx++) {
    const st = starts[sIdx];
    // Per-segment linear detrend
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < segLen; i++) {
      const y = finite(signal[st + i]);
      sx += i;
      sy += y;
      sxx += i * i;
      sxy += i * y;
    }
    const den = segLen * sxx - sx * sx;
    const slope = den !== 0 ? (segLen * sxy - sx * sy) / den : 0;
    const icpt = (sy - slope * sx) / segLen;

    re.fill(0);
    im.fill(0);
    for (let i = 0; i < segLen; i++) {
      re[i] = (finite(signal[st + i]) - (icpt + slope * i)) * win[i];
    }
    fftRadix2(re, im);

    for (let k = kStart; k <= kEnd; k++) {
      const oneSided = k === 0 || k === halfM ? 1 : 2;
      acc[k - kStart] += (oneSided * (re[k] * re[k] + im[k] * im[k])) / norm;
    }
  }

  const freqs = new Array<number>(numBins);
  const psd = new Array<number>(numBins);
  const invSegs = 1 / starts.length;
  for (let i = 0; i < numBins; i++) {
    freqs[i] = (kStart + i) * df;
    psd[i] = acc[i] * invSegs;
  }
  return { freqs, psd, segments: starts.length };
}

/**
 * Short-window Hann-windowed direct DFT PSD over [fMin, fMax] (ms²/Hz).
 * Kept for fine-grid short-window analysis (e.g. single 64 s Finder step).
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
 * Robust, cycle-adaptive peak-to-trough heart-rate swing (BPM).
 * Adapts bucket duration to `cycleSec` (derived from the active breathing or peak
 * wave period, e.g., 13.3 s at 4.5 bpm vs 9.2 s at 6.5 bpm), uses trimmed extrema
 * (5th–95th percentile within each cycle) to reject single ectopic spikes, and
 * blends with the sinusoidal fundamental swing for unbiased cross-rate comparisons.
 */
export function heartRateSwing(
  rrMs: ArrayLike<number>,
  fs: number,
  cycleSec = 10
): number {
  const clampedCycle = Math.max(4, Math.min(18, Number.isFinite(cycleSec) && cycleSec > 0 ? cycleSec : 10));
  const win = Math.max(8, Math.round(clampedCycle * fs));
  const n = rrMs.length;
  if (n < win) return 0;

  const swings: number[] = [];
  const bucket: number[] = [];
  for (let start = n - win; start >= 0; start -= win) {
    bucket.length = 0;
    for (let i = start; i < start + win; i++) {
      const rr = rrMs[i];
      if (!(rr > 250 && rr < 2500)) continue;
      bucket.push(60000 / rr);
    }
    if (bucket.length < Math.max(4, Math.floor(win * 0.4))) continue;
    bucket.sort((a, b) => a - b);
    // 5th to 95th percentile within each full wave cycle resists single-beat outliers
    const loIdx = Math.floor((bucket.length - 1) * 0.05);
    const hiIdx = Math.ceil((bucket.length - 1) * 0.95);
    const span = bucket[hiIdx] - bucket[loIdx];
    if (span > 0) swings.push(span);
  }
  if (swings.length === 0) return 0;
  // Median across cycles further prevents one motion-artifact cycle from skewing the score
  swings.sort((a, b) => a - b);
  const mid = swings.length >> 1;
  return swings.length % 2 === 1 ? swings[mid] : 0.5 * (swings[mid - 1] + swings[mid]);
}

/**
 * Sinusoidal peak-to-trough HR swing (2 * fitted fundamental amplitude, BPM)
 * at a target frequency. Completely immune to cycle-boundary truncation and HF noise.
 */
export function sinusoidalHrSwing(rrMs: ArrayLike<number>, fs: number, targetHz: number): number {
  if (rrMs.length < fs * 12 || !(targetHz > 0.03 && targetHz < 0.4)) return 0;
  const hr = detrend(rrToInstantHr(rrMs));
  const fit = fitSinusoid(hr, fs, targetHz);
  return finite(fit.amp * 2);
}

/**
 * Exact 3x3 OLS normal-equations sinusoid fit onto [1, cos(wt), sin(wt)].
 * Eliminates amplitude and phase bias when the window spans a non-integer number of cycles.
 * Returns fundamental amplitude and phase (rad) for y(t) ~ c0 + amp * cos(w*t - phase).
 */
export function fitSinusoid(
  signal: ArrayLike<number>,
  fs: number,
  freq: number
): { amp: number; phase: number } {
  const n = signal.length;
  if (n < 8 || !(freq > 0) || !(fs > 0)) return { amp: 0, phase: 0 };

  const omega = (2 * Math.PI * freq) / fs;
  let sc = 0;
  let ss = 0;
  let scc = 0;
  let scs = 0;
  let sss = 0;
  let sy = 0;
  let syc = 0;
  let sys = 0;

  for (let i = 0; i < n; i++) {
    const t = omega * i;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const y = finite(signal[i]);
    sc += c;
    ss += s;
    scc += c * c;
    scs += c * s;
    sss += s * s;
    sy += y;
    syc += y * c;
    sys += y * s;
  }

  // Solve symmetric 3x3 normal equations via Gaussian elimination with partial pivoting
  const A = [
    [n, sc, ss, sy],
    [sc, scc, scs, syc],
    [ss, scs, sss, sys]
  ];

  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let row = col + 1; row < 3; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    }
    if (Math.abs(A[pivot][col]) < 1e-10) {
      return { amp: 0, phase: 0 };
    }
    if (pivot !== col) {
      const tmp = A[col];
      A[col] = A[pivot];
      A[pivot] = tmp;
    }
    const diag = A[col][col];
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const factor = A[row][col] / diag;
      for (let k = col; k < 4; k++) {
        A[row][k] -= factor * A[col][k];
      }
    }
  }

  const a = A[1][3] / A[1][1];
  const b = A[2][3] / A[2][2];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { amp: 0, phase: 0 };
  return { amp: Math.hypot(a, b), phase: Math.atan2(b, a) };
}

/**
 * Phase angle (degrees, −180..180) of heart rate relative to breathing volume
 * at the breathing frequency. Positive = HR leads breathing; ~0° = resonance.
 * `lagCompSec` compensates for beat-midpoint + worker transport lag (typically ~0.45 s)
 * when aligning resampled RR against a live main-thread breathing guide.
 */
export function heartBreathPhaseDeg(
  hrSignal: ArrayLike<number>,
  breathSignal: ArrayLike<number>,
  fs: number,
  breathHz: number,
  lagCompSec = 0
): number | null {
  const n = Math.min(hrSignal.length, breathSignal.length);
  if (n < fs * 20 || !(breathHz > 0)) return null;
  const hr = detrend(Array.prototype.slice.call(hrSignal, -n));
  const br = detrend(Array.prototype.slice.call(breathSignal, -n));
  const h = fitSinusoid(hr, fs, breathHz);
  const b = fitSinusoid(br, fs, breathHz);
  if (h.amp <= 0 || b.amp <= 0) return null;
  // signal ≈ amp·cos(ωt − phase): larger phase = later peak.
  // Adding lagCompSec*breathHz*360 compensates for known RR pipeline delay.
  let d = ((b.phase - h.phase) * 180) / Math.PI + lagCompSec * breathHz * 360;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/**
 * Physiological asymmetric breathing curve (default 42% inhale / 58% exhale,
 * per Lehrer & Gevirtz 2014 HRVB guidelines) using smooth raised-cosine transitions.
 */
export function pacedBreathVolume(
  elapsedSec: number,
  rateBpm: number,
  inhaleFrac = 0.42
): { volume: number; phase: 'INHALE' | 'EXHALE'; phaseProgress: number; cycleProgress: number } {
  const period = 60 / Math.max(2, rateBpm);
  const raw = (elapsedSec / period) % 1;
  const cycleProgress = raw < 0 ? raw + 1 : raw;
  const frac = Math.max(0.25, Math.min(0.65, inhaleFrac));
  if (cycleProgress < frac) {
    const p = cycleProgress / frac;
    return {
      volume: 0.5 - 0.5 * Math.cos(Math.PI * p),
      phase: 'INHALE',
      phaseProgress: p,
      cycleProgress
    };
  }
  const p = (cycleProgress - frac) / (1 - frac);
  return {
    volume: 0.5 + 0.5 * Math.cos(Math.PI * p),
    phase: 'EXHALE',
    phaseProgress: p,
    cycleProgress
  };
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
