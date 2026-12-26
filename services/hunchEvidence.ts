/**
 * Heart Hunch Check, protocol 4: the frozen analysis card, the ledger record of a session,
 * the evidence that adds up across sessions, and the file that moves it between devices.
 */
import { bayesFactorNormal, signedZFromP } from './experimentStats.ts';
import {
  findRecord,
  hashOf,
  isLedgerState,
  sha256Hex,
  verifyLedger,
  type LedgerRecord,
  type LedgerState
} from './experimentLedger.ts';
import { FIELD_PROTOCOL_V1, fieldDataHash, isFieldRun, type FieldRun } from './fieldExperimentDsp.ts';
import { compareGroups, mean, type GroupComparison } from './prestimulusStats.ts';
import {
  ANTICIPATION_SEC,
  ARTIFACT_RATE_LIMIT,
  COOLDOWN_MAX_SEC,
  COOLDOWN_MIN_SEC,
  EPOCH_TIMES,
  MIN_COVERAGE,
  MIN_STAT_PER_GROUP,
  MIN_STAT_TOTAL,
  STIMULUS_SEC,
  evaluateStatisticalWarmup,
  isSessionPersistable,
  isSessionPoolable,
  type LabSession,
  type LabTrial
} from './prestimulus_labDsp.ts';

/** Any change to this card is a new version, and versions are never pooled together. */
export const HUNCH_PROTOCOL_V4 = Object.freeze({
  version: 4,
  waitSec: ANTICIPATION_SEC,
  sceneSec: STIMULUS_SEC,
  settleSec: Object.freeze([COOLDOWN_MIN_SEC, COOLDOWN_MAX_SEC]),
  restSecChoices: Object.freeze([6, 8, 10]),
  plannedRoundChoices: Object.freeze([10, 20, 30]),
  draw: 'lowest bit of one system-random byte, drawn when the wait has ended',
  waitingWindow: 'only beat intervals that had arrived before the scene appeared',
  primaryMeasure: 'mean heart rate in the wait minus mean heart rate in the rest, per round',
  minCoverage: MIN_COVERAGE,
  maxArtifactRate: ARTIFACT_RATE_LIMIT,
  test: 'two-sided label permutation of the startling minus calm difference',
  permutations: 10000,
  minRoundsPerScene: MIN_STAT_PER_GROUP,
  minRounds: MIN_STAT_TOTAL,
  priorTau: 0.25,
  pooling: 'every completed, sealed strap session of this version, all clean rounds together'
});

const VERSION = HUNCH_PROTOCOL_V4.version;

/** An unfinished session with no sign of life for this long was cut off, not still running. */
export const ABANDONED_AFTER_MS = 120_000;

const hashCache = new WeakMap<LabSession, string>();

/** Hash of the raw rounds and settings of a session, without bookkeeping fields. */
export function hunchDataHash(s: LabSession): string {
  let hash = hashCache.get(s);
  if (!hash) {
    hash = hashOf({
      id: s.id,
      startedAt: s.startedAt,
      plannedTrials: s.plannedTrials,
      baselineSec: s.baselineSec,
      sealed: s.sealed,
      completed: s.completed,
      protocolVersion: s.protocolVersion,
      trials: s.trials
    });
    hashCache.set(s, hash);
  }
  return hash;
}

const deltas = (trials: readonly LabTrial[], type: LabTrial['stimulusType']): number[] =>
  trials.filter(t => !t.excluded && t.stimulusType === type).map(t => t.preHrDelta);

/** Startling minus calm over the clean rounds. The shuffle test runs once there are enough of both. */
function compareScenes(trials: readonly LabTrial[]): GroupComparison | null {
  const startling = deltas(trials, 'AROUSING');
  const calm = deltas(trials, 'CALM');
  const ready = evaluateStatisticalWarmup(startling.length, calm.length).inferentialReady;
  return compareGroups(startling, calm, ready ? HUNCH_PROTOCOL_V4.permutations : 0);
}

const lastActivity = (s: LabSession): number => s.trials[s.trials.length - 1]?.timestamp ?? s.startedAt;

export function buildHunchRecord(s: LabSession, stopReason?: string, endedAt = lastActivity(s)): LedgerRecord {
  const cmp = compareScenes(s.trials);
  const clean = s.trials.filter(t => !t.excluded);
  return {
    id: s.id,
    experiment: 'hunch',
    status: s.completed ? 'completed' : 'stopped',
    ...(s.completed || !stopReason ? {} : { stopReason }),
    protocolVersion: s.protocolVersion ?? null,
    ...(s.protocolVersion === undefined ? { earlierMethod: true as const } : {}),
    startedAt: s.startedAt,
    endedAt,
    counts: {
      planned: s.plannedTrials,
      rounds: s.trials.length,
      startling: clean.filter(t => t.stimulusType === 'AROUSING').length,
      calm: clean.filter(t => t.stimulusType === 'CALM').length,
      skipped: s.trials.length - clean.length
    },
    primary: {
      diffBpm: cmp?.diff ?? null,
      cohenD: cmp?.cohenD ?? null,
      pPermutation: cmp?.pPerm ?? null
    },
    dataHash: hunchDataHash(s)
  };
}

/**
 * Saved strap sessions the ledger does not have yet: ones from before the ledger existed, and
 * ones cut off by a closed page. `nextCheckAt` is when a possibly live session may be judged.
 */
export function findUnloggedSessions(
  sessions: readonly LabSession[],
  ledger: LedgerState,
  activeId: string | null,
  nowMs: number
): { records: LedgerRecord[]; nextCheckAt: number | null } {
  const records: LedgerRecord[] = [];
  let nextCheckAt: number | null = null;
  const missing = sessions
    .filter(s => isSessionPersistable(s) && s.id !== activeId && !findRecord(ledger, s.id))
    .sort((a, b) => a.startedAt - b.startedAt);
  for (const s of missing) {
    const judgeAt = lastActivity(s) + ABANDONED_AFTER_MS;
    if (!s.completed && judgeAt > nowMs) {
      nextCheckAt = Math.min(nextCheckAt ?? judgeAt, judgeAt);
      continue;
    }
    records.push(buildHunchRecord(s, 'page closed'));
  }
  return { records, nextCheckAt };
}

/** Sessions that count: protocol 4, strap, sealed, completed, and unchanged since they were recorded. */
export function selectEvidenceSessions(sessions: readonly LabSession[], ledger: LedgerState): LabSession[] {
  return sessions
    .filter(s => {
      if (s.protocolVersion !== VERSION || !s.sealed || !isSessionPoolable(s)) return false;
      const record = findRecord(ledger, s.id);
      return record?.status === 'completed' && record.dataHash === hunchDataHash(s);
    })
    .sort((a, b) => a.startedAt - b.startedAt);
}

export interface HunchTally {
  completed: number;
  stopped: number;
  /** Completed with results shown while running: listed, not pooled */
  shownLive: number;
  earlierMethod: number;
}

export function tallyHunchLedger(ledger: LedgerState, sessions: readonly LabSession[]): HunchTally {
  const openIds = new Set(sessions.filter(s => !s.sealed).map(s => s.id));
  const tally: HunchTally = { completed: 0, stopped: 0, shownLive: 0, earlierMethod: 0 };
  for (const { record } of ledger.entries) {
    if (record.experiment !== 'hunch') continue;
    if (record.protocolVersion !== VERSION) tally.earlierMethod++;
    else if (record.status === 'stopped') tally.stopped++;
    else if (openIds.has(record.id)) tally.shownLive++;
    else tally.completed++;
  }
  return tally;
}

export interface ExpectationDrift {
  /** Change in the waiting-window shift (bpm) per extra calm round in a row just before */
  slope: number;
  ciLow: number;
  ciHigh: number;
  n: number;
}

/**
 * Looks for guessing patterns ("three calm ones, the next must be startling"). Each round is
 * scored by the streak just before it: +k after k calm scenes in a row, -k after k startling
 * ones. The slope of the waiting-window shift on that score is fitted within sessions.
 */
export function computeExpectationDrift(sessions: readonly (readonly LabTrial[])[]): ExpectationDrift | null {
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let n = 0;
  let groups = 0;
  for (const trials of sessions) {
    const xs: number[] = [];
    const ys: number[] = [];
    let streak = 0;
    trials.forEach((t, i) => {
      if (i > 0 && !t.excluded) {
        xs.push(streak);
        ys.push(t.preHrDelta);
      }
      const step = t.stimulusType === 'CALM' ? 1 : -1;
      streak = Math.sign(streak) === step ? streak + step : step;
    });
    if (xs.length < 2) continue;
    const mx = mean(xs);
    const my = mean(ys);
    for (let i = 0; i < xs.length; i++) {
      sxx += (xs[i] - mx) ** 2;
      sxy += (xs[i] - mx) * (ys[i] - my);
      syy += (ys[i] - my) ** 2;
    }
    n += xs.length;
    groups++;
  }
  const df = n - groups - 1;
  if (df < 5 || sxx < 1e-9) return null;
  const slope = sxy / sxx;
  const se = Math.sqrt(Math.max(0, syy - slope * sxy) / df / sxx);
  return { slope, ciLow: slope - 1.96 * se, ciHigh: slope + 1.96 * se, n };
}

export interface HunchEvidence {
  sessions: number;
  cleanRounds: number;
  comparison: GroupComparison | null;
  z: number | null;
  bf10: number | null;
  drift: ExpectationDrift | null;
  /** Pooled z after each session. Null while there are too few rounds of either scene. */
  curve: (number | null)[];
}

/** Evidence for a difference between the scenes against pure chance. Null before the shuffle test runs. */
export function hunchBayesFactor(cmp: GroupComparison | null): number | null {
  if (!cmp || cmp.pPerm === null) return null;
  return bayesFactorNormal(
    signedZFromP(cmp.pPerm, cmp.diff),
    (cmp.nA * cmp.nB) / (cmp.nA + cmp.nB),
    HUNCH_PROTOCOL_V4.priorTau
  );
}

/** Pooled results so far, keyed by the hashes of the sessions in them. */
const pooledCache = new Map<string, { comparison: GroupComparison | null; z: number | null }>();

/** Recomputes the pooled comparison after every session, pausing between them to keep the page smooth. */
export async function computeHunchEvidence(sessions: readonly LabSession[]): Promise<HunchEvidence> {
  const pooled: LabTrial[] = [];
  const curve: (number | null)[] = [];
  let key = '';
  let last: { comparison: GroupComparison | null; z: number | null } = { comparison: null, z: null };
  for (const s of sessions) {
    pooled.push(...s.trials);
    key = sha256Hex(key + hunchDataHash(s));
    let point = pooledCache.get(key);
    if (!point) {
      const comparison = compareScenes(pooled);
      const p = comparison?.pPerm ?? null;
      point = { comparison, z: p === null ? null : signedZFromP(p, comparison!.diff) };
      pooledCache.set(key, point);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    curve.push(point.z);
    last = point;
  }
  const { comparison, z } = last;
  return {
    sessions: sessions.length,
    cleanRounds: pooled.filter(t => !t.excluded).length,
    comparison,
    z,
    bf10: hunchBayesFactor(comparison),
    drift: computeExpectationDrift(sessions.map(s => s.trials)),
    curve
  };
}

// --- The file that moves the record between devices ---

const FILE_FORMAT = 'heart-experiments';

export function buildExperimentFile(
  ledger: LedgerState,
  sessions: readonly LabSession[],
  fieldRuns: readonly FieldRun[]
): string {
  return JSON.stringify(
    {
      format: FILE_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      protocols: { hunch: HUNCH_PROTOCOL_V4, field: FIELD_PROTOCOL_V1 },
      epochTimesSec: EPOCH_TIMES,
      ledger,
      hunchSessions: sessions.filter(s => findRecord(ledger, s.id)?.dataHash === hunchDataHash(s)),
      fieldRuns: fieldRuns.filter(r => findRecord(ledger, r.id)?.dataHash === fieldDataHash(r))
    },
    null,
    1
  );
}

export type ExperimentFile =
  | { kind: 'ledger'; ledger: LedgerState; sessions: LabSession[]; fieldRuns: FieldRun[] }
  /** A data file saved before the ledger existed */
  | { kind: 'earlier'; sessions: LabSession[] }
  | { kind: 'rejected'; reason: 'unreadable' | 'changed' };

const optional = (v: unknown, type: string): boolean => v === undefined || typeof v === type;

function isStoredSession(v: any): v is LabSession {
  return (
    isSessionPersistable(v) &&
    [v.startedAt, v.plannedTrials, v.baselineSec].every(Number.isFinite) &&
    typeof v.sealed === 'boolean' &&
    typeof v.completed === 'boolean' &&
    optional(v.protocolVersion, 'number') &&
    v.trials.every(
      (t: any) =>
        t !== null &&
        typeof t === 'object' &&
        (t.stimulusType === 'CALM' || t.stimulusType === 'AROUSING') &&
        [t.trialIndex, t.baselineHr, t.preHrDelta, t.postHrDelta, t.baselineCoverage, t.preCoverage, t.cooldownSec, t.timestamp].every(
          Number.isFinite
        ) &&
        typeof t.excluded === 'boolean' &&
        optional(t.excludeReason, 'string') &&
        Array.isArray(t.epoch) &&
        t.epoch.every((e: unknown) => e === null || Number.isFinite(e))
    )
  );
}

export function parseExperimentFile(text: string): ExperimentFile {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return { kind: 'rejected', reason: 'unreadable' };
  }
  if (data?.format === FILE_FORMAT) {
    const { ledger, hunchSessions, fieldRuns = [] } = data;
    if (
      !isLedgerState(ledger) ||
      !Array.isArray(hunchSessions) ||
      !hunchSessions.every(isStoredSession) ||
      !Array.isArray(fieldRuns) ||
      !fieldRuns.every(isFieldRun)
    ) {
      return { kind: 'rejected', reason: 'unreadable' };
    }
    const intact =
      verifyLedger(ledger).ok &&
      hunchSessions.every(s => findRecord(ledger, s.id)?.dataHash === hunchDataHash(s)) &&
      fieldRuns.every(r => findRecord(ledger, r.id)?.dataHash === fieldDataHash(r));
    return intact ? { kind: 'ledger', ledger, sessions: hunchSessions, fieldRuns } : { kind: 'rejected', reason: 'changed' };
  }
  if (Array.isArray(data?.sessions)) {
    // Protocol 4 sessions only travel inside a ledger file.
    return {
      kind: 'earlier',
      sessions: data.sessions.filter(isStoredSession).filter((s: LabSession) => s.protocolVersion === undefined)
    };
  }
  return { kind: 'rejected', reason: 'unreadable' };
}
