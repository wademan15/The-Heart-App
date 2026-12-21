import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPulseIntuitiveCoachingLine,
  computePulseIntuitiveSummary
} from '../components/modules/pulse/pulseIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/pulse/PulseIntuitiveBento.tsx');

test('computePulseIntuitiveSummary clamps breathSwingPct to 0..100', () => {
  const deep = computePulseIntuitiveSummary({
    bpm: 60,
    rsa: 22,
    cleanPct: 98,
    isWarmupReady: true,
    isSignalFresh: true,
    signalNoisy: false,
    isDerivedRr: false,
    isFrozen: false
  });
  assert.equal(deep.breathSwingPct, 100);
  assert.equal(deep.statusLabel, 'Deep Swing');

  const steady = computePulseIntuitiveSummary({
    bpm: 65,
    rsa: 6,
    cleanPct: 95,
    isWarmupReady: true,
    isSignalFresh: true,
    signalNoisy: false,
    isDerivedRr: false,
    isFrozen: false
  });
  assert.equal(steady.breathSwingPct, 40);
  assert.equal(steady.statusLabel, 'Steady Wave');
});

test('computePulseIntuitiveSummary returns null for derived RR or noisy signals', () => {
  const derived = computePulseIntuitiveSummary({
    bpm: 70,
    rsa: 9,
    cleanPct: 100,
    isWarmupReady: true,
    isSignalFresh: true,
    signalNoisy: false,
    isDerivedRr: true,
    isFrozen: false
  });
  assert.equal(derived.breathSwingPct, null);
  assert.equal(derived.statusLabel, 'Beat Rate Only');

  const noisy = computePulseIntuitiveSummary({
    bpm: 72,
    rsa: 8,
    cleanPct: 60,
    isWarmupReady: true,
    isSignalFresh: true,
    signalNoisy: true,
    isDerivedRr: false,
    isFrozen: false
  });
  assert.equal(noisy.breathSwingPct, null);
  assert.equal(noisy.statusLabel, 'Adjust Strap');
});

test('buildPulseIntuitiveCoachingLine handles frozen and live states cleanly', () => {
  const frozen = buildPulseIntuitiveCoachingLine({
    bpm: 62,
    rsa: 7,
    cleanCount: 12,
    isWarmupReady: true,
    isSignalFresh: true,
    signalNoisy: false,
    isDerivedRr: false,
    isFrozen: true,
    pacerRunning: false
  });
  assert.match(frozen.text, /paused/i);
  assert.equal(frozen.tone, 'sky');

  const live = buildPulseIntuitiveCoachingLine({
    bpm: 58,
    rsa: 8.5,
    cleanCount: 20,
    isWarmupReady: true,
    isSignalFresh: true,
    signalNoisy: false,
    isDerivedRr: false,
    isFrozen: false,
    pacerRunning: true
  });
  assert.match(live.text, /58 beats\/min/);
  assert.match(live.text, /in step with the guide/);
  assert.doesNotMatch(live.text, /\b(RMSSD|NN|SQI|RSA)\b/);

  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /\b(RMSSD|SDNN|SQI Gate)\b/);
});
