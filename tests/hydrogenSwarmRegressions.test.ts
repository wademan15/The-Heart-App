import { test } from 'node:test';
import assert from 'node:assert/strict';

// ---------------------------------------------------------------------------
// Minimal deterministic AudioContext / Window / localStorage shims (file-local)
// ---------------------------------------------------------------------------
class MiniAudioParam {
  public value: number;
  public curves: { start: number; end: number }[] = [];
  public maxScheduled: number;

  constructor(defaultValue: number) {
    this.value = defaultValue;
    this.maxScheduled = defaultValue;
  }

  private assertFinite(v: number, label: string) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new TypeError(`${label} must be finite, got ${v}`);
    }
  }

  private checkCurve(t: number, op: string) {
    for (const c of this.curves) {
      if (t >= c.start - 1e-6 && t < c.end - 1e-6) {
        throw new Error(`NotSupportedError: ${op}(${t}) overlaps active setValueCurveAtTime`);
      }
    }
  }

  private track(v: number) {
    this.value = v;
    if (v > this.maxScheduled) this.maxScheduled = v;
  }

  setValueAtTime(v: number, t: number) {
    this.assertFinite(v, 'value');
    this.assertFinite(t, 'time');
    this.checkCurve(t, 'setValueAtTime');
    this.track(v);
    return this;
  }

  linearRampToValueAtTime(v: number, t: number) {
    this.assertFinite(v, 'value');
    this.assertFinite(t, 'time');
    this.checkCurve(t, 'linearRampToValueAtTime');
    this.track(v);
    return this;
  }

  exponentialRampToValueAtTime(v: number, t: number) {
    this.assertFinite(v, 'value');
    this.assertFinite(t, 'time');
    if (v <= 0) throw new RangeError('exp ramp value must be > 0');
    this.checkCurve(t, 'exponentialRampToValueAtTime');
    this.track(v);
    return this;
  }

  setTargetAtTime(v: number, t: number, tau: number) {
    this.assertFinite(v, 'target');
    this.assertFinite(t, 'startTime');
    this.assertFinite(tau, 'timeConstant');
    this.checkCurve(t, 'setTargetAtTime');
    this.track(v);
    return this;
  }

  setValueCurveAtTime(values: Float32Array | number[], t: number, dur: number) {
    this.assertFinite(t, 'startTime');
    this.assertFinite(dur, 'duration');
    for (let i = 0; i < values.length; i++) this.assertFinite(values[i], 'curveValue');
    this.curves.push({ start: t, end: t + dur });
    this.track(values[values.length - 1]);
    return this;
  }

  cancelScheduledValues(t: number) {
    this.assertFinite(t, 'cancelTime');
    // W3C spec: does NOT cancel an already-started curve
    this.curves = this.curves.filter((c) => c.start < t - 1e-9);
    return this;
  }
}

class MiniAudioNode {
  public outputs = new Set<MiniAudioNode>();
  public disconnected = false;
  public kind: string;

  constructor(kind: string) {
    this.kind = kind;
  }

  connect(dest: unknown) {
    if (dest instanceof MiniAudioNode) {
      this.outputs.add(dest);
      this.disconnected = false;
    }
    return dest;
  }

  disconnect() {
    this.outputs.clear();
    this.disconnected = true;
  }
}

class MiniSourceNode extends MiniAudioNode {
  public started = false;
  public stopped = false;
  public stopTime = Infinity;
  public onended: (() => void) | null = null;
  public playbackRate = new MiniAudioParam(1);
  public detune = new MiniAudioParam(0);
  public frequency = new MiniAudioParam(440);
  public type = 'sine';
  public buffer: MiniAudioBuffer | null = null;
  public loop = false;

  start(when = 0) {
    if (this.started) throw new Error('InvalidStateError: double start');
    if (!Number.isFinite(when) || when < 0) throw new RangeError(`invalid start when=${when}`);
    this.started = true;
  }

  stop(when = 0) {
    if (!this.started) throw new Error('InvalidStateError: stop before start');
    if (this.stopped) throw new Error('InvalidStateError: double stop');
    if (!Number.isFinite(when) || when < 0) throw new RangeError(`invalid stop when=${when}`);
    this.stopped = true;
    this.stopTime = when;
  }
}

class MiniAudioBuffer {
  public readonly numberOfChannels: number;
  public readonly length: number;
  public readonly sampleRate: number;
  public readonly duration: number;
  private ch: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.ch = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(i: number) {
    return this.ch[i];
  }
}

class MiniAudioContext {
  public state: AudioContextState = 'running';
  public sampleRate = 48000;
  public currentTime = 1.0;
  public destination = new MiniAudioNode('AudioDestinationNode');
  public allNodes: MiniAudioNode[] = [];
  public closed = false;

  private track<T extends MiniAudioNode>(n: T): T {
    this.allNodes.push(n);
    return n;
  }

  createGain() {
    return this.track(Object.assign(new MiniAudioNode('GainNode'), { gain: new MiniAudioParam(1) }));
  }
  createBiquadFilter() {
    return this.track(
      Object.assign(new MiniAudioNode('BiquadFilterNode'), {
        type: 'lowpass',
        frequency: new MiniAudioParam(350),
        Q: new MiniAudioParam(1),
        gain: new MiniAudioParam(0),
        detune: new MiniAudioParam(0)
      })
    );
  }
  createStereoPanner() {
    return this.track(
      Object.assign(new MiniAudioNode('StereoPannerNode'), { pan: new MiniAudioParam(0) })
    );
  }
  createDelay() {
    return this.track(
      Object.assign(new MiniAudioNode('DelayNode'), { delayTime: new MiniAudioParam(0) })
    );
  }
  createDynamicsCompressor() {
    return this.track(
      Object.assign(new MiniAudioNode('DynamicsCompressorNode'), {
        threshold: new MiniAudioParam(-24),
        knee: new MiniAudioParam(30),
        ratio: new MiniAudioParam(12),
        attack: new MiniAudioParam(0.003),
        release: new MiniAudioParam(0.25)
      })
    );
  }
  createConvolver() {
    return this.track(Object.assign(new MiniAudioNode('ConvolverNode'), { buffer: null }));
  }
  createWaveShaper() {
    return this.track(Object.assign(new MiniAudioNode('WaveShaperNode'), { curve: null, oversample: 'none' }));
  }
  createOscillator() {
    return this.track(new MiniSourceNode('OscillatorNode'));
  }
  createBufferSource() {
    return this.track(new MiniSourceNode('AudioBufferSourceNode'));
  }
  createBuffer(c: number, l: number, sr: number) {
    return new MiniAudioBuffer(c, l, sr);
  }
  async decodeAudioData() {
    const b = new MiniAudioBuffer(2, this.sampleRate * 4, this.sampleRate);
    const d0 = b.getChannelData(0);
    for (let i = 0; i < d0.length; i++) {
      d0[i] = Math.sin((2 * Math.PI * 220 * i) / this.sampleRate) * 0.2;
    }
    return b;
  }
  async resume() {
    this.state = 'running';
  }
  async suspend() {
    this.state = 'suspended';
  }
  async close() {
    this.closed = true;
    this.state = 'closed';
  }
}

const memStorage = new Map<string, string>();
const miniLocalStorage = {
  getItem: (k: string) => memStorage.get(k) ?? null,
  setItem: (k: string, v: string) => {
    memStorage.set(k, String(v));
  },
  removeItem: (k: string) => {
    memStorage.delete(k);
  },
  clear: () => {
    memStorage.clear();
  }
};
(globalThis as any).localStorage = miniLocalStorage;
(globalThis as any).window = {
  AudioContext: MiniAudioContext,
  localStorage: miniLocalStorage,
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval
};

import { evaluateRhythmSmoothness } from '../services/rhythmSmoothness.ts';
import {
  GeometricAnalyzer,
  HemodynamicAnalyzer,
  SignalConditioner,
  SpectralAnalyzer,
  ZeroPointAnalyzer,
  analyzeHRV
} from '../services/signalProcessing.ts';
import { computeSyntropyMetrics } from '../services/frontierMetrics.ts';
import { CimvaCsdEngine } from '../services/criticalityCimva.ts';
import { calculateMSE, sampleEntropy } from '../services/complexity.ts';
import { correlationDimension, lyapunovRosenstein } from '../services/takensAnalytics.ts';
import { computeDyadicSync, parseBleHeartRatePacket } from '../services/dyadicSync.ts';
import { analyzeCoupling } from '../services/cardiopulmonaryDsp.ts';
import { loopShape, scoreBeat } from '../services/cardiacLoop.ts';
import { computeGaussianOInfoAndPid } from '../services/frontier2026Dsp.ts';
import { createEngineState, episodesToCsv, pushSample } from '../services/hysteresisEngine.ts';
import { createBeatPipelineState, resetBeatPipelineState, runBeatPipeline } from '../services/beatPipeline.ts';
import { PolarClockSync, buildStartCommandFromSettings, parsePolarAccPacket, parsePolarEcgPacket, resetSharedHwTime } from '../services/polarPmd.ts';
import { extractOpticalRoiPpg } from '../services/opticalGate.ts';
import { clearPpgBus, pushPpgSample, readPpgWindow } from '../services/ppgBus.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { analyzeBentovStandingWave, resetBentovCache } from '../services/bentovDsp.ts';
import { loadChronobiologyEpochs } from '../services/chronobiologyStore.ts';
import { buildCoherenceCsv, loadCoherenceSessions } from '../services/coherenceMemory.ts';
import { audioArbiter } from '../services/audioArbiter.ts';
import { computeHeartbeatScheduleTimes } from '../services/heartbeatAudioEngine.ts';
import { alienAudioEngine, computeClampedModMatrixOffsets } from '../services/alienAudioEngine.ts';
import { ALL_SOUND_MIX_PRESETS, applyPresetToConfig } from '../services/soundMixPresets.ts';
import { BiofeedbackSampleEngine } from '../services/natureSoundscapeEngine.ts';
import { sensoryCueEngine } from '../services/sensoryCueEngine.ts';
import {
  computeHdigPointProcess,
  computeMaestriNonlinear,
  computePorgesBohrerRsa,
  computeQtvi
} from '../services/advancedNeurocardiologyDsp.ts';
import { computeAtrecOscillations } from '../services/bivariateAutonomic.ts';
import {
  monotoneTangents,
  sampleMonotoneCubic,
  smoothGaussian1D
} from '../services/superfluidSpectrum.ts';
import { geoHrvJournalToCsv } from '../services/spaceWeatherJournal.ts';
import { buildLensCsv } from '../services/lensDsp.ts';
import { formatResilienceLogCsv } from '../services/resilienceDsp.ts';
import { formatSeismicCsv } from '../services/seismicDsp.ts';
import { buildSpectralCsv } from '../services/spectralDsp.ts';
import { formatSnapshotsCsv } from '../services/syntropy_waveDsp.ts';
import { formatTrialsCsv } from '../services/time_dilationDsp.ts';
import { formatVascularCsv } from '../services/vascularDsp.ts';
import { buildRecurrenceCsv } from '../services/recurrenceDsp.ts';
import { buildBioinfoCarrierCsv } from '../services/bioinfo_carrierDsp.ts';
import { formatCarrierCsv } from '../services/carrierDsp.ts';
import { buildDiagnosticsCsv, buildSessionRecordingCsv } from '../services/diagnosticsDsp.ts';
import { serializeSnapshotsToCsv } from '../services/heart_dnaDsp.ts';
import { spectralCoherenceAudio } from '../services/spectralAudio.ts';

function makeSineRr(beats: number, bpm = 60, ampMs = 85, respHz = 0.1): number[] {
  const meanRr = 60000 / bpm;
  const out: number[] = [];
  let tSec = 0;
  for (let i = 0; i < beats; i++) {
    const rr = meanRr + ampMs * Math.sin(2 * Math.PI * respHz * tSec);
    out.push(rr);
    tSec += rr / 1000;
  }
  return out;
}

// ===========================================================================
// WAVE 2: DSP Bounds, Anti-Aliasing Impostors, Complexity Caps & Coupling
// ===========================================================================
test('Wave 2: Poisoned numeric inputs to resample, GeometricAnalyzer, SpectralAnalyzer, O-info, and Takens never hang or emit NaN', () => {
  const resBadTarget = SignalConditioner.resample([800, 810, 790], 0);
  assert.equal(resBadTarget.length, 0);
  const resNegTarget = SignalConditioner.resample([800, 810, 790], -4);
  assert.equal(resNegTarget.length, 0);
  const resInf = SignalConditioner.resample([800, Number.POSITIVE_INFINITY, 810, 820], 4);
  assert.ok(resInf.every((v) => Number.isFinite(v)));

  const geom = GeometricAnalyzer.analyze([800, 810, 1e9, 795, 805]);
  assert.ok(Number.isFinite(geom.hti) && Number.isFinite(geom.tinn));

  const spec = SpectralAnalyzer.analyze([Number.NaN, 1, 2, Number.POSITIVE_INFINITY], [0.05, 0.1, 0.2, 0.3]);
  assert.ok(Number.isFinite(spec.coherenceScore) && Number.isFinite(spec.totalPower));

  const badArr = Array.from({ length: 24 }, (_, i) => (i === 10 ? Number.NaN : i === 15 ? Number.POSITIVE_INFINITY : 800 + i));
  const oInfo = computeGaussianOInfoAndPid(badArr, badArr, badArr);
  assert.ok(Number.isFinite(oInfo.oInfoNats) && Number.isFinite(oInfo.pidRedundancy));

  const hugeSeries = Array.from({ length: 5000 }, (_, i) => 800 + Math.sin(i * 0.2) * 30);
  const t0 = performance.now();
  const se = sampleEntropy(hugeSeries, 2, 0.2);
  const mse = calculateMSE(hugeSeries, 5);
  const d2 = correlationDimension(hugeSeries, 2, 10);
  const ly = lyapunovRosenstein(hugeSeries, 2, 10);
  const elapsedMs = performance.now() - t0;
  assert.ok(Number.isFinite(se) && Number.isFinite(mse.complexityIndex));
  assert.ok(Number.isFinite(d2.d2) && Number.isFinite(ly.perBeat));
  assert.ok(elapsedMs < 800, `expected bounded O(N^2) runtime < 800 ms, took ${elapsedMs.toFixed(1)} ms`);
});

test('Wave 2: Rhythm smoothness rejects ectopy, square/sawtooth, and white noise while preserving 38 BPM bradycardia', () => {
  const cleanSine = makeSineRr(120, 60, 80, 0.1);
  const athlete38 = makeSineRr(120, 38, 120, 0.1);
  const trigeminy = Array.from({ length: 120 }, (_, i) => [800, 680, 920][i % 3]);
  const squareWave = Array.from({ length: 120 }, (_, i) => (Math.floor(i / 5) % 2 === 0 ? 740 : 880));
  const sawtooth = Array.from({ length: 120 }, (_, i) => 750 + ((i % 8) * 18));
  let s = 1337;
  const whiteNoise = Array.from({ length: 120 }, () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return 800 + ((s / 4294967296) - 0.5) * 260;
  });

  const cleanSm = evaluateRhythmSmoothness(cleanSine);
  const athleteSm = evaluateRhythmSmoothness(athlete38);
  const triSm = evaluateRhythmSmoothness(trigeminy);
  const sqSm = evaluateRhythmSmoothness(squareWave);
  const sawSm = evaluateRhythmSmoothness(sawtooth);
  const wnSm = evaluateRhythmSmoothness(whiteNoise);

  assert.ok(cleanSm.combinedFactor > 0.9);
  assert.ok(athleteSm.combinedFactor > 0.85, `expected 38 BPM athlete preserved, got ${athleteSm.combinedFactor}`);
  assert.ok(triSm.combinedFactor < 0.25 && triSm.isFragmented);
  assert.ok(sqSm.combinedFactor < 0.25 && sqSm.isFragmented);
  assert.ok(sawSm.combinedFactor < 0.25 && sawSm.isFragmented);
  assert.ok(wnSm.combinedFactor < 0.25 && wnSm.isFragmented);

  const hrvAthlete = analyzeHRV(athlete38, 38, 35);
  const hrvSq = analyzeHRV(squareWave, 74, 35);
  assert.ok(hrvAthlete.spectral.coherenceScore > 75, `expected athlete coherence > 75, got ${hrvAthlete.spectral.coherenceScore}`);
  assert.ok(hrvSq.spectral.coherenceScore < 20, `expected square-wave coherence crushed, got ${hrvSq.spectral.coherenceScore}`);
  assert.notEqual(hrvSq.vagal.state, 'ELITE');

  const hrvClean = analyzeHRV(cleanSine, 60, 35);
  const hrvWn = analyzeHRV(whiteNoise, 75, 35);
  const synClean = computeSyntropyMetrics(
    cleanSine,
    hrvClean.diagnostics.alpha1,
    hrvClean.diagnostics.alpha2,
    hrvClean.diagnostics.sampEn,
    hrvClean.diagnostics.portaIndex,
    hrvClean.diagnostics.guzikIndex,
    hrvClean.spectral.coherenceScore
  );
  const synNoise = computeSyntropyMetrics(
    whiteNoise,
    hrvWn.diagnostics.alpha1,
    hrvWn.diagnostics.alpha2,
    hrvWn.diagnostics.sampEn,
    hrvWn.diagnostics.portaIndex,
    hrvWn.diagnostics.guzikIndex,
    hrvWn.spectral.coherenceScore
  );
  assert.ok(synClean.syntropyIndex > synNoise.syntropyIndex + 25);

  const cimvaNoise = new CimvaCsdEngine();
  const cRes = cimvaNoise.evaluate(whiteNoise);
  assert.equal(cRes.weberFastRecovery, false);
});

test('Wave 2: Coupling analyzers reject shared drift noise, identical bigeminy, and poisoned timestamps', () => {
  const drift = Array.from({ length: 240 }, (_, i) => 0.002 * i * i);
  const noiseA = drift.map((d, i) => 800 + d * 0.01 + Math.sin(i * 1.91) * 8);
  const noiseB = drift.map((d, i) => 820 + d * 0.01 + Math.cos(i * 2.13) * 8);
  const dyDrift = computeDyadicSync(noiseA, noiseB);
  assert.notEqual(dyDrift.state, 'DEEP_SYNC');

  const bigem = Array.from({ length: 90 }, (_, i) => (i % 2 === 0 ? 600 : 1000));
  const dyBigem = computeDyadicSync(bigem, [...bigem]);
  assert.equal(dyBigem.state, 'INDEPENDENT');

  const respA = new Float64Array(480).map((_, i) => drift[i % 240] + Math.sin(i * 1.37) * 0.1);
  const cpcRes = analyzeCoupling(noiseA, respA, 4);
  assert.ok(cpcRes && cpcRes.cpcAtBreath < 30, `expected shared quadratic drift + noise cpcAtBreath < 30, got ${cpcRes?.cpcAtBreath}`);

  const shapeNan = loopShape(new Float32Array(256).fill(Number.NaN), 4);
  assert.ok(Number.isFinite(shapeNan.area));
  const badBeat = scoreBeat(new Float32Array([Number.NaN, 0.5, -0.5]), null);
  assert.ok(badBeat.pts.every((v) => Number.isFinite(v)));

  const hs = createEngineState();
  pushSample(hs, 70, 50, Number.NaN);
  assert.equal(hs.traj.length, 0);
  pushSample(hs, 70, 50, 10000);
  assert.equal(hs.traj.length, 1);
  assert.equal(hs.phaseSince, 10000);
  pushSample(hs, 72, 48, 5000);
  assert.ok(Number.isFinite(hs.phaseSince) && hs.traj.length >= 1);
  const csv = episodesToCsv([
    {
      id: 'ep1',
      startedAt: Number.NaN,
      peakAt: 15000,
      endedAt: 20000,
      manual: false,
      points: [{ t: 10000, hr: 70, hrv: 50 }],
      metrics: {
        baseHr: 70,
        baseHrv: 50,
        peakHr: 70,
        nadirHrv: 50,
        rise: 0,
        hrr30: null,
        hrr60: null,
        hrTau: null,
        hrvTau: null,
        hrvRecovery: null,
        elasticity: 1,
        lagIndex: 0,
        signedHysteresisArea: 0,
        durationLoadS: 0,
        durationRecoveryS: 0
      }
    }
  ]);
  assert.ok(csv.startsWith('started_iso,') && !csv.includes('NaN'));
});

// ===========================================================================
// WAVE 3: Hardware Protocols, Worker/Pipeline Resets, PPG & Storage
// ===========================================================================
test('Wave 3: Polar PMD parsers reject malformed frames, RLE bombs, non-zero errors, and +3600s clock jumps', () => {
  // BLE 0x2A37 truncated packet bounds check
  const shortBle = new DataView(new ArrayBuffer(2));
  shortBle.setUint8(0, 0x11); // 16-bit HR + RR bits set, insufficient bytes
  shortBle.setUint8(1, 70);
  const bleRes = parseBleHeartRatePacket(shortBle);
  assert.ok(Number.isFinite(bleRes.bpm) && Array.isArray(bleRes.rrs));

  // ACC frame with huge repeat count / wrong baseType must respect MAX_PMD_ACC_SAMPLES
  const accBomb = new DataView(new ArrayBuffer(20));
  accBomb.setUint8(0, 0x02); // ACC
  accBomb.setUint8(9, 0x80); // delta frame
  accBomb.setUint8(16, 250); // huge sample count request
  const clock = new PolarClockSync();
  const parsedAcc = parsePolarAccPacket(accBomb, 10000, 200, clock);
  assert.ok(parsedAcc.length <= 512);

  // Non-zero ECG frame type rejected cleanly
  const badEcg = new DataView(new ArrayBuffer(16));
  badEcg.setUint8(0, 0x00);
  badEcg.setUint8(9, 0x7f); // invalid frameType
  const parsedEcg = parsePolarEcgPacket(badEcg, 10000, 130, clock);
  assert.equal(parsedEcg.length, 0);

  // +3600s forward host clock jump re-anchors PolarClockSync instead of reporting permanent future skew
  clock.align(BigInt(1_000_000_000), 1000);
  const jumped = clock.align(BigInt(1_100_000_000), 1000 + 3_600_000);
  assert.ok(jumped !== null && Math.abs(jumped.hostEndMs - (1000 + 3_600_000)) < 5000);

  // Non-zero PMD response errorCode returns null
  const errResp = new Uint8Array([0xf0, 0x01, 0x00, 0x01, 0x00]); // errorCode=0x01
  assert.equal(buildStartCommandFromSettings(0x00, errResp, { 0: 130 }), null);
});

test('Wave 3: RR-only downgrade, worker/singleton reset, 120 FPS PPG, and corrupt localStorage loaders', () => {
  const pipeState = createBeatPipelineState();
  resetBentovCache();
  resetSharedHwTime();

  // Populate multi-sensor telemetry first
  const accSamples = Array.from({ length: 128 }, (_, i) => ({
    x: Math.sin(i * 0.2) * 10,
    y: Math.cos(i * 0.2) * 10,
    z: 980,
    t: 10000 + i * 5
  }));
  const defaultVoice = { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 } as any;
  const p1 = runBeatPipeline(pipeState, {
    rrBuffer: makeSineRr(60, 62, 70, 0.1),
    bpm: 62,
    userAge: 35,
    tuningSystem: '432Hz' as any,
    rawEcgBuffer: [],
    voiceMetrics: defaultVoice,
    accSnapshot: accSamples,
    telemetryMeta: { ecgSampleRate: 0, accSampleRate: 200 }
  });
  assert.ok(p1);

  // Downgrade to RR-only with zero ACC samples and zero rate -> should clear stale acc/kinematic cleanly
  resetBeatPipelineState(pipeState);
  const p2 = runBeatPipeline(pipeState, {
    rrBuffer: makeSineRr(60, 62, 70, 0.1),
    bpm: 62,
    userAge: 35,
    tuningSystem: '432Hz' as any,
    rawEcgBuffer: [],
    voiceMetrics: defaultVoice,
    accSnapshot: [],
    telemetryMeta: { ecgSampleRate: 0, accSampleRate: 0 }
  });
  assert.ok(p2 && p2.diagnostics.accTotalPower === 0 && p2.diagnostics.postureAngle === 0);

  // PPG ROI + bus backward clock jump + 120 FPS pulsatile SQI + single-flick rejection
  const roi = extractOpticalRoiPpg(new Uint8ClampedArray([255, 100, 80, 255, 200, 50, 40, 255]));
  assert.ok(Number.isFinite(roi.invertedPpg) && Number.isFinite(roi.redness));

  clearPpgBus();
  pushPpgSample(0.5, 5000);
  pushPpgSample(0.6, 5010);
  pushPpgSample(0.4, 2000); // > 1000ms backward jump clears old buffer
  const ppgWin = readPpgWindow(4000);
  assert.equal(ppgWin.t.length, 1);

  const hemo = new HemodynamicAnalyzer();
  for (let i = 0; i < 360; i++) {
    const t = i / 120;
    const val = 80 + 18 * Math.sin(2 * Math.PI * 1.0 * t); // crisp 60 BPM @ 120 FPS
    hemo.processPPG(val, 1000 + t * 1000, 0.85);
  }
  const hRes = hemo.compute(60);
  assert.ok(hRes.ppgSignalQuality > 50, `expected 120 FPS pulsatile PPG SQI > 50, got ${hRes.ppgSignalQuality}`);

  const flickHemo = new HemodynamicAnalyzer();
  for (let i = 0; i < 180; i++) {
    const pulse = i === 90 ? 180 : 80; // single isolated artifact spike
    flickHemo.processPPG(pulse, 1000 + i * 33.3, 0.85);
  }
  const fRes = flickHemo.compute(60);
  assert.notEqual(fRes.cameraState, 'MEASURING');

  // ZeroPoint + EcgProcessor + Bentov NaN resilience
  const zp = new ZeroPointAnalyzer();
  zp.processSample(Number.NaN, 1000);
  assert.ok(Number.isFinite(zp.currentMetrics.zero_score));
  const ecg = new EcgProcessor(130);
  ecg.ingest([{ i: 0, v: Number.NaN, hwT: 1000 }, { i: 1, v: 0.2, hwT: 1008 }]);
  const bentov = analyzeBentovStandingWave([{ x: Number.NaN, y: 0, z: 980, t: 1000 }], 4.0);
  assert.ok(Number.isFinite(bentov.spectralPurity) && Number.isFinite(bentov.peakFreqHz));

  // Corrupt localStorage JSON & CSV export with bad timestamps
  memStorage.set('heartapp_chronobiology_epochs_v1', '{bad-json');
  assert.deepEqual(loadChronobiologyEpochs(), []);
  memStorage.set('heart_app_coherence_memory_v1', JSON.stringify([{ id: 'x', timestamp: 'bad', durationSec: 'bad' }]));
  assert.doesNotThrow(() => {
    const recs = loadCoherenceSessions();
    assert.ok(Array.isArray(recs));
    buildCoherenceCsv([{ id: 'bad', timestamp: Number.NaN } as any]);
  });
});

// ===========================================================================
// WAVE 4: Web Audio Spec, Backpressure, Voice Explosion & LM-005 Arbiter Gating
// ===========================================================================
test('Wave 4: Heartbeat scheduler caps BLE burst horizon, mod matrix rejects NaN depth, and soundscape survives mid-curve stop', async () => {
  let lastSec = 0;
  let now = 1.0;
  for (let i = 0; i < 12; i++) {
    const res = computeHeartbeatScheduleTimes({
      now,
      lastScheduledSec: lastSec,
      rrIntervalsMs: [820, 810, 830, 800],
      bpm: 73
    });
    lastSec = res.nextLastScheduledSec;
    now += 0.0004;
  }
  assert.ok(lastSec - now < 1.5, `expected bounded BLE burst horizon < 1.5s, got ${lastSec - now}`);

  const modOut = computeClampedModMatrixOffsets(
    [
      { source: 'coherence', target: 'harmonic_bloom', depth: Number.NaN },
      { source: 'mayer_lock', target: 'shimmer_send', depth: Number.POSITIVE_INFINITY },
      { source: 'off', target: 'filter_openness', depth: 0 }
    ],
    { coherence: 0.9, mayer_lock: 0.9 },
    false,
    1.0
  );
  assert.ok(Number.isFinite(modOut.harmonic_bloom) && Number.isFinite(modOut.shimmer_send));

  // BiofeedbackSampleEngine setValueCurveAtTime stop during active curve must not orphan src
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => new ArrayBuffer(128)
  });
  const ctx = new MiniAudioContext();
  const bse = new BiofeedbackSampleEngine();
  bse.attach(ctx as any, ctx.createGain() as any, ctx.createGain() as any, ctx.createGain() as any);
  bse.setBreathTrack('ocean_surf.mp3');
  await new Promise((r) => setTimeout(r, 25));
  const deck = (bse as any).breathSlot.decks[0]?.src as MiniSourceNode | undefined;
  ctx.currentTime += 0.1; // inside 0.45s fade-in curve
  bse.setBreathTrack(null);
  assert.equal(deck?.stopped, true);
  bse.detach();
});

test('Wave 4: Sensory binaural preempts/mutes Alien binaural and blind-lock/mute/preset switches respect LM-005 caps', async () => {
  audioArbiter.setMuted(false);
  audioArbiter.setBlindTrialLock('reg-test', false);
  alienAudioEngine.start('horizon');

  // Dual binaural coexistence check
  alienAudioEngine.updateConfig({ binauralMode: 'theta_45', binauralDepth: 1.0 });
  sensoryCueEngine.startOrUpdateBinaural('reg-lab', 144, 7.0);
  const binGain = (alienAudioEngine as any).binGain;
  assert.ok(binGain.gain.value <= 0.01, `expected alien binGain muted when external binaural active, got ${binGain.gain.value}`);
  sensoryCueEngine.stopBinaural('reg-lab');

  // Master mute blocks scheduled tones & binaural start
  audioArbiter.setMuted(true);
  sensoryCueEngine.startOrUpdateBinaural('reg-muted', 144, 7.0);
  assert.equal(sensoryCueEngine.isBinauralActive('reg-muted'), false);
  audioArbiter.setMuted(false);

  // Restart & verify channel-off gates, blind-lock, unclamped inputs, and preset voice cap
  alienAudioEngine.start('horizon');
  const ctx = (alienAudioEngine as any).ctx as MiniAudioContext;
  alienAudioEngine.updateConfig({
    syncTimbre: 'off',
    syncVolume: 0,
    turnaroundTimbre: 'off',
    turnaroundVolume: 0,
    heartbeatVolume: 1.0
  });
  assert.ok(((alienAudioEngine as any).syncWetGate.gain.value ?? 1) <= 0.001);
  assert.ok(((alienAudioEngine as any).turnaroundWetGate.gain.value ?? 1) <= 0.001);

  // Extreme stillness / accuracy values stay gain-bounded
  alienAudioEngine.setMode('pulse');
  const nodesBeforeHb = ctx.allNodes.length;
  alienAudioEngine.onHeartbeat('horizon', 1.0, 1.0, 100);
  alienAudioEngine.triggerInteroStarChime(100);
  for (let i = nodesBeforeHb; i < ctx.allNodes.length; i++) {
    const n = ctx.allNodes[i] as any;
    if (n.kind === 'GainNode') {
      assert.ok(n.gain.maxScheduled <= 1.2, `expected bounded linear cue gain <= 1.2, got ${n.gain.maxScheduled}`);
    }
  }
  alienAudioEngine.setMode('chimes');

  // Rapid 25 preset switches must evict superseded sources instead of stacking hundreds of active nodes
  for (let i = 0; i < 25; i++) {
    const preset = ALL_SOUND_MIX_PRESETS[i % ALL_SOUND_MIX_PRESETS.length];
    alienAudioEngine.updateConfig({
      ...applyPresetToConfig(alienAudioEngine.getConfig(), preset),
      ambientMusicEnabled: true,
      ambientMusicVolume: 0.9
    });
    alienAudioEngine.update({
      chamber: 'horizon',
      bpm: 64,
      breathVal: 0.5,
      breathPhaseRad: 1.0,
      coherence: 0.85,
      mayerLock: 0.85,
      alphaT: 1.0,
      distEn: 0.7,
      pip: 50,
      stillness: 0.8,
      consonance: 0.9,
      harmonicRatio: 1.5,
      dyadicPlv: 0.8,
      neuroCap: 0.8,
      pacerActive: true,
      signalQualityGate: 1.0
    });
    ctx.currentTime += 0.001;
  }
  const activeSources = ctx.allNodes.filter(
    (n) => n instanceof MiniSourceNode && n.started && !n.disconnected
  );
  assert.ok(activeSources.length <= 120, `expected bounded active sources <= 120, got ${activeSources.length}`);

  alienAudioEngine.stop();
  await new Promise((r) => setTimeout(r, 520));
});

// ===========================================================================
// PASS 3: Secondary DSP Finite Guards & CSV Formula Neutralization
// ===========================================================================
test('Pass-3 defensive hardening: secondary DSP NaN/Infinity guards and CSV formula neutralization', () => {
  const allNan = Array.from({ length: 80 }, () => Number.NaN);
  const allInf = Array.from({ length: 80 }, () => Number.POSITIVE_INFINITY);
  const interleaved = Array.from({ length: 80 }, (_, i) =>
    i % 4 === 0 ? Number.NaN : i % 4 === 2 ? Number.POSITIVE_INFINITY : 880 + (i % 5) * 12
  );

  for (const series of [allNan, allInf, interleaved]) {
    const hdig = computeHdigPointProcess(series);
    const pb = computePorgesBohrerRsa(series);
    const qtvi = computeQtvi(series, series);
    const maestri = computeMaestriNonlinear(series, Number.NaN);
    const atrec = computeAtrecOscillations(series);

    for (const obj of [hdig, pb, qtvi, maestri, atrec]) {
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'number') {
          assert.ok(Number.isFinite(v), `expected finite ${k}, got ${v}`);
        }
      }
    }
  }

  assert.equal(computeHdigPointProcess(allNan).ready, false);
  assert.equal(computePorgesBohrerRsa(allNan).ready, false);
  assert.equal(computeQtvi(allNan, allNan).ready, false);
  assert.equal(computeMaestriNonlinear(allNan).ready, false);

  const tangents = monotoneTangents([0, 1, 2], [1, Number.NaN, 3], 3);
  for (let i = 0; i < tangents.length; i++) {
    assert.ok(Number.isFinite(tangents[i]), `monotoneTangents[${i}] non-finite`);
  }
  assert.ok(Number.isFinite(sampleMonotoneCubic([1, Number.NaN, 3, Number.POSITIVE_INFINITY], 1.5)));
  assert.equal(sampleMonotoneCubic([1, 2, 3], Number.NaN), 0);

  const smoothed = smoothGaussian1D([1, Number.NaN, Number.POSITIVE_INFINITY, 4, 5], 1.4);
  for (let i = 0; i < smoothed.length; i++) {
    assert.ok(Number.isFinite(smoothed[i]), `smoothGaussian1D[${i}] non-finite`);
  }

  const geoCsv = geoHrvJournalToCsv([
    {
      id: 'g1',
      t: 1700000000000,
      kp: 4.3,
      gScale: 1,
      bz: -4.2,
      windSpeed: 420,
      coherence: 74,
      rmssd: 48,
      vlfPct: 22,
      schumann: 7.83,
      source: 'NOAA_LIVE',
      auto: true,
      note: "=cmd|'/C calc'!A0"
    },
    {
      id: 'g2',
      t: 1700000060000,
      kp: 2.0,
      gScale: 0,
      bz: -1.5,
      windSpeed: 350,
      coherence: 80,
      rmssd: 55,
      vlfPct: 18,
      schumann: 7.83,
      source: 'CACHED',
      auto: false,
      note: '@SUM(A1:A5)'
    }
  ]);
  assert.ok(geoCsv.includes(",-4.2,"), 'negative telemetry number must stay unprefixed');
  assert.ok(geoCsv.includes("'=cmd|'/C calc'!A0"), 'leading = formula must be neutralized');
  assert.ok(geoCsv.includes("'@SUM(A1:A5)"), 'leading @ formula must be neutralized');

  const cohCsv = buildCoherenceCsv([
    {
      id: 'c1',
      timestamp: 1700000000000,
      circadianBucket: 'MORNING',
      bpm: 62,
      rmssd: 48,
      coherenceScore: 81,
      syntropyIndex: 76,
      breathCadenceBpm: 6.0,
      note: '-1+1'
    },
    {
      id: 'c2',
      timestamp: 1700000060000,
      circadianBucket: 'EVENING',
      bpm: 60,
      rmssd: 52,
      coherenceScore: 84,
      syntropyIndex: 79,
      breathCadenceBpm: 5.5,
      note: '+cmd|calc'
    }
  ]);
  assert.ok(cohCsv.includes("'-1+1"), 'leading - formula must be neutralized');
  assert.ok(cohCsv.includes("'+cmd|calc"), 'leading + formula must be neutralized');
});

// ===========================================================================
// PASS 4: Remaining CSV Exporters & spectralAudio NaN Display Guards
// ===========================================================================
test('Pass-4 defensive hardening: CSV exporters guard invalid timestamps, non-finite numbers, and formula prefixes, and spectralAudio guards NaN peakFreqHz', () => {
  const noNaNTokens = (csv: string, name: string) => {
    assert.ok(!/\bNaN\b|\bInfinity\b/.test(csv), `${name} must never emit literal NaN or Infinity`);
  };

  noNaNTokens(
    buildLensCsv(
      [{ t: Number.NaN, pas: Number.NaN, pip: 40, pss: Number.POSITIVE_INFINITY } as any, { t: 9e20, pas: 10, pip: 42, pss: 20 } as any],
      { metrics: { nBeats: 50, pas: 10, pip: 40, pss: 20, ials: 0.4 }, windowRmssd: 35, validEpochPct: 90 } as any,
      '5M' as any
    ),
    'buildLensCsv'
  );
  const resCsv = formatResilienceLogCsv([
    { ts: Number.NaN, ci: Number.NaN, meanSe: 1.2, persistence: -0.25, beats: 60, auto: true } as any,
    { ts: 9e20, ci: 0.6, meanSe: Number.POSITIVE_INFINITY, persistence: null, beats: 60, auto: false } as any
  ]);
  noNaNTokens(resCsv, 'formatResilienceLogCsv');
  assert.ok(resCsv.includes(',-0.250,'), 'negative persistence numeric slope must remain unprefixed');

  noNaNTokens(
    formatSeismicCsv(
      [{ tMs: Number.NaN, valvePct: 50, stillness: Number.NaN, consistency: 70, ivctMs: 30, lvetMs: 280, pepMs: 90, pepLvetRatio: Number.NaN, bpm: 64 } as any],
      'SIMULATOR' as any,
      'SCG' as any
    ),
    'formatSeismicCsv'
  );
  noNaNTokens(
    buildSpectralCsv(
      { takenAt: 9e20, windowSec: 60, dataSec: 60, segments: 1, artifacts: 0, artifactPct: 0, freqs: [0.1], psd: [10], summary: { vlf: 1, lf: 5, hf: 4, total: 10, lfHf: 1.25, lfNu: 55, hfNu: 45, peakFreq: 0.1, peakPower: 8, coherenceRatio: 0.7, peakShare: 0.6, peakFwhm: 0.02 } } as any,
      { provenance: 'MODEL', sqiGated: false }
    ),
    'buildSpectralCsv'
  );
  noNaNTokens(
    formatSnapshotsCsv([
      { id: 's1', timestamp: Number.NaN, syntropyIndex: 60, netNegentropy: 0.5, alpha1: 1, alpha2: 0.9, sampEn: 1.2, regime: 'HARMONIC', windowSec: 60, ephemeral: true, note: '=cmd|calc' } as any
    ]),
    'formatSnapshotsCsv'
  );
  noNaNTokens(
    formatTrialsCsv([
      { timestamp: 9e20, mode: 'BREATH', targetSec: 10, objectiveSec: Number.NaN, ratio: 1.0, psiDeg: Number.POSITIVE_INFINITY, meanCoherence: 75, meanPurity: 80, sqiDegraded: false, pacedBreathing: true, respBpm: 6.0 } as any
    ] as any),
    'formatTrialsCsv'
  );
  noNaNTokens(
    formatVascularCsv([
      { ts: Number.NaN, pat: 200, ptt: 140, pwv: 6.2, sqi: 85, calibrated: false, sys: 0, dia: 0, pepMeasured: false, source: 'HARDWARE' } as any
    ] as any),
    'formatVascularCsv'
  );
  noNaNTokens(
    buildRecurrenceCsv({
      settings: { m: 3, tau: 2, eps: 10, lMin: 2, vMin: 2 } as any,
      result: { n: 50, beats: 60, eps: 10, rec: 10, det: 50, lMean: 3, lmax: 5, entr: 1, lam: 60, tt: 3, vmax: 4, rr: [800, 810] } as any,
      surrogate: { detMean: 40, detSd: 5, detZ: 2, lamZ: 1, detP: 0.02, lamP: 0.2 } as any,
      enrichment: { divergence: 0.2, trappingIndex: 0.1, rqaRatio: 5 } as any,
      effectiveState: 'COHERENT' as any,
      trend: [{ t: Number.NaN, det: Number.NaN, lam: 60, rec: 10 } as any],
      sqiGated: false,
      artifactRate: 0
    }),
    'buildRecurrenceCsv'
  );

  noNaNTokens(
    buildBioinfoCarrierCsv(
      [{ srcT: Number.NaN, rr: Number.NaN, qrs: 90, qt: null, pep: null, lvet: null, pat: null, ptt: null, twist: Number.NaN } as any],
      'ECG_LIVE' as any
    ),
    'buildBioinfoCarrierCsv'
  );
  noNaNTokens(
    formatCarrierCsv(
      { count: 1, timesMs: [0], timesSecRel: [Number.NaN], rawAmps: [Number.POSITIVE_INFINITY], smoothAmps: [0.5], edrFit: null } as any,
      { sourceMode: 'ECG' as any, edrBpm: Number.NaN, jitterPct: 0, rsaCoupling: 0.5 }
    ),
    'formatCarrierCsv'
  );

  const diagCsv = buildDiagnosticsCsv({
    timestamp: '=cmd|calc',
    sourceMode: 'SIMULATOR' as any,
    isSimulating: true,
    sqiTier: 'CLEAN' as any,
    epochRejected: false,
    rows: [
      { category: 'C', section: 'S', label: '=cmd|calc', val: '--', unit: '', provenance: 'MODEL', status: 'typical', desc: '-2.5 ms' } as any,
      { category: 'C', section: 'S', label: 'BadNum', val: 'NaN', unit: '', provenance: 'MODEL', status: 'typical', desc: 'safe' } as any
    ]
  });
  noNaNTokens(diagCsv, 'buildDiagnosticsCsv');
  assert.ok(diagCsv.includes('"\'=cmd|calc"'), 'diagnostics CSV must neutralize formula prefix');
  assert.ok(diagCsv.includes('"--"') && diagCsv.includes('"-2.5 ms"'), 'diagnostics CSV must preserve -- and signed unit values');

  noNaNTokens(
    buildSessionRecordingCsv({
      keys: ['=cmd|calc'],
      samples: [{ t: '=cmd|calc', source: 'SIMULATOR' as any, sqiValid: true, bpm: Number.NaN, values: { '=cmd|calc': '=cmd|calc' } }]
    }),
    'buildSessionRecordingCsv'
  );

  const dnaCsv = serializeSnapshotsToCsv([
    {
      timestamp: '2026-12-01T00:00:00Z',
      dataSource: '=cmd|calc',
      sqiClean: true,
      fundamentalHz: Number.NaN,
      integerLock: 0,
      phiLock: 0,
      controlLock: 0,
      phiAdvantage: 0,
      phiZScore: -0.45,
      phiPValue: 0.2,
      couplingIndex: 0.5,
      fundamentalSnr: 10,
      peakPowerFraction: 0.3,
      measuredPhiRatio: 1.618,
      peakQuefrency: 1.0,
      coherence: 80,
      dominantMode: 'PHI',
      confidence: 0.9
    } as any
  ]);
  noNaNTokens(dnaCsv, 'serializeSnapshotsToCsv');
  assert.ok(dnaCsv.includes("'=cmd|calc"), 'heart_dna CSV must neutralize formula prefix');
  assert.ok(dnaCsv.includes(',-0.45,'), 'heart_dna CSV must preserve negative z-score');

  assert.doesNotThrow(() => {
    spectralCoherenceAudio.update({ coherenceNorm: 0.75, peakFreqHz: Number.NaN });
  });
});
