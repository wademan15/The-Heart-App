/**
 * Deep breathing against stray beats.
 *
 * A slow, deep breath swings the heart rate far. At 6 breaths a minute a relaxed heart may run from 46
 * to 78 and back within ten seconds, so its slowest and fastest beats stand more than 20 % from the
 * middle of their neighbours, which is the usual mark of an early beat or a missed one. Thrown away,
 * exactly the beats that carry the most of the breath would be missing.
 *
 * What tells them apart is how they get there: a swing arrives in small steps from both sides, a
 * stray beat leaps. Every filter that compares a beat with the middle of its neighbours asks here
 * before it drops one.
 */
export function inSmoothSwing(rr: ArrayLike<number>, i: number, localMedian: number): boolean {
  const beat = rr[i];
  if (!(localMedian > 0) || Math.abs(beat - localMedian) > 0.45 * localMedian || i < 1) return false;
  const smallStep = Math.max(65, 0.14 * localMedian);
  const before = rr[i - 1];
  // The newest beat has nothing after it yet
  if (i > rr.length - 2) return Math.abs(beat - before) <= smallStep;

  const after = rr[i + 1];
  const bend = Math.abs(beat - 0.5 * (before + after));
  const step = Math.max(Math.abs(beat - before), Math.abs(after - beat));
  const largestStep = Math.max(
    step,
    i >= 2 ? Math.abs(before - rr[i - 2]) : step,
    i <= rr.length - 3 ? Math.abs(rr[i + 2] - after) : step
  );
  const onSlope = (beat - before) * (after - beat) >= -0.05 * localMedian * localMedian;
  return bend <= smallStep && largestStep <= Math.max(140, (onSlope ? 0.34 : 0.24) * localMedian);
}
