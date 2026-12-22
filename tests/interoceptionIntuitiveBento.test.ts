import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInteroIntuitiveCoaching,
  computeInteroIntuitiveSummary
} from '../components/modules/interoception/interoceptionIntuitiveCanvas.ts';

test('computeInteroIntuitiveSummary strictly masks live heart stats during blind rounds', () => {
  const blind = computeInteroIntuitiveSummary({
    tab: 'SCHANDRY',
    isBlinded: true,
    hasLiveSignal: true,
    isLiveWarm: true,
    countMeanAccPct: 84,
    countRuns: 3,
    syncAccPct: 75,
    syncRuns: 4,
    lastCountTrial: { countedBeats: 28, actualBeats: 30, accuracy: 0.93, biasBeats: -2, durationSec: 25 },
    lastSyncTrial: null,
    exhaleSchAcc: 88,
    inhaleSchAcc: 72,
    exhaleWhAcc: null,
    inhaleWhAcc: null,
    coherenceScore: 81
  });
  assert.equal(blind.innerSensePct, null);
  assert.equal(blind.tierLabel, 'Blind Round');
  assert.equal(blind.dialCaption, 'BLIND ROUND');
  assert.equal(blind.latestDisplay, 'Hidden');

  const scored = computeInteroIntuitiveSummary({
    tab: 'SCHANDRY',
    isBlinded: false,
    hasLiveSignal: true,
    isLiveWarm: true,
    countMeanAccPct: 84,
    countRuns: 3,
    syncAccPct: 75,
    syncRuns: 4,
    lastCountTrial: { countedBeats: 28, actualBeats: 30, accuracy: 0.93, biasBeats: -2, durationSec: 25 },
    lastSyncTrial: null,
    exhaleSchAcc: 88,
    inhaleSchAcc: 72,
    exhaleWhAcc: null,
    inhaleWhAcc: null,
    coherenceScore: 81
  });
  assert.ok(scored.innerSensePct !== null && scored.innerSensePct >= 75);
  assert.equal(scored.latestDisplay, '28 of 30 beats');
  assert.equal(scored.boostDisplay, '88% vs 72%');
});

test('buildInteroIntuitiveCoaching surfaces clear fallback when Sync/Delayed lacks ECG timing', () => {
  const c = buildInteroIntuitiveCoaching({
    tab: 'WHITEHEAD',
    schandryPhase: 'IDLE',
    whPhase: 'IDLE',
    whTonesPlayed: 0,
    waitingExhaleGate: false,
    hasLiveSignal: true,
    sqiDegraded: false,
    isMasterMuted: false,
    whiteheadTimingValid: false,
    lastCountTrial: null,
    lastSyncTrial: null
  });
  assert.equal(c.tone, 'amber');
  assert.match(c.text, /Silent Count/i);
  assert.equal(/\p{Extended_Pictographic}/u.test(c.text), false);
});
