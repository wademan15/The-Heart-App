import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCarrierIntuitiveCoachingLine,
  computeCarrierIntuitiveSummary,
  formatCarrierDuration
} from '../components/modules/carrier/carrierIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/carrier/CarrierIntuitiveBento.tsx');

test('computeCarrierIntuitiveSummary returns null during warmup, NO_ECG, and SQI_GATED states', () => {
  const warmup = computeCarrierIntuitiveSummary({
    opState: 'WARMUP_ENVELOPE',
    envelopeReady: false,
    edrReady: false,
    isStale: false,
    isSqiGated: false,
    integrity: 80,
    edrBpm: 0,
    cleanBeatCount: 3,
    minEnvelopeBeats: 8,
    minEdrBeats: 16,
    spanSec: 3,
    minEdrSpanSec: 15,
    deltaMv: null
  });
  assert.equal(warmup.clarityPct, null);
  assert.equal(warmup.tierLabel, 'Warming Up');

  const noEcg = computeCarrierIntuitiveSummary({
    opState: 'NO_ECG',
    envelopeReady: false,
    edrReady: false,
    isStale: false,
    isSqiGated: false,
    integrity: 0,
    edrBpm: 0,
    cleanBeatCount: 0,
    minEnvelopeBeats: 8,
    minEdrBeats: 16,
    spanSec: 0,
    minEdrSpanSec: 15,
    deltaMv: null
  });
  assert.equal(noEcg.clarityPct, null);
  assert.equal(noEcg.tierLabel, 'Beat-Timing Sensor');

  const gated = computeCarrierIntuitiveSummary({
    opState: 'SQI_GATED',
    envelopeReady: true,
    edrReady: true,
    isStale: false,
    isSqiGated: true,
    integrity: 40,
    edrBpm: 6.2,
    cleanBeatCount: 20,
    minEnvelopeBeats: 8,
    minEdrBeats: 16,
    spanSec: 30,
    minEdrSpanSec: 15,
    deltaMv: null
  });
  assert.equal(gated.clarityPct, null);
  assert.equal(gated.tierLabel, 'Adjust Strap');
});

test('computeCarrierIntuitiveSummary clamps clarityPct in LOCKED state and formats durations', () => {
  const locked = computeCarrierIntuitiveSummary({
    opState: 'LOCKED',
    envelopeReady: true,
    edrReady: true,
    isStale: false,
    isSqiGated: false,
    integrity: 108.4,
    edrBpm: 6.0,
    cleanBeatCount: 30,
    minEnvelopeBeats: 8,
    minEdrBeats: 16,
    spanSec: 45,
    minEdrSpanSec: 15,
    deltaMv: 0.02
  });
  assert.equal(locked.clarityPct, 100);
  assert.equal(locked.tierLabel, 'Locked Clear');
  assert.equal(locked.tierTone, 'teal');

  assert.equal(formatCarrierDuration(42), '42s');
  assert.equal(formatCarrierDuration(125), '2m 05s');
  assert.equal(formatCarrierDuration(-5), '0s');
});

test('CarrierIntuitiveBento removes MODEL PREVIEW banner and technical tone labels', () => {
  const line = buildCarrierIntuitiveCoachingLine({
    opState: 'LOCKED',
    envelopeReady: true,
    edrReady: true,
    isStale: false,
    isSqiGated: false,
    integrity: 92,
    edrBpm: 5.8,
    cleanBeatCount: 25,
    minEnvelopeBeats: 8,
    minEdrBeats: 16,
    spanSec: 40,
    minEdrSpanSec: 15,
    deltaMv: null
  });
  assert.match(line, /5\.8 breaths\/min/);
  assert.doesNotMatch(line, /\b(Lomb-Scargle|Welch|OLS|EDR|SQI|MODEL)\b/);

  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /MODEL PREVIEW/);
  assert.match(src, /Calm Breath Hum/);
  assert.match(src, /Clear Contact Chime/);
});
