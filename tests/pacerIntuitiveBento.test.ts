import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPacerIntuitiveCoachingLine,
  computePacerCalmSyncSummary
} from '../components/modules/pacer/pacerIntuitiveCanvas.ts';

test('computePacerCalmSyncSummary handles live, noisy, offline, and sweet-spot states', () => {
  assert.equal(
    computePacerCalmSyncSummary({
      hasLiveBio: true,
      signalNoisy: true,
      coherenceScore: 70,
      liveOscAmpBpm: 12,
      isOscWarmupReady: true,
      targetBpm: 6.0,
      inSweetSpot: true,
      isAnyRunning: true
    }).calmSyncPct,
    null
  );

  const synced = computePacerCalmSyncSummary({
    hasLiveBio: true,
    signalNoisy: false,
    coherenceScore: 74,
    liveOscAmpBpm: 13.4,
    isOscWarmupReady: true,
    targetBpm: 6.0,
    inSweetSpot: true,
    isAnyRunning: true
  });
  assert.equal(synced.statusLabel, 'Synced');
  assert.equal(synced.calmSyncPct, 74);
  assert.equal(synced.swingLabel, '13.4 bpm heart swing');

  const offline = computePacerCalmSyncSummary({
    hasLiveBio: false,
    signalNoisy: false,
    coherenceScore: 0,
    liveOscAmpBpm: 0,
    isOscWarmupReady: false,
    targetBpm: 5.5,
    inSweetSpot: true,
    isAnyRunning: false
  });
  assert.equal(offline.calmSyncPct, null);
  assert.equal(offline.statusLabel, 'In Sweet Spot');
});

test('buildPacerIntuitiveCoachingLine produces plain English across all 4 studio modes', () => {
  const base = {
    studioMode: 'STANDARD' as const,
    isAnyRunning: true,
    signalNoisy: false,
    hasLiveBio: true,
    calmSyncPct: 72,
    targetBpm: 6.0,
    inSweetSpot: true,
    completedBreaths: 8
  };

  const synced = buildPacerIntuitiveCoachingLine(base);
  assert.equal(synced.tone, 'teal');
  assert.match(synced.text, /72%/);
  assert.doesNotMatch(synced.text, /Osc\+|RF|Phi|Cardiotachometer|Baroreflex|PSD|Hz|RMSSD/i);

  assert.equal(buildPacerIntuitiveCoachingLine({ ...base, signalNoisy: true }).tone, 'amber');
  assert.match(buildPacerIntuitiveCoachingLine({ ...base, studioMode: 'CADUCEUS' }).text, /tapering breath/i);
  assert.match(buildPacerIntuitiveCoachingLine({ ...base, studioMode: 'RETENTION' }).text, /breath-hold/i);
  assert.match(buildPacerIntuitiveCoachingLine({ ...base, studioMode: 'COMPOSER' }).text, /custom breathing/i);
});
