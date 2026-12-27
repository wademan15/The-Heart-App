/**
 * Pure DSP, unified Breath Pacer linkage, SQI/freshness/hardware persistence gating,
 * beat-stream diffing, and 4 Hz superfluid trace resampling for Resonance Frequency Tuner.
 *
 * Zero DOM/window/localStorage dependencies so every function runs cleanly in Node unit tests.
 */

import type { BreathPhase } from '../types.ts';
import type { DockedBreathSnapshot } from './breathSessionBridge.ts';
import type { PersonalResonanceProfile } from './resonanceProfileStore.ts';
import {
  analyzeStep,
  compositeScores,
  pickResonance,
  QUALITY_THRESHOLD,
  type Beat,
  type ResonanceOutcome,
  type StepAnalysis
} from './resonanceAnalysis.ts';
import { smoothGaussian1D } from './superfluidSpectrum.ts';

export { QUALITY_THRESHOLD };
export type { Beat, ResonanceOutcome, StepAnalysis };

export type ResonanceScanState = 'IDLE' | 'SCANNING' | 'COMPLETE' | 'NO_SIGNAL';
export type ResonanceScanPass = 'sweep' | 'refine';

export const RESONANCE_STEPS: readonly number[] = [7.0, 6.5, 6.0, 5.5, 5.0, 4.5];

/** Tried only when the slowest step wins, because then the best pace may be slower still. */
export const SLOWEST_PACE = 4.0;

/** The next pace once every planned one is measured, or null when the winner has a slower neighbour already. */
export function paceBelowWinner(winner: number | null | undefined, tried: readonly number[]): number | null {
  const slowest = Math.min(...tried);
  return winner === slowest && slowest > SLOWEST_PACE && slowest <= 4.5 ? SLOWEST_PACE : null;
}

export interface ResonanceProtocolPreset {
  id: 'quick' | 'standard' | 'clinical';
  label: string;
  intuitiveLabel: string;
  stepSec: number;
}

export const RESONANCE_PROTOCOL_PRESETS: readonly ResonanceProtocolPreset[] = [
  { id: 'quick', label: 'Quick · 1m', intuitiveLabel: 'Quick (1m/pace)', stepSec: 60 },
  { id: 'standard', label: 'Standard · 2m', intuitiveLabel: 'Standard (2m/pace)', stepSec: 120 },
  { id: 'clinical', label: 'Clinical · 3m', intuitiveLabel: 'Deep (3m/pace)', stepSec: 180 }
];

export const RESONANCE_SIGNAL_STALE_MS = 8000;
export const RESONANCE_SQI_ARTIFACT_LIMIT = 0.20;
export const RESONANCE_SQI_MAX_STEP_REJECT_FRAC = 0.35;
export const RESONANCE_MIN_LIVE_BEATS = 6;
export const RESONANCE_TRACE_WINDOW_SEC = 45;
export const RESONANCE_TRACE_FS = 4;

export interface ResonanceStepResult {
  frequency: number;
  pass: ResonanceScanPass;
  analysis: StepAnalysis;
  valid: boolean;
  retried: boolean;
  sqiRejectedFrac: number;
  /** Composite resonance score 0..1 (recomputed across all valid steps). */
  score: number;
}

export interface QueuedResonanceStep {
  frequency: number;
  pass: ResonanceScanPass;
  retry: boolean;
}

export interface PacerStateInput {
  phase: BreathPhase;
  progress: number;
  timeLeft: number;
  totalProgress: number;
}

export interface BreathConfigInput {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

export interface LinkedBreathPacer {
  volume01: number;
  phase: 'INHALE' | 'EXHALE';
  phaseLabel: string;
  rateBpm: number;
  metaText: string;
  source: 'BRIDGE' | 'PROPS';
}

export type ResonancePersistenceBlockReason =
  | 'NONE'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'SQI_GATED'
  | 'TAINTED_SWEEP';

export type ResonanceMetricProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export interface ResonanceGateState {
  hasBeats: boolean;
  isSignalFresh: boolean;
  effectiveArtifactRate: number;
  signalNoisy: boolean;
  canPersistHardware: boolean;
  persistenceBlockReason: ResonancePersistenceBlockReason;
  directProvenance: 'MEASURED' | 'MODEL';
}

export interface UniformHrSeries {
  hr: Float64Array;
  valid: Uint8Array;
  validCount: number;
  minHr: number;
  maxHr: number;
  meanHr: number;
  endMs: number;
  lastValidMs: number;
  fs: number;
  windowSec: number;
}

export interface ProfileCurvePoint {
  frequency: number;
  score: number;
  rsaAmplitude: number;
  lfPower: number;
  smoothness: number;
  isBest: boolean;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/** Settle window discarded at the start of each step while the baroreflex loop adapts. */
export function settleMsFor(stepSec: number): number {
  if (!Number.isFinite(stepSec) || stepSec <= 0) return 0;
  return Math.min(20000, stepSec * 250);
}

/**
 * Diffs consecutive rolling RR-interval arrays and signals an explicit reset
 * whenever the input array empties (sensor disconnect / mode reset).
 */
export function diffNewRrIntervals(
  prev: readonly number[],
  cur: readonly number[],
  maxBatch = 10,
  elapsedMs = 0
): { fresh: number[]; reset: boolean } {
  if (cur.length === 0) {
    return { fresh: [], reset: prev.length > 0 };
  }
  if (cur === prev) {
    return { fresh: [], reset: false };
  }

  let newCount = 0;
  if (prev.length === 0) {
    newCount = Math.min(cur.length, 3);
  } else if (cur.length > prev.length && cur[prev.length - 1] === prev[prev.length - 1]) {
    newCount = cur.length - prev.length;
  } else {
    // Fixed-capacity rolling buffer: guard constant-tail buffers before tail substring match
    const lastVal = cur[cur.length - 1];
    let constantTail = cur.length >= 6 && prev.length >= 4 && cur.length === prev.length;
    if (constantTail) {
      for (let i = cur.length - 6; i < cur.length; i++) {
        if (Math.abs(cur[i] - lastVal) > 0.05) {
          constantTail = false;
          break;
        }
      }
    }
    if (constantTail && Math.abs(prev[prev.length - 1] - lastVal) <= 0.05) {
      newCount =
        elapsedMs >= lastVal * 0.75
          ? Math.min(maxBatch, Math.max(1, Math.round(elapsedMs / lastVal)))
          : 1;
    } else {
      const k = Math.min(4, prev.length, cur.length);
      let found = -1;
      for (let j = cur.length - 1; j >= k - 1; j--) {
        let ok = true;
        for (let m = 0; m < k; m++) {
          if (cur[j - (k - 1) + m] !== prev[prev.length - k + m]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          found = j;
          break;
        }
      }
      if (found === cur.length - 1) {
        newCount = 0;
      } else if (found >= 0) {
        newCount = cur.length - 1 - found;
      } else {
        newCount = 1;
      }
    }
  }

  const clampedCount = Math.max(0, Math.min(maxBatch, newCount));
  if (clampedCount === 0) {
    return { fresh: [], reset: false };
  }
  return { fresh: cur.slice(-clampedCount), reset: false };
}

/**
 * Evaluates live signal freshness, SQI artifact gating, hardware persistence safety,
 * and metric provenance (never labeling simulated or disconnected data as MEASURED).
 */
export function evaluateResonanceGate(params: {
  beatsCount: number;
  elapsedSinceLastBeatMs: number;
  isSimulating: boolean;
  isConnected?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  diagnosticsEpochRejected?: boolean;
  diagnosticsValidEpochPct?: number;
  sweepTainted?: boolean;
}): ResonanceGateState {
  const hasBeats = params.beatsCount > 0;
  const isSignalFresh =
    hasBeats &&
    Number.isFinite(params.elapsedSinceLastBeatMs) &&
    params.elapsedSinceLastBeatMs >= 0 &&
    params.elapsedSinceLastBeatMs <= RESONANCE_SIGNAL_STALE_MS;

  const effectiveEpochRejected = Boolean(params.epochRejected || params.diagnosticsEpochRejected);
  let effectiveArtifactRate = 0;
  if (params.artifactRate !== undefined && Number.isFinite(params.artifactRate)) {
    effectiveArtifactRate = clamp(params.artifactRate, 0, 1);
  } else if (
    params.diagnosticsValidEpochPct !== undefined &&
    Number.isFinite(params.diagnosticsValidEpochPct)
  ) {
    effectiveArtifactRate = clamp(1 - params.diagnosticsValidEpochPct / 100, 0, 1);
  }

  const signalNoisy =
    effectiveEpochRejected || effectiveArtifactRate > RESONANCE_SQI_ARTIFACT_LIMIT;

  let persistenceBlockReason: ResonancePersistenceBlockReason = 'NONE';
  if (params.isSimulating) {
    persistenceBlockReason = 'SIMULATING';
  } else if (params.isConnected === false) {
    persistenceBlockReason = 'DISCONNECTED';
  } else if (params.sweepTainted) {
    persistenceBlockReason = 'TAINTED_SWEEP';
  } else if (signalNoisy) {
    persistenceBlockReason = 'SQI_GATED';
  }

  const canPersistHardware = persistenceBlockReason === 'NONE';
  const directProvenance: 'MEASURED' | 'MODEL' =
    params.isSimulating || params.isConnected === false ? 'MODEL' : 'MEASURED';

  return {
    hasBeats,
    isSignalFresh,
    effectiveArtifactRate,
    signalNoisy,
    canPersistHardware,
    persistenceBlockReason,
    directProvenance
  };
}

/**
 * Resolves provenance explicitly for each telemetry card type.
 */
export function resolveResonanceProvenance(
  kind: 'DIRECT_SIGNAL' | 'MODEL' | 'EXPLORATORY',
  isConnected: boolean | undefined,
  isSimulating: boolean
): ResonanceMetricProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  if (isSimulating || isConnected === false) return 'MODEL';
  return 'MEASURED';
}

/**
 * Reads the single unified central Breath Pacer from `breathSessionBridge` or optional App props.
 * Returns `null` when the central Breath Pacer is not running.
 */
export function resolveLinkedBreathPacer(params: {
  bridgeSnap: DockedBreathSnapshot | null;
  isPacerRunning?: boolean;
  pacerState?: PacerStateInput;
  breathConfig?: BreathConfigInput;
}): LinkedBreathPacer | null {
  const { bridgeSnap, isPacerRunning, pacerState, breathConfig } = params;

  if (bridgeSnap && bridgeSnap.isRunning && Number.isFinite(bridgeSnap.orbScale)) {
    const volume01 = clamp((bridgeSnap.orbScale - 0.30) / 0.70, 0, 1);
    let rateBpm = 0;
    if (
      typeof bridgeSnap.rateBpm === 'number' &&
      Number.isFinite(bridgeSnap.rateBpm) &&
      bridgeSnap.rateBpm > 0
    ) {
      rateBpm = bridgeSnap.rateBpm;
    } else {
      const m = /([\d.]+)\s*\/m/.exec(bridgeSnap.metaText || '');
      rateBpm = m ? parseFloat(m[1]) : 0;
    }
    const phaseLabel = bridgeSnap.phaseLabel || 'Breathing';
    const phase: 'INHALE' | 'EXHALE' = /exhale|empty/i.test(phaseLabel) ? 'EXHALE' : 'INHALE';
    return {
      volume01,
      phase,
      phaseLabel,
      rateBpm,
      metaText: bridgeSnap.metaText || (rateBpm > 0 ? `${rateBpm.toFixed(1)}/m` : 'Breath Pacer'),
      source: 'BRIDGE'
    };
  }

  if (isPacerRunning && pacerState && breathConfig) {
    const p = clamp(pacerState.progress, 0, 1);
    let volume01 = 0.5;
    if (pacerState.phase === 'Inhale') {
      volume01 = 0.5 - 0.5 * Math.cos(Math.PI * p);
    } else if (pacerState.phase === 'Hold (Full)') {
      volume01 = 1.0;
    } else if (pacerState.phase === 'Exhale') {
      volume01 = 0.5 + 0.5 * Math.cos(Math.PI * p);
    } else {
      volume01 = 0.0;
    }
    const cycleSec =
      breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
    const rateBpm = cycleSec > 0 ? 60 / cycleSec : 6.0;
    const phase: 'INHALE' | 'EXHALE' =
      pacerState.phase === 'Exhale' || pacerState.phase === 'Hold (Empty)' ? 'EXHALE' : 'INHALE';
    return {
      volume01,
      phase,
      phaseLabel: pacerState.phase,
      rateBpm,
      metaText: `${rateBpm.toFixed(1)}/m`,
      source: 'PROPS'
    };
  }

  return null;
}

/**
 * Smooth asymmetric raised-cosine breath guide for arbitrary inhale fraction (e.g. 0.50 or 0.40).
 * Used strictly as a visual guide when a sweep runs without an active central Breath Pacer runner.
 */
export function pacedBreathVolumeAt(
  elapsedSec: number,
  rateBpm: number,
  inhaleFrac = 0.5
): { volume01: number; phase: 'INHALE' | 'EXHALE'; phaseProgress: number; cycleProgress: number } {
  const safeRate = clamp(rateBpm, 3.0, 15.0);
  const safeInhale = clamp(inhaleFrac, 0.25, 0.75);
  const cycleSec = 60 / safeRate;
  const raw = (((elapsedSec % cycleSec) + cycleSec) % cycleSec) / cycleSec;
  if (raw < safeInhale) {
    const pp = raw / safeInhale;
    return {
      volume01: 0.5 - 0.5 * Math.cos(Math.PI * pp),
      phase: 'INHALE',
      phaseProgress: pp,
      cycleProgress: raw
    };
  }
  const pp = (raw - safeInhale) / (1 - safeInhale);
  return {
    volume01: 0.5 + 0.5 * Math.cos(Math.PI * pp),
    phase: 'EXHALE',
    phaseProgress: pp,
    cycleProgress: raw
  };
}

/**
 * Evaluates a single resonance sweep step with explicit SQI rejection protection.
 * Beats collected while SQI was gated are excluded upstream; `sqiGatedMs` additionally
 * prevents steps with >35% SQI downtime from falsely passing the quality gate.
 */
export function evaluateResonanceStep(
  beats: Beat[],
  breathBpm: number,
  windowMs: number,
  sqiGatedMs = 0,
  breathSamples?: readonly { t: number; v: number }[]
): { analysis: StepAnalysis; valid: boolean; sqiRejectedFrac: number } {
  const safeWindow = Math.max(1, windowMs);
  const analysis = analyzeStep(beats, breathBpm, safeWindow, breathSamples);
  const sqiRejectedFrac = clamp(sqiGatedMs / safeWindow, 0, 1);
  const valid =
    analysis.quality >= QUALITY_THRESHOLD &&
    analysis.cycles >= 2 &&
    sqiRejectedFrac <= RESONANCE_SQI_MAX_STEP_REJECT_FRAC;
  return { analysis, valid, sqiRejectedFrac };
}

/**
 * Recomputes normalized composite scores across all steps and resolves parabolic peak + confidence.
 */
export function rescoreResonanceSteps(
  list: ResonanceStepResult[]
): { list: ResonanceStepResult[]; outcome: ResonanceOutcome | null } {
  const scores = compositeScores(list);
  const next = list.map(r => ({
    ...r,
    score: scores.get(r.frequency) ?? 0
  }));

  const byFreq = new Map<number, ResonanceStepResult>();
  for (const r of next) {
    const ex = byFreq.get(r.frequency);
    if (!ex || r.score > ex.score) {
      byFreq.set(r.frequency, r);
    }
  }
  return { list: next, outcome: pickResonance([...byFreq.values()]) };
}

/**
 * Builds the +-0.25 BPM refinement steps around the coarse winner, skipping out-of-range
 * or already-measured frequencies.
 */
export function buildRefineSteps(
  bestFreq: number,
  measuredFreqs: ReadonlySet<number>
): QueuedResonanceStep[] {
  const candidates = [
    Math.round((bestFreq - 0.25) * 100) / 100,
    Math.round((bestFreq + 0.25) * 100) / 100
  ];
  return candidates
    .filter(f => f >= 4.0 && f <= 7.5 && !measuredFreqs.has(f))
    .map(f => ({ frequency: f, pass: 'refine' as ResonanceScanPass, retry: false }));
}

/**
 * Builds a canonical shared `PersonalResonanceProfile` payload from a completed sweep.
 */
export function buildProfileFromSweep(
  outcome: ResonanceOutcome,
  results: readonly ResonanceStepResult[],
  exhaleRatio: number,
  timestamp = Date.now()
): PersonalResonanceProfile {
  return {
    rateBpm: outcome.refined,
    exhaleRatio: clamp(exhaleRatio, 0.4, 0.75),
    source: 'RESONANCE_TUNER',
    timestamp,
    steps: results
      .filter(r => r.valid)
      .map(r => ({
        rateBpm: r.frequency,
        swingBpm: r.analysis.rsaAmplitude,
        lockScore: Math.round(clamp(r.analysis.smoothness * 100, 0, 100)),
        lfPower: r.analysis.lfPower,
        samples: r.analysis.beats,
        composite: r.score
      }))
  };
}

/**
 * Converts a synced `PersonalResonanceProfile` (from Mayer Wave or Resonance Tuner)
 * into normalized 0..1 curve bars for idle display on the response plot.
 */
export function profileToCurveDisplaySteps(
  profile: PersonalResonanceProfile | null
): ProfileCurvePoint[] {
  if (!profile || !profile.steps || profile.steps.length === 0) return [];
  const validSteps = profile.steps
    .filter(s => Number.isFinite(s.rateBpm) && s.rateBpm >= 4.0 && s.rateBpm <= 7.5)
    .sort((a, b) => b.rateBpm - a.rateBpm);
  if (validSteps.length === 0) return [];

  const maxComp = Math.max(1e-6, ...validSteps.map(s => Math.max(0, s.composite)));
  let bestRate = profile.rateBpm;
  let closestDist = Infinity;
  for (const s of validSteps) {
    const d = Math.abs(s.rateBpm - profile.rateBpm);
    if (d < closestDist) {
      closestDist = d;
      bestRate = s.rateBpm;
    }
  }

  return validSteps.map(s => ({
    frequency: s.rateBpm,
    score: clamp(Math.max(0, s.composite) / maxComp, 0, 1),
    rsaAmplitude: Math.max(0, s.swingBpm),
    lfPower: Math.max(0, s.lfPower),
    smoothness: clamp(s.lockScore / 100, 0, 1),
    isBest: Math.abs(s.rateBpm - bestRate) < 0.01
  }));
}

/**
 * Resamples irregular beat timestamps onto a uniform `fs` Hz grid over `[endMs - windowSec*1000, endMs]`
 * and applies zero-phase Gaussian smoothing over each contiguous segment (display-only, cached per beat).
 * Never bridges gaps > 3.5 s so dropouts remain honest.
 */
export function resampleBeatsToUniformHr(
  beats: readonly Beat[],
  endMs: number,
  windowSec = RESONANCE_TRACE_WINDOW_SEC,
  fs = RESONANCE_TRACE_FS
): UniformHrSeries {
  const nCols = Math.max(8, Math.round(windowSec * fs) + 1);
  const hr = new Float64Array(nCols);
  const valid = new Uint8Array(nCols);
  const startMs = endMs - windowSec * 1000;

  const clean: { t: number; hr: number }[] = [];
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (!Number.isFinite(b.t) || !Number.isFinite(b.rr) || b.rr < 300 || b.rr > 2000) continue;
    if (b.t < startMs - 4000 || b.t > endMs + 2000) continue;
    clean.push({ t: b.t, hr: 60000 / b.rr });
  }

  if (clean.length < 2) {
    return {
      hr,
      valid,
      validCount: 0,
      minHr: 55,
      maxHr: 75,
      meanHr: 65,
      endMs,
      lastValidMs: 0,
      fs,
      windowSec
    };
  }

  // Keep only the latest contiguous segment after any >3.5 s sensor dropout
  // so WaveformFluid always receives a continuous suffix with zero interior gaps.
  let segFirstIdx = 0;
  for (let i = clean.length - 1; i >= 1; i--) {
    if (clean[i].t - clean[i - 1].t > 3500) {
      segFirstIdx = i;
      break;
    }
  }
  const active = segFirstIdx > 0 ? clean.slice(segFirstIdx) : clean;
  if (active.length < 2) {
    return {
      hr,
      valid,
      validCount: 0,
      minHr: 55,
      maxHr: 75,
      meanHr: 65,
      endMs,
      lastValidMs: 0,
      fs,
      windowSec
    };
  }

  const lastValidMs = Math.min(endMs, active[active.length - 1].t);
  const dtMs = 1000 / fs;
  let bi = 0;
  let validCount = 0;
  let firstValidCol = nCols;
  let lastValidCol = -1;
  for (let k = 0; k < nCols; k++) {
    const tk = startMs + k * dtMs;
    if (tk < active[0].t || tk > lastValidMs) continue;
    while (bi < active.length - 2 && active[bi + 1].t < tk) bi++;
    const b0 = active[bi];
    const b1 = active[Math.min(bi + 1, active.length - 1)];
    const gap = b1.t - b0.t;
    if (gap <= 0 || gap > 3500) continue;
    const frac = clamp((tk - b0.t) / gap, 0, 1);
    hr[k] = b0.hr + (b1.hr - b0.hr) * frac;
    valid[k] = 1;
    if (firstValidCol === nCols) firstValidCol = k;
    lastValidCol = k;
    validCount++;
  }

  if (validCount < 2 || lastValidCol <= firstValidCol) {
    return {
      hr,
      valid,
      validCount: 0,
      minHr: 55,
      maxHr: 75,
      meanHr: 65,
      endMs,
      lastValidMs: 0,
      fs,
      windowSec
    };
  }

  // Zero-phase Gaussian smooth over the contiguous valid segment (sigma = 1.2 samples = 0.30 s @ 4 Hz)
  const segLen = lastValidCol - firstValidCol + 1;
  if (segLen >= 4) {
    const sub = hr.subarray(firstValidCol, lastValidCol + 1);
    const sm = smoothGaussian1D(sub, 1.2);
    for (let i = 0; i < segLen; i++) hr[firstValidCol + i] = sm[i];
  }

  let minHr = Infinity;
  let maxHr = -Infinity;
  let sumHr = 0;
  for (let k = firstValidCol; k <= lastValidCol; k++) {
    const v = hr[k];
    if (v < minHr) minHr = v;
    if (v > maxHr) maxHr = v;
    sumHr += v;
  }
  const meanHr = sumHr / segLen;
  if (maxHr - minHr < 8) {
    const mid = (maxHr + minHr) / 2;
    minHr = mid - 4;
    maxHr = mid + 4;
  }

  return { hr, valid, validCount, minHr, maxHr, meanHr, endMs, lastValidMs, fs, windowSec };
}

/**
 * Selects the best secondary respiration cross-check (Polar H10 chest ACC over Single-Lead QRS EDR).
 */
export function resolveSecondaryRespRate(
  chestRespBpm?: number,
  isAccActive?: boolean,
  edrBpm?: number
): { bpm: number | null; source: 'CHEST_ACC' | 'ECG_EDR' | null } {
  if (isAccActive && chestRespBpm !== undefined && Number.isFinite(chestRespBpm)) {
    if (chestRespBpm >= 3.0 && chestRespBpm <= 30.0) {
      return { bpm: chestRespBpm, source: 'CHEST_ACC' };
    }
  }
  if (edrBpm !== undefined && Number.isFinite(edrBpm) && edrBpm >= 3.0 && edrBpm <= 30.0) {
    return { bpm: edrBpm, source: 'ECG_EDR' };
  }
  return { bpm: null, source: null };
}
