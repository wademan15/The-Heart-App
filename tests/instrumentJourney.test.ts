import test from 'node:test';
import assert from 'node:assert/strict';

import { INSTRUMENT_JOURNEYS } from '../config/instrumentJourneys.ts';
import { INSTRUMENT_MAP } from '../config/instrumentMap.ts';
import { computeRhythmPath, toDateKey } from '../services/calmSessionJournal.ts';
import { aboutAge, formatAge, personOfAge } from '../components/modules/vagalAge/ageText.ts';
import { InstrumentJourneyService, JOURNEY_STORAGE_KEY, parseJourneyStore, viewJourney, type JourneyVisit } from '../services/instrumentJourney.ts';
import { publishLiveHeart } from '../services/liveHeart.ts';
import { moduleAudioFocus } from '../services/moduleAudioFocus.ts';

const DAY = 86_400_000;
const T0 = new Date(2026, 0, 5, 12).getTime();
const visit = (day: number, value: number, holdSec = 0): JourneyVisit => ({ at: T0 + day * DAY, sec: 200, value, holdSec });

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}

function heart(source: 'hardware' | null, rrAt: number) {
  publishLiveHeart({ source, bpm: 60, rrIntervals: [1000], rrAt, isPaced: false, getBalance: () => 0 });
}

function run(service: InstrumentJourneyService, clock: { ms: number }, seconds: number, source: 'hardware' | null) {
  for (let i = 0; i < seconds; i += 1) {
    clock.ms += 1000;
    heart(source, clock.ms);
    service.tick();
  }
}

test('Every Lab instrument has its own journey, and nothing else does', () => {
  const ids = INSTRUMENT_MAP.flatMap(s => s.instruments.map(i => i.id)).sort();
  assert.deepEqual(Object.keys(INSTRUMENT_JOURNEYS).sort(), ids);
});

test('Every journey name fits the title row of a phone', () => {
  for (const [id, spec] of Object.entries(INSTRUMENT_JOURNEYS)) {
    for (const name of [spec.label.plain, spec.label.exact]) {
      assert.ok(name.length <= 20, `${id}: "${name}" is longer than 20 letters`);
    }
  }
});

test('Steps: first reading, three days for a normal, then a goal past that normal', () => {
  const spec = INSTRUMENT_JOURNEYS.spectral;
  assert.equal(viewJourney(spec, []).current, 0);
  assert.equal(viewJourney(spec, []).goal, 1);
  assert.equal(viewJourney(spec, [visit(0, 2), visit(0, 2)]).current, 1);
  const base = [visit(0, 2), visit(1, 2), visit(2, 2)];
  const known = viewJourney(spec, base);
  assert.equal(known.current, 2);
  assert.equal(known.normal, 2);
  assert.ok(Math.abs((known.goal as number) - 2.2) < 1e-9);
  assert.equal(viewJourney(spec, [...base, visit(3, 2.1)]).current, 2);
  assert.equal(viewJourney(spec, [...base, visit(3, 2.5)]).current, 3);
});

test('A finished level learns the new normal from the next visit on', () => {
  const spec = INSTRUMENT_JOURNEYS.spectral;
  const base = [visit(0, 2), visit(1, 2), visit(2, 2)];
  const done = [...base, visit(3, 3), visit(4, 3), visit(5, 3, 320)];
  const end = viewJourney(spec, done);
  assert.equal(end.level, 1);
  assert.equal(end.current, end.steps.length);
  const next = viewJourney(spec, [...done, visit(6, 3)]);
  assert.equal(next.level, 2);
  assert.equal(next.current, 1);
});

test('Lower is better where it should be, and a range has no goal', () => {
  const lens = viewJourney(INSTRUMENT_JOURNEYS.lens, [visit(0, 50), visit(1, 50), visit(2, 50)]);
  assert.equal(lens.goal, 47);
  const ecg = viewJourney(INSTRUMENT_JOURNEYS.ecg, [visit(0, 400), visit(1, 410), visit(2, 420)]);
  assert.equal(ecg.goal, null);
  assert.equal(ecg.normal, 410);
  assert.equal(ecg.current, 2);
});

test('Visits that followed a replaced number stay saved but no longer count', () => {
  const clock = { ms: T0 };
  const storage = memoryStorage();
  const old = { at: T0 - DAY, sec: 300, value: 95, holdSec: 300 };
  storage.setItem(JOURNEY_STORAGE_KEY, JSON.stringify({ visits: { neuro: [old] } }));
  const service = new InstrumentJourneyService({ now: () => clock.ms, storage });
  assert.deepEqual(service.visitsOf('neuro'), []);
  service.open('neuro');
  service.report('neuro', 71);
  run(service, clock, 200, 'hardware');
  service.close('neuro');
  assert.deepEqual(service.visitsOf('neuro').map(v => v.value), [71]);
  const stored = parseJourneyStore(storage.getItem(JOURNEY_STORAGE_KEY)).neuro;
  assert.deepEqual(stored.map(v => v.value), [95, 71]);
  assert.deepEqual(stored[0], old);
});

test('An age outside the table is put in words', () => {
  assert.equal(aboutAge(formatAge(18, 'below'), ' yrs'), 'under 18');
  assert.equal(aboutAge(formatAge(42.3, null), ' yrs'), '~42 yrs');
  assert.equal(personOfAge(formatAge(18, 'below')), 'person under 18');
});

test('A real two minute visit is saved once and grows; a demo never is', () => {
  const clock = { ms: T0 };
  const storage = memoryStorage();
  const service = new InstrumentJourneyService({ now: () => clock.ms, storage });
  service.open('spectral');
  service.report('spectral', 1.5);
  run(service, clock, 200, null);
  service.close('spectral');
  assert.equal(service.visitsOf('spectral').length, 0);

  clock.ms += 60_000;
  service.open('spectral');
  run(service, clock, 100, 'hardware');
  service.close('spectral');
  assert.equal(service.visitsOf('spectral').length, 0);
  clock.ms += 5000;
  service.open('spectral');
  run(service, clock, 100, 'hardware');
  service.close('spectral');
  const saved = new InstrumentJourneyService({ now: () => clock.ms, storage }).visitsOf('spectral');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].sec, 200);
  assert.equal(saved[0].value, 1.5);
  assert.equal(saved[0].holdSec, 200);
});

test('The goal sounds once on arrival, not while it is held', () => {
  const clock = { ms: T0 };
  const service = new InstrumentJourneyService({ now: () => clock.ms, storage: null });
  const reached: string[] = [];
  service.onGoal(id => reached.push(id));
  service.open('spectral');
  service.report('spectral', 0.5);
  run(service, clock, 10, 'hardware');
  assert.equal(reached.length, 0);
  assert.equal(service.isAtGoal('spectral'), false);
  service.report('spectral', 1.4);
  run(service, clock, 120, 'hardware');
  assert.deepEqual(reached, ['spectral']);
  assert.equal(service.goalProgress('spectral'), 1);
  assert.equal(service.goalProgress('mayer'), null);
  assert.equal(service.isAtGoal('spectral'), true);
  assert.equal(service.isAtGoal('mayer'), false);
});

test('A test instrument saves a new result, not the one it opened with', () => {
  const clock = { ms: T0 };
  const service = new InstrumentJourneyService({ now: () => clock.ms, storage: null });
  service.open('interoception_lab');
  service.report('interoception_lab', 62);
  run(service, clock, 5, 'hardware');
  assert.equal(service.visitsOf('interoception_lab').length, 0);
  service.report('interoception_lab', 74);
  run(service, clock, 5, 'hardware');
  assert.deepEqual(service.visitsOf('interoception_lab').map(v => v.value), [74]);
});

test('A day counts once in the streak, whether by breath session, instrument or both', () => {
  const key = toDateKey(T0);
  const entry = { timestamp: T0, dateKey: key, source: 'hardware' } as never;
  assert.equal(computeRhythmPath([], T0, [key]).activeDays7d, 1);
  assert.equal(computeRhythmPath([entry], T0, [key]).activeDays7d, 1);
});

test('The sound opens as the focused instrument nears its own goal', () => {
  const d = { coherenceScore: 50, meanRr: 1000 } as never;
  moduleAudioFocus.setFocus('mayer');
  moduleAudioFocus.setGoalProgressSource(() => 0);
  const far = moduleAudioFocus.resolveCurrentVector(d, 60);
  moduleAudioFocus.setGoalProgressSource(() => 1);
  const near = moduleAudioFocus.resolveCurrentVector(d, 60);
  assert.ok(near.coherence > far.coherence && near.consonance > far.consonance && near.pip < far.pip);
  moduleAudioFocus.setGoalProgressSource(null);
  moduleAudioFocus.setFocus(null);
});
