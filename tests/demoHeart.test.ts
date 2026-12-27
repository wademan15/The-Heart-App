import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { attachEcgOnBeat, createBeatPipelineState, runBeatPipeline } from '../services/beatPipeline.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { SeismicAnalyzer } from '../services/seismicDsp.ts';
import { BioSimEngine, SIM_PRESET_PROFILES } from '../services/simulationEngine.ts';
import type { SimPreset } from '../types.ts';
import { withSeed } from './helpers/seededRandom.ts';

/** A minute of the demo heart, read by the app's own ECG and valve instruments. */
function read(preset: SimPreset) {
  const heart = new BioSimEngine(200, preset);
  heart.warmUp(60);
  const ecg = new EcgProcessor(130);
  const chest = new SeismicAnalyzer();
  const start = 1_700_000_000_000;
  const ring: { i: number; v: number }[] = [];
  let motion: { t: number; x: number; y: number; z: number }[] = [];
  let sent = 0;
  for (let i = 0; i < 200 * 60; i++) {
    const t = start + i * 5;
    const s = heart.nextSample(1 / 200);
    motion.push({ t, ...s.acc });
    if (i * 5 >= sent * (1000 / 130)) {
      ring.push({ i: t, v: s.voltage });
      sent++;
    }
    if (i % 100 !== 99) continue;
    if (ring.length > 1300) ring.splice(0, 300);
    ecg.ingest(ring);
    chest.ingest(motion);
    motion = [];
    chest.updateSpectrogram(1);
    // The screen looks every half second too, and a faint closing valve that was found once stays
    chest.updateEnsemble('ECG_GATED', ecg.peaks.map(p => p.trueT ?? p.t));
  }
  return { ecg: ecg.analyze(), chest: chest.snapshot };
}

describe('the demo heart', () => {
  for (const preset of Object.keys(SIM_PRESET_PROFILES) as SimPreset[]) {
    test(`${preset} beats like a real resting heart`, () => {
      const { ecg, chest } = withSeed(1, () => read(preset));
      const within = (name: string, v: number | null, lo: number, hi: number) =>
        assert.ok(v !== null && v >= lo && v <= hi, `${name} ${v} outside ${lo}-${hi}`);
      within('PR', ecg.prMs, 130, 180);
      within('QRS', ecg.qrsMs, 70, 100);
      within('QTc', ecg.qtcFridericia, 380, 420);
      within('spark to valve opening', chest.pepMs, 30, 100);
      within('ejection', chest.lvetMs, 220, 340);
    });
  }
});

test('a tremor on another axis does not turn the valve instrument away from the heart', () => {
  // The valves push the chest outward on Z for 40 ms per beat; a 9 mG tremor shakes Y all the time.
  const chest = new SeismicAnalyzer();
  const beats = Array.from({ length: 60 }, (_, b) => 1_700_000_000_000 + 1000 + b * 900);
  let motion: { t: number; x: number; y: number; z: number }[] = [];
  for (let i = 0; i < 200 * 54; i++) {
    const t = 1_700_000_000_000 + i * 5;
    let z = 1;
    for (const r of beats) {
      const x = t - r;
      if (x < 0 || x > 500) continue;
      const tap = (at: number, size: number) => size * Math.exp(-(((x - at) / 9) ** 2)) * Math.cos((2 * Math.PI * (x - at)) / 50);
      z += tap(60, 0.018) + tap(350, 0.012);
    }
    motion.push({ t, x: 0, y: 0.009 * Math.sin((2 * Math.PI * 7.3 * t) / 1000), z });
    if (i % 100 !== 99) continue;
    chest.ingest(motion);
    motion = [];
    chest.updateSpectrogram(1);
  }
  const { pepMs } = chest.updateEnsemble('ECG_GATED', beats.filter(r => r < 1_700_000_054_000 - 600));
  assert.ok(pepMs !== null && Math.abs(pepMs - 60) <= 10, `valve opening at ${pepMs} ms instead of 60`);
});

/** A minute and a half of the demo heart through the app's own beat pipeline. */
function throughPipeline(preset: SimPreset) {
  const heart = new BioSimEngine(130, preset);
  heart.warmUp(60);
  const state = createBeatPipelineState();
  const rrBuffer: number[] = [];
  let lastBeat = 0;
  attachEcgOnBeat(state, t => {
    if (lastBeat > 0) rrBuffer.push(t - lastBeat);
    lastBeat = t;
  });
  const ring: { i: number; v: number }[] = [];
  let bpm = 60;
  for (let i = 0; i < 130 * 90; i++) {
    const t = 1_700_000_000_000 + (i * 1000) / 130;
    const s = heart.nextSample(1 / 130);
    bpm = s.bpm;
    ring.push({ i: t, v: s.voltage });
    state.kinematic.pushSample(t, s.acc.x, s.acc.y, s.acc.z);
    if (i % 65 !== 64) continue;
    if (ring.length > 1300) ring.splice(0, ring.length - 1300);
    state.ecgProc.ingest(ring);
  }
  state.lastEcgSampleWallMs = Date.now();
  return runBeatPipeline(state, {
    rrBuffer,
    bpm,
    userAge: 35,
    tuningSystem: 'JUST_INTONATION',
    rawEcgBuffer: ring.map(r => r.v),
    voiceMetrics: { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 },
    accSnapshot: [],
    poweredModules: { master_vagal_hub: true },
    telemetryMeta: {
      source: 'SIMULATOR', deviceName: 'demo', ecgSource: 'demo', ecgProtocol: 'demo', ecgSampleRate: 130,
      accSampleRate: 130, packetsPerSec: 50, batteryLevel: 100, hasBattery: false
    },
    cimvaBaseline: null,
    contextTags: null
  }).diagnostics;
}

test('a calm heart lands on the calm side of the compass and a racing one on the driven side', () => {
  for (const [preset, quadrant] of [
    ['RESONANCE_FLOW', 'RECIPROCAL_VAGAL'],
    ['VAGAL_RECOVERY', 'RECIPROCAL_VAGAL'],
    ['SYMPATHETIC_SURGE', 'RECIPROCAL_SYMPATHETIC']
  ] as const) {
    const d = throughPipeline(preset);
    // Counted from the start of the QRS. From the R peak it is 40 ms less, and every heart looks driven.
    const { pepMs } = SIM_PRESET_PROFILES[preset];
    assert.ok(Math.abs(d.pepLatency - pepMs) <= 12, `${preset}: PEP ${d.pepLatency} for ${pepMs}`);
    assert.equal(d.bivariateAutonomic?.quadrant, quadrant, `${preset}: drive ${d.bivariateAutonomic?.sympatheticAxis}`);
  }
});
