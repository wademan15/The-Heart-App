import { computeRqa, computeSurrogates, classifyRqa, RQA_KUBIOS_DEFAULTS, RQA_SERIES_RETAIN } from './rqaEngine';
import { analyzeMayerBand } from './mayerDsp';
import {
  ChakraType,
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
} from '../types';
import { analyzeCarrierEnvelope, classifyCarrier, integrityFromJitter, median, EnvelopeBeat } from './carrierEnvelope';
import { CHAKRA_CONFIG } from '../constants';
import { sampleEntropy, calculateMSE } from './complexity';
import { vagalAgeFromLn, zScoreFor } from './vagalAgeNorms';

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

export class MathCore {
  static mean(data: number[]): number {
    if (!data.length) return 0;
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    return sum / data.length;
  }

  static stdDev(data: number[]): number {
    if (data.length < 2) return 0;
    const m = this.mean(data);
    let sq = 0;
    for (let i = 0; i < data.length; i++) {
      const d = data[i] - m;
      sq += d * d;
    }
    return Math.sqrt(sq / (data.length - 1));
  }

  static skewness(data: number[]): number {
    if (data.length < 3) return 0;
    const m = this.mean(data);
    const s = this.stdDev(data);
    if (s === 0) return 0;
    const n = data.length;
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const z = (data[i] - m) / s;
      acc += z * z * z;
    }
    return (n / ((n - 1) * (n - 2))) * acc;
  }

  static kurtosis(data: number[]): number {
    if (data.length < 4) return 0;
    const m = this.mean(data);
    const s = this.stdDev(data);
    if (s === 0) return 0;
    const n = data.length;
    let fourthDiff = 0;
    for (let i = 0; i < n; i++) {
      const z = (data[i] - m) / s;
      const z2 = z * z;
      fourthDiff += z2 * z2;
    }
    return (
      ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * fourthDiff -
      (3 * Math.pow(n - 1, 2)) / ((n - 2) * (n - 3))
    );
  }

  static spectralEntropy(psd: number[]): number {
    if (psd.length < 2) return 0;
    let sum = 0;
    for (let i = 0; i < psd.length; i++) sum += psd[i];
    if (sum <= 0) return 0;
    let entropy = 0;
    for (let i = 0; i < psd.length; i++) {
      const p = psd[i] / sum;
      if (p > 0) entropy -= p * Math.log2(p);
    }
    const denom = Math.log2(psd.length);
    return denom > 0 ? entropy / denom : 0;
  }

  static turningPointRatio(data: number[]): number {
    if (data.length < 3) return 0;
    let turns = 0;
    for (let i = 1; i < data.length - 1; i++) {
      if (
        (data[i] > data[i - 1] && data[i] > data[i + 1]) ||
        (data[i] < data[i - 1] && data[i] < data[i + 1])
      ) {
        turns++;
      }
    }
    return turns / (data.length - 2);
  }

  static zeroCrossingRate(data: number[]): number {
    if (data.length < 2) return 0;
    let count = 0;
    for (let i = 1; i < data.length; i++) {
      if ((data[i] >= 0 && data[i - 1] < 0) || (data[i] < 0 && data[i - 1] >= 0)) {
        count++;
      }
    }
    return count / (data.length - 1);
  }

  static correlate(x: number[], y: number[]): number {
    const n = Math.min(x.length, y.length);
    if (n < 2) return 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += x[i];
      sy += y[i];
    }
    const mx = sx / n;
    const my = sy / n;
    let num = 0;
    let den1 = 0;
    let den2 = 0;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - mx;
      const dy = y[i] - my;
      num += dx * dy;
      den1 += dx * dx;
      den2 += dy * dy;
    }
    const den = Math.sqrt(den1 * den2);
    return den === 0 ? 0 : num / den;
  }

  static linearSlope(x: number[], y: number[]): number {
    const n = x.length;
    if (n !== y.length || n < 2) return 0;
    let sumX = 0;
    let sumY = 0;
    let sumXY = 0;
    let sumXX = 0;
    for (let i = 0; i < n; i++) {
      sumX += x[i];
      sumY += y[i];
      sumXY += x[i] * y[i];
      sumXX += x[i] * x[i];
    }
    const denom = n * sumXX - sumX * sumX;
    if (Math.abs(denom) < 1e-12) return 0;
    return (n * sumXY - sumX * sumY) / denom;
  }
}

export class SignalConditioner {
  static resample(rr: number[], targetHz: number = 4): number[] {
    if (rr.length < 2) return [];
    const timeAxis = new Float64Array(rr.length);
    let currentTime = 0;
    for (let i = 0; i < rr.length; i++) {
      currentTime += rr[i];
      timeAxis[i] = currentTime / 1000;
    }
    const output: number[] = [];
    const step = 1 / targetHz;
    let t = timeAxis[0];
    const endTime = timeAxis[rr.length - 1];
    let idx = 0;
    while (t <= endTime && idx < rr.length - 1) {
      while (idx < rr.length - 1 && t > timeAxis[idx + 1]) idx++;
      if (idx >= rr.length - 1) break;
      const t0 = timeAxis[idx];
      const t1 = timeAxis[idx + 1];
      const dt = t1 - t0;
      const factor = dt > 0 ? (t - t0) / dt : 0;
      output.push(rr[idx] + (rr[idx + 1] - rr[idx]) * factor);
      t += step;
    }
    return output;
  }
}

export class ArtifactSweeper {
  static sweep(rr: number[]): { clean: number[]; corrections: number } {
    if (rr.length < 5) return { clean: rr, corrections: 0 };
    const clean: number[] = [];
    let corrections = 0;
    clean.push(rr[0]);

    for (let i = 1; i < rr.length; i++) {
      const beat = rr[i];
      if (!isFinite(beat) || beat < 250 || beat > 3000) {
        const context = clean.slice(-5);
        const median = medianOf(context.length > 0 ? context : [800]);
        clean.push(median);
        corrections++;
        continue;
      }
      const contextWindow = clean.slice(-10);
      const median = medianOf(contextWindow);
      if (beat > median * 1.75) {
        const splitBeat = beat / 2;
        clean.push(splitBeat);
        clean.push(splitBeat);
        corrections++;
      } else if (
        i < rr.length - 1 &&
        beat + rr[i + 1] < median * 1.3 &&
        beat + rr[i + 1] > median * 0.7
      ) {
        clean.push(beat + rr[i + 1]);
        i++;
        corrections++;
      } else if (Math.abs(beat - median) > median * 0.6) {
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
   * One-sided Power Spectral Density (ms^2 / Hz) via Radix-2 Cooley-Tukey FFT
   * with linear detrending and Parseval-normalized Hann window.
   */
  static generatePSD(
    signal: number[],
    sampleRate: number,
    maxFreq: number = 0.5
  ): { freqs: number[]; psd: number[] } {
    const N = signal.length;
    if (N < 8) return { freqs: [], psd: [] };

    const detrended = linearDetrend(signal);
    const M = nextPow2(Math.max(N, 1024));
    const re = new Float64Array(M);
    const im = new Float64Array(M);

    let windowPower = 0;
    for (let i = 0; i < N; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
      re[i] = detrended[i] * w;
      windowPower += w * w;
    }
    if (windowPower <= 0) return { freqs: [], psd: [] };

    fftRadix2(re, im);

    const df = sampleRate / M;
    const halfM = M >> 1;
    const norm = sampleRate * windowPower;
    const freqs: number[] = [];
    const psd: number[] = [];

    for (let k = 0; k <= halfM; k++) {
      const f = k * df;
      if (f > maxFreq + df * 0.5) break;
      const magSq = re[k] * re[k] + im[k] * im[k];
      const oneSided = k === 0 || k === halfM ? 1 : 2;
      freqs.push(f);
      psd.push((oneSided * magSq) / norm);
    }

    return { freqs, psd };
  }

  static analyze(psd: number[], freqs: number[]): SpectralMetrics {
    if (freqs.length < 2 || psd.length < 2) {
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
      let sum = 0;
      for (let i = 0; i < freqs.length; i++) {
        if (freqs[i] >= min && freqs[i] < max) sum += psd[i] * df;
      }
      return sum;
    };

    const vlf = integrateBand(0.0033, 0.04);
    const lf = integrateBand(0.04, 0.15);
    const hf = integrateBand(0.15, 0.4);
    const total = vlf + lf + hf;

    // Dominant peak in physiological HRV band [0.04, 0.40] Hz
    let maxP = 0;
    let peakF = 0;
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
      if (f >= 0.08 && f <= 0.4 && p > respMaxP) {
        respMaxP = p;
        respPeakF = f;
      }
      if (f > 0.4) {
        noiseBins.push(p);
      }
    }

    // Resolution-independent coherence: integrated power in +/- 0.015 Hz around peak / total power
    const peakBandPower = peakF > 0 ? integrateBand(Math.max(0.04, peakF - 0.015), peakF + 0.015) : 0;
    const coherenceScore = total > 0 ? Math.min(100, (peakBandPower / total) * 100) : 0;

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
      spectralState = coherenceScore > 50 ? 'RESONANT' : 'LF_DOMINANT';
      stateDescription =
        coherenceScore > 50
          ? 'Baroreflex resonance locked near 0.1 Hz.'
          : 'Low-frequency sympathetic / baroreflex activity.';
      stateColor = coherenceScore > 50 ? '#38bdf8' : '#a78bfa';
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
  static process(rr: number[], age: number): { metrics: VagalMetrics; visuals: VagalVisuals; nn50: number } {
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
          physioAge: age,
          chronologicalAge: age,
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
    // Shared norm model (services/vagalAgeNorms.ts) so engine and VagalAgeModule agree
    const vagalAgeEst = vagalAgeFromLn(lnRmssd, 'pooled');
    const physioAge = isFinite(vagalAgeEst.age) ? vagalAgeEst.age : age;
    let zScore = zScoreFor(lnRmssd, age, 'pooled');
    if (!isFinite(zScore)) zScore = -3.0;

    // Exact Poincare geometry (Brennan et al., 2001): SD1 = SDSD / sqrt(2)
    const sd1 = Math.sqrt(0.5 * sdsd * sdsd);
    const sd2 = Math.sqrt(Math.max(0, 2 * sdnn * sdnn - 0.5 * sdsd * sdsd));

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
        pnn50: signedDiffs.length > 0 ? (nn50 / signedDiffs.length) * 100 : 0,
        sdsd,
        zScore,
        physioAge,
        chronologicalAge: age,
        state: zScore > 0.5 ? 'ELITE' : zScore > -0.5 ? 'NORMAL' : 'REDUCED'
      },
      visuals: {
        rsaWave: rr.map((r, i) => ({ i, bpm: r > 0 ? 60000 / r : 0 })),
        poincare: rr.slice(0, -1).map((r, i) => ({ x: r, y: rr[i + 1] })),
        avgRr: meanRr
      },
      nn50
    };
  }
}

export class BaevskyAnalyzer {
  static analyze(rr: number[]): BaevskyMetrics {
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

    // Zero-allocation linear detrending per segment
    for (const n of scales) {
      const segments = Math.floor(len / n);
      if (segments < 2) continue;

      const meanX = (n - 1) / 2;
      const sumXXCentered = (n * (n * n - 1)) / 12;
      let totalVariance = 0;

      for (let s = 0; s < segments; s++) {
        const offset = s * n;
        let sumY = 0;
        for (let k = 0; k < n; k++) sumY += y[offset + k];
        const meanY = sumY / n;

        let covXY = 0;
        for (let k = 0; k < n; k++) {
          covXY += (k - meanX) * (y[offset + k] - meanY);
        }
        const slope = sumXXCentered > 0 ? covXY / sumXXCentered : 0;
        const intercept = meanY - slope * meanX;

        let variance = 0;
        for (let k = 0; k < n; k++) {
          const resid = y[offset + k] - (slope * k + intercept);
          variance += resid * resid;
        }
        totalVariance += variance / n;
      }

      const fluctuation = Math.sqrt(totalVariance / segments);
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
    if (subset.length < 50) return 0;
    let sumLogDiv = 0;
    let count = 0;
    const limit = subset.length - 10;
    for (let i = 0; i < limit; i++) {
      let minDist = Infinity;
      let nearestIdx = -1;
      for (let j = 0; j < limit; j++) {
        if (Math.abs(i - j) < 5) continue;
        const dist = Math.abs(subset[i] - subset[j]);
        if (dist < minDist && dist > 0) {
          minDist = dist;
          nearestIdx = j;
        }
      }
      if (nearestIdx !== -1) {
        const distNext = Math.abs(subset[i + 5] - subset[nearestIdx + 5]);
        if (distNext > 0 && minDist > 0) {
          sumLogDiv += Math.log(distNext / minDist);
          count++;
        }
      }
    }
    return count > 0 ? sumLogDiv / count / 5 : 0;
  }
}

export class GeometricAnalyzer {
  static analyze(rr: number[]): { hti: number; tinn: number } {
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

    if (maxCount === 0) return { hti: 0, tinn: 0 };
    const hti = rr.length / maxCount;

    // Task Force (1996) Triangular Interpolation of NN histogram (least-squares fit)
    const span = maxBin - minBin + 1;
    if (span < 3) {
      return { hti, tinn: span * binSize };
    }

    const hist = new Float64Array(span);
    bins.forEach((count, binIdx) => {
      hist[binIdx - minBin] = count;
    });
    const peakIdx = modeBin - minBin;
    const peakHeight = maxCount;

    // Best left base N in [0, peakIdx - 1]
    let bestN = 0;
    let minLeftErr = Infinity;
    for (let nIdx = 0; nIdx < peakIdx; nIdx++) {
      let err = 0;
      const denom = peakIdx - nIdx;
      for (let k = 0; k < peakIdx; k++) {
        const tri = k <= nIdx ? 0 : (peakHeight * (k - nIdx)) / denom;
        const diff = hist[k] - tri;
        err += diff * diff;
      }
      if (err < minLeftErr) {
        minLeftErr = err;
        bestN = nIdx;
      }
    }

    // Best right base M in [peakIdx + 1, span - 1]
    let bestM = span - 1;
    let minRightErr = Infinity;
    for (let mIdx = peakIdx + 1; mIdx < span; mIdx++) {
      let err = 0;
      const denom = mIdx - peakIdx;
      for (let k = peakIdx + 1; k < span; k++) {
        const tri = k >= mIdx ? 0 : (peakHeight * (mIdx - k)) / denom;
        const diff = hist[k] - tri;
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
  static analyze(rr: number[]) {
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

    // Costa et al. (2017) Percentage of Alternating Segments (PAS, 4-beat windows = 3 diffs)
    let altSegments = 0;
    const segTotal = diffs.length - 2;
    if (segTotal > 0) {
      for (let i = 0; i < segTotal; i++) {
        const d1 = diffs[i];
        const d2 = diffs[i + 1];
        const d3 = diffs[i + 2];
        if (d1 * d2 < 0 && d2 * d3 < 0) {
          altSegments++;
        }
      }
    }
    const pas = segTotal > 0 ? (altSegments / segTotal) * 100 : 0;

    return {
      porta: nonZeroCount > 0 ? (decel / nonZeroCount) * 100 : 50,
      guzik: totalPow > 0 ? (decelPow / totalPow) * 100 : 50,
      mad,
      pas,
      timeIrreversibility
    };
  }
}

export class LorenzAnalyzer {
  static analyze(rr: number[]): LorenzMetrics {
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
  static analyze(rr: number[], tuning: string): HarmonicMetrics {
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
    const intervals = [
      { name: 'Unison', ratio: 1.0, tolerance: 0.02 },
      { name: 'Major 2nd', ratio: 9 / 8, tolerance: 0.03 },
      { name: 'Minor 3rd', ratio: 6 / 5, tolerance: 0.03 },
      { name: 'Major 3rd', ratio: 5 / 4, tolerance: 0.03 },
      { name: 'Perf 4th', ratio: 4 / 3, tolerance: 0.03 },
      { name: 'Perf 5th', ratio: 3 / 2, tolerance: 0.03 },
      { name: 'Phi (Min 6th)', ratio: 1.618, tolerance: 0.05 },
      { name: 'Major 6th', ratio: 5 / 3, tolerance: 0.03 },
      { name: 'Octave', ratio: 2.0, tolerance: 0.05 }
    ];
    let bestMatch = { name: 'Dissonant', ratio, error: 100 };
    for (const int of intervals) {
      const error = Math.abs(ratio - int.ratio);
      if (error < int.tolerance && error < bestMatch.error) {
        bestMatch = { name: int.name, ratio: int.ratio, error };
      }
    }
    const target = bestMatch.name === 'Dissonant' ? 1.0 : bestMatch.ratio;
    const cents = 1200 * Math.log2(ratio / target);
    const accuracy = Math.max(0, 100 - Math.abs(cents) * 2);
    return {
      currentInterval: {
        ratio,
        name: bestMatch.name,
        cents,
        accuracy,
        baseHz: 60000 / r1,
        targetHz: 60000 / r2
      },
      history: [],
      consonanceScore: bestMatch.name === 'Dissonant' ? 20 : Math.max(0, 90 - Math.abs(cents)),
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

    const targets: { type: AlphaMetrics['bestLockType']; mode: 'FIXED' | 'OVERTONE'; freq: number }[] = [
      { type: 'SCHUMANN', mode: 'FIXED', freq: 7.83 },
      { type: 'HARMONIC', mode: 'OVERTONE', freq: 7.83 },
      { type: 'HARMONIC', mode: 'FIXED', freq: 7.83 * 1.5 },
      { type: 'PHI', mode: 'FIXED', freq: 7.83 * PHI }
    ];

    let globalBestDev = 999;
    let globalBestHarmonic = 1;
    let globalBestType: AlphaMetrics['bestLockType'] = 'NONE';
    let globalTargetFreq = 7.83;

    for (const t of targets) {
      for (let h = 1; h <= 32; h++) {
        const harmonicFreq = f * h;
        let dev = 999;
        let targetFreq = t.freq;
        if (t.mode === 'OVERTONE') {
          const k = Math.round(harmonicFreq / 7.83);
          if (k > 0) {
            targetFreq = 7.83 * k;
            dev = Math.abs(harmonicFreq - targetFreq);
          }
        } else {
          dev = Math.abs(harmonicFreq - t.freq);
        }
        if (dev < globalBestDev) {
          globalBestDev = dev;
          globalBestHarmonic = h;
          globalBestType = t.type;
          globalTargetFreq = targetFreq;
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

  getQtHistory(): { qt: number[]; rr: number[] } {
    return { qt: [...this.qtIntervalsMs], rr: [...this.qtPairedRrMs] };
  }

  processSample(mv: number, time: number): CarrierWaveMetrics | null {
    this.rawEcgBuffer.push({ t: time, v: mv });
    if (this.rawEcgBuffer.length > 1000) this.rawEcgBuffer.shift();
    return null;
  }

  onBeat(beatTime: number) {
    this.beatCount++;

    // Search for previous beat's T-wave relative to lastRTime: [lastR + 120ms, min(beatTime - 80ms, lastR + 450ms)]
    let tPeakTime = 0;
    if (this.lastRTime > 0) {
      const winStart = this.lastRTime + 120;
      const winEnd = Math.min(beatTime - 80, this.lastRTime + 450);
      if (winEnd > winStart) {
        let maxV = -Infinity;
        let count = 0;
        for (let i = 0; i < this.rawEcgBuffer.length; i++) {
          const s = this.rawEcgBuffer[i];
          if (s.t >= winStart && s.t <= winEnd) {
            count++;
            if (s.v > maxV) {
              maxV = s.v;
              tPeakTime = s.t;
            }
          }
        }
        if (count >= 4 && isFinite(maxV)) {
          this.tWaveAmps.push(maxV);
          if (this.tWaveAmps.length > 16) this.tWaveAmps.shift();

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

    // R-wave amplitude and QRS FWHM around current beatTime
    const rStart = beatTime - 60;
    const rEnd = beatTime + 60;
    const rWindow = this.rawEcgBuffer.filter(s => s.t >= rStart && s.t <= rEnd);

    if (rWindow.length > 3) {
      let rMax = -Infinity;
      let rMaxTime = beatTime;
      for (let i = 0; i < rWindow.length; i++) {
        if (rWindow[i].v > rMax) {
          rMax = rWindow[i].v;
          rMaxTime = rWindow[i].t;
        }
      }
      if (isFinite(rMax)) {
        // Isoelectric reference: median of the PR segment (~120–60 ms before R)
        const pr: number[] = [];
        for (let i = 0; i < this.rawEcgBuffer.length; i++) {
          const s = this.rawEcgBuffer[i];
          if (s.t >= beatTime - 120 && s.t <= beatTime - 50) pr.push(s.v);
        }
        const iso = pr.length >= 3 ? median(pr) : 0;
        const ampCorr = rMax - iso;

        // Ectopic / artefact gate: RR outside ±20% of recent median
        const rr = this.lastRTime > 0 ? beatTime - this.lastRTime : 0;
        const rrMed = this.recentRr.length >= 4 ? median(this.recentRr) : 0;
        const ectopic = rr > 0 && rrMed > 0 && Math.abs(rr - rrMed) / rrMed > 0.2;
        if (rr > 300 && rr < 2000) {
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
            this.envelopeBeats.push({ t: beatTime, amp: ampCorr, rr });
            if (this.envelopeBeats.length > 96) this.envelopeBeats.shift();
          }
        }

        const threshold = rMax * 0.5;
        let leftT = rMaxTime;
        for (let i = rWindow.length - 1; i >= 0; i--) {
          if (rWindow[i].t < rMaxTime && rWindow[i].v < threshold) {
            leftT = rWindow[i].t;
            break;
          }
        }
        let rightT = rMaxTime;
        for (let i = 0; i < rWindow.length; i++) {
          if (rWindow[i].t > rMaxTime && rWindow[i].v < threshold) {
            rightT = rWindow[i].t;
            break;
          }
        }
        const fwhm = rightT - leftT;
        this.qrsDuration = fwhm > 10 ? Math.min(180, Math.max(60, fwhm * 1.6)) : 90;
      }
    }

    // Bazett QTc (ms) & Beat-to-Beat QT History for Berger QTVI
    if (this.lastRTime > 0 && tPeakTime > this.lastRTime) {
      const rawQT = tPeakTime - this.lastRTime + 60;
      const rr = beatTime - this.lastRTime;
      if (rr > 300 && rr < 2000 && rawQT >= 220 && rawQT <= 620) {
        this.qtc = rawQT / Math.sqrt(rr / 1000);
        this.qtIntervalsMs.push(rawQT);
        this.qtPairedRrMs.push(rr);
        if (this.qtIntervalsMs.length > 64) {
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

  processSample(mv: number, timestamp: number) {
    this.ecgBuffer.push({ t: timestamp, v: mv });
    if (this.ecgBuffer.length > 1000) this.ecgBuffer.shift();
  }

  onBeat(timestamp: number) {
    if (this.lastRPeak > 0) {
      const rrMs = timestamp - this.lastRPeak;
      // Ignore implausible RR spikes (<250ms or >2500ms)
      if (rrMs >= 250 && rrMs <= 2500) {
        const bpm = Math.round((60000 / rrMs) * 10) / 10;
        // Rate-adapted physiological QT duration (Bazett: 390 ms * sqrt(RR_sec))
        const qtEstMs = Math.min(440, Math.max(260, Math.round(390 * Math.sqrt(rrMs / 1000))));
        const diastoleStart = this.lastRPeak + qtEstMs + 35;
        const diastoleEnd = timestamp - 60;
        const diastoleDurationMs = Math.max(0, Math.round(diastoleEnd - diastoleStart));

        if (diastoleEnd > diastoleStart) {
          const pts: { t: number; v: number }[] = [];
          for (let i = 0; i < this.ecgBuffer.length; i++) {
            const s = this.ecgBuffer[i];
            if (s.t >= diastoleStart && s.t <= diastoleEnd) pts.push(s);
          }

          if (pts.length >= 6) {
            // Linear detrending across TP segment isolates EMG/electrical floor from slow breathing drift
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
            const rawRefraction = Math.min(100, Math.max(0, (detrendedRms / 0.05) * 100));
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
              diastole_duration_ms: diastoleDurationMs,
              electrical_stillness: Math.round(electricalStillness),
              mechanical_stillness: this.currentMetrics.mechanical_stillness ?? 100,
              bpm,
              orbit_radius: refraction,
              phase: bpm > 95 ? 'REFRACTORY' : 'MEASURING',
              state: refraction < 15 ? 'ZERO_POINT' : refraction < 35 ? 'RIPPLES' : 'TURBULENCE',
              message:
                bpm > 95
                  ? 'High BPM Gating'
                  : refraction < 15
                    ? 'Vacuum Locked'
                    : refraction < 35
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

  getMetrics(accNoise: number = 0): ZeroPointMetrics {
    if (this.currentMetrics.status === 'CALIBRATING') {
      return { ...this.currentMetrics };
    }
    const electricalStability = Math.max(0, 100 - this.currentMetrics.refraction_index);
    const mechanicalStillness = Math.max(0, 100 - Math.min(100, accNoise * 1000));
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
  compute(accBuffer: number[], ecgBuffer: number[]): MLFeatures {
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
  analyzeCognitive(hfPower: number, accActivity: number): CognitiveMetrics {
    const vagalReserve = Math.min(1, hfPower / 1000);
    const cost = Math.min(1, accActivity * 5);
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

    const r = rr.slice(-n);
    const b = breath.slice(-n);

    const rFuture = r.slice(1);
    const rPast = r.slice(0, -1);
    const bFuture = b.slice(1);
    const bPast = b.slice(0, -1);

    const bh = MathCore.correlate(bPast, rFuture);
    const hb = MathCore.correlate(rPast, bFuture);

    const psi = bh - hb;
    const te = Math.abs(psi);

    let direction: CausalityMetrics['direction'] = 'BALANCED';
    if (psi > 0.08) direction = 'TOP_DOWN';
    else if (psi < -0.08) direction = 'BOTTOM_UP';

    return {
      transferEntropy: te,
      phaseSlopeIndex: psi,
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
  private beatVerdicts: boolean[] = [];
  private consecutiveRejects = 0;
  private lastPep = 50;
  private ecgRPeakTimes: number[] = [];
  private patHistory: number[] = [];
  private pttHistory: number[] = [];
  private thermalState: 'NORMAL' | 'WARM' | 'COOLING' = 'NORMAL';
  private cameraState: 'OFF' | 'SEARCHING' | 'COVER_LENS' | 'MEASURING' | 'COOLDOWN' = 'OFF';
  private sqiBuffer: number[] = [];
  private calibration: { sys: number; dia: number; ptt: number } | null = null;

  /** Locks a cuff anchor. Refuses (returns false) when no valid reference PTT is available. */
  setCalibration(sys: number, dia: number, anchorPtt?: number): boolean {
    const valid = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 40 && v <= 500;
    const ref = valid(anchorPtt) ? anchorPtt : this.pttHistory.length > 0 ? MathCore.mean(this.pttHistory) : NaN;
    if (!valid(ref) || !(sys > dia)) return false;
    this.calibration = { sys, dia, ptt: ref };
    return true;
  }

  clearCalibration() {
    this.calibration = null;
  }

  getPttHistory(): number[] {
    return this.pttHistory;
  }

  getFootVsPeakDeltaMs(): number {
    if (this.footToPeakDeltas.length === 0) return 0;
    return MathCore.mean(this.footToPeakDeltas);
  }

  processPPG(val: number, time: number, redness: number) {
    this.ppgBuffer.push({ t: time, v: val });
    if (this.ppgBuffer.length > 300) this.ppgBuffer.shift();

    let acAmplitude = 0;
    let recentMin = 0;
    let recentDc = 0;
    if (this.ppgBuffer.length > 30) {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      const start = Math.max(0, this.ppgBuffer.length - 60);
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

    // Guided placement: lens not covered -> covered but no pulse yet (hold still) -> measuring
    const dcLevel = this.ppgBuffer.length > 30 ? recentDc : val;
    if (redness < 0.3 || dcLevel < 10) {
      this.cameraState = 'COVER_LENS';
    } else if (acAmplitude > 2) {
      this.cameraState = 'MEASURING';
    } else {
      this.cameraState = 'SEARCHING';
    }

    // Parabolic sub-frame peak interpolation using true inter-frame timestamp spacing
    if (this.ppgBuffer.length >= 5) {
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

    if (this.cameraState !== 'MEASURING') {
      this.sqiBuffer.push(redness * 100);
    } else {
      this.sqiBuffer.push(val);
    }
    if (this.sqiBuffer.length > 120) this.sqiBuffer.shift();
  }

  registerRPeak(time: number, _ecgVal: number) {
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
    if (this.ecgRPeakTimes.length < 1 || this.ppgFootTimes.length < 1) return;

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
    this.beatPtt.push(Math.max(40, pat - this.lastPep));
    if (this.beatPat.length > 60) {
      this.beatPat.shift();
      this.beatPtt.shift();
    }
  }

  private computePpgSqi(): number {
    if (this.cameraState !== 'MEASURING') {
      return this.sqiBuffer.length > 0 ? this.sqiBuffer[this.sqiBuffer.length - 1] : 0;
    }
    if (this.sqiBuffer.length < 30) return 0;

    // Perfusion AC/DC + periodicity autocorrelation (sinusoidal PPG scores high, noise scores low)
    const mean = MathCore.mean(this.sqiBuffer);
    const std = MathCore.stdDev(this.sqiBuffer);
    if (std < 1e-4) return 0;

    // Normalize detrended series
    const n = this.sqiBuffer.length;
    const centered = new Float64Array(n);
    let energy = 0;
    for (let i = 0; i < n; i++) {
      centered[i] = this.sqiBuffer[i] - mean;
      energy += centered[i] * centered[i];
    }
    if (energy <= 0) return 0;

    // Best normalized autocorrelation peak in physiological HR lag range (approx 0.35s - 1.5s)
    const minLag = Math.min(n - 5, 15);
    const maxLag = Math.min(n - 2, 75);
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

  compute(currentHr: number, pepMs: number = 50): HemodynamicMetrics {
    const pat = this.patHistory.length > 0 ? MathCore.mean(this.patHistory) : 0;
    const safePep = pepMs > 0 ? pepMs : 50;
    this.lastPep = safePep;
    const ptt = pat > 0 ? Math.max(40, pat - safePep) : 0;

    if (ptt > 0) {
      const lastPtt = this.pttHistory[this.pttHistory.length - 1];
      if (lastPtt === undefined || Math.abs(ptt - lastPtt) > 0.01) {
        this.pttHistory.push(ptt);
        if (this.pttHistory.length > 16) this.pttHistory.shift();
      }
    }

    const stiffness = ptt > 0 ? (1 / ptt) * 1000 : 0;
    const sqi = this.computePpgSqi();

    let sys = 0;
    let dia = 0;

    if (pat > 0 && ptt > 0) {
      if (this.calibration) {
        const gamma = 0.04;
        sys = this.calibration.sys + (2 / gamma) * Math.log(this.calibration.ptt / ptt);
        dia = this.calibration.dia + (2 / gamma) * Math.log(this.calibration.ptt / ptt) * 0.6;
      } else {
        // Population log-linear Moens-Korteweg baseline
        sys = -45 * Math.log(ptt / 180) + 0.3 * (currentHr - 70) + 118;
        dia = -28 * Math.log(ptt / 180) + 0.18 * (currentHr - 70) + 76;
      }
      sys = Math.max(80, Math.min(190, sys));
      dia = Math.max(50, Math.min(120, dia));
    }

    return {
      patMs: pat,
      pttMs: ptt,
      pepMs: safePep,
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
        : 0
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

    let area = 0;
    for (let i = 0; i < sm.length; i++) {
      const a = sm[i];
      const b = sm[(i + 1) % sm.length];
      const ax = (a.hr - minHR) / hrSpan, ay = (a.hrv - minHRV) / hrvSpan;
      const bx = (b.hr - minHR) / hrSpan, by = (b.hrv - minHRV) / hrvSpan;
      area += ax * by - bx * ay;
    }
    const lagIndex = Math.min(100, Math.abs(area) * 0.5 * 200);

    const pre = sm.slice(0, peakIdx + 1);
    const post = sm.slice(peakIdx);
    if (post.length < 5 || pre.length < 2) return { area: lagIndex, elasticity: 0 };
    const baseHR = Math.min(...pre.map(p => p.hr));
    const baseHRV = Math.max(...pre.map(p => p.hrv));
    const nadirHRV = Math.min(...post.map(p => p.hrv));
    const last = post[post.length - 1];
    const rise = Math.max(1, maxHR - baseHR);
    const deficit = baseHRV - nadirHRV;
    const hrFrac = Math.max(0, Math.min(1, (maxHR - last.hr) / rise));
    const hrvFrac = deficit > 1 ? Math.max(0, Math.min(1, (last.hrv - nadirHRV) / deficit)) : 1;
    const elasticity = Math.max(0, Math.min(1, 0.5 * hrFrac + 0.5 * hrvFrac));

    return { area: lagIndex, elasticity };
  }
}

export class LissajousAnalyzer {
  static analyze(accBuffer: { x: number }[], rrBuffer: number[]): number {
    if (accBuffer.length < 30 || rrBuffer.length < 20) return 0;
    const rr4 = SignalConditioner.resample(rrBuffer, 4);
    const n = Math.min(64, rr4.length, accBuffer.length);
    if (n < 16) return 0;

    const rrSlice = rr4.slice(-n);
    const accSlice: number[] = [];
    const ratio = accBuffer.length / n;
    for (let i = 0; i < n; i++) {
      accSlice.push(accBuffer[Math.min(accBuffer.length - 1, Math.floor(i * ratio))].x);
    }

    // Best cross-correlation magnitude across small phase lags (0..6 samples = 0..1.5s)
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

  pepLatency: number = 0;
  mechRespRate: number = 0;
  swayFreq: number = 0;
  kineticEnergy: number = 0;
  verticalOscillation: number = 0;
  microTremor: number = 0;
  postureAngle: number = 0;
  inspiratoryDutyCycle: number = 0.4;
  symmetryIndex: number = 100;
  leftImpact: number = 0;
  rightImpact: number = 0;
  harmonicRatio: number = 0;
  seismicBuffer: number[] = [];
  valveCrispness: number = 0;
  murmurIndex: number = 0;

  private lastRPeakTime: number = 0;

  pushSample(t: number, x: number, y: number, z: number) {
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

    if (this.accX.length > 500) {
      this.accX.shift();
      this.accY.shift();
      this.accZ.shift();
      this.timestamps.shift();
    }

    this.seismicBuffer.push(gZ);
    if (this.seismicBuffer.length > 200) this.seismicBuffer.shift();

    const len = this.accX.length;
    const dx = len > 1 ? gX - this.accX[len - 2] : 0;
    const dy = len > 1 ? gY - this.accY[len - 2] : 0;
    const dz = len > 1 ? gZ - this.accZ[len - 2] : 0;

    this.kineticEnergy = Math.sqrt(dx * dx + dy * dy + dz * dz);

    const magnitude = Math.sqrt(gX * gX + gY * gY + gZ * gZ) || 1;
    const normalizedZ = Math.max(-1, Math.min(1, gZ / magnitude));
    this.postureAngle = Math.abs(Math.acos(normalizedZ) * (180 / Math.PI) - 90);
  }

  /**
   * Analyze the PREVIOUS R-peak whose [+30ms, +200ms] mechanical SCG ejection window
   * is already present in `this.timestamps` / `this.accZ`.
   */
  notifyRPeak(rTime: number) {
    const prevR = this.lastRPeakTime;
    this.lastRPeakTime = rTime;
    if (prevR <= 0) return;

    const searchStart = prevR + 30;
    const searchEnd = prevR + 200;

    const candidates: { val: number; t: number }[] = [];
    for (let i = this.timestamps.length - 1; i >= 0; i--) {
      const t = this.timestamps[i];
      if (t < searchStart) break;
      if (t <= searchEnd) {
        candidates.push({ val: this.accZ[i], t });
      }
    }

    if (candidates.length < 4) return;

    let maxJerk = 0;
    let impactTime = 0;
    for (let i = 0; i < candidates.length - 1; i++) {
      const jerk = Math.abs(candidates[i].val - candidates[i + 1].val);
      if (jerk > maxJerk) {
        maxJerk = jerk;
        impactTime = candidates[i].t;
      }
    }

    if (impactTime > prevR && maxJerk > 0.005) {
      this.pepLatency = Math.max(30, Math.min(180, impactTime - prevR));
    }
  }

  computeSpectralMetrics() {
    const len = this.timestamps.length;
    if (len < 20) return;

    const totalSec = (this.timestamps[len - 1] - this.timestamps[0]) / 1000;
    const fs = totalSec > 0.2 ? (len - 1) / totalSec : 50;

    // 1. Micro-tremor & Vertical Oscillation
    const recentZ = this.accZ.slice(-64);
    this.microTremor = MathCore.stdDev(recentZ);
    const recentY = this.accY.slice(-64);
    this.verticalOscillation = MathCore.stdDev(recentY) * 100;

    // 2. Mechanical Respiration Rate (0.08 - 0.5 Hz peak on chest X-axis)
    const { freqs: xFreqs, psd: xPsd } = SpectralAnalyzer.generatePSD(this.accX, fs, 1.0);
    let maxRespP = 0;
    let respF = 0;
    let maxSwayP = 0;
    let swayF = 0;
    for (let i = 0; i < xFreqs.length; i++) {
      const f = xFreqs[i];
      if (f >= 0.08 && f <= 0.5 && xPsd[i] > maxRespP) {
        maxRespP = xPsd[i];
        respF = f;
      }
      if (f >= 0.02 && f <= 0.35 && xPsd[i] > maxSwayP) {
        maxSwayP = xPsd[i];
        swayF = f;
      }
    }
    this.mechRespRate = respF;
    this.swayFreq = swayF;

    // 3. Seismic Valve Crispness & Murmur Index from Z-axis high-freq/mid-band ratio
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

  getResampledX(targetLength: number): number[] {
    if (this.accX.length === 0) return new Array(targetLength).fill(0);
    const result: number[] = [];
    const ratio = this.accX.length / targetLength;
    for (let i = 0; i < targetLength; i++) {
      const index = Math.floor(i * ratio);
      result.push(this.accX[Math.min(this.accX.length - 1, index)] || 0);
    }
    return result;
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

    for (let q = 0.3; q <= 1.5001; q += 0.01) {
      let sum = 0;
      for (let k = 0; k < halfM; k++) {
        const f = k * freqRes;
        sum += logSpectrum[k] * Math.cos(2 * Math.PI * f * q);
      }
      const val = sum / halfM;
      const magnitude = val * val;
      graphData.push({ q: Math.round(q * 100) / 100, a: magnitude });
      if (q >= 0.4 && q <= 1.2 && magnitude > maxGam) {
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
  static analyze(rr: number[]): RQAMetrics {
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
  static calculate(rr: number[]): { dc: number; ac: number; curve: number[] } {
    const L = 10; // Window half-width -> 21-point averaged curve [-10..+10]
    if (rr.length < 2 * L + 5) return { dc: 0, ac: 0, curve: [] };

    const dcAccum = new Float64Array(2 * L + 1);
    let dcCount = 0;
    const acAccum = new Float64Array(2 * L + 1);
    let acCount = 0;

    for (let i = L; i < rr.length - L; i++) {
      // Exclude extreme beat-to-beat jumps (>20%) per Bauer et al.
      if (Math.abs(rr[i] - rr[i - 1]) > rr[i - 1] * 0.2) continue;

      if (rr[i] > rr[i - 1]) {
        for (let k = -L; k <= L; k++) dcAccum[k + L] += rr[i + k];
        dcCount++;
      } else if (rr[i] < rr[i - 1]) {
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
      ac: safeNum(Math.abs(ac)),
      curve: centeredCurve
    };
  }
}

export class CPCAnalyzer {
  /**
   * Cardiopulmonary Coupling (Thomas et al., 2005) cross-spectral coherence
   * between resampled RR tachogram and ECG-derived respiration (rWaveAmps) or chest accel.
   */
  static analyze(
    rr: number[],
    rWaveAmps: number[],
    accResp?: number[]
  ): { coherence: number; spectrum: number[] } {
    const rr4 = SignalConditioner.resample(rr, 4);
    const N = rr4.length;
    if (N < 32) return { coherence: 0, spectrum: new Array(32).fill(0) };

    // Choose respiration surrogate: prefer rWaveAmps (EDR), then chest accX, then bandpass proxy
    let respSignal: number[] = [];
    if (rWaveAmps.length >= 16) {
      respSignal = new Array<number>(N);
      const ratio = rWaveAmps.length / N;
      for (let i = 0; i < N; i++) {
        respSignal[i] = rWaveAmps[Math.min(rWaveAmps.length - 1, Math.floor(i * ratio))];
      }
    } else if (accResp && accResp.length >= 16) {
      respSignal = new Array<number>(N);
      const ratio = accResp.length / N;
      for (let i = 0; i < N; i++) {
        respSignal[i] = accResp[Math.min(accResp.length - 1, Math.floor(i * ratio))];
      }
    } else {
      // Fallback: 1-beat lagged RR difference proxy (high-frequency RSA component)
      respSignal = rr4.map((v, idx) => (idx > 0 ? v - rr4[idx - 1] : 0));
    }

    // Welch cross-spectral coherence over overlapping 64-sample segments (or 2 segments)
    const segLen = Math.min(64, nextPow2(Math.max(16, Math.floor(N / 2))) >> 1 || 32);
    // Zero-pad to 256 so the 0–0.4 Hz display has smooth (interpolated) bins
    const M = nextPow2(Math.max(segLen, 256));
    const step = Math.max(8, segLen >> 1);
    const halfM = M >> 1;

    const pxx = new Float64Array(halfM);
    const pyy = new Float64Array(halfM);
    const pxyRe = new Float64Array(halfM);
    const pxyIm = new Float64Array(halfM);
    let segCount = 0;

    for (let start = 0; start + segLen <= N; start += step) {
      const segX = linearDetrend(rr4.slice(start, start + segLen));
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

    for (let k = 1; k < halfM; k++) {
      const f = k * df;
      if (f > 0.4) break;
      const denom = pxx[k] * pyy[k];
      const crossMagSq = pxyRe[k] * pxyRe[k] + pxyIm[k] * pxyIm[k];
      const coh = denom > 1e-12 ? Math.min(1, crossMagSq / denom) : 0;
      spectrum.push(coh);
      if (f >= 0.04 && f <= 0.4) {
        cohSum += coh;
        cohBins++;
      }
    }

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
  poweredModules: Record<string, boolean> = {}
) {
  const { clean: correctedRr, corrections: artifacts } = ArtifactSweeper.sweep(rrIntervals);

  // Update kinematic spectral metrics from live accelerometer buffer
  if (accMetrics) {
    accMetrics.computeSpectralMetrics();
  }

  // Always compute core Time Domain
  const vagal = VagalAnalyzer.process(correctedRr, age);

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

  const isPowered = (key: string) => poweredModules[key] !== false;
  const resampled4Hz = SignalConditioner.resample(correctedRr, 4);

  // --- FREQUENCY DOMAIN (FFT O(M log M)) ---
  if (
    isPowered('spectral') ||
    isPowered('chakra') ||
    isPowered('mayer') ||
    isPowered('recursion') ||
    isPowered('cepstrum') ||
    isPowered('cognitive') ||
    isPowered('diagnostics')
  ) {
    const psdResult = SpectralAnalyzer.generatePSD(resampled4Hz, 4);
    freqs = psdResult.freqs;
    psd = psdResult.psd;

    spectralData = SpectralAnalyzer.analyze(psd, freqs);
    mayer = MayerAnalyzer.analyze(psd, freqs);

    if (isPowered('cepstrum')) {
      cepstrum = CepstrumAnalyzer.analyze(psd, 4, correctedRr);
    }

    if (isPowered('recursion')) {
      recursion = RecursionAnalyzer.analyze(psd, freqs, bpm, spectralData.dominantFreq);
    }
  }

  // --- COMPLEXITY (DFA, SampEn, LLE) ---
  let alpha1 = 1.0;
  let alpha2 = 1.0;
  let sampEn = 0;
  let lle = 0;
  let mse: MSEMetrics = { scales: [], entropy: [], complexityIndex: 0 };

  if (isPowered('readiness') || isPowered('syntropy_wave')) {
    const dfa1 = ComplexityAnalyzer.computeDFA(correctedRr, 'alpha1');
    alpha1 = dfa1.alpha;
  }
  if (isPowered('horizon') || isPowered('syntropy_wave')) {
    const dfa2 = ComplexityAnalyzer.computeDFA(correctedRr, 'alpha2');
    alpha2 = dfa2.alpha;
  }
  if (isPowered('entropy') || isPowered('diagnostics') || isPowered('syntropy_wave')) {
    sampEn = ComplexityAnalyzer.computeSampEn(correctedRr);
    if (correctedRr.length >= 60) {
      mse = ComplexityAnalyzer.computeMSE(correctedRr);
    }
  }
  if (isPowered('diagnostics')) {
    lle = ComplexityAnalyzer.computeLLE(correctedRr);
  }

  // --- GEOMETRIC & TOPOLOGY ---
  let baevsky: BaevskyMetrics = { si: 0, amo: 0, mo: 0, mxdm: 0, zone: 'READY' };
  if (isPowered('distribution') || isPowered('baevsky') || isPowered('diagnostics')) {
    baevsky = BaevskyAnalyzer.analyze(correctedRr);
  }

  let geometric = { hti: 0, tinn: 0 };
  if (isPowered('distribution') || isPowered('pyramid') || isPowered('diagnostics')) {
    geometric = GeometricAnalyzer.analyze(correctedRr);
  }

  let asymmetry = { porta: 50, guzik: 50, mad: 0, pas: 0, timeIrreversibility: 0 };
  if (isPowered('syntropy_wave') || isPowered('compass') || isPowered('lens') || isPowered('diagnostics')) {
    asymmetry = AsymmetryAnalyzer.analyze(correctedRr);
  }

  let lorenz: LorenzMetrics = { points: [], dimensionScore: 0, coreDensity: 0, state: 'CALIBRATING' };
  if (isPowered('lorenz')) {
    lorenz = LorenzAnalyzer.analyze(correctedRr);
  }

  let harmonics: HarmonicMetrics = {
    currentInterval: null,
    history: [],
    consonanceScore: 0,
    rootNote: 'C',
    tuningSystem
  };
  if (isPowered('harmonics')) {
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
  if (isPowered('tuner')) {
    schumann = SchumannAnalyzer.analyze(bpm);
  }

  // --- SIGNAL SPECIFIC ---
  let wavelet: WaveletMetrics = { d3Energy: 0, d4Energy: 0, a4Energy: 0, pvcIndex: 0 };
  if (isPowered('strata') && ecgRaw) {
    wavelet = WaveletAnalyzer.analyze(ecgRaw);
  }

  let rqa: RQAMetrics = { rec: 0, det: 0, lmax: 0, entr: 0, state: 'CALIBRATING', matrix: [] };
  if (isPowered('recurrence')) {
    rqa = RecurrenceAnalyzer.analyze(correctedRr);
  }

  let prsaData: { dc: number; ac: number; curve: number[] } = { dc: 0, ac: 0, curve: [] };
  if (isPowered('vagal_dynamics') || isPowered('prsa') || isPowered('diagnostics')) {
    prsaData = PRSAAnalyzer.calculate(correctedRr);
  }

  let cpcData: { coherence: number; spectrum: number[] } = { coherence: 0, spectrum: [] };
  if (isPowered('cardiopulmonary') || isPowered('cpc') || isPowered('diagnostics')) {
    cpcData = CPCAnalyzer.analyze(correctedRr, rWaveAmps || [], accMetrics?.accX);
  }

  let symbolic: SymbolicMetrics = { zeroV: 0, oneV: 0, twoV: 0, forbiddenWords: 0, lzc: 0 };
  if (isPowered('symbolic') || isPowered('diagnostics')) {
    symbolic = SymbolicAnalyzer.analyze(correctedRr);
  }

  let topology: TopologyMetrics = { visibilityGraphDensity: 0, assortativity: 0, richClub: 0 };
  if (isPowered('diagnostics')) {
    topology = TopologyAnalyzer.analyze(correctedRr);
  }

  const sqi = SignalQualityAnalyzer.analyze(ecgRaw || [], artifacts, rrIntervals.length);
  const hemoMetrics = hemoAnalyzer ? hemoAnalyzer.compute(bpm, accMetrics?.pepLatency) : undefined;

  // Hysteresis & Lissajous
  const hysteresis = HysteresisAnalyzer.analyze(hysteresisHistory || []);
  let lissajousLock = 0;
  if ((isPowered('cardiopulmonary') || isPowered('lissajous')) && accMetrics) {
    lissajousLock = LissajousAnalyzer.analyze(
      accMetrics.accX.map(x => ({ x })),
      correctedRr
    );
  }

  // Feature Extractor (ML)
  const featureExtractor = new FeatureExtractor();
  const mlFeatures = featureExtractor.compute(
    accMetrics ? accMetrics.accZ.slice(-100) : [],
    ecgRaw ? ecgRaw.slice(-200) : []
  );

  // Causality & Correntropy (64 samples so >= 32 guard passes)
  let causality: CausalityMetrics = { transferEntropy: 0, phaseSlopeIndex: 0, direction: 'CALIBRATING' };
  let correntropy = 0;
  if (isPowered('diagnostics')) {
    const rrWindow = resampled4Hz.slice(-64);
    const breathResampled = accMetrics ? accMetrics.getResampledX(rrWindow.length) : [];
    causality = CausalityAnalyzer.analyze(rrWindow, breathResampled);
    correntropy = CorrentropyAnalyzer.compute(rrWindow, breathResampled);
  }

  // Breathing Mechanics
  const recentRr = correctedRr.slice(-20);
  const rsaAmplitude = recentRr.length >= 2 ? Math.max(...recentRr) - Math.min(...recentRr) : 0;
  const recentAccX = accMetrics ? accMetrics.accX.slice(-200) : [];
  const mechAmp = recentAccX.length >= 2 ? Math.max(...recentAccX) - Math.min(...recentAccX) || 0.001 : 1;
  const rsaGain = rsaAmplitude / (mechAmp * 100);
  const breathVelocityRatio = 1.0;

  // Cognitive Reserve
  const advBio = new AdvancedBioMetrics();
  const cognitive = advBio.analyzeCognitive(spectralData.hfPower, accMetrics ? accMetrics.kineticEnergy : 0);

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
  if (correctedRr.length >= 64 && isPowered('readiness')) {
    const artifactPct = (artifacts / correctedRr.length) * 100;
    if (artifactPct > 5) {
      readiness.statusReason = 'NOISE';
      readiness.isReliable = false;
    } else {
      readiness.statusReason = 'ACTIVE';
      readiness.isReliable = true;
    }
    const deviation = Math.abs(alpha1 - 1.0);
    readiness.readinessScore = Math.max(0, Math.min(100, Math.round(100 - deviation * 200)));
    readiness.artifactPercentage = artifactPct;
    if (alpha1 >= 0.85 && alpha1 <= 1.15) {
      readiness.zone = 'FLOW';
      readiness.message = 'Optimal Fractal State';
      readiness.state = 'FLOW';
      readiness.color = '#2dd4bf';
    } else if (alpha1 > 1.15) {
      readiness.zone = 'RIGID';
      readiness.message = 'System Rigid';
      readiness.state = 'RIGID';
      readiness.color = '#fbbf24';
    } else {
      readiness.zone = 'CHAOS';
      readiness.message = 'System Random';
      readiness.state = 'CHAOS';
      readiness.color = '#f472b6';
    }
  }

  const latestAcc = accMetrics?.getLatest() || { x: 0, y: 0, z: 0 };
  const rrRange = correctedRr.length >= 2 ? Math.max(...correctedRr) - Math.min(...correctedRr) : 0;
  const cviProduct = vagal.metrics.sd1 * vagal.metrics.sd2;
  const somaticJitter = accMetrics ? accMetrics.kineticEnergy : 0;
  const somaticScore = Math.max(0, Math.min(100, Math.round(100 - somaticJitter * 400)));
  const somaticState = somaticScore > 80 ? 'TUNED' : somaticScore > 50 ? 'MINOR STATIC' : 'INTERFERENCE';

  const diagnostics: DiagnosticsMetrics = {
    sdnn: safeNum(vagal.metrics.sdnn),
    rmssd: safeNum(vagal.metrics.rmssd),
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
    cvi: cviProduct > 0 ? safeNum(Math.log10(cviProduct)) : 0,
    csi: vagal.metrics.sd1 > 0 ? safeNum(vagal.metrics.sd2 / vagal.metrics.sd1) : 0,
    sampEn: safeNum(sampEn),
    alpha1: safeNum(alpha1),
    alpha2: safeNum(alpha2),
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
    contractility: accMetrics?.kineticEnergy ? safeNum(accMetrics.kineticEnergy * 100) : 0,
    pepLatency: safeNum(accMetrics?.pepLatency || 0),
    mechRespRate: safeNum(accMetrics?.mechRespRate || 0),
    mechRespAmp: safeNum(mechAmp),
    swayFreq: safeNum(accMetrics?.swayFreq || 0),
    swayCoherence: safeNum(lissajousLock),
    swayAmplitude: safeNum(accMetrics?.microTremor || 0),
    microTremor: safeNum(accMetrics?.microTremor || 0),
    postureAngle: safeNum(accMetrics?.postureAngle || 0),
    verticalOscillation: safeNum(accMetrics?.verticalOscillation || 0),
    kineticState: (accMetrics?.kineticEnergy || 0) > 0.05 ? 'MOVING' : 'STILL',
    inspiratoryDutyCycle: safeNum(accMetrics?.inspiratoryDutyCycle || 0.4),
    qtc: 0,
    qrsDuration: 0,
    qtState: 'NORMAL',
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
    pulseTransitTime: safeNum(hemoMetrics?.pttMs || accMetrics?.pepLatency || 0),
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
      symmetryIndex: accMetrics?.symmetryIndex || 100,
      leftImpact: accMetrics?.leftImpact || 0,
      rightImpact: accMetrics?.rightImpact || 0,
      cadence: 0,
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
    voice: voiceMetrics || { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 },
    causality,
    hemo: hemoMetrics,
    hysteresisArea: safeNum(hysteresis.area),
    recoveryElasticity: safeNum(hysteresis.elasticity),
    lissajousLock: safeNum(lissajousLock)
  };

  const chakrasMap = CHAKRA_CONFIG.map(config => {
    if (!isPowered('chakra')) {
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
