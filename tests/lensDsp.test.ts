import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LENS_ARTIFACT_GATE_RATE,
  LENS_BASELINE_STORAGE_KEY,
  LENS_MIN_BEATS,
  LENS_RANDOM_PIP,
  LENS_RING_BEATS,
  LENS_SIGNAL_STALE_MS,
  SEG_ACCEL,
  SEG_ALT,
  SEG_DECEL,
  SEG_FLAT,
  analyzeLensWindow,
  buildLensCsv,
  canPersistLensHardware,
  classifyLensStatus,
  clearLensBaseline,
  computeHrf,
  computeLensAudioParams,
  detectRrBufferChange,
  evaluateLensQuality,
  persistLensBaseline,
  prepareLensRingCache,
  prepareLensTrendCache,
  readLensBaseline,
  resolveLensProvenance,
  sliceWindow,
  summarizeLensTrend
} from '../services/lensDsp.ts';
import type { LensBaselineSnapshot, StorageLike } from '../services/lensDsp.ts';

function createMemoryStorage(): {
  storage: StorageLike;
  writes: number;
  removals: number;
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  const state = {
    writes: 0,
    removals: 0,
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        state.writes++;
        map.set(key, value);
      },
      removeItem: (key: string) => {
        state.removals++;
        map.delete(key);
      }
    }
  };
  return state;
}

function synthSmoothRsa(beats = 120, periodBeats = 10, ampMs = 60, meanMs = 880): number[] {
  const out: number[] = [];
  for (let i = 0; i < beats; i++) {
    out.push(meanMs + ampMs * Math.sin((2 * Math.PI * i) / periodBeats));
  }
  return out;
}

function synthPureAlternation(beats = 120, stepMs = 35, meanMs = 850): number[] {
  const out: number[] = [];
  for (let i = 0; i < beats; i++) {
    out.push(meanMs + (i % 2 === 0 ? -stepMs : stepMs));
  }
  return out;
}

test('computeHrf recovers smooth RSA wave with low PIP, PAS, PSS and long mean run length', () => {
  const rr = synthSmoothRsa(140, 12, 65, 900);
  const hrf = computeHrf(rr);

  assert.equal(hrf.nBeats, 140);
  assert.equal(hrf.isFlatline, false);
  assert.ok(hrf.pip < 25, `expected low PIP for smooth RSA, got ${hrf.pip}`);
  assert.equal(hrf.pas, 0, `expected 0% PAS for smooth RSA, got ${hrf.pas}`);
  assert.ok(hrf.pss < 15, `expected low PSS for smooth RSA, got ${hrf.pss}`);
  assert.ok(hrf.ials < 0.25, `expected low IALS, got ${hrf.ials}`);
  assert.ok(hrf.meanRunLength > 4, `expected meanRunLength > 4, got ${hrf.meanRunLength}`);
  assert.ok(hrf.wavefrontOrderPct > 60, `expected high wavefrontOrderPct, got ${hrf.wavefrontOrderPct}`);
  assert.ok(hrf.runBreakdown.len3PlusPct > 85, `expected mostly >=3 runs, got ${hrf.runBreakdown.len3PlusPct}`);
  assert.equal(hrf.classes.length, LENS_RING_BEATS);
  assert.equal(hrf.deltaNnTail.length, LENS_RING_BEATS);
});

test('computeHrf yields exact 100% PIP, PAS, PSS and IALS=1.0 on pure beat-to-beat alternation', () => {
  const rr = synthPureAlternation(90, 40, 860);
  const hrf = computeHrf(rr);

  assert.equal(hrf.pip, 100);
  assert.equal(hrf.pas, 100);
  assert.equal(hrf.pss, 100);
  assert.equal(hrf.ials, 1);
  assert.equal(hrf.meanRunLength, 1);
  assert.equal(hrf.wavefrontOrderPct, 0);
  assert.equal(hrf.runBreakdown.len1Pct, 100);
  assert.ok(hrf.classes.every(c => c === SEG_ALT));
});

test('computeHrf matches Costa (2017) ~66.7% PIP white-noise expectation on uncorrelated series', () => {
  let seed = 424242;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rr = Array.from({ length: 1200 }, () => 850 + (rnd() - 0.5) * 140);
  const hrf = computeHrf(rr);

  assert.ok(
    Math.abs(hrf.pip - LENS_RANDOM_PIP) < 3.5,
    `expected white-noise PIP near ${LENS_RANDOM_PIP}%, got ${hrf.pip.toFixed(2)}%`
  );
  assert.ok(hrf.pas > 5 && hrf.pas < 45, `expected moderate random PAS, got ${hrf.pas}`);
});

test('computeHrf excludes zero & sub-microsecond floating-point ties without inflating IALS/PSS', () => {
  // Smooth ascending then descending ramp with exact ties and 1e-12 spline rounding dust
  const nn = [
    800, 800, 810, 810 + 1e-12, 820, 830, 840, 850,
    850, 840, 830, 830 - 1e-12, 820, 810, 800, 790
  ];
  const hrf = computeHrf(nn);

  assert.equal(hrf.pas, 0);
  assert.equal(hrf.pss, 0);
  assert.ok(hrf.pip < 15, `expected single reversal PIP < 15%, got ${hrf.pip}`);
  assert.ok(hrf.classes.includes(SEG_FLAT), 'expected flat ties preserved as SEG_FLAT on ring');
  assert.ok(hrf.classes.includes(SEG_DECEL));
  assert.ok(hrf.classes.includes(SEG_ACCEL));
});

test('computeHrf detects degenerate flatline instead of misreporting 0% healthy fragmentation', () => {
  const flat = new Array<number>(90).fill(850);
  const hrf = computeHrf(flat);

  assert.equal(hrf.nBeats, 90);
  assert.equal(hrf.nonZeroCount, 0);
  assert.equal(hrf.isFlatline, true);

  const analysis = analyzeLensWindow(flat, '5M');
  const q = evaluateLensQuality({
    analysis,
    rawRrCount: flat.length,
    usingLegacy: false,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(q.isFlatline, true);
  assert.equal(q.calibrated, false);
  assert.equal(q.canRecordTrend, false);
  assert.equal(q.canSaveBaseline, false);
  assert.equal(
    classifyLensStatus({
      hasSignal: q.hasSignal,
      calibrated: q.calibrated,
      isFlatline: q.isFlatline,
      isStale: q.isStale,
      sqiGated: q.sqiGated,
      artifactWarn: q.artifactWarn,
      pasValue: analysis.metrics.pas,
      alertGate: 25
    }),
    'FLATLINE'
  );
});

test('sliceWindow handles finite windows, Infinity, and corrupt NaN/non-positive entries safely', () => {
  const rr = [800, NaN, -50, 900, 1000, 1000, 1000];
  const sliced = sliceWindow(rr, 2500);
  assert.deepEqual(sliced, [1000, 1000, 1000]);

  const all = sliceWindow(rr, Infinity);
  assert.deepEqual(all, [800, 900, 1000, 1000, 1000]);
});

test('Kamath SQI gate pauses trend/baselines & suppresses paradox on >20% artifacts or rejected epoch', () => {
  // Construct 90-beat stream with heavy artifacts (>30% bad -> Kamath rejects epoch)
  const corrupted = Array.from({ length: 90 }, (_, i) => (i % 3 === 0 ? 1520 : 840));
  const analysis = analyzeLensWindow(corrupted, '5M');
  assert.equal(analysis.kamathEpochRejected, true);
  assert.ok(analysis.localArtifactRate > LENS_ARTIFACT_GATE_RATE);

  const q = evaluateLensQuality({
    analysis,
    rawRrCount: corrupted.length,
    usingLegacy: false,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(q.sqiGated, true);
  assert.equal(q.canRecordTrend, false);
  assert.equal(q.canSaveBaseline, false);
  assert.equal(q.paradoxFlag, false);

  // Also test external epochRejected / artifactRate props on otherwise clean data
  const clean = synthSmoothRsa(100, 10, 60, 880);
  const cleanAnalysis = analyzeLensWindow(clean, '5M');
  const gatedByExternal = evaluateLensQuality({
    analysis: cleanAnalysis,
    rawRrCount: clean.length,
    usingLegacy: false,
    externalEpochRejected: false,
    externalArtifactRate: 0.24,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(gatedByExternal.sqiGated, true);
  assert.equal(gatedByExternal.canRecordTrend, false);
  assert.equal(gatedByExternal.canSaveBaseline, false);
});

test('HRF-vs-RMSSD paradox fires on clean high-RMSSD choppy alternation and suppresses on warmup/SQI', () => {
  // Pure alternation with +/-35 ms step has RMSSD = 70 ms (>= 42 ms) and PAS = 100%, PIP = 100%,
  // while staying within Kamath local tolerance (35 ms < 95 ms), so it is clean physiological fragmentation.
  const choppy = synthPureAlternation(90, 35, 860);
  const analysis = analyzeLensWindow(choppy, '5M');
  assert.ok(analysis.windowRmssd >= 42, `expected high RMSSD, got ${analysis.windowRmssd}`);
  assert.equal(analysis.kamathEpochRejected, false);

  const q = evaluateLensQuality({
    analysis,
    rawRrCount: choppy.length,
    usingLegacy: false,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(q.calibrated, true);
  assert.equal(q.sqiGated, false);
  assert.equal(q.paradoxFlag, true);
  assert.ok(q.paradoxReason.includes('HRF Paradox'));

  // Warmup (< 60 beats) must NOT trigger paradox
  const shortChoppy = choppy.slice(0, LENS_MIN_BEATS - 10);
  const shortAnalysis = analyzeLensWindow(shortChoppy, '5M');
  const qWarm = evaluateLensQuality({
    analysis: shortAnalysis,
    rawRrCount: shortChoppy.length,
    usingLegacy: false,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(qWarm.calibrated, false);
  assert.equal(qWarm.paradoxFlag, false);
});

test('detectRrBufferChange distinguishes EMPTY, RESET, NEW_BEAT (growing & rolling cap), and UNCHANGED', () => {
  const r0 = detectRrBufferChange(null, []);
  assert.equal(r0.transition, 'EMPTY');
  assert.equal(r0.fingerprint, null);

  const buf1 = [850, 860, 870, 880];
  const r1 = detectRrBufferChange(r0.fingerprint, buf1);
  assert.equal(r1.transition, 'NEW_BEAT');

  const r2 = detectRrBufferChange(r1.fingerprint, [850, 860, 870, 880]);
  assert.equal(r2.transition, 'UNCHANGED');

  // Growing buffer
  const r3 = detectRrBufferChange(r2.fingerprint, [850, 860, 870, 880, 890]);
  assert.equal(r3.transition, 'NEW_BEAT');

  // Rolling-cap shift (same length, shifted tail)
  const r4 = detectRrBufferChange(r3.fingerprint, [860, 870, 880, 890, 905]);
  assert.equal(r4.transition, 'NEW_BEAT');

  // Abrupt drop (preset switch / reset)
  const r5 = detectRrBufferChange(r4.fingerprint, [810, 820]);
  assert.equal(r5.transition, 'RESET');

  // Cleared to empty
  const r6 = detectRrBufferChange(r5.fingerprint, []);
  assert.equal(r6.transition, 'EMPTY');
});

test('stale beat feed (>8 s) flags isStale and pauses trend recording and baseline saving', () => {
  const rr = synthSmoothRsa(90);
  const analysis = analyzeLensWindow(rr, '5M');
  const t0 = 1_700_000_000_000;

  const fresh = evaluateLensQuality({
    analysis,
    rawRrCount: rr.length,
    usingLegacy: false,
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: t0,
    nowMs: t0 + 3000
  });
  assert.equal(fresh.isStale, false);
  assert.equal(fresh.canRecordTrend, true);

  const stale = evaluateLensQuality({
    analysis,
    rawRrCount: rr.length,
    usingLegacy: false,
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: t0,
    nowMs: t0 + LENS_SIGNAL_STALE_MS + 500
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.canRecordTrend, false);
  assert.equal(stale.canSaveBaseline, false);
});

test('real-hardware-only persistence strictly blocks simulation, disconnect, SQI gate, staleness, and warmup', () => {
  const mem = createMemoryStorage();
  const sample: LensBaselineSnapshot = {
    savedAt: 1_700_000_000_000,
    pas: 11.4,
    pip: 44.2,
    pss: 38.0,
    ials: 0.34,
    windowMode: '5M',
    nBeats: 180,
    windowRmssd: 52.3
  };

  assert.equal(canPersistLensHardware(true, false), true);
  assert.equal(canPersistLensHardware(true, true), false);
  assert.equal(canPersistLensHardware(false, false), false);
  assert.equal(canPersistLensHardware(undefined, false), false);

  // Blocked while simulating
  const simRes = persistLensBaseline(sample, {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    calibrated: true,
    storage: mem.storage
  });
  assert.equal(simRes.persisted, false);
  assert.equal(simRes.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Blocked while disconnected
  const offRes = persistLensBaseline(sample, {
    isConnected: false,
    isSimulating: false,
    sqiGated: false,
    calibrated: true,
    storage: mem.storage
  });
  assert.equal(offRes.persisted, false);
  assert.equal(offRes.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Blocked while SQI gated
  const sqiRes = persistLensBaseline(sample, {
    isConnected: true,
    isSimulating: false,
    sqiGated: true,
    calibrated: true,
    storage: mem.storage
  });
  assert.equal(sqiRes.persisted, false);
  assert.equal(sqiRes.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Blocked during warmup
  const warmRes = persistLensBaseline(sample, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    calibrated: false,
    storage: mem.storage
  });
  assert.equal(warmRes.persisted, false);
  assert.equal(warmRes.reason, 'WARMUP');
  assert.equal(mem.writes, 0);

  // Persists cleanly on live connected hardware with clean SQI
  const okRes = persistLensBaseline(sample, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    calibrated: true,
    storage: mem.storage
  });
  assert.equal(okRes.persisted, true);
  assert.equal(mem.writes, 1);
  assert.ok(mem.map.has(LENS_BASELINE_STORAGE_KEY));

  const loaded = readLensBaseline(mem.storage);
  assert.deepEqual(loaded, sample);

  assert.equal(clearLensBaseline(mem.storage), true);
  assert.equal(readLensBaseline(mem.storage), null);
});

test('resolveLensProvenance never labels simulated, disconnected, or legacy telemetry as MEASURED', () => {
  assert.equal(resolveLensProvenance('DIRECT', true, false, false), 'MEASURED');
  assert.equal(resolveLensProvenance('DIRECT', true, true, false), 'MODEL');
  assert.equal(resolveLensProvenance('DIRECT', false, false, false), 'MODEL');
  assert.equal(resolveLensProvenance('DIRECT', undefined, undefined, false), 'MODEL');
  assert.equal(resolveLensProvenance('DIRECT', true, false, true), 'MODEL');
  assert.equal(resolveLensProvenance('MODEL', true, false, false), 'MODEL');
  assert.equal(resolveLensProvenance('EXPLORATORY', true, false, false), 'EXPLORATORY');
});

test('render caches, trend summary, acoustic mapping, and CSV export produce clean bounded outputs', () => {
  const rr = synthSmoothRsa(110, 10, 60, 880);
  const analysis = analyzeLensWindow(rr, '5M');

  const ringCache = prepareLensRingCache(analysis.metrics);
  assert.equal(ringCache.count, LENS_RING_BEATS);
  for (let i = 0; i < ringCache.count; i++) {
    assert.ok(ringCache.normDelta[i] >= -1 && ringCache.normDelta[i] <= 1);
  }

  const trendPts = Array.from({ length: 16 }, (_, i) => ({
    t: 1_700_000_000_000 + i * 5000,
    pas: 28 - i * 1.1,
    pip: 62 - i * 1.2,
    pss: 55 - i
  }));
  const trendCache = prepareLensTrendCache(trendPts, 25, 18);
  assert.equal(trendCache.count, 16);
  assert.ok(trendCache.peakY >= 80 && trendCache.peakY <= 100);

  const summary = summarizeLensTrend(trendPts, 25);
  assert.equal(summary.count, 16);
  assert.equal(summary.direction, 'SMOOTHING');

  const calmAudio = computeLensAudioParams(5, 34, true);
  const choppyAudio = computeLensAudioParams(42, 66, true);
  assert.ok(calmAudio.fluency > choppyAudio.fluency);
  assert.ok(calmAudio.filterHz > choppyAudio.filterHz);
  assert.ok(calmAudio.fifthGain > choppyAudio.fifthGain);
  assert.ok(calmAudio.detuneHz < choppyAudio.detuneHz);

  const csv = buildLensCsv(trendPts, analysis, '5M');
  assert.ok(csv.includes('timestamp_iso,pas_pct,pip_pct,pss_pct'));
  assert.equal(csv.split('\n').length, 3 + trendPts.length);
});
