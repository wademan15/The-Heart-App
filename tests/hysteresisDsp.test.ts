import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HYSTERESIS_ARTIFACT_GATE_RATE,
  HYSTERESIS_CALIBRATE_MS,
  HYSTERESIS_EPISODES_STORAGE_KEY,
  HYSTERESIS_GHOST_STORAGE_KEY,
  HYSTERESIS_MAX_STORED_EPISODES,
  HYSTERESIS_MIN_REST_SAMPLES,
  HYSTERESIS_SIGNAL_STALE_MS,
  buildCentripetalPhaseSpline,
  canPersistHardware,
  computePhaseViewportBounds,
  detectHistoryTransition,
  evaluateHysteresisQuality,
  extractDiagnosticsSqi,
  findNearestPhasePoint,
  mergeEpisodeLists,
  persistHardwareEpisodes,
  persistHardwareGhostId,
  readHardwareEpisodes,
  readHardwareGhostId,
  resolveHysteresisProvenance,
  sampleSplineArrows,
  smoothPhaseTrajectory,
  splitEpisodeSplines
} from '../services/hysteresisDsp.ts';
import type { StorageLike } from '../services/hysteresisDsp.ts';
import {
  createEngineState,
  pushSample
} from '../services/hysteresisEngine.ts';
import type { HysteresisEpisode, TrajPoint } from '../services/hysteresisEngine.ts';
import type { DiagnosticsMetrics } from '../types.ts';

function createMemoryStorage(): {
  storage: StorageLike;
  writes: number;
  removals: number;
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  const state = {
    writes: 0,
    removals: 0,
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        state.writes++;
        map.set(key, value);
      },
      removeItem: (key: string) => {
        state.removals++;
        map.delete(key);
      }
    }
  };
  return state;
}

function makeSampleEpisode(id: string, startedAt = 1_700_000_000_000): HysteresisEpisode {
  return {
    id,
    startedAt,
    peakAt: startedAt + 30_000,
    endedAt: startedAt + 100_000,
    manual: false,
    points: [
      { t: startedAt, hr: 62, hrv: 58 },
      { t: startedAt + 15_000, hr: 78, hrv: 36 },
      { t: startedAt + 30_000, hr: 94, hrv: 20 },
      { t: startedAt + 60_000, hr: 74, hrv: 32 },
      { t: startedAt + 100_000, hr: 64, hrv: 52 }
    ],
    metrics: {
      baseHr: 62,
      baseHrv: 58,
      peakHr: 94,
      nadirHrv: 20,
      rise: 32,
      hrr30: 20,
      hrr60: 29,
      hrTau: 24,
      hrvTau: 42,
      hrvRecovery: 0.84,
      elasticity: 0.87,
      lagIndex: 24,
      signedHysteresisArea: 0.12,
      durationLoadS: 30,
      durationRecoveryS: 70
    }
  };
}

test('canPersistHardware and resolveHysteresisProvenance never label simulated or offline data as MEASURED', () => {
  assert.equal(canPersistHardware(true, false), true);
  assert.equal(canPersistHardware(true, true), false);
  assert.equal(canPersistHardware(false, false), false);
  assert.equal(canPersistHardware(undefined, false), false);

  assert.equal(resolveHysteresisProvenance('DIRECT', true, false), 'MEASURED');
  assert.equal(resolveHysteresisProvenance('DIRECT', true, true), 'MODEL');
  assert.equal(resolveHysteresisProvenance('DIRECT', false, false), 'MODEL');
  assert.equal(resolveHysteresisProvenance('DIRECT', undefined, undefined), 'MODEL');
  assert.equal(resolveHysteresisProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolveHysteresisProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
  assert.equal(resolveHysteresisProvenance('EXPLORATORY', true, true), 'EXPLORATORY');
});

test('real-hardware-only persistence blocks all localStorage writes during simulation, disconnect, or SQI gate', () => {
  const mem = createMemoryStorage();
  const ep1 = makeSampleEpisode('ep_1');
  const ep2 = makeSampleEpisode('ep_2', 1_700_000_200_000);

  // Blocked while simulating
  const simRes = persistHardwareEpisodes([ep1], {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(simRes.persisted, false);
  assert.equal(simRes.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Blocked while disconnected
  const offRes = persistHardwareEpisodes([ep1], {
    isConnected: false,
    isSimulating: false,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(offRes.persisted, false);
  assert.equal(offRes.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Blocked while SQI-gated
  const sqiRes = persistHardwareEpisodes([ep1], {
    isConnected: true,
    isSimulating: false,
    sqiGated: true,
    storage: mem.storage
  });
  assert.equal(sqiRes.persisted, false);
  assert.equal(sqiRes.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Succeeds on real connected clean hardware
  const okRes = persistHardwareEpisodes([ep1, ep2], {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(okRes.persisted, true);
  assert.equal(mem.writes, 1);

  // Read-only load performs zero writes and returns valid episodes
  const loaded = readHardwareEpisodes(mem.storage);
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].id, 'ep_1');
  assert.equal(mem.writes, 1);

  // Ghost ID persistence also strictly requires real connected hardware
  const ghostSim = persistHardwareGhostId('ep_1', {
    isConnected: true,
    isSimulating: true,
    storage: mem.storage
  });
  assert.equal(ghostSim.persisted, false);
  assert.equal(mem.writes, 1);

  const ghostOk = persistHardwareGhostId('ep_1', {
    isConnected: true,
    isSimulating: false,
    storage: mem.storage
  });
  assert.equal(ghostOk.persisted, true);
  assert.equal(readHardwareGhostId(mem.storage), 'ep_1');
  assert.equal(mem.writes, 2);

  const ghostClear = persistHardwareGhostId(null, {
    isConnected: true,
    isSimulating: false,
    storage: mem.storage
  });
  assert.equal(ghostClear.persisted, true);
  assert.equal(readHardwareGhostId(mem.storage), null);
  assert.equal(mem.removals, 1);

  // Caps stored count at HYSTERESIS_MAX_STORED_EPISODES
  const many = Array.from({ length: HYSTERESIS_MAX_STORED_EPISODES + 4 }, (_, i) =>
    makeSampleEpisode(`ep_many_${i}`, 1_700_000_000_000 + i * 1000)
  );
  persistHardwareEpisodes(many, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(readHardwareEpisodes(mem.storage).length, HYSTERESIS_MAX_STORED_EPISODES);

  // Corrupt JSON fails gracefully without throwing
  mem.map.set(HYSTERESIS_EPISODES_STORAGE_KEY, '{broken');
  assert.deepEqual(readHardwareEpisodes(mem.storage), []);
  mem.map.set(HYSTERESIS_GHOST_STORAGE_KEY, 'ep_ghost');
  assert.equal(readHardwareGhostId(mem.storage), 'ep_ghost');
});

test('mergeEpisodeLists separates session demo episodes from persisted hardware episodes without duplicates', () => {
  const hw1 = makeSampleEpisode('ep_hw1');
  const hw2 = makeSampleEpisode('ep_hw2');
  const demo1 = makeSampleEpisode('ep_demo1');
  const dup = makeSampleEpisode('ep_hw1');

  const merged = mergeEpisodeLists([hw1, hw2], [demo1, dup], 5);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'ep_demo1');
  assert.equal(merged[0].persisted, false);
  assert.equal(merged[1].id, 'ep_hw1');
  assert.equal(merged[1].persisted, false);
  assert.equal(merged[2].id, 'ep_hw2');
  assert.equal(merged[2].persisted, true);
});

test('evaluateHysteresisQuality gates SQI (>20% artifacts or rejected epoch), tracks warmup, and detects staleness', () => {
  const now = 2_000_000;

  // Warmup half-way by time, full by sample count
  const warm = evaluateHysteresisQuality({
    hasSignal: true,
    phase: 'CALIBRATING',
    restSampleCount: HYSTERESIS_MIN_REST_SAMPLES,
    calibrateElapsedMs: HYSTERESIS_CALIBRATE_MS / 2,
    isConnected: true,
    isSimulating: false,
    lastSampleAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(warm.isCalibrating, true);
  assert.equal(warm.warmupPct, 50);
  assert.equal(warm.warmupRemainingSec, 15);
  assert.equal(warm.sqiGated, false);
  assert.equal(warm.isStale, false);
  assert.equal(warm.canIngestSample, true);

  // Exact 20% threshold does not gate; >20% does gate
  const edgeOk = evaluateHysteresisQuality({
    hasSignal: true,
    phase: 'REST',
    restSampleCount: 20,
    calibrateElapsedMs: HYSTERESIS_CALIBRATE_MS,
    externalArtifactRate: HYSTERESIS_ARTIFACT_GATE_RATE,
    isConnected: true,
    isSimulating: false,
    lastSampleAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(edgeOk.sqiGated, false);

  const noisyProp = evaluateHysteresisQuality({
    hasSignal: true,
    phase: 'REST',
    restSampleCount: 20,
    calibrateElapsedMs: HYSTERESIS_CALIBRATE_MS,
    externalArtifactRate: 0.25,
    isConnected: true,
    isSimulating: false,
    lastSampleAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(noisyProp.sqiGated, true);
  assert.equal(noisyProp.canIngestSample, false);
  assert.equal(noisyProp.canPersistEpisode, false);

  // Diagnostics fallback SQI extraction (readinessArtifacts is 0..100%)
  const diag = {
    readinessArtifacts: 28,
    sanitizerReport: {
      totalRawBeats: 40,
      validNnBeats: 30,
      validEpochPct: 75,
      epochRejected: true,
      typeACount: 2,
      typeBCount: 2,
      splineRepairedCount: 6,
      maxConsecutiveEctopic: 3
    }
  } as DiagnosticsMetrics;
  const diagSqi = extractDiagnosticsSqi(diag);
  assert.equal(diagSqi.epochRejected, true);
  assert.ok(Math.abs(diagSqi.artifactRate - 0.28) < 1e-9);

  const noisyDiag = evaluateHysteresisQuality({
    hasSignal: true,
    phase: 'RECOVERY',
    restSampleCount: 20,
    calibrateElapsedMs: HYSTERESIS_CALIBRATE_MS,
    diagnostics: diag,
    isConnected: true,
    isSimulating: false,
    lastSampleAtMs: now - 500,
    nowMs: now
  });
  assert.equal(noisyDiag.sqiGated, true);
  assert.equal(noisyDiag.canPersistEpisode, false);

  // Stale stream detection (> 8 s) pauses persistence unless frozen
  const stale = evaluateHysteresisQuality({
    hasSignal: true,
    phase: 'REST',
    restSampleCount: 20,
    calibrateElapsedMs: HYSTERESIS_CALIBRATE_MS,
    isConnected: true,
    isSimulating: false,
    lastSampleAtMs: now - (HYSTERESIS_SIGNAL_STALE_MS + 500),
    nowMs: now
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.canPersistEpisode, false);

  const frozenStale = evaluateHysteresisQuality({
    hasSignal: true,
    phase: 'REST',
    restSampleCount: 20,
    calibrateElapsedMs: HYSTERESIS_CALIBRATE_MS,
    isConnected: true,
    isSimulating: false,
    isFrozen: true,
    lastSampleAtMs: now - (HYSTERESIS_SIGNAL_STALE_MS + 5000),
    nowMs: now
  });
  assert.equal(frozenStale.isStale, false);
});

test('detectHistoryTransition handles empty-buffer reset, rolling buffer updates, and shrink resets', () => {
  const empty1 = detectHistoryTransition(null, [], false);
  assert.equal(empty1.transition, 'EMPTY');
  assert.equal(empty1.fingerprint, null);

  const arr1 = [
    { hr: 65, hrv: 50 },
    { hr: 66, hrv: 49 },
    { hr: 67, hrv: 48 }
  ];
  const t1 = detectHistoryTransition(null, arr1, false);
  assert.equal(t1.transition, 'NEW_SAMPLE');
  assert.ok(t1.fingerprint);

  // Same reference is unchanged
  const same = detectHistoryTransition(t1.fingerprint, arr1, true);
  assert.equal(same.transition, 'UNCHANGED');

  // Rolling buffer at fixed cap (same length, new reference) still registers NEW_SAMPLE
  const arrRolling = [
    { hr: 66, hrv: 49 },
    { hr: 67, hrv: 48 },
    { hr: 68, hrv: 47 }
  ];
  const rolling = detectHistoryTransition(t1.fingerprint, arrRolling, false);
  assert.equal(rolling.transition, 'NEW_SAMPLE');

  // Engine reset to shorter buffer registers RESET
  const arrReset = [{ hr: 60, hrv: 55 }];
  const reset = detectHistoryTransition(rolling.fingerprint, arrReset, false);
  assert.equal(reset.transition, 'RESET');

  // Clearing back to empty array triggers EMPTY
  const cleared = detectHistoryTransition(reset.fingerprint, [], false);
  assert.equal(cleared.transition, 'EMPTY');
  assert.equal(cleared.fingerprint, null);
});

test('2D centripetal phase-loop spline smooths cleanly, deduplicates knots, and splits seamlessly at peak', () => {
  const loopPts: TrajPoint[] = [
    { t: 0, hr: 62, hrv: 56 },
    { t: 1000, hr: 62, hrv: 56 }, // duplicate stationary knot
    { t: 2000, hr: 72, hrv: 45 },
    { t: 3000, hr: 84, hrv: 31 },
    { t: 4000, hr: 96, hrv: 22 }, // peak
    { t: 5000, hr: 83, hrv: 24 },
    { t: 6000, hr: 71, hrv: 34 },
    { t: 7000, hr: 64, hrv: 49 }
  ];

  const smoothed = smoothPhaseTrajectory(loopPts, 0.85);
  assert.equal(smoothed.length, loopPts.length);
  // Endpoints anchored exactly
  assert.equal(smoothed[0].hr, 62);
  assert.equal(smoothed[0].hrv, 56);
  assert.equal(smoothed[smoothed.length - 1].hr, 64);
  assert.equal(smoothed[smoothed.length - 1].hrv, 49);

  const spline = buildCentripetalPhaseSpline(loopPts, 6);
  assert.ok(spline.length > loopPts.length);
  for (const pt of spline) {
    assert.ok(Number.isFinite(pt.hr) && pt.hr >= 25 && pt.hr <= 230);
    assert.ok(Number.isFinite(pt.hrv) && pt.hrv >= 0 && pt.hrv <= 400);
  }

  const split = splitEpisodeSplines(loopPts, 4000, 6);
  assert.ok(split.loadSpline.length >= 2);
  assert.ok(split.recoverySpline.length >= 2);
  assert.ok(split.peakPoint);
  // Zero seam gap: last point of load branch equals first point of recovery branch equals peakPoint
  assert.deepEqual(split.loadSpline[split.loadSpline.length - 1], split.peakPoint);
  assert.deepEqual(split.recoverySpline[0], split.peakPoint);

  // Viewport bounds enforce safe spans and include baseline ±2σ
  const bounds = computePhaseViewportBounds(loopPts, loopPts, [], {
    hr: 62,
    hrv: 56,
    hrSd: 2,
    hrvSd: 5,
    n: 25
  });
  assert.ok(bounds.spanHr >= 15);
  assert.ok(bounds.spanHrv >= 20);
  assert.ok(bounds.minHr <= 58 && bounds.maxHr >= 96);
  assert.ok(bounds.minHrv <= 20 && bounds.maxHrv >= 66);

  // Arrows & hover hit-test
  const mapX = (hr: number) => 40 + ((hr - bounds.minHr) / bounds.spanHr) * 300;
  const mapY = (hrv: number) => 20 + 200 - ((hrv - bounds.minHrv) / bounds.spanHrv) * 200;
  const arrows = sampleSplineArrows(split.loadSpline, mapX, mapY, 40);
  assert.ok(arrows.length >= 1);
  for (const a of arrows) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.angle));
  }

  const peakPx = mapX(split.peakPoint.hr);
  const peakPy = mapY(split.peakPoint.hrv);
  const hit = findNearestPhasePoint(
    split.fullSpline,
    peakPx + 1,
    peakPy - 1,
    mapX,
    mapY,
    p => (p.t <= 4000 ? 'LOAD' : 'RECOVERY'),
    15
  );
  assert.ok(hit);
  assert.ok(hit.dist < 5);

  const miss = findNearestPhasePoint(
    split.fullSpline,
    -500,
    -500,
    mapX,
    mapY,
    () => 'TRAIL',
    15
  );
  assert.equal(miss, null);
});

test('end-to-end synthetic episode through hysteresisEngine produces valid split splines and hardware-gated persistence', () => {
  const eng = createEngineState();
  const t0 = 1_700_100_000_000;
  let t = t0;

  // 35 s calm baseline (~64 bpm, ~58 ms RMSSD)
  for (let i = 0; i < 35; i++) {
    pushSample(eng, 64 + Math.sin(i * 0.4), 58 + Math.cos(i * 0.3) * 2, t);
    t += 1000;
  }
  assert.equal(eng.phase, 'REST');
  assert.ok(eng.baseline);

  // 25 s load ramp up to 96 bpm, RMSSD drops to 22 ms
  for (let i = 0; i < 25; i++) {
    const frac = Math.min(1, i / 15);
    pushSample(eng, 64 + 32 * frac, 58 - 36 * frac, t);
    t += 1000;
  }
  assert.equal(eng.phase, 'LOAD');

  // 90 s recovery back down to baseline (HR falls faster than RMSSD -> classic hysteresis loop)
  let completed: HysteresisEpisode | null = null;
  for (let i = 0; i < 90; i++) {
    const hr = 64 + 32 * Math.exp(-i / 20);
    const hrv = 58 - 36 * Math.exp(-i / 42);
    const done = pushSample(eng, hr, hrv, t);
    if (done) {
      completed = done;
      break;
    }
    t += 1000;
  }

  assert.ok(completed, 'Expected episode to auto-complete once HR returns to baseline');
  assert.ok(completed.metrics.elasticity !== null && completed.metrics.elasticity > 0.3);
  assert.ok(completed.metrics.lagIndex !== null && completed.metrics.lagIndex >= 0);

  const splines = splitEpisodeSplines(completed.points, completed.peakAt, 5);
  assert.ok(splines.loadSpline.length >= 2);
  assert.ok(splines.recoverySpline.length >= 2);

  // Persist succeeds only on real hardware
  const mem = createMemoryStorage();
  const blocked = persistHardwareEpisodes([completed], {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(blocked.persisted, false);
  const saved = persistHardwareEpisodes([completed], {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    storage: mem.storage
  });
  assert.equal(saved.persisted, true);
});
