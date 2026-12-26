/**
 * The person's own heart and breath for the temple's ribbon and star.
 *
 * The ribbon follows the rate of each beat, not the strap's reported heart rate: that one is a
 * 10 second average, which flattens the swing of every breath and shows it seconds late.
 */

/** What the ribbon rests at when there is no heart to follow. */
export const RESTING_BPM = 62;

export interface TraceBeat {
  /** When the beat ended, epoch ms. */
  t: number;
  rrMs: number;
}

const FRESH_MS = 4000;

const median3 = (a: number, b: number, c: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

/**
 * The latest beats, oldest first. The ECG's R-peaks come first, because a strap reports its own
 * intervals up to a few seconds late; without a running ECG the intervals are counted back from now.
 */
export function recentBeats(
  rPeaksMs: readonly number[],
  rrIntervals: readonly number[],
  nowMs: number
): TraceBeat[] {
  const newest = rPeaksMs[rPeaksMs.length - 1];
  if (rPeaksMs.length >= 4 && nowMs - newest < FRESH_MS) {
    const beats: TraceBeat[] = [];
    for (let i = 1; i < rPeaksMs.length; i++) {
      const rrMs = rPeaksMs[i] - rPeaksMs[i - 1];
      if (rrMs >= 300 && rrMs <= 2200) beats.push({ t: rPeaksMs[i], rrMs });
    }
    return beats;
  }
  const beats: TraceBeat[] = [];
  let t = nowMs;
  for (let i = rrIntervals.length - 1; i >= 0 && beats.length < 64; i--) {
    beats.push({ t, rrMs: rrIntervals[i] });
    t -= rrIntervals[i];
  }
  return beats.reverse();
}

/** Heart rate at a moment: the middle one of the last three beats, so one skipped beat leaves no spike. */
export function rateAt(beats: readonly TraceBeat[], atMs: number): number | null {
  let i = beats.length - 1;
  while (i > 0 && beats[i].t > atMs) i--;
  if (i < 0) return null;
  const rr = median3(beats[i].rrMs, beats[Math.max(0, i - 1)].rrMs, beats[Math.max(0, i - 2)].rrMs);
  return Math.max(35, Math.min(195, 60_000 / rr));
}

/**
 * How fast the drawn breath should run, as a multiple of the breathing rate, to meet the breath the
 * strap feels. It only ever hurries or lingers: the star never jumps and never moves backwards.
 */
export function breathPace(drawnRad: number, feltRad: number): number {
  const ahead = Math.atan2(Math.sin(feltRad - drawnRad), Math.cos(feltRad - drawnRad));
  return Math.max(0.4, Math.min(1.8, 1 + 0.6 * ahead));
}
