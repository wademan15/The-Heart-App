import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBiomechanicalIntuitiveCoaching,
  computeBiomechanicalIntuitiveSummary
} from '../components/modules/biomechanical/biomechanicalIntuitiveCanvas.ts';
import { BIOMECH_CONF_SHOW, type BiomechQualityState } from '../services/biomechanicalDsp.ts';
import { BiomechanicsTracker, type BiomechSnapshot } from '../services/biomechanicsTracker.ts';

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

/** A person sitting with a 5 degree lean whose chest tips 3 degrees either way with every breath. */
function breathingChest(breathSec: number, onHalfSecond: (tracker: BiomechanicsTracker) => void) {
  const tracker = new BiomechanicsTracker();
  for (let i = 0; i < 200 * 80; i++) {
    const sec = i / 200;
    const lean = ((5 + 3 * Math.sin((2 * Math.PI * sec) / breathSec)) * Math.PI) / 180;
    // Upright on the strap's own axis (gravity on X), nodding forward
    tracker.ingest([{ t: 1000 * sec, x: Math.cos(lean), y: 0, z: Math.sin(lean) }]);
    if (sec > 58 && i % 100 === 0) onHalfSecond(tracker);
  }
}

test('the printed lean is how the person sits, not the chest going up and down', () => {
  const printed: number[] = [];
  const live: number[] = [];
  breathingChest(10, tracker => {
    const s = tracker.analyze();
    printed.push(s.posture.tiltDeg);
    live.push(s.tiltDeg);
  });
  const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
  assert.ok(spread(live) > 3, `the live level still follows the breath (${spread(live).toFixed(1)} deg)`);
  assert.ok(spread(printed) < 0.6, `the printed lean moves by ${spread(printed).toFixed(2)} deg`);
  assert.ok(printed.every(v => Math.abs(v - 5) < 0.5), `printed ${printed[0].toFixed(2)} deg for a 5 deg lean`);
});

test('slow breathing keeps its rate on screen', () => {
  for (const perMinute of [4.5, 5, 6, 12]) {
    const rates: (number | null)[] = [];
    breathingChest(60 / perMinute, tracker => {
      const { rateBpm, confidence } = tracker.analyze().breath;
      rates.push(confidence >= BIOMECH_CONF_SHOW ? rateBpm : null);
    });
    const right = rates.filter(r => r !== null && Math.abs(r - perMinute) < 0.3).length;
    assert.equal(right, rates.length, `${perMinute} a minute shown ${right} of ${rates.length} times`);
  }
});
