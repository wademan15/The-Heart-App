import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BeatRecord, ChannelEvalInput } from '../services/bioinfo_carrierDsp.ts';
import {
  MIN_BEATS_FOR_STATS,
  buildBioinfoCarrierCsv,
  canPersistHardwareBaseline,
  computeOverallCouplingStability,
  computeRobustBounds,
  computeStabilityMatrix,
  computeTimingStats,
  createPlayheadState,
  evalModeledTorsionAt,
  evaluateChannelStates,
  evaluateSqiGate,
  hasDynamicVariance,
  highPassScg,
  layoutTimelineMarks,
  normalizeValveCrispness,
  resolveLinkedBreathPacer,
  resolveSourceMode,
  stepPlayhead
} from '../services/bioinfo_carrierDsp.ts';

function makeDynamicScg(n = 64): number[] {
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    out[i] = 1.0 + 0.04 * Math.sin(i * 0.45);
  }
  return out;
}

function makeBaseEvalInput(overrides: Partial<ChannelEvalInput> = {}): ChannelEvalInput {
  return {
    sourceMode: 'HARDWARE',
    beatsLive: true,
    beatCount: 8,
    hasRawEcg: true,
    ecgFresh: true,
    carrierStatus: 'ACTIVE',
    carrierIntegrity: 88,
    hasLiveAcc: true,
    accFresh: true,
    scgBuffer: makeDynamicScg(),
    valveCrispness: 0.76,
    scgRateHz: 200,
    ppgCameraState: 'MEASURING',
    ppgFresh: true,
    ppgBufferLen: 120,
    ppgSignalQuality: 82,
    scalarCancellationIndex: 75,
    apicalTwistDeg: 15,
    enabled: { ecg: true, scg: true, torsion: true, ppg: true },
    ...overrides
  };
}

test('normalizes 0..1 valveCrispness ratio into 0..100 percentage without losing scale', () => {
  assert.equal(normalizeValveCrispness(0.82), 82);
  assert.equal(normalizeValveCrispness(1.0), 100);
  assert.equal(normalizeValveCrispness(74), 74);
  assert.equal(normalizeValveCrispness(0), 0);
  assert.equal(normalizeValveCrispness(-0.3), 0);
  assert.equal(normalizeValveCrispness(Number.NaN), 0);
});

test('assigns honest MEASURED vs SIMULATED vs MODEL vs UNAVAILABLE channel provenance', () => {
  const hw = evaluateChannelStates(makeBaseEvalInput({ sourceMode: 'HARDWARE' }));
  assert.equal(hw.channels.ecg.prov, 'MEASURED');
  assert.equal(hw.channels.scg.prov, 'MEASURED');
  assert.equal(hw.channels.scg.quality, 76);
  assert.equal(hw.channels.ppg.prov, 'MEASURED');
  assert.equal(hw.channels.torsion.prov, 'MODEL');
  assert.equal(hw.kpiProvenance, 'MEASURED');
  // Composite averages ECG (88), SCG (76), PPG (82) = 82, strictly excluding Torsion model
  assert.equal(hw.compositeQuality, 82);

  const sim = evaluateChannelStates(makeBaseEvalInput({ sourceMode: 'SIMULATOR' }));
  assert.equal(sim.channels.ecg.prov, 'SIMULATED');
  assert.equal(sim.channels.scg.prov, 'SIMULATED');
  assert.equal(sim.channels.ppg.prov, 'SIMULATED');
  assert.equal(sim.channels.torsion.prov, 'MODEL');
  // Simulator data must NEVER claim Polar H10 MEASURED provenance
  assert.equal(sim.kpiProvenance, 'MODEL');

  const off = evaluateChannelStates(makeBaseEvalInput({ sourceMode: 'DISCONNECTED' }));
  assert.equal(off.channels.ecg.prov, 'UNAVAILABLE');
  assert.equal(off.channels.scg.prov, 'UNAVAILABLE');
  assert.equal(off.channels.torsion.prov, 'UNAVAILABLE');
  assert.equal(off.channels.ppg.prov, 'UNAVAILABLE');
  assert.equal(off.compositeQuality, null);
  assert.equal(off.liveCount, 0);
});

test('uses explicit WARMING_UP and SCHEMATIC states instead of fabricated scores', () => {
  const warming = evaluateChannelStates(
    makeBaseEvalInput({
      carrierStatus: 'BUFFERING',
      carrierIntegrity: 0,
      hasLiveAcc: false,
      accFresh: false,
      scgBuffer: [],
      ppgCameraState: 'OFF',
      ppgFresh: false,
      ppgBufferLen: 0,
      beatCount: 2
    })
  );
  assert.equal(warming.channels.ecg.prov, 'WARMING_UP');
  assert.equal(warming.compositeQuality, null);
  assert.equal(warming.warmingUp, true);

  const bleOnly = evaluateChannelStates(
    makeBaseEvalInput({
      sourceMode: 'HARDWARE',
      hasRawEcg: false,
      ecgFresh: false,
      carrierStatus: 'ACTIVE',
      carrierIntegrity: 80,
      hasLiveAcc: false,
      accFresh: false,
      scgBuffer: [],
      ppgCameraState: 'OFF',
      ppgFresh: false,
      ppgBufferLen: 0
    })
  );
  assert.equal(bleOnly.channels.ecg.prov, 'SCHEMATIC');
  assert.equal(bleOnly.channels.ecg.hasLiveWaveform, false);
  assert.equal(bleOnly.channels.torsion.prov, 'UNAVAILABLE', 'no ECG, so no twist to model');
  assert.equal(bleOnly.kpiProvenance, 'MODEL');
});

test('rejects flat constant SCG buffers as UNAVAILABLE', () => {
  assert.equal(hasDynamicVariance([1, 1, 1, 1, 1, 1, 1, 1]), false);
  const flatScg = evaluateChannelStates(
    makeBaseEvalInput({
      hasLiveAcc: false,
      accFresh: false,
      scgBuffer: new Array(64).fill(1.0),
      valveCrispness: 0.9
    })
  );
  assert.equal(flatScg.channels.scg.prov, 'UNAVAILABLE');
});

test('enforces SQI protection gate on epochRejected, artifactRate > 0.20, and ectopic beats', () => {
  const clean = evaluateSqiGate({ epochRejected: false, artifactRate: 0.12, carrierStatus: 'ACTIVE' });
  assert.equal(clean.signalNoisy, false);
  assert.equal(clean.beatArtifact, false);
  assert.equal(clean.reason, 'NONE');

  const highArt = evaluateSqiGate({ epochRejected: false, artifactRate: 0.25, carrierStatus: 'ACTIVE' });
  assert.equal(highArt.signalNoisy, true);
  assert.equal(highArt.artifactPct, 25);
  assert.equal(highArt.reason, 'HIGH_ARTIFACTS');

  const rejected = evaluateSqiGate({ epochRejected: true, artifactRate: 0.05, carrierStatus: 'ACTIVE' });
  assert.equal(rejected.signalNoisy, true);
  assert.equal(rejected.reason, 'EPOCH_REJECTED');

  const ectopic = evaluateSqiGate({ epochRejected: false, artifactRate: 0.05, carrierStatus: 'ECTOPIC_IGNORED' });
  assert.equal(ectopic.signalNoisy, false);
  assert.equal(ectopic.beatArtifact, true);
  assert.equal(ectopic.reason, 'ECTOPIC');
});

test('strictly gates hardware baseline persistence to real connected non-noisy hardware', () => {
  assert.equal(resolveSourceMode(true, false, false), 'HARDWARE');
  assert.equal(resolveSourceMode(true, true, false), 'SIMULATOR');
  assert.equal(resolveSourceMode(false, false, false), 'DISCONNECTED');

  assert.equal(canPersistHardwareBaseline(true, false, false, 6), true);
  assert.equal(canPersistHardwareBaseline(true, true, false, 10), false);
  assert.equal(canPersistHardwareBaseline(false, false, false, 10), false);
  assert.equal(canPersistHardwareBaseline(undefined, undefined, false, 10), false);
  assert.equal(canPersistHardwareBaseline(true, false, true, 10), false);
  assert.equal(canPersistHardwareBaseline(true, false, false, MIN_BEATS_FOR_STATS - 1), false);
});

test('computes per-beat PTT, pairwise stability matrix, warmup cells, and non-model coupling', () => {
  const beats: BeatRecord[] = [0, 1, 2, 3, 4, 5].map(k => ({
    at: 1000 + k * 900,
    srcT: 10000 + k * 900,
    rr: 900,
    pep: 92 + (k % 2 === 0 ? -1 : 1),
    lvet: 280,
    pat: 252 + (k % 2 === 0 ? -2 : 2),
    ptt: 160 + (k % 2 === 0 ? -1 : 1),
    qt: 380,
    qrs: 94,
    twist: 15
  }));

  const stats = computeTimingStats(beats);
  assert.ok(stats.pep && Math.abs(stats.pep.m - 92) < 0.01);
  assert.ok(stats.pat && Math.abs(stats.pat.m - 252) < 0.01);
  assert.ok(stats.ptt && Math.abs(stats.ptt.m - 160) < 0.01);

  const summary = evaluateChannelStates(makeBaseEvalInput({ beatCount: beats.length }));
  const mat = computeStabilityMatrix(
    beats,
    { ecg: true, scg: true, torsion: true, ppg: true },
    summary.channels
  );
  // Row 0 (ecg), Col 1 (scg) -> lag ~+92 ms, low jitter -> high stability (>90)
  const ecgScg = mat[0][1];
  assert.equal(ecgScg.kind, 'val');
  if (ecgScg.kind === 'val') {
    assert.equal(ecgScg.lagMs, 92);
    assert.equal(ecgScg.model, false);
    assert.ok(ecgScg.stability >= 90, `expected >= 90, got ${ecgScg.stability}`);
  }
  // Torsion pair must be flagged model=true
  const ecgTor = mat[0][2];
  assert.equal(ecgTor.kind, 'val');
  if (ecgTor.kind === 'val') {
    assert.equal(ecgTor.model, true);
  }
  const overall = computeOverallCouplingStability(mat);
  assert.ok(overall !== null && overall >= 85);

  // Warmup state with only 2 beats shows warming cells instead of na
  const warmMat = computeStabilityMatrix(
    beats.slice(0, 2),
    { ecg: true, scg: true, torsion: true, ppg: true },
    summary.channels
  );
  assert.deepEqual(warmMat[0][1], { kind: 'warming', have: 2, need: MIN_BEATS_FOR_STATS });
});

test('highPassScg removes 1G static gravity offset while preserving cardiac recoil AC', () => {
  const raw = new Float64Array(120);
  for (let i = 0; i < raw.length; i++) {
    raw[i] = 1.0 + 0.05 * Math.sin(i * 0.7);
  }
  const hp = highPassScg(raw, 25);
  let meanVal = 0;
  for (let i = 0; i < hp.length; i++) meanVal += hp[i];
  meanVal /= hp.length;
  assert.ok(Math.abs(meanVal) < 0.01, `DC residual too large: ${meanVal}`);

  const withOutlier = [0, 0.1, 0.2, -0.1, -0.2, 0.05, 0.15, -0.15, 0.0, 0.08, -0.08, 0.12, -0.12, 0.04, -0.04, 0.18, -0.18, 0.02, -0.02, 50.0];
  const bounds = computeRobustBounds(withOutlier, 0.05, 0.95, 0.01);
  assert.ok(bounds.hi < 1.0, `outlier escaped robust bounds: hi=${bounds.hi}`);
});

test('60 fps playhead glides monotonically forward, freezes cleanly, and resets on clock jump', () => {
  const ph = createPlayheadState();
  const t0 = stepPlayhead(ph, 10000, 1000, 1 / 60, false, 120);
  assert.equal(t0, 9880);

  // Advance 5 frames while packet timestamp stays constant -> smooth wall-clock glide
  let prev = t0;
  for (let f = 1; f <= 5; f++) {
    const cur = stepPlayhead(ph, 10000, 1000 + f * 16.67, 1 / 60, false, 120);
    assert.ok(cur >= prev, `playhead stepped backward: ${cur} < ${prev}`);
    assert.ok(cur <= 10000, `playhead overran newest sample: ${cur}`);
    prev = cur;
  }

  // Frozen holds exact displayT
  const frozenT = stepPlayhead(ph, 10500, 1500, 1 / 60, true, 120);
  assert.equal(frozenT, prev);

  // Reset on 0
  const cleared = stepPlayhead(ph, 0, 1600, 1 / 60, false, 120);
  assert.equal(cleared, 0);
  assert.equal(ph.primed, false);
});

test('layoutTimelineMarks clamps edges and separates closely spaced intervals into alternating rows', () => {
  const marks = layoutTimelineMarks(
    [
      { key: 'r', label: 'R', intuitive: 'Spark', frontier: 'R', ms: 0, spread: 0, color: '#22d3ee' },
      { key: 'qrs', label: 'QRS', intuitive: 'Done', frontier: 'QRS', ms: 95, spread: 4, color: '#38bdf8' },
      { key: 'pep', label: 'PEP', intuitive: 'Valve', frontier: 'PEP', ms: 102, spread: 5, color: '#34d399' },
      { key: 'qt', label: 'QT', intuitive: 'Reset', frontier: 'QT', ms: 440, spread: 8, color: '#94a3b8' }
    ],
    450
  );
  assert.equal(marks[0].align, 'left');
  assert.equal(marks[marks.length - 1].align, 'right');
  // QRS (95 ms) and PEP (102 ms) must occupy opposite rows to avoid overlap
  assert.notEqual(marks[1].row, marks[2].row);
});

test('layoutTimelineMarks keeps every label clear of its neighbours on a phone', () => {
  const mark = (key: string, label: string, ms: number, spread: number) => ({
    key, label, intuitive: label, frontier: label, ms, spread, color: '#22d3ee'
  });
  const marks = layoutTimelineMarks(
    [
      mark('r', 'R-peak', 0, 0),
      mark('qrs', 'QRS end', 92, 3),
      mark('pep', 'Valve (PEP)', 95, 2),
      mark('pat', 'Pulse (PAT)', 235, 6),
      mark('torsion', 'Twist* (model)', 260, 4),
      mark('qt', 'T end (QT)', 385, 5)
    ],
    450
  );
  const boxes = marks.map(m => {
    const w = `${m.label} ${m.ms}+${m.spread}`.length * 6;
    const x = (m.pctPos / 100) * 290;
    const left = m.align === 'left' ? x : m.align === 'right' ? x - w : x - w / 2;
    return { slot: `${m.row}${m.lane}`, left, right: left + w };
  });
  for (const a of boxes) {
    for (const b of boxes) {
      if (a !== b && a.slot === b.slot) assert.ok(a.right <= b.left || b.right <= a.left);
    }
  }
});

test('resolves linked central Breath Pacer from bridge snapshot or fallback props and exports CSV', () => {
  const fromBridge = resolveLinkedBreathPacer({
    bridgeSnap: { isRunning: true, orbScale: 0.65, phaseLabel: 'Exhale', rateBpm: 5.5 }
  });
  assert.ok(fromBridge);
  assert.equal(fromBridge.running, true);
  assert.equal(fromBridge.isExhale, true);
  assert.equal(fromBridge.rateBpm, 5.5);
  assert.ok(Math.abs(fromBridge.volume01 - 0.5) < 0.01);

  const fromProps = resolveLinkedBreathPacer({
    bridgeSnap: null,
    isPacerRunning: true,
    pacerState: { phase: 'Inhale', progress: 0.5 },
    breathConfig: { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 }
  });
  assert.ok(fromProps);
  assert.equal(fromProps.rateBpm, 6);
  assert.equal(fromProps.isExhale, false);

  const idle = resolveLinkedBreathPacer({ bridgeSnap: null, isPacerRunning: false });
  assert.equal(idle, null);

  // Waveform evaluators produce finite physiological peaks
  assert.ok(evalModeledTorsionAt(280, 90, 260, 380, 16) > 0.5);

  const csv = buildBioinfoCarrierCsv(
    [{ at: 1000, srcT: 5000, rr: 850, pep: 92, lvet: 270, pat: 245, ptt: 153, qt: 380, qrs: 90, twist: 14.5 }],
    'HARDWARE'
  );
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].startsWith('1,HARDWARE,5000,850.0,90.0,380.0,92.0,270.0,245.0,153.0,14.5'));
});
