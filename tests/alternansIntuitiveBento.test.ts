import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAlternansIntuitiveCoachingLine,
  computeAlternansSteadinessSummary,
  computeTrendPointSteadinessPct
} from '../components/modules/alternans/alternansIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/alternans/AlternansIntuitiveBento.tsx');

test('computeAlternansSteadinessSummary classifies Rock Steady, Mostly Steady, and Uneven Recovery', () => {
  const rock = computeAlternansSteadinessSummary({
    gateOpen: true,
    sourceMode: 'POLAR_PMD_130HZ',
    phase: 'TRACKING',
    sqiGated: false,
    isStale: false,
    cleanTracking: true,
    deltaUv: 4,
    noiseUv: 4,
    kScore: 0.9,
    progress: 1,
    validBeats: 48,
    respAliasingAtRisk: false
  });
  assert.equal(rock.steadinessPct, 100);
  assert.equal(rock.tierLabel, 'Rock Steady');
  assert.equal(rock.tierTone, 'teal');

  const mostly = computeAlternansSteadinessSummary({
    gateOpen: true,
    sourceMode: 'POLAR_PMD_130HZ',
    phase: 'TRACKING',
    sqiGated: false,
    isStale: false,
    cleanTracking: true,
    deltaUv: 14,
    noiseUv: 4,
    kScore: 2.1,
    progress: 1,
    validBeats: 48,
    respAliasingAtRisk: false
  });
  assert.ok(mostly.steadinessPct !== null && mostly.steadinessPct >= 65 && mostly.steadinessPct <= 87);
  assert.equal(mostly.tierLabel, 'Mostly Steady');

  const uneven = computeAlternansSteadinessSummary({
    gateOpen: true,
    sourceMode: 'POLAR_PMD_130HZ',
    phase: 'TRACKING',
    sqiGated: false,
    isStale: false,
    cleanTracking: true,
    deltaUv: 28,
    noiseUv: 4,
    kScore: 4.5,
    progress: 1,
    validBeats: 48,
    respAliasingAtRisk: false
  });
  assert.ok(uneven.steadinessPct !== null && uneven.steadinessPct < 65 && uneven.steadinessPct >= 0);
  assert.equal(uneven.tierLabel, 'Uneven Recovery');
});

test('computeAlternansSteadinessSummary returns null for ACQUIRING, RR-only, and SQI-gated states', () => {
  const acq = computeAlternansSteadinessSummary({
    gateOpen: true,
    sourceMode: 'POLAR_PMD_130HZ',
    phase: 'ACQUIRING',
    sqiGated: false,
    isStale: false,
    cleanTracking: false,
    deltaUv: 0,
    noiseUv: 0,
    kScore: 0,
    progress: 0.4,
    validBeats: 10,
    respAliasingAtRisk: false
  });
  assert.equal(acq.steadinessPct, null);
  assert.equal(acq.tierLabel, 'Collecting Beats');

  const rrOnly = computeAlternansSteadinessSummary({
    gateOpen: false,
    sourceMode: 'BLE_HRM_RR_ONLY',
    phase: 'IDLE',
    sqiGated: false,
    isStale: false,
    cleanTracking: false,
    deltaUv: 0,
    noiseUv: 0,
    kScore: 0,
    progress: 0,
    validBeats: 0,
    respAliasingAtRisk: false
  });
  assert.equal(rrOnly.steadinessPct, null);
  assert.equal(rrOnly.tierLabel, 'Beat-Timing Sensor');

  const gated = computeAlternansSteadinessSummary({
    gateOpen: true,
    sourceMode: 'POLAR_PMD_130HZ',
    phase: 'TRACKING',
    sqiGated: true,
    isStale: false,
    cleanTracking: false,
    deltaUv: 12,
    noiseUv: 4,
    kScore: 2,
    progress: 1,
    validBeats: 30,
    respAliasingAtRisk: false
  });
  assert.equal(gated.steadinessPct, null);
  assert.equal(gated.tierLabel, 'Adjust Strap');
});

test('computeTrendPointSteadinessPct clamps and intuitive copy excludes delta-V and QTVI leaks', () => {
  assert.equal(computeTrendPointSteadinessPct(3, 5), 100);
  assert.equal(computeTrendPointSteadinessPct(500, 2), 0);

  const line = buildAlternansIntuitiveCoachingLine({
    gateOpen: true,
    sourceMode: 'POLAR_PMD_130HZ',
    phase: 'TRACKING',
    sqiGated: false,
    isStale: false,
    cleanTracking: true,
    deltaUv: 5,
    noiseUv: 5,
    kScore: 1,
    progress: 1,
    validBeats: 48,
    respAliasingAtRisk: true,
    respBpm: 30
  });
  assert.match(line, /6\/min guide/);
  assert.doesNotMatch(line, /\b(QTVI|MMA|SQI|uV)\b/);

  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /QTVI/);
  assert.doesNotMatch(src, /Exploratory/);
  assert.doesNotMatch(src, /Diff \u0394V/);
});
