import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIRST_HOLD_SEC,
  HOLD_CEILING_SEC,
  TABLE_MIN_REST_SEC,
  appendRrPacket,
  buildHoldTable,
  buildSessionPlan,
  cleanHoldBeats,
  measureHold,
  measureRest,
  nextHoldLimitSec,
  summarizeRetention,
  type HoldMark,
  type HoldResult,
  type RetentionSession
} from '../services/retentionDsp.ts';
import { RetentionEngine, type RetentionEvent } from '../services/retentionEngine.ts';

type Beat = { t: number; rr: number; valid: boolean };

/** Beats following a heart-rate curve given in seconds. */
function beatsFrom(hrAt: (sec: number) => number, fromSec: number, toSec: number): Beat[] {
  const out: Beat[] = [];
  let t = fromSec * 1000;
  while (t < toSec * 1000) {
    const rr = 60000 / hrAt(t / 1000);
    t += rr;
    out.push({ t, rr, valid: true });
  }
  return out;
}

const lerp = (a: number, b: number, p: number) => a + (b - a) * Math.max(0, Math.min(1, p));

/** Rest at 72, hold from 0 to 45 s slowing to 54 at 40 s, 96 at 12 s after, back to 72 at 25 s after. */
const planted = (s: number) => {
  if (s < 0) return 72;
  if (s < 45) return lerp(72, 54, s / 40);
  if (s < 57) return lerp(54, 96, (s - 45) / 12);
  return lerp(96, 72, (s - 57) / 13);
};

const mark = (over: Partial<HoldMark> = {}): HoldMark => ({
  index: 0,
  lung: 'empty',
  startMs: 0,
  endMs: 45000,
  targetSec: 90,
  endedBy: 'tap',
  chargeBreaths: 30,
  nextMs: 110000,
  ...over
});

const near = (actual: number | null, expected: number, tol: number, label: string) => {
  assert.ok(actual !== null && Math.abs(actual - expected) <= tol, `${label}: got ${actual}, want ${expected} +/- ${tol}`);
};

test('measureHold recovers a planted slowing, rebound and settling', () => {
  const h = measureHold(cleanHoldBeats(beatsFrom(planted, -60, 110)), mark(), 72);
  assert.equal(h.holdSec, 45);
  assert.equal(h.cleanPct, 100);
  near(h.startHr, 72, 0.5, 'startHr');
  near(h.lowestHr, 54, 0.6, 'lowestHr');
  near(h.lowestAtSec, 41, 2.5, 'lowestAtSec');
  near(h.dropBpm, 18, 1, 'dropBpm');
  near(h.dropPct, 25, 1.5, 'dropPct');
  near(h.slowingPer10s, 4.5, 0.3, 'slowingPer10s');
  near(h.endHr, 54, 0.6, 'endHr');
  near(h.reboundHr, 96, 2.5, 'reboundHr');
  near(h.reboundAtSec, 12, 1.5, 'reboundAtSec');
  near(h.settleSec, 23, 3, 'settleSec');
  assert.ok(h.holdRmssd !== null && h.holdRmssd > 0);
});

test('one ectopic beat with its pause does not become the lowest point', () => {
  const clean = beatsFrom(planted, -60, 110);
  const i = clean.findIndex(b => b.t > 20000);
  const total = clean[i].rr + clean[i + 1].rr;
  const early = clean[i].rr * 0.55;
  const beats = clean.slice();
  beats[i] = { ...clean[i], rr: early, t: clean[i].t - clean[i].rr + early };
  beats[i + 1] = { ...clean[i + 1], rr: total - early };
  const cleaned = cleanHoldBeats(beats);
  assert.equal(cleaned[i].valid, false);
  assert.equal(cleaned[i + 1].valid, false);
  const h = measureHold(cleaned, mark(), 72);
  near(h.lowestHr, 54, 0.6, 'lowestHr');
  near(h.lowestAtSec, 41, 2.5, 'lowestAtSec');
});

test('real fast slowing survives the beat rules, and a sudden new level is picked up again', () => {
  const fast = beatsFrom(s => (s < 0 ? 90 : lerp(90, 50, s / 6)), -20, 30);
  assert.ok(cleanHoldBeats(fast).every(b => b.valid));
  const jump = cleanHoldBeats(beatsFrom(s => (s < 0 ? 110 : 60), -20, 30));
  assert.ok(jump.filter(b => b.t > 6000).every(b => b.valid));
});

test('a deep, smooth breathing swing is kept whole', () => {
  const swing = [848, 769, 783, 829, 903, 1071, 1260, 1265, 1102, 954, 856, 793, 775, 800, 858, 1004, 1198, 1340, 1176, 962, 853];
  let t = 0;
  assert.ok(cleanHoldBeats(swing.map(rr => ({ t: (t += rr), rr, valid: true }))).every(b => b.valid));
});

test('under 70% clean coverage the time stays and the body numbers are null', () => {
  const beats = beatsFrom(planted, -60, 110).filter(b => b.t < 10000 || b.t > 28000);
  const h = measureHold(cleanHoldBeats(beats), mark(), 72);
  assert.equal(h.holdSec, 45);
  assert.ok(h.cleanPct < 70);
  for (const key of ['startHr', 'lowestHr', 'dropBpm', 'slowingPer10s', 'reboundHr', 'settleSec', 'holdRmssd'] as const) {
    assert.equal(h[key], null, key);
  }
});

test('settling is null when the next phase starts first', () => {
  const beats = cleanHoldBeats(beatsFrom(planted, -60, 110));
  assert.equal(measureHold(beats, mark({ nextMs: 72000 }), 72).settleSec, null);
  assert.equal(measureHold(beats, mark(), null).settleSec, null);
});

test('measureRest needs 30 s of beats', () => {
  const beats = cleanHoldBeats(beatsFrom(() => 60, -25, 0));
  assert.equal(measureRest(beats, -60000, 0), null);
  const full = measureRest(cleanHoldBeats(beatsFrom(() => 60, -60, 0)), -60000, 0);
  near(full?.hr ?? null, 60, 0.1, 'rest hr');
  assert.equal(full?.rmssd, 0);
});

test('open holds grow in small steps from the own best, up to the ceiling', () => {
  assert.equal(nextHoldLimitSec(0), FIRST_HOLD_SEC);
  assert.equal(nextHoldLimitSec(20), FIRST_HOLD_SEC);
  assert.equal(nextHoldLimitSec(60), 65);
  assert.equal(nextHoldLimitSec(178), HOLD_CEILING_SEC);
  assert.equal(nextHoldLimitSec(400), HOLD_CEILING_SEC);
});

test('buildHoldTable: rests shrink to a one-minute floor, holds climb from 40% to 80%', () => {
  const rests = buildHoldTable('SHORTER_RESTS', 100);
  assert.deepEqual(rests.map(r => r.restBeforeSec), [120, 110, 100, 90, 80, 70, 60, 60]);
  assert.ok(rests.every(r => r.targetSec === 50));
  const holds = buildHoldTable('LONGER_HOLDS', 100);
  assert.deepEqual(holds.map(r => r.targetSec), [40, 46, 51, 57, 63, 69, 74, 80]);
  assert.ok(holds.every(r => r.restBeforeSec === 120));
  for (const kind of ['SHORTER_RESTS', 'LONGER_HOLDS'] as const) {
    for (const row of buildHoldTable(kind, 600)) {
      assert.ok(row.targetSec <= HOLD_CEILING_SEC * 0.8 && row.restBeforeSec >= TABLE_MIN_REST_SEC);
    }
  }
});

test('without a full-lung best a table session is one open hold', () => {
  const base = { rounds: 3, bestEmptySec: 0, measureFull: false };
  const first = buildSessionPlan({ ...base, program: 'SHORTER_RESTS', bestFullSec: 0 });
  assert.equal(first.length, 1);
  assert.equal(first[0].targetSec, FIRST_HOLD_SEC);
  assert.equal(buildSessionPlan({ ...base, program: 'SHORTER_RESTS', bestFullSec: 80 }).length, 8);
  assert.equal(buildSessionPlan({ ...base, program: 'LONGER_HOLDS', bestFullSec: 80, measureFull: true })[0].targetSec, 85);
});

test('appendRrPacket follows the intervals through bursty delivery and re-anchors after a gap', () => {
  let rr: number[] = [];
  let timeline: Beat[] = [];
  let last = 0;
  const push = (added: number[], nowMs: number) => {
    const next = [...rr, ...added];
    timeline = appendRrPacket({ timeline, prevRr: rr, currRr: next, nowMs, lastPacketMs: last }).timeline;
    rr = next;
    last = nowMs;
  };
  push([800, 810, 790], 10000);
  push([805, 815], 12100);
  push([820], 12500);
  assert.equal(timeline.length, 6);
  for (let i = 1; i < timeline.length; i++) assert.equal(Math.round(timeline[i].t - timeline[i - 1].t), timeline[i].rr);
  push([700], 40000);
  assert.equal(timeline.at(-1)?.t, 40000);
  // The same values arriving again are not new beats
  assert.equal(appendRrPacket({ timeline, prevRr: rr, currRr: rr, nowMs: 41000, lastPacketMs: last }).added, 0);
});

const drive = (engine: RetentionEngine, from: number, to: number, stepMs = 50) => {
  const events: RetentionEvent[] = [];
  for (let t = from; t <= to; t += stepMs) events.push(...engine.step(t));
  return events;
};

test('rounds chain by themselves, a tap ends a hold at once, and the closing rest ends the session', () => {
  const plan = buildSessionPlan({ program: 'ROUNDS', rounds: 3, bestEmptySec: 0, bestFullSec: 0, measureFull: false });
  const e = new RetentionEngine(plan, { chargeBreaths: 20, chargePaceSec: 2.2, recoveryHoldSec: 15 });
  e.start(0);
  let t = 0;
  for (let r = 0; r < 3; r++) {
    while (e.phase !== 'HOLD') e.step((t += 50));
    const began = t;
    drive(e, t, t + 20000);
    t += 20000;
    e.breathe(t);
    assert.equal(e.phase, 'RECOVERY_IN');
    assert.equal(e.marks[r].endMs - began, 20000);
    assert.equal(e.marks[r].chargeBreaths, 20);
  }
  while (e.running) e.step((t += 50));
  assert.equal(e.marks.length, 3);
  assert.ok(e.marks.every(m => m.nextMs !== null && m.nextMs - m.endMs >= 30000));
  assert.ok(e.closingStartMs !== null && e.endedMs - e.closingStartMs >= 60000);
});

test('a hold ends by itself at its target, and the recovery hold also ends on a tap', () => {
  const plan = buildSessionPlan({ program: 'ROUNDS', rounds: 1, bestEmptySec: 60, bestFullSec: 0, measureFull: false });
  const e = new RetentionEngine(plan, { chargeBreaths: 20, chargePaceSec: 2.2, recoveryHoldSec: 15 });
  e.start(0);
  e.skipToHold(1000);
  const events = drive(e, 1000, 66100);
  assert.ok(events.some(ev => ev.type === 'minute'));
  assert.ok(events.some(ev => ev.type === 'target'));
  assert.equal(e.marks[0].endMs - e.marks[0].startMs, 65000);
  assert.equal(e.marks[0].endedBy, 'target');
  drive(e, 66100, 70000);
  assert.equal(e.phase, 'RECOVERY_HOLD');
  e.breathe(70100);
  assert.equal(e.phase, 'CLOSING');
});

test('stop keeps finished holds, drops the running one; a hold slept through is not recorded', () => {
  const plan = buildSessionPlan({ program: 'SHORTER_RESTS', rounds: 3, bestEmptySec: 0, bestFullSec: 60, measureFull: false });
  const e = new RetentionEngine(plan, { chargeBreaths: 0, chargePaceSec: 2.6, recoveryHoldSec: 15 });
  e.start(0);
  let t = 0;
  while (e.phase !== 'HOLD') e.step((t += 50));
  drive(e, t, (t += 31000));
  assert.equal(e.marks.length, 1);
  while (e.phase !== 'HOLD') e.step((t += 50));
  assert.deepEqual(e.stop(t + 5000), [{ type: 'finished', completed: false }]);
  assert.equal(e.marks.length, 1);

  const asleep = new RetentionEngine(plan, { chargeBreaths: 0, chargePaceSec: 2.6, recoveryHoldSec: 15 });
  asleep.start(0);
  let u = 0;
  while (asleep.phase !== 'HOLD') asleep.step((u += 50));
  asleep.step(u + 90000);
  assert.equal(asleep.marks.length, 0);
});

test('summarizeRetention keeps empty and full lungs apart and reads the trend', () => {
  const hold = (holdSec: number, dropBpm: number | null, lung: 'empty' | 'full' = 'empty') =>
    ({ holdSec, dropBpm, lung }) as HoldResult;
  const session = (day: number, holds: HoldResult[]) =>
    ({ id: `s${day}`, startedAt: day * 86400000, holds }) as RetentionSession;
  const newestFirst = [
    session(4, [hold(200, null, 'full')]),
    session(3, [hold(70, 14), hold(60, 12)]),
    session(2, [hold(60, 11)]),
    session(1, [hold(50, null)])
  ];
  const p = summarizeRetention(newestFirst, 'empty');
  assert.equal(p.sessions, 3);
  assert.equal(p.bestSec, 70);
  assert.equal(p.medianHoldSec, 60);
  assert.equal(p.typicalDropBpm, 12);
  assert.equal(p.holdTrendSec, 10);
  assert.equal(p.dropTrendBpm, null);
  assert.deepEqual(p.points.map(x => x.holdSec), [50, 60, 70]);
  assert.equal(summarizeRetention(newestFirst, 'full').bestSec, 200);
});
