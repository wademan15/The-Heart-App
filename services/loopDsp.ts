/**
 * Pure DSP, 60 fps real-data sweep playhead, VCG loop geometry, freshness/SQI
 * gating, provenance evaluation, and CSV export utilities for the Cardiac Phase
 * Loop module (`components/modules/CardiacLoopModule.tsx`).
 *
 * All functions here are deterministic, allocation-light, and decoupled from
 * React/DOM so they can be verified directly in Node unit tests.
 */
import {
  EcgProcessor,
  lowerBound,
  type QualityLevel,
  type RPeak,
  type SignalQuality
} from './ecgDsp.ts';
import type { SensorSource } from '../types.ts';

// Uniform 200 Hz beat-grid constants (compatible with cardiacLoop.ts template storage)
export interface EcgSample {
  i: number; // timestamp (ms)
  v: number; // mV
}

export interface LoopBeat {
  t: number; // R-peak timestamp (ms)
  pts: Float32Array; // baseline-corrected, aligned beat on the 200 Hz grid
  corr: number; // Pearson correlation vs reference (0..1)
  ampRatio: number; // peak-to-peak vs reference
  odd: boolean;
  rrMs: number | null;
}

export const GRID_STEP_MS = 5; // 200 Hz beat grid
export const BEAT_PRE_MS = 250;
export const BEAT_POST_MS = 450;
export const BEAT_POINTS = Math.round((BEAT_PRE_MS + BEAT_POST_MS) / GRID_STEP_MS) + 1; // 141
export const R_INDEX = Math.round(BEAT_PRE_MS / GRID_STEP_MS); // 50
const MAX_ALIGN_SHIFT = 4; // +/-20 ms alignment search
// Morphology scoring window: QRS complex +/-100 ms (robust to rate-dependent T-wave shifts)
const SCORE_A = R_INDEX - Math.round(100 / GRID_STEP_MS);
const SCORE_B = R_INDEX + Math.round(100 / GRID_STEP_MS);
/** Beats that correlate at least this well have the same shape. */
const SAME_SHAPE = 0.8;

/** Median inter-sample interval -> Hz. Falls back to 130 Hz (Polar H10). */
export function estimateSampleRate(buf: readonly EcgSample[], maxSamples = 200): number {
  const n = Math.min(buf.length, maxSamples);
  if (n < 8) return 130;
  const diffs: number[] = [];
  for (let k = buf.length - n + 1; k < buf.length; k++) {
    const d = buf[k].i - buf[k - 1].i;
    if (d > 0 && d < 200) diffs.push(d);
  }
  if (diffs.length < 5) return 130;
  diffs.sort((a, b) => a - b);
  const med = diffs[Math.floor(diffs.length / 2)];
  const span = buf[buf.length - 1].i - buf[buf.length - n].i;
  const meanDt = span > 0 ? span / (n - 1) : med;
  const dt = Math.abs(med - meanDt) / meanDt > 0.35 ? meanDt : med;
  return Math.max(10, Math.min(1000, 1000 / dt));
}

function pearsonBeat(a: Float32Array, b: Float32Array, shift: number): number {
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  let n = 0;
  for (let k = SCORE_A; k <= SCORE_B; k++) {
    const kb = k + shift;
    if (kb < 0 || kb >= a.length) continue;
    const x = a[kb];
    const y = b[k];
    sa += x;
    sb += y;
    saa += x * x;
    sbb += y * y;
    sab += x * y;
    n++;
  }
  if (n < 10) return 0;
  const cov = sab - (sa * sb) / n;
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  if (va <= 1e-12 || vb <= 1e-12) return 0;
  return cov / Math.sqrt(va * vb);
}

function shiftedBeat(a: Float32Array, shift: number): Float32Array {
  if (shift === 0) return a;
  const out = new Float32Array(a.length);
  for (let k = 0; k < a.length; k++) {
    const src = Math.min(a.length - 1, Math.max(0, k + shift));
    out[k] = a[src];
  }
  return out;
}

function peakToPeakScoreWindow(a: Float32Array): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = SCORE_A; k <= SCORE_B; k++) {
    if (a[k] < lo) lo = a[k];
    if (a[k] > hi) hi = a[k];
  }
  return hi - lo;
}

/** Aligns a beat to a reference (+/-20 ms) and scores QRS morphology & amplitude ratio. */
export function scoreBeat(
  pts: Float32Array,
  ref: Float32Array | null
): { pts: Float32Array; corr: number; ampRatio: number; odd: boolean } {
  if (!ref) return { pts, corr: 1, ampRatio: 1, odd: false };
  let best = -Infinity;
  let bestShift = 0;
  for (let s = -MAX_ALIGN_SHIFT; s <= MAX_ALIGN_SHIFT; s++) {
    const c = pearsonBeat(pts, ref, s);
    if (c > best) {
      best = c;
      bestShift = s;
    }
  }
  const aligned = shiftedBeat(pts, bestShift);
  const refP2p = peakToPeakScoreWindow(ref);
  const ampRatio = refP2p > 1e-6 ? peakToPeakScoreWindow(aligned) / refP2p : 1;
  const corr = Math.max(0, best);
  const odd = corr < SAME_SHAPE || ampRatio < 0.6 || ampRatio > 1.6;
  return { pts: aligned, corr, ampRatio, odd };
}

/** Pointwise median of beats on the 200 Hz grid. */
export function medianBeat(beats: readonly Float32Array[]): Float32Array | null {
  if (!beats.length) return null;
  const out = new Float32Array(BEAT_POINTS);
  const col = new Array<number>(beats.length);
  for (let k = 0; k < BEAT_POINTS; k++) {
    for (let b = 0; b < beats.length; b++) col[b] = beats[b][k];
    col.sort((x, y) => x - y);
    const m = col.length >> 1;
    out[k] = col.length % 2 ? col[m] : (col[m - 1] + col[m]) / 2;
  }
  return out;
}

const steepestStep = (beat: Float32Array): number => {
  let most = 0;
  for (let k = SCORE_A; k < SCORE_B; k++) most = Math.max(most, Math.abs(beat[k + 1] - beat[k]));
  return most;
};

/**
 * The shape most of the beats have: the middle of the largest group that look alike. One bad beat right
 * after connecting, or an extra beat after every normal one, cannot become the yardstick. When two
 * shapes are equally common, the one with the steeper QRS is the heart's own.
 */
export function commonBeat(beats: readonly Float32Array[]): Float32Array | null {
  let group: Float32Array[] = [];
  let steepness = 0;
  for (let i = beats.length - 1; i >= 0; i--) {
    const alike = beats.filter(b => pearsonBeat(b, beats[i], 0) >= SAME_SHAPE);
    const steep = steepestStep(beats[i]);
    if (alike.length > group.length || (alike.length === group.length && steep > steepness)) {
      group = alike;
      steepness = steep;
    }
    if (group.length * 2 > beats.length) break;
  }
  return medianBeat(group);
}

/** Delay tau (grid steps) where the beat autocorrelation first drops below 1/e. */
export function autoTauSteps(beat: Float32Array | null): number {
  if (!beat) return 4;
  let mean = 0;
  for (let k = 0; k < beat.length; k++) mean += beat[k];
  mean /= beat.length;
  let r0 = 0;
  for (let k = 0; k < beat.length; k++) r0 += (beat[k] - mean) ** 2;
  if (r0 <= 1e-12) return 4;
  for (let lag = 1; lag <= 12; lag++) {
    let r = 0;
    for (let k = lag; k < beat.length; k++) r += (beat[k] - mean) * (beat[k - lag] - mean);
    if (r / r0 < 1 / Math.E) return Math.max(2, lag);
  }
  return 12;
}

export const LOOP_OVERLAY_BEATS = 8;
export const LOOP_SWEEP_WINDOW_MS = 1800;
export const LOOP_TEMPLATE_MIN_BEATS = 6;
export const LOOP_WARMUP_MIN_BEATS = 3;
export const LOOP_STALE_MS = 4500;
export const LOOP_ARTIFACT_GATE_THRESHOLD = 0.20;
export const LOOP_OUTLIER_GATE_THRESHOLD = 0.50;
export const LOOP_REFRACTORY_MS = 280;
export const LOOP_SLEW_TOLERANCE_MS = 60;

// Beat grid segment markers (200 Hz grid, R_INDEX = 50 -> t = 0 ms)
export const LOOP_QRS_HALF_POINTS = Math.round(60 / GRID_STEP_MS); // +/- 60 ms
export const LOOP_QRS_START_INDEX = Math.max(0, R_INDEX - LOOP_QRS_HALF_POINTS);
export const LOOP_QRS_END_INDEX = Math.min(BEAT_POINTS - 1, R_INDEX + LOOP_QRS_HALF_POINTS);
export const LOOP_T_START_INDEX = Math.min(BEAT_POINTS - 1, R_INDEX + Math.round(80 / GRID_STEP_MS));

export type LoopSourceMode = 'POLAR_PMD' | 'BLE_HRM' | 'SIMULATOR' | 'STANDBY';
export type LoopMetricProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type LoopSqiGateKind =
  | 'NONE'
  | 'ECG_POOR'
  | 'EPOCH_REJECTED'
  | 'HIGH_ARTIFACT'
  | 'HIGH_OUTLIER_BURDEN';

export interface LoopShapeExtended {
  area: number;        // mV^2, QRS delay-loop shoelace area
  openness: number;    // 0..1, minor/major eigen-axis ratio
  axisAngleDeg: number; // -90..+90 deg, principal QRS dipole axis angle in V(t) x V(t - tau) plane
  majorAxisMv: number; // RMS spread along major axis (mV)
  minorAxisMv: number; // RMS spread along minor axis (mV)
  p2pMv: number;       // Peak-to-peak QRS amplitude (mV)
}

export interface TrackedLoopBeat extends LoopBeat {
  /** False on initial warmup beat #1 when no reference template or prior beat existed. */
  hasRef: boolean;
  /** Wall-clock ms when this beat was accepted (drives smooth 60 fps arrival bloom). */
  arrivedWallMs: number;
  /** Precomputed loop geometry at current tau (cached outside 60 fps draw loop). */
  area: number;
  openness: number;
  axisAngleDeg: number;
  p2pMv: number;
}

export interface LoopTrendPoint {
  beatNumber: number;
  t: number;
  corrPct: number | null;
  area: number;
  opennessPct: number;
  axisAngleDeg: number;
  odd: boolean;
}

export interface LoopStatsSummary {
  beats: number;
  cleanBeats: number;
  comparedBeats: number;
  consistency: number | null;    // %, mean over recent compared beats
  area: number | null;           // mV^2
  openness: number | null;       // %
  axisAngleDeg: number | null;   // deg (-90..+90)
  axisSpreadDeg: number | null;  // deg, axial dispersion over recent clean beats
  p2pMv: number | null;          // mV
  oddCount: number;              // of rolling window (up to 30)
  recentOddRate: number;         // 0..1 over last OVERLAY_BEATS beats
  hr: number | null;             // bpm from median of recent RR intervals
  trend: LoopTrendPoint[];
}

export const EMPTY_LOOP_STATS: LoopStatsSummary = {
  beats: 0,
  cleanBeats: 0,
  comparedBeats: 0,
  consistency: null,
  area: null,
  openness: null,
  axisAngleDeg: null,
  axisSpreadDeg: null,
  p2pMv: null,
  oddCount: 0,
  recentOddRate: 0,
  hr: null,
  trend: []
};

// ---------------------------------------------------------------------------
// Signal Conditioning & Polarity Normalization
// ---------------------------------------------------------------------------

/**
 * Slew-tolerant trailing sample window: tolerates PolarClockSync gentle downward
 * slew (<= 60 ms) without truncating valid history, while cleanly splitting on
 * real clock resets or long BLE dropouts (> 1500 ms).
 */
export function recentSlewSafe(buf: readonly EcgSample[], windowMs: number): EcgSample[] {
  if (!buf || buf.length === 0) return [];
  const last = buf[buf.length - 1];
  if (!Number.isFinite(last.i) || !Number.isFinite(last.v)) return [];
  const tEnd = last.i;
  let start = buf.length - 1;
  while (start > 0) {
    const prev = buf[start - 1];
    const curr = buf[start];
    if (!Number.isFinite(prev.v) || !Number.isFinite(prev.i)) break;
    if (tEnd - prev.i > windowMs) break;
    if (prev.i > curr.i + LOOP_SLEW_TOLERANCE_MS || curr.i - prev.i > 1500) break;
    start--;
  }
  const len = buf.length - start;
  const out: EcgSample[] = new Array(len);
  let lastT = -Infinity;
  for (let k = 0; k < len; k++) {
    const s = buf[start + k];
    const t = s.i <= lastT ? lastT + 0.1 : s.i;
    out[k] = t === s.i ? s : { ...s, i: t };
    lastT = t;
  }
  return out;
}

/**
 * 2nd-order Butterworth 0.5 Hz high-pass filter (transposed direct form II)
 * for baseline-wander removal before delay-portrait embedding.
 */
export function highpass05Hz(vals: readonly number[], fs: number): number[] {
  const n = vals.length;
  if (n === 0) return [];
  if (n < 4 || !Number.isFinite(fs) || fs <= 2) {
    return vals.map(v => (Number.isFinite(v) ? v : 0));
  }
  const w0 = (2 * Math.PI * 0.5) / fs;
  const c = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = (1 + c) / 2 / a0;
  const b1 = -(1 + c) / a0;
  const b2 = (1 + c) / 2 / a0;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - alpha) / a0;
  const dc = Number.isFinite(vals[0]) ? vals[0] : 0;
  let z1 = 0;
  let z2 = 0;
  const out = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    const raw = Number.isFinite(vals[k]) ? vals[k] : dc;
    const x = raw - dc;
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    out[k] = y;
  }
  return out;
}

/**
 * Normalize QRS polarity so dominant excursion within +/- 50 ms of R is positive
 * (makes the phase portrait robust to an upside-down chest strap).
 */
export function normalizePolarity(pts: Float32Array): Float32Array {
  const half = Math.round(50 / GRID_STEP_MS);
  const a = Math.max(0, R_INDEX - half);
  const b = Math.min(pts.length - 1, R_INDEX + half);
  let maxAbs = 0;
  let sign = 1;
  for (let k = a; k <= b; k++) {
    const v = pts[k];
    const av = Math.abs(v);
    if (av > maxAbs) {
      maxAbs = av;
      sign = v >= 0 ? 1 : -1;
    }
  }
  if (sign >= 0) return pts;
  const flipped = new Float32Array(pts.length);
  for (let k = 0; k < pts.length; k++) flipped[k] = -pts[k];
  return flipped;
}

/** Sub-sample linear interpolation on monotonic timestamps via binary search. */
export function interpSeriesAt(t: readonly number[], v: readonly number[], target: number): number {
  const n = Math.min(t.length, v.length);
  if (n === 0) return 0;
  const i = lowerBound(t as number[], target);
  if (i <= 0) return v[0] ?? 0;
  if (i >= n) return v[n - 1] ?? 0;
  const dt = t[i] - t[i - 1];
  if (dt <= 1e-6) return v[i];
  const f = (target - t[i - 1]) / dt;
  return v[i - 1] + (v[i] - v[i - 1]) * f;
}

/**
 * Extract high-passed (0.5 Hz) beat onto the uniform 200 Hz grid from
 * `EcgProcessor`'s analysis trace, subtract PR-segment median isoelectric
 * baseline (-120..-60 ms), and normalize polarity.
 */
export function extractFilteredBeat(
  tArr: readonly number[],
  anaArr: readonly number[],
  rT: number,
  polarity?: 1 | -1
): Float32Array | null {
  const t0 = rT - BEAT_PRE_MS;
  const t1 = rT + BEAT_POST_MS;
  if (tArr.length < 20 || tArr[0] > t0 || tArr[tArr.length - 1] < t1) return null;

  const out = new Float32Array(BEAT_POINTS);
  let j = Math.max(0, lowerBound(tArr as number[], t0) - 1);
  for (let k = 0; k < BEAT_POINTS; k++) {
    const target = t0 + k * GRID_STEP_MS;
    while (j < tArr.length - 2 && tArr[j + 1] < target) j++;
    const aT = tArr[j];
    const bT = tArr[j + 1];
    const span = bT - aT;
    const f = span > 0 ? Math.min(1, Math.max(0, (target - aT) / span)) : 0;
    out[k] = anaArr[j] + (anaArr[j + 1] - anaArr[j]) * f;
  }

  // Remove residual beat offset using PR-segment median (-120..-60 ms)
  const prA = Math.max(0, R_INDEX - Math.round(120 / GRID_STEP_MS));
  const prB = Math.max(prA + 1, R_INDEX - Math.round(60 / GRID_STEP_MS));
  const prSlice: number[] = [];
  for (let k = prA; k <= prB; k++) prSlice.push(out[k]);
  prSlice.sort((x, y) => x - y);
  const iso = prSlice[prSlice.length >> 1] ?? 0;
  for (let k = 0; k < BEAT_POINTS; k++) out[k] = (out[k] - iso) * (polarity ?? 1);

  return polarity ? out : normalizePolarity(out);
}

/** Which way the strap sits, from many beats: noise can make the S wave of a single one the larger. */
export function strapPolarity(peaks: readonly RPeak[]): 1 | -1 {
  const recent = peaks.slice(-15);
  return recent.filter(p => p.amp < 0).length * 2 > recent.length ? -1 : 1;
}

/** How many of the last beats are shaped unlike the rest: extra beats, or bursts of noise. */
export function countOddShapes(
  t: readonly number[],
  ana: readonly number[],
  peaks: readonly RPeak[],
  last = 30
): { odd: number; beats: number } {
  const polarity = strapPolarity(peaks);
  const beats: Float32Array[] = [];
  for (let i = peaks.length - 1; i >= 0 && beats.length < last; i--) {
    const beat = extractFilteredBeat(t, ana, peaks[i].t, polarity);
    if (beat) beats.push(beat);
  }
  const common = commonBeat(beats);
  return { odd: beats.filter(b => scoreBeat(b, common).odd).length, beats: beats.length };
}

// ---------------------------------------------------------------------------
// Extended VCG Phase-Loop Geometry (Area, Openness, Principal Dipole Axis)
// ---------------------------------------------------------------------------

/**
 * Compute QRS delay-loop geometry over +/- 60 ms around R:
 *  - Shoelace area (mV^2)
 *  - Eigen-axis ratio openness = sqrt(lambda2 / lambda1) in [0, 1]
 *  - Principal axis orientation in the [V(t), V(t - tau)] plane (-90..+90 deg)
 *  - Major/minor RMS spread and peak-to-peak QRS amplitude (mV)
 */
export function computeLoopShapeExtended(
  beat: ArrayLike<number>,
  tauSteps: number
): LoopShapeExtended {
  const safeTau = Math.max(1, Math.min(beat.length - 3, Math.round(tauSteps)));
  const a = Math.max(safeTau, LOOP_QRS_START_INDEX);
  const b = Math.min(beat.length - 1, LOOP_QRS_END_INDEX);
  const n = b - a + 1;
  if (n < 3) {
    return { area: 0, openness: 0, axisAngleDeg: 0, majorAxisMv: 0, minorAxisMv: 0, p2pMv: 0 };
  }

  let mx = 0;
  let my = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = a; k <= b; k++) {
    const x = beat[k];
    const y = beat[k - safeTau];
    mx += x;
    my += y;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  mx /= n;
  my /= n;

  let areaSum = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let k = a; k <= b; k++) {
    const x = beat[k];
    const y = beat[k - safeTau];
    const kn = k === b ? a : k + 1;
    areaSum += x * beat[kn - safeTau] - beat[kn] * y;
    const dx = x - mx;
    const dy = y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const tr = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc;
  const l2 = Math.max(0, tr / 2 - disc);
  const openness = l1 > 1e-12 ? Math.sqrt(l2 / l1) : 0;

  // Principal eigenvector angle in [V(t), V(t - tau)] plane (-90..+90 deg, axial)
  const axisAngleRad = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let axisAngleDeg = (axisAngleRad * 180) / Math.PI;
  if (axisAngleDeg > 90) axisAngleDeg -= 180;
  if (axisAngleDeg <= -90) axisAngleDeg += 180;

  return {
    area: Math.abs(areaSum) / 2,
    openness,
    axisAngleDeg,
    majorAxisMv: Math.sqrt(l1 / n),
    minorAxisMv: Math.sqrt(l2 / n),
    p2pMv: Number.isFinite(hi - lo) ? hi - lo : 0
  };
}

/**
 * Compute axial dispersion (circular standard deviation in degrees, 0..90 deg)
 * of principal QRS axis angles across recent clean beats. Properly handles
 * 180-degree axial wraparound (e.g. +88 deg and -88 deg are 4 deg apart).
 */
export function computeAxisSpreadDeg(anglesDeg: readonly number[]): number | null {
  if (anglesDeg.length < 3) return null;
  let sinSum = 0;
  let cosSum = 0;
  let count = 0;
  for (let i = 0; i < anglesDeg.length; i++) {
    const a = anglesDeg[i];
    if (!Number.isFinite(a)) continue;
    const twoTheta = (2 * a * Math.PI) / 180;
    sinSum += Math.sin(twoTheta);
    cosSum += Math.cos(twoTheta);
    count++;
  }
  if (count < 3) return null;
  const R = Math.min(1, Math.hypot(sinSum, cosSum) / count);
  if (R >= 1 - 1e-9) return 0;
  const circSdRad = Math.sqrt(Math.max(0, -2 * Math.log(Math.max(1e-6, R))));
  return Math.min(90, (0.5 * circSdRad * 180) / Math.PI);
}

// ---------------------------------------------------------------------------
// 60 fps Adaptive Real-Data Conveyor Playhead for Live VCG Sweep
// ---------------------------------------------------------------------------

export interface LoopPlayheadState {
  playheadT: number;
  primed: boolean;
  lastSampleT: number;
  lastPacketWallMs: number;
  cadenceEmaMs: number;
  targetLagMs: number;
}

export function createLoopPlayheadState(): LoopPlayheadState {
  return {
    playheadT: 0,
    primed: false,
    lastSampleT: 0,
    lastPacketWallMs: 0,
    cadenceEmaMs: 120,
    targetLagMs: 120
  };
}

export function recordLoopPacketArrival(
  state: LoopPlayheadState,
  newestSampleT: number,
  wallNowMs: number
): LoopPlayheadState {
  if (!Number.isFinite(newestSampleT) || newestSampleT <= 0) return state;

  let cadenceEmaMs = state.cadenceEmaMs;
  if (state.lastPacketWallMs > 0 && newestSampleT > state.lastSampleT) {
    const gapWall = wallNowMs - state.lastPacketWallMs;
    if (gapWall >= 12 && gapWall <= 1200) {
      const alpha = gapWall > cadenceEmaMs ? 0.35 : 0.08;
      cadenceEmaMs = cadenceEmaMs + (gapWall - cadenceEmaMs) * alpha;
    }
  }

  const targetLagMs = Math.max(75, Math.min(720, cadenceEmaMs * 1.12 + 40));
  return {
    ...state,
    lastSampleT: newestSampleT,
    lastPacketWallMs: wallNowMs,
    cadenceEmaMs,
    targetLagMs
  };
}

/**
 * Advance the Live Sweep playhead monotonically at 60 fps along real measured
 * ECG samples. Strictly enforces `playheadT <= latestSampleT` (zero future
 * extrapolation) while smoothing ~560 ms Polar H10 BLE packet bursts.
 */
export function stepLoopPlayhead(
  state: LoopPlayheadState,
  latestSampleT: number,
  earliestSampleT: number,
  dtSec: number,
  isFrozen: boolean
): LoopPlayheadState {
  if (!Number.isFinite(latestSampleT) || latestSampleT <= 0) {
    return createLoopPlayheadState();
  }

  const clampedDtMs = Math.max(0, Math.min(100, (Number.isFinite(dtSec) ? dtSec : 0) * 1000));
  const desiredT = Math.max(earliestSampleT, latestSampleT - state.targetLagMs);

  if (
    !state.primed ||
    latestSampleT < state.playheadT - 50 ||
    Math.abs(desiredT - state.playheadT) > 2500
  ) {
    return {
      ...state,
      playheadT: desiredT,
      primed: true
    };
  }

  if (isFrozen || clampedDtMs <= 0) {
    return state;
  }

  const errMs = desiredT - state.playheadT;
  const pullRate = errMs > 0 ? 3.2 : 1.6;
  const pullMs = errMs * (1 - Math.exp(-pullRate * (clampedDtMs / 1000)));
  let nextT = state.playheadT + clampedDtMs + pullMs;

  if (nextT < state.playheadT) nextT = state.playheadT;
  if (nextT > latestSampleT) nextT = latestSampleT;

  return {
    ...state,
    playheadT: nextT,
    primed: true
  };
}

export interface SweepTrajectoryResult {
  xs: Float32Array;
  ys: Float32Array;
  count: number;
  maxAbs: number;
}

/**
 * Sample a sub-sample-interpolated 2D delay trajectory `[V(t), V(t - tauMs)]`
 * over `[playheadT - windowMs, playheadT]` for smooth 60 fps Live Sweep display.
 */
export function extractSweepTrajectory(
  tArr: readonly number[],
  anaArr: readonly number[],
  playheadT: number,
  windowMs: number,
  tauMs: number,
  stepMs = 5
): SweepTrajectoryResult {
  const empty: SweepTrajectoryResult = {
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    count: 0,
    maxAbs: 0
  };
  if (tArr.length < 16 || anaArr.length !== tArr.length || !Number.isFinite(playheadT)) {
    return empty;
  }

  const firstT = tArr[0];
  const lastT = tArr[tArr.length - 1];
  const endT = Math.min(playheadT, lastT);
  const earliestUsable = firstT + Math.max(1, tauMs);
  const startT = Math.max(earliestUsable, endT - windowMs);
  if (endT - startT < Math.max(40, stepMs * 4)) return empty;

  const safeStep = Math.max(2, stepMs);
  const count = Math.min(600, Math.floor((endT - startT) / safeStep) + 1);
  if (count < 4) return empty;

  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  let maxAbs = 0;

  let jNow = Math.max(0, lowerBound(tArr as number[], startT) - 1);
  let jLag = Math.max(0, lowerBound(tArr as number[], startT - tauMs) - 1);

  for (let k = 0; k < count; k++) {
    const tk = k === count - 1 ? endT : startT + k * safeStep;
    const tLag = tk - tauMs;

    while (jNow < tArr.length - 2 && tArr[jNow + 1] < tk) jNow++;
    const spanNow = tArr[jNow + 1] - tArr[jNow];
    const fNow = spanNow > 0 ? Math.min(1, Math.max(0, (tk - tArr[jNow]) / spanNow)) : 0;
    const vx = anaArr[jNow] + (anaArr[jNow + 1] - anaArr[jNow]) * fNow;

    while (jLag < tArr.length - 2 && tArr[jLag + 1] < tLag) jLag++;
    const spanLag = tArr[jLag + 1] - tArr[jLag];
    const fLag = spanLag > 0 ? Math.min(1, Math.max(0, (tLag - tArr[jLag]) / spanLag)) : 0;
    const vy = anaArr[jLag] + (anaArr[jLag + 1] - anaArr[jLag]) * fLag;

    xs[k] = vx;
    ys[k] = vy;
    const ax = Math.abs(vx);
    const ay = Math.abs(vy);
    if (ax > maxAbs) maxAbs = ax;
    if (ay > maxAbs) maxAbs = ay;
  }

  return { xs, ys, count, maxAbs };
}

// ---------------------------------------------------------------------------
// Adaptive Pan-Tompkins + 0.5 Hz HPF Loop Tracker
// ---------------------------------------------------------------------------

export interface LoopIngestResult {
  cleared: boolean;
  hasNewSamples: boolean;
  newestSampleT: number;
}

export class AdaptiveLoopTracker {
  beats: TrackedLoopBeat[] = [];
  fs = 130;
  lastArrivalWallMs = 0;
  lastQuality: SignalQuality | null = null;
  totalBeatsSeen = 0;

  private ecgProc = new EcgProcessor(130);
  private lastR = -Infinity;
  private lastIngestedSampleT = 0;
  private ignoredTail: EcgSample | null = null;
  private lastFsCheckCount = 0;
  private maxBeats: number;

  constructor(maxBeats = 30) {
    this.maxBeats = maxBeats;
  }

  get t(): readonly number[] {
    return this.ecgProc.t;
  }

  get ana(): readonly number[] {
    return this.ecgProc.ana;
  }

  get sampleCount(): number {
    return this.ecgProc.t.length;
  }

  get streamSpanSec(): number {
    const t = this.ecgProc.t;
    return t.length >= 2 ? Math.max(0, (t[t.length - 1] - t[0]) / 1000) : 0;
  }

  /**
   * Reset tracker cleanly. If `ignoreTailSample` is passed (e.g., on source switch
   * or disconnect), leftover samples ending at that exact object reference are ignored
   * until a genuinely fresh sample enters `ecgBuffer`.
   */
  reset(fsHint?: number, ignoreTailSample: EcgSample | null = null): void {
    this.beats = [];
    this.lastR = -Infinity;
    this.lastArrivalWallMs = 0;
    this.lastIngestedSampleT = 0;
    this.lastQuality = null;
    this.totalBeatsSeen = 0;
    this.lastFsCheckCount = 0;
    this.ignoredTail = ignoreTailSample;
    if (fsHint && Number.isFinite(fsHint) && fsHint >= 10) {
      this.fs = fsHint;
    }
    this.ecgProc.reset(this.fs);
  }

  rollingReference(): Float32Array | null {
    return commonBeat(this.beats.map(b => b.pts));
  }

  /**
   * Lightweight incremental sample ingestion (O(new samples)), safe to call on
   * both 60 fps Live Sweep frames and throttled 4 Hz analysis ticks.
   */
  ingestSamples(
    buf: readonly EcgSample[] | null | undefined,
    wallNowMs: number,
    pmdActive?: boolean
  ): LoopIngestResult {
    if (!buf || buf.length === 0) {
      this.ignoredTail = null;
      const hadState =
        this.beats.length > 0 || this.ecgProc.t.length > 0 || this.lastArrivalWallMs > 0;
      if (hadState) {
        this.reset(pmdActive ? 130 : this.fs, null);
      }
      return { cleared: hadState, hasNewSamples: false, newestSampleT: 0 };
    }

    const tail = buf[buf.length - 1];
    if (this.ignoredTail !== null) {
      if (tail === this.ignoredTail) {
        return { cleared: false, hasNewSamples: false, newestSampleT: 0 };
      }
      this.ignoredTail = null;
    }

    if (buf.length < 2) {
      return { cleared: false, hasNewSamples: false, newestSampleT: 0 };
    }

    this.lastFsCheckCount++;
    if (this.lastFsCheckCount === 1 || this.lastFsCheckCount % 30 === 0) {
      if (pmdActive) {
        this.fs = 130;
        this.ecgProc.setFsHint(130);
      } else if (buf.length >= 20) {
        const safeRun = recentSlewSafe(buf, 4000);
        if (safeRun.length >= 20) {
          const est = estimateSampleRate(safeRun);
          this.fs = est;
          this.ecgProc.setFsHint(est);
        }
      }
    }

    const prevLastT = this.ecgProc.t.length > 0 ? this.ecgProc.t[this.ecgProc.t.length - 1] : 0;
    const prevLen = this.ecgProc.t.length;
    this.ecgProc.ingest(buf as { i: number; v: number }[]);

    const tArr = this.ecgProc.t;
    const nextLastT = tArr.length > 0 ? tArr[tArr.length - 1] : 0;
    const hasNewSamples =
      tArr.length > 0 &&
      (nextLastT !== this.lastIngestedSampleT || nextLastT > prevLastT || tArr.length !== prevLen);

    if (hasNewSamples && nextLastT !== this.lastIngestedSampleT) {
      this.lastIngestedSampleT = nextLastT;
      this.lastArrivalWallMs = wallNowMs;
    }

    return { cleared: false, hasNewSamples, newestSampleT: nextLastT };
  }

  /**
   * Extract any newly completed beats, score morphology against template or
   * rolling median, precompute loop geometry, and update signal quality.
   * Call at 4 Hz outside the 60 fps canvas draw loop.
   */
  extractNewBeats(
    template: Float32Array | null,
    tauSteps: number,
    wallNowMs: number
  ): TrackedLoopBeat[] {
    const tArr = this.ecgProc.t;
    const anaArr = this.ecgProc.ana;
    if (tArr.length < 20) return [];

    const tEnd = tArr[tArr.length - 1];
    if (tEnd < this.lastR - 1500) {
      this.beats = [];
      this.lastR = -Infinity;
    }

    const added: TrackedLoopBeat[] = [];
    const polarity = strapPolarity(this.ecgProc.peaks);
    for (const pk of this.ecgProc.peaks) {
      const rT = pk.t;
      if (rT <= this.lastR + LOOP_REFRACTORY_MS) continue;
      if (rT + BEAT_POST_MS > tEnd) break;

      const beatPts = extractFilteredBeat(tArr, anaArr, rT, polarity);
      if (!beatPts) {
        this.lastR = rT;
        continue;
      }

      const ref = template ?? this.rollingReference();
      const hasRef = ref !== null;
      const scored = scoreBeat(beatPts, ref);
      const shape = computeLoopShapeExtended(scored.pts, tauSteps);
      const rrMs =
        Number.isFinite(this.lastR) && rT - this.lastR > LOOP_REFRACTORY_MS && rT - this.lastR < 2500
          ? rT - this.lastR
          : null;

      this.totalBeatsSeen++;
      const beat: TrackedLoopBeat = {
        t: rT,
        rrMs,
        ...scored,
        hasRef,
        arrivedWallMs: wallNowMs,
        area: shape.area,
        openness: shape.openness,
        axisAngleDeg: shape.axisAngleDeg,
        p2pMv: shape.p2pMv
      };
      this.beats.push(beat);
      added.push(beat);
      this.lastR = rT;
    }

    if (this.beats.length > this.maxBeats) {
      this.beats.splice(0, this.beats.length - this.maxBeats);
    }
    // The first beats were judged before it was clear what this heart's beat looks like
    if (!template && added.length > 0) this.rescoreBeats(null, tauSteps);

    return added;
  }

  /** Recompute cached loop geometry on all retained beats whenever tau changes. */
  recomputeBeatShapes(tauSteps: number): void {
    for (let i = 0; i < this.beats.length; i++) {
      const b = this.beats[i];
      const shape = computeLoopShapeExtended(b.pts, tauSteps);
      b.area = shape.area;
      b.openness = shape.openness;
      b.axisAngleDeg = shape.axisAngleDeg;
      b.p2pMv = shape.p2pMv;
    }
  }

  /** Judges every kept beat again, by the saved template or by the shape most of them share. */
  rescoreBeats(template: Float32Array | null, tauSteps: number): void {
    const ref = template ?? (this.beats.length > 1 ? this.rollingReference() : null);
    for (const b of this.beats) {
      const scored = scoreBeat(b.pts, ref);
      const shape = computeLoopShapeExtended(scored.pts, tauSteps);
      b.pts = scored.pts;
      b.corr = scored.corr;
      b.ampRatio = scored.ampRatio;
      b.odd = scored.odd;
      b.hasRef = ref !== null;
      b.area = shape.area;
      b.openness = shape.openness;
      b.axisAngleDeg = shape.axisAngleDeg;
      b.p2pMv = shape.p2pMv;
    }
  }

  /** Refresh local ECG signal quality assessment (run outside 60 fps draw loop). */
  refreshQuality(): SignalQuality | null {
    if (this.ecgProc.t.length < 20) {
      this.lastQuality = null;
      return null;
    }
    this.lastQuality = this.ecgProc.analyze().quality;
    return this.lastQuality;
  }

  /** Snapshot filtered analysis trace for Frozen inspection. */
  snapshotSweep(): { t: number[]; ana: number[]; fs: number } {
    return {
      t: this.ecgProc.t.slice(),
      ana: this.ecgProc.ana.slice(),
      fs: this.fs
    };
  }
}

// ---------------------------------------------------------------------------
// Summary Stats & Tau Resolution (Pure)
// ---------------------------------------------------------------------------

export function resolveLoopTauSteps(
  option: 'auto' | 10 | 20 | 40,
  ref: Float32Array | null
): number {
  return option === 'auto'
    ? autoTauSteps(ref)
    : Math.max(1, Math.round(option / GRID_STEP_MS));
}

export function summarizeLoopStats(
  beats: readonly TrackedLoopBeat[],
  tauSteps: number
): LoopStatsSummary {
  if (!beats.length) return { ...EMPTY_LOOP_STATS };

  const recent = beats.slice(-LOOP_OVERLAY_BEATS);
  const comparedRecent = recent.filter(b => b.hasRef);
  const cleanAll = beats.filter(b => !b.odd);
  const cleanRecent = recent.filter(b => !b.odd);

  const last = beats[beats.length - 1];
  const lastShape = computeLoopShapeExtended(last.pts, tauSteps);

  const rrList = beats
    .slice(-10)
    .map(b => b.rrMs)
    .filter((x): x is number => x !== null && Number.isFinite(x) && x >= 270 && x <= 2200)
    .sort((a, b) => a - b);
  const medRr = rrList.length ? rrList[rrList.length >> 1] : null;

  const recentAngles = cleanRecent.map(b => computeLoopShapeExtended(b.pts, tauSteps).axisAngleDeg);
  const axisSpreadDeg = computeAxisSpreadDeg(recentAngles);

  const consistency =
    comparedRecent.length > 0
      ? (comparedRecent.reduce((s, b) => s + b.corr, 0) / comparedRecent.length) * 100
      : null;

  const oddCount = beats.filter(b => b.odd).length;
  const recentOddCount = recent.filter(b => b.odd).length;
  const recentOddRate = recent.length > 0 ? recentOddCount / recent.length : 0;

  const trend: LoopTrendPoint[] = beats.map((b, idx) => {
    const sh = computeLoopShapeExtended(b.pts, tauSteps);
    return {
      beatNumber: idx + 1,
      t: b.t,
      corrPct: b.hasRef ? b.corr * 100 : null,
      area: sh.area,
      opennessPct: sh.openness * 100,
      axisAngleDeg: sh.axisAngleDeg,
      odd: b.odd
    };
  });

  return {
    beats: beats.length,
    cleanBeats: cleanAll.length,
    comparedBeats: comparedRecent.length,
    consistency,
    area: lastShape.area,
    openness: lastShape.openness * 100,
    axisAngleDeg: lastShape.axisAngleDeg,
    axisSpreadDeg,
    p2pMv: lastShape.p2pMv,
    oddCount,
    recentOddRate,
    hr: medRr ? 60000 / medRr : null,
    trend
  };
}

// ---------------------------------------------------------------------------
// Telemetry Status, Provenance, Warmup & SQI Gate Evaluation (Pure)
// ---------------------------------------------------------------------------

export interface LoopTelemetryInput {
  sampleCount: number;
  streamSpanSec: number;
  beatCount: number;
  cleanBeatCount: number;
  hasTemplate: boolean;
  lastArrivalWallMs: number;
  wallNowMs: number;
  ecgQuality: SignalQuality | null;
  recentOddRate: number;
  isSimulating?: boolean;
  isConnected?: boolean;
  isPolar?: boolean;
  pmdEcgActive?: boolean;
  diagnosticsSource?: SensorSource;
  epochRejected?: boolean;
  artifactRate?: number;
}

export interface LoopTelemetryStatus {
  sourceMode: LoopSourceMode;
  isHardwareLive: boolean;
  isPolarPmd: boolean;
  isFresh: boolean;
  isStale: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  effectiveQuality: QualityLevel | 'WARMING_UP' | 'STALE';
  sqiGated: boolean;
  sqiGateKind: LoopSqiGateKind;
  artifactPct: number;
  canPersistTemplate: boolean;
  canSetDemoRef: boolean;
  primaryProvenance: 'MEASURED' | 'MODEL';
  proxyProvenance: 'MODEL';
}

export function evaluateLoopTelemetryStatus(input: LoopTelemetryInput): LoopTelemetryStatus {
  const effectiveSim =
    input.isSimulating !== undefined
      ? Boolean(input.isSimulating)
      : input.diagnosticsSource === 'SIMULATOR';

  const effectiveConnected =
    input.isConnected !== undefined
      ? Boolean(input.isConnected)
      : input.diagnosticsSource === 'POLAR_H10_PMD' || input.diagnosticsSource === 'BLE_HRM';

  // Strict hardware check: simulated or explicitly disconnected is NEVER hardware live.
  const isHardwareLive = Boolean(effectiveConnected && !effectiveSim);

  const hasPmdFlag =
    input.diagnosticsSource === 'POLAR_H10_PMD' ||
    Boolean(input.pmdEcgActive && isHardwareLive) ||
    Boolean(input.isPolar && input.pmdEcgActive !== false && isHardwareLive);
  const isPolarPmd = Boolean(isHardwareLive && hasPmdFlag);

  const sourceMode: LoopSourceMode = effectiveSim
    ? 'SIMULATOR'
    : isPolarPmd
      ? 'POLAR_PMD'
      : isHardwareLive
        ? 'BLE_HRM'
        : 'STANDBY';

  const hasActiveSource = effectiveSim || isPolarPmd;
  const arrivalAgeMs =
    input.lastArrivalWallMs > 0 ? Math.max(0, input.wallNowMs - input.lastArrivalWallMs) : Infinity;

  const isFresh =
    input.sampleCount >= 20 &&
    arrivalAgeMs <= LOOP_STALE_MS &&
    (hasActiveSource || arrivalAgeMs <= 2000);

  const isStale = input.sampleCount > 0 && !isFresh;

  const rawQuality: QualityLevel = input.ecgQuality?.level ?? 'NO_SIGNAL';
  const rawIssue = input.ecgQuality?.issue ?? '';
  const isFlatOrSaturated =
    rawQuality === 'NO_SIGNAL' || /saturated|high noise/i.test(rawIssue);

  const targetWarmupBeats = input.hasTemplate ? 1 : LOOP_WARMUP_MIN_BEATS;
  const isWarmingUp =
    isFresh &&
    !isFlatOrSaturated &&
    (input.beatCount < targetWarmupBeats || (input.streamSpanSec < 3.2 && input.beatCount < 2));

  const timeFrac = Math.min(1, Math.max(0, input.streamSpanSec / 3.5));
  const beatFrac = Math.min(1, Math.max(0, input.beatCount / Math.max(1, targetWarmupBeats)));
  const warmupPct = !isFresh
    ? 0
    : Math.round(Math.min(100, (0.35 * timeFrac + 0.65 * beatFrac) * 100));

  let effectiveQuality: LoopTelemetryStatus['effectiveQuality'];
  if (input.sampleCount < 20) {
    effectiveQuality = 'NO_SIGNAL';
  } else if (isStale) {
    effectiveQuality = 'STALE';
  } else if (rawQuality === 'NO_SIGNAL') {
    effectiveQuality = 'NO_SIGNAL';
  } else if (isWarmingUp && (rawQuality === 'POOR' || input.beatCount < targetWarmupBeats)) {
    effectiveQuality = 'WARMING_UP';
  } else {
    effectiveQuality = rawQuality;
  }

  const clampedArtifactRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? Math.max(0, Math.min(1, input.artifactRate))
      : 0;
  const artifactPct = Math.round(clampedArtifactRate * 100);

  let sqiGateKind: LoopSqiGateKind = 'NONE';
  if (effectiveQuality === 'POOR') {
    sqiGateKind = 'ECG_POOR';
  } else if (input.epochRejected && isFresh && !isWarmingUp) {
    sqiGateKind = 'EPOCH_REJECTED';
  } else if (clampedArtifactRate > LOOP_ARTIFACT_GATE_THRESHOLD && isFresh && !isWarmingUp) {
    sqiGateKind = 'HIGH_ARTIFACT';
  } else if (
    input.beatCount >= 4 &&
    input.recentOddRate >= LOOP_OUTLIER_GATE_THRESHOLD &&
    isFresh &&
    !isWarmingUp
  ) {
    sqiGateKind = 'HIGH_OUTLIER_BURDEN';
  }

  const sqiGated = sqiGateKind !== 'NONE';

  // Real-hardware-only persistence invariant: NEVER persist template while simulating,
  // disconnected, BLE HRM-only, stale, or SQI gated.
  const canPersistTemplate =
    isHardwareLive &&
    isPolarPmd &&
    isFresh &&
    !sqiGated &&
    input.cleanBeatCount >= LOOP_TEMPLATE_MIN_BEATS;

  // Ephemeral in-memory reference allowed in Simulator so demo users can explore
  // template comparison without ever writing to localStorage.
  const canSetDemoRef =
    !isHardwareLive &&
    effectiveSim &&
    isFresh &&
    !sqiGated &&
    input.cleanBeatCount >= LOOP_TEMPLATE_MIN_BEATS;

  // Strict provenance invariant: NEVER mark simulated, BLE HRM-only, or stale data as MEASURED.
  const primaryProvenance: 'MEASURED' | 'MODEL' =
    isHardwareLive && isPolarPmd && isFresh ? 'MEASURED' : 'MODEL';

  return {
    sourceMode,
    isHardwareLive,
    isPolarPmd,
    isFresh,
    isStale,
    isWarmingUp,
    warmupPct,
    effectiveQuality,
    sqiGated,
    sqiGateKind,
    artifactPct,
    canPersistTemplate,
    canSetDemoRef,
    primaryProvenance,
    proxyProvenance: 'MODEL'
  };
}

// ---------------------------------------------------------------------------
// Provenance-Stamped CSV Export
// ---------------------------------------------------------------------------

export interface LoopCsvExportMeta {
  sourceLabel: string;
  isSimulating: boolean;
  fs: number;
  tauMs: number;
}

export function buildLoopCsvExport(
  beats: readonly TrackedLoopBeat[],
  tauSteps: number,
  meta: LoopCsvExportMeta
): string {
  if (!beats.length) return '';
  const provenanceStamp = meta.isSimulating
    ? 'SIMULATED SYNTHETIC ECG (NOT LIVE HARDWARE)'
    : 'LIVE POLAR H10 PMD ECG MEASUREMENT';
  const lines = [
    `# Cardiac Phase Loop (VCG Proxy) export | ${provenanceStamp} | ${meta.sourceLabel} | fs~${meta.fs.toFixed(1)} Hz | tau=${meta.tauMs} ms`,
    'beat_index,r_peak_epoch_ms,rr_ms,morphology_corr,amp_ratio,qrs_area_mv2,openness_pct,axis_angle_deg,qrs_p2p_mv,outlier'
  ];
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const sh = computeLoopShapeExtended(b.pts, tauSteps);
    lines.push(
      [
        i + 1,
        Math.round(b.t),
        b.rrMs !== null ? b.rrMs.toFixed(1) : '',
        b.hasRef ? b.corr.toFixed(4) : '',
        b.hasRef ? b.ampRatio.toFixed(3) : '',
        sh.area.toFixed(5),
        (sh.openness * 100).toFixed(1),
        sh.axisAngleDeg.toFixed(1),
        sh.p2pMv.toFixed(4),
        b.odd ? 1 : 0
      ].join(',')
    );
  }
  return lines.join('\n');
}
