import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOMECH_ACC_STALE_MS,
  BIOMECH_MIN_SESSION_TICKS,
  BIOMECH_SWAY_FS,
  canPersistStillnessSession,
  computePacedBreathSignedLevel,
  computeStillnessHalo,
  computeStillnessSessionScore,
  computeSwaySpectrum,
  describeAccSource,
  detectAccBufferTransition,
  evaluateBiomechanicalQuality,
  medianFinite,
  resolveAccProvenance,
  resolveHardwareConnected,
  sampleTimestampedSeriesAtAge,
  stepEllipseAngle,
  summarizeStillnessLedger,
  wrapEllipseAngleDelta
} from '../services/biomechanicalDsp.ts';
import type { BiomechRawAccSample, StillnessRecordLike } from '../services/biomechanicalDsp.ts';

test('detectAccBufferTransition cleanly resets on empty buffer, mode switch, clock reversal, gap, and staleness', () => {
  const sampleBatch: BiomechRawAccSample[] = [
    { t: 10000, x: 0, y: 1, z: 0 },
    { t: 10100, x: 0, y: 1, z: 0 }
  ];

  assert.equal(
    detectAccBufferTransition({
      buffer: sampleBatch,
      prevLastT: null,
      hadSamples: false,
      lastSampleWallMs: 0,
      nowWallMs: 1000,
      modeChanged: false
    }),
    'NEW_SAMPLES'
  );

  // Empty buffer after receiving samples MUST reset caches
  assert.equal(
    detectAccBufferTransition({
      buffer: [],
      prevLastT: 10100,
      hadSamples: true,
      lastSampleWallMs: 1000,
      nowWallMs: 1200,
      modeChanged: false
    }),
    'EMPTY_RESET'
  );

  // Mode transition (Demo <-> Polar H10) always resets
  assert.equal(
    detectAccBufferTransition({
      buffer: sampleBatch,
      prevLastT: 10100,
      hadSamples: true,
      lastSampleWallMs: 1000,
      nowWallMs: 1200,
      modeChanged: true
    }),
    'MODE_SWITCH'
  );

  // Backwards timestamp reversal (>1 s)
  assert.equal(
    detectAccBufferTransition({
      buffer: [{ t: 5000, x: 0, y: 1, z: 0 }],
      prevLastT: 10100,
      hadSamples: true,
      lastSampleWallMs: 1000,
      nowWallMs: 1200,
      modeChanged: false
    }),
    'BACKWARDS_RESET'
  );

  // Large forward gap (>4 s)
  assert.equal(
    detectAccBufferTransition({
      buffer: [{ t: 16000, x: 0, y: 1, z: 0 }],
      prevLastT: 10100,
      hadSamples: true,
      lastSampleWallMs: 1000,
      nowWallMs: 1200,
      modeChanged: false
    }),
    'GAP_RESET'
  );

  // Stalled feed (same timestamp beyond BIOMECH_ACC_STALE_MS)
  assert.equal(
    detectAccBufferTransition({
      buffer: sampleBatch,
      prevLastT: 10100,
      hadSamples: true,
      lastSampleWallMs: 1000,
      nowWallMs: 1000 + BIOMECH_ACC_STALE_MS + 100,
      modeChanged: false
    }),
    'STALE'
  );
});

test('honest ACC provenance NEVER labels simulated or disconnected streams as Polar H10 MEASURED', () => {
  // Real hardware + active ACC is the ONLY path to MEASURED
  assert.equal(resolveHardwareConnected(true, false), true);
  assert.equal(resolveHardwareConnected(true, true), false);
  assert.equal(resolveHardwareConnected(false, false), false);
  assert.equal(resolveHardwareConnected(undefined, false), false);

  assert.equal(
    resolveAccProvenance({ isConnected: true, isSimulating: false, hasLiveAcc: true, kind: 'POSTURE' }),
    'MEASURED'
  );
  assert.equal(
    resolveAccProvenance({ isConnected: true, isSimulating: false, hasLiveAcc: true, kind: 'BREATH' }),
    'MEASURED'
  );
  assert.equal(
    resolveAccProvenance({ isConnected: true, isSimulating: false, hasLiveAcc: true, kind: 'SWAY' }),
    'MEASURED'
  );

  // Demo / Simulator MUST NEVER be MEASURED
  assert.equal(
    resolveAccProvenance({ isConnected: true, isSimulating: true, hasLiveAcc: true, kind: 'POSTURE' }),
    'MODEL'
  );
  assert.equal(
    resolveAccProvenance({ isConnected: false, isSimulating: true, hasLiveAcc: true, kind: 'BREATH' }),
    'MODEL'
  );

  // Disconnected / unverified hardware MUST NEVER be MEASURED
  assert.equal(
    resolveAccProvenance({ isConnected: false, isSimulating: false, hasLiveAcc: true, kind: 'POSTURE' }),
    'MODEL'
  );
  assert.equal(
    resolveAccProvenance({ isConnected: undefined, isSimulating: false, hasLiveAcc: true, kind: 'TREMOR' }),
    'MODEL'
  );

  // Frontier postural sway hypothesis is always EXPLORATORY
  assert.equal(
    resolveAccProvenance({ isConnected: true, isSimulating: false, hasLiveAcc: true, kind: 'FRONTIER_SWAY' }),
    'EXPLORATORY'
  );

  // Source descriptors must be honest
  const simDesc = describeAccSource({
    isConnected: false,
    isSimulating: true,
    hasLiveAcc: true,
    fsRaw: 50,
    lens: 'CLASSICAL'
  });
  assert.equal(simDesc.isMeasuredHardware, false);
  assert.equal(simDesc.isSimulated, true);
  assert.ok(!simDesc.label.includes('Polar H10'), `simDesc.label=${simDesc.label}`);
  assert.ok(!simDesc.label.includes('Measured'), `simDesc.label=${simDesc.label}`);

  const hwDesc = describeAccSource({
    isConnected: true,
    isSimulating: false,
    hasLiveAcc: true,
    fsRaw: 200,
    lens: 'CLASSICAL'
  });
  assert.equal(hwDesc.isMeasuredHardware, true);
  assert.ok(hwDesc.label.includes('Polar H10'), `hwDesc.label=${hwDesc.label}`);
  assert.ok(hwDesc.label.includes('200 Hz'), `hwDesc.label=${hwDesc.label}`);
});

test('canPersistStillnessSession strictly enforces real-hardware-only persistence', () => {
  // Clean real hardware session -> allowed
  assert.deepEqual(
    canPersistStillnessSession({
      isConnected: true,
      isSimulating: false,
      contaminated: false,
      validTicks: 60,
      rejectedTickFrac: 0.05
    }),
    { allowed: true, reason: 'REAL_HARDWARE' }
  );

  // Simulating -> blocked
  assert.deepEqual(
    canPersistStillnessSession({
      isConnected: true,
      isSimulating: true,
      contaminated: false,
      validTicks: 60,
      rejectedTickFrac: 0
    }),
    { allowed: false, reason: 'SIMULATING' }
  );

  // Disconnected -> blocked
  assert.deepEqual(
    canPersistStillnessSession({
      isConnected: false,
      isSimulating: false,
      contaminated: false,
      validTicks: 60,
      rejectedTickFrac: 0
    }),
    { allowed: false, reason: 'DISCONNECTED' }
  );

  // Unconfirmed hardware (undefined) -> blocked
  assert.deepEqual(
    canPersistStillnessSession({
      isConnected: undefined,
      isSimulating: false,
      contaminated: false,
      validTicks: 60,
      rejectedTickFrac: 0
    }),
    { allowed: false, reason: 'DISCONNECTED' }
  );

  // Session contaminated mid-run by demo/disconnect -> blocked
  assert.deepEqual(
    canPersistStillnessSession({
      isConnected: true,
      isSimulating: false,
      contaminated: true,
      validTicks: 60,
      rejectedTickFrac: 0
    }),
    { allowed: false, reason: 'CONTAMINATED' }
  );

  // Too many SQI-rejected ticks (>25%) -> blocked
  assert.deepEqual(
    canPersistStillnessSession({
      isConnected: true,
      isSimulating: false,
      contaminated: false,
      validTicks: 60,
      rejectedTickFrac: 0.35
    }),
    { allowed: false, reason: 'SQI_REJECTED' }
  );

  // Too short -> blocked
  assert.deepEqual(
    canPersistStillnessSession({
      isConnected: true,
      isSimulating: false,
      contaminated: false,
      validTicks: BIOMECH_MIN_SESSION_TICKS - 1,
      rejectedTickFrac: 0
    }),
    { allowed: false, reason: 'TOO_SHORT' }
  );
});

test('evaluateBiomechanicalQuality handles warmup states, SQI gating (>20% artifacts), and tremor rate gate', () => {
  // Early warmup (<2.2 s, not calibrated): posture must stay in warmup rather than show 0.0 deg
  const warming = evaluateBiomechanicalQuality({
    epochRejected: false,
    artifactRate: 0.02,
    hasData: true,
    isStale: false,
    seconds: 1.4,
    moving: false,
    motionMg: 4,
    fsRaw: 200,
    referenced: false,
    breathRateBpm: null,
    breathConfidence: 0.1,
    swayAreaDeg2: null,
    swayConfidence: 0.1,
    tremorMg: null,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(warming.postureReady, false);
  assert.ok(warming.postureWarmupPct > 50 && warming.postureWarmupPct < 100);
  assert.equal(warming.sqiDegraded, false);
  assert.equal(warming.canScoreSessionTick, false);

  // High artifact rate (>20%) triggers SQI gate and pauses scoring
  const noisy = evaluateBiomechanicalQuality({
    epochRejected: false,
    artifactRate: 0.25,
    hasData: true,
    isStale: false,
    seconds: 35,
    moving: false,
    motionMg: 3,
    fsRaw: 200,
    referenced: true,
    breathRateBpm: 6.0,
    breathConfidence: 0.9,
    swayAreaDeg2: 0.35,
    swayConfidence: 0.9,
    tremorMg: 1.8,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(noisy.sqiDegraded, true);
  assert.equal(noisy.canScoreSessionTick, false);

  // Low ACC sample rate (<30 Hz) marks tremor unsupported
  const lowFs = evaluateBiomechanicalQuality({
    epochRejected: false,
    artifactRate: 0,
    hasData: true,
    isStale: false,
    seconds: 35,
    moving: false,
    motionMg: 3,
    fsRaw: 20,
    referenced: true,
    breathRateBpm: 6.0,
    breathConfidence: 0.9,
    swayAreaDeg2: 0.35,
    swayConfidence: 0.9,
    tremorMg: 2.0,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(lowFs.tremorSupported, false);
  assert.equal(lowFs.tremorReady, false);
});

test('computeSwaySpectrum detects 0.10 Hz sway cleanly and regresses out synchronous breath bleed', () => {
  const n = BIOMECH_SWAY_FS * 45; // 45 s @ 5 Hz
  const angle = Math.PI / 6; // 30 deg oblique sway axis
  const pitch = new Float64Array(n);
  const roll = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / BIOMECH_SWAY_FS;
    const osc = 0.8 * Math.sin(2 * Math.PI * 0.1 * t);
    roll[i] = osc * Math.cos(angle);
    pitch[i] = osc * Math.sin(angle);
  }

  const pure = computeSwaySpectrum(pitch, roll, BIOMECH_SWAY_FS, angle, null);
  assert.equal(pure.ready, true);
  assert.equal(pure.confident, true);
  assert.notEqual(pure.peakHz, null);
  assert.ok(Math.abs((pure.peakHz as number) - 0.1) < 0.006, `peakHz=${pure.peakHz}`);
  assert.ok(pure.mayerBandFraction > 0.7, `mayerBandFraction=${pure.mayerBandFraction}`);
  assert.ok(pure.prominence > 4, `prominence=${pure.prominence}`);

  // When 0.10 Hz sway is 100% caused by synchronous breath, regressing out breath strips it!
  const breath = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / BIOMECH_SWAY_FS;
    breath[i] = 0.01 * Math.sin(2 * Math.PI * 0.1 * t);
  }
  const stripped = computeSwaySpectrum(pitch, roll, BIOMECH_SWAY_FS, angle, breath);
  const maxResidualPsd = Math.max(...stripped.psd);
  assert.ok(maxResidualPsd < 1e-6, `expected near-zero residual PSD, got ${maxResidualPsd}`);

  // Short buffer (<15 s) stays unready
  const shortRes = computeSwaySpectrum(pitch.subarray(0, 40), roll.subarray(0, 40), BIOMECH_SWAY_FS, 0, null);
  assert.equal(shortRes.ready, false);
});

test('ellipse angle wrapping bridges +/-pi/2 cleanly without 180-degree spin', () => {
  const a0 = 1.52; // ~+87 deg
  const a1 = -1.52; // ~-87 deg (only ~6 deg away across pi/2 boundary!)
  const delta = wrapEllipseAngleDelta(a0, a1);
  assert.ok(Math.abs(delta - (Math.PI - 3.04)) < 1e-6, `delta=${delta}`);
  assert.ok(delta > 0 && delta < 0.15, `expected tiny positive step, got ${delta}`);

  const stepped = stepEllipseAngle(a0, a1, 5.0, 0.1);
  // Stepped should move slightly across +pi/2 into (-pi/2, +pi/2], near a0/a1, never toward 0!
  assert.ok(Math.abs(stepped) > 1.4, `expected angle near +/-pi/2, got ${stepped}`);
});

test('sampleTimestampedSeriesAtAge interpolates accurately and bounds out-of-range queries', () => {
  const times = [1000, 1100, 1200, 1300];
  const vals = [0, 10, 20, 30];

  // ageSec = 0.15 -> targetT = 1300 - 150 = 1150 -> halfway between 10 and 20 = 15
  const mid = sampleTimestampedSeriesAtAge(times, vals, 1300, 0.15);
  assert.notEqual(mid, null);
  assert.ok(Math.abs((mid as number) - 15) < 1e-6, `mid=${mid}`);

  // Before first timestamp -> null
  assert.equal(sampleTimestampedSeriesAtAge(times, vals, 1300, 0.5), null);
});

test('stillness session scoring, medianFinite, ledger summary, pacer wave & halo behave deterministically', () => {
  assert.equal(medianFinite([10, 2, 6, 4]), 5);
  assert.equal(medianFinite([Number.NaN, 3, 9, 5]), 5);
  assert.equal(medianFinite([]), null);

  const scored = computeStillnessSessionScore({
    activeDurationSec: 120,
    validTicks: 240,
    stillTicks: 240,
    holdTicks: 216, // 90%
    areas: [0.25, 0.25, 0.25], // half of 0.5 baseline -> swayScore = 1.0
    rates: [6.0, 6.2, 5.8],
    regs: [0.9, 0.92],
    tremors: [1.5, 1.7],
    baselineSwayDeg2: 0.5
  });
  assert.notEqual(scored, null);
  // 0.40*100 + 0.35*90 + 0.25*100 = 40 + 31.5 + 25 = 96.5 -> 97
  assert.equal(scored!.score, 97);
  assert.equal(scored!.stillPct, 100);
  assert.equal(scored!.postureHoldPct, 90);
  assert.equal(scored!.swayAreaDeg2, 0.25);

  const records: StillnessRecordLike[] = [
    {
      id: '1',
      timestamp: 2000,
      durationSec: 120,
      score: 92,
      postureHoldPct: 95,
      stillPct: 98,
      swayAreaDeg2: 0.3,
      breathRateBpm: 6.0,
      breathRegularity: 0.9,
      tremorMg: 1.4
    },
    {
      id: '2',
      timestamp: 1000,
      durationSec: 120,
      score: 84,
      postureHoldPct: 88,
      stillPct: 94,
      swayAreaDeg2: 0.5,
      breathRateBpm: 6.5,
      breathRegularity: 0.85,
      tremorMg: 1.9
    }
  ];
  const summary = summarizeStillnessLedger(records);
  assert.equal(summary.count, 2);
  assert.equal(summary.baselineSwayDeg2, 0.4);
  assert.equal(summary.bestScore, 92);
  assert.equal(summary.calmestSwayDeg2, 0.3);
  assert.equal(summary.bestHoldPct, 95);

  // Unified Breath Pacer cosine envelope (covers both exact BreathPhase & uppercase labels)
  assert.ok(Math.abs(computePacedBreathSignedLevel('Inhale', 0) - -1) < 1e-6);
  assert.ok(Math.abs(computePacedBreathSignedLevel('Inhale', 0.5) - 0) < 1e-6);
  assert.ok(Math.abs(computePacedBreathSignedLevel('Inhale', 1) - 1) < 1e-6);
  assert.equal(computePacedBreathSignedLevel('Hold (Full)', 0.4), 1);
  assert.ok(Math.abs(computePacedBreathSignedLevel('Exhale', 1) - -1) < 1e-6);
  assert.equal(computePacedBreathSignedLevel('Hold (Empty)', 0.4), -1);
  assert.equal(computePacedBreathSignedLevel('HOLD_IN', 0.4), 1);
  assert.equal(computePacedBreathSignedLevel('HOLD_OUT', 0.4), -1);

  // Stillness halo brightens when aligned & dims on motion/offline
  const alignedHalo = computeStillnessHalo({
    streamActive: true,
    postureReady: true,
    tiltDeg: 1,
    toleranceDeg: 8,
    moving: false,
    sqiDegraded: false
  });
  const movingHalo = computeStillnessHalo({
    streamActive: true,
    postureReady: true,
    tiltDeg: 1,
    toleranceDeg: 8,
    moving: true,
    sqiDegraded: false
  });
  const offlineHalo = computeStillnessHalo({
    streamActive: false,
    postureReady: false,
    tiltDeg: 0,
    toleranceDeg: 8,
    moving: false,
    sqiDegraded: false
  });
  assert.ok(alignedHalo > 0.8);
  assert.ok(movingHalo < 0.2);
  assert.equal(offlineHalo, 0);
});
