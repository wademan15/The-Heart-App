import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompassIntuitiveCoachingLine,
  computeCalmVsDriveBalance
} from '../components/modules/compass/compassIntuitiveCanvas.ts';

test('computeCalmVsDriveBalance gates offline/stale streams and computes calm vs drive percentages', () => {
  assert.equal(
    computeCalmVsDriveBalance({
      viewMode: 'BERNTSON',
      berntsonReady: true,
      paraAxis: 70,
      sympAxis: 30,
      hasRawSignal: false,
      smoothBpm: 62,
      smoothRmssd: 50,
      hrSplit: 75,
      rmssdSplit: 32,
      isStale: false
    }),
    null
  );

  assert.equal(
    computeCalmVsDriveBalance({
      viewMode: 'BERNTSON',
      berntsonReady: true,
      paraAxis: 70,
      sympAxis: 30,
      hasRawSignal: true,
      smoothBpm: 62,
      smoothRmssd: 50,
      hrSplit: 75,
      rmssdSplit: 32,
      isStale: true
    }),
    null
  );

  const calm = computeCalmVsDriveBalance({
    viewMode: 'BERNTSON',
    berntsonReady: true,
    paraAxis: 75,
    sympAxis: 25,
    hasRawSignal: true,
    smoothBpm: 60,
    smoothRmssd: 55,
    hrSplit: 75,
    rmssdSplit: 32,
    isStale: false
  });
  assert.ok(calm && calm.calmPct === 75 && calm.drivePct === 25 && calm.summaryLabel === 'Calm Leading');

  const drive = computeCalmVsDriveBalance({
    viewMode: 'BERNTSON',
    berntsonReady: true,
    paraAxis: 20,
    sympAxis: 80,
    hasRawSignal: true,
    smoothBpm: 92,
    smoothRmssd: 18,
    hrSplit: 75,
    rmssdSplit: 32,
    isStale: false
  });
  assert.ok(drive && drive.drivePct === 80 && drive.summaryLabel === 'Drive Leading');
});

test('buildCompassIntuitiveCoachingLine emits plain guidance across states without jargon', () => {
  const base = {
    isDisconnected: false,
    signalNoisy: false,
    isStale: false,
    captureSamples: null,
    captureTotalSec: 60,
    viewMode: 'BERNTSON' as const,
    berntsonReady: true,
    isWarmingUpClassic: false,
    warmupLeftSec: 0,
    bivState: 'RECIPROCAL_VAGAL' as const,
    classicState: 'VENTRAL' as const,
    coactivationAlert: false
  };

  assert.equal(buildCompassIntuitiveCoachingLine({ ...base, signalNoisy: true }).tone, 'amber');
  assert.equal(buildCompassIntuitiveCoachingLine({ ...base, isStale: true }).tone, 'neutral');
  assert.equal(buildCompassIntuitiveCoachingLine(base).tone, 'teal');
  assert.match(buildCompassIntuitiveCoachingLine({ ...base, bivState: 'RECIPROCAL_SYMPATHETIC' }).text, /longer exhales/i);
  assert.match(buildCompassIntuitiveCoachingLine({ ...base, captureSamples: 12 }).text, /12 of 60 seconds/);
});
