/**
 * Pure Psychophysics, Bentov Geometric Dilation, Cardiac-Phase Tagging,
 * Signal-Quality Gating & Persistence Guard DSP for the Time-Dilation Lab.
 *
 * Strictly zero DOM / browser globals so unit tests execute natively in Node.
 */

export type DrillMode = 'BLIND_INTERVAL' | 'ANALOG_ABSORPTION';
export type RunPhase = 'IDLE' | 'CUEING' | 'ANALOG_WATCH' | 'ACTIVE';
export type DilationDirection = 'EXPANSION' | 'COMPRESSION' | 'ALIGNED';
export type CardiacPhase = 'SYSTOLE' | 'DIASTOLE';

export interface TimeDilationTrial {
  id: number;
  mode: DrillMode;
  targetSec: number;
  objectiveSec: number;
  /** t_subj / t_obj (>1 means subjective expansion: time felt slower/wider) */
  ratio: number;
  /** sign(t_subj - t_obj) * arccos(min(t_obj / t_subj, t_subj / t_obj)) in degrees */
  psiDeg: number;
  meanCoherence: number;
  meanPurity: number;
  timestamp: number;
  /** True when physiological SQI was rejected/noisy (>20% artifact rate) during capture */
  sqiDegraded?: boolean;
  /** True when the central Breath Pacer was running during the blind interval */
  pacedBreathing?: boolean;
  /** Optional thoracic/mechanical respiration rate (breaths/min) captured at trial end */
  respBpm?: number;
}

export interface CardiacPhaseTrial {
  id: number;
  phase: CardiacPhase;
  elapsedMs: number;
  ibiMs: number;
  rOffsetMs: number;
  ratio: number;
}

export interface DilationComputation {
  objectiveSec: number;
  ratio: number;
  psiDeg: number;
  errorSec: number;
  clockErrorPct: number;
  dilationDeltaPct: number;
  direction: DilationDirection;
}

export interface TimeDilationSessionInsights {
  modeTrials: TimeDilationTrial[];
  cleanPhysioCount: number;
  avgPsi: number | null;
  avgRatio: number | null;
  avgClockErrorPct: number | null;
  calmCount: number;
  baseCount: number;
  calmMeanPsi: number | null;
  baseMeanPsi: number | null;
  deltaPsi: number | null;
  calmMeanRatio: number | null;
  baseMeanRatio: number | null;
  deltaRatio: number | null;
  cohPsiR: number | null;
  cohRatioR: number | null;
}

export interface CardiacPhaseClassification {
  phase: CardiacPhase;
  ibiMs: number;
  rOffsetMs: number;
}

export interface CardiacPhaseSummary {
  sysCount: number;
  diaCount: number;
  sysMeanRatio: number | null;
  diaMeanRatio: number | null;
  deltaRatio: number | null;
  hasDeltaPower: boolean;
}

export interface TimeDilationSignalInput {
  nowMs: number;
  bpm: number;
  lastBeatTime: number;
  coherenceScore: number;
  freshSinceMs: number;
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  bentovHasData?: boolean;
  bentovPurity?: number;
}

export interface TimeDilationSignalState {
  effectiveConnected: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  artifactPct: number;
  isWarmingUp: boolean;
  warmupLeftSec: number;
  liveCoherence: number | null;
  livePurity: number | null;
  liveIbiMs: number | null;
}

export type PersistenceBlockReason =
  | 'OK'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'STALE_SIGNAL'
  | 'NOISY_SQI';

export interface TimeDilationPersistenceGuard {
  allowed: boolean;
  reason: PersistenceBlockReason;
}

export interface TrialPhysiologySummary {
  meanCoherence: number;
  meanPurity: number;
  hasPhysiology: boolean;
  sqiDegraded: boolean;
}

export interface TrajectorySplineCache {
  count: number;
  psiDegs: Float32Array;
  ratios: Float32Array;
  coherences: Float32Array;
  sqiFlags: Uint8Array;
  minPsi: number;
  maxPsi: number;
}

export const MAX_STORED_TRIALS = 30;
export const MIN_MARK_GUARD_MS = 1500;
export const CALM_COHERENCE_THRESHOLD = 65;
export const MIN_PEARSON_N = 6;
export const MIN_CARDIAC_PHASE_BIN_N = 8;
export const ANALOG_WATCH_MS = 10000;
export const SIGNAL_STALE_MS = 8000;
export const COHERENCE_WARMUP_SEC = 15;
export const ARTIFACT_REJECT_THRESHOLD = 0.20;
export const EXPANSION_RATIO_THRESHOLD = 1.04;
export const COMPRESSION_RATIO_THRESHOLD = 0.96;
export const SYSTOLE_WINDOW_START_MS = 180;
export const SYSTOLE_WINDOW_END_MS = 320;

export function classifyDilationDirection(ratio: number): DilationDirection {
  if (!Number.isFinite(ratio)) return 'ALIGNED';
  if (ratio >= EXPANSION_RATIO_THRESHOLD) return 'EXPANSION';
  if (ratio <= COMPRESSION_RATIO_THRESHOLD) return 'COMPRESSION';
  return 'ALIGNED';
}

/**
 * Compute psychophysical duration production ratio, timing bias, and Bentov
 * geometric rotation angle psi = sign(t_subj - t_obj) * arccos(min(t_obj/t_subj, t_subj/t_obj)).
 */
export function computeDilationMetrics(
  targetSec: number,
  elapsedMs: number
): DilationComputation | null {
  if (!Number.isFinite(targetSec) || !Number.isFinite(elapsedMs)) return null;
  if (targetSec <= 0 || elapsedMs <= 0) return null;

  const objectiveSec = elapsedMs / 1000;
  const ratio = targetSec / objectiveSec;
  if (!Number.isFinite(ratio) || ratio <= 0) return null;

  const clampedCos = Math.max(0, Math.min(1, ratio >= 1 ? 1 / ratio : ratio));
  const psiDeg = ((Math.acos(clampedCos) * 180) / Math.PI) * (ratio >= 1 ? 1 : -1);
  const errorSec = objectiveSec - targetSec;
  const clockErrorPct = (errorSec / targetSec) * 100;
  const dilationDeltaPct = (ratio - 1) * 100;

  return {
    objectiveSec: +objectiveSec.toFixed(2),
    ratio: +ratio.toFixed(3),
    psiDeg: +psiDeg.toFixed(1),
    errorSec: +errorSec.toFixed(2),
    clockErrorPct: +clockErrorPct.toFixed(1),
    dilationDeltaPct: +dilationDeltaPct.toFixed(1),
    direction: classifyDilationDirection(ratio)
  };
}

/**
 * Pearson product-moment correlation coefficient r in [-1, 1].
 * Returns null if n < minN, inputs contain non-finite entries, or variance collapses.
 */
export function computePearsonR(
  xs: readonly number[],
  ys: readonly number[],
  minN: number = MIN_PEARSON_N
): number | null {
  const n = xs.length;
  if (n < minN || ys.length !== n) return null;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    const x = xs[i];
    const y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    sumX += x;
    sumY += y;
  }

  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }

  const denom = Math.sqrt(denX * denY);
  if (denom < 1e-6) return null;
  return Math.max(-1, Math.min(1, num / denom));
}

/**
 * Aggregate per-trial physiological samples captured at 2 Hz during ACTIVE measurement.
 * Marks sqiDegraded if more than 20% of sampling ticks occurred under degraded SQI.
 */
export function computeTrialPhysiologySummary(
  coherenceSamples: readonly number[],
  puritySamples: readonly number[],
  totalTicks: number,
  noisyTicks: number
): TrialPhysiologySummary {
  const cleanCoh = coherenceSamples.filter(v => Number.isFinite(v));
  const cleanPur = puritySamples.filter(v => Number.isFinite(v));
  const sqiDegraded =
    totalTicks > 0 ? noisyTicks / totalTicks > ARTIFACT_REJECT_THRESHOLD : false;

  const meanCoherence =
    cleanCoh.length > 0
      ? Math.round(cleanCoh.reduce((a, b) => a + b, 0) / cleanCoh.length)
      : 0;
  const meanPurity =
    cleanPur.length > 0
      ? Math.round(cleanPur.reduce((a, b) => a + b, 0) / cleanPur.length)
      : 0;

  return {
    meanCoherence,
    meanPurity,
    hasPhysiology: cleanCoh.length > 0,
    sqiDegraded
  };
}

/**
 * Stratify session statistics strictly by protocol mode (never pooling BLIND_INTERVAL
 * and ANALOG_ABSORPTION) and exclude SQI-degraded trials from physiological correlations.
 */
export function computeSessionInsights(
  trials: readonly TimeDilationTrial[],
  mode: DrillMode
): TimeDilationSessionInsights {
  const modeTrials = trials.filter(t => t.mode === mode);
  const n = modeTrials.length;

  const avgPsi =
    n > 0 ? modeTrials.reduce((sum, t) => sum + t.psiDeg, 0) / n : null;
  const avgRatio =
    n > 0 ? modeTrials.reduce((sum, t) => sum + t.ratio, 0) / n : null;
  const avgClockErrorPct =
    n > 0
      ? modeTrials.reduce(
          (sum, t) => sum + ((t.objectiveSec - t.targetSec) / Math.max(0.1, t.targetSec)) * 100,
          0
        ) / n
      : null;

  // Exclude SQI-degraded captures from physiology <-> time-feel correlations and Calm vs Baseline split
  const cleanPhysio = modeTrials.filter(t => !t.sqiDegraded);
  const calmTrials = cleanPhysio.filter(t => t.meanCoherence >= CALM_COHERENCE_THRESHOLD);
  const baseTrials = cleanPhysio.filter(t => t.meanCoherence < CALM_COHERENCE_THRESHOLD);

  const calmMeanPsi =
    calmTrials.length > 0
      ? calmTrials.reduce((s, t) => s + t.psiDeg, 0) / calmTrials.length
      : null;
  const baseMeanPsi =
    baseTrials.length > 0
      ? baseTrials.reduce((s, t) => s + t.psiDeg, 0) / baseTrials.length
      : null;
  const deltaPsi =
    calmMeanPsi !== null && baseMeanPsi !== null ? calmMeanPsi - baseMeanPsi : null;

  const calmMeanRatio =
    calmTrials.length > 0
      ? calmTrials.reduce((s, t) => s + t.ratio, 0) / calmTrials.length
      : null;
  const baseMeanRatio =
    baseTrials.length > 0
      ? baseTrials.reduce((s, t) => s + t.ratio, 0) / baseTrials.length
      : null;
  const deltaRatio =
    calmMeanRatio !== null && baseMeanRatio !== null ? calmMeanRatio - baseMeanRatio : null;

  const cohPsiR = computePearsonR(
    cleanPhysio.map(t => t.meanCoherence),
    cleanPhysio.map(t => t.psiDeg)
  );
  const cohRatioR = computePearsonR(
    cleanPhysio.map(t => t.meanCoherence),
    cleanPhysio.map(t => t.ratio)
  );

  return {
    modeTrials,
    cleanPhysioCount: cleanPhysio.length,
    avgPsi,
    avgRatio,
    avgClockErrorPct,
    calmCount: calmTrials.length,
    baseCount: baseTrials.length,
    calmMeanPsi,
    baseMeanPsi,
    deltaPsi,
    calmMeanRatio,
    baseMeanRatio,
    deltaRatio,
    cohPsiR,
    cohRatioR
  };
}

/**
 * Tag a 1.0 s intra-beat tap onset to ec-Systole (R+180..320 ms arterial baroreceptor
 * afferent discharge window) vs ec-Diastole. Rejects stale R-peak timestamps instead of
 * wrapping stale clocks modulo IBI.
 */
export function classifyCardiacPhase(
  nowMs: number,
  lastBeatTimeMs: number,
  bpm: number,
  recentRrMs?: number
): CardiacPhaseClassification | null {
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastBeatTimeMs) || !Number.isFinite(bpm)) {
    return null;
  }
  if (bpm < 24 || bpm > 250 || lastBeatTimeMs <= 0) return null;

  const hasInstRr =
    typeof recentRrMs === 'number' &&
    Number.isFinite(recentRrMs) &&
    recentRrMs >= 280 &&
    recentRrMs <= 2200;
  const ibiMs = Math.round(hasInstRr ? recentRrMs! : 60000 / bpm);
  const ageMs = nowMs - lastBeatTimeMs;
  const maxFreshAgeMs = Math.min(2200, Math.round(ibiMs * 1.45));
  if (ageMs < -50 || ageMs > maxFreshAgeMs) {
    return null;
  }

  // Never wrap late diastole (ageMs > ibiMs) modulo ibiMs back into systolic [180, 320] ms
  const rOffsetMs = Math.round(Math.max(0, ageMs));
  const phase: CardiacPhase =
    rOffsetMs >= SYSTOLE_WINDOW_START_MS && rOffsetMs <= SYSTOLE_WINDOW_END_MS
      ? 'SYSTOLE'
      : 'DIASTOLE';

  return { phase, ibiMs, rOffsetMs };
}

export function summarizeCardiacPhaseTrials(
  trials: readonly CardiacPhaseTrial[]
): CardiacPhaseSummary {
  let sysSum = 0;
  let sysCount = 0;
  let diaSum = 0;
  let diaCount = 0;

  for (let i = 0; i < trials.length; i++) {
    const t = trials[i];
    if (!Number.isFinite(t.ratio)) continue;
    if (t.phase === 'SYSTOLE') {
      sysSum += t.ratio;
      sysCount++;
    } else {
      diaSum += t.ratio;
      diaCount++;
    }
  }

  const sysMeanRatio = sysCount > 0 ? sysSum / sysCount : null;
  const diaMeanRatio = diaCount > 0 ? diaSum / diaCount : null;
  const hasDeltaPower =
    sysCount >= MIN_CARDIAC_PHASE_BIN_N && diaCount >= MIN_CARDIAC_PHASE_BIN_N;
  const deltaRatio =
    hasDeltaPower && sysMeanRatio !== null && diaMeanRatio !== null
      ? sysMeanRatio - diaMeanRatio
      : null;

  return {
    sysCount,
    diaCount,
    sysMeanRatio,
    diaMeanRatio,
    deltaRatio,
    hasDeltaPower
  };
}

/**
 * Evaluate live signal freshness, coherence warmup, and SQI status so the UI never
 * displays misleading zeros during disconnect/warmup or ignores noisy epochs.
 */
export function evaluateTimeDilationSignalState(
  input: TimeDilationSignalInput
): TimeDilationSignalState {
  const {
    nowMs,
    bpm,
    lastBeatTime,
    coherenceScore,
    freshSinceMs,
    epochRejected = false,
    artifactRate = 0,
    isConnected,
    isSimulating = false,
    bentovHasData = false,
    bentovPurity
  } = input;

  const safeArtifactRate = Number.isFinite(artifactRate)
    ? Math.max(0, Math.min(1, artifactRate))
    : 0;
  const signalNoisy = Boolean(epochRejected) || safeArtifactRate > ARTIFACT_REJECT_THRESHOLD;

  const validBeat =
    Number.isFinite(bpm) &&
    bpm >= 25 &&
    bpm <= 240 &&
    Number.isFinite(lastBeatTime) &&
    lastBeatTime > 0;
  const beatAgeMs = validBeat ? nowMs - lastBeatTime : Infinity;
  const isSignalFresh = validBeat && beatAgeMs >= -2000 && beatAgeMs <= SIGNAL_STALE_MS;

  const effectiveConnected = isSimulating
    ? false
    : typeof isConnected === 'boolean'
      ? isConnected
      : isSignalFresh;

  const elapsedFreshSec =
    isSignalFresh && freshSinceMs > 0 ? Math.max(0, (nowMs - freshSinceMs) / 1000) : 0;
  const isWarmingUp =
    isSignalFresh &&
    !signalNoisy &&
    (!Number.isFinite(coherenceScore) || coherenceScore <= 0) &&
    elapsedFreshSec < COHERENCE_WARMUP_SEC;
  const warmupLeftSec = isWarmingUp
    ? Math.max(1, Math.ceil(COHERENCE_WARMUP_SEC - elapsedFreshSec))
    : 0;

  const liveCoherence =
    isSignalFresh && !isWarmingUp && Number.isFinite(coherenceScore)
      ? Math.max(0, Math.min(100, Math.round(coherenceScore)))
      : null;

  const livePurity =
    isSignalFresh && bentovHasData && Number.isFinite(bentovPurity ?? NaN)
      ? Math.max(0, Math.min(100, Math.round(bentovPurity as number)))
      : null;

  const liveIbiMs = isSignalFresh ? Math.round(60000 / bpm) : null;

  return {
    effectiveConnected,
    isSignalFresh,
    signalNoisy,
    artifactPct: Math.round(safeArtifactRate * 100),
    isWarmingUp,
    warmupLeftSec,
    liveCoherence,
    livePurity,
    liveIbiMs
  };
}

/**
 * Strictly gates localStorage persistence to verified real-hardware sessions
 * with fresh cardiac telemetry and clean SQI.
 */
export function evaluateTimeDilationPersistenceGuard(input: {
  isSimulating: boolean;
  isConnected: boolean;
  isSignalFresh: boolean;
  sqiDegraded: boolean;
}): TimeDilationPersistenceGuard {
  if (input.isSimulating) {
    return { allowed: false, reason: 'SIMULATING' };
  }
  if (!input.isConnected) {
    return { allowed: false, reason: 'DISCONNECTED' };
  }
  if (!input.isSignalFresh) {
    return { allowed: false, reason: 'STALE_SIGNAL' };
  }
  if (input.sqiDegraded) {
    return { allowed: false, reason: 'NOISY_SQI' };
  }
  return { allowed: true, reason: 'OK' };
}

/**
 * Pre-build typed arrays in chronological order (oldest -> newest) outside the
 * 60 fps canvas draw loop so rendering allocates zero arrays per frame.
 */
export function buildTrajectoryCache(
  modeTrials: readonly TimeDilationTrial[],
  maxPoints: number = 20
): TrajectorySplineCache {
  const take = Math.min(maxPoints, modeTrials.length);
  const psiDegs = new Float32Array(take);
  const ratios = new Float32Array(take);
  const coherences = new Float32Array(take);
  const sqiFlags = new Uint8Array(take);

  let minPsi = -25;
  let maxPsi = 25;

  for (let i = 0; i < take; i++) {
    // modeTrials is newest-first; index take - 1 - i yields oldest-first
    const t = modeTrials[take - 1 - i];
    const psi = Number.isFinite(t.psiDeg) ? Math.max(-60, Math.min(75, t.psiDeg)) : 0;
    psiDegs[i] = psi;
    ratios[i] = Number.isFinite(t.ratio) ? t.ratio : 1;
    coherences[i] = Number.isFinite(t.meanCoherence) ? Math.max(0, Math.min(100, t.meanCoherence)) : 0;
    sqiFlags[i] = t.sqiDegraded ? 1 : 0;
    if (psi < minPsi) minPsi = psi;
    if (psi > maxPsi) maxPsi = psi;
  }

  return {
    count: take,
    psiDegs,
    ratios,
    coherences,
    sqiFlags,
    minPsi: Math.max(-65, Math.floor(minPsi - 8)),
    maxPsi: Math.min(80, Math.ceil(maxPsi + 8))
  };
}

/**
 * Resiliently parse persisted hardware trials from localStorage JSON.
 */
export function parseStoredTrials(
  raw: string | null,
  maxTrials: number = MAX_STORED_TRIALS
): TimeDilationTrial[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: TimeDilationTrial[] = [];
    for (let i = 0; i < parsed.length && out.length < maxTrials; i++) {
      const t = parsed[i];
      if (
        !t ||
        typeof t.id !== 'number' ||
        !Number.isFinite(t.id) ||
        (t.mode !== 'BLIND_INTERVAL' && t.mode !== 'ANALOG_ABSORPTION') ||
        typeof t.targetSec !== 'number' ||
        !Number.isFinite(t.targetSec) ||
        t.targetSec <= 0 ||
        typeof t.objectiveSec !== 'number' ||
        !Number.isFinite(t.objectiveSec) ||
        t.objectiveSec <= 0 ||
        typeof t.ratio !== 'number' ||
        !Number.isFinite(t.ratio) ||
        typeof t.psiDeg !== 'number' ||
        !Number.isFinite(t.psiDeg)
      ) {
        continue;
      }
      out.push({
        id: t.id,
        mode: t.mode,
        targetSec: t.targetSec,
        objectiveSec: t.objectiveSec,
        ratio: t.ratio,
        psiDeg: t.psiDeg,
        meanCoherence:
          typeof t.meanCoherence === 'number' && Number.isFinite(t.meanCoherence)
            ? Math.max(0, Math.min(100, Math.round(t.meanCoherence)))
            : 0,
        meanPurity:
          typeof t.meanPurity === 'number' && Number.isFinite(t.meanPurity)
            ? Math.max(0, Math.min(100, Math.round(t.meanPurity)))
            : 0,
        timestamp:
          typeof t.timestamp === 'number' && Number.isFinite(t.timestamp)
            ? t.timestamp
            : t.id,
        sqiDegraded: Boolean(t.sqiDegraded),
        pacedBreathing: Boolean(t.pacedBreathing),
        respBpm:
          typeof t.respBpm === 'number' && Number.isFinite(t.respBpm) && t.respBpm > 0
            ? +t.respBpm.toFixed(1)
            : undefined
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function formatTrialsCsv(trials: readonly TimeDilationTrial[]): string {
  const header =
    'trial_num,iso_time,mode,target_sec,objective_sec,ratio,psi_deg,mean_coherence_pct,mean_7hz_purity_pct,sqi_degraded,paced_breathing,resp_bpm';
  const rows = trials
    .slice()
    .reverse()
    .map((t, idx) => {
      const iso =
        Number.isFinite(t.timestamp) && t.timestamp >= -8.64e15 && t.timestamp <= 8.64e15
          ? new Date(t.timestamp).toISOString()
          : '';
      return [
        idx + 1,
        iso,
        t.mode,
        Number.isFinite(t.targetSec) ? t.targetSec : '',
        Number.isFinite(t.objectiveSec) ? t.objectiveSec.toFixed(2) : '',
        Number.isFinite(t.ratio) ? t.ratio.toFixed(3) : '',
        Number.isFinite(t.psiDeg) ? t.psiDeg.toFixed(1) : '',
        Number.isFinite(t.meanCoherence) ? t.meanCoherence : '',
        Number.isFinite(t.meanPurity) ? t.meanPurity : '',
        t.sqiDegraded ? 1 : 0,
        t.pacedBreathing ? 1 : 0,
        t.respBpm !== undefined && Number.isFinite(t.respBpm) ? t.respBpm.toFixed(1) : ''
      ].join(',');
    });
  return [header, ...rows].join('\n');
}
