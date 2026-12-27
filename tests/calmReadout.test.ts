import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADVICE_DWELL_MS,
  CALM_TICK_MS,
  CalmGroup,
  CalmLabels,
  CalmReadout,
  HOVER_FORGET_MS,
  HOVER_LASTS_MS,
  readoutChange,
  TOUCH_LIVE_MS,
  WORDS_DWELL_MS,
  wordingOf
} from '../services/calmReadout.ts';

test('only the digits of a line are told apart from its words', () => {
  assert.equal(wordingOf('13.7 / 14.0 pauses/s'), '# / # pauses/s');
  assert.equal(readoutChange('Smooth sync (84%)', 'Smooth sync (87%)'), 'digits');
  assert.equal(readoutChange('+3.2 bpm', '-1.4 bpm'), 'digits');
  assert.equal(readoutChange('Streak 0:03', 'Streak 0:04'), 'digits');
  assert.equal(readoutChange('Smooth sync (84%)', 'Getting close (84%)'), 'words');
  assert.equal(readoutChange('--', '72'), 'words', 'a number that appears is news');
  assert.equal(readoutChange(72, null), 'words');
  assert.equal(readoutChange(NaN, 72), 'words');
  assert.equal(readoutChange(NaN, NaN), 'same');
});

test('a group of numbers and words changes as one', () => {
  const shown = { pct: 84, tier: 'Steady', label: '84% clear', ready: true, bars: [1, 2, 3] };
  assert.equal(readoutChange(shown, { ...shown, bars: [1, 2, 3] }), 'same');
  assert.equal(readoutChange(shown, { ...shown, pct: 85, label: '85% clear', bars: [1, 2, 3, 4] }), 'digits');
  assert.equal(readoutChange(shown, { ...shown, pct: 85, tier: 'Smooth' }), 'words');
  assert.equal(readoutChange(shown, { ...shown, ready: false }), 'words');
  assert.equal(readoutChange({ onTap: () => 1 }, { onTap: () => 1 }), 'words', 'a stale function is never kept');
});

test('digits turn over at most once per tick, and every readout on the same tick', () => {
  const a = new CalmReadout<number>();
  const b = new CalmReadout<string>();
  const turnsA: number[] = [];
  const turnsB: number[] = [];
  let lastA = NaN;
  let lastB = '';
  for (let t = 0; t < 20_000; t += 100) {
    const x = a.update(60 + Math.round(10 * Math.sin(t / 700)), t);
    // The second one is fed on another rhythm and starts later
    const y = t >= 700 ? b.update(`${Math.round(t / 90)}% clear`, t + 30) : '';
    if (x !== lastA) turnsA.push(t);
    if (y !== lastB) turnsB.push(t);
    lastA = x;
    lastB = y;
  }
  for (let i = 2; i < turnsA.length; i++) assert.ok(turnsA[i] - turnsA[i - 1] >= CALM_TICK_MS);
  assert.ok(turnsA.length <= 20_000 / CALM_TICK_MS + 1);
  for (const t of turnsB.slice(1)) assert.equal(t % CALM_TICK_MS, 0, 'turns over on the shared tick');
});

test('what is held back is shown when its moment comes', () => {
  const r = new CalmReadout<number>();
  r.update(70, 2100);
  assert.equal(r.dueAt, null);
  assert.equal(r.update(74, 2600), 70);
  assert.equal(r.dueAt, 4000);
  assert.equal(r.update(74, 4000), 74);
  assert.equal(r.dueAt, null);
});

test('words are shown at once, and a state on a boundary cannot flash back and forth', () => {
  const r = new CalmReadout<string>();
  r.update('Steady (61%)', 0);
  assert.equal(r.update('Smooth (62%)', 300), 'Smooth (62%)', 'news is not delayed');
  assert.equal(r.update('Steady (60%)', 600), 'Smooth (62%)', 'going straight back waits');
  assert.equal(r.dueAt, 600 + HOVER_LASTS_MS);
  assert.equal(r.update('No signal', 700), 'No signal', 'something new does not');
  assert.equal(r.update('Smooth (63%)', 700 + WORDS_DWELL_MS), 'Smooth (63%)');
});

/** The moments at which the shown wording changes while `raw` is fed in twenty times a second. */
function turnsOf(raw: (t: number) => string, untilMs: number): number[] {
  const r = new CalmReadout<string>();
  const turns: number[] = [];
  let last = r.update(raw(0), 0);
  for (let t = 50; t < untilMs; t += 50) {
    const now = r.update(raw(t), t);
    if (now !== last) turns.push(t);
    last = now;
  }
  return turns;
}

test('a state that sits on a limit keeps one wording', () => {
  // A value that crosses the limit every 700 ms, and one that looks over it for 1.5 s in every breath
  assert.deepEqual(turnsOf(t => (Math.floor(t / 700) % 2 ? 'Crisp' : 'Steady'), 60_000), [700]);
  const looks = turnsOf(t => (t % 10_000 >= 8500 ? 'Close' : 'Drifting'), 60_000);
  assert.deepEqual(looks, [8500, 10_000 + HOVER_LASTS_MS]);
  // A real change after that is still shown, once it lasts
  const real = turnsOf(t => (t > 30_000 || (t > 8000 && t < 9000) ? 'Close' : 'Drifting'), 60_000);
  assert.deepEqual(real, [8050, 9000 + HOVER_LASTS_MS, 30_050 + HOVER_LASTS_MS]);
  // And at once when the state had long settled
  const settled = turnsOf(t => (t > 50_000 || (t > 8000 && t < 9000) ? 'Close' : 'Drifting'), 60_000);
  assert.ok(50_050 - 13_000 > HOVER_FORGET_MS);
  assert.deepEqual(settled, [8050, 13_000, 50_050]);
});

test('words that take turns are shown the moment they are true', () => {
  const phases = turnsOf(t => (t % 10_000 < 4000 ? 'In' : 'Out'), 60_000);
  assert.deepEqual(phases, [4000, 10_000, 14_000, 20_000, 24_000, 30_000, 34_000, 40_000, 44_000, 50_000, 54_000]);
});

test('in a set of readouts each one is held for itself', () => {
  const g = new CalmGroup<{ pct: number; tier: string; note: string }>();
  const first = g.update({ pct: 71, tier: 'Steady', note: 'C4' }, 100);
  assert.equal(g.update({ pct: 71, tier: 'Steady', note: 'C4' }, 200), first, 'nothing changed, the same set comes back');
  // A word is news, but it does not turn the numbers next to it over early
  assert.deepEqual(g.update({ pct: 76, tier: 'Crisp', note: 'C4' }, 700), { pct: 71, tier: 'Crisp', note: 'C4' });
  assert.equal(g.dueAt, CALM_TICK_MS);
  // Two states that hover at different moments are each held back
  assert.deepEqual(g.update({ pct: 74, tier: 'Steady', note: 'D4' }, CALM_TICK_MS), { pct: 74, tier: 'Crisp', note: 'D4' });
  assert.deepEqual(g.update({ pct: 74, tier: 'Steady', note: 'C4' }, 2100), { pct: 74, tier: 'Crisp', note: 'D4' });
  assert.equal(g.dueAt, CALM_TICK_MS + HOVER_LASTS_MS);
  assert.deepEqual(g.update({ pct: 74, tier: 'Steady', note: 'D4' }, 6000), { pct: 74, tier: 'Steady', note: 'D4' });
});

test('a line of advice stands long enough to be read', () => {
  const r = new CalmReadout<string>(readoutChange, ADVICE_DWELL_MS);
  r.update('Breathe a little slower.', 0);
  r.update('Your rhythm is smooth.', 1000);
  assert.equal(r.update('Breathe a little slower.', 1500), 'Your rhythm is smooth.');
  assert.equal(r.update('Breathe a little slower.', 1000 + ADVICE_DWELL_MS - 1), 'Your rhythm is smooth.');
  assert.equal(r.update('Breathe a little slower.', 1000 + ADVICE_DWELL_MS), 'Breathe a little slower.');
});

test('while a person touches the app nothing is held back', () => {
  const r = new CalmReadout<string>();
  r.update('Goal 6.0/min', 100);
  assert.equal(r.update('Goal 6.1/min', 200, 50), 'Goal 6.1/min');
  assert.equal(r.update('Goal 6.2/min', 300, TOUCH_LIVE_MS - 1), 'Goal 6.2/min');
  assert.equal(r.update('Goal 6.3/min', 400, TOUCH_LIVE_MS), 'Goal 6.2/min');
});

test('labels inside a chart are held one by one', () => {
  const labels = new CalmLabels();
  assert.equal(labels.show('hi', '82', 0), '82');
  assert.equal(labels.show('lo', '61', 0), '61');
  assert.equal(labels.show('hi', '83', 500), '82');
  assert.equal(labels.show('lo', '61', 500), '61');
  assert.equal(labels.show('hi', '83', CALM_TICK_MS), '83');
});

test('every plain screen and every shared readout uses the calm tick', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  for (const shared of [
    'components/shared/DualLensCard.tsx',
    'components/shared/ModuleTemplatePrimitives.tsx',
    'components/modules/vagalHub/IntuitiveBentoPrimitives.tsx'
  ]) {
    assert.match(read(shared), /useCalmReadout\(/, shared);
  }
  const modules = path.join(root, 'components/modules');
  const screens = fs
    .readdirSync(modules, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .flatMap(d => fs.readdirSync(path.join(modules, d.name)).map(f => `components/modules/${d.name}/${f}`))
    .filter(f => f.endsWith('IntuitiveBento.tsx'));
  assert.ok(screens.length >= 44);
  for (const screen of screens) assert.match(read(screen), /useCalmReadout\(|useShownHeartRate\(/, screen);
});
