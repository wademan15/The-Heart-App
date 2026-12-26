import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraPulseDetector } from '../services/cameraPulse.ts';
import type { CameraBeat } from '../services/cameraPulse.ts';
import { FrameClock, setOpticalRuntimePolicy, subscribeOpticalFrames } from '../services/opticalGate.ts';
import { PhoneHeartController } from '../services/phoneHeartSource.ts';
import type { OpticalFrame } from '../services/opticalGate.ts';

const T0 = 1_790_000_000_000;

function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296;
  return { u, n: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()) };
}

/** Beat onsets with a 0.1 Hz swing plus beat-to-beat noise: mean 850 ms, RMSSD near 40 ms. */
function beatTimes(seconds: number, r: ReturnType<typeof rng>, meanMs = 850): number[] {
  const out = [600];
  while (out[out.length - 1] < seconds * 1000) {
    const t = out[out.length - 1];
    out.push(t + meanMs + 30 * Math.sin((2 * Math.PI * t) / 10_000) + 24 * r.n());
  }
  return out;
}

/** Blood volume after an onset: fast systolic rise, dicrotic shoulder, slow fall. */
const pulse = (dt: number) =>
  Math.exp(-0.5 * ((dt - 180) / 65) ** 2) + 0.35 * Math.exp(-0.5 * ((dt - 420) / 95) ** 2);

interface Opts {
  fps?: number;
  drop?: number;
  noise?: number;
  amp?: number;
  redClipped?: boolean;
  motion?: [number, number];
}

function frames(beats: number[], seconds: number, r: ReturnType<typeof rng>, o: Opts = {}): OpticalFrame[] {
  const { fps = 30, drop = 0.01, noise = 0.05, amp = 3 } = o;
  const out: OpticalFrame[] = [];
  let k = 0;
  for (let i = 0; i * (1000 / fps) < seconds * 1000; i++) {
    const t = (i * 1000) / fps + 3 * (r.u() - 0.5) * 2;
    if (r.u() < drop) continue;
    while (k + 1 < beats.length && beats[k + 1] < t - 900) k++;
    let v = 0;
    for (let j = k; j < beats.length && beats[j] <= t; j++) v += pulse(t - beats[j]);
    let drift = 2 * Math.sin((2 * Math.PI * t) / 4700);
    if (o.motion && t > o.motion[0] && t < o.motion[1]) {
      drift += 30 * Math.sin((2 * Math.PI * t) / 430) + 12 * r.n();
    }
    const red = o.redClipped ? 255 : 170 - amp * v + drift + noise * r.n();
    const green = 40 - amp * 0.8 * v + drift * 0.3 + noise * r.n();
    out.push({
      frameMs: T0 + t, clock: 'frame', epoch: 1,
      avgRed: red, avgGreen: green, avgBlue: 20, redness: red / (red + green + 20)
    });
  }
  return out;
}

function run(fs: OpticalFrame[]) {
  const d = new CameraPulseDetector();
  const beats: CameraBeat[] = [];
  for (const f of fs) beats.push(...d.push(f));
  return { d, beats };
}

const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const rmssd = (xs: number[]) => {
  let s = 0;
  for (let i = 1; i < xs.length; i++) s += (xs[i] - xs[i - 1]) ** 2;
  return Math.sqrt(s / (xs.length - 1));
};

/** Pairs each detected interval with the true one that ends at the same beat. */
function score(beats: CameraBeat[], truth: number[]) {
  const errs: number[] = [];
  const got: number[] = [];
  const want: number[] = [];
  for (const b of beats) {
    if (b.rrMs === null) continue;
    const t = b.tMs - T0 - 115; // steepest upstroke of the synthetic pulse sits 115 ms after onset
    let i = 1;
    while (i < truth.length - 1 && Math.abs(truth[i + 1] - t) < Math.abs(truth[i] - t)) i++;
    const rr = truth[i] - truth[i - 1];
    errs.push(Math.abs(b.rrMs - rr));
    got.push(b.rrMs);
    want.push(rr);
  }
  return { medianErr: med(errs), maxErr: Math.max(...errs), got, want };
}

for (const [fps, limit] of [[30, 4], [60, 2.5]] as const) {
  test(`camera pulse: every beat found and timed at ${fps} fps with jitter and dropped frames`, () => {
    const r = rng(7);
    const truth = beatTimes(120, r);
    const { d, beats } = run(frames(truth, 120, r, { fps }));
    const inside = truth.filter(t => t < 119_300).length;
    assert.ok(Math.abs(beats.length - inside) <= 1, `${beats.length} beats for ${inside}`);
    const s = score(beats, truth);
    assert.ok(s.medianErr <= limit, `median error ${s.medianErr}`);
    const ratio = rmssd(s.got) / rmssd(s.want);
    assert.ok(ratio > 0.9 && ratio < 1.1, `rmssd ratio ${ratio}`);
    assert.equal(d.getState().phase, 'reading');
    assert.ok(Math.abs(d.getState().fps - fps) < 2);
  });
}

test('camera pulse: fast and slow hearts are both followed', () => {
  for (const mean of [420, 1400]) {
    const r = rng(11);
    const truth = beatTimes(60, r, mean);
    const { beats } = run(frames(truth, 60, r));
    const inside = truth.filter(t => t < 59_300).length;
    assert.ok(Math.abs(beats.length - inside) <= 2, `${mean} ms: ${beats.length} for ${inside}`);
  }
});

test('camera pulse: a saturated red channel falls back to green', () => {
  const r = rng(5);
  const truth = beatTimes(60, r);
  const { d, beats } = run(frames(truth, 60, r, { redClipped: true }));
  assert.equal(d.getState().channel, 'green');
  assert.ok(beats.length > 55);
  assert.ok(score(beats, truth).medianErr <= 6);
});

test('camera pulse: an uncovered lens gives no beats, even when the light pulses', () => {
  const r = rng(3);
  const fs = frames(beatTimes(30, r), 30, r).map(f => ({ ...f, avgGreen: 160, avgBlue: 150, redness: 0.35 }));
  const { d, beats } = run(fs);
  assert.equal(beats.length, 0);
  assert.equal(d.getState().phase, 'cover_lens');
});

test('camera pulse: motion drops beats and leaves one true long interval', () => {
  const r = rng(9);
  const truth = beatTimes(40, r);
  const { beats } = run(frames(truth, 40, r, { motion: [20_000, 21_200] }));
  const during = beats.filter(b => b.tMs - T0 > 20_250 && b.tMs - T0 < 21_200);
  assert.equal(during.length, 0);
  for (const b of beats) {
    if (b.rrMs === null || b.rrMs < 1200) continue;
    const from = b.tMs - T0 - b.rrMs - 115;
    const near = Math.min(...truth.map(t => Math.abs(t - from)));
    assert.ok(near < 60, 'a long interval starts on a real beat');
  }
  assert.ok(beats.some(b => b.tMs - T0 > 25_000));
});

test('camera pulse: a covered lens without a pulse never goes live', () => {
  for (const noise of [0.05, 0.4]) {
    for (let seed = 1; seed <= 5; seed++) {
      const r = rng(seed * 97);
      const d = new CameraPulseDetector();
      let live = 0;
      const c = new PhoneHeartController({
        goLive: () => live++, goIdle: () => {}, stopCamera: () => {}, deliver: () => {}
      });
      c.setInputs({ cameraOn: true, strapState: 'idle', connected: false });
      for (const f of frames([1e12], 300, r, { noise })) {
        for (const b of d.push(f)) c.onBeat(b, d.getState().quality);
      }
      c.dispose();
      assert.equal(live, 0, `noise ${noise}, seed ${seed}`);
    }
  }
});

test('camera pulse: a new time base restarts timing', () => {
  const r = rng(2);
  const truth = beatTimes(20, r);
  const fs = frames(truth, 20, r).map((f, i) => (i > 300 ? { ...f, epoch: 2, frameMs: f.frameMs + 5000 } : f));
  const { beats } = run(fs);
  const firstAfter = beats.find(b => b.tMs > fs[301].frameMs);
  assert.equal(firstAfter?.rrMs, null);
});

test('frame clock: late processing does not move a frame', () => {
  const c = new FrameClock();
  const base = c.stamp(10, T0);
  assert.equal(c.stamp(10.1, T0 + 100 + 250), base + 100);
  assert.equal(c.clock, 'frame');
  assert.equal(c.epoch, 0);
});

test('frame clock: a stalled media clock ends on arrival time', () => {
  const c = new FrameClock();
  let last = 0;
  for (let i = 0; i < 400; i++) last = c.stamp(0, T0 + i * 33);
  assert.equal(c.clock, 'arrival');
  assert.equal(last, T0 + 399 * 33);
  assert.ok(c.epoch > 0);
  const missing = new FrameClock();
  assert.equal(missing.stamp(undefined, T0), T0);
  assert.equal(missing.clock, 'arrival');
});

test('optical gate exports are safe without a camera', () => {
  setOpticalRuntimePolicy(null);
  subscribeOpticalFrames(() => {})();
});
