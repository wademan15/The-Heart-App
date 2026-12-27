import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADVICE_DWELL_MS,
  CALM_TICK_MS,
  CalmLabels,
  CalmReadout,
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
  assert.equal(r.dueAt, 300 + WORDS_DWELL_MS);
  assert.equal(r.update('No signal', 700), 'No signal', 'something new does not');
  assert.equal(r.update('Smooth (63%)', 700 + WORDS_DWELL_MS), 'Smooth (63%)');
});

test('a line of advice stands long enough to be read', () => {
  const r = new CalmReadout<string>(readoutChange, ADVICE_DWELL_MS);
  r.update('Breathe a little slower.', 0);
  r.update('Your rhythm is smooth.', 1000);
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
