import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLoopIntuitiveCoachingLine,
  computeLoopIntuitiveSummary
} from '../components/modules/loop/loopIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/loop/LoopIntuitiveBento.tsx');

test('computeLoopIntuitiveSummary returns null on Beat #1 without saved reference', () => {
  const firstBeat = computeLoopIntuitiveSummary({
    sourceMode: 'POLAR_PMD',
    isFresh: true,
    isWarmingUp: false,
    warmupPct: 100,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    consistency: 100,
    openness: 64,
    beats: 1,
    oddCount: 0,
    hasSavedTemplate: false,
    isDemoRefActive: false
  });
  assert.equal(firstBeat.loopMatchPct, null);
  assert.equal(firstBeat.tierLabel, 'Building');
  assert.equal(firstBeat.steadyBeatPct, 100);
});

test('computeLoopIntuitiveSummary returns clamped match when beats >= 2 or template exists', () => {
  const steady = computeLoopIntuitiveSummary({
    sourceMode: 'POLAR_PMD',
    isFresh: true,
    isWarmingUp: false,
    warmupPct: 100,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    consistency: 94.4,
    openness: 72.1,
    beats: 12,
    oddCount: 1,
    hasSavedTemplate: false,
    isDemoRefActive: false
  });
  assert.equal(steady.loopMatchPct, 94);
  assert.equal(steady.steadyBeatPct, 92);
  assert.equal(steady.opennessPct, 72);
  assert.equal(steady.tierLabel, 'Tight Match');

  const withTpl = computeLoopIntuitiveSummary({
    sourceMode: 'POLAR_PMD',
    isFresh: true,
    isWarmingUp: false,
    warmupPct: 100,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    consistency: 120,
    openness: 50,
    beats: 1,
    oddCount: 0,
    hasSavedTemplate: true,
    isDemoRefActive: false
  });
  assert.equal(withTpl.loopMatchPct, 100);
});

test('computeLoopIntuitiveSummary gates BLE_HRM RR-only straps and keeps copy plain', () => {
  const rrOnly = computeLoopIntuitiveSummary({
    sourceMode: 'BLE_HRM',
    isFresh: false,
    isWarmingUp: false,
    warmupPct: 0,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    consistency: 90,
    openness: 50,
    beats: 0,
    oddCount: 0,
    hasSavedTemplate: false,
    isDemoRefActive: false
  });
  assert.equal(rrOnly.loopMatchPct, null);
  assert.equal(rrOnly.tierLabel, 'Beat-Timing Sensor');

  const line = buildLoopIntuitiveCoachingLine({
    sourceMode: 'BLE_HRM',
    isFresh: false,
    isWarmingUp: false,
    warmupPct: 0,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    consistency: null,
    openness: null,
    beats: 0,
    oddCount: 0,
    hasSavedTemplate: false,
    isDemoRefActive: false
  });
  assert.doesNotMatch(line, /\b(Takens|VCG|tau|130 Hz|rho)\b/i);

  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /tau\s+\d+\s*ms/i);
  assert.doesNotMatch(src, /Baselli/i);
});
