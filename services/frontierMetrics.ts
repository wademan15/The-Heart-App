// Frontier Biophysics Computation Engine
// Computes mathematically grounded Dual-Lens metrics (Classical DSP + Oschman 2015 Frontier Models)
// Runs cleanly in both Web Worker and main-thread fallback.

import {
  SyntropyMetrics,
  HvmbMetrics,
  HeartDnaMetrics
} from '../types';

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const PHI = 1.61803398875;

/**
 * Fantappiè / Szent-Györgyi Dual-Wave Syntropy Analyzer.
 * Classical DSP grounding:
 *  - Time-asymmetry (Porta & Guzik deviation from 50%) measures temporal irreversibility
 *  - Lag-1 mutual predictability (r_1 of the RR series) measures anticipatory order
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
  coherenceScore: number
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
      inputsReady: { alpha1: false, alpha2: false, sampEn: false }
    };
  }

  const beatCount = rr.length;
  // Minimum beats each estimator needs (matches ComplexityAnalyzer in signalProcessing.ts).
  // Estimators without enough data are EXCLUDED and the remaining weights renormalized,
  // instead of being filled with optimistic defaults (alpha = 1.0 used to score as perfect order).
  const inputsReady = {
    alpha1: beatCount >= 64 && Number.isFinite(alpha1) && alpha1 > 0,
    alpha2: beatCount >= 150 && Number.isFinite(alpha2) && alpha2 > 0,
    sampEn: beatCount >= 30 && Number.isFinite(sampEn) && sampEn > 0
  };

  // 1. Lag-1 linear predictability of the recent RR series -> Gaussian mutual information (nats).
  // Computed on RR values X_t (not increments), matching the displayed formula I(X_t; X_{t+1}).
  const slice = rr.slice(-64);
  const n = slice.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += slice[i];
  mean /= n;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const a = slice[i] - mean;
    den += a * a;
    if (i < n - 1) num += a * (slice[i + 1] - mean);
  }
  const r1 = den > 1e-6 ? clamp(num / den, -0.99, 0.99) : 0;
  // Gaussian mutual information I(X_t; X_{t+1}) = -0.5 * ln(1 - r^2)
  const predictiveMutualInfo = clamp(-0.5 * Math.log(Math.max(0.01, 1 - r1 * r1)), 0, 2.5);

  // 2. Time-Irreversibility / Asymmetry Bias (distance from symmetric 50%)
  const portaDev = Math.abs((portaIndex || 50) - 50) / 50; // 0..1
  const guzikDev = Math.abs((guzikIndex || 50) - 50) / 50; // 0..1
  const timeAsymmetryBias = clamp(((portaDev + guzikDev) * 0.5) * 100, 0, 100);

  // 3. Fractal Criticality (1/f pink noise around alpha = 1.0 maximizes adaptive order)
  const fractalOrder = inputsReady.alpha1 ? clamp(1 - Math.abs(alpha1 - 1.0) * 1.4, 0, 1) : 0;
  const longRangeMemory = inputsReady.alpha2 ? clamp(1 - Math.abs(alpha2 - 1.0) * 1.1, 0, 1) : 0;

  // 4. Retarded Entropic Dispersion (normalized Sample Entropy 0..100)
  const entropyDispersion = inputsReady.sampEn ? clamp((sampEn / 2.2) * 100, 0, 100) : 0;

  // 5. Converging (Advanced / Syntropic) Wave Gain (0..100), weights renormalized over ready inputs
  const cohNorm = clamp((coherenceScore || 0) / 100, 0, 1);
  const miNorm = clamp(predictiveMutualInfo / 1.5, 0, 1);
  const convTerms: Array<[number, number]> = [
    [0.42, cohNorm],
    [0.23, miNorm]
  ];
  if (inputsReady.alpha1) convTerms.push([0.25, fractalOrder]);
  if (inputsReady.alpha2) convTerms.push([0.1, longRangeMemory]);
  const convW = convTerms.reduce((acc, [w]) => acc + w, 0);
  const convergingGain = clamp(
    (convTerms.reduce((acc, [w, v]) => acc + w * v, 0) / convW) * 100,
    0,
    100
  );

  // 6. Retarded (Diverging / Entropic) Wave Intensity (0..100)
  const retardedDivergence = inputsReady.sampEn
    ? clamp(entropyDispersion * 0.65 + (1 - cohNorm) * 35, 0, 100)
    : clamp((1 - cohNorm) * 100, 0, 100);

  // 7. Composite Syntropy Index & Net Negentropy
  const syntropyIndex = clamp(
    convergingGain * 0.7 + (100 - retardedDivergence) * 0.3,
    0,
    100
  );
  const netNegentropy = clamp(convergingGain - retardedDivergence, -100, 100);

  let regime: SyntropyMetrics['regime'] = 'BALANCED';
  if (syntropyIndex >= 68 && netNegentropy >= 10) regime = 'SYNTROPIC_ATTRACTOR';
  else if (retardedDivergence >= 65 && netNegentropy <= -15) regime = 'ENTROPIC_DISPERSION';
  else if (inputsReady.alpha1 && inputsReady.sampEn && alpha1 > 1.25 && entropyDispersion < 25) {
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
    inputsReady
  };
}

/**
 * Torrent-Guasp Helical Ventricular Myocardial Band (HVMB) & Scalar Cancellation Model.
 * Grounded in real ECG QTc (Bazett & Fridericia), QRS duration, RR period, and SCG contractility.
 */
export function computeHvmbMetrics(
  qtcBazett: number,
  qrsDuration: number,
  meanRrMs: number,
  coherenceScore: number,
  contractility: number,
  carrierIntegrity: number
): HvmbMetrics {
  const safeRrSec = meanRrMs > 300 && meanRrMs < 2000 ? meanRrMs / 1000 : 0.85;
  const safeQtcB = Number.isFinite(qtcBazett) && qtcBazett > 0 ? qtcBazett : 0;

  // Recover raw QT from Bazett (QT = QTcB * sqrt(RR)) then compute Fridericia (QTcF = QT / RR^(1/3))
  const rawQtMs = safeQtcB > 0 ? safeQtcB * Math.sqrt(safeRrSec) : 0;
  const qtcFridericia = rawQtMs > 0 ? rawQtMs / Math.cbrt(safeRrSec) : 0;

  // Physiological left-ventricular apical twist during systole is ~12-18 deg, scaled by contractility & rate
  const safeContract = clamp(contractility || 0.5, 0.1, 2.5);
  const apicalTwistDeg = clamp(10 + safeContract * 6.5, 8, 24);

  // Basal-to-Apical loop ratio (RS+LS vs DS+AS balance)
  const basalCoilRatio = clamp(0.85 + (coherenceScore || 0) * 0.003, 0.75, 1.25);

  // Aharonov-Bohm Self-Cancelling Möbius Scalar Potential Index (0..100)
  // Higher when electrical carrier integrity is crisp, coherence is elevated, and QTc is balanced
  const qtcStability = safeQtcB > 0 ? clamp(1 - Math.abs(safeQtcB - 405) / 140, 0.2, 1) : 0.5;
  const integNorm = clamp((carrierIntegrity || 70) / 100, 0, 1);
  const cohNorm = clamp((coherenceScore || 0) / 100, 0, 1);
  const scalarCancellationIndex = clamp(
    (cohNorm * 0.5 + integNorm * 0.3 + qtcStability * 0.2) * 100,
    0,
    100
  );

  let mobiusState: HvmbMetrics['mobiusState'] = 'CALIBRATING';
  if (safeQtcB === 0 && coherenceScore === 0) mobiusState = 'CALIBRATING';
  else if (scalarCancellationIndex >= 72) mobiusState = 'PHASE_CONJUGATE';
  else if (scalarCancellationIndex >= 45) mobiusState = 'COILED_FLOW';
  else mobiusState = 'TURBULENT_VORTEX';

  return {
    qtcBazett: Number(safeQtcB.toFixed(1)),
    qtcFridericia: Number(qtcFridericia.toFixed(1)),
    rawQtMs: Number(rawQtMs.toFixed(1)),
    qrsDuration: Number((qrsDuration || 0).toFixed(1)),
    apicalTwistDeg: Number(apicalTwistDeg.toFixed(1)),
    basalCoilRatio: Number(basalCoilRatio.toFixed(2)),
    scalarCancellationIndex: Number(scalarCancellationIndex.toFixed(1)),
    mobiusState
  };
}

/**
 * Heart–DNA & Golden Mean (Phi) Spectral Coupling Analyzer.
 * Scores classical integer overtones (2f₀, 3f₀) and Golden Ratio cascade
 * (Φf₀, Φ²f₀) on equal footing, directly from the live FFT spectrum:
 *  - Every target uses a non-overlapping search window (no double counting).
 *  - Each target is scored by SNR above the median spectral noise floor.
 *  - A control set of arbitrary ratios gives the chance baseline Φ must beat.
 */
const HEART_DNA_CONTROL_RATIOS = [1.3, 1.85, 2.3];

export function computeHeartDnaMetrics(
  spectrum: { f: number; p: number }[],
  fundamentalFreq: number,
  _phiRatio: number,
  coherenceScore: number,
  peakQuefrency: number
): HeartDnaMetrics {
  if (!spectrum || spectrum.length < 10 || fundamentalFreq <= 0.02) {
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
      confidence: 'LOW'
    };
  }

  const f0 = fundamentalFreq;
  const F_MAX = 0.5;

  // Frequency resolution & noise floor (median power, 0.03–0.45 Hz)
  let df = 0.004;
  if (spectrum.length > 1) {
    const d = Math.abs(spectrum[1].f - spectrum[0].f);
    if (d > 0) df = d;
  }
  const floorSamples = spectrum
    .filter(pt => pt.f >= 0.03 && pt.f <= 0.45 && Number.isFinite(pt.p))
    .map(pt => pt.p)
    .sort((x, y) => x - y);
  const noiseFloor = Math.max(
    1e-9,
    floorSamples.length > 0 ? floorSamples[Math.floor(floorSamples.length / 2)] : 1e-9
  );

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

  const peakNear = (t: Target) => {
    const hw = halfWidthFor(t);
    let maxP = 0;
    let atF = 0;
    for (let i = 0; i < spectrum.length; i++) {
      const pt = spectrum[i];
      if (Math.abs(pt.f - t.f) <= hw && pt.p > maxP) {
        maxP = pt.p;
        atF = pt.f;
      }
    }
    return { p: maxP, f: atF };
  };

  // SNR → 0..1 score (1× floor = 0, 10× floor = 1, log-scaled)
  const snrScore = (p: number) => clamp(Math.log10(Math.max(p, 1e-12) / noiseFloor), 0, 1);
  const inBand = (t: Target) => t.f < F_MAX;
  const meanScore = (keys: string[]) => {
    const vals = targets
      .filter(t => keys.includes(t.key) && inBand(t))
      .map(t => snrScore(peakNear(t).p));
    return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  };

  const byKey = (k: string) => targets.find(t => t.key === k)!;
  const f0Peak = peakNear(byKey('f0'));
  const fundamentalSnr = f0Peak.p / noiseFloor;

  const integerHarmonicLock = clamp(meanScore(['int2', 'int3']) * 100, 0, 100);
  const phiCascadeLock = clamp(meanScore(['phi1', 'phi2']) * 100, 0, 100);
  const controlLock = clamp(
    meanScore(HEART_DNA_CONTROL_RATIOS.map((_, i) => `ctl${i}`)) * 100,
    0,
    100
  );
  const phiAdvantage = phiCascadeLock - controlLock;

  // Measured Φ ratio straight from this spectrum (only when the Φf₀ peak clears 2× floor)
  const phiPeak = peakNear(byKey('phi1'));
  const measuredPhiRatio = phiPeak.p > noiseFloor * 2 && phiPeak.f > 0 ? phiPeak.f / f0 : 0;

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
    phiAdvantage >= 15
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
    spectralCoherence: Number((coherenceScore || 0).toFixed(1)),
    conformationalCouplingIndex: Number(conformationalCouplingIndex.toFixed(1)),
    peakQuefrency: Number((peakQuefrency || 0).toFixed(3)),
    dominantMode,
    controlLock: Number(controlLock.toFixed(1)),
    phiAdvantage: Number(phiAdvantage.toFixed(1)),
    fundamentalSnr: Number(fundamentalSnr.toFixed(2)),
    peakPowerFraction: Number(peakPowerFraction.toFixed(1)),
    noiseFloor,
    confidence
  };
}
