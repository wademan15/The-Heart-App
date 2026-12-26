import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateBreathing, type BreathBeat } from '../services/breathRate.ts';

/** Repeatable noise, so a failure can be reproduced. */
function noise(seed: number) {
  let s = seed;
  const uniform = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

/** A minute of beats whose shape follows breathing by `depth`, on top of 1% beat-to-beat noise. */
function beatsWithBreathing(opts: { seed: number; heartRate: number; breaths: number; depth: number; mayer?: number }) {
  const rand = noise(opts.seed);
  const beats: BreathBeat[] = [];
  let t = 1000;
  while (t < 61_000) {
    const breath = opts.depth * Math.sin((2 * Math.PI * opts.breaths * t) / 60_000);
    beats.push({
      t,
      height: 1.5 * (1 + breath + 0.01 * rand()),
      area: 9 * (1 + breath + 0.01 * rand()),
      level: 0.05 * breath + 0.001 * rand(),
      steepness: 60 * (1 + breath + 0.01 * rand())
    });
    // A slow blood-pressure wave moves the timing but not the shape of the beats.
    const mayer = (opts.mayer ?? 0) * Math.sin((2 * Math.PI * 0.09 * t) / 1000);
    t += (60_000 / opts.heartRate) * (1 + 0.01 * rand() + mayer);
  }
  return beats;
}

describe('breathing rate from the ECG', () => {
  test('finds slow, normal and running breathing', () => {
    for (const [heartRate, breaths] of [[60, 5], [60, 12], [70, 18], [150, 40]]) {
      for (let seed = 1; seed <= 10; seed++) {
        const est = estimateBreathing(beatsWithBreathing({ seed, heartRate, breaths, depth: 0.03 }));
        assert.ok(est && Math.abs(est.hz * 60 - breaths) < 1, `${breaths}/min at ${heartRate} bpm: got ${est && est.hz * 60}`);
        assert.ok(est.confidence > 0.5, `${breaths}/min: confidence ${est.confidence}`);
      }
    }
  });

  test('a blood-pressure wave in the beat timing is not taken for breathing', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const est = estimateBreathing(beatsWithBreathing({ seed, heartRate: 60, breaths: 14, depth: 0.02, mayer: 0.08 }));
      assert.ok(est && Math.abs(est.hz * 60 - 14) < 1, `got ${est && est.hz * 60}`);
    }
  });

  test('beats with no breathing in them score low confidence', () => {
    let sure = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const est = estimateBreathing(beatsWithBreathing({ seed, heartRate: 60, breaths: 12, depth: 0 }));
      if (est && est.confidence >= 0.5) sure++;
    }
    assert.ok(sure <= 10, `${sure} of 100 noise-only minutes scored 0.5 or more`);
  });

  test('says nothing before it has enough beats', () => {
    const beats = beatsWithBreathing({ seed: 3, heartRate: 60, breaths: 12, depth: 0.05 });
    assert.equal(estimateBreathing([]), null);
    assert.equal(estimateBreathing(beats.slice(0, 10)), null);
  });
});
