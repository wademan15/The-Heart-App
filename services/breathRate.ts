/**
 * Breathing rate from the ECG.
 *
 * Every breath shifts the heart and changes how well the chest conducts. That leaves four marks
 * on each heartbeat: the height of the R wave, the area of the QRS, the level the beat sits on
 * and how steep it is. Breathing also speeds and slows the beats themselves. One mark alone is
 * too noisy on a chest strap, so the rhythm that explains all of them together wins, and noise
 * the marks share (one jolt changes all four) counts once.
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
  /** How unlikely noise is to look this rhythmic, as a natural log: 3 is once in 20 noise-only minutes. */
  evidence: number;
}

const MIN_BEATS = 16;
const MIN_SPAN_SEC = 12;
const MIN_HZ = 0.07;
const MAX_HZ = 0.9;
const STEP_HZ = 0.005;
/**
 * Below 9 breaths/min, blood-pressure waves move the beat timing just as breathing does, so timing
 * is no evidence there. But a breath that slow always swings the timing too, and drifting electrode
 * contact does not: a slow rhythm the timing ignores is not breathing.
 */
const SLOW_HZ = 0.15;
const SLOW_TIMING_SHARE = 0.2;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const median = (a: readonly number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Limit outliers and remove the straight-line drift. */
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
  for (let i = 0; i < n; i++) v[i] -= mv + slope * (tSec[i] - mt);
  return v;
}

const dot = (a: Float64Array, b: Float64Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** The marks with everything they share removed from the later ones, each scaled to unit energy. */
function independent(marks: readonly Float64Array[]): Float64Array[] {
  const out: Float64Array[] = [];
  for (const mark of marks) {
    const energy = dot(mark, mark);
    if (!(energy > 1e-18)) continue;
    const v = Float64Array.from(mark);
    for (const base of out) {
      const p = dot(v, base);
      for (let i = 0; i < v.length; i++) v[i] -= p * base[i];
    }
    const left = dot(v, v);
    if (left < 1e-4 * energy) continue;
    const scale = 1 / Math.sqrt(left);
    out.push(v.map(x => x * scale));
  }
  return out;
}

/** Share of the marks' joint variation that no sine wave at `hz` explains (Wilks' lambda, 1 = none). */
function unexplained(tSec: readonly number[], marks: readonly Float64Array[], hz: number): number {
  const n = tSec.length;
  const c = new Float64Array(n);
  const s = new Float64Array(n);
  let mc = 0;
  let ms = 0;
  for (let i = 0; i < n; i++) {
    c[i] = Math.cos(2 * Math.PI * hz * tSec[i]);
    s[i] = Math.sin(2 * Math.PI * hz * tSec[i]);
    mc += c[i] / n;
    ms += s[i] / n;
  }
  for (let i = 0; i < n; i++) {
    c[i] -= mc;
    s[i] -= ms;
  }
  const cc = dot(c, c);
  const ss = dot(s, s);
  const cs = dot(c, s);
  const det = cc * ss - cs * cs;
  if (det <= 1e-9) return 1;
  let a = 0;
  let b = 0;
  let d = 0;
  for (const mark of marks) {
    const x = dot(mark, c);
    const y = dot(mark, s);
    a += x * x;
    b += x * y;
    d += y * y;
  }
  const m11 = 1 - (ss * a - cs * b) / det;
  const m12 = (ss * b - cs * d) / det;
  const m21 = (cc * b - cs * a) / det;
  const m22 = 1 - (cc * d - cs * b) / det;
  return clamp(m11 * m22 - m12 * m21, 1e-12, 1);
}

/** -ln of the chance that noise in `marks` independent series explains itself this well. */
function surprise(lambda: number, beats: number, marks: number): number {
  const x = (-(beats - 3 - (marks + 3) / 2) * Math.log(lambda)) / 2;
  if (!(x > 0)) return 0;
  let term = 1;
  let sum = 1;
  for (let k = 1; k < marks; k++) {
    term *= x / k;
    sum += term;
  }
  return x - Math.log(sum);
}

/** Best estimate over the beats given (a minute is ideal), or null when there are too few. */
export function estimateBreathing(beats: readonly BreathBeat[]): BreathEstimate | null {
  const n = beats.length;
  if (n < MIN_BEATS) return null;
  const t = beats.map(b => (b.t - beats[0].t) / 1000);
  const span = t[n - 1];
  if (span < MIN_SPAN_SEC) return null;

  const rr = t.map((x, i) => (i > 0 ? x - t[i - 1] : t[1] - t[0]));
  const shape = [
    beats.map(b => b.height),
    beats.map(b => b.area),
    beats.map(b => b.level),
    beats.map(b => b.steepness)
  ].map(v => prepare(t, v));
  const timing = prepare(t, rr);
  const shapeOnly = independent(shape);
  const withTiming = independent([...shape, timing]);
  const timingOnly = independent([timing]);
  if (shapeOnly.length === 0) return null;

  // One sample per beat cannot show anything faster than half the heart rate.
  const top = Math.min(MAX_HZ, 0.475 / Math.max(0.2, median(rr)));
  const found: number[] = [];
  for (let k = 0; MIN_HZ + k * STEP_HZ <= top; k++) {
    const hz = MIN_HZ + k * STEP_HZ;
    const marks = hz < SLOW_HZ ? shapeOnly : withTiming;
    found.push(surprise(unexplained(t, marks, hz), n, marks.length));
  }

  let best = -1;
  for (let k = 1; k < found.length - 1; k++) {
    if (found[k] < found[k - 1] || found[k] <= found[k + 1]) continue;
    if (best >= 0 && found[k] <= found[best]) continue;
    const hz = MIN_HZ + k * STEP_HZ;
    if (hz < SLOW_HZ && 1 - unexplained(t, timingOnly, hz) < SLOW_TIMING_SHARE) continue;
    best = k;
  }
  if (best < 0) return null;

  const den = found[best - 1] - 2 * found[best] + found[best + 1];
  const shift = den < 0 ? clamp((0.5 * (found[best - 1] - found[best + 1])) / den, -0.5, 0.5) : 0;
  // Noise gets a try at every rate the window can tell apart, and more by peaking between them.
  const tries = Math.max(1, 2.5 * span * (top - MIN_HZ));
  return { hz: MIN_HZ + (best + shift) * STEP_HZ, evidence: Math.max(0, found[best] - Math.log(tries)) };
}

export interface BreathPhase {
  /** 0 with the lungs empty, pi with them full; it runs forward as time passes. */
  rad: number;
  /** The heartbeat this holds for, epoch ms. */
  atMs: number;
}

/** Breaths looked back over, long enough to be steady and short enough to follow a change. */
const PHASE_BREATHS = 3;
/** Share of the variation a breath has to explain before its place counts. */
const PHASE_MARK_SHARE = 0.2;
const PHASE_TIMING_SHARE = 0.15;

/** Best sine at `hz` through values at `tSec`, where 0 is the newest beat: its place there (0 = crest) and its share. */
function fitSine(tSec: readonly number[], v: Float64Array, hz: number): { rad: number; share: number } | null {
  const n = tSec.length;
  const c = Float64Array.from(tSec, t => Math.cos(2 * Math.PI * hz * t));
  const s = Float64Array.from(tSec, t => Math.sin(2 * Math.PI * hz * t));
  const mc = c.reduce((a, x) => a + x, 0) / n;
  const ms = s.reduce((a, x) => a + x, 0) / n;
  for (let i = 0; i < n; i++) {
    c[i] -= mc;
    s[i] -= ms;
  }
  const cc = dot(c, c);
  const ss = dot(s, s);
  const cs = dot(c, s);
  const vv = dot(v, v);
  const det = cc * ss - cs * cs;
  if (!(det > 1e-9) || !(vv > 0)) return null;
  const vc = dot(v, c);
  const vs = dot(v, s);
  const a = (ss * vc - cs * vs) / det;
  const b = (cc * vs - cs * vc) / det;
  return { rad: Math.atan2(-b, a), share: clamp((a * vc + b * vs) / vv, 0, 1) };
}

/**
 * Where the breath is at the newest beat, for breathing at `hz`. The marks on the beats carry it, but
 * whether they grow or shrink with an in-breath depends on how the strap sits. The heart settles that:
 * it speeds up as the lungs fill. Null when the marks or the heart do not swing with the breath.
 */
export function breathPhase(beats: readonly BreathBeat[], hz: number): BreathPhase | null {
  if (!(hz > 0) || beats.length < 9) return null;
  const end = beats[beats.length - 1].t;
  const reachMs = clamp(PHASE_BREATHS / hz, 10, 40) * 1000;
  let first = beats.length - 1;
  while (first > 1 && end - beats[first - 1].t <= reachMs) first--;
  const recent = beats.slice(first);
  if (recent.length < 8) return null;
  const t = recent.map(b => (b.t - end) / 1000);
  const heart = fitSine(t, prepare(t, recent.map((b, i) => beats[first + i - 1].t - b.t)), hz);
  if (!heart || heart.share < PHASE_TIMING_SHARE) return null;

  let x = 0;
  let y = 0;
  for (const mark of ['height', 'area', 'level', 'steepness'] as const) {
    const m = fitSine(t, prepare(t, recent.map(b => b[mark])), hz);
    if (!m || m.share < PHASE_MARK_SHARE) continue;
    const sign = Math.cos(m.rad - heart.rad) < 0 ? -1 : 1;
    x += sign * m.share * Math.cos(m.rad);
    y += sign * m.share * Math.sin(m.rad);
  }
  if (x === 0 && y === 0) return null;
  return { rad: Math.atan2(y, x) + Math.PI, atMs: end };
}

const LISTEN_MS = 30_000;
const HOLD_MS = 45_000;
/** Share of the evidence that has to sit within 10% (or 1 breath/min) of the rate shown. */
const AGREEMENT = 0.7;
const MIN_EVIDENCE = 2;

/** Turns a run of readings into one rate, shown only while the readings agree. */
export class BreathTracker {
  private readings: { t: number; bpm: number; evidence: number }[] = [];
  private held: { t: number; bpm: number } | null = null;

  reset(): void {
    this.readings = [];
    this.held = null;
  }

  /**
   * Adds the reading at `t` (ms) and returns breaths/min, or null while no rate is clear.
   * `stepsPerMin` lets it ignore footsteps, which one sample per heartbeat folds into a slow rhythm.
   */
  update(t: number, estimate: BreathEstimate | null, heartBpm = 0, stepsPerMin = 0): number | null {
    const bpm = estimate ? estimate.hz * 60 : 0;
    if (estimate && !isFootsteps(bpm, heartBpm, stepsPerMin)) {
      this.readings.push({ t, bpm, evidence: Math.min(8, estimate.evidence) });
    }
    this.readings = this.readings.filter(r => t - r.t < LISTEN_MS && r.t <= t);
    const settled = this.settle();
    if (settled !== null) this.held = { t, bpm: settled };
    else if (this.held && !(t - this.held.t >= 0 && t - this.held.t < HOLD_MS)) this.held = null;
    return this.held?.bpm ?? null;
  }

  private settle(): number | null {
    const sorted = [...this.readings].sort((a, b) => a.bpm - b.bpm);
    const total = sorted.reduce((sum, r) => sum + r.evidence, 0);
    if (sorted.length < 3) return null;
    let sum = 0;
    let bpm = 0;
    for (const r of sorted) {
      sum += r.evidence;
      bpm = r.bpm;
      if (sum >= total / 2) break;
    }
    const near = sorted.filter(r => Math.abs(r.bpm - bpm) <= Math.max(1, 0.1 * bpm));
    const agreeing = near.reduce((s, r) => s + r.evidence, 0);
    return agreeing >= AGREEMENT * total && agreeing >= MIN_EVIDENCE * sorted.length ? bpm : null;
  }
}

/** Steps (or arm swings, one per two steps) seen once per heartbeat show up at the difference in rate. */
function isFootsteps(bpm: number, heartBpm: number, stepsPerMin: number): boolean {
  if (!(heartBpm > 30) || !(stepsPerMin > 30)) return false;
  return [stepsPerMin, stepsPerMin / 2].some(rate => {
    const folded = Math.abs(rate - heartBpm * Math.round(rate / heartBpm));
    return Math.abs(bpm - folded) < 1.5;
  });
}
