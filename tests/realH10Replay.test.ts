/**
 * Real Polar H10 recordings replayed through the app's strap path and shipped worker.
 * Sources and reference method: tests/fixtures/polar-h10/README.md
 */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EcgProcessor, type SignalQuality } from '../services/ecgDsp.ts';
import { resetSharedHwTime } from '../services/polarPmd.ts';
import {
  loadH10Recording,
  replayThroughApp,
  SAMPLES_PER_PACKET,
  type H10Recording,
  type ReplayResult
} from './helpers/h10Replay.ts';

const NAMES = ['rest', 'sleep-dropout', 'run', 'run-poor-contact'] as const;
type Name = (typeof NAMES)[number];

const reference: Record<Name, number[]> = JSON.parse(
  readFileSync(new URL('./fixtures/polar-h10/reference-rpeaks.json', import.meta.url), 'utf8')
);
const MATCH_MS = 60;
/** The detector spends its first seconds learning the signal level. */
const LEARN_MS = 3000;

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const sampleMs = (rec: H10Recording, i: number) => Number(rec.tNs[i] - rec.tNs[0]) / 1e6;

function assertClose(actual: number, expected: number, relTol: number, label: string) {
  assert.ok(
    Math.abs(actual - expected) <= Math.abs(expected) * relTol,
    `${label}: app ${actual}, reference ${expected}`
  );
}

/** Plain textbook HRV on the strap's own RR, over the same last 360 beats the app uses. */
function plainHrv(rr: number[]) {
  const x = rr.slice(-360);
  const m = mean(x);
  const d = x.slice(1).map((v, i) => v - x[i]);
  return {
    meanRr: m,
    sdnn: Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1)),
    rmssd: Math.sqrt(mean(d.map(v => v * v)))
  };
}

function compareBeats(found: number[], ref: number[]) {
  const expected = ref.filter(t => t > LEARN_MS);
  const errors: number[] = [];
  for (const t of expected) {
    const near = found.reduce((best, f) => (Math.abs(f - t) < Math.abs(best - t) ? f : best), Infinity);
    if (Math.abs(near - t) < MATCH_MS) errors.push(near - t);
  }
  const extra = found.filter(f => f > LEARN_MS && !ref.some(t => Math.abs(t - f) < MATCH_MS)).length;
  const bias = errors.length ? median(errors) : 0;
  const spread = errors.map(e => Math.abs(e - bias)).sort((a, b) => a - b);
  return { recall: errors.length / expected.length, extra, p95Ms: spread[Math.floor(spread.length * 0.95)] ?? 0 };
}

/** Beats the app's detector finds in the decoded samples, in ms from the first sample. */
function detectBeats(result: ReplayResult, onPacket?: (proc: EcgProcessor, packet: number) => void): number[] {
  resetSharedHwTime();
  const proc = new EcgProcessor(130);
  const t0 = result.ecg[0].t;
  const beats: number[] = [];
  proc.onBeat = p => beats.push((p.trueT ?? p.t) - t0);
  let ring: { i: number; v: number; hwT?: number }[] = [];
  for (let i = 0; i < result.ecg.length; i += SAMPLES_PER_PACKET) {
    for (const s of result.ecg.slice(i, i + SAMPLES_PER_PACKET)) ring.push({ i: s.t, v: s.v, hwT: s.hwT });
    if (ring.length > 1300) ring = ring.slice(-1000);
    proc.ingest(ring);
    onPacket?.(proc, i / SAMPLES_PER_PACKET);
  }
  return beats;
}

/** QTc on the ECG tab about every 10 s, once the first half minute is in. */
function ecgTabQtc(result: ReplayResult): (number | null)[] {
  const out: (number | null)[] = [];
  detectBeats(result, (proc, packet) => {
    if (packet > 54 && packet % 18 === 0) out.push(proc.analyze().qtcBazett);
  });
  return out;
}

/** What the ECG tab says about the signal at every packet, once the first 10 s are in. */
function ecgTabQuality(result: ReplayResult): SignalQuality[] {
  const out: SignalQuality[] = [];
  detectBeats(result, (proc, packet) => {
    if (packet > 18) out.push(proc.analyze().quality);
  });
  return out;
}

describe('real Polar H10 recordings', () => {
  const recs = {} as Record<Name, H10Recording>;
  const runs = {} as Record<Name, ReplayResult>;
  const last = (n: Name) => runs[n].outputs[runs[n].outputs.length - 1];
  const settled = (n: Name) => runs[n].outputs.slice(Math.ceil(30 / 4)).map(o => o.result.diagnostics);

  before(async () => {
    for (const n of NAMES) {
      recs[n] = loadH10Recording(n);
      runs[n] = await replayThroughApp(recs[n], { everyNthBeat: 4 });
    }
  });

  test('every ECG sample decodes to the exact recorded value', () => {
    for (const n of NAMES) {
      const got = runs[n].ecg.map(s => Math.round(s.v * 1000));
      assert.deepEqual(got, Array.from(recs[n].uV), n);
    }
  });

  test('sample times follow the strap clock despite Bluetooth jitter', () => {
    for (const n of ['rest', 'run', 'run-poor-contact'] as const) {
      const hw0 = runs[n].ecg[0].hwT!;
      const worst = runs[n].ecg.reduce(
        (m, s, i) => Math.max(m, Math.abs(s.hwT! - hw0 - sampleMs(recs[n], i))),
        0
      );
      assert.ok(worst < 0.5, `${n}: worst timing error ${worst} ms`);
    }
  });

  test('the app logs no errors and shows no NaN', () => {
    for (const n of NAMES) {
      assert.deepEqual(runs[n].errors, [], n);
      for (const { result } of runs[n].outputs) {
        for (const [k, v] of Object.entries(result.diagnostics)) {
          if (typeof v === 'number') assert.ok(Number.isFinite(v), `${n}: ${k} is ${v}`);
        }
      }
    }
  });

  test('heart rate and variability match plain formulas at rest and on a run', () => {
    for (const n of ['rest', 'run'] as const) {
      const { rr, result } = last(n);
      const ref = plainHrv(rr);
      const d = result.diagnostics;
      assertClose(d.meanRr, ref.meanRr, 0.005, `${n} mean RR`);
      assertClose(d.sdnn, ref.sdnn, 0.02, `${n} SDNN`);
      assertClose(d.rmssd, ref.rmssd, 0.02, `${n} RMSSD`);
    }
  });

  test('clean rest is reported as clean, with no repaired beats', () => {
    const { sanitizerReport: s } = last('rest').result.diagnostics;
    assert.equal(s.rhythmPattern, 'NORMAL_SINUS');
    assert.equal(s.typeACount + s.typeBCount + s.splineRepairedCount, 0);
  });

  test('QTc at rest matches a tangent measurement on the averaged beat', () => {
    // 386 ms QT at 1044 ms RR, Bazett.
    const qtc = median(settled('rest').map(d => d.qtc));
    assert.ok(Math.abs(qtc - 378) < 25, `app median ${qtc}, reference 378`);
  });

  test('the beat detector is accurate at rest, asleep and running', () => {
    for (const [n, recall] of [['rest', 0.99], ['sleep-dropout', 0.99], ['run', 0.97]] as const) {
      const c = compareBeats(detectBeats(runs[n]), reference[n]);
      assert.ok(c.recall >= recall, `${n}: found ${(c.recall * 100).toFixed(1)}% of beats`);
      assert.ok(c.extra <= 6, `${n}: ${c.extra} extra beats`);
      assert.ok(c.p95Ms < 3, `${n}: 95% of beats within ${c.p95Ms} ms`);
    }
  });

  test('beats are found again within 6 s of a Bluetooth dropout', () => {
    const rec = recs['sleep-dropout'];
    let resume = 0;
    for (let i = 1; i < rec.tNs.length; i++) if (rec.tNs[i] - rec.tNs[i - 1] > 12_000_000n) resume = sampleMs(rec, i);
    assert.ok(resume > 0, 'the recording contains a dropout');
    const next = detectBeats(runs['sleep-dropout']).find(t => t > resume);
    assert.ok(next !== undefined && next - resume < 6000, `next beat at ${next}, stream back at ${resume}`);
  });

  test('exact heartbeats reach the screen when heart rate starts before ECG', () => {
    assert.ok(runs.rest.rPeaks.length > 0.99 * (reference.rest.length - 3), `${runs.rest.rPeaks.length} beats reported`);
  });

  test('beat detection recovers after contact spikes', () => {
    const c = compareBeats(detectBeats(runs['run-poor-contact']), reference['run-poor-contact']);
    assert.ok(c.recall >= 0.8, `found ${(c.recall * 100).toFixed(1)}% of beats`);
  });

  test('a run with good contact is not called electrode noise', () => {
    const all = settled('run');
    const flagged = all.filter(d => d.sanitizerReport.rhythmPattern === 'ELECTRODE_NOISE').length;
    assert.ok(flagged <= 0.1 * all.length, `${flagged} of ${all.length} updates say electrode noise`);
  });

  test('the ECG tab calls a clean resting signal clean at every moment', () => {
    const all = ecgTabQuality(runs.rest);
    const doubted = all.filter(q => q.level !== 'GOOD');
    assert.equal(doubted.length, 0, `${doubted.length} of ${all.length} packets, first: ${doubted[0]?.issue}`);
  });

  test('the ECG tab says so when the contact really is poor', () => {
    const noisy = ecgTabQuality(runs['run-poor-contact']).filter(q => q.level === 'POOR');
    assert.ok(noisy.some(q => q.issue?.startsWith('High noise')), 'high noise is never reported');
    assert.ok(noisy.some(q => q.issue?.startsWith('Signal saturated')), 'saturation is never reported');
  });

  test('breathing rate from heartbeats is not stuck at the search floor', () => {
    for (const n of ['rest', 'run'] as const) {
      const all = settled(n).map(d => d.respRate);
      const floored = all.filter(v => v < 4.3).length;
      assert.ok(floored <= 0.1 * all.length, `${n}: ${floored} of ${all.length} updates read about 4 breaths/min`);
    }
  });

  test('breathing rate stays steady through sleep', () => {
    // No breathing was recorded. R-wave height, QRS area and baseline all agree on 15-17 a minute.
    const all = settled('sleep-dropout').map(d => d.respRate);
    const steady = all.filter(v => v >= 14 && v <= 19).length;
    assert.ok(steady >= 0.85 * all.length, `${steady} of ${all.length} updates between 14 and 19 breaths/min`);
  });

  test('QRS width is measured, not pinned to its lower limit', () => {
    for (const n of ['rest', 'run'] as const) {
      const all = settled(n).map(d => d.qrsDuration);
      const pinned = all.filter(v => v === 60).length;
      assert.ok(pinned <= 0.1 * all.length, `${n}: ${pinned} of ${all.length} updates read exactly 60 ms`);
    }
  });

  test('QTc stays steady during a run', () => {
    const all = settled('run').map(d => d.qtc);
    const steady = all.filter(v => Math.abs(v - 388) < 60).length;
    assert.ok(steady >= 0.9 * all.length, `${steady} of ${all.length} updates within 60 ms of the reference 388`);
  });

  test('the ECG tab reads the same QTc as the rest of the app', () => {
    for (const [n, reference, tolerance] of [['rest', 378, 25], ['run', 388, 60]] as const) {
      const all = ecgTabQtc(runs[n]);
      const right = all.filter(v => v !== null && Math.abs(v - reference) < tolerance).length;
      assert.ok(right >= 0.9 * all.length, `${n}: ${right} of ${all.length} readings within ${tolerance} ms of ${reference}`);
    }
  });
});
