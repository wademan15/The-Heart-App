import test from 'node:test';
import assert from 'node:assert/strict';
import { TURNS, createShedding } from '../components/alien/scenes/shedding.ts';

const run = (s: ReturnType<typeof createShedding>, life: number, sec: number) => {
  for (let i = 0; i < sec * 20; i++) s.update(life, 1 / 20, false);
};
const held = (s: ReturnType<typeof createShedding>) => s.uniform.value.filter((v) => v.y < 0 && v.x > 0.99).length;

test('a full crown lets everything go when coherence is lost, and grows it all back', () => {
  const s = createShedding(4);
  s.update(1, 0, true);
  assert.equal(held(s), TURNS);
  run(s, 0, 12);
  assert.equal(held(s), 0);
  assert.ok(s.uniform.value.every((v) => v.y > 9 && v.z === 0), 'what fell is lying on the ground');
  run(s, 1, 20);
  assert.equal(held(s), TURNS);
});

test('a small wobble costs nothing and part of the way sheds only part', () => {
  const s = createShedding(4);
  s.update(0.7, 0, true);
  const before = held(s);
  for (let i = 0; i < 400; i++) s.update(0.7 + 0.015 * Math.sin(i * 0.3), 1 / 20, false);
  assert.equal(held(s), before);
  run(s, 0.4, 12);
  assert.ok(held(s) > 0 && held(s) < before);
});

test('nothing is pulled out of the air: new growth waits for the old to land and sink away', () => {
  const s = createShedding(4);
  s.update(1, 0, true);
  run(s, 0, 3);
  run(s, 1, 3);
  assert.ok(s.uniform.value.every((v) => v.y > 5 && v.z === 0));
});
