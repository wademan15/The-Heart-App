import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TELEMETRY_ARTIFACT_GATE_RATE,
  TELEMETRY_WARMUP_BEATS,
  buildTelemetryExportPayload,
  canPersistHardwareTelemetry,
  computeClockLinkHealth,
  computeEffectiveArtifactRate,
  detectRrGapTransition,
  evaluateSignalCheck,
  evaluateTelemetrySqi,
  resolveAcquisitionProvenance,
  summarizeStreamHistory,
  updateSqiDropHysteresis,
  type TelemetryHistorySample
} from '../services/telemetryDsp.ts';
import type { PolarPmdStats } from '../services/polarPmd.ts';
import type { TelemetryHealthSnapshot } from '../services/telemetryHealth.ts';
import type { SanitizerReport } from '../types.ts';

function makeHealth(overrides: Partial<TelemetryHealthSnapshot> = {}): TelemetryHealthSnapshot {
  return {
    contact: 'good',
    lastPacketAt: 100_000,
    lastRrAt: 100_000,
    hrmPacketsPerSec: 1,
    beatsLast60s: 60,
    rejectedLast60s: 0,
    ...overrides
  };
}

function makePmd(overrides: Partial<PolarPmdStats> = {}): PolarPmdStats {
  return {
    ecgActive: true,
    accActive: true,
    batteryLevel: 88,
    ecgSampleRate: 130,
    accSampleRate: 200,
    packetsPerSec: 12,
    deviceName: 'Polar H10 A1B2C3',
    firmware: '3.3.1',
    accRangeG: 2,
    accClippedSamples: 0,
    hwClockLocked: true,
    clockOffsetMs: 1234,
    bleLatencyMs: 18,
    bleJitterMs: 4.5,
    lastPacketHwMs: 50_000,
    pmdStatus: 'ok',
    ...overrides
  };
}

function makeSanitizer(overrides: Partial<SanitizerReport> = {}): SanitizerReport {
  return {
    totalRawBeats: 120,
    validNnBeats: 118,
    validEpochPct: 98.3,
    epochRejected: false,
    typeACount: 1,
    typeBCount: 0,
    splineRepairedCount: 1,
    maxConsecutiveEctopic: 1,
    parabolicFitActive: true,
    ecgSampleRateHz: 130,
    prvDivergenceFlag: false,
    prvDivergenceRatio: 1.0,
    pvcCount: 0,
    turbulenceOnset: 0,
    turbulenceSlope: 0,
    hrtValid: false,
    bimodalFlag: false,
    negExpDecayTauMs: 42,
    ...overrides
  };
}

test('resolveAcquisitionProvenance never labels simulated streams as MEASURED hardware even with stale PMD stats', () => {
  const simWithStalePmd = resolveAcquisitionProvenance({
    isConnected: true,
    isSimulating: true,
    isOpticalGateActive: false,
    metrics: { batteryLevel: 95, temperature: 0, rssi: -55, ecgSampleRate: 130, accSampleRate: 200 },
    pmdStats: makePmd(),
    health: makeHealth()
  });

  assert.equal(simWithStalePmd.sourceKind, 'SIMULATOR');
  assert.equal(simWithStalePmd.isRealHardware, false);
  assert.equal(simWithStalePmd.metricProvenance, 'MODEL');
  assert.equal(simWithStalePmd.batteryPctMeasured, null);
  assert.equal(simWithStalePmd.ecgHzMeasured, null);
  assert.equal(simWithStalePmd.accHzMeasured, null);
  assert.equal(simWithStalePmd.transportPpsMeasured, null);
  assert.equal(simWithStalePmd.ecgHzNominalSim, 130);
  assert.equal(simWithStalePmd.accHzNominalSim, 200);
});

test('resolveAcquisitionProvenance classifies live Polar H10 PMD, BLE HRM, optical PPG, and standby accurately', () => {
  const pmd = resolveAcquisitionProvenance({
    isConnected: true,
    isSimulating: false,
    isOpticalGateActive: false,
    metrics: { batteryLevel: 80, temperature: 0, rssi: -60 },
    pmdStats: makePmd({ batteryLevel: 86, ecgSampleRate: 130, accSampleRate: 200, packetsPerSec: 11 }),
    health: makeHealth({ hrmPacketsPerSec: 1 })
  });
  assert.equal(pmd.sourceKind, 'POLAR_PMD');
  assert.equal(pmd.isRealHardware, true);
  assert.equal(pmd.metricProvenance, 'MEASURED');
  assert.equal(pmd.batteryPctMeasured, 86);
  assert.equal(pmd.ecgHzMeasured, 130);
  assert.equal(pmd.accHzMeasured, 200);
  assert.equal(pmd.transportPpsMeasured, 12);

  const bleOnly = resolveAcquisitionProvenance({
    isConnected: true,
    isSimulating: false,
    isOpticalGateActive: false,
    metrics: { batteryLevel: 72, temperature: 0, rssi: -70 },
    pmdStats: makePmd({ ecgActive: false, accActive: false, batteryLevel: null, ecgSampleRate: 0, accSampleRate: 0, packetsPerSec: 0 }),
    health: makeHealth({ hrmPacketsPerSec: 1 })
  });
  assert.equal(bleOnly.sourceKind, 'BLE_HRM');
  assert.equal(bleOnly.isRealHardware, true);
  assert.equal(bleOnly.batteryPctMeasured, 72);
  assert.equal(bleOnly.ecgHzMeasured, null);
  assert.equal(bleOnly.accHzMeasured, null);
  assert.equal(bleOnly.transportPpsMeasured, 1);

  const optical = resolveAcquisitionProvenance({
    isConnected: false,
    isSimulating: false,
    isOpticalGateActive: true
  });
  assert.equal(optical.sourceKind, 'OPTICAL_PPG');
  assert.equal(optical.isRealHardware, false);
  assert.equal(optical.metricProvenance, 'MODEL');

  const standby = resolveAcquisitionProvenance({
    isConnected: false,
    isSimulating: false,
    isOpticalGateActive: false
  });
  assert.equal(standby.sourceKind, 'STANDBY');
  assert.equal(standby.hasStream, false);
  assert.equal(standby.metricProvenance, undefined);
});

test('evaluateTelemetrySqi enters explicit warmup state before initial beats arrive instead of reporting fake 0% or 100%', () => {
  const prov = resolveAcquisitionProvenance({
    isConnected: true,
    isSimulating: false,
    isOpticalGateActive: false,
    pmdStats: makePmd(),
    health: makeHealth({ beatsLast60s: 2 })
  });

  const warm = evaluateTelemetrySqi({
    provenance: prov,
    rawSqi: 0,
    rrCount: 2,
    bpm: 0,
    health: makeHealth({ beatsLast60s: 2 }),
    nowMs: 100_500
  });

  assert.equal(warm.isWarmingUp, true);
  assert.equal(warm.grade, 'WARMING_UP');
  assert.equal(warm.sqi, null);
  assert.equal(warm.warmupBeats, 2);
  assert.equal(warm.warmupTargetBeats, TELEMETRY_WARMUP_BEATS);
  assert.equal(warm.signalGated, false);
});

test('evaluateTelemetrySqi engages SQI protection gate on epochRejected, >20% artifacts, poor contact, and detects stale streams', () => {
  const prov = resolveAcquisitionProvenance({
    isConnected: true,
    isSimulating: false,
    isOpticalGateActive: false,
    pmdStats: makePmd(),
    health: makeHealth()
  });

  // 1. Artifact rate > 0.20 caps inflated SQI and activates gate
  const highArt = evaluateTelemetrySqi({
    provenance: prov,
    rawSqi: 95,
    artifactRate: 0.26,
    rrCount: 50,
    bpm: 64,
    health: makeHealth(),
    nowMs: 100_500
  });
  assert.equal(highArt.signalGated, true);
  assert.equal(highArt.gateReason, 'HIGH_ARTIFACTS');
  assert.ok((highArt.sqi ?? 100) <= 74, `expected artifact-capped SQI <= 74, got ${highArt.sqi}`);
  assert.ok(highArt.effectiveArtifactRate > TELEMETRY_ARTIFACT_GATE_RATE);

  // 2. Explicit epochRejected gates immediately
  const rejected = evaluateTelemetrySqi({
    provenance: prov,
    rawSqi: 84,
    epochRejected: true,
    sanitizerReport: makeSanitizer({ epochRejected: true, validEpochPct: 76 }),
    rrCount: 90,
    bpm: 62,
    health: makeHealth(),
    nowMs: 100_500
  });
  assert.equal(rejected.signalGated, true);
  assert.equal(rejected.gateReason, 'EPOCH_REJECTED');

  // 3. Poor skin contact gates immediately and sets CRITICAL
  const poorContact = evaluateTelemetrySqi({
    provenance: prov,
    rawSqi: 85,
    rrCount: 40,
    bpm: 64,
    health: makeHealth({ contact: 'poor' }),
    nowMs: 100_500
  });
  assert.equal(poorContact.signalGated, true);
  assert.equal(poorContact.gateReason, 'POOR_CONTACT');
  assert.equal(poorContact.grade, 'CRITICAL');

  // 4. Stalled BLE stream (>8s since last RR beat) flags isStale
  const stale = evaluateTelemetrySqi({
    provenance: prov,
    rawSqi: 92,
    rrCount: 50,
    bpm: 64,
    health: makeHealth({ lastRrAt: 100_000 }),
    nowMs: 112_000
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.grade, 'STALE');
});

test('canPersistHardwareTelemetry strictly enforces real connected clean hardware only', () => {
  assert.equal(
    canPersistHardwareTelemetry({
      isConnected: true,
      isSimulating: false,
      signalGated: false,
      isStale: false,
      isWarmingUp: false
    }),
    true
  );

  // Must NEVER persist while simulating
  assert.equal(
    canPersistHardwareTelemetry({
      isConnected: true,
      isSimulating: true,
      signalGated: false
    }),
    false
  );

  // Must NEVER persist while disconnected
  assert.equal(
    canPersistHardwareTelemetry({
      isConnected: false,
      isSimulating: false,
      signalGated: false
    }),
    false
  );

  // Must NEVER persist while SQI-gated, stale, or warming up
  assert.equal(
    canPersistHardwareTelemetry({ isConnected: true, isSimulating: false, signalGated: true }),
    false
  );
  assert.equal(
    canPersistHardwareTelemetry({ isConnected: true, isSimulating: false, signalGated: false, isStale: true }),
    false
  );
  assert.equal(
    canPersistHardwareTelemetry({ isConnected: true, isSimulating: false, signalGated: false, isWarmingUp: true }),
    false
  );
});

test('evaluateSignalCheck scores 30 s HRV-grade hardware runs and rejects simulator/disconnected/noisy runs', () => {
  const cleanSamples = Array.from({ length: 30 }, () => ({
    sqi: 94,
    artifactPct: 1.2,
    contact: 'good' as const,
    gated: false
  }));

  const passRes = evaluateSignalCheck({
    samples: cleanSamples,
    gaps: 0,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(passRes.pass, true);
  assert.equal(passRes.reasons.length, 0);
  assert.equal(Math.round(passRes.meanSqi), 94);

  const simRes = evaluateSignalCheck({
    samples: cleanSamples,
    gaps: 0,
    isConnected: true,
    isSimulating: true
  });
  assert.equal(simRes.pass, false);
  assert.equal(simRes.aborted, true);

  const noisySamples = Array.from({ length: 30 }, (_, i) => ({
    sqi: i < 15 ? 72 : 82,
    artifactPct: i === 10 ? 8.5 : 1.0,
    contact: i < 6 ? ('poor' as const) : ('good' as const),
    gated: i < 5
  }));
  const failRes = evaluateSignalCheck({
    samples: noisySamples,
    gaps: 2,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(failRes.pass, false);
  assert.ok(failRes.reasons.length >= 4, `expected multiple failure reasons, got ${failRes.reasons.join('; ')}`);
});

test('summarizeStreamHistory computes accurate 60 s aggregates and counts dropout and gated seconds', () => {
  const samples: TelemetryHistorySample[] = [
    { t: 1000, sqi: null, pps: null, gated: false, source: 'STANDBY' },
    { t: 2000, sqi: 90, pps: 12, gated: false, source: 'POLAR_PMD' },
    { t: 3000, sqi: 80, pps: 14, gated: false, source: 'POLAR_PMD' },
    { t: 4000, sqi: 40, pps: 0, gated: true, source: 'POLAR_PMD' },
    { t: 5000, sqi: 90, pps: 10, gated: false, source: 'POLAR_PMD' }
  ];

  const summary = summarizeStreamHistory(samples);
  assert.equal(summary.activeSamples, 4);
  assert.equal(summary.meanSqi, 75);
  assert.equal(summary.minSqi, 40);
  assert.equal(summary.goodSharePct, 75);
  assert.equal(summary.gatedSeconds, 1);
  assert.equal(summary.dropoutSeconds, 1);
  assert.equal(summary.meanPps, 9);
  assert.equal(summary.peakPps, 14);
});

test('computeClockLinkHealth grades PMD crystal lock, jitter, clipping, and rejects simulator data', () => {
  const locked = computeClockLinkHealth(makePmd(), true);
  assert.equal(locked.grade, 'LOCKED_LOW_JITTER');
  assert.equal(locked.hwClockLocked, true);
  assert.equal(locked.accRangeG, 2);

  const jittery = computeClockLinkHealth(makePmd({ bleJitterMs: 32 }), true);
  assert.equal(jittery.grade, 'ELEVATED_JITTER');

  const clipped = computeClockLinkHealth(makePmd({ accClippedSamples: 3 }), true);
  assert.equal(clipped.grade, 'CLIPPING_WARNING');

  const simulated = computeClockLinkHealth(makePmd(), false);
  assert.equal(simulated.grade, 'UNAVAILABLE');
  assert.equal(simulated.hwClockLocked, false);
});

test('SQI drop hysteresis and R-R gap transitions avoid event spam', () => {
  const enter = updateSqiDropHysteresis(false, 48, true);
  assert.equal(enter.nextLow, true);
  assert.equal(enter.triggeredDrop, true);

  // Staying between 50 and 59 keeps alert open without re-triggering
  const hold = updateSqiDropHysteresis(true, 55, true);
  assert.equal(hold.nextLow, true);
  assert.equal(hold.triggeredDrop, false);
  assert.equal(hold.recovered, false);

  // Reaching 60 clears hysteresis
  const recover = updateSqiDropHysteresis(true, 62, true);
  assert.equal(recover.nextLow, false);
  assert.equal(recover.recovered, true);

  // R-R gap fires once on >2000ms for real hardware only
  const g1 = detectRrGapTransition(false, true, 10_000, 12_500);
  assert.equal(g1.nextGapOpen, true);
  assert.equal(g1.triggeredGap, true);
  const g2 = detectRrGapTransition(true, true, 10_000, 13_500);
  assert.equal(g2.nextGapOpen, true);
  assert.equal(g2.triggeredGap, false);
  const gSim = detectRrGapTransition(false, false, 10_000, 15_000);
  assert.equal(gSim.triggeredGap, false);
});

test('computeEffectiveArtifactRate reconciles normalized rate, legacy pct, and sanitizer validEpochPct', () => {
  assert.ok(Math.abs(computeEffectiveArtifactRate({ artifactRate: 0.12, artifactPct: 5 }) - 0.12) < 1e-6);
  assert.ok(Math.abs(computeEffectiveArtifactRate({ artifactPct: 24 }) - 0.24) < 1e-6);
  assert.ok(
    Math.abs(
      computeEffectiveArtifactRate({
        artifactPct: 2,
        sanitizerReport: makeSanitizer({ totalRawBeats: 100, validEpochPct: 75 })
      }) - 0.25
    ) < 1e-6
  );
});

test('buildTelemetryExportPayload encodes unambiguous real vs simulated provenance', () => {
  const prov = resolveAcquisitionProvenance({
    isConnected: false,
    isSimulating: true,
    isOpticalGateActive: false
  });
  const sqiEval = evaluateTelemetrySqi({
    provenance: prov,
    rawSqi: 98,
    rrCount: 40,
    bpm: 64
  });
  const payload = buildTelemetryExportPayload({
    timestampIso: '2026-01-01T00:00:00.000Z',
    provenance: prov,
    simPreset: 'RESONANCE_FLOW',
    sqiEval,
    clockHealth: computeClockLinkHealth(null, false),
    summary: summarizeStreamHistory([]),
    bpm: 64,
    rrCount: 40,
    contact: 'unknown',
    health: makeHealth(),
    sanitizerReport: null,
    lastSetupCheck: null,
    lastVerifiedHardwareCheck: null,
    events: []
  }) as { provenance: Record<string, unknown>; stream: Record<string, unknown> };

  assert.equal(payload.provenance.sourceKind, 'SIMULATOR');
  assert.equal(payload.provenance.isRealHardware, false);
  assert.equal(payload.provenance.metricProvenance, 'MODEL');
  assert.equal(payload.provenance.simPreset, 'RESONANCE_FLOW');
  assert.equal(payload.stream.ecgHzMeasured, false);
  assert.equal(payload.stream.transportPktPerSec, null);
});
