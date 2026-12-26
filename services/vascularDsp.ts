/**
 * Pure Vascular Transit & Optical PPG DSP, Fiducial Detection, SQI Gating,
 * Provenance Rules, and Unified Breath Pacer Resolution.
 *
 * Strictly zero DOM/React dependencies so every clinical guardrail and signal
 * invariant can be verified directly under Node unit tests.
 */

import type { BreathPhase, HemodynamicMetrics } from '../types';
import type { DockedBreathSnapshot } from './breathSessionBridge';
import type { MetricProvenance } from '../components/shared/DualLensCard';

// --- Clinical & Signal Constants -------------------------------------------
export const ARTERIAL_PATH_M = 0.9; // assumed heart-to-fingertip arterial path length (m)
export const MIN_PPG_SQI = 50; // minimum optical PPG SQI (%) for valid readouts
export const ARTIFACT_GATE_RATE = 0.2; // >20% artifact rate triggers SQI guardrail
export const CAL_SETTLE_SEC = 10; // continuous clean signal seconds required to lock cuff anchor
export const CAL_STALE_HOURS = 4; // same-session cuff anchor expiry (hours)
export const CAL_STALE_MS = CAL_STALE_HOURS * 3600 * 1000;
export const BASELINE_WARMUP_BEATS = 8; // matches HemodynamicAnalyzer 8-beat baseline seed
export const PPG_FRESH_WINDOW_MS = 2500; // max age of optical PPG sample before stale
export const BEAT_STALE_MS = 8000; // max age of beat-to-beat PTT stream before stale
export const MIN_PHYSIOLOGICAL_PTT_MS = 40;
export const MAX_PHYSIOLOGICAL_PTT_MS = 600;
export const MIN_CUFF_ANCHOR_PAT_MS = 40;
export const MAX_CUFF_ANCHOR_PAT_MS = 600;

export interface CuffAnchor {
  sys: number;
  dia: number;
  /** Pulse arrival time when the cuff was read. Pressure is tracked on this, never on PTT. */
  pat: number;
  ts: number;
}

export interface VascularReading {
  ts: number;
  ptt: number;
  pat: number;
  pwv: number;
  /** Strictly 0 when uncalibrated; never fabricated. */
  sys: number;
  /** Strictly 0 when uncalibrated; never fabricated. */
  dia: number;
  sqi: number;
  calibrated: boolean;
  pepMeasured?: boolean;
  source?: 'HARDWARE' | 'DEMO';
}

export interface BeatMarks {
  foot: { t: number; v: number } | null;
  peak: { t: number; v: number };
  notch: { t: number; v: number } | null;
  riseTimeMs: number | null;
  notchDelayMs: number | null;
}

export interface PatBracket {
  rTime: number;
  footTime: number;
  ms: number;
}

export interface PpgMorphologySummary {
  beatCount: number;
  medianRiseTimeMs: number | null;
  medianNotchDelayMs: number | null;
  latestPatBracket: PatBracket | null;
}

export interface PttTrendStats {
  count: number;
  meanMs: number;
  medianMs: number;
  sdMs: number;
  minMs: number;
  maxMs: number;
  baselineSeedMs: number | null;
  slopeMsPer10Beats: number;
}

export type VascularStage =
  | 'STANDBY'
  | 'COOLING'
  | 'ACQUIRING'
  | 'STALE'
  | 'NOISY'
  | 'WARMUP'
  | 'TRACKING';

export interface VascularGateInput {
  patMs: number;
  pttMs: number;
  sqi: number;
  beatCount: number;
  cameraState: HemodynamicMetrics['cameraState'];
  thermalState: HemodynamicMetrics['thermalState'];
  calibrationStatus: HemodynamicMetrics['calibrationStatus'];
  estSys: number;
  estDia: number;
  anchor: CuffAnchor | null;
  nowMs: number;
  isCameraActive: boolean;
  isConnected?: boolean;
  isSimulating?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  rejectedBeatPct?: number;
  isPpgFresh: boolean;
  isBeatStreamFresh: boolean;
  isFrozen?: boolean;
  goodSignalSec?: number;
  calSys?: number;
  calDia?: number;
}

export interface VascularGateResult {
  stage: VascularStage;
  isRealHardware: boolean;
  isDemoOrDisconnected: boolean;
  thermalCooling: boolean;
  effectiveArtifactRate: number;
  sqiLow: boolean;
  signalNoisy: boolean;
  isIdle: boolean;
  signalOk: boolean;
  baselineReady: boolean;
  warmupBeats: number;
  warmupPct: number;
  anchorAgeMs: number;
  anchorAgeHours: number;
  anchorValid: boolean;
  anchorExpired: boolean;
  isCalibrated: boolean;
  canShowMmHg: boolean;
  canLockCuff: boolean;
  canPersistHardware: boolean;
  directProvenance: MetricProvenance;
  pwvProvenance: MetricProvenance;
  bpProvenance: MetricProvenance;
}

export interface LinkedPacerInfo {
  running: boolean;
  source: 'PROPS' | 'BRIDGE';
  rateBpm: number;
  phaseLabel: string;
  isExhale: boolean;
  /** 0 (empty) to 1 (full lung volume) */
  volume01: number;
}

// --- Helpers ---------------------------------------------------------------

export function finiteNum(n: number | undefined | null, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

export function medianOf(values: readonly number[]): number {
  const clean: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v)) clean.push(v);
  }
  if (clean.length === 0) return 0;
  clean.sort((a, b) => a - b);
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 0 ? (clean[mid - 1] + clean[mid]) * 0.5 : clean[mid];
}

// --- Pulse Wave Velocity & Cuff Calibration Validation ---------------------

/**
 * Computes kinematic pulse wave velocity (m/s) from transit time (ms) over an
 * assumed heart-to-fingertip arterial path length (default 0.90 m).
 * Always a MODEL estimate because limb path length is assumed, not measured.
 */
export function computePulseWaveVelocity(
  transitMs: number,
  pathLengthM = ARTERIAL_PATH_M
): number {
  if (
    !Number.isFinite(transitMs) ||
    !Number.isFinite(pathLengthM) ||
    pathLengthM <= 0 ||
    transitMs < MIN_PHYSIOLOGICAL_PTT_MS ||
    transitMs > MAX_PHYSIOLOGICAL_PTT_MS
  ) {
    return 0;
  }
  return pathLengthM / (transitMs / 1000);
}

export function isCuffAnchorInputValid(sys: number, dia: number, patMs: number): boolean {
  return (
    Number.isFinite(sys) &&
    Number.isFinite(dia) &&
    Number.isFinite(patMs) &&
    sys >= 70 &&
    sys <= 220 &&
    dia >= 40 &&
    dia <= 140 &&
    sys > dia &&
    patMs >= MIN_CUFF_ANCHOR_PAT_MS &&
    patMs <= MAX_CUFF_ANCHOR_PAT_MS
  );
}

export function getCuffAnchorAgeMs(anchor: CuffAnchor | null, nowMs: number): number {
  if (!anchor || !Number.isFinite(anchor.ts) || !Number.isFinite(nowMs)) return 0;
  return Math.max(0, nowMs - anchor.ts);
}

export function isCuffAnchorValid(anchor: CuffAnchor | null, nowMs: number): boolean {
  if (!anchor) return false;
  if (!isCuffAnchorInputValid(anchor.sys, anchor.dia, anchor.pat)) return false;
  if (!Number.isFinite(anchor.ts) || anchor.ts <= 0) return false;
  if (anchor.ts > nowMs + 60_000) return false;
  return nowMs - anchor.ts <= CAL_STALE_MS;
}

// --- Optical PPG Fiducial Detection ----------------------------------------

/**
 * Detects systolic peaks, intersecting-tangent diastolic feet, and dicrotic
 * notches on an optical PPG waveform window. Pure and resilient to flat,
 * NaN-tainted, or non-monotonic inputs.
 */
export function detectPpgBeatMarks(t: ArrayLike<number>, v: ArrayLike<number>): BeatMarks[] {
  const rawN = Math.min(t.length, v.length);
  if (rawN < 20) return [];

  // Filter strictly finite and monotonically increasing samples
  const ts: number[] = [];
  const vs: number[] = [];
  for (let i = 0; i < rawN; i++) {
    const ti = t[i];
    const vi = v[i];
    if (!Number.isFinite(ti) || !Number.isFinite(vi)) continue;
    if (ts.length > 0 && ti <= ts[ts.length - 1]) continue;
    ts.push(ti);
    vs.push(vi);
  }

  const n = ts.length;
  if (n < 20) return [];

  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (vs[i] < lo) lo = vs[i];
    if (vs[i] > hi) hi = vs[i];
  }
  const span = hi - lo;
  if (!(span > 1e-6)) return [];

  const thresh = lo + span * 0.55;
  const marks: BeatMarks[] = [];
  let lastPeakT = -Infinity;

  for (let i = 1; i < n - 1; i++) {
    if (vs[i] < thresh) continue;

    let isMax = true;
    for (let j = i - 1; j >= 0 && ts[i] - ts[j] <= 200; j--) {
      if (vs[j] > vs[i]) {
        isMax = false;
        break;
      }
    }
    if (!isMax) continue;

    for (let j = i + 1; j < n && ts[j] - ts[i] <= 200; j++) {
      if (vs[j] >= vs[i]) {
        isMax = false;
        break;
      }
    }
    if (!isMax || ts[i] - lastPeakT < 300) continue;
    lastPeakT = ts[i];

    // Intersecting-tangent foot: horizontal line through diastolic min crossed with
    // tangent at steepest systolic upstroke (standard PAT/PTT fiducial).
    let minIdx = i;
    for (let j = i - 1; j >= 0 && ts[i] - ts[j] <= 450; j--) {
      if (vs[j] < vs[minIdx]) minIdx = j;
    }

    let foot: BeatMarks['foot'] = null;
    if (minIdx < i - 1) {
      let bestSlope = 0;
      let bestIdx = -1;
      for (let j = minIdx; j < i; j++) {
        const dt = ts[j + 1] - ts[j];
        if (dt <= 0) continue;
        const slope = (vs[j + 1] - vs[j]) / dt;
        if (slope > bestSlope) {
          bestSlope = slope;
          bestIdx = j;
        }
      }
      if (bestIdx >= 0 && bestSlope > 0) {
        const mx = (ts[bestIdx] + ts[bestIdx + 1]) * 0.5;
        const my = (vs[bestIdx] + vs[bestIdx + 1]) * 0.5;
        const ft = Math.max(ts[minIdx], Math.min(ts[i], mx - (my - vs[minIdx]) / bestSlope));
        foot = { t: ft, v: vs[minIdx] };
      }
    }

    // Dicrotic notch: first local minimum 60-350 ms post-peak still sitting above
    // 15% of pulse height so baseline diastolic ripple is never mislabeled.
    let notch: BeatMarks['notch'] = null;
    const base = foot ? foot.v : vs[minIdx];
    const pulseH = vs[i] - base;
    const floor = base + pulseH * 0.15;
    if (pulseH > 1e-6) {
      for (let j = i + 1; j < n - 1 && ts[j] - ts[i] <= 350; j++) {
        const dtPeak = ts[j] - ts[i];
        if (dtPeak < 60) continue;
        if (vs[j] < floor) break;
        if (vs[j] <= vs[j - 1] && vs[j] < vs[j + 1]) {
          notch = { t: ts[j], v: vs[j] };
          break;
        }
      }
    }

    const riseTimeMs = foot ? ts[i] - foot.t : null;
    const notchDelayMs = notch ? notch.t - ts[i] : null;
    marks.push({
      foot,
      peak: { t: ts[i], v: vs[i] },
      notch,
      riseTimeMs: riseTimeMs !== null && riseTimeMs >= 15 && riseTimeMs <= 380 ? riseTimeMs : null,
      notchDelayMs: notchDelayMs !== null && notchDelayMs >= 60 && notchDelayMs <= 350 ? notchDelayMs : null
    });
  }

  return marks;
}

/**
 * Summarizes beat-mark morphology (median systolic rise time, median dicrotic
 * notch reflection lag) and finds the latest R-peak -> PPG foot PAT bracket in window.
 */
export function computePpgMorphologySummary(
  marks: readonly BeatMarks[],
  rPeaks: readonly number[],
  leftT = -Infinity,
  rightT = Infinity
): PpgMorphologySummary {
  const rises: number[] = [];
  const notches: number[] = [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m.riseTimeMs !== null) rises.push(m.riseTimeMs);
    if (m.notchDelayMs !== null) notches.push(m.notchDelayMs);
  }

  let latestPatBracket: PatBracket | null = null;
  for (let i = 0; i < rPeaks.length; i++) {
    const r = rPeaks[i];
    if (!Number.isFinite(r) || r < leftT || r > rightT) continue;
    for (let j = 0; j < marks.length; j++) {
      const f = marks[j].foot;
      if (!f) continue;
      const pat = f.t - r;
      if (pat > 50 && pat < 600) {
        latestPatBracket = { rTime: r, footTime: f.t, ms: pat };
        break;
      }
    }
  }

  return {
    beatCount: marks.length,
    medianRiseTimeMs: rises.length > 0 ? medianOf(rises) : null,
    medianNotchDelayMs: notches.length > 0 ? medianOf(notches) : null,
    latestPatBracket
  };
}

// --- Beat-to-Beat PTT Trend Analytics --------------------------------------

/**
 * Detects how many new beats arrived between two snapshots of `pttBeats`
 * (works on growing arrays, fixed-cap 60-beat sliding windows, identical refs,
 * and buffer clears to `[]`).
 */
export function countNewPttBeats(prev: readonly number[], next: readonly number[]): number {
  if (prev === next || next.length === 0) return 0;
  if (prev.length === 0) return next.length;
  if (next.length < prev.length) return next.length;

  const maxShift = Math.min(next.length, 24);
  const cmpLen = Math.min(12, prev.length, next.length);

  for (let shift = 0; shift <= maxShift; shift++) {
    const avail = Math.min(cmpLen, prev.length, next.length - shift);
    if (avail <= 0) break;
    let matched = true;
    for (let k = 0; k < avail; k++) {
      const a = prev[prev.length - 1 - k];
      const b = next[next.length - 1 - shift - k];
      if (Math.abs(a - b) > 1e-4) {
        matched = false;
        break;
      }
    }
    if (matched) return shift;
  }
  return Math.max(1, next.length - prev.length);
}

/**
 * Pure per-beat statistical summary of the rolling PTT/PAT beat buffer.
 * Computed once per beat via useMemo outside the 60 fps canvas render loop.
 */
export function computePttTrendStats(beats: readonly number[]): PttTrendStats {
  const valid: number[] = [];
  for (let i = 0; i < beats.length; i++) {
    const v = beats[i];
    if (Number.isFinite(v) && v >= MIN_PHYSIOLOGICAL_PTT_MS && v <= MAX_PHYSIOLOGICAL_PTT_MS) {
      valid.push(v);
    }
  }

  const n = valid.length;
  if (n === 0) {
    return {
      count: 0,
      meanMs: 0,
      medianMs: 0,
      sdMs: 0,
      minMs: 0,
      maxMs: 0,
      baselineSeedMs: null,
      slopeMsPer10Beats: 0
    };
  }

  let sum = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = valid[i];
    sum += v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const meanMs = sum / n;

  let sqDiff = 0;
  for (let i = 0; i < n; i++) {
    const d = valid[i] - meanMs;
    sqDiff += d * d;
  }
  const sdMs = n > 1 ? Math.sqrt(sqDiff / (n - 1)) : 0;

  let baselineSeedMs: number | null = null;
  if (n >= BASELINE_WARMUP_BEATS) {
    let baseSum = 0;
    for (let i = 0; i < BASELINE_WARMUP_BEATS; i++) baseSum += valid[i];
    baselineSeedMs = baseSum / BASELINE_WARMUP_BEATS;
  }

  // Ordinary least squares slope over up to last 20 beats (ms per 10 beats)
  let slopeMsPer10Beats = 0;
  const tailLen = Math.min(n, 20);
  if (tailLen >= 4) {
    const start = n - tailLen;
    const xMean = (tailLen - 1) * 0.5;
    let ySum = 0;
    for (let i = 0; i < tailLen; i++) ySum += valid[start + i];
    const yMean = ySum / tailLen;
    let num = 0;
    let den = 0;
    for (let i = 0; i < tailLen; i++) {
      const dx = i - xMean;
      num += dx * (valid[start + i] - yMean);
      den += dx * dx;
    }
    if (den > 0) slopeMsPer10Beats = (num / den) * 10;
  }

  return {
    count: n,
    meanMs,
    medianMs: medianOf(valid),
    sdMs,
    minMs: lo,
    maxMs: hi,
    baselineSeedMs,
    slopeMsPer10Beats
  };
}

export function computeTrendBounds(
  beats: readonly number[],
  refValues: readonly number[] = []
): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < beats.length; i++) {
    const v = beats[i];
    if (!Number.isFinite(v) || v <= 0) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  for (let i = 0; i < refValues.length; i++) {
    const r = refValues[i];
    if (!Number.isFinite(r) || r <= 0) continue;
    if (r < lo) lo = r;
    if (r > hi) hi = r;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { lo: 120, hi: 260 };
  }
  const pad = Math.max(8, (hi - lo) * 0.18);
  return { lo: Math.max(20, lo - pad), hi: hi + pad };
}

// --- Authoritative Gate: Provenance, SQI, Freshness & Persistence ----------

/**
 * Single authoritative guardrail function enforcing:
 * 1. Strict uncalibrated vs calibrated mmHg provenance (never fabricate mmHg)
 * 2. Real-hardware-only persistence (never write to localStorage when simulating/disconnected/noisy/stale)
 * 3. SQI / epochRejected / artifactRate > 20% protection
 * 4. Freshness & baseline warmup state transitions
 */
export function evaluateVascularGate(input: VascularGateInput): VascularGateResult {
  const pat = finiteNum(input.patMs);
  const ptt = finiteNum(input.pttMs);
  const sqi = finiteNum(input.sqi);
  const beatCount = Math.max(0, Math.floor(finiteNum(input.beatCount)));
  const estSys = finiteNum(input.estSys);
  const estDia = finiteNum(input.estDia);
  const artifactRate = Math.max(0, Math.min(1, finiteNum(input.artifactRate)));
  const rejectedRate = Math.max(0, Math.min(1, finiteNum(input.rejectedBeatPct) / 100));
  const effectiveArtifactRate = Math.max(artifactRate, rejectedRate);

  const isSimulating = Boolean(input.isSimulating);
  const isConnected = input.isConnected === true;
  const isRealHardware = isConnected && !isSimulating && input.isCameraActive;
  const isDemoOrDisconnected = isSimulating || !isConnected;

  const thermalCooling =
    input.thermalState === 'COOLING' || input.cameraState === 'COOLDOWN';

  const isIdle = pat <= 0 || (!input.isCameraActive && !input.isPpgFresh && beatCount === 0);
  const sqiLow = !isIdle && sqi < MIN_PPG_SQI;
  const signalNoisy =
    Boolean(input.epochRejected) ||
    effectiveArtifactRate > ARTIFACT_GATE_RATE ||
    sqiLow;

  const freshEnough = input.isPpgFresh || input.isBeatStreamFresh || Boolean(input.isFrozen);
  const signalOk =
    !thermalCooling &&
    !isIdle &&
    freshEnough &&
    sqi >= MIN_PPG_SQI &&
    !Boolean(input.epochRejected) &&
    effectiveArtifactRate <= ARTIFACT_GATE_RATE;

  const warmupBeats = Math.min(beatCount, BASELINE_WARMUP_BEATS);
  const warmupPct = Math.min(100, Math.round((warmupBeats / BASELINE_WARMUP_BEATS) * 100));
  const baselineReady = signalOk && beatCount >= BASELINE_WARMUP_BEATS;

  const anchorAgeMs = getCuffAnchorAgeMs(input.anchor, input.nowMs);
  const anchorAgeHours = anchorAgeMs / 3_600_000;
  const anchorValid = isCuffAnchorValid(input.anchor, input.nowMs);
  const anchorExpired = input.anchor !== null && anchorAgeMs > CAL_STALE_MS;

  // Strict uncalibrated vs calibrated provenance: NEVER fabricate mmHg.
  // Requires backend calibrationStatus === 'CALIBRATED' AND a valid unexpired cuff anchor.
  const isCalibrated =
    input.calibrationStatus === 'CALIBRATED' &&
    anchorValid &&
    !anchorExpired;

  const canShowMmHg =
    isCalibrated &&
    signalOk &&
    estSys >= 70 &&
    estSys <= 220 &&
    estDia >= 40 &&
    estDia <= 140 &&
    estSys > estDia;

  const calSys = finiteNum(input.calSys);
  const calDia = finiteNum(input.calDia);
  const goodSignalSec = Math.max(0, finiteNum(input.goodSignalSec));
  const canLockCuff =
    signalOk &&
    !Boolean(input.isFrozen) &&
    goodSignalSec >= CAL_SETTLE_SEC &&
    isCuffAnchorInputValid(calSys, calDia, pat);

  // Real-hardware-only persistence: never persist during simulator, disconnect, noise, staleness, or freeze.
  const canPersistHardware =
    isRealHardware &&
    signalOk &&
    !signalNoisy &&
    !Boolean(input.isFrozen) &&
    (input.isPpgFresh || input.isBeatStreamFresh);

  let stage: VascularStage;
  if (thermalCooling) {
    stage = 'COOLING';
  } else if (!input.isCameraActive && isIdle) {
    stage = 'STANDBY';
  } else if (input.isCameraActive && isIdle) {
    stage = 'ACQUIRING';
  } else if (!freshEnough) {
    stage = 'STALE';
  } else if (signalNoisy) {
    stage = 'NOISY';
  } else if (!baselineReady) {
    stage = 'WARMUP';
  } else {
    stage = 'TRACKING';
  }

  // Provenance tagging:
  // - Real connected hardware + live optical camera -> direct timing/optical SQI/PI are MEASURED.
  // - Simulated or disconnected streams -> NEVER labeled MEASURED (always MODEL).
  // - PWV uses assumed 0.90 m path length -> always MODEL.
  // - Cuff-anchored BP uses Moens-Korteweg log transform -> always MODEL (never MEASURED).
  const directProvenance: MetricProvenance = isRealHardware ? 'MEASURED' : 'MODEL';
  const pwvProvenance: MetricProvenance = 'MODEL';
  const bpProvenance: MetricProvenance = 'MODEL';

  return {
    stage,
    isRealHardware,
    isDemoOrDisconnected,
    thermalCooling,
    effectiveArtifactRate,
    sqiLow,
    signalNoisy,
    isIdle,
    signalOk,
    baselineReady,
    warmupBeats,
    warmupPct,
    anchorAgeMs,
    anchorAgeHours,
    anchorValid,
    anchorExpired,
    isCalibrated,
    canShowMmHg,
    canLockCuff,
    canPersistHardware,
    directProvenance,
    pwvProvenance,
    bpProvenance
  };
}

// --- Unified Breath Pacer Linkage (Zero Duplicate Pacer) -------------------

export function resolveLinkedPacerInfo(params: {
  bridgeSnap: DockedBreathSnapshot | null;
  pacerState?: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  breathConfig?: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  isPacerRunning?: boolean;
}): LinkedPacerInfo | null {
  const { bridgeSnap, pacerState, breathConfig, isPacerRunning } = params;

  if (bridgeSnap && bridgeSnap.isRunning) {
    let rateBpm = 0;
    if (typeof bridgeSnap.rateBpm === 'number' && Number.isFinite(bridgeSnap.rateBpm) && bridgeSnap.rateBpm > 0) {
      rateBpm = bridgeSnap.rateBpm;
    } else if (bridgeSnap.metaText) {
      const m = /([\d.]+)\s*\/m/.exec(bridgeSnap.metaText);
      if (m) rateBpm = parseFloat(m[1]) || 0;
    }
    const phaseLabel = bridgeSnap.phaseLabel || 'Breathing';
    const isExhale = /exhale|out/i.test(phaseLabel);
    const orb = Number.isFinite(bridgeSnap.orbScale) ? bridgeSnap.orbScale : 0.65;
    const volume01 = Math.max(0, Math.min(1, (orb - 0.28) / 0.72));
    return {
      running: true,
      source: 'BRIDGE',
      rateBpm,
      phaseLabel,
      isExhale,
      volume01
    };
  }

  if (isPacerRunning && pacerState) {
    const inh = Math.max(0.1, finiteNum(breathConfig?.inhale, 5));
    const hIn = Math.max(0, finiteNum(breathConfig?.holdIn, 0));
    const exh = Math.max(0.1, finiteNum(breathConfig?.exhale, 5));
    const hOut = Math.max(0, finiteNum(breathConfig?.holdOut, 0));
    const cycleSec = inh + hIn + exh + hOut;
    const rateBpm = cycleSec > 0 ? 60 / cycleSec : 6.0;
    const p = Math.max(0, Math.min(1, finiteNum(pacerState.progress, 0)));
    const phase = pacerState.phase;
    let volume01 = 0.5;
    if (phase === 'Inhale') volume01 = p;
    else if (phase === 'Hold (Full)') volume01 = 1;
    else if (phase === 'Exhale') volume01 = 1 - p;
    else volume01 = 0;

    return {
      running: true,
      source: 'PROPS',
      rateBpm,
      phaseLabel: phase,
      isExhale: phase === 'Exhale',
      volume01
    };
  }

  return null;
}

// --- CSV Export (Strict Uncalibrated Provenance) ---------------------------

/**
 * Exports saved vascular readings to RFC-4180 CSV.
 * Uncalibrated entries strictly emit empty cells (never 0 or fabricated mmHg)
 * for systolic and diastolic pressure columns.
 */
export function formatVascularCsv(readings: readonly VascularReading[]): string {
  const header = [
    'timestamp_iso',
    'pat_ms',
    'ptt_ms',
    'pwv_model_m_s',
    'sqi_pct',
    'calibrated',
    'cuff_model_sys_mmhg',
    'cuff_model_dia_mmhg',
    'pep_source',
    'provenance_source'
  ].join(',');

  const rows = readings.map(r => {
    const iso =
      Number.isFinite(r.ts) && r.ts >= -8.64e15 && r.ts <= 8.64e15
        ? new Date(r.ts).toISOString()
        : '';
    const hasCalBp = Boolean(r.calibrated) && r.sys > 0 && r.dia > 0;
    return [
      iso,
      Math.round(finiteNum(r.pat)),
      Math.round(finiteNum(r.ptt)),
      finiteNum(r.pwv).toFixed(1),
      Math.round(finiteNum(r.sqi)),
      r.calibrated ? 'CALIBRATED' : 'UNCALIBRATED',
      hasCalBp ? Math.round(r.sys) : '',
      hasCalBp ? Math.round(r.dia) : '',
      r.pepMeasured ? 'SCG_MEASURED' : 'PAT_PROXY',
      r.source ?? 'HARDWARE'
    ].join(',');
  });

  return [header, ...rows].join('\n');
}
