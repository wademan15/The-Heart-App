import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_CARDIAC_PHASE_BIN_N,
  MIN_PEARSON_N,
  buildTrajectoryCache,
  classifyCardiacPhase,
  classifyDilationDirection,
  computeDilationMetrics,
  computePearsonR,
  computeSessionInsights,
  computeTrialPhysiologySummary,
  evaluateTimeDilationPersistenceGuard,
  evaluateTimeDilationSignalState,
  formatTrialsCsv,
  parseStoredTrials,
  summarizeCardiacPhaseTrials
} from '../services/time_dilationDsp.ts';
import type {
  TimeDilationTrial,
  CardiacPhaseTrial
} from '../services/time_dilationDsp.ts';

test('computeDilationMetrics computes exact unity, expansion, compression, symmetry, and rejects invalid input', () => {
  const unity = computeDilationMetrics(30, 30000);
  assert.notEqual(unity, null);
  assert.equal(unity!.objectiveSec, 30);
  assert.equal(unity!.ratio, 1);
  assert.equal(unity!.psiDeg, 0);
  assert.equal(unity!.errorSec, 0);
  assert.equal(unity!.direction, 'ALIGNED');

  // 30s goal felt complete in 20s real -> ratio = 1.5x, psi = +acos(2/3) deg = +48.2 deg
  const exp = computeDilationMetrics(30, 20000);
  assert.notEqual(exp, null);
  assert.equal(exp!.ratio, 1.5);
  assert.ok(Math.abs(exp!.psiDeg - 48.2) <= 0.1, `expected +48.2 deg, got ${exp!.psiDeg}`);
  assert.equal(exp!.errorSec, -10);
  assert.equal(exp!.direction, 'EXPANSION');

  // 30s goal took 45s real -> ratio = 0.667x, psi = -acos(2/3) deg = -48.2 deg (exact sign symmetry)
  const comp = computeDilationMetrics(30, 45000);
  assert.notEqual(comp, null);
  assert.ok(Math.abs(comp!.ratio - 0.667) <= 0.002);
  assert.equal(comp!.psiDeg, -exp!.psiDeg);
  assert.equal(comp!.errorSec, 15);
  assert.equal(comp!.direction, 'COMPRESSION');

  assert.equal(classifyDilationDirection(1.04), 'EXPANSION');
  assert.equal(classifyDilationDirection(0.96), 'COMPRESSION');
  assert.equal(classifyDilationDirection(1.0), 'ALIGNED');

  assert.equal(computeDilationMetrics(0, 10000), null);
  assert.equal(computeDilationMetrics(30, 0), null);
  assert.equal(computeDilationMetrics(30, -500), null);
  assert.equal(computeDilationMetrics(NaN, 15000), null);
});

test('computePearsonR enforces minimum sample count, handles edge cases, and matches exact linear r', () => {
  assert.equal(computePearsonR([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]), null);
  assert.equal(
    computePearsonR([10, 20, 30, 40, 50, 60], [5, 10, 15, 20, 25, 30]),
    1
  );
  assert.equal(
    computePearsonR([10, 20, 30, 40, 50, 60], [30, 25, 20, 15, 10, 5]),
    -1
  );
  // Zero variance returns null
  assert.equal(
    computePearsonR([50, 50, 50, 50, 50, 50], [1, 2, 3, 4, 5, 6]),
    null
  );
  // Non-finite input returns null
  assert.equal(
    computePearsonR([1, 2, 3, 4, 5, NaN], [1, 2, 3, 4, 5, 6]),
    null
  );
  assert.equal(MIN_PEARSON_N, 6);
});

test('classifyCardiacPhase resolves R+180..320 ms systole window and rejects stale R-peak timestamps', () => {
  const beatAt = 1_700_000_000_000;
  // 60 bpm => ibiMs = 1000 ms
  const sysMid = classifyCardiacPhase(beatAt + 240, beatAt, 60);
  assert.deepEqual(sysMid, { phase: 'SYSTOLE', ibiMs: 1000, rOffsetMs: 240 });

  assert.equal(classifyCardiacPhase(beatAt + 180, beatAt, 60)?.phase, 'SYSTOLE');
  assert.equal(classifyCardiacPhase(beatAt + 320, beatAt, 60)?.phase, 'SYSTOLE');
  assert.equal(classifyCardiacPhase(beatAt + 179, beatAt, 60)?.phase, 'DIASTOLE');
  assert.equal(classifyCardiacPhase(beatAt + 321, beatAt, 60)?.phase, 'DIASTOLE');
  assert.equal(classifyCardiacPhase(beatAt + 750, beatAt, 60)?.phase, 'DIASTOLE');

  // Stale beat (> 2.2 * IBI and > 2200 ms) must return null rather than wrapping via modulo
  assert.equal(classifyCardiacPhase(beatAt + 9240, beatAt, 60), null);
  assert.equal(classifyCardiacPhase(beatAt + 200, 0, 60), null);
  assert.equal(classifyCardiacPhase(beatAt + 200, beatAt, 15), null);
  assert.equal(classifyCardiacPhase(beatAt + 200, beatAt, 260), null);
});

test('summarizeCardiacPhaseTrials requires >= 8 trials per bin before computing delta power', () => {
  const makeTrial = (id: number, phase: 'SYSTOLE' | 'DIASTOLE', ratio: number): CardiacPhaseTrial => ({
    id,
    phase,
    elapsedMs: Math.round(1000 / ratio),
    ibiMs: 900,
    rOffsetMs: phase === 'SYSTOLE' ? 240 : 600,
    ratio
  });

  const underpowered: CardiacPhaseTrial[] = [
    ...Array.from({ length: MIN_CARDIAC_PHASE_BIN_N - 1 }, (_, i) => makeTrial(i, 'SYSTOLE', 1.1)),
    ...Array.from({ length: MIN_CARDIAC_PHASE_BIN_N }, (_, i) => makeTrial(100 + i, 'DIASTOLE', 0.95))
  ];
  const s1 = summarizeCardiacPhaseTrials(underpowered);
  assert.equal(s1.hasDeltaPower, false);
  assert.equal(s1.deltaRatio, null);

  const powered: CardiacPhaseTrial[] = [...underpowered, makeTrial(999, 'SYSTOLE', 1.1)];
  const s2 = summarizeCardiacPhaseTrials(powered);
  assert.equal(s2.hasDeltaPower, true);
  assert.ok(s2.deltaRatio !== null && Math.abs(s2.deltaRatio - 0.15) < 1e-6);
});

test('computeSessionInsights stratifies strictly by drillMode and excludes sqiDegraded trials from physiology stats', () => {
  const mk = (
    id: number,
    mode: 'BLIND_INTERVAL' | 'ANALOG_ABSORPTION',
    coherence: number,
    psiDeg: number,
    ratio: number,
    sqiDegraded = false
  ): TimeDilationTrial => ({
    id,
    mode,
    targetSec: mode === 'BLIND_INTERVAL' ? 30 : 10,
    objectiveSec: +( (mode === 'BLIND_INTERVAL' ? 30 : 10) / ratio ).toFixed(2),
    ratio,
    psiDeg,
    meanCoherence: coherence,
    meanPurity: 55,
    timestamp: 1_700_000_000_000 + id * 1000,
    sqiDegraded
  });

  const trials: TimeDilationTrial[] = [
    mk(1, 'BLIND_INTERVAL', 80, 25, 1.10),
    mk(2, 'BLIND_INTERVAL', 75, 20, 1.06),
    mk(3, 'BLIND_INTERVAL', 70, 15, 1.04),
    mk(4, 'BLIND_INTERVAL', 40, -10, 0.98),
    mk(5, 'BLIND_INTERVAL', 35, -15, 0.96),
    mk(6, 'BLIND_INTERVAL', 30, -20, 0.94),
    // Corrupted SQI outlier that would wreck correlation if not excluded
    mk(7, 'BLIND_INTERVAL', 95, -55, 0.57, true),
    // Separate mode that must never be pooled into BLIND_INTERVAL
    mk(8, 'ANALOG_ABSORPTION', 90, 50, 1.55)
  ];

  const blind = computeSessionInsights(trials, 'BLIND_INTERVAL');
  assert.equal(blind.modeTrials.length, 7);
  assert.equal(blind.cleanPhysioCount, 6);
  assert.equal(blind.calmCount, 3);
  assert.equal(blind.baseCount, 3);
  assert.ok(blind.calmMeanPsi !== null && Math.abs(blind.calmMeanPsi - 20) < 1e-6);
  assert.ok(blind.baseMeanPsi !== null && Math.abs(blind.baseMeanPsi - -15) < 1e-6);
  assert.ok(blind.deltaPsi !== null && Math.abs(blind.deltaPsi - 35) < 1e-6);
  assert.ok(blind.cohPsiR !== null && blind.cohPsiR > 0.98, `expected clean r > 0.98, got ${blind.cohPsiR}`);

  const analog = computeSessionInsights(trials, 'ANALOG_ABSORPTION');
  assert.equal(analog.modeTrials.length, 1);
  assert.equal(analog.avgPsi, 50);
  assert.equal(analog.cohPsiR, null);
});

test('computeTrialPhysiologySummary flags sqiDegraded above 20% noisy ticks', () => {
  const clean = computeTrialPhysiologySummary([70, 80], [60, 70], 10, 2);
  assert.equal(clean.sqiDegraded, false);
  assert.equal(clean.meanCoherence, 75);
  assert.equal(clean.meanPurity, 65);
  assert.equal(clean.hasPhysiology, true);

  const noisy = computeTrialPhysiologySummary([70], [], 10, 3);
  assert.equal(noisy.sqiDegraded, true);
  assert.equal(noisy.meanPurity, 0);
});

test('evaluateTimeDilationSignalState handles stale/disconnected, explicit warmup, SQI noise, and live telemetry', () => {
  const now = 1_700_000_020_000;

  // Stale/disconnected returns nulls instead of misleading zeros
  const stale = evaluateTimeDilationSignalState({
    nowMs: now,
    bpm: 64,
    lastBeatTime: now - 12000,
    coherenceScore: 0,
    freshSinceMs: 0,
    isConnected: false,
    isSimulating: false
  });
  assert.equal(stale.isSignalFresh, false);
  assert.equal(stale.effectiveConnected, false);
  assert.equal(stale.liveCoherence, null);
  assert.equal(stale.livePurity, null);
  assert.equal(stale.liveIbiMs, null);

  // Explicit warmup when fresh beats arrive with coherenceScore === 0
  const warming = evaluateTimeDilationSignalState({
    nowMs: now,
    bpm: 60,
    lastBeatTime: now - 500,
    coherenceScore: 0,
    freshSinceMs: now - 4000,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(warming.isSignalFresh, true);
  assert.equal(warming.isWarmingUp, true);
  assert.equal(warming.warmupLeftSec, 11);
  assert.equal(warming.liveCoherence, null);
  assert.equal(warming.liveIbiMs, 1000);

  // Active clean hardware stream
  const live = evaluateTimeDilationSignalState({
    nowMs: now,
    bpm: 60,
    lastBeatTime: now - 400,
    coherenceScore: 76.4,
    freshSinceMs: now - 25000,
    isConnected: true,
    isSimulating: false,
    bentovHasData: true,
    bentovPurity: 64
  });
  assert.equal(live.effectiveConnected, true);
  assert.equal(live.isWarmingUp, false);
  assert.equal(live.signalNoisy, false);
  assert.equal(live.liveCoherence, 76);
  assert.equal(live.livePurity, 64);

  // High artifact rate or epochRejected triggers SQI guard
  const noisyArtifact = evaluateTimeDilationSignalState({
    nowMs: now,
    bpm: 60,
    lastBeatTime: now - 400,
    coherenceScore: 76,
    freshSinceMs: now - 25000,
    artifactRate: 0.26,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(noisyArtifact.signalNoisy, true);
  assert.equal(noisyArtifact.artifactPct, 26);

  const noisyEpoch = evaluateTimeDilationSignalState({
    nowMs: now,
    bpm: 60,
    lastBeatTime: now - 400,
    coherenceScore: 76,
    freshSinceMs: now - 25000,
    epochRejected: true,
    artifactRate: 0.05,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(noisyEpoch.signalNoisy, true);

  // Simulator forces effectiveConnected = false
  const sim = evaluateTimeDilationSignalState({
    nowMs: now,
    bpm: 65,
    lastBeatTime: now - 300,
    coherenceScore: 82,
    freshSinceMs: now - 25000,
    isConnected: true,
    isSimulating: true
  });
  assert.equal(sim.effectiveConnected, false);
});

test('evaluateTimeDilationPersistenceGuard strictly blocks simulation, disconnect, stale signal, and noisy SQI', () => {
  assert.deepEqual(
    evaluateTimeDilationPersistenceGuard({
      isSimulating: true,
      isConnected: true,
      isSignalFresh: true,
      sqiDegraded: false
    }),
    { allowed: false, reason: 'SIMULATING' }
  );

  assert.deepEqual(
    evaluateTimeDilationPersistenceGuard({
      isSimulating: false,
      isConnected: false,
      isSignalFresh: true,
      sqiDegraded: false
    }),
    { allowed: false, reason: 'DISCONNECTED' }
  );

  assert.deepEqual(
    evaluateTimeDilationPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      isSignalFresh: false,
      sqiDegraded: false
    }),
    { allowed: false, reason: 'STALE_SIGNAL' }
  );

  assert.deepEqual(
    evaluateTimeDilationPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      isSignalFresh: true,
      sqiDegraded: true
    }),
    { allowed: false, reason: 'NOISY_SQI' }
  );

  assert.deepEqual(
    evaluateTimeDilationPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      isSignalFresh: true,
      sqiDegraded: false
    }),
    { allowed: true, reason: 'OK' }
  );
});

test('buildTrajectoryCache, parseStoredTrials, and formatTrialsCsv preserve order and sanitize corrupt inputs', () => {
  const newestFirst: TimeDilationTrial[] = [
    {
      id: 3,
      mode: 'BLIND_INTERVAL',
      targetSec: 30,
      objectiveSec: 25,
      ratio: 1.2,
      psiDeg: 33.6,
      meanCoherence: 78,
      meanPurity: 60,
      timestamp: 1_700_000_030_000,
      sqiDegraded: false,
      pacedBreathing: false,
      respBpm: 6.0
    },
    {
      id: 2,
      mode: 'BLIND_INTERVAL',
      targetSec: 30,
      objectiveSec: 36,
      ratio: 0.833,
      psiDeg: -33.6,
      meanCoherence: 42,
      meanPurity: 35,
      timestamp: 1_700_000_020_000,
      sqiDegraded: true,
      pacedBreathing: true
    },
    {
      id: 1,
      mode: 'BLIND_INTERVAL',
      targetSec: 30,
      objectiveSec: 30,
      ratio: 1.0,
      psiDeg: 0,
      meanCoherence: 65,
      meanPurity: 50,
      timestamp: 1_700_000_010_000
    }
  ];

  // Chronological oldest -> newest order
  const cache = buildTrajectoryCache(newestFirst, 20);
  assert.equal(cache.count, 3);
  assert.equal(cache.psiDegs[0], 0);
  assert.ok(Math.abs(cache.psiDegs[1] - -33.6) < 0.05);
  assert.ok(Math.abs(cache.psiDegs[2] - 33.6) < 0.05);
  assert.equal(cache.sqiFlags[1], 1);
  assert.equal(cache.sqiFlags[2], 0);
  assert.ok(cache.maxPsi >= 34 && cache.minPsi <= -34);

  const emptyCache = buildTrajectoryCache([]);
  assert.equal(emptyCache.count, 0);

  // parseStoredTrials rejects malformed entries while keeping valid ones
  const rawJson = JSON.stringify([
    newestFirst[0],
    { id: 'bad', mode: 'BLIND_INTERVAL' },
    { id: 9, mode: 'INVALID_MODE', targetSec: 30, objectiveSec: 25, ratio: 1.2, psiDeg: 33 },
    { id: 10, mode: 'BLIND_INTERVAL', targetSec: 30, objectiveSec: 0, ratio: Infinity, psiDeg: 0 }
  ]);
  const parsed = parseStoredTrials(rawJson);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 3);
  assert.equal(parsed[0].respBpm, 6.0);
  assert.deepEqual(parseStoredTrials('{corrupt'), []);
  assert.deepEqual(parseStoredTrials(null), []);

  // CSV format is chronological (trial 1 first) and includes SQI & pacer columns
  const csv = formatTrialsCsv(newestFirst);
  const lines = csv.split('\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[0].includes('sqi_degraded,paced_breathing,resp_bpm'));
  assert.ok(lines[1].startsWith('1,'));
  assert.ok(lines[2].includes(',1,1,'));
  assert.ok(lines[3].endsWith(',0,0,6.0'));
});
