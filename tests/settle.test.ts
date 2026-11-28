import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emaStep, bandOf, HysteresisBands, SettledNumber } from '../services/settle.ts';

test('emaStep converges by ~63% after one time constant', () => {
  const v = emaStep(0, 100, 3, 3);
  assert.ok(Math.abs(v - 63.2) < 0.2, `got ${v}`);
  assert.equal(emaStep(5, NaN, 1, 3), 5);
  assert.equal(emaStep(NaN, 7, 1, 3), 7);
});

const BANDS = [
  { min: 0, label: 'LOW' },
  { min: 40, label: 'MID' },
  { min: 70, label: 'HIGH' }
];

test('bandOf picks the highest band whose min is reached', () => {
  assert.equal(bandOf(BANDS, -5), 'LOW');
  assert.equal(bandOf(BANDS, 40), 'MID');
  assert.equal(bandOf(BANDS, 99), 'HIGH');
});

test('HysteresisBands ignores jitter around a boundary', () => {
  const h = new HysteresisBands(BANDS, { margin: 5 });
  assert.equal(h.update(38, 0), 'LOW');
  for (const v of [41, 39, 43, 37, 44]) assert.equal(h.update(v, 0), 'LOW');
  assert.equal(h.update(46, 0), 'MID');
  for (const v of [39, 37, 42]) assert.equal(h.update(v, 0), 'MID');
  assert.equal(h.update(34, 0), 'LOW');
});

test('HysteresisBands waits for the dwell time', () => {
  const h = new HysteresisBands(BANDS, { dwellMs: 2000 });
  h.update(50, 0);
  assert.equal(h.update(80, 100), 'MID');
  assert.equal(h.update(80, 1500), 'MID');
  assert.equal(h.update(80, 2200), 'HIGH');
  // A brief excursion that comes back resets the pending change
  assert.equal(h.update(50, 2300), 'HIGH');
  assert.equal(h.update(80, 2400), 'HIGH');
  assert.equal(h.update(50, 5000), 'HIGH');
  assert.equal(h.update(50, 7100), 'MID');
});

test('SettledNumber publishes at most once per interval', () => {
  const s = new SettledNumber({ tauSec: 1, minIntervalMs: 1000 });
  assert.equal(s.update(60, 0), 60);
  assert.equal(s.update(80, 200), 60);
  assert.equal(s.update(80, 600), 60);
  const v = s.update(80, 1100);
  assert.ok(v > 60 && v < 80, `got ${v}`);
});

test('SettledNumber step suppresses tiny changes', () => {
  const s = new SettledNumber({ tauSec: 0.1, minIntervalMs: 0, step: 2 });
  s.update(60, 0);
  assert.equal(s.update(61, 1000), 60);
  assert.ok(s.update(65, 2000) > 64);
});
