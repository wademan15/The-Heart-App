import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { gaussianNoise } from './helpers/syntheticEcg.ts';
import { BreathTracker, estimateBreathing, type BreathBeat } from '../services/breathRate.ts';

interface Breather {
  seed: number;
  heartRate: number;
  breaths: number;
  /** How far breathing moves the shape of a beat. */
  depth: number;
  /** How far breathing moves the beat timing. */
  swing?: number;
  mayer?: number;
  /** Slow drift of the electrode contact. */
  drift?: number;
  seconds?: number;
}

/** Beats (a minute of them unless told otherwise) that follow breathing, on top of 1% beat-to-beat noise. */
function beatsWithBreathing(opts: Breather) {
  const rand = gaussianNoise(opts.seed);
  const beats: BreathBeat[] = [];
  let t = 1000;
  let contact = 0;
  while (t < 1000 + 1000 * (opts.seconds ?? 60)) {
    const phase = Math.sin((2 * Math.PI * opts.breaths * t) / 60_000);
    contact = 0.9 * contact + 0.44 * rand();
    const breath = opts.depth * phase + (opts.drift ?? 0) * contact;
    beats.push({
      t,
      height: 1.5 * (1 + breath + 0.01 * rand()),
      area: 9 * (1 + breath + 0.01 * rand()),
      level: 0.05 * breath + 0.001 * rand(),
      steepness: 60 * (1 + breath + 0.01 * rand())
    });
    // A slow blood-pressure wave moves the timing but not the shape of the beats.
    const mayer = (opts.mayer ?? 0) * Math.sin((2 * Math.PI * 0.09 * t) / 1000);
    t += (60_000 / opts.heartRate) * (1 + 0.01 * rand() + mayer + (opts.swing ?? 0) * phase);
  }
  return beats;
}

/** What the tracker shows at each second of a session. */
function shown(beats: BreathBeat[], heartRate = 0, steps = 0): (number | null)[] {
  const tracker = new BreathTracker();
  const out: (number | null)[] = [];
  for (let t = beats[0].t + 20_000; t <= beats[beats.length - 1].t; t += 1000) {
    out.push(tracker.update(t, estimateBreathing(beats.filter(b => b.t > t - 60_000 && b.t <= t)), heartRate, steps));
  }
  return out;
}

describe('breathing rate from the ECG', () => {
  test('finds slow, normal and running breathing', () => {
    for (const [heartRate, breaths] of [[60, 5], [60, 12], [70, 18], [150, 40]]) {
      for (let seed = 1; seed <= 10; seed++) {
        const est = estimateBreathing(beatsWithBreathing({ seed, heartRate, breaths, depth: 0.03, swing: breaths < 9 ? 0.05 : 0 }));
        assert.ok(est && Math.abs(est.hz * 60 - breaths) < 1, `${breaths}/min at ${heartRate} bpm: got ${est && est.hz * 60}`);
        assert.ok(est.evidence > 3, `${breaths}/min: evidence ${est.evidence}`);
      }
    }
  });

  test('a blood-pressure wave in the beat timing is not taken for breathing', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const est = estimateBreathing(beatsWithBreathing({ seed, heartRate: 60, breaths: 14, depth: 0.02, mayer: 0.08 }));
      assert.ok(est && Math.abs(est.hz * 60 - 14) < 1, `got ${est && est.hz * 60}`);
    }
  });

  test('noise reaches an evidence of 3 about once in 20 minutes, as it should', () => {
    let sure = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const est = estimateBreathing(beatsWithBreathing({ seed, heartRate: 60, breaths: 12, depth: 0 }));
      if (est && est.evidence >= 3) sure++;
    }
    assert.ok(sure <= 20, `${sure} of 200 noise-only minutes reached 3`);
  });

  test('the tracker shows real breathing and stays quiet on beats without any', () => {
    let missed = 0;
    let real = 0;
    let made = 0;
    let quiet = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const breathing = shown(beatsWithBreathing({ seed, heartRate: 64, breaths: 14, depth: 0.01, seconds: 180 }));
      real += breathing.length;
      missed += breathing.filter(v => v === null || Math.abs(v - 14) > 1).length;
      const none = shown(beatsWithBreathing({ seed, heartRate: 64, breaths: 14, depth: 0, seconds: 180 }));
      quiet += none.length;
      made += none.filter(v => v !== null).length;
    }
    assert.ok(missed <= 0.15 * real, `${missed} of ${real} seconds missed`);
    assert.ok(made <= 0.2 * quiet, `${made} of ${quiet} seconds show a breath that is not there`);
  });

  test('drifting contact is not slow breathing', () => {
    let made = 0;
    let all = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const v = shown(beatsWithBreathing({ seed, heartRate: 64, breaths: 14, depth: 0, drift: 0.04, seconds: 180 }));
      all += v.length;
      made += v.filter(x => x !== null && x < 9).length;
    }
    assert.ok(made <= 0.05 * all, `${made} of ${all} seconds show slow breathing`);
  });

  test('footsteps seen once per heartbeat are not breathing', () => {
    // 172 steps a minute against 160 heartbeats fold into a rhythm of 12 a minute.
    const beats = beatsWithBreathing({ seed: 4, heartRate: 160, breaths: 172, depth: 0.03, seconds: 120 });
    assert.ok(shown(beats, 160).some(v => v !== null && Math.abs(v - 12) < 1.5), 'without the step rate it looks real');
    assert.ok(shown(beats, 160, 172).every(v => v === null || Math.abs(v - 12) > 1.5), 'with it, it is left out');
  });

  test('says nothing before it has enough beats', () => {
    const beats = beatsWithBreathing({ seed: 3, heartRate: 60, breaths: 12, depth: 0.05 });
    assert.equal(estimateBreathing([]), null);
    assert.equal(estimateBreathing(beats.slice(0, 10)), null);
  });
});
