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
 *  - Lag-1 mutual predictability (|r_1| of RR increments) measures anticipatory order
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
      regime: 'CALIBRATING'
    };
  }

  // 1. Lag-1 linear predictability (autocorrelation of recent RR series) -> mutual info proxy (nats)
  const slice = rr.slice(-64);
  const n = slice.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += slice[i];
  mean /= n;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n - 1; i++) {
    const a = slice[i] - mean;
    const b = slice[i + 1] - mean;
    num += a * b;
    den += a * a;
  }
  const r1 = den > 1e-6 ? clamp(num / den, -0.99, 0.99) : 0;
  // Gaussian mutual information I(X_t; X_{t+1}) = -0.5 * ln(1 - r^2)
  const predictiveMutualInfo = clamp(-0.5 * Math.log(Math.max(0.01, 1 - r1 * r1)), 0, 2.5);

  // 2. Time-Irreversibility / Asymmetry Bias (distance from symmetric 50%)
  const portaDev = Math.abs((portaIndex || 50) - 50) / 50; // 0..1
  const guzikDev = Math.abs((guzikIndex || 50) - 50) / 50; // 0..1
  const timeAsymmetryBias = clamp(((portaDev + guzikDev) * 0.5) * 100, 0, 100);

  // 3. Fractal Criticality (1/f pink noise around alpha1 = 1.0 maximizes adaptive order)
  const safeA1 = Number.isFinite(alpha1) && alpha1 > 0 ? alpha1 : 1.0;
  const safeA2 = Number.isFinite(alpha2) && alpha2 > 0 ? alpha2 : 1.0;
  const fractalOrder = clamp(1 - Math.abs(safeA1 - 1.0) * 1.4, 0, 1);
  const longRangeMemory = clamp(1 - Math.abs(safeA2 - 1.0) * 1.1, 0, 1);

  // 4. Retarded Entropic Dispersion (normalized Sample Entropy 0..100)
  const safeSampEn = Number.isFinite(sampEn) ? sampEn : 1.0;
  const entropyDispersion = clamp((safeSampEn / 2.2) * 100, 0, 100);

  // 5. Converging (Advanced / Syntropic) Wave Gain (0..100)
  const cohNorm = clamp((coherenceScore || 0) / 100, 0, 1);
  const miNorm = clamp(predictiveMutualInfo / 1.5, 0, 1);
  const convergingGain = clamp(
    (cohNorm * 0.42 + fractalOrder * 0.25 + miNorm * 0.23 + longRangeMemory * 0.1) * 100,
    0,
    100
  );

  // 6. Retarded (Diverging / Entropic) Wave Intensity (0..100)
  const retardedDivergence = clamp(
    entropyDispersion * 0.65 + (1 - cohNorm) * 35,
    0,
    100
  );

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
  else if (safeA1 > 1.25 && entropyDispersion < 25) regime = 'RIGID_LOCK';

  return {
    syntropyIndex: Number(syntropyIndex.toFixed(1)),
    entropyDispersion: Number(entropyDispersion.toFixed(1)),
    convergingGain: Number(convergingGain.toFixed(1)),
    retardedDivergence: Number(retardedDivergence.toFixed(1)),
    timeAsymmetryBias: Number(timeAsymmetryBias.toFixed(1)),
    predictiveMutualInfo: Number(predictiveMutualInfo.toFixed(3)),
    netNegentropy: Number(netNegentropy.toFixed(1)),
    regime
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
 * Explicitly computes BOTH classical integer harmonic alignment (2f, 3f)
 * AND Golden Ratio (Phi = 1.618) cascade alignment from the real FFT spectrum.
 */
export function computeHeartDnaMetrics(
  spectrum: { f: number; p: number }[],
  fundamentalFreq: number,
  phiRatio: number,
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
      dominantMode: 'CALIBRATING'
    };
  }

  const sampleBand = (targetHz: number, halfWidth = 0.02) => {
    let maxP = 0;
    for (let i = 0; i < spectrum.length; i++) {
      if (Math.abs(spectrum[i].f - targetHz) <= halfWidth && spectrum[i].p > maxP) {
        maxP = spectrum[i].p;
      }
    }
    return maxP;
  };

  const f0Power = Math.max(1e-6, sampleBand(fundamentalFreq, 0.025));
  const f2Power = sampleBand(fundamentalFreq * 2, 0.025);
  const f3Power = sampleBand(fundamentalFreq * 3, 0.03);
  const phi1Power = sampleBand(fundamentalFreq * PHI, 0.025);
  const phi2Power = sampleBand(fundamentalFreq * PHI * PHI, 0.03);

  // Integer harmonic lock (classical Fourier overtone strength relative to fundamental)
  const integerHarmonicLock = clamp(((f2Power + f3Power) / (f0Power * 0.6)) * 100, 0, 100);

  // Phi cascade lock (proximity of measured harmonic ratio to 1.618 + power at f*Phi, f*Phi^2)
  const ratioProximity = phiRatio > 0 ? clamp(1 - Math.abs(phiRatio - PHI) / 0.5, 0, 1) : 0;
  const phiSpectralEnergy = clamp((phi1Power + phi2Power) / (f0Power * 0.5), 0, 1);
  const phiCascadeLock = clamp((ratioProximity * 0.55 + phiSpectralEnergy * 0.45) * 100, 0, 100);

  // Mayer 0.10 Hz proximity factor (Rein & McCraty heart-DNA coherence band)
  const mayerLock = clamp(1 - Math.abs(fundamentalFreq - 0.1) / 0.06, 0, 1);
  const cohNorm = clamp((coherenceScore || 0) / 100, 0, 1);

  const conformationalCouplingIndex = clamp(
    (cohNorm * 0.45 + mayerLock * 0.3 + (Math.max(integerHarmonicLock, phiCascadeLock) / 100) * 0.25) * 100,
    0,
    100
  );

  let dominantMode: HeartDnaMetrics['dominantMode'] = 'INCOHERENT';
  if (conformationalCouplingIndex >= 65 && phiCascadeLock >= integerHarmonicLock) {
    dominantMode = 'PHI_CASCADE';
  } else if (conformationalCouplingIndex >= 55) {
    dominantMode = 'INTEGER_HARMONIC';
  } else if (mayerLock >= 0.65) {
    dominantMode = 'MAYER_LOCK';
  }

  return {
    fundamentalHz: Number(fundamentalFreq.toFixed(3)),
    integerHarmonicLock: Number(integerHarmonicLock.toFixed(1)),
    phiCascadeLock: Number(phiCascadeLock.toFixed(1)),
    measuredPhiRatio: Number((phiRatio || 0).toFixed(3)),
    spectralCoherence: Number((coherenceScore || 0).toFixed(1)),
    conformationalCouplingIndex: Number(conformationalCouplingIndex.toFixed(1)),
    peakQuefrency: Number((peakQuefrency || 0).toFixed(3)),
    dominantMode
  };
}
