/**
 * Pure DSP, Temperament Mapping, Provenance, SQI Gating, Histogram Binning &
 * Hardware-Only Persistence Helpers for the Bio-Harmonics Module (`harmonics`).
 *
 * Strictly pure TypeScript (no DOM, React, or Web Audio dependencies) so every
 * temperament calculation, Hz/BPM unit recovery, ring-buffer beat diff,
 * psychophysiological rigidity guard, provenance rule, and persistence guard
 * is deterministically unit-testable under Node.
 */

import type { SensorSource, TuningSystem } from '../types.ts';

export const HARMONICS_MAX_BEATS = 240;
export const HARMONICS_SMOOTH_BEATS = 16;
export const HARMONICS_EMA_ALPHA = 2 / (HARMONICS_SMOOTH_BEATS + 1);
export const HARMONICS_WARMUP_BEATS = 8;
/** Steps the chord and the tuning words are counted over: about 30 s, three slow breaths. In half of that they changed with the breath. */
export const HARMONICS_RECENT_BEATS = 32;
export const HARMONICS_PR_MIN_BEATS = 16;
export const HARMONICS_LOCK_CENTS = 10;
export const HARMONICS_ARTIFACT_CENTS = 454; // ~1.30:1 beat ratio
export const HARMONICS_ARTIFACT_GATE_THRESHOLD = 0.2;
export const HARMONICS_SIGNAL_STALE_MS = 8000;
export const HARMONICS_HIST_RANGE = 240; // +/- cents
export const HARMONICS_HIST_BIN = 10;
export const HARMONICS_REFERENCE_C_HZ = 256;
export const HARMONICS_MIN_RR_MS = 280;
export const HARMONICS_MAX_RR_MS = 2200;
export const HARMONICS_RIGID_RMSSD_MS = 15;
export const HARMONICS_RECORDS_STORAGE_KEY = 'heart.harmonics.records.v1';

export const HARMONICS_TIER_UP: readonly [number, number, number] = [0, 62, 82];
export const HARMONICS_TIER_DOWN: readonly [number, number, number] = [0, 52, 74];

export interface ScaleDegree {
  step: number;
  cents: number;
  name: string;
  short: string;
  weight: number;
}

export interface BeatClassification {
  signedCents: number;
  degree: ScaleDegree;
  deviation: number;
  consonance: number;
  isArtifact: boolean;
}

export interface RawBeat {
  beatIndex: number;
  prevRr: number;
  rr: number;
}

export interface BeatDiffResult {
  added: number;
  shouldReset: boolean;
}

export interface DominantIntervalInfo {
  name: string;
  cents: number;
  ratioPair: [number, number];
}

export interface OccupancyEntry {
  name: string;
  pct: number;
  cents: number;
}

export interface HarmonicSessionStats {
  beats: BeatClassification[];
  n: number;
  nValid: number;
  artifacts: number;
  localArtifactRate: number;
  consonance: number;
  dominant: DominantIntervalInfo | null;
  occupancyList: OccupancyEntry[];
  unisonPct: number;
  localRmssd: number | null;
  effectiveRmssd: number | null;
  lockPct: number;
  currentPureLockStreakBeats: number;
  longestPureLockStreakBeats: number;
  slowPct: number;
  speedPct: number;
  movedCount: number;
  isStandby: boolean;
  isWarmedUp: boolean;
  warmupPct: number;
  isRigidFlatRr: boolean;
  last: BeatClassification | null;
}

export interface CentHistogramModel {
  nBins: number;
  rangeCents: number;
  binCents: number;
  grid: Float32Array;
  counts: Float32Array;
  maxCount: number;
  totalPlotted: number;
  degreesInRange: ScaleDegree[];
}

export interface HistogramBinInspection {
  binIndex: number;
  loCents: number;
  hiCents: number;
  centerCents: number;
  count: number;
  pct: number;
  nearestDegree: ScaleDegree;
}

export type HarmonicsSourceMode = 'LIVE_HARDWARE' | 'SIMULATOR' | 'UNVERIFIED';

export type HarmonicsOperationalState =
  | 'STANDBY'
  | 'WARMUP'
  | 'STALE'
  | 'SQI_GATED'
  | 'RIGID_FLAT_RR'
  | 'PURE_LOCK'
  | 'CONSONANT'
  | 'OPEN';

export type HarmonicsProvenanceTag = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export interface HarmonicsProvenanceInput {
  isConnected?: boolean;
  isSimulating?: boolean;
  telemetrySource?: SensorSource;
  epochRejected?: boolean;
  artifactRate?: number;
  sanitizerValidPct?: number;
  localArtifactRate?: number;
  hasData: boolean;
  lastBeatWallMs: number;
  nowWallMs: number;
  isFrozen?: boolean;
  staleMs?: number;
}

export interface HarmonicsProvenance {
  sourceMode: HarmonicsSourceMode;
  isHardwareVerified: boolean;
  isSimulating: boolean;
  isFresh: boolean;
  signalNoisy: boolean;
  effectiveArtifactRate: number;
  canPersistRecords: boolean;
  rrProvenance: 'MEASURED' | 'MODEL';
  temperamentProvenance: 'MODEL';
  consonanceProvenance: 'EXPLORATORY';
}

export interface HarmonicsPersonalRecords {
  bestConsonancePct: number;
  bestLockPct: number;
  longestPureLockBeats: number;
  totalCleanBeats: number;
  updatedAt: number | null;
}

export const EMPTY_HARMONICS_RECORDS: HarmonicsPersonalRecords = {
  bestConsonancePct: 0,
  bestLockPct: 0,
  longestPureLockBeats: 0,
  totalCleanBeats: 0,
  updatedAt: null
};

const NAMES_12: readonly { name: string; short: string; weight: number }[] = [
  { name: 'Unison', short: 'P1', weight: 1.0 },
  { name: 'Minor 2nd', short: 'm2', weight: 0.35 },
  { name: 'Major 2nd', short: 'M2', weight: 0.55 },
  { name: 'Minor 3rd', short: 'm3', weight: 0.8 },
  { name: 'Major 3rd', short: 'M3', weight: 0.85 },
  { name: 'Perfect 4th', short: 'P4', weight: 0.9 },
  { name: 'Tritone', short: 'TT', weight: 0.25 },
  { name: 'Perfect 5th', short: 'P5', weight: 0.95 },
  { name: 'Minor 6th', short: 'm6', weight: 0.75 },
  { name: 'Major 6th', short: 'M6', weight: 0.8 },
  { name: 'Minor 7th', short: 'm7', weight: 0.55 },
  { name: 'Major 7th', short: 'M7', weight: 0.35 },
  { name: 'Octave', short: 'P8', weight: 1.0 }
];

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const ratioToCents = (r: number): number => 1200 * Math.log2(r);

const TABLES_12: Record<Exclude<TuningSystem, '19_EDO'>, number[]> = {
  JUST_INTONATION: [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8, 2].map(
    ratioToCents
  ),
  PYTHAGOREAN: [1, 256 / 243, 9 / 8, 32 / 27, 81 / 64, 4 / 3, 729 / 512, 3 / 2, 128 / 81, 27 / 16, 16 / 9, 243 / 128, 2].map(
    ratioToCents
  ),
  MEANTONE: [0, 76.0, 193.2, 310.3, 386.3, 503.4, 579.5, 696.6, 772.6, 889.7, 1006.8, 1082.9, 1200],
  WELL_TEMPERED: [0, 90.2, 192.2, 294.1, 390.2, 498.0, 588.3, 696.1, 792.2, 888.3, 996.1, 1092.2, 1200],
  '12_TET': Array.from({ length: 13 }, (_, i) => i * 100)
};

const DEGREE_CACHE = new Map<TuningSystem, ScaleDegree[]>();

const buildDegrees = (system: TuningSystem): ScaleDegree[] => {
  if (system === '19_EDO') {
    return Array.from({ length: 20 }, (_, i) => {
      const cents = (i * 1200) / 19;
      const nearest = Math.max(0, Math.min(12, Math.round(cents / 100)));
      const base = NAMES_12[nearest];
      const offset = cents - nearest * 100;
      const exact = Math.abs(offset) < 0.5;
      return {
        step: i,
        cents,
        name: i === 0 ? 'Unison' : i === 19 ? 'Octave' : `Step ${i}/19 (${exact ? '' : '~'}${base.short})`,
        short: i === 0 ? 'P1' : i === 19 ? 'P8' : `${i}\\19`,
        weight: Math.max(0.15, base.weight - Math.min(0.3, Math.abs(offset) / 120))
      };
    });
  }
  const table = TABLES_12[system] ?? TABLES_12.JUST_INTONATION;
  return table.map((cents, i) => ({ step: i, cents, ...NAMES_12[i] }));
};

export function getScaleDegrees(system: TuningSystem): ScaleDegree[] {
  let cached = DEGREE_CACHE.get(system);
  if (!cached) {
    cached = buildDegrees(system);
    DEGREE_CACHE.set(system, cached);
  }
  return cached;
}

export function classifyBeat(prevRr: number, rr: number, system: TuningSystem): BeatClassification {
  const degrees = getScaleDegrees(system);
  if (
    !Number.isFinite(prevRr) ||
    !Number.isFinite(rr) ||
    prevRr <= 0 ||
    rr <= 0
  ) {
    return {
      signedCents: 0,
      degree: degrees[0],
      deviation: 0,
      consonance: 0,
      isArtifact: true
    };
  }
  const signedCents = 1200 * Math.log2(rr / prevRr);
  const mag = Math.abs(signedCents);
  let best = degrees[0];
  let bestErr = Infinity;
  for (let i = 0; i < degrees.length; i++) {
    const d = degrees[i];
    const err = Math.abs(mag - d.cents);
    if (err < bestErr) {
      bestErr = err;
      best = d;
    }
  }
  const deviation = mag - best.cents;
  const isArtifact =
    mag > HARMONICS_ARTIFACT_CENTS ||
    prevRr < HARMONICS_MIN_RR_MS ||
    prevRr > HARMONICS_MAX_RR_MS ||
    rr < HARMONICS_MIN_RR_MS ||
    rr > HARMONICS_MAX_RR_MS;
  const precision = Math.max(0, Math.min(1, 1 - (Math.abs(deviation) - 5) / 45));
  const consonance = isArtifact ? 0 : Math.round(100 * best.weight * precision);
  return { signedCents, degree: best, deviation, consonance, isArtifact };
}

/**
 * Octave-carry-safe temperament snapper referenced to scientific C4 = 256 Hz.
 * Properly carries octave when snapping to the 1200 c octave degree (e.g. 511.95 Hz -> C5).
 */
export function snapToTemperamentSafe(hz: number, system: TuningSystem): { hz: number; note: string } {
  if (!(hz > 0) || !Number.isFinite(hz)) {
    return { hz: HARMONICS_REFERENCE_C_HZ, note: 'C4' };
  }
  const degrees = getScaleDegrees(system);
  const totalCents = 1200 * Math.log2(hz / HARMONICS_REFERENCE_C_HZ);
  const octave = Math.floor(totalCents / 1200);
  const within = totalCents - octave * 1200;
  let best = degrees[0];
  let bestErr = Infinity;
  for (let i = 0; i < degrees.length; i++) {
    const d = degrees[i];
    const err = Math.abs(within - d.cents);
    if (err < bestErr) {
      bestErr = err;
      best = d;
    }
  }
  const snapped = HARMONICS_REFERENCE_C_HZ * Math.pow(2, octave + best.cents / 1200);
  const semiTotal = Math.round(best.cents / 100);
  const octaveCarry = Math.floor(semiTotal / 12);
  const pc = ((semiTotal % 12) + 12) % 12;
  const noteOctave = octave + octaveCarry + 4;
  const micro = system === '19_EDO' && Math.abs(best.cents - semiTotal * 100) > 0.5;
  const name = `${micro ? '~' : ''}${NOTE_NAMES[pc]}${noteOctave}`;
  return { hz: snapped, note: micro ? `${name} (${best.step}\\19)` : name };
}

/** The root note is the mean heart rate of this long: several breaths, so it does not turn with each of them. */
const ROOT_SPAN_MS = 30_000;

/** Heart rate in Hz over the last 30 s of beat intervals (ms, oldest first), or null without a beat. */
export function rootRateHz(rrMs: readonly number[]): number | null {
  let span = 0;
  let beats = 0;
  for (let i = rrMs.length - 1; i >= 0 && span < ROOT_SPAN_MS; i--) {
    if (!(rrMs[i] >= HARMONICS_MIN_RR_MS && rrMs[i] <= HARMONICS_MAX_RR_MS)) continue;
    span += rrMs[i];
    beats++;
  }
  return beats > 0 ? (1000 * beats) / span : null;
}

/** How much nearer another note has to be before it takes over from the one that is sounding. */
const NOTE_HOLD_CENTS = 40;

/** The nearest note of the scale, held while the pitch wanders around the middle between two notes. */
export function snapToTemperamentHeld(
  hz: number,
  system: TuningSystem,
  sounding: { hz: number; note: string } | null
): { hz: number; note: string } {
  const nearest = snapToTemperamentSafe(hz, system);
  if (!sounding || !(hz > 0)) return nearest;
  const centsTo = (note: number) => Math.abs(1200 * Math.log2(hz / note));
  return centsTo(sounding.hz) - centsTo(nearest.hz) < NOTE_HOLD_CENTS ? sounding : nearest;
}

/**
 * Approximates a cent interval with a low-integer Lissajous frequency ratio [p, q].
 */
export function lissajousPair(cents: number): [number, number] {
  if (!Number.isFinite(cents)) return [1, 1];
  const r = Math.pow(2, Math.abs(cents) / 1200);
  let best: [number, number] = [1, 1];
  let bestErr = Infinity;
  for (let q = 1; q <= 16; q++) {
    const p = Math.round(r * q);
    if (p < q) continue;
    const err = Math.abs(1200 * Math.log2(p / q / r));
    const score = err + (p + q) * 0.6;
    if (score < bestErr) {
      bestErr = score;
      best = [p, q];
    }
  }
  return best;
}

/**
 * Unit-safe heart frequency recovery for HarmonicInterval fields.
 * SignalProcessing HarmonicAnalyzer reports true beat frequency in Hz (1000 / RR_ms, ~0.5..3.5 Hz),
 * whereas legacy callers may emit BPM (~30..210). Threshold > 10 separates both unambiguously.
 */
export function recoverHeartHzFromValue(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const hz = value > 10 ? value / 60 : value;
  const rrMs = 1000 / hz;
  if (rrMs < HARMONICS_MIN_RR_MS || rrMs > HARMONICS_MAX_RR_MS) return null;
  return hz;
}

export function recoverRrPairFromInterval(
  baseHz: number,
  targetHz: number
): { prevRr: number; rr: number } | null {
  const hz1 = recoverHeartHzFromValue(baseHz);
  const hz2 = recoverHeartHzFromValue(targetHz);
  if (hz1 === null || hz2 === null) return null;
  return { prevRr: 1000 / hz1, rr: 1000 / hz2 };
}

/**
 * Counts newly appended RR beats in growing or fixed-capacity ring buffers without
 * dropping consecutive identical (0 c Unison) beat pairs, and flags session resets
 * whenever the source array empties, shrinks, or is replaced wholesale.
 */
export function diffNewRrBeats(
  prevTail: readonly number[],
  prevLen: number,
  curr: readonly number[] | undefined,
  elapsedMs: number,
  maxBeats = HARMONICS_MAX_BEATS
): BeatDiffResult {
  if (!curr || curr.length < 2) {
    return { added: 0, shouldReset: prevLen > 0 || prevTail.length > 0 };
  }
  const n = curr.length;
  if (prevTail.length === 0) {
    return { added: Math.min(maxBeats, n - 1), shouldReset: false };
  }
  if (n < prevLen) {
    return { added: Math.min(maxBeats, n - 1), shouldReset: true };
  }

  const tLen = prevTail.length;

  if (n > prevLen) {
    const delta = n - prevLen;
    const overlap = Math.min(8, tLen, prevLen);
    let prefixMatches = overlap >= 2;
    if (prefixMatches) {
      for (let j = 0; j < overlap; j++) {
        if (Math.abs(prevTail[tLen - overlap + j] - curr[prevLen - overlap + j]) > 0.05) {
          prefixMatches = false;
          break;
        }
      }
    }
    if (!prefixMatches && overlap >= 2) {
      return { added: Math.min(maxBeats, n - 1), shouldReset: true };
    }
    return { added: Math.min(maxBeats, delta), shouldReset: false };
  }

  // Fixed-capacity rolling buffer (n === prevLen)
  const lastVal = curr[n - 1];
  let allIdentical = true;
  const checkStart = Math.max(0, n - 8);
  for (let i = checkStart; i < n; i++) {
    if (Math.abs(curr[i] - lastVal) > 0.05) {
      allIdentical = false;
      break;
    }
  }
  if (allIdentical && lastVal >= HARMONICS_MIN_RR_MS && lastVal <= HARMONICS_MAX_RR_MS) {
    const prevEndedSame = Math.abs(prevTail[tLen - 1] - lastVal) <= 0.05;
    if (!prevEndedSame) {
      return { added: Math.min(maxBeats, n - 1), shouldReset: true };
    }
    const count =
      elapsedMs >= lastVal * 0.75
        ? Math.min(8, Math.max(1, Math.round(elapsedMs / lastVal)))
        : 0;
    return { added: count, shouldReset: false };
  }

  // Check k = 0 (exact same tail -> no new beats arrived)
  const overlap0 = Math.min(10, tLen, n);
  if (overlap0 >= 3) {
    let sameTail = true;
    for (let j = 0; j < overlap0; j++) {
      if (Math.abs(prevTail[tLen - overlap0 + j] - curr[n - overlap0 + j]) > 0.05) {
        sameTail = false;
        break;
      }
    }
    if (sameTail) return { added: 0, shouldReset: false };
  }

  const maxShift = Math.min(16, tLen - 3, n - 3);
  for (let k = 1; k <= maxShift; k++) {
    const overlap = Math.min(10, tLen - k, n - k);
    if (overlap < 3) continue;
    let matched = true;
    for (let j = 0; j < overlap; j++) {
      if (Math.abs(prevTail[tLen - overlap + j] - curr[n - k - overlap + j]) > 0.05) {
        matched = false;
        break;
      }
    }
    if (matched) return { added: k, shouldReset: false };
  }

  // Tail completely replaced (e.g. simulator preset switch or stalled gap > maxShift)
  return { added: Math.min(maxBeats, n - 1), shouldReset: true };
}

/** An interval keeps the lead until another one has this many more of those steps. */
const LEAD_MARGIN_BEATS = 3;

/**
 * The interval most of the last steps land on. It is followed from the first beat on and handed
 * over with a margin: two intervals that are about as frequent would otherwise swap the name, the
 * tone and the orbit every few beats.
 */
function leadingDegree(valid: readonly BeatClassification[]): BeatClassification['degree'] | null {
  let lead: BeatClassification['degree'] | null = null;
  const counts = new Map<string, number>();
  const count = (name: string) => counts.get(name) ?? 0;
  for (let i = 0; i < valid.length; i++) {
    counts.set(valid[i].degree.name, count(valid[i].degree.name) + 1);
    if (i >= HARMONICS_RECENT_BEATS) {
      const gone = valid[i - HARMONICS_RECENT_BEATS].degree.name;
      counts.set(gone, count(gone) - 1);
    }
    for (let k = i; k >= 0 && k > i - HARMONICS_RECENT_BEATS; k--) {
      const rival = valid[k].degree;
      if (!lead || count(rival.name) >= count(lead.name) + LEAD_MARGIN_BEATS) lead = rival;
    }
  }
  return lead;
}

/**
 * Computes full harmonic interval statistics, 16-beat consonance EMA, occupancy,
 * lock streaks, and the psychophysiological consonance paradox guard (rigid flat RR).
 */
export function computeHarmonicStats(
  rawBeats: readonly RawBeat[],
  tuning: TuningSystem,
  diagnosticsRmssd?: number | null
): HarmonicSessionStats {
  const beats = rawBeats.map(b => classifyBeat(b.prevRr, b.rr, tuning));
  const valid: BeatClassification[] = [];
  let ema: number | null = null;
  let locked = 0;
  let currentStreak = 0;
  let longestStreak = 0;
  let slowing = 0;
  let speeding = 0;

  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (b.isArtifact) {
      currentStreak = 0;
      continue;
    }
    valid.push(b);
    ema = ema === null ? b.consonance : ema + HARMONICS_EMA_ALPHA * (b.consonance - ema);
    if (Math.abs(b.deviation) <= HARMONICS_LOCK_CENTS) {
      locked += 1;
      currentStreak += 1;
      if (currentStreak > longestStreak) longestStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
    if (b.signedCents > 0) slowing += 1;
    else if (b.signedCents < 0) speeding += 1;
  }

  // Recent 16-beat window for local artifact rate
  const recentAll = beats.slice(-HARMONICS_SMOOTH_BEATS);
  let recentArtifacts = 0;
  for (let i = 0; i < recentAll.length; i++) {
    if (recentAll[i].isArtifact) recentArtifacts += 1;
  }
  const localArtifactRate = recentAll.length >= HARMONICS_WARMUP_BEATS ? recentArtifacts / recentAll.length : 0;

  const lead = leadingDegree(valid);
  const dominant: DominantIntervalInfo | null =
    lead && { name: lead.name, cents: lead.cents, ratioPair: lissajousPair(lead.cents) };

  // Session occupancy across valid beats
  const occupancy = new Map<string, { count: number; cents: number }>();
  for (let i = 0; i < valid.length; i++) {
    const deg = valid[i].degree;
    const entry = occupancy.get(deg.name);
    if (entry) entry.count += 1;
    else occupancy.set(deg.name, { count: 1, cents: deg.cents });
  }
  // The five most frequent, in the order of the scale: ranked by share, two that are about as frequent
  // would swap rows every few beats
  const occupancyList: OccupancyEntry[] = [...occupancy.entries()]
    .map(([name, info]) => ({
      name,
      pct: (info.count / Math.max(1, valid.length)) * 100,
      cents: info.cents
    }))
    .sort((a, b) => b.pct - a.pct || a.cents - b.cents)
    .slice(0, 5)
    .sort((a, b) => a.cents - b.cents);

  const unisonCount = occupancy.get('Unison')?.count ?? 0;
  const unisonPct = valid.length ? (unisonCount / valid.length) * 100 : 0;
  const lockPct = valid.length ? (locked / valid.length) * 100 : 0;
  const movedCount = slowing + speeding;
  const slowPct = movedCount > 0 ? (slowing / movedCount) * 100 : 0;
  const speedPct = movedCount > 0 ? (speeding / movedCount) * 100 : 0;

  // Local RMSSD over recent clean beat pairs (fallback when diagnostics.rmssd is absent)
  const rawSlice = rawBeats.slice(-30);
  let sqDiffSum = 0;
  let sqDiffN = 0;
  for (let i = 0; i < rawSlice.length; i++) {
    const rb = rawSlice[i];
    if (
      rb.prevRr < HARMONICS_MIN_RR_MS ||
      rb.prevRr > HARMONICS_MAX_RR_MS ||
      rb.rr < HARMONICS_MIN_RR_MS ||
      rb.rr > HARMONICS_MAX_RR_MS
    ) {
      continue;
    }
    const diff = rb.rr - rb.prevRr;
    if (Math.abs(diff) <= 350) {
      sqDiffSum += diff * diff;
      sqDiffN += 1;
    }
  }
  const localRmssd = sqDiffN >= HARMONICS_WARMUP_BEATS ? Math.sqrt(sqDiffSum / sqDiffN) : null;
  const effectiveRmssd =
    typeof diagnosticsRmssd === 'number' && Number.isFinite(diagnosticsRmssd) && diagnosticsRmssd > 0
      ? diagnosticsRmssd
      : localRmssd;

  const isStandby = valid.length === 0;
  const isWarmedUp = valid.length >= HARMONICS_WARMUP_BEATS;
  const warmupPct = Math.min(100, (valid.length / HARMONICS_WARMUP_BEATS) * 100);

  // Psychophysiological consonance paradox guard: rigidly flat RR (RMSSD < 15 ms) elevates
  // Unison occupancy via autonomic rigidity rather than healthy vagal resonance.
  const isRigidFlatRr =
    isWarmedUp &&
    effectiveRmssd !== null &&
    effectiveRmssd > 0 &&
    effectiveRmssd < HARMONICS_RIGID_RMSSD_MS &&
    (unisonPct >= 45 || dominant?.name === 'Unison' || lockPct >= 60);

  return {
    beats,
    n: beats.length,
    nValid: valid.length,
    artifacts: beats.length - valid.length,
    localArtifactRate,
    consonance: ema ?? 0,
    dominant,
    occupancyList,
    unisonPct,
    localRmssd,
    effectiveRmssd,
    lockPct,
    currentPureLockStreakBeats: currentStreak,
    longestPureLockStreakBeats: longestStreak,
    slowPct,
    speedPct,
    movedCount,
    isStandby,
    isWarmedUp,
    warmupPct,
    isRigidFlatRr,
    last: beats.length ? beats[beats.length - 1] : null
  };
}

/**
 * Pre-computes the signed cent histogram outside the 60 fps canvas render loop.
 */
export function computeCentHistogram(
  beats: readonly BeatClassification[],
  tuning: TuningSystem,
  rangeCents = HARMONICS_HIST_RANGE,
  binCents = HARMONICS_HIST_BIN
): CentHistogramModel {
  const nBins = Math.max(2, Math.round((2 * rangeCents) / binCents));
  const grid = new Float32Array(nBins);
  const counts = new Float32Array(nBins);
  for (let i = 0; i < nBins; i++) {
    grid[i] = -rangeCents + (i + 0.5) * binCents;
  }
  let totalPlotted = 0;
  for (let i = 0; i < beats.length; i++) {
    const bt = beats[i];
    if (bt.isArtifact || !Number.isFinite(bt.signedCents)) continue;
    const c = Math.max(-rangeCents, Math.min(rangeCents - 0.001, bt.signedCents));
    const idx = Math.max(0, Math.min(nBins - 1, Math.floor((c + rangeCents) / binCents)));
    counts[idx] += 1;
    totalPlotted += 1;
  }
  let maxCount = 1;
  for (let i = 0; i < nBins; i++) {
    if (counts[i] > maxCount) maxCount = counts[i];
  }
  const degreesInRange = getScaleDegrees(tuning).filter(d => d.cents <= rangeCents);
  return {
    nBins,
    rangeCents,
    binCents,
    grid,
    counts,
    maxCount,
    totalPlotted,
    degreesInRange
  };
}

/**
 * Inspects a single histogram bin for interactive hover readout.
 */
export function inspectHistogramBin(
  binIndex: number,
  hist: CentHistogramModel,
  tuning: TuningSystem
): HistogramBinInspection | null {
  if (binIndex < 0 || binIndex >= hist.nBins) return null;
  const centerCents = hist.grid[binIndex];
  const loCents = -hist.rangeCents + binIndex * hist.binCents;
  const hiCents = loCents + hist.binCents;
  const count = hist.counts[binIndex];
  const pct = hist.totalPlotted > 0 ? (count / hist.totalPlotted) * 100 : 0;
  const mag = Math.abs(centerCents);
  const degrees = getScaleDegrees(tuning);
  let nearestDegree = degrees[0];
  let bestErr = Infinity;
  for (let i = 0; i < degrees.length; i++) {
    const err = Math.abs(mag - degrees[i].cents);
    if (err < bestErr) {
      bestErr = err;
      nearestDegree = degrees[i];
    }
  }
  return { binIndex, loCents, hiCents, centerCents, count, pct, nearestDegree };
}

/**
 * Hysteresis consonance tier (0 = Open, 1 = Consonant, 2 = Pure Lock).
 */
export function computeHysteresisTier(
  prevTier: 0 | 1 | 2,
  consonance: number,
  resetToZero: boolean
): 0 | 1 | 2 {
  if (resetToZero || !Number.isFinite(consonance)) return 0;
  let t: number = prevTier;
  while (t < 2 && consonance >= HARMONICS_TIER_UP[t + 1]) t++;
  while (t > 0 && consonance < HARMONICS_TIER_DOWN[t]) t--;
  return Math.max(0, Math.min(2, t)) as 0 | 1 | 2;
}

/**
 * Resolves strict data provenance, freshness, SQI gate, and hardware-only persistence rights.
 * Never labels simulated or unverified/disconnected streams as Polar H10 MEASURED.
 */
export function resolveHarmonicsProvenance(input: HarmonicsProvenanceInput): HarmonicsProvenance {
  const effectiveSimulating =
    input.isSimulating !== undefined
      ? Boolean(input.isSimulating)
      : input.telemetrySource === 'SIMULATOR';

  const effectiveConnected =
    input.isConnected !== undefined
      ? Boolean(input.isConnected)
      : input.telemetrySource === 'POLAR_H10_PMD' || input.telemetrySource === 'BLE_HRM';

  const isHardwareVerified = effectiveConnected && !effectiveSimulating;
  const sourceMode: HarmonicsSourceMode = effectiveSimulating
    ? 'SIMULATOR'
    : isHardwareVerified
      ? 'LIVE_HARDWARE'
      : 'UNVERIFIED';

  const sanitizerRate =
    typeof input.sanitizerValidPct === 'number' && Number.isFinite(input.sanitizerValidPct)
      ? Math.max(0, Math.min(1, 1 - input.sanitizerValidPct / 100))
      : 0;
  const propRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? Math.max(0, Math.min(1, input.artifactRate))
      : 0;
  const localRate =
    typeof input.localArtifactRate === 'number' && Number.isFinite(input.localArtifactRate)
      ? Math.max(0, Math.min(1, input.localArtifactRate))
      : 0;
  const effectiveArtifactRate = Math.max(propRate, sanitizerRate, localRate);

  const signalNoisy =
    Boolean(input.epochRejected) || effectiveArtifactRate > HARMONICS_ARTIFACT_GATE_THRESHOLD;

  const staleLimit = input.staleMs ?? HARMONICS_SIGNAL_STALE_MS;
  const isFresh = input.isFrozen
    ? input.hasData
    : input.hasData && input.lastBeatWallMs > 0 && input.nowWallMs - input.lastBeatWallMs <= staleLimit;

  const canPersistRecords = isHardwareVerified && isFresh && !signalNoisy;

  return {
    sourceMode,
    isHardwareVerified,
    isSimulating: effectiveSimulating,
    isFresh,
    signalNoisy,
    effectiveArtifactRate,
    canPersistRecords,
    rrProvenance: isHardwareVerified ? 'MEASURED' : 'MODEL',
    temperamentProvenance: 'MODEL',
    consonanceProvenance: 'EXPLORATORY'
  };
}

export function evaluateHarmonicsState(
  stats: Pick<HarmonicSessionStats, 'n' | 'isWarmedUp' | 'isRigidFlatRr'>,
  provenance: Pick<HarmonicsProvenance, 'isFresh' | 'signalNoisy'>,
  tier: 0 | 1 | 2
): HarmonicsOperationalState {
  if (stats.n === 0) return 'STANDBY';
  if (!provenance.isFresh) return 'STALE';
  if (provenance.signalNoisy) return 'SQI_GATED';
  if (!stats.isWarmedUp) return 'WARMUP';
  if (stats.isRigidFlatRr) return 'RIGID_FLAT_RR';
  if (tier === 2) return 'PURE_LOCK';
  if (tier === 1) return 'CONSONANT';
  return 'OPEN';
}

export function loadHarmonicsRecords(): HarmonicsPersonalRecords {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...EMPTY_HARMONICS_RECORDS };
    }
    const raw = window.localStorage.getItem(HARMONICS_RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_HARMONICS_RECORDS };
    const parsed = JSON.parse(raw);
    return {
      bestConsonancePct: Number.isFinite(parsed?.bestConsonancePct)
        ? Math.max(0, Math.min(100, parsed.bestConsonancePct))
        : 0,
      bestLockPct: Number.isFinite(parsed?.bestLockPct)
        ? Math.max(0, Math.min(100, parsed.bestLockPct))
        : 0,
      longestPureLockBeats: Number.isFinite(parsed?.longestPureLockBeats)
        ? Math.max(0, Math.floor(parsed.longestPureLockBeats))
        : 0,
      totalCleanBeats: Number.isFinite(parsed?.totalCleanBeats)
        ? Math.max(0, Math.floor(parsed.totalCleanBeats))
        : 0,
      updatedAt: Number.isFinite(parsed?.updatedAt) ? parsed.updatedAt : null
    };
  } catch {
    return { ...EMPTY_HARMONICS_RECORDS };
  }
}

export function saveHarmonicsRecords(records: HarmonicsPersonalRecords): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(HARMONICS_RECORDS_STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function clearHarmonicsRecords(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(HARMONICS_RECORDS_STORAGE_KEY);
    }
  } catch {
    // storage unavailable
  }
}

export interface HarmonicsRecordSample {
  nValid: number;
  newCleanBeats: number;
  consonance: number;
  lockPct: number;
  currentPureLockStreakBeats: number;
  isRigidFlatRr: boolean;
  nowMs?: number;
}

/**
 * Pure merge for hardware-only Personal Harmonic Records.
 * Strictly blocks all mutations when `canPersist` is false (demo, disconnected,
 * stale, or SQI-gated) or when `isRigidFlatRr` is active.
 */
export function mergeHarmonicsRecord(
  prev: HarmonicsPersonalRecords,
  sample: HarmonicsRecordSample,
  canPersist: boolean
): { records: HarmonicsPersonalRecords; changed: boolean } {
  if (!canPersist || sample.isRigidFlatRr || sample.nValid < HARMONICS_WARMUP_BEATS) {
    return { records: prev, changed: false };
  }
  let changed = false;
  const next: HarmonicsPersonalRecords = { ...prev };

  if (sample.newCleanBeats > 0) {
    next.totalCleanBeats += Math.floor(sample.newCleanBeats);
    changed = true;
  }
  if (sample.currentPureLockStreakBeats > next.longestPureLockBeats) {
    next.longestPureLockBeats = sample.currentPureLockStreakBeats;
    changed = true;
  }
  if (sample.nValid >= HARMONICS_PR_MIN_BEATS) {
    const cons = Math.max(0, Math.min(100, Math.round(sample.consonance)));
    const lock = Math.max(0, Math.min(100, Math.round(sample.lockPct)));
    if (cons > next.bestConsonancePct) {
      next.bestConsonancePct = cons;
      changed = true;
    }
    if (lock > next.bestLockPct) {
      next.bestLockPct = lock;
      changed = true;
    }
  }
  if (changed) {
    next.updatedAt = sample.nowMs ?? Date.now();
  }
  return { records: next, changed };
}
