import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TwaAnalyzer } from '../services/twaAnalyzer.ts';
import { loadH10Recording } from './helpers/h10Replay.ts';
import { syntheticEcg, type SyntheticEcg } from './helpers/syntheticEcg.ts';

/** The analyzer's verdict once a second while it tracks. */
function verdicts(samples: Pick<SyntheticEcg['samples'][number], 'v' | 'hwT'>[]) {
  const twa = new TwaAnalyzer();
  const out: { verdict: string; deltaUv: number }[] = [];
  samples.forEach((s, i) => {
    twa.processSample(s.v, s.hwT);
    if (i % 130 !== 0) return;
    const m = twa.getMetrics(s.hwT);
    if (m.status === 'TRACKING') out.push({ verdict: String(m.verdict), deltaUv: m.deltaUv ?? 0 });
  });
  return out;
}

const share = (v: { verdict: string }[], name: string) => v.filter(x => x.verdict === name).length / v.length;
const odd = (beat: number) => (beat % 2 === 0 ? 1 : -1);
const rrMs = (beat: number) => 860 * (1 + 0.03 * Math.sin(beat * 1.24) + 0.008 * Math.sin(beat * 2.9));

describe('every-other-beat pattern', () => {
  test('noise alone is never called a pattern', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const v = verdicts(syntheticEcg({ beats: 260, rrMs, noiseMv: seed % 2 ? 0.01 : 0.025, seed }).samples);
      assert.ok(v.length > 100);
      assert.equal(share(v, 'DETECTED'), 0, `seed ${seed}`);
    }
  });

  test('a real 20 µV alternation is found and measured', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const v = verdicts(syntheticEcg({ beats: 200, rrMs, tMv: b => 0.3 + 0.01 * odd(b), seed }).samples);
      const found = v.filter(x => x.verdict === 'DETECTED');
      assert.ok(found.length > 0.4 * v.length, `seed ${seed}: found in ${found.length} of ${v.length} readings`);
      const size = found.reduce((s, x) => s + x.deltaUv, 0) / found.length;
      assert.ok(Math.abs(size - 20) < 6, `seed ${seed}: 20 µV reads ${size.toFixed(1)}`);
    }
  });

  test('a chest that moves on every second beat is called that, not a pattern in the recovery wave', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const v = verdicts(
        syntheticEcg({ beats: 200, rrMs, rMv: b => 1.2 * (1 + 0.08 * odd(b)), tMv: b => 0.3 * (1 + 0.08 * odd(b)), seed }).samples
      );
      assert.equal(share(v, 'DETECTED'), 0, `seed ${seed}`);
      assert.ok(share(v, 'WHOLE_BEAT') > 0.4, `seed ${seed}: whole beat in ${(100 * share(v, 'WHOLE_BEAT')).toFixed(0)}%`);
    }
  });

  test('four real recordings show no pattern', () => {
    for (const name of ['rest', 'run', 'run-poor-contact', 'sleep-dropout']) {
      const rec = loadH10Recording(name);
      const v = verdicts(rec.tNs.map((ns, i) => ({ v: rec.uV[i] / 1000, hwT: Number(ns / 1000n) / 1000 })));
      assert.equal(share(v, 'DETECTED'), 0, name);
    }
  });
});
