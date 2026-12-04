import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_HEART_DNA_RECORDS,
  HEART_DNA_PHI,
  HEART_DNA_RUNG_COUNT,
  HEART_DNA_SIGNAL_STALE_MS,
  INITIAL_HEART_DNA_LOCK_STATE,
  appendHeartDnaTrendSample,
  canPersistHeartDnaData,
  computeHarmonicMarkers,
  computeMarkerRungMap,
  computeRungLevels,
  computeSpectralNoiseFloor,
  evaluateHeartDnaReadiness,
  evaluateHeartDnaSqiGate,
  foldVoiceIntoHrvBand,
  layoutNonOverlappingLabels,
  mergeHeartDnaRecords,
  prepareCepstrumPlotCache,
  prepareSpectralPlotCache,
  resolveHeartDnaProvenance,
  resolveHeartDnaSourceTag,
  rungIndexForFreq,
  sanitizeHeartDnaRecords,
  serializeSnapshotsToCsv,
  stepHeartDnaLockHysteresis,
  type SpectrumBinLike
} from '../services/heart_dnaDsp.ts';

function synthSpectrum(peakHz = 0.1, peakPower = 500, floor = 10): SpectrumBinLike[] {
  const bins: SpectrumBinLike[] = [];
  for (let i = 1; i <= 125; i++) {
    const f = Number((i * 0.004).toFixed(4));
    let p = floor;
    if (Math.abs(f - peakHz) <= 0.005) p = peakPower;
    else if (Math.abs(f - peakHz * 2) <= 0.005) p = peakPower * 0.35;
    else if (Math.abs(f - peakHz * HEART_DNA_PHI) <= 0.005) p = peakPower * 0.25;
    bins.push({ f, p });
  }
  return bins;
}

test('computeSpectralNoiseFloor prefers valid explicit floor and falls back to band median', () => {
  const spec = synthSpectrum(0.1, 500, 12);
  assert.equal(computeSpectralNoiseFloor(spec, 25), 25);
  assert.equal(computeSpectralNoiseFloor(spec, 0), 12);
  assert.equal(computeSpectralNoiseFloor(spec, Number.NaN), 12);
  assert.equal(computeSpectralNoiseFloor([]), 1e-9);
});

test('computeRungLevels and computeMarkerRungMap project spectrum cleanly and prioritize f0', () => {
  const spec = synthSpectrum(0.1, 500, 10);
  const levels = computeRungLevels(spec, 10, HEART_DNA_RUNG_COUNT);
  assert.equal(levels.length, HEART_DNA_RUNG_COUNT);

  const f0Idx = rungIndexForFreq(0.1, HEART_DNA_RUNG_COUNT);
  assert.ok(f0Idx >= 0 && f0Idx < HEART_DNA_RUNG_COUNT);
  assert.ok(levels[f0Idx] > 0.9, `expected bright f0 rung, got ${levels[f0Idx]}`);

  // Empty spectrum yields all-zero rungs safely
  const emptyLevels = computeRungLevels([], 10, HEART_DNA_RUNG_COUNT);
  assert.ok(emptyLevels.every(v => v === 0));

  const map = computeMarkerRungMap(0.1, HEART_DNA_RUNG_COUNT);
  assert.equal(map.get(f0Idx), 'FUNDAMENTAL');
  assert.equal(map.get(rungIndexForFreq(0.2, HEART_DNA_RUNG_COUNT)), 'INTEGER');
  assert.equal(map.get(rungIndexForFreq(0.1 * HEART_DNA_PHI, HEART_DNA_RUNG_COUNT)), 'PHI');
  assert.equal(computeMarkerRungMap(0.01).size, 0);
});

test('prepareSpectralPlotCache and prepareCepstrumPlotCache filter invalid values and cache typed arrays', () => {
  const spec: SpectrumBinLike[] = [
    { f: 0.005, p: 100 }, // below 0.01 Hz
    { f: 0.05, p: 10 },
    { f: 0.1, p: 1000 },
    { f: 0.2, p: Number.NaN },
    { f: 0.55, p: 20 } // above 0.50 Hz
  ];
  const cache = prepareSpectralPlotCache(spec, 10);
  assert.equal(cache.count, 2);
  assert.equal(cache.freqs.length, 2);
  assert.ok(Math.abs(cache.logVals[0] - 0) < 1e-5, `expected 0 dB at floor, got ${cache.logVals[0]}`);
  assert.ok(Math.abs(cache.logVals[1] - 20) < 1e-5, `expected 20 dB at 100x floor, got ${cache.logVals[1]}`);
  assert.equal(cache.maxLin, 1000);

  assert.equal(prepareSpectralPlotCache([], 10).count, 0);

  const cep = prepareCepstrumPlotCache([
    { q: 0, a: 0.1 },
    { q: 5, a: Number.NaN },
    { q: 10, a: 0.85 }
  ]);
  assert.equal(cep.count, 2);
  assert.equal(cep.maxQ, 10);
  assert.equal(prepareCepstrumPlotCache([]).count, 0);
});

test('foldVoiceIntoHrvBand octave-folds vocal pitch into HRV band and rejects invalid input', () => {
  assert.equal(foldVoiceIntoHrvBand(0, 0.1), null);
  assert.equal(foldVoiceIntoHrvBand(40, 0.1), null);
  assert.equal(foldVoiceIntoHrvBand(Number.NaN, 0.1), null);

  // 102.4 Hz / 2^10 = 0.100 Hz -> exact 0 cents / 100% match with f0 = 0.100 Hz
  const exact = foldVoiceIntoHrvBand(102.4, 0.1);
  assert.ok(exact !== null);
  assert.equal(exact.octaves, 10);
  assert.ok(Math.abs(exact.subHz - 0.1) < 1e-6);
  assert.equal(exact.centsOff, 0);
  assert.equal(exact.matchPct, 100);
});

test('computeHarmonicMarkers and layoutNonOverlappingLabels prevent label overlap on narrow plots', () => {
  const markers = computeHarmonicMarkers(0.1);
  assert.ok(markers.some(m => m.id === 'f0'));
  assert.ok(markers.some(m => m.id === 'int2'));
  assert.ok(markers.some(m => m.id === 'int3'));
  assert.ok(markers.some(m => m.id === 'phi1'));
  assert.ok(markers.some(m => m.id === 'phi2'));
  assert.ok(markers.every(m => m.f <= 0.49));
  assert.equal(computeHarmonicMarkers(0.01).length, 0);

  // Three tightly packed labels at x=100, 108, 114 with minGap=30:
  // highest priority -> tier 0, second -> tier 1, third -> hidden cleanly
  const placed = layoutNonOverlappingLabels(
    [
      { id: 'f0', x: 100, priority: 5 },
      { id: 'phi1', x: 108, priority: 4 },
      { id: 'int2', x: 114, priority: 3 }
    ],
    30
  );
  const byId = new Map(placed.map(p => [p.id, p]));
  assert.equal(byId.get('f0')?.visible, true);
  assert.equal(byId.get('f0')?.tier, 0);
  assert.equal(byId.get('phi1')?.visible, true);
  assert.equal(byId.get('phi1')?.tier, 1);
  assert.equal(byId.get('int2')?.visible, false);
});

test('evaluateHeartDnaSqiGate gates epochRejected and artifactRate strictly > 0.20', () => {
  assert.deepEqual(evaluateHeartDnaSqiGate({ epochRejected: false, artifactRate: 0.12 }), {
    gated: false,
    reason: 'NONE',
    artifactPct: 12
  });
  assert.deepEqual(evaluateHeartDnaSqiGate({ epochRejected: false, artifactRate: 0.20 }), {
    gated: false,
    reason: 'NONE',
    artifactPct: 20
  });
  assert.deepEqual(evaluateHeartDnaSqiGate({ epochRejected: false, artifactRate: 0.24 }), {
    gated: true,
    reason: 'HIGH_ARTIFACT',
    artifactPct: 24
  });
  assert.deepEqual(evaluateHeartDnaSqiGate({ epochRejected: true, artifactRate: 0.05 }), {
    gated: true,
    reason: 'EPOCH_REJECTED',
    artifactPct: 5
  });
});

test('evaluateHeartDnaReadiness distinguishes WAITING, WARMUP, STALE, SQI_GATED, and READY', () => {
  const waiting = evaluateHeartDnaReadiness({
    spectrumCount: 0,
    fundamentalHz: 0,
    dominantMode: 'CALIBRATING',
    lastFreshMs: 0,
    nowMs: 10000,
    sqiGated: false
  });
  assert.equal(waiting.state, 'WAITING');
  assert.equal(waiting.isReady, false);

  const warmup = evaluateHeartDnaReadiness({
    spectrumCount: 6,
    fundamentalHz: 0,
    dominantMode: 'CALIBRATING',
    lastFreshMs: 9500,
    nowMs: 10000,
    sqiGated: false
  });
  assert.equal(warmup.state, 'WARMUP');
  assert.equal(warmup.isReady, false);
  assert.equal(warmup.warmupPct, 60);

  const stale = evaluateHeartDnaReadiness({
    spectrumCount: 64,
    fundamentalHz: 0.1,
    dominantMode: 'MAYER_LOCK',
    lastFreshMs: 1000,
    nowMs: 1000 + HEART_DNA_SIGNAL_STALE_MS + 500,
    sqiGated: false
  });
  assert.equal(stale.state, 'STALE');
  assert.equal(stale.isStale, true);
  assert.equal(stale.isReady, false);

  const gated = evaluateHeartDnaReadiness({
    spectrumCount: 64,
    fundamentalHz: 0.1,
    dominantMode: 'MAYER_LOCK',
    lastFreshMs: 9500,
    nowMs: 10000,
    sqiGated: true
  });
  assert.equal(gated.state, 'SQI_GATED');
  assert.equal(gated.isReady, false);

  const ready = evaluateHeartDnaReadiness({
    spectrumCount: 64,
    fundamentalHz: 0.1,
    dominantMode: 'INTEGER_HARMONIC',
    lastFreshMs: 9500,
    nowMs: 10000,
    sqiGated: false
  });
  assert.equal(ready.state, 'READY');
  assert.equal(ready.isReady, true);
  assert.equal(ready.warmupPct, 100);
});

test('resolveHeartDnaProvenance strictly enforces EXPLORATORY and never labels simulator/offline as MEASURED', () => {
  // Exploratory constructs stay EXPLORATORY even on live connected Polar H10
  assert.equal(
    resolveHeartDnaProvenance('EXPLORATORY_CONSTRUCT', { isConnected: true, isSimulating: false }),
    'EXPLORATORY'
  );
  assert.equal(
    resolveHeartDnaProvenance('EXPLORATORY_CONSTRUCT', { isConnected: false, isSimulating: true }),
    'EXPLORATORY'
  );

  // Statistical null model is always MODEL
  assert.equal(
    resolveHeartDnaProvenance('STATISTICAL_MODEL', { isConnected: true, isSimulating: false }),
    'MODEL'
  );

  // Direct spectral metrics are MEASURED ONLY on connected non-simulated hardware
  assert.equal(
    resolveHeartDnaProvenance('DIRECT_SPECTRAL', { isConnected: true, isSimulating: false }),
    'MEASURED'
  );
  assert.equal(
    resolveHeartDnaProvenance('DIRECT_SPECTRAL', { isConnected: true, isSimulating: true }),
    'MODEL'
  );
  assert.equal(
    resolveHeartDnaProvenance('DIRECT_SPECTRAL', { isConnected: false, isSimulating: false }),
    'MODEL'
  );

  assert.equal(resolveHeartDnaSourceTag({ isConnected: true, isSimulating: false }), 'POLAR_H10_LIVE');
  assert.equal(resolveHeartDnaSourceTag({ isConnected: true, isSimulating: true }), 'SIMULATOR');
  assert.equal(resolveHeartDnaSourceTag({ isConnected: false, isSimulating: false }), 'UNVERIFIED_STREAM');
});

test('stepHeartDnaLockHysteresis confirms after 2 ticks, holds hysteresis band, and unlocks on SQI gate', () => {
  let st = INITIAL_HEART_DNA_LOCK_STATE;
  const good = { isReady: true, sqiGated: false, couplingIndex: 66, fundamentalSnr: 6.5, dtSec: 2 };

  st = stepHeartDnaLockHysteresis(st, good);
  assert.equal(st.locked, false);
  assert.equal(st.pendingTicks, 1);

  st = stepHeartDnaLockHysteresis(st, good);
  assert.equal(st.locked, true);
  assert.equal(st.streakSec, 2);
  assert.equal(st.longestStreakSec, 2);

  // Dip inside hysteresis margin (52 >= 48) preserves lock and advances streak
  st = stepHeartDnaLockHysteresis(st, { ...good, couplingIndex: 52 });
  assert.equal(st.locked, true);
  assert.equal(st.streakSec, 4);
  assert.equal(st.longestStreakSec, 4);

  // SQI gate unlocks immediately but remembers longestStreakSec
  st = stepHeartDnaLockHysteresis(st, { ...good, sqiGated: true });
  assert.equal(st.locked, false);
  assert.equal(st.streakSec, 0);
  assert.equal(st.longestStreakSec, 4);
});

test('canPersistHeartDnaData and mergeHeartDnaRecords strictly block simulator, disconnected, warmup, and SQI-gated writes', () => {
  assert.equal(
    canPersistHeartDnaData({ isConnected: true, isSimulating: true, isReady: true, sqiGated: false }),
    false
  );
  assert.equal(
    canPersistHeartDnaData({ isConnected: false, isSimulating: false, isReady: true, sqiGated: false }),
    false
  );
  assert.equal(
    canPersistHeartDnaData({ isConnected: true, isSimulating: false, isReady: false, sqiGated: false }),
    false
  );
  assert.equal(
    canPersistHeartDnaData({ isConnected: true, isSimulating: false, isReady: true, sqiGated: true }),
    false
  );
  assert.equal(
    canPersistHeartDnaData({ isConnected: true, isSimulating: false, isReady: true, sqiGated: false }),
    true
  );

  const blocked = mergeHeartDnaRecords(
    EMPTY_HEART_DNA_RECORDS,
    { couplingIndex: 82, integerLock: 75, phiLock: 60, streakSec: 40, fundamentalSnr: 9.2, nowMs: 12345 },
    false
  );
  assert.equal(blocked.changed, false);
  assert.deepEqual(blocked.records, EMPTY_HEART_DNA_RECORDS);

  const allowed = mergeHeartDnaRecords(
    EMPTY_HEART_DNA_RECORDS,
    { couplingIndex: 82.4, integerLock: 75.2, phiLock: 60.1, streakSec: 40, fundamentalSnr: 9.2, nowMs: 12345 },
    true
  );
  assert.equal(allowed.changed, true);
  assert.equal(allowed.records.bestCoupling, 82.4);
  assert.equal(allowed.records.longestStreakSec, 40);
  assert.equal(allowed.records.updatedAt, 12345);

  // Sanitizes corrupted localStorage payloads cleanly
  const sanitized = sanitizeHeartDnaRecords({ bestCoupling: 150, longestStreakSec: -10, bestPhiLock: 'bad' });
  assert.equal(sanitized.bestCoupling, 100);
  assert.equal(sanitized.longestStreakSec, 0);
  assert.equal(sanitized.bestPhiLock, 0);
});

test('appendHeartDnaTrendSample prunes aged entries and serializeSnapshotsToCsv includes provenance columns', () => {
  let trend = appendHeartDnaTrendSample([], { t: 100, integer: 40, phi: 30, control: 15, coupling: 55 }, 300);
  trend = appendHeartDnaTrendSample(trend, { t: 450, integer: 62, phi: 45, control: 18, coupling: 70 }, 300);
  assert.equal(trend.length, 1);
  assert.equal(trend[0].t, 450);

  // Rejects NaN sample cleanly
  const unchanged = appendHeartDnaTrendSample(
    trend,
    { t: 460, integer: Number.NaN, phi: 20, control: 10, coupling: 50 },
    300
  );
  assert.equal(unchanged.length, 1);

  const csv = serializeSnapshotsToCsv([
    {
      timestamp: '2026-01-01T00:00:00.000Z',
      dataSource: 'POLAR_H10_LIVE',
      sqiClean: true,
      fundamentalHz: 0.1,
      integerLock: 72,
      phiLock: 41,
      controlLock: 18,
      phiAdvantage: 23,
      phiZScore: 1.9,
      phiPValue: 0.03,
      couplingIndex: 76,
      fundamentalSnr: 11.4,
      peakPowerFraction: 64,
      measuredPhiRatio: 1.615,
      peakQuefrency: 10,
      coherence: 84,
      dominantMode: 'INTEGER_HARMONIC',
      confidence: 'HIGH'
    }
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('dataSource,sqiClean'));
  assert.ok(lines[1].includes('POLAR_H10_LIVE,true'));
});
