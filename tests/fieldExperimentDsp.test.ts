import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFieldRun, buildFieldRecord, computeFieldEvidence, isFieldRun, type FieldRun } from '../services/fieldExperimentDsp.ts';
import { appendRecord, createLedger } from '../services/experimentLedger.ts';
import { buildExperimentFile, parseExperimentFile } from '../services/hunchEvidence.ts';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Slowly wandering coherence with fair bits that lean by `link` ones per coherence point. */
function makeRun(seed: number, link = 0, extra: Partial<FieldRun> = {}): FieldRun {
  const rand = rng(seed);
  let c = 50;
  const coherence: number[] = [];
  const ones: number[] = [];
  for (let i = 0; i < 300; i++) {
    c = Math.max(5, Math.min(95, c + (rand() - 0.5) * 14 + (50 - c) * 0.03));
    let count = 0;
    for (let b = 0; b < 200; b++) if (rand() < 0.5 + (link * (c - 50)) / 200) count++;
    coherence.push(Math.round(c * 10) / 10);
    ones.push(count);
  }
  return {
    id: `f${seed}`,
    startedAt: seed,
    endedAt: seed + 300_000,
    aim: 'up',
    minutes: 5,
    completed: true,
    protocolVersion: 1,
    source: 'system',
    origin: 'HARDWARE',
    ones,
    coherence,
    ...extra
  };
}

test('independent bits pass the 5% line about 5% of the time', () => {
  let hits = 0;
  let zSum = 0;
  let zSq = 0;
  const runs = 1000;
  for (let i = 0; i < runs; i++) {
    const a = analyzeFieldRun(makeRun(1000 + i));
    if (a.p! < 0.05) hits++;
    zSum += a.zRun!;
    zSq += a.zRun! ** 2;
  }
  assert.ok(hits >= 28 && hits <= 72, `${hits} of ${runs}`);
  assert.ok(Math.abs(zSum / runs) < 0.1, `mean z ${zSum / runs}`);
  assert.ok(Math.abs(zSq / runs - 1) < 0.15, `z variance ${zSq / runs}`);
});

test('a planted link is found, and flips sign with the aim', () => {
  const up = analyzeFieldRun(makeRun(7, 0.25));
  assert.ok(up.p! < 0.02 && up.zRun! > 2, JSON.stringify(up));
  const down = analyzeFieldRun(makeRun(7, 0.25, { aim: 'down' }));
  assert.ok(Math.abs(down.r! + up.r!) < 1e-9);
  assert.ok(Math.abs(down.aimedZ! + up.aimedZ!) < 1e-9);
});

test('flat coherence and short runs are not scoreable', () => {
  const flat = analyzeFieldRun(makeRun(3, 0, { coherence: Array(300).fill(62) }));
  assert.deepEqual([flat.scoreable, flat.notScoreableBecause, flat.r], [false, 'flat-coherence', null]);
  const gaps = makeRun(4);
  gaps.coherence = gaps.coherence.map((c, i) => (i % 3 === 0 ? null : c));
  gaps.ones[1] = null;
  const short = analyzeFieldRun(gaps);
  assert.deepEqual([short.notScoreableBecause, short.validSec, short.missingSec], ['too-short', 199, 1]);
  assert.equal(short.bits, 299 * 200, 'every drawn bit still counts toward the source balance');
});

test('evidence pools completed scoreable runs and shows the rest', () => {
  const runs = [
    makeRun(11, 0.25),
    makeRun(12, 0.25),
    makeRun(13, 0, { completed: false }),
    makeRun(14, 0, { coherence: Array(300).fill(40) })
  ];
  const ledger = runs.reduce((l, r) => appendRecord(l, buildFieldRecord(r), 1), createLedger('t', 1));
  const e = computeFieldEvidence(ledger);
  assert.deepEqual([e.counted, e.stopped, e.notScoreable], [2, 1, 1]);
  assert.equal(e.curve.length, 2);
  assert.equal(e.curve[1], e.linkZ);
  assert.ok(e.linkP! < 0.01 && e.linkBf10! > 3, JSON.stringify(e));
  assert.equal(e.bits, 4 * 300 * 200);
  assert.equal(computeFieldEvidence(createLedger('x', 1)).linkP, null);
});

test('field runs travel in the record file, and changed bits are refused', () => {
  const run = makeRun(21);
  const ledger = appendRecord(createLedger('t', 1), buildFieldRecord(run), 1);
  const text = buildExperimentFile(ledger, [], [run]);
  const back = parseExperimentFile(text);
  assert.ok(back.kind === 'ledger');
  assert.deepEqual(back.fieldRuns, [run]);
  const data = JSON.parse(text);
  data.fieldRuns[0].ones[5] += 1;
  assert.deepEqual(parseExperimentFile(JSON.stringify(data)), { kind: 'rejected', reason: 'changed' });
  delete data.fieldRuns;
  assert.equal(parseExperimentFile(JSON.stringify(data)).kind, 'ledger', 'files saved before the Field existed still load');
  assert.equal(isFieldRun({ ...run, origin: 'SIMULATOR' }), false);
});
