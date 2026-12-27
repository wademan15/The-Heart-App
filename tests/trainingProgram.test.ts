import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
const storageStub = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear()
};
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: storageStub
});

const P = await import('../services/trainingProgram.ts');
const W = await import('../services/workspacePrefs.ts');
type ProgramDone = import('../services/trainingProgram.ts').ProgramDone;

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storageStub
  });
  mem.clear();
});

const makeDone = (
  index: number,
  overrides: Partial<ProgramDone> = {}
): ProgramDone => ({
  entryId: `entry-${index}`,
  dateKey: `2026-12-${String((index % 28) + 1).padStart(2, '0')}`,
  step: index,
  durationSec: P.programStep(index)?.durationSec ?? 180,
  measured: true,
  highSec: 120,
  countedSec: 150,
  score: 74,
  ...overrides
});

test('20 steps with exact week lengths, voice levels, titles and bounds', () => {
  assert.equal(P.SESSIONS_PER_WEEK, 5);
  assert.equal(P.PROGRAM_LENGTH, 20);
  assert.equal(P.PROGRAM_WEEKS.length, 4);

  assert.equal(P.programStep(-1), null);
  assert.equal(P.programStep(20), null);
  assert.equal(P.programStep(1.5), null);

  const expectedDurations = [180, 300, 600, 900];
  const expectedVoices = ['full', 'some', 'some', 'light'];
  const expectedTitles = [
    'Learn the rhythm',
    'Find your own pace',
    'Stay with it',
    'On your own'
  ];

  for (let i = 0; i < 20; i++) {
    const step = P.programStep(i);
    assert.ok(step, `step ${i} must exist`);
    const weekIdx = Math.floor(i / 5);
    assert.equal(step.index, i);
    assert.equal(step.week, weekIdx + 1);
    assert.equal(step.session, (i % 5) + 1);
    assert.equal(step.durationSec, expectedDurations[weekIdx]);
    assert.equal(step.voice, expectedVoices[weekIdx]);
    assert.equal(step.weekTitle, expectedTitles[weekIdx]);
    assert.ok(step.aim.length > 10);
    const titleWords = step.title.trim().split(/\s+/).length;
    assert.ok(titleWords >= 2 && titleWords <= 4, `title "${step.title}" should be 2-4 words`);
    assert.equal(step.tips.length, 3);
  }
});

test('all 60 tips are distinct and at most 14 words each', () => {
  const tips: string[] = [];
  for (let i = 0; i < P.PROGRAM_LENGTH; i++) {
    const step = P.programStep(i)!;
    for (const tip of step.tips) {
      const words = tip.trim().split(/\s+/);
      assert.ok(words.length > 0 && words.length <= 14, `tip too long (${words.length} words): ${tip}`);
      tips.push(tip.trim().toLowerCase());
    }
  }
  assert.equal(tips.length, 60);
  assert.equal(new Set(tips).size, 60);
});

test('programConfig locks week 1 to 6 bpm and uses personal rate or 6 bpm for later weeks', () => {
  const six = W.buildResonanceProtocolConfig(6);
  const five = W.buildResonanceProtocolConfig(5);

  assert.deepEqual(P.programConfig({ week: 1 }, 5.0), six);
  assert.deepEqual(P.programConfig({ week: 1 }, null), six);
  assert.deepEqual(P.programConfig({ week: 2 }, 5.0), five);
  assert.deepEqual(P.programConfig({ week: 3 }, null), six);
  assert.deepEqual(P.programConfig({ week: 4 }, 5.0), five);
});

test('progress, stable getState reference, subscribe, unmeasured nulling and persistence', () => {
  const prog = new P.TrainingProgram();
  const s0 = prog.getState();
  assert.equal(prog.getState(), s0);
  assert.deepEqual(s0, { startedKey: null, done: [] });

  let notifyCount = 0;
  const unsub = prog.subscribe(() => {
    notifyCount += 1;
  });

  prog.start('2026-12-01');
  assert.equal(notifyCount, 1);
  const s1 = prog.getState();
  assert.equal(s1.startedKey, '2026-12-01');
  assert.equal(prog.getState(), s1);

  // Calling start again when already started is a no-op
  prog.start('2026-12-02');
  assert.equal(notifyCount, 1);
  assert.equal(prog.getState(), s1);

  // Complete step 0 measured
  assert.equal(prog.complete(makeDone(0)), true);
  assert.equal(prog.getState().done.length, 1);

  // Duplicate entryId rejected
  assert.equal(prog.complete(makeDone(0)), false);
  assert.equal(prog.getState().done.length, 1);

  // Unmeasured entry clears highSec, countedSec, score to null
  assert.equal(
    prog.complete(
      makeDone(1, {
        measured: false,
        highSec: 90,
        countedSec: 100,
        score: 80
      })
    ),
    true
  );
  const second = prog.getState().done[1];
  assert.equal(second.measured, false);
  assert.equal(second.highSec, null);
  assert.equal(second.countedSec, null);
  assert.equal(second.score, null);

  // Persists across reload
  const reloaded = new P.TrainingProgram();
  assert.equal(reloaded.getState().startedKey, '2026-12-01');
  assert.equal(reloaded.getState().done.length, 2);

  // Cannot exceed 20 completed sessions
  for (let i = 2; i < 20; i++) {
    assert.equal(prog.complete(makeDone(i)), true);
  }
  assert.equal(prog.getState().done.length, 20);
  assert.equal(prog.complete(makeDone(19, { entryId: 'extra-21' })), false);
  assert.equal(prog.getState().done.length, 20);

  unsub();
});

test('undo removes entry and preserves reference when entryId is absent', () => {
  const prog = new P.TrainingProgram();
  prog.start('2026-12-01');
  prog.complete(makeDone(0));
  prog.complete(makeDone(1));

  const beforeMissing = prog.getState();
  prog.removeEntry('does-not-exist');
  assert.equal(prog.getState(), beforeMissing);

  prog.removeEntry('entry-1');
  assert.equal(prog.getState().done.length, 1);
  assert.equal(prog.getState().done[0].entryId, 'entry-0');

  const reloaded = new P.TrainingProgram();
  assert.equal(reloaded.getState().done.length, 1);
});

test('leave keeps done and start resumes; restart clears done', () => {
  const prog = new P.TrainingProgram();
  prog.start('2026-12-01');
  prog.complete(makeDone(0));
  prog.complete(makeDone(1));

  prog.leave();
  assert.equal(prog.getState().startedKey, null);
  assert.equal(prog.getState().done.length, 2);
  assert.equal(prog.complete(makeDone(2)), false);

  prog.start('2026-12-10');
  assert.equal(prog.getState().startedKey, '2026-12-10');
  assert.equal(prog.getState().done.length, 2);
  assert.equal(prog.complete(makeDone(2)), true);
  assert.equal(prog.getState().done.length, 3);

  prog.restart('2026-12-20');
  assert.equal(prog.getState().startedKey, '2026-12-20');
  assert.deepEqual(prog.getState().done, []);
});

test('broken storage and storage errors degrade safely in memory', () => {
  mem.set(P.PROGRAM_STORAGE_KEY, '{broken json');
  assert.deepEqual(new P.TrainingProgram().getState(), { startedKey: null, done: [] });

  mem.set(P.PROGRAM_STORAGE_KEY, '[]');
  assert.deepEqual(new P.TrainingProgram().getState(), { startedKey: null, done: [] });

  // Mix of valid and invalid entries
  mem.set(
    P.PROGRAM_STORAGE_KEY,
    JSON.stringify({
      startedKey: '2026-12-01',
      done: [
        makeDone(0),
        { entryId: '', dateKey: '2026-12-02', step: 1, durationSec: 180, measured: false, highSec: null, countedSec: null, score: null },
        { entryId: 'bad-step', dateKey: '2026-12-02', step: 99, durationSec: 180, measured: false, highSec: null, countedSec: null, score: null },
        { entryId: 'bad-unmeasured', dateKey: '2026-12-02', step: 1, durationSec: 180, measured: false, highSec: 10, countedSec: 20, score: 50 },
        makeDone(1, { measured: false, highSec: null, countedSec: null, score: null })
      ]
    })
  );
  const cleaned = new P.TrainingProgram().getState();
  assert.equal(cleaned.done.length, 2);
  assert.equal(cleaned.done[0].entryId, 'entry-0');
  assert.equal(cleaned.done[1].entryId, 'entry-1');

  // Throwing storage keeps state working in memory
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota exceeded');
      }
    }
  });
  const memOnly = new P.TrainingProgram();
  assert.deepEqual(memOnly.getState(), { startedKey: null, done: [] });
  memOnly.start('2026-12-05');
  assert.equal(memOnly.complete(makeDone(0)), true);
  assert.equal(memOnly.getState().done.length, 1);
});

test('countsForProgram checks 90 percent threshold', () => {
  assert.equal(P.countsForProgram({ durationSec: 162, stepSec: 180 }), true);
  assert.equal(P.countsForProgram({ durationSec: 161.9, stepSec: 180 }), false);
  assert.equal(P.countsForProgram({ durationSec: 270, stepSec: 300 }), true);
  assert.equal(P.countsForProgram({ durationSec: 269, stepSec: 300 }), false);
  assert.equal(P.countsForProgram({ durationSec: 540, stepSec: 600 }), true);
  assert.equal(P.countsForProgram({ durationSec: 539, stepSec: 600 }), false);
  assert.equal(P.countsForProgram({ durationSec: 810, stepSec: 900 }), true);
  assert.equal(P.countsForProgram({ durationSec: 809, stepSec: 900 }), false);
});

test('weekResult aggregates by done position with and without measured sessions', () => {
  // Week 1: 5 unmeasured sessions (180s each -> 15 min)
  const unmeasuredWeek: ProgramDone[] = Array.from({ length: 5 }, (_, i) =>
    makeDone(i, {
      durationSec: 180,
      measured: false,
      highSec: null,
      countedSec: null,
      score: null
    })
  );
  assert.deepEqual(P.weekResult(unmeasuredWeek, 1), {
    sessions: 5,
    minutes: 15,
    highShare: null,
    score: null
  });

  // Week 2 (positions 5..9): mix of measured and unmeasured sessions
  const week2: ProgramDone[] = [
    makeDone(5, { durationSec: 300, measured: true, highSec: 150, countedSec: 200, score: 70 }),
    makeDone(6, { durationSec: 300, measured: true, highSec: 250, countedSec: 300, score: 81 }),
    makeDone(7, { durationSec: 300, measured: false, highSec: null, countedSec: null, score: null }),
    makeDone(8, { durationSec: 300, measured: true, highSec: 100, countedSec: 100, score: null }),
    makeDone(9, { durationSec: 290, measured: false, highSec: null, countedSec: null, score: null })
  ];
  const all = [...unmeasuredWeek, ...week2];
  const res2 = P.weekResult(all, 2);
  assert.equal(res2.sessions, 5);
  assert.equal(res2.minutes, 25); // (1490 / 60 = 24.83 -> 25)
  assert.ok(res2.highShare !== null);
  assert.ok(Math.abs(res2.highShare - 500 / 600) < 1e-9);
  assert.equal(res2.score, 76); // round((70 + 81) / 2 = 75.5) = 76
});
