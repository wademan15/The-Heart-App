import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CPC_FS,
  CPC_MIN_SAMPLES,
  analyzeCoupling,
  bandpassRespBand,
  buildOrbitFrame,
  canPersistCpcHardware,
  computePacerPhaseRad,
  createAccIngestState,
  describeRespSource,
  detectRrBufferChange,
  evaluateCpcQuality,
  fingerprintRrBuffer,
  ingestAccSamples,
  resampleRrOntoGrid,
  resolveCpcProvenance,
  resolveHardwareConnected,
  selectBestBreathAxis,
  stepLockHysteresis,
  summarizeRecentRr,
  zeroCrossHz
} from '../services/cardiopulmonaryDsp.ts';
import type { AccSample, LockHysteresisState } from '../services/cardiopulmonaryDsp.ts';

function synthSine(freqHz: number, durationSec: number, fs = CPC_FS, phaseRad = 0, amp = 1): number[] {
  const n = Math.round(durationSec * fs);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    out[i] = amp * Math.sin(2 * Math.PI * freqHz * (i / fs) + phaseRad);
  }
  return out;
}

function makeRng(seed = 2026) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296 - 0.5;
  };
}

test('analyzeCoupling detects strong 0.10 Hz cardiopulmonary lock, accurate phase, and breath rate', () => {
  const breath = synthSine(0.1, 60, CPC_FS, 0, 1);
  // RR leads breath by +45 deg
  const phaseRad = (45 * Math.PI) / 180;
  const rr = synthSine(0.1, 60, CPC_FS, phaseRad, 40);

  const res = analyzeCoupling(rr, breath, CPC_FS);
  assert.notEqual(res, null);
  assert.ok(res!.segments >= 5, `segments=${res!.segments}`);
  assert.ok(res!.cpcAtBreath > 95, `cpcAtBreath=${res!.cpcAtBreath}`);
  assert.ok(res!.phaseStability > 95, `phaseStability=${res!.phaseStability}`);
  assert.ok(Math.abs(res!.breathHz - 0.1) < 0.005, `breathHz=${res!.breathHz}`);
  assert.ok(Math.abs(res!.phaseDeg - 45) < 4, `phaseDeg=${res!.phaseDeg}`);
});

test('analyzeCoupling detects 0.25 Hz (15/min) HFC breathing with high HFC/LFC ratio', () => {
  const breath = synthSine(0.25, 60, CPC_FS, 0, 1);
  const rr = synthSine(0.25, 60, CPC_FS, -Math.PI / 3, 28); // -60 deg lag

  const res = analyzeCoupling(rr, breath, CPC_FS);
  assert.notEqual(res, null);
  assert.ok(res!.cpcAtBreath > 95, `cpcAtBreath=${res!.cpcAtBreath}`);
  assert.ok(Math.abs(res!.breathHz - 0.25) < 0.006, `breathHz=${res!.breathHz}`);
  assert.ok(Math.abs(res!.phaseDeg - -60) < 4, `phaseDeg=${res!.phaseDeg}`);
  assert.ok(res!.hfcLfcRatio > 10, `hfcLfcRatio=${res!.hfcLfcRatio}`);
});

test('analyzeCoupling refuses to report with fewer than 3 Welch segments (<32 s)', () => {
  const shortBreath = synthSine(0.1, 24, CPC_FS);
  const shortRr = synthSine(0.1, 24, CPC_FS);
  assert.equal(analyzeCoupling(shortRr, shortBreath, CPC_FS), null);
});

test('analyzeCoupling suppresses false coherence on uncorrelated noise via Benignus bias correction', () => {
  const rndA = makeRng(1111);
  const rndB = makeRng(9999);
  const n = 60 * CPC_FS;
  const breath = Array.from({ length: n }, () => rndA() * 2);
  const rr = Array.from({ length: n }, () => rndB() * 40);

  const res = analyzeCoupling(rr, breath, CPC_FS);
  assert.notEqual(res, null);
  assert.ok(res!.cpcAtBreath < 35, `expected low noise CPC, got ${res!.cpcAtBreath}`);
  assert.ok(res!.phaseStability < 70, `expected low noise stability, got ${res!.phaseStability}`);
});

test('bandpassRespBand removes DC and ultra-slow drift while preserving 0.10 Hz zero-phase wave', () => {
  const n = 60 * CPC_FS;
  const raw = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const t = i / CPC_FS;
    raw[i] = 1.0 + 0.004 * t + 0.05 * Math.sin(2 * Math.PI * 0.1 * t);
  }
  const filtered = bandpassRespBand(raw, CPC_FS);
  const hz = zeroCrossHz(filtered.slice(24, n - 24), CPC_FS);
  assert.notEqual(hz, null);
  assert.ok(Math.abs((hz as number) - 0.1) < 0.005, `hz=${hz}`);

  // Verify near-zero mean after DC removal
  const mid = filtered.slice(40, n - 40);
  const mean = mid.reduce((a, b) => a + b, 0) / mid.length;
  assert.ok(Math.abs(mean) < 0.005, `mean=${mean}`);
});

test('ingestAccSamples downsamples to 4 Hz and cleanly resets on empty buffer, backwards clock, and >2 s gaps', () => {
  const state = createAccIngestState();
  const baseT = 100_000;

  // Stream 4 s of 20 Hz synthetic ACC samples
  const batch1: AccSample[] = [];
  for (let i = 0; i < 80; i++) {
    const t = baseT + i * 50;
    batch1.push({ t, x: 0.01, y: 0.02 * Math.sin((2 * Math.PI * 0.1 * i) / 20), z: 1.0 });
  }
  const r1 = ingestAccSamples(state, batch1, 1000);
  assert.equal(r1.resetDetected, false);
  assert.ok(state.t.length >= 14, `t.length=${state.t.length}`);

  // Empty buffer triggers clean reset
  const rEmpty = ingestAccSamples(state, [], 1500);
  assert.equal(rEmpty.resetDetected, true);
  assert.equal(state.t.length, 0);
  assert.equal(state.lastAccT, 0);

  // Refill then simulate backwards timestamp jump (e.g. simulator restart)
  ingestAccSamples(state, batch1, 2000);
  assert.ok(state.t.length >= 14);
  const restarted: AccSample[] = [
    { t: 1000, x: 0, y: 0.03, z: 1 },
    { t: 1300, x: 0, y: -0.03, z: 1 }
  ];
  const rBack = ingestAccSamples(state, restarted, 2500);
  assert.equal(rBack.resetDetected, true);
  assert.equal(state.lastAccT, 1300);

  // Gap > 2000 ms resets history to avoid filter discontinuities
  const afterGap: AccSample[] = [
    { t: 5000, x: 0, y: 0.02, z: 1 },
    { t: 5300, x: 0, y: 0.01, z: 1 }
  ];
  const rGap = ingestAccSamples(state, afterGap, 6000);
  assert.equal(rGap.resetDetected, true);
  assert.equal(state.t.length, 1);
});

test('selectBestBreathAxis applies 25% sticky hysteresis to prevent rapid axis flipping', () => {
  const weak = synthSine(0.1, 20, CPC_FS, 0, 0.01);
  const slightlyStronger = synthSine(0.1, 20, CPC_FS, 0, 0.0115); // +15% (<25%)
  const clearlyStronger = synthSine(0.1, 20, CPC_FS, 0, 0.02); // +100% (>25%)

  const stay = selectBestBreathAxis([weak, slightlyStronger, weak], 0);
  assert.equal(stay.axis, 0);

  const switchAxis = selectBestBreathAxis([weak, clearlyStronger, weak], 0);
  assert.equal(switchAxis.axis, 1);
});

test('honest provenance invariant: NEVER labels simulated, pacer, global proxy, or offline sources as MEASURED', () => {
  // Real hardware + live CHEST_ACC is the ONLY path to MEASURED
  assert.equal(resolveCpcProvenance('CHEST_ACC', true, false, 'PRIMARY'), 'MEASURED');

  // Simulated CHEST_ACC MUST NEVER be MEASURED
  assert.equal(resolveCpcProvenance('CHEST_ACC', true, true, 'PRIMARY'), 'MODEL');
  assert.equal(resolveCpcProvenance('CHEST_ACC', false, true, 'PRIMARY'), 'MODEL');

  // Synthetic Pacer sine reference MUST NEVER be MEASURED (even on real connected hardware)
  assert.equal(resolveCpcProvenance('PACER', true, false, 'PRIMARY'), 'MODEL');

  // Global analyzer fallback proxy MUST NEVER be MEASURED
  assert.equal(resolveCpcProvenance('GLOBAL', true, false, 'PRIMARY'), 'MODEL');

  // Disconnected hardware MUST NEVER be MEASURED
  assert.equal(resolveCpcProvenance('CHEST_ACC', false, false, 'PRIMARY'), 'MODEL');

  // Frontier exploratory metrics always resolve EXPLORATORY
  assert.equal(resolveCpcProvenance('CHEST_ACC', true, false, 'EXPLORATORY'), 'EXPLORATORY');

  // Simulated source label never claims Polar H10 Measured
  const simLabel = describeRespSource('CHEST_ACC', false, true, 'CLASSICAL');
  assert.ok(!simLabel.includes('Polar H10'), `simLabel=${simLabel}`);
  assert.ok(simLabel.toLowerCase().includes('simulated'), `simLabel=${simLabel}`);
});

test('hardware connection and persistence gating block writes while simulating, offline, or SQI-noisy', () => {
  assert.equal(resolveHardwareConnected(true, 'POLAR_H10_PMD', true), false);
  assert.equal(resolveHardwareConnected(undefined, 'SIMULATOR', false), false);
  assert.equal(resolveHardwareConnected(undefined, 'IDLE', false), false);
  assert.equal(resolveHardwareConnected(undefined, 'POLAR_H10_PMD', false), true);
  assert.equal(resolveHardwareConnected(false, 'POLAR_H10_PMD', false), false);

  assert.equal(canPersistCpcHardware(true, false), true);
  assert.equal(canPersistCpcHardware(true, true), false);
  assert.equal(canPersistCpcHardware(false, false), false);

  // Clean real hardware Polar H10 CHEST_ACC -> can log
  const cleanLive = evaluateCpcQuality({
    epochRejected: false,
    artifactRate: 0.04,
    rrFresh: true,
    accFresh: true,
    pacerActive: false,
    validSamples: CPC_MIN_SAMPLES,
    source: 'CHEST_ACC',
    confidence: 'HIGH',
    cpc: 82,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(cleanLive.signalNoisy, false);
  assert.equal(cleanLive.canLogToMemory, true);

  // High artifact rate (>20%) -> SQI gated, cannot log
  const noisy = evaluateCpcQuality({
    epochRejected: false,
    artifactRate: 0.25,
    rrFresh: true,
    accFresh: true,
    pacerActive: false,
    validSamples: CPC_MIN_SAMPLES,
    source: 'CHEST_ACC',
    confidence: 'HIGH',
    cpc: 82,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(noisy.signalNoisy, true);
  assert.equal(noisy.canLogToMemory, false);

  // epochRejected -> SQI gated, cannot log
  const rejected = evaluateCpcQuality({
    epochRejected: true,
    artifactRate: 0.02,
    rrFresh: true,
    accFresh: true,
    pacerActive: false,
    validSamples: CPC_MIN_SAMPLES,
    source: 'CHEST_ACC',
    confidence: 'HIGH',
    cpc: 82,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(rejected.signalNoisy, true);
  assert.equal(rejected.canLogToMemory, false);

  // Simulator -> NEVER logs even with clean HIGH CHEST_ACC
  const sim = evaluateCpcQuality({
    epochRejected: false,
    artifactRate: 0,
    rrFresh: true,
    accFresh: true,
    pacerActive: false,
    validSamples: CPC_MIN_SAMPLES,
    source: 'CHEST_ACC',
    confidence: 'HIGH',
    cpc: 90,
    isConnected: true,
    isSimulating: true
  });
  assert.equal(sim.canLogToMemory, false);

  // Pacer synthetic reference -> NEVER logs as measured CPC
  const paced = evaluateCpcQuality({
    epochRejected: false,
    artifactRate: 0,
    rrFresh: true,
    accFresh: false,
    pacerActive: true,
    validSamples: CPC_MIN_SAMPLES,
    source: 'PACER',
    confidence: 'HIGH',
    cpc: 88,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(paced.canLogToMemory, false);
});

test('stepLockHysteresis enforces 5 s dwell, exit margin, and pauses lock entry during SQI noise', () => {
  let state: LockHysteresisState = { locked: false, enterCount: 0, exitCount: 0 };

  // 4 clean ticks above threshold -> not yet locked
  for (let i = 0; i < 4; i++) {
    const step = stepLockHysteresis(state, {
      cpc: 72,
      phaseStability: 75,
      confidence: 'HIGH',
      hasSpectral: true,
      threshold: 60,
      signalNoisy: false,
      rrFresh: true
    });
    state = step.state;
    assert.equal(state.locked, false);
    assert.equal(step.justLocked, false);
  }

  // SQI noise on tick 5 resets enterCount and prevents lock chime
  const noisyStep = stepLockHysteresis(state, {
    cpc: 75,
    phaseStability: 80,
    confidence: 'HIGH',
    hasSpectral: true,
    threshold: 60,
    signalNoisy: true,
    rrFresh: true
  });
  state = noisyStep.state;
  assert.equal(state.locked, false);
  assert.equal(state.enterCount, 0);
  assert.equal(noisyStep.justLocked, false);

  // 5 clean consecutive ticks confirm lock on tick 5
  let triggered = false;
  for (let i = 0; i < 5; i++) {
    const step = stepLockHysteresis(state, {
      cpc: 70,
      phaseStability: 68,
      confidence: 'MEDIUM',
      hasSpectral: true,
      threshold: 60,
      signalNoisy: false,
      rrFresh: true
    });
    state = step.state;
    if (step.justLocked) triggered = true;
  }
  assert.equal(state.locked, true);
  assert.equal(triggered, true);

  // Dipping slightly below threshold (56 >= 60 - 8) holds lock via hysteresis margin
  for (let i = 0; i < 6; i++) {
    state = stepLockHysteresis(state, {
      cpc: 56,
      phaseStability: 65,
      confidence: 'MEDIUM',
      hasSpectral: true,
      threshold: 60,
      signalNoisy: false,
      rrFresh: true
    }).state;
  }
  assert.equal(state.locked, true);

  // Dropping below exit margin (< 52) for 5 s releases lock
  for (let i = 0; i < 5; i++) {
    state = stepLockHysteresis(state, {
      cpc: 45,
      phaseStability: 65,
      confidence: 'MEDIUM',
      hasSpectral: true,
      threshold: 60,
      signalNoisy: false,
      rrFresh: true
    }).state;
  }
  assert.equal(state.locked, false);
});

test('computePacerPhaseRad maps all 4 breath phases consistently with Baselli ARX gating windows', () => {
  assert.equal(computePacerPhaseRad('Inhale', 0), 0);
  assert.ok(Math.abs((computePacerPhaseRad('Inhale', 0.5) as number) - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs((computePacerPhaseRad('Hold (Full)', 0.5) as number) - Math.PI) < 1e-6);
  assert.ok(Math.abs((computePacerPhaseRad('Exhale', 0.2) as number) - Math.PI * 1.2) < 1e-6);
  assert.equal(computePacerPhaseRad('Hold (Empty)', 0.7), 0);
  assert.equal(computePacerPhaseRad(null, 0.5), undefined);
});

test('RR buffer fingerprinting, resampling, summary, and cached orbit framing handle resets and valid data', () => {
  const fp1 = fingerprintRrBuffer([800, 810, 820, 830]);
  const fp2 = fingerprintRrBuffer([800, 810, 820, 830, 840]);
  const fpEmpty = fingerprintRrBuffer([]);
  assert.equal(detectRrBufferChange(null, fp1), 'NEW_BEAT');
  assert.equal(detectRrBufferChange(fp1, fp1), 'UNCHANGED');
  assert.equal(detectRrBufferChange(fp1, fp2), 'NEW_BEAT');
  assert.equal(detectRrBufferChange(fp2, fp1), 'RESET');
  assert.equal(detectRrBufferChange(fp2, fpEmpty), 'EMPTY');

  // Resample onto uniform 4 Hz grid
  const rr = Array.from({ length: 40 }, (_, i) => 850 + 40 * Math.sin(i * 0.4));
  const tEnd = 50_000;
  const grid = Array.from({ length: 40 }, (_, i) => tEnd - (39 - i) * 250);
  const resampled = resampleRrOntoGrid(rr, tEnd, grid);
  assert.equal(resampled.length, 40);
  assert.ok(resampled.every(v => v >= 780 && v <= 920));

  // Recent RR summary
  const sum = summarizeRecentRr([800, 820, 780, 820, 780]);
  assert.ok(sum.bpm >= 74 && sum.bpm <= 76, `bpm=${sum.bpm}`);
  assert.ok(sum.rmssd > 20, `rmssd=${sum.rmssd}`);
  assert.equal(summarizeRecentRr([]).bpm, 0);

  // Cached orbit framing
  const fb = synthSine(0.1, 32, CPC_FS, 0, 0.05);
  const fr = synthSine(0.1, 32, CPC_FS, Math.PI / 2, 35);
  const orbit = buildOrbitFrame(fb, fr, 0.1, 'CHEST_ACC', CPC_FS);
  assert.equal(orbit.ready, true);
  assert.equal(orbit.source, 'CHEST_ACC');
  assert.ok(orbit.count >= 60);
  for (let i = 0; i < orbit.count; i++) {
    assert.ok(Math.abs(orbit.xNorm[i]) <= 1.151);
    assert.ok(Math.abs(orbit.yNorm[i]) <= 1.151);
  }
});
