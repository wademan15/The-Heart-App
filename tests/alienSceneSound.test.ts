import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ALIEN_SCENE_SOUNDS, HeartMelody, arrivalMusicLevel, callingPhrase, moteNotes, pentatonicRatio } from '../services/alienSceneSound.ts';

const all = Object.entries(ALIEN_SCENE_SOUNDS);

test('all 25 scenes have a sound world, and no two share one or breathe alike', () => {
  assert.equal(all.length, 25);
  for (let c = 0; c < 5; c++) for (let k = 0; k < 5; k++) assert.ok(ALIEN_SCENE_SOUNDS[`${c}${k}`]);
  const music = all.map(([, s]) => [s.pad, s.bass, s.tune, s.style, s.texture, s.chords].join());
  const breaths = all.map(([, s]) => JSON.stringify([s.breath.noise, s.breath.low, s.breath.high, s.breath.focus, s.breath.voice]));
  assert.equal(new Set(music).size, 25);
  assert.equal(new Set(breaths).size, 25);
  const places = all.flatMap(([, s]) => [s.scattered?.[0], s.inTune?.[0]]).filter(Boolean) as string[];
  assert.equal(new Set(places).size, places.length, 'a recording belongs to one scene only');
  for (const p of places) assert.ok(existsSync(new URL(`../public/audio/soundscapes/${p}.mp3`, import.meta.url)), p);
});

test('no scene uses a sound that reads as a threat', () => {
  const threat = /thunder|owl|loon|whale|ice_shelf|cicada/;
  for (const [id, s] of all) {
    assert.ok(!threat.test(`${s.scattered?.[0]} ${s.inTune?.[0]}`), id);
    assert.ok((s.scattered?.[1] ?? 0) <= 0.5 && (s.inTune?.[1] ?? 0) <= 0.5, `${id} place too loud`);
    // The air stays in the band of a calm voice, without a whistle or a tremble
    assert.ok(s.breath.low >= 200 && s.breath.high <= 2600 && s.breath.high >= s.breath.low * 2, `${id} breath band`);
    assert.ok(s.breath.focus <= 2.4, `${id} whistles`);
    assert.ok(s.breath.flutter[0] <= 4.5 && s.breath.flutter[1] <= 0.3, `${id} trembles`);
    assert.ok(!s.motes || s.motes[0] <= 4, `${id} too busy`);
  }
});

test('the breath instrument climbs, so in and out are never confused', () => {
  for (const [id, s] of all) for (let i = 1; i < s.breath.climb.length; i++) assert.ok(s.breath.climb[i] > s.breath.climb[i - 1], id);
});

test('the melody follows the heart rate: faster is higher, slower is lower', () => {
  const m = new HeartMelody();
  const notes: { bpm: number; d: number }[] = [];
  for (let i = 0; i < 120; i++) {
    const bpm = 66 + 7 * Math.sin((i / 11) * Math.PI * 2);
    const d = m.next(60000 / bpm);
    if (i > 40) notes.push({ bpm, d: d as number });
  }
  assert.ok(notes.filter((n) => n.bpm > 71).every((n) => n.d >= 2));
  assert.ok(notes.filter((n) => n.bpm < 61).every((n) => n.d <= -2));
  assert.equal(m.next(NaN), null);
  assert.equal(m.next(120), null);
});

test('pentatonicRatio crosses octaves both ways', () => {
  assert.equal(pentatonicRatio(0), 1);
  assert.equal(pentatonicRatio(5), 2);
  assert.ok(Math.abs(pentatonicRatio(-1) - 5 / 6) < 1e-9);
});

test('motes scatter when far and fall into one even figure when in tune', () => {
  const near = moteNotes(4, 9, 1);
  assert.deepEqual(near.map((n) => n.degree), [0, 2, 3, 5]);
  near.forEach((n, i) => assert.ok(Math.abs(n.at - (i + 1) / 5) < 1e-9));
  const far = new Set(Array.from({ length: 12 }, (_, b) => moteNotes(4, b, 0).map((n) => n.at.toFixed(2)).join()));
  assert.equal(far.size, 12);
});

test('the music steps back for an arrival gradually and never drops to silence', () => {
  let last = arrivalMusicLevel(0, true);
  for (let t = 0; t <= 14; t += 0.05) {
    const v = arrivalMusicLevel(t, true);
    assert.ok(v >= 0.33 && Math.abs(v - last) < 0.02, `jump at ${t}`);
    last = v;
  }
  assert.equal(arrivalMusicLevel(1e4, false), 1);
});

test('the call grows as the heart comes back, and only the arrival completes it', () => {
  const lengths = [0, 0.3, 0.6, 0.9].map((g) => callingPhrase(g).length);
  assert.deepEqual(lengths, [2, 3, 4, 4]);
  assert.equal(callingPhrase(0.9).at(-1), 2.5);
  // Open intervals at every distance: no semitone or tritone against the key
  for (const g of [0, 0.3, 0.6, 0.9]) for (const r of callingPhrase(g)) assert.ok([1, 1.5, 2, 2.25, 2.5].includes(r));
});
