/**
 * Pure DSP, EMA Smoothing, Warmup/SQI Gate, Hardware-Only Persistence Guard,
 * Provenance Resolver, Unified Breath Context, Responsive Stage Layout, and
 * Series Cache Helpers for the Multi-Scale Entropy & Resilience (`resilience`) module.
 *
 * Strictly zero DOM / browser globals (except optional injected StorageLike) so unit
 * tests execute natively in Node `--experimental-strip-types`.
 */

import type {
  AdvancedComplexityMetrics,
  BreathPhase,
  CimvaCsdMetrics,
  MSEMetrics
} from '../types.ts';

export const RESILIENCE_STORAGE_KEY = 'heart.resilience.v2';
export const RESILIENCE_SCALES = 5;
export const RESILIENCE_SCALE_GRID: readonly number[] = [0, 1, 2, 3, 4];
export const RESILIENCE_FUZZY_MAX_SCALE = 20;
export const RESILIENCE_MIN_BEATS_REQUIRED = 120;
export const RESILIENCE_MAX_LOG = 200;
export const RESILIENCE_TREND_POINTS = 40;
export const RESILIENCE_AUTO_LOG_MS = 10 * 60 * 1000;
export const RESILIENCE_AUTO_LOG_MIN_BEATS = 300;
export const RESILIENCE_MIN_BAND_N = 5;
export const RESILIENCE_EMA_ALPHA = 0.4;
export const RESILIENCE_LEVEL_THRESHOLDS: readonly [number, number] = [0.6, 1.1];
export const RESILIENCE_HYSTERESIS = 0.06;
export const RESILIENCE_P_SIG = 0.05;
export const RESILIENCE_ARTIFACT_GATE_RATE = 0.2;
export const RESILIENCE_SIGNAL_STALE_MS = 12_000;
export const RESILIENCE_BEAT_STALE_MS = 8_000;
export const RESILIENCE_SPLIT_BREAKPOINT = 520;

export type ResilienceViewMode = 'FUZZY_CSD' | 'SPLIT' | 'CURVE' | 'CANOPY';
/** 0 collecting · 1 low · 2 mid · 3 high · 4 no temporal structure (indistinguishable from shuffled beats) */
export type ResilienceStatusLevel = 0 | 1 | 2 | 3 | 4;
export type ResilienceLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type ResilienceProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type ResilienceMetricKind = 'DIRECT_SIGNAL' | 'MODEL' | 'EXPLORATORY';
export type ResilienceWarmupStage = 'WAITING' | 'COLLECTING' | 'PARTIAL_SCALES' | 'READY';
export type ResiliencePersistenceReason =
  | 'OK'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'STALE_SIGNAL'
  | 'SQI_GATED'
  | 'WARMUP'
  | 'UNSTRUCTURED';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ResilienceAnchorRecord {
  entropy: number[];
  ci: number;
  ts: number;
  /** True when held only in memory during demo/offline mode (never written to localStorage). */
  ephemeral?: boolean;
}

export interface ResilienceLogRecord {
  ts: number;
  ci: number;
  meanSe: number;
  /** Across-scale slope advantage over the shuffled surrogate (entropy per scale). */
  persistence: number | null;
  beats: number;
  /** Saved silently by the module (at most once per 10 min) rather than by the Log button. */
  auto?: boolean;
}

export interface StoredResilience {
  anchor: ResilienceAnchorRecord | null;
  log: ResilienceLogRecord[];
}

export interface ResilienceDisplayState {
  entropy: number[];
  valid: boolean[];
  surrogate: number[];
  surLo: number[];
  surHi: number[];
  surValid: boolean[];
  /** null until all five scales are defined: a partial sum would read as falsely low. */
  ci: number | null;
  meanSe: number;
  persistence: number | null;
  persistenceSig: boolean;
  /** null = not testable yet, true = tau1 entropy below every shuffle. */
  structured: boolean | null;
  surrogateCount: number;
  beats: number;
  artifactPct: number;
  level: ResilienceStatusLevel;
  computedAt: number;
}

export interface ResilienceFlipCounters {
  structured: number;
  persistence: number;
}

export interface ResiliencePersonalBand {
  mean: number;
  sd: number;
  n: number;
}

export interface ResilienceQualityInput {
  beats: number;
  valid: boolean[];
  lastUpdateWallMs: number;
  nowMs: number;
  lastBeatTime?: number;
  epochRejected?: boolean;
  artifactRate?: number;
  internalArtifactPct?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen?: boolean;
}

export interface ResilienceQualityState {
  hasSignal: boolean;
  isSignalFresh: boolean;
  isHardwareLive: boolean;
  sqiGated: boolean;
  effectiveArtifactPct: number;
  warmupStage: ResilienceWarmupStage;
  warmupPct: number;
  validScales: number;
  beatsNeeded: number;
}

export interface ResiliencePersistenceGuardInput {
  isConnected?: boolean;
  isSimulating?: boolean;
  isSignalFresh: boolean;
  sqiGated: boolean;
  ciDefined: boolean;
  unstructured: boolean;
}

export interface ResiliencePersistenceGuardResult {
  allowed: boolean;
  reason: ResiliencePersistenceReason;
}

export interface ResilienceBreathContextInput {
  bridgeRunning?: boolean;
  bridgeRateBpm?: number;
  bridgeMetaText?: string;
  bridgePhaseLabel?: string;
  bridgeOrbScale?: number;
  isPacerRunning?: boolean;
  pacerPhase?: BreathPhase;
  pacerProgress?: number;
  breathConfig?: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  chestRespBpm?: number;
}

export interface ResilienceBreathContext {
  source: 'PACER' | 'CHEST_ACC' | 'NONE';
  isPaced: boolean;
  rateBpm: number | null;
  phaseLabel: string | null;
  normalizedSwell: number | null;
}

export interface ResiliencePanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  headerY: number;
  footerY: number;
}

export interface ResilienceStageLayout {
  stacked: boolean;
  primary: ResiliencePanelRect;
  secondary: ResiliencePanelRect;
  divider: { x1: number; y1: number; x2: number; y2: number } | null;
}

export interface PreparedFuzzySeries {
  ready: boolean;
  scales: Float32Array;
  values: Float32Array;
  valid: boolean[];
  validCount: number;
  hasScale6Plus: boolean;
  area1to5: number;
  area6to20: number;
}

export interface PreparedCimvaSeries {
  ready: boolean;
  count: number;
  lag1Ac: Float32Array;
  ts: Float64Array;
  minAc: number;
  maxAc: number;
  latestAc: number;
  riskLevel: CimvaCsdMetrics['csdRiskLevel'];
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Storage unavailable
  }
  return null;
}

export function createInitialResilienceDisplay(): ResilienceDisplayState {
  return {
    entropy: [0, 0, 0, 0, 0],
    valid: [false, false, false, false, false],
    surrogate: [0, 0, 0, 0, 0],
    surLo: [0, 0, 0, 0, 0],
    surHi: [0, 0, 0, 0, 0],
    surValid: [false, false, false, false, false],
    ci: null,
    meanSe: 0,
    persistence: null,
    persistenceSig: false,
    structured: null,
    surrogateCount: 0,
    beats: 0,
    artifactPct: 0,
    level: 0,
    computedAt: 0
  };
}

export function createInitialFlipCounters(): ResilienceFlipCounters {
  return { structured: 0, persistence: 0 };
}

/**
 * Hysteresis-stabilized resilience status classification.
 * Level 4 (noise-like / unstructured) takes precedence over raw entropy magnitude because
 * uncorrelated white noise scores highest on Sample Entropy without true multiscale structure.
 */
export function nextResilienceLevel(
  prev: ResilienceStatusLevel,
  meanSe: number,
  calibrating: boolean,
  unstructured: boolean
): ResilienceStatusLevel {
  if (calibrating || !Number.isFinite(meanSe)) return 0;
  if (unstructured) return 4;
  const effectivePrev: ResilienceStatusLevel = prev === 4 ? 0 : prev;
  const raw: ResilienceStatusLevel =
    meanSe >= RESILIENCE_LEVEL_THRESHOLDS[1]
      ? 3
      : meanSe >= RESILIENCE_LEVEL_THRESHOLDS[0]
        ? 2
        : 1;
  if (effectivePrev === 0 || raw === effectivePrev) return raw;
  if (raw > effectivePrev) {
    const boundary = RESILIENCE_LEVEL_THRESHOLDS[effectivePrev - 1];
    return meanSe >= boundary + RESILIENCE_HYSTERESIS ? raw : effectivePrev;
  }
  const boundary = RESILIENCE_LEVEL_THRESHOLDS[effectivePrev - 2];
  return meanSe <= boundary - RESILIENCE_HYSTERESIS ? raw : effectivePrev;
}

/**
 * Detects session resets, cleared buffers, or preset switches so stale entropy curves,
 * surrogate envelopes, and fluid springs are wiped cleanly rather than lingering across sessions.
 */
export function shouldResetResilienceState(
  prevBeats: number,
  nextMse: MSEMetrics | undefined,
  rrIntervalsLength?: number
): boolean {
  if (rrIntervalsLength !== undefined && rrIntervalsLength === 0) return true;
  if (!nextMse) return prevBeats > 0;
  const nextBeats = Number.isFinite(nextMse.beatsUsed ?? NaN) ? (nextMse.beatsUsed as number) : 0;
  if (nextBeats === 0 && prevBeats > 0) return true;
  // Sharp drop in clean beat count (> 20 beats) indicates reset or source change
  if (prevBeats >= 30 && nextBeats < prevBeats - 20) return true;
  // Engine had full scales and dropped back to empty entropy vector
  if (prevBeats >= RESILIENCE_MIN_BEATS_REQUIRED && (!nextMse.entropy || nextMse.entropy.length === 0)) {
    return true;
  }
  return false;
}

/**
 * Pure EMA + two-update verdict settling transition for live RCMSE metrics.
 * When `sqiGated` is true, display entropy/surrogate/level are frozen so noisy bursts
 * never corrupt the displayed curve or status while still refreshing artifact metadata.
 */
export function stepResilienceDisplay(
  prev: ResilienceDisplayState,
  prevFlips: ResilienceFlipCounters,
  mse: MSEMetrics,
  opts: { nowMs: number; sqiGated?: boolean }
): { display: ResilienceDisplayState; flips: ResilienceFlipCounters } {
  const at = Number.isFinite(mse.computedAt ?? NaN) && (mse.computedAt ?? 0) > 0
    ? (mse.computedAt as number)
    : opts.nowMs;
  const beats = Number.isFinite(mse.beatsUsed ?? NaN) ? Math.max(0, mse.beatsUsed as number) : 0;
  const artifactPct = Number.isFinite(mse.artifactPct ?? NaN)
    ? clamp(mse.artifactPct as number, 0, 100)
    : prev.artifactPct;

  if (opts.sqiGated) {
    return {
      display: {
        ...prev,
        beats,
        artifactPct,
        computedAt: at
      },
      flips: { ...prevFlips }
    };
  }

  const n = RESILIENCE_SCALES;
  const pick = (arr: number[] | undefined) =>
    Array.from({ length: n }, (_, i) => {
      const v = arr?.[i];
      return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
    });

  const ent = pick(mse.entropy);
  const valid = Array.from({ length: n }, (_, i) => {
    const rawVal = mse.entropy?.[i];
    const finitePositive = typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 0;
    return mse.valid ? Boolean(mse.valid[i]) && finitePositive : finitePositive && rawVal > 0.01;
  });
  const surValid = Array.from({ length: n }, (_, i) => {
    const rawVal = mse.surrogateEntropy?.[i];
    return Boolean(mse.surrogateValid?.[i]) && typeof rawVal === 'number' && Number.isFinite(rawVal);
  });
  const sur = pick(mse.surrogateEntropy);
  const surLo = pick(mse.surrogateLo);
  const surHi = pick(mse.surrogateHi);
  const allValid = valid.every(Boolean);

  const emaArr = (prevVals: number[], prevOk: boolean[], vals: number[], ok: boolean[]) =>
    vals.map((v, i) =>
      !ok[i] ? prevVals[i] : prevOk[i] ? lerp(prevVals[i], v, RESILIENCE_EMA_ALPHA) : v
    );

  const smoothed = emaArr(prev.entropy, prev.valid, ent, valid);
  const ci = allValid ? smoothed.reduce((a, v) => a + v, 0) : null;
  const meanSe = ci !== null ? ci / n : 0;

  const rawPersistence =
    typeof mse.scaleSlope === 'number' &&
    Number.isFinite(mse.scaleSlope) &&
    typeof mse.surrogateSlope === 'number' &&
    Number.isFinite(mse.surrogateSlope)
      ? mse.scaleSlope - mse.surrogateSlope
      : null;

  const persistence =
    rawPersistence === null
      ? allValid
        ? prev.persistence
        : null
      : prev.persistence === null
        ? rawPersistence
        : lerp(prev.persistence, rawPersistence, RESILIENCE_EMA_ALPHA);

  const nextFlips: ResilienceFlipCounters = { ...prevFlips };
  const settle = (key: 'structured' | 'persistence', prevVal: boolean | null, raw: boolean | null) => {
    if (raw === null) return prevVal;
    if (prevVal === null || raw === prevVal) {
      nextFlips[key] = 0;
      return raw;
    }
    nextFlips[key] += 1;
    if (nextFlips[key] >= 2) {
      nextFlips[key] = 0;
      return raw;
    }
    return prevVal;
  };

  const structured = settle(
    'structured',
    prev.structured,
    typeof mse.structureP === 'number' && Number.isFinite(mse.structureP)
      ? mse.structureP <= RESILIENCE_P_SIG
      : null
  );
  const persistenceSig = Boolean(
    settle(
      'persistence',
      prev.persistenceSig,
      typeof mse.persistenceP === 'number' && Number.isFinite(mse.persistenceP)
        ? mse.persistenceP <= RESILIENCE_P_SIG
        : null
    )
  );

  return {
    display: {
      entropy: smoothed,
      valid,
      surrogate: emaArr(prev.surrogate, prev.surValid, sur, surValid),
      surLo: emaArr(prev.surLo, prev.surValid, surLo, surValid),
      surHi: emaArr(prev.surHi, prev.surValid, surHi, surValid),
      surValid,
      ci,
      meanSe,
      persistence,
      persistenceSig,
      structured,
      surrogateCount: Number.isFinite(mse.surrogateCount ?? NaN) ? (mse.surrogateCount as number) : 0,
      beats,
      artifactPct,
      level: nextResilienceLevel(prev.level, meanSe, ci === null, structured === false),
      computedAt: at
    },
    flips: nextFlips
  };
}

/**
 * Evaluates live signal freshness, SQI (>20% artifact / epochRejected gate), hardware status,
 * and explicit warmup progress across beats (0..120) and scales (0..5).
 */
export function evaluateResilienceQuality(input: ResilienceQualityInput): ResilienceQualityState {
  const beats = Number.isFinite(input.beats) ? Math.max(0, Math.floor(input.beats)) : 0;
  const validScales = input.valid.filter(Boolean).length;
  const hasAnyBeats = beats > 0 || validScales > 0;

  let isSignalFresh = false;
  if (input.isFrozen) {
    isSignalFresh = hasAnyBeats;
  } else if (hasAnyBeats) {
    const updateAgeOk =
      input.lastUpdateWallMs > 0 &&
      input.nowMs - input.lastUpdateWallMs <= RESILIENCE_SIGNAL_STALE_MS;
    const beatAgeOk =
      input.lastBeatTime === undefined || input.lastBeatTime <= 0
        ? true
        : input.nowMs - input.lastBeatTime <= RESILIENCE_BEAT_STALE_MS;
    isSignalFresh = updateAgeOk && beatAgeOk;
  }

  const extRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? clamp(input.artifactRate, 0, 1)
      : 0;
  const intRate =
    typeof input.internalArtifactPct === 'number' && Number.isFinite(input.internalArtifactPct)
      ? clamp(input.internalArtifactPct / 100, 0, 1)
      : 0;
  const effectiveRate = Math.max(extRate, intRate);
  const sqiGated = Boolean(input.epochRejected) || effectiveRate > RESILIENCE_ARTIFACT_GATE_RATE;
  const isHardwareLive = Boolean(input.isConnected) && !Boolean(input.isSimulating) && isSignalFresh;

  let warmupStage: ResilienceWarmupStage;
  let warmupPct = 0;
  if (!isSignalFresh || !hasAnyBeats) {
    warmupStage = 'WAITING';
    warmupPct = 0;
  } else if (validScales >= RESILIENCE_SCALES) {
    warmupStage = 'READY';
    warmupPct = 100;
  } else if (beats < RESILIENCE_MIN_BEATS_REQUIRED && validScales === 0) {
    warmupStage = 'COLLECTING';
    // Collecting clean beats spans 0% -> 75% of overall warmup progress
    warmupPct = Math.round(clamp((beats / RESILIENCE_MIN_BEATS_REQUIRED) * 75, 2, 74));
  } else {
    warmupStage = 'PARTIAL_SCALES';
    // Defining scales 1..5 spans 75% -> 99%
    warmupPct = Math.round(clamp(75 + (validScales / RESILIENCE_SCALES) * 24, 75, 99));
  }

  return {
    hasSignal: hasAnyBeats && isSignalFresh,
    isSignalFresh,
    isHardwareLive,
    sqiGated,
    effectiveArtifactPct: Math.round(effectiveRate * 1000) / 10,
    warmupStage,
    warmupPct,
    validScales,
    beatsNeeded: Math.max(0, RESILIENCE_MIN_BEATS_REQUIRED - beats)
  };
}

/**
 * Hardware-only persistence gate: strictly false while simulating or disconnected.
 */
export function canPersistResilienceHardware(
  isConnected?: boolean,
  isSimulating?: boolean
): boolean {
  return Boolean(isConnected) && !Boolean(isSimulating);
}

/**
 * Full persistence guard for anchors, manual snapshots, 10-min auto-logs, and CIMVA baselines.
 */
export function evaluateResiliencePersistenceGuard(
  input: ResiliencePersistenceGuardInput
): ResiliencePersistenceGuardResult {
  if (input.isSimulating) return { allowed: false, reason: 'SIMULATING' };
  if (!input.isConnected) return { allowed: false, reason: 'DISCONNECTED' };
  if (!input.isSignalFresh) return { allowed: false, reason: 'STALE_SIGNAL' };
  if (input.sqiGated) return { allowed: false, reason: 'SQI_GATED' };
  if (!input.ciDefined) return { allowed: false, reason: 'WARMUP' };
  if (input.unstructured) return { allowed: false, reason: 'UNSTRUCTURED' };
  return { allowed: true, reason: 'OK' };
}

/**
 * Provenance resolver: NEVER labels simulated or disconnected telemetry as Polar H10 MEASURED.
 */
export function resolveResilienceProvenance(
  kind: ResilienceMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean
): ResilienceProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  return canPersistResilienceHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

export function parseStoredResilience(raw: string | null): StoredResilience {
  if (!raw) return { anchor: null, log: [] };
  try {
    const parsed = JSON.parse(raw);
    let anchor: ResilienceAnchorRecord | null = null;
    if (
      parsed?.anchor &&
      Array.isArray(parsed.anchor.entropy) &&
      parsed.anchor.entropy.length === RESILIENCE_SCALES &&
      parsed.anchor.entropy.every((v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0) &&
      typeof parsed.anchor.ci === 'number' &&
      Number.isFinite(parsed.anchor.ci) &&
      typeof parsed.anchor.ts === 'number' &&
      Number.isFinite(parsed.anchor.ts)
    ) {
      anchor = {
        entropy: parsed.anchor.entropy.slice(0, RESILIENCE_SCALES),
        ci: parsed.anchor.ci,
        ts: parsed.anchor.ts
      };
    }

    const log: ResilienceLogRecord[] = [];
    if (Array.isArray(parsed?.log)) {
      for (const item of parsed.log) {
        if (log.length >= RESILIENCE_MAX_LOG) break;
        if (
          item &&
          typeof item.ts === 'number' &&
          Number.isFinite(item.ts) &&
          item.ts > 0 &&
          typeof item.ci === 'number' &&
          Number.isFinite(item.ci) &&
          item.ci >= 0 &&
          typeof item.meanSe === 'number' &&
          Number.isFinite(item.meanSe) &&
          typeof item.beats === 'number' &&
          Number.isFinite(item.beats)
        ) {
          log.push({
            ts: item.ts,
            ci: item.ci,
            meanSe: item.meanSe,
            persistence:
              typeof item.persistence === 'number' && Number.isFinite(item.persistence)
                ? item.persistence
                : null,
            beats: Math.max(0, Math.round(item.beats)),
            ...(item.auto ? { auto: true } : {})
          });
        }
      }
    }
    return { anchor, log };
  } catch {
    return { anchor: null, log: [] };
  }
}

export function loadStoredResilience(storage?: StorageLike | null): StoredResilience {
  const s = resolveStorage(storage);
  if (!s) return { anchor: null, log: [] };
  try {
    return parseStoredResilience(s.getItem(RESILIENCE_STORAGE_KEY));
  } catch {
    return { anchor: null, log: [] };
  }
}

function writeStoredResilience(data: StoredResilience, storage?: StorageLike | null): boolean {
  const s = resolveStorage(storage);
  if (!s) return false;
  try {
    const cleanAnchor =
      data.anchor && !data.anchor.ephemeral
        ? { entropy: data.anchor.entropy.slice(0, RESILIENCE_SCALES), ci: data.anchor.ci, ts: data.anchor.ts }
        : null;
    s.setItem(
      RESILIENCE_STORAGE_KEY,
      JSON.stringify({
        anchor: cleanAnchor,
        log: data.log.slice(0, RESILIENCE_MAX_LOG)
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function persistResilienceAnchor(
  current: StoredResilience,
  anchor: ResilienceAnchorRecord,
  guardInput: ResiliencePersistenceGuardInput,
  storage?: StorageLike | null
): { stored: StoredResilience; persisted: boolean; reason: ResiliencePersistenceReason } {
  const guard = evaluateResiliencePersistenceGuard(guardInput);
  if (!guard.allowed) {
    return { stored: current, persisted: false, reason: guard.reason };
  }
  const clean: ResilienceAnchorRecord = {
    entropy: anchor.entropy.slice(0, RESILIENCE_SCALES),
    ci: anchor.ci,
    ts: anchor.ts
  };
  const next: StoredResilience = { ...current, anchor: clean };
  const persisted = writeStoredResilience(next, storage);
  return { stored: next, persisted, reason: 'OK' };
}

export function persistResilienceSnapshot(
  current: StoredResilience,
  record: ResilienceLogRecord,
  guardInput: ResiliencePersistenceGuardInput,
  storage?: StorageLike | null
): { stored: StoredResilience; persisted: boolean; reason: ResiliencePersistenceReason } {
  const guard = evaluateResiliencePersistenceGuard(guardInput);
  if (!guard.allowed) {
    return { stored: current, persisted: false, reason: guard.reason };
  }
  const next: StoredResilience = {
    ...current,
    log: [record, ...current.log].slice(0, RESILIENCE_MAX_LOG)
  };
  const persisted = writeStoredResilience(next, storage);
  return { stored: next, persisted, reason: 'OK' };
}

export function clearStoredResilienceAnchor(
  current: StoredResilience,
  storage?: StorageLike | null
): StoredResilience {
  const next: StoredResilience = { ...current, anchor: null };
  writeStoredResilience(next, storage);
  return next;
}

export function clearStoredResilienceLog(
  current: StoredResilience,
  storage?: StorageLike | null
): StoredResilience {
  const next: StoredResilience = { ...current, log: [] };
  writeStoredResilience(next, storage);
  return next;
}

export function computePersonalBand(log: ResilienceLogRecord[]): ResiliencePersonalBand | null {
  const vals = log.map(r => r.ci).filter(Number.isFinite);
  if (vals.length < RESILIENCE_MIN_BAND_N) return null;
  const mean = vals.reduce((a, v) => a + v, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / (vals.length - 1));
  return { mean, sd, n: vals.length };
}

export function computeResilienceZScore(
  ci: number | null,
  band: ResiliencePersonalBand | null
): number | null {
  if (ci === null || !Number.isFinite(ci) || !band) return null;
  return (ci - band.mean) / Math.max(0.15, band.sd);
}

function escapeCsvCell(val: string): string {
  const safe =
    /^[=+\-@\t\r]/.test(val) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(val.trim())
      ? `'${val}`
      : val;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function formatResilienceLogCsv(log: ResilienceLogRecord[]): string {
  const header = ['timestamp_iso', 'complexity_index', 'mean_sampen', 'slope_vs_surrogate', 'beats', 'mode'].join(',');
  const rows = log.map(r => {
    const iso =
      Number.isFinite(r.ts) && r.ts >= -8.64e15 && r.ts <= 8.64e15
        ? new Date(r.ts).toISOString()
        : '';
    return [
      iso,
      Number.isFinite(r.ci) ? r.ci.toFixed(3) : '',
      Number.isFinite(r.meanSe) ? r.meanSe.toFixed(3) : '',
      r.persistence !== null && Number.isFinite(r.persistence) ? r.persistence.toFixed(3) : '',
      Number.isFinite(r.beats) ? String(r.beats) : '',
      r.auto ? 'AUTO' : 'MANUAL'
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [header, ...rows].join('\n');
}

/**
 * Resolves live breathing context from the single unified Breath Pacer bridge/props
 * with Polar H10 chest ACC fallback. Never invents a paced cadence during free breathing.
 */
export function resolveResilienceBreathContext(
  input: ResilienceBreathContextInput
): ResilienceBreathContext {
  if (input.bridgeRunning) {
    let rateBpm: number | null = null;
    if (
      typeof input.bridgeRateBpm === 'number' &&
      Number.isFinite(input.bridgeRateBpm) &&
      input.bridgeRateBpm > 0
    ) {
      rateBpm = input.bridgeRateBpm;
    } else if (input.bridgeMetaText) {
      const m = /([\d.]+)\s*\/m/i.exec(input.bridgeMetaText);
      if (m) {
        const parsed = parseFloat(m[1]);
        if (Number.isFinite(parsed) && parsed > 0) rateBpm = parsed;
      }
    }
    const swell =
      typeof input.bridgeOrbScale === 'number' && Number.isFinite(input.bridgeOrbScale)
        ? clamp((input.bridgeOrbScale - 0.28) / 0.72, 0, 1)
        : null;
    return {
      source: 'PACER',
      isPaced: true,
      rateBpm,
      phaseLabel: input.bridgePhaseLabel || 'Breathing',
      normalizedSwell: swell
    };
  }

  if (input.isPacerRunning && input.breathConfig) {
    const cycleSec =
      input.breathConfig.inhale +
      input.breathConfig.holdIn +
      input.breathConfig.exhale +
      input.breathConfig.holdOut;
    const rateBpm = cycleSec > 0 ? +(60 / cycleSec).toFixed(1) : null;
    let swell: number | null = null;
    if (input.pacerPhase && typeof input.pacerProgress === 'number' && Number.isFinite(input.pacerProgress)) {
      const p = clamp(input.pacerProgress, 0, 1);
      if (input.pacerPhase === 'Inhale') swell = 0.5 - 0.5 * Math.cos(Math.PI * p);
      else if (input.pacerPhase === 'Hold (Full)') swell = 1;
      else if (input.pacerPhase === 'Exhale') swell = 0.5 + 0.5 * Math.cos(Math.PI * p);
      else swell = 0;
    }
    return {
      source: 'PACER',
      isPaced: true,
      rateBpm,
      phaseLabel: input.pacerPhase ?? 'Breathing',
      normalizedSwell: swell
    };
  }

  if (
    typeof input.chestRespBpm === 'number' &&
    Number.isFinite(input.chestRespBpm) &&
    input.chestRespBpm >= 3 &&
    input.chestRespBpm <= 30
  ) {
    return {
      source: 'CHEST_ACC',
      isPaced: false,
      rateBpm: +input.chestRespBpm.toFixed(1),
      phaseLabel: null,
      normalizedSwell: null
    };
  }

  return {
    source: 'NONE',
    isPaced: false,
    rateBpm: null,
    phaseLabel: null,
    normalizedSwell: null
  };
}

/**
 * Computes guaranteed non-overlapping stage panel bounds across desktop, tablet, and narrow mobile.
 * Below `RESILIENCE_SPLIT_BREAKPOINT` (520 px), dual-panel modes (`SPLIT`, `FUZZY_CSD`) stack
 * vertically so axis ticks, titles, and curves never collide or clip.
 */
export function computeResilienceStageLayout(
  width: number,
  height: number,
  viewMode: ResilienceViewMode
): ResilienceStageLayout {
  const safeW = Math.max(180, width);
  const safeH = Math.max(140, height);
  const padT = 22;
  const padB = 24;
  const padL = 36;
  const padR = 14;

  if (viewMode === 'CURVE' || viewMode === 'CANOPY') {
    const full: ResiliencePanelRect = {
      x: padL,
      y: padT,
      w: Math.max(60, safeW - padL - padR),
      h: Math.max(44, safeH - padT - padB),
      headerY: padT - 7,
      footerY: safeH - 7
    };
    return {
      stacked: false,
      primary: full,
      secondary: full,
      divider: null
    };
  }

  const stacked = safeW < RESILIENCE_SPLIT_BREAKPOINT;
  if (stacked) {
    const gap = 12;
    const midY = Math.floor(safeH * 0.54);
    const topH = Math.max(36, midY - padT - padB);
    const botTop = midY + gap + 18;
    const botH = Math.max(34, safeH - botTop - 20);
    return {
      stacked: true,
      primary: {
        x: padL,
        y: padT,
        w: Math.max(60, safeW - padL - padR),
        h: topH,
        headerY: padT - 7,
        footerY: midY - 6
      },
      secondary: {
        x: padL,
        y: botTop,
        w: Math.max(60, safeW - padL - padR),
        h: botH,
        headerY: botTop - 7,
        footerY: safeH - 6
      },
      divider: {
        x1: 12,
        y1: midY + 4,
        x2: safeW - 12,
        y2: midY + 4
      }
    };
  }

  const splitFrac = viewMode === 'FUZZY_CSD' ? 0.59 : 0.58;
  const splitX = Math.floor(safeW * splitFrac);
  const leftW = Math.max(60, splitX - padL - 14);
  const rightPadL = viewMode === 'FUZZY_CSD' ? 28 : 14;
  const rightX = splitX + rightPadL;
  const rightW = Math.max(50, safeW - rightX - padR);
  const plotH = Math.max(44, safeH - padT - padB);

  return {
    stacked: false,
    primary: {
      x: padL,
      y: padT,
      w: leftW,
      h: plotH,
      headerY: padT - 7,
      footerY: safeH - 7
    },
    secondary: {
      x: rightX,
      y: padT,
      w: rightW,
      h: plotH,
      headerY: padT - 7,
      footerY: safeH - 7
    },
    divider: {
      x1: splitX,
      y1: padT,
      x2: splitX,
      y2: padT + plotH
    }
  };
}

/**
 * Pre-transforms 20-scale RC-FuzzyEn into fixed typed arrays outside the 60 fps draw loop.
 */
export function prepareFuzzySeries(adv?: AdvancedComplexityMetrics): PreparedFuzzySeries {
  const scales = new Float32Array(RESILIENCE_FUZZY_MAX_SCALE);
  const values = new Float32Array(RESILIENCE_FUZZY_MAX_SCALE);
  const valid = new Array<boolean>(RESILIENCE_FUZZY_MAX_SCALE).fill(false);

  for (let i = 0; i < RESILIENCE_FUZZY_MAX_SCALE; i++) {
    scales[i] = i + 1;
  }

  if (!adv?.ready || !Array.isArray(adv.fuzzyEntropy) || adv.fuzzyEntropy.length === 0) {
    return {
      ready: false,
      scales,
      values,
      valid,
      validCount: 0,
      hasScale6Plus: false,
      area1to5: 0,
      area6to20: 0
    };
  }

  let validCount = 0;
  let hasScale6Plus = false;
  const len = Math.min(RESILIENCE_FUZZY_MAX_SCALE, adv.fuzzyEntropy.length);
  for (let i = 0; i < len; i++) {
    const sc = adv.fuzzyScales?.[i];
    if (typeof sc === 'number' && Number.isFinite(sc)) scales[i] = sc;
    const v = adv.fuzzyEntropy[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      values[i] = v;
      valid[i] = true;
      validCount++;
      if (i >= 5) hasScale6Plus = true;
    }
  }

  return {
    ready: validCount > 0,
    scales,
    values,
    valid,
    validCount,
    hasScale6Plus,
    area1to5: Number.isFinite(adv.fuzzyArea1to5) ? adv.fuzzyArea1to5 : 0,
    area6to20: hasScale6Plus && Number.isFinite(adv.fuzzyArea6to20) ? adv.fuzzyArea6to20 : 0
  };
}

/**
 * Pre-transforms CIMVA rolling lag-1 autocorrelation history into typed arrays outside 60 fps draw.
 */
export function prepareCimvaSeries(csd?: CimvaCsdMetrics): PreparedCimvaSeries {
  if (!csd || !Array.isArray(csd.history) || csd.history.length === 0) {
    return {
      ready: Boolean(csd?.ready),
      count: 0,
      lag1Ac: new Float32Array(0),
      ts: new Float64Array(0),
      minAc: -0.5,
      maxAc: 1,
      latestAc: Number.isFinite(csd?.lag1Autocorr ?? NaN) ? (csd?.lag1Autocorr as number) : 0,
      riskLevel: csd?.csdRiskLevel ?? 'CALIBRATING'
    };
  }

  const pts = csd.history.filter(p => Number.isFinite(p.lag1Ac) && Number.isFinite(p.ts));
  const count = pts.length;
  const lag1Ac = new Float32Array(count);
  const ts = new Float64Array(count);
  let minAc = 1;
  let maxAc = -1;

  for (let i = 0; i < count; i++) {
    const v = clamp(pts[i].lag1Ac, -0.5, 1);
    lag1Ac[i] = v;
    ts[i] = pts[i].ts;
    if (v < minAc) minAc = v;
    if (v > maxAc) maxAc = v;
  }

  return {
    ready: Boolean(csd.ready),
    count,
    lag1Ac,
    ts,
    minAc: count > 0 ? minAc : -0.5,
    maxAc: count > 0 ? maxAc : 1,
    latestAc: Number.isFinite(csd.lag1Autocorr) ? csd.lag1Autocorr : count > 0 ? lag1Ac[count - 1] : 0,
    riskLevel: csd.csdRiskLevel
  };
}

export function formatCimvaRisk(
  risk: CimvaCsdMetrics['csdRiskLevel'],
  lens: ResilienceLens
): string {
  switch (risk) {
    case 'TIPPING_RISK':
      return lens === 'INTUITIVE'
        ? 'Strain Alert'
        : lens === 'FRONTIER'
          ? 'Bifurcation Risk'
          : 'Tipping Risk';
    case 'EARLY_WARNING':
      return lens === 'INTUITIVE'
        ? 'Slowing Down'
        : lens === 'FRONTIER'
          ? 'Critical Slowing'
          : 'Early Warning';
    case 'STABLE':
      return lens === 'INTUITIVE'
        ? 'Elastic & Steady'
        : lens === 'FRONTIER'
          ? 'Elastic Basin'
          : 'Stable';
    default:
      return lens === 'INTUITIVE' ? 'Warming Up' : 'Calibrating';
  }
}

export function formatCriticalityRegime(
  regime: AdvancedComplexityMetrics['criticalityRegime'] | undefined,
  lens: ResilienceLens
): string {
  switch (regime) {
    case 'PINK_CRITICAL':
      return lens === 'INTUITIVE'
        ? 'Balanced sweet spot'
        : lens === 'FRONTIER'
          ? '1/f Pink Criticality'
          : 'Pink Critical (-1.65 to -0.45)';
    case 'BROWN_RIGID':
      return lens === 'INTUITIVE'
        ? 'Very stiff / sluggish'
        : lens === 'FRONTIER'
          ? 'Brown Rigid Basin'
          : 'Brown Rigid (<= -1.65)';
    case 'WHITE_ERRATIC':
      return lens === 'INTUITIVE'
        ? 'Scattered / jumpy'
        : lens === 'FRONTIER'
          ? 'White Uncoupled Noise'
          : 'White Erratic (>= -0.45)';
    default:
      return lens === 'INTUITIVE' ? 'Warming up' : 'Calibrating';
  }
}
