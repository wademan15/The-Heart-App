import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFieldTrace,
  describeFieldEvidence,
  describeFieldRun,
  drawFieldCanvas,
  formatClock
} from '../components/modules/prestimulus/fieldIntuitiveCanvas.ts';
import { analyzeFieldRun, type FieldRun } from '../services/fieldExperimentDsp.ts';

const run: FieldRun = {
  id: 'a',
  startedAt: 1,
  endedAt: 2,
  aim: 'down',
  minutes: 5,
  completed: true,
  protocolVersion: 1,
  source: 'system',
  origin: 'HARDWARE',
  ones: Array.from({ length: 300 }, (_, i) => (i === 7 ? null : 99 + (i % 3))),
  coherence: Array.from({ length: 300 }, (_, i) => 50 + 20 * Math.sin(i / 20))
};

test('plain words count the bits on the aimed side', () => {
  const a = analyzeFieldRun(run);
  const text = describeFieldRun(run, a);
  assert.match(text.detail, new RegExp(`${(a.bits - a.ones).toLocaleString('en-US')} of 59,800 bits landed your way`));
  assert.equal(describeFieldRun({ ...run, completed: false }, a).headline, 'Stopped early');
  const flat = { ...run, coherence: Array(300).fill(60) };
  assert.equal(describeFieldRun(flat, analyzeFieldRun(flat)).headline, 'Could not be scored');
  assert.equal(describeFieldRun(null, null).headline, 'No run yet');
  assert.equal(describeFieldEvidence(null).headline, 'No strap runs yet');
  assert.equal(formatClock(605), '10:05');
});

test('while a run is on, the canvas shows the message and coherence but no bit line', () => {
  const calls: string[] = [];
  const texts: string[] = [];
  const ctx: any = new Proxy(
    {},
    {
      get: (_, key: string) => (...args: unknown[]) => {
        calls.push(key);
        if (key === 'fillText') texts.push(String(args[0]));
      },
      set: () => true
    }
  );
  const labels = { withAim: 'Your way', against: 'The other way', band: 'band', coherence: 'Heart steadiness' };
  const base = { coherence: run.coherence, totalSec: 300, progress: 1, labels, isDarkMode: true };
  drawFieldCanvas(ctx, 400, 240, { ...base, trace: null, message: '1:00 of 5:00' });
  assert.deepEqual(texts, ['1:00 of 5:00', 'Heart steadiness']);
  texts.length = 0;
  drawFieldCanvas(ctx, 400, 240, { ...base, trace: buildFieldTrace(run), message: null });
  assert.deepEqual(texts, ['Your way', 'The other way', 'band', 'Heart steadiness']);
  assert.equal(buildFieldTrace(run).aimed.length, 300);
});
