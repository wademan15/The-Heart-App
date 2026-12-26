import test from 'node:test';
import assert from 'node:assert/strict';
import { FieldRunner, countOnes, type FieldState } from '../services/fieldRng.ts';

/** A runner on a hand-turned clock. `turn(ms)` moves time and fires the timer if it is due. */
function rig(bytes: () => Uint8Array = () => new Uint8Array(25).fill(0xff)) {
  let now = 0;
  let pending: { fn: () => void; at: number } | null = null;
  let draws = 0;
  const runner = new FieldRunner({
    now: () => now,
    drawBytes: () => {
      draws++;
      return bytes();
    },
    schedule: (fn, ms) => {
      pending = { fn, at: now + ms };
      return 0 as any;
    }
  });
  return {
    runner,
    draws: () => draws,
    turn: (ms: number) => {
      now += ms;
      if (pending && pending.at <= now) {
        const { fn } = pending;
        pending = null;
        fn();
      }
    }
  };
}
const setup = { id: 'r', aim: 'up' as const, minutes: 5, origin: 'HARDWARE' as const, readCoherence: () => 50 };

test('countOnes counts every bit', () => {
  assert.equal(countOnes(new Uint8Array([0, 1, 3, 255, 128])), 12);
});

test('200-bit system draws have mean 0 and variance 1', () => {
  const buf = new Uint8Array(25);
  let sum = 0;
  let sq = 0;
  const n = 20_000;
  for (let i = 0; i < n; i++) {
    const z = (countOnes(crypto.getRandomValues(buf)) - 100) / Math.sqrt(50);
    sum += z;
    sq += z * z;
  }
  assert.ok(Math.abs(sum / n) < 0.035, `mean ${sum / n}`);
  assert.ok(Math.abs(sq / n - 1) < 0.05, `variance ${sq / n}`);
});

test('a late draw is a missing second and is never filled in', () => {
  const { runner, turn, draws } = rig();
  runner.start(setup);
  turn(1000);
  turn(1200); // 200 ms late: still counts
  turn(3900); // seconds 3, 4 and 5 are 3100, 2100 and 1100 ms late, second 6 is 100 ms late
  assert.deepEqual(runner.runToSave()!.ones, [200, 200, null, null, null, 200]);
  assert.deepEqual(runner.runToSave()!.coherence, [50, 50, null, null, null, 50]);
  assert.equal(draws(), 3);
});

test('listeners never see the bits before the run has ended', () => {
  const { runner, turn } = rig();
  const seen: FieldState[] = [];
  const unsubscribe = runner.subscribe(s => seen.push(s));
  runner.start(setup);
  for (let i = 0; i < 300; i++) turn(1000);
  const last = seen[seen.length - 1];
  assert.ok(seen.slice(0, -1).every(s => s.status === 'running' && s.result === null && !('ones' in s)));
  assert.equal(last.status, 'ended');
  assert.equal(last.result!.run.completed, true);
  assert.equal(last.result!.run.ones.length, 300);

  const count = seen.length;
  turn(5000);
  assert.equal(seen.length, count, 'the clock stops with the run');
  unsubscribe();
  runner.clear();
  assert.equal(seen.length, count);
  assert.equal(runner.getState().status, 'idle');
});

test('stopping early ends the run as not completed', () => {
  const { runner, turn } = rig();
  runner.start(setup);
  turn(1000);
  assert.equal(runner.stop()!.completed, false);
  assert.equal(runner.stop(), null);
});
