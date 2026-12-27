import test from 'node:test';
import assert from 'node:assert/strict';
import { SteadyFrame } from '../services/steadyFrame.ts';

const WINDOW_SEC = 54;
const DT = 0.1;

/** Runs a heart-rate curve through a 54 s window and returns the frame at every step. */
function run(heartRate: (t: number) => number, seconds: number) {
  const frame = new SteadyFrame(10, 45);
  const seen: { t: number; mid: number; half: number; clipped: boolean }[] = [];
  const values: number[] = [];
  for (let i = 0; i * DT < seconds; i++) {
    values.push(heartRate(i * DT));
    if (values.length > WINDOW_SEC / DT) values.shift();
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    frame.fit(lo, hi, DT);
    seen.push({
      t: i * DT,
      mid: frame.mid,
      half: frame.half,
      clipped: Math.abs(hi - frame.mid) > frame.half || Math.abs(lo - frame.mid) > frame.half
    });
  }
  return seen;
}

/** Breaths of slightly different length and depth, as in a real resting recording. */
const breathing = (t: number) =>
  64 + (8 + 1.2 * Math.sin(t / 17)) * Math.sin(2 * Math.PI * (t / 10 + 0.08 * Math.sin(t / 23)));

test('the frame stands still while the heart rate only breathes', () => {
  const settled = run(breathing, 300).filter(s => s.t > 60);
  const spread = (pick: (s: (typeof settled)[0]) => number) =>
    Math.max(...settled.map(pick)) - Math.min(...settled.map(pick));
  assert.equal(spread(s => s.mid), 0);
  assert.equal(spread(s => s.half), 0);
});

test('a jump in heart rate moves the frame once, and the curve never leaves it for long', () => {
  // Standing up: 25 beats more within ten seconds, and it stays up
  const steps = run(t => breathing(t) + 25 / (1 + Math.exp(-(t - 120) / 2)), 300);
  assert.ok(steps[steps.length - 1].mid > 84, 'the frame follows to the new rate');
  assert.ok(steps.filter(s => s.clipped).length * DT < 3, 'at most a moment at the edge');
  const moved = steps.filter((s, i) => i > 0 && s.t > 60 && Math.abs(s.half - steps[i - 1].half) > 0.05);
  const spanSec = (moved.at(-1)?.t ?? 0) - (moved[0]?.t ?? 0);
  assert.ok(spanSec < 75, `one widening and one return, not a constant drift (${spanSec.toFixed(0)} s)`);
});

test('a much smaller swing is brought closer, but never closer than ten beats either way', () => {
  const steps = run(t => (t < 100 ? 70 + 30 * Math.sin(t / 2) : 70 + 2 * Math.sin(t / 2)), 300);
  assert.ok(steps.find(s => s.t > 90)!.half > 35);
  const last = steps[steps.length - 1].half;
  assert.ok(last >= 10 && last < 10 / 0.6, `half span ${last}`);
});

test('values keep their place in the frame and stop at its edge', () => {
  const frame = new SteadyFrame(10, 45);
  frame.fit(60, 80, DT);
  assert.equal(frame.place(70), 0);
  assert.ok(Math.abs(frame.place(80) - 1 / 1.3) < 1e-9);
  assert.equal(frame.place(400), 1);
  frame.fit(NaN, 80, DT);
  assert.equal(frame.mid, 70, 'a gap leaves the frame alone');
  frame.reset();
  assert.ok(Number.isNaN(frame.half));
});
