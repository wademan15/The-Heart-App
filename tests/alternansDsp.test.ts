import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DiagnosticsMetrics, TWAMetrics } from '../types.ts';
import {
  ALTERNANS_STALE_MS,
  analyzeAlternansTemplates,
  clearAlternansBaseline,
  computeAlternansFingerprint,
  computeBaselineDeltaUv,
  evaluateAlternansGate,
  evaluateRespAliasingRisk,
  readAlternansBaseline,
  resolveAlternansProvenance,
  saveAlternansHardwareBaseline,
  summarizeAlternansTrend
} from '../services/alternansDsp.ts';
import type { AlternansHardwareBaseline, StorageLike } from '../services/alternansDsp.ts';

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

function makeTrackingMetrics(overrides: Partial<TWAMetrics> = {}): TWAMetrics {
  const n = 40; // 60..450 ms at 10 ms step
  const even: number[] = [];
  const odd: number[] = [];
  for (let i = 0; i < n; i++) {
    const ms = 60 + i * 10;
    const tWave = 200 * Math.exp(-0.5 * ((ms - 260) / 55) ** 2);
    const alt = ms >= 90 && ms <= 400 ? 10 * Math.exp(-0.5 * ((ms - 260) / 45) ** 2) : 0;
    even.push(tWave + alt);
    odd.push(tWave - alt);
  }
  return {
    alternansVolts: 19.3,
    riskScore: 0,
    beatParity: 'EVEN',
    status: 'TRACKING',
    verdict: 'DETECTED',
    confidence: 'HIGH',
    deltaUv: 20.0,
    deltaAtMs: 260,
    noiseUv: 5.0,
    kScore: 5.2,
    mmaUv: 18.4,
    tAmpUv: 200,
    validBeats: 56,
    rejectRate: 0.05,
    rejectCounts: { rhythm: 2, wander: 5, amplitude: 0, artifact: 1, morphology: 0 },
    progress: 1,
    sampleRate: 130,
    heartRate: 64,
    templates: {
      startMs: 60,
      stepMs: 10,
      even,
      odd,
      winStartMs: 90,
      winEndMs: 400,
      nEven: 28,
      nOdd: 28
    },
    trend: [
      { d: 6.2, n: 4.8 },
      { d: 14.5, n: 5.1 },
      { d: 20.0, n: 5.0 }
    ],
    ...overrides
  };
}

function makeDiag(overrides: Partial<DiagnosticsMetrics> = {}): DiagnosticsMetrics {
  return {
    pmdEcgActive: true,
    ecgSampleRate: 130,
    ecgSource: 'Polar H10',
    telemetry: {
      batteryLevel: 90,
      temperature: 0,
      rssi: -60,
      source: 'POLAR_H10_PMD',
      deviceName: 'Polar H10',
      ecgSampleRate: 130,
      accSampleRate: 200
    },
    sanitizerReport: {
      totalRawBeats: 120,
      validNnBeats: 116,
      validEpochPct: 96.7,
      epochRejected: false,
      typeACount: 0,
      typeBCount: 0,
      splineRepairedCount: 4,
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

test('evaluateAlternansGate strictly gates BLE HRM RR-only, low-rate ECG, and disconnected streams', () => {
  const now = 500_000;

  // 1. Standard BLE HRM (RR-only): gate MUST be closed even if stale TWA fields exist
  const bleHrm = evaluateAlternansGate({
    metrics: makeTrackingMetrics({ status: 'NO_ECG', sampleRate: 0 }),
    diagnostics: makeDiag({
      pmdEcgActive: false,
      ecgSampleRate: 0,
      telemetry: {
        batteryLevel: 85,
        temperature: 0,
        rssi: -65,
        source: 'BLE_HRM',
        deviceName: 'Garmin HRM-Dual',
        ecgSampleRate: 0
      }
    }),
    isConnected: true,
    isSimulating: false,
    lastUpdateWallMs: now - 500,
    wallNowMs: now
  });
  assert.equal(bleHrm.sourceMode, 'BLE_HRM_RR_ONLY');
  assert.equal(bleHrm.gateOpen, false);
  assert.equal(bleHrm.isHardwarePolarPmd, false);
  assert.equal(bleHrm.phase, 'GATED');
  assert.equal(bleHrm.effectiveVerdict, 'NONE');
  assert.equal(bleHrm.qtviAllowed, false);
  assert.equal(bleHrm.canPersistBaseline, false);

  // 2. Connected strap with pmdEcgActive=false and no ECG status -> BLE_HRM_RR_ONLY
  const connectedNoPmd = evaluateAlternansGate({
    metrics: { alternansVolts: 0, riskScore: 0, beatParity: 'ODD', status: 'NO_ECG' },
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: false,
    lastUpdateWallMs: 0,
    wallNowMs: now
  });
  assert.equal(connectedNoPmd.sourceMode, 'BLE_HRM_RR_ONLY');
  assert.equal(connectedNoPmd.gateOpen, false);

  // 3. Low sample-rate ECG (50 Hz < 100 Hz minimum) -> strictly gated
  const lowRate = evaluateAlternansGate({
    metrics: makeTrackingMetrics({ sampleRate: 50 }),
    diagnostics: makeDiag({ ecgSampleRate: 50 }),
    isConnected: true,
    isSimulating: false,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(lowRate.sourceMode, 'LOW_RATE_ECG');
  assert.equal(lowRate.gateOpen, false);
  assert.equal(lowRate.canPersistBaseline, false);

  // 4. Explicitly disconnected (isConnected === false) -> strictly DISCONNECTED
  const disconnected = evaluateAlternansGate({
    metrics: makeTrackingMetrics(),
    diagnostics: makeDiag(),
    isConnected: false,
    isSimulating: false,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(disconnected.sourceMode, 'DISCONNECTED');
  assert.equal(disconnected.gateOpen, false);
  assert.equal(disconnected.isHardwarePolarPmd, false);
  assert.equal(disconnected.canPersistBaseline, false);

  // 5. Real Polar H10 130 Hz PMD -> gate open, hardware confirmed
  const polar = evaluateAlternansGate({
    metrics: makeTrackingMetrics(),
    diagnostics: makeDiag(),
    isConnected: true,
    isSimulating: false,
    lastUpdateWallMs: now - 300,
    wallNowMs: now
  });
  assert.equal(polar.sourceMode, 'POLAR_PMD_130HZ');
  assert.equal(polar.gateOpen, true);
  assert.equal(polar.isHardwarePolarPmd, true);
  assert.equal(polar.phase, 'TRACKING');
  assert.equal(polar.sqiGated, false);
  assert.equal(polar.effectiveVerdict, 'DETECTED');
  assert.equal(polar.canPersistBaseline, true);
  assert.equal(polar.qtviAllowed, true);

  // 6. Real Polar H10 when optional isConnected prop is omitted (fallback to diagnostics.telemetry.source)
  const polarFallback = evaluateAlternansGate({
    metrics: makeTrackingMetrics(),
    diagnostics: makeDiag(),
    isSimulating: false,
    lastUpdateWallMs: now - 300,
    wallNowMs: now
  });
  assert.equal(polarFallback.sourceMode, 'POLAR_PMD_130HZ');
  assert.equal(polarFallback.isHardwarePolarPmd, true);
  assert.equal(polarFallback.canPersistBaseline, true);

  // 7. Simulator 130 Hz -> gate open for demo, NEVER hardware or persistable
  const sim = evaluateAlternansGate({
    metrics: makeTrackingMetrics(),
    diagnostics: makeDiag({
      telemetry: {
        batteryLevel: 100,
        temperature: 0,
        rssi: 0,
        source: 'SIMULATOR',
        deviceName: 'McSharry-Clifford',
        ecgSampleRate: 130
      }
    }),
    isConnected: false,
    isSimulating: true,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(sim.sourceMode, 'SIMULATOR_130HZ');
  assert.equal(sim.gateOpen, true);
  assert.equal(sim.isHardwarePolarPmd, false);
  assert.equal(sim.canPersistBaseline, false);
});

test('evaluateAlternansGate enforces SQI protection on epochRejected, artifactRate > 0.20, and ECG rejectRate > 0.20', () => {
  const now = 600_000;

  // epochRejected suppresses DETECTED verdict and blocks QTVI & persistence
  const epRej = evaluateAlternansGate({
    metrics: makeTrackingMetrics({ verdict: 'DETECTED', rejectRate: 0.04 }),
    diagnostics: makeDiag(),
    isConnected: true,
    isSimulating: false,
    epochRejected: true,
    artifactRate: 0.05,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(epRej.sqiGated, true);
  assert.equal(epRej.sqiReason, 'EPOCH_REJECTED');
  assert.equal(epRej.effectiveVerdict, 'SQI_GATED');
  assert.equal(epRej.qtviAllowed, false);
  assert.equal(epRej.canPersistBaseline, false);

  // RR artifactRate > 0.20 triggers SQI gate
  const rrArt = evaluateAlternansGate({
    metrics: makeTrackingMetrics({ verdict: 'DETECTED', rejectRate: 0.04 }),
    diagnostics: makeDiag(),
    isConnected: true,
    isSimulating: false,
    epochRejected: false,
    artifactRate: 0.24,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(rrArt.sqiGated, true);
  assert.equal(rrArt.sqiReason, 'RR_ARTIFACT_RATE');
  assert.equal(rrArt.effectiveVerdict, 'SQI_GATED');
  assert.equal(rrArt.canPersistBaseline, false);

  // Exact 0.20 boundary does NOT trip SQI gate
  const boundary = evaluateAlternansGate({
    metrics: makeTrackingMetrics({ verdict: 'BELOW_NOISE', rejectRate: 0.20 }),
    diagnostics: makeDiag(),
    isConnected: true,
    isSimulating: false,
    epochRejected: false,
    artifactRate: 0.20,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(boundary.sqiGated, false);
  assert.equal(boundary.effectiveVerdict, 'BELOW_NOISE');

  // TWA ECG beat rejectRate > 0.20 trips SQI gate
  const ecgRej = evaluateAlternansGate({
    metrics: makeTrackingMetrics({ verdict: 'DETECTED', rejectRate: 0.32 }),
    diagnostics: makeDiag(),
    isConnected: true,
    isSimulating: false,
    epochRejected: false,
    artifactRate: 0.02,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(ecgRej.sqiGated, true);
  assert.equal(ecgRej.sqiReason, 'ECG_BEAT_REJECTION');
  assert.equal(ecgRej.effectiveVerdict, 'SQI_GATED');

  // Empty startup sanitizerReport (totalRawBeats === 0, validEpochPct === 0) must NOT falsely gate
  const startupSanitizer = makeDiag();
  startupSanitizer.sanitizerReport!.totalRawBeats = 0;
  startupSanitizer.sanitizerReport!.validEpochPct = 0;
  const startup = evaluateAlternansGate({
    metrics: makeTrackingMetrics({ rejectRate: 0 }),
    diagnostics: startupSanitizer,
    isConnected: true,
    isSimulating: false,
    lastUpdateWallMs: now - 200,
    wallNowMs: now
  });
  assert.equal(startup.sqiGated, false);
  assert.equal(startup.rrArtifactRate, 0);
});

test('freshness watchdog detects stale telemetry and ignores staleness while frozen', () => {
  const now = 700_000;
  const stale = evaluateAlternansGate({
    metrics: makeTrackingMetrics(),
    diagnostics: makeDiag(),
    isConnected: true,
    isSimulating: false,
    lastUpdateWallMs: now - ALTERNANS_STALE_MS - 500,
    wallNowMs: now,
    isFrozen: false
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.canPersistBaseline, false);
  assert.equal(stale.qtviAllowed, false);

  const frozen = evaluateAlternansGate({
    metrics: makeTrackingMetrics(),
    diagnostics: makeDiag(),
    isConnected: true,
    isSimulating: false,
    lastUpdateWallMs: now - ALTERNANS_STALE_MS - 5000,
    wallNowMs: now,
    isFrozen: true
  });
  assert.equal(frozen.isStale, false);
  assert.equal(frozen.canPersistBaseline, false);
});

test('resolveAlternansProvenance never marks simulated or non-PMD telemetry as MEASURED', () => {
  assert.equal(resolveAlternansProvenance('DIRECT_ECG', true), 'MEASURED');
  assert.equal(resolveAlternansProvenance('DIRECT_ECG', false), 'MODEL');
  assert.equal(resolveAlternansProvenance('ESTIMATOR', true), 'MODEL');
  assert.equal(resolveAlternansProvenance('ESTIMATOR', false), 'MODEL');
  assert.equal(resolveAlternansProvenance('EXPLORATORY', true), 'EXPLORATORY');
  assert.equal(resolveAlternansProvenance('EXPLORATORY', false), 'EXPLORATORY');
});

test('real-hardware-only baseline persistence blocks all writes while simulating, disconnected, BLE HRM, warmup, SQI-gated, or stale', () => {
  const mem = createMemoryStorage();
  const sample: AlternansHardwareBaseline = {
    deltaUv: 3.4,
    noiseUv: 4.1,
    kScore: 0.4,
    tAmpUv: 240,
    heartRate: 62,
    validBeats: 58,
    sampleRateHz: 130,
    savedAt: 1700000000000
  };

  // Blocked while simulating
  const rSim = saveAlternansHardwareBaseline(
    sample,
    { isHardwarePolarPmd: false, isSimulating: true, isConnected: true, phase: 'TRACKING', sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rSim.persisted, false);
  assert.equal(rSim.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Blocked while disconnected
  const rDisc = saveAlternansHardwareBaseline(
    sample,
    { isHardwarePolarPmd: false, isSimulating: false, isConnected: false, phase: 'TRACKING', sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rDisc.persisted, false);
  assert.equal(rDisc.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Blocked on BLE HRM RR-only
  const rBle = saveAlternansHardwareBaseline(
    sample,
    { isHardwarePolarPmd: false, isSimulating: false, isConnected: true, phase: 'GATED', sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rBle.persisted, false);
  assert.equal(rBle.reason, 'NO_PMD_130HZ');
  assert.equal(mem.writes, 0);

  // Blocked during warmup
  const rWarm = saveAlternansHardwareBaseline(
    sample,
    { isHardwarePolarPmd: true, isSimulating: false, isConnected: true, phase: 'ACQUIRING', sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rWarm.persisted, false);
  assert.equal(rWarm.reason, 'WARMUP');
  assert.equal(mem.writes, 0);

  // Blocked while SQI-gated
  const rSqi = saveAlternansHardwareBaseline(
    sample,
    { isHardwarePolarPmd: true, isSimulating: false, isConnected: true, phase: 'TRACKING', sqiGated: true, isStale: false },
    mem.storage
  );
  assert.equal(rSqi.persisted, false);
  assert.equal(rSqi.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Blocked while stale
  const rStale = saveAlternansHardwareBaseline(
    sample,
    { isHardwarePolarPmd: true, isSimulating: false, isConnected: true, phase: 'TRACKING', sqiGated: false, isStale: true },
    mem.storage
  );
  assert.equal(rStale.persisted, false);
  assert.equal(rStale.reason, 'STALE');
  assert.equal(mem.writes, 0);

  // Allowed ONLY on live, clean, tracking Polar H10 130 Hz PMD hardware
  const rOk = saveAlternansHardwareBaseline(
    sample,
    { isHardwarePolarPmd: true, isSimulating: false, isConnected: true, phase: 'TRACKING', sqiGated: false, isStale: false },
    mem.storage
  );
  assert.equal(rOk.persisted, true);
  assert.equal(rOk.reason, 'OK');
  assert.equal(mem.writes, 1);

  // Read-only read never mutates storage
  const loaded = readAlternansBaseline(mem.storage);
  assert.ok(loaded !== null);
  assert.equal(loaded.deltaUv, 3.4);
  assert.equal(loaded.noiseUv, 4.1);
  assert.equal(mem.writes, 1);

  assert.equal(computeBaselineDeltaUv(5.9, loaded), 2.5);
  assert.equal(computeBaselineDeltaUv(5.9, null), null);

  clearAlternansBaseline(mem.storage);
  assert.equal(readAlternansBaseline(mem.storage), null);
  assert.equal(mem.removals, 1);
});

test('analyzeAlternansTemplates computes exact diff, ratio, integrated area, noise-adjusted delta, and sorted reject causes', () => {
  const m = makeTrackingMetrics();
  // Add trailing NaNs to verify finite masking
  m.templates!.even[39] = NaN;
  m.templates!.odd[39] = NaN;

  const res = analyzeAlternansTemplates(m);
  assert.equal(res.hasTemplates, true);
  assert.equal(res.validCount, 39);
  assert.equal(res.validMask[39], 0);
  assert.equal(res.tPeakMs, 260);
  assert.ok(res.alternansRatioPct !== null && Math.abs(res.alternansRatioPct - 10.0) < 1e-6);
  assert.ok(res.windowAreaUvMs > 1000, `expected positive ST-T split area, got ${res.windowAreaUvMs}`);
  // netDeltaUv = sqrt(20^2 - 5^2) = sqrt(375) ~= 19.3649
  assert.ok(Math.abs(res.netDeltaUv - Math.sqrt(375)) < 1e-6);
  // Top reject cause should be wander (5) then rhythm (2) then artifact (1)
  assert.deepEqual(res.topRejectCauses, [
    { key: 'wander', count: 5 },
    { key: 'rhythm', count: 2 },
    { key: 'artifact', count: 1 }
  ]);

  // Empty metrics return safe fallback
  const empty = analyzeAlternansTemplates({ alternansVolts: 0, riskScore: 0, beatParity: 'ODD', status: 'NO_ECG' });
  assert.equal(empty.hasTemplates, false);
  assert.equal(empty.validCount, 0);
  assert.equal(empty.alternansRatioPct, null);
});

test('summarizeAlternansTrend, computeAlternansFingerprint, and evaluateRespAliasingRisk behave deterministically', () => {
  const tr = summarizeAlternansTrend([
    { d: 4.0, n: 5.0 },
    { d: 12.0, n: 6.0 },
    { d: NaN, n: 4.0 },
    { d: 8.0, n: 4.0 }
  ]);
  assert.equal(tr.points.length, 3);
  assert.equal(tr.peakDeltaUv, 12.0);
  assert.equal(tr.medianNoiseUv, 5.0);
  assert.equal(tr.latestDeltaUv, 8.0);
  assert.equal(tr.points[2].minutesAgo, 0);
  assert.ok(tr.topUv >= 12.0 * 1.15);

  const emptyTr = summarizeAlternansTrend([]);
  assert.equal(emptyTr.points.length, 0);
  assert.equal(emptyTr.topUv, 12);

  // Fingerprint detects progression and NO_ECG reset
  assert.equal(
    computeAlternansFingerprint({ alternansVolts: 0, riskScore: 0, beatParity: 'ODD', status: 'NO_ECG' }),
    'NO_ECG'
  );
  const fp1 = computeAlternansFingerprint(makeTrackingMetrics({ deltaUv: 5.0 }));
  const fp2 = computeAlternansFingerprint(makeTrackingMetrics({ deltaUv: 5.4 }));
  assert.notEqual(fp1, fp2);

  // Respiratory aliasing risk: HR 60 -> HR/2 = 30 /min
  const aliasHigh = evaluateRespAliasingRisk(60, 29.0);
  assert.equal(aliasHigh.atRisk, true);
  assert.equal(aliasHigh.halfHrBpm, 30);

  const calmBreath = evaluateRespAliasingRisk(60, 6.0);
  assert.equal(calmBreath.atRisk, false);
  assert.ok(calmBreath.cyclesPerBeat !== null && Math.abs(calmBreath.cyclesPerBeat - 0.1) < 1e-6);

  const missingResp = evaluateRespAliasingRisk(60, undefined);
  assert.equal(missingResp.atRisk, false);
});
