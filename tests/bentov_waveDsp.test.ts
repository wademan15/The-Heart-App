import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BENTOV_PHASE_GRID_POINTS,
  EMPTY_BENTOV_RECORDS,
  INITIAL_BENTOV_LOCK_STATE,
  buildProtocolSummary,
  canPersistBentovData,
  computeAccWindowStats,
  computeBinauralTargetHz,
  computeProtocolGainRatio,
  detectStandingWaveRestPoints,
  evaluateBentovSqiGate,
  extractPhaseLockedWindow,
  mergeBentovRecords,
  sanitizeBentovRecords,
  stepBentovLockHysteresis,
  type BentovAccPoint
} from '../services/bentov_waveDsp.ts';

function synthStandingWave(freqHz: number, durationMs: number, fs = 100, amp = 8): {
  trace: number[];
  times: number[];
} {
  const n = Math.round((durationMs / 1000) * fs);
  const trace = new Array<number>(n);
  const times = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const tMs = (i / fs) * 1000;
    times[i] = tMs;
    trace[i] = amp * Math.sin(2 * Math.PI * freqHz * (tMs / 1000) + 0.7);
  }
  return { trace, times };
}

function synthAccBuffer(durationSec: number, fs = 200, motionAmpG = 0.01): BentovAccPoint[] {
  const n = Math.round(durationSec * fs);
  const out = new Array<BentovAccPoint>(n);
  for (let i = 0; i < n; i++) {
    const tSec = i / fs;
    out[i] = {
      t: tSec * 1000,
      x: Math.sin(2 * Math.PI * 0.2 * tSec) * motionAmpG,
      y: 0.98 + Math.sin(2 * Math.PI * 7.1 * tSec) * 0.008 + Math.cos(2 * Math.PI * 1.1 * tSec) * motionAmpG,
      z: Math.sin(2 * Math.PI * 7.1 * tSec) * 0.005 + Math.sin(2 * Math.PI * 1.7 * tSec) * motionAmpG
    };
  }
  return out;
}

test('extractPhaseLockedWindow anchors cleanly to a rising zero-crossing over 4 cycles', () => {
  const { trace, times } = synthStandingWave(7.1, 1500, 120, 10);
  const target = new Float32Array(BENTOV_PHASE_GRID_POINTS);
  const res = extractPhaseLockedWindow(trace, times, 7.1, target);

  assert.equal(res.locked, true);
  assert.ok(Math.abs(target[0]) < 0.35, `expected start near zero-crossing, got ${target[0]}`);
  assert.ok(target[3] > target[0], 'expected positive rising slope after zero-crossing');
  assert.ok(res.peakAbs > 9.0 && res.peakAbs <= 10.1, `peakAbs=${res.peakAbs}`);

  const restPoints = detectStandingWaveRestPoints(target, res.peakAbs * 0.24, 5);
  assert.ok(restPoints.length >= 6 && restPoints.length <= 9, `restPoints=${restPoints.length}`);
});

test('extractPhaseLockedWindow rejects empty, short, or malformed inputs without throwing', () => {
  const out = new Float32Array(BENTOV_PHASE_GRID_POINTS);
  assert.equal(extractPhaseLockedWindow([], [], 7.0, out).locked, false);
  assert.equal(extractPhaseLockedWindow([1, 2, 3], [0, 10, 20], 7.0, out).locked, false);
  assert.equal(
    extractPhaseLockedWindow(new Array(20).fill(NaN), Array.from({ length: 20 }, (_, i) => i * 10), 7.0, out).locked,
    false
  );
});

test('computeAccWindowStats tracks 4.0s warmup readiness and detects gross motion artifacts', () => {
  const empty = computeAccWindowStats([]);
  assert.equal(empty.isWarmedUp, false);
  assert.equal(empty.warmupPct, 0);

  const partial = computeAccWindowStats(synthAccBuffer(2.0, 200, 0.01), 4.0);
  assert.equal(partial.isWarmedUp, false);
  assert.ok(partial.warmupPct >= 45 && partial.warmupPct <= 55, `warmupPct=${partial.warmupPct}`);
  assert.equal(partial.excessiveMotion, false);

  const ready = computeAccWindowStats(synthAccBuffer(4.2, 200, 0.02), 4.0);
  assert.equal(ready.isWarmedUp, true);
  assert.equal(ready.warmupPct, 100);
  assert.equal(ready.excessiveMotion, false);

  const walking = computeAccWindowStats(synthAccBuffer(4.2, 200, 0.55), 4.0);
  assert.equal(walking.isWarmedUp, true);
  assert.equal(walking.excessiveMotion, true);
  assert.ok(walking.dynamicRmsG > 0.45, `dynamicRmsG=${walking.dynamicRmsG}`);
});

test('evaluateBentovSqiGate gates epoch rejection, >20% beat artifacts, and excessive thoracic motion', () => {
  assert.deepEqual(
    evaluateBentovSqiGate({ epochRejected: false, artifactRate: 0.12, excessiveMotion: false }),
    { gated: false, reason: 'NONE', artifactPct: 12 }
  );
  assert.deepEqual(
    evaluateBentovSqiGate({ epochRejected: false, artifactRate: 0.20, excessiveMotion: false }),
    { gated: false, reason: 'NONE', artifactPct: 20 }
  );
  assert.deepEqual(
    evaluateBentovSqiGate({ epochRejected: false, artifactRate: 0.25, excessiveMotion: false }),
    { gated: true, reason: 'HIGH_ARTIFACT', artifactPct: 25 }
  );
  assert.deepEqual(
    evaluateBentovSqiGate({ epochRejected: true, artifactRate: 0.05, excessiveMotion: false }),
    { gated: true, reason: 'EPOCH_REJECTED', artifactPct: 5 }
  );
  assert.deepEqual(
    evaluateBentovSqiGate({ epochRejected: false, artifactRate: 0.02, excessiveMotion: true }),
    { gated: true, reason: 'EXCESSIVE_MOTION', artifactPct: 2 }
  );
});

test('stepBentovLockHysteresis requires confirmation ticks, holds hysteresis band, and unlocks on SQI gate', () => {
  let st = INITIAL_BENTOV_LOCK_STATE;
  const goodFrame = {
    hasFreshData: true,
    isWarmedUp: true,
    sqiGated: false,
    peakFreqHz: 7.12,
    spectralPurity: 56,
    bandAmplitudeMg: 3.2
  };

  // First good tick pends lock
  st = stepBentovLockHysteresis(st, goodFrame);
  assert.equal(st.locked, false);
  assert.equal(st.pending, 1);

  // Second consecutive good tick confirms lock
  st = stepBentovLockHysteresis(st, goodFrame);
  assert.equal(st.locked, true);
  assert.equal(st.pending, 0);

  // Dipping to 38% purity stays locked inside hysteresis margin (>= 34%)
  st = stepBentovLockHysteresis(st, { ...goodFrame, spectralPurity: 38 });
  assert.equal(st.locked, true);

  // SQI noise unlocks immediately
  st = stepBentovLockHysteresis(st, { ...goodFrame, sqiGated: true });
  assert.equal(st.locked, false);
  assert.equal(st.pending, 0);
});

test('protocol gain and summary accurately compute amplification and flag noisy protocols', () => {
  assert.equal(computeProtocolGainRatio(2.0, 5.5), 2.75);
  assert.equal(computeProtocolGainRatio(0.02, 4.0), null);
  assert.equal(computeProtocolGainRatio(null, 4.0), null);

  const clean = buildProtocolSummary({
    baselineSamples: [2.0, 2.2, 1.8],
    pauseSamples: [5.4, 5.6, 5.5],
    peakFreqSamples: [7.08, 7.12, 7.10],
    sustainPurityPeak: 68,
    baselineAmpFallback: null,
    pauseAmpFallback: null,
    liveBandAmplitudeMg: 2.0,
    liveFastAmplitudeMg: 5.5,
    livePeakFreqHz: 7.1,
    pauseDurationSec: 15,
    noisySampleCount: 0,
    demoUnsaved: false
  });
  assert.equal(clean.baselineAmp, 2);
  assert.equal(clean.pauseAmp, 5.5);
  assert.equal(clean.gainRatio, 2.75);
  assert.equal(clean.meanPeakFreqHz, 7.1);
  assert.equal(clean.sqiClean, true);
  assert.equal(clean.demoUnsaved, false);

  const noisy = buildProtocolSummary({
    baselineSamples: [2.0, 2.1],
    pauseSamples: [5.0, 5.1],
    peakFreqSamples: [7.1],
    sustainPurityPeak: 60,
    baselineAmpFallback: null,
    pauseAmpFallback: null,
    liveBandAmplitudeMg: 2.0,
    liveFastAmplitudeMg: 5.0,
    livePeakFreqHz: 7.1,
    pauseDurationSec: 15,
    noisySampleCount: 5,
    demoUnsaved: true
  });
  assert.equal(noisy.sqiClean, false);
  assert.equal(noisy.demoUnsaved, true);
});

test('canPersistBentovData and mergeBentovRecords strictly enforce real-hardware-only persistence', () => {
  // Blocked in simulator
  assert.equal(
    canPersistBentovData({
      isConnected: true,
      isSimulating: true,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: false
    }),
    false
  );
  // Blocked when disconnected
  assert.equal(
    canPersistBentovData({
      isConnected: false,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: false
    }),
    false
  );
  // Blocked when SQI gated or warming up
  assert.equal(
    canPersistBentovData({
      isConnected: true,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: true
    }),
    false
  );
  assert.equal(
    canPersistBentovData({
      isConnected: true,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: false,
      sqiGated: false
    }),
    false
  );
  // Permitted only on clean, warmed-up, fresh real hardware
  assert.equal(
    canPersistBentovData({
      isConnected: true,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: false
    }),
    true
  );

  // Blocked merge leaves records untouched
  const blocked = mergeBentovRecords(EMPTY_BENTOV_RECORDS, {
    gainRatio: 3.1,
    sustainPurityPct: 78,
    currentStreakSec: 45,
    lockedTickIncrement: 1,
    allowPersist: false
  });
  assert.equal(blocked.changed, false);
  assert.deepEqual(blocked.records, EMPTY_BENTOV_RECORDS);

  // Permitted merge updates records cleanly
  const allowed = mergeBentovRecords(EMPTY_BENTOV_RECORDS, {
    gainRatio: 2.85,
    sustainPurityPct: 72,
    currentStreakSec: 30,
    lockedTickIncrement: 1,
    allowPersist: true
  });
  assert.equal(allowed.changed, true);
  assert.equal(allowed.newBestGain, true);
  assert.equal(allowed.newBestPurity, true);
  assert.equal(allowed.newBestStreak, true);
  assert.deepEqual(allowed.records, {
    bestGainRatio: 2.85,
    bestSustainPurity: 72,
    longestLockStreakSec: 30,
    totalLockedSec: 1
  });

  // Corrupt storage sanitization
  assert.deepEqual(
    sanitizeBentovRecords({
      bestGainRatio: 999,
      bestSustainPurity: -5,
      longestLockStreakSec: NaN,
      totalLockedSec: 42.9
    }),
    {
      bestGainRatio: 0,
      bestSustainPurity: 0,
      longestLockStreakSec: 0,
      totalLockedSec: 42
    }
  );
});

test('computeBinauralTargetHz clamps bounds and applies smooth EMA retuning', () => {
  const held = computeBinauralTargetHz(7.15, 0, false);
  assert.equal(held, 7.15);

  const clampedHigh = computeBinauralTargetHz(7.0, 14.0, true, 1.0);
  assert.equal(clampedHigh, 8.5);

  const clampedLow = computeBinauralTargetHz(7.0, 2.0, true, 1.0);
  assert.equal(clampedLow, 5.5);

  const smoothed = computeBinauralTargetHz(7.0, 7.5, true, 0.28);
  assert.equal(smoothed, 7.14);
});
