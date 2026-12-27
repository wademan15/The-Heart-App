/**
 * Pure DSP, readiness, SQI, persistence gating, and visual smoothing helpers
 * for the Dyadic Two-Heart Synchronization module (`dyadic_sync`).
 *
 * Pure functions without React or DOM so they can be unit-tested directly
 * under `node --experimental-strip-types --test tests/dyadic_syncDsp.test.ts`.
 */

import { inSmoothSwing } from './beatSwing.ts';

export type DyadicPartnerSource = 'SIM_COUPLED' | 'BLE_HRM_B' | 'REMOTE_PEER';
export type DyadicBleStatus = 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'LOST';
export type DyadicSimRegime = 'COUPLED_MIRROR' | 'LEAD_LAG' | 'INDEPENDENT' | 'ANTI_PHASE';

export type DyadicReadinessStatus =
  | 'WAITING_A'
  | 'WAITING_B'
  | 'STALE_A'
  | 'STALE_B'
  | 'SKEW_EXCEEDED'
  | 'WARMING_UP'
  | 'READY';

export interface DyadicReadinessReport {
  status: DyadicReadinessStatus;
  durationASec: number;
  durationBSec: number;
  overlapSec: number;
  warmupPct: number;
  warmupRemainingSec: number;
  isStaleA: boolean;
  isStaleB: boolean;
  isStale: boolean;
  skewSec: number;
}

export interface DyadicSessionStats {
  startedAt: number;
  readySec: number;
  deepSec: number;
  antiSec: number;
  sumPlv: number;
  sumCoh: number;
  sumPartnerBpm: number;
  samples: number;
  bestDeepStreakSec: number;
  curDeepStreakSec: number;
  peakPlv: number;
}

export interface DyadicPersonalRecords {
  bestDeepStreakSec: number;
  bestMeanPlv: number;
  totalDeepSyncSec: number;
  sessionsLogged: number;
}

export interface DyadicPersistenceContext {
  isConnected?: boolean;
  isSimulating: boolean;
  partnerSource: DyadicPartnerSource;
  bleStatus: DyadicBleStatus;
  subjectABeatCount: number;
  isStale: boolean;
  signalNoisy: boolean;
  ready: boolean;
  /** What the remote partner's own device says its beats come from (REMOTE_PEER only). */
  remotePartnerSource?: 'strap' | 'camera' | 'demo' | 'none';
  /** The remote partner's last beat is recent (REMOTE_PEER only). */
  remotePartnerLive?: boolean;
}

export interface DyadicDisplayTrace {
  smoothedA: Float64Array;
  smoothedB: Float64Array;
  maxAbs: number;
  meanAlignment: number;
}

export const DYADIC_MIN_OVERLAP_SEC = 32;
export const DYADIC_FULL_WINDOW_SEC = 64;
export const DYADIC_STALE_MS = 8000;
export const DYADIC_MAX_SKEW_SEC = 6;
export const DYADIC_ARTIFACT_LIMIT = 0.20;

export const EMPTY_DYADIC_RECORDS: DyadicPersonalRecords = {
  bestDeepStreakSec: 0,
  bestMeanPlv: 0,
  totalDeepSyncSec: 0,
  sessionsLogged: 0
};

/**
 * Total elapsed physiological duration (seconds) covered by valid RR intervals (320..1800 ms).
 */
export function rrBufferDurationSec(rrMs: readonly number[]): number {
  if (!rrMs || rrMs.length === 0) return 0;
  let totalMs = 0;
  for (let i = 0; i < rrMs.length; i++) {
    const v = rrMs[i];
    if (Number.isFinite(v) && v >= 320 && v <= 1800) {
      totalMs += v;
    }
  }
  return totalMs / 1000;
}

/**
 * Kamath-style ectopic & contact-drop artifact ratio (0..1) over the trailing RR window.
 * Flags intervals outside 320..1800 ms or deviating >20% from the local rolling median.
 */
export function computeRrArtifactRate(rrMs: readonly number[], windowBeats = 32): number {
  if (!rrMs || rrMs.length < 5) return 0;
  const start = Math.max(0, rrMs.length - windowBeats);
  const n = rrMs.length - start;
  const slice = new Float64Array(n);
  let validCount = 0;
  for (let i = 0; i < n; i++) {
    const v = rrMs[start + i];
    slice[i] = Number.isFinite(v) ? v : -1;
    if (slice[i] >= 320 && slice[i] <= 1800) validCount++;
  }
  if (validCount === 0) return 1;

  const scratch: number[] = [];
  let artifacts = 0;
  for (let i = 0; i < n; i++) {
    const v = slice[i];
    if (v < 320 || v > 1800) {
      artifacts++;
      continue;
    }
    scratch.length = 0;
    const lo = Math.max(0, i - 4);
    const hi = Math.min(n - 1, i + 4);
    for (let j = lo; j <= hi; j++) {
      const nb = slice[j];
      if (nb >= 320 && nb <= 1800) scratch.push(nb);
    }
    if (scratch.length < 3) continue;
    scratch.sort((a, b) => a - b);
    const mid = scratch.length >> 1;
    const med =
      scratch.length % 2 === 1 ? scratch[mid] : 0.5 * (scratch[mid - 1] + scratch[mid]);
    if (med > 0 && Math.abs(v - med) / med > 0.20 && !inSmoothSwing(slice, i, med)) {
      artifacts++;
    }
  }
  return Math.max(0, Math.min(1, artifacts / n));
}

/**
 * Evaluates dual-stream buffer readiness, wall-clock freshness, and A/B skew.
 */
export function evaluateDyadicReadiness(params: {
  rrA: readonly number[];
  rrB: readonly number[];
  lastBeatTimeA: number;
  lastBeatTimeB: number;
  nowMs: number;
  dspReady: boolean;
  dspStaleStream?: boolean;
  dspSkewSec?: number;
  staleMs?: number;
  maxSkewSec?: number;
}): DyadicReadinessReport {
  const staleMs = params.staleMs ?? DYADIC_STALE_MS;
  const maxSkewSec = params.maxSkewSec ?? DYADIC_MAX_SKEW_SEC;

  const durationASec = rrBufferDurationSec(params.rrA);
  const durationBSec = rrBufferDurationSec(params.rrB);
  const overlapSec = Math.min(durationASec, durationBSec);
  const warmupPct = Math.max(
    0,
    Math.min(100, Math.round((overlapSec / DYADIC_MIN_OVERLAP_SEC) * 100))
  );
  const warmupRemainingSec = Math.max(0, Math.ceil(DYADIC_MIN_OVERLAP_SEC - overlapSec));

  const hasA = params.rrA.length > 0 && params.lastBeatTimeA > 0;
  const hasB = params.rrB.length > 0 && params.lastBeatTimeB > 0;
  const isStaleA = hasA && params.nowMs - params.lastBeatTimeA > staleMs;
  const isStaleB = hasB && params.nowMs - params.lastBeatTimeB > staleMs;
  const skewSec =
    hasA && hasB
      ? +Math.abs((params.lastBeatTimeA - params.lastBeatTimeB) / 1000).toFixed(1)
      : params.dspSkewSec ?? 0;

  let status: DyadicReadinessStatus;
  if (params.rrA.length === 0 || params.lastBeatTimeA <= 0) {
    status = 'WAITING_A';
  } else if (isStaleA) {
    status = 'STALE_A';
  } else if (params.rrB.length === 0 || params.lastBeatTimeB <= 0) {
    status = 'WAITING_B';
  } else if (isStaleB) {
    status = 'STALE_B';
  } else if (params.dspStaleStream || skewSec > maxSkewSec) {
    status = 'SKEW_EXCEEDED';
  } else if (params.dspReady) {
    status = 'READY';
  } else {
    status = 'WARMING_UP';
  }

  const isStale = status === 'STALE_A' || status === 'STALE_B' || status === 'SKEW_EXCEEDED';

  return {
    status,
    durationASec: +durationASec.toFixed(1),
    durationBSec: +durationBSec.toFixed(1),
    overlapSec: +overlapSec.toFixed(1),
    warmupPct: status === 'READY' ? 100 : warmupPct,
    warmupRemainingSec: status === 'READY' ? 0 : warmupRemainingSec,
    isStaleA,
    isStaleB,
    isStale,
    skewSec
  };
}

/**
 * Pure simulated Partner B beat generator for training/demo exploration.
 * Accepts optional deterministic `jitterUnit` in [-0.5, 0.5] for repeatable tests.
 */
export function computeSimulatedPartnerRr(params: {
  subjectARr: readonly number[];
  regime: DyadicSimRegime;
  couplingPct: number;
  simPhaseRad: number;
  jitterUnit?: number;
}): { rrMs: number; bpm: number; nextPhaseRad: number } {
  const { subjectARr, regime, couplingPct, simPhaseRad } = params;
  const k = Math.max(0, Math.min(1, couplingPct / 100));
  const aLatest = subjectARr.length > 0 ? subjectARr[subjectARr.length - 1] : 940;
  // ~3 beats back (~2.5-3 s): B follows A with a physiological delay
  const aDelayed = subjectARr.length >= 4 ? subjectARr[subjectARr.length - 4] : aLatest;
  const recentCount = Math.min(20, subjectARr.length);
  let meanA = 920;
  if (recentCount > 0) {
    let sum = 0;
    for (let i = subjectARr.length - recentCount; i < subjectARr.length; i++) {
      sum += subjectARr[i];
    }
    meanA = sum / recentCount;
  }

  const nextPhaseRad = simPhaseRad + 0.58;
  let targetRr: number;
  if (regime === 'COUPLED_MIRROR') {
    targetRr = aLatest * k + (meanA + Math.sin(nextPhaseRad) * 75) * (1 - k);
  } else if (regime === 'LEAD_LAG') {
    targetRr = aDelayed * k + (meanA + Math.sin(nextPhaseRad - 0.8) * 70) * (1 - k);
  } else if (regime === 'ANTI_PHASE') {
    const inverted = meanA - (aLatest - meanA);
    targetRr = inverted * k + (meanA + Math.cos(nextPhaseRad) * 80) * (1 - k);
  } else {
    targetRr = 880 + Math.sin(nextPhaseRad * 1.37) * 65 + Math.cos(nextPhaseRad * 0.41) * 35;
  }

  const j =
    params.jitterUnit !== undefined && Number.isFinite(params.jitterUnit)
      ? Math.max(-0.5, Math.min(0.5, params.jitterUnit))
      : Math.random() - 0.5;
  const jitter = j * (28 * (1 - k * 0.6));
  const rrMs = Math.max(460, Math.min(1350, Math.round(targetRr + jitter)));
  return {
    rrMs,
    bpm: Math.round(60000 / rrMs),
    nextPhaseRad
  };
}

/**
 * True only when BOTH Subject A and Partner B are live physical sensors (never simulator/sim partner).
 * A remote partner counts when their device reports a strap or camera and its beats are fresh.
 */
export function isRealHardwareDyad(
  ctx: Pick<
    DyadicPersistenceContext,
    | 'isConnected'
    | 'isSimulating'
    | 'partnerSource'
    | 'bleStatus'
    | 'subjectABeatCount'
    | 'remotePartnerSource'
    | 'remotePartnerLive'
  >
): boolean {
  if (ctx.isSimulating) return false;
  if (ctx.isConnected === false) return false;
  if (ctx.isConnected === undefined && ctx.subjectABeatCount <= 0) return false;
  if (ctx.partnerSource === 'REMOTE_PEER') {
    return (
      ctx.remotePartnerLive === true &&
      (ctx.remotePartnerSource === 'strap' || ctx.remotePartnerSource === 'camera')
    );
  }
  if (ctx.partnerSource !== 'BLE_HRM_B' || ctx.bleStatus !== 'CONNECTED') return false;
  return true;
}

/**
 * Strict persistence gate for Coherence Memory sessions, journals, and personal records.
 * Never permits localStorage persistence while simulating, disconnected, stale, warming up, or noisy.
 */
export function canPersistDyadicData(ctx: DyadicPersistenceContext): boolean {
  return isRealHardwareDyad(ctx) && ctx.ready && !ctx.isStale && !ctx.signalNoisy;
}

export function createFreshDyadicSession(nowMs = Date.now()): DyadicSessionStats {
  return {
    startedAt: nowMs,
    readySec: 0,
    deepSec: 0,
    antiSec: 0,
    sumPlv: 0,
    sumCoh: 0,
    sumPartnerBpm: 0,
    samples: 0,
    bestDeepStreakSec: 0,
    curDeepStreakSec: 0,
    peakPlv: 0
  };
}

/**
 * Accumulates one telemetry tick into session statistics.
 * Pauses cleanly without corrupting streaks or means during warmup, stale streams, or SQI noise gates.
 */
export function accumulateDyadicTick(
  stats: DyadicSessionStats,
  params: {
    ready: boolean;
    stale: boolean;
    signalNoisy: boolean;
    plv: number;
    crossCoherence: number;
    state: string;
    partnerBpm: number;
    dtSec: number;
  }
): DyadicSessionStats {
  if (!params.ready || params.stale || params.signalNoisy || !(params.dtSec > 0)) {
    return stats;
  }
  const safePlv = Number.isFinite(params.plv) ? Math.max(0, Math.min(1, params.plv)) : 0;
  const safeCoh = Number.isFinite(params.crossCoherence)
    ? Math.max(0, Math.min(100, params.crossCoherence))
    : 0;
  const safePartnerBpm =
    Number.isFinite(params.partnerBpm) && params.partnerBpm > 0 ? params.partnerBpm : 0;

  const isDeep = params.state === 'DEEP_SYNC';
  const curDeepStreakSec = isDeep ? stats.curDeepStreakSec + params.dtSec : 0;
  return {
    startedAt: stats.startedAt,
    readySec: stats.readySec + params.dtSec,
    deepSec: stats.deepSec + (isDeep ? params.dtSec : 0),
    antiSec: stats.antiSec + (params.state === 'ANTI_PHASE' ? params.dtSec : 0),
    sumPlv: stats.sumPlv + safePlv,
    sumCoh: stats.sumCoh + safeCoh,
    sumPartnerBpm: stats.sumPartnerBpm + safePartnerBpm,
    samples: stats.samples + 1,
    bestDeepStreakSec: Math.max(stats.bestDeepStreakSec, curDeepStreakSec),
    curDeepStreakSec,
    peakPlv: Math.max(stats.peakPlv, safePlv)
  };
}

/**
 * Updates real-hardware-only dyadic personal records. Strictly no-ops when `allowPersist` is false.
 */
export function computeUpdatedDyadicRecords(
  prev: DyadicPersonalRecords,
  stats: DyadicSessionStats,
  dtSec: number,
  isDeepSync: boolean,
  allowPersist: boolean
): { next: DyadicPersonalRecords; changed: boolean; earnedNewBest: boolean } {
  if (!allowPersist || !(dtSec > 0)) {
    return { next: prev, changed: false, earnedNewBest: false };
  }
  let changed = false;
  let earnedNewBest = false;
  const next: DyadicPersonalRecords = { ...prev };

  if (isDeepSync) {
    next.totalDeepSyncSec += dtSec;
    changed = true;
  }
  if (stats.curDeepStreakSec > next.bestDeepStreakSec) {
    next.bestDeepStreakSec = stats.curDeepStreakSec;
    changed = true;
    earnedNewBest = true;
  }
  if (stats.samples >= 15) {
    const meanPlv = +(stats.sumPlv / stats.samples).toFixed(2);
    if (meanPlv > next.bestMeanPlv) {
      next.bestMeanPlv = meanPlv;
      changed = true;
      earnedNewBest = true;
    }
  }
  return { next, changed, earnedNewBest };
}

function gaussianSmoothReflect(arr: readonly number[], sigma: number): Float64Array {
  const n = arr.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  if (n < 3 || !(sigma > 0.1)) {
    for (let i = 0; i < n; i++) out[i] = Number.isFinite(arr[i]) ? arr[i] : 0;
    return out;
  }
  const radius = Math.max(1, Math.min(6, Math.ceil(sigma * 2.5)));
  const kernel = new Float64Array(radius * 2 + 1);
  const inv2s2 = 1 / (2 * sigma * sigma);
  let kSum = 0;
  for (let d = -radius; d <= radius; d++) {
    const w = Math.exp(-d * d * inv2s2);
    kernel[d + radius] = w;
    kSum += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let d = -radius; d <= radius; d++) {
      let idx = i + d;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = Math.max(0, 2 * n - 2 - idx);
      const val = arr[idx];
      acc += (Number.isFinite(val) ? val : 0) * kernel[d + radius];
    }
    out[i] = acc;
  }
  return out;
}

/**
 * Display-only per-packet transform (cached outside the 60 fps canvas draw loop).
 * Applies mild zero-phase Gaussian smoothing to strip 2 Hz sample-step corners while
 * preserving >96% of 0.04-0.26 Hz HRV wave amplitude, plus unified scale and alignment.
 */
export function prepareDyadicWaveDisplay(
  traceA: readonly number[],
  traceB: readonly number[],
  sigmaSamples = 0.75
): DyadicDisplayTrace {
  const n = Math.min(traceA.length, traceB.length);
  if (n === 0) {
    return {
      smoothedA: new Float64Array(0),
      smoothedB: new Float64Array(0),
      maxAbs: 0.5,
      meanAlignment: 0
    };
  }
  const smoothedA = gaussianSmoothReflect(traceA.slice(0, n), sigmaSamples);
  const smoothedB = gaussianSmoothReflect(traceB.slice(0, n), sigmaSamples);
  let maxAbs = 0.5;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < n; i++) {
    const a = smoothedA[i];
    const b = smoothedB[i];
    if (Math.abs(a) > maxAbs) maxAbs = Math.abs(a);
    if (Math.abs(b) > maxAbs) maxAbs = Math.abs(b);
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const meanAlignment =
    normA > 1e-9 && normB > 1e-9
      ? Math.max(-1, Math.min(1, dot / Math.sqrt(normA * normB)))
      : 0;

  return {
    smoothedA,
    smoothedB,
    maxAbs,
    meanAlignment
  };
}
