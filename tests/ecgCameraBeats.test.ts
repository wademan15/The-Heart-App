import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCameraEcgBeatMetrics,
  evaluateEcgTelemetryStatus
} from '../services/ecgStripDsp.ts';
import {
  buildEcgIntuitiveCoachingLine,
  computeEcgIntuitiveSummary
} from '../components/modules/ecg/ecgIntuitiveCanvas.ts';

test('Heartbeat Trace recognizes fingertip camera beats while keeping ECG morphology gated to a strap', () => {
  const status = evaluateEcgTelemetryStatus({
    sampleCount: 0,
    streamSpanSec: 0,
    peakCount: 0,
    lastArrivalWallMs: 0,
    wallNowMs: 10_000,
    quality: null,
    isSimulating: false,
    isConnected: true,
    isPolar: false,
    isCameraActive: true,
    pmdEcgActive: false
  });

  assert.equal(status.sourceMode, 'CAMERA_PPG');
  assert.equal(status.isFresh, false);
  assert.equal(status.suppressMorphology, true);

  // Live Polar H10 PMD always takes precedence over camera if both are on.
  const pmdStatus = evaluateEcgTelemetryStatus({
    sampleCount: 500,
    streamSpanSec: 4,
    peakCount: 5,
    lastArrivalWallMs: 9_800,
    wallNowMs: 10_000,
    quality: { level: 'GOOD', fsMeasured: 130, noiseMv: 0.01, dropouts: 0, issue: null },
    isSimulating: false,
    isConnected: true,
    isPolar: true,
    isCameraActive: true,
    pmdEcgActive: true
  });
  assert.equal(pmdStatus.sourceMode, 'POLAR_PMD');
});

test('camera beats populate heart speed, beat spacing, steadiness, and trace-only strap message', () => {
  const cameraBeats = computeCameraEcgBeatMetrics([840, 855, 845, 860, 850, 848, 9999, NaN], 71);
  assert.equal(cameraBeats.hrBpm, 71);
  assert.equal(cameraBeats.validRrMs.length, 6);
  assert.ok(cameraBeats.rrMs !== null && Math.abs(cameraBeats.rrMs - 849) <= 2);

  const summary = computeEcgIntuitiveSummary({
    hasFreshEcg: false,
    isWarmingUp: false,
    warmupPct: 0,
    sqiGated: false,
    isStale: false,
    isFrozen: false,
    isRrOnlyStrap: false,
    isCameraMode: true,
    qualityLevel: 'NO_SIGNAL',
    noiseUv: 0,
    liveHr: cameraBeats.hrBpm,
    rrMs: cameraBeats.rrMs,
    rrIntervalsMs: cameraBeats.validRrMs
  });

  assert.equal(summary.statusLabel, 'Camera Beats');
  assert.equal(summary.signalClarityPct, null, 'camera must not fabricate electrical trace clarity');
  assert.ok(
    summary.rhythmSteadinessPct !== null && summary.rhythmSteadinessPct >= 80,
    `expected steady camera beat spacing score, got ${summary.rhythmSteadinessPct}`
  );
  assert.notEqual(summary.paceLabel, 'Waiting for beats');

  const coaching = buildEcgIntuitiveCoachingLine({
    isRrOnlyStrap: false,
    isCameraMode: true,
    liveHr: cameraBeats.hrBpm,
    isFrozen: false,
    dtMs: null,
    caliperRate: null,
    isStale: false,
    hasFreshEcg: false,
    isWarmingUp: false,
    peakCount: 0,
    sqiGated: false,
    qualityLevel: 'NO_SIGNAL'
  });
  assert.match(coaching.text, /heart speed/i);
  assert.match(coaching.text, /steadiness/i);
  assert.match(coaching.text, /trace.*chest strap/i);
  assert.equal(coaching.text.includes('—'), false);
});
