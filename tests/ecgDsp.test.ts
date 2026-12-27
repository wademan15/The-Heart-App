import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ECG_STALE_MS,
  buildEcgCsvExport,
  computeBeatTemplateStats,
  computeCaliperMeasurements,
  createEcgPlayheadState,
  evaluateEcgTelemetryStatus,
  extractEdrCurve,
  extractRrTachogram,
  interpSeriesAt,
  recordEcgPacketArrival,
  stepEcgPlayhead
} from '../services/ecgStripDsp.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';

test('interpSeriesAt performs exact linear sub-sample interpolation and boundary clamping', () => {
  const t = [100, 110, 120, 130];
  const v = [0, 1.0, -0.5, 0.5];

  assert.equal(interpSeriesAt(t, v, 90), 0);
  assert.equal(interpSeriesAt(t, v, 140), 0.5);
  assert.ok(Math.abs(interpSeriesAt(t, v, 105) - 0.5) < 1e-9);
  assert.ok(Math.abs(interpSeriesAt(t, v, 115) - 0.25) < 1e-9);
  assert.equal(interpSeriesAt([], [], 100), 0);
});

test('stepEcgPlayhead smooths 560 ms Polar H10 BLE bursts monotonically without extrapolating future samples', () => {
  let state = createEcgPlayheadState();
  const tStart = 100_000;
  let wallMs = 100_000;
  let latestSampleT = tStart;

  // Simulate 5 Polar H10 PMD packets arriving every 560 ms (73 samples @ 130 Hz each)
  let prevPlayhead = 0;
  for (let pkt = 0; pkt < 5; pkt++) {
    latestSampleT = tStart + (pkt + 1) * 560;
    wallMs += 560;
    state = recordEcgPacketArrival(state, latestSampleT, wallMs);

    // Step 33 frames at 60 fps (~16.67 ms each = 550 ms) between BLE packets
    for (let f = 0; f < 33; f++) {
      state = stepEcgPlayhead(state, latestSampleT, tStart, 1 / 60, false);
      assert.equal(state.primed, true);
      assert.ok(
        state.playheadT <= latestSampleT + 1e-9,
        `playhead ${state.playheadT} must never extrapolate past latest sample ${latestSampleT}`
      );
      if (prevPlayhead > 0) {
        assert.ok(
          state.playheadT >= prevPlayhead - 1e-9,
          `playhead moved backward: ${state.playheadT} < ${prevPlayhead}`
        );
      }
      prevPlayhead = state.playheadT;
    }
  }

  // Adaptive target lag should expand above 350 ms for 560 ms BLE packet cadence
  assert.ok(
    state.targetLagMs > 350 && state.targetLagMs <= 720,
    `expected adaptive BLE lag in (350, 720], got ${state.targetLagMs}`
  );

  // Frozen mode holds playhead completely still
  const frozenBefore = state.playheadT;
  const frozenAfter = stepEcgPlayhead(state, latestSampleT + 500, tStart, 1 / 60, true);
  assert.equal(frozenAfter.playheadT, frozenBefore);
});

test('stepEcgPlayhead keeps tight lag on 20 ms simulator ticks and resets cleanly on discontinuity', () => {
  let state = createEcgPlayheadState();
  let wallMs = 50_000;
  let latestT = 50_000;

  for (let tick = 0; tick < 60; tick++) {
    wallMs += 20;
    latestT += 20;
    state = recordEcgPacketArrival(state, latestT, wallMs);
    state = stepEcgPlayhead(state, latestT, 50_000, 0.02, false);
  }

  assert.ok(state.targetLagMs < 150, `expected tight sim lag < 150 ms, got ${state.targetLagMs}`);

  // Discontinuity > 2500 ms snaps cleanly instead of stalling
  const jumped = stepEcgPlayhead(state, latestT + 10_000, latestT + 9_500, 1 / 60, false);
  assert.ok(jumped.playheadT >= latestT + 9_500 && jumped.playheadT <= latestT + 10_000);
});

test('evaluateEcgTelemetryStatus enforces strict provenance (never labels simulator as MEASURED)', () => {
  const goodQuality = {
    level: 'GOOD' as const,
    issue: null,
    noiseMv: 0.01,
    fsMeasured: 130,
    dropouts: 0
  };

  // Simulator running cleanly: MUST be MODEL, never MEASURED
  const simStatus = evaluateEcgTelemetryStatus({
    sampleCount: 1000,
    streamSpanSec: 10,
    peakCount: 12,
    lastArrivalWallMs: 200_000,
    wallNowMs: 200_100,
    quality: goodQuality,
    isSimulating: true,
    isConnected: false,
    isPolar: false,
    pmdEcgActive: true,
    epochRejected: false,
    artifactRate: 0
  });
  assert.equal(simStatus.sourceMode, 'SIMULATOR');
  assert.equal(simStatus.isHardwareLive, false);
  assert.equal(simStatus.isPolarPmd, false);
  assert.equal(simStatus.primaryProvenance, 'MODEL');
  assert.equal(simStatus.sqiGated, false);
  assert.equal(simStatus.suppressMorphology, false);

  // Live Polar H10 PMD hardware: MUST be MEASURED
  const hwStatus = evaluateEcgTelemetryStatus({
    sampleCount: 1000,
    streamSpanSec: 10,
    peakCount: 12,
    lastArrivalWallMs: 200_000,
    wallNowMs: 200_250,
    quality: goodQuality,
    isSimulating: false,
    isConnected: true,
    isPolar: true,
    pmdEcgActive: true,
    epochRejected: false,
    artifactRate: 0.02
  });
  assert.equal(hwStatus.sourceMode, 'POLAR_PMD');
  assert.equal(hwStatus.isHardwareLive, true);
  assert.equal(hwStatus.isPolarPmd, true);
  assert.equal(hwStatus.primaryProvenance, 'MEASURED');
  assert.equal(hwStatus.sqiGated, false);
  assert.equal(hwStatus.suppressMorphology, false);
});

test('evaluateEcgTelemetryStatus distinguishes normal Pan-Tompkins warmup from POOR noise and detects stale buffers', () => {
  // First 2 s of clean stream: EcgProcessor reports POOR ("No beats detected") while learning
  const warmupStatus = evaluateEcgTelemetryStatus({
    sampleCount: 260,
    streamSpanSec: 2.0,
    peakCount: 0,
    lastArrivalWallMs: 300_000,
    wallNowMs: 300_050,
    quality: {
      level: 'POOR',
      issue: 'No beats detected: check strap position',
      noiseMv: 0.008,
      fsMeasured: 130,
      dropouts: 0
    },
    isSimulating: false,
    isConnected: true,
    isPolar: true,
    pmdEcgActive: true
  });
  assert.equal(warmupStatus.isWarmingUp, true);
  assert.equal(warmupStatus.effectiveQualityLevel, 'WARMING_UP');
  assert.equal(warmupStatus.sqiGated, false);
  assert.equal(warmupStatus.suppressMorphology, true);

  // Stale buffer (> ECG_STALE_MS without new packets): NEVER report GOOD
  const staleStatus = evaluateEcgTelemetryStatus({
    sampleCount: 1000,
    streamSpanSec: 10,
    peakCount: 12,
    lastArrivalWallMs: 300_000,
    wallNowMs: 300_000 + ECG_STALE_MS + 500,
    quality: {
      level: 'GOOD',
      issue: null,
      noiseMv: 0.01,
      fsMeasured: 130,
      dropouts: 0
    },
    isSimulating: false,
    isConnected: true,
    isPolar: true,
    pmdEcgActive: true
  });
  assert.equal(staleStatus.isFresh, false);
  assert.equal(staleStatus.isStale, true);
  assert.equal(staleStatus.effectiveQualityLevel, 'STALE');
  assert.equal(staleStatus.suppressMorphology, true);
  assert.equal(staleStatus.primaryProvenance, 'MODEL');
});

test('evaluateEcgTelemetryStatus triggers SQI gate on epochRejected or artifactRate > 0.20', () => {
  const base = {
    sampleCount: 1300,
    streamSpanSec: 12,
    peakCount: 14,
    lastArrivalWallMs: 400_000,
    wallNowMs: 400_100,
    quality: {
      level: 'GOOD' as const,
      issue: null,
      noiseMv: 0.012,
      fsMeasured: 130,
      dropouts: 0
    },
    isSimulating: false,
    isConnected: true,
    isPolar: true,
    pmdEcgActive: true
  };

  const rej = evaluateEcgTelemetryStatus({ ...base, epochRejected: true, artifactRate: 0.1 });
  assert.equal(rej.sqiGated, true);
  assert.equal(rej.sqiGateKind, 'EPOCH_REJECTED');
  assert.equal(rej.suppressMorphology, true);

  const highArt = evaluateEcgTelemetryStatus({ ...base, epochRejected: false, artifactRate: 0.26 });
  assert.equal(highArt.sqiGated, true);
  assert.equal(highArt.sqiGateKind, 'HIGH_ARTIFACT');
  assert.equal(highArt.artifactPct, 26);
  assert.equal(highArt.suppressMorphology, true);
});

test('extractRrTachogram, extractEdrCurve, computeCaliperMeasurements, and computeBeatTemplateStats return accurate bounded outputs', () => {
  const peaks = [
    { t: 1000, amp: 1.2, trueT: 995 },
    { t: 1850, amp: 1.25, trueT: 1845 },
    { t: 2720, amp: 1.18, trueT: 2715 },
    { t: 3560, amp: 1.22, trueT: 3555 }
  ];
  const tacho = extractRrTachogram(peaks);
  assert.equal(tacho.points.length, 3);
  assert.ok(Math.abs(tacho.points[0].rrMs - 850) < 1e-6);
  assert.ok(tacho.rmssdMs !== null && tacho.rmssdMs > 0 && tacho.rmssdMs < 50);

  const edr = extractEdrCurve([
    { t: 1000, slopeRange: 40, rAmp: 1.2, normalized: 0.5 },
    { t: 1850, slopeRange: 50, rAmp: 1.3, normalized: 9.0 },
    { t: 2720, slopeRange: 30, rAmp: 1.1, normalized: -8.0 }
  ]);
  assert.equal(edr.length, 3);
  assert.equal(edr[1].norm, 3.5);
  assert.equal(edr[2].norm, -3.5);

  const cal = computeCaliperMeasurements({ t: 1000, v: 0.1 }, { t: 1800, v: 1.35 });
  assert.equal(cal.dtMs, 800);
  assert.ok(Math.abs((cal.dvMv ?? 0) - 1.25) < 1e-9);
  assert.equal(cal.rateBpm, 75);

  const shortCal = computeCaliperMeasurements({ t: 1000, v: 0 }, { t: 1080, v: 0.5 });
  assert.equal(shortCal.dtMs, 80);
  assert.equal(shortCal.rateBpm, null);

  const tplStats = computeBeatTemplateStats({
    offsets: [-100, 0, 100, 240],
    values: [0.05, 1.25, 0.05, 0.35],
    nBeats: 10,
    cancelled: 0.95,
    rrMs: 850,
    fid: { pOnset: null, pPeak: null, qrsOnset: -40, rPeak: 0, qrsOffset: 40, tPeak: 240, tEnd: 340 },
    iso: 0.05
  });
  assert.ok(Math.abs((tplStats.rAmpMv ?? 0) - 1.2) < 1e-9);
  assert.ok(Math.abs((tplStats.tAmpMv ?? 0) - 0.3) < 1e-9);
  assert.ok(Math.abs((tplStats.trRatio ?? 0) - 0.25) < 1e-9);
});

test('buildEcgCsvExport stamps SIMULATED provenance vs LIVE SENSOR and flags nearest R-peaks', () => {
  const strip = {
    t: [1000, 1008, 1016, 1024],
    raw: [0.1, 1.3, 0.05, 0.0],
    disp: [0.0, 1.2, -0.05, 0.0],
    ana: [0.0, 1.2, -0.05, 0.0],
    peaks: [{ t: 1008.2, amp: 1.2 }]
  };

  const simCsv = buildEcgCsvExport(strip, {
    sourceLabel: 'Simulator · 130 Hz (Synthetic)',
    isSimulating: true,
    fs: 130,
    filterLabel: 'Monitor 0.5-40 Hz',
    notchLabel: '60 Hz notch'
  });
  assert.ok(simCsv.includes('SIMULATED SYNTHETIC ECG'));
  const simRows = simCsv.split('\n');
  assert.equal(simRows.length, 6);
  assert.ok(simRows[3].endsWith(',1'));
  assert.ok(simRows[2].endsWith(',0'));

  const liveCsv = buildEcgCsvExport(strip, {
    sourceLabel: 'Polar H10 PMD · 130 Hz',
    isSimulating: false,
    fs: 130,
    filterLabel: 'Monitor 0.5-40 Hz',
    notchLabel: '60 Hz notch'
  });
  assert.ok(liveCsv.includes('LIVE SENSOR MEASUREMENT'));
  assert.ok(!liveCsv.includes('SIMULATED'));
});

test('EcgProcessor reset clears all retained ring arrays for empty-buffer hygiene', () => {
  const proc = new EcgProcessor(130);
  const dt = 1000 / 130;
  const buf = Array.from({ length: 130 }, (_, k) => ({
    i: 10_000 + k * dt,
    v: Math.sin(k * 0.1)
  }));
  proc.ingest(buf);
  assert.equal(proc.t.length, 130);

  proc.reset(130);
  assert.equal(proc.t.length, 0);
  assert.equal(proc.disp.length, 0);
  assert.equal(proc.peaks.length, 0);
  assert.equal(proc.edr.length, 0);
});
