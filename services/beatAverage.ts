/**
 * Is an averaged heartbeat real, or sensor noise that happened to line up?
 *
 * Averaging N stretches of pure noise still leaves a wiggle, and a peak finder always finds the
 * biggest one. A deflection counts only when it stands several standard errors above zero.
 * Shared by every engine that times the heart's mechanical beat.
 */

/** Start of the QRS to the R peak where the ECG has not shown it yet. A pre-ejection period starts there, not at the R peak. */
export const TYPICAL_QRS_LEAD_MS = 40;

/** Standard errors a deflection must reach. Noise gets there about once in a million averages. */
export const BEAT_STANDS_OUT_SE = 5;
/**
 * What stood out a moment ago stays while it still has this many at the same spot. The height itself
 * varies by one, so a single limit in the middle of its range shows and hides it every few seconds.
 */
export const BEAT_STAYS_SE = 3;

/**
 * Standard error of the averaged beat at every moment: the larger of the spread at that moment
 * and the spread over the whole window, so a few beats that agree by luck do not pass.
 */
export function averagedBeatStandardError(
  beats: readonly ArrayLike<number>[],
  mean: ArrayLike<number>
): Float32Array {
  const n = beats.length;
  const points = mean.length;
  const se = new Float32Array(points);
  if (n < 2 || points === 0) return se.fill(Infinity);
  let pooled = 0;
  for (let k = 0; k < points; k++) {
    let ss = 0;
    for (const beat of beats) {
      const d = beat[k] - mean[k];
      ss += d * d;
    }
    se[k] = ss / (n - 1);
    pooled += se[k] / points;
  }
  for (let k = 0; k < points; k++) se[k] = Math.sqrt(Math.max(se[k], pooled) / n);
  return se;
}

export function standsOut(
  mean: ArrayLike<number>,
  standardError: ArrayLike<number>,
  index: number,
  limitSe = BEAT_STANDS_OUT_SE
): boolean {
  const height = Math.abs(mean[index]);
  return height > 1e-9 && height >= limitSe * standardError[index];
}

/** Sub-sample offset (-0.5..0.5) of the extremum at `index`, from a parabola through 3 points. */
export function parabolicOffset(y: ArrayLike<number>, index: number): number {
  if (index <= 0 || index >= y.length - 1) return 0;
  const sign = y[index] >= 0 ? 1 : -1;
  const before = y[index - 1] * sign;
  const at = y[index] * sign;
  const after = y[index + 1] * sign;
  const den = before - 2 * at + after;
  return den < -1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (before - after)) / den)) : 0;
}

/**
 * Largest deflection between two indices (inclusive). With `preferOutward`, an outward
 * (positive) peak wins when it is at least that share of the largest one. -1 when all zero.
 */
export function largestDeflection(
  y: ArrayLike<number>,
  from: number,
  to: number,
  preferOutward = 0
): number {
  let best = -1;
  let bestAbs = 0;
  let outward = -1;
  let outwardHeight = 0;
  for (let k = Math.max(0, from); k <= Math.min(y.length - 1, to); k++) {
    if (Math.abs(y[k]) > bestAbs) {
      bestAbs = Math.abs(y[k]);
      best = k;
    }
    if (y[k] > outwardHeight) {
      outwardHeight = y[k];
      outward = k;
    }
  }
  return preferOutward > 0 && outward >= 0 && outwardHeight >= bestAbs * preferOutward ? outward : best;
}

/** Highest outward (positive) top between two indices, with lower points on both sides. -1 without one. */
export function outwardTop(y: ArrayLike<number>, from: number, to: number): number {
  let best = -1;
  for (let k = Math.max(1, from); k <= Math.min(y.length - 2, to); k++) {
    if (y[k] > y[k - 1] && y[k] >= y[k + 1] && y[k] > (best < 0 ? 0 : y[best])) best = k;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Chest motion averaged over the ECG's own beats
// ---------------------------------------------------------------------------

export interface BeatMotion {
  /** Beats in the average. */
  beats: number;
  /** R-peak to the main outward push of the chest (aortic valve opening), ms. */
  valveDelayMs: number;
  /** Height of that push in the averaged beat, mG. */
  thumpMg: number;
  /** Sideways vibration during ejection against the outward vibration, noise taken out. */
  shearThrustRatio: number;
}

const STEP_MS = 5;
const PRE_MS = 60;
const POST_MS = 260;
/** Half of the moving average that is subtracted to remove breathing and posture. */
const DRIFT_HALF_MS = 60;
const POINTS = (PRE_MS + POST_MS) / STEP_MS + 1;
const PAD = DRIFT_HALF_MS / STEP_MS;
const MIN_BEATS = 8;
const MAX_BEATS = 20;
/** A beat this many times stronger than its neighbours is the wearer moving, not the heart. */
const MOTION_OUTLIER = 3.5;
/** After this long without a usable beat, the average no longer describes now. */
const STALE_MS = 15_000;

/** One axis of one beat on the 5 ms grid, drift removed and lightly smoothed. */
function cutBeat(
  times: readonly number[],
  values: readonly number[],
  start: number,
  rTime: number
): Float32Array {
  const raw = new Float64Array(POINTS + PAD * 2);
  let j = start;
  for (let k = 0; k < raw.length; k++) {
    const t = rTime - PRE_MS + (k - PAD) * STEP_MS;
    while (j < times.length - 2 && times[j + 1] < t) j++;
    const span = times[j + 1] - times[j];
    const f = span > 0 ? Math.max(0, Math.min(1, (t - times[j]) / span)) : 0;
    raw[k] = values[j] + (values[j + 1] - values[j]) * f;
  }
  const flat = new Float64Array(POINTS);
  let sum = 0;
  for (let k = 0; k < PAD * 2 + 1; k++) sum += raw[k];
  for (let k = 0; k < POINTS; k++) {
    if (k > 0) sum += raw[k + PAD * 2] - raw[k - 1];
    flat[k] = raw[k + PAD] - sum / (PAD * 2 + 1);
  }
  const out = new Float32Array(POINTS);
  for (let k = 0; k < POINTS; k++) {
    out[k] = 0.25 * flat[Math.max(0, k - 1)] + 0.5 * flat[k] + 0.25 * flat[Math.min(POINTS - 1, k + 1)];
  }
  return out;
}

const meanOf = (beats: readonly Float32Array[]): Float32Array => {
  const mean = new Float32Array(POINTS);
  for (const beat of beats) for (let k = 0; k < POINTS; k++) mean[k] += beat[k] / beats.length;
  return mean;
};

/**
 * Lines chest motion up on the ECG's R-peaks and averages it, so the heart's push adds up while
 * sensor noise and movement cancel. Reports nothing until the push clearly stands out.
 */
export class BeatLockedMotion {
  private waiting: number[] = [];
  private beats: { rTime: number; axes: [Float32Array, Float32Array, Float32Array]; rms: number }[] = [];

  latest: BeatMotion | null = null;

  reset(): void {
    this.waiting = [];
    this.beats = [];
    this.latest = null;
  }

  addBeat(rTime: number): void {
    if (Number.isFinite(rTime) && rTime !== this.waiting[this.waiting.length - 1]) {
      this.waiting.push(rTime);
      if (this.waiting.length > 12) this.waiting.shift();
    }
  }

  /** Averages in every waiting beat whose motion has arrived. Axes in g, times in ms. */
  update(
    times: readonly number[],
    x: readonly number[],
    y: readonly number[],
    z: readonly number[]
  ): void {
    if (times.length < 2) return;
    const last = times[times.length - 1];
    let added = false;
    while (this.waiting.length > 0 && this.waiting[0] + POST_MS + DRIFT_HALF_MS <= last) {
      added = this.average(this.waiting.shift()!, times, x, y, z) || added;
    }
    const newest = this.beats[this.beats.length - 1];
    if (newest && last - newest.rTime > STALE_MS) {
      this.beats = [];
      this.latest = null;
    } else if (added) {
      this.latest = this.measure();
    }
  }

  private average(
    rTime: number,
    times: readonly number[],
    x: readonly number[],
    y: readonly number[],
    z: readonly number[]
  ): boolean {
    const from = rTime - PRE_MS - DRIFT_HALF_MS;
    const to = rTime + POST_MS + DRIFT_HALF_MS;
    if (times[0] > from) return false;
    let start = times.length - 2;
    while (start > 0 && times[start] > from) start--;
    // A dropped packet inside the beat would be bridged by a straight line: skip that beat.
    for (let i = start; i < times.length - 1 && times[i] < to; i++) {
      if (times[i + 1] - times[i] > 45) return false;
    }
    const axes: [Float32Array, Float32Array, Float32Array] = [
      cutBeat(times, x, start, rTime),
      cutBeat(times, y, start, rTime),
      cutBeat(times, z, start, rTime)
    ];
    let ss = 0;
    for (const axis of axes) for (let k = 0; k < POINTS; k++) ss += axis[k] * axis[k];
    const rms = Math.sqrt(ss / POINTS);
    const typical = this.beats.map(b => b.rms).sort((a, b) => a - b)[this.beats.length >> 1];
    if (typical !== undefined && this.beats.length >= 4 && rms > typical * MOTION_OUTLIER) {
      // Keep one entry of a sustained change so the average can settle on the new level.
      this.beats.shift();
      return true;
    }
    this.beats.push({ rTime, axes, rms });
    if (this.beats.length > MAX_BEATS) this.beats.shift();
    return true;
  }

  private measure(): BeatMotion | null {
    if (this.beats.length < MIN_BEATS) return null;
    const axis = (i: 0 | 1 | 2) => this.beats.map(b => b.axes[i]);
    const zBeats = axis(2);
    const z = meanOf(zBeats);
    const zSe = averagedBeatStandardError(zBeats, z);
    const at = (ms: number) => Math.round((ms + PRE_MS) / STEP_MS);
    const push = largestDeflection(z, at(35), at(200), 0.6);
    if (push < 0 || !standsOut(z, zSe, push)) return null;

    /** Mean square of the averaged axis during ejection, minus what noise alone would leave. */
    const power = (beats: Float32Array[], mean: Float32Array, se: Float32Array) => {
      let ss = 0;
      let count = 0;
      for (let k = at(30); k <= at(200); k++, count++) ss += mean[k] * mean[k] - se[k] * se[k];
      return Math.max(0, ss / count);
    };
    const xBeats = axis(0);
    const yBeats = axis(1);
    const xMean = meanOf(xBeats);
    const yMean = meanOf(yBeats);
    const thrust = power(zBeats, z, zSe);
    const shear =
      power(xBeats, xMean, averagedBeatStandardError(xBeats, xMean)) +
      power(yBeats, yMean, averagedBeatStandardError(yBeats, yMean));
    return {
      beats: this.beats.length,
      valveDelayMs: (push + parabolicOffset(z, push)) * STEP_MS - PRE_MS,
      thumpMg: Math.abs(z[push]) * 1000,
      shearThrustRatio: thrust > 0 ? Math.sqrt(shear / thrust) : 0
    };
  }
}
