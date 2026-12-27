/** Numbers read off every single beat, on the real Polar H10 recordings (tests/fixtures/polar-h10/README.md). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { reconstructBeatsKamath } from '../services/beatReconstruction.ts';
import { countOddShapes } from '../services/loopDsp.ts';
import { forecastNextBeat } from '../services/oracle.ts';
import { BioSimEngine } from '../services/simulationEngine.ts';
import { loadH10Recording, SAMPLES_PER_PACKET } from './helpers/h10Replay.ts';

const reference: Record<string, number[]> = JSON.parse(
  readFileSync(new URL('./fixtures/polar-h10/reference-rpeaks.json', import.meta.url), 'utf8')
);
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Feeds the ECG in packets and looks at the last 30 beats every four and a half seconds. */
function watchBeats(samples: { i: number; v: number }[]) {
  const ecg = new EcgProcessor(130);
  const odd: number[] = [];
  const cancelled: number[] = [];
  for (let n = 0, packet = 0; n < samples.length; n += SAMPLES_PER_PACKET, packet++) {
    ecg.ingest(samples.slice(Math.max(0, n - 200), n + SAMPLES_PER_PACKET));
    if (packet < 50 || packet % 8 !== 0) continue;
    odd.push(countOddShapes(ecg.t, ecg.ana, ecg.peaks).odd);
    cancelled.push(ecg.analyze().template?.cancelled ?? 0);
  }
  return { odd, cancelled };
}

const recorded = (name: string) => {
  const { tNs, uV } = loadH10Recording(name);
  return tNs.map((t, k) => ({ i: Number(t - tNs[0]) / 1e6, v: uV[k] / 1000 }));
};

test('only beats with another shape are counted as odd', () => {
  const rest = watchBeats(recorded('rest'));
  assert.ok(Math.max(...rest.odd) <= 1, `rest: ${rest.odd}`);
  // Noise on a run makes the S wave of single beats deeper than R; that must not turn them upside down
  const run = watchBeats(recorded('run'));
  assert.ok(median(run.odd) <= 2 && Math.max(...run.odd) <= 6, `run: ${run.odd}`);
  // The more alike the beats are, the more of a beat disappears against the average one
  assert.ok(median(rest.cancelled) > 0.92, `rest: ${median(rest.cancelled)}`);
  assert.ok(median(run.cancelled) > 0.4 && median(run.cancelled) < 0.85, `run: ${median(run.cancelled)}`);
});

test('the extra beat of the skipped-beats demo is the one that is found', () => {
  const heart = new BioSimEngine(130, 'PVC_ECTOPIC_STRESS');
  heart.warmUp(30);
  const samples = Array.from({ length: 130 * 90 }, (_, k) => ({ i: (k * 1000) / 130, v: heart.nextSample(1 / 130).voltage }));
  const { odd } = watchBeats(samples);
  assert.ok(Math.min(...odd) >= 1 && Math.max(...odd) <= 2, `${odd}`);
});

test('the next-beat forecast beats "same as the last beat", and nine beats in ten land in its window', () => {
  for (const [name, peaks] of Object.entries(reference)) {
    const raw = peaks.slice(1).map((t, k) => t - peaks[k]);
    const rr = reconstructBeatsKamath(raw.filter(v => v > 280 && v < 2200)).nnIntervals;
    let miss = 0;
    let missOfLast = 0;
    let inside = 0;
    for (let k = 40; k < rr.length; k++) {
      const f = forecastNextBeat(rr.slice(0, k));
      miss += Math.abs(f.nextBeatMs - rr[k]);
      missOfLast += Math.abs(rr[k - 1] - rr[k]);
      if (rr[k] >= f.ci90LowMs! && rr[k] <= f.ci90HighMs!) inside++;
    }
    assert.ok(miss < missOfLast, `${name}: ${miss} against ${missOfLast}`);
    const share = inside / (rr.length - 40);
    assert.ok(share > 0.86 && share < 0.94, `${name}: ${share}`);
  }
});
