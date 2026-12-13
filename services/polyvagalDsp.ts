/**
 * Pure DSP, state-machine, SQI/freshness/persistence gating, coordinate math,
 * provenance resolution, and unified Breath Pacer linkage for the Autonomic
 * Polyvagal Compass module (`polyvagal`).
 *
 * Strictly zero DOM/React/window dependencies (type-only external imports) so
 * every function runs identically in Vite, TypeScript, and Node unit tests.
 */

import type {
  BerntsonAutonomicMetrics,
  BerntsonQuadrant,
  BreathPhase
} from '../types';
import type { DockedBreathSnapshot } from './breathSessionBridge';
import type {
  AutonomicState,
  AutonomicThresholds,
  PersonalBaseline
} from '../hooks/usePolyvagalLogic';

// ---------- Constants ----------

export const POLYVAGAL_BASELINE_KEY = 'heart.polyvagal.baseline.v1';
export const POLYVAGAL_MODE_KEY = 'heart.polyvagal.thresholdMode.v1';

/** Seconds a new zone must hold before the named state changes (prevents label flicker). */
export const POLYVAGAL_DWELL_SECONDS = 8;
/** EMA time constant for plotted HR and RMSSD coordinates, seconds. */
export const POLYVAGAL_SMOOTH_TAU = 6;
/** Clean seconds required before Classic EMA state & time-in-state begin recording. */
export const POLYVAGAL_WARMUP_SECONDS = 8;
/** Resting baseline capture duration, seconds. */
export const POLYVAGAL_CAPTURE_SECONDS = 60;
/** Seconds of zero signal before clearing live smooth coordinates. */
export const POLYVAGAL_SIGNAL_LOSS_SECONDS = 5;
/** Milliseconds without fresh telemetry before marking stream stale. */
export const POLYVAGAL_SIGNAL_STALE_MS = 8000;
/** Artifact fraction above which SQI protection pauses dwell, TIS, recovery & baseline saves. */
export const POLYVAGAL_ARTIFACT_GATE_RATE = 0.20;
/** Maximum 1 Hz timeline samples kept in ring buffer (3 minutes). */
export const POLYVAGAL_TIMELINE_MAX_POINTS = 180;

// Classic plot scales: X = linear HR 45..135 BPM, Y = log RMSSD 5..150 ms
export const POLYVAGAL_HR_MIN = 45;
export const POLYVAGAL_HR_MAX = 135;
export const POLYVAGAL_RMSSD_MIN = 5;
export const POLYVAGAL_RMSSD_MAX = 150;
const LN_RV_MIN = Math.log(POLYVAGAL_RMSSD_MIN);
const LN_RV_MAX = Math.log(POLYVAGAL_RMSSD_MAX);

// ---------- Types ----------

export type ActiveAutonomicState = Exclude<AutonomicState, 'CALIBRATING'>;
export type ActiveBerntsonQuadrant = Exclude<BerntsonQuadrant, 'CALIBRATING'>;
export type ThresholdMode = 'POPULATION' | 'PERSONAL';
export type CompassViewMode = 'BERNTSON' | 'CLASSIC';
export type PolyvagalProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type PolyvagalMetricKind =
  | 'TELEMETRY'
  | 'COUMEL'
  | 'BIVARIATE_PARA'
  | 'BIVARIATE_SYMP'
  | 'STATE_MODEL';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PolyvagalBreathConfigInput {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

export interface PolyvagalPacerStateInput {
  phase: BreathPhase;
  progress: number;
  timeLeft: number;
  totalProgress: number;
}

export interface PolyvagalLinkedPacerState {
  phase01: number;
  inhaleRatio: number;
  rateBpm: number;
  isExhale: boolean;
  volume01: number;
  phaseLabel: string;
  source: 'PROPS' | 'BRIDGE';
}

export interface PolyvagalBreathProtocol {
  rateBpm: number;
  inhaleFrac: number;
  ratioLabel: string;
  shouldNudge: boolean;
  labelIntuitive: string;
  labelEmpirical: string;
  labelFrontier: string;
  promptIntuitive: string;
  promptEmpirical: string;
  promptFrontier: string;
}

export interface RrBufferFingerprint {
  length: number;
  head: number;
  tail1: number;
  tail2: number;
  tail3: number;
}

export type RrBufferTransition = 'EMPTY' | 'RESET' | 'NEW_BEAT' | 'UNCHANGED';

export interface PolyvagalQualityInput {
  bpm: number;
  rmssd: number;
  bivariateReady?: boolean;
  rrLength?: number;
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen?: boolean;
  elapsedSinceFreshMs?: number;
  warmupSecs: number;
}

export interface PolyvagalQualityState {
  hasRawSignal: boolean;
  isDisconnected: boolean;
  isHardwareLive: boolean;
  effectiveArtifactRate: number;
  signalNoisy: boolean;
  isStale: boolean;
  isWarmingUpClassic: boolean;
  classicWarmupPct: number;
  classicWarmupLeftSec: number;
  berntsonReady: boolean;
  canAdvanceEngine: boolean;
  canPersistBaseline: boolean;
}

export interface PolyvagalTimelinePoint {
  tMs: number;
  bpm: number;
  rmssd: number;
  symp: number | null;
  para: number | null;
  classicState: AutonomicState;
  bivState: BerntsonQuadrant;
}

export interface PolyvagalEngineState {
  smoothBpm: number;
  smoothRmssd: number;
  warmupSecs: number;
  state: AutonomicState;
  pending: AutonomicState | null;
  pendingSecs: number;
  bivState: BerntsonQuadrant;
  bivPending: BerntsonQuadrant | null;
  bivPendingSecs: number;
  bivTis: Record<ActiveBerntsonQuadrant, number>;
  bivRecoveries: number[];
  bivExcursionStart: number | null;
  lostSecs: number;
  tis: Record<ActiveAutonomicState, number>;
  recoveries: number[];
  excursionStart: number | null;
  capture: { bpm: number[]; lnRmssd: number[] } | null;
  timeline: PolyvagalTimelinePoint[];
  timelineSeq: number;
}

export interface PolyvagalTickInput {
  bpm: number;
  rmssd: number;
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  thresholds: AutonomicThresholds;
  nowMs: number;
  dtSec?: number;
  isSimulating?: boolean;
  isConnected?: boolean;
  signalNoisy?: boolean;
  isStale?: boolean;
  isFrozen?: boolean;
  bufferCleared?: boolean;
}

export interface PolyvagalTickSnapshot {
  state: AutonomicState;
  pending: AutonomicState | null;
  pendingSecs: number;
  bivState: BerntsonQuadrant;
  bivPending: BerntsonQuadrant | null;
  bivPendingSecs: number;
  bivTis: Record<ActiveBerntsonQuadrant, number>;
  bivRecoveries: number[];
  bivInExcursionSecs: number | null;
  smoothBpm: number;
  smoothRmssd: number;
  warmupSecs: number;
  tis: Record<ActiveAutonomicState, number>;
  recoveries: number[];
  inExcursionSecs: number | null;
  captureProgress: number | null;
  captureSamples: number;
  timelineLen: number;
  timelineSeq: number;
}

export interface PolyvagalTickResult {
  snapshot: PolyvagalTickSnapshot;
  completedBaseline: PersonalBaseline | null;
  captureBlockedReason: 'SIMULATING' | 'DISCONNECTED' | 'SQI_GATED' | null;
  signalReset: boolean;
}

export interface PolyvagalBaselinePersistResult {
  persisted: boolean;
  reason?: 'SIMULATING' | 'DISCONNECTED' | 'SQI_GATED' | 'INVALID' | 'STORAGE_ERROR';
}

// ---------- Helpers ----------

export const ACTIVE_CLASSIC_STATES: readonly ActiveAutonomicState[] = [
  'VENTRAL',
  'PLAY',
  'SYMPATHETIC',
  'DORSAL'
];

export const ACTIVE_BERNTSON_QUADRANTS: readonly ActiveBerntsonQuadrant[] = [
  'RECIPROCAL_VAGAL',
  'COACTIVATION',
  'RECIPROCAL_SYMPATHETIC',
  'COINHIBITION'
];

export const emptyClassicTis = (): Record<ActiveAutonomicState, number> => ({
  VENTRAL: 0,
  PLAY: 0,
  SYMPATHETIC: 0,
  DORSAL: 0
});

export const emptyBerntsonTis = (): Record<ActiveBerntsonQuadrant, number> => ({
  RECIPROCAL_VAGAL: 0,
  COACTIVATION: 0,
  RECIPROCAL_SYMPATHETIC: 0,
  COINHIBITION: 0
});

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeMeanSd(arr: readonly number[]): { m: number; sd: number } {
  const n = arr.length;
  if (n === 0) return { m: 0, sd: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += arr[i];
  const m = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = arr[i] - m;
    sq += d * d;
  }
  return { m, sd: Math.sqrt(sq / Math.max(1, n - 1)) };
}

export function computeMedian(arr: readonly number[]): number | null {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function classifyClassicAutonomic(
  bpm: number,
  rmssd: number,
  t: AutonomicThresholds
): AutonomicState {
  if (!(bpm > 0) || !(rmssd > 0)) return 'CALIBRATING';
  const mobilized = bpm >= t.hrSplit;
  const preserved = rmssd >= t.rmssdSplit;
  if (preserved) return mobilized ? 'PLAY' : 'VENTRAL';
  return mobilized ? 'SYMPATHETIC' : 'DORSAL';
}

// ---------- Hardware Persistence & Provenance ----------

/**
 * Hardware persistence gate: baselines may NEVER persist while simulating
 * or while hardware is explicitly disconnected (`isConnected === false`).
 */
export function canPersistHardware(isConnected?: boolean, isSimulating?: boolean): boolean {
  if (isSimulating) return false;
  if (isConnected === false) return false;
  return true;
}

/**
 * Honest provenance resolver for all Autonomic Compass MetricReadouts.
 * Simulated or disconnected streams are NEVER labeled MEASURED.
 */
export function resolvePolyvagalProvenance(
  kind: PolyvagalMetricKind,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sympatheticSource?: BerntsonAutonomicMetrics['sympatheticSource'];
  }
): PolyvagalProvenance {
  const hardwareLive = canPersistHardware(opts.isConnected, opts.isSimulating);

  if (kind === 'BIVARIATE_SYMP') {
    if (!opts.sympatheticSource || opts.sympatheticSource === 'PULSE_INTERVAL') {
      return 'EXPLORATORY';
    }
    return 'MODEL';
  }
  if (kind === 'BIVARIATE_PARA' || kind === 'STATE_MODEL') {
    return 'MODEL';
  }
  // TELEMETRY (HR, RMSSD, Mean Pulse Interval) and COUMEL (direct RR-vs-RMSSD correlation)
  return hardwareLive ? 'MEASURED' : 'MODEL';
}

export function loadPersonalBaseline(storage?: StorageLike | null): PersonalBaseline | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(POLYVAGAL_BASELINE_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw);
    if (
      b &&
      Number.isFinite(b.bpm) &&
      b.bpm > 25 &&
      b.bpm < 220 &&
      Number.isFinite(b.rmssd) &&
      b.rmssd > 1 &&
      b.rmssd < 500
    ) {
      return b as PersonalBaseline;
    }
    return null;
  } catch {
    return null;
  }
}

export function persistPersonalBaseline(
  baseline: PersonalBaseline,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    signalNoisy?: boolean;
    storage?: StorageLike | null;
  }
): PolyvagalBaselinePersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected === false) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.signalNoisy) return { persisted: false, reason: 'SQI_GATED' };
  if (
    !baseline ||
    !(baseline.bpm > 25 && baseline.bpm < 220) ||
    !(baseline.rmssd > 1 && baseline.rmssd < 500)
  ) {
    return { persisted: false, reason: 'INVALID' };
  }
  if (!opts.storage) return { persisted: false, reason: 'STORAGE_ERROR' };
  try {
    opts.storage.setItem(POLYVAGAL_BASELINE_KEY, JSON.stringify(baseline));
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

export function clearPersonalBaseline(storage?: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(POLYVAGAL_BASELINE_KEY);
  } catch {
    // storage unavailable
  }
}

// ---------- Buffer Transition & Quality Gating ----------

export function fingerprintRrBuffer(rr?: readonly number[]): RrBufferFingerprint {
  if (!rr || rr.length === 0) {
    return { length: 0, head: 0, tail1: 0, tail2: 0, tail3: 0 };
  }
  const n = rr.length;
  return {
    length: n,
    head: rr[0] ?? 0,
    tail1: rr[n - 1] ?? 0,
    tail2: n >= 2 ? rr[n - 2] ?? 0 : 0,
    tail3: n >= 3 ? rr[n - 3] ?? 0 : 0
  };
}

export function detectRrBufferTransition(
  prev: RrBufferFingerprint | null,
  rr?: readonly number[]
): { transition: RrBufferTransition; next: RrBufferFingerprint } {
  const next = fingerprintRrBuffer(rr);
  if (next.length === 0) {
    return { transition: 'EMPTY', next };
  }
  if (!prev || prev.length === 0) {
    return { transition: 'NEW_BEAT', next };
  }
  if (next.length < prev.length - 4) {
    return { transition: 'RESET', next };
  }
  const same =
    next.length === prev.length &&
    Math.abs(next.head - prev.head) < 1e-4 &&
    Math.abs(next.tail1 - prev.tail1) < 1e-4 &&
    Math.abs(next.tail2 - prev.tail2) < 1e-4 &&
    Math.abs(next.tail3 - prev.tail3) < 1e-4;
  return { transition: same ? 'UNCHANGED' : 'NEW_BEAT', next };
}

export function evaluatePolyvagalQuality(input: PolyvagalQualityInput): PolyvagalQualityState {
  const {
    bpm,
    rmssd,
    bivariateReady = false,
    rrLength,
    epochRejected = false,
    artifactRate = 0,
    isConnected,
    isSimulating = false,
    isFrozen = false,
    elapsedSinceFreshMs = 0,
    warmupSecs
  } = input;

  const isDisconnected = isConnected === false && !isSimulating;
  const bufferEmpty = rrLength !== undefined && rrLength === 0;
  const hasRawSignal = !isDisconnected && !bufferEmpty && bpm > 0 && rmssd > 0;
  const safeArtifact = Number.isFinite(artifactRate) ? clamp(artifactRate, 0, 1) : 0;
  const signalNoisy =
    hasRawSignal && (Boolean(epochRejected) || safeArtifact > POLYVAGAL_ARTIFACT_GATE_RATE);
  const isStale =
    hasRawSignal &&
    !isFrozen &&
    elapsedSinceFreshMs > POLYVAGAL_SIGNAL_STALE_MS;

  const clampedWarmup = Math.max(0, Math.min(POLYVAGAL_WARMUP_SECONDS, warmupSecs));
  const isWarmingUpClassic = hasRawSignal && clampedWarmup < POLYVAGAL_WARMUP_SECONDS;
  const classicWarmupPct = Math.round((clampedWarmup / POLYVAGAL_WARMUP_SECONDS) * 100);
  const classicWarmupLeftSec = Math.max(0, Math.ceil(POLYVAGAL_WARMUP_SECONDS - clampedWarmup));

  const berntsonReady = hasRawSignal && bivariateReady;
  const canAdvanceEngine = hasRawSignal && !signalNoisy && !isStale && !isFrozen;
  const isHardwareLive = canPersistHardware(isConnected, isSimulating);
  const canPersistBaseline = isHardwareLive && canAdvanceEngine;

  return {
    hasRawSignal,
    isDisconnected,
    isHardwareLive,
    effectiveArtifactRate: safeArtifact,
    signalNoisy,
    isStale,
    isWarmingUpClassic,
    classicWarmupPct,
    classicWarmupLeftSec,
    berntsonReady,
    canAdvanceEngine,
    canPersistBaseline
  };
}

// ---------- Engine State Machine (1 Hz) ----------

export function createInitialPolyvagalEngineState(): PolyvagalEngineState {
  return {
    smoothBpm: 0,
    smoothRmssd: 0,
    warmupSecs: 0,
    state: 'CALIBRATING',
    pending: null,
    pendingSecs: 0,
    bivState: 'CALIBRATING',
    bivPending: null,
    bivPendingSecs: 0,
    bivTis: emptyBerntsonTis(),
    bivRecoveries: [],
    bivExcursionStart: null,
    lostSecs: 0,
    tis: emptyClassicTis(),
    recoveries: [],
    excursionStart: null,
    capture: null,
    timeline: [],
    timelineSeq: 0
  };
}

export function clearLivePolyvagalState(
  e: PolyvagalEngineState,
  clearSessionTallies = false
): void {
  e.smoothBpm = 0;
  e.smoothRmssd = 0;
  e.warmupSecs = 0;
  e.state = 'CALIBRATING';
  e.pending = null;
  e.pendingSecs = 0;
  e.bivState = 'CALIBRATING';
  e.bivPending = null;
  e.bivPendingSecs = 0;
  e.lostSecs = 0;
  e.excursionStart = null;
  e.bivExcursionStart = null;
  e.capture = null;
  e.timeline = [];
  e.timelineSeq += 1;
  if (clearSessionTallies) {
    e.tis = emptyClassicTis();
    e.recoveries = [];
    e.bivTis = emptyBerntsonTis();
    e.bivRecoveries = [];
  }
}

export function buildPolyvagalSnapshot(
  e: PolyvagalEngineState,
  nowMs: number
): PolyvagalTickSnapshot {
  return {
    state: e.state,
    pending: e.pending,
    pendingSecs: e.pendingSecs,
    bivState: e.bivState,
    bivPending: e.bivPending,
    bivPendingSecs: e.bivPendingSecs,
    bivTis: { ...e.bivTis },
    bivRecoveries: [...e.bivRecoveries],
    bivInExcursionSecs:
      e.bivExcursionStart !== null ? Math.max(0, (nowMs - e.bivExcursionStart) / 1000) : null,
    smoothBpm: e.smoothBpm,
    smoothRmssd: e.smoothRmssd,
    warmupSecs: e.warmupSecs,
    tis: { ...e.tis },
    recoveries: [...e.recoveries],
    inExcursionSecs:
      e.excursionStart !== null ? Math.max(0, (nowMs - e.excursionStart) / 1000) : null,
    captureProgress: e.capture ? e.capture.bpm.length / POLYVAGAL_CAPTURE_SECONDS : null,
    captureSamples: e.capture ? e.capture.bpm.length : 0,
    timelineLen: e.timeline.length,
    timelineSeq: e.timelineSeq
  };
}

/**
 * Advances the 1 Hz Polyvagal / Berntson state machine cleanly.
 *
 * Guarantees:
 * - Immediate reset on explicit empty-buffer signal (`bufferCleared`).
 * - Explicit 8 s EMA warmup before Classic state naming or TIS accumulation.
 * - Pauses dwell transitions, TIS tallies, excursion timers, timeline logging,
 *   and baseline sample collection whenever `signalNoisy`, `isStale`, or `isFrozen`.
 * - Shifts active excursion clocks forward during frozen/noisy pauses so paused
 *   seconds are never miscounted as delayed vagal recovery.
 */
export function stepPolyvagalEngine(
  e: PolyvagalEngineState,
  input: PolyvagalTickInput
): PolyvagalTickResult {
  const {
    bpm,
    rmssd,
    bivariateAutonomic: biv,
    thresholds,
    nowMs,
    dtSec = 1,
    isSimulating = false,
    isConnected,
    signalNoisy = false,
    isStale = false,
    isFrozen = false,
    bufferCleared = false
  } = input;

  const dt = clamp(dtSec, 0.25, 3);
  const dtMs = dt * 1000;
  let completedBaseline: PersonalBaseline | null = null;
  let captureBlockedReason: PolyvagalTickResult['captureBlockedReason'] = null;
  let signalReset = false;

  // 1. Immediate empty-buffer or explicit disconnect wipe
  const disconnected = isConnected === false && !isSimulating;
  if (bufferCleared || disconnected) {
    const hadAnything = e.smoothBpm > 0 || e.timeline.length > 0 || e.capture !== null;
    clearLivePolyvagalState(e, false);
    signalReset = hadAnything;
    return {
      snapshot: buildPolyvagalSnapshot(e, nowMs),
      completedBaseline: null,
      captureBlockedReason: null,
      signalReset
    };
  }

  // 2. Frozen view: hold state perfectly still and advance excursion anchors
  if (isFrozen) {
    if (e.excursionStart !== null) e.excursionStart += dtMs;
    if (e.bivExcursionStart !== null) e.bivExcursionStart += dtMs;
    return {
      snapshot: buildPolyvagalSnapshot(e, nowMs),
      completedBaseline: null,
      captureBlockedReason: null,
      signalReset: false
    };
  }

  // 3. No live numeric telemetry
  const valid = Number.isFinite(bpm) && bpm > 0 && Number.isFinite(rmssd) && rmssd > 0;
  if (!valid) {
    e.lostSecs += dt;
    if (e.lostSecs >= POLYVAGAL_SIGNAL_LOSS_SECONDS) {
      const hadAnything = e.smoothBpm > 0 || e.timeline.length > 0 || e.capture !== null;
      clearLivePolyvagalState(e, false);
      signalReset = hadAnything;
    }
    return {
      snapshot: buildPolyvagalSnapshot(e, nowMs),
      completedBaseline: null,
      captureBlockedReason: null,
      signalReset
    };
  }

  e.lostSecs = 0;

  // 4. SQI gate or stale feed: freeze state updates, dwell, TIS, recoveries & baseline capture
  if (signalNoisy || isStale) {
    if (e.excursionStart !== null) e.excursionStart += dtMs;
    if (e.bivExcursionStart !== null) e.bivExcursionStart += dtMs;
    return {
      snapshot: buildPolyvagalSnapshot(e, nowMs),
      completedBaseline: null,
      captureBlockedReason: null,
      signalReset: false
    };
  }

  // 5. Clean, fresh tick: EMA smoothing + warmup progression
  const alpha = 1 - Math.exp(-dt / POLYVAGAL_SMOOTH_TAU);
  if (e.smoothBpm <= 0) {
    e.smoothBpm = bpm;
    e.smoothRmssd = rmssd;
  } else {
    e.smoothBpm += (bpm - e.smoothBpm) * alpha;
    e.smoothRmssd += (rmssd - e.smoothRmssd) * alpha;
  }
  e.warmupSecs = Math.min(POLYVAGAL_WARMUP_SECONDS, e.warmupSecs + dt);

  // 6. Classic HR x RMSSD classification & 8 s dwell hysteresis (only after warmup)
  if (e.smoothBpm > 0 && e.warmupSecs >= POLYVAGAL_WARMUP_SECONDS) {
    const raw = classifyClassicAutonomic(e.smoothBpm, e.smoothRmssd, thresholds);
    if (raw === e.state) {
      e.pending = null;
      e.pendingSecs = 0;
    } else {
      if (raw === e.pending) e.pendingSecs += dt;
      else {
        e.pending = raw;
        e.pendingSecs = dt;
      }
      if (e.state === 'CALIBRATING' || e.pendingSecs >= POLYVAGAL_DWELL_SECONDS) {
        const prev = e.state;
        e.state = raw;
        e.pending = null;
        e.pendingSecs = 0;
        if (prev === 'VENTRAL' && raw !== 'VENTRAL') e.excursionStart = nowMs;
        if (raw === 'VENTRAL' && e.excursionStart !== null) {
          e.recoveries = [
            ...e.recoveries.slice(-19),
            Math.max(1, (nowMs - e.excursionStart) / 1000)
          ];
          e.excursionStart = null;
        }
      }
    }
    if (e.state !== 'CALIBRATING') {
      e.tis = { ...e.tis, [e.state]: e.tis[e.state] + dt };
    }
  }

  // 7. Berntson 2D quadrant dwell hysteresis (8 s), session tallies & recovery tracking
  if (e.smoothBpm > 0 && biv?.ready && biv.quadrant !== 'CALIBRATING') {
    const rawBiv = biv.quadrant;
    if (rawBiv === e.bivState) {
      e.bivPending = null;
      e.bivPendingSecs = 0;
    } else {
      if (rawBiv === e.bivPending) e.bivPendingSecs += dt;
      else {
        e.bivPending = rawBiv;
        e.bivPendingSecs = dt;
      }
      if (e.bivState === 'CALIBRATING' || e.bivPendingSecs >= POLYVAGAL_DWELL_SECONDS) {
        const prevBiv = e.bivState;
        e.bivState = rawBiv;
        e.bivPending = null;
        e.bivPendingSecs = 0;
        if (prevBiv === 'RECIPROCAL_VAGAL' && rawBiv !== 'RECIPROCAL_VAGAL') {
          e.bivExcursionStart = nowMs;
        }
        if (rawBiv === 'RECIPROCAL_VAGAL' && e.bivExcursionStart !== null) {
          e.bivRecoveries = [
            ...e.bivRecoveries.slice(-19),
            Math.max(1, (nowMs - e.bivExcursionStart) / 1000)
          ];
          e.bivExcursionStart = null;
        }
      }
    }
    e.bivTis = { ...e.bivTis, [e.bivState]: e.bivTis[e.bivState] + dt };
  }

  // 8. 60-second resting ln(RMSSD) baseline capture (strictly clean + hardware-only)
  if (e.capture) {
    if (isSimulating) {
      e.capture = null;
      captureBlockedReason = 'SIMULATING';
    } else if (isConnected === false) {
      e.capture = null;
      captureBlockedReason = 'DISCONNECTED';
    } else {
      e.capture.bpm.push(bpm);
      e.capture.lnRmssd.push(Math.log(rmssd));
      if (e.capture.bpm.length >= POLYVAGAL_CAPTURE_SECONDS) {
        const hb = computeMeanSd(e.capture.bpm);
        const lnRv = computeMeanSd(e.capture.lnRmssd);
        const geomRmssd = Math.exp(lnRv.m);
        completedBaseline = {
          bpm: hb.m,
          bpmSd: hb.sd,
          rmssd: geomRmssd,
          rmssdSd: geomRmssd * lnRv.sd,
          lnRmssd: lnRv.m,
          lnRmssdSd: lnRv.sd,
          samples: e.capture.bpm.length,
          capturedAt: nowMs
        };
        e.capture = null;
      }
    }
  }

  // 9. Append clean 1 Hz point to 3-minute trajectory timeline
  e.timeline.push({
    tMs: nowMs,
    bpm: e.smoothBpm,
    rmssd: e.smoothRmssd,
    symp: biv?.ready && Number.isFinite(biv.sympatheticAxis) ? clamp(biv.sympatheticAxis, 0, 100) : null,
    para: biv?.ready && Number.isFinite(biv.parasympatheticAxis) ? clamp(biv.parasympatheticAxis, 0, 100) : null,
    classicState: e.state,
    bivState: e.bivState
  });
  if (e.timeline.length > POLYVAGAL_TIMELINE_MAX_POINTS) {
    e.timeline.splice(0, e.timeline.length - POLYVAGAL_TIMELINE_MAX_POINTS);
  }
  e.timelineSeq += 1;

  return {
    snapshot: buildPolyvagalSnapshot(e, nowMs),
    completedBaseline,
    captureBlockedReason,
    signalReset
  };
}

// ---------- Coordinate Projections & Hover Inverse Math ----------

export function normHrX(hr: number): number {
  return clamp((hr - POLYVAGAL_HR_MIN) / (POLYVAGAL_HR_MAX - POLYVAGAL_HR_MIN), 0.02, 0.98);
}

export function normRmssdY(rv: number): number {
  const safeRv = Number.isFinite(rv) && rv > 0 ? rv : 1;
  return clamp(
    1 - (Math.log(Math.max(1, safeRv)) - LN_RV_MIN) / (LN_RV_MAX - LN_RV_MIN),
    0.02,
    0.98
  );
}

export function invertClassicPlot(
  nx: number,
  ny: number,
  thresholds: AutonomicThresholds
): { bpm: number; rmssd: number; state: AutonomicState } {
  const cx = clamp(nx, 0, 1);
  const cy = clamp(ny, 0, 1);
  const bpm = POLYVAGAL_HR_MIN + cx * (POLYVAGAL_HR_MAX - POLYVAGAL_HR_MIN);
  const rmssd = Math.exp(LN_RV_MIN + (1 - cy) * (LN_RV_MAX - LN_RV_MIN));
  return {
    bpm,
    rmssd,
    state: classifyClassicAutonomic(bpm, rmssd, thresholds)
  };
}

export function normBerntsonX(sympatheticAxis: number): number {
  return clamp(sympatheticAxis / 100, 0.02, 0.98);
}

export function normBerntsonY(parasympatheticAxis: number): number {
  return clamp(1 - parasympatheticAxis / 100, 0.02, 0.98);
}

export function invertBerntsonPlot(
  nx: number,
  ny: number
): { sympathetic: number; parasympathetic: number; quadrant: ActiveBerntsonQuadrant } {
  const sympathetic = clamp(nx, 0, 1) * 100;
  const parasympathetic = (1 - clamp(ny, 0, 1)) * 100;
  const highSymp = sympathetic >= 50;
  const highPara = parasympathetic >= 50;
  const quadrant: ActiveBerntsonQuadrant = highPara
    ? highSymp
      ? 'COACTIVATION'
      : 'RECIPROCAL_VAGAL'
    : highSymp
      ? 'RECIPROCAL_SYMPATHETIC'
      : 'COINHIBITION';
  return { sympathetic, parasympathetic, quadrant };
}

// ---------- Unified Breath Pacer Linkage & Protocol Recommendation ----------

/**
 * Resolves the single unified Breath Pacer state from App props or `breathSessionBridge`.
 * Returns `null` when stopped — `polyvagal` NEVER spawns a duplicate internal breath pacer.
 */
export function resolvePolyvagalPacerState(params: {
  bridgeSnap: DockedBreathSnapshot | null;
  isPacerRunning?: boolean;
  pacerState?: PolyvagalPacerStateInput;
  breathConfig?: PolyvagalBreathConfigInput;
  fallbackCadenceBpm?: number;
  fallbackInhaleRatio?: number;
}): PolyvagalLinkedPacerState | null {
  const {
    bridgeSnap,
    isPacerRunning = false,
    pacerState,
    breathConfig,
    fallbackCadenceBpm = 6.0,
    fallbackInhaleRatio = 0.42
  } = params;

  const safeFallbackRate = clamp(fallbackCadenceBpm, 3.5, 12);
  const safeFallbackInhale = clamp(fallbackInhaleRatio, 0.2, 0.75);

  const bridgeNonStandard = Boolean(
    bridgeSnap && bridgeSnap.isRunning && bridgeSnap.mode !== 'STANDARD'
  );
  if (!bridgeNonStandard && isPacerRunning && pacerState && breathConfig) {
    const inhale = Math.max(0, Number.isFinite(breathConfig.inhale) ? breathConfig.inhale : 0);
    const holdIn = Math.max(0, Number.isFinite(breathConfig.holdIn) ? breathConfig.holdIn : 0);
    const exhale = Math.max(0, Number.isFinite(breathConfig.exhale) ? breathConfig.exhale : 0);
    const holdOut = Math.max(0, Number.isFinite(breathConfig.holdOut) ? breathConfig.holdOut : 0);
    const cycleSec = inhale + holdIn + exhale + holdOut;

    if (cycleSec > 0.5) {
      const rateBpm = clamp(60 / cycleSec, 3.5, 15);
      const inhaleRatio = clamp((inhale + holdIn) / cycleSec, 0.2, 0.75);
      const rawTotal = Number.isFinite(pacerState.totalProgress) ? pacerState.totalProgress : 0;
      const phase01 = ((rawTotal % 1) + 1) % 1;
      const p = clamp(pacerState.progress, 0, 1);

      let volume01 = 0.5;
      if (pacerState.phase === 'Inhale') volume01 = 0.5 - 0.5 * Math.cos(Math.PI * p);
      else if (pacerState.phase === 'Hold (Full)') volume01 = 1.0;
      else if (pacerState.phase === 'Exhale') volume01 = 0.5 + 0.5 * Math.cos(Math.PI * p);
      else volume01 = 0.0;

      const isExhale = pacerState.phase === 'Exhale' || pacerState.phase === 'Hold (Empty)';
      return {
        phase01,
        inhaleRatio,
        rateBpm,
        isExhale,
        volume01,
        phaseLabel: pacerState.phase,
        source: 'PROPS'
      };
    }
  }

  if (bridgeSnap && bridgeSnap.isRunning) {
    let rateBpm = 0;
    if (
      typeof bridgeSnap.rateBpm === 'number' &&
      Number.isFinite(bridgeSnap.rateBpm) &&
      bridgeSnap.rateBpm > 0
    ) {
      rateBpm = bridgeSnap.rateBpm;
    } else {
      const m = /([\d.]+)\s*(?:\/m|br\/m|bpm)/i.exec(bridgeSnap.metaText || '');
      if (m) rateBpm = parseFloat(m[1]);
    }
    if (!(rateBpm >= 3.0 && rateBpm <= 20.0)) rateBpm = safeFallbackRate;

    const phaseLabel = bridgeSnap.phaseLabel || 'Breathing';
    const progress = clamp(bridgeSnap.progress, 0, 1);
    const orbScale = Number.isFinite(bridgeSnap.orbScale) ? bridgeSnap.orbScale : 0.65;
    const volume01 = clamp((orbScale - 0.3) / 0.7, 0, 1);
    const isHoldEmpty = /hold.*empty|empty|retention/i.test(phaseLabel);
    const isHoldFull = /hold.*full|full|top/i.test(phaseLabel);
    const isExhale = isHoldEmpty || /exhale|out|recover/i.test(phaseLabel);

    let phase01: number;
    if (isHoldFull) phase01 = safeFallbackInhale;
    else if (isHoldEmpty) phase01 = 0.995;
    else if (isExhale) phase01 = safeFallbackInhale + progress * (1 - safeFallbackInhale);
    else phase01 = progress * safeFallbackInhale;

    return {
      phase01: ((phase01 % 1) + 1) % 1,
      inhaleRatio: safeFallbackInhale,
      rateBpm: clamp(rateBpm, 3.5, 15),
      isExhale,
      volume01,
      phaseLabel,
      source: 'BRIDGE'
    };
  }

  return null;
}

/**
 * Recommends a physiologically grounded breathing pace for the current autonomic state
 * to hand off to the single unified Breath Pacer.
 */
export function recommendPolyvagalBreathProtocol(
  viewMode: CompassViewMode,
  classicState: AutonomicState,
  bivState: BerntsonQuadrant
): PolyvagalBreathProtocol {
  const isSympathetic =
    viewMode === 'BERNTSON'
      ? bivState === 'RECIPROCAL_SYMPATHETIC'
      : classicState === 'SYMPATHETIC';
  const isDorsal =
    viewMode === 'BERNTSON'
      ? bivState === 'COINHIBITION'
      : classicState === 'DORSAL';
  const isCoactivation =
    viewMode === 'BERNTSON'
      ? bivState === 'COACTIVATION'
      : classicState === 'PLAY';

  if (isSympathetic) {
    return {
      rateBpm: 5.5,
      inhaleFrac: 0.38,
      ratioLabel: '38/62 exhale',
      shouldNudge: true,
      labelIntuitive: 'Start Slow Out-Breath (5.5/m)',
      labelEmpirical: 'Start Vagal Brake Pace (5.5/m)',
      labelFrontier: 'Engage Ventral Exhale (5.5/m)',
      promptIntuitive: 'Your body is revved up. Longer, unhurried out-breaths help engage your calming brake.',
      promptEmpirical: 'Vagal withdrawal detected. A 5.5/min extended-exhale (38/62) protocol re-engages cardiac vagal outflow.',
      promptFrontier: 'Threat-mobilized field. Extended nasal exhalation (5.5/min) signals safety via vagal afferents.'
    };
  }

  if (isDorsal) {
    return {
      rateBpm: 7.5,
      inhaleFrac: 0.5,
      ratioLabel: '50/50 even',
      shouldNudge: true,
      labelIntuitive: 'Start Gentle 4/4 Rhythm (7.5/m)',
      labelEmpirical: 'Start Rhythmic 4/4 Pace (7.5/m)',
      labelFrontier: 'Re-engage Autonomic Rhythm (7.5/m)',
      promptIntuitive: 'Feeling flat or low battery? An even, gentle 4-in, 4-out rhythm can smoothly lift your energy.',
      promptEmpirical: 'Low autonomic reserve / coinhibition. Even 4 s / 4 s rhythmic pacing (7.5/min) gently recruits tone without over-driving vagal bradycardia.',
      promptFrontier: 'Conservation regime active. Steady, symmetric 4/4 breathing gently re-awakens autonomic oscillation.'
    };
  }

  if (isCoactivation) {
    return {
      rateBpm: 6.0,
      inhaleFrac: 0.4,
      ratioLabel: '40/60 exhale',
      shouldNudge: false,
      labelIntuitive: 'Guide Smooth Pace (6.0/m)',
      labelEmpirical: 'Start Coactivation Release (6.0/m)',
      labelFrontier: 'Harmonize Flow Field (6.0/m)',
      promptIntuitive: 'Both energy and calm brake are active together. Smooth 6/min breathing lets tension settle cleanly.',
      promptEmpirical: 'Dual sympathetic + vagal coactivation. Unforced 6.0/min (40/60) nasal pacing eases sympathetic drive while preserving V_index.',
      promptFrontier: 'High-energy engagement held in safety. Soft 0.10 Hz breathing stabilizes flow without tipping into conflict.'
    };
  }

  return {
    rateBpm: 6.0,
    inhaleFrac: 0.42,
    ratioLabel: '42/58 resonant',
    shouldNudge: false,
    labelIntuitive: 'Keep Calm Pace (6.0/m)',
    labelEmpirical: 'Start Resonant Pace (6.0/m)',
    labelFrontier: 'Sustain Open Field (6.0/m)',
    promptIntuitive: 'Calm and balanced. Optional 6/min breathing helps sustain your restful rhythm.',
    promptEmpirical: 'Reciprocal vagal balance held. Resonant 6.0/min (42/58) breathing sustains high-amplitude RSA.',
    promptFrontier: 'Open safety baseline active. Optional 0.10 Hz pacing deepens coherent heart-brain resonance.'
  };
}
