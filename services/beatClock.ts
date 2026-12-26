/**
 * Wall-clock beat times from the live sensor, for lining the heart up with outside signals.
 * Listens to `liveHeart`, which publishes real sensor beats only: demo and replay never get in.
 */
import type { BeatPoint } from './earthFieldDsp.ts';
import { getLiveHeart, subscribeLiveHeart, type LiveHeart } from './liveHeart.ts';

const KEEP_MS = 65 * 60_000;
const TAIL = 8;
/** Further off than this means beats went missing, so the clock restarts from the newest arrival. */
const LATE_MS = 2500;
const EARLY_MS = -1500;
const STEER = 0.05;

/** Intervals added since `prev`, or null when the list was replaced. */
export function newIntervals(prev: readonly number[], next: readonly number[]): readonly number[] | null {
  if (prev.length === 0) return null;
  const tail = prev.slice(-TAIL);
  const matches = (added: number) => {
    const at = next.length - added - tail.length;
    return at >= 0 && tail.every((v, i) => next[at + i] === v);
  };
  const grown = next.length - prev.length;
  if (grown > 0 && matches(grown)) return next.slice(-grown);
  for (let added = 0; added <= 40; added++) if (matches(added)) return added ? next.slice(-added) : [];
  return null;
}

export class BeatClock {
  private beats: BeatPoint[] = [];
  private lastRr: readonly number[] = [];
  private lastAt = 0;
  private source: LiveHeart['source'] = null;

  ingest(heart: Pick<LiveHeart, 'source' | 'rrIntervals' | 'rrAt'>): void {
    if (heart.source === null) {
      this.lastRr = [];
      return;
    }
    if (heart.source !== this.source) {
      this.source = heart.source;
      this.beats = [];
      this.lastRr = [];
    }
    const rr = heart.rrIntervals;
    if (rr.length === 0) {
      this.lastRr = [];
      return;
    }
    if (heart.rrAt === this.lastAt) return;
    const added = newIntervals(this.lastRr, rr) ?? rr.slice(-1);
    this.lastRr = rr;
    this.lastAt = heart.rrAt;
    if (added.length === 0) return;

    const span = added.reduce((a, b) => a + b, 0);
    const prev = this.beats[this.beats.length - 1];
    const error = prev ? heart.rrAt - (prev.t + span) : Infinity;
    const keep = error <= LATE_MS && error >= EARLY_MS;
    let t = keep && prev ? prev.t + error * STEER : heart.rrAt - span;
    for (const v of added) {
      t += v;
      const last = this.beats[this.beats.length - 1];
      if (!last || t > last.t) this.beats.push({ t, rr: v });
    }
    const cut = heart.rrAt - KEEP_MS;
    if (this.beats[0].t < cut) this.beats = this.beats.filter(b => b.t >= cut);
  }

  list(): readonly BeatPoint[] {
    return this.beats;
  }
}

const clock = new BeatClock();
let listening = false;

/** Starts recording beat times. Safe to call again. */
export function startBeatClock(): void {
  if (listening) return;
  listening = true;
  clock.ingest(getLiveHeart());
  subscribeLiveHeart(() => clock.ingest(getLiveHeart()));
}

export const getBeatTimes = (): readonly BeatPoint[] => clock.list();
