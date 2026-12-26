import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAlternansIntuitiveCoachingLine,
  computeAlternansSteadinessSummary,
  evenOddMatchPct
} from '../components/modules/alternans/alternansIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/alternans/AlternansIntuitiveBento.tsx');

const tracking = {
  gateOpen: true,
  sourceMode: 'POLAR_PMD_130HZ',
  phase: 'TRACKING',
  sqiGated: false,
  isStale: false,
  cleanTracking: true,
  deltaUv: 4,
  noiseUv: 4,
  tAmpUv: 400,
  verdict: 'BELOW_NOISE' as const,
  heldBeats: 0,
  progress: 1,
  validBeats: 48,
  respAliasingAtRisk: false
};

test('the words follow the verdict and the percent is the measured even-odd match', () => {
  const rock = computeAlternansSteadinessSummary(tracking);
  assert.equal(rock.steadinessPct, 100);
  assert.equal(rock.tierLabel, 'Rock Steady');
  assert.equal(rock.tierTone, 'teal');

  const mostly = computeAlternansSteadinessSummary({ ...tracking, deltaUv: 14, verdict: 'BORDERLINE', heldBeats: 6 });
  assert.equal(mostly.steadinessPct, 97);
  assert.equal(mostly.tierLabel, 'Mostly Steady');

  const uneven = computeAlternansSteadinessSummary({ ...tracking, deltaUv: 28, verdict: 'DETECTED', heldBeats: 20 });
  assert.equal(uneven.steadinessPct, 93);
  assert.equal(uneven.tierLabel, 'Uneven Recovery');
  assert.match(uneven.statusLine, /20 beats/);

  const moving = computeAlternansSteadinessSummary({ ...tracking, deltaUv: 28, verdict: 'WHOLE_BEAT' });
  assert.equal(moving.tierLabel, 'Chest Moving');
  assert.match(moving.statusLine, /slow your breathing/i);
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
    tAmpUv: 0,
    verdict: 'BELOW_NOISE',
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
    tAmpUv: 0,
    verdict: 'BELOW_NOISE',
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
    tAmpUv: 400,
    verdict: 'BELOW_NOISE',
    progress: 1,
    validBeats: 30,
    respAliasingAtRisk: false
  });
  assert.equal(gated.steadinessPct, null);
  assert.equal(gated.tierLabel, 'Adjust Strap');
});

test('a gap inside the noise is a full match, a gap as big as the wave is none', () => {
  assert.equal(evenOddMatchPct(3, 5, 400), 100);
  assert.equal(evenOddMatchPct(500, 2, 400), 0);
});

test('intuitive copy excludes delta-V and QTVI leaks', () => {

  const line = buildAlternansIntuitiveCoachingLine({
    gateOpen: true,
    sourceMode: 'POLAR_PMD_130HZ',
    phase: 'TRACKING',
    sqiGated: false,
    isStale: false,
    cleanTracking: true,
    deltaUv: 5,
    noiseUv: 5,
    tAmpUv: 400,
    verdict: 'BELOW_NOISE',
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
