/**
 * Pure DSP, 2D centripetal phase-loop spline geometry, SQI/warmup/staleness gating,
 * empty-buffer reset detection, provenance resolution, and hardware-gated persistence
 * for the Autonomic Recovery Hysteresis Loop module.
 *
 * Strictly dependency-free (type-only imports) so it runs identically in Vite,
 * TypeScript typecheck, and Node `--experimental-strip-types` unit tests.
 */

import type { DiagnosticsMetrics } from '../types';
import type { Baseline, HysteresisEpisode, HysteresisPhase, TrajPoint } from './hysteresisEngine';

export const HYSTERESIS_CALIBRATE_MS = 30_000;
export const HYSTERESIS_MIN_REST_SAMPLES = 8;
export const HYSTERESIS_ARTIFACT_GATE_RATE = 0.2;
export const HYSTERESIS_SIGNAL_STALE_MS = 8_000;
export const HYSTERESIS_MAX_STORED_EPISODES = 10;
export const HYSTERESIS_EPISODES_STORAGE_KEY = 'heart.hysteresis.episodes.v1';
export const HYSTERESIS_GHOST_STORAGE_KEY = 'heart.hysteresis.ghost.v1';

export type HysteresisLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type HysteresisProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type HysteresisMetricKind = 'DIRECT' | 'MODEL' | 'EXPLORATORY';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface PersistResult {
  persisted: boolean;
  reason?: 'SIMULATING' | 'DISCONNECTED' | 'SQI_GATED' | 'STORAGE_ERROR';
}

export interface HistoryPointLike {
  hr: number;
  hrv: number;
}

export interface HistoryFingerprint {
  length: number;
  firstHr: number;
  firstHrv: number;
  lastHr: number;
  lastHrv: number;
}

export type HistoryTransition = 'EMPTY' | 'RESET' | 'NEW_SAMPLE' | 'UNCHANGED';

export interface HysteresisQualityParams {
  hasSignal: boolean;
  phase: HysteresisPhase;
  restSampleCount: number;
  calibrateElapsedMs: number;
  diagnostics?: DiagnosticsMetrics;
  externalEpochRejected?: boolean;
  externalArtifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen?: boolean;
  lastSampleAtMs?: number;
  nowMs?: number;
}

export interface HysteresisQualityState {
  hasSignal: boolean;
  isCalibrating: boolean;
  warmupPct: number;
  warmupRemainingSec: number;
  effectiveEpochRejected: boolean;
  effectiveArtifactRate: number;
  sqiGated: boolean;
  isStale: boolean;
  canIngestSample: boolean;
  canPersistHardware: boolean;
  canPersistEpisode: boolean;
}

export interface PhaseSplinePoint {
  hr: number;
  hrv: number;
  t: number;
}

export interface SplitEpisodeSplines {
  fullSpline: PhaseSplinePoint[];
  loadSpline: PhaseSplinePoint[];
  recoverySpline: PhaseSplinePoint[];
  peakPoint: PhaseSplinePoint | null;
}

export interface PhaseViewportBounds {
  minHr: number;
  maxHr: number;
  minHrv: number;
  maxHrv: number;
  spanHr: number;
  spanHrv: number;
}

export interface SplineArrow {
  x: number;
  y: number;
  angle: number;
}

export interface PhaseHoverHit {
  point: PhaseSplinePoint;
  px: number;
  py: number;
  dist: number;
  index: number;
  branch: 'LOAD' | 'RECOVERY' | 'TRAIL';
}

export interface TaggedEpisode extends HysteresisEpisode {
  persisted: boolean;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const clamp01 = (v: number): number => clamp(v, 0, 1);

/**
 * Hardware persistence gate: localStorage episode ledger & ghost selection may
 * ONLY persist when connected to real sensor hardware and not simulating.
 */
export function canPersistHardware(isConnected?: boolean, isSimulating?: boolean): boolean {
  return isConnected === true && !isSimulating;
}

/**
 * Resolves honest MetricReadout provenance.
 * Simulated or disconnected streams are NEVER labeled MEASURED.
 */
export function resolveHysteresisProvenance(
  kind: HysteresisMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean
): HysteresisProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  return canPersistHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

/**
 * Extracts fallback SQI signals from DiagnosticsMetrics when explicit
 * epochRejected / artifactRate props are omitted.
 */
export function extractDiagnosticsSqi(diagnostics?: DiagnosticsMetrics): {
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
    sanitizerRate = clamp01((100 - rep.validEpochPct) / 100);
  }

  // diagnostics.readinessArtifacts is stored as 0..100 percentage
  const readinessRate =
    Number.isFinite(diagnostics.readinessArtifacts) && diagnostics.readinessArtifacts > 0
      ? clamp01(diagnostics.readinessArtifacts / 100)
      : 0;

  return {
    epochRejected,
    artifactRate: Math.max(sanitizerRate, readinessRate)
  };
}

/**
 * Evaluates warmup readiness, artifact/SQI gating, signal staleness, and
 * recording eligibility for the Hysteresis module.
 */
export function evaluateHysteresisQuality({
  hasSignal,
  phase,
  restSampleCount,
  calibrateElapsedMs,
  diagnostics,
  externalEpochRejected = false,
  externalArtifactRate = 0,
  isConnected = false,
  isSimulating = false,
  isFrozen = false,
  lastSampleAtMs = 0,
  nowMs = Date.now()
}: HysteresisQualityParams): HysteresisQualityState {
  const diagSqi = extractDiagnosticsSqi(diagnostics);
  const extRate = clamp01(externalArtifactRate);
  const effectiveArtifactRate = Math.max(extRate, diagSqi.artifactRate);
  const effectiveEpochRejected = Boolean(externalEpochRejected) || diagSqi.epochRejected;
  const sqiGated =
    effectiveEpochRejected || effectiveArtifactRate > HYSTERESIS_ARTIFACT_GATE_RATE;

  const isStale =
    hasSignal &&
    !isFrozen &&
    lastSampleAtMs > 0 &&
    nowMs - lastSampleAtMs > HYSTERESIS_SIGNAL_STALE_MS;

  const isCalibrating = hasSignal && phase === 'CALIBRATING';
  let warmupPct = 0;
  let warmupRemainingSec = 0;
  if (!hasSignal) {
    warmupPct = 0;
    warmupRemainingSec = Math.ceil(HYSTERESIS_CALIBRATE_MS / 1000);
  } else if (phase === 'CALIBRATING') {
    const safeElapsed = Math.max(0, Number.isFinite(calibrateElapsedMs) ? calibrateElapsedMs : 0);
    const timeFrac = clamp01(safeElapsed / HYSTERESIS_CALIBRATE_MS);
    const sampleFrac = clamp01(Math.max(0, restSampleCount) / HYSTERESIS_MIN_REST_SAMPLES);
    warmupPct = Math.round(Math.min(timeFrac, sampleFrac) * 100);
    warmupRemainingSec = Math.max(0, Math.ceil((HYSTERESIS_CALIBRATE_MS - safeElapsed) / 1000));
  } else {
    warmupPct = 100;
    warmupRemainingSec = 0;
  }

  const hardwarePersist = canPersistHardware(isConnected, isSimulating);
  const canIngestSample = !sqiGated && !isFrozen;
  const canPersistEpisode = hardwarePersist && !sqiGated && !isStale;

  return {
    hasSignal,
    isCalibrating,
    warmupPct,
    warmupRemainingSec,
    effectiveEpochRejected,
    effectiveArtifactRate,
    sqiGated,
    isStale,
    canIngestSample,
    canPersistHardware: hardwarePersist,
    canPersistEpisode
  };
}

export function createHistoryFingerprint(
  history: readonly HistoryPointLike[] | null | undefined
): HistoryFingerprint | null {
  if (!history || history.length === 0) return null;
  const first = history[0];
  const last = history[history.length - 1];
  return {
    length: history.length,
    firstHr: Number.isFinite(first?.hr) ? first.hr : 0,
    firstHrv: Number.isFinite(first?.hrv) ? first.hrv : 0,
    lastHr: Number.isFinite(last?.hr) ? last.hr : 0,
    lastHrv: Number.isFinite(last?.hrv) ? last.hrv : 0
  };
}

/**
 * Classifies incoming `history` array updates so empty buffers and engine resets
 * cleanly clear stale trajectory/baseline state while rolling-cap updates keep advancing.
 */
export function detectHistoryTransition(
  prev: HistoryFingerprint | null,
  next: readonly HistoryPointLike[] | null | undefined,
  sameRef: boolean
): { transition: HistoryTransition; fingerprint: HistoryFingerprint | null } {
  if (!next || next.length === 0) {
    return { transition: 'EMPTY', fingerprint: null };
  }
  const fp = createHistoryFingerprint(next);
  if (sameRef && prev) {
    return { transition: 'UNCHANGED', fingerprint: fp };
  }
  if (!prev) {
    return { transition: 'NEW_SAMPLE', fingerprint: fp };
  }
  if (next.length < prev.length) {
    return { transition: 'RESET', fingerprint: fp };
  }
  return { transition: 'NEW_SAMPLE', fingerprint: fp };
}

/**
 * Display-only reflected-boundary Gaussian smoother for 2D phase trajectories.
 * Preserves start and end anchor coordinates exactly so splines meet the origin
 * and live marker without detaching. Never alters DSP metrics.
 */
export function smoothPhaseTrajectory(
  pts: readonly TrajPoint[],
  sigma = 0.85
): TrajPoint[] {
  const n = pts.length;
  if (n < 5 || !(sigma > 0.1)) {
    return pts.map(p => ({ t: p.t, hr: p.hr, hrv: p.hrv }));
  }

  const radius = Math.max(1, Math.min(4, Math.ceil(sigma * 2.5)));
  const kernel: number[] = new Array(radius * 2 + 1);
  const inv2s2 = 1 / (2 * sigma * sigma);
  let kSum = 0;
  for (let d = -radius; d <= radius; d++) {
    const w = Math.exp(-(d * d) * inv2s2);
    kernel[d + radius] = w;
    kSum += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  const out: TrajPoint[] = new Array(n);
  out[0] = { t: pts[0].t, hr: pts[0].hr, hrv: pts[0].hrv };
  out[n - 1] = { t: pts[n - 1].t, hr: pts[n - 1].hr, hrv: pts[n - 1].hrv };

  for (let i = 1; i < n - 1; i++) {
    let accHr = 0;
    let accHrv = 0;
    for (let d = -radius; d <= radius; d++) {
      let idx = i + d;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = Math.max(0, 2 * n - 2 - idx);
      const w = kernel[d + radius];
      accHr += pts[idx].hr * w;
      accHrv += pts[idx].hrv * w;
    }
    out[i] = { t: pts[i].t, hr: accHr, hrv: accHrv };
  }
  return out;
}

/**
 * Evaluates a single centripetal Catmull-Rom (alpha = 0.5) segment between p1 and p2
 * using neighbors p0 and p3. Guarantees C1 continuity with zero cusps or self-loops.
 */
function evalCentripetalSegment(
  p0: PhaseSplinePoint,
  p1: PhaseSplinePoint,
  p2: PhaseSplinePoint,
  p3: PhaseSplinePoint,
  subdivisions: number,
  out: PhaseSplinePoint[]
): void {
  const distPow = (a: PhaseSplinePoint, b: PhaseSplinePoint) => {
    const d = Math.hypot(b.hr - a.hr, b.hrv - a.hrv);
    return Math.sqrt(Math.max(1e-4, d)); // alpha = 0.5 centripetal
  };

  const t0 = 0;
  const t1 = t0 + distPow(p0, p1);
  const t2 = t1 + distPow(p1, p2);
  const t3 = t2 + distPow(p2, p3);

  const d10 = Math.max(1e-5, t1 - t0);
  const d21 = Math.max(1e-5, t2 - t1);
  const d32 = Math.max(1e-5, t3 - t2);
  const d20 = Math.max(1e-5, t2 - t0);
  const d31 = Math.max(1e-5, t3 - t1);

  for (let s = 1; s <= subdivisions; s++) {
    const frac = s / subdivisions;
    if (s === subdivisions) {
      out.push({ hr: p2.hr, hrv: p2.hrv, t: p2.t });
      continue;
    }
    const u = t1 + frac * d21;

    const a1Hr = ((t1 - u) / d10) * p0.hr + ((u - t0) / d10) * p1.hr;
    const a1Hrv = ((t1 - u) / d10) * p0.hrv + ((u - t0) / d10) * p1.hrv;

    const a2Hr = ((t2 - u) / d21) * p1.hr + ((u - t1) / d21) * p2.hr;
    const a2Hrv = ((t2 - u) / d21) * p1.hrv + ((u - t1) / d21) * p2.hrv;

    const a3Hr = ((t3 - u) / d32) * p2.hr + ((u - t2) / d32) * p3.hr;
    const a3Hrv = ((t3 - u) / d32) * p2.hrv + ((u - t2) / d32) * p3.hrv;

    const b1Hr = ((t2 - u) / d20) * a1Hr + ((u - t0) / d20) * a2Hr;
    const b1Hrv = ((t2 - u) / d20) * a1Hrv + ((u - t0) / d20) * a2Hrv;

    const b2Hr = ((t3 - u) / d31) * a2Hr + ((u - t1) / d31) * a3Hr;
    const b2Hrv = ((t3 - u) / d31) * a2Hrv + ((u - t1) / d31) * a3Hrv;

    const cHr = ((t2 - u) / d21) * b1Hr + ((u - t1) / d21) * b2Hr;
    const cHrv = ((t2 - u) / d21) * b1Hrv + ((u - t1) / d21) * b2Hrv;

    out.push({
      hr: clamp(cHr, 25, 230),
      hrv: clamp(cHrv, 0, 400),
      t: p1.t + (p2.t - p1.t) * frac
    });
  }
}

/**
 * Builds a smooth 2D centripetal Catmull-Rom phase-space spline through trajectory knots.
 * Automatically deduplicates coincident knots so chord parameterisation stays well-conditioned.
 */
export function buildCentripetalPhaseSpline(
  pts: readonly TrajPoint[],
  subdivisionsPerSeg = 6
): PhaseSplinePoint[] {
  if (!pts || pts.length === 0) return [];

  const dedup: PhaseSplinePoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!Number.isFinite(p.hr) || !Number.isFinite(p.hrv)) continue;
    const prev = dedup[dedup.length - 1];
    if (prev && Math.hypot(p.hr - prev.hr, p.hrv - prev.hrv) < 1e-3) {
      // Keep latest timestamp on stationary knot
      prev.t = p.t;
      continue;
    }
    dedup.push({ hr: p.hr, hrv: p.hrv, t: p.t });
  }

  const n = dedup.length;
  if (n <= 2) return dedup;

  const subs = Math.max(1, Math.min(16, Math.round(subdivisionsPerSeg)));
  const out: PhaseSplinePoint[] = [dedup[0]];

  for (let i = 0; i < n - 1; i++) {
    const p1 = dedup[i];
    const p2 = dedup[i + 1];
    const p0: PhaseSplinePoint =
      i > 0
        ? dedup[i - 1]
        : {
            hr: 2 * p1.hr - p2.hr,
            hrv: 2 * p1.hrv - p2.hrv,
            t: p1.t - (p2.t - p1.t)
          };
    const p3: PhaseSplinePoint =
      i + 2 < n
        ? dedup[i + 2]
        : {
            hr: 2 * p2.hr - p1.hr,
            hrv: 2 * p2.hrv - p1.hrv,
            t: p2.t + (p2.t - p1.t)
          };

    evalCentripetalSegment(p0, p1, p2, p3, subs, out);
  }

  return out;
}

/**
 * Precomputes smooth load and recovery splines for an episode trajectory,
 * seamlessly sharing the peak turnaround knot so both branches connect with C1 continuity.
 */
export function splitEpisodeSplines(
  epPts: readonly TrajPoint[],
  peakAt: number | null,
  subdivisionsPerSeg = 6
): SplitEpisodeSplines {
  if (!epPts || epPts.length < 2) {
    return {
      fullSpline: epPts ? epPts.map(p => ({ hr: p.hr, hrv: p.hrv, t: p.t })) : [],
      loadSpline: [],
      recoverySpline: [],
      peakPoint: epPts && epPts.length === 1 ? { hr: epPts[0].hr, hrv: epPts[0].hrv, t: epPts[0].t } : null
    };
  }

  const smoothed = smoothPhaseTrajectory(epPts, 0.85);
  const fullSpline = buildCentripetalPhaseSpline(smoothed, subdivisionsPerSeg);
  if (fullSpline.length === 0) {
    return { fullSpline: [], loadSpline: [], recoverySpline: [], peakPoint: null };
  }

  let peakIdx = fullSpline.length - 1;
  if (peakAt != null && Number.isFinite(peakAt)) {
    let bestDist = Infinity;
    for (let i = 0; i < fullSpline.length; i++) {
      const d = Math.abs(fullSpline[i].t - peakAt);
      if (d < bestDist) {
        bestDist = d;
        peakIdx = i;
      }
    }
  } else {
    let maxHr = -Infinity;
    for (let i = 0; i < fullSpline.length; i++) {
      if (fullSpline[i].hr > maxHr) {
        maxHr = fullSpline[i].hr;
        peakIdx = i;
      }
    }
  }

  const loadSpline = fullSpline.slice(0, peakIdx + 1);
  const recoverySpline = fullSpline.slice(peakIdx);
  const peakPoint = fullSpline[peakIdx] ?? null;

  return { fullSpline, loadSpline, recoverySpline, peakPoint };
}

/**
 * Computes physiological padded viewport bounds for HR (X) vs RMSSD (Y) phase plane.
 */
export function computePhaseViewportBounds(
  trail: readonly TrajPoint[],
  ep: readonly TrajPoint[],
  ghost: readonly TrajPoint[],
  baseline: Baseline | null
): PhaseViewportBounds {
  let loHr = Infinity;
  let hiHr = -Infinity;
  let loHrv = Infinity;
  let hiHrv = -Infinity;

  const include = (hr: number, hrv: number) => {
    if (!Number.isFinite(hr) || !Number.isFinite(hrv)) return;
    if (hr < loHr) loHr = hr;
    if (hr > hiHr) hiHr = hr;
    if (hrv < loHrv) loHrv = hrv;
    if (hrv > hiHrv) hiHrv = hrv;
  };

  for (let i = 0; i < trail.length; i++) include(trail[i].hr, trail[i].hrv);
  for (let i = 0; i < ep.length; i++) include(ep[i].hr, ep[i].hrv);
  for (let i = 0; i < ghost.length; i++) include(ghost[i].hr, ghost[i].hrv);

  if (baseline) {
    include(baseline.hr - 2 * baseline.hrSd - 2, baseline.hrv - 2 * baseline.hrvSd - 4);
    include(baseline.hr + 2 * baseline.hrSd + 2, baseline.hrv + 2 * baseline.hrvSd + 4);
  }

  if (!Number.isFinite(loHr) || !Number.isFinite(hiHr)) {
    loHr = 55;
    hiHr = 95;
  }
  if (!Number.isFinite(loHrv) || !Number.isFinite(hiHrv)) {
    loHrv = 15;
    hiHrv = 75;
  }

  let minHr = Math.max(35, Math.floor((loHr - 4) / 5) * 5);
  let maxHr = Math.min(210, Math.ceil((hiHr + 4) / 5) * 5);
  if (maxHr - minHr < 15) {
    const mid = 0.5 * (minHr + maxHr);
    minHr = Math.max(35, Math.floor((mid - 7.5) / 5) * 5);
    maxHr = Math.min(210, minHr + 15);
  }

  let minHrv = Math.max(0, Math.floor((loHrv - 5) / 10) * 10);
  let maxHrv = Math.min(300, Math.ceil((hiHrv + 5) / 10) * 10);
  if (maxHrv - minHrv < 20) {
    minHrv = Math.max(0, minHrv);
    maxHrv = Math.min(300, minHrv + 20);
  }

  return {
    minHr,
    maxHr,
    minHrv,
    maxHrv,
    spanHr: Math.max(15, maxHr - minHr),
    spanHrv: Math.max(20, maxHrv - minHrv)
  };
}

/**
 * Samples evenly-spaced flow-direction chevron anchors along a 2D spline in screen pixels.
 */
export function sampleSplineArrows(
  pts: readonly PhaseSplinePoint[],
  mapX: (hr: number) => number,
  mapY: (hrv: number) => number,
  minSpacingPx = 54
): SplineArrow[] {
  if (pts.length < 2) return [];
  const arrows: SplineArrow[] = [];
  let accum = minSpacingPx * 0.55;
  let prevX = mapX(pts[0].hr);
  let prevY = mapY(pts[0].hrv);

  for (let i = 1; i < pts.length; i++) {
    const x = mapX(pts[i].hr);
    const y = mapY(pts[i].hrv);
    const seg = Math.hypot(x - prevX, y - prevY);
    if (seg > 1e-3) {
      accum += seg;
      if (accum >= minSpacingPx) {
        arrows.push({ x, y, angle: Math.atan2(y - prevY, x - prevX) });
        accum = 0;
      }
      prevX = x;
      prevY = y;
    }
  }
  return arrows;
}

/**
 * Hit-tests a pointer coordinate against spline points for interactive phase inspection.
 */
export function findNearestPhasePoint(
  pts: readonly PhaseSplinePoint[],
  pointerX: number,
  pointerY: number,
  mapX: (hr: number) => number,
  mapY: (hrv: number) => number,
  branchOf: (p: PhaseSplinePoint) => 'LOAD' | 'RECOVERY' | 'TRAIL',
  maxDistPx = 22
): PhaseHoverHit | null {
  let best: PhaseHoverHit | null = null;
  let bestDist = maxDistPx;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const px = mapX(p.hr);
    const py = mapY(p.hrv);
    const dist = Math.hypot(px - pointerX, py - pointerY);
    if (dist <= bestDist) {
      bestDist = dist;
      best = { point: p, px, py, dist, index: i, branch: branchOf(p) };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Hardware-Gated Persistence (Zero writes while simulating or disconnected)
// ---------------------------------------------------------------------------

function resolveDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readHardwareEpisodes(storage?: StorageLike | null): HysteresisEpisode[] {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(HYSTERESIS_EPISODES_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr)
      ? arr
          .filter(
            (e): e is HysteresisEpisode =>
              Boolean(e && typeof e.id === 'string' && Array.isArray(e.points) && e.metrics)
          )
          .slice(0, HYSTERESIS_MAX_STORED_EPISODES)
      : [];
  } catch {
    return [];
  }
}

export function readHardwareGhostId(storage?: StorageLike | null): string | null {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return null;
  try {
    return store.getItem(HYSTERESIS_GHOST_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function persistHardwareEpisodes(
  episodes: readonly HysteresisEpisode[],
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated?: boolean;
    storage?: StorageLike | null;
  }
): PersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };

  const store = opts.storage === undefined ? resolveDefaultStorage() : opts.storage;
  if (!store) return { persisted: false, reason: 'STORAGE_ERROR' };
  try {
    store.setItem(
      HYSTERESIS_EPISODES_STORAGE_KEY,
      JSON.stringify(episodes.slice(0, HYSTERESIS_MAX_STORED_EPISODES))
    );
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

export function persistHardwareGhostId(
  ghostId: string | null,
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    storage?: StorageLike | null;
  }
): PersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };

  const store = opts.storage === undefined ? resolveDefaultStorage() : opts.storage;
  if (!store) return { persisted: false, reason: 'STORAGE_ERROR' };
  try {
    if (ghostId) {
      store.setItem(HYSTERESIS_GHOST_STORAGE_KEY, ghostId);
    } else if (store.removeItem) {
      store.removeItem(HYSTERESIS_GHOST_STORAGE_KEY);
    } else {
      store.setItem(HYSTERESIS_GHOST_STORAGE_KEY, '');
    }
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

/**
 * Merges in-memory session/demo episodes (unpersisted) with persisted real-hardware
 * episodes for display without ever mutating localStorage.
 */
export function mergeEpisodeLists(
  hardwareEpisodes: readonly HysteresisEpisode[],
  sessionEpisodes: readonly HysteresisEpisode[],
  maxEpisodes = HYSTERESIS_MAX_STORED_EPISODES
): TaggedEpisode[] {
  const seen = new Set<string>();
  const merged: TaggedEpisode[] = [];

  for (const ep of sessionEpisodes) {
    if (seen.has(ep.id)) continue;
    seen.add(ep.id);
    merged.push({ ...ep, persisted: false });
  }
  for (const ep of hardwareEpisodes) {
    if (seen.has(ep.id)) continue;
    seen.add(ep.id);
    merged.push({ ...ep, persisted: true });
  }
  return merged.slice(0, maxEpisodes);
}
