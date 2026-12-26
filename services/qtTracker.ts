/**
 * QT of every single beat, for the QT variability index.
 *
 * One average recovery wave (ST segment and T wave) is kept as a ruler. The wave of each new beat
 * is stretched or squeezed until it matches the ruler (Berger 1997), which is far steadier than
 * marking the end of T on one noisy beat. The ruler does not change while its shape still fits, so
 * drawing a new average is never mistaken for a change of QT. Each reading also carries the error
 * that the noise left in that beat could cause.
 */
import type { BeatTemplate, RPeak } from './ecgDsp.ts';

const GRID_MS = 8;
const STRETCH_LO = 0.78;
const STRETCH_HI = 1.24;
const STRETCH_STEP = 0.02;
/** A beat is read only when its wave correlates at least 0.9 with the ruler. */
const MAX_MISFIT = 0.2;
const KEEP_BEATS = 128;
const KEEP_MS = 240_000;
const RULER_MIN_BEATS = 6;
/** This many beats in a row that do not fit mean the wave itself has changed (a new posture, say). */
const RELOCK_AFTER = 8;
/**
 * The fit soaks up part of the noise it is judged by, and noise also moves the R time a beat is
 * measured from. Set on simulated beats of constant QT; see tests/qtTracker.test.ts.
 */
const NOISE_VARIANCE_GAIN = 2.5;

interface Ruler {
  /** Start of the QRS, ms after R. */
  onset: number;
  /** Where the wave is sampled, ms after R. */
  taus: number[];
  shape: Float64Array;
  /** Change of the shape per unit of stretch. */
  slope: Float64Array;
}

interface QtBeat {
  t: number;
  stretch: number;
  rr: number;
  err: number;
}

type Trace = (offsetMs: number) => number | null;

/** The form of a wave alone: its level, any tilt from a drifting baseline and its size taken off. */
function unitShape(x: Float64Array): Float64Array | null {
  const n = x.length;
  const mid = (n - 1) / 2;
  let mean = 0;
  let tilt = 0;
  let span = 0;
  for (let k = 0; k < n; k++) mean += x[k] / n;
  for (let k = 0; k < n; k++) {
    tilt += (k - mid) * (x[k] - mean);
    span += (k - mid) ** 2;
  }
  let energy = 0;
  for (let k = 0; k < n; k++) {
    x[k] -= mean + (tilt / span) * (k - mid);
    energy += x[k] * x[k];
  }
  const norm = Math.sqrt(energy);
  if (!(norm > 1e-4)) return null;
  for (let k = 0; k < n; k++) x[k] /= norm;
  return x;
}

/** The wave as it would look with QT `stretch` times shorter, or null where the trace is missing. */
function shapeAt(trace: Trace, taus: number[], onset: number, stretch: number): Float64Array | null {
  const x = new Float64Array(taus.length);
  for (let k = 0; k < taus.length; k++) {
    const v = trace(onset + stretch * (taus[k] - onset));
    if (v === null || !Number.isFinite(v)) return null;
    x[k] = v;
  }
  return unitShape(x);
}

function templateTrace(template: BeatTemplate): Trace {
  const { offsets, values } = template;
  const step = offsets[1] - offsets[0];
  return ms => {
    const p = (ms - offsets[0]) / step;
    const i = Math.floor(p);
    if (i < 0 || i + 1 >= values.length) return null;
    return values[i] + (p - i) * (values[i + 1] - values[i]);
  };
}

function makeRuler(template: BeatTemplate): Ruler | null {
  const { qrsOnset, qrsOffset, tEnd } = template.fid;
  if (qrsOnset === null || tEnd === null) return null;
  const from = Math.max(40, (qrsOffset ?? 40) + 16);
  const to = tEnd + 24;
  const taus: number[] = [];
  for (let tau = from; tau <= to; tau += GRID_MS) taus.push(tau);
  if (taus.length < 8) return null;
  const trace = templateTrace(template);
  const shape = shapeAt(trace, taus, qrsOnset, 1);
  const longer = shapeAt(trace, taus, qrsOnset, 1 + STRETCH_STEP);
  const shorter = shapeAt(trace, taus, qrsOnset, 1 - STRETCH_STEP);
  if (!shape || !longer || !shorter) return null;
  return {
    onset: qrsOnset,
    taus,
    shape,
    slope: longer.map((v, k) => (v - shorter[k]) / (2 * STRETCH_STEP))
  };
}

const misfit = (a: Float64Array, b: Float64Array): number => {
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += (a[k] - b[k]) ** 2;
  return sum;
};

/** The stretch that lays a wave on the ruler, or null when no stretch makes it fit. */
function fitStretch(ruler: Ruler, trace: Trace): { stretch: number; left: Float64Array } | null {
  const steps = Math.round((STRETCH_HI - STRETCH_LO) / STRETCH_STEP);
  const miss: number[] = [];
  let best = -1;
  for (let i = 0; i <= steps; i++) {
    const shape = shapeAt(trace, ruler.taus, ruler.onset, STRETCH_LO + i * STRETCH_STEP);
    miss.push(shape ? misfit(shape, ruler.shape) : Infinity);
    if (miss[i] < (best < 0 ? Infinity : miss[best])) best = i;
  }
  if (best <= 0 || best >= steps || miss[best] > MAX_MISFIT) return null;
  const bend = miss[best - 1] - 2 * miss[best] + miss[best + 1];
  if (!(bend > 1e-9) || !Number.isFinite(bend)) return null;
  const shift = Math.max(-0.5, Math.min(0.5, (0.5 * (miss[best - 1] - miss[best + 1])) / bend));
  const stretch = STRETCH_LO + (best + shift) * STRETCH_STEP;
  const left = shapeAt(trace, ruler.taus, ruler.onset, stretch);
  if (!left) return null;
  for (let k = 0; k < left.length; k++) left[k] -= ruler.shape[k];
  return { stretch, left };
}

/**
 * How far noise alone moves a stretch. What the fit left over is slid along the wave, which keeps
 * the noise its own colour, and every position is turned into the stretch it would have caused.
 */
function stretchError(left: Float64Array, slope: Float64Array): number {
  const n = left.length;
  let gg = 0;
  for (let k = 0; k < n; k++) gg += slope[k] * slope[k];
  if (!(gg > 1e-9)) return Infinity;
  let sum = 0;
  for (let s = 0; s < n; s++) {
    let dot = 0;
    for (let k = 0; k < n; k++) dot += slope[k] * left[(k + s) % n];
    sum += dot * dot;
  }
  return Math.sqrt((NOISE_VARIANCE_GAIN * sum) / n) / gg;
}

export class QtTracker {
  private ruler: Ruler | null = null;
  private beats: QtBeat[] = [];
  /** QT of the ruler, as each new average beat measures it. */
  private lengths: number[] = [];
  private misses = 0;
  private lastT = -Infinity;

  reset(): void {
    this.ruler = null;
    this.beats = [];
    this.lengths = [];
    this.misses = 0;
    this.lastT = -Infinity;
  }

  /** Reads the QT of every beat not seen yet. `sample(t)` gives the clean trace at time t (ms). */
  update(sample: (t: number) => number | null, endT: number, peaks: readonly RPeak[], template: BeatTemplate): void {
    while (this.beats.length > 0 && endT - this.beats[0].t > KEEP_MS) this.beats.shift();
    if (!this.ruler) {
      if (template.nBeats < RULER_MIN_BEATS) return;
      this.ruler = makeRuler(template);
      if (!this.ruler) return;
    }
    const ruler = this.ruler;
    const { qrsOnset, tEnd } = template.fid;
    if (qrsOnset !== null && tEnd !== null) {
      const average = fitStretch(ruler, templateTrace(template));
      if (average) {
        this.lengths.push((tEnd - qrsOnset) / average.stretch);
        if (this.lengths.length > 60) this.lengths.shift();
      }
    }

    const upright = peaks.reduce((s, p) => s + Math.sign(p.amp), 0) >= 0 ? 1 : -1;
    const reach = ruler.onset + STRETCH_HI * (ruler.taus[ruler.taus.length - 1] - ruler.onset);
    for (let i = 1; i < peaks.length; i++) {
      const t = peaks[i].t;
      if (t <= this.lastT + 50 || t + reach > endT) continue;
      const rr = t - peaks[i - 1].t;
      this.lastT = t;
      if (rr < 250 || rr > 2200) continue;
      const fit = fitStretch(ruler, ms => {
        const v = sample(t + ms);
        return v === null ? null : v * upright;
      });
      if (!fit) {
        if (++this.misses >= RELOCK_AFTER) {
          this.reset();
          this.lastT = t;
          return;
        }
        continue;
      }
      this.misses = 0;
      this.beats.push({ t, stretch: fit.stretch, rr, err: stretchError(fit.left, ruler.slope) });
      if (this.beats.length > KEEP_BEATS) this.beats.shift();
    }
  }

  /** QT and the interval before each beat (ms), with the error noise puts on each QT. */
  history(): { qt: number[]; rr: number[]; err: number[] } {
    const sorted = [...this.lengths].sort((a, b) => a - b);
    const length = sorted.length > 0 ? sorted[sorted.length >> 1] : 0;
    return {
      qt: this.beats.map(b => b.stretch * length),
      rr: this.beats.map(b => b.rr),
      err: this.beats.map(b => b.err * length)
    };
  }
}
