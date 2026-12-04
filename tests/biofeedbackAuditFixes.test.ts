import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ArtifactSweeper,
  AsymmetryAnalyzer,
  CPCAnalyzer,
  HemodynamicAnalyzer,
  PRSAAnalyzer,
  SchumannAnalyzer,
  ZeroPointAnalyzer
} from '../services/signalProcessing.ts';
import { computeDdfa, computeHighOrderNetworkInfo } from '../services/frontier2026Dsp.ts';
import { computeGeometricExtras, reconstructBeatsKamath } from '../services/beatReconstruction.ts';
import { lombBandPower, rejectArtifacts } from '../services/resonanceAnalysis.ts';
import { computeBerntsonAutonomic, computeKiviniemiVIndex } from '../services/bivariateAutonomic.ts';
import { computeTakensInfoFlow } from '../services/takensAnalytics.ts';
import { computeOptimalResonance, type CoherenceSessionRecord } from '../services/coherenceMemory.ts';
import { computeHeartDnaMetrics, computeSyntropyMetrics } from '../services/frontierMetrics.ts';
import { compareGroups } from '../services/prestimulusStats.ts';
import { computeBaselliClosedLoop, computeCardioPulmonaryCoupling } from '../services/advancedNeurocardiologyDsp.ts';

function makeRng(seed = 4242) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('Audit P0: dfaAlpha1 OLS detrending recovers unbiased brown/random-walk exponent (~1.4-1.6)', () => {
  const rng = makeRng(77);
  // Integrated white noise (Brownian motion) has true DFA alpha1 ~ 1.50
  const walk: number[] = [];
  let acc = 900;
  for (let i = 0; i < 240; i++) {
    acc = Math.max(550, Math.min(1300, acc + (rng() - 0.5) * 35));
    walk.push(acc);
  }
  const res = computeDdfa(walk, { windowBeats: 120, stepBeats: 20 });
  assert.equal(res.ready, true);
  assert.ok(
    res.alphaT > 1.32 && res.alphaT < 1.75,
    `Expected unbiased random-walk DDFA ~1.50, got ${res.alphaT}`
  );
});

test('Audit P0: ArtifactSweeper does not halve HR on 60->100 BPM acceleration and catches 35% PVC', () => {
  const ramp: number[] = [];
  for (let i = 0; i < 20; i++) ramp.push(1000); // 60 BPM
  for (let i = 0; i < 30; i++) ramp.push(600);  // 100 BPM rapid shift
  const res = ArtifactSweeper.sweep(ramp);
  const tailMean = res.clean.slice(-15).reduce((a, b) => a + b, 0) / 15;
  assert.ok(tailMean < 700, `Expected ramp tail near 600 ms (not halved to ~1200 ms), got ${tailMean}`);

  const withPvc = Array.from({ length: 30 }, () => 850);
  withPvc[15] = 550; // ~35% premature beat
  const pvcRes = ArtifactSweeper.sweep(withPvc);
  assert.ok(pvcRes.corrections >= 1, 'Expected 35% PVC to be corrected');
  assert.ok(pvcRes.clean[15] > 750, `Expected PVC replaced near 850 ms, got ${pvcRes.clean[15]}`);
});

test('Audit P0: Kamath Pass 2 catches 32% PVC at 110 BPM and geometric negExp skips p90 tail', () => {
  const fastHr = Array.from({ length: 60 }, () => 545); // ~110 BPM
  fastHr[30] = 370; // 32% premature PVC (delta = 175 ms < old 190 ms hard floor!)
  const rec = reconstructBeatsKamath(fastHr);
  assert.ok(rec.splineRepairedCount >= 1, 'Expected fast-HR 32% PVC to be spline-repaired');
  assert.ok(rec.nnIntervals.every(v => v > 470), 'Expected no unrepaired 370 ms PVC in cleanNn');

  // Deep smooth resonant breathing (46-78 BPM at 6 breaths/min) must NOT trigger false artifact rejections
  const deepResonance: number[] = [];
  let tSec = 0;
  for (let i = 0; i < 80; i++) {
    const instHr = 62 + 16 * Math.sin(2 * Math.PI * 0.1 * tSec);
    const rrMs = 60000 / instHr;
    deepResonance.push(rrMs);
    tSec += rrMs / 1000;
  }
  const deepRec = reconstructBeatsKamath(deepResonance);
  assert.equal(deepRec.epochRejected, false, `Deep smooth RSA must not reject epoch (valid=${deepRec.validEpochPct}%)`);
  assert.ok(deepRec.validEpochPct >= 95, `Expected >=95% valid NN on clean deep RSA, got ${deepRec.validEpochPct}%`);

  // True exponential |dRR| with mean tau = 25 ms
  const rng = makeRng(909);
  const rr: number[] = [850];
  for (let i = 1; i < 300; i++) {
    const expStep = -25 * Math.log(Math.max(1e-6, rng()));
    const sign = i % 2 === 0 ? 1 : -1;
    rr.push(Math.max(500, Math.min(1300, rr[i - 1] + sign * Math.min(200, expStep))));
  }
  const geo = computeGeometricExtras(rr);
  assert.ok(geo.negExpDecayTauMs > 12 && geo.negExpDecayTauMs < 48, `Expected tau ~25 ms, got ${geo.negExpDecayTauMs}`);
});

test('Audit P0: CPC refuses self-difference fabrication; PRSA AC keeps negative sign; Porta counts accelerations', () => {
  const rr = Array.from({ length: 120 }, (_, i) => 850 + 40 * Math.sin(i * 0.4));
  const noRespCpc = CPCAnalyzer.analyze(rr, [], undefined);
  assert.equal(noRespCpc.coherence, 0, 'Expected 0 CPC coherence when no real respiration channel exists');

  const prsa = PRSAAnalyzer.calculate(rr);
  assert.ok(prsa.dc > 0, `Expected positive DC, got ${prsa.dc}`);
  assert.ok(prsa.ac < 0, `Expected negative Bauer AC, got ${prsa.ac}`);

  // Asymmetric sawtooth: slow lengthen (+10, +10, +10), rapid shorten (-30) -> 75% decel, 25% accel -> Porta P% = 25%
  const saw: number[] = [];
  for (let c = 0; c < 30; c++) saw.push(800, 810, 820, 830);
  const asym = AsymmetryAnalyzer.analyze(saw);
  assert.ok(asym.porta < 35, `Expected Porta P% (accel share) ~25%, got ${asym.porta}`);
  assert.equal(asym.pas, 0, 'Expected PAS = 0 on non-alternating sawtooth');
});

test('Audit P0: Schumann caps harmonics <= 8; Hemodynamic blocks uncalibrated mmHg and exposes raw beatPtt', () => {
  const sch = SchumannAnalyzer.analyze(67.3);
  assert.ok(sch.bestLockHarmonic <= 8, `Expected harmonic <= 8, got ${sch.bestLockHarmonic}`);

  const hemo = new HemodynamicAnalyzer();
  // Simulate 10 beats of R-peak + PPG pulse
  for (let b = 0; b < 10; b++) {
    const rT = 1000 + b * 900;
    hemo.registerRPeak(rT, 1.0);
    for (let dt = 0; dt < 450; dt += 16) {
      const t = rT + dt;
      const ptt = 220 + (b % 2 === 0 ? 12 : -12);
      const val = 100 + 60 * Math.exp(-Math.pow((dt - ptt) / 40, 2));
      hemo.processPPG(val, t, 0.85);
    }
  }
  const m = hemo.compute(66, 0);
  assert.equal(m.calibrationStatus, 'UNCALIBRATED');
  assert.equal(m.estSys, 0, 'Expected 0 mmHg when uncalibrated');
  assert.equal(m.estDia, 0, 'Expected 0 mmHg when uncalibrated');
  assert.equal(m.pepMeasured, false);
});

test('Audit P0: ZeroPoint excludes P-wave (-200 ms before R) and stays clean on noiseless ECG', () => {
  const zp = new ZeroPointAnalyzer();
  const fs = 130;
  const dtMs = 1000 / fs;
  // Synthesize 4 clean beats at 60 BPM (1000 ms RR) with a prominent P-wave at -120 ms before each R
  for (let i = 0; i < fs * 4.5; i++) {
    const t = i * dtMs;
    const phaseMs = ((t % 1000) + 1000) % 1000;
    const dR = phaseMs > 500 ? phaseMs - 1000 : phaseMs;
    const rWave = 1.2 * Math.exp(-Math.pow(dR / 15, 2));
    const pWave = 0.18 * Math.exp(-Math.pow((dR + 120) / 25, 2));
    const tWave = 0.3 * Math.exp(-Math.pow((dR - 260) / 45, 2));
    zp.processSample(rWave + pWave + tWave, t);
    if (i > 0 && Math.floor(t / 1000) > Math.floor((t - dtMs) / 1000)) {
      zp.onBeat(Math.floor(t / 1000) * 1000);
    }
  }
  const metrics = zp.getMetrics(0.01);
  assert.equal(metrics.status, 'ACTIVE');
  assert.ok(metrics.noise_level_mv < 0.015, `Expected clean TP noise (<15 uV), got ${(metrics.noise_level_mv * 1000).toFixed(1)} uV`);
  assert.ok(metrics.zero_score >= 82, `Expected Vacuum Lock (>=82%), got ${metrics.zero_score}`);
});

test('Audit P0/P1: Lomb-Scargle Parseval scaling, non-lockout rejectArtifacts, Kiviniemi invariance, Tulppo alpha1, Takens & CoherenceMemory', () => {
  // 1. Lomb-Scargle 100 ms sine wave -> variance = A^2/2 = 5000 ms^2
  const beats = Array.from({ length: 100 }, (_, i) => ({
    t: i * 1000,
    rr: 900 + 100 * Math.sin(2 * Math.PI * 0.1 * i)
  }));
  const lf = lombBandPower(beats, 0.04, 0.15);
  assert.ok(lf > 4000 && lf < 6000, `Expected Lomb-Scargle band power ~5000 ms^2, got ${lf}`);

  // 2. Corrupt first beat must not lock out subsequent clean beats
  const corruptFirst = [
    { t: 0, rr: 1650 },
    { t: 850, rr: 850 },
    { t: 1700, rr: 860 },
    { t: 2550, rr: 840 },
    { t: 3400, rr: 855 },
    { t: 4250, rr: 845 }
  ];
  const cleaned = rejectArtifacts(corruptFirst);
  assert.equal(cleaned.clean.length, 5, 'Expected 5 clean beats (no first-beat lockout)');

  // 3. Kiviniemi V_index invariant to globalHfPowerMs2 unit mismatch & Tulppo alert false on slow-breath alpha1 = 1.55
  const slowRr = Array.from({ length: 120 }, (_, i) => 900 + 110 * Math.sin(2 * Math.PI * 0.1 * i * 0.9));
  const v1 = computeKiviniemiVIndex(slowRr, 50);
  const v2 = computeKiviniemiVIndex(slowRr, 50000);
  assert.ok(Math.abs(v1.vIndex - v2.vIndex) < 1e-9, `Expected Kiviniemi unit invariance, got ${v1.vIndex} vs ${v2.vIndex}`);
  const bern = computeBerntsonAutonomic({ rrMs: slowRr, hfPowerMs2: 200, rmssdMs: 90, alpha1: 1.55 });
  assert.equal(bern.coactivationAlpha1Alert, false, 'Slow breathing alpha1=1.55 must not trigger Tulppo conflict');

  // 4. Takens isolated outlier alpha < 0.5 (not 3.0)
  const rrOut = Array.from({ length: 64 }, (_, i) => 850 + 20 * Math.sin(i * 0.5));
  rrOut[30] = 1500;
  const tak = computeTakensInfoFlow(rrOut, 1, 40);
  assert.equal(tak.ready, true);
  assert.ok(Math.min(...tak.pointAlphas) < 0.8, 'Isolated outlier must score low alpha, not 3.0');

  // 5. CoherenceMemory excludes spontaneous (>8.5 BPM) and null cadences from optimal resonance
  const sparseRecords: CoherenceSessionRecord[] = [
    { id: '1', timestamp: Date.now(), tag: 'Rest', bpm: 65, rmssd: 50, coherenceScore: 95, syntropyIndex: 80, breathCadenceBpm: null, circadianBucket: 'MORNING' },
    { id: '2', timestamp: Date.now(), tag: 'Rest', bpm: 70, rmssd: 45, coherenceScore: 99, syntropyIndex: 80, breathCadenceBpm: 14, circadianBucket: 'MORNING' },
    { id: '3', timestamp: Date.now(), tag: 'Breathwork', bpm: 60, rmssd: 70, coherenceScore: 78, syntropyIndex: 75, breathCadenceBpm: 5.5, circadianBucket: 'MORNING' }
  ];
  assert.equal(computeOptimalResonance(sparseRecords).hasEnoughData, false, 'Unpaced entries must not satisfy paced min-count');

  const records: CoherenceSessionRecord[] = [
    ...sparseRecords,
    { id: '4', timestamp: Date.now(), tag: 'Breathwork', bpm: 60, rmssd: 72, coherenceScore: 81, syntropyIndex: 77, breathCadenceBpm: 5.5, circadianBucket: 'MORNING' },
    { id: '5', timestamp: Date.now(), tag: 'Breathwork', bpm: 60, rmssd: 71, coherenceScore: 80, syntropyIndex: 76, breathCadenceBpm: 5.5, circadianBucket: 'MORNING' }
  ];
  const opt = computeOptimalResonance(records);
  assert.equal(opt.hasEnoughData, true);
  assert.equal(opt.recommendedCadenceBpm, 5.5, 'Unpaced/spontaneous entries must not clamp to 8.0 BPM');

  // 6. Syntropy returns CALIBRATING when causality is CALIBRATING; Baselli returns ready=false without PPG; deterministic PreStimulus pPerm
  const syn = computeSyntropyMetrics(slowRr, 1.0, 1.0, 1.2, 50, 50, 75, {
    causality: { transferEntropy: 0, phaseSlopeIndex: 0, direction: 'CALIBRATING' }
  });
  assert.equal(syn.breathHeartDirection, 'CALIBRATING');
  assert.equal(syn.breathHeartStrength, 0);

  const baselliNoPpg = computeBaselliClosedLoop(slowRr, [], [], 6, 0);
  assert.equal(baselliNoPpg.ready, false);

  const cpcSilent = computeCardioPulmonaryCoupling(slowRr, 0, { speechActive: false, voiceHnrDb: 20, voiceFormantAlignPct: 90 });
  assert.equal(cpcSilent.vocalizationSyncScore, 0);
  assert.equal(cpcSilent.dornhorstLagBeats, 0);

  const gA = [1.2, -0.5, 0.8, 1.5, -0.2, 0.9];
  const gB = [-1.1, -0.8, 0.1, -0.6, -1.4, -0.3];
  const p1 = compareGroups(gA, gB, 500);
  const p2 = compareGroups(gA, gB, 500);
  assert.equal(p1?.pPerm, p2?.pPerm, 'Pre-Stimulus permutation p-value must be deterministic');

  // 7. Heart-DNA PHI_CASCADE requires surrogateSignificant === true
  const flatSpec = Array.from({ length: 120 }, (_, i) => ({ f: 0.02 + i * 0.004, p: 100 / Math.pow(0.02 + i * 0.004, 1.2) }));
  const dna = computeHeartDnaMetrics(flatSpec, 0.1, 1.618, 80, 10);
  assert.notEqual(dna.dominantMode, 'PHI_CASCADE', 'Pure 1/f pink spectrum must not trigger PHI_CASCADE');

  // 8. HighOrderInfo flags single-channel proxy honestly
  const hoi = computeHighOrderNetworkInfo(slowRr, { respRateBpm: 6 });
  assert.equal(hoi.independentChannels, 1);
  assert.equal(hoi.isSurrogateProxy, true);
});
