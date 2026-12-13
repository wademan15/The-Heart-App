/**
 * Pure DSP, quality-gating, provenance, responsive canvas layout, CSV export,
 * and real-hardware-only baseline persistence helpers for the Recurrence
 * Quantification Analysis (RQA) module.
 *
 * Dependency-free (type-only imports) so it runs identically in Vite,
 * TypeScript typecheck, and Node `--experimental-strip-types` unit tests.
 */

import type { RqaResult, RqaSettings, RqaState, SurrogateResult } from './rqaEngine';

export const RECURRENCE_ARTIFACT_GATE_RATE = 0.2;
export const RECURRENCE_SIGNAL_STALE_MS = 8000;
export const RECURRENCE_REFRESH_MS = 5000;
export const RECURRENCE_WARMUP_POLL_MS = 1000;
export const RECURRENCE_TREND_SPAN_MS = 5 * 60 * 1000;
export const RECURRENCE_TREND_MAX_POINTS = 72;
export const RECURRENCE_MIN_VECTORS = 30;
export const RECURRENCE_MIN_STATE_VECTORS = 90;
export const RECURRENCE_RANK_ALPHA = 0.05;
export const RECURRENCE_TRAPPING_THRESHOLD = 0.3;
export const RECURRENCE_SETTINGS_STORAGE_KEY = 'heart.rqa.settings.v1';
export const RECURRENCE_BASELINE_STORAGE_KEY = 'heart.rqa.baseline.v1';

export type RecurrenceLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type RecurrenceProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type RecurrenceMetricKind = 'DIRECT_RQA' | 'MODEL' | 'EXPLORATORY';
export type RecurrenceEffectiveState = RqaState | 'SQI_GATED';
export type RecurrenceSqiReason = 'EPOCH_REJECTED' | 'ARTIFACT_RATE' | null;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface RrBufferFingerprint {
  length: number;
  head: number;
  tail1: number;
  tail2: number;
  tail3: number;
}

export type RrBufferTransition = 'EMPTY' | 'RESET' | 'NEW_BEAT' | 'UNCHANGED';

export interface RecurrenceQualityParams {
  rawLength: number;
  cleanBeats: number;
  minBeats: number;
  stateBeats: number;
  windowBeats: number;
  resultOk: boolean;
  surrogateOk: boolean;
  vectors: number;
  localEpochRejected?: boolean;
  localValidEpochPct?: number;
  externalEpochRejected?: boolean;
  externalArtifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen?: boolean;
  lastBeatAtMs?: number;
  nowMs?: number;
}

export interface RecurrenceQualityState {
  hasSignal: boolean;
  matrixReady: boolean;
  stateReady: boolean;
  windowTooSmallForState: boolean;
  warmupMatrixPct: number;
  warmupStatePct: number;
  localArtifactRate: number;
  effectiveArtifactRate: number;
  sqiGated: boolean;
  sqiReason: RecurrenceSqiReason;
  isStale: boolean;
  canPersistHardware: boolean;
  canRecordTrend: boolean;
  canSaveBaseline: boolean;
}

export interface RecurrenceEnrichment {
  trappingIndex: number;
  rqaRatio: number;
  divergence: number;
  /** 0 = laminar/vertical dwell dominant, 0.5 = balanced, 1 = periodic/diagonal dominant */
  diagVertBalance: number;
  surrogateSignificant: boolean;
  detSurrogateDelta: number;
  lamSurrogateDelta: number;
}

export interface RecurrenceHardwareBaseline {
  det: number;
  lam: number;
  rec: number;
  lMean: number;
  tt: number;
  entr: number;
  trappingIndex: number;
  state: RqaState;
  settingsSig: string;
  beats: number;
  savedAt: number;
}

export interface BaselinePersistResult {
  persisted: boolean;
  reason?:
    | 'SIMULATING'
    | 'DISCONNECTED'
    | 'SQI_GATED'
    | 'STALE'
    | 'WARMUP'
    | 'INVALID'
    | 'STORAGE_ERROR';
}

export interface MatrixViewportLayout {
  ox: number;
  oy: number;
  size: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
}

export interface RecurrenceTrendPoint {
  t: number;
  det: number;
  lam: number;
  rec: number;
}

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Hardware persistence gate: physiological RQA baselines may ONLY persist to
 * localStorage when connected to real hardware and NOT simulating.
 */
export function canPersistHardware(isConnected?: boolean, isSimulating?: boolean): boolean {
  return isConnected === true && !isSimulating;
}

/**
 * Strict MetricReadout provenance resolver.
 * Simulated or disconnected streams are NEVER labeled MEASURED.
 */
export function resolveRecurrenceProvenance(
  kind: RecurrenceMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean
): RecurrenceProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  return canPersistHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

/**
 * Canonical settings signature used to check whether a saved resting baseline
 * is directly comparable to the active embedding & threshold configuration.
 */
export function settingsSignature(
  s: Pick<
    RqaSettings,
    'm' | 'tau' | 'epsMode' | 'epsFactor' | 'recTarget' | 'theiler' | 'lmin' | 'vmin' | 'window'
  >
): string {
  const thresh =
    s.epsMode === 'FIXED_REC' ? `rec:${s.recTarget.toFixed(1)}` : `sd:${s.epsFactor.toFixed(1)}`;
  return `m${s.m}|t${s.tau}|${thresh}|w${s.theiler}|l${s.lmin}|v${s.vmin}|n${s.window}`;
}

/**
 * Classifies transitions in the incoming RR buffer, including empty clears,
 * session resets (abrupt length drop), growing windows, and fixed-cap rolling shifts.
 */
export function detectRrSeriesTransition(
  prev: RrBufferFingerprint | null,
  nextRr: readonly number[]
): { transition: RrBufferTransition; fingerprint: RrBufferFingerprint } {
  const len = nextRr.length;
  const fingerprint: RrBufferFingerprint = {
    length: len,
    head: len > 0 ? nextRr[0] : NaN,
    tail1: len >= 1 ? nextRr[len - 1] : NaN,
    tail2: len >= 2 ? nextRr[len - 2] : NaN,
    tail3: len >= 3 ? nextRr[len - 3] : NaN
  };

  if (len === 0) {
    return { transition: 'EMPTY', fingerprint };
  }
  if (!prev || prev.length === 0) {
    return { transition: 'NEW_BEAT', fingerprint };
  }
  if (len < prev.length) {
    return { transition: 'RESET', fingerprint };
  }
  if (len > prev.length) {
    return { transition: 'NEW_BEAT', fingerprint };
  }

  const shifted =
    fingerprint.head !== prev.head ||
    fingerprint.tail1 !== prev.tail1 ||
    fingerprint.tail2 !== prev.tail2 ||
    fingerprint.tail3 !== prev.tail3;

  return {
    transition: shifted ? 'NEW_BEAT' : 'UNCHANGED',
    fingerprint
  };
}

/**
 * Evaluates two-stage RQA warmup (matrix readiness + 90-vector surrogate state readiness),
 * SQI artifact/epoch gating (>20% artifact rate or rejected epoch), signal staleness (>8 s),
 * and recording/persistence eligibility.
 */
export function evaluateRecurrenceQuality({
  rawLength,
  cleanBeats,
  minBeats,
  stateBeats,
  windowBeats,
  resultOk,
  surrogateOk,
  vectors,
  localEpochRejected = false,
  localValidEpochPct = 100,
  externalEpochRejected = false,
  externalArtifactRate = 0,
  isConnected = false,
  isSimulating = false,
  isFrozen = false,
  lastBeatAtMs = 0,
  nowMs = Date.now()
}: RecurrenceQualityParams): RecurrenceQualityState {
  const safeMin = Math.max(1, minBeats);
  const safeState = Math.max(safeMin, stateBeats);
  const hasSignal = rawLength > 0 || cleanBeats > 0;
  const matrixReady = Boolean(resultOk);
  const windowTooSmallForState = safeState > windowBeats;
  const stateReady =
    matrixReady &&
    Boolean(surrogateOk) &&
    vectors >= RECURRENCE_MIN_STATE_VECTORS &&
    !windowTooSmallForState;

  const localArtifactRate =
    rawLength >= 10 && Number.isFinite(localValidEpochPct)
      ? clamp01(1 - localValidEpochPct / 100)
      : 0;
  const extRate = clamp01(externalArtifactRate);
  const effectiveArtifactRate = Math.max(extRate, localArtifactRate);

  const anyEpochRejected = Boolean(externalEpochRejected || localEpochRejected);
  let sqiReason: RecurrenceSqiReason = null;
  if (anyEpochRejected) {
    sqiReason = 'EPOCH_REJECTED';
  } else if (effectiveArtifactRate > RECURRENCE_ARTIFACT_GATE_RATE) {
    sqiReason = 'ARTIFACT_RATE';
  }
  const sqiGated = sqiReason !== null;

  const isStale =
    hasSignal &&
    !isFrozen &&
    lastBeatAtMs > 0 &&
    Number.isFinite(nowMs) &&
    nowMs - lastBeatAtMs > RECURRENCE_SIGNAL_STALE_MS;

  const warmupMatrixPct = matrixReady
    ? 100
    : Math.max(0, Math.min(99, (cleanBeats / safeMin) * 100));
  const warmupStatePct = stateReady
    ? 100
    : Math.max(0, Math.min(99, (cleanBeats / safeState) * 100));

  const hardwarePersist = canPersistHardware(isConnected, isSimulating);
  const canRecordTrend = matrixReady && !isFrozen && !sqiGated && !isStale;
  const canSaveBaseline = stateReady && !sqiGated && !isStale;

  return {
    hasSignal,
    matrixReady,
    stateReady,
    windowTooSmallForState,
    warmupMatrixPct,
    warmupStatePct,
    localArtifactRate,
    effectiveArtifactRate,
    sqiGated,
    sqiReason,
    isStale,
    canPersistHardware: hardwarePersist,
    canRecordTrend,
    canSaveBaseline
  };
}

/**
 * Resolves the active display/audio state, ensuring SQI-gated epochs never
 * report misleading PERIODIC/LAMINAR classifications.
 */
export function resolveEffectiveRqaState(
  rawState: RqaState,
  sqiGated: boolean,
  resultOk: boolean
): RecurrenceEffectiveState {
  if (sqiGated) return 'SQI_GATED';
  if (!resultOk) return 'CALIBRATING';
  return rawState;
}

/**
 * Computes derived nonlinear RQA indices (trapping index, Webber-Zbilut RATIO,
 * divergence 1/Lmax, diagonal-vs-vertical balance, and surrogate effect deltas)
 * safely with zero NaN/Infinity outputs during warmup or degenerate buffers.
 */
export function computeRecurrenceEnrichment(
  result: RqaResult,
  surrogate: SurrogateResult
): RecurrenceEnrichment {
  if (!result.ok) {
    return {
      trappingIndex: 0,
      rqaRatio: 0,
      divergence: 0,
      diagVertBalance: 0.5,
      surrogateSignificant: false,
      detSurrogateDelta: 0,
      lamSurrogateDelta: 0
    };
  }

  const trap =
    result.det > 0 && result.lMean > 0
      ? (result.lam / result.det) * (result.tt / result.lMean)
      : 0;
  const rqaRatio = result.rec > 1e-6 ? result.det / result.rec : 0;
  const divergence = result.lmax > 0 ? 1 / result.lmax : 0;

  // Map trapping index monotonically into [0, 1] where 0.5 sits at RECURRENCE_TRAPPING_THRESHOLD (0.3)
  // Higher values (>0.5) indicate diagonal/periodic dominance; lower values (<0.5) indicate laminar dwell.
  const diagVertBalance =
    trap > 0
      ? clamp01(RECURRENCE_TRAPPING_THRESHOLD / (RECURRENCE_TRAPPING_THRESHOLD + trap))
      : result.det > 0
        ? 1
        : 0.5;

  const surrogateSignificant =
    surrogate.ok &&
    (surrogate.detP <= RECURRENCE_RANK_ALPHA + 1e-9 ||
      surrogate.lamP <= RECURRENCE_RANK_ALPHA + 1e-9);

  return {
    trappingIndex: Number.isFinite(trap) ? trap : 0,
    rqaRatio: Number.isFinite(rqaRatio) ? rqaRatio : 0,
    divergence: Number.isFinite(divergence) ? divergence : 0,
    diagVertBalance,
    surrogateSignificant,
    detSurrogateDelta: surrogate.ok ? result.det - surrogate.detMean : 0,
    lamSurrogateDelta: surrogate.ok ? result.lam - surrogate.lamMean : 0
  };
}

/** Safe percentage-point delta against a resting baseline value. */
export function computeRecurrenceBaselineDelta(current: number, baseline: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(baseline)) return null;
  return current - baseline;
}

// ---------------------------------------------------------------------------
// Tri-Lens State Formatting (Dark + Light High Contrast, Zero Emojis)
// ---------------------------------------------------------------------------

interface StateVisualEntry {
  accentDark: string;
  accentLight: string;
  labels: Record<RecurrenceLens, { label: string; shortLabel: string }>;
}

const STATE_VISUALS: Record<RecurrenceEffectiveState, StateVisualEntry> = {
  PERIODIC: {
    accentDark: '#22d3ee',
    accentLight: '#0e7490',
    labels: {
      INTUITIVE: { label: 'Steady rhythm', shortLabel: 'Steady' },
      CLASSICAL: { label: 'PERIODIC', shortLabel: 'PERIODIC' },
      FRONTIER: { label: 'Limit-Cycle Attractor', shortLabel: 'Limit-Cycle' }
    }
  },
  LAMINAR: {
    accentDark: '#fbbf24',
    accentLight: '#b45309',
    labels: {
      INTUITIVE: { label: 'Slow & lingering', shortLabel: 'Lingering' },
      CLASSICAL: { label: 'LAMINAR', shortLabel: 'LAMINAR' },
      FRONTIER: { label: 'Quasi-Stationary Dwell', shortLabel: 'Laminar Dwell' }
    }
  },
  CHAOS: {
    accentDark: '#94a3b8',
    accentLight: '#475569',
    labels: {
      INTUITIVE: { label: 'Loose & irregular', shortLabel: 'Irregular' },
      CLASSICAL: { label: 'IRREGULAR', shortLabel: 'IRREGULAR' },
      FRONTIER: { label: 'Stochastic / High-Dim', shortLabel: 'Stochastic' }
    }
  },
  CALIBRATING: {
    accentDark: '#64748b',
    accentLight: '#475569',
    labels: {
      INTUITIVE: { label: 'Listening...', shortLabel: 'Listening' },
      CLASSICAL: { label: 'CALIBRATING', shortLabel: 'CALIBRATING' },
      FRONTIER: { label: 'Acquiring Embedding', shortLabel: 'Acquiring' }
    }
  },
  SQI_GATED: {
    accentDark: '#f59e0b',
    accentLight: '#b45309',
    labels: {
      INTUITIVE: { label: 'Signal noise', shortLabel: 'Noise' },
      CLASSICAL: { label: 'SQI GATED', shortLabel: 'SQI GATED' },
      FRONTIER: { label: 'Epoch Gated (Noise)', shortLabel: 'SQI Gated' }
    }
  }
};

export function formatRqaState(
  state: RecurrenceEffectiveState,
  lens: RecurrenceLens,
  isDarkMode = true
): { label: string; shortLabel: string; accent: string } {
  const entry = STATE_VISUALS[state] ?? STATE_VISUALS.CALIBRATING;
  const copy = entry.labels[lens] ?? entry.labels.CLASSICAL;
  return {
    label: copy.label,
    shortLabel: copy.shortLabel,
    accent: isDarkMode ? entry.accentDark : entry.accentLight
  };
}

// ---------------------------------------------------------------------------
// Real-Hardware-Only Baseline Persistence
// ---------------------------------------------------------------------------

export function isValidRecurrenceBaseline(value: unknown): value is RecurrenceHardwareBaseline {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<RecurrenceHardwareBaseline>;
  const validStates: RqaState[] = ['PERIODIC', 'LAMINAR', 'CHAOS', 'CALIBRATING'];
  return (
    typeof b.det === 'number' &&
    Number.isFinite(b.det) &&
    b.det >= 0 &&
    b.det <= 100 &&
    typeof b.lam === 'number' &&
    Number.isFinite(b.lam) &&
    b.lam >= 0 &&
    b.lam <= 100 &&
    typeof b.rec === 'number' &&
    Number.isFinite(b.rec) &&
    b.rec >= 0 &&
    b.rec <= 100 &&
    typeof b.lMean === 'number' &&
    Number.isFinite(b.lMean) &&
    b.lMean >= 0 &&
    typeof b.tt === 'number' &&
    Number.isFinite(b.tt) &&
    b.tt >= 0 &&
    typeof b.entr === 'number' &&
    Number.isFinite(b.entr) &&
    b.entr >= 0 &&
    typeof b.trappingIndex === 'number' &&
    Number.isFinite(b.trappingIndex) &&
    b.trappingIndex >= 0 &&
    typeof b.state === 'string' &&
    validStates.includes(b.state as RqaState) &&
    typeof b.settingsSig === 'string' &&
    b.settingsSig.length > 0 &&
    typeof b.beats === 'number' &&
    Number.isFinite(b.beats) &&
    b.beats >= 1 &&
    typeof b.savedAt === 'number' &&
    Number.isFinite(b.savedAt)
  );
}

/** Pure read-only load of a saved hardware resting RQA baseline. Never mutates storage. */
export function readRecurrenceBaseline(
  storage: StorageLike | null = getDefaultStorage()
): RecurrenceHardwareBaseline | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(RECURRENCE_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidRecurrenceBaseline(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Persists a resting RQA baseline to localStorage ONLY when connected to real
 * hardware, not simulating, fully warmed up (surrogate state ready), fresh, and clean SQI.
 */
export function persistRecurrenceBaseline(
  baseline: RecurrenceHardwareBaseline,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated: boolean;
    isStale: boolean;
    stateReady: boolean;
    storage?: StorageLike | null;
  }
): BaselinePersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };
  if (opts.isStale) return { persisted: false, reason: 'STALE' };
  if (!opts.stateReady) return { persisted: false, reason: 'WARMUP' };
  if (!isValidRecurrenceBaseline(baseline)) return { persisted: false, reason: 'INVALID' };

  const storage = opts.storage === undefined ? getDefaultStorage() : opts.storage;
  if (!storage) return { persisted: false, reason: 'STORAGE_ERROR' };
  try {
    storage.setItem(RECURRENCE_BASELINE_STORAGE_KEY, JSON.stringify(baseline));
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

export function clearRecurrenceBaseline(
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(RECURRENCE_BASELINE_STORAGE_KEY);
    } else {
      storage.setItem(RECURRENCE_BASELINE_STORAGE_KEY, '');
    }
  } catch {
    // Storage unavailable
  }
}

// ---------------------------------------------------------------------------
// Canvas Geometry & Clamping Helpers
// ---------------------------------------------------------------------------

/**
 * Computes strictly non-overlapping square bounds for the recurrence matrix
 * leaving crisp margins for beat-index ticks and axis labels across mobile & desktop.
 */
export function computeMatrixViewport(width: number, height: number): MatrixViewportLayout {
  const safeW = Math.max(120, width);
  const safeH = Math.max(120, height);
  const padL = safeW < 300 ? 28 : 36;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const availW = Math.max(40, safeW - padL - padR);
  const availH = Math.max(40, safeH - padT - padB);
  const size = Math.max(40, Math.min(availW, availH));
  const ox = Math.floor(padL + (availW - size) / 2);
  const oy = Math.floor(padT + (availH - size) / 2);
  return { ox, oy, size, padL, padR, padT, padB };
}

export function clampCanvasBox(
  x: number,
  y: number,
  w: number,
  h: number,
  maxW: number,
  maxH: number
): { x: number; y: number } {
  return {
    x: Math.max(4, Math.min(Math.max(4, maxW - w - 4), x)),
    y: Math.max(4, Math.min(Math.max(4, maxH - h - 4), y))
  };
}

// ---------------------------------------------------------------------------
// Deterministic CSV Export Builder
// ---------------------------------------------------------------------------

export function buildRecurrenceCsv(params: {
  settings: RqaSettings;
  result: RqaResult;
  surrogate: SurrogateResult;
  enrichment: RecurrenceEnrichment;
  effectiveState: RecurrenceEffectiveState;
  trend: readonly RecurrenceTrendPoint[];
  isConnected?: boolean;
  isSimulating?: boolean;
  sqiGated: boolean;
  artifactRate: number;
}): string {
  const {
    settings,
    result,
    surrogate,
    enrichment,
    effectiveState,
    trend,
    isConnected,
    isSimulating,
    sqiGated,
    artifactRate
  } = params;

  const sourceLabel = isSimulating
    ? 'SIMULATOR'
    : isConnected === true
      ? 'HARDWARE_SENSOR'
      : 'UNVERIFIED_OR_DISCONNECTED';

  const lines: string[] = [];
  lines.push('section,key,value');
  lines.push(`meta,source,${sourceLabel}`);
  lines.push(`meta,sqi_gated,${sqiGated ? 'true' : 'false'}`);
  lines.push(`meta,artifact_rate_pct,${(clamp01(artifactRate) * 100).toFixed(1)}`);

  (Object.entries(settings) as Array<[string, string | number]>).forEach(([k, v]) => {
    lines.push(`settings,${k},${v}`);
  });

  const metricRows: Array<[string, number | string]> = [
    ['state', effectiveState],
    ['beats', result.beats],
    ['vectors', result.n],
    ['eps_ms', result.eps.toFixed(2)],
    ['REC_pct', result.rec.toFixed(3)],
    ['DET_pct', result.det.toFixed(3)],
    ['L_mean', result.lMean.toFixed(3)],
    ['L_max', result.lmax],
    ['DIV', enrichment.divergence.toFixed(4)],
    ['ENTR_bits', result.entr.toFixed(3)],
    ['LAM_pct', result.lam.toFixed(3)],
    ['TT', result.tt.toFixed(3)],
    ['V_max', result.vmax],
    ['trapping_index', enrichment.trappingIndex.toFixed(4)],
    ['rqa_ratio_det_rec', enrichment.rqaRatio.toFixed(4)],
    ['surrogate_DET_mean', surrogate.detMean.toFixed(3)],
    ['surrogate_DET_sd', surrogate.detSd.toFixed(3)],
    ['surrogate_DET_z', surrogate.detZ.toFixed(3)],
    ['surrogate_LAM_z', surrogate.lamZ.toFixed(3)],
    ['surrogate_DET_p', surrogate.detP.toFixed(4)],
    ['surrogate_LAM_p', surrogate.lamP.toFixed(4)]
  ];
  metricRows.forEach(([k, v]) => lines.push(`metrics,${k},${v}`));

  lines.push('');
  lines.push('trend_time_iso,DET_pct,LAM_pct,REC_pct');
  trend.forEach(p => {
    const iso =
      Number.isFinite(p.t) && p.t >= -8.64e15 && p.t <= 8.64e15 ? new Date(p.t).toISOString() : '';
    const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '');
    lines.push(`${iso},${f2(p.det)},${f2(p.lam)},${f2(p.rec)}`);
  });

  lines.push('');
  lines.push('beat_index,rr_ms');
  result.rr.forEach((v, k) => lines.push(`${k + 1},${v.toFixed(1)}`));

  return lines.join('\n');
}
