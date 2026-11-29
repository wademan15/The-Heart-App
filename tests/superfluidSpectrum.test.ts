import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SpectrumFluid, glide, monotoneTangents, traceMonotoneSpline } from '../services/superfluidSpectrum.ts';

const run = (fl: SpectrumFluid, f: number[], t: number[], sec: number) => {
  for (let i = 0; i < Math.round(sec * 60); i++) fl.step(f, t, 1 / 60);
};

test('first data snaps, later data glides without overshoot', () => {
  const fl = new SpectrumFluid({ floor: 0 });
  const f = [0, 1, 2];
  fl.step(f, [0, 0, 0], 1 / 60);
  assert.deepEqual(Array.from(fl.values), [0, 0, 0]);
  let max = 0;
  for (let i = 0; i < 180; i++) {
    fl.step(f, [0, 10, 0], 1 / 60);
    max = Math.max(max, fl.values[1]);
  }
  assert.ok(max <= 10 + 1e-6, `overshoot ${max}`);
  assert.ok(Math.abs(fl.values[1] - 10) < 0.01, `settled ${fl.values[1]}`);
  assert.equal(fl.isMoving, false);
});

test('glide is partial after one frame and frame-rate independent', () => {
  const a = new SpectrumFluid();
  const b = new SpectrumFluid();
  const f = [0, 1];
  a.step(f, [0, 0], 0.016);
  b.step(f, [0, 0], 0.016);
  run(a, f, [0, 1], 0.3);
  for (let i = 0; i < 9; i++) b.step(f, [0, 1], 0.3 / 9);
  assert.ok(a.values[1] > 0.2 && a.values[1] < 0.95, `mid-flight ${a.values[1]}`);
  assert.ok(Math.abs(a.values[1] - b.values[1]) < 0.02);
  assert.equal(a.isMoving, true);
});

test('floor clamps power at zero', () => {
  const fl = new SpectrumFluid({ floor: 0 });
  fl.step([0, 1], [5, 5], 0.016);
  run(fl, [0, 1], [-3, 0], 2);
  assert.ok(fl.values[0] >= 0 && fl.values[1] >= 0);
});

test('grid change resamples instead of jumping', () => {
  const fl = new SpectrumFluid();
  fl.snap([0, 1, 2], [0, 4, 8]);
  fl.step([0, 0.5, 1, 1.5, 2], [0, 0, 0, 0, 0], 0);
  assert.deepEqual(Array.from(fl.values), [0, 2, 4, 6, 8]);
});

test('ceiling rises fast and falls slow', () => {
  const fl = new SpectrumFluid();
  fl.stepCeiling(1, 0.016);
  const up = fl.stepCeiling(2, 0.1) - 1;
  fl.ceiling = 2;
  const down = 2 - fl.stepCeiling(1, 0.1);
  assert.ok(up > down * 2, `up ${up} down ${down}`);
});

test('glide handles NaN', () => {
  assert.equal(glide(1, NaN, 5, 0.1), 1);
  assert.equal(glide(NaN, 3, 5, 0.1), 3);
});

test('monotone spline passes through points and never overshoots', () => {
  const xs = [0, 1, 2, 3, 4];
  const ys = [0, 0, 10, 0, 0];
  const m = monotoneTangents(xs, ys, 5);
  assert.equal(m[2], 0);
  const pts: number[] = [];
  const ctx = {
    moveTo: (_x: number, y: number) => pts.push(y),
    lineTo: (_x: number, y: number) => pts.push(y),
    bezierCurveTo: (_a: number, b: number, _c: number, d: number, _e: number, y: number) => pts.push(b, d, y)
  };
  traceMonotoneSpline(ctx, xs, ys, 5);
  for (const y of pts) assert.ok(y >= 0 && y <= 10, `control ${y}`);
  assert.equal(pts[pts.length - 1], 0);
});
