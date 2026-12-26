import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDyadicSync } from '../services/dyadicSync.ts';
import {
  accumulateDyadicTick,
  canPersistDyadicData,
  computeRrArtifactRate,
  computeSimulatedPartnerRr,
  computeUpdatedDyadicRecords,
  createFreshDyadicSession,
  DYADIC_ARTIFACT_LIMIT,
  DYADIC_MIN_OVERLAP_SEC,
  EMPTY_DYADIC_RECORDS,
  evaluateDyadicReadiness,
  isRealHardwareDyad,
  prepareDyadicWaveDisplay,
  rrBufferDurationSec
} from '../services/dyadic_syncDsp.ts';

function synthSinusRr(durationSec: number, meanBpm = 64, ampBpm = 6, freqHz = 0.1): number[] {
  const rr: number[] = [];
  let t = 0;
  while (t < durationSec) {
    const hr = meanBpm + ampBpm * Math.sin(2 * Math.PI * freqHz * t);
    const ms = Math.round(60000 / hr);
    rr.push(ms);
    t += ms / 1000;
  }
  return rr;
}

test('rrBufferDurationSec ignores invalid values and handles empty buffers', () => {
  assert.equal(rrBufferDurationSec([]), 0);
  assert.equal(rrBufferDurationSec([1000, 1000, 50, 2500, Number.NaN]), 2);
});

test('computeRrArtifactRate distinguishes clean sinus beats from ectopic/contact-drop spikes', () => {
  const clean = synthSinusRr(40);
  assert.equal(computeRrArtifactRate(clean), 0);

  // Inject 10 ectopic/contact-drop spikes out of 32 beats (>30% artifact rate)
  const noisy = clean.slice(0, 32);
  for (let i = 2; i < 32; i += 3) {
    noisy[i] = i % 2 === 0 ? 410 : 1620;
  }
  const rate = computeRrArtifactRate(noisy);
  assert.ok(rate > DYADIC_ARTIFACT_LIMIT, `expected noisy rate > 0.20, got ${rate}`);
});

test('evaluateDyadicReadiness detects empty buffers, warmup progress, staleness, and skew', () => {
  const now = 100_000;
  const empty = evaluateDyadicReadiness({
    rrA: [],
    rrB: [],
    lastBeatTimeA: 0,
    lastBeatTimeB: 0,
    nowMs: now,
    dspReady: false
  });
  assert.equal(empty.status, 'WAITING_A');
  assert.equal(empty.warmupPct, 0);

  const partialA = new Array<number>(20).fill(1000); // 20 s
  const partialB = new Array<number>(16).fill(1000); // 16 s
  const warming = evaluateDyadicReadiness({
    rrA: partialA,
    rrB: partialB,
    lastBeatTimeA: now - 500,
    lastBeatTimeB: now - 400,
    nowMs: now,
    dspReady: false
  });
  assert.equal(warming.status, 'WARMING_UP');
  assert.equal(warming.overlapSec, 16);
  assert.equal(warming.warmupPct, Math.round((16 / DYADIC_MIN_OVERLAP_SEC) * 100));
  assert.equal(warming.warmupRemainingSec, 16);
  assert.equal(warming.isStale, false);

  const staleA = evaluateDyadicReadiness({
    rrA: partialA,
    rrB: partialB,
    lastBeatTimeA: now - 12_000,
    lastBeatTimeB: now - 400,
    nowMs: now,
    dspReady: false
  });
  assert.equal(staleA.status, 'STALE_A');
  assert.equal(staleA.isStaleA, true);
  assert.equal(staleA.isStale, true);

  const skewed = evaluateDyadicReadiness({
    rrA: partialA,
    rrB: partialB,
    lastBeatTimeA: now - 500,
    lastBeatTimeB: now - 7200,
    nowMs: now,
    dspReady: false
  });
  assert.equal(skewed.status, 'SKEW_EXCEEDED');
  assert.equal(skewed.isStale, true);
  assert.ok(skewed.skewSec > 6);
});

test('real-hardware-only persistence gate strictly blocks simulator, disconnected, noisy, and stale sessions', () => {
  const baseValid = {
    isConnected: true,
    isSimulating: false,
    partnerSource: 'BLE_HRM_B' as const,
    bleStatus: 'CONNECTED' as const,
    subjectABeatCount: 80,
    isStale: false,
    signalNoisy: false,
    ready: true
  };

  assert.equal(isRealHardwareDyad(baseValid), true);
  assert.equal(canPersistDyadicData(baseValid), true);

  // Simulator active
  assert.equal(canPersistDyadicData({ ...baseValid, isSimulating: true }), false);
  // Subject A hardware disconnected
  assert.equal(canPersistDyadicData({ ...baseValid, isConnected: false }), false);
  // Simulated partner B
  assert.equal(canPersistDyadicData({ ...baseValid, partnerSource: 'SIM_COUPLED' }), false);
  // Partner B reconnecting or lost
  assert.equal(canPersistDyadicData({ ...baseValid, bleStatus: 'RECONNECTING' }), false);
  assert.equal(canPersistDyadicData({ ...baseValid, bleStatus: 'LOST' }), false);
  // SQI noise gate active
  assert.equal(canPersistDyadicData({ ...baseValid, signalNoisy: true }), false);
  // Stale stream
  assert.equal(canPersistDyadicData({ ...baseValid, isStale: true }), false);
  // Still warming up
  assert.equal(canPersistDyadicData({ ...baseValid, ready: false }), false);
  // isConnected omitted and empty Subject A buffer
  assert.equal(
    canPersistDyadicData({ ...baseValid, isConnected: undefined, subjectABeatCount: 0 }),
    false
  );
});

test('accumulateDyadicTick pauses cleanly on SQI noise or staleness and tracks clean streaks', () => {
  let stats = createFreshDyadicSession(1000);
  stats = accumulateDyadicTick(stats, {
    ready: true,
    stale: false,
    signalNoisy: false,
    plv: 0.84,
    crossCoherence: 82,
    state: 'DEEP_SYNC',
    partnerBpm: 66,
    dtSec: 2
  });
  assert.equal(stats.readySec, 2);
  assert.equal(stats.deepSec, 2);
  assert.equal(stats.curDeepStreakSec, 2);
  assert.equal(stats.bestDeepStreakSec, 2);
  assert.equal(stats.samples, 1);

  // Noisy epoch must pause accumulation without corrupting stats
  const pausedNoise = accumulateDyadicTick(stats, {
    ready: true,
    stale: false,
    signalNoisy: true,
    plv: 0.99,
    crossCoherence: 99,
    state: 'DEEP_SYNC',
    partnerBpm: 120,
    dtSec: 2
  });
  assert.deepEqual(pausedNoise, stats);

  // Stale epoch must also pause cleanly
  const pausedStale = accumulateDyadicTick(stats, {
    ready: true,
    stale: true,
    signalNoisy: false,
    plv: 0.1,
    crossCoherence: 10,
    state: 'INDEPENDENT',
    partnerBpm: 0,
    dtSec: 2
  });
  assert.deepEqual(pausedStale, stats);

  // Anti-phase breaks deep streak and records antiSec
  const afterAnti = accumulateDyadicTick(stats, {
    ready: true,
    stale: false,
    signalNoisy: false,
    plv: 0.78,
    crossCoherence: 74,
    state: 'ANTI_PHASE',
    partnerBpm: 64,
    dtSec: 2
  });
  assert.equal(afterAnti.curDeepStreakSec, 0);
  assert.equal(afterAnti.bestDeepStreakSec, 2);
  assert.equal(afterAnti.antiSec, 2);
  assert.equal(afterAnti.readySec, 4);
});

test('computeUpdatedDyadicRecords refuses mutation when allowPersist is false', () => {
  let stats = createFreshDyadicSession(1000);
  for (let i = 0; i < 20; i++) {
    stats = accumulateDyadicTick(stats, {
      ready: true,
      stale: false,
      signalNoisy: false,
      plv: 0.85,
      crossCoherence: 80,
      state: 'DEEP_SYNC',
      partnerBpm: 65,
      dtSec: 2
    });
  }

  const blocked = computeUpdatedDyadicRecords(EMPTY_DYADIC_RECORDS, stats, 2, true, false);
  assert.equal(blocked.changed, false);
  assert.equal(blocked.earnedNewBest, false);
  assert.deepEqual(blocked.next, EMPTY_DYADIC_RECORDS);

  const allowed = computeUpdatedDyadicRecords(EMPTY_DYADIC_RECORDS, stats, 2, true, true);
  assert.equal(allowed.changed, true);
  assert.equal(allowed.earnedNewBest, true);
  assert.equal(allowed.next.bestDeepStreakSec, 40);
  assert.equal(allowed.next.bestMeanPlv, 0.85);
  assert.equal(allowed.next.totalDeepSyncSec, 2);
});

test('computeSimulatedPartnerRr generates physiologically coupled mirror and anti-phase regimes', () => {
  const rrA = synthSinusRr(90, 64, 7, 0.1);

  const runRegime = (regime: 'COUPLED_MIRROR' | 'ANTI_PHASE') => {
    const rrB: number[] = [];
    let phase = 0;
    for (let i = 0; i < rrA.length; i++) {
      const step = computeSimulatedPartnerRr({
        subjectARr: rrA.slice(0, i + 1),
        regime,
        couplingPct: 92,
        simPhaseRad: phase,
        jitterUnit: 0
      });
      rrB.push(step.rrMs);
      phase = step.nextPhaseRad;
    }
    return rrB;
  };

  const mirrorB = runRegime('COUPLED_MIRROR');
  const mirrorMetrics = computeDyadicSync(rrA, mirrorB);
  assert.equal(mirrorMetrics.ready, true);
  assert.ok(mirrorMetrics.plv >= 0.85, `mirror PLV=${mirrorMetrics.plv}`);
  assert.equal(mirrorMetrics.antiPhase, false);

  const antiB = runRegime('ANTI_PHASE');
  const antiMetrics = computeDyadicSync(rrA, antiB);
  assert.equal(antiMetrics.ready, true);
  assert.equal(antiMetrics.antiPhase, true);
  assert.equal(antiMetrics.state, 'ANTI_PHASE');
});

test('prepareDyadicWaveDisplay smooths jitter while preserving 0.10 Hz amplitude and alignment sign', () => {
  const n = 64;
  const fs = 2;
  const a: number[] = [];
  const bInPhase: number[] = [];
  const bAnti: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = 5 * Math.sin((2 * Math.PI * 0.1 * i) / fs);
    a.push(s);
    bInPhase.push(s);
    bAnti.push(-s);
  }
  const resIn = prepareDyadicWaveDisplay(a, bInPhase, 0.75);
  assert.equal(resIn.smoothedA.length, n);
  assert.ok(resIn.maxAbs > 4.5, `expected preserved amplitude >4.5, got ${resIn.maxAbs}`);
  assert.ok(resIn.meanAlignment > 0.99, `expected positive alignment, got ${resIn.meanAlignment}`);

  const resAnti = prepareDyadicWaveDisplay(a, bAnti, 0.75);
  assert.ok(resAnti.meanAlignment < -0.99, `expected negative alignment, got ${resAnti.meanAlignment}`);

  const empty = prepareDyadicWaveDisplay([], []);
  assert.equal(empty.smoothedA.length, 0);
  assert.equal(empty.maxAbs, 0.5);
});

test('a remote partner saves only with a live physical sensor on both sides', () => {
  const remote = {
    isConnected: true,
    isSimulating: false,
    partnerSource: 'REMOTE_PEER' as const,
    bleStatus: 'IDLE' as const,
    subjectABeatCount: 80,
    isStale: false,
    signalNoisy: false,
    ready: true,
    remotePartnerSource: 'strap' as const,
    remotePartnerLive: true
  };
  assert.equal(canPersistDyadicData(remote), true);
  assert.equal(canPersistDyadicData({ ...remote, remotePartnerSource: 'camera' }), true);
  assert.equal(canPersistDyadicData({ ...remote, remotePartnerSource: 'demo' }), false);
  assert.equal(canPersistDyadicData({ ...remote, remotePartnerSource: 'none' }), false);
  assert.equal(canPersistDyadicData({ ...remote, remotePartnerSource: undefined }), false);
  assert.equal(canPersistDyadicData({ ...remote, remotePartnerLive: false }), false);
  assert.equal(canPersistDyadicData({ ...remote, isSimulating: true }), false);
  assert.equal(canPersistDyadicData({ ...remote, isConnected: false }), false);
  assert.equal(canPersistDyadicData({ ...remote, isStale: true }), false);
  assert.equal(canPersistDyadicData({ ...remote, signalNoisy: true }), false);
});
