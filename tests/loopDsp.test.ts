import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AdaptiveLoopTracker,
  BEAT_POINTS,
  GRID_STEP_MS,
  LOOP_STALE_MS,
  LOOP_TEMPLATE_MIN_BEATS,
  LOOP_WARMUP_MIN_BEATS,
  R_INDEX,
  buildLoopCsvExport,
  commonBeat,
  computeAxisSpreadDeg,
  computeLoopShapeExtended,
  createLoopPlayheadState,
  evaluateLoopTelemetryStatus,
  extractSweepTrajectory,
  highpass05Hz,
  normalizePolarity,
  recentSlewSafe,
  recordLoopPacketArrival,
  stepLoopPlayhead,
  summarizeLoopStats,
  type EcgSample
} from '../services/loopDsp.ts';

/** Synthesize a clean 130 Hz single-lead ECG stream with realistic P-QRS-T morphology. */
function synthEcgStream(
  durationSec: number,
  opts?: { fs?: number; hrBpm?: number; polarity?: 1 | -1; startMs?: number; dcOffset?: number }
): EcgSample[] {
  const fs = opts?.fs ?? 130;
  const hrBpm = opts?.hrBpm ?? 60;
  const polarity = opts?.polarity ?? 1;
  const startMs = opts?.startMs ?? 100_000;
  const dcOffset = opts?.dcOffset ?? 0;
  const rrSec = 60 / hrBpm;
  const n = Math.round(durationSec * fs);
  const out: EcgSample[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const tSec = i / fs;
    const phase = ((tSec % rrSec) + rrSec) % rrSec;
    // Place R-peak at 0.35 s inside each cycle
    const dt = phase - 0.35;
    const pWave = 0.14 * Math.exp(-Math.pow((dt + 0.16) / 0.028, 2));
    const qWave = -0.18 * Math.exp(-Math.pow((dt + 0.028) / 0.01, 2));
    const rWave = 1.45 * Math.exp(-Math.pow(dt / 0.013, 2));
    const sWave = -0.28 * Math.exp(-Math.pow((dt - 0.026) / 0.012, 2));
    const tWave = 0.32 * Math.exp(-Math.pow((dt - 0.24) / 0.055, 2));
    const v = dcOffset + polarity * (pWave + qWave + rWave + sWave + tWave);
    out[i] = { i: startMs + tSec * 1000, v };
  }
  return out;
}

test('recentSlewSafe tolerates gentle clock slew while splitting on real clock reset', () => {
  const buf: EcgSample[] = [
    { i: 1000, v: 0.1 },
    { i: 1010, v: 0.2 },
    // Big backward clock reset (> 60 ms) -> older samples before this should be dropped
    { i: 500, v: 0.3 },
    { i: 510, v: 0.4 },
    // Gentle PolarClockSync downward slew of 15 ms (<= 60 ms) -> preserved & made monotonic
    { i: 495, v: 0.5 },
    { i: 520, v: 0.6 }
  ];
  const res = recentSlewSafe(buf, 5000);
  assert.equal(res.length, 4);
  assert.equal(res[0].v, 0.3);
  for (let k = 1; k < res.length; k++) {
    assert.ok(res[k].i > res[k - 1].i, `non-monotonic timestamp at index ${k}`);
  }
});

test('highpass05Hz removes constant DC offset and guards non-finite values', () => {
  const fs = 130;
  const vals = Array.from({ length: 400 }, (_, k) => 2.5 + 0.4 * Math.sin((2 * Math.PI * 10 * k) / fs));
  vals[20] = Number.NaN;
  const hp = highpass05Hz(vals, fs);
  assert.equal(hp.length, vals.length);
  assert.ok(hp.every(Number.isFinite));
  // Tail mean after settling should be near 0 (DC removed)
  const tail = hp.slice(250);
  const mean = tail.reduce((s, x) => s + x, 0) / tail.length;
  assert.ok(Math.abs(mean) < 0.05, `residual DC mean=${mean}`);
});

test('normalizePolarity flips inverted QRS strap orientation cleanly', () => {
  const upright = new Float32Array(BEAT_POINTS);
  upright[R_INDEX] = 1.4;
  upright[R_INDEX - 1] = 0.7;
  upright[R_INDEX + 1] = 0.7;

  const inverted = new Float32Array(BEAT_POINTS);
  for (let k = 0; k < BEAT_POINTS; k++) inverted[k] = -upright[k];

  const normUp = normalizePolarity(upright);
  const normInv = normalizePolarity(inverted);
  assert.ok(Math.abs(normUp[R_INDEX] - 1.4) < 1e-5);
  assert.equal(normInv[R_INDEX], normUp[R_INDEX]);
});

test('computeLoopShapeExtended measures quadrature ellipse area, openness, and axis orientation', () => {
  // Construct a clean sine wave in the QRS window where tauSteps = quarter period -> circle of radius A
  const beat = new Float32Array(BEAT_POINTS);
  const tauSteps = 4; // quarter period = 4 steps -> period = 16 steps
  const A = 1.0;
  for (let k = 0; k < BEAT_POINTS; k++) {
    beat[k] = A * Math.sin((2 * Math.PI * k) / (tauSteps * 4));
  }
  const shape = computeLoopShapeExtended(beat, tauSteps);
  assert.ok(shape.area > 2.0, `expected substantial loop area, got ${shape.area}`);
  assert.ok(shape.openness > 0.85 && shape.openness <= 1.01, `circle openness=${shape.openness}`);
  assert.ok(shape.p2pMv > 1.8 && shape.p2pMv <= 2.01, `p2p=${shape.p2pMv}`);

  // Linear ramp -> degenerate slit along diagonal (openness near 0, axis ~ +45 deg)
  const ramp = new Float32Array(BEAT_POINTS);
  for (let k = 0; k < BEAT_POINTS; k++) ramp[k] = (k - R_INDEX) * 0.05;
  const slit = computeLoopShapeExtended(ramp, 4);
  assert.ok(slit.openness < 0.05, `slit openness=${slit.openness}`);
  assert.ok(Math.abs(slit.axisAngleDeg - 45) < 2, `slit axis=${slit.axisAngleDeg}`);
});

test('computeAxisSpreadDeg handles +/-90 degree axial wraparound without discontinuity', () => {
  const wrapped = [88, -88, 89, -89, 87, -87];
  const spread = computeAxisSpreadDeg(wrapped);
  assert.notEqual(spread, null);
  assert.ok((spread as number) < 4, `wrapped axial spread should be small, got ${spread}`);

  const wide = [-60, -20, 15, 50, 80];
  const wideSpread = computeAxisSpreadDeg(wide);
  assert.notEqual(wideSpread, null);
  assert.ok((wideSpread as number) > 25, `wide spread expected >25, got ${wideSpread}`);
});

test('stepLoopPlayhead advances monotonically at 60 fps and never extrapolates past latestSampleT', () => {
  let state = createLoopPlayheadState();
  const t0 = 50_000;
  // Simulate bursty Polar H10 BLE arrivals every ~560 ms
  state = recordLoopPacketArrival(state, t0 + 560, 1000);
  state = recordLoopPacketArrival(state, t0 + 1120, 1560);
  state = recordLoopPacketArrival(state, t0 + 1680, 2120);

  let latestT = t0 + 1680;
  let prevPlayhead = -Infinity;
  // Run 90 frames @ 60 fps (~1.5 s) while packets pause — must never exceed latestT
  for (let f = 0; f < 90; f++) {
    state = stepLoopPlayhead(state, latestT, t0, 1 / 60, false);
    assert.ok(state.playheadT >= prevPlayhead, `playhead moved backward: ${state.playheadT} < ${prevPlayhead}`);
    assert.ok(state.playheadT <= latestT, `playhead extrapolated beyond latestT: ${state.playheadT} > ${latestT}`);
    prevPlayhead = state.playheadT;
  }

  // Frozen playhead holds completely stationary
  const frozenAt = state.playheadT;
  const afterFreeze = stepLoopPlayhead(state, latestT + 1000, t0, 1 / 60, true);
  assert.equal(afterFreeze.playheadT, frozenAt);
});

test('extractSweepTrajectory returns sub-sample [V(t), V(t - tau)] coordinates', () => {
  const n = 300;
  const tArr: number[] = [];
  const anaArr: number[] = [];
  for (let k = 0; k < n; k++) {
    const t = 10_000 + k * 10; // 100 Hz
    tArr.push(t);
    anaArr.push(Math.sin((2 * Math.PI * (t - 10_000)) / 400));
  }
  const traj = extractSweepTrajectory(tArr, anaArr, 12_500, 1000, 100, 10);
  assert.ok(traj.count >= 90, `count=${traj.count}`);
  assert.ok(traj.maxAbs > 0.9 && traj.maxAbs <= 1.01, `maxAbs=${traj.maxAbs}`);
  // At end point t = 12500 -> sin(2500/400 * 2pi) = sin(6.25 * 2pi) = +1; lag t - 100 = 12400 -> sin(6 * 2pi) = 0
  const lastX = traj.xs[traj.count - 1];
  const lastY = traj.ys[traj.count - 1];
  assert.ok(Math.abs(lastX - 1) < 0.05, `lastX=${lastX}`);
  assert.ok(Math.abs(lastY) < 0.05, `lastY=${lastY}`);
});

test('AdaptiveLoopTracker extracts beats cleanly, avoids fake 100% on beat #1, and resets on empty buffer', () => {
  const tracker = new AdaptiveLoopTracker(30);
  const stream = synthEcgStream(12, { fs: 130, hrBpm: 60, polarity: -1 }); // test inverted strap too

  // Feed stream incrementally in realistic chunks
  let wall = 10_000;
  let sawFirstBeatWithoutTemplate = false;
  for (let end = 130; end <= stream.length; end += 65) {
    wall += 500;
    const slice = stream.slice(0, end);
    tracker.ingestSamples(slice, wall, true);
    const added = tracker.extractNewBeats(null, 4, wall);
    if (tracker.beats.length === 1 && added.length === 1) {
      sawFirstBeatWithoutTemplate = true;
      assert.equal(tracker.beats[0].hasRef, false);
      const s1 = summarizeLoopStats(tracker.beats, 4);
      assert.equal(s1.consistency, null, 'beat #1 without template must not report fake 100% consistency');
    }
  }

  assert.ok(sawFirstBeatWithoutTemplate || tracker.beats.length >= 2);
  assert.ok(tracker.beats.length >= 6, `expected >= 6 beats from 12 s ECG, got ${tracker.beats.length}`);

  // Polarity should be normalized positive even though input stream had polarity = -1
  for (const b of tracker.beats) {
    assert.ok(b.pts[R_INDEX] > 0.5, `expected positive normalized R peak, got ${b.pts[R_INDEX]}`);
  }

  const stats = summarizeLoopStats(tracker.beats, 4);
  assert.notEqual(stats.consistency, null);
  assert.ok((stats.consistency as number) > 95, `clean synthetic consistency=${stats.consistency}`);
  assert.notEqual(stats.hr, null);
  assert.ok(Math.abs((stats.hr as number) - 60) < 3, `estimated HR=${stats.hr}`);
  assert.equal(stats.oddCount, 0);

  // Rescore against a saved template updates beat #0 to hasRef = true immediately
  const tpl = tracker.rollingReference();
  assert.notEqual(tpl, null);
  tracker.rescoreBeats(tpl, 4);
  assert.equal(tracker.beats[0].hasRef, true);

  // Empty buffer reset clears beats, samples, and freshness immediately
  const clearRes = tracker.ingestSamples([], wall + 500, true);
  assert.equal(clearRes.cleared, true);
  assert.equal(tracker.beats.length, 0);
  assert.equal(tracker.sampleCount, 0);
  assert.equal(tracker.lastArrivalWallMs, 0);
});

test('the yardstick is the shape most beats have, whatever came first', () => {
  const beat = (width: number, height = 1) =>
    Float32Array.from({ length: BEAT_POINTS }, (_, k) => {
      const ms = (k - R_INDEX) * GRID_STEP_MS;
      return height * (Math.exp(-0.5 * (ms / width) ** 2) - 0.3 * Math.exp(-0.5 * ((ms - 3 * width) / width) ** 2));
    });
  const top = (b: Float32Array | null) => Math.max(...b!);
  // A wide first beat stays the odd one out
  assert.ok(Math.abs(top(commonBeat([beat(30, 2), beat(10), beat(10.4), beat(9.8)])) - 1) < 0.05);
  // An extra beat after every normal one: the heart's own is the one with the steep QRS
  const pairs = [beat(10), beat(30, 2), beat(10), beat(30, 2)];
  assert.ok(Math.abs(top(commonBeat(pairs)) - 1) < 0.05);
  assert.ok(Math.abs(top(commonBeat(pairs.slice(0, 3).concat(beat(10)))) - 1) < 0.05);
  assert.equal(commonBeat([]), null);
});

test('AdaptiveLoopTracker ghost-tail guard ignores leftover tail samples after source reset', () => {
  const tracker = new AdaptiveLoopTracker(30);
  const stream = synthEcgStream(6, { fs: 130, hrBpm: 60 });
  tracker.ingestSamples(stream, 20_000, true);
  assert.ok(tracker.sampleCount > 100);

  // Reset while holding the leftover tail reference
  const oldTail = stream[stream.length - 1];
  tracker.reset(130, oldTail);
  assert.equal(tracker.sampleCount, 0);

  // Passing the same unchanged buffer must NOT re-ingest stale data
  const ignored = tracker.ingestSamples(stream, 20_500, true);
  assert.equal(ignored.hasNewSamples, false);
  assert.equal(tracker.sampleCount, 0);

  // Once a genuinely new sample object arrives, ingestion resumes normally
  const freshStream = [...stream, { i: oldTail.i + 7.7, v: 0.05 }];
  const accepted = tracker.ingestSamples(freshStream, 21_000, true);
  assert.equal(accepted.hasNewSamples, true);
  assert.ok(tracker.sampleCount > 0);
});

test('evaluateLoopTelemetryStatus enforces strict provenance, SQI gate, and real-hardware-only persistence', () => {
  const baseGood = {
    sampleCount: 1300,
    streamSpanSec: 10,
    beatCount: 10,
    cleanBeatCount: LOOP_TEMPLATE_MIN_BEATS + 2,
    hasTemplate: false,
    lastArrivalWallMs: 50_000,
    wallNowMs: 50_200,
    ecgQuality: { level: 'GOOD' as const, issue: null, noiseMv: 0.01, fsMeasured: 130, dropouts: 0 },
    recentOddRate: 0
  };

  // 1. Live Polar H10 PMD clean -> MEASURED + canPersistTemplate = true
  const livePmd = evaluateLoopTelemetryStatus({
    ...baseGood,
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true,
    diagnosticsSource: 'POLAR_H10_PMD'
  });
  assert.equal(livePmd.sourceMode, 'POLAR_PMD');
  assert.equal(livePmd.primaryProvenance, 'MEASURED');
  assert.equal(livePmd.proxyProvenance, 'MODEL');
  assert.equal(livePmd.canPersistTemplate, true);
  assert.equal(livePmd.sqiGated, false);

  // 2. Simulator -> NEVER MEASURED, NEVER persists to localStorage, allows in-memory Demo Ref
  const sim = evaluateLoopTelemetryStatus({
    ...baseGood,
    isConnected: false,
    isSimulating: true,
    pmdEcgActive: true,
    diagnosticsSource: 'SIMULATOR'
  });
  assert.equal(sim.sourceMode, 'SIMULATOR');
  assert.equal(sim.primaryProvenance, 'MODEL');
  assert.equal(sim.canPersistTemplate, false);
  assert.equal(sim.canSetDemoRef, true);

  // 3. Disconnected -> NEVER MEASURED, NEVER persists
  const disc = evaluateLoopTelemetryStatus({
    ...baseGood,
    isConnected: false,
    isSimulating: false,
    pmdEcgActive: false,
    diagnosticsSource: 'IDLE'
  });
  assert.equal(disc.sourceMode, 'STANDBY');
  assert.equal(disc.primaryProvenance, 'MODEL');
  assert.equal(disc.canPersistTemplate, false);

  // 4. BLE HRM-only strap (connected without PMD raw ECG)
  const hrmOnly = evaluateLoopTelemetryStatus({
    ...baseGood,
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: false,
    diagnosticsSource: 'BLE_HRM'
  });
  assert.equal(hrmOnly.sourceMode, 'BLE_HRM');
  assert.equal(hrmOnly.primaryProvenance, 'MODEL');
  assert.equal(hrmOnly.canPersistTemplate, false);

  // 5. SQI gate on epochRejected or artifactRate > 20% blocks template persistence
  const gatedEpoch = evaluateLoopTelemetryStatus({
    ...baseGood,
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true,
    diagnosticsSource: 'POLAR_H10_PMD',
    epochRejected: true
  });
  assert.equal(gatedEpoch.sqiGated, true);
  assert.equal(gatedEpoch.sqiGateKind, 'EPOCH_REJECTED');
  assert.equal(gatedEpoch.canPersistTemplate, false);

  const gatedArtifact = evaluateLoopTelemetryStatus({
    ...baseGood,
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true,
    diagnosticsSource: 'POLAR_H10_PMD',
    artifactRate: 0.25
  });
  assert.equal(gatedArtifact.sqiGated, true);
  assert.equal(gatedArtifact.sqiGateKind, 'HIGH_ARTIFACT');
  assert.equal(gatedArtifact.canPersistTemplate, false);

  // 6. Stale stream (> LOOP_STALE_MS) pauses persistence and drops MEASURED claim
  const stale = evaluateLoopTelemetryStatus({
    ...baseGood,
    wallNowMs: baseGood.lastArrivalWallMs + LOOP_STALE_MS + 500,
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true,
    diagnosticsSource: 'POLAR_H10_PMD'
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.isFresh, false);
  assert.equal(stale.canPersistTemplate, false);
  assert.equal(stale.primaryProvenance, 'MODEL');

  // 7. Initial warmup reports WARMING_UP rather than false POOR alarm
  const warmup = evaluateLoopTelemetryStatus({
    ...baseGood,
    streamSpanSec: 2.0,
    beatCount: LOOP_WARMUP_MIN_BEATS - 2,
    cleanBeatCount: 1,
    ecgQuality: { level: 'POOR', issue: 'No beats detected', noiseMv: 0.01, fsMeasured: 130, dropouts: 0 },
    isConnected: true,
    isSimulating: false,
    pmdEcgActive: true,
    diagnosticsSource: 'POLAR_H10_PMD'
  });
  assert.equal(warmup.isWarmingUp, true);
  assert.equal(warmup.effectiveQuality, 'WARMING_UP');
  assert.equal(warmup.sqiGated, false);
});

test('buildLoopCsvExport stamps simulated vs hardware provenance accurately', () => {
  const tracker = new AdaptiveLoopTracker(30);
  const stream = synthEcgStream(8, { fs: 130, hrBpm: 60 });
  tracker.ingestSamples(stream, 10_000, true);
  tracker.extractNewBeats(null, 4, 10_000);
  assert.ok(tracker.beats.length >= 3);

  const simCsv = buildLoopCsvExport(tracker.beats, 4, {
    sourceLabel: 'Simulator · 130 Hz (Synthetic)',
    isSimulating: true,
    fs: 130,
    tauMs: 4 * GRID_STEP_MS
  });
  assert.ok(simCsv.includes('SIMULATED SYNTHETIC ECG (NOT LIVE HARDWARE)'));
  assert.ok(simCsv.includes('beat_index,r_peak_epoch_ms,rr_ms'));

  const liveCsv = buildLoopCsvExport(tracker.beats, 4, {
    sourceLabel: 'Polar H10 PMD · 130 Hz',
    isSimulating: false,
    fs: 130,
    tauMs: 4 * GRID_STEP_MS
  });
  assert.ok(liveCsv.includes('LIVE POLAR H10 PMD ECG MEASUREMENT'));
});
