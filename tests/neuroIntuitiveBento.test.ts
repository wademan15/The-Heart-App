import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNeuroIntuitiveCoachingLine,
  computeCalmFocusSyncPct
} from '../components/modules/neuro/neuroIntuitiveCanvas.ts';

test('computeCalmFocusSyncPct gates offline/warming streams and falls back smoothly to reserve', () => {
  assert.equal(
    computeCalmFocusSyncPct({
      flowCoherence: 84,
      cognitiveState: 'FLOW',
      cap: 78,
      calibrating: false,
      isOffline: true
    }),
    null
  );
  assert.equal(
    computeCalmFocusSyncPct({
      flowCoherence: 84,
      cognitiveState: 'FLOW',
      cap: 78,
      calibrating: true,
      isOffline: false
    }),
    null
  );
  assert.equal(
    computeCalmFocusSyncPct({
      flowCoherence: 86,
      cognitiveState: 'FLOW',
      cap: 72,
      calibrating: false,
      isOffline: false
    }),
    86
  );
  assert.equal(
    computeCalmFocusSyncPct({
      flowCoherence: 20,
      cognitiveState: 'CALIBRATING',
      cap: 74,
      calibrating: false,
      isOffline: false
    }),
    74
  );
});

test('buildNeuroIntuitiveCoachingLine gives clear plain-English Brain Battery guidance', () => {
  const base = {
    testPhase: 'idle' as const,
    taskMode: 'STROOP' as const,
    isOffline: false,
    sqiGated: false,
    isStale: false,
    calibrating: false,
    warmupRemainingSec: 0,
    cap: 82,
    reserveGate: 60,
    tier: 'HIGH' as const,
    deltaCap: null,
    baselineAnchor: null,
    personalRfBpm: 5.5
  };

  assert.equal(buildNeuroIntuitiveCoachingLine({ ...base, sqiGated: true }).tone, 'amber');
  assert.equal(buildNeuroIntuitiveCoachingLine({ ...base, tier: 'HIGH' }).tone, 'teal');
  assert.match(buildNeuroIntuitiveCoachingLine({ ...base, cap: 42, tier: 'LOW' }).text, /5\.5\/min/);
  assert.match(buildNeuroIntuitiveCoachingLine({ ...base, testPhase: 'task' }).text, /INK COLOR/);
});
