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
  if (largestStep > Math.max(140, (onSlope ? 0.34 : 0.24) * localMedian)) return false;
  if (bend <= smallStep) return true;
  // A fit heart at rest has only four or five beats in a breath, so it turns sharply at the top and
  // bottom of every breath. A turn as sharp as its usual ones is no stray beat, as long as the rhythm
  // goes by breaths.
  return goesByBreaths(rr, i) && bend <= usualLimit(rr, i, k => Math.abs(rr[k] - 0.5 * (rr[k - 1] + rr[k + 1])));
}

/** Beats on each side that show how this heart usually moves. */
const USUAL_REACH = 45;

/** The most a step or a turn usually measures around beat i: well past what most of them do. */
function usualLimit(rr: ArrayLike<number>, i: number, sizeAt: (k: number) => number): number {
  const sizes: number[] = [];
  for (let k = Math.max(1, i - USUAL_REACH); k <= Math.min(rr.length - 2, i + USUAL_REACH); k++) sizes.push(sizeAt(k));
  if (sizes.length < 18) return 0;
  sizes.sort((a, b) => a - b);
  const at = (share: number) => sizes[Math.round(share * (sizes.length - 1))];
  return Math.max(2 * at(0.5), 2.6 * (at(0.75) - at(0.25)));
}

/**
 * With three to six beats in a breath the heart moves the other way two beats later. An irregular rhythm
 * keeps no such order, and one that alternates moves the same way again.
 */
function goesByBreaths(rr: ArrayLike<number>, i: number): boolean {
  let together = 0;
  let all = 0;
  for (let k = Math.max(1, i - USUAL_REACH); k <= Math.min(rr.length - 3, i + USUAL_REACH); k++) {
    const now = rr[k] - rr[k - 1];
    const later = rr[k + 2] - rr[k + 1];
    together += now * later;
    all += 0.5 * (now * now + later * later);
  }
  return together < -0.4 * all;
}

/**
 * Early beats that hide in the usual spread: 1 for each such beat and for the pause after it.
 *
 * Many early beats come only 10 to 20 % early, too close to the middle of their neighbours to stand
 * out. Their mark is a jump and a jump straight back, both far beyond this heart's usual step from beat
 * to beat. Left in, four of them in a hundred beats triple the RMSSD of a calm heart.
 *
 * After Lipponen and Tarvainen 2019 (J Med Eng Technol 43:173-181): the limit is 5.2 times the quartile
 * deviation of the steps, their c1 is 0.13 and c2 0.17. It is never under 7 % of the beat, so that a
 * very even heart is not held to a few milliseconds, nor under twice the middle step, so that a rhythm
 * that alternates all the time stays what it is.
 */
export function earlyBeats(rr: ArrayLike<number>): Uint8Array {
  const n = rr.length;
  const early = new Uint8Array(n);
  if (n < 20) return early;
  const stepAt = (k: number) => Math.abs(rr[k] - rr[k - 1]);
  for (let i = 1; i < n - 1; i++) {
    const size = stepAt(i);
    const way = Math.sign(rr[i] - rr[i - 1]);
    const next = way * (rr[i + 1] - rr[i]);
    const floor = 0.035 * (rr[i] + rr[i - 1]);
    if (size <= floor || next >= 0) continue;
    const limit = Math.max(floor, usualLimit(rr, i, stepAt));
    if (size <= limit) continue;

    const before = i >= 2 ? way * (rr[i - 1] - rr[i - 2]) : 0;
    if (Math.max(before, next) < -0.13 * size - 0.17 * limit) {
      // There, back and home again: the early beat and its pause
      early[i - 1] = 1;
      early[i] = 1;
    } else if (next < -limit) {
      early[i] = 1;
    }
  }
  return early;
}
