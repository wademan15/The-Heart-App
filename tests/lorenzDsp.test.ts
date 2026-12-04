import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTakens,
  computeTakensInfoFlow,
  MIN_ANALYSIS_BEATS,
  updateViewFrame
} from '../services/takensAnalytics.ts';
import {
  LORENZ_BASELINE_STORAGE_KEY,
  LORENZ_CAGE,
  LORENZ_KNEE,
  LORENZ_MAX_POINTS,
  LORENZ_SIGNAL_STALE_MS,
  LORENZ_SOFT_LIMIT,
  buildLorenzDiagnosticCurves,
  buildLorenzPointCloud,
  canPersistLorenzHardware,
  clearSavedLorenzBaseline,
  detectLorenzBufferChange,
  evaluateLorenzQuality,
  extractLorenzRrSeries,
  findNearestProjectedPoint,
  fingerprintRrSeries,
  mapLorenzAudioParams,
  persistLorenzHardwareBaseline,
  readSavedLorenzBaseline,
  resolveLorenzProvenance,
  type LorenzTripletPoint,
  type StorageLike
} from '../services/lorenzDsp.ts';
import { softCompress } from '../services/takensAnalytics.ts';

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

function synthRsaRr(n: number, meanMs = 880, ampMs = 65): number[] {
  const rr: number[] = [];
  for (let i = 0; i < n; i++) {
    rr.push(meanMs + ampMs * Math.sin((2 * Math.PI * i) / 10));
  }
  return rr;
}

function toTriplets(rr: number[]): LorenzTripletPoint[] {
  const pts: LorenzTripletPoint[] = [];
  for (let i = 0; i < rr.length - 2; i++) {
    pts.push({ x: rr[i], y: rr[i + 1], z: rr[i + 2] });
  }
  return pts;
}

test('canPersistLorenzHardware and resolveLorenzProvenance never label simulated or disconnected streams as MEASURED', () => {
  assert.equal(canPersistLorenzHardware(true, false), true);
  assert.equal(canPersistLorenzHardware(true, true), false);
  assert.equal(canPersistLorenzHardware(false, false), false);
  assert.equal(canPersistLorenzHardware(undefined, false), false);

  assert.equal(resolveLorenzProvenance('EMPIRICAL', true, false), 'MEASURED');
  assert.equal(resolveLorenzProvenance('EMPIRICAL', true, true), 'MODEL');
  assert.equal(resolveLorenzProvenance('EMPIRICAL', false, false), 'MODEL');
  assert.equal(resolveLorenzProvenance('EMPIRICAL', undefined, undefined), 'MODEL');
  assert.equal(resolveLorenzProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolveLorenzProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
});

test('real-hardware-only baseline persistence blocks all writes while simulating, disconnected, SQI-gated, stale, or warming up', () => {
  const mem = createMemoryStorage();
  const sampleRr = synthRsaRr(96);

  const simRes = persistLorenzHardwareBaseline(
    { rr: sampleRr, tau: 2, d2: 1.35, savedAt: 1700000000000 },
    { isConnected: true, isSimulating: true, sqiGated: false, isStale: false, ready: true, storage: mem.storage }
  );
  assert.equal(simRes.persisted, false);
  assert.equal(simRes.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  const offRes = persistLorenzHardwareBaseline(
    { rr: sampleRr, tau: 2, d2: 1.35, savedAt: 1700000000000 },
    { isConnected: false, isSimulating: false, sqiGated: false, isStale: false, ready: true, storage: mem.storage }
  );
  assert.equal(offRes.persisted, false);
  assert.equal(offRes.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  const sqiRes = persistLorenzHardwareBaseline(
    { rr: sampleRr, tau: 2, d2: 1.35, savedAt: 1700000000000 },
    { isConnected: true, isSimulating: false, sqiGated: true, isStale: false, ready: true, storage: mem.storage }
  );
  assert.equal(sqiRes.persisted, false);
  assert.equal(sqiRes.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  const staleRes = persistLorenzHardwareBaseline(
    { rr: sampleRr, tau: 2, d2: 1.35, savedAt: 1700000000000 },
    { isConnected: true, isSimulating: false, sqiGated: false, isStale: true, ready: true, storage: mem.storage }
  );
  assert.equal(staleRes.persisted, false);
  assert.equal(staleRes.reason, 'STALE');
  assert.equal(mem.writes, 0);

  const warmRes = persistLorenzHardwareBaseline(
    { rr: sampleRr, tau: 2, d2: null, savedAt: 1700000000000 },
    { isConnected: true, isSimulating: false, sqiGated: false, isStale: false, ready: false, storage: mem.storage }
  );
  assert.equal(warmRes.persisted, false);
  assert.equal(warmRes.reason, 'WARMUP');
  assert.equal(mem.writes, 0);

  // Connected real hardware, clean SQI, fresh, ready -> persists and round-trips
  const okRes = persistLorenzHardwareBaseline(
    { rr: synthRsaRr(320), tau: 2, d2: 1.3456, savedAt: 1700000000000 },
    { isConnected: true, isSimulating: false, sqiGated: false, isStale: false, ready: true, storage: mem.storage }
  );
  assert.equal(okRes.persisted, true);
  assert.equal(mem.writes, 1);

  const loaded = readSavedLorenzBaseline(mem.storage);
  assert.ok(loaded);
  assert.equal(loaded.rr.length, LORENZ_MAX_POINTS);
  assert.equal(loaded.tau, 2);
  assert.equal(loaded.d2, 1.346);
  assert.equal(loaded.persisted, true);

  // Refuses clearing storage while simulating
  assert.equal(clearSavedLorenzBaseline({ isConnected: true, isSimulating: true, storage: mem.storage }), false);
  assert.equal(mem.removals, 0);

  // Clears cleanly on live connected hardware
  assert.equal(clearSavedLorenzBaseline({ isConnected: true, isSimulating: false, storage: mem.storage }), true);
  assert.equal(mem.removals, 1);
  assert.equal(readSavedLorenzBaseline(mem.storage), null);

  // Defensively rejects corrupt JSON
  mem.map.set(LORENZ_BASELINE_STORAGE_KEY, '{bad json');
  assert.equal(readSavedLorenzBaseline(mem.storage), null);
});

test('extractLorenzRrSeries reconstructs clean triplets and preserves Kamath SQI diagnostics on corrupted windows', () => {
  assert.deepEqual(extractLorenzRrSeries([]).rr, []);

  const clean = synthRsaRr(90);
  const resClean = extractLorenzRrSeries(toTriplets(clean));
  assert.equal(resClean.rawCount, 90);
  assert.equal(resClean.rr.length, 90);
  assert.equal(resClean.localEpochRejected, false);
  assert.ok(resClean.localArtifactRate <= 0.05);

  // Inject severe bursts of missed-trigger / ectopic spikes (>25% corrupted beats)
  const noisy = synthRsaRr(80);
  for (let i = 10; i < 65; i += 3) {
    noisy[i] = i % 2 === 0 ? 1760 : 340;
  }
  const resNoisy = extractLorenzRrSeries(toTriplets(noisy));
  assert.ok(resNoisy.repairedCount > 0, 'Kamath should detect/repair injected spikes');
  assert.ok(
    resNoisy.localArtifactRate > 0.2 || resNoisy.localEpochRejected,
    'Severely corrupted window must trigger local SQI diagnostics'
  );
});

test('detectLorenzBufferChange identifies EMPTY, RESET, UNCHANGED, and NEW_BEAT across growing and rolling windows', () => {
  const rrA = synthRsaRr(40);
  const fpA = fingerprintRrSeries(rrA);
  assert.equal(detectLorenzBufferChange(fpA, null), 'EMPTY');
  assert.equal(detectLorenzBufferChange(null, fpA), 'RESET');
  assert.equal(detectLorenzBufferChange(fpA, fingerprintRrSeries(rrA)), 'UNCHANGED');

  // Single beat appended
  const rrAPlus1 = [...rrA, 892];
  assert.equal(detectLorenzBufferChange(fpA, fingerprintRrSeries(rrAPlus1)), 'NEW_BEAT');

  // Fixed-capacity rolling window shifted by 1 beat
  const rrRolled = [...rrA.slice(1), 895];
  assert.equal(detectLorenzBufferChange(fpA, fingerprintRrSeries(rrRolled)), 'NEW_BEAT');

  // Stream shrunk / reset on disconnect or preset change
  const rrShort = synthRsaRr(12, 720, 30);
  assert.equal(detectLorenzBufferChange(fpA, fingerprintRrSeries(rrShort)), 'RESET');

  // Same length but completely different stream (e.g. simulator preset switch)
  const rrOther = synthRsaRr(40, 620, 15);
  assert.equal(detectLorenzBufferChange(fpA, fingerprintRrSeries(rrOther)), 'RESET');
});

test('evaluateLorenzQuality enforces warmup, >20% SQI gate, and 8 s staleness watchdog', () => {
  const warmup = evaluateLorenzQuality({
    beatsAvailable: 32,
    rawCount: 32,
    vectorsAvailable: 30,
    analysisReady: false,
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: 10_000,
    nowMs: 11_000
  });
  assert.equal(warmup.hasSignal, true);
  assert.equal(warmup.ready, false);
  assert.equal(warmup.warmupPct, 50);
  assert.equal(warmup.beatsRemaining, MIN_ANALYSIS_BEATS - 32);
  assert.equal(warmup.sqiGated, false);
  assert.equal(warmup.isStale, false);
  assert.equal(warmup.canUpdateState, false);
  assert.equal(warmup.canFreezeBaseline, true);

  // External artifact rate > 0.20 triggers SQI gate
  const gated = evaluateLorenzQuality({
    beatsAvailable: 96,
    rawCount: 96,
    vectorsAvailable: 92,
    analysisReady: true,
    externalArtifactRate: 0.24,
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: 10_000,
    nowMs: 11_000
  });
  assert.equal(gated.sqiGated, true);
  assert.equal(gated.canRunAnalysis, false);
  assert.equal(gated.canUpdateState, false);
  assert.equal(gated.canFreezeBaseline, false);

  // Stale stream (>8 s since last beat) pauses state updates & baseline freezing
  const stale = evaluateLorenzQuality({
    beatsAvailable: 96,
    rawCount: 96,
    vectorsAvailable: 92,
    analysisReady: true,
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: 10_000,
    nowMs: 10_000 + LORENZ_SIGNAL_STALE_MS + 500
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.canUpdateState, false);
  assert.equal(stale.canFreezeBaseline, false);
});

test('buildLorenzPointCloud and findNearestProjectedPoint align 1:1 with infoFlow and stay bounded', () => {
  const rr = synthRsaRr(128, 860, 70);
  rr[60] = 1280; // Deliberate outlier beyond 97th percentile scale
  const frame = updateViewFrame(null, rr);
  const infoFlow = computeTakensInfoFlow(rr, 2, 40);
  const cloud = buildLorenzPointCloud(rr, 2, frame, 'infoFlow', infoFlow);

  assert.equal(cloud.n, 124);
  assert.ok(cloud.outlierCount >= 1);
  for (let i = 0; i < cloud.n; i++) {
    assert.ok(Math.abs(cloud.xs[i]) <= LORENZ_SOFT_LIMIT + 1e-6);
    assert.ok(Math.abs(cloud.ys[i]) <= LORENZ_SOFT_LIMIT + 1e-6);
    assert.ok(Math.abs(cloud.zs[i]) <= LORENZ_SOFT_LIMIT + 1e-6);
  }

  // Dark & light RGB buffers are distinct and valid 0..255
  let differs = false;
  for (let i = 0; i < cloud.rgbDark.length; i++) {
    if (cloud.rgbDark[i] !== cloud.rgbLight[i]) {
      differs = true;
      break;
    }
  }
  assert.equal(differs, true);

  // Hit-test exact projection of vector 20 in xy (lagMul=1) and xz (lagMul=2)
  const rect = { x0: 50, y0: 12, size: 220 };
  const toU = (v: number) =>
    softCompress(((v - frame.centre) / frame.scale) * LORENZ_KNEE, LORENZ_KNEE, LORENZ_SOFT_LIMIT);
  const tx = rect.x0 + ((toU(cloud.rawX[20]) + LORENZ_CAGE) / (2 * LORENZ_CAGE)) * rect.size;
  const ty =
    rect.y0 + rect.size - ((toU(cloud.rawY[20]) + LORENZ_CAGE) / (2 * LORENZ_CAGE)) * rect.size;
  const hit = findNearestProjectedPoint(cloud, 1, frame, rect, tx, ty, 12, infoFlow);
  assert.ok(hit);
  assert.equal(Math.round(hit.rrA), Math.round(cloud.rawX[20]));
  assert.equal(Math.round(hit.rrB), Math.round(cloud.rawY[20]));
  assert.ok(hit.alphaI !== null);
  assert.ok(hit.deltaI !== null);

  // Far outside plot returns null
  assert.equal(findNearestProjectedPoint(cloud, 1, frame, rect, -500, -500, 12, infoFlow), null);

  // Empty slice produces clean zero-length cloud
  const emptyCloud = buildLorenzPointCloud([], 1, frame, 'age', undefined);
  assert.equal(emptyCloud.n, 0);
  assert.equal(emptyCloud.outlierCount, 0);
});

test('buildLorenzDiagnosticCurves extracts real G-P scaling, AMI, and Rosenstein curves only after warmup', () => {
  const shortAnalysis = analyzeTakens(synthRsaRr(32), 128, 'auto');
  const shortCurves = buildLorenzDiagnosticCurves(shortAnalysis);
  assert.equal(shortCurves.ready, false);
  assert.equal(shortCurves.gpLogR.length, 0);
  assert.equal(shortCurves.amiLags.length, 0);

  const fullAnalysis = analyzeTakens(synthRsaRr(128, 880, 65), 128, 'auto');
  const fullCurves = buildLorenzDiagnosticCurves(fullAnalysis);
  assert.equal(fullCurves.ready, true);
  assert.ok(fullCurves.gpLogR.length >= 6);
  assert.equal(fullCurves.gpLogR.length, fullCurves.gpLogC.length);
  assert.ok(fullCurves.d2Slope !== null && fullCurves.d2Slope > 0 && fullCurves.d2Slope <= 3);
  assert.ok(fullCurves.amiLags.length >= 6);
  assert.equal(fullCurves.chosenTau, fullAnalysis.tau);
});

test('mapLorenzAudioParams stays neutral during warmup/SQI gate and blooms for clean low-D2 orbits', () => {
  const neutralWarmup = mapLorenzAudioParams({
    d2: 1.2,
    predictability: 0.9,
    netInfoFlow: -0.5,
    state: 'ORBIT',
    ready: false,
    sqiGated: false
  });
  const neutralSqi = mapLorenzAudioParams({
    d2: 1.2,
    predictability: 0.9,
    netInfoFlow: -0.5,
    state: 'ORBIT',
    ready: true,
    sqiGated: true
  });
  assert.deepEqual(neutralWarmup, neutralSqi);

  const orbitParams = mapLorenzAudioParams({
    d2: 1.25,
    predictability: 0.85,
    netInfoFlow: -0.45,
    state: 'ORBIT',
    ready: true,
    sqiGated: false
  });
  const diffuseParams = mapLorenzAudioParams({
    d2: 2.6,
    predictability: 0.1,
    netInfoFlow: 0.4,
    state: 'DIFFUSE',
    ready: true,
    sqiGated: false
  });

  assert.ok(orbitParams.warmth > diffuseParams.warmth + 0.35);
  assert.ok(orbitParams.detuneHz < diffuseParams.detuneHz);
  assert.ok(orbitParams.filterHz > diffuseParams.filterHz + 150);
});
