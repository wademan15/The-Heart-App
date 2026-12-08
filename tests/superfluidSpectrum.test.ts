import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SpectrumFluid,
  WaveformFluid,
  detectSampleShift,
  glide,
  monotoneTangents,
  sampleMonotoneCubic,
  smoothGaussian1D,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../services/superfluidSpectrum.ts';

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

test('sampleMonotoneCubic interpolates smoothly without overshoot', () => {
  const step = [0, 0, 10, 10, 0];
  for (let p = 0; p <= 4; p += 0.1) {
    const v = sampleMonotoneCubic(step, p);
    assert.ok(v >= -1e-6 && v <= 10 + 1e-6, `overshoot at ${p}: ${v}`);
  }
  assert.equal(sampleMonotoneCubic(step, 2), 10);
  assert.ok(sampleMonotoneCubic(step, 1.5) > 0 && sampleMonotoneCubic(step, 1.5) < 10);
});

test('traceMonotoneSplineReverse traverses exact reverse endpoints', () => {
  const xs = [0, 1, 2, 3];
  const ys = [1, 5, 2, 8];
  const visited: number[] = [];
  const ctx = {
    moveTo: (x: number, _y: number) => visited.push(x),
    lineTo: (x: number, _y: number) => visited.push(x),
    bezierCurveTo: (_a: number, _b: number, _c: number, _d: number, x: number, _y: number) => visited.push(x)
  };
  traceMonotoneSplineReverse(ctx, xs, ys, 4, true);
  assert.deepEqual(visited, [3, 2, 1, 0]);
});

test('WaveformFluid scrolls continuously without lag and morphs across packet updates with zero jump or overshoot', () => {
  const wf = new WaveformFluid({ columns: 41, windowSec: 10, omega: 12 });
  // Initial packet at t = 0: flat 0
  wf.step(() => 0, 1 / 60, 0, 1);
  assert.equal(wf.ready, true);
  assert.equal(wf.values[40], 0);

  // Packet #2 arrives with a +6 bpm step: on the arrival frame (dt=0), jump must be literally 0
  wf.step(() => 6, 0, 0, 2);
  assert.ok(Math.abs(wf.values[40] - 0) < 1e-6, `arrival jump ${wf.values[40]}`);

  // Over 1 second at 60 fps, it morphs smoothly to 6 without overshoot
  let peak = -Infinity;
  for (let i = 0; i < 60; i++) {
    wf.step(() => 6, 1 / 60, 1 / 60, 2);
    peak = Math.max(peak, wf.values[40]);
  }
  assert.ok(peak <= 6 + 1e-4, `overshoot ${peak}`);
  assert.ok(Math.abs(wf.values[40] - 6) < 0.02, `settled ${wf.values[40]}`);

  // Steady-state scrolling of a moving sine wave has zero lag
  const wf2 = new WaveformFluid({ columns: 41, windowSec: 10, omega: 12 });
  let t = 0;
  const waveAt = (nowSec: number, ageSec: number) => 5 * Math.sin(2 * Math.PI * 0.1 * (nowSec - ageSec));
  wf2.step(age => waveAt(t, age), 1 / 60, 0, 1);
  for (let i = 0; i < 60; i++) {
    t += 1 / 60;
    wf2.step(age => waveAt(t, age), 1 / 60, 1 / 60, 1);
  }
  const probed = wf2.sampleAtAge(2.5);
  const exact = waveAt(t, 2.5);
  assert.ok(probed !== null && Math.abs(probed - exact) < 1e-4, `probed=${probed} exact=${exact}`);
});

test('smoothGaussian1D preserves 0.10 Hz Mayer wave amplitude with zero phase shift while suppressing 2 Hz jitter', () => {
  const fs = 4;
  const n = 200;
  const mayer = Array.from({ length: n }, (_, i) => 6 * Math.sin(2 * Math.PI * 0.1 * (i / fs)));
  const smoothed = smoothGaussian1D(mayer, 1.4);
  // Check interior crest (zero phase shift, >95% amplitude preserved)
  let maxOrig = 0;
  let maxSmooth = 0;
  let idxOrig = 0;
  let idxSmooth = 0;
  for (let i = 40; i < 160; i++) {
    if (mayer[i] > maxOrig) {
      maxOrig = mayer[i];
      idxOrig = i;
    }
    if (smoothed[i] > maxSmooth) {
      maxSmooth = smoothed[i];
      idxSmooth = i;
    }
  }
  assert.equal(idxSmooth, idxOrig);
  assert.ok(maxSmooth > maxOrig * 0.95, `mayer attenuation ${maxSmooth} vs ${maxOrig}`);

  // Check alternating +/-3 Nyquist jitter is strongly suppressed
  const jitter = Array.from({ length: 80 }, (_, i) => (i % 2 === 0 ? 3 : -3));
  const sj = smoothGaussian1D(jitter, 1.4);
  let maxJ = 0;
  for (let i = 16; i < 64; i++) maxJ = Math.max(maxJ, Math.abs(sj[i]));
  assert.ok(maxJ < 0.05, `nyquist leakage ${maxJ}`);
});

test('detectSampleShift recovers exact sample advance for both growing and capped sliding buffers', () => {
  const base = Array.from({ length: 200 }, (_, i) => Math.round(850 + 60 * Math.sin(i * 0.15) + (i % 7)));
  // Growing buffer: +4 new samples appended
  const grown = [...base, 861, 868, 875, 882];
  assert.equal(detectSampleShift(base, grown), 4);
  // Capped rolling buffer: same length, shifted by +3 samples
  const capped = [...base.slice(3), 860, 865, 870];
  assert.equal(detectSampleShift(base, capped), 3);
});

test('WaveformFluid carries forward latest confirmed value when right edge hits null beat gap', () => {
  const wf = new WaveformFluid({ columns: 61, windowSec: 12, omega: 12 });
  wf.step(age => (age >= 0 ? 72 : null), 0.016, 0, 1);
  assert.equal(wf.ready, true);
  // Slow beat leaves newest 0.6 s near right edge temporarily returning null
  for (let i = 0; i < 6; i++) {
    wf.step(age => (age < 0.6 ? null : 72), 0.016, 0.016, 2);
  }
  const tip = wf.values[wf.columns - 1];
  assert.ok(tip >= 70 && tip <= 74, `expected right tip near 72 without zero-drop, got ${tip}`);
});
