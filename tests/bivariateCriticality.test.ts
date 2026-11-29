import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAtrecOscillations,
  computeBerntsonAutonomic,
  computeCoumelHarmony,
  computeKiviniemiVIndex,
} from '../services/bivariateAutonomic.ts';
import {
  CimvaCsdEngine,
  computeAdvancedComplexity,
  computeMultiscaleFuzzyEntropy,
  computeNonGaussianityLambda25s,
  computePointCorrelationDimension,
  computeSpectralSlopeBeta,
  WEBER_RMSSD_RECOVERY_SPLIT_MS,
} from '../services/criticalityCimva.ts';
import { computeTakensInfoFlow } from '../services/takensAnalytics.ts';
import { analyzePoincare } from '../services/poincareAnalysis.ts';
import { getStratifiedAutonomicNorms } from '../services/vagalAgeNorms.ts';

function genSyntheticRr(n: number, meanMs = 880, lfAmp = 35, hfAmp = 28): number[] {
  const rr: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i * (meanMs / 1000);
    const val =
      meanMs +
      lfAmp * Math.sin(2 * Math.PI * 0.10 * t) +
      hfAmp * Math.sin(2 * Math.PI * 0.25 * t) +
      6 * Math.sin(i * 1.6180339);
    rr.push(val);
  }
  return rr;
}

test('Kiviniemi V_index isolates 82%–92% max RR window and estimates vagal saturation ratio', () => {
  const normalRr = genSyntheticRr(180, 860, 30, 26);
  const res = computeKiviniemiVIndex(normalRr, 950);
  assert.ok(res.vIndex > 0, `expected positive V_index, got ${res.vIndex}`);
  assert.ok(res.linearWindowHiMs > res.linearWindowLoMs);

  const satRr: number[] = [];
  for (let i = 0; i < 160; i++) {
    satRr.push(1180 + 18 * Math.sin(i * 0.7));
  }
  const satRes = computeKiviniemiVIndex(satRr, 500);
  assert.ok(satRes.saturationRatio >= 0 && satRes.saturationRatio <= 1);
});

test('Berntson 2D plane classifies reciprocal and coactivation regimes and raises Tulppo α1 alert', () => {
  const rrRest = genSyntheticRr(160, 960, 25, 42);
  const rest = computeBerntsonAutonomic({
    rrMs: rrRest,
    pepMs: 122,
    rmssdMs: 72,
    alpha1: 0.95,
    hfPowerMs2: 1400,
    lfPeakHz: 0.10,
    stressIndex: 55,
  });
  assert.equal(rest.quadrant, 'RECIPROCAL_VAGAL');
  assert.equal(rest.coactivationAlpha1Alert, false);

  const rrCoact = genSyntheticRr(160, 780, 45, 58);
  const coact = computeBerntsonAutonomic({
    rrMs: rrCoact,
    pepMs: 76, // short PEP -> high sympathetic drive
    rmssdMs: 78, // high vagal modulation
    alpha1: 0.62, // Tulppo short-term fractal scaling breakdown (<0.75) during coactivation
    hfPowerMs2: 1600,
    lfPeakHz: 0.10,
    stressIndex: 140,
  });
  assert.equal(coact.quadrant, 'COACTIVATION');
  assert.equal(coact.coactivationAlpha1Alert, true);
});

test('Coumel Harmony and ATREC beat-domain Short/Long Oscillations return bounded metrics', () => {
  const rr = genSyntheticRr(180, 880, 40, 30);
  const coumel = computeCoumelHarmony(rr);
  assert.ok(coumel.cvPct > 0 && coumel.cvPct < 30);
  assert.ok(Number.isFinite(coumel.harmonySlope));

  const atrec = computeAtrecOscillations(rr);
  assert.ok(atrec.soMs > 0);
  assert.ok(atrec.loMs > 0);
  assert.ok(atrec.ratio > 0);
});

test('Bonnemeier, Koskinen & Acharya stratified age/sex norms monotonically decline with age', () => {
  const youngFemale = getStratifiedAutonomicNorms(25, 'female');
  const olderFemale = getStratifiedAutonomicNorms(65, 'female');
  const youngMale = getStratifiedAutonomicNorms(25, 'male');

  assert.ok(youngFemale.expectedRmssdMs > olderFemale.expectedRmssdMs);
  assert.ok(youngFemale.expectedSdnnMs > olderFemale.expectedSdnnMs);
  assert.ok(youngFemale.expectedSampEn > olderFemale.expectedSampEn);
  assert.ok(youngMale.expectedAlpha1 > 0.8 && youngMale.expectedAlpha1 < 1.3);
});

test('Takens 3D pointwise Scaling Index α_i and 40 ms Markov Net Info Flow Δ_i compute cleanly', () => {
  const rr = genSyntheticRr(200, 880, 38, 25);
  const flow = computeTakensInfoFlow(rr, 1, 40);
  assert.equal(flow.ready, true);
  assert.ok(flow.pointAlphas.length > 50);
  assert.equal(flow.pointAlphas.length, flow.pointDeltaI.length);
  assert.ok(flow.meanAlpha > 0 && flow.meanAlpha < 6, `meanAlpha=${flow.meanAlpha}`);
  assert.ok(flow.deltaAlpha >= 0);
  assert.ok(Number.isFinite(flow.netInfoFlow));
});

test('Multiscale FuzzyEn (20 scales), Skinner PD2, Hayano λ_25s, and 1/f β compute valid complexity metrics', () => {
  const rr = genSyntheticRr(260, 870, 35, 28);
  const fuzzy = computeMultiscaleFuzzyEntropy(rr, 20);
  assert.equal(fuzzy.scales.length, 20);
  assert.ok(fuzzy.area1to5 > 0, `area1to5=${fuzzy.area1to5}`);
  assert.ok(fuzzy.area6to20 >= 0);

  const pd2 = computePointCorrelationDimension(rr);
  assert.ok(pd2.median >= 0 && pd2.median < 10);

  const bursty = rr.slice();
  for (let i = 40; i < 240; i += 45) {
    bursty[i] -= 130;
    bursty[i + 1] -= 110;
  }
  const lamCalm = computeNonGaussianityLambda25s(rr);
  const lamBursty = computeNonGaussianityLambda25s(bursty);
  assert.ok(lamBursty.lambda25s >= lamCalm.lambda25s, `expected bursty λ (${lamBursty.lambda25s}) >= calm (${lamCalm.lambda25s})`);

  // Pink-noise 1/f^1 synthetic spectrum
  const pinkSpec = Array.from({ length: 40 }, (_, i) => {
    const f = 0.004 + i * 0.001;
    return { f, p: 1 / f };
  });
  const beta = computeSpectralSlopeBeta(pinkSpec);
  assert.ok(Math.abs(beta.beta - -1.0) < 0.15, `expected beta ~ -1, got ${beta.beta}`);
  assert.equal(beta.regime, 'PINK_CRITICAL');

  const adv = computeAdvancedComplexity(rr, pinkSpec);
  assert.equal(adv.fuzzyScales.length, 20);
});

test('Multi-lag Poincaré (m=1..8), 16×16 HRVF density grid, and Esperer 10-class morphology work end-to-end', () => {
  const rr = genSyntheticRr(220, 890, 42, 30);
  const stats = analyzePoincare(rr, 220);
  assert.ok(stats.extended, 'expected extended multi-lag Poincaré stats');
  assert.equal(stats.extended.lags.length, 8);
  assert.equal(stats.extended.grid16x16.length, 256);
  assert.ok(stats.extended.hrvf >= 0 && stats.extended.hrvf <= 1);
  assert.ok(stats.extended.espererClass.length > 0);
});

test('CimvaCsdEngine tracks rolling windows and Weber 35.5 ms post-stress recovery split', () => {
  const engine = new CimvaCsdEngine();
  assert.equal(WEBER_RMSSD_RECOVERY_SPLIT_MS, 35.5);

  const baseRr = genSyntheticRr(180, 900, 25, 42);
  let snap = engine.evaluate(baseRr, Date.now() - 600_000, null);
  assert.equal(snap.ready, true);
  assert.equal(snap.weberFastRecovery, true);

  // Slow-drifting highly autocorrelated + low-RMSSD series to trigger CSD elevation
  const stressedRr: number[] = [];
  let drift = 740;
  for (let i = 0; i < 180; i++) {
    drift = 0.96 * drift + 0.04 * (740 + (i > 90 ? 110 : -40));
    stressedRr.push(drift + 4 * Math.sin(i * 0.5));
  }
  for (let k = 1; k <= 5; k++) {
    snap = engine.evaluate(stressedRr, Date.now() - (5 - k) * 120_000, null);
  }
  assert.equal(snap.weberFastRecovery, false);
  assert.ok(snap.lag1Autocorr > 0.7, `expected high lag-1 AC, got ${snap.lag1Autocorr}`);
  assert.ok(snap.windowsCount >= 2);
});
