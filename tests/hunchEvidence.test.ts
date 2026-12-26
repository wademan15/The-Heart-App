import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLabTrial,
  ingestRrPacket,
  type LabSession,
  type LabTrial
} from '../services/prestimulus_labDsp.ts';
import {
  compareGroups,
  coinFromByte,
  cryptoCoin,
  cryptoDrawByte,
  cryptoUniform,
  windowHrClosed,
  type BeatSample
} from '../services/prestimulusStats.ts';
import {
  ABANDONED_AFTER_MS,
  buildExperimentFile,
  buildHunchRecord,
  computeExpectationDrift,
  computeHunchEvidence,
  findUnloggedSessions,
  hunchDataHash,
  parseExperimentFile,
  selectEvidenceSessions,
  tallyHunchLedger
} from '../services/hunchEvidence.ts';
import { appendRecord, createLedger } from '../services/experimentLedger.ts';
import { loadH10Recording } from './helpers/h10Replay.ts';

/** Repeatable uniform numbers for synthetic rounds. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const trial = (i: number, startling: boolean, preHrDelta: number, extra: Partial<LabTrial> = {}): LabTrial => ({
  trialIndex: i,
  stimulusType: startling ? 'AROUSING' : 'CALM',
  baselineHr: 60,
  preHrDelta,
  postHrDelta: 0,
  baselineCoverage: 1,
  preCoverage: 1,
  excluded: false,
  epoch: [null, 0.1],
  cooldownSec: 4,
  origin: 'HARDWARE',
  timestamp: 1000 * i,
  ...extra
});

const session = (id: string, startedAt: number, extra: Partial<LabSession> = {}, effect = 0): LabSession => {
  const rand = rng(startedAt + 7);
  return {
    id,
    startedAt,
    plannedTrials: 20,
    baselineSec: 8,
    sealed: true,
    completed: true,
    origin: 'HARDWARE',
    persisted: true,
    protocolVersion: 4,
    trials: Array.from({ length: 20 }, (_, i) => {
      const startling = rand() < 0.5;
      return trial(i + 1, startling, rand() - 0.5 + (startling ? effect : 0));
    }),
    ...extra
  };
};
const ledgerOf = (sessions: LabSession[]) =>
  sessions.reduce((l, s) => appendRecord(l, buildHunchRecord(s), 1), createLedger('test', 1));

test('draws use the system random source only', () => {
  const original = Math.random;
  Math.random = () => {
    throw new Error('Math.random was called');
  };
  try {
    let ones = 0;
    for (let i = 0; i < 4000; i++) if (cryptoCoin()) ones++;
    assert.ok(Math.abs(ones - 2000) < 200, `${ones} of 4000`);
    const u = cryptoUniform(3, 7);
    assert.ok(u >= 3 && u < 7);
    assert.equal(coinFromByte(6), false);
    assert.equal(coinFromByte(7), true);
  } finally {
    Math.random = original;
  }
});

test('without a system random source there is no draw at all', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  try {
    assert.throws(() => cryptoDrawByte(), /random source/);
    assert.throws(() => cryptoUniform(0, 1), /random source/);
  } finally {
    Object.defineProperty(globalThis, 'crypto', original);
  }
});

test('nothing after the reveal can reach the waiting window', () => {
  const before: BeatSample[] = Array.from({ length: 20 }, (_, i) => ({ t: 700 + i * 900, rr: 900, valid: true }));
  const reveal = 17_100;
  const early = before.filter(b => b.t <= reveal);
  const lastT = early[early.length - 1].t;
  const after = (rr: number): BeatSample[] => [...early, { t: lastT + rr, rr, valid: true }];

  assert.deepEqual(
    windowHrClosed(after(900), reveal - 5000, reveal),
    windowHrClosed(after(1050), reveal - 5000, reveal)
  );
  const build = (rr: number) =>
    buildLabTrial({
      trialIndex: 1,
      stimulusType: 'CALM',
      beats: after(rr),
      revealAtMs: reveal,
      baselineSec: 8,
      cooldownSec: 4,
      drawByte: 2,
      sqiDegradedDuringTrial: false,
      cardiacPhaseGating: false,
      canTagCardiacPhase: false,
      origin: 'HARDWARE',
      timestampMs: 1
    });
  const a = build(900);
  const b = build(1050);
  assert.equal(a.excluded, false);
  assert.equal(a.preHrDelta, b.preHrDelta);
  assert.equal(a.baselineHr, b.baselineHr);
  assert.deepEqual(a.epoch.slice(0, 19), b.epoch.slice(0, 19), 'curve up to and including 0 s');
  assert.notDeepEqual(a.epoch.slice(19), b.epoch.slice(19), 'the scene itself is still measured');
});

test('guess-pattern drift finds a planted streak slope and stays near 0 on shuffled data', () => {
  const rand = rng(5);
  const make = (slope: number) =>
    Array.from({ length: 40 }, (_, s) => {
      let streak = 0;
      return Array.from({ length: 30 }, (_, i) => {
        const startling = rand() < 0.5;
        const t = trial(i + 1, startling, s * 0.1 + slope * streak + (rand() - 0.5));
        const step = startling ? -1 : 1;
        streak = Math.sign(streak) === step ? streak + step : step;
        return t;
      });
    });
  const planted = computeExpectationDrift(make(0.3))!;
  assert.ok(Math.abs(planted.slope - 0.3) < 0.03, `${planted.slope}`);
  assert.ok(planted.ciLow > 0);
  const none = computeExpectationDrift(make(0))!;
  assert.ok(Math.abs(none.slope) < 0.03 && none.ciLow < 0 && none.ciHigh > 0, JSON.stringify(none));
  assert.equal(computeExpectationDrift([]), null);
});

test('only completed, sealed protocol 4 sessions that match their record count', async () => {
  const good = [session('a', 1), session('b', 2)];
  const others = [
    session('open', 3, { sealed: false }),
    session('stopped', 4, { completed: false }),
    session('old', 5, { protocolVersion: undefined })
  ];
  const all = [...good, ...others];
  const ledger = ledgerOf(all);
  assert.deepEqual(selectEvidenceSessions(all, ledger).map(s => s.id), ['a', 'b']);
  assert.deepEqual(tallyHunchLedger(ledger, all), { completed: 2, stopped: 1, shownLive: 1, earlierMethod: 1 });
  assert.equal(ledger.entries[4].record.earlierMethod, true);

  const tampered = structuredClone(good[0]);
  tampered.trials[0].preHrDelta += 1;
  assert.deepEqual(selectEvidenceSessions([tampered, good[1]], ledger).map(s => s.id), ['b']);

  const e = await computeHunchEvidence(good);
  assert.equal(e.cleanRounds, 40);
  assert.equal(e.curve.length, 2);
  assert.equal(e.curve[1], e.z);
});

test('evidence rises with a real difference and favours chance without one', async () => {
  const many = (effect: number) => Array.from({ length: 12 }, (_, i) => session(`s${effect}-${i}`, i + 1, {}, effect));
  const real = await computeHunchEvidence(many(0.5));
  assert.ok(real.z! > 3 && real.bf10! > 10, `z ${real.z} BF ${real.bf10}`);
  const none = await computeHunchEvidence(many(0));
  assert.ok(none.bf10! < 1, `BF ${none.bf10}`);
  assert.equal((await computeHunchEvidence([])).z, null);
});

test('sessions from before the ledger and cut-off sessions get their entry; a live one does not', () => {
  const start = 1_000_000;
  const cut = session('cut', start, { completed: false, trials: [] });
  const old = session('old', 5, { protocolVersion: undefined });
  const empty = createLedger('t', 1);
  const soon = findUnloggedSessions([cut, old], empty, null, start + 1000);
  assert.deepEqual(soon.records.map(r => r.id), ['old']);
  assert.equal(soon.nextCheckAt, start + ABANDONED_AFTER_MS);
  const later = findUnloggedSessions([cut, old], empty, null, start + ABANDONED_AFTER_MS);
  assert.deepEqual(later.records.map(r => [r.id, r.status, r.stopReason]), [
    ['old', 'completed', undefined],
    ['cut', 'stopped', 'page closed']
  ]);
  assert.deepEqual(findUnloggedSessions([cut], empty, 'cut', start + 1e9).records, []);
  const demo = session('demo', 1, { simulated: true });
  assert.deepEqual(findUnloggedSessions([demo], empty, null, 1e12).records, []);
});

test('the record file carries everything, and a changed file is refused', () => {
  const sessions = [session('a', 1), session('b', 2, { completed: false })];
  const text = buildExperimentFile(ledgerOf(sessions), sessions, []);
  const back = parseExperimentFile(text);
  assert.equal(back.kind, 'ledger');
  if (back.kind !== 'ledger') return;
  assert.deepEqual(back.sessions.map(hunchDataHash), sessions.map(hunchDataHash));

  const data = JSON.parse(text);
  data.hunchSessions[0].trials[0].preHrDelta = 5;
  assert.deepEqual(parseExperimentFile(JSON.stringify(data)), { kind: 'rejected', reason: 'changed' });
  assert.deepEqual(parseExperimentFile('not json'), { kind: 'rejected', reason: 'unreadable' });
  assert.deepEqual(parseExperimentFile('null'), { kind: 'rejected', reason: 'unreadable' });

  const earlier = parseExperimentFile(
    JSON.stringify({ version: 3, sessions: [session('v3', 1, { protocolVersion: undefined }), session('x', 2), session('sim', 3, { simulated: true })] })
  );
  assert.equal(earlier.kind === 'earlier' && earlier.sessions.map(s => s.id).join(), 'v3');
});

test('a real H10 rest recording gives clean rounds, and coin flips over it match chance', () => {
  const { strapRr } = loadH10Recording('rest');
  let beats: BeatSample[] = [];
  const all: BeatSample[] = [];
  let rr: number[] = [];
  for (const { tMs, rrMs } of strapRr) {
    const next = [...rr, rrMs].slice(-1500);
    const res = ingestRrPacket({
      prevRr: rr,
      currRr: next,
      existingBeats: beats,
      nowMs: tMs,
      elapsedSinceLastPacketMs: 1000,
      lastBeatTimeChanged: true
    });
    beats = res.beats;
    all.push(beats[beats.length - 1]);
    rr = next;
  }
  const rounds: number[] = [];
  let clean = 0;
  let total = 0;
  for (let at = all[0].t + 15_000; at < all[all.length - 1].t - 5000; at += 20_000) {
    const t = buildLabTrial({
      trialIndex: ++total,
      stimulusType: 'CALM',
      beats: all,
      revealAtMs: at,
      baselineSec: 8,
      cooldownSec: 4,
      sqiDegradedDuringTrial: false,
      cardiacPhaseGating: false,
      canTagCardiacPhase: false,
      origin: 'HARDWARE',
      timestampMs: at
    });
    if (t.excluded) continue;
    clean++;
    rounds.push(t.preHrDelta);
  }
  assert.ok(total >= 20 && clean / total > 0.9, `${clean} of ${total} clean`);
  assert.ok(new Set(rounds).size > clean / 2, 'a living heart gives different values');

  const rand = rng(11);
  let hits = 0;
  const runs = 400;
  for (let i = 0; i < runs; i++) {
    const a: number[] = [];
    const b: number[] = [];
    rounds.forEach(v => (rand() < 0.5 ? a : b).push(v));
    if ((compareGroups(a, b, 400)?.pPerm ?? 1) < 0.05) hits++;
  }
  assert.ok(hits / runs > 0.015 && hits / runs < 0.09, `${hits} of ${runs} below 5%`);
});
