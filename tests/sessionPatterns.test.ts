import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSamples,
  circularLinear,
  circularPeak,
  findPatterns,
  permutationP,
  rank,
  rankBiserial,
  spearman,
  type PatternSample
} from '../services/sessionPatterns.ts';
import { getCosmicContext } from '../services/cosmicContext.ts';

const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('ranks share ties', () => assert.deepEqual(rank([10, 20, 20, 5]), [2, 3.5, 3.5, 1]));

test('Spearman matches the classic IQ and TV hours example', () => {
  const iq = [106, 100, 86, 101, 99, 103, 97, 113, 112, 110];
  const tv = [7, 27, 2, 50, 28, 29, 20, 12, 6, 17];
  close(spearman(iq, tv), -29 / 165);
});

test('circular-linear is 1 for a pure cosine and finds its peak', () => {
  const angles = Array.from({ length: 12 }, (_, i) => (i / 12) * 2 * Math.PI);
  const y = angles.map(a => 5 + 2 * Math.cos(a - 1));
  close(circularLinear(angles, y), 1);
  close(circularPeak(angles, y)!, 1);
  // Two full waves per cycle are orthogonal to one
  close(circularLinear(angles, angles.map(a => Math.cos(2 * a))), 0, 1e-7);
});

test('rank-biserial on fixed groups', () => {
  assert.equal(rankBiserial([4, 5, 6], [1, 2, 3]), 1);
  assert.equal(rankBiserial([1, 2, 3], [4, 5, 6]), -1);
  // 5 of 9 pairs favour a: 2 * 5 / 9 - 1
  close(rankBiserial([1, 4, 6], [2, 3, 5]), 1 / 9);
});

test('permutation p repeats with a seed and separates signal from none', () => {
  const x = Array.from({ length: 12 }, (_, i) => i);
  const p = permutationP(x, y => spearman(x, y), 7);
  assert.equal(p, permutationP(x, y => spearman(x, y), 7));
  assert.equal(p, 1 / 2001);
  const mixed = [5, 2, 9, 4, 11, 0, 7, 10, 1, 6, 3, 8];
  assert.ok(permutationP(mixed, y => spearman(x, y), 7) > 0.2);
});

const t0 = Date.UTC(2026, 10, 1, 12);
const sample = (i: number, outcome: number, kp: number | null, tags?: string[]): PatternSample => {
  const timestamp = t0 + i * 86400_000;
  return { outcome, timestamp, tags, context: { ...getCosmicContext(timestamp, 0), kp } };
};

test('a factor appears at 12 samples and not before', () => {
  const s = Array.from({ length: 12 }, (_, i) => sample(i, 4 - i * 0.1, i / 2));
  assert.equal(findPatterns(s.slice(1)).length, 0);
  const kp = findPatterns(s).find(r => r.factor === 'kp')!;
  assert.equal(kp.n, 12);
  close(kp.effect, -1);
  // A missing Kp drops that point rather than counting as zero
  assert.equal(findPatterns([...s.slice(1), sample(12, 3, null)]).some(r => r.factor === 'kp'), false);
});

test('tags compare only days where tags were used', () => {
  const s = Array.from({ length: 12 }, (_, i) => sample(i, i < 5 ? 2 + i * 0.01 : 4 + i * 0.01, null, i < 5 ? ['alcohol'] : ['training']));
  const untouched = Array.from({ length: 10 }, (_, i) => sample(20 + i, 9, null));
  const r = findPatterns([...s, ...untouched]).find(x => x.factor === 'tag:alcohol')!;
  assert.equal(r.n, 12);
  assert.equal(r.tagged, 5);
  assert.equal(r.effect, -1);
  assert.ok(r.medianDiff! < -2);
});

test('demo and tap sessions never become samples', () => {
  const base = { afterBalance: 70, beforeBalance: 50, restBalance: true, timestamp: t0 } as any;
  const sessions = ['demo', 'pulse_tap', 'hardware'].map(source => ({ ...base, source }));
  const gains = buildSamples('session_gain', sessions, []);
  assert.deepEqual(gains.map(g => g.outcome), [20]);

  // Older sessions compared a guided score with a resting one, which is no gain at all
  assert.deepEqual(buildSamples('session_gain', [{ ...base, source: 'hardware', restBalance: undefined }], []), []);
});
