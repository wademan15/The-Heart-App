import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMayerBand,
  heartBreathPhaseDeg,
  heartRateSwing,
  pacedBreathVolume,
  sinusoidalHrSwing,
  welchMayerPsd
} from '../services/mayerDsp.ts';

function synthRrAtFreq(freqHz: number, durationSec: number, fs = 4, swingBpm = 12, meanHr = 66): number[] {
  const n = Math.round(durationSec * fs);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const hr = meanHr + (swingBpm / 2) * Math.cos(2 * Math.PI * freqHz * t);
    out[i] = 60000 / hr;
  }
  return out;
}

test('identifies true global dominant peak outside Mayer band instead of trapping at band edge', () => {
  const rr = synthRrAtFreq(0.24, 140, 4, 10);
  const { freqs, psd } = welchMayerPsd(rr, 4, 64, 0.02, 0.40);
  const analysis = analyzeMayerBand(freqs, psd, [0.08, 0.12]);

  assert.ok(analysis.peakFreq > 0.22 && analysis.peakFreq < 0.26, `peakFreq=${analysis.peakFreq}`);
  assert.equal(analysis.isPeakInBand, false);
  assert.ok(analysis.lockScore < 20, `lockScore=${analysis.lockScore}`);
});

test('locks cleanly on a 0.10 Hz Mayer resonance wave with Welch PSD', () => {
  const rr = synthRrAtFreq(0.10, 140, 4, 14);
  const { freqs, psd, segments } = welchMayerPsd(rr, 4, 64, 0.02, 0.40);
  const analysis = analyzeMayerBand(freqs, psd, [0.08, 0.12]);

  assert.ok(segments >= 3, `segments=${segments}`);
  assert.ok(Math.abs(analysis.peakFreq - 0.10) < 0.004, `peakFreq=${analysis.peakFreq}`);
  assert.equal(analysis.isPeakInBand, true);
  assert.ok(analysis.lockScore > 75, `lockScore=${analysis.lockScore}`);
});

test('scores 4.5 bpm (13.3 s cycle) and 6.0 bpm (10 s cycle) swings without cycle-truncation bias', () => {
  const rr45 = synthRrAtFreq(4.5 / 60, 80, 4, 14);
  const rr60 = synthRrAtFreq(6.0 / 60, 80, 4, 14);

  const swing45 = heartRateSwing(rr45, 4, 60 / 4.5);
  const swing60 = heartRateSwing(rr60, 4, 60 / 6.0);
  const sin45 = sinusoidalHrSwing(rr45, 4, 4.5 / 60);

  assert.ok(Math.abs(swing45 - swing60) < 1.0, `swing45=${swing45} swing60=${swing60}`);
  assert.ok(Math.abs(sin45 - 14) < 0.5, `sin45=${sin45}`);
});

test('compensates pipeline lag cleanly in heartBreathPhaseDeg', () => {
  const fs = 4;
  const freq = 0.10;
  const lagSec = 0.5;
  const n = 240;
  const hr: number[] = [];
  const br: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    br.push(0.5 - 0.5 * Math.cos(2 * Math.PI * freq * t));
    hr.push(66 - 6 * Math.cos(2 * Math.PI * freq * (t - lagSec)));
  }
  const uncompensated = heartBreathPhaseDeg(hr, br, fs, freq, 0);
  const compensated = heartBreathPhaseDeg(hr, br, fs, freq, lagSec);

  assert.notEqual(uncompensated, null);
  assert.notEqual(compensated, null);
  assert.ok(Math.abs((uncompensated as number) - -18) < 2, `uncompensated=${uncompensated}`);
  assert.ok(Math.abs(compensated as number) < 2, `compensated=${compensated}`);
});

test('generates smooth 42/58 inhale-exhale physiological pacer curve', () => {
  const start = pacedBreathVolume(0, 6.0, 0.42);
  const peak = pacedBreathVolume(4.2, 6.0, 0.42);
  const midExhale = pacedBreathVolume(7.1, 6.0, 0.42);

  assert.equal(start.phase, 'INHALE');
  assert.ok(Math.abs(start.volume) < 1e-3);
  assert.ok(Math.abs(peak.volume - 1) < 1e-2);
  assert.equal(midExhale.phase, 'EXHALE');
  assert.ok(Math.abs(midExhale.volume - 0.5) < 1e-2);
});
