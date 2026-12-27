/**
 * Pure DSP, SQI gating, resonance profile reconciliation, archive import
 * sanitization, and precomputed canvas geometry helpers for CoherenceMemoryModule.
 *
 * Guarantees:
 * - Strict real-hardware-only persistence gating (never persists while simulating,
 *   disconnected, SQI-rejected, or feed-stalled).
 * - Clean reconciliation between longitudinal Empirical-Bayes cadence memory and
 *   the shared PersonalResonanceProfile store (Mayer Wave / Resonance Tuner).
 * - Zero per-frame allocations in the 60 fps canvas draw loop via precomputed
 *   typed-array trend caches.
 */

import {
  CIRCADIAN_BUCKETS,
  type CircadianBucket,
  type CircadianStats,
  type CoherenceSessionRecord,
  type CoherenceSourceMetricType,
  type PersonalZScores,
  type ResonanceRecommendation,
  SESSION_CONTEXT_TAGS,
  type SessionContextTag,
  computeCadenceSplit,
  computePersonalZScores,
  getCircadianBucket
} from './coherenceMemory.ts';
import { MAX_GUIDED_RESONANCE_CADENCE_BPM } from './rhythmSmoothness.ts';
import type {
  PersonalResonanceProfile,
  ResonanceStepSummary
} from './resonanceProfileStore.ts';

export interface LiveTelemetrySample {
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  syntropyIndex: number;
  cadenceBpm: number | null;
  ts: number;
}

export type LoggingGuardReason =
  | 'READY'
  | 'SIMULATION_ACTIVE'
  | 'SENSOR_OFFLINE'
  | 'SQI_REJECTED'
  | 'FEED_STALE'
  | 'WARMING_UP';

export interface LoggingGuardInput {
  isConnected: boolean;
  isSimulating: boolean;
  bpm: number;
  epochRejected: boolean;
  artifactRate: number;
  isFeedStale: boolean;
  captureSettled: boolean;
  bufferCount: number;
  minSettledSamples?: number;
}

export interface LoggingGuardResult {
  isHardwareLive: boolean;
  signalNoisy: boolean;
  canSampleRolling: boolean;
  canPersistSnapshot: boolean;
  canSyncResonanceProfile: boolean;
  settledReady: boolean;
  reason: LoggingGuardReason;
}

export const ARTIFACT_RATE_THRESHOLD = 0.20;
export const SIGNAL_STALE_MS = 10_000;
export const ROLLING_WINDOW_SEC = 15;
export const MIN_SETTLED_SAMPLES = 3;
export const MIN_PACED_CADENCE_BPM = 3.5;
export const MAX_PACED_CADENCE_BPM = MAX_GUIDED_RESONANCE_CADENCE_BPM;

export function isValidPacedCadence(val: number | null | undefined): val is number {
  return (
    typeof val === 'number' &&
    Number.isFinite(val) &&
    val >= MIN_PACED_CADENCE_BPM &&
    val <= MAX_PACED_CADENCE_BPM
  );
}

/**
 * Resolves the active guided breathing cadence (3.5-8.5 breaths/min) from the
 * unified breathSessionBridge or optional pacer props. Returns null when
 * breathing spontaneously (unpaced).
 */
export function resolveActivePacedCadence(input: {
  dockedBreathPresent: boolean;
  dockedBreathRunning: boolean;
  dockedBreathRateBpm?: number | null;
  isPacerRunning?: boolean;
  currentCadenceBpm: number | null;
}): number | null {
  if (input.dockedBreathRunning && isValidPacedCadence(input.dockedBreathRateBpm)) {
    return +input.dockedBreathRateBpm.toFixed(1);
  }
  if (input.isPacerRunning === true && isValidPacedCadence(input.currentCadenceBpm)) {
    return +input.currentCadenceBpm.toFixed(1);
  }
  if (
    input.isPacerRunning === undefined &&
    !input.dockedBreathRunning &&
    isValidPacedCadence(input.currentCadenceBpm)
  ) {
    // App.tsx passes null for currentCadenceBpm whenever the pacer is stopped.
    // Only trust currentCadenceBpm when dockedBreath is not explicitly contradicting it,
    // or when App.tsx provided a non-null active cadence.
    if (!input.dockedBreathPresent) {
      return +input.currentCadenceBpm.toFixed(1);
    }
  }
  return null;
}

/**
 * Evaluates strict real-hardware-only logging, rolling sampling, SQI protection,
 * and resonance profile persistence permissions.
 */
export function evaluateLoggingGuard(input: LoggingGuardInput): LoggingGuardResult {
  const minSettled = input.minSettledSamples ?? MIN_SETTLED_SAMPLES;
  const cleanArtifactRate = Number.isFinite(input.artifactRate)
    ? Math.max(0, input.artifactRate)
    : 0;
  const signalNoisy = Boolean(input.epochRejected) || cleanArtifactRate > ARTIFACT_RATE_THRESHOLD;
  const isHardwareLive = Boolean(input.isConnected) && !input.isSimulating && input.bpm > 0;
  const canSampleRolling = isHardwareLive && !signalNoisy && !input.isFeedStale;
  const settledReady = !input.captureSettled || input.bufferCount >= minSettled;
  const canPersistSnapshot = canSampleRolling;
  const canSyncResonanceProfile = Boolean(input.isConnected) && !input.isSimulating && !signalNoisy;

  let reason: LoggingGuardReason = 'READY';
  if (input.isSimulating) {
    reason = 'SIMULATION_ACTIVE';
  } else if (!input.isConnected || input.bpm <= 0) {
    reason = 'SENSOR_OFFLINE';
  } else if (signalNoisy) {
    reason = 'SQI_REJECTED';
  } else if (input.isFeedStale) {
    reason = 'FEED_STALE';
  } else if (!settledReady) {
    reason = 'WARMING_UP';
  }

  return {
    isHardwareLive,
    signalNoisy,
    canSampleRolling,
    canPersistSnapshot,
    canSyncResonanceProfile,
    settledReady,
    reason
  };
}

export interface RollingAggregationResult {
  sample: LiveTelemetrySample;
  usedSettled: boolean;
  stale: boolean;
  sampleCount: number;
  coherenceSd: number;
}

/**
 * Computes a clean settled rolling mean (or instant fallback) from fresh samples.
 * Majority-paced rule prevents brief pacer toggles from mislabeling spontaneous runs.
 */
export function aggregateRollingWindow(
  samples: readonly LiveTelemetrySample[],
  instantFallback: LiveTelemetrySample,
  wantSettled: boolean,
  nowMs: number,
  opts?: { maxAgeMs?: number; staleThresholdMs?: number; minSamples?: number }
): RollingAggregationResult {
  const maxAgeMs = opts?.maxAgeMs ?? 20_000;
  const staleThresholdMs = opts?.staleThresholdMs ?? 5_000;
  const minSamples = opts?.minSamples ?? MIN_SETTLED_SAMPLES;

  const fresh = samples.filter(
    s => s.bpm > 0 && Number.isFinite(s.ts) && nowMs - s.ts <= maxAgeMs && nowMs - s.ts >= -2_000
  );

  if (wantSettled && fresh.length >= minSamples) {
    const n = fresh.length;
    const latestTs = fresh[n - 1].ts;
    const latestAge = Math.max(0, nowMs - latestTs);

    let sumBpm = 0;
    let sumRmssd = 0;
    let sumCoh = 0;
    let sumSyn = 0;
    let pacedSum = 0;
    let pacedCount = 0;

    for (let i = 0; i < n; i++) {
      const s = fresh[i];
      sumBpm += s.bpm;
      sumRmssd += s.rmssd;
      sumCoh += s.coherenceScore;
      sumSyn += s.syntropyIndex;
      if (isValidPacedCadence(s.cadenceBpm)) {
        pacedSum += s.cadenceBpm;
        pacedCount++;
      }
    }

    const meanCoh = sumCoh / n;
    let sqDiff = 0;
    for (let i = 0; i < n; i++) {
      const d = fresh[i].coherenceScore - meanCoh;
      sqDiff += d * d;
    }
    const coherenceSd = n > 1 ? Math.sqrt(sqDiff / (n - 1)) : 0;

    const meanCadence =
      pacedCount >= Math.ceil(n / 2) ? +(pacedSum / pacedCount).toFixed(1) : null;

    return {
      sample: {
        bpm: sumBpm / n,
        rmssd: sumRmssd / n,
        coherenceScore: meanCoh,
        syntropyIndex: sumSyn / n,
        cadenceBpm: meanCadence,
        ts: latestTs
      },
      usedSettled: true,
      stale: latestAge > staleThresholdMs,
      sampleCount: n,
      coherenceSd: +coherenceSd.toFixed(1)
    };
  }

  return {
    sample: instantFallback,
    usedSettled: false,
    stale: instantFallback.bpm <= 0,
    sampleCount: fresh.length,
    coherenceSd: 0
  };
}

/**
 * Guards circadian Z-score evaluation so disconnected zero-telemetry, noisy epochs,
 * or synthetic simulations never emit misleading deviations against personal baselines.
 */
export function computeGuardedPersonalZScores(
  live: { coherenceScore: number; rmssd: number },
  stats: CircadianStats,
  guard: Pick<LoggingGuardResult, 'isHardwareLive' | 'signalNoisy' | 'canSampleRolling'>
): PersonalZScores {
  if (!guard.isHardwareLive || guard.signalNoisy || !guard.canSampleRolling || stats.count < 2) {
    return { coherenceZ: null, rmssdZ: null };
  }
  return computePersonalZScores(live, stats);
}

/**
 * Computes inhale/exhale split honoring an optional calibrated exhaleRatio (0.40-0.75).
 */
export function computeCadenceSplitWithRatio(
  cadenceBpm: number,
  exhaleRatio?: number
): { inhaleSec: number; exhaleSec: number; inhaleFrac: number } {
  const clamped = Math.max(4.0, Math.min(8.0, cadenceBpm));
  if (
    typeof exhaleRatio === 'number' &&
    Number.isFinite(exhaleRatio) &&
    exhaleRatio >= 0.4 &&
    exhaleRatio <= 0.75
  ) {
    const cycleSec = Math.round((60 / clamped) * 10) / 10;
    const exhaleSec = +(Math.round(cycleSec * exhaleRatio * 10) / 10).toFixed(1);
    const inhaleSec = +(Math.max(1.0, cycleSec - exhaleSec)).toFixed(1);
    const total = inhaleSec + exhaleSec;
    return {
      inhaleSec,
      exhaleSec,
      inhaleFrac: total > 0 ? +(inhaleSec / total).toFixed(3) : 0.45
    };
  }
  const base = computeCadenceSplit(clamped);
  const total = base.inhaleSec + base.exhaleSec;
  return {
    inhaleSec: base.inhaleSec,
    exhaleSec: base.exhaleSec,
    inhaleFrac: total > 0 ? +(base.inhaleSec / total).toFixed(3) : 0.45
  };
}

export type ResonanceGuidanceSource = 'LEARNED' | 'CALIBRATED_PROFILE' | 'WARMUP_DEFAULT';

export interface ReconciledResonanceGuidance {
  source: ResonanceGuidanceSource;
  /** Non-null only when empirically learned (>=3 paced runs) or calibrated in resonanceProfileStore. */
  verifiedCadenceBpm: number | null;
  /** Cadence used when user triggers Apply Pace (falls back to 6.0 starter pace during warmup). */
  actionCadenceBpm: number;
  inhaleSec: number;
  exhaleSec: number;
  inhaleFrac: number;
  pacedCount: number;
  pacedNeeded: number;
  profileRateBpm: number | null;
  profileSourceLabel: string | null;
  /** Absolute BPM delta between memory-learned optimum and shared RF profile when both exist. */
  profileAgreementDeltaBpm: number | null;
  /** True when memory has learned an optimum that can meaningfully populate/update resonanceProfileStore. */
  canOfferProfileSync: boolean;
}

function formatProfileSource(source: PersonalResonanceProfile['source']): string {
  if (source === 'MAYER') return 'Mayer Wave';
  if (source === 'RESONANCE_TUNER') return 'Resonance Tuner';
  return 'Personal RF';
}

/**
 * Reconciles longitudinal Empirical-Bayes cadence memory with the shared
 * PersonalResonanceProfile store so warmup never masquerades default 6.0 BPM
 * as "Learned", and Mayer/Tuner calibrations carry seamlessly into Coherence Memory.
 */
export function reconcileResonanceGuidance(
  recommendation: ResonanceRecommendation,
  sharedProfile: PersonalResonanceProfile | null,
  records: readonly CoherenceSessionRecord[]
): ReconciledResonanceGuidance {
  let pacedCount = 0;
  for (let i = 0; i < records.length; i++) {
    if (isValidPacedCadence(records[i].breathCadenceBpm)) pacedCount++;
  }
  const pacedNeeded = Math.max(0, 3 - pacedCount);

  const profileRateBpm =
    sharedProfile && Number.isFinite(sharedProfile.rateBpm)
      ? +sharedProfile.rateBpm.toFixed(1)
      : null;
  const profileSourceLabel = sharedProfile ? formatProfileSource(sharedProfile.source) : null;

  if (recommendation.hasEnoughData) {
    const split = computeCadenceSplitWithRatio(recommendation.recommendedCadenceBpm);
    const delta =
      profileRateBpm !== null
        ? +Math.abs(recommendation.recommendedCadenceBpm - profileRateBpm).toFixed(2)
        : null;
    const canOfferProfileSync =
      profileRateBpm === null || (delta !== null && delta >= 0.05);

    return {
      source: 'LEARNED',
      verifiedCadenceBpm: +recommendation.recommendedCadenceBpm.toFixed(1),
      actionCadenceBpm: +recommendation.recommendedCadenceBpm.toFixed(1),
      inhaleSec: recommendation.recommendedInhaleSec,
      exhaleSec: recommendation.recommendedExhaleSec,
      inhaleFrac: split.inhaleFrac,
      pacedCount,
      pacedNeeded: 0,
      profileRateBpm,
      profileSourceLabel,
      profileAgreementDeltaBpm: delta,
      canOfferProfileSync
    };
  }

  if (sharedProfile && profileRateBpm !== null) {
    const split = computeCadenceSplitWithRatio(profileRateBpm, sharedProfile.exhaleRatio);
    return {
      source: 'CALIBRATED_PROFILE',
      verifiedCadenceBpm: profileRateBpm,
      actionCadenceBpm: profileRateBpm,
      inhaleSec: split.inhaleSec,
      exhaleSec: split.exhaleSec,
      inhaleFrac: split.inhaleFrac,
      pacedCount,
      pacedNeeded,
      profileRateBpm,
      profileSourceLabel,
      profileAgreementDeltaBpm: null,
      canOfferProfileSync: false
    };
  }

  const starterSplit = computeCadenceSplitWithRatio(6.0);
  return {
    source: 'WARMUP_DEFAULT',
    verifiedCadenceBpm: null,
    actionCadenceBpm: 6.0,
    inhaleSec: starterSplit.inhaleSec,
    exhaleSec: starterSplit.exhaleSec,
    inhaleFrac: starterSplit.inhaleFrac,
    pacedCount,
    pacedNeeded,
    profileRateBpm: null,
    profileSourceLabel: null,
    profileAgreementDeltaBpm: null,
    canOfferProfileSync: false
  };
}

/**
 * Converts a learned Empirical-Bayes cadence recommendation into a schema-valid
 * PersonalResonanceProfile payload for resonanceProfileStore.
 */
export function buildResonanceProfileFromMemory(
  recommendation: ResonanceRecommendation,
  nowMs: number = Date.now()
): PersonalResonanceProfile | null {
  if (!recommendation.hasEnoughData) return null;
  const rate = Math.max(4.0, Math.min(8.0, recommendation.recommendedCadenceBpm));
  const totalSec = recommendation.recommendedInhaleSec + recommendation.recommendedExhaleSec;
  const exhaleRatio =
    totalSec > 0
      ? +Math.max(0.4, Math.min(0.75, recommendation.recommendedExhaleSec / totalSec)).toFixed(2)
      : 0.55;

  const steps: ResonanceStepSummary[] = recommendation.cadenceBins
    .filter(b => b.count > 0)
    .map(b => ({
      rateBpm: b.cadenceBpm,
      swingBpm: 0,
      lockScore: b.meanCoherence,
      lfPower: 0,
      samples: b.count,
      composite: b.shrunkReward
    }));

  return {
    rateBpm: +rate.toFixed(2),
    exhaleRatio,
    source: 'MANUAL',
    timestamp: nowMs,
    steps
  };
}

export interface ImportMergeResult {
  ok: boolean;
  importedCount: number;
  merged: CoherenceSessionRecord[];
  error?: 'PARSE_ERROR' | 'EMPTY';
}

const VALID_BUCKETS = new Set<CircadianBucket>(CIRCADIAN_BUCKETS);
const VALID_TAGS = new Set<SessionContextTag>([...SESSION_CONTEXT_TAGS, 'Auto', 'Dyadic']);
const VALID_SOURCES = new Set<CoherenceSourceMetricType>([
  'SPECTRAL',
  'RESONANCE_SCAN',
  'MAYER',
  'CPC',
  'DYADIC'
]);

function clampNum(v: unknown, min: number, max: number, fb: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fb;
}

/**
 * Parses, validates, sanitizes, deduplicates, and merges an imported JSON
 * coherence memory archive without corrupting existing records.
 */
export function parseAndMergeCoherenceImport(
  rawJson: string,
  existingRecords: readonly CoherenceSessionRecord[],
  maxRecords: number = 200
): ImportMergeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, importedCount: 0, merged: [...existingRecords], error: 'PARSE_ERROR' };
  }

  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { records?: unknown[] }).records)
      ? ((parsed as { records: unknown[] }).records)
      : [];

  const sanitized: CoherenceSessionRecord[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const ts = Number(item.timestamp);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    // A session is its coherence and its RMSSD; a number that is missing is never made up
    if (typeof item.coherenceScore !== 'number' || typeof item.rmssd !== 'number') continue;

    const bucketCandidate = String(item.circadianBucket || '') as CircadianBucket;
    const bucket: CircadianBucket = VALID_BUCKETS.has(bucketCandidate)
      ? bucketCandidate
      : getCircadianBucket(new Date(ts));

    const tagCandidate =
      typeof item.tag === 'string' && VALID_TAGS.has(item.tag as SessionContextTag)
        ? (item.tag as SessionContextTag)
        : undefined;

    const capCandidate =
      item.captureMode === 'settled' ||
      item.captureMode === 'instant' ||
      item.captureMode === 'auto'
        ? item.captureMode
        : undefined;

    const rawCad =
      item.breathCadenceBpm === null || item.breathCadenceBpm === undefined
        ? NaN
        : Number(item.breathCadenceBpm);
    const cleanCad = isValidPacedCadence(rawCad) ? +rawCad.toFixed(1) : null;

    const srcCandidate =
      typeof item.sourceMetricType === 'string' &&
      VALID_SOURCES.has(item.sourceMetricType as CoherenceSourceMetricType)
        ? (item.sourceMetricType as CoherenceSourceMetricType)
        : undefined;

    sanitized.push({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `imp-${Math.round(ts)}-${i}`,
      timestamp: Math.round(ts),
      circadianBucket: bucket,
      bpm: Math.round(clampNum(item.bpm ?? NaN, 30, 220, 0)),
      rmssd: +clampNum(item.rmssd, 0, 350, 0).toFixed(1),
      coherenceScore: Math.round(clampNum(item.coherenceScore, 0, 100, 0)),
      syntropyIndex: Math.round(clampNum(item.syntropyIndex, 0, 100, 0)),
      breathCadenceBpm: cleanCad,
      sourceMetricType: srcCandidate,
      tag: tagCandidate,
      captureMode: capCandidate,
      note: typeof item.note === 'string' && item.note.trim() ? item.note.trim().slice(0, 200) : undefined
    });
  }

  if (sanitized.length === 0) {
    return { ok: false, importedCount: 0, merged: [...existingRecords], error: 'EMPTY' };
  }

  const dedupMap = new Map<string, CoherenceSessionRecord>();
  for (const rec of sanitized) {
    if (!dedupMap.has(rec.id)) dedupMap.set(rec.id, rec);
  }
  for (const rec of existingRecords) {
    if (!dedupMap.has(rec.id)) dedupMap.set(rec.id, rec);
  }

  const merged = Array.from(dedupMap.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, maxRecords);

  return {
    ok: true,
    importedCount: sanitized.length,
    merged
  };
}

export interface TrendPlotCache {
  count: number;
  xNorm: Float32Array;
  cohPct: Float32Array;
  rmssdMs: Float32Array;
  synPct: Float32Array;
  seriesMaxRmssd: number;
  labelIndices: number[];
  shortTimeLabels: string[];
}

/**
 * Precomputes typed-array normalized series geometry outside the 60 fps rAF draw loop
 * so CanvasStage rendering performs zero per-frame allocations or array scans.
 */
export function buildTrendPlotCache(series: readonly CoherenceSessionRecord[]): TrendPlotCache {
  const n = series.length;
  const xNorm = new Float32Array(n);
  const cohPct = new Float32Array(n);
  const rmssdMs = new Float32Array(n);
  const synPct = new Float32Array(n);
  const shortTimeLabels: string[] = new Array(n);

  let maxR = 0;
  for (let i = 0; i < n; i++) {
    const rec = series[i];
    xNorm[i] = n > 1 ? i / (n - 1) : 0.5;
    cohPct[i] = Math.max(0, Math.min(100, rec.coherenceScore));
    const r = Math.max(0, rec.rmssd);
    rmssdMs[i] = r;
    if (r > maxR) maxR = r;
    synPct[i] = Math.max(0, Math.min(100, rec.syntropyIndex));
    shortTimeLabels[i] = new Date(rec.timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  const labelIndices =
    n <= 4
      ? Array.from({ length: n }, (_, idx) => idx)
      : [0, Math.floor((n - 1) / 2), n - 1];

  return {
    count: n,
    xNorm,
    cohPct,
    rmssdMs,
    synPct,
    seriesMaxRmssd: maxR,
    labelIndices,
    shortTimeLabels
  };
}

export interface ArchiveHighlights {
  totalRuns: number;
  pacedRuns: number;
  coveredWindows: number;
  bestCoherence: number | null;
  bestRmssd: number | null;
}

export function computeArchiveHighlights(records: readonly CoherenceSessionRecord[]): ArchiveHighlights {
  if (records.length === 0) {
    return {
      totalRuns: 0,
      pacedRuns: 0,
      coveredWindows: 0,
      bestCoherence: null,
      bestRmssd: null
    };
  }
  const windows = new Set<CircadianBucket>();
  let pacedRuns = 0;
  let bestCoh = -Infinity;
  let bestRmssd = -Infinity;

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    windows.add(r.circadianBucket);
    if (isValidPacedCadence(r.breathCadenceBpm)) pacedRuns++;
    if (r.coherenceScore > bestCoh) bestCoh = r.coherenceScore;
    if (r.rmssd > bestRmssd) bestRmssd = r.rmssd;
  }

  return {
    totalRuns: records.length,
    pacedRuns,
    coveredWindows: windows.size,
    bestCoherence: Number.isFinite(bestCoh) ? Math.round(bestCoh) : null,
    bestRmssd: Number.isFinite(bestRmssd) ? +bestRmssd.toFixed(1) : null
  };
}
