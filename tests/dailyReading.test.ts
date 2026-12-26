import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNormalRange,
  computeReadingNumbers,
  computeReadingStreak,
  computeRollingMean,
  loadDailyReadings,
  saveDailyReading,
  takeLastSeconds,
  updateDailyReadingTags,
  type DailyReading
} from '../services/dailyReading.ts';
import { getReadingRun, startDailyReading } from '../services/dailyReadingRunner.ts';
import { publishLiveHeart, type LiveHeart } from '../services/liveHeart.ts';
import { toggleSessionTag } from '../services/sessionTags.ts';
import { getCosmicContext } from '../services/cosmicContext.ts';
import { loadH10Recording } from './helpers/h10Replay.ts';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k)
};
beforeEach(() => store.clear());

const at = (day: string, hour = 8) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime();
const reading = (dateKey: string, lnRmssd: number): DailyReading => ({
  id: dateKey,
  dateKey,
  timestamp: at(dateKey),
  restingBpm: 60,
  rmssdMs: Math.exp(lnRmssd),
  lnRmssd,
  sdnnMs: 50,
  balance: 60,
  repairedShare: 0,
  beats: 120,
  source: 'hardware',
  context: getCosmicContext(at(dateKey), 0)
});

test('a reading on the real H10 rest recording matches plain formulas over the same two minutes', () => {
  const rr = loadH10Recording('rest').strapRr.map(b => b.rrMs);
  const beats = takeLastSeconds(rr, 120);
  const total = beats.reduce((a, b) => a + b, 0);
  assert.ok(total <= 120_000 && total > 117_000, `covers ${total} ms`);
  assert.deepEqual(beats, rr.slice(-beats.length));

  const got = computeReadingNumbers(beats)!;
  const diffs = beats.slice(1).map((v, i) => v - beats[i]);
  const rmssd = Math.sqrt(diffs.reduce((a, d) => a + d * d, 0) / diffs.length);
  const bpm = 60000 / (total / beats.length);
  assert.ok(Math.abs(got.rmssdMs - rmssd) / rmssd < 0.02, `${got.rmssdMs} vs ${rmssd}`);
  assert.ok(Math.abs(got.restingBpm - bpm) < 0.3, `${got.restingBpm} vs ${bpm}`);
  assert.ok(Math.abs(got.lnRmssd - Math.log(got.rmssdMs)) < 0.01);
  assert.ok(got.repairedShare < 0.02);
});

test('too few beats give no reading', () => {
  assert.equal(computeReadingNumbers(Array(60).fill(900)), null);
  assert.equal(computeReadingNumbers([]), null);
});

test('normal range is the mean and one SD of the 60 days before, on a fixed series', () => {
  const base = [3.0, 3.2, 3.4, 3.6].map((v, i) => reading(`2026-12-0${i + 1}`, v));
  const old = reading('2026-09-01', 9);
  const today = reading('2026-12-10', 3.7);
  const r = computeNormalRange([today, ...base, old], today)!;
  assert.equal(r.n, 4);
  assert.ok(Math.abs(r.mean - 3.3) < 1e-9);
  assert.ok(Math.abs(r.sd - Math.sqrt(0.2 / 3)) < 1e-9);
  assert.equal(r.state, 'above');
  assert.equal(computeNormalRange(base, reading('2026-12-10', 3.3))!.state, 'within');
  assert.equal(computeNormalRange(base, reading('2026-12-10', 2.9))!.state, 'below');
  assert.equal(computeNormalRange(base.slice(1), today), null, 'four readings are not enough');
});

test('rolling mean covers seven calendar days', () => {
  const r = computeRollingMean([reading('2026-12-08', 4), reading('2026-12-01', 2), reading('2026-12-07', 3)]);
  assert.deepEqual(r.map(p => [p.mean, p.n]), [[2, 1], [2.5, 2], [3.5, 2]]);
});

test('streak counts back from today or yesterday', () => {
  const rs = ['2026-12-05', '2026-12-06', '2026-12-03'].map(d => reading(d, 3));
  assert.equal(computeReadingStreak(rs, at('2026-12-06')), 2);
  assert.equal(computeReadingStreak(rs, at('2026-12-07')), 2);
  assert.equal(computeReadingStreak(rs, at('2026-12-08')), 0);
});

test('a later reading replaces the same day and keeps its tags', () => {
  const { id: _i, dateKey: _d, ...first } = reading('2026-12-05', 3);
  const a = saveDailyReading(first)!;
  updateDailyReadingTags(a.id, ['alcohol']);
  saveDailyReading({ ...first, timestamp: at('2026-12-05', 20), lnRmssd: 3.5 });
  const all = loadDailyReadings();
  assert.equal(all.length, 1);
  assert.equal(all[0].lnRmssd, 3.5);
  assert.deepEqual(all[0].tags, ['alcohol']);
});

test('sleep tags replace each other, other tags stack', () => {
  assert.deepEqual(toggleSessionTag(['sleep_poor', 'alcohol'], 'sleep_good'), ['alcohol', 'sleep_good']);
  assert.deepEqual(toggleSessionTag(['alcohol'], 'alcohol'), []);
});

/** Plays beats in real order against a mocked clock, the way App.tsx publishes them. */
function live(rr: number[], over: (t: number) => Partial<LiveHeart> | null) {
  const start = at('2026-12-06');
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: start });
  try {
    const seen: number[] = Array(200).fill(500); // earlier beats must not leak into the reading
    const push = (t: number) => {
      const extra = over(t);
      if (!extra) return;
      publishLiveHeart({
        source: 'hardware', bpm: 60, rrIntervals: [...seen], rrAt: Date.now(), isPaced: false, getBalance: () => 71, ...extra
      });
    };
    push(0);
    startDailyReading();
    let elapsed = 0;
    for (const v of rr) {
      mock.timers.tick(Math.round(v));
      elapsed += v;
      seen.push(v);
      push(elapsed);
      if (!getReadingRun().running) break;
    }
  } finally {
    mock.timers.reset();
  }
  return getReadingRun();
}

test('the two-minute run saves one stamped reading from the real recording', () => {
  const rr = loadH10Recording('rest').strapRr.map(b => b.rrMs);
  const run = live([...rr, ...rr], () => ({}));
  assert.equal(run.running, false);
  assert.equal(run.stopped, null);
  const [r] = loadDailyReadings();
  assert.equal(r.source, 'hardware');
  assert.equal(r.balance, 71);
  assert.equal(r.context.at, r.timestamp);
  assert.ok(r.restingBpm < 110, 'the 120 bpm beats from before the start are left out');
});

test('demo, lost signal and guided breath never save a reading', () => {
  const rr = Array(200).fill(900);
  assert.equal(live(rr, () => ({ source: null })).running, false);
  assert.equal(live(rr, t => (t > 30_000 ? { source: null } : {})).stopped, 'signal_lost');
  assert.equal(live(rr, t => (t > 30_000 ? null : {})).stopped, 'signal_lost');
  assert.equal(live(rr, t => ({ isPaced: t > 30_000 })).stopped, 'paced');
  assert.equal(loadDailyReadings().length, 0);
});
