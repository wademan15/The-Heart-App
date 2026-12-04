import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARRIER_LOCK_JITTER_ENTER,
  CARRIER_LOCK_JITTER_EXIT,
  CARRIER_MIN_EDR_BEATS,
  CARRIER_MIN_EDR_SPAN_SEC,
  CARRIER_MIN_ENVELOPE_BEATS,
  CARRIER_SIGNAL_STALE_MS,
  EMPTY_CARRIER_RECORDS,
  computeCarrierAmSpectrum,
  evaluateCarrierState,
  fitCarrierSinusoid,
  formatCarrierCsv,
  mergeCarrierRecord,
  prepareCarrierEnvelopeModel,
  resolveCarrierProvenance,
  sampleEnvelopeAtAge,
  type CarrierMetricsLike
} from '../services/carrierDsp.ts';

function synthUnevenBeats(
  count: number,
  respBpm: number,
  meanMv = 1.25,
  modAmpMv = 0.16,
  baseTimeMs = 1730000000000
): { times: number[]; amps: number[] } {
  const times: number[] = [];
  const amps: number[] = [];
  const respHz = respBpm / 60;
  let tMs = baseTimeMs;
  for (let i = 0; i < count; i++) {
    const tSec = (tMs - baseTimeMs) / 1000;
    // Realistic HRV (RSA varies RR between ~800 ms and ~1020 ms -> uneven beat timestamps)
    const rrMs = 910 - 105 * Math.cos(2 * Math.PI * respHz * tSec);
    const amp = meanMv + modAmpMv * Math.cos(2 * Math.PI * respHz * tSec - 0.55);
    times.push(tMs);
    amps.push(amp);
    tMs += rrMs;
  }
  return { times, amps };
}

function makeMetrics(overrides: Partial<CarrierMetricsLike> = {}): CarrierMetricsLike {
  const { times, amps } = synthUnevenBeats(36, 6.0);
  return {
    status: 'ACTIVE',
    amplitude_mv: amps[amps.length - 1],
    jitter_percent: 3.4,
    integrity_score: 89,
    state: 'LOCKED',
    envelopeBuffer: amps,
    envelopeTimes: times,
    qtc: 405,
    qrsDuration: 88,
    cv_percent: 8.2,
    edrBpm: 6.0,
    edrPower: 0.84,
    modulationIndex: 0.125,
    rsaCoupling: 0.78,
    rsaPhaseLagDeg: 14,
    ectopicCount: 0,
    settledAmp_mv: 1.25,
    settledBeats: 36,
    ...overrides
  };
}

test('fitCarrierSinusoid recovers exact offset, amplitude, and phase on uneven epoch-ms HRV beat grids', () => {
  const respBpm = 6.5;
  const respHz = respBpm / 60;
  // Non-integer number of cycles (~2.7 cycles) with large epoch timestamps (~1.73e12 ms)
  const { times, amps } = synthUnevenBeats(28, respBpm, 1.32, 0.18, 1735689600123);

  const fit = fitCarrierSinusoid(times, amps, respHz);
  assert.ok(fit !== null);
  assert.ok(Math.abs(fit.offset - 1.32) < 1e-4, `offset=${fit.offset}`);
  assert.ok(Math.abs(fit.amp - 0.18) < 1e-4, `amp=${fit.amp}`);
  assert.ok(fit.rSquared > 0.9999, `rSquared=${fit.rSquared}`);

  // Verify evaluator matches exact waveform at every beat timestamp
  for (let i = 0; i < times.length; i++) {
    assert.ok(Math.abs(fit.evalAt(times[i]) - amps[i]) < 1e-4);
  }
});

test('prepareCarrierEnvelopeModel aligns uneven/corrupt arrays, resets on backward clock jumps, and interpolates cleanly', () => {
  const empty = prepareCarrierEnvelopeModel([], [], 6.0);
  assert.equal(empty.count, 0);
  assert.equal(sampleEnvelopeAtAge(empty, 0), null);

  // Misaligned lengths + invalid values must stay paired with their true timestamps
  const rawAmps = [1.0, NaN, -0.5, 1.1, 1.2, 1.3, 1.25, 1.15];
  const rawTimes = [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000];
  const model = prepareCarrierEnvelopeModel(rawAmps, rawTimes, 0);
  assert.equal(model.count, 6);
  assert.equal(model.timesMs[0], 1000);
  assert.equal(model.timesMs[1], 4000);
  assert.equal(model.latestTimeMs, 8000);
  assert.equal(model.spanSec, 7);

  // Backward timestamp jump (e.g. simulator restart) keeps only the trailing monotonic segment
  const jumpedAmps = [1.1, 1.2, 1.3, 1.05, 1.15, 1.25, 1.2];
  const jumpedTimes = [50000, 51000, 52000, 1000, 2000, 3000, 4000];
  const jumped = prepareCarrierEnvelopeModel(jumpedAmps, jumpedTimes, 0);
  assert.equal(jumped.count, 4);
  assert.equal(jumped.timesMs[0], 1000);
  assert.equal(jumped.latestTimeMs, 4000);

  // Monotone cubic sampling stays bounded (zero overshoot) and returns null outside span
  const mid = sampleEnvelopeAtAge(jumped, 1.5);
  assert.ok(mid !== null && mid >= 1.0 && mid <= 1.3, `mid=${mid}`);
  assert.equal(sampleEnvelopeAtAge(jumped, 10), null);
});

test('computeCarrierAmSpectrum recovers true respiratory modulation peak and rejects flat noise', () => {
  const { times, amps } = synthUnevenBeats(40, 7.5, 1.2, 0.14);
  const spec = computeCarrierAmSpectrum(times, amps);
  assert.equal(spec.ready, true);
  assert.equal(spec.isSignificant, true);
  assert.ok(Math.abs(spec.peakBpm - 7.5) <= 0.35, `peakBpm=${spec.peakBpm}`);
  assert.ok(spec.peakPower > 0.85, `peakPower=${spec.peakPower}`);

  // Constant envelope should not claim a significant respiratory peak
  const flatAmps = new Array(40).fill(1.2);
  const flatSpec = computeCarrierAmSpectrum(times, flatAmps);
  assert.equal(flatSpec.isSignificant, false);
  assert.equal(flatSpec.peakPower, 0);
});

test('resolveCarrierProvenance enforces strict PMD ECG provenance across live, demo, RR-only, unverified, and disconnected states', () => {
  const now = 50000;

  // Live connected Polar H10 PMD -> MEASURED + persistence allowed
  const live = resolveCarrierProvenance({
    pmdEcgActive: true,
    hasEnvelopeData: true,
    isConnected: true,
    isSimulating: false,
    isAccActive: true,
    epochRejected: false,
    artifactRate: 0.05,
    lastBeatWallMs: now - 800,
    nowWallMs: now
  });
  assert.equal(live.sourceMode, 'LIVE_PMD_ECG');
  assert.equal(live.canMeasureEcg, true);
  assert.equal(live.ecgProvenance, 'MEASURED');
  assert.equal(live.accProvenance, 'MEASURED');
  assert.equal(live.canPersistRecords, true);

  // Demo simulator -> MODEL + persistence strictly forbidden
  const demo = resolveCarrierProvenance({
    pmdEcgActive: true,
    hasEnvelopeData: true,
    isConnected: false,
    isSimulating: true,
    isAccActive: true,
    lastBeatWallMs: now - 800,
    nowWallMs: now
  });
  assert.equal(demo.sourceMode, 'DEMO_SIMULATOR');
  assert.equal(demo.canMeasureEcg, true);
  assert.equal(demo.ecgProvenance, 'MODEL');
  assert.equal(demo.accProvenance, 'MODEL');
  assert.equal(demo.canPersistRecords, false);

  // Connected RR-only BLE HRS strap -> unsupported notice + no ECG measurement
  const rrOnly = resolveCarrierProvenance({
    pmdEcgActive: false,
    hasEnvelopeData: false,
    isConnected: true,
    isSimulating: false,
    lastBeatWallMs: now - 800,
    nowWallMs: now
  });
  assert.equal(rrOnly.sourceMode, 'RR_ONLY_UNSUPPORTED');
  assert.equal(rrOnly.canMeasureEcg, false);
  assert.equal(rrOnly.ecgProvenance, 'MODEL');
  assert.equal(rrOnly.canPersistRecords, false);

  // Disconnected -> standby
  const disc = resolveCarrierProvenance({
    pmdEcgActive: false,
    hasEnvelopeData: false,
    isConnected: false,
    isSimulating: false,
    lastBeatWallMs: 0,
    nowWallMs: now
  });
  assert.equal(disc.sourceMode, 'DISCONNECTED');
  assert.equal(disc.canMeasureEcg, false);
  assert.equal(disc.canPersistRecords, false);

  // Unwired optional props with active stream -> functional preview, never falsely MEASURED or persisted
  const unwired = resolveCarrierProvenance({
    pmdEcgActive: true,
    hasEnvelopeData: true,
    isConnected: undefined,
    isSimulating: undefined,
    lastBeatWallMs: now - 600,
    nowWallMs: now
  });
  assert.equal(unwired.sourceMode, 'UNVERIFIED_ECG_STREAM');
  assert.equal(unwired.canMeasureEcg, true);
  assert.equal(unwired.ecgProvenance, 'MODEL');
  assert.equal(unwired.canPersistRecords, false);
});

test('enforces SQI gate (>20% artifacts or epochRejected) and staleness (>8 s) cleanly', () => {
  const now = 60000;
  const metrics = makeMetrics();
  const model = prepareCarrierEnvelopeModel(metrics.envelopeBuffer, metrics.envelopeTimes, metrics.edrBpm);

  // Boundary at exact 20% artifact rate is clean
  const atBoundary = resolveCarrierProvenance({
    pmdEcgActive: true,
    hasEnvelopeData: true,
    isConnected: true,
    isSimulating: false,
    artifactRate: 0.2,
    epochRejected: false,
    lastBeatWallMs: now - 900,
    nowWallMs: now
  });
  assert.equal(atBoundary.isSqiGated, false);
  assert.equal(atBoundary.canPersistRecords, true);

  // Above 20% artifact rate trips SQI gate and blocks streaks & persistence
  const noisy = resolveCarrierProvenance({
    pmdEcgActive: true,
    hasEnvelopeData: true,
    isConnected: true,
    isSimulating: false,
    artifactRate: 0.23,
    epochRejected: false,
    lastBeatWallMs: now - 900,
    nowWallMs: now
  });
  assert.equal(noisy.isSqiGated, true);
  assert.equal(noisy.canPersistRecords, false);

  const evNoisy = evaluateCarrierState({
    metrics,
    provenance: noisy,
    model,
    baselineMv: 1.2,
    prevLocked: true
  });
  assert.equal(evNoisy.opState, 'SQI_GATED');
  assert.equal(evNoisy.isLocked, false);
  assert.equal(evNoisy.streakEligible, false);

  // Stale stream (>8 s since last beat) pauses streaks & persistence
  const stale = resolveCarrierProvenance({
    pmdEcgActive: true,
    hasEnvelopeData: true,
    isConnected: true,
    isSimulating: false,
    lastBeatWallMs: now - (CARRIER_SIGNAL_STALE_MS + 500),
    nowWallMs: now
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.canPersistRecords, false);

  const evStale = evaluateCarrierState({
    metrics,
    provenance: stale,
    model,
    baselineMv: null,
    prevLocked: true
  });
  assert.equal(evStale.opState, 'STALE');
  assert.equal(evStale.streakEligible, false);
});

test('enforces two-stage warmup (6 beats envelope -> 24 beats / 15 s EDR) and jitter lock hysteresis', () => {
  const now = 40000;
  const liveProv = resolveCarrierProvenance({
    pmdEcgActive: true,
    hasEnvelopeData: true,
    isConnected: true,
    isSimulating: false,
    lastBeatWallMs: now - 500,
    nowWallMs: now
  });

  // Stage 1: < 6 beats -> WARMUP_ENVELOPE
  const s1 = synthUnevenBeats(CARRIER_MIN_ENVELOPE_BEATS - 2, 6.0);
  const m1 = prepareCarrierEnvelopeModel(s1.amps, s1.times, 0);
  const ev1 = evaluateCarrierState({
    metrics: makeMetrics({ status: 'BUFFERING', state: 'BUFFERING', envelopeBuffer: s1.amps, envelopeTimes: s1.times }),
    provenance: liveProv,
    model: m1,
    baselineMv: null,
    prevLocked: false
  });
  assert.equal(ev1.opState, 'WARMUP_ENVELOPE');
  assert.equal(ev1.envelopeReady, false);
  assert.equal(ev1.edrReady, false);

  // Stage 2: 12 beats (< 24 beats / < 15 s) -> WARMUP_EDR (envelope live, EDR pending)
  const s2 = synthUnevenBeats(12, 6.0);
  const m2 = prepareCarrierEnvelopeModel(s2.amps, s2.times, 0);
  const ev2 = evaluateCarrierState({
    metrics: makeMetrics({ envelopeBuffer: s2.amps, envelopeTimes: s2.times, edrBpm: 0 }),
    provenance: liveProv,
    model: m2,
    baselineMv: null,
    prevLocked: false
  });
  assert.equal(ev2.opState, 'WARMUP_EDR');
  assert.equal(ev2.envelopeReady, true);
  assert.equal(ev2.edrReady, false);
  assert.ok(m2.count < CARRIER_MIN_EDR_BEATS && m2.spanSec < CARRIER_MIN_EDR_SPAN_SEC);

  // Stage 3: Full window -> lock hysteresis around 6.0% enter / 7.5% exit
  const full = makeMetrics({ jitter_percent: CARRIER_LOCK_JITTER_ENTER + 0.4, state: 'JITTER' });
  const mFull = prepareCarrierEnvelopeModel(full.envelopeBuffer, full.envelopeTimes, full.edrBpm);

  const unlockedCand = evaluateCarrierState({
    metrics: full,
    provenance: liveProv,
    model: mFull,
    baselineMv: 1.1,
    chestRespBpm: 6.3,
    prevLocked: false
  });
  assert.equal(unlockedCand.isLocked, false);
  assert.equal(unlockedCand.opState, 'JITTER');
  assert.ok(unlockedCand.deltaMv !== null && Math.abs(unlockedCand.deltaMv - 0.15) < 1e-6);
  assert.ok(unlockedCand.edrVsAccDeltaBpm !== null && Math.abs(unlockedCand.edrVsAccDeltaBpm - -0.3) < 1e-6);

  const holdsLock = evaluateCarrierState({
    metrics: full,
    provenance: liveProv,
    model: mFull,
    baselineMv: null,
    prevLocked: true
  });
  assert.equal(holdsLock.isLocked, true);
  assert.equal(holdsLock.opState, 'LOCKED');

  const exitsLock = evaluateCarrierState({
    metrics: { ...full, jitter_percent: CARRIER_LOCK_JITTER_EXIT + 0.5 },
    provenance: liveProv,
    model: mFull,
    baselineMv: null,
    prevLocked: true
  });
  assert.equal(exitsLock.isLocked, false);
  assert.equal(exitsLock.opState, 'JITTER');
});

test('mergeCarrierRecord refuses persistence when allowPersist is false and updates cleanly on live hardware', () => {
  const blocked = mergeCarrierRecord(
    EMPTY_CARRIER_RECORDS,
    { streakSec: 95, lockedDeltaSec: 1, rsaCouplingPct: 88, jitterPct: 2.1, edrReady: true, nowMs: 10000 },
    false
  );
  assert.equal(blocked.changed, false);
  assert.deepEqual(blocked.next, EMPTY_CARRIER_RECORDS);

  const saved = mergeCarrierRecord(
    EMPTY_CARRIER_RECORDS,
    { streakSec: 42, lockedDeltaSec: 1, rsaCouplingPct: 81, jitterPct: 3.2, edrReady: true, nowMs: 20000 },
    true
  );
  assert.equal(saved.changed, true);
  assert.equal(saved.next.bestLockedStreakSec, 42);
  assert.equal(saved.next.totalLockedSec, 1);
  assert.equal(saved.next.bestRsaCouplingPct, 81);
  assert.equal(saved.next.lowestJitterPct, 3.2);
});

test('formatCarrierCsv emits structured beat rows with provenance header', () => {
  const { times, amps } = synthUnevenBeats(12, 6.0);
  const model = prepareCarrierEnvelopeModel(amps, times, 6.0);
  const csv = formatCarrierCsv(model, {
    sourceMode: 'LIVE_PMD_ECG',
    edrBpm: 6.0,
    jitterPct: 2.8,
    rsaCoupling: 0.76
  });
  const lines = csv.split('\n');
  assert.equal(lines.length, 2 + model.count);
  assert.ok(lines[0].includes('source=LIVE_PMD_ECG'));
  assert.equal(lines[1], 'beat_idx,rel_sec,raw_r_mv,smooth_env_mv,edr_fit_mv');
});
