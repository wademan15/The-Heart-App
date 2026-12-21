import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildResilienceIntuitiveCoaching,
  computeResilienceIntuitiveSummary
} from '../components/modules/resilience/resilienceIntuitiveCanvas.ts';
import type { ResilienceDisplayState, ResilienceQualityState } from '../services/resilienceDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/resilience/ResilienceIntuitiveBento.tsx');

const baseDisplay: ResilienceDisplayState = {
  entropy: [1.8, 1.9, 1.7, 1.65, 1.6],
  valid: [true, true, true, true, true],
  surrogate: [0.5, 0.5, 0.5, 0.5, 0.5],
  surLo: [0.4, 0.4, 0.4, 0.4, 0.4],
  surHi: [0.6, 0.6, 0.6, 0.6, 0.6],
  surValid: [true, true, true, true, true],
  ci: 7.2,
  meanSe: 1.44,
  persistence: 0.12,
  persistenceSig: true,
  structured: true,
  surrogateCount: 19,
  beats: 300,
  artifactPct: 1,
  level: 3,
  computedAt: 1000
};

const baseQuality: ResilienceQualityState = {
  hasSignal: true,
  isSignalFresh: true,
  isHardwareLive: true,
  sqiGated: false,
  effectiveArtifactPct: 1,
  warmupStage: 'READY',
  warmupPct: 100,
  validScales: 5,
  beatsNeeded: 0
};

test('computeResilienceIntuitiveSummary scores rich structured rhythm high and caps unstructured at 42', () => {
  const high = computeResilienceIntuitiveSummary({
    display: baseDisplay,
    quality: baseQuality,
    isDerivedRr: false
  });
  assert.ok(high.adaptabilityScorePct !== null && high.adaptabilityScorePct >= 75);
  assert.equal(high.tierLabel, 'Rich & Flexible');
  assert.equal(high.scaleBars.length, 5);

  const unstructured = computeResilienceIntuitiveSummary({
    display: { ...baseDisplay, structured: false, level: 4 },
    quality: baseQuality,
    isDerivedRr: false
  });
  assert.ok(unstructured.adaptabilityScorePct !== null && unstructured.adaptabilityScorePct <= 42);
});

test('computeResilienceIntuitiveSummary returns null during warmup, SQI gate, or derived RR', () => {
  assert.equal(
    computeResilienceIntuitiveSummary({
      display: { ...baseDisplay, ci: null },
      quality: { ...baseQuality, warmupStage: 'COLLECTING', warmupPct: 40 },
      isDerivedRr: false
    }).adaptabilityScorePct,
    null
  );
  assert.equal(
    computeResilienceIntuitiveSummary({
      display: baseDisplay,
      quality: baseQuality,
      isDerivedRr: true
    }).adaptabilityScorePct,
    null
  );
  assert.equal(
    computeResilienceIntuitiveSummary({
      display: baseDisplay,
      quality: { ...baseQuality, sqiGated: true },
      isDerivedRr: false
    }).adaptabilityScorePct,
    null
  );
});

test('ResilienceIntuitiveBento never leaks clinical frontier strips or acronyms', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /DdfaThresholdStrip|DistEntropyComplexityStrip|\b(CIMVA|RCMSE|DDFA|DistEn|Weber)\b/);
  const coaching = buildResilienceIntuitiveCoaching({
    display: baseDisplay,
    quality: baseQuality,
    summary: computeResilienceIntuitiveSummary({ display: baseDisplay, quality: baseQuality, isDerivedRr: false }),
    isDerivedRr: false,
    isFrozen: false,
    pacerRunning: false
  });
  assert.doesNotMatch(coaching.text, /\b(RCMSE|CIMVA|DDFA|SampEn|SQI)\b/);
});
