import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NEURO_PERSISTED,
  NEURO_ARTIFACT_GATE_RATE,
  NEURO_BASELINE_MIN,
  NEURO_CALIBRATION_MIN,
  NEURO_HISTORY_LEN,
  NEURO_MAX_STORED_TESTS,
  NEURO_MIN_PHASE_SAMPLES,
  NEURO_SIGNAL_STALE_MS,
  NEURO_STORAGE_KEY,
  canPersistHardware,
  classifyCapacitanceTier,
  classifyTrendDirection,
  computePersonalBaseline,
  computeRawCapacitanceIndex,
  evaluateLoadTest,
  evaluateNeuroQuality,
  extractNeuroDiagnosticsSqi,
  foldLongTermBaseline,
  linearSlope,
  makeMathPrompt,
  makeStroopPrompt,
  median,
  mergeLoadTests,
  persistNeuroState,
  readNeuroPersisted,
  resolveNeuroProvenance,
  sampleTraceHover,
  sanitizeNeuroPersisted,
  smoothTraceForDisplay,
  stepNeuroEma
} from '../services/neuroDsp.ts';
import type { LoadTestResult, NeuroPersistedState, StorageLike } from '../services/neuroDsp.ts';
import type { DiagnosticsMetrics } from '../types.ts';

function createMemoryStorage(): {
  storage: StorageLike;
  writes: number;
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  const state = {
    writes: 0,
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        state.writes += 1;
        map.set(key, value);
      }
    }
  };
  return state;
}

function makeTestResult(ts: number, drop = 18, halfRecoverySec: number | null = 24): LoadTestResult {
  return {
    ts,
    restMean: 76,
    taskMin: 76 - drop,
    drop,
    halfRecoverySec,
    taskMode: 'STROOP',
    trials: 22,
    accuracyPct: 91,
    meanRtMs: 920
  };
}

test('canPersistHardware and resolveNeuroProvenance block simulated or offline data from MEASURED and storage', () => {
  assert.equal(canPersistHardware(true, false), true);
  assert.equal(canPersistHardware(true, true), false);
  assert.equal(canPersistHardware(false, false), false);
  assert.equal(canPersistHardware(false, true), false);
  assert.equal(canPersistHardware(undefined, false), false);

  assert.equal(resolveNeuroProvenance('DIRECT', true, false), 'MEASURED');
  assert.equal(resolveNeuroProvenance('DIRECT', true, true), 'MODEL');
  assert.equal(resolveNeuroProvenance('DIRECT', false, false), 'MODEL');
  assert.equal(resolveNeuroProvenance('DIRECT', undefined, undefined), 'MODEL');
  assert.equal(resolveNeuroProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolveNeuroProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
  assert.equal(resolveNeuroProvenance('EXPLORATORY', true, true), 'EXPLORATORY');
});

test('real-hardware-only persistence blocks all localStorage writes during demo mode, disconnect, or SQI gate', () => {
  const mem = createMemoryStorage();
  const hwPayload: NeuroPersistedState = {
    gate: 70,
    anchor: 78,
    lnRmssdMean: 4.05,
    lnRmssdSd: 0.22,
    tests: [makeTestResult(1_700_000_000_000)]
  };

  // Blocked while simulating (even if isConnected happens to be true)
  const simRes = persistNeuroState(hwPayload, {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(simRes.persisted, false);
  assert.equal(simRes.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Blocked when disconnected
  const offRes = persistNeuroState(hwPayload, {
    isConnected: false,
    isSimulating: false,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(offRes.persisted, false);
  assert.equal(offRes.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Blocked when isConnected is undefined (fail-closed)
  const undefRes = persistNeuroState(hwPayload, {
    isConnected: undefined,
    isSimulating: false,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(undefRes.persisted, false);
  assert.equal(undefRes.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Blocked when SQI-gated
  const sqiRes = persistNeuroState(hwPayload, {
    isConnected: true,
    isSimulating: false,
    sqiGated: true,
    storage: mem.storage
  });
  assert.equal(sqiRes.persisted, false);
  assert.equal(sqiRes.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Succeeds ONLY on clean connected real hardware
  const okRes = persistNeuroState(hwPayload, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(okRes.persisted, true);
  assert.equal(mem.writes, 1);

  const loaded = readNeuroPersisted(mem.storage);
  assert.equal(loaded.gate, 70);
  assert.equal(loaded.anchor, 78);
  assert.ok(loaded.lnRmssdMean !== null && Math.abs(loaded.lnRmssdMean - 4.05) < 1e-9);
  assert.ok(loaded.lnRmssdSd !== null && Math.abs(loaded.lnRmssdSd - 0.22) < 1e-9);
  assert.equal(loaded.tests.length, 1);
  assert.equal(mem.writes, 1);

  // Subsequent demo attempt cannot overwrite or mutate saved real baseline
  const demoAttempt = persistNeuroState(
    {
      gate: 45,
      anchor: 20,
      lnRmssdMean: 2.5,
      lnRmssdSd: 0.9,
      tests: [makeTestResult(1_700_000_500_000, 40, 80)]
    },
    {
      isConnected: false,
      isSimulating: true,
      sqiGated: false,
      storage: mem.storage
    }
  );
  assert.equal(demoAttempt.persisted, false);
  assert.equal(mem.writes, 1);
  assert.equal(readNeuroPersisted(mem.storage).lnRmssdMean, 4.05);
});

test('sanitizeNeuroPersisted and readNeuroPersisted safely recover from corrupt or out-of-range storage', () => {
  const mem = createMemoryStorage();
  mem.map.set(NEURO_STORAGE_KEY, '{corrupt json');
  assert.deepEqual(readNeuroPersisted(mem.storage), DEFAULT_NEURO_PERSISTED);

  const dirty = sanitizeNeuroPersisted({
    gate: 999,
    anchor: -50,
    lnRmssdMean: Number.POSITIVE_INFINITY,
    lnRmssdSd: -2,
    tests: [
      { ts: 'bad' },
      makeTestResult(1_700_000_001_000),
      ...Array.from({ length: NEURO_MAX_STORED_TESTS + 5 }, (_, i) =>
        makeTestResult(1_700_000_010_000 + i * 1000)
      )
    ]
  });
  assert.equal(dirty.gate, 80);
  assert.equal(dirty.anchor, 0);
  assert.equal(dirty.lnRmssdMean, null);
  assert.equal(dirty.lnRmssdSd, null);
  assert.equal(dirty.tests.length, NEURO_MAX_STORED_TESTS);
});

test('mergeLoadTests separates unsaved demo tests from persisted hardware tests without mutating hardware ledger', () => {
  const hw = [makeTestResult(1000, 12, 18), makeTestResult(2000, 15, 22)];
  const demo = [makeTestResult(2000, 99, 85), makeTestResult(3000, 25, 34)];

  const merged = mergeLoadTests(hw, demo);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].ts, 1000);
  assert.equal(merged[0].persisted, true);
  // Existing hardware entry at ts=2000 is preserved over colliding demo entry
  assert.equal(merged[1].ts, 2000);
  assert.equal(merged[1].drop, 15);
  assert.equal(merged[1].persisted, true);
  assert.equal(merged[2].ts, 3000);
  assert.equal(merged[2].persisted, false);
});

test('evaluateNeuroQuality enforces warmup, SQI (>20% artifacts or rejected epoch), and staleness gates', () => {
  const now = 5_000_000;

  // Warmup state before 15 clean samples
  const warm = evaluateNeuroQuality({
    isConnected: true,
    isSimulating: false,
    staleOffline: false,
    validSamples: 6,
    lnSamples: 6,
    hasPersistedBaseline: false,
    lastTelemetryAtMs: now - 500,
    nowMs: now
  });
  assert.equal(warm.isOffline, false);
  assert.equal(warm.isCalibrating, true);
  assert.equal(warm.warmupPct, Math.round((6 / NEURO_CALIBRATION_MIN) * 100));
  assert.equal(warm.warmupRemainingSec, NEURO_CALIBRATION_MIN - 6);
  assert.equal(warm.sqiGated, false);
  assert.equal(warm.canIngestSample, true);
  assert.equal(warm.canPersistBaseline, false);

  // Exact 20% artifact rate passes; >20% gates SQI
  const edgeOk = evaluateNeuroQuality({
    isConnected: true,
    isSimulating: false,
    staleOffline: false,
    validSamples: 35,
    lnSamples: 35,
    hasPersistedBaseline: true,
    externalArtifactRate: NEURO_ARTIFACT_GATE_RATE,
    lastTelemetryAtMs: now - 500,
    nowMs: now
  });
  assert.equal(edgeOk.sqiGated, false);
  assert.equal(edgeOk.canPersistBaseline, true);

  const noisy = evaluateNeuroQuality({
    isConnected: true,
    isSimulating: false,
    staleOffline: false,
    validSamples: 35,
    lnSamples: 35,
    hasPersistedBaseline: true,
    externalArtifactRate: 0.24,
    lastTelemetryAtMs: now - 500,
    nowMs: now
  });
  assert.equal(noisy.sqiGated, true);
  assert.equal(noisy.canIngestSample, false);
  assert.equal(noisy.canPersistBaseline, false);
  assert.equal(noisy.canPersistTest, false);

  // Diagnostics fallback SQI extraction
  const diag = {
    readinessArtifacts: 31,
    sanitizerReport: {
      totalRawBeats: 48,
      validNnBeats: 34,
      validEpochPct: 71,
      epochRejected: true,
      typeACount: 3,
      typeBCount: 2,
      splineRepairedCount: 9,
      maxConsecutiveEctopic: 4
    }
  } as DiagnosticsMetrics;
  const diagSqi = extractNeuroDiagnosticsSqi(diag);
  assert.equal(diagSqi.epochRejected, true);
  assert.ok(Math.abs(diagSqi.artifactRate - 0.31) < 1e-9);

  const diagGated = evaluateNeuroQuality({
    isConnected: true,
    isSimulating: false,
    staleOffline: false,
    validSamples: 40,
    lnSamples: 40,
    hasPersistedBaseline: true,
    diagnostics: diag,
    lastTelemetryAtMs: now - 400,
    nowMs: now
  });
  assert.equal(diagGated.sqiGated, true);
  assert.equal(diagGated.canPersistBaseline, false);

  // Stale stream detection (> NEURO_SIGNAL_STALE_MS)
  const stale = evaluateNeuroQuality({
    isConnected: true,
    isSimulating: false,
    staleOffline: false,
    validSamples: 40,
    lnSamples: 40,
    hasPersistedBaseline: true,
    lastTelemetryAtMs: now - (NEURO_SIGNAL_STALE_MS + 1000),
    nowMs: now
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.canIngestSample, false);
  assert.equal(stale.canPersistBaseline, false);
});

test('computePersonalBaseline isolates demo sessions from persisted hardware baselines and folds EMA cleanly', () => {
  const shortBuf = Array.from({ length: 10 }, () => 3.5);
  const fullBuf = Array.from({ length: NEURO_BASELINE_MIN }, (_, i) => 3.6 + (i % 2 === 0 ? 0.1 : -0.1));

  // Demo mode (allowPersistedBaseline = false) ignores persisted real baseline
  const demoShort = computePersonalBaseline(shortBuf, 4.3, 0.25, false);
  assert.equal(demoShort.mean, null);
  assert.equal(demoShort.source, 'NONE');

  const demoFull = computePersonalBaseline(fullBuf, 4.3, 0.25, false);
  assert.equal(demoFull.source, 'SESSION');
  assert.ok(demoFull.mean !== null && Math.abs(demoFull.mean - 3.6) < 1e-6);

  // Real hardware uses persisted baseline before 30 samples, then blends 70/30
  const hwShort = computePersonalBaseline(shortBuf, 4.3, 0.25, true);
  assert.equal(hwShort.source, 'PERSISTED');
  assert.equal(hwShort.mean, 4.3);

  const hwBlended = computePersonalBaseline(fullBuf, 4.3, 0.25, true);
  assert.equal(hwBlended.source, 'BLENDED');
  assert.ok(hwBlended.mean !== null && Math.abs(hwBlended.mean - (0.7 * 4.3 + 0.3 * 3.6)) < 1e-6);

  // foldLongTermBaseline returns null below threshold, else applies 90/10 EMA with SD >= 0.1
  assert.equal(foldLongTermBaseline(4.3, 0.25, shortBuf), null);
  const folded = foldLongTermBaseline(4.3, 0.25, fullBuf);
  assert.ok(folded);
  assert.ok(Math.abs(folded.lnRmssdMean - (0.9 * 4.3 + 0.1 * 3.6)) < 1e-6);
  assert.ok(folded.lnRmssdSd >= 0.1);
});

test('computeRawCapacitanceIndex models vagal tone, slow-breath RSA, motion penalty, and posture compensation accurately', () => {
  // High vagal tone, calm coherence, upright with active ACC
  const high = computeRawCapacitanceIndex({
    lnRmssd: Math.log(80), // ~4.38
    baseMean: Math.log(50), // ~3.91
    baseSd: 0.25,
    hfNu: 68,
    coherence: 84,
    motionMedian: 0.01,
    respRate: 12,
    postureAngle: 5,
    isAccActive: true
  });
  assert.ok(high.value > 75 && high.value <= 100);
  assert.equal(high.slowBreathing, false);
  assert.equal(high.rsaShare, 68);
  assert.equal(high.motionFactor, 1);
  assert.ok(high.postureFactor > 1.04 && high.postureFactor <= 1.06);

  // Slow breathing (< 8.5 br/min) via chestRespBpm fallback prevents HF-band under-scoring
  const slow = computeRawCapacitanceIndex({
    lnRmssd: Math.log(60),
    baseMean: Math.log(60),
    baseSd: 0.25,
    hfNu: 22, // RSA shifted into LF
    coherence: 88,
    motionMedian: 0.01,
    respRate: 0,
    chestRespBpm: 5.8,
    postureAngle: 60,
    isAccActive: true
  });
  assert.equal(slow.slowBreathing, true);
  assert.equal(slow.rsaShare, 88);
  assert.equal(slow.postureFactor, 1);

  // Inactive accelerometer disables phantom upright boost
  const noAcc = computeRawCapacitanceIndex({
    lnRmssd: Math.log(60),
    baseMean: Math.log(60),
    baseSd: 0.25,
    hfNu: 55,
    coherence: 60,
    motionMedian: 0,
    respRate: 14,
    postureAngle: 0,
    isAccActive: false
  });
  assert.equal(noAcc.postureFactor, 1.0);

  // Heavy movement floors motionFactor at 0.6
  const moving = computeRawCapacitanceIndex({
    lnRmssd: Math.log(60),
    baseMean: Math.log(60),
    baseSd: 0.25,
    hfNu: 55,
    coherence: 60,
    motionMedian: 0.35,
    respRate: 14,
    postureAngle: 60,
    isAccActive: true
  });
  assert.equal(moving.motionFactor, 0.6);

  // EMA smoothing & tier/trend classification
  const ema1 = stepNeuroEma(null, 70);
  assert.equal(ema1, 70);
  const ema2 = stepNeuroEma(70, 50, 1, 10);
  assert.ok(ema2 < 70 && ema2 > 65);
  assert.equal(classifyCapacitanceTier(72, 65), 'HIGH');
  assert.equal(classifyCapacitanceTier(50, 65), 'MID');
  assert.equal(classifyCapacitanceTier(30, 65), 'LOW');
  assert.equal(classifyTrendDirection(4.2), 'up');
  assert.equal(classifyTrendDirection(-4.2), 'down');
  assert.equal(classifyTrendDirection(1.0), 'flat');
  assert.equal(median([10, 2, 8, 4]), 6);
  assert.ok(linearSlope([50, 51, 52, 53, 54, 55]) > 0.99);
});

test('evaluateLoadTest guards empty runs, computes T1/2 recovery, and flags SQI corruption', () => {
  // Too few clean rest/task samples -> returns null (never emits fake 0s recovery)
  const empty = evaluateLoadTest({
    rest: [70, 71, 72],
    task: [60, 59],
    recovery: [65, 68],
    taskMode: 'STROOP',
    correct: 5,
    total: 6,
    rtSumMs: 4200
  });
  assert.equal(empty, null);

  // Valid test with 20 pt drop recovering half by second 12
  const rest = Array.from({ length: NEURO_MIN_PHASE_SAMPLES + 25 }, () => 75);
  const task = [74, 70, 65, 60, 55, 57, 58];
  const recovery = Array.from({ length: 30 }, (_, i) => 55 + i); // hits 65 (55 + 20/2) at idx 10 -> 11 s
  const res = evaluateLoadTest({
    rest,
    task,
    recovery,
    taskMode: 'MATH',
    correct: 16,
    total: 20,
    rtSumMs: 24_000,
    sqiInterruptedTicks: 5,
    totalPhaseTicks: 240,
    ts: 1_700_200_000_000
  });
  assert.ok(res);
  assert.equal(res.restMean, 75);
  assert.equal(res.taskMin, 55);
  assert.equal(res.drop, 20);
  assert.equal(res.halfRecoverySec, 11);
  assert.equal(res.accuracyPct, 80);
  assert.equal(res.meanRtMs, 1200);
  assert.equal(res.sqiCorrupted, false);

  // Unrecovered run returns halfRecoverySec = null (>90 s)
  const unrec = evaluateLoadTest({
    rest,
    task,
    recovery: Array.from({ length: 30 }, () => 58),
    taskMode: 'STROOP',
    correct: 10,
    total: 10,
    rtSumMs: 9000,
    sqiInterruptedTicks: 80,
    totalPhaseTicks: 240
  });
  assert.ok(unrec);
  assert.equal(unrec.halfRecoverySec, null);
  assert.equal(unrec.sqiCorrupted, true);
});

test('Stroop and Math drill generators produce valid incongruent/unique prompts', () => {
  let seed = 0.13;
  const rng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (let i = 0; i < 20; i++) {
    const s = makeStroopPrompt(rng, 1000);
    assert.equal(s.mode, 'STROOP');
    assert.notEqual(s.text, s.answer);
    assert.equal(s.options.length, 4);
    assert.ok(s.options.some(o => o.id === s.answer));

    const m = makeMathPrompt(rng, 1000);
    assert.equal(m.mode, 'MATH');
    assert.equal(m.options.length, 4);
    assert.equal(new Set(m.options.map(o => o.id)).size, 4);
    assert.ok(m.options.some(o => o.id === m.answer));
  }
});

test('smoothTraceForDisplay anchors endpoints and sampleTraceHover resolves time/value cleanly', () => {
  const raw = [60, 62, 80, 61, 63, 64, 65, 66, 68, 70];
  const smoothed = smoothTraceForDisplay(raw, 1.1);
  assert.equal(smoothed.length, raw.length);
  assert.equal(smoothed[0], 60);
  assert.equal(smoothed[smoothed.length - 1], 70);
  // Single-sample spike at index 2 is attenuated
  assert.ok(smoothed[2] < 80);

  // Left of populated history span returns null
  assert.equal(sampleTraceHover(smoothed, 0.05, NEURO_HISTORY_LEN), null);

  // Right edge ("now") returns latest value at 0 s ago
  const atNow = sampleTraceHover(smoothed, 1.0, NEURO_HISTORY_LEN);
  assert.ok(atNow);
  assert.equal(atNow.secAgo, 0);
  assert.ok(Math.abs(atNow.value - 70) < 1e-6);
});
