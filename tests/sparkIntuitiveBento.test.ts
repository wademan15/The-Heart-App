import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSparkIntuitiveCoaching,
  computeSparkIntuitiveSummary
} from '../components/modules/spark/sparkIntuitiveCanvas.ts';
import type { SparkGateState } from '../services/sparkDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/spark/SparkIntuitiveBento.tsx');

const baseGate: SparkGateState = {
  sourceMode: 'POLAR_H10_DUAL',
  hasBothRawStreams: true,
  isSimulating: false,
  isConnected: true,
  isRealHardware: true,
  hwClockLocked: true,
  deviceName: 'Polar H10',
  ecgSampleRateHz: 130,
  accSampleRateHz: 200,
  phase: 'TRACKING',
  sqiGated: false,
  sqiReason: null,
  rrArtifactRate: 0,
  beatRejectRate: 0,
  effectiveArtifactRate: 0,
  isStale: false,
  pepAvailable: true,
  pepMs: 112,
  rAoMs: 78,
  qOnsetMs: 34,
  meanRrMs: 950,
  pepRrPct: 11.8,
  quality: 86,
  beatsUsed: 12,
  rejectedRecent: 0,
  warmupBeats: 12,
  warmupPct: 100,
  canCalibrate: true,
  canPersistHardware: true,
  canLogToMemory: true
};

test('computeSparkIntuitiveSummary maps calm delay and flags RR-only straps', () => {
  const ready = computeSparkIntuitiveSummary({
    gate: baseGate,
    zScore: 1.2,
    slope: 1.1,
    activeBaseline: null,
    calibActive: false,
    calibRemainingSec: 0
  });
  assert.equal(ready.ready, true);
  assert.ok(ready.relaxedPacingPct !== null && ready.relaxedPacingPct >= 68);
  assert.equal(ready.tierLabel, 'Long Gap', 'without a saved rest it only says what the gap is');
  const quick = computeSparkIntuitiveSummary({
    gate: { ...baseGate, pepMs: 84 },
    zScore: null,
    slope: 0,
    activeBaseline: null,
    calibActive: false,
    calibRemainingSec: 0
  });
  assert.equal(quick.tierLabel, 'Short Gap');
  assert.notEqual(quick.tierTone, 'amber', 'no alarm before the person has a rest to compare with');
  assert.equal(ready.directionValue, 'Settling Down');
  assert.equal(ready.gapValue, '112 ms');

  const rrOnly = computeSparkIntuitiveSummary({
    gate: { ...baseGate, sourceMode: 'BLE_HRM_RR_ONLY', hasBothRawStreams: false, phase: 'UNAVAILABLE', pepAvailable: false, pepMs: null },
    zScore: null,
    slope: null,
    activeBaseline: null,
    calibActive: false,
    calibRemainingSec: 0
  });
  assert.equal(rrOnly.sensorUnsupported, true);
  assert.equal(rrOnly.relaxedPacingPct, null);
  assert.equal(rrOnly.tierLabel, 'Dual Stream Needed');
});

test('SparkIntuitiveBento hides technical PEP/EMD/SQI/PMD acronyms', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /\b(PEP|EMD|PMD|SQI|SCG|ECG|ACC|ODE)\b/);
  assert.match(src, /<IntuitiveCommandBar/);
  assert.match(src, /IntuitiveSensorFallbackCard/);

  const coaching = buildSparkIntuitiveCoaching({
    gate: baseGate,
    zScore: 0.4,
    slope: 0.2,
    summary: computeSparkIntuitiveSummary({
      gate: baseGate,
      zScore: 0.4,
      slope: 0.2,
      activeBaseline: null,
      calibActive: false,
      calibRemainingSec: 0
    }),
    calibActive: false,
    calibRemainingSec: 0,
    isFrozen: false,
    pacerRunning: false
  });
  assert.doesNotMatch(coaching.text, /\b(PEP|EMD|PMD|SQI|SCG|ECG|ACC)\b/);
});
