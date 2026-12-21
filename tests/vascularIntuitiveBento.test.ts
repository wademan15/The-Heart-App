import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildVascularIntuitiveCoaching,
  computeVascularIntuitiveSummary
} from '../components/modules/vascular/vascularIntuitiveCanvas.ts';
import type { VascularGateResult } from '../services/vascularDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/vascular/VascularIntuitiveBento.tsx');

const baseGate: VascularGateResult = {
  stage: 'TRACKING',
  isRealHardware: true,
  isDemoOrDisconnected: false,
  thermalCooling: false,
  effectiveArtifactRate: 0,
  sqiLow: false,
  signalNoisy: false,
  isIdle: false,
  signalOk: true,
  baselineReady: true,
  warmupBeats: 16,
  warmupPct: 100,
  anchorAgeMs: 3600000,
  anchorAgeHours: 1,
  anchorValid: false,
  anchorExpired: false,
  isCalibrated: false,
  canShowMmHg: false,
  canLockCuff: true,
  canPersistHardware: true,
  directProvenance: 'MEASURED',
  pwvProvenance: 'MODEL',
  bpProvenance: 'MODEL'
};

test('computeVascularIntuitiveSummary strictly suppresses mmHg unless canShowMmHg is true', () => {
  const uncalibrated = computeVascularIntuitiveSummary({
    gate: { ...baseGate, canShowMmHg: false, isCalibrated: false },
    sqi: 84,
    perfusion: 2.3,
    primaryTransitMs: 215,
    primaryDeltaMs: 4.2,
    pwv: 6.4,
    sys: 122,
    dia: 78
  });
  assert.equal(uncalibrated.tile2Title, 'FINGERTIP PULSE STRENGTH');
  assert.equal(uncalibrated.tile2Value.includes('mmHg'), false);
  assert.equal(uncalibrated.tile2Value, '2.3% warmth');
  assert.equal(uncalibrated.shiftValue, '+4.2 ms');
  assert.ok(uncalibrated.vesselEasePct !== null && uncalibrated.vesselEasePct >= 70);

  const calibrated = computeVascularIntuitiveSummary({
    gate: { ...baseGate, canShowMmHg: true, isCalibrated: true, anchorValid: true },
    sqi: 84,
    perfusion: 2.3,
    primaryTransitMs: 215,
    primaryDeltaMs: 4.2,
    pwv: 6.4,
    sys: 122,
    dia: 78
  });
  assert.equal(calibrated.tile2Title, 'CUFF-MATCHED ESTIMATE');
  assert.equal(calibrated.tile2Value, '122/78 mmHg');
});

test('VascularIntuitiveBento keeps camera CTA top-first and hides PAT/PTT/PWV/PPG jargon', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.match(src, /<IntuitiveCommandBar/);
  assert.match(src, /Start Fingertip Camera/);
  assert.match(src, /Match to Cuff/);
  assert.doesNotMatch(src, /\b(PAT|PTT|PWV|PPG|SQI|ECG|PMD)\b/);

  const coaching = buildVascularIntuitiveCoaching({
    gate: baseGate,
    primaryDeltaMs: 4.0,
    summary: computeVascularIntuitiveSummary({
      gate: baseGate,
      sqi: 84,
      perfusion: 2.3,
      primaryTransitMs: 215,
      primaryDeltaMs: 4.0,
      pwv: 6.4,
      sys: 122,
      dia: 78
    }),
    isFrozen: false,
    pacerRunning: false,
    isCameraActive: true
  });
  assert.doesNotMatch(coaching.text, /\b(PAT|PTT|PWV|PPG|SQI|ECG|PMD)\b/);
});
