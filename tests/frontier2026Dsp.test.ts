import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDdfa,
  computeDistAndRateEntropy,
  computeDistributionEntropy,
  computeGaussianOInfoAndPid,
  computeHighOrderNetworkInfo,
  computeIqrRmssd,
  evaluateCGraspGuardrails,
  resampleUniformSeriesToBeats
} from '../services/frontier2026Dsp.ts';
import {
  ALL_CONSOLIDATED_SUITE_IDS,
  CONSOLIDATED_SUITE_SPECS,
  expandPoweredModules,
  LEGACY_TO_SUITE_MAP,
  resolveEngineCapabilities
} from '../services/engineCapabilities.ts';
import { ALL_MODULE_IDS } from '../config/moduleCatalog.ts';
import { forecastNextBeat } from '../services/oracle.ts';
import { imputeRrPreservingVariance } from '../services/beatReconstruction.ts';

function makeRng(seed = 2026) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNormalRng(seed = 2026) {
  const u = makeRng(seed);
  return () => {
    const a = Math.max(1e-7, u());
    const b = u();
    return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
  };
}

test('DDFA alpha(t) distinguishes pink correlated rhythm from white-noise high-strain segments', () => {
  const randN = makeNormalRng(101);
  // AR(1) correlated pink-like autonomic fluctuations around 850 ms
  const pinkRr: number[] = [];
  let ar = 0;
  for (let i = 0; i < 120; i++) {
    ar = 0.65 * ar + randN() * 18;
    pinkRr.push(850 + ar + 22 * Math.sin(2 * Math.PI * 0.1 * i * 0.85));
  }
  const ddfaPink = computeDdfa(pinkRr);
  assert.equal(ddfaPink.ready, true);
  assert.ok(ddfaPink.alphaT > 0.78, `Expected pink DDFA > 0.78, got ${ddfaPink.alphaT}`);

  // Uncorrelated white-noise high-strain segment (alpha ~ 0.5)
  const whiteRr: number[] = [];
  for (let i = 0; i < 120; i++) {
    whiteRr.push(600 + randN() * 25);
  }
  const ddfaWhite = computeDdfa(whiteRr);
  assert.equal(ddfaWhite.ready, true);
  assert.ok(ddfaWhite.alphaT < 0.72, `Expected white-noise DDFA < 0.72, got ${ddfaWhite.alphaT}`);
  assert.ok(
    ddfaWhite.hrvtZone === 'TRANSITION_VT1_VT2' || ddfaWhite.hrvtZone === 'ANAEROBIC_ABOVE_VT2',
    `Expected VT1/VT2 strain zone, got ${ddfaWhite.hrvtZone}`
  );

  // Combined 240-beat transition shows negative trajectory / PEM alert on sustained sub-0.75 tail
  const combined = computeDdfa([...pinkRr, ...whiteRr]);
  assert.equal(combined.ready, true);
  assert.ok(combined.trajectory.length >= 4);
  assert.equal(combined.pemOverexertionRisk, true);
});

test('DistEn and multiscale entropy rate (h) decay slope are strictly affine-invariant', () => {
  const randN = makeNormalRng(303);
  const rr: number[] = [];
  for (let i = 0; i < 160; i++) {
    rr.push(820 + 45 * Math.sin(i * 0.31) + 20 * Math.cos(i * 0.73) + randN() * 8);
  }

  // Arbitrary affine scale & offset on raw DistEn
  const scaledWide = rr.map(v => v * 3.5 + 120);
  const de1 = computeDistributionEntropy(rr, 2, 64);
  const de2 = computeDistributionEntropy(scaledWide, 2, 64);
  assert.ok(de1 > 0.3 && de1 <= 1.0);
  assert.ok(Math.abs(de1 - de2) < 1e-9, `Expected exact DistEn invariance, diff=${Math.abs(de1 - de2)}`);

  // Positive affine transform inside physiological NN bounds [280, 2200] for full multiscale suite
  const scaledPhysio = rr.map(v => v * 1.25 + 150);
  const m1 = computeDistAndRateEntropy(rr, 1.35, 5);
  const m2 = computeDistAndRateEntropy(scaledPhysio, 1.35, 5);
  assert.equal(m1.ready, true);
  assert.equal(m2.ready, true);
  assert.ok(
    Math.abs(m1.entropyRateDecaySlope - m2.entropyRateDecaySlope) < 1e-9,
    `Expected exact h-decay invariance, diff=${Math.abs(m1.entropyRateDecaySlope - m2.entropyRateDecaySlope)}`
  );
  assert.ok(Math.abs(m1.distEn - m2.distEn) < 1e-9);
});

test('Gaussian O-Information and MMI PID separate Redundancy-dominant vs Synergy-dominant triplets', () => {
  const randN = makeNormalRng(505);
  const N = 220;

  // 1. Common-driver redundant triplet (Omega > 0)
  const s: number[] = [];
  const xRed: number[] = [];
  const yRed: number[] = [];
  const zRed: number[] = [];
  for (let i = 0; i < N; i++) {
    const common = randN();
    s.push(common);
    xRed.push(common + randN() * 0.15);
    yRed.push(common + randN() * 0.15);
    zRed.push(common + randN() * 0.15);
  }
  const redRes = computeGaussianOInfoAndPid(xRed, yRed, zRed, 'TRIVARIATE_PTT');
  assert.equal(redRes.ready, true);
  assert.ok(redRes.oInfoNats > 0.1, `Expected positive Omega for redundancy, got ${redRes.oInfoNats}`);
  assert.ok(redRes.pidRedundancy > redRes.pidSynergy);
  assert.equal(redRes.regime, 'REDUNDANCY_DOMINANT');
  assert.ok(
    Math.abs(redRes.gradRr + redRes.gradResp + redRes.gradVascular - redRes.oInfoNats) < 1e-9
  );

  // 2. Independent drivers summed into target => pure synergy (Omega < 0)
  const ySyn: number[] = [];
  const zSyn: number[] = [];
  const xSyn: number[] = [];
  for (let i = 0; i < N; i++) {
    const a = randN();
    const b = randN();
    ySyn.push(a);
    zSyn.push(b);
    xSyn.push(a + b + randN() * 0.15);
  }
  const synRes = computeGaussianOInfoAndPid(xSyn, ySyn, zSyn, 'TRIVARIATE_PTT');
  assert.equal(synRes.ready, true);
  assert.ok(synRes.oInfoNats < -0.1, `Expected negative Omega for synergy, got ${synRes.oInfoNats}`);
  assert.ok(synRes.pidSynergy > synRes.pidRedundancy);
  assert.equal(synRes.regime, 'SYNERGY_DOMINANT');

  // 3. End-to-end beat-domain wrapper runs cleanly on RR series
  const rr = Array.from({ length: 120 }, (_, i) => 860 + 45 * Math.sin(2 * Math.PI * 0.1 * i * 0.86));
  const net = computeHighOrderNetworkInfo(rr, { respRateBpm: 12 });
  assert.equal(net.ready, true);
});

test('IQRRMSSD detects low-burden ectopic dispersion and C-GRASP flags RSA-in-LF and PRV posture', () => {
  const cleanRr = Array.from(
    { length: 160 },
    (_, i) => 850 + 25 * Math.sin(2 * Math.PI * 0.22 * i * 0.85)
  );
  const ectopicRr = cleanRr.slice();
  // ~1.2% ectopic burden: 2 isolated premature + compensatory jumps
  ectopicRr[35] = 560;
  ectopicRr[36] = 1140;
  ectopicRr[112] = 580;
  ectopicRr[113] = 1120;

  const cleanIqr = computeIqrRmssd(cleanRr);
  const ectIqr = computeIqrRmssd(ectopicRr);
  assert.equal(cleanIqr.ready, true);
  assert.equal(ectIqr.ready, true);
  assert.ok(ectIqr.iqrRmssdMs > cleanIqr.iqrRmssdMs * 2);
  assert.equal(ectIqr.lowBurdenEctopyAlert, true);

  const slowRespGuard = evaluateCGraspGuardrails({
    rawRr: ectopicRr,
    cleanBeatCount: 95,
    rmssdMs: 28,
    respRateBpm: 6.0,
    personalBaselineRmssd: 45,
    isOpticalPpgActive: true,
    prvDivergenceFlag: false,
    postureAngleDeg: 32,
    prevPostureAngleDeg: 5,
    artifactPct: 2
  });
  assert.equal(slowRespGuard.rsaInLfContaminated, true);
  assert.equal(slowRespGuard.shortWindowNonlinearInvalid, true);
  assert.equal(slowRespGuard.prvPostureDivergenceWarning, true);
  assert.equal(slowRespGuard.zScorePriorityActive, true);
  assert.ok((slowRespGuard.personalDeltaZRmssd ?? 0) < 0);
  assert.equal(slowRespGuard.stressExclusionActive, true);

  const normalRespGuard = evaluateCGraspGuardrails({
    rawRr: cleanRr,
    cleanBeatCount: 160,
    rmssdMs: 48,
    respRateBpm: 14.0,
    personalBaselineRmssd: null,
    isOpticalPpgActive: false,
    prvDivergenceFlag: false,
    postureAngleDeg: 4,
    prevPostureAngleDeg: 4
  });
  assert.equal(normalRespGuard.rsaInLfContaminated, false);
  assert.equal(normalRespGuard.shortWindowNonlinearInvalid, false);
  assert.equal(normalRespGuard.prvPostureDivergenceWarning, false);
});

test('the next-beat forecast learns the breath, and its window is as wide as its misses', () => {
  // Breathing at 6 a minute, with noise the forecast cannot know
  let phase = 0;
  const rr = Array.from({ length: 200 }, (_, i) => {
    const beat = 950 + 70 * Math.sin(phase) + 9 * Math.sin(i * i);
    phase += (2 * Math.PI * beat) / 10_000;
    return beat;
  });
  const next = rr.slice(100).map((beat, k) => ({ beat, last: rr[99 + k], f: forecastNextBeat(rr.slice(0, 100 + k)) }));
  const meanMiss = (of: (n: (typeof next)[number]) => number) =>
    next.reduce((s, n) => s + Math.abs(of(n) - n.beat), 0) / next.length;
  assert.ok(meanMiss(n => n.f.nextBeatMs) < 0.5 * meanMiss(n => n.last));
  const inside = next.filter(n => n.beat >= n.f.ci90LowMs! && n.beat <= n.f.ci90HighMs!).length;
  assert.ok(inside >= 82 && inside <= 98, `${inside} of 100`);

  const f = next[99].f;
  assert.equal(f.scored, 32);
  assert.ok(f.insideWindow >= 26 && f.ksStat! < f.ksLimit!);
  // Half the beats come later than the mean, so at the mean the hazard is twice the density there
  const spread = Math.sqrt(f.nextBeatMs ** 3 / f.igLambdaMs!);
  assert.ok(Math.abs(f.hazardRateHz! / ((2 * 1000) / (spread * Math.sqrt(2 * Math.PI))) - 1) < 0.05);

  // Nothing is claimed before there is something to go by
  assert.deepEqual(forecastNextBeat([800]), { nextBeatMs: 0, scored: 0, insideWindow: 0 });
  assert.deepEqual(forecastNextBeat([800, 810, 805]), { nextBeatMs: 805, scored: 0, insideWindow: 0 });
});

test('variance-preserving RR imputation bridges a dropout', () => {
  const rr = Array.from({ length: 64 }, (_, i) => 850 + 40 * Math.sin(i * 0.35));
  // Variability-preserving imputation over a 10-beat BLE dropout gap
  const gapped: (number | null)[] = rr.slice(0, 40).map((v, idx) =>
    idx >= 15 && idx <= 24 ? null : v
  );
  const imputed = imputeRrPreservingVariance(gapped, 77);
  assert.equal(imputed.length, 40);
  for (const v of imputed) {
    assert.ok(Number.isFinite(v) && v >= 300 && v <= 2000);
  }
  // Check successive-difference SD inside imputed segment is non-zero (not flat linear ramp)
  let sqDiff = 0;
  for (let i = 16; i <= 24; i++) {
    const d = imputed[i] - imputed[i - 1];
    sqDiff += d * d;
  }
  const gapSdsd = Math.sqrt(sqDiff / 9);
  assert.ok(gapSdsd > 2.0, `Expected non-flat variability in imputed gap, got SDSD=${gapSdsd}`);
});

test('resampleUniformSeriesToBeats aligns 4 Hz chest ACC onto beat timestamps and preserves O-Information coupling', () => {
  // Simulate 60 seconds of coherent 0.1 Hz (6 bpm) RSA in RR intervals + in-phase PTT (~72 beats)
  // Each RR[i] completes at arrival timestamp beatTimesSec[i] (matching real-time ACC end clock)
  const rr: number[] = [];
  const ptt: number[] = [];
  const beatRespExact: number[] = [];
  const beatTimesSec: number[] = [];
  let t = 0;
  for (let i = 0; i < 72; i++) {
    const tEnd = t + 0.85;
    const wave = Math.sin(2 * Math.PI * 0.1 * tEnd);
    const rrMs = 850 + 55 * wave;
    t += rrMs / 1000;
    const waveAtEnd = Math.sin(2 * Math.PI * 0.1 * t);
    rr.push(rrMs);
    ptt.push(210 + 14 * waveAtEnd + (i % 3 === 0 ? 0.6 : -0.3));
    beatRespExact.push(waveAtEnd);
    beatTimesSec.push(t);
  }
  const totalSec = beatTimesSec[beatTimesSec.length - 1];

  // Uniform 4 Hz chest ACC respiratory wave spanning the exact same trailing 40 s window
  const fs = 4;
  const nUniform = 161; // 40.0 s at 4 Hz
  const accResp4Hz = new Array<number>(nUniform);
  for (let k = 0; k < nUniform; k++) {
    const sampleTimeSec = totalSec - (nUniform - 1 - k) / fs;
    accResp4Hz[k] = Math.sin(2 * Math.PI * 0.1 * sampleTimeSec);
  }

  const aligned = resampleUniformSeriesToBeats(accResp4Hz, fs, rr);
  assert.ok(aligned.alignedResp.length >= 40, `Expected >=40 aligned beats, got ${aligned.alignedResp.length}`);

  // Verify exact phase alignment: resampled 4 Hz ACC matches true beat-sampled respiration within <0.02
  for (let j = 0; j < aligned.alignedResp.length; j++) {
    const exact = beatRespExact[aligned.startBeatIdx + j];
    assert.ok(
      Math.abs(aligned.alignedResp[j] - exact) < 0.02,
      `Beat ${j} alignment error too large: got ${aligned.alignedResp[j]}, expected ${exact}`
    );
  }

  // Compare beat-aligned 4 Hz ACC vs erroneously unaligned raw 4 Hz array (with 3 live channels)
  const fixedRes = computeHighOrderNetworkInfo(rr, {
    respRateBpm: 6,
    pttBeatsMs: ptt,
    accRespSeries: accResp4Hz,
    accRespSampleRateHz: 4
  });
  const unalignedRes = computeHighOrderNetworkInfo(rr, {
    respRateBpm: 6,
    pttBeatsMs: ptt,
    accRespSeries: accResp4Hz // erroneously treated as beat-indexed -> 3.6x timescale distortion
  });

  assert.equal(fixedRes.ready, true);
  assert.equal(fixedRes.independentChannels, 3);
  assert.equal(fixedRes.isSurrogateProxy, false);
  assert.ok(
    fixedRes.pidRedundancy > unalignedRes.pidRedundancy + 0.5,
    `Expected beat-aligned 4 Hz ACC to recover true shared redundancy (${fixedRes.pidRedundancy.toFixed(3)}) vs unaligned (${unalignedRes.pidRedundancy.toFixed(3)})`
  );
  assert.ok(
    fixedRes.oInfoNats > 0.5,
    `Expected strong positive redundant O-Information during coherent 3-channel 0.1 Hz breathing, got ${fixedRes.oInfoNats.toFixed(3)}`
  );
  assert.ok(
    fixedRes.oInfoNats > unalignedRes.oInfoNats + 0.5,
    `Expected aligned O-Info (${fixedRes.oInfoNats.toFixed(3)}) to far exceed unaligned (${unalignedRes.oInfoNats.toFixed(3)})`
  );
});

test('Consolidated suite capability resolver covers all 44 legacy modules and unlocks frontier solvers', () => {
  assert.equal(ALL_CONSOLIDATED_SUITE_IDS.length, 11);

  // Every single one of the 44 legacy catalog modules must map to a parent suite
  const legacyIds = ALL_MODULE_IDS.filter(id => !ALL_CONSOLIDATED_SUITE_IDS.includes(id as any));
  for (const id of legacyIds) {
    assert.ok(
      LEGACY_TO_SUITE_MAP[id],
      `Legacy module "${id}" is missing from LEGACY_TO_SUITE_MAP`
    );
  }

  // Holistic Dashboard alone must unlock DDFA, DistEn, O-Info, Berntson, TV-AR, ARX, CGSA, CIMVA, MSE
  const dashCaps = resolveEngineCapabilities({ holistic_dashboard: true, diagnostics: false });
  assert.equal(dashCaps.ddfa, true);
  assert.equal(dashCaps.highOrderInfo, true);
  assert.equal(dashCaps.bivariateAutonomic, true);
  assert.equal(dashCaps.tvArPoles, true);
  assert.equal(dashCaps.arxRespSplit, true);
  assert.equal(dashCaps.cgsa, true);
  assert.equal(dashCaps.cimvaCsd, true);
  assert.equal(dashCaps.nonlinearHeavy, true);
  assert.equal(dashCaps.mse, true);

  // Contemplative Lab Suite unlocks Oracle & Bentov ACC
  const labCaps = resolveEngineCapabilities({ contemplative_lab_suite: true, holistic_dashboard: false });
  assert.equal(labCaps.oracle, true);
  assert.equal(labCaps.bentovAcc, true);

  // Expanded module map carries legacy dependencies through to signalProcessing.ts
  const expanded = expandPoweredModules({ nonlinear_suite: true });
  assert.equal(expanded.resilience, true);
  assert.equal(expanded.recurrence, true);
  assert.equal(expanded.lorenz, true);
  assert.equal(CONSOLIDATED_SUITE_SPECS.length, 11);
});
