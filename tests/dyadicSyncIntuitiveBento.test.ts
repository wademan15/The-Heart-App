import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTwoHeartSyncIntuitiveCoaching,
  computeTwoHeartSyncIntuitiveSummary
} from '../components/modules/dyadicSync/dyadicSyncIntuitiveCanvas.ts';

test('computeTwoHeartSyncIntuitiveSummary caps anti-phase score and reflects deep sync cleanly', () => {
  const deep = computeTwoHeartSyncIntuitiveSummary({
    isLiveReady: true,
    signalNoisy: false,
    isStale: false,
    overlapSec: 48,
    warmupPct: 100,
    warmupRemainingSec: 0,
    plv: 0.88,
    crossCoherence: 84,
    antiPhase: false,
    leadLagSec: 0.2,
    state: 'DEEP_SYNC',
    youBpm: 64,
    partnerBpm: 66,
    curDeepStreakSec: 134,
    bestDeepStreakSec: 250,
    isRealHardwareDyad: true,
    partnerSource: 'BLE_HRM_B'
  });
  assert.equal(deep.togetherSyncPct, 86);
  assert.equal(deep.tierLabel, 'Hearts in Step');
  assert.equal(deep.leadDisplay, 'Right Together');
  assert.equal(deep.ratesDisplay, '64 & 66 bpm');
  assert.match(deep.ratesSub, /02:14/);

  const opposite = computeTwoHeartSyncIntuitiveSummary({
    isLiveReady: true,
    signalNoisy: false,
    isStale: false,
    overlapSec: 48,
    warmupPct: 100,
    warmupRemainingSec: 0,
    plv: 0.91,
    crossCoherence: 88,
    antiPhase: true,
    leadLagSec: 1.5,
    state: 'ANTI_PHASE',
    youBpm: 64,
    partnerBpm: 68,
    curDeepStreakSec: 0,
    bestDeepStreakSec: 0,
    isRealHardwareDyad: false,
    partnerSource: 'SIM_COUPLED'
  });
  assert.ok((opposite.togetherSyncPct ?? 100) <= 48);
  assert.equal(opposite.tierLabel, 'Mirror Opposite');
  assert.equal(opposite.leadDisplay, 'Opposite Turns');
});

test('buildTwoHeartSyncIntuitiveCoaching normalizes turn-taking anti-phase in conversation', () => {
  const c = buildTwoHeartSyncIntuitiveCoaching({
    readinessStatus: 'READY',
    warmupRemainingSec: 0,
    signalNoisy: false,
    state: 'ANTI_PHASE',
    antiPhase: true,
    bleStatus: 'IDLE',
    partnerSource: 'SIM_COUPLED',
    dyadicContext: 'CONVERSATION'
  });
  assert.equal(c.tone, 'amber');
  assert.match(c.text, /normal|speaking/i);
  assert.equal(/\p{Extended_Pictographic}/u.test(c.text), false);
});

test('two hearts in step on one breathing guide hear that the guide is moving them', () => {
  const ready = {
    readinessStatus: 'READY',
    warmupRemainingSec: 0,
    signalNoisy: false,
    state: 'DEEP_SYNC',
    antiPhase: false,
    bleStatus: 'CONNECTED',
    partnerSource: 'BLE_HRM_B',
    dyadicContext: 'CO_BREATHING'
  } as const;
  assert.match(buildTwoHeartSyncIntuitiveCoaching({ ...ready, byGuide: true }).text, /guide is moving both hearts/);
  assert.doesNotMatch(buildTwoHeartSyncIntuitiveCoaching(ready).text, /guide is moving/);
});
