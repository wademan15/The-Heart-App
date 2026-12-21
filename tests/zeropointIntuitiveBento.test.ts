import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildZeroPointIntuitiveCoaching,
  computeZeroPointIntuitiveSummary
} from '../components/modules/zeropoint/zeropointIntuitiveCanvas.ts';
import type { ZeroPointEvaluation, ZeroPointProvenance } from '../services/zeropointDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/zeropoint/ZeroPointIntuitiveBento.tsx');

const baseProv: ZeroPointProvenance = {
  sourceMode: 'LIVE_PMD_FULL',
  canMeasureEcg: true,
  canMeasureAcc: true,
  isSqiGated: false,
  isStale: false,
  artifactPct: 0,
  canPersistRecords: true,
  ecgProvenance: 'MEASURED',
  accProvenance: 'MEASURED'
};

const baseEval: ZeroPointEvaluation = {
  lockState: 'LOCKED',
  isLocked: true,
  isWarmingUp: false,
  warmupProgress: 1,
  warmupBeatsRemaining: 0,
  isHighBpm: false,
  refraction: 12,
  vacuumScore: 88,
  electricalStillness: 92,
  mechanicalStillness: 95,
  diastoleMs: 420,
  diastoleDutyPct: 44,
  noiseUv: 9.2,
  afeFloorUv: 8.0,
  excessNoiseUv: 1.2,
  liveBpm: 60,
  limitingChannel: 'BALANCED',
  streakEligible: true
};

test('computeZeroPointIntuitiveSummary reports Deep Stillness and flags RR-only straps', () => {
  const locked = computeZeroPointIntuitiveSummary({
    evalState: baseEval,
    provenance: baseProv,
    streakSec: 45,
    bestDisplayStreak: 90
  });
  assert.equal(locked.ready, true);
  assert.equal(locked.restStillnessPct, 88);
  assert.equal(locked.tierLabel, 'Deep Stillness');
  assert.equal(locked.windowValue, '420 ms');
  assert.equal(locked.streakValue, '0:45');

  const rrOnly = computeZeroPointIntuitiveSummary({
    evalState: { ...baseEval, lockState: 'NO_ECG', isLocked: false, streakEligible: false },
    provenance: { ...baseProv, sourceMode: 'RR_ONLY_UNSUPPORTED', canMeasureEcg: false },
    streakSec: 0,
    bestDisplayStreak: 0
  });
  assert.equal(rrOnly.sensorUnsupported, true);
  assert.equal(rrOnly.restStillnessPct, null);
  assert.equal(rrOnly.tierLabel, 'Raw Wave Needed');
});

test('ZeroPointIntuitiveBento hides technical TP/PMD/ECG/ACC/SQI/ODE jargon', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /\b(TP|PMD|ECG|ACC|SQI|ODE|AFE|RMS|Bazett|Bentov)\b/);
  assert.match(src, /<IntuitiveCommandBar/);
  assert.match(src, /IntuitiveSensorFallbackCard/);

  const coaching = buildZeroPointIntuitiveCoaching({
    evalState: baseEval,
    provenance: baseProv,
    summary: computeZeroPointIntuitiveSummary({
      evalState: baseEval,
      provenance: baseProv,
      streakSec: 45,
      bestDisplayStreak: 90
    }),
    isFrozen: false,
    pacerRunning: false
  });
  assert.doesNotMatch(coaching.text, /\b(TP|PMD|ECG|ACC|SQI|ODE|AFE|RMS|Bazett|Bentov)\b/);
});
