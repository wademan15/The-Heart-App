import test from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUMENT_JOURNEYS } from '../config/instrumentJourneys.ts';
import { formatJourneyValue, goalInWords } from '../services/instrumentJourney.ts';

test('the title row names the goal, which way it lies, or the usual range', () => {
  assert.equal(goalInWords(INSTRUMENT_JOURNEYS.polyvagal, 60, null), 'Goal 60%');
  assert.equal(goalInWords(INSTRUMENT_JOURNEYS.lens, 45, null), 'Goal under 45%');
  assert.equal(goalInWords(INSTRUMENT_JOURNEYS.pulse, null, [56.2, 64.1]), 'Usual 56 to 64 bpm');
  assert.equal(goalInWords(INSTRUMENT_JOURNEYS.pulse, null, null), 'No range yet');
});

test('plain wording leaves out units only a specialist reads', () => {
  assert.equal(formatJourneyValue(INSTRUMENT_JOURNEYS.distribution, 43, true), '43');
  assert.equal(formatJourneyValue(INSTRUMENT_JOURNEYS.distribution, 43), '43 SI');
  assert.equal(formatJourneyValue(INSTRUMENT_JOURNEYS.pulse, 61, true), '61 bpm');
});
