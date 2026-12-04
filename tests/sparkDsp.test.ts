import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DiagnosticsMetrics } from '../types.ts';
import type { EnsembleResult, PepBaseline } from '../components/modules/spark/sparkPepEngine.ts';
import {
  SPARK_EPOCH_LEN,
  SPARK_EPOCH_PRE_MS,
  SPARK_GRID_MS,
  SPARK_HW_TIME_BIAS_MS,
  SPARK_R_INDEX,
  SPARK_STALE_MS,
  classifyPepDrive,
  clearSparkHardwareBaseline,
  computePepTrendSlopePerMin,
  computeRollingMedianTrend,
  computeSparkBaseline,
  computeWeisslerContractility,
  evaluateSparkGate,
  isBufferClearedOrReset,
  readSparkHardwareBaseline,
  refineEnsembleFiducials,
  resolveSparkProvenance,
  saveSparkHardwareBaseline,
  selectSyncTimelineSamples,
  zeroPhaseScgBandpass
} from '../services/sparkDsp.ts';
import type { StorageLike } from '../services/sparkDsp.ts';

function createMemoryStorage(): {
  storage: StorageLike;
  writes: number;
  removals: number;
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  const state = {
    writes: 0,
    removals: 0,
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        state.writes++;
        map.set(key, value);
      },
      removeItem: (key: string) => {
        state.removals++;
        map.delete(key);
      }
    }
  };
  return state;
}

/** Build a synthetic beat-locked ECG + SCG ensemble with known Q-onset and AO peak latency. */
function buildSyntheticEnsemble(opts?: {
  aoMs?: number;
  qStartMs?: number;
  scgAmpG?: number;
  invertedZ?: boolean;
  beats?: number;
  updatedAt?: number;
  quality?: number;
  rejectedRecent?: number;
  addDrift?: boolean;
  corruptRecentScg?: boolean;
}): EnsembleResult {
  const aoMs = opts?.aoMs ?? 80;
  const qStartMs = opts?.qStartMs ?? -22;
  const scgAmpG = opts?.scgAmpG ?? 0.08;
  const sign = opts?.invertedZ ? -1 : 1;
  const beats = opts?.beats ?? 12;

  const ecg = new Float32Array(SPARK_EPOCH_LEN);
  const scg = new Float32Array(SPARK_EPOCH_LEN);

  for (let i = 0; i < SPARK_EPOCH_LEN; i++) {
    const ms = i * SPARK_GRID_MS - SPARK_EPOCH_PRE_MS;
    // Sharp QRS complex: small downward Q trough around qStartMs + 8ms, tall R peak at 0ms
    const qPeak = -0.14 * Math.exp(-0.5 * ((ms - (qStartMs + 8)) / 4) ** 2);
    const rPeak = 1.2 * Math.exp(-0.5 * (ms / 6) ** 2);
    const sPeak = -0.22 * Math.exp(-0.5 * ((ms - 18) / 5) ** 2);
    const tWave = 0.25 * Math.exp(-0.5 * ((ms - 240) / 36) ** 2);
    ecg[i] = qPeak + rPeak + sPeak + tWave;

    // Damped 16 Hz systolic SCG wavelet centered exactly at aoMs
    const dt = (ms - aoMs) / 1000;
    const env = Math.exp(-0.5 * ((ms - aoMs) / 18) ** 2);
    const drift = opts?.addDrift ? 0.5 + 0.15 * Math.sin((2 * Math.PI * 0.3 * ms) / 1000) : 0;
    scg[i] = drift + sign * scgAmpG * env * Math.cos(2 * Math.PI * 16 * dt);
  }

  const recentScg: Float32Array[] = [];
  for (let b = 0; b < Math.min(beats, 12); b++) {
    const copy = new Float32Array(SPARK_EPOCH_LEN);
    for (let i = 0; i < SPARK_EPOCH_LEN; i++) {
      if (opts?.corruptRecentScg) {
        // Alternating opposite-polarity phase chaos -> near-zero beat-to-ensemble correlation
        copy[i] = scg[i] * (b % 2 === 0 ? 1 : -1) + Math.sin(i * (b + 1) * 0.7) * 0.09;
      } else {
        copy[i] = scg[i];
      }
    }
    recentScg.push(copy);
  }

  return {
    version: 1,
    beats,
    ecg,
    scg,
    recentScg,
    qOnsetMs: qStartMs,
    aoMs,
    pepMs: aoMs - qStartMs,
    rAoMs: aoMs,
    meanRrMs: 900,
    quality: opts?.quality ?? 92,
    rejectedRecent: opts?.rejectedRecent ?? 0,
    updatedAt: opts?.updatedAt ?? 500_000
  };
}

function makePolarDiag(overrides: Partial<DiagnosticsMetrics> = {}): DiagnosticsMetrics {
  return {
    pmdEcgActive: true,
    ecgSampleRate: 130,
    ecgSource: 'Polar H10',
    meanHr: 66,
    telemetry: {
      batteryLevel: 92,
      temperature: 0,
      rssi: -58,
      source: 'POLAR_H10_PMD',
      deviceName: 'Polar H10',
      ecgSampleRate: 130,
      accSampleRate: 200
    },
    sanitizerReport: {
      totalRawBeats: 100,
      validNnBeats: 97,
      validEpochPct: 97,
      epochRejected: false,
      typeACount: 0,
      typeBCount: 0,
      splineRepairedCount: 3,
      maxConsecutiveEctopic: 0,
      parabolicFitActive: true,
      ecgSampleRateHz: 130,
      prvDivergenceFlag: false,
      prvDivergenceRatio: 1,
      pvcCount: 0,
      turbulenceOnset: 0,
      turbulenceSlope: 0,
      hrtValid: false,
      bimodalFlag: false,
      negExpDecayTauMs: 0
    },
    ...overrides
  } as DiagnosticsMetrics;
}

test('zeroPhaseScgBandpass preserves zero-phase timing, strips DC/drift, and sanitizes NaN', () => {
  const n = SPARK_EPOCH_LEN;
  const fsHz = 1000 / SPARK_GRID_MS;
  const targetIdx = SPARK_R_INDEX + Math.round(80 / SPARK_GRID_MS); // R + 80 ms
  const src = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dt = ((i - targetIdx) * SPARK_GRID_MS) / 1000;
    const env = Math.exp(-0.5 * ((i - targetIdx) / 9) ** 2);
    src[i] = 1.0 + 0.08 * env * Math.cos(2 * Math.PI * 16 * dt); // +1.0 G gravity DC offset
  }
  src[5] = Number.NaN; // verify non-finite safety

  const out = zeroPhaseScgBandpass(src, fsHz);
  for (let i = 0; i < n; i++) {
    assert.ok(Number.isFinite(out[i]), `sample ${i} must be finite`);
  }
  // Peak must stay centered at exact targetIdx (zero phase lag)
  let maxIdx = 0;
  let maxVal = -Infinity;
  for (let i = 20; i < n - 20; i++) {
    if (out[i] > maxVal) {
      maxVal = out[i];
      maxIdx = i;
    }
  }
  assert.equal(maxIdx, targetIdx, `expected zero-phase peak at ${targetIdx}, got ${maxIdx}`);
  // DC gravity (1.0 G) must be stripped near zero in pre-R diastolic baseline
  let preMean = 0;
  for (let i = 10; i < 40; i++) preMean += out[i];
  preMean /= 30;
  assert.ok(Math.abs(preMean) < 0.02, `expected DC removed, got mean ${preMean}`);
});

test('refineEnsembleFiducials extracts accurate PEP, supports inverted Z, and rejects flatline SCG or <3 beats', () => {
  // 1. Standard upright Z-axis with drift -> accurate Q-onset & AO peak
  const raw = buildSyntheticEnsemble({ aoMs: 82, qStartMs: -22, scgAmpG: 0.06, addDrift: true });
  const refined = refineEnsembleFiducials(raw);
  assert.ok(refined.aoMs !== null && Math.abs(refined.aoMs - 82) <= 2, `aoMs=${refined.aoMs}`);
  assert.ok(
    refined.qOnsetMs !== null && refined.qOnsetMs <= -14 && refined.qOnsetMs >= -36,
    `qOnsetMs=${refined.qOnsetMs}`
  );
  assert.ok(
    refined.pepMs !== null && Math.abs(refined.pepMs - (refined.aoMs! - refined.qOnsetMs!)) < 1e-6
  );
  assert.ok(refined.quality >= 90, `expected high morphology quality, got ${refined.quality}`);

  // 2. Inverted strap Z-axis -> detects negative AO peak cleanly
  const inv = refineEnsembleFiducials(buildSyntheticEnsemble({ aoMs: 90, invertedZ: true, scgAmpG: 0.07 }));
  assert.ok(inv.aoMs !== null && Math.abs(inv.aoMs - 90) <= 2, `inverted aoMs=${inv.aoMs}`);
  assert.ok(inv.pepMs !== null && inv.pepMs > 95 && inv.pepMs < 130);

  // 3. Flat / dead accelerometer (0 G) -> strictly null (no fake fallback)
  const flat = buildSyntheticEnsemble({ scgAmpG: 0 });
  const flatRes = refineEnsembleFiducials(flat);
  assert.equal(flatRes.aoMs, null);
  assert.equal(flatRes.pepMs, null);

  // 4. Fewer than 3 beats (warmup) -> strictly null
  const warmup = refineEnsembleFiducials(buildSyntheticEnsemble({ beats: 2 }));
  assert.equal(warmup.pepMs, null);
  assert.equal(warmup.aoMs, null);
  assert.equal(warmup.qOnsetMs, null);
});

test('selectSyncTimelineSamples locks onto Polar H10 shared hwT crystal when both streams carry hwT', () => {
  const ecg = [
    { i: 1700000001000, v: 0.1, hwT: 100.0 },
    { i: 1700000001015, v: 1.2, hwT: 107.7 } // host jittered by +7.3 ms, crystal exact
  ];
  const acc = [
    { t: 1700000001095, x: 0, y: 0, z: 0.05, hwT: 187.7 } // exactly 80.0 ms after R on crystal
  ];
  const synced = selectSyncTimelineSamples(ecg, acc);
  assert.equal(synced.hwClockLocked, true);
  assert.equal(synced.timelineKey, 'HW_CRYSTAL');
  assert.equal(synced.ecg[1].i, 107.7 + SPARK_HW_TIME_BIAS_MS);
  assert.equal(synced.acc[0].t, 187.7 + SPARK_HW_TIME_BIAS_MS);
  assert.ok(Math.abs(synced.acc[0].t - synced.ecg[1].i - 80.0) < 1e-6);

  // Without hwT (e.g. simulator) -> falls back to HOST_EPOCH
  const hostOnly = selectSyncTimelineSamples(
    [{ i: 5000, v: 0.5 }],
    [{ t: 5080, x: 0, y: 0, z: 0.04 }]
  );
  assert.equal(hostOnly.hwClockLocked, false);
  assert.equal(hostOnly.timelineKey, 'HOST_EPOCH');
  assert.equal(hostOnly.ecg[0].i, 5000);
});

test('isBufferClearedOrReset detects empty buffers and backward timestamp jumps', () => {
  // Initial empty state -> false
  assert.equal(isBufferClearedOrReset(-Infinity, -Infinity, 0, 0, -Infinity, -Infinity), false);
  // Normal forward stream -> false
  assert.equal(isBufferClearedOrReset(1000, 1000, 10, 10, 1100, 1100), false);
  // ECG cleared to [] after active data -> true
  assert.equal(isBufferClearedOrReset(1100, 1100, 0, 10, -Infinity, 1150), true);
  // ACC cleared to [] after active data -> true
  assert.equal(isBufferClearedOrReset(1100, 1100, 10, 0, 1150, -Infinity), true);
  // Backward timestamp jump (reconnect) -> true
  assert.equal(isBufferClearedOrReset(5000, 5000, 10, 10, 4200, 5100), true);
});

test('evaluateSparkGate enforces honest PEP availability with zero fake 50 ms fallback', () => {
  const now = 500_500;
  const cleanEns = refineEnsembleFiducials(buildSyntheticEnsemble({ updatedAt: now - 300 }));

  // 1. Disconnected -> UNAVAILABLE, pepMs strictly null
  const disc = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: false,
    isSimulating: false,
    ecgFlowing: false,
    accFlowing: false,
    ensemble: cleanEns,
    wallNowMs: now
  });
  assert.equal(disc.sourceMode, 'DISCONNECTED');
  assert.equal(disc.phase, 'UNAVAILABLE');
  assert.equal(disc.pepAvailable, false);
  assert.equal(disc.pepMs, null);
  assert.equal(disc.isRealHardware, false);
  assert.equal(disc.canPersistHardware, false);

  // 2. BLE HRM (RR-only) connected -> UNAVAILABLE, zero fallback
  const bleOnly = evaluateSparkGate({
    diagnostics: makePolarDiag({
      pmdEcgActive: false,
      ecgSampleRate: 0,
      telemetry: {
        batteryLevel: 80,
        temperature: 0,
        rssi: -64,
        source: 'BLE_HRM',
        deviceName: 'Garmin HRM-Dual',
        ecgSampleRate: 0,
        accSampleRate: 0
      }
    }),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: false,
    accFlowing: false,
    ensemble: null,
    wallNowMs: now
  });
  assert.equal(bleOnly.sourceMode, 'BLE_HRM_RR_ONLY');
  assert.equal(bleOnly.phase, 'UNAVAILABLE');
  assert.equal(bleOnly.pepAvailable, false);
  assert.equal(bleOnly.pepMs, null);

  // 3. ECG-only (ACC missing) -> UNAVAILABLE
  const ecgOnly = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: false,
    ensemble: null,
    wallNowMs: now
  });
  assert.equal(ecgOnly.sourceMode, 'ECG_ONLY');
  assert.equal(ecgOnly.phase, 'UNAVAILABLE');
  assert.equal(ecgOnly.pepAvailable, false);
  assert.equal(ecgOnly.pepMs, null);

  // 4. ACC-only (ECG missing) -> UNAVAILABLE
  const accOnly = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: false,
    accFlowing: true,
    ensemble: null,
    wallNowMs: now
  });
  assert.equal(accOnly.sourceMode, 'ACC_ONLY');
  assert.equal(accOnly.phase, 'UNAVAILABLE');
  assert.equal(accOnly.pepAvailable, false);
  assert.equal(accOnly.pepMs, null);

  // 5. Warmup (< 3 beats) -> WARMUP, pepAvailable false
  const warmup = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: refineEnsembleFiducials(buildSyntheticEnsemble({ beats: 2, updatedAt: now - 200 })),
    wallNowMs: now
  });
  assert.equal(warmup.sourceMode, 'POLAR_H10_DUAL');
  assert.equal(warmup.phase, 'WARMUP');
  assert.equal(warmup.pepAvailable, false);
  assert.equal(warmup.pepMs, null);
  assert.equal(warmup.warmupBeats, 2);

  // 6. Live Polar H10 dual ECG + ACC -> TRACKING, real hardware, persistable
  const live = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    hwClockLocked: true,
    ensemble: cleanEns,
    wallNowMs: now
  });
  assert.equal(live.sourceMode, 'POLAR_H10_DUAL');
  assert.equal(live.phase, 'TRACKING');
  assert.equal(live.isRealHardware, true);
  assert.equal(live.hwClockLocked, true);
  assert.equal(live.pepAvailable, true);
  assert.ok(live.pepMs !== null && live.pepMs > 90 && live.pepMs < 120);
  assert.equal(live.canPersistHardware, true);
  assert.equal(live.canLogToMemory, true);

  // 7. Simulator dual ECG + ACC -> SIMULATOR_DUAL, NEVER hardware or persistable
  const sim = evaluateSparkGate({
    diagnostics: makePolarDiag({
      telemetry: {
        batteryLevel: 100,
        temperature: 0,
        rssi: 0,
        source: 'SIMULATOR',
        deviceName: 'McSharry-Clifford',
        ecgSampleRate: 130,
        accSampleRate: 200
      }
    }),
    isConnected: false,
    isSimulating: true,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: cleanEns,
    wallNowMs: now
  });
  assert.equal(sim.sourceMode, 'SIMULATOR_DUAL');
  assert.equal(sim.phase, 'TRACKING');
  assert.equal(sim.isRealHardware, false);
  assert.equal(sim.pepAvailable, true);
  assert.equal(sim.canPersistHardware, false);
  assert.equal(sim.canLogToMemory, false);
});

test('evaluateSparkGate enforces SQI protection on epochRejected, artifactRate > 0.20, beat rejection > 20%, and low quality', () => {
  const now = 600_500;
  const cleanEns = refineEnsembleFiducials(buildSyntheticEnsemble({ updatedAt: now - 200 }));

  // 1. epochRejected -> SQI_GATED
  const ep = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: cleanEns,
    epochRejected: true,
    artifactRate: 0.04,
    wallNowMs: now
  });
  assert.equal(ep.sqiGated, true);
  assert.equal(ep.sqiReason, 'EPOCH_REJECTED');
  assert.equal(ep.phase, 'SQI_GATED');
  assert.equal(ep.pepAvailable, false);
  assert.equal(ep.pepMs, null);
  assert.equal(ep.canPersistHardware, false);

  // 2. artifactRate > 0.20 -> SQI_GATED
  const artHigh = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: cleanEns,
    epochRejected: false,
    artifactRate: 0.25,
    wallNowMs: now
  });
  assert.equal(artHigh.sqiGated, true);
  assert.equal(artHigh.sqiReason, 'RR_ARTIFACT_RATE');
  assert.equal(artHigh.pepAvailable, false);

  // 3. Exact 0.20 boundary -> NOT gated
  const artBoundary = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: cleanEns,
    epochRejected: false,
    artifactRate: 0.20,
    wallNowMs: now
  });
  assert.equal(artBoundary.sqiGated, false);
  assert.equal(artBoundary.phase, 'TRACKING');

  // 4. Beat rejection > 20% (5/20 = 25%) -> SQI_GATED
  const rejEns = { ...cleanEns, rejectedRecent: 5 };
  const beatRej = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: rejEns,
    wallNowMs: now
  });
  assert.equal(beatRej.sqiGated, true);
  assert.equal(beatRej.sqiReason, 'BEAT_REJECTION');

  // 5. Low ensemble correlation quality (< 35%) -> SQI_GATED
  const noisyEns = refineEnsembleFiducials(
    buildSyntheticEnsemble({ updatedAt: now - 200, corruptRecentScg: true })
  );
  const lowQ = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: noisyEns,
    wallNowMs: now
  });
  assert.equal(lowQ.sqiGated, true);
  assert.equal(lowQ.sqiReason, 'LOW_ENSEMBLE_QUALITY');

  // 6. Startup empty sanitizerReport (totalRawBeats=0, validEpochPct=0) must NOT falsely gate
  const startupDiag = makePolarDiag();
  startupDiag.sanitizerReport!.totalRawBeats = 0;
  startupDiag.sanitizerReport!.validEpochPct = 0;
  const startup = evaluateSparkGate({
    diagnostics: startupDiag,
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: cleanEns,
    wallNowMs: now
  });
  assert.equal(startup.sqiGated, false);
  assert.equal(startup.rrArtifactRate, 0);

  // 7. Freshness watchdog: stale > 5 s blocks availability; frozen preserves view
  const stale = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: { ...cleanEns, updatedAt: now - SPARK_STALE_MS - 200 },
    wallNowMs: now,
    isFrozen: false
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.phase, 'STALE');
  assert.equal(stale.pepAvailable, false);
  assert.equal(stale.canPersistHardware, false);

  const frozen = evaluateSparkGate({
    diagnostics: makePolarDiag(),
    isConnected: true,
    isSimulating: false,
    ecgFlowing: true,
    accFlowing: true,
    ensemble: { ...cleanEns, updatedAt: now - SPARK_STALE_MS - 5000 },
    wallNowMs: now,
    isFrozen: true
  });
  assert.equal(frozen.isStale, false);
  assert.equal(frozen.pepAvailable, true);
});

test('resolveSparkProvenance never labels simulated/disconnected PEP as MEASURED', () => {
  assert.equal(resolveSparkProvenance('DIRECT_PEP', true), 'MEASURED');
  assert.equal(resolveSparkProvenance('DIRECT_PEP', false), 'MODEL');
  assert.equal(resolveSparkProvenance('ESTIMATOR_MODEL', true), 'MODEL');
  assert.equal(resolveSparkProvenance('ESTIMATOR_MODEL', false), 'MODEL');
  assert.equal(resolveSparkProvenance('EXPLORATORY', true), 'EXPLORATORY');
  assert.equal(resolveSparkProvenance('EXPLORATORY', false), 'EXPLORATORY');
});

test('real-hardware-only baseline persistence blocks localStorage writes during demo, disconnect, SQI gate, and staleness', () => {
  const mem = createMemoryStorage();
  const sample: PepBaseline = { mean: 102, sd: 6.5, n: 24, timestamp: 1700000000000 };

  // Blocked while simulating
  const rSim = saveSparkHardwareBaseline(
    sample,
    { isRealHardware: false, isSimulating: true, isConnected: true, sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rSim.persisted, false);
  assert.equal(rSim.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Blocked while disconnected
  const rDisc = saveSparkHardwareBaseline(
    sample,
    { isRealHardware: false, isSimulating: false, isConnected: false, sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rDisc.persisted, false);
  assert.equal(rDisc.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Blocked without dual hardware
  const rNoDual = saveSparkHardwareBaseline(
    sample,
    { isRealHardware: false, isSimulating: false, isConnected: true, sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rNoDual.persisted, false);
  assert.equal(rNoDual.reason, 'NO_DUAL_HARDWARE');
  assert.equal(mem.writes, 0);

  // Blocked when SQI-gated
  const rSqi = saveSparkHardwareBaseline(
    sample,
    { isRealHardware: true, isSimulating: false, isConnected: true, sqiGated: true, isStale: false },
    mem.storage
  );
  assert.equal(rSqi.persisted, false);
  assert.equal(rSqi.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Blocked when stale
  const rStale = saveSparkHardwareBaseline(
    sample,
    { isRealHardware: true, isSimulating: false, isConnected: true, sqiGated: false, isStale: true },
    mem.storage
  );
  assert.equal(rStale.persisted, false);
  assert.equal(rStale.reason, 'STALE');
  assert.equal(mem.writes, 0);

  // Allowed ONLY on clean live Polar H10 dual hardware
  const rOk = saveSparkHardwareBaseline(
    sample,
    { isRealHardware: true, isSimulating: false, isConnected: true, sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rOk.persisted, true);
  assert.equal(rOk.reason, 'OK');
  assert.equal(mem.writes, 1);

  // Read-only load never mutates storage
  const loaded = readSparkHardwareBaseline(mem.storage);
  assert.ok(loaded !== null);
  assert.equal(loaded.mean, 102);
  assert.equal(loaded.sd, 6.5);
  assert.equal(mem.writes, 1);

  // Clear in Demo mode MUST NOT delete real persisted hardware baseline
  const clearDemo = clearSparkHardwareBaseline(true, mem.storage);
  assert.equal(clearDemo.cleared, false);
  assert.equal(clearDemo.reason, 'SIMULATING');
  assert.equal(mem.removals, 0);
  assert.ok(readSparkHardwareBaseline(mem.storage) !== null);

  // Clear on real hardware removes baseline cleanly
  const clearHw = clearSparkHardwareBaseline(false, mem.storage);
  assert.equal(clearHw.cleared, true);
  assert.equal(mem.removals, 1);
  assert.equal(readSparkHardwareBaseline(mem.storage), null);
});

test('Weissler contractility, drive classification, baseline computation, and trend slope behave deterministically', () => {
  // Weissler at HR 60 -> LVET_est = 413 - 102 = 311 ms; PEP 100 -> ratio 100/311 ~= 0.3215
  const w = computeWeisslerContractility(100, 60);
  assert.equal(w.lvetEstMs, 311);
  assert.ok(w.pepLvetRatio !== null && Math.abs(w.pepLvetRatio - 100 / 311) < 1e-6);
  assert.equal(w.state, 'NORMAL');

  // When PEP unavailable -> ratio strictly null
  const wNull = computeWeisslerContractility(null, 65);
  assert.equal(wNull.pepLvetRatio, null);
  assert.equal(wNull.state, 'UNAVAILABLE');

  // Drive classification
  assert.equal(classifyPepDrive(null, null), 'NONE');
  assert.equal(classifyPepDrive(72, null), 'UP');
  assert.equal(classifyPepDrive(102, null), 'REST');
  assert.equal(classifyPepDrive(130, null), 'DEEP');
  assert.equal(classifyPepDrive(95, -1.8), 'UP');
  assert.equal(classifyPepDrive(105, 1.8), 'DEEP');

  // Baseline requires >= 8 valid samples and enforces sd >= 3
  assert.equal(computeSparkBaseline([100, 101, 99, 100, 100, 100, 100]), null);
  const b = computeSparkBaseline([100, 100, 100, 100, 100, 100, 100, 100, NaN, 10], 12345);
  assert.ok(b !== null);
  assert.equal(b.mean, 100);
  assert.equal(b.sd, 3);
  assert.equal(b.n, 8);
  assert.equal(b.timestamp, 12345);

  // Rolling median & least-squares slope (+5 ms/min over 2 minutes)
  const pts = [0, 20_000, 40_000, 60_000, 80_000, 100_000, 120_000].map((t, idx) => ({
    t,
    pep: 90 + (idx * 5) / 3
  }));
  const med = computeRollingMedianTrend(pts, 3);
  assert.equal(med.length, pts.length);
  const slope = computePepTrendSlopePerMin(pts);
  assert.ok(slope !== null && Math.abs(slope - 5.0) < 1e-6, `expected +5.0 ms/min, got ${slope}`);
  // Fewer than 60 s span -> null
  assert.equal(computePepTrendSlopePerMin(pts.slice(0, 3)), null);
});
