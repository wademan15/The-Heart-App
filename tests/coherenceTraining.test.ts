import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesizeHolisticState } from '../services/holisticDashboardDsp.ts';
import { measureGuideLock } from '../services/guideLock.ts';
import { timedBeats } from '../services/timedBeats.ts';
import { loadH10Recording, replayThroughApp } from './helpers/h10Replay.ts';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear()
  }
});

const T = await import('../services/coherenceTraining.ts');
const journal = await import('../services/calmSessionJournal.ts');
type Zone = import('../services/coherenceTraining.ts').TrainingZone;
type Source = import('../services/calmSessionJournal.ts').PracticeSource;

const LIMITS = { mid: 40, high: 60, personal: false };

beforeEach(() => mem.clear());

const finished = (id: string, highShare: number, over: Record<string, unknown> = {}) => ({
  id,
  timestamp: Date.UTC(2026, 11, 26, 12),
  dateKey: '2026-12-26',
  durationSec: 180,
  level: 1,
  zoneSec: { low: 0, mid: 180 * (1 - highShare), high: 180 * highShare },
  longestHighSec: 30,
  settledScore: 50,
  ...over
});

const entryInput = (source: Source, durationSec: number) => ({
  durationSec, source, protocolId: 'p', protocolLabel: 'Guided Breath', cadenceBpm: 5.5,
  beforeBpm: 60, afterBpm: 58, beforeBalance: 40, afterBalance: 50, beforeHrvMs: 40, afterHrvMs: 50
});

/** Runs a whole session through the engine the way App does. */
function runSession(engine: InstanceType<typeof T.TrainingEngine>, source: Source, score: (sec: number) => number | null, sec: number, key: number) {
  for (let i = 0; i <= sec; i++) engine.tick({ running: true, sessionKey: key, source, score: score(i) }, key + i * 1000);
  const { entry } = journal.appendCalmEntry({ ...entryInput(source, sec), ...engine.finish(source) });
  engine.commit(entry);
  return entry;
}

test('a zone changes only after three seconds on the far side of a limit', () => {
  const c = new T.ZoneClassifier(LIMITS);
  assert.equal(c.update(50, 0), 'mid');
  assert.equal(c.update(65, 1000), 'mid');
  assert.equal(c.update(65, 3000), 'mid');
  assert.equal(c.update(55, 3500), 'mid', 'back inside: the hold starts over');
  assert.equal(c.update(65, 4000), 'mid');
  assert.equal(c.update(65, 6999), 'mid');
  assert.equal(c.update(65, 7000), 'high');
});

test('a zone that was reached is kept until the score is clearly below its limit', () => {
  const c = new T.ZoneClassifier(LIMITS);
  c.update(60, 0);
  for (let i = 1; i <= 20; i++) assert.equal(c.update(58, i * 1000), 'high', '58 is just under the limit of 60');
  c.update(56, 21_000);
  assert.equal(c.update(56, 24_000), 'mid');
});

test('a big jump lands only as far as the score stayed for the whole hold', () => {
  const c = new T.ZoneClassifier(LIMITS);
  c.update(20, 0);
  c.update(70, 1000);
  c.update(50, 2000);
  assert.equal(c.update(70, 4000), 'mid');
});

test('a score that wobbles across a limit every second never moves the bar', () => {
  const c = new T.ZoneClassifier(LIMITS);
  const seen = new Set<Zone>();
  for (let i = 0; i < 120; i++) seen.add(c.update(i % 2 ? 61 : 59, i * 1000));
  assert.deepEqual([...seen], ['mid']);
});

test('a dropout pauses the count and is never booked as low', () => {
  const t = new T.ZoneTally(1, LIMITS);
  let now = 0;
  const run = (score: number | null, sec: number) => {
    for (let i = 0; i < sec; i++) t.tick(score, (now += 1000));
  };
  run(70, 31);
  assert.deepEqual(t.zoneSec, { low: 0, mid: 0, high: 30 });
  run(null, 40);
  assert.equal(t.paused, true);
  run(70, 11);
  assert.deepEqual(t.zoneSec, { low: 0, mid: 0, high: 40 });
  assert.equal(t.longestHighSec, 30, 'a stretch does not run through a gap');
});

test('time the page slept through is not counted', () => {
  const t = new T.ZoneTally(1, LIMITS);
  t.tick(70, 0);
  t.tick(70, 1000);
  t.tick(70, 61_000);
  assert.equal(t.countedSec, 1);
});

test('cues: once on entering high, once after ten seconds of low', () => {
  const t = new T.ZoneTally(1, LIMITS);
  const cues: string[] = [];
  let now = 0;
  const run = (score: number, sec: number) => {
    for (let i = 0; i < sec; i++) {
      const cue = t.tick(score, (now += 1000));
      if (cue) cues.push(cue);
    }
  };
  run(50, 5);
  run(70, 20);
  run(20, 40);
  assert.deepEqual(cues, ['high', 'low']);
});

test('fixed limits rise with the level until ten sessions, then come from the person', () => {
  const highs = [1, 2, 3, 4, 7].map(l => T.thresholdsFor(l, []).high);
  assert.deepEqual(highs, [60, 70, 80, 85, 85]);
  const own = [40, 42, 44, 46, 48, 50, 52, 54, 56, 58];
  assert.equal(T.thresholdsFor(1, own.slice(1)).personal, false);
  // Median 49, 75th percentile 53.5.
  assert.deepEqual(T.thresholdsFor(1, own), { mid: 49, high: 54, personal: true });
  assert.equal(T.thresholdsFor(3, own).high, 58);
  const flat = T.thresholdsFor(1, Array(10).fill(50));
  assert.ok(flat.mid < flat.high);
});

test('sessions from before the new score never set personal limits', () => {
  let r = T.emptyTrainingRecord();
  for (let i = 0; i < 10; i++) r = T.applySession(r, finished(`old${i}`, 0.7));
  assert.deepEqual(T.settledScoresOf(r), []);
  r = T.applySession(r, finished('new', 0.7, { guideScored: true }));
  assert.deepEqual(T.settledScoresOf(r), [50]);
  assert.equal(r.sessions.length, 11, 'the old records stay');
});

test('three qualifying sessions in a row raise the level; a miss restarts the row and never lowers it', () => {
  let r = T.emptyTrainingRecord();
  const add = (id: string, share: number, over = {}) => (r = T.applySession(r, finished(id, share, over)));
  add('a', 0.6);
  add('b', 0.7);
  add('short', 0.1, { durationSec: 120 });
  assert.equal(r.streak, 2, 'a short session changes nothing');
  add('c', 0.59);
  assert.deepEqual([r.level, r.streak], [1, 0]);
  add('d', 0.6);
  add('e', 0.9);
  add('f', 0.8);
  assert.deepEqual([r.level, r.streak, r.sessions[0].leveledUp], [2, 0, true]);
  add('g', 0);
  assert.equal(r.level, 2);
});

test('a session mostly lost to dropouts does not count either way', () => {
  assert.equal(T.meetsLevelGoal({ durationSec: 180, zoneSec: { low: 0, mid: 0, high: 60 } }), null);
});

test('daily target grows 3, 5, 10, 15 minutes over 21 days', () => {
  const at = (day: string) => T.dailyTargetMin('2026-12-20', day);
  assert.deepEqual(
    [T.dailyTargetMin(null, '2026-12-26'), at('2026-12-20'), at('2026-12-26'), at('2026-12-27'), at('2027-01-03'), at('2027-01-09'), at('2027-01-10'), at('2027-06-01')],
    [3, 3, 3, 5, 10, 10, 15, 15]
  );
});

test('two weeks of days, today last', () => {
  const now = new Date(2026, 11, 26, 9).getTime();
  const days = T.highSecByDay(
    [T.applySession(T.emptyTrainingRecord(), finished('a', 0.5)).sessions[0], T.applySession(T.emptyTrainingRecord(), finished('b', 0.5)).sessions[0]],
    now
  );
  assert.equal(days.length, 14);
  assert.equal(days[0].dateKey, '2026-12-13');
  assert.deepEqual(days[13], { dateKey: '2026-12-26', highSec: 180 });
});

test('a real session is saved with its zone times and survives a reload; undo takes it back', () => {
  const engine = new T.TrainingEngine();
  const ids = [1, 2, 3].map(k => runSession(engine, 'hardware', () => 80, 180, k * 1e6).id);
  assert.equal(engine.getState().record.level, 2);
  assert.equal(engine.summaryFor(ids[2])?.leveledUp, true);
  const saved = journal.loadCalmJournal()[0];
  assert.deepEqual(saved.zoneSec, { low: 0, mid: 0, high: 180 });
  assert.equal(saved.trainingLevel, 1);
  assert.equal(new T.TrainingEngine().getState().record.level, 2);

  journal.undoCalmEntry(ids[2]);
  const { record } = engine.getState();
  assert.deepEqual([record.level, record.streak, record.sessions.length], [1, 2, 2]);
});

test('demo moves the meter and shows on the summary, and nothing is stored', () => {
  const engine = new T.TrainingEngine();
  const entry = runSession(engine, 'demo', () => 80, 180, 1e6);
  assert.equal('zoneSec' in entry, false);
  assert.equal(mem.has(T.TRAINING_STORAGE_KEY), false);
  const summary = engine.summaryFor(entry.id);
  assert.deepEqual([summary?.isDemo, summary?.zoneSec.high], [true, 180]);
});

test('demo seconds never carry into a real session', () => {
  const engine = new T.TrainingEngine();
  for (let i = 0; i <= 100; i++) engine.tick({ running: true, sessionKey: 1, source: 'demo', score: 80 }, i * 1000);
  for (let i = 101; i <= 131; i++) engine.tick({ running: true, sessionKey: 1, source: 'hardware', score: 80 }, i * 1000);
  assert.deepEqual(engine.finish('hardware').zoneSec, { low: 0, mid: 0, high: 30 });
});

test('real H10 rest recording: every second is counted and the bar stays calm at the person\'s own limits', async () => {
  const { outputs, errors } = await replayThroughApp(loadH10Recording('rest'), { everyNthBeat: 2 });
  assert.deepEqual(errors, []);
  let clock = 0;
  const scored = outputs.map(({ rr, result }) => {
    clock += rr.slice(-2).reduce((a, b) => a + b, 0);
    const guideLock = measureGuideLock(timedBeats(rr, clock), t => t / (60_000 / 5.5), 0, clock);
    const d = result.diagnostics;
    const s = synthesizeHolisticState({
      bpm: 60000 / rr[rr.length - 1],
      diagnostics: d,
      vagal: result.vagal,
      spectral: result.spectral,
      mayer: result.mayerWave,
      syntropy: result.syntropy,
      targetBreathBpm: 5.5,
      pacerActive: true,
      guideLock,
      epochRejected: d.sanitizerReport.epochRejected,
      artifactRate: 1 - d.sanitizerReport.validEpochPct / 100,
      hasLiveSignal: true
    });
    return { t: clock, score: s.ready ? s.holisticScore : null };
  });
  const scoreAt = (ms: number) => [...scored].reverse().find(o => o.t <= ms)?.score ?? null;
  const seconds = Math.floor(clock / 1000);
  const readings = Array.from({ length: seconds }, (_, i) => scoreAt(i * 1000));
  const real = readings.filter((v): v is number => v !== null);
  // The score itself waits for 45 s of beats.
  assert.ok(real.length > seconds - 70, `${real.length} of ${seconds} seconds had a score`);

  // Quiet rest without paced breathing must not pass level 1.
  const engine = new T.TrainingEngine();
  const entry = runSession(engine, 'hardware', i => readings[i] ?? null, seconds - 1, 1e6);
  const z = entry.zoneSec!;
  assert.ok(Math.abs(z.low + z.mid + z.high - (real.length - 1)) <= 1);
  // One short stretch of this recording is briefly coherent by itself; the goal is 60% of the session.
  assert.ok(z.high <= 0.03 * real.length, `${z.high} s in the top zone`);
  assert.equal(engine.getState().record.streak, 0);

  // Limits set right in the middle of this person's scores are the hardest case for flicker.
  const own = T.thresholdsFor(1, Array(10).fill(Math.round(T.quantile(real, 0.5))));
  const c = new T.ZoneClassifier(own);
  const zones = readings.flatMap((v, i) => (v === null ? [] : [c.update(v, i * 1000)]));
  const changes = zones.flatMap((zone, i) => (i > 0 && zone !== zones[i - 1] ? [i] : []));
  assert.ok(changes.every((at, i) => i === 0 || at - changes[i - 1] >= 3), `changes at ${changes}`);
  assert.ok(changes.length <= seconds / 30, `${changes.length} zone changes in ${seconds} s`);
});
