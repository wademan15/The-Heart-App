import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpaceWeatherIntuitiveCoaching,
  computeSpaceWeatherIntuitiveSummary
} from '../components/modules/spaceWeather/spaceWeatherIntuitiveCanvas.ts';

test('computeSpaceWeatherIntuitiveSummary scores quiet vs storm skies accurately', () => {
  const quiet = computeSpaceWeatherIntuitiveSummary({
    kp: 1.7,
    windSpeedKmS: 345,
    imfBzNt: 3.1,
    settledCoherence: 84,
    canAccumulateHrv: true,
    warmupPct: 100,
    previewCoherence: null,
    deltaReady: false,
    cohDelta: null,
    bandLabel: 'Active vs Quiet',
    nQuiet: 4,
    nActive: 1,
    nStorm: 0
  });
  assert.ok((quiet.skyCalmPct ?? 0) >= 75);
  assert.equal(quiet.tierLabel, 'Quiet Sky');
  assert.equal(quiet.skyDisplay, 'Kp 1.7 · Quiet');
  assert.equal(quiet.shiftDisplay, '4/3 quiet · 1/3 active');

  const storm = computeSpaceWeatherIntuitiveSummary({
    kp: 6.5,
    windSpeedKmS: 720,
    imfBzNt: -10.2,
    settledCoherence: 62,
    canAccumulateHrv: true,
    warmupPct: 100,
    previewCoherence: null,
    deltaReady: true,
    cohDelta: -8.4,
    bandLabel: 'Storm vs Quiet',
    nQuiet: 5,
    nActive: 2,
    nStorm: 3
  });
  assert.ok((storm.skyCalmPct ?? 100) <= 35);
  assert.equal(storm.tierLabel, 'Magnetic Storm');
  assert.equal(storm.shiftDisplay, '-8.4% calm');
});

test('buildSpaceWeatherIntuitiveCoaching handles offline/simulated feeds clearly with zero emojis', () => {
  const c = buildSpaceWeatherIntuitiveCoaching({
    kp: 6.0,
    snapshotSource: 'SIMULATED',
    fetchedAgeLabel: 'just now',
    guardReason: 'SIMULATED_WEATHER',
    warmupRemainingSec: 0
  });
  assert.equal(c.tone, 'amber');
  assert.match(c.text, /pretend/i);
  assert.equal(/\p{Extended_Pictographic}/u.test(c.text), false);
});
