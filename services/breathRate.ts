/**
 * Breathing rate from the ECG.
 *
 * Every breath shifts the heart and changes how well the chest conducts. That leaves four marks
 * on each heartbeat: the height of the R wave, the area of the QRS, the level the beat sits on
 * and how steep it is. Breathing also speeds and slows the beats themselves. One mark alone is
 * too noisy on a chest strap, so their spectra are added and the strongest shared peak wins.
 */

export interface BreathBeat {
  /** R-peak time in ms. */
  t: number;
  height: number;
  area: number;
  level: number;
  steepness: number;
}

export interface BreathEstimate {
  hz: number;
  /** 0 to 1. Noise alone stays below 0.5 about 19 times in 20. */
  confidence: number;
}

const MIN_BEATS = 16;
const MIN_SPAN_SEC = 12;
const MIN_HZ = 0.07;
const MAX_HZ = 0.9;
const STEP_HZ = 0.005;
/** Below 9 breaths/min, blood-pressure waves move the beat timing just as breathing does. */
const TIMING_MIN_HZ = 0.15;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const median = (a: readonly number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Limit outliers, remove the straight-line drift and scale to unit energy. */
function prepare(tSec: readonly number[], values: readonly number[]): Float64Array {
  const n = values.length;
  const mid = median(values);
  const limit = 3 * 1.4826 * median(values.map(v => Math.abs(v - mid)));
  const v = Float64Array.from(values, x => clamp(x, mid - limit, mid + limit));
  let mt = 0;
  let mv = 0;
  for (let i = 0; i < n; i++) {
    mt += tSec[i] / n;
    mv += v[i] / n;
  }
  let tv = 0;
  let tt = 0;
  for (let i = 0; i < n; i++) {
    tv += (tSec[i] - mt) * (v[i] - mv);
    tt += (tSec[i] - mt) ** 2;
  }
  const slope = tt > 0 ? tv / tt : 0;
  let energy = 0;
  for (let i = 0; i < n; i++) {
    v[i] -= mv + slope * (tSec[i] - mt);
    energy += v[i] * v[i];
  }
  const scale = energy > 1e-18 ? 1 / Math.sqrt(energy) : 0;
  for (let i = 0; i < n; i++) v[i] *= scale;
  return v;
}

/** Best estimate over the beats given (a minute is ideal), or null when there are too few. */
export function estimateBreathing(beats: readonly BreathBeat[]): BreathEstimate | null {
  const n = beats.length;
  if (n < MIN_BEATS) return null;
  const t = beats.map(b => (b.t - beats[0].t) / 1000);
  if (t[n - 1] < MIN_SPAN_SEC) return null;

  const rr = t.map((x, i) => (i > 0 ? x - t[i - 1] : t[1] - t[0]));
  const marks = [
    beats.map(b => b.height),
    beats.map(b => b.area),
    beats.map(b => b.level),
    beats.map(b => b.steepness)
  ].map(v => prepare(t, v));
  const timing = prepare(t, rr);

  // One sample per beat cannot show anything faster than half the heart rate.
  const top = Math.min(MAX_HZ, 0.475 / Math.max(0.2, median(rr)));
  const shared: number[] = [];
  for (let k = 0; MIN_HZ + k * STEP_HZ <= top; k++) {
    const f = MIN_HZ + k * STEP_HZ;
    const w = 2 * Math.PI * f;
    const series = f < TIMING_MIN_HZ ? marks : [...marks, timing];
    let cc = 0;
    let ss = 0;
    let cs = 0;
    const yc = new Float64Array(series.length);
    const ys = new Float64Array(series.length);
    for (let i = 0; i < n; i++) {
      const c = Math.cos(w * t[i]);
      const s = Math.sin(w * t[i]);
      cc += c * c;
      ss += s * s;
      cs += c * s;
      for (let j = 0; j < series.length; j++) {
        yc[j] += series[j][i] * c;
        ys[j] += series[j][i] * s;
      }
    }
    // Share of each series explained by a sine wave at this rate, added up.
    const det = cc * ss - cs * cs;
    let sum = 0;
    if (det > 1e-9) {
      for (let j = 0; j < series.length; j++) {
        sum += (yc[j] * yc[j] * ss - 2 * yc[j] * ys[j] * cs + ys[j] * ys[j] * cc) / det;
      }
    }
    shared.push(sum);
  }

  let best = -1;
  for (let k = 1; k < shared.length - 1; k++) {
    if (shared[k] < shared[k - 1] || shared[k] <= shared[k + 1]) continue;
    if (best < 0 || shared[k] > shared[best]) best = k;
  }
  if (best < 0) return null;

  const den = shared[best - 1] - 2 * shared[best] + shared[best + 1];
  const shift = den < 0 ? clamp((0.5 * (shared[best - 1] - shared[best + 1])) / den, -0.5, 0.5) : 0;
  const strength = (shared[best] * (n - 1)) / 2;
  return {
    hz: MIN_HZ + (best + shift) * STEP_HZ,
    confidence: clamp((strength - 8) / 20, 0, 1)
  };
}
