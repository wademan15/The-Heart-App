import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_HVMB_RECORDS,
  HVMB_CYCLE_CURVE_POINTS,
  HVMB_WARMUP_BEATS,
  INITIAL_HVMB_COHERENT_STATE,
  buildHvmbCycleCurves,
  canPersistHvmbData,
  computeHvmbAccStats,
  computeHvmbPhaseBounds,
  evaluateContractionFrontU,
  evaluateElectricalExcitation,
  evaluateHvmbSqiGate,
  evaluateHvmbWarmup,
  evaluateSystolicEnvelope,
  evaluateUntwistRecoil,
  getHvmbCardiacPhaseId,
  getHvmbStageMidpoint,
  mergeHvmbRecords,
  resolveHvmbProvenance,
  sanitizeHvmbRecords,
  stepHvmbCoherentHysteresis,
  type HvmbAccSample
} from '../services/hvmb_heartDsp.ts';
import { computeHvmbMetrics } from '../services/frontierMetrics.ts';

function synthAcc(count: number, ampG: number, fs = 200): HvmbAccSample[] {
  const out = new Array<HvmbAccSample>(count);
  for (let i = 0; i < count; i++) {
    const tSec = i / fs;
    out[i] = {
      t: tSec * 1000,
      x: Math.sin(2 * Math.PI * 1.4 * tSec) * ampG,
      y: 0.98 + Math.cos(2 * Math.PI * 1.9 * tSec) * ampG,
      z: 0.05 + Math.sin(2 * Math.PI * 2.3 * tSec) * ampG
    };
  }
  return out;
}

test('computeHvmbPhaseBounds maintains strict monotonic physiological ordering across 40..175 BPM', () => {
  for (const bpm of [40, 55, 64, 90, 120, 155, 175, 0, NaN]) {
    const pb = computeHvmbPhaseBounds({ qrsDuration: 96, pepMs: 92, lvetMs: 280 }, bpm);
    assert.ok(pb.qrsEnd > 0 && pb.qrsEnd <= 0.16, `qrsEnd out of range at bpm=${bpm}: ${pb.qrsEnd}`);
    assert.ok(pb.ivcEnd > 0 && pb.ivcEnd < pb.ejectEnd, `ivcEnd >= ejectEnd at bpm=${bpm}`);
    assert.ok(pb.ejectEnd < pb.ivrEnd, `ejectEnd >= ivrEnd at bpm=${bpm}`);
    assert.ok(pb.ivrEnd < pb.fillEnd, `ivrEnd >= fillEnd at bpm=${bpm}`);
    assert.ok(pb.fillEnd < 1, `fillEnd >= 1 at bpm=${bpm}`);
  }
});

test('stage midpoints round-trip cleanly through getHvmbCardiacPhaseId', () => {
  const pb = computeHvmbPhaseBounds({ qrsDuration: 92, pepMs: 95, lvetMs: 285 }, 68);
  const stages = ['IVC', 'EJECTION', 'IVR', 'FILLING', 'DIASTASIS'] as const;
  for (const stage of stages) {
    const mid = getHvmbStageMidpoint(stage, pb);
    assert.equal(getHvmbCardiacPhaseId(mid, pb), stage, `stage=${stage}, mid=${mid}`);
  }
});

test('evaluateSystolicEnvelope is C0-continuous across phase boundaries and bounded in [0, 1]', () => {
  const pb = computeHvmbPhaseBounds({ qrsDuration: 92, pepMs: 92, lvetMs: 285 }, 64);

  // Check continuity at ivcEnd and ejectEnd
  const eps = 1e-4;
  const beforeIvc = evaluateSystolicEnvelope(pb.ivcEnd - eps, pb);
  const afterIvc = evaluateSystolicEnvelope(pb.ivcEnd + eps, pb);
  assert.ok(Math.abs(beforeIvc - afterIvc) < 0.01, `discontinuity at ivcEnd: ${beforeIvc} vs ${afterIvc}`);

  const beforeEject = evaluateSystolicEnvelope(pb.ejectEnd - eps, pb);
  const afterEject = evaluateSystolicEnvelope(pb.ejectEnd + eps, pb);
  assert.ok(Math.abs(beforeEject - afterEject) < 0.01, `discontinuity at ejectEnd: ${beforeEject} vs ${afterEject}`);

  // Check peak occurs during ejection and diastasis is quiet 0
  const peakEject = evaluateSystolicEnvelope(getHvmbStageMidpoint('EJECTION', pb), pb);
  assert.ok(peakEject > 0.85 && peakEject <= 1, `peakEject=${peakEject}`);
  assert.equal(evaluateSystolicEnvelope(getHvmbStageMidpoint('DIASTASIS', pb), pb), 0);
});

test('electrical excitation, untwist recoil, contraction front & cycle curve cache behave physiologically', () => {
  const pb = computeHvmbPhaseBounds({ qrsDuration: 96, pepMs: 92, lvetMs: 285 }, 64);

  const qrsPeak = evaluateElectricalExcitation(pb.qrsEnd * 0.45, pb);
  const qrsDiastasis = evaluateElectricalExcitation(0.92, pb);
  assert.ok(qrsPeak > 0.95, `qrsPeak=${qrsPeak}`);
  assert.equal(qrsDiastasis, 0);

  const ivrPeak = evaluateUntwistRecoil((pb.ejectEnd + pb.ivrEnd) * 0.5, pb);
  const ivrPre = evaluateUntwistRecoil(0.05, pb);
  assert.ok(ivrPeak > 0.7, `ivrPeak=${ivrPeak}`);
  assert.equal(ivrPre, 0);

  const fIvc = evaluateContractionFrontU(pb.ivcEnd * 0.8, pb);
  const fEject = evaluateContractionFrontU((pb.ivcEnd + pb.ejectEnd) * 0.5, pb);
  const fIvr = evaluateContractionFrontU((pb.ejectEnd + pb.ivrEnd) * 0.5, pb);
  const fRest = evaluateContractionFrontU(0.92, pb);
  assert.equal(fIvc.active, true);
  assert.equal(fEject.active, true);
  assert.equal(fIvr.active, true);
  assert.equal(fRest.active, false);
  assert.ok(fIvc.u < fEject.u && fEject.u < fIvr.u, `non-monotonic front: ${fIvc.u}, ${fEject.u}, ${fIvr.u}`);

  const curves = buildHvmbCycleCurves(pb);
  assert.equal(curves.count, HVMB_CYCLE_CURVE_POINTS);
  assert.equal(curves.phases.length, HVMB_CYCLE_CURVE_POINTS);
  assert.equal(curves.systolic.length, HVMB_CYCLE_CURVE_POINTS);
  assert.equal(curves.electrical.length, HVMB_CYCLE_CURVE_POINTS);
  assert.equal(curves.untwist.length, HVMB_CYCLE_CURVE_POINTS);
});

test('computeHvmbAccStats handles empty/malformed buffers, computes clean recoil, and gates gross motion', () => {
  const empty = computeHvmbAccStats([]);
  assert.equal(empty.hasAccStream, false);
  assert.equal(empty.recoilBoost, 1.0);
  assert.equal(empty.excessiveMotion, false);

  const quiet = computeHvmbAccStats(synthAcc(240, 0.025));
  assert.equal(quiet.hasAccStream, true);
  assert.equal(quiet.excessiveMotion, false);
  assert.ok(quiet.recoilBoost >= 0.94 && quiet.recoilBoost <= 1.18, `recoilBoost=${quiet.recoilBoost}`);

  // Walking / gross movement (> 0.45 G dynamic RMS) must gate motion and neutralize recoilBoost
  const moving = computeHvmbAccStats(synthAcc(240, 0.55));
  assert.equal(moving.hasAccStream, true);
  assert.equal(moving.excessiveMotion, true);
  assert.equal(moving.recoilBoost, 1.0);
});

test('evaluateHvmbSqiGate enforces epoch rejection, >20% beat artifact rate, and excessive thoracic motion', () => {
  assert.deepEqual(
    evaluateHvmbSqiGate({ epochRejected: false, artifactRate: 0.15, excessiveMotion: false }),
    { gated: false, reason: 'NONE', artifactPct: 15 }
  );
  assert.deepEqual(
    evaluateHvmbSqiGate({ epochRejected: false, artifactRate: 0.20, excessiveMotion: false }),
    { gated: false, reason: 'NONE', artifactPct: 20 }
  );
  assert.deepEqual(
    evaluateHvmbSqiGate({ epochRejected: false, artifactRate: 0.24, excessiveMotion: false }),
    { gated: true, reason: 'HIGH_ARTIFACT', artifactPct: 24 }
  );
  assert.deepEqual(
    evaluateHvmbSqiGate({ epochRejected: true, artifactRate: 0.02, excessiveMotion: false }),
    { gated: true, reason: 'EPOCH_REJECTED', artifactPct: 2 }
  );
  assert.deepEqual(
    evaluateHvmbSqiGate({ epochRejected: false, artifactRate: 0.03, excessiveMotion: true }),
    { gated: true, reason: 'EXCESSIVE_MOTION', artifactPct: 3 }
  );
});

test('evaluateHvmbWarmup requires fresh valid BPM, non-calibrating state, and minimum clean beats', () => {
  const standby = evaluateHvmbWarmup({
    hasFreshSignal: false,
    bpm: 0,
    cleanBeatCount: 0,
    mobiusState: 'CALIBRATING'
  });
  assert.equal(standby.hasActiveSignal, false);
  assert.equal(standby.isWarmedUp, false);
  assert.equal(standby.warmupPct, 0);

  const partial = evaluateHvmbWarmup({
    hasFreshSignal: true,
    bpm: 66,
    cleanBeatCount: 2,
    mobiusState: 'COILED_FLOW'
  });
  assert.equal(partial.hasActiveSignal, true);
  assert.equal(partial.isWarmedUp, false);
  assert.equal(partial.beatsRemaining, HVMB_WARMUP_BEATS - 2);

  const stillCalibrating = evaluateHvmbWarmup({
    hasFreshSignal: true,
    bpm: 66,
    cleanBeatCount: 8,
    mobiusState: 'CALIBRATING'
  });
  assert.equal(stillCalibrating.isWarmedUp, false);

  const ready = evaluateHvmbWarmup({
    hasFreshSignal: true,
    bpm: 66,
    cleanBeatCount: HVMB_WARMUP_BEATS,
    mobiusState: 'COILED_FLOW'
  });
  assert.equal(ready.hasActiveSignal, true);
  assert.equal(ready.isWarmedUp, true);
  assert.equal(ready.warmupPct, 100);
});

test('resolveHvmbProvenance never labels simulator or disconnected signals as Polar H10 MEASURED', () => {
  // Simulator: ALL electrical & mechanical outputs must be MODEL; scalar must be EXPLORATORY
  const sim = resolveHvmbProvenance({
    isConnected: true,
    isSimulating: true,
    hasFreshSignal: true,
    qtcFridericia: 412,
    qrsDuration: 94,
    mechanicalSource: 'SCG_LIVE',
    isAccActive: true
  });
  assert.equal(sim.mode, 'SIMULATOR');
  assert.equal(sim.isRealHardware, false);
  assert.equal(sim.ecgProvenance, 'MODEL');
  assert.equal(sim.pepProvenance, 'MODEL');
  assert.equal(sim.twistProvenance, 'MODEL');
  assert.equal(sim.loopBalanceProvenance, 'MODEL');

  // Connected real Polar H10 with ECG + SCG
  const polarFull = resolveHvmbProvenance({
    isConnected: true,
    isSimulating: false,
    hasFreshSignal: true,
    qtcFridericia: 408,
    qrsDuration: 92,
    mechanicalSource: 'SCG_LIVE',
    isAccActive: true
  });
  assert.equal(polarFull.mode, 'POLAR_ECG_SCG');
  assert.equal(polarFull.isRealHardware, true);
  assert.equal(polarFull.ecgProvenance, 'MEASURED');
  assert.equal(polarFull.pepProvenance, 'MEASURED');
  assert.equal(polarFull.twistProvenance, 'MODEL');
  assert.equal(polarFull.loopBalanceProvenance, 'MODEL');

  // Connected real Polar H10 ECG-only (no live SCG)
  const polarEcgOnly = resolveHvmbProvenance({
    isConnected: true,
    isSimulating: false,
    hasFreshSignal: true,
    qtcFridericia: 408,
    qrsDuration: 92,
    mechanicalSource: 'ECG_MODEL',
    isAccActive: false
  });
  assert.equal(polarEcgOnly.mode, 'POLAR_ECG_ONLY');
  assert.equal(polarEcgOnly.ecgProvenance, 'MEASURED');
  assert.equal(polarEcgOnly.pepProvenance, 'MODEL');

  // Connected BLE HRM only (no raw ECG QTc/QRS)
  const hrmOnly = resolveHvmbProvenance({
    isConnected: true,
    isSimulating: false,
    hasFreshSignal: true,
    qtcFridericia: 0,
    qrsDuration: 0,
    mechanicalSource: 'ECG_MODEL',
    isAccActive: false
  });
  assert.equal(hrmOnly.mode, 'POLAR_HRM_ONLY');
  assert.equal(hrmOnly.ecgProvenance, 'MODEL');
  assert.equal(hrmOnly.pepProvenance, 'MODEL');

  // Disconnected standby
  const standby = resolveHvmbProvenance({
    isConnected: false,
    isSimulating: false,
    hasFreshSignal: false,
    qtcFridericia: 0,
    qrsDuration: 0
  });
  assert.equal(standby.mode, 'STANDBY');
  assert.equal(standby.ecgProvenance, 'MODEL');
});

test('the spiral flow is the mean of how alike the beats are and how evenly they ride the breath', () => {
  const flow = (coherence: number, cancelled: number) => {
    const m = computeHvmbMetrics(400, 90, 950, coherence, 12, cancelled);
    return [m.scalarCancellationIndex, m.spiralFlow, m.mobiusState];
  };
  assert.deepEqual(flow(60, 0.96), [96, 78, 'PHASE_CONJUGATE']);
  assert.deepEqual(flow(20, 0.96), [96, 58, 'COILED_FLOW']);
  assert.deepEqual(flow(10, 0.5), [50, 30, 'TURBULENT_VORTEX']);
  // Without an ECG only the breath is known
  assert.deepEqual(flow(60, 0), [0, 60, 'COILED_FLOW']);
});

test('stepHvmbCoherentHysteresis confirms lock over 2 ticks and drops immediately on SQI gate', () => {
  let st = INITIAL_HVMB_COHERENT_STATE;
  const good = {
    hasFreshData: true,
    isWarmedUp: true,
    sqiGated: false,
    mobiusState: 'PHASE_CONJUGATE' as const,
    spiralFlow: 78
  };

  st = stepHvmbCoherentHysteresis(st, good);
  assert.equal(st.locked, false);
  assert.equal(st.pending, 1);

  st = stepHvmbCoherentHysteresis(st, good);
  assert.equal(st.locked, true);
  assert.equal(st.pending, 0);

  // Hysteresis holds through slight dip to 67%
  st = stepHvmbCoherentHysteresis(st, { ...good, mobiusState: 'COILED_FLOW', spiralFlow: 67 });
  assert.equal(st.locked, true);

  // SQI contamination unlocks immediately
  st = stepHvmbCoherentHysteresis(st, { ...good, sqiGated: true });
  assert.equal(st.locked, false);
  assert.equal(st.pending, 0);
});

test('canPersistHvmbData, sanitizeHvmbRecords & mergeHvmbRecords strictly enforce real-hardware-only persistence', () => {
  // Blocked in simulator
  assert.equal(
    canPersistHvmbData({
      isConnected: true,
      isSimulating: true,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: false
    }),
    false
  );
  // Blocked when disconnected
  assert.equal(
    canPersistHvmbData({
      isConnected: false,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: false
    }),
    false
  );
  // Blocked when SQI gated or warming up
  assert.equal(
    canPersistHvmbData({
      isConnected: true,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: true
    }),
    false
  );
  assert.equal(
    canPersistHvmbData({
      isConnected: true,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: false,
      sqiGated: false
    }),
    false
  );
  // Allowed ONLY on clean, fresh, warmed-up connected hardware
  assert.equal(
    canPersistHvmbData({
      isConnected: true,
      isSimulating: false,
      hasFreshData: true,
      isWarmedUp: true,
      sqiGated: false
    }),
    true
  );

  // Blocked merge leaves records untouched
  const blocked = mergeHvmbRecords(EMPTY_HVMB_RECORDS, {
    currentStreakSec: 90,
    coherentTickIncrement: 1,
    measuredQtcFMs: 410,
    measuredPepMs: 95,
    allowPersist: false
  });
  assert.equal(blocked.changed, false);
  assert.deepEqual(blocked.records, EMPTY_HVMB_RECORDS);

  // Allowed merge records clean hardware baselines & bests
  const allowed = mergeHvmbRecords(EMPTY_HVMB_RECORDS, {
    currentStreakSec: 42,
    coherentTickIncrement: 1,
    measuredQtcFMs: 406,
    measuredPepMs: 98,
    allowPersist: true
  });
  assert.equal(allowed.changed, true);
  assert.equal(allowed.newBestStreak, true);
  assert.deepEqual(allowed.records, {
    longestCoherentStreakSec: 42,
    totalCoherentSec: 1,
    restingQtcFMs: 406,
    restingPepMs: 98
  });

  // Corrupt storage sanitization
  assert.deepEqual(
    sanitizeHvmbRecords({
      longestCoherentStreakSec: -10,
      totalCoherentSec: 15.8,
      restingQtcFMs: 9999,
      restingPepMs: 12
    }),
    {
      longestCoherentStreakSec: 0,
      totalCoherentSec: 15,
      restingQtcFMs: 0,
      restingPepMs: 0
    }
  );
});
