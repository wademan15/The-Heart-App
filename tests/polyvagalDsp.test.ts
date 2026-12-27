import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POLYVAGAL_ARTIFACT_GATE_RATE,
  POLYVAGAL_BASELINE_KEY,
  POLYVAGAL_CAPTURE_SECONDS,
  POLYVAGAL_DWELL_SECONDS,
  POLYVAGAL_SIGNAL_STALE_MS,
  POLYVAGAL_WARMUP_SECONDS,
  canPersistHardware,
  clearPersonalBaseline,
  computeMedian,
  createInitialPolyvagalEngineState,
  detectRrBufferTransition,
  evaluatePolyvagalQuality,
  invertBerntsonPlot,
  invertClassicPlot,
  loadPersonalBaseline,
  classifyClassicAutonomic,
  normBerntsonX,
  normBerntsonY,
  normHrX,
  normRmssdY,
  persistPersonalBaseline,
  recommendPolyvagalBreathProtocol,
  resolvePolyvagalPacerState,
  resolvePolyvagalProvenance,
  stepPolyvagalEngine,
  type StorageLike
} from '../services/polyvagalDsp.ts';
import { populationThresholds, type AutonomicThresholds, type PersonalBaseline } from '../hooks/usePolyvagalLogic.ts';
import { lnRmssdAtPercentile } from '../services/vagalAgeNorms.ts';
import type { BerntsonAutonomicMetrics } from '../types.ts';
import type { DockedBreathSnapshot } from '../services/breathSessionBridge.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    }
  };
}

const DEFAULT_THRESHOLDS: AutonomicThresholds = {
  hrSplit: 80,
  rmssdSplit: 30,
  rmssdLow: 18,
  source: 'POPULATION'
};

function makeBerntson(
  quadrant: BerntsonAutonomicMetrics['quadrant'],
  symp: number,
  para: number,
  source: BerntsonAutonomicMetrics['sympatheticSource'] = 'PEP_RPI'
): BerntsonAutonomicMetrics {
  return {
    ready: quadrant !== 'CALIBRATING',
    sympatheticAxis: symp,
    parasympatheticAxis: para,
    sympatheticSource: source,
    quadrant,
    coactivationAlpha1Alert: false,
    vIndex: 6.2,
    vIndexRawHf: 480,
    vagalSaturationRatio: 0.25,
    plfHz: 0.1,
    meanPulseIntervalMs: 920,
    coumelHarmonyR: 0.72,
    coumelHarmonySlope: 0.14,
    coumelCvPct: 6.4,
    atrecSoMs: 28,
    atrecLoMs: 42,
    atrecRatio: 0.66
  };
}

test('Classic engine honors explicit warmup before naming state or recording Time-in-State', () => {
  const engine = createInitialPolyvagalEngineState();
  let t = 10_000;

  // First 7 clean seconds stay CALIBRATING with zero TIS
  for (let i = 0; i < POLYVAGAL_WARMUP_SECONDS - 1; i++) {
    t += 1000;
    const res = stepPolyvagalEngine(engine, {
      bpm: 62,
      rmssd: 55,
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true,
      isSimulating: false
    });
    assert.equal(res.snapshot.state, 'CALIBRATING');
    assert.equal(res.snapshot.tis.VENTRAL, 0);
  }

  // On 8th clean second, enters VENTRAL and starts accumulating TIS
  t += 1000;
  const readyRes = stepPolyvagalEngine(engine, {
    bpm: 62,
    rmssd: 55,
    thresholds: DEFAULT_THRESHOLDS,
    nowMs: t,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(readyRes.snapshot.state, 'VENTRAL');
  assert.equal(readyRes.snapshot.tis.VENTRAL, 1);
  assert.equal(readyRes.snapshot.timelineLen, POLYVAGAL_WARMUP_SECONDS);
});

test('8-second dwell hysteresis filters brief spikes and measures true excursion recovery', () => {
  const engine = createInitialPolyvagalEngineState();
  let t = 100_000;

  // Complete warmup in VENTRAL
  for (let i = 0; i < POLYVAGAL_WARMUP_SECONDS; i++) {
    t += 1000;
    stepPolyvagalEngine(engine, {
      bpm: 62,
      rmssd: 55,
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true
    });
  }
  assert.equal(engine.state, 'VENTRAL');

  // Brief 3-second high-HR dip (< 8 s dwell) must NOT switch out of VENTRAL
  for (let i = 0; i < 3; i++) {
    t += 1000;
    stepPolyvagalEngine(engine, {
      bpm: 115,
      rmssd: 10,
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true
    });
  }
  assert.equal(engine.state, 'VENTRAL');

  // Sustained sympathetic shift eventually clears EMA + 8 s dwell
  let switchedToSymp = false;
  for (let i = 0; i < 30; i++) {
    t += 1000;
    const res = stepPolyvagalEngine(engine, {
      bpm: 105,
      rmssd: 12,
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true
    });
    if (res.snapshot.state === 'SYMPATHETIC') {
      switchedToSymp = true;
      break;
    }
  }
  assert.equal(switchedToSymp, true);
  assert.ok(engine.excursionStart !== null);

  // Return to calm VENTRAL -> records recovery duration
  let recovered = false;
  for (let i = 0; i < 35; i++) {
    t += 1000;
    const res = stepPolyvagalEngine(engine, {
      bpm: 58,
      rmssd: 68,
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true
    });
    if (res.snapshot.state === 'VENTRAL' && res.snapshot.recoveries.length === 1) {
      recovered = true;
      assert.ok(res.snapshot.recoveries[0] >= POLYVAGAL_DWELL_SECONDS);
      break;
    }
  }
  assert.equal(recovered, true);
});

test('SQI gate (>20% artifacts or epochRejected) pauses dwell, TIS, timeline, and baseline capture', () => {
  const engine = createInitialPolyvagalEngineState();
  let t = 200_000;

  // Warm up cleanly
  for (let i = 0; i < POLYVAGAL_WARMUP_SECONDS; i++) {
    t += 1000;
    stepPolyvagalEngine(engine, {
      bpm: 64,
      rmssd: 50,
      bivariateAutonomic: makeBerntson('RECIPROCAL_VAGAL', 25, 78),
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true
    });
  }

  // Start personal baseline capture
  engine.capture = { bpm: [], lnRmssd: [] };
  const tisBefore = engine.tis.VENTRAL;
  const bivTisBefore = engine.bivTis.RECIPROCAL_VAGAL;
  const tlBefore = engine.timeline.length;

  // Feed 10 noisy seconds -> nothing should advance
  for (let i = 0; i < 10; i++) {
    t += 1000;
    const q = evaluatePolyvagalQuality({
      bpm: 112,
      rmssd: 11,
      bivariateReady: true,
      epochRejected: i % 2 === 0,
      artifactRate: i % 2 === 1 ? POLYVAGAL_ARTIFACT_GATE_RATE + 0.08 : 0.05,
      isConnected: true,
      isSimulating: false,
      warmupSecs: engine.warmupSecs
    });
    assert.equal(q.signalNoisy, true);
    assert.equal(q.canAdvanceEngine, false);
    assert.equal(q.canPersistBaseline, false);

    stepPolyvagalEngine(engine, {
      bpm: 112,
      rmssd: 11,
      bivariateAutonomic: makeBerntson('RECIPROCAL_SYMPATHETIC', 88, 15),
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true,
      signalNoisy: q.signalNoisy
    });
  }

  assert.equal(engine.state, 'VENTRAL');
  assert.equal(engine.bivState, 'RECIPROCAL_VAGAL');
  assert.equal(engine.tis.VENTRAL, tisBefore);
  assert.equal(engine.bivTis.RECIPROCAL_VAGAL, bivTisBefore);
  assert.equal(engine.timeline.length, tlBefore);
  assert.equal(engine.capture.bpm.length, 0);
});

test('Empty-buffer reset and hardware disconnect clear live EMA, trails signal, timeline, and capture immediately', () => {
  const engine = createInitialPolyvagalEngineState();
  let t = 300_000;

  for (let i = 0; i < POLYVAGAL_WARMUP_SECONDS + 2; i++) {
    t += 1000;
    stepPolyvagalEngine(engine, {
      bpm: 65,
      rmssd: 48,
      bivariateAutonomic: makeBerntson('RECIPROCAL_VAGAL', 28, 72),
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true
    });
  }
  engine.capture = { bpm: [65, 66], lnRmssd: [Math.log(48), Math.log(49)] };
  assert.ok(engine.smoothBpm > 0);
  assert.ok(engine.timeline.length > 0);

  // RR buffer clears to [] -> immediate clean reset
  const fp1 = detectRrBufferTransition(null, [920, 915, 930]);
  assert.equal(fp1.transition, 'NEW_BEAT');
  const fpEmpty = detectRrBufferTransition(fp1.next, []);
  assert.equal(fpEmpty.transition, 'EMPTY');

  t += 1000;
  const resetRes = stepPolyvagalEngine(engine, {
    bpm: 65,
    rmssd: 48,
    thresholds: DEFAULT_THRESHOLDS,
    nowMs: t,
    isConnected: true,
    bufferCleared: true
  });

  assert.equal(resetRes.signalReset, true);
  assert.equal(resetRes.snapshot.smoothBpm, 0);
  assert.equal(resetRes.snapshot.smoothRmssd, 0);
  assert.equal(resetRes.snapshot.state, 'CALIBRATING');
  assert.equal(resetRes.snapshot.bivState, 'CALIBRATING');
  assert.equal(resetRes.snapshot.timelineLen, 0);
  assert.equal(resetRes.snapshot.captureProgress, null);
});

test('Staleness gate (>8 s without fresh beat) freezes state while non-stale clean feed advances', () => {
  const qFresh = evaluatePolyvagalQuality({
    bpm: 64,
    rmssd: 50,
    isConnected: true,
    isSimulating: false,
    elapsedSinceFreshMs: POLYVAGAL_SIGNAL_STALE_MS - 1000,
    warmupSecs: POLYVAGAL_WARMUP_SECONDS
  });
  assert.equal(qFresh.isStale, false);
  assert.equal(qFresh.canAdvanceEngine, true);

  const qStale = evaluatePolyvagalQuality({
    bpm: 64,
    rmssd: 50,
    isConnected: true,
    isSimulating: false,
    elapsedSinceFreshMs: POLYVAGAL_SIGNAL_STALE_MS + 500,
    warmupSecs: POLYVAGAL_WARMUP_SECONDS
  });
  assert.equal(qStale.isStale, true);
  assert.equal(qStale.canAdvanceEngine, false);
  assert.equal(qStale.canPersistBaseline, false);
});

test('Real-hardware-only persistence strictly blocks simulation, disconnected, and noisy baselines', () => {
  const storage = createMemoryStorage();
  const sampleBaseline: PersonalBaseline = {
    bpm: 60,
    bpmSd: 2.5,
    rmssd: 52,
    rmssdSd: 6.2,
    lnRmssd: Math.log(52),
    lnRmssdSd: 0.12,
    samples: 60,
    capturedAt: Date.now()
  };

  assert.equal(canPersistHardware(true, true), false);
  assert.equal(canPersistHardware(false, false), false);
  assert.equal(canPersistHardware(false, true), false);
  assert.equal(canPersistHardware(true, false), true);

  // Blocked while simulating
  const rSim = persistPersonalBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: true,
    signalNoisy: false,
    storage
  });
  assert.equal(rSim.persisted, false);
  assert.equal(rSim.reason, 'SIMULATING');
  assert.equal(storage.store.size, 0);

  // Blocked while disconnected
  const rDisc = persistPersonalBaseline(sampleBaseline, {
    isConnected: false,
    isSimulating: false,
    signalNoisy: false,
    storage
  });
  assert.equal(rDisc.persisted, false);
  assert.equal(rDisc.reason, 'DISCONNECTED');
  assert.equal(storage.store.size, 0);

  // Blocked while SQI noisy
  const rNoisy = persistPersonalBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    signalNoisy: true,
    storage
  });
  assert.equal(rNoisy.persisted, false);
  assert.equal(rNoisy.reason, 'SQI_GATED');
  assert.equal(storage.store.size, 0);

  // Persists cleanly on live connected clean hardware
  const rOk = persistPersonalBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    signalNoisy: false,
    storage
  });
  assert.equal(rOk.persisted, true);
  assert.ok(storage.store.has(POLYVAGAL_BASELINE_KEY));

  const loaded = loadPersonalBaseline(storage);
  assert.ok(loaded);
  assert.equal(loaded.bpm, 60);
  assert.equal(loaded.rmssd, 52);

  clearPersonalBaseline(storage);
  assert.equal(loadPersonalBaseline(storage), null);
});

test('60-second baseline capture computes geometric mean RMSSD and cancels if simulation turns on mid-capture', () => {
  const engine = createInitialPolyvagalEngineState();
  engine.capture = { bpm: [], lnRmssd: [] };
  let t = 400_000;

  // Alternate 40 ms and 90 ms -> geometric mean = sqrt(40 * 90) = 60 ms
  let completed: PersonalBaseline | null = null;
  for (let i = 0; i < POLYVAGAL_CAPTURE_SECONDS; i++) {
    t += 1000;
    const res = stepPolyvagalEngine(engine, {
      bpm: 60,
      rmssd: i % 2 === 0 ? 40 : 90,
      thresholds: DEFAULT_THRESHOLDS,
      nowMs: t,
      isConnected: true,
      isSimulating: false
    });
    if (res.completedBaseline) completed = res.completedBaseline;
  }
  assert.ok(completed);
  assert.equal(completed.samples, POLYVAGAL_CAPTURE_SECONDS);
  assert.ok(Math.abs(completed.rmssd - 60) < 1e-6);
  assert.ok(Math.abs(completed.bpm - 60) < 1e-6);

  // Mid-capture switch to simulation cancels capture immediately
  engine.capture = { bpm: [60, 61], lnRmssd: [Math.log(50), Math.log(52)] };
  t += 1000;
  const blockedRes = stepPolyvagalEngine(engine, {
    bpm: 62,
    rmssd: 54,
    thresholds: DEFAULT_THRESHOLDS,
    nowMs: t,
    isConnected: true,
    isSimulating: true
  });
  assert.equal(blockedRes.captureBlockedReason, 'SIMULATING');
  assert.equal(blockedRes.completedBaseline, null);
  assert.equal(engine.capture, null);
});

test('Provenance resolver never labels simulated or disconnected telemetry as MEASURED', () => {
  // Real hardware
  assert.equal(
    resolvePolyvagalProvenance('TELEMETRY', { isConnected: true, isSimulating: false }),
    'MEASURED'
  );
  assert.equal(
    resolvePolyvagalProvenance('COUMEL', { isConnected: true, isSimulating: false }),
    'MEASURED'
  );
  assert.equal(
    resolvePolyvagalProvenance('BIVARIATE_SYMP', {
      isConnected: true,
      isSimulating: false,
      sympatheticSource: 'PEP_RPI'
    }),
    'MODEL'
  );
  assert.equal(
    resolvePolyvagalProvenance('BIVARIATE_SYMP', {
      isConnected: true,
      isSimulating: false,
      sympatheticSource: 'PULSE_INTERVAL'
    }),
    'EXPLORATORY'
  );

  // Simulating -> never MEASURED
  assert.equal(
    resolvePolyvagalProvenance('TELEMETRY', { isConnected: true, isSimulating: true }),
    'MODEL'
  );
  assert.equal(
    resolvePolyvagalProvenance('COUMEL', { isConnected: true, isSimulating: true }),
    'MODEL'
  );

  // Disconnected -> never MEASURED
  assert.equal(
    resolvePolyvagalProvenance('TELEMETRY', { isConnected: false, isSimulating: false }),
    'MODEL'
  );
});

test('Coordinate projections and inverse hover probes round-trip accurately on both planes', () => {
  const nx = normHrX(72);
  const ny = normRmssdY(48);
  const invClassic = invertClassicPlot(nx, ny, DEFAULT_THRESHOLDS);
  assert.ok(Math.abs(invClassic.bpm - 72) < 1e-6);
  assert.ok(Math.abs(invClassic.rmssd - 48) < 1e-5);
  assert.equal(invClassic.state, 'VENTRAL');

  const bx = normBerntsonX(78);
  const by = normBerntsonY(24);
  const invBiv = invertBerntsonPlot(bx, by);
  assert.ok(Math.abs(invBiv.sympathetic - 78) < 1e-6);
  assert.ok(Math.abs(invBiv.parasympathetic - 24) < 1e-6);
  assert.equal(invBiv.quadrant, 'RECIPROCAL_SYMPATHETIC');

  assert.equal(computeMedian([10, 40, 20, 30]), 25);
  assert.equal(computeMedian([]), null);
});

test('Unified Breath Pacer linkage & state-adaptive protocol recommendation never spawn a duplicate pacer', () => {
  assert.equal(
    resolvePolyvagalPacerState({ bridgeSnap: null, isPacerRunning: false }),
    null
  );

  const propsState = resolvePolyvagalPacerState({
    bridgeSnap: null,
    isPacerRunning: true,
    pacerState: { phase: 'Exhale', progress: 0.5, timeLeft: 3.1, totalProgress: 0.69 },
    breathConfig: { inhale: 4.1, holdIn: 0, exhale: 6.8, holdOut: 0 }
  });
  assert.ok(propsState);
  assert.equal(propsState.source, 'PROPS');
  assert.equal(propsState.isExhale, true);
  assert.ok(Math.abs(propsState.rateBpm - 60 / 10.9) < 1e-5);

  const bridgeSnap: DockedBreathSnapshot = {
    mode: 'STANDARD',
    modeLabel: 'Standard',
    isRunning: true,
    phaseLabel: 'Inhale',
    orbScale: 0.64,
    progress: 0.5,
    timeText: '2.0s',
    metaText: '5.5/m',
    rateBpm: 5.5,
    accentHex: '#2dd4bf',
    sessionRemainingSec: null,
    fadeFactor: 1,
    onToggleRun: null
  };
  const bridgeState = resolvePolyvagalPacerState({ bridgeSnap, isPacerRunning: false });
  assert.ok(bridgeState);
  assert.equal(bridgeState.source, 'BRIDGE');
  assert.equal(bridgeState.isExhale, false);
  assert.equal(bridgeState.rateBpm, 5.5);

  const sympProto = recommendPolyvagalBreathProtocol('CLASSIC', 'SYMPATHETIC', 'CALIBRATING');
  assert.equal(sympProto.shouldNudge, true);
  assert.equal(sympProto.rateBpm, 5.5);
  assert.ok(sympProto.inhaleFrac < 0.45);

  const dorsalProto = recommendPolyvagalBreathProtocol('BERNTSON', 'CALIBRATING', 'COINHIBITION');
  assert.equal(dorsalProto.shouldNudge, true);
  assert.equal(dorsalProto.rateBpm, 7.5);
  assert.equal(dorsalProto.inhaleFrac, 0.5);

  const ventralProto = recommendPolyvagalBreathProtocol('BERNTSON', 'VENTRAL', 'RECIPROCAL_VAGAL');
  assert.equal(ventralProto.shouldNudge, false);
});

test('a healthy resting heart is not called shut down for a variability that is common at its age', () => {
  for (const age of [20, 35, 50, 70]) {
    const zones = populationThresholds(age);
    const atRest = (percentile: number) =>
      classifyClassicAutonomic(64, Math.exp(lnRmssdAtPercentile(age, percentile)), zones);
    for (const percentile of [6, 15, 28, 50, 95]) assert.equal(atRest(percentile), 'VENTRAL', `${percentile}th at ${age}`);
    assert.equal(atRest(3), 'DORSAL', `3rd percentile at ${age}`);
    // A fast heart with the same low variability is still a mobilized one
    assert.equal(classifyClassicAutonomic(95, Math.exp(lnRmssdAtPercentile(age, 15)), zones), 'SYMPATHETIC');
  }
});
