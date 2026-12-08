import test from 'node:test';
import assert from 'node:assert/strict';
import { PolarClockSync } from '../services/polarPmd.ts';
import { sanitizeHeartRate } from '../services/dataSanitizer.ts';
import { buildSanitizerReport, reconstructBeatsKamath } from '../services/beatReconstruction.ts';
import {
  AsymmetryAnalyzer,
  ComplexityAnalyzer,
  KinematicAnalyzer,
  PRSAAnalyzer,
  SpectralAnalyzer
} from '../services/signalProcessing.ts';
import {
  computeHrCorrectedHrv,
  computeKamathGatedHrf,
  computeShortTermPrsa
} from '../services/advancedNeurocardiologyDsp.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { TwaAnalyzer } from '../services/twaAnalyzer.ts';
import { SeismicAnalyzer } from '../services/seismicDsp.ts';
import { analyzeBentovStandingWave, type AccSamplePoint } from '../services/bentovDsp.ts';
import {
  computeDistributionEntropy,
  computeHighOrderNetworkInfo,
  evaluateCGraspGuardrails
} from '../services/frontier2026Dsp.ts';
import { computeMultiscaleFuzzyEntropy } from '../services/criticalityCimva.ts';
import { calculateRCMSE, cleanRrSegmentsForEntropy } from '../services/complexity.ts';
import { buildPacedRespReference } from '../services/nonStationaryDsp.ts';
import { analyzeStep } from '../services/resonanceAnalysis.ts';
import { computeCompensatedWhiteheadSchedule } from '../services/interoception_labDsp.ts';
import { classifyCardiacPhase } from '../services/time_dilationDsp.ts';

function synthEcgWaveform(
  durationSec: number,
  fsHz: number,
  rrMs: number,
  sWaveScale = 0,
  addHostJitter = false,
  alternansUv = 0
): { t: number; v: number; hwT?: number }[] {
  const n = Math.floor(durationSec * fsHz);
  const dtMs = 1000 / fsHz;
  const baseHost = 1_735_000_000_000;
  const baseHw = 50_000;
  const samples: { t: number; v: number; hwT?: number }[] = new Array(n);

  let s = 13579 >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296 - 0.5;
  };

  for (let i = 0; i < n; i++) {
    const hwT = baseHw + i * dtMs;
    const rel = hwT - baseHw;
    const beatIdx = Math.floor(rel / rrMs);
    const phaseMs = rel - beatIdx * rrMs - 240;

    // P wave (-140 ms), R wave (0 ms), optional deeper S wave (+22 ms), T wave (+240 ms)
    const pWave = 0.12 * Math.exp(-Math.pow((phaseMs + 140) / 18, 2));
    const rWave = 1.05 * Math.exp(-Math.pow(phaseMs / 7.5, 2));
    const sWave = sWaveScale !== 0 ? -sWaveScale * Math.exp(-Math.pow((phaseMs - 22) / 9.0, 2)) : 0;
    const altPolarity = beatIdx % 2 === 0 ? 1 : -1;
    const tAmp = 0.28 + (alternansUv > 0 ? altPolarity * (alternansUv / 1000) * 0.5 : 0);
    const tWave = tAmp * Math.exp(-Math.pow((phaseMs - 235) / 36, 2));

    const jitterMs = addHostJitter ? nextRand() * 90 : 0;
    samples[i] = {
      t: baseHost + rel + jitterMs,
      v: pWave + rWave + sWave + tWave,
      hwT
    };
  }
  return samples;
}

test('PolarClockSync snaps downward immediately on early high latency, slews upward <= 60 ppm, and survives >5s tab stall', () => {
  const clock = new PolarClockSync();
  const baseHwNs = 1_000_000_000_000n;
  const baseHost = 1_735_000_000_000;

  // First packet delayed +180 ms in host arrival -> initially sets elevated offset
  const p1 = clock.align(baseHwNs, baseHost + 180);
  assert.ok(p1 !== null);
  const offset1 = p1!.hostEndMs - p1!.hwEndMs;

  // Second packet arrives briskly on-time (+15 ms) -> must snap downward immediately toward lower latency
  const hw2 = baseHwNs + 560_000_000n;
  const p2 = clock.align(hw2, baseHost + 560 + 15);
  assert.ok(p2 !== null);
  const offset2 = p2!.hostEndMs - p2!.hwEndMs;
  assert.ok(offset1 - offset2 > 140, `Expected immediate downward snap, offset1=${offset1}, offset2=${offset2}`);

  // Simulate > 6s host tab background freeze (hwNs keeps running smoothly on crystal)
  const hw3 = hw2 + 6_500_000_000n;
  const p3 = clock.align(hw3, baseHost + 560 + 6500 + 80);
  assert.ok(p3 !== null);
  // Crystal origin MUST NOT reset: hwEndMs should still track continuous ~7060 ms elapsed
  assert.ok(p3!.hwEndMs > 6900 && p3!.hwEndMs < 7200, `Expected preserved hwEndMs ~7060, got ${p3!.hwEndMs}`);
  // Upward slew over ~6.5s at <= 60 ppm should move hostEndMs - hwEndMs by at most ~1 ms
  const offset3 = p3!.hostEndMs - p3!.hwEndMs;
  assert.ok(
    offset3 - offset2 >= 0 && offset3 - offset2 < 2.0,
    `Expected <= 60 ppm upward slew (<2 ms over 6.5s), delta=${offset3 - offset2}`
  );
});

test('sanitizeHeartRate accepts extreme resting athlete bradycardia >= 24 BPM and rejects < 24 BPM', () => {
  const makeBleHrPacket = (bpm: number, rrMs: number) => {
    const buf = new ArrayBuffer(4);
    const dv = new DataView(buf);
    dv.setUint8(0, 0x10); // 8-bit HR + RR present
    dv.setUint8(1, bpm);
    dv.setUint16(2, Math.round((rrMs * 1024) / 1000), true);
    return dv;
  };

  const validLow = sanitizeHeartRate(makeBleHrPacket(26, 2300), 10000);
  assert.ok(validLow !== null);
  assert.equal(validLow!.bpm, 26);

  const invalidTooLow = sanitizeHeartRate(makeBleHrPacket(21, 2850), 10000);
  assert.equal(invalidTooLow, null);
});

test('Kamath reconstruction preserves smooth deep-resonance RSA slopes, PCHIP-repairs gaps, and uses <=300 trailing beats for epochPct', () => {
  // Smooth 5.5 BPM RSA sine spanning 680 ms -> 1080 ms (~28-30% beat step at low baseline)
  const rsaSeries: number[] = [];
  let t = 0;
  for (let i = 0; i < 380; i++) {
    // First 60 beats noisy garbage, remaining 320 beats smooth deep RSA + 2 ectopic spikes in middle
    if (i < 55) {
      rsaSeries.push(i % 2 === 0 ? 450 : 1450);
    } else {
      const rr = 880 + 210 * Math.sin(2 * Math.PI * (5.5 / 60) * t);
      rsaSeries.push(i === 200 || i === 201 ? 1520 : rr);
      t += rr / 1000;
    }
  }

  const { report } = buildSanitizerReport(rsaSeries);
  assert.equal(report.epochRejected, false, `Trailing 300 clean beats should clear early noise, validEpochPct=${report.validEpochPct}`);
  assert.ok(report.validEpochPct >= 95, `Expected trailing 300-beat validEpochPct >= 95, got ${report.validEpochPct}`);

  const kamath = reconstructBeatsKamath(rsaSeries.slice(-120));
  assert.ok(kamath.nnIntervals.length >= 116);
  // Ectopic spike at i=200 (index ~15 of last 120? no, 380-120=260 -> use slice(150, 260))
  const aroundSpike = reconstructBeatsKamath(rsaSeries.slice(150, 260));
  assert.ok(aroundSpike.splineRepairedCount >= 1, 'Expected PCHIP repair across ectopic spike');
});

test('Tarvainen smoothness-priors removes VLF drift without crushing 0.10 Hz LF resonance & DFA runs bidirectionally', () => {
  const fs = 4;
  const n = 240; // 60s @ 4 Hz
  const sig: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    // Strong 0.008 Hz slow VLF trend + clean 0.10 Hz (20 ms amp) + 0.25 Hz (8 ms amp)
    sig[i] =
      900 +
      110 * Math.sin(2 * Math.PI * 0.008 * t + 0.4) +
      20 * Math.sin(2 * Math.PI * 0.10 * t) +
      8 * Math.sin(2 * Math.PI * 0.25 * t);
  }
  const { psd, freqs } = SpectralAnalyzer.generatePSD(sig, fs);
  const metrics = SpectralAnalyzer.analyze(psd, freqs);
  // Smoothness priors removes the 0.008 Hz drift -> LF power at 0.10 Hz matches pure 20 ms sine (~200 ms^2)
  assert.ok(metrics.lfPower > 140 && metrics.lfPower < 260, `Expected preserved 0.10 Hz LF ~200 ms^2, got ${metrics.lfPower}`);
  assert.ok(metrics.dominantFreq >= 0.085 && metrics.dominantFreq <= 0.115, `Expected dominant 0.10 Hz peak, got ${metrics.dominantFreq}`);

  // Bidirectional DFA check
  const dfa = ComplexityAnalyzer.computeDFA(sig, 'alpha1');
  assert.ok(Number.isFinite(dfa.alpha) && dfa.alpha > 0.5 && dfa.alpha <= 2.5);
});

test('Polar H10 1.05 ms quantization deadband suppresses false PAS & PRSA anchors while Monfredi HR-corrected RMSSD normalizes to 60 BPM', () => {
  // Smooth sinusoid quantized by ~1 ms quantization noise
  const quantizedSine = Array.from({ length: 120 }, (_, i) => {
    const base = 850 + 55 * Math.sin(i * 0.45);
    const quantJitter = i % 2 === 0 ? 0.48 : -0.48; // 0.96 ms step below 1.05 ms deadband
    return Math.round((base + quantJitter) * 100) / 100;
  });

  const asym = AsymmetryAnalyzer.analyze(quantizedSine);
  assert.ok(asym.pas < 15, `Expected low PAS on smooth series, got ${asym.pas}`);

  const hrfPlateau = Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 850.0 : 850.95));
  const hrfRes = computeKamathGatedHrf(hrfPlateau, 45, 500);
  assert.equal(hrfRes.ready, false, 'Sub-deadband (<1.05 ms) staircase must not fabricate HRF');

  const prsaPlateau = computeShortTermPrsa(hrfPlateau);
  assert.equal(prsaPlateau.ready, false, 'Sub-deadband (<1.05 ms) staircase must not trigger PRSA anchors');
  assert.equal(PRSAAnalyzer.calculate(hrfPlateau).dc, 0);

  // Monfredi exponential HR correction at high HR (500 ms) vs 60 BPM (1000 ms)
  const monfredi = computeHrCorrectedHrv(25, 40, 500);
  assert.equal(monfredi.ready, true);
  // exp(-(-0.17) * (1000 - 500) / 100)? Monfredi normalized to meanRR=1000ms boosts fast-HR RMSSD
  assert.ok(monfredi.correctedRmssd > 25, `Expected Monfredi cRMSSD > 25 at meanRR=500ms, got ${monfredi.correctedRmssd}`);
});

test('3D ACC PCA recovers 6.0 BPM respiration supine & upright; supine Bentov recovers 7.1 Hz Y wave; Seismic prefers +a_DV AO', () => {
  // 1. KinematicAnalyzer upright (Y=1G, X/Z respiratory) vs supine (Z=1G, Y respiratory)
  for (const orientation of ['upright', 'supine'] as const) {
    const kin = new KinematicAnalyzer();
    const fs = 50;
    for (let i = 0; i < fs * 40; i++) {
      const tMs = 1_735_000_000_000 + i * (1000 / fs);
      const breath = 0.03 * Math.sin(2 * Math.PI * 0.1 * (i / fs)); // 6.0 BPM
      if (orientation === 'upright') {
        kin.pushSample(tMs, breath * 0.4, 1.0, breath);
      } else {
        kin.pushSample(tMs, 0.002, breath, 1.0 + breath * 0.2);
      }
    }
    kin.computeSpectralMetrics();
    assert.ok(
      Math.abs(kin.mechRespRate - 6.0) < 0.8,
      `Expected ~6.0 BPM ${orientation} mechRespRate, got ${kin.mechRespRate}`
    );
  }

  // 2. Supine Bentov standing wave along cranial-caudal Y with static gravity on Z
  const accSupine: AccSamplePoint[] = [];
  const fsBentov = 200;
  for (let i = 0; i < fsBentov * 4; i++) {
    const tMs = 1_735_000_000_000 + (i * 1000) / fsBentov;
    const tSec = i / fsBentov;
    accSupine.push({
      t: tMs,
      x: 0.0001 * Math.sin(2 * Math.PI * 2.1 * tSec),
      y: 0.0025 * Math.sin(2 * Math.PI * 7.1 * tSec), // 2.5 mG pure Y cranial-caudal
      z: 1.0
    });
  }
  const bentov = analyzeBentovStandingWave(accSupine, 4.0);
  assert.equal(bentov.hasData, true);
  assert.equal(bentov.gravityAlignedAxis, 'Z');
  assert.ok(Math.abs(bentov.peakFreqHz - 7.1) <= 0.15, `Expected supine 7.1 Hz peak, got ${bentov.peakFreqHz}`);
  assert.ok(bentov.bandAmplitudeMg >= 1.2, `Expected captured supine Y-axis mG >= 1.2, got ${bentov.bandAmplitudeMg}`);
  assert.ok(bentov.restPointsPerSec > 10 && bentov.restPointsPerSec < 18, `Expected ~14.2/s turning points, got ${bentov.restPointsPerSec}`);

  // 3. SeismicAnalyzer: prefers outward +a_DV AO peak over a -1.2x earlier IM trough
  const seismic = new SeismicAnalyzer();
  const fsScg = 200;
  const rPeaks: number[] = [];
  const scgSamples: { t: number; x: number; y: number; z: number }[] = [];
  const start = 1_735_000_000_000;
  const rrMs = 900;
  const pepMs = 110;
  for (let r = start + 600; r < start + 10_000 - 700; r += rrMs) rPeaks.push(r);
  for (let i = 0; i < fsScg * 10; i++) {
    const tMs = start + i * 5;
    let z = 1.0;
    for (const r of rPeaks) {
      const aoT = r + pepMs;
      const imT = aoT - 20; // Deeper negative IM 20ms earlier
      const dIm = tMs - imT;
      const dAo = tMs - aoT;
      if (Math.abs(dIm) < 18) z += -0.036 * Math.exp(-(dIm * dIm) / (2 * 4.5 * 4.5));
      if (Math.abs(dAo) < 18) z += 0.030 * Math.exp(-(dAo * dAo) / (2 * 4.5 * 4.5));
    }
    scgSamples.push({ t: tMs, x: 0, y: 0, z });
  }
  seismic.ingest(scgSamples);
  seismic.updateSpectrogram(1);
  const snap = seismic.updateEnsemble('ECG_GATED', rPeaks);
  assert.equal(snap.ecgGatedReady, true);
  assert.ok(
    snap.pepMs !== null && Math.abs(snap.pepMs - pepMs) <= 8,
    `Expected +a_DV AO selection ~${pepMs} ms (not IM trough ${pepMs - 20} ms), got ${snap.pepMs}`
  );
});

test('130 Hz EcgProcessor locks QRS polarity despite deep S-wave, uses hwT despite host jitter, computes Berger QTVI; TWA bridges packet drops', () => {
  // Synth 15s of 130 Hz ECG with +/-45ms host jitter, exact hwT, and deeper S-wave (-1.15 mV vs +1.05 mV R)
  const ecgSamples = synthEcgWaveform(20, 130, 850, 1.15, true, 0);
  const proc = new EcgProcessor(130);
  proc.ingest(ecgSamples.map(s => ({ i: s.t, v: s.v, hwT: s.hwT })));
  const analysis = proc.analyze();
  const rrs = proc.getRecentRrIntervals(16).map(r => r.rrMs);
  assert.ok(rrs.length >= 10, `Expected >= 10 R-peaks, got ${rrs.length}`);
  for (const r of rrs) {
    assert.ok(Math.abs(r - 850) < 25, `Expected hwT + polarity-locked RR ~850ms, got ${r}`);
  }
  assert.ok(analysis.hrBpm !== null && Math.abs(analysis.hrBpm - 60000 / 850) < 2);

  // TwaAnalyzer single-packet (560ms) dropout parity preservation
  const twa = new TwaAnalyzer();
  const twaSamples = synthEcgWaveform(55, 130, 833.3, 0, false, 40);
  for (let i = 0; i < twaSamples.length; i++) {
    // Drop ~560 ms packet (73 samples) around i = 3500
    if (i >= 3500 && i < 3573) continue;
    twa.processSample(twaSamples[i].v, twaSamples[i].hwT!);
  }
  const twaMetrics = twa.getMetrics(twaSamples[twaSamples.length - 1].hwT!);
  assert.equal(twaMetrics.status, 'TRACKING', `Expected TWA to retain parity tracking across single dropped packet, got ${twaMetrics.status}`);
  assert.ok(twaMetrics.validBeats >= 30, `Expected >=30 valid beats after single dropout, got ${twaMetrics.validBeats}`);
});

test('Nonlinear frontier upgrades: Winsorized DistEn, lagged bivariateRespMiNats, zero C-GRASP slow-breath penalty, gap-safe RCMSE', () => {
  // Winsorized DistEn + strict positive affine invariance
  const basePink = Array.from({ length: 120 }, (_, i) => 820 + 45 * Math.sin(i * 0.25) + 18 * Math.cos(i * 0.61));
  const baseDe = computeDistributionEntropy(basePink, 2, 64);
  const scaledDe = computeDistributionEntropy(basePink.map(v => v * 2.5 + 100), 2, 64);
  assert.ok(Math.abs(baseDe - scaledDe) < 1e-6, 'DistEn must remain affine-invariant after Winsorization');

  const withOneOutlier = [...basePink];
  withOneOutlier[60] = 2150;
  const outlierDe = computeDistributionEntropy(withOneOutlier, 2, 64);
  assert.ok(Math.abs(outlierDe - baseDe) < 0.12, `Expected Winsorized DistEn stability on single outlier: base=${baseDe}, outlier=${outlierDe}`);

  // 90-deg phase-lagged cardiorespiratory MI at 4 Hz ACC vs beat RR
  const nBeats = 90;
  const beatRr: number[] = [];
  let tSec = 0;
  for (let i = 0; i < nBeats; i++) {
    const rr = 850 + 60 * Math.sin(2 * Math.PI * 0.10 * tSec); // lagged 90 deg behind cos wave
    beatRr.push(rr);
    tSec += rr / 1000;
  }
  const acc4Hz: number[] = [];
  for (let k = 0; k < Math.floor(tSec * 4) + 8; k++) {
    acc4Hz.push(Math.cos(2 * Math.PI * 0.10 * (k / 4)));
  }
  const info = computeHighOrderNetworkInfo(beatRr, {
    accRespSeries: acc4Hz,
    accRespSampleRateHz: 4,
    requireIndependentChannels: true
  });
  assert.equal(info.bivariateRespReady, true);
  assert.ok(info.bivariateRespMiNats > 0.15, `Expected 90-deg lagged MI > 0.15 nats, got ${info.bivariateRespMiNats}`);

  // C-GRASP zero slow-breathing penalty (< 9 bpm)
  const slowGuard = evaluateCGraspGuardrails({
    rawRr: beatRr,
    cleanBeatCount: 140,
    rmssdMs: 55,
    respRateBpm: 5.5,
    personalBaselineRmssd: null,
    isOpticalPpgActive: false,
    prvDivergenceFlag: false,
    postureAngleDeg: 0,
    prevPostureAngleDeg: 0
  });
  assert.equal(slowGuard.rsaInLfContaminated, true);
  assert.equal(slowGuard.reliabilityScore, 100);

  // RC-FuzzyEn area6to20 requires >=4 valid scales
  const shortFuzzy = computeMultiscaleFuzzyEntropy(beatRr.slice(0, 60));
  assert.equal(shortFuzzy.area6to20, 0);

  // Gap-safe RCMSE breaks across rejected ectopic beat instead of stitching neighbors
  const seriesWithEctopic = Array.from({ length: 160 }, (_, i) =>
    i === 80 ? 1950 : 850 + 35 * Math.sin(i * 0.35) + 12 * Math.cos(i * 0.8)
  );
  const segRes = cleanRrSegmentsForEntropy(seriesWithEctopic);
  assert.equal(segRes.segments.length, 2, 'Expected 2 contiguous clean segments split at ectopic index 80');
  const rcmse = calculateRCMSE(segRes.clean, 3, 2, 0.15, 10, segRes.segments);
  assert.ok(rcmse.valid[0] && rcmse.entropy[0] > 0);
});

test('Closed-loop biofeedback phases (-Math.cos, +deg HR lead), compensated Whitehead latency, and instantaneous RR cardiac phase', () => {
  // 1. buildPacedRespReference: -1 empty at phi=0, +1 full at phi=pi
  const waveEmpty = buildPacedRespReference(16, 4, 6.0, 0);
  const waveFull = buildPacedRespReference(16, 4, 6.0, Math.PI);
  assert.ok(Math.abs(waveEmpty[waveEmpty.length - 1] - -1) < 1e-6);
  assert.ok(Math.abs(waveFull[waveFull.length - 1] - 1) < 1e-6);

  // 2. resonanceAnalysis: HR in phase with lung volume (-cos) -> ~0 deg; HR leading +30 deg -> ~+30 deg
  const breathBpm = 6.0;
  const periodMs = 60000 / breathBpm;
  const w = (2 * Math.PI) / periodMs;
  const makeHrBeats = (leadDeg: number) => {
    const beats: { t: number; rr: number }[] = [];
    const leadRad = (leadDeg * Math.PI) / 180;
    let t = 0;
    while (t < 40000) {
      // Iterate once so HR matches instantaneous interval midpoint tc = tEnd - rr/2
      const hr0 = 65 + 10 * (-Math.cos(w * t + leadRad));
      const rr = 60000 / (65 + 10 * (-Math.cos(w * (t + 30000 / hr0) + leadRad)));
      t += rr;
      beats.push({ t, rr });
    }
    return beats;
  };
  const breathSamples = Array.from({ length: 160 }, (_, i) => {
    const t = i * 250;
    return { t, v: 0.5 - 0.5 * Math.cos(w * t) };
  });

  const inPhase = analyzeStep(makeHrBeats(0), breathBpm, 40000, breathSamples);
  assert.ok(Math.abs(inPhase.phaseDeg) < 6, `Expected ~0 deg when HR in phase with lung volume, got ${inPhase.phaseDeg}`);

  const lead30 = analyzeStep(makeHrBeats(30), breathBpm, 40000, breathSamples);
  assert.ok(Math.abs(lead30.phaseDeg - 30) < 6, `Expected ~+30 deg when HR leads lung volume, got ${lead30.phaseDeg}`);

  // 3. Whitehead latency compensation
  const onTime = computeCompensatedWhiteheadSchedule(200, 10000, 10140, [850, 855, 848, 852]);
  assert.equal(onTime.fireInMs, 60);
  assert.equal(onTime.predictedNextBeat, false);
  assert.equal(onTime.skippedUnsteady, false);

  const lateSteady = computeCompensatedWhiteheadSchedule(200, 10000, 10260, [850, 850, 850, 850]);
  assert.equal(lateSteady.predictedNextBeat, true);
  assert.equal(lateSteady.fireInMs, 790); // 10000 + 850 + 200 - 10260 = 790 ms

  const lateUnsteady = computeCompensatedWhiteheadSchedule(200, 10000, 10260, [520, 1180, 540, 1220]);
  assert.equal(lateUnsteady.skippedUnsteady, true);

  // 4. classifyCardiacPhase uses instantaneous RR and bounded age window
  const sys = classifyCardiacPhase(10240, 10000, 60, 1000);
  assert.equal(sys?.phase, 'SYSTOLE');
  assert.equal(sys?.rOffsetMs, 240);
  assert.equal(classifyCardiacPhase(12000, 10000, 60, 1000), null, 'Expected stale beat (>1.85*ibiMs) rejected');
});
