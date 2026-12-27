// Frontier Biophysics Computation Engine
// Computes mathematically grounded Dual-Lens metrics (Classical DSP + Oschman 2015 Frontier Models)
// Runs cleanly in both Web Worker and main-thread fallback.

import { evaluateRhythmSmoothness, TASK_FORCE_LF_HF_BOUNDARY_BPM } from './rhythmSmoothness.ts';
import type {
  SyntropyMetrics,
  HvmbMetrics,
  HeartDnaMetrics,
  CausalityMetrics
} from '../types.ts';

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const PHI = 1.61803398875;

/** Fast deterministic PRNG (Mulberry32) so surrogate ensembles never flicker on identical data. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Compute Porta & Guzik time-asymmetry deviation (0..100) and lag-1 Gaussian MI (nats)
 * directly on an RR segment so live and surrogate series use identical estimators.
 * Porta Index P% = share of negative delta-RR (d < 0, accelerations), matching AsymmetryAnalyzer & poincareAnalysis.
 * Guzik Index G% = share of squared delta-RR from positive delta-RR (d > 0, decelerations).
 */
function evalRrAsymAndMi(arr: ArrayLike<number>): { asymBias: number; mi: number } {
  const n = arr.length;
  if (n < 8) return { asymBias: 0, mi: 0 };

  let mean = 0;
  for (let i = 0; i < n; i++) mean += arr[i];
  mean /= n;

  let num = 0;
  let den = 0;
  let accelCount = 0;
  let nonZeroDiff = 0;
  let posSq = 0;
  let totalSq = 0;

  for (let i = 0; i < n; i++) {
    const a = arr[i] - mean;
    den += a * a;
    if (i < n - 1) {
      const next = arr[i + 1];
      num += a * (next - mean);
      const d = next - arr[i];
      if (d !== 0) {
        nonZeroDiff++;
        if (d < 0) accelCount++;
        const sq = d * d;
        totalSq += sq;
        if (d > 0) posSq += sq;
      }
    }
  }

  const r1 = den > 1e-6 ? clamp(num / den, -0.99, 0.99) : 0;
  // Positive lag-1 predictability reflects smooth respiratory-vagal flow; negative alternation
  // (r1 < 0) represents dispersive sawtooth fragmentation rather than syntropic convergence.
  const posR1 = Math.max(0, r1);
  const mi = clamp(-0.5 * Math.log(Math.max(0.01, 1 - posR1 * posR1)), 0, 2.5);
  const porta = nonZeroDiff > 0 ? (accelCount / nonZeroDiff) * 100 : 50;
  const guzik = totalSq > 1e-9 ? (posSq / totalSq) * 100 : 50;
  const asymBias = clamp(((Math.abs(porta - 50) + Math.abs(guzik - 50)) / 100) * 100, 0, 100);

  return { asymBias, mi };
}

/**
 * In-place radix-2 Cooley-Tukey FFT (power-of-2 length) for fast Theiler phase-randomized surrogates.
 */
function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (sign * 2 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * curRe - im[i + j + half] * curIm;
        const vIm = re[i + j + half] * curIm + im[i + j + half] * curRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

export interface SyntropyOptions {
  causality?: CausalityMetrics;
  respRate?: number;
  cpcCoherence?: number;
}

/**
 * Fantappiè / Szent-Györgyi Dual-Wave Syntropy Analyzer.
 * Classical DSP grounding:
 *  - Time-asymmetry (Porta & Guzik deviation from 50%) tested against Theiler FT phase-randomized surrogates
 *  - Lag-1 mutual predictability (r_1 of the RR series) tested against shuffled surrogates
 *  - Directional breath <-> heart coupling from Polar H10 ACC/EDR & RR phase-slope causality
 *  - DFA alpha1 proximity to 1.0 (1/f fractal criticality) + coherence measure negentropic organization
 *  - Sample Entropy measures stochastic dispersion (retarded/entropic spreading)
 */
export function computeSyntropyMetrics(
  rr: number[],
  alpha1: number,
  alpha2: number,
  sampEn: number,
  portaIndex: number,
  guzikIndex: number,
  coherenceScore: number,
  options?: SyntropyOptions
): SyntropyMetrics {
  if (!rr || rr.length < 16) {
    return {
      syntropyIndex: 0,
      entropyDispersion: 0,
      convergingGain: 0,
      retardedDivergence: 0,
      timeAsymmetryBias: 0,
      predictiveMutualInfo: 0,
      netNegentropy: 0,
      regime: 'CALIBRATING',
      beatCount: rr ? rr.length : 0,
      inputsReady: { alpha1: false, alpha2: false, sampEn: false },
      asymZScore: 0,
      asymPValue: 1,
      asymSignificant: false,
      miZScore: 0,
      surrogateCount: 0,
      breathHeartDirection: 'CALIBRATING',
      breathHeartStrength: 0
    };
  }

  const beatCount = rr.length;
  // Minimum beats each estimator needs (DFA alpha2 requires >= 400 beats for reliable long-range scaling).
  // Estimators without enough data are EXCLUDED and the remaining weights renormalized,
  // instead of being filled with optimistic defaults.
  const inputsReady = {
    alpha1: beatCount >= 64 && Number.isFinite(alpha1) && alpha1 > 0,
    alpha2: beatCount >= 400 && Number.isFinite(alpha2) && alpha2 > 0,
    sampEn: beatCount >= 30 && Number.isFinite(sampEn) && sampEn > 0
  };

  // 1. Lag-1 linear predictability of the recent RR series -> Gaussian mutual information (nats).
  // Computed on RR values X_t (not increments), matching the displayed formula I(X_t; X_{t+1}).
  const slice = rr.slice(-64);
  const liveStats = evalRrAsymAndMi(slice);
  const predictiveMutualInfo = liveStats.mi;

  // 2. Time-Irreversibility / Asymmetry Bias (distance from symmetric 50%)
  const pIdx = Number.isFinite(portaIndex) ? clamp(portaIndex, 0, 100) : 50;
  const gIdx = Number.isFinite(guzikIndex) ? clamp(guzikIndex, 0, 100) : 50;
  const portaDev = Math.abs(pIdx - 50) / 50; // 0..1
  const guzikDev = Math.abs(gIdx - 50) / 50; // 0..1
  const timeAsymmetryBias = clamp(((portaDev + guzikDev) * 0.5) * 100, 0, 100);

  // 2b. Linearly Detrended IAAFT Surrogate Null Test (N = 99, p resolution 0.01)
  // - Rank-preserving Iterative Amplitude Adjusted Fourier Transform (Schreiber & Schmitz)
  //   preserves BOTH the exact empirical amplitude distribution AND the linear power spectrum
  //   while destroying nonlinear phase coupling & time-irreversibility.
  // - Fisher-Yates shuffled surrogates test lag-1 linear autocorrelation above white noise.
  let asymZScore = 0;
  let asymPValue = 1;
  let asymSignificant = false;
  let miZScore = 0;
  let surrogateCount = 0;

  if (slice.length >= 32) {
    const N_SURR = 99;
    const IAAFT_ITERS = 10;
    surrogateCount = N_SURR;
    const pow2 = slice.length >= 64 ? 64 : 32;
    const seg = slice.slice(-pow2);

    // Ordinary least-squares linear detrending before FFT to avoid wrap-around trend artifacts
    const xMean = (pow2 - 1) * 0.5;
    let yMean = 0;
    for (let i = 0; i < pow2; i++) yMean += seg[i];
    yMean /= pow2;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < pow2; i++) {
      const dx = i - xMean;
      sxx += dx * dx;
      sxy += dx * (seg[i] - yMean);
    }
    const slope = sxx > 1e-9 ? sxy / sxx : 0;
    const detr = new Float64Array(pow2);
    for (let i = 0; i < pow2; i++) {
      detr[i] = seg[i] - (yMean + slope * (i - xMean));
    }

    const obsDetr = evalRrAsymAndMi(detr);
    const obsRaw = evalRrAsymAndMi(seg);

    // Sorted amplitude distribution for exact rank-order restoration in IAAFT
    const sortedAmp = Array.from(detr).sort((a, b) => a - b);

    // Deterministic Mulberry32 seed from series length & endpoint beats
    const seed =
      (beatCount * 2654435761) ^
      (Math.round(seg[0] * 10) * 2246822519) ^
      (Math.round(seg[pow2 - 1] * 10) * 3266489917);
    const rng = makeRng(seed);

    const baseRe = new Float64Array(pow2);
    const baseIm = new Float64Array(pow2);
    baseRe.set(detr);
    fftRadix2(baseRe, baseIm, false);

    const targetMags = new Float64Array(pow2);
    for (let k = 0; k < pow2; k++) targetMags[k] = Math.hypot(baseRe[k], baseIm[k]);

    const sRe = new Float64Array(pow2);
    const sIm = new Float64Array(pow2);
    const cur = new Float64Array(pow2);
    const shufRaw = seg.slice();
    const rankOrder = Array.from({ length: pow2 }, (_, idx) => idx);

    let asymSum = 0;
    let asymSqSum = 0;
    let asymExceed = 0;
    let miSum = 0;
    let miSqSum = 0;
    const half = pow2 >> 1;

    for (let s = 0; s < N_SURR; s++) {
      // Initialize IAAFT surrogate with a random permutation of the detrended amplitudes
      for (let i = 0; i < pow2; i++) cur[i] = sortedAmp[i];
      for (let i = pow2 - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = cur[i];
        cur[i] = cur[j];
        cur[j] = tmp;
      }

      // Iterative spectral-magnitude matching + rank-preserving amplitude adjustment
      for (let iter = 0; iter < IAAFT_ITERS; iter++) {
        sRe.set(cur);
        sIm.fill(0);
        fftRadix2(sRe, sIm, false);

        sRe[0] = baseRe[0];
        sIm[0] = 0;
        sRe[half] = baseRe[half];
        sIm[half] = 0;
        for (let k = 1; k < half; k++) {
          const curMag = Math.hypot(sRe[k], sIm[k]);
          const scale = curMag > 1e-12 ? targetMags[k] / curMag : 0;
          const nr = scale > 0 ? sRe[k] * scale : targetMags[k];
          const ni = scale > 0 ? sIm[k] * scale : 0;
          sRe[k] = nr;
          sIm[k] = ni;
          sRe[pow2 - k] = nr;
          sIm[pow2 - k] = -ni;
        }
        fftRadix2(sRe, sIm, true);

        // Rank-order restore exact amplitude distribution
        rankOrder.sort((a, b) => sRe[a] - sRe[b]);
        for (let r = 0; r < pow2; r++) {
          cur[rankOrder[r]] = sortedAmp[r];
        }
      }

      const iaaftEval = evalRrAsymAndMi(cur);
      asymSum += iaaftEval.asymBias;
      asymSqSum += iaaftEval.asymBias * iaaftEval.asymBias;
      if (iaaftEval.asymBias >= obsDetr.asymBias) asymExceed++;

      // Fisher-Yates shuffle surrogate on raw RR (tests lag-1 RSA autocorrelation above white noise)
      for (let i = pow2 - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = shufRaw[i];
        shufRaw[i] = shufRaw[j];
        shufRaw[j] = tmp;
      }
      const shufEval = evalRrAsymAndMi(shufRaw);
      miSum += shufEval.mi;
      miSqSum += shufEval.mi * shufEval.mi;
    }

    const asymMean = asymSum / N_SURR;
    const asymVar = Math.max(0, asymSqSum / N_SURR - asymMean * asymMean);
    const asymSd = Math.max(1.5, Math.sqrt(asymVar));
    asymZScore = clamp((obsDetr.asymBias - asymMean) / asymSd, -6, 12);
    asymPValue = (asymExceed + 1) / (N_SURR + 1);
    asymSignificant = asymPValue < 0.05 && asymZScore >= 1.96;

    const miMean = miSum / N_SURR;
    const miVar = Math.max(0, miSqSum / N_SURR - miMean * miMean);
    const miSd = Math.max(0.015, Math.sqrt(miVar));
    miZScore = clamp((obsRaw.mi - miMean) / miSd, -4, 20);
  }

  // 2c. Directional Breath <-> Heart Coupling (strictly gated on live causality; never fabricated when CALIBRATING)
  let breathHeartDirection: NonNullable<SyntropyMetrics['breathHeartDirection']> = 'CALIBRATING';
  let breathHeartStrength = 0;
  const caus = options?.causality;
  if (caus && caus.direction !== 'CALIBRATING') {
    if (caus.direction === 'TOP_DOWN') breathHeartDirection = 'BREATH_TO_HEART';
    else if (caus.direction === 'BOTTOM_UP') breathHeartDirection = 'HEART_TO_BREATH';
    else breathHeartDirection = 'BALANCED';
    breathHeartStrength = clamp(
      Math.round(Math.abs(caus.phaseSlopeIndex || caus.transferEntropy || 0) * 200),
      0,
      100
    );
  }

  // 3. Fractal Criticality (1/f pink noise around alpha = 1.0 maximizes adaptive order)
  const fractalOrder = inputsReady.alpha1 ? clamp(1 - Math.abs(alpha1 - 1.0) * 1.4, 0, 1) : 0;
  const longRangeMemory = inputsReady.alpha2 ? clamp(1 - Math.abs(alpha2 - 1.0) * 1.1, 0, 1) : 0;

  // 4. Retarded Entropic Dispersion (normalized Sample Entropy 0..100)
  const entropyDispersion = inputsReady.sampEn ? clamp((sampEn / 2.2) * 100, 0, 100) : 0;

  // 5. Converging (Advanced / Syntropic) Wave Gain (0..100), weights renormalized over ready inputs
  const sm = evaluateRhythmSmoothness(slice, options?.respRate);
  const cohNorm = clamp((coherenceScore || 0) / 100, 0, 1);
  const miNorm = clamp(predictiveMutualInfo / 1.5, 0, 1);
  const convTerms: Array<[number, number]> = [
    [0.42, cohNorm],
    [0.23, miNorm]
  ];
  if (inputsReady.alpha1) convTerms.push([0.25, fractalOrder]);
  if (inputsReady.alpha2) convTerms.push([0.1, longRangeMemory]);
  const convW = convTerms.reduce((acc, [w]) => acc + w, 0);
  const asymBonus = asymSignificant && sm.smoothnessFactor > 0.8 ? clamp(timeAsymmetryBias / 100, 0, 1) * 0.04 : 0;
  const rawConvGain = clamp(
    ((convTerms.reduce((acc, [w, v]) => acc + w * v, 0) / convW) + asymBonus) * 100,
    0,
    100
  );
  const convergingGain = clamp(rawConvGain * sm.combinedFactor, 0, 100);

  // 6. Retarded (Diverging / Entropic) Wave Intensity (0..100)
  const retardedDivergence = inputsReady.sampEn
    ? clamp(entropyDispersion * 0.65 + (1 - cohNorm) * 35, 0, 100)
    : clamp((1 - cohNorm) * 100, 0, 100);

  // 7. Composite Syntropy Index & Net Negentropy
  const syntropyIndex = clamp(
    convergingGain * 0.7 + (100 - retardedDivergence) * 0.3 * sm.combinedFactor,
    0,
    100
  );
  const netNegentropy = clamp(convergingGain - retardedDivergence, -100, 100);

  let regime: SyntropyMetrics['regime'] = 'BALANCED';
  const slowBreathActive =
    (options?.respRate ?? 0) > 2 && (options?.respRate ?? 0) < TASK_FORCE_LF_HF_BOUNDARY_BPM;
  if (syntropyIndex >= 68 && netNegentropy >= 10 && !sm.isFragmented) regime = 'SYNTROPIC_ATTRACTOR';
  else if (retardedDivergence >= 65 && netNegentropy <= -15) regime = 'ENTROPIC_DISPERSION';
  else if (inputsReady.alpha1 && inputsReady.sampEn && alpha1 > 1.25 && entropyDispersion < 25 && !slowBreathActive) {
    regime = 'RIGID_LOCK';
  }

  return {
    syntropyIndex: Number(syntropyIndex.toFixed(1)),
    entropyDispersion: Number(entropyDispersion.toFixed(1)),
    convergingGain: Number(convergingGain.toFixed(1)),
    retardedDivergence: Number(retardedDivergence.toFixed(1)),
    timeAsymmetryBias: Number(timeAsymmetryBias.toFixed(1)),
    predictiveMutualInfo: Number(predictiveMutualInfo.toFixed(3)),
    netNegentropy: Number(netNegentropy.toFixed(1)),
    regime,
    beatCount,
    inputsReady,
    asymZScore: Number(asymZScore.toFixed(2)),
    asymPValue: Number(asymPValue.toFixed(3)),
    asymSignificant,
    miZScore: Number(miZScore.toFixed(2)),
    surrogateCount,
    breathHeartDirection,
    breathHeartStrength
  };
}

export interface HvmbMechanicalInput {
  pepMs?: number;
  valveCrispness?: number;
  accX?: number;
  accY?: number;
  accZ?: number;
  /** High-pass / DC-removed dynamic systolic SCG XY/Z RMS ratio (never static 1G gravity). */
  scgShearThrustRatio?: number;
  bpm?: number;
}

/**
 * Torrent-Guasp Helical Ventricular Myocardial Band (HVMB).
 * Grounded in real ECG QTc (Bazett & Fridericia), QRS duration, RR period, and
 * Polar H10 200 Hz 3-axis SCG mechanical phases (PEP, LVET, lateral shear vs. Z-axis thrust).
 * `beatsCancel` (0..1) is how much of one ECG beat the averaged beat wipes out when it is laid
 * upside down on it; 0 without an ECG.
 */
export function computeHvmbMetrics(
  qtcBazett: number,
  qrsDuration: number,
  meanRrMs: number,
  coherenceScore: number,
  contractility: number,
  beatsCancel: number,
  mech?: HvmbMechanicalInput
): HvmbMetrics {
  const safeRrSec = meanRrMs > 300 && meanRrMs < 2000 ? meanRrMs / 1000 : 0.85;
  const safeRrMs = safeRrSec * 1000;
  const bpm = mech?.bpm && mech.bpm > 30 && mech.bpm < 220 ? mech.bpm : 60 / safeRrSec;
  const safeQtcB = Number.isFinite(qtcBazett) && qtcBazett > 0 ? qtcBazett : 0;

  // Recover raw QT from Bazett (QT = QTcB * sqrt(RR)) then compute Fridericia (QTcF = QT / RR^(1/3))
  const rawQtMs = safeQtcB > 0 ? safeQtcB * Math.sqrt(safeRrSec) : 0;
  const qtcFridericia = rawQtMs > 0 ? rawQtMs / Math.cbrt(safeRrSec) : 0;

  // Detect live Polar H10 SCG mechanical stream strictly from dynamic PEP or systolic SCG recoil (NEVER 1G static gravity!)
  const hasLivePep = Boolean(mech?.pepMs && mech.pepMs >= 35 && mech.pepMs <= 180);
  const hasDynamicShear = Boolean(
    mech?.scgShearThrustRatio && Number.isFinite(mech.scgShearThrustRatio) && mech.scgShearThrustRatio > 0.05
  );
  const hasLiveScg = hasLivePep;

  // Measured PEP (when SCG live) or Weissler rate regression fallback
  const pepMs = hasLivePep
    ? clamp(mech!.pepMs!, 35, 175)
    : clamp(131 - 0.4 * bpm, 65, 130);

  // Left Ventricular Ejection Time (Weissler 413 - 1.7*HR adjusted by live SCG contractility; always modeled unless AC measured)
  // Push height against a typical 12 mG chest push; 0 means nothing has stood out yet
  const safeContract = contractility > 0 ? clamp(0.65 + 0.25 * Math.log2(contractility / 12), 0.1, 2.5) : 0.625;
  const crispBonus = mech?.valveCrispness ? clamp((mech.valveCrispness - 0.5) * 14, -12, 16) : 0;
  const rawLvet = 413 - 1.7 * bpm + (safeContract - 0.7) * 18 + crispBonus;
  const lvetMs = clamp(rawLvet, 175, Math.min(370, safeRrMs * 0.62 - pepMs));

  // 3-axis dynamic systolic lateral torsional shear (X/Y) vs. anterior-posterior recoil thrust (Z)
  const shearThrustRatio = hasDynamicShear
    ? clamp(mech!.scgShearThrustRatio!, 0.15, 2.5)
    : 0.65;

  // Physiological left-ventricular apical twist during systole (~12-18 deg),
  // scaled by live SCG contractility and dynamic systolic lateral torsional recoil
  const shearTerm = hasDynamicShear ? clamp((shearThrustRatio - 0.65) * 3.2, -2.0, 3.5) : 0;
  const apicalTwistDeg = clamp(9.8 + safeContract * 6.0 + shearTerm, 8, 25);

  // Basal-to-Apical loop ratio (systolic PEP/LVET mechanical coupling + autonomic coherence)
  const pepLvetEff = clamp(1 - Math.abs(pepMs / Math.max(150, lvetMs) - 0.34) * 1.4, 0.5, 1.15);
  const basalCoilRatio = hasLiveScg
    ? clamp(0.72 + pepLvetEff * 0.25 + (coherenceScore || 0) * 0.0022, 0.75, 1.25)
    : clamp(0.85 + (coherenceScore || 0) * 0.003, 0.75, 1.25);

  // Two equal waves in opposite phase leave nothing: the part of a beat its own average cancels.
  const scalarCancellationIndex = clamp(beatsCancel * 100, 0, 100);
  // The flow is smooth when each beat repeats the last and the rhythm rides one breath wave.
  const coherence = clamp(coherenceScore || 0, 0, 100);
  const spiralFlow = scalarCancellationIndex > 0 ? (coherence + scalarCancellationIndex) / 2 : coherence;

  const safeQrs = Number.isFinite(qrsDuration) && qrsDuration >= 0 ? qrsDuration : 0;
  const hasEcgMorphology = safeQtcB > 0 || safeQrs > 0;
  const mechanicalSource: HvmbMetrics['mechanicalSource'] = hasLiveScg
    ? 'SCG_LIVE'
    : hasEcgMorphology
      ? 'ECG_MODEL'
      : 'RR_ONLY';

  let mobiusState: HvmbMetrics['mobiusState'] = 'CALIBRATING';
  if (!hasLiveScg && !hasEcgMorphology) mobiusState = 'CALIBRATING';
  else if (safeQtcB === 0 && (!Number.isFinite(coherenceScore) || coherenceScore === 0)) mobiusState = 'CALIBRATING';
  else if (spiralFlow >= 72) mobiusState = 'PHASE_CONJUGATE';
  else if (spiralFlow >= 45) mobiusState = 'COILED_FLOW';
  else mobiusState = 'TURBULENT_VORTEX';

  return {
    qtcBazett: Number(safeQtcB.toFixed(1)),
    qtcFridericia: Number(qtcFridericia.toFixed(1)),
    rawQtMs: Number(rawQtMs.toFixed(1)),
    qrsDuration: Number(safeQrs.toFixed(1)),
    apicalTwistDeg: Number(apicalTwistDeg.toFixed(1)),
    basalCoilRatio: Number(basalCoilRatio.toFixed(2)),
    scalarCancellationIndex: Number(scalarCancellationIndex.toFixed(1)),
    spiralFlow: Number(spiralFlow.toFixed(1)),
    pepMs: Number(pepMs.toFixed(0)),
    lvetMs: Number(lvetMs.toFixed(0)),
    shearThrustRatio: Number(shearThrustRatio.toFixed(2)),
    mechanicalSource,
    mobiusState
  };
}

/**
 * Heart–DNA & Golden Mean (Phi) Spectral Coupling Analyzer.
 * Scores classical integer overtones (2f₀, 3f₀) and Golden Ratio cascade
 * (Φf₀, Φ²f₀) on equal footing, directly from the live FFT spectrum:
 *  - Every target uses a non-overlapping search window (no double counting).
 *  - Each target is scored by SNR above the median spectral noise floor.
 *  - A control set of arbitrary ratios + a 40-draw spectral null surrogate ensemble
 *    compute empirical z-scores and p-values so the user can see whether Φ clears chance.
 */
const HEART_DNA_CONTROL_RATIOS = [1.3, 1.85, 2.3];

export function computeHeartDnaMetrics(
  spectrum: { f: number; p: number }[],
  fundamentalFreq: number,
  _phiRatio: number,
  coherenceScore: number,
  peakQuefrency: number
): HeartDnaMetrics {
  const safeFund = Number.isFinite(fundamentalFreq) ? fundamentalFreq : 0;
  const safeCohScore = Number.isFinite(coherenceScore) ? clamp(coherenceScore, 0, 100) : 0;
  const safeQuef = Number.isFinite(peakQuefrency) && peakQuefrency >= 0 ? peakQuefrency : 0;
  if (!spectrum || spectrum.length < 10 || safeFund <= 0.02) {
    return {
      fundamentalHz: 0,
      integerHarmonicLock: 0,
      phiCascadeLock: 0,
      measuredPhiRatio: 0,
      spectralCoherence: 0,
      conformationalCouplingIndex: 0,
      peakQuefrency: 0,
      dominantMode: 'CALIBRATING',
      controlLock: 0,
      phiAdvantage: 0,
      fundamentalSnr: 0,
      peakPowerFraction: 0,
      noiseFloor: 0,
      confidence: 'LOW',
      phiZScore: 0,
      phiPValue: 1,
      integerZScore: 0,
      integerPValue: 1,
      surrogateNullMean: 0,
      surrogateSignificant: false
    };
  }

  const f0 = safeFund;
  const F_MAX = 0.5;

  // Frequency resolution & global median floor (for visualization reference) + 1/f^beta log-log slope
  let df = 0.004;
  if (spectrum.length > 1) {
    const d = Math.abs(spectrum[1].f - spectrum[0].f);
    if (d > 0) df = d;
  }
  const bandPts = spectrum.filter(
    pt => pt.f >= 0.03 && pt.f <= 0.45 && Number.isFinite(pt.p) && pt.p > 0
  );
  const floorSamples = bandPts.map(pt => pt.p).sort((x, y) => x - y);
  const noiseFloor = Math.max(
    1e-9,
    floorSamples.length > 0 ? floorSamples[Math.floor(floorSamples.length / 2)] : 1e-9
  );

  // Fit global 1/f^beta log10-log10 spectral slope as fallback when flanking bins are sparse
  let slopeIntercept = Math.log10(noiseFloor);
  let slopeBeta = 0;
  if (bandPts.length >= 6) {
    let lxMean = 0;
    let lyMean = 0;
    for (let i = 0; i < bandPts.length; i++) {
      lxMean += Math.log10(bandPts[i].f);
      lyMean += Math.log10(Math.max(1e-12, bandPts[i].p));
    }
    lxMean /= bandPts.length;
    lyMean /= bandPts.length;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < bandPts.length; i++) {
      const dx = Math.log10(bandPts[i].f) - lxMean;
      sxx += dx * dx;
      sxy += dx * (Math.log10(Math.max(1e-12, bandPts[i].p)) - lyMean);
    }
    slopeBeta = sxx > 1e-9 ? clamp(sxy / sxx, -3.5, 1.5) : 0;
    slopeIntercept = lyMean - slopeBeta * lxMean;
  }

  // Local flanking-bin median background [f_k - 0.045, f_k + 0.045] excluding +/-0.012 Hz around f_k
  // Removes pink-noise 1/f^beta slope bias so lower frequencies cannot systematically outscore higher ones.
  const localFloorAt = (freq: number): number => {
    const flank: number[] = [];
    for (let i = 0; i < spectrum.length; i++) {
      const pt = spectrum[i];
      if (!Number.isFinite(pt.p) || pt.p <= 0 || pt.f < 0.025 || pt.f > 0.48) continue;
      const dist = Math.abs(pt.f - freq);
      if (dist > 0.012 && dist <= 0.045) {
        flank.push(pt.p);
      }
    }
    if (flank.length >= 4) {
      flank.sort((a, b) => a - b);
      const mid = flank.length >> 1;
      const med = flank.length % 2 ? flank[mid] : 0.5 * (flank[mid - 1] + flank[mid]);
      return Math.max(1e-9, med);
    }
    const safeF = Math.max(0.03, Math.min(0.45, freq));
    return Math.max(1e-9, Math.pow(10, slopeIntercept + slopeBeta * Math.log10(safeF)));
  };

  type Target = { key: string; f: number };
  const targets: Target[] = [
    { key: 'f0', f: f0 },
    { key: 'int2', f: f0 * 2 },
    { key: 'int3', f: f0 * 3 },
    { key: 'phi1', f: f0 * PHI },
    { key: 'phi2', f: f0 * PHI * PHI },
    ...HEART_DNA_CONTROL_RATIOS.map((r, i) => ({ key: `ctl${i}`, f: f0 * r }))
  ];

  // Non-overlapping half-width: never wider than half the gap to the nearest other target
  const baseHalfWidth = Math.max(0.012, df * 1.5);
  const halfWidthFor = (t: Target) => {
    let minGap = Infinity;
    for (const o of targets) {
      if (o === t) continue;
      minGap = Math.min(minGap, Math.abs(o.f - t.f));
    }
    return Math.max(df * 0.5, Math.min(baseHalfWidth, minGap * 0.5));
  };

  const peakNearFreq = (freq: number, hw: number) => {
    let maxP = 0;
    let atF = 0;
    for (let i = 0; i < spectrum.length; i++) {
      const pt = spectrum[i];
      if (Math.abs(pt.f - freq) <= hw && pt.p > maxP) {
        maxP = pt.p;
        atF = pt.f;
      }
    }
    return { p: maxP, f: atF };
  };

  const peakNear = (t: Target) => peakNearFreq(t.f, halfWidthFor(t));

  // Local flanking / 1/f-whitened SNR -> 0..1 score (1x local background = 0, 10x = 1, log-scaled)
  const snrScoreAt = (p: number, freq: number) =>
    clamp(Math.log10(Math.max(p, 1e-12) / localFloorAt(freq)), 0, 1);
  const inBand = (t: Target) => t.f < F_MAX;
  const meanScore = (keys: string[]) => {
    const vals = targets
      .filter(t => keys.includes(t.key) && inBand(t))
      .map(t => snrScoreAt(peakNear(t).p, t.f));
    return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  };

  const byKey = (k: string) => targets.find(t => t.key === k)!;
  const f0Peak = peakNear(byKey('f0'));
  const fundamentalSnr = f0Peak.p / localFloorAt(f0);

  const integerHarmonicLock = clamp(meanScore(['int2', 'int3']) * 100, 0, 100);
  const phiCascadeLock = clamp(meanScore(['phi1', 'phi2']) * 100, 0, 100);
  const controlLock = clamp(
    meanScore(HEART_DNA_CONTROL_RATIOS.map((_, i) => `ctl${i}`)) * 100,
    0,
    100
  );
  const phiAdvantage = phiCascadeLock - controlLock;

  // Spectral Null Surrogate Test (199 deterministic random non-f0 ratio pairs in 0.03..0.48 Hz, p resolution 0.005)
  // Scored against the same local flanking / 1/f-detrended SNR so pink-noise slope cannot inflate z-scores.
  const N_SURR = 199;
  const maxRatio = Math.max(1.5, Math.min(3.4, (F_MAX - 0.015) / f0));
  const minRatio = 1.18;
  const surrSeed =
    (spectrum.length * 2654435761) ^
    (Math.round(f0 * 10000) * 2246822519) ^
    (Math.round(f0Peak.p * 1000) * 3266489917);
  const rng = makeRng(surrSeed);
  const phiInBandCount = targets.filter(t => (t.key === 'phi1' || t.key === 'phi2') && inBand(t)).length;
  const drawK = Math.max(1, phiInBandCount);
  const surrHw = Math.min(baseHalfWidth, Math.max(df * 0.5, f0 * 0.14));

  let surrSum = 0;
  let surrSqSum = 0;
  let phiExceed = 0;
  let intExceed = 0;

  for (let s = 0; s < N_SURR; s++) {
    let scoreAcc = 0;
    const r1 = minRatio + rng() * Math.max(0.2, maxRatio - minRatio);
    const f1 = f0 * r1;
    scoreAcc += snrScoreAt(peakNearFreq(f1, surrHw).p, f1);
    if (drawK >= 2) {
      let r2 = minRatio + rng() * Math.max(0.2, maxRatio - minRatio);
      if (Math.abs(r2 - r1) < 0.28) {
        r2 = r1 + 0.45 <= maxRatio ? r1 + 0.45 : Math.max(minRatio, r1 - 0.45);
      }
      const f2 = f0 * r2;
      scoreAcc += snrScoreAt(peakNearFreq(f2, surrHw).p, f2);
    }
    const drawScore = (scoreAcc / drawK) * 100;
    surrSum += drawScore;
    surrSqSum += drawScore * drawScore;
    if (drawScore >= phiCascadeLock) phiExceed++;
    if (drawScore >= integerHarmonicLock) intExceed++;
  }

  const surrogateNullMean = surrSum / N_SURR;
  const surrVar = Math.max(0, surrSqSum / N_SURR - surrogateNullMean * surrogateNullMean);
  const surrSd = Math.max(4.0, Math.sqrt(surrVar));
  const phiZScore = clamp((phiCascadeLock - surrogateNullMean) / surrSd, -5, 12);
  const phiPValue = (phiExceed + 1) / (N_SURR + 1);
  const integerZScore = clamp((integerHarmonicLock - surrogateNullMean) / surrSd, -5, 12);
  const integerPValue = (intExceed + 1) / (N_SURR + 1);
  const surrogateSignificant = phiPValue < 0.05 && phiZScore >= 1.65 && phiAdvantage >= 10;

  // Measured Phi ratio straight from this spectrum (only when the Phi*f0 peak clears 2x local background)
  const phiTarget = byKey('phi1');
  const phiPeak = peakNear(phiTarget);
  const measuredPhiRatio =
    phiPeak.p > localFloorAt(phiTarget.f) * 2 && phiPeak.f > 0 ? phiPeak.f / f0 : 0;

  // Fraction of 0.04–0.40 Hz power concentrated within ±0.015 Hz of f₀
  let total = 0;
  let near = 0;
  for (const pt of spectrum) {
    if (pt.f < 0.04 || pt.f > 0.4) continue;
    total += pt.p;
    if (Math.abs(pt.f - f0) <= 0.015) near += pt.p;
  }
  const peakPowerFraction = total > 0 ? clamp((near / total) * 100, 0, 100) : 0;

  // Mayer 0.10 Hz proximity factor (Rein & McCraty heart-DNA coherence band)
  const mayerLock = clamp(1 - Math.abs(f0 - 0.1) / 0.06, 0, 1);
  const cohNorm = clamp((coherenceScore || 0) / 100, 0, 1);
  const harmonicExcess = clamp(
    (Math.max(integerHarmonicLock, phiCascadeLock) - controlLock * 0.5) / 100,
    0,
    1
  );

  const conformationalCouplingIndex = clamp(
    (cohNorm * 0.45 + mayerLock * 0.3 + harmonicExcess * 0.25) * 100,
    0,
    100
  );

  const confidence: NonNullable<HeartDnaMetrics['confidence']> =
    fundamentalSnr >= 8 ? 'HIGH' : fundamentalSnr >= 3 ? 'MODERATE' : 'LOW';

  let dominantMode: HeartDnaMetrics['dominantMode'] = 'INCOHERENT';
  if (
    conformationalCouplingIndex >= 65 &&
    phiCascadeLock > integerHarmonicLock &&
    phiAdvantage >= 15 &&
    surrogateSignificant
  ) {
    dominantMode = 'PHI_CASCADE';
  } else if (conformationalCouplingIndex >= 55 && integerHarmonicLock - controlLock >= 10) {
    dominantMode = 'INTEGER_HARMONIC';
  } else if (mayerLock >= 0.65 && fundamentalSnr >= 3) {
    dominantMode = 'MAYER_LOCK';
  }

  return {
    fundamentalHz: Number(f0.toFixed(3)),
    integerHarmonicLock: Number(integerHarmonicLock.toFixed(1)),
    phiCascadeLock: Number(phiCascadeLock.toFixed(1)),
    measuredPhiRatio: Number(measuredPhiRatio.toFixed(3)),
    spectralCoherence: Number(safeCohScore.toFixed(1)),
    conformationalCouplingIndex: Number(conformationalCouplingIndex.toFixed(1)),
    peakQuefrency: Number(safeQuef.toFixed(3)),
    dominantMode,
    controlLock: Number(controlLock.toFixed(1)),
    phiAdvantage: Number(phiAdvantage.toFixed(1)),
    fundamentalSnr: Number(fundamentalSnr.toFixed(2)),
    peakPowerFraction: Number(peakPowerFraction.toFixed(1)),
    noiseFloor,
    confidence,
    phiZScore: Number(phiZScore.toFixed(2)),
    phiPValue: Number(phiPValue.toFixed(3)),
    integerZScore: Number(integerZScore.toFixed(2)),
    integerPValue: Number(integerPValue.toFixed(3)),
    surrogateNullMean: Number(surrogateNullMean.toFixed(1)),
    surrogateSignificant
  };
}
