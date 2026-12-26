import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { computeQtvi } from '../services/advancedNeurocardiologyDsp.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { loadH10Recording } from './helpers/h10Replay.ts';
import { inPackets, syntheticEcg, type SyntheticEcg } from './helpers/syntheticEcg.ts';

/** Every QT variability reading of a session, one each 2.2 s, and the beats behind the last one. */
function readQt(samples: SyntheticEcg['samples']) {
  const proc = new EcgProcessor(130);
  const readings: ReturnType<typeof computeQtvi>[] = [];
  let packets = 0;
  inPackets(samples, ring => {
    proc.ingest(ring);
    if (++packets % 4 !== 0) return;
    proc.analyze();
    const h = proc.getQtHistory();
    readings.push(computeQtvi(h.qt, h.rr, h.err));
  });
  return { readings, last: proc.getQtHistory() };
}

const variance = (a: number[]): number => {
  const mean = a.reduce((x, y) => x + y, 0) / a.length;
  return a.reduce((x, y) => x + (y - mean) ** 2, 0) / (a.length - 1);
};
/** Breathing and a little scatter move the beat timing, as at rest. */
const restingRr = (beat: number) => 950 * (1 + 0.04 * Math.sin(beat * 1.45) + 0.012 * Math.sin(beat * 2.71));
const recorded = (name: string): SyntheticEcg['samples'] => {
  const rec = loadH10Recording(name);
  return rec.tNs.map((ns, i) => {
    const t = Number(ns / 1000n) / 1000;
    return { i: t, v: rec.uV[i] / 1000, hwT: t };
  });
};

describe('QT of single beats', () => {
  test('a steady QT never reads as unsteady, however noisy the strap', () => {
    for (const noiseMv of [0.01, 0.025, 0.05]) {
      const observed: number[] = [];
      const predicted: number[] = [];
      for (let seed = 1; seed <= 4; seed++) {
        const { readings, last } = readQt(syntheticEcg({ beats: 130, rrMs: restingRr, noiseMv, seed }).samples);
        const wrong = readings.filter(r => r.riskBand === 'ELEVATED' || r.riskBand === 'BORDERLINE').length;
        assert.equal(wrong, 0, `${noiseMv * 1000} µV of noise, seed ${seed}: ${wrong} readings call it unsteady`);
        observed.push(variance(last.qt));
        predicted.push(last.err.reduce((s, e) => s + e * e, 0) / last.err.length);
      }
      const ratio = observed.reduce((a, b) => a + b) / predicted.reduce((a, b) => a + b);
      assert.ok(ratio > 0.4 && ratio < 1.8, `${noiseMv * 1000} µV: the noise is ${ratio.toFixed(2)} times the prediction`);
    }
  });

  test('a QT that really varies is measured', () => {
    const { readings } = readQt(
      syntheticEcg({ beats: 130, rrMs: restingRr, qtMs: b => 390 + 11.3 * Math.sin(b * 1.7), seed: 5 }).samples
    );
    const last = readings[readings.length - 1];
    assert.equal(last.ready, true);
    const spread = Math.sqrt(last.qtVarMs2);
    assert.ok(Math.abs(spread - 8) < 1.6, `an 8 ms spread reads ${spread.toFixed(1)} ms`);
  });

  test('real recordings: normal at rest, and running is not called unsteady', () => {
    const rest = readQt(recorded('rest')).readings.filter(r => r.ready);
    const normal = rest.filter(r => r.riskBand === 'NORMAL').length;
    assert.ok(rest.length > 50 && normal >= 0.95 * rest.length, `${normal} of ${rest.length} resting readings are normal`);
    const run = readQt(recorded('run')).readings;
    const wrong = run.filter(r => r.riskBand === 'ELEVATED').length;
    assert.equal(wrong, 0, `${wrong} running readings say elevated`);
  });
});
