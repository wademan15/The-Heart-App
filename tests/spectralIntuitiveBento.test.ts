import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpectralIntuitiveCoachingLine,
  computeRhythmEqualizerBands
} from '../components/modules/spectral/spectralIntuitiveCanvas.ts';

test('computeRhythmEqualizerBands normalizes bands and gates noisy/stale/warmup states', () => {
  const summary = {
    vlf: 200,
    lf: 700,
    hf: 100,
    peakFreq: 0.1,
    peakShare: 0.68
  } as any;

  assert.equal(
    computeRhythmEqualizerBands({
      summary,
      signalNoisy: true,
      isStale: false,
      hasBeats: true,
      warmupSec: 64,
      segmentSec: 64
    }).coherencePct,
    null
  );

  assert.equal(
    computeRhythmEqualizerBands({
      summary,
      signalNoisy: false,
      isStale: true,
      hasBeats: true,
      warmupSec: 64,
      segmentSec: 64
    }).coherencePct,
    null
  );

  const eq = computeRhythmEqualizerBands({
    summary,
    signalNoisy: false,
    isStale: false,
    hasBeats: true,
    warmupSec: 64,
    segmentSec: 64
  });

  assert.equal(eq.ready, true);
  assert.equal(eq.statusLabel, 'In Rhythm');
  assert.equal(eq.coherencePct, 68);
  assert.equal(eq.peakWavesPerMin, 6.0);
  assert.equal(eq.inSweetSpot, true);
  assert.equal(eq.slowDriftPct + eq.calmZonePct + eq.fastBreathPct, 100);
});

test('buildSpectralIntuitiveCoachingLine uses plain language without spectral acronyms', () => {
  const eq = computeRhythmEqualizerBands({
    summary: {
      vlf: 150,
      lf: 650,
      hf: 200,
      vlfValid: true,
      peakFreq: 0.1,
      peakShare: 0.62
    } as any,
    signalNoisy: false,
    isStale: false,
    hasBeats: true,
    warmupSec: 64,
    segmentSec: 64
  });

  const line = buildSpectralIntuitiveCoachingLine({
    hasBeats: true,
    signalNoisy: false,
    isStale: false,
    eq,
    warmupSec: 64,
    segmentSec: 64,
    pacerRunning: true
  });
  assert.equal(line.tone, 'teal');
  assert.match(line.text, /In Rhythm/i);
  assert.doesNotMatch(line.text, /MBD|CPL|CGSA|TV-AR|Welch|VLF|LF\/HF|Hz/i);

  const warm = buildSpectralIntuitiveCoachingLine({
    hasBeats: true,
    signalNoisy: false,
    isStale: false,
    eq: { ...eq, coherencePct: null, statusLabel: 'Warming Up' },
    warmupSec: 20,
    segmentSec: 64,
    pacerRunning: false
  });
  assert.equal(warm.tone, 'sky');
  assert.match(warm.text, /44 seconds/i);
});
