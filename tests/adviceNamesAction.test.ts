import test from 'node:test';
import assert from 'node:assert/strict';
import { adviceNamesAction } from '../utils/adviceNamesAction.ts';

test('a phone brings out an extra button only when the sentence names it', () => {
  const advice = 'Sit how you want to rest, then tap Set Upright to save your center.';
  assert.equal(adviceNamesAction(advice, 'Set Upright'), true);
  assert.equal(adviceNamesAction(advice, 'Drift Chimes'), false);
  assert.equal(adviceNamesAction('Paused. Tap Resume to go on.', ' Resume '), true);
  assert.equal(adviceNamesAction('Your rhythm will resume in a moment.', 'Resume'), false);
  assert.equal(adviceNamesAction(advice, ''), false);
});
