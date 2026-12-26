import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeDailyBodyClockSummary,
  computeStrataPuritySummary,
  formatClockHour12
} from '../components/modules/strata/strataIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/strata/StrataIntuitiveBento.tsx');

test('computeStrataPuritySummary computes QRS + SLOPE purity and muscle stillness', () => {
  const pure = computeStrataPuritySummary({
    sourceMode: 'POLAR_PMD_130HZ',
    hasLiveSignal: true,
    isWarmingUp: false,
    warmupProgress: 1,
    sqiGated: false,
    isStale: false,
    shares: { QRS: 0.56, SLOPE: 0.24, SLOW: 0.14, SURFACE: 0.06 },
    emgIndex: 12
  });
  assert.equal(pure.heartbeatPurityPct, 80);
  assert.equal(pure.muscleStillnessPct, 88);
  assert.equal(pure.tierLabel, 'Pure Signal');
  assert.equal(pure.tierTone, 'teal');

  const tense = computeStrataPuritySummary({
    sourceMode: 'POLAR_PMD_130HZ',
    hasLiveSignal: true,
    isWarmingUp: false,
    warmupProgress: 1,
    sqiGated: false,
    isStale: false,
    shares: { QRS: 0.32, SLOPE: 0.18, SLOW: 0.15, SURFACE: 0.35 },
    emgIndex: 55
  });
  assert.equal(tense.heartbeatPurityPct, 50);
  assert.equal(tense.muscleStillnessPct, 45);
  assert.equal(tense.tierLabel, 'Tense Muscles');
  assert.equal(tense.tierTone, 'amber');
});

test('computeStrataPuritySummary returns null on BLE_HRM_RR_ONLY straps', () => {
  const rrOnly = computeStrataPuritySummary({
    sourceMode: 'BLE_HRM_RR_ONLY',
    hasLiveSignal: false,
    isWarmingUp: false,
    warmupProgress: 0,
    sqiGated: false,
    isStale: false,
    shares: null,
    emgIndex: 0
  });
  assert.equal(rrOnly.heartbeatPurityPct, null);
  assert.equal(rrOnly.muscleStillnessPct, null);
  assert.equal(rrOnly.tierLabel, 'Beat-Timing Sensor');
});

test('formatClockHour12 and computeDailyBodyClockSummary format hours and gate sparse data', () => {
  assert.equal(formatClockHour12(3.5), '3:30 AM');
  assert.equal(formatClockHour12(12), '12:00 PM');
  assert.equal(formatClockHour12(0), '12:00 AM');
  assert.equal(formatClockHour12(23.99), '11:59 PM');

  const sparse = computeDailyBodyClockSummary({
    ready: true,
    rSquared: 0.85,
    amplitude24h: 12,
    acrophase24hHours: 3.5,
    circadianStatus: 'ROBUST_RHYTHM',
    epochCount: 3
  });
  assert.equal(sparse.dailyRhythmPct, null);
  assert.equal(sparse.tierLabel, 'Needs More Check-Ins');

  const robust = computeDailyBodyClockSummary({
    ready: true,
    rSquared: 0.86,
    amplitude24h: 14,
    acrophase24hHours: 3.5,
    circadianStatus: 'ROBUST_RHYTHM',
    epochCount: 24
  });
  assert.equal(robust.dailyRhythmPct, 86);
  assert.equal(robust.peakCalmTime, '3:30 AM');
  assert.equal(robust.swingMs, 28);
  assert.equal(robust.tierLabel, 'Strong Rhythm');

  assert.doesNotMatch(robust.statusLine, /\b(Cosinor|Mesor|Acrophase|CUSUM|Morlet|Nyquist)\b/i);

  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  const jsxSection = src.slice(src.indexOf('return ('));
  assert.doesNotMatch(jsxSection, /title="[^"]*(Cosinor|Mesor|Acrophase|CUSUM|Morlet|Nyquist)[^"]*"/i);
  assert.doesNotMatch(jsxSection, /caption="[^"]*(Cosinor|Mesor|Acrophase|CUSUM|Morlet|Nyquist)[^"]*"/i);
  assert.doesNotMatch(jsxSection, /EXPLORATORY/);
});
