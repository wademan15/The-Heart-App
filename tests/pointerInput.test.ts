import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptPointerInstruction,
  isCoarsePointer,
  subscribeCoarsePointer
} from '../services/pointerInput.ts';

test('isCoarsePointer detects (pointer: coarse) and handles missing matchMedia safely', () => {
  assert.equal(isCoarsePointer(null), false);
  assert.equal(
    isCoarsePointer(query => ({ matches: query === '(pointer: coarse)' })),
    true
  );
  assert.equal(
    isCoarsePointer(query => ({ matches: query === '(pointer: fine)' })),
    false
  );
});

test('subscribeCoarsePointer notifies listeners on media query change and unsubscribes cleanly', () => {
  let handler: (() => void) | null = null;
  let calls = 0;
  const unsubscribe = subscribeCoarsePointer(
    () => {
      calls += 1;
    },
    () => ({
      matches: true,
      addEventListener: (_type, fn) => {
        handler = fn;
      },
      removeEventListener: (_type, fn) => {
        if (handler === fn) handler = null;
      }
    })
  );

  assert.ok(handler !== null);
  handler!();
  assert.equal(calls, 1);
  unsubscribe();
  assert.equal(handler, null);
});

test('adaptPointerInstruction replaces Hover instructions with Touch on touch devices only', () => {
  const cases: Array<[string, string]> = [
    [
      'Hover anywhere on the wave to inspect individual heartbeats.',
      'Touch anywhere on the wave to inspect individual heartbeats.'
    ],
    [
      'Hover across the day to see how your calm reserve rises overnight.',
      'Touch across the day to see how your calm reserve rises overnight.'
    ],
    [
      'Hover over any ribbon on the weave to see how many beats apart your rhythm matches.',
      'Touch any ribbon on the weave to see how many beats apart your rhythm matches.'
    ],
    [
      'Hover or tap any cell to compare two moments.',
      'Touch any cell to compare two moments.'
    ],
    [
      'Pause to look closely while hovering the scope to inspect beat intervals.',
      'Pause to look closely while touching the scope to inspect beat intervals.'
    ]
  ];

  for (const [desktopText, touchText] of cases) {
    assert.equal(adaptPointerInstruction(desktopText, false), desktopText);
    assert.equal(adaptPointerInstruction(desktopText, true), touchText);
    assert.doesNotMatch(adaptPointerInstruction(desktopText, true), /\bhover/i);
  }
});
