/**
 * Deep, slow breathing swings the heart rate by 30 beats a minute and more. Every engine has its own
 * filter for early and missed beats; none may take the swing for one.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSanitizerReport } from '../services/beatReconstruction.ts';
import { earlyBeats } from '../services/beatSwing.ts';
import { summarizeRecentRr } from '../services/cardiopulmonaryDsp.ts';
import { cleanRrForEntropy } from '../services/complexity.ts';
import { computeRrArtifactRate } from '../services/dyadic_syncDsp.ts';
import { extractCleanRrWindow } from '../services/pacerDsp.ts';
import { analyzePoincare, flagBeats } from '../services/poincareAnalysis.ts';
import { buildBeats } from '../services/pulseDsp.ts';
import { rejectArtifacts } from '../services/resonanceAnalysis.ts';
import { prepareExciterWaveModel } from '../services/tunerDsp.ts';
import { analyzeCapturedBeats } from '../services/vagal_ageDsp.ts';

const N = 300;

/** Intervals of a heart that swings between `slow` and `fast` beats a minute, `breaths` times a minute. */
function breathingHeart(slow: number, fast: number, breaths: number): number[] {
  const rr: number[] = [];
  let t = 0;
  while (rr.length < N) {
    let beat = 0;
    let dur = 0;
    while (beat < 1) {
      const swing = Math.sin((2 * Math.PI * breaths * (t + dur)) / 60);
      beat += (0.002 * ((slow + fast) / 2 + ((fast - slow) / 2) * swing)) / 60;
      dur += 0.002;
    }
    t += dur;
    rr.push(dur * 1000);
  }
  return rr;
}

/** Every 23rd beat comes early and the next one late, as a premature beat does. */
function withEarlyBeats(rr: number[]): { rr: number[]; stray: number } {
  const out = rr.slice();
  let stray = 0;
  for (let i = 25; i < out.length - 25; i += 23) {
    const missing = out[i] * 0.4;
    out[i] -= missing;
    out[i + 1] += missing;
    stray += 2;
  }
  return { rr: out, stray };
}

const thrownAway: Record<string, (rr: number[]) => number> = {
  'the main pipeline': rr => buildSanitizerReport(rr).report.splineRepairedCount,
  'the return map': rr => flagBeats(rr).filter(ok => !ok).length,
  'the complexity suite': rr => rr.length - cleanRrForEntropy(rr).clean.length,
  'the resonance scan': rr => {
    let t = 0;
    return rejectArtifacts(rr.map(v => ({ rr: v, t: (t += v) }))).rejected;
  },
  'the pulse tachogram': rr => buildBeats(rr, N).filter(b => b.ectopic).length,
  'the breath studio': rr => extractCleanRrWindow(rr, 9999, 12, N).ectopicCount,
  'the planetary tuner': rr => prepareExciterWaveModel(rr, N).ectopicRejectedCount,
  'two hearts': rr => Math.round(computeRrArtifactRate(rr, N) * rr.length),
  'heart age': rr => rr.length - (analyzeCapturedBeats(rr)?.validCount ?? 0)
};

for (const [name, count] of Object.entries(thrownAway)) {
  test(`${name}: deep breathing keeps all its beats`, () => {
    // The last three are fit hearts at rest, with four or five beats to a breath
    for (const [slow, fast, breaths] of [[46, 78, 6], [45, 75, 5], [55, 75, 10], [41, 55, 13], [50, 70, 14], [52, 64, 18]]) {
      const lost = count(breathingHeart(slow, fast, breaths));
      assert.ok(lost <= 1, `${lost} of ${N} beats lost at ${slow} to ${fast} bpm, ${breaths} breaths a minute`);
    }
  });

  test(`${name}: early beats are still taken out`, () => {
    const { rr, stray } = withEarlyBeats(breathingHeart(61, 69, 14));
    const caught = count(rr);
    assert.ok(caught >= stray * 0.8 && caught <= stray * 1.1, `${caught} beats taken out for ${stray} stray ones`);
  });
}

const rmssd = (rr: number[]) => Math.sqrt(rr.slice(1).reduce((a, v, i) => a + (v - rr[i]) ** 2, 0) / (rr.length - 1));

const shownRmssd: Record<string, (rr: number[]) => number> = {
  'the main pipeline': rr => rmssd(buildSanitizerReport(rr).nnIntervals),
  'the return map': rr => analyzePoincare(rr, N).sd1 * Math.SQRT2,
  'heart age': rr => analyzeCapturedBeats(rr)!.rmssd,
  'heart and lungs': rr => summarizeRecentRr(rr).rmssd
};

for (const [name, shown] of Object.entries(shownRmssd)) {
  test(`${name}: beats that come a little early leave the variation as it is`, () => {
    const calm = breathingHeart(62, 68, 14);
    const own = shown(calm);
    for (const [share, pause] of [[0.12, 1], [0.16, 1], [0.2, 1], [0.16, 0.3]]) {
      const rr = calm.slice();
      for (let i = 12; i < rr.length - 5; i += 24) {
        const missing = rr[i] * share;
        rr[i] -= missing;
        rr[i + 1] += missing * pause;
      }
      const got = shown(rr);
      assert.ok(Math.abs(got - own) <= 0.15 * own, `${got.toFixed(1)} ms for ${own.toFixed(1)} with beats ${share * 100} % early`);
      assert.ok(rmssd(rr) > 1.6 * own, 'the early beats do matter when left in');
    }
  });
}

test('a rhythm that alternates or jumps about all the time is not taken for early beats', () => {
  const alternating = Array.from({ length: N }, (_, i) => 850 + (i % 2 ? 30 : -30) + 3 * Math.sin(i * 1.7));
  assert.equal(earlyBeats(alternating).some(Boolean), false);
  assert.equal(earlyBeats(breathingHeart(46, 78, 6)).some(Boolean), false);
});
