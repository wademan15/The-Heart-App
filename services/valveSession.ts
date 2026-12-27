/**
 * One visit to Valve Motion: how far the heart is open, the quiet time so far, and the clock that the
 * picture and the sound share. It lives outside the component, so going full screen or changing the
 * mode does not start it over.
 */
import {
  QUIET_FROM,
  StreamClock,
  easeOpen,
  clarityOf,
  openTarget,
  pictureMs,
  usualValveTimes,
  valveSounds,
  valveTimesOf,
  type ValveTimes
} from './valvePlayhead.ts';
import type { SeismicRawSnapshot } from './seismicDsp.ts';

/** Leaving for longer than this ends the visit. */
const SAME_VISIT_MS = 20_000;
/** Sounds are handed over this long before they are due, so a busy moment never makes them late. */
const SOUND_AHEAD_MS = 850;

export class ValveSession {
  startedAt = 0;
  /** Still time counts, and the heart opens, from Start until Stop. */
  begun = false;
  open = 0;
  quietSec = 0;
  /** This quiet stretch, and the longest one of the visit. */
  stretchSec = 0;
  longestSec = 0;
  beats: number[] = [];
  times: ValveTimes = usualValveTimes(null);
  private latestMs = 0;
  private target = 0;
  private lastTick = 0;
  private soundedTo = -Infinity;
  private readonly clock = new StreamClock();

  /** Opens the visit, or goes on with the one that was just left. */
  enter(now: number): void {
    if (now - this.lastTick > SAME_VISIT_MS) this.restart(now);
  }

  restart(now: number): void {
    this.startedAt = now;
    this.begun = false;
    this.open = this.quietSec = this.stretchSec = this.longestSec = this.target = 0;
    this.lastTick = now;
    this.beats = [];
    this.soundedTo = -Infinity;
  }

  /** Start: a fresh count. */
  begin(now: number): void {
    this.restart(now);
    this.begun = true;
  }

  /** Stop: the count stays as it was. */
  pause(): void {
    this.begun = false;
    this.stretchSec = 0;
  }

  /** What the last look at the signal said. */
  read(snap: SeismicRawSnapshot, readsClearly: boolean): void {
    this.target = openTarget(snap.stillness, readsClearly);
    if (readsClearly) this.times = valveTimesOf(snap);
  }

  /** `beats` are R peaks, or stand-ins for them worked out from the opening taps. */
  tick(now: number, latestMs: number, beats: readonly number[]): void {
    const dt = Math.max(0, Math.min(1.5, (now - this.lastTick) / 1000));
    this.lastTick = now;
    const flowing = latestMs > this.latestMs || dt < 0.05;
    if (latestMs < this.latestMs) this.soundedTo = -Infinity;
    this.latestMs = latestMs;
    this.beats = beats as number[];
    this.stalledSec = flowing ? 0 : this.stalledSec + dt;
    const stalled = this.stalledSec > 2 || !this.begun;
    for (let left = dt; left > 0; left -= 0.25) this.open = easeOpen(this.open, stalled ? 0 : this.target, Math.min(0.25, left));
    if (this.isQuiet() && !stalled) {
      this.quietSec += dt;
      this.stretchSec += dt;
      this.longestSec = Math.max(this.longestSec, this.stretchSec);
    } else {
      this.stretchSec = 0;
    }
  }
  private stalledSec = 0;

  /** How much the chest moves right now, in mG. */
  motionMg = 0;

  isQuiet(): boolean {
    return this.open >= QUIET_FROM;
  }

  /** Where the picture is in its beat right now. */
  picture(wallMs: number): number {
    return pictureMs(this.clock.at(wallMs, this.latestMs), this.beats, this.times);
  }

  /** How clearly the heart is heard and seen right now, 0 to 1. */
  clarity(): number {
    return clarityOf(this.motionMg, this.open);
  }

  /** Valves that shut soon, each with the seconds until then. Every one is given once. */
  dueSounds(wallMs: number): { kind: 'lub' | 'dub'; inSec: number }[] {
    const now = this.clock.at(wallMs, this.latestMs);
    const from = Math.max(this.soundedTo, now);
    const to = now + SOUND_AHEAD_MS;
    if (to <= from) return [];
    // A beat found late leaves its valve behind `from`: it is skipped, never crammed in
    this.soundedTo = to;
    return valveSounds(from, to, this.beats, this.times).map(s => ({ kind: s.kind, inSec: (s.at - now) / 1000 }));
  }

  ejectionSec(): number {
    return (this.times.ac - this.times.ao) / 1000;
  }
}

export const valveSession = new ValveSession();
