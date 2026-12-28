import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSeismicIntuitiveCoaching,
  computeSeismicIntuitiveSummary
} from '../components/modules/seismic/seismicIntuitiveCanvas.ts';
import type { SeismicProvenance, SeismicRawSnapshot } from '../services/seismicDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/seismic/SeismicIntuitiveBento.tsx');

const baseSnap: SeismicRawSnapshot = {
  hasData: true,
  fs: 200,
  nyquist: 100,
  winN: 400,
  fftN: 512,
  bandSupported: true,
  valveReady: true,
  valveIndex: 0.78,
  stillness: 88,
  motionRmsMg: 4.5,
  beats: 10,
  consistency: 84,
  ivctMs: 42,
  lvetMs: 285,
  pepMs: 76,
  pepLvetRatio: 0.27,
  detectionMode: 'ECG_GATED',
  ecgGatedReady: true,
  bpm: 62,
  ensemble: new Float32Array(120),
  traces: [],
  beatTraces: [],
  beatTimesMs: [],
  beatGapsMs: [],
  markers: { mc: 18, ao: 28, ac: 85 },
  livePsdFreqs: new Float32Array(0),
  livePsdNorm: new Float32Array(0),
  latestSampleMs: 1000,
  spanSec: 5,
  latestAoMs: 900,
  version: 1
};

const baseProv: SeismicProvenance = {
  sourceMode: 'LIVE_POLAR_H10_ACC',
  isSqiGated: false,
  isStale: false,
  artifactPct: 0,
  canPersistRecords: true,
  accProvenance: 'MEASURED',
  ecgGatedPepProvenance: 'MEASURED',
  templatePepProvenance: 'MODEL',
  fiducialProvenance: 'MODEL'
};

test('computeSeismicIntuitiveSummary computes valve clarity and handles missing ACC sensor', () => {
  const ready = computeSeismicIntuitiveSummary({
    snap: baseSnap,
    opState: 'CRISP_VALVES',
    provenance: baseProv,
    activeBaseline: null,
    streakSec: 25,
    isConnected: true,
    isSimulating: false,
    isAccActive: true
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.valveClarityPct, Math.round(0.45 * 78 + 0.35 * 84 + 0.2 * 88));
  assert.equal(ready.tierLabel, 'Crisp Lub-Dub');
  assert.equal(ready.squeezeValue, '285 ms push');

  const missing = computeSeismicIntuitiveSummary({
    snap: { ...baseSnap, hasData: false, beats: 0, ensemble: null },
    opState: 'DISCONNECTED',
    provenance: { ...baseProv, sourceMode: 'DISCONNECTED' },
    activeBaseline: null,
    streakSec: 0,
    isConnected: true,
    isSimulating: false,
    isAccActive: false
  });
  assert.equal(missing.sensorMissing, true);
  assert.equal(missing.valveClarityPct, null);
  assert.equal(missing.tierLabel, 'Needs Motion Strap');
});

test('SeismicIntuitiveBento uses plain English without SCG/LVET/IVCT/PSD jargon', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /\b(LVET|IVCT|SCG|AO|AC|MC|MO|PSD|EMD|SQI|PMD)\b/);
  assert.match(src, /<IntuitiveCommandBar/);
  assert.match(src, /IntuitiveSensorFallbackCard/);

  const coaching = buildSeismicIntuitiveCoaching({
    snap: baseSnap,
    opState: 'CRISP_VALVES',
    summary: computeSeismicIntuitiveSummary({
      snap: baseSnap,
      opState: 'CRISP_VALVES',
      provenance: baseProv,
      activeBaseline: null,
      streakSec: 12,
      isConnected: true,
      isSimulating: false,
      isAccActive: true
    }),
    isFrozen: false,
    pacerRunning: false
  });
  assert.doesNotMatch(coaching.text, /\b(LVET|IVCT|SCG|PEP|PSD|SQI|PMD)\b/);
});
