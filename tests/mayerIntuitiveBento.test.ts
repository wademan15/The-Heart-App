import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMayerIntuitiveCoachingLine,
  computeWaveLockProgress
} from '../components/modules/mayer/mayerIntuitiveCanvas.ts';

test('computeWaveLockProgress gates missing, noisy, stale, and warmup states cleanly', () => {
  const base = {
    hasData: true,
    signalNoisy: false,
    isStale: false,
    isWarmingUp: false,
    warmupPct: 100,
    lockScore: 72,
    locked: true,
    swingBpm: 14.5
  };

  assert.equal(computeWaveLockProgress({ ...base, hasData: false }).syncPct, null);
  assert.equal(computeWaveLockProgress({ ...base, signalNoisy: true }).syncPct, null);
  assert.equal(computeWaveLockProgress({ ...base, isStale: true }).syncPct, null);
  assert.equal(computeWaveLockProgress({ ...base, isWarmingUp: true, warmupPct: 45 }).statusLabel, 'Warming Up');
  assert.equal(computeWaveLockProgress({ ...base, isWarmingUp: true }).syncPct, null);

  const locked = computeWaveLockProgress(base);
  assert.equal(locked.syncPct, 72);
  assert.equal(locked.statusLabel, 'Locked In');
  assert.equal(locked.swingTierLabel, 'Steady wave');

  const building = computeWaveLockProgress({ ...base, locked: false, lockScore: 46 });
  assert.equal(building.statusLabel, 'Building Wave');
});

test('buildMayerIntuitiveCoachingLine produces plain English guidance without jargon', () => {
  const base = {
    hasData: true,
    signalNoisy: false,
    isStale: false,
    finderActive: false,
    finderStepIdx: 0,
    finderTotalSteps: 3,
    finderStepRate: 6.0,
    finderIsScoring: false,
    finderLiveSwing: 12.2,
    isWarmingUp: false,
    warmupLeftSec: 0,
    locked: true,
    lockScore: 74,
    phaseDeg: 10,
    blindFlightActive: false,
    unassistedStreakSec: 0,
    isGuidedActive: true,
    targetPaceBpm: 6.0
  };

  assert.equal(buildMayerIntuitiveCoachingLine({ ...base, hasData: false }).tone, 'neutral');
  assert.equal(buildMayerIntuitiveCoachingLine({ ...base, signalNoisy: true }).tone, 'amber');
  assert.equal(buildMayerIntuitiveCoachingLine({ ...base, isWarmingUp: true, warmupLeftSec: 18 }).tone, 'sky');
  assert.match(buildMayerIntuitiveCoachingLine(base).text, /10-second calm wave/i);
  assert.doesNotMatch(buildMayerIntuitiveCoachingLine(base).text, /baroreflex|Welch|PSD|Hz|FWHM/i);
  assert.match(
    buildMayerIntuitiveCoachingLine({ ...base, finderActive: true, finderIsScoring: true }).text,
    /scoring your heart wave/i
  );
});
