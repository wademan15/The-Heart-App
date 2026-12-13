import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVagalAgeIntuitiveCoachingLine,
  computePeerComparisonPct
} from '../components/modules/vagalAge/vagalAgeIntuitiveCanvas.ts';

test('computePeerComparisonPct clamps values and returns 0 offline', () => {
  assert.equal(computePeerComparisonPct(false, 74, false), 0);
  assert.equal(computePeerComparisonPct(true, 74, true), 0);
  assert.equal(computePeerComparisonPct(true, 74.6, false), 75);
  assert.equal(computePeerComparisonPct(true, 120, false), 100);
});

test('buildVagalAgeIntuitiveCoachingLine uses plain calm language across states', () => {
  const younger = buildVagalAgeIntuitiveCoachingLine({
    isOffline: false,
    signalNoisy: false,
    captureActive: false,
    captureRemainingSec: 0,
    hasLatest: true,
    ageStr: '31',
    ageDelta: -6,
    readinessCode: 'READY',
    warmupRemainingSec: 0
  });
  assert.equal(younger.tone, 'teal');
  assert.match(younger.title, /younger/);
  assert.doesNotMatch(younger.detail, /ln\(|RMSSD|Z-score|SDNN/i);

  const capturing = buildVagalAgeIntuitiveCoachingLine({
    isOffline: false,
    signalNoisy: false,
    captureActive: true,
    captureRemainingSec: 95,
    hasLatest: false,
    ageStr: '--',
    ageDelta: 0,
    readinessCode: 'READY',
    warmupRemainingSec: 0
  });
  assert.equal(capturing.tone, 'sky');
  assert.match(capturing.detail, /95s/);
});
