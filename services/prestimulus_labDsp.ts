/**
 * Pure DSP, Beat Ingestion, SQI & Warmup Gating, Real-Hardware-Only Persistence Guards,
 * Epoch Curve Averaging, Statistical Power Gates, and Oracle Scoring for Pre-Stimulus Lab.
 *
 * Zero DOM / React / WebAudio dependencies so every critical invariant is unit-testable.
 */
import {
  beatsArrivedBy,
  classifyBeat,
  hrAt,
  mean,
  sampleVar,
  windowHr,
  windowHrClosed,
  type BeatSample
} from './prestimulusStats.ts';

export type Valence = 'CALM' | 'AROUSING';
export type SessionOrigin = 'HARDWARE' | 'SIMULATOR' | 'UNVERIFIED';

export const ANTICIPATION_SEC = 5;
export const STIMULUS_SEC = 3;
export const COOLDOWN_MIN_SEC = 3;
export const COOLDOWN_MAX_SEC = 7;
export const MIN_COVERAGE = 0.6;
export const ARTIFACT_RATE_LIMIT = 0.2;
export const SIGNAL_STALE_MS = 8000;
export const WARMUP_CLEAN_BEATS = 5;
export const ORACLE_WARMUP_BEATS = 10;
export const MIN_STAT_PER_GROUP = 5;
export const MIN_STAT_TOTAL = 10;
export const BEAT_RETENTION_MS = 180000;

/** Epoch grid relative to reveal: -9 s ... +3 s in 0.5 s steps (25 bins). */
export const EPOCH_START = -9;
export const EPOCH_END = 3;
export const EPOCH_STEP = 0.5;
export const EPOCH_TIMES: readonly number[] = Array.from(
  { length: Math.round((EPOCH_END - EPOCH_START) / EPOCH_STEP) + 1 },
  (_, i) => EPOCH_START + i * EPOCH_STEP
);

export interface LabTrial {
  trialIndex: number;
  stimulusType: Valence;
  baselineHr: number;
  preHrDelta: number;
  postHrDelta: number;
  baselineCoverage: number;
  preCoverage: number;
  excluded: boolean;
  excludeReason?: string;
  /** HR minus baseline on EPOCH_TIMES grid (null = no clean beat coverage) */
  epoch: (number | null)[];
  /** Raw system-random byte whose lowest bit chose the scene (protocol 4 on) */
  drawByte?: number;
  /** Written by exports before protocol 4; no longer measured */
  pupilSlope?: number;
  cooldownSec: number;
  cardiacPhase?: 'SYSTOLE' | 'DIASTOLE';
  rOffsetMs?: number;
  sqiFlagged?: boolean;
  origin?: SessionOrigin;
  timestamp: number;
}

export interface LabSession {
  id: string;
  startedAt: number;
  plannedTrials: number;
  baselineSec: number;
  sealed: boolean;
  completed: boolean;
  simulated?: boolean;
  origin?: SessionOrigin;
  persisted?: boolean;
  /** Absent on sessions recorded before protocol 4 */
  protocolVersion?: number;
  trials: LabTrial[];
}

export interface EpochCurve {
  mean: (number | null)[];
  se: (number | null)[];
}

export interface EpochCurvesBundle {
  calm: EpochCurve;
  arousing: EpochCurve;
  nCalm: number;
  nArousing: number;
  maxAbs: number;
}

export type SqiStatus = 'NO_SIGNAL' | 'STALE' | 'NOISY_SQI' | 'WARMING_UP' | 'READY';

export interface PreStimulusSqiReport {
  status: SqiStatus;
  hasLiveSignal: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  cleanBeats: number;
  warmupTarget: number;
  warmupReady: boolean;
  artifactPct: number;
  canStartProtocol: boolean;
}

export type PersistenceBlockReason = 'NONE' | 'SIMULATING' | 'DISCONNECTED' | 'NO_SIGNAL';

export interface PersistenceGuardResult {
  allowed: boolean;
  origin: SessionOrigin;
  reason: PersistenceBlockReason;
}

export type StatisticalWarmupStage =
  | 'INSUFFICIENT_GROUPS'
  | 'PRELIMINARY'
  | 'PILOT'
  | 'EXPLORATORY'
  | 'POWERED';

export interface StatisticalWarmupStatus {
  stage: StatisticalWarmupStage;
  nArousing: number;
  nCalm: number;
  totalClean: number;
  canCompareGroups: boolean;
  inferentialReady: boolean;
  minGroupRequired: number;
  minTotalRequired: number;
}

export interface RrIngestionResult {
  beats: BeatSample[];
  addedCount: number;
  reset: boolean;
  firstAddedIndex: number;
  cleanBeats: number;
}

export interface OracleErrorSample {
  oracle: number;
  naive: number;
}

export interface OracleStatsSummary {
  lastErr: number | null;
  maeOracle: number;
  maeNaive: number;
  n: number;
  skill: number | null;
  warmupReady: boolean;
}

const roundNum = (v: number, d = 2) => Number(v.toFixed(d));

/**
 * Evaluates live signal quality, freshness, and minimum beat warmup for Pre-Stimulus Lab.
 */
export function evaluatePreStimulusSqi(input: {
  bpm: number;
  rrLength: number;
  lastBeatTimeMs: number;
  nowMs: number;
  cleanBeats: number;
  epochRejected?: boolean;
  artifactRate?: number;
}): PreStimulusSqiReport {
  const bpm = Number.isFinite(input.bpm) ? input.bpm : 0;
  const rrLength = Math.max(0, Math.floor(input.rrLength));
  const cleanBeats = Math.max(0, Math.floor(input.cleanBeats));
  const artifactRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? Math.max(0, Math.min(1, input.artifactRate))
      : 0;
  const artifactPct = Math.round(artifactRate * 100);
  const signalNoisy = Boolean(input.epochRejected) || artifactRate > ARTIFACT_RATE_LIMIT;
  const hasLiveSignal = bpm > 0 && rrLength > 0;
  const beatAgeMs =
    input.lastBeatTimeMs > 0 && Number.isFinite(input.lastBeatTimeMs)
      ? Math.max(0, input.nowMs - input.lastBeatTimeMs)
      : Infinity;
  const isSignalFresh = hasLiveSignal && (input.lastBeatTimeMs <= 0 || beatAgeMs <= SIGNAL_STALE_MS);
  const warmupReady = cleanBeats >= WARMUP_CLEAN_BEATS;

  let status: SqiStatus = 'READY';
  if (!hasLiveSignal) status = 'NO_SIGNAL';
  else if (!isSignalFresh) status = 'STALE';
  else if (signalNoisy) status = 'NOISY_SQI';
  else if (!warmupReady) status = 'WARMING_UP';

  return {
    status,
    hasLiveSignal,
    isSignalFresh,
    signalNoisy,
    cleanBeats,
    warmupTarget: WARMUP_CLEAN_BEATS,
    warmupReady,
    artifactPct,
    canStartProtocol: hasLiveSignal && isSignalFresh && !signalNoisy && warmupReady
  };
}

/**
 * Strict Real-Hardware-Only persistence gate.
 * - Blocks persistence whenever `isSimulating` is true.
 * - Blocks persistence whenever `isConnected === false`.
 * - When `isConnected` is omitted (`undefined`), falls back conservatively to requiring live signal and `!isSimulating`.
 */
export function evaluatePreStimulusPersistenceGuard(input: {
  isSimulating?: boolean;
  isConnected?: boolean;
  hasLiveSignal: boolean;
}): PersistenceGuardResult {
  if (input.isSimulating) {
    return { allowed: false, origin: 'SIMULATOR', reason: 'SIMULATING' };
  }
  if (input.isConnected === false) {
    return { allowed: false, origin: 'UNVERIFIED', reason: 'DISCONNECTED' };
  }
  if (!input.hasLiveSignal) {
    return { allowed: false, origin: 'UNVERIFIED', reason: 'NO_SIGNAL' };
  }
  return { allowed: true, origin: 'HARDWARE', reason: 'NONE' };
}

/**
 * Returns true if and only if a session is verified real-hardware data eligible for localStorage persistence.
 */
export function isSessionPersistable(sess: LabSession | null | undefined): sess is LabSession {
  if (!sess || typeof sess !== 'object') return false;
  if (typeof sess.id !== 'string' || !sess.id) return false;
  if (sess.simulated === true) return false;
  if (sess.origin === 'SIMULATOR' || sess.origin === 'UNVERIFIED') return false;
  if (sess.persisted === false) return false;
  if (!Array.isArray(sess.trials)) return false;
  // Never persist if any trial inside the session was marked non-hardware
  for (let i = 0; i < sess.trials.length; i++) {
    const tr = sess.trials[i];
    if (tr?.origin === 'SIMULATOR' || tr?.origin === 'UNVERIFIED') return false;
  }
  return true;
}

/**
 * Filters a session array down to verified real-hardware sessions safe for localStorage.
 */
export function filterPersistableSessions(sessions: readonly LabSession[]): LabSession[] {
  return sessions.filter(isSessionPersistable);
}

/**
 * Returns true if a session may contribute to pooled human hardware statistics.
 */
export function isSessionPoolable(sess: LabSession | null | undefined): sess is LabSession {
  return isSessionPersistable(sess) && sess.completed === true;
}

/**
 * Detects newly arrived RR beats between snapshots (growing buffer, rolling fixed-cap ring,
 * constant-RR simulator progression, shrink/reconnect reset, and empty-buffer reset) and
 * returns an updated BeatSample timeline with ectopic classification.
 */
export function ingestRrPacket(params: {
  prevRr: readonly number[];
  currRr: readonly number[];
  existingBeats: readonly BeatSample[];
  nowMs: number;
  elapsedSinceLastPacketMs: number;
  lastBeatTimeChanged: boolean;
}): RrIngestionResult {
  const { prevRr, currRr, existingBeats, nowMs, elapsedSinceLastPacketMs, lastBeatTimeChanged } = params;

  // Empty buffer reset (disconnect or mode switch)
  if (currRr.length === 0) {
    return {
      beats: [],
      addedCount: 0,
      reset: existingBeats.length > 0 || prevRr.length > 0,
      firstAddedIndex: -1,
      cleanBeats: 0
    };
  }

  // Shorter buffer indicates stream restart / reconnect
  if (prevRr.length > 0 && currRr.length < prevRr.length) {
    return {
      beats: [],
      addedCount: 0,
      reset: true,
      firstAddedIndex: -1,
      cleanBeats: 0
    };
  }

  let k = 0;
  if (currRr.length > prevRr.length) {
    // Cap initial burst to most recent 16 beats so first mount populates a short live history cleanly
    k = prevRr.length === 0 ? Math.min(16, currRr.length) : currRr.length - prevRr.length;
  } else if (currRr.length === prevRr.length) {
    const len = currRr.length;
    const tailSpan = Math.min(16, len);
    const tailRef = currRr[len - 1];
    let tailConstant = true;
    let exactSameTail = true;
    for (let i = 0; i < tailSpan; i++) {
      const cVal = currRr[len - 1 - i];
      const pVal = prevRr[len - 1 - i];
      if (cVal !== pVal) exactSameTail = false;
      if (cVal !== tailRef || pVal !== tailRef) tailConstant = false;
    }

    if (tailConstant) {
      // Constant-RR stream: overlap matching is ambiguous at every shift, so rely strictly on lastBeatTimeChanged
      if (lastBeatTimeChanged && elapsedSinceLastPacketMs > 250 && tailRef >= 300 && tailRef <= 2000) {
        const est = Math.max(1, Math.min(4, Math.round(elapsedSinceLastPacketMs / tailRef)));
        k = Math.min(est, len);
      }
    } else if (!exactSameTail) {
      const maxShift = Math.min(8, len - 1);
      for (let shift = 1; shift <= maxShift; shift++) {
        let ok = true;
        const span = Math.min(16, len - shift);
        for (let i = 0; i < span; i++) {
          if (currRr[len - 1 - shift - i] !== prevRr[len - 1 - i]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          k = shift;
          break;
        }
      }
    }
  }

  if (k <= 0) {
    let clean = 0;
    for (let i = 0; i < existingBeats.length; i++) if (existingBeats[i].valid) clean++;
    return {
      beats: existingBeats.slice(),
      addedCount: 0,
      reset: false,
      firstAddedIndex: -1,
      cleanBeats: clean
    };
  }

  const firstAddedIndex = currRr.length - k;
  const fresh = currRr.slice(firstAddedIndex);
  const times = new Array<number>(fresh.length);
  let t = nowMs;
  for (let i = fresh.length - 1; i >= 0; i--) {
    times[i] = t;
    t -= fresh[i];
  }

  const nextBeats = existingBeats.slice();
  let prevValid: number | null = null;
  for (let i = nextBeats.length - 1; i >= 0; i--) {
    if (nextBeats[i].valid) {
      prevValid = nextBeats[i].rr;
      break;
    }
  }

  for (let i = 0; i < fresh.length; i++) {
    const rr = fresh[i];
    const valid = classifyBeat(rr, prevValid);
    if (valid) prevValid = rr;
    nextBeats.push({ t: times[i], rr, valid });
  }

  const cutoff = nowMs - BEAT_RETENTION_MS;
  while (nextBeats.length > 0 && nextBeats[0].t < cutoff) {
    nextBeats.shift();
  }

  let cleanBeats = 0;
  for (let i = 0; i < nextBeats.length; i++) {
    if (nextBeats[i].valid) cleanBeats++;
  }

  return {
    beats: nextBeats,
    addedCount: k,
    reset: false,
    firstAddedIndex,
    cleanBeats
  };
}

/**
 * Scores one next-beat forecast from the inverse-Gaussian point-process model against the actual arrived RR interval and naive last-beat guess.
 * Skips scoring when SQI is degraded or the arrived beat was classified ectopic.
 */
export function appendOracleScore(params: {
  history: readonly OracleErrorSample[];
  predictedMs: number;
  actualMs: number;
  naiveMs: number;
  beatValid: boolean;
  signalNoisy: boolean;
  maxHistory?: number;
}): { history: OracleErrorSample[]; summary: OracleStatsSummary } {
  const maxHistory = params.maxHistory ?? 60;
  const next = params.history.slice();

  if (
    !params.signalNoisy &&
    params.beatValid &&
    params.predictedMs > 0 &&
    Number.isFinite(params.predictedMs) &&
    params.actualMs >= 300 &&
    params.actualMs <= 2000 &&
    params.naiveMs >= 300 &&
    params.naiveMs <= 2000
  ) {
    next.push({
      oracle: params.predictedMs - params.actualMs,
      naive: params.naiveMs - params.actualMs
    });
    while (next.length > maxHistory) next.shift();
  }

  if (next.length === 0) {
    return {
      history: next,
      summary: {
        lastErr: null,
        maeOracle: 0,
        maeNaive: 0,
        n: 0,
        skill: null,
        warmupReady: false
      }
    };
  }

  const maeOracle = mean(next.map(e => Math.abs(e.oracle)));
  const maeNaive = mean(next.map(e => Math.abs(e.naive)));
  const warmupReady = next.length >= ORACLE_WARMUP_BEATS;
  const skill = warmupReady && maeNaive > 0 ? 1 - maeOracle / maeNaive : null;

  return {
    history: next,
    summary: {
      lastErr: next[next.length - 1].oracle,
      maeOracle,
      maeNaive,
      n: next.length,
      skill,
      warmupReady
    }
  };
}

/**
 * Pure deterministic trial finalizer: computes baseline/pre/post HR windows,
 * enforces coverage >= 60% and SQI artifact gate, samples the -9..+3 s epoch grid,
 * and tags cardiac-cycle phase (ec-Systole R+180..320 ms vs ec-Diastole) only when enabled & supported.
 */
export function buildLabTrial(params: {
  trialIndex: number;
  stimulusType: Valence;
  beats: BeatSample[];
  revealAtMs: number;
  baselineSec: number;
  cooldownSec: number;
  drawByte?: number;
  sqiDegradedDuringTrial: boolean;
  cardiacPhaseGating: boolean;
  canTagCardiacPhase: boolean;
  origin: SessionOrigin;
  timestampMs: number;
}): LabTrial {
  const {
    trialIndex,
    stimulusType,
    beats,
    revealAtMs,
    baselineSec,
    cooldownSec,
    drawByte,
    sqiDegradedDuringTrial,
    cardiacPhaseGating,
    canTagCardiacPhase,
    origin,
    timestampMs
  } = params;

  const preStart = revealAtMs - ANTICIPATION_SEC * 1000;
  const baseStart = preStart - baselineSec * 1000;

  // Everything that describes the time before the reveal sees only beats that had arrived by then.
  const beforeReveal = beatsArrivedBy(beats, revealAtMs);
  const base = windowHr(beforeReveal, baseStart, preStart);
  const pre = windowHrClosed(beats, preStart, revealAtMs);
  const post = windowHr(beats, revealAtMs, revealAtMs + STIMULUS_SEC * 1000);

  let excludeReason: string | undefined;
  if (sqiDegradedDuringTrial) excludeReason = 'SQI artifact gate (>20% artifact / epoch rejected)';
  else if (base.coverage < MIN_COVERAGE) excludeReason = 'Low baseline beat coverage';
  else if (pre.coverage < MIN_COVERAGE) excludeReason = 'Low pre-stimulus beat coverage';

  const epoch = EPOCH_TIMES.map(tau => {
    const hr = hrAt(tau <= 0 ? beforeReveal : beats, revealAtMs + tau * 1000);
    return hr !== null && base.coverage > 0 ? roundNum(hr - base.mean) : null;
  });

  let rOffsetMs: number | undefined;
  let cardiacPhase: 'SYSTOLE' | 'DIASTOLE' | undefined;
  if (cardiacPhaseGating && canTagCardiacPhase && beats.length > 0) {
    let idx = -1;
    for (let i = beats.length - 1; i >= 0; i--) {
      if (beats[i].t <= revealAtMs) {
        idx = i;
        break;
      }
    }
    if (idx >= 0 && beats[idx].valid) {
      const gapMs = Math.max(0, Math.round(revealAtMs - beats[idx].t));
      const rrRef = beats[idx].rr > 0 ? beats[idx].rr : 1000;
      const nextOk =
        idx + 1 >= beats.length ||
        (beats[idx + 1].valid && beats[idx + 1].t - beats[idx].t <= Math.round(rrRef * 1.6));
      if (gapMs <= Math.min(1800, Math.round(rrRef * 1.45)) && nextOk) {
        rOffsetMs = gapMs;
        cardiacPhase = rOffsetMs >= 180 && rOffsetMs <= 320 ? 'SYSTOLE' : 'DIASTOLE';
      }
    }
  }

  return {
    trialIndex,
    stimulusType,
    baselineHr: roundNum(base.mean, 1),
    preHrDelta: roundNum(pre.mean - base.mean),
    postHrDelta: roundNum(post.coverage > 0 ? post.mean - base.mean : 0),
    baselineCoverage: roundNum(base.coverage),
    preCoverage: roundNum(pre.coverage),
    excluded: Boolean(excludeReason),
    excludeReason,
    epoch,
    drawByte,
    cooldownSec: roundNum(cooldownSec, 1),
    cardiacPhase,
    rOffsetMs,
    sqiFlagged: sqiDegradedDuringTrial || undefined,
    origin,
    timestamp: timestampMs
  };
}

/**
 * Averages clean trials onto the 25-point EPOCH_TIMES grid (-9 s ... +3 s) with ±1 SE bounds.
 */
export function averageEpochs(trials: readonly LabTrial[]): EpochCurve {
  const meanArr: (number | null)[] = [];
  const seArr: (number | null)[] = [];
  for (let i = 0; i < EPOCH_TIMES.length; i++) {
    const vals: number[] = [];
    for (let j = 0; j < trials.length; j++) {
      const v = trials[j].epoch[i];
      if (v !== null && v !== undefined && Number.isFinite(v)) vals.push(v);
    }
    if (vals.length === 0) {
      meanArr.push(null);
      seArr.push(null);
      continue;
    }
    const m = mean(vals);
    meanArr.push(m);
    seArr.push(vals.length > 1 ? Math.sqrt(sampleVar(vals, m) / vals.length) : 0);
  }
  return { mean: meanArr, se: seArr };
}

/**
 * Builds Calm & Arousing epoch curves plus a finite Y-axis amplitude envelope outside the 60 fps draw loop.
 */
export function computeEpochCurvesBundle(cleanTrials: readonly LabTrial[]): EpochCurvesBundle {
  const calmTrials = cleanTrials.filter(t => t.stimulusType === 'CALM');
  const arousingTrials = cleanTrials.filter(t => t.stimulusType === 'AROUSING');
  const calm = averageEpochs(calmTrials);
  const arousing = averageEpochs(arousingTrials);

  let maxAbs = 1.5;
  for (const curve of [calm, arousing]) {
    for (let i = 0; i < curve.mean.length; i++) {
      const m = curve.mean[i];
      const se = curve.se[i] ?? 0;
      if (m !== null && Number.isFinite(m)) {
        const extent = Math.abs(m) + (Number.isFinite(se) ? se : 0);
        if (extent > maxAbs) maxAbs = extent;
      }
    }
  }

  return {
    calm,
    arousing,
    nCalm: calmTrials.length,
    nArousing: arousingTrials.length,
    maxAbs
  };
}

/**
 * Evaluates explicit statistical warmup and power stage for Arousing vs. Calm comparison.
 * Prevents premature p-value interpretation at tiny sample sizes (n < 10 or < 5 per valence).
 */
export function evaluateStatisticalWarmup(nArousing: number, nCalm: number): StatisticalWarmupStatus {
  const nA = Math.max(0, Math.floor(nArousing));
  const nC = Math.max(0, Math.floor(nCalm));
  const totalClean = nA + nC;
  const canCompareGroups = nA >= 2 && nC >= 2;
  const inferentialReady = nA >= MIN_STAT_PER_GROUP && nC >= MIN_STAT_PER_GROUP && totalClean >= MIN_STAT_TOTAL;

  let stage: StatisticalWarmupStage;
  if (!canCompareGroups) {
    stage = 'INSUFFICIENT_GROUPS';
  } else if (!inferentialReady) {
    stage = 'PRELIMINARY';
  } else if (totalClean < 30) {
    stage = 'PILOT';
  } else if (totalClean < 100) {
    stage = 'EXPLORATORY';
  } else {
    stage = 'POWERED';
  }

  return {
    stage,
    nArousing: nA,
    nCalm: nC,
    totalClean,
    canCompareGroups,
    inferentialReady,
    minGroupRequired: MIN_STAT_PER_GROUP,
    minTotalRequired: MIN_STAT_TOTAL
  };
}

/**
 * Verifies whether cardiac-phase tagged trials have enough clean samples in BOTH
 * ec-Systole (>= 2) and ec-Diastole (>= 2) before running/displaying the surrogate null test.
 */
export function countCleanCardiacPhaseGroups(trials: readonly LabTrial[]): {
  systoleCount: number;
  diastoleCount: number;
  ready: boolean;
} {
  let systoleCount = 0;
  let diastoleCount = 0;
  for (let i = 0; i < trials.length; i++) {
    const t = trials[i];
    if (t.excluded) continue;
    if (t.cardiacPhase === 'SYSTOLE') systoleCount++;
    else if (t.cardiacPhase === 'DIASTOLE') diastoleCount++;
  }
  return {
    systoleCount,
    diastoleCount,
    ready: systoleCount >= 2 && diastoleCount >= 2
  };
}
