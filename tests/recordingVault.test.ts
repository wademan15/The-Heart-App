import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RecordingKeeper,
  RecordingVault,
  createMemoryBackend,
  type RecordingBackend
} from '../services/recordingVault.ts';
import { MAX_RECORDING_DURATION_MS } from '../services/sessionRecorder.ts';

const META = { deviceName: 'Polar H10', source: 'POLAR_H10_PMD', pmdStats: null } as const;
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => mock.timers.enable({ apis: ['Date'], now: 1_700_000_000_000 }));
afterEach(() => mock.timers.reset());

function setup(backend: RecordingBackend = createMemoryBackend()) {
  const vault = new RecordingVault(async () => backend);
  const keeper = new RecordingKeeper(vault);
  let beats = 0;
  /** One beat and ten ECG samples every second */
  const feed = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      mock.timers.tick(1000);
      const now = Date.now();
      keeper.recorder.recordEcgBatch(Array.from({ length: 10 }, (_, k) => ({ t: now - 100 + k * 10, v: beats + k / 10 })));
      keeper.recorder.recordHr({ timestampMs: now, bpm: 60, rrMs: [1000], rrFlagPresent: true });
      beats++;
      if (i % 5 === 0) await settle();
    }
    await settle();
  };
  return { vault, keeper, feed, beats: () => beats };
}

test('a recording is on the device while it still runs', async () => {
  const { vault, keeper, feed } = setup();
  keeper.start(META);
  await feed(62);

  const [rec] = await vault.list();
  assert.equal(rec.state, 'running');
  const kept = await vault.load(rec);
  assert.ok(kept.hr.length >= 57, `${kept.hr.length} of 62 beats are safe`);
  assert.ok(kept.ecg.flatMap(b => b.v).length >= kept.hr.length * 10);
});

test('a recording whose page died is found once, with everything up to there', async () => {
  const backend = createMemoryBackend();
  const { keeper, feed } = setup(backend);
  keeper.start(META);
  await feed(61);

  const nextVisit = new RecordingVault(async () => backend);
  assert.deepEqual(await nextVisit.findCutShort(async () => true), [], 'still running in another tab');

  const [found, ...others] = await nextVisit.findCutShort(async () => false);
  assert.equal(others.length, 0);
  assert.equal(found.state, 'cut-short');
  assert.ok(found.durationMs >= 55_000);
  assert.ok((await nextVisit.load(found)).hr.length >= 55);
  assert.deepEqual(await nextVisit.findCutShort(async () => false), [], 'said once');
});

test('a session longer than one file runs on into the next part without losing a beat', async () => {
  const { vault, keeper, feed, beats } = setup();
  keeper.start(META);
  keeper.recordPacer({ running: true, rateBpm: 6, phase: 'Inhale', inhale: 4, holdIn: 0, exhale: 6, holdOut: 0 });
  const seconds = MAX_RECORDING_DURATION_MS / 1000 + 90;
  await feed(seconds);
  assert.equal(Math.round(keeper.elapsedMs() / 1000), seconds);
  const done = await keeper.stop();
  assert.equal(done?.parts, 2);

  const [second, first] = await vault.list();
  assert.deepEqual([first.state, second.state], ['done', 'done']);
  assert.ok(first.durationMs <= MAX_RECORDING_DURATION_MS + 6000);
  assert.equal(first.summary.rrBeats + second.summary.rrBeats, beats());
  const parts = [await vault.load(first), await vault.load(second)];
  const volts = parts.flatMap(p => p.ecg.flatMap(b => b.v));
  assert.equal(volts.length, beats() * 10);
  assert.ok(volts.every((v, i) => Math.abs(v - (Math.floor(i / 10) + (i % 10) / 10)) < 1e-3), 'in order, none missing');
  assert.equal(parts[1].pacer[0].rateBpm, 6, 'the second part knows the breathing guide was on');
});

test('what a full disk refuses stays in memory and still reaches the file', async () => {
  const memory = createMemoryBackend();
  let isFull = false;
  const { vault, keeper, feed } = setup({
    ...memory,
    write: async (rec, pieces) => {
      if (isFull) throw new DOMException('full', 'QuotaExceededError');
      await memory.write(rec, pieces);
    }
  });
  const warn = mock.method(console, 'warn', () => {});
  keeper.start(META);
  await feed(20);
  isFull = true;
  await feed(20);
  assert.ok(warn.mock.callCount() > 0);
  const [running] = await vault.list();
  assert.ok((await vault.load(running)).hr.length >= 35);

  isFull = false;
  await feed(20);
  assert.ok((await memory.pieces(running.id)).filter(Boolean).length >= 11, 'stored as soon as there is room');

  isFull = true;
  await feed(20);
  const done = await keeper.stop();
  assert.equal((await vault.load(done!.rec)).hr.length, 80);
  warn.mock.restore();
});

test('deleting a recording removes its samples too', async () => {
  const { vault, keeper, feed } = setup();
  let changes = 0;
  vault.subscribe(() => changes++);
  keeper.start(META);
  await feed(12);
  const done = await keeper.stop();
  assert.equal(changes, 2, 'the list on screen hears of the start and the end');
  await vault.remove(done!.rec.id);
  assert.equal(changes, 3);
  assert.deepEqual(await vault.list(), []);
  assert.deepEqual(await vault.pieces(done!.rec.id), []);
});
