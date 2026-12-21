import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDistributionIntuitiveCoaching,
  computeDistributionIntuitiveSummary,
  mapRobustSiToCalmComfortPct
} from '../components/modules/distribution/distributionIntuitiveCanvas.ts';
import type { DistributionStats } from '../services/distributionTopology.ts';
import type { DistributionQualityState, DistributionTrendSummary } from '../services/distributionDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/distribution/DistributionIntuitiveBento.tsx');

test('mapRobustSiToCalmComfortPct is strictly monotonic (lower SI = higher Calm Comfort)', () => {
  const s25 = mapRobustSiToCalmComfortPct(25);
  const s80 = mapRobustSiToCalmComfortPct(80);
  const s200 = mapRobustSiToCalmComfortPct(200);
  const s550 = mapRobustSiToCalmComfortPct(550);
  assert.ok(s25 > s80 && s80 > s200 && s200 > s550);
  assert.ok(s25 <= 100 && s550 >= 0);
});

test('DistributionIntuitiveBento excludes box-drawing glyphs and Baevsky/HTI/TINN jargon', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.equal(/[\u2501\u2504\u2575]/.test(src), false);
  assert.doesNotMatch(src, /\b(Baevsky|HTI|TINN|AMo|MxDM)\b/);

  const stats = {
    robustSi: 45,
    robustRangeMs: 240,
    sampleCount: 120,
    baevsky: { mo: 0.92, si: 45, amo: 28, mxdm: 0.25, zone: 'ATHLETE' }
  } as DistributionStats;
  const quality = {
    hasSignal: true,
    hasData: true,
    sqiGated: false,
    isStale: false,
    warmupBeatsPct: 100,
    canSaveBaseline: true
  } as DistributionQualityState;
  const trend: DistributionTrendSummary = {
    count: 10,
    minSi: 38,
    meanSi: 52,
    maxSi: 70,
    calmPct: 90,
    direction: 'WIDENING'
  };
  const summary = computeDistributionIntuitiveSummary({
    stats,
    quality,
    trendSummary: trend,
    isDerivedRr: false
  });
  assert.equal(summary.comfortTier, 'Wide & Relaxed');
  assert.equal(summary.directionLabel, 'Widening');

  const coaching = buildDistributionIntuitiveCoaching({
    summary,
    quality,
    sampleCount: 120,
    minBeats: 20,
    isDerivedRr: false,
    isFrozen: false,
    pacerRunning: false
  });
  assert.doesNotMatch(coaching.text, /\b(Baevsky|TINN|HTI|SI)\b/);
});
