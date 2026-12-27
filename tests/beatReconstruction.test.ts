import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSanitizerReport,
  computeGeometricExtras,
  computeHeartRateTurbulence,
  detectPrvHrvDivergence,
  bandLimitedPeak,
  parabolicRPeakFit,
  reconstructBeatsKamath,
} from '../services/beatReconstruction.ts';

test('Kamath Type A (double-trigger sum) and Type B (missed-beat 2x split) reconstruct clean sinus intervals', () => {
  const raw: number[] = [];
  for (let i = 0; i < 80; i++) raw.push(850 + 12 * Math.sin(i * 0.3));

  // Inject Type A false double-trigger: split beat 20 into 410 + 440 = 850
  raw.splice(20, 1, 410, 440);
  // Inject Type B missed beat: replace beat 50 with ~2x = 1700
  raw[50] = 1700;

  const res = reconstructBeatsKamath(raw);
  assert.ok(res.typeACount >= 1, `expected Type A >= 1, got ${res.typeACount}`);
  assert.ok(res.typeBCount >= 1, `expected Type B >= 1, got ${res.typeBCount}`);
  assert.equal(res.epochRejected, false);
  assert.ok(res.validEpochPct >= 80, `expected validEpochPct >= 80, got ${res.validEpochPct}`);

  for (const r of res.nnIntervals) {
    assert.ok(r > 650 && r < 1050, `unexpected cleaned NN: ${r}`);
  }
});

test('Kamath spline-repairs <=4 consecutive anomalies and rejects epochs with <80% valid beats', () => {
  const raw: number[] = [];
  for (let i = 0; i < 60; i++) raw.push(860);
  // Inject a 3-beat run of glitches (<=4 -> spline interpolated)
  raw[20] = 1280;
  raw[21] = 1290;
  raw[22] = 1270;

  const splineRes = reconstructBeatsKamath(raw);
  assert.ok(splineRes.splineRepairedCount >= 1, `expected spline repair >= 1, got ${splineRes.splineRepairedCount}`);

  // Heavily corrupted epoch (>35% corrupted -> <80% valid -> rejected)
  const badEpoch = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 850 : 1450));
  const badRes = reconstructBeatsKamath(badEpoch);
  assert.equal(badRes.epochRejected, true);
  assert.ok(badRes.validEpochPct < 80, `expected validEpochPct < 80, got ${badRes.validEpochPct}`);
});

test('Pagani parabolic R-peak vertex fit recovers exact sub-sample peak timing below 250 Hz', () => {
  const fs = 130;
  const trueOffset = 0.3;
  const y = (k: number) => 1.2 - 0.5 * (k - trueOffset) ** 2;

  const fit = parabolicRPeakFit(y(-1), y(0), y(1), 1000, fs);
  assert.equal(fit.applied, true);
  assert.ok(Math.abs(fit.deltaSamples - trueOffset) < 1e-4, `deltaSamples=${fit.deltaSamples}`);
  const expectedTimeMs = 1000 + (trueOffset / fs) * 1000;
  assert.ok(Math.abs(fit.refinedTimeMs - expectedTimeMs) < 0.01, `refinedTimeMs=${fit.refinedTimeMs}`);

  // Disabled when sampleRateHz >= 250
  const nativeFit = parabolicRPeakFit(y(-1), y(0), y(1), 1000, 250);
  assert.equal(nativeFit.applied, false);
});

test('the height of a QRS does not depend on where the samples fell', () => {
  // A narrow R wave with its S wave, sampled at 130 Hz from ten different starting points
  const qrs = (ms: number) => Math.exp(-0.5 * (ms / 10) ** 2) - 0.3 * Math.exp(-0.5 * ((ms - 28) / 11) ** 2);
  const heights = (read: (y: number[], shift: number) => number) =>
    Array.from({ length: 10 }, (_, k) => {
      const shift = k / 10 - 0.5;
      return read(Array.from({ length: 9 }, (_, i) => qrs(((i - 4 - shift) * 1000) / 130)), shift);
    });
  const spread = (a: number[]) => (Math.max(...a) - Math.min(...a)) / Math.max(...a);
  const between = heights(y => bandLimitedPeak(y, 4).value);
  const parabola = heights(y => parabolicRPeakFit(y[3], y[4], y[5], 0, 130).refinedAmp);
  assert.ok(spread(between) < 0.01, `${spread(between)}`);
  assert.ok(spread(parabola) > 3 * spread(between));
  for (const [k, error] of heights((y, shift) => bandLimitedPeak(y, 4).offset - shift).entries()) {
    assert.ok(Math.abs(error) < 0.1, `start ${k}: ${error}`);
  }
});

test('Schäfer & Vagedes optical PRV-vs-HRV guardrail flags PTT-jitter inflation', () => {
  const steadyPtt = Array.from({ length: 24 }, () => 180);
  const jitteryPtt = Array.from({ length: 24 }, (_, i) => 180 + (i % 2 === 0 ? 18 : -18));

  const ok = detectPrvHrvDivergence(45, steadyPtt, 64, 60);
  assert.equal(ok.prvDivergenceFlag, false);

  const diverged = detectPrvHrvDivergence(35, jitteryPtt, 88, 135);
  assert.equal(diverged.prvDivergenceFlag, true);
  assert.ok(diverged.prvDivergenceRatio > 1.15, `expected ratio > 1.15, got ${diverged.prvDivergenceRatio}`);
});

test('Pre-sanitized PVC tap computes normal Heart Rate Turbulence (TO < 0%, TS > 2.5 ms/RR)', () => {
  const raw: number[] = [];
  for (let i = 0; i < 20; i++) raw.push(880);
  // Premature Ventricular Contraction (<= 80% coupling) + compensatory pause (>= 120%)
  const pvcIdx = raw.length;
  raw.push(620); // PVC coupling interval
  raw.push(1180); // compensatory pause
  // Early post-PVC acceleration (shorter than 880 -> TO < 0%) followed by baroreflex deceleration (TS > 2.5 ms/RR)
  const postPvc = [
    810, 825, 845, 870, 895, 920, 945, 960, 950, 935,
    920, 905, 895, 890, 885, 882, 880, 880, 880, 880,
  ];
  raw.push(...postPvc);

  const hrt = computeHeartRateTurbulence(raw, [pvcIdx]);
  assert.equal(hrt.pvcCount, 1);
  assert.equal(hrt.hrtValid, true);
  assert.ok(hrt.turbulenceOnset < 0, `expected normal negative TO, got ${hrt.turbulenceOnset}`);
  assert.ok(hrt.turbulenceSlope > 2.5, `expected normal TS > 2.5, got ${hrt.turbulenceSlope}`);

  const { report } = buildSanitizerReport(raw, { ecgSampleRateHz: 130 });
  assert.equal(report.parabolicFitActive, true);
  assert.ok(report.pvcCount >= 1);
});

test('Artifact-immune geometric extras detect bimodal distributions and positive neg-exp decay τ', () => {
  const unimodal = Array.from({ length: 160 }, (_, i) => 860 + 35 * Math.sin(i * 0.4));
  const uniExtras = computeGeometricExtras(unimodal);
  assert.equal(uniExtras.bimodalFlag, false);
  assert.ok(uniExtras.negExpDecayTauMs > 0);

  const bimodal = [
    ...Array.from({ length: 80 }, (_, i) => 700 + 15 * Math.sin(i)),
    ...Array.from({ length: 80 }, (_, i) => 1050 + 15 * Math.cos(i)),
  ];
  const biExtras = computeGeometricExtras(bimodal);
  assert.equal(biExtras.bimodalFlag, true);

  // A slow, deep breath spends most beats near its two ends, but it is one level
  for (const beatsPerBreath of [8, 10, 12, 14]) {
    const breath = Array.from({ length: 160 }, (_, i) => 950 + 130 * Math.sin((2 * Math.PI * i) / beatsPerBreath));
    assert.equal(computeGeometricExtras(breath).bimodalFlag, false, `${beatsPerBreath} beats a breath`);
  }
});

/** Four seconds of strap ECG at 130 Hz: beats of `heightMv` every `rrSec`, plus random noise. */
function strapEcg(heightMv: number, noiseMv: number, rrSec = 0.41): number[] {
  let s = 11;
  const uniform = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const rand = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
  return Array.from({ length: 520 }, (_, i) => {
    const t = ((i / 130) % rrSec) - 0.12;
    const qrs = Math.exp(-(t * t) / (2 * 0.011 ** 2)) - 0.3 * Math.exp(-((t - 0.03) ** 2) / (2 * 0.012 ** 2));
    return heightMv * qrs + noiseMv * rand();
  });
}

test('the noise screen goes by noise against beat height, so a fast clean ECG passes and a lost contact does not', () => {
  // Irregular beats of the kind the rhythm check exists for.
  let s = 5;
  const irregular = Array.from({ length: 80 }, () => 620 + 420 * ((s = (s * 16807) % 2147483647) / 2147483647));
  const pattern = (rawEcgSamples: number[]) =>
    buildSanitizerReport(irregular, { ecgSampleRateHz: 130, ecgRmssdMs: 0, bpm: 72, stressIndex: 0, rawEcgSamples }).report;

  for (const [height, noise] of [[1.3, 0.03], [2.5, 0.05], [0.5, 0.02]]) {
    const report = pattern(strapEcg(height, noise));
    assert.equal(report.ecgHighFreqNoiseFlag, false, `${height} mV beats with ${noise} mV noise`);
    assert.equal(report.irregularRhythmDetected, true, 'a clean ECG lets the rhythm check run');
  }
  for (const [height, noise] of [[0, 0.1], [0.3, 0.1]]) {
    const report = pattern(strapEcg(height, noise));
    assert.equal(report.rhythmPattern, 'ELECTRODE_NOISE', `${height} mV beats with ${noise} mV noise`);
  }
});
