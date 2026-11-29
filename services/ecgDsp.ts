/**
 * ECG DSP toolkit for the Live ECG module (#15).
 *
 * - Clock-locked ingestion of the shared ecgBuffer (Polar H10 packet timestamps jitter
 *   with BLE receive time, so samples are re-timed onto a regular grid).
 * - Display filter chain (Monitor 0.5–40 Hz, Diagnostic 0.05–40 Hz, Raw) + optional mains notch.
 * - Pan-Tompkins-style R-peak detector (5–15 Hz band, derivative², 150 ms integration,
 *   adaptive threshold, 250 ms refractory).
 * - Median-beat template with P / QRS / T fiducials and QT/QTc.
 * - Signal-quality assessment (flat / lead-off, saturation, HF noise, dropouts, true rate).
 */

export type EcgFilterMode = 'MONITOR' | 'DIAGNOSTIC' | 'RAW';
export type NotchHz = 0 | 50 | 60;

// ---------------------------------------------------------------------------
// Biquad (RBJ cookbook, transposed direct form II, float64)
// ---------------------------------------------------------------------------

class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  static highpass(f: number, fs: number, q = Math.SQRT1_2): Biquad {
    const bq = new Biquad();
    const w0 = (2 * Math.PI * f) / fs;
    const c = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    bq.b0 = (1 + c) / 2 / a0;
    bq.b1 = -(1 + c) / a0;
    bq.b2 = (1 + c) / 2 / a0;
    bq.a1 = (-2 * c) / a0;
    bq.a2 = (1 - alpha) / a0;
    return bq;
  }

  static lowpass(f: number, fs: number, q = Math.SQRT1_2): Biquad {
    const bq = new Biquad();
    const w0 = (2 * Math.PI * f) / fs;
    const c = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    bq.b0 = (1 - c) / 2 / a0;
    bq.b1 = (1 - c) / a0;
    bq.b2 = (1 - c) / 2 / a0;
    bq.a1 = (-2 * c) / a0;
    bq.a2 = (1 - alpha) / a0;
    return bq;
  }

  static notch(f: number, fs: number, q = 8): Biquad {
    const bq = new Biquad();
    const w0 = (2 * Math.PI * f) / fs;
    const c = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    bq.b0 = 1 / a0;
    bq.b1 = (-2 * c) / a0;
    bq.b2 = 1 / a0;
    bq.a1 = (-2 * c) / a0;
    bq.a2 = (1 - alpha) / a0;
    return bq;
  }

  process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

class FilterChain {
  private stages: Biquad[];
  constructor(stages: Biquad[]) {
    this.stages = stages;
  }
  process(x: number): number {
    let y = x;
    for (let i = 0; i < this.stages.length; i++) y = this.stages[i].process(y);
    return y;
  }
}

const buildDisplayChain = (mode: EcgFilterMode, notch: NotchHz, fs: number): FilterChain => {
  const stages: Biquad[] = [];
  if (mode !== 'RAW') {
    stages.push(Biquad.highpass(mode === 'DIAGNOSTIC' ? 0.05 : 0.5, fs));
    if (40 < fs * 0.45) stages.push(Biquad.lowpass(40, fs));
  }
  if (notch > 0 && notch < fs * 0.49) stages.push(Biquad.notch(notch, fs));
  return new FilterChain(stages);
};

const buildAnalysisChain = (notch: NotchHz, fs: number): FilterChain => {
  const stages: Biquad[] = [Biquad.highpass(0.5, fs)];
  if (40 < fs * 0.45) stages.push(Biquad.lowpass(40, fs));
  if (notch > 0 && notch < fs * 0.49) stages.push(Biquad.notch(notch, fs));
  return new FilterChain(stages);
};

const buildDetectChain = (fs: number): FilterChain =>
  new FilterChain([Biquad.highpass(5, fs), Biquad.lowpass(Math.min(15, fs * 0.4), fs)]);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RPeak {
  t: number;
  amp: number;
}

export interface EcgStripData {
  t: number[];
  raw: number[];
  disp: number[];
  ana: number[];
  peaks: RPeak[];
}

export interface BeatTemplate {
  /** Offsets (ms) relative to the R peak. */
  offsets: number[];
  values: number[];
  nBeats: number;
  rrMs: number;
  fid: {
    pOnset: number | null;
    pPeak: number | null;
    qrsOnset: number | null;
    rPeak: number;
    qrsOffset: number | null;
    tPeak: number | null;
    tEnd: number | null;
  };
  iso: number;
}

export type QualityLevel = 'GOOD' | 'FAIR' | 'POOR' | 'NO_SIGNAL';

export interface SignalQuality {
  level: QualityLevel;
  issue: string | null;
  noiseMv: number;
  fsMeasured: number;
  dropouts: number;
}

export interface EcgAnalysis {
  hrBpm: number | null;
  rrMs: number | null;
  qrsMs: number | null;
  prMs: number | null;
  qtMs: number | null;
  qtcBazett: number | null;
  qtcFridericia: number | null;
  template: BeatTemplate | null;
  quality: SignalQuality;
  fs: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const median = (arr: number[]): number => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** First index with t[i] >= target (binary search). */
export const lowerBound = (t: number[], target: number): number => {
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

const interpAt = (t: number[], v: number[], target: number): number | null => {
  const i = lowerBound(t, target);
  if (i <= 0 || i >= t.length) return null;
  const t0 = t[i - 1];
  const t1 = t[i];
  const f = t1 > t0 ? (target - t0) / (t1 - t0) : 0;
  return v[i - 1] + (v[i] - v[i - 1]) * f;
};

// ---------------------------------------------------------------------------
// Processor
// ---------------------------------------------------------------------------

const RING_MS = 30_000;
const REFRACTORY_MS = 250;

export class EcgProcessor {
  readonly t: number[] = [];
  readonly raw: number[] = [];
  readonly disp: number[] = [];
  readonly ana: number[] = [];
  readonly peaks: RPeak[] = [];

  fs = 130;
  filterMode: EcgFilterMode = 'MONITOR';
  notch: NotchHz = 0;

  private dispChain: FilterChain;
  private anaChain: FilterChain;
  private detChain: FilterChain;
  private dcOffset: number | null = null;

  // Clock lock
  private lastRef: unknown = null;
  private lastInT = 0;
  private lastOutT = 0;

  // Detector state
  private detPrev1 = 0;
  private detPrev2 = 0;
  private integBuf: number[] = [];
  private integSum = 0;
  private learnStartT = 0;
  private learnMax = 0;
  private learning = true;
  private spki = 0;
  private npki = 0;
  private inBlob = false;
  private blobStartT = 0;
  private blobMax = 0;
  private lastPeakT = 0;
  private lastAnyBeatT = 0;

  /** Called for every newly accepted R peak (live only). */
  onBeat: ((p: RPeak) => void) | null = null;

  constructor(fsHint = 130) {
    this.fs = fsHint;
    this.dispChain = buildDisplayChain(this.filterMode, this.notch, this.fs);
    this.anaChain = buildAnalysisChain(this.notch, this.fs);
    this.detChain = buildDetectChain(this.fs);
  }

  reset(fsHint?: number) {
    this.t.length = 0;
    this.raw.length = 0;
    this.disp.length = 0;
    this.ana.length = 0;
    this.peaks.length = 0;
    if (fsHint) this.fs = fsHint;
    this.lastRef = null;
    this.lastInT = 0;
    this.lastOutT = 0;
    this.resetFilters();
    this.resetDetector();
  }

  private resetFilters() {
    this.dispChain = buildDisplayChain(this.filterMode, this.notch, this.fs);
    this.anaChain = buildAnalysisChain(this.notch, this.fs);
    this.detChain = buildDetectChain(this.fs);
    this.dcOffset = null;
  }

  private resetDetector() {
    this.detPrev1 = 0;
    this.detPrev2 = 0;
    this.integBuf = [];
    this.integSum = 0;
    this.learning = true;
    this.learnStartT = 0;
    this.learnMax = 0;
    this.spki = 0;
    this.npki = 0;
    this.inBlob = false;
    this.blobMax = 0;
    this.lastPeakT = 0;
    this.lastAnyBeatT = 0;
  }

  setFsHint(fs: number) {
    if (Math.abs(fs - this.fs) / this.fs > 0.1) this.reset(fs);
  }

  setFilter(mode: EcgFilterMode, notch: NotchHz) {
    if (mode === this.filterMode && notch === this.notch) return;
    const notchChanged = notch !== this.notch;
    this.filterMode = mode;
    this.notch = notch;
    // Re-filter retained history so the strip stays continuous.
    this.dispChain = buildDisplayChain(mode, notch, this.fs);
    const off = this.dcOffset ?? 0;
    for (let i = 0; i < this.raw.length; i++) this.disp[i] = this.dispChain.process(this.raw[i] - off);
    if (notchChanged) {
      this.anaChain = buildAnalysisChain(notch, this.fs);
      for (let i = 0; i < this.raw.length; i++) this.ana[i] = this.anaChain.process(this.raw[i] - off);
    }
  }

  /** Pull newly appended samples from the shared buffer (identity-tracked). */
  ingest(buffer: { i: number; v: number }[]) {
    if (!buffer || buffer.length === 0) return;
    let start = 0;
    if (this.lastRef) {
      const idx = buffer.lastIndexOf(this.lastRef as { i: number; v: number });
      if (idx >= 0) start = idx + 1;
      else {
        // Source switched or buffer cleared: discontinuity.
        this.reset();
      }
    }
    if (start >= buffer.length) return;

    const dt = 1000 / this.fs;
    for (let k = start; k < buffer.length; k++) {
      const s = buffer[k];
      const tIn = s.i;
      let tOut: number;
      if (this.lastOutT === 0 || Math.abs(tIn - (this.lastOutT + dt)) > 600) {
        if (this.lastOutT !== 0) {
          // Gap or clock jump: restart the strip.
          this.reset();
        }
        tOut = tIn;
      } else {
        // Clock-locked: nominal step with slow correction toward the reported time.
        const expected = this.lastOutT + dt;
        tOut = expected + 0.02 * (tIn - expected);
      }
      this.lastInT = tIn;
      this.lastOutT = tOut;
      this.pushSample(tOut, s.v);
    }
    this.lastRef = buffer[buffer.length - 1];
    this.trim();
  }

  private pushSample(t: number, v: number) {
    if (this.dcOffset === null) this.dcOffset = v;
    const x = v - this.dcOffset;
    const d = this.dispChain.process(x);
    const a = this.anaChain.process(x);
    this.t.push(t);
    this.raw.push(v);
    this.disp.push(d);
    this.ana.push(a);
    this.detect(t, x);
  }

  private trim() {
    if (this.t.length < 2) return;
    const cutoff = this.t[this.t.length - 1] - RING_MS;
    if (this.t[0] >= cutoff - 2000) return; // amortize trims
    const n = lowerBound(this.t, cutoff);
    this.t.splice(0, n);
    this.raw.splice(0, n);
    this.disp.splice(0, n);
    this.ana.splice(0, n);
    let p = 0;
    while (p < this.peaks.length && this.peaks[p].t < cutoff) p++;
    if (p) this.peaks.splice(0, p);
  }

  private detect(t: number, x: number) {
    const bp = this.detChain.process(x);
    const deriv = (bp - this.detPrev2) * (this.fs / 2);
    this.detPrev2 = this.detPrev1;
    this.detPrev1 = bp;
    const sq = deriv * deriv;
    const n = Math.max(3, Math.round(0.15 * this.fs));
    this.integBuf.push(sq);
    this.integSum += sq;
    if (this.integBuf.length > n) this.integSum -= this.integBuf.shift() as number;
    const integ = this.integSum / this.integBuf.length;

    if (this.learning) {
      if (this.learnStartT === 0) this.learnStartT = t;
      // Skip first 0.6 s of filter settling.
      if (t - this.learnStartT > 600) this.learnMax = Math.max(this.learnMax, integ);
      if (t - this.learnStartT > 2600 && this.learnMax > 0) {
        this.learning = false;
        this.spki = 0.5 * this.learnMax;
        this.npki = 0.05 * this.learnMax;
        this.lastAnyBeatT = t;
      }
      return;
    }

    // Recover from amplitude drops (electrode shift, posture change).
    if (t - this.lastAnyBeatT > 2500) {
      this.spki *= 0.5;
      this.lastAnyBeatT = t - 1200;
    }

    const thr = this.npki + 0.25 * (this.spki - this.npki);
    if (!this.inBlob) {
      if (integ > thr) {
        this.inBlob = true;
        this.blobStartT = t;
        this.blobMax = integ;
      }
    } else if (integ > thr) {
      if (integ > this.blobMax) this.blobMax = integ;
    } else {
      this.inBlob = false;
      this.resolveBlob(t);
    }
  }

  private resolveBlob(endT: number) {
    const from = this.blobStartT - 140;
    const i0 = lowerBound(this.t, from);
    const i1 = this.t.length;
    let bestI = -1;
    let best = 0;
    for (let i = i0; i < i1; i++) {
      const av = Math.abs(this.ana[i]);
      if (av > best) {
        best = av;
        bestI = i;
      }
    }
    if (bestI < 0) return;
    let rt = this.t[bestI];
    if (this.lastPeakT > 0 && rt - this.lastPeakT < REFRACTORY_MS) {
      this.npki = 0.125 * this.blobMax + 0.875 * this.npki;
      return;
    }
    // Ignore implausibly wide blobs (motion bursts > 400 ms).
    if (endT - this.blobStartT > 400) {
      this.npki = 0.125 * this.blobMax + 0.875 * this.npki;
      return;
    }
    this.spki = 0.125 * this.blobMax + 0.875 * this.spki;
    // Sub-sample refinement (parabolic fit on |signal|) so median templates stay sharp at 50–130 Hz.
    if (bestI > 0 && bestI < this.t.length - 1) {
      const ym = Math.abs(this.ana[bestI - 1]);
      const y0 = Math.abs(this.ana[bestI]);
      const yp = Math.abs(this.ana[bestI + 1]);
      const den = ym - 2 * y0 + yp;
      if (den < 0) {
        const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (ym - yp)) / den));
        rt = this.t[bestI] + delta * (delta >= 0 ? this.t[bestI + 1] - this.t[bestI] : this.t[bestI] - this.t[bestI - 1]);
      }
    }
    this.lastPeakT = rt;
    this.lastAnyBeatT = rt;
    const peak = { t: rt, amp: this.ana[bestI] };
    this.peaks.push(peak);
    if (this.onBeat) this.onBeat(peak);
  }

  snapshot(): EcgStripData {
    return {
      t: this.t.slice(),
      raw: this.raw.slice(),
      disp: this.disp.slice(),
      ana: this.ana.slice(),
      peaks: this.peaks.slice()
    };
  }

  analyze(): EcgAnalysis {
    const quality = assessQuality(this.t, this.raw, this.ana, this.peaks);
    const rrs: number[] = [];
    const recent = this.peaks.slice(-11);
    for (let i = 1; i < recent.length; i++) {
      const rr = recent[i].t - recent[i - 1].t;
      if (rr >= 270 && rr <= 2200) rrs.push(rr);
    }
    const rrMs = rrs.length >= 2 ? median(rrs) : null;
    const lastPeak = this.peaks[this.peaks.length - 1];
    const stale = !lastPeak || this.t.length === 0 || this.t[this.t.length - 1] - lastPeak.t > 3000;
    const template = quality.level === 'NO_SIGNAL' ? null : buildTemplate(this.t, this.ana, this.peaks, 10);

    let qrsMs: number | null = null;
    let prMs: number | null = null;
    let qtMs: number | null = null;
    let qtcB: number | null = null;
    let qtcF: number | null = null;
    if (template) {
      const f = template.fid;
      if (f.qrsOnset !== null && f.qrsOffset !== null) qrsMs = f.qrsOffset - f.qrsOnset;
      if (f.pOnset !== null && f.qrsOnset !== null) prMs = f.qrsOnset - f.pOnset;
      if (f.qrsOnset !== null && f.tEnd !== null) {
        qtMs = f.tEnd - f.qrsOnset;
        const rrS = (rrMs ?? template.rrMs) / 1000;
        if (rrS > 0.27) {
          qtcB = qtMs / Math.sqrt(rrS);
          qtcF = qtMs / Math.cbrt(rrS);
        }
      }
    }

    return {
      hrBpm: rrMs && !stale ? 60000 / rrMs : null,
      rrMs: stale ? null : rrMs,
      qrsMs,
      prMs,
      qtMs,
      qtcBazett: qtcB,
      qtcFridericia: qtcF,
      template,
      quality,
      fs: this.fs
    };
  }
}

// ---------------------------------------------------------------------------
// Median beat template + fiducials
// ---------------------------------------------------------------------------

const PRE_MS = 320;
const POST_MS = 600;
const STEP_MS = 2;

export function buildTemplate(t: number[], v: number[], peaks: RPeak[], n: number): BeatTemplate | null {
  if (t.length < 10 || peaks.length < 4) return null;
  const firstT = t[0];
  const lastT = t[t.length - 1];
  const usable = peaks.filter(p => p.t - PRE_MS >= firstT && p.t + POST_MS <= lastT).slice(-n);
  if (usable.length < 3) return null;

  // Polarity: align to the dominant R direction.
  const sign = median(usable.map(p => p.amp)) >= 0 ? 1 : -1;

  const offsets: number[] = [];
  for (let o = -PRE_MS; o <= POST_MS; o += STEP_MS) offsets.push(o);
  const values: number[] = new Array(offsets.length);
  const col: number[] = new Array(usable.length);
  for (let k = 0; k < offsets.length; k++) {
    let m = 0;
    for (let b = 0; b < usable.length; b++) {
      const val = interpAt(t, v, usable[b].t + offsets[k]);
      if (val !== null) col[m++] = val * sign;
    }
    values[k] = m ? median(col.slice(0, m)) : 0;
  }

  const rrList: number[] = [];
  for (let i = 1; i < usable.length; i++) rrList.push(usable[i].t - usable[i - 1].t);
  const rrMs = rrList.length ? median(rrList) : 1000;

  const fid = findFiducials(offsets, values, rrMs);
  const iso = fid.qrsOnset !== null ? valueAt(offsets, values, fid.qrsOnset) : 0;
  return { offsets, values, nBeats: usable.length, rrMs, fid: { ...fid, rPeak: 0 }, iso };
}

const idxOf = (offsets: number[], ms: number) =>
  Math.max(0, Math.min(offsets.length - 1, Math.round((ms - offsets[0]) / STEP_MS)));

const valueAt = (offsets: number[], values: number[], ms: number) => values[idxOf(offsets, ms)];

function findFiducials(offsets: number[], values: number[], rrMs: number) {
  const iR = idxOf(offsets, 0);
  const slope = (i: number) => (values[Math.min(values.length - 1, i + 1)] - values[Math.max(0, i - 1)]) / (2 * STEP_MS);

  // Max absolute slope inside the QRS (±60 ms)
  let maxSlope = 0;
  for (let i = idxOf(offsets, -60); i <= idxOf(offsets, 60); i++) maxSlope = Math.max(maxSlope, Math.abs(slope(i)));
  const flat = maxSlope * 0.12;
  const sustain = 4; // 8 ms of flatness

  // Provisional PR-segment baseline so a flat Q/S trough is never mistaken for onset/offset.
  const prSeg: number[] = [];
  for (let i = idxOf(offsets, -110); i <= idxOf(offsets, -50); i++) prSeg.push(values[i]);
  const base = median(prSeg);
  const rAmp0 = Math.max(1e-6, Math.abs(values[iR] - base));

  let qrsOnset: number | null = null;
  for (let i = iR, run = 0; i >= idxOf(offsets, -160); i--) {
    const ok = Math.abs(slope(i)) < flat && Math.abs(values[i] - base) < rAmp0 * 0.1;
    run = ok ? run + 1 : 0;
    if (run >= sustain) {
      qrsOnset = offsets[i + sustain - 1];
      break;
    }
  }
  let qrsOffset: number | null = null;
  for (let i = iR, run = 0; i <= idxOf(offsets, 180); i++) {
    const ok = Math.abs(slope(i)) < flat && Math.abs(values[i] - base) < rAmp0 * 0.18;
    run = ok ? run + 1 : 0;
    if (run >= sustain) {
      qrsOffset = offsets[i - sustain + 1];
      break;
    }
  }
  if (qrsOnset === null || qrsOffset === null) {
    return { pOnset: null, pPeak: null, qrsOnset, qrsOffset, tPeak: null, tEnd: null };
  }

  const iso = valueAt(offsets, values, qrsOnset);
  const rAmp = Math.abs(values[iR] - iso);

  // T wave: largest deflection from iso between J+60 ms and ~0.6·RR
  const tFrom = qrsOffset + 60;
  const tTo = Math.min(POST_MS - 20, Math.max(tFrom + 80, rrMs * 0.62));
  let tPeak: number | null = null;
  let tAmp = 0;
  for (let i = idxOf(offsets, tFrom); i <= idxOf(offsets, tTo); i++) {
    const a = Math.abs(values[i] - iso);
    if (a > tAmp) {
      tAmp = a;
      tPeak = offsets[i];
    }
  }
  let tEnd: number | null = null;
  if (tPeak !== null && tAmp > Math.max(0.03, rAmp * 0.05)) {
    // Tangent method: steepest descending-limb slope back toward the isoelectric line.
    const sgn = Math.sign(valueAt(offsets, values, tPeak) - iso) || 1;
    let best = 0;
    let bestI = -1;
    for (let i = idxOf(offsets, tPeak); i <= idxOf(offsets, Math.min(POST_MS - 4, tPeak + 220)); i++) {
      const s = -slope(i) * sgn;
      if (s > best) {
        best = s;
        bestI = i;
      }
    }
    if (bestI >= 0 && best > 0) {
      const y0 = values[bestI] - iso;
      const end = offsets[bestI] + Math.abs(y0) / best;
      if (end > tPeak && end < POST_MS) tEnd = end;
    }
  }

  // P wave: largest deflection 60–280 ms before QRS onset
  let pPeak: number | null = null;
  let pAmp = 0;
  for (let i = idxOf(offsets, qrsOnset - 280); i <= idxOf(offsets, qrsOnset - 50); i++) {
    const a = Math.abs(values[i] - iso);
    if (a > pAmp) {
      pAmp = a;
      pPeak = offsets[i];
    }
  }
  let pOnset: number | null = null;
  if (pPeak !== null) {
    // Pre-P floor (end of previous TP segment) instead of QRS-onset level, which can sit on a sloped PR segment.
    const floorVals: number[] = [];
    for (let i = idxOf(offsets, Math.max(-PRE_MS, pPeak - 200)); i <= idxOf(offsets, Math.max(-PRE_MS, pPeak - 110)); i++) floorVals.push(values[i]);
    const floor = median(floorVals);
    const pRel = Math.abs(valueAt(offsets, values, pPeak) - floor);
    if (pRel > Math.max(0.03, rAmp * 0.04)) {
      for (let i = idxOf(offsets, pPeak); i >= idxOf(offsets, -PRE_MS); i--) {
        if (Math.abs(values[i] - floor) < pRel * 0.2) {
          pOnset = offsets[i];
          break;
        }
      }
    }
  }
  if (pOnset === null) pPeak = null;

  return { pOnset, pPeak, qrsOnset, qrsOffset, tPeak, tEnd };
}

// ---------------------------------------------------------------------------
// Signal quality
// ---------------------------------------------------------------------------

export function assessQuality(t: number[], raw: number[], ana: number[], peaks: RPeak[]): SignalQuality {
  const empty: SignalQuality = { level: 'NO_SIGNAL', issue: 'No ECG stream', noiseMv: 0, fsMeasured: 0, dropouts: 0 };
  if (t.length < 20) return empty;
  const lastT = t[t.length - 1];
  const i0 = lowerBound(t, lastT - 3000);
  const n = t.length - i0;
  if (n < 10) return empty;

  const span = t[t.length - 1] - t[i0];
  const fsMeasured = span > 0 ? ((n - 1) * 1000) / span : 0;

  let mean = 0;
  for (let i = i0; i < t.length; i++) mean += raw[i];
  mean /= n;
  let varSum = 0;
  let maxAbs = 0;
  let flatRun = 0;
  let maxFlatRun = 0;
  for (let i = i0; i < t.length; i++) {
    varSum += (raw[i] - mean) ** 2;
    maxAbs = Math.max(maxAbs, Math.abs(raw[i]));
    if (i > i0 && raw[i] === raw[i - 1]) {
      flatRun++;
      maxFlatRun = Math.max(maxFlatRun, flatRun);
    } else flatRun = 0;
  }
  const std = Math.sqrt(varSum / n);

  // HF noise: residual vs 3-point smoothing, excluding ±70 ms around R peaks.
  let pIdx = 0;
  let resSum = 0;
  let resN = 0;
  for (let i = Math.max(i0, 1); i < t.length - 1; i++) {
    while (pIdx < peaks.length && peaks[pIdx].t < t[i] - 70) pIdx++;
    if (pIdx < peaks.length && Math.abs(peaks[pIdx].t - t[i]) <= 70) continue;
    const r = ana[i] - (ana[i - 1] + ana[i] + ana[i + 1]) / 3;
    resSum += r * r;
    resN++;
  }
  const noiseMv = resN ? Math.sqrt(resSum / resN) * 3 : 0;

  // Dropouts over the full ring
  let dropouts = 0;
  const nominal = 1000 / Math.max(1, fsMeasured);
  for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > nominal * 3) dropouts++;

  if (std < 0.004) return { level: 'NO_SIGNAL', issue: 'Flat line: strap not touching skin or electrodes dry', noiseMv, fsMeasured, dropouts };
  if (maxAbs > 8 || maxFlatRun > 8) return { level: 'POOR', issue: 'Signal saturated: electrode moving or shorted', noiseMv, fsMeasured, dropouts };
  const lastPeak = peaks[peaks.length - 1];
  if (!lastPeak || lastT - lastPeak.t > 3500) return { level: 'POOR', issue: 'No beats detected: check strap position', noiseMv, fsMeasured, dropouts };
  if (noiseMv > 0.08) return { level: 'POOR', issue: 'High noise: muscle tension or loose strap', noiseMv, fsMeasured, dropouts };
  if (noiseMv > 0.035) return { level: 'FAIR', issue: 'Mild noise: relax shoulders, moisten electrodes', noiseMv, fsMeasured, dropouts };
  return { level: 'GOOD', issue: null, noiseMv, fsMeasured, dropouts };
}

export const defaultNotchForLocale = (): NotchHz => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (/^America\//.test(tz) && !/(Argentina|Sao_Paulo|Santiago|Montevideo|Asuncion|La_Paz)/.test(tz)) return 60;
    if (/^(Asia\/(Tokyo|Seoul|Taipei|Manila)|Pacific\/Honolulu)/.test(tz)) return 60;
    return 50;
  } catch {
    return 0;
  }
};
