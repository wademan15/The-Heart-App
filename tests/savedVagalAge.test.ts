import test from 'node:test';
import assert from 'node:assert/strict';
import { savedVagalAge, type VagalAgeEntry } from '../services/vagalAgeNorms.ts';

const entry = (over: Partial<VagalAgeEntry>): VagalAgeEntry => ({
  id: 'a', timestamp: 1, durationSec: 180, lnRmssd: 3.6, rmssd: 37, meanHr: 60, vagalAge: 34.4, ageBound: null,
  zScore: 0, percentile: 50, chronoAge: 40, sex: 'pooled', quality: 95, morning: true, ...over
});

test('Home shows the newest age read with natural breathing, never one from slow breathing', () => {
  assert.equal(savedVagalAge([]), null);
  assert.equal(savedVagalAge([entry({ pacedBreathing: true, vagalAge: 18 })]), null);
  assert.equal(savedVagalAge([entry({ pacedBreathing: true, vagalAge: 18 }), entry({})]), '34');
  assert.equal(savedVagalAge([entry({ ageBound: 'below' })]), 'under 18');
});
