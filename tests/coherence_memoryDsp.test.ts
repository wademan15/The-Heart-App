import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateRollingWindow,
  buildResonanceProfileFromMemory,
  buildTrendPlotCache,
  computeArchiveHighlights,
  computeCadenceSplitWithRatio,
  computeGuardedPersonalZScores,
  evaluateLoggingGuard,
  parseAndMergeCoherenceImport,
  reconcileResonanceGuidance,
  resolveActivePacedCadence,
  type LiveTelemetrySample
} from '../services/coherence_memoryDsp.ts';
import {
  computeCircadianBaselines,
  computeOptimalResonance,
  type CoherenceSessionRecord
} from '../services/coherenceMemory.ts';
import {
  clearPersonalResonanceProfile,
  getPersonalResonanceProfile,
  savePersonalResonanceProfile,
  type PersonalResonanceProfile
} from '../services/resonanceProfileStore.ts';

function makeRecord(overrides: Partial<CoherenceSessionRecord> & { id: string }): CoherenceSessionRecord {
  return {
    timestamp: Date.now(),
    circadianBucket: 'MORNING',
    bpm: 62,
    rmssd: 65,
    coherenceScore: 76,
    syntropyIndex: 72,
    breathCadenceBpm: 5.5,
    sourceMetricType: 'SPECTRAL',
    ...overrides
  };
}

test('evaluateLoggingGuard enforces strict real-hardware-only and SQI persistence gates', () => {
  // Simulation active must ALWAYS block persistence & profile sync even if isConnected=true
  const sim = evaluateLoggingGuard({
    isConnected: true,
    isSimulating: true,
    bpm: 64,
    epochRejected: false,
    artifactRate: 0,
    isFeedStale: false,
    captureSettled: false,
    bufferCount: 15
  });
  assert.equal(sim.isHardwareLive, false);
  assert.equal(sim.canSampleRolling, false);
  assert.equal(sim.canPersistSnapshot, false);
  assert.equal(sim.canSyncResonanceProfile, false);
  assert.equal(sim.reason, 'SIMULATION_ACTIVE');

  // Disconnected hardware must ALWAYS block even if bpm > 0
  const offline = evaluateLoggingGuard({
    isConnected: false,
    isSimulating: false,
    bpm: 68,
    epochRejected: false,
    artifactRate: 0,
    isFeedStale: false,
    captureSettled: false,
    bufferCount: 10
  });
  assert.equal(offline.isHardwareLive, false);
  assert.equal(offline.canPersistSnapshot, false);
  assert.equal(offline.canSyncResonanceProfile, false);
  assert.equal(offline.reason, 'SENSOR_OFFLINE');

  // SQI epoch rejection blocks sampling, snapshots, and RF profile sync
  const rej = evaluateLoggingGuard({
    isConnected: true,
    isSimulating: false,
    bpm: 62,
    epochRejected: true,
    artifactRate: 0.05,
    isFeedStale: false,
    captureSettled: false,
    bufferCount: 10
  });
  assert.equal(rej.signalNoisy, true);
  assert.equal(rej.canSampleRolling, false);
  assert.equal(rej.canPersistSnapshot, false);
  assert.equal(rej.canSyncResonanceProfile, false);
  assert.equal(rej.reason, 'SQI_REJECTED');

  // Artifact rate boundary: 0.20 allowed, 0.21 rejected
  const borderOk = evaluateLoggingGuard({
    isConnected: true,
    isSimulating: false,
    bpm: 62,
    epochRejected: false,
    artifactRate: 0.20,
    isFeedStale: false,
    captureSettled: false,
    bufferCount: 10
  });
  assert.equal(borderOk.signalNoisy, false);
  assert.equal(borderOk.canPersistSnapshot, true);

  const borderFail = evaluateLoggingGuard({
    isConnected: true,
    isSimulating: false,
    bpm: 62,
    epochRejected: false,
    artifactRate: 0.21,
    isFeedStale: false,
    captureSettled: false,
    bufferCount: 10
  });
  assert.equal(borderFail.signalNoisy, true);
  assert.equal(borderFail.canPersistSnapshot, false);
  assert.equal(borderFail.reason, 'SQI_REJECTED');

  // Stale feed blocks snapshots
  const stale = evaluateLoggingGuard({
    isConnected: true,
    isSimulating: false,
    bpm: 62,
    epochRejected: false,
    artifactRate: 0,
    isFeedStale: true,
    captureSettled: false,
    bufferCount: 5
  });
  assert.equal(stale.canPersistSnapshot, false);
  assert.equal(stale.reason, 'FEED_STALE');

  // Settled warmup state when bufferCount < 3
  const warmup = evaluateLoggingGuard({
    isConnected: true,
    isSimulating: false,
    bpm: 60,
    epochRejected: false,
    artifactRate: 0,
    isFeedStale: false,
    captureSettled: true,
    bufferCount: 2
  });
  assert.equal(warmup.settledReady, false);
  assert.equal(warmup.reason, 'WARMING_UP');
  assert.equal(warmup.canSampleRolling, true);
});

test('resolveActivePacedCadence handles docked bridge, non-docked pacer, and spontaneous filtering', () => {
  // Docked bridge running wins
  assert.equal(
    resolveActivePacedCadence({
      dockedBreathPresent: true,
      dockedBreathRunning: true,
      dockedBreathRateBpm: 5.54,
      isPacerRunning: false,
      currentCadenceBpm: 6.0
    }),
    5.5
  );

  // Spontaneous rate (> 8.5 BPM) returns null
  assert.equal(
    resolveActivePacedCadence({
      dockedBreathPresent: true,
      dockedBreathRunning: true,
      dockedBreathRateBpm: 13.5,
      isPacerRunning: true,
      currentCadenceBpm: 14.0
    }),
    null
  );

  // Non-docked pacer running works even when docked bridge is mounted & idle
  assert.equal(
    resolveActivePacedCadence({
      dockedBreathPresent: true,
      dockedBreathRunning: false,
      dockedBreathRateBpm: 6.0,
      isPacerRunning: true,
      currentCadenceBpm: 5.0
    }),
    5.0
  );

  // Both stopped returns null
  assert.equal(
    resolveActivePacedCadence({
      dockedBreathPresent: true,
      dockedBreathRunning: false,
      dockedBreathRateBpm: 6.0,
      isPacerRunning: false,
      currentCadenceBpm: 6.0
    }),
    null
  );
});

test('aggregateRollingWindow computes settled averages, majority-paced cadence, and staleness', () => {
  const now = 1_000_000;
  const fallback: LiveTelemetrySample = {
    bpm: 64,
    rmssd: 50,
    coherenceScore: 60,
    syntropyIndex: 55,
    cadenceBpm: null,
    ts: now
  };

  const samples: LiveTelemetrySample[] = [
    // Expired sample (> 20s old) must be ignored
    { bpm: 120, rmssd: 10, coherenceScore: 5, syntropyIndex: 5, cadenceBpm: 8.0, ts: now - 35_000 },
    { bpm: 60, rmssd: 70, coherenceScore: 80, syntropyIndex: 75, cadenceBpm: 5.5, ts: now - 3_000 },
    { bpm: 62, rmssd: 74, coherenceScore: 84, syntropyIndex: 77, cadenceBpm: 5.5, ts: now - 2_000 },
    { bpm: 64, rmssd: 72, coherenceScore: 82, syntropyIndex: 76, cadenceBpm: null, ts: now - 1_000 }
  ];

  const agg = aggregateRollingWindow(samples, fallback, true, now);
  assert.equal(agg.usedSettled, true);
  assert.equal(agg.stale, false);
  assert.equal(agg.sampleCount, 3);
  assert.equal(Math.round(agg.sample.bpm), 62);
  assert.equal(Math.round(agg.sample.coherenceScore), 82);
  // 2 of 3 samples were paced at 5.5 -> majority-paced = 5.5
  assert.equal(agg.sample.cadenceBpm, 5.5);

  // If only 1 of 3 samples is paced -> unpaced (null)
  const mostlyUnpaced: LiveTelemetrySample[] = [
    { bpm: 60, rmssd: 70, coherenceScore: 80, syntropyIndex: 75, cadenceBpm: 5.5, ts: now - 3_000 },
    { bpm: 62, rmssd: 74, coherenceScore: 84, syntropyIndex: 77, cadenceBpm: null, ts: now - 2_000 },
    { bpm: 64, rmssd: 72, coherenceScore: 82, syntropyIndex: 76, cadenceBpm: null, ts: now - 1_000 }
  ];
  const unpacedAgg = aggregateRollingWindow(mostlyUnpaced, fallback, true, now);
  assert.equal(unpacedAgg.sample.cadenceBpm, null);

  // Stale newest sample (> 5s old) flags stale=true
  const oldSamples: LiveTelemetrySample[] = [
    { bpm: 60, rmssd: 70, coherenceScore: 80, syntropyIndex: 75, cadenceBpm: 5.5, ts: now - 9_000 },
    { bpm: 62, rmssd: 74, coherenceScore: 84, syntropyIndex: 77, cadenceBpm: 5.5, ts: now - 8_000 },
    { bpm: 64, rmssd: 72, coherenceScore: 82, syntropyIndex: 76, cadenceBpm: 5.5, ts: now - 7_000 }
  ];
  const staleAgg = aggregateRollingWindow(oldSamples, fallback, true, now);
  assert.equal(staleAgg.stale, true);
});

test('computeGuardedPersonalZScores prevents bogus offline/simulated z-scores', () => {
  const records: CoherenceSessionRecord[] = [
    makeRecord({ id: 'a', coherenceScore: 70, rmssd: 60 }),
    makeRecord({ id: 'b', coherenceScore: 80, rmssd: 72 }),
    makeRecord({ id: 'c', coherenceScore: 75, rmssd: 66 })
  ];
  const stats = computeCircadianBaselines(records).MORNING;

  // Offline zero telemetry must NOT emit -7.00 sigma
  const offlineZ = computeGuardedPersonalZScores(
    { coherenceScore: 0, rmssd: 0 },
    stats,
    { isHardwareLive: false, signalNoisy: false, canSampleRolling: false }
  );
  assert.equal(offlineZ.coherenceZ, null);
  assert.equal(offlineZ.rmssdZ, null);

  // Noisy epoch must suppress Z-score
  const noisyZ = computeGuardedPersonalZScores(
    { coherenceScore: 90, rmssd: 85 },
    stats,
    { isHardwareLive: true, signalNoisy: true, canSampleRolling: false }
  );
  assert.equal(noisyZ.coherenceZ, null);

  // Clean live hardware computes accurate Z-score
  const liveZ = computeGuardedPersonalZScores(
    { coherenceScore: 85, rmssd: 80 },
    stats,
    { isHardwareLive: true, signalNoisy: false, canSampleRolling: true }
  );
  assert.ok(liveZ.coherenceZ !== null && liveZ.coherenceZ > 1.0, `got ${liveZ.coherenceZ}`);
  assert.ok(liveZ.rmssdZ !== null && liveZ.rmssdZ > 0.5, `got ${liveZ.rmssdZ}`);
});

test('reconcileResonanceGuidance integrates warmup, resonanceProfileStore, and Empirical-Bayes cleanly', () => {
  // 1. Warmup with no records and no profile -> verifiedCadenceBpm is null (no fake "Learned 6.0")
  const emptyRec = computeOptimalResonance([], 'MORNING');
  const warmup = reconcileResonanceGuidance(emptyRec, null, []);
  assert.equal(warmup.source, 'WARMUP_DEFAULT');
  assert.equal(warmup.verifiedCadenceBpm, null);
  assert.equal(warmup.actionCadenceBpm, 6.0);
  assert.equal(warmup.pacedNeeded, 3);
  assert.equal(warmup.canOfferProfileSync, false);

  // 2. Warmup with synced Mayer Wave profile -> uses calibrated profile & exhaleRatio
  const mayerProfile: PersonalResonanceProfile = {
    rateBpm: 5.5,
    exhaleRatio: 0.58,
    source: 'MAYER',
    timestamp: Date.now(),
    steps: []
  };
  const synced = reconcileResonanceGuidance(emptyRec, mayerProfile, []);
  assert.equal(synced.source, 'CALIBRATED_PROFILE');
  assert.equal(synced.verifiedCadenceBpm, 5.5);
  assert.equal(synced.actionCadenceBpm, 5.5);
  assert.equal(synced.profileSourceLabel, 'Mayer Wave');
  const expectedSplit = computeCadenceSplitWithRatio(5.5, 0.58);
  assert.equal(synced.inhaleSec, expectedSplit.inhaleSec);
  assert.equal(synced.exhaleSec, expectedSplit.exhaleSec);

  // 3. Learned Empirical-Bayes optimum with >= 3 paced runs
  const now = Date.now();
  const learnedRecords: CoherenceSessionRecord[] = [
    makeRecord({ id: 'p1', timestamp: now - 1000, breathCadenceBpm: 5.0, coherenceScore: 88, syntropyIndex: 85 }),
    makeRecord({ id: 'p2', timestamp: now - 2000, breathCadenceBpm: 5.0, coherenceScore: 86, syntropyIndex: 82 }),
    makeRecord({ id: 'p3', timestamp: now - 3000, breathCadenceBpm: 5.0, coherenceScore: 90, syntropyIndex: 84 }),
    makeRecord({ id: 'p4', timestamp: now - 4000, breathCadenceBpm: 6.5, coherenceScore: 55, syntropyIndex: 52 })
  ];
  const learnedOpt = computeOptimalResonance(learnedRecords, 'MORNING');
  const reconciled = reconcileResonanceGuidance(learnedOpt, mayerProfile, learnedRecords);
  assert.equal(reconciled.source, 'LEARNED');
  assert.equal(reconciled.verifiedCadenceBpm, 5.0);
  assert.equal(reconciled.profileAgreementDeltaBpm, 0.5);
  assert.equal(reconciled.canOfferProfileSync, true);

  // Round-trip publish to resonanceProfileStore
  clearPersonalResonanceProfile();
  const payload = buildResonanceProfileFromMemory(learnedOpt, now);
  assert.notEqual(payload, null);
  const stored = savePersonalResonanceProfile(payload!);
  assert.notEqual(stored, null);
  assert.equal(getPersonalResonanceProfile()?.rateBpm, 5.0);
  assert.equal(getPersonalResonanceProfile()?.steps.length, 2);
  clearPersonalResonanceProfile();
});

test('parseAndMergeCoherenceImport validates, sanitizes, deduplicates, and caps archive imports', () => {
  const existing: CoherenceSessionRecord[] = [
    makeRecord({ id: 'keep-1', timestamp: 1700000100000, coherenceScore: 70 })
  ];

  // Malformed JSON
  const bad = parseAndMergeCoherenceImport('{not valid json', existing);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'PARSE_ERROR');

  // Empty valid set
  const empty = parseAndMergeCoherenceImport(JSON.stringify({ records: [{ timestamp: -1 }] }), existing);
  assert.equal(empty.ok, false);
  assert.equal(empty.error, 'EMPTY');

  // Mixed valid/clamped/spontaneous/duplicate payload
  const payload = JSON.stringify({
    version: 2,
    records: [
      {
        id: 'keep-1',
        timestamp: 1700000100000,
        bpm: 64,
        rmssd: 60,
        coherenceScore: 77,
        syntropyIndex: 70,
        breathCadenceBpm: 5.5
      },
      {
        id: 'new-spont',
        timestamp: 1700000200000,
        bpm: 400, // clamps to 220
        rmssd: 999, // clamps to 350
        coherenceScore: 150, // clamps to 100
        syntropyIndex: -20, // clamps to 0
        breathCadenceBpm: 14.2, // spontaneous -> null
        tag: 'Rest',
        note: '  calm evening  '
      },
      // No coherence was measured: nothing to import, and nothing to fill in
      { id: 'no-score', timestamp: 1700000300000, bpm: 60, rmssd: 40 }
    ]
  });

  const merged = parseAndMergeCoherenceImport(payload, existing, 200);
  assert.equal(merged.ok, true);
  assert.equal(merged.importedCount, 2);
  assert.equal(merged.merged.length, 2);
  // Newest first
  assert.equal(merged.merged[0].id, 'new-spont');
  assert.equal(merged.merged[0].bpm, 220);
  assert.equal(merged.merged[0].rmssd, 350);
  assert.equal(merged.merged[0].coherenceScore, 100);
  assert.equal(merged.merged[0].syntropyIndex, 0);
  assert.equal(merged.merged[0].breathCadenceBpm, null);
  assert.equal(merged.merged[0].note, 'calm evening');
});

test('buildTrendPlotCache and computeArchiveHighlights precompute clean geometry and coverage', () => {
  const series: CoherenceSessionRecord[] = [
    makeRecord({ id: '1', timestamp: 1700000000000, circadianBucket: 'MORNING', coherenceScore: 60, rmssd: 50, syntropyIndex: 55, breathCadenceBpm: 6.0 }),
    makeRecord({ id: '2', timestamp: 1700003600000, circadianBucket: 'AFTERNOON', coherenceScore: 84, rmssd: 92, syntropyIndex: 80, breathCadenceBpm: null }),
    makeRecord({ id: '3', timestamp: 1700007200000, circadianBucket: 'EVENING', coherenceScore: 72, rmssd: 68, syntropyIndex: 70, breathCadenceBpm: 5.5 })
  ];

  const cache = buildTrendPlotCache(series);
  assert.equal(cache.count, 3);
  assert.equal(cache.xNorm[0], 0);
  assert.equal(cache.xNorm[1], 0.5);
  assert.equal(cache.xNorm[2], 1);
  assert.equal(cache.seriesMaxRmssd, 92);
  assert.deepEqual(cache.labelIndices, [0, 1, 2]);

  const hi = computeArchiveHighlights(series);
  assert.equal(hi.totalRuns, 3);
  assert.equal(hi.pacedRuns, 2);
  assert.equal(hi.coveredWindows, 3);
  assert.equal(hi.bestCoherence, 84);
  assert.equal(hi.bestRmssd, 92);
});

test('a session that does not measure the order score is judged by its coherence alone', () => {
  const at = (id: string, breathCadenceBpm: number, coherenceScore: number, syntropyIndex: number) =>
    makeRecord({ id, timestamp: Date.now() - 1000, breathCadenceBpm, coherenceScore, syntropyIndex });
  const best = computeOptimalResonance([
    at('a', 5.0, 90, 0),
    at('b', 5.0, 90, 0),
    at('c', 6.5, 70, 70),
    at('d', 6.5, 70, 70)
  ]).recommendedCadenceBpm;
  assert.equal(best, 5.0);
});
