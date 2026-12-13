import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHysteresisIntuitiveCoachingLine,
  computeBounceBackPct,
  computeReturnToCalmPct
} from '../components/modules/hysteresis/hysteresisIntuitiveCanvas.ts';

test('computeBounceBackPct & computeReturnToCalmPct gate offline/calibrating streams', () => {
  assert.equal(computeBounceBackPct(0.82, false, false), null);
  assert.equal(computeBounceBackPct(0.82, true, true), null);
  assert.equal(computeBounceBackPct(0.824, true, false), 82);
  assert.equal(computeReturnToCalmPct(0.75, 'RECOVERY', true, false), 75);
  assert.equal(computeReturnToCalmPct(null, 'LOAD', true, false), 12);
});

test('buildHysteresisIntuitiveCoachingLine uses plain recovery guidance', () => {
  const high = buildHysteresisIntuitiveCoachingLine({
    hasSignal: true,
    sqiGated: false,
    isCalibrating: false,
    warmupRemainingSec: 0,
    phase: 'REST',
    elasticity: 0.84,
    hrvRecovery: 0.9,
    hrr60: 26
  });
  assert.equal(high.tone, 'teal');
  assert.match(high.text, /84% score/);
  assert.doesNotMatch(high.text, /HRR60|RMSSD|tau|lag integral/i);

  const load = buildHysteresisIntuitiveCoachingLine({
    hasSignal: true,
    sqiGated: false,
    isCalibrating: false,
    warmupRemainingSec: 0,
    phase: 'LOAD',
    elasticity: null,
    hrvRecovery: null,
    hrr60: null
  });
  assert.equal(load.tone, 'amber');
  assert.match(load.text, /Effort in progress/);
});
