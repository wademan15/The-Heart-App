import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CIRCLE_CODE_ALPHABET,
  ClockEstimator,
  cleanCircleName,
  createCircleCode,
  diffRrBuffer,
  formatCircleCode,
  parseBeatBatch,
  parseCircleCode,
  parseCircleRequest,
  parseClockReply,
  parseHeartState
} from '../services/circleProtocol.ts';
import { circleInviteLink, readInviteHash } from '../services/circleInvite.ts';

const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

const state = { v: 1, name: 'Ana', source: 'strap', bpm: 62, coherence01: 0.5, lastBeatAt: 1000, updatedAt: 1001 };
const batch = { v: 1, stream: 2, seq: 5, source: 'strap', lastBeatAt: 1000, rr: [800, 812.5] };

test('codes are 8 easy-to-read characters and survive being typed back', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const code = createCircleCode();
    assert.equal(code.length, 8);
    for (const ch of code) assert.ok(CIRCLE_CODE_ALPHABET.includes(ch));
    assert.equal(parseCircleCode(` ${formatCircleCode(code).toLowerCase()} `), code);
    seen.add(code);
  }
  assert.equal(seen.size, 200);
  for (const bad of ['', 'ABCD', 'ABCD-EFG1', 'ABCD-EFGHJ', 'ABCO-2345']) assert.equal(parseCircleCode(bad), null);
});

test('uneven random bytes are rejected so no letter is favoured', () => {
  let calls = 0;
  const code = createCircleCode(b => b.fill(calls++ === 0 ? 255 : 0));
  assert.equal(code, '22222222');
  assert.equal(calls, 2);
});

test('invite links round trip and other hashes are ignored', () => {
  const link = new URL(circleInviteLink('ABCDEFGH'));
  assert.equal(link.hash, '#circle=ABCD-EFGH');
  assert.equal(readInviteHash(link.hash), 'ABCDEFGH');
  for (const bad of ['', '#circle=', '#circle=hello', '#other=ABCD-EFGH']) assert.equal(readInviteHash(bad), null);
});

test('heart state: good passes, anything malformed is dropped without throwing', () => {
  assert.deepEqual(parseHeartState(state), state);
  for (const patch of [
    { v: 2 }, { bpm: NaN }, { bpm: -1 }, { bpm: '62' }, { coherence01: 1.2 }, { source: 'psychic' },
    { lastBeatAt: Infinity }, { updatedAt: 0 }
  ]) {
    assert.equal(parseHeartState({ ...state, ...patch }), null, JSON.stringify(patch));
  }
  for (const junk of [null, undefined, 7, 'x', [], [state]]) assert.equal(parseHeartState(junk), null);
});

test('names are trimmed, stripped of control characters and capped', () => {
  assert.equal(cleanCircleName('  Ana\n\u202e Maria  '), 'Ana Maria');
  assert.equal(cleanCircleName('x'.repeat(90)).length, 24);
  assert.equal(cleanCircleName({}), '');
});

test('beat batches: NaN, out-of-range RR and oversized batches are rejected', () => {
  assert.deepEqual(parseBeatBatch(batch), batch);
  for (const patch of [
    { rr: [800, NaN] }, { rr: [319] }, { rr: [1801] }, { rr: ['800'] }, { rr: [] }, { rr: Array(9).fill(800) },
    { seq: -1 }, { seq: 1.5 }, { stream: '2' }, { lastBeatAt: NaN }
  ]) {
    assert.equal(parseBeatBatch({ ...batch, ...patch }), null, JSON.stringify(patch));
  }
  assert.equal(parseBeatBatch({ ...batch, rr: Array(160).fill(800) }, 160)?.rr.length, 160);
});

test('requests and clock replies are checked', () => {
  assert.deepEqual(parseCircleRequest({ v: 1, kind: 'clock' }), { v: 1, kind: 'clock' });
  assert.equal(parseCircleRequest({ v: 1, kind: 'everything' }), null);
  assert.equal(parseClockReply({ t: 5 }), 5);
  assert.equal(parseClockReply({ t: NaN }), null);
  assert.equal(parseClockReply(null), null);
});

test('new beats are found in a growing, a trimmed and a restarted buffer', () => {
  const rand = seeded(4);
  const rr = Array.from({ length: 40 }, () => 700 + rand() * 300);
  assert.deepEqual(diffRrBuffer([], rr.slice(0, 3)), { added: rr.slice(0, 3), restarted: true });
  assert.deepEqual(diffRrBuffer(rr.slice(0, 10), rr.slice(0, 12)), { added: rr.slice(10, 12), restarted: false });
  assert.deepEqual(diffRrBuffer(rr.slice(0, 20), rr.slice(2, 22)), { added: rr.slice(20, 22), restarted: false });
  assert.deepEqual(diffRrBuffer(rr.slice(0, 20), rr.slice(30)), { added: rr.slice(30), restarted: true });
  assert.deepEqual(diffRrBuffer(rr, []), { added: [], restarted: true });
  assert.deepEqual(diffRrBuffer(rr, rr), { added: [], restarted: false });
  assert.deepEqual(diffRrBuffer([800, 800, 800], [800, 800, 800, 800, 800]).added.length, 2);
});

test('clock estimator recovers a 1,234 ms offset within half the smallest round trip', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const rand = seeded(seed * 7919);
    const clock = new ClockEstimator();
    let t = 1_000_000;
    let smallest = Infinity;
    for (let i = 0; i < 8; i++) {
      const out = 40 + rand() * 260;
      const back = 40 + rand() * 260;
      clock.add({ t0: t, tRemote: t + out + 1234, t1: t + out + back });
      smallest = Math.min(smallest, out + back);
      t += 10_000;
    }
    const e = clock.get()!;
    assert.ok(Math.abs(e.offsetMs - 1234) <= smallest / 2, `seed ${seed}: ${e.offsetMs}`);
    assert.ok(Math.abs(e.errorMs - smallest / 2) < 0.001);
    assert.ok(Math.abs(clock.toLocalTime(5000 + 1234)! - 5000) <= smallest / 2);
  }
});

test('a clock that jumps (a phone that slept) replaces the old offset at once', () => {
  const clock = new ClockEstimator();
  clock.add({ t0: 0, tRemote: 1020, t1: 40 });
  clock.add({ t0: 90_000, tRemote: 61_100, t1: 90_200 });
  assert.equal(clock.get()!.offsetMs, -29_000);
});
