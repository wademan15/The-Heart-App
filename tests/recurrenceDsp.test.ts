import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RQA_KUBIOS_DEFAULTS,
  classifyRqa,
  computeRqa,
  computeSurrogates,
  rqaMinBeats,
  rqaStateBeats
} from '../services/rqaEngine.ts';
import { reconstructBeatsKamath } from '../services/beatReconstruction.ts';
import {
  RECURRENCE_ARTIFACT_GATE_RATE,
  RECURRENCE_BASELINE_STORAGE_KEY,
  RECURRENCE_SIGNAL_STALE_MS,
  RECURRENCE_TRAPPING_THRESHOLD,
  buildRecurrenceCsv,
  canPersistHardware,
  clampCanvasBox,
  clearRecurrenceBaseline,
  computeMatrixViewport,
  computeRecurrenceBaselineDelta,
  computeRecurrenceEnrichment,
  detectRrSeriesTransition,
  evaluateRecurrenceQuality,
  formatRqaState,
  isValidRecurrenceBaseline,
  persistRecurrenceBaseline,
  readRecurrenceBaseline,
  resolveEffectiveRqaState,
  resolveRecurrenceProvenance,
  settingsSignature
} from '../services/recurrenceDsp.ts';
import type {
  RecurrenceEffectiveState,
  RecurrenceHardwareBaseline,
  StorageLike
} from '../services/recurrenceDsp.ts';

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

function synthPeriodicRr(n: number, meanMs = 880, ampMs = 70, periodBeats = 10): number[] {
  const rr: number[] = [];
  for (let i = 0; i < n; i++) {
    rr.push(meanMs + ampMs * Math.sin((2 * Math.PI * i) / periodBeats));
  }
  return rr;
}

function synthLaminarRr(n: number): number[] {
  // Piecewise plateaus with slow step transitions -> vertical laminar blocks
  const rr: number[] = [];
  for (let i = 0; i < n; i++) {
    const phase = Math.floor(i / 25) % 3;
    const base = phase === 0 ? 820 : phase === 1 ? 940 : 875;
    const micro = ((i * 7) % 5) - 2;
    rr.push(base + micro * 1.2);
  }
  return rr;
}

test('canPersistHardware and resolveRecurrenceProvenance never label simulated or disconnected streams MEASURED', () => {
  assert.equal(canPersistHardware(true, false), true);
  assert.equal(canPersistHardware(true, true), false);
  assert.equal(canPersistHardware(false, false), false);
  assert.equal(canPersistHardware(undefined, false), false);
  assert.equal(canPersistHardware(undefined, undefined), false);

  assert.equal(resolveRecurrenceProvenance('DIRECT_RQA', true, false), 'MEASURED');
  assert.equal(resolveRecurrenceProvenance('DIRECT_RQA', true, true), 'MODEL');
  assert.equal(resolveRecurrenceProvenance('DIRECT_RQA', false, false), 'MODEL');
  assert.equal(resolveRecurrenceProvenance('DIRECT_RQA', undefined, false), 'MODEL');
  assert.equal(resolveRecurrenceProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolveRecurrenceProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
});

test('real-hardware-only baseline persistence blocks writes while simulating, disconnected, SQI-gated, stale, or warming up', () => {
  const mem = createMemoryStorage();
  const sig = settingsSignature(RQA_KUBIOS_DEFAULTS);
  const sampleBaseline: RecurrenceHardwareBaseline = {
    det: 94.2,
    lam: 48.5,
    rec: 14.3,
    lMean: 8.6,
    tt: 4.1,
    entr: 2.34,
    trappingIndex: 0.24,
    state: 'PERIODIC',
    settingsSig: sig,
    beats: 150,
    savedAt: 1700000000000
  };

  assert.equal(isValidRecurrenceBaseline(sampleBaseline), true);
  assert.equal(isValidRecurrenceBaseline({ det: 120 }), false);

  const simRes = persistRecurrenceBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    isStale: false,
    stateReady: true,
    storage: mem.storage
  });
  assert.equal(simRes.persisted, false);
  assert.equal(simRes.reason, 'SIMULATING');
  assert.equal(mem.writes, 0);

  const offRes = persistRecurrenceBaseline(sampleBaseline, {
    isConnected: false,
    isSimulating: false,
    sqiGated: false,
    isStale: false,
    stateReady: true,
    storage: mem.storage
  });
  assert.equal(offRes.persisted, false);
  assert.equal(offRes.reason, 'DISCONNECTED');
  assert.equal(mem.writes, 0);

  const sqiRes = persistRecurrenceBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: true,
    isStale: false,
    stateReady: true,
    storage: mem.storage
  });
  assert.equal(sqiRes.persisted, false);
  assert.equal(sqiRes.reason, 'SQI_GATED');
  assert.equal(mem.writes, 0);

  const staleRes = persistRecurrenceBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    isStale: true,
    stateReady: true,
    storage: mem.storage
  });
  assert.equal(staleRes.persisted, false);
  assert.equal(staleRes.reason, 'STALE');
  assert.equal(mem.writes, 0);

  const warmRes = persistRecurrenceBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    isStale: false,
    stateReady: false,
    storage: mem.storage
  });
  assert.equal(warmRes.persisted, false);
  assert.equal(warmRes.reason, 'WARMUP');
  assert.equal(mem.writes, 0);

  // Permitted on live connected clean hardware once state is ready
  const okRes = persistRecurrenceBaseline(sampleBaseline, {
    isConnected: true,
    isSimulating: false,
    sqiGated: false,
    isStale: false,
    stateReady: true,
    storage: mem.storage
  });
  assert.equal(okRes.persisted, true);
  assert.equal(mem.writes, 1);

  // Pure read-only load returns saved hardware baseline without mutating storage
  const loaded = readRecurrenceBaseline(mem.storage);
  assert.ok(loaded !== null);
  assert.equal(loaded.det, 94.2);
  assert.equal(loaded.settingsSig, sig);
  assert.equal(mem.writes, 1);

  // Clear removes entry cleanly
  clearRecurrenceBaseline(mem.storage);
  assert.equal(mem.removals, 1);
  assert.equal(mem.map.has(RECURRENCE_BASELINE_STORAGE_KEY), false);
  assert.equal(readRecurrenceBaseline(mem.storage), null);
});

test('evaluateRecurrenceQuality enforces two-stage warmup, >20% SQI gating, window check, and 8 s freshness watchdog', () => {
  const minB = rqaMinBeats(RQA_KUBIOS_DEFAULTS);
  const stateB = rqaStateBeats(RQA_KUBIOS_DEFAULTS);
  assert.equal(minB, 39);
  assert.equal(stateB, 99);

  // Empty buffer
  const emptyQ = evaluateRecurrenceQuality({
    rawLength: 0,
    cleanBeats: 0,
    minBeats: minB,
    stateBeats: stateB,
    windowBeats: 150,
    resultOk: false,
    surrogateOk: false,
    vectors: 0
  });
  assert.equal(emptyQ.hasSignal, false);
  assert.equal(emptyQ.matrixReady, false);
  assert.equal(emptyQ.stateReady, false);
  assert.equal(emptyQ.canRecordTrend, false);
  assert.equal(emptyQ.canSaveBaseline, false);

  // Stage 1 warmup (20 beats < 39)
  const stage1 = evaluateRecurrenceQuality({
    rawLength: 20,
    cleanBeats: 20,
    minBeats: minB,
    stateBeats: stateB,
    windowBeats: 150,
    resultOk: false,
    surrogateOk: false,
    vectors: 0,
    isConnected: true
  });
  assert.equal(stage1.hasSignal, true);
  assert.equal(stage1.matrixReady, false);
  assert.ok(stage1.warmupMatrixPct > 45 && stage1.warmupMatrixPct < 60);
  assert.equal(stage1.canRecordTrend, false);

  // Stage 2 warmup (60 beats: matrix live, surrogate state still warming up)
  const now = 200000;
  const stage2 = evaluateRecurrenceQuality({
    rawLength: 60,
    cleanBeats: 60,
    minBeats: minB,
    stateBeats: stateB,
    windowBeats: 150,
    resultOk: true,
    surrogateOk: true,
    vectors: 51,
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(stage2.matrixReady, true);
  assert.equal(stage2.stateReady, false);
  assert.equal(stage2.canRecordTrend, true);
  assert.equal(stage2.canSaveBaseline, false);

  // Fully warmed up clean stream
  const fullQ = evaluateRecurrenceQuality({
    rawLength: 140,
    cleanBeats: 140,
    minBeats: minB,
    stateBeats: stateB,
    windowBeats: 150,
    resultOk: true,
    surrogateOk: true,
    vectors: 131,
    isConnected: true,
    isSimulating: false,
    lastBeatAtMs: now - 1200,
    nowMs: now
  });
  assert.equal(fullQ.matrixReady, true);
  assert.equal(fullQ.stateReady, true);
  assert.equal(fullQ.sqiGated, false);
  assert.equal(fullQ.isStale, false);
  assert.equal(fullQ.canRecordTrend, true);
  assert.equal(fullQ.canSaveBaseline, true);

  // External artifactRate > 20% triggers SQI gate and blocks trend/baseline/state
  const noisyQ = evaluateRecurrenceQuality({
    rawLength: 140,
    cleanBeats: 140,
    minBeats: minB,
    stateBeats: stateB,
    windowBeats: 150,
    resultOk: true,
    surrogateOk: true,
    vectors: 131,
    externalArtifactRate: RECURRENCE_ARTIFACT_GATE_RATE + 0.05,
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(noisyQ.sqiGated, true);
  assert.equal(noisyQ.sqiReason, 'ARTIFACT_RATE');
  assert.equal(noisyQ.canRecordTrend, false);
  assert.equal(noisyQ.canSaveBaseline, false);
  assert.equal(resolveEffectiveRqaState('PERIODIC', noisyQ.sqiGated, true), 'SQI_GATED');

  // Local Kamath epochRejected triggers SQI gate even without external props
  const epochQ = evaluateRecurrenceQuality({
    rawLength: 140,
    cleanBeats: 100,
    minBeats: minB,
    stateBeats: stateB,
    windowBeats: 150,
    resultOk: true,
    surrogateOk: true,
    vectors: 91,
    localEpochRejected: true,
    localValidEpochPct: 72,
    isConnected: true,
    lastBeatAtMs: now - 1000,
    nowMs: now
  });
  assert.equal(epochQ.sqiGated, true);
  assert.equal(epochQ.sqiReason, 'EPOCH_REJECTED');
  assert.ok(Math.abs(epochQ.localArtifactRate - 0.28) < 1e-6);

  // Stale stream (> 8 s) suspends trend & baseline recording (unless frozen)
  const staleQ = evaluateRecurrenceQuality({
    rawLength: 140,
    cleanBeats: 140,
    minBeats: minB,
    stateBeats: stateB,
    windowBeats: 150,
    resultOk: true,
    surrogateOk: true,
    vectors: 131,
    isConnected: true,
    lastBeatAtMs: now - RECURRENCE_SIGNAL_STALE_MS - 500,
    nowMs: now
  });
  assert.equal(staleQ.isStale, true);
  assert.equal(staleQ.canRecordTrend, false);
  assert.equal(staleQ.canSaveBaseline, false);

  // Window too small for surrogate state (e.g. m=16, tau=6 -> stateBeats=180 > window=100)
  const smallWinQ = evaluateRecurrenceQuality({
    rawLength: 100,
    cleanBeats: 100,
    minBeats: 120,
    stateBeats: 180,
    windowBeats: 100,
    resultOk: true,
    surrogateOk: true,
    vectors: 90
  });
  assert.equal(smallWinQ.windowTooSmallForState, true);
  assert.equal(smallWinQ.stateReady, false);
});

test('computeRecurrenceEnrichment and RQA engine integration distinguish periodic orbits from laminar dwells', () => {
  // Periodic RSA sinusoid -> PERIODIC, low trapping index (< 0.30), orbit-dominant balance > 0.5
  const perRr = synthPeriodicRr(150);
  const perClean = reconstructBeatsKamath(perRr);
  assert.equal(perClean.epochRejected, false);
  const perRes = computeRqa(perClean.nnIntervals, RQA_KUBIOS_DEFAULTS, { withCells: true });
  const perSur = computeSurrogates(perRes, RQA_KUBIOS_DEFAULTS);
  const perState = classifyRqa(perRes, perSur);
  const perEnrich = computeRecurrenceEnrichment(perRes, perSur);

  assert.equal(perRes.ok, true);
  assert.equal(perState, 'PERIODIC');
  assert.equal(perEnrich.surrogateSignificant, true);
  assert.ok(perEnrich.trappingIndex < RECURRENCE_TRAPPING_THRESHOLD);
  assert.ok(perEnrich.diagVertBalance > 0.5);
  assert.ok(perEnrich.divergence > 0 && perEnrich.divergence <= 1);
  assert.ok(perEnrich.rqaRatio > 0);

  // Piecewise plateau dwell -> elevated trapping index (verticals compete with diagonals)
  const lamRr = synthLaminarRr(150);
  const lamRes = computeRqa(lamRr, RQA_KUBIOS_DEFAULTS, { withCells: true });
  const lamSur = computeSurrogates(lamRes, RQA_KUBIOS_DEFAULTS);
  const lamEnrich = computeRecurrenceEnrichment(lamRes, lamSur);
  assert.equal(lamRes.ok, true);
  assert.ok(lamEnrich.trappingIndex > perEnrich.trappingIndex);
  assert.ok(lamEnrich.diagVertBalance < perEnrich.diagVertBalance);

  // Empty / warmup RQA returns safe zeroed enrichment with no NaN
  const emptyRes = computeRqa([], RQA_KUBIOS_DEFAULTS);
  const emptySur = computeSurrogates(emptyRes, RQA_KUBIOS_DEFAULTS);
  const emptyEnrich = computeRecurrenceEnrichment(emptyRes, emptySur);
  assert.equal(emptyEnrich.trappingIndex, 0);
  assert.equal(emptyEnrich.divergence, 0);
  assert.equal(emptyEnrich.rqaRatio, 0);
  assert.equal(emptyEnrich.diagVertBalance, 0.5);
  assert.equal(emptyEnrich.surrogateSignificant, false);
});

test('detectRrSeriesTransition accurately detects EMPTY, NEW_BEAT (growing & rolling cap), RESET, and UNCHANGED', () => {
  const r0 = detectRrSeriesTransition(null, []);
  assert.equal(r0.transition, 'EMPTY');

  const r1 = detectRrSeriesTransition(r0.fingerprint, [820, 840, 860]);
  assert.equal(r1.transition, 'NEW_BEAT');

  const r2 = detectRrSeriesTransition(r1.fingerprint, [820, 840, 860]);
  assert.equal(r2.transition, 'UNCHANGED');

  const r3 = detectRrSeriesTransition(r2.fingerprint, [820, 840, 860, 880]);
  assert.equal(r3.transition, 'NEW_BEAT');

  // Fixed-cap rolling shift (same length, shifted head/tail)
  const r4 = detectRrSeriesTransition(r3.fingerprint, [840, 860, 880, 870]);
  assert.equal(r4.transition, 'NEW_BEAT');

  // Session reset (abrupt length drop)
  const r5 = detectRrSeriesTransition(r4.fingerprint, [810, 815]);
  assert.equal(r5.transition, 'RESET');

  // Disconnected / cleared to empty
  const r6 = detectRrSeriesTransition(r5.fingerprint, []);
  assert.equal(r6.transition, 'EMPTY');
});

test('formatRqaState provides distinct Tri-Lens labels and Dark/Light accents with zero underscores', () => {
  const states: RecurrenceEffectiveState[] = [
    'PERIODIC',
    'LAMINAR',
    'CHAOS',
    'CALIBRATING',
    'SQI_GATED'
  ];
  for (const st of states) {
    const intDark = formatRqaState(st, 'INTUITIVE', true);
    const clsDark = formatRqaState(st, 'CLASSICAL', true);
    const frtDark = formatRqaState(st, 'FRONTIER', true);
    const frtLight = formatRqaState(st, 'FRONTIER', false);

    assert.ok(intDark.label.length > 0 && !intDark.label.includes('_'));
    assert.ok(clsDark.label.length > 0 && !clsDark.label.includes('_'));
    assert.ok(frtDark.label.length > 0 && !frtDark.label.includes('_'));
    assert.notEqual(intDark.label, clsDark.label);
    assert.notEqual(clsDark.label, frtDark.label);
    assert.ok(frtDark.accent.startsWith('#') && frtLight.accent.startsWith('#'));
  }
});

test('computeMatrixViewport, clampCanvasBox, baseline delta, settingsSignature, and CSV export behave deterministically', () => {
  for (const [w, h] of [
    [240, 240],
    [320, 288],
    [760, 320]
  ]) {
    const vp = computeMatrixViewport(w, h);
    assert.ok(vp.size >= 40);
    assert.ok(vp.ox >= vp.padL);
    assert.ok(vp.ox + vp.size <= w - vp.padR + 1);
    assert.ok(vp.oy >= vp.padT);
    assert.ok(vp.oy + vp.size <= h - vp.padB + 1);
  }

  const clamped = clampCanvasBox(-20, 400, 120, 18, 300, 200);
  assert.equal(clamped.x, 4);
  assert.equal(clamped.y, 178);

  assert.equal(computeRecurrenceBaselineDelta(92.5, 85.0), 7.5);
  assert.equal(computeRecurrenceBaselineDelta(NaN, 85.0), null);

  const sigSd = settingsSignature(RQA_KUBIOS_DEFAULTS);
  const sigFix = settingsSignature({ ...RQA_KUBIOS_DEFAULTS, epsMode: 'FIXED_REC', recTarget: 8 });
  assert.notEqual(sigSd, sigFix);

  const perRr = synthPeriodicRr(120);
  const res = computeRqa(perRr, RQA_KUBIOS_DEFAULTS);
  const sur = computeSurrogates(res, RQA_KUBIOS_DEFAULTS);
  const enr = computeRecurrenceEnrichment(res, sur);
  const csv = buildRecurrenceCsv({
    settings: RQA_KUBIOS_DEFAULTS,
    result: res,
    surrogate: sur,
    enrichment: enr,
    effectiveState: 'PERIODIC',
    trend: [{ t: 1700000000000, det: res.det, lam: res.lam, rec: res.rec }],
    isConnected: true,
    isSimulating: true,
    sqiGated: false,
    artifactRate: 0.04
  });
  assert.ok(csv.includes('meta,source,SIMULATOR'));
  assert.ok(csv.includes('meta,sqi_gated,false'));
  assert.ok(csv.includes('metrics,trapping_index,'));
  assert.ok(csv.includes('metrics,rqa_ratio_det_rec,'));
  assert.ok(csv.includes('trend_time_iso,DET_pct,LAM_pct,REC_pct'));
});
