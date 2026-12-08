/**
 * Spark-Thud PEP Engine (module-local)
 *
 * Measures the Pre-Ejection Period from raw ECG + chest accelerometer (SCG Z) without
 * relying on the BLE heart-rate notification clock:
 *   1. Detects R-peaks directly on the ECG sample stream (sample timestamps, not arrival time).
 *   2. Cuts R-locked ECG + SCG epochs onto a common 2 ms grid.
 *   3. Rejects ectopic / motion-corrupted beats, then ensemble-averages the last N clean beats.
 *   4. Locates ECG Q-onset and SCG aortic-opening (AO) on the averaged beat.
 *
 * PEP (Q-onset → AO) and the R → AO interval are both reported.
 */

export interface EcgSample { i: number; v: number }
export interface AccSample { t: number; x: number; y: number; z: number }

export const EPOCH_PRE_MS = 120;
export const EPOCH_POST_MS = 420;
export const GRID_MS = 2;
export const EPOCH_LEN = Math.round((EPOCH_PRE_MS + EPOCH_POST_MS) / GRID_MS) + 1;
/** Grid index of the R-peak (t = 0). */
export const R_INDEX = Math.round(EPOCH_PRE_MS / GRID_MS);

const AO_SEARCH_START_MS = 40;
const AO_SEARCH_END_MS = 220;
const Q_SEARCH_MS = 80;
const HISTORY_MS = 20000;

export interface BeatEpoch {
  rTime: number;
  rr: number;
  ecg: Float32Array;
  scg: Float32Array;
}

export interface EnsembleResult {
  version: number;
  beats: number;
  ecg: Float32Array;
  scg: Float32Array;
  /** Most recent accepted beats (for faint overlay). */
  recentScg: Float32Array[];
  qOnsetMs: number | null;
  aoMs: number | null;
  /** Q-onset → AO (ms). */
  pepMs: number | null;
  /** R → AO (ms). */
  rAoMs: number | null;
  meanRrMs: number;
  /** 0–100 beat-to-ensemble morphology agreement. */
  quality: number;
  rejectedRecent: number;
  updatedAt: number;
}

export interface TrendPoint { t: number; pep: number }

const median = (arr: number[]): number => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const pearson = (a: Float32Array, b: Float32Array, from: number, to: number): number => {
  let ma = 0, mb = 0;
  const n = to - from;
  if (n < 4) return 0;
  for (let i = from; i < to; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = from; i < to; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  const den = Math.sqrt(da * db);
  return den > 1e-12 ? num / den : 0;
};

/** Linear interpolation of a (t, v) series onto a regular grid starting at t0. */
function resample(
  ts: number[], vs: number[], t0: number, out: Float32Array
): boolean {
  if (ts.length < 2) return false;
  const tEnd = t0 + (out.length - 1) * GRID_MS;
  if (ts[0] > t0 || ts[ts.length - 1] < tEnd) return false;
  // binary search start
  let lo = 0, hi = ts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] < t0) lo = mid + 1; else hi = mid;
  }
  let j = Math.max(0, lo - 1);
  for (let k = 0; k < out.length; k++) {
    const t = t0 + k * GRID_MS;
    while (j < ts.length - 2 && ts[j + 1] < t) j++;
    const ta = ts[j], tb = ts[j + 1];
    const f = tb > ta ? (t - ta) / (tb - ta) : 0;
    out[k] = vs[j] + (vs[j + 1] - vs[j]) * Math.max(0, Math.min(1, f));
  }
  return true;
}

/** Subtract a centered moving average (removes respiration/posture drift) then lightly smooth. */
function bandpass(x: Float32Array, hpWindow: number, lpWindow: number): Float32Array {
  const n = x.length;
  const hp = new Float32Array(n);
  const half = hpWindow >> 1;
  let sum = 0, cnt = 0;
  // prefix sums for O(n)
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + x[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
    sum = pre[b] - pre[a]; cnt = b - a;
    hp[i] = x[i] - sum / cnt;
  }
  if (lpWindow <= 1) return hp;
  const out = new Float32Array(n);
  const lh = lpWindow >> 1;
  const pre2 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre2[i + 1] = pre2[i] + hp[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - lh), b = Math.min(n, i + lh + 1);
    out[i] = (pre2[b] - pre2[a]) / (b - a);
  }
  return out;
}

export class SparkPepEngine {
  private ecgT: number[] = [];
  private ecgV: number[] = [];
  private accT: number[] = [];
  private accZ: number[] = [];
  private lastEcgT = -Infinity;
  private lastAccT = -Infinity;

  // R-peak detector state
  private detCursor = 0; // index into ecg arrays (next sample to evaluate)
  private ampEnvelope = 0;
  private polarity = 1;
  private polarityLocked = false;
  private polarityVotes = 0;
  private oppPolarityStreak = 0;
  private lastOppSampleT = -Infinity;
  private lastRTime = 0;
  private pendingR: { t: number; rr: number }[] = [];

  private beats: BeatEpoch[] = [];
  private rrHistory: number[] = [];
  private rejectedFlags: boolean[] = [];
  private version = 0;
  private trend: TrendPoint[] = [];

  ensembleSize = 12;
  latest: EnsembleResult | null = null;
  /** Called with each newly accepted beat (after ensemble update). */
  onBeat: ((r: EnsembleResult) => void) | null = null;

  reset() {
    this.ecgT = []; this.ecgV = []; this.accT = []; this.accZ = [];
    this.lastEcgT = -Infinity; this.lastAccT = -Infinity;
    this.detCursor = 0; this.ampEnvelope = 0; this.lastRTime = 0;
    this.polarity = 1; this.polarityLocked = false; this.polarityVotes = 0;
    this.oppPolarityStreak = 0; this.lastOppSampleT = -Infinity;
    this.pendingR = []; this.beats = []; this.rrHistory = []; this.rejectedFlags = [];
    this.latest = null; this.trend = [];
  }

  getTrend(): TrendPoint[] { return this.trend; }

  ingest(ecg: EcgSample[], acc: AccSample[]) {
    for (let k = 0; k < ecg.length; k++) {
      const s = ecg[k];
      if (!(s.i > this.lastEcgT) || !Number.isFinite(s.v)) continue;
      this.ecgT.push(s.i); this.ecgV.push(s.v); this.lastEcgT = s.i;
    }
    if (acc.length) {
      // Auto-detect mG (Polar) vs g (simulator) per batch
      for (let k = 0; k < acc.length; k++) {
        const s = acc[k];
        if (!(s.t > this.lastAccT) || !Number.isFinite(s.z)) continue;
        const mag = Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z);
        const scale = mag > 16 ? 1 / 1000 : 1;
        this.accT.push(s.t); this.accZ.push(s.z * scale); this.lastAccT = s.t;
      }
    }
    this.trim();
    this.detectRPeaks();
    this.processPending();
  }

  private trim() {
    const cutE = this.lastEcgT - HISTORY_MS;
    let n = 0;
    while (n < this.ecgT.length && this.ecgT[n] < cutE) n++;
    if (n > 0) {
      this.ecgT.splice(0, n); this.ecgV.splice(0, n);
      this.detCursor = Math.max(0, this.detCursor - n);
    }
    const cutA = this.lastAccT - HISTORY_MS;
    let m = 0;
    while (m < this.accT.length && this.accT[m] < cutA) m++;
    if (m > 0) { this.accT.splice(0, m); this.accZ.splice(0, m); }
  }

  /**
   * Streaming R-peak detector: high-pass (sample − 160 ms local mean), auto polarity,
   * decaying amplitude envelope threshold, 280 ms refractory, 120 ms look-ahead confirmation.
   */
  private detectRPeaks() {
    const t = this.ecgT, v = this.ecgV;
    const n = t.length;
    if (n < 20) return;
    const hpAt = (idx: number): number => {
      const tc = t[idx];
      let s = 0, c = 0;
      for (let j = idx; j >= 0 && tc - t[j] <= 80; j--) { s += v[j]; c++; }
      for (let j = idx + 1; j < n && t[j] - tc <= 80; j++) { s += v[j]; c++; }
      return v[idx] - s / Math.max(1, c);
    };
    // Need 120 ms look-ahead past the candidate
    const tLimit = t[n - 1] - 120;
    if (this.detCursor < 2) this.detCursor = 2;

    for (let i = this.detCursor; i < n - 1 && t[i] <= tLimit; i++) {
      const h = hpAt(i);
      const a = Math.abs(h);
      // envelope decays ~ per sample (time-aware)
      const dt = t[i] - t[i - 1];
      this.ampEnvelope *= Math.exp(-Math.max(0, dt) / 2500);
      if (!this.polarityLocked) {
        if (a > this.ampEnvelope) {
          this.ampEnvelope = a;
          const candPol = h >= 0 ? 1 : -1;
          if (candPol === this.polarity) {
            this.polarityVotes++;
          } else {
            this.polarity = candPol;
            this.polarityVotes = 1;
          }
          if (this.polarityVotes >= 3) {
            this.polarityLocked = true;
          }
        }
      } else {
        if (h * this.polarity > this.ampEnvelope) {
          this.ampEnvelope = h * this.polarity;
          this.oppPolarityStreak = 0;
        } else if (h * this.polarity < -1.15 * this.ampEnvelope && t[i] - this.lastOppSampleT >= 280) {
          this.lastOppSampleT = t[i];
          this.oppPolarityStreak++;
          if (this.oppPolarityStreak >= 4) {
            this.polarity *= -1;
            this.oppPolarityStreak = 0;
            this.ampEnvelope = a;
          }
        }
      }
      const thr = this.ampEnvelope * 0.55;
      const sh = h * this.polarity;
      if (sh < thr || sh <= 0) continue;
      if (this.lastRTime && t[i] - this.lastRTime < 280) continue;
      // local maximum within ±60 ms (signed by polarity)
      let isMax = true;
      for (let j = i - 1; j >= 0 && t[i] - t[j] <= 60; j--) {
        if (hpAt(j) * this.polarity > sh) { isMax = false; break; }
      }
      if (isMax) {
        for (let j = i + 1; j < n && t[j] - t[i] <= 60; j++) {
          if (hpAt(j) * this.polarity > sh) { isMax = false; break; }
        }
      }
      if (!isMax) continue;
      const rr = this.lastRTime ? t[i] - this.lastRTime : 0;
      this.lastRTime = t[i];
      this.pendingR.push({ t: t[i], rr });
    }
    // advance cursor to the first sample we have not fully evaluated
    let c = this.detCursor;
    while (c < n - 1 && t[c] <= tLimit) c++;
    this.detCursor = c;
  }

  private processPending() {
    if (!this.pendingR.length) return;
    const keep: { t: number; rr: number }[] = [];
    for (const p of this.pendingR) {
      const tEnd = p.t + EPOCH_POST_MS + 40;
      if (this.lastAccT < tEnd || this.lastEcgT < tEnd) {
        // wait for data, but drop stale ones (> 3s without ACC coverage)
        if (Math.max(this.lastAccT, this.lastEcgT) - p.t < 3000) keep.push(p);
        continue;
      }
      this.addBeat(p.t, p.rr);
    }
    this.pendingR = keep;
  }

  private addBeat(rTime: number, rr: number) {
    const t0 = rTime - EPOCH_PRE_MS;
    // Resample with 60 ms padding on both sides for filter edges
    const PAD = 30; // grid samples
    const rawE = new Float32Array(EPOCH_LEN + PAD * 2);
    const rawS = new Float32Array(EPOCH_LEN + PAD * 2);
    const padT0 = t0 - PAD * GRID_MS;
    if (!resample(this.ecgT, this.ecgV, padT0, rawE)) return;
    if (!resample(this.accT, this.accZ, padT0, rawS)) return;

    // ECG: remove wander (200 ms window). SCG: high-pass ~8 Hz (120 ms window), smooth 6 ms.
    const fe = bandpass(rawE, 100, 1).subarray(PAD, PAD + EPOCH_LEN);
    const fs = bandpass(rawS, 60, 3).subarray(PAD, PAD + EPOCH_LEN);
    const ecg = new Float32Array(fe);
    const scg = new Float32Array(fs);

    // Normalize ECG polarity so R is positive
    if (ecg[R_INDEX] < 0) for (let i = 0; i < ecg.length; i++) ecg[i] = -ecg[i];

    // --- Beat rejection ---
    let reject = false;
    const medRr = median(this.rrHistory.slice(-12));
    if (rr > 0 && (rr < 300 || rr > 2000)) reject = true;
    if (rr > 0 && medRr > 0 && Math.abs(rr - medRr) / medRr > 0.25) reject = true;
    if (rr > 0) this.rrHistory.push(rr);
    if (this.rrHistory.length > 40) this.rrHistory.shift();

    // Motion artefact: SCG RMS far above recent beats
    let rms = 0;
    for (let i = 0; i < scg.length; i++) rms += scg[i] * scg[i];
    rms = Math.sqrt(rms / scg.length);
    const recentRms = this.beats.slice(-12).map(b => {
      let r = 0;
      for (let i = 0; i < b.scg.length; i++) r += b.scg[i] * b.scg[i];
      return Math.sqrt(r / b.scg.length);
    });
    const medRms = median(recentRms);
    if (medRms > 0 && rms > medRms * 3.5) reject = true;
    if (rr === 0) reject = true; // first beat after (re)start has no RR context

    this.rejectedFlags.push(reject);
    if (this.rejectedFlags.length > 20) this.rejectedFlags.shift();
    if (reject) return;

    this.beats.push({ rTime, rr, ecg, scg });
    if (this.beats.length > 32) this.beats.shift();
    this.computeEnsemble();
  }

  recompute() {
    if (this.beats.length) this.computeEnsemble();
  }

  private computeEnsemble() {
    const use = this.beats.slice(-this.ensembleSize);
    if (use.length < 3) {
      this.latest = {
        version: ++this.version, beats: use.length,
        ecg: use[use.length - 1]?.ecg ?? new Float32Array(EPOCH_LEN),
        scg: use[use.length - 1]?.scg ?? new Float32Array(EPOCH_LEN),
        recentScg: use.map(b => b.scg), qOnsetMs: null, aoMs: null, pepMs: null, rAoMs: null,
        meanRrMs: median(use.map(b => b.rr)), quality: 0,
        rejectedRecent: this.rejectedFlags.filter(Boolean).length, updatedAt: Date.now()
      };
      return;
    }
    const ecg = new Float32Array(EPOCH_LEN);
    const scg = new Float32Array(EPOCH_LEN);
    for (const b of use) {
      for (let i = 0; i < EPOCH_LEN; i++) { ecg[i] += b.ecg[i]; scg[i] += b.scg[i]; }
    }
    for (let i = 0; i < EPOCH_LEN; i++) { ecg[i] /= use.length; scg[i] /= use.length; }

    // --- AO: largest |SCG| deflection in systolic window ---
    const aoFrom = R_INDEX + Math.round(AO_SEARCH_START_MS / GRID_MS);
    const aoTo = R_INDEX + Math.round(AO_SEARCH_END_MS / GRID_MS);
    let aoIdx = -1, aoAbs = 0;
    for (let i = aoFrom; i <= aoTo; i++) {
      const a = Math.abs(scg[i]);
      if (a > aoAbs) { aoAbs = a; aoIdx = i; }
    }
    // Noise floor: pre-R diastolic segment
    let noise = 0;
    for (let i = 0; i < R_INDEX - 10; i++) noise += scg[i] * scg[i];
    noise = Math.sqrt(noise / Math.max(1, R_INDEX - 10));
    const aoValid = aoIdx > 0 && aoAbs > noise * 2.2;

    // --- Q-onset: walk back from R until slope falls below 12% of max upstroke ---
    let maxSlope = 0;
    const qFrom = Math.max(1, R_INDEX - Math.round(Q_SEARCH_MS / GRID_MS));
    for (let i = qFrom; i <= R_INDEX; i++) maxSlope = Math.max(maxSlope, ecg[i] - ecg[i - 1]);
    let qIdx = -1;
    if (maxSlope > 0) {
      // find the steepest point first, then walk back
      let steep = R_INDEX;
      for (let i = qFrom; i <= R_INDEX; i++) if (ecg[i] - ecg[i - 1] >= maxSlope) { steep = i; break; }
      for (let i = steep; i > qFrom; i--) {
        if (ecg[i] - ecg[i - 1] < maxSlope * 0.12) { qIdx = i; break; }
      }
      // Q-wave trough refinement: local min within 20 ms before the detected onset
      if (qIdx > 0) {
        let minV = ecg[qIdx], minI = qIdx;
        for (let i = qIdx; i > Math.max(qFrom, qIdx - 10); i--) if (ecg[i] < minV) { minV = ecg[i]; minI = i; }
        qIdx = minI;
      }
    }

    // --- Quality: mean beat↔ensemble SCG correlation across systole ---
    const qa = R_INDEX, qb = Math.min(EPOCH_LEN, R_INDEX + Math.round(320 / GRID_MS));
    let corrSum = 0;
    for (const b of use) corrSum += pearson(b.scg, scg, qa, qb);
    const quality = Math.max(0, Math.min(100, Math.round((corrSum / use.length) * 100)));

    const toMs = (idx: number) => (idx - R_INDEX) * GRID_MS;
    const aoMs = aoValid ? toMs(aoIdx) : null;
    const qOnsetMs = qIdx > 0 ? toMs(qIdx) : null;
    const pepMs = aoMs !== null && qOnsetMs !== null ? aoMs - qOnsetMs : null;

    this.latest = {
      version: ++this.version,
      beats: use.length,
      ecg, scg,
      recentScg: use.map(b => b.scg),
      qOnsetMs, aoMs, pepMs,
      rAoMs: aoMs,
      meanRrMs: median(use.map(b => b.rr)),
      quality,
      rejectedRecent: this.rejectedFlags.filter(Boolean).length,
      updatedAt: Date.now()
    };

    if (pepMs !== null && quality >= 35) {
      const now = Date.now();
      this.trend.push({ t: now, pep: pepMs });
      const cut = now - 5 * 60 * 1000;
      while (this.trend.length && this.trend[0].t < cut) this.trend.shift();
    }
    if (this.onBeat && this.latest) this.onBeat(this.latest);
  }
}

// ---------- Trend & baseline helpers ----------

export interface PepBaseline { mean: number; sd: number; n: number; timestamp: number }
const BASELINE_KEY = 'heart.spark.pepBaseline.v1';

export function loadPepBaseline(): PepBaseline | null {
  try {
    const raw = localStorage.getItem(BASELINE_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw);
    return Number.isFinite(b?.mean) && Number.isFinite(b?.sd) ? b : null;
  } catch { return null; }
}

export function savePepBaseline(b: PepBaseline | null) {
  try {
    if (b) localStorage.setItem(BASELINE_KEY, JSON.stringify(b));
    else localStorage.removeItem(BASELINE_KEY);
  } catch { /* storage unavailable */ }
}

export function rollingMedian(points: TrendPoint[], win = 5): TrendPoint[] {
  return points.map((p, i) => ({
    t: p.t,
    pep: median(points.slice(Math.max(0, i - win + 1), i + 1).map(q => q.pep))
  }));
}

/** Least-squares slope in ms per minute over the given points. */
export function trendSlopePerMin(points: TrendPoint[]): number | null {
  if (points.length < 6) return null;
  const t0 = points[0].t;
  if (points[points.length - 1].t - t0 < 60000) return null; // need ≥ 1 min of data
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  const n = points.length;
  for (const p of points) {
    const x = (p.t - t0) / 60000;
    sx += x; sy += p.pep; sxx += x * x; sxy += x * p.pep;
  }
  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-9) return null;
  return (n * sxy - sx * sy) / den;
}

export function computeBaseline(values: number[]): PepBaseline | null {
  if (values.length < 8) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  return { mean, sd: Math.max(3, sd), n: values.length, timestamp: Date.now() };
}

export { median as medianOf };
