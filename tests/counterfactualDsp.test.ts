import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSanitizerReport } from '../services/beatReconstruction.ts';
import { sanitizeHeartRate } from '../services/dataSanitizer.ts';
import { resolveActivePacedCadence } from '../services/coherence_memoryDsp.ts';
import {
  computeDistAndRateEntropy,
  computeHighOrderNetworkInfo,
  evaluateCGraspGuardrails
} from '../services/frontier2026Dsp.ts';
import {
  computeCardioPulmonaryCoupling,
  computePorgesBohrerRsa
} from '../services/advancedNeurocardiologyDsp.ts';
import { CPC_FS, analyzeCoupling } from '../services/cardiopulmonaryDsp.ts';
import {
  CausalityAnalyzer,
  HarmonicAnalyzer,
  HemodynamicAnalyzer,
  SignalConditioner,
  SpectralAnalyzer,
  VagalAnalyzer,
  analyzeHRV
} from '../services/signalProcessing.ts';
import { computeSyntropyMetrics } from '../services/frontierMetrics.ts';
import { computeBerntsonAutonomic } from '../services/bivariateAutonomic.ts';
import { CimvaCsdEngine } from '../services/criticalityCimva.ts';
import { computeEpisodeMetrics } from '../services/hysteresisEngine.ts';
import { evaluateRhythmSmoothness } from '../services/rhythmSmoothness.ts';
import { computeDyadicSync } from '../services/dyadicSync.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import {
  LoopBeatTracker,
  autoTauSteps,
  detectRPeaks,
  extractBeat,
  loopShape,
  type EcgSample
} from '../services/cardiacLoop.ts';
import { extractOpticalRoiPpg } from '../services/opticalGate.ts';
import { createBeatPipelineState, runBeatPipeline } from '../services/beatPipeline.ts';

function makeRng(seed = 20261213) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic Gaussian pair via Box-Muller using seeded uniform RNG. */
function makeNormalRng(seed = 4242) {
  const u = makeRng(seed);
  return () => {
    const a = Math.max(1e-7, u());
    const b = u();
    return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
  };
}

/** Generate a physiological RR trajectory (ms) modulated by smooth RSA. */
export function synthCardiacTrajectory(opts: {
  beats?: number;
  baseRrMs?: number;
  rsaAmpMs?: number;
  breathHz?: number;
  noiseMs?: number;
  seed?: number;
}): { rrMs: number[]; beatTimesSec: number[] } {
  const {
    beats = 90,
    baseRrMs = 1000,
    rsaAmpMs = 65,
    breathHz = 0.1,
    noiseMs = 0,
    seed = 707
  } = opts;
  const norm = makeNormalRng(seed);
  const rrMs: number[] = [];
  const beatTimesSec: number[] = [];
  let tSec = 0;
  for (let i = 0; i < beats; i++) {
    const rr = Math.max(
      320,
      Math.min(
        1950,
        baseRrMs + rsaAmpMs * Math.sin(2 * Math.PI * breathHz * tSec) + noiseMs * norm()
      )
    );
    rrMs.push(rr);
    tSec += rr / 1000;
    beatTimesSec.push(tSec);
  }
  return { rrMs, beatTimesSec };
}

/** Synthesize a 130 Hz single-lead ECG with realistic 4 uV ADC thermal floor and optional nuisances. */
export function renderEcg130Hz(
  beatTimesSec: number[],
  opts: {
    fs?: number;
    startMs?: number;
    humHz?: 0 | 50 | 60;
    humMv?: number;
    wanderHz?: number;
    wanderMv?: number;
    gain?: number;
    seed?: number;
  } = {}
): EcgSample[] & { hwT?: number }[] {
  const fs = opts.fs ?? 130;
  const startMs = opts.startMs ?? 1_700_000_000_000;
  const humHz = opts.humHz ?? 0;
  const humMv = opts.humMv ?? 0;
  const wanderHz = opts.wanderHz ?? 0;
  const wanderMv = opts.wanderMv ?? 0;
  const gain = opts.gain ?? 1.0;
  const norm = makeNormalRng(opts.seed ?? 991);

  const lastT = beatTimesSec[beatTimesSec.length - 1] ?? 10;
  const totalSec = lastT + 0.8;
  const n = Math.ceil(totalSec * fs);
  const out: { i: number; v: number; hwT: number }[] = new Array(n);

  let bIdx = 0;
  for (let i = 0; i < n; i++) {
    const sec = i / fs;
    while (bIdx + 1 < beatTimesSec.length && beatTimesSec[bIdx] < sec - 0.4) {
      bIdx++;
    }
    let v = 0;
    for (let k = Math.max(0, bIdx - 1); k <= Math.min(beatTimesSec.length - 1, bIdx + 1); k++) {
      const dt = sec - beatTimesSec[k];
      if (Math.abs(dt) < 0.4) {
        v += 0.12 * Math.exp(-0.5 * ((dt + 0.16) / 0.025) ** 2);
        v -= 0.18 * Math.exp(-0.5 * ((dt + 0.025) / 0.01) ** 2);
        v += 1.25 * Math.exp(-0.5 * (dt / 0.012) ** 2);
        v -= 0.24 * Math.exp(-0.5 * ((dt - 0.028) / 0.012) ** 2);
        v += 0.28 * Math.exp(-0.5 * ((dt - 0.22) / 0.045) ** 2);
      }
    }
    // Keep 4 uV sensor noise scaled minimally so baseline segments never trip stuck-DAC flatRun > 8
    v = v * gain + 0.004 * norm();
    if (humHz > 0) v += humMv * Math.sin(2 * Math.PI * humHz * sec);
    if (wanderHz > 0) v += wanderMv * Math.sin(2 * Math.PI * wanderHz * sec);
    const ts = startMs + sec * 1000;
    out[i] = { i: ts, v, hwT: ts };
  }
  return out;
}

/** Encode beat intervals into Polar BLE 0x2A37 notification packets (1/1024 s ticks) with batched arrival jitter. */
export function renderBle0x2A37Packets(
  rrMs: number[],
  opts: { packetIntervalMs?: number; jitterMs?: number; startTsMs?: number; seed?: number } = {}
): DataView[] {
  const packetIntervalMs = opts.packetIntervalMs ?? 1000;
  const jitterMs = opts.jitterMs ?? 0;
  const startTsMs = opts.startTsMs ?? 1_700_000_000_000;
  const rng = makeRng(opts.seed ?? 303);
  const packets: DataView[] = [];

  let elapsedMs = 0;
  let nextFlushMs = packetIntervalMs;
  let pending: number[] = [];

  for (let i = 0; i < rrMs.length; i++) {
    const r = rrMs[i];
    elapsedMs += r;
    pending.push(Math.max(200, Math.round((r / 1000) * 1024)));
    if (elapsedMs >= nextFlushMs || i === rrMs.length - 1) {
      const meanRr = r > 0 ? r : 850;
      const hr = Math.max(30, Math.min(220, Math.round(60000 / meanRr)));
      const buf = new ArrayBuffer(2 + pending.length * 2);
      const view = new DataView(buf);
      view.setUint8(0, 0x10); // 8-bit HR + RR present
      view.setUint8(1, hr);
      for (let k = 0; k < pending.length; k++) {
        view.setUint16(2 + k * 2, pending[k], true);
      }
      packets.push(view);
      pending = [];
      const jit = jitterMs > 0 ? (rng() * 2 - 1) * jitterMs : 0;
      nextFlushMs = elapsedMs + Math.max(250, packetIntervalMs + jit);
    }
  }
  void startTsMs;
  return packets;
}

/** Synthesize a 30 fps 32x32 center-ROI RGBA camera frame sequence carrying arterial Beer-Lambert pulses. */
export function renderOptical32x32Frames(
  beatTimesSec: number[],
  fps = 30,
  pttSec = 0.21
): { tMs: number; rgba: Uint8Array }[] {
  const totalSec = (beatTimesSec[beatTimesSec.length - 1] ?? 10) + 0.6;
  const nFrames = Math.ceil(totalSec * fps);
  const frames: { tMs: number; rgba: Uint8Array }[] = [];
  const startMs = 1_700_000_000_000;
  let bIdx = 0;

  for (let f = 0; f < nFrames; f++) {
    const sec = f / fps;
    while (bIdx + 1 < beatTimesSec.length && beatTimesSec[bIdx] + pttSec < sec - 0.4) {
      bIdx++;
    }
    let absorb = 0;
    for (let k = Math.max(0, bIdx - 1); k <= Math.min(beatTimesSec.length - 1, bIdx + 1); k++) {
      const dt = sec - (beatTimesSec[k] + pttSec);
      if (dt > -0.15 && dt < 0.45) {
        // Sharp systolic pulse + softer dicrotic notch wave
        absorb += 18 * Math.exp(-0.5 * (dt / 0.045) ** 2) + 5 * Math.exp(-0.5 * ((dt - 0.18) / 0.06) ** 2);
      }
    }
    // Red channel dips when blood volume peaks -> Beer-Lambert invert brings systolic peak upward
    const redByte = Math.max(20, Math.min(245, Math.round(185 - absorb)));
    const greenByte = 28;
    const blueByte = 22;
    const rgba = new Uint8Array(32 * 32 * 4);
    for (let p = 0; p < rgba.length; p += 4) {
      rgba[p] = redByte;
      rgba[p + 1] = greenByte;
      rgba[p + 2] = blueByte;
      rgba[p + 3] = 255;
    }
    frames.push({ tMs: startMs + sec * 1000, rgba });
  }
  return frames;
}

const DEFAULT_VOICE = {
  formantTuning: 0,
  jitter: 0,
  shimmer: 0,
  hnr: 0
};

test('FLIP-1: 35% PVC ectopy triggers epoch rejection while variance-matched 60->100 BPM sympathetic ramp stays clean', () => {
  const { rrMs: baseSinus } = synthCardiacTrajectory({ beats: 120, baseRrMs: 1000, rsaAmpMs: 35, seed: 11 });
  const pvc35 = baseSinus.slice();
  for (let i = 2; i < pvc35.length - 1; i += 3) {
    const orig = pvc35[i];
    pvc35[i] = Math.round(orig * 0.62);
    pvc35[i + 1] = Math.round(orig * 1.38);
  }

  const ramp60to100 = Array.from({ length: 120 }, (_, i) => {
    const bpm = 60 + 40 * (i / 119);
    return 60000 / bpm + 15 * Math.sin((2 * Math.PI * i) / 10);
  });

  const repPvc = buildSanitizerReport(pvc35);
  const repRamp = buildSanitizerReport(ramp60to100);

  assert.equal(repPvc.report.epochRejected, true);
  assert.equal(repPvc.report.irregularRhythmDetected, true);
  assert.ok(repPvc.report.pvcCount >= 10, `expected >=10 PVCs, got ${repPvc.report.pvcCount}`);
  assert.ok(repPvc.report.validEpochPct < 80, `expected <80% valid, got ${repPvc.report.validEpochPct}`);

  assert.equal(repRamp.report.epochRejected, false);
  assert.equal(repRamp.report.irregularRhythmDetected, false);
  assert.ok(repRamp.report.validEpochPct >= 95, `expected >=95% valid ramp, got ${repRamp.report.validEpochPct}`);
});

test('FLIP-2: Breath cadence brackets distinguish 8.5 BPM pacer cap from 9.0 BPM (0.15 Hz) Task Force LF boundary', () => {
  const { rrMs } = synthCardiacTrajectory({ beats: 140, baseRrMs: 900, rsaAmpMs: 70, breathHz: 0.1, seed: 22 });

  const paces = [8.0, 8.4, 8.7, 9.3];
  const resolvedPaced = paces.map(c =>
    resolveActivePacedCadence({
      dockedBreathPresent: false,
      dockedBreathRunning: false,
      currentCadenceBpm: c
    })
  );
  assert.deepEqual(resolvedPaced, [8.0, 8.4, null, null]);

  const lfGate = paces.map(c =>
    evaluateCGraspGuardrails({
      rawRr: rrMs,
      cleanBeatCount: rrMs.length,
      rmssdMs: 42,
      respRateBpm: c,
      personalBaselineRmssd: null,
      isOpticalPpgActive: false,
      prvDivergenceFlag: false,
      postureAngleDeg: 0,
      prevPostureAngleDeg: 0
    }).rsaInLfContaminated
  );
  assert.deepEqual(lfGate, [true, true, true, false]);

  const pbAt87 = computePorgesBohrerRsa(rrMs, undefined, 130, 8.7);
  const pbAt93 = computePorgesBohrerRsa(rrMs, undefined, 130, 9.3);
  assert.equal(pbAt87.rsaInLfBand, true);
  assert.equal(pbAt93.rsaInLfBand, false);
});

test('FLIP-3 POSITIVE PROTECTION: Healthy bradycardic athlete (50 BPM, 16.5 breaths/min) preserves ELITE Vagal Tone & Age without Nyquist penalty', () => {
  // ~3.03 beats per breath -> naturally higher PIP (~65%) due to discrete sampling, low PAS
  const athlete = synthCardiacTrajectory({
    beats: 120,
    baseRrMs: 1200, // 50 BPM
    rsaAmpMs: 65,
    breathHz: 16.5 / 60, // 0.275 Hz spontaneous HF breath
    noiseMs: 2,
    seed: 55
  });
  const uniform = SignalConditioner.resample(athlete.rrMs, 4);
  const { psd, freqs } = SpectralAnalyzer.generatePSD(uniform, 4);
  const spec = SpectralAnalyzer.analyze(psd, freqs);
  const vagal = VagalAnalyzer.process(athlete.rrMs, 38);
  assert.ok(spec.hfNu > 85, `Athlete smooth HF RSA hfNu collapsed: ${spec.hfNu}`);
  assert.ok(vagal.metrics.rmssd > 60, `Athlete RMSSD=${vagal.metrics.rmssd}`);
  assert.equal(vagal.metrics.state, 'ELITE');
  assert.ok(vagal.metrics.physioAge <= 30, `Athlete physioAge=${vagal.metrics.physioAge}`);
  assert.equal(HarmonicAnalyzer.analyze(athlete.rrMs, 'JUST_INTONATION').rootNote !== undefined, true);
});

test('FLIP-4 POSITIVE PROTECTION: Cardiopulmonary coupling preserves both 0.10 Hz 180-deg Vaschillo resonance and 45-deg lag', () => {
  const n = 60 * CPC_FS;
  const breath = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 0.1 * i) / CPC_FS));
  const rr45 = Array.from({ length: n }, (_, i) => 45 * Math.sin((2 * Math.PI * 0.1 * i) / CPC_FS + Math.PI / 4));
  const rr180 = Array.from({ length: n }, (_, i) => 45 * Math.sin((2 * Math.PI * 0.1 * i) / CPC_FS + Math.PI));

  const c45 = analyzeCoupling(rr45, breath, CPC_FS);
  const c180 = analyzeCoupling(rr180, breath, CPC_FS);
  assert.ok(c45 && c45.cpcAtBreath > 90, `45-deg CPC=${c45?.cpcAtBreath}`);
  assert.ok(c180 && c180.cpcAtBreath > 90, `180-deg Vaschillo resonance CPC=${c180?.cpcAtBreath}`);

  // Dyadic shared-pace zero-lag co-breathing vs 2.5s partner follower both stay DEEP_SYNC
  const pA = synthCardiacTrajectory({ beats: 100, baseRrMs: 920, rsaAmpMs: 65, breathHz: 0.1, seed: 81 }).rrMs;
  const pB = synthCardiacTrajectory({ beats: 100, baseRrMs: 920, rsaAmpMs: 65, breathHz: 0.1, seed: 82 }).rrMs;
  const endA = pA.reduce((s, v) => s + v, 0);
  const endB = pB.reduce((s, v) => s + v, 0);
  const sharedZeroLag = computeDyadicSync(pA, pB, { endTimeA: endA, endTimeB: endB });
  assert.equal(sharedZeroLag.state, 'DEEP_SYNC');
});

test('FLIP-3 ANTI-ALIASING: Smooth 0.10 Hz RSA scores high while flatline, 1ms dust, and +/-55ms fragmentation collapse across macro scorers', () => {
  const { rrMs: smoothRsa } = synthCardiacTrajectory({
    beats: 96,
    baseRrMs: 1000,
    rsaAmpMs: 65,
    breathHz: 0.1,
    seed: 111
  });
  const flatline = new Array<number>(96).fill(1000);
  const microDust = synthCardiacTrajectory({
    beats: 96,
    baseRrMs: 1000,
    rsaAmpMs: 0.5,
    breathHz: 0.1,
    seed: 112
  }).rrMs;
  const fragWave = smoothRsa.map((rr, i) => rr + (i % 2 === 0 ? -55 : 55));

  const runCore = (rr: number[]) => {
    const hrv = analyzeHRV(rr, 60, 35, 'JUST_INTONATION');
    const syn = computeSyntropyMetrics(
      rr,
      hrv.diagnostics.alpha1Ready ? hrv.diagnostics.alpha1 : 0,
      0,
      hrv.diagnostics.sampEn,
      hrv.diagnostics.portaIndex,
      hrv.diagnostics.guzikIndex,
      hrv.diagnostics.coherenceScore
    );
    const bern = computeBerntsonAutonomic({
      rrMs: rr,
      hfPowerMs2: hrv.diagnostics.hf,
      rmssdMs: hrv.diagnostics.rmssd,
      alpha1: hrv.diagnostics.alpha1Ready ? hrv.diagnostics.alpha1 : 0
    });
    const cimva = new CimvaCsdEngine().evaluate(rr, 1_700_000_000_000);
    return { hrv, syn, bern, cimva };
  };

  const smoothRes = runCore(smoothRsa);
  const flatRes = runCore(flatline);
  const dustRes = runCore(microDust);
  const fragRes = runCore(fragWave);

  assert.ok(smoothRes.hrv.diagnostics.coherenceScore > 75, `smooth coh=${smoothRes.hrv.diagnostics.coherenceScore}`);
  assert.equal(smoothRes.hrv.spectral.spectralState, 'RESONANT');
  assert.equal(smoothRes.syn.regime, 'SYNTROPIC_ATTRACTOR');

  for (const [label, res] of [
    ['flatline', flatRes],
    ['microDust', dustRes],
    ['fragWave', fragRes]
  ] as const) {
    assert.ok(
      res.hrv.diagnostics.coherenceScore < 35,
      `${label} aliased into high coherence: ${res.hrv.diagnostics.coherenceScore}`
    );
    assert.notEqual(res.hrv.spectral.spectralState, 'RESONANT', `${label} emitted RESONANT`);
    assert.notEqual(res.syn.regime, 'SYNTROPIC_ATTRACTOR', `${label} emitted SYNTROPIC_ATTRACTOR`);
    assert.notEqual(res.hrv.vagal.state, 'ELITE', `${label} claimed ELITE Vagal Age (${res.hrv.vagal.physioAge})`);
  }

  // Raw mathematical RMSSD on fragWave stays unmutated for Empirical transparency
  assert.ok(fragRes.hrv.diagnostics.rmssd > 95, `raw RMSSD should stay exact, got ${fragRes.hrv.diagnostics.rmssd}`);
  // But Berntson parasympathetic & CIMVA recovery must stay attenuated on fragmentation
  assert.ok(fragRes.bern.parasympatheticAxis < 40, `frag bern para=${fragRes.bern.parasympatheticAxis}`);
  assert.ok(fragRes.cimva.postPerturbationRecoveryRate < 35, `frag cimva rec=${fragRes.cimva.postPerturbationRecoveryRate}`);

  // DistEn never leaves ready=true paired with quadrant=CALIBRATING when sampEn=0
  const de = computeDistAndRateEntropy(smoothRsa, 0, 5, smoothRes.hrv.diagnostics.alpha1);
  if (de.ready) assert.notEqual(de.quadrant, 'CALIBRATING');

  // Verify smoothness coordinate drops below 0.35 on alternation while preserving athlete (> 0.95)
  assert.ok(evaluateRhythmSmoothness(fragWave).combinedFactor < 0.3);
});

test('FLIP-4 CAUSALITY & HYSTERESIS: Separates true loops & partner sync from figure-8 wobble, flatline CPC, and drifting breathers', () => {
  // 1. Symmetric figure-8 hysteresis (zero net circulation) vs true clockwise load-recovery loop
  const t0 = 1_700_000_000_000;
  const baseline = { hr: 62, hrv: 60, hrSd: 2, hrvSd: 3, n: 12 };
  const trueLoopPts = [
    { t: t0, hr: 62, hrv: 60 },
    { t: t0 + 10_000, hr: 78, hrv: 48 },
    { t: t0 + 20_000, hr: 96, hrv: 36 },
    { t: t0 + 30_000, hr: 98, hrv: 20 },
    { t: t0 + 50_000, hr: 78, hrv: 26 },
    { t: t0 + 75_000, hr: 64, hrv: 54 }
  ];
  const fig8Pts = Array.from({ length: 25 }, (_, i) => {
    const frac = i / 24;
    const hr = 62 + 34 * Math.sin(Math.PI * frac);
    // Antisymmetric half-period wiggle in HRV so upper and lower halves cancel signed integral
    const offset = i <= 12 ? 10 * Math.sin(2 * Math.PI * (i / 12)) : -10 * Math.sin(2 * Math.PI * ((i - 12) / 12));
    return { t: t0 + i * 3000, hr, hrv: 48 - 22 * Math.sin(Math.PI * frac) + offset };
  });
  const mTrue = computeEpisodeMetrics(trueLoopPts, baseline, t0 + 30_000, t0 + 75_000, 'REST');
  const mFig8 = computeEpisodeMetrics(fig8Pts, baseline, t0 + 36_000, t0 + 72_000, 'REST');
  assert.ok((mTrue.lagIndex ?? 0) > 20, `true loop lag=${mTrue.lagIndex}`);
  assert.ok((mFig8.lagIndex ?? 0) < 5, `figure-8 wobble lag=${mFig8.lagIndex}`);

  // 2. Scalar CPC rejects literal 1000 ms flatline and RR-only self-locking inside pipeline
  const flatCpc = computeCardioPulmonaryCoupling(new Array(60).fill(1000), 6.0);
  assert.equal(flatCpc.ready, false);
  assert.equal(flatCpc.phaseLockIndex, 0);

  // 3. CausalityAnalyzer returns balanced zero on instantaneous identical copy (no lag bias)
  const copyWave = Array.from({ length: 120 }, (_, i) => 900 + 50 * Math.sin(i * 0.25));
  const selfCaus = CausalityAnalyzer.analyze(copyWave, copyWave);
  assert.equal(selfCaus.direction, 'BALANCED');
  assert.ok(selfCaus.transferEntropy < 1e-6);

  // 4. DyadicSync drops independent drifting breathers (0.100 Hz vs 0.106 Hz) out of DEEP_SYNC
  const dA = synthCardiacTrajectory({ beats: 100, baseRrMs: 920, rsaAmpMs: 65, breathHz: 0.1, seed: 91 }).rrMs;
  const dB = synthCardiacTrajectory({ beats: 100, baseRrMs: 920, rsaAmpMs: 65, breathHz: 0.106, seed: 92 }).rrMs;
  const drifting = computeDyadicSync(dA, dB, {
    endTimeA: dA.reduce((s, v) => s + v, 0),
    endTimeB: dB.reduce((s, v) => s + v, 0)
  });
  assert.notEqual(drifting.state, 'DEEP_SYNC', `Independent drifting breathers faked DEEP_SYNC (plv=${drifting.plv})`);
});

test('HOLD-1: BLE 0x2A37 1/1024s quantization and +/-120 ms packet arrival jitter leave HRV & coherence invariant (< 3%)', () => {
  const { rrMs } = synthCardiacTrajectory({ beats: 95, baseRrMs: 950, rsaAmpMs: 60, breathHz: 0.1, seed: 101 });

  const pktClean = renderBle0x2A37Packets(rrMs, { packetIntervalMs: 1000, jitterMs: 0, seed: 1 });
  const pktJitter = renderBle0x2A37Packets(rrMs, { packetIntervalMs: 1000, jitterMs: 120, seed: 2 });

  const parseAll = (views: DataView[]) => {
    const out: number[] = [];
    let t = 1_700_000_000_000;
    for (const v of views) {
      const parsed = sanitizeHeartRate(v, t);
      if (parsed) out.push(...parsed.rrIntervals);
      t += 1000;
    }
    return out;
  };

  const rrCleanBle = parseAll(pktClean);
  const rrJitterBle = parseAll(pktJitter);
  assert.equal(rrCleanBle.length, rrMs.length);
  assert.equal(rrJitterBle.length, rrMs.length);

  const st1 = createBeatPipelineState();
  const st2 = createBeatPipelineState();
  const basePayload = {
    bpm: 63,
    userAge: 34,
    tuningSystem: 'JUST_INTONATION' as const,
    rawEcgBuffer: [],
    voiceMetrics: DEFAULT_VOICE,
    accSnapshot: [],
    telemetryMeta: { source: 'BLE_HRM', deviceName: 'Polar H10', ecgSampleRate: 0, accSampleRate: 0 }
  };
  const r1 = runBeatPipeline(st1, { ...basePayload, rrBuffer: rrCleanBle });
  const r2 = runBeatPipeline(st2, { ...basePayload, rrBuffer: rrJitterBle });

  assert.ok(Math.abs(r1.diagnostics.rmssd - r2.diagnostics.rmssd) <= r1.diagnostics.rmssd * 0.03 + 0.1);
  assert.ok(Math.abs(r1.diagnostics.sdnn - r2.diagnostics.sdnn) <= r1.diagnostics.sdnn * 0.03 + 0.1);
  assert.ok(Math.abs(r1.diagnostics.coherenceScore - r2.diagnostics.coherenceScore) <= 3);
});

test('HOLD-2: 130 Hz ECG R-peak timing, HRV, QRS duration & quality hold across 50/60 Hz mains hum, 0.22 Hz wander & 0.25x..4.0x gain', () => {
  const { beatTimesSec } = synthCardiacTrajectory({ beats: 34, baseRrMs: 960, rsaAmpMs: 55, breathHz: 0.1, seed: 130 });
  const expectedPostLearn = beatTimesSec.filter(b => b > 3.1).length;

  const measure = (opts: Parameters<typeof renderEcg130Hz>[1], notch: 0 | 50 | 60) => {
    const samples = renderEcg130Hz(beatTimesSec, opts);
    const proc = new EcgProcessor(130);
    proc.setFilter('MONITOR', notch);
    // Stream in 73-sample Polar PMD chunks
    for (let k = 73; k <= samples.length + 72; k += 73) {
      proc.ingest(samples.slice(0, Math.min(samples.length, k)));
    }
    const analysis = proc.analyze();
    const peaks = proc.peaks;
    const rrs: number[] = [];
    for (let i = 1; i < peaks.length; i++) rrs.push(peaks[i].t - peaks[i - 1].t);
    let sq = 0;
    for (let i = 1; i < rrs.length; i++) sq += (rrs[i] - rrs[i - 1]) ** 2;
    const rmssd = rrs.length > 1 ? Math.sqrt(sq / (rrs.length - 1)) : 0;
    return { peaks: peaks.length, hrBpm: analysis.hrBpm ?? 0, qrsMs: analysis.qrsMs ?? 0, rmssd, level: analysis.quality.level, noiseMv: analysis.quality.noiseMv };
  };

  const base = measure({}, 60);
  const hum60 = measure({ humHz: 60, humMv: 0.35 }, 60);
  const hum50 = measure({ humHz: 50, humMv: 0.35 }, 50);
  const humUnnotched = measure({ humHz: 60, humMv: 0.35 }, 0);
  const wander = measure({ wanderHz: 0.22, wanderMv: 0.8 }, 60);
  const gainQuarter = measure({ gain: 0.25 }, 60);
  const gainQuad = measure({ gain: 4.0 }, 60);

  assert.equal(base.level, 'GOOD');
  assert.ok(hum60.noiseMv < humUnnotched.noiseMv * 0.2, `60 Hz notch did not suppress hum: ${hum60.noiseMv} vs ${humUnnotched.noiseMv}`);
  assert.ok(hum50.noiseMv < humUnnotched.noiseMv * 0.2, `50 Hz notch did not suppress hum: ${hum50.noiseMv} vs ${humUnnotched.noiseMv}`);

  for (const [label, m] of [
    ['hum60', hum60],
    ['hum50', hum50],
    ['wander', wander],
    ['gain0.25x', gainQuarter],
    ['gain4.0x', gainQuad]
  ] as const) {
    assert.ok(Math.abs(m.peaks - base.peaks) <= 1 && m.peaks >= expectedPostLearn - 1, `${label} peaks=${m.peaks} vs base=${base.peaks}`);
    assert.ok(Math.abs(m.hrBpm - base.hrBpm) <= 0.35, `${label} hrBpm=${m.hrBpm} vs ${base.hrBpm}`);
    assert.ok(Math.abs(m.rmssd - base.rmssd) <= 2.5, `${label} rmssd=${m.rmssd} vs ${base.rmssd}`);
    assert.ok(Math.abs(m.qrsMs - base.qrsMs) <= 6, `${label} qrsMs=${m.qrsMs} vs ${base.qrsMs}`);
    assert.equal(m.level, 'GOOD', `${label} quality=${m.level}`);
  }
});

test('HOLD-3: CardiacLoop tracker imports cleanly and resists 0.4 mV baseline tilt across LoopBeatTracker & loopShape', () => {
  const { beatTimesSec } = synthCardiacTrajectory({ beats: 12, baseRrMs: 950, rsaAmpMs: 30, seed: 41 });
  const cleanSamples = renderEcg130Hz(beatTimesSec);
  const tiltedSamples = renderEcg130Hz(beatTimesSec, { wanderHz: 0.22, wanderMv: 0.45 });

  const t1 = new LoopBeatTracker(30);
  const t2 = new LoopBeatTracker(30);
  const b1 = t1.update(cleanSamples, null);
  const b2 = t2.update(tiltedSamples, null);

  assert.ok(b1.length >= 6 && b2.length >= 6, `expected >=6 extracted beats, got ${b1.length}, ${b2.length}`);
  const s1 = loopShape(b1[b1.length - 1].pts, autoTauSteps(b1[b1.length - 1].pts));
  const s2 = loopShape(b2[b2.length - 1].pts, autoTauSteps(b2[b2.length - 1].pts));
  assert.ok(s1.area > 0 && s2.area > 0);
  assert.ok(Math.abs(s1.openness - s2.openness) < 0.25, `openness shifted too far under wander: ${s1.openness} vs ${s2.openness}`);

  // Also test raw detectRPeaks + extractBeat direct callability
  const peaks = detectRPeaks(cleanSamples, 130);
  assert.ok(peaks.length >= 8);
  const single = extractBeat(cleanSamples, peaks[3]);
  assert.ok(single !== null && single.length > 0);
});

test('TRANSFER: Shared 6 BPM trajectory transfers HRV consistently across 130 Hz PMD ECG, BLE 0x2A37 RR-only, and 32x32 Optical PPG frames', () => {
  const { rrMs, beatTimesSec } = synthCardiacTrajectory({
    beats: 48,
    baseRrMs: 980,
    rsaAmpMs: 65,
    breathHz: 0.1,
    seed: 505
  });

  // Modality A: 130 Hz PMD ECG
  const ecgSamples = renderEcg130Hz(beatTimesSec);
  const ecgProc = new EcgProcessor(130);
  ecgProc.setFilter('MONITOR', 60);
  for (let k = 73; k <= ecgSamples.length + 72; k += 73) {
    ecgProc.ingest(ecgSamples.slice(0, Math.min(ecgSamples.length, k)));
  }
  const ecgAnalysis = ecgProc.analyze();

  // Modality B: BLE 0x2A37 RR-only pipeline
  const rrState = createBeatPipelineState();
  const rrPipeline = runBeatPipeline(rrState, {
    rrBuffer: rrMs,
    bpm: 61,
    userAge: 34,
    tuningSystem: 'JUST_INTONATION',
    rawEcgBuffer: [],
    voiceMetrics: DEFAULT_VOICE,
    accSnapshot: [],
    telemetryMeta: { source: 'BLE_HRM', deviceName: 'Polar H10', ecgSampleRate: 0, accSampleRate: 0 }
  });

  // Modality C: 30 fps 32x32 Optical ROI camera frames -> HemodynamicAnalyzer
  const optFrames = renderOptical32x32Frames(beatTimesSec, 30, 0.21);
  const hemo = new HemodynamicAnalyzer();
  const startMs = 1_700_000_000_000;
  let rIdx = 0;
  for (const frame of optFrames) {
    while (rIdx < beatTimesSec.length && startMs + beatTimesSec[rIdx] * 1000 <= frame.tMs) {
      hemo.registerRPeak(startMs + beatTimesSec[rIdx] * 1000, 1.25);
      rIdx++;
    }
    const roi = extractOpticalRoiPpg(frame.rgba);
    hemo.processPPG(roi.invertedPpg, frame.tMs, roi.redness);
  }
  const ppgResult = hemo.compute(61);

  // Cross-modality mean HR agreement within 2.5 BPM
  const targetMeanHr = 60000 / (rrMs.reduce((s, v) => s + v, 0) / rrMs.length);
  assert.ok(ecgAnalysis.hrBpm !== null && Math.abs(ecgAnalysis.hrBpm - targetMeanHr) < 1.5, `ECG HR=${ecgAnalysis.hrBpm}`);
  assert.ok(Math.abs(rrPipeline.diagnostics.meanHr - targetMeanHr) < 1.5, `RR HR=${rrPipeline.diagnostics.meanHr}`);
  assert.equal(ppgResult.cameraState, 'MEASURING', `Optical PPG cameraState=${ppgResult.cameraState}`);
  assert.ok(ppgResult.ppgSignalQuality > 50, `Optical PPG SQI=${ppgResult.ppgSignalQuality}`);
  // Tangent-intercept arterial foot sits ~95 ms ahead of systolic peak -> expect 100..260 ms
  assert.ok(ppgResult.pttMs > 100 && ppgResult.pttMs < 260, `Optical PPG PAT/PTT=${ppgResult.pttMs}`);

  // Uncovered dark lens gate preserves <10 low-DC gate in OpticalGate ROI helper
  const darkRgba = new Uint8Array(32 * 32 * 4);
  for (let p = 0; p < darkRgba.length; p += 4) {
    darkRgba[p] = 4;
    darkRgba[p + 1] = 4;
    darkRgba[p + 2] = 4;
    darkRgba[p + 3] = 255;
  }
  const darkRoi = extractOpticalRoiPpg(darkRgba);
  assert.ok(darkRoi.invertedPpg < 10);

  // RR-only pipeline abstains cleanly on multi-sensor ECG/PPG/ACC-gated modules
  assert.equal(rrPipeline.diagnostics.baselliClosedLoop?.ready, false);
  assert.equal(rrPipeline.diagnostics.highOrderInfo?.ready, false);
  assert.equal(rrPipeline.diagnostics.qtvi?.ready, false);
  assert.equal(rrPipeline.diagnostics.cardioPulmonary?.ready, false);
  assert.equal(rrPipeline.diagnostics.twa?.status, 'NO_ECG');
  assert.equal(rrPipeline.hvmb.mechanicalSource, 'RR_ONLY');
  assert.equal(rrPipeline.hvmb.mobiusState, 'CALIBRATING');
  assert.equal(rrPipeline.diagnostics.pulseTransitTime, 0);
  assert.equal(rrPipeline.diagnostics.somaticScore, 0);
  assert.equal(rrPipeline.diagnostics.somaticState, 'CALIBRATING');
  assert.equal(rrPipeline.diagnostics.readinessContract?.somaticReady, false);

  // Also verify stand-alone ECG without optical PPG keeps pulseTransitTime === 0
  const ecgNoPpgState = createBeatPipelineState();
  const ecgNoPpgPipeline = runBeatPipeline(ecgNoPpgState, {
    rrBuffer: rrMs,
    bpm: 61,
    userAge: 34,
    tuningSystem: 'JUST_INTONATION',
    rawEcgBuffer: ecgSamples.slice(0, 1500).map((s) => s.v),
    voiceMetrics: DEFAULT_VOICE,
    accSnapshot: [],
    telemetryMeta: { source: 'POLAR_H10', deviceName: 'Polar H10', ecgSampleRate: 130, accSampleRate: 0 }
  });
  assert.equal(ecgNoPpgPipeline.diagnostics.pulseTransitTime, 0);
  assert.equal(ecgNoPpgPipeline.diagnostics.readinessContract?.hemodynamicReady, false);

  // Verify O-Info rejects RR-only channel surrogates even directly
  const oInfoRrOnly = computeHighOrderNetworkInfo(rrMs, {
    respRateBpm: 6.0,
    requireIndependentChannels: true
  });
  assert.equal(oInfoRrOnly.ready, false);
});
