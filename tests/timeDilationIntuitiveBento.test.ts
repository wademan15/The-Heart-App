import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTimeDilationIntuitiveCoaching,
  computeTimeDilationIntuitiveSummary
} from '../components/modules/timeDilation/timeDilationIntuitiveCanvas.ts';

test('computeTimeDilationIntuitiveSummary masks clock readout while running and scores stretch cleanly', () => {
  const running = computeTimeDilationIntuitiveSummary({
    drillMode: 'BLIND_INTERVAL',
    isRunning: true,
    runPhase: 'ACTIVE',
    targetSec: 30,
    latest: { targetSec: 30, objectiveSec: 26.5, ratio: 1.13, meanCoherence: 78 },
    avgRatio: 1.1,
    modeTrialsCount: 2,
    calmCount: 1,
    baseCount: 1,
    calmMeanRatio: 1.14,
    baseMeanRatio: 1.01,
    liveCoherence: 80
  });
  assert.equal(running.lastGuessDisplay, 'Clock hidden');
  assert.equal(running.tierLabel, 'Sensing Time');

  const done = computeTimeDilationIntuitiveSummary({
    drillMode: 'BLIND_INTERVAL',
    isRunning: false,
    runPhase: 'IDLE',
    targetSec: 30,
    latest: { targetSec: 30, objectiveSec: 26.5, ratio: 1.13, meanCoherence: 78 },
    avgRatio: 1.1,
    modeTrialsCount: 2,
    calmCount: 1,
    baseCount: 1,
    calmMeanRatio: 1.14,
    baseMeanRatio: 1.01,
    liveCoherence: 80
  });
  assert.equal(done.tierLabel, 'Time Stretched');
  assert.equal(done.lastGuessDisplay, '26.5 sec real');
  assert.equal(done.compareDisplay, '+13% wider');
});

test('buildTimeDilationIntuitiveCoaching flags active breath guide during blind timing', () => {
  const c = buildTimeDilationIntuitiveCoaching({
    drillMode: 'BLIND_INTERVAL',
    runPhase: 'IDLE',
    targetSec: 30,
    pacerActive: true,
    signalNoisy: false,
    latest: null
  });
  assert.equal(c.tone, 'amber');
  assert.match(c.text, /Pause/i);
  assert.equal(/\p{Extended_Pictographic}/u.test(c.text), false);
});
