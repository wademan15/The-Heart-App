import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildColormapLut,
  buildSpectralCsv,
  canPersistSpectralRecords,
  classifyCoherenceState,
  computeAdaptiveTickStep,
  computeDomainYMax,
  computeLiveBeatSamplingRateHz,
  computeWaterfallLogRange,
  deconflictLabelPositions,
  EMPTY_SPECTRAL_RECORDS,
  evaluateSpectralSqi,
  loadSpectralRecords,
  mergeSpectralRecords,
  niceCeil,
  resolveSpectralProvenance,
  rrBufferSignature,
  sampleSpectralColormapRgb,
  saveSpectralRecords,
  SPECTRAL_RECORDS_KEY,
  type SpectralSnapshotData
} from '../services/spectralDsp.ts';
import type { SpectralSummary } from '../services/spectralWelch.ts';

function mockSummary(overrides: Partial<SpectralSummary> = {}): SpectralSummary {
  return {
    vlf: 420,
    lf: 1850,
    hf: 310,
    total: 2580,
    lnVlf: Math.log(420),
    lnLf: Math.log(1850),
    lnHf: Math.log(310),
    lfNu: 85.6,
    hfNu: 14.4,
    lfHf: 5.97,
    peakFreq: 0.1,
    peakPower: 1600,
    coherenceRatio: 1.63,
    peakShare: 0.62,
    peakFwhm: 0.028,
    phi: {
      f0: 0.1,
      f1: 0.1618,
      f2: 0.2618,
      share: 0.22,
      chance: 0.16
    },
    ...overrides
  };
}

test('niceCeil and computeDomainYMax produce stable 1-2-5 ceilings within domain', () => {
  assert.equal(niceCeil(0), 1);
  assert.equal(niceCeil(NaN), 1);
  assert.equal(niceCeil(120), 200);
  assert.equal(niceCeil(480), 500);
  assert.equal(niceCeil(810), 1000);

  const freqs = [0.0, 0.05, 0.1, 0.2, 0.35];
  const psd = [5000, 100, 420, 90, 50];
  // LF band [0.04, 0.15] ignores huge DC/VLF bin at 0.0 Hz
  assert.equal(computeDomainYMax(freqs, psd, [0.04, 0.15]), 500);
  // Ghost overlay higher peak raises ceiling appropriately
  const ghost = [100, 100, 950, 90, 50];
  assert.equal(computeDomainYMax(freqs, psd, [0.04, 0.15], ghost), 2000);
});

test('computeLiveBeatSamplingRateHz computes physiological fs_beat and ignores outliers', () => {
  const clean60bpm = new Array(20).fill(1000);
  assert.ok(Math.abs(computeLiveBeatSamplingRateHz(clean60bpm, undefined) - 1.0) < 1e-6);

  const clean75bpmWithOutliers = [...new Array(12).fill(800), NaN, 50, 5000];
  assert.ok(Math.abs(computeLiveBeatSamplingRateHz(clean75bpmWithOutliers, undefined) - 1.25) < 1e-6);

  // Fallback to meanRr when beat arrays are short
  assert.ok(Math.abs(computeLiveBeatSamplingRateHz([], [], 750) - 1000 / 750) < 1e-6);
  // Clamps to default 1.1 Hz when no valid data exists
  assert.equal(computeLiveBeatSamplingRateHz([], [], undefined), 1.1);
});

test('evaluateSpectralSqi enforces >20% artifact gate and epochRejected across all inputs', () => {
  const clean = evaluateSpectralSqi({ artifactRate: 0.02, localArtifactPct: 3 });
  assert.equal(clean.signalNoisy, false);
  assert.equal(clean.moderateNoise, false);
  assert.equal(clean.reason, 'CLEAN');

  const mod = evaluateSpectralSqi({ artifactRate: 0.12 });
  assert.equal(mod.signalNoisy, false);
  assert.equal(mod.moderateNoise, true);
  assert.equal(mod.reason, 'MODERATE');

  const high = evaluateSpectralSqi({ artifactRate: 0.24 });
  assert.equal(high.signalNoisy, true);
  assert.equal(high.reason, 'HIGH_ARTIFACTS');

  const rejected = evaluateSpectralSqi({ epochRejected: true, artifactRate: 0.05 });
  assert.equal(rejected.signalNoisy, true);
  assert.equal(rejected.reason, 'EPOCH_REJECTED');

  const sanitizerBlocked = evaluateSpectralSqi({
    sanitizerReport: {
      totalRawBeats: 100,
      validNnBeats: 72,
      validEpochPct: 72,
      epochRejected: true,
      typeACount: 5,
      typeBCount: 3,
      splineRepairedCount: 8,
      maxConsecutiveEctopic: 3,
      parabolicFitActive: true,
      ecgSampleRateHz: 130,
      prvDivergenceFlag: false,
      prvDivergenceRatio: 1,
      pvcCount: 0,
      turbulenceOnset: 0,
      turbulenceSlope: 0,
      hrtValid: false,
      bimodalFlag: false,
      negExpDecayTauMs: 25
    }
  });
  assert.equal(sanitizerBlocked.signalNoisy, true);
  assert.ok(Math.abs(sanitizerBlocked.effectiveArtifactRate - 0.28) < 1e-6);
});

test('resolveSpectralProvenance never labels simulated or disconnected feeds as MEASURED', () => {
  const sim = resolveSpectralProvenance({ isConnected: false, isSimulating: true });
  assert.equal(sim.isLiveHardware, false);
  assert.equal(sim.directMetricProvenance, 'MODEL');

  // Even if isConnected is stale true, simulation forces MODEL
  const simOverride = resolveSpectralProvenance({ isConnected: true, isSimulating: true });
  assert.equal(simOverride.isLiveHardware, false);
  assert.equal(simOverride.directMetricProvenance, 'MODEL');

  // Fallback inference from diagnostics telemetry source when props are omitted
  const inferredSim = resolveSpectralProvenance({ telemetrySource: 'SIMULATOR' });
  assert.equal(inferredSim.isSimulating, true);
  assert.equal(inferredSim.directMetricProvenance, 'MODEL');

  const inferredPolar = resolveSpectralProvenance({ telemetrySource: 'POLAR_H10_PMD' });
  assert.equal(inferredPolar.isLiveHardware, true);
  assert.equal(inferredPolar.directMetricProvenance, 'MEASURED');
});

test('canPersistSpectralRecords and record storage strictly enforce hardware-only persistence', () => {
  assert.equal(
    canPersistSpectralRecords({ isConnected: true, isSimulating: false, signalNoisy: false, isStale: false, ready: true }),
    true
  );
  assert.equal(
    canPersistSpectralRecords({ isConnected: true, isSimulating: true, signalNoisy: false, isStale: false, ready: true }),
    false
  );
  assert.equal(
    canPersistSpectralRecords({ isConnected: false, isSimulating: false, signalNoisy: false, isStale: false, ready: true }),
    false
  );
  assert.equal(
    canPersistSpectralRecords({ isConnected: true, isSimulating: false, signalNoisy: true, isStale: false, ready: true }),
    false
  );
  assert.equal(
    canPersistSpectralRecords({ isConnected: true, isSimulating: false, signalNoisy: false, isStale: true, ready: true }),
    false
  );

  // Mock in-memory Storage roundtrip
  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    }
  };
  assert.deepEqual(loadSpectralRecords(mockStorage), EMPTY_SPECTRAL_RECORDS);

  const merged = mergeSpectralRecords(EMPTY_SPECTRAL_RECORDS, {
    coherenceRatio: 3.4,
    peakSharePct: 77,
    currentLockStreakSec: 45,
    deltaLockedSec: 1,
    nowMs: 1700000000000
  });
  assert.equal(merged.changed, true);
  assert.equal(merged.isNewBestRatio, true);
  assert.equal(merged.isNewBestStreak, true);
  assert.equal(saveSpectralRecords(merged.next, mockStorage), true);
  assert.ok(backing.has(SPECTRAL_RECORDS_KEY));

  const reloaded = loadSpectralRecords(mockStorage);
  assert.equal(reloaded.bestCoherenceRatio, 3.4);
  assert.equal(reloaded.bestPeakSharePct, 77);
  assert.equal(reloaded.longestLockSec, 45);
  assert.equal(reloaded.totalLockedSec, 1);
});

test('classifyCoherenceState gates noisy/warming states and distinguishes coherence tiers', () => {
  const warming = classifyCoherenceState(null, false);
  assert.equal(warming.tier, 'WARMING_UP');
  assert.equal(warming.locked, false);

  const noisy = classifyCoherenceState(mockSummary({ coherenceRatio: 5 }), true);
  assert.equal(noisy.tier, 'NOISY');
  assert.equal(noisy.locked, false);
  assert.equal(noisy.normalized, 0);

  const deep = classifyCoherenceState(mockSummary({ coherenceRatio: 4.0 }), false);
  assert.equal(deep.tier, 'DEEP_LOCK');
  assert.equal(deep.locked, true);
  assert.ok(Math.abs(deep.normalized - 0.8) < 1e-6);

  const scattered = classifyCoherenceState(mockSummary({ coherenceRatio: 0.25 }), false);
  assert.equal(scattered.tier, 'SCATTERED');
  assert.equal(scattered.locked, false);
});

test('computeAdaptiveTickStep and deconflictLabelPositions guarantee zero overlap on narrow canvases', () => {
  const wideStep = computeAdaptiveTickStep(0.4, 560, 48);
  const narrowStep = computeAdaptiveTickStep(0.4, 180, 48);
  assert.ok(narrowStep >= wideStep, `narrowStep=${narrowStep} wideStep=${wideStep}`);
  assert.ok(0.4 / narrowStep <= 4);

  const resolved = deconflictLabelPositions(
    [
      { id: 'lf', y: 100 },
      { id: 'hf', y: 104 }
    ],
    18,
    20,
    200
  );
  assert.ok(Math.abs(resolved[0].resolvedY - resolved[1].resolvedY) >= 18);
  assert.ok(resolved[0].resolvedY >= 20 && resolved[1].resolvedY <= 200);
});

test('perceptual dark and light colormap LUTs and waterfall bounds behave cleanly', () => {
  const [dr, dg, db] = sampleSpectralColormapRgb(0, true);
  const [lr, lg, lb] = sampleSpectralColormapRgb(0, false);
  // Dark mode floor is deep navy, light mode floor is light slate
  assert.ok(dr + dg + db < 40);
  assert.ok(lr + lg + lb > 700);

  const lutDark = buildColormapLut(true);
  const lutLight = buildColormapLut(false);
  assert.equal(lutDark.length, 256 * 4);
  assert.equal(lutLight.length, 256 * 4);
  assert.equal(lutDark[3], 255);
  assert.equal(lutLight[3], 255);

  const range = computeWaterfallLogRange([0.05, 0.1, 0.2], [[10, 1000, 20]], [0.04, 0.4]);
  assert.equal(range.maxPower, 1000);
  assert.ok(Math.abs(range.hi - 3) < 1e-6);
  assert.ok(Math.abs(range.lo - 0) < 1e-6);
});

test('rrBufferSignature detects empty resets and new beats, and buildSpectralCsv emits provenance + ICI', () => {
  assert.equal(rrBufferSignature([]), 'empty');
  assert.equal(rrBufferSignature(undefined), 'empty');
  const sigA = rrBufferSignature([850, 860, 870]);
  const sigB = rrBufferSignature([850, 860, 875]);
  assert.notEqual(sigA, sigB);

  const snap: SpectralSnapshotData = {
    freqs: [0, 0.1, 0.2],
    psd: [10, 500, 40],
    summary: mockSummary(),
    dataSec: 150,
    segments: 4,
    artifacts: 2,
    artifactPct: 1.5,
    vlfValid: false,
    vlfDataSec: 150,
    windowSec: 150,
    takenAt: 1700000000000
  };
  const csv = buildSpectralCsv(snap, {
    ghostPsd: [8, 420, 35],
    offlineIci: null,
    provenance: 'MODEL',
    sqiGated: false
  });
  assert.match(csv, /provenance=MODEL,sqi_gated=false/);
  assert.match(csv, /freq_hz,psd_ms2_per_hz,ghost_psd_ms2_per_hz/);
  assert.match(csv, /0\.10000,500\.0000,420\.0000/);
});
