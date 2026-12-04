import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARTERIAL_PATH_M,
  BASELINE_WARMUP_BEATS,
  CAL_SETTLE_SEC,
  CAL_STALE_MS,
  MIN_PPG_SQI,
  computePpgMorphologySummary,
  computePttTrendStats,
  computePulseWaveVelocity,
  computeTrendBounds,
  countNewPttBeats,
  detectPpgBeatMarks,
  evaluateVascularGate,
  formatVascularCsv,
  isCuffAnchorInputValid,
  isCuffAnchorValid,
  resolveLinkedPacerInfo,
  type CuffAnchor,
  type VascularReading
} from '../services/vascularDsp.ts';
import type { DockedBreathSnapshot } from '../services/breathSessionBridge.ts';

/**
 * Generates a realistic optical PPG pulse wave with systolic peak and
 * post-systolic dicrotic notch at `hrBpm` over `durationMs`.
 */
function synthPpgWave(
  durationMs: number,
  sampleStepMs = 16,
  rrMs = 900,
  patMs = 210
): { t: number[]; v: number[]; rPeaks: number[] } {
  const t: number[] = [];
  const v: number[] = [];
  const rPeaks: number[] = [];

  for (let r = 200; r < durationMs; r += rrMs) {
    rPeaks.push(r);
  }

  for (let ms = 0; ms <= durationMs; ms += sampleStepMs) {
    let val = 100;
    for (let k = 0; k < rPeaks.length; k++) {
      const dt = ms - (rPeaks[k] + patMs);
      if (dt < -120 || dt > 680) continue;
      // Systolic crest centered ~90 ms after foot + diastolic reflected wave ~235 ms after foot
      // producing a physiologically positioned dicrotic notch ~100-130 ms post-peak (~30% pulse height)
      const systolic = 55 * Math.exp(-Math.pow((dt - 90) / 56, 2));
      const reflected = 26 * Math.exp(-Math.pow((dt - 235) / 52, 2));
      val += systolic + reflected;
    }
    t.push(ms);
    v.push(val);
  }

  return { t, v, rPeaks };
}

test('detectPpgBeatMarks locates intersecting-tangent foot, systolic peak, and dicrotic notch cleanly', () => {
  const { t, v, rPeaks } = synthPpgWave(4500, 16, 900, 210);
  const marks = detectPpgBeatMarks(t, v);
  assert.ok(marks.length >= 3, `Expected >=3 beats, got ${marks.length}`);

  const middle = marks[1];
  assert.ok(middle.foot !== null, 'Expected intersecting-tangent foot');
  assert.ok(middle.notch !== null, 'Expected dicrotic notch on downslope');
  assert.ok(middle.foot.t < middle.peak.t, 'Foot must precede systolic peak');
  assert.ok(
    middle.notch.t - middle.peak.t >= 60 && middle.notch.t - middle.peak.t <= 350,
    `Notch delay out of physiological range: ${middle.notch.t - middle.peak.t}`
  );
  assert.ok(
    middle.riseTimeMs !== null && middle.riseTimeMs > 30 && middle.riseTimeMs < 240,
    `Unexpected riseTimeMs=${middle.riseTimeMs}`
  );

  const summary = computePpgMorphologySummary(marks, rPeaks, 0, 4500);
  assert.ok(summary.latestPatBracket !== null, 'Expected R-peak -> foot PAT bracket');
  assert.ok(
    summary.latestPatBracket.ms > 120 && summary.latestPatBracket.ms < 300,
    `Unexpected PAT bracket ms=${summary.latestPatBracket.ms}`
  );
  assert.ok(summary.medianRiseTimeMs !== null);
  assert.ok(summary.medianNotchDelayMs !== null);
});

test('detectPpgBeatMarks rejects flat lines, NaN corruption, and short windows without throwing', () => {
  const flatT = Array.from({ length: 60 }, (_, i) => i * 20);
  const flatV = Array.from({ length: 60 }, () => 128);
  assert.deepEqual(detectPpgBeatMarks(flatT, flatV), []);

  const nanT = [0, 20, NaN, 40, 40, 60];
  const nanV = [100, NaN, 120, 110, 115, 105];
  assert.deepEqual(detectPpgBeatMarks(nanT, nanV), []);
});

test('strict uncalibrated vs calibrated provenance: NEVER fabricates mmHg when uncalibrated or expired', () => {
  const now = 1_700_000_000_000;
  const freshAnchor: CuffAnchor = { sys: 120, dia: 78, ptt: 215, ts: now - 30 * 60 * 1000 };
  const expiredAnchor: CuffAnchor = { sys: 120, dia: 78, ptt: 215, ts: now - CAL_STALE_MS - 60_000 };

  // Uncalibrated live hardware: NEVER shows mmHg even if non-zero estSys/estDia leaked
  const uncal = evaluateVascularGate({
    patMs: 260,
    pttMs: 210,
    sqi: 84,
    beatCount: 16,
    cameraState: 'MEASURING',
    thermalState: 'NORMAL',
    calibrationStatus: 'UNCALIBRATED',
    estSys: 118,
    estDia: 76,
    anchor: null,
    nowMs: now,
    isCameraActive: true,
    isConnected: true,
    isSimulating: false,
    isPpgFresh: true,
    isBeatStreamFresh: true
  });
  assert.equal(uncal.isCalibrated, false);
  assert.equal(uncal.canShowMmHg, false);
  assert.equal(uncal.stage, 'TRACKING');
  assert.equal(uncal.directProvenance, 'MEASURED');
  assert.equal(uncal.pwvProvenance, 'MODEL');
  assert.equal(uncal.bpProvenance, 'MODEL');

  // Expired (>4 h) anchor: blocks mmHg immediately
  const expired = evaluateVascularGate({
    patMs: 260,
    pttMs: 210,
    sqi: 84,
    beatCount: 16,
    cameraState: 'MEASURING',
    thermalState: 'NORMAL',
    calibrationStatus: 'CALIBRATED',
    estSys: 121,
    estDia: 79,
    anchor: expiredAnchor,
    nowMs: now,
    isCameraActive: true,
    isConnected: true,
    isSimulating: false,
    isPpgFresh: true,
    isBeatStreamFresh: true
  });
  assert.equal(expired.anchorExpired, true);
  assert.equal(expired.isCalibrated, false);
  assert.equal(expired.canShowMmHg, false);

  // Valid same-session cuff anchor: enables cuff-anchored BP MODEL (never MEASURED)
  const cal = evaluateVascularGate({
    patMs: 260,
    pttMs: 210,
    sqi: 84,
    beatCount: 16,
    cameraState: 'MEASURING',
    thermalState: 'NORMAL',
    calibrationStatus: 'CALIBRATED',
    estSys: 122,
    estDia: 79,
    anchor: freshAnchor,
    nowMs: now,
    isCameraActive: true,
    isConnected: true,
    isSimulating: false,
    isPpgFresh: true,
    isBeatStreamFresh: true
  });
  assert.equal(cal.isCalibrated, true);
  assert.equal(cal.canShowMmHg, true);
  assert.equal(cal.bpProvenance, 'MODEL');
});

test('real-hardware-only persistence & SQI/freshness/warmup gating block corrupt or simulated saves', () => {
  const now = 1_700_000_000_000;
  const baseInput = {
    patMs: 255,
    pttMs: 205,
    sqi: 82,
    beatCount: 12,
    cameraState: 'MEASURING' as const,
    thermalState: 'NORMAL' as const,
    calibrationStatus: 'UNCALIBRATED' as const,
    estSys: 0,
    estDia: 0,
    anchor: null,
    nowMs: now,
    isCameraActive: true,
    isConnected: true,
    isSimulating: false,
    isPpgFresh: true,
    isBeatStreamFresh: true,
    goodSignalSec: CAL_SETTLE_SEC,
    calSys: 120,
    calDia: 80
  };

  // Real connected hardware + clean fresh camera -> allowed to persist and labeled MEASURED
  const hw = evaluateVascularGate(baseInput);
  assert.equal(hw.canPersistHardware, true);
  assert.equal(hw.canLockCuff, true);
  assert.equal(hw.directProvenance, 'MEASURED');

  // Simulator -> NEVER persists to hardware storage and NEVER claims MEASURED provenance
  const sim = evaluateVascularGate({ ...baseInput, isSimulating: true });
  assert.equal(sim.isRealHardware, false);
  assert.equal(sim.canPersistHardware, false);
  assert.equal(sim.directProvenance, 'MODEL');

  // Disconnected strap -> NEVER persists and NEVER claims MEASURED
  const disc = evaluateVascularGate({ ...baseInput, isConnected: false });
  assert.equal(disc.isRealHardware, false);
  assert.equal(disc.canPersistHardware, false);
  assert.equal(disc.directProvenance, 'MODEL');

  // epochRejected or artifactRate > 0.20 -> blocks SQI gate, cuff lock, and persistence
  const rejected = evaluateVascularGate({ ...baseInput, epochRejected: true });
  assert.equal(rejected.signalNoisy, true);
  assert.equal(rejected.signalOk, false);
  assert.equal(rejected.canLockCuff, false);
  assert.equal(rejected.canPersistHardware, false);
  assert.equal(rejected.stage, 'NOISY');

  const highArtifacts = evaluateVascularGate({ ...baseInput, artifactRate: 0.25 });
  assert.equal(highArtifacts.signalNoisy, true);
  assert.equal(highArtifacts.canPersistHardware, false);
  assert.equal(highArtifacts.stage, 'NOISY');

  // Low PPG SQI (< 50%) -> gated
  const lowSqi = evaluateVascularGate({ ...baseInput, sqi: MIN_PPG_SQI - 5 });
  assert.equal(lowSqi.sqiLow, true);
  assert.equal(lowSqi.signalOk, false);
  assert.equal(lowSqi.canPersistHardware, false);

  // Stale stream -> pauses readouts and persistence
  const stale = evaluateVascularGate({
    ...baseInput,
    isPpgFresh: false,
    isBeatStreamFresh: false
  });
  assert.equal(stale.stage, 'STALE');
  assert.equal(stale.signalOk, false);
  assert.equal(stale.canPersistHardware, false);

  // Warmup (< 8 beats) -> baselineReady is false (prevents misleading +0.0 ms)
  const warmup = evaluateVascularGate({
    ...baseInput,
    beatCount: BASELINE_WARMUP_BEATS - 3
  });
  assert.equal(warmup.stage, 'WARMUP');
  assert.equal(warmup.signalOk, true);
  assert.equal(warmup.baselineReady, false);
  assert.equal(warmup.warmupBeats, BASELINE_WARMUP_BEATS - 3);

  // Torch thermal cooldown -> blocks readouts and persistence
  const cooling = evaluateVascularGate({
    ...baseInput,
    thermalState: 'COOLING',
    cameraState: 'COOLDOWN'
  });
  assert.equal(cooling.stage, 'COOLING');
  assert.equal(cooling.signalOk, false);
  assert.equal(cooling.canPersistHardware, false);
});

test('PWV, cuff anchor validation, trend stats, and beat shift counter handle boundary cases', () => {
  // PWV sanity: 0.9 m / 0.18 s = 5.0 m/s; rejects non-physiological inputs
  assert.ok(Math.abs(computePulseWaveVelocity(180, ARTERIAL_PATH_M) - 5.0) < 1e-9);
  assert.equal(computePulseWaveVelocity(0), 0);
  assert.equal(computePulseWaveVelocity(15), 0);
  assert.equal(computePulseWaveVelocity(900), 0);

  // Cuff anchor bounds validation
  assert.equal(isCuffAnchorInputValid(120, 80, 210), true);
  assert.equal(isCuffAnchorInputValid(80, 120, 210), false); // sys must exceed dia
  assert.equal(isCuffAnchorInputValid(120, 80, 20), false); // non-physiological PTT
  assert.equal(
    isCuffAnchorValid({ sys: 120, dia: 80, ptt: 210, ts: 1000 }, 1000 + CAL_STALE_MS),
    true
  );
  assert.equal(
    isCuffAnchorValid({ sys: 120, dia: 80, ptt: 210, ts: 1000 }, 1000 + CAL_STALE_MS + 1),
    false
  );

  // Trend stats & upward vasodilation slope
  const risingBeats = Array.from({ length: 16 }, (_, i) => 190 + i * 2);
  const stats = computePttTrendStats(risingBeats);
  assert.equal(stats.count, 16);
  assert.ok(stats.baselineSeedMs !== null && Math.abs(stats.baselineSeedMs - 197) < 1e-6);
  assert.ok(Math.abs(stats.slopeMsPer10Beats - 20) < 1e-6);

  const bounds = computeTrendBounds(risingBeats, [205]);
  assert.ok(bounds.lo < 190 && bounds.hi > 220);

  // Beat counter: identical ref, growing, fixed-cap sliding 60-beat window, and empty reset
  const base = [200, 202, 204, 206, 208];
  assert.equal(countNewPttBeats(base, base), 0);
  assert.equal(countNewPttBeats(base, [...base, 210, 212]), 2);
  const cap60 = Array.from({ length: 60 }, (_, i) => 180 + (i % 19) * 1.5 + Math.floor(i / 19));
  const slid = [...cap60.slice(3), 231, 232, 233];
  assert.equal(countNewPttBeats(cap60, slid), 3);
  assert.equal(countNewPttBeats(cap60, []), 0);
});

test('resolveLinkedPacerInfo binds unified Breath Pacer from bridge or props without duplicating timers', () => {
  assert.equal(resolveLinkedPacerInfo({ bridgeSnap: null, isPacerRunning: false }), null);

  const bridgeSnap: DockedBreathSnapshot = {
    mode: 'STANDARD',
    modeLabel: 'Resonance',
    isRunning: true,
    phaseLabel: 'Exhale',
    orbScale: 0.64,
    progress: 0.5,
    timeText: '2.9s',
    metaText: '6.0/m',
    rateBpm: 6.0,
    accentHex: '#2dd4bf',
    sessionRemainingSec: 180,
    fadeFactor: 1,
    onToggleRun: null
  };
  const fromBridge = resolveLinkedPacerInfo({ bridgeSnap, isPacerRunning: false });
  assert.ok(fromBridge);
  assert.equal(fromBridge.source, 'BRIDGE');
  assert.equal(fromBridge.isExhale, true);
  assert.equal(fromBridge.rateBpm, 6.0);

  const fromProps = resolveLinkedPacerInfo({
    bridgeSnap: null,
    isPacerRunning: true,
    pacerState: { phase: 'Inhale', progress: 0.4, timeLeft: 2.5, totalProgress: 0.16 },
    breathConfig: { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 }
  });
  assert.ok(fromProps);
  assert.equal(fromProps.source, 'PROPS');
  assert.equal(fromProps.isExhale, false);
  assert.ok(Math.abs(fromProps.rateBpm - 6.0) < 1e-6);
});

test('formatVascularCsv leaves mmHg columns strictly empty for uncalibrated readings', () => {
  const rows: VascularReading[] = [
    {
      ts: 1_700_000_000_000,
      pat: 252,
      ptt: 204,
      pwv: 4.4,
      sys: 0,
      dia: 0,
      sqi: 88,
      calibrated: false,
      pepMeasured: false,
      source: 'HARDWARE'
    },
    {
      ts: 1_700_000_060_000,
      pat: 248,
      ptt: 198,
      pwv: 4.5,
      sys: 121,
      dia: 79,
      sqi: 91,
      calibrated: true,
      pepMeasured: true,
      source: 'HARDWARE'
    }
  ];

  const csv = formatVascularCsv(rows);
  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  const uncalCols = lines[1].split(',');
  assert.equal(uncalCols[5], 'UNCALIBRATED');
  assert.equal(uncalCols[6], '', 'Uncalibrated systolic must be empty string, never 0');
  assert.equal(uncalCols[7], '', 'Uncalibrated diastolic must be empty string, never 0');
  assert.equal(uncalCols[8], 'PAT_PROXY');

  const calCols = lines[2].split(',');
  assert.equal(calCols[5], 'CALIBRATED');
  assert.equal(calCols[6], '121');
  assert.equal(calCols[7], '79');
  assert.equal(calCols[8], 'SCG_MEASURED');
});
