import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FOLLOWING, GuideLog, lungAngle, measureGuideLock, type TimedBeat } from '../services/guideLock.ts';
import { evaluateRhythmSmoothness } from '../services/rhythmSmoothness.ts';
import { BioSimEngine } from '../services/simulationEngine.ts';
import { noteSilence, timedBeats, type BeatSilence } from '../services/timedBeats.ts';

interface Segment {
  person: string;
  /** Breaths a minute the guide asked for. */
  pace: number;
  guided: number[];
  free: number[];
}
const { segments } = JSON.parse(
  readFileSync(new URL('./fixtures/guided-breathing.json', import.meta.url), 'utf8')
) as { segments: Segment[] };

const START = 1_000_000;

const beatsOf = (rrs: readonly number[]): TimedBeat[] => {
  let t = START;
  return rrs.map(rr => ({ t: (t += rr), rr }));
};

/** What the app would show every 4 s from 48 s on. */
function readings(s: Segment, kind: 'guided' | 'free'): number[] {
  const beats = beatsOf(s[kind]);
  const out: number[] = [];
  for (let now = START + 48_000; now <= beats[beats.length - 1].t; now += 4000) {
    const lock = measureGuideLock(beats, t => (t - START) / (60_000 / s.pace), START, now);
    if (lock.ready) out.push(lock.follow);
  }
  return out;
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const share = (a: number[]) => a.filter(v => v >= FOLLOWING).length / a.length;

test('real people: the score is high with the guide and low without it', () => {
  const guided = segments.map(s => readings(s, 'guided'));
  const free = segments.map(s => readings(s, 'free'));
  for (const person of new Set(segments.map(s => s.person))) {
    const of = (sets: number[][]) => median(sets.filter((_, i) => segments[i].person === person).flat());
    assert.ok(of(guided) > of(free), `${person}: ${of(guided)} with the guide, ${of(free)} without`);
  }
  assert.ok(share(guided.flat()) >= 0.75, `${share(guided.flat())} of guided readings follow`);
  assert.ok(share(free.flat()) <= 0.02, `${share(free.flat())} of free readings follow`);
});

test('real people: slow guided breathing is never called choppy', () => {
  for (const s of segments) {
    const beats = beatsOf(s.guided);
    for (let end = START + 60_000; end <= beats[beats.length - 1].t; end += 15_000) {
      const minute = beats.filter(b => b.t > end - 60_000 && b.t <= end).map(b => b.rr);
      const { smoothnessFactor } = evaluateRhythmSmoothness(minute, s.pace);
      assert.ok(smoothnessFactor >= 0.5, `${s.person} at ${s.pace}/min: ${smoothnessFactor}`);
    }
  }
});

/** A heart that swings `swing` beats a minute with the guide's own position. */
function followingBeats(log: GuideLog, untilMs: number, swing: number): TimedBeat[] {
  const out: TimedBeat[] = [];
  let t = START;
  while (t < untilMs) {
    const rr = 60_000 / (65 + (swing / 2) * Math.sin(2 * Math.PI * log.phaseAt(t)));
    t += rr;
    out.push({ t, rr });
  }
  return out;
}

test('a guide that changes pace is still followed, and the swing comes out in beats', () => {
  const log = new GuideLog();
  let place = 0;
  for (let ms = 0; ms <= 70_000; ms += 50) {
    const cycle = ms < 35_000 ? 10_000 : 12_000;
    log.note(START + ms, place % 1, cycle);
    place += 50 / cycle;
  }
  const now = START + 70_000;
  const lock = measureGuideLock(followingBeats(log, now, 16), log.phaseAt, START, now);
  assert.ok(lock.follow > 0.95, `follow ${lock.follow}`);
  assert.ok(Math.abs(lock.swingBpm - 16) < 1.5, `swing ${lock.swingBpm}`);
  assert.equal(log.paceSinceMs, START + 35_000);
});

test('the guide log starts over after a stop', () => {
  const log = new GuideLog();
  log.note(START, 0, 10_000);
  log.stop(START + 5000);
  assert.equal(log.startedAtMs, null);
  assert.equal(log.toggledAtMs, START + 5000);
  log.note(START + 9000, 0.5, 10_000);
  assert.equal(log.startedAtMs, START + 9000);
  assert.ok(Math.abs(log.phaseAt(START + 14_000) - 1) < 1e-9);
});

test('no score before 45 seconds, and none for a heart rate that never moves', () => {
  const phase = (t: number) => (t - START) / 10_000;
  const flat = beatsOf(Array(120).fill(900));
  assert.equal(measureGuideLock(flat, phase, START, START + 44_000).ready, false);
  assert.equal(measureGuideLock(flat, phase, START, START + 60_000).ready, false);
});

test('a 13 second dropout is left out of the clock and does not restart the score', () => {
  const log = new GuideLog();
  log.note(START, 0, 10_000);
  const all = followingBeats(log, START + 80_000, 16);
  const heard = all.filter(b => b.t < START + 50_000 || b.t > START + 63_000);

  // Beats arrive one a packet. The strap is silent in between.
  let silences: BeatSilence[] = [];
  heard.forEach((b, i) => {
    if (i > 0) silences = noteSilence(silences, b.t - heard[i - 1].t, [b.rr]);
  });
  assert.equal(silences.length, 1);

  const now = heard[heard.length - 1].t;
  const placed = timedBeats(heard.map(b => b.rr), now, silences);
  placed.forEach((b, i) => {
    const real = heard[heard.length - placed.length + i];
    assert.ok(Math.abs(b.t - real.t) < 5, `beat ${i}: ${b.t - real.t} ms off`);
  });
  const lock = measureGuideLock(placed, log.phaseAt, START, now);
  assert.ok(lock.ready && lock.follow > 0.95, `follow ${lock.follow}`);
});

test('beats that were only held up in the air leave no silence behind', () => {
  let silences = noteSilence([], 7000, [900]);
  assert.equal(silences.length, 1);
  silences = noteSilence(silences, 100, Array(7).fill(900));
  assert.deepEqual(silences, []);
});

test('the demo heart joins the guide and lets go when it stops', () => {
  const engine = new BioSimEngine(130, 'VAGAL_RECOVERY');
  engine.warmUp(30);
  const breath = { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 };
  const phase = (t: number) => (t - START) / 10_000;
  const beats: TimedBeat[] = [];
  let before = 0;
  let last = 0;
  const run = (fromMs: number, toMs: number, guided: boolean) => {
    for (let ms = fromMs; ms < toMs; ms += 1000 / 130) {
      const t = START + ms;
      engine.followGuide(guided ? lungAngle(phase(t), breath) : null);
      const { phase: beat } = engine.nextSample(1 / 130);
      if (before <= 0 && before > -1.5 && beat > 0) {
        if (last) beats.push({ t, rr: t - last });
        last = t;
      }
      before = beat;
    }
    return measureGuideLock(beats, phase, START + fromMs, START + toMs).follow;
  };
  const joined = run(0, 90_000, true);
  assert.ok(joined >= FOLLOWING, `follow ${joined} with the guide`);
  const alone = run(90_000, 200_000, false);
  assert.ok(alone < FOLLOWING, `follow ${alone} once the guide stopped`);
});
