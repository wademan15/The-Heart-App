import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bayesFactorNormal,
  circularShiftTest,
  normCdf,
  normInv,
  pearson,
  signedZFromP,
  stoufferZ
} from '../services/experimentStats.ts';

const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('normal distribution matches table values and inverts', () => {
  near(normCdf(0), 0.5, 1e-14);
  near(normCdf(1.959963984540054), 0.975, 1e-12);
  near(normCdf(-8), 6.220960574271786e-16, 1e-21);
  for (let x = -6; x <= 5; x += 0.25) near(normInv(normCdf(x)), x, 1e-7);
  assert.equal(normInv(0), -Infinity);
  near(signedZFromP(0.05, -2), -1.959963984540054, 1e-9);
  assert.equal(signedZFromP(1, 3), 0);
});

test('stoufferZ combines and honours weights', () => {
  near(stoufferZ([1, 1, 1, 1])!, 2, 1e-12);
  near(stoufferZ([3, 0], [1, 2])!, 3 / Math.sqrt(5), 1e-12);
  assert.equal(stoufferZ([]), null);
});

test('bayesFactorNormal favours chance at z = 0, rises with z and matches a hand value', () => {
  assert.ok(bayesFactorNormal(0, 50, 0.25) < 1);
  assert.ok(bayesFactorNormal(3, 50, 0.25) > bayesFactorNormal(2, 50, 0.25));
  // n tau^2 = 6.25: exp(2 x 6.25 / 7.25) / sqrt(7.25)
  near(bayesFactorNormal(2, 100, 0.25), 2.0826, 5e-4);
});

test('pearson and circularShiftTest find a planted link and ignore a flat series', () => {
  near(pearson([1, 2, 3, 4], [2, 4, 6, 8])!, 1, 1e-12);
  assert.equal(pearson([5, 5, 5], [1, 2, 3]), null);
  const x = Array.from({ length: 400 }, (_, i) => Math.sin(i / 11) + Math.cos(i / 29));
  const y = x.map((v, i) => v + 1.5 * Math.sin(i * i));
  const found = circularShiftTest(x, y, 30)!;
  assert.equal(found.shifts, 341);
  assert.ok(found.p < 0.01 && found.z > 2, JSON.stringify(found));
  assert.equal(circularShiftTest(x.map(() => 1), y, 30), null);
  assert.equal(circularShiftTest([1, 2, 3], [1, 2, 3], 30), null);
});
