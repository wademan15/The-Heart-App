import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCapturedBeats,
  buildCohortCurveCache,
  computeCaptureQuality,
  computeLinearHrDriftBpm,
  computeRollingWindowSeries,
  computeSevenDayTrend,
  evaluatePersistenceGuard,
  evaluateReadiness,
  extractNewRrBeats
} from '../services/vagal_ageDsp.ts';
import { expectedLnRmssd, lnRmssdAtPercentile, NORM_MAX_AGE, NORM_MIN_AGE } from '../services/vagalAgeNorms.ts';

function synthStationaryHighRsaBeats(count: number, meanRrMs = 1100, ampMs = 90): number[] {
  // Simulates a fit resting adult with strong stationary RSA (~54 bpm, high HRV)
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    // ~5 beats per breath cycle (12 breaths/min)
    const rr = meanRrMs + ampMs * Math.sin((2 * Math.PI * i) / 5);
    out.push(Math.round(rr));
  }
  return out;
}

function synthDriftingRecoveryBeats(count: number, startHr = 90, endHr = 66): number[] {
  // Simulates post-movement HR settling ramp (non-stationary)
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const frac = i / Math.max(1, count - 1);
    const hr = startHr + (endHr - startHr) * frac;
    out.push(Math.round(60000 / hr));
  }
  return out;
}

test('extractNewRrBeats handles initial fill, growth, rolling cap, duplicates, and empty reset', () => {
  // Initial fill caps batch at 3
  const init = extractNewRrBeats([], [810, 820, 830, 840, 850]);
  assert.equal(init.reset, false);
  assert.deepEqual(init.beats, [830, 840, 850]);

  // Incremental append
  const prev = [810, 820, 830, 840, 850];
  const grown = [810, 820, 830, 840, 850, 860, 870];
  const inc = extractNewRrBeats(prev, grown);
  assert.equal(inc.reset, false);
  assert.deepEqual(inc.beats, [860, 870]);

  // Duplicate content yields zero new beats
  const dup = extractNewRrBeats(grown, [...grown]);
  assert.equal(dup.reset, false);
  assert.deepEqual(dup.beats, []);

  // Capped rolling buffer shift by 2 beats
  const shifted = [830, 840, 850, 860, 870, 880, 890];
  const cap = extractNewRrBeats(grown, shifted);
  assert.equal(cap.reset, false);
  assert.deepEqual(cap.beats, [880, 890]);

  // Empty array resets cleanly
  const emptied = extractNewRrBeats(shifted, []);
  assert.equal(emptied.reset, true);
  assert.deepEqual(emptied.beats, []);

  // Abrupt stream switch triggers reset
  const switched = extractNewRrBeats(shifted, [600, 605, 610, 615, 620, 625, 630]);
  assert.equal(switched.reset, true);
  assert.deepEqual(switched.beats, [620, 625, 630]);
});

test('stationary high-HRV RSA beats score READY with low linear HR drift and high quality', () => {
  const rrs = synthStationaryHighRsaBeats(35, 1100, 95);
  const stats = analyzeCapturedBeats(rrs);
  assert.notEqual(stats, null);
  assert.ok(stats!.rmssd > 50, `expected high RMSSD, got ${stats!.rmssd}`);
  assert.ok(stats!.hrDriftBpm < 1.5, `stationary RSA should have tiny linear drift, got ${stats!.hrDriftBpm}`);

  const quality = computeCaptureQuality(stats!, 0);
  assert.ok(quality >= 90, `stationary high-HRV capture should score >= 90, got ${quality}`);

  const readiness = evaluateReadiness({
    beatStats: stats,
    rawBeatCount: rrs.length,
    windowSpanSec: 30,
    isSignalFresh: true,
    epochRejected: false,
    artifactRate: 0,
    isPacedBreathing: false
  });
  assert.equal(readiness.ready, true);
  assert.equal(readiness.code, 'READY');
  assert.equal(readiness.signalNoisy, false);
});

test('non-stationary post-movement HR ramp is caught as SETTLING and lowers quality', () => {
  const rrs = synthDriftingRecoveryBeats(35, 92, 68);
  const stats = analyzeCapturedBeats(rrs);
  assert.notEqual(stats, null);
  assert.ok(stats!.hrDriftBpm > 18, `expected large linear drift, got ${stats!.hrDriftBpm}`);

  const driftDirect = computeLinearHrDriftBpm([90, 86, 82, 78, 74, 70]);
  assert.ok(Math.abs(driftDirect - 20) < 0.01, `exact ramp drift should be 20, got ${driftDirect}`);

  const quality = computeCaptureQuality(stats!, 0);
  assert.ok(quality < 25, `large HR drift should severely penalize quality, got ${quality}`);

  const readiness = evaluateReadiness({
    beatStats: stats,
    rawBeatCount: rrs.length,
    windowSpanSec: 30,
    isSignalFresh: true,
    epochRejected: false,
    artifactRate: 0,
    isPacedBreathing: false
  });
  assert.equal(readiness.ready, false);
  assert.equal(readiness.code, 'SETTLING');
});

test('a slow, steady breath is not a drifting heart, whenever it is read', () => {
  // Six breaths a minute that swing the rate from 54 to 70, read at every moment of the breath
  for (let phase = 0; phase < 24; phase++) {
    const hrs = Array.from({ length: 31 }, (_, beat) => 62 + 8 * Math.sin((2 * Math.PI * beat) / 10.3 + (phase * Math.PI) / 12));
    const drift = computeLinearHrDriftBpm(hrs);
    assert.ok(drift < 2, `drift ${drift.toFixed(1)} bpm at phase ${phase}`);
    // A real drift under the same breath is still read, to within the same margin
    const ramp = computeLinearHrDriftBpm(hrs.map((hr, i) => hr - (12 * i) / 30));
    assert.ok(Math.abs(ramp - 12) < 2, `ramp of 12 read as ${ramp.toFixed(1)}`);
  }
});

test('ectopic spikes are rejected without creating artificial successive-difference jumps', () => {
  // Clean baseline with exact ~30 ms alternating beat diffs, plus two large ectopic spikes
  const cleanPattern: number[] = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 840 : 870));
  const withEctopics: number[] = [...cleanPattern];
  withEctopics[10] = 420; // premature ectopic
  withEctopics[20] = 1480; // compensatory pause

  const cleanStats = analyzeCapturedBeats(cleanPattern);
  const noisyStats = analyzeCapturedBeats(withEctopics);
  assert.notEqual(cleanStats, null);
  assert.notEqual(noisyStats, null);
  assert.ok(Math.abs(cleanStats!.rmssd - 30) < 0.5);
  assert.ok(Math.abs(noisyStats!.rmssd - 30) < 1.0, `ectopic leaked into RMSSD: ${noisyStats!.rmssd}`);
  assert.ok(noisyStats!.validFrac < 1 && noisyStats!.validFrac > 0.85);
});

test('evaluatePersistenceGuard strictly enforces real-hardware-only and clean SQI persistence', () => {
  assert.deepEqual(
    evaluatePersistenceGuard({
      isSimulating: true,
      isConnected: true,
      hasLiveSignal: true,
      signalNoisy: false,
      validFrac: 1
    }),
    { allowed: false, reason: 'SIMULATING' }
  );

  assert.deepEqual(
    evaluatePersistenceGuard({
      isSimulating: false,
      isConnected: false,
      hasLiveSignal: true,
      signalNoisy: false,
      validFrac: 1
    }),
    { allowed: false, reason: 'DISCONNECTED' }
  );

  assert.deepEqual(
    evaluatePersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: true,
      signalNoisy: true,
      validFrac: 0.95
    }),
    { allowed: false, reason: 'NOISY_SQI' }
  );

  assert.deepEqual(
    evaluatePersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: true,
      signalNoisy: false,
      validFrac: 0.72
    }),
    { allowed: false, reason: 'NOISY_SQI' }
  );

  assert.deepEqual(
    evaluatePersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: true,
      signalNoisy: false,
      validFrac: 0.96
    }),
    { allowed: true, reason: 'OK' }
  );
});

test('evaluateReadiness handles warmup progression, external SQI rejection, and paced breathing', () => {
  const shortRrs = synthStationaryHighRsaBeats(10, 900, 40);
  const shortStats = analyzeCapturedBeats(shortRrs);

  const warming = evaluateReadiness({
    beatStats: shortStats,
    rawBeatCount: shortRrs.length,
    windowSpanSec: 9,
    isSignalFresh: true,
    isPacedBreathing: false
  });
  assert.equal(warming.ready, false);
  assert.equal(warming.code, 'WARMING_UP');
  assert.ok(warming.warmupProgress > 0 && warming.warmupProgress < 0.7);

  const fullRrs = synthStationaryHighRsaBeats(32, 900, 40);
  const fullStats = analyzeCapturedBeats(fullRrs);

  const sqiBlocked = evaluateReadiness({
    beatStats: fullStats,
    rawBeatCount: fullRrs.length,
    windowSpanSec: 30,
    isSignalFresh: true,
    epochRejected: true,
    artifactRate: 0.28,
    isPacedBreathing: false
  });
  assert.equal(sqiBlocked.ready, false);
  assert.equal(sqiBlocked.code, 'NOISY');
  assert.equal(sqiBlocked.signalNoisy, true);

  const paced = evaluateReadiness({
    beatStats: fullStats,
    rawBeatCount: fullRrs.length,
    windowSpanSec: 30,
    isSignalFresh: true,
    epochRejected: false,
    artifactRate: 0.02,
    isPacedBreathing: true
  });
  assert.equal(paced.ready, true);
  assert.equal(paced.code, 'PACED');
});

test('computeSevenDayTrend matches exact 7-day sliding window mean in chronological order', () => {
  const day = 86400000;
  const base = 1700000000000;
  // Unsorted input (newest first, as stored in log)
  const entries = [
    { timestamp: base + 10 * day, lnRmssd: 4.0 },
    { timestamp: base + 8 * day, lnRmssd: 3.6 },
    { timestamp: base + 2 * day, lnRmssd: 3.2 },
    { timestamp: base + 0 * day, lnRmssd: 3.0 }
  ];
  const trend = computeSevenDayTrend(entries);
  assert.equal(trend.length, 4);
  assert.equal(trend[0].timestamp, base);
  assert.ok(Math.abs(trend[0].rollingMeanLn - 3.0) < 1e-9);
  assert.ok(Math.abs(trend[1].rollingMeanLn - 3.1) < 1e-9); // day 0 + day 2
  assert.ok(Math.abs(trend[2].rollingMeanLn - 3.4) < 1e-9); // day 2 + day 8 (day 0 expired: 8-0=8 > 7)
  assert.ok(Math.abs(trend[3].rollingMeanLn - 3.8) < 1e-9); // day 8 + day 10 (day 2 expired: 10-2=8 > 7)
});

test('computeRollingWindowSeries and buildCohortCurveCache produce valid finite spline inputs', () => {
  const now = 1700000060000;
  const beats = synthStationaryHighRsaBeats(55, 920, 55).map((rr, idx, arr) => ({
    t: now - (arr.length - 1 - idx) * 920,
    rr
  }));
  const series = computeRollingWindowSeries(beats, now, 60, 12);
  assert.ok(series.length >= 10, `expected rolling series points, got ${series.length}`);
  for (let i = 1; i < series.length; i++) {
    assert.ok(series[i].t > series[i - 1].t);
    assert.ok(Number.isFinite(series[i].lnRmssd) && series[i].rmssd > 3);
  }
  assert.deepEqual(computeRollingWindowSeries([], now), []);

  const cache = buildCohortCurveCache(
    NORM_MIN_AGE,
    NORM_MAX_AGE,
    a => expectedLnRmssd(a, 'pooled'),
    (a, p) => lnRmssdAtPercentile(a, p, 'pooled'),
    2
  );
  assert.equal(cache.ages[0], NORM_MIN_AGE);
  assert.equal(cache.ages[cache.ages.length - 1], NORM_MAX_AGE);
  for (let i = 0; i < cache.ages.length; i++) {
    assert.ok(cache.p10Ln[i] < cache.p25Ln[i]);
    assert.ok(cache.p25Ln[i] < cache.medianLn[i]);
    assert.ok(cache.medianLn[i] < cache.p75Ln[i]);
    assert.ok(cache.p75Ln[i] < cache.p90Ln[i]);
  }
});
