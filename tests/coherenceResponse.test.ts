import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHRV } from '../services/signalProcessing.ts';
import { vagalAgeFromLn } from '../services/vagalAgeNorms.ts';

function gaussian(seed: number): () => number {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

/** A real-looking heart: breathing swing, slow wander and a few ms of beat-to-beat noise. */
function heart(seconds: number, breathAt: (t: number) => { hz: number; swingMs: number }, seed = 1): number[] {
  const g = gaussian(seed);
  const rr: number[] = [];
  let phase = 0;
  let wander = 0;
  for (let t = 0; t < seconds; ) {
    const { hz, swingMs } = breathAt(t);
    const beat = 930 + swingMs * Math.sin(phase) + 14 * wander + 6 * g();
    wander = 0.95 * wander + 0.31 * g();
    phase += (2 * Math.PI * hz * beat) / 1000;
    rr.push(beat);
    t += beat / 1000;
  }
  return rr;
}

const upTo = (rr: number[], seconds: number) => {
  let sum = 0;
  return rr.slice(0, rr.findIndex((v) => (sum += v / 1000) >= seconds) + 1);
};
const coherenceOf = (rr: number[]) => analyzeHRV(rr, 64, 40).spectral.coherenceScore;

test('coherence follows slow breathing within a minute and does not sink while it builds', () => {
  for (const seed of [1, 2, 3, 4]) {
    const rr = heart(640, (t) => (t < 360 ? { hz: 0.24, swingMs: 24 } : { hz: 0.1, swingMs: 50 }), seed);
    for (const minutes of [1, 1.5, 2, 3, 4]) {
      const coherence = coherenceOf(upTo(rr, 365 + minutes * 60));
      assert.ok(coherence > 60, `${minutes} min of slow breathing reads ${coherence.toFixed(0)}`);
    }
  }
});

test('one odd beat leaves coherence and Heart age where they were', () => {
  const rr = heart(240, () => ({ hz: 0.1, swingMs: 60 }), 7);
  const before = analyzeHRV(rr, 64, 40);
  const odd = [...rr];
  odd[odd.length - 20] += 70;
  const after = analyzeHRV(odd, 64, 40);
  assert.ok(before.spectral.coherenceScore > 75, `clean reads ${before.spectral.coherenceScore.toFixed(0)}`);
  assert.ok(before.spectral.coherenceScore - after.spectral.coherenceScore < 12);
  assert.ok(Math.abs(before.vagal.physioAge - after.vagal.physioAge) < 6);
});

test('Heart age is the shared norm curve read at the measured RMSSD', () => {
  for (const swingMs of [15, 25, 40]) {
    const { vagal } = analyzeHRV(heart(240, () => ({ hz: 0.24, swingMs }), 9), 64, 40);
    assert.equal(vagal.physioAge, vagalAgeFromLn(Math.log(vagal.rmssd), 'pooled').age);
  }
});

test('coherence and Heart age wait for a minute of beats, and alternating beats get no age', () => {
  const rr = heart(240, () => ({ hz: 0.1, swingMs: 50 }), 5);
  const early = analyzeHRV(upTo(rr, 50), 64, 40);
  assert.equal(early.spectral.coherenceScore, 0);
  assert.equal(early.diagnostics.readinessContract?.spectralReady, false);
  assert.equal(early.vagal.physioAge, 0);
  assert.ok(early.vagal.rmssd > 0);

  const ready = analyzeHRV(upTo(rr, 64), 64, 40);
  assert.ok(ready.spectral.coherenceScore > 0 && ready.vagal.physioAge > 0);
  assert.equal(ready.diagnostics.readinessContract?.spectralReady, true);

  const bigeminy = Array.from({ length: 160 }, (_, i) => (i % 2 ? 1020 : 680));
  assert.equal(analyzeHRV(bigeminy, 70, 40, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, {}, { nn: bigeminy, corrections: 0 }).vagal.physioAge, 0);
});
