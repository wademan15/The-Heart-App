import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_SPECTRUM_SUMMARY,
  analyzeDiagnosticsSpectrum,
  buildDiagnosticsCsv,
  buildSessionRecordingCsv,
  canPersistRealHardware,
  classifyMetricRow,
  evaluateDiagnosticsSqi,
  evaluateWarmupStatus,
  resolveMetricProvenance,
  resolveSignalSource
} from '../services/diagnosticsDsp.ts';
import { WaveletAnalyzer } from '../services/signalProcessing.ts';

test('resolveSignalSource & canPersistRealHardware enforce strict real-hardware-only persistence', () => {
  // Simulator mode: always SIMULATOR, NEVER persists
  assert.equal(
    resolveSignalSource({ isSimulating: true, isConnected: true, bpm: 64, rrCount: 120 }),
    'SIMULATOR'
  );
  assert.equal(
    canPersistRealHardware({ isSimulating: true, isConnected: true, bpm: 64, rrCount: 120 }),
    false,
    'Simulator must NEVER allow localStorage persistence even if isConnected is true'
  );

  // Explicitly disconnected hardware: OFFLINE, NEVER persists
  assert.equal(
    resolveSignalSource({ isSimulating: false, isConnected: false, bpm: 64, rrCount: 80 }),
    'OFFLINE'
  );
  assert.equal(
    canPersistRealHardware({ isSimulating: false, isConnected: false, bpm: 64, rrCount: 80 }),
    false,
    'Disconnected hardware must NEVER persist'
  );

  // Standby (isConnected omitted, no PMD stats): OFFLINE, NEVER persists
  assert.equal(
    resolveSignalSource({ isSimulating: false, bpm: 0, rrCount: 0 }),
    'OFFLINE'
  );
  assert.equal(
    canPersistRealHardware({ isSimulating: false, bpm: 0, rrCount: 0 }),
    false
  );

  // Real Polar H10 PMD hardware connected
  const pmd = { ecgActive: true, accActive: true, packetsPerSec: 12, deviceName: 'Polar H10' };
  assert.equal(
    resolveSignalSource({ isSimulating: false, isConnected: true, pmdStats: pmd, bpm: 62, rrCount: 90 }),
    'POLAR_H10_PMD'
  );
  assert.equal(
    canPersistRealHardware({ isSimulating: false, isConnected: true, pmdStats: pmd, bpm: 62, rrCount: 90 }),
    true
  );

  // Real BLE HRM without PMD streams
  assert.equal(
    resolveSignalSource({ isSimulating: false, isConnected: true, bpm: 65, rrCount: 40 }),
    'BLE_HRM'
  );
  assert.equal(
    canPersistRealHardware({ isSimulating: false, isConnected: true, bpm: 65, rrCount: 40 }),
    true
  );
});

test('resolveMetricProvenance never labels simulated or offline data as MEASURED', () => {
  assert.equal(
    resolveMetricProvenance({ key: 'rmssd', baseProvenance: 'MEASURED', source: 'SIMULATOR' }),
    'MODEL',
    'Simulated RMSSD must downgrade from MEASURED to MODEL'
  );
  assert.equal(
    resolveMetricProvenance({ key: 'sqi', baseProvenance: 'MEASURED', source: 'OFFLINE' }),
    'MODEL'
  );
  assert.equal(
    resolveMetricProvenance({ key: 'syntropy_idx', baseProvenance: 'EXPLORATORY', source: 'SIMULATOR' }),
    'EXPLORATORY',
    'Exploratory frontier indices stay EXPLORATORY'
  );

  // Real Polar H10 hardware preserves MEASURED / MODEL / EXPLORATORY accurately
  assert.equal(
    resolveMetricProvenance({ key: 'rmssd', baseProvenance: 'MEASURED', source: 'POLAR_H10_PMD' }),
    'MEASURED'
  );
  assert.equal(
    resolveMetricProvenance({ key: 'readiness', baseProvenance: 'MODEL', source: 'POLAR_H10_PMD' }),
    'MODEL'
  );
  assert.equal(
    resolveMetricProvenance({ key: 'hvmb_scalar', baseProvenance: 'EXPLORATORY', source: 'POLAR_H10_PMD' }),
    'EXPLORATORY'
  );

  // O-Information upgrades to MEASURED only with 3 independent real hardware channels
  assert.equal(
    resolveMetricProvenance({
      key: 'oinfo',
      baseProvenance: 'MODEL',
      source: 'POLAR_H10_PMD',
      isSurrogateProxy: true,
      independentChannels: 1
    }),
    'MODEL'
  );
  assert.equal(
    resolveMetricProvenance({
      key: 'oinfo',
      baseProvenance: 'MODEL',
      source: 'POLAR_H10_PMD',
      isSurrogateProxy: false,
      independentChannels: 3
    }),
    'MEASURED'
  );
  assert.equal(
    resolveMetricProvenance({
      key: 'oinfo',
      baseProvenance: 'MODEL',
      source: 'SIMULATOR',
      isSurrogateProxy: false,
      independentChannels: 3
    }),
    'MODEL',
    'Simulator 3-channel O-Info must still never be labeled MEASURED'
  );
});

test('evaluateDiagnosticsSqi gates >20% artifacts, rejected epochs, low SQI, and stale feeds', () => {
  const offline = evaluateDiagnosticsSqi({ isOffline: true, sqi: 0, artifactRateProp: 0.5 });
  assert.equal(offline.tier, 'OFFLINE');
  assert.equal(offline.sqiGateActive, false);

  const clean = evaluateDiagnosticsSqi({
    isOffline: false,
    sqi: 94,
    readinessArtifactsPct: 1.5,
    artifactRateProp: 0.02,
    epochRejectedProp: false,
    lastUpdateAgeMs: 1200
  });
  assert.equal(clean.tier, 'CLEAN');
  assert.equal(clean.sqiGateActive, false);
  assert.equal(clean.epochRejected, false);

  // Artifact fraction > 0.20 triggers REJECTED SQI gate
  const highArtifacts = evaluateDiagnosticsSqi({
    isOffline: false,
    sqi: 82,
    artifactRateProp: 0.24,
    lastUpdateAgeMs: 500
  });
  assert.equal(highArtifacts.tier, 'REJECTED');
  assert.equal(highArtifacts.epochRejected, true);
  assert.equal(highArtifacts.sqiGateActive, true);
  assert.ok(highArtifacts.artifactPct >= 23.9);

  // Sanitizer validEpochPct < 80% triggers REJECTED even without prop
  const sanitizerRejected = evaluateDiagnosticsSqi({
    isOffline: false,
    sqi: 78,
    sanitizerReport: { epochRejected: true, validEpochPct: 74, totalRawBeats: 120 },
    lastUpdateAgeMs: 1000
  });
  assert.equal(sanitizerRejected.tier, 'REJECTED');
  assert.equal(sanitizerRejected.sqiGateActive, true);

  // Degraded SQI < 55
  const degraded = evaluateDiagnosticsSqi({
    isOffline: false,
    sqi: 46,
    artifactRateProp: 0.05,
    lastUpdateAgeMs: 1000
  });
  assert.equal(degraded.tier, 'DEGRADED');
  assert.equal(degraded.sqiGateActive, true);

  // Stale stream > 8000 ms
  const stale = evaluateDiagnosticsSqi({
    isOffline: false,
    sqi: 95,
    artifactRateProp: 0.01,
    lastUpdateAgeMs: 9500
  });
  assert.equal(stale.tier, 'STALE');
  assert.equal(stale.isStale, true);
  assert.equal(stale.sqiGateActive, true);
});

test('evaluateWarmupStatus gates HRV, Welch spectral, nonlinear, and DFA horizons cleanly', () => {
  const standby = evaluateWarmupStatus({ isOffline: true, rrCount: 0, spectrumBins: 0 });
  assert.equal(standby.stage, 'STANDBY');
  assert.equal(standby.timeDomainReady, false);
  assert.equal(standby.overallPct, 0);

  const early = evaluateWarmupStatus({ isOffline: false, rrCount: 6, spectrumBins: 0 });
  assert.equal(early.stage, 'ACQUIRING_HRV');
  assert.equal(early.timeDomainReady, false);
  assert.equal(early.spectralReady, false);
  assert.equal(early.dfa1Ready, false);
  assert.equal(early.beatsToHrv, 4);

  const mid = evaluateWarmupStatus({ isOffline: false, rrCount: 20, spectrumBins: 10 });
  assert.equal(mid.stage, 'ACQUIRING_SPECTRAL');
  assert.equal(mid.timeDomainReady, true);
  assert.equal(mid.spectralReady, false);
  assert.equal(mid.nonlinearReady, false);

  const preDfa = evaluateWarmupStatus({ isOffline: false, rrCount: 45, spectrumBins: 64, alpha1Ready: false });
  assert.equal(preDfa.stage, 'ACQUIRING_DFA');
  assert.equal(preDfa.spectralReady, true);
  assert.equal(preDfa.nonlinearReady, true);
  assert.equal(preDfa.dfa1Ready, false);

  const ready = evaluateWarmupStatus({
    isOffline: false,
    rrCount: 160,
    spectrumBins: 64,
    alpha1Ready: true,
    alpha2Ready: true
  });
  assert.equal(ready.stage, 'READY');
  assert.equal(ready.dfa1Ready, true);
  assert.equal(ready.dfa2Ready, true);
  assert.equal(ready.overallPct, 100);
});

test('analyzeDiagnosticsSpectrum resets on empty arrays and integrates synthetic LF/HF bands accurately', () => {
  assert.deepEqual(analyzeDiagnosticsSpectrum([]), EMPTY_SPECTRUM_SUMMARY);
  assert.equal(analyzeDiagnosticsSpectrum([{ f: Number.NaN, p: 10 }]).ready, false);

  // Build synthetic spectrum on 0.00..0.45 Hz at 0.01 Hz step:
  // Constant density 100 in LF (0.05..0.14 Hz) and 50 in HF (0.20..0.30 Hz), with a 0.10 Hz Mayer spike (500)
  const pts: { f: number; p: number }[] = [];
  for (let i = 0; i <= 45; i++) {
    const f = Number((i * 0.01).toFixed(2));
    let p = 0;
    if (f === 0.1) p = 500;
    else if (f >= 0.05 && f <= 0.14) p = 100;
    else if (f >= 0.2 && f <= 0.3) p = 50;
    pts.push({ f, p });
  }

  const res = analyzeDiagnosticsSpectrum(pts);
  assert.equal(res.ready, true);
  assert.equal(res.binCount, 46);
  assert.ok(Math.abs(res.peakHz - 0.1) < 1e-6, `Expected dominant peak at 0.10 Hz, got ${res.peakHz}`);
  assert.equal(res.peakPower, 500);
  assert.ok(res.lfPower > res.hfPower, 'LF power should exceed HF power for Mayer-dominant synthetic spectrum');
  assert.ok(res.mayerPower > 0 && res.mayerPower <= res.lfPower + 1e-6);
  const pctSum = res.vlfPct + res.lfPct + res.hfPct;
  assert.ok(Math.abs(pctSum - 100) < 1e-6, `Band percentages must sum to 100%, got ${pctSum}`);
});

test('classifyMetricRow prevents false out-of-range flags during warmup and inactive streams', () => {
  const ranges = { rmssd: { low: 20, high: 80 }, qrs_width: { low: 70, high: 110 } };
  const zeroNoSrc = new Set(['qrs_width']);

  // Warmup row must never flag low/high
  const warmupRow = classifyMetricRow({
    key: 'rmssd',
    val: '0.0',
    isWarmup: true,
    zeroMeansNoSource: zeroNoSrc,
    referenceRanges: ranges
  });
  assert.equal(warmupRow.isWarmup, true);
  assert.equal(warmupRow.status, 'none');

  // Zero-means-no-source row must flag noSource and never low
  const noSrcRow = classifyMetricRow({
    key: 'qrs_width',
    val: '0',
    zeroMeansNoSource: zeroNoSrc,
    referenceRanges: ranges
  });
  assert.equal(noSrcRow.noSource, true);
  assert.equal(noSrcRow.status, 'none');

  // Valid in-range and out-of-range numeric values
  const typicalRow = classifyMetricRow({
    key: 'rmssd',
    val: '48.2',
    zeroMeansNoSource: zeroNoSrc,
    referenceRanges: ranges
  });
  assert.equal(typicalRow.status, 'typical');
  assert.equal(typicalRow.num, 48.2);

  const lowRow = classifyMetricRow({
    key: 'rmssd',
    val: '12.5',
    zeroMeansNoSource: zeroNoSrc,
    referenceRanges: ranges
  });
  assert.equal(lowRow.status, 'low');
});

test('CSV builders embed provenance/SQI audit metadata and escape quotes cleanly', () => {
  const csv = buildDiagnosticsCsv({
    timestamp: '2026-12-01T12:00:00.000Z',
    sourceMode: 'SIMULATOR',
    isSimulating: true,
    simPreset: 'RESONANCE_FLOW',
    sqiTier: 'CLEAN',
    epochRejected: false,
    rows: [
      {
        category: 'autonomic',
        section: 'Time-Domain',
        label: 'RMSSD "Test"',
        val: '52.4',
        unit: 'ms',
        provenance: 'MODEL',
        status: 'typical',
        desc: 'Simulated, clean'
      }
    ]
  });

  assert.ok(csv.includes('source=ODE_SIMULATOR:RESONANCE_FLOW'));
  assert.ok(csv.includes('"RMSSD ""Test"""'), 'Quotes must be RFC-4180 escaped');
  assert.ok(csv.includes('"MODEL"'));

  const recCsv = buildSessionRecordingCsv({
    keys: ['sqi', 'rmssd'],
    iciComment: '# Offline ICI test',
    samples: [
      {
        t: '2026-12-01T12:00:00.000Z',
        bpm: 64.2,
        source: 'POLAR_H10_PMD',
        sqiValid: false,
        values: { sqi: '48', rmssd: '31.2' }
      }
    ]
  });
  assert.ok(recCsv.includes('"POLAR_H10_PMD","GATED","64","48","31.2"'));
});

test('the wavelet bands split the energy of the ECG by frequency', () => {
  const share = (hz: number) => {
    const wave = Array.from({ length: 700 }, (_, i) => 5 + 0.4 * Math.sin((2 * Math.PI * hz * i) / 130));
    const { d3Energy, d4Energy, a4Energy, totalEnergy } = WaveletAnalyzer.analyze(wave);
    // The constant offset is no energy; a sine of 0.4 mV carries 0.08 mV squared
    assert.ok(Math.abs(totalEnergy - 0.08) < 0.004, `${hz} Hz: ${totalEnergy}`);
    return [d3Energy, d4Energy, a4Energy].map(e => e / totalEnergy);
  };
  const largest = (a: number[]) => a.indexOf(Math.max(...a));
  assert.deepEqual([share(11), share(5.6), share(1)].map(largest), [0, 1, 2]);
  assert.ok(share(1)[2] > 0.9);
  assert.equal(WaveletAnalyzer.analyze(new Array(100).fill(1)).totalEnergy, 0);
});
