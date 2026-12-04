/**
 * Pure DSP, Harmonic Lattice Math, Provenance, SQI Gating & Hardware-Only
 * Persistence Helpers for the Planetary & Schumann Harmonic Tuner (`tuner`).
 *
 * Strictly pure TypeScript (zero React/DOM/WebAudio dependencies) so every
 * harmonic ratio lock, carrier octave-folding bound, entrainment mode split,
 * RR sanitization & monotone spline model, provenance guard, and hardware-only
 * persistence rule is deterministically unit-testable under Node.
 */

import { monotoneTangents, smoothGaussian1D } from './superfluidSpectrum.ts';

export type TunerLatticeType = 'EARTH' | 'COSMIC' | 'FLOW' | 'INSIGHT' | 'HEART';

export interface HarmonicModeLike {
  id: string;
  type: TunerLatticeType;
  name: string;
  freq: number;
}

export type TunerProvenanceTag = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export type TunerSourceMode =
  | 'LIVE_HARDWARE'
  | 'DEMO_SIMULATOR'
  | 'MANUAL_EXCITER'
  | 'UNVERIFIED_STREAM'
  | 'DISCONNECTED';

export type TunerOperationalState =
  | 'DISCONNECTED'
  | 'MANUAL'
  | 'WARMUP'
  | 'SQI_GATED'
  | 'STALE'
  | 'LOCKED'
  | 'SEEKING';

export const BASE_SCHUMANN_HZ = 7.83;
export const PHI = 1.61803398875;

// Physical low-order harmonic cap: prevents high-frequency modes (e.g. 53.7 Hz, n ~ 54)
// from trivially locking every ~1.2 BPM on arbitrary resting heart rates.
export const MAX_LOCK_HARMONIC = 8;

// Lock hysteresis: enter tight, leave loose, hold minimum duration + release grace.
export const LOCK_ENTER = 0.045;
export const LOCK_EXIT = 0.075;
export const LOCK_MIN_HOLD_SEC = 2.0;
export const LOCK_RELEASE_GRACE_SEC = 0.6;

// Psychoacoustic carrier & binaural limits (exact 1-octave 200-400 Hz fold window <= 440 Hz cap)
export const BINAURAL_MAX_BEAT_HZ = 30;
export const CARRIER_MIN_HZ = 200;
export const CARRIER_MAX_HZ = 400;
export const CARRIER_HARD_CAP_HZ = 440;

// Log-frequency visual lattice bounds (covers all 20 modes: 7.83 Hz -> 53.7 Hz)
export const LATTICE_F_MIN = 6.5;
export const LATTICE_F_MAX = 60.0;

// Signal quality, freshness & warmup thresholds
export const TUNER_WARMUP_BEATS = 4;
export const TUNER_SIGNAL_STALE_MS = 8000;
export const TUNER_ARTIFACT_GATE_THRESHOLD = 0.2;
export const TUNER_MIN_VALID_BPM = 25;
export const TUNER_MIN_RR_MS = 300;
export const TUNER_MAX_RR_MS = 2000;
export const TUNER_ECTOPIC_REL_TOL = 0.3;

export const LATTICE_PRIORITY: TunerLatticeType[] = ['EARTH', 'COSMIC', 'FLOW', 'INSIGHT'];

export const TUNER_RECORDS_STORAGE_KEY = 'heart.tuner.records.v1';

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const safeNum = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

// ---------------------------------------------------------------------------
// 1. Acoustic Synthesis Math (Carrier Folding, Entrainment Split, Aperture)
// ---------------------------------------------------------------------------

/**
 * Octave-fold a sub-audible lattice frequency into a comfortable 200-400 Hz carrier (<= 440 Hz),
 * well inside the superior olivary complex binaural phase-locking window (< ~900 Hz).
 */
export function octaveFoldCarrier(freqHz: number): number {
  let f = Math.max(1, safeNum(freqHz, BASE_SCHUMANN_HZ));
  while (f < CARRIER_MIN_HZ) f *= 2;
  while (f > CARRIER_MAX_HZ) f *= 0.5;
  return Math.min(CARRIER_HARD_CAP_HZ, Math.max(CARRIER_MIN_HZ, f));
}

export interface EntrainmentParams {
  mode: 'BINAURAL' | 'ISOCHRONIC_AM';
  beatHz: number;
  leftHz: number;
  rightHz: number;
  amBaseGain: number;
  amDepthGain: number;
}

/**
 * Resolves stereo binaural vs monaural/isochronic AM synthesis parameters.
 * Beats <= 30 Hz use hard-panned stereo frequency splitting (L = fc - df/2, R = fc + df/2).
 * Beats > 30 Hz fall back to gentle isochronic amplitude modulation because human
 * superior olivary binaural phase locking rolls off above ~30 Hz.
 */
export function resolveEntrainmentParams(carrierHz: number, rawBeatHz: number): EntrainmentParams {
  const fc = clamp(carrierHz, 120, CARRIER_HARD_CAP_HZ);
  const beatHz = clamp(rawBeatHz, 0.5, 60);
  if (beatHz > BINAURAL_MAX_BEAT_HZ) {
    return {
      mode: 'ISOCHRONIC_AM',
      beatHz,
      leftHz: fc,
      rightHz: fc,
      amBaseGain: 0.72,
      amDepthGain: 0.28
    };
  }
  return {
    mode: 'BINAURAL',
    beatHz,
    leftHz: Math.max(80, fc - beatHz * 0.5),
    rightHz: fc + beatHz * 0.5,
    amBaseGain: 1.0,
    amDepthGain: 0.0
  };
}

/**
 * Nonlinear coherence aperture low-pass cutoff transfer function:
 * 300 Hz at C = 0 -> 15,000 Hz at C = 100 (or 20,000 Hz when bypassed).
 */
export function apertureCutoffHz(coherence: number, active: boolean): number {
  if (!active) return 20000;
  const norm = clamp(coherence / 100, 0, 1);
  return 300 + Math.pow(norm, 2.5) * 14700;
}

// ---------------------------------------------------------------------------
// 2. Low-Order Harmonic Lock Math & Hysteresis State Machine
// ---------------------------------------------------------------------------

/** Log-frequency radial coordinate mapping [fMin, fMax] -> [minR, maxR]. */
export function ringRadiusLog(
  freqHz: number,
  minR: number,
  maxR: number,
  fMin = LATTICE_F_MIN,
  fMax = LATTICE_F_MAX
): number {
  const f = clamp(freqHz, fMin, fMax);
  const ratio = Math.log(f / fMin) / Math.log(fMax / fMin);
  return minR + clamp(ratio, 0, 1) * (maxR - minR);
}

/** Nearest integer harmonic multiple n = round(f_mode / f_HR). Returns 0 when invalid. */
export function harmonicOrder(modeFreqHz: number, exciterHz: number): number {
  if (!(exciterHz > 0) || !(modeFreqHz > 0)) return 0;
  return Math.round(modeFreqHz / exciterHz);
}

/**
 * Fractional deviation |f_mode / f_HR - round(f_mode / f_HR)| for low-order
 * integer harmonics (1 <= n <= maxHarmonic). Returns 1 if out of cap or invalid.
 */
export function lockDeviation(
  modeFreqHz: number,
  exciterHz: number,
  maxHarmonic = MAX_LOCK_HARMONIC
): number {
  if (!(exciterHz > 0) || !(modeFreqHz > 0)) return 1;
  const ratio = modeFreqHz / exciterHz;
  const n = Math.round(ratio);
  if (n < 1 || n > maxHarmonic) return 1;
  return Math.abs(ratio - n);
}

/** Normalized 0..1 lock quality where 1.0 = exact integer ratio and 0.0 = half-integer / out of cap. */
export function lockQualityFromDeviation(dev: number): number {
  if (!Number.isFinite(dev) || dev >= 0.5) return 0;
  return clamp(1 - Math.max(0, dev) / 0.5, 0, 1);
}

export interface LockStepInput {
  exciterHz: number;
  hasSignal: boolean;
  canLock: boolean;
  channels: readonly HarmonicModeLike[];
  mutes: Record<string, boolean>;
  stackMutes: Record<string, boolean>;
  prevWinnerId: string | null;
  lockedAtSec: number;
  missSinceSec: number | null;
  nowSec: number;
}

export interface LockStepResult {
  winnerId: string | null;
  lockedAtSec: number;
  missSinceSec: number | null;
  changed: boolean;
}

/**
 * Pure hysteresis harmonic lock selector:
 * - Enter tight (< 0.045), exit loose (>= 0.075) after minimum hold (2.0 s) + grace (0.6 s).
 * - Respects audible channel/stack mutes, low-order harmonic cap (n <= 8), and stack priority.
 * - Immediately releases lock when signal disappears or `canLock` is false (warmup / SQI / stale).
 */
export function evaluateHarmonicLockStep(input: LockStepInput): LockStepResult {
  const {
    exciterHz,
    hasSignal,
    canLock,
    channels,
    mutes,
    stackMutes,
    prevWinnerId,
    lockedAtSec,
    missSinceSec,
    nowSec
  } = input;

  const isAudible = (ch: HarmonicModeLike) => !mutes[ch.id] && !stackMutes[ch.type];

  if (!hasSignal || !canLock || !(exciterHz > 0)) {
    const changed = prevWinnerId !== null;
    return {
      winnerId: null,
      lockedAtSec: changed ? nowSec : lockedAtSec,
      missSinceSec: null,
      changed
    };
  }

  let winner = prevWinnerId;
  let nextMiss = missSinceSec;

  const current = winner ? channels.find((c) => c.id === winner) : undefined;
  if (current && !isAudible(current)) {
    winner = null;
    nextMiss = null;
  } else if (current) {
    if (lockDeviation(current.freq, exciterHz) < LOCK_EXIT) {
      nextMiss = null;
    } else {
      if (nextMiss === null) nextMiss = nowSec;
      if (nowSec - lockedAtSec > LOCK_MIN_HOLD_SEC && nowSec - nextMiss > LOCK_RELEASE_GRACE_SEC) {
        winner = null;
        nextMiss = null;
      }
    }
  } else {
    winner = null;
    nextMiss = null;
  }

  if (!winner) {
    let best: { ch: HarmonicModeLike; d: number; p: number } | null = null;
    for (const ch of channels) {
      if (!isAudible(ch)) continue;
      const n = Math.round(ch.freq / exciterHz);
      if (n < 1 || n > MAX_LOCK_HARMONIC) continue;
      const d = lockDeviation(ch.freq, exciterHz);
      if (d >= LOCK_ENTER) continue;
      const pIdx = LATTICE_PRIORITY.indexOf(ch.type);
      const p = pIdx >= 0 ? pIdx : LATTICE_PRIORITY.length;
      if (!best || p < best.p || (p === best.p && d < best.d)) {
        best = { ch, d, p };
      }
    }
    winner = best ? best.ch.id : null;
  }

  const changed = winner !== prevWinnerId;
  return {
    winnerId: winner,
    lockedAtSec: changed ? nowSec : lockedAtSec,
    missSinceSec: changed ? null : nextMiss,
    changed
  };
}

export interface NearestLockHint<T extends HarmonicModeLike = HarmonicModeLike> {
  channel: T;
  harmonic: number;
  targetBpm: number;
  deltaBpm: number;
}

/** Closest BPM in [minBpm, maxBpm] at which any audible low-order mode (n <= 8) locks. */
export function findNearestLock<T extends HarmonicModeLike>(
  bpm: number,
  channels: readonly T[],
  mutes: Record<string, boolean>,
  stackMutes: Record<string, boolean>,
  minBpm = 40,
  maxBpm = 100
): NearestLockHint<T> | null {
  if (!(bpm > TUNER_MIN_VALID_BPM)) return null;
  let best: NearestLockHint<T> | null = null;
  for (const ch of channels) {
    if (mutes[ch.id] || stackMutes[ch.type]) continue;
    const nMin = Math.max(1, Math.ceil((ch.freq * 60) / maxBpm));
    const nMax = Math.min(MAX_LOCK_HARMONIC, Math.floor((ch.freq * 60) / minBpm));
    if (nMax < nMin) continue;
    for (let n = nMin; n <= nMax; n++) {
      const targetBpm = (ch.freq * 60) / n;
      const deltaBpm = targetBpm - bpm;
      if (!best || Math.abs(deltaBpm) < Math.abs(best.deltaBpm)) {
        best = { channel: ch, harmonic: n, targetBpm, deltaBpm };
      }
    }
  }
  return best;
}

export interface HarmonicTargetCorridor<T extends HarmonicModeLike = HarmonicModeLike> {
  channel: T;
  harmonic: number;
  targetBpm: number;
  bandHalfBpm: number;
}

/**
 * Enumerates all audible low-order harmonic lock target BPM corridors inside [minBpm, maxBpm],
 * sorted ascending by targetBpm. Used to render real lock bands on the 60 fps exciter trace.
 */
export function computeHarmonicTargetsInBpmRange<T extends HarmonicModeLike>(
  channels: readonly T[],
  mutes: Record<string, boolean>,
  stackMutes: Record<string, boolean>,
  minBpm = 40,
  maxBpm = 100
): HarmonicTargetCorridor<T>[] {
  const out: HarmonicTargetCorridor<T>[] = [];
  for (const ch of channels) {
    if (mutes[ch.id] || stackMutes[ch.type]) continue;
    const nMin = Math.max(1, Math.ceil((ch.freq * 60) / maxBpm));
    const nMax = Math.min(MAX_LOCK_HARMONIC, Math.floor((ch.freq * 60) / minBpm));
    if (nMax < nMin) continue;
    for (let n = nMin; n <= nMax; n++) {
      const targetBpm = (ch.freq * 60) / n;
      // Exact half-width of the LOCK_ENTER window in BPM: |f_mode / (bpm/60) - n| < LOCK_ENTER
      const lowBpm = (ch.freq * 60) / (n + LOCK_ENTER);
      const highBpm = (ch.freq * 60) / Math.max(0.5, n - LOCK_ENTER);
      const bandHalfBpm = 0.5 * (highBpm - lowBpm);
      out.push({ channel: ch, harmonic: n, targetBpm, bandHalfBpm });
    }
  }
  out.sort((a, b) => a.targetBpm - b.targetBpm);
  return out;
}

export interface SchumannReferenceResult {
  score: number;
  isLocked: boolean;
  bestLockType: 'SCHUMANN' | 'PHI' | 'HARMONIC' | 'NONE';
  bestLockHarmonic: number;
  targetFreq: number;
  currentFreq: number;
  deviationHz: number;
}

/**
 * Computes consistent low-order (h = 1..8) Schumann reference alignment against
 * textbook cavity constants [7.83, 7.83 * 1.5, 7.83 * PHI]. Matches signalProcessing.ts
 * SchumannAnalyzer so Manual BPM and Live HR produce mutually consistent readouts.
 */
export function computeSchumannReferenceScore(bpm: number): SchumannReferenceResult {
  const f = bpm / 60;
  if (!Number.isFinite(f) || bpm <= TUNER_MIN_VALID_BPM) {
    return {
      score: 0,
      isLocked: false,
      bestLockType: 'NONE',
      bestLockHarmonic: 0,
      targetFreq: BASE_SCHUMANN_HZ,
      currentFreq: 0,
      deviationHz: 999
    };
  }

  const targets: { type: 'SCHUMANN' | 'HARMONIC' | 'PHI'; freq: number }[] = [
    { type: 'SCHUMANN', freq: BASE_SCHUMANN_HZ },
    { type: 'HARMONIC', freq: BASE_SCHUMANN_HZ * 1.5 },
    { type: 'PHI', freq: BASE_SCHUMANN_HZ * PHI }
  ];

  let bestDev = 999;
  let bestHarmonic = 1;
  let bestType: 'SCHUMANN' | 'HARMONIC' | 'PHI' | 'NONE' = 'NONE';
  let bestTarget = BASE_SCHUMANN_HZ;

  for (const t of targets) {
    for (let h = 1; h <= MAX_LOCK_HARMONIC; h++) {
      const dev = Math.abs(f * h - t.freq);
      if (dev < bestDev) {
        bestDev = dev;
        bestHarmonic = h;
        bestType = t.type;
        bestTarget = t.freq;
      }
    }
  }

  const score = clamp(100 - bestDev * 100, 0, 100);
  return {
    score,
    isLocked: score > 80,
    bestLockType: bestType,
    bestLockHarmonic: bestHarmonic,
    targetFreq: bestTarget,
    currentFreq: f,
    deviationHz: bestDev
  };
}

export interface HarmonicProximitySpectrum {
  freqs: Float32Array;
  values: Float32Array;
  harmonicsHz: number[];
}

/**
 * Generates a log-spaced harmonic proximity spectrum across [fMin, fMax] Hz showing
 * the exact low-order cardiac harmonic comb (n = 1..8) broadened by the LOCK_ENTER
 * bandwidth (sigma = LOCK_ENTER * f_HR). Feeds `SpectrumFluid` in Lab Inspector.
 */
export function computeHarmonicProximitySpectrum(
  exciterHz: number,
  fMin = LATTICE_F_MIN,
  fMax = LATTICE_F_MAX,
  bins = 120
): HarmonicProximitySpectrum {
  const n = Math.max(16, Math.round(bins));
  const freqs = new Float32Array(n);
  const values = new Float32Array(n);
  const logMin = Math.log(fMin);
  const logSpan = Math.log(fMax / fMin);

  for (let i = 0; i < n; i++) {
    freqs[i] = Math.exp(logMin + (i / (n - 1)) * logSpan);
  }

  if (!(exciterHz > 0.3)) {
    return { freqs, values, harmonicsHz: [] };
  }

  const harmonicsHz: number[] = [];
  for (let k = 1; k <= MAX_LOCK_HARMONIC; k++) {
    const fh = k * exciterHz;
    if (fh >= fMin * 0.9 && fh <= fMax * 1.1) harmonicsHz.push(fh);
  }

  // Bandwidth scales smoothly in harmonic-order space (~LOCK_ENTER * 1.4)
  const sigmaHz = Math.max(0.08, exciterHz * LOCK_ENTER * 1.8);
  const inv2s2 = 1 / (2 * sigmaHz * sigmaHz);

  for (let i = 0; i < n; i++) {
    const f = freqs[i];
    let peak = 0;
    for (let k = 1; k <= MAX_LOCK_HARMONIC; k++) {
      const d = f - k * exciterHz;
      // Gentle decay by harmonic order reflects stronger coupling at lower integer orders
      const weight = 1 - (k - 1) * 0.04;
      const g = weight * Math.exp(-d * d * inv2s2);
      if (g > peak) peak = g;
    }
    values[i] = peak;
  }

  return { freqs, values, harmonicsHz };
}

// ---------------------------------------------------------------------------
// 3. RR Buffer Sanitization & Monotone Cubic Exciter Trace Model
// ---------------------------------------------------------------------------

export interface ExciterWaveModel {
  count: number;
  cleanRrCount: number;
  ectopicRejectedCount: number;
  timesSecRel: Float64Array;
  rawHrBpm: Float64Array;
  smoothHrBpm: Float64Array;
  tangents: Float32Array;
  medianBpm: number;
  minBpm: number;
  maxBpm: number;
  spanSec: number;
}

/**
 * Sanitizes beat-to-beat RR intervals (physiological 300-2000 ms + rolling median
 * 30% ectopic rejection) and builds a cached monotone-cubic visual model for the
 * 60 fps Cardiac Exciter Corridor trace. Cached per RR update outside rAF.
 */
export function prepareExciterWaveModel(
  rrIntervals: ArrayLike<number> | null | undefined,
  maxBeats = 90
): ExciterWaveModel {
  const empty: ExciterWaveModel = {
    count: 0,
    cleanRrCount: 0,
    ectopicRejectedCount: 0,
    timesSecRel: new Float64Array(0),
    rawHrBpm: new Float64Array(0),
    smoothHrBpm: new Float64Array(0),
    tangents: new Float32Array(0),
    medianBpm: 0,
    minBpm: 0,
    maxBpm: 0,
    spanSec: 0
  };

  if (!rrIntervals || rrIntervals.length === 0) return empty;

  const startIdx = Math.max(0, rrIntervals.length - Math.max(8, maxBeats));
  const window5: number[] = [];
  const cleanRr: number[] = [];
  let ectopicRejectedCount = 0;

  for (let i = startIdx; i < rrIntervals.length; i++) {
    const ms = rrIntervals[i];
    if (!Number.isFinite(ms) || ms < TUNER_MIN_RR_MS || ms > TUNER_MAX_RR_MS) {
      ectopicRejectedCount++;
      continue;
    }
    window5.push(ms);
    if (window5.length > 5) window5.shift();
    const sorted = [...window5].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    if (window5.length >= 3 && Math.abs(ms - med) / med > TUNER_ECTOPIC_REL_TOL) {
      ectopicRejectedCount++;
      continue;
    }
    cleanRr.push(ms);
  }

  const n = cleanRr.length;
  if (n === 0) {
    return { ...empty, ectopicRejectedCount };
  }

  const timesSecRel = new Float64Array(n);
  const rawHrBpm = new Float64Array(n);
  let cumSec = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) cumSec += cleanRr[i] / 1000;
    timesSecRel[i] = cumSec;
    rawHrBpm[i] = 60000 / cleanRr[i];
  }
  const totalSpan = cumSec;
  let minBpm = Infinity;
  let maxBpm = -Infinity;
  for (let i = 0; i < n; i++) {
    timesSecRel[i] -= totalSpan; // ends at 0.0 s
    if (rawHrBpm[i] < minBpm) minBpm = rawHrBpm[i];
    if (rawHrBpm[i] > maxBpm) maxBpm = rawHrBpm[i];
  }

  const smoothHrBpm = n >= 3 ? smoothGaussian1D(rawHrBpm, 1.05) : new Float64Array(rawHrBpm);
  const tangents = monotoneTangents(timesSecRel, smoothHrBpm, n);

  const recentTail = cleanRr.slice(-5).sort((a, b) => a - b);
  const medianRr = recentTail[Math.floor(recentTail.length / 2)];
  const medianBpm = medianRr > 0 ? 60000 / medianRr : 0;

  return {
    count: n,
    cleanRrCount: n,
    ectopicRejectedCount,
    timesSecRel,
    rawHrBpm,
    smoothHrBpm,
    tangents,
    medianBpm,
    minBpm,
    maxBpm,
    spanSec: totalSpan
  };
}

/**
 * Evaluates the smoothed exciter HR curve at a given age (seconds before the latest beat)
 * using Fritsch-Carlson monotone cubic Hermite interpolation (zero overshoot).
 */
export function sampleExciterWaveAtAge(model: ExciterWaveModel, ageSec: number): number | null {
  const n = model.count;
  if (n < 2) return null;
  const relSec = -ageSec;
  const tMin = model.timesSecRel[0];
  const tMax = model.timesSecRel[n - 1];
  if (relSec < tMin - 1e-4 || relSec > tMax + 1e-4) return null;

  const x = clamp(relSec, tMin, tMax);
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (model.timesSecRel[mid] <= x) lo = mid;
    else hi = mid;
  }

  const x0 = model.timesSecRel[lo];
  const x1 = model.timesSecRel[hi];
  const h = x1 - x0;
  if (h <= 1e-9) return model.smoothHrBpm[lo];

  const t = (x - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const y0 = model.smoothHrBpm[lo];
  const y1 = model.smoothHrBpm[hi];
  const m0 = model.tangents[lo];
  const m1 = model.tangents[hi];

  return (
    (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * h * m0 +
    (-2 * t3 + 3 * t2) * y1 +
    (t3 - t2) * h * m1
  );
}

// ---------------------------------------------------------------------------
// 4. Honest Provenance, Warmup, Freshness & SQI State Machine
// ---------------------------------------------------------------------------

export interface TunerProvenanceInput {
  isManualBpm: boolean;
  isConnected?: boolean;
  isSimulating?: boolean;
  hasLiveSignal: boolean;
  warmedUp: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  lastSignalWallMs: number;
  nowWallMs: number;
  staleMs?: number;
}

export interface TunerProvenance {
  sourceMode: TunerSourceMode;
  exciterProvenance: TunerProvenanceTag;
  isSqiGated: boolean;
  isStale: boolean;
  artifactPct: number;
  canPersistRecords: boolean;
}

/**
 * Resolves honest source mode, MetricReadout provenance, SQI/staleness gating, and
 * hardware-only record persistence eligibility.
 * Guarantees Manual BPM, Demo Simulator, Disconnected, Unverified, Stale, Warmup,
 * or SQI-Gated states NEVER claim live Polar H10 MEASURED provenance or write PRs.
 */
export function resolveTunerProvenance(input: TunerProvenanceInput): TunerProvenance {
  const artifactRate = clamp(safeNum(input.artifactRate, 0), 0, 1);
  const artifactPct = Math.round(artifactRate * 100);
  const staleThreshold = Math.max(1000, safeNum(input.staleMs, TUNER_SIGNAL_STALE_MS));

  if (input.isManualBpm) {
    return {
      sourceMode: 'MANUAL_EXCITER',
      exciterProvenance: 'MODEL',
      isSqiGated: false,
      isStale: false,
      artifactPct: 0,
      canPersistRecords: false
    };
  }

  const isSqiGated = Boolean(input.epochRejected || artifactRate > TUNER_ARTIFACT_GATE_THRESHOLD);
  const isStale =
    input.lastSignalWallMs > 0 && input.nowWallMs - input.lastSignalWallMs > staleThreshold;

  if (input.isSimulating === true) {
    return {
      sourceMode: 'DEMO_SIMULATOR',
      exciterProvenance: 'MODEL',
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: false
    };
  }

  if (input.isConnected === false) {
    return {
      sourceMode: 'DISCONNECTED',
      exciterProvenance: 'MODEL',
      isSqiGated: false,
      isStale: false,
      artifactPct,
      canPersistRecords: false
    };
  }

  if (input.isConnected === true) {
    return {
      sourceMode: 'LIVE_HARDWARE',
      exciterProvenance: input.hasLiveSignal && !isStale ? 'MEASURED' : 'MODEL',
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: Boolean(input.hasLiveSignal && input.warmedUp && !isSqiGated && !isStale)
    };
  }

  // Optional parent props not wired yet: remain fully functional, but never impersonate
  // verified Polar H10 hardware MEASURED telemetry or persist biometric PRs.
  if (input.hasLiveSignal || (isStale && input.lastSignalWallMs > 0)) {
    return {
      sourceMode: 'UNVERIFIED_STREAM',
      exciterProvenance: 'MODEL',
      isSqiGated,
      isStale,
      artifactPct,
      canPersistRecords: false
    };
  }

  return {
    sourceMode: 'DISCONNECTED',
    exciterProvenance: 'MODEL',
    isSqiGated: false,
    isStale: false,
    artifactPct,
    canPersistRecords: false
  };
}

export interface TunerOperationalInput {
  provenance: TunerProvenance;
  hasSignal: boolean;
  rrDriven: boolean;
  validRrCount: number;
  hasActiveLock: boolean;
}

export interface TunerOperationalEval {
  state: TunerOperationalState;
  warmedUp: boolean;
  warmupProgress: number;
  canLock: boolean;
  streakEligible: boolean;
}

export function evaluateTunerOperationalState(input: TunerOperationalInput): TunerOperationalEval {
  const { provenance, hasSignal, rrDriven, validRrCount, hasActiveLock } = input;

  if (provenance.sourceMode === 'MANUAL_EXCITER') {
    return {
      state: 'MANUAL',
      warmedUp: true,
      warmupProgress: 1,
      canLock: hasSignal,
      streakEligible: false
    };
  }

  if (provenance.sourceMode === 'DISCONNECTED') {
    return {
      state: 'DISCONNECTED',
      warmedUp: false,
      warmupProgress: 0,
      canLock: false,
      streakEligible: false
    };
  }

  if (provenance.isStale) {
    return {
      state: 'STALE',
      warmedUp: validRrCount >= TUNER_WARMUP_BEATS || !rrDriven,
      warmupProgress: rrDriven ? clamp(validRrCount / TUNER_WARMUP_BEATS, 0, 1) : 1,
      canLock: false,
      streakEligible: false
    };
  }

  if (!hasSignal) {
    return {
      state: 'DISCONNECTED',
      warmedUp: false,
      warmupProgress: 0,
      canLock: false,
      streakEligible: false
    };
  }

  // In live RR-driven mode, require TUNER_WARMUP_BEATS clean intervals before declaring lock.
  const warmupProgress = rrDriven ? clamp(validRrCount / TUNER_WARMUP_BEATS, 0, 1) : 1;
  const warmedUp = !rrDriven || validRrCount >= TUNER_WARMUP_BEATS;

  if (!warmedUp) {
    return {
      state: 'WARMUP',
      warmedUp: false,
      warmupProgress,
      canLock: false,
      streakEligible: false
    };
  }

  if (provenance.isSqiGated) {
    return {
      state: 'SQI_GATED',
      warmedUp: true,
      warmupProgress: 1,
      canLock: false,
      streakEligible: false
    };
  }

  return {
    state: hasActiveLock ? 'LOCKED' : 'SEEKING',
    warmedUp: true,
    warmupProgress: 1,
    canLock: true,
    streakEligible: hasActiveLock
  };
}

// ---------------------------------------------------------------------------
// 5. Hardware-Only Lock Records Persistence
// ---------------------------------------------------------------------------

export interface TunerLockRecords {
  bestLockStreakSec: number;
  totalLockedSec: number;
  bestLockQualityPct: number;
  mostLockedModeId: string | null;
  modeLockedSec: Record<string, number>;
  updatedAtMs: number;
}

export const EMPTY_TUNER_LOCK_RECORDS: TunerLockRecords = {
  bestLockStreakSec: 0,
  totalLockedSec: 0,
  bestLockQualityPct: 0,
  mostLockedModeId: null,
  modeLockedSec: {},
  updatedAtMs: 0
};

/**
 * Pure personal lock-record merger.
 * Unconditionally refuses mutation whenever `allowPersist` is false.
 */
export function mergeTunerLockRecord(
  prev: TunerLockRecords,
  sample: {
    streakSec: number;
    lockedDeltaSec: number;
    lockQualityPct: number;
    modeId: string | null;
    nowMs: number;
  },
  allowPersist: boolean
): { next: TunerLockRecords; changed: boolean } {
  if (!allowPersist) {
    return { next: prev, changed: false };
  }

  const delta = Math.max(0, Math.floor(safeNum(sample.lockedDeltaSec, 0)));
  const streak = Math.max(0, Math.floor(safeNum(sample.streakSec, 0)));
  const qualityPct = Math.round(clamp(safeNum(sample.lockQualityPct, 0), 0, 100));

  const bestLockStreakSec = Math.max(prev.bestLockStreakSec, streak);
  const totalLockedSec = prev.totalLockedSec + delta;
  const bestLockQualityPct = Math.max(prev.bestLockQualityPct, qualityPct);

  const modeLockedSec: Record<string, number> = { ...prev.modeLockedSec };
  if (sample.modeId && delta > 0) {
    modeLockedSec[sample.modeId] = (modeLockedSec[sample.modeId] ?? 0) + delta;
  }

  let mostLockedModeId = prev.mostLockedModeId;
  let topSec = mostLockedModeId ? modeLockedSec[mostLockedModeId] ?? 0 : 0;
  for (const [id, sec] of Object.entries(modeLockedSec)) {
    if (sec > topSec) {
      topSec = sec;
      mostLockedModeId = id;
    }
  }

  const changed =
    bestLockStreakSec !== prev.bestLockStreakSec ||
    totalLockedSec !== prev.totalLockedSec ||
    bestLockQualityPct !== prev.bestLockQualityPct ||
    mostLockedModeId !== prev.mostLockedModeId;

  if (!changed) return { next: prev, changed: false };

  return {
    changed: true,
    next: {
      bestLockStreakSec,
      totalLockedSec,
      bestLockQualityPct,
      mostLockedModeId,
      modeLockedSec,
      updatedAtMs: Math.floor(safeNum(sample.nowMs, Date.now()))
    }
  };
}

export function loadTunerLockRecords(): TunerLockRecords {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...EMPTY_TUNER_LOCK_RECORDS, modeLockedSec: {} };
  }
  try {
    const raw = window.localStorage.getItem(TUNER_RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_TUNER_LOCK_RECORDS, modeLockedSec: {} };
    const p = JSON.parse(raw) as Partial<TunerLockRecords>;
    const modeMap: Record<string, number> = {};
    if (p && p.modeLockedSec && typeof p.modeLockedSec === 'object') {
      for (const [k, v] of Object.entries(p.modeLockedSec)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          modeMap[k] = Math.floor(v);
        }
      }
    }
    return {
      bestLockStreakSec: Math.max(0, Math.floor(safeNum(p?.bestLockStreakSec, 0))),
      totalLockedSec: Math.max(0, Math.floor(safeNum(p?.totalLockedSec, 0))),
      bestLockQualityPct: Math.round(clamp(safeNum(p?.bestLockQualityPct, 0), 0, 100)),
      mostLockedModeId: typeof p?.mostLockedModeId === 'string' ? p.mostLockedModeId : null,
      modeLockedSec: modeMap,
      updatedAtMs: Math.max(0, Math.floor(safeNum(p?.updatedAtMs, 0)))
    };
  } catch {
    return { ...EMPTY_TUNER_LOCK_RECORDS, modeLockedSec: {} };
  }
}

export function saveTunerLockRecords(records: TunerLockRecords, allowPersist: boolean): boolean {
  if (!allowPersist) return false;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(TUNER_RECORDS_STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function clearTunerLockRecords(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(TUNER_RECORDS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
