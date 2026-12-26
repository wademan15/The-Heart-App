import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildEcgIntuitiveCoachingLine,
  computeEcgIntuitiveSummary
} from '../components/modules/ecg/ecgIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/ecg/EcgIntuitiveBento.tsx');

test('computeEcgIntuitiveSummary clamps clarity across GOOD, FAIR, and POOR quality levels', () => {
  const good = computeEcgIntuitiveSummary({
    hasFreshEcg: true,
    isWarmingUp: false,
    warmupPct: 100,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    isRrOnlyStrap: false,
    qualityLevel: 'GOOD',
    noiseUv: 0,
    liveHr: 62,
    rrMs: 960,
    rrIntervalsMs: [950, 960, 955, 965, 958]
  });
  assert.equal(good.signalClarityPct, 100);
  assert.equal(good.statusLabel, 'Clear Trace');
  assert.equal(good.paceLabel, 'Calm resting pace');
  assert.ok(good.rhythmSteadinessPct !== null && good.rhythmSteadinessPct >= 0 && good.rhythmSteadinessPct <= 100);

  const fair = computeEcgIntuitiveSummary({
    hasFreshEcg: true,
    isWarmingUp: false,
    warmupPct: 100,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    isRrOnlyStrap: false,
    qualityLevel: 'FAIR',
    noiseUv: 30,
    liveHr: 78,
    rrMs: 770
  });
  assert.ok(fair.signalClarityPct !== null && fair.signalClarityPct < 100 && fair.signalClarityPct >= 40);
  assert.equal(fair.paceLabel, 'Steady active pace');

  const poor = computeEcgIntuitiveSummary({
    hasFreshEcg: true,
    isWarmingUp: false,
    warmupPct: 100,
    sqiGated: true,
    isStale: false,
    isFrozen: false,
    isRrOnlyStrap: false,
    qualityLevel: 'POOR',
    noiseUv: 120,
    liveHr: 96,
    rrMs: 625
  });
  assert.ok(poor.signalClarityPct !== null && poor.signalClarityPct <= 25 && poor.signalClarityPct >= 0);
  assert.equal(poor.statusLabel, 'Adjust Strap');
  assert.equal(poor.rhythmSteadinessPct, null);
});

test('computeEcgIntuitiveSummary returns null during warmup and on RR-only straps', () => {
  const warming = computeEcgIntuitiveSummary({
    hasFreshEcg: true,
    isWarmingUp: true,
    warmupPct: 50,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    isRrOnlyStrap: false,
    qualityLevel: 'WARMING_UP',
    noiseUv: 10,
    liveHr: 66,
    rrMs: 910
  });
  assert.equal(warming.signalClarityPct, null);
  assert.equal(warming.statusLabel, 'Warming Up');

  const rrOnly = computeEcgIntuitiveSummary({
    hasFreshEcg: false,
    isWarmingUp: false,
    warmupPct: 0,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    isRrOnlyStrap: true,
    qualityLevel: 'NO_SIGNAL',
    noiseUv: 0,
    liveHr: 65,
    rrMs: 920
  });
  assert.equal(rrOnly.signalClarityPct, null);
  assert.equal(rrOnly.statusLabel, 'Beat-Timing Sensor');
});

test('buildEcgIntuitiveCoachingLine reports caliper measurement and avoids clinical acronyms', () => {
  const caliper = buildEcgIntuitiveCoachingLine({
    isRrOnlyStrap: false,
    isFrozen: true,
    dtMs: 850,
    caliperRate: 71,
    isStale: false,
    hasFreshEcg: true,
    isWarmingUp: false,
    peakCount: 10,
    sqiGated: false,
    qualityLevel: 'GOOD'
  });
  assert.match(caliper.text, /850 ms/);
  assert.match(caliper.text, /71 beats per minute/);
  assert.doesNotMatch(caliper.text, /\b(SQI|QTVI|EDR|QTcB|QTcF|Pan-Tompkins)\b/i);

  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /MODEL PREVIEW/);
  assert.doesNotMatch(src, /\b(QTcB|QTcF|QTVI|SQI Gate)\b/);
});
