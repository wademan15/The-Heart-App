import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLensIntuitiveCoachingLine,
  computeWaveSmoothnessPct,
  evaluateGenuineCalmCheck
} from '../components/modules/lens/lensIntuitiveCanvas.ts';

test('computeWaveSmoothnessPct flips HRF scores into positive 0-99% smoothness', () => {
  assert.equal(computeWaveSmoothnessPct(30, 10, false, true), null);
  assert.equal(computeWaveSmoothnessPct(30, 10, true, false), null);
  assert.equal(computeWaveSmoothnessPct(30, 10, true, true, true), null);

  const smooth = computeWaveSmoothnessPct(28, 12, true, true);
  assert.equal(smooth, 79);

  const choppy = computeWaveSmoothnessPct(72, 65, true, true);
  assert.equal(choppy, 31);
});

test('evaluateGenuineCalmCheck flags paradox/choppy rhythms cleanly without jargon', () => {
  const calm = evaluateGenuineCalmCheck(82, 48, false);
  assert.equal(calm.tone, 'teal');
  assert.equal(calm.label, 'Genuine Calm Waves');

  const paradox = evaluateGenuineCalmCheck(42, 65, true);
  assert.equal(paradox.tone, 'amber');
  assert.doesNotMatch(paradox.detail, /HRF|PIP|PAS|IALS|RMSSD/i);
});

test('buildLensIntuitiveCoachingLine keeps Intuitive feedback positive and plain', () => {
  const coach = buildLensIntuitiveCoachingLine({
    hasSignal: true,
    isStale: false,
    isFlatline: false,
    calibrated: true,
    beatsRemaining: 0,
    sqiGated: false,
    paradoxFlag: false,
    smoothnessPct: 81,
    deltaSmoothPct: null,
    hasSessionBaseline: false
  });
  assert.equal(coach.tone, 'teal');
  assert.match(coach.text, /81% smooth/);
  assert.doesNotMatch(coach.text, /PIP|PAS|IALS|HRF|Costa|Kamath/i);
});
