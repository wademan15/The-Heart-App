import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fillShortGaps,
  findPulsations,
  heartEarthCoupling,
  longestSharedRun,
  resampleBeats
} from '../services/earthFieldDsp.ts';

function seeded(seed: number) {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s + 0.5) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
  return { uniform, normal };
}

/** A 40 mHz ripple that wanders in size and phase, the way real ones do. */
function ripple(n: number, normal: () => number): number[] {
  const r = Math.exp(-Math.PI * 0.01);
  const c = 2 * r * Math.cos(2 * Math.PI * 0.04);
  let a = 0;
  let b = 0;
  const out: number[] = [];
  for (let i = -400; i < n; i++) {
    const x = c * a - r * r * b + normal();
    b = a;
    a = x;
    if (i >= 0) out.push(x);
  }
  const sd = Math.sqrt(out.reduce((s, v) => s + v * v, 0) / n);
  return out.map(v => v / sd);
}

test('a shared 40 mHz ripple beats nearly every scrambled copy', () => {
  const { normal, uniform } = seeded(3);
  const n = 1800;
  const shared = ripple(n, normal);
  let drift = 0;
  const heart = shared.map(v => 900 + 30 * v + 10 * normal());
  const earth = shared.map(v => 20000 + (drift += 0.05 * normal()) + 0.6 * v + 0.05 * normal());
  const r = heartEarthCoupling(heart, earth, 100, uniform);
  assert.ok(r);
  assert.ok(r.coherence > 0.3, `coherence ${r.coherence}`);
  assert.ok(r.beatsShare >= 0.99, `beats ${r.beatsShare}`);
  assert.equal(r.copies, 200);
  assert.equal(r.minutes, 30);
  assert.equal(r.startSec, 100);
});

test('independent series rarely beat 95% of the scrambled copies', () => {
  const { normal, uniform } = seeded(11);
  let high = 0;
  const runs = 80;
  for (let k = 0; k < runs; k++) {
    let drift = 0;
    const heart = ripple(600, normal).map(v => 900 + 30 * v + 10 * normal());
    const earth = Array.from({ length: 600 }, () => (drift += 0.05 * normal()) + 0.02 * normal());
    const r = heartEarthCoupling(heart, earth, 0, uniform);
    assert.ok(r);
    if (r.beatsShare >= 0.95) high++;
  }
  assert.ok(high <= 10, `${high} of ${runs}`);
});

test('fewer than 10 unbroken shared minutes give no number', () => {
  const { normal } = seeded(5);
  const x = Array.from({ length: 1000 }, () => normal());
  assert.equal(heartEarthCoupling(x.slice(0, 599), x.slice(0, 599)), null);
  const gap: (number | null)[] = x.slice();
  for (let i = 500; i < 520; i++) gap[i] = null;
  assert.equal(heartEarthCoupling(gap, x), null);
  assert.equal(heartEarthCoupling(new Array(700).fill(800), x.slice(0, 700)), null);
});

test('finds the size and pace of a ripple on a sloping field', () => {
  const nT = Array.from({ length: 1800 }, (_, i) => 20500 + i * 0.01 + 1.5 * Math.sin((2 * Math.PI * i) / 25));
  const { strongest, bands } = findPulsations(nT, 1);
  assert.equal(bands.length, 3);
  assert.equal(strongest?.band, 'PC3');
  assert.ok(Math.abs(strongest.mHz - 40) < 1, `${strongest.mHz}`);
  assert.ok(Math.abs(strongest.nT - 1.5) < 0.1, `${strongest.nT}`);
});

test('one-minute data gives the slowest band only', () => {
  const nT = Array.from({ length: 60 }, (_, i) => 100 + 3 * Math.sin((2 * Math.PI * i) / 5));
  const { strongest, bands } = findPulsations(nT, 60);
  assert.deepEqual(bands.map(b => b.band), ['PC5']);
  assert.ok(strongest && Math.abs(strongest.mHz - 3.33) < 0.3);
});

test('a long gap silences a band instead of being filled', () => {
  const nT: (number | null)[] = Array.from({ length: 1800 }, (_, i) => Math.sin(i / 4));
  for (let i = 1700; i < 1720; i++) nT[i] = null;
  assert.equal(findPulsations(nT, 1).strongest, null);
});

test('short gaps fill, long gaps stay, and the longest shared run is found', () => {
  assert.deepEqual(fillShortGaps([1, null, 3, null, null, null, 7], 2), [1, 2, 3, null, null, null, 7]);
  assert.deepEqual(longestSharedRun([1, 1, null, 1, 1, 1], [1, 1, 1, 1, 1, null]), { from: 3, length: 2 });
});

test('beats are read at whole seconds, a stray beat is skipped and a dropout stays empty', () => {
  const beats = [];
  for (let t = 0; t <= 60_000; t += 1000) if (t < 30_000 || t > 40_000) beats.push({ t, rr: t === 10_000 ? 1900 : 1000 });
  const x = resampleBeats(beats, 0, 61);
  assert.equal(x[10], 1000);
  assert.equal(x[35], null);
  assert.equal(x[60], 1000);
});

test('sensor noise in a still field is not called a ripple', () => {
  const { normal } = seeded(9);
  const nT = Array.from({ length: 1800 }, () => 20000 + Math.round(normal()) * 0.01);
  const { strongest, bands } = findPulsations(nT, 1);
  assert.equal(strongest, null);
  assert.equal(bands.length, 3);
});
