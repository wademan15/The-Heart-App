/**
 * Pillar 1: Non-Stationary Wave Mechanics & Ridge Tracking
 *
 * Pure, dependency-free TypeScript DSP engines implementing:
 *  1. Analytic signal construction via FFT Hilbert transform: z(t) = x(t) + j H{x(t)}
 *  2. Modified B-Distribution (MBD) with lag-independent kernel G_beta(t) = cosh^(-2*beta)(t) / norm,
 *     beta in [0.01, 0.02], lag window N/4+1 (or 3N/4+1), suppressing Wigner-Ville cross-terms
 *  3. 10-Connected Component Linking (CPL) ridge extraction with 1st/2nd frequency derivative
 *     peak detection, adaptive energy threshold mu, Time-Frequency Peak Filtering (TFPF) when
 *     SNR <= 0 dB, strict 10-connected directional neighborhood linking, min-duration pruning,
 *     and VLF (< 0.04 Hz) exclusion (Dong et al., IEEE ISSPA 2012)
 *  4. Exact Dong et al. (2012) ground-truth non-stationary chirp benchmark synthesizer
 *  5. Cerutti-Bianchi-Mainardi Recursive Time-Variant Autoregressive (TV-AR) complex z-plane
 *     pole tracker with exponential forgetting factor w and beat-to-beat radial migration
 *  6. Baselli bivariate ARX / cross-spectral squared-coherence respiratory decomposition
 *     S_{t/r}(f) = K^2_{tr}(f) S_{tt}(f) and S_{t/wt}(f) = [1 - K^2_{tr}(f)] S_{tt}(f)
 *  7. DeBoer-Karemaker-Saul closed-loop Mayer delay model & early-expiration baroreflex gating
 */

import type {
  ArxRespSplitMetrics,
  MbdCplMetrics,
  MbdRidgePoint,
  TvArPole,
  TvArPoleMetrics
} from '../types';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place radix-2 Cooley-Tukey FFT. */
export function fftComplex(re: Float64Array, im: Float64Array, inverse = false): void {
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
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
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
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/** Linear detrend of a real signal. */
export function linearDetrend(x: ArrayLike<number>): Float64Array {
  const n = x.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const y = Number.isFinite(x[i]) ? x[i] : 0;
    sx += i;
    sy += y;
    sxx += i * i;
    sxy += i * y;
  }
  const den = n * sxx - sx * sx;
  const slope = den !== 0 ? (n * sxy - sx * sy) / den : 0;
  const icpt = (sy - slope * sx) / n;
  for (let i = 0; i < n; i++) {
    const y = Number.isFinite(x[i]) ? x[i] : 0;
    out[i] = y - (icpt + slope * i);
  }
  return out;
}

/**
 * Resample beat-to-beat RR tachogram (ms) onto a uniform time grid at `fs` Hz
 * using cubic Hermite interpolation (preserving pulse-interval dynamics).
 */
export function resampleRrUniform(
  rrMs: ArrayLike<number>,
  fs = 2,
  maxSec = 150
): { signal: Float64Array; timesSec: Float64Array; durationSec: number } {
  const n = rrMs.length;
  if (n < 8) {
    return { signal: new Float64Array(0), timesSec: new Float64Array(0), durationSec: 0 };
  }
  const beatT = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const r = clamp(Number.isFinite(rrMs[i]) ? rrMs[i] : 850, 280, 2200);
    acc += r / 1000;
    beatT[i] = acc;
  }
  const totalSec = acc;
  const startSec = Math.max(beatT[0], totalSec - maxSec);
  const spanSec = Math.max(0, totalSec - startSec);
  const numSamples = Math.floor(spanSec * fs);
  if (numSamples < 32) {
    return { signal: new Float64Array(0), timesSec: new Float64Array(0), durationSec: spanSec };
  }

  const out = new Float64Array(numSamples);
  const times = new Float64Array(numSamples);
  let idx = 0;
  for (let i = 0; i < numSamples; i++) {
    const t = startSec + i / fs;
    times[i] = t - startSec;
    while (idx < n - 2 && beatT[idx + 1] < t) idx++;
    const t0 = beatT[idx];
    const t1 = beatT[idx + 1];
    const dt = Math.max(1e-6, t1 - t0);
    const u = clamp((t - t0) / dt, 0, 1);
    const y0 = rrMs[Math.max(0, idx - 1)];
    const y1 = rrMs[idx];
    const y2 = rrMs[idx + 1];
    const y3 = rrMs[Math.min(n - 1, idx + 2)];
    // Catmull-Rom cubic Hermite interpolation
    const m1 = 0.5 * (y2 - y0);
    const m2 = 0.5 * (y3 - y1);
    const u2 = u * u;
    const u3 = u2 * u;
    out[i] =
      (2 * u3 - 3 * u2 + 1) * y1 +
      (u3 - 2 * u2 + u) * m1 +
      (-2 * u3 + 3 * u2) * y2 +
      (u3 - u2) * m2;
  }
  return { signal: out, timesSec: times, durationSec: spanSec };
}

/**
 * 1. Analytic Associate Construction via FFT Hilbert Transform:
 *    z(t) = x(t) + j H{x(t)}
 * Eliminates negative-frequency spectral energy prior to quadratic mapping.
 */
export function hilbertAnalytic(x: ArrayLike<number>): { re: Float64Array; im: Float64Array } {
  const n = x.length;
  const nfft = nextPow2(n);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < n; i++) re[i] = x[i];

  fftComplex(re, im, false);
  const half = nfft >> 1;
  // DC (k=0) and Nyquist (k=half) unchanged; positive freqs *2; negative freqs = 0
  for (let k = 1; k < half; k++) {
    re[k] *= 2;
    im[k] *= 2;
  }
  for (let k = half + 1; k < nfft; k++) {
    re[k] = 0;
    im[k] = 0;
  }
  fftComplex(re, im, true);

  return {
    re: re.subarray(0, n),
    im: im.subarray(0, n)
  };
}

/**
 * High-pass filter removing VLF (< 0.04 Hz) prior to MBD + CPL ridge tracking
 * (Dong et al. keep VLF out of TFD ridge tracking since proximity to 0 Hz puts
 * natural variation within TFD estimation error).
 */
function removeVlfZeroPhase(x: Float64Array, fs: number, cutoffHz = 0.04): Float64Array {
  const n = x.length;
  const nfft = nextPow2(n * 2);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < n; i++) re[i] = x[i];
  fftComplex(re, im, false);
  const df = fs / nfft;
  for (let k = 0; k < nfft; k++) {
    const f = k <= nfft / 2 ? k * df : (nfft - k) * df;
    // Smooth raised-cosine high-pass transition across [0.032, 0.044] Hz
    let gain = 1;
    if (f <= cutoffHz * 0.8) gain = 0;
    else if (f < cutoffHz * 1.1) {
      const u = (f - cutoffHz * 0.8) / (cutoffHz * 0.3);
      gain = 0.5 * (1 - Math.cos(Math.PI * u));
    }
    re[k] *= gain;
    im[k] *= gain;
  }
  fftComplex(re, im, true);
  return re.slice(0, n);
}

/**
 * Time-Frequency Peak Filtering (TFPF) pre-denoiser activated when SNR <= 0 dB.
 * Encodes signal as instantaneous frequency of a unit-amplitude FM signal and
 * extracts smoothed IF via local phase differentiation.
 */
function applyTfpfPreFilter(x: Float64Array, fs: number, winLen = 5): Float64Array {
  const n = x.length;
  if (n < winLen * 2) return x;
  let maxAbs = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(x[i]);
    if (a > maxAbs) maxAbs = a;
  }
  // Scale x into normalized modulation index mu in [-0.15, 0.15] cycles/sample
  const mu = 0.15 / maxAbs;
  const phase = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += 2 * Math.PI * (0.25 + mu * x[i]);
    phase[i] = acc;
  }
  const half = Math.floor(winLen / 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let reSum = 0;
    let imSum = 0;
    const lo = Math.max(1, i - half);
    const hi = Math.min(n - 1, i + half);
    for (let k = lo; k <= hi; k++) {
      const dphi = phase[k] - phase[k - 1];
      reSum += Math.cos(dphi);
      imSum += Math.sin(dphi);
    }
    const estOmega = Math.atan2(imSum, reSum);
    const estFreq = estOmega / (2 * Math.PI);
    out[i] = (estFreq - 0.25) / mu;
  }
  return out;
}

/** Estimate broadband SNR (dB) comparing LF+HF band power against >0.45 Hz floor. */
function estimateSignalSnrDb(x: Float64Array, fs: number): number {
  const n = x.length;
  const nfft = nextPow2(n);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    re[i] = x[i] * w;
  }
  fftComplex(re, im, false);
  const df = fs / nfft;
  const half = nfft >> 1;
  let sigSum = 0;
  let sigCnt = 0;
  let noiseSum = 0;
  let noiseCnt = 0;
  for (let k = 1; k <= half; k++) {
    const f = k * df;
    const p = re[k] * re[k] + im[k] * im[k];
    if (f >= 0.04 && f <= 0.4) {
      sigSum += p;
      sigCnt++;
    } else if (f > 0.45 && f <= Math.min(0.95, fs * 0.48)) {
      noiseSum += p;
      noiseCnt++;
    }
  }
  if (sigCnt === 0 || noiseCnt === 0 || noiseSum <= 1e-12) return 15;
  const ratio = (sigSum / sigCnt) / (noiseSum / noiseCnt);
  return 10 * Math.log10(Math.max(1e-3, ratio));
}

export interface MbdCplOptions {
  fs?: number;
  /** MBD smoothing parameter beta in [0.01, 0.02] (default 0.015) */
  beta?: number;
  /** Lag window mode: 'quarter' => N/4 + 1 (default), 'threeQuarter' => 3N/4 + 1 */
  lagWindowMode?: 'quarter' | 'threeQuarter';
  /** Minimum track duration in seconds to survive noise pruning */
  minTrackSec?: number;
  /** Energy threshold fraction mu relative to max slice energy (default 0.14) */
  energyThresholdFrac?: number;
}

/**
 * 2 & 3. Modified B-Distribution (MBD) + 10-Connected Component Linking (CPL).
 *
 * Computes cross-term-suppressed quadratic TFD rho_z(t, f) over [0.04, 0.42] Hz
 * (explicitly excluding VLF < 0.04 Hz) and tracks continuous LF & HF instantaneous
 * frequency f_m(t) and instantaneous amplitude a_m(t) ridges without fixed bands.
 */
export function computeMbdCplFromUniform(
  uniformSignal: ArrayLike<number>,
  options: MbdCplOptions = {}
): MbdCplMetrics {
  const fs = options.fs ?? 2;
  const beta = clamp(options.beta ?? 0.015, 0.01, 0.02);
  const minTrackSec = options.minTrackSec ?? 8;
  const thresholdFrac = options.energyThresholdFrac ?? 0.14;

  const empty: MbdCplMetrics = {
    ready: false,
    beta,
    lagWindow: 0,
    timesSec: [],
    freqsHz: [],
    surface: [],
    lfRidge: [],
    hfRidge: [],
    currentLfHz: 0,
    currentLfAmpMs: 0,
    currentHfHz: 0,
    currentHfAmpMs: 0,
    snrDb: 0,
    tfpfApplied: false,
    vlfExcluded: true
  };

  const N = uniformSignal.length;
  if (N < 48) return empty;

  const detrended = linearDetrend(uniformSignal);
  const vlfRemoved = removeVlfZeroPhase(detrended, fs, 0.04);
  const snrDb = estimateSignalSnrDb(vlfRemoved, fs);
  const tfpfApplied = snrDb <= 0;
  const conditioned = tfpfApplied ? applyTfpfPreFilter(vlfRemoved, fs, 5) : vlfRemoved;

  // Step 1: Analytic associate z(t) = x(t) + j H{x(t)}
  const z = hilbertAnalytic(conditioned);

  // Step 2: Lag-independent MBD kernel G_beta(t) = cosh^(-2*beta)(t) / integral
  const rawLag =
    options.lagWindowMode === 'threeQuarter'
      ? Math.floor((3 * N) / 4) + 1
      : Math.floor(N / 4) + 1;
  const lagWindow = Math.max(17, Math.min(97, rawLag | 1));
  const halfLag = Math.floor(lagWindow / 2);

  // Build normalized lag-independent time-smoothing kernel G_beta(t) with widened support
  // and Gaussian tail taper so truncation never forms a ~0.50-height boxcar cliff.
  const kernelHalf = Math.min(Math.floor(N / 3), 48);
  const kernel = new Float64Array(2 * kernelHalf + 1);
  let kSum = 0;
  for (let u = -kernelHalf; u <= kernelHalf; u++) {
    // cosh^(-2*beta)(u) smoothly tapered to near-zero at +/- kernelHalf
    const uNorm = u / Math.max(1, kernelHalf + 1);
    const tailTaper = Math.exp(-3.0 * uNorm * uNorm);
    const val = Math.pow(Math.cosh(u), -2 * beta) * tailTaper;
    kernel[u + kernelHalf] = val;
    kSum += val;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  // Lag taper (Hann) for sidelobe control at finite lag window
  const lagTaper = new Float64Array(halfLag + 1);
  for (let tau = 0; tau <= halfLag; tau++) {
    lagTaper[tau] = 0.5 * (1 + Math.cos((Math.PI * tau) / (halfLag + 1)));
  }

  // Frequency grid strictly excluding VLF (< 0.04 Hz): [0.04, 0.42] Hz.
  // Because K_z(t, tau) = z(t + tau) * conj(z(t - tau)) carries phase exp(j * 4*pi*f*tau / fs),
  // each FFT bin k corresponds directly to f = k * fs / (2 * nfft) — include every bin (no odd-bin skipping).
  const nfft = 256;
  const df = fs / (2 * nfft);
  const kMin = Math.max(1, Math.ceil(0.04 / df));
  const kMax = Math.min(nfft - 2, Math.floor(0.42 / df));
  const numFreqs = Math.max(2, kMax - kMin + 1);
  const freqsHz = new Array<number>(numFreqs);
  for (let fi = 0; fi < numFreqs; fi++) freqsHz[fi] = (kMin + fi) * df;

  // Time sampling stride (target ~56-72 slices for crisp visualization & fast CPL)
  const timeStep = Math.max(1, Math.floor(N / 64));
  const timeIndices: number[] = [];
  for (let t = 0; t < N; t += timeStep) timeIndices.push(t);
  const T = timeIndices.length;
  const timesSec = timeIndices.map(t => t / fs);

  // Precompute instantaneous autocorrelation K_z(t, tau) = z(t + tau) * conj(z(t - tau))
  // and convolve along time with G_beta(t)
  const rawSurface: Float64Array[] = new Array(T);
  const fftRe = new Float64Array(nfft);
  const fftIm = new Float64Array(nfft);
  let globalMax = 1e-9;

  for (let ti = 0; ti < T; ti++) {
    const t0 = timeIndices[ti];
    fftRe.fill(0);
    fftIm.fill(0);

    for (let tau = 0; tau <= halfLag; tau++) {
      let accRe = 0;
      let accIm = 0;
      let wNorm = 0;
      for (let u = -kernelHalf; u <= kernelHalf; u++) {
        const tc = t0 + u;
        const p = tc + tau;
        const m = tc - tau;
        if (p < 0 || p >= N || m < 0 || m >= N) continue;
        const w = kernel[u + kernelHalf];
        // z(p) * conj(z(m))
        const zpRe = z.re[p];
        const zpIm = z.im[p];
        const zmRe = z.re[m];
        const zmIm = z.im[m];
        accRe += w * (zpRe * zmRe + zpIm * zmIm);
        accIm += w * (zpIm * zmRe - zpRe * zmIm);
        wNorm += w;
      }
      if (wNorm > 0) {
        accRe /= wNorm;
        accIm /= wNorm;
      }
      const win = lagTaper[tau];
      fftRe[tau] = accRe * win;
      fftIm[tau] = accIm * win;
      if (tau > 0) {
        fftRe[nfft - tau] = accRe * win;
        fftIm[nfft - tau] = -accIm * win;
      }
    }

    fftComplex(fftRe, fftIm, false);
    const slice = new Float64Array(numFreqs);
    for (let fi = 0; fi < numFreqs; fi++) {
      const k = Math.min(nfft - 1, kMin + fi);
      const val = Math.max(0, fftRe[k]);
      slice[fi] = val;
      if (val > globalMax) globalMax = val;
    }
    rawSurface[ti] = slice;
  }

  // Normalize surface to 0..1 for visualization (amplitude extraction uses unnormalized rawSurface)
  const surface: number[][] = new Array(T);
  for (let ti = 0; ti < T; ti++) {
    const row = new Array<number>(numFreqs);
    for (let fi = 0; fi < numFreqs; fi++) {
      row[fi] = rawSurface[ti][fi] / globalMax;
    }
    surface[ti] = row;
  }

  // Step 3: 10-Connected Component Linking (CPL)
  // 3a. Detect local spectral peaks per time slice via 1st & 2nd frequency derivatives
  //     and binarize above energy threshold mu
  const peakMask: Uint8Array[] = new Array(T);
  for (let ti = 0; ti < T; ti++) {
    const row = surface[ti];
    const mask = new Uint8Array(numFreqs);
    let sliceMax = 0;
    for (let fi = 0; fi < numFreqs; fi++) if (row[fi] > sliceMax) sliceMax = row[fi];
    const mu = Math.max(thresholdFrac * 0.65, sliceMax * thresholdFrac);

    for (let fi = 1; fi < numFreqs - 1; fi++) {
      const d1Left = row[fi] - row[fi - 1];
      const d1Right = row[fi + 1] - row[fi];
      const d2 = row[fi + 1] - 2 * row[fi] + row[fi - 1];
      if (d1Left >= 0 && d1Right <= 0 && d2 < 0 && row[fi] >= mu) {
        mask[fi] = 1;
      }
    }
    peakMask[ti] = mask;
  }

  // 3b. Strict 10-connected directional neighborhood linking across adjacent time instants:
  // Each peak pixel (t, f) connects strictly forward/backward to (t +/- 1, f + df) with df in [-2..+2]
  // (5 forward + 5 backward = 10-connected directional neighborhood, forbidding vertical same-time linking
  // so each physiological oscillator maintains one dominant instantaneous frequency per time slice).
  const visited: Uint8Array[] = Array.from({ length: T }, () => new Uint8Array(numFreqs));
  interface RawTrack {
    points: { ti: number; fi: number; freqHz: number; energy: number }[];
    meanFreq: number;
    totalEnergy: number;
    durationSec: number;
  }
  const tracks: RawTrack[] = [];

  for (let ti = 0; ti < T; ti++) {
    for (let fi = 0; fi < numFreqs; fi++) {
      if (!peakMask[ti][fi] || visited[ti][fi]) continue;
      // BFS across strictly 10-connected directional neighborhood
      const queue: [number, number][] = [[ti, fi]];
      visited[ti][fi] = 1;
      const comp: [number, number][] = [];

      while (queue.length > 0) {
        const [ct, cf] = queue.shift()!;
        comp.push([ct, cf]);
        for (const dt of [-1, 1]) {
          const nt = ct + dt;
          if (nt < 0 || nt >= T) continue;
          for (let dfIdx = -2; dfIdx <= 2; dfIdx++) {
            const nf = cf + dfIdx;
            if (nf < 0 || nf >= numFreqs) continue;
            if (peakMask[nt][nf] && !visited[nt][nf]) {
              visited[nt][nf] = 1;
              queue.push([nt, nf]);
            }
          }
        }
      }

      // Collapse to strictly 1 peak per time slice (highest energy) with parabolic sub-bin refinement
      const byTime = new Map<number, { fi: number; energy: number }>();
      for (const [pt, pf] of comp) {
        const e = surface[pt][pf];
        const prev = byTime.get(pt);
        if (!prev || e > prev.energy) byTime.set(pt, { fi: pf, energy: e });
      }
      const sortedTimes = Array.from(byTime.keys()).sort((a, b) => a - b);
      if (sortedTimes.length < 2) continue;
      const durationSec =
        timesSec[sortedTimes[sortedTimes.length - 1]] - timesSec[sortedTimes[0]];
      if (durationSec < minTrackSec && sortedTimes.length < Math.max(3, Math.floor(T * 0.15))) {
        continue;
      }

      let fSum = 0;
      let eSum = 0;
      const points = sortedTimes.map(pt => {
        const { fi: bestFi, energy } = byTime.get(pt)!;
        const row = surface[pt];
        let freq = freqsHz[bestFi];
        if (bestFi > 0 && bestFi < numFreqs - 1) {
          const a = row[bestFi - 1];
          const b = row[bestFi];
          const c = row[bestFi + 1];
          const denom = a - 2 * b + c;
          if (denom < -1e-9) {
            const delta = clamp((0.5 * (a - c)) / denom, -0.5, 0.5);
            freq = freqsHz[bestFi] + delta * df;
          }
        }
        fSum += freq * energy;
        eSum += energy;
        return { ti: pt, fi: bestFi, freqHz: freq, energy };
      });
      tracks.push({
        points,
        meanFreq: eSum > 0 ? fSum / eSum : 0,
        totalEnergy: eSum,
        durationSec
      });
    }
  }

  // Sort tracks by integrated energy and assign dominant lower-frequency (LF) & upper-frequency (HF) ridges
  // without imposing hard fixed band walls on individual slices.
  tracks.sort((a, b) => b.totalEnergy - a.totalEnergy);

  let lfTrack: RawTrack | null = null;
  let hfTrack: RawTrack | null = null;
  for (const tr of tracks) {
    if (!lfTrack && tr.meanFreq >= 0.04 && tr.meanFreq < 0.17) {
      lfTrack = tr;
    } else if (!hfTrack && tr.meanFreq >= 0.15 && tr.meanFreq <= 0.42) {
      if (lfTrack && Math.abs(tr.meanFreq - lfTrack.meanFreq) < 0.03) continue;
      hfTrack = tr;
    }
    if (lfTrack && hfTrack) break;
  }

  // Fallback ridge extraction if signal is single-component or faint
  if (!lfTrack && tracks.length > 0 && tracks[0].meanFreq < 0.17) lfTrack = tracks[0];
  if (!hfTrack && tracks.length > 0) {
    const candidate = tracks.find(t => t !== lfTrack && t.meanFreq >= 0.14);
    if (candidate) hfTrack = candidate;
  }

  // Integrate unnormalized TFD energy across each ridge's mainlobe:
  // By inverse DFT at lag tau=0, (1/nfft) * sum_k rawSurface[t][k] = |z(t)|^2 = A^2 for A*cos(w*t).
  const maxRidgeHalfBins = Math.max(3, Math.min(16, Math.ceil(nfft / Math.max(8, halfLag + 1))));
  const toRidge = (tr: RawTrack | null): MbdRidgePoint[] => {
    if (!tr) return [];
    return tr.points.map(p => {
      const rawRow = rawSurface[p.ti];
      const peakRaw = rawRow[p.fi];
      let lo = p.fi;
      while (lo > 0 && p.fi - lo < maxRidgeHalfBins) {
        if (rawRow[lo - 1] > rawRow[lo] && rawRow[lo] < peakRaw * 0.5) break;
        lo--;
      }
      let hi = p.fi;
      while (hi < numFreqs - 1 && hi - p.fi < maxRidgeHalfBins) {
        if (rawRow[hi + 1] > rawRow[hi] && rawRow[hi] < peakRaw * 0.5) break;
        hi++;
      }
      let bandEnergy = 0;
      for (let j = lo; j <= hi; j++) bandEnergy += rawRow[j];
      return {
        tSec: timesSec[p.ti],
        freqHz: p.freqHz,
        ampMs: Math.sqrt(Math.max(0, bandEnergy / nfft))
      };
    });
  };

  const lfRidge = toRidge(lfTrack);
  const hfRidge = toRidge(hfTrack);
  const lastLf = lfRidge.length > 0 ? lfRidge[lfRidge.length - 1] : null;
  const lastHf = hfRidge.length > 0 ? hfRidge[hfRidge.length - 1] : null;

  return {
    ready: true,
    beta,
    lagWindow,
    timesSec,
    freqsHz,
    surface,
    lfRidge,
    hfRidge,
    currentLfHz: lastLf?.freqHz ?? 0,
    currentLfAmpMs: lastLf?.ampMs ?? 0,
    currentHfHz: lastHf?.freqHz ?? 0,
    currentHfAmpMs: lastHf?.ampMs ?? 0,
    snrDb,
    tfpfApplied,
    vlfExcluded: true
  };
}

/** Convenience entry point directly from a beat-to-beat RR series (ms). */
export function computeMbdCplFromRr(
  rrMs: ArrayLike<number>,
  options: MbdCplOptions = {}
): MbdCplMetrics {
  const fs = options.fs ?? 2;
  const { signal } = resampleRrUniform(rrMs, fs, 150);
  if (signal.length < 48) {
    return computeMbdCplFromUniform([], options);
  }
  return computeMbdCplFromUniform(signal, { ...options, fs });
}

/**
 * 4. Dong et al. (2012) Ground-Truth Non-Stationary HRV Benchmark Synthesizer:
 *    x(t) = x_vlf(t) + x_lf(t) + x_hf(t) + eps(t)
 *    f_lf(t) = 0.09 + 0.02 * sin(0.008 * pi * t)
 *    f_hf(t) = 0.25 + 0.02 * sin(0.008 * pi * t)
 */
export interface DongBenchmarkResult {
  timesSec: Float64Array;
  signalMs: Float64Array;
  trueLfHz: Float64Array;
  trueHfHz: Float64Array;
  trueLfAmpMs: Float64Array;
  trueHfAmpMs: Float64Array;
}

export function synthesizeDongBenchmark(
  durationSec = 128,
  fs = 2,
  noiseStdMs = 0,
  seed = 2012
): DongBenchmarkResult {
  const n = Math.floor(durationSec * fs);
  const timesSec = new Float64Array(n);
  const signalMs = new Float64Array(n);
  const trueLfHz = new Float64Array(n);
  const trueHfHz = new Float64Array(n);
  const trueLfAmpMs = new Float64Array(n);
  const trueHfAmpMs = new Float64Array(n);

  // Deterministic PRNG for reproducible tests
  let s = seed >>> 0;
  const randn = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const u1 = Math.max(1e-7, ((t ^ (t >>> 14)) >>> 0) / 4294967296);
    s = (s + 0x6d2b79f5) >>> 0;
    t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const u2 = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  let phaseVlf = 0;
  let phaseLf = 0;
  let phaseHf = 0;
  const dt = 1 / fs;

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    timesSec[i] = t;
    const fVlf = 0.018;
    const fLf = 0.09 + 0.02 * Math.sin(0.008 * Math.PI * t);
    const fHf = 0.25 + 0.02 * Math.sin(0.008 * Math.PI * t);
    const aVlf = 22;
    const aLf = 38 * (1 + 0.15 * Math.cos(0.008 * Math.PI * t));
    const aHf = 32 * (1 - 0.15 * Math.cos(0.008 * Math.PI * t));

    trueLfHz[i] = fLf;
    trueHfHz[i] = fHf;
    trueLfAmpMs[i] = aLf;
    trueHfAmpMs[i] = aHf;

    const xVlf = aVlf * Math.cos(phaseVlf);
    const xLf = aLf * Math.cos(phaseLf);
    const xHf = aHf * Math.cos(phaseHf);
    const eps = noiseStdMs > 0 ? randn() * noiseStdMs : 0;
    signalMs[i] = 860 + xVlf + xLf + xHf + eps;

    phaseVlf += 2 * Math.PI * fVlf * dt;
    phaseLf += 2 * Math.PI * fLf * dt;
    phaseHf += 2 * Math.PI * fHf * dt;
  }

  return { timesSec, signalMs, trueLfHz, trueHfHz, trueLfAmpMs, trueHfAmpMs };
}

/**
 * 5. Cerutti-Bianchi-Mainardi Recursive Time-Variant Autoregressive (TV-AR) Pole Tracker.
 *
 * Updates AR(p) parameters a(k) = a(k-1) + K(k)[y(k) - y_hat(k)] via Recursive Least Squares
 * with exponential forgetting factor w (default 0.96) and tracks complex conjugate poles z_i
 * inside the unit circle using Durand-Kerner polynomial root finding.
 */
function solvePolynomialRoots(coeffs: Float64Array): { re: number; im: number }[] {
  // Polynomial P(z) = z^p + a[0]*z^(p-1) + ... + a[p-1]
  const p = coeffs.length;
  const rootsRe = new Float64Array(p);
  const rootsIm = new Float64Array(p);
  for (let i = 0; i < p; i++) {
    const angle = (2 * Math.PI * i) / p + 0.37;
    rootsRe[i] = 0.65 * Math.cos(angle);
    rootsIm[i] = 0.65 * Math.sin(angle);
  }

  for (let iter = 0; iter < 35; iter++) {
    let maxStep = 0;
    for (let i = 0; i < p; i++) {
      const xr = rootsRe[i];
      const xi = rootsIm[i];
      // Evaluate P(x) via Horner's method
      let pr = 1;
      let pi = 0;
      for (let k = 0; k < p; k++) {
        const nr = pr * xr - pi * xi + coeffs[k];
        const ni = pr * xi + pi * xr;
        pr = nr;
        pi = ni;
      }
      // Denominator product_{j != i} (x_i - x_j)
      let dr = 1;
      let di = 0;
      for (let j = 0; j < p; j++) {
        if (j === i) continue;
        const diffR = xr - rootsRe[j];
        const diffI = xi - rootsIm[j];
        const nr = dr * diffR - di * diffI;
        const ni = dr * diffI + di * diffR;
        dr = nr;
        di = ni;
      }
      const mag2 = dr * dr + di * di;
      if (mag2 < 1e-14) continue;
      const stepR = (pr * dr + pi * di) / mag2;
      const stepI = (pi * dr - pr * di) / mag2;
      rootsRe[i] -= stepR;
      rootsIm[i] -= stepI;
      const stepMag = Math.hypot(stepR, stepI);
      if (stepMag > maxStep) maxStep = stepMag;
    }
    if (maxStep < 1e-7) break;
  }

  const out: { re: number; im: number }[] = [];
  for (let i = 0; i < p; i++) {
    out.push({ re: rootsRe[i], im: rootsIm[i] });
  }
  return out;
}

export class RecursiveTvArTracker {
  private readonly p: number;
  private readonly w: number;
  private a: Float64Array;
  private P: Float64Array; // p x p inverse covariance matrix
  private prevPoles: { freqHz: number; radius: number }[] = [];
  private trail: { re: number; im: number; radius: number; freqHz: number }[] = [];
  private lastSampleCount = 0;

  constructor(order = 8, forgettingFactor = 0.965) {
    this.p = order;
    this.w = clamp(forgettingFactor, 0.9, 0.995);
    this.a = new Float64Array(order);
    this.P = new Float64Array(order * order);
    this.reset();
  }

  reset(): void {
    this.a.fill(0);
    this.P.fill(0);
    for (let i = 0; i < this.p; i++) this.P[i * this.p + i] = 100;
    this.prevPoles = [];
    this.trail = [];
    this.lastSampleCount = 0;
  }

  /**
   * Run recursive TV-AR estimation over an RR sequence (ms) resampled at 1 Hz (or beat rate)
   * and extract complex z-plane poles.
   */
  analyzeRr(rrMs: ArrayLike<number>): TvArPoleMetrics {
    const n = rrMs.length;
    if (n < 40) {
      return {
        ready: false,
        order: this.p,
        forgettingFactor: this.w,
        poles: [],
        dominantPole: null,
        trail: [],
        resonanceSharpness: 0,
        dampingLossFlag: false
      };
    }

    // Use mean beat rate (Hz) to convert beat-domain pole angles to exact physiological Hz
    const recentLen = Math.min(n, 96);
    const slice = new Float64Array(recentLen);
    let meanRr = 0;
    for (let i = 0; i < recentLen; i++) {
      const v = clamp(rrMs[n - recentLen + i], 300, 2000);
      slice[i] = v;
      meanRr += v;
    }
    meanRr /= recentLen;
    const fsBeat = 1000 / Math.max(300, meanRr);

    const det = linearDetrend(slice);
    // Normalize scale for numerical conditioning of RLS covariance P
    let rms = 0;
    for (let i = 0; i < det.length; i++) rms += det[i] * det[i];
    rms = Math.sqrt(rms / det.length) || 1;
    for (let i = 0; i < det.length; i++) det[i] /= rms;

    // Reset RLS and stream through recent window (deterministic + captures live non-stationary drift)
    const p = this.p;
    const a = new Float64Array(p);
    const P = new Float64Array(p * p);
    for (let i = 0; i < p; i++) P[i * p + i] = 40;

    const phi = new Float64Array(p);
    const Pphi = new Float64Array(p);
    const K = new Float64Array(p);
    const localTrail: { re: number; im: number; radius: number; freqHz: number }[] = [];

    for (let k = p; k < det.length; k++) {
      for (let i = 0; i < p; i++) phi[i] = det[k - 1 - i];
      let yHat = 0;
      for (let i = 0; i < p; i++) yHat += a[i] * phi[i];
      const err = det[k] - yHat;

      let denom = this.w + 1e-4;
      for (let i = 0; i < p; i++) {
        let s = 0;
        const rowOff = i * p;
        for (let j = 0; j < p; j++) s += P[rowOff + j] * phi[j];
        Pphi[i] = s;
        denom += phi[i] * s;
      }
      const invDen = 1 / Math.max(1e-9, denom);
      for (let i = 0; i < p; i++) {
        K[i] = Pphi[i] * invDen;
        a[i] += K[i] * err;
      }
      // Update P = (P - K * phi^T * P) / w
      const invW = 1 / this.w;
      for (let i = 0; i < p; i++) {
        const rowOff = i * p;
        const ki = K[i];
        for (let j = 0; j < p; j++) {
          P[rowOff + j] = (P[rowOff + j] - ki * Pphi[j]) * invW;
        }
      }

      // Sample dominant stable pole trail on final 16 beats
      if (k >= det.length - 16 && (k % 2 === 0 || k === det.length - 1)) {
        const poly = new Float64Array(p);
        for (let i = 0; i < p; i++) poly[i] = -a[i];
        const rts = solvePolynomialRoots(poly);
        let best: { re: number; im: number; radius: number; freqHz: number } | null = null;
        for (const rt of rts) {
          if (rt.im < 0) continue; // upper half-plane conjugate representative
          const rawR = Math.hypot(rt.re, rt.im);
          if (!Number.isFinite(rawR) || rawR >= 1.0) continue;
          const ang = Math.atan2(rt.im, rt.re);
          const fHz = (ang / (2 * Math.PI)) * fsBeat;
          if (fHz >= 0.04 && fHz <= 0.42) {
            if (!best || rawR > best.radius) {
              best = { re: rt.re, im: rt.im, radius: rawR, freqHz: fHz };
            }
          }
        }
        if (best) localTrail.push(best);
      }
    }

    this.a.set(a);
    this.P.set(P);

    // Final polynomial roots: P(z) = z^p - a[0]z^(p-1) - ... - a[p-1]
    const poly = new Float64Array(p);
    for (let i = 0; i < p; i++) poly[i] = -a[i];
    const roots = solvePolynomialRoots(poly);

    const poles: TvArPole[] = [];
    for (const rt of roots) {
      if (rt.im < -1e-4) continue; // Keep upper half-plane + real axis poles
      const rawR = Math.hypot(rt.re, rt.im);
      // Exclude unstable roots (|z| >= 1) instead of silently clamping them to 0.995,
      // preventing numerical overshoot from triggering false dampingLossFlag alerts.
      if (!Number.isFinite(rawR) || rawR >= 1.0) continue;
      const re = rt.re;
      const im = Math.max(0, rt.im);
      const ang = Math.atan2(im, re);
      const freqHz = (ang / (2 * Math.PI)) * fsBeat;
      if (freqHz < 0.005 || freqHz > 0.5) continue;
      const band: TvArPole['band'] = freqHz < 0.04 ? 'VLF' : freqHz < 0.15 ? 'LF' : 'HF';
      poles.push({ re, im, radius: rawR, freqHz, deltaRadius: 0, band });
    }

    poles.sort((x, y) => y.radius - x.radius);
    // Match deltaRadius across updates by nearest pole frequency (one-to-one) rather than sorted radius rank
    const usedPrev = new Uint8Array(this.prevPoles.length);
    for (let i = 0; i < poles.length; i++) {
      let bestIdx = -1;
      let bestDf = 0.06;
      for (let j = 0; j < this.prevPoles.length; j++) {
        if (usedPrev[j]) continue;
        const dFreq = Math.abs(poles[i].freqHz - this.prevPoles[j].freqHz);
        if (dFreq < bestDf) {
          bestDf = dFreq;
          bestIdx = j;
        }
      }
      if (bestIdx >= 0) {
        usedPrev[bestIdx] = 1;
        poles[i].deltaRadius = poles[i].radius - this.prevPoles[bestIdx].radius;
      } else {
        poles[i].deltaRadius = 0;
      }
    }
    this.prevPoles = poles.map(po => ({ freqHz: po.freqHz, radius: po.radius }));

    const dominantPole =
      poles.find(po => po.band === 'LF' || po.band === 'HF') ?? poles[0] ?? null;

    if (localTrail.length > 0) {
      this.trail = localTrail;
    } else if (dominantPole && n !== this.lastSampleCount) {
      this.trail.push({
        re: dominantPole.re,
        im: dominantPole.im,
        radius: dominantPole.radius,
        freqHz: dominantPole.freqHz
      });
      if (this.trail.length > 24) this.trail.shift();
    }
    this.lastSampleCount = n;

    const rDom = dominantPole ? dominantPole.radius : 0;
    const resonanceSharpness = clamp(((rDom - 0.45) / 0.52) * 100, 0, 100);
    const dampingLossFlag = dominantPole !== null && rDom >= 0.88 && rDom < 1.0;

    return {
      ready: poles.length > 0,
      order: this.p,
      forgettingFactor: this.w,
      poles,
      dominantPole,
      trail: this.trail.slice(),
      resonanceSharpness,
      dampingLossFlag
    };
  }
}

/**
 * 6 & 7. Baselli Bivariate ARX / Cross-Spectral Squared-Coherence Respiratory Decomposition
 *        + DeBoer-Karemaker-Saul Closed-Loop Delay & Baroreflex Gating Model.
 *
 * Splits total RR PSD S_tt(f) into:
 *   S_{t/r}(f)  = K^2_{tr}(f) * S_{tt}(f)          (respiration-coherent partial spectrum)
 *   S_{t/wt}(f) = [1 - K^2_{tr}(f)] * S_{tt}(f)    (non-coherent cardiovascular control spectrum)
 */
export function computeBaselliArxSplit(
  rrUniform: ArrayLike<number>,
  respUniform: ArrayLike<number>,
  fs = 4,
  source: ArxRespSplitMetrics['source'] = 'CHEST_ACC',
  respPhaseRad?: number
): ArxRespSplitMetrics {
  const deBoerVagalDelaySec = 0.42; // Fast vagal beat-to-beat conduction (< 0.5 s)
  const deBoerVascularDelaySec = 3.0; // Sympathetic vascular smooth muscle delay (~3 s -> ~10 s Mayer loop)

  const twoPi = 2 * Math.PI;
  const normPhase =
    respPhaseRad === undefined || !Number.isFinite(respPhaseRad)
      ? undefined
      : ((respPhaseRad % twoPi) + twoPi) % twoPi;

  // Tighten early expiration baroreflex peak strictly to [pi, 1.38*pi] (true early expiration)
  const gatingWindow: ArxRespSplitMetrics['gatingWindow'] =
    normPhase === undefined
      ? 'TRANSITION'
      : normPhase >= Math.PI && normPhase <= Math.PI * 1.38
        ? 'EARLY_EXPIRATION_PEAK'
        : Math.sin(normPhase) > 0.2
          ? 'INSPIRATION_GATED'
          : 'TRANSITION';

  const n = Math.min(rrUniform.length, respUniform.length);
  // Require segLen >= 64 (prefer 128 = 32 s at 4 Hz when N >= 192) and at least 3 segments (4 when N >= 160)
  const segLen = n >= 192 ? 128 : 64;
  if (n < 128 || source === 'NONE') {
    return {
      ready: false,
      source,
      freqs: [],
      totalPsd: [],
      respCoherentPsd: [],
      nonCoherentPsd: [],
      coherenceSq: [],
      respSharePct: 0,
      lfRespSharePct: 0,
      baroreflexEntrained: false,
      slowBreathMasqueradeFlag: false,
      deBoerVagalDelaySec,
      deBoerVascularDelaySec,
      gatingWindow
    };
  }

  const nfft = 256;
  const df = fs / nfft;
  const kMin = Math.max(1, Math.floor(0.02 / df));
  const kMax = Math.min((nfft >> 1) - 1, Math.ceil(0.42 / df));
  const nb = kMax - kMin + 1;

  const ptt = new Float64Array(nb);
  const prr = new Float64Array(nb);
  const ptrRe = new Float64Array(nb);
  const ptrIm = new Float64Array(nb);

  const hann = new Float64Array(segLen);
  let wPow = 0;
  for (let i = 0; i < segLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (segLen - 1)));
    hann[i] = w;
    wPow += w * w;
  }

  const halfSeg = Math.floor(segLen / 2);
  const targetMinSegs = n >= 160 ? 4 : 3;
  const step = Math.max(
    Math.floor(segLen / 4),
    Math.min(halfSeg, Math.floor((n - segLen) / Math.max(1, targetMinSegs - 1)))
  );
  const xRe = new Float64Array(nfft);
  const xIm = new Float64Array(nfft);
  const yRe = new Float64Array(nfft);
  const yIm = new Float64Array(nfft);
  let segs = 0;

  for (let st = 0; st + segLen <= n; st += step) {
    let mx = 0;
    let my = 0;
    for (let i = 0; i < segLen; i++) {
      mx += rrUniform[st + i];
      my += respUniform[st + i];
    }
    mx /= segLen;
    my /= segLen;

    xRe.fill(0);
    xIm.fill(0);
    yRe.fill(0);
    yIm.fill(0);
    for (let i = 0; i < segLen; i++) {
      xRe[i] = (rrUniform[st + i] - mx) * hann[i];
      yRe[i] = (respUniform[st + i] - my) * hann[i];
    }
    fftComplex(xRe, xIm, false);
    fftComplex(yRe, yIm, false);

    for (let b = 0; b < nb; b++) {
      const k = kMin + b;
      const xr = xRe[k];
      const xi = xIm[k];
      const yr = yRe[k];
      const yi = yIm[k];
      ptt[b] += xr * xr + xi * xi;
      prr[b] += yr * yr + yi * yi;
      // X * conj(Y)
      ptrRe[b] += xr * yr + xi * yi;
      ptrIm[b] += xi * yr - xr * yi;
    }
    segs++;
  }

  const norm = Math.max(1e-9, segs * fs * wPow);
  const freqs: number[] = new Array(nb);
  const totalPsd: number[] = new Array(nb);
  const respCoherentPsd: number[] = new Array(nb);
  const nonCoherentPsd: number[] = new Array(nb);
  const coherenceSq: number[] = new Array(nb);

  let totalBand = 0;
  let respBand = 0;
  let lfTotal = 0;
  let lfResp = 0;
  let mayerCohPeak = 0;

  // Statistical Welch MSC bias floor for overlapping Hann segments: 1 / max(1.5, 0.9 * segs)
  const biasFloor = 1 / Math.max(1.5, 0.9 * segs);

  for (let b = 0; b < nb; b++) {
    const f = (kMin + b) * df;
    freqs[b] = f;
    const stt = (2 * ptt[b]) / norm;
    const cross2 = ptrRe[b] * ptrRe[b] + ptrIm[b] * ptrIm[b];
    const denom = ptt[b] * prr[b];
    // Bias-corrected squared coherence K^2_tr(f) in [0, 1]
    const rawK2 = denom > 1e-12 ? clamp(cross2 / denom, 0, 1) : 0;
    const k2 = segs >= 3 ? clamp((rawK2 - biasFloor) / (1 - biasFloor), 0, 1) : 0;

    const str = k2 * stt;
    const stw = (1 - k2) * stt;

    totalPsd[b] = stt;
    respCoherentPsd[b] = str;
    nonCoherentPsd[b] = stw;
    coherenceSq[b] = k2;

    if (f >= 0.04 && f <= 0.4) {
      totalBand += stt * df;
      respBand += str * df;
    }
    if (f >= 0.04 && f <= 0.15) {
      lfTotal += stt * df;
      lfResp += str * df;
    }
    if (f >= 0.08 && f <= 0.12 && k2 > mayerCohPeak) {
      mayerCohPeak = k2;
    }
  }

  const respSharePct = totalBand > 0 ? clamp((respBand / totalBand) * 100, 0, 100) : 0;
  const lfRespSharePct = lfTotal > 0 ? clamp((lfResp / lfTotal) * 100, 0, 100) : 0;
  const baroreflexEntrained = mayerCohPeak >= 0.55 && lfRespSharePct >= 45;
  const slowBreathMasqueradeFlag = lfRespSharePct >= 60 && lfTotal > 0;
  const minReadySegs = n >= 256 ? 4 : 3;

  return {
    ready: segs >= minReadySegs,
    source,
    freqs,
    totalPsd,
    respCoherentPsd,
    nonCoherentPsd,
    coherenceSq,
    respSharePct,
    lfRespSharePct,
    baroreflexEntrained,
    slowBreathMasqueradeFlag,
    deBoerVagalDelaySec,
    deBoerVascularDelaySec,
    gatingWindow
  };
}

/**
 * Synthesize a continuous respiratory reference wave at `fs` Hz from a known breathing cadence
 * (used when Breath Studio pacer is running or audio breath rate is locked).
 * `phaseOffsetRad` anchors the phase at NOW (`i = numSamples - 1`).
 */
export function buildPacedRespReference(
  numSamples: number,
  fs: number,
  rateBpm: number,
  phaseOffsetRad = 0
): Float64Array {
  const out = new Float64Array(numSamples);
  const hz = clamp(rateBpm / 60, 0.05, 0.5);
  const lastIdx = Math.max(0, numSamples - 1);
  for (let i = 0; i < numSamples; i++) {
    out[i] = -Math.cos(phaseOffsetRad - (2 * Math.PI * hz * (lastIdx - i)) / fs);
  }
  return out;
}
