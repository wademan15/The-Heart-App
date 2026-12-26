import test from 'node:test';
import assert from 'node:assert/strict';

type Reply = { type: string; epoch?: number; payload?: any };
const replies: Reply[] = [];
const worker = { postMessage: (m: Reply) => replies.push(m) } as unknown as {
  onmessage: (e: { data: unknown }) => void;
};
(globalThis as any).self = worker;
await import('../services/bio.worker.ts');

const send = (type: string, payload: unknown) => {
  replies.length = 0;
  worker.onmessage({ data: { type, payload, epoch: 3 } });
  return replies.map((r) => ({ type: r.type, epoch: r.epoch }));
};

const beat = {
  rrBuffer: Array.from({ length: 90 }, (_, i) => 900 + 40 * Math.sin(i * 0.6)),
  bpm: 66,
  userAge: 40,
  tuningSystem: 'WELL_TEMPERED',
  rawEcgBuffer: [],
  accSnapshot: [],
  poweredModules: {},
  telemetryMeta: {}
};

test('a beat that fails is answered, so the app can send the next one', () => {
  const error = console.error;
  console.error = () => {};
  try {
    // More failures than it takes to rebuild the engine state
    for (let i = 0; i < 4; i++) assert.deepEqual(send('PROCESS_BEAT', undefined), [{ type: 'BEAT_FAILED', epoch: 3 }]);
    assert.deepEqual(send('PROCESS_BENTOV', { accDelta: [null], windowSec: 4 }), [{ type: 'BENTOV_READY', epoch: 3 }]);
  } finally {
    console.error = error;
  }
  const after = send('PROCESS_BEAT', beat);
  assert.deepEqual(after, [{ type: 'RESULTS_READY', epoch: 3 }]);
  assert.ok(replies[0].payload.vagal.rmssd > 0);
});
