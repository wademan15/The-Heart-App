/**
 * Pure DSP, Fiducial Refinement, Dual-Stream Availability Gating, SQI Protection,
 * Provenance Rules, and Real-Hardware-Only Persistence for the Spark-Thud (PEP) Module.
 *
 * Strictly zero React/DOM dependencies so every biophysical invariant, SQI guardrail,
 * and localStorage hardware-only rule can be verified directly under Node unit tests.
 */

import type { DiagnosticsMetrics } from '../types';
import type { EnsembleResult, PepBaseline, TrendPoint } from '../components/modules/spark/sparkPepEngine';
import type { MetricProvenance } from '../components/shared/DualLensCard';
import { averagedBeatStandardError, standsOut } from './beatAverage.ts';

// ---- Canonical Grid & Threshold Constants ---------------------------------
export const SPARK_EPOCH_PRE_MS = 120;
export const SPARK_EPOCH_POST_MS = 420;
export const SPARK_GRID_MS = 2;
export const SPARK_EPOCH_LEN = Math.round((SPARK_EPOCH_PRE_MS + SPARK_EPOCH_POST_MS) / SPARK_GRID_MS) + 1; // 271
export const SPARK_R_INDEX = Math.round(SPARK_EPOCH_PRE_MS / SPARK_GRID_MS); // 60

export const SPARK_MIN_BEATS = 3;
export const SPARK_MIN_QUALITY = 35;
export const SPARK_LOW_QUALITY_HINT = 55;
export const SPARK_CALIBRATION_MIN_QUALITY = 50;
export const SPARK_CALIBRATION_MIN_SAMPLES = 8;
export const SPARK_STALE_MS = 5000;
export const SPARK_STREAM_FRESH_MS = 3000;
export const SPARK_ARTIFACT_LIMIT = 0.20;
export const SPARK_BEAT_REJECT_WINDOW = 20;
export const SPARK_MIN_PEP_MS = 35;
export const SPARK_MAX_PEP_MS = 260;
/** Minimum physical SCG AO peak amplitude (G) after 5-35 Hz bandpass to reject flat/zero streams. */
export const SPARK_MIN_SCG_AMP_G = 0.0005;
/** Constant positive offset (ms) applied to Polar H10 crystal hwT so timestamps are strictly > 0. */
export const SPARK_HW_TIME_BIAS_MS = 1_000_000;
/** Preserved localStorage key for backwards compatibility with existing user resting baselines. */
export const SPARK_BASELINE_STORAGE_KEY = 'heart.spark.pepBaseline.v1';

export type SparkSourceMode =
  | 'POLAR_H10_DUAL'
  | 'SIMULATOR_DUAL'
  | 'ECG_ONLY'
  | 'ACC_ONLY'
  | 'BLE_HRM_RR_ONLY'
  | 'DISCONNECTED';

export type SparkPhase =
  | 'UNAVAILABLE'
  | 'WARMUP'
  | 'SQI_GATED'
  | 'STALE'
  | 'TRACKING';

export type SparkSqiReason =
  | 'EPOCH_REJECTED'
  | 'RR_ARTIFACT_RATE'
  | 'BEAT_REJECTION'
  | 'LOW_ENSEMBLE_QUALITY'
  | null;

export type SparkDriveKey = 'NONE' | 'UP' | 'REST' | 'DEEP';

export type SparkProvenanceKind = 'DIRECT_PEP' | 'ESTIMATOR_MODEL' | 'EXPLORATORY';

export type SparkBaselineSaveReason =
  | 'OK'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'NO_DUAL_HARDWARE'
  | 'SQI_GATED'
  | 'STALE'
  | 'INVALID_BASELINE'
  | 'STORAGE_UNAVAILABLE';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface SparkRawEcgSample {
  i: number;
  v: number;
  hwT?: number;
}

export interface SparkRawAccSample {
  t: number;
  x: number;
  y: number;
  z: number;
  hwT?: number;
}

export interface SparkAlignedBatch {
  ecg: { i: number; v: number }[];
  acc: { t: number; x: number; y: number; z: number }[];
  hwClockLocked: boolean;
  timelineKey: 'HW_CRYSTAL' | 'HOST_EPOCH';
}

export interface SparkGateInput {
  diagnostics?: DiagnosticsMetrics;
  isConnected?: boolean;
  isSimulating?: boolean;
  ecgFlowing: boolean;
  accFlowing: boolean;
  hwClockLocked?: boolean;
  ensemble: EnsembleResult | null;
  epochRejected?: boolean;
  artifactRate?: number;
  wallNowMs: number;
  isFrozen?: boolean;
}

export interface SparkGateState {
  sourceMode: SparkSourceMode;
  hasBothRawStreams: boolean;
  isSimulating: boolean;
  isConnected: boolean;
  isRealHardware: boolean;
  hwClockLocked: boolean;
  deviceName: string;
  ecgSampleRateHz: number;
  accSampleRateHz: number;
  phase: SparkPhase;
  sqiGated: boolean;
  sqiReason: SparkSqiReason;
  rrArtifactRate: number;
  beatRejectRate: number;
  effectiveArtifactRate: number;
  isStale: boolean;
  /** Strictly true ONLY when beat-locked ECG+SCG ensemble measures valid PEP cleanly (never a fallback). */
  pepAvailable: boolean;
  pepMs: number | null;
  rAoMs: number | null;
  qOnsetMs: number | null;
  meanRrMs: number;
  pepRrPct: number | null;
  quality: number;
  beatsUsed: number;
  rejectedRecent: number;
  warmupBeats: number;
  warmupPct: number;
  canCalibrate: boolean;
  canPersistHardware: boolean;
  canLogToMemory: boolean;
}

export interface WeisslerContractility {
  hrBpm: number;
  lvetEstMs: number | null;
  pepLvetRatio: number | null;
  state: 'HIGH_CONTRACTILITY' | 'NORMAL' | 'PROLONGED' | 'UNAVAILABLE';
}

export interface SparkBaselineSaveResult {
  persisted: boolean;
  reason: SparkBaselineSaveReason;
  baseline: PepBaseline | null;
}

// ---- Math & Signal Utilities ----------------------------------------------

export function safeNum(n: number | undefined | null, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

export function medianOf(arr: readonly number[]): number {
  const clean: number[] = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (Number.isFinite(v)) clean.push(v);
  }
  if (clean.length === 0) return 0;
  clean.sort((a, b) => a - b);
  const mid = clean.length >> 1;
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) * 0.5;
}

function pearsonWindow(a: Float32Array, b: Float32Array, from: number, to: number): number {
  const end = Math.min(a.length, b.length, to);
  const start = Math.max(0, from);
  const n = end - start;
  if (n < 4) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = start; i < end; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = start; i < end; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  const den = Math.sqrt(da * db);
  return den > 1e-12 ? num / den : 0;
}

/**
 * Zero-phase forward-backward 2nd-order Butterworth bandpass (5-35 Hz on 500 Hz SCG epoch).
 * Uses odd-symmetric reflection padding and exact transposed-Direct-Form-II DC steady-state
 * initialization (matching scipy.signal.filtfilt) so residual DC/respiratory tilt never
 * injects edge step-response ringing into the pre-R noise window.
 * Replaces any non-finite input samples with 0 so biquad state can never poison to NaN.
 */
export function zeroPhaseScgBandpass(src: Float32Array, fsHz = 500): Float32Array {
  const n = src.length;
  const clean = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(src[i]) ? src[i] : 0;
    clean[i] = v;
    mean += v;
  }
  if (n < 8 || !(fsHz > 80)) return clean;
  mean /= n;
  for (let i = 0; i < n; i++) clean[i] -= mean;

  const padLen = Math.min(n - 1, Math.max(12, Math.round(fsHz * 0.15)));
  const totalLen = n + padLen * 2;

  const applyBiquadSteady = (
    input: Float32Array,
    b0: number,
    b1: number,
    b2: number,
    a1: number,
    a2: number
  ): Float32Array => {
    const len = input.length;
    const out = new Float32Array(len);
    const x0 = input[0];
    const dcDen = 1 + a1 + a2;
    const y0 = Math.abs(dcDen) > 1e-12 ? (x0 * (b0 + b1 + b2)) / dcDen : 0;
    let z2 = b2 * x0 - a2 * y0;
    let z1 = b1 * x0 - a1 * y0 + z2;
    for (let i = 0; i < len; i++) {
      const x = input[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      out[i] = y;
    }
    return out;
  };

  const filtfilt = (
    input: Float32Array,
    b0: number,
    b1: number,
    b2: number,
    a1: number,
    a2: number
  ): Float32Array => {
    // Odd-symmetric reflection padding eliminates endpoint slope/value discontinuities
    const padded = new Float32Array(totalLen);
    const first = input[0];
    const last = input[n - 1];
    for (let i = 0; i < padLen; i++) {
      padded[i] = 2 * first - input[padLen - i];
    }
    padded.set(input, padLen);
    for (let i = 0; i < padLen; i++) {
      padded[padLen + n + i] = 2 * last - input[n - 2 - i];
    }

    const fwd = applyBiquadSteady(padded, b0, b1, b2, a1, a2);
    const rev = new Float32Array(totalLen);
    for (let i = 0; i < totalLen; i++) rev[i] = fwd[totalLen - 1 - i];
    const bwd = applyBiquadSteady(rev, b0, b1, b2, a1, a2);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = bwd[totalLen - 1 - (padLen + i)];
    return out;
  };

  // 5 Hz high-pass (Butterworth Q = 1/sqrt(2))
  const wHp = (2 * Math.PI * 5) / fsHz;
  const cHp = Math.cos(wHp);
  const aHp = Math.sin(wHp) / (2 * Math.SQRT1_2);
  const a0Hp = 1 + aHp;
  const hp = filtfilt(
    clean,
    (1 + cHp) / 2 / a0Hp,
    -(1 + cHp) / a0Hp,
    (1 + cHp) / 2 / a0Hp,
    (-2 * cHp) / a0Hp,
    (1 - aHp) / a0Hp
  );

  // 35 Hz low-pass (Butterworth Q = 1/sqrt(2))
  const wLp = (2 * Math.PI * 35) / fsHz;
  const cLp = Math.cos(wLp);
  const aLp = Math.sin(wLp) / (2 * Math.SQRT1_2);
  const a0Lp = 1 + aLp;
  return filtfilt(
    hp,
    (1 - cLp) / 2 / a0Lp,
    (1 - cLp) / a0Lp,
    (1 - cLp) / 2 / a0Lp,
    (-2 * cLp) / a0Lp,
    (1 - aLp) / a0Lp
  );
}

/**
 * Compute mean beat-to-ensemble systolic SCG correlation (0-100%) across [R .. R+320 ms].
 */
export function computeScgCorrelationQuality(
  ensembleScg: Float32Array,
  recentScg: readonly Float32Array[]
): number {
  if (!recentScg.length || ensembleScg.length <= SPARK_R_INDEX + 8) return 0;
  const qa = SPARK_R_INDEX;
  const qb = Math.min(ensembleScg.length, SPARK_R_INDEX + Math.round(320 / SPARK_GRID_MS));
  let corrSum = 0;
  for (let i = 0; i < recentScg.length; i++) {
    corrSum += pearsonWindow(recentScg[i], ensembleScg, qa, qb);
  }
  const meanCorr = corrSum / recentScg.length;
  return Math.max(0, Math.min(100, Math.round(meanCorr * 100)));
}

/**
 * Refined Q-onset (slope-threshold onset before R without boxcar minV drift)
 * and signed systolic AO peak on zero-phase 5-35 Hz bandpassed SCG.
 * Also bandpasses `recentScg` overlays so individual beat ghosts and quality correlation
 * are evaluated in the exact same 5-35 Hz systolic band as the ensemble curve.
 */
export function refineEnsembleFiducials(raw: EnsembleResult): EnsembleResult {
  if (raw.beats < SPARK_MIN_BEATS) {
    return {
      ...raw,
      qOnsetMs: null,
      aoMs: null,
      pepMs: null,
      rAoMs: null
    };
  }

  const fsHz = 1000 / SPARK_GRID_MS;
  const ecg = raw.ecg;
  const scgBp = zeroPhaseScgBandpass(raw.scg, fsHz);
  const recentScgBp = raw.recentScg.map(trace => zeroPhaseScgBandpass(trace, fsHz));

  // 1. Slope-threshold Q-onset before R (no raw 200 ms boxcar minV pull)
  const qMinIdx = Math.max(2, SPARK_R_INDEX - Math.round(68 / SPARK_GRID_MS));
  const qMaxIdx = Math.max(qMinIdx + 2, SPARK_R_INDEX - Math.round(8 / SPARK_GRID_MS));
  let maxSlope = 0;
  let steepIdx = SPARK_R_INDEX;
  for (let i = qMinIdx; i <= SPARK_R_INDEX && i < ecg.length; i++) {
    const s = ecg[i] - ecg[i - 1];
    if (s > maxSlope) {
      maxSlope = s;
      steepIdx = i;
    }
  }

  let qIdx = -1;
  if (maxSlope > 1e-6) {
    const slopeThr = maxSlope * 0.09;
    // Walk back from steepest R upstroke until slope stays below threshold for 2 steps (4 ms)
    let foot = -1;
    for (let i = steepIdx; i >= qMinIdx + 1; i--) {
      if (ecg[i] - ecg[i - 1] < slopeThr && ecg[i - 1] - ecg[i - 2] < slopeThr) {
        foot = i;
        break;
      }
    }
    if (foot > 0) {
      // If preceded by a physiological downward Q-wave, walk back to its slope onset
      if (ecg[foot] - ecg[foot - 1] < -slopeThr) {
        let qStart = foot;
        for (let i = foot; i >= qMinIdx + 1; i--) {
          if (
            Math.abs(ecg[i] - ecg[i - 1]) < slopeThr &&
            Math.abs(ecg[i - 1] - ecg[i - 2]) < slopeThr
          ) {
            qStart = i;
            break;
          }
        }
        qIdx = qStart;
      } else {
        qIdx = foot;
      }
      if (qIdx > qMaxIdx) qIdx = qMaxIdx;
    }
  }

  // 2. Signed positive systolic AO peak on zero-phase bandpassed SCG [R+40 .. R+210 ms]
  const aoFrom = SPARK_R_INDEX + Math.round(40 / SPARK_GRID_MS);
  const aoTo = Math.min(scgBp.length - 2, SPARK_R_INDEX + Math.round(210 / SPARK_GRID_MS));
  let preNoise = 0;
  const preEnd = Math.max(1, SPARK_R_INDEX - 10);
  for (let i = 0; i < preEnd && i < scgBp.length; i++) {
    preNoise += scgBp[i] * scgBp[i];
  }
  preNoise = Math.sqrt(preNoise / preEnd);

  let posIdx = -1;
  let posVal = 0;
  let negIdx = -1;
  let negVal = 0;
  for (let i = aoFrom; i <= aoTo; i++) {
    const v = scgBp[i];
    if (v > posVal && v >= scgBp[i - 1] && v >= scgBp[i + 1]) {
      posVal = v;
      posIdx = i;
    }
    if (-v > negVal && v <= scgBp[i - 1] && v <= scgBp[i + 1]) {
      negVal = -v;
      negIdx = i;
    }
  }

  // Prefer signed positive dorso-ventral systolic peak; invert only when negative deflection
  // clearly dominates (>1.5x positive peak, accounting for bandpassed ringing sidelobes)
  const useInverted = posVal < negVal * 0.65;
  const aoIdx = useInverted ? negIdx : posIdx;
  const aoAmp = useInverted ? negVal : posVal;
  const aoValid =
    aoIdx > 0 &&
    aoAmp > Math.max(SPARK_MIN_SCG_AMP_G, preNoise * 2.0) &&
    standsOut(scgBp, averagedBeatStandardError(recentScgBp, scgBp), aoIdx);

  const toMs = (idx: number) => (idx - SPARK_R_INDEX) * SPARK_GRID_MS;
  const aoMs = aoValid ? toMs(aoIdx) : null;
  const qOnsetMs = qIdx > 0 ? toMs(qIdx) : null;
  const rawPepMs = aoMs !== null && qOnsetMs !== null ? aoMs - qOnsetMs : null;
  const pepMs =
    rawPepMs !== null && rawPepMs >= SPARK_MIN_PEP_MS && rawPepMs <= SPARK_MAX_PEP_MS
      ? rawPepMs
      : null;

  const quality =
    recentScgBp.length >= SPARK_MIN_BEATS
      ? computeScgCorrelationQuality(scgBp, recentScgBp)
      : raw.quality;

  return {
    ...raw,
    scg: scgBp,
    recentScg: recentScgBp,
    qOnsetMs,
    aoMs,
    pepMs,
    rAoMs: aoMs,
    quality
  };
}

/**
 * Select the most accurate shared timeline for ECG + ACC ingestion.
 * When Polar H10 PMD stamps BOTH ECG and ACC with its shared onboard nanosecond crystal (`hwT`),
 * align both streams directly on `hwT + SPARK_HW_TIME_BIAS_MS` to eliminate BLE arrival jitter
 * and host-clock slew between the two channels.
 */
export function selectSyncTimelineSamples(
  ecg: readonly SparkRawEcgSample[],
  acc: readonly SparkRawAccSample[]
): SparkAlignedBatch {
  const latestEcg = ecg.length > 0 ? ecg[ecg.length - 1] : null;
  const latestAcc = acc.length > 0 ? acc[acc.length - 1] : null;
  const bothHaveHwT = Boolean(
    latestEcg &&
      latestAcc &&
      typeof latestEcg.hwT === 'number' &&
      Number.isFinite(latestEcg.hwT) &&
      typeof latestAcc.hwT === 'number' &&
      Number.isFinite(latestAcc.hwT)
  );

  if (bothHaveHwT) {
    const outEcg: { i: number; v: number }[] = [];
    for (let k = 0; k < ecg.length; k++) {
      const s = ecg[k];
      if (typeof s.hwT === 'number' && Number.isFinite(s.hwT) && Number.isFinite(s.v)) {
        outEcg.push({ i: s.hwT + SPARK_HW_TIME_BIAS_MS, v: s.v });
      }
    }
    const outAcc: { t: number; x: number; y: number; z: number }[] = [];
    for (let k = 0; k < acc.length; k++) {
      const s = acc[k];
      if (typeof s.hwT === 'number' && Number.isFinite(s.hwT) && Number.isFinite(s.z)) {
        outAcc.push({ t: s.hwT + SPARK_HW_TIME_BIAS_MS, x: s.x, y: s.y, z: s.z });
      }
    }
    if (outEcg.length > 0 && outAcc.length > 0) {
      return {
        ecg: outEcg,
        acc: outAcc,
        hwClockLocked: true,
        timelineKey: 'HW_CRYSTAL'
      };
    }
  }

  return {
    ecg: ecg as { i: number; v: number }[],
    acc: acc as { t: number; x: number; y: number; z: number }[],
    hwClockLocked: false,
    timelineKey: 'HOST_EPOCH'
  };
}

/**
 * Detect whether incoming raw buffers cleared to empty or experienced a backward timestamp reset
 * (disconnect, sensor reconnect, or Demo <-> Hardware switch).
 */
export function isBufferClearedOrReset(
  prevEcgT: number,
  prevAccT: number,
  nextEcgLen: number,
  nextAccLen: number,
  nextEcgT: number,
  nextAccT: number
): boolean {
  const hadData = Number.isFinite(prevEcgT) || Number.isFinite(prevAccT);
  if (hadData && (nextEcgLen === 0 || nextAccLen === 0)) {
    return true;
  }
  if (Number.isFinite(prevEcgT) && Number.isFinite(nextEcgT) && nextEcgT < prevEcgT - 100) {
    return true;
  }
  if (Number.isFinite(prevAccT) && Number.isFinite(nextAccT) && nextAccT < prevAccT - 100) {
    return true;
  }
  return false;
}

// ---- Strict Availability, Provenance & SQI Gate ---------------------------

/**
 * Evaluate strict dual-stream PEP availability, SQI protection, freshness, and
 * real-hardware persistence eligibility.
 *
 * Critical guarantees:
 * - PEP requires BOTH live raw ECG and live thoracic ACC/SCG.
 * - Never fabricates a 50 ms fallback or legacy BLE-clock PEP guess when raw streams are missing.
 * - Simulated streams are strictly classified as SIMULATOR_DUAL (MODEL provenance, never persisted).
 * - SQI gate pauses PEP availability, calibration, trend writes, and persistence whenever
 *   `epochRejected` is true, RR artifact rate > 20%, recent beat rejection > 20%, or quality < 35%.
 */
export function evaluateSparkGate(input: SparkGateInput): SparkGateState {
  const {
    diagnostics,
    isConnected: isConnectedProp,
    isSimulating: isSimulatingProp,
    ecgFlowing,
    accFlowing,
    hwClockLocked = false,
    ensemble,
    epochRejected: epochRejectedProp,
    artifactRate: artifactRateProp,
    wallNowMs,
    isFrozen = false
  } = input;

  const telemetrySource = diagnostics?.telemetry?.source;
  const isSimulating = Boolean(isSimulatingProp || telemetrySource === 'SIMULATOR');

  const isConnected =
    isConnectedProp !== undefined
      ? Boolean(isConnectedProp)
      : telemetrySource === 'POLAR_H10_PMD' || telemetrySource === 'BLE_HRM';

  const ecgSampleRateHz = Math.round(
    safeNum(diagnostics?.ecgSampleRate || diagnostics?.telemetry?.ecgSampleRate, 0)
  );
  const accSampleRateHz = Math.round(safeNum(diagnostics?.telemetry?.accSampleRate, 0));

  const deviceName =
    diagnostics?.telemetry?.deviceName ||
    diagnostics?.ecgSource ||
    (isSimulating ? 'McSharry-Clifford Simulator' : isConnected ? 'Heart Sensor' : 'No Sensor');

  const bothStreamsActive = (ecgFlowing && accFlowing) || (isFrozen && ensemble !== null);

  let sourceMode: SparkSourceMode;
  if (isSimulating) {
    if (bothStreamsActive) {
      sourceMode = 'SIMULATOR_DUAL';
    } else if (ecgFlowing) {
      sourceMode = 'ECG_ONLY';
    } else if (accFlowing) {
      sourceMode = 'ACC_ONLY';
    } else {
      sourceMode = 'DISCONNECTED';
    }
  } else if (isConnectedProp === false) {
    sourceMode = 'DISCONNECTED';
  } else if (telemetrySource === 'BLE_HRM' && !ecgFlowing && !accFlowing) {
    sourceMode = 'BLE_HRM_RR_ONLY';
  } else if (bothStreamsActive) {
    sourceMode = 'POLAR_H10_DUAL';
  } else if (ecgFlowing && !accFlowing) {
    sourceMode = 'ECG_ONLY';
  } else if (accFlowing && !ecgFlowing) {
    sourceMode = 'ACC_ONLY';
  } else if (isConnected) {
    sourceMode = 'BLE_HRM_RR_ONLY';
  } else {
    sourceMode = 'DISCONNECTED';
  }

  const hasBothRawStreams = sourceMode === 'POLAR_H10_DUAL' || sourceMode === 'SIMULATOR_DUAL';

  const hardwareConfirmed =
    isConnectedProp === true ||
    (isConnectedProp === undefined &&
      (telemetrySource === 'POLAR_H10_PMD' ||
        (Boolean(diagnostics?.pmdEcgActive) && telemetrySource !== 'SIMULATOR' && telemetrySource !== 'IDLE')));

  const isRealHardware = !isSimulating && sourceMode === 'POLAR_H10_DUAL' && hardwareConfirmed;

  // SQI inputs: combine sanitizer epoch gate, RR artifact rate, beat rejection rate, and ensemble quality
  const effectiveEpochRejected =
    epochRejectedProp !== undefined
      ? Boolean(epochRejectedProp)
      : Boolean(diagnostics?.sanitizerReport?.epochRejected);

  let rrArtifactRate = 0;
  if (typeof artifactRateProp === 'number' && Number.isFinite(artifactRateProp)) {
    rrArtifactRate = clamp01(artifactRateProp);
  } else if (
    diagnostics?.sanitizerReport &&
    diagnostics.sanitizerReport.totalRawBeats > 0 &&
    Number.isFinite(diagnostics.sanitizerReport.validEpochPct)
  ) {
    rrArtifactRate = clamp01(1 - diagnostics.sanitizerReport.validEpochPct / 100);
  }

  const beatsUsed = ensemble?.beats ?? 0;
  const rejectedRecent = ensemble?.rejectedRecent ?? 0;
  const rawQuality = ensemble?.quality ?? 0;
  // SparkPepEngine tracks a rolling 20-beat rejection window; only rate-gate when >= 5 beats rejected (>20%)
  const beatRejectRate = clamp01(rejectedRecent / SPARK_BEAT_REJECT_WINDOW);
  const effectiveArtifactRate = Math.max(rrArtifactRate, beatRejectRate);

  const isFresh =
    ensemble !== null &&
    (isFrozen || (Number.isFinite(ensemble.updatedAt) && wallNowMs - ensemble.updatedAt < SPARK_STALE_MS));
  const isStale = hasBothRawStreams && !isFrozen && ensemble !== null && !isFresh;

  let sqiReason: SparkSqiReason = null;
  if (hasBothRawStreams && !isStale) {
    if (effectiveEpochRejected) {
      sqiReason = 'EPOCH_REJECTED';
    } else if (rrArtifactRate > SPARK_ARTIFACT_LIMIT) {
      sqiReason = 'RR_ARTIFACT_RATE';
    } else if (beatRejectRate > SPARK_ARTIFACT_LIMIT && beatsUsed + rejectedRecent >= 5) {
      sqiReason = 'BEAT_REJECTION';
    } else if (beatsUsed >= SPARK_MIN_BEATS && rawQuality < SPARK_MIN_QUALITY) {
      sqiReason = 'LOW_ENSEMBLE_QUALITY';
    }
  }
  const sqiGated = sqiReason !== null;

  const hasValidEnsemblePep =
    ensemble !== null &&
    isFresh &&
    beatsUsed >= SPARK_MIN_BEATS &&
    ensemble.pepMs !== null &&
    Number.isFinite(ensemble.pepMs) &&
    ensemble.pepMs >= SPARK_MIN_PEP_MS &&
    ensemble.pepMs <= SPARK_MAX_PEP_MS &&
    rawQuality >= SPARK_MIN_QUALITY;

  let phase: SparkPhase;
  if (!hasBothRawStreams) {
    phase = 'UNAVAILABLE';
  } else if (isStale) {
    phase = 'STALE';
  } else if (sqiGated) {
    phase = 'SQI_GATED';
  } else if (!hasValidEnsemblePep) {
    phase = 'WARMUP';
  } else {
    phase = 'TRACKING';
  }

  const pepAvailable = phase === 'TRACKING';
  const pepMs = pepAvailable ? ensemble!.pepMs : null;
  const rAoMs = pepAvailable ? ensemble!.rAoMs : null;
  const qOnsetMs = pepAvailable ? ensemble!.qOnsetMs : null;
  const meanRrMs = isFresh && ensemble && Number.isFinite(ensemble.meanRrMs) ? ensemble.meanRrMs : 0;
  const pepRrPct = pepAvailable && pepMs !== null && meanRrMs > 0 ? (pepMs / meanRrMs) * 100 : null;
  const quality = isFresh ? rawQuality : 0;

  const warmupBeats = Math.min(SPARK_MIN_BEATS, Math.max(0, beatsUsed));
  const warmupPct = Math.round((warmupBeats / SPARK_MIN_BEATS) * 100);

  const canCalibrate = hasBothRawStreams && !isFrozen && !isStale && !sqiGated;
  const canPersistHardware = isRealHardware && !isSimulating && isConnected && !isStale && !sqiGated;
  const canLogToMemory = canPersistHardware && pepAvailable;

  return {
    sourceMode,
    hasBothRawStreams,
    isSimulating,
    isConnected,
    isRealHardware,
    hwClockLocked: isRealHardware && hwClockLocked,
    deviceName,
    ecgSampleRateHz,
    accSampleRateHz,
    phase,
    sqiGated,
    sqiReason,
    rrArtifactRate,
    beatRejectRate,
    effectiveArtifactRate,
    isStale,
    pepAvailable,
    pepMs,
    rAoMs,
    qOnsetMs,
    meanRrMs,
    pepRrPct,
    quality,
    beatsUsed: isFresh ? beatsUsed : 0,
    rejectedRecent: isFresh ? rejectedRecent : 0,
    warmupBeats,
    warmupPct,
    canCalibrate,
    canPersistHardware,
    canLogToMemory
  };
}

/**
 * Strict Provenance Resolution:
 * - DIRECT_PEP is MEASURED strictly on verified live Polar H10 ECG+ACC hardware;
 *   on Simulator or unavailable streams it is ALWAYS MODEL (never MEASURED).
 * - ESTIMATOR_MODEL (e.g. Weissler HR-regressed LVET) is ALWAYS MODEL.
 * - EXPLORATORY indices are ALWAYS EXPLORATORY.
 */
export function resolveSparkProvenance(
  kind: SparkProvenanceKind,
  isRealHardware: boolean
): MetricProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'ESTIMATOR_MODEL') return 'MODEL';
  return isRealHardware ? 'MEASURED' : 'MODEL';
}

/**
 * Weissler systolic contractility regression (LVET_est = 413 - 1.7 * HR).
 * Strictly a population regression MODEL for LVET; returns unavailable ratio whenever PEP is null.
 */
export function computeWeisslerContractility(
  pepMs: number | null,
  hrBpm: number
): WeisslerContractility {
  const validHr = Number.isFinite(hrBpm) && hrBpm > 30 && hrBpm < 220 ? hrBpm : 0;
  const lvetEstMs = validHr > 0 ? Math.max(180, Math.min(380, 413 - 1.7 * validHr)) : null;
  const pepLvetRatio =
    pepMs !== null && Number.isFinite(pepMs) && pepMs > 0 && lvetEstMs !== null && lvetEstMs > 0
      ? pepMs / lvetEstMs
      : null;

  let state: WeisslerContractility['state'] = 'UNAVAILABLE';
  if (pepLvetRatio !== null) {
    if (pepLvetRatio < 0.28) state = 'HIGH_CONTRACTILITY';
    else if (pepLvetRatio <= 0.42) state = 'NORMAL';
    else state = 'PROLONGED';
  }

  return { hrBpm: validHr, lvetEstMs, pepLvetRatio, state };
}

/**
 * Classify sympathetic drive relative to personal resting baseline (z-score) or typical resting range.
 */
export function classifyPepDrive(pepMs: number | null, zScore: number | null): SparkDriveKey {
  if (pepMs === null || !Number.isFinite(pepMs)) return 'NONE';
  if (zScore !== null && Number.isFinite(zScore)) {
    if (zScore <= -1.5) return 'UP';
    if (zScore >= 1.5) return 'DEEP';
    return 'REST';
  }
  if (pepMs < 80) return 'UP';
  if (pepMs > 120) return 'DEEP';
  return 'REST';
}

// ---- Trend & Baseline Math ------------------------------------------------

export function computeSparkBaseline(
  values: readonly number[],
  nowMs: number = Date.now()
): PepBaseline | null {
  const clean: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v) && v >= SPARK_MIN_PEP_MS && v <= SPARK_MAX_PEP_MS) {
      clean.push(v);
    }
  }
  if (clean.length < SPARK_CALIBRATION_MIN_SAMPLES) return null;
  const mean = clean.reduce((acc, v) => acc + v, 0) / clean.length;
  const variance = clean.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / clean.length;
  const sd = Math.sqrt(variance);
  return {
    mean,
    sd: Math.max(3, sd),
    n: clean.length,
    timestamp: nowMs
  };
}

export function computeRollingMedianTrend(points: readonly TrendPoint[], win = 5): TrendPoint[] {
  const w = Math.max(1, Math.round(win));
  const out: TrendPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Number.isFinite(p.t) || !Number.isFinite(p.pep)) continue;
    const slice: number[] = [];
    const from = Math.max(0, i - w + 1);
    for (let j = from; j <= i; j++) {
      if (Number.isFinite(points[j].pep)) slice.push(points[j].pep);
    }
    out.push({ t: p.t, pep: medianOf(slice) });
  }
  return out;
}

/** Least-squares PEP slope in ms per minute over >= 6 points spanning >= 60 s. */
export function computePepTrendSlopePerMin(points: readonly TrendPoint[]): number | null {
  if (points.length < 6) return null;
  const t0 = points[0].t;
  const tLast = points[points.length - 1].t;
  if (!Number.isFinite(t0) || !Number.isFinite(tLast) || tLast - t0 < 60_000) return null;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const x = (points[i].t - t0) / 60_000;
    const y = points[i].pep;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-9) return null;
  return (n * sxy - sx * sy) / den;
}

// ---- Real-Hardware-Only Baseline Persistence ------------------------------

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage unavailable (private browsing / SSR / Node tests)
  }
  return null;
}

export function readSparkHardwareBaseline(
  storage: StorageLike | null = resolveDefaultStorage()
): PepBaseline | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SPARK_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw) as Partial<PepBaseline> | null;
    if (
      !b ||
      typeof b.mean !== 'number' ||
      !Number.isFinite(b.mean) ||
      b.mean < SPARK_MIN_PEP_MS ||
      b.mean > SPARK_MAX_PEP_MS ||
      typeof b.sd !== 'number' ||
      !Number.isFinite(b.sd) ||
      b.sd <= 0
    ) {
      return null;
    }
    return {
      mean: b.mean,
      sd: Math.max(3, b.sd),
      n: typeof b.n === 'number' && Number.isFinite(b.n) ? Math.max(1, Math.round(b.n)) : SPARK_CALIBRATION_MIN_SAMPLES,
      timestamp: typeof b.timestamp === 'number' && Number.isFinite(b.timestamp) ? b.timestamp : Date.now()
    };
  } catch {
    return null;
  }
}

export function saveSparkHardwareBaseline(
  baseline: PepBaseline,
  gate: Pick<SparkGateState, 'isRealHardware' | 'isSimulating' | 'isConnected' | 'sqiGated' | 'isStale'>,
  storage: StorageLike | null = resolveDefaultStorage()
): SparkBaselineSaveResult {
  if (gate.isSimulating) {
    return { persisted: false, reason: 'SIMULATING', baseline: null };
  }
  if (!gate.isConnected) {
    return { persisted: false, reason: 'DISCONNECTED', baseline: null };
  }
  if (!gate.isRealHardware) {
    return { persisted: false, reason: 'NO_DUAL_HARDWARE', baseline: null };
  }
  if (gate.sqiGated) {
    return { persisted: false, reason: 'SQI_GATED', baseline: null };
  }
  if (gate.isStale) {
    return { persisted: false, reason: 'STALE', baseline: null };
  }
  if (
    !Number.isFinite(baseline.mean) ||
    baseline.mean < SPARK_MIN_PEP_MS ||
    baseline.mean > SPARK_MAX_PEP_MS ||
    !Number.isFinite(baseline.sd) ||
    baseline.sd <= 0
  ) {
    return { persisted: false, reason: 'INVALID_BASELINE', baseline: null };
  }
  if (!storage) {
    return { persisted: false, reason: 'STORAGE_UNAVAILABLE', baseline: null };
  }

  const sanitized: PepBaseline = {
    mean: baseline.mean,
    sd: Math.max(3, baseline.sd),
    n: Math.max(1, Math.round(safeNum(baseline.n, SPARK_CALIBRATION_MIN_SAMPLES))),
    timestamp: Number.isFinite(baseline.timestamp) ? baseline.timestamp : Date.now()
  };

  try {
    storage.setItem(SPARK_BASELINE_STORAGE_KEY, JSON.stringify(sanitized));
    return { persisted: true, reason: 'OK', baseline: sanitized };
  } catch {
    return { persisted: false, reason: 'STORAGE_UNAVAILABLE', baseline: null };
  }
}

export function clearSparkHardwareBaseline(
  isSimulating: boolean,
  storage: StorageLike | null = resolveDefaultStorage()
): { cleared: boolean; reason: 'OK' | 'SIMULATING' | 'STORAGE_UNAVAILABLE' } {
  if (isSimulating) {
    // Never delete the user's real persisted Polar H10 baseline while in Demo/Simulator mode
    return { cleared: false, reason: 'SIMULATING' };
  }
  if (!storage || typeof storage.removeItem !== 'function') {
    return { cleared: false, reason: 'STORAGE_UNAVAILABLE' };
  }
  try {
    storage.removeItem(SPARK_BASELINE_STORAGE_KEY);
    return { cleared: true, reason: 'OK' };
  } catch {
    return { cleared: false, reason: 'STORAGE_UNAVAILABLE' };
  }
}
