import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_SCHUMANN_HZ,
  BINAURAL_MAX_BEAT_HZ,
  CARRIER_HARD_CAP_HZ,
  CARRIER_MAX_HZ,
  CARRIER_MIN_HZ,
  EMPTY_TUNER_LOCK_RECORDS,
  LOCK_ENTER,
  LOCK_EXIT,
  LOCK_MIN_HOLD_SEC,
  LOCK_RELEASE_GRACE_SEC,
  MAX_LOCK_HARMONIC,
  PHI,
  TUNER_SIGNAL_STALE_MS,
  TUNER_WARMUP_BEATS,
  apertureCutoffHz,
  computeHarmonicProximitySpectrum,
  computeHarmonicTargetsInBpmRange,
  computeSchumannReferenceScore,
  evaluateHarmonicLockStep,
  evaluateTunerOperationalState,
  findNearestLock,
  harmonicOrder,
  lockDeviation,
  lockQualityFromDeviation,
  mergeTunerLockRecord,
  octaveFoldCarrier,
  prepareExciterWaveModel,
  resolveEntrainmentParams,
  resolveTunerProvenance,
  ringRadiusLog,
  sampleExciterWaveAtAge,
  type HarmonicModeLike
} from '../services/tunerDsp.ts';

const TEST_CHANNELS: HarmonicModeLike[] = [
  { id: 'EARTH_0', type: 'EARTH', name: 'EARTH M1', freq: 7.83 },
  { id: 'EARTH_1', type: 'EARTH', name: 'EARTH M2', freq: 14.3 },
  { id: 'COSMIC_0', type: 'COSMIC', name: 'COSMIC M1', freq: 7.83 },
  { id: 'COSMIC_1', type: 'COSMIC', name: 'COSMIC M2', freq: 7.83 * 1.5 },
  { id: 'FLOW_1', type: 'FLOW', name: 'FLOW M2', freq: 7.83 * PHI },
  { id: 'INSIGHT_4', type: 'INSIGHT', name: 'INSIGHT M5', freq: 7.83 * 5 },
  { id: 'FLOW_4', type: 'FLOW', name: 'FLOW M5', freq: 7.83 * Math.pow(PHI, 4) } // ~53.7 Hz
];

test('octaveFoldCarrier keeps all sub-audible and high lattice frequencies within 200-400 Hz and <= 440 Hz cap', () => {
  const freqs = [1.5, 7.83, 14.3, 20.8, 27.3, 33.8, 53.7, 120, 600];
  for (const f of freqs) {
    const carrier = octaveFoldCarrier(f);
    assert.ok(
      carrier >= CARRIER_MIN_HZ && carrier <= CARRIER_MAX_HZ && carrier <= CARRIER_HARD_CAP_HZ,
      `f=${f} -> carrier=${carrier}`
    );
  }
});

test('resolveEntrainmentParams splits stereo binaural <= 30 Hz and switches to isochronic AM > 30 Hz', () => {
  const theta = resolveEntrainmentParams(250.56, 7.83);
  assert.equal(theta.mode, 'BINAURAL');
  assert.ok(Math.abs(theta.rightHz - theta.leftHz - 7.83) < 1e-6);
  assert.equal(theta.amBaseGain, 1.0);
  assert.equal(theta.amDepthGain, 0);

  const boundary = resolveEntrainmentParams(250.56, BINAURAL_MAX_BEAT_HZ);
  assert.equal(boundary.mode, 'BINAURAL');

  const gamma = resolveEntrainmentParams(250.56, 39.15);
  assert.equal(gamma.mode, 'ISOCHRONIC_AM');
  assert.equal(gamma.leftHz, gamma.rightHz);
  assert.ok(gamma.amDepthGain > 0 && gamma.amBaseGain < 1);
  assert.ok(Math.abs(gamma.beatHz - 39.15) < 1e-6);
});

test('apertureCutoffHz follows C^2.5 transfer curve from 300 Hz to 15 kHz and bypasses to 20 kHz', () => {
  assert.equal(apertureCutoffHz(0, true), 300);
  assert.equal(apertureCutoffHz(100, true), 15000);
  const mid = apertureCutoffHz(50, true);
  assert.ok(mid > 300 && mid < 15000, `mid=${mid}`);
  assert.equal(apertureCutoffHz(0, false), 20000);
});

test('lockDeviation enforces low-order harmonic cap (n <= 8) to reject high-order numerology', () => {
  // 58.725 BPM -> f_HR = 0.97875 Hz -> 7.83 / 0.97875 = 8.0 exactly (valid lock)
  const fExact = 7.83 / 8;
  assert.equal(harmonicOrder(7.83, fExact), 8);
  assert.ok(lockDeviation(7.83, fExact) < 1e-9);
  assert.equal(lockQualityFromDeviation(lockDeviation(7.83, fExact)), 1);

  // 53.7 Hz at 60 BPM (1.0 Hz) -> n = 54 > MAX_LOCK_HARMONIC (8) -> rejected (dev = 1)
  assert.ok(harmonicOrder(53.7, 1.0) > MAX_LOCK_HARMONIC);
  assert.equal(lockDeviation(53.7, 1.0), 1);
  assert.equal(lockQualityFromDeviation(1), 0);

  // Invalid / zero exciter -> rejected
  assert.equal(lockDeviation(7.83, 0), 1);
});

test('evaluateHarmonicLockStep respects priority, hysteresis hold/release grace, mutes, and canLock gate', () => {
  const mutes: Record<string, boolean> = {};
  const stackMutes: Record<string, boolean> = { EARTH: false, COSMIC: false, FLOW: true, INSIGHT: true };

  // Both EARTH_0 and COSMIC_0 are 7.83 Hz; EARTH has higher priority than COSMIC
  const enter = evaluateHarmonicLockStep({
    exciterHz: 7.83 / 8, // 58.725 BPM
    hasSignal: true,
    canLock: true,
    channels: TEST_CHANNELS,
    mutes,
    stackMutes,
    prevWinnerId: null,
    lockedAtSec: 0,
    missSinceSec: null,
    nowSec: 10
  });
  assert.equal(enter.winnerId, 'EARTH_0');
  assert.equal(enter.changed, true);

  // Detune slightly past LOCK_ENTER (0.045) but inside LOCK_EXIT (0.075): must STAY locked
  const fHold = 7.83 / (8 + 0.06);
  assert.ok(lockDeviation(7.83, fHold) > LOCK_ENTER && lockDeviation(7.83, fHold) < LOCK_EXIT);
  const hold = evaluateHarmonicLockStep({
    exciterHz: fHold,
    hasSignal: true,
    canLock: true,
    channels: TEST_CHANNELS,
    mutes,
    stackMutes,
    prevWinnerId: 'EARTH_0',
    lockedAtSec: 10,
    missSinceSec: null,
    nowSec: 15
  });
  assert.equal(hold.winnerId, 'EARTH_0');
  assert.equal(hold.missSinceSec, null);

  // Detune beyond LOCK_EXIT (0.075) BEFORE minimum hold time: holds until both min hold and grace elapse
  const fMiss = 7.83 / (8 + 0.2);
  const missStart = evaluateHarmonicLockStep({
    exciterHz: fMiss,
    hasSignal: true,
    canLock: true,
    channels: TEST_CHANNELS,
    mutes,
    stackMutes,
    prevWinnerId: 'EARTH_0',
    lockedAtSec: 10,
    missSinceSec: null,
    nowSec: 10 + LOCK_MIN_HOLD_SEC + 0.2
  });
  assert.equal(missStart.winnerId, 'EARTH_0');
  assert.notEqual(missStart.missSinceSec, null);

  const released = evaluateHarmonicLockStep({
    exciterHz: fMiss,
    hasSignal: true,
    canLock: true,
    channels: TEST_CHANNELS,
    mutes,
    stackMutes,
    prevWinnerId: 'EARTH_0',
    lockedAtSec: 10,
    missSinceSec: missStart.missSinceSec,
    nowSec: (missStart.missSinceSec as number) + LOCK_RELEASE_GRACE_SEC + 0.1
  });
  assert.equal(released.winnerId, null);
  assert.equal(released.changed, true);

  // SQI / warmup gate (`canLock: false`) immediately releases active lock
  const gated = evaluateHarmonicLockStep({
    exciterHz: 7.83 / 8,
    hasSignal: true,
    canLock: false,
    channels: TEST_CHANNELS,
    mutes,
    stackMutes,
    prevWinnerId: 'EARTH_0',
    lockedAtSec: 10,
    missSinceSec: null,
    nowSec: 10.1
  });
  assert.equal(gated.winnerId, null);
});

test('findNearestLock and computeHarmonicTargetsInBpmRange locate exact low-order BPM corridors', () => {
  const mutes: Record<string, boolean> = {};
  const stackMutes: Record<string, boolean> = { EARTH: false, COSMIC: true, FLOW: true, INSIGHT: true };

  const hint = findNearestLock(60.0, TEST_CHANNELS, mutes, stackMutes);
  assert.ok(hint !== null);
  assert.equal(hint.channel.id, 'EARTH_0');
  assert.equal(hint.harmonic, 8);
  assert.ok(Math.abs(hint.targetBpm - 58.725) < 0.01);

  const corridors = computeHarmonicTargetsInBpmRange(TEST_CHANNELS, mutes, stackMutes, 40, 100);
  assert.ok(corridors.length > 0);
  for (let i = 1; i < corridors.length; i++) {
    assert.ok(corridors[i].targetBpm >= corridors[i - 1].targetBpm);
  }
  assert.ok(corridors.every((c) => c.harmonic <= MAX_LOCK_HARMONIC && c.targetBpm >= 40 && c.targetBpm <= 100));
});

test('computeSchumannReferenceScore stays mutually consistent at exact Schumann lock BPM', () => {
  const exactBpm = (BASE_SCHUMANN_HZ * 60) / 8; // 58.725 BPM
  const res = computeSchumannReferenceScore(exactBpm);
  assert.equal(res.bestLockType, 'SCHUMANN');
  assert.equal(res.bestLockHarmonic, 8);
  assert.ok(res.score > 99.9, `score=${res.score}`);
  assert.equal(res.isLocked, true);

  const idle = computeSchumannReferenceScore(0);
  assert.equal(idle.score, 0);
  assert.equal(idle.bestLockType, 'NONE');
});

test('prepareExciterWaveModel resets cleanly on empty buffers, rejects ectopic spikes, and interpolates with zero overshoot', () => {
  const empty = prepareExciterWaveModel([]);
  assert.equal(empty.count, 0);
  assert.equal(sampleExciterWaveAtAge(empty, 0), null);

  // Clean 1000 ms (~60 BPM) stream with one impossible out-of-range sample (150 ms) and one ectopic jump (450 ms)
  const rr = [1000, 990, 1010, 150, 1005, 450, 995, 1002, 998, 1004];
  const model = prepareExciterWaveModel(rr);
  assert.equal(model.count, 8);
  assert.equal(model.ectopicRejectedCount, 2);
  assert.ok(Math.abs(model.medianBpm - 60) < 0.6, `medianBpm=${model.medianBpm}`);
  assert.equal(model.timesSecRel[model.count - 1], 0);

  // Sample strictly inside span -> bounded within min..max (zero overshoot)
  const mid = sampleExciterWaveAtAge(model, 2.5);
  assert.ok(mid !== null && mid >= model.minBpm - 0.1 && mid <= model.maxBpm + 0.1, `mid=${mid}`);
  // Sample outside span -> null
  assert.equal(sampleExciterWaveAtAge(model, 100), null);
});

test('computeHarmonicProximitySpectrum places peaks at exact cardiac harmonics n * f_HR', () => {
  const exciterHz = 1.0; // 60 BPM -> harmonics at 7, 8 Hz inside [6.5, 60]
  const spec = computeHarmonicProximitySpectrum(exciterHz, 6.5, 60, 200);
  assert.equal(spec.freqs.length, 200);
  assert.ok(spec.harmonicsHz.includes(7) && spec.harmonicsHz.includes(8));

  // Find bin closest to 8.0 Hz and verify high proximity (> 0.6), and bin near 15 Hz (>8x) is near 0
  let idx8 = 0;
  let idx15 = 0;
  for (let i = 0; i < spec.freqs.length; i++) {
    if (Math.abs(spec.freqs[i] - 8.0) < Math.abs(spec.freqs[idx8] - 8.0)) idx8 = i;
    if (Math.abs(spec.freqs[i] - 15.0) < Math.abs(spec.freqs[idx15] - 15.0)) idx15 = i;
  }
  assert.ok(spec.values[idx8] > 0.6, `val@8Hz=${spec.values[idx8]}`);
  assert.ok(spec.values[idx15] < 0.01, `val@15Hz=${spec.values[idx15]}`);

  // Log radial helper monotonicity
  assert.ok(ringRadiusLog(14.3, 20, 120) > ringRadiusLog(7.83, 20, 120));
});

test('resolveTunerProvenance & evaluateTunerOperationalState enforce honest provenance, warmup, SQI gate, staleness, and hardware-only PRs', () => {
  const now = 1_740_000_000_000;

  // 1. Demo Simulator -> NEVER MEASURED, NEVER persists PRs
  const sim = resolveTunerProvenance({
    isManualBpm: false,
    isConnected: true,
    isSimulating: true,
    hasLiveSignal: true,
    warmedUp: true,
    lastSignalWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(sim.sourceMode, 'DEMO_SIMULATOR');
  assert.equal(sim.exciterProvenance, 'MODEL');
  assert.equal(sim.canPersistRecords, false);

  // 2. Manual BPM -> MODEL, NEVER persists PRs
  const manual = resolveTunerProvenance({
    isManualBpm: true,
    isConnected: true,
    isSimulating: false,
    hasLiveSignal: true,
    warmedUp: true,
    lastSignalWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(manual.sourceMode, 'MANUAL_EXCITER');
  assert.equal(manual.exciterProvenance, 'MODEL');
  assert.equal(manual.canPersistRecords, false);

  // 3. Disconnected -> DISCONNECTED, NEVER persists PRs
  const disc = resolveTunerProvenance({
    isManualBpm: false,
    isConnected: false,
    isSimulating: false,
    hasLiveSignal: false,
    warmedUp: false,
    lastSignalWallMs: 0,
    nowWallMs: now
  });
  assert.equal(disc.sourceMode, 'DISCONNECTED');
  assert.equal(disc.canPersistRecords, false);

  // 4. Unverified stream (optional props omitted) -> functional, MODEL provenance, no persistence
  const unv = resolveTunerProvenance({
    isManualBpm: false,
    hasLiveSignal: true,
    warmedUp: true,
    lastSignalWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(unv.sourceMode, 'UNVERIFIED_STREAM');
  assert.equal(unv.exciterProvenance, 'MODEL');
  assert.equal(unv.canPersistRecords, false);

  // 5. Confirmed Live Hardware, clean & warmed up -> MEASURED & canPersistRecords = true
  const live = resolveTunerProvenance({
    isManualBpm: false,
    isConnected: true,
    isSimulating: false,
    hasLiveSignal: true,
    warmedUp: true,
    epochRejected: false,
    artifactRate: 0.05,
    lastSignalWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(live.sourceMode, 'LIVE_HARDWARE');
  assert.equal(live.exciterProvenance, 'MEASURED');
  assert.equal(live.canPersistRecords, true);

  // 6. Live Hardware with SQI artifact > 20% -> SQI_GATED & blocks persistence
  const noisy = resolveTunerProvenance({
    isManualBpm: false,
    isConnected: true,
    isSimulating: false,
    hasLiveSignal: true,
    warmedUp: true,
    artifactRate: 0.25,
    lastSignalWallMs: now - 500,
    nowWallMs: now
  });
  assert.equal(noisy.isSqiGated, true);
  assert.equal(noisy.canPersistRecords, false);
  const noisyEval = evaluateTunerOperationalState({
    provenance: noisy,
    hasSignal: true,
    rrDriven: true,
    validRrCount: 10,
    hasActiveLock: false
  });
  assert.equal(noisyEval.state, 'SQI_GATED');
  assert.equal(noisyEval.canLock, false);

  // 7. Live Hardware during warmup (< TUNER_WARMUP_BEATS) -> WARMUP
  const warmupEval = evaluateTunerOperationalState({
    provenance: live,
    hasSignal: true,
    rrDriven: true,
    validRrCount: TUNER_WARMUP_BEATS - 2,
    hasActiveLock: false
  });
  assert.equal(warmupEval.state, 'WARMUP');
  assert.equal(warmupEval.canLock, false);

  // 8. Live Hardware stalled (> TUNER_SIGNAL_STALE_MS) -> STALE even if conductor dropped hasSignal
  const stale = resolveTunerProvenance({
    isManualBpm: false,
    isConnected: true,
    isSimulating: false,
    hasLiveSignal: false,
    warmedUp: true,
    lastSignalWallMs: now - TUNER_SIGNAL_STALE_MS - 1000,
    nowWallMs: now
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.canPersistRecords, false);
  const staleEval = evaluateTunerOperationalState({
    provenance: stale,
    hasSignal: false,
    rrDriven: true,
    validRrCount: 10,
    hasActiveLock: false
  });
  assert.equal(staleEval.state, 'STALE');
  assert.equal(staleEval.canLock, false);
});

test('mergeTunerLockRecord strictly blocks mutations unless allowPersist is true', () => {
  const blocked = mergeTunerLockRecord(
    EMPTY_TUNER_LOCK_RECORDS,
    { streakSec: 45, lockedDeltaSec: 1, lockQualityPct: 96, modeId: 'EARTH_0', nowMs: 1000 },
    false
  );
  assert.equal(blocked.changed, false);
  assert.equal(blocked.next.bestLockStreakSec, 0);
  assert.equal(blocked.next.totalLockedSec, 0);

  const allowed = mergeTunerLockRecord(
    EMPTY_TUNER_LOCK_RECORDS,
    { streakSec: 45, lockedDeltaSec: 1, lockQualityPct: 96, modeId: 'EARTH_0', nowMs: 2000 },
    true
  );
  assert.equal(allowed.changed, true);
  assert.equal(allowed.next.bestLockStreakSec, 45);
  assert.equal(allowed.next.totalLockedSec, 1);
  assert.equal(allowed.next.bestLockQualityPct, 96);
  assert.equal(allowed.next.mostLockedModeId, 'EARTH_0');
});
