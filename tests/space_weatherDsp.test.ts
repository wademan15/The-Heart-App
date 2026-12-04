import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARTIFACT_RATE_THRESHOLD,
  buildHrvPlotCache,
  buildKpPlotCache,
  buildWindPlotCache,
  computeObservedGeoDelta,
  computeRecommendedBreathGuidance,
  computeSettledHrvWindow,
  computeSpaceWeatherProvenance,
  evaluateSpaceWeatherGuard,
  HRV_SAMPLE_MS,
  HRV_SETTLE_MS,
  kpColorFor,
  type HrvSettleSample
} from '../services/space_weatherDsp.ts';
import type { KpPoint, SolarWindPoint } from '../services/spaceWeather.ts';
import { summarizeByKpBand, type GeoHrvEntry } from '../services/spaceWeatherJournal.ts';

function makeEntry(overrides: Partial<GeoHrvEntry> & { id: string }): GeoHrvEntry {
  return {
    t: Date.now(),
    kp: 2.0,
    gScale: 0,
    bz: 1.5,
    windSpeed: 360,
    coherence: 70,
    rmssd: 55,
    vlfPct: 24,
    schumann: 65,
    source: 'NOAA_LIVE',
    auto: false,
    ...overrides
  };
}

test('evaluateSpaceWeatherGuard blocks simulation, disconnected sensor, SQI rejection, stale feed, and sim weather', () => {
  const base = {
    isSimulating: false,
    isConnected: true,
    epochRejected: false,
    artifactRate: 0.05,
    isFeedStale: false,
    hasSignal: true,
    snapshotSource: 'NOAA_LIVE' as const,
    kpIndex: 3.2,
    isSettled: true,
    warmupPct: 100,
    warmupRemainingSec: 0
  };

  // All valid -> READY
  const ok = evaluateSpaceWeatherGuard(base);
  assert.equal(ok.canLogJournal, true);
  assert.equal(ok.canAccumulateHrv, true);
  assert.equal(ok.isHardwareLive, true);
  assert.equal(ok.reason, 'READY');

  // Demo heart simulator active -> strictly blocked even if isConnected=true
  const simHeart = evaluateSpaceWeatherGuard({ ...base, isSimulating: true });
  assert.equal(simHeart.canLogJournal, false);
  assert.equal(simHeart.canAccumulateHrv, false);
  assert.equal(simHeart.canShowLiveHrv, false);
  assert.equal(simHeart.isHardwareLive, false);
  assert.equal(simHeart.reason, 'SIMULATION_ACTIVE');

  // Disconnected hardware -> strictly blocked
  const offline = evaluateSpaceWeatherGuard({ ...base, isConnected: false });
  assert.equal(offline.canLogJournal, false);
  assert.equal(offline.canAccumulateHrv, false);
  assert.equal(offline.isHardwareLive, false);
  assert.equal(offline.reason, 'SENSOR_OFFLINE');

  // SQI epochRejected -> paused & blocked
  const sqiEpoch = evaluateSpaceWeatherGuard({ ...base, epochRejected: true });
  assert.equal(sqiEpoch.signalNoisy, true);
  assert.equal(sqiEpoch.canAccumulateHrv, false);
  assert.equal(sqiEpoch.canLogJournal, false);
  assert.equal(sqiEpoch.reason, 'SQI_REJECTED');

  // SQI artifactRate > 0.20 -> paused & blocked; exact 0.20 allowed
  const sqiRate = evaluateSpaceWeatherGuard({
    ...base,
    artifactRate: ARTIFACT_RATE_THRESHOLD + 0.01
  });
  assert.equal(sqiRate.signalNoisy, true);
  assert.equal(sqiRate.canLogJournal, false);
  assert.equal(sqiRate.reason, 'SQI_REJECTED');

  const sqiBorder = evaluateSpaceWeatherGuard({
    ...base,
    artifactRate: ARTIFACT_RATE_THRESHOLD
  });
  assert.equal(sqiBorder.signalNoisy, false);
  assert.equal(sqiBorder.canLogJournal, true);

  // Stale beat feed -> blocked
  const stale = evaluateSpaceWeatherGuard({ ...base, isFeedStale: true });
  assert.equal(stale.canAccumulateHrv, false);
  assert.equal(stale.canLogJournal, false);
  assert.equal(stale.reason, 'FEED_STALE');

  // Simulated weather scenario -> blocks journal writes while allowing real HRV warmup
  const simWeather = evaluateSpaceWeatherGuard({ ...base, snapshotSource: 'SIMULATED' });
  assert.equal(simWeather.canAccumulateHrv, true);
  assert.equal(simWeather.isNoaaLoggable, false);
  assert.equal(simWeather.canLogJournal, false);
  assert.equal(simWeather.reason, 'SIMULATED_WEATHER');

  // Cached NOAA with valid Kp -> allowed
  const cachedOk = evaluateSpaceWeatherGuard({ ...base, snapshotSource: 'CACHED' });
  assert.equal(cachedOk.isNoaaLoggable, true);
  assert.equal(cachedOk.canLogJournal, true);

  // Unavailable NOAA -> blocked
  const unavailable = evaluateSpaceWeatherGuard({
    ...base,
    snapshotSource: 'UNAVAILABLE',
    kpIndex: null
  });
  assert.equal(unavailable.canLogJournal, false);
  assert.equal(unavailable.reason, 'NO_NOAA_DATA');

  // Warming up -> accumulates HRV but cannot log yet
  const warming = evaluateSpaceWeatherGuard({
    ...base,
    isSettled: false,
    warmupPct: 45,
    warmupRemainingSec: 60
  });
  assert.equal(warming.canAccumulateHrv, true);
  assert.equal(warming.canLogJournal, false);
  assert.equal(warming.reason, 'WARMING_UP');
});

test('computeSettledHrvWindow handles empty buffer, warmup progress, pruning, and exact averages', () => {
  const t0 = 1_700_000_000_000;

  // Empty buffer never yields misleading zeros
  const empty = computeSettledHrvWindow([], t0);
  assert.equal(empty.isSettled, false);
  assert.equal(empty.settledAvg, null);
  assert.equal(empty.warmupPct, 0);

  // Partial 50-second buffer stays in warmup
  const partial: HrvSettleSample[] = [];
  for (let sec = 0; sec <= 50; sec += 5) {
    partial.push({ t: t0 + sec * 1000, coherence: 72, rmssd: 48, vlfPct: 22, schumann: 60 });
  }
  const warm = computeSettledHrvWindow(partial, t0 + 50_000, HRV_SETTLE_MS, HRV_SAMPLE_MS);
  assert.equal(warm.isSettled, false);
  assert.equal(warm.settledAvg, null);
  assert.ok(warm.warmupPct > 40 && warm.warmupPct < 55, `warmupPct=${warm.warmupPct}`);
  assert.ok(warm.warmupRemainingSec > 50, `remaining=${warm.warmupRemainingSec}`);

  // Full 115-second window with one expired sample and one null RMSSD
  const full: HrvSettleSample[] = [
    // Expired sample (>120 s old) must be pruned
    { t: t0 - 150_000, coherence: 10, rmssd: 10, vlfPct: 90, schumann: 10 },
    { t: t0, coherence: 60, rmssd: 40, vlfPct: 20, schumann: 50 },
    { t: t0 + 55_000, coherence: 70, rmssd: null, vlfPct: 30, schumann: 60 },
    { t: t0 + 115_000, coherence: 80, rmssd: 60, vlfPct: 40, schumann: 70 }
  ];
  const settled = computeSettledHrvWindow(full, t0 + 115_000, HRV_SETTLE_MS, HRV_SAMPLE_MS);
  assert.equal(settled.isSettled, true);
  assert.equal(settled.sampleCount, 3);
  assert.ok(settled.settledAvg !== null);
  assert.equal(settled.settledAvg.coherence, 70);
  assert.equal(settled.settledAvg.rmssd, 50); // Mean of [40, 60], ignoring null
  assert.equal(settled.settledAvg.vlfPct, 30);
  assert.equal(settled.settledAvg.schumann, 60);
});

test('computeObservedGeoDelta enforces n >= 3 per band and gates live VLF display', () => {
  const quietEntries = [
    makeEntry({ id: 'q1', kp: 1.3, coherence: 76, rmssd: 62 }),
    makeEntry({ id: 'q2', kp: 2.0, coherence: 80, rmssd: 66 }),
    makeEntry({ id: 'q3', kp: 2.7, coherence: 78, rmssd: 64 })
  ];
  const twoStorm = [
    makeEntry({ id: 's1', kp: 5.3, coherence: 64, rmssd: 50 }),
    makeEntry({ id: 's2', kp: 6.0, coherence: 62, rmssd: 48 })
  ];

  // Insufficient storm samples (<3)
  const notReady = computeObservedGeoDelta(
    summarizeByKpBand([...quietEntries, ...twoStorm]),
    250,
    1000,
    false
  );
  assert.equal(notReady.ready, false);
  assert.equal(notReady.cohDelta, null);
  assert.equal(notReady.nQuiet, 3);
  assert.equal(notReady.nStorm, 2);
  assert.equal(notReady.vlfPct, null); // Suppressed when allowLiveVlf=false

  // Add 3rd storm sample -> Storm vs Quiet becomes ready
  const threeStorm = [
    ...twoStorm,
    makeEntry({ id: 's3', kp: 6.7, coherence: 66, rmssd: 52 })
  ];
  const readyStorm = computeObservedGeoDelta(
    summarizeByKpBand([...quietEntries, ...threeStorm]),
    250,
    1000,
    true
  );
  assert.equal(readyStorm.ready, true);
  assert.equal(readyStorm.comparisonKind, 'STORM_VS_QUIET');
  assert.equal(readyStorm.cohDelta, 64 - 78);
  assert.equal(readyStorm.rmssdDelta, 50 - 64);
  assert.ok(readyStorm.pooledCohSd !== null && readyStorm.pooledCohSd > 0);
  assert.equal(readyStorm.vlfPct, 0.25);

  // Active vs Quiet fallback when Storm < 3
  const threeActive = [
    makeEntry({ id: 'a1', kp: 4.0, coherence: 72, rmssd: 58 }),
    makeEntry({ id: 'a2', kp: 4.3, coherence: 74, rmssd: 60 }),
    makeEntry({ id: 'a3', kp: 4.7, coherence: 70, rmssd: 56 })
  ];
  const readyActive = computeObservedGeoDelta(
    summarizeByKpBand([...quietEntries, ...threeActive]),
    100,
    1000,
    true
  );
  assert.equal(readyActive.ready, true);
  assert.equal(readyActive.comparisonKind, 'ACTIVE_VS_QUIET');
  assert.equal(readyActive.cohDelta, 72 - 78);
});

test('computeSpaceWeatherProvenance never tags simulated or missing data as MEASURED', () => {
  const sim = computeSpaceWeatherProvenance({
    source: 'SIMULATED',
    kpIndex: 6.0,
    solarWindSpeedKmS: 620,
    imfBzNt: -10.4,
    isHardwareLive: false,
    signalNoisy: false
  });
  assert.equal(sim.kp, 'MODEL');
  assert.equal(sim.wind, 'MODEL');
  assert.equal(sim.bz, 'MODEL');
  assert.equal(sim.personalDelta, 'EXPLORATORY');
  assert.equal(sim.liveHrv, 'MODEL');

  const livePartial = computeSpaceWeatherProvenance({
    source: 'NOAA_LIVE',
    kpIndex: 2.3,
    solarWindSpeedKmS: null,
    imfBzNt: -1.2,
    isHardwareLive: true,
    signalNoisy: false
  });
  assert.equal(livePartial.kp, 'MEASURED');
  assert.equal(livePartial.wind, 'MODEL');
  assert.equal(livePartial.bz, 'MEASURED');
  assert.equal(livePartial.personalDelta, 'EXPLORATORY');
  assert.equal(livePartial.liveHrv, 'MEASURED');

  // Noisy hardware demotes liveHrv from MEASURED to MODEL
  const noisyLive = computeSpaceWeatherProvenance({
    source: 'NOAA_LIVE',
    kpIndex: 2.3,
    solarWindSpeedKmS: 410,
    imfBzNt: 1.5,
    isHardwareLive: true,
    signalNoisy: true
  });
  assert.equal(noisyLive.liveHrv, 'MODEL');
});

test('computeRecommendedBreathGuidance honors personal RF and applies 40/60 long-exhale under geomagnetic load', () => {
  const stormDefault = computeRecommendedBreathGuidance(5.5, -8.0, null);
  assert.equal(stormDefault.rateBpm, 5.5);
  assert.equal(stormDefault.inhaleFrac, 0.40);
  assert.equal(stormDefault.exhaleFrac, 0.60);
  assert.equal(stormDefault.usesPersonalRf, false);
  assert.equal(stormDefault.reason, 'ELEVATED_GEO');

  const quietPersonal = computeRecommendedBreathGuidance(1.7, 2.0, 5.25);
  assert.equal(quietPersonal.rateBpm, 5.3);
  assert.equal(quietPersonal.inhaleFrac, 0.42);
  assert.equal(quietPersonal.usesPersonalRf, true);
  assert.equal(quietPersonal.reason, 'QUIET_BASELINE');

  const southwardPersonal = computeRecommendedBreathGuidance(2.5, -6.2, 5.8);
  assert.equal(southwardPersonal.rateBpm, 5.8);
  assert.equal(southwardPersonal.inhaleFrac, 0.40);
  assert.equal(southwardPersonal.reason, 'SOUTHWARD_BZ');
});

test('precomputed plot caches preserve telemetry null gaps and clamp HRV scatter jitter inside [0, 9]', () => {
  // Wind cache must split contiguous segments across null gaps (never bridging missing L1 samples)
  const t0 = 1_700_000_000_000;
  const windPts: SolarWindPoint[] = [
    { t: t0, speed: 410, density: 5.0, bz: 2.0, bt: 5.0 },
    { t: t0 + 60_000, speed: 430, density: 5.2, bz: -3.5, bt: 6.0 },
    { t: t0 + 120_000, speed: null, density: null, bz: null, bt: null },
    { t: t0 + 180_000, speed: 520, density: 8.1, bz: -8.2, bt: 11.0 },
    { t: t0 + 240_000, speed: 540, density: 8.4, bz: -6.4, bt: 10.5 }
  ];
  const windCache = buildWindPlotCache(windPts);
  assert.equal(windCache.speedSegments.length, 2);
  assert.equal(windCache.speedSegments[0].ts.length, 2);
  assert.equal(windCache.speedSegments[1].ts.length, 2);
  assert.equal(windCache.bzSegments.length, 2);
  assert.equal(windCache.latestSpeedIdx, 4);
  assert.equal(windCache.latestBzIdx, 4);
  assert.equal(windCache.bAbs, 10); // ceil(8.2 / 5) * 5
  assert.ok(windCache.sMin <= 400 && windCache.sMax >= 550);

  // Kp cache summary
  const kpPts: KpPoint[] = [
    { t: t0, kp: 2.3, kind: 'observed' },
    { t: t0 + 3 * 3600_000, kp: 5.3, kind: 'estimated' },
    { t: t0 + 6 * 3600_000, kp: 6.0, kind: 'predicted' }
  ];
  const kpCache = buildKpPlotCache(kpPts);
  assert.equal(kpCache.maxKp, 6.0);
  assert.equal(kpCache.stormSlots, 2);
  assert.equal(kpCache.observedCount, 1);
  assert.equal(kpCache.estimatedCount, 1);
  assert.equal(kpCache.predictedCount, 1);

  // Empty Kp cache resets cleanly
  const emptyKp = buildKpPlotCache([]);
  assert.equal(emptyKp.points.length, 0);
  assert.equal(emptyKp.maxKp, 0);

  // HRV scatter jitter stays strictly within [0, 9] even at extremes
  const hrvCache = buildHrvPlotCache([
    makeEntry({ id: 'edge-zero-aaaa', kp: 0, coherence: 85 }),
    makeEntry({ id: 'edge-nine-zzzz', kp: 9, coherence: 55 })
  ]);
  assert.equal(hrvCache.points.length, 2);
  assert.ok(hrvCache.points[0].clampedKp >= 0 && hrvCache.points[0].clampedKp <= 9);
  assert.ok(hrvCache.points[1].clampedKp >= 0 && hrvCache.points[1].clampedKp <= 9);

  // Dark and Light Kp color ramp returns distinct contrast strings
  assert.notEqual(kpColorFor(5.5, true), kpColorFor(5.5, false));
});
