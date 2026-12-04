import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DiagnosticsMetrics } from '../types.ts';
import {
  STRATA_BASELINE_STORAGE_KEY,
  STRATA_STALE_MS,
  STRATUM_ORDER,
  analyzeStrataFrame,
  buildStrataCsvExport,
  classifyBandHz,
  clearStrataBaseline,
  computeBufferWarmup,
  computeCardiacSnrDb,
  computeEmgIndex,
  computeStrataBaselineDelta,
  estimateMedianSampleRate,
  evaluateStrataGate,
  formatBandHz,
  readStrataBaseline,
  reconstructAllStrata,
  reconstructStratum,
  resolveStrataProvenance,
  sampleHistoryAtAge,
  saveStrataHardwareBaseline,
  smoothStrataShares
} from '../services/strataDsp.ts';
import type {
  StorageLike,
  StrataEcgPoint,
  StrataHistorySample,
  StrataShares
} from '../services/strataDsp.ts';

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

function makeSineEcg(
  freqHz: number,
  fs: number,
  count: number,
  opts: {
    nowMs?: number;
    amp?: number;
    dc?: number;
    useHwClock?: boolean;
    dropIndices?: number[];
  } = {}
): StrataEcgPoint[] {
  const nowMs = opts.nowMs ?? 1_700_000_000_000;
  const amp = opts.amp ?? 1.0;
  const dc = opts.dc ?? 0.25;
  const dtMs = 1000 / fs;
  const startMs = nowMs - (count - 1) * dtMs;
  const dropSet = new Set(opts.dropIndices ?? []);
  const pts: StrataEcgPoint[] = [];
  let extraGapMs = 0;
  for (let k = 0; k < count; k++) {
    if (dropSet.has(k)) {
      extraGapMs += 60; // simulate a 60 ms BLE packet stall
    }
    const tSec = k / fs;
    const tMs = startMs + k * dtMs + extraGapMs;
    const v = dc + amp * Math.sin(2 * Math.PI * freqHz * tSec);
    pts.push(opts.useHwClock ? { i: tMs, hwT: k * dtMs + extraGapMs, v } : { i: tMs, v });
  }
  // Re-anchor final sample to nowMs so freshness check aligns deterministically
  if (pts.length > 0) {
    const shift = nowMs - pts[pts.length - 1].i;
    for (const p of pts) p.i += shift;
  }
  return pts;
}

function makeSyntheticCardiacEcg(fs = 130, count = 520, nowMs = 1_700_000_000_000): StrataEcgPoint[] {
  const dtMs = 1000 / fs;
  const startMs = nowMs - (count - 1) * dtMs;
  const pts: StrataEcgPoint[] = [];
  for (let k = 0; k < count; k++) {
    const t = k / fs;
    // Strong QRS-band core (14 Hz + 22 Hz) + mild slope (4 Hz) + small slow drift (0.3 Hz)
    const v =
      1.1 * Math.sin(2 * Math.PI * 14 * t) +
      0.7 * Math.sin(2 * Math.PI * 22 * t) +
      0.35 * Math.sin(2 * Math.PI * 4 * t) +
      0.15 * Math.sin(2 * Math.PI * 0.3 * t);
    pts.push({ i: startMs + k * dtMs, hwT: k * dtMs, v });
  }
  return pts;
}

function makeDiagnostics(overrides: Partial<DiagnosticsMetrics> = {}): DiagnosticsMetrics {
  return {
    ecgSampleRate: 130,
    pmdEcgActive: true,
    telemetry: {
      batteryLevel: 90,
      temperature: 34,
      rssi: -58,
      source: 'POLAR_H10_PMD',
      deviceName: 'Polar H10',
      ecgSampleRate: 130
    },
    sanitizerReport: {
      totalRawBeats: 120,
      validNnBeats: 118,
      validEpochPct: 98.3,
      epochRejected: false,
      typeACount: 0,
      typeBCount: 0,
      splineRepairedCount: 2,
      maxConsecutiveEctopic: 0,
      parabolicFitActive: true,
      ecgSampleRateHz: 130,
      prvDivergenceFlag: false,
      prvDivergenceRatio: 1,
      pvcCount: 0,
      turbulenceOnset: -2,
      turbulenceSlope: 6,
      hrtValid: false,
      bimodalFlag: false,
      negExpDecayTauMs: 0
    },
    ...overrides
  } as DiagnosticsMetrics;
}

test('estimates median sample rate accurately despite BLE packet dropout gaps and prefers hwT clock', () => {
  const pts = makeSineEcg(14, 130, 520, {
    useHwClock: true,
    dropIndices: [100, 220, 340]
  });
  // Add jitter to host timestamp `i` while `hwT` remains crystal-clean
  for (let k = 0; k < pts.length; k++) {
    pts[k].i += (k % 2 === 0 ? 1.5 : -1.5);
  }
  const est = estimateMedianSampleRate(pts);
  assert.equal(est.usesHwClock, true);
  assert.ok(Math.abs(est.fs - 130) < 0.5, `expected ~130 Hz, got ${est.fs}`);
  assert.equal(est.dropoutCount, 3);
  assert.ok(est.dropoutRate > 0 && est.dropoutRate < 0.02);
});

test('audits physiological band boundaries correctly at 130 Hz and marks surface unobservable below 80 Hz', () => {
  assert.equal(classifyBandHz(48.75), 'SURFACE'); // D1 32.5-65 Hz
  assert.equal(classifyBandHz(24.375), 'QRS'); // D2 16.25-32.5 Hz (cardiac, NOT surface!)
  assert.equal(classifyBandHz(12.1875), 'QRS'); // D3 8.125-16.25 Hz
  assert.equal(classifyBandHz(6.09375), 'SLOPE'); // D4 4.06-8.125 Hz
  assert.equal(classifyBandHz(3.046875), 'SLOPE'); // D5 2.03-4.06 Hz
  assert.equal(classifyBandHz(1.0), 'SLOW'); // A5 0-2.03 Hz

  const nowMs = 1_700_000_000_000;
  const h10Pts = makeSyntheticCardiacEcg(130, 520, nowMs);
  const f130 = analyzeStrataFrame(h10Pts, { nowMs });
  assert.notEqual(f130, null);
  assert.equal(f130!.surfaceObservable, true);
  assert.equal(f130!.levels.find(l => l.name === 'D1')?.stratum, 'SURFACE');
  assert.equal(f130!.levels.find(l => l.name === 'D2')?.stratum, 'QRS');
  assert.equal(f130!.levels.find(l => l.name === 'D3')?.stratum, 'QRS');
  assert.equal(f130!.sampleCount, 512);
  assert.equal(f130!.isFullWindow, true);

  // Low-rate 60 Hz ECG: D1 is [15, 30] Hz (center 22.5 Hz -> QRS, surface unobservable)
  const lowPts = makeSineEcg(12, 60, 260, { nowMs });
  const f60 = analyzeStrataFrame(lowPts, { nowMs });
  assert.notEqual(f60, null);
  assert.equal(f60!.surfaceObservable, false);
  assert.equal(f60!.bandHz.SURFACE, null);
});

test('preserves exact Parseval energy conservation and perfect orthonormal stratum reconstruction', () => {
  const nowMs = 1_700_000_000_000;
  const pts = makeSyntheticCardiacEcg(130, 520, nowMs);
  const frame = analyzeStrataFrame(pts, { nowMs });
  assert.notEqual(frame, null);

  let sigEnergy = 0;
  for (let i = 0; i < frame!.signal.length; i++) {
    sigEnergy += frame!.signal[i] * frame!.signal[i];
  }
  const waveletEnergy = STRATUM_ORDER.reduce((acc, k) => acc + frame!.energy[k], 0);
  const shareSum = STRATUM_ORDER.reduce((acc, k) => acc + frame!.share[k], 0);

  assert.ok(Math.abs(waveletEnergy - sigEnergy) / sigEnergy < 1e-5, `Parseval drift: ${waveletEnergy} vs ${sigEnergy}`);
  assert.ok(Math.abs(shareSum - 1) < 1e-6, `shareSum=${shareSum}`);

  // Perfect reconstruction: summing all 4 isolated strata equals original mean-removed signal
  const all = reconstructAllStrata(frame!);
  const directQrs = reconstructStratum(frame!, 'QRS');
  let maxErr = 0;
  let qrsDiff = 0;
  for (let i = 0; i < frame!.signal.length; i++) {
    const sum = all.SURFACE[i] + all.QRS[i] + all.SLOPE[i] + all.SLOW[i];
    maxErr = Math.max(maxErr, Math.abs(sum - frame!.signal[i]));
    qrsDiff = Math.max(qrsDiff, Math.abs(all.QRS[i] - directQrs[i]));
  }
  assert.ok(maxErr < 1e-4, `reconstruction maxErr=${maxErr}`);
  assert.equal(qrsDiff, 0);
});

test('isolates pure sinusoidal tones into their expected physiological strata', () => {
  const nowMs = 1_700_000_000_000;
  const surfFrame = analyzeStrataFrame(makeSineEcg(48, 130, 520, { nowMs }), { nowMs })!;
  const qrsFrame = analyzeStrataFrame(makeSineEcg(16, 130, 520, { nowMs }), { nowMs })!;
  const slopeFrame = analyzeStrataFrame(makeSineEcg(4.5, 130, 520, { nowMs }), { nowMs })!;
  const slowFrame = analyzeStrataFrame(makeSineEcg(0.5, 130, 520, { nowMs }), { nowMs })!;

  assert.ok(surfFrame.share.SURFACE > 0.70, `SURFACE=${surfFrame.share.SURFACE}`);
  assert.ok(qrsFrame.share.QRS > 0.65, `QRS=${qrsFrame.share.QRS}`);
  assert.ok(slopeFrame.share.SLOPE > 0.55, `SLOPE=${slopeFrame.share.SLOPE}`);
  assert.ok(slowFrame.share.SLOW > 0.85, `SLOW=${slowFrame.share.SLOW}`);

  // Single-tone signal has lower wavelet entropy than broadband pseudo-random noise
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296 - 0.5;
  };
  const noisePts: StrataEcgPoint[] = Array.from({ length: 520 }, (_, k) => ({
    i: nowMs - (519 - k) * (1000 / 130),
    v: rand() * 2
  }));
  const noiseFrame = analyzeStrataFrame(noisePts, { nowMs })!;
  assert.ok(
    slowFrame.waveletEntropy < noiseFrame.waveletEntropy,
    `slowH=${slowFrame.waveletEntropy} noiseH=${noiseFrame.waveletEntropy}`
  );
});

test('smoothStrataShares maintains exact sum-to-1 invariant and computeEmgIndex / SNR are bounded', () => {
  const a: StrataShares = { SURFACE: 0.1, QRS: 0.6, SLOPE: 0.2, SLOW: 0.1 };
  const b: StrataShares = { SURFACE: 0.4, QRS: 0.3, SLOPE: 0.2, SLOW: 0.1 };
  const sm = smoothStrataShares(a, b, 1.0, 3.5);
  const sum = STRATUM_ORDER.reduce((acc, k) => acc + sm[k], 0);
  assert.ok(Math.abs(sum - 1) < 1e-6, `smoothed sum=${sum}`);
  assert.ok(sm.SURFACE > a.SURFACE && sm.SURFACE < b.SURFACE);

  const emgObs = computeEmgIndex(a, true);
  assert.ok(emgObs !== null && Math.abs(emgObs - (0.1 / 0.7) * 100) < 0.01);
  assert.equal(computeEmgIndex(a, false), null);

  const snr = computeCardiacSnrDb(a);
  assert.ok(snr !== null && snr > 5.5 && snr < 6.5, `snr=${snr}`);
  assert.equal(formatBandHz([0, 2.03]), '0-2.0 Hz');
  assert.equal(formatBandHz([32.5, 65]), '33-65 Hz');
});

test('reports explicit warmup, stale, and flatline states instead of misleading zeros', () => {
  const nowMs = 1_700_000_000_000;

  // 1. Short fresh buffer (60 samples @ 130 Hz = 0.46 s < minN=128) -> WARMUP
  const shortPts = makeSyntheticCardiacEcg(130, 60, nowMs);
  const warmupShort = computeBufferWarmup(shortPts, 4, nowMs);
  assert.equal(warmupShort.hasFreshSamples, true);
  assert.equal(warmupShort.isStale, false);
  assert.ok(warmupShort.progress > 0 && warmupShort.progress < 0.2);
  assert.equal(analyzeStrataFrame(shortPts, { nowMs }), null);

  const gateWarming = evaluateStrataGate({
    frame: null,
    shares: null,
    bufferWarmup: warmupShort,
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true
  });
  assert.equal(gateWarming.quality, 'WARMUP');
  assert.equal(gateWarming.isWarmingUp, true);
  assert.equal(gateWarming.canPersistBaseline, false);

  // 2. Partial dyadic window (260 samples -> N=256 < targetPow2N=512) -> still WARMUP
  const partialPts = makeSyntheticCardiacEcg(130, 260, nowMs);
  const partialFrame = analyzeStrataFrame(partialPts, { nowMs })!;
  assert.equal(partialFrame.sampleCount, 256);
  assert.equal(partialFrame.isFullWindow, false);
  assert.equal(partialFrame.warmupProgress, 0.5);

  // 3. Stale buffer (> STRATA_STALE_MS old) -> returns null and gate marks STALE
  const stalePts = makeSyntheticCardiacEcg(130, 520, nowMs - STRATA_STALE_MS - 500);
  const staleWarmup = computeBufferWarmup(stalePts, 4, nowMs);
  assert.equal(staleWarmup.isStale, true);
  assert.equal(analyzeStrataFrame(stalePts, { nowMs }), null);

  // 4. Flatline (zero variance ECG) -> FLAT & SQI gated
  const flatPts: StrataEcgPoint[] = Array.from({ length: 520 }, (_, k) => ({
    i: nowMs - (519 - k) * (1000 / 130),
    v: 0.42
  }));
  const flatFrame = analyzeStrataFrame(flatPts, { nowMs })!;
  assert.equal(flatFrame.totalRms, 0);
  const flatGate = evaluateStrataGate({
    frame: flatFrame,
    shares: null,
    bufferWarmup: computeBufferWarmup(flatPts, 4, nowMs),
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true
  });
  assert.equal(flatGate.quality, 'FLAT');
  assert.equal(flatGate.sqiGated, true);
  assert.equal(flatGate.sqiReason, 'FLATLINE');
});

test('enforces honest provenance: simulator is NEVER labeled MEASURED, live Polar H10 PMD is MEASURED', () => {
  const nowMs = 1_700_000_000_000;
  const pts = makeSyntheticCardiacEcg(130, 520, nowMs);
  const frame = analyzeStrataFrame(pts, { nowMs })!;
  const warmup = computeBufferWarmup(pts, 4, nowMs);

  const simGate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: warmup,
    diagnostics: makeDiagnostics({
      telemetry: { batteryLevel: 100, temperature: 36, rssi: -45, source: 'SIMULATOR', deviceName: 'Simulator' }
    }),
    isConnected: false,
    isSimulating: true
  });
  assert.equal(simGate.sourceMode, 'SIMULATOR_130HZ');
  assert.equal(simGate.isHardwarePolarPmd, false);
  assert.equal(resolveStrataProvenance(simGate, 'DIRECT'), 'MODEL');
  assert.equal(resolveStrataProvenance(simGate, 'MODEL'), 'MODEL');
  assert.equal(resolveStrataProvenance(simGate, 'EXPLORATORY'), 'EXPLORATORY');

  const h10Gate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: warmup,
    diagnostics: makeDiagnostics(),
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true
  });
  assert.equal(h10Gate.sourceMode, 'POLAR_PMD_130HZ');
  assert.equal(h10Gate.isHardwarePolarPmd, true);
  assert.equal(resolveStrataProvenance(h10Gate, 'DIRECT'), 'MEASURED');
  assert.equal(resolveStrataProvenance(h10Gate, 'MODEL'), 'MODEL');
  assert.equal(resolveStrataProvenance(h10Gate, 'EXPLORATORY'), 'EXPLORATORY');
});

test('activates SQI gate on epochRejected or artifactRate > 0.20 and blocks hardware persistence', () => {
  const nowMs = 1_700_000_000_000;
  const pts = makeSyntheticCardiacEcg(130, 520, nowMs);
  const frame = analyzeStrataFrame(pts, { nowMs })!;
  const warmup = computeBufferWarmup(pts, 4, nowMs);
  const mem = createMemoryStorage();

  // Explicit artifactRate = 0.26 -> SQI gated
  const noisyGate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: warmup,
    diagnostics: makeDiagnostics(),
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true,
    artifactRate: 0.26
  });
  assert.equal(noisyGate.sqiGated, true);
  assert.equal(noisyGate.sqiReason, 'RR_ARTIFACT_RATE');
  assert.equal(noisyGate.canPersistBaseline, false);

  const blockedNoisy = saveStrataHardwareBaseline(noisyGate, frame, frame.share, mem.storage, nowMs);
  assert.equal(blockedNoisy.saved, false);
  assert.equal(blockedNoisy.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Explicit epochRejected = true -> SQI gated
  const rejectedGate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: warmup,
    diagnostics: makeDiagnostics(),
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true,
    epochRejected: true
  });
  assert.equal(rejectedGate.sqiGated, true);
  assert.equal(rejectedGate.sqiReason, 'EPOCH_REJECTED');
  assert.equal(rejectedGate.canPersistBaseline, false);
});

test('strictly enforces real-hardware-only baseline persistence and computes accurate deltas', () => {
  const nowMs = 1_700_000_000_000;
  const pts = makeSyntheticCardiacEcg(130, 520, nowMs);
  const frame = analyzeStrataFrame(pts, { nowMs })!;
  const warmup = computeBufferWarmup(pts, 4, nowMs);
  const mem = createMemoryStorage();

  // 1. Simulator MUST NEVER write to storage
  const simGate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: warmup,
    isConnected: false,
    isSimulating: true
  });
  const simSave = saveStrataHardwareBaseline(simGate, frame, frame.share, mem.storage, nowMs);
  assert.equal(simSave.saved, false);
  assert.equal(simSave.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // 2. Disconnected MUST NEVER write to storage
  const offGate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: warmup,
    isConnected: false,
    isSimulating: false
  });
  const offSave = saveStrataHardwareBaseline(offGate, frame, frame.share, mem.storage, nowMs);
  assert.equal(offSave.saved, false);
  assert.equal(offSave.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // 3. Clean live Polar H10 hardware succeeds and round-trips cleanly
  const h10Gate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: warmup,
    diagnostics: makeDiagnostics(),
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true
  });
  assert.equal(h10Gate.quality, 'CLEAN');
  assert.equal(h10Gate.canPersistBaseline, true);

  const okSave = saveStrataHardwareBaseline(h10Gate, frame, frame.share, mem.storage, nowMs);
  assert.equal(okSave.saved, true);
  assert.equal(okSave.reason, 'OK');
  assert.equal(mem.writes, 1);
  assert.ok(mem.map.has(STRATA_BASELINE_STORAGE_KEY));

  const loaded = readStrataBaseline(mem.storage);
  assert.notEqual(loaded, null);
  assert.equal(loaded!.sampleRateHz, 130);

  const shiftedShares: StrataShares = {
    SURFACE: Math.min(1, loaded!.shares.SURFACE + 0.10),
    QRS: Math.max(0, loaded!.shares.QRS - 0.10),
    SLOPE: loaded!.shares.SLOPE,
    SLOW: loaded!.shares.SLOW
  };
  const delta = computeStrataBaselineDelta(shiftedShares, loaded!.waveletEntropy + 0.05, true, loaded);
  assert.notEqual(delta, null);
  assert.ok(Math.abs(delta!.qrsDeltaPct - -10) < 0.2);
  assert.ok(Math.abs(delta!.surfaceDeltaPct - 10) < 0.2);

  clearStrataBaseline(mem.storage);
  assert.equal(readStrataBaseline(mem.storage), null);
});

test('interpolates 60 s history cleanly by age and writes honest provenance in CSV export', () => {
  const baseMs = 1_700_000_000_000;
  const hist: StrataHistorySample[] = [
    { tMs: baseMs - 10_000, SURFACE: 0.1, QRS: 0.6, SLOPE: 0.2, SLOW: 0.1, emgIndex: 14, waveletEntropy: 0.4, sqiGated: false },
    { tMs: baseMs, SURFACE: 0.3, QRS: 0.4, SLOPE: 0.2, SLOW: 0.1, emgIndex: 43, waveletEntropy: 0.6, sqiGated: true }
  ];
  const mid = sampleHistoryAtAge(hist, baseMs, 5.0);
  assert.notEqual(mid, null);
  assert.ok(Math.abs(mid!.SURFACE - 0.2) < 1e-6);
  assert.ok(Math.abs(mid!.QRS - 0.5) < 1e-6);
  assert.equal(sampleHistoryAtAge(hist, baseMs, 15.0), null);

  const pts = makeSyntheticCardiacEcg(130, 520, baseMs);
  const frame = analyzeStrataFrame(pts, { nowMs: baseMs })!;
  const simGate = evaluateStrataGate({
    frame,
    shares: frame.share,
    bufferWarmup: computeBufferWarmup(pts, 4, baseMs),
    isConnected: false,
    isSimulating: true
  });
  const csv = buildStrataCsvExport(hist, frame, simGate);
  assert.ok(csv.includes('DEMO_MODEL'));
  assert.ok(!csv.includes('MEASURED'));
  assert.ok(csv.includes('timestamp_iso,age_sec,surface_emg_pct'));
});
