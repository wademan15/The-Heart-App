import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResonanceIntuitiveCoachingLine,
  computePaceFinderSummary
} from '../components/modules/resonance/resonanceIntuitiveCanvas.ts';

test('computePaceFinderSummary handles idle, scanning, complete, and saved states cleanly', () => {
  const ready = computePaceFinderSummary({
    status: 'IDLE',
    signalNoisy: false,
    isSignalFresh: true,
    settling: false,
    activeStepRateBpm: 6.0,
    outcomeRateBpm: null,
    outcomeConfidence: null,
    savedProfileRateBpm: null,
    liveSmoothness: null
  });
  assert.equal(ready.statusLabel, 'Ready');
  assert.equal(ready.bestOrActivePaceBpm, null);

  const scanning = computePaceFinderSummary({
    status: 'SCANNING',
    signalNoisy: false,
    isSignalFresh: true,
    settling: false,
    activeStepRateBpm: 5.5,
    outcomeRateBpm: null,
    outcomeConfidence: null,
    savedProfileRateBpm: null,
    liveSmoothness: 0.78
  });
  assert.equal(scanning.statusLabel, 'Testing Pace');
  assert.equal(scanning.matchScorePct, 78);
  assert.equal(scanning.breathCycleSec, 10.9);

  const noisy = computePaceFinderSummary({
    status: 'SCANNING',
    signalNoisy: true,
    isSignalFresh: true,
    settling: false,
    activeStepRateBpm: 5.5,
    outcomeRateBpm: null,
    outcomeConfidence: null,
    savedProfileRateBpm: null,
    liveSmoothness: 0.78
  });
  assert.equal(noisy.matchScorePct, null);

  const complete = computePaceFinderSummary({
    status: 'COMPLETE',
    signalNoisy: false,
    isSignalFresh: true,
    settling: false,
    activeStepRateBpm: 4.5,
    outcomeRateBpm: 5.75,
    outcomeConfidence: 0.84,
    savedProfileRateBpm: null,
    liveSmoothness: 0.6
  });
  assert.equal(complete.statusLabel, 'Best Found');
  assert.equal(complete.bestOrActivePaceBpm, 5.75);
  assert.equal(complete.matchScorePct, 84);
});

test('buildResonanceIntuitiveCoachingLine emits plain English guidance without jargon', () => {
  const base = {
    status: 'IDLE' as const,
    signalNoisy: false,
    isSignalFresh: true,
    settling: false,
    settleLeftSec: 0,
    stepNumber: 1,
    plannedSteps: 5,
    activeStepRateBpm: 6.0,
    outcomeRateBpm: null,
    savedProfileRateBpm: null,
    isPracticeRunning: false
  };

  assert.equal(buildResonanceIntuitiveCoachingLine({ ...base, signalNoisy: true }).tone, 'amber');
  assert.equal(
    buildResonanceIntuitiveCoachingLine({ ...base, status: 'SCANNING', settling: true, settleLeftSec: 12 }).tone,
    'sky'
  );
  const done = buildResonanceIntuitiveCoachingLine({ ...base, status: 'COMPLETE', outcomeRateBpm: 5.5 });
  assert.equal(done.tone, 'teal');
  assert.match(done.text, /5\.50 breaths per minute/i);
  assert.doesNotMatch(done.text, /Lomb-Scargle|PB-RSA|R²|Hz/i);
});
