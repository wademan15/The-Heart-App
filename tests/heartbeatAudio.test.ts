import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HEARTBEAT_CONFIG,
  HEARTBEAT_PRESETS,
  clampHeartbeatConfig,
  detectHeartbeatPreset,
  computeEffectiveS2DelayMs,
  computeHrPitchMultiplier,
  computeHeartbeatScheduleTimes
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

test('computeHeartbeatScheduleTimes maintains monotonic spacing across BLE bursts and non-finite BPM inputs', () => {
  // Multi-beat burst recovering after a stall trims stale front beats and avoids < 240 ms flams
  const stalledBurst = computeHeartbeatScheduleTimes({
    now: 12.0,
    lastScheduledSec: 7.0,
    rrIntervalsMs: [820, 810, 790, 800],
    bpm: 74
  });
  assert.equal(stalledBurst.effectiveRrsMs.length, 2);
  assert.ok(stalledBurst.scheduleTimesSec[0] > 12.0);
  assert.ok(
    stalledBurst.scheduleTimesSec[1] - stalledBurst.scheduleTimesSec[0] >= 0.24,
    'expected >= 240 ms separation between recovering burst beats'
  );

  // Subsequent burst never steps backward behind lastScheduledSec even during backlog overrun
  const backlogBurst = computeHeartbeatScheduleTimes({
    now: 12.0,
    lastScheduledSec: 13.1,
    rrIntervalsMs: [650, 640, 660],
    bpm: 92
  });
  assert.equal(backlogBurst.effectiveRrsMs.length, 1);
  assert.ok(backlogBurst.scheduleTimesSec[0] >= 13.1 + 0.24 - 1e-6);

  // NaN / Infinity / 0 BPM inputs remain finite and monotonic
  for (const badBpm of [0, Number.NaN, Number.POSITIVE_INFINITY]) {
    const res = computeHeartbeatScheduleTimes({
      now: 5.0,
      lastScheduledSec: 4.9,
      rrIntervalsMs: [],
      bpm: badBpm
    });
    assert.equal(res.scheduleTimesSec.length, 1);
    assert.ok(Number.isFinite(res.scheduleTimesSec[0]));
    assert.ok(res.scheduleTimesSec[0] >= 4.9 + 0.24 - 1e-6);
  }
});

test('Audio engines use passive Butterworth Q (-3.0103 dB) instead of resonant positive Q on lowpass/highpass filters', () => {
  const hbSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'services/heartbeatAudioEngine.ts'),
    'utf8'
  );
  assert.ok(hbSrc.includes('-3.0103'));
  assert.ok(!hbSrc.includes("cfg.waveform === 'organic' ? 1.8 : 0.9"));

  const brSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'services/breathAudioEngine.ts'),
    'utf8'
  );
  assert.ok(!brSrc.includes('.Q.value = 0.7'));
});
