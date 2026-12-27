import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeToday, suggestToday, type TodayInput } from '../services/todaySuggestion.ts';
import { PROGRAM_LENGTH, programStep, programToday, type ProgramDone } from '../services/trainingProgram.ts';
import type { DailyReading } from '../services/dailyReading.ts';

const TODAY = '2026-12-27';
const day = (ago: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - ago * 86400_000).toISOString().slice(0, 10);

const done = (n: number, lastAgo = 1): ProgramDone[] =>
  Array.from({ length: n }, (_, i) => ({
    entryId: `e${i}`,
    dateKey: day(lastAgo + n - 1 - i),
    step: i,
    durationSec: programStep(i)!.durationSec,
    measured: false,
    highSec: null,
    countedSec: null,
    score: null
  }));

const reading = (ago: number, lnRmssd = 3.6): DailyReading =>
  ({ id: `r${ago}`, timestamp: 0, dateKey: day(ago), lnRmssd, source: 'hardware' }) as DailyReading;

const ask = (over: Partial<TodayInput> = {}) =>
  suggestToday({
    todayKey: TODAY,
    program: { startedKey: null, done: [] },
    readings: [],
    journal: [],
    hasSensor: false,
    personalPace: null,
    ...over
  });

test('a first visit is offered the first program session', () => {
  const s = ask();
  assert.equal(s.kind === 'session' && s.step.index, 0);
  assert.deepEqual(describeToday(s), {
    title: 'Easy start',
    minutes: 3,
    why: programStep(0)!.aim,
    action: 'Start'
  });
});

test('without a sensor, the suggestion is always the session the program names', () => {
  for (let n = 0; n < PROGRAM_LENGTH; n++) {
    const program = { startedKey: day(40), done: done(n) };
    const s = ask({ program });
    assert.equal(s.kind === 'session' && s.step.index, programToday(program, TODAY).next!.index);
  }
});

test('one session a day: afterwards it says done and names the next one', () => {
  const s = ask({ program: { startedKey: day(5), done: done(1, 0) } });
  assert.equal(s.kind === 'done' && s.next?.index, 1);
  assert.equal(describeToday(s).action, null);
});

test('someone who keeps readings is asked for today\'s first, only with a sensor on', () => {
  const program = { startedKey: day(5), done: done(2) };
  const readings = [reading(1)];
  assert.equal(ask({ program, readings, hasSensor: true }).kind, 'reading');
  assert.match(describeToday(ask({ program, readings, hasSensor: true })).why, /week 1, session 3/);
  assert.equal(ask({ program, readings, hasSensor: false }).kind, 'session');
  assert.equal(ask({ program, readings: [reading(0), ...readings], hasSensor: true }).kind, 'session');
  assert.equal(ask({ program, readings: [reading(15)], hasSensor: true }).kind, 'session');
  assert.equal(ask({ program, readings, hasSensor: true, skipped: ['reading'] }).kind, 'session');
});

test('week 2 opens by finding the pace, once a sensor can measure it', () => {
  const program = { startedKey: day(9), done: done(5) };
  assert.equal(ask({ program, hasSensor: true }).kind, 'pace');
  assert.equal(ask({ program, hasSensor: true, personalPace: 5.5 }).kind, 'session');
  assert.equal(ask({ program, hasSensor: true, skipped: ['pace'] }).kind, 'session');
  assert.equal(ask({ program }).kind, 'session');
});

test('a reading outside the person\'s normal changes the reason, not the session', () => {
  const base = [1, 2, 3, 4, 5].map(ago => reading(ago, 3.6 + (ago % 2) * 0.1));
  const why = (ln: number) => {
    const s = ask({ readings: [reading(0, ln), ...base], hasSensor: true });
    assert.equal(s.kind === 'session' && s.step.index, 0);
    return describeToday(s).why;
  };
  assert.match(why(2.8), /below your normal/);
  assert.match(why(4.6), /above your normal/);
  assert.equal(why(3.65), programStep(0)!.aim);
});

test('after the program, or after leaving it, the suggestion is free breathing at the person\'s pace', () => {
  for (const program of [
    { startedKey: day(40), done: done(PROGRAM_LENGTH) },
    { startedKey: null, done: done(3) }
  ]) {
    const s = ask({ program, personalPace: 5.5 });
    assert.deepEqual(s, { kind: 'breathe', rateBpm: 5.5 });
    const entry = { dateKey: TODAY, durationSec: 200, source: 'hardware' as const };
    assert.equal(ask({ program, journal: [entry] }).kind, 'done');
    assert.equal(ask({ program, journal: [{ ...entry, source: 'demo' }] }).kind, 'breathe');
  }
});

test('the Journey card reads the same answer as Home', () => {
  const card = readFileSync(new URL('../components/journey/ProgramCard.tsx', import.meta.url), 'utf8');
  assert.match(card, /programToday\(program, todayKey\)/);
  assert.doesNotMatch(card, /programStep\(/);
});
