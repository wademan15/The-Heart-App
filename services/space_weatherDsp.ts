/**
 * Pure DSP, Real-Hardware Logging Guard, Warmup Aggregation, Empirical Kp-Band
 * Comparison, Provenance Resolution, and Precomputed Canvas Geometry for
 * SpaceWeatherModule & SpaceWeatherObservatory.
 *
 * Guarantees:
 * - Zero DOM or localStorage side effects (100% pure & unit-testable in Node).
 * - Demo heart simulator (`isSimulating`), disconnected hardware (`isConnected === false`),
 *   poor SQI (`epochRejected` or `artifactRate > 0.20`), stale/empty RR feeds, and
 *   simulated space-weather scenarios NEVER qualify to persist into the real Geo-HRV journal.
 * - Precomputed typed-array plot caches eliminate per-frame allocations in the 60 fps canvas loop
 *   while preserving strict telemetry null-gap segmentation (never bridging missing L1 data).
 */

import type { KpPoint, SnapshotSource, SolarWindPoint } from './spaceWeather.ts';
import {
  type GeoHrvEntry,
  type KpBandStats,
  MIN_KP_BAND_SAMPLES,
  summarizeByKpBand
} from './spaceWeatherJournal.ts';

export const ARTIFACT_RATE_THRESHOLD = 0.20;
export const SIGNAL_STALE_MS = 10_000;
export const HRV_SAMPLE_MS = 5_000;
export const HRV_SETTLE_MS = 2 * 60 * 1000;
export const MIN_SETTLE_SAMPLES = 3;
export const AUTO_LOG_GAP_MS = 3 * 60 * 60 * 1000;

export type MetricProvenanceTag = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export interface HrvSettleSample {
  t: number;
  coherence: number;
  rmssd: number | null;
  vlfPct: number;
  schumann: number;
}

export interface SettledHrvSummary {
  t: number;
  coherence: number;
  rmssd: number | null;
  vlfPct: number;
  schumann: number;
  sampleCount: number;
  spanMs: number;
}

export interface HrvWindowEvaluation {
  prunedSamples: HrvSettleSample[];
  sampleCount: number;
  spanMs: number;
  warmupPct: number;
  warmupRemainingSec: number;
  isSettled: boolean;
  settledAvg: SettledHrvSummary | null;
}

export type SpaceWeatherGuardReason =
  | 'READY'
  | 'SIMULATION_ACTIVE'
  | 'SENSOR_OFFLINE'
  | 'SQI_REJECTED'
  | 'FEED_STALE'
  | 'NO_SIGNAL'
  | 'SIMULATED_WEATHER'
  | 'NO_NOAA_DATA'
  | 'WARMING_UP';

export interface SpaceWeatherGuardInput {
  isSimulating: boolean;
  /** Optional BLE connection flag from App.tsx; explicit false strictly blocks persistence. */
  isConnected?: boolean;
  epochRejected: boolean;
  artifactRate: number;
  isFeedStale: boolean;
  hasSignal: boolean;
  snapshotSource: SnapshotSource | null;
  kpIndex: number | null;
  isSettled: boolean;
  warmupPct: number;
  warmupRemainingSec: number;
}

export interface SpaceWeatherGuardResult {
  isHardwareLive: boolean;
  signalNoisy: boolean;
  isNoaaLoggable: boolean;
  canAccumulateHrv: boolean;
  canLogJournal: boolean;
  canShowLiveHrv: boolean;
  warmupPct: number;
  warmupRemainingSec: number;
  reason: SpaceWeatherGuardReason;
}

export interface ObservedGeoDeltaResult {
  ready: boolean;
  bandLabel: string;
  comparisonKind: 'STORM_VS_QUIET' | 'ACTIVE_VS_QUIET' | 'INSUFFICIENT';
  cohDelta: number | null;
  rmssdDelta: number | null;
  pooledCohSd: number | null;
  nQuiet: number;
  nActive: number;
  nStorm: number;
  nCompare: number;
  vlfPct: number | null;
}

export interface SpaceWeatherProvenanceMap {
  kp: MetricProvenanceTag;
  wind: MetricProvenanceTag;
  bz: MetricProvenanceTag;
  personalDelta: MetricProvenanceTag;
  liveHrv: MetricProvenanceTag;
}

export interface RecommendedBreathGuidance {
  rateBpm: number;
  inhaleFrac: number;
  exhaleFrac: number;
  usesPersonalRf: boolean;
  reason: 'ELEVATED_GEO' | 'SOUTHWARD_BZ' | 'QUIET_BASELINE';
}

export interface ContiguousSegment {
  ts: Float64Array;
  vs: Float64Array;
  indices: Int32Array;
}

export interface KpPlotCache {
  points: KpPoint[];
  t0: number;
  t1: number;
  maxKp: number;
  stormSlots: number;
  observedCount: number;
  estimatedCount: number;
  predictedCount: number;
}

export interface WindPlotCache {
  points: SolarWindPoint[];
  t0: number;
  t1: number;
  sMin: number;
  sMax: number;
  bAbs: number;
  speedSegments: ContiguousSegment[];
  bzSegments: ContiguousSegment[];
  latestSpeedIdx: number;
  latestBzIdx: number;
}

export interface HrvScatterPoint {
  entry: GeoHrvEntry;
  clampedKp: number;
  coherence: number;
}

export interface HrvPlotCache {
  points: HrvScatterPoint[];
  bandStats: KpBandStats[];
}

/** High-contrast Kp color ramp tuned cleanly for both Dark and Light themes. */
export function kpColorFor(kp: number, isDarkMode = true): string {
  if (kp >= 5) return isDarkMode ? '#f43f5e' : '#e11d48';
  if (kp >= 4) return isDarkMode ? '#f59e0b' : '#d97706';
  if (kp >= 3) return isDarkMode ? '#eab308' : '#b45309';
  return isDarkMode ? '#10b981' : '#059669';
}

/**
 * Evaluates strict real-hardware-only logging, rolling HRV settle accumulation,
 * SQI artifact gating, and NOAA data authenticity checks.
 */
export function evaluateSpaceWeatherGuard(input: SpaceWeatherGuardInput): SpaceWeatherGuardResult {
  const cleanArtifactRate = Number.isFinite(input.artifactRate)
    ? Math.max(0, input.artifactRate)
    : 0;
  const signalNoisy = Boolean(input.epochRejected) || cleanArtifactRate > ARTIFACT_RATE_THRESHOLD;
  const hardwareConnected = input.isConnected !== false;
  const isHardwareLive = hardwareConnected && !input.isSimulating && input.hasSignal;
  const isNoaaLoggable =
    (input.snapshotSource === 'NOAA_LIVE' || input.snapshotSource === 'CACHED') &&
    typeof input.kpIndex === 'number' &&
    Number.isFinite(input.kpIndex);

  const canAccumulateHrv = isHardwareLive && !signalNoisy && !input.isFeedStale;
  const canShowLiveHrv = canAccumulateHrv;
  const canLogJournal = canAccumulateHrv && isNoaaLoggable && input.isSettled;

  let reason: SpaceWeatherGuardReason = 'READY';
  if (input.isSimulating) {
    reason = 'SIMULATION_ACTIVE';
  } else if (input.isConnected === false) {
    reason = 'SENSOR_OFFLINE';
  } else if (signalNoisy) {
    reason = 'SQI_REJECTED';
  } else if (input.isFeedStale) {
    reason = 'FEED_STALE';
  } else if (!input.hasSignal) {
    reason = 'NO_SIGNAL';
  } else if (input.snapshotSource === 'SIMULATED') {
    reason = 'SIMULATED_WEATHER';
  } else if (!isNoaaLoggable) {
    reason = 'NO_NOAA_DATA';
  } else if (!input.isSettled) {
    reason = 'WARMING_UP';
  }

  return {
    isHardwareLive,
    signalNoisy,
    isNoaaLoggable,
    canAccumulateHrv,
    canLogJournal,
    canShowLiveHrv,
    warmupPct: Math.max(0, Math.min(100, Math.round(input.warmupPct))),
    warmupRemainingSec: Math.max(0, Math.ceil(input.warmupRemainingSec)),
    reason
  };
}

/**
 * Prunes and evaluates the rolling 2-minute real-hardware HRV settle window.
 * Never returns a misleading zero average during warmup or when empty.
 */
export function computeSettledHrvWindow(
  samples: readonly HrvSettleSample[],
  nowMs: number,
  settleMs = HRV_SETTLE_MS,
  sampleMs = HRV_SAMPLE_MS
): HrvWindowEvaluation {
  const minTime = nowMs - settleMs;
  const pruned = samples
    .filter(
      s =>
        Number.isFinite(s.t) &&
        s.t >= minTime &&
        s.t <= nowMs + sampleMs &&
        Number.isFinite(s.coherence) &&
        s.coherence > 0
    )
    .sort((a, b) => a.t - b.t);

  if (pruned.length === 0) {
    return {
      prunedSamples: [],
      sampleCount: 0,
      spanMs: 0,
      warmupPct: 0,
      warmupRemainingSec: Math.ceil(settleMs / 1000),
      isSettled: false,
      settledAvg: null
    };
  }

  const readySpanMs = Math.max(sampleMs, settleMs - sampleMs * 2);
  const spanMs = Math.max(0, nowMs - pruned[0].t);
  const warmupPct = Math.max(0, Math.min(100, (spanMs / readySpanMs) * 100));
  const warmupRemainingSec = Math.max(0, Math.ceil((readySpanMs - spanMs) / 1000));
  const isSettled = pruned.length >= MIN_SETTLE_SAMPLES && spanMs >= readySpanMs;

  if (!isSettled) {
    return {
      prunedSamples: pruned,
      sampleCount: pruned.length,
      spanMs,
      warmupPct,
      warmupRemainingSec,
      isSettled: false,
      settledAvg: null
    };
  }

  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const validRmssd = pruned
    .map(s => s.rmssd)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);

  return {
    prunedSamples: pruned,
    sampleCount: pruned.length,
    spanMs,
    warmupPct: 100,
    warmupRemainingSec: 0,
    isSettled: true,
    settledAvg: {
      t: nowMs,
      coherence: Math.round(mean(pruned.map(s => s.coherence))),
      rmssd: validRmssd.length > 0 ? Math.round(mean(validRmssd)) : null,
      vlfPct: Math.round(
        Math.max(0, Math.min(100, mean(pruned.map(s => s.vlfPct))))
      ),
      schumann: Math.round(mean(pruned.map(s => s.schumann))),
      sampleCount: pruned.length,
      spanMs
    }
  };
}

function computePooledSd(
  n1: number,
  sd1: number | null,
  n2: number,
  sd2: number | null
): number | null {
  if (sd1 === null || sd2 === null || n1 < 2 || n2 < 2) return null;
  const denom = n1 + n2 - 2;
  if (denom <= 0) return null;
  const num = (n1 - 1) * sd1 * sd1 + (n2 - 1) * sd2 * sd2;
  const val = Math.sqrt(Math.max(0, num / denom));
  return Number.isFinite(val) ? val : null;
}

/**
 * Computes empirical personal HRV delta between Quiet (Kp < 4) and Storm (Kp >= 5)
 * or Active (4 <= Kp < 5) journal entries. Strictly requires >= 3 logged sessions
 * per compared band and applies zero synthetic storm penalty.
 */
export function computeObservedGeoDelta(
  bandStats: readonly KpBandStats[],
  spectralVlfPower: number,
  spectralTotalPower: number,
  allowLiveVlf: boolean
): ObservedGeoDeltaResult {
  const vlfPct =
    allowLiveVlf &&
    Number.isFinite(spectralTotalPower) &&
    spectralTotalPower > 0 &&
    Number.isFinite(spectralVlfPower) &&
    spectralVlfPower >= 0
      ? Math.max(0, Math.min(1, spectralVlfPower / spectralTotalPower))
      : null;

  const quiet = bandStats.find(b => b.label === 'Quiet');
  const active = bandStats.find(b => b.label === 'Active');
  const storm = bandStats.find(b => b.label === 'Storm');

  const nQuiet = quiet?.n ?? 0;
  const nActive = active?.n ?? 0;
  const nStorm = storm?.n ?? 0;

  if (
    quiet?.comparable &&
    storm?.comparable &&
    quiet.coherenceMean !== null &&
    storm.coherenceMean !== null
  ) {
    const cohDelta = storm.coherenceMean - quiet.coherenceMean;
    const rmssdDelta =
      quiet.rmssdMean !== null && storm.rmssdMean !== null
        ? storm.rmssdMean - quiet.rmssdMean
        : null;
    return {
      ready: true,
      bandLabel: 'Storm vs Quiet',
      comparisonKind: 'STORM_VS_QUIET',
      cohDelta,
      rmssdDelta,
      pooledCohSd: computePooledSd(quiet.n, quiet.coherenceSd, storm.n, storm.coherenceSd),
      nQuiet,
      nActive,
      nStorm,
      nCompare: storm.n,
      vlfPct
    };
  }

  if (
    quiet?.comparable &&
    active?.comparable &&
    quiet.coherenceMean !== null &&
    active.coherenceMean !== null
  ) {
    const cohDelta = active.coherenceMean - quiet.coherenceMean;
    const rmssdDelta =
      quiet.rmssdMean !== null && active.rmssdMean !== null
        ? active.rmssdMean - quiet.rmssdMean
        : null;
    return {
      ready: true,
      bandLabel: 'Active vs Quiet',
      comparisonKind: 'ACTIVE_VS_QUIET',
      cohDelta,
      rmssdDelta,
      pooledCohSd: computePooledSd(quiet.n, quiet.coherenceSd, active.n, active.coherenceSd),
      nQuiet,
      nActive,
      nStorm,
      nCompare: active.n,
      vlfPct
    };
  }

  return {
    ready: false,
    bandLabel: `Need >=${MIN_KP_BAND_SAMPLES} entries/band`,
    comparisonKind: 'INSUFFICIENT',
    cohDelta: null,
    rmssdDelta: null,
    pooledCohSd: null,
    nQuiet,
    nActive,
    nStorm,
    nCompare: nStorm,
    vlfPct
  };
}

/**
 * Resolves explicit provenance badges so simulated presets, missing NOAA feeds,
 * and simulated/disconnected HRV are NEVER labeled MEASURED.
 */
export function computeSpaceWeatherProvenance(input: {
  source: SnapshotSource | null;
  kpIndex: number | null;
  solarWindSpeedKmS: number | null;
  imfBzNt: number | null;
  isHardwareLive: boolean;
  signalNoisy: boolean;
}): SpaceWeatherProvenanceMap {
  const realNoaa = input.source === 'NOAA_LIVE' || input.source === 'CACHED';
  return {
    kp: realNoaa && input.kpIndex !== null ? 'MEASURED' : 'MODEL',
    wind: realNoaa && input.solarWindSpeedKmS !== null ? 'MEASURED' : 'MODEL',
    bz: realNoaa && input.imfBzNt !== null ? 'MEASURED' : 'MODEL',
    personalDelta: 'EXPLORATORY',
    liveHrv: input.isHardwareLive && !input.signalNoisy ? 'MEASURED' : 'MODEL'
  };
}

/**
 * Computes pacing guidance for the single unified central Breath Pacer.
 * Honors any user-calibrated personal resonance frequency (4.5-7.0 breaths/min),
 * switching to a gentler 40/60 long-exhale profile when geomagnetic activity is elevated.
 */
export function computeRecommendedBreathGuidance(
  kpIndex: number | null,
  imfBzNt: number | null,
  savedPersonalRfBpm: number | null
): RecommendedBreathGuidance {
  const hasPersonal =
    typeof savedPersonalRfBpm === 'number' &&
    Number.isFinite(savedPersonalRfBpm) &&
    savedPersonalRfBpm >= 4.5 &&
    savedPersonalRfBpm <= 7.0;

  const elevatedGeo = kpIndex !== null && kpIndex >= 4.0;
  const southwardBz = imfBzNt !== null && imfBzNt < -4.0;

  const rateBpm = hasPersonal
    ? Math.round(savedPersonalRfBpm * 10) / 10
    : elevatedGeo || southwardBz
      ? 5.5
      : 6.0;

  const inhaleFrac = elevatedGeo || southwardBz ? 0.40 : 0.42;
  const reason: RecommendedBreathGuidance['reason'] = elevatedGeo
    ? 'ELEVATED_GEO'
    : southwardBz
      ? 'SOUTHWARD_BZ'
      : 'QUIET_BASELINE';

  return {
    rateBpm,
    inhaleFrac,
    exhaleFrac: +(1 - inhaleFrac).toFixed(2),
    usesPersonalRf: hasPersonal,
    reason
  };
}

/**
 * Precomputes Kp histogram bounds and category summary outside the 60 fps draw loop.
 */
export function buildKpPlotCache(kpHistory: readonly KpPoint[]): KpPlotCache {
  if (kpHistory.length === 0) {
    return {
      points: [],
      t0: 0,
      t1: 0,
      maxKp: 0,
      stormSlots: 0,
      observedCount: 0,
      estimatedCount: 0,
      predictedCount: 0
    };
  }
  const THREE_H = 3 * 3600000;
  const points = [...kpHistory];
  const t0 = points[0].t;
  const t1 = Math.max(t0 + THREE_H, points[points.length - 1].t + THREE_H);
  let maxKp = 0;
  let stormSlots = 0;
  let observedCount = 0;
  let estimatedCount = 0;
  let predictedCount = 0;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.kp > maxKp) maxKp = pt.kp;
    if (pt.kp >= 5) stormSlots++;
    if (pt.kind === 'observed') observedCount++;
    else if (pt.kind === 'estimated') estimatedCount++;
    else predictedCount++;
  }

  return {
    points,
    t0,
    t1,
    maxKp,
    stormSlots,
    observedCount,
    estimatedCount,
    predictedCount
  };
}

function extractContiguousSegments(
  points: readonly SolarWindPoint[],
  pick: (pt: SolarWindPoint) => number | null
): { segments: ContiguousSegment[]; latestIdx: number } {
  const segments: ContiguousSegment[] = [];
  let latestIdx = -1;
  let segStart = -1;

  for (let i = 0; i <= points.length; i++) {
    const val = i < points.length ? pick(points[i]) : null;
    const valid = val !== null && Number.isFinite(val);
    if (valid) {
      latestIdx = i;
      if (segStart === -1) segStart = i;
    } else if (segStart !== -1) {
      const len = i - segStart;
      const ts = new Float64Array(len);
      const vs = new Float64Array(len);
      const indices = new Int32Array(len);
      for (let j = 0; j < len; j++) {
        const idx = segStart + j;
        ts[j] = points[idx].t;
        vs[j] = pick(points[idx]) as number;
        indices[j] = idx;
      }
      segments.push({ ts, vs, indices });
      segStart = -1;
    }
  }

  return { segments, latestIdx };
}

/**
 * Precomputes contiguous non-null telemetry segments and axis bounds for L1 Solar Wind
 * and IMF Bz outside the 60 fps draw loop. Telemetry gaps (nulls) are strictly preserved.
 */
export function buildWindPlotCache(windTrend: readonly SolarWindPoint[]): WindPlotCache {
  if (windTrend.length < 2) {
    return {
      points: [...windTrend],
      t0: windTrend[0]?.t ?? 0,
      t1: windTrend[windTrend.length - 1]?.t ?? 0,
      sMin: 300,
      sMax: 600,
      bAbs: 5,
      speedSegments: [],
      bzSegments: [],
      latestSpeedIdx: -1,
      latestBzIdx: -1
    };
  }

  const points = [...windTrend];
  const t0 = points[0].t;
  const t1 = Math.max(t0 + 1, points[points.length - 1].t);

  let minSpeed = Infinity;
  let maxSpeed = -Infinity;
  let maxAbsBz = 0;

  for (let i = 0; i < points.length; i++) {
    const sp = points[i].speed;
    if (sp !== null && Number.isFinite(sp)) {
      if (sp < minSpeed) minSpeed = sp;
      if (sp > maxSpeed) maxSpeed = sp;
    }
    const bz = points[i].bz;
    if (bz !== null && Number.isFinite(bz)) {
      const a = Math.abs(bz);
      if (a > maxAbsBz) maxAbsBz = a;
    }
  }

  const sMin = Number.isFinite(minSpeed) ? Math.floor((minSpeed - 20) / 50) * 50 : 300;
  const rawMax = Number.isFinite(maxSpeed) ? Math.ceil((maxSpeed + 20) / 50) * 50 : 600;
  const sMax = Math.max(sMin + 50, rawMax);
  const bAbs = Math.max(5, Math.ceil(maxAbsBz / 5) * 5);

  const { segments: speedSegments, latestIdx: latestSpeedIdx } = extractContiguousSegments(
    points,
    p => p.speed
  );
  const { segments: bzSegments, latestIdx: latestBzIdx } = extractContiguousSegments(
    points,
    p => p.bz
  );

  return {
    points,
    t0,
    t1,
    sMin,
    sMax,
    bAbs,
    speedSegments,
    bzSegments,
    latestSpeedIdx,
    latestBzIdx
  };
}

/**
 * Deterministic ID hash jitter clamped strictly within [0, 9] Kp plus cached band means/SDs
 * computed once per journal update instead of every canvas animation frame.
 */
export function buildHrvPlotCache(entries: readonly GeoHrvEntry[]): HrvPlotCache {
  const points: HrvScatterPoint[] = entries.map(entry => {
    let hsh = 0;
    for (let i = 0; i < entry.id.length; i++) {
      hsh = (hsh * 31 + entry.id.charCodeAt(i)) | 0;
    }
    const jitter = ((hsh % 100) / 100) * 0.25;
    const clampedKp = Math.max(0, Math.min(9, entry.kp + jitter));
    const coherence = Math.max(0, Math.min(100, entry.coherence));
    return { entry, clampedKp, coherence };
  });

  const bandStats = summarizeByKpBand(entries as GeoHrvEntry[]);
  return { points, bandStats };
}
