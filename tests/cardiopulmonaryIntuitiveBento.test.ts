import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCardiopulmonaryIntuitiveCoachingLine,
  computeBreathHeartSyncSummary
} from '../components/modules/cardiopulmonary/cardiopulmonaryIntuitiveCanvas.ts';

test('computeBreathHeartSyncSummary gates noisy, offline, and warmup streams cleanly', () => {
  assert.equal(
    computeBreathHeartSyncSummary({
      cpc: 72,
      stability: 80,
      phaseDeg: 10,
      locked: true,
      isWarmingUp: false,
      signalNoisy: true,
      rrFresh: true,
      beatsPerBreath: 6
    }).syncPct,
    null
  );

  assert.equal(
    computeBreathHeartSyncSummary({
      cpc: 72,
      stability: 80,
      phaseDeg: 10,
      locked: true,
      isWarmingUp: true,
      signalNoisy: false,
      rrFresh: true,
      beatsPerBreath: 6
    }).statusLabel,
    'Warming Up'
  );

  const synced = computeBreathHeartSyncSummary({
    cpc: 76,
    stability: 82,
    phaseDeg: 12,
    locked: true,
    isWarmingUp: false,
    signalNoisy: false,
    rrFresh: true,
    beatsPerBreath: 7
  });
  assert.equal(synced.statusLabel, 'In Step');
  assert.equal(synced.syncPct, 76);
  assert.equal(synced.steadinessPct, 82);
  assert.equal(synced.timingCue, 'Rising & slowing together');
  assert.equal(synced.beatsPerBreathLabel, '~7 heartbeats per breath');
});

test('buildCardiopulmonaryIntuitiveCoachingLine produces plain English without jargon', () => {
  const synced = computeBreathHeartSyncSummary({
    cpc: 78,
    stability: 85,
    phaseDeg: 8,
    locked: true,
    isWarmingUp: false,
    signalNoisy: false,
    rrFresh: true,
    beatsPerBreath: 6
  });

  const line = buildCardiopulmonaryIntuitiveCoachingLine({
    rrFresh: true,
    signalNoisy: false,
    isWarmingUp: false,
    warmupSec: 40,
    summary: synced,
    lockThreshold: 65,
    pacerRunning: true
  });

  assert.equal(line.tone, 'teal');
  assert.match(line.text, /In Step/i);
  assert.doesNotMatch(line.text, /ARX|CPC|MSC|Dornhorst|Galletly|Baselli|HFC\/LFC/i);

  assert.equal(
    buildCardiopulmonaryIntuitiveCoachingLine({
      rrFresh: true,
      signalNoisy: true,
      isWarmingUp: false,
      warmupSec: 40,
      summary: synced,
      lockThreshold: 65,
      pacerRunning: true
    }).tone,
    'amber'
  );
});
