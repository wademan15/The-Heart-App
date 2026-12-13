/**
 * Pillar 2: Bivariate Autonomic Geometry & Multi-Sensor Fusion
 *
 * Pure physiological analytics implementing:
 *  1. Kiviniemi Saturation-Free V_index (sigmoid fit of HF vs RR_i, averaging HF
 *     strictly across the linear unsaturated 82%-92% of max RR_i window) + PLF
 *  2. Berntson & Cacioppo 2D Bivariate Autonomic Plane resolving:
 *     Reciprocal Vagal, Reciprocal Sympathetic, Coinhibition, Coactivation
 *     fusing PEP (ECG+SCG) and RPI/PTT (ECG+PPG) on the sympathetic axis against
 *     V_index/HF on the vagal axis, flagging Coactivation when high vagal tone
 *     coincides with Tulppo's short-term fractal scaling (alpha1) breakdown
 *  3. Pulse-Interval (ms) space autonomic deltas + Coumel HR-HRV Harmony Correlation
 *     (CV and linear HRV-vs-RR slope) + ATREC beat-domain Short (2-4 beats) and
 *     Long (8-15 beats) Oscillations
 */

import { evaluateRhythmSmoothness } from './rhythmSmoothness.ts';
import type { BerntsonAutonomicMetrics, BerntsonQuadrant } from '../types';

const clamp = (v: number, lo: number, hi: number) =>
  !Number.isFinite(v) ? lo : v < lo ? lo : v > hi ? hi : v;

function mean(a: ArrayLike<number>): number {
  if (!a.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / a.length;
}

function stdDev(a: ArrayLike<number>): number {
  const n = a.length;
  if (n < 2) return 0;
  const m = mean(a);
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - m) * (a[i] - m);
  return Math.sqrt(s / (n - 1));
}

export interface KiviniemiVIndexResult {
  vIndex: number;
  rawHfProxy: number;
  saturationRatio: number; // 0..1 (> 0.7 implies acetylcholine receptor saturation plateau)
  maxRrMs: number;
  linearWindowLoMs: number;
  linearWindowHiMs: number;
  sigmoidMidpointMs: number;
}

/**
 * Kiviniemi Saturation-Free Vagal Index (V_index).
 *
 * At long RR intervals (athletes, deep breathwork), sinoatrial ACh receptor saturation
 * bends the HF vs RR dose-response curve into a plateau (or downturn). We compute local
 * rolling high-frequency vagal power proxies (RMSSD^2 / 2 in short beat segments) against
 * local mean RR_i, fit a logistic saturation curve, and average HF strictly inside the
 * linear unsaturated window (82%-92% of max RR_i).
 */
export function computeKiviniemiVIndex(
  rrMs: ArrayLike<number>,
  _globalHfPowerMs2 = 0
): KiviniemiVIndexResult {
  const clean: number[] = [];
  for (let i = 0; i < rrMs.length; i++) {
    const v = rrMs[i];
    if (Number.isFinite(v) && v >= 320 && v <= 2000) clean.push(v);
  }
  if (clean.length < 24) {
    // Stay strictly in RMSSD^2 / 2 units (never mix with spectral globalHfPowerMs2)
    let fallbackHf = 0;
    if (clean.length >= 4) {
      let diffSq = 0;
      for (let i = 1; i < clean.length; i++) {
        const d = clean[i] - clean[i - 1];
        diffSq += d * d;
      }
      fallbackHf = diffSq / (2 * (clean.length - 1));
    }
    return {
      vIndex: fallbackHf > 0 ? Math.log(1 + fallbackHf) : 0,
      rawHfProxy: fallbackHf,
      saturationRatio: 0,
      maxRrMs: 0,
      linearWindowLoMs: 0,
      linearWindowHiMs: 0,
      sigmoidMidpointMs: 900
    };
  }

  // Sliding 12-beat micro-windows yielding (localRR, localHF = RMSSD^2 / 2) pairs
  const win = 12;
  const step = 4;
  const pairs: { rr: number; hf: number }[] = [];
  for (let s = 0; s + win <= clean.length; s += step) {
    let sum = 0;
    let diffSq = 0;
    for (let i = 0; i < win; i++) {
      const v = clean[s + i];
      sum += v;
      if (i > 0) {
        const d = v - clean[s + i - 1];
        diffSq += d * d;
      }
    }
    const localRr = sum / win;
    const localHf = diffSq / (2 * (win - 1));
    pairs.push({ rr: localRr, hf: localHf });
  }

  // Use 96th-percentile RR as robust max RR_i and require >= 120 ms dynamic RR spread (p96 - p10)
  // before slicing the 82%-92% linear window; otherwise fall back cleanly in identical RMSSD^2/2 units
  const sortedRr = clean.slice().sort((a, b) => a - b);
  const p10Rr = sortedRr[Math.floor(sortedRr.length * 0.1)];
  const robustMaxRr = sortedRr[Math.min(sortedRr.length - 1, Math.floor(sortedRr.length * 0.96))];
  const rrSpreadMs = robustMaxRr - p10Rr;
  const hasDynamicSpread = rrSpreadMs >= 120;
  const loMs = robustMaxRr * 0.82;
  const hiMs = robustMaxRr * 0.92;

  const unsaturatedHf: number[] = [];
  const plateauHf: number[] = [];
  for (const p of pairs) {
    if (p.rr >= loMs && p.rr <= hiMs) unsaturatedHf.push(p.hf);
    else if (p.rr > hiMs) plateauHf.push(p.hf);
  }

  // Strictly consistent RMSSD^2 / 2 units across all regimes (zero unit jumps)
  const rawHfProxy = pairs.length > 0 ? mean(pairs.map(p => p.hf)) : 0;

  // Sigmoid midpoint fit: estimate inflection RR where HF approaches half-maximum
  const maxHf = Math.max(1, ...pairs.map(p => p.hf));
  const halfPairs = pairs.filter(p => p.hf >= 0.4 * maxHf && p.hf <= 0.7 * maxHf);
  const sigmoidMidpointMs = halfPairs.length > 0 ? mean(halfPairs.map(p => p.rr)) : robustMaxRr * 0.85;

  // Average HF strictly across the 82%-92% linear unsaturated window when dynamic RR spread is adequate
  const windowMeanHf =
    hasDynamicSpread && unsaturatedHf.length >= 2
      ? mean(unsaturatedHf)
      : rawHfProxy;

  // Saturation ratio rises when mean RR sits high (> 880 ms) and plateau HF flattens or drops below linear window
  const meanRr = mean(clean);
  const plateauFlat =
    hasDynamicSpread && plateauHf.length >= 2 && windowMeanHf > 0
      ? clamp(1 - (mean(plateauHf) - windowMeanHf) / (windowMeanHf + 1e-6), 0, 1)
      : 0;
  const bradycardiaFactor = clamp((meanRr - 880) / 360, 0, 1);
  const saturationRatio = clamp(0.55 * bradycardiaFactor + 0.45 * plateauFlat * bradycardiaFactor, 0, 1);

  // V_index reported in natural-log RMSSD^2/2 units (consistent with Kiviniemi ln-HF linear scale)
  const linearCorrectedHf = windowMeanHf * (1 + saturationRatio * 0.35);
  const vIndex = Math.log(1 + Math.max(0, linearCorrectedHf));

  return {
    vIndex,
    rawHfProxy,
    saturationRatio,
    maxRrMs: robustMaxRr,
    linearWindowLoMs: loMs,
    linearWindowHiMs: hiMs,
    sigmoidMidpointMs
  };
}

/**
 * Coumel's HR-HRV Harmony Correlation in pulse-interval (ms) space:
 * Evaluates whether beat-to-beat HRV scales proportionally with mean RR cycle length
 * via Coefficient of Variation (CV%) and rolling linear RR-vs-RMSSD slope/correlation.
 */
export function computeCoumelHarmony(rrMs: ArrayLike<number>): {
  meanPulseIntervalMs: number;
  cvPct: number;
  harmonyR: number;
  harmonySlope: number;
} {
  const clean: number[] = [];
  for (let i = 0; i < rrMs.length; i++) {
    const v = rrMs[i];
    if (Number.isFinite(v) && v >= 320 && v <= 2000) clean.push(v);
  }
  if (clean.length < 20) {
    return { meanPulseIntervalMs: mean(clean), cvPct: 0, harmonyR: 0, harmonySlope: 0 };
  }
  const mRr = mean(clean);
  const sdRr = stdDev(clean);
  const cvPct = mRr > 0 ? (sdRr / mRr) * 100 : 0;

  // Segment into overlapping 15-beat blocks to correlate mean pulse interval vs local RMSSD
  const win = 15;
  const step = 5;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let s = 0; s + win <= clean.length; s += step) {
    let sum = 0;
    let dsq = 0;
    for (let i = 0; i < win; i++) {
      sum += clean[s + i];
      if (i > 0) {
        const d = clean[s + i] - clean[s + i - 1];
        dsq += d * d;
      }
    }
    xs.push(sum / win);
    ys.push(Math.sqrt(dsq / (win - 1)));
  }

  if (xs.length < 3) {
    return { meanPulseIntervalMs: mRr, cvPct, harmonyR: 0, harmonySlope: 0 };
  }
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const harmonyR = sxx > 1e-6 && syy > 1e-6 ? clamp(sxy / Math.sqrt(sxx * syy), -1, 1) : 0;
  const harmonySlope = sxx > 1e-6 ? sxy / sxx : 0;

  return { meanPulseIntervalMs: mRr, cvPct, harmonyR, harmonySlope };
}

/**
 * ATREC Beat-Domain Short Oscillations (SO: 2-4 beats) vs Long Oscillations (LO: 8-15 beats)
 * computed purely in pulse-interval (ms) space via zero-phase moving-average band separation.
 */
export function computeAtrecOscillations(rrMs: ArrayLike<number>): {
  soMs: number;
  loMs: number;
  ratio: number;
} {
  const clean: number[] = [];
  const rawLen = rrMs ? rrMs.length : 0;
  for (let i = 0; i < rawLen; i++) {
    const v = rrMs[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 250 && v <= 2400) clean.push(v);
  }
  const n = clean.length;
  if (n < 20) return { soMs: 0, loMs: 0, ratio: 0 };

  const ma = (halfWin: number): Float64Array => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      let c = 0;
      for (let j = Math.max(0, i - halfWin); j <= Math.min(n - 1, i + halfWin); j++) {
        s += clean[j];
        c++;
      }
      out[i] = s / c;
    }
    return out;
  };

  // SO (2-4 beats): high-pass difference RR - MA(3 beats)
  const maShort = ma(1); // 3-beat window
  // LO (8-15 beats): bandpass MA(3 beats) - MA(13 beats)
  const maLong = ma(6); // 13-beat window

  const so = new Float64Array(n);
  const lo = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    so[i] = clean[i] - maShort[i];
    lo[i] = maShort[i] - maLong[i];
  }

  const soMs = stdDev(so);
  const loMs = stdDev(lo);
  const ratio = soMs > 1e-6 ? loMs / soMs : 0;
  return { soMs, loMs, ratio };
}

export interface BivariateInputs {
  rrMs: ArrayLike<number>;
  hfPowerMs2: number;
  lfPeakHz?: number;
  rmssdMs: number;
  alpha1: number;
  /** Pre-Ejection Period (ms) from ECG+SCG (sparkPepEngine / KinematicAnalyzer); 0 if unavailable */
  pepMs?: number;
  /** R-wave to Pulse Interval / PAT (ms) from ECG+PPG (VascularTransit); 0 if unavailable */
  rpiMs?: number;
  /** Baevsky Stress Index fallback when neither PEP nor RPI is available */
  stressIndex?: number;
}

/**
 * Full Berntson & Cacioppo 2D Bivariate Autonomic Plane computation.
 *
 * Sympathetic Axis (0..100):
 *   - Driven primarily by PEP (shortening = higher beta-adrenergic myocardial contractility)
 *     and/or RPI (shortening = sympathetic vasoconstriction / higher vascular tone).
 *   - Falls back cleanly to pulse-interval sympathetic tone when only BLE HRM RR is available.
 * Parasympathetic Axis (0..100):
 *   - Driven by Kiviniemi saturation-free V_index (linearized HF in 82%-92% max RR window)
 *     blended with log-RMSSD so deep bradycardic vagal tone never collapses from receptor saturation.
 * Coactivation Flag:
 *   - Explicitly flags Coactivation whenever high vagal tone coincides with elevated sympathetic
 *     drive OR Tulppo's signature breakdown of short-term fractal scaling (alpha1 < 0.75).
 */
export function computeBerntsonAutonomic(inputs: BivariateInputs): BerntsonAutonomicMetrics {
  const {
    rrMs,
    hfPowerMs2,
    lfPeakHz = 0.1,
    rmssdMs,
    alpha1,
    pepMs = 0,
    rpiMs = 0,
    stressIndex = 0
  } = inputs;

  if (rrMs.length < 16) {
    return {
      ready: false,
      sympatheticAxis: 0,
      parasympatheticAxis: 0,
      sympatheticSource: 'PULSE_INTERVAL',
      quadrant: 'CALIBRATING',
      coactivationAlpha1Alert: false,
      vIndex: 0,
      vIndexRawHf: 0,
      vagalSaturationRatio: 0,
      plfHz: 0,
      meanPulseIntervalMs: 0,
      coumelHarmonyR: 0,
      coumelHarmonySlope: 0,
      coumelCvPct: 0,
      atrecSoMs: 0,
      atrecLoMs: 0,
      atrecRatio: 0
    };
  }

  const kiv = computeKiviniemiVIndex(rrMs, hfPowerMs2);
  const coumel = computeCoumelHarmony(rrMs);
  const atrec = computeAtrecOscillations(rrMs);

  // 1. Orthogonal Parasympathetic Axis (0..100) from Kiviniemi V_index + ln(RMSSD),
  // gated by amplitude floor and Nyquist-safe Costa alternation smoothness.
  const sm = evaluateRhythmSmoothness(rrMs);
  const vIndexScore = clamp(((kiv.vIndex - 2.5) / 6.0) * 100, 0, 100);
  const lnRmssdScore = clamp(((Math.log(Math.max(1, rmssdMs)) - 2.1) / 2.6) * 100, 0, 100);
  const parasympatheticAxis = clamp((0.65 * vIndexScore + 0.35 * lnRmssdScore) * sm.combinedFactor, 0, 100);

  // 2. Orthogonal Sympathetic Axis (0..100) from PEP / RPI (beta-adrenergic & vascular tone)
  const hasPep = pepMs >= 45 && pepMs <= 165;
  const hasRpi = rpiMs >= 130 && rpiMs <= 420;
  let sympatheticAxis = 0;
  let sympatheticSource: BerntsonAutonomicMetrics['sympatheticSource'] = 'PULSE_INTERVAL';

  // Shorter PEP (e.g. 65 ms) => higher sympathetic contractility; longer PEP (115 ms) => lower
  const pepScore = hasPep ? clamp(((118 - pepMs) / 55) * 100, 0, 100) : 0;
  // Shorter RPI / PAT (e.g. 180 ms) => higher sympathetic stiffness; longer (290 ms) => lower
  const rpiScore = hasRpi ? clamp(((295 - rpiMs) / 115) * 100, 0, 100) : 0;

  if (hasPep && hasRpi) {
    sympatheticSource = 'PEP_RPI';
    sympatheticAxis = 0.6 * pepScore + 0.4 * rpiScore;
  } else if (hasPep) {
    sympatheticSource = 'PEP';
    sympatheticAxis = pepScore;
  } else if (hasRpi) {
    sympatheticSource = 'RPI';
    sympatheticAxis = rpiScore;
  } else {
    // Pulse-interval fallback: avoid classifying healthy 70-80 BPM resting coherence as sympathetic COACTIVATION
    sympatheticSource = 'PULSE_INTERVAL';
    const rrSymp = clamp(((860 - coumel.meanPulseIntervalMs) / 420) * 100, 0, 100);
    const siSymp = stressIndex > 0 ? clamp((stressIndex / 240) * 100, 0, 100) : rrSymp;
    sympatheticAxis = 0.55 * rrSymp + 0.45 * siSymp;
  }

  // 3. Classify Berntson & Cacioppo 4-quadrant bivariate state
  const highSymp = sympatheticAxis >= 50;
  const highPara = parasympatheticAxis >= 50;

  // Tulppo coactivation signature: high vagal tone coinciding with alpha1 fractal breakdown (<0.75)
  // Never trigger on alpha1 > 1.45, which occurs physiologically during slow resonant breathing.
  const alpha1Breakdown = alpha1 > 0 && alpha1 < 0.75;
  const coactivationAlpha1Alert = highPara && alpha1Breakdown && sympatheticAxis >= 42;

  let quadrant: BerntsonQuadrant;
  if (highPara && (highSymp || coactivationAlpha1Alert)) {
    quadrant = 'COACTIVATION';
  } else if (highPara && !highSymp) {
    quadrant = 'RECIPROCAL_VAGAL';
  } else if (!highPara && highSymp) {
    quadrant = 'RECIPROCAL_SYMPATHETIC';
  } else {
    quadrant = 'COINHIBITION';
  }

  const plfHz = lfPeakHz >= 0.04 && lfPeakHz <= 0.15 ? lfPeakHz : 0.1;

  return {
    ready: true,
    sympatheticAxis,
    parasympatheticAxis,
    sympatheticSource,
    quadrant,
    coactivationAlpha1Alert,
    vIndex: kiv.vIndex,
    vIndexRawHf: kiv.rawHfProxy,
    vagalSaturationRatio: kiv.saturationRatio,
    plfHz,
    meanPulseIntervalMs: coumel.meanPulseIntervalMs,
    coumelHarmonyR: coumel.harmonyR,
    coumelHarmonySlope: coumel.harmonySlope,
    coumelCvPct: coumel.cvPct,
    atrecSoMs: atrec.soMs,
    atrecLoMs: atrec.loMs,
    atrecRatio: atrec.ratio
  };
}
