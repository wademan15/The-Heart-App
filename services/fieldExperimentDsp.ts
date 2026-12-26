/**
 * Heart Field, protocol 1: does a stream of random bits lean the way the person aims while
 * their heart rhythm is coherent? The frozen card, the numbers of one run, and the evidence
 * that adds up across runs.
 */
import { hashOf, type LedgerRecord, type LedgerState } from './experimentLedger.ts';
import { bayesFactorNormal, normCdf, pearson, stoufferZ } from './experimentStats.ts';

export type FieldAim = 'up' | 'down';

/** Any change to this card is a new version, and versions are never pooled together. */
export const FIELD_PROTOCOL_V1 = Object.freeze({
  version: 1,
  bitsPerSecond: 200,
  source: 'system random source, one draw on every whole second',
  maxLateMs: 250,
  lateDraws: 'a missing second, never filled in afterwards',
  aims: Object.freeze(['up', 'down']),
  minuteChoices: Object.freeze([5, 10, 20]),
  hiddenDuringRun: 'everything about the bits',
  primaryMeasure: 'correlation r between coherence and the aimed deviation, second by second',
  test: 'one-sided, z = sum((c - mean c) x aimed z) / sqrt(sum((c - mean c)^2)), standard normal for fair bits',
  secondaryMeasure: 'aimed deviation Z = sum of aimed z / sqrt(seconds)',
  minValidSec: 240,
  minCoherenceSd: 3,
  acrossRuns: 'Stouffer Z over every completed, scoreable strap run of this version',
  priorTau: 0.5
});

export interface FieldRun {
  id: string;
  startedAt: number;
  endedAt: number;
  aim: FieldAim;
  minutes: number;
  completed: boolean;
  protocolVersion: number;
  source: 'system';
  origin: 'HARDWARE' | 'SIMULATOR' | 'UNVERIFIED';
  /** Count of 1s in each second's 200 bits, null for a missing second */
  ones: (number | null)[];
  coherence: (number | null)[];
}

export interface FieldAnalysis {
  scoreable: boolean;
  notScoreableBecause: 'too-short' | 'flat-coherence' | null;
  /** Seconds that have both a draw and a coherence reading */
  validSec: number;
  missingSec: number;
  bits: number;
  ones: number;
  r: number | null;
  p: number | null;
  zRun: number | null;
  aimedZ: number | null;
}

const BITS = FIELD_PROTOCOL_V1.bitsPerSecond;

/** Deviation of one second's count from a fair coin, positive in the aimed direction. */
export const aimedDeviation = (ones: number, aim: FieldAim): number =>
  ((aim === 'up' ? 1 : -1) * (ones - BITS / 2)) / Math.sqrt(BITS / 4);

export function analyzeFieldRun(run: FieldRun): FieldAnalysis {
  const coherence: number[] = [];
  const deviation: number[] = [];
  let drawn = 0;
  let ones = 0;
  let aimedSum = 0;
  run.ones.forEach((count, i) => {
    if (count === null) return;
    const dev = aimedDeviation(count, run.aim);
    drawn++;
    ones += count;
    aimedSum += dev;
    const c = run.coherence[i];
    if (c !== null) {
      coherence.push(c);
      deviation.push(dev);
    }
  });
  const n = coherence.length;
  const mean = coherence.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const sd = Math.sqrt(coherence.reduce((a, c) => a + (c - mean) ** 2, 0) / Math.max(1, n - 1));
  const notScoreableBecause =
    n < FIELD_PROTOCOL_V1.minValidSec ? 'too-short' : sd < FIELD_PROTOCOL_V1.minCoherenceSd ? 'flat-coherence' : null;
  // Fair bits are independent with known variance, so this weighted sum is standard normal
  // whatever shape the coherence series has. Time-shift tests pass too often on slow series.
  const zRun = notScoreableBecause
    ? null
    : coherence.reduce((sum, c, i) => sum + (c - mean) * deviation[i], 0) / (sd * Math.sqrt(n - 1));
  return {
    scoreable: zRun !== null,
    notScoreableBecause,
    validSec: n,
    missingSec: run.ones.length - drawn,
    bits: drawn * BITS,
    ones,
    r: notScoreableBecause ? null : pearson(coherence, deviation),
    p: zRun === null ? null : normCdf(-zRun),
    zRun,
    aimedZ: drawn > 0 ? aimedSum / Math.sqrt(drawn) : null
  };
}

export const fieldDataHash = (run: FieldRun): string => hashOf(run);

export function buildFieldRecord(run: FieldRun, stopReason?: string): LedgerRecord {
  const a = analyzeFieldRun(run);
  return {
    id: run.id,
    experiment: 'field',
    status: run.completed ? 'completed' : 'stopped',
    ...(run.completed || !stopReason ? {} : { stopReason }),
    protocolVersion: run.protocolVersion,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    counts: {
      minutes: run.minutes,
      aimUp: run.aim === 'up' ? 1 : 0,
      validSec: a.validSec,
      missingSec: a.missingSec,
      bits: a.bits,
      ones: a.ones,
      scoreable: a.scoreable ? 1 : 0
    },
    primary: { r: a.r, p: a.p, zRun: a.zRun, aimedZ: a.aimedZ },
    dataHash: fieldDataHash(run)
  };
}

export interface FieldEvidence {
  counted: number;
  stopped: number;
  notScoreable: number;
  /** Combined z of the heart link (primary) and of the plain aimed deviation (secondary) */
  linkZ: number | null;
  linkP: number | null;
  linkBf10: number | null;
  aimedZ: number | null;
  aimedBf10: number | null;
  /** Combined link z after each counted run */
  curve: number[];
  /** Every bit ever drawn for a strap run, stopped ones included: checks the source itself */
  bits: number;
  ones: number;
}

export function computeFieldEvidence(ledger: LedgerState): FieldEvidence {
  const records = ledger.entries
    .map(e => e.record)
    .filter(r => r.experiment === 'field' && r.protocolVersion === FIELD_PROTOCOL_V1.version)
    .sort((a, b) => a.startedAt - b.startedAt);
  const completed = records.filter(r => r.status === 'completed');
  const counted = completed.filter(r => r.counts.scoreable === 1);
  const linkZs = counted.map(r => r.primary.zRun ?? 0);
  const linkZ = stoufferZ(linkZs);
  const aimedZ = stoufferZ(counted.map(r => r.primary.aimedZ ?? 0));
  const bf = (z: number | null) => (z === null ? null : bayesFactorNormal(z, counted.length, FIELD_PROTOCOL_V1.priorTau));
  const total = (key: string) => records.reduce((sum, r) => sum + (r.counts[key] ?? 0), 0);
  return {
    counted: counted.length,
    stopped: records.length - completed.length,
    notScoreable: completed.length - counted.length,
    linkZ,
    linkP: linkZ === null ? null : normCdf(-linkZ),
    linkBf10: bf(linkZ),
    aimedZ,
    aimedBf10: bf(aimedZ),
    curve: linkZs.map((_, i) => stoufferZ(linkZs.slice(0, i + 1))!),
    bits: total('bits'),
    ones: total('ones')
  };
}

/** Shape check for a run that comes from storage or a file. */
export function isFieldRun(v: any): v is FieldRun {
  const series = (s: unknown): boolean =>
    Array.isArray(s) && s.every(n => n === null || Number.isFinite(n));
  return (
    v !== null &&
    typeof v === 'object' &&
    typeof v.id === 'string' &&
    (v.aim === 'up' || v.aim === 'down') &&
    [v.startedAt, v.endedAt, v.minutes, v.protocolVersion].every(Number.isFinite) &&
    typeof v.completed === 'boolean' &&
    v.origin === 'HARDWARE' &&
    series(v.ones) &&
    series(v.coherence) &&
    v.ones.length === v.coherence.length
  );
}
