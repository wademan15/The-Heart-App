/**
 * Pure DSP, quality-gating, provenance, responsive canvas layout, and
 * hardware-gated persistence helpers for the Poincare Return Map module.
 *
 * Dependency-free (type-only imports) so it runs identically in Vite,
 * TypeScript typecheck, and Node `--experimental-strip-types` unit tests.
 */

import type { EspererMorphologyClass } from '../types';
import type { PoincareBaseline, PoincareStats } from './poincareAnalysis';

export const POINCARE_MIN_ELLIPSE_PAIRS = 24;
export const POINCARE_MIN_EXTENDED_PAIRS = 30;
export const POINCARE_MIN_HRA_OFF_IDENTITY = 10;
export const POINCARE_ARTIFACT_GATE_RATE = 0.2;
export const POINCARE_SIGNAL_STALE_MS = 8000;
export const POINCARE_BASELINE_STORAGE_KEY = 'heart.poincare.baselines.v1';
export const POINCARE_ELLIPSE_SCALE = 2;

export type PoincareLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type PoincareProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type PoincareMetricKind = 'GEOMETRIC' | 'MODEL' | 'EXPLORATORY';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PoincareBaselineSet {
  rest?: PoincareBaseline;
  last?: PoincareBaseline;
}

interface PoincareBaselineStore extends PoincareBaselineSet {
  draft?: PoincareBaseline;
}

export interface PersistResult {
  persisted: boolean;
  reason?: 'SIMULATING' | 'DISCONNECTED' | 'SQI_GATED' | 'WARMUP' | 'INVALID' | 'STORAGE_ERROR';
}

export interface PoincareQualityParams {
  stats: PoincareStats;
  rrLength: number;
  externalEpochRejected?: boolean;
  externalArtifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen?: boolean;
  lastBeatAtMs?: number;
  nowMs?: number;
}

export interface PoincareQualityState {
  hasSignal: boolean;
  hasEllipse: boolean;
  hasExtended: boolean;
  validPairs: number;
  totalPairs: number;
  rejectedPairs: number;
  localArtifactRate: number;
  effectiveArtifactRate: number;
  sqiGated: boolean;
  isStale: boolean;
  warmupEllipsePct: number;
  warmupExtendedPct: number;
  canPersistHardware: boolean;
  canRecordTrend: boolean;
  canSaveBaseline: boolean;
}

export interface PoincareEnrichment {
  ellipseAreaMs2: number;
  offIdentityCount: number;
  hraDefined: boolean;
  guzikGi: number | null;
  portaPi: number | null;
  ehlersEi: number | null;
  asymmetryBias: 'DECELERATION' | 'ACCELERATION' | 'SYMMETRIC' | 'UNAVAILABLE';
}

export interface RrBufferFingerprint {
  length: number;
  head: number;
  tail1: number;
  tail2: number;
  tail3: number;
}

export type RrBufferTransition = 'EMPTY' | 'RESET' | 'NEW_BEAT' | 'UNCHANGED';

export interface MultilagCanvasLayout {
  stacked: boolean;
  gridRect: { x: number; y: number; size: number };
  gridHeaderX: number;
  gridHeaderY: number;
  gridHeaderMaxW: number;
  gridFooterY: number;
  lagRect: { x: number; y: number; w: number; h: number };
  lagHeaderX: number;
  lagHeaderY: number;
  lagHeaderMaxW: number;
  divider: { x1: number; y1: number; x2: number; y2: number };
}

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

/**
 * Hardware persistence gate: localStorage baselines and session drafts may
 * ONLY persist when connected to real sensor hardware and not simulating.
 */
export function canPersistHardware(isConnected?: boolean, isSimulating?: boolean): boolean {
  return isConnected === true && !isSimulating;
}

/**
 * Resolves honest MetricReadout provenance.
 * Simulated or disconnected streams are NEVER labeled MEASURED.
 */
export function resolvePoincareProvenance(
  kind: PoincareMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean
): PoincareProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  return canPersistHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

/**
 * Evaluates warmup readiness, artifact/SQI gating, signal staleness, and
 * recording eligibility for the Poincare module.
 */
export function evaluatePoincareQuality({
  stats,
  rrLength,
  externalEpochRejected = false,
  externalArtifactRate = 0,
  isConnected = false,
  isSimulating = false,
  isFrozen = false,
  lastBeatAtMs = 0,
  nowMs = Date.now()
}: PoincareQualityParams): PoincareQualityState {
  const totalPairs = stats.pairs.length;
  const validPairs = stats.validCount;
  const rejectedPairs = stats.rejectedCount;
  const hasSignal = rrLength > 0 || totalPairs > 0;
  const hasEllipse = validPairs >= POINCARE_MIN_ELLIPSE_PAIRS;
  const hasExtended = validPairs >= POINCARE_MIN_EXTENDED_PAIRS && stats.extended.ready;

  const localArtifactRate = totalPairs > 0 ? rejectedPairs / totalPairs : 0;
  const extRate = clamp01(externalArtifactRate);
  const effectiveArtifactRate = Math.max(
    extRate,
    totalPairs >= 10 ? localArtifactRate : 0
  );

  const sqiGated =
    Boolean(externalEpochRejected) ||
    effectiveArtifactRate > POINCARE_ARTIFACT_GATE_RATE;

  const isStale =
    hasSignal &&
    !isFrozen &&
    lastBeatAtMs > 0 &&
    nowMs - lastBeatAtMs > POINCARE_SIGNAL_STALE_MS;

  const warmupEllipsePct = Math.min(100, (validPairs / POINCARE_MIN_ELLIPSE_PAIRS) * 100);
  const warmupExtendedPct = Math.min(100, (validPairs / POINCARE_MIN_EXTENDED_PAIRS) * 100);

  const hardwarePersist = canPersistHardware(isConnected, isSimulating);
  const canRecordTrend = hasEllipse && !isFrozen && !sqiGated && !isStale;
  const canSaveBaseline = hasEllipse && !sqiGated && !isStale;

  return {
    hasSignal,
    hasEllipse,
    hasExtended,
    validPairs,
    totalPairs,
    rejectedPairs,
    localArtifactRate,
    effectiveArtifactRate,
    sqiGated,
    isStale,
    warmupEllipsePct,
    warmupExtendedPct,
    canPersistHardware: hardwarePersist,
    canRecordTrend,
    canSaveBaseline
  };
}

/**
 * Computes Brennan ellipse area S = pi * SD1 * SD2, Ehlers asymmetry skewness (EI),
 * and safe definedness guards for Guzik GI / Porta PI so flat or short buffers
 * never surface misleading 0% asymmetry values.
 */
export function computePoincareEnrichment(stats: PoincareStats): PoincareEnrichment {
  const hasEllipse = stats.validCount >= POINCARE_MIN_ELLIPSE_PAIRS;
  const ellipseAreaMs2 =
    hasEllipse && stats.sd1 > 0 && stats.sd2 > 0
      ? Math.PI * stats.sd1 * stats.sd2
      : 0;

  const deltas: number[] = [];
  let offIdentityCount = 0;

  for (let i = 0; i < stats.pairs.length; i++) {
    const p = stats.pairs[i];
    if (!p.valid) continue;
    const d = p.y - p.x;
    deltas.push(d);
    if (d !== 0) offIdentityCount++;
  }

  const hraDefined =
    hasEllipse && offIdentityCount >= POINCARE_MIN_HRA_OFF_IDENTITY;

  if (!hraDefined) {
    return {
      ellipseAreaMs2,
      offIdentityCount,
      hraDefined: false,
      guzikGi: null,
      portaPi: null,
      ehlersEi: null,
      asymmetryBias: 'UNAVAILABLE'
    };
  }

  const n = deltas.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += deltas[i];
  const mean = sum / n;

  let m2 = 0;
  let m3 = 0;
  for (let i = 0; i < n; i++) {
    const c = deltas[i] - mean;
    const c2 = c * c;
    m2 += c2;
    m3 += c2 * c;
  }
  const variance = m2 / n;
  const sd = Math.sqrt(variance);
  const ehlersEi = sd > 1e-6 ? m3 / n / (sd * sd * sd) : 0;

  const guzikGi = stats.guzikGi;
  const portaPi = stats.portaPi;
  const asymmetryBias =
    guzikGi >= 53
      ? 'DECELERATION'
      : guzikGi <= 47
        ? 'ACCELERATION'
        : 'SYMMETRIC';

  return {
    ellipseAreaMs2,
    offIdentityCount,
    hraDefined: true,
    guzikGi,
    portaPi,
    ehlersEi,
    asymmetryBias
  };
}

/** Safe percentage difference vs a reference baseline. Returns null if undefined. */
export function computeBaselineDeltaPct(current: number, reference: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(reference) || reference <= 0.1) {
    return null;
  }
  return ((current - reference) / reference) * 100;
}

/**
 * Classifies transitions in the incoming RR array, including rolling-buffer
 * shifts at capacity (e.g. 1500 beats) and session resets to empty or short arrays.
 */
export function detectRrBufferChange(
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

// ---------------------------------------------------------------------------
// Tri-Lens Esperer Morphology Formatting (Zero Underscores, Zero Emojis)
// ---------------------------------------------------------------------------

const ESPERER_COPY: Record<
  EspererMorphologyClass,
  Record<PoincareLens, { label: string; description: string }>
> = {
  COMET: {
    INTUITIVE: {
      label: 'Comet',
      description: 'Healthy teardrop that widens smoothly as your heart slows.'
    },
    CLASSICAL: {
      label: 'Comet',
      description: 'Classic physiological comet widening along the identity axis at longer RR.'
    },
    FRONTIER: {
      label: 'Comet Attractor',
      description: 'Tapered vagal manifold expanding cleanly along slower cycle lengths.'
    }
  },
  TORPEDO: {
    INTUITIVE: {
      label: 'Torpedo',
      description: 'Even-width band; flexibility stays narrow even when your pulse slows.'
    },
    CLASSICAL: {
      label: 'Torpedo',
      description: 'Uniform-width profile indicating blunted vagal widening across HR ranges.'
    },
    FRONTIER: {
      label: 'Torpedo Cylinder',
      description: 'Constant-dispersion tube lacking rate-dependent parasympathetic flaring.'
    }
  },
  FAN: {
    INTUITIVE: {
      label: 'Wide Fan',
      description: 'Broadly flaring cloud showing strong calming shifts on slower beats.'
    },
    CLASSICAL: {
      label: 'Fan',
      description: 'Broadly flaring fan geometry with strong vagal expansion at longer RR.'
    },
    FRONTIER: {
      label: 'Flaring Fan',
      description: 'High-elasticity fan opening wide across decelerating phase trajectories.'
    }
  },
  ISLAND: {
    INTUITIVE: {
      label: 'Split Islands',
      description: 'Separate dot clusters from occasional skipped or early beats.'
    },
    CLASSICAL: {
      label: 'Island',
      description: 'Disconnected satellite islands consistent with intermittent ectopic clusters.'
    },
    FRONTIER: {
      label: 'Satellite Islands',
      description: 'Disjoint phase pockets separated from the primary sinus basin.'
    }
  },
  SIDE_LOBE: {
    INTUITIVE: {
      label: 'Side Cluster',
      description: 'A small extra group of dots off to one side from irregular beats.'
    },
    CLASSICAL: {
      label: 'Side-Lobe',
      description: 'Unilateral off-axis lobe consistent with isolated premature beats or pauses.'
    },
    FRONTIER: {
      label: 'Unilateral Side-Lobe',
      description: 'Asymmetric off-diagonal excursion flanking the primary sinus manifold.'
    }
  },
  DOUBLE_SIDE_LOBE: {
    INTUITIVE: {
      label: 'Twin Side Clusters',
      description: 'Extra dot groups on both sides of the main rhythm from irregular beats.'
    },
    CLASSICAL: {
      label: 'Double Side-Lobe',
      description: 'Bilateral ectopic side-lobes flanking the main sinus identity axis.'
    },
    FRONTIER: {
      label: 'Bilateral Side-Lobes',
      description: 'Paired off-diagonal basins bracketing the central sinus attractor.'
    }
  },
  NARROW_CIGAR: {
    INTUITIVE: {
      label: 'Tight Line',
      description: 'Compact cluster showing a stiff, low-flexibility rhythm right now.'
    },
    CLASSICAL: {
      label: 'Narrow Cigar',
      description: 'Tightly constricted profile reflecting low global variability and rigid tone.'
    },
    FRONTIER: {
      label: 'Constricted Filament',
      description: 'Collapsed phase-space radius with minimal transverse or orbital excursion.'
    }
  },
  CIRCULAR_CLOUD: {
    INTUITIVE: {
      label: 'Round Cloud',
      description: 'Balanced round spread with lively beat-to-beat adjustments.'
    },
    CLASSICAL: {
      label: 'Circular Cloud',
      description: 'Rounded cloud where short-term vagal swings match longer-range variance.'
    },
    FRONTIER: {
      label: 'Isotropic Cloud',
      description: 'Near-unity aspect ratio balancing transverse beat shifts and orbital range.'
    }
  },
  DIFFUSE_SCATTER: {
    INTUITIVE: {
      label: 'Wide Scatter',
      description: 'Very loose spread with little beat-to-beat smoothing.'
    },
    CLASSICAL: {
      label: 'Diffuse Scatter',
      description: 'Wide isotropic scatter lacking strong beat-to-beat serial correlation.'
    },
    FRONTIER: {
      label: 'Diffuse Dispersion',
      description: 'High-entropy phase scatter without a tight respiratory trajectory.'
    }
  },
  COMPLEX_CLUSTER: {
    INTUITIVE: {
      label: 'Layered Cloud',
      description: 'Shifting cluster formed as your breathing or calm level changes.'
    },
    CLASSICAL: {
      label: 'Complex Cluster',
      description: 'Multi-regime clustered trajectory spanning shifting autonomic states.'
    },
    FRONTIER: {
      label: 'Multi-Regime Cluster',
      description: 'Composite phase-space geometry bridging transitional autonomic basins.'
    }
  },
  CALIBRATING: {
    INTUITIVE: {
      label: 'Collecting',
      description: 'Gathering clean heartbeats before naming the pattern shape.'
    },
    CLASSICAL: {
      label: 'Calibrating',
      description: 'Collecting clean beat pairs for Esperer morphological classification.'
    },
    FRONTIER: {
      label: 'Calibrating',
      description: 'Sampling beat-pair phase geometry before topology classification.'
    }
  }
};

export function formatEspererMorphology(
  cls: EspererMorphologyClass,
  lens: PoincareLens
): { label: string; description: string } {
  const entry = ESPERER_COPY[cls] ?? ESPERER_COPY.CALIBRATING;
  return entry[lens] ?? entry.CLASSICAL;
}

// ---------------------------------------------------------------------------
// Hardware-Gated Baseline Persistence
// ---------------------------------------------------------------------------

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

export function isValidBaseline(value: unknown): value is PoincareBaseline {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<PoincareBaseline>;
  return (
    typeof b.meanRr === 'number' &&
    Number.isFinite(b.meanRr) &&
    b.meanRr >= 250 &&
    b.meanRr <= 2200 &&
    typeof b.sd1 === 'number' &&
    Number.isFinite(b.sd1) &&
    b.sd1 > 0 &&
    typeof b.sd2 === 'number' &&
    Number.isFinite(b.sd2) &&
    b.sd2 > 0 &&
    typeof b.pairs === 'number' &&
    Number.isFinite(b.pairs) &&
    b.pairs >= 1 &&
    typeof b.savedAt === 'number' &&
    Number.isFinite(b.savedAt)
  );
}

function readRawStore(storage: StorageLike | null): PoincareBaselineStore {
  if (!storage) return {};
  try {
    const raw = storage.getItem(POINCARE_BASELINE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PoincareBaselineStore>;
    const out: PoincareBaselineStore = {};
    if (isValidBaseline(parsed?.rest)) out.rest = parsed.rest;
    if (isValidBaseline(parsed?.last)) out.last = parsed.last;
    if (isValidBaseline(parsed?.draft)) out.draft = parsed.draft;
    return out;
  } catch {
    return {};
  }
}

function writeRawStore(store: PoincareBaselineStore, storage: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(POINCARE_BASELINE_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure read-only load of previously saved hardware baselines.
 * Never writes to localStorage; if a prior hardware draft exists, surfaces it as `last` in memory.
 */
export function readPoincareBaselines(
  storage: StorageLike | null = getDefaultStorage()
): PoincareBaselineSet {
  const s = readRawStore(storage);
  return {
    rest: s.rest,
    last: s.draft ?? s.last
  };
}

/**
 * Promotes a previously recorded hardware draft into `last` ONLY when connected
 * to real hardware (not simulating). Otherwise performs a pure read-only load.
 */
export function promoteHardwareDraft(opts: {
  isConnected?: boolean;
  isSimulating?: boolean;
  storage?: StorageLike | null;
}): PoincareBaselineSet {
  const storage = opts.storage === undefined ? getDefaultStorage() : opts.storage;
  const s = readRawStore(storage);
  if (s.draft && canPersistHardware(opts.isConnected, opts.isSimulating)) {
    s.last = s.draft;
    delete s.draft;
    writeRawStore(s, storage);
  }
  return {
    rest: s.rest,
    last: s.last ?? s.draft
  };
}

/**
 * Saves a resting baseline to localStorage ONLY when on live hardware,
 * warmed up, and free of SQI gating.
 */
export function persistHardwareRestBaseline(
  baseline: PoincareBaseline,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated: boolean;
    hasEllipse: boolean;
    storage?: StorageLike | null;
  }
): PersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };
  if (!opts.hasEllipse) return { persisted: false, reason: 'WARMUP' };
  if (!isValidBaseline(baseline)) return { persisted: false, reason: 'INVALID' };

  const storage = opts.storage === undefined ? getDefaultStorage() : opts.storage;
  const store = readRawStore(storage);
  store.rest = baseline;
  return writeRawStore(store, storage)
    ? { persisted: true }
    : { persisted: false, reason: 'STORAGE_ERROR' };
}

/**
 * Persists a rolling session draft to localStorage ONLY on live hardware,
 * clean SQI, and >= 30 valid beat pairs.
 */
export function persistHardwareSessionDraft(
  baseline: PoincareBaseline,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated: boolean;
    validCount: number;
    storage?: StorageLike | null;
  }
): PersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };
  if (opts.validCount < POINCARE_MIN_EXTENDED_PAIRS) {
    return { persisted: false, reason: 'WARMUP' };
  }
  if (!isValidBaseline(baseline)) return { persisted: false, reason: 'INVALID' };

  const storage = opts.storage === undefined ? getDefaultStorage() : opts.storage;
  const store = readRawStore(storage);
  store.draft = baseline;
  return writeRawStore(store, storage)
    ? { persisted: true }
    : { persisted: false, reason: 'STORAGE_ERROR' };
}

// ---------------------------------------------------------------------------
// Canvas Geometry & Responsive Non-Overlapping Layout Helpers
// ---------------------------------------------------------------------------

export function niceRrStep(span: number): number {
  return span <= 300 ? 50 : span <= 700 ? 100 : 200;
}

export function computeClassicTargetBounds(
  meanRr: number,
  sd1: number,
  sd2: number,
  reference?: PoincareBaseline
): { targetCenter: number; targetHalf: number } {
  const safeCenter = Number.isFinite(meanRr) && meanRr >= 250 && meanRr <= 2000 ? meanRr : 850;
  const maxAxis = Math.max(
    Number.isFinite(sd1) ? sd1 : 0,
    Number.isFinite(sd2) ? sd2 : 0,
    reference ? Math.max(reference.sd1, reference.sd2) : 0
  );
  const targetHalf = Math.max(160, Math.min(450, maxAxis * POINCARE_ELLIPSE_SCALE * 1.7));
  return { targetCenter: safeCenter, targetHalf };
}

export function clampClassicViewport(
  center: number,
  half: number
): { minRr: number; maxRr: number; span: number; step: number } {
  const minRr = Math.max(250, center - half);
  const maxRr = Math.min(2000, center + half);
  const span = Math.max(200, maxRr - minRr);
  return { minRr, maxRr, span, step: niceRrStep(span) };
}

/**
 * Computes strictly non-overlapping bounds for the 16x16 HRVF Density grid and
 * Multi-Lag (m=1..8) SD1/SD2 plot. Switches to a clean vertical stack below 480 px
 * so headers, axes, and curves never collide on narrow mobile or bento cards.
 */
export function computeMultilagLayout(width: number, height: number): MultilagCanvasLayout {
  const safeW = Math.max(200, width);
  const safeH = Math.max(180, height);
  const stacked = safeW < 480;

  if (stacked) {
    const splitY = Math.floor(safeH * 0.54);
    const topAvailH = Math.max(64, splitY - 40);
    const gridSize = Math.max(64, Math.min(safeW - 32, topAvailH));
    const gx = Math.floor((safeW - gridSize) / 2);
    const gy = 22;

    const lagTop = splitY + 24;
    const lagH = Math.max(48, safeH - lagTop - 22);
    const lagX = 40;
    const lagW = Math.max(80, safeW - lagX - 14);

    return {
      stacked: true,
      gridRect: { x: gx, y: gy, size: gridSize },
      gridHeaderX: 12,
      gridHeaderY: 14,
      gridHeaderMaxW: safeW - 24,
      gridFooterY: gy + gridSize + 12,
      lagRect: { x: lagX, y: lagTop, w: lagW, h: lagH },
      lagHeaderX: 12,
      lagHeaderY: splitY + 15,
      lagHeaderMaxW: safeW - 24,
      divider: { x1: 12, y1: splitY, x2: safeW - 12, y2: splitY }
    };
  }

  const splitX = Math.floor(safeW * 0.48);
  const gridSize = Math.max(84, Math.min(splitX - 32, safeH - 46));
  const gx = Math.floor((splitX - gridSize) / 2);
  const gy = 24;

  const lagX = splitX + 42;
  const lagW = Math.max(80, safeW - lagX - 14);
  const lagY = 26;
  const lagH = Math.max(68, safeH - 52);

  return {
    stacked: false,
    gridRect: { x: gx, y: gy, size: gridSize },
    gridHeaderX: Math.max(10, gx),
    gridHeaderY: 14,
    gridHeaderMaxW: Math.max(80, splitX - Math.max(10, gx) - 10),
    gridFooterY: gy + gridSize + 14,
    lagRect: { x: lagX, y: lagY, w: lagW, h: lagH },
    lagHeaderX: splitX + 12,
    lagHeaderY: 14,
    lagHeaderMaxW: Math.max(80, safeW - (splitX + 12) - 10),
    divider: { x1: splitX, y1: 12, x2: splitX, y2: safeH - 12 }
  };
}
