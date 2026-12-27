/** Beat times from intervals: the strap sends how long each beat took, and now and then nothing at all. */
import type { TimedBeat } from './guideLock.ts';

/** A stretch without beats. */
export interface BeatSilence {
  /** Beats that have come since. */
  beats: number;
  ms: number;
}

/** A dropout no longer than this keeps the beats from before it. After a longer one, everything starts over. */
export const KEEP_BEATS_MS = 120_000;
/** Packets come about once a second and may be a little late. */
const LATE_PACKET_MS = 4000;
/** Beats held up in the air arrive all at once, soon after a silence that then was none. */
const CATCH_UP_BEATS = 30;
const REMEMBER_BEATS = 1500;

/** Adds the newest beats. `elapsedMs` is the time since the beats before them arrived. */
export function noteSilence(prev: readonly BeatSilence[], elapsedMs: number, rrMs: readonly number[]): BeatSilence[] {
  const slack = elapsedMs - rrMs.reduce((a, b) => a + b, 0);
  const next = prev.map(s => ({ ...s }));
  const last = next[next.length - 1];
  if (slack > LATE_PACKET_MS) next.push({ beats: 0, ms: slack });
  else if (slack < 0 && last && last.beats < CATCH_UP_BEATS) last.ms = Math.max(0, last.ms + slack);
  for (const s of next) s.beats += rrMs.length;
  return next.filter(s => s.ms > 0 && s.beats < REMEMBER_BEATS);
}

/** The beats of the last `spanMs`, oldest first, counted back from the newest one with the silences left out. */
export function timedBeats(
  rrIntervals: readonly number[],
  newestAtMs: number,
  silences: readonly BeatSilence[] = [],
  spanMs = 90_000
): TimedBeat[] {
  const out: TimedBeat[] = [];
  let t = newestAtMs;
  for (let i = rrIntervals.length - 1; i >= 0 && newestAtMs - t <= spanMs; i--) {
    out.push({ t, rr: rrIntervals[i] });
    t -= rrIntervals[i];
    const since = rrIntervals.length - i;
    for (const s of silences) if (s.beats === since) t -= s.ms;
  }
  return out.reverse();
}
