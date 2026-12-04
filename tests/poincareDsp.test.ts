import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzePoincare } from '../services/poincareAnalysis.ts';
import {
  POINCARE_BASELINE_STORAGE_KEY,
  POINCARE_MIN_ELLIPSE_PAIRS,
  POINCARE_MIN_EXTENDED_PAIRS,
  POINCARE_SIGNAL_STALE_MS,
  canPersistHardware,
  clampClassicViewport,
  computeBaselineDeltaPct,
  computeClassicTargetBounds,
  computeMultilagLayout,
  computePoincareEnrichment,
  detectRrBufferChange,
  evaluatePoincareQuality,
  formatEspererMorphology,
  persistHardwareRestBaseline,
  persistHardwareSessionDraft,
  promoteHardwareDraft,
  readPoincareBaselines,
  resolvePoincareProvenance
} from '../services/poincareDsp.ts';
import type { StorageLike } from '../services/poincareDsp.ts';
import type { EspererMorphologyClass } from '../types.ts';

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

function synthRsaRr(n: number, meanMs = 880, ampMs = 65): number[] {
  const rr: number[] = [];
  for (let i = 0; i < n; i++) {
    rr.push(meanMs + ampMs * Math.sin((2 * Math.PI * i) / 10));
  }
  return rr;
}

test('canPersistHardware and resolvePoincareProvenance never treat simulated or disconnected streams as MEASURED', () => {
  assert.equal(canPersistHardware(true, false), true);
  assert.equal(canPersistHardware(true, true), false);
  assert.equal(canPersistHardware(false, false), false);
  assert.equal(canPersistHardware(undefined, false), false);

  assert.equal(resolvePoincareProvenance('GEOMETRIC', true, false), 'MEASURED');
  assert.equal(resolvePoincareProvenance('GEOMETRIC', true, true), 'MODEL');
  assert.equal(resolvePoincareProvenance('GEOMETRIC', false, false), 'MODEL');
  assert.equal(resolvePoincareProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolvePoincareProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
});

test('real-hardware-only persistence blocks all localStorage writes while simulating, disconnected, SQI-gated, or warming up', () => {
  const mem = createMemoryStorage();
  const sampleBaseline = {
    meanRr: 880,
    sd1: 38.4,
    sd2: 64.2,
    pairs: 60,
    savedAt: 1700000000000
  };

  // Refused while simulating
  const simRes = persistHardwareRestBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    hasEllipse: true,
    storage: mem.storage
  });
  assert.equal(simRes.persisted, false);
  assert.equal(simRes.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  // Refused while disconnected
  const offRes = persistHardwareRestBaseline(sampleBaseline, {
    isConnected: false,
    isSimulating: false,
    sqiGated: false,
    hasEllipse: true,
    storage: mem.storage
  });
  assert.equal(offRes.persisted, false);
  assert.equal(offRes.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  // Refused while SQI gated
  const sqiRes = persistHardwareRestBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: true,
    hasEllipse: true,
    storage: mem.storage
  });
  assert.equal(sqiRes.persisted, false);
  assert.equal(sqiRes.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  // Refused during warmup
  const warmRes = persistHardwareRestBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    hasEllipse: false,
    storage: mem.storage
  });
  assert.equal(warmRes.persisted, false);
  assert.equal(warmRes.reason, 'WARMUP');
  assert.equal(mem.writes, 0);

  // Allowed on real connected clean hardware
  const okRes = persistHardwareRestBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    hasEllipse: true,
    storage: mem.storage
  });
  assert.equal(okRes.persisted, true);
  assert.equal(mem.writes, 1);

  // Draft blocked during simulation, succeeds on clean real hardware
  const draftSim = persistHardwareSessionDraft(sampleBaseline, {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    validCount: 40,
    storage: mem.storage
  });
  assert.equal(draftSim.persisted, false);
  assert.equal(mem.writes, 1);

  const draftOk = persistHardwareSessionDraft(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    validCount: POINCARE_MIN_EXTENDED_PAIRS,
    storage: mem.storage
  });
  assert.equal(draftOk.persisted, true);
  assert.equal(mem.writes, 2);

  // Read-only load never mutates storage even when draft exists
  const readOnly = readPoincareBaselines(mem.storage);
  assert.equal(readOnly.rest?.sd1, 38.4);
  assert.equal(readOnly.last?.sd1, 38.4);
  assert.equal(mem.writes, 2);

  // promoteHardwareDraft does NOT write while simulating
  promoteHardwareDraft({ isConnected: true, isSimulating: true, storage: mem.storage });
  assert.equal(mem.writes, 2);

  // promoteHardwareDraft promotes draft -> last only on real connected hardware
  const promoted = promoteHardwareDraft({ isConnected: true, isSimulating: false, storage: mem.storage });
  assert.equal(promoted.last?.sd1, 38.4);
  assert.equal(mem.writes, 3);
  const rawAfter = JSON.parse(mem.map.get(POINCARE_BASELINE_STORAGE_KEY) || '{}');
  assert.equal(rawAfter.draft, undefined);
  assert.equal(rawAfter.last.sd1, 38.4);
});

test('evaluatePoincareQuality enforces warmup thresholds, >20% SQI gate, and signal freshness', () => {
  const emptyStats = analyzePoincare([], 120);
  const emptyQ = evaluatePoincareQuality({ stats: emptyStats, rrLength: 0 });
  assert.equal(emptyQ.hasSignal, false);
  assert.equal(emptyQ.hasEllipse, false);
  assert.equal(emptyQ.canRecordTrend, false);

  // Warmup (15 clean beats -> 14 pairs < 24)
  const warmRr = synthRsaRr(15);
  const warmStats = analyzePoincare(warmRr, 120);
  const warmQ = evaluatePoincareQuality({ stats: warmStats, rrLength: warmRr.length, isConnected: true });
  assert.equal(warmQ.hasSignal, true);
  assert.equal(warmQ.hasEllipse, false);
  assert.equal(warmQ.hasExtended, false);
  assert.ok(warmQ.warmupEllipsePct > 40 && warmQ.warmupEllipsePct < 80);
  assert.equal(warmQ.canRecordTrend, false);

  // Clean warmed-up window
  const cleanRr = synthRsaRr(50);
  const cleanStats = analyzePoincare(cleanRr, 120);
  const now = 100000;
  const cleanQ = evaluatePoincareQuality({
    stats: cleanStats,
    rrLength: cleanRr.length,
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(cleanQ.hasEllipse, true);
  assert.equal(cleanQ.hasExtended, true);
  assert.equal(cleanQ.sqiGated, false);
  assert.equal(cleanQ.isStale, false);
  assert.equal(cleanQ.canRecordTrend, true);
  assert.equal(cleanQ.canSaveBaseline, true);

  // External >20% artifact rate triggers SQI gate and pauses trend/baseline
  const noisyQ = evaluatePoincareQuality({
    stats: cleanStats,
    rrLength: cleanRr.length,
    externalArtifactRate: 0.25,
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(noisyQ.sqiGated, true);
  assert.equal(noisyQ.canRecordTrend, false);
  assert.equal(noisyQ.canSaveBaseline, false);

  // External epochRejected triggers SQI gate
  const epochQ = evaluatePoincareQuality({
    stats: cleanStats,
    rrLength: cleanRr.length,
    externalEpochRejected: true,
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(epochQ.sqiGated, true);
  assert.equal(epochQ.canRecordTrend, false);

  // Stale beat stream (> 8 s) suspends trend & baseline recording (unless frozen)
  const staleQ = evaluatePoincareQuality({
    stats: cleanStats,
    rrLength: cleanRr.length,
    isConnected: true,
    lastBeatAtMs: now - POINCARE_SIGNAL_STALE_MS - 500,
    nowMs: now
  });
  assert.equal(staleQ.isStale, true);
  assert.equal(staleQ.canRecordTrend, false);
  assert.equal(staleQ.canSaveBaseline, false);
});

test('computePoincareEnrichment computes Brennan ellipse area, Ehlers skewness, and guards flat buffers', () => {
  // Pure flat metronome RR -> zero off-identity beats must NOT fabricate 0% Guzik/Porta
  const flatRr = new Array<number>(40).fill(850);
  const flatStats = analyzePoincare(flatRr, 120);
  const flatEnrich = computePoincareEnrichment(flatStats);
  assert.equal(flatEnrich.hraDefined, false);
  assert.equal(flatEnrich.guzikGi, null);
  assert.equal(flatEnrich.portaPi, null);
  assert.equal(flatEnrich.ehlersEi, null);
  assert.equal(flatEnrich.asymmetryBias, 'UNAVAILABLE');

  // Symmetric RSA sinusoid -> area = pi * SD1 * SD2, Guzik GI ~ 50%, Ehlers EI ~ 0
  const symRr = synthRsaRr(61, 880, 60);
  const symStats = analyzePoincare(symRr, 120);
  const symEnrich = computePoincareEnrichment(symStats);
  assert.equal(symEnrich.hraDefined, true);
  assert.ok(Math.abs(symEnrich.ellipseAreaMs2 - Math.PI * symStats.sd1 * symStats.sd2) < 1e-6);
  assert.ok(symEnrich.guzikGi !== null && Math.abs(symEnrich.guzikGi - 50) < 3, `GI=${symEnrich.guzikGi}`);
  assert.ok(symEnrich.ehlersEi !== null && Math.abs(symEnrich.ehlersEi) < 0.25, `EI=${symEnrich.ehlersEi}`);

  // Deceleration-skewed sawtooth (gradual shortenings, sharper lengthenings) -> positive Ehlers EI & GI > 50%
  const decelRr: number[] = [];
  let cur = 900;
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0) cur += 80; // sharp deceleration (lengthening)
    else cur -= 20; // gradual acceleration (shortening)
    decelRr.push(cur);
  }
  const decelStats = analyzePoincare(decelRr, 120);
  const decelEnrich = computePoincareEnrichment(decelStats);
  assert.equal(decelEnrich.hraDefined, true);
  assert.ok((decelEnrich.guzikGi ?? 0) > 60, `expected GI > 60, got ${decelEnrich.guzikGi}`);
  assert.ok((decelEnrich.ehlersEi ?? 0) > 0.5, `expected EI > 0.5, got ${decelEnrich.ehlersEi}`);
  assert.equal(decelEnrich.asymmetryBias, 'DECELERATION');
});

test('detectRrBufferChange detects EMPTY, NEW_BEAT (growing & rolling-cap shifts), RESET, and UNCHANGED', () => {
  const r0 = detectRrBufferChange(null, []);
  assert.equal(r0.transition, 'EMPTY');

  const arr1 = [820, 835, 850];
  const r1 = detectRrBufferChange(r0.fingerprint, arr1);
  assert.equal(r1.transition, 'NEW_BEAT');

  // Unchanged re-render
  const r2 = detectRrBufferChange(r1.fingerprint, [820, 835, 850]);
  assert.equal(r2.transition, 'UNCHANGED');

  // Growing buffer
  const r3 = detectRrBufferChange(r2.fingerprint, [820, 835, 850, 870]);
  assert.equal(r3.transition, 'NEW_BEAT');

  // Fixed rolling-cap buffer shift (same length, shifted tail)
  const r4 = detectRrBufferChange(r3.fingerprint, [835, 850, 870, 860]);
  assert.equal(r4.transition, 'NEW_BEAT');

  // Abrupt drop (session reset / preset change)
  const r5 = detectRrBufferChange(r4.fingerprint, [800]);
  assert.equal(r5.transition, 'RESET');

  // Cleared to empty
  const r6 = detectRrBufferChange(r5.fingerprint, []);
  assert.equal(r6.transition, 'EMPTY');
});

test('computeMultilagLayout guarantees non-overlapping grid and lag bounds across desktop and narrow viewports', () => {
  // Desktop side-by-side
  const wide = computeMultilagLayout(720, 288);
  assert.equal(wide.stacked, false);
  assert.ok(wide.gridRect.x + wide.gridRect.size < wide.divider.x1);
  assert.ok(wide.lagRect.x > wide.divider.x1);
  assert.ok(wide.lagRect.x + wide.lagRect.w <= 720);
  assert.ok(wide.gridFooterY <= 288);

  // Narrow mobile stacked
  const narrow = computeMultilagLayout(340, 320);
  assert.equal(narrow.stacked, true);
  assert.ok(narrow.gridFooterY <= narrow.divider.y1 + 2);
  assert.ok(narrow.lagHeaderY > narrow.divider.y1);
  assert.ok(narrow.lagRect.y > narrow.lagHeaderY);
  assert.ok(narrow.lagRect.y + narrow.lagRect.h < 320);
});

test('formatEspererMorphology covers all 11 Esperer classes across 3 lenses with zero underscores', () => {
  const classes: EspererMorphologyClass[] = [
    'COMET',
    'TORPEDO',
    'FAN',
    'ISLAND',
    'SIDE_LOBE',
    'COMPLEX_CLUSTER',
    'DOUBLE_SIDE_LOBE',
    'NARROW_CIGAR',
    'CIRCULAR_CLOUD',
    'DIFFUSE_SCATTER',
    'CALIBRATING'
  ];
  for (const cls of classes) {
    for (const lens of ['INTUITIVE', 'CLASSICAL', 'FRONTIER'] as const) {
      const res = formatEspererMorphology(cls, lens);
      assert.ok(res.label.length > 0, `empty label for ${cls}/${lens}`);
      assert.ok(res.description.length > 0, `empty desc for ${cls}/${lens}`);
      assert.equal(res.label.includes('_'), false, `underscore in ${res.label}`);
    }
  }
});

test('viewport bounds and baseline delta helpers handle edge inputs safely', () => {
  assert.equal(computeBaselineDeltaPct(45, 30), 50);
  assert.equal(computeBaselineDeltaPct(45, 0), null);
  assert.equal(computeBaselineDeltaPct(NaN, 30), null);

  const bounds = computeClassicTargetBounds(NaN, 25, 60);
  assert.equal(bounds.targetCenter, 850);
  assert.ok(bounds.targetHalf >= 160 && bounds.targetHalf <= 450);

  const vp = clampClassicViewport(bounds.targetCenter, bounds.targetHalf);
  assert.ok(vp.minRr >= 250 && vp.maxRr <= 2000 && vp.span >= 200 && vp.step >= 50);
  assert.equal(POINCARE_MIN_ELLIPSE_PAIRS, 24);
});
