import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DISTRIBUTION_ARTIFACT_GATE_RATE,
  DISTRIBUTION_BASELINE_STORAGE_KEY,
  DISTRIBUTION_MIN_BEATS,
  DISTRIBUTION_SIGNAL_STALE_MS,
  canPersistHardware,
  classifyBaevskyZone,
  clearHardwareBaseline,
  computeBaselineDelta,
  computeDistributionAudioParams,
  computeDistributionEnrichment,
  countPlausibleInWindow,
  detectRrBufferChange,
  evaluateDistributionQuality,
  persistHardwareBaseline,
  prepareDistributionRenderData,
  readDistributionBaseline,
  resolveDistributionProvenance,
  summarizeTrend
} from '../services/distributionDsp.ts';
import type {
  DistributionBaselineSnapshot,
  StorageLike
} from '../services/distributionDsp.ts';
import type { DistributionStats } from '../services/distributionTopology.ts';
import type { SanitizerReport } from '../types.ts';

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

function makeStats(overrides: Partial<DistributionStats> = {}): DistributionStats {
  const bins = [
    { start: 750, end: 800, center: 775, count: 10, pct: 10 },
    { start: 800, end: 850, center: 825, count: 25, pct: 25 },
    { start: 850, end: 900, center: 875, count: 35, pct: 35 },
    { start: 900, end: 950, center: 925, count: 20, pct: 20 },
    { start: 950, end: 1000, center: 975, count: 10, pct: 10 }
  ];
  const rr: number[] = [];
  for (let i = 0; i < 100; i++) {
    rr.push(875 + 65 * Math.sin((2 * Math.PI * i) / 10));
  }
  const kde = [
    { x: 750, density: 0.0012 },
    { x: 825, density: 0.0048 },
    { x: 875, density: 0.0072 },
    { x: 925, density: 0.0044 },
    { x: 1000, density: 0.0011 }
  ];
  return {
    rr,
    sampleCount: 100,
    durationMin: 1.46,
    corrections: 2,
    mean: 875,
    std: 46,
    bins,
    kde,
    minX: 750,
    maxX: 1000,
    modalBinIdx: 2,
    baevsky: { si: 82, amo: 35, mo: 0.875, mxdm: 0.24, zone: 'READY' },
    robustSi: 76,
    robustRangeMs: 210,
    p025: 770,
    p975: 980,
    hti: 14.2,
    tinn: 215,
    tinnN: 765,
    tinnM: 980,
    tinnModeMs: 875,
    skewness: 0.12,
    kurtosis: -0.25,
    confidence: 'FAIR',
    geometricValid: false,
    bimodalFlag: false,
    negExpDecayTauMs: 32,
    ...overrides
  };
}

function makeSanitizerReport(overrides: Partial<SanitizerReport> = {}): SanitizerReport {
  return {
    totalRawBeats: 100,
    validNnBeats: 98,
    validEpochPct: 98,
    epochRejected: false,
    typeACount: 1,
    typeBCount: 0,
    splineRepairedCount: 1,
    maxConsecutiveEctopic: 1,
    parabolicFitActive: true,
    ecgSampleRateHz: 130,
    prvDivergenceFlag: false,
    prvDivergenceRatio: 1.0,
    pvcCount: 0,
    turbulenceOnset: 0,
    turbulenceSlope: 0,
    hrtValid: false,
    bimodalFlag: false,
    negExpDecayTauMs: 32,
    ...overrides
  };
}

function makeBaseline(overrides: Partial<DistributionBaselineSnapshot> = {}): DistributionBaselineSnapshot {
  return {
    savedAt: 1700000000000,
    binWidth: 50,
    kde: [
      { x: 700, density: 0.0015 },
      { x: 850, density: 0.0065 },
      { x: 1050, density: 0.0012 }
    ],
    moMs: 850,
    si: 112,
    robustSi: 104,
    widthMs: 170,
    ...overrides
  };
}

test('canPersistHardware and resolveDistributionProvenance never mark simulated or disconnected data as MEASURED', () => {
  assert.equal(canPersistHardware(true, false), true);
  assert.equal(canPersistHardware(true, true), false);
  assert.equal(canPersistHardware(false, false), false);
  assert.equal(canPersistHardware(undefined, false), false);

  assert.equal(resolveDistributionProvenance('DIRECT', true, false), 'MEASURED');
  assert.equal(resolveDistributionProvenance('DIRECT', true, true), 'MODEL');
  assert.equal(resolveDistributionProvenance('DIRECT', false, false), 'MODEL');
  assert.equal(resolveDistributionProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolveDistributionProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
});

test('real-hardware-only baseline persistence blocks writes during simulation, disconnect, SQI gate, staleness, or warmup', () => {
  const mem = createMemoryStorage();
  const snap = makeBaseline();

  // Simulating -> blocked
  const sim = persistHardwareBaseline(snap, {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    hasData: true,
    storage: mem.storage
  });
  assert.equal(sim.persisted, false);
  assert.equal(sim.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Disconnected -> blocked
  const disc = persistHardwareBaseline(snap, {
    isConnected: false,
    isSimulating: false,
    sqiGated: false,
    hasData: true,
    storage: mem.storage
  });
  assert.equal(disc.persisted, false);
  assert.equal(disc.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // SQI gated -> blocked
  const sqi = persistHardwareBaseline(snap, {
    isConnected: true,
    isSimulating: false,
    sqiGated: true,
    hasData: true,
    storage: mem.storage
  });
  assert.equal(sqi.persisted, false);
  assert.equal(sqi.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Stale -> blocked
  const stale = persistHardwareBaseline(snap, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    hasData: true,
    isStale: true,
    storage: mem.storage
  });
  assert.equal(stale.persisted, false);
  assert.equal(stale.reason, 'STALE');
  assert.equal(mem.writes, 0);

  // Warmup -> blocked
  const warm = persistHardwareBaseline(snap, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    hasData: false,
    storage: mem.storage
  });
  assert.equal(warm.persisted, false);
  assert.equal(warm.reason, 'WARMUP');
  assert.equal(mem.writes, 0);

  // Clean real hardware -> persisted
  const ok = persistHardwareBaseline(snap, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    hasData: true,
    storage: mem.storage
  });
  assert.equal(ok.persisted, true);
  assert.equal(mem.writes, 1);

  // Read-only load succeeds and validates schema
  const loaded = readDistributionBaseline(mem.storage);
  assert.ok(loaded !== null);
  assert.equal(loaded.moMs, 850);
  assert.equal(loaded.kde.length, 3);
  assert.equal(mem.writes, 1);

  // Corrupt payload rejected safely
  mem.map.set(DISTRIBUTION_BASELINE_STORAGE_KEY, JSON.stringify({ kde: [{ x: NaN, density: -1 }] }));
  assert.equal(readDistributionBaseline(mem.storage), null);

  // Clear removes entry
  assert.equal(clearHardwareBaseline(mem.storage), true);
  assert.equal(mem.removals, 1);
  assert.equal(mem.map.has(DISTRIBUTION_BASELINE_STORAGE_KEY), false);
});

test('evaluateDistributionQuality enforces warmup, sanitizerReport & >20% SQI gate, and >8 s staleness', () => {
  // Empty startup with zero-beat sanitizerReport must NOT trigger false SQI gate
  const emptyStats = makeStats({ sampleCount: 0, bins: [], rr: [], corrections: 0 });
  const emptyReport = makeSanitizerReport({ totalRawBeats: 0, validNnBeats: 0, validEpochPct: 0, epochRejected: false });
  const emptyQ = evaluateDistributionQuality({
    stats: emptyStats,
    rawRr: [],
    windowSel: 2,
    sanitizerReport: emptyReport
  });
  assert.equal(emptyQ.hasSignal, false);
  assert.equal(emptyQ.hasData, false);
  assert.equal(emptyQ.sqiGated, false);
  assert.equal(emptyQ.canRecordTrend, false);
  assert.equal(emptyQ.canSaveBaseline, false);

  // Warmup (<20 beats)
  const warmStats = makeStats({ sampleCount: 10, bins: [], rr: new Array(10).fill(850), corrections: 0 });
  const warmQ = evaluateDistributionQuality({
    stats: warmStats,
    rawRr: new Array(10).fill(850),
    windowSel: 2,
    isConnected: true
  });
  assert.equal(warmQ.hasSignal, true);
  assert.equal(warmQ.hasData, false);
  assert.equal(warmQ.warmupBeatsPct, (10 / DISTRIBUTION_MIN_BEATS) * 100);
  assert.equal(warmQ.canRecordTrend, false);

  // Clean live stream
  const stats = makeStats();
  const now = 200000;
  const cleanQ = evaluateDistributionQuality({
    stats,
    rawRr: stats.rr,
    windowSel: 2,
    sanitizerReport: makeSanitizerReport({ validEpochPct: 96, epochRejected: false }),
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(cleanQ.hasData, true);
  assert.equal(cleanQ.sqiGated, false);
  assert.equal(cleanQ.isStale, false);
  assert.equal(cleanQ.canRecordTrend, true);
  assert.equal(cleanQ.canSaveBaseline, true);

  // sanitizerReport epochRejected gates trend & baseline saving
  const rejQ = evaluateDistributionQuality({
    stats,
    rawRr: stats.rr,
    windowSel: 2,
    sanitizerReport: makeSanitizerReport({ validEpochPct: 72, epochRejected: true }),
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(rejQ.sqiGated, true);
  assert.equal(rejQ.epochRejected, true);
  assert.ok(rejQ.effectiveArtifactRate > DISTRIBUTION_ARTIFACT_GATE_RATE);
  assert.equal(rejQ.canRecordTrend, false);
  assert.equal(rejQ.canSaveBaseline, false);

  // Optional external artifactRate > 0.20 triggers SQI gate even without sanitizerReport
  const extNoisyQ = evaluateDistributionQuality({
    stats,
    rawRr: stats.rr,
    windowSel: 2,
    externalArtifactRate: 0.26,
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(extNoisyQ.sqiGated, true);
  assert.equal(extNoisyQ.canRecordTrend, false);
  assert.equal(extNoisyQ.canSaveBaseline, false);

  // Local in-window artifact rate > 20% triggers SQI gate even if sanitizerReport is absent
  const localNoisyStats = makeStats({ corrections: 28 });
  const localNoisyQ = evaluateDistributionQuality({
    stats: localNoisyStats,
    rawRr: localNoisyStats.rr,
    windowSel: 2,
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(localNoisyQ.sqiGated, true);
  assert.ok(localNoisyQ.localArtifactRate >= 0.25);

  // Stale stream (> 8 s) pauses trend & baseline saving unless frozen
  const staleQ = evaluateDistributionQuality({
    stats,
    rawRr: stats.rr,
    windowSel: 2,
    isConnected: true,
    lastBeatAtMs: now - DISTRIBUTION_SIGNAL_STALE_MS - 500,
    nowMs: now
  });
  assert.equal(staleQ.isStale, true);
  assert.equal(staleQ.canRecordTrend, false);
  assert.equal(staleQ.canSaveBaseline, false);

  // Frozen view does not trigger stale flag
  const frozenQ = evaluateDistributionQuality({
    stats,
    rawRr: stats.rr,
    windowSel: 2,
    isConnected: true,
    isFrozen: true,
    lastBeatAtMs: now - DISTRIBUTION_SIGNAL_STALE_MS - 5000,
    nowMs: now
  });
  assert.equal(frozenQ.isStale, false);
});

test('detectRrBufferChange detects EMPTY, NEW_BEAT (growing & rolling cap), RESET, and UNCHANGED', () => {
  const r0 = detectRrBufferChange(null, []);
  assert.equal(r0.transition, 'EMPTY');
  assert.equal(r0.fingerprint, null);

  const r1 = detectRrBufferChange(r0.fingerprint, [820, 840, 860]);
  assert.equal(r1.transition, 'NEW_BEAT');

  const r2 = detectRrBufferChange(r1.fingerprint, [820, 840, 860]);
  assert.equal(r2.transition, 'UNCHANGED');

  const r3 = detectRrBufferChange(r2.fingerprint, [820, 840, 860, 880]);
  assert.equal(r3.transition, 'NEW_BEAT');

  // Same-length rolling shift
  const r4 = detectRrBufferChange(r3.fingerprint, [840, 860, 880, 870]);
  assert.equal(r4.transition, 'NEW_BEAT');

  // Session reset (abrupt drop)
  const r5 = detectRrBufferChange(r4.fingerprint, [810]);
  assert.equal(r5.transition, 'RESET');

  // Empty clear
  const r6 = detectRrBufferChange(r5.fingerprint, []);
  assert.equal(r6.transition, 'EMPTY');
});

test('prepareDistributionRenderData precomputes typed arrays, shared baseline bounds, and outliers cleanly', () => {
  const stats = makeStats({
    rr: [680, 820, 860, 880, 910, 1060],
    p025: 770,
    p975: 980
  });
  const base = makeBaseline();
  const cache = prepareDistributionRenderData(stats, 50, base);

  assert.equal(cache.hasData, true);
  assert.equal(cache.kdeX.length, stats.kde.length);
  assert.equal(cache.kdePct.length, stats.kde.length);
  assert.equal(cache.binCenters.length, stats.bins.length);
  assert.equal(cache.baseKdeX.length, base.kde.length);
  // Shared X range expands to cover baseline [700..1050]
  assert.equal(cache.targetMinX, 700);
  assert.equal(cache.targetMaxX, 1050);
  // Outliers captured outside [770, 980]
  assert.deepEqual(Array.from(cache.outliers), [680, 1060]);
  assert.ok(cache.peakVal >= 35);
  assert.equal(cache.modalBinIdx, 2);

  // Empty stats produce clean zero-length cache
  const emptyCache = prepareDistributionRenderData(makeStats({ bins: [], kde: [] }), 50, null);
  assert.equal(emptyCache.hasData, false);
  assert.equal(emptyCache.kdeX.length, 0);
});

test('computeDistributionEnrichment calculates Shannon entropy, evenness, HR-normalized bandwidth, and flatline guard', () => {
  const stats = makeStats();
  const enrich = computeDistributionEnrichment(stats);
  assert.equal(enrich.occupiedBins, 5);
  assert.ok(enrich.shannonEntropyBits !== null && enrich.shannonEntropyBits > 2.0 && enrich.shannonEntropyBits < 2.35);
  assert.ok(enrich.evennessPct !== null && enrich.evennessPct > 85 && enrich.evennessPct <= 100);
  // 210 ms / 875 ms * 100 = 24%
  assert.ok(enrich.relativeBandwidthPct !== null && Math.abs(enrich.relativeBandwidthPct - 24) < 0.1);
  assert.equal(enrich.isFlatline, false);

  // Single-bin flatline yields 0 entropy, 0 evenness, isFlatline = true
  const flatStats = makeStats({
    std: 0,
    baevsky: { si: 9999, amo: 100, mo: 0.85, mxdm: 0, zone: 'STRESS' },
    bins: [{ start: 825, end: 875, center: 850, count: 100, pct: 100 }]
  });
  const flatEnrich = computeDistributionEnrichment(flatStats);
  assert.equal(flatEnrich.shannonEntropyBits, 0);
  assert.equal(flatEnrich.evennessPct, 0);
  assert.equal(flatEnrich.isFlatline, true);
});

test('classifyBaevskyZone, computeBaselineDelta, summarizeTrend, countPlausibleInWindow, and audio mapping', () => {
  assert.equal(classifyBaevskyZone(35, true), 'ATHLETE');
  assert.equal(classifyBaevskyZone(75, true), 'READY');
  assert.equal(classifyBaevskyZone(125, true), 'LOAD');
  assert.equal(classifyBaevskyZone(180, true), 'STRESS');
  assert.equal(classifyBaevskyZone(200, false), 'READY');

  const stats = makeStats();
  const base = makeBaseline();
  const deltaRobust = computeBaselineDelta(stats, base, 'robust');
  assert.ok(deltaRobust !== null);
  assert.equal(deltaRobust.moMs, 25); // 875 - 850
  assert.equal(deltaRobust.si, -28); // 76 - 104
  assert.equal(deltaRobust.widthMs, 40); // 210 - 170
  assert.equal(deltaRobust.widthPct, 24); // round(40/170 * 100)

  // Window plausible count ignores NaN and out-of-range spikes
  const raw = [100, NaN, 1000, 1000, 1000, 5000];
  assert.equal(countPlausibleInWindow(raw, 'all'), 3);
  assert.equal(countPlausibleInWindow(new Array(120).fill(1000), 1), 60);

  // Trend summary detects WIDENING when SI falls
  const wideningPts = Array.from({ length: 24 }, (_, i) => ({
    t: 1000 * i,
    si: i < 12 ? 140 : 80,
    robustSi: i < 12 ? 130 : 75
  }));
  const summary = summarizeTrend(wideningPts, 'robust');
  assert.equal(summary.count, 24);
  assert.equal(summary.minSi, 75);
  assert.equal(summary.maxSi, 130);
  assert.equal(summary.calmPct, 50);
  assert.equal(summary.direction, 'WIDENING');

  // Audio openness rises for calm wide distribution vs tense narrow distribution
  const calmAudio = computeDistributionAudioParams(45, 290, true);
  const stressAudio = computeDistributionAudioParams(210, 70, true);
  assert.ok(calmAudio.openness > stressAudio.openness + 0.6);
  assert.ok(calmAudio.filterHz > stressAudio.filterHz);
  assert.ok(calmAudio.detuneHz < stressAudio.detuneHz);
});
