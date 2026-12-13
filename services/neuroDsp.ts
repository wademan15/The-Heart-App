/**
 * Pure DSP, SQI/warmup/staleness gating, hardware-only persistence, cognitive
 * load-test scoring, display-only trace smoothing, and provenance resolution
 * for the Neuro-Cardiac Capacitance module.
 *
 * Strictly dependency-free (type-only imports) so it runs identically in Vite,
 * TypeScript typecheck, and Node `--experimental-strip-types` unit tests.
 */

import type { DiagnosticsMetrics } from '../types';

export const NEURO_SAMPLE_MS = 1000;
export const NEURO_SMOOTH_TAU_S = 10;
export const NEURO_HISTORY_LEN = 300; // 5 min at 1 Hz
export const NEURO_BASELINE_MIN = 30; // valid samples before personal baseline is trusted
export const NEURO_CALIBRATION_MIN = 15; // valid samples before capacitance index is displayed
export const NEURO_MOTION_WINDOW = 10; // seconds of accelerometer kinetic energy for median penalty
export const NEURO_TREND_WINDOW = 60; // seconds used for draining/recharging slope
export const NEURO_TREND_MIN_SAMPLES = 30;
export const NEURO_TREND_THRESHOLD = 3; // %/min
export const NEURO_ARTIFACT_GATE_RATE = 0.2;
export const NEURO_SIGNAL_STALE_MS = 10_000;
export const NEURO_STALE_INVALID_TICKS = 5;
export const NEURO_MAX_STORED_TESTS = 20;
export const NEURO_MIN_PHASE_SAMPLES = 5;
export const NEURO_STORAGE_KEY = 'heart.neuro.v2';

export type NeuroLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type NeuroProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type NeuroMetricKind = 'DIRECT' | 'MODEL' | 'EXPLORATORY';
export type NeuroTier = 'HIGH' | 'MID' | 'LOW';
export type NeuroTrendDir = 'up' | 'down' | 'flat';
export type TestPhase = 'idle' | 'rest' | 'task' | 'recovery';
export type TaskMode = 'STROOP' | 'MATH';

export const NEURO_PHASE_DURATIONS: Record<Exclude<TestPhase, 'idle'>, number> = {
  rest: 60,
  task: 90,
  recovery: 90
};

export const STROOP_COLORS = [
  { id: 'RED', label: 'RED', hex: '#f43f5e' },
  { id: 'BLUE', label: 'BLUE', hex: '#38bdf8' },
  { id: 'GREEN', label: 'GREEN', hex: '#34d399' },
  { id: 'AMBER', label: 'AMBER', hex: '#fbbf24' }
] as const;

export interface DrillPrompt {
  mode: TaskMode;
  text: string;
  inkHex?: string;
  answer: string;
  options: { id: string; label: string; hex?: string }[];
  issuedAt: number;
}

export interface LoadTestResult {
  ts: number;
  restMean: number;
  taskMin: number;
  drop: number;
  halfRecoverySec: number | null;
  taskMode?: TaskMode;
  accuracyPct?: number;
  meanRtMs?: number;
  trials?: number;
  sqiCorrupted?: boolean;
}

export interface TaggedLoadTestResult extends LoadTestResult {
  persisted: boolean;
}

export interface NeuroPersistedState {
  gate: number;
  anchor: number | null;
  /** Long-term personal ln(RMSSD) baseline (EMA across real-hardware sessions). */
  lnRmssdMean: number | null;
  lnRmssdSd: number | null;
  tests: LoadTestResult[];
}

export const DEFAULT_NEURO_PERSISTED: NeuroPersistedState = {
  gate: 65,
  anchor: null,
  lnRmssdMean: null,
  lnRmssdSd: null,
  tests: []
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface NeuroPersistResult {
  persisted: boolean;
  reason?: 'SIMULATING' | 'DISCONNECTED' | 'SQI_GATED' | 'STORAGE_ERROR';
}

export interface NeuroRawIndexInput {
  lnRmssd: number;
  baseMean: number | null;
  baseSd: number | null;
  hfNu: number;
  coherence: number;
  motionMedian: number;
  respRate: number;
  chestRespBpm?: number;
  postureAngle: number;
  isAccActive?: boolean;
}

export interface NeuroRawIndexResult {
  value: number;
  absVagal: number;
  relVagal: number;
  rsaShare: number;
  z: number;
  motionFactor: number;
  respFactor: number;
  postureFactor: number;
  slowBreathing: boolean;
  effectiveRespBpm: number;
}

export interface NeuroBaselineEstimate {
  mean: number | null;
  sd: number | null;
  source: 'NONE' | 'PERSISTED' | 'SESSION' | 'BLENDED';
}

export interface NeuroQualityParams {
  isConnected?: boolean;
  isSimulating?: boolean;
  staleOffline: boolean;
  validSamples: number;
  lnSamples: number;
  hasPersistedBaseline: boolean;
  diagnostics?: DiagnosticsMetrics;
  externalEpochRejected?: boolean;
  externalArtifactRate?: number;
  isFrozen?: boolean;
  lastTelemetryAtMs?: number;
  nowMs?: number;
}

export interface NeuroQualityState {
  isOffline: boolean;
  isCalibrating: boolean;
  warmupPct: number;
  warmupRemainingSec: number;
  baselineReady: boolean;
  effectiveEpochRejected: boolean;
  effectiveArtifactRate: number;
  sqiGated: boolean;
  isStale: boolean;
  canIngestSample: boolean;
  canPersistHardware: boolean;
  canPersistBaseline: boolean;
  canPersistTest: boolean;
}

export interface LoadTestEvaluationInput {
  rest: readonly number[];
  task: readonly number[];
  recovery: readonly number[];
  taskMode: TaskMode;
  correct: number;
  total: number;
  rtSumMs: number;
  sqiInterruptedTicks?: number;
  totalPhaseTicks?: number;
  ts?: number;
}

export interface TraceHoverSample {
  value: number;
  secAgo: number;
  index: number;
}

// ---------------------------------------------------------------------------
// Basic Math Utilities
// ---------------------------------------------------------------------------

export function safeNum(n: number | undefined | null, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function sd(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (values.length - 1));
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = Array.from(values).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Least-squares slope in units per sample. */
export function linearSlope(values: readonly number[]): number {
  const n = values.length;
  if (n < 5) return 0;
  const mx = (n - 1) / 2;
  const my = mean(values);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - mx;
    num += dx * (values[i] - my);
    den += dx * dx;
  }
  return den > 0 ? num / den : 0;
}

export function stepNeuroEma(
  prev: number | null,
  rawValue: number,
  dtSec = NEURO_SAMPLE_MS / 1000,
  tauSec = NEURO_SMOOTH_TAU_S
): number {
  const next = clamp(rawValue, 0, 100);
  if (prev === null || !Number.isFinite(prev)) return next;
  const alpha = 1 - Math.exp(-Math.max(0.01, dtSec) / Math.max(0.1, tauSec));
  return clamp(prev + alpha * (next - prev), 0, 100);
}

// ---------------------------------------------------------------------------
// Hardware Persistence & Provenance Gates
// ---------------------------------------------------------------------------

/**
 * Hardware persistence gate: localStorage personal baselines, anchors, gates,
 * and cognitive load-test ledgers may ONLY persist when connected to real
 * hardware and never while simulating.
 */
export function canPersistHardware(isConnected?: boolean, isSimulating?: boolean): boolean {
  return isConnected === true && !isSimulating;
}

/**
 * Resolves honest MetricReadout provenance.
 * Simulated or disconnected streams are NEVER labeled MEASURED.
 */
export function resolveNeuroProvenance(
  kind: NeuroMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean
): NeuroProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  return canPersistHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

export function extractNeuroDiagnosticsSqi(diagnostics?: DiagnosticsMetrics): {
  epochRejected: boolean;
  artifactRate: number;
} {
  if (!diagnostics) {
    return { epochRejected: false, artifactRate: 0 };
  }
  const rep = diagnostics.sanitizerReport;
  const epochRejected = Boolean(rep?.epochRejected);

  let sanitizerRate = 0;
  if (rep && rep.totalRawBeats >= 10 && Number.isFinite(rep.validEpochPct)) {
    sanitizerRate = clamp((100 - rep.validEpochPct) / 100, 0, 1);
  }

  // diagnostics.readinessArtifacts is stored as 0..100 percentage
  const readinessRate =
    Number.isFinite(diagnostics.readinessArtifacts) && diagnostics.readinessArtifacts > 0
      ? clamp(diagnostics.readinessArtifacts / 100, 0, 1)
      : 0;

  return {
    epochRejected,
    artifactRate: Math.max(sanitizerRate, readinessRate)
  };
}

/**
 * Evaluates offline state, warmup progress, SQI gating, stream freshness,
 * and baseline/test persistence permissions.
 */
export function evaluateNeuroQuality({
  isConnected,
  isSimulating = false,
  staleOffline,
  validSamples,
  lnSamples,
  hasPersistedBaseline,
  diagnostics,
  externalEpochRejected = false,
  externalArtifactRate = 0,
  isFrozen = false,
  lastTelemetryAtMs = 0,
  nowMs = Date.now()
}: NeuroQualityParams): NeuroQualityState {
  const isOffline = (isConnected === false && !isSimulating) || staleOffline;
  const diagSqi = extractNeuroDiagnosticsSqi(diagnostics);
  const extRate = clamp(externalArtifactRate, 0, 1);
  const effectiveArtifactRate = Math.max(extRate, diagSqi.artifactRate);
  const effectiveEpochRejected = Boolean(externalEpochRejected) || diagSqi.epochRejected;
  const sqiGated =
    !isOffline &&
    (effectiveEpochRejected || effectiveArtifactRate > NEURO_ARTIFACT_GATE_RATE);

  const isStale =
    !isOffline &&
    !isFrozen &&
    lastTelemetryAtMs > 0 &&
    nowMs - lastTelemetryAtMs > NEURO_SIGNAL_STALE_MS;

  const safeValid = Math.max(0, Math.floor(safeNum(validSamples, 0)));
  const safeLn = Math.max(0, Math.floor(safeNum(lnSamples, 0)));
  const isCalibrating = !isOffline && safeValid < NEURO_CALIBRATION_MIN;
  const warmupPct = isOffline
    ? 0
    : clamp(Math.round((safeValid / NEURO_CALIBRATION_MIN) * 100), 0, 100);
  const warmupRemainingSec = isOffline
    ? NEURO_CALIBRATION_MIN
    : Math.max(0, NEURO_CALIBRATION_MIN - safeValid);

  const hardwarePersist = canPersistHardware(isConnected, isSimulating);
  const baselineReady = safeLn >= NEURO_BASELINE_MIN || (hardwarePersist && hasPersistedBaseline);

  const canIngestSample = !isOffline && !sqiGated && !isFrozen && !isStale;
  const canPersistBaseline =
    hardwarePersist && !sqiGated && !isStale && safeLn >= NEURO_BASELINE_MIN;
  const canPersistTest = hardwarePersist && !sqiGated && !isStale;

  return {
    isOffline,
    isCalibrating,
    warmupPct,
    warmupRemainingSec,
    baselineReady,
    effectiveEpochRejected,
    effectiveArtifactRate,
    sqiGated,
    isStale,
    canIngestSample,
    canPersistHardware: hardwarePersist,
    canPersistBaseline,
    canPersistTest
  };
}

// ---------------------------------------------------------------------------
// Core Neuro-Cardiac Capacitance Model
// ---------------------------------------------------------------------------

/**
 * Computes active personal ln(RMSSD) baseline for z-scoring.
 * Persisted hardware baselines are strictly isolated from Simulator sessions
 * so demo presets neither distort nor get distorted by real personal norms.
 */
export function computePersonalBaseline(
  sessionLnBuf: readonly number[],
  persistedMean: number | null,
  persistedSd: number | null,
  allowPersistedBaseline: boolean
): NeuroBaselineEstimate {
  const validPersisted =
    allowPersistedBaseline &&
    persistedMean !== null &&
    persistedSd !== null &&
    Number.isFinite(persistedMean) &&
    Number.isFinite(persistedSd) &&
    persistedSd > 0.02;

  const hasSession = sessionLnBuf.length >= NEURO_BASELINE_MIN;
  if (!hasSession) {
    if (validPersisted) {
      return { mean: persistedMean, sd: persistedSd, source: 'PERSISTED' };
    }
    return { mean: null, sd: null, source: 'NONE' };
  }

  const sessMean = mean(sessionLnBuf);
  const sessSd = Math.max(0.1, sd(sessionLnBuf));

  if (validPersisted) {
    return {
      mean: 0.7 * persistedMean + 0.3 * sessMean,
      sd: 0.7 * persistedSd + 0.3 * sessSd,
      source: 'BLENDED'
    };
  }
  return { mean: sessMean, sd: sessSd, source: 'SESSION' };
}

/**
 * Folds a clean hardware session window into the long-term EMA baseline.
 * Returns null if fewer than NEURO_BASELINE_MIN clean samples are present.
 */
export function foldLongTermBaseline(
  prevMean: number | null,
  prevSd: number | null,
  sessionLnBuf: readonly number[]
): { lnRmssdMean: number; lnRmssdSd: number } | null {
  if (sessionLnBuf.length < NEURO_BASELINE_MIN) return null;
  const sessMean = mean(sessionLnBuf);
  const sessSd = Math.max(0.1, sd(sessionLnBuf));
  if (!Number.isFinite(sessMean) || !Number.isFinite(sessSd)) return null;

  const hasPrev =
    prevMean !== null &&
    prevSd !== null &&
    Number.isFinite(prevMean) &&
    Number.isFinite(prevSd) &&
    prevSd > 0.02;

  return {
    lnRmssdMean: hasPrev ? 0.9 * prevMean + 0.1 * sessMean : sessMean,
    lnRmssdSd: hasPrev ? 0.9 * prevSd + 0.1 * sessSd : sessSd
  };
}

/**
 * Neuro-cardiac capacitance index (0-100).
 *  - 45% absolute vagal tone: ln(RMSSD) mapped 2.3 (~10 ms) -> 0 ... 4.5 (~90 ms) -> 100
 *  - 25% relative vagal tone: z-score of ln(RMSSD) vs personal baseline (+/-2 SD -> 0..100)
 *  - 20% RSA share: HFnu during normal breathing, or max(HFnu, coherence) during slow breathing (< 8.5 br/min)
 *  - 10% spectral coherence
 *  x motion factor: median kinetic energy over 10 s; still = 1.0, heavy movement floors at 0.6
 *  x posture adjustment: mild upright orthostatic compensation near 0 deg tilt (up to +6%),
 *    tapering to 1.00 when reclined/supine (>= 45 deg) or when accelerometer is inactive
 */
export function computeRawCapacitanceIndex(input: NeuroRawIndexInput): NeuroRawIndexResult {
  const lnR = safeNum(input.lnRmssd, 3.0);
  const absVagal = clamp(((lnR - 2.3) / (4.5 - 2.3)) * 100, 0, 100);
  const z =
    input.baseMean !== null &&
    input.baseSd !== null &&
    Number.isFinite(input.baseMean) &&
    Number.isFinite(input.baseSd) &&
    input.baseSd > 0.02
      ? clamp((lnR - input.baseMean) / input.baseSd, -2, 2)
      : 0;
  const relVagal = 50 + z * 25;
  const hf = clamp(safeNum(input.hfNu, 0), 0, 100);
  const coh = clamp(safeNum(input.coherence, 0), 0, 100);
  const motionMedian = Math.max(0, safeNum(input.motionMedian, 0));
  const motionFactor = clamp(1 - Math.max(0, motionMedian - 0.02) * 4, 0.6, 1);

  const primaryResp = safeNum(input.respRate, 0);
  const chestResp = safeNum(input.chestRespBpm, 0);
  const effectiveRespBpm = primaryResp > 2 ? primaryResp : chestResp > 2 ? chestResp : 0;
  // Task Force (1996) 0.15 Hz * 60 = 9.0 breaths/min spectral LF/HF boundary
  const slowBreathing = effectiveRespBpm > 2 && effectiveRespBpm < 9.0;
  const rsaShare = slowBreathing ? Math.max(hf, coh) : hf;
  const respFactor = 1.0;

  let postureFactor = 1.0;
  if (input.isAccActive !== false) {
    const tiltDeg = Math.abs(safeNum(input.postureAngle, 0));
    postureFactor =
      tiltDeg < 45 ? clamp(1 + ((45 - tiltDeg) / 45) * 0.06, 1.0, 1.06) : 1.0;
  }

  const value = clamp(
    (0.45 * absVagal + 0.25 * relVagal + 0.2 * rsaShare + 0.1 * coh) *
      motionFactor *
      respFactor *
      postureFactor,
    0,
    100
  );

  return {
    value,
    absVagal,
    relVagal,
    rsaShare,
    z,
    motionFactor,
    respFactor,
    postureFactor,
    slowBreathing,
    effectiveRespBpm
  };
}

export function classifyCapacitanceTier(cap: number, reserveGate: number): NeuroTier {
  const safeCap = clamp(cap, 0, 100);
  const safeGate = clamp(reserveGate, 40, 80);
  if (safeCap >= safeGate) return 'HIGH';
  if (safeCap >= safeGate * 0.6) return 'MID';
  return 'LOW';
}

export function classifyTrendDirection(trendPerMin: number): NeuroTrendDir {
  if (!Number.isFinite(trendPerMin)) return 'flat';
  if (trendPerMin > NEURO_TREND_THRESHOLD) return 'up';
  if (trendPerMin < -NEURO_TREND_THRESHOLD) return 'down';
  return 'flat';
}

// ---------------------------------------------------------------------------
// Cognitive Load Test Scoring & Drill Generators
// ---------------------------------------------------------------------------

/**
 * Evaluates a completed 3-phase cognitive load test (Rest -> Task -> Recovery).
 * Returns null if fewer than NEURO_MIN_PHASE_SAMPLES clean samples were collected
 * in either Rest or Task so empty/corrupted runs never emit spurious 0s recoveries.
 */
export function evaluateLoadTest(input: LoadTestEvaluationInput): LoadTestResult | null {
  if (input.rest.length < NEURO_MIN_PHASE_SAMPLES || input.task.length < NEURO_MIN_PHASE_SAMPLES) {
    return null;
  }

  const restMean = mean(input.rest.slice(-30));
  let taskMin = Infinity;
  for (let i = 0; i < input.task.length; i++) {
    if (input.task[i] < taskMin) taskMin = input.task[i];
  }
  if (!Number.isFinite(taskMin)) taskMin = restMean;

  const drop = Math.max(0, restMean - taskMin);
  let halfRecoverySec: number | null = null;
  if (drop > 1) {
    const target = taskMin + drop / 2;
    const hit = input.recovery.findIndex(v => v >= target);
    halfRecoverySec = hit >= 0 ? hit + 1 : null;
  } else {
    halfRecoverySec = 0;
  }

  const totalPhaseTicks = Math.max(
    1,
    input.totalPhaseTicks ??
      NEURO_PHASE_DURATIONS.rest + NEURO_PHASE_DURATIONS.task + NEURO_PHASE_DURATIONS.recovery
  );
  const sqiInterruptedTicks = Math.max(0, input.sqiInterruptedTicks ?? 0);
  const sqiCorrupted = sqiInterruptedTicks / totalPhaseTicks > NEURO_ARTIFACT_GATE_RATE;

  return {
    ts: input.ts ?? Date.now(),
    restMean: Math.round(restMean),
    taskMin: Math.round(taskMin),
    drop: Math.round(drop),
    halfRecoverySec,
    taskMode: input.taskMode,
    trials: Math.max(0, Math.round(input.total)),
    accuracyPct:
      input.total > 0 ? Math.round((clamp(input.correct, 0, input.total) / input.total) * 100) : undefined,
    meanRtMs: input.total > 0 ? Math.round(Math.max(0, input.rtSumMs) / input.total) : undefined,
    sqiCorrupted
  };
}

export function makeStroopPrompt(rng: () => number = Math.random, issuedAt?: number): DrillPrompt {
  const r1 = clamp(rng(), 0, 0.999999);
  const r2 = clamp(rng(), 0, 0.999999);
  const wordIdx = Math.floor(r1 * STROOP_COLORS.length);
  let inkIdx = Math.floor(r2 * (STROOP_COLORS.length - 1));
  if (inkIdx >= wordIdx) inkIdx += 1; // always incongruent
  return {
    mode: 'STROOP',
    text: STROOP_COLORS[wordIdx].label,
    inkHex: STROOP_COLORS[inkIdx].hex,
    answer: STROOP_COLORS[inkIdx].id,
    options: STROOP_COLORS.map(c => ({ id: c.id, label: c.label, hex: c.hex })),
    issuedAt: issuedAt ?? (typeof performance !== 'undefined' ? performance.now() : Date.now())
  };
}

export function makeMathPrompt(rng: () => number = Math.random, issuedAt?: number): DrillPrompt {
  const a = 32 + Math.floor(clamp(rng(), 0, 0.999999) * 64);
  const b = 7 + Math.floor(clamp(rng(), 0, 0.999999) * 19);
  const ans = a - b;
  const set = new Set<number>([ans]);
  const offsets = [-10, -3, -2, -1, 1, 2, 3, 10];
  let guard = 0;
  while (set.size < 4 && guard < 32) {
    guard++;
    const off = offsets[Math.floor(clamp(rng(), 0, 0.999999) * offsets.length)];
    const cand = ans + off;
    if (cand > 0) set.add(cand);
  }
  let fallback = ans + 1;
  while (set.size < 4) {
    set.add(fallback++);
  }
  const arr = Array.from(set);
  // Deterministic Fisher-Yates shuffle using rng
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(clamp(rng(), 0, 0.999999) * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return {
    mode: 'MATH',
    text: `${a} - ${b} = ?`,
    answer: String(ans),
    options: arr.map(n => ({ id: String(n), label: String(n) })),
    issuedAt: issuedAt ?? (typeof performance !== 'undefined' ? performance.now() : Date.now())
  };
}

// ---------------------------------------------------------------------------
// Hardware-Gated Persistence (Zero Writes in Demo / Disconnected / SQI Gate)
// ---------------------------------------------------------------------------

function resolveDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function sanitizeLoadTest(raw: unknown): LoadTestResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const ts = Number(o.ts);
  const restMean = Number(o.restMean);
  const taskMin = Number(o.taskMin);
  const drop = Number(o.drop);
  if (!Number.isFinite(ts) || !Number.isFinite(restMean) || !Number.isFinite(taskMin) || !Number.isFinite(drop)) {
    return null;
  }
  const halfRecRaw = o.halfRecoverySec;
  const halfRecoverySec =
    halfRecRaw === null
      ? null
      : typeof halfRecRaw === 'number' && Number.isFinite(halfRecRaw) && halfRecRaw >= 0
        ? Math.round(halfRecRaw)
        : null;
  const taskMode: TaskMode | undefined =
    o.taskMode === 'STROOP' || o.taskMode === 'MATH' ? o.taskMode : undefined;
  const trials =
    typeof o.trials === 'number' && Number.isFinite(o.trials) && o.trials >= 0
      ? Math.round(o.trials)
      : undefined;
  const accuracyPct =
    typeof o.accuracyPct === 'number' && Number.isFinite(o.accuracyPct)
      ? Math.round(clamp(o.accuracyPct, 0, 100))
      : undefined;
  const meanRtMs =
    typeof o.meanRtMs === 'number' && Number.isFinite(o.meanRtMs) && o.meanRtMs >= 0
      ? Math.round(o.meanRtMs)
      : undefined;

  return {
    ts,
    restMean: Math.round(clamp(restMean, 0, 100)),
    taskMin: Math.round(clamp(taskMin, 0, 100)),
    drop: Math.round(clamp(drop, 0, 100)),
    halfRecoverySec,
    taskMode,
    trials,
    accuracyPct,
    meanRtMs,
    sqiCorrupted: Boolean(o.sqiCorrupted) || undefined
  };
}

export function sanitizeNeuroPersisted(raw: unknown): NeuroPersistedState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_NEURO_PERSISTED, tests: [] };
  }
  const o = raw as Record<string, unknown>;
  const gateNum = Number(o.gate);
  const gate =
    Number.isFinite(gateNum) ? Math.round(clamp(gateNum, 40, 80) / 5) * 5 : DEFAULT_NEURO_PERSISTED.gate;

  const anchorNum = o.anchor === null || o.anchor === undefined ? NaN : Number(o.anchor);
  const anchor = Number.isFinite(anchorNum) ? Math.round(clamp(anchorNum, 0, 100)) : null;

  const meanNum = o.lnRmssdMean === null || o.lnRmssdMean === undefined ? NaN : Number(o.lnRmssdMean);
  const lnRmssdMean =
    Number.isFinite(meanNum) && meanNum >= 0.5 && meanNum <= 7.0 ? meanNum : null;

  const sdNum = o.lnRmssdSd === null || o.lnRmssdSd === undefined ? NaN : Number(o.lnRmssdSd);
  const lnRmssdSd =
    lnRmssdMean !== null && Number.isFinite(sdNum) && sdNum >= 0.05 && sdNum <= 3.0 ? sdNum : null;

  const rawTests = Array.isArray(o.tests) ? o.tests : [];
  const tests: LoadTestResult[] = [];
  for (let i = 0; i < rawTests.length; i++) {
    const clean = sanitizeLoadTest(rawTests[i]);
    if (clean) tests.push(clean);
  }

  return {
    gate,
    anchor,
    lnRmssdMean: lnRmssdSd !== null ? lnRmssdMean : null,
    lnRmssdSd,
    tests: tests.slice(-NEURO_MAX_STORED_TESTS)
  };
}

export function readNeuroPersisted(storage?: StorageLike | null): NeuroPersistedState {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return { ...DEFAULT_NEURO_PERSISTED, tests: [] };
  try {
    const raw = store.getItem(NEURO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NEURO_PERSISTED, tests: [] };
    return sanitizeNeuroPersisted(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_NEURO_PERSISTED, tests: [] };
  }
}

export function persistNeuroState(
  state: NeuroPersistedState,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated?: boolean;
    storage?: StorageLike | null;
  }
): NeuroPersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };

  const store = opts.storage === undefined ? resolveDefaultStorage() : opts.storage;
  if (!store) return { persisted: false, reason: 'STORAGE_ERROR' };

  try {
    const clean = sanitizeNeuroPersisted(state);
    store.setItem(NEURO_STORAGE_KEY, JSON.stringify(clean));
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

/**
 * Merges ephemeral in-session / demo tests (persisted: false) with persisted
 * real-hardware tests (persisted: true) for read-only display without mutating
 * the hardware ledger. Ordered chronologically (oldest -> newest).
 */
export function mergeLoadTests(
  hardwareTests: readonly LoadTestResult[],
  sessionTests: readonly LoadTestResult[],
  maxTests = NEURO_MAX_STORED_TESTS
): TaggedLoadTestResult[] {
  const byTs = new Map<number, TaggedLoadTestResult>();
  for (let i = 0; i < hardwareTests.length; i++) {
    const t = hardwareTests[i];
    byTs.set(t.ts, { ...t, persisted: true });
  }
  for (let i = 0; i < sessionTests.length; i++) {
    const t = sessionTests[i];
    if (!byTs.has(t.ts)) {
      byTs.set(t.ts, { ...t, persisted: false });
    }
  }
  return Array.from(byTs.values())
    .sort((a, b) => a.ts - b.ts)
    .slice(-Math.max(1, maxTests));
}

// ---------------------------------------------------------------------------
// Display-Only Trace Smoothing & Interactive Hover Probe
// ---------------------------------------------------------------------------

/**
 * Display-only reflected-boundary 1D Gaussian visual smoother for the 5-min
 * reserve trace. Anchors start and end points exactly so the live tip aligns
 * with the gauge readout. Never alters DSP calculations.
 */
export function smoothTraceForDisplay(
  values: readonly number[],
  sigma = 1.1
): Float64Array {
  const n = values.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  if (n < 4 || !(sigma > 0.1)) {
    for (let i = 0; i < n; i++) out[i] = clamp(values[i], 0, 100);
    return out;
  }

  const radius = Math.max(1, Math.min(5, Math.ceil(sigma * 2.5)));
  const kernel = new Float64Array(radius * 2 + 1);
  const inv2s2 = 1 / (2 * sigma * sigma);
  let kSum = 0;
  for (let d = -radius; d <= radius; d++) {
    const w = Math.exp(-(d * d) * inv2s2);
    kernel[d + radius] = w;
    kSum += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  out[0] = clamp(values[0], 0, 100);
  out[n - 1] = clamp(values[n - 1], 0, 100);

  for (let i = 1; i < n - 1; i++) {
    let acc = 0;
    for (let d = -radius; d <= radius; d++) {
      let idx = i + d;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = Math.max(0, 2 * n - 2 - idx);
      acc += clamp(values[idx], 0, 100) * kernel[d + radius];
    }
    out[i] = clamp(acc, 0, 100);
  }
  return out;
}

/**
 * Samples the 5-minute reserve trace at a normalized horizontal pointer position
 * `relX` in [0, 1] (0 = -5 min, 1 = now). Returns null when pointer falls left
 * of the populated history span.
 */
export function sampleTraceHover(
  values: ArrayLike<number>,
  relX: number,
  historyLen = NEURO_HISTORY_LEN
): TraceHoverSample | null {
  const n = values.length;
  if (n < 2 || !Number.isFinite(relX) || relX < 0 || relX > 1) return null;
  const slots = Math.max(2, historyLen) - 1;
  const startRel = 1 - (n - 1) / slots;
  if (relX < startRel - 0.01) return null;

  const clampedRel = clamp(relX, startRel, 1);
  const fIdx = clamp(((clampedRel - startRel) / Math.max(1e-6, 1 - startRel)) * (n - 1), 0, n - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(n - 1, i0 + 1);
  const frac = fIdx - i0;
  const v0 = values[i0];
  const v1 = values[i1];
  const value = v0 + (v1 - v0) * frac;
  const secAgo = Math.max(0, Math.round((n - 1 - fIdx) * (NEURO_SAMPLE_MS / 1000)));
  return {
    value: clamp(value, 0, 100),
    secAgo,
    index: Math.round(fIdx)
  };
}
