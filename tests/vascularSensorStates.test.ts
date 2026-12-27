import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateVascularGate } from '../services/vascularDsp.ts';
import {
  buildVascularIntuitiveCoaching,
  computeVascularIntuitiveSummary
} from '../components/modules/vascular/vascularIntuitiveCanvas.ts';

const NOW = 1_700_000_000_000;

function runState(opts: {
  isCameraActive: boolean;
  hasStrap: boolean;
  isSimulating?: boolean;
  patMs?: number;
  pttMs?: number;
  sqi?: number;
  beatCount?: number;
}) {
  const gate = evaluateVascularGate({
    patMs: opts.patMs ?? 0,
    pttMs: opts.pttMs ?? 0,
    sqi: opts.sqi ?? 0,
    beatCount: opts.beatCount ?? 0,
    cameraState: opts.isCameraActive ? 'SEARCHING' : 'OFF',
    thermalState: 'NORMAL',
    calibrationStatus: 'UNCALIBRATED',
    estSys: 0,
    estDia: 0,
    anchor: null,
    nowMs: NOW,
    isCameraActive: opts.isCameraActive,
    isConnected: opts.hasStrap,
    isSimulating: Boolean(opts.isSimulating),
    isPpgFresh: (opts.patMs ?? 0) > 0,
    isBeatStreamFresh: (opts.beatCount ?? 0) > 0
  });

  const summary = computeVascularIntuitiveSummary({
    gate,
    sqi: opts.sqi ?? 0,
    perfusion: 0,
    primaryTransitMs: opts.pttMs ?? 0,
    primaryDeltaMs: (opts.beatCount ?? 0) >= 8 ? 2.5 : null,
    pwv: 0,
    sys: 0,
    dia: 0,
    isCameraActive: opts.isCameraActive,
    hasStrap: opts.hasStrap,
    isSimulating: Boolean(opts.isSimulating)
  });

  const coaching = buildVascularIntuitiveCoaching({
    gate,
    primaryDeltaMs: (opts.beatCount ?? 0) >= 8 ? 2.5 : null,
    summary,
    isFrozen: false,
    pacerRunning: false,
    isCameraActive: opts.isCameraActive,
    hasStrap: opts.hasStrap,
    isSimulating: Boolean(opts.isSimulating)
  });

  return { gate, summary, coaching };
}

test('Pulse Travel handles all four camera/strap states accurately without telling users to tap camera when camera is on', () => {
  // 1. Neither on
  const neither = runState({ isCameraActive: false, hasStrap: false });
  assert.equal(neither.gate.stage, 'STANDBY');
  assert.match(neither.summary.shiftSub, /chest strap/i);
  assert.match(neither.summary.shiftSub, /Fingertip Camera/i);
  assert.match(neither.coaching.text, /chest strap/i);
  assert.match(neither.coaching.text, /Use Fingertip Camera/i);

  // 2. Camera only (camera on, strap off)
  const camOnly = runState({ isCameraActive: true, hasStrap: false });
  assert.equal(camOnly.gate.isRealHardware, false);
  assert.equal(camOnly.gate.canPersistHardware, false);
  assert.equal(camOnly.summary.tierLabel, 'Needs Strap');
  assert.doesNotMatch(camOnly.summary.shiftSub, /Tap Use Fingertip Camera/i);
  assert.doesNotMatch(camOnly.coaching.text, /Tap Use Fingertip Camera/i);
  assert.match(camOnly.summary.shiftSub, /chest strap/i);
  assert.match(camOnly.coaching.text, /Camera is on/i);
  assert.match(camOnly.coaching.text, /chest strap/i);

  // 3. Strap only (strap on, camera off)
  const strapOnly = runState({ isCameraActive: false, hasStrap: true });
  assert.equal(strapOnly.gate.stage, 'STANDBY');
  assert.match(strapOnly.summary.shiftSub, /Strap live/i);
  assert.match(strapOnly.summary.shiftSub, /Use Fingertip Camera/i);
  assert.match(strapOnly.coaching.text, /Chest strap is live/i);
  assert.match(strapOnly.coaching.text, /Use Fingertip Camera/i);

  // 4a. Both on (acquiring before first aligned beats)
  const bothAcquiring = runState({ isCameraActive: true, hasStrap: true });
  assert.equal(bothAcquiring.gate.stage, 'ACQUIRING');
  assert.doesNotMatch(bothAcquiring.summary.shiftSub, /Tap Use Fingertip Camera/i);
  assert.doesNotMatch(bothAcquiring.coaching.text, /Tap Use Fingertip Camera/i);
  assert.match(bothAcquiring.coaching.text, /Cover the rear camera/i);

  // 4b. Both on and tracking live beats
  const bothTracking = runState({
    isCameraActive: true,
    hasStrap: true,
    patMs: 255,
    pttMs: 205,
    sqi: 86,
    beatCount: 12
  });
  assert.equal(bothTracking.gate.stage, 'TRACKING');
  assert.equal(bothTracking.gate.isRealHardware, true);
  assert.equal(bothTracking.summary.ready, true);
  assert.ok(bothTracking.summary.vesselEasePct !== null);
});

test('Pulse Travel demo mode stays usable without falsely claiming strap is missing', () => {
  const demo = runState({
    isCameraActive: true,
    hasStrap: false,
    isSimulating: true,
    patMs: 250,
    pttMs: 200,
    sqi: 88,
    beatCount: 12
  });
  assert.equal(demo.gate.isRealHardware, false);
  assert.equal(demo.summary.ready, true);
  assert.notEqual(demo.summary.tierLabel, 'Needs Strap');
});
