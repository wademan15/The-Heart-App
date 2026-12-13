import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTUITIVE_REFLEX_STEPS,
  buildReflexIntuitiveCoachingLine,
  computeReflexSubPhase,
  translateReflexStatusIntuitive
} from '../components/modules/reflex/reflexIntuitiveCanvas.ts';

test('INTUITIVE_REFLEX_STEPS covers all 5 reflex checkup steps without clinical jargon', () => {
  assert.equal(INTUITIVE_REFLEX_STEPS.length, 5);
  for (const s of INTUITIVE_REFLEX_STEPS) {
    assert.doesNotMatch(s.title + s.plainInstruction, /Valsalva|Bellavere|30:15|glottis|efferent/i);
  }
});

test('computeReflexSubPhase produces live cue phases cleanly', () => {
  const inPhase = computeReflexSubPhase('deep_breath', 2.2, true);
  assert.equal(inPhase.headline, 'Breathe In');
  assert.equal(inPhase.tone, 'sky');

  const release = computeReflexSubPhase('valsalva', 32, true);
  assert.equal(release.headline, 'Release & Relax');
  assert.equal(release.tone, 'teal');
});

test('translateReflexStatusIntuitive and coaching never leak clinical diagnostic tags', () => {
  const disp = translateReflexStatusIntuitive('stand_30_15', 1.18, 'NORMAL');
  assert.equal(disp.statusLabel, 'Strong Response');
  assert.match(disp.metricSummary, /1\.18x stand recovery/);

  const mild = translateReflexStatusIntuitive('deep_breath', 8, 'IMPAIRED');
  assert.equal(mild.statusLabel, 'Light Shift · Retest Rested');

  const coach = buildReflexIntuitiveCoachingLine({
    hasLiveSignal: true,
    sqiGated: false,
    running: false,
    stepId: 'deep_breath',
    elapsedSec: 0,
    completedCount: 0,
    totalSteps: 5
  });
  assert.doesNotMatch(coach.text, /Valsalva|IMPAIRED|NORMAL|BORDERLINE|30:15/i);
});
