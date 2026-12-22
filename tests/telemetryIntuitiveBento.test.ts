import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelemetryIntuitiveCoaching,
  computeTelemetryIntuitiveSummary
} from '../components/modules/telemetry/telemetryIntuitiveCanvas.ts';

const CLINICAL_LEAK_RE = /\b(0x2A37|0x180F|SQI|GATT|PMD|ODE|XTAL|NN)\b/;

test('computeTelemetryIntuitiveSummary covers live Polar H10, BLE HRM, Optical PPG, Simulator, Standby, warmup, stale, and poor contact', () => {
  const live = computeTelemetryIntuitiveSummary({
    hasStream: true,
    isRealHardware: true,
    sourceKind: 'POLAR_PMD',
    deviceName: 'Polar H10',
    batteryPctMeasured: 88,
    ecgHzMeasured: 130,
    accHzMeasured: 200,
    ecgHzNominalSim: null,
    isWarmingUp: false,
    warmupPct: 100,
    isStale: false,
    sqi: 96,
    effectiveArtifactPct: 1,
    goodSharePct: 95,
    contactPoor: false,
    signalGated: false,
    contact: 'good',
    bpm: 64,
    beatCount: 64,
    hasWebBluetooth: true
  });
  assert.equal(live.clarityPct, Math.round(0.6 * 96 + 0.25 * 99 + 0.15 * 95));
  assert.equal(live.tierLabel, 'Crystal Clear');
  assert.equal(live.tierTone, 'teal');
  assert.equal(live.dialCaption, 'SIGNAL CLARITY');
  assert.equal(live.contactDisplay, 'Good Contact');
  assert.match(live.contactSub, /Polar H10.*Battery 88%/);
  assert.equal(live.flowDisplay, '130 & 200/sec');

  const hrmOnly = computeTelemetryIntuitiveSummary({
    hasStream: true,
    isRealHardware: true,
    sourceKind: 'BLE_HRM',
    deviceName: 'HR Strap',
    batteryPctMeasured: null,
    ecgHzMeasured: null,
    accHzMeasured: null,
    ecgHzNominalSim: null,
    isWarmingUp: false,
    warmupPct: 100,
    isStale: false,
    sqi: 78,
    effectiveArtifactPct: 6,
    goodSharePct: 72,
    contactPoor: false,
    signalGated: false,
    contact: 'unsupported',
    bpm: 61,
    beatCount: 58,
    hasWebBluetooth: true
  });
  assert.equal(hrmOnly.tierLabel, 'Steady Signal');
  assert.equal(hrmOnly.contactDisplay, 'Strap Linked');
  assert.equal(hrmOnly.flowDisplay, '61 bpm stream');

  const optical = computeTelemetryIntuitiveSummary({
    hasStream: true,
    isRealHardware: false,
    sourceKind: 'OPTICAL_PPG',
    deviceName: 'Optical Camera PPG',
    batteryPctMeasured: null,
    ecgHzMeasured: null,
    accHzMeasured: null,
    ecgHzNominalSim: null,
    isWarmingUp: false,
    warmupPct: 100,
    isStale: false,
    sqi: 82,
    effectiveArtifactPct: 4,
    goodSharePct: 80,
    contactPoor: false,
    signalGated: false,
    contact: 'unknown',
    bpm: 68,
    beatCount: 40,
    hasWebBluetooth: true
  });
  assert.equal(optical.dialCaption, 'CAMERA PULSE');
  assert.equal(optical.tierLabel, 'Camera Pulse');

  const sim = computeTelemetryIntuitiveSummary({
    hasStream: true,
    isRealHardware: false,
    sourceKind: 'SIMULATOR',
    deviceName: 'ODE Physiological Simulator',
    batteryPctMeasured: null,
    ecgHzMeasured: null,
    accHzMeasured: null,
    ecgHzNominalSim: 130,
    isWarmingUp: false,
    warmupPct: 100,
    isStale: false,
    sqi: 95,
    effectiveArtifactPct: 0,
    goodSharePct: 100,
    contactPoor: false,
    signalGated: false,
    contact: 'unknown',
    bpm: 62,
    beatCount: 50,
    hasWebBluetooth: true
  });
  assert.equal(sim.dialCaption, 'DEMO SIGNAL');
  assert.equal(sim.tierLabel, 'Demo Signal');
  assert.equal(sim.contactDisplay, 'Demo Heart');
  assert.equal(sim.flowDisplay, 'Demo 130/sec');

  const standby = computeTelemetryIntuitiveSummary({
    hasStream: false,
    isRealHardware: false,
    sourceKind: 'STANDBY',
    deviceName: 'No Sensor Connected',
    batteryPctMeasured: null,
    ecgHzMeasured: null,
    accHzMeasured: null,
    ecgHzNominalSim: null,
    isWarmingUp: false,
    warmupPct: 0,
    isStale: false,
    sqi: null,
    effectiveArtifactPct: 0,
    goodSharePct: null,
    contactPoor: false,
    signalGated: false,
    contact: 'unknown',
    bpm: 0,
    beatCount: 0,
    hasWebBluetooth: true
  });
  assert.equal(standby.clarityPct, null);
  assert.equal(standby.dialCaption, 'STRAP CHECK');
  assert.equal(standby.tierLabel, 'No Strap');

  const warmup = computeTelemetryIntuitiveSummary({
    hasStream: true,
    isRealHardware: true,
    sourceKind: 'POLAR_PMD',
    deviceName: 'Polar H10',
    batteryPctMeasured: 80,
    ecgHzMeasured: 130,
    accHzMeasured: 200,
    ecgHzNominalSim: null,
    isWarmingUp: true,
    warmupPct: 60,
    isStale: false,
    sqi: null,
    effectiveArtifactPct: 0,
    goodSharePct: null,
    contactPoor: false,
    signalGated: false,
    contact: 'good',
    bpm: 64,
    beatCount: 3,
    hasWebBluetooth: true
  });
  assert.equal(warmup.clarityPct, 60);
  assert.equal(warmup.dialCaption, 'WARMING UP');

  const poorContact = computeTelemetryIntuitiveSummary({
    hasStream: true,
    isRealHardware: true,
    sourceKind: 'POLAR_PMD',
    deviceName: 'Polar H10',
    batteryPctMeasured: 75,
    ecgHzMeasured: 130,
    accHzMeasured: 200,
    ecgHzNominalSim: null,
    isWarmingUp: false,
    warmupPct: 100,
    isStale: false,
    sqi: 40,
    effectiveArtifactPct: 28,
    goodSharePct: 30,
    contactPoor: true,
    signalGated: true,
    contact: 'poor',
    bpm: 64,
    beatCount: 20,
    hasWebBluetooth: true
  });
  assert.equal(poorContact.tierLabel, 'Check Contact');
  assert.equal(poorContact.tierTone, 'rose');
  assert.equal(poorContact.contactDisplay, 'Adjust Strap');

  const stale = computeTelemetryIntuitiveSummary({
    hasStream: true,
    isRealHardware: true,
    sourceKind: 'POLAR_PMD',
    deviceName: 'Polar H10',
    batteryPctMeasured: 75,
    ecgHzMeasured: null,
    accHzMeasured: null,
    ecgHzNominalSim: null,
    isWarmingUp: false,
    warmupPct: 100,
    isStale: true,
    sqi: 80,
    effectiveArtifactPct: 0,
    goodSharePct: 80,
    contactPoor: false,
    signalGated: false,
    contact: 'unknown',
    bpm: 0,
    beatCount: 0,
    hasWebBluetooth: true
  });
  assert.equal(stale.clarityPct, null);
  assert.equal(stale.tierLabel, 'Signal Paused');
});

test('buildTelemetryIntuitiveCoaching produces calm plain language with zero clinical leaks', () => {
  const base = {
    hasStream: true,
    isRealHardware: true,
    sourceKind: 'POLAR_PMD' as const,
    deviceName: 'Polar H10',
    isWarmingUp: false,
    warmupBeats: 5,
    warmupTargetBeats: 5,
    isStale: false,
    contactPoor: false,
    signalGated: false,
    sqi: 96,
    effectiveArtifactPct: 1,
    checkState: 'idle' as const,
    checkElapsedSec: 0,
    checkTotalSec: 30,
    checkPass: null
  };

  const cases = [
    buildTelemetryIntuitiveCoaching({ ...base, checkState: 'running', checkElapsedSec: 12 }),
    buildTelemetryIntuitiveCoaching({ ...base, checkState: 'done', checkPass: true }),
    buildTelemetryIntuitiveCoaching({ ...base, checkState: 'done', checkPass: false }),
    buildTelemetryIntuitiveCoaching({ ...base, hasStream: false, isRealHardware: false, sourceKind: 'STANDBY' }),
    buildTelemetryIntuitiveCoaching({ ...base, isWarmingUp: true, warmupBeats: 3 }),
    buildTelemetryIntuitiveCoaching({ ...base, isStale: true }),
    buildTelemetryIntuitiveCoaching({ ...base, contactPoor: true }),
    buildTelemetryIntuitiveCoaching({ ...base, signalGated: true, effectiveArtifactPct: 24 }),
    buildTelemetryIntuitiveCoaching({ ...base, isRealHardware: false, sourceKind: 'SIMULATOR', sqi: 95 }),
    buildTelemetryIntuitiveCoaching({ ...base, isRealHardware: false, sourceKind: 'OPTICAL_PPG' }),
    buildTelemetryIntuitiveCoaching(base),
    buildTelemetryIntuitiveCoaching({ ...base, sqi: 68 })
  ];

  for (const c of cases) {
    assert.ok(c.text.length > 12);
    assert.equal(CLINICAL_LEAK_RE.test(c.text), false, `Clinical leak found in: ${c.text}`);
  }
});
