/**
 * Pure DSP, ACC provenance, buffer-transition detection, SQI gating,
 * slow-sway spectral analysis, and real-hardware persistence gating
 * for the Thoracic Biomechanics, Posture & Sway module.
 *
 * Dependency-free (type-only imports) so it runs identically in Vite,
 * TypeScript typecheck, and Node `--experimental-strip-types` unit tests.
 */

import type { BreathPhase } from '../types';

export interface BiomechRawAccSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface StillnessRecordLike {
  id: string;
  timestamp: number;
  durationSec: number;
  score: number;
  postureHoldPct: number;
  stillPct: number;
  swayAreaDeg2: number | null;
  breathRateBpm: number | null;
  breathRegularity: number | null;
  tremorMg: number | null;
}

export type BiomechLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type BiomechProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type BiomechMetricKind = 'POSTURE' | 'BREATH' | 'SWAY' | 'TREMOR' | 'FRONTIER_SWAY';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
export const BIOMECH_CONF_SHOW = 0.6;
export const BIOMECH_ARTIFACT_GATE_RATE = 0.2; // >20% artifacts triggers SQI gate
export const BIOMECH_ACC_STALE_MS = 4500; // pause/invalidate if ACC stalls >4.5 s
export const BIOMECH_ACC_GAP_RESET_MS = 4000; // timestamp jump >4 s resets filters
export const BIOMECH_ACC_BACKWARDS_MS = 1000; // timestamp reversal >1 s resets filters
export const BIOMECH_POSTURE_WARMUP_SEC = 2.2; // wait for autoRef (>2 s) & 0.3 Hz LPF settle
export const BIOMECH_BREATH_WARMUP_SEC = 20;
export const BIOMECH_SWAY_WARMUP_SEC = 30;
export const BIOMECH_TREMOR_MIN_FS_HZ = 30;
export const BIOMECH_DRIFT_HOLD_MS = 3000;
export const BIOMECH_DRIFT_COOLDOWN_MS = 15000;
export const BIOMECH_MIN_SESSION_TICKS = 10; // >= 5 s at 2 Hz analysis rate
export const BIOMECH_SWAY_FS = 5; // Hz decimated slow-sway buffer rate
export const BIOMECH_SWAY_MIN_SPEC_SEC = 15;
export const BIOMECH_SWAY_CONFIDENT_SPEC_SEC = 30;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function safeFinite(v: number | null | undefined, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function medianFinite(values: readonly number[]): number | null {
  const clean: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v)) clean.push(v);
  }
  if (clean.length === 0) return null;
  clean.sort((a, b) => a - b);
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : 0.5 * (clean[mid - 1] + clean[mid]);
}

// ---------------------------------------------------------------------------
// Buffer transition & staleness detection
// ---------------------------------------------------------------------------
export type AccBufferTransition =
  | 'MODE_SWITCH'
  | 'EMPTY_RESET'
  | 'BACKWARDS_RESET'
  | 'GAP_RESET'
  | 'NEW_SAMPLES'
  | 'STALE'
  | 'IDLE';

export interface AccTransitionInput {
  buffer: readonly BiomechRawAccSample[] | null | undefined;
  prevLastT: number | null;
  hadSamples: boolean;
  lastSampleWallMs: number;
  nowWallMs: number;
  modeChanged: boolean;
}

/**
 * Classifies incoming raw ACC buffer state so empty arrays (`[]`), disconnects,
 * mode switches (Demo <-> Polar H10), timestamp reversals, large gaps, and stalled
 * streams cleanly reset stale caches instead of leaving frozen posture/sway visuals.
 */
export function detectAccBufferTransition(input: AccTransitionInput): AccBufferTransition {
  if (input.modeChanged) return 'MODE_SWITCH';

  const buf = input.buffer;
  if (!buf || buf.length === 0) {
    return input.hadSamples ? 'EMPTY_RESET' : 'IDLE';
  }

  const newestT = buf[buf.length - 1]?.t;
  if (typeof newestT !== 'number' || !Number.isFinite(newestT)) {
    return input.hadSamples ? 'EMPTY_RESET' : 'IDLE';
  }

  if (input.prevLastT !== null) {
    if (newestT < input.prevLastT - BIOMECH_ACC_BACKWARDS_MS) {
      return 'BACKWARDS_RESET';
    }
    if (newestT - input.prevLastT > BIOMECH_ACC_GAP_RESET_MS) {
      return 'GAP_RESET';
    }
    if (newestT > input.prevLastT) {
      return 'NEW_SAMPLES';
    }
    if (
      input.hadSamples &&
      input.lastSampleWallMs > 0 &&
      input.nowWallMs - input.lastSampleWallMs > BIOMECH_ACC_STALE_MS
    ) {
      return 'STALE';
    }
    return 'IDLE';
  }

  return 'NEW_SAMPLES';
}

// ---------------------------------------------------------------------------
// Hardware connection, honest provenance & real-hardware persistence gating
// ---------------------------------------------------------------------------

/**
 * True ONLY when live physical hardware is confirmed connected and Demo/Simulator
 * mode is strictly OFF.
 */
export function resolveHardwareConnected(
  isConnected?: boolean,
  isSimulating?: boolean
): boolean {
  return !isSimulating && isConnected === true;
}

/**
 * Honest provenance classifier:
 * - Never labels simulated data or disconnected/offline buffers as `MEASURED`.
 * - Labels frontier tensegrity / Mayer-sway hypotheses as `EXPLORATORY`.
 */
export function resolveAccProvenance(params: {
  isConnected?: boolean;
  isSimulating?: boolean;
  hasLiveAcc: boolean;
  kind: BiomechMetricKind;
}): BiomechProvenance {
  if (params.kind === 'FRONTIER_SWAY') return 'EXPLORATORY';
  if (resolveHardwareConnected(params.isConnected, params.isSimulating) && params.hasLiveAcc) {
    return 'MEASURED';
  }
  return 'MODEL';
}

export interface AccSourceDescriptor {
  label: string;
  shortLabel: string;
  badgeTone: 'emerald' | 'cyan' | 'amber' | 'slate';
  isMeasuredHardware: boolean;
  isSimulated: boolean;
}

/**
 * Transparent ACC stream source descriptor across Intuitive, Empirical, and Frontier lenses.
 * Strictly prohibits claiming "Polar H10" or "Measured" while simulating or disconnected.
 */
export function describeAccSource(params: {
  isConnected?: boolean;
  isSimulating?: boolean;
  hasLiveAcc: boolean;
  isStale?: boolean;
  fsRaw: number;
  lens: BiomechLens;
}): AccSourceDescriptor {
  const fsText = params.fsRaw >= 10 ? `${Math.round(params.fsRaw)} Hz` : 'ACC';
  const isHw = resolveHardwareConnected(params.isConnected, params.isSimulating);

  if (params.isStale) {
    return {
      label:
        params.lens === 'INTUITIVE'
          ? 'Motion signal paused (waiting for new data)'
          : 'ACC stream stalled (no fresh packets)',
      shortLabel: 'Stalled',
      badgeTone: 'amber',
      isMeasuredHardware: false,
      isSimulated: Boolean(params.isSimulating)
    };
  }

  if (params.isSimulating && params.hasLiveAcc) {
    return {
      label:
        params.lens === 'INTUITIVE'
          ? 'Demo mode motion (unsaved)'
          : `Simulated ACC (${fsText} · Model · Unsaved)`,
      shortLabel: params.lens === 'INTUITIVE' ? 'Demo' : `Sim ${fsText}`,
      badgeTone: 'cyan',
      isMeasuredHardware: false,
      isSimulated: true
    };
  }

  if (isHw && params.hasLiveAcc) {
    return {
      label:
        params.lens === 'INTUITIVE'
          ? 'Chest strap motion (live)'
          : `Polar H10 ACC (${fsText} · Measured)`,
      shortLabel: params.lens === 'INTUITIVE' ? 'Live strap' : `H10 ${fsText}`,
      badgeTone: 'emerald',
      isMeasuredHardware: true,
      isSimulated: false
    };
  }

  if (params.hasLiveAcc) {
    // ACC buffer active without confirmed hardware flag (safe model fallback)
    return {
      label:
        params.lens === 'INTUITIVE'
          ? 'Motion stream (unverified device)'
          : `Chest ACC (${fsText} · Unverified link)`,
      shortLabel: `ACC ${fsText}`,
      badgeTone: 'amber',
      isMeasuredHardware: false,
      isSimulated: false
    };
  }

  return {
    label:
      params.lens === 'INTUITIVE'
        ? 'Offline (no chest strap motion)'
        : 'Offline / No ACC stream',
    shortLabel: 'Offline',
    badgeTone: 'slate',
    isMeasuredHardware: false,
    isSimulated: Boolean(params.isSimulating)
  };
}

export type PersistBlockReason =
  | 'REAL_HARDWARE'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'CONTAMINATED'
  | 'SQI_REJECTED'
  | 'TOO_SHORT';

export interface PersistGateResult {
  allowed: boolean;
  reason: PersistBlockReason;
}

/**
 * Enforces Real-Hardware-Only Persistence:
 * Blocks localStorage stillness ledger & baseline writes whenever Demo/Simulator is active,
 * hardware is disconnected or unconfirmed, the session crossed a demo/disconnect boundary,
 * SQI rejected >25% of ticks, or duration is below minimum.
 */
export function canPersistStillnessSession(params: {
  isConnected?: boolean;
  isSimulating?: boolean;
  contaminated?: boolean;
  validTicks: number;
  rejectedTickFrac: number;
}): PersistGateResult {
  if (params.isSimulating) return { allowed: false, reason: 'SIMULATING' };
  if (params.isConnected !== true) return { allowed: false, reason: 'DISCONNECTED' };
  if (params.contaminated) return { allowed: false, reason: 'CONTAMINATED' };
  if (!Number.isFinite(params.validTicks) || params.validTicks < BIOMECH_MIN_SESSION_TICKS) {
    return { allowed: false, reason: 'TOO_SHORT' };
  }
  if (!Number.isFinite(params.rejectedTickFrac) || params.rejectedTickFrac > 0.25) {
    return { allowed: false, reason: 'SQI_REJECTED' };
  }
  return { allowed: true, reason: 'REAL_HARDWARE' };
}

// ---------------------------------------------------------------------------
// SQI & Warmup Evaluation
// ---------------------------------------------------------------------------
export interface BiomechQualityInput {
  epochRejected?: boolean;
  artifactRate?: number;
  hasData: boolean;
  isStale: boolean;
  seconds: number;
  moving: boolean;
  motionMg: number;
  fsRaw: number;
  referenced: boolean;
  breathRateBpm: number | null;
  breathConfidence: number;
  swayAreaDeg2: number | null;
  swayConfidence: number;
  tremorMg: number | null;
  isConnected?: boolean;
  isSimulating?: boolean;
}

export interface BiomechQualityState {
  hardwareConnected: boolean;
  effectiveArtifactRate: number;
  sqiDegraded: boolean;
  motionGated: boolean;
  streamActive: boolean;
  postureReady: boolean;
  breathReady: boolean;
  swayReady: boolean;
  tremorSupported: boolean;
  tremorReady: boolean;
  postureWarmupPct: number;
  breathWarmupPct: number;
  swayWarmupPct: number;
  canPersistHardware: boolean;
  canScoreSessionTick: boolean;
}

export function evaluateBiomechanicalQuality(input: BiomechQualityInput): BiomechQualityState {
  const hardwareConnected = resolveHardwareConnected(input.isConnected, input.isSimulating);
  const rawArt = safeFinite(input.artifactRate, 0);
  const effectiveArtifactRate = clamp(rawArt > 1 ? rawArt / 100 : rawArt, 0, 1);
  const sqiDegraded = Boolean(input.epochRejected) || effectiveArtifactRate > BIOMECH_ARTIFACT_GATE_RATE;
  const streamActive = Boolean(input.hasData && !input.isStale);
  const motionGated = streamActive && Boolean(input.moving);
  const sec = Math.max(0, safeFinite(input.seconds, 0));

  // Posture requires calibrated reference OR >= 2.2 s so autoRef (>2 s) & 0.3 Hz LPF settle
  const postureReady = streamActive && (input.referenced || sec >= BIOMECH_POSTURE_WARMUP_SEC);
  const breathReady =
    streamActive &&
    input.breathRateBpm !== null &&
    Number.isFinite(input.breathRateBpm) &&
    input.breathConfidence >= BIOMECH_CONF_SHOW;
  const swayReady =
    streamActive &&
    input.swayAreaDeg2 !== null &&
    Number.isFinite(input.swayAreaDeg2) &&
    input.swayConfidence >= BIOMECH_CONF_SHOW;
  const tremorSupported = streamActive && input.fsRaw >= BIOMECH_TREMOR_MIN_FS_HZ;
  const tremorReady =
    tremorSupported && input.tremorMg !== null && Number.isFinite(input.tremorMg);

  const postureWarmupPct = !streamActive
    ? 0
    : postureReady
      ? 100
      : clamp((sec / BIOMECH_POSTURE_WARMUP_SEC) * 100, 0, 99);
  const breathWarmupPct = !streamActive
    ? 0
    : breathReady
      ? 100
      : clamp((sec / BIOMECH_BREATH_WARMUP_SEC) * 100, 0, 99);
  const swayWarmupPct = !streamActive
    ? 0
    : swayReady
      ? 100
      : clamp((sec / BIOMECH_SWAY_WARMUP_SEC) * 100, 0, 99);

  return {
    hardwareConnected,
    effectiveArtifactRate,
    sqiDegraded,
    motionGated,
    streamActive,
    postureReady,
    breathReady,
    swayReady,
    tremorSupported,
    tremorReady,
    postureWarmupPct,
    breathWarmupPct,
    swayWarmupPct,
    canPersistHardware: hardwareConnected,
    canScoreSessionTick: postureReady && !sqiDegraded
  };
}

// ---------------------------------------------------------------------------
// Stillness session scoring & personal records summary
// ---------------------------------------------------------------------------
export interface StillnessScoreInput {
  activeDurationSec: number;
  validTicks: number;
  stillTicks: number;
  holdTicks: number;
  areas: readonly number[];
  rates: readonly number[];
  regs: readonly number[];
  tremors: readonly number[];
  baselineSwayDeg2: number | null;
}

export interface StillnessComputedMetrics {
  durationSec: number;
  score: number;
  postureHoldPct: number;
  stillPct: number;
  swayAreaDeg2: number | null;
  breathRateBpm: number | null;
  breathRegularity: number | null;
  tremorMg: number | null;
}

export function computeStillnessSessionScore(
  input: StillnessScoreInput
): StillnessComputedMetrics | null {
  if (!Number.isFinite(input.validTicks) || input.validTicks < BIOMECH_MIN_SESSION_TICKS) {
    return null;
  }
  const stillPct = clamp((input.stillTicks / input.validTicks) * 100, 0, 100);
  const holdPct = clamp((input.holdTicks / input.validTicks) * 100, 0, 100);
  const area = medianFinite(input.areas);
  const ref =
    input.baselineSwayDeg2 !== null &&
    Number.isFinite(input.baselineSwayDeg2) &&
    input.baselineSwayDeg2 > 0.01
      ? input.baselineSwayDeg2
      : 0.5;
  const swayScore = area === null ? 0.5 : clamp(1.25 - (0.5 * area) / ref, 0, 1);
  const score = Math.round(
    100 * (0.4 * (stillPct / 100) + 0.35 * (holdPct / 100) + 0.25 * swayScore)
  );
  return {
    durationSec: Math.max(1, Math.round(safeFinite(input.activeDurationSec, 0))),
    score: clamp(score, 0, 100),
    postureHoldPct: Math.round(holdPct),
    stillPct: Math.round(stillPct),
    swayAreaDeg2: area,
    breathRateBpm: medianFinite(input.rates),
    breathRegularity: medianFinite(input.regs),
    tremorMg: medianFinite(input.tremors)
  };
}

export interface StillnessLedgerSummary {
  count: number;
  baselineSwayDeg2: number | null;
  bestScore: number | null;
  calmestSwayDeg2: number | null;
  bestHoldPct: number | null;
}

export function summarizeStillnessLedger(
  records: readonly StillnessRecordLike[]
): StillnessLedgerSummary {
  if (!records || records.length === 0) {
    return {
      count: 0,
      baselineSwayDeg2: null,
      bestScore: null,
      calmestSwayDeg2: null,
      bestHoldPct: null
    };
  }

  const recentAreas: number[] = [];
  for (let i = 0; i < Math.min(10, records.length); i++) {
    const a = records[i].swayAreaDeg2;
    if (typeof a === 'number' && Number.isFinite(a) && a > 0) recentAreas.push(a);
  }
  const baselineSwayDeg2 = recentAreas.length >= 2 ? medianFinite(recentAreas) : null;

  let bestScore: number | null = null;
  let calmestSwayDeg2: number | null = null;
  let bestHoldPct: number | null = null;

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (Number.isFinite(r.score)) {
      bestScore = bestScore === null ? r.score : Math.max(bestScore, r.score);
    }
    if (Number.isFinite(r.postureHoldPct)) {
      bestHoldPct = bestHoldPct === null ? r.postureHoldPct : Math.max(bestHoldPct, r.postureHoldPct);
    }
    if (typeof r.swayAreaDeg2 === 'number' && Number.isFinite(r.swayAreaDeg2) && r.swayAreaDeg2 > 0) {
      calmestSwayDeg2 =
        calmestSwayDeg2 === null ? r.swayAreaDeg2 : Math.min(calmestSwayDeg2, r.swayAreaDeg2);
    }
  }

  return {
    count: records.length,
    baselineSwayDeg2,
    bestScore,
    calmestSwayDeg2,
    bestHoldPct
  };
}

// ---------------------------------------------------------------------------
// Hann-windowed Slow-Sway PSD (0.02 - 0.15 Hz)
// ---------------------------------------------------------------------------
export interface SwaySpectrumResult {
  ready: boolean;
  confident: boolean;
  freqs: number[];
  psd: number[];
  peakHz: number | null;
  prominence: number;
  mayerBandFraction: number; // 0..1 fraction of 0.02..0.15 Hz power inside 0.08..0.12 Hz
}

export const EMPTY_SWAY_SPECTRUM: SwaySpectrumResult = {
  ready: false,
  confident: false,
  freqs: [],
  psd: [],
  peakHz: null,
  prominence: 0,
  mayerBandFraction: 0
};

/**
 * Computes a Hann-windowed slow-sway power spectral density (0.02 - 0.15 Hz) along the
 * ellipse's principal axis (roll = x, pitch = y), optionally regressing out synchronous
 * respiratory motion when `swayBreath` is provided so slow breathing cannot masquerade
 * as postural Mayer-wave sway.
 */
export function computeSwaySpectrum(
  swayPitch: ArrayLike<number>,
  swayRoll: ArrayLike<number>,
  fs = BIOMECH_SWAY_FS,
  ellipseAngleRad = 0,
  swayBreath?: ArrayLike<number> | null
): SwaySpectrumResult {
  const n = Math.min(swayPitch.length, swayRoll.length);
  const minSamples = Math.round(fs * BIOMECH_SWAY_MIN_SPEC_SEC);
  if (n < minSamples || !(fs > 0)) return EMPTY_SWAY_SPECTRUM;

  const ca = Math.cos(ellipseAngleRad);
  const sa = Math.sin(ellipseAngleRad);
  const raw = new Float64Array(n);
  let meanRaw = 0;
  for (let i = 0; i < n; i++) {
    const v = swayRoll[i] * ca + swayPitch[i] * sa;
    raw[i] = Number.isFinite(v) ? v : 0;
    meanRaw += raw[i];
  }
  meanRaw /= n;

  // Optional orthogonal regression against slow-filtered breath signal
  const proj = new Float64Array(n);
  const hasBreath = Boolean(swayBreath && swayBreath.length >= n);
  if (hasBreath && swayBreath) {
    let meanB = 0;
    for (let i = 0; i < n; i++) {
      meanB += Number.isFinite(swayBreath[i]) ? swayBreath[i] : 0;
    }
    meanB /= n;
    let varB = 0;
    let cov = 0;
    for (let i = 0; i < n; i++) {
      const db = (Number.isFinite(swayBreath[i]) ? swayBreath[i] : 0) - meanB;
      varB += db * db;
      cov += (raw[i] - meanRaw) * db;
    }
    const beta = varB > 1e-10 ? cov / varB : 0;
    for (let i = 0; i < n; i++) {
      const db = (Number.isFinite(swayBreath[i]) ? swayBreath[i] : 0) - meanB;
      proj[i] = raw[i] - meanRaw - beta * db;
    }
  } else {
    for (let i = 0; i < n; i++) {
      proj[i] = raw[i] - meanRaw;
    }
  }

  // Apply Hann window (minimizes spectral leakage from DC / ultra-slow postural drift)
  const windowed = new Float64Array(n);
  let winEnergy = 0;
  const invNm1 = n > 1 ? 1 / (n - 1) : 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos(2 * Math.PI * i * invNm1));
    windowed[i] = proj[i] * w;
    winEnergy += w * w;
  }
  const normScale = 1 / Math.max(1e-9, fs * winEnergy);

  const freqs: number[] = [];
  const psd: number[] = [];
  let bestPow = 0;
  let bestHz: number | null = null;
  let totalPow = 0;
  let mayerPow = 0;

  for (let idx = 0; idx <= 26; idx++) {
    const f = Number((0.02 + idx * 0.005).toFixed(3));
    const omega = (2 * Math.PI * f) / fs;
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const ph = omega * i;
      const v = windowed[i];
      re += v * Math.cos(ph);
      im -= v * Math.sin(ph);
    }
    // Single-sided density (factor 2 for positive frequencies)
    const p = 2 * (re * re + im * im) * normScale;
    freqs.push(f);
    psd.push(p);
    totalPow += p;
    if (f >= 0.08 - 1e-6 && f <= 0.12 + 1e-6) {
      mayerPow += p;
    }
    if (p > bestPow) {
      bestPow = p;
      bestHz = f;
    }
  }

  const meanPow = freqs.length > 0 ? totalPow / freqs.length : 0;
  const prominence = meanPow > 1e-12 ? bestPow / meanPow : 0;
  const confident = n >= Math.round(fs * BIOMECH_SWAY_CONFIDENT_SPEC_SEC);

  return {
    ready: true,
    confident,
    freqs,
    psd,
    peakHz: prominence > 2.0 ? bestHz : null,
    prominence,
    mayerBandFraction: totalPow > 1e-12 ? clamp(mayerPow / totalPow, 0, 1) : 0
  };
}

// ---------------------------------------------------------------------------
// 60 FPS Visual Helpers (Zero-Overshoot Interpolation & Angle Wrapping)
// ---------------------------------------------------------------------------

/**
 * Wraps an angular delta between two ellipse orientations into (-pi/2, +pi/2],
 * reflecting 180-degree ellipse symmetry so smooth animation never spins half a turn
 * when the principal axis crosses +/-90 degrees.
 */
export function wrapEllipseAngleDelta(currentRad: number, targetRad: number): number {
  let diff = targetRad - currentRad;
  while (diff > Math.PI / 2) diff -= Math.PI;
  while (diff <= -Math.PI / 2) diff += Math.PI;
  return diff;
}

export function stepEllipseAngle(
  currentRad: number,
  targetRad: number,
  rate: number,
  dt: number
): number {
  if (!Number.isFinite(targetRad)) return currentRad;
  if (!Number.isFinite(currentRad)) return targetRad;
  const alpha = 1 - Math.exp(-Math.max(0, rate) * Math.max(0, dt));
  let next = currentRad + wrapEllipseAngleDelta(currentRad, targetRad) * alpha;
  while (next > Math.PI / 2) next -= Math.PI;
  while (next <= -Math.PI / 2) next += Math.PI;
  return next;
}

/**
 * Evaluates a monotonically timestamped physiological trace at `ageSec` seconds before
 * `latestTimeMs` via binary search + linear interpolation. Used to feed `WaveformFluid`
 * at exact sub-sample wall-clock age for silky 60 fps scrolling.
 */
export function sampleTimestampedSeriesAtAge(
  timesMs: ArrayLike<number>,
  values: ArrayLike<number>,
  latestTimeMs: number,
  ageSec: number
): number | null {
  const n = Math.min(timesMs.length, values.length);
  if (n < 2) return null;
  const targetT = latestTimeMs - ageSec * 1000;
  const firstT = timesMs[0];
  const lastT = timesMs[n - 1];
  if (targetT < firstT || targetT > lastT + 250) return null;
  if (targetT >= lastT) return Number.isFinite(values[n - 1]) ? values[n - 1] : null;

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (timesMs[mid] <= targetT) lo = mid;
    else hi = mid;
  }
  const t0 = timesMs[lo];
  const t1 = timesMs[hi];
  const dt = t1 - t0;
  const frac = dt > 1e-6 ? clamp((targetT - t0) / dt, 0, 1) : 0;
  const v0 = values[lo];
  const v1 = values[hi];
  if (!Number.isFinite(v0) || !Number.isFinite(v1)) return null;
  return v0 + (v1 - v0) * frac;
}

/**
 * Smooth cosine-eased normalized lung fill [-1, +1] for the linked central Breath Pacer.
 * Used only as an optional visual reference overlay in the Breathing view when the unified
 * Breath Pacer is already running (never creates an internal pacer).
 */
export function computePacedBreathSignedLevel(
  phase: BreathPhase | string | undefined,
  progress: number
): number {
  const p = clamp(safeFinite(progress, 0), 0, 1);
  const label = (phase ?? '').toUpperCase();
  if (label.includes('HOLD_IN') || label === 'HOLD (FULL)' || label === 'HOLD FULL') return 1;
  if (label.includes('HOLD_OUT') || label === 'HOLD (EMPTY)' || label === 'HOLD EMPTY') return -1;
  if (label.includes('INHALE') || label === 'BREATHE IN') {
    return -Math.cos(Math.PI * p);
  }
  if (label.includes('EXHALE') || label === 'BREATHE OUT') {
    return Math.cos(Math.PI * p);
  }
  return 0;
}

/**
 * Computes a calm peripheral halo intensity (0..1) for `ModuleWrapper` Eyes-Closed feedback.
 * Brightens smoothly when upright & still, dims softly when moving or drifting.
 */
export function computeStillnessHalo(params: {
  streamActive: boolean;
  postureReady: boolean;
  tiltDeg: number;
  toleranceDeg: number;
  moving: boolean;
  sqiDegraded: boolean;
}): number {
  if (!params.streamActive || !params.postureReady) return 0;
  if (params.moving || params.sqiDegraded) return 0.15;
  const gate = Math.max(1, params.toleranceDeg);
  const alignment = clamp(1 - params.tiltDeg / (gate * 1.4), 0, 1);
  return 0.25 + 0.65 * alignment;
}
