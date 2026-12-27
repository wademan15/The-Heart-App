import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { InstrumentJourneyService, parseJourneyStore, JOURNEY_STORAGE_KEY, type EndedVisit } from '../services/instrumentJourney.ts';
import { publishLiveHeart } from '../services/liveHeart.ts';
import { SessionEndingStore } from '../services/sessionEnding.ts';
import { SessionBeats, buildSessionReplay, describeReplay, isSessionReplay } from '../services/sessionReplay.ts';
import type { TimedBeat } from '../services/guideLock.ts';

const T0 = 1_800_000_000_000;

/** Beats from `fromSec` to `toSec` around T0, at a rate that may change with time. */
function beats(fromSec: number, toSec: number, bpmAt: (sec: number) => number): TimedBeat[] {
  const out: TimedBeat[] = [];
  let t = fromSec;
  for (;;) {
    const rr = 60 / bpmAt(t);
    t += rr;
    if (t > toSec) return out;
    out.push({ t: T0 + t * 1000, rr: rr * 1000 });
  }
}

/** 80 at rest, then slowing to 65 with a wide wave at six breaths a minute. */
const settling = (sec: number) => (sec < 0 ? 80 : 80 - 15 * Math.min(1, sec / 200) + 6 * Math.min(1, sec / 200) * Math.sin((2 * Math.PI * sec) / 10));

test('Before is the half minute ahead of the session, after is its last half minute', () => {
  const r = buildSessionReplay(beats(-60, 300, settling), T0, T0 + 300_000)!;
  assert.equal(r.leadSec, 30);
  assert.ok(Math.abs(r.before.bpm - 80) < 0.5, `before ${r.before.bpm}`);
  assert.ok(Math.abs(r.after.bpm - 65) < 1, `after ${r.after.bpm}`);
  assert.ok(r.before.swing < 1 && r.after.swing > 9, `swing ${r.before.swing} to ${r.after.swing}`);
  assert.equal(r.trace.length, 150);
  assert.ok(Math.abs(r.trace.length * r.stepSec - 330) < 0.5);
  assert.ok(r.trace.every(v => v > 0));
  assert.equal(describeReplay(r, true), 'Your heart slowed from 80 to 65 beats a minute, and its swing grew wider.');
  assert.match(describeReplay(r, false), /^Mean HR 80 to 65 bpm\. HR swing/);
  assert.ok(isSessionReplay(JSON.parse(JSON.stringify(r))));
  assert.ok(JSON.stringify(r).length < 1200, 'small enough to keep');
});

test('Without beats ahead of it, before is the first half minute', () => {
  const r = buildSessionReplay(beats(0, 120, () => 70), T0, T0 + 120_000)!;
  assert.equal(r.leadSec, 0);
  assert.equal(describeReplay(r, true), 'Your heart held steady at 70 beats a minute.');
});

test('No replay from a short session, from no beats, or from a session that was mostly silent', () => {
  assert.equal(buildSessionReplay(beats(-30, 40, () => 70), T0, T0 + 40_000), null);
  assert.equal(buildSessionReplay([], T0, T0 + 120_000), null);
  assert.equal(buildSessionReplay([...beats(0, 40, () => 70), ...beats(265, 300, () => 70)], T0, T0 + 300_000), null);
});

test('A dropout stays a gap, and one missed beat does not become a swing', () => {
  const gap = buildSessionReplay([...beats(-30, 100, () => 70), ...beats(130, 240, () => 70)], T0, T0 + 240_000)!;
  assert.ok(gap.trace.filter(v => v === 0).length >= 8);
  const list = beats(-30, 120, () => 70);
  const at = list.findIndex(b => b.t > T0 + 100_000);
  list.splice(at, 2, { t: list[at + 1].t, rr: list[at].rr + list[at + 1].rr });
  assert.ok(buildSessionReplay(list, T0, T0 + 120_000)!.after.swing < 0.5);
});

test('Beats are collected once from a moving window, and start over with a new source', () => {
  const store = new SessionBeats();
  const all = beats(-31, 125, sec => 70 + 5 * Math.sin(sec));
  const feed = (origin: 'hardware' | 'demo') => {
    for (let i = 0; i < all.length; i += 1) {
      const window = all.slice(Math.max(0, i - 39), i + 1).map(b => b.rr);
      store.note(window, all[i].t, [], origin);
      store.note(window, all[i].t, [], origin);
    }
  };
  feed('hardware');
  const collected = (store as unknown as { beats: TimedBeat[] }).beats;
  assert.equal(collected.length, all.length - 1);
  assert.ok(store.replay(T0, T0 + 120_000));
  store.note([800], T0 + 130_000, [], 'demo');
  assert.equal(store.replay(T0, T0 + 120_000), null);
});

function visitRig() {
  const clock = { ms: T0 };
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  const service = new InstrumentJourneyService({ now: () => clock.ms, storage });
  const ended: (EndedVisit | null)[] = [];
  service.onVisitEnd(e => ended.push(e));
  service.setReplayReader((from, to) => buildSessionReplay(beats(0, 100_000, () => 60).filter(b => b.t <= to), from, to));
  const run = (seconds: number, source: 'hardware' | null = 'hardware') => {
    for (let i = 0; i < seconds; i += 1) {
      clock.ms += 1000;
      publishLiveHeart({ source, bpm: 60, rrIntervals: [1000], rrAt: clock.ms, isPaced: false, getBalance: () => 0 });
      service.report('spectral', 2);
      service.tick();
    }
  };
  const stored = () => parseJourneyStore(map.get(JOURNEY_STORAGE_KEY) ?? null).spectral ?? [];
  return { service, ended, run, stored };
}

test('Leaving an instrument after a real visit ends it once, with the replay in its one entry', () => {
  const { service, ended, run, stored } = visitRig();
  service.open('spectral');
  run(150);
  assert.equal(ended.length, 0);
  service.close('spectral');
  run(1);
  assert.equal(ended.length, 0, 'a step into full screen is not an ending');
  run(30);
  assert.equal(ended.length, 1);
  assert.equal(ended[0]!.id, 'spectral');
  assert.equal(stored().length, 1);
  assert.ok(isSessionReplay(stored()[0].replay));
});

test('Coming straight back takes the offer away and continues the same visit', () => {
  const { service, ended, run, stored } = visitRig();
  service.open('spectral');
  run(130);
  service.close('spectral');
  run(5);
  service.open('spectral');
  assert.deepEqual(ended.map(e => e === null), [false, true]);
  run(20);
  service.close('spectral');
  run(5);
  assert.equal(ended.length, 3);
  assert.equal(stored().length, 1);
});

test('A visit with a breath session points to it: no second copy and no second ending', () => {
  const { service, ended, run, stored } = visitRig();
  service.open('spectral');
  run(150);
  service.noteSession('calm-1');
  service.close('spectral');
  run(5);
  assert.equal(ended.length, 0);
  assert.equal(stored()[0].sessionId, 'calm-1');
  assert.equal(stored()[0].replay, undefined);
});

test('A demo visit neither saves nor ends, and only the newest replays are kept', () => {
  const { service, ended, run, stored } = visitRig();
  service.open('spectral');
  run(200, null);
  service.close('spectral');
  run(30, null);
  assert.equal(ended.length, 0);
  assert.equal(stored().length, 0);
  for (let i = 0; i < 7; i += 1) {
    service.open('spectral');
    run(125);
    service.close('spectral');
    run(25);
  }
  assert.equal(stored().length, 7);
  assert.equal(stored().filter(v => v.replay).length, 5);
  assert.ok(stored()[6].replay);
});

test('A broken stored replay is dropped and its visit stays', () => {
  const raw = JSON.stringify({ visits: { spectral: [{ at: T0, sec: 130, value: 2, holdSec: 0, replay: { v: 1, trace: ['x'] } }] } });
  assert.deepEqual(parseJourneyStore(raw).spectral, [{ at: T0, sec: 130, value: 2, holdSec: 0 }]);
});

test('An offer can be opened or dropped, and opening one clears it', () => {
  const store = new SessionEndingStore();
  const replay = buildSessionReplay(beats(0, 120, () => 70), T0, T0 + 120_000)!;
  store.offer({ kind: 'visit', id: 'spectral', label: '', durationSec: 120, replay, source: 'hardware' });
  store.openOffer();
  assert.equal(store.getState().open?.id, 'spectral');
  assert.equal(store.getState().offered, null);
  store.close();
  assert.equal(store.getState().open, null);
});

test('A demo session is made but never saved', () => {
  const app = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /source === 'demo' \? makeCalmEntry\(result\) : appendCalmEntry\(result\)\.entry/);
  assert.equal(app.match(/appendCalmEntry\(/g)?.length, 1);
});
