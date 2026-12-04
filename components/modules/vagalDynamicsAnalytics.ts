/**
 * Module-local analytics for the Vagal Brake & PRSA module.
 * All inputs are beat-to-beat RR intervals in milliseconds (NOT a resampled series).
 */
import { computeArtifactSafeRmssd } from '../../services/vagal_dynamicsDsp.ts';

export const cleanBeats = (rr: number[], maxBeats = 300): number[] => {
  const out: number[] = [];
  for (const r of rr) {
    if (!Number.isFinite(r) || r < 300 || r > 2000) continue;
    out.push(r);
  }
  return out.slice(-maxBeats);
};

// ---------------------------------------------------------------------------
// PRSA (Bauer et al. 2006) with 2-tier calibration (provisional ≥20, settled ≥60)
// ---------------------------------------------------------------------------
export type PrsaCalibrationStage = 'CALIBRATING' | 'PROVISIONAL' | 'SETTLED';

export interface PrsaResult {
  dc: number;
  ac: number; // keeps its natural sign (normally negative)
  dcCurve: number[]; // centered on its own mean (ms)
  acCurve: number[]; // centered on its own mean (ms)
  dcAnchors: number;
  acAnchors: number;
  stage: PrsaCalibrationStage;
}

export const PRSA_HALF_WINDOW = 10;
export const PRSA_PROVISIONAL_ANCHORS = 20;
export const PRSA_SETTLED_ANCHORS = 60;
/** Backwards-compatible settled threshold alias. */
export const PRSA_MIN_ANCHORS = PRSA_SETTLED_ANCHORS;

export const computePrsa = (rr: number[], isSlowPaced?: boolean): PrsaResult | null => {
  const L = PRSA_HALF_WINDOW;
  if (rr.length < 2 * L + 5) return null;

  // Stricter 10% ectopic jump threshold at rest vs 22% during slow paced RSA
  const slowPaced =
    isSlowPaced !== undefined
      ? isSlowPaced
      : (() => {
          const rsaProbe = computeRsa(rr);
          return rsaProbe.breathRateBpm > 0 && rsaProbe.breathRateBpm < 9.0;
        })();
  const maxJumpFrac = slowPaced ? 0.22 : 0.10;

  const dcAcc = new Float64Array(2 * L + 1);
  const acAcc = new Float64Array(2 * L + 1);
  let dcN = 0;
  let acN = 0;
  for (let i = L; i < rr.length - L; i++) {
    // Enforce ectopic rejection across the FULL Bauer [-2..+1] calculation neighborhood
    let neighborhoodClean = true;
    for (let j = i - 2; j <= i + 1; j++) {
      const prevBeat = rr[j - 1];
      if (!(prevBeat > 0) || Math.abs(rr[j] - prevBeat) > prevBeat * maxJumpFrac) {
        neighborhoodClean = false;
        break;
      }
    }
    if (!neighborhoodClean) continue;

    const prev = rr[i - 1];
    if (rr[i] > prev) {
      for (let k = -L; k <= L; k++) dcAcc[k + L] += rr[i + k];
      dcN++;
    } else if (rr[i] < prev) {
      for (let k = -L; k <= L; k++) acAcc[k + L] += rr[i + k];
      acN++;
    }
  }
  if (dcN === 0 && acN === 0) return null;
  const toCurve = (acc: Float64Array, n: number) => {
    if (n === 0) return [] as number[];
    const c = Array.from(acc, v => v / n);
    const m = c.reduce((s, v) => s + v, 0) / c.length;
    return c.map(v => v - m);
  };
  const dcCurve = toCurve(dcAcc, dcN);
  const acCurve = toCurve(acAcc, acN);
  const capacity = (c: number[]) =>
    c.length ? (c[L] + c[L + 1] - c[L - 1] - c[L - 2]) / 4 : 0;

  const stage: PrsaCalibrationStage =
    dcN >= PRSA_SETTLED_ANCHORS
      ? 'SETTLED'
      : dcN >= PRSA_PROVISIONAL_ANCHORS
        ? 'PROVISIONAL'
        : 'CALIBRATING';

  return {
    dc: capacity(dcCurve),
    ac: capacity(acCurve),
    dcCurve,
    acCurve,
    dcAnchors: dcN,
    acAnchors: acN,
    stage
  };
};

// ---------------------------------------------------------------------------
// Per-breath RSA cycles (cycle = RR trough → RR trough, i.e. HR peak → HR peak)
// ---------------------------------------------------------------------------
export interface RsaCycle {
  startIdx: number;
  endIdx: number;
  amplitudeMs: number; // max RR − min RR within the breath
  amplitudeBpm: number; // peak HR − trough HR within the breath
  meanRrMs: number;
  durationSec: number;
}

export interface RsaSummary {
  cycles: RsaCycle[];
  amplitudeMs: number; // median of recent cycles
  amplitudeBpm: number;
  breathRateBpm: number; // breaths per minute
  /** Porges-style RSA–RR coupling slope (ms of mean RR per ms of RSA). null while calibrating. */
  couplingSlope: number | null;
  couplingR2: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const RSA_MIN_CYCLES_FOR_SLOPE = 8;

export const computeRsa = (rr: number[]): RsaSummary => {
  const empty: RsaSummary = {
    cycles: [],
    amplitudeMs: 0,
    amplitudeBpm: 0,
    breathRateBpm: 0,
    couplingSlope: null,
    couplingR2: null
  };
  if (rr.length < 8) return empty;

  // 3-beat centered moving average to suppress single-beat jitter
  const s = rr.map((_, i) => {
    const a = rr[Math.max(0, i - 1)];
    const b = rr[i];
    const c = rr[Math.min(rr.length - 1, i + 1)];
    return (a + b + c) / 3;
  });

  // Local minima of RR (= HR peaks, end of inhale) with alternation + min swing
  const minima: number[] = [];
  let lastMaxSinceMin = -Infinity;
  for (let i = 1; i < s.length - 1; i++) {
    lastMaxSinceMin = Math.max(lastMaxSinceMin, s[i]);
    if (s[i] <= s[i - 1] && s[i] < s[i + 1]) {
      const prevMin = minima.length ? s[minima[minima.length - 1]] : Infinity;
      if (minima.length && lastMaxSinceMin - Math.max(prevMin, s[i]) < 8) {
        if (s[i] < prevMin) minima[minima.length - 1] = i;
        continue;
      }
      minima.push(i);
      lastMaxSinceMin = -Infinity;
    }
  }

  const cycles: RsaCycle[] = [];
  for (let k = 1; k < minima.length; k++) {
    const a = minima[k - 1];
    const b = minima[k];
    let durMs = 0;
    let maxRr = -Infinity;
    let minRr = Infinity;
    let sum = 0;
    let hasEctopic = false;
    for (let i = a; i <= b; i++) {
      const winStart = Math.max(0, Math.min(Math.max(0, rr.length - 5), i - 2));
      const winEnd = Math.min(rr.length, winStart + 5);
      const localWin: number[] = [];
      for (let j = winStart; j < winEnd; j++) {
        if (j !== i) localWin.push(rr[j]);
      }
      const localMed = median(localWin);
      if (localMed > 0 && (rr[i] > 1.65 * localMed || rr[i] < 0.55 * localMed)) {
        hasEctopic = true;
        break;
      }
      if (i > a) durMs += rr[i];
      maxRr = Math.max(maxRr, rr[i]);
      minRr = Math.min(minRr, rr[i]);
      sum += rr[i];
    }
    if (hasEctopic) continue;
    const durationSec = durMs / 1000;
    if (durationSec < 2.5 || durationSec > 15) continue; // 4-24 breaths/min
    const ampMs = maxRr - minRr;
    const meanRrMs = sum / (b - a + 1);
    const ampBpm = minRr > 0 && maxRr > 0 ? 60000 / minRr - 60000 / maxRr : 0;
    if (ampBpm > 45) continue;
    cycles.push({
      startIdx: a,
      endIdx: b,
      amplitudeMs: ampMs,
      amplitudeBpm: ampBpm,
      meanRrMs,
      durationSec
    });
  }
  if (!cycles.length) return empty;

  const recent = cycles.slice(-6);
  const amplitudeMs = median(recent.map(c => c.amplitudeMs));
  const amplitudeBpm = median(recent.map(c => c.amplitudeBpm));
  const breathRateBpm = 60 / Math.max(0.1, median(recent.map(c => c.durationSec)));

  let couplingSlope: number | null = null;
  let couplingR2: number | null = null;
  if (cycles.length >= RSA_MIN_CYCLES_FOR_SLOPE) {
    const xs = cycles.map(c => c.amplitudeMs);
    const ys = cycles.map(c => c.meanRrMs);
    const n = xs.length;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (let i = 0; i < n; i++) {
      sxx += (xs[i] - mx) ** 2;
      sxy += (xs[i] - mx) * (ys[i] - my);
      syy += (ys[i] - my) ** 2;
    }
    if (sxx > 1e-6 && syy > 1e-6) {
      couplingSlope = sxy / sxx;
      couplingR2 = (sxy * sxy) / (sxx * syy);
    }
  }

  return { cycles, amplitudeMs, amplitudeBpm, breathRateBpm, couplingSlope, couplingR2 };
};

// ---------------------------------------------------------------------------
// Real-time beat-to-beat Vagal Brake detector (powers Wave Surfer gameplay)
// ---------------------------------------------------------------------------
export type BrakeQualityTier = 'STRONG' | 'CATCHING' | 'WARMING' | 'LIGHT';
export type RmssdTrend = 'RISING' | 'STEADY' | 'DIPPING';

export interface ExhaleTroughEvent {
  /** Index within the cleaned beats slice where the HR trough (RR local peak) occurred. */
  troughIdx: number;
  /** Peak HR at the start of this exhale (bpm). */
  peakHr: number;
  /** Lowest HR reached at the bottom of this exhale (bpm). */
  troughHr: number;
  /** Exhale HR drop (peakHr - troughHr, bpm). */
  dropBpm: number;
  /** Duration of the exhale drop phase (s). */
  exhaleDurationSec: number;
  /** Mean RR during the exhale drop (ms). */
  meanRrMs: number;
  /** Stable signature so React fires each newly completed exhale trough once. */
  signature: string;
}

export interface LiveBrakeState {
  /** True right now while heart rate is actively decelerating (exhale brake engaged). */
  isBraking: boolean;
  /** Instantaneous HR velocity (bpm/beat); negative = slowing down (braking). */
  hrSlopeBpm: number;
  /** Active HR drop from the most recent local crest (bpm). */
  activeDropBpm: number;
  /** Representative exhale brake drop (bpm) from recent completed breaths (or active drop). */
  brakeDropBpm: number;
  /** Normalized real-time braking intensity (0..1). */
  brakeIntensity: number;
  /** Wave smoothness (0..100): high when HR rises/falls in clean arcs with low beat-to-beat jitter. */
  smoothnessPct: number;
  /** Cadence alignment (0..100) vs target drill breath rate. */
  cadenceLockPct: number;
  /** Current HR (bpm). */
  currentHr: number;
  /** Plain-language tier (never hue-only). */
  tier: BrakeQualityTier;
  /** Human-readable status label. */
  tierLabel: string;
  /** Latest completed breath cycle metadata (peak-to-peak). */
  latestCycle: RsaCycle | null;
  /** Latest completed exhale trough (fires within 1-2 beats of the exhale bottom for instant feedback). */
  latestExhaleTrough: ExhaleTroughEvent | null;
  /** Short-term RMSSD trend comparing recent 20 beats vs prior 35 beats. */
  rmssdTrend: RmssdTrend;
  /** Relative percent change for RMSSD trend (null while warming up). */
  rmssdDeltaPct: number | null;
}

/**
 * Detects the most recent completed exhale trough (local maximum of RR = local minimum of HR)
 * within 1-2 beats of turnaround, eliminating the 3-5 second peak-to-peak scoring delay.
 */
export const detectLatestExhaleTrough = (
  rr: number[],
  totalBeatCount?: number
): ExhaleTroughEvent | null => {
  const n = rr.length;
  if (n < 8) return null;

  // 3-beat centered moving average to suppress single-beat ectopic/quantization jitter
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = rr[Math.max(0, i - 1)];
    const b = rr[i];
    const c = rr[Math.min(n - 1, i + 1)];
    s[i] = (a + b + c) / 3;
  }

  // Scan backwards from n - 2 (requires 1 beat confirming upward HR turnaround after the trough)
  let troughIdx = -1;
  const minScanIdx = Math.max(3, n - 22);
  for (let i = n - 2; i >= minScanIdx; i--) {
    if (s[i] >= s[i - 1] && s[i] > s[i + 1]) {
      troughIdx = i;
      break;
    }
  }
  if (troughIdx < 2) return null;

  // Walk back up to 16 beats before troughIdx to find the preceding inhale crest (RR minimum = HR peak)
  const searchStart = Math.max(0, troughIdx - 16);
  let crestIdx = troughIdx - 1;
  let minRr = rr[crestIdx];
  for (let i = troughIdx - 1; i >= searchStart; i--) {
    if (rr[i] <= minRr) {
      minRr = rr[i];
      crestIdx = i;
    }
    // Stop once we pass a clear prior RR trough and climb back toward an earlier exhale peak
    if (i < troughIdx - 3 && s[i] > s[crestIdx] + 22 && s[i] > s[i + 1]) {
      break;
    }
  }

  // Reject ectopic / missed-beat doubling spikes (> 1.65 * localMed or < 0.55 * localMed) inside the exhale arc
  let maxRr = rr[troughIdx];
  let durMs = 0;
  let rrSum = 0;
  for (let i = crestIdx; i <= troughIdx; i++) {
    const winStart = Math.max(0, Math.min(Math.max(0, n - 5), i - 2));
    const winEnd = Math.min(n, winStart + 5);
    const localWindow: number[] = [];
    for (let j = winStart; j < winEnd; j++) {
      if (j !== i) localWindow.push(rr[j]);
    }
    const localMed = median(localWindow);
    if (localMed > 0 && (rr[i] > 1.65 * localMed || rr[i] < 0.55 * localMed)) {
      return null;
    }
    if (rr[i] > maxRr) maxRr = rr[i];
    if (i > crestIdx) durMs += rr[i];
    rrSum += rr[i];
  }

  const exhaleDurationSec = durMs / 1000;
  if (exhaleDurationSec < 1.4 || exhaleDurationSec > 12) return null;

  const peakHr = minRr > 0 ? 60000 / minRr : 0;
  const troughHr = maxRr > 0 ? 60000 / maxRr : 0;
  const dropBpm = Math.max(0, peakHr - troughHr);
  if (dropBpm < 1.8 || dropBpm > 35) return null;

  const meanRrMs = rrSum / Math.max(1, troughIdx - crestIdx + 1);
  // Monotonic beat index prevents identical rhythmic breaths from colliding on signature
  const endIdx =
    typeof totalBeatCount === 'number' && totalBeatCount >= n
      ? totalBeatCount - n + troughIdx
      : troughIdx;
  const signature = `${endIdx}-${Math.round(minRr)}-${Math.round(maxRr)}-${Math.round(durMs / 50)}`;

  return {
    troughIdx,
    peakHr,
    troughHr,
    dropBpm,
    exhaleDurationSec,
    meanRrMs,
    signature
  };
};

export const computeLiveBrakeState = (
  rr: number[],
  rsa: RsaSummary,
  targetBreathBpm = 6.0,
  totalBeatCount?: number
): LiveBrakeState => {
  if (rr.length < 5) {
    return {
      isBraking: false,
      hrSlopeBpm: 0,
      activeDropBpm: 0,
      brakeDropBpm: 0,
      brakeIntensity: 0,
      smoothnessPct: 0,
      cadenceLockPct: 0,
      currentHr: rr.length ? 60000 / rr[rr.length - 1] : 0,
      tier: 'WARMING',
      tierLabel: 'Waiting for rhythm',
      latestCycle: null,
      latestExhaleTrough: null,
      rmssdTrend: 'STEADY',
      rmssdDeltaPct: null
    };
  }

  const tail = rr.slice(-24);
  const hr = tail.map(r => 60000 / r);
  const n = hr.length;
  const currentHr = hr[n - 1];

  // Smoothed 2-beat slope at the leading edge
  const recentAvg = (hr[n - 1] + hr[n - 2]) * 0.5;
  const prevAvg = (hr[n - 3] + hr[Math.max(0, n - 4)]) * 0.5;
  const hrSlopeBpm = recentAvg - prevAvg; // negative = slowing down = vagal brake engaged

  // Local peak HR over last ~10 beats to measure active exhale drop immediately
  const peakLookback = hr.slice(-10);
  const localPeakHr = Math.max(...peakLookback);
  const activeDropBpm = Math.max(0, localPeakHr - currentHr);

  // Active braking = HR currently decelerating or holding deep near a trough after a drop
  const isBraking = hrSlopeBpm < -0.35 || (activeDropBpm >= 3.5 && hrSlopeBpm <= 0.25);

  // Wave smoothness (ratio of net swing to jagged second-difference reversals)
  let turningJitter = 0;
  let totalStep = 0;
  for (let i = 1; i < n; i++) {
    const d1 = hr[i] - hr[i - 1];
    totalStep += Math.abs(d1);
    if (i >= 2) {
      const d0 = hr[i - 1] - hr[i - 2];
      // Opposite-sign tiny zigzags indicate jitter rather than smooth respiratory waves
      if (d0 * d1 < 0) turningJitter += Math.min(Math.abs(d0), Math.abs(d1));
    }
  }
  const jitterRatio = totalStep > 1e-3 ? turningJitter / totalStep : 1;
  const smoothnessPct = Math.round(Math.max(0, Math.min(100, (1 - jitterRatio * 1.45) * 100)));

  // Cadence lock against target breath rate
  const br = rsa.breathRateBpm;
  const cadenceLockPct =
    br > 0
      ? Math.round(Math.max(0, Math.min(100, 100 - Math.abs(br - targetBreathBpm) * 26)))
      : 0;

  const latestCycle = rsa.cycles.length ? rsa.cycles[rsa.cycles.length - 1] : null;
  const latestExhaleTrough = detectLatestExhaleTrough(rr, totalBeatCount);
  const brakeDropBpm = rsa.amplitudeBpm > 0 ? rsa.amplitudeBpm : latestExhaleTrough?.dropBpm ?? activeDropBpm;

  // Short-term RMSSD trend (recent 20 beats vs prior 35 beats)
  let rmssdTrend: RmssdTrend = 'STEADY';
  let rmssdDeltaPct: number | null = null;
  if (rr.length >= 42) {
    const recentRm = computeRmssd(rr.slice(-20));
    const priorRm = computeRmssd(rr.slice(-55, -20));
    if (priorRm > 2) {
      const pct = Math.round(((recentRm - priorRm) / priorRm) * 100);
      rmssdDeltaPct = pct;
      if (pct >= 8) rmssdTrend = 'RISING';
      else if (pct <= -8) rmssdTrend = 'DIPPING';
    }
  }

  // Normalized real-time braking intensity (0..1): 12+ bpm smooth drop approaches full torque
  const dropNorm = Math.min(1, Math.max(activeDropBpm, brakeDropBpm * 0.75) / 14);
  const slopeBoost = hrSlopeBpm < 0 ? Math.min(1, Math.abs(hrSlopeBpm) / 3.5) : 0;
  const brakeIntensity = Math.max(0, Math.min(1, isBraking ? dropNorm * 0.65 + slopeBoost * 0.35 : dropNorm * 0.3));

  let tier: BrakeQualityTier = 'LIGHT';
  let tierLabel = 'Light Brake';
  if (brakeDropBpm >= 11 && smoothnessPct >= 62) {
    tier = 'STRONG';
    tierLabel = 'Strong Brake';
  } else if (brakeDropBpm >= 6.5 || (isBraking && activeDropBpm >= 5)) {
    tier = 'CATCHING';
    tierLabel = 'Catching Wave';
  } else if (rr.length < 18) {
    tier = 'WARMING';
    tierLabel = 'Warming Up';
  }

  return {
    isBraking,
    hrSlopeBpm,
    activeDropBpm,
    brakeDropBpm,
    brakeIntensity,
    smoothnessPct,
    cadenceLockPct,
    currentHr,
    tier,
    tierLabel,
    latestCycle,
    latestExhaleTrough,
    rmssdTrend,
    rmssdDeltaPct
  };
};

// ---------------------------------------------------------------------------
// Lightweight RSA-band coherence (peak-band power share, 64 s window, 4 Hz)
// ---------------------------------------------------------------------------
export interface CoherenceResult {
  coherencePct: number;
  peakHz: number;
}

export const computeCoherence = (rr: number[], windowSec = 64): CoherenceResult | null => {
  if (rr.length < 10) return null;
  const t: number[] = [];
  let acc = 0;
  for (const r of rr) {
    acc += r / 1000;
    t.push(acc);
  }
  if (acc < windowSec) return null;
  const fs = 4;
  const t0 = acc - windowSec;
  const N = windowSec * fs;
  const x = new Float64Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const ti = t0 + i / fs;
    while (j < t.length - 2 && t[j + 1] < ti) j++;
    const span = t[j + 1] - t[j] || 1;
    const f = Math.min(1, Math.max(0, (ti - t[j]) / span));
    x[i] = rr[j] + (rr[j + 1] - rr[j]) * f;
  }
  // Linear detrend + Hann window
  const mi = (N - 1) / 2;
  let mx = 0;
  for (let i = 0; i < N; i++) mx += x[i];
  mx /= N;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < N; i++) {
    sxy += (i - mi) * (x[i] - mx);
    sxx += (i - mi) ** 2;
  }
  const slope = sxy / sxx;
  for (let i = 0; i < N; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    x[i] = (x[i] - mx - slope * (i - mi)) * w;
  }
  const step = 0.005;
  const freqs: number[] = [];
  const power: number[] = [];
  for (let f = 0.005; f <= 0.4; f += step) {
    let re = 0;
    let im = 0;
    const w = (2 * Math.PI * f) / fs;
    for (let i = 0; i < N; i++) {
      re += x[i] * Math.cos(w * i);
      im -= x[i] * Math.sin(w * i);
    }
    freqs.push(f);
    power.push(re * re + im * im);
  }
  const total = power.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let peakI = -1;
  for (let i = 0; i < freqs.length; i++) {
    if (freqs[i] < 0.04 || freqs[i] > 0.26) continue;
    if (peakI < 0 || power[i] > power[peakI]) peakI = i;
  }
  if (peakI < 0) return null;
  const pf = freqs[peakI];
  let peakPow = 0;
  for (let i = 0; i < freqs.length; i++) if (Math.abs(freqs[i] - pf) <= 0.015) peakPow += power[i];
  return { coherencePct: Math.min(100, (peakPow / total) * 100), peakHz: pf };
};

export const computeRmssd = (rr: number[]): number => computeArtifactSafeRmssd(rr);
