import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PolarClockSync,
  alignSharedHwTime,
  buildStartCommandFromSettings,
  parsePolarAccPacket,
  parsePolarEcgPacket,
  resetSharedHwTime
} from '../services/polarPmd.ts';
import { computeKamathGatedHrf, computeHdigPointProcess } from '../services/advancedNeurocardiologyDsp.ts';
import {
  GeometricAnalyzer,
  HarmonicAnalyzer,
  KinematicAnalyzer,
  SpectralAnalyzer
} from '../services/signalProcessing.ts';
import { analyzeStep } from '../services/resonanceAnalysis.ts';
import { diffNewRrIntervals } from '../services/resonanceDsp.ts';
import { synthesizeHolisticState } from '../services/holisticDashboardDsp.ts';
import { createBeatPipelineState, runBeatPipeline } from '../services/beatPipeline.ts';
import { SeismicAnalyzer } from '../services/seismicDsp.ts';
import { analyzeBentovStandingWave, type AccSamplePoint } from '../services/bentovDsp.ts';
import { BiomechanicsTracker } from '../services/biomechanicsTracker.ts';
import { computeRespiratoryAxisTiltRad } from '../services/mcg_dipoleDsp.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { computeTakensInfoFlow } from '../services/takensAnalytics.ts';
import { classifyCardiacPhase } from '../services/time_dilationDsp.ts';
import { buildLabTrial } from '../services/prestimulus_labDsp.ts';
import { analyzeResilience, calculateRCMSE, cleanRrSegmentsForEntropy } from '../services/complexity.ts';
import { computeDistribution } from '../services/distributionTopology.ts';
import { computeSyntropyMetrics } from '../services/frontierMetrics.ts';
import { analyzePoincare } from '../services/poincareAnalysis.ts';

function buildDummyEcgView(hwNs: bigint, sampleCount = 73): DataView {
  const buf = new ArrayBuffer(10 + sampleCount * 3);
  const v = new DataView(buf);
  v.setUint8(0, 0x00);
  v.setUint32(1, Number(hwNs & 0xffffffffn), true);
  v.setUint32(5, Number((hwNs >> 32n) & 0xffffffffn), true);
  v.setUint8(9, 0x00);
  for (let i = 0; i < sampleCount; i++) {
    v.setUint8(10 + i * 3, 0x10);
  }
  return v;
}

function buildDummyAccView(hwNs: bigint, sampleCount = 32): DataView {
  const buf = new ArrayBuffer(10 + sampleCount * 6);
  const v = new DataView(buf);
  v.setUint8(0, 0x02);
  v.setUint32(1, Number(hwNs & 0xffffffffn), true);
  v.setUint32(5, Number((hwNs >> 32n) & 0xffffffffn), true);
  v.setUint8(9, 0x01); // uncompressed 16-bit LE
  for (let i = 0; i < sampleCount; i++) {
    v.setInt16(10 + i * 6 + 4, 1000, true);
  }
  return v;
}

test('Stage 1: PolarClockSync tolerates interleaved ECG/ACC, supports Packet-1 negative hwT, and TLV parses variable byte widths', () => {
  const sync = new PolarClockSync();
  const baseHost = 1_735_000_000_000;
  const ecgT0 = 50_000_000_000n;
  const accT0 = 49_950_000_000n; // 50 ms earlier than ecgT0 (interleaved FIFO order)

  const ecg1 = parsePolarEcgPacket(buildDummyEcgView(ecgT0, 73), baseHost + 562, 130, sync);
  assert.ok(ecg1.length === 73);
  assert.equal(ecg1[72].hwT, 0);
  assert.ok(
    typeof ecg1[0].hwT === 'number' && Number.isFinite(ecg1[0].hwT) && ecg1[0].hwT < 0,
    `Packet-1 earliest sample hwT must be finite and < 0, got ${ecg1[0].hwT}`
  );

  // Verify EcgProcessor ingests Packet-1 negative hwT cleanly without dropping crystal lock
  resetSharedHwTime();
  const ecgProc = new EcgProcessor(130);
  ecgProc.ingest(ecg1.map(s => ({ i: s.t, v: s.v, hwT: s.hwT })));
  assert.equal(ecgProc.t.length, 73);

  // Interleaved ACC packet arrives slightly out of order (-50 ms) — must NOT wipe origin
  const acc1 = parsePolarAccPacket(buildDummyAccView(accT0, 32), baseHost + 566, 200, sync, null);
  assert.ok(
    Math.abs((acc1[acc1.length - 1].hwT ?? 999) - (-50)) < 1e-3,
    `Expected interleaved ACC hwEndMs = -50 ms without reset, got ${acc1[acc1.length - 1].hwT}`
  );

  // Contiguous ECG packet proves originHwNs was NOT reset and uses exact inter-frame delta
  const ecgT1 = ecgT0 + 559_816_000n;
  const ecg2 = parsePolarEcgPacket(buildDummyEcgView(ecgT1, 73), baseHost + 1122, 130, sync, ecgT0);
  assert.ok(
    Math.abs((ecg2[72].hwT ?? 0) - 559.816) < 1e-2,
    `Expected ecg2 final hwT ~ 559.816 ms, got ${ecg2[72].hwT}`
  );
  const dtBetweenPackets = (ecg2[0].hwT ?? 0) - (ecg1[ecg1.length - 1].hwT ?? 0);
  const innerDt = (ecg2[1].hwT ?? 0) - (ecg2[0].hwT ?? 0);
  assert.ok(Math.abs(dtBetweenPackets - innerDt) < 0.05, `dtBetweenPackets=${dtBetweenPackets}, innerDt=${innerDt}`);

  // > 5 s backward crystal reboot resets clock cleanly to hwEndMs === 0
  const reboot = sync.align(5_000_000_000n, baseHost + 5000);
  assert.ok(reboot && Math.abs(reboot.hwEndMs - 0) < 1e-3);

  // TLV settings parser: 2B SAMPLE_RATE(0x00), 2B RESOLUTION(0x01), 2B RANGE(0x02), 1B CHANNELS(0x04), read-only 4B FACTOR(0x05)
  const resp = new Uint8Array([
    0xf0, 0x01, 0x02, 0x00, 0x00,
    0x00, 0x02, 0x32, 0x00, 0xc8, 0x00, // SAMPLE_RATE: [50, 200]
    0x01, 0x01, 0x10, 0x00,             // RESOLUTION: [16]
    0x02, 0x02, 0x02, 0x00, 0x08, 0x00, // RANGE: [2, 8]
    0x05, 0x01, 0x00, 0x00, 0x80, 0x3f, // FACTOR: read-only 4B
    0x04, 0x01, 0x03                    // CHANNELS: 1B = 3 axes
  ]);
  const built = buildStartCommandFromSettings(0x02, resp, { 0x00: 200, 0x01: 16, 0x02: 2, 0x04: 3 });
  assert.ok(built);
  assert.equal(built.chosen[0x04], 3);
  assert.equal(built.chosen[0x05], undefined, 'Read-only FACTOR must not be serialized in Start command');
  assert.deepEqual(Array.from(built.cmd), [
    0x02, 0x02,
    0x00, 0x01, 0xc8, 0x00,
    0x01, 0x01, 0x10, 0x00,
    0x02, 0x01, 0x02, 0x00,
    0x04, 0x01, 0x03
  ]);
  resetSharedHwTime();
});

test('Stage 2: Costa HRF denominators ignore slow sine quantization traps, Tarvainen PSD preserves VLF, and Resonance/Holistic/Harmonics align', () => {
  // 1. Pure noiseless 15-BPM respiratory sinusoid yielding [0.88, -84.84, -0.88, 84.84] ms steps
  const sineNn: number[] = [];
  for (let k = 0; k < 64; k++) {
    sineNn.push(800 + 60 * Math.sin((Math.PI / 2) * k + 0.775));
  }
  const hrf = computeKamathGatedHrf(sineNn, 60, 800, { typeACount: 0, typeBCount: 0, validEpochPct: 100 });
  assert.equal(hrf.ready, true);
  assert.ok(hrf.pip < 56, `Pure RSA sine PIP must stay ~50%, got ${hrf.pip}`);
  assert.equal(hrf.paradoxFlag, false, 'Pure RSA sine must not trigger false HRF PARADOX');

  // 2. White noise HDIG AR PSD Parseval power factor check (should match variance ~ sigma^2)
  const rng = (() => {
    let s = 42;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296 - 0.5;
    };
  })();
  const wn = Array.from({ length: 120 }, () => 850 + rng() * 120);
  const hdig = computeHdigPointProcess(wn, 2, { rsaInLfContaminated: false, respRateBpm: 15 });
  assert.ok(hdig.ready && hdig.instLfPower + hdig.instHfPower > 450, 'One-sided AR PSD must include factor of 2');

  // 3. SpectralAnalyzer preserves VLF (<0.04 Hz) via linear detrend while applying Tarvainen to >=0.04 Hz
  const sig256 = Array.from({ length: 256 }, (_, i) => {
    const t = i / 4;
    return 40 * Math.sin(2 * Math.PI * 0.02 * t) + 25 * Math.sin(2 * Math.PI * 0.1 * t);
  });
  const { freqs, psd } = SpectralAnalyzer.generatePSD(sig256, 4, 0.5);
  const spec = SpectralAnalyzer.analyze(psd, freqs);
  assert.ok(spec.vlfPower > 400, `Expected preserved 0.02 Hz VLF power > 400, got ${spec.vlfPower}`);
  assert.ok(spec.lfPower > 200, `Expected preserved 0.10 Hz LF power > 200, got ${spec.lfPower}`);

  // 4. HarmonicAnalyzer finds nearest chromatic interval relative to tuning rather than returning +1100 cents vs Unison
  const minor7th = HarmonicAnalyzer.analyze([1000, 1777.8], 'JUST_INTONATION');
  assert.ok(
    minor7th.currentInterval && Math.abs(minor7th.currentInterval.cents) < 60,
    `Expected cents near nearest chromatic interval (<60), got ${minor7th.currentInterval?.cents}`
  );

  // 5. Fencepost-safe Quick 60 s @ 4.0 BPM scan & constant-tail diff
  const beats4Bpm: { t: number; rr: number }[] = [];
  for (let t = 15500; t <= 59500; t += 800) {
    const hr = 65 + 8 * -Math.cos((2 * Math.PI * t) / 15000);
    beats4Bpm.push({ t, rr: 60000 / hr });
  }
  const step4 = analyzeStep(beats4Bpm, 4.0, 60000);
  assert.ok(step4.cycles >= 2, `Quick 60 s @ 4.0 BPM must yield >= 2 full cycles, got ${step4.cycles}`);
  assert.ok(step4.rsaAmplitude > 10, `RSA amplitude should recover ~16 BPM swing, got ${step4.rsaAmplitude}`);

  const constTail = new Array(300).fill(800);
  const diffConst = diffNewRrIntervals(constTail, constTail.slice(), 10, 820);
  assert.equal(diffConst.fresh.length, 1, 'Constant rolling RR tail must emit 1 beat when elapsed ~ IBI');

  // 6. The guided score and its tip come from the guide lock, whatever the Mayer peak says
  const st = createBeatPipelineState();
  const rrDemo = Array.from({ length: 120 }, (_, i) => 850 + 65 * Math.sin((2 * Math.PI * 0.115 * i * 850) / 1000));
  const out = runBeatPipeline(st, {
    rrBuffer: rrDemo,
    bpm: 71,
    userAge: 32,
    tuningSystem: 'JUST_INTONATION',
    rawEcgBuffer: [],
    voiceMetrics: null,
    accSnapshot: [],
    poweredModules: { holistic_dashboard: true }
  });
  out.mayerWave.peakFreq = 0.115; // 6.9 BPM > 6.0 BPM target (+15 mHz -> should suggest brisker, 6.3)
  out.mayerWave.lockScore = 40;
  out.mayerWave.resonanceScore = 40;
  const guided = (follow: number, swingBpm: number, ready = true) =>
    synthesizeHolisticState({
      bpm: 71,
      diagnostics: out.diagnostics,
      vagal: out.vagal,
      spectral: out.spectral,
      mayer: out.mayerWave,
      syntropy: out.syntropy,
      targetBreathBpm: 6.0,
      pacerActive: true,
      guideLock: { follow, swingBpm, seconds: ready ? 60 : 20, ready },
      epochRejected: false,
      artifactRate: 0,
      hasLiveSignal: true
    });
  assert.equal(guided(0.9, 15, false).ready, false, 'no score before 45 s of guided beats');
  assert.equal(guided(0.9, 15).holisticScore, 90);
  assert.match(guided(0.9, 15).plainGuidance, /moves with every breath/);
  assert.match(guided(0.9, 5).plainGuidance, /deeper/);
  assert.equal(guided(0.3, 15).holisticScore, 30);
  assert.match(guided(0.3, 15).plainGuidance, /not on the wave yet/);
});

test('Stage 3: 3D SCG forward-lean PCA anchor, Bentov concavity & supine orientation, BiomechanicsTracker reset, and shared hwT alignment', () => {
  // 1. SeismicAnalyzer forward-lean 35 deg (gravZ < -0.5 G) must keep outward +Z DV polarity (dvVec[2] > 0) & high stillness
  const seis = new SeismicAnalyzer();
  const leanAcc = Array.from({ length: 1600 }, (_, i) => {
    const t = i * 5;
    const phase = (i % 200) / 200;
    const beatBump = phase > 0.25 && phase < 0.32 ? 0.04 * Math.sin(((phase - 0.25) / 0.07) * Math.PI) : 0;
    return {
      t,
      x: 0.57 + 0.002 * beatBump,
      y: 0.0,
      z: -0.57 + beatBump,
      hwT: 1000 + t
    };
  });
  seis.ingest(leanAcc);
  seis.updateSpectrogram(1);
  const sSnap = seis.updateEnsemble('TEMPLATE', null);
  const dvVec = (seis as unknown as { dvVec: [number, number, number] }).dvVec;
  assert.ok(dvVec[2] > 0.5, `Forward-lean 3D PCA must remain +Z outward, got dvVec=${dvVec}`);
  assert.ok(sSnap.stillness >= 70, `Resting tilted SCG stillness should remain high, got ${sSnap.stillness}`);

  // 2. Bentov concave-down guard (no crash/upward skirt fit on descending left flank)
  const fs = 200;
  const bentovSamples: AccSamplePoint[] = [];
  for (let i = 0; i < fs * 4; i++) {
    const t = i * (1000 / fs);
    const wave7Hz = 0.014 * Math.sin(2 * Math.PI * 7.2 * (t / 1000));
    bentovSamples.push({ t, x: 0.001 * Math.cos(i * 0.2), y: wave7Hz, z: 1.0 + 0.002 * Math.sin(i * 0.05) });
  }
  const bRes = analyzeBentovStandingWave(bentovSamples, 4.0);
  assert.ok(bRes.hasData && Math.abs(bRes.peakFreqHz - 7.2) <= 0.2, `Expected ~7.2 Hz peak, got ${bRes.peakFreqHz}`);

  // 3. BiomechanicsTracker.reset() preserves calibrated 0 deg pitch/roll at neutral Y-up pose
  const bio = new BiomechanicsTracker();
  for (let i = 0; i < 600; i++) {
    bio.ingest([{ t: i * 5, x: 0, y: 1, z: 0 }]);
  }
  bio.calibrate();
  bio.reset();
  for (let i = 600; i < 900; i++) {
    bio.ingest([{ t: i * 5, x: 0, y: 1, z: 0 }]);
  }
  const bioState = bio.analyze();
  assert.ok(
    Math.abs(bioState.pitchDeg) < 2 && Math.abs(bioState.rollDeg) < 2,
    `Calibrated neutral Y-up after reset must stay ~0 deg, got pitch=${bioState.pitchDeg}, roll=${bioState.rollDeg}`
  );

  // 4. MCG dipole ACC baseline spans ~15 s instead of 1 s differentiation (sustains tilt at full breath hold)
  const slowBreathAcc = Array.from({ length: 3000 }, (_, i) => {
    const t = i * 5;
    // 10 s inhale transition held steady at top for the final 2 s (400 samples)
    const zVal = i < 2000 ? 1.0 : i < 2600 ? 1.0 + (0.04 * (i - 2000)) / 600 : 1.04;
    return { t, x: 0, y: 0, z: zVal };
  });
  const mcgTilt = computeRespiratoryAxisTiltRad({ acc: slowBreathAcc });
  assert.equal(mcgTilt.source, 'ACC');
  assert.ok(mcgTilt.tiltRad > 0.025, `15 s ACC baseline must hold displacement during 2 s pause, got ${mcgTilt.tiltRad}`);

  // 5. Shared hwT lock aligns ECG and ACC identically regardless of mount order
  resetSharedHwTime();
  const base = 1_735_000_000_000;
  const ecgProc = new EcgProcessor(130);
  ecgProc.ingest([{ i: base + 10, v: 0, hwT: 100 }]);
  const tAcc = alignSharedHwTime(100, base + 95);
  assert.ok(Math.abs(tAcc - (base + 10)) < 1e-6, 'Shared hwT aligner must map identical hwT to exact same ms');

  // 6. KinematicAnalyzer resets forward > 5 s gaps & high-passes 3D PCA
  const kin = new KinematicAnalyzer();
  for (let i = 0; i < 400; i++) kin.pushSample(i * 250, 0, 0.02 * Math.sin(i * 0.2), 1.0);
  kin.pushSample(200_000, 0, 0, 1.0); // 100 s jump
  assert.equal(kin.accResp4Hz.length, 0, 'Long > 5 s forward gap must clear stale 4 Hz ACC history');
});

test('Stage 4: Shaw netInfoFlow sign, non-wrapping cardiac phase, cross-segment RCMSE, padded TINN, and 0% HRA bias', () => {
  // 1. Uniform coherent orbit has |netInfoFlow| near 0 instead of saturating to +8.97 bits
  const orbitRr = Array.from({ length: 180 }, (_, i) => 850 + 80 * Math.sin((2 * Math.PI * i) / 10));
  const takensOrbit = computeTakensInfoFlow(orbitRr, 1, 40);
  assert.ok(takensOrbit.ready);
  assert.ok(
    Math.abs(takensOrbit.netInfoFlow) < 0.35,
    `Coherent periodic RSA orbit must have near-zero netInfoFlow, got ${takensOrbit.netInfoFlow}`
  );

  // 2. Late diastole after beat lengthening never wraps modulo IBI into SYSTOLE
  const lateDias = classifyCardiacPhase(10990, 10000, 75, 800);
  assert.ok(lateDias && lateDias.phase === 'DIASTOLE' && lateDias.rOffsetMs === 990);

  // 3. Pre-stimulus lab refuses to skip over invalid R-peaks to mis-tag systole as diastole
  const labBeats = [
    ...Array.from({ length: 10 }, (_, k) => ({ t: k * 1000, rr: 1000, valid: true })),
    { t: 10750, rr: 750, valid: false }, // true R-peak right before reveal, flagged invalid
    { t: 11750, rr: 1000, valid: true }
  ];
  const trial = buildLabTrial({
    trialIndex: 0,
    stimulusType: 'CALM',
    beats: labBeats,
    revealAtMs: 11000,
    baselineSec: 6,
    cooldownSec: 2,
    sqiDegradedDuringTrial: false,
    cardiacPhaseGating: true,
    canTagCardiacPhase: true,
    origin: 'HARDWARE',
    timestampMs: 15000
  });
  assert.equal(trial.cardiacPhase, undefined, 'Must not skip invalid R-peak at 10750 to misclassify 11000 as DIASTOLE');

  // 4. Scattered ~4% ectopics every 25 beats across 500 beats must still yield valid scale-5 RCMSE (CI defined, A >= 20)
  const scattered = Array.from({ length: 500 }, (_, i) =>
    i % 25 === 12 ? 1900 : 850 + 45 * Math.sin(i * 0.42) + 18 * Math.cos(i * 0.91)
  );
  const segs = cleanRrSegmentsForEntropy(scattered);
  const rcmse = calculateRCMSE(segs.clean, 5, 2, 0.15, 20, segs.segments);
  assert.equal(rcmse.valid[4], true, `Cross-segment pooled RCMSE scale 5 must stay defined, matches=${rcmse.matches[4]}`);
  const resilience = analyzeResilience(scattered, 1000, 9, 42);
  assert.equal(resilience.ciDefined, true);

  // 5. Task Force TINN extends outer flanks past [min, max] on arcsine sinusoid & uniform distributions
  const uniformRr = Array.from({ length: 300 }, (_, i) => 700 + (i / 299) * 300); // W = 300 ms -> exact ~sqrt(3)*300 = 519 ms
  const unifGeom = GeometricAnalyzer.analyze(uniformRr);
  assert.ok(unifGeom.tinn > 410, `Uniform W=300 ms TINN should exceed ~1.35*W, got ${unifGeom.tinn}`);
  const distStats = computeDistribution(uniformRr, 'all', 25);
  assert.ok(distStats.tinn > 410, `distributionTopology TINN should exceed 410, got ${distStats.tinn}`);

  // 6. 0% Porta / Guzik monotone deceleration ramp yields timeAsymmetryBias = 100, never 50; 2-beat Poincare meanRr = exact average
  const synMaxAsym = computeSyntropyMetrics(
    [800, 820, 840, 860, 880, 900, 920, 940, 960, 980, 1000, 1020, 1040, 1060, 1080, 1100],
    1.0,
    1.0,
    1.2,
    0,
    100,
    65
  );
  assert.equal(synMaxAsym.timeAsymmetryBias, 100);

  const twoBeat = analyzePoincare([800, 900], 60);
  assert.equal(twoBeat.meanRr, 850);
  const flatPoinc = analyzePoincare([850, 850, 850, 850], 60);
  assert.equal(flatPoinc.guzikGi, 50);
  assert.equal(flatPoinc.portaPi, 50);
});
