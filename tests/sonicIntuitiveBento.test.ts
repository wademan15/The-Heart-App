import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSonicIntuitiveCoaching,
  computeSonicIntuitiveSummary
} from '../components/modules/sonic/sonicIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Voice Mirror summary scores steady voiced hum in teal tier and handles mic-only fallback', () => {
  const s = computeSonicIntuitiveSummary({
    isMicActive: true,
    micWarmingUp: false,
    clipping: false,
    gated: false,
    voiced: true,
    f0: 136.4,
    cents: 4,
    targetHz: 136.1,
    liveSteadiness: 90,
    pertReady: true,
    hnr: 20,
    holdSec: 6.2,
    locked: true,
    cardiacConnected: false,
    cardiacSimulating: false,
    cardiacBlocked: false,
    cardiacSyncReady: false
  });

  assert.equal(s.activeHum, true);
  assert.ok(s.humCalmPct !== null && s.humCalmPct >= 75, `expected >=75, got ${s.humCalmPct}`);
  assert.equal(s.tierLabel, 'Steady & Smooth');
  assert.equal(s.tierTone, 'teal');
  assert.equal(s.heartSyncDisplay, 'Smooth tone · Mic-only');
  assert.match(s.humPitchDisplay, /136 Hz/);
});

test('Voice Mirror summary scores wobbly breathy hum in amber tier and handles idle state', () => {
  const wobbly = computeSonicIntuitiveSummary({
    isMicActive: true,
    micWarmingUp: false,
    clipping: false,
    gated: false,
    voiced: true,
    f0: 155,
    cents: 80,
    targetHz: 136.1,
    liveSteadiness: 30,
    pertReady: true,
    hnr: 6,
    holdSec: 0.4,
    locked: false,
    cardiacConnected: true,
    cardiacSimulating: false,
    cardiacBlocked: false,
    cardiacSyncReady: true,
    cardiacSyncPct: 84
  });

  assert.ok(wobbly.humCalmPct !== null && wobbly.humCalmPct < 48);
  assert.equal(wobbly.tierLabel, 'Wobbly / Breathy');
  assert.equal(wobbly.tierTone, 'amber');
  assert.equal(wobbly.heartSyncDisplay, '84% in step');

  const idle = computeSonicIntuitiveSummary({
    isMicActive: false,
    micWarmingUp: false,
    clipping: false,
    gated: false,
    voiced: false,
    f0: 0,
    cents: null,
    targetHz: 136.1,
    liveSteadiness: null,
    pertReady: false,
    hnr: 0,
    holdSec: 0,
    locked: false,
    cardiacConnected: false,
    cardiacSimulating: false,
    cardiacBlocked: false,
    cardiacSyncReady: false
  });
  assert.equal(idle.humCalmPct, null);
  assert.equal(idle.tierLabel, 'Ready to Hum');
});

test('Voice Mirror coaching avoids SQI jargon on clipping and prioritizes errors', () => {
  const clip = buildSonicIntuitiveCoaching({
    isMicActive: true,
    micError: null,
    audioNotice: null,
    micWarmingUp: false,
    clipping: true,
    gated: false,
    voiced: true,
    f0: 136,
    cents: 0,
    targetHz: 136.1,
    pertReady: false,
    hnr: 0,
    locked: false,
    holdSec: 0,
    isHumPlaying: false,
    headphones: false
  });
  assert.equal(clip.tone, 'rose');
  assert.match(clip.text, /loud|softer/i);
  assert.doesNotMatch(clip.text, /\bSQI\b/);

  const cue = buildSonicIntuitiveCoaching({
    isMicActive: true,
    micError: null,
    audioNotice: null,
    micWarmingUp: false,
    clipping: false,
    gated: true,
    voiced: false,
    f0: 0,
    cents: null,
    targetHz: 136.1,
    pertReady: false,
    hnr: 0,
    locked: false,
    holdSec: 0,
    isHumPlaying: true,
    headphones: false
  });
  assert.match(cue.text, /reference note/i);
});

test('Voice Mirror Intuitive Bento obeys top-first layout, wrapping pills, and zero clinical leaks', () => {
  const bentoSrc = fs.readFileSync(
    path.join(ROOT, 'components/modules/sonic/SonicIntuitiveBento.tsx'),
    'utf8'
  );
  const canvasSrc = fs.readFileSync(
    path.join(ROOT, 'components/modules/sonic/sonicIntuitiveCanvas.ts'),
    'utf8'
  );
  const combined = `${bentoSrc}\n${canvasSrc}`;

  assert.ok(bentoSrc.indexOf('<IntuitiveCommandBar') < bentoSrc.indexOf('<CanvasStage'));
  assert.match(bentoSrc, /md:grid-cols-\[/);
  assert.match(bentoSrc, /flex-wrap max-w-full/);
  assert.match(bentoSrc, /useState\(false\)/);

  for (const leaked of ['YIN', 'LPC', 'HNR', 'SQI', 'Cysarz', 'Pagani', 'MEASURED', 'EXPLORATORY', '<-', '->']) {
    assert.equal(combined.includes(leaked), false, `Voice Mirror Intuitive view must not leak "${leaked}"`);
  }
  assert.equal(/\p{Extended_Pictographic}/u.test(combined), false);
});
