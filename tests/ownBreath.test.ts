import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaussianNoise } from './helpers/syntheticEcg.ts';
import { breathRateFromBeats, KinematicAnalyzer } from '../services/signalProcessing.ts';
import { paceBelowWinner } from '../services/resonanceDsp.ts';
import { isPaceCheckDue, PACE_RECHECK_MS } from '../services/resonanceProfileStore.ts';

/** What chest motion says after 50 s, in breaths a minute. */
function chest(motion: (tSec: number, noise: () => number) => number): number {
  const noise = gaussianNoise(7);
  const k = new KinematicAnalyzer();
  for (let i = 0; i < 200 * 50; i++) {
    const t = i / 200;
    const m = motion(t, noise);
    k.pushSample(1e6 + i * 5, m, 0.98 + 0.01 * noise() * 0.1, 0.5 * m);
  }
  k.computeSpectralMetrics();
  return k.mechRespRate;
}

test('chest motion gives a breathing rate only when one movement stands out', () => {
  const breathing = chest((t, n) => 0.008 * Math.sin(2 * Math.PI * 0.2 * t) + 0.004 * n());
  assert.ok(Math.abs(breathing - 12) < 1.2, `${breathing}`);
  assert.equal(chest((_, n) => 0.01 * n()), 0, 'a tremor is no breath');
});

test('beats alone give a breathing rate only after two minutes of them', () => {
  const beats = (sec: number) => {
    const rr: number[] = [];
    for (let t = 0; t < sec * 1000; t += rr[rr.length - 1]) rr.push(900 + 50 * Math.sin((2 * Math.PI * 0.2 * t) / 1000));
    return rr;
  };
  assert.equal(breathRateFromBeats(beats(110)), 0);
  assert.ok(Math.abs(breathRateFromBeats(beats(130)) - 12) < 1);
});

test('Pace Finder goes on to 4.0 only when the slowest pace wins', () => {
  const tried = [7, 6.5, 6, 5.5, 5, 4.5];
  assert.equal(paceBelowWinner(4.5, tried), 4);
  assert.equal(paceBelowWinner(5.5, tried), null);
  assert.equal(paceBelowWinner(4, [...tried, 4]), null);
  assert.equal(paceBelowWinner(6, [7, 6.5, 6]), null);
  assert.equal(paceBelowWinner(null, tried), null);
});

test('a new pace check is due after two weeks', () => {
  const profile = { timestamp: 1000 } as Parameters<typeof isPaceCheckDue>[0];
  assert.equal(isPaceCheckDue(profile, 1000 + PACE_RECHECK_MS - 1), false);
  assert.equal(isPaceCheckDue(profile, 1000 + PACE_RECHECK_MS), true);
  assert.equal(isPaceCheckDue(null), false);
});
