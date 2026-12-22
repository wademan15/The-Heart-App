import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalmJournalIntuitiveCoaching,
  computeCalmJournalIntuitiveSummary
} from '../components/modules/coherenceMemory/coherenceMemoryIntuitiveCanvas.ts';

test('computeCalmJournalIntuitiveSummary scores live calm, baseline Z match, and sweet-spot confidence', () => {
  const live = computeCalmJournalIntuitiveSummary({
    isHardwareLive: true,
    isSimulating: false,
    signalNoisy: false,
    isFeedStale: false,
    liveBpm: 62,
    effectiveCoherence: 84,
    latestSavedCoherence: 76,
    coherenceZ: 1.0,
    bucketLabel: 'Morning',
    bucketCount: 6,
    bucketMeanCoherence: 72,
    confidence: 'HIGH',
    guidanceSource: 'LEARNED',
    verifiedCadenceBpm: 5.5,
    inhaleSec: 4.4,
    exhaleSec: 6.5,
    pacedCount: 6,
    profileSourceLabel: null,
    totalRuns: 18,
    bestCoherence: 92,
    bestWindowLabel: 'Morning'
  });
  assert.equal(live.settledCalmPct, 84);
  assert.equal(live.dialCaption, 'SETTLED CALM');
  assert.equal(live.tierLabel, 'Calmer Than Usual');
  assert.equal(live.normalMatchPct, 75);
  assert.equal(live.paceConfidencePct, 100);
  assert.equal(live.paceDisplay, '5.5 breaths/min');
  assert.equal(live.journalDisplay, '18 saved');

  const offline = computeCalmJournalIntuitiveSummary({
    isHardwareLive: false,
    isSimulating: false,
    signalNoisy: false,
    isFeedStale: false,
    liveBpm: 0,
    effectiveCoherence: 0,
    latestSavedCoherence: 71,
    coherenceZ: null,
    bucketLabel: 'Evening',
    bucketCount: 0,
    bucketMeanCoherence: 0,
    confidence: 'LOW',
    guidanceSource: 'WARMUP_DEFAULT',
    verifiedCadenceBpm: null,
    inhaleSec: 4.5,
    exhaleSec: 5.5,
    pacedCount: 1,
    profileSourceLabel: null,
    totalRuns: 1,
    bestCoherence: 71,
    bestWindowLabel: null
  });
  assert.equal(offline.settledCalmPct, 71);
  assert.equal(offline.dialCaption, 'LAST SAVED');
  assert.equal(offline.paceDisplay, 'Learning (1/3)');
});

test('buildCalmJournalIntuitiveCoaching keeps guidance plain and emoji-free', () => {
  const c = buildCalmJournalIntuitiveCoaching({
    reason: 'SIMULATION_ACTIVE',
    bucketLabel: 'Morning',
    coherenceZ: null,
    verifiedCadenceBpm: null,
    pacedCount: 0,
    totalRuns: 4,
    bufferCount: 0,
    captureSettled: true,
    rollingWindowSec: 15
  });
  assert.equal(c.tone, 'slate');
  assert.match(c.text, /protected/i);
  assert.equal(/\p{Extended_Pictographic}/u.test(c.text), false);
});
