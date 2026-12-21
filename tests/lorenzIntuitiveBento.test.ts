import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLorenzIntuitiveCoaching,
  computeLorenzIntuitiveSummary
} from '../components/modules/lorenz/lorenzIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/lorenz/LorenzIntuitiveBento.tsx');

test('computeLorenzIntuitiveSummary rewards smooth orbit clarity and gates calibrating state', () => {
  const orbit = computeLorenzIntuitiveSummary({
    ready: true,
    state: 'ORBIT',
    d2: 1.25,
    predictability: 0.9,
    lle: 0.04,
    sqiGated: false,
    isStale: false,
    isDerivedRr: false
  });
  assert.ok(orbit.loopClarityPct !== null && orbit.loopClarityPct >= 80);
  assert.equal(orbit.shapeCharacter, 'Smooth Breathing Ring');

  const calibrating = computeLorenzIntuitiveSummary({
    ready: false,
    state: 'CALIBRATING',
    d2: null,
    predictability: 0,
    lle: null,
    sqiGated: false,
    isStale: false,
    isDerivedRr: false
  });
  assert.equal(calibrating.loopClarityPct, null);
  assert.equal(calibrating.shapeCharacter, 'Gathering Beats');

  const coaching = buildLorenzIntuitiveCoaching({
    summary: orbit,
    beatsAvailable: 128,
    minBeats: 64,
    warmupPct: 100,
    hasSignal: true,
    sqiGated: false,
    isStale: false,
    isDerivedRr: false,
    pacerRunning: true
  });
  assert.doesNotMatch(coaching.text, /\b(Takens|IAAFT|LLE|AMI|G-P|SQI)\b/);
});

test('LorenzIntuitiveBento uses top-first IntuitiveCommandBar and removes bottom ModuleActionStrip', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.equal(src.includes('ModuleActionStrip'), false);
  assert.ok(src.includes('<IntuitiveCommandBar'));
  assert.doesNotMatch(src, /\b(IAAFT|Grassberger|Rosenstein|Markov)\b/);
});
