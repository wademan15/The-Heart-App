import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDiagnosticsIntuitiveCoaching,
  computeDiagnosticsIntuitiveSummary
} from '../components/modules/diagnostics/diagnosticsIntuitiveCanvas.ts';

const CLINICAL_LEAK_RE = /\b(SQI|Welch|DFA|Kamath|ODE|ICI|GATED)\b/;

test('computeDiagnosticsIntuitiveSummary covers live ready, warmup, simulator, gated, held, and offline states', () => {
  const ready = computeDiagnosticsIntuitiveSummary({
    isOffline: false,
    isSimulating: false,
    isHeld: false,
    sqiPct: 95,
    artifactPct: 1,
    sqiGateActive: false,
    warmupStage: 'READY',
    warmupOverallPct: 100,
    timeDomainReady: true,
    bpm: 62,
    rmssd: 54,
    activeMetricCount: 68,
    outOfRangeCount: 0
  });
  assert.equal(ready.readinessPct, Math.round(0.55 * 95 + 0.45 * 100));
  assert.equal(ready.tierLabel, 'All Systems Ready');
  assert.equal(ready.dialCaption, 'DATA READINESS');
  assert.equal(ready.snapshotDisplay, '62 bpm · 54 ms');
  assert.equal(ready.readingsDisplay, '68 live readings');
  assert.match(ready.readingsSub, /All checked ranges look usual/);

  const warmup = computeDiagnosticsIntuitiveSummary({
    isOffline: false,
    isSimulating: false,
    isHeld: false,
    sqiPct: 90,
    artifactPct: 2,
    sqiGateActive: false,
    warmupStage: 'ACQUIRING_SPECTRAL',
    warmupOverallPct: 38,
    timeDomainReady: true,
    bpm: 64,
    rmssd: 48,
    activeMetricCount: 22,
    outOfRangeCount: 2
  });
  assert.equal(warmup.tierLabel, 'Warming Up');
  assert.equal(warmup.dialCaption, 'FILLING IN');
  assert.match(warmup.readingsSub, /2 outside usual range/);

  const sim = computeDiagnosticsIntuitiveSummary({
    isOffline: false,
    isSimulating: true,
    isHeld: false,
    sqiPct: 96,
    artifactPct: 0,
    sqiGateActive: false,
    warmupStage: 'READY',
    warmupOverallPct: 100,
    timeDomainReady: true,
    bpm: 60,
    rmssd: 60,
    activeMetricCount: 65,
    outOfRangeCount: 0
  });
  assert.equal(sim.tierLabel, 'Demo Stream');
  assert.equal(sim.dialCaption, 'DEMO STREAM');

  const gated = computeDiagnosticsIntuitiveSummary({
    isOffline: false,
    isSimulating: false,
    isHeld: true,
    sqiPct: 48,
    artifactPct: 25,
    sqiGateActive: true,
    warmupStage: 'READY',
    warmupOverallPct: 100,
    timeDomainReady: true,
    bpm: 72,
    rmssd: 30,
    activeMetricCount: 50,
    outOfRangeCount: 3
  });
  assert.equal(gated.tierLabel, 'Check Strap Fit');
  assert.equal(gated.snapshotSub, 'Paused on hold');

  const offline = computeDiagnosticsIntuitiveSummary({
    isOffline: true,
    isSimulating: false,
    isHeld: false,
    sqiPct: Number.NaN,
    artifactPct: 0,
    sqiGateActive: false,
    warmupStage: 'STANDBY',
    warmupOverallPct: 0,
    timeDomainReady: false,
    bpm: 0,
    rmssd: 0,
    activeMetricCount: 0,
    outOfRangeCount: 0
  });
  assert.equal(offline.readinessPct, null);
  assert.equal(offline.tierLabel, 'Offline');
  assert.equal(offline.dialCaption, 'RAW NUMBERS');
  assert.equal(offline.snapshotDisplay, '--');
  assert.equal(offline.readingsDisplay, '0 live readings');
});

test('buildDiagnosticsIntuitiveCoaching produces calm plain language with zero clinical leaks', () => {
  const base = {
    isOffline: false,
    isSimulating: false,
    isHeld: false,
    sqiGateActive: false,
    sqiPct: 95,
    warmupStage: 'READY' as const,
    rrCount: 90,
    activeMetricCount: 68,
    outOfRangeCount: 0,
    exportFeedback: null as string | null
  };

  const cases = [
    buildDiagnosticsIntuitiveCoaching({ ...base, exportFeedback: 'CSV saved' }),
    buildDiagnosticsIntuitiveCoaching({ ...base, isOffline: true }),
    buildDiagnosticsIntuitiveCoaching({ ...base, isHeld: true }),
    buildDiagnosticsIntuitiveCoaching({ ...base, sqiGateActive: true }),
    buildDiagnosticsIntuitiveCoaching({ ...base, warmupStage: 'ACQUIRING_DFA', rrCount: 40 }),
    buildDiagnosticsIntuitiveCoaching({ ...base, isSimulating: true }),
    buildDiagnosticsIntuitiveCoaching(base)
  ];

  for (const c of cases) {
    assert.ok(c.text.length > 15);
    assert.equal(CLINICAL_LEAK_RE.test(c.text), false, `Clinical leak found in: ${c.text}`);
  }
});
