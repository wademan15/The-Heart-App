/**
 * What the heart did in one session, small enough to keep with the saved entry: the heart rate
 * across the session, and the half minute before it against its last half minute. Built only
 * from beats that arrived, so a session without beats has no replay.
 */
import { timedBeats, type BeatSilence } from './timedBeats.ts';
import type { TimedBeat } from './guideLock.ts';

export interface ReplayMoment {
  /** Average heart rate. */
  bpm: number;
  /** Beats a minute between the slowest and fastest beat, averaged over 15 second stretches. */
  swing: number;
}

export interface SessionReplay {
  v: 1;
  /** Average heart rate per step; 0 where no beats came. */
  trace: number[];
  stepSec: number;
  /** Seconds of the trace that lie before the session began. 0 when no beats were there yet. */
  leadSec: number;
  before: ReplayMoment;
  after: ReplayMoment;
}

/** Shorter than this, the start and the end would be nearly the same beats. */
export const MIN_REPLAY_SEC = 60;
export const REPLAY_EDGE_SEC = 30;
const SWING_SEC = 15;
const MAX_POINTS = 150;
const MIN_STEP_SEC = 2;
const KEEP_MS = 3 * 60 * 60 * 1000;
/** Enough beats in a row to recognize where the last update ended. */
const TAIL = 6;

const round1 = (n: number): number => Math.round(n * 10) / 10;
const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / list.length;
const spanSec = (beats: readonly TimedBeat[]): number => beats.reduce((a, b) => a + b.rr, 0) / 1000;

/** Leaves out missed and doubled beats: those far from their neighbors. */
function cleanBeats(beats: readonly TimedBeat[]): TimedBeat[] {
  return beats.filter((b, i) => {
    if (!(b.rr >= 300 && b.rr <= 2000)) return false;
    const near = beats.slice(Math.max(0, i - 3), i + 4).map(n => n.rr).sort((x, y) => x - y);
    const middle = near[near.length >> 1];
    return Math.abs(b.rr - middle) <= middle * 0.3;
  });
}

function momentOf(beats: readonly TimedBeat[], fromMs: number, toMs: number): ReplayMoment | null {
  const inside = beats.filter(b => b.t > fromMs && b.t <= toMs);
  if (spanSec(inside) < ((toMs - fromMs) / 1000) * 0.6) return null;
  const swings: number[] = [];
  for (let at = fromMs; at < toMs; at += SWING_SEC * 1000) {
    const rates = inside.filter(b => b.t > at && b.t <= at + SWING_SEC * 1000).map(b => 60000 / b.rr);
    if (rates.length >= 6) swings.push(Math.max(...rates) - Math.min(...rates));
  }
  if (swings.length === 0) return null;
  return { bpm: round1(60000 / mean(inside.map(b => b.rr))), swing: round1(mean(swings)) };
}

export function buildSessionReplay(all: readonly TimedBeat[], startedAt: number, endedAt: number): SessionReplay | null {
  const lengthSec = (endedAt - startedAt) / 1000;
  if (!(lengthSec >= MIN_REPLAY_SEC)) return null;
  const edge = REPLAY_EDGE_SEC * 1000;
  const beats = cleanBeats(all.filter(b => b.t > startedAt - edge && b.t <= endedAt));
  if (spanSec(beats.filter(b => b.t > startedAt)) < lengthSec * 0.5) return null;

  const lead = momentOf(beats, startedAt - edge, startedAt);
  const before = lead ?? momentOf(beats, startedAt, startedAt + edge);
  const after = momentOf(beats, endedAt - edge, endedAt);
  if (!before || !after) return null;

  const leadSec = lead ? REPLAY_EDGE_SEC : 0;
  const totalSec = lengthSec + leadSec;
  const points = Math.min(MAX_POINTS, Math.floor(totalSec / MIN_STEP_SEC));
  const stepSec = totalSec / points;
  const from = startedAt - leadSec * 1000;
  const buckets: number[][] = Array.from({ length: points }, () => []);
  for (const b of beats) {
    if (b.t > from) buckets[Math.min(points - 1, Math.floor((b.t - from) / 1000 / stepSec))].push(b.rr);
  }
  return {
    v: 1,
    trace: buckets.map(rr => (rr.length ? round1(60000 / mean(rr)) : 0)),
    stepSec: Number(stepSec.toFixed(3)),
    leadSec,
    before,
    after
  };
}

const isMoment = (m: unknown): m is ReplayMoment =>
  Boolean(m) && Number.isFinite((m as ReplayMoment).bpm) && Number.isFinite((m as ReplayMoment).swing);

/** For replays read back from storage. */
export function isSessionReplay(value: unknown): value is SessionReplay {
  const r = value as SessionReplay | null | undefined;
  return (
    Boolean(r) &&
    r!.v === 1 &&
    Array.isArray(r!.trace) &&
    r!.trace.length > 1 &&
    r!.trace.every(n => Number.isFinite(n)) &&
    r!.stepSec > 0 &&
    Number.isFinite(r!.leadSec) &&
    isMoment(r!.before) &&
    isMoment(r!.after)
  );
}

/** One sentence on what changed. Differences too small to feel are called steady. */
export function describeReplay(replay: SessionReplay, isIntuitive: boolean): string {
  const from = Math.round(replay.before.bpm);
  const to = Math.round(replay.after.bpm);
  const a = replay.before.swing;
  const b = replay.after.swing;
  const wider = b - a >= 2 && b >= a * 1.25;
  const smaller = a - b >= 2 && b <= a * 0.8;
  if (!isIntuitive) {
    const rate = Math.abs(to - from) < 2 ? `Mean HR steady at ${to} bpm` : `Mean HR ${from} to ${to} bpm`;
    return `${rate}. HR swing ${a.toFixed(1)} to ${b.toFixed(1)} bpm.`;
  }
  const rate =
    Math.abs(to - from) < 2
      ? `Your heart held steady at ${to} beats a minute`
      : `Your heart ${to < from ? 'slowed' : 'sped up'} from ${from} to ${to} beats a minute`;
  return `${rate}${wider ? ', and its swing grew wider' : smaller ? ', and its swing grew smaller' : ''}.`;
}

export type BeatOrigin = 'hardware' | 'camera' | 'demo';

/** Every beat since the source last changed, up to three hours, so a long session still has its start. */
export class SessionBeats {
  private origin: BeatOrigin | null = null;
  private beats: TimedBeat[] = [];
  private tail: number[] = [];

  /** Takes the live list of beats each time it grows. No origin means the beats are not to be shown as a session. */
  note(
    rrIntervals: readonly number[],
    newestAtMs: number,
    silences: readonly BeatSilence[] | undefined,
    origin: BeatOrigin | null
  ): void {
    if (origin !== this.origin) {
      this.origin = origin;
      this.beats = [];
      this.tail = rrIntervals.slice(-TAIL);
      return;
    }
    if (origin === null) return;
    const fresh = this.countNew(rrIntervals);
    this.tail = rrIntervals.slice(-TAIL);
    if (fresh === 0) return;
    const last = this.beats.length ? this.beats[this.beats.length - 1].t : -Infinity;
    const timed = timedBeats(rrIntervals.slice(-fresh), newestAtMs, silences, KEEP_MS);
    // Packets jitter by a fraction of a second; beats must still follow each other
    let at = last;
    for (const beat of timed) {
      at = Math.max(at + 1, beat.t);
      this.beats.push({ t: at, rr: beat.rr });
    }
    const oldest = newestAtMs - KEEP_MS;
    if (this.beats[0].t < oldest) this.beats = this.beats.filter(b => b.t >= oldest);
  }

  replay(startedAt: number, endedAt: number): SessionReplay | null {
    return buildSessionReplay(this.beats, startedAt, endedAt);
  }

  /** The list is a moving window, so new beats are counted from where the last ones end. */
  private countNew(rr: readonly number[]): number {
    const { tail } = this;
    if (tail.length === 0) return rr.length;
    for (let k = 0; k + tail.length <= rr.length; k += 1) {
      const end = rr.length - k;
      if (tail.every((v, i) => rr[end - tail.length + i] === v)) return k;
    }
    return rr.length;
  }
}

export const sessionBeats = new SessionBeats();
