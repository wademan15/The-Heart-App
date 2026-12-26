import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIciPrecisionTfd,
  computeHdigPointProcess,
  computeShortTermPrsa,
  detectStepFrequencyArtifact,
  computeKamathGatedHrf,
  computeMultiscaleHra,
  computeCgsa,
  computeCardioPulmonaryCoupling,
  computeHrCorrectedHrv,
  computePorgesBohrerRsa,
  computeBaselliClosedLoop,
  computeQtvi,
  computeMaestriNonlinear,
  runCardiacPhaseSurrogateTest,
  detectPpgEndDiastolicFoot
} from '../services/advancedNeurocardiologyDsp.ts';
import { reconstructBeatsKamath } from '../services/beatReconstruction.ts';
import {
  generateSynthetic24hDataset,
  fitMultiHarmonicCosinor,
  computeMathiasCusum,
  buildCsaWaterfall,
  computeMorletCwtVlf,
  epochFromMetrics
} from '../services/chronobiologyStore.ts';
import { INITIAL_DIAGNOSTICS } from '../services/initialState.ts';

/** Deterministic PRNG for reproducible signal-processing benchmarks */
function makeRng(seed = 1337) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Synthesize a clean dual-oscillator RR tachogram (0.10 Hz LF + 0.25 Hz HF) */
function synthDualOscRr(beats = 180, lfAmp = 45, hfAmp = 35, noiseAmp = 0, seed = 7): number[] {
  const rng = makeRng(seed);
  const rr: number[] = [];
  let t = 0;
  for (let i = 0; i < beats; i++) {
    const val =
      850 +
      lfAmp * Math.sin(2 * Math.PI * 0.1 * t) +
      hfAmp * Math.sin(2 * Math.PI * 0.25 * t) +
      (noiseAmp > 0 ? (rng() - 0.5) * 2 * noiseAmp : 0);
    rr.push(val);
    t += val / 1000;
  }
  return rr;
}

test('Track 1A: Offline ICI Precision TFD tracks LF/HF and engages TFPF when SNR <= 0 dB', () => {
  const cleanRr = synthDualOscRr(140, 50, 35, 0);
  const iciClean = computeIciPrecisionTfd(cleanRr, { mode: 'ICI_OFFLINE' });
  assert.equal(iciClean.ready, true);
  assert.equal(iciClean.mode, 'ICI_OFFLINE');
  assert.ok(iciClean.lfFreqHz >= 0.04 && iciClean.lfFreqHz <= 0.16);
  assert.ok(iciClean.hfFreqHz >= 0.15 && iciClean.hfFreqHz <= 0.42);
  assert.ok(iciClean.estimatedMseHf > 0 && iciClean.estimatedMseLf > 0);

  // Heavy broadband white noise pushes SNR <= 0 dB and should engage TFPF
  const noisyRr = synthDualOscRr(140, 12, 10, 140, 99);
  const iciNoisy = computeIciPrecisionTfd(noisyRr, { mode: 'ICI_OFFLINE' });
  assert.equal(iciNoisy.ready, true);
  assert.ok(iciNoisy.snrDb <= 2.5, `Expected low SNR, got ${iciNoisy.snrDb}`);
  if (iciNoisy.snrDb <= 0) {
    assert.equal(iciNoisy.tfpfApplied, true);
  }
});

test('Track 1B/1C: HDIG Point-Process BAND and Short-Term PRSA DC/AC clinical alerts', () => {
  const healthyRr = synthDualOscRr(120, 45, 55, 2);
  const hdig = computeHdigPointProcess(healthyRr);
  assert.equal(hdig.ready, true);
  assert.ok(hdig.instMeanRrMs > 700 && hdig.instMeanRrMs < 1000);
  assert.ok(hdig.bandVagal >= 0 && hdig.bandVagal <= 100);
  assert.ok(hdig.ksGoodnessFit > 0 && hdig.ksGoodnessFit <= 1);

  const prsaHealthy = computeShortTermPrsa(healthyRr);
  assert.equal(prsaHealthy.ready, true);
  assert.ok(prsaHealthy.dcMs > 7, `Healthy oscillatory RR should have DC > 7 ms, got ${prsaHealthy.dcMs}`);
  assert.equal(prsaHealthy.dcClinicalAlert, false);

  // Flat rigid tachogram should trip both DC <= 4.5 ms and AC >= -4.5 ms clinical alerts
  const flatRr = Array.from({ length: 160 }, (_, i) => 700 + (i % 2 === 0 ? 1.5 : -1.5));
  const prsaRigid = computeShortTermPrsa(flatRr);
  assert.equal(prsaRigid.ready, true);
  assert.equal(prsaRigid.dcClinicalAlert, true);
  assert.equal(prsaRigid.acClinicalAlert, true);
});

test('Track 1D: Step-frequency mechanical artifact detection and 24-48h post-exercise lag', () => {
  const rr = synthDualOscRr(120, 20, 15, 2);
  const now = Date.now();
  const sixHoursAgo = now - 6 * 3600000;
  const art = detectStepFrequencyArtifact(rr, 165, sixHoursAgo, 'High Interval Run', now);
  assert.equal(art.detected, true);
  assert.equal(art.postExerciseLagActive, true);
  assert.ok(art.cadenceSpm >= 160);
  assert.ok(art.hoursSinceExercise !== null && Math.abs(art.hoursSinceExercise - 6) < 0.05);
});

test('Track 2A: Kamath Type A/B reconstruction gates Costa HRF and exposes HRF-vs-RMSSD paradox', () => {
  const baseRr = synthDualOscRr(100, 35, 30, 0);
  // Inject a Type A double-trigger (425 + 425 = 850) and Type B missed beat (1700)
  const corrupted = baseRr.slice();
  corrupted.splice(30, 1, 420, 430);
  corrupted[60] = 1700;

  const kamath = reconstructBeatsKamath(corrupted);
  assert.ok(kamath.typeACount >= 1, 'Expected Type A split-beat repair');
  assert.ok(kamath.typeBCount >= 1, 'Expected Type B missed-beat repair');

  const hrfSmooth = computeKamathGatedHrf(kamath.nnIntervals, 48, 550, kamath);
  assert.equal(hrfSmooth.ready, true);
  assert.ok(hrfSmooth.pip < 50, `Smooth sinus RR should have low PIP, got ${hrfSmooth.pip}`);
  assert.equal(hrfSmooth.paradoxFlag, false);

  // Rapidly alternating sinoatrial fragmentation with high RMSSD should trigger paradoxFlag
  const fragmentedRr = Array.from({ length: 80 }, (_, i) => 850 + (i % 2 === 0 ? 55 : -55));
  const hrfFrag = computeKamathGatedHrf(fragmentedRr, 85, 900);
  assert.equal(hrfFrag.ready, true);
  assert.ok(hrfFrag.pip >= 90);
  assert.ok(hrfFrag.pas >= 80);
  assert.equal(hrfFrag.paradoxFlag, true);
});

test('Track 2B: Multiscale HRA computes Porta PI, Guzik GI, and Ehlers EI across lags 1..4 & scales 1..4', () => {
  // Asymmetric sawtooth-like RR: slow lengthening (3 steps up), rapid shortening (1 step down)
  const asymRr: number[] = [];
  for (let i = 0; i < 120; i++) {
    const mod = i % 4;
    asymRr.push(820 + mod * 25);
  }
  const hra = computeMultiscaleHra(asymRr);
  assert.equal(hra.ready, true);
  assert.equal(hra.byLag.length, 4);
  assert.equal(hra.byScale.length, 4);
  // More decelerations (3/4 steps) => Porta PI (acc %) < 50%
  assert.ok(hra.byLag[0].portaPi < 45, `Expected PI < 45% for asymmetric sawtooth, got ${hra.byLag[0].portaPi}`);
  assert.ok(Number.isFinite(hra.byLag[0].ehlersEi));
});

test('Track 3: Chronobiology 24h demo presets distinguish Normal, Flattened, and Inverted circadian patterns', () => {
  const normal = generateSynthetic24hDataset('NORMAL_CIRCADIAN');
  const flat = generateSynthetic24hDataset('FLATTENED_STRESS');
  const inverted = generateSynthetic24hDataset('INVERTED_SHIFT');
  assert.equal(normal.length, 24);

  const cosNorm = fitMultiHarmonicCosinor(normal);
  const cosFlat = fitMultiHarmonicCosinor(flat);
  const cosInv = fitMultiHarmonicCosinor(inverted);

  assert.equal(cosNorm.ready, true);
  assert.equal(cosNorm.circadianStatus, 'ROBUST_RHYTHM');
  assert.ok(cosNorm.amplitude24h > cosFlat.amplitude24h * 2);
  assert.equal(cosFlat.circadianStatus, 'FLATTENED');
  assert.equal(cosInv.circadianStatus, 'PHASE_INVERTED');

  const cusumNorm = computeMathiasCusum(normal);
  const cusumFlat = computeMathiasCusum(flat);
  assert.equal(cusumNorm.ready, true);
  assert.ok(cusumNorm.range > cusumFlat.range);

  const csa = buildCsaWaterfall(normal);
  assert.equal(csa.length, 24);
  assert.ok(csa.some(s => s.morningSurgeWindow));

  const cwt = computeMorletCwtVlf(normal);
  assert.equal(cwt.ready, true);
  assert.ok(cwt.powerMatrix.length > 0);
});

test('Track 4A/4B: CGSA separates harmonic oscillation from 1/f floor & Cardiopulmonary n:1 locking', () => {
  const harmonicRr = synthDualOscRr(160, 0, 65, 0);
  const cgsa = computeCgsa(harmonicRr);
  assert.equal(cgsa.ready, true);
  assert.ok(cgsa.harmonicPowerPct > 25, `Pure periodic sine should show clear harmonic component, got ${cgsa.harmonicPowerPct}%`);

  // 60 BPM (1000 ms) with 12 breaths/min (0.2 Hz) => 5:1 integer locking
  const lockedRr = Array.from({ length: 90 }, (_, i) => 1000 + 40 * Math.sin((2 * Math.PI * i) / 5));
  const cpc = computeCardioPulmonaryCoupling(lockedRr, 12, { speechActive: false });
  assert.equal(cpc.ready, true);
  assert.equal(cpc.integerN, 5);
  assert.ok(cpc.dornhorstLagBeats >= 2 && cpc.dornhorstLagBeats <= 3.5);
});

test('Track 5: Sacha HR-Corrected HRV and Porges-Bohrer Moving-Polynomial RSA', () => {
  const hrc = computeHrCorrectedHrv(38, 52, 620); // Higher HR (mean RR 620 ms < 1000 ms)
  assert.equal(hrc.ready, true);
  assert.ok(hrc.rmssdPerIbiPct > 0);
  assert.ok(hrc.correctedRmssd > hrc.rawRmssdMs, 'At shorter IBI (<1000ms), Sacha correction scales RMSSD upward');

  // Add a strong slow linear drift to verify Porges-Bohrer strips slow trend variance
  const driftedRr = synthDualOscRr(120, 15, 45, 0).map((v, i) => v + i * 1.4);
  const pb = computePorgesBohrerRsa(driftedRr);
  assert.equal(pb.ready, true);
  assert.ok(pb.pbRsaLnMs2 > 0);
  assert.ok(pb.driftRemovedPct > 20, `Expected PB filter to strip slow drift, got ${pb.driftRemovedPct}%`);
});

test('Track 6: Cardiac-Cycle Surrogate-Heartbeat Permutation Test differentiates real vs null phase effects', () => {
  const realPhaseTrials = [
    ...Array.from({ length: 12 }, () => ({ cardiacPhase: 'SYSTOLE' as const, metricDelta: -3.2, artifactClean: true })),
    ...Array.from({ length: 12 }, () => ({ cardiacPhase: 'DIASTOLE' as const, metricDelta: 1.4, artifactClean: true }))
  ];
  const resReal = runCardiacPhaseSurrogateTest(realPhaseTrials, 400, 42);
  assert.equal(resReal.passedNullControl, true);
  assert.ok(resReal.surrogatePValue < 0.01);

  const nullTrials = Array.from({ length: 24 }, (_, i) => ({
    cardiacPhase: (i % 2 === 0 ? 'SYSTOLE' : 'DIASTOLE') as 'SYSTOLE' | 'DIASTOLE',
    metricDelta: 0.2 * Math.sin(i),
    artifactClean: true
  }));
  const resNull = runCardiacPhaseSurrogateTest(nullTrials, 400, 42);
  assert.equal(resNull.passedNullControl, false);
});

test('Track 7: Pagani End-Diastolic Foot precedes Systolic Peak & Baselli Closed-Loop 1-Beat Lag', () => {
  // Synthetic optical PPG pulse: baseline 0.1 -> smooth steep upstroke -> peak at 220 ms -> slow runoff
  const ts: number[] = [];
  const ppg: number[] = [];
  for (let ms = 0; ms <= 600; ms += 10) {
    ts.push(ms);
    let y = 0.1;
    if (ms >= 80 && ms <= 220) {
      const u = (ms - 80) / 140;
      y = 0.1 + 0.9 * Math.sin((u * Math.PI) / 2) ** 2;
    } else if (ms > 220) {
      y = 0.1 + 0.9 * Math.exp(-(ms - 220) / 180);
    }
    ppg.push(y);
  }
  const foot = detectPpgEndDiastolicFoot(ppg, ts);
  assert.equal(foot.valid, true);
  assert.ok(foot.footTimeMs < foot.peakTimeMs, 'End-diastolic foot must precede systolic peak');
  assert.ok(foot.footToPeakMs >= 60 && foot.footToPeakMs <= 160, `Expected ~100ms foot-to-peak lead, got ${foot.footToPeakMs}`);

  const rr = synthDualOscRr(64, 40, 30, 0);
  const ptt = rr.map((r, i) => 180 - 0.15 * (rr[Math.max(0, i - 1)] - 850));
  const baselli = computeBaselliClosedLoop(rr, ptt, [{ re: 0.72, im: 0.5, radius: 0.88, freqHz: 0.1, deltaRadius: 0, band: 'LF' }], 12, foot.footToPeakMs);
  assert.equal(baselli.ready, true);
  assert.equal(baselli.poles[0].poleClass, 'dl');
  assert.equal(baselli.hst1Regime, 'FRANK_STARLING');
});

test('Track 9: Berger QTVI and Maestri Non-Redundant Nonlinear Suite (IMAI2, 1VP, Shuffled-Surrogate Hurst)', () => {
  const rr = synthDualOscRr(140, 45, 35, 1);
  // Stable physiological QT (low QTv relative to RRv) => negative QTVI (NORMAL)
  const qtNormal = rr.map(r => 390 + (r - 850) * 0.04);
  const qtviNorm = computeQtvi(qtNormal, rr);
  assert.equal(qtviNorm.ready, true);
  assert.ok(qtviNorm.qtvi < -0.4, `Expected healthy negative QTVI, got ${qtviNorm.qtvi}`);
  assert.equal(qtviNorm.riskBand, 'NORMAL');

  // Labile QT swings on flat RR => elevated positive QTVI (requires >= 60 beats clinical floor)
  const flatRr = Array.from({ length: 64 }, (_, i) => 800 + (i % 2 === 0 ? 3 : -3));
  const labileQt = Array.from({ length: 64 }, (_, i) => 410 + (i % 2 === 0 ? 28 : -28));
  const qtviLabile = computeQtvi(labileQt, flatRr);
  assert.equal(qtviLabile.ready, true);
  assert.equal(qtviLabile.riskBand, 'ELEVATED');

  // Maestri non-redundant suite on structured oscillatory RR should pass shuffled-surrogate Hurst check
  const maestri = computeMaestriNonlinear(rr);
  assert.equal(maestri.ready, true);
  assert.ok(maestri.imai2 >= 0 && maestri.imai2 <= 1);
  assert.ok(maestri.symbolic1VP >= 0 && maestri.symbolic1VP <= 100);
  assert.ok(maestri.zipfTauMax >= 1);
  assert.equal(maestri.surrogateValidated, true, `Expected structured RR to pass shuffled-surrogate Hurst test (z=${maestri.hurstSurrogateZ})`);
});

test('a check-in leaves out what is not measured yet instead of saving zero', () => {
  const metrics = { ...INITIAL_DIAGNOSTICS, meanHr: 61.24, rmssd: 42.31 };
  const early = epochFromMetrics(metrics, 'NEUTRAL');
  assert.equal(early.meanHrBpm, 61.2);
  assert.equal(early.rmssdMs, 42.3);
  assert.deepEqual([early.dcMs, early.qtvi, early.saaRatio, early.fractalPct], [null, null, null, null]);
});
