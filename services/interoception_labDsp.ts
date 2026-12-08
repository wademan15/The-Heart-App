/**
 * Pure DSP, Signal Detection Theory (SDT), Respiratory Exhale-Gating, SQI,
 * Hardware-Only Persistence Guards, and Trend-Cache helpers for Interoception & HEP Lab.
 *
 * Zero DOM / React / WebAudio dependencies so every critical invariant is unit-testable.
 */
import type { ArxRespSplitMetrics, BreathPhase, SanitizerReport } from '../types';

export type InteroTab = 'SCHANDRY' | 'WHITEHEAD';
export type SchandryPhase = 'IDLE' | 'PREP' | 'COUNTING' | 'INPUT';
export type WhiteheadPhase = 'IDLE' | 'LISTENING' | 'JUDGING';
export type RespPhaseKind = 'INHALE' | 'EXHALE' | 'OTHER';
export type BreathSourceKind = 'PACER' | 'ARX_ACC' | 'NONE';
export type TrialOrigin = 'HARDWARE' | 'DEMO' | 'SQI_UNSAVED';

export interface SchandryTrial {
  id: number;
  durationSec: number;
  actualBeats: number;
  countedBeats: number;
  accuracy: number; // 0..1
  biasBeats: number; // counted - actual (negative = undercounted)
  meanCoherence: number;
  timestamp: number;
  exhaleGated?: boolean;
  exhaleBeatRatio?: number;
  origin?: TrialOrigin;
  isDemo?: boolean;
  sqiFlagged?: boolean;
}

export interface WhiteheadTrial {
  id: number;
  condition: 'SYNC_200' | 'DELAY_500';
  response: 'SYNC_200' | 'DELAY_500';
  correct: boolean;
  delayMs: number;
  meanCoherence: number;
  timestamp: number;
  exhaleGated?: boolean;
  respPhase?: RespPhaseKind;
  origin?: TrialOrigin;
  isDemo?: boolean;
  sqiFlagged?: boolean;
}

export interface RrAdditionResult {
  added: number;
  reset: boolean;
}

/**
 * Counts exact newly appended RR beats between successive snapshots of `rrIntervals`,
 * handling empty-buffer resets, stream restarts, growing arrays, and fixed-capacity
 * sliding ring buffers (including constant-RR simulator intervals).
 */
export function countNewRrAdditions(
  prevTail: readonly number[],
  prevLen: number,
  curr: readonly number[],
  elapsedMs: number
): RrAdditionResult {
  const n = curr.length;
  if (n === 0) {
    return { added: 0, reset: prevLen > 0 || prevTail.length > 0 };
  }
  if (prevTail.length === 0) {
    return { added: 0, reset: false };
  }
  if (n > prevLen) {
    return { added: Math.min(8, n - prevLen), reset: false };
  }
  if (n < prevLen) {
    // Buffer was reset or re-initialized to a shorter stream
    return { added: 0, reset: true };
  }

  // Fixed-capacity sliding window (n === prevLen): detect shift k in 1..6 by tail overlap
  const tLen = prevTail.length;
  const maxShift = Math.min(6, tLen - 2, n - 2);
  let allIdentical = true;
  const lastVal = curr[n - 1];
  for (let i = Math.max(0, n - 8); i < n; i++) {
    if (Math.abs(curr[i] - lastVal) > 0.05) {
      allIdentical = false;
      break;
    }
  }
  if (allIdentical && lastVal >= 280 && lastVal <= 2200) {
    const est =
      elapsedMs >= lastVal * 0.5 ? Math.min(6, Math.max(1, Math.round(elapsedMs / lastVal))) : 0;
    return { added: est, reset: false };
  }

  for (let k = 1; k <= maxShift; k++) {
    const overlap = Math.min(10, tLen - k, n - k);
    if (overlap < 3) continue;
    let matched = true;
    for (let j = 0; j < overlap; j++) {
      const a = prevTail[tLen - overlap + j];
      const b = curr[n - k - overlap + j];
      if (Math.abs(a - b) > 0.05) {
        matched = false;
        break;
      }
    }
    if (matched) return { added: k, reset: false };
  }

  // Exact match with zero shift -> duplicate snapshot
  const exactOverlap = Math.min(8, tLen, n);
  if (exactOverlap >= 3) {
    let identical = true;
    for (let j = 0; j < exactOverlap; j++) {
      if (Math.abs(prevTail[tLen - exactOverlap + j] - curr[n - exactOverlap + j]) > 0.05) {
        identical = false;
        break;
      }
    }
    if (identical) return { added: 0, reset: false };
  }

  return { added: 0, reset: false };
}

/**
 * Acklam rational approximation of the inverse standard normal CDF (probit).
 * Max absolute error < 1.15e-9 across (0, 1). Used for exact Signal Detection Theory d' and c.
 */
export function inverseNormalCdf(p: number): number {
  const clamped = Math.max(1e-7, Math.min(1 - 1e-7, p));
  const a1 = -3.969683028665376e1;
  const a2 = 2.209460984245205e2;
  const a3 = -2.759285104469687e2;
  const a4 = 1.38357751867269e2;
  const a5 = -3.066479806614716e1;
  const a6 = 2.506628277459239;

  const b1 = -5.447609879822406e1;
  const b2 = 1.615858368580409e2;
  const b3 = -1.556989798598866e2;
  const b4 = 6.680131188771972e1;
  const b5 = -1.328068155288572e1;

  const c1 = -7.784894002430293e-3;
  const c2 = -3.223964580411365e-1;
  const c3 = -2.400758277161838;
  const c4 = -2.549732539343734;
  const c5 = 4.374664141464968;
  const c6 = 2.938163982698783;

  const d1 = 7.784695709041462e-3;
  const d2 = 3.224671290700398e-1;
  const d3 = 2.445134137142996;
  const d4 = 3.754408661907416;

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) /
      (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
    ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
  );
}

/** Abramowitz & Stegun 7.1.26 standard normal CDF approximation (max error < 1.5e-7). */
export function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

export function computeSchandryAccuracy(
  actualBeats: number,
  countedBeats: number
): { accuracy: number; biasBeats: number } {
  const actual = Math.max(1, Math.round(actualBeats));
  const counted = Math.max(0, Math.round(countedBeats));
  const rawAcc = 1 - Math.abs(actual - counted) / actual;
  const accuracy = +Math.max(0, Math.min(1, rawAcc)).toFixed(3);
  return {
    accuracy,
    biasBeats: counted - actual
  };
}

export interface SchandrySummary {
  count: number;
  meanAccPct: number | null;
  meanBiasBeats: number | null;
  bestAccPct: number | null;
}

export function summarizeSchandryTrials(trials: readonly SchandryTrial[]): SchandrySummary {
  if (trials.length === 0) {
    return { count: 0, meanAccPct: null, meanBiasBeats: null, bestAccPct: null };
  }
  let accSum = 0;
  let biasSum = 0;
  let best = 0;
  for (let i = 0; i < trials.length; i++) {
    accSum += trials[i].accuracy;
    biasSum += trials[i].biasBeats;
    if (trials[i].accuracy > best) best = trials[i].accuracy;
  }
  return {
    count: trials.length,
    meanAccPct: Math.round((accSum / trials.length) * 100),
    meanBiasBeats: +(biasSum / trials.length).toFixed(1),
    bestAccPct: Math.round(best * 100)
  };
}

export interface WhiteheadSdtStats {
  dPrime: number;
  criterionC: number;
  hitRate: number;
  falseAlarmRate: number;
  accuracyPct: number;
  correctCount: number;
  totalCount: number;
  syncCount: number;
  delayCount: number;
  aboveChanceZ: number;
  aboveChanceP: number;
}

/**
 * Computes textbook Signal Detection Theory d' and criterion c with Hautus (1995)
 * log-linear 0.5 / +1 correction for finite samples, plus continuity-corrected
 * one-sided binomial z-test against 50% chance.
 */
export function computeWhiteheadSdt(trials: readonly WhiteheadTrial[]): WhiteheadSdtStats | null {
  if (trials.length < 4) return null;
  let syncCount = 0;
  let delayCount = 0;
  let hits = 0;
  let falseAlarms = 0;
  let correctCount = 0;

  for (let i = 0; i < trials.length; i++) {
    const t = trials[i];
    if (t.correct) correctCount += 1;
    if (t.condition === 'SYNC_200') {
      syncCount += 1;
      if (t.response === 'SYNC_200') hits += 1;
    } else {
      delayCount += 1;
      if (t.response === 'SYNC_200') falseAlarms += 1;
    }
  }

  if (syncCount === 0 || delayCount === 0) return null;

  const hitRate = (hits + 0.5) / (syncCount + 1);
  const falseAlarmRate = (falseAlarms + 0.5) / (delayCount + 1);
  const zH = inverseNormalCdf(hitRate);
  const zFA = inverseNormalCdf(falseAlarmRate);
  const dPrime = +(zH - zFA).toFixed(2);
  const criterionC = +(-0.5 * (zH + zFA)).toFixed(2);

  // One-sided continuity-corrected binomial test vs p0 = 0.5
  const n = trials.length;
  const sd = Math.sqrt(n * 0.25);
  const aboveChanceZ = sd > 0 ? +((correctCount - 0.5 - n * 0.5) / sd).toFixed(2) : 0;
  const aboveChanceP = +(1 - normalCdf(aboveChanceZ)).toFixed(4);

  return {
    dPrime,
    criterionC,
    hitRate: +hitRate.toFixed(3),
    falseAlarmRate: +falseAlarmRate.toFixed(3),
    accuracyPct: Math.round((correctCount / n) * 100),
    correctCount,
    totalCount: n,
    syncCount,
    delayCount,
    aboveChanceZ,
    aboveChanceP
  };
}

export interface WhiteheadDelayPlan {
  syncDelayMs: number;
  delayedMs: number;
  isHighHrClamped: boolean;
  isOverlapRisk: boolean;
  rrMs: number;
}

/**
 * Computes physiological Whitehead systolic (R+200 ms) vs diastolic (R+500 ms) delays,
 * clamping diastole safely below the next R-peak when HR is elevated (>92 BPM) and
 * flagging overlap risk when HR > 115 BPM (RR < 520 ms).
 */
export function computeWhiteheadDelayPlan(bpm: number): WhiteheadDelayPlan {
  const rrMs = bpm > 35 && Number.isFinite(bpm) ? 60000 / bpm : 920;
  if (rrMs >= 650) {
    return {
      syncDelayMs: 200,
      delayedMs: 500,
      isHighHrClamped: false,
      isOverlapRisk: false,
      rrMs
    };
  }
  const maxSafeBeforeNextR = Math.max(290, Math.round(rrMs * 0.72));
  const midDiastole = Math.round(rrMs * 0.55);
  const delayedMs = Math.min(maxSafeBeforeNextR, Math.max(320, midDiastole));
  return {
    syncDelayMs: 200,
    delayedMs,
    isHighHrClamped: true,
    isOverlapRisk: rrMs < 520 || delayedMs - 200 < 120,
    rrMs
  };
}

export interface RespiratoryGateInput {
  exhaleGatedEnabled: boolean;
  dockedBreath?: { isRunning: boolean; phaseLabel: string } | null;
  isPacerRunning?: boolean;
  pacerPhase?: BreathPhase | null;
  arxRespSplit?: Pick<ArxRespSplitMetrics, 'ready' | 'gatingWindow'> | null;
}

export interface RespiratoryGateEvaluation {
  hasBreathSource: boolean;
  breathSourceKind: BreathSourceKind;
  respPhase: RespPhaseKind;
  isExhaleWindow: boolean;
  /** True if a trial is permitted to start under current gating settings. */
  canStartTrial: boolean;
  /** True if an individual trial onset or Whitehead tone is allowed to fire on this beat. */
  canFireNow: boolean;
  blockReason: 'NONE' | 'NO_BREATH_SOURCE' | 'AWAITING_EXHALE';
}

/**
 * Authoritative Exhale-Gated HEP gate evaluator (PMC11016802).
 * When `exhaleGatedEnabled` is true:
 * - Requires an active linked Breath Pacer or ready Polar ACC / ARX respiratory source to start.
 * - Strictly blocks trial onset and Whitehead tone firing whenever not in Exhale (or if the breath source drops).
 */
export function evaluateRespiratoryGate(input: RespiratoryGateInput): RespiratoryGateEvaluation {
  const { exhaleGatedEnabled, dockedBreath, isPacerRunning, pacerPhase, arxRespSplit } = input;

  let breathSourceKind: BreathSourceKind = 'NONE';
  let respPhase: RespPhaseKind = 'OTHER';

  if (dockedBreath?.isRunning) {
    breathSourceKind = 'PACER';
    if (/exhale/i.test(dockedBreath.phaseLabel)) {
      respPhase = 'EXHALE';
    } else if (/inhale/i.test(dockedBreath.phaseLabel)) {
      respPhase = 'INHALE';
    } else {
      respPhase = 'OTHER';
    }
  } else if (isPacerRunning && pacerPhase) {
    breathSourceKind = 'PACER';
    if (pacerPhase === 'Exhale') {
      respPhase = 'EXHALE';
    } else if (pacerPhase === 'Inhale') {
      respPhase = 'INHALE';
    } else {
      respPhase = 'OTHER';
    }
  } else if (arxRespSplit?.ready) {
    breathSourceKind = 'ARX_ACC';
    if (arxRespSplit.gatingWindow === 'EARLY_EXPIRATION_PEAK') {
      respPhase = 'EXHALE';
    } else if (arxRespSplit.gatingWindow === 'INSPIRATION_GATED') {
      respPhase = 'INHALE';
    } else {
      respPhase = 'OTHER';
    }
  }

  const hasBreathSource = breathSourceKind !== 'NONE';
  const isExhaleWindow = hasBreathSource && respPhase === 'EXHALE';

  if (!exhaleGatedEnabled) {
    return {
      hasBreathSource,
      breathSourceKind,
      respPhase,
      isExhaleWindow,
      canStartTrial: true,
      canFireNow: true,
      blockReason: 'NONE'
    };
  }

  if (!hasBreathSource) {
    return {
      hasBreathSource: false,
      breathSourceKind: 'NONE',
      respPhase: 'OTHER',
      isExhaleWindow: false,
      canStartTrial: false,
      canFireNow: false,
      blockReason: 'NO_BREATH_SOURCE'
    };
  }

  return {
    hasBreathSource: true,
    breathSourceKind,
    respPhase,
    isExhaleWindow,
    canStartTrial: true,
    canFireNow: isExhaleWindow,
    blockReason: isExhaleWindow ? 'NONE' : 'AWAITING_EXHALE'
  };
}

export interface InteroSqiInput {
  epochRejected?: boolean;
  artifactRate?: number;
  sanitizerReport?: Pick<SanitizerReport, 'epochRejected' | 'validEpochPct'> | null;
}

export interface InteroSqiStatus {
  isDegraded: boolean;
  epochRejected: boolean;
  effectiveArtifactRate: number;
  artifactPct: number;
}

export const INTERO_MAX_CLEAN_ARTIFACT_RATE = 0.2;

export function evaluateInteroSqi(input: InteroSqiInput): InteroSqiStatus {
  const repRejected = Boolean(input.sanitizerReport?.epochRejected);
  const epochRejected = Boolean(input.epochRejected || repRejected);

  let effectiveArtifactRate = 0;
  if (typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)) {
    effectiveArtifactRate = Math.max(0, Math.min(1, input.artifactRate));
  } else if (
    input.sanitizerReport &&
    typeof input.sanitizerReport.validEpochPct === 'number' &&
    Number.isFinite(input.sanitizerReport.validEpochPct)
  ) {
    effectiveArtifactRate = Math.max(0, Math.min(1, 1 - input.sanitizerReport.validEpochPct / 100));
  }

  const isDegraded = epochRejected || effectiveArtifactRate > INTERO_MAX_CLEAN_ARTIFACT_RATE;
  return {
    isDegraded,
    epochRejected,
    effectiveArtifactRate,
    artifactPct: Math.round(effectiveArtifactRate * 100)
  };
}

export interface InteroPersistenceInput {
  isSimulating: boolean;
  isConnected?: boolean;
  hasLiveSignal: boolean;
  sqiDegraded: boolean;
}

export interface InteroPersistenceGuard {
  allowed: boolean;
  reason: 'OK' | 'SIMULATING' | 'DISCONNECTED' | 'NO_SIGNAL' | 'NOISY_SQI';
}

/**
 * Strict real-hardware-only persistence guard.
 * Blocks localStorage writes during simulation, hardware disconnect, missing signal, or SQI degradation.
 */
export function evaluateInteroPersistenceGuard(
  input: InteroPersistenceInput
): InteroPersistenceGuard {
  if (input.isSimulating) return { allowed: false, reason: 'SIMULATING' };
  if (input.isConnected === false) return { allowed: false, reason: 'DISCONNECTED' };
  if (!input.hasLiveSignal) return { allowed: false, reason: 'NO_SIGNAL' };
  if (input.sqiDegraded) return { allowed: false, reason: 'NOISY_SQI' };
  return { allowed: true, reason: 'OK' };
}

/**
 * Filters a trial list down to strictly persistable real-hardware clean trials,
 * guaranteeing that demo or SQI-contaminated trials can NEVER leak into localStorage
 * even if a real hardware trial is later recorded in the same session.
 */
export function filterPersistableTrials<
  T extends { isDemo?: boolean; sqiFlagged?: boolean; origin?: TrialOrigin }
>(trials: readonly T[]): T[] {
  return trials.filter(
    t => !t.isDemo && !t.sqiFlagged && (t.origin === undefined || t.origin === 'HARDWARE')
  );
}

export interface ExhaleInhaleComparison {
  exhaleSchAcc: number | null;
  inhaleSchAcc: number | null;
  exhaleWhAcc: number | null;
  inhaleWhAcc: number | null;
  exhaleCount: number;
  inhaleCount: number;
  exhaleAdvantageSch: number | null;
  exhaleAdvantageWh: number | null;
}

export function computeExhaleVsInhaleComparison(
  schandryTrials: readonly SchandryTrial[],
  whiteheadTrials: readonly WhiteheadTrial[]
): ExhaleInhaleComparison {
  const exhaleSch = schandryTrials.filter(t => t.exhaleGated || (t.exhaleBeatRatio ?? 0) >= 0.55);
  const inhaleSch = schandryTrials.filter(
    t => !t.exhaleGated && t.exhaleBeatRatio !== undefined && t.exhaleBeatRatio < 0.45
  );
  const exhaleWh = whiteheadTrials.filter(t => t.respPhase === 'EXHALE' || t.exhaleGated);
  const inhaleWh = whiteheadTrials.filter(t => t.respPhase === 'INHALE' && !t.exhaleGated);

  const exhaleSchAcc =
    exhaleSch.length > 0
      ? Math.round((exhaleSch.reduce((a, t) => a + t.accuracy, 0) / exhaleSch.length) * 100)
      : null;
  const inhaleSchAcc =
    inhaleSch.length > 0
      ? Math.round((inhaleSch.reduce((a, t) => a + t.accuracy, 0) / inhaleSch.length) * 100)
      : null;
  const exhaleWhAcc =
    exhaleWh.length > 0
      ? Math.round((exhaleWh.filter(t => t.correct).length / exhaleWh.length) * 100)
      : null;
  const inhaleWhAcc =
    inhaleWh.length > 0
      ? Math.round((inhaleWh.filter(t => t.correct).length / inhaleWh.length) * 100)
      : null;

  return {
    exhaleSchAcc,
    inhaleSchAcc,
    exhaleWhAcc,
    inhaleWhAcc,
    exhaleCount: exhaleSch.length + exhaleWh.length,
    inhaleCount: inhaleSch.length + inhaleWh.length,
    exhaleAdvantageSch:
      exhaleSchAcc !== null && inhaleSchAcc !== null ? exhaleSchAcc - inhaleSchAcc : null,
    exhaleAdvantageWh:
      exhaleWhAcc !== null && inhaleWhAcc !== null ? exhaleWhAcc - inhaleWhAcc : null
  };
}

export interface MaiaScores {
  noticing: number;
  attention: number;
  trusting: number;
}

export interface MaiaCalibrationSummary {
  sensibilityPct: number;
  empiricalIaccPct: number | null;
  gapPct: number | null;
  alignment: 'UNSCORED' | 'CALIBRATED' | 'OVERCONFIDENT' | 'UNDERESTIMATED';
}

export function computeMaiaCalibration(
  maia: MaiaScores,
  schandryTrials: readonly SchandryTrial[]
): MaiaCalibrationSummary {
  const sum =
    Math.max(1, Math.min(5, maia.noticing)) +
    Math.max(1, Math.min(5, maia.attention)) +
    Math.max(1, Math.min(5, maia.trusting));
  const sensibilityPct = Math.round((sum / 15) * 100);
  const summary = summarizeSchandryTrials(schandryTrials);
  if (summary.meanAccPct === null) {
    return {
      sensibilityPct,
      empiricalIaccPct: null,
      gapPct: null,
      alignment: 'UNSCORED'
    };
  }
  const gapPct = sensibilityPct - summary.meanAccPct;
  const alignment =
    Math.abs(gapPct) <= 12
      ? 'CALIBRATED'
      : gapPct > 12
        ? 'OVERCONFIDENT'
        : 'UNDERESTIMATED';
  return {
    sensibilityPct,
    empiricalIaccPct: summary.meanAccPct,
    gapPct,
    alignment
  };
}

export interface TrialTrendPoint {
  index: number;
  valuePct: number; // 0..100
  exhaleGated: boolean;
  isDemo: boolean;
  sqiFlagged: boolean;
}

/**
 * Builds chronological trial performance points (oldest -> newest) outside the 60 fps canvas loop:
 * - SCHANDRY: per-trial IAcc (%)
 * - WHITEHEAD: cumulative / 5-trial rolling accuracy (%) so discrimination progression is smooth & readable
 */
export function buildTrialTrendPoints(
  schandryTrials: readonly SchandryTrial[],
  whiteheadTrials: readonly WhiteheadTrial[],
  tab: InteroTab
): TrialTrendPoint[] {
  if (tab === 'SCHANDRY') {
    const chrono = schandryTrials.slice().reverse();
    return chrono.map((t, idx) => ({
      index: idx + 1,
      valuePct: Math.max(0, Math.min(100, Math.round(t.accuracy * 100))),
      exhaleGated: Boolean(t.exhaleGated),
      isDemo: Boolean(t.isDemo),
      sqiFlagged: Boolean(t.sqiFlagged)
    }));
  }
  const chrono = whiteheadTrials.slice().reverse();
  const win = 5;
  return chrono.map((t, idx) => {
    const start = Math.max(0, idx - win + 1);
    let hits = 0;
    for (let j = start; j <= idx; j++) {
      if (chrono[j].correct) hits += 1;
    }
    const count = idx - start + 1;
    return {
      index: idx + 1,
      valuePct: Math.round((hits / count) * 100),
      exhaleGated: Boolean(t.exhaleGated),
      isDemo: Boolean(t.isDemo),
      sqiFlagged: Boolean(t.sqiFlagged)
    };
  });
}

export interface WhiteheadScheduleResult {
  fireInMs: number;
  predictedNextBeat: boolean;
  skippedUnsteady: boolean;
}

/**
 * Compensate BLE/processing latency when scheduling Whitehead R+200 ms vs R+500 ms tones:
 * subtracts elapsed (nowHostMs - rPeakHostMs), or predicts next steady R-peak if already past window.
 */
export function computeCompensatedWhiteheadSchedule(
  targetDelayMs: number,
  rPeakHostMs: number,
  nowHostMs: number,
  recentRrsMs?: readonly number[]
): WhiteheadScheduleResult {
  const safeTarget = Number.isFinite(targetDelayMs) ? Math.max(50, targetDelayMs) : 200;
  const elapsedMs =
    Number.isFinite(rPeakHostMs) && rPeakHostMs > 0 && Number.isFinite(nowHostMs)
      ? Math.max(0, nowHostMs - rPeakHostMs)
      : 0;
  const remaining = safeTarget - elapsedMs;
  if (remaining >= 10) {
    return {
      fireInMs: Math.round(remaining),
      predictedNextBeat: false,
      skippedUnsteady: false
    };
  }

  // Late arrival: predict next R-peak only when recent rhythm is steady (MAD/med < 0.14)
  const valid: number[] = [];
  if (recentRrsMs) {
    const tail = recentRrsMs.slice(-8);
    for (let i = 0; i < tail.length; i++) {
      const r = tail[i];
      if (Number.isFinite(r) && r >= 280 && r <= 2200) valid.push(r);
    }
  }
  if (valid.length >= 3) {
    const sorted = [...valid].sort((a, b) => a - b);
    const m = sorted.length >> 1;
    const med = sorted.length % 2 ? sorted[m] : 0.5 * (sorted[m - 1] + sorted[m]);
    const devs = valid.map(v => Math.abs(v - med)).sort((a, b) => a - b);
    const dm = devs.length >> 1;
    const mad = (devs.length % 2 ? devs[dm] : 0.5 * (devs[dm - 1] + devs[dm])) * 1.4826;
    if (mad / Math.max(300, med) < 0.14) {
      const expectedRr = 0.65 * med + 0.35 * valid[valid.length - 1];
      let nextR = rPeakHostMs + expectedRr;
      let steps = 0;
      while (nextR + safeTarget - nowHostMs < 12 && steps < 3) {
        nextR += expectedRr;
        steps++;
      }
      return {
        fireInMs: Math.max(12, Math.round(nextR + safeTarget - nowHostMs)),
        predictedNextBeat: true,
        skippedUnsteady: false
      };
    }
  }

  return {
    fireInMs: 0,
    predictedNextBeat: false,
    skippedUnsteady: true
  };
}
