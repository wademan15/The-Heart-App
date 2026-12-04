import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACC_MIN_TILT_SAMPLES,
  ECG_MIN_LIVE_SAMPLES,
  KNEE_CM,
  PROBE_MAX_CM,
  PROBE_MIN_CM,
  R0_CM,
  REF_BPM,
  SENSORS,
  bentovBoundaryPct,
  buildEcgVectorLoop,
  buildSyntheticVectorLoop,
  canPersistMcgData,
  chartCmForX,
  chartXForCm,
  chartYForFt,
  chartYForPct,
  computeDipoleMetrics,
  computeProbeAudioParams,
  computeRespiratoryAxisTiltRad,
  evaluateMcgSqiGate,
  extractEcgDipoleFrame,
  fieldAtPt,
  formatField,
  maxDetectCm,
  mcgWaveform,
  peakChestFieldPt,
  resolveMcgSignalSource,
  type AccSample,
  type EcgSample
} from '../services/mcg_dipoleDsp.ts';

function synthEcg(count: number, dcOffset = 0.25, peakMv = 1.4, rPeakIndex = Math.floor(count * 0.6)): EcgSample[] {
  const out: EcgSample[] = new Array(count);
  for (let k = 0; k < count; k++) {
    const dt = (k - rPeakIndex) / 130;
    const spike = peakMv * Math.exp(-0.5 * (dt / 0.011) ** 2);
    const tWave = 0.3 * peakMv * Math.exp(-0.5 * ((dt - 0.22) / 0.04) ** 2);
    out[k] = { i: k * (1000 / 130), v: dcOffset + spike + tWave };
  }
  return out;
}

function synthAcc(count: number, zDrift: number): AccSample[] {
  const out: AccSample[] = new Array(count);
  for (let k = 0; k < count; k++) {
    // Baseline near 0.95g, recent tail shifted by zDrift
    const z = k >= count - 16 ? 0.95 + zDrift : 0.95;
    out[k] = { t: k * 5, x: 0.01, y: 0.02, z };
  }
  return out;
}

test('peakChestFieldPt scales linearly with R-wave amplitude and clamps safely', () => {
  assert.ok(Math.abs(peakChestFieldPt(1.15) - 50) < 1e-9);
  assert.ok(Math.abs(peakChestFieldPt(0) - 50) < 1e-9, 'zero falls back to 1.15 mV reference');
  assert.ok(Math.abs(peakChestFieldPt(NaN) - 50) < 1e-9, 'NaN falls back cleanly');
  assert.ok(Math.abs(peakChestFieldPt(0.15) - 20) < 1e-9, 'clamps to lower bound 0.4x = 20 pT');
  assert.ok(Math.abs(peakChestFieldPt(5.0) - 110) < 1e-9, 'clamps to upper bound 2.2x = 110 pT');
});

test('fieldAtPt obeys exact 1/r^3 inverse-cube dipole attenuation', () => {
  const b0 = 50;
  assert.ok(Math.abs(fieldAtPt(R0_CM, b0) - 50) < 1e-9);
  assert.ok(Math.abs(fieldAtPt(2, b0) - 50) < 1e-9, 'distances below r0 clamp to chest wall');
  assert.ok(Math.abs(fieldAtPt(10, b0) - 50 / 8) < 1e-9, 'doubling distance cuts field to 1/8');
  assert.ok(Math.abs(fieldAtPt(50, b0) - 0.05) < 1e-9, '10x distance cuts field to 1/1000');
  assert.equal(fieldAtPt(10, -5), 0);
  assert.equal(fieldAtPt(10, NaN), 0);
});

test('maxDetectCm is the exact inverse of fieldAtPt and returns null for undetectable floors', () => {
  const b0 = 50;
  const squidReach = maxDetectCm(SENSORS[0].floorPt, b0);
  const opmReach = maxDetectCm(SENSORS[1].floorPt, b0);
  const fluxgateReach = maxDetectCm(SENSORS[2].floorPt, b0);
  const phoneReach = maxDetectCm(SENSORS[3].floorPt, b0);

  assert.ok(squidReach !== null && squidReach > 100);
  assert.ok(opmReach !== null && opmReach > 50 && opmReach < squidReach);
  assert.equal(fluxgateReach, null, '100 pT fluxgate floor exceeds 50 pT chest field');
  assert.equal(phoneReach, null, '0.1 uT phone floor cannot detect cardiac dipole');

  // Verify round-trip B(reach) == floorPt
  assert.ok(Math.abs(fieldAtPt(squidReach!, b0) - SENSORS[0].floorPt) < 1e-9);
  assert.ok(Math.abs(fieldAtPt(opmReach!, b0) - SENSORS[1].floorPt) < 1e-9);
});

test('bentovBoundaryPct decays monotonically from chest wall across 10 cm knee to far tail', () => {
  const near = bentovBoundaryPct(5);
  const knee = bentovBoundaryPct(KNEE_CM);
  const tail = bentovBoundaryPct(46);
  const far = bentovBoundaryPct(150);

  assert.ok(near > knee && knee > tail && tail >= far);
  assert.ok(near <= 100 && far >= 0.5);
  assert.ok(Number.isFinite(bentovBoundaryPct(NaN)));
});

test('computeDipoleMetrics returns consistent sensor ladder and relative ratios', () => {
  const atKnee = computeDipoleMetrics(10, 1.15);
  assert.ok(Math.abs(atKnee.b0Pt - 50) < 1e-9);
  assert.ok(Math.abs(atKnee.fieldPt - 6.25) < 1e-9);
  assert.equal(atKnee.formatted.unit, 'pT');
  assert.deepEqual(
    atKnee.detectingHere.map(s => s.key),
    ['squid', 'opm']
  );
  assert.ok(atKnee.vsMeg > 80 && atKnee.vsMeg < 85);
  assert.equal(atKnee.earthLog, 7);

  const far = computeDipoleMetrics(150, 1.15);
  assert.equal(far.detectingHere.length, 0, 'at 150 cm, 50*(5/150)^3 = 1.85 fT < 2 fT SQUID floor');
  assert.equal(far.formatted.unit, 'fT');
});

test('formatField covers nT, pT, fT, zero, and non-finite inputs cleanly', () => {
  assert.equal(formatField(1500).unit, 'nT');
  assert.equal(formatField(50).unit, 'pT');
  assert.equal(formatField(0.075).unit, 'fT');
  assert.equal(formatField(0.075).value, '75');
  assert.equal(formatField(0).value, '0.0');
  assert.equal(formatField(NaN).unit, 'fT');
});

test('mcgWaveform peaks near R-wave (0.20 s) and rejects negative or NaN time', () => {
  const rPeak = mcgWaveform(0.2);
  const tWave = mcgWaveform(0.42);
  assert.ok(rPeak > 0.9 && rPeak <= 1.05, `rPeak=${rPeak}`);
  assert.ok(tWave > 0.25 && tWave < 0.4, `tWave=${tWave}`);
  assert.equal(mcgWaveform(-0.1), 0);
  assert.equal(mcgWaveform(NaN), 0);
});

test('extractEcgDipoleFrame rejects short/empty/NaN buffers and preserves narrow R-peaks in trace', () => {
  const trace = new Float32Array(120);
  assert.equal(extractEcgDipoleFrame([], trace).valid, false);
  assert.equal(extractEcgDipoleFrame(synthEcg(ECG_MIN_LIVE_SAMPLES - 1), trace).valid, false);
  assert.equal(
    extractEcgDipoleFrame(
      Array.from({ length: 100 }, (_, i) => ({ i, v: NaN })),
      trace
    ).valid,
    false
  );

  // 480 samples downsampled to 120 columns (4:1 ratio): extremum preservation must keep R-peak near 1.0
  const ecg = synthEcg(480, 0.4, 1.6, 290);
  const frame = extractEcgDipoleFrame(ecg, trace, 120);
  assert.equal(frame.valid, true);
  assert.equal(frame.traceCount, 120);
  assert.ok(frame.estimatedRWaveMv > 1.3 && frame.estimatedRWaveMv < 1.7, `estimatedRWaveMv=${frame.estimatedRWaveMv}`);

  let peakTrace = 0;
  for (let i = 0; i < frame.traceCount; i++) {
    if (trace[i] > peakTrace) peakTrace = trace[i];
  }
  assert.ok(peakTrace > 0.95, `expected preserved R-peak > 0.95, got ${peakTrace}`);

  // Interpolation path when win < traceCols
  const shortEcg = synthEcg(80, 0, 1.2, 40);
  const interpTrace = new Float32Array(160);
  const shortFrame = extractEcgDipoleFrame(shortEcg, interpTrace, 160);
  assert.equal(shortFrame.valid, true);
  assert.equal(shortFrame.traceCount, 160);
});

test('buildSyntheticVectorLoop and buildEcgVectorLoop produce bounded finite 3D vertices', () => {
  const verts = 97;
  const out = new Float32Array(verts * 3);
  buildSyntheticVectorLoop(out, verts);
  let nonZero = 0;
  for (let i = 0; i < out.length; i++) {
    assert.ok(Number.isFinite(out[i]));
    if (out[i] !== 0) nonZero++;
  }
  assert.ok(nonZero > verts);

  assert.equal(buildEcgVectorLoop(synthEcg(20), 0, 1, out, verts), false);
  const ok = buildEcgVectorLoop(synthEcg(200), 0.25, 1.4, out, verts);
  assert.equal(ok, true);
  for (let i = 0; i < verts; i++) {
    assert.ok(Math.abs(out[i * 3]) <= 0.45 + 1e-6);
    assert.ok(Math.abs(out[i * 3 + 2]) <= 0.28 + 1e-6);
  }
});

test('computeRespiratoryAxisTiltRad follows priority ACC -> PACER -> RESP_RATE -> NONE', () => {
  const accTilt = computeRespiratoryAxisTiltRad({
    acc: synthAcc(ACC_MIN_TILT_SAMPLES + 20, 0.06),
    respRateBpm: 6,
    breathPhaseRad: Math.PI / 2,
    dockedOrbScale: 0.9
  });
  assert.equal(accTilt.source, 'ACC');
  assert.ok(accTilt.tiltRad > 0 && accTilt.tiltRad <= 0.085);

  const pacerTilt = computeRespiratoryAxisTiltRad({
    acc: [],
    respRateBpm: 6,
    breathPhaseRad: 0,
    dockedOrbScale: 1.0
  });
  assert.equal(pacerTilt.source, 'PACER');
  assert.ok(Math.abs(pacerTilt.tiltRad - 0.075) < 1e-6);

  const respTilt = computeRespiratoryAxisTiltRad({
    acc: [],
    respRateBpm: 6,
    breathPhaseRad: Math.PI / 2,
    dockedOrbScale: null
  });
  assert.equal(respTilt.source, 'RESP_RATE');
  assert.ok(Math.abs(respTilt.tiltRad - 0.075) < 1e-6);

  const noneTilt = computeRespiratoryAxisTiltRad({
    acc: [],
    respRateBpm: 0,
    breathPhaseRad: 1,
    dockedOrbScale: null
  });
  assert.deepEqual(noneTilt, { tiltRad: 0, source: 'NONE' });
});

test('evaluateMcgSqiGate gates rejected epochs and beat artifact rates strictly > 20%', () => {
  assert.deepEqual(evaluateMcgSqiGate({ epochRejected: false, artifactRate: 0 }), {
    gated: false,
    reason: 'NONE',
    artifactPct: 0
  });
  assert.deepEqual(evaluateMcgSqiGate({ epochRejected: false, artifactRate: 0.20 }), {
    gated: false,
    reason: 'NONE',
    artifactPct: 20
  });
  assert.deepEqual(evaluateMcgSqiGate({ epochRejected: false, artifactRate: 0.24 }), {
    gated: true,
    reason: 'HIGH_ARTIFACT',
    artifactPct: 24
  });
  assert.deepEqual(evaluateMcgSqiGate({ epochRejected: true, artifactRate: 0.05 }), {
    gated: true,
    reason: 'EPOCH_REJECTED',
    artifactPct: 5
  });
});

test('resolveMcgSignalSource and canPersistMcgData enforce honest provenance, warmup, and hardware-only persistence', () => {
  // Disconnected hardware must always fall back to REFERENCE even if stale bpm/buffer remained
  const disc = resolveMcgSignalSource({
    isConnected: false,
    isSimulating: false,
    ecgSampleCount: 200,
    ecgFresh: true,
    bpm: 72
  });
  assert.equal(disc.mode, 'REFERENCE');
  assert.equal(disc.hasLiveBpm, false);
  assert.equal(disc.effectiveBpm, REF_BPM);
  assert.equal(disc.provenanceKind, 'MODEL');

  // Partial fresh ECG stream reports WARMING_UP with accurate percentage
  const warm = resolveMcgSignalSource({
    isConnected: true,
    isSimulating: false,
    ecgSampleCount: Math.floor(ECG_MIN_LIVE_SAMPLES / 2),
    ecgFresh: true,
    bpm: 68
  });
  assert.equal(warm.mode, 'WARMING_UP');
  assert.equal(warm.warmupPct, 50);

  // Full fresh simulated ECG clearly flags isSimulated=true and never permits hardware persistence
  const sim = resolveMcgSignalSource({
    isConnected: false,
    isSimulating: true,
    ecgSampleCount: 256,
    ecgFresh: true,
    bpm: 62
  });
  assert.equal(sim.mode, 'LIVE_ECG');
  assert.equal(sim.isSimulated, true);
  assert.equal(sim.provenanceKind, 'MODEL');
  assert.equal(canPersistMcgData({ isConnected: true, isSimulating: true, sqiGated: false }), false);

  // Live hardware without raw ECG uses HR_ONLY
  const hrOnly = resolveMcgSignalSource({
    isConnected: true,
    isSimulating: false,
    ecgSampleCount: 0,
    ecgFresh: false,
    bpm: 65
  });
  assert.equal(hrOnly.mode, 'HR_ONLY');
  assert.equal(hrOnly.hasLiveBpm, true);

  // Hardware persistence guard requires connected + not simulating + not SQI gated
  assert.equal(canPersistMcgData({ isConnected: true, isSimulating: false, sqiGated: false }), true);
  assert.equal(canPersistMcgData({ isConnected: false, isSimulating: false, sqiGated: false }), false);
  assert.equal(canPersistMcgData({ isConnected: true, isSimulating: false, sqiGated: true }), false);
});

test('log-log chart coordinate transforms round-trip accurately across [PROBE_MIN_CM, PROBE_MAX_CM]', () => {
  const w = 480;
  const h = 192;
  for (const cm of [PROBE_MIN_CM, 10, 25, 46, 100, PROBE_MAX_CM]) {
    const x = chartXForCm(cm, w);
    const back = chartCmForX(x, w);
    assert.ok(Math.abs(back - cm) <= 1, `cm=${cm} -> x=${x} -> back=${back}`);
  }
  assert.ok(chartYForFt(50000, h) < chartYForFt(50, h), 'stronger field plots higher (smaller Y)');
  assert.ok(chartYForPct(100, h) < chartYForPct(0, h), '100% plots higher than 0%');
});

test('computeProbeAudioParams scales monotonically with modeled field and locks fifth interval', () => {
  const far = computeProbeAudioParams(2, 0.2, 'MCG_DIPOLE');
  const near = computeProbeAudioParams(50000, 0.9, 'MCG_DIPOLE');
  assert.ok(near.carrierHz > far.carrierHz);
  assert.ok(near.filterHz > far.filterHz);
  assert.ok(near.pulseGain > far.pulseGain);
  assert.ok(Math.abs(near.harmonicHz - near.carrierHz * 1.5) < 1e-9);

  const wave = computeProbeAudioParams(1000, 0.5, 'WAVE_PHYSICS');
  assert.equal(wave.carrierHz, 162);
  assert.equal(wave.harmonicHz, 243);
});
