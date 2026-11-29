import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPacedRespReference,
  computeBaselliArxSplit,
  computeMbdCplFromUniform,
  hilbertAnalytic,
  RecursiveTvArTracker,
  synthesizeDongBenchmark,
} from '../services/nonStationaryDsp.ts';

test('Hilbert analytic signal preserves real part and yields 90-deg quadrature imaginary part', () => {
  const n = 256;
  const fs = 4;
  const f = 0.25;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = Math.cos((2 * Math.PI * f * i) / fs);
  }
  const { re, im } = hilbertAnalytic(x);
  let maxErr = 0;
  for (let i = 48; i < n - 48; i++) {
    const expectedIm = Math.sin((2 * Math.PI * f * i) / fs);
    maxErr = Math.max(maxErr, Math.abs(im[i] - expectedIm));
    assert.ok(Math.abs(re[i] - x[i]) < 1e-6);
  }
  assert.ok(maxErr < 0.08, `Hilbert quadrature error too high: ${maxErr}`);
});

test('Dong et al. chirp benchmark + MBD+CPL tracks LF and HF IF ridges while excluding VLF (<0.04 Hz)', () => {
  const fs = 2;
  const bench = synthesizeDongBenchmark(120, fs, 2.0);
  assert.equal(bench.signalMs.length, 240);

  const mbd = computeMbdCplFromUniform(bench.signalMs, { fs, beta: 0.015 });
  assert.equal(mbd.ready, true);
  assert.ok(mbd.surface.length >= 16, `expected surface rows >= 16, got ${mbd.surface.length}`);
  assert.equal(mbd.vlfExcluded, true);

  for (const pt of mbd.lfRidge) {
    assert.ok(pt.freqHz >= 0.04 && pt.freqHz <= 0.16, `LF ridge out of bounds: ${pt.freqHz}`);
  }
  for (const pt of mbd.hfRidge) {
    assert.ok(pt.freqHz >= 0.15 && pt.freqHz <= 0.42, `HF ridge out of bounds: ${pt.freqHz}`);
  }

  assert.ok(mbd.currentLfHz >= 0.05 && mbd.currentLfHz <= 0.14, `currentLfHz=${mbd.currentLfHz}`);
  assert.ok(mbd.currentHfHz >= 0.18 && mbd.currentHfHz <= 0.32, `currentHfHz=${mbd.currentHfHz}`);
});

test('MBD+CPL engages Time-Frequency Peak Filtering (TFPF) when SNR <= 0 dB', () => {
  const fs = 2;
  const noisy = synthesizeDongBenchmark(96, fs, 75);
  const mbd = computeMbdCplFromUniform(noisy.signalMs, { fs, beta: 0.015 });
  assert.ok(Number.isFinite(mbd.snrDb));
  assert.equal(mbd.tfpfApplied, mbd.snrDb <= 0);
});

test('RecursiveTvArTracker keeps poles inside unit circle and sharpens radius on pure 0.10 Hz resonance', () => {
  const tracker = new RecursiveTvArTracker(8, 0.96);
  const rr: number[] = [];
  let t = 0;
  for (let i = 0; i < 180; i++) {
    const val = 880 + 65 * Math.sin(2 * Math.PI * 0.10 * t) + 6 * Math.cos(2 * Math.PI * 0.27 * t);
    rr.push(val);
    t += val / 1000;
  }

  const snap = tracker.analyzeRr(rr);
  assert.equal(snap.ready, true);
  assert.ok(snap.poles.length > 0, 'expected tracked poles');
  for (const p of snap.poles) {
    assert.ok(p.radius >= 0 && p.radius < 1.0, `pole radius outside unit circle: ${p.radius}`);
  }
  assert.ok(snap.dominantPole !== null);
  assert.ok(snap.dominantPole.radius > 0.65, `expected high pole radius on resonance, got ${snap.dominantPole.radius}`);
  assert.ok(
    Math.abs(snap.dominantPole.freqHz - 0.10) < 0.05,
    `expected dominant pole near 0.10 Hz, got ${snap.dominantPole.freqHz}`
  );
  assert.ok(snap.resonanceSharpness > 40, `expected high sharpness, got ${snap.resonanceSharpness}`);
});

test('Baselli ARX split attributes coherent respiratory power to S_{t/r} and uncoupled oscillation to S_{t/w_t}', () => {
  const fs = 2;
  const n = 256;
  const resp = buildPacedRespReference(n, fs, 0.25);
  const rrCoupled = new Float64Array(n);
  const rrUncoupled = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const t = i / fs;
    rrCoupled[i] = 850 + 55 * resp[i] + 15 * Math.sin(2 * Math.PI * 0.10 * t);
    rrUncoupled[i] = 850 + 55 * Math.sin(2 * Math.PI * 0.09 * t + 0.7);
  }

  const splitCoupled = computeBaselliArxSplit(rrCoupled, resp, fs, 'PACER');
  const splitUncoupled = computeBaselliArxSplit(rrUncoupled, resp, fs, 'PACER');

  assert.equal(splitCoupled.ready, true);
  assert.ok(splitCoupled.freqs.length > 8);
  for (let i = 0; i < splitCoupled.freqs.length; i++) {
    assert.ok(
      Math.abs(splitCoupled.respCoherentPsd[i] + splitCoupled.nonCoherentPsd[i] - splitCoupled.totalPsd[i]) < 1e-3
    );
    assert.ok(splitCoupled.coherenceSq[i] >= 0 && splitCoupled.coherenceSq[i] <= 1.0001);
  }

  assert.ok(
    splitCoupled.respSharePct > splitUncoupled.respSharePct + 15,
    `expected coupled share (${splitCoupled.respSharePct}%) >> uncoupled (${splitUncoupled.respSharePct}%)`
  );
});
