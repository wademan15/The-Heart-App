import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_HARMONICS_RECORDS,
  HARMONICS_ARTIFACT_CENTS,
  HARMONICS_HIST_BIN,
  HARMONICS_HIST_RANGE,
  HARMONICS_PR_MIN_BEATS,
  HARMONICS_REFERENCE_C_HZ,
  HARMONICS_SIGNAL_STALE_MS,
  HARMONICS_WARMUP_BEATS,
  classifyBeat,
  computeCentHistogram,
  computeHarmonicStats,
  computeHysteresisTier,
  diffNewRrBeats,
  evaluateHarmonicsState,
  getScaleDegrees,
  inspectHistogramBin,
  lissajousPair,
  mergeHarmonicsRecord,
  recoverHeartHzFromValue,
  recoverRrPairFromInterval,
  resolveHarmonicsProvenance,
  snapToTemperamentSafe,
  type RawBeat
} from '../services/harmonicsDsp.ts';

function makeRawBeats(rrs: number[]): RawBeat[] {
  const out: RawBeat[] = [];
  for (let i = 1; i < rrs.length; i++) {
    out.push({ beatIndex: i, prevRr: rrs[i - 1], rr: rrs[i] });
  }
  return out;
}

test('snapToTemperamentSafe carries octave cleanly at 1200 c boundary (511.95 Hz -> C5, not C4)', () => {
  const c4 = snapToTemperamentSafe(256, 'JUST_INTONATION');
  assert.equal(c4.note, 'C4');
  assert.ok(Math.abs(c4.hz - 256) < 1e-6);

  const c5Boundary = snapToTemperamentSafe(511.95, 'JUST_INTONATION');
  assert.equal(c5Boundary.note, 'C5', `Expected C5, got ${c5Boundary.note}`);
  assert.ok(Math.abs(c5Boundary.hz - 512) < 1e-3, `Expected 512 Hz, got ${c5Boundary.hz}`);

  const c3Boundary = snapToTemperamentSafe(255.98, '12_TET');
  assert.equal(c3Boundary.note, 'C4', `Expected C4, got ${c3Boundary.note}`);
  assert.ok(Math.abs(c3Boundary.hz - 256) < 1e-3);

  // Invalid inputs safely fall back to scientific C4 = 256 Hz
  const bad = snapToTemperamentSafe(NaN, '12_TET');
  assert.equal(bad.hz, HARMONICS_REFERENCE_C_HZ);
  assert.equal(bad.note, 'C4');

  // 19-EDO emits microtonal step notation
  const micro = snapToTemperamentSafe(256 * Math.pow(2, (3 * 1200) / 19 / 1200), '19_EDO');
  assert.ok(micro.note.includes('3\\19'), `Expected 19-EDO step marker, got ${micro.note}`);
});

test('recoverHeartHzFromValue & recoverRrPairFromInterval handle both Hz (HarmonicAnalyzer) and legacy BPM', () => {
  // True Hz input (~1.0 Hz = 60 BPM = 1000 ms RR)
  const hzFromHz = recoverHeartHzFromValue(1.0);
  assert.ok(hzFromHz !== null && Math.abs(hzFromHz - 1.0) < 1e-6);

  // Legacy BPM input (60 BPM = 1.0 Hz = 1000 ms RR)
  const hzFromBpm = recoverHeartHzFromValue(60);
  assert.ok(hzFromBpm !== null && Math.abs(hzFromBpm - 1.0) < 1e-6);

  // Paired recovery from HarmonicAnalyzer Hz values (1000/800 = 1.25 Hz -> 1000/900 = 1.1111 Hz)
  const pairHz = recoverRrPairFromInterval(1000 / 800, 1000 / 900);
  assert.ok(pairHz !== null);
  assert.ok(Math.abs(pairHz.prevRr - 800) < 1e-4);
  assert.ok(Math.abs(pairHz.rr - 900) < 1e-4);

  // Paired recovery from legacy BPM values
  const pairBpm = recoverRrPairFromInterval(75, 66.6667);
  assert.ok(pairBpm !== null);
  assert.ok(Math.abs(pairBpm.prevRr - 800) < 1e-2);
  assert.ok(Math.abs(pairBpm.rr - 900) < 1e-2);

  // Rejects non-finite and out-of-range physiological values
  assert.equal(recoverHeartHzFromValue(0), null);
  assert.equal(recoverHeartHzFromValue(-5), null);
  assert.equal(recoverHeartHzFromValue(NaN), null);
  assert.equal(recoverHeartHzFromValue(5.0), null); // 200 ms < 280 ms min RR
  assert.equal(recoverRrPairFromInterval(1.0, 0), null);
});

test('classifyBeat respects temperament tables, signed cent direction, and artifact thresholds', () => {
  // Pure Just Intonation Major 2nd (9:8 = 203.91 c) lengthening (+ = deceleration)
  const justM2 = classifyBeat(800, 900, 'JUST_INTONATION');
  assert.equal(justM2.isArtifact, false);
  assert.equal(justM2.degree.name, 'Major 2nd');
  assert.ok(justM2.signedCents > 203 && justM2.signedCents < 204.5);
  assert.ok(Math.abs(justM2.deviation) < 0.05);

  // Same physical 9:8 ratio in 12-TET has +3.91 c deviation from 200 c Major 2nd
  const tetM2 = classifyBeat(800, 900, '12_TET');
  assert.equal(tetM2.degree.name, 'Major 2nd');
  assert.ok(Math.abs(tetM2.deviation - 3.91) < 0.05);

  // Shortening (speeding) yields negative signedCents
  const accel = classifyBeat(900, 800, 'JUST_INTONATION');
  assert.ok(accel.signedCents < -203);
  assert.equal(accel.degree.name, 'Major 2nd');

  // Missed/ectopic ratio (> 454 c, ~1.30:1) flagged as artifact with 0 consonance
  const ectopic = classifyBeat(800, 1200, 'JUST_INTONATION');
  assert.ok(Math.abs(ectopic.signedCents) > HARMONICS_ARTIFACT_CENTS);
  assert.equal(ectopic.isArtifact, true);
  assert.equal(ectopic.consonance, 0);

  // Out-of-bounds RR flagged as artifact
  const outOfRange = classifyBeat(200, 200, 'JUST_INTONATION');
  assert.equal(outOfRange.isArtifact, true);
});

test('diffNewRrBeats handles empty-buffer reset, session shrink, ring shifts, and 0 c Unison beats', () => {
  // Empty array after active session triggers reset
  const cleared = diffNewRrBeats([850, 860, 870, 880], 20, [], 1000);
  assert.equal(cleared.added, 0);
  assert.equal(cleared.shouldReset, true);

  // Single beat after active session triggers reset
  const single = diffNewRrBeats([850, 860, 870], 10, [850], 1000);
  assert.equal(single.added, 0);
  assert.equal(single.shouldReset, true);

  // Growing buffer appends exact delta
  const prev = [800, 810, 820, 830, 840];
  const next = [800, 810, 820, 830, 840, 855, 870];
  const grow = diffNewRrBeats(prev, prev.length, next, 1700);
  assert.equal(grow.added, 2);
  assert.equal(grow.shouldReset, false);

  // Shrinking array (new session restarted with fewer beats) triggers reset
  const shrink = diffNewRrBeats([810, 820, 830, 840, 850], 50, [900, 910, 920], 900);
  assert.equal(shrink.shouldReset, true);
  assert.equal(shrink.added, 2);

  // Fixed-capacity ring buffer shifted by 2 beats
  const ringPrev = Array.from({ length: 30 }, (_, i) => 800 + i * 3);
  const ringNext = [...ringPrev.slice(2), 895, 902];
  const ringDiff = diffNewRrBeats(ringPrev.slice(-16), ringPrev.length, ringNext, 1800);
  assert.equal(ringDiff.added, 2);
  assert.equal(ringDiff.shouldReset, false);

  // Identical tail with no new beat emits 0
  const noChange = diffNewRrBeats(ringPrev.slice(-16), ringPrev.length, ringPrev, 500);
  assert.equal(noChange.added, 0);
  assert.equal(noChange.shouldReset, false);

  // Constant flat RR (0 c Unison pairs) still counts beats based on elapsed time without premature double count
  const flat = new Array(20).fill(900);
  const tooEarly = diffNewRrBeats(flat.slice(-16), flat.length, flat, 400);
  assert.equal(tooEarly.added, 0);
  const oneBeat = diffNewRrBeats(flat.slice(-16), flat.length, flat, 900);
  assert.equal(oneBeat.added, 1);
  assert.equal(oneBeat.shouldReset, false);
});

test('computeHarmonicStats enforces warmup threshold and triggers flat-RR consonance paradox guard', () => {
  // Below warmup (< 8 valid beat pairs)
  const shortBeats = makeRawBeats([850, 870, 890, 910, 895, 875]);
  const shortStats = computeHarmonicStats(shortBeats, 'JUST_INTONATION');
  assert.equal(shortStats.nValid, 5);
  assert.equal(shortStats.isWarmedUp, false);
  assert.equal(shortStats.isStandby, false);
  assert.ok(shortStats.warmupPct > 60 && shortStats.warmupPct < 65);

  // Rigid flat RR (RMSSD ~ 2 ms < 15 ms, high Unison occupancy) triggers paradox guard
  const rigidRr = Array.from({ length: 24 }, (_, i) => 820 + (i % 2 === 0 ? 1 : -1));
  const rigidStats = computeHarmonicStats(makeRawBeats(rigidRr), 'JUST_INTONATION');
  assert.equal(rigidStats.isWarmedUp, true);
  assert.ok(rigidStats.effectiveRmssd !== null && rigidStats.effectiveRmssd < 15);
  assert.equal(rigidStats.isRigidFlatRr, true);

  // Healthy resonant RSA swing (RMSSD > 40 ms) does NOT trigger rigidity guard
  const healthyRr = Array.from({ length: 28 }, (_, i) => 900 + 85 * Math.sin((i / 10) * Math.PI * 2));
  const healthyStats = computeHarmonicStats(makeRawBeats(healthyRr), 'JUST_INTONATION');
  assert.equal(healthyStats.isWarmedUp, true);
  assert.ok(healthyStats.effectiveRmssd !== null && healthyStats.effectiveRmssd > 30);
  assert.equal(healthyStats.isRigidFlatRr, false);
  assert.ok(healthyStats.slowPct > 35 && healthyStats.slowPct < 65);
  assert.ok(Math.abs(healthyStats.slowPct + healthyStats.speedPct - 100) < 1e-6);
});

test('two intervals that are about as frequent do not swap the lead every few beats', () => {
  // Steps of about 90 and 200 cents, up and down, in an irregular order and equally often
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rrs = [900];
  for (let i = 0; i < 400; i++) {
    const cents = random() < 0.5 ? 112 : 204;
    const last = rrs[rrs.length - 1];
    const up = last < 800 || (last < 1050 && random() < 0.5);
    rrs.push(last * 2 ** ((up ? cents : -cents) / 1200));
  }
  const beats = makeRawBeats(rrs);
  const names: string[] = [];
  const mostCommon: string[] = [];
  const rows: string[] = [];
  for (let n = 40; n <= beats.length; n++) {
    const stats = computeHarmonicStats(beats.slice(0, n), 'JUST_INTONATION');
    names.push(stats.dominant?.name ?? '');
    rows.push(stats.occupancyList.map(o => o.name).join(', '));
    const counts = new Map<string, number>();
    for (const b of stats.beats.filter(x => !x.isArtifact).slice(-32)) counts.set(b.degree.name, (counts.get(b.degree.name) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    mostCommon.push(top[0]);
    // Whoever leads is never more than two beats behind the most frequent one
    assert.ok((counts.get(names[names.length - 1]) ?? 0) >= top[1] - 2);
  }
  const swaps = (list: string[]) => list.filter((x, i) => i > 0 && x !== list[i - 1]).length;
  assert.ok(swaps(names) * 2 < swaps(mostCommon), `${swaps(names)} swaps, ${swaps(mostCommon)} without the margin`);
  // The list of intervals keeps every row in its place, whichever is ahead
  assert.equal(swaps(rows), 0, [...new Set(rows)].join(' | '));
});

test('computeCentHistogram and inspectHistogramBin cache exact bins outside rAF loop', () => {
  // Build known beat pairs: Unison (0 c), +M2 (~204 c), -M2 (~-204 c), and one artifact (excluded)
  const rrs = [800, 800, 900, 800, 1400, 800];
  const stats = computeHarmonicStats(makeRawBeats(rrs), 'JUST_INTONATION');
  const hist = computeCentHistogram(stats.beats, 'JUST_INTONATION');

  assert.equal(hist.nBins, Math.round((2 * HARMONICS_HIST_RANGE) / HARMONICS_HIST_BIN));
  assert.equal(hist.totalPlotted, stats.nValid);
  let sum = 0;
  for (let i = 0; i < hist.nBins; i++) sum += hist.counts[i];
  assert.equal(sum, stats.nValid);

  // Inspect center bin around 0 c
  const centerIdx = Math.floor(HARMONICS_HIST_RANGE / HARMONICS_HIST_BIN);
  const inspected = inspectHistogramBin(centerIdx, hist, 'JUST_INTONATION');
  assert.ok(inspected !== null);
  assert.equal(inspected.nearestDegree.name, 'Unison');
  assert.equal(inspectHistogramBin(-1, hist, 'JUST_INTONATION'), null);
  assert.equal(inspectHistogramBin(999, hist, 'JUST_INTONATION'), null);
});

test('resolveHarmonicsProvenance never labels simulator or disconnected data as MEASURED and gates SQI', () => {
  const now = 50000;

  // Live Polar H10 hardware, fresh, clean -> MEASURED for RR metrics & persistence allowed
  const live = resolveHarmonicsProvenance({
    isConnected: true,
    isSimulating: false,
    epochRejected: false,
    artifactRate: 0.04,
    hasData: true,
    lastBeatWallMs: now - 900,
    nowWallMs: now
  });
  assert.equal(live.sourceMode, 'LIVE_HARDWARE');
  assert.equal(live.isHardwareVerified, true);
  assert.equal(live.rrProvenance, 'MEASURED');
  assert.equal(live.temperamentProvenance, 'MODEL');
  assert.equal(live.consonanceProvenance, 'EXPLORATORY');
  assert.equal(live.signalNoisy, false);
  assert.equal(live.canPersistRecords, true);

  // Simulator active -> NEVER MEASURED, NEVER persists
  const sim = resolveHarmonicsProvenance({
    isConnected: true,
    isSimulating: true,
    hasData: true,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(sim.sourceMode, 'SIMULATOR');
  assert.equal(sim.rrProvenance, 'MODEL');
  assert.equal(sim.canPersistRecords, false);

  // Fallback telemetrySource === 'SIMULATOR' when optional props are omitted
  const simFallback = resolveHarmonicsProvenance({
    telemetrySource: 'SIMULATOR',
    hasData: true,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(simFallback.sourceMode, 'SIMULATOR');
  assert.equal(simFallback.rrProvenance, 'MODEL');
  assert.equal(simFallback.canPersistRecords, false);

  // Disconnected / unverified -> NEVER MEASURED, NEVER persists
  const unverified = resolveHarmonicsProvenance({
    isConnected: false,
    isSimulating: false,
    hasData: true,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(unverified.sourceMode, 'UNVERIFIED');
  assert.equal(unverified.rrProvenance, 'MODEL');
  assert.equal(unverified.canPersistRecords, false);

  // SQI gate via artifactRate > 0.20 blocks persistence
  const noisy = resolveHarmonicsProvenance({
    isConnected: true,
    isSimulating: false,
    artifactRate: 0.25,
    hasData: true,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(noisy.signalNoisy, true);
  assert.equal(noisy.canPersistRecords, false);

  // SQI gate via epochRejected blocks persistence
  const rejected = resolveHarmonicsProvenance({
    isConnected: true,
    isSimulating: false,
    epochRejected: true,
    artifactRate: 0.05,
    hasData: true,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(rejected.signalNoisy, true);
  assert.equal(rejected.canPersistRecords, false);

  // Stale signal (> 8 s) blocks persistence unless frozen
  const stale = resolveHarmonicsProvenance({
    isConnected: true,
    isSimulating: false,
    hasData: true,
    lastBeatWallMs: now - HARMONICS_SIGNAL_STALE_MS - 500,
    nowWallMs: now
  });
  assert.equal(stale.isFresh, false);
  assert.equal(stale.canPersistRecords, false);
});

test('mergeHarmonicsRecord enforces hardware-only, non-rigid, settled PR persistence', () => {
  const sample = {
    nValid: HARMONICS_PR_MIN_BEATS + 4,
    newCleanBeats: 2,
    consonance: 86,
    lockPct: 72,
    currentPureLockStreakBeats: 9,
    isRigidFlatRr: false,
    nowMs: 1700000000000
  };

  // Blocked when canPersist is false (simulator / disconnected / SQI gated)
  const blocked = mergeHarmonicsRecord(EMPTY_HARMONICS_RECORDS, sample, false);
  assert.equal(blocked.changed, false);
  assert.deepEqual(blocked.records, EMPTY_HARMONICS_RECORDS);

  // Blocked when rigid flat RR paradox is active
  const rigidBlocked = mergeHarmonicsRecord(
    EMPTY_HARMONICS_RECORDS,
    { ...sample, isRigidFlatRr: true },
    true
  );
  assert.equal(rigidBlocked.changed, false);
  assert.deepEqual(rigidBlocked.records, EMPTY_HARMONICS_RECORDS);

  // Blocked during warmup (< 8 valid beats)
  const warmupBlocked = mergeHarmonicsRecord(
    EMPTY_HARMONICS_RECORDS,
    { ...sample, nValid: HARMONICS_WARMUP_BEATS - 1 },
    true
  );
  assert.equal(warmupBlocked.changed, false);

  // Accepted on verified clean non-rigid live hardware
  const saved = mergeHarmonicsRecord(EMPTY_HARMONICS_RECORDS, sample, true);
  assert.equal(saved.changed, true);
  assert.equal(saved.records.bestConsonancePct, 86);
  assert.equal(saved.records.bestLockPct, 72);
  assert.equal(saved.records.longestPureLockBeats, 9);
  assert.equal(saved.records.totalCleanBeats, 2);
});

test('computeHysteresisTier, evaluateHarmonicsState, and lissajousPair behave deterministically', () => {
  assert.equal(computeHysteresisTier(0, 61, false), 0);
  assert.equal(computeHysteresisTier(0, 63, false), 1);
  assert.equal(computeHysteresisTier(1, 55, false), 1); // hysteresis holds above 52
  assert.equal(computeHysteresisTier(1, 51, false), 0); // drops below 52
  assert.equal(computeHysteresisTier(1, 83, false), 2);
  assert.equal(computeHysteresisTier(2, 76, false), 2); // holds above 74
  assert.equal(computeHysteresisTier(2, 73, false), 1);
  assert.equal(computeHysteresisTier(2, 95, true), 0); // reset during warmup/SQI/standby

  assert.equal(evaluateHarmonicsState({ n: 0, isWarmedUp: false, isRigidFlatRr: false }, { isFresh: false, signalNoisy: false }, 0), 'STANDBY');
  assert.equal(evaluateHarmonicsState({ n: 12, isWarmedUp: true, isRigidFlatRr: false }, { isFresh: false, signalNoisy: false }, 1), 'STALE');
  assert.equal(evaluateHarmonicsState({ n: 12, isWarmedUp: true, isRigidFlatRr: false }, { isFresh: true, signalNoisy: true }, 2), 'SQI_GATED');
  assert.equal(evaluateHarmonicsState({ n: 5, isWarmedUp: false, isRigidFlatRr: false }, { isFresh: true, signalNoisy: false }, 0), 'WARMUP');
  assert.equal(evaluateHarmonicsState({ n: 20, isWarmedUp: true, isRigidFlatRr: true }, { isFresh: true, signalNoisy: false }, 2), 'RIGID_FLAT_RR');
  assert.equal(evaluateHarmonicsState({ n: 20, isWarmedUp: true, isRigidFlatRr: false }, { isFresh: true, signalNoisy: false }, 2), 'PURE_LOCK');

  // Perfect fifth (701.955 c) maps to exact 3:2 Lissajous pair
  assert.deepEqual(lissajousPair(701.955), [3, 2]);
  assert.deepEqual(lissajousPair(0), [1, 1]);
  assert.deepEqual(lissajousPair(NaN), [1, 1]);

  // All 6 tuning systems produce valid sorted scale degree tables
  for (const sys of ['JUST_INTONATION', 'PYTHAGOREAN', 'MEANTONE', 'WELL_TEMPERED', '12_TET', '19_EDO'] as const) {
    const degs = getScaleDegrees(sys);
    assert.ok(degs.length >= 13);
    assert.equal(degs[0].cents, 0);
    assert.ok(Math.abs(degs[degs.length - 1].cents - 1200) < 1e-6);
  }
});
