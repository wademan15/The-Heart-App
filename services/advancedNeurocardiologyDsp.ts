/**
 * Advanced Neurocardiology & HRV Research DSP Engine (Tracks 1, 2, 4, 5, 6, 7, 9)
 *
 * Pure, dependency-free TypeScript algorithms implementing:
 *  - Track 1: Dong's Intersection of Confidence Intervals (ICI) adaptive lag-window precision TFD
 *             with automatic TFPF pre-filtering at SNR <= 0 dB; History-Dependent Inverse Gaussian
 *             (HDIG) point-process adaptive filtering + BAND sympathetic/vagal decomposition;
 *             short-term PRSA Deceleration/Acceleration Capacity (DC <= 4.5 ms, AC >= -4.5 ms alerts);
 *             step-frequency locomotion artifact detection.
 *  - Track 2: Kamath Type A/B-gated Costa Heart Rate Fragmentation (PIP, IALS, PSS, PAS + HRF/RMSSD
 *             paradox flag); Multiscale Heart Rate Asymmetry (Porta PI%, Guzik GI%, Ehlers EI across
 *             lags 1..4 & coarse scales + pressor/depressor baroreflex hysteresis split).
 *  - Track 4: Yamamoto & Hughson Coarse-Graining Spectral Analysis (CGSA) separating 1/f^beta
 *             fractal floor from true periodic harmonics; Galletly & Larsen n:1 cardioventilatory
 *             locking & Dornhorst 2-3 beat pulmonary vascular capacitance lag; Cysarz vocalization
 *             sync & Pagani speech-confound guard.
 *  - Track 5: Sacha/de Geus HR-corrected HRV (cRMSSD/cSDNN); Porges-Bohrer moving-polynomial RSA;
 *             single-lead QRS slope-range EDR; Mid-Frequency (0.08-0.15 Hz) attentional effort.
 *  - Track 6: Cardiac-phase (ec-Systole vs ec-Diastole) surrogate-heartbeat permutation test.
 *  - Track 7: Pagani end-diastolic foot vs peak-systolic optical PPG trigger comparison; Baselli
 *             4-pole closed-loop taxonomy (dl, ut, us, r) + h_st(1) & h_ss(1) Windkessel lag.
 *  - Track 9: Beat-to-beat QT Variability Index (QTVI); Maestri non-redundant pair (IMAI2 EMD
 *             ratio + Symbolic 1VP), Sample Asymmetry Analysis (SAA), Zipf low-variability tau_max,
 *             and shuffled-surrogate fractal Hurst validation.
 */

import { TASK_FORCE_LF_HF_BOUNDARY_BPM } from './rhythmSmoothness.ts';
import type {
  BaselliClosedLoopMetrics,
  BaselliPole,
  CardioPulmonaryCouplingMetrics,
  CgsaMetrics,
  CostaHrfMetrics,
  HdigPointProcessMetrics,
  HrCorrectedHrvMetrics,
  IciPrecisionMetrics,
  MaestriNonlinearMetrics,
  MultiscaleHraEntry,
  MultiscaleHraMetrics,
  PorgesBohrerRsaMetrics,
  QtviMetrics,
  ShortTermPrsaMetrics,
  StepArtifactMetrics,
  TvArPole
} from '../types';

const clamp = (v: number, lo: number, hi: number) =>
  !Number.isFinite(v) ? lo : v < lo ? lo : v > hi ? hi : v;

function filterFiniteRr(rrMs: ArrayLike<number>, lo = 250, hi = 2400): number[] {
  const out: number[] = [];
  const len = rrMs ? rrMs.length : 0;
  for (let i = 0; i < len; i++) {
    const v = rrMs[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out.push(v < lo ? lo : v > hi ? hi : v);
    }
  }
  return out;
}

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

function fftInPlace(re: Float64Array, im: Float64Array, inverse = false): void {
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

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resampleUniformLocal(rrMs: ArrayLike<number>, fs = 4, maxSec = 180): Float64Array {
  const clean = filterFiniteRr(rrMs, 280, 2200);
  const n = clean.length;
  if (n < 8) return new Float64Array(0);
  const beatT = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += clean[i] / 1000;
    beatT[i] = acc;
  }
  const startSec = Math.max(beatT[0], acc - maxSec);
  const span = Math.max(0, acc - startSec);
  const num = Math.floor(span * fs);
  if (num < 16) return new Float64Array(0);
  const out = new Float64Array(num);
  let idx = 0;
  for (let i = 0; i < num; i++) {
    const t = startSec + i / fs;
    while (idx < n - 2 && beatT[idx + 1] < t) idx++;
    const dt = Math.max(1e-6, beatT[idx + 1] - beatT[idx]);
    const u = clamp((t - beatT[idx]) / dt, 0, 1);
    const y0 = clean[Math.max(0, idx - 1)];
    const y1 = clean[idx];
    const y2 = clean[idx + 1];
    const y3 = clean[Math.min(n - 1, idx + 2)];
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
  return out;
}

function detrendLinear(x: ArrayLike<number>): Float64Array {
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
  for (let i = 0; i < n; i++) out[i] = (Number.isFinite(x[i]) ? x[i] : 0) - (icpt + slope * i);
  return out;
}

function applyTfpfDenoiser(x: Float64Array, winLen = 5): Float64Array {
  const n = x.length;
  if (n < winLen * 2) return x;
  let maxAbs = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(x[i]);
    if (a > maxAbs) maxAbs = a;
  }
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
    out[i] = (Math.atan2(imSum, reSum) / (2 * Math.PI) - 0.25) / mu;
  }
  return out;
}

function estimateSnrDbLocal(x: Float64Array, fs: number): number {
  const n = x.length;
  const nfft = nextPow2(n);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < n; i++) {
    re[i] = x[i] * 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, n - 1)));
  }
  fftInPlace(re, im, false);
  const df = fs / nfft;
  const half = nfft >> 1;
  const psd = new Float64Array(half + 1);
  const floorSamples: number[] = [];
  let sigBandCnt = 0;
  let lfPeakK = -1;
  let lfPeakVal = -1;
  let hfPeakK = -1;
  let hfPeakVal = -1;

  for (let k = 1; k <= half; k++) {
    const f = k * df;
    const p = re[k] * re[k] + im[k] * im[k];
    psd[k] = p;
    if (f >= 0.04 && f <= Math.min(0.5, fs * 0.48)) {
      floorSamples.push(p);
    }
    if (f >= 0.04 && f <= 0.4) {
      sigBandCnt++;
      if (f <= 0.15 && p > lfPeakVal) {
        lfPeakVal = p;
        lfPeakK = k;
      } else if (f > 0.15 && p > hfPeakVal) {
        hfPeakVal = p;
        hfPeakK = k;
      }
    }
  }
  if (sigBandCnt === 0 || floorSamples.length < 4) return 15;
  floorSamples.sort((a, b) => a - b);
  const medP = floorSamples[Math.floor(floorSamples.length * 0.5)];
  // For exponentially distributed white-noise periodogram bins, mean = median / ln(2).
  const noisePerBin = Math.max(1e-12, medP / Math.LN2);

  // Sum coherent oscillatory power in narrow ±2-bin windows around dominant LF & HF peaks.
  const counted = new Uint8Array(half + 1);
  let peakPow = 0;
  let peakCnt = 0;
  for (const center of [lfPeakK, hfPeakK]) {
    if (center <= 0) continue;
    for (let k = Math.max(1, center - 2); k <= Math.min(half, center + 2); k++) {
      if (!counted[k]) {
        counted[k] = 1;
        peakPow += psd[k];
        peakCnt++;
      }
    }
  }

  const sigExcess = Math.max(1e-9, peakPow - noisePerBin * peakCnt);
  const noiseBandPow = Math.max(1e-12, noisePerBin * sigBandCnt);
  return clamp(10 * Math.log10(sigExcess / noiseBandPow), -25, 35);
}

/**
 * TRACK 1A: Offline Precision Mode — Dong's Intersection of Confidence Intervals (ICI)
 * adaptive lag-window rule: D_m(t, h) \cap D_m(t, h-1) != \emptyset.
 * Evaluates nested lag windows h in {16, 24, 36, 48, 64, 96} samples and picks the largest
 * lag window whose confidence interval still intersects all previous windows, achieving
 * minimum bias-variance MSE on LF and HF instantaneous frequencies, with automatic TFPF
 * whenever SNR <= 0 dB.
 */
export function computeIciPrecisionTfd(
  rrOrUniform: ArrayLike<number>,
  options: { isUniform?: boolean; fs?: number; mode?: 'CPL_LIVE' | 'ICI_OFFLINE'; kappa?: number } = {}
): IciPrecisionMetrics {
  const fs = options.fs ?? 2;
  const mode = options.mode ?? 'ICI_OFFLINE';
  const kappa = options.kappa ?? 2.2; // Katkovnik / Dong ICI confidence width multiplier

  const empty: IciPrecisionMetrics = {
    ready: false,
    mode,
    adaptiveLagWindow: 0,
    snrDb: 0,
    tfpfApplied: false,
    lfFreqHz: 0,
    hfFreqHz: 0,
    lfPowerMs2: 0,
    hfPowerMs2: 0,
    estimatedMseLf: 0,
    estimatedMseHf: 0,
    confidenceIntersectionPct: 0
  };

  const sig = options.isUniform
    ? Float64Array.from(rrOrUniform as ArrayLike<number>)
    : resampleUniformLocal(rrOrUniform, fs, 180);
  const N = sig.length;
  if (N < 48) return empty;

  const det = detrendLinear(sig);
  const snrDb = estimateSnrDbLocal(det, fs);
  const tfpfApplied = snrDb <= 0;
  const x = tfpfApplied ? applyTfpfDenoiser(det, 5) : det;

  const candidateH = [16, 24, 36, 48, 64, 96].filter(h => h <= N);
  if (candidateH.length === 0) return empty;

  const nfft = 512;
  const df = fs / nfft;
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);

  // Measure noise std in >0.45 Hz band to size ICI confidence intervals
  const fullRe = new Float64Array(nextPow2(N));
  const fullIm = new Float64Array(fullRe.length);
  for (let i = 0; i < N; i++) fullRe[i] = x[i];
  fftInPlace(fullRe, fullIm, false);
  let hiNoise = 0;
  let hiCnt = 0;
  for (let k = 1; k < fullRe.length / 2; k++) {
    const f = (k * fs) / fullRe.length;
    if (f > 0.45) {
      hiNoise += (fullRe[k] * fullRe[k] + fullIm[k] * fullIm[k]) / Math.max(1, N);
      hiCnt++;
    }
  }
  const sigmaNoise = Math.sqrt(Math.max(1e-6, hiCnt > 0 ? hiNoise / hiCnt : 1));

  const evalBandPeak = (winLen: number, fLo: number, fHi: number) => {
    // Evaluate the live trailing window ending at NOW rather than a ~90 s stale centered slice
    const start = Math.max(0, N - winLen);
    re.fill(0);
    im.fill(0);
    let winPow = 0;
    for (let i = 0; i < winLen; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, winLen - 1)));
      re[i] = x[start + i] * w;
      winPow += w * w;
    }
    fftInPlace(re, im, false);
    const kLo = Math.max(1, Math.ceil(fLo / df));
    const kHi = Math.min((nfft >> 1) - 1, Math.floor(fHi / df));
    let bestK = kLo;
    let bestP = -1;
    let bandPower = 0;
    for (let k = kLo; k <= kHi; k++) {
      const p = (2 * (re[k] * re[k] + im[k] * im[k])) / Math.max(1e-9, fs * winPow);
      bandPower += p * df;
      if (p > bestP) {
        bestP = p;
        bestK = k;
      }
    }
    // Parabolic interpolation for sub-bin frequency precision
    let peakFreq = bestK * df;
    if (bestK > kLo && bestK < kHi) {
      const pL = re[bestK - 1] * re[bestK - 1] + im[bestK - 1] * im[bestK - 1];
      const pC = re[bestK] * re[bestK] + im[bestK] * im[bestK];
      const pR = re[bestK + 1] * re[bestK + 1] + im[bestK + 1] * im[bestK + 1];
      const denom = pL - 2 * pC + pR;
      if (denom < -1e-12) {
        peakFreq = (bestK + clamp((0.5 * (pL - pR)) / denom, -0.5, 0.5)) * df;
      }
    }
    peakFreq = clamp(peakFreq, fLo, fHi);
    // Standard deviation of IF estimate (Hz) scales as h^(-3/2) using estimated sinusoidal amplitude (ms)
    const aEst = Math.sqrt(Math.max(1e-6, (bestP * 3 * fs) / Math.max(1, winLen)));
    const sigmaF = clamp((sigmaNoise * fs) / (Math.pow(winLen, 1.5) * Math.max(0.5, aEst)), 0.002, 0.08);
    return { peakFreq, bandPower, sigmaF };
  };

  const runIciForBand = (fLo: number, fHi: number) => {
    let lowerBound = -Infinity;
    let upperBound = Infinity;
    let bestH = candidateH[0];
    let bestRes = evalBandPeak(bestH, fLo, fHi);
    let intersections = 1;

    for (let idx = 0; idx < candidateH.length; idx++) {
      const h = candidateH[idx];
      const res = evalBandPeak(h, fLo, fHi);
      const lo = res.peakFreq - kappa * res.sigmaF;
      const hi = res.peakFreq + kappa * res.sigmaF;
      const nextLo = Math.max(lowerBound, lo);
      const nextHi = Math.min(upperBound, hi);
      if (idx === 0 || nextLo <= nextHi) {
        lowerBound = nextLo;
        upperBound = nextHi;
        bestH = h;
        bestRes = res;
        if (idx > 0) intersections++;
      } else {
        // First non-intersecting window stops expansion (ICI rule)
        break;
      }
    }
    return {
      hOpt: bestH,
      freqHz: bestRes.peakFreq,
      powerMs2: bestRes.bandPower,
      mse: bestRes.sigmaF * bestRes.sigmaF,
      intersectionPct: (intersections / candidateH.length) * 100
    };
  };

  const lfIci = runIciForBand(0.04, 0.15);
  const hfIci = runIciForBand(0.15, 0.4);

  return {
    ready: true,
    mode,
    adaptiveLagWindow: Math.round((lfIci.hOpt + hfIci.hOpt) / 2),
    snrDb,
    tfpfApplied,
    lfFreqHz: lfIci.freqHz,
    hfFreqHz: hfIci.freqHz,
    lfPowerMs2: lfIci.powerMs2,
    hfPowerMs2: hfIci.powerMs2,
    estimatedMseLf: lfIci.mse,
    estimatedMseHf: hfIci.mse,
    confidenceIntersectionPct: (lfIci.intersectionPct + hfIci.intersectionPct) / 2
  };
}

/**
 * TRACK 1B: Point-Process Adaptive Filtering (HDIG — History-Dependent Inverse Gaussian)
 * + Biphasic Autonomic Non-Stationary Decomposition (BAND).
 * Zero-interpolation beat-to-beat recursive AR likelihood update yielding continuous-time
 * instantaneous mean RR, variance, LF/HF spectral power, and orthogonal sympathetic/vagal BAND trajectories.
 */
function erfcxPos(x: number): number {
  const t = 1 / (1 + 0.3275911 * x);
  return (
    t *
    (0.254829592 +
      t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
  );
}

function normalCdf(z: number): number {
  const ax = Math.abs(z) / Math.SQRT2;
  const tail = 0.5 * Math.exp(-ax * ax) * erfcxPos(ax);
  return z >= 0 ? 1 - tail : tail;
}

/** Overflow-proof Inverse Gaussian CDF F_IG(tau; mu, lambda) -> rescaled uniform u_k = 1 - exp(-Lambda_k). */
function inverseGaussianCdf(tau: number, mu: number, lambda: number): number {
  const tSafe = Math.max(50, tau);
  const mSafe = Math.max(50, mu);
  const lSafe = Math.max(1, lambda);
  const root = Math.sqrt(lSafe / tSafe);
  const z1 = root * (tSafe / mSafe - 1);
  const z2 = root * (tSafe / mSafe + 1);
  const term1 = normalCdf(z1);
  const quadExp = (-lSafe * (tSafe - mSafe) * (tSafe - mSafe)) / (2 * mSafe * mSafe * tSafe);
  const term2 = 0.5 * Math.exp(Math.max(-60, quadExp)) * erfcxPos(z2 / Math.SQRT2);
  return clamp(term1 + term2, 1e-6, 1 - 1e-6);
}

export function computeHdigPointProcess(
  rrMs: ArrayLike<number>,
  order = 6,
  options: { rsaInLfContaminated?: boolean; respRateBpm?: number } = {}
): HdigPointProcessMetrics {
  const clean = filterFiniteRr(rrMs, 250, 2200);
  const n = clean.length;
  if (n < 24) {
    return {
      ready: false,
      instMeanRrMs: 0,
      instVarianceMs2: 0,
      instLfPower: 0,
      instHfPower: 0,
      bandSympathetic: 0,
      bandVagal: 0,
      ksGoodnessFit: 0,
      sympatheticGatedSlowBreath: false,
      history: []
    };
  }

  const slowBreathGated =
    Boolean(options.rsaInLfContaminated) ||
    (options.respRateBpm !== undefined && options.respRateBpm > 2 && options.respRateBpm < TASK_FORCE_LF_HF_BOUNDARY_BPM);

  const len = Math.min(n, 160);
  const rr = new Float64Array(len);
  let globalMean = 0;
  for (let i = 0; i < len; i++) {
    rr[i] = clean[n - len + i];
    globalMean += rr[i];
  }
  globalMean /= len;

  const p = Math.min(order, 8);
  const theta = new Float64Array(p);
  let mu0 = globalMean;
  let sigma2 = 600;
  const forget = 0.96;
  const lr = 0.04;

  const rescaledTaus: number[] = [];
  const history: { tSec: number; meanRrMs: number; bandSymp: number; bandVagal: number }[] = [];
  let tSec = 0;

  let lastLf = 0;
  let lastHf = 0;
  let lastSymp = 50;
  let lastVagal = 50;

  for (let k = p; k < len; k++) {
    tSec += rr[k] / 1000;
    let muK = mu0;
    for (let j = 0; j < p; j++) {
      muK += theta[j] * (rr[k - 1 - j] - globalMean);
    }
    muK = clamp(muK, 260, 2150);

    // Inverse-Gaussian innovation & adaptive update
    const err = rr[k] - muK;
    sigma2 = forget * sigma2 + (1 - forget) * err * err;

    // Gradient step on theta (normalized LMS for guaranteed bounded stability)
    let xNorm2 = 100;
    for (let j = 0; j < p; j++) {
      const dj = rr[k - 1 - j] - globalMean;
      xNorm2 += dj * dj;
    }
    mu0 += 0.05 * err;
    for (let j = 0; j < p; j++) {
      const dj = rr[k - 1 - j] - globalMean;
      theta[j] = clamp(theta[j] + (lr * err * dj) / xNorm2, -1.2, 1.2);
    }

    // Exact Barbieri (2005) Time-Rescaling Theorem integral: Lambda_k = -ln(1 - F_IG(rr_k; mu_k, lambda_k))
    const shapeLambda = (muK * muK * muK) / Math.max(25, sigma2);
    const cdfU = inverseGaussianCdf(rr[k], muK, shapeLambda);
    const lambdaIntegral = -Math.log(Math.max(1e-9, 1 - cdfU));
    rescaledTaus.push(1 - Math.exp(-lambdaIntegral));

    // Evaluate instantaneous AR(p) PSD at LF (0.04-0.15 Hz) and HF (0.15-0.40 Hz)
    const fsBeat = 1000 / Math.max(260, muK);
    if (k === len - 1 || k % 3 === 0) {
      let lfP = 0;
      let hfP = 0;
      const df = 0.01;
      for (let f = 0.04; f <= 0.4; f += df) {
        let re = 1;
        let im = 0;
        for (let j = 0; j < p; j++) {
          const ang = (-2 * Math.PI * f * (j + 1)) / fsBeat;
          re -= theta[j] * Math.cos(ang);
          im -= theta[j] * Math.sin(ang);
        }
        const psd = (2 * sigma2) / Math.max(0.04, (re * re + im * im) * fsBeat);
        if (f < 0.15) lfP += psd * df;
        else hfP += psd * df;
      }
      lastLf = lfP;
      lastHf = hfP;
      // BAND: Instantaneous biphasic autonomic drive decomposition
      const hrBpm = 60000 / Math.max(260, muK);
      if (slowBreathGated) {
        // Slow breathing (< 9 bpm) moves vagal RSA directly into 0.04-0.15 Hz LF:
        // attribute respiratory-entrained total power to BAND Vagal and gate Sympathetic out of LF ratio.
        lastVagal = clamp((Math.log(Math.max(1, lfP + hfP)) / 8.5) * 100, 0, 100);
        lastSymp = clamp((hrBpm - 55) * 0.7, 5, 35);
      } else {
        const lfRatio = lfP / Math.max(1, lfP + hfP);
        lastVagal = clamp((Math.log(Math.max(1, hfP)) / 8.5) * 100, 0, 100);
        lastSymp = clamp(lfRatio * 65 + clamp((hrBpm - 55) * 0.7, 0, 35), 0, 100);
      }
      history.push({
        tSec: Number(tSec.toFixed(1)),
        meanRrMs: muK,
        bandSymp: lastSymp,
        bandVagal: lastVagal
      });
    }
  }

  // 1 - KS distance against Uniform(0,1)
  rescaledTaus.sort((a, b) => a - b);
  let maxKs = 0;
  for (let i = 0; i < rescaledTaus.length; i++) {
    const emp = (i + 0.5) / rescaledTaus.length;
    const d = Math.abs(emp - rescaledTaus[i]);
    if (d > maxKs) maxKs = d;
  }

  return {
    ready: true,
    instMeanRrMs: mu0,
    instVarianceMs2: sigma2,
    instLfPower: lastLf,
    instHfPower: lastHf,
    bandSympathetic: lastSymp,
    bandVagal: lastVagal,
    ksGoodnessFit: clamp(1 - maxKs, 0, 1),
    sympatheticGatedSlowBreath: slowBreathGated,
    history: history.slice(-40)
  };
}

const PRSA_LOW_CAPACITY_MS = 4.5;
const PRSA_ALERT_MIN_BEATS = 120;

/**
 * TRACK 1C: Short-Term PRSA (Deceleration & Acceleration Capacity) for 2-5 min resting segments.
 * Low deceleration capacity is DC <= 4.5 ms (Bauer et al. 2006), read from at least 120 beats.
 */
export function computeShortTermPrsa(rrMs: ArrayLike<number>, halfWin = 12): ShortTermPrsaMetrics {
  const n = rrMs.length;
  if (n < 30) {
    return {
      ready: false,
      dcMs: 0,
      acMs: 0,
      dcClinicalAlert: false,
      acClinicalAlert: false,
      anchorCount: 0,
      windowBeats: n,
      prsaCurve: []
    };
  }

  const decAnchors: number[] = [];
  const accAnchors: number[] = [];
  const start = Math.max(2, halfWin);
  const end = Math.min(n - 2, n - halfWin);

  // 1.05 ms Polar H10 (1/1024 s = 0.977 ms) quantization deadband + full 4-transition kernel check
  for (let i = start; i < end; i++) {
    const prev = rrMs[i - 1];
    const curr = rrMs[i];
    if (prev <= 0 || curr <= 0) continue;
    let cleanKernel = true;
    for (let j = i - 1; j <= i + 1; j++) {
      const a = rrMs[j - 1];
      const b = rrMs[j];
      if (a <= 0 || b <= 0 || Math.abs(b - a) / a > 0.2) {
        cleanKernel = false;
        break;
      }
    }
    if (!cleanKernel) continue;
    const d = curr - prev;
    if (d > 1.05) decAnchors.push(i);
    else if (d < -1.05) accAnchors.push(i);
  }

  const computeCap = (anchors: number[]) => {
    if (anchors.length < 4) return { cap: 0, curve: new Array<number>(2 * halfWin + 1).fill(0) };
    const curve = new Array<number>(2 * halfWin + 1).fill(0);
    for (const a of anchors) {
      for (let k = -halfWin; k <= halfWin; k++) {
        curve[k + halfWin] += rrMs[a + k];
      }
    }
    let curveMean = 0;
    for (let j = 0; j < curve.length; j++) {
      curve[j] /= anchors.length;
      curveMean += curve[j];
    }
    curveMean /= curve.length;
    // Bauer formula: [X(0) + X(1) - X(-1) - X(-2)] / 4
    const c0 = curve[halfWin];
    const c1 = curve[halfWin + 1];
    const cm1 = curve[halfWin - 1];
    const cm2 = curve[halfWin - 2];
    const cap = (c0 + c1 - cm1 - cm2) / 4;
    const centeredCurve = curve.map(v => v - curveMean);
    return { cap, curve: centeredCurve };
  };

  const dec = computeCap(decAnchors);
  const acc = computeCap(accAnchors);
  const ready = decAnchors.length >= 6 && accAnchors.length >= 6;

  return {
    ready,
    dcMs: dec.cap,
    acMs: acc.cap,
    dcClinicalAlert: ready && n >= PRSA_ALERT_MIN_BEATS && dec.cap <= PRSA_LOW_CAPACITY_MS,
    acClinicalAlert: ready && n >= PRSA_ALERT_MIN_BEATS && acc.cap >= -PRSA_LOW_CAPACITY_MS,
    anchorCount: decAnchors.length + accAnchors.length,
    windowBeats: n,
    prsaCurve: dec.curve
  };
}

/**
 * TRACK 1D: Step-Frequency Mechanical Artifact Detection (>0.45 Hz) + 24-48h Post-Exercise Lag Check.
 */
export function detectStepFrequencyArtifact(
  rrMs: ArrayLike<number>,
  accCadenceSpm = 0,
  lastExerciseTimestampMs: number | null = null,
  exerciseLoadLabel = 'None',
  nowMs = Date.now()
): StepArtifactMetrics {
  const hoursSinceExercise =
    lastExerciseTimestampMs !== null
      ? Math.max(0, (nowMs - lastExerciseTimestampMs) / 3600000)
      : null;
  const postExerciseLagActive = hoursSinceExercise !== null && hoursSinceExercise <= 48;

  const sig = resampleUniformLocal(rrMs, 4, 60);
  let stepFreqHz = accCadenceSpm > 0 ? accCadenceSpm / 60 : 0;
  let filteredPowerPct = 0;
  let detected = accCadenceSpm >= 70;

  if (sig.length >= 64) {
    const det = detrendLinear(sig);
    const nfft = nextPow2(det.length);
    const re = new Float64Array(nfft);
    const im = new Float64Array(nfft);
    for (let i = 0; i < det.length; i++) {
      re[i] = det[i] * 0.5 * (1 - Math.cos((2 * Math.PI * i) / (det.length - 1)));
    }
    fftInPlace(re, im, false);
    const df = 4 / nfft;
    let totalP = 0;
    let stepBandP = 0;
    let peakStepP = 0;
    let peakStepF = 0;
    for (let k = 1; k < nfft / 2; k++) {
      const f = k * df;
      const p = re[k] * re[k] + im[k] * im[k];
      if (f >= 0.04 && f <= 1.8) totalP += p;
      if (f >= 0.6 && f <= 1.8) {
        stepBandP += p;
        if (p > peakStepP) {
          peakStepP = p;
          peakStepF = f;
        }
      }
    }
    filteredPowerPct = totalP > 0 ? clamp((stepBandP / totalP) * 100, 0, 100) : 0;
    if (filteredPowerPct > 18 && peakStepF >= 0.6) {
      detected = true;
      if (stepFreqHz === 0) stepFreqHz = peakStepF;
    }
  }

  return {
    detected,
    stepFreqHz,
    cadenceSpm: Math.round(stepFreqHz * 60),
    filteredPowerPct,
    postExerciseLagActive,
    hoursSinceExercise,
    exerciseLoadLabel
  };
}

/**
 * TRACK 2A: Kamath Type A/B-Gated Costa Heart Rate Fragmentation (HRF) + HRF-vs-RMSSD Paradox Flag.
 * Expects Kamath-reconstructed NN intervals and sanitizer counts so ectopics never inflate PIP/PAS.
 */
export function computeKamathGatedHrf(
  cleanNnMs: ArrayLike<number>,
  rmssdMs: number,
  hfPowerMs2: number,
  sanitizerCounts: {
    typeACount?: number;
    typeBCount?: number;
    validEpochPct?: number;
    turnsAreBreaths?: boolean;
  } = {}
): CostaHrfMetrics {
  const n = cleanNnMs.length;
  if (n < 40) {
    return {
      ready: false,
      pip: 0,
      ials: 0,
      pss: 0,
      pas: 0,
      paradoxFlag: false,
      paradoxReason: 'Acquiring >= 40 sanitized NN intervals',
      kamathTypeARepaired: sanitizerCounts.typeACount ?? 0,
      kamathTypeBRepaired: sanitizerCounts.typeBCount ?? 0,
      validNnPct: sanitizerCounts.validEpochPct ?? 100
    };
  }

  // Costa et al. (2017) with Polar H10 1.05 ms (1/1024 s = 0.977 ms) quantization deadband.
  // Keep 0-tie plateaus inline so staircase plateaus do not collapse into false PAS alternations.
  const DEADBAND_MS = 1.05;
  const signs = new Int8Array(n - 1);
  let nonZeroCount = 0;
  for (let i = 1; i < n; i++) {
    const d = cleanNnMs[i] - cleanNnMs[i - 1];
    if (d > DEADBAND_MS) {
      signs[i - 1] = 1;
      nonZeroCount++;
    } else if (d < -DEADBAND_MS) {
      signs[i - 1] = -1;
      nonZeroCount++;
    } else {
      signs[i - 1] = 0;
    }
  }
  const totalSteps = signs.length;
  if (nonZeroCount < 8) {
    return {
      ready: false,
      pip: 0,
      ials: 0,
      pss: 0,
      pas: 0,
      paradoxFlag: false,
      paradoxReason: 'Insufficient non-zero beat transitions for HRF',
      kamathTypeARepaired: sanitizerCounts.typeACount ?? 0,
      kamathTypeBRepaired: sanitizerCounts.typeBCount ?? 0,
      validNnPct: sanitizerCounts.validEpochPct ?? 100
    };
  }

  let inflections = 0;
  let lastNonZero = 0;
  for (let i = 0; i < totalSteps; i++) {
    const s = signs[i];
    if (s === 0) continue;
    if (lastNonZero !== 0 && s * lastNonZero < 0) inflections++;
    lastNonZero = s;
  }
  const pip = (inflections / Math.max(1, totalSteps - 1)) * 100;

  // Directional runs for IALS & PSS: merge quantization deadband (0) steps inside a same-sign ramp
  // so healthy slow-slope respiratory ramps are not shattered into length-1 fragments.
  const dirRunNonZeroLens: number[] = [];
  let curDirSign = 0;
  let curDirNz = 0;
  for (let i = 0; i < totalSteps; i++) {
    const s = signs[i];
    if (s === 0) continue;
    if (curDirSign === 0 || s === curDirSign) {
      curDirSign = s;
      curDirNz++;
    } else {
      dirRunNonZeroLens.push(curDirNz);
      curDirSign = s;
      curDirNz = 1;
    }
  }
  if (curDirNz > 0) dirRunNonZeroLens.push(curDirNz);

  let shortIntervals = 0;
  for (let r = 0; r < dirRunNonZeroLens.length; r++) {
    if (dirRunNonZeroLens[r] < 3) shortIntervals += dirRunNonZeroLens[r];
  }
  const ials = dirRunNonZeroLens.length / Math.max(1, totalSteps);
  const pss = (shortIntervals / Math.max(1, totalSteps)) * 100;

  // Strict unmerged runs (keeping 0-ties as breaks) for PAS alternating length-1 segments
  const runLens: number[] = [];
  const runSigns: number[] = [];
  for (let i = 0; i < totalSteps; ) {
    const s = signs[i];
    let j = i + 1;
    while (j < totalSteps && signs[j] === s) j++;
    if (s !== 0) {
      runLens.push(j - i);
      runSigns.push(s);
    } else {
      runLens.push(0); // sentinel tie break
      runSigns.push(0);
    }
    i = j;
  }

  let altCount = 0;
  let rIdx = 0;
  while (rIdx < runLens.length) {
    if (runSigns[rIdx] === 0 || runLens[rIdx] !== 1) {
      rIdx++;
      continue;
    }
    let rEnd = rIdx;
    while (
      rEnd + 1 < runLens.length &&
      runSigns[rEnd + 1] !== 0 &&
      runLens[rEnd + 1] === 1 &&
      runSigns[rEnd + 1] === -runSigns[rEnd]
    ) {
      rEnd++;
    }
    const stretchLen = rEnd - rIdx + 1;
    if (stretchLen >= 4) altCount += stretchLen;
    rIdx = rEnd + 1;
  }
  const pas = clamp((altCount / totalSteps) * 100, 0, 100);

  // HRF vs RMSSD paradox: seemingly strong vagal amplitude paired with fragmented length-1 sinus alternation.
  // Note: At normal 50-65 BPM & 13-16 breaths/min (~4 beats/breath = length-2 inspiration & expiration runs),
  // physiological PSS (< 3 beats) naturally spans 55-82% while PIP stays ~45-55% and PAS stays <12%.
  const highVagalAppearance = rmssdMs >= 42 || hfPowerMs2 >= 400;
  // Few beats per breath makes PIP and PSS high by itself, so then only alternation (PAS) counts.
  const highFragmentation =
    pas >= 24 || (!sanitizerCounts.turnsAreBreaths && (pip >= 60 || (pss >= 78 && pip >= 58)));
  const paradoxFlag = highVagalAppearance && highFragmentation;
  const paradoxReason = paradoxFlag
    ? `HRF Paradox: RMSSD ${rmssdMs.toFixed(0)} ms appears elevated while PIP (${pip.toFixed(1)}%) / PAS (${pas.toFixed(1)}%) indicates erratic sinoatrial fragmentation rather than smooth respiratory vagal modulation.`
    : pip < 45
      ? 'Smooth respiratory-driven sinus rhythm (low fragmentation).'
      : 'Moderate sinus inflection density within physiological bounds.';

  return {
    ready: true,
    pip,
    ials,
    pss,
    pas,
    paradoxFlag,
    paradoxReason,
    kamathTypeARepaired: sanitizerCounts.typeACount ?? 0,
    kamathTypeBRepaired: sanitizerCounts.typeBCount ?? 0,
    validNnPct: sanitizerCounts.validEpochPct ?? 100
  };
}

/**
 * TRACK 2B: Multiscale Heart Rate Asymmetry (Porta PI%, Guzik GI%, Ehlers EI)
 * across lags m = 1..4 and coarse-grained scales tau = 1..4, plus pressor/depressor
 * baroreflex hysteresis asymmetry.
 */
function computeHraSingle(series: ArrayLike<number>, lag = 1): MultiscaleHraEntry {
  const n = series.length;
  let decCount = 0;
  let accCount = 0;
  let decDist2 = 0;
  let totDist2 = 0;
  const deltas: number[] = [];

  for (let i = 0; i < n - lag; i++) {
    const d = series[i + lag] - series[i];
    if (Math.abs(d) < 1e-9) continue;
    deltas.push(d);
    const d2 = 0.5 * d * d;
    totDist2 += d2;
    if (d > 0) {
      decCount++;
      decDist2 += d2;
    } else {
      accCount++;
    }
  }
  const totalNonZero = decCount + accCount;
  const portaPi = totalNonZero > 0 ? (accCount / totalNonZero) * 100 : 50;
  const guzikGi = totDist2 > 0 ? (decDist2 / totDist2) * 100 : 50;

  // Ehlers' Index (EI): normalized third moment (skewness) of delta-RR
  let ehlersEi = 0;
  if (deltas.length >= 4) {
    const mean = deltas.reduce((s, v) => s + v, 0) / deltas.length;
    let m2 = 0;
    let m3 = 0;
    for (const v of deltas) {
      const dv = v - mean;
      m2 += dv * dv;
      m3 += dv * dv * dv;
    }
    const std = Math.sqrt(m2 / deltas.length);
    ehlersEi = std > 1e-6 ? (m3 / deltas.length) / (std * std * std) : 0;
  }

  return { lagOrScale: lag, portaPi, guzikGi, ehlersEi };
}

export function computeMultiscaleHra(rrMs: ArrayLike<number>): MultiscaleHraMetrics {
  const n = rrMs.length;
  if (n < 24) {
    return {
      ready: false,
      byLag: [],
      byScale: [],
      pressorGainSlope: 0,
      depressorGainSlope: 0,
      baroreflexHysteresisRatio: 1
    };
  }

  const byLag: MultiscaleHraEntry[] = [];
  for (let m = 1; m <= 4; m++) {
    byLag.push(computeHraSingle(rrMs, m));
  }

  const byScale: MultiscaleHraEntry[] = [];
  for (let tau = 1; tau <= 4; tau++) {
    const coarseLen = Math.floor(n / tau);
    if (coarseLen < 16) break;
    const coarse = new Float64Array(coarseLen);
    for (let i = 0; i < coarseLen; i++) {
      let s = 0;
      for (let j = 0; j < tau; j++) s += rrMs[i * tau + j];
      coarse[i] = s / tau;
    }
    const entry = computeHraSingle(coarse, 1);
    byScale.push({ ...entry, lagOrScale: tau });
  }

  // Pressor (RR lengthening / vagal braking) vs Depressor (RR shortening / withdrawal) slope asymmetry
  let pressorSum = 0;
  let pressorCnt = 0;
  let depressorSum = 0;
  let depressorCnt = 0;
  for (let i = 2; i < n; i++) {
    const d1 = rrMs[i - 1] - rrMs[i - 2];
    const d2 = rrMs[i] - rrMs[i - 1];
    if (d1 > 2 && d2 > 2) {
      pressorSum += (d1 + d2) / 2;
      pressorCnt++;
    } else if (d1 < -2 && d2 < -2) {
      depressorSum += Math.abs((d1 + d2) / 2);
      depressorCnt++;
    }
  }
  const pressorGainSlope = pressorCnt > 0 ? pressorSum / pressorCnt : 0;
  const depressorGainSlope = depressorCnt > 0 ? depressorSum / depressorCnt : 0;
  const baroreflexHysteresisRatio =
    depressorGainSlope > 0.1 ? pressorGainSlope / depressorGainSlope : 1;

  return {
    ready: true,
    byLag,
    byScale,
    pressorGainSlope,
    depressorGainSlope,
    baroreflexHysteresisRatio
  };
}

/**
 * TRACK 4A: Yamamoto & Hughson Coarse-Graining Spectral Analysis (CGSA).
 * Rescales signal by factors h=2 and h=1/2; self-affine 1/f^beta fractal power survives
 * cross-spectral coarse-graining while periodic harmonic oscillations cancel out,
 * cleanly splitting S_total(f) = S_fractal(f) + S_harmonic(f).
 */
export function computeCgsa(rrMs: ArrayLike<number>, fs = 4): CgsaMetrics {
  const empty: CgsaMetrics = {
    ready: false,
    freqsHz: [],
    totalPsd: [],
    fractalPsd: [],
    harmonicPsd: [],
    fractalPowerPct: 0,
    harmonicPowerPct: 0,
    spectralBeta: 0,
    harmonicPeakHz: 0,
    stateNote: 'Acquiring >= 60 s for multi-segment CGSA separation'
  };

  const u = resampleUniformLocal(rrMs, fs, 320);
  if (u.length < 240) return empty; // Require >= 60 s at 4 Hz for multi-segment CGSA
  const x = detrendLinear(u);
  const N = x.length;

  // Multi-segment Yamamoto & Hughson CGSA: accumulate per-segment cross-spectral modulus
  // across 8-12 shifted segments with 3-bin Daniell smoothing & ZOH sinc compensation.
  const segLen = clamp(Math.floor(N * 0.25), 80, 160);
  const maxStart = N - 2 * segLen;
  if (maxStart < 12) return empty;
  const targetSegs = N >= 480 ? 12 : 8;
  const step = Math.max(4, Math.floor(maxStart / Math.max(1, targetSegs - 1)));
  const nfft = nextPow2(Math.max(256, segLen));
  const half = nfft >> 1;

  const hann = new Float64Array(segLen);
  let wPow = 0;
  for (let i = 0; i < segLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (segLen - 1)));
    hann[i] = w;
    wPow += w * w;
  }

  const x1Re = new Float64Array(nfft);
  const x1Im = new Float64Array(nfft);
  const x2Re = new Float64Array(nfft);
  const x2Im = new Float64Array(nfft);
  const xhRe = new Float64Array(nfft);
  const xhIm = new Float64Array(nfft);

  const accS11 = new Float64Array(half);
  const accS22 = new Float64Array(half);
  const accSHH = new Float64Array(half);
  const accMod2 = new Float64Array(half);
  const accModH = new Float64Array(half);
  let segs = 0;

  for (let st = 0; st <= maxStart; st += step) {
    let m1 = 0;
    let m2 = 0;
    let mh = 0;
    for (let i = 0; i < segLen; i++) {
      m1 += x[st + i];
      m2 += x[st + i * 2];
      mh += x[st + Math.floor(i / 2)];
    }
    m1 /= segLen;
    m2 /= segLen;
    mh /= segLen;

    x1Re.fill(0);
    x1Im.fill(0);
    x2Re.fill(0);
    x2Im.fill(0);
    xhRe.fill(0);
    xhIm.fill(0);

    for (let i = 0; i < segLen; i++) {
      const w = hann[i];
      x1Re[i] = (x[st + i] - m1) * w;
      x2Re[i] = (x[st + i * 2] - m2) * w;
      xhRe[i] = (x[st + Math.floor(i / 2)] - mh) * w;
    }

    fftInPlace(x1Re, x1Im, false);
    fftInPlace(x2Re, x2Im, false);
    fftInPlace(xhRe, xhIm, false);

    for (let k = 1; k < half; k++) {
      const r1 = x1Re[k];
      const i1 = x1Im[k];
      const r2 = x2Re[k];
      const i2 = x2Im[k];
      const rh = xhRe[k];
      const ih = xhIm[k];
      const mag1 = Math.hypot(r1, i1);
      accS11[k] += r1 * r1 + i1 * i1;
      accS22[k] += r2 * r2 + i2 * i2;
      accSHH[k] += rh * rh + ih * ih;
      accMod2[k] += mag1 * Math.hypot(r2, i2);
      accModH[k] += mag1 * Math.hypot(rh, ih);
    }
    segs++;
  }

  if (segs < 4) return empty;

  const df = fs / nfft;
  const kMin = Math.max(1, Math.ceil(0.02 / df));
  const kMax = Math.min(half - 1, Math.floor(0.45 / df));

  const freqsHz: number[] = [];
  const totalPsd: number[] = [];
  const fractalPsd: number[] = [];
  const harmonicPsd: number[] = [];

  const rawS11 = new Float64Array(half);
  const rawS22 = new Float64Array(half);
  const rawSHH = new Float64Array(half);
  const rawC2 = new Float64Array(half);
  const rawCH = new Float64Array(half);
  const norm = Math.max(1e-9, segs * fs * wPow);
  // Rayleigh expectation calibration: E[|Z1||Z2|] = (pi/4) * sigma1 * sigma2 for independent Gaussian modes
  const rayleighCalib = 4 / Math.PI;

  for (let k = 1; k < half; k++) {
    rawS11[k] = (2 * accS11[k]) / norm;
    rawS22[k] = (2 * accS22[k]) / norm;
    rawSHH[k] = (2 * accSHH[k]) / norm;
    rawC2[k] = (2 * accMod2[k]) / norm;
    rawCH[k] = (2 * accModH[k]) / norm;
  }

  // 3-bin Hanning spectral smoother [0.25, 0.50, 0.25] suppresses single-bin Jensen clipping bias
  const s11 = new Float64Array(half);
  const s22 = new Float64Array(half);
  const sHH = new Float64Array(half);
  const cross2 = new Float64Array(half);
  const crossH = new Float64Array(half);
  for (let k = 1; k < half; k++) {
    const kl = Math.max(1, k - 1);
    const kr = Math.min(half - 1, k + 1);
    s11[k] = 0.25 * rawS11[kl] + 0.5 * rawS11[k] + 0.25 * rawS11[kr];
    s22[k] = 0.25 * rawS22[kl] + 0.5 * rawS22[k] + 0.25 * rawS22[kr];
    sHH[k] = 0.25 * rawSHH[kl] + 0.5 * rawSHH[k] + 0.25 * rawSHH[kr];
    cross2[k] = 0.25 * rawC2[kl] + 0.5 * rawC2[k] + 0.25 * rawC2[kr];
    crossH[k] = 0.25 * rawCH[kl] + 0.5 * rawCH[k] + 0.25 * rawCH[kr];
  }

  let totInt = 0;
  let fracInt = 0;
  let harmInt = 0;
  let bestHarmP = -1;
  let harmonicPeakHz = 0;

  // For 1/f^beta slope estimation on fractal component
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let scnt = 0;

  for (let k = kMin; k <= kMax; k++) {
    const f = k * df;
    const pTot = s11[k];
    // Compensate zero-order-hold x[floor(i/2)] cos(pi*f/fs) rolloff + Rayleigh expectation factor
    // and bound by scale-shifted auto-spectral geometric mean sqrt(S22 * SHH) so narrowband
    // harmonic peaks |X1(f0)| cannot bleed sqrt(P_harm * F) into the fractal component.
    const zohComp = 1 / Math.max(0.5, Math.sqrt(Math.max(0.1, Math.cos((Math.PI * f) / fs))));
    const crossEst = rayleighCalib * zohComp * Math.sqrt(Math.max(0, cross2[k] * crossH[k]));
    const scaleShiftFloor = zohComp * Math.sqrt(Math.max(0, s22[k] * sHH[k]));
    const pFrac = Math.min(pTot, Math.min(crossEst, scaleShiftFloor));
    const pHarm = Math.max(0, pTot - pFrac);

    freqsHz.push(f);
    totalPsd.push(pTot);
    fractalPsd.push(pFrac);
    harmonicPsd.push(pHarm);

    if (f >= 0.04 && f <= 0.4) {
      totInt += pTot * df;
      fracInt += pFrac * df;
      harmInt += pHarm * df;
      if (pHarm > bestHarmP) {
        bestHarmP = pHarm;
        harmonicPeakHz = f;
      }
    }
    if (f >= 0.02 && f <= 0.25 && pFrac > 1e-6) {
      const lx = Math.log10(f);
      const ly = Math.log10(pFrac);
      sx += lx;
      sy += ly;
      sxx += lx * lx;
      sxy += lx * ly;
      scnt++;
    }
  }

  const fractalPowerPct = totInt > 0 ? clamp((fracInt / totInt) * 100, 0, 100) : 0;
  const harmonicPowerPct = clamp(100 - fractalPowerPct, 0, 100);
  const denom = scnt * sxx - sx * sx;
  const slope = scnt >= 4 && Math.abs(denom) > 1e-9 ? (scnt * sxy - sx * sy) / denom : -1.0;
  const spectralBeta = clamp(-slope, 0, 3);

  const stateNote =
    harmonicPowerPct >= 45
      ? `Periodic harmonic dominance (${harmonicPowerPct.toFixed(0)}% coherent oscillation at ${harmonicPeakHz.toFixed(2)} Hz; deep NREM / paced resonance signature).`
      : fractalPowerPct >= 75
        ? `Broadband 1/f^${spectralBeta.toFixed(2)} fractal dominance (${fractalPowerPct.toFixed(0)}% awake background floor).`
        : `Balanced fractal (${fractalPowerPct.toFixed(0)}%) and periodic harmonic (${harmonicPowerPct.toFixed(0)}%) spectrum.`;

  return {
    ready: true,
    freqsHz,
    totalPsd,
    fractalPsd,
    harmonicPsd,
    fractalPowerPct,
    harmonicPowerPct,
    spectralBeta,
    harmonicPeakHz,
    stateNote
  };
}

/**
 * TRACK 4B & 4C: Galletly & Larsen n:1 Cardioventilatory Phase-Locking + Dornhorst
 * Pulmonary Vascular Capacitance Hydraulic Lag + Cysarz Vocalization Sync & Pagani Speech Guard.
 */
export function computeCardioPulmonaryCoupling(
  rrMs: ArrayLike<number>,
  respRateBpm: number,
  options: {
    speechActive?: boolean;
    voiceHnrDb?: number;
    voiceFormantAlignPct?: number;
    hasIndependentResp?: boolean;
  } = {}
): CardioPulmonaryCouplingMetrics {
  const n = rrMs.length;
  const speechConfoundActive = Boolean(options.speechActive);
  if (n < 16 || !Number.isFinite(respRateBpm) || respRateBpm <= 2 || options.hasIndependentResp === false) {
    return {
      ready: false,
      lockingRatioLabel: 'CALIBRATING',
      integerN: 0,
      phaseLockIndex: 0,
      dornhorstLagBeats: 0,
      dornhorstLagSec: 0,
      vocalizationSyncScore: 0,
      speechConfoundActive
    };
  }

  let meanRr = 0;
  for (let i = 0; i < n; i++) meanRr += rrMs[i];
  meanRr /= n;
  let varCheck = 0;
  for (let i = 0; i < n; i++) {
    const dv = rrMs[i] - meanRr;
    varCheck += dv * dv;
  }
  const sdnnCheck = Math.sqrt(varCheck / n);
  if (!Number.isFinite(sdnnCheck) || sdnnCheck < 2.0) {
    return {
      ready: false,
      lockingRatioLabel: 'CALIBRATING',
      integerN: 0,
      phaseLockIndex: 0,
      dornhorstLagBeats: 0,
      dornhorstLagSec: 0,
      vocalizationSyncScore: 0,
      speechConfoundActive
    };
  }
  const hrBpm = 60000 / Math.max(300, meanRr);
  const rawRatio = hrBpm / respRateBpm;
  const integerN = Math.max(2, Math.min(16, Math.round(rawRatio)));
  const ratioProximity = clamp(1 - Math.abs(rawRatio - integerN) / 0.35, 0, 1);

  // Measure phase consistency of R-peaks inside respiratory period T_resp
  const respPeriodSec = 60 / respRateBpm;
  let tSec = 0;
  let cosSum = 0;
  let sinSum = 0;
  for (let i = 0; i < n; i++) {
    tSec += rrMs[i] / 1000;
    const phi = (2 * Math.PI * integerN * (tSec % respPeriodSec)) / respPeriodSec;
    cosSum += Math.cos(phi);
    sinSum += Math.sin(phi);
  }
  const plv = Math.hypot(cosSum, sinSum) / n;
  const phaseLockIndex = clamp(0.6 * plv + 0.4 * ratioProximity, 0, 1);
  const lockingRatioLabel = phaseLockIndex >= 0.48 ? `${integerN}:1` : 'UNLOCKED';

  // Dornhorst pulmonary vascular capacitance lag: first anti-phase (negative autocorrelation)
  // minimum of RR over the physiological respiratory cycle, with parabolic sub-beat refinement
  // and no artificial [2.0, 3.2] beat clamp.
  const dRr = new Float64Array(n);
  let varRr = 0;
  for (let i = 0; i < n; i++) {
    dRr[i] = rrMs[i] - meanRr;
    varRr += dRr[i] * dRr[i];
  }
  let dornhorstLagBeats = 0;
  if (varRr > 1e-6) {
    const maxLag = Math.min(Math.floor(n / 3), Math.max(4, Math.ceil(rawRatio * 0.85)));
    const acf = new Float64Array(maxLag + 1);
    acf[0] = 1;
    let minLag = 1;
    let minCorr = Infinity;
    for (let lag = 1; lag <= maxLag; lag++) {
      let s = 0;
      let denA = 0;
      let denB = 0;
      for (let i = lag; i < n; i++) {
        const a = dRr[i];
        const b = dRr[i - lag];
        s += a * b;
        denA += a * a;
        denB += b * b;
      }
      const r = denA > 1e-9 && denB > 1e-9 ? s / Math.sqrt(denA * denB) : 0;
      acf[lag] = r;
      if (r < minCorr) {
        minCorr = r;
        minLag = lag;
      }
    }
    if (minCorr < -0.05) {
      let refinedLag = minLag;
      if (minLag >= 1 && minLag < maxLag) {
        const y0 = acf[minLag - 1];
        const y1 = acf[minLag];
        const y2 = acf[minLag + 1];
        const curv = y0 - 2 * y1 + y2;
        if (curv > 1e-9) {
          refinedLag = minLag + clamp((0.5 * (y0 - y2)) / curv, -0.5, 0.5);
        }
      }
      dornhorstLagBeats = Math.max(0.5, refinedLag);
    } else {
      // Fallback to physiological half-cycle beat lag when RR modulation is faint
      dornhorstLagBeats = Math.max(1.0, rawRatio * 0.5);
    }
  }
  const dornhorstLagSec = (dornhorstLagBeats * meanRr) / 1000;

  // Cysarz rhythmic vocalization cardiorespiratory synchronization (0..100):
  // strictly gated to 0 when speech / vocalization is NOT active.
  const hnrFactor = clamp(((options.voiceHnrDb ?? 0) - 4) / 18, 0, 1);
  const formantFactor = clamp((options.voiceFormantAlignPct ?? 0) / 100, 0, 1);
  const vocalizationSyncScore = speechConfoundActive
    ? clamp(phaseLockIndex * 60 + hnrFactor * 25 + formantFactor * 15, 0, 100)
    : 0;

  return {
    ready: true,
    lockingRatioLabel,
    integerN,
    phaseLockIndex,
    dornhorstLagBeats,
    dornhorstLagSec,
    vocalizationSyncScore,
    speechConfoundActive
  };
}

/**
 * TRACK 5A: Sacha & de Geus Mathematical HR-Corrected HRV Normalization.
 * Removes nonlinear mathematical dependence of RMSSD/SDNN on baseline mean RR interval.
 */
export function computeHrCorrectedHrv(
  rmssdMs: number,
  sdnnMs: number,
  meanRrMs: number
): HrCorrectedHrvMetrics {
  const ready = meanRrMs >= 300 && (rmssdMs > 0 || sdnnMs > 0);
  if (!ready) {
    return {
      ready: false,
      rawRmssdMs: 0,
      rawSdnnMs: 0,
      correctedRmssd: 0,
      correctedSdnn: 0,
      rmssdPerIbiPct: 0,
      sdnnPerIbiPct: 0,
      meanRrMs: 0
    };
  }
  // Coefficient of variation (Sacha 2013) + Monfredi et al. (2014) exponential pacemaker normalization
  const rmssdPerIbiPct = (100 * rmssdMs) / meanRrMs;
  const sdnnPerIbiPct = (100 * sdnnMs) / meanRrMs;
  const hrBpm = 60000 / meanRrMs;
  const correctedRmssd = rmssdMs * clamp(Math.exp(0.024 * (hrBpm - 60)), 0.45, 3.2);
  const correctedSdnn = sdnnMs * clamp(Math.exp(0.017 * (hrBpm - 60)), 0.5, 2.8);

  return {
    ready: true,
    rawRmssdMs: rmssdMs,
    rawSdnnMs: sdnnMs,
    correctedRmssd,
    correctedSdnn,
    rmssdPerIbiPct,
    sdnnPerIbiPct,
    meanRrMs
  };
}

/**
 * TRACK 5B, 5C & 6A: Porges-Bohrer (PB) Moving-Polynomial RSA Filter, Single-Lead QRS
 * Slope-Range EDR, and Mid-Frequency (0.08-0.15 Hz) Attentional Effort Index.
 */
export function computePorgesBohrerRsa(
  rrMs: ArrayLike<number>,
  rawEcgSamples?: ArrayLike<number>,
  ecgFs = 130,
  respRateBpm?: number
): PorgesBohrerRsaMetrics {
  const empty: PorgesBohrerRsaMetrics = {
    ready: false,
    pbRsaLnMs2: 0,
    p2tRsaMs: 0,
    driftRemovedPct: 0,
    slopeRangeEdrBpm: 0,
    mfAttentionPower: 0,
    mfWorkloadState: 'CALIBRATING',
    rsaInLfBand: false,
    activeRsaBandHz: [0.12, 0.4]
  };

  const fs = 4;
  const cleanRr = filterFiniteRr(rrMs, 280, 2200);
  const u = resampleUniformLocal(cleanRr, fs, 90);
  if (u.length < 48) return empty;
  const N = u.length;

  // Single-Lead QRS Upward/Downward Slope-Range EDR
  let slopeRangeEdrBpm = 0;
  if (rawEcgSamples && rawEcgSamples.length >= ecgFs * 6) {
    slopeRangeEdrBpm = computeSingleLeadSlopeRangeEdr(rawEcgSamples, ecgFs);
  }

  // Unfiltered linear-detrended Hann PSD for both respiratory peak estimation and unbiased MF attentional power
  const uDet = detrendLinear(u);
  const nfft = nextPow2(N);
  const ufRe = new Float64Array(nfft);
  const ufIm = new Float64Array(nfft);
  let wPow = 0;
  for (let i = 0; i < N; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
    ufRe[i] = uDet[i] * w;
    wPow += w * w;
  }
  fftInPlace(ufRe, ufIm, false);
  const df = fs / nfft;

  let mfPow = 0;
  let totUnfiltPow = 0;
  let peakRespHz = 0.2;
  let peakRespPow = -1;
  for (let k = 1; k < nfft / 2; k++) {
    const f = k * df;
    const p = (2 * (ufRe[k] * ufRe[k] + ufIm[k] * ufIm[k])) / Math.max(1e-9, fs * wPow);
    if (f >= 0.04 && f <= 0.4) totUnfiltPow += p * df;
    if (f >= 0.08 && f <= 0.15) mfPow += p * df;
    if (f >= 0.06 && f <= 0.42 && p > peakRespPow) {
      peakRespPow = p;
      peakRespHz = f;
    }
  }

  const resolvedRespBpm =
    respRateBpm && respRateBpm > 3
      ? respRateBpm
      : slopeRangeEdrBpm > 3
        ? slopeRangeEdrBpm
        : peakRespHz * 60;
  const rsaInLfBand = resolvedRespBpm > 3 && resolvedRespBpm < TASK_FORCE_LF_HF_BOUNDARY_BPM;
  const respHz = clamp(resolvedRespBpm / 60, 0.055, 0.42);
  const rsaLoHz = rsaInLfBand ? Math.max(0.055, respHz - 0.04) : 0.12;
  const rsaHiHz = rsaInLfBand ? Math.min(0.45, respHz + 0.1) : 0.4;

  // Exact closed-form Savitzky-Golay cubic polynomial smoothing weights:
  //   c_k = 3 * (3*M^2 + 3*M - 1 - 5*k^2) / ((2*M - 1)*(2*M + 1)*(2*M + 3))
  // Standard M = 10 (21-pt, 5.25 s) for spontaneous breathing >= 9 bpm;
  // Adaptive M = 30 (61-pt, 15.25 s) when slow breathing (< 9 bpm) shifts RSA below 0.12 Hz.
  const half = rsaInLfBand ? Math.min(30, Math.max(10, Math.floor((N - 3) / 2))) : 10;
  const sgDenom = (2 * half - 1) * (2 * half + 1) * (2 * half + 3);
  const sgConst = 3 * half * half + 3 * half - 1;
  const sgWeights = new Float64Array(2 * half + 1);
  for (let k = -half; k <= half; k++) {
    sgWeights[k + half] = (3 * (sgConst - 5 * k * k)) / sgDenom;
  }

  const trend = new Float64Array(N);
  const residual = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let ySum = 0;
    for (let k = -half; k <= half; k++) {
      // Symmetric mirror reflection at boundaries preserves exact sum(c_k) == 1
      let idx = i + k;
      if (idx < 0) idx = -idx;
      if (idx >= N) idx = 2 * (N - 1) - idx;
      idx = clamp(idx, 0, N - 1);
      ySum += u[idx] * sgWeights[k + half];
    }
    trend[i] = ySum;
    residual[i] = u[i] - trend[i];
  }

  let totalVar = 0;
  let residVar = 0;
  let meanU = 0;
  for (let i = 0; i < N; i++) meanU += u[i];
  meanU /= N;
  for (let i = 0; i < N; i++) {
    totalVar += (u[i] - meanU) * (u[i] - meanU);
    residVar += residual[i] * residual[i];
  }
  totalVar /= N;
  residVar /= N;
  const driftRemovedPct = totalVar > 1e-6 ? clamp(((totalVar - residVar) / totalVar) * 100, 0, 99) : 0;

  // Bandpass Savitzky-Golay residual across active respiratory band [rsaLoHz, rsaHiHz]
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < N; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
    re[i] = residual[i] * w;
  }
  fftInPlace(re, im, false);
  let rsaPow = 0;
  for (let k = 1; k < nfft / 2; k++) {
    const f = k * df;
    const p = (2 * (re[k] * re[k] + im[k] * im[k])) / Math.max(1e-9, fs * wPow);
    if (f >= rsaLoHz && f <= rsaHiHz) rsaPow += p * df;
  }
  const pbRsaLnMs2 = Math.log(Math.max(1, rsaPow));

  // Peak-to-trough RSA on cleaned RR in respiratory-adaptive beat epochs
  let p2tSum = 0;
  let p2tCnt = 0;
  const epochBeats = rsaInLfBand ? Math.min(16, Math.max(8, Math.round(60 / Math.max(4, resolvedRespBpm)))) : 6;
  for (let i = 0; i + epochBeats <= cleanRr.length; i += Math.max(2, Math.floor(epochBeats / 2))) {
    let mn = Infinity;
    let mx = -Infinity;
    for (let j = 0; j < epochBeats; j++) {
      const v = cleanRr[i + j];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    p2tSum += mx - mn;
    p2tCnt++;
  }
  const p2tRsaMs = p2tCnt > 0 ? p2tSum / p2tCnt : 0;

  // Mid-Frequency (0.08-0.15 Hz) Attentional Effort evaluated on unfiltered detrended spectrum;
  // never flag HIGH_COGNITIVE_LOAD when vagal respiratory RSA is strong (pbRsaLnMs2 >= 5.2).
  const mfAttentionPower = totUnfiltPow > 1e-6 ? clamp((mfPow / totUnfiltPow) * 100, 0, 100) : 0;
  const mfWorkloadState: PorgesBohrerRsaMetrics['mfWorkloadState'] =
    mfAttentionPower < 16 && pbRsaLnMs2 < 5.2
      ? 'HIGH_COGNITIVE_LOAD'
      : mfAttentionPower < 30 && pbRsaLnMs2 < 6.4
        ? 'MODERATE_LOAD'
        : 'LOW_LOAD';

  return {
    ready: true,
    pbRsaLnMs2,
    p2tRsaMs,
    driftRemovedPct,
    slopeRangeEdrBpm,
    mfAttentionPower,
    mfWorkloadState,
    rsaInLfBand,
    activeRsaBandHz: [Number(rsaLoHz.toFixed(3)), Number(rsaHiHz.toFixed(3))]
  };
}

/**
 * Single-lead QRS upward/downward slope-range ECG-Derived Respiration (EDR).
 * Tracks respiratory chest impedance/axis modulation via beat-by-beat max(dV/dt) - min(dV/dt).
 */
export function computeSingleLeadSlopeRangeEdr(ecg: ArrayLike<number>, fs = 130): number {
  const n = ecg.length;
  if (n < fs * 5) return 0;
  const win = Math.max(6, Math.round(fs * 0.12));
  const minPeakDist = Math.round(fs * 0.35);

  // Derivative series
  const d1 = new Float64Array(n);
  let meanAbsD = 0;
  for (let i = 1; i < n; i++) {
    d1[i] = ecg[i] - ecg[i - 1];
    meanAbsD += Math.abs(d1[i]);
  }
  meanAbsD /= n;
  const thresh = meanAbsD * 3.8;

  const beatTimes: number[] = [];
  const slopeRanges: number[] = [];
  let lastBeat = -minPeakDist;

  for (let i = win; i < n - win; i++) {
    if (i - lastBeat < minPeakDist) continue;
    if (Math.abs(d1[i]) > thresh) {
      let maxUp = -Infinity;
      let minDown = Infinity;
      let peakIdx = i;
      let maxAbs = 0;
      for (let k = -win; k <= win; k++) {
        const idx = i + k;
        if (d1[idx] > maxUp) maxUp = d1[idx];
        if (d1[idx] < minDown) minDown = d1[idx];
        if (Math.abs(ecg[idx]) > maxAbs) {
          maxAbs = Math.abs(ecg[idx]);
          peakIdx = idx;
        }
      }
      beatTimes.push(peakIdx / fs);
      slopeRanges.push(maxUp - minDown);
      lastBeat = peakIdx;
    }
  }

  if (slopeRanges.length < 6) return 0;
  // Resample slope-range sequence to 2 Hz and find spectral peak in [0.08, 0.45] Hz (4.8..27 BPM)
  const t0 = beatTimes[0];
  const tEnd = beatTimes[beatTimes.length - 1];
  const dur = tEnd - t0;
  if (dur < 5) return 0;
  const eFs = 2;
  const num = Math.floor(dur * eFs);
  const sig = new Float64Array(num);
  let bi = 0;
  for (let i = 0; i < num; i++) {
    const t = t0 + i / eFs;
    while (bi < beatTimes.length - 2 && beatTimes[bi + 1] < t) bi++;
    const dt = Math.max(1e-6, beatTimes[bi + 1] - beatTimes[bi]);
    const u = clamp((t - beatTimes[bi]) / dt, 0, 1);
    sig[i] = slopeRanges[bi] * (1 - u) + slopeRanges[bi + 1] * u;
  }
  const det = detrendLinear(sig);
  const nfft = nextPow2(Math.max(64, det.length * 2));
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < det.length; i++) re[i] = det[i];
  fftInPlace(re, im, false);
  const df = eFs / nfft;
  let bestF = 0;
  let bestP = -1;
  for (let k = Math.ceil(0.08 / df); k <= Math.floor(0.45 / df); k++) {
    const p = re[k] * re[k] + im[k] * im[k];
    if (p > bestP) {
      bestP = p;
      bestF = k * df;
    }
  }
  return bestF * 60;
}

/**
 * TRACK 7B: Baselli 4-Pole Closed-Loop Taxonomy & 1-Beat Mechanical Lag (h_st(1), h_ss(1)).
 * Classifies spectral poles into:
 *   dl-poles (closed-loop baroreflex resonance ~0.08-0.13 Hz),
 *   ut-poles (central neural sinus-node oscillators),
 *   us-poles (peripheral vasomotor VLF/low-LF waves),
 *   r-poles  (respiration-driven poles).
 */
export function computeBaselliClosedLoop(
  rrMs: ArrayLike<number>,
  pttOrSbpProxy: ArrayLike<number>,
  tvArPoles: TvArPole[] = [],
  respRateBpm = 12,
  ppgFootVsPeakDeltaMs = 0,
  pairedRrPtt?: readonly { rrMs: number; pttMs: number }[]
): BaselliClosedLoopMetrics {
  const n = rrMs.length;
  const respHz = clamp(respRateBpm / 60, 0.08, 0.45);
  const poles: BaselliPole[] = tvArPoles.slice(0, 6).map(p => {
    let poleClass: BaselliPole['poleClass'] = 'ut';
    let label = 'Central Sinus Neural (ut-pole)';
    if (Math.abs(p.freqHz - respHz) <= 0.045 || p.freqHz >= 0.17) {
      poleClass = 'r';
      label = 'Respiratory Driven (r-pole)';
    } else if (p.freqHz >= 0.075 && p.freqHz <= 0.135 && p.radius >= 0.7) {
      poleClass = 'dl';
      label = 'Closed-Loop Baroreflex (dl-pole)';
    } else if (p.freqHz < 0.075) {
      poleClass = 'us';
      label = 'Peripheral Vasomotor (us-pole)';
    }
    const powerPct = clamp(Math.pow(p.radius, 3) * 100, 5, 100);
    return { freqHz: p.freqHz, radius: p.radius, powerPct, poleClass, label };
  });

  // Compute 1-beat lag h_st(1) between RR[k-1] and arterial pressure proxy S[k] (or inverted PTT[k]).
  // Negative h_st(1) => diastolic arterial depletion; Positive => Frank-Starling filling dominance.
  // Require >= 8 valid optical/BP beats; never fabricate Windkessel tau or h_st(1) from RR alone.
  const usePaired = Array.isArray(pairedRrPtt) && pairedRrPtt.length >= 8;
  const validPtt: number[] = [];
  if (!usePaired) {
    for (let i = 0; i < pttOrSbpProxy.length; i++) {
      const v = pttOrSbpProxy[i];
      if (Number.isFinite(v) && v > 0) validPtt.push(v);
    }
  }
  const m = usePaired ? pairedRrPtt!.length : Math.min(n, validPtt.length);
  if (m < 8) {
    return {
      ready: false,
      poles,
      hst1: 0,
      hst1Regime: 'BALANCED',
      hss1: 0,
      windkesselTauSec: 0,
      ppgFootVsPeakDeltaMs
    };
  }

  let mr = 0;
  let ms = 0;
  for (let i = 0; i < m; i++) {
    const rVal = usePaired ? pairedRrPtt![i].rrMs : rrMs[n - m + i];
    const pVal = usePaired ? pairedRrPtt![i].pttMs : validPtt[validPtt.length - m + i];
    mr += rVal;
    // Higher PTT corresponds to lower systolic pressure, so invert PTT to form SBP proxy
    ms += -pVal;
  }
  mr /= m;
  ms /= m;
  let numSt = 0;
  let denRr = 0;
  let numSs = 0;
  let denSs = 0;
  for (let i = 1; i < m; i++) {
    const rPrev = usePaired ? pairedRrPtt![i - 1].rrMs : rrMs[n - m + i - 1];
    const pCurr = usePaired ? pairedRrPtt![i].pttMs : validPtt[validPtt.length - m + i];
    const pPrev = usePaired ? pairedRrPtt![i - 1].pttMs : validPtt[validPtt.length - m + i - 1];
    const drPrev = rPrev - mr;
    const dsCurr = -pCurr - ms;
    const dsPrev = -pPrev - ms;
    numSt += drPrev * dsCurr;
    denRr += drPrev * drPrev;
    numSs += dsPrev * dsCurr;
    denSs += dsPrev * dsPrev;
  }
  const hst1 = denRr > 1e-6 ? clamp(numSt / Math.sqrt(denRr * Math.max(1e-6, denSs)), -1, 1) : 0;
  const hss1 = denSs > 1e-6 ? clamp(numSs / denSs, 0.05, 0.96) : 0;

  let meanRrSec = 0.85;
  if (n > 0) {
    let s = 0;
    for (let i = 0; i < n; i++) s += rrMs[i];
    meanRrSec = clamp(s / n / 1000, 0.4, 1.8);
  }
  // Arterial Windkessel decay constant tau = -meanRR / ln(h_ss(1))
  const windkesselTauSec = hss1 > 0.05 ? clamp(-meanRrSec / Math.log(clamp(hss1, 0.1, 0.95)), 0.4, 6.0) : 0;
  const hst1Regime: BaselliClosedLoopMetrics['hst1Regime'] =
    hst1 > 0.12 ? 'FRANK_STARLING' : hst1 < -0.12 ? 'ARTERIAL_DEPLETION' : 'BALANCED';

  return {
    ready: true,
    poles,
    hst1,
    hst1Regime,
    hss1,
    windkesselTauSec,
    ppgFootVsPeakDeltaMs
  };
}

/**
 * TRACK 9A: Beat-to-Beat QT Variability Index (Berger QTVI).
 * QTVI = log10( (QTv / QTm^2) / (HRv / HRm^2) )
 */
export function computeQtvi(
  qtIntervalsMs: ArrayLike<number>,
  rrIntervalsMs: ArrayLike<number>
): QtviMetrics {
  const rawN = Math.min(
    qtIntervalsMs ? qtIntervalsMs.length : 0,
    rrIntervalsMs ? rrIntervalsMs.length : 0
  );
  const cleanQt: number[] = [];
  const cleanRr: number[] = [];
  for (let i = 0; i < rawN; i++) {
    const q = qtIntervalsMs[qtIntervalsMs.length - rawN + i];
    const r = rrIntervalsMs[rrIntervalsMs.length - rawN + i];
    if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
      cleanQt.push(clamp(q, 200, 640));
      cleanRr.push(clamp(r, 250, 2200));
    }
  }
  const n = cleanQt.length;
  if (n < 60) {
    return {
      ready: false,
      qtvi: 0,
      qtMeanMs: 0,
      qtVarMs2: 0,
      rrMeanMs: 0,
      rrVarMs2: 0,
      beatCount: n,
      riskBand: 'CALIBRATING',
      exploratorySingleLead: true
    };
  }

  let qtMean = 0;
  let rrMean = 0;
  let hrMean = 0;
  const hrs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const q = cleanQt[i];
    const r = cleanRr[i];
    qtMean += q;
    rrMean += r;
    const hr = 60000 / r;
    hrs[i] = hr;
    hrMean += hr;
  }
  qtMean /= n;
  rrMean /= n;
  hrMean /= n;

  let qtVar = 0;
  let rrVar = 0;
  let hrVar = 0;
  for (let i = 0; i < n; i++) {
    const dq = cleanQt[i] - qtMean;
    const dr = cleanRr[i] - rrMean;
    const dh = hrs[i] - hrMean;
    qtVar += dq * dq;
    rrVar += dr * dr;
    hrVar += dh * dh;
  }
  qtVar /= n - 1;
  rrVar /= n - 1;
  hrVar /= n - 1;

  // Floor HR variance to physiological quantization bound so ultra-steady paced RR does not divide by ~0
  const qtNorm = Math.max(1e-9, qtVar / Math.max(1e4, qtMean * qtMean));
  const hrNorm = Math.max(1e-5, hrVar / Math.max(100, hrMean * hrMean));
  const qtvi = clamp(Math.log10(qtNorm / hrNorm), -3.5, 2.5);
  const riskBand: QtviMetrics['riskBand'] =
    qtvi >= -0.47 ? 'ELEVATED' : qtvi >= -1.0 ? 'BORDERLINE' : 'NORMAL';

  return {
    ready: true,
    qtvi,
    qtMeanMs: qtMean,
    qtVarMs2: qtVar,
    rrMeanMs: rrMean,
    rrVarMs2: rrVar,
    beatCount: n,
    riskBand,
    exploratorySingleLead: true
  };
}

/**
 * Helper: Fast Hurst exponent estimate via R/S rescaled range for surrogate validation.
 */
function estimateHurstRs(x: ArrayLike<number>): number {
  const n = x.length;
  const scales = [8, 12, 16, 24, 32, 48].filter(s => s * 2 <= n);
  if (scales.length < 2) return 0.5;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let cnt = 0;
  for (const s of scales) {
    const blocks = Math.floor(n / s);
    let rsSum = 0;
    let rsCnt = 0;
    for (let b = 0; b < blocks; b++) {
      let mean = 0;
      for (let i = 0; i < s; i++) mean += x[b * s + i];
      mean /= s;
      let cum = 0;
      let mn = 0;
      let mx = 0;
      let vSum = 0;
      for (let i = 0; i < s; i++) {
        const d = x[b * s + i] - mean;
        vSum += d * d;
        cum += d;
        if (cum < mn) mn = cum;
        if (cum > mx) mx = cum;
      }
      const std = Math.sqrt(vSum / s);
      if (std > 1e-6) {
        rsSum += (mx - mn) / std;
        rsCnt++;
      }
    }
    if (rsCnt > 0) {
      const lx = Math.log(s);
      const ly = Math.log(rsSum / rsCnt);
      sx += lx;
      sy += ly;
      sxx += lx * lx;
      sxy += lx * ly;
      cnt++;
    }
  }
  const den = cnt * sxx - sx * sx;
  return cnt >= 2 && Math.abs(den) > 1e-9 ? clamp((cnt * sxy - sx * sy) / den, 0.05, 1.25) : 0.5;
}

/**
 * TRACK 9B: Maestri Non-Redundant Nonlinear Suite (IMAI2 EMD Mode Ratio + Symbolic 1VP),
 * Sample Asymmetry Analysis (SAA), Zipf's Law Low-Variability Run Length (tau_max),
 * RQA Laminarity linkage, and Shuffled-Surrogate Fractal Validation.
 */
export function computeMaestriNonlinear(
  rrMs: ArrayLike<number>,
  rqaLaminarityPct = 0,
  surrogateCount = 12,
  seed = 1995
): MaestriNonlinearMetrics {
  const safeLam = Number.isFinite(rqaLaminarityPct) ? rqaLaminarityPct : 0;
  const clean = filterFiniteRr(rrMs, 250, 2400);
  const n = clean.length;
  if (n < 32) {
    return {
      ready: false,
      imai2: 0,
      symbolic1VP: 0,
      saaRatio: 1,
      saaR1: 0,
      saaR2: 0,
      zipfTauMax: 0,
      zipfExponent: 0,
      rqaLaminarityPct: safeLam,
      hurstObserved: 0.5,
      hurstSurrogateMean: 0.5,
      hurstSurrogateZ: 0,
      surrogateValidated: false
    };
  }

  // 1. Symbolic Dynamics 1VP (Porta 6-level quantization, 3-beat words with exactly 1 variation)
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < n; i++) {
    if (clean[i] < mn) mn = clean[i];
    if (clean[i] > mx) mx = clean[i];
  }
  const span = Math.max(1e-6, mx - mn);
  const syms = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    syms[i] = Math.min(5, Math.floor(((clean[i] - mn) / span) * 6));
  }
  let oneVCount = 0;
  const words = n - 2;
  for (let i = 0; i < words; i++) {
    const a = syms[i];
    const b = syms[i + 1];
    const c = syms[i + 2];
    const eq1 = a === b;
    const eq2 = b === c;
    if ((eq1 && !eq2) || (!eq1 && eq2)) oneVCount++;
  }
  const symbolic1VP = (oneVCount / Math.max(1, words)) * 100;

  // 2. EMD Intrinsic Mode Function 1 (sifting approximation) -> IMAI2 (power of IMF1 below LF1 / higher modes)
  const det = detrendLinear(clean);
  let imf1 = Float64Array.from(det);
  for (let sift = 0; sift < 3; sift++) {
    // Approximate upper/lower local envelope mean via 5-beat extrema midpoint smoothing
    const envMean = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let lo = Infinity;
      let hi = -Infinity;
      const a = Math.max(0, i - 2);
      const b = Math.min(n - 1, i + 2);
      for (let j = a; j <= b; j++) {
        if (imf1[j] < lo) lo = imf1[j];
        if (imf1[j] > hi) hi = imf1[j];
      }
      envMean[i] = 0.5 * (lo + hi);
    }
    const next = new Float64Array(n);
    for (let i = 0; i < n; i++) next[i] = imf1[i] - envMean[i];
    imf1 = next;
  }
  const residualMode = new Float64Array(n);
  let imf1Pow = 0;
  let residPow = 0;
  for (let i = 0; i < n; i++) {
    residualMode[i] = det[i] - imf1[i];
    imf1Pow += imf1[i] * imf1[i];
    residPow += residualMode[i] * residualMode[i];
  }
  // Low-frequency projection of IMF1 relative to higher-order mode power
  const imai2 = clamp(residPow / Math.max(1e-6, imf1Pow + residPow), 0, 1);

  // 3. Sample Asymmetry Analysis (SAA: Kovatchev R2 / R1 around median RR)
  const sorted = clean.slice().sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  let r1 = 0;
  let r2 = 0;
  for (let i = 0; i < n; i++) {
    const d = clean[i] - med;
    if (d < 0) r1 += d * d; // Short RR (acceleration) tail
    else if (d > 0) r2 += d * d; // Long RR (deceleration) tail
  }
  r1 /= n;
  r2 /= n;
  const saaRatio = r1 > 1e-6 ? r2 / r1 : 1;

  // 4. Zipf's Law low-variability run lengths (consecutive |delta RR| <= 12 ms -> tau_max)
  const runCounts = new Map<number, number>();
  let curRun = 0;
  let zipfTauMax = 0;
  for (let i = 1; i < n; i++) {
    if (Math.abs(clean[i] - clean[i - 1]) <= 12) {
      curRun++;
    } else if (curRun > 0) {
      if (curRun > zipfTauMax) zipfTauMax = curRun;
      runCounts.set(curRun, (runCounts.get(curRun) ?? 0) + 1);
      curRun = 0;
    }
  }
  if (curRun > 0) {
    if (curRun > zipfTauMax) zipfTauMax = curRun;
    runCounts.set(curRun, (runCounts.get(curRun) ?? 0) + 1);
  }
  const ranked = Array.from(runCounts.values()).sort((a, b) => b - a);
  let zipfExponent = 1.0;
  if (ranked.length >= 2) {
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let r = 0; r < ranked.length; r++) {
      const lx = Math.log(r + 1);
      const ly = Math.log(ranked[r]);
      sx += lx;
      sy += ly;
      sxx += lx * lx;
      sxy += lx * ly;
    }
    const den = ranked.length * sxx - sx * sx;
    if (Math.abs(den) > 1e-9) zipfExponent = clamp(-(ranked.length * sxy - sx * sy) / den, 0.1, 3.0);
  }

  // 5. Shuffled-Surrogate Fractal Validation (Hurst R/S)
  const hurstObserved = estimateHurstRs(clean);
  const rng = mulberry32(seed);
  const arr = clean.slice();
  const surrH: number[] = [];
  for (let s = 0; s < surrogateCount; s++) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    surrH.push(estimateHurstRs(copy));
  }
  const hurstSurrogateMean = surrH.reduce((a, b) => a + b, 0) / Math.max(1, surrH.length);
  const hurstSurrVar =
    surrH.reduce((a, b) => a + (b - hurstSurrogateMean) * (b - hurstSurrogateMean), 0) /
    Math.max(1, surrH.length - 1);
  const hurstSurrogateZ = (hurstObserved - hurstSurrogateMean) / Math.max(0.015, Math.sqrt(hurstSurrVar));
  const surrogateValidated = Math.abs(hurstSurrogateZ) >= 1.96;

  return {
    ready: true,
    imai2,
    symbolic1VP,
    saaRatio,
    saaR1: r1,
    saaR2: r2,
    zipfTauMax,
    zipfExponent,
    rqaLaminarityPct: safeLam,
    hurstObserved,
    hurstSurrogateMean,
    hurstSurrogateZ,
    surrogateValidated
  };
}

/**
 * TRACK 6B: Pre-Stimulus Lab Cardiac-Phase Surrogate-Heartbeat Permutation Test.
 * Verifies whether observed ec-Systole vs ec-Diastole effect difference exceeds shuffled
 * cardiac-phase labels (shifted/permuted heartbeat null control).
 */
export function runCardiacPhaseSurrogateTest(
  trials: { cardiacPhase: 'SYSTOLE' | 'DIASTOLE'; metricDelta: number; artifactClean?: boolean }[],
  permutations = 300,
  seed = 2026
): {
  validTrials: number;
  systoleMean: number;
  diastoleMean: number;
  observedDiff: number;
  surrogateMeanDiff: number;
  surrogatePValue: number;
  passedNullControl: boolean;
} {
  const clean = trials.filter(t => t.artifactClean !== false);
  const sys = clean.filter(t => t.cardiacPhase === 'SYSTOLE').map(t => t.metricDelta);
  const dia = clean.filter(t => t.cardiacPhase === 'DIASTOLE').map(t => t.metricDelta);
  if (sys.length < 2 || dia.length < 2) {
    return {
      validTrials: clean.length,
      systoleMean: sys.length ? sys.reduce((a, b) => a + b, 0) / sys.length : 0,
      diastoleMean: dia.length ? dia.reduce((a, b) => a + b, 0) / dia.length : 0,
      observedDiff: 0,
      surrogateMeanDiff: 0,
      surrogatePValue: 1,
      passedNullControl: false
    };
  }

  const systoleMean = sys.reduce((a, b) => a + b, 0) / sys.length;
  const diastoleMean = dia.reduce((a, b) => a + b, 0) / dia.length;
  const observedDiff = systoleMean - diastoleMean;
  const pooled = clean.map(t => t.metricDelta);
  const rng = mulberry32(seed);
  let extremeCount = 0;
  let surrDiffSum = 0;

  for (let p = 0; p < permutations; p++) {
    const shuf = pooled.slice();
    for (let i = shuf.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = shuf[i];
      shuf[i] = shuf[j];
      shuf[j] = tmp;
    }
    let sSum = 0;
    for (let i = 0; i < sys.length; i++) sSum += shuf[i];
    let dSum = 0;
    for (let i = sys.length; i < shuf.length; i++) dSum += shuf[i];
    const diff = sSum / sys.length - dSum / dia.length;
    surrDiffSum += diff;
    if (Math.abs(diff) >= Math.abs(observedDiff)) extremeCount++;
  }

  const surrogatePValue = (extremeCount + 1) / (permutations + 1);
  return {
    validTrials: clean.length,
    systoleMean,
    diastoleMean,
    observedDiff,
    surrogateMeanDiff: surrDiffSum / permutations,
    surrogatePValue,
    passedNullControl: surrogatePValue < 0.05
  };
}

/**
 * TRACK 7A: Pagani Intersecting-Tangent End-Diastolic Foot vs Peak-Systolic Optical PPG Trigger.
 * Demonstrates and computes end-diastolic foot onset time from a sampled PPG waveform pulse.
 */
export function detectPpgEndDiastolicFoot(
  samples: ArrayLike<number>,
  timestampsMs: ArrayLike<number>
): {
  footTimeMs: number;
  peakTimeMs: number;
  footToPeakMs: number;
  valid: boolean;
} {
  const n = Math.min(samples.length, timestampsMs.length);
  if (n < 5) return { footTimeMs: 0, peakTimeMs: 0, footToPeakMs: 0, valid: false };

  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 1; i < n; i++) {
    if (samples[i] < samples[minIdx]) minIdx = i;
    if (samples[i] > samples[maxIdx]) maxIdx = i;
  }
  if (maxIdx <= minIdx) {
    // Find max after min
    maxIdx = minIdx;
    for (let i = minIdx + 1; i < n; i++) {
      if (samples[i] > samples[maxIdx]) maxIdx = i;
    }
  }
  if (maxIdx <= minIdx + 1) {
    return {
      footTimeMs: timestampsMs[minIdx],
      peakTimeMs: timestampsMs[maxIdx],
      footToPeakMs: Math.max(0, timestampsMs[maxIdx] - timestampsMs[minIdx]),
      valid: false
    };
  }

  // Maximum upstroke first derivative (steepest tangent point) between diastolic minimum and systolic peak
  let maxSlope = -Infinity;
  let slopeIdx = minIdx + 1;
  for (let i = minIdx + 1; i <= maxIdx; i++) {
    const dt = Math.max(1e-3, timestampsMs[i] - timestampsMs[i - 1]);
    const slope = (samples[i] - samples[i - 1]) / dt;
    if (slope > maxSlope) {
      maxSlope = slope;
      slopeIdx = i;
    }
  }
  if (maxSlope <= 1e-9) {
    return {
      footTimeMs: timestampsMs[minIdx],
      peakTimeMs: timestampsMs[maxIdx],
      footToPeakMs: Math.max(0, timestampsMs[maxIdx] - timestampsMs[minIdx]),
      valid: false
    };
  }

  // Intersecting-tangent method: intersect line of max upstroke tangent with horizontal baseline at diastolic min
  const yMin = samples[minIdx];
  const ySlope = samples[slopeIdx];
  const tSlope = timestampsMs[slopeIdx];
  const footTimeMs = clamp(
    tSlope - (ySlope - yMin) / maxSlope,
    timestampsMs[minIdx],
    timestampsMs[maxIdx]
  );
  const peakTimeMs = timestampsMs[maxIdx];

  return {
    footTimeMs,
    peakTimeMs,
    footToPeakMs: Math.max(0, peakTimeMs - footTimeMs),
    valid: true
  };
}
