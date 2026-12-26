import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { synthesizeHolisticState } from '../services/holisticDashboardDsp.ts';
import { analyzeHRV } from '../services/signalProcessing.ts';

const rr = Array.from({ length: 120 }, (_, i) => 900 + 40 * Math.sin(i * 0.6));
const results = analyzeHRV(rr, 66, 40);

const homeState = (over: Partial<Parameters<typeof synthesizeHolisticState>[0]>) =>
  synthesizeHolisticState({
    bpm: 66,
    diagnostics: results.diagnostics,
    vagal: results.vagal,
    spectral: results.spectral,
    mayer: { power: 0, peakFreq: 0, resonanceScore: 0 },
    syntropy: { syntropyIndex: 0 } as Parameters<typeof synthesizeHolisticState>[0]['syntropy'],
    targetBreathBpm: 6,
    epochRejected: false,
    artifactRate: 0,
    hasLiveSignal: true,
    ...over
  });

test('a sensor that sends heart rate only gets a clear state and no score', () => {
  const state = homeState({ heartRateOnly: true, hasLiveSignal: false });
  assert.equal(state.ready, false);
  assert.equal(state.holisticScore, 0);
  assert.equal(state.plainStateLabel, 'Heart Rate Only');
  assert.match(state.plainGuidance, /time between beats/);
  assert.equal(homeState({}).ready, true);
  assert.equal(homeState({ bpm: 0, hasLiveSignal: false }).plainStateLabel, 'Ready to Connect');
});

test('the app never writes an interval made from heart rate into the beat history', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const update = app.slice(app.indexOf('const applyHeartRate'), app.indexOf('const handleHrUpdate'));
  const history = update.slice(update.indexOf('setHrmData('));
  assert.ok(history.includes('[...prev.rrIntervals, ...rrMs]'));
  assert.ok(!/\bbeats\]|\.\.\.beats/.test(history));
  assert.ok(!/recordHr\(\{[^}]*rrMs: beats/.test(app));
});
