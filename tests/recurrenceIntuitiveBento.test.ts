import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildRecurrenceIntuitiveCoaching,
  computeEchoHarmonyFromMetrics,
  computeRecurrenceIntuitiveSummary
} from '../components/modules/recurrence/recurrenceIntuitiveCanvas.ts';
import type { RqaResult } from '../services/rqaEngine.ts';
import type { RecurrenceEnrichment, RecurrenceQualityState } from '../services/recurrenceDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/recurrence/RecurrenceIntuitiveBento.tsx');

const baseResult: RqaResult = {
  ok: true,
  n: 120,
  beats: 150,
  eps: 45,
  rec: 12,
  det: 88,
  lMean: 6.2,
  lmax: 18,
  div: 0.055,
  entr: 1.9,
  lam: 35,
  tt: 2.1,
  vmax: 6,
  rr: []
};

const baseEnrich: RecurrenceEnrichment = {
  trappingIndex: 0.14,
  rqaRatio: 7.3,
  divergence: 0.055,
  diagVertBalance: 0.72,
  surrogateSignificant: true,
  detSurrogateDelta: 12,
  lamSurrogateDelta: 4
};

const baseQuality: RecurrenceQualityState = {
  hasSignal: true,
  matrixReady: true,
  stateReady: true,
  windowTooSmallForState: false,
  warmupMatrixPct: 100,
  warmupStatePct: 100,
  localArtifactRate: 0,
  effectiveArtifactRate: 0,
  sqiGated: false,
  sqiReason: null,
  isStale: false,
  canPersistHardware: true,
  canRecordTrend: true,
  canSaveBaseline: true
};

test('computeRecurrenceIntuitiveSummary penalizes high trappingIndex and keeps score bounded', () => {
  const flowing = computeRecurrenceIntuitiveSummary({
    result: baseResult,
    enrichment: baseEnrich,
    quality: baseQuality,
    isDerivedRr: false
  });
  const trapped = computeRecurrenceIntuitiveSummary({
    result: baseResult,
    enrichment: { ...baseEnrich, trappingIndex: 0.65, diagVertBalance: 0.25 },
    quality: baseQuality,
    isDerivedRr: false
  });
  assert.ok(flowing.echoHarmonyPct !== null && trapped.echoHarmonyPct !== null);
  assert.ok(flowing.echoHarmonyPct! > trapped.echoHarmonyPct!);
  assert.equal(flowing.textureLabel, 'Flowing Breath Stripes');
  assert.equal(trapped.textureLabel, 'Lingering / Rigid');

  const trendVal = computeEchoHarmonyFromMetrics(88, 35, 6.2, 2.1);
  assert.ok(trendVal >= 0 && trendVal <= 100);
});

test('RecurrenceIntuitiveBento hides 7-slider settings drawer and Theiler jargon', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  const visibleSrc = src.replace(/'(ALL|DET|LAM)'/g, "''");
  assert.doesNotMatch(visibleSrc, /ActionRangeControl|\b(Theiler|Kubios|Laminarity|Determinism|DET|LAM|REC)\b/);
  const coaching = buildRecurrenceIntuitiveCoaching({
    summary: computeRecurrenceIntuitiveSummary({
      result: baseResult,
      enrichment: baseEnrich,
      quality: baseQuality,
      isDerivedRr: false
    }),
    quality: baseQuality,
    beats: 150,
    minBeats: 39,
    isDerivedRr: false,
    isFrozen: false,
    pacerRunning: false
  });
  assert.doesNotMatch(coaching.text, /\b(DET|LAM|REC|Theiler|RQA)\b/);
});
