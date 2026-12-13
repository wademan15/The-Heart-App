import { computeRqa, computeSurrogates, classifyRqa, RQA_KUBIOS_DEFAULTS, RQA_SERIES_RETAIN } from './rqaEngine.ts';
import { analyzeMayerBand } from './mayerDsp.ts';
import { ChakraType } from '../types.ts';
import type {
  CepstrumMetrics,
  MayerWaveMetrics,
  RecursionMetrics,
  VagalMetrics,
  VagalVisuals,
  ReadinessMetrics,
  SpectralMetrics,
  AlphaMetrics,
  SomaticMetrics,
  CarrierWaveMetrics,
  ZeroPointMetrics,
  BaevskyMetrics,
  DiagnosticsMetrics,
  LorenzMetrics,
  HarmonicMetrics,
  TuningSystem,
  MLFeatures,
  WaveletMetrics,
  CognitiveMetrics,
  FunctionalMetrics,
  RQAMetrics,
  SymbolicMetrics,
  TopologyMetrics,
  VoiceMetrics,
  CausalityMetrics,
  HemodynamicMetrics,
  MSEMetrics
} from '../types.ts';
import { analyzeCarrierEnvelope, classifyCarrier, integrityFromJitter, median } from './carrierEnvelope.ts';
import type { EnvelopeBeat } from './carrierEnvelope.ts';
import { CHAKRA_CONFIG } from '../constants.ts';
import { sampleEntropy, calculateMSE } from './complexity.ts';
import { vagalAgeFromLn, zScoreFor } from './vagalAgeNorms.ts';
import { parabolicRPeakFit } from './beatReconstruction.ts';
import {
  evaluateRhythmSmoothness,
  TASK_FORCE_LF_HF_BOUNDARY_BPM,
  type RhythmSmoothnessCoordinate
} from './rhythmSmoothness.ts';

export const PHI = 1.61803398875;

const safeNum = (val: number, fallback = 0): number => {
  return typeof val === 'number' && isFinite(val) && !isNaN(val) ? val : fallback;
};

const nextPow2 = (n: number): number => {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
};

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT.
 * `re` and `im` must have identical power-of-2 length.
 */
export function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }

  // Butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
}

const medianOf = (arr: number[]): number => {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};

/**
 * Linearly detrend a uniformly sampled signal in O(N) with minimal allocations.
 */
const linearDetrend = (signal: number[]): Float64Array => {
  const n = signal.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  if (n === 1) {
    out[0] = 0;
    return out;
  }
  const meanX = (n - 1) / 2;
  let sumY = 0;
  for (let i = 0; i < n; i++) sumY += signal[i];
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    cov += dx * (signal[i] - meanY);
    varX += dx * dx;
  }
  const slope = varX > 0 ? cov / varX : 0;
  const intercept = meanY - slope * meanX;
  for (let i = 0; i < n; i++) {
    out[i] = signal[i] - (slope * i + intercept);
  }
  return out;
};

/**
 * Tarvainen et al. (2002) O(N) pentadiagonal smoothness-priors high-pass detrending:
 * solves (I + lam * D2^T D2) * trend = signal via in-place LDL^T Cholesky factorization,
 * where lam is scaled by fs^4 so f_c ≈ 0.030 Hz removes VLF recovery arches without
 * attenuating >= 0.04 Hz LF / 0.10 Hz resonance power.
 */
const smoothnessPriorsDetrend = (signal: number[], sampleRate = 4, fcHz = 0.030): Float64Array => {
  const n = signal.length;
  if (n < 8) return linearDetrend(signal);
  const s = Math.sin((Math.PI * fcHz) / Math.max(1, sampleRate));
  const lam = (Math.SQRT2 + 1) / Math.max(1e-9, 16 * s * s * s * s);

  const d0 = new Float64Array(n);
  const d1 = new Float64Array(n);
  const d2 = new Float64Array(n);
  d0.fill(1);
  for (let k = 0; k <= n - 3; k++) {
    d0[k] += lam;
    d0[k + 1] += 4 * lam;
    d0[k + 2] += lam;
    d1[k] -= 2 * lam;
    d1[k + 1] -= 2 * lam;
    d2[k] += lam;
  }

  const D = new Float64Array(n);
  const l1 = new Float64Array(n);
  const l2 = new Float64Array(n);
  const z = new Float64Array(n);
  const trend = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const l2Val = i >= 2 ? d2[i - 2] / D[i - 2] : 0;
    const v1 = i >= 1 ? d1[i - 1] - (i >= 2 ? l1[i - 1] * l2Val * D[i - 2] : 0) : 0;
    const l1Val = i >= 1 ? v1 / D[i - 1] : 0;
    const dVal =
      d0[i] -
      (i >= 1 ? l1Val * l1Val * D[i - 1] : 0) -
      (i >= 2 ? l2Val * l2Val * D[i - 2] : 0);
    l1[i] = l1Val;
    l2[i] = l2Val;
    D[i] = Math.max(1e-12, dVal);
    z[i] =
      signal[i] -
      (i >= 1 ? l1Val * z[i - 1] : 0) -
      (i >= 2 ? l2Val * z[i - 2] : 0);
  }

  for (let i = n - 1; i >= 0; i--) {
    trend[i] =
      z[i] / D[i] -
      (i + 1 < n ? l1[i + 1] * trend[i + 1] : 0) -
      (i + 2 < n ? l2[i + 2] * trend[i + 2] : 0);
  }

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = signal[i] - trend[i];
  return out;
};

export class MathCore {
  static mean(data: number[]): number {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      if (Number.isFinite(v)) {
        sum += v;
        count++;
      }
    }
    return count > 0 ? sum / count : 0;
  }

  static stdDev(data: number[]): number {
    let count = 0;
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      if (Number.isFinite(v)) {
        sum += v;
        count++;
      }
    }
    if (count < 2) return 0;
    const m = sum / count;
    let sq = 0;
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      if (!Number.isFinite(v)) continue;
      const d = v - m;
      sq += d * d;
    }
    return Math.sqrt(sq / (count - 1));
  }

  static skewness(data: number[]): number {
    const clean = data.filter(Number.isFinite);
    if (clean.length < 3) return 0;
    const m = this.mean(clean);
    const s = this.stdDev(clean);
    if (!(s > 1e-12)) return 0;
    const n = clean.length;
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const z = (clean[i] - m) / s;
      acc += z * z * z;
    }
    return safeNum((n / ((n - 1) * (n - 2))) * acc);
  }

  static kurtosis(data: number[]): number {
    const clean = data.filter(Number.isFinite);
    if (clean.length < 4) return 0;
    const m = this.mean(clean);
    const s = this.stdDev(clean);
    if (!(s > 1e-12)) return 0;
    const n = clean.length;
    let fourthDiff = 0;
    for (let i = 0; i < n; i++) {
      const z = (clean[i] - m) / s;
      const z2 = z * z;
      fourthDiff += z2 * z2;
    }
    return safeNum(
      ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * fourthDiff -
        (3 * Math.pow(n - 1, 2)) / ((n - 2) * (n - 3))
    );
  }

  static spectralEntropy(psd: number[]): number {
    if (psd.length < 2) return 0;
    let sum = 0;
    for (let i = 0; i < psd.length; i++) {
      const v = psd[i];
      if (Number.isFinite(v) && v > 0) sum += v;
    }
    if (sum <= 0) return 0;
    let entropy = 0;
    for (let i = 0; i < psd.length; i++) {
      const v = psd[i];
      if (!Number.isFinite(v) || v <= 0) continue;
      const p = v / sum;
      entropy -= p * Math.log2(p);
    }
    const denom = Math.log2(psd.length);
    return denom > 0 ? safeNum(entropy / denom) : 0;
  }

  static turningPointRatio(data: number[]): number {
    const clean = data.filter(Number.isFinite);
    if (clean.length < 3) return 0;
    let turns = 0;
    for (let i = 1; i < clean.length - 1; i++) {
      if (
        (clean[i] > clean[i - 1] && clean[i] > clean[i + 1]) ||
        (clean[i] < clean[i - 1] && clean[i] < clean[i + 1])
      ) {
        turns++;
      }
    }
    return turns / (clean.length - 2);
  }

  static zeroCrossingRate(data: number[]): number {
    const clean = data.filter(Number.isFinite);
    if (clean.length < 2) return 0;
    let count = 0;
    for (let i = 1; i < clean.length; i++) {
      if ((clean[i] >= 0 && clean[i - 1] < 0) || (clean[i] < 0 && clean[i - 1] >= 0)) {
        count++;
      }
    }
    return count / (clean.length - 1);
  }

  static correlate(x: number[], y: number[]): number {
    const rawN = Math.min(x.length, y.length);
    if (rawN < 2) return 0;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let i = 0; i < rawN; i++) {
      if (Number.isFinite(x[i]) && Number.isFinite(y[i])) {
        sx += x[i];
        sy += y[i];
        n++;
      }
    }
    if (n < 2) return 0;
    const mx = sx / n;
    const my = sy / n;
    let num = 0;
    let den1 = 0;
    let den2 = 0;
    for (let i = 0; i < rawN; i++) {
      if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) continue;
      const dx = x[i] - mx;
      const dy = y[i] - my;
      num += dx * dy;
      den1 += dx * dx;
      den2 += dy * dy;
    }
    const den = Math.sqrt(den1 * den2);
    return den === 0 ? 0 : safeNum(num / den);
  }

  static linearSlope(x: number[], y: number[]): number {
    const rawN = Math.min(x.length, y.length);
    if (x.length !== y.length || rawN < 2) return 0;
    let sumX = 0;
    let sumY = 0;
    let sumXY = 0;
    let sumXX = 0;
    let n = 0;
    for (let i = 0; i < rawN; i++) {
      const xi = x[i];
      const yi = y[i];
      if (!Number.isFinite(xi) || !Number.isFinite(yi)) continue;
      sumX += xi;
      sumY += yi;
      sumXY += xi * yi;
      sumXX += xi * xi;
      n++;
    }
    if (n < 2) return 0;
    const denom = n * sumXX - sumX * sumX;
    if (Math.abs(denom) < 1e-12) return 0;
    return safeNum((n * sumXY - sumX * sumY) / denom);
  }
}

export class SignalConditioner {
  /**
   * Non-uniform Fritsch-Carlson monotone cubic Hermite (PCHIP) resampling onto cumulative
   * physiological beat timestamps. Eliminates linear-interp HF sinc^4 roll-off (-15..-38%)
   * while guaranteeing zero overshoot/ringing adjacent to brisk vagal transitions.
   */
  static resample(rawRr: number[], targetHz: number = 4): number[] {
    if (!Number.isFinite(targetHz) || targetHz <= 0) return [];
    const safeHz = Math.min(64, targetHz);
    const rr = rawRr.filter(v => Number.isFinite(v) && v >= 200 && v <= 5000);
    const n = rr.length;
    if (n < 2) return [];
    const tAxis = new Float64Array(n);
    let accumMs = 0;
    for (let i = 0; i < n; i++) {
      accumMs += rr[i];
      tAxis[i] = accumMs / 1000;
    }

    const h = new Float64Array(n - 1);
    const d = new Float64Array(n - 1);
    for (let k = 0; k < n - 1; k++) {
      const dt = Math.max(1e-4, tAxis[k + 1] - tAxis[k]);
      h[k] = dt;
      d[k] = (rr[k + 1] - rr[k]) / dt;
    }

    const m = new Float64Array(n);
    for (let k = 1; k < n - 1; k++) {
      if (d[k - 1] * d[k] <= 0) {
        m[k] = 0;
      } else {
        const w1 = 2 * h[k] + h[k - 1];
        const w2 = h[k] + 2 * h[k - 1];
        m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k]);
      }
    }
    if (n === 2) {
      m[0] = d[0];
      m[1] = d[0];
    } else {
      let m0 = ((2 * h[0] + h[1]) * d[0] - h[0] * d[1]) / (h[0] + h[1]);
      if (m0 * d[0] <= 0) m0 = 0;
      else if (Math.abs(m0) > 3 * Math.abs(d[0])) m0 = 3 * d[0];
      m[0] = m0;

      let mn = ((2 * h[n - 2] + h[n - 3]) * d[n - 2] - h[n - 2] * d[n - 3]) / (h[n - 2] + h[n - 3]);
      if (mn * d[n - 2] <= 0) mn = 0;
      else if (Math.abs(mn) > 3 * Math.abs(d[n - 2])) mn = 3 * d[n - 2];
      m[n - 1] = mn;
    }

    const output: number[] = [];
    const step = 1 / safeHz;
    let t = tAxis[0];
    const endTime = tAxis[n - 1];
    let idx = 0;
    const MAX_RESAMPLED_POINTS = 65536;
    while (t <= endTime && idx < n - 1 && output.length < MAX_RESAMPLED_POINTS) {
      while (idx < n - 1 && t > tAxis[idx + 1]) idx++;
      if (idx >= n - 1) break;
      const t0 = tAxis[idx];
      const dt = h[idx];
      const u = dt > 0 ? Math.max(0, Math.min(1, (t - t0) / dt)) : 0;
      const u2 = u * u;
      const u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;
      output.push(h00 * rr[idx] + h10 * dt * m[idx] + h01 * rr[idx + 1] + h11 * dt * m[idx + 1]);
      t += step;
    }
    return output;
  }
}

export class ArtifactSweeper {
  static sweep(rr: number[]): { clean: number[]; corrections: number } {
    if (rr.length < 5) return { clean: rr.filter(v => isFinite(v) && v >= 250 && v <= 2500), corrections: 0 };
    const clean: number[] = [];
    let corrections = 0;

    // Validate seed beat rr[0] against median of initial physiological beats
    const seedCandidates = rr.slice(0, Math.min(8, rr.length)).filter(v => isFinite(v) && v >= 300 && v <= 2000);
    const seedMed = seedCandidates.length > 0 ? medianOf(seedCandidates) : 800;
    if (isFinite(rr[0]) && rr[0] >= 300 && rr[0] <= 2000 && Math.abs(rr[0] - seedMed) <= seedMed * 0.28) {
      clean.push(rr[0]);
    } else {
      clean.push(seedMed);
      corrections++;
    }

    for (let i = 1; i < rr.length; i++) {
      const beat = rr[i];
      if (!isFinite(beat) || beat < 150 || beat > 3500) {
        const context = clean.slice(-5);
        const median = medianOf(context.length > 0 ? context : [seedMed]);
        clean.push(median);
        corrections++;
        continue;
      }
      const contextWindow = clean.slice(-10);
      const median = medianOf(contextWindow);
      // Detect genuine sustained physiological HR regime shifts (3 consecutive mutually consistent beats)
      // so neither double-trigger merging nor median clamping can halve or lock out a fast HR ramp.
      const isSustainedRegimeShift =
        i + 2 < rr.length &&
        beat >= 280 &&
        beat <= 2200 &&
        isFinite(rr[i + 1]) &&
        isFinite(rr[i + 2]) &&
        Math.abs(rr[i + 1] - beat) <= beat * 0.18 &&
        Math.abs(rr[i + 2] - beat) <= beat * 0.18;

      if (isSustainedRegimeShift) {
        clean.push(beat);
      } else if (beat > median * 1.75 && beat <= median * 2.4) {
        const splitBeat = beat / 2;
        clean.push(splitBeat);
        clean.push(splitBeat);
        corrections++;
      } else if (
        // True Type A double-trigger requires an isolated split pair summing near median
        // without sustained consecutive short beats.
        i < rr.length - 1 &&
        beat < median * 0.72 &&
        rr[i + 1] < median * 0.85 &&
        beat + rr[i + 1] < median * 1.22 &&
        beat + rr[i + 1] > median * 0.78
      ) {
        clean.push(beat + rr[i + 1]);
        i++;
        corrections++;
      } else if (beat < 280 || beat > 2200 || Math.abs(beat - median) > median * 0.28) {
        clean.push(median);
        corrections++;
      } else {
        clean.push(beat);
      }
    }
    return { clean, corrections };
  }
}

export const getHarmonicChakraBands = (fundamental: number) => {
  const f = fundamental > 0.04 && fundamental < 0.4 ? fundamental : 0.1;
  return {
    root: [0.0033, 0.04],
    sacral: [f * 0.5, f * 0.8],
    solarPlexus: [f * 0.8, f * 1.2],
    heart: [f * 1.2, f * 1.8],
    throat: [f * 1.8, f * 2.2],
    thirdEye: [f * 2.2, f * 3.2],
    crown: [f * 3.2, 0.5]
  };
};

export class SpectralAnalyzer {
  /**
   * One-sided Power Spectral Density (ms^2 / Hz) via Welch 50%-overlapping Radix-2 FFT
   * with per-segment linear detrending and Parseval-normalized Hann window.
   * Uses 64 s (256-sample @ 4 Hz) segments on long buffers so recent physiology is not
   * tapered to zero by a single multi-minute Hann window.
   */
  static generatePSD(
    rawSignal: number[],
    sampleRate: number,
    maxFreq: number = 0.5
  ): { freqs: number[]; psd: number[] } {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(maxFreq) || maxFreq <= 0) {
      return { freqs: [], psd: [] };
    }
    const signal = rawSignal.filter(Number.isFinite);
    const N = signal.length;
    if (N < 32) return { freqs: [], psd: [] };

    const targetSeg = Math.round(sampleRate * 64);
    const segLen = N >= Math.floor(targetSeg * 1.5) && targetSeg >= 64 ? targetSeg : N;
    const step = Math.max(16, segLen >> 1);
    const M = nextPow2(Math.max(segLen, 1024));
    const halfM = M >> 1;

    const hann = new Float64Array(segLen);
    let windowPower = 0;
    for (let i = 0; i < segLen; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (segLen - 1)));
      hann[i] = w;
      windowPower += w * w;
    }
    if (windowPower <= 0) return { freqs: [], psd: [] };

    const accPsd = new Float64Array(halfM + 1);
    const accVlfPsd = new Float64Array(halfM + 1);
    let segCount = 0;

    // Align segments to the trailing edge (most recent data always has full weight)
    const starts: number[] = [];
    for (let end = N; end >= segLen; end -= step) {
      starts.push(end - segLen);
      if (starts.length >= 12) break;
    }
    if (starts.length === 0) starts.push(0);

    const re = new Float64Array(M);
    const im = new Float64Array(M);
    const norm = sampleRate * windowPower;

    const useTarvainen = sampleRate >= 2 && sampleRate <= 8 && segLen >= 64 && segLen <= 512;
    const df = sampleRate / M;
    const maxVlfBin = Math.min(halfM, Math.floor(0.04 / df));
    for (let sIdx = 0; sIdx < starts.length; sIdx++) {
      const start = starts[sIdx];
      const segSlice = signal.slice(start, start + segLen);
      const linDetrended = linearDetrend(segSlice);
      const detrended = useTarvainen
        ? smoothnessPriorsDetrend(segSlice, sampleRate, 0.030)
        : linDetrended;
      re.fill(0);
      im.fill(0);
      for (let i = 0; i < segLen; i++) {
        re[i] = detrended[i] * hann[i];
      }
      fftRadix2(re, im);
      for (let k = 0; k <= halfM; k++) {
        const magSq = re[k] * re[k] + im[k] * im[k];
        const oneSided = k === 0 || k === halfM ? 1 : 2;
        accPsd[k] += (oneSided * magSq) / norm;
      }
      if (useTarvainen && maxVlfBin > 0) {
        re.fill(0);
        im.fill(0);
        for (let i = 0; i < segLen; i++) {
          re[i] = linDetrended[i] * hann[i];
        }
        fftRadix2(re, im);
        for (let k = 0; k <= maxVlfBin; k++) {
          const magSq = re[k] * re[k] + im[k] * im[k];
          const oneSided = k === 0 || k === halfM ? 1 : 2;
          accVlfPsd[k] += (oneSided * magSq) / norm;
        }
      }
      segCount++;
    }

    const freqs: number[] = [];
    const psd: number[] = [];
    const invSegs = 1 / Math.max(1, segCount);

    for (let k = 0; k <= halfM; k++) {
      const f = k * df;
      if (f > maxFreq + df * 0.5) break;
      freqs.push(f);
      const val = useTarvainen && f < 0.04 ? accVlfPsd[k] : accPsd[k];
      psd.push(val * invSegs);
    }

    return { freqs, psd };
  }

  static analyze(
    rawPsd: number[],
    rawFreqs: number[],
    smoothness?: RhythmSmoothnessCoordinate
  ): SpectralMetrics {
    const len = Math.min(rawFreqs.length, rawPsd.length);
    const psd = rawPsd.slice(0, len).map(v => (Number.isFinite(v) && v >= 0 ? v : 0));
    const freqs = rawFreqs.slice(0, len);
    const validFreqs = freqs.every(Number.isFinite);
    if (freqs.length < 2 || psd.length < 2 || !validFreqs) {
      return {
        vlfPower: 0,
        lfPower: 0,
        hfPower: 0,
        totalPower: 0,
        lfHfRatio: 0,
        lfNu: 0,
        hfNu: 0,
        dominantFreq: 0,
        respRate: 0,
        coherenceScore: 0,
        spectralState: 'CALIBRATING',
        stateDescription: 'Buffering spectral window...',
        stateColor: '#64748b',
        noiseFloor: 0
      };
    }

    const df = freqs[1] - freqs[0];
    const integrateBand = (min: number, max: number) => {
      if (!(max > min) || !(df > 0)) return 0;
      let sum = 0;
      for (let i = 0; i < freqs.length - 1; i++) {
        const f0 = freqs[i];
        const f1 = freqs[i + 1];
        if (f1 <= min || f0 >= max) continue;
        const a = Math.max(min, f0);
        const b = Math.min(max, f1);
        const span = b - a;
        if (span <= 0) continue;
        const p0 = psd[i];
        const p1 = psd[i + 1];
        const tA = (a - f0) / (f1 - f0);
        const tB = (b - f0) / (f1 - f0);
        const pa = p0 + (p1 - p0) * tA;
        const pb = p0 + (p1 - p0) * tB;
        sum += 0.5 * (pa + pb) * span;
      }
      return sum;
    };

    const vlf = integrateBand(0.0033, 0.04);
    const lf = integrateBand(0.04, 0.15);
    const hf = integrateBand(0.15, 0.4);
    const uhf = integrateBand(0.4, 0.5);
    const total = vlf + lf + hf;
    const effectiveTotal = total + uhf;

    // Prefer interior local maxima so monotonic VLF skirts at 0.04 Hz cannot fake a resonance peak
    let maxP = 0;
    let peakF = 0;
    let cohLocalP = 0;
    let cohLocalF = 0;
    let cohEdgeP = 0;
    let cohEdgeF = 0;
    let respMaxP = 0;
    let respPeakF = 0;
    const noiseBins: number[] = [];

    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
      const p = psd[i];
      if (f >= 0.04 && f <= 0.4 && p > maxP) {
        maxP = p;
        peakF = f;
      }
      if (f >= 0.04 && f <= 0.26) {
        if (p > cohEdgeP) {
          cohEdgeP = p;
          cohEdgeF = f;
        }
        const isLocalMax =
          i > 0 && i + 1 < psd.length && p >= psd[i - 1] && p >= psd[i + 1];
        if (isLocalMax && p > cohLocalP) {
          cohLocalP = p;
          cohLocalF = f;
        }
      }
      // Start respiratory search at 0.065 Hz (3.9 bpm) so 4.0-4.7 bpm deep resonance is captured
      if (f >= 0.065 && f <= 0.4 && p > respMaxP) {
        respMaxP = p;
        respPeakF = f;
      }
      if (f > 0.4) {
        noiseBins.push(p);
      }
    }
    const cohPeakF = cohLocalF > 0 ? cohLocalF : cohEdgeF;

    // Resolution-independent coherence: integrated power in +/- 0.015 Hz around resonance peak [0.04..0.26 Hz] / total power,
    // gated by physiological variance floor (excludes flatlines/sub-ms dust) and optional Nyquist-safe HRF smoothness.
    const peakBandPower =
      cohPeakF > 0 ? integrateBand(Math.max(0.04, cohPeakF - 0.015), Math.min(0.275, cohPeakF + 0.015)) : 0;
    const rawRatio = effectiveTotal > 0 ? Math.min(100, (peakBandPower / effectiveTotal) * 100) : 0;
    const ampGate = total <= 0.5 ? 0 : total >= 4.0 ? 1 : (total - 0.5) / 3.5;
    const smoothGate = smoothness ? smoothness.combinedFactor : 1;
    const coherenceScore = rawRatio * ampGate * smoothGate;

    const lfHfSum = lf + hf;
    const lfNu = lfHfSum > 0 ? (lf / lfHfSum) * 100 : 0;
    const hfNu = lfHfSum > 0 ? (hf / lfHfSum) * 100 : 0;
    const noiseFloor = noiseBins.length > 0 ? medianOf(noiseBins) : 0;

    let spectralState = 'VAGAL';
    let stateDescription = 'High-frequency parasympathetic dominance.';
    let stateColor = '#2dd4bf';
    if (peakF < 0.04) {
      spectralState = 'VLF';
      stateDescription = 'Very low frequency thermoregulatory / humic baseline.';
      stateColor = '#f59e0b';
    } else if (peakF <= 0.15) {
      const isResonantBand = peakF >= 0.065 && peakF <= 0.145 && coherenceScore > 50;
      spectralState = isResonantBand ? 'RESONANT' : 'LF_DOMINANT';
      stateDescription = isResonantBand
        ? 'Baroreflex resonance locked near 0.1 Hz.'
        : 'Low-frequency sympathetic / baroreflex activity.';
      stateColor = isResonantBand ? '#38bdf8' : '#a78bfa';
    }

    return {
      vlfPower: vlf,
      lfPower: lf,
      hfPower: hf,
      totalPower: total,
      lfHfRatio: hf > 0 ? lf / hf : 0,
      lfNu,
      hfNu,
      dominantFreq: peakF,
      respRate: (respPeakF || peakF) * 60,
      coherenceScore,
      spectralState,
      stateDescription,
      stateColor,
      noiseFloor
    };
  }
}

export class VagalAnalyzer {
  static process(rawRr: number[], age: number): { metrics: VagalMetrics; visuals: VagalVisuals; nn50: number } {
    const rr = rawRr.filter(v => Number.isFinite(v) && v > 0);
    const safeAge = Number.isFinite(age) ? age : 35;
    if (rr.length < 2) {
      return {
        metrics: {
          rmssd: 0,
          lnRmssd: 0,
          sdnn: 0,
          meanRr: 0,
          meanHr: 0,
          sd1: 0,
          sd2: 0,
          sd1Sd2Ratio: 0,
          pnn50: 0,
          sdsd: 0,
          zScore: 0,
          physioAge: safeAge,
          chronologicalAge: safeAge,
          state: 'CALIBRATING'
        },
        visuals: { rsaWave: [], poincare: [], avgRr: 0 },
        nn50: 0
      };
    }

    const signedDiffs: number[] = [];
    let sqSum = 0;
    let nn50 = 0;
    for (let i = 0; i < rr.length - 1; i++) {
      const diff = rr[i + 1] - rr[i];
      signedDiffs.push(diff);
      sqSum += diff * diff;
      if (Math.abs(diff) > 50) nn50++;
    }

    const rmssd = Math.sqrt(sqSum / signedDiffs.length);
    const sdsd = signedDiffs.length >= 2 ? MathCore.stdDev(signedDiffs) : 0;
    const sdnn = MathCore.stdDev(rr);
    const meanRr = MathCore.mean(rr);
    const meanHr = meanRr > 0 ? 60000 / meanRr : 0;
    const lnRmssd = rmssd > 1 ? Math.log(rmssd) : 0;

    // Exact Poincare geometry (Brennan et al., 2001): SD1 = SDSD / sqrt(2)
    const sd1 = Math.sqrt(0.5 * sdsd * sdsd);
    const sd2 = Math.sqrt(Math.max(0, 2 * sdnn * sdnn - 0.5 * sdsd * sdsd));
    const visuals: VagalVisuals = {
      rsaWave: rr.map((r, i) => ({ i, bpm: r > 0 ? 60000 / r : 0 })),
      poincare: rr.slice(0, -1).map((r, i) => ({ x: r, y: rr[i + 1] })),
      avgRr: meanRr
    };
    const pnn50 = signedDiffs.length > 0 ? (nn50 / signedDiffs.length) * 100 : 0;

    if (rr.length < 16) {
      return {
        metrics: {
          rmssd,
          lnRmssd,
          sdnn,
          meanRr,
          meanHr,
          sd1,
          sd2,
          sd1Sd2Ratio: sd2 > 0 ? sd1 / sd2 : 0,
          pnn50,
          sdsd,
          zScore: 0,
          physioAge: 0,
          chronologicalAge: age,
          state: 'CALIBRATING'
        },
        visuals,
        nn50
      };
    }

    // Fragmentation-guarded biological interpretation (raw rmssd / lnRmssd stay exact)
    const sm = evaluateRhythmSmoothness(rr);
    const effRmssd = Math.max(1, rmssd * sm.smoothnessFactor);
    const effLn = effRmssd > 1 ? Math.log(effRmssd) : 0;
    const vagalAgeEst = vagalAgeFromLn(effLn, 'pooled');
    let physioAge = sm.amplitudeFactor < 0.25 ? 0 : isFinite(vagalAgeEst.age) ? vagalAgeEst.age : safeAge;
    let zScore = sm.amplitudeFactor < 0.25 ? 0 : zScoreFor(effLn, safeAge, 'pooled');
    if (!isFinite(zScore)) zScore = -3.0;
    if (sm.isFragmented) {
      physioAge = Math.max(physioAge, safeAge);
      zScore = Math.min(zScore, 0);
    }
    const state: VagalMetrics['state'] =
      sm.amplitudeFactor < 0.25
        ? 'CALIBRATING'
        : zScore > 0.5 && !sm.isFragmented
          ? 'ELITE'
          : zScore > -0.5
            ? 'NORMAL'
            : 'REDUCED';

    return {
      metrics: {
        rmssd,
        lnRmssd,
        sdnn,
        meanRr,
        meanHr,
        sd1,
        sd2,
        sd1Sd2Ratio: sd2 > 0 ? sd1 / sd2 : 0,
        pnn50,
        sdsd,
        zScore,
        physioAge,
        chronologicalAge: safeAge,
        state
      },
      visuals,
      nn50
    };
  }
}

export class BaevskyAnalyzer {
  static analyze(rawRr: number[]): BaevskyMetrics {
    const rr = rawRr.filter(v => Number.isFinite(v) && v >= 200 && v <= 4000);
    if (rr.length < 20) return { si: 0, amo: 0, mo: 0, mxdm: 0, zone: 'READY' };
    const bins: Record<number, number> = {};
    let modeCount = 0;
    let modeBin = 0;
    let minR = Infinity;
    let maxR = -Infinity;

    for (let i = 0; i < rr.length; i++) {
      const r = rr[i];
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      const bin = Math.floor(r / 50) * 50;
      const count = (bins[bin] || 0) + 1;
      bins[bin] = count;
      if (count > modeCount) {
        modeCount = count;
        modeBin = bin;
      }
    }

    const amo = (modeCount / rr.length) * 100;
    // Bin center of 50ms bin [modeBin, modeBin + 50) in seconds
    const mo = (modeBin + 25) / 1000;
    const mxdm = (maxR - minR) / 1000;
    const si = mo > 0 && mxdm > 0 ? amo / (2 * mo * mxdm) : 0;

    let zone: BaevskyMetrics['zone'] = 'READY';
    if (si > 150) zone = 'STRESS';
    else if (si > 100) zone = 'LOAD';
    else if (si < 50) zone = 'ATHLETE';

    return { si: Math.round(si), amo: Math.round(amo), mo, mxdm, zone };
  }
}

export class MayerAnalyzer {
  static analyze(
    psd: number[],
    freqs: number[],
    band: [number, number] = [0.07, 0.13]
  ): MayerWaveMetrics {
    if (freqs.length < 2) return { power: 0, peakFreq: 0, resonanceScore: 0 };
    const df = freqs[1] - freqs[0];
    let lfPower = 0;
    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
      if (f >= 0.04 && f < 0.15) lfPower += psd[i] * df;
    }
    const a = analyzeMayerBand(freqs, psd, band);

    return {
      power: a.power,
      peakFreq: a.peakFreq,
      resonanceScore: lfPower > 0 ? Math.min(100, (a.power / lfPower) * 100) : 0,
      q: a.q,
      prominence: a.prominence,
      lockScore: a.lockScore
    };
  }
}

export class ComplexityAnalyzer {
  static computeDFA(
    rr: number[],
    type: 'alpha1' | 'alpha2'
  ): { alpha: number; plotData: { x: number; y: number }[] } {
    const minLen = type === 'alpha1' ? 64 : 150;
    if (rr.length < minLen) return { alpha: 1.0, plotData: [] };

    const len = rr.length;
    const mean = MathCore.mean(rr);
    const y = new Float64Array(len);
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += rr[i] - mean;
      y[i] = sum;
    }

    const scales = type === 'alpha1' ? [4, 6, 8, 10, 12, 16] : [16, 20, 24, 32, 40, 48, 64];
    const logScales: number[] = [];
    const logFluctuations: number[] = [];

    // Bidirectional Peng (1994) zero-allocation linear detrending per segment
    for (const n of scales) {
      const segments = Math.floor(len / n);
      if (segments < 2) continue;

      const meanX = (n - 1) / 2;
      const sumXXCentered = (n * (n * n - 1)) / 12;
      let totalVariance = 0;

      for (let s = 0; s < segments; s++) {
        // Forward pass
        const fwdOffset = s * n;
        let sumYf = 0;
        for (let k = 0; k < n; k++) sumYf += y[fwdOffset + k];
        const meanYf = sumYf / n;
        let covXYf = 0;
        for (let k = 0; k < n; k++) {
          covXYf += (k - meanX) * (y[fwdOffset + k] - meanYf);
        }
        const slopef = sumXXCentered > 0 ? covXYf / sumXXCentered : 0;
        const interceptf = meanYf - slopef * meanX;
        let varf = 0;
        for (let k = 0; k < n; k++) {
          const resid = y[fwdOffset + k] - (slopef * k + interceptf);
          varf += resid * resid;
        }
        totalVariance += varf / n;

        // Backward pass to utilize remainder tail beats symmetrically
        const bwdOffset = len - (s + 1) * n;
        let sumYb = 0;
        for (let k = 0; k < n; k++) sumYb += y[bwdOffset + k];
        const meanYb = sumYb / n;
        let covXYb = 0;
        for (let k = 0; k < n; k++) {
          covXYb += (k - meanX) * (y[bwdOffset + k] - meanYb);
        }
        const slopeb = sumXXCentered > 0 ? covXYb / sumXXCentered : 0;
        const interceptb = meanYb - slopeb * meanX;
        let varb = 0;
        for (let k = 0; k < n; k++) {
          const resid = y[bwdOffset + k] - (slopeb * k + interceptb);
          varb += resid * resid;
        }
        totalVariance += varb / n;
      }

      const fluctuation = Math.sqrt(totalVariance / (segments * 2));
      if (fluctuation > 0) {
        logScales.push(Math.log10(n));
        logFluctuations.push(Math.log10(fluctuation));
      }
    }

    if (logFluctuations.length < 2) return { alpha: 1.0, plotData: [] };

    const alpha = MathCore.linearSlope(logScales, logFluctuations);
    const plotData = logScales.map((x, i) => ({ x, y: logFluctuations[i] }));

    return {
      alpha: Math.max(0, Math.min(2.0, safeNum(alpha, 1.0))),
      plotData
    };
  }

  static computeSampEn(rr: number[]): number {
    if (rr.length < 30) return 0;
    const subset = rr.length > 300 ? rr.slice(-300) : rr;
    return safeNum(sampleEntropy(subset, 2, 0.2), 0);
  }

  static computeMSE(rr: number[]): MSEMetrics {
    if (rr.length < 60) return { scales: [], entropy: [], complexityIndex: 0 };
    const subset = rr.length > 300 ? rr.slice(-300) : rr;
    return calculateMSE(subset, 5);
  }

  static computeLLE(rr: number[]): number {
    const subset = rr.length > 200 ? rr.slice(-200) : rr;
    // 3D delay-embedded Rosenstein divergence (m = 3, tau = 1, Theiler >= 6)
    const m = 3;
    const kStep = 4;
    const nVec = subset.length - (m - 1);
    if (nVec < 40) return 0;

    const limit = nVec - kStep;
    let sumLogDiv = 0;
    let count = 0;

    const vecDist = (a: number, b: number) => {
      let s = 0;
      for (let d = 0; d < m; d++) {
        const diff = subset[a + d] - subset[b + d];
        s += diff * diff;
      }
      return Math.sqrt(s);
    };

    for (let i = 0; i < limit; i++) {
      let minDist = Infinity;
      let nearestIdx = -1;
      for (let j = 0; j < limit; j++) {
        if (Math.abs(i - j) < 6) continue;
        const dist = vecDist(i, j);
        if (dist < minDist && dist > 1e-6) {
          minDist = dist;
          nearestIdx = j;
        }
      }
      if (nearestIdx !== -1) {
        const distNext = vecDist(i + kStep, nearestIdx + kStep);
        if (distNext > 1e-6 && minDist > 1e-6) {
          sumLogDiv += Math.log(distNext / minDist);
          count++;
        }
      }
    }
    return count > 0 ? safeNum(sumLogDiv / count / kStep) : 0;
  }
}

export class GeometricAnalyzer {
  static analyze(rawRr: number[]): { hti: number; tinn: number } {
    const rr = rawRr.filter(v => Number.isFinite(v) && v >= 200 && v <= 4000);
    if (rr.length < 20) return { hti: 0, tinn: 0 };
    const binSize = (1 / 128) * 1000; // 7.8125 ms standard Task Force bin width
    const bins = new Map<number, number>();
    let maxCount = 0;
    let modeBin = 0;
    let minBin = Infinity;
    let maxBin = -Infinity;

    for (let i = 0; i < rr.length; i++) {
      const b = Math.floor(rr[i] / binSize);
      const c = (bins.get(b) || 0) + 1;
      bins.set(b, c);
      if (c > maxCount) {
        maxCount = c;
        modeBin = b;
      }
      if (b < minBin) minBin = b;
      if (b > maxBin) maxBin = b;
    }

    if (maxCount <= 0 || !Number.isFinite(minBin) || !Number.isFinite(maxBin)) return { hti: 0, tinn: 0 };
    const hti = rr.length / maxCount;

    // Task Force (1996) Triangular Interpolation of NN histogram (least-squares fit)
    const span = maxBin - minBin + 1;
    if (!Number.isFinite(span) || span <= 0) return { hti: 0, tinn: 0 };
    if (span < 3) {
      return { hti, tinn: span * binSize };
    }
    if (span > 512) {
      return { hti, tinn: Math.min(4000, span * binSize) };
    }

    const hist = new Float64Array(span);
    bins.forEach((count, binIdx) => {
      hist[binIdx - minBin] = count;
    });
    const peakIdx = modeBin - minBin;
    const peakHeight = maxCount;

    // Best left base N in [-pad, peakIdx - 1] and right base M in [peakIdx + 1, span + pad - 1]
    // allowing triangle flanks to extend outside [minRR, maxRR] per Task Force (1996)
    const pad = Math.max(6, Math.ceil(span * 0.45));
    let bestN = -1;
    let minLeftErr = Infinity;
    for (let nIdx = -pad; nIdx < peakIdx; nIdx++) {
      let err = 0;
      const denom = peakIdx - nIdx;
      for (let k = -pad; k < peakIdx; k++) {
        const hVal = k >= 0 ? hist[k] : 0;
        const tri = k <= nIdx ? 0 : (peakHeight * (k - nIdx)) / denom;
        const diff = hVal - tri;
        err += diff * diff;
      }
      if (err < minLeftErr) {
        minLeftErr = err;
        bestN = nIdx;
      }
    }

    let bestM = span;
    let minRightErr = Infinity;
    for (let mIdx = peakIdx + 1; mIdx < span + pad; mIdx++) {
      let err = 0;
      const denom = mIdx - peakIdx;
      for (let k = peakIdx + 1; k < span + pad; k++) {
        const hVal = k < span ? hist[k] : 0;
        const tri = k >= mIdx ? 0 : (peakHeight * (mIdx - k)) / denom;
        const diff = hVal - tri;
        err += diff * diff;
      }
      if (err < minRightErr) {
        minRightErr = err;
        bestM = mIdx;
      }
    }

    const tinn = Math.max(binSize, (bestM - bestN) * binSize);
    return { hti, tinn };
  }
}

export class AsymmetryAnalyzer {
  static analyze(rawRr: number[]) {
    const rr = rawRr.filter(v => Number.isFinite(v) && v > 0);
    if (rr.length < 4) {
      return { porta: 50, guzik: 50, mad: 0, pas: 0, timeIrreversibility: 0 };
    }
    let decel = 0;
    let accel = 0;
    let decelPow = 0;
    let accelPow = 0;
    let cubedDiffSum = 0;
    const diffs: number[] = [];

    for (let i = 0; i < rr.length - 1; i++) {
      const diff = rr[i + 1] - rr[i];
      diffs.push(diff);
      if (diff > 0) {
        decel++;
        decelPow += diff * diff;
      } else if (diff < 0) {
        accel++;
        accelPow += diff * diff;
      }
      cubedDiffSum += diff * diff * diff;
    }

    const nonZeroCount = decel + accel;
    const totalPow = decelPow + accelPow;
    const timeIrreversibility = diffs.length > 0 ? cubedDiffSum / diffs.length / 1000000 : 0;

    // Median Absolute Deviation (ms)
    const med = medianOf(rr);
    const absDevs = rr.map(r => Math.abs(r - med));
    const mad = medianOf(absDevs);

    // Costa et al. (2017) Percentage of Alternating Segments (PAS):
    // Apply 1.05 ms deadband (Polar H10 1 kHz quantization guard) while preserving zero runs
    const DEADBAND_MS = 1.05;
    const signs = diffs.map(d => (d > DEADBAND_MS ? 1 : d < -DEADBAND_MS ? -1 : 0));
    const runLen: number[] = [];
    const runOf: number[] = new Array(signs.length);
    for (let i = 0; i < signs.length; ) {
      let j = i + 1;
      if (signs[i] !== 0) {
        while (j < signs.length && signs[j] === signs[i]) j++;
      } else {
        while (j < signs.length && signs[j] === 0) j++;
      }
      const rIdx = runLen.length;
      runLen.push(j - i);
      for (let k = i; k < j; k++) runOf[k] = rIdx;
      i = j;
    }
    let altPts = 0;
    for (let i = 0; i < signs.length; ) {
      if (signs[i] === 0 || runLen[runOf[i]] !== 1) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j < signs.length && signs[j] !== 0 && runLen[runOf[j]] === 1 && signs[j] !== signs[j - 1]) {
        j++;
      }
      if (j - i >= 4) altPts += j - i;
      i = j;
    }
    const pas = signs.length > 0 ? (altPts / signs.length) * 100 : 0;

    return {
      // Porta Index P% = share of negative delta-RR (accelerations), matching Porta (2008) & poincareAnalysis.ts
      porta: nonZeroCount > 0 ? (accel / nonZeroCount) * 100 : 50,
      guzik: totalPow > 0 ? (decelPow / totalPow) * 100 : 50,
      mad,
      pas,
      timeIrreversibility
    };
  }
}

export class LorenzAnalyzer {
  static analyze(rawRr: number[]): LorenzMetrics {
    const rr = rawRr.filter(v => Number.isFinite(v) && v > 0);
    const points: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < rr.length - 2; i++) {
      points.push({ x: rr[i], y: rr[i + 1], z: rr[i + 2] });
    }
    if (points.length < 20) {
      return { points, dimensionScore: 0, coreDensity: 0, state: 'CALIBRATING' };
    }

    // Use up to last 100 3D points for fast Grassberger-Procaccia D2
    const sub = points.length > 100 ? points.slice(-100) : points;
    const M = sub.length;

    // Centroid & core density (% of points within 1 SD radius of 3D centroid)
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < M; i++) {
      cx += sub[i].x;
      cy += sub[i].y;
      cz += sub[i].z;
    }
    cx /= M;
    cy /= M;
    cz /= M;

    const sd = MathCore.stdDev(rr.slice(-Math.min(rr.length, 102))) || 1;
    let inCore = 0;
    const coreRadius = sd * Math.sqrt(3);
    for (let i = 0; i < M; i++) {
      const dx = sub[i].x - cx;
      const dy = sub[i].y - cy;
      const dz = sub[i].z - cz;
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= coreRadius) inCore++;
    }
    const coreDensity = (inCore / M) * 100;

    // Pairwise Euclidean distances
    const totalPairs = (M * (M - 1)) / 2;
    const radii = [0.25, 0.45, 0.7, 1.0, 1.4, 2.0].map(k => k * sd);
    const counts = new Int32Array(radii.length);

    for (let i = 0; i < M; i++) {
      const pi = sub[i];
      for (let j = i + 1; j < M; j++) {
        const pj = sub[j];
        const dx = pi.x - pj.x;
        const dy = pi.y - pj.y;
        const dz = pi.z - pj.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        for (let rIdx = 0; rIdx < radii.length; rIdx++) {
          if (dist < radii[rIdx]) counts[rIdx]++;
        }
      }
    }

    const logR: number[] = [];
    const logC: number[] = [];
    for (let rIdx = 0; rIdx < radii.length; rIdx++) {
      const c = counts[rIdx] / totalPairs;
      if (c > 0.005 && c < 0.98) {
        logR.push(Math.log(radii[rIdx]));
        logC.push(Math.log(c));
      }
    }

    const rawD2 = logR.length >= 2 ? MathCore.linearSlope(logR, logC) : 1.0;
    const dimensionScore = Math.max(0.5, Math.min(3.0, safeNum(rawD2, 1.0)));

    let state: LorenzMetrics['state'] = 'FRACTAL';
    if (dimensionScore < 1.2) state = 'LINEAR';
    else if (dimensionScore > 2.2) state = 'SCATTERED';

    return {
      points,
      dimensionScore,
      coreDensity,
      state
    };
  }
}

export class HarmonicAnalyzer {
  static analyze(rawRr: number[], tuning: string): HarmonicMetrics {
    const rr = rawRr.filter(v => Number.isFinite(v) && v > 0);
    if (rr.length < 2) {
      return {
        currentInterval: null,
        history: [],
        consonanceScore: 0,
        rootNote: 'C',
        tuningSystem: tuning as TuningSystem
      };
    }
    const r1 = rr[rr.length - 2];
    const r2 = rr[rr.length - 1];
    if (r1 <= 0 || r2 <= 0) {
      return {
        currentInterval: null,
        history: [],
        consonanceScore: 0,
        rootNote: 'C',
        tuningSystem: tuning as TuningSystem
      };
    }

    const ratio = r1 > r2 ? r1 / r2 : r2 / r1;
    const isEqual = tuning === 'EQUAL_TEMPERAMENT' || tuning === '432_HZ';
    const isPyth = tuning === 'PYTHAGOREAN';
    const intervals = isEqual
      ? [
          { name: 'Unison', ratio: 1.0, consonant: true },
          { name: 'Minor 2nd', ratio: Math.pow(2, 1 / 12), consonant: false },
          { name: 'Major 2nd', ratio: Math.pow(2, 2 / 12), consonant: true },
          { name: 'Minor 3rd', ratio: Math.pow(2, 3 / 12), consonant: true },
          { name: 'Major 3rd', ratio: Math.pow(2, 4 / 12), consonant: true },
          { name: 'Perf 4th', ratio: Math.pow(2, 5 / 12), consonant: true },
          { name: 'Tritone', ratio: Math.pow(2, 6 / 12), consonant: false },
          { name: 'Perf 5th', ratio: Math.pow(2, 7 / 12), consonant: true },
          { name: 'Minor 6th', ratio: Math.pow(2, 8 / 12), consonant: true },
          { name: 'Phi (Min 6th)', ratio: 1.6180339887, consonant: true },
          { name: 'Major 6th', ratio: Math.pow(2, 9 / 12), consonant: true },
          { name: 'Minor 7th', ratio: Math.pow(2, 10 / 12), consonant: false },
          { name: 'Major 7th', ratio: Math.pow(2, 11 / 12), consonant: false },
          { name: 'Octave', ratio: 2.0, consonant: true }
        ]
      : isPyth
        ? [
            { name: 'Unison', ratio: 1.0, consonant: true },
            { name: 'Minor 2nd', ratio: 256 / 243, consonant: false },
            { name: 'Major 2nd', ratio: 9 / 8, consonant: true },
            { name: 'Minor 3rd', ratio: 32 / 27, consonant: true },
            { name: 'Major 3rd', ratio: 81 / 64, consonant: true },
            { name: 'Perf 4th', ratio: 4 / 3, consonant: true },
            { name: 'Tritone', ratio: 729 / 512, consonant: false },
            { name: 'Perf 5th', ratio: 3 / 2, consonant: true },
            { name: 'Minor 6th', ratio: 128 / 81, consonant: true },
            { name: 'Phi (Min 6th)', ratio: 1.6180339887, consonant: true },
            { name: 'Major 6th', ratio: 27 / 16, consonant: true },
            { name: 'Minor 7th', ratio: 16 / 9, consonant: false },
            { name: 'Major 7th', ratio: 243 / 128, consonant: false },
            { name: 'Octave', ratio: 2.0, consonant: true }
          ]
        : [
            { name: 'Unison', ratio: 1.0, consonant: true },
            { name: 'Minor 2nd', ratio: 16 / 15, consonant: false },
            { name: 'Major 2nd', ratio: 9 / 8, consonant: true },
            { name: 'Minor 3rd', ratio: 6 / 5, consonant: true },
            { name: 'Major 3rd', ratio: 5 / 4, consonant: true },
            { name: 'Perf 4th', ratio: 4 / 3, consonant: true },
            { name: 'Tritone', ratio: 45 / 32, consonant: false },
            { name: 'Perf 5th', ratio: 3 / 2, consonant: true },
            { name: 'Minor 6th', ratio: 8 / 5, consonant: true },
            { name: 'Phi (Min 6th)', ratio: 1.6180339887, consonant: true },
            { name: 'Major 6th', ratio: 5 / 3, consonant: true },
            { name: 'Minor 7th', ratio: 9 / 5, consonant: false },
            { name: 'Major 7th', ratio: 15 / 8, consonant: false },
            { name: 'Octave', ratio: 2.0, consonant: true }
          ];

    let nearest = intervals[0];
    let minAbsCents = Infinity;
    let bestSignedCents = 0;
    for (const deg of intervals) {
      const c = 1200 * Math.log2(ratio / deg.ratio);
      if (Math.abs(c) < minAbsCents) {
        minAbsCents = Math.abs(c);
        bestSignedCents = c;
        nearest = deg;
      }
    }
    const isConsonant = nearest.consonant && minAbsCents <= 35;
    const cents = bestSignedCents;
    const accuracy = Math.max(0, 100 - minAbsCents * 2);
    return {
      currentInterval: {
        ratio,
        name: isConsonant ? nearest.name : 'Dissonant',
        cents,
        accuracy,
        // True instantaneous beat frequencies in Hz (1000 / RR_ms), not BPM
        baseHz: 1000 / r1,
        targetHz: 1000 / r2
      },
      history: [],
      consonanceScore: !isConsonant ? Math.max(10, 40 - minAbsCents * 0.5) : Math.max(0, 90 - minAbsCents),
      rootNote: 'C',
      tuningSystem: tuning as TuningSystem
    };
  }
}

export class RecursionAnalyzer {
  static analyze(psd: number[], freqs: number[], _bpm: number, peakFreq: number): RecursionMetrics {
    const peaks: { f: number; p: number }[] = [];
    for (let i = 1; i < psd.length - 1; i++) {
      if (freqs[i] >= 0.03 && psd[i] > psd[i - 1] && psd[i] > psd[i + 1] && psd[i] > 0.001) {
        peaks.push({ f: freqs[i], p: psd[i] });
      }
    }
    let phiMatches = 0;
    let phiRatio = 0;
    if (peaks.length >= 2) {
      peaks.sort((a, b) => b.p - a.p);
      const f1 = peaks[0].f;
      if (f1 > 0) {
        const target = f1 * PHI;
        const match = peaks.find(p => Math.abs(p.f - target) < 0.03);
        if (match) {
          phiMatches++;
          phiRatio = match.f / f1;
          const target2 = match.f * PHI;
          if (peaks.find(p => Math.abs(p.f - target2) < 0.04)) {
            phiMatches++;
          }
        }
      }
    }
    const isCoherent = phiMatches > 0;
    return {
      fundamentalFreq: peakFreq,
      fractalTargets: [peakFreq, peakFreq * PHI, peakFreq * PHI * PHI],
      recursionScore: phiMatches >= 2 ? 0.95 : phiMatches === 1 ? 0.75 : 0.2,
      isCoherent,
      internal: {
        phiRatio: phiRatio || (isCoherent ? PHI : 1.0),
        depth: phiMatches + 1
      }
    };
  }
}

export class SchumannAnalyzer {
  static analyze(bpm: number): AlphaMetrics {
    const f = bpm / 60;
    if (!f || f <= 0) {
      return {
        schumannScore: 0,
        isLocked: false,
        brainState: 'CALIBRATING',
        voiceMessage: 'Acquiring Signal...',
        bestLockType: 'NONE',
        bestLockHarmonic: 0,
        targetFreq: 7.83,
        currentFreq: 0,
        schumannTarget: 7.83,
        schumannDeviation: 999
      };
    }

    const targets: { type: AlphaMetrics['bestLockType']; freq: number }[] = [
      { type: 'SCHUMANN', freq: 7.83 },
      { type: 'HARMONIC', freq: 7.83 * 1.5 },
      { type: 'PHI', freq: 7.83 * PHI }
    ];

    let globalBestDev = 999;
    let globalBestHarmonic = 1;
    let globalBestType: AlphaMetrics['bestLockType'] = 'NONE';
    let globalTargetFreq = 7.83;

    // Cap to physical low-order harmonics (h = 1..8) to eliminate Dirichlet multi-multiple numerology
    for (const t of targets) {
      for (let h = 1; h <= 8; h++) {
        const harmonicFreq = f * h;
        const dev = Math.abs(harmonicFreq - t.freq);
        if (dev < globalBestDev) {
          globalBestDev = dev;
          globalBestHarmonic = h;
          globalBestType = t.type;
          globalTargetFreq = t.freq;
        }
      }
    }

    const score = Math.max(0, 100 - globalBestDev * 100);
    return {
      schumannScore: score,
      isLocked: score > 80,
      brainState: score > 80 ? 'PHASE LOCKED' : 'DRIFTING',
      voiceMessage: score > 80 ? `Harmonic Bridge: ${globalBestType}` : 'Searching for Grid...',
      bestLockType: globalBestType,
      bestLockHarmonic: globalBestHarmonic,
      targetFreq: globalTargetFreq,
      currentFreq: f,
      schumannTarget: globalTargetFreq,
      schumannDeviation: globalBestDev
    };
  }
}

export class CarrierWaveAnalyzer {
  qtc: number = 0;
  qrsDuration: number = 0;
  rawEcgBuffer: { t: number; v: number }[] = [];
  tWaveAmps: number[] = [];
  rWaveAmps: number[] = [];
  alternansVolts: number = 0;
  beatCount: number = 0;
  /** Clean (non-ectopic) beats with baseline-corrected R amplitude, for envelope/EDR analysis. */
  envelopeBeats: EnvelopeBeat[] = [];
  ectopicCount: number = 0;
  private lastBeatEctopic = false;
  private recentRr: number[] = [];
  private qtIntervalsMs: number[] = [];
  private qtPairedRrMs: number[] = [];

  private lastRTime = 0;
  private pendingQrsTime = 0;

  getQtHistory(): { qt: number[]; rr: number[] } {
    return { qt: [...this.qtIntervalsMs], rr: [...this.qtPairedRrMs] };
  }

  processSample(mv: number, time: number): CarrierWaveMetrics | null {
    this.rawEcgBuffer.push({ t: time, v: mv });
    if (this.rawEcgBuffer.length > 1200) this.rawEcgBuffer.shift();
    // Measure pending beat's full symmetric QRS window once samples through [pendingR + 60 ms] have arrived
    if (this.pendingQrsTime > 0 && time >= this.pendingQrsTime + 65) {
      this.measureQrsWindow(this.pendingQrsTime);
      this.pendingQrsTime = 0;
    }
    return null;
  }

  private measureQrsWindow(beatTime: number) {
    const rStart = beatTime - 60;
    const rEnd = beatTime + 60;
    const rWindow = this.rawEcgBuffer.filter(s => s.t >= rStart && s.t <= rEnd);
    if (rWindow.length <= 3) return;

    // Isoelectric reference: median of PR segment (~120-50 ms before R)
    const pr: number[] = [];
    for (let i = 0; i < this.rawEcgBuffer.length; i++) {
      const s = this.rawEcgBuffer[i];
      if (s.t >= beatTime - 120 && s.t <= beatTime - 50) pr.push(s.v);
    }
    const iso = pr.length >= 3 ? median(pr) : 0;

    // Polarity-normalized peak search + Pagani 3-point parabolic vertex interpolation (< 250 Hz)
    let rMaxAbs = -Infinity;
    let rMaxIdx = 0;
    for (let i = 0; i < rWindow.length; i++) {
      const mag = Math.abs(rWindow[i].v - iso);
      if (mag > rMaxAbs) {
        rMaxAbs = mag;
        rMaxIdx = i;
      }
    }
    if (!isFinite(rMaxAbs)) return;

    let rMaxTime = rWindow[rMaxIdx].t;
    let ampCorr = rMaxAbs;
    if (rMaxIdx > 0 && rMaxIdx < rWindow.length - 1) {
      const sgn = Math.sign(rWindow[rMaxIdx].v - iso) || 1;
      const ym = (rWindow[rMaxIdx - 1].v - iso) * sgn;
      const y0 = (rWindow[rMaxIdx].v - iso) * sgn;
      const yp = (rWindow[rMaxIdx + 1].v - iso) * sgn;
      const dtMs = rWindow[rMaxIdx + 1].t - rWindow[rMaxIdx].t;
      if (dtMs > 0 && dtMs < 30) {
        const fsEst = 1000 / dtMs;
        const fit = parabolicRPeakFit(ym, y0, yp, rWindow[rMaxIdx].t, fsEst);
        if (fit.applied) {
          rMaxTime = fit.refinedTimeMs;
          ampCorr = Math.abs(fit.refinedAmp);
        }
      }
    }

    const rr = this.lastRTime > 0 && rMaxTime > this.lastRTime ? rMaxTime - this.lastRTime : 0;
    const rrMed = this.recentRr.length >= 4 ? median(this.recentRr) : 0;
    const ectopic = rr > 0 && rrMed > 0 && Math.abs(rr - rrMed) / rrMed > 0.2;
    if (rr > 250 && rr < 2200) {
      this.recentRr.push(rr);
      if (this.recentRr.length > 12) this.recentRr.shift();
    }
    this.lastBeatEctopic = ectopic;

    if (ectopic) {
      this.ectopicCount++;
    } else if (ampCorr > 0.02) {
      this.rWaveAmps.push(ampCorr);
      if (this.rWaveAmps.length > 100) this.rWaveAmps.shift();
      if (rr > 300 && rr < 2000) {
        this.envelopeBeats.push({ t: rMaxTime, amp: ampCorr, rr });
        if (this.envelopeBeats.length > 96) this.envelopeBeats.shift();
      }
    }

    // Symmetric full-width half-maximum across BOTH sides of R-peak
    const threshold = rMaxAbs * 0.5;
    let leftT = rMaxTime;
    for (let i = rWindow.length - 1; i >= 0; i--) {
      if (rWindow[i].t < rMaxTime && Math.abs(rWindow[i].v - iso) < threshold) {
        leftT = rWindow[i].t;
        break;
      }
    }
    let rightT = rMaxTime;
    for (let i = 0; i < rWindow.length; i++) {
      if (rWindow[i].t > rMaxTime && Math.abs(rWindow[i].v - iso) < threshold) {
        rightT = rWindow[i].t;
        break;
      }
    }
    const fwhm = rightT - leftT;
    if (fwhm > 10) {
      this.qrsDuration = Math.min(180, Math.max(60, fwhm * 1.6));
    }
  }

  onBeat(beatTime: number) {
    this.beatCount++;
    if (this.rawEcgBuffer.length < 16) {
      this.lastRTime = beatTime;
      return;
    }

    // Flush any pending QRS window if not yet processed
    if (this.pendingQrsTime > 0 && beatTime > this.pendingQrsTime + 60) {
      this.measureQrsWindow(this.pendingQrsTime);
      this.pendingQrsTime = 0;
    }

    // Search for previous beat's T-wave & descending-tangent T-end relative to lastRTime
    let tPeakTime = 0;
    let tEndTime = 0;
    if (this.lastRTime > 0) {
      const prPrev: number[] = [];
      for (let i = 0; i < this.rawEcgBuffer.length; i++) {
        const s = this.rawEcgBuffer[i];
        if (s.t >= this.lastRTime - 120 && s.t <= this.lastRTime - 50) prPrev.push(s.v);
      }
      const isoPrev = prPrev.length >= 3 ? median(prPrev) : 0;

      const winStart = this.lastRTime + 120;
      const winEnd = Math.min(beatTime - 80, this.lastRTime + 480);
      if (winEnd > winStart) {
        const tPts: { t: number; v: number }[] = [];
        let maxAbsV = -Infinity;
        let peakIdx = -1;
        for (let i = 0; i < this.rawEcgBuffer.length; i++) {
          const s = this.rawEcgBuffer[i];
          if (s.t >= winStart && s.t <= winEnd) {
            const dev = s.v - isoPrev;
            tPts.push({ t: s.t, v: dev });
            if (Math.abs(dev) > maxAbsV) {
              maxAbsV = Math.abs(dev);
              tPeakTime = s.t;
              peakIdx = tPts.length - 1;
            }
          }
        }
        if (tPts.length >= 4 && peakIdx >= 0 && isFinite(maxAbsV)) {
          const tSign = tPts[peakIdx].v >= 0 ? 1 : -1;
          this.tWaveAmps.push(tPts[peakIdx].v);
          if (this.tWaveAmps.length > 16) this.tWaveAmps.shift();

          // Descending-tangent T-end (Lepeschkin/Surawicz): steepest downslope after T-peak extrapolated to isoelectric line
          let bestSlope = 0;
          let bestIdx = -1;
          for (let k = peakIdx; k < tPts.length - 1; k++) {
            const dt = tPts[k + 1].t - tPts[k].t;
            if (dt <= 0) continue;
            const downSlope = ((tPts[k].v - tPts[k + 1].v) * tSign) / dt;
            if (downSlope > bestSlope) {
              bestSlope = downSlope;
              bestIdx = k;
            }
          }
          if (bestIdx >= 0 && bestSlope > 1e-5) {
            const midT = 0.5 * (tPts[bestIdx].t + tPts[bestIdx + 1].t);
            const midVal = 0.5 * (tPts[bestIdx].v + tPts[bestIdx + 1].v) * tSign;
            const rawEnd = midT + Math.max(0, midVal / bestSlope);
            tEndTime = Math.min(tPeakTime + 145, Math.max(tPeakTime + 55, rawEnd));
          } else {
            tEndTime = tPeakTime + 90;
          }

          // T-Wave Alternans (uV): mean absolute difference between consecutive odd/even T-wave peaks
          if (this.tWaveAmps.length >= 4) {
            const n = this.tWaveAmps.length;
            let oddSum = 0;
            let oddCnt = 0;
            let evenSum = 0;
            let evenCnt = 0;
            for (let k = Math.max(0, n - 8); k < n; k++) {
              if (k % 2 === 0) {
                evenSum += this.tWaveAmps[k];
                evenCnt++;
              } else {
                oddSum += this.tWaveAmps[k];
                oddCnt++;
              }
            }
            if (oddCnt > 0 && evenCnt > 0) {
              this.alternansVolts = Math.abs(evenSum / evenCnt - oddSum / oddCnt) * 1000;
            }
          }
        }
      }
    }

    // Queue QRS measurement so both pre-R and post-R (+60 ms) samples are present before FWHM
    const latestBufT = this.rawEcgBuffer[this.rawEcgBuffer.length - 1]?.t ?? 0;
    if (latestBufT >= beatTime + 60) {
      this.measureQrsWindow(beatTime);
      this.pendingQrsTime = 0;
    } else {
      this.pendingQrsTime = beatTime;
    }

    // Bazett QTc (ms) & Beat-to-Beat QT History for Berger QTVI (Q-onset ~ lastR - 35 ms to tangent T-end)
    if (this.lastRTime > 0 && tEndTime > this.lastRTime) {
      const rawQT = tEndTime - (this.lastRTime - 35);
      const rr = beatTime - this.lastRTime;
      if (rr > 250 && rr < 2200 && rawQT >= 200 && rawQT <= 640) {
        this.qtc = rawQT / Math.sqrt(rr / 1000);
        this.qtIntervalsMs.push(rawQT);
        this.qtPairedRrMs.push(rr);
        if (this.qtIntervalsMs.length > 128) {
          this.qtIntervalsMs.shift();
          this.qtPairedRrMs.shift();
        }
      }
    }
    this.lastRTime = beatTime;
  }

  getBeatParity(): 'ODD' | 'EVEN' {
    return this.beatCount % 2 === 0 ? 'EVEN' : 'ODD';
  }

  getMetrics(): CarrierWaveMetrics {
    if (this.rWaveAmps.length < 6) {
      return {
        status: 'BUFFERING',
        amplitude_mv: 0,
        jitter_percent: 0,
        integrity_score: 0,
        state: 'BUFFERING',
        message: 'Buffering Signal...',
        envelopeBuffer: [...this.rWaveAmps],
        qtc: this.qtc,
        qrsDuration: this.qrsDuration,
        ectopicCount: this.ectopicCount
      };
    }
    const a = analyzeCarrierEnvelope(this.envelopeBeats.slice(-64));
    const state = classifyCarrier(a.jitterPercent);
    const currentAmp = this.rWaveAmps[this.rWaveAmps.length - 1];
    const settled = this.envelopeBeats.filter(
      b => b.t >= (this.envelopeBeats[this.envelopeBeats.length - 1]?.t ?? 0) - 60000
    );
    return {
      status: this.lastBeatEctopic ? 'ECTOPIC_IGNORED' : 'ACTIVE',
      amplitude_mv: currentAmp,
      jitter_percent: Math.min(100, a.jitterPercent),
      integrity_score: integrityFromJitter(a.jitterPercent),
      state,
      message:
        state === 'LOCKED' ? 'Carrier Locked' : state === 'JITTER' ? 'Carrier Jitter' : 'Carrier Fractured',
      envelopeBuffer: this.envelopeBeats.length >= 4
        ? this.envelopeBeats.slice(-64).map(b => b.amp)
        : this.rWaveAmps.slice(-64),
      envelopeTimes: this.envelopeBeats.slice(-64).map(b => b.t),
      qtc: this.qtc,
      qrsDuration: this.qrsDuration,
      cv_percent: a.cvPercent,
      edrBpm: a.edrBpm,
      edrPower: a.edrPower,
      modulationIndex: a.modulationIndex,
      rsaCoupling: a.rsaCoupling,
      rsaPhaseLagDeg: a.rsaPhaseLagDeg,
      ectopicCount: this.ectopicCount,
      settledAmp_mv: settled.length ? settled.reduce((s, b) => s + b.amp, 0) / settled.length : currentAmp,
      settledBeats: settled.length
    };
  }
}

export class ZeroPointAnalyzer {
  ecgBuffer: { t: number; v: number }[] = [];
  currentMetrics: ZeroPointMetrics = {
    status: 'CALIBRATING',
    zero_score: 0,
    refraction_index: 0,
    noise_level_mv: 0,
    diastole_duration_ms: 0,
    electrical_stillness: 0,
    mechanical_stillness: 100,
    bpm: 0,
    orbit_radius: 0,
    phase: 'IDLE',
    state: 'CALIBRATING',
    message: 'Initializing...',
    lastBeatTimestamp: 0
  };
  lastRPeak = 0;
  private lastSampleT = 0;
  private estFs = 130;
  // Cascaded 50 Hz + 60 Hz biquad notch states (Transposed Direct Form II) so mains hum
  // is rejected instead of misattributed to thoracic EMG tension.
  private n50z1 = 0;
  private n50z2 = 0;
  private n60z1 = 0;
  private n60z2 = 0;

  private applyNotch(x: number, f0: number, fs: number, which: 50 | 60): number {
    if (fs <= f0 * 2.15) return x;
    const w0 = (2 * Math.PI * f0) / fs;
    const c = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * 8);
    const a0 = 1 + alpha;
    const b0 = 1 / a0;
    const b1 = (-2 * c) / a0;
    const b2 = 1 / a0;
    const a1 = (-2 * c) / a0;
    const a2 = (1 - alpha) / a0;
    if (which === 50) {
      const y = b0 * x + this.n50z1;
      this.n50z1 = b1 * x - a1 * y + this.n50z2;
      this.n50z2 = b2 * x - a2 * y;
      return y;
    }
    const y = b0 * x + this.n60z1;
    this.n60z1 = b1 * x - a1 * y + this.n60z2;
    this.n60z2 = b2 * x - a2 * y;
    return y;
  }

  processSample(mv: number, timestamp: number) {
    if (!Number.isFinite(mv) || !Number.isFinite(timestamp)) return;
    if (this.lastSampleT > 0) {
      const dt = timestamp - this.lastSampleT;
      if (dt > 2 && dt < 50) {
        const instFs = 1000 / dt;
        this.estFs = this.estFs * 0.95 + instFs * 0.05;
      } else if (dt < -1000) {
        this.ecgBuffer = [];
        this.n50z1 = this.n50z2 = this.n60z1 = this.n60z2 = 0;
      }
    }
    this.lastSampleT = timestamp;
    let filtered = this.applyNotch(mv, 50, this.estFs, 50);
    filtered = this.applyNotch(filtered, 60, this.estFs, 60);
    this.ecgBuffer.push({ t: timestamp, v: filtered });
    if (this.ecgBuffer.length > 1200) this.ecgBuffer.shift();
  }

  onBeat(timestamp: number) {
    if (this.lastRPeak > 0) {
      const rrMs = timestamp - this.lastRPeak;
      // Ignore implausible RR spikes (<250ms or >2500ms)
      if (rrMs >= 250 && rrMs <= 2500) {
        const bpm = Math.round((60000 / rrMs) * 10) / 10;
        // Rate-adapted physiological QT duration (Bazett: 390 ms * sqrt(RR_sec))
        const qtEstMs = Math.min(440, Math.max(260, Math.round(390 * Math.sqrt(rrMs / 1000))));
        const diastoleStart = this.lastRPeak + qtEstMs + 45;
        // End strictly BEFORE P-wave onset (-200 ms before next R-peak, excluding -180..-80 ms P-wave)
        const diastoleEnd = timestamp - 200;
        const diastoleDurationMs = Math.max(0, Math.round(diastoleEnd - diastoleStart));

        if (diastoleEnd > diastoleStart) {
          const pts: { t: number; v: number }[] = [];
          for (let i = 0; i < this.ecgBuffer.length; i++) {
            const s = this.ecgBuffer[i];
            if (s.t >= diastoleStart && s.t <= diastoleEnd) pts.push(s);
          }

          if (pts.length >= 6) {
            // Linear detrending across true TP segment isolates EMG/electrical floor from slow breathing drift
            let sumT = 0;
            let sumV = 0;
            for (let i = 0; i < pts.length; i++) {
              sumT += pts[i].t;
              sumV += pts[i].v;
            }
            const meanT = sumT / pts.length;
            const meanV = sumV / pts.length;
            let covTV = 0;
            let varT = 0;
            for (let i = 0; i < pts.length; i++) {
              const dt = pts[i].t - meanT;
              covTV += dt * (pts[i].v - meanV);
              varT += dt * dt;
            }
            const slope = varT > 1e-6 ? covTV / varT : 0;
            let residSq = 0;
            for (let i = 0; i < pts.length; i++) {
              const pred = meanV + slope * (pts[i].t - meanT);
              const resid = pts[i].v - pred;
              residSq += resid * resid;
            }
            const detrendedRms = Math.sqrt(residSq / pts.length);
            // Account for Polar H10 14-bit textile-strap AFE baseline (~8 uV floor) over an 80 uV physiological ceiling
            const excessNoiseMv = Math.max(0, detrendedRms - 0.008);
            const rawRefraction = Math.min(100, Math.max(0, (excessNoiseMv / 0.072) * 100));
            const prevRef =
              this.currentMetrics.status === 'ACTIVE'
                ? this.currentMetrics.refraction_index
                : rawRefraction;
            const refraction = prevRef * 0.35 + rawRefraction * 0.65;
            const electricalStillness = Math.max(0, 100 - refraction);

            this.currentMetrics = {
              status: 'ACTIVE',
              zero_score: electricalStillness,
              refraction_index: refraction,
              noise_level_mv: detrendedRms,
              target_floor_mv: 0.008,
              diastole_duration_ms: diastoleDurationMs,
              electrical_stillness: Math.round(electricalStillness),
              mechanical_stillness: this.currentMetrics.mechanical_stillness ?? 100,
              bpm,
              orbit_radius: refraction,
              phase: bpm > 95 ? 'REFRACTORY' : 'MEASURING',
              // Unified with ZeroPointModule LOCK_THRESHOLD = 82% (refraction <= 18)
              state: refraction <= 18 ? 'ZERO_POINT' : refraction < 40 ? 'RIPPLES' : 'TURBULENCE',
              message:
                bpm > 95
                  ? 'High BPM Gating'
                  : refraction <= 18
                    ? 'Vacuum Locked'
                    : refraction < 40
                      ? 'Mild Baseline Ripples'
                      : 'Noise Detected',
              lastBeatTimestamp: timestamp
            };
          } else {
            this.currentMetrics = {
              ...this.currentMetrics,
              bpm,
              diastole_duration_ms: diastoleDurationMs,
              phase: bpm > 95 ? 'REFRACTORY' : this.currentMetrics.phase,
              lastBeatTimestamp: timestamp
            };
          }
        } else {
          this.currentMetrics = {
            ...this.currentMetrics,
            bpm,
            diastole_duration_ms: 0,
            phase: 'REFRACTORY',
            state: 'TURBULENCE',
            message: 'High BPM Gating',
            lastBeatTimestamp: timestamp
          };
        }
      }
    }
    this.lastRPeak = timestamp;
  }

  getMetrics(accRmsG: number = 0): ZeroPointMetrics {
    if (this.currentMetrics.status === 'CALIBRATING') {
      return { ...this.currentMetrics };
    }
    const electricalStability = Math.max(0, 100 - this.currentMetrics.refraction_index);
    // Sample-rate-invariant windowed high-pass thoracic ACC RMS (G): <= 0.015 G is still, >= 0.12 G is moving
    const excessAccG = Math.max(0, accRmsG - 0.012);
    const mechanicalStillness = Math.max(0, 100 - Math.min(100, (excessAccG / 0.108) * 100));
    const totalVacuum = (electricalStability * mechanicalStillness) / 100;
    return {
      ...this.currentMetrics,
      zero_score: totalVacuum,
      electrical_stillness: Math.round(electricalStability),
      mechanical_stillness: Math.round(mechanicalStillness)
    };
  }
}

export class SomaticAnalyzer {
  processBeat(_rr: number): SomaticMetrics {
    return {
      status: 'ACTIVE',
      progress: 100,
      currentNoise: 0,
      noiseRatio: 0,
      score: 95,
      state: 'TUNED',
      message: 'Low Tension',
      internal: { jerk: 0, tension: 0.1, kinetic: 0, sway: 0, resp: 0, impulse: 0 }
    };
  }
}

export class LMSFilter {
  private weights: number[];
  private learningRate: number;
  private order: number;
  private buffer: number[];
  constructor(order: number = 32, learningRate: number = 0.01) {
    this.order = order;
    this.learningRate = learningRate;
    this.weights = new Array(order).fill(0);
    this.buffer = new Array(order).fill(0);
  }
  process(primary: number, reference: number): { clean: number; noiseEst: number } {
    this.buffer.pop();
    this.buffer.unshift(reference);
    let y = 0;
    for (let i = 0; i < this.order; i++) y += this.weights[i] * this.buffer[i];
    const e = primary - y;
    for (let i = 0; i < this.order; i++) this.weights[i] += 2 * this.learningRate * e * this.buffer[i];
    return { clean: e, noiseEst: y };
  }
}

export class WaveletAnalyzer {
  /**
   * 4-level orthonormal Haar Discrete Wavelet Transform on last 128 ECG samples.
   * Produces true d3 (16 samples), d4 (8 samples), and a4 (8 samples).
   */
  static analyze(signal: number[]): WaveletMetrics {
    if (!signal || signal.length < 128) {
      return { d3Energy: 0, d4Energy: 0, a4Energy: 0, pvcIndex: 0 };
    }
    const INV_SQRT2 = Math.SQRT1_2;
    const data = signal.slice(-128);

    const decompose = (arr: number[]) => {
      const approx: number[] = [];
      const detail: number[] = [];
      for (let i = 0; i + 1 < arr.length; i += 2) {
        approx.push((arr[i] + arr[i + 1]) * INV_SQRT2);
        detail.push((arr[i] - arr[i + 1]) * INV_SQRT2);
      }
      return { approx, detail };
    };

    const l1 = decompose(data); // 64
    const l2 = decompose(l1.approx); // 32
    const l3 = decompose(l2.approx); // 16 -> d3
    const l4 = decompose(l3.approx); // 8  -> d4, a4

    const rmsScaled = (arr: number[]) => {
      if (arr.length === 0) return 0;
      let sq = 0;
      for (let i = 0; i < arr.length; i++) sq += arr[i] * arr[i];
      return Math.sqrt(sq / arr.length) * 100;
    };

    const d3Energy = rmsScaled(l3.detail);
    const d4Energy = rmsScaled(l4.detail);
    const a4Energy = rmsScaled(l4.approx);
    const total = d3Energy + d4Energy + a4Energy;
    const pvcIndex = total > 0 ? Math.min(100, (d4Energy / total) * 100) : 0;

    return { d3Energy, d4Energy, a4Energy, pvcIndex };
  }
}

export class FeatureExtractor {
  compute(rawAcc: number[], rawEcg: number[]): MLFeatures {
    const accBuffer = rawAcc.filter(Number.isFinite);
    const ecgBuffer = rawEcg.filter(Number.isFinite);
    return {
      zcrAcc: MathCore.zeroCrossingRate(accBuffer),
      zcrEcg: MathCore.zeroCrossingRate(ecgBuffer),
      kurtosisAcc: MathCore.kurtosis(accBuffer),
      kurtosisEcg: MathCore.kurtosis(ecgBuffer),
      skewAcc: MathCore.skewness(accBuffer),
      skewEcg: MathCore.skewness(ecgBuffer),
      jerkMetric: MathCore.stdDev(accBuffer)
    };
  }
}

export class AdvancedBioMetrics {
  analyzeCognitive(hfPower: number, accActivity: number, lfPower: number = 0, respRateBpm: number = 12): CognitiveMetrics {
    if ((!Number.isFinite(hfPower) || hfPower <= 0) && (!Number.isFinite(lfPower) || lfPower <= 0)) {
      return {
        capacitance: 0,
        state: 'CALIBRATING',
        flowCoherence: 0
      };
    }
    // During slow paced breathing (< 9 bpm), RSA shifts from HF into LF; use total RSA power so resonance is not penalized as overload.
    const effectiveVagalPower = respRateBpm > 0 && respRateBpm < 9 ? hfPower + lfPower : hfPower;
    const vagalReserve = Math.min(1, effectiveVagalPower / 1000);
    const cost = Math.min(1, Math.max(0, accActivity - 0.015) * 4);
    const capacitance = vagalReserve * (1 - cost) * 100;
    return {
      capacitance,
      state: capacitance < 30 ? 'OVERLOAD' : capacitance > 70 ? 'FLOW' : 'FOCUSED',
      flowCoherence: vagalReserve * 100
    };
  }
  updateFunctional(_bpm: number, _accY: number): FunctionalMetrics {
    return { hrrTau: 0, orthostaticRatio: 0, testState: 'IDLE' };
  }
}

export class SymbolicAnalyzer {
  static analyze(rr: number[]): SymbolicMetrics {
    if (rr.length < 30) {
      return { zeroV: 0, oneV: 0, twoV: 0, forbiddenWords: 0, lzc: 0 };
    }

    const n = rr.length;
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < n; i++) {
      if (rr[i] < minVal) minVal = rr[i];
      if (rr[i] > maxVal) maxVal = rr[i];
    }
    const range = maxVal - minVal;

    // 1. Porta 6-level quantization for 0V / 1V / 2V symbolic dynamics
    const symbols = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      symbols[i] = range > 0 ? Math.min(5, Math.floor(((rr[i] - minVal) / range) * 6)) : 0;
    }

    let zeroV = 0;
    let oneV = 0;
    let twoV = 0;
    const total = n - 2;
    for (let i = 0; i < total; i++) {
      const s0 = symbols[i];
      const s1 = symbols[i + 1];
      const s2 = symbols[i + 2];
      if (s0 === s1 && s1 === s2) {
        zeroV++;
      } else if (s0 === s1 || s1 === s2) {
        oneV++;
      } else {
        twoV++;
      }
    }

    // 2. Ordinal pattern forbidden words (length 3 -> 6 permutations)
    const perms = new Set<string>();
    for (let i = 0; i < n - 2; i++) {
      const a = rr[i];
      const b = rr[i + 1];
      const c = rr[i + 2];
      const order =
        a <= b
          ? b <= c
            ? '012'
            : a <= c
              ? '021'
              : '201'
          : a <= c
            ? '102'
            : b <= c
              ? '120'
              : '210';
      perms.add(order);
    }
    const forbiddenWords = 6 - perms.size;

    // 3. Kaspar-Schuster (1987) normalized Lempel-Ziv Complexity (LZC)
    const med = medianOf(rr);
    let s = '';
    for (let i = 0; i < n; i++) s += rr[i] > med ? '1' : '0';

    let c = 1;
    let i = 0;
    let k = 1;
    let l = 1;
    let kMax = 1;
    while (l + k <= n) {
      if (s[i + k - 1] === s[l + k - 1]) {
        k++;
        if (l + k > n) {
          c++;
          break;
        }
      } else {
        if (k > kMax) kMax = k;
        i++;
        if (i === l) {
          c++;
          l += kMax;
          if (l >= n) break;
          i = 0;
          k = 1;
          kMax = 1;
        } else {
          k = 1;
        }
      }
    }
    const normFactor = n / Math.log2(n);
    const lzc = normFactor > 0 ? Math.min(1.5, c / normFactor) : 0;

    return {
      zeroV: total > 0 ? (zeroV / total) * 100 : 0,
      oneV: total > 0 ? (oneV / total) * 100 : 0,
      twoV: total > 0 ? (twoV / total) * 100 : 0,
      forbiddenWords,
      lzc
    };
  }
}

export class CausalityAnalyzer {
  static analyze(rr: number[], breath: number[]): CausalityMetrics {
    const n = Math.min(rr.length, breath.length);
    if (n < 32) {
      return { transferEntropy: 0, phaseSlopeIndex: 0, direction: 'CALIBRATING' };
    }

    const len = Math.min(240, n);
    const r = rr.slice(-len);
    const b = breath.slice(-len);

    // 1. AR(1) self-history whitening so autocorrelation cannot masquerade as cross-causality
    const ar1Resid = (arr: number[]): Float64Array => {
      const m = arr.length;
      const out = new Float64Array(m - 1);
      let mx = 0;
      let my = 0;
      for (let i = 0; i < m - 1; i++) {
        mx += arr[i];
        my += arr[i + 1];
      }
      mx /= m - 1;
      my /= m - 1;
      let sxx = 0;
      let sxy = 0;
      for (let i = 0; i < m - 1; i++) {
        const dx = arr[i] - mx;
        sxx += dx * dx;
        sxy += dx * (arr[i + 1] - my);
      }
      const phi = sxx > 1e-9 ? Math.max(-0.95, Math.min(0.95, sxy / sxx)) : 0;
      const intercept = my - phi * mx;
      for (let i = 0; i < m - 1; i++) {
        out[i] = arr[i + 1] - (intercept + phi * arr[i]);
      }
      return out;
    };

    const eR = ar1Resid(r);
    const eB = ar1Resid(b);
    const m = eR.length;

    // Innovation-conditioned predictive gain across physiological RSA lags 1..6 (0.25..1.50 s at 4 Hz)
    const corrSqLag = (src: Float64Array, dst: Float64Array, lag: number): number => {
      const count = m - lag;
      if (count < 16) return 0;
      let ms = 0;
      let md = 0;
      for (let i = 0; i < count; i++) {
        ms += src[i];
        md += dst[i + lag];
      }
      ms /= count;
      md /= count;
      let sss = 0;
      let sdd = 0;
      let ssd = 0;
      for (let i = 0; i < count; i++) {
        const xs = src[i] - ms;
        const yd = dst[i + lag] - md;
        sss += xs * xs;
        sdd += yd * yd;
        ssd += xs * yd;
      }
      const denom = sss * sdd;
      if (denom <= 1e-12) return 0;
      const c = ssd / Math.sqrt(denom);
      return Math.min(0.95, c * c);
    };

    let peakR2BtoR = 0;
    let peakR2RtoB = 0;
    for (let lag = 1; lag <= 6; lag++) {
      const r2br = corrSqLag(eB, eR, lag);
      const r2rb = corrSqLag(eR, eB, lag);
      if (r2br > peakR2BtoR) peakR2BtoR = r2br;
      if (r2rb > peakR2RtoB) peakR2RtoB = r2rb;
    }
    const grangerBtoR = -0.5 * Math.log(Math.max(0.05, 1 - peakR2BtoR));
    const grangerRtoB = -0.5 * Math.log(Math.max(0.05, 1 - peakR2RtoB));
    const te = Math.abs(grangerBtoR - grangerRtoB);

    // 2. Multi-bin spectral Phase Slope Index (Nolte 2008) over respiratory band 0.05..0.40 Hz (fs = 4 Hz)
    const nfft = nextPow2(Math.max(64, len));
    const reR = new Float64Array(nfft);
    const imR = new Float64Array(nfft);
    const reB = new Float64Array(nfft);
    const imB = new Float64Array(nfft);
    let meanR = 0;
    let meanB = 0;
    for (let i = 0; i < len; i++) {
      meanR += r[i];
      meanB += b[i];
    }
    meanR /= len;
    meanB /= len;
    for (let i = 0; i < len; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, len - 1)));
      reR[i] = (r[i] - meanR) * w;
      reB[i] = (b[i] - meanB) * w;
    }
    fftRadix2(reR, imR);
    fftRadix2(reB, imB);

    const kLo = Math.max(1, Math.ceil((0.05 * nfft) / 4));
    const kHi = Math.min((nfft >> 1) - 1, Math.floor((0.40 * nfft) / 4));
    let psiNum = 0;
    let psiDen = 0;
    let prevCRe = 0;
    let prevCIm = 0;
    let hasPrev = false;
    for (let k = kLo; k <= kHi; k++) {
      const xr = reR[k], xi = imR[k], br = reB[k], bi = imB[k];
      const pr = xr * xr + xi * xi;
      const pb = br * br + bi * bi;
      const den = Math.sqrt(pr * pb);
      if (den <= 1e-12) {
        hasPrev = false;
        continue;
      }
      // Coherency C_{r,b}(f) = (X_r * conj(X_b)) / sqrt(P_r * P_b)
      const cRe = (xr * br + xi * bi) / den;
      const cIm = (xi * br - xr * bi) / den;
      if (hasPrev) {
        // Im(conj(C(f_k)) * C(f_{k+1}))
        psiNum += prevCRe * cIm - prevCIm * cRe;
        psiDen += Math.hypot(cRe, cIm) * Math.hypot(prevCRe, prevCIm);
      }
      prevCRe = cRe;
      prevCIm = cIm;
      hasPrev = true;
    }

    const netPsi = psiDen > 1e-9 ? psiNum / psiDen : grangerBtoR - grangerRtoB;
    const psi = Math.abs(netPsi) > 1e-6 ? netPsi : grangerBtoR - grangerRtoB;

    let direction: CausalityMetrics['direction'] = 'BALANCED';
    if (grangerBtoR - grangerRtoB > 0.04 || psi > 0.08) direction = 'TOP_DOWN';
    else if (grangerRtoB - grangerBtoR > 0.04 || psi < -0.08) direction = 'BOTTOM_UP';

    return {
      transferEntropy: safeNum(te),
      phaseSlopeIndex: safeNum(psi),
      direction
    };
  }
}

export class CorrentropyAnalyzer {
  static compute(x: number[], y: number[]): number {
    const n = Math.min(x.length, y.length);
    if (n < 10) return 0;
    const sxSlice = x.slice(-n);
    const sySlice = y.slice(-n);
    const mx = MathCore.mean(sxSlice);
    const sx = MathCore.stdDev(sxSlice) || 1;
    const my = MathCore.mean(sySlice);
    const sy = MathCore.stdDev(sySlice) || 1;
    let sum = 0;
    const sigma = 1.0;
    const constant = 1 / (Math.sqrt(2 * Math.PI) * sigma);
    for (let i = 0; i < n; i++) {
      const nx = (sxSlice[i] - mx) / sx;
      const ny = (sySlice[i] - my) / sy;
      const diff = nx - ny;
      sum += constant * Math.exp(-(diff * diff) / (2 * sigma * sigma));
    }
    return sum / n;
  }
}

export class TopologyAnalyzer {
  static analyze(rr: number[]): TopologyMetrics {
    const subset = rr.slice(-50);
    const N = subset.length;
    if (N < 10) return { visibilityGraphDensity: 0, assortativity: 0, richClub: 0 };

    const degrees = new Int32Array(N);
    const edgePairs: [number, number][] = [];

    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        let visible = true;
        const slope = (subset[j] - subset[i]) / (j - i);
        for (let k = i + 1; k < j; k++) {
          const projected = subset[i] + slope * (k - i);
          if (subset[k] >= projected) {
            visible = false;
            break;
          }
        }
        if (visible) {
          degrees[i]++;
          degrees[j]++;
          edgePairs.push([i, j]);
        }
      }
    }

    const totalPossible = (N * (N - 1)) / 2;
    const density = edgePairs.length / totalPossible;

    // Newman degree assortativity
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    for (let e = 0; e < edgePairs.length; e++) {
      const [u, v] = edgePairs[e];
      const du = degrees[u];
      const dv = degrees[v];
      s1 += du * dv;
      s2 += 0.5 * (du + dv);
      s3 += 0.5 * (du * du + dv * dv);
    }
    const M = edgePairs.length || 1;
    const meanHalf = s2 / M;
    const denom = s3 / M - meanHalf * meanHalf;
    const assortativity = denom > 1e-9 ? (s1 / M - meanHalf * meanHalf) / denom : 0;

    // Rich-club coefficient among top 20% degree nodes
    const sortedDeg = Array.from(degrees).sort((a, b) => b - a);
    const kThresh = sortedDeg[Math.max(0, Math.floor(N * 0.2) - 1)] || 1;
    let richNodes = 0;
    for (let i = 0; i < N; i++) if (degrees[i] >= kThresh) richNodes++;
    let richEdges = 0;
    for (let e = 0; e < edgePairs.length; e++) {
      const [u, v] = edgePairs[e];
      if (degrees[u] >= kThresh && degrees[v] >= kThresh) richEdges++;
    }
    const richClub = richNodes > 1 ? richEdges / ((richNodes * (richNodes - 1)) / 2) : 0;

    return {
      visibilityGraphDensity: density,
      assortativity: safeNum(assortativity),
      richClub: safeNum(richClub)
    };
  }
}

export class SignalQualityAnalyzer {
  static analyze(ecg: number[], artifacts: number, totalBeats: number): number {
    const artifactRate = totalBeats > 0 ? artifacts / totalBeats : 0;
    const aScore = Math.max(0, 100 - artifactRate * 200);
    if (ecg.length < 20) return aScore;
    const k = MathCore.kurtosis(ecg);
    const kScore = Math.min(100, Math.max(0, (k / 10) * 100));
    return (kScore + aScore) / 2;
  }
}

export class HemodynamicAnalyzer {
  private ppgBuffer: { t: number; v: number }[] = [];
  private ppgPeakTimes: number[] = [];
  private ppgFootTimes: number[] = [];
  private footToPeakDeltas: number[] = [];
  private beatPat: number[] = [];
  private beatPtt: number[] = [];
  private pairedRrPtt: { rrMs: number; pttMs: number }[] = [];
  private lastAlignedRTime = 0;
  private beatVerdicts: boolean[] = [];
  private consecutiveRejects = 0;
  private lastPep = 0;
  private baselinePat: number | null = null;
  private baselinePtt: number | null = null;
  private ecgRPeakTimes: number[] = [];
  private patHistory: number[] = [];
  private pttHistory: number[] = [];
  private thermalState: 'NORMAL' | 'WARM' | 'COOLING' = 'NORMAL';
  private cameraState: 'OFF' | 'SEARCHING' | 'COVER_LENS' | 'MEASURING' | 'COOLDOWN' = 'OFF';
  private sqiBuffer: number[] = [];
  private pulseWaveRing: number[] = [];
  private lastRednessPct = 0;
  private calibration: { sys: number; dia: number; ptt: number } | null = null;

  clearEcgTransit() {
    this.ecgRPeakTimes = [];
    this.patHistory = [];
    this.pttHistory = [];
    this.beatPat = [];
    this.beatPtt = [];
    this.pairedRrPtt = [];
    this.lastAlignedRTime = 0;
    this.consecutiveRejects = 0;
    this.lastPep = 0;
  }

  private estimatePpgFps(): number {
    const n = this.ppgBuffer.length;
    if (n < 8) return 30;
    const spanMs = this.ppgBuffer[n - 1].t - this.ppgBuffer[0].t;
    if (!Number.isFinite(spanMs) || spanMs <= 50) return 30;
    const fps = ((n - 1) * 1000) / spanMs;
    return Math.max(15, Math.min(240, fps));
  }

  private hasConfirmedPeriodicPulse(nowMs: number): boolean {
    const m = this.ppgPeakTimes.length;
    if (m < 2) return false;
    const latest = this.ppgPeakTimes[m - 1];
    const prev = this.ppgPeakTimes[m - 2];
    const interval = latest - prev;
    return interval >= 280 && interval <= 2000 && nowMs - latest <= 2500;
  }

  setThermalState(thermal: 'NORMAL' | 'WARM' | 'COOLING', cam?: HemodynamicMetrics['cameraState']) {
    this.thermalState = thermal;
    if (cam) this.cameraState = cam;
  }

  /** Locks a cuff anchor. Refuses (returns false) when no valid reference PTT is available. */
  setCalibration(sys: number, dia: number, anchorPtt?: number): boolean {
    const valid = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 40 && v <= 500;
    const ref = valid(anchorPtt) ? anchorPtt : this.beatPtt.length > 0 ? MathCore.mean(this.beatPtt.slice(-12)) : NaN;
    if (!valid(ref) || !(sys > dia)) return false;
    this.calibration = { sys, dia, ptt: ref };
    return true;
  }

  clearCalibration() {
    this.calibration = null;
  }

  /** Returns raw beat-to-beat PTT (not 12-beat moving average) so PRV divergence detection sees real beat jitter. */
  getPttHistory(): number[] {
    return this.beatPtt;
  }

  /** Returns beat-synchronized (RR[k], PTT[k]) pairs without skipped-pulse index drift. */
  getPairedRrPtt(): { rrMs: number; pttMs: number }[] {
    return this.pairedRrPtt;
  }

  getFootVsPeakDeltaMs(): number {
    if (this.footToPeakDeltas.length === 0) return 0;
    return MathCore.mean(this.footToPeakDeltas);
  }

  processPPG(val: number, time: number, redness: number) {
    if (!Number.isFinite(val) || !Number.isFinite(time) || !Number.isFinite(redness)) return;

    const lastT = this.ppgBuffer.length > 0 ? this.ppgBuffer[this.ppgBuffer.length - 1].t : null;
    const lastPeakT = this.ppgPeakTimes.length > 0 ? this.ppgPeakTimes[this.ppgPeakTimes.length - 1] : 0;
    if ((lastT !== null && time < lastT - 1000) || (lastPeakT > 0 && time < lastPeakT - 1000)) {
      this.ppgBuffer = [];
      this.sqiBuffer = [];
      this.pulseWaveRing = [];
      this.ppgPeakTimes = [];
      this.ppgFootTimes = [];
      this.footToPeakDeltas = [];
      this.clearEcgTransit();
    }

    this.ppgBuffer.push({ t: time, v: val });
    if (this.ppgBuffer.length > 360) this.ppgBuffer.shift();

    const fps = this.estimatePpgFps();
    const acWindowSamples = Math.min(this.ppgBuffer.length, Math.max(45, Math.round(fps * 2.0)));

    let acAmplitude = 0;
    let recentMin = 0;
    let recentDc = 0;
    if (this.ppgBuffer.length >= 16) {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      const start = Math.max(0, this.ppgBuffer.length - acWindowSamples);
      for (let i = start; i < this.ppgBuffer.length; i++) {
        const v = this.ppgBuffer[i].v;
        if (v < min) min = v;
        if (v > max) max = v;
        sum += v;
      }
      acAmplitude = max - min;
      recentMin = min;
      recentDc = sum / (this.ppgBuffer.length - start);
    }

    const dcLevel = this.ppgBuffer.length >= 16 ? recentDc : val;
    const lensCovered = redness >= 0.3 && dcLevel >= 10;
    this.lastRednessPct = Math.max(0, Math.min(100, redness * 100));
    if (lensCovered) {
      this.pulseWaveRing.push(val);
      if (this.pulseWaveRing.length > 360) this.pulseWaveRing.shift();
    } else {
      this.pulseWaveRing = [];
    }

    // Parabolic sub-frame peak interpolation using true inter-frame timestamp spacing
    if (lensCovered && this.ppgBuffer.length >= 5) {
      const l = this.ppgBuffer.length;
      const s_2 = this.ppgBuffer[l - 5];
      const s_1 = this.ppgBuffer[l - 4];
      const s0 = this.ppgBuffer[l - 3];
      const s1 = this.ppgBuffer[l - 2];
      const s2 = this.ppgBuffer[l - 1];

      // Systolic peaks must clear the upper half of the recent pulse range (rejects diastolic noise ripples)
      const isUpperHalf = acAmplitude > 0 && s0.v > recentMin + acAmplitude * 0.5;
      if (isUpperHalf && s0.v > s_1.v && s0.v > s_2.v && s0.v > s1.v && s0.v > s2.v) {
        const y1 = s_1.v;
        const y2 = s0.v;
        const y3 = s1.v;
        const d = y1 - 2 * y2 + y3;
        if (d !== 0) {
          const offset = Math.max(-0.5, Math.min(0.5, (y1 - y3) / (2 * d)));
          const dt = (s1.t - s_1.t) * 0.5;
          const frameDuration = dt > 1 && dt < 200 ? dt : 16.67;
          const preciseTime = s0.t + offset * frameDuration;

          const lastPeak = this.ppgPeakTimes[this.ppgPeakTimes.length - 1] || 0;
          if (preciseTime - lastPeak > 300) {
            this.ppgPeakTimes.push(preciseTime);
            if (this.ppgPeakTimes.length > 20) this.ppgPeakTimes.shift();
            const foot = this.locateFoot(l - 3);
            if (foot !== null) {
              this.ppgFootTimes.push(foot);
              if (this.ppgFootTimes.length > 20) this.ppgFootTimes.shift();
              const delta = Math.max(0, preciseTime - foot);
              if (delta > 15 && delta < 380) {
                this.footToPeakDeltas.push(delta);
                if (this.footToPeakDeltas.length > 20) this.footToPeakDeltas.shift();
              }
              this.alignPatterns();
            }
          }
        }
      }
    }

    // Guided placement: require periodic pulsatile confirmation (>=2 peaks in [280..2000] ms)
    // or >=1 peak inside a non-saturating pulsatile buffer before transitioning to MEASURING
    const plausibleAc = acAmplitude > 2 && acAmplitude <= dcLevel * 0.85;
    if (!lensCovered) {
      this.cameraState = 'COVER_LENS';
    } else if (
      plausibleAc &&
      (this.hasConfirmedPeriodicPulse(time) ||
        (this.ppgPeakTimes.length >= 1 &&
          time - this.ppgPeakTimes[this.ppgPeakTimes.length - 1] <= 1800 &&
          this.pulseWaveRing.length >= 45))
    ) {
      this.cameraState = 'MEASURING';
    } else {
      this.cameraState = 'SEARCHING';
    }

    if (this.cameraState !== 'MEASURING') {
      this.sqiBuffer.push(this.lastRednessPct);
    } else {
      this.sqiBuffer.push(val);
    }
    if (this.sqiBuffer.length > 360) this.sqiBuffer.shift();
  }

  registerRPeak(time: number, _ecgVal: number) {
    if (!Number.isFinite(time)) return;
    if (this.ecgRPeakTimes.length > 0 && time < this.ecgRPeakTimes[this.ecgRPeakTimes.length - 1] - 1000) {
      this.ecgRPeakTimes = [];
    }
    this.ecgRPeakTimes.push(time);
    if (this.ecgRPeakTimes.length > 20) this.ecgRPeakTimes.shift();
    this.alignPatterns();
  }

  /**
   * Intersecting-tangent foot: tangent at the steepest upstroke point crossed with the
   * horizontal line through the preceding diastolic minimum (standard PAT/PTT fiducial).
   */
  private locateFoot(peakIdx: number): number | null {
    const buf = this.ppgBuffer;
    const peak = buf[peakIdx];
    if (!peak) return null;
    let minIdx = peakIdx;
    for (let i = peakIdx - 1; i >= 0 && peak.t - buf[i].t <= 450; i--) {
      if (buf[i].v < buf[minIdx].v) minIdx = i;
    }
    if (minIdx >= peakIdx - 1) return null;
    let bestSlope = 0;
    let bestIdx = -1;
    for (let i = minIdx; i < peakIdx; i++) {
      const dt = buf[i + 1].t - buf[i].t;
      if (dt <= 0) continue;
      const slope = (buf[i + 1].v - buf[i].v) / dt;
      if (slope > bestSlope) {
        bestSlope = slope;
        bestIdx = i;
      }
    }
    if (bestIdx < 0 || bestSlope <= 0) return null;
    const mx = (buf[bestIdx].t + buf[bestIdx + 1].t) / 2;
    const my = (buf[bestIdx].v + buf[bestIdx + 1].v) / 2;
    const foot = mx - (my - buf[minIdx].v) / bestSlope;
    return Math.max(buf[minIdx].t, Math.min(peak.t, foot));
  }

  private alignPatterns() {
    if (this.ppgPeakTimes.length < 2 || this.ecgRPeakTimes.length < 1 || this.ppgFootTimes.length < 1) return;

    // Match the newest PPG foot to the most recent preceding R-peak within [50, 600] ms
    const latestFoot = this.ppgFootTimes[this.ppgFootTimes.length - 1];
    let matchedR = -1;
    for (let i = this.ecgRPeakTimes.length - 1; i >= 0; i--) {
      const rTime = this.ecgRPeakTimes[i];
      const pat = latestFoot - rTime;
      if (pat > 50 && pat < 600) {
        matchedR = rTime;
        break;
      }
      if (rTime < latestFoot - 600) break;
    }
    if (matchedR <= 0) return;

    const pat = latestFoot - matchedR;
    const lastRecorded = this.patHistory[this.patHistory.length - 1];
    if (lastRecorded !== undefined && Math.abs(pat - lastRecorded) <= 0.01) return;

    // Median-based outlier rejection; three consecutive rejects mean a genuine shift, so re-seed.
    let accept = true;
    if (this.patHistory.length >= 4) {
      const sorted = [...this.patHistory].sort((x, y) => x - y);
      const med = sorted[Math.floor(sorted.length / 2)];
      if (Math.abs(pat - med) > Math.max(40, med * 0.25)) accept = false;
    }
    if (!accept) {
      this.consecutiveRejects++;
      if (this.consecutiveRejects >= 3) {
        this.patHistory = [];
        this.consecutiveRejects = 0;
        accept = true;
      }
    } else {
      this.consecutiveRejects = 0;
    }
    this.beatVerdicts.push(accept);
    if (this.beatVerdicts.length > 30) this.beatVerdicts.shift();
    if (!accept) return;

    this.patHistory.push(pat);
    if (this.patHistory.length > 12) this.patHistory.shift();
    this.beatPat.push(pat);
    const beatPttVal = this.lastPep > 0 ? Math.max(40, pat - this.lastPep) : pat;
    this.beatPtt.push(beatPttVal);
    if (this.lastAlignedRTime > 0) {
      const rrPaired = matchedR - this.lastAlignedRTime;
      if (rrPaired >= 260 && rrPaired <= 2200) {
        this.pairedRrPtt.push({ rrMs: rrPaired, pttMs: beatPttVal });
        if (this.pairedRrPtt.length > 120) this.pairedRrPtt.shift();
      }
    }
    this.lastAlignedRTime = matchedR;
    if (this.beatPat.length === 8 && this.baselinePat === null) {
      this.baselinePat = MathCore.mean(this.beatPat);
      this.baselinePtt = MathCore.mean(this.beatPtt);
    }
    if (this.beatPat.length > 60) {
      this.beatPat.shift();
      this.beatPtt.shift();
    }
  }

  private computePpgSqi(): number {
    if (this.cameraState !== 'MEASURING') {
      return this.lastRednessPct;
    }
    const wave = this.pulseWaveRing;
    const minNeeded = Math.max(30, Math.round(this.estimatePpgFps() * 1.1));
    if (wave.length < minNeeded) return 0;

    // Perfusion AC/DC + periodicity autocorrelation (sinusoidal PPG scores high, noise scores low)
    const mean = MathCore.mean(wave);
    const std = MathCore.stdDev(wave);
    if (std < 1e-4) return 0;

    // Normalize detrended series
    const n = wave.length;
    const centered = new Float64Array(n);
    let energy = 0;
    for (let i = 0; i < n; i++) {
      centered[i] = wave[i] - mean;
      energy += centered[i] * centered[i];
    }
    if (energy <= 0) return 0;

    // Best normalized autocorrelation peak in physiological HR lag range (0.30s - 1.55s, FPS-scaled)
    const fps = this.estimatePpgFps();
    const minLag = Math.max(4, Math.min(n - 5, Math.round(fps * 0.30)));
    const maxLag = Math.max(minLag, Math.min(n - Math.max(6, Math.round(fps * 0.35)), Math.round(fps * 1.55)));
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let i = 0; i < n - lag; i++) {
        num += centered[i] * centered[i + lag];
        denA += centered[i] * centered[i];
        denB += centered[i + lag] * centered[i + lag];
      }
      const denom = Math.sqrt(denA * denB);
      const r = denom > 0 ? num / denom : 0;
      if (r > bestCorr) bestCorr = r;
    }

    const piScore = Math.min(1, (std / Math.max(1, Math.abs(mean))) * 40);
    const periodicScore = Math.max(0, bestCorr);
    return Math.min(100, Math.max(0, (periodicScore * 0.75 + piScore * 0.25) * 100));
  }

  compute(_currentHr: number, pepMs: number = 0): HemodynamicMetrics {
    const pat = this.patHistory.length > 0 ? MathCore.mean(this.patHistory) : 0;
    const pepMeasured = pepMs > 0;
    const safePep = pepMeasured ? pepMs : 0;
    this.lastPep = safePep;
    // When SCG PEP is unmeasured, report PAT as unseparated transit proxy (never silently subtract hardcoded 50 ms)
    const ptt = pat > 0 ? (pepMeasured ? Math.max(40, pat - safePep) : pat) : 0;

    if (ptt > 0) {
      const lastPtt = this.pttHistory[this.pttHistory.length - 1];
      if (lastPtt === undefined || Math.abs(ptt - lastPtt) > 0.01) {
        this.pttHistory.push(ptt);
        if (this.pttHistory.length > 16) this.pttHistory.shift();
      }
    }

    const stiffness = ptt > 0 ? (1 / ptt) * 1000 : 0;
    const sqi = this.computePpgSqi();

    // Only compute numeric mmHg blood pressure when explicitly cuff-calibrated in-session
    let sys = 0;
    let dia = 0;
    if (pat > 0 && ptt > 0 && this.calibration) {
      const gamma = 0.04;
      sys = this.calibration.sys + (2 / gamma) * Math.log(this.calibration.ptt / ptt);
      dia = this.calibration.dia + (2 / gamma) * Math.log(this.calibration.ptt / ptt) * 0.6;
      sys = Math.max(80, Math.min(190, sys));
      dia = Math.max(50, Math.min(120, Math.min(sys - 20, dia)));
    }

    const deltaPatMs = pat > 0 && this.baselinePat !== null ? pat - this.baselinePat : 0;
    const deltaPttMs = ptt > 0 && this.baselinePtt !== null ? ptt - this.baselinePtt : 0;

    return {
      patMs: pat,
      pttMs: ptt,
      pepMs: safePep,
      pepMeasured,
      estSys: sys,
      estDia: dia,
      stiffnessIndex: stiffness,
      ppgSignalQuality: sqi,
      calibrationStatus: this.calibration ? 'CALIBRATED' : 'UNCALIBRATED',
      ppgBuffer: this.ppgBuffer.map(p => p.v),
      thermalState: this.thermalState,
      cameraState: this.cameraState,
      perfusionIndex: this.computePerfusionIndex(),
      pttBeats: [...this.beatPtt],
      calibrationPttMs: this.calibration ? this.calibration.ptt : 0,
      rejectedBeatPct: this.beatVerdicts.length > 0
        ? (this.beatVerdicts.filter(v => !v).length / this.beatVerdicts.length) * 100
        : 0,
      deltaPatMs,
      deltaPttMs
    };
  }

  private computePerfusionIndex(): number {
    const n = this.ppgBuffer.length;
    if (n < 30) return 0;
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (let i = Math.max(0, n - 60); i < n; i++) {
      const v = this.ppgBuffer[i].v;
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    const dc = sum / Math.min(60, n);
    if (dc <= 1e-6) return 0;
    return Math.max(0, Math.min(20, ((max - min) / dc) * 100));
  }
}

export class HysteresisAnalyzer {
  /**
   * Range-normalised load/recovery loop over the recent per-beat (HR, RMSSD) buffer.
   * Returns zeros when there is no real load episode (HR range < 8 bpm) so a
   * resting user is never flagged with "recovery debt".
   *  - area: 0–100 lag index (shoelace area in unit-square HR×RMSSD space, ×200).
   *  - elasticity: 0–1, ½·(HR drop since peak ÷ HR rise) + ½·(RMSSD regained ÷ deficit).
   */
  static analyze(history: { hr: number; hrv: number }[]): { area: number; elasticity: number } {
    const pts = history.filter(
      p => Number.isFinite(p.hr) && Number.isFinite(p.hrv) && p.hr > 30 && p.hrv >= 0
    );
    if (pts.length < 10) return { area: 0, elasticity: 0 };

    // Light smoothing so beat jitter does not masquerade as loop area.
    const sm: { hr: number; hrv: number }[] = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = sm[i - 1];
      sm.push(
        prev
          ? { hr: prev.hr + 0.25 * (pts[i].hr - prev.hr), hrv: prev.hrv + 0.3 * (pts[i].hrv - prev.hrv) }
          : { ...pts[i] }
      );
    }

    let minHR = Infinity, maxHR = -Infinity, minHRV = Infinity, maxHRV = -Infinity, peakIdx = 0;
    for (let i = 0; i < sm.length; i++) {
      const p = sm[i];
      if (p.hr < minHR) minHR = p.hr;
      if (p.hr > maxHR) { maxHR = p.hr; peakIdx = i; }
      if (p.hrv < minHRV) minHRV = p.hrv;
      if (p.hrv > maxHRV) maxHRV = p.hrv;
    }
    const hrSpan = maxHR - minHR;
    if (hrSpan < 8) return { area: 0, elasticity: 0 };
    const hrvSpan = Math.max(4, maxHRV - minHRV);

    const pre = sm.slice(0, peakIdx + 1);
    const post = sm.slice(peakIdx);
    // Do not fabricate loop area or elasticity before genuine recovery excursion begins
    if (post.length < 5 || pre.length < 3) return { area: 0, elasticity: 0 };

    const baseHR = Math.min(...pre.map(p => p.hr));
    const baseHRV = Math.max(...pre.map(p => p.hrv));
    const nadirHRV = Math.min(...post.map(p => p.hrv));
    const last = post[post.length - 1];
    const rise = Math.max(1, maxHR - baseHR);
    const hrDrop = maxHR - last.hr;
    if (hrDrop < rise * 0.2) return { area: 0, elasticity: 0 };

    // Explicit load-branch vs recovery-branch interpolated integral in normalized HR x HRV space
    const evalBranch = (branch: { hr: number; hrv: number }[], hrTarget: number): number | null => {
      const sorted = [...branch].sort((a, b) => a.hr - b.hr);
      if (hrTarget < sorted[0].hr || hrTarget > sorted[sorted.length - 1].hr) return null;
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (hrTarget >= a.hr && hrTarget <= b.hr) {
          const span = b.hr - a.hr;
          const frac = span > 1e-6 ? (hrTarget - a.hr) / span : 0;
          return a.hrv + frac * (b.hrv - a.hrv);
        }
      }
      return sorted[sorted.length - 1].hrv;
    };

    const bins = 20;
    const hrLo = Math.max(Math.min(...pre.map(p => p.hr)), Math.min(...post.map(p => p.hr)));
    const hrHi = maxHR;
    let integral = 0;
    let absIntegral = 0;
    let validBins = 0;
    if (hrHi - hrLo > 2) {
      const dHr = (hrHi - hrLo) / bins;
      for (let k = 0; k < bins; k++) {
        const h = hrLo + (k + 0.5) * dHr;
        const loadV = evalBranch(pre, h);
        const recV = evalBranch(post, h);
        if (loadV !== null && recV !== null) {
          const slice = ((loadV - recV) / hrvSpan) * (dHr / hrSpan);
          integral += slice;
          absIntegral += Math.abs(slice);
          validBins++;
        }
      }
    }
    // Normalized temporal shoelace enclosed area (separates net circulation from figure-8 wobble)
    let shoelace2 = 0;
    for (let i = 0; i < sm.length; i++) {
      const p0 = sm[i];
      const p1 = sm[(i + 1) % sm.length];
      shoelace2 += (p0.hr / hrSpan) * (p1.hrv / hrvSpan) - (p1.hr / hrSpan) * (p0.hrv / hrvSpan);
    }
    const netShoelace = 0.5 * Math.abs(shoelace2);
    const circPurity = absIntegral > 1e-6 ? Math.min(1, netShoelace / absIntegral) : 0;
    const lagIndex = validBins >= 4 ? Math.min(100, Math.abs(integral) * 200 * circPurity) : 0;

    const deficit = baseHRV - nadirHRV;
    if (deficit <= 2) return { area: lagIndex, elasticity: 0 };
    const hrFrac = Math.max(0, Math.min(1, hrDrop / rise));
    const hrvFrac = Math.max(0, Math.min(1, (last.hrv - nadirHRV) / deficit));
    const elasticity = Math.max(0, Math.min(1, 0.5 * hrFrac + 0.5 * hrvFrac));

    return { area: lagIndex, elasticity };
  }
}

export class LissajousAnalyzer {
  static analyze(accResp4Hz: number[], rrBuffer: number[]): number {
    if (accResp4Hz.length < 32 || rrBuffer.length < 20) return 0;
    const rr4 = SignalConditioner.resample(rrBuffer, 4);
    const n = Math.min(64, rr4.length, accResp4Hz.length);
    if (n < 32) return 0;

    // Both signals are strictly 4 Hz time-matched over the trailing n/4 seconds
    const rrSlice = rr4.slice(-n);
    const accSlice = accResp4Hz.slice(-n);

    // Best cross-correlation magnitude across small phase lags (-4..+4 samples = +-1.0 s)
    let maxCorr = 0;
    for (let lag = -4; lag <= 4; lag++) {
      const a: number[] = [];
      const b: number[] = [];
      for (let i = 0; i < n; i++) {
        const j = i + lag;
        if (j >= 0 && j < n) {
          a.push(rrSlice[i]);
          b.push(accSlice[j]);
        }
      }
      const c = Math.abs(MathCore.correlate(a, b));
      if (c > maxCorr) maxCorr = c;
    }
    return Math.round(maxCorr * 100);
  }
}

export class KinematicAnalyzer {
  accX: number[] = [];
  accY: number[] = [];
  accZ: number[] = [];
  timestamps: number[] = [];

  // 4 Hz decimated respiratory/sway streams (up to 240 samples = 60 s) for exact time-aligned
  // cross-spectral CPC, Causality, Lissajous, and 0.017 Hz spectral resolution
  accResp4Hz: number[] = [];
  accSway4Hz: number[] = [];
  accTimes4Hz: number[] = [];
  private accRespX4Hz: number[] = [];
  private accRespY4Hz: number[] = [];
  private accRespZ4Hz: number[] = [];
  private lastRespPcaVec: [number, number, number] = [0, 0, 1];
  private respDcX = 0;
  private respDcY = 0;
  private respDcZ = 0;
  private respDcInit = false;
  private decBinStart = 0;
  private decSumX = 0;
  private decSumY = 0;
  private decSumZ = 0;
  private decCount = 0;

  // Low-pass gravity estimate (alpha = 0.04) so postureAngle is immune to 29 deg SCG beat spikes
  private gravX = 0;
  private gravY = 1;
  private gravZ = 0;
  private gravInit = false;

  pepLatency: number = 0;
  /** Mechanical respiratory rate in BREATHS PER MINUTE (BPM), consistent with respRate. */
  mechRespRate: number = 0;
  swayFreq: number = 0;
  /** Sample-rate-invariant windowed high-pass thoracic ACC RMS (G). */
  kineticEnergy: number = 0;
  /** Systolic SCG RMS contractility score (0..100). */
  contractilityScore: number = 0;
  /** Bandpass-filtered (high-pass DC-removed) thoracic shear-to-thrust SCG ratio for HVMB. */
  scgShearThrustRatio: number = 0;
  verticalOscillation: number = 0;
  /** Micro-tremor RMS in milli-G (mG). */
  microTremor: number = 0;
  postureAngle: number = 0;
  inspiratoryDutyCycle: number = 0.4;
  symmetryIndex: number = 100;
  leftImpact: number = 0;
  rightImpact: number = 0;
  cadenceSpm: number = 0;
  harmonicRatio: number = 0;
  seismicBuffer: number[] = [];
  valveCrispness: number = 0;
  murmurIndex: number = 0;

  private lastRPeakTime: number = 0;
  private prevRPeakTime: number = 0;

  pushSample(t: number, x: number, y: number, z: number) {
    if (!Number.isFinite(t) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    // Handle backward clock jump OR long forward reconnect gap (> 5 s hole) cleanly
    const lastT = this.timestamps.length > 0 ? this.timestamps[this.timestamps.length - 1] : null;
    if (lastT !== null && (t < lastT - 2000 || t > lastT + 5000)) {
      this.accX = [];
      this.accY = [];
      this.accZ = [];
      this.timestamps = [];
      this.accResp4Hz = [];
      this.accSway4Hz = [];
      this.accTimes4Hz = [];
      this.accRespX4Hz = [];
      this.accRespY4Hz = [];
      this.accRespZ4Hz = [];
      this.seismicBuffer = [];
      this.respDcX = 0;
      this.respDcY = 0;
      this.respDcZ = 0;
      this.respDcInit = false;
      this.decBinStart = 0;
      this.decSumX = 0;
      this.decSumY = 0;
      this.decSumZ = 0;
      this.decCount = 0;
      this.gravInit = false;
      this.pepLatency = 0;
      this.mechRespRate = 0;
      this.swayFreq = 0;
      this.kineticEnergy = 0;
      this.contractilityScore = 0;
      this.scgShearThrustRatio = 0;
      this.verticalOscillation = 0;
      this.microTremor = 0;
      this.valveCrispness = 0;
      this.murmurIndex = 0;
      this.lastRPeakTime = 0;
      this.prevRPeakTime = 0;
    }

    this.timestamps.push(t);

    // Auto-detect units: Polar H10 streams mG (~1000 = 1G), simulator streams G (~1.0 = 1G)
    const rawMag = Math.sqrt(x * x + y * y + z * z);
    const scaleFactor = rawMag > 16 ? 1000.0 : 1.0;

    const gX = x / scaleFactor;
    const gY = y / scaleFactor;
    const gZ = z / scaleFactor;

    this.accX.push(gX);
    this.accY.push(gY);
    this.accZ.push(gZ);

    // Retain up to 4000 samples (20 s @ 200 Hz)
    if (this.accX.length > 4000) {
      this.accX.splice(0, this.accX.length - 3600);
      this.accY.splice(0, this.accY.length - 3600);
      this.accZ.splice(0, this.accZ.length - 3600);
      this.timestamps.splice(0, this.timestamps.length - 3600);
    }

    this.seismicBuffer.push(gZ);
    if (this.seismicBuffer.length > 400) this.seismicBuffer.shift();

    // Update 250 ms (4 Hz) decimated respiratory/sway bins
    if (this.decBinStart === 0) this.decBinStart = t;
    if (t - this.decBinStart >= 250 && this.decCount > 0) {
      const bx = this.decSumX / this.decCount;
      const by = this.decSumY / this.decCount;
      const bz = this.decSumZ / this.decCount;
      if (!this.respDcInit) {
        this.respDcX = bx;
        this.respDcY = by;
        this.respDcZ = bz;
        this.respDcInit = true;
      } else {
        const alphaDc = 1 / 48;
        this.respDcX += alphaDc * (bx - this.respDcX);
        this.respDcY += alphaDc * (by - this.respDcY);
        this.respDcZ += alphaDc * (bz - this.respDcZ);
      }
      this.accRespX4Hz.push(bx);
      this.accRespY4Hz.push(by);
      this.accRespZ4Hz.push(bz);
      this.accResp4Hz.push(
        (bx - this.respDcX) * this.lastRespPcaVec[0] +
          (by - this.respDcY) * this.lastRespPcaVec[1] +
          (bz - this.respDcZ) * this.lastRespPcaVec[2]
      );
      this.accSway4Hz.push(by);
      this.accTimes4Hz.push(this.decBinStart + 125);
      if (this.accResp4Hz.length > 240) {
        this.accRespX4Hz.shift();
        this.accRespY4Hz.shift();
        this.accRespZ4Hz.shift();
        this.accResp4Hz.shift();
        this.accSway4Hz.shift();
        this.accTimes4Hz.shift();
      }
      this.decBinStart = t;
      this.decSumX = 0;
      this.decSumY = 0;
      this.decSumZ = 0;
      this.decCount = 0;
    }
    this.decSumX += gX;
    this.decSumY += gY;
    this.decSumZ += gZ;
    this.decCount++;

    // Low-pass gravity vector for stable posture tilt (immune to cardiac SCG kicks)
    if (!this.gravInit) {
      this.gravX = gX;
      this.gravY = gY;
      this.gravZ = gZ;
      this.gravInit = true;
    } else {
      const a = 0.04;
      this.gravX += (gX - this.gravX) * a;
      this.gravY += (gY - this.gravY) * a;
      this.gravZ += (gZ - this.gravZ) * a;
    }
    const gMag = Math.sqrt(this.gravX * this.gravX + this.gravY * this.gravY + this.gravZ * this.gravZ) || 1;
    const normalizedZ = Math.max(-1, Math.min(1, this.gravZ / gMag));
    this.postureAngle = Math.abs(Math.acos(normalizedZ) * (180 / Math.PI) - 90);
  }

  /**
   * Analyze the PREVIOUS R-peak whose [+30ms, +200ms] mechanical SCG ejection window
   * is already present in `this.timestamps` / `this.accZ`.
   */
  notifyRPeak(rTime: number) {
    const prevR = this.lastRPeakTime;
    this.prevRPeakTime = prevR;
    this.lastRPeakTime = rTime;
    if (prevR <= 0) return;

    this.evaluateSystolicWindow(prevR);
  }

  private evaluateSystolicWindow(rTime: number) {
    const searchStart = rTime + 30;
    const searchEnd = rTime + 200;

    const candidates: { x: number; y: number; z: number; t: number }[] = [];
    for (let i = this.timestamps.length - 1; i >= 0; i--) {
      const t = this.timestamps[i];
      if (t < searchStart) break;
      if (t <= searchEnd) {
        candidates.push({ x: this.accX[i], y: this.accY[i], z: this.accZ[i], t });
      }
    }
    if (candidates.length < 4) return;
    candidates.reverse();

    // Remove DC gravity offset inside the 170 ms systolic window so SCG recoil is purely dynamic
    let mx = 0, my = 0, mz = 0;
    for (let i = 0; i < candidates.length; i++) {
      mx += candidates[i].x;
      my += candidates[i].y;
      mz += candidates[i].z;
    }
    mx /= candidates.length;
    my /= candidates.length;
    mz /= candidates.length;

    let maxJerk = 0;
    let impactTime = 0;
    let xySq = 0;
    let zSq = 0;
    let prevZ = candidates[0].z - mz;
    for (let i = 0; i < candidates.length; i++) {
      const dx = candidates[i].x - mx;
      const dy = candidates[i].y - my;
      const dz = candidates[i].z - mz;
      xySq += dx * dx + dy * dy;
      zSq += dz * dz;
      if (i > 0) {
        const dtSec = Math.max(0.002, (candidates[i].t - candidates[i - 1].t) / 1000);
        const jerk = Math.abs(dz - prevZ) / dtSec;
        if (jerk > maxJerk) {
          maxJerk = jerk;
          impactTime = candidates[i].t;
        }
      }
      prevZ = dz;
    }

    const scgRmsZ = Math.sqrt(zSq / candidates.length);
    const scgRmsXY = Math.sqrt(xySq / candidates.length);
    if (scgRmsZ > 1e-4) {
      this.scgShearThrustRatio = Math.min(2.5, Math.max(0.2, scgRmsXY / scgRmsZ));
    }
    this.contractilityScore = Math.min(100, Math.max(0, scgRmsZ * 1000 * 0.4));

    // Normalized jerk threshold (G/s) is sample-rate invariant across 50 Hz and 200 Hz
    if (impactTime > rTime && maxJerk > 0.35) {
      this.pepLatency = Math.max(30, Math.min(180, impactTime - rTime));
    }
  }

  computeSpectralMetrics() {
    const len = this.timestamps.length;
    if (len < 20) return;

    // Retry pending systolic PEP evaluation if latest ACC samples arrived after notifyRPeak
    if (this.lastRPeakTime > 0 && this.timestamps[len - 1] >= this.lastRPeakTime + 205) {
      this.evaluateSystolicWindow(this.lastRPeakTime);
    } else if (this.prevRPeakTime > 0 && this.timestamps[len - 1] >= this.prevRPeakTime + 205) {
      this.evaluateSystolicWindow(this.prevRPeakTime);
    }

    const spanStart = Math.max(0, len - 256);
    const totalSec = (this.timestamps[len - 1] - this.timestamps[spanStart]) / 1000;
    const fs = totalSec > 0.2 ? (len - 1 - spanStart) / totalSec : 50;

    // 1. Sample-rate-invariant windowed high-pass RMS (~1 s window) for kineticEnergy & microTremor
    const winN = Math.min(len, Math.max(20, Math.round(fs)));
    const startIdx = len - winN;
    let mx = 0, my = 0, mz = 0;
    for (let i = startIdx; i < len; i++) {
      mx += this.accX[i];
      my += this.accY[i];
      mz += this.accZ[i];
    }
    mx /= winN; my /= winN; mz /= winN;
    let dynSq = 0;
    let zSq = 0;
    let ySq = 0;
    for (let i = startIdx; i < len; i++) {
      const dx = this.accX[i] - mx;
      const dy = this.accY[i] - my;
      const dz = this.accZ[i] - mz;
      dynSq += dx * dx + dy * dy + dz * dz;
      zSq += dz * dz;
      ySq += dy * dy;
    }
    this.kineticEnergy = Math.sqrt(dynSq / winN);
    // Micro-tremor reported in milli-G (mG)
    this.microTremor = Math.sqrt(zSq / winN) * 1000;
    this.verticalOscillation = Math.sqrt(ySq / winN) * 100;

    // 2. Mechanical Respiration Rate (BPM) & Postural Sway Freq (Hz) from high-pass 3D 4 Hz PCA
    const nResp = this.accRespX4Hz.length;
    if (nResp >= 32) {
      // Remove slow (~12 s) postural gravity drift per axis so < 0.05 Hz tilt does not rotate PCA
      const halfWin = Math.min(24, Math.max(4, Math.floor(nResp / 4)));
      const dxArr = new Float64Array(nResp);
      const dyArr = new Float64Array(nResp);
      const dzArr = new Float64Array(nResp);
      for (let i = 0; i < nResp; i++) {
        const lo = Math.max(0, i - halfWin);
        const hi = Math.min(nResp - 1, i + halfWin);
        let sx = 0, sy = 0, sz = 0;
        const cnt = hi - lo + 1;
        for (let k = lo; k <= hi; k++) {
          sx += this.accRespX4Hz[k];
          sy += this.accRespY4Hz[k];
          sz += this.accRespZ4Hz[k];
        }
        dxArr[i] = this.accRespX4Hz[i] - sx / cnt;
        dyArr[i] = this.accRespY4Hz[i] - sy / cnt;
        dzArr[i] = this.accRespZ4Hz[i] - sz / cnt;
      }

      // 3x3 covariance matrix of high-passed 4 Hz 3D thoracic acceleration
      let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
      for (let i = 0; i < nResp; i++) {
        const dx = dxArr[i];
        const dy = dyArr[i];
        const dz = dzArr[i];
        c00 += dx * dx; c01 += dx * dy; c02 += dx * dz;
        c11 += dy * dy; c12 += dy * dz; c22 += dz * dz;
      }
      c00 /= nResp; c01 /= nResp; c02 /= nResp;
      c11 /= nResp; c12 /= nResp; c22 /= nResp;

      // Seed power iteration from previous continuous PCA vector to avoid basis jump discontinuities
      let [vx, vy, vz] = this.lastRespPcaVec;
      if (Math.hypot(vx, vy, vz) < 0.5) {
        vx = c00 >= c11 && c00 >= c22 ? 1 : 0.25;
        vy = c11 > c00 && c11 >= c22 ? 1 : 0.25;
        vz = c22 > c00 && c22 > c11 ? 1 : 0.25;
      }
      for (let it = 0; it < 24; it++) {
        const nx = c00 * vx + c01 * vy + c02 * vz;
        const ny = c01 * vx + c11 * vy + c12 * vz;
        const nz = c02 * vx + c12 * vy + c22 * vz;
        const nm = Math.hypot(nx, ny, nz);
        if (nm < 1e-12) break;
        vx = nx / nm; vy = ny / nm; vz = nz / nm;
      }
      // Anchor sign anatomically along sternal +Z (or continuous with lastRespPcaVec near Z=0)
      const signRef =
        Math.abs(vz) >= 0.2
          ? vz
          : vx * this.lastRespPcaVec[0] + vy * this.lastRespPcaVec[1] + vz * this.lastRespPcaVec[2];
      if (signRef < 0) {
        vx = -vx; vy = -vy; vz = -vz;
      }
      this.lastRespPcaVec = [vx, vy, vz];
      this.accResp4Hz = new Array(nResp);
      for (let i = 0; i < nResp; i++) {
        this.accResp4Hz[i] = dxArr[i] * vx + dyArr[i] * vy + dzArr[i] * vz;
      }

      const { freqs: xFreqs, psd: xPsd } = SpectralAnalyzer.generatePSD(this.accResp4Hz, 4, 0.6);
      let maxRespP = 0;
      let respF = 0;
      for (let i = 0; i < xFreqs.length; i++) {
        const f = xFreqs[i];
        if (f >= 0.065 && f <= 0.5 && xPsd[i] > maxRespP) {
          maxRespP = xPsd[i];
          respF = f;
        }
      }
      // Store in BPM (not Hz) so all callers and Diagnostics match respRate units
      this.mechRespRate = respF * 60;

      const { freqs: yFreqs, psd: yPsd } = SpectralAnalyzer.generatePSD(this.accSway4Hz, 4, 0.5);
      let maxSwayP = 0;
      let swayF = 0;
      for (let i = 0; i < yFreqs.length; i++) {
        const f = yFreqs[i];
        if (f >= 0.02 && f <= 0.35 && yPsd[i] > maxSwayP) {
          maxSwayP = yPsd[i];
          swayF = f;
        }
      }
      this.swayFreq = swayF;
    }

    // 3. Gait step-cadence detection (1.2-3.5 Hz = 72-210 SPM) when active locomotion (>0.08 G dynamic RMS)
    if (this.kineticEnergy > 0.08 && len >= 64) {
      const magTail: number[] = [];
      const nGait = Math.min(len, Math.round(fs * 4));
      for (let i = len - nGait; i < len; i++) {
        magTail.push(Math.hypot(this.accX[i], this.accY[i], this.accZ[i]));
      }
      const { freqs: gFreqs, psd: gPsd } = SpectralAnalyzer.generatePSD(magTail, fs, 4.0);
      let maxG = 0;
      let peakG = 0;
      for (let i = 0; i < gFreqs.length; i++) {
        if (gFreqs[i] >= 1.2 && gFreqs[i] <= 3.5 && gPsd[i] > maxG) {
          maxG = gPsd[i];
          peakG = gFreqs[i];
        }
      }
      this.cadenceSpm = peakG > 0 ? Math.round(peakG * 60) : 0;
    } else {
      this.cadenceSpm = 0;
    }

    // 4. Seismic Valve Crispness & Murmur Index from Z-axis high-freq/mid-band ratio
    if (this.seismicBuffer.length >= 32) {
      const { freqs: zFreqs, psd: zPsd } = SpectralAnalyzer.generatePSD(
        this.seismicBuffer,
        fs,
        Math.min(25, fs * 0.5)
      );
      let midPower = 0;
      let highPower = 0;
      for (let i = 0; i < zFreqs.length; i++) {
        const f = zFreqs[i];
        if (f >= 2 && f < 10) midPower += zPsd[i];
        else if (f >= 10) highPower += zPsd[i];
      }
      const total = midPower + highPower;
      this.valveCrispness = total > 0 ? Math.min(1, highPower / total) : 0;
      this.murmurIndex = total > 0 ? Math.min(1, midPower / total) : 0;
    }
  }

  getLatest() {
    const idx = this.accX.length - 1;
    if (idx < 0) return { x: 0, y: 0, z: 0 };
    return { x: this.accX[idx], y: this.accY[idx], z: this.accZ[idx] };
  }

  /** Returns true 4 Hz time-aligned chest respiration tail (never stretches 2.5 s across 16 s). */
  getRespAt4Hz(targetLength: number): number[] {
    if (this.accResp4Hz.length < targetLength) return [];
    return this.accResp4Hz.slice(-targetLength);
  }

  getResampledX(targetLength: number): number[] {
    return this.getRespAt4Hz(targetLength);
  }
}

export class CepstrumAnalyzer {
  static analyze(_inputPsd: number[], _sampleRate: number, rr: number[]): CepstrumMetrics {
    const fs = 4;
    const signal = SignalConditioner.resample(rr, fs);
    const N = signal.length;
    if (N < 16) {
      return {
        gamitude: 0,
        dominantQuefrency: 0,
        state: 'CALIBRATING',
        description: 'Buffering signal for cepstral analysis...',
        graphData: []
      };
    }

    // Fast Radix-2 FFT instead of O(N^2) DFT
    const detrended = linearDetrend(signal);
    const M = nextPow2(Math.max(N, 512));
    const re = new Float64Array(M);
    const im = new Float64Array(M);
    for (let i = 0; i < N; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
      re[i] = detrended[i] * w;
    }
    fftRadix2(re, im);

    const halfM = M >> 1;
    const logSpectrum = new Float64Array(halfM);
    let logSum = 0;
    for (let k = 0; k < halfM; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      const lp = Math.log(p + 1e-6);
      logSpectrum[k] = lp;
      logSum += lp;
    }
    const logMean = logSum / halfM;
    for (let k = 0; k < halfM; k++) logSpectrum[k] -= logMean;

    const graphData: { q: number; a: number }[] = [];
    let maxGam = 0;
    let peakQ = 0;
    const freqRes = fs / M;

    // Scan true physiological HRV quefrency periods: 2.0 s (0.50 Hz) to 25.0 s (0.04 Hz)
    for (let q = 2.0; q <= 25.001; q += 0.25) {
      let sum = 0;
      for (let k = 0; k < halfM; k++) {
        const f = k * freqRes;
        if (f > 0.5) break;
        sum += logSpectrum[k] * Math.cos(2 * Math.PI * f * q);
      }
      const val = sum / halfM;
      const magnitude = val * val;
      graphData.push({ q: Math.round(q * 100) / 100, a: magnitude });
      if (q >= 2.5 && q <= 20.0 && magnitude > maxGam) {
        maxGam = magnitude;
        peakQ = q;
      }
    }

    let state = 'INCOHERENT';
    let desc = 'Signal scattered. No dominant periodicity.';
    if (maxGam > 0.5) {
      state = 'LOCKED';
      desc = 'Strong recursive periodicity detected.';
    } else if (maxGam > 0.2) {
      state = 'EMERGING';
      desc = 'Pattern forming.';
    }
    return { gamitude: maxGam, dominantQuefrency: peakQ, state, description: desc, graphData };
  }
}

export class RecurrenceAnalyzer {
  /**
   * Embedded RQA with Kubios HRV defaults (m=10, τ=1, ε=√m·SD, lmin=2).
   * The matrix is not shipped from here; the module rebuilds it from `series`
   * with the user's own settings so postMessage stays small.
   */
  static analyze(rawRr: number[]): RQAMetrics {
    const rr = rawRr.filter(v => Number.isFinite(v) && v > 0);
    const series = rr.slice(-RQA_SERIES_RETAIN);
    const r = computeRqa(series, RQA_KUBIOS_DEFAULTS);
    if (!r.ok) {
      return { rec: 0, det: 0, lmax: 0, entr: 0, state: 'CALIBRATING', matrix: [], series };
    }
    // Same surrogate count and seed as the module, so Diagnostics and the module agree
    const sur = computeSurrogates(r, RQA_KUBIOS_DEFAULTS);
    return {
      rec: r.rec,
      det: r.det,
      lmax: r.lmax,
      entr: r.entr,
      lam: r.lam,
      tt: r.tt,
      vmax: r.vmax,
      lMean: r.lMean,
      eps: r.eps,
      state: classifyRqa(r, sur),
      detZ: sur.ok ? sur.detZ : undefined,
      lamZ: sur.ok ? sur.lamZ : undefined,
      matrix: [],
      series
    };
  }
}

export class PRSAAnalyzer {
  /**
   * Bauer et al. (2006) Phase-Rectified Signal Averaging (PRSA).
   * Anchor points for DC: RR[i] > RR[i-1] (deceleration).
   * Anchor points for AC: RR[i] < RR[i-1] (acceleration).
   * DC = (X(0) + X(1) - X(-1) - X(-2)) / 4 (in ms).
   */
  static calculate(rawRr: number[]): { dc: number; ac: number; curve: number[] } {
    const rr = rawRr.filter(v => Number.isFinite(v) && v > 0);
    const L = 10; // Window half-width -> 21-point averaged curve [-10..+10]
    if (rr.length < 2 * L + 5) return { dc: 0, ac: 0, curve: [] };

    const dcAccum = new Float64Array(2 * L + 1);
    let dcCount = 0;
    const acAccum = new Float64Array(2 * L + 1);
    let acCount = 0;

    for (let i = L; i < rr.length - L; i++) {
      // Exclude ectopic/artifact jumps (>20%) across the core PRSA kernel [i-2..i+1] per Bauer et al.
      let cleanNeighborhood = true;
      for (let j = i - 2; j <= i + 1; j++) {
        if (j > 0 && Math.abs(rr[j] - rr[j - 1]) > rr[j - 1] * 0.2) {
          cleanNeighborhood = false;
          break;
        }
      }
      if (!cleanNeighborhood) continue;

      if (rr[i] - rr[i - 1] > 1.05) {
        for (let k = -L; k <= L; k++) dcAccum[k + L] += rr[i + k];
        dcCount++;
      } else if (rr[i] - rr[i - 1] < -1.05) {
        for (let k = -L; k <= L; k++) acAccum[k + L] += rr[i + k];
        acCount++;
      }
    }

    if (dcCount === 0 && acCount === 0) return { dc: 0, ac: 0, curve: [] };

    const dcCurve = new Array<number>(2 * L + 1);
    const acCurve = new Array<number>(2 * L + 1);
    for (let k = 0; k < 2 * L + 1; k++) {
      dcCurve[k] = dcCount > 0 ? dcAccum[k] / dcCount : 0;
      acCurve[k] = acCount > 0 ? acAccum[k] / acCount : 0;
    }

    const dc =
      dcCount > 0
        ? (dcCurve[L] + dcCurve[L + 1] - dcCurve[L - 1] - dcCurve[L - 2]) / 4
        : 0;
    const ac =
      acCount > 0
        ? (acCurve[L] + acCurve[L + 1] - acCurve[L - 1] - acCurve[L - 2]) / 4
        : 0;

    // Return DC curve centered around its mean (deviations in ms for visualization)
    const meanDc = MathCore.mean(dcCurve);
    const centeredCurve = dcCurve.map(v => v - meanDc);

    return {
      dc: safeNum(dc),
      // Preserve Bauer negative sign for Acceleration Capacity (AC < 0 ms)
      ac: safeNum(ac),
      curve: centeredCurve
    };
  }
}

export class CPCAnalyzer {
  /**
   * Cardiopulmonary Coupling (Thomas et al., 2005) cross-spectral coherence
   * strictly between time-aligned 4 Hz RR and genuine respiratory surrogate
   * (4 Hz chest ACC or beat-resampled EDR). Never fabricates coherence from RR self-differences.
   */
  static analyze(
    rr: number[],
    rWaveAmps: number[],
    accResp4Hz?: number[]
  ): { coherence: number; spectrum: number[] } {
    const rr4 = SignalConditioner.resample(rr, 4);
    if (rr4.length < 48) return { coherence: 0, spectrum: new Array(32).fill(0) };

    let xSeries: number[] = [];
    let ySeries: number[] = [];

    if (accResp4Hz && accResp4Hz.length >= 48) {
      // Exact 4 Hz time-matched tail window (same duration in seconds)
      const n = Math.min(rr4.length, accResp4Hz.length, 240);
      xSeries = rr4.slice(-n);
      ySeries = accResp4Hz.slice(-n);
    } else if (rWaveAmps.length >= 32 && rr.length >= 32) {
      // Pair the trailing k beats of RR and R-wave amplitude (identical beat count -> identical duration)
      const k = Math.min(rr.length, rWaveAmps.length, 160);
      const rrTail = rr.slice(-k);
      const edrTail = rWaveAmps.slice(-k);
      xSeries = SignalConditioner.resample(rrTail, 4);
      // Resample EDR onto the exact same cumulative beat timestamps as rrTail
      const beatT: number[] = [0];
      for (let i = 1; i < k; i++) beatT.push(beatT[i - 1] + rrTail[i] / 1000);
      const totalSec = beatT[k - 1];
      const nOut = xSeries.length;
      ySeries = new Array<number>(nOut);
      let j = 0;
      for (let i = 0; i < nOut; i++) {
        const t = (i / Math.max(1, nOut - 1)) * totalSec;
        while (j < k - 2 && beatT[j + 1] < t) j++;
        const dt = beatT[j + 1] - beatT[j];
        const frac = dt > 1e-6 ? Math.max(0, Math.min(1, (t - beatT[j]) / dt)) : 0;
        ySeries[i] = edrTail[j] + frac * (edrTail[j + 1] - edrTail[j]);
      }
    } else {
      // No genuine independent respiratory signal available -> refuse to fabricate ~100% coherence
      return { coherence: 0, spectrum: new Array(32).fill(0) };
    }

    const N = Math.min(xSeries.length, ySeries.length);
    if (N < 48) return { coherence: 0, spectrum: new Array(32).fill(0) };
    const respSignal = ySeries.slice(-N);
    const rrAligned = xSeries.slice(-N);

    // Welch cross-spectral coherence over overlapping 64-sample segments (or 2 segments)
    const segLen = N >= 160 ? 128 : Math.min(64, nextPow2(Math.max(16, Math.floor(N / 2))) >> 1 || 32);
    // Zero-pad to 256 so the 0–0.4 Hz display has smooth (interpolated) bins
    const M = nextPow2(Math.max(segLen, 256));
    const step = Math.max(8, segLen >> 2);
    const halfM = M >> 1;

    const pxx = new Float64Array(halfM);
    const pyy = new Float64Array(halfM);
    const pxyRe = new Float64Array(halfM);
    const pxyIm = new Float64Array(halfM);
    let segCount = 0;

    for (let start = 0; start + segLen <= N; start += step) {
      const segX = linearDetrend(rrAligned.slice(start, start + segLen));
      const segY = linearDetrend(respSignal.slice(start, start + segLen));
      const reX = new Float64Array(M);
      const imX = new Float64Array(M);
      const reY = new Float64Array(M);
      const imY = new Float64Array(M);

      for (let i = 0; i < segLen; i++) {
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (segLen - 1)));
        reX[i] = segX[i] * w;
        reY[i] = segY[i] * w;
      }
      fftRadix2(reX, imX);
      fftRadix2(reY, imY);

      for (let k = 0; k < halfM; k++) {
        pxx[k] += reX[k] * reX[k] + imX[k] * imX[k];
        pyy[k] += reY[k] * reY[k] + imY[k] * imY[k];
        // X * conj(Y)
        pxyRe[k] += reX[k] * reY[k] + imX[k] * imY[k];
        pxyIm[k] += imX[k] * reY[k] - reX[k] * imY[k];
      }
      segCount++;
    }

    // Magnitude-squared coherence is trivially 1.0 with a single segment and heavily
    // biased upward with very few; refuse to report until ≥3 Welch segments exist.
    if (segCount < 3) return { coherence: 0, spectrum: new Array(32).fill(0) };

    const df = 4 / M;
    const spectrum: number[] = [];
    let cohSum = 0;
    let cohBins = 0;

    // Count Welch segment count K for Benignus (1969) finite-sample MSC bias (approx 1/K_eff)
    let K_seg = 0;
    for (let start = 0; start + segLen <= N; start += step) K_seg++;
    const mscBias = K_seg > 1 ? 1 / K_seg : 0;
    let weightedCohSum = 0;
    let powerWeightSum = 0;
    for (let k = 1; k < halfM; k++) {
      const f = k * df;
      if (f > 0.4) break;
      const denom = pxx[k] * pyy[k];
      const crossMagSq = pxyRe[k] * pxyRe[k] + pxyIm[k] * pxyIm[k];
      const rawCoh = denom > 1e-12 ? Math.min(1, crossMagSq / denom) : 0;
      const coh = Math.max(0, (rawCoh - mscBias) / Math.max(1e-6, 1 - mscBias));
      spectrum.push(coh);
      if (f >= 0.04 && f <= 0.4) {
        cohSum += coh;
        cohBins++;
        const w = pxx[k];
        if (w > 0) {
          weightedCohSum += coh * w;
          powerWeightSum += w;
        }
      }
    }
    const meanWeightedCoh = powerWeightSum > 0 ? weightedCohSum / powerWeightSum : (cohBins > 0 ? cohSum / cohBins : 0);
    cohSum = meanWeightedCoh * cohBins;

    // Resample spectrum to 32 visual bins spanning 0–0.4 Hz
    const outSpec = new Array<number>(32).fill(0);
    if (spectrum.length > 0) {
      for (let i = 0; i < 32; i++) {
        const idx = Math.min(spectrum.length - 1, Math.floor((i / 32) * spectrum.length));
        outSpec[i] = spectrum[idx];
      }
    }

    const coherence = cohBins > 0 ? Math.min(100, (cohSum / cohBins) * 100) : 0;
    return { coherence: safeNum(coherence), spectrum: outSpec };
  }
}

export class VoiceAnalyzer {
  static analyze(audioBuffer: Float32Array, sampleRate: number): VoiceMetrics {
    const N = audioBuffer.length;
    if (N < 256 || sampleRate <= 0) {
      return { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 };
    }

    // 1. RMS Silence Gate (ignore ambient room noise below -46 dBFS)
    let energy = 0;
    let sumAbs = 0;
    for (let i = 0; i < N; i++) {
      const v = audioBuffer[i];
      energy += v * v;
      sumAbs += Math.abs(v);
    }
    const rms = Math.sqrt(energy / N);
    if (rms < 0.005) {
      return { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 };
    }

    // 2. Pitch-range normalized autocorrelation (75 Hz - 400 Hz human voice fundamental)
    const minLag = Math.max(16, Math.floor(sampleRate / 400));
    const maxLag = Math.min(Math.floor(N / 2), Math.ceil(sampleRate / 75));

    let bestCorr = 0;
    let bestLag = minLag;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      const limit = N - lag;
      for (let i = 0; i < limit; i++) {
        const a = audioBuffer[i];
        const b = audioBuffer[i + lag];
        num += a * b;
        denA += a * a;
        denB += b * b;
      }
      const denom = Math.sqrt(denA * denB);
      const r = denom > 0 ? num / denom : 0;
      if (r > bestCorr) {
        bestCorr = r;
        bestLag = lag;
      }
    }

    const clampedR = Math.max(0, Math.min(0.995, bestCorr));
    const tuning = clampedR * 100;
    const hnr = clampedR > 0.01 ? 10 * Math.log10(clampedR / (1 - clampedR)) : 0;

    // 3. Cycle-to-cycle Shimmer & Jitter approximation across pitch periods
    const period = Math.max(16, bestLag);
    const numPeriods = Math.floor(N / period);
    const periodAmps: number[] = [];
    for (let p = 0; p < numPeriods; p++) {
      let peak = 0;
      const start = p * period;
      for (let i = start; i < start + period; i++) {
        const a = Math.abs(audioBuffer[i]);
        if (a > peak) peak = a;
      }
      periodAmps.push(peak);
    }
    let shimmer = 0;
    if (periodAmps.length >= 2) {
      let diffSum = 0;
      for (let p = 1; p < periodAmps.length; p++) {
        diffSum += Math.abs(periodAmps[p] - periodAmps[p - 1]);
      }
      const meanPeak = MathCore.mean(periodAmps) || 1;
      shimmer = Math.min(100, (diffSum / (periodAmps.length - 1) / meanPeak) * 100);
    } else {
      const meanAmp = sumAbs / N;
      let varAmp = 0;
      for (let i = 0; i < N; i++) varAmp += Math.abs(Math.abs(audioBuffer[i]) - meanAmp);
      shimmer = meanAmp > 0.001 ? Math.min(100, (varAmp / N / meanAmp) * 100) : 0;
    }

    const jitter = Math.max(0, (1 - clampedR) * 10);

    return {
      formantTuning: safeNum(tuning),
      jitter: safeNum(jitter),
      shimmer: safeNum(shimmer),
      hnr: Math.max(0, safeNum(hnr))
    };
  }
}

// MAIN ANALYZER: POWER-GATED & UNIT-CONSISTENT
export function analyzeHRV(
  rrIntervals: number[],
  bpm: number,
  age: number,
  tuningSystem: TuningSystem = 'WELL_TEMPERED',
  accMetrics?: KinematicAnalyzer,
  ecgRaw?: number[],
  lmsNoiseReduction?: number,
  rWaveAmps?: number[],
  hemoAnalyzer?: HemodynamicAnalyzer,
  hysteresisHistory?: { hr: number; hrv: number }[],
  voiceMetrics?: VoiceMetrics,
  poweredModules: Record<string, boolean> = {},
  preCleaned?: { nn: number[]; corrections: number }
) {
  const swept = preCleaned
    ? { clean: preCleaned.nn, corrections: preCleaned.corrections }
    : ArtifactSweeper.sweep(rrIntervals);
  const correctedRr = swept.clean;
  const artifacts = swept.corrections;

  // Update kinematic spectral metrics from live accelerometer buffer
  if (accMetrics) {
    accMetrics.computeSpectralMetrics();
  }

  // Stationary trailing <= 360-beat window prevents long-session drift & enforces performance budget
  const stationaryRr = correctedRr.length > 360 ? correctedRr.slice(-360) : correctedRr;

  // Always compute core Time Domain + matched short-horizon 30-beat window for reactive loops
  const vagal = VagalAnalyzer.process(stationaryRr, age);
  const tail30 = stationaryRr.length > 30 ? stationaryRr.slice(-30) : stationaryRr;
  const vagal30 = VagalAnalyzer.process(tail30, age);

  let spectralData: SpectralMetrics = {
    lfHfRatio: 0,
    totalPower: 0,
    vlfPower: 0,
    lfPower: 0,
    hfPower: 0,
    lfNu: 0,
    hfNu: 0,
    dominantFreq: 0,
    coherenceScore: 0,
    spectralState: 'OFF',
    stateDescription: 'Power Off',
    stateColor: '#64748b',
    noiseFloor: 0,
    respRate: 0
  };
  let coherence60s = 0;
  let mayer: MayerWaveMetrics = { power: 0, peakFreq: 0, resonanceScore: 0 };
  let cepstrum: CepstrumMetrics = {
    gamitude: 0,
    dominantQuefrency: 0,
    state: 'OFF',
    description: 'Power Off',
    graphData: []
  };
  let recursion: RecursionMetrics = {
    fundamentalFreq: 0,
    fractalTargets: [],
    recursionScore: 0,
    isCoherent: false,
    internal: { phiRatio: 0, depth: 0 }
  };
  let freqs: number[] = [];
  let psd: number[] = [];

  const hasPoweredKeys = Object.keys(poweredModules).length > 0;
  const isPowered = (key: string) =>
    hasPoweredKeys ? poweredModules[key] === true : true;
  const resampled4Hz = SignalConditioner.resample(correctedRr, 4);

  // --- FREQUENCY DOMAIN (Welch FFT O(M log M)) ---
  const needSpectral =
    isPowered('spectral') ||
    isPowered('mayer') ||
    isPowered('pacer') ||
    isPowered('resonance') ||
    isPowered('neuro') ||
    isPowered('heart_dna') ||
    isPowered('syntropy_wave') ||
    isPowered('space_weather') ||
    isPowered('coherence_memory') ||
    isPowered('time_dilation') ||
    isPowered('polyvagal') ||
    isPowered('resilience') ||
    isPowered('vagal_dynamics') ||
    isPowered('bioinfo_carrier') ||
    isPowered('hvmb_heart') ||
    isPowered('bentov_wave') ||
    isPowered('dyadic_sync') ||
    isPowered('interoception_lab') ||
    isPowered('mcg_dipole') ||
    isPowered('spark') ||
    isPowered('tuner') ||
    isPowered('diagnostics');

  if (needSpectral) {
    const psdResult = SpectralAnalyzer.generatePSD(resampled4Hz, 4);
    freqs = psdResult.freqs;
    psd = psdResult.psd;

    const stationarySmoothness = evaluateRhythmSmoothness(stationaryRr);
    spectralData = SpectralAnalyzer.analyze(psd, freqs, stationarySmoothness);
    mayer = MayerAnalyzer.analyze(psd, freqs);

    // 60 s (240-sample @ 4 Hz) short-horizon coherence for Auto-Pace & reactive feedback
    if (resampled4Hz.length >= 64) {
      const shortPsd = SpectralAnalyzer.generatePSD(resampled4Hz.slice(-240), 4);
      const shortSmooth = evaluateRhythmSmoothness(stationaryRr.slice(-64));
      coherence60s = SpectralAnalyzer.analyze(shortPsd.psd, shortPsd.freqs, shortSmooth).coherenceScore;
    }

    if (isPowered('heart_dna') || isPowered('diagnostics')) {
      cepstrum = CepstrumAnalyzer.analyze(psd, 4, correctedRr);
      recursion = RecursionAnalyzer.analyze(psd, freqs, bpm, spectralData.dominantFreq);
    }
  }

  // --- COMPLEXITY (DFA, SampEn, LLE) ---
  // Uncomputed alpha1/alpha2 stay 0 with alpha1Ready/alpha2Ready = false (never fake 1.00)
  let alpha1 = 0;
  let alpha1Ready = false;
  let alpha2 = 0;
  let alpha2Ready = false;
  let sampEn = 0;
  let lle = 0;
  let mse: MSEMetrics = { scales: [], entropy: [], complexityIndex: 0 };

  if (
    correctedRr.length >= 64 &&
    (isPowered('resilience') ||
      isPowered('syntropy_wave') ||
      isPowered('vagal_age') ||
      isPowered('polyvagal') ||
      isPowered('diagnostics'))
  ) {
    const dfa1 = ComplexityAnalyzer.computeDFA(stationaryRr, 'alpha1');
    if (dfa1.plotData.length >= 2) {
      alpha1 = dfa1.alpha;
      alpha1Ready = true;
    }
  }
  if (
    correctedRr.length >= 150 &&
    (isPowered('syntropy_wave') || isPowered('resilience') || isPowered('diagnostics'))
  ) {
    const dfa2 = ComplexityAnalyzer.computeDFA(stationaryRr, 'alpha2');
    if (dfa2.plotData.length >= 2) {
      alpha2 = dfa2.alpha;
      alpha2Ready = true;
    }
  }
  if (
    isPowered('resilience') ||
    isPowered('vagal_age') ||
    isPowered('syntropy_wave') ||
    isPowered('diagnostics')
  ) {
    sampEn = ComplexityAnalyzer.computeSampEn(stationaryRr);
    if (stationaryRr.length >= 60) {
      mse = ComplexityAnalyzer.computeMSE(stationaryRr);
    }
  }
  if (isPowered('diagnostics') || isPowered('resilience') || isPowered('nonlinear_suite')) {
    lle = ComplexityAnalyzer.computeLLE(stationaryRr);
  }

  // --- GEOMETRIC & TOPOLOGY ---
  let baevsky: BaevskyMetrics = { si: 0, amo: 0, mo: 0, mxdm: 0, zone: 'READY' };
  if (isPowered('distribution') || isPowered('polyvagal') || isPowered('diagnostics')) {
    baevsky = BaevskyAnalyzer.analyze(stationaryRr);
  }

  let geometric = { hti: 0, tinn: 0 };
  if (isPowered('distribution') || isPowered('diagnostics')) {
    geometric = GeometricAnalyzer.analyze(stationaryRr);
  }

  let asymmetry = { porta: 50, guzik: 50, mad: 0, pas: 0, timeIrreversibility: 0 };
  if (
    isPowered('syntropy_wave') ||
    isPowered('polyvagal') ||
    isPowered('lens') ||
    isPowered('diagnostics')
  ) {
    asymmetry = AsymmetryAnalyzer.analyze(stationaryRr);
  }

  let lorenz: LorenzMetrics = { points: [], dimensionScore: 0, coreDensity: 0, state: 'CALIBRATING' };
  if (isPowered('lorenz') || isPowered('diagnostics')) {
    lorenz = LorenzAnalyzer.analyze(stationaryRr);
  }

  let harmonics: HarmonicMetrics = {
    currentInterval: null,
    history: [],
    consonanceScore: 0,
    rootNote: 'C',
    tuningSystem
  };
  if (isPowered('harmonics') || isPowered('diagnostics')) {
    harmonics = HarmonicAnalyzer.analyze(correctedRr, tuningSystem);
  }

  let schumann: AlphaMetrics = {
    schumannScore: 0,
    isLocked: false,
    brainState: 'OFF',
    voiceMessage: '',
    bestLockType: 'NONE',
    bestLockHarmonic: 0,
    targetFreq: 0,
    currentFreq: 0,
    schumannTarget: 0,
    schumannDeviation: 0
  };
  if (isPowered('tuner') || isPowered('space_weather') || isPowered('diagnostics')) {
    schumann = SchumannAnalyzer.analyze(bpm);
  }

  // --- SIGNAL SPECIFIC ---
  let wavelet: WaveletMetrics = { d3Energy: 0, d4Energy: 0, a4Energy: 0, pvcIndex: 0 };
  if ((isPowered('strata') || isPowered('diagnostics')) && ecgRaw) {
    wavelet = WaveletAnalyzer.analyze(ecgRaw);
  }

  let rqa: RQAMetrics = { rec: 0, det: 0, lmax: 0, entr: 0, state: 'CALIBRATING', matrix: [] };
  if (isPowered('recurrence') || isPowered('diagnostics')) {
    rqa = RecurrenceAnalyzer.analyze(stationaryRr);
  }

  let prsaData: { dc: number; ac: number; curve: number[] } = { dc: 0, ac: 0, curve: [] };
  if (isPowered('vagal_dynamics') || isPowered('diagnostics')) {
    prsaData = PRSAAnalyzer.calculate(stationaryRr);
  }

  let cpcData: { coherence: number; spectrum: number[] } = { coherence: 0, spectrum: [] };
  if (isPowered('cardiopulmonary') || isPowered('syntropy_wave') || isPowered('diagnostics')) {
    cpcData = CPCAnalyzer.analyze(correctedRr, rWaveAmps || [], accMetrics?.accResp4Hz);
  }

  let symbolic: SymbolicMetrics = { zeroV: 0, oneV: 0, twoV: 0, forbiddenWords: 0, lzc: 0 };
  if (isPowered('diagnostics') || isPowered('recurrence') || isPowered('resilience') || isPowered('nonlinear_suite')) {
    symbolic = SymbolicAnalyzer.analyze(stationaryRr);
  }

  let topology: TopologyMetrics = { visibilityGraphDensity: 0, assortativity: 0, richClub: 0 };
  if (isPowered('diagnostics') || isPowered('recurrence') || isPowered('resilience') || isPowered('nonlinear_suite')) {
    topology = TopologyAnalyzer.analyze(stationaryRr);
  }

  const sqi = SignalQualityAnalyzer.analyze(ecgRaw || [], artifacts, rrIntervals.length);
  const hemoMetrics = hemoAnalyzer ? hemoAnalyzer.compute(bpm, accMetrics?.pepLatency || 0) : undefined;

  // Hysteresis & Lissajous (strictly time-aligned 4 Hz respiration)
  const hysteresis = HysteresisAnalyzer.analyze(hysteresisHistory || []);
  let lissajousLock = 0;
  if ((isPowered('cardiopulmonary') || isPowered('diagnostics')) && accMetrics) {
    lissajousLock = LissajousAnalyzer.analyze(accMetrics.accResp4Hz, correctedRr);
  }

  // Feature Extractor (ML)
  const featureExtractor = new FeatureExtractor();
  const mlFeatures = featureExtractor.compute(
    accMetrics ? accMetrics.accZ.slice(-100) : [],
    ecgRaw ? ecgRaw.slice(-200) : []
  );

  // Causality & Correntropy on time-aligned 4 Hz 16-second windows (64 samples @ 4 Hz each)
  let causality: CausalityMetrics = { transferEntropy: 0, phaseSlopeIndex: 0, direction: 'CALIBRATING' };
  let correntropy = 0;
  if (isPowered('diagnostics') || isPowered('syntropy_wave')) {
    const breath4 = accMetrics ? accMetrics.getRespAt4Hz(64) : [];
    if (resampled4Hz.length >= 64 && breath4.length === 64) {
      const rrWindow = resampled4Hz.slice(-64);
      causality = CausalityAnalyzer.analyze(rrWindow, breath4);
      correntropy = CorrentropyAnalyzer.compute(rrWindow, breath4);
    }
  }

  // Breathing Mechanics (matched ~20 s window on high-passed 4 Hz 3D PCA when available)
  const recentRr = correctedRr.slice(-20);
  const rsaAmplitude = recentRr.length >= 2 ? Math.max(...recentRr) - Math.min(...recentRr) : 0;
  const recentResp =
    accMetrics && accMetrics.accResp4Hz.length >= 16
      ? accMetrics.accResp4Hz.slice(-80)
      : accMetrics
        ? accMetrics.accX.slice(-200)
        : [];
  const mechAmp = recentResp.length >= 2 ? Math.max(...recentResp) - Math.min(...recentResp) || 0.001 : 1;
  const rsaGain = rsaAmplitude / (mechAmp * 100);
  const breathVelocityRatio = 1.0;

  // Cognitive Reserve (does not penalize slow <9 bpm resonant breathing)
  const advBio = new AdvancedBioMetrics();
  const effRespBpm =
    (accMetrics?.mechRespRate ?? 0) >= 3.5
      ? accMetrics!.mechRespRate
      : spectralData.respRate || 12;
  const cognitive = advBio.analyzeCognitive(
    spectralData.hfPower,
    accMetrics ? accMetrics.kineticEnergy : 0,
    spectralData.lfPower,
    effRespBpm
  );

  // Chakra Bands (Consistent ms^2 units matching spectralData.totalPower)
  const peakFreq = spectralData.dominantFreq > 0 ? spectralData.dominantFreq : 0.1;
  const harmonicBands = getHarmonicChakraBands(peakFreq);
  const totalPower = spectralData.totalPower;
  const df = freqs.length > 1 ? freqs[1] - freqs[0] : 0;

  const getBandPower = (minHz: number, maxHz: number) => {
    if (freqs.length === 0 || df <= 0) return 0;
    let p = 0;
    for (let i = 0; i < freqs.length; i++) {
      if (freqs[i] >= minHz && freqs[i] < maxHz) p += psd[i] * df;
    }
    return p;
  };

  const chakraPowers = {
    CROWN: getBandPower(harmonicBands.crown[0], harmonicBands.crown[1]),
    THIRD_EYE: getBandPower(harmonicBands.thirdEye[0], harmonicBands.thirdEye[1]),
    THROAT: getBandPower(harmonicBands.throat[0], harmonicBands.throat[1]),
    HEART: getBandPower(harmonicBands.heart[0], harmonicBands.heart[1]),
    SOLAR: getBandPower(harmonicBands.solarPlexus[0], harmonicBands.solarPlexus[1]),
    SACRAL: getBandPower(harmonicBands.sacral[0], harmonicBands.sacral[1]),
    ROOT: getBandPower(harmonicBands.root[0], harmonicBands.root[1])
  };
  let alignmentSum = 0;
  Object.values(chakraPowers).forEach(p => {
    alignmentSum += p;
  });
  const alignmentScore = totalPower > 0 ? Math.min(100, (alignmentSum / totalPower) * 100) : 0;

  // Readiness Status
  const readiness: ReadinessMetrics = {
    alpha1,
    readinessScore: 0,
    zone: 'CALIBRATING',
    message: 'Initializing...',
    state: 'CALIBRATING',
    color: '#64748b',
    bufferSize: correctedRr.length,
    isReliable: false,
    artifactPercentage: correctedRr.length > 0 ? (artifacts / correctedRr.length) * 100 : 0,
    statusReason: 'BUFFERING'
  };
  if (alpha1Ready && correctedRr.length >= 64) {
    const artifactPct = (artifacts / correctedRr.length) * 100;
    if (artifactPct > 5) {
      readiness.statusReason = 'NOISE';
      readiness.isReliable = false;
    } else {
      readiness.statusReason = 'ACTIVE';
      readiness.isReliable = true;
    }
    const isResonantSlow =
      effRespBpm > 0 &&
      effRespBpm < TASK_FORCE_LF_HF_BOUNDARY_BPM &&
      spectralData.coherenceScore > 45;
    const deviation = Math.abs(alpha1 - 1.0);
    readiness.readinessScore = isResonantSlow && alpha1 > 1.15
      ? Math.max(70, Math.min(100, Math.round(spectralData.coherenceScore)))
      : Math.max(0, Math.min(100, Math.round(100 - deviation * 200)));
    readiness.artifactPercentage = artifactPct;
    if (alpha1 >= 0.85 && alpha1 <= 1.15) {
      readiness.zone = 'FLOW';
      readiness.message = 'Optimal Fractal State';
      readiness.state = 'FLOW';
      readiness.color = '#2dd4bf';
    } else if (alpha1 > 1.15) {
      readiness.zone = isResonantSlow ? 'RESONANT' : 'RIGID';
      readiness.message = isResonantSlow ? 'Paced Resonance (High alpha1)' : 'System Rigid';
      readiness.state = isResonantSlow ? 'FLOW' : 'RIGID';
      readiness.color = isResonantSlow ? '#38bdf8' : '#fbbf24';
    } else {
      readiness.zone = 'CHAOS';
      readiness.message = 'System Random';
      readiness.state = 'CHAOS';
      readiness.color = '#f472b6';
    }
  }

  const latestAcc = accMetrics?.getLatest() || { x: 0, y: 0, z: 0 };
  const hasAcc = Boolean(accMetrics && accMetrics.timestamps.length > 0);
  const rrRange = correctedRr.length >= 2 ? Math.max(...correctedRr) - Math.min(...correctedRr) : 0;
  const cviProduct = vagal.metrics.sd1 * vagal.metrics.sd2;
  const somaticJitter = accMetrics ? accMetrics.kineticEnergy : 0;
  const somaticScore = hasAcc
    ? Math.max(0, Math.min(100, Math.round(100 - Math.max(0, somaticJitter - 0.015) * 400)))
    : 0;
  const somaticState = !hasAcc
    ? 'CALIBRATING'
    : somaticScore > 80
      ? 'TUNED'
      : somaticScore > 50
        ? 'MINOR STATIC'
        : 'INTERFERENCE';

  const diagnostics: DiagnosticsMetrics = {
    sdnn: safeNum(vagal.metrics.sdnn),
    rmssd: safeNum(vagal.metrics.rmssd),
    rmssd30s: safeNum(vagal30.metrics.rmssd),
    meanHr30s: safeNum(vagal30.metrics.meanHr),
    coherence60s: safeNum(coherence60s),
    sdsd: safeNum(vagal.metrics.sdsd),
    nn50: vagal.nn50,
    pnn50: safeNum(vagal.metrics.pnn50),
    meanRr: safeNum(vagal.metrics.meanRr),
    meanHr: safeNum(vagal.metrics.meanHr),
    sdnnIndex: safeNum(vagal.metrics.sdnn),
    cv: vagal.metrics.meanRr > 0 ? safeNum((vagal.metrics.sdnn / vagal.metrics.meanRr) * 100) : 0,
    rrRange: safeNum(rrRange),
    vlf: safeNum(spectralData.vlfPower),
    lf: safeNum(spectralData.lfPower),
    hf: safeNum(spectralData.hfPower),
    lfHfRatio: safeNum(spectralData.lfHfRatio),
    totalPower: safeNum(spectralData.totalPower),
    lfNu: safeNum(spectralData.lfNu),
    hfNu: safeNum(spectralData.hfNu),
    respRate: safeNum(spectralData.respRate),
    mainPeak: safeNum(spectralData.dominantFreq),
    coherenceScore: safeNum(spectralData.coherenceScore),
    sd1: safeNum(vagal.metrics.sd1),
    sd2: safeNum(vagal.metrics.sd2),
    sd1Sd2Ratio: safeNum(vagal.metrics.sd1Sd2Ratio),
    // Exact Toichi (1997) CVI = log10(16 * SD1 * SD2) matching poincareAnalysis.ts
    cvi: cviProduct > 0 ? safeNum(Math.log10(16 * cviProduct)) : 0,
    csi: vagal.metrics.sd1 > 0 ? safeNum(vagal.metrics.sd2 / vagal.metrics.sd1) : 0,
    sampEn: safeNum(sampEn),
    alpha1: alpha1Ready ? safeNum(alpha1) : 0,
    alpha2: alpha2Ready ? safeNum(alpha2) : 0,
    alpha1Ready,
    alpha2Ready,
    multiscaleEntropy: safeNum(mse.complexityIndex),
    mse,
    lyapunovExponent: safeNum(lle),
    correntropy: safeNum(correntropy),
    vagalEfficiency: vagal.metrics.meanRr > 0 ? safeNum((vagal.metrics.rmssd / vagal.metrics.meanRr) * 100) : 0,
    hti: safeNum(geometric.hti),
    tinn: safeNum(geometric.tinn),
    stressIndex: safeNum(baevsky.si),
    portaIndex: safeNum(asymmetry.porta),
    guzikIndex: safeNum(asymmetry.guzik),
    mad: safeNum(asymmetry.mad),
    pas: safeNum(asymmetry.pas),
    timeIrreversibility: safeNum(asymmetry.timeIrreversibility),
    skewness: safeNum(MathCore.skewness(correctedRr)),
    kurtosis: safeNum(MathCore.kurtosis(correctedRr)),
    turningPointRatio: safeNum(MathCore.turningPointRatio(correctedRr)),
    cepstralGamitude: safeNum(cepstrum.gamitude),
    peakQuefrency: safeNum(cepstrum.dominantQuefrency),
    spectralEntropy: safeNum(MathCore.spectralEntropy(psd)),
    harmonicComplexity: safeNum(symbolic.lzc * 10),
    fundamentalFreq: safeNum(recursion.fundamentalFreq),
    phiRatio: safeNum(recursion.internal.phiRatio),
    recursionDepth: recursion.internal.depth,
    implosionIndex: safeNum(recursion.recursionScore),
    mayerPower: safeNum(mayer.power),
    mayerPeak: safeNum(mayer.peakFreq),
    mayerPurity: safeNum(totalPower > 0 ? (mayer.power / totalPower) * 100 : 0),
    crownPower: safeNum(chakraPowers.CROWN),
    crownFreq: (harmonicBands.crown[0] + harmonicBands.crown[1]) / 2,
    thirdEyePower: safeNum(chakraPowers.THIRD_EYE),
    thirdEyeFreq: (harmonicBands.thirdEye[0] + harmonicBands.thirdEye[1]) / 2,
    throatPower: safeNum(chakraPowers.THROAT),
    throatFreq: (harmonicBands.throat[0] + harmonicBands.throat[1]) / 2,
    heartPower: safeNum(chakraPowers.HEART),
    heartFreq: (harmonicBands.heart[0] + harmonicBands.heart[1]) / 2,
    solarPower: safeNum(chakraPowers.SOLAR),
    solarFreq: (harmonicBands.solarPlexus[0] + harmonicBands.solarPlexus[1]) / 2,
    sacralPower: safeNum(chakraPowers.SACRAL),
    sacralFreq: (harmonicBands.sacral[0] + harmonicBands.sacral[1]) / 2,
    rootPower: safeNum(chakraPowers.ROOT),
    rootFreq: (harmonicBands.root[0] + harmonicBands.root[1]) / 2,
    alignmentScore: safeNum(alignmentScore),
    harmonicRoot: harmonics.rootNote,
    harmonicInterval: harmonics.currentInterval?.name || '--',
    harmonicRatio: harmonics.currentInterval?.ratio || 1,
    harmonicCents: harmonics.currentInterval?.cents || 0,
    harmonicAccuracy: harmonics.currentInterval?.accuracy || 0,
    harmonicConsonance: harmonics.consonanceScore,
    harmonicBaseHz: harmonics.currentInterval?.baseHz || 0,
    harmonicTargetHz: harmonics.currentInterval?.targetHz || 0,
    harmonicTuningSystem: harmonics.tuningSystem,
    schumannLockScore: safeNum(schumann.schumannScore),
    schumannHarmonic: schumann.bestLockHarmonic,
    schumannType: schumann.bestLockType,
    schumannTarget: safeNum(schumann.schumannTarget),
    schumannDeviation: safeNum(schumann.schumannDeviation),
    zpScore: 0,
    zpRefraction: 0,
    zpState: 'CALIBRATING',
    zpPhase: 'IDLE',
    noise_level_mv: 0,
    carrierAmp: 0,
    carrierJitter: 0,
    carrierIntegrity: 0,
    carrierState: 'BUFFERING',
    somaticScore,
    somaticJerk: safeNum(somaticJitter),
    somaticState,
    somaticIntegration: safeNum(lissajousLock),
    accTotalPower: safeNum(accMetrics?.kineticEnergy || 0),
    accX: safeNum(latestAcc.x),
    accY: safeNum(latestAcc.y),
    accZ: safeNum(latestAcc.z),
    contractility: safeNum(accMetrics?.contractilityScore || 0),
    pepLatency: safeNum(accMetrics?.pepLatency || 0),
    mechRespRate: safeNum(accMetrics?.mechRespRate || 0),
    mechRespAmp: safeNum(mechAmp),
    swayFreq: safeNum(accMetrics?.swayFreq || 0),
    swayCoherence: safeNum(lissajousLock),
    swayAmplitude: safeNum(accMetrics?.microTremor || 0),
    microTremor: safeNum(accMetrics?.microTremor || 0),
    postureAngle: safeNum(accMetrics?.postureAngle || 0),
    verticalOscillation: safeNum(accMetrics?.verticalOscillation || 0),
    kineticState: (accMetrics?.kineticEnergy || 0) > 0.08 ? 'MOVING' : 'STILL',
    inspiratoryDutyCycle: safeNum(accMetrics?.inspiratoryDutyCycle || 0.4),
    qtc: 0,
    qrsDuration: 0,
    qtState: 'CALIBRATING',
    vagalLogRmssd: safeNum(vagal.metrics.lnRmssd),
    vagalZScore: safeNum(vagal.metrics.zScore),
    vagalPhysioAge: safeNum(vagal.metrics.physioAge),
    vagalState: vagal.metrics.state,
    baevskyMode: safeNum(baevsky.mo),
    baevskyAmplitude: safeNum(baevsky.amo),
    baevskyRange: safeNum(baevsky.mxdm),
    baevskyZone: baevsky.zone,
    readinessAlpha: safeNum(readiness.alpha1),
    readinessScore: safeNum(readiness.readinessScore),
    readinessZone: readiness.zone,
    readinessArtifacts: safeNum(readiness.artifactPercentage),
    lorenzDimension: safeNum(lorenz.dimensionScore),
    lorenzDensity: safeNum(lorenz.coreDensity),
    lorenzState: lorenz.state,
    fftAlgorithm: 'Cooley-Tukey',
    fftWindow: 'Hanning',
    fftDetrend: 'Linear',
    fftInterpolation: 'Linear 4Hz',
    ecgSource: 'Standard',
    ecgProtocol: 'BLE',
    ecgSampleRate: 130,
    ecgGain: 1.0,
    decelerationCapacity: safeNum(prsaData.dc),
    accelerationCapacity: safeNum(prsaData.ac),
    prsaCurve: prsaData.curve,
    turbulenceOnset: 0,
    turbulenceSlope: 0,
    cpcCoherence: safeNum(cpcData.coherence),
    cpcSpectrum: cpcData.spectrum,
    pulseTransitTime: safeNum(hemoMetrics && hemoMetrics.ppgSignalQuality > 0 ? hemoMetrics.pttMs : 0),
    signalQualityIndex: safeNum(sqi),
    mlFeatures,
    wavelet,
    cognitive,
    functional: advBio.updateFunctional(bpm, latestAcc.y),
    seismic: {
      zAxisBuffer: [...(accMetrics?.seismicBuffer || [])],
      valveCrispness: safeNum(accMetrics?.valveCrispness || 0),
      murmurIndex: safeNum(accMetrics?.murmurIndex || 0)
    },
    gait: {
      symmetryIndex: hasAcc ? accMetrics!.symmetryIndex || 0 : 0,
      leftImpact: accMetrics?.leftImpact || 0,
      rightImpact: accMetrics?.rightImpact || 0,
      cadence: accMetrics?.cadenceSpm || 0,
      harmonicRatio: accMetrics?.harmonicRatio || 0
    },
    twa: { alternansVolts: 0, riskScore: 0, beatParity: 'ODD' },
    telemetry: { batteryLevel: 100, temperature: 37.0, rssi: -50 },
    rqa,
    lmsNoiseReductionDb: lmsNoiseReduction || 0,
    symbolic,
    topology,
    breathMech: {
      rsaAmplitude: safeNum(rsaAmplitude),
      rsaPhaseLag: 0,
      velocityRatio: breathVelocityRatio,
      rsaGain: safeNum(rsaGain)
    },
    voice: voiceMetrics
      ? {
          formantTuning: safeNum(voiceMetrics.formantTuning),
          jitter: safeNum(voiceMetrics.jitter),
          shimmer: safeNum(voiceMetrics.shimmer),
          hnr: safeNum(voiceMetrics.hnr)
        }
      : { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 },
    causality,
    hemo: hemoMetrics,
    hysteresisArea: safeNum(hysteresis.area),
    recoveryElasticity: safeNum(hysteresis.elasticity),
    lissajousLock: safeNum(lissajousLock),
    readinessContract: {
      cardiacReady: correctedRr.length >= 16,
      spectralReady: totalPower > 0 && correctedRr.length >= 24,
      nonlinearReady: alpha1Ready && correctedRr.length >= 64,
      respirationIndependent: hasAcc && (accMetrics?.mechRespRate || 0) > 0,
      somaticReady: hasAcc,
      hemodynamicReady: Boolean(hemoMetrics && hemoMetrics.ppgSignalQuality > 0 && hemoMetrics.pttMs > 0),
      mechanicalSource: hasAcc && (accMetrics?.pepLatency || 0) >= 35 ? 'SCG_LIVE' : 'RR_ONLY',
      warmupProgress01: Math.min(1, correctedRr.length / 64)
    }
  };

  const chakrasMap = CHAKRA_CONFIG.map(config => {
    if (!(isPowered('heart_dna') || isPowered('diagnostics'))) {
      return {
        type: config.type,
        score: 0,
        status: 'OFF',
        metricLabel: '--',
        metricValue: '--',
        color: '#64748b',
        description: ''
      };
    }

    let min = 0;
    let max = 0;
    switch (config.type) {
      case ChakraType.CROWN:
        min = harmonicBands.crown[0];
        max = harmonicBands.crown[1];
        break;
      case ChakraType.THIRD_EYE:
        min = harmonicBands.thirdEye[0];
        max = harmonicBands.thirdEye[1];
        break;
      case ChakraType.THROAT:
        min = harmonicBands.throat[0];
        max = harmonicBands.throat[1];
        break;
      case ChakraType.HEART:
        min = harmonicBands.heart[0];
        max = harmonicBands.heart[1];
        break;
      case ChakraType.SOLAR_PLEXUS:
        min = harmonicBands.solarPlexus[0];
        max = harmonicBands.solarPlexus[1];
        break;
      case ChakraType.SACRAL:
        min = harmonicBands.sacral[0];
        max = harmonicBands.sacral[1];
        break;
      case ChakraType.ROOT:
        min = harmonicBands.root[0];
        max = harmonicBands.root[1];
        break;
    }

    const p = getBandPower(min, max);
    const pct = totalPower > 0 ? p / totalPower : 0;
    return {
      type: config.type,
      score: safeNum(Math.min(1, pct * 4)),
      status: pct > 0.25 ? 'RESONANT' : pct > 0.05 ? 'ACTIVE' : 'QUIET',
      metricLabel: `Band: ${min.toFixed(2)}-${max.toFixed(2)}Hz`,
      metricValue: `${(safeNum(pct) * 100).toFixed(1)}%`,
      color: config.color,
      description: config.description
    };
  });

  return {
    chakras: chakrasMap,
    spectrum: freqs
      .map((f, i) => ({ f: safeNum(f), p: safeNum(psd[i]) }))
      .filter(d => d.f <= 0.6),
    cepstrum,
    mayerWave: mayer,
    signal: resampled4Hz,
    rawSignal: correctedRr,
    recursion,
    vagal: vagal.metrics,
    vagalVisuals: vagal.visuals,
    readiness,
    spectral: spectralData,
    alpha: schumann,
    baevsky,
    diagnostics,
    lorenz,
    harmonics
  };
}
