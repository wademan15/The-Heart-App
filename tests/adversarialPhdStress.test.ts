import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parabolicRPeakFit,
  reconstructBeatsKamath
} from '../services/beatReconstruction.ts';
import {
  computeCgsa,
  computeHdigPointProcess,
  computePorgesBohrerRsa
} from '../services/advancedNeurocardiologyDsp.ts';
import {
  computeDdfa,
  computeDistAndRateEntropy,
  computeHighOrderNetworkInfo,
  computeIqrRmssd
} from '../services/frontier2026Dsp.ts';
import { computeAdvancedComplexity } from '../services/criticalityCimva.ts';
import { synthesizeHolisticState } from '../services/holisticDashboardDsp.ts';
import { createBeatPipelineState, runBeatPipeline } from '../services/beatPipeline.ts';

/**
 * Deterministic xorshift32 PRNG + Box-Muller standard normal generator for reproducible DSP stress tests.
 */
function makeRng(seed = 0x51a7f00d) {
  let state = seed >>> 0;
  const nextUniform = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) + 0.5) / 4294967296;
  };
  const nextNormal = () => {
    const u1 = Math.max(1e-12, nextUniform());
    const u2 = nextUniform();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  return { nextUniform, nextNormal };
}

/**
 * Synthesizes an N-sample power-law series with PSD ~ 1 / f^beta via exact Fourier amplitude shaping.
 */
function generatePowerLawSeries(
  n: number,
  beta: number,
  meanMs: number,
  sdMs: number,
  seed = 1337
): number[] {
  const rng = makeRng(seed);
  const half = Math.floor(n / 2);
  const phases = new Float64Array(half + 1);
  const amps = new Float64Array(half + 1);
  for (let k = 1; k <= half; k++) {
    phases[k] = 2 * Math.PI * rng.nextUniform();
    const f = k / n;
    amps[k] = Math.pow(f, -beta / 2);
  }
  const raw = new Float64Array(n);
  let sum = 0;
  for (let t = 0; t < n; t++) {
    let v = 0;
    for (let k = 1; k <= half; k++) {
      v += amps[k] * Math.cos((2 * Math.PI * k * t) / n + phases[k]);
    }
    raw[t] = v;
    sum += v;
  }
  const m = sum / n;
  let s2 = 0;
  for (let t = 0; t < n; t++) {
    const d = raw[t] - m;
    s2 += d * d;
  }
  const curSd = Math.sqrt(s2 / Math.max(1, n - 1)) || 1;
  const out: number[] = new Array(n);
  for (let t = 0; t < n; t++) {
    out[t] = meanMs + ((raw[t] - m) / curSd) * sdMs;
  }
  return out;
}

/**
 * Synthesizes clean low-HF-noise 130 Hz ECG samples so pre-sanitization arrhythmia tests
 * exercise clean-electrode rhythm logic rather than dry-electrode noise rejection.
 */
function buildCleanSyntheticEcg(samples = 1300, fs = 130): number[] {
  const ecg: number[] = new Array(samples);
  const rrSamples = Math.round(0.85 * fs);
  for (let i = 0; i < samples; i++) {
    const phase = (i % rrSamples) - Math.round(rrSamples * 0.35);
    const qrs = Math.exp(-(phase * phase) / 4.5) * 1.15;
    const tWave = Math.exp(-Math.pow(phase - 26, 2) / 36) * 0.24;
    ecg[i] = qrs + tWave;
  }
  return ecg;
}

function assertDeepFinite(node: unknown, path = 'root', seen = new WeakSet<object>()): void {
  if (typeof node === 'number') {
    assert.ok(Number.isFinite(node), `Non-finite number (${node}) at ${path}`);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node) || ArrayBuffer.isView(node)) {
    const arr = node as unknown as ArrayLike<unknown>;
    for (let i = 0; i < arr.length; i++) {
      assertDeepFinite(arr[i], `${path}[${i}]`, seen);
    }
    return;
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    assertDeepFinite(v, `${path}.${k}`, seen);
  }
}

function evaluateHolisticRegime(
  rrBuffer: number[],
  options: { pacerActive?: boolean; targetBreathBpm?: number; noisyEcg?: boolean } = {}
) {
  const state = createBeatPipelineState();
  const meanRr = rrBuffer.reduce((a, b) => a + b, 0) / rrBuffer.length;
  const bpm = 60000 / meanRr;
  const rng = makeRng(9001);
  const rawEcg = options.noisyEcg
    ? Array.from({ length: 1300 }, (_, i) => (i % 2 === 0 ? 1.8 : -1.8) + rng.nextNormal() * 0.9)
    : buildCleanSyntheticEcg(1300, 130);

  const out = runBeatPipeline(state, {
    rrBuffer,
    bpm,
    userAge: 34,
    tuningSystem: 'JUST_INTONATION',
    rawEcgBuffer: rawEcg,
    voiceMetrics: { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 },
    accSnapshot: [],
    poweredModules: { holistic_dashboard: true },
    telemetryMeta: {
      source: 'BLE_H10',
      deviceName: 'Polar H10',
      ecgSource: 'PMD 130Hz',
      ecgProtocol: 'PMD',
      ecgSampleRate: 130,
      accSampleRate: 200,
      packetsPerSec: 73,
      batteryLevel: 95,
      hasBattery: true
    },
    cimvaBaseline: null,
    contextTags: null
  });

  const validEpochPct = out.diagnostics.sanitizerReport?.validEpochPct ?? 100;
  const summary = synthesizeHolisticState({
    bpm,
    diagnostics: out.diagnostics,
    vagal: out.vagal,
    spectral: out.spectral,
    mayer: out.mayerWave,
    syntropy: out.syntropy,
    targetBreathBpm: options.targetBreathBpm ?? 6,
    pacerActive: Boolean(options.pacerActive),
    epochRejected: Boolean(out.diagnostics.sanitizerReport?.epochRejected),
    artifactRate: Math.max(0, (100 - validEpochPct) / 100),
    hasLiveSignal: true
  });

  return { out, summary };
}

test('P0-1 & P2-1: Kamath rolling bounds preserve 185 BPM sprint, 32 BPM bradycardia, and 60->185 BPM exercise ramps with DFA-2', () => {
  const rng = makeRng(101);

  // 185 BPM sprint (~324.3 ms) — must NEVER be merged into 648 ms (92.5 BPM)
  const sprintRr = Array.from({ length: 120 }, () => 324.3 + rng.nextNormal() * 4.2);
  const sprintSan = reconstructBeatsKamath(sprintRr);
  assert.equal(sprintSan.typeACount, 0, 'Sprint beats must never be Type-A merged');
  assert.equal(sprintSan.typeBCount, 0, 'Sprint beats must never be Type-B split');
  assert.equal(sprintSan.nnIntervals.length, 120);
  const sprintMean = sprintSan.nnIntervals.reduce((a, b) => a + b, 0) / sprintSan.nnIntervals.length;
  assert.ok(Math.abs(sprintMean - 324.3) < 4, `Expected ~324.3 ms sprint mean, got ${sprintMean}`);

  // 32 BPM deep athletic bradycardia (~1875 ms) — must NEVER be split into 937.5 ms (64 BPM)
  const bradyRr = Array.from({ length: 100 }, () => 1875 + rng.nextNormal() * 18);
  const bradySan = reconstructBeatsKamath(bradyRr);
  assert.equal(bradySan.typeACount, 0);
  assert.equal(bradySan.typeBCount, 0, '32 BPM beats must never be Type-B split');
  assert.equal(bradySan.nnIntervals.length, 100);
  const bradyMean = bradySan.nnIntervals.reduce((a, b) => a + b, 0) / bradySan.nnIntervals.length;
  assert.ok(Math.abs(bradyMean - 1875) < 15, `Expected ~1875 ms bradycardia mean, got ${bradyMean}`);

  // Continuous 60 -> 185 BPM progressive ramp with quadratic DFA-2 detrending
  const pinkJitter = generatePowerLawSeries(160, 1.0, 0, 12, 202);
  const rampRr = Array.from({ length: 160 }, (_, i) => {
    const frac = i / 159;
    const trend = 1000 - 675 * Math.pow(frac, 1.35);
    return Math.max(290, trend + pinkJitter[i] * (1 - 0.65 * frac));
  });
  const rampSan = reconstructBeatsKamath(rampRr);
  assert.equal(rampSan.epochRejected, false, 'Smooth physiological exercise ramp must not reject epoch');
  assert.ok(rampSan.validEpochPct >= 95, `Expected >=95% valid ramp beats, got ${rampSan.validEpochPct}%`);

  const rampDdfa = computeDdfa(rampSan.nnIntervals);
  assert.equal(rampDdfa.ready, true);
  assert.equal(rampDdfa.detrendOrder, 2);
  assert.ok(
    rampDdfa.alphaT < 1.45,
    `Expected DFA-2 to remove non-stationary exercise ramp drift (alphaT < 1.45), got ${rampDdfa.alphaT}`
  );
});

test('P0-2: CGSA cross-spectral modulus preserves >=80% fractal power on 1/f pink noise and >=85% harmonic power on 0.10 Hz sine', () => {
  const pinkRr = generatePowerLawSeries(320, 1.0, 900, 45, 4242);
  const pinkCgsa = computeCgsa(pinkRr);
  assert.equal(pinkCgsa.ready, true, 'CGSA must be ready on >=240 s of 900 ms RR intervals');
  assert.ok(
    pinkCgsa.fractalPowerPct >= 80,
    `Expected pure 1/f pink noise fractalPowerPct >= 80%, got ${pinkCgsa.fractalPowerPct}%`
  );

  // Pure 0.10 Hz harmonic Mayer/resonance wave at mean RR 900 ms
  const sineRr: number[] = [];
  let tSec = 0;
  for (let i = 0; i < 320; i++) {
    const rr = 900 + 95 * Math.sin(2 * Math.PI * 0.10 * tSec);
    sineRr.push(rr);
    tSec += rr / 1000;
  }
  const sineCgsa = computeCgsa(sineRr);
  assert.equal(sineCgsa.ready, true);
  assert.ok(
    sineCgsa.harmonicPowerPct >= 85,
    `Expected pure 0.10 Hz sine harmonicPowerPct >= 85%, got ${sineCgsa.harmonicPowerPct}%`
  );
});

test('P0-3: Mode-split Holistic Score ranks calm spontaneous rest and resting athlete strictly above AFib, bigeminy, and noisy artifacts', () => {
  // 1. Calm spontaneous rest (62 BPM, ~43 ms RMSSD, 14.5 breaths/min = 0.242 Hz, zero 0.10 Hz peak, pacer OFF)
  const pinkBase = generatePowerLawSeries(160, 1.0, 968, 24, 777);
  let tRest = 0;
  const calmRestRr = pinkBase.map((base) => {
    const rr = base + 32 * Math.sin(2 * Math.PI * 0.242 * tRest);
    tRest += rr / 1000;
    return rr;
  });
  const calmRest = evaluateHolisticRegime(calmRestRr, { pacerActive: false });
  assert.equal(calmRest.summary.scoringMode, 'REST_SPONTANEOUS');
  assert.ok(
    calmRest.summary.holisticScore >= 68,
    `Calm spontaneous rest must score >= 68 without pacer, got ${calmRest.summary.holisticScore} (${calmRest.summary.stateLabel})`
  );
  assert.notEqual(calmRest.summary.stateLabel, 'STRAIN / ABOVE VT1');

  // 2. Resting endurance athlete (48 BPM, ~76 ms RMSSD, 13 breaths/min = 0.217 Hz, pacer OFF)
  const athleteBase = generatePowerLawSeries(160, 1.0, 1250, 42, 888);
  let tAth = 0;
  const athleteRr = athleteBase.map((base) => {
    const rr = base + 56 * Math.sin(2 * Math.PI * 0.217 * tAth);
    tAth += rr / 1000;
    return rr;
  });
  const athlete = evaluateHolisticRegime(athleteRr, { pacerActive: false });
  assert.ok(
    athlete.summary.holisticScore >= 70,
    `Resting athlete must score >= 70, got ${athlete.summary.holisticScore} (${athlete.summary.stateLabel})`
  );

  // 3. Irregular non-sinus AFib-like stream (uncorrelated 480-1220 ms jumps on clean ECG)
  const rngAfib = makeRng(31415);
  const afibRr = Array.from({ length: 150 }, () => 520 + rngAfib.nextUniform() * 640);
  const afib = evaluateHolisticRegime(afibRr, { pacerActive: false });
  assert.equal(afib.summary.irregularRhythmFlag, true, 'AFib stream must raise irregularRhythmFlag');
  assert.ok(
    afib.summary.holisticScore <= 35,
    `AFib composite must be hard-capped <= 35, got ${afib.summary.holisticScore}`
  );
  assert.equal(afib.summary.stateLabel, 'IRREGULAR RHYTHM PATTERN');

  // 4. Sustained ventricular bigeminy (520 ms / 1180 ms alternating on clean ECG)
  const rngBig = makeRng(27182);
  const bigeminyRr = Array.from(
    { length: 150 },
    (_, i) => (i % 2 === 0 ? 520 : 1180) + rngBig.nextNormal() * 6
  );
  const bigeminy = evaluateHolisticRegime(bigeminyRr, { pacerActive: false });
  assert.equal(bigeminy.summary.irregularRhythmFlag, true, 'Bigeminy must raise irregularRhythmFlag');
  assert.ok(bigeminy.summary.holisticScore <= 35, `Bigeminy must be hard-capped <= 35, got ${bigeminy.summary.holisticScore}`);

  // 5. Severe motion / contact dropout stream (>25% unphysiological artifact bursts + noisy ECG)
  const rngNoise = makeRng(9999);
  const noisyRr = Array.from({ length: 150 }, (_, i) =>
    i % 3 === 0 ? (i % 6 === 0 ? 190 : 2450) : 850 + rngNoise.nextNormal() * 18
  );
  const noisy = evaluateHolisticRegime(noisyRr, { pacerActive: false, noisyEcg: true });
  assert.ok(noisy.summary.holisticScore <= 35, `Corrupted SQI stream must cap <= 35, got ${noisy.summary.holisticScore}`);

  // Strict rank-order separation >= 30 points
  const minHealthy = Math.min(calmRest.summary.holisticScore, athlete.summary.holisticScore);
  const maxPathology = Math.max(
    afib.summary.holisticScore,
    bigeminy.summary.holisticScore,
    noisy.summary.holisticScore
  );
  assert.ok(
    minHealthy >= maxPathology + 33,
    `Healthy rest (${minHealthy}) must strictly exceed AFib/bigeminy/noise (${maxPathology}) by >=33 pts`
  );
});

test('P0-4: O-Information gates off phantom 2-channel synergy, exposes genuine bivariate I(RR; ACC), and eliminates lag-0 white-noise leak', () => {
  const rng = makeRng(5050);
  const rr = generatePowerLawSeries(160, 1.0, 900, 35, 5051);
  const accDriver = rr.map((v, i) => 0.65 * ((v - 900) / 35) + 0.35 * Math.sin(i * 0.35) + rng.nextNormal() * 0.25);
  const pttDriver = rr.map((v, i) => 220 - 14 * ((v - 900) / 35) + 12 * Math.cos(i * 0.12) + rng.nextNormal() * 4);

  // 1. Production 2-channel Polar H10 mode (ECG RR + chest ACC, NO optical PPG): trivariate must be gated off!
  const twoCh = computeHighOrderNetworkInfo(rr, {
    accRespSeries: accDriver,
    requireIndependentChannels: true
  });
  assert.equal(twoCh.ready, false, 'Trivariate O-Info must be gated off with only 2 independent channels');
  assert.equal(twoCh.independentChannels, 2);
  assert.equal(twoCh.oInfoNats, 0, 'Must never emit -0.63 nats phantom synergy in 2-channel mode');
  assert.equal(twoCh.bivariateRespReady, true);
  assert.ok((twoCh.bivariateRespMiNats ?? 0) > 0.08, `Expected positive I(RR; ACC), got ${twoCh.bivariateRespMiNats}`);

  // 2. Production 3-channel mode (ECG RR + chest ACC + optical PPG PTT, N >= 120): trivariate unlocks!
  const threeCh = computeHighOrderNetworkInfo(rr, {
    accRespSeries: accDriver,
    pttBeatsMs: pttDriver,
    requireIndependentChannels: true
  });
  assert.equal(threeCh.independentChannels, 3);
  assert.equal(threeCh.ready, true, '3 independent channels + N>=120 must unlock trivariate O-Info');

  // 3. Uncorrelated white noise in developer surrogate mode: strictly causal Z[i] produces zero lag-0 leak
  const whiteRr = Array.from({ length: 240 }, () => 850 + rng.nextNormal() * 28);
  const whiteSurrogate = computeHighOrderNetworkInfo(whiteRr, { respRateBpm: 15 });
  assert.ok(
    Math.abs(whiteSurrogate.oInfoNats) < 0.05,
    `White noise must have near-zero O-Info (<0.05 nats) with lag-0 leak fixed, got ${whiteSurrogate.oInfoNats}`
  );
});

test('P0-5: Slow resonance breathing (5.5 breaths/min) preserves PB-RSA, gates HDIG BAND sympathetic LF contamination, and suppresses DDFA overload', () => {
  const rng = makeRng(6060);
  const slowRr: number[] = [];
  let t = 0;
  for (let i = 0; i < 180; i++) {
    const rr = 880 + 115 * Math.sin(2 * Math.PI * (5.5 / 60) * t) + rng.nextNormal() * 9;
    slowRr.push(rr);
    t += rr / 1000;
  }

  const pb = computePorgesBohrerRsa(slowRr, undefined, 130, 5.5);
  assert.equal(pb.ready, true);
  assert.equal(pb.rsaInLfBand, true);
  assert.ok(
    pb.pbRsaLnMs2 > 6.5,
    `PB-RSA must capture slow-breathing vagal RSA (> 6.5 ln ms^2), got ${pb.pbRsaLnMs2}`
  );
  assert.notEqual(
    pb.mfWorkloadState,
    'HIGH_COGNITIVE_LOAD',
    'Resonance breathing at 0.092 Hz must never trigger false HIGH_COGNITIVE_LOAD'
  );

  const hdig = computeHdigPointProcess(slowRr, undefined, {
    respRateBpm: 5.5,
    rsaInLfContaminated: true
  });
  assert.equal(hdig.ready, true);
  assert.equal(hdig.sympatheticGatedSlowBreath, true);
  assert.ok(
    hdig.bandVagal > hdig.bandSympathetic * 2.5,
    `HDIG BAND Vagal (${hdig.bandVagal}) must dominate Sympathetic (${hdig.bandSympathetic}) during slow resonance breathing`
  );

  const ddfa = computeDdfa(slowRr, {
    respRateBpm: 5.5,
    pacerActive: true
  });
  assert.notEqual(ddfa.hrvtZone, 'RIGID_OVERLOAD');

  // Verify DFA-1 (> 1.25 on coherent slow RSA) explicitly triggers zoneSuppressedByPacing = true
  const ddfaLinearPaced = computeDdfa(slowRr, {
    respRateBpm: 5.5,
    pacerActive: true,
    detrendOrder: 1
  });
  if (ddfaLinearPaced.alphaT > 1.25) {
    assert.equal(ddfaLinearPaced.zoneSuppressedByPacing, true);
    assert.equal(ddfaLinearPaced.hrvtZone, 'AEROBIC_BELOW_VT1');
  }
});

test('P0-6: Pre-sanitization arrhythmia screen preserves AFib PIP fragmentation and catches sustained bigeminy in IQRRMSSD', () => {
  const rng = makeRng(7070);
  const afibRr = Array.from({ length: 140 }, () => 500 + rng.nextUniform() * 680);
  const { out } = evaluateHolisticRegime(afibRr, { pacerActive: false });

  assert.equal(out.diagnostics.sanitizerReport?.irregularRhythmDetected, true);
  assert.equal(out.diagnostics.costaHrf?.ready, true);
  assert.ok(
    (out.diagnostics.costaHrf?.pip ?? 0) >= 55,
    `Unsmoothed AFib PIP must remain >= 55% (not erased by spline smoothing), got ${out.diagnostics.costaHrf?.pip}%`
  );
  assert.equal(out.diagnostics.costaHrf?.paradoxFlag, true, 'AFib must trigger HRF paradoxFlag');

  // Sustained alternating bigeminy must NEVER yield IQRRMSSD = 0 clean!
  const bigeminyRr = Array.from({ length: 80 }, (_, i) => (i % 2 === 0 ? 520 : 1180));
  const iqr = computeIqrRmssd(bigeminyRr);
  assert.equal(
    iqr.lowBurdenEctopyAlert,
    true,
    'Sustained bigeminy must trigger lowBurdenEctopyAlert in computeIqrRmssd'
  );
});

test('P0-7: Zero-NaN guarantee across cold-start beat lengths and accurate 1/f spectral slope classification', () => {
  const fullRr = generatePowerLawSeries(160, 1.0, 860, 38, 8080);
  const cleanEcg = buildCleanSyntheticEcg(1300, 130);

  for (const n of [8, 20, 38, 65, 135]) {
    const state = createBeatPipelineState();
    const slice = fullRr.slice(0, n);
    const out = runBeatPipeline(state, {
      rrBuffer: slice,
      bpm: 60000 / 860,
      userAge: 34,
      tuningSystem: 'JUST_INTONATION',
      rawEcgBuffer: cleanEcg,
      voiceMetrics: { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 },
      accSnapshot: [],
      poweredModules: {
        holistic_dashboard: true,
        master_vagal_hub: true,
        nonlinear_suite: true,
        contemplative_lab_suite: true
      },
      telemetryMeta: {
        source: 'SIMULATOR',
        deviceName: 'Test',
        ecgSource: 'SIM',
        ecgProtocol: 'SIM',
        ecgSampleRate: 130,
        accSampleRate: 130,
        packetsPerSec: 50,
        batteryLevel: 100,
        hasBattery: false
      },
      cimvaBaseline: null,
      contextTags: null
    });
    assertDeepFinite(out, `coldStart_N${n}`);
  }

  // Spectral slope beta ground truth on N = 260 beats (> 220 s) via computeAdvancedComplexity
  const whiteRr = generatePowerLawSeries(260, 0.0, 900, 30, 8101);
  const pinkRr = generatePowerLawSeries(260, 1.0, 900, 30, 8102);
  const brownRr = generatePowerLawSeries(260, 2.0, 900, 30, 8103);

  const sWhite = computeAdvancedComplexity(whiteRr, []);
  const sPink = computeAdvancedComplexity(pinkRr, []);
  const sBrown = computeAdvancedComplexity(brownRr, []);

  assert.equal(sWhite.ready, true);
  assert.equal(sPink.ready, true);
  assert.equal(sBrown.ready, true);
  assert.ok(sWhite.spectralSlopeBeta > -0.45, `Expected white slope > -0.45, got ${sWhite.spectralSlopeBeta}`);
  assert.equal(sWhite.criticalityRegime, 'WHITE_ERRATIC');
  assert.ok(
    sPink.spectralSlopeBeta <= -0.65 && sPink.spectralSlopeBeta >= -1.45,
    `Expected 1/f pink slope in [-1.45, -0.65], got ${sPink.spectralSlopeBeta}`
  );
  assert.equal(sPink.criticalityRegime, 'PINK_CRITICAL');
  assert.ok(sBrown.spectralSlopeBeta <= -1.55, `Expected 1/f^2 brown slope <= -1.55, got ${sBrown.spectralSlopeBeta}`);
  assert.equal(sBrown.criticalityRegime, 'BROWN_RIGID');
});

test('P1-2: 130 Hz quantization floor detection, white-noise DistEn rejection, and sub-sample parabolic R-peak accuracy', () => {
  // 1. Severely quantized low-HRV stream (only 5 discrete 7.692 ms levels at 130 Hz)
  const levels = [769.23, 776.92, 784.62, 792.31, 800.0];
  const quantRr = Array.from({ length: 120 }, (_, i) => levels[(i * 7 + 3) % levels.length]);
  const distQuant = computeDistAndRateEntropy(quantRr, 1.4);
  assert.equal(distQuant.uniqueRrLevels, 5);
  assert.equal(distQuant.quantizationFloorWarning, true);
  assert.equal(distQuant.ready, false, 'DistEn must gate off when <10 discrete RR levels exist');

  // 2. Uncorrelated Gaussian white noise must classify as RANDOM_DECOUPLED, never COMPLEX_ADAPTIVE
  const rng = makeRng(9191);
  const whiteRr = Array.from({ length: 220 }, () => 850 + rng.nextNormal() * 32);
  const distWhite = computeDistAndRateEntropy(whiteRr, 1.85);
  assert.equal(
    distWhite.quadrant,
    'RANDOM_DECOUPLED',
    `Uncorrelated white noise must classify as RANDOM_DECOUPLED, got ${distWhite.quadrant}`
  );

  // 3. Sub-sample parabolic R-peak interpolation at 130 Hz (dt = 7.6923 ms)
  const fs = 130;
  const dtMs = 1000 / fs;
  const trueOffsetSamples = 0.32; // +2.4615 ms true peak shift
  const sigmaSamples = 1.6;
  const g = (x: number) =>
    1.2 * Math.exp(-Math.pow(x - trueOffsetSamples, 2) / (2 * sigmaSamples * sigmaSamples));
  const fit = parabolicRPeakFit(g(-1), g(0), g(1), 1000.0, fs);
  const trueTimeMs = 1000.0 + trueOffsetSamples * dtMs;
  assert.equal(fit.applied, true);
  assert.ok(
    Math.abs(fit.refinedTimeMs - trueTimeMs) < 0.2,
    `Parabolic fit error (${Math.abs(fit.refinedTimeMs - trueTimeMs).toFixed(3)} ms) must be < 0.20 ms vs 2.46 ms raw jitter`
  );
});
