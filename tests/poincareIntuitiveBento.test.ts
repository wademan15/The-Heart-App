import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPoincareIntuitiveCoachingLine,
  computeBeatFlexibilityPct,
  computeSlowingSharePct,
  translateCloudShapeIntuitive
} from '../components/modules/poincare/poincareIntuitiveCanvas.ts';

test('computeBeatFlexibilityPct maps SD1 smoothly and gates unavailable signals', () => {
  assert.equal(computeBeatFlexibilityPct(35, false, true), null);
  assert.equal(computeBeatFlexibilityPct(35, true, false), null);
  const moderate = computeBeatFlexibilityPct(32, true, true);
  assert.equal(moderate, 63);
  const wide = computeBeatFlexibilityPct(80, true, true);
  assert.ok(wide !== null && wide >= 90 && wide <= 99);
});

test('translateCloudShapeIntuitive converts Esperer morphology into plain labels', () => {
  const comet = translateCloudShapeIntuitive('COMET', true);
  assert.equal(comet.label, 'Open Oval · Relaxed');
  assert.equal(comet.tone, 'teal');

  const warming = translateCloudShapeIntuitive('COMET', false);
  assert.equal(warming.label, 'Settling');
});

test('computeSlowingSharePct & buildPoincareIntuitiveCoachingLine remain jargon-free', () => {
  assert.equal(computeSlowingSharePct(54.6, true), 55);
  assert.equal(computeSlowingSharePct(null, false), 50);

  const coach = buildPoincareIntuitiveCoachingLine({
    hasSignal: true,
    sqiGated: false,
    hasLocal: true,
    validCount: 40,
    minPairs: 20,
    dSd1Pct: 18,
    refName: 'calm reference',
    sd1Ms: 42
  });
  assert.equal(coach.tone, 'teal');
  assert.doesNotMatch(coach.text, /SD1|SD2|Poincare|Guzik|Esperer/i);
});
