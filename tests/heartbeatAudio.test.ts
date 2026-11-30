import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HEARTBEAT_CONFIG,
  HEARTBEAT_PRESETS,
  clampHeartbeatConfig,
  detectHeartbeatPreset,
  computeEffectiveS2DelayMs,
  computeHrPitchMultiplier
} from '../services/heartbeatAudioEngine.ts';

test('clampHeartbeatConfig bounds values and transitions preset to custom on timbre edits', () => {
  const clamped = clampHeartbeatConfig(DEFAULT_HEARTBEAT_CONFIG, {
    volume: 2.5,
    pitchHz: 15,
    decayMs: 999,
    toneWarmth: -0.4,
    s2DelayMs: 90,
    s2Ratio: 0.01,
    pan: 3
  });

  assert.equal(clamped.volume, 1.0);
  assert.equal(clamped.pitchHz, 40);
  assert.equal(clamped.decayMs, 320);
  assert.equal(clamped.toneWarmth, 0);
  assert.equal(clamped.s2DelayMs, 120);
  assert.equal(clamped.s2Ratio, 0.2);
  assert.equal(clamped.pan, 1);
  assert.equal(clamped.preset, 'custom');

  for (const preset of HEARTBEAT_PRESETS) {
    assert.equal(detectHeartbeatPreset(preset), preset.id);
  }
});

test('computeEffectiveS2DelayMs clamps systolic gap safely at fast heart rates', () => {
  assert.equal(computeEffectiveS2DelayMs(250, 1000), 250);
  // At 150 BPM (400 ms RR), S2 must never collide with the next beat's S1
  const fastDelay = computeEffectiveS2DelayMs(280, 400);
  assert.ok(fastDelay <= 400 * 0.44 + 0.01, `expected fast S2 delay <= 176ms, got ${fastDelay}`);
  assert.ok(fastDelay >= 105);
});

test('computeHrPitchMultiplier rises above 1 for faster BPM and falls below 1 for slower BPM', () => {
  assert.equal(computeHrPitchMultiplier(90, false), 1);
  assert.equal(computeHrPitchMultiplier(65, true), 1);
  assert.ok(computeHrPitchMultiplier(105, true) > 1.1);
  assert.ok(computeHrPitchMultiplier(48, true) < 0.96);
});
