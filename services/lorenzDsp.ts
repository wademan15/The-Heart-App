/**
 * Pure DSP, quality-gating, provenance, point-cloud projection, diagnostic curve
 * extraction, and hardware-gated persistence helpers for the Takens Phase-Space
 * Attractor module (`lorenz`).
 *
 * Strictly zero DOM, React, or Web Audio dependencies so every helper runs
 * identically in Vite, TypeScript typecheck, and Node `--experimental-strip-types`
 * unit tests.
 */

import type { TakensInfoFlowMetrics } from '../types.ts';
import { reconstructBeatsKamath } from './beatReconstruction.ts';
import {
  MIN_ANALYSIS_BEATS,
  softCompress,
  type TakensAnalysis,
  type TakensState,
  type ViewFrame
} from './takensAnalytics.ts';

export const LORENZ_MAX_POINTS = 256;
export const LORENZ_KNEE = 1.2;
export const LORENZ_CAGE = 1.6;
export const LORENZ_SOFT_LIMIT = 1.55;
export const LORENZ_ARTIFACT_GATE_RATE = 0.2;
export const LORENZ_SIGNAL_STALE_MS = 8000;
export const LORENZ_MIN_FREEZE_VECTORS = 8;
export const LORENZ_BASELINE_STORAGE_KEY = 'heart.lorenz.baseline.v1';

export type LorenzViewMode = '3d' | 'xy' | 'xz';
export type LorenzColorMode = 'infoFlow' | 'scalingAlpha' | 'age' | 'accel';
export type LorenzCurveTab = 'gp' | 'ami' | 'lle';
export type LorenzVerdict = 'PENDING' | 'DETECTED' | 'POSSIBLE' | 'NOT_DETECTED';
export type LorenzProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type LorenzMetricKind = 'EMPIRICAL' | 'MODEL' | 'EXPLORATORY';
export type LorenzBufferTransition = 'EMPTY' | 'RESET' | 'NEW_BEAT' | 'UNCHANGED';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface LorenzTripletPoint {
  x: number;
  y: number;
  z: number;
}

export interface LorenzGhostBaseline {
  rr: number[];
  tau: number;
  d2: number | null;
  savedAt: number;
  persisted: boolean;
  id: number;
}

export interface LorenzPersistResult {
  persisted: boolean;
  reason?: 'SIMULATING' | 'DISCONNECTED' | 'SQI_GATED' | 'STALE' | 'WARMUP' | 'INVALID' | 'STORAGE_ERROR';
}

export interface LorenzExtractedSeries {
  rr: number[];
  rawCount: number;
  repairedCount: number;
  pvcCount: number;
  localArtifactRate: number;
  localEpochRejected: boolean;
  validEpochPct: number;
}

export interface LorenzBufferFingerprint {
  length: number;
  head: number;
  tail1: number;
  tail2: number;
  tail3: number;
}

export interface LorenzQualityParams {
  beatsAvailable: number;
  rawCount: number;
  vectorsAvailable: number;
  analysisReady: boolean;
  localArtifactRate?: number;
  localEpochRejected?: boolean;
  externalEpochRejected?: boolean;
  externalArtifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  lastBeatAtMs?: number;
  nowMs?: number;
}

export interface LorenzQualityState {
  hasSignal: boolean;
  beatsAvailable: number;
  ready: boolean;
  warmupPct: number;
  beatsRemaining: number;
  localArtifactRate: number;
  effectiveArtifactRate: number;
  sqiGated: boolean;
  isStale: boolean;
  canRunAnalysis: boolean;
  canUpdateState: boolean;
  canPersistHardware: boolean;
  canFreezeBaseline: boolean;
}

export interface LorenzPointCloud {
  n: number;
  start: number;
  tau: number;
  /** Soft-compressed normalized coordinates in [-1.55, 1.55]. */
  xs: Float32Array;
  ys: Float32Array;
  zs: Float32Array;
  /** Raw RR coordinates in ms for exact hover inspection and re-projection. */
  rawX: Float32Array;
  rawY: Float32Array;
  rawZ: Float32Array;
  /** Flat RGB triples (0..255) calibrated for dark canvas. */
  rgbDark: Uint8Array;
  /** Flat RGB triples (0..255) calibrated for light canvas. */
  rgbLight: Uint8Array;
  outlierFlags: Uint8Array;
  outlierCount: number;
}

export interface LorenzPlotRect {
  x0: number;
  y0: number;
  size: number;
}

export interface LorenzHoverMatch {
  index: number;
  rrA: number;
  rrB: number;
  alphaI: number | null;
  deltaI: number | null;
  isOutlier: boolean;
  px: number;
  py: number;
  distPx: number;
}

export interface LorenzDiagnosticCurves {
  ready: boolean;
  gpLogR: number[];
  gpLogC: number[];
  d2Slope: number | null;
  d2R2: number;
  amiLags: number[];
  amiValues: number[];
  chosenTau: number;
  lleSteps: number[];
  lleCurve: number[];
  lleSlope: number | null;
}

export interface LorenzAudioTelemetry {
  d2: number | null;
  predictability: number;
  netInfoFlow: number;
  state: TakensState;
  ready: boolean;
  sqiGated: boolean;
}

export interface LorenzAudioParams {
  warmth: number;
  convergence: number;
  filterHz: number;
  detuneHz: number;
  masterGainScale: number;
}

export const LORENZ_PALETTE_DARK = {
  old: '#27507a',
  mid: '#22d3ee',
  fresh: '#fbbf24',
  decel: '#38bdf8',
  accel: '#fbbf24',
  steady: '#94a3b8',
  outlier: '#fb7185',
  ghost: '#a78bfa',
  creationLo: '#f59e0b',
  creationHi: '#fb7185',
  dissipLo: '#22d3ee',
  dissipHi: '#2dd4bf',
  neutralLo: '#64748b',
  neutralHi: '#94a3b8',
  alphaEctopicLo: '#fb7185',
  alphaEctopicHi: '#f43f5e',
  alphaEdge: '#a78bfa',
  alphaCore: '#22d3ee'
} as const;

export const LORENZ_PALETTE_LIGHT = {
  old: '#1e3a5f',
  mid: '#0284c7',
  fresh: '#d97706',
  decel: '#0369a1',
  accel: '#b45309',
  steady: '#475569',
  outlier: '#e11d48',
  ghost: '#7c3aed',
  creationLo: '#d97706',
  creationHi: '#e11d48',
  dissipLo: '#0284c7',
  dissipHi: '#0d9488',
  neutralLo: '#475569',
  neutralHi: '#64748b',
  alphaEctopicLo: '#e11d48',
  alphaEctopicHi: '#be123c',
  alphaEdge: '#7c3aed',
  alphaCore: '#0284c7'
} as const;

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

function parseHexRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16)
  ];
}

function lerpHex(a: string, b: string, t: number): [number, number, number] {
  const k = clamp01(t);
  const pa = parseHexRgb(a);
  const pb = parseHexRgb(b);
  return [
    pa[0] + (pb[0] - pa[0]) * k,
    pa[1] + (pb[1] - pa[1]) * k,
    pa[2] + (pb[2] - pa[2]) * k
  ];
}

/**
 * Hardware persistence gate: localStorage baselines may ONLY persist when
 * connected to real sensor hardware and not running the demo simulator.
 */
export function canPersistLorenzHardware(
  isConnected?: boolean,
  isSimulating?: boolean
): boolean {
  return isConnected === true && !isSimulating;
}

/**
 * Resolves transparent MetricReadout provenance.
 * Simulated or disconnected streams are NEVER labeled MEASURED.
 */
export function resolveLorenzProvenance(
  kind: LorenzMetricKind,
  isConnected?: boolean,
  isSimulating?: boolean
): LorenzProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  return canPersistLorenzHardware(isConnected, isSimulating) ? 'MEASURED' : 'MODEL';
}

/**
 * Rebuilds the beat-to-beat RR series from the worker's tau=1 triplets and
 * sanitizes it through Kamath Type A/B reconstruction while preserving exact
 * local artifact and epoch-rejection diagnostics for SQI gating.
 */
export function extractLorenzRrSeries(
  points: ArrayLike<LorenzTripletPoint> | null | undefined
): LorenzExtractedSeries {
  if (!points || points.length === 0) {
    return {
      rr: [],
      rawCount: 0,
      repairedCount: 0,
      pvcCount: 0,
      localArtifactRate: 0,
      localEpochRejected: false,
      validEpochPct: 0
    };
  }

  const raw: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p && Number.isFinite(p.x)) raw.push(p.x);
  }
  const last = points[points.length - 1];
  if (last && Number.isFinite(last.y)) raw.push(last.y);
  if (last && Number.isFinite(last.z)) raw.push(last.z);

  const rawCount = raw.length;
  if (rawCount === 0) {
    return {
      rr: [],
      rawCount: 0,
      repairedCount: 0,
      pvcCount: 0,
      localArtifactRate: 0,
      localEpochRejected: false,
      validEpochPct: 0
    };
  }

  if (rawCount < 5) {
    const filtered = raw.filter(v => v >= 300 && v <= 2000);
    return {
      rr: filtered,
      rawCount,
      repairedCount: 0,
      pvcCount: 0,
      localArtifactRate: 0,
      localEpochRejected: false,
      validEpochPct: filtered.length > 0 ? 100 : 0
    };
  }

  const kamath = reconstructBeatsKamath(raw);
  const repairedCount =
    kamath.typeACount + kamath.typeBCount + kamath.splineRepairedCount;
  const validEpochPct = Number.isFinite(kamath.validEpochPct)
    ? Math.max(0, Math.min(100, kamath.validEpochPct))
    : 100;
  const localArtifactRate = clamp01(1 - validEpochPct / 100);

  return {
    rr: kamath.nnIntervals,
    rawCount,
    repairedCount,
    pvcCount: kamath.pvcRawIndices.length,
    localArtifactRate,
    localEpochRejected: Boolean(kamath.epochRejected),
    validEpochPct
  };
}

/**
 * Compact fingerprint of an RR buffer to detect disconnects, simulator preset
 * swaps, and steady single-beat arrivals reliably.
 */
export function fingerprintRrSeries(
  rr: ArrayLike<number>
): LorenzBufferFingerprint | null {
  const n = rr.length;
  if (n === 0) return null;
  return {
    length: n,
    head: rr[0],
    tail1: rr[n - 1],
    tail2: n >= 2 ? rr[n - 2] : rr[0],
    tail3: n >= 3 ? rr[n - 3] : rr[0]
  };
}

/**
 * Classifies how the RR buffer changed between renders so stale analysis caches,
 * hysteresis gates, and 60 fps canvas springs reset immediately on clear/swap.
 */
export function detectLorenzBufferChange(
  prev: LorenzBufferFingerprint | null,
  next: LorenzBufferFingerprint | null
): LorenzBufferTransition {
  if (!next) return 'EMPTY';
  if (!prev) return 'RESET';

  const sameLen = prev.length === next.length;
  if (
    sameLen &&
    prev.head === next.head &&
    prev.tail1 === next.tail1 &&
    prev.tail2 === next.tail2 &&
    prev.tail3 === next.tail3
  ) {
    return 'UNCHANGED';
  }

  // Buffer shrank (disconnect/clear/preset switch) or jumped in bulk
  if (next.length < prev.length || next.length - prev.length > 16) {
    return 'RESET';
  }

  // Fixed-capacity sliding buffer: if both oldest and all 3 newest beats changed simultaneously
  // with no tail shift match, treat as a full stream reset rather than a single beat arrival.
  if (
    sameLen &&
    prev.head !== next.head &&
    next.tail2 !== prev.tail1 &&
    next.tail3 !== prev.tail1 &&
    next.tail3 !== prev.tail2
  ) {
    return 'RESET';
  }

  return 'NEW_BEAT';
}

/**
 * Evaluates warmup readiness, combined external + local Kamath SQI gating,
 * signal staleness, and hardware persistence eligibility.
 */
export function evaluateLorenzQuality({
  beatsAvailable,
  rawCount,
  vectorsAvailable,
  analysisReady,
  localArtifactRate = 0,
  localEpochRejected = false,
  externalEpochRejected = false,
  externalArtifactRate = 0,
  isConnected = false,
  isSimulating = false,
  lastBeatAtMs = 0,
  nowMs = Date.now()
}: LorenzQualityParams): LorenzQualityState {
  const safeBeats = Math.max(0, Math.floor(beatsAvailable));
  const hasSignal = safeBeats > 0 || rawCount > 0;
  const ready = Boolean(analysisReady && safeBeats >= MIN_ANALYSIS_BEATS);
  const warmupPct = Math.min(100, (safeBeats / MIN_ANALYSIS_BEATS) * 100);
  const beatsRemaining = Math.max(0, MIN_ANALYSIS_BEATS - safeBeats);

  const localRate = rawCount >= 10 ? clamp01(localArtifactRate) : 0;
  const extRate = clamp01(externalArtifactRate);
  const effectiveArtifactRate = Math.max(extRate, localRate);

  const sqiGated =
    Boolean(externalEpochRejected) ||
    Boolean(localEpochRejected) ||
    effectiveArtifactRate > LORENZ_ARTIFACT_GATE_RATE;

  const isStale =
    hasSignal &&
    lastBeatAtMs > 0 &&
    nowMs - lastBeatAtMs > LORENZ_SIGNAL_STALE_MS;

  const hardwarePersist = canPersistLorenzHardware(isConnected, isSimulating);
  const canRunAnalysis = hasSignal && !sqiGated;
  const canUpdateState = ready && !sqiGated && !isStale;
  const canFreezeBaseline =
    hasSignal &&
    vectorsAvailable >= LORENZ_MIN_FREEZE_VECTORS &&
    !sqiGated &&
    !isStale;

  return {
    hasSignal,
    beatsAvailable: safeBeats,
    ready,
    warmupPct,
    beatsRemaining,
    localArtifactRate: localRate,
    effectiveArtifactRate,
    sqiGated,
    isStale,
    canRunAnalysis,
    canUpdateState,
    canPersistHardware: hardwarePersist,
    canFreezeBaseline
  };
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage
      : null;
  } catch {
    return null;
  }
}

/**
 * Reads a previously saved real-hardware attractor baseline from storage.
 * Read-only: never mutates storage.
 */
export function readSavedLorenzBaseline(
  storage: StorageLike | null = getDefaultStorage()
): LorenzGhostBaseline | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LORENZ_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rr)) return null;
    const rr: number[] = [];
    for (let i = 0; i < parsed.rr.length && rr.length < LORENZ_MAX_POINTS; i++) {
      const v = Number(parsed.rr[i]);
      if (Number.isFinite(v) && v >= 250 && v <= 2500) rr.push(v);
    }
    if (rr.length < 16) return null;
    const tau = Number.isInteger(parsed.tau) && parsed.tau >= 1 && parsed.tau <= 6 ? parsed.tau : 1;
    const d2 =
      parsed.d2 !== null && parsed.d2 !== undefined && Number.isFinite(Number(parsed.d2))
        ? Number(parsed.d2)
        : null;
    const savedAt =
      Number.isFinite(Number(parsed.savedAt)) && Number(parsed.savedAt) > 0
        ? Number(parsed.savedAt)
        : Date.now();
    return {
      rr,
      tau,
      d2,
      savedAt,
      persisted: true,
      id: savedAt
    };
  } catch {
    return null;
  }
}

/**
 * Persists a frozen attractor baseline strictly on live connected hardware when
 * warmup is complete and signal quality is clean. Refuses all writes when
 * simulating, disconnected, SQI-gated, stale, or warming up.
 */
export function persistLorenzHardwareBaseline(
  baseline: { rr: number[]; tau: number; d2: number | null; savedAt?: number },
  opts: {
    isConnected?: boolean;
    isSimulating?: boolean;
    sqiGated: boolean;
    isStale?: boolean;
    ready: boolean;
    storage?: StorageLike | null;
  }
): LorenzPersistResult {
  if (opts.isSimulating) return { persisted: false, reason: 'SIMULATING' };
  if (opts.isConnected !== true) return { persisted: false, reason: 'DISCONNECTED' };
  if (opts.sqiGated) return { persisted: false, reason: 'SQI_GATED' };
  if (opts.isStale) return { persisted: false, reason: 'STALE' };
  if (!opts.ready) return { persisted: false, reason: 'WARMUP' };

  const cleanRr: number[] = [];
  const start = Math.max(0, baseline.rr.length - LORENZ_MAX_POINTS);
  for (let i = start; i < baseline.rr.length; i++) {
    const v = baseline.rr[i];
    if (Number.isFinite(v) && v >= 250 && v <= 2500) {
      cleanRr.push(Math.round(v * 10) / 10);
    }
  }
  if (cleanRr.length < 16 || !Number.isInteger(baseline.tau) || baseline.tau < 1) {
    return { persisted: false, reason: 'INVALID' };
  }

  const store = opts.storage === undefined ? getDefaultStorage() : opts.storage;
  if (!store) return { persisted: false, reason: 'STORAGE_ERROR' };

  const payload = {
    rr: cleanRr,
    tau: baseline.tau,
    d2: baseline.d2 !== null && Number.isFinite(baseline.d2) ? Math.round(baseline.d2 * 1000) / 1000 : null,
    savedAt: baseline.savedAt ?? Date.now()
  };

  try {
    store.setItem(LORENZ_BASELINE_STORAGE_KEY, JSON.stringify(payload));
    return { persisted: true };
  } catch {
    return { persisted: false, reason: 'STORAGE_ERROR' };
  }
}

/**
 * Clears a persisted hardware baseline from storage (only permitted when not
 * simulating and hardware is connected).
 */
export function clearSavedLorenzBaseline(opts: {
  isConnected?: boolean;
  isSimulating?: boolean;
  storage?: StorageLike | null;
}): boolean {
  if (!canPersistLorenzHardware(opts.isConnected, opts.isSimulating)) return false;
  const store = opts.storage === undefined ? getDefaultStorage() : opts.storage;
  if (!store) return false;
  try {
    if (typeof store.removeItem === 'function') {
      store.removeItem(LORENZ_BASELINE_STORAGE_KEY);
    } else {
      store.setItem(LORENZ_BASELINE_STORAGE_KEY, '');
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Computes theme-calibrated sRGB 0..255 colour for delay vector `i` (0 = oldest)
 * out of `n` vectors, aligned 1:1 with `infoFlow` when available.
 */
export function computeLorenzPointRgb(
  rr: ArrayLike<number>,
  start: number,
  i: number,
  n: number,
  colorMode: LorenzColorMode,
  isOutlier: boolean,
  infoFlow: TakensInfoFlowMetrics | undefined,
  isDarkMode: boolean
): [number, number, number] {
  const pal = isDarkMode ? LORENZ_PALETTE_DARK : LORENZ_PALETTE_LIGHT;
  if (isOutlier) return parseHexRgb(pal.outlier);

  const age = n > 1 ? i / (n - 1) : 1;

  if (colorMode === 'infoFlow' && infoFlow?.ready && infoFlow.pointDeltaI.length > 0) {
    const idx =
      infoFlow.pointDeltaI.length === n
        ? i
        : Math.min(
            infoFlow.pointDeltaI.length - 1,
            Math.round((i / Math.max(1, n - 1)) * (infoFlow.pointDeltaI.length - 1))
          );
    const dI = infoFlow.pointDeltaI[idx] ?? 0;
    const mag = Math.min(1, Math.abs(dI) / 1.5);
    if (dI > 0.05) return lerpHex(pal.creationLo, pal.creationHi, mag);
    if (dI < -0.05) return lerpHex(pal.dissipLo, pal.dissipHi, mag);
    return lerpHex(pal.neutralLo, pal.neutralHi, 0.5);
  }

  if (colorMode === 'scalingAlpha' && infoFlow?.ready && infoFlow.pointAlphas.length > 0) {
    const idx =
      infoFlow.pointAlphas.length === n
        ? i
        : Math.min(
            infoFlow.pointAlphas.length - 1,
            Math.round((i / Math.max(1, n - 1)) * (infoFlow.pointAlphas.length - 1))
          );
    const a = infoFlow.pointAlphas[idx] ?? 1.5;
    if (a < 0.85) return lerpHex(pal.alphaEctopicLo, pal.alphaEctopicHi, 0.8);
    const norm = clamp01((a - 0.85) / 1.8);
    return lerpHex(pal.alphaEdge, pal.alphaCore, norm);
  }

  if (colorMode === 'age' || colorMode === 'infoFlow' || colorMode === 'scalingAlpha') {
    return age < 0.65
      ? lerpHex(pal.old, pal.mid, age / 0.65)
      : lerpHex(pal.mid, pal.fresh, (age - 0.65) / 0.35);
  }

  const nextIdx = Math.min(rr.length - 1, start + i + 1);
  const delta = rr[nextIdx] - rr[start + i];
  const baseHex = delta > 2 ? pal.decel : delta < -2 ? pal.accel : pal.steady;
  const base = parseHexRgb(baseHex);
  if (isDarkMode) {
    const dim = 0.42 + 0.58 * age;
    return [base[0] * dim, base[1] * dim, base[2] * dim];
  }
  // In light mode, fade older points slightly toward slate-200 instead of black
  const lift = (1 - age) * 0.42;
  return [
    base[0] + (215 - base[0]) * lift,
    base[1] + (222 - base[1]) * lift,
    base[2] + (232 - base[2]) * lift
  ];
}

/**
 * Precomputes the complete delay-embedded point cloud (normalized coordinates,
 * raw RR values, outlier flags, and dark/light RGB buffers) once per beat update
 * so both 3D WebGL and 60 fps 2D canvases execute zero per-frame DSP.
 */
export function buildLorenzPointCloud(
  slice: ArrayLike<number>,
  tau: number,
  frame: ViewFrame,
  colorMode: LorenzColorMode,
  infoFlow?: TakensInfoFlowMetrics
): LorenzPointCloud {
  const safeTau = Math.max(1, Math.floor(tau));
  const total = Math.max(0, slice.length - 2 * safeTau);
  const n = Math.min(LORENZ_MAX_POINTS, total);
  const start = total - n;

  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const zs = new Float32Array(n);
  const rawX = new Float32Array(n);
  const rawY = new Float32Array(n);
  const rawZ = new Float32Array(n);
  const rgbDark = new Uint8Array(n * 3);
  const rgbLight = new Uint8Array(n * 3);
  const outlierFlags = new Uint8Array(n);

  const safeScale = frame.scale > 1e-6 ? frame.scale : 60;
  const mapCoord = (v: number) =>
    softCompress(((v - frame.centre) / safeScale) * LORENZ_KNEE, LORENZ_KNEE, LORENZ_SOFT_LIMIT);

  let outlierCount = 0;

  for (let i = 0; i < n; i++) {
    const a = slice[start + i];
    const b = slice[start + i + safeTau];
    const c = slice[start + i + 2 * safeTau];
    rawX[i] = a;
    rawY[i] = b;
    rawZ[i] = c;
    xs[i] = mapCoord(a);
    ys[i] = mapCoord(b);
    zs[i] = mapCoord(c);

    const out =
      Math.abs(a - frame.centre) > safeScale ||
      Math.abs(b - frame.centre) > safeScale ||
      Math.abs(c - frame.centre) > safeScale;
    if (out) {
      outlierFlags[i] = 1;
      outlierCount++;
    }

    const cd = computeLorenzPointRgb(slice, start, i, n, colorMode, out, infoFlow, true);
    const cl = computeLorenzPointRgb(slice, start, i, n, colorMode, out, infoFlow, false);
    const off = i * 3;
    rgbDark[off] = cd[0] | 0;
    rgbDark[off + 1] = cd[1] | 0;
    rgbDark[off + 2] = cd[2] | 0;
    rgbLight[off] = cl[0] | 0;
    rgbLight[off + 1] = cl[1] | 0;
    rgbLight[off + 2] = cl[2] | 0;
  }

  return {
    n,
    start,
    tau: safeTau,
    xs,
    ys,
    zs,
    rawX,
    rawY,
    rawZ,
    rgbDark,
    rgbLight,
    outlierFlags,
    outlierCount
  };
}

/**
 * Spatial hit-test for the 2D phase slice (`xy` lagMul=1, `xz` lagMul=2).
 * Returns the nearest plotted delay vector within `maxRadiusPx`, with exact
 * beat intervals and local scaling / info-flow metrics.
 */
export function findNearestProjectedPoint(
  cloud: LorenzPointCloud,
  lagMul: 1 | 2,
  frame: ViewFrame,
  rect: LorenzPlotRect,
  cursorX: number,
  cursorY: number,
  maxRadiusPx = 18,
  infoFlow?: TakensInfoFlowMetrics
): LorenzHoverMatch | null {
  if (cloud.n === 0 || rect.size <= 0) return null;
  const safeScale = frame.scale > 1e-6 ? frame.scale : 60;
  const toU = (v: number) =>
    softCompress(((v - frame.centre) / safeScale) * LORENZ_KNEE, LORENZ_KNEE, LORENZ_SOFT_LIMIT);
  const toPx = (v: number) => rect.x0 + ((toU(v) + LORENZ_CAGE) / (2 * LORENZ_CAGE)) * rect.size;
  const toPy = (v: number) =>
    rect.y0 + rect.size - ((toU(v) + LORENZ_CAGE) / (2 * LORENZ_CAGE)) * rect.size;

  const maxD2 = maxRadiusPx * maxRadiusPx;
  let bestIdx = -1;
  let bestD2 = maxD2;
  let bestPx = 0;
  let bestPy = 0;

  for (let i = 0; i < cloud.n; i++) {
    const a = cloud.rawX[i];
    const b = lagMul === 2 ? cloud.rawZ[i] : cloud.rawY[i];
    const px = toPx(a);
    const py = toPy(b);
    const dx = px - cursorX;
    const dy = py - cursorY;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2) {
      bestD2 = d2;
      bestIdx = i;
      bestPx = px;
      bestPy = py;
    }
  }

  if (bestIdx < 0) return null;

  let alphaI: number | null = null;
  let deltaI: number | null = null;
  if (infoFlow?.ready) {
    if (infoFlow.pointAlphas.length > 0) {
      const idx =
        infoFlow.pointAlphas.length === cloud.n
          ? bestIdx
          : Math.min(
              infoFlow.pointAlphas.length - 1,
              Math.round((bestIdx / Math.max(1, cloud.n - 1)) * (infoFlow.pointAlphas.length - 1))
            );
      const val = infoFlow.pointAlphas[idx];
      if (Number.isFinite(val)) alphaI = val;
    }
    if (infoFlow.pointDeltaI.length > 0) {
      const idx =
        infoFlow.pointDeltaI.length === cloud.n
          ? bestIdx
          : Math.min(
              infoFlow.pointDeltaI.length - 1,
              Math.round((bestIdx / Math.max(1, cloud.n - 1)) * (infoFlow.pointDeltaI.length - 1))
            );
      const val = infoFlow.pointDeltaI[idx];
      if (Number.isFinite(val)) deltaI = val;
    }
  }

  return {
    index: bestIdx,
    rrA: cloud.rawX[bestIdx],
    rrB: lagMul === 2 ? cloud.rawZ[bestIdx] : cloud.rawY[bestIdx],
    alphaI,
    deltaI,
    isOutlier: cloud.outlierFlags[bestIdx] === 1,
    px: bestPx,
    py: bestPy,
    distPx: Math.sqrt(bestD2)
  };
}

/**
 * Extracts real Grassberger-Procaccia scaling, Average Mutual Information, and
 * Rosenstein divergence curves directly from TakensAnalysis (zero fabricated
 * data during warmup).
 */
export function buildLorenzDiagnosticCurves(
  analysis: TakensAnalysis | null
): LorenzDiagnosticCurves {
  if (!analysis || !analysis.ready) {
    return {
      ready: false,
      gpLogR: [],
      gpLogC: [],
      d2Slope: null,
      d2R2: 0,
      amiLags: [],
      amiValues: [],
      chosenTau: 1,
      lleSteps: [],
      lleCurve: [],
      lleSlope: null
    };
  }

  const amiLags: number[] = [];
  const amiValues: number[] = [];
  for (let i = 0; i < analysis.ami.length; i++) {
    const v = analysis.ami[i];
    if (Number.isFinite(v)) {
      amiLags.push(i + 1);
      amiValues.push(Math.max(0, v));
    }
  }

  const lleSteps: number[] = [];
  const lleCurve: number[] = [];
  if (analysis.lyapunov.valid && analysis.lyapunov.curve.length >= 2) {
    for (let k = 0; k < analysis.lyapunov.curve.length; k++) {
      const v = analysis.lyapunov.curve[k];
      if (Number.isFinite(v)) {
        lleSteps.push(k);
        lleCurve.push(v);
      }
    }
  }

  return {
    ready: true,
    gpLogR: analysis.d2.valid ? analysis.d2.logR.slice() : [],
    gpLogC: analysis.d2.valid ? analysis.d2.logC.slice() : [],
    d2Slope: analysis.d2.valid ? analysis.d2.d2 : null,
    d2R2: analysis.d2.valid ? analysis.d2.r2 : 0,
    amiLags,
    amiValues,
    chosenTau: analysis.tau,
    lleSteps,
    lleCurve,
    lleSlope: analysis.lyapunov.valid ? analysis.lyapunov.perBeat : null
  };
}

/**
 * Pure acoustic mapping from live Takens phase-space telemetry to convergent
 * harmonic drone parameters. Settles to a calm neutral grounding voice while
 * warming up or SQI-gated so artifacts never modulate pitch/timbre.
 */
export function mapLorenzAudioParams(
  telemetry: LorenzAudioTelemetry
): LorenzAudioParams {
  if (!telemetry.ready || telemetry.sqiGated || telemetry.d2 === null || !Number.isFinite(telemetry.d2)) {
    return {
      warmth: 0.22,
      convergence: 0.25,
      filterHz: 310,
      detuneHz: 0.35,
      masterGainScale: 0.78
    };
  }

  const orbitFactor = clamp01((2.6 - telemetry.d2) / 1.5);
  const predFactor = clamp01(telemetry.predictability);
  const relaxFactor = Number.isFinite(telemetry.netInfoFlow)
    ? clamp01((-telemetry.netInfoFlow + 0.4) / 1.4)
    : 0.35;

  const stateBonus =
    telemetry.state === 'ORBIT' ? 0.08 : telemetry.state === 'STRUCTURED' ? 0.03 : 0;

  const warmth = clamp01(0.52 * orbitFactor + 0.33 * predFactor + 0.15 * relaxFactor + stateBonus);
  const convergence = clamp01(0.6 * orbitFactor + 0.4 * predFactor);
  const detuneHz = (1 - convergence) * 1.4;
  const filterHz = 270 + 490 * warmth;
  const masterGainScale = 0.8 + 0.3 * warmth;

  return {
    warmth,
    convergence,
    filterHz,
    detuneHz,
    masterGainScale
  };
}
