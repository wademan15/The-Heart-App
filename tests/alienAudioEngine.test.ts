import test from 'node:test';
import assert from 'node:assert/strict';
import { alienAudioEngine, evaluateHorizonAudioState } from '../services/alienAudioEngine.ts';

test('evaluateHorizonAudioState enforces zero held drone floor and dynamic breath air scaling', () => {
  const exhale = evaluateHorizonAudioState(0.92, true, 0.0);
  const inhale = evaluateHorizonAudioState(0.92, true, 1.0);

  assert.equal(exhale.padBreathGain, 0);
  assert.equal(exhale.binAmp, 0);
  assert.equal(inhale.padBreathGain, 0);
  assert.equal(inhale.binAmp, 0);
  assert.deepEqual(inhale.amps, [0, 0, 0, 0, 0]);
  assert.ok(inhale.noiseGain > exhale.noiseGain * 5, 'Inhale air tide must swell far above exhale rest floor');
});

test('evaluateHorizonAudioState preserves clean ignition hysteresis', () => {
  const cold = evaluateHorizonAudioState(0.75, false, 0.5);
  assert.equal(cold.ignited, false);
  assert.equal(cold.justIgnited, false);

  const ignite = evaluateHorizonAudioState(0.80, false, 0.5);
  assert.equal(ignite.ignited, true);
  assert.equal(ignite.justIgnited, true);

  const hold = evaluateHorizonAudioState(0.65, true, 0.5);
  assert.equal(hold.ignited, true);
  assert.equal(hold.justIgnited, false);

  const drop = evaluateHorizonAudioState(0.60, true, 0.5);
  assert.equal(drop.ignited, false);
});

test('alienAudioEngine mode switching notifies subscribers across chimes, air, and pulse', () => {
  const prevMode = alienAudioEngine.getMode();
  const seen: string[] = [];
  const unsub = alienAudioEngine.subscribe((_active, _vol, mode) => {
    seen.push(mode);
  });

  alienAudioEngine.setMode('air');
  alienAudioEngine.setMode('pulse');
  alienAudioEngine.setMode('chimes');
  unsub();
  alienAudioEngine.setMode(prevMode);

  assert.ok(seen.includes('air'));
  assert.ok(seen.includes('pulse'));
  assert.ok(seen.includes('chimes'));
});
