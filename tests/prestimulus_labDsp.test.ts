import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAT_RETENTION_MS,
  EPOCH_TIMES,
  ORACLE_WARMUP_BEATS,
  WARMUP_CLEAN_BEATS,
  appendOracleScore,
  buildLabTrial,
  computeEpochCurvesBundle,
  countCleanCardiacPhaseGroups,
  evaluatePreStimulusPersistenceGuard,
  evaluatePreStimulusSqi,
  evaluateStatisticalWarmup,
  filterPersistableSessions,
  ingestRrPacket,
  isSessionPersistable,
  isSessionPoolable,
  type LabSession,
  type LabTrial
} from '../services/prestimulus_labDsp.ts';
import type { BeatSample } from '../services/prestimulusStats.ts';

function makeBeatTimeline(
  startMs: number,
  segments: { count: number; rrMs: number; valid?: boolean }[]
): BeatSample[] {
  const out: BeatSample[] = [];
  let t = startMs;
  for (const seg of segments) {
    for (let i = 0; i < seg.count; i++) {
      t += seg.rrMs;
      out.push({ t, rr: seg.rrMs, valid: seg.valid ?? true });
    }
  }
  return out;
}

test('ingestRrPacket handles growing buffers, rolling ring shifts, constant RR, ectopic filtering, and empty/shrink resets', () => {
  // 1. Growing buffer
  const r1 = ingestRrPacket({
    prevRr: [800, 810, 820],
    currRr: [800, 810, 820, 830, 840],
    existingBeats: [{ t: 1000, rr: 820, valid: true }],
    nowMs: 2670,
    elapsedSinceLastPacketMs: 1670,
    lastBeatTimeChanged: true
  });
  assert.equal(r1.reset, false);
  assert.equal(r1.addedCount, 2);
  assert.equal(r1.firstAddedIndex, 3);
  assert.equal(r1.beats.length, 3);
  assert.equal(r1.beats[2].t, 2670);
  assert.equal(r1.beats[1].t, 2670 - 840);
  assert.equal(r1.cleanBeats, 3);

  // 2. Rolling fixed-capacity window shifted by 2 beats + ectopic spike (>20% jump)
  const prev = [800, 805, 810, 815, 820, 825, 830, 835];
  const next = [810, 815, 820, 825, 830, 835, 1300, 840];
  const r2 = ingestRrPacket({
    prevRr: prev,
    currRr: next,
    existingBeats: [{ t: 5000, rr: 835, valid: true }],
    nowMs: 7140,
    elapsedSinceLastPacketMs: 2140,
    lastBeatTimeChanged: true
  });
  assert.equal(r2.addedCount, 2);
  assert.equal(r2.beats[1].rr, 1300);
  assert.equal(r2.beats[1].valid, false); // >20% jump from 835 rejected
  assert.equal(r2.beats[2].rr, 840);
  assert.equal(r2.beats[2].valid, true); // compared against last valid 835 -> accepted
  assert.equal(r2.cleanBeats, 2);

  // 3. Constant-RR stream advances cleanly when lastBeatTimeChanged is true
  const flat = Array.from({ length: 10 }, () => 900);
  const rFlat = ingestRrPacket({
    prevRr: flat,
    currRr: flat,
    existingBeats: [{ t: 10000, rr: 900, valid: true }],
    nowMs: 11800,
    elapsedSinceLastPacketMs: 1800,
    lastBeatTimeChanged: true
  });
  assert.equal(rFlat.addedCount, 2);
  assert.equal(rFlat.reset, false);

  // 4. Duplicate snapshot with unchanged lastBeatTime adds 0
  const rDup = ingestRrPacket({
    prevRr: flat,
    currRr: flat,
    existingBeats: rFlat.beats,
    nowMs: 11850,
    elapsedSinceLastPacketMs: 50,
    lastBeatTimeChanged: false
  });
  assert.equal(rDup.addedCount, 0);
  assert.equal(rDup.beats.length, rFlat.beats.length);

  // 5. Empty buffer resets completely
  const rEmpty = ingestRrPacket({
    prevRr: flat,
    currRr: [],
    existingBeats: rFlat.beats,
    nowMs: 12000,
    elapsedSinceLastPacketMs: 150,
    lastBeatTimeChanged: false
  });
  assert.equal(rEmpty.reset, true);
  assert.equal(rEmpty.beats.length, 0);
  assert.equal(rEmpty.cleanBeats, 0);

  // 6. Shorter buffer (reconnect) triggers reset
  const rShrink = ingestRrPacket({
    prevRr: flat,
    currRr: [820, 830],
    existingBeats: rFlat.beats,
    nowMs: 13000,
    elapsedSinceLastPacketMs: 1000,
    lastBeatTimeChanged: true
  });
  assert.equal(rShrink.reset, true);
  assert.equal(rShrink.beats.length, 0);

  // 7. Old beats beyond retention window are pruned
  const rPrune = ingestRrPacket({
    prevRr: [800],
    currRr: [800, 810],
    existingBeats: [{ t: 1000, rr: 800, valid: true }],
    nowMs: 1000 + BEAT_RETENTION_MS + 5000,
    elapsedSinceLastPacketMs: 810,
    lastBeatTimeChanged: true
  });
  assert.equal(rPrune.beats.length, 1);
  assert.equal(rPrune.beats[0].rr, 810);
});

test('evaluatePreStimulusSqi enforces freshness, artifact > 20%, epochRejected, and beat warmup gates', () => {
  const noSig = evaluatePreStimulusSqi({
    bpm: 0,
    rrLength: 0,
    lastBeatTimeMs: 0,
    nowMs: 10000,
    cleanBeats: 0
  });
  assert.equal(noSig.status, 'NO_SIGNAL');
  assert.equal(noSig.canStartProtocol, false);

  const stale = evaluatePreStimulusSqi({
    bpm: 64,
    rrLength: 12,
    lastBeatTimeMs: 1000,
    nowMs: 10500,
    cleanBeats: 10
  });
  assert.equal(stale.status, 'STALE');
  assert.equal(stale.isSignalFresh, false);
  assert.equal(stale.canStartProtocol, false);

  const noisyRate = evaluatePreStimulusSqi({
    bpm: 64,
    rrLength: 12,
    lastBeatTimeMs: 10000,
    nowMs: 10500,
    cleanBeats: 10,
    artifactRate: 0.25
  });
  assert.equal(noisyRate.status, 'NOISY_SQI');
  assert.equal(noisyRate.signalNoisy, true);
  assert.equal(noisyRate.canStartProtocol, false);

  const noisyEpoch = evaluatePreStimulusSqi({
    bpm: 64,
    rrLength: 12,
    lastBeatTimeMs: 10000,
    nowMs: 10500,
    cleanBeats: 10,
    epochRejected: true,
    artifactRate: 0.05
  });
  assert.equal(noisyEpoch.status, 'NOISY_SQI');
  assert.equal(noisyEpoch.canStartProtocol, false);

  const warming = evaluatePreStimulusSqi({
    bpm: 64,
    rrLength: 3,
    lastBeatTimeMs: 10000,
    nowMs: 10500,
    cleanBeats: WARMUP_CLEAN_BEATS - 1,
    artifactRate: 0.2 // exact 20% boundary is NOT > 0.20
  });
  assert.equal(warming.status, 'WARMING_UP');
  assert.equal(warming.signalNoisy, false);
  assert.equal(warming.canStartProtocol, false);

  const ready = evaluatePreStimulusSqi({
    bpm: 64,
    rrLength: 12,
    lastBeatTimeMs: 10000,
    nowMs: 10500,
    cleanBeats: WARMUP_CLEAN_BEATS,
    artifactRate: 0.1
  });
  assert.equal(ready.status, 'READY');
  assert.equal(ready.canStartProtocol, true);
});

test('Real-hardware-only persistence guards strictly block simulator, disconnected, and tainted sessions', () => {
  assert.deepEqual(
    evaluatePreStimulusPersistenceGuard({
      isSimulating: true,
      isConnected: true,
      hasLiveSignal: true
    }),
    { allowed: false, origin: 'SIMULATOR', reason: 'SIMULATING' }
  );

  assert.deepEqual(
    evaluatePreStimulusPersistenceGuard({
      isSimulating: false,
      isConnected: false,
      hasLiveSignal: true
    }),
    { allowed: false, origin: 'UNVERIFIED', reason: 'DISCONNECTED' }
  );

  assert.deepEqual(
    evaluatePreStimulusPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: false
    }),
    { allowed: false, origin: 'UNVERIFIED', reason: 'NO_SIGNAL' }
  );

  assert.deepEqual(
    evaluatePreStimulusPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: true
    }),
    { allowed: true, origin: 'HARDWARE', reason: 'NONE' }
  );

  const hwTrial: LabTrial = {
    trialIndex: 1,
    stimulusType: 'CALM',
    baselineHr: 60,
    preHrDelta: 0.2,
    postHrDelta: -0.3,
    baselineCoverage: 1,
    preCoverage: 1,
    excluded: false,
    epoch: EPOCH_TIMES.map(() => 0),
    cooldownSec: 4,
    origin: 'HARDWARE',
    timestamp: 1000
  };

  const simSession: LabSession = {
    id: 'sim-1',
    startedAt: 1000,
    plannedTrials: 10,
    baselineSec: 8,
    sealed: true,
    completed: true,
    simulated: true,
    origin: 'SIMULATOR',
    persisted: false,
    trials: [{ ...hwTrial, origin: 'SIMULATOR' }]
  };

  const taintedSession: LabSession = {
    id: 'taint-1',
    startedAt: 2000,
    plannedTrials: 10,
    baselineSec: 8,
    sealed: true,
    completed: true,
    origin: 'HARDWARE',
    persisted: true,
    trials: [hwTrial, { ...hwTrial, trialIndex: 2, origin: 'SIMULATOR' }]
  };

  const partialHwSession: LabSession = {
    id: 'hw-partial',
    startedAt: 3000,
    plannedTrials: 10,
    baselineSec: 8,
    sealed: true,
    completed: false,
    origin: 'HARDWARE',
    persisted: true,
    trials: [hwTrial]
  };

  const completeHwSession: LabSession = {
    id: 'hw-complete',
    startedAt: 4000,
    plannedTrials: 10,
    baselineSec: 8,
    sealed: true,
    completed: true,
    origin: 'HARDWARE',
    persisted: true,
    trials: [hwTrial]
  };

  assert.equal(isSessionPersistable(simSession), false);
  assert.equal(isSessionPersistable(taintedSession), false);
  assert.equal(isSessionPersistable(partialHwSession), true);
  assert.equal(isSessionPersistable(completeHwSession), true);

  const filtered = filterPersistableSessions([
    simSession,
    taintedSession,
    partialHwSession,
    completeHwSession
  ]);
  assert.deepEqual(
    filtered.map(s => s.id),
    ['hw-partial', 'hw-complete']
  );

  // Only completed real-hardware sessions may enter pooled human stats
  assert.equal(isSessionPoolable(simSession), false);
  assert.equal(isSessionPoolable(partialHwSession), false);
  assert.equal(isSessionPoolable(completeHwSession), true);
});

test('buildLabTrial computes accurate pre-stimulus delta, SQI/coverage exclusions, and gated cardiac phase', () => {
  // Baseline [0..8000 ms] at 1000 ms RR (60 bpm), Anticipation [8000..13000 ms] at 750 ms RR (80 bpm),
  // Stimulus [13000..16000 ms] at 1000 ms RR (60 bpm). Reveal at 13000 ms.
  const beats = makeBeatTimeline(0, [
    { count: 8, rrMs: 1000 }, // 1000..8000 ms -> 60 bpm
    { count: 7, rrMs: 750 }, // 8750..13250 ms -> 80 bpm (covers anticipation + reveal)
    { count: 4, rrMs: 1000 } // 14250..17250 ms -> 60 bpm
  ]);

  // Last clean beat <= 13000 ms is at t=12500 ms -> rOffsetMs = 500 ms -> DIASTOLE
  // Let's also test SYSTOLE by placing reveal at 12750 ms (rOffsetMs = 250 ms in [180..320])
  const cleanTrial = buildLabTrial({
    trialIndex: 1,
    stimulusType: 'AROUSING',
    beats,
    revealAtMs: 12750,
    baselineSec: 6,
    cooldownSec: 4.5,
    pupilSamples: [10, 12, 13, 15],
    sqiDegradedDuringTrial: false,
    cardiacPhaseGating: true,
    canTagCardiacPhase: true,
    origin: 'HARDWARE',
    timestampMs: 99999
  });

  assert.equal(cleanTrial.excluded, false);
  assert.equal(cleanTrial.cardiacPhase, 'SYSTOLE');
  assert.equal(cleanTrial.rOffsetMs, 250);
  assert.ok(cleanTrial.baselineHr >= 59 && cleanTrial.baselineHr <= 66);
  assert.ok(cleanTrial.preHrDelta > 10, `Expected strong positive preHrDelta, got ${cleanTrial.preHrDelta}`);
  assert.equal(cleanTrial.pupilSlope, 5);
  assert.equal(cleanTrial.epoch.length, EPOCH_TIMES.length);

  // SQI degradation excludes the trial even with 100% beat coverage
  const sqiExcluded = buildLabTrial({
    trialIndex: 2,
    stimulusType: 'CALM',
    beats,
    revealAtMs: 12750,
    baselineSec: 6,
    cooldownSec: 4.5,
    pupilSamples: [],
    sqiDegradedDuringTrial: true,
    cardiacPhaseGating: true,
    canTagCardiacPhase: false, // BLE HRS without PMD ECG -> must NOT tag cardiac phase
    origin: 'HARDWARE',
    timestampMs: 100000
  });
  assert.equal(sqiExcluded.excluded, true);
  assert.equal(sqiExcluded.sqiFlagged, true);
  assert.match(sqiExcluded.excludeReason ?? '', /SQI/);
  assert.equal(sqiExcluded.cardiacPhase, undefined);
  assert.equal(sqiExcluded.rOffsetMs, undefined);

  // Missing beats cause coverage exclusion
  const lowCov = buildLabTrial({
    trialIndex: 3,
    stimulusType: 'CALM',
    beats: [],
    revealAtMs: 12750,
    baselineSec: 6,
    cooldownSec: 4.0,
    pupilSamples: [],
    sqiDegradedDuringTrial: false,
    cardiacPhaseGating: false,
    canTagCardiacPhase: false,
    origin: 'HARDWARE',
    timestampMs: 100001
  });
  assert.equal(lowCov.excluded, true);
  assert.match(lowCov.excludeReason ?? '', /baseline/i);
});

test('computeEpochCurvesBundle, evaluateStatisticalWarmup, and countCleanCardiacPhaseGroups enforce statistical warmup gates', () => {
  const makeTrial = (
    idx: number,
    stimulusType: 'CALM' | 'AROUSING',
    delta: number,
    cardiacPhase?: 'SYSTOLE' | 'DIASTOLE',
    excluded = false
  ): LabTrial => ({
    trialIndex: idx,
    stimulusType,
    baselineHr: 65,
    preHrDelta: delta,
    postHrDelta: 0,
    baselineCoverage: 1,
    preCoverage: 1,
    excluded,
    epoch: EPOCH_TIMES.map(tau => (tau >= -5 && tau <= 0 ? delta : 0)),
    cooldownSec: 4,
    cardiacPhase,
    origin: 'HARDWARE',
    timestamp: 1000 + idx
  });

  // Statistical warmup gates
  assert.equal(evaluateStatisticalWarmup(1, 5).stage, 'INSUFFICIENT_GROUPS');
  assert.equal(evaluateStatisticalWarmup(1, 5).canCompareGroups, false);
  assert.equal(evaluateStatisticalWarmup(1, 5).inferentialReady, false);

  // 8 Arousing + 3 Calm = 11 total, but Calm < 5 -> MUST remain PRELIMINARY!
  const unbalanced = evaluateStatisticalWarmup(8, 3);
  assert.equal(unbalanced.stage, 'PRELIMINARY');
  assert.equal(unbalanced.canCompareGroups, true);
  assert.equal(unbalanced.inferentialReady, false);

  // 5 Arousing + 5 Calm = 10 total -> unlocks PILOT inferential stage
  const pilot = evaluateStatisticalWarmup(5, 5);
  assert.equal(pilot.stage, 'PILOT');
  assert.equal(pilot.inferentialReady, true);

  assert.equal(evaluateStatisticalWarmup(20, 20).stage, 'EXPLORATORY');
  assert.equal(evaluateStatisticalWarmup(55, 50).stage, 'POWERED');

  // Epoch averaging & Y envelope
  const trials = [
    makeTrial(1, 'CALM', -1.0, 'SYSTOLE'),
    makeTrial(2, 'CALM', -3.0, 'SYSTOLE'),
    makeTrial(3, 'AROUSING', 2.0, 'SYSTOLE'),
    makeTrial(4, 'AROUSING', 4.0, 'SYSTOLE'),
    makeTrial(5, 'AROUSING', 9.0, 'DIASTOLE', true) // excluded
  ];
  const bundle = computeEpochCurvesBundle(trials.filter(t => !t.excluded));
  assert.equal(bundle.nCalm, 2);
  assert.equal(bundle.nArousing, 2);
  const idxZero = EPOCH_TIMES.indexOf(0);
  assert.equal(bundle.calm.mean[idxZero], -2.0);
  assert.equal(bundle.calm.se[idxZero], 1.0);
  assert.equal(bundle.arousing.mean[idxZero], 3.0);
  assert.equal(bundle.arousing.se[idxZero], 1.0);
  assert.equal(bundle.maxAbs, 4.0);

  // Cardiac phase group check: 4 clean Systole + 0 clean Diastole MUST NOT be ready!
  const phaseCheck1 = countCleanCardiacPhaseGroups(trials);
  assert.equal(phaseCheck1.systoleCount, 4);
  assert.equal(phaseCheck1.diastoleCount, 0);
  assert.equal(phaseCheck1.ready, false);

  // Adding 2 clean Diastole unlocks surrogate test
  const phaseCheck2 = countCleanCardiacPhaseGroups([
    ...trials,
    makeTrial(6, 'CALM', 0.5, 'DIASTOLE'),
    makeTrial(7, 'AROUSING', 1.5, 'DIASTOLE')
  ]);
  assert.equal(phaseCheck2.diastoleCount, 2);
  assert.equal(phaseCheck2.ready, true);
});

test('appendOracleScore gates out noisy SQI and ectopic beats and enforces 10-beat skill warmup', () => {
  let history: { oracle: number; naive: number }[] = [];

  // Ignored when SQI is noisy
  const noisy = appendOracleScore({
    history,
    predictedMs: 805,
    actualMs: 800,
    naiveMs: 820,
    beatValid: true,
    signalNoisy: true
  });
  assert.equal(noisy.history.length, 0);
  assert.equal(noisy.summary.skill, null);

  // Ignored when beat is ectopic
  const ectopic = appendOracleScore({
    history,
    predictedMs: 805,
    actualMs: 800,
    naiveMs: 820,
    beatValid: false,
    signalNoisy: false
  });
  assert.equal(ectopic.history.length, 0);

  // Feed 9 clean beats -> still warming up (skill === null)
  for (let i = 0; i < ORACLE_WARMUP_BEATS - 1; i++) {
    const res = appendOracleScore({
      history,
      predictedMs: 805,
      actualMs: 800,
      naiveMs: 820,
      beatValid: true,
      signalNoisy: false
    });
    history = res.history;
    assert.equal(res.summary.warmupReady, false);
    assert.equal(res.summary.skill, null);
  }

  // 10th clean beat unlocks skill = 1 - (5 / 20) = +0.75
  const tenth = appendOracleScore({
    history,
    predictedMs: 805,
    actualMs: 800,
    naiveMs: 820,
    beatValid: true,
    signalNoisy: false
  });
  assert.equal(tenth.summary.warmupReady, true);
  assert.equal(tenth.summary.n, ORACLE_WARMUP_BEATS);
  assert.ok(tenth.summary.skill !== null && Math.abs(tenth.summary.skill - 0.75) < 1e-9);
});
