import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDyadicSync, rmssdOf, parseBleHeartRatePacket } from '../services/dyadicSync.ts';

/**
 * Generate beat-to-beat RR intervals (ms) for a heart whose rate is modulated sinusoidally:
 * hr(t) = meanBpm + ampBpm * sin(2π f (t − delaySec) + phaseRad). Integrates beat by beat.
 */
function synthRr(opts: {
  durationSec: number;
  meanBpm?: number;
  ampBpm?: number;
  freqHz?: number;
  delaySec?: number;
  phaseRad?: number;
  noiseBpm?: number;
  seed?: number;
}): number[] {
  const { durationSec, meanBpm = 64, ampBpm = 6, freqHz = 0.1, delaySec = 0, phaseRad = 0, noiseBpm = 0 } = opts;
  let seed = opts.seed ?? 1;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const rr: number[] = [];
  let t = 0;
  while (t < durationSec) {
    const hr = meanBpm + ampBpm * Math.sin(2 * Math.PI * freqHz * (t - delaySec) + phaseRad) + noiseBpm * rand();
    const ms = 60000 / hr;
    rr.push(Math.round(ms));
    t += ms / 1000;
  }
  return rr;
}

/** End time (ms) of a beat series that started at t=0. */
const endMs = (rr: number[]) => rr.reduce((s, v) => s + v, 0);

test('not ready until there is enough data', () => {
  const m = computeDyadicSync([800, 810, 790], [800, 805, 795]);
  assert.equal(m.ready, false);
  assert.equal(m.state, 'CALIBRATING');
});

test('identical in-phase hearts: PLV and coherence near 1, zero lag', () => {
  const a = synthRr({ durationSec: 90, noiseBpm: 0.5, seed: 3 });
  const b = synthRr({ durationSec: 90, meanBpm: 70, noiseBpm: 0.5, seed: 9 });
  const m = computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) });
  assert.equal(m.ready, true);
  assert.ok(m.plv >= 0.9, `plv ${m.plv}`);
  assert.ok(m.crossCoherence >= 80, `coh ${m.crossCoherence}`);
  assert.ok(Math.abs(m.leadLagSec) <= 0.5, `lag ${m.leadLagSec}`);
  assert.equal(m.antiPhase, false);
  assert.equal(m.state, 'DEEP_SYNC');
});

test('names the rhythm two hearts share, and none when each keeps its own', () => {
  for (const perMinute of [5, 6, 6.7, 12]) {
    const a = synthRr({ durationSec: 90, freqHz: perMinute / 60, noiseBpm: 0.5, seed: 3 });
    const b = synthRr({ durationSec: 90, meanBpm: 71, freqHz: perMinute / 60, phaseRad: 0.7, noiseBpm: 0.5, seed: 9 });
    const m = computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) });
    assert.ok(Math.abs((m.sharedRateBpm ?? 0) - perMinute) < 0.3, `${perMinute} a minute read ${m.sharedRateBpm}`);
  }
  const a = synthRr({ durationSec: 90, freqHz: 5 / 60, seed: 3 });
  const b = synthRr({ durationSec: 90, freqHz: 7 / 60, seed: 9 });
  assert.equal(computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) }).sharedRateBpm, undefined);
});

test('B follows A by 2.5 s: positive lag (A leads)', () => {
  const a = synthRr({ durationSec: 90, seed: 5 });
  const b = synthRr({ durationSec: 90, delaySec: 2.5, seed: 6 });
  const m = computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) });
  assert.ok(m.leadLagSec >= 2 && m.leadLagSec <= 3, `lag ${m.leadLagSec}`);
  assert.ok(m.lagCorrelation > 0.8, `r ${m.lagCorrelation}`);
});

test('A follows B: negative lag (B leads)', () => {
  const a = synthRr({ durationSec: 90, delaySec: 2, seed: 7 });
  const b = synthRr({ durationSec: 90, seed: 8 });
  const m = computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) });
  assert.ok(m.leadLagSec <= -1.5 && m.leadLagSec >= -2.5, `lag ${m.leadLagSec}`);
});

test('anti-phase hearts are flagged as anti-phase, not given a random lag', () => {
  const a = synthRr({ durationSec: 90, seed: 11 });
  const b = synthRr({ durationSec: 90, phaseRad: Math.PI, seed: 12 });
  const m = computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) });
  assert.equal(m.antiPhase, true);
  assert.ok(Math.abs(m.phaseDiffDeg) > 150, `phase ${m.phaseDiffDeg}`);
  assert.ok(Math.abs(m.leadLagSec) <= 0.5, `lag ${m.leadLagSec}`);
  assert.ok(m.plv >= 0.8, `phase-locked (inverted) plv ${m.plv}`);
  assert.equal(m.state, 'ANTI_PHASE');
});

test('independent rhythms score low', () => {
  const a = synthRr({ durationSec: 90, freqHz: 0.1, noiseBpm: 3, seed: 21 });
  const b = synthRr({ durationSec: 90, freqHz: 0.19, noiseBpm: 3, seed: 22 });
  const m = computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) });
  assert.ok(m.plv < 0.5, `plv ${m.plv}`);
  assert.ok(m.crossCoherence < 40, `coh ${m.crossCoherence}`);
  assert.notEqual(m.state, 'DEEP_SYNC');
  assert.notEqual(m.state, 'ENTRAINING');
});

test('wall-clock alignment: a 1 s offset in when the last beat arrived does not show up as lag', () => {
  const a = synthRr({ durationSec: 91, seed: 31 });
  const b = synthRr({ durationSec: 90, seed: 32 });
  // Both hearts are in phase in real time; tell the DSP when each last beat actually happened
  const m = computeDyadicSync(a, b, { endTimeA: endMs(a), endTimeB: endMs(b) });
  assert.ok(Math.abs(m.leadLagSec) <= 0.5, `lag ${m.leadLagSec}`);
  assert.ok(m.plv >= 0.9, `plv ${m.plv}`);
});

test('rmssdOf', () => {
  assert.equal(rmssdOf([800, 810, 800, 810]), 10);
  assert.equal(rmssdOf([800]), 0);
});

test('parseBleHeartRatePacket reads 8-bit HR and RR intervals', () => {
  // flags: RR present (0x10), 8-bit HR = 62, RR = 1024 (1000 ms), 983 (960 ms)
  const bytes = new Uint8Array([0x10, 62, 0x00, 0x04, 0xd7, 0x03]);
  const parsed = parseBleHeartRatePacket(new DataView(bytes.buffer));
  assert.equal(parsed.bpm, 62);
  assert.deepEqual(parsed.rrs, [1000, 960]);
});
