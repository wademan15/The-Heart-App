import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RESILIENCE_BEAT_STALE_MS,
  RESILIENCE_MIN_BAND_N,
  RESILIENCE_MIN_BEATS_REQUIRED,
  RESILIENCE_SIGNAL_STALE_MS,
  RESILIENCE_STORAGE_KEY,
  canPersistResilienceHardware,
  clearStoredResilienceAnchor,
  clearStoredResilienceLog,
  computePersonalBand,
  computeResilienceStageLayout,
  computeResilienceZScore,
  createInitialFlipCounters,
  createInitialResilienceDisplay,
  evaluateResiliencePersistenceGuard,
  evaluateResilienceQuality,
  formatCimvaRisk,
  formatCriticalityRegime,
  formatResilienceLogCsv,
  loadStoredResilience,
  nextResilienceLevel,
  parseStoredResilience,
  persistResilienceAnchor,
  persistResilienceSnapshot,
  prepareCimvaSeries,
  prepareFuzzySeries,
  resolveResilienceBreathContext,
  resolveResilienceProvenance,
  shouldResetResilienceState,
  stepResilienceDisplay
} from '../services/resilienceDsp.ts';
import type { ResilienceLogRecord, StorageLike } from '../services/resilienceDsp.ts';
import type { AdvancedComplexityMetrics, CimvaCsdMetrics, MSEMetrics } from '../types.ts';

function createMemoryStorage(): { storage: StorageLike; writes: number; map: Map<string, string> } {
  const map = new Map<string, string>();
  const state = {
    writes: 0,
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        state.writes++;
        map.set(key, value);
      }
    }
  };
  return state;
}

function makeFullMse(overrides: Partial<MSEMetrics> = {}): MSEMetrics {
  return {
    scales: [1, 2, 3, 4, 5],
    entropy: [1.3, 1.25, 1.2, 1.15, 1.1],
    valid: [true, true, true, true, true],
    ciDefined: true,
    complexityIndex: 6.0,
    surrogateEntropy: [1.8, 1.5, 1.2, 0.9, 0.7],
    surrogateLo: [1.65, 1.35, 1.05, 0.75, 0.55],
    surrogateHi: [1.95, 1.65, 1.35, 1.05, 0.85],
    surrogateValid: [true, true, true, true, true],
    surrogateCount: 19,
    structureP: 0.05,
    scaleSlope: -0.05,
    surrogateSlope: -0.28,
    persistenceP: 0.05,
    beatsUsed: 320,
    artifactPct: 2.5,
    method: 'RCMSE',
    computedAt: 1_700_000_010_000,
    ...overrides
  };
}

test('nextResilienceLevel enforces hysteresis, calibrating guard, and level-4 noise override', () => {
  assert.equal(nextResilienceLevel(2, 1.4, true, false), 0);
  assert.equal(nextResilienceLevel(3, Number.NaN, false, false), 0);
  // Noise-like (unstructured) always takes precedence even with very high entropy
  assert.equal(nextResilienceLevel(3, 2.1, false, true), 4);
  // First classification from level 0 or level 4 adopts immediately
  assert.equal(nextResilienceLevel(0, 0.5, false, false), 1);
  assert.equal(nextResilienceLevel(0, 0.85, false, false), 2);
  assert.equal(nextResilienceLevel(4, 1.25, false, false), 3);

  // Hysteresis prevents flicker near boundaries (0.60 and 1.10 with +-0.06 margin)
  assert.equal(nextResilienceLevel(1, 0.64, false, false), 1);
  assert.equal(nextResilienceLevel(1, 0.67, false, false), 2);
  assert.equal(nextResilienceLevel(2, 1.14, false, false), 2);
  assert.equal(nextResilienceLevel(2, 1.17, false, false), 3);
  assert.equal(nextResilienceLevel(3, 1.06, false, false), 3);
  assert.equal(nextResilienceLevel(3, 1.03, false, false), 2);
  assert.equal(nextResilienceLevel(2, 0.56, false, false), 2);
  assert.equal(nextResilienceLevel(2, 0.53, false, false), 1);
});

test('shouldResetResilienceState detects empty buffers, undefined mse, and sharp beat drops', () => {
  assert.equal(shouldResetResilienceState(0, undefined), false);
  assert.equal(shouldResetResilienceState(150, undefined), true);
  assert.equal(shouldResetResilienceState(150, makeFullMse(), 0), true);
  assert.equal(shouldResetResilienceState(150, makeFullMse({ beatsUsed: 0 })), true);
  assert.equal(shouldResetResilienceState(200, makeFullMse({ beatsUsed: 40 })), true);
  assert.equal(shouldResetResilienceState(200, makeFullMse({ beatsUsed: 190 })), false);
  assert.equal(shouldResetResilienceState(200, makeFullMse({ entropy: [], valid: [] })), true);
  assert.equal(shouldResetResilienceState(200, makeFullMse({ beatsUsed: 205 }), 205), false);
});

test('stepResilienceDisplay smooths RCMSE via EMA, withholds partial CI, settles verdict flips, and freezes under SQI gate', () => {
  const d0 = createInitialResilienceDisplay();
  const f0 = createInitialFlipCounters();

  // Partial scales (only 3 of 5 valid) -> CI must remain null
  const partial = stepResilienceDisplay(
    d0,
    f0,
    makeFullMse({
      entropy: [1.2, 1.1, 1.0, 0, 0],
      valid: [true, true, true, false, false],
      ciDefined: false,
      beatsUsed: 140
    }),
    { nowMs: 1_000 }
  );
  assert.equal(partial.display.ci, null);
  assert.equal(partial.display.level, 0);
  assert.equal(partial.display.entropy[0], 1.2);

  // Full 5 valid scales -> CI becomes defined and level classifies
  const full1 = stepResilienceDisplay(partial.display, partial.flips, makeFullMse(), { nowMs: 6_000 });
  assert.ok(full1.display.ci !== null && full1.display.ci > 5.5);
  assert.equal(full1.display.level, 3);
  assert.equal(full1.display.structured, true);
  assert.equal(full1.display.persistenceSig, true);

  // Single flip to unstructured (p > 0.05) should NOT flip verdict immediately (requires 2 consecutive)
  const flip1 = stepResilienceDisplay(
    full1.display,
    full1.flips,
    makeFullMse({ structureP: 0.4, computedAt: 1_700_000_015_000 }),
    { nowMs: 11_000 }
  );
  assert.equal(flip1.display.structured, true);
  assert.equal(flip1.flips.structured, 1);

  // Second consecutive agreeing update commits the flip -> level 4 (unstructured)
  const flip2 = stepResilienceDisplay(
    flip1.display,
    flip1.flips,
    makeFullMse({ structureP: 0.45, computedAt: 1_700_000_020_000 }),
    { nowMs: 16_000 }
  );
  assert.equal(flip2.display.structured, false);
  assert.equal(flip2.display.level, 4);
  assert.equal(flip2.flips.structured, 0);

  // SQI-gated noisy update freezes displayed curve & level while updating artifactPct
  const gated = stepResilienceDisplay(
    full1.display,
    full1.flips,
    makeFullMse({
      entropy: [2.9, 2.9, 2.9, 2.9, 2.9],
      artifactPct: 34,
      computedAt: 1_700_000_025_000
    }),
    { nowMs: 21_000, sqiGated: true }
  );
  assert.deepEqual(gated.display.entropy, full1.display.entropy);
  assert.equal(gated.display.ci, full1.display.ci);
  assert.equal(gated.display.level, full1.display.level);
  assert.equal(gated.display.artifactPct, 34);

  // Non-finite inputs never poison state
  const safeNan = stepResilienceDisplay(
    full1.display,
    full1.flips,
    makeFullMse({
      entropy: [Number.NaN, Number.POSITIVE_INFINITY, 1.1, 1.0, 0.9],
      valid: [true, true, true, true, true],
      scaleSlope: Number.NaN
    }),
    { nowMs: 26_000 }
  );
  assert.equal(safeNan.display.entropy.every(Number.isFinite), true);
  assert.equal(safeNan.display.ci, null);
});

test('evaluateResilienceQuality enforces warmup stages, >20% SQI gate, epochRejected, and staleness', () => {
  const now = 200_000;

  // Empty waiting state
  const waiting = evaluateResilienceQuality({
    beats: 0,
    valid: [false, false, false, false, false],
    lastUpdateWallMs: 0,
    nowMs: now
  });
  assert.equal(waiting.warmupStage, 'WAITING');
  assert.equal(waiting.hasSignal, false);
  assert.equal(waiting.warmupPct, 0);

  // Collecting (< 120 beats)
  const collecting = evaluateResilienceQuality({
    beats: 60,
    valid: [false, false, false, false, false],
    lastUpdateWallMs: now - 1000,
    nowMs: now,
    isConnected: true
  });
  assert.equal(collecting.warmupStage, 'COLLECTING');
  assert.equal(collecting.beatsNeeded, RESILIENCE_MIN_BEATS_REQUIRED - 60);
  assert.ok(collecting.warmupPct > 30 && collecting.warmupPct < 45);
  assert.equal(collecting.isHardwareLive, true);

  // Partial scales (>= 120 beats, 3/5 scales defined)
  const partial = evaluateResilienceQuality({
    beats: 180,
    valid: [true, true, true, false, false],
    lastUpdateWallMs: now - 2000,
    nowMs: now,
    isConnected: true
  });
  assert.equal(partial.warmupStage, 'PARTIAL_SCALES');
  assert.equal(partial.validScales, 3);
  assert.ok(partial.warmupPct >= 75 && partial.warmupPct < 100);

  // Ready on live hardware
  const ready = evaluateResilienceQuality({
    beats: 300,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - 2000,
    lastBeatTime: now - 800,
    nowMs: now,
    isConnected: true,
    isSimulating: false,
    artifactRate: 0.08,
    internalArtifactPct: 4
  });
  assert.equal(ready.warmupStage, 'READY');
  assert.equal(ready.warmupPct, 100);
  assert.equal(ready.sqiGated, false);
  assert.equal(ready.isHardwareLive, true);

  // External >20% artifact rate gates SQI
  const extNoisy = evaluateResilienceQuality({
    beats: 300,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - 1000,
    nowMs: now,
    artifactRate: 0.25,
    isConnected: true
  });
  assert.equal(extNoisy.sqiGated, true);
  assert.equal(extNoisy.effectiveArtifactPct, 25);

  // Internal MSE artifactPct > 20% also gates SQI
  const intNoisy = evaluateResilienceQuality({
    beats: 300,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - 1000,
    nowMs: now,
    internalArtifactPct: 23.5,
    isConnected: true
  });
  assert.equal(intNoisy.sqiGated, true);

  // epochRejected alone gates SQI
  const epochGate = evaluateResilienceQuality({
    beats: 300,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - 1000,
    nowMs: now,
    epochRejected: true,
    isConnected: true
  });
  assert.equal(epochGate.sqiGated, true);

  // Stale MSE update (> 12s) drops freshness
  const staleMse = evaluateResilienceQuality({
    beats: 300,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - RESILIENCE_SIGNAL_STALE_MS - 500,
    nowMs: now,
    isConnected: true
  });
  assert.equal(staleMse.isSignalFresh, false);
  assert.equal(staleMse.warmupStage, 'WAITING');
  assert.equal(staleMse.isHardwareLive, false);

  // Stale lastBeatTime (> 8s) drops freshness
  const staleBeat = evaluateResilienceQuality({
    beats: 300,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - 1000,
    lastBeatTime: now - RESILIENCE_BEAT_STALE_MS - 500,
    nowMs: now,
    isConnected: true
  });
  assert.equal(staleBeat.isSignalFresh, false);

  // Frozen preserves freshness for visual inspection
  const frozenStale = evaluateResilienceQuality({
    beats: 300,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - 60_000,
    nowMs: now,
    isFrozen: true
  });
  assert.equal(frozenStale.isSignalFresh, true);

  // Legacy producer with all 5 scales valid but beats=0 still resolves READY
  const legacyReady = evaluateResilienceQuality({
    beats: 0,
    valid: [true, true, true, true, true],
    lastUpdateWallMs: now - 500,
    nowMs: now
  });
  assert.equal(legacyReady.warmupStage, 'READY');
  assert.equal(legacyReady.warmupPct, 100);
});

test('canPersistResilienceHardware, persistence guard, and provenance never treat simulation or disconnected as MEASURED or persistable', () => {
  assert.equal(canPersistResilienceHardware(true, false), true);
  assert.equal(canPersistResilienceHardware(true, true), false);
  assert.equal(canPersistResilienceHardware(false, false), false);
  assert.equal(canPersistResilienceHardware(undefined, false), false);

  assert.equal(resolveResilienceProvenance('DIRECT_SIGNAL', true, false), 'MEASURED');
  assert.equal(resolveResilienceProvenance('DIRECT_SIGNAL', true, true), 'MODEL');
  assert.equal(resolveResilienceProvenance('DIRECT_SIGNAL', false, false), 'MODEL');
  assert.equal(resolveResilienceProvenance('DIRECT_SIGNAL', undefined, false), 'MODEL');
  assert.equal(resolveResilienceProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolveResilienceProvenance('EXPLORATORY', true, false), 'EXPLORATORY');

  const okBase = {
    isConnected: true,
    isSimulating: false,
    isSignalFresh: true,
    sqiGated: false,
    ciDefined: true,
    unstructured: false
  };
  assert.deepEqual(evaluateResiliencePersistenceGuard(okBase), { allowed: true, reason: 'OK' });
  assert.deepEqual(evaluateResiliencePersistenceGuard({ ...okBase, isSimulating: true }), {
    allowed: false,
    reason: 'SIMULATING'
  });
  assert.deepEqual(evaluateResiliencePersistenceGuard({ ...okBase, isConnected: false }), {
    allowed: false,
    reason: 'DISCONNECTED'
  });
  assert.deepEqual(evaluateResiliencePersistenceGuard({ ...okBase, isSignalFresh: false }), {
    allowed: false,
    reason: 'STALE_SIGNAL'
  });
  assert.deepEqual(evaluateResiliencePersistenceGuard({ ...okBase, sqiGated: true }), {
    allowed: false,
    reason: 'SQI_GATED'
  });
  assert.deepEqual(evaluateResiliencePersistenceGuard({ ...okBase, ciDefined: false }), {
    allowed: false,
    reason: 'WARMUP'
  });
  assert.deepEqual(evaluateResiliencePersistenceGuard({ ...okBase, unstructured: true }), {
    allowed: false,
    reason: 'UNSTRUCTURED'
  });
});

test('hardware-only persistence strictly blocks localStorage writes during simulation, disconnect, or SQI gate', () => {
  const mem = createMemoryStorage();
  const initial = loadStoredResilience(mem.storage);
  assert.equal(initial.anchor, null);
  assert.equal(initial.log.length, 0);

  const sampleAnchor = { entropy: [1.3, 1.25, 1.2, 1.15, 1.1], ci: 6.0, ts: 1_700_000_000_000 };
  const sampleRecord: ResilienceLogRecord = {
    ts: 1_700_000_000_000,
    ci: 6.0,
    meanSe: 1.2,
    persistence: 0.23,
    beats: 320
  };

  // Blocked while simulating
  const simAnchor = persistResilienceAnchor(
    initial,
    sampleAnchor,
    { isConnected: true, isSimulating: true, isSignalFresh: true, sqiGated: false, ciDefined: true, unstructured: false },
    mem.storage
  );
  assert.equal(simAnchor.persisted, false);
  assert.equal(simAnchor.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Blocked while disconnected
  const offSnap = persistResilienceSnapshot(
    initial,
    sampleRecord,
    { isConnected: false, isSimulating: false, isSignalFresh: true, sqiGated: false, ciDefined: true, unstructured: false },
    mem.storage
  );
  assert.equal(offSnap.persisted, false);
  assert.equal(offSnap.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Blocked while SQI-gated
  const noisySnap = persistResilienceSnapshot(
    initial,
    sampleRecord,
    { isConnected: true, isSimulating: false, isSignalFresh: true, sqiGated: true, ciDefined: true, unstructured: false },
    mem.storage
  );
  assert.equal(noisySnap.persisted, false);
  assert.equal(noisySnap.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Succeeds on connected, clean hardware
  const okAnchor = persistResilienceAnchor(
    initial,
    sampleAnchor,
    { isConnected: true, isSimulating: false, isSignalFresh: true, sqiGated: false, ciDefined: true, unstructured: false },
    mem.storage
  );
  assert.equal(okAnchor.persisted, true);
  assert.equal(mem.writes, 1);

  const okSnap = persistResilienceSnapshot(
    okAnchor.stored,
    sampleRecord,
    { isConnected: true, isSimulating: false, isSignalFresh: true, sqiGated: false, ciDefined: true, unstructured: false },
    mem.storage
  );
  assert.equal(okSnap.persisted, true);
  assert.equal(mem.writes, 2);

  // Reload parses persisted data cleanly
  const reloaded = loadStoredResilience(mem.storage);
  assert.equal(reloaded.anchor?.ci, 6.0);
  assert.equal(reloaded.log.length, 1);
  assert.equal(reloaded.log[0].ci, 6.0);

  // Explicit clear updates storage
  const afterClearAnchor = clearStoredResilienceAnchor(reloaded, mem.storage);
  assert.equal(afterClearAnchor.anchor, null);
  const afterClearLog = clearStoredResilienceLog(afterClearAnchor, mem.storage);
  assert.equal(afterClearLog.log.length, 0);
  assert.ok(mem.map.has(RESILIENCE_STORAGE_KEY));

  // Malformed JSON never throws
  assert.deepEqual(parseStoredResilience('{bad json'), { anchor: null, log: [] });
  const filtered = parseStoredResilience(
    JSON.stringify({
      anchor: { entropy: [1, 2], ci: 3, ts: 100 }, // wrong length -> dropped
      log: [sampleRecord, { ts: 0, ci: -5, meanSe: 0, beats: 10 }, null]
    })
  );
  assert.equal(filtered.anchor, null);
  assert.equal(filtered.log.length, 1);
});

test('personal band, z-score, and CSV export compute accurate statistics', () => {
  const shortLog: ResilienceLogRecord[] = [
    { ts: 1000, ci: 5.0, meanSe: 1.0, persistence: 0.1, beats: 300 },
    { ts: 2000, ci: 6.0, meanSe: 1.2, persistence: 0.2, beats: 320 }
  ];
  assert.equal(computePersonalBand(shortLog), null);
  assert.equal(computeResilienceZScore(6.0, null), null);

  const fullLog: ResilienceLogRecord[] = [
    { ts: 1_700_000_001_000, ci: 5.0, meanSe: 1.0, persistence: 0.1, beats: 300 },
    { ts: 1_700_000_002_000, ci: 5.5, meanSe: 1.1, persistence: 0.12, beats: 310 },
    { ts: 1_700_000_003_000, ci: 6.0, meanSe: 1.2, persistence: 0.15, beats: 320, auto: true },
    { ts: 1_700_000_004_000, ci: 6.5, meanSe: 1.3, persistence: 0.18, beats: 330 },
    { ts: 1_700_000_005_000, ci: 7.0, meanSe: 1.4, persistence: null, beats: 340 }
  ];
  assert.equal(fullLog.length, RESILIENCE_MIN_BAND_N);
  const band = computePersonalBand(fullLog)!;
  assert.equal(band.n, 5);
  assert.ok(Math.abs(band.mean - 6.0) < 1e-9);
  // Sample SD of [5.0, 5.5, 6.0, 6.5, 7.0] = sqrt(2.5 / 4) = sqrt(0.625) = 0.7905694...
  assert.ok(Math.abs(band.sd - Math.sqrt(0.625)) < 1e-9);

  const z = computeResilienceZScore(6.0 + Math.sqrt(0.625), band)!;
  assert.ok(Math.abs(z - 1.0) < 1e-9);

  const csv = formatResilienceLogCsv(fullLog);
  const lines = csv.split('\n');
  assert.equal(lines.length, 6);
  assert.ok(lines[0].includes('complexity_index'));
  assert.ok(lines[3].endsWith(',AUTO'));
  assert.ok(lines[1].endsWith(',MANUAL'));
});

test('resolveResilienceBreathContext prioritizes central Breath Pacer, falls back to Chest ACC, and never fabricates pace', () => {
  const fromBridge = resolveResilienceBreathContext({
    bridgeRunning: true,
    bridgeRateBpm: 5.5,
    bridgePhaseLabel: 'Exhale',
    bridgeOrbScale: 0.65,
    chestRespBpm: 13
  });
  assert.equal(fromBridge.source, 'PACER');
  assert.equal(fromBridge.isPaced, true);
  assert.equal(fromBridge.rateBpm, 5.5);
  assert.ok(Math.abs((fromBridge.normalizedSwell ?? 0) - 0.5) < 1e-6);

  const fromProps = resolveResilienceBreathContext({
    isPacerRunning: true,
    pacerPhase: 'Hold (Full)',
    pacerProgress: 0.5,
    breathConfig: { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 }
  });
  assert.equal(fromProps.source, 'PACER');
  assert.equal(fromProps.isPaced, true);
  assert.equal(fromProps.rateBpm, 6.0);
  assert.equal(fromProps.normalizedSwell, 1);

  const fromAcc = resolveResilienceBreathContext({
    isPacerRunning: false,
    chestRespBpm: 11.4
  });
  assert.equal(fromAcc.source, 'CHEST_ACC');
  assert.equal(fromAcc.isPaced, false);
  assert.equal(fromAcc.rateBpm, 11.4);

  const none = resolveResilienceBreathContext({
    isPacerRunning: false,
    chestRespBpm: 0
  });
  assert.equal(none.source, 'NONE');
  assert.equal(none.isPaced, false);
  assert.equal(none.rateBpm, null);
});

test('computeResilienceStageLayout prevents panel overlaps on desktop and narrow mobile viewports', () => {
  // Desktop SPLIT (side-by-side)
  const wideSplit = computeResilienceStageLayout(720, 224, 'SPLIT');
  assert.equal(wideSplit.stacked, false);
  assert.ok(wideSplit.divider !== null);
  assert.ok(wideSplit.primary.x + wideSplit.primary.w < wideSplit.divider.x1);
  assert.ok(wideSplit.secondary.x > wideSplit.divider.x1);
  assert.ok(wideSplit.secondary.x + wideSplit.secondary.w <= 720);

  // Mobile SPLIT (stacked vertically)
  const narrowSplit = computeResilienceStageLayout(340, 320, 'SPLIT');
  assert.equal(narrowSplit.stacked, true);
  assert.ok(narrowSplit.divider !== null);
  assert.ok(narrowSplit.primary.footerY < narrowSplit.divider.y1);
  assert.ok(narrowSplit.secondary.headerY > narrowSplit.divider.y1);
  assert.ok(narrowSplit.secondary.y + narrowSplit.secondary.h <= 320);

  // Mobile FUZZY_CSD (stacked vertically)
  const narrowFuzzy = computeResilienceStageLayout(360, 320, 'FUZZY_CSD');
  assert.equal(narrowFuzzy.stacked, true);
  assert.ok(narrowFuzzy.divider !== null);
  assert.ok(narrowFuzzy.primary.y + narrowFuzzy.primary.h < narrowFuzzy.divider.y1);
  assert.ok(narrowFuzzy.secondary.y > narrowFuzzy.secondary.headerY);

  // Single-panel CURVE
  const curve = computeResilienceStageLayout(600, 224, 'CURVE');
  assert.equal(curve.stacked, false);
  assert.equal(curve.divider, null);
  assert.ok(curve.primary.w > 500);
});

test('prepareFuzzySeries, prepareCimvaSeries, and tri-lens formatters handle NaNs and all regimes cleanly', () => {
  const adv: AdvancedComplexityMetrics = {
    ready: true,
    fuzzyScales: Array.from({ length: 20 }, (_, i) => i + 1),
    fuzzyEntropy: [1.4, 1.3, 1.2, 1.1, 1.0, 0.95, Number.NaN, 0.85],
    fuzzyArea1to5: 6.0,
    fuzzyArea6to20: 1.8,
    pd2Median: 3.1,
    pd2Min: 2.2,
    pd2Max: 3.8,
    nonGaussianityLambda25: 0.42,
    fatTailBurstFlag: false,
    spectralSlopeBeta: -1.08,
    criticalityRegime: 'PINK_CRITICAL'
  };
  const fz = prepareFuzzySeries(adv);
  assert.equal(fz.ready, true);
  assert.equal(fz.validCount, 7);
  assert.equal(fz.valid[6], false);
  assert.equal(fz.hasScale6Plus, true);
  assert.equal(fz.area1to5, 6.0);

  const csd: CimvaCsdMetrics = {
    ready: true,
    windowMinutes: 10,
    stepMinutes: 2,
    lag1Autocorr: 0.72,
    varianceShiftPct: 14,
    skewnessShift: 0.12,
    flickeringIndex: 8,
    postPerturbationRecoveryRate: 78,
    weberFastRecovery: true,
    csdRiskLevel: 'EARLY_WARNING',
    baselineCapturedAt: null,
    personalRmssdDeltaPct: null,
    personalAcDeltaPct: null,
    windowsCount: 3,
    history: [
      { ts: 1000, meanRr: 850, rmssd: 45, lag1Ac: 0.55, variance: 900, skewness: 0.1, flickering: 5 },
      { ts: 2000, meanRr: 840, rmssd: 42, lag1Ac: 0.68, variance: 1000, skewness: 0.2, flickering: 7 },
      { ts: 3000, meanRr: 830, rmssd: 39, lag1Ac: 0.72, variance: 1100, skewness: 0.25, flickering: 8 }
    ]
  };
  const cm = prepareCimvaSeries(csd);
  assert.equal(cm.ready, true);
  assert.equal(cm.count, 3);
  assert.ok(Math.abs(cm.latestAc - 0.72) < 1e-6);

  const risks: CimvaCsdMetrics['csdRiskLevel'][] = ['STABLE', 'EARLY_WARNING', 'TIPPING_RISK', 'CALIBRATING'];
  const regimes: AdvancedComplexityMetrics['criticalityRegime'][] = [
    'PINK_CRITICAL',
    'BROWN_RIGID',
    'WHITE_ERRATIC',
    'CALIBRATING'
  ];
  for (const lens of ['INTUITIVE', 'CLASSICAL', 'FRONTIER'] as const) {
    for (const r of risks) {
      const label = formatCimvaRisk(r, lens);
      assert.ok(label.length > 0);
      assert.equal(label.includes('_'), false);
    }
    for (const reg of regimes) {
      const label = formatCriticalityRegime(reg, lens);
      assert.ok(label.length > 0);
      assert.equal(label.includes('_'), false);
    }
  }
});
