import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCircleSync, type CircleHeart } from '../services/circleSyncDsp.ts';

const END = 1_000_000;

/** A heart whose rate follows `rate(t)` (t in seconds, ending at END). */
function heart(rate: (t: number) => number, seconds = 100, endAt = END): CircleHeart {
  const rr: number[] = [];
  let t = 0;
  while (t < seconds) {
    const ms = 60000 / rate(t + (endAt - END) / 1000);
    rr.push(ms);
    t += ms / 1000;
  }
  // Place the last beat where the walk ended so phases line up on the shared clock.
  return { rr, lastBeatAt: endAt + (t - seconds) * 1000 };
}
const wave = (hz: number, phase = 0, mean = 64) => (t: number) => mean + 6 * Math.sin(2 * Math.PI * hz * t + phase);

test('identical 0.1 Hz rhythms move as one', () => {
  const s = computeCircleSync([heart(wave(0.1)), heart(wave(0.1, 0, 72)), heart(wave(0.1, 0, 58))]);
  assert.equal(s.ready, true);
  assert.equal(s.members, 3);
  assert.ok(s.r > 0.95, `R ${s.r}`);
  assert.ok(s.meanPairPlv > 0.95, `PLV ${s.meanPairPlv}`);
});

test('two opposite rhythms cancel out, though they stay locked to each other', () => {
  const s = computeCircleSync([heart(wave(0.1)), heart(wave(0.1, Math.PI))]);
  assert.ok(s.r < 0.2, `R ${s.r}`);
  assert.ok(s.meanPairPlv > 0.9, `PLV ${s.meanPairPlv}`);
});

test('six unrelated rhythms give R near 1 over the square root of 6', () => {
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let sum = 0;
  const runs = 40;
  for (let k = 0; k < runs; k++) {
    sum += computeCircleSync(
      Array.from({ length: 6 }, () => heart(wave(0.06 + rand() * 0.18, rand() * 2 * Math.PI)))
    ).r;
  }
  const mean = sum / runs;
  assert.ok(Math.abs(mean - 1 / Math.sqrt(6)) < 0.08, `mean R ${mean}`);
});

test('a flat heart counts as a member but adds no agreement', () => {
  const s = computeCircleSync([heart(wave(0.1)), heart(() => 60)]);
  assert.ok(Math.abs(s.r - 0.5) < 0.01, `R ${s.r}`);
  assert.equal(s.meanPairPlv, 0);
});

test('32 seconds of overlap is enough, less is not, and one heart is never a circle', () => {
  assert.equal(computeCircleSync([heart(wave(0.1)), heart(wave(0.1), 20)]).ready, false);
  const short = computeCircleSync([heart(wave(0.1)), heart(wave(0.1), 40)]);
  assert.equal(short.ready, true);
  assert.ok(short.r > 0.9, `R ${short.r}`);
  assert.equal(computeCircleSync([heart(wave(0.1))]).ready, false);
  assert.equal(computeCircleSync([]).ready, false);
});
