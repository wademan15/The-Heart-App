/**
 * Deep, slow breathing swings the heart rate by 30 beats a minute and more. Every engine has its own
 * filter for early and missed beats; none may take the swing for one.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSanitizerReport } from '../services/beatReconstruction.ts';
import { cleanRrForEntropy } from '../services/complexity.ts';
import { computeRrArtifactRate } from '../services/dyadic_syncDsp.ts';
import { extractCleanRrWindow } from '../services/pacerDsp.ts';
import { flagBeats } from '../services/poincareAnalysis.ts';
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
    for (const [slow, fast, breaths] of [[46, 78, 6], [45, 75, 5], [55, 75, 10]]) {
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
