import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_ZEROPOINT_RECORDS,
  ZP_LOCK_ENTER,
  ZP_LOCK_EXIT,
  ZP_SIGNAL_STALE_MS,
  ZP_WARMUP_BEATS,
  appendStillnessHistory,
  buildEcgDiastoleTrace,
  computeDiastoleDutyPct,
  evaluateZeroPointState,
  isInBentovRestBand,
  mergeZeroPointRecord,
  resolveZeroPointProvenance,
  summarizeStillnessHistory,
  type ZeroPointHistoryPoint,
  type ZeroPointMetricsLike
} from '../services/zeropointDsp.ts';

function activeMetrics(overrides: Partial<ZeroPointMetricsLike> = {}): ZeroPointMetricsLike {
  return {
    status: 'ACTIVE',
    zero_score: 88,
    refraction_index: 12,
    noise_level_mv: 0.012,
    target_floor_mv: 0.008,
    diastole_duration_ms: 340,
    electrical_stillness: 88,
    mechanical_stillness: 96,
    bpm: 62,
    phase: 'MEASURING',
    lastBeatTimestamp: 10000,
    ...overrides
  };
}

test('resolves strict PMD ECG/ACC provenance across RR-only, demo, disconnected, ECG-only, and full PMD modes', () => {
  const now = 50000;

  const rrOnly = resolveZeroPointProvenance({
    pmdEcgActive: false,
    hasAccData: false,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(rrOnly.sourceMode, 'RR_ONLY_UNSUPPORTED');
  assert.equal(rrOnly.canMeasureEcg, false);
  assert.equal(rrOnly.canPersistRecords, false);
  assert.equal(rrOnly.ecgProvenance, 'MODEL');

  const demo = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasAccData: true,
    isConnected: false,
    isSimulating: true,
    isSandbox: false,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(demo.sourceMode, 'DEMO_SIMULATOR');
  assert.equal(demo.canMeasureEcg, true);
  assert.equal(demo.canMeasureAcc, true);
  assert.equal(demo.canPersistRecords, false);
  assert.equal(demo.ecgProvenance, 'MODEL');
  assert.equal(demo.accProvenance, 'MODEL');

  const disconnected = resolveZeroPointProvenance({
    pmdEcgActive: undefined,
    hasActiveEcg: false,
    hasAccData: false,
    isConnected: false,
    isSimulating: false,
    isSandbox: false,
    lastBeatWallMs: 0,
    nowWallMs: now
  });
  assert.equal(disconnected.sourceMode, 'DISCONNECTED');
  assert.equal(disconnected.canPersistRecords, false);

  const unwiredIdle = resolveZeroPointProvenance({
    pmdEcgActive: undefined,
    hasActiveEcg: false,
    hasAccData: false,
    isConnected: undefined,
    isSimulating: undefined,
    isSandbox: false,
    lastBeatWallMs: 0,
    nowWallMs: now
  });
  assert.equal(unwiredIdle.sourceMode, 'DISCONNECTED');
  assert.equal(unwiredIdle.canPersistRecords, false);

  const ecgOnly = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasActiveEcg: true,
    isAccActive: false,
    hasAccData: false,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(ecgOnly.sourceMode, 'LIVE_PMD_ECG_ONLY');
  assert.equal(ecgOnly.canMeasureEcg, true);
  assert.equal(ecgOnly.canMeasureAcc, false);
  assert.equal(ecgOnly.ecgProvenance, 'MEASURED');
  assert.equal(ecgOnly.canPersistRecords, true);

  const fullPmd = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasActiveEcg: true,
    isAccActive: true,
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(fullPmd.sourceMode, 'LIVE_PMD_FULL');
  assert.equal(fullPmd.ecgProvenance, 'MEASURED');
  assert.equal(fullPmd.accProvenance, 'MEASURED');
  assert.equal(fullPmd.canPersistRecords, true);
});

test('enforces SQI gate (>20% artifact rate or epochRejected) and signal staleness pauses streaks & PRs', () => {
  const now = 60000;

  const cleanBoundary = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasActiveEcg: true,
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    epochRejected: false,
    artifactRate: 0.2,
    lastBeatWallMs: now - 1000,
    nowWallMs: now
  });
  assert.equal(cleanBoundary.isSqiGated, false);
  assert.equal(cleanBoundary.canPersistRecords, true);

  const gatedByRate = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasActiveEcg: true,
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    epochRejected: false,
    artifactRate: 0.24,
    lastBeatWallMs: now - 1000,
    nowWallMs: now
  });
  assert.equal(gatedByRate.isSqiGated, true);
  assert.equal(gatedByRate.canPersistRecords, false);

  const evGated = evaluateZeroPointState({
    metrics: activeMetrics({ zero_score: 94, refraction_index: 6 }),
    provenance: gatedByRate,
    manualRefraction: null,
    warmupBeatCount: ZP_WARMUP_BEATS,
    prevLocked: true
  });
  assert.equal(evGated.lockState, 'SQI_GATED');
  assert.equal(evGated.isLocked, false);
  assert.equal(evGated.streakEligible, false);

  const staleProv = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasActiveEcg: true,
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    lastBeatWallMs: now - (ZP_SIGNAL_STALE_MS + 500),
    nowWallMs: now
  });
  assert.equal(staleProv.isStale, true);
  assert.equal(staleProv.canPersistRecords, false);

  const evStale = evaluateZeroPointState({
    metrics: activeMetrics({ zero_score: 92 }),
    provenance: staleProv,
    manualRefraction: null,
    warmupBeatCount: ZP_WARMUP_BEATS,
    prevLocked: true
  });
  assert.equal(evStale.lockState, 'STALE');
  assert.equal(evStale.streakEligible, false);
});

test('enforces warmup beats, hysteresis lock band (82 enter / 76 exit), high BPM gate, and honest ACC-absent readout', () => {
  const now = 40000;
  const fullProv = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasActiveEcg: true,
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    lastBeatWallMs: now - 400,
    nowWallMs: now
  });

  // Warmup state blocks lock & streaks even if instant score is high
  const warming = evaluateZeroPointState({
    metrics: activeMetrics({ zero_score: 95 }),
    provenance: fullProv,
    manualRefraction: null,
    warmupBeatCount: 2,
    prevLocked: false
  });
  assert.equal(warming.lockState, 'WARMUP');
  assert.equal(warming.isWarmingUp, true);
  assert.equal(warming.warmupBeatsRemaining, ZP_WARMUP_BEATS - 2);
  assert.equal(warming.streakEligible, false);

  // Hysteresis: below enter threshold when unlocked -> RIPPLES
  const belowEnter = evaluateZeroPointState({
    metrics: activeMetrics({ zero_score: ZP_LOCK_ENTER - 2, refraction_index: 20 }),
    provenance: fullProv,
    manualRefraction: null,
    warmupBeatCount: ZP_WARMUP_BEATS,
    prevLocked: false
  });
  assert.equal(belowEnter.isLocked, false);
  assert.equal(belowEnter.lockState, 'RIPPLES');

  // Hysteresis: inside [76..81] when already locked -> holds LOCKED
  const holdsLock = evaluateZeroPointState({
    metrics: activeMetrics({ zero_score: ZP_LOCK_EXIT + 2, refraction_index: 22 }),
    provenance: fullProv,
    manualRefraction: null,
    warmupBeatCount: ZP_WARMUP_BEATS,
    prevLocked: true
  });
  assert.equal(holdsLock.isLocked, true);
  assert.equal(holdsLock.lockState, 'LOCKED');
  assert.equal(holdsLock.streakEligible, true);

  // Hysteresis: below 76 when locked -> exits to RIPPLES
  const exitsLock = evaluateZeroPointState({
    metrics: activeMetrics({ zero_score: ZP_LOCK_EXIT - 1, refraction_index: 25 }),
    provenance: fullProv,
    manualRefraction: null,
    warmupBeatCount: ZP_WARMUP_BEATS,
    prevLocked: true
  });
  assert.equal(exitsLock.isLocked, false);
  assert.equal(exitsLock.lockState, 'RIPPLES');

  // High BPM gate (>95 BPM) suppresses lock
  const highBpm = evaluateZeroPointState({
    metrics: activeMetrics({ bpm: 104, zero_score: 90 }),
    provenance: fullProv,
    manualRefraction: null,
    warmupBeatCount: ZP_WARMUP_BEATS,
    prevLocked: true
  });
  assert.equal(highBpm.lockState, 'HIGH_BPM');
  assert.equal(highBpm.streakEligible, false);
  assert.equal(highBpm.limitingChannel, 'HIGH_BPM');

  // Honest ACC-absent handling: mechanicalStillness is null instead of fake 100%
  const ecgOnlyProv = resolveZeroPointProvenance({
    pmdEcgActive: true,
    hasActiveEcg: true,
    hasAccData: false,
    isAccActive: false,
    isConnected: true,
    isSimulating: false,
    isSandbox: false,
    lastBeatWallMs: now - 400,
    nowWallMs: now
  });
  const ecgOnlyEval = evaluateZeroPointState({
    metrics: activeMetrics({ electrical_stillness: 86, mechanical_stillness: 100, zero_score: 86 }),
    provenance: ecgOnlyProv,
    manualRefraction: null,
    warmupBeatCount: ZP_WARMUP_BEATS,
    prevLocked: false
  });
  assert.equal(ecgOnlyEval.mechanicalStillness, null);
  assert.equal(ecgOnlyEval.vacuumScore, 86);
});

test('computes diastolic duty cycle and Bentov rest-point band accurately', () => {
  assert.ok(Math.abs(computeDiastoleDutyPct(350, 60) - 35) < 0.01);
  assert.equal(computeDiastoleDutyPct(0, 60), 0);
  assert.equal(computeDiastoleDutyPct(300, 0), 0);
  assert.equal(isInBentovRestBand(14.0), true);
  assert.equal(isInBentovRestBand(10.9), false);
  assert.equal(isInBentovRestBand(17.1), false);
});

test('mergeZeroPointRecord strictly refuses persistence when allowPersist is false', () => {
  const blocked = mergeZeroPointRecord(
    EMPTY_ZEROPOINT_RECORDS,
    { streakSec: 120, lockedDeltaSec: 1, noiseUv: 8.4, diastoleMs: 440, nowMs: 12345 },
    false
  );
  assert.equal(blocked.changed, false);
  assert.deepEqual(blocked.next, EMPTY_ZEROPOINT_RECORDS);

  const saved = mergeZeroPointRecord(
    EMPTY_ZEROPOINT_RECORDS,
    { streakSec: 45, lockedDeltaSec: 1, noiseUv: 11.2, diastoleMs: 390, nowMs: 20000 },
    true
  );
  assert.equal(saved.changed, true);
  assert.equal(saved.next.bestStreakSec, 45);
  assert.equal(saved.next.totalLockedSec, 1);
  assert.equal(saved.next.lowestNoiseUv, 11.2);
  assert.equal(saved.next.longestDiastoleMs, 390);
});

test('history buffer enforces slot limit and excludes SQI-gated points from clean summary stats', () => {
  let hist: ZeroPointHistoryPoint[] = [];
  for (let i = 0; i < 6; i++) {
    hist = appendStillnessHistory(
      hist,
      {
        t: i * 1000,
        vacuumScore: i === 5 ? 10 : 85,
        electricalStillness: 85,
        mechanicalStillness: 95,
        noiseUv: i === 5 ? 4.0 : 12.0,
        diastoleMs: 360,
        locked: i !== 5,
        sqiGated: i === 5
      },
      4
    );
  }
  assert.equal(hist.length, 4);

  const summary = summarizeStillnessHistory(hist);
  assert.equal(summary.sampleCount, 4);
  assert.equal(summary.validCount, 3);
  assert.equal(summary.meanVacuumScore, 85);
  assert.equal(summary.timeInLockPct, 100);
  assert.equal(summary.minNoiseUv, 12.0);
  assert.equal(summary.maxDiastoleMs, 360);
});

test('buildEcgDiastoleTrace extracts Bazett TP spans from synthetic 130 Hz 60 BPM ECG and handles empty arrays', () => {
  assert.equal(buildEcgDiastoleTrace([], 3.0), null);

  // Synthesize 3.5 seconds of 130 Hz ECG with clean R-peaks every 1.0 s (60 BPM)
  const fs = 130;
  const samples = [];
  for (let i = 0; i < Math.round(3.5 * fs); i++) {
    const tSec = i / fs;
    const phase = tSec % 1.0;
    const rPulse = Math.exp(-Math.pow((phase - 0.15) / 0.014, 2)) * 1.25;
    const tWave = Math.exp(-Math.pow((phase - 0.42) / 0.045, 2)) * 0.25;
    samples.push({ i: tSec * 1000, v: rPulse + tWave });
  }

  const trace = buildEcgDiastoleTrace(samples, 3.0);
  assert.ok(trace !== null);
  assert.ok(trace.mv.length >= 100);
  assert.ok(trace.tpSpans.length >= 2, `expected >=2 TP spans, got ${trace.tpSpans.length}`);
  for (const [startSec, endSec] of trace.tpSpans) {
    const durMs = (endSec - startSec) * 1000;
    // At 60 BPM (1000 ms RR): QT=390 ms + 45 ms = 435 ms to 800 ms -> ~365 ms TP window
    assert.ok(durMs > 300 && durMs < 430, `unexpected TP span duration: ${durMs.toFixed(1)} ms`);
  }
});
