import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { SeismicAnalyzer } from '../services/seismicDsp.ts';
import { BioSimEngine, SIM_PRESET_PROFILES } from '../services/simulationEngine.ts';
import type { SimPreset } from '../types.ts';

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
  }
  return { ecg: ecg.analyze(), chest: chest.updateEnsemble('ECG_GATED', ecg.peaks.map(p => p.trueT ?? p.t)) };
}

describe('the demo heart', () => {
  for (const preset of Object.keys(SIM_PRESET_PROFILES) as SimPreset[]) {
    test(`${preset} beats like a real resting heart`, () => {
      const { ecg, chest } = read(preset);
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
