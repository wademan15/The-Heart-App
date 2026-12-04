import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHA2_MIN_BEATS,
  CORE_MIN_BEATS,
  REGIME_HOLD_MS,
  SIGNAL_STALE_MS,
  WAVE_GRID_POINTS,
  buildTrendSplineCache,
  computeDualWaveProfile,
  computeSettledSnapshotValues,
  createRegimeHysteresisState,
  createSyntropySmoothState,
  evaluateSyntropyPersistenceGuard,
  evaluateSyntropySignalState,
  findNearestTrendPoint,
  formatSnapshotsCsv,
  parseStoredSnapshots,
  resolveBreathPacing,
  resolveMetricProvenance,
  shouldResetSessionBuffers,
  stepRegimeHysteresis,
  stepSyntropySmooth
} from '../services/syntropy_waveDsp.ts';
import type {
  SyntropyHorizonEntry,
  SyntropyRawSample,
  SyntropyTelemetrySample,
  SyntropyTrendPoint
} from '../services/syntropy_waveDsp.ts';

test('stepSyntropySmooth initializes cleanly, applies time-invariant EMA, and resets on CALIBRATING', () => {
  const s0 = createSyntropySmoothState();
  assert.equal(s0.init, false);

  const sample1: SyntropyTelemetrySample = {
    syntropyIndex: 72,
    netNegentropy: 24,
    convergingGain: 68,
    retardedDivergence: 44,
    predictiveMutualInfo: 0.82,
    portaIndex: 54,
    guzikIndex: 47,
    regime: 'SYNTROPIC_ATTRACTOR'
  };

  const s1 = stepSyntropySmooth(s0, sample1, 1000);
  assert.equal(s1.init, true);
  assert.equal(s1.syn, 72);
  assert.equal(s1.net, 24);
  assert.equal(s1.porta, 54);
  assert.equal(s1.guzik, 47);

  // Step 15 seconds later (one time constant tau = 15 s): should move 1 - e^-1 (~63.2%) toward target
  // Note dt is clamped at 10 s per step for pause safety, so test two 7.5 s steps vs one 15 s expectation.
  const sample2: SyntropyTelemetrySample = {
    syntropyIndex: 42,
    netNegentropy: -16,
    convergingGain: 38,
    retardedDivergence: 54,
    predictiveMutualInfo: 0.32,
    portaIndex: 50,
    guzikIndex: 50,
    regime: 'ENTROPIC_DISPERSION'
  };
  const sMid = stepSyntropySmooth(s1, sample2, 1000 + 7500, 15);
  const s2 = stepSyntropySmooth(sMid, sample2, 1000 + 15000, 15);
  const expectedSyn = 72 + (42 - 72) * (1 - Math.exp(-1));
  assert.ok(Math.abs(s2.syn - expectedSyn) < 1e-6, `expected ${expectedSyn}, got ${s2.syn}`);

  // Reset cleanly on CALIBRATING
  const sCal = stepSyntropySmooth(s2, { ...sample2, regime: 'CALIBRATING' }, 20000);
  assert.equal(sCal.init, false);
  assert.equal(sCal.syn, 0);
  assert.equal(sCal.porta, 50);

  // Guard non-finite inputs without poisoning state
  const sNan = stepSyntropySmooth(
    s1,
    {
      syntropyIndex: Number.NaN,
      netNegentropy: Number.POSITIVE_INFINITY,
      convergingGain: -50,
      retardedDivergence: 150,
      predictiveMutualInfo: Number.NaN,
      portaIndex: 0,
      guzikIndex: Number.NaN,
      regime: 'BALANCED'
    },
    2000
  );
  assert.equal(Number.isFinite(sNan.syn), true);
  assert.equal(Number.isFinite(sNan.net), true);
  assert.equal(Number.isFinite(sNan.mi), true);
  assert.equal(Number.isFinite(sNan.porta), true);
});

test('stepRegimeHysteresis requires holdMs confirmation between active regimes and resets on CALIBRATING', () => {
  let r = createRegimeHysteresisState();
  assert.equal(r.stable, 'CALIBRATING');

  // Immediate adoption from CALIBRATING
  r = stepRegimeHysteresis(r, 'BALANCED', 10_000);
  assert.equal(r.stable, 'BALANCED');

  // Candidate starts at 12_000
  r = stepRegimeHysteresis(r, 'SYNTROPIC_ATTRACTOR', 12_000);
  assert.equal(r.stable, 'BALANCED');
  assert.equal(r.candidate, 'SYNTROPIC_ATTRACTOR');

  // Not yet elapsed at +9_999 ms
  r = stepRegimeHysteresis(r, 'SYNTROPIC_ATTRACTOR', 12_000 + REGIME_HOLD_MS - 1);
  assert.equal(r.stable, 'BALANCED');

  // Flicker back resets candidate timer
  r = stepRegimeHysteresis(r, 'BALANCED', 12_000 + REGIME_HOLD_MS);
  assert.equal(r.stable, 'BALANCED');
  assert.equal(r.candidate, 'BALANCED');

  // Full uninterrupted hold commits new regime
  r = stepRegimeHysteresis(r, 'RIGID_LOCK', 30_000);
  r = stepRegimeHysteresis(r, 'RIGID_LOCK', 30_000 + REGIME_HOLD_MS);
  assert.equal(r.stable, 'RIGID_LOCK');

  // CALIBRATING resets immediately
  r = stepRegimeHysteresis(r, 'CALIBRATING', 45_000);
  assert.equal(r.stable, 'CALIBRATING');
});

test('shouldResetSessionBuffers detects empty buffer, calibration drop, and beat-count reset', () => {
  assert.equal(shouldResetSessionBuffers(0, 0, 'CALIBRATING'), false);
  assert.equal(shouldResetSessionBuffers(10, 11, 'CALIBRATING'), false);
  assert.equal(shouldResetSessionBuffers(80, 0, 'CALIBRATING'), true);
  assert.equal(shouldResetSessionBuffers(CORE_MIN_BEATS, 18, 'CALIBRATING'), true);
  assert.equal(shouldResetSessionBuffers(120, 25, 'BALANCED'), true);
  // Minor beat-count jitter (<= 4) does not trigger a destructive reset
  assert.equal(shouldResetSessionBuffers(120, 117, 'BALANCED'), false);
});

test('evaluateSyntropySignalState enforces SQI > 20%, mild DFA caution, freshness, and warmup stages', () => {
  const now = 1_700_000_050_000;

  // Empty/disconnected waiting state
  const waiting = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: 0,
    regime: 'CALIBRATING',
    lastTelemetryAtMs: 0,
    isConnected: false,
    isSimulating: false
  });
  assert.equal(waiting.warmupStage, 'WAITING');
  assert.equal(waiting.isSignalFresh, false);
  assert.equal(waiting.isHardwareLive, false);
  assert.equal(waiting.coreReady, false);

  // Calibrating (< 16 beats) on live hardware
  const cal = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: 8,
    regime: 'CALIBRATING',
    lastTelemetryAtMs: now - 500,
    lastBeatTime: now - 400,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(cal.warmupStage, 'CALIBRATING');
  assert.equal(cal.coreWarmupPct, 50);
  assert.equal(cal.isHardwareLive, true);
  assert.equal(cal.signalNoisy, false);

  // Preliminary (16..399 beats) with mild 10% artifacts -> DFA caution only, NOT hard SQI gate
  const prelim = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: 120,
    regime: 'BALANCED',
    lastTelemetryAtMs: now - 300,
    lastBeatTime: now - 300,
    artifactRate: 0.10,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(prelim.warmupStage, 'PRELIMINARY');
  assert.equal(prelim.coreReady, true);
  assert.equal(prelim.alpha2Ready, false);
  assert.equal(prelim.signalNoisy, false);
  assert.equal(prelim.dfaArtifactCaution, true);

  // Full horizon (>= 400 beats) with > 20% artifact rate -> hard SQI gate active
  const noisy = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: ALPHA2_MIN_BEATS,
    regime: 'SYNTROPIC_ATTRACTOR',
    lastTelemetryAtMs: now - 300,
    lastBeatTime: now - 300,
    artifactRate: 0.25,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(noisy.warmupStage, 'FULL_HORIZON');
  assert.equal(noisy.alpha2Ready, true);
  assert.equal(noisy.signalNoisy, true);
  assert.equal(noisy.artifactPct, 25);

  // epochRejected alone also triggers hard SQI gate
  const rejected = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: 200,
    regime: 'BALANCED',
    lastTelemetryAtMs: now - 200,
    epochRejected: true,
    artifactRate: 0.05,
    isConnected: true
  });
  assert.equal(rejected.signalNoisy, true);

  // Fallback readinessArtifactPct > 20% triggers SQI gate when artifactRate omitted
  const readinessNoisy = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: 200,
    regime: 'BALANCED',
    lastTelemetryAtMs: now - 200,
    readinessArtifactPct: 24,
    isConnected: true
  });
  assert.equal(readinessNoisy.signalNoisy, true);
  assert.equal(readinessNoisy.artifactPct, 24);

  // Stale beat timestamp (> 8 s)
  const stale = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: 200,
    regime: 'BALANCED',
    lastTelemetryAtMs: now - 200,
    lastBeatTime: now - (SIGNAL_STALE_MS + 1000),
    isConnected: true
  });
  assert.equal(stale.isSignalFresh, false);
  assert.equal(stale.warmupStage, 'WAITING');
  assert.equal(stale.isHardwareLive, false);

  // Simulator active -> fresh signal for visualization, NEVER hardware-live
  const sim = evaluateSyntropySignalState({
    nowMs: now,
    beatCount: 200,
    regime: 'SYNTROPIC_ATTRACTOR',
    lastTelemetryAtMs: now - 200,
    lastBeatTime: now - 200,
    isConnected: true,
    isSimulating: true
  });
  assert.equal(sim.isSignalFresh, true);
  assert.equal(sim.effectiveConnected, false);
  assert.equal(sim.isHardwareLive, false);
});

test('evaluateSyntropyPersistenceGuard strictly enforces hardware-only clean-SQI persistence', () => {
  assert.deepEqual(
    evaluateSyntropyPersistenceGuard({
      isSimulating: true,
      isConnected: true,
      isSignalFresh: true,
      signalNoisy: false,
      calibrating: false
    }),
    { allowed: false, reason: 'SIMULATING' }
  );

  assert.deepEqual(
    evaluateSyntropyPersistenceGuard({
      isSimulating: false,
      isConnected: false,
      isSignalFresh: true,
      signalNoisy: false,
      calibrating: false
    }),
    { allowed: false, reason: 'DISCONNECTED' }
  );

  assert.deepEqual(
    evaluateSyntropyPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      isSignalFresh: false,
      signalNoisy: false,
      calibrating: false
    }),
    { allowed: false, reason: 'STALE_SIGNAL' }
  );

  assert.deepEqual(
    evaluateSyntropyPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      isSignalFresh: true,
      signalNoisy: false,
      calibrating: true
    }),
    { allowed: false, reason: 'CALIBRATING' }
  );

  assert.deepEqual(
    evaluateSyntropyPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      isSignalFresh: true,
      signalNoisy: true,
      calibrating: false
    }),
    { allowed: false, reason: 'NOISY_SQI' }
  );

  assert.deepEqual(
    evaluateSyntropyPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      isSignalFresh: true,
      signalNoisy: false,
      calibrating: false
    }),
    { allowed: true, reason: 'OK' }
  );
});

test('resolveMetricProvenance never labels simulated or disconnected telemetry as MEASURED', () => {
  assert.equal(resolveMetricProvenance('MEASURED', false, true), 'MEASURED');
  assert.equal(resolveMetricProvenance('MEASURED', true, true), 'MODEL');
  assert.equal(resolveMetricProvenance('MEASURED', true, false), 'MODEL');
  assert.equal(resolveMetricProvenance('MEASURED', false, false), 'MODEL');
  assert.equal(resolveMetricProvenance('MODEL', false, true), 'MODEL');
  assert.equal(resolveMetricProvenance('EXPLORATORY', false, true), 'EXPLORATORY');
  assert.equal(resolveMetricProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
});

test('resolveBreathPacing honors priority order: Central Pacer > Chest ACC > Resp Est > Fallback', () => {
  // 1. Bridge snapshot active
  const fromBridge = resolveBreathPacing({
    bridgeRunning: true,
    bridgeOrbScale: 0.65, // (0.65 - 0.30) / 0.70 = 0.50
    bridgeRateBpm: 5.5,
    bridgePhaseLabel: 'Inhale',
    chestRespBpm: 12,
    respRate: 14
  });
  assert.equal(fromBridge.source, 'PACER');
  assert.equal(fromBridge.bpm, 5.5);
  assert.ok(Math.abs((fromBridge.normalizedSwell ?? 0) - 0.5) < 1e-6);

  // 2. Props pacerState active
  const fromProps = resolveBreathPacing({
    isPacerRunning: true,
    pacerPhase: 'Hold (Full)',
    pacerProgress: 0.4,
    breathConfig: { inhale: 4, holdIn: 1, exhale: 5, holdOut: 0 },
    chestRespBpm: 12
  });
  assert.equal(fromProps.source, 'PACER');
  assert.equal(fromProps.bpm, 6);
  assert.equal(fromProps.normalizedSwell, 1.0);

  // 3. Chest ACC active when pacer off
  const fromAcc = resolveBreathPacing({
    isPacerRunning: false,
    chestRespBpm: 6.4,
    respRate: 11.2
  });
  assert.equal(fromAcc.source, 'CHEST_ACC');
  assert.equal(fromAcc.bpm, 6.4);
  assert.equal(fromAcc.normalizedSwell, null);

  // 4. Resp Est when Chest ACC unavailable/invalid
  const fromResp = resolveBreathPacing({
    chestRespBpm: 0,
    respRate: 7.5
  });
  assert.equal(fromResp.source, 'RESP_EST');
  assert.equal(fromResp.bpm, 7.5);

  // 5. Fallback 6.0 /min (0.10 Hz) when all unavailable
  const fallback = resolveBreathPacing({ chestRespBpm: -1, respRate: 80 });
  assert.equal(fallback.source, 'FALLBACK');
  assert.equal(fallback.hz, 0.1);
  assert.equal(fallback.bpm, 6.0);
});

test('computeDualWaveProfile produces finite zero-allocation standing-wave arrays', () => {
  const net = new Float32Array(WAVE_GRID_POINTS);
  const conv = new Float32Array(WAVE_GRID_POINTS);
  const ret = new Float32Array(WAVE_GRID_POINTS);

  computeDualWaveProfile(0.85, 0.25, 0.4, 0, net, conv, ret);
  let maxAbsNet = 0;
  for (let i = 0; i < WAVE_GRID_POINTS; i++) {
    assert.equal(Number.isFinite(net[i]), true);
    assert.equal(Number.isFinite(conv[i]), true);
    assert.equal(Number.isFinite(ret[i]), true);
    if (Math.abs(net[i]) > maxAbsNet) maxAbsNet = Math.abs(net[i]);
  }
  assert.ok(maxAbsNet > 0.3, `expected non-trivial wave amplitude, got ${maxAbsNet}`);

  // Zero energy produces flat zero field
  computeDualWaveProfile(0, 0, 0, 1.2, net, conv, ret);
  for (let i = 0; i < WAVE_GRID_POINTS; i++) {
    assert.equal(net[i], 0);
  }
});

test('buildTrendSplineCache and findNearestTrendPoint compute accurate stats and binary lookup', () => {
  const empty = buildTrendSplineCache([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.stats.meanSyn, null);
  assert.equal(findNearestTrendPoint([], 1000), null);

  const pts: SyntropyTrendPoint[] = [
    { t: 10_000, syn: 50, net: 0, regime: 'BALANCED' },
    { t: 12_000, syn: 60, net: 10, regime: 'BALANCED' },
    { t: 14_000, syn: 72, net: 22, regime: 'SYNTROPIC_ATTRACTOR' },
    { t: 16_000, syn: 78, net: 28, regime: 'SYNTROPIC_ATTRACTOR' }
  ];

  const cache = buildTrendSplineCache(pts);
  assert.equal(cache.count, 4);
  assert.equal(cache.stats.meanSyn, 65);
  assert.equal(cache.stats.peakSyn, 78);
  assert.equal(cache.stats.meanNet, 15);
  assert.equal(cache.stats.timeInAttractorPct, 50);
  assert.equal(cache.synSmooth.length, 4);
  assert.equal(cache.tMax, 70_000); // minimum 60 s span

  assert.equal(findNearestTrendPoint(pts, 11_800)?.t, 12_000);
  assert.equal(findNearestTrendPoint(pts, 13_100)?.t, 14_000);
  assert.equal(findNearestTrendPoint(pts, 5_000)?.t, 10_000);
  assert.equal(findNearestTrendPoint(pts, 99_000)?.t, 16_000);
});

test('computeSettledSnapshotValues, parseStoredSnapshots, and formatSnapshotsCsv handle edge cases safely', () => {
  const raw: SyntropyRawSample[] = [
    { t: 1000, syn: 60, net: 10, a1: 1.0, a2: 0.9, se: 1.4 },
    { t: 6000, syn: 70, net: 20, a1: 1.1, a2: 1.0, se: 1.5 },
    { t: 11000, syn: 80, net: 30, a1: 0.9, a2: 1.1, se: 1.3 }
  ];

  const settled = computeSettledSnapshotValues(
    raw,
    { syn: 55, net: 5, a1: 0.8, a2: 0.8, se: 1.2 },
    true
  );
  assert.equal(settled.syn, 70);
  assert.equal(settled.net, 20);
  assert.equal(settled.a1, 1);
  assert.equal(settled.a2, 1);
  assert.equal(settled.se, 1.4);
  assert.equal(settled.windowSec, 10);

  // Instant capture ignores raw buffer
  const instant = computeSettledSnapshotValues(
    raw,
    { syn: 55.26, net: 5.14, a1: 0.812, a2: 0.855, se: 1.234 },
    false
  );
  assert.equal(instant.syn, 55.3);
  assert.equal(instant.windowSec, 0);

  // Safe JSON parsing drops malformed items and clamps out-of-range fields
  const parsed = parseStoredSnapshots(
    JSON.stringify([
      {
        id: 'ok-1',
        timestamp: 1_700_000_000_000,
        syntropyIndex: 140,
        netNegentropy: -200,
        alpha1: 1.02,
        alpha2: 0.98,
        sampEn: 1.44,
        regime: 'SYNTROPIC_ATTRACTOR',
        windowSec: 15,
        note: '=cmd()'
      },
      { id: 'bad-ts', timestamp: 0, syntropyIndex: 50, netNegentropy: 0 },
      null,
      'garbage'
    ])
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].syntropyIndex, 100);
  assert.equal(parsed[0].netNegentropy, -100);

  assert.deepEqual(parseStoredSnapshots('{invalid json'), []);

  // CSV export quotes/neutralizes formula prefixes and tags source
  const entries: SyntropyHorizonEntry[] = [
    parsed[0],
    { ...parsed[0], id: 'demo-1', ephemeral: true, note: 'after, breathwork' }
  ];
  const csv = formatSnapshotsCsv(entries);
  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[1].includes("'=cmd()"));
  assert.ok(lines[1].includes(',HARDWARE,'));
  assert.ok(lines[2].includes(',DEMO_UNSAVED,"after, breathwork"'));
});
