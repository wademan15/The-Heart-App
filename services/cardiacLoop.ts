/**
 * Cardiac Phase Loop DSP (Module #35 · loop)
 *
 * Single-lead ECG delay-embedding analysis:
 *  - measured sample rate from buffer timestamps (simulator ≈50 Hz, Polar H10 ≈130 Hz)
 *  - R-peak detection + beat segmentation on a fixed 200 Hz grid (sample-rate independent)
 *  - per-beat delay-loop metrics (QRS loop area, loop openness, template correlation)
 *  - median beat template with localStorage persistence
 */

export interface EcgSample {
  i: number; // timestamp (ms)
  v: number; // mV
}

export const GRID_STEP_MS = 5; // 200 Hz beat grid
export const BEAT_PRE_MS = 250;
export const BEAT_POST_MS = 450;
export const BEAT_POINTS = Math.round((BEAT_PRE_MS + BEAT_POST_MS) / GRID_STEP_MS) + 1; // 141
export const R_INDEX = Math.round(BEAT_PRE_MS / GRID_STEP_MS); // 50
const QRS_HALF_POINTS = Math.round(60 / GRID_STEP_MS); // ±60 ms
const MAX_ALIGN_SHIFT = 4; // ±20 ms
// Morphology scoring window: QRS complex ±100 ms (robust to rate-dependent T-wave shifts)
const SCORE_A = R_INDEX - Math.round(100 / GRID_STEP_MS);
const SCORE_B = R_INDEX + Math.round(100 / GRID_STEP_MS);
const REFRACTORY_MS = 280;

export interface LoopBeat {
  t: number; // R-peak timestamp (ms)
  pts: Float32Array; // baseline-corrected, aligned beat on the 200 Hz grid
  corr: number; // Pearson correlation vs reference (0..1)
  ampRatio: number; // peak-to-peak vs reference
  odd: boolean;
  rrMs: number | null;
}

export interface LoopShapeMetrics {
  area: number; // mV², QRS loop (shoelace)
  openness: number; // 0..1, minor/major axis ratio of QRS loop
  circulationPurity?: number; // 0..1, scale-invariant signed circulation ratio
}

export interface StoredTemplate {
  version: 1;
  createdAt: number;
  beatCount: number;
  pts: number[];
}

const TEMPLATE_KEY = 'heart.cardiacLoop.template.v1';

/** Median inter-sample interval → Hz. Falls back to 130 Hz (Polar H10). */
export function estimateSampleRate(buf: EcgSample[], maxSamples = 200): number {
  const n = Math.min(buf.length, maxSamples);
  if (n < 8) return 130;
  const diffs: number[] = [];
  for (let k = buf.length - n + 1; k < buf.length; k++) {
    const d = buf[k].i - buf[k - 1].i;
    if (d > 0 && d < 200) diffs.push(d);
  }
  if (diffs.length < 5) return 130;
  diffs.sort((a, b) => a - b);
  const med = diffs[Math.floor(diffs.length / 2)];
  // Batched BLE packets share timestamps poorly; use mean span as a sanity check
  const span = buf[buf.length - 1].i - buf[buf.length - n].i;
  const meanDt = span > 0 ? span / (n - 1) : med;
  const dt = Math.abs(med - meanDt) / meanDt > 0.35 ? meanDt : med;
  return Math.max(10, Math.min(1000, 1000 / dt));
}

/** Returns the trailing monotonic run of samples within the last `windowMs`. */
export function recentMonotonic(buf: EcgSample[], windowMs: number): EcgSample[] {
  if (!buf.length || !Number.isFinite(windowMs)) return [];
  const last = buf[buf.length - 1];
  if (!Number.isFinite(last.i) || !Number.isFinite(last.v)) return [];
  const tEnd = last.i;
  let start = buf.length - 1;
  while (start > 0) {
    const prev = buf[start - 1];
    if (
      !Number.isFinite(prev.i) ||
      !Number.isFinite(prev.v) ||
      prev.i > buf[start].i ||
      tEnd - prev.i > windowMs
    ) {
      break;
    }
    start--;
  }
  return buf.slice(start);
}

/** Centered moving mean (O(n)) used for baseline-wander removal. */
export function movingMean(vals: number[], half: number): number[] {
  const n = vals.length;
  const out = new Array<number>(n);
  const prefix = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) {
    const v = Number.isFinite(vals[k]) ? vals[k] : k > 0 && Number.isFinite(vals[k - 1]) ? vals[k - 1] : 0;
    prefix[k + 1] = prefix[k] + v;
  }
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - half);
    const b = Math.min(n - 1, k + half);
    out[k] = (prefix[b + 1] - prefix[a]) / (b - a + 1);
  }
  return out;
}

/** High-pass (subtract ~0.6 s moving mean) for live sweep display. */
export function detrend(samples: EcgSample[], fs: number): number[] {
  const safeFs = Number.isFinite(fs) && fs > 0 ? fs : 130;
  const vals = samples.map(s => (Number.isFinite(s?.v) ? s.v : 0));
  const base = movingMean(vals, Math.max(2, Math.round(safeFs * 0.3)));
  return vals.map((v, k) => v - base[k]);
}

/** Detects R-peak timestamps in a monotonic sample run. */
export function detectRPeaks(samples: EcgSample[], fs: number): number[] {
  if (samples.length < fs * 1.2) return [];
  const vals = samples.map(s => s.v);
  const base = movingMean(vals, Math.max(1, Math.round(fs * 0.08)));
  const d = vals.map((v, k) => v - base[k]);

  let maxAbs = 0;
  let maxIdx = 0;
  for (let k = 0; k < d.length; k++) {
    const a = Math.abs(d[k]);
    if (a > maxAbs) {
      maxAbs = a;
      maxIdx = k;
    }
  }
  if (maxAbs < 0.04) return [];
  const polarity = d[maxIdx] >= 0 ? 1 : -1;
  const thr = maxAbs * 0.45;

  const peaks: number[] = [];
  let lastT = -Infinity;
  let lastK = -1;
  for (let k = 1; k < d.length - 1; k++) {
    const x = d[k] * polarity;
    if (x < thr || x < d[k - 1] * polarity || x < d[k + 1] * polarity) continue;
    // 3-point parabolic sub-sample R-peak timing refinement
    let t = samples[k].i;
    const ym = d[k - 1] * polarity;
    const yp = d[k + 1] * polarity;
    const den = ym - 2 * x + yp;
    if (den < 0) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (ym - yp)) / den));
      const step = delta >= 0 ? samples[k + 1].i - samples[k].i : samples[k].i - samples[k - 1].i;
      if (step > 0 && step < 40) t += delta * step;
    }
    if (t - lastT < REFRACTORY_MS) {
      // Keep the taller of two close peaks
      if (lastK >= 0 && x > d[lastK] * polarity) {
        peaks[peaks.length - 1] = t;
        lastT = t;
        lastK = k;
      }
      continue;
    }
    peaks.push(t);
    lastT = t;
    lastK = k;
  }
  return peaks;
}

/** Linear-interpolated beat on the 200 Hz grid, linear endpoint tilt + baseline removed. */
export function extractBeat(samples: EcgSample[], rT: number): Float32Array | null {
  if (!Number.isFinite(rT) || samples.length < 2) return null;
  const t0 = rT - BEAT_PRE_MS;
  const t1 = rT + BEAT_POST_MS;
  if (
    !Number.isFinite(samples[0].i) ||
    !Number.isFinite(samples[samples.length - 1].i) ||
    samples[0].i > t0 ||
    samples[samples.length - 1].i < t1
  ) {
    return null;
  }
  const out = new Float32Array(BEAT_POINTS);
  let j = 0;
  for (let k = 0; k < BEAT_POINTS; k++) {
    const t = t0 + k * GRID_STEP_MS;
    while (j < samples.length - 2 && samples[j + 1].i < t) j++;
    const a = samples[j];
    const b = samples[j + 1];
    if (!a || !b || !Number.isFinite(a.i) || !Number.isFinite(b.i) || !Number.isFinite(a.v) || !Number.isFinite(b.v)) {
      return null;
    }
    const span = b.i - a.i;
    const f = span > 0 ? Math.min(1, Math.max(0, (t - a.i) / span)) : 0;
    out[k] = a.v + (b.v - a.v) * f;
  }
  const medOf = (vals: number[]) => {
    vals.sort((x, y) => x - y);
    return vals[vals.length >> 1];
  };
  const anchorLen = Math.min(8, Math.floor(BEAT_POINTS / 6));
  const preAnchors: number[] = [];
  const postAnchors: number[] = [];
  for (let k = 0; k < anchorLen; k++) {
    preAnchors.push(out[k]);
    postAnchors.push(out[BEAT_POINTS - 1 - k]);
  }
  const vStart = medOf(preAnchors);
  const vEnd = medOf(postAnchors);
  const denom = Math.max(1, BEAT_POINTS - anchorLen);
  for (let k = 0; k < BEAT_POINTS; k++) {
    const frac = Math.max(0, Math.min(1, (k - anchorLen * 0.5) / denom));
    out[k] -= vStart + (vEnd - vStart) * frac;
  }
  const sorted = Array.from(out).sort((x, y) => x - y);
  const med = sorted[Math.floor(sorted.length / 2)];
  for (let k = 0; k < BEAT_POINTS; k++) out[k] -= med;
  return out;
}

function pearson(a: Float32Array, b: Float32Array, shift: number): number {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
  for (let k = SCORE_A; k <= SCORE_B; k++) {
    const kb = k + shift;
    if (kb < 0 || kb >= a.length) continue;
    const x = a[kb];
    const y = b[k];
    sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; n++;
  }
  if (n < 10) return 0;
  const cov = sab - (sa * sb) / n;
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  if (va <= 1e-12 || vb <= 1e-12) return 0;
  return cov / Math.sqrt(va * vb);
}

function shifted(a: Float32Array, shift: number): Float32Array {
  if (shift === 0) return a;
  const out = new Float32Array(a.length);
  for (let k = 0; k < a.length; k++) {
    const src = Math.min(a.length - 1, Math.max(0, k + shift));
    out[k] = a[src];
  }
  return out;
}

function peakToPeak(a: Float32Array): number {
  let lo = Infinity, hi = -Infinity;
  for (let k = SCORE_A; k <= SCORE_B; k++) {
    if (a[k] < lo) lo = a[k];
    if (a[k] > hi) hi = a[k];
  }
  return hi - lo;
}

/** Aligns a beat to a reference (±20 ms) and scores it. */
export function scoreBeat(
  pts: Float32Array,
  ref: Float32Array | null
): { pts: Float32Array; corr: number; ampRatio: number; odd: boolean } {
  const cleanZero = () => ({ pts: new Float32Array(pts.length), corr: 0, ampRatio: 0, odd: true });
  for (let k = 0; k < pts.length; k++) {
    if (!Number.isFinite(pts[k])) return cleanZero();
  }
  if (!ref) return { pts, corr: 1, ampRatio: 1, odd: false };
  for (let k = 0; k < ref.length; k++) {
    if (!Number.isFinite(ref[k])) return cleanZero();
  }
  let best = -Infinity;
  let bestShift = 0;
  for (let s = -MAX_ALIGN_SHIFT; s <= MAX_ALIGN_SHIFT; s++) {
    const c = pearson(pts, ref, s);
    if (Number.isFinite(c) && c > best) {
      best = c;
      bestShift = s;
    }
  }
  const aligned = shifted(pts, bestShift);
  const refP2p = peakToPeak(ref);
  const ampRatio = refP2p > 1e-6 ? peakToPeak(aligned) / refP2p : 1;
  const corr = Number.isFinite(best) ? Math.max(0, best) : 0;
  const safeAmpRatio = Number.isFinite(ampRatio) ? ampRatio : 0;
  const odd = corr < 0.8 || safeAmpRatio < 0.6 || safeAmpRatio > 1.6;
  return { pts: aligned, corr, ampRatio: safeAmpRatio, odd };
}

/** Pointwise median of beats. */
export function medianBeat(beats: Float32Array[]): Float32Array | null {
  if (!beats.length) return null;
  const out = new Float32Array(BEAT_POINTS);
  const col = new Array<number>(beats.length);
  for (let k = 0; k < BEAT_POINTS; k++) {
    for (let b = 0; b < beats.length; b++) col[b] = beats[b][k];
    col.sort((x, y) => x - y);
    const m = col.length >> 1;
    out[k] = col.length % 2 ? col[m] : (col[m - 1] + col[m]) / 2;
  }
  return out;
}

/** Delay τ (grid steps) where the beat autocorrelation first drops below 1/e. */
export function autoTauSteps(beat: Float32Array | null): number {
  if (!beat) return 4;
  let mean = 0;
  for (let k = 0; k < beat.length; k++) mean += beat[k];
  mean /= beat.length;
  let r0 = 0;
  for (let k = 0; k < beat.length; k++) r0 += (beat[k] - mean) ** 2;
  if (r0 <= 1e-12) return 4;
  for (let lag = 1; lag <= 12; lag++) {
    let r = 0;
    for (let k = lag; k < beat.length; k++) r += (beat[k] - mean) * (beat[k - lag] - mean);
    if (r / r0 < 1 / Math.E) return Math.max(2, lag);
  }
  return 12;
}

/** QRS loop area (shoelace) and openness (minor/major axis) for delay τ. */
export function loopShape(beat: Float32Array, tauSteps: number): LoopShapeMetrics {
  const safeTau = Number.isFinite(tauSteps) ? Math.max(1, Math.round(tauSteps)) : 4;
  const a = Math.max(safeTau, R_INDEX - QRS_HALF_POINTS);
  const b = Math.min(beat.length - 1, R_INDEX + QRS_HALF_POINTS);
  let area = 0;
  let mx = 0, my = 0, n = 0;
  for (let k = a; k <= b; k++) {
    const bx = beat[k];
    const by = beat[k - safeTau];
    if (!Number.isFinite(bx) || !Number.isFinite(by)) return { area: 0, openness: 0, circulationPurity: 0 };
    mx += bx;
    my += by;
    n++;
  }
  if (n < 3) return { area: 0, openness: 0, circulationPurity: 0 };
  mx /= n;
  my /= n;
  let sxx = 0, syy = 0, sxy = 0, perim = 0;
  for (let k = a; k <= b; k++) {
    const x = beat[k];
    const y = beat[k - safeTau];
    const kn = k === b ? a : k + 1;
    const xn = beat[kn];
    const yn = beat[kn - safeTau];
    area += x * yn - xn * y;
    perim += Math.hypot(xn - x, yn - y);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    sxy += (x - mx) * (y - my);
  }
  const signedArea = Math.abs(area) / 2;
  const isoperimetric = perim > 1e-9 ? Math.min(1, (4 * Math.PI * signedArea) / (perim * perim)) : 0;
  const tr = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc;
  const l2 = Math.max(0, tr / 2 - disc);
  return {
    area: signedArea,
    openness: l1 > 1e-12 ? Math.sqrt(l2 / l1) : 0,
    circulationPurity: isoperimetric
  };
}

/**
 * Stateful beat tracker: feed it the shared ECG buffer periodically,
 * it emits completed beats exactly once.
 */
export class LoopBeatTracker {
  beats: LoopBeat[] = [];
  private maxBeats: number;
  private lastR = -Infinity;
  private lastSeenEnd = -Infinity;
  fs = 130;
  constructor(maxBeats = 30) {
    this.maxBeats = maxBeats;
  }

  reset() {
    this.beats = [];
    this.lastR = -Infinity;
    this.lastSeenEnd = -Infinity;
  }

  /** Reference for scoring: saved template, else rolling median of recent clean beats. */
  rollingReference(): Float32Array | null {
    const clean = this.beats.filter(b => !b.odd).slice(-9).map(b => b.pts);
    if (clean.length) return medianBeat(clean);
    return this.beats.length ? this.beats[this.beats.length - 1].pts : null;
  }

  update(buf: EcgSample[], template: Float32Array | null): LoopBeat[] {
    const run = recentMonotonic(buf, 6000);
    if (run.length < 20) return [];
    const tEnd = run[run.length - 1].i;
    if (tEnd < this.lastSeenEnd) this.reset(); // source switched / clock went backwards
    this.lastSeenEnd = tEnd;
    this.fs = estimateSampleRate(run);

    const peaks = detectRPeaks(run, this.fs);
    const added: LoopBeat[] = [];
    for (const rT of peaks) {
      if (rT <= this.lastR + REFRACTORY_MS) continue;
      if (rT + BEAT_POST_MS > tEnd) break; // not complete yet
      const raw = extractBeat(run, rT);
      if (!raw) {
        this.lastR = rT;
        continue;
      }
      const ref = template ?? this.rollingReference();
      const scored = scoreBeat(raw, ref);
      const rrMs = Number.isFinite(this.lastR) && rT - this.lastR < 2500 ? rT - this.lastR : null;
      const beat: LoopBeat = { t: rT, rrMs, ...scored };
      this.beats.push(beat);
      added.push(beat);
      this.lastR = rT;
    }
    if (this.beats.length > this.maxBeats) this.beats.splice(0, this.beats.length - this.maxBeats);
    return added;
  }
}

export function loadTemplate(): StoredTemplate | null {
  try {
    const raw = localStorage.getItem(TEMPLATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTemplate;
    if (parsed?.version !== 1 || !Array.isArray(parsed.pts) || parsed.pts.length !== BEAT_POINTS) return null;
    if (!parsed.pts.every(Number.isFinite)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveTemplate(pts: Float32Array, beatCount: number): StoredTemplate {
  const t: StoredTemplate = { version: 1, createdAt: Date.now(), beatCount, pts: Array.from(pts) };
  try {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(t));
  } catch {
    /* storage unavailable: template stays in memory */
  }
  return t;
}

export function clearTemplate() {
  try {
    localStorage.removeItem(TEMPLATE_KEY);
  } catch {
    /* ignore */
  }
}
