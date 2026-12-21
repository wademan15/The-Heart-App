import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBiomechanicalIntuitiveCoaching,
  computeBiomechanicalIntuitiveSummary
} from '../components/modules/biomechanical/biomechanicalIntuitiveCanvas.ts';
import type { BiomechQualityState } from '../services/biomechanicalDsp.ts';
import type { BiomechSnapshot } from '../services/biomechanicsTracker.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/biomechanical/BiomechanicalIntuitiveBento.tsx');

const baseQuality: BiomechQualityState = {
  hardwareConnected: true,
  effectiveArtifactRate: 0,
  sqiDegraded: false,
  motionGated: false,
  streamActive: true,
  postureReady: true,
  breathReady: true,
  swayReady: true,
  tremorSupported: true,
  tremorReady: true,
  postureWarmupPct: 100,
  breathWarmupPct: 100,
  swayWarmupPct: 100,
  canPersistHardware: true,
  canScoreSessionTick: true
};

const baseSnap = {
  motionMg: 6,
  breath: { rateBpm: 6.0, regularity: 0.9 }
} as unknown as BiomechSnapshot;

test('computeBiomechanicalIntuitiveSummary reports upright stillness and missing motion sensor', () => {
  const ready = computeBiomechanicalIntuitiveSummary({
    quality: baseQuality,
    snap: baseSnap,
    tilt: 2.5,
    pitch: 1.5,
    roll: -2.0,
    referenced: true,
    isConnected: true,
    isSimulating: false,
    isStale: false
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.tierLabel, 'Tall & Settled');
  assert.equal(ready.alignValue, '2.5 deg lean');
  assert.equal(ready.breathValue, '6.0 breaths/min');

  const missing = computeBiomechanicalIntuitiveSummary({
    quality: { ...baseQuality, streamActive: false, postureReady: false },
    snap: null,
    tilt: null,
    pitch: null,
    roll: null,
    referenced: false,
    isConnected: true,
    isSimulating: false,
    isStale: false
  });
  assert.equal(missing.sensorMissing, true);
  assert.equal(missing.postureCalmPct, null);
  assert.equal(missing.tierLabel, 'Needs Motion Strap');
});

test('BiomechanicalIntuitiveBento promotes Stillness Hold CTA inside top IntuitiveCommandBar (LM-006)', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  const commandIdx = src.indexOf('<IntuitiveCommandBar');
  const ctaIdx = src.indexOf('Stillness Hold');
  const canvasIdx = src.indexOf('<CanvasStage');
  assert.ok(commandIdx !== -1 && ctaIdx !== -1 && canvasIdx !== -1);
  assert.ok(commandIdx < ctaIdx && ctaIdx < canvasIdx, 'Stillness Hold CTA must sit inside top IntuitiveCommandBar before CanvasStage');
  assert.doesNotMatch(src, /\b(ACC|RMS|PSD|SQI|IMU|PMD)\b/);

  const coaching = buildBiomechanicalIntuitiveCoaching({
    quality: baseQuality,
    tilt: 2.5,
    referenced: true,
    summary: computeBiomechanicalIntuitiveSummary({
      quality: baseQuality,
      snap: baseSnap,
      tilt: 2.5,
      pitch: 1.5,
      roll: -2.0,
      referenced: true,
      isConnected: true,
      isSimulating: false,
      isStale: false
    }),
    holdActive: true,
    isStale: false
  });
  assert.doesNotMatch(coaching.text, /\b(ACC|RMS|PSD|SQI|IMU|PMD)\b/);
});
