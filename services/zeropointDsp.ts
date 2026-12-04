/**
 * Pure DSP, Provenance, Gating & Session-State Helpers for the Diastolic Zero-Point Module.
 *
 * Strictly pure TypeScript (no DOM/WebAudio/React dependencies) so every calculation,
 * provenance rule, SQI gate, hysteresis lock, and hardware-only persistence guard is
 * deterministically unit-testable under Node.
 */

export const ZP_LOCK_ENTER = 82;
export const ZP_LOCK_EXIT = 76;
export const ZP_HIGH_BPM_THRESHOLD = 95;
export const ZP_ARTIFACT_GATE_THRESHOLD = 0.2;
export const ZP_SIGNAL_STALE_MS = 8000;
export const ZP_WARMUP_BEATS = 5;
export const ZP_AFE_FLOOR_UV = 8.0;
export const ZP_BENTOV_REST_MIN = 11;
export const ZP_BENTOV_REST_MAX = 17;
export const ZP_HISTORY_SLOTS = 90;
export const ZP_RECORDS_STORAGE_KEY = 'heart.zeropoint.records.v1';

export type ZeroPointSourceMode =
  | 'LIVE_PMD_FULL'
  | 'LIVE_PMD_ECG_ONLY'
  | 'RR_ONLY_UNSUPPORTED'
  | 'DEMO_SIMULATOR'
  | 'SANDBOX_PREVIEW'
  | 'DISCONNECTED';

export type ZeroPointLockState =
  | 'DISCONNECTED'
  | 'NO_ECG'
  | 'WARMUP'
  | 'STALE'
  | 'SQI_GATED'
  | 'HIGH_BPM'
  | 'LOCKED'
  | 'RIPPLES'
  | 'TURBULENCE';

export type ZeroPointLimitingChannel =
  | 'ELECTRICAL'
  | 'MECHANICAL'
  | 'HIGH_BPM'
  | 'BALANCED';

export type ZeroPointDataProvenance = 'MEASURED' | 'MODEL';

export interface ZeroPointProvenanceInput {
  pmdEcgActive?: boolean;
  /** True when ZeroPointAnalyzer has produced an active beat timestamp. */
  hasActiveEcg?: boolean;
  isAccActive?: boolean;
  hasAccData: boolean;
  isConnected?: boolean;
  isSimulating?: boolean;
  isSandbox: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  lastBeatWallMs: number;
  nowWallMs: number;
  staleMs?: number;
}

export interface ZeroPointProvenance {
  sourceMode: ZeroPointSourceMode;
  canMeasureEcg: boolean;
  canMeasureAcc: boolean;
  isSqiGated: boolean;
  isStale: boolean;
  artifactPct: number;
  /** Strictly true only for live, connected, non-simulated, non-sandbox, non-gated Polar H10 PMD sessions. */
  canPersistRecords: boolean;
  ecgProvenance: ZeroPointDataProvenance;
  accProvenance: ZeroPointDataProvenance;
}

export interface ZeroPointMetricsLike {
  status: 'ACTIVE' | 'BUFFERING' | 'CALIBRATING';
  zero_score: number;
  refraction_index: number;
  noise_level_mv: number;
  target_floor_mv?: number;
  diastole_duration_ms?: number;
  electrical_stillness?: number;
  mechanical_stillness?: number;
  bpm?: number;
  phase: 'IDLE' | 'REFRACTORY' | 'MEASURING';
  lastBeatTimestamp: number;
}

export interface ZeroPointEvaluationInput {
  metrics: ZeroPointMetricsLike;
  provenance: ZeroPointProvenance;
  manualRefraction: number | null;
  warmupBeatCount: number;
  prevLocked: boolean;
}

export interface ZeroPointEvaluation {
  lockState: ZeroPointLockState;
  isLocked: boolean;
  isWarmingUp: boolean;
  warmupProgress: number; // 0..1
  warmupBeatsRemaining: number;
  isHighBpm: boolean;
  refraction: number;
  vacuumScore: number;
  electricalStillness: number;
  /** Null when ACC stream is absent on live hardware so UI does not fabricate 100% mechanical stillness. */
  mechanicalStillness: number | null;
  diastoleMs: number;
  diastoleDutyPct: number;
  noiseUv: number;
  afeFloorUv: number;
  excessNoiseUv: number;
  liveBpm: number;
  limitingChannel: ZeroPointLimitingChannel;
  /** True only when live streak timers and personal records may advance. */
  streakEligible: boolean;
}

export interface ZeroPointHistoryPoint {
  t: number;
  vacuumScore: number;
  electricalStillness: number;
  mechanicalStillness: number | null;
  noiseUv: number;
  diastoleMs: number;
  locked: boolean;
  sqiGated: boolean;
}

export interface ZeroPointSessionSummary {
  sampleCount: number;
  validCount: number;
  meanVacuumScore: number;
  timeInLockPct: number;
  minNoiseUv: number | null;
  maxDiastoleMs: number;
  meanDiastoleMs: number;
}

export interface ZeroPointPersonalRecords {
  bestStreakSec: number;
  totalLockedSec: number;
  lowestNoiseUv: number | null;
  longestDiastoleMs: number;
  updatedAt: number;
}

export interface EcgPointLike {
  i: number;
  v: number;
  hwT?: number;
}

export interface CachedEcgDiastoleTrace {
  /** Normalized sample timestamps in seconds relative to trailing edge (negative..0). */
  relSec: Float32Array;
  /** ECG voltage in mV. */
  mv: Float32Array;
  minMv: number;
  maxMv: number;
  /** Highlighted Bazett TP diastolic rest intervals [startRelSec, endRelSec]. */
  tpSpans: [number, number][];
}

export const EMPTY_ZEROPOINT_RECORDS: ZeroPointPersonalRecords = {
  bestStreakSec: 0,
  totalLockedSec: 0,
  lowestNoiseUv: null,
  longestDiastoleMs: 0,
  updatedAt: 0
};

export function safeNum(n: number | undefined | null, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) && !Number.isNaN(n) ? n : fallback;
}

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function isInBentovRestBand(restPointsPerSec: number): boolean {
  return (
    Number.isFinite(restPointsPerSec) &&
    restPointsPerSec >= ZP_BENTOV_REST_MIN &&
    restPointsPerSec <= ZP_BENTOV_REST_MAX
  );
}

/**
 * Computes what percentage of the cardiac cycle (RR = 60,000 / BPM) is spent
 * in the measured Bazett diastolic TP isoelectric rest window.
 */
export function computeDiastoleDutyPct(diastoleMs: number, bpm: number): number {
  if (!(diastoleMs > 0) || !(bpm > 25) || !(bpm < 240)) return 0;
  const rrMs = 60000 / bpm;
  return clamp((diastoleMs / rrMs) * 100, 0, 85);
}

/**
 * Resolves strict sensor provenance, SQI gate, staleness, and persistence eligibility.
 * Guarantees simulated, sandbox, disconnected, RR-only, stale, or SQI-gated states
 * never impersonate live Polar H10 PMD hardware or write into persisted personal records.
 */
export function resolveZeroPointProvenance(input: ZeroPointProvenanceInput): ZeroPointProvenance {
  const artifactRate = clamp(safeNum(input.artifactRate, 0), 0, 1);
  const artifactPct = Math.round(artifactRate * 100);
  const isSqiGated = Boolean(input.epochRejected || artifactRate > ZP_ARTIFACT_GATE_THRESHOLD);
  const staleMs = Math.max(1000, safeNum(input.staleMs, ZP_SIGNAL_STALE_MS));
  const isStale =
    input.lastBeatWallMs > 0 && input.nowWallMs - input.lastBeatWallMs > staleMs;

  if (input.isSandbox) {
    return {
      sourceMode: 'SANDBOX_PREVIEW',
      canMeasureEcg: false,
      canMeasureAcc: false,
      isSqiGated: false,
      isStale: false,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: 'MODEL'
    };
  }

  if (input.isSimulating === true) {
    const canAcc = Boolean(input.hasAccData || input.isAccActive === true);
    return {
      sourceMode: 'DEMO_SIMULATOR',
      canMeasureEcg: input.pmdEcgActive !== false,
      canMeasureAcc: canAcc,
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: 'MODEL'
    };
  }

  if (input.isConnected === false || (input.pmdEcgActive === undefined && !input.hasActiveEcg && input.isConnected !== true)) {
    return {
      sourceMode: 'DISCONNECTED',
      canMeasureEcg: false,
      canMeasureAcc: false,
      isSqiGated: false,
      isStale: false,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: 'MODEL'
    };
  }

  if (input.pmdEcgActive === false) {
    const canAcc = Boolean(input.hasAccData || input.isAccActive === true);
    return {
      sourceMode: 'RR_ONLY_UNSUPPORTED',
      canMeasureEcg: false,
      canMeasureAcc: canAcc,
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: false,
      ecgProvenance: 'MODEL',
      accProvenance: canAcc && input.isConnected === true ? 'MEASURED' : 'MODEL'
    };
  }

  const canAcc = Boolean(input.hasAccData || input.isAccActive === true);
  const sourceMode: ZeroPointSourceMode = canAcc ? 'LIVE_PMD_FULL' : 'LIVE_PMD_ECG_ONLY';

  // Require explicit hardware connection confirmation (isConnected === true; simulation already returned above)
  // before enabling localStorage persistence so un-wired or demo states never pollute PRs.
  const hardwareConfirmed = input.isConnected === true && !input.isSimulating;
  const canPersistRecords =
    hardwareConfirmed &&
    input.pmdEcgActive === true &&
    !isSqiGated &&
    !isStale;

  const ecgProvenance: ZeroPointDataProvenance =
    input.pmdEcgActive === true ? 'MEASURED' : 'MODEL';
  const accProvenance: ZeroPointDataProvenance = canAcc ? 'MEASURED' : 'MODEL';

  return {
    sourceMode,
    canMeasureEcg: true,
    canMeasureAcc: canAcc,
    isSqiGated,
    isStale,
    artifactPct,
    canPersistRecords,
    ecgProvenance,
    accProvenance
  };
}

/**
 * Evaluates full diastolic stillness state with hysteresis locking, explicit warmup,
 * honest ACC-absent handling, SQI protection, and limiting-channel classification.
 */
export function evaluateZeroPointState(input: ZeroPointEvaluationInput): ZeroPointEvaluation {
  const { metrics, provenance, manualRefraction, warmupBeatCount, prevLocked } = input;
  const isSandbox = manualRefraction !== null;
  const afeFloorUv = Math.max(1, safeNum(metrics.target_floor_mv, ZP_AFE_FLOOR_UV / 1000) * 1000);

  if (isSandbox) {
    const refraction = clamp(safeNum(manualRefraction, 0), 0, 100);
    const electricalStillness = clamp(100 - refraction, 0, 100);
    const mechanicalStillness = clamp(100 - refraction * 0.6, 0, 100);
    const vacuumScore = clamp((electricalStillness * mechanicalStillness) / 100, 0, 100);
    const noiseUv = afeFloorUv + (refraction / 100) * 72;
    const liveBpm = 62;
    const diastoleMs = Math.round(310 + (100 - refraction) * 1.1);
    const isLocked = prevLocked ? vacuumScore >= ZP_LOCK_EXIT : vacuumScore >= ZP_LOCK_ENTER;
    const lockState: ZeroPointLockState = isLocked
      ? 'LOCKED'
      : vacuumScore >= 55
        ? 'RIPPLES'
        : 'TURBULENCE';
    return {
      lockState,
      isLocked,
      isWarmingUp: false,
      warmupProgress: 1,
      warmupBeatsRemaining: 0,
      isHighBpm: false,
      refraction,
      vacuumScore,
      electricalStillness,
      mechanicalStillness,
      diastoleMs,
      diastoleDutyPct: computeDiastoleDutyPct(diastoleMs, liveBpm),
      noiseUv,
      afeFloorUv,
      excessNoiseUv: Math.max(0, noiseUv - afeFloorUv),
      liveBpm,
      limitingChannel: 'BALANCED',
      streakEligible: false
    };
  }

  if (provenance.sourceMode === 'DISCONNECTED') {
    return {
      lockState: 'DISCONNECTED',
      isLocked: false,
      isWarmingUp: false,
      warmupProgress: 0,
      warmupBeatsRemaining: ZP_WARMUP_BEATS,
      isHighBpm: false,
      refraction: 0,
      vacuumScore: 0,
      electricalStillness: 0,
      mechanicalStillness: null,
      diastoleMs: 0,
      diastoleDutyPct: 0,
      noiseUv: 0,
      afeFloorUv,
      excessNoiseUv: 0,
      liveBpm: 0,
      limitingChannel: 'BALANCED',
      streakEligible: false
    };
  }

  if (!provenance.canMeasureEcg) {
    return {
      lockState: 'NO_ECG',
      isLocked: false,
      isWarmingUp: false,
      warmupProgress: 0,
      warmupBeatsRemaining: ZP_WARMUP_BEATS,
      isHighBpm: false,
      refraction: 0,
      vacuumScore: 0,
      electricalStillness: 0,
      mechanicalStillness: provenance.canMeasureAcc
        ? clamp(safeNum(metrics.mechanical_stillness, 100), 0, 100)
        : null,
      diastoleMs: 0,
      diastoleDutyPct: 0,
      noiseUv: 0,
      afeFloorUv,
      excessNoiseUv: 0,
      liveBpm: safeNum(metrics.bpm, 0),
      limitingChannel: 'BALANCED',
      streakEligible: false
    };
  }

  const refraction = clamp(safeNum(metrics.refraction_index, 0), 0, 100);
  const electricalStillness = clamp(
    safeNum(metrics.electrical_stillness, 100 - refraction),
    0,
    100
  );
  const mechanicalStillness = provenance.canMeasureAcc
    ? clamp(safeNum(metrics.mechanical_stillness, 100), 0, 100)
    : null;
  const vacuumScore = clamp(
    mechanicalStillness !== null
      ? safeNum(metrics.zero_score, (electricalStillness * mechanicalStillness) / 100)
      : electricalStillness,
    0,
    100
  );
  const diastoleMs = Math.max(0, Math.round(safeNum(metrics.diastole_duration_ms, 0)));
  const noiseUv = Math.max(0, safeNum(metrics.noise_level_mv, 0) * 1000);
  const excessNoiseUv = Math.max(0, noiseUv - afeFloorUv);
  const liveBpm = Math.max(0, safeNum(metrics.bpm, 0));
  const diastoleDutyPct = computeDiastoleDutyPct(diastoleMs, liveBpm);
  const isHighBpm = liveBpm > ZP_HIGH_BPM_THRESHOLD;

  const beats = Math.max(0, Math.floor(safeNum(warmupBeatCount, 0)));
  const hasActiveMetrics = metrics.status === 'ACTIVE' && safeNum(metrics.lastBeatTimestamp, 0) > 0;
  const isWarmingUp = !hasActiveMetrics || beats < ZP_WARMUP_BEATS;
  const warmupProgress = clamp(hasActiveMetrics ? beats / ZP_WARMUP_BEATS : 0, 0, 1);
  const warmupBeatsRemaining = Math.max(0, ZP_WARMUP_BEATS - (hasActiveMetrics ? beats : 0));

  let limitingChannel: ZeroPointLimitingChannel = 'BALANCED';
  if (isHighBpm) {
    limitingChannel = 'HIGH_BPM';
  } else if (mechanicalStillness !== null && mechanicalStillness + 12 < electricalStillness) {
    limitingChannel = 'MECHANICAL';
  } else if (electricalStillness < ZP_LOCK_ENTER) {
    limitingChannel = 'ELECTRICAL';
  }

  if (provenance.isStale) {
    return {
      lockState: 'STALE',
      isLocked: false,
      isWarmingUp: false,
      warmupProgress: 1,
      warmupBeatsRemaining: 0,
      isHighBpm,
      refraction,
      vacuumScore,
      electricalStillness,
      mechanicalStillness,
      diastoleMs,
      diastoleDutyPct,
      noiseUv,
      afeFloorUv,
      excessNoiseUv,
      liveBpm,
      limitingChannel,
      streakEligible: false
    };
  }

  if (isWarmingUp) {
    return {
      lockState: 'WARMUP',
      isLocked: false,
      isWarmingUp: true,
      warmupProgress,
      warmupBeatsRemaining,
      isHighBpm,
      refraction,
      vacuumScore,
      electricalStillness,
      mechanicalStillness,
      diastoleMs,
      diastoleDutyPct,
      noiseUv,
      afeFloorUv,
      excessNoiseUv,
      liveBpm,
      limitingChannel,
      streakEligible: false
    };
  }

  if (provenance.isSqiGated) {
    return {
      lockState: 'SQI_GATED',
      isLocked: false,
      isWarmingUp: false,
      warmupProgress: 1,
      warmupBeatsRemaining: 0,
      isHighBpm,
      refraction,
      vacuumScore,
      electricalStillness,
      mechanicalStillness,
      diastoleMs,
      diastoleDutyPct,
      noiseUv,
      afeFloorUv,
      excessNoiseUv,
      liveBpm,
      limitingChannel,
      streakEligible: false
    };
  }

  if (isHighBpm) {
    return {
      lockState: 'HIGH_BPM',
      isLocked: false,
      isWarmingUp: false,
      warmupProgress: 1,
      warmupBeatsRemaining: 0,
      isHighBpm: true,
      refraction,
      vacuumScore,
      electricalStillness,
      mechanicalStillness,
      diastoleMs,
      diastoleDutyPct,
      noiseUv,
      afeFloorUv,
      excessNoiseUv,
      liveBpm,
      limitingChannel: 'HIGH_BPM',
      streakEligible: false
    };
  }

  // Hysteresis prevents rapid jittering right around 81-82%
  const isLocked = prevLocked ? vacuumScore >= ZP_LOCK_EXIT : vacuumScore >= ZP_LOCK_ENTER;
  const lockState: ZeroPointLockState = isLocked
    ? 'LOCKED'
    : vacuumScore >= 55
      ? 'RIPPLES'
      : 'TURBULENCE';

  return {
    lockState,
    isLocked,
    isWarmingUp: false,
    warmupProgress: 1,
    warmupBeatsRemaining: 0,
    isHighBpm: false,
    refraction,
    vacuumScore,
    electricalStillness,
    mechanicalStillness,
    diastoleMs,
    diastoleDutyPct,
    noiseUv,
    afeFloorUv,
    excessNoiseUv,
    liveBpm,
    limitingChannel,
    streakEligible: isLocked
  };
}

/**
 * Appends a history sample while capping capacity cleanly at `maxSlots`.
 */
export function appendStillnessHistory(
  history: ZeroPointHistoryPoint[],
  point: ZeroPointHistoryPoint,
  maxSlots: number = ZP_HISTORY_SLOTS
): ZeroPointHistoryPoint[] {
  const next = history.length >= maxSlots ? history.slice(history.length - maxSlots + 1) : history.slice();
  next.push(point);
  return next;
}

/**
 * Summarizes rolling stillness history excluding SQI-gated windows from clean averages.
 */
export function summarizeStillnessHistory(history: ZeroPointHistoryPoint[]): ZeroPointSessionSummary {
  if (!history || history.length === 0) {
    return {
      sampleCount: 0,
      validCount: 0,
      meanVacuumScore: 0,
      timeInLockPct: 0,
      minNoiseUv: null,
      maxDiastoleMs: 0,
      meanDiastoleMs: 0
    };
  }

  let validCount = 0;
  let scoreSum = 0;
  let lockedCount = 0;
  let minNoise: number | null = null;
  let maxDiastole = 0;
  let diastoleSum = 0;
  let diastoleCount = 0;

  for (let i = 0; i < history.length; i++) {
    const p = history[i];
    if (p.sqiGated) continue;
    validCount++;
    scoreSum += clamp(p.vacuumScore, 0, 100);
    if (p.locked) lockedCount++;
    if (p.noiseUv > 0 && (minNoise === null || p.noiseUv < minNoise)) {
      minNoise = p.noiseUv;
    }
    if (p.diastoleMs > 0) {
      if (p.diastoleMs > maxDiastole) maxDiastole = p.diastoleMs;
      diastoleSum += p.diastoleMs;
      diastoleCount++;
    }
  }

  return {
    sampleCount: history.length,
    validCount,
    meanVacuumScore: validCount > 0 ? scoreSum / validCount : 0,
    timeInLockPct: validCount > 0 ? (lockedCount / validCount) * 100 : 0,
    minNoiseUv: minNoise,
    maxDiastoleMs: maxDiastole,
    meanDiastoleMs: diastoleCount > 0 ? Math.round(diastoleSum / diastoleCount) : 0
  };
}

/**
 * Pure personal-record merge guard.
 * Returns `changed: false` and leaves `prev` untouched whenever `allowPersist` is false
 * (demo/simulator, disconnected, RR-only, sandbox, or SQI-gated).
 */
export function mergeZeroPointRecord(
  prev: ZeroPointPersonalRecords,
  sample: {
    streakSec: number;
    lockedDeltaSec: number;
    noiseUv: number;
    diastoleMs: number;
    nowMs: number;
  },
  allowPersist: boolean
): { next: ZeroPointPersonalRecords; changed: boolean } {
  if (!allowPersist) {
    return { next: prev, changed: false };
  }

  const bestStreakSec = Math.max(prev.bestStreakSec, Math.max(0, Math.floor(safeNum(sample.streakSec, 0))));
  const totalLockedSec =
    prev.totalLockedSec + Math.max(0, Math.floor(safeNum(sample.lockedDeltaSec, 0)));
  const validNoise = sample.noiseUv > 0 && Number.isFinite(sample.noiseUv) ? sample.noiseUv : null;
  const lowestNoiseUv =
    validNoise !== null
      ? prev.lowestNoiseUv === null
        ? Number(validNoise.toFixed(1))
        : Math.min(prev.lowestNoiseUv, Number(validNoise.toFixed(1)))
      : prev.lowestNoiseUv;
  const longestDiastoleMs = Math.max(
    prev.longestDiastoleMs,
    Math.max(0, Math.round(safeNum(sample.diastoleMs, 0)))
  );

  const changed =
    bestStreakSec !== prev.bestStreakSec ||
    totalLockedSec !== prev.totalLockedSec ||
    lowestNoiseUv !== prev.lowestNoiseUv ||
    longestDiastoleMs !== prev.longestDiastoleMs;

  if (!changed) {
    return { next: prev, changed: false };
  }

  return {
    changed: true,
    next: {
      bestStreakSec,
      totalLockedSec,
      lowestNoiseUv,
      longestDiastoleMs,
      updatedAt: sample.nowMs
    }
  };
}

export function loadZeroPointRecords(): ZeroPointPersonalRecords {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...EMPTY_ZEROPOINT_RECORDS };
  }
  try {
    const raw = window.localStorage.getItem(ZP_RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_ZEROPOINT_RECORDS };
    const p = JSON.parse(raw);
    return {
      bestStreakSec:
        typeof p?.bestStreakSec === 'number' && Number.isFinite(p.bestStreakSec) && p.bestStreakSec >= 0
          ? Math.floor(p.bestStreakSec)
          : 0,
      totalLockedSec:
        typeof p?.totalLockedSec === 'number' && Number.isFinite(p.totalLockedSec) && p.totalLockedSec >= 0
          ? Math.floor(p.totalLockedSec)
          : 0,
      lowestNoiseUv:
        typeof p?.lowestNoiseUv === 'number' && Number.isFinite(p.lowestNoiseUv) && p.lowestNoiseUv > 0
          ? p.lowestNoiseUv
          : null,
      longestDiastoleMs:
        typeof p?.longestDiastoleMs === 'number' &&
        Number.isFinite(p.longestDiastoleMs) &&
        p.longestDiastoleMs >= 0
          ? Math.round(p.longestDiastoleMs)
          : 0,
      updatedAt:
        typeof p?.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : 0
    };
  } catch {
    return { ...EMPTY_ZEROPOINT_RECORDS };
  }
}

export function saveZeroPointRecords(
  records: ZeroPointPersonalRecords,
  allowPersist: boolean
): boolean {
  if (!allowPersist) return false;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(ZP_RECORDS_STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function clearZeroPointRecords(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(ZP_RECORDS_STORAGE_KEY);
  } catch {
    // storage unavailable
  }
}

/**
 * Extracts a compact trailing ECG trace (default 3.0 s) and locates approximate
 * R-peaks & Bazett diastolic TP-segment spans for Lab Inspector visualization.
 * Intended to be called outside the 60 fps canvas loop (e.g. on beat/slow poll) and cached.
 */
export function buildEcgDiastoleTrace(
  samples: EcgPointLike[],
  windowSec: number = 3.0
): CachedEcgDiastoleTrace | null {
  if (!samples || samples.length < 32) return null;

  const latestT = samples[samples.length - 1].i;
  if (!Number.isFinite(latestT)) return null;

  const cutoffT = latestT - windowSec * 1000;
  let startIdx = samples.length - 1;
  while (startIdx > 0 && samples[startIdx].i >= cutoffT) {
    startIdx--;
  }

  const sliceLen = samples.length - startIdx;
  if (sliceLen < 24) return null;

  // Downsample cleanly to <= 260 points while preserving R-peak extrema
  const stride = Math.max(1, Math.floor(sliceLen / 260));
  const outCount = Math.ceil(sliceLen / stride);
  const relSec = new Float32Array(outCount);
  const mv = new Float32Array(outCount);

  let minMv = Infinity;
  let maxMv = -Infinity;
  let meanMv = 0;

  for (let k = 0; k < outCount; k++) {
    const base = startIdx + k * stride;
    const end = Math.min(samples.length, base + stride);
    // Keep highest absolute deviation sample inside stride bucket so R-peaks stay sharp
    let chosen = samples[base];
    let bestDev = Math.abs(chosen.v);
    for (let j = base + 1; j < end; j++) {
      const dev = Math.abs(samples[j].v);
      if (dev > bestDev) {
        bestDev = dev;
        chosen = samples[j];
      }
    }
    const v = Number.isFinite(chosen.v) ? chosen.v : 0;
    relSec[k] = (chosen.i - latestT) / 1000;
    mv[k] = v;
    meanMv += v;
    if (v < minMv) minMv = v;
    if (v > maxMv) maxMv = v;
  }
  meanMv /= outCount;

  const spanMv = maxMv - minMv;
  const rPeaksSec: number[] = [];
  if (spanMv > 0.15) {
    // Simple adaptive local-maximum R-peak detector for TP-window visual shading only
    const posThresh = meanMv + (maxMv - meanMv) * 0.58;
    const negThresh = meanMv - (meanMv - minMv) * 0.58;
    const inverted = Math.abs(minMv - meanMv) > Math.abs(maxMv - meanMv) * 1.25;

    let lastPeakSec = -999;
    for (let k = 2; k < outCount - 2; k++) {
      const cur = mv[k];
      const isPeak = inverted
        ? cur <= negThresh && cur <= mv[k - 1] && cur <= mv[k + 1]
        : cur >= posThresh && cur >= mv[k - 1] && cur >= mv[k + 1];
      if (isPeak && relSec[k] - lastPeakSec >= 0.30) {
        rPeaksSec.push(relSec[k]);
        lastPeakSec = relSec[k];
      }
    }
  }

  const tpSpans: [number, number][] = [];
  for (let p = 1; p < rPeaksSec.length; p++) {
    const rrSec = rPeaksSec[p] - rPeaksSec[p - 1];
    if (rrSec >= 0.35 && rrSec <= 2.2) {
      const qtSec = clamp(0.39 * Math.sqrt(rrSec), 0.26, 0.44);
      const tpStart = rPeaksSec[p - 1] + qtSec + 0.045;
      const tpEnd = rPeaksSec[p] - 0.20;
      if (tpEnd > tpStart + 0.04) {
        tpSpans.push([tpStart, tpEnd]);
      }
    }
  }

  return {
    relSec,
    mv,
    minMv: Number.isFinite(minMv) ? minMv : -0.5,
    maxMv: Number.isFinite(maxMv) ? maxMv : 1.0,
    tpSpans
  };
}
