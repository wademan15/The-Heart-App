import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreStimulusIntuitiveCoaching,
  computePreStimulusIntuitiveSummary
} from '../components/modules/prestimulus/prestimulusIntuitiveCanvas.ts';

test('computePreStimulusIntuitiveSummary locks results while sealed and unlocks after completion', () => {
  const sealed = computePreStimulusIntuitiveSummary({
    isRunning: false,
    phase: 'IDLE',
    hideResults: true,
    plannedTrials: 10,
    currentTrialIdx: 4,
    scopeTrialsCount: 4,
    totalClean: 4,
    hasLiveSignal: true,
    isSignalFresh: true,
    signalNoisy: false,
    cleanBeats: 12,
    warmupTarget: 10,
    inferentialReady: true,
    canCompareGroups: true,
    diffBpm: 1.4,
    bf10: 4.2
  });
  assert.equal(sealed.tierLabel, 'Sealed Round');
  assert.equal(sealed.shiftDisplay, 'Sealed until finish');
  assert.equal(sealed.chanceDisplay, 'Locked for fairness');

  const unsealed = computePreStimulusIntuitiveSummary({
    isRunning: false,
    phase: 'COMPLETE',
    hideResults: false,
    plannedTrials: 10,
    currentTrialIdx: 10,
    scopeTrialsCount: 10,
    totalClean: 10,
    hasLiveSignal: true,
    isSignalFresh: true,
    signalNoisy: false,
    cleanBeats: 12,
    warmupTarget: 10,
    inferentialReady: true,
    canCompareGroups: true,
    diffBpm: 1.4,
    bf10: 4.2
  });
  assert.equal(unsealed.dialPct, 100);
  assert.equal(unsealed.dialCaption, 'CLEAN ROUNDS');
  assert.equal(unsealed.tierLabel, 'Hunch Gap Spotted');
  assert.equal(unsealed.shiftDisplay, '+1.40 beats/min');
  assert.equal(unsealed.chanceDisplay, '4.2 to 1 for a hunch');
});

test('buildPreStimulusIntuitiveCoaching enforces fair-coin framing and zero emojis', () => {
  const c = buildPreStimulusIntuitiveCoaching({
    isRunning: true,
    phase: 'ANTICIPATION',
    status: 'READY',
    cleanBeats: 10,
    warmupTarget: 10,
    currentTrialIdx: 2,
    plannedTrials: 10,
    sealed: true,
    hideResults: true,
    totalClean: 2,
    inferentialReady: false,
    bf10: null
  });
  assert.equal(c.tone, 'amber');
  assert.match(c.text, /fair coin flip/i);
  assert.equal(/\p{Extended_Pictographic}/u.test(c.text), false);
});
