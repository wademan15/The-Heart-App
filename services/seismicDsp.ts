/**
 * Pure Seismocardiogram (SCG) DSP, Provenance, SQI Gating, Warmup & Persistence
 * Engine for the `seismic` module (`components/modules/SeismicModule.tsx`).
 *
 * Strictly pure TypeScript (no DOM / React / Web Audio dependencies) so every
 * filter, STFT valve-band ratio, zero-phase ensemble, Weissler HR-adaptive
 * fiducial detector, ECG-gated R->AO latency estimator, provenance guard,
 * warmup state machine, and hardware-only persistence rule is deterministically
 * unit-testable under Node.
 */

import { fftRadix2 } from './signalProcessing.ts';
import { sampleMonotoneCubic } from './superfluidSpectrum.ts';
import { alignSharedHwTime } from './polarPmd.ts';
import {
  averagedBeatStandardError,
  largestDeflection,
  outwardTop,
  parabolicOffset,
  standsOut,
  BEAT_STANDS_OUT_SE,
  BEAT_STAYS_SE,
  TYPICAL_QRS_LEAD_MS
} from './beatAverage.ts';

export interface AccSample {
  t: number;
  x: number;
  y: number;
  z: number;
  hwT?: number;
}

export type ScgDetectionMode = 'TEMPLATE' | 'ECG_GATED';
export type SeismicDataProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export type SeismicSourceMode =
  | 'LIVE_POLAR_H10_ACC'
  | 'DEMO_SIMULATOR'
  | 'UNVERIFIED_ACC'
  | 'DISCONNECTED';

export type SeismicOperationalState =
  | 'DISCONNECTED'
  | 'STALE'
  | 'LOW_RATE'
  | 'SQI_GATED'
  | 'MOTION_ARTIFACT'
  | 'WARMUP'
  | 'NO_CLEAR_BEAT'
  | 'CRISP_VALVES'
  | 'TRACKING';

export const SEISMIC_VALVE_LO_HZ = 15;
export const SEISMIC_VALVE_HI_HZ = 45;
export const SEISMIC_FLOOR_LO_HZ = 1;
export const SEISMIC_FLOOR_HI_HZ = 8;
export const SEISMIC_MIN_ACC_FS_HZ = 100;
export const SEISMIC_STILLNESS_GATE = 35;
export const SEISMIC_ARTIFACT_GATE = 0.2;
export const SEISMIC_MIN_WARMUP_BEATS = 4;
export const SEISMIC_SIGNAL_STALE_MS = 5000;
export const SEISMIC_MODEL_EMD_MS = 34;

export const SEISMIC_HISTORY_COLS = 180;
export const SEISMIC_MAX_BINS = 64;
/** Tap sharpness is averaged over this long: a dozen beats, and at least one whole breath. */
const SHARPNESS_SPAN_SEC = 12;

/** An R peak this recent means that the ECG is running; its first ones may take this long to be found. */
const ECG_RUNNING_MS = 3000;
const ECG_FIRST_BEATS_SEC = 8;
/** Stillness is the usual second of the last few, looked at twice a second. */
const STILLNESS_SPAN_SEC = 4;
/** A chest that moves by this much (G) or less is still. */
const STILL_CHEST_G = 0.012;
/**
 * A strong heart shakes a resting chest by more than that all by itself. The quietest moments of a visit show
 * how much, up to this ceiling, so that nobody is called restless for their own heartbeat.
 */
const STILL_CHEST_MAX_G = 0.022;
/** The resting level is known after this many looks half a second apart, and follows the last minute. */
const REST_LOOKS_MIN = 20;
const REST_LOOKS_KEPT = 120;
/** A beat whose error is this many times the usual beat's hides more than it shows. */
const ODD_BEAT_POWER = 3;
const ODD_BEAT_MIN_BEATS = 8;
/** From here on it does nothing but move. */
const MOVING_CHEST_G = 0.15;
export const SEISMIC_LIVE_WINDOW_SEC = 4.5;
export const SEISMIC_LIVE_TRACE_COLS = 451; // 10 ms step -> 100 Hz effective grid (Nyquist 50 Hz > 45 Hz valve band)

export const SEISMIC_ENS_PRE_MS = 150;
export const SEISMIC_ENS_POST_MS = 650;
export const SEISMIC_ENS_STEP_MS = 5;
export const SEISMIC_ENS_POINTS = Math.round((SEISMIC_ENS_PRE_MS + SEISMIC_ENS_POST_MS) / SEISMIC_ENS_STEP_MS) + 1;

export const SEISMIC_RECORDS_STORAGE_KEY = 'heart.seismic.records.v1';

const MAX_ENSEMBLE_BEATS = 24;
const KEEP_MS = 32_000;
const STREAM_GAP_RESET_MS = 2000;

export interface SeismicProvenanceInput {
  hasAccData: boolean;
  isConnected?: boolean;
  isSimulating?: boolean;
  isAccActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  lastSampleWallMs: number;
  nowWallMs: number;
  staleMs?: number;
}

export interface SeismicProvenance {
  sourceMode: SeismicSourceMode;
  isSqiGated: boolean;
  isStale: boolean;
  artifactPct: number;
  /** Strictly true ONLY for verified live, connected, non-simulated, clean, fresh Polar H10 ACC sessions. */
  canPersistRecords: boolean;
  /** Strictly 'MEASURED' ONLY on verified live Polar H10 hardware; 'MODEL' in Demo/unverified/standby. */
  accProvenance: SeismicDataProvenance;
  /** True R->AO latency in ECG-Gated mode on verified H10 hardware is MEASURED; otherwise MODEL. */
  ecgGatedPepProvenance: SeismicDataProvenance;
  /** Template-mode PEP adds +34 ms modeled EMD, so it is ALWAYS MODEL. */
  templatePepProvenance: SeismicDataProvenance;
  /** Single-axis chest-strap MC/AC fiducial intervals are biophysical proxies (MODEL) when live or demo. */
  fiducialProvenance: SeismicDataProvenance;
}

export interface SeismicMarkers {
  mc: number | null;
  ao: number | null;
  ac: number | null;
}

export interface SeismicRawSnapshot {
  hasData: boolean;
  fs: number;
  nyquist: number;
  winN: number;
  fftN: number;
  bandSupported: boolean;
  valveReady: boolean;
  /** 0..1 share of valve-band (15-45 Hz) power vs (15-45 Hz + 1-8 Hz floor) */
  valveIndex: number;
  /** 0..100 chest stillness score (higher = stiller) */
  stillness: number;
  motionRmsMg: number;
  beats: number;
  /** 0..100 mean Pearson r of individual beats vs beat-averaged ensemble */
  consistency: number;
  /** MC->AO isovolumic contraction proxy (ms) */
  ivctMs: number | null;
  /** AO->AC left ventricular ejection proxy (ms) */
  lvetMs: number | null;
  /** Pre-ejection period (ms): measured R->AO in ECG-Gated mode, or IVCT + 34 ms modeled EMD in Template mode */
  pepMs: number | null;
  /** PEP/LVET systolic contractility ratio */
  pepLvetRatio: number | null;
  detectionMode: ScgDetectionMode;
  ecgGatedReady: boolean;
  bpm: number | null;
  ensemble: Float32Array | null;
  traces: Float32Array[];
  /** Every beat behind the average, when it came (stream clock) and the gap to the beat before it (0 when unknown). */
  beatTraces: Float32Array[];
  beatTimesMs: number[];
  beatGapsMs: number[];
  markers: SeismicMarkers;
  livePsdFreqs: Float32Array;
  livePsdNorm: Float32Array;
  latestSampleMs: number;
  spanSec: number;
  /** Timestamp of latest newly detected AO beat (ms, stream clock) for opt-in beat auscultation */
  latestAoMs: number | null;
  version: number;
}

export interface SeismicEvaluation {
  snapshot: SeismicRawSnapshot;
  provenance: SeismicProvenance;
  opState: SeismicOperationalState;
  quality: number;
  warmupProgress: number; // 0..1
  fiducialsValid: boolean;
  streakEligible: boolean;
  canPersistNow: boolean;
}

export interface SeismicHistoryPoint {
  tMs: number;
  valvePct: number;
  stillness: number;
  consistency: number;
  ivctMs: number | null;
  lvetMs: number | null;
  pepMs: number | null;
  pepLvetRatio: number | null;
  bpm: number | null;
}

export interface SeismicBaseline {
  ivctMs: number | null;
  lvetMs: number | null;
  pepMs: number | null;
  pepLvetRatio: number | null;
  valvePct: number;
  consistency: number;
  stillness: number;
  bpm: number | null;
  detectionMode: ScgDetectionMode;
  capturedAt: number;
}

export interface SeismicPersonalRecords {
  bestValvePct: number;
  bestConsistency: number;
  longestStillStreakSec: number;
  totalCleanSec: number;
  baseline: SeismicBaseline | null;
}

export const EMPTY_SEISMIC_RECORDS: SeismicPersonalRecords = {
  bestValvePct: 0,
  bestConsistency: 0,
  longestStillStreakSec: 0,
  totalCleanSec: 0,
  baseline: null
};

export const emptySeismicSnapshot = (): SeismicRawSnapshot => ({
  hasData: false,
  fs: 0,
  nyquist: 0,
  winN: 64,
  fftN: 128,
  bandSupported: false,
  valveReady: false,
  valveIndex: 0,
  stillness: 0,
  motionRmsMg: 0,
  beats: 0,
  consistency: 0,
  ivctMs: null,
  lvetMs: null,
  pepMs: null,
  pepLvetRatio: null,
  detectionMode: 'TEMPLATE',
  ecgGatedReady: false,
  bpm: null,
  ensemble: null,
  traces: [],
  beatTraces: [],
  beatTimesMs: [],
  beatGapsMs: [],
  markers: { mc: null, ao: null, ac: null },
  livePsdFreqs: new Float32Array(0),
  livePsdNorm: new Float32Array(0),
  latestSampleMs: 0,
  spanSec: 0,
  latestAoMs: null,
  version: 0
});

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => clamp(v, 0, 1);

// ---------------------------------------------------------------------------
// 2nd-order Butterworth Biquad & Zero-Phase Bandpass
// ---------------------------------------------------------------------------

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designHighpass(fcHz: number, fsHz: number, q = Math.SQRT1_2): BiquadCoeffs {
  const safeFc = clamp(fcHz, 0.05, fsHz * 0.45);
  const w0 = (2 * Math.PI * safeFc) / fsHz;
  const c = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + c) / 2 / a0,
    b1: -(1 + c) / a0,
    b2: (1 + c) / 2 / a0,
    a1: (-2 * c) / a0,
    a2: (1 - alpha) / a0
  };
}

function designLowpass(fcHz: number, fsHz: number, q = Math.SQRT1_2): BiquadCoeffs {
  const safeFc = clamp(fcHz, 0.1, fsHz * 0.46);
  const w0 = (2 * Math.PI * safeFc) / fsHz;
  const c = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - c) / 2 / a0,
    b1: (1 - c) / a0,
    b2: (1 - c) / 2 / a0,
    a1: (-2 * c) / a0,
    a2: (1 - alpha) / a0
  };
}

class CausalBiquad {
  private c: BiquadCoeffs;
  private z1 = 0;
  private z2 = 0;

  constructor(coeffs: BiquadCoeffs) {
    this.c = coeffs;
  }

  reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }

  process(x: number): number {
    const { b0, b1, b2, a1, a2 } = this.c;
    const y = b0 * x + this.z1;
    this.z1 = b1 * x - a1 * y + this.z2;
    this.z2 = b2 * x - a2 * y;
    return y;
  }
}

function runBiquadForward(src: ArrayLike<number>, c: BiquadCoeffs): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  // Seed DC steady-state to avoid edge step transients
  let z1 = 0;
  let z2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < n; i++) {
    const x = src[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    out[i] = y;
  }
  return out;
}

function filtfiltBiquad(src: ArrayLike<number>, c: BiquadCoeffs): Float64Array {
  const n = src.length;
  if (n < 6) {
    const copy = new Float64Array(n);
    for (let i = 0; i < n; i++) copy[i] = src[i];
    return copy;
  }
  // Odd-symmetric reflection padding (Gustafsson-style boundary reflection) removes edge ringing
  const pad = Math.min(n - 1, 24);
  const extLen = n + 2 * pad;
  const ext = new Float64Array(extLen);
  const first = src[0];
  const last = src[n - 1];
  for (let i = 0; i < pad; i++) {
    ext[pad - 1 - i] = 2 * first - src[i + 1];
    ext[pad + n + i] = 2 * last - src[n - 2 - i];
  }
  for (let i = 0; i < n; i++) ext[pad + i] = src[i];

  const fwd = runBiquadForward(ext, c);
  const rev = new Float64Array(extLen);
  for (let i = 0; i < extLen; i++) rev[i] = fwd[extLen - 1 - i];
  const bwd = runBiquadForward(rev, c);

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = bwd[extLen - 1 - (pad + i)];
  return out;
}

/**
 * Zero-phase forward-backward 2nd-order Butterworth bandpass filter.
 * Preserves exact MC / AO / AC timing with zero filter group delay while
 * rejecting DC gravity tilt, respiratory baseline drift, and HF sensor noise.
 */
export function zeroPhaseBandpass(
  src: ArrayLike<number>,
  fsHz: number,
  loHz = 5,
  hiHz = 45
): Float32Array {
  const n = src.length;
  const out = new Float32Array(n);
  if (n === 0 || !(fsHz > 4)) return out;

  // Remove sample mean first for clean numerical conditioning
  let mean = 0;
  for (let i = 0; i < n; i++) mean += src[i];
  mean /= n;
  const centered = new Float64Array(n);
  for (let i = 0; i < n; i++) centered[i] = src[i] - mean;

  if (n < 12) {
    for (let i = 0; i < n; i++) out[i] = centered[i];
    return out;
  }

  const effLo = clamp(loHz, 0.5, fsHz * 0.35);
  const effHi = clamp(hiHz, effLo + 2, fsHz * 0.45);

  const hp = filtfiltBiquad(centered, designHighpass(effLo, fsHz));
  const bp = effHi < fsHz * 0.44 ? filtfiltBiquad(hp, designLowpass(effHi, fsHz)) : hp;
  for (let i = 0; i < n; i++) out[i] = bp[i];
  return out;
}

// ---------------------------------------------------------------------------
// Physiological Fiducial Detection & Ensemble Consistency
// ---------------------------------------------------------------------------

/**
 * Computes physiological Weissler-centered HR-adaptive search window [loMs, hiMs]
 * for Aortic Closure (AC) relative to Aortic Opening (AO = 0 ms).
 * Weissler regression: LVET ≈ 413 - 1.7 * HR (ms).
 */
export function computeWeisslerLvetWindow(
  bpm: number | null,
  rrMs?: number | null
): { loMs: number; hiMs: number; expectedMs: number } {
  const effBpm =
    bpm !== null && Number.isFinite(bpm) && bpm >= 35 && bpm <= 200
      ? bpm
      : rrMs && Number.isFinite(rrMs) && rrMs > 300 && rrMs < 2000
        ? 60000 / rrMs
        : 70;
  const effRr = rrMs && Number.isFinite(rrMs) && rrMs > 300 ? rrMs : 60000 / effBpm;
  const expectedMs = clamp(413 - 1.7 * effBpm, 155, 385);
  const loMs = Math.round(clamp(expectedMs - 95, 130, 290));
  const rawHi = Math.min(440, effRr * 0.72, expectedMs + 105);
  const hiMs = Math.round(Math.max(loMs + 70, rawHi));
  return { loMs, hiMs, expectedMs: Math.round(expectedMs) };
}

/**
 * Computes mean leave-one-out beat-to-ensemble Pearson correlation consistency (0..100).
 * Each trace is correlated against the mean of the other traces so pure noise averages ~0%.
 */
export function computeEnsembleConsistency(
  traces: readonly Float32Array[],
  mean: Float32Array
): number {
  const n = mean.length;
  const valid = traces.filter(tr => tr.length === n);
  const count = valid.length;
  if (count < 2 || n < 4) return 0;
  const sum = new Float64Array(n);
  for (let t = 0; t < count; t++) {
    const tr = valid[t];
    for (let k = 0; k < n; k++) sum[k] += tr[k];
  }
  let sumR = 0;
  for (let t = 0; t < count; t++) {
    const tr = valid[t];
    let tm = 0;
    let lm = 0;
    for (let k = 0; k < n; k++) {
      tm += tr[k];
      lm += (sum[k] - tr[k]) / (count - 1);
    }
    tm /= n;
    lm /= n;
    let num = 0;
    let da = 0;
    let db = 0;
    for (let k = 0; k < n; k++) {
      const a = tr[k] - tm;
      const b = (sum[k] - tr[k]) / (count - 1) - lm;
      num += a * b;
      da += a * a;
      db += b * b;
    }
    sumR += da > 1e-18 && db > 1e-18 ? num / Math.sqrt(da * db) : 0;
  }
  return Math.round(100 * clamp01(sumR / count));
}

export interface FiducialResult {
  markers: SeismicMarkers;
  ivctMs: number | null;
  lvetMs: number | null;
  pepMs: number | null;
  pepLvetRatio: number | null;
}

/** What the beats behind an ensemble say about it. */
export interface ScgEvidence {
  standardError: Float32Array;
  /** Beats were lined up on their own strongest vibration instead of on the ECG. */
  selfAligned: boolean;
  /** The valves marked in the average before this one. */
  before?: SeismicMarkers;
}

/** A marker that moves no further than this from one average to the next is still the same valve. */
const SAME_VALVE_MS = 10;

/** Self-aligned beats always agree at the alignment point, so proof has to repeat further away. */
const ALIGNMENT_EDGE_MS = 60;

/**
 * Pure HR-adaptive MC / AO / AC fiducial extractor on an AO-aligned SCG ensemble.
 *
 * With `evidence` a marker is placed only where the averaged beat clearly stands out from noise.
 */
export function detectScgFiducials(
  ensemble: Float32Array,
  bpm: number | null,
  mode: ScgDetectionMode,
  ecgMeasuredPepMs: number | null,
  evidence: ScgEvidence | null = null
): FiducialResult {
  const empty: FiducialResult = {
    markers: { mc: null, ao: null, ac: null },
    ivctMs: null,
    lvetMs: null,
    pepMs: null,
    pepLvetRatio: null
  };
  if (ensemble.length !== SEISMIC_ENS_POINTS) return empty;

  const idx = (ms: number) => Math.round((ms + SEISMIC_ENS_PRE_MS) / SEISMIC_ENS_STEP_MS);
  const height = (i: number) => (i >= 0 ? Math.abs(ensemble[i]) : 0);
  const clear = (i: number, was: number | null | undefined = null) => {
    if (evidence === null) return true;
    const sameValve = typeof was === 'number' && Math.abs(i - was) * SEISMIC_ENS_STEP_MS <= SAME_VALVE_MS;
    return standsOut(ensemble, evidence.standardError, i, sameValve ? BEAT_STAYS_SE : BEAT_STANDS_OUT_SE);
  };

  // Each valve is timed at its outward (+a_DV) peak whenever that has 60% of the largest deflection. Both the
  // same way: the closing burst has a trough of nearly its size 15 ms earlier, and noise must not pick between them.
  const ao = largestDeflection(ensemble, idx(-35), idx(35), 0.6);
  if (ao < 0 || height(ao) <= 1e-9 || !clear(ao, evidence?.before?.ao)) return empty;

  const aoFrac = ao + parabolicOffset(ensemble, ao);
  const aoMs = aoFrac * SEISMIC_ENS_STEP_MS - SEISMIC_ENS_PRE_MS;

  if (evidence?.selfAligned) {
    let repeats = false;
    for (let k = 0; k < SEISMIC_ENS_POINTS && !repeats; k++) {
      const awayMs = Math.abs(k * SEISMIC_ENS_STEP_MS - SEISMIC_ENS_PRE_MS - aoMs);
      repeats = awayMs > ALIGNMENT_EDGE_MS && clear(k);
    }
    if (!repeats) return empty;
  }

  const lvetWin = computeWeisslerLvetWindow(bpm);
  // The mitral valve closes with a tap of its own. The largest deflection of the window is often its edge, on the
  // flank of the opening burst, and would read the same 20 ms on every heart.
  const mc = outwardTop(ensemble, idx(aoMs - 85), idx(aoMs - 20));
  const ac = largestDeflection(ensemble, idx(aoMs + lvetWin.loMs), idx(aoMs + lvetWin.hiMs), 0.6);

  const markers: SeismicMarkers = {
    ao,
    mc: height(mc) > height(ao) * 0.14 && clear(mc, evidence?.before?.mc) ? mc : null,
    ac: height(ac) > height(ao) * 0.12 && clear(ac, evidence?.before?.ac) ? ac : null
  };

  const mcFrac = markers.mc !== null ? markers.mc + parabolicOffset(ensemble, markers.mc) : null;
  const acFrac = markers.ac !== null ? markers.ac + parabolicOffset(ensemble, markers.ac) : null;
  const ivctMs = mcFrac !== null ? Math.round((aoFrac - mcFrac) * SEISMIC_ENS_STEP_MS) : null;
  const lvetMs = acFrac !== null ? Math.round((acFrac - aoFrac) * SEISMIC_ENS_STEP_MS) : null;

  let pepMs: number | null = null;
  if (mode === 'ECG_GATED') {
    pepMs =
      ecgMeasuredPepMs !== null && Number.isFinite(ecgMeasuredPepMs) && ecgMeasuredPepMs >= 30 && ecgMeasuredPepMs <= 210
        ? Math.round(ecgMeasuredPepMs)
        : null;
  } else {
    pepMs = ivctMs !== null ? Math.round(ivctMs + SEISMIC_MODEL_EMD_MS) : null;
  }

  // The norm of this ratio counts from the start of the QRS; with the ECG `pepMs` runs from the R peak
  const fromQrsStartMs = pepMs !== null && mode === 'ECG_GATED' ? pepMs + TYPICAL_QRS_LEAD_MS : pepMs;
  const pepLvetRatio =
    fromQrsStartMs !== null && lvetMs !== null && lvetMs > 120
      ? Number((fromQrsStartMs / lvetMs).toFixed(3))
      : null;

  return { markers, ivctMs, lvetMs, pepMs, pepLvetRatio };
}

// ---------------------------------------------------------------------------
// Provenance, Operational State & Hardware-Only Persistence Guards
// ---------------------------------------------------------------------------

export function resolveSeismicProvenance(input: SeismicProvenanceInput): SeismicProvenance {
  const staleMs = input.staleMs ?? SEISMIC_SIGNAL_STALE_MS;
  const artRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? clamp01(input.artifactRate)
      : 0;
  const isSqiGated = Boolean(input.epochRejected) || artRate > SEISMIC_ARTIFACT_GATE;
  const isStale =
    input.hasAccData &&
    input.lastSampleWallMs > 0 &&
    input.nowWallMs - input.lastSampleWallMs > staleMs;

  let sourceMode: SeismicSourceMode;
  if (input.isSimulating === true) {
    sourceMode = 'DEMO_SIMULATOR';
  } else if (input.isConnected === true && input.isSimulating === false) {
    sourceMode = input.hasAccData || input.isAccActive ? 'LIVE_POLAR_H10_ACC' : 'DISCONNECTED';
  } else if (input.isConnected === false) {
    sourceMode = 'DISCONNECTED';
  } else {
    sourceMode = input.hasAccData ? 'UNVERIFIED_ACC' : 'DISCONNECTED';
  }

  const isVerifiedHardware =
    sourceMode === 'LIVE_POLAR_H10_ACC' &&
    input.isConnected === true &&
    input.isSimulating === false;

  const canPersistRecords =
    isVerifiedHardware && input.hasAccData && !isStale && !isSqiGated;

  return {
    sourceMode,
    isSqiGated,
    isStale,
    artifactPct: Math.round(artRate * 100),
    canPersistRecords,
    accProvenance: isVerifiedHardware ? 'MEASURED' : 'MODEL',
    ecgGatedPepProvenance: isVerifiedHardware ? 'MEASURED' : 'MODEL',
    templatePepProvenance: 'MODEL',
    fiducialProvenance: 'MODEL'
  };
}

export function evaluateSeismicState(
  raw: SeismicRawSnapshot,
  provenance: SeismicProvenance
): SeismicEvaluation {
  const baseQuality = raw.hasData ? Math.round(raw.stillness * 0.5 + raw.consistency * 0.5) : 0;
  const warmupProgress = raw.hasData
    ? clamp01(Math.min(raw.beats / SEISMIC_MIN_WARMUP_BEATS, raw.spanSec / 3.5))
    : 0;

  if (!raw.hasData || provenance.sourceMode === 'DISCONNECTED') {
    return {
      snapshot: raw,
      provenance,
      opState: 'DISCONNECTED',
      quality: 0,
      warmupProgress: 0,
      fiducialsValid: false,
      streakEligible: false,
      canPersistNow: false
    };
  }

  if (provenance.isStale) {
    return {
      snapshot: raw,
      provenance,
      opState: 'STALE',
      quality: 0,
      warmupProgress,
      fiducialsValid: false,
      streakEligible: false,
      canPersistNow: false
    };
  }

  if (provenance.isSqiGated) {
    const gatedSnap: SeismicRawSnapshot = {
      ...raw,
      markers: { mc: null, ao: null, ac: null },
      ivctMs: null,
      lvetMs: null,
      pepMs: null,
      pepLvetRatio: null
    };
    return {
      snapshot: gatedSnap,
      provenance,
      opState: 'SQI_GATED',
      quality: Math.min(baseQuality, 35),
      warmupProgress,
      fiducialsValid: false,
      streakEligible: false,
      canPersistNow: false
    };
  }

  if (raw.stillness < SEISMIC_STILLNESS_GATE) {
    const motionSnap: SeismicRawSnapshot = {
      ...raw,
      markers: { mc: null, ao: null, ac: null },
      ivctMs: null,
      lvetMs: null,
      pepMs: null,
      pepLvetRatio: null
    };
    return {
      snapshot: motionSnap,
      provenance,
      opState: 'MOTION_ARTIFACT',
      quality: baseQuality,
      warmupProgress,
      fiducialsValid: false,
      streakEligible: false,
      canPersistNow: false
    };
  }

  if (!raw.bandSupported) {
    return {
      snapshot: raw,
      provenance,
      opState: 'LOW_RATE',
      quality: baseQuality,
      warmupProgress,
      fiducialsValid: Boolean(raw.ensemble && raw.beats >= SEISMIC_MIN_WARMUP_BEATS && raw.markers.ao !== null),
      streakEligible: false,
      canPersistNow: false
    };
  }

  if (!raw.ensemble || raw.beats < SEISMIC_MIN_WARMUP_BEATS || !raw.valveReady) {
    return {
      snapshot: raw,
      provenance,
      opState: 'WARMUP',
      quality: baseQuality,
      warmupProgress,
      fiducialsValid: false,
      streakEligible: false,
      canPersistNow: false
    };
  }

  if (raw.markers.ao === null) {
    return {
      snapshot: raw,
      provenance,
      opState: 'NO_CLEAR_BEAT',
      quality: Math.min(baseQuality, 35),
      warmupProgress: 1,
      fiducialsValid: false,
      streakEligible: false,
      canPersistNow: false
    };
  }

  const isCrisp = raw.valveIndex >= 0.45 && raw.consistency >= 60;
  const opState: SeismicOperationalState = isCrisp ? 'CRISP_VALVES' : 'TRACKING';
  const streakEligible = raw.stillness >= SEISMIC_STILLNESS_GATE && raw.consistency >= 50 && raw.bandSupported;
  const canPersistNow = provenance.canPersistRecords && streakEligible;

  return {
    snapshot: raw,
    provenance,
    opState,
    quality: baseQuality,
    warmupProgress: 1,
    fiducialsValid: true,
    streakEligible,
    canPersistNow
  };
}

// ---------------------------------------------------------------------------
// Stateful SeismicAnalyzer (Real-Time Live Trace + STFT + Ensemble Engine)
// ---------------------------------------------------------------------------

/** The straight line through `m` samples from `from` on: the level, and the slow tilt of a breath or a lean. */
function straightLine(axis: ArrayLike<number>, from: number, m: number): { level: number; slope: number } {
  const mid = (m - 1) / 2;
  let sum = 0;
  let lean = 0;
  for (let i = 0; i < m; i++) {
    sum += axis[from + i];
    lean += (i - mid) * axis[from + i];
  }
  return { level: sum / m, slope: m > 1 ? (12 * lean) / (m * (m * m - 1)) : 0 };
}

/** Mean square of what moves in `m` samples besides that line. */
function motionPower(axis: ArrayLike<number>, from: number, m: number): number {
  const { level, slope } = straightLine(axis, from, m);
  const mid = (m - 1) / 2;
  let ss = 0;
  for (let i = 0; i < m; i++) {
    const d = axis[from + i] - level - slope * (i - mid);
    ss += d * d;
  }
  return ss / m;
}

/** 100 for a still chest, 0 for one that does nothing but move, in even steps of loudness between. */
function stillnessOf(rmsG: number, restG = STILL_CHEST_G): number {
  const louder = Math.log(Math.max(rmsG, 1e-5) / restG) / Math.log(MOVING_CHEST_G / restG);
  return Math.round(100 * clamp01(1 - louder));
}

/** The beats that agree with the rest: a cough or a bump in one of them stays out of the average. */
function agreeingBeats(traces: readonly Float32Array[]): boolean[] {
  if (traces.length < ODD_BEAT_MIN_BEATS) return traces.map(() => true);
  const points = traces[0].length;
  const usual = new Float32Array(points);
  const column = new Float32Array(traces.length);
  for (let k = 0; k < points; k++) {
    for (let i = 0; i < traces.length; i++) column[i] = traces[i][k];
    column.sort();
    usual[k] = column[column.length >> 1];
  }
  const errors = traces.map(tr => tr.reduce((sum, v, k) => sum + (v - usual[k]) ** 2, 0));
  const typical = [...errors].sort((a, b) => a - b)[errors.length >> 1];
  return errors.map(e => e <= ODD_BEAT_POWER * typical);
}

function firstAtOrAfter(times: readonly number[], at: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** What a movement right at the stillness gate (62 mG) adds up to in one column of the spectrum: a Hann window keeps 3/8. */
const MOVING_COLUMN_POWER =
  0.375 * (STILL_CHEST_G * (MOVING_CHEST_G / STILL_CHEST_G) ** (1 - SEISMIC_STILLNESS_GATE / 100)) ** 2;

/** Which axes a sum of products belongs to: xx, xy, xz, yy, yz, zz. */
const AXIS_PAIRS = 6;

/** Power along the direction `x, y, z`, from the six sums that start at `from`. */
function powerAlong(pairs: Float64Array, from: number, [x, y, z]: readonly [number, number, number]): number {
  return (
    x * x * pairs[from] +
    y * y * pairs[from + 3] +
    z * z * pairs[from + 5] +
    2 * (x * y * pairs[from + 1] + x * z * pairs[from + 2] + y * z * pairs[from + 4])
  );
}

/** Each axis averaged from 20 to 220 ms after the R peaks, when the valves open and the chest is pushed. */
function averageAxesOverBeats(
  t: ArrayLike<number>,
  axes: readonly [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>],
  rPeaksMs: readonly number[],
  fs: number
): [Float32Array, Float32Array, Float32Array] | null {
  const points = Math.max(4, Math.round(0.2 * fs));
  const out: [Float32Array, Float32Array, Float32Array] = [
    new Float32Array(points),
    new Float32Array(points),
    new Float32Array(points)
  ];
  let beats = 0;
  let i = 0;
  for (const r of rPeaksMs.slice(-MAX_ENSEMBLE_BEATS)) {
    if (!(r + 20 >= t[0])) continue;
    while (i < t.length && t[i] < r + 20) i++;
    if (i + points > t.length) break;
    for (let a = 0; a < 3; a++) for (let k = 0; k < points; k++) out[a][k] += axes[a][i + k];
    beats++;
  }
  return beats >= SEISMIC_MIN_WARMUP_BEATS ? out : null;
}

export class SeismicAnalyzer {
  private t: number[] = [];
  private ax: number[] = [];
  private ay: number[] = [];
  private az: number[] = [];
  private dvVec: [number, number, number] = [0, 0, 1];
  private restLooks: number[] = [];
  private lastRestLookMs = -Infinity;
  /** How much this chest moves at rest, in G. */
  private restG = STILL_CHEST_G;
  private gravX = 0;
  private gravY = 0;
  private gravZ = 1;
  private gravPrimed = false;
  private hwToHostOffset: number | null = null;
  /** Real-time causal bandpassed precordial dorsoventral SCG in mG (for 60 fps live SCG trace) */
  private liveHpMg: number[] = [];
  /** Real-time 15-45 Hz valve-band amplitude envelope in mG */
  private liveValveEnvMg: number[] = [];
  /** Recent detected AO beat timestamps in stream ms */
  private aoTimesMs: number[] = [];
  /** Absolute sample index of z[0] */
  private base = 0;
  private lastT = -Infinity;
  private lastRawT = -Infinity;
  private lastHwT = -Infinity;

  fs = 0;
  winN = 64;
  fftN = 128;
  private nextWinStart = 0;

  // Causal filters for live 60 fps trace
  private filterFs = 0;
  private dcEstimate = 0;
  private dcPrimed = false;
  private liveHpFilter: CausalBiquad | null = null;
  private liveLpFilter: CausalBiquad | null = null;
  private valveHpFilter: CausalBiquad | null = null;
  private valveLpFilter: CausalBiquad | null = null;
  private valveEnvState = 0;

  // Spectrogram column ring (oldest -> newest)
  readonly cols: Float32Array[] = Array.from(
    { length: SEISMIC_HISTORY_COLS },
    () => new Float32Array(SEISMIC_MAX_BINS)
  );
  colCount = 0;
  colHead = 0;
  colBins = 64;
  colSeq = 0;
  lastColumnStreamMs = 0;

  /** Spectrum of each axis in the column at hand. */
  private re = [new Float64Array(128), new Float64Array(128), new Float64Array(128)];
  private im = [new Float64Array(128), new Float64Array(128), new Float64Array(128)];
  private hann = new Float64Array(64);
  private prevCol = new Float32Array(SEISMIC_MAX_BINS);
  private topLog = -Infinity;
  private floorLog = Infinity;

  /**
   * The valve band and the slow band of each column, in the ring of `cols`, as sums over the pairs of
   * axes. Read along the direction of the heartbeat known now: columns from before it was known count
   * the same as the new ones, instead of holding the number down until they are gone.
   */
  private readonly valvePairs = new Float64Array(SEISMIC_HISTORY_COLS * AXIS_PAIRS);
  private readonly slowPairs = new Float64Array(SEISMIC_HISTORY_COLS * AXIS_PAIRS);
  private valveCols = 0;
  private latestPsdFreqs = new Float32Array(0);
  private latestPsdNorm = new Float32Array(0);

  snapshot: SeismicRawSnapshot = emptySeismicSnapshot();

  reset(): void {
    this.t = [];
    this.restLooks = [];
    this.lastRestLookMs = -Infinity;
    this.restG = STILL_CHEST_G;
    this.ax = [];
    this.ay = [];
    this.az = [];
    this.dvVec = [0, 0, 1];
    this.gravX = 0;
    this.gravY = 0;
    this.gravZ = 1;
    this.gravPrimed = false;
    this.hwToHostOffset = null;
    this.liveHpMg = [];
    this.liveValveEnvMg = [];
    this.aoTimesMs = [];
    this.base = 0;
    this.lastT = -Infinity;
    this.lastRawT = -Infinity;
    this.lastHwT = -Infinity;
    this.fs = 0;
    this.winN = 64;
    this.fftN = 128;
    this.nextWinStart = 0;
    this.filterFs = 0;
    this.dcEstimate = 0;
    this.dcPrimed = false;
    this.liveHpFilter = null;
    this.liveLpFilter = null;
    this.valveHpFilter = null;
    this.valveLpFilter = null;
    this.valveEnvState = 0;
    this.colCount = 0;
    this.colHead = 0;
    this.colBins = 64;
    this.colSeq += 1;
    this.lastColumnStreamMs = 0;
    this.topLog = -Infinity;
    this.floorLog = Infinity;
    this.prevCol.fill(0);
    for (let i = 0; i < SEISMIC_HISTORY_COLS; i++) this.cols[i].fill(0);
    this.valveCols = 0;
    this.latestPsdFreqs = new Float32Array(0);
    this.latestPsdNorm = new Float32Array(0);
    this.snapshot = emptySeismicSnapshot();
  }

  private ensureLiveFilters(fsHz: number): void {
    const safeFs = fsHz > 15 ? fsHz : 200;
    if (this.filterFs > 0 && Math.abs(safeFs - this.filterFs) / this.filterFs < 0.12 && this.liveHpFilter) {
      return;
    }
    this.filterFs = safeFs;
    const hpCut = safeFs >= 80 ? 5 : 2.5;
    const lpCut = Math.min(45, safeFs * 0.43);
    this.liveHpFilter = new CausalBiquad(designHighpass(hpCut, safeFs));
    this.liveLpFilter = new CausalBiquad(designLowpass(lpCut, safeFs));

    const vLo = Math.min(SEISMIC_VALVE_LO_HZ, safeFs * 0.32);
    const vHi = Math.min(SEISMIC_VALVE_HI_HZ, safeFs * 0.44);
    this.valveHpFilter = new CausalBiquad(designHighpass(vLo, safeFs));
    this.valveLpFilter = new CausalBiquad(designLowpass(Math.max(vLo + 2, vHi), safeFs));
    this.valveEnvState = 0;
  }

  private pushLiveSample(tMs: number, xG: number, yG: number, zG: number): void {
    this.ensureLiveFilters(this.fs > 15 ? this.fs : 200);
    if (!this.gravPrimed) {
      this.gravX = xG;
      this.gravY = yG;
      this.gravZ = zG;
      this.gravPrimed = true;
    } else {
      const a = 0.015;
      this.gravX += (xG - this.gravX) * a;
      this.gravY += (yG - this.gravY) * a;
      this.gravZ += (zG - this.gravZ) * a;
    }
    const projG = xG * this.dvVec[0] + yG * this.dvVec[1] + zG * this.dvVec[2];
    if (!this.dcPrimed) {
      this.dcEstimate = projG;
      this.dcPrimed = true;
    } else {
      this.dcEstimate += (projG - this.dcEstimate) * 0.015;
    }
    const zCentered = projG - this.dcEstimate;
    const bp = this.liveLpFilter!.process(this.liveHpFilter!.process(zCentered));
    const vBp = this.valveLpFilter!.process(this.valveHpFilter!.process(zCentered));
    const absV = Math.abs(vBp) * 1000; // mG
    // Fast attack, smooth ~55 ms decay envelope for valve bursts
    const attack = 0.35;
    const release = 0.06;
    this.valveEnvState += (absV - this.valveEnvState) * (absV > this.valveEnvState ? attack : release);

    this.t.push(tMs);
    this.ax.push(xG);
    this.ay.push(yG);
    this.az.push(zG);
    this.liveHpMg.push(bp * 1000);
    this.liveValveEnvMg.push(this.valveEnvState);
    this.lastT = tMs;
  }

  /**
   * Pull new samples from the shared ACC buffer.
   * Handles empty-buffer resets, backward clock jumps (source/preset switches),
   * >2 s stream gaps, and both G and mG units cleanly.
   */
  ingest(buf: readonly AccSample[] | null | undefined): { added: number; wasReset: boolean } {
    if (!buf || buf.length === 0) {
      if (this.t.length > 0 || this.snapshot.hasData) {
        this.reset();
        return { added: 0, wasReset: true };
      }
      return { added: 0, wasReset: false };
    }

    const sampleTime = (s: AccSample): number => {
      if (typeof s.hwT === 'number' && Number.isFinite(s.hwT) && Number.isFinite(s.t)) {
        return alignSharedHwTime(s.hwT, s.t);
      }
      return s.t;
    };

    const newest = buf[buf.length - 1];
    const hasHwClock =
      typeof newest.hwT === 'number' && Number.isFinite(newest.hwT) && this.lastHwT > -Infinity;
    let wasReset = false;

    // Detect backward timestamp jump in native clock space (hwT when present, raw t otherwise)
    if (hasHwClock) {
      if ((newest.hwT as number) < this.lastHwT - 20) {
        this.reset();
        wasReset = true;
      }
    } else if (Number.isFinite(newest.t) && this.lastRawT > -Infinity && newest.t < this.lastRawT - 250) {
      this.reset();
      wasReset = true;
    }

    let first = buf.length;
    if (hasHwClock && !wasReset) {
      while (first > 0 && (buf[first - 1].hwT ?? -Infinity) > this.lastHwT) first--;
    } else {
      while (first > 0 && buf[first - 1].t > this.lastRawT) first--;
    }

    // Check for large forward gap between last ingested sample and incoming batch
    if (first < buf.length && this.t.length > 0) {
      const incoming = buf[first];
      const gap =
        hasHwClock && Number.isFinite(incoming.hwT) && this.lastHwT > -Infinity
          ? (incoming.hwT as number) - this.lastHwT
          : incoming.t - this.lastRawT;
      if (Number.isFinite(gap) && gap > STREAM_GAP_RESET_MS) {
        this.reset();
        wasReset = true;
      }
    }

    // Limit cold-start catchup to last KEEP_MS so huge pre-existing buffers stay fast
    const tailCutoff = Number.isFinite(newest.t) ? newest.t - KEEP_MS : -Infinity;
    if (this.t.length === 0 && first === 0) {
      while (first < buf.length - 1 && buf[first].t < tailCutoff) first++;
    }

    // Pre-estimate sample rate on cold start so causal filters initialize at exact fs
    if (this.fs <= 0 && buf.length - first >= 20) {
      const m = Math.min(buf.length - first, 200);
      const dt = (buf[buf.length - 1].t - buf[buf.length - m].t) / 1000;
      if (dt > 0) {
        const est = (m - 1) / dt;
        if (est >= 10 && est <= 1000) this.fs = est;
      }
    }

    let added = 0;
    for (let i = first; i < buf.length; i++) {
      const s = buf[i];
      const effT = sampleTime(s);
      if (!Number.isFinite(effT) || !Number.isFinite(s.z) || effT <= this.lastT) continue;
      if (Number.isFinite(s.t)) this.lastRawT = s.t;
      if (typeof s.hwT === 'number' && Number.isFinite(s.hwT)) this.lastHwT = s.hwT;
      const sx = Number.isFinite(s.x) ? s.x : 0;
      const sy = Number.isFinite(s.y) ? s.y : 0;
      const mag = Math.sqrt(sx * sx + sy * sy + s.z * s.z);
      const scale = mag > 16 ? 1 / 1000 : 1; // Polar legacy mG vs normalized G
      this.pushLiveSample(effT, sx * scale, sy * scale, s.z * scale);
      added++;
    }

    this.trim();
    this.updateRate();
    return { added, wasReset };
  }

  private trim(): void {
    const n = this.t.length;
    if (n < 2) return;
    const cutoff = this.t[n - 1] - KEEP_MS;
    let k = 0;
    while (k < n && this.t[k] < cutoff) k++;
    if (k > 256) {
      this.t.splice(0, k);
      this.ax.splice(0, k);
      this.ay.splice(0, k);
      this.az.splice(0, k);
      this.liveHpMg.splice(0, k);
      this.liveValveEnvMg.splice(0, k);
      this.base += k;
    }
    if (this.aoTimesMs.length > 0) {
      let a = 0;
      while (a < this.aoTimesMs.length && this.aoTimesMs[a] < cutoff) a++;
      if (a > 0) this.aoTimesMs.splice(0, a);
    }
  }

  private updateRate(): void {
    const n = this.t.length;
    if (n < 20) return;
    const m = Math.min(n, 400);
    const dt = (this.t[n - 1] - this.t[n - m]) / 1000;
    if (dt <= 0) return;
    const est = (m - 1) / dt;
    if (!(est >= 10 && est <= 1000)) return;
    this.fs = this.fs > 0 ? this.fs * 0.9 + est * 0.1 : est;

    const wantWin = this.fs >= 120 ? 64 : 32;
    const wantFft = wantWin * 2; // 2x zero-padding for crisp frequency contours
    if (wantWin !== this.winN || wantFft !== this.fftN) {
      this.winN = wantWin;
      this.fftN = wantFft;
      this.colCount = 0;
      this.colHead = 0;
      this.valveCols = 0;
      this.prevCol.fill(0);
      this.colSeq += 1;
    }
    if (this.hann.length !== this.winN || (this.winN > 2 && this.hann[1] === 0)) {
      this.re = [0, 1, 2].map(() => new Float64Array(this.fftN));
      this.im = [0, 1, 2].map(() => new Float64Array(this.fftN));
      this.hann = Float64Array.from(
        { length: this.winN },
        (_, i) => 0.5 * (1 - Math.cos((2 * Math.PI * i) / (this.winN - 1)))
      );
    }
  }

  /**
   * Advances 75%-overlapping zero-padded Hann STFT columns.
   * Returns number of new spectrogram columns produced.
   */
  updateSpectrogram(gain: number): number {
    const W = this.winN;
    const N = this.fftN;
    const hop = Math.max(4, W >> 2); // 75% overlap -> 80 ms hop at 200 Hz
    const end = this.base + this.az.length;
    if (this.fs <= 0 || this.az.length < W) return 0;
    if (this.nextWinStart < this.base) {
      this.nextWinStart = Math.max(this.base, end - W * 4);
    }
    const bins = N >> 1;
    this.colBins = bins;
    const nyq = this.fs / 2;
    const hzPerBin = nyq / bins;
    const { re, im, hann } = this;
    const axes = [this.ax, this.ay, this.az];
    const [dirX, dirY, dirZ] = this.dvVec;

    let addedCols = 0;
    let guard = 0;
    while (this.nextWinStart + W <= end && guard++ < 96) {
      const off = this.nextWinStart - this.base;
      // Each axis on its own, so that turning towards the heartbeat (which also turns gravity) is not a
      // push. Without its slow tilt either: a breath is not movement.
      for (let a = 0; a < 3; a++) {
        const { level, slope } = straightLine(axes[a], off, W);
        for (let i = 0; i < W; i++) re[a][i] = (axes[a][off + i] - level - slope * (i - (W - 1) / 2)) * hann[i];
        re[a].fill(0, W, N);
        im[a].fill(0);
        fftRadix2(re[a], im[a]);
      }

      const col = this.cols[this.colHead];
      const at = this.colHead * AXIS_PAIRS;
      this.valvePairs.fill(0, at, at + AXIS_PAIRS);
      this.slowPairs.fill(0, at, at + AXIS_PAIRS);
      let colMax = -Infinity;
      let colMin = Infinity;

      for (let k = 0; k < bins; k++) {
        const f = k * hzPerBin;
        const inValveBand = f >= SEISMIC_VALVE_LO_HZ && f <= SEISMIC_VALVE_HI_HZ;
        const inSlowBand = f >= SEISMIC_FLOOR_LO_HZ && f <= SEISMIC_FLOOR_HI_HZ;
        if (inValveBand || inSlowBand) {
          const pairs = inValveBand ? this.valvePairs : this.slowPairs;
          for (let a = 0, pair = at; a < 3; a++) {
            for (let b = a; b < 3; b++, pair++) pairs[pair] += (re[a][k] * re[b][k] + im[a][k] * im[b][k]) / (W * W);
          }
        }
        const real = dirX * re[0][k] + dirY * re[1][k] + dirZ * re[2][k];
        const imaginary = dirX * im[0][k] + dirY * im[1][k] + dirZ * im[2][k];
        const lp = Math.log10((real * real + imaginary * imaginary) / (W * W) + 1e-14);
        col[k] = lp;
        if (k > 0) {
          if (lp > colMax) colMax = lp;
          if (lp < colMin) colMin = lp;
        }
      }

      if (!Number.isFinite(this.topLog)) {
        this.topLog = colMax;
        this.floorLog = colMin;
      } else {
        this.topLog += (colMax - this.topLog) * (colMax > this.topLog ? 0.08 : 0.012);
        this.floorLog += (colMin - this.floorLog) * 0.02;
      }

      const span = Math.max(1.5, this.topLog - this.floorLog);
      const gainLift = Math.log10(Math.max(1, gain)) * 0.95;

      for (let k = 0; k < bins; k++) {
        const v = clamp01((col[k] - this.floorLog + gainLift) / span);
        const sm = this.prevCol[k] * 0.42 + v * 0.58;
        col[k] = sm;
        this.prevCol[k] = sm;
      }
      for (let k = bins; k < SEISMIC_MAX_BINS; k++) col[k] = 0;

      if (this.fs >= SEISMIC_MIN_ACC_FS_HZ) this.valveCols = Math.min(this.valveCols + 1, SEISMIC_HISTORY_COLS);

      this.colHead = (this.colHead + 1) % SEISMIC_HISTORY_COLS;
      if (this.colCount < SEISMIC_HISTORY_COLS) this.colCount++;
      this.lastColumnStreamMs = this.t[Math.min(this.t.length - 1, off + W - 1)] ?? this.lastT;
      this.nextWinStart += hop;
      this.colSeq += 1;
      addedCols++;
    }

    if (addedCols > 0 && this.colCount > 0) {
      const freqs = new Float32Array(bins);
      const norm = new Float32Array(bins);
      const lastCol = this.cols[(this.colHead - 1 + SEISMIC_HISTORY_COLS) % SEISMIC_HISTORY_COLS];
      for (let k = 0; k < bins; k++) {
        freqs[k] = k * hzPerBin;
        norm[k] = lastCol[k];
      }
      this.latestPsdFreqs = freqs;
      this.latestPsdNorm = norm;
    }

    return addedCols;
  }

  /**
   * Share of the chest's movement that lies in the valve band, 0 to 1. Both bands are averaged over
   * several beats and a breath before they are divided, so a steady heart keeps one number. In the
   * valve band only what rises above its usual level counts: taps come and go with the beat, the
   * hiss of the sensor is always there. Moments of real movement are left out.
   */
  private valveShare(): number {
    const hopSec = Math.max(4, this.winN >> 2) / this.fs;
    const cols = Math.min(this.valveCols, Math.round(SHARPNESS_SPAN_SEC / hopSec));
    const all: { valve: number; slow: number }[] = [];
    for (let i = 1; i <= cols; i++) {
      const at = ((this.colHead - i + SEISMIC_HISTORY_COLS) % SEISMIC_HISTORY_COLS) * AXIS_PAIRS;
      all.push({ valve: powerAlong(this.valvePairs, at, this.dvVec), slow: powerAlong(this.slowPairs, at, this.dvVec) });
    }
    const quiet = all.filter(column => column.slow < MOVING_COLUMN_POWER);
    const used = quiet.length >= cols / 4 ? quiet : all;

    const hiss = used.map(column => column.valve).sort((p, q) => p - q)[used.length >> 1] ?? 0;
    let taps = 0;
    let slow = 0;
    for (const column of used) {
      taps += column.valve - hiss;
      slow += column.slow;
    }
    return taps + slow > 1e-18 ? clamp01(taps / (taps + slow)) : 0;
  }

  /**
   * How much the chest moves, in G: the usual second of the last few, without the slow tilt of the
   * breath. A real movement counts from the second it happens, and a short one is over a second later.
   */
  private chestMotionG(axes: readonly (readonly number[])[]): number {
    const n = this.az.length;
    const m = Math.min(n, Math.max(10, Math.round(this.fs)));
    const hop = Math.max(1, m >> 1);
    const seconds: number[] = [];
    for (let end = n; end >= m && n - end <= (STILLNESS_SPAN_SEC - 1) * this.fs; end -= hop) {
      let power = 0;
      for (const axis of axes) power += motionPower(axis, end - m, m);
      seconds.push(power);
    }
    const latest = Math.sqrt(seconds[0]);
    if (stillnessOf(latest, this.restG) < SEISMIC_STILLNESS_GATE) return latest;
    seconds.sort((a, b) => a - b);
    return Math.sqrt(seconds[seconds.length >> 1]);
  }

  /** The chest was still through this stretch: one beat taken while moving would swamp the average for half a minute. */
  private wasStill(fromMs: number, toMs: number, axes: readonly (readonly number[])[]): boolean {
    let from = firstAtOrAfter(this.t, fromMs);
    const to = firstAtOrAfter(this.t, toMs);
    if (to - from < 8) from = Math.max(0, to - 8);
    let power = 0;
    for (const axis of axes) power += motionPower(axis, from, to - from);
    return stillnessOf(Math.sqrt(power), this.restG) >= SEISMIC_STILLNESS_GATE;
  }

  /** Learns the resting level from the quietest fifth of the last minute's looks. */
  private learnRest(rmsG: number): void {
    if (this.lastT - this.lastRestLookMs < 450) return;
    this.lastRestLookMs = this.lastT;
    this.restLooks.push(rmsG);
    if (this.restLooks.length > REST_LOOKS_KEPT) this.restLooks.shift();
    if (this.restLooks.length < REST_LOOKS_MIN) return;
    const sorted = [...this.restLooks].sort((a, b) => a - b);
    this.restG = Math.min(STILL_CHEST_MAX_G, Math.max(STILL_CHEST_G, 1.15 * sorted[Math.floor(sorted.length * 0.2)]));
  }

  /**
   * Movement over the last 0.4 s, in mG: what a listener hears as noise the moment it happens. On the scale of
   * a chest that rests at 12 mG, so the same number means the same restlessness for everyone.
   */
  motionNowMg(): number {
    const m = Math.round(this.fs * 0.4);
    if (m < 8 || this.az.length < m) return 0;
    let power = 0;
    for (const axis of [this.ax, this.ay, this.az]) power += motionPower(axis, axis.length - m, m);
    return (Math.sqrt(power) * 1000 * STILL_CHEST_G) / this.restG;
  }

  /** Iterate spectrogram columns oldest -> newest. */
  forEachColumn(fn: (col: Float32Array, slot: number) => void): void {
    const start = (this.colHead - this.colCount + SEISMIC_HISTORY_COLS) % SEISMIC_HISTORY_COLS;
    const offset = SEISMIC_HISTORY_COLS - this.colCount;
    for (let i = 0; i < this.colCount; i++) {
      fn(this.cols[(start + i) % SEISMIC_HISTORY_COLS], offset + i);
    }
  }

  /** Latest ACC sample timestamp in stream ms (0 when empty). */
  getLatestStreamMs(): number {
    return this.t.length > 0 ? this.t[this.t.length - 1] : 0;
  }

  /** Earliest ACC sample timestamp in stream ms (0 when empty). */
  getEarliestStreamMs(): number {
    return this.t.length > 0 ? this.t[0] : 0;
  }

  /** Returns recent detected AO timestamps within [tStartMs, tEndMs] for live trace markers. */
  getAoMarkersInRange(tStartMs: number, tEndMs: number): number[] {
    if (this.aoTimesMs.length === 0) return [];
    const out: number[] = [];
    for (let i = 0; i < this.aoTimesMs.length; i++) {
      const at = this.aoTimesMs[i];
      if (at >= tStartMs && at <= tEndMs) out.push(at);
    }
    return out;
  }

  /**
   * Fills pre-allocated screen-space arrays for the 60 fps live SCG waveform &
   * valve-band envelope conveyor ending at `rightEdgeStreamMs` over `windowSec`.
   * Zero allocations; uses monotone cubic interpolation for smooth real-data scrolling.
   */
  fillLiveWindow(
    rightEdgeStreamMs: number,
    windowSec: number,
    outScgMg: Float32Array,
    outEnvMg: Float32Array
  ): { validStart: number; maxAbsMg: number; maxEnvMg: number } {
    const cols = outScgMg.length;
    const n = this.t.length;
    if (n < 4 || cols < 2) {
      return { validStart: cols, maxAbsMg: 0, maxEnvMg: 0 };
    }

    const tArr = this.t;
    const hpArr = this.liveHpMg;
    const envArr = this.liveValveEnvMg;
    const tFirst = tArr[0];
    const tLast = tArr[n - 1];
    const leftEdgeMs = rightEdgeStreamMs - windowSec * 1000;
    const stepMs = (windowSec * 1000) / (cols - 1);

    // Binary search for initial cursor near max(leftEdgeMs, tFirst)
    const startSearch = Math.max(leftEdgeMs, tFirst);
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tArr[mid] < startSearch) lo = mid + 1;
      else hi = mid;
    }
    let j = Math.max(0, lo - 1);

    let validStart = cols;
    let maxAbsMg = 0;
    let maxEnvMg = 0;

    for (let k = 0; k < cols; k++) {
      const tk = leftEdgeMs + k * stepMs;
      if (tk < tFirst || tk > tLast) {
        outScgMg[k] = 0;
        outEnvMg[k] = 0;
        continue;
      }
      if (validStart === cols) validStart = k;
      while (j < n - 2 && tArr[j + 1] < tk) j++;
      const ta = tArr[j];
      const tb = tArr[j + 1];
      const frac = tb > ta ? clamp01((tk - ta) / (tb - ta)) : 0;
      const pos = j + frac;
      const scgVal = sampleMonotoneCubic(hpArr, pos);
      const envVal = sampleMonotoneCubic(envArr, pos);
      outScgMg[k] = scgVal;
      outEnvMg[k] = Math.max(0, envVal);
      const av = Math.abs(scgVal);
      if (av > maxAbsMg) maxAbsMg = av;
      if (envVal > maxEnvMg) maxEnvMg = envVal;
    }

    return { validStart, maxAbsMg, maxEnvMg };
  }

  /**
   * Recompute stillness, zero-phase ensemble, fiducials, and optional ECG R-peak
   * gating in one unified pass (~1 Hz). `ecgRPeaksMs` is empty while the ECG runs but has
   * not found a beat yet, and null when there is no ECG.
   */
  updateEnsemble(
    mode: ScgDetectionMode = 'TEMPLATE',
    ecgRPeaksMs: readonly number[] | null = null
  ): SeismicRawSnapshot {
    const prev = this.snapshot;
    const n = this.az.length;
    const fs = this.fs;
    const nyq = fs / 2;
    const bandSupported = fs >= SEISMIC_MIN_ACC_FS_HZ;
    const spanSec = n >= 2 ? Math.max(0, (this.t[n - 1] - this.t[0]) / 1000) : 0;

    const snap: SeismicRawSnapshot = {
      ...emptySeismicSnapshot(),
      fs,
      nyquist: nyq,
      winN: this.winN,
      fftN: this.fftN,
      bandSupported,
      valveReady: bandSupported && this.valveCols >= 3,
      detectionMode: mode,
      livePsdFreqs: this.latestPsdFreqs,
      livePsdNorm: this.latestPsdNorm,
      latestSampleMs: n > 0 ? this.t[n - 1] : 0,
      spanSec,
      version: prev.version + 1
    };

    if (n < 40 || fs <= 10) {
      this.snapshot = snap;
      return snap;
    }
    snap.hasData = true;

    const t = this.t;
    const z = this.az;

    // 1. Chest stillness (all three axes when they are there)
    let hasXyVar = false;
    const x0 = this.ax[0] ?? 0;
    const y0 = this.ay[0] ?? 0;
    for (let i = 1; i < n; i++) {
      if (Math.abs(this.ax[i] - x0) > 1e-6 || Math.abs(this.ay[i] - y0) > 1e-6) {
        hasXyVar = true;
        break;
      }
    }
    const motionAxes = hasXyVar ? [this.ax, this.ay, this.az] : [z];
    const rms = this.chestMotionG(motionAxes);
    snap.motionRmsMg = rms * 1000;
    this.learnRest(rms);
    snap.stillness = stillnessOf(rms, this.restG);

    // 2. Zero-phase bandpass over rolling window (5-45 Hz at >=100 Hz; scaled below Nyquist otherwise)
    // Use dynamic 3D precordial dorsoventral principal axis when 3-axis ACC is active (preserves 1D Z tests identically)
    const hpLo = fs >= 80 ? 5 : 2.5;
    const hpHi = Math.min(45, fs * 0.43);
    let bp: Float32Array;
    if (!hasXyVar) {
      this.dvVec = [0, 0, 1];
      bp = zeroPhaseBandpass(z, fs, hpLo, hpHi);
    } else {
      const bpX = zeroPhaseBandpass(this.ax, fs, hpLo, hpHi);
      const bpY = zeroPhaseBandpass(this.ay, fs, hpLo, hpHi);
      const bpZ = zeroPhaseBandpass(this.az, fs, hpLo, hpHi);
      // The direction to look along is the one the heartbeat pushes in. With the ECG at hand that is
      // read off the averaged beat, so a tremor or a sway on another axis cannot turn it.
      const beatLocked =
        mode === 'ECG_GATED' && ecgRPeaksMs
          ? averageAxesOverBeats(t, [bpX, bpY, bpZ], ecgRPeaksMs.filter(r => this.wasStill(r - 50, r + 750, motionAxes)), fs)
          : null;
      const [dirX, dirY, dirZ] = beatLocked ?? [bpX, bpY, bpZ];
      let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
      // Compared by the step from one sample to the next: a valve is quick, a sway or a tremor is slow
      for (let i = 1; i < dirX.length; i++) {
        const vx = dirX[i] - dirX[i - 1];
        const vy = dirY[i] - dirY[i - 1];
        const vz = dirZ[i] - dirZ[i - 1];
        c00 += vx * vx; c01 += vx * vy; c02 += vx * vz;
        c11 += vy * vy; c12 += vy * vz; c22 += vz * vz;
      }
      const prevDv = this.dvVec;
      let px = prevDv[0], py = prevDv[1], pz = prevDv[2];
      if (Math.hypot(px, py, pz) < 0.5) {
        px = c00 >= c11 && c00 >= c22 ? 1 : 0.25;
        py = c11 > c00 && c11 >= c22 ? 1 : 0.25;
        pz = c22 > c00 && c22 > c11 ? 1 : 0.25;
      }
      for (let it = 0; it < 20; it++) {
        const nx = c00 * px + c01 * py + c02 * pz;
        const ny = c01 * px + c11 * py + c12 * pz;
        const nz = c02 * px + c12 * py + c22 * pz;
        const nm = Math.hypot(nx, ny, nz);
        if (nm < 1e-12) break;
        px = nx / nm; py = ny / nm; pz = nz / nm;
      }
      // Orient outward +a_DV in body-fixed strap coordinates (+Z anterior, continuous near Z=0)
      const refDot =
        Math.abs(pz) >= 0.18 ? pz : px * prevDv[0] + py * prevDv[1] + pz * prevDv[2];
      if (refDot < 0) {
        px = -px; py = -py; pz = -pz;
      }
      if (this.dcPrimed) {
        this.dcEstimate +=
          (px - prevDv[0]) * this.gravX +
          (py - prevDv[1]) * this.gravY +
          (pz - prevDv[2]) * this.gravZ;
      }
      this.dvVec = [px, py, pz];
      bp = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        bp[i] = px * bpX[i] + py * bpY[i] + pz * bpZ[i];
      }
    }
    if (snap.valveReady) snap.valveIndex = this.valveShare();

    // 3. Self-gated AO detection via 40 ms jerk-energy envelope (always computed for live AO markers)
    const env = new Float32Array(n);
    const w = Math.max(2, Math.round(fs * 0.04));
    let es = 0;
    for (let i = 1; i < n; i++) {
      const d = bp[i] - bp[i - 1];
      es += d * d;
      if (i - w >= 1) {
        const d0 = bp[i - w] - bp[i - w - 1];
        es -= d0 * d0;
      }
      env[i] = es / w;
    }

    const sorted = Array.from(env).sort((a, b) => a - b);
    const p98 = sorted[Math.floor(sorted.length * 0.98)] || 0;
    const thr = p98 * 0.28;
    const refrMs = 420;

    const peaks: number[] = [];
    if (thr > 1e-12) {
      for (let i = 1; i < n - 1; i++) {
        const v = env[i];
        if (v < thr || v < env[i - 1] || v < env[i + 1]) continue;
        const last = peaks.length ? peaks[peaks.length - 1] : -1;
        if (last >= 0 && t[i] - t[last] < refrMs) {
          if (v > env[last]) peaks[peaks.length - 1] = i;
        } else {
          peaks.push(i);
        }
      }
    }

    const aoIndices: number[] = [];
    for (let pi = 0; pi < peaks.length; pi++) {
      const p = peaks[pi];
      let bestAbs = p;
      let bv = 0;
      let bestPos = -1;
      let pv = 0;
      for (let j = p; j >= 0 && t[p] - t[j] <= 30; j--) {
        const val = bp[j];
        const av = Math.abs(val);
        if (av > bv) {
          bv = av;
          bestAbs = j;
        }
        if (val > pv) {
          pv = val;
          bestPos = j;
        }
      }
      for (let j = p; j < n && t[j] - t[p] <= 30; j++) {
        const val = bp[j];
        const av = Math.abs(val);
        if (av > bv) {
          bv = av;
          bestAbs = j;
        }
        if (val > pv) {
          pv = val;
          bestPos = j;
        }
      }
      aoIndices.push(bestPos >= 0 && pv >= bv * 0.6 ? bestPos : bestAbs);
    }

    this.aoTimesMs = aoIndices.map(idx => t[idx]);
    snap.latestAoMs = this.aoTimesMs.length > 0 ? this.aoTimesMs[this.aoTimesMs.length - 1] : null;

    // 4. Build ensemble: ECG-Gated R-locked if requested & available, else self-gated Template
    const tStart = t[0];
    const tEnd = t[n - 1];
    let ecgMeasuredPepMs: number | null = null;
    let builtEcgGated = false;
    let ecgBeats = 0;
    let evidence: ScgEvidence | null = null;

    if (mode === 'ECG_GATED' && ecgRPeaksMs) {
      const rPre = 50;
      const rPost = 750;
      const rLen = Math.round((rPre + rPost) / SEISMIC_ENS_STEP_MS) + 1;
      let usableR = ecgRPeaksMs
        .filter(rt => Number.isFinite(rt) && rt - rPre >= tStart && rt + rPost <= tEnd)
        .filter(rt => this.wasStill(rt - rPre, rt + rPost, motionAxes))
        .slice(-MAX_ENSEMBLE_BEATS);
      ecgBeats = usableR.length;

      if (usableR.length >= SEISMIC_MIN_WARMUP_BEATS) {
        let rTraces: Float32Array[] = [];
        for (let ri = 0; ri < usableR.length; ri++) {
          const rt = usableR[ri];
          const tr = new Float32Array(rLen);
          const t0 = rt - rPre;
          let lo = 0;
          let hi = n - 1;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (t[mid] < t0) lo = mid + 1;
            else hi = mid;
          }
          let j = Math.max(0, lo - 1);
          for (let k = 0; k < rLen; k++) {
            const tk = t0 + k * SEISMIC_ENS_STEP_MS;
            while (j < n - 2 && t[j + 1] < tk) j++;
            const ta = t[j];
            const tb = t[j + 1];
            const a = tb > ta ? clamp01((tk - ta) / (tb - ta)) : 0;
            tr[k] = bp[j] * (1 - a) + bp[j + 1] * a;
          }
          rTraces.push(tr);
        }

        const agrees = agreeingBeats(rTraces);
        rTraces = rTraces.filter((_, i) => agrees[i]);
        usableR = usableR.filter((_, i) => agrees[i]);
        ecgBeats = usableR.length;

        const rMean = new Float32Array(rLen);
        for (const tr of rTraces) {
          for (let k = 0; k < rLen; k++) rMean[k] += tr[k];
        }
        for (let k = 0; k < rLen; k++) rMean[k] /= rTraces.length;

        // Locate AO extremum in physiological [R+35 .. R+200 ms] (preferring +a_DV outward peak)
        const aoK = largestDeflection(
          rMean,
          Math.round((35 + rPre) / SEISMIC_ENS_STEP_MS),
          Math.round((200 + rPre) / SEISMIC_ENS_STEP_MS),
          0.6
        );

        if (aoK >= 0 && Math.abs(rMean[aoK]) > 1e-9) {
          ecgMeasuredPepMs = Math.round((aoK + parabolicOffset(rMean, aoK)) * SEISMIC_ENS_STEP_MS - rPre);
          const aoCenterIdx = Math.round(SEISMIC_ENS_PRE_MS / SEISMIC_ENS_STEP_MS);
          const shift = aoK - aoCenterIdx;

          const aoMean = new Float32Array(SEISMIC_ENS_POINTS);
          for (let k = 0; k < SEISMIC_ENS_POINTS; k++) {
            const src = k + shift;
            aoMean[k] = src >= 0 && src < rLen ? rMean[src] : 0;
          }

          const allAoTraces: Float32Array[] = [];
          for (const tr of rTraces) {
            const at = new Float32Array(SEISMIC_ENS_POINTS);
            for (let k = 0; k < SEISMIC_ENS_POINTS; k++) {
              const src = k + shift;
              at[k] = src >= 0 && src < rLen ? tr[src] : 0;
            }
            allAoTraces.push(at);
          }

          // Compute ECG-gated BPM & true Pearson consistency on R-locked traces
          const rrs: number[] = [];
          for (let i = 1; i < usableR.length; i++) {
            const d = usableR[i] - usableR[i - 1];
            if (d >= 300 && d <= 2000) rrs.push(d);
          }
          if (rrs.length >= 2) {
            rrs.sort((a, b) => a - b);
            snap.bpm = Math.round(60000 / rrs[rrs.length >> 1]);
          }
          snap.beats = allAoTraces.length;
          snap.ensemble = aoMean;
          snap.traces = allAoTraces.slice(-12);
          snap.beatTraces = allAoTraces;
          snap.beatTimesMs = usableR;
          snap.beatGapsMs = usableR.map(r => r - (ecgRPeaksMs[ecgRPeaksMs.indexOf(r) - 1] ?? r));
          snap.consistency = computeEnsembleConsistency(allAoTraces, aoMean);
          evidence = { standardError: averagedBeatStandardError(allAoTraces, aoMean), selfAligned: false };
          snap.ecgGatedReady = true;
          builtEcgGated = true;
        }
      }
    }

    const ecgIsRunning =
      mode === 'ECG_GATED' &&
      ecgRPeaksMs !== null &&
      (ecgRPeaksMs.length > 0 ? ecgRPeaksMs.some(r => r > tEnd - ECG_RUNNING_MS) : spanSec < ECG_FIRST_BEATS_SEC);
    if (!builtEcgGated && ecgIsRunning) {
      // Its first beats are worth the wait: what the chest repeats by itself until then may be a sway
      snap.beats = ecgBeats;
      this.aoTimesMs = [];
      snap.latestAoMs = null;
    } else if (!builtEcgGated) {
      // Self-gated AO BPM
      if (aoIndices.length >= 3) {
        const ivs: number[] = [];
        for (let i = 1; i < aoIndices.length; i++) {
          const d = t[aoIndices[i]] - t[aoIndices[i - 1]];
          if (d >= 300 && d <= 2000) ivs.push(d);
        }
        if (ivs.length >= 2) {
          ivs.sort((a, b) => a - b);
          snap.bpm = Math.round(60000 / ivs[ivs.length >> 1]);
        }
      }

      const usable = aoIndices
        .filter(i => t[i] - SEISMIC_ENS_PRE_MS >= tStart && t[i] + SEISMIC_ENS_POST_MS <= tEnd)
        .filter(i => this.wasStill(t[i] - SEISMIC_ENS_PRE_MS, t[i] + SEISMIC_ENS_POST_MS, motionAxes))
        .slice(-MAX_ENSEMBLE_BEATS);

      const traces: Float32Array[] = [];
      for (let ui = 0; ui < usable.length; ui++) {
        const fi = usable[ui];
        const tr = new Float32Array(SEISMIC_ENS_POINTS);
        const t0 = t[fi] - SEISMIC_ENS_PRE_MS;
        let j = fi;
        while (j > 0 && t[j] > t0) j--;
        for (let k = 0; k < SEISMIC_ENS_POINTS; k++) {
          const tk = t0 + k * SEISMIC_ENS_STEP_MS;
          while (j < n - 2 && t[j + 1] < tk) j++;
          const ta = t[j];
          const tb = t[j + 1];
          const a = tb > ta ? clamp01((tk - ta) / (tb - ta)) : 0;
          tr[k] = bp[j] * (1 - a) + bp[j + 1] * a;
        }
        traces.push(tr);
      }

      const agrees = agreeingBeats(traces);
      const cleanTraces = traces.filter((_, i) => agrees[i]);
      const cleanUsable = usable.filter((_, i) => agrees[i]);

      snap.beats = cleanTraces.length;
      if (cleanTraces.length >= SEISMIC_MIN_WARMUP_BEATS) {
        const mean = new Float32Array(SEISMIC_ENS_POINTS);
        for (const tr of cleanTraces) {
          for (let k = 0; k < SEISMIC_ENS_POINTS; k++) mean[k] += tr[k];
        }
        for (let k = 0; k < SEISMIC_ENS_POINTS; k++) mean[k] /= cleanTraces.length;
        snap.ensemble = mean;
        snap.traces = cleanTraces.slice(-12);
        snap.beatTraces = cleanTraces;
        snap.beatTimesMs = cleanUsable.map(i => t[i]);
        snap.beatGapsMs = cleanUsable.map(i => t[i] - (t[aoIndices[aoIndices.indexOf(i) - 1]] ?? t[i]));
        snap.consistency = computeEnsembleConsistency(cleanTraces, mean);
        evidence = { standardError: averagedBeatStandardError(cleanTraces, mean), selfAligned: true };
      }
    }

    // 5. Stillness gate & HR-adaptive fiducials
    if (snap.stillness >= SEISMIC_STILLNESS_GATE && snap.ensemble) {
      if (evidence && this.snapshot.ecgGatedReady === builtEcgGated) evidence.before = this.snapshot.markers;
      const fid = detectScgFiducials(
        snap.ensemble,
        snap.bpm,
        mode,
        builtEcgGated ? ecgMeasuredPepMs : null,
        evidence
      );
      snap.markers = fid.markers;
      snap.ivctMs = fid.ivctMs;
      snap.lvetMs = fid.lvetMs;
      snap.pepMs = fid.pepMs;
      snap.pepLvetRatio = fid.pepLvetRatio;
      if (fid.markers.ao === null) {
        // The "beats" were the noise's own peaks: no taps to mark, count or play
        this.aoTimesMs = [];
        snap.latestAoMs = null;
        snap.valveIndex = 0;
        if (!builtEcgGated) snap.bpm = null;
      }
    }

    this.snapshot = snap;
    return snap;
  }
}

// ---------------------------------------------------------------------------
// Perceptual Spectrogram LUTs (Dark + Light Mode)
// ---------------------------------------------------------------------------

/** Perceptual ember LUT for Dark mode (deep obsidian -> plum -> rose -> amber -> cream). */
export function buildSeismicLut(isDarkMode: boolean): string[] {
  const stops: [number, number, number, number][] = isDarkMode
    ? [
        [0.0, 5, 8, 15],
        [0.22, 48, 20, 88],
        [0.48, 138, 40, 126],
        [0.7, 222, 74, 96],
        [0.88, 253, 159, 98],
        [1.0, 254, 238, 196]
      ]
    : [
        [0.0, 248, 250, 252],
        [0.24, 226, 232, 240],
        [0.48, 253, 186, 116],
        [0.72, 234, 88, 12],
        [0.88, 180, 35, 72],
        [1.0, 76, 18, 92]
      ];
  const lut: string[] = [];
  for (let i = 0; i < 64; i++) {
    const v = i / 63;
    let s = 0;
    while (s < stops.length - 2 && v > stops[s + 1][0]) s++;
    const [a, r1, g1, b1] = stops[s];
    const [b, r2, g2, b2] = stops[s + 1];
    const f = (v - a) / (b - a);
    lut.push(
      `rgb(${Math.round(r1 + (r2 - r1) * f)},${Math.round(g1 + (g2 - g1) * f)},${Math.round(b1 + (b2 - b1) * f)})`
    );
  }
  return lut;
}

// ---------------------------------------------------------------------------
// Hardware-Only Persistence & CSV Export
// ---------------------------------------------------------------------------

export function loadSeismicRecords(): SeismicPersonalRecords {
  if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
    return { ...EMPTY_SEISMIC_RECORDS };
  }
  try {
    const raw = globalThis.localStorage.getItem(SEISMIC_RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_SEISMIC_RECORDS };
    const p = JSON.parse(raw);
    const b = p?.baseline;
    const baseline: SeismicBaseline | null =
      b && typeof b === 'object' && Number.isFinite(b.capturedAt)
        ? {
            ivctMs: Number.isFinite(b.ivctMs) ? b.ivctMs : null,
            lvetMs: Number.isFinite(b.lvetMs) ? b.lvetMs : null,
            pepMs: Number.isFinite(b.pepMs) ? b.pepMs : null,
            pepLvetRatio: Number.isFinite(b.pepLvetRatio) ? b.pepLvetRatio : null,
            valvePct: Number.isFinite(b.valvePct) ? b.valvePct : 0,
            consistency: Number.isFinite(b.consistency) ? b.consistency : 0,
            stillness: Number.isFinite(b.stillness) ? b.stillness : 100,
            bpm: Number.isFinite(b.bpm) ? b.bpm : null,
            detectionMode: b.detectionMode === 'ECG_GATED' ? 'ECG_GATED' : 'TEMPLATE',
            capturedAt: b.capturedAt
          }
        : null;
    return {
      bestValvePct: Number.isFinite(p?.bestValvePct) ? p.bestValvePct : 0,
      bestConsistency: Number.isFinite(p?.bestConsistency) ? p.bestConsistency : 0,
      longestStillStreakSec: Number.isFinite(p?.longestStillStreakSec) ? p.longestStillStreakSec : 0,
      totalCleanSec: Number.isFinite(p?.totalCleanSec) ? p.totalCleanSec : 0,
      baseline
    };
  } catch {
    return { ...EMPTY_SEISMIC_RECORDS };
  }
}

export function saveSeismicRecords(
  records: SeismicPersonalRecords,
  canPersist: boolean
): boolean {
  if (!canPersist) return false;
  if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return false;
  try {
    globalThis.localStorage.setItem(SEISMIC_RECORDS_STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function clearSeismicRecords(): SeismicPersonalRecords {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
    try {
      globalThis.localStorage.removeItem(SEISMIC_RECORDS_STORAGE_KEY);
    } catch {
      // Storage unavailable
    }
  }
  return { ...EMPTY_SEISMIC_RECORDS };
}

export function mergeSeismicRecord(
  prev: SeismicPersonalRecords,
  update: {
    valvePct: number;
    consistency: number;
    streakSec: number;
    cleanTickDeltaSec: number;
  },
  canPersist: boolean
): { next: SeismicPersonalRecords; changed: boolean } {
  if (!canPersist) return { next: prev, changed: false };
  const nextValve = Math.max(prev.bestValvePct, Math.round(update.valvePct));
  const nextCons = Math.max(prev.bestConsistency, Math.round(update.consistency));
  const nextStreak = Math.max(prev.longestStillStreakSec, Math.floor(update.streakSec));
  const nextTotal = prev.totalCleanSec + Math.max(0, Math.floor(update.cleanTickDeltaSec));
  const changed =
    nextValve !== prev.bestValvePct ||
    nextCons !== prev.bestConsistency ||
    nextStreak !== prev.longestStillStreakSec ||
    nextTotal !== prev.totalCleanSec;
  if (!changed) return { next: prev, changed: false };
  return {
    next: {
      ...prev,
      bestValvePct: nextValve,
      bestConsistency: nextCons,
      longestStillStreakSec: nextStreak,
      totalCleanSec: nextTotal
    },
    changed: true
  };
}

export function formatSeismicCsv(
  history: readonly SeismicHistoryPoint[],
  sourceMode: SeismicSourceMode,
  detectionMode: ScgDetectionMode
): string {
  const header = [
    'timestamp_iso',
    'source_mode',
    'gating_mode',
    'valve_band_pct',
    'stillness_pct',
    'ensemble_consistency_pct',
    'ivct_ms',
    'lvet_ms',
    'pep_ms',
    'pep_lvet_ratio',
    'scg_bpm'
  ].join(',');
  const nVal = (v: number | null | undefined) =>
    v !== null && v !== undefined && Number.isFinite(v) ? v : '';
  const rows = history.map(h => {
    const iso =
      Number.isFinite(h.tMs) && h.tMs >= -8.64e15 && h.tMs <= 8.64e15
        ? new Date(h.tMs).toISOString()
        : '';
    return [
      iso,
      sourceMode,
      detectionMode,
      nVal(h.valvePct),
      nVal(h.stillness),
      nVal(h.consistency),
      nVal(h.ivctMs),
      nVal(h.lvetMs),
      nVal(h.pepMs),
      h.pepLvetRatio !== null && Number.isFinite(h.pepLvetRatio) ? h.pepLvetRatio.toFixed(3) : '',
      nVal(h.bpm)
    ].join(',');
  });
  return [header, ...rows].join('\n');
}
