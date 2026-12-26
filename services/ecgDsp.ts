/**
 * ECG DSP toolkit for the Live ECG module (#15).
 *
 * - Crystal-aware, clock-locked ingestion of the shared ecgBuffer (handles both
 *   H10 hardware-timestamped packets and legacy host-jittered buffers without
 *   smearing RR intervals across single-packet BLE dropouts).
 * - Display filter chain (Monitor 0.5–40 Hz, Diagnostic 0.05–40 Hz, Raw) + optional mains notch.
 * - Pan-Tompkins-style R-peak detector (5–15 Hz band, derivative², 150 ms integration,
 *   adaptive threshold, 250 ms refractory) with signed 3-point parabolic sub-sample
 *   interpolation and analytical filter group-delay compensation (`trueT`).
 * - ECG-Derived Respiration (EDR): breathing rate from `breathRate.ts`, phase from the QRS slope range.
 * - Median-beat template with P / QRS / T fiducials, QT/QTc, and exploratory beat-to-beat QTVI.
 *   Built from the raw samples filtered forward and backward, so no wave is moved or bent.
 * - Predictive next-beat ec-Systole / ec-Diastole cardiac-phase gating windows.
 * - Signal-quality assessment (flat / lead-off, saturation, HF noise, dropouts, true rate).
 */

import { computeQtvi } from './advancedNeurocardiologyDsp.ts';
import { estimateBreathing, type BreathBeat } from './breathRate.ts';
import { alignSharedHwTime } from './polarPmd.ts';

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

  /** Phase response (radians) at digital frequency w = 2*pi*f/fs. */
  phaseAt(w: number): number {
    const c1 = Math.cos(w);
    const s1 = Math.sin(w);
    const c2 = Math.cos(2 * w);
    const s2 = Math.sin(2 * w);
    const nr = this.b0 + this.b1 * c1 + this.b2 * c2;
    const ni = -(this.b1 * s1 + this.b2 * s2);
    const dr = 1 + this.a1 * c1 + this.a2 * c2;
    const di = -(this.a1 * s1 + this.a2 * s2);
    return Math.atan2(ni, nr) - Math.atan2(di, dr);
  }

  /** Analytical group delay (samples) at frequency fHz via central phase derivative. */
  groupDelaySamples(fHz: number, fs: number): number {
    const w = (2 * Math.PI * fHz) / fs;
    const dw = 1e-4;
    let dPhi = this.phaseAt(w + dw) - this.phaseAt(w - dw);
    while (dPhi > Math.PI) dPhi -= 2 * Math.PI;
    while (dPhi < -Math.PI) dPhi += 2 * Math.PI;
    return -dPhi / (2 * dw);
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
  groupDelayMs(fHz: number, fs: number): number {
    let samples = 0;
    for (let i = 0; i < this.stages.length; i++) {
      samples += this.stages[i].groupDelaySamples(fHz, fs);
    }
    return Math.max(0, (samples / Math.max(1, fs)) * 1000);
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
  /** R-peak timestamp on the filtered analysis/display grid (ms). */
  t: number;
  /** Signed R-peak amplitude on the analysis trace (mV). */
  amp: number;
  /** Group-delay-compensated physical R-peak timestamp (ms) for PEP & phase gating. */
  trueT?: number;
  /** QRS slope range (max upstroke - min downstroke, mV/s) for single-lead EDR. */
  slopeRange?: number;
  /** R-wave amplitude relative to local pre-QRS baseline (mV). */
  rAmp?: number;
}

export interface EdrSample {
  t: number;
  slopeRange: number;
  rAmp: number;
  /** Zero-centered, z-normalized respiratory proxy value. */
  normalized: number;
}

export interface EdrState {
  breathingRateBpm: number | null;
  breathingHz: number | null;
  /** Instantaneous respiratory phase in radians (-pi..pi; >0 rising/inhale, <0 falling/exhale). */
  phaseRad: number | null;
  /** True during the expiratory half-cycle (optimal baroreflex vagal gating window). */
  isExhaling: boolean | null;
  /** 0..1. Noise alone stays below 0.5 about 19 times in 20. */
  confidence: number;
  samples: EdrSample[];
}

export interface CardiacPhasePrediction {
  /** Last confirmed physical R-peak timestamp (ms). */
  lastRMs: number;
  /** Predicted next R-peak timestamp (ms). */
  predictedNextRMs: number;
  /** Smoothed RR interval used for prediction (ms). */
  expectedRrMs: number;
  /** Baroreceptor-active systolic window [R+180 ms, R+320 ms] for the upcoming beat. */
  systoleWindowMs: [number, number];
  /** Baroreceptor-quiet diastolic window [R+450 ms, nextR-50 ms] for the upcoming beat. */
  diastoleWindowMs: [number, number];
  /** Prediction stability score (0..1) based on recent beat-to-beat jitter. */
  confidence: number;
}

export interface EcgStripData {
  t: number[];
  raw: number[];
  disp: number[];
  ana: number[];
  peaks: RPeak[];
  edr?: EdrSample[];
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
  /** Exploratory beat-to-beat QT Variability Index (note: H10 0.7 Hz hardware HP affects T-wave tails). */
  qtvi?: number | null;
  /** ECG-Derived Respiration estimate. */
  edr?: EdrState;
  /** Predictive next-beat ec-Systole / ec-Diastole gating window. */
  phasePrediction?: CardiacPhasePrediction | null;
  /** Analytical group delay of the 0.5–40 Hz analysis filter at QRS center frequency (ms). */
  filterGroupDelayMs?: number;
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

/** Smooth curve through the samples: straight lines would cut the top off a QRS at 130 Hz. */
const cubicAt = (t: number[], v: number[], target: number): number | null => {
  const i = lowerBound(t, target);
  if (i < 2 || i > t.length - 2) return interpAt(t, v, target);
  const t0 = t[i - 1];
  const t1 = t[i];
  const f = t1 > t0 ? (target - t0) / (t1 - t0) : 0;
  const a = v[i - 2];
  const b = v[i - 1];
  const c = v[i];
  const d = v[i + 1];
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
};

// ---------------------------------------------------------------------------
// Processor
// ---------------------------------------------------------------------------

const RING_MS = 30_000;
/** Breathing is slow, so its beats are kept for longer than the strip. */
const BREATH_MS = 64_000;
/** Beats averaged for the wave measurements: the last 20 s, up to 30 of them. */
const TEMPLATE_WINDOW_MS = 20_000;
const TEMPLATE_MAX_BEATS = 30;
/** Baseline just before the QRS, after the P wave (ms from R). */
const PR_LEVEL_MS: readonly [number, number] = [-110, -55];
const REFRACTORY_MS = 250;
const QRS_CENTER_HZ = 15;

export class EcgProcessor {
  readonly t: number[] = [];
  readonly raw: number[] = [];
  readonly disp: number[] = [];
  readonly ana: number[] = [];
  readonly peaks: RPeak[] = [];
  readonly edr: EdrSample[] = [];

  fs = 130;
  filterMode: EcgFilterMode = 'MONITOR';
  notch: NotchHz = 0;

  private dispChain: FilterChain;
  private anaChain: FilterChain;
  private detChain: FilterChain;
  private anaGroupDelayMs = 0;
  private dcOffset: number | null = null;

  // Clock lock
  private lastRef: unknown = null;
  private lastInT = 0;
  private lastOutT = 0;
  private estDtMs = 1000 / 130;
  private hwToHostOffset: number | null = null;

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
  private qrsPolarity = 0;
  private polVotes = 0;
  private polCount = 0;
  private oppPolStreak = 0;
  private qtHistory: { peakT: number; qt: number; rr: number }[] = [];
  private breathBeats: BreathBeat[] = [];

  /** Called for every newly accepted R peak (live only). */
  onBeat: ((p: RPeak) => void) | null = null;

  constructor(fsHint = 130) {
    this.fs = fsHint;
    this.dispChain = buildDisplayChain(this.filterMode, this.notch, this.fs);
    this.anaChain = buildAnalysisChain(this.notch, this.fs);
    this.detChain = buildDetectChain(this.fs);
    this.anaGroupDelayMs = this.anaChain.groupDelayMs(QRS_CENTER_HZ, this.fs);
  }

  reset(fsHint?: number) {
    this.t.length = 0;
    this.raw.length = 0;
    this.disp.length = 0;
    this.ana.length = 0;
    this.peaks.length = 0;
    this.edr.length = 0;
    this.qtHistory.length = 0;
    this.breathBeats.length = 0;
    if (fsHint) this.fs = fsHint;
    this.estDtMs = 1000 / Math.max(1, this.fs);
    this.lastRef = null;
    this.lastInT = 0;
    this.lastOutT = 0;
    this.hwToHostOffset = null;
    this.resetFilters();
    this.resetDetector();
  }

  private resetFilters() {
    this.dispChain = buildDisplayChain(this.filterMode, this.notch, this.fs);
    this.anaChain = buildAnalysisChain(this.notch, this.fs);
    this.detChain = buildDetectChain(this.fs);
    this.anaGroupDelayMs = this.anaChain.groupDelayMs(QRS_CENTER_HZ, this.fs);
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
    this.qrsPolarity = 0;
    this.polVotes = 0;
    this.polCount = 0;
    this.oppPolStreak = 0;
  }

  setFsHint(fs: number) {
    if (Math.abs(fs - this.fs) / this.fs > 0.03) this.reset(fs);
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
      this.anaGroupDelayMs = this.anaChain.groupDelayMs(QRS_CENTER_HZ, this.fs);
      for (let i = 0; i < this.raw.length; i++) this.ana[i] = this.anaChain.process(this.raw[i] - off);
    }
  }

  /** Pull newly appended samples from the shared buffer (identity-tracked, prefers Polar hwT crystal clock). */
  ingest(buffer: { i: number; v: number; hwT?: number }[]) {
    if (!buffer || buffer.length === 0) return;
    let start = 0;
    if (this.lastRef) {
      const idx = buffer.lastIndexOf(this.lastRef as { i: number; v: number; hwT?: number });
      if (idx >= 0) start = idx + 1;
      else {
        // Source switched or buffer cleared: discontinuity.
        this.reset();
      }
    }
    if (start >= buffer.length) return;

    const dt = 1000 / this.fs;
    const shortGapMs = Math.max(120, dt * 8);
    for (let k = start; k < buffer.length; k++) {
      const s = buffer[k];
      if (!s || !Number.isFinite(s.i) || !Number.isFinite(s.v)) continue;
      const hasHwT = typeof s.hwT === 'number' && Number.isFinite(s.hwT);
      let tIn = hasHwT ? alignSharedHwTime(s.hwT as number, s.i) : s.i;
      if (!hasHwT && this.lastInT > 0) {
        const rawDt = tIn - this.lastInT;
        if (rawDt > dt * 0.5 && rawDt < dt * 1.8) {
          this.estDtMs = 0.96 * this.estDtMs + 0.04 * rawDt;
        }
      }
      const stepDt = hasHwT ? dt : this.estDtMs;
      let tOut: number;
      if (this.lastOutT === 0) {
        tOut = tIn;
      } else {
        const expected = this.lastOutT + stepDt;
        const delta = tIn - expected;
        if (delta < -shortGapMs || delta > 1500) {
          // Backwards clock jump or long disconnect (> 1.5 s): restart the strip cleanly.
          this.reset();
          tIn = hasHwT ? alignSharedHwTime(s.hwT as number, s.i) : s.i;
          tOut = tIn;
        } else if (delta > shortGapMs) {
          // Short BLE dropout (e.g., 1 dropped ~560 ms H10 packet): jump cleanly to true
          // hardware timestamp without wiping the 30 s ring or stretching RR intervals.
          tOut = tIn;
          this.inBlob = false;
        } else if (hasHwT) {
          // Crystal-timed Polar PMD samples: use shared hwT timeline directly (zero steady-state lag)
          tOut = tIn;
        } else {
          // Adaptive-period PLL for non-crystal streams
          tOut = expected + 0.05 * delta;
        }
      }
      this.lastInT = tIn;
      this.lastOutT = tOut;
      this.pushSample(tOut, s.v);
    }
    this.lastRef = buffer[buffer.length - 1];
    this.trim();
  }

  private pushSample(t: number, v: number) {
    if (!Number.isFinite(t) || !Number.isFinite(v)) return;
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
    let e = 0;
    while (e < this.edr.length && this.edr[e].t < cutoff) e++;
    if (e) this.edr.splice(0, e);
    const breathCutoff = this.t[this.t.length - 1] - BREATH_MS;
    let b = 0;
    while (b < this.breathBeats.length && this.breathBeats[b].t < breathCutoff) b++;
    if (b) this.breathBeats.splice(0, b);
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

    // Recover from amplitude drops (electrode shift, posture change). The noise level has to fall
    // too: a contact spike can leave it above every real QRS, and only new peaks would lower it.
    if (t - this.lastAnyBeatT > 2500) {
      this.spki *= 0.5;
      this.npki *= 0.5;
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
    let maxPos = -Infinity;
    let maxPosI = -1;
    let minNeg = Infinity;
    let minNegI = -1;
    for (let i = i0; i < i1; i++) {
      const v = this.ana[i];
      if (v > maxPos) {
        maxPos = v;
        maxPosI = i;
      }
      if (v < minNeg) {
        minNeg = v;
        minNegI = i;
      }
    }
    if (maxPosI < 0 || minNegI < 0) return;
    const domSign = maxPos >= -minNeg ? 1 : -1;
    const domI = domSign > 0 ? maxPosI : minNegI;
    const lockedI = this.qrsPolarity > 0 ? maxPosI : this.qrsPolarity < 0 ? minNegI : domI;
    const lockedAbs = this.qrsPolarity > 0 ? maxPos : this.qrsPolarity < 0 ? -minNeg : Math.max(maxPos, -minNeg);
    const oppAbs = this.qrsPolarity > 0 ? -minNeg : this.qrsPolarity < 0 ? maxPos : 0;
    const bestI = lockedI;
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

    // Lock dominant QRS polarity after initial 6 beats so deep S-waves never hijack R-peak fiducial
    if (this.qrsPolarity === 0) {
      this.polVotes += domSign;
      this.polCount++;
      if (this.polCount >= 6) {
        this.qrsPolarity = this.polVotes >= 0 ? 1 : -1;
        this.oppPolStreak = 0;
      }
    } else if (oppAbs > 1e-6 && lockedAbs < 0.35 * oppAbs) {
      if (++this.oppPolStreak >= 4) {
        this.qrsPolarity = domSign;
        this.oppPolStreak = 0;
      }
    } else {
      this.oppPolStreak = 0;
    }

    // Signed 3-point parabolic sub-sample refinement: preserves true apex geometry
    // even when adjacent Q/S deflections cross zero, eliminating 130 Hz quantization bias.
    const sgn = Math.sign(this.ana[bestI]) || 1;
    if (bestI > 0 && bestI < this.t.length - 1) {
      const ym = sgn * this.ana[bestI - 1];
      const y0 = sgn * this.ana[bestI];
      const yp = sgn * this.ana[bestI + 1];
      const den = ym - 2 * y0 + yp;
      if (den < 0) {
        const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (ym - yp)) / den));
        const step = delta >= 0 ? this.t[bestI + 1] - this.t[bestI] : this.t[bestI] - this.t[bestI - 1];
        if (step > 0 && step < 40) {
          rt = this.t[bestI] + delta * step;
        }
      }
    }

    // Single-lead Slope-Range EDR: max upward minus min downward QRS slope within ±50 ms.
    const edrStart = lowerBound(this.t, rt - 50);
    const edrEnd = Math.min(this.t.length - 2, lowerBound(this.t, rt + 50));
    let maxUp = -Infinity;
    let minDown = Infinity;
    for (let i = Math.max(1, edrStart); i <= edrEnd; i++) {
      const dtSec = (this.t[i + 1] - this.t[i - 1]) / 1000;
      if (dtSec <= 0 || dtSec > 0.05) continue;
      const slopeMvS = (this.ana[i + 1] - this.ana[i - 1]) / dtSec;
      if (slopeMvS > maxUp) maxUp = slopeMvS;
      if (slopeMvS < minDown) minDown = slopeMvS;
    }
    const slopeRange = Number.isFinite(maxUp) && Number.isFinite(minDown) ? maxUp - minDown : 0;

    // Local pre-QRS baseline (-90..-50 ms) for R-wave amplitude proxy.
    const baseStart = lowerBound(this.t, rt - 90);
    const baseEnd = lowerBound(this.t, rt - 50);
    let iso = 0;
    if (baseEnd > baseStart) {
      const seg = this.ana.slice(baseStart, baseEnd);
      iso = median(seg);
    }
    const rAmp = Math.abs(this.ana[bestI] - iso);

    const trueT = rt - this.anaGroupDelayMs;
    this.lastPeakT = rt;
    this.lastAnyBeatT = rt;
    const peak: RPeak = {
      t: rt,
      amp: this.ana[bestI],
      trueT,
      slopeRange,
      rAmp
    };
    this.peaks.push(peak);

    if (slopeRange > 0) {
      this.pushEdrSample(trueT, slopeRange, rAmp);
      this.pushBreathBeat(trueT, slopeRange, Math.sign(peak.amp) || 1);
    }

    if (this.onBeat) this.onBeat(peak);
  }

  private pushEdrSample(t: number, slopeRange: number, rAmp: number) {
    this.edr.push({ t, slopeRange, rAmp, normalized: 0 });
    const recent = this.edr.slice(-20);
    const med = median(recent.map(s => s.slopeRange));
    const mad = median(recent.map(s => Math.abs(s.slopeRange - med))) * 1.4826;
    const scale = mad > 1e-3 ? mad : Math.max(1, med * 0.1);
    this.edr[this.edr.length - 1].normalized = Math.max(-4, Math.min(4, (slopeRange - med) / scale));
  }

  /** Measure on the raw samples what breathing does to this beat. */
  private pushBreathBeat(rMs: number, steepness: number, sign: number) {
    const at = (ms: number) => lowerBound(this.t, rMs + ms);
    const from = at(PR_LEVEL_MS[0]);
    if (from < 1 || rMs + 80 > this.t[this.t.length - 1]) return;
    const level = median(this.raw.slice(from, at(PR_LEVEL_MS[1]) + 1));

    let top = at(-25);
    for (let i = top + 1; i <= at(25); i++) {
      if ((this.raw[i] - this.raw[top]) * sign > 0) top = i;
    }
    // The true top lies between two samples.
    const ym = this.raw[top - 1];
    const y0 = this.raw[top];
    const yp = this.raw[top + 1];
    const den = ym - 2 * y0 + yp;
    const shift = den * sign < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (ym - yp)) / den)) : 0;
    const height = (y0 - 0.25 * (ym - yp) * shift - level) * sign;

    let area = 0;
    for (let i = at(-60); i <= at(80); i++) area += (this.raw[i] - level) * sign;

    this.breathBeats.push({ t: rMs, height, area, level, steepness });
  }

  /**
   * Export clean, sub-millisecond parabolic RR intervals directly from raw 130 Hz ECG
   * (bypasses BLE Heart Rate Service buffering and 1/1024 s quantization).
   */
  getRecentRrIntervals(maxCount = 60): { t: number; rrMs: number }[] {
    const out: { t: number; rrMs: number }[] = [];
    const start = Math.max(1, this.peaks.length - maxCount);
    for (let i = start; i < this.peaks.length; i++) {
      const tPrev = this.peaks[i - 1].trueT ?? this.peaks[i - 1].t;
      const tCurr = this.peaks[i].trueT ?? this.peaks[i].t;
      const rr = tCurr - tPrev;
      if (rr >= 270 && rr <= 2200) {
        out.push({ t: tCurr, rrMs: rr });
      }
    }
    return out;
  }

  getQtHistory(): { qt: number[]; rr: number[] } {
    return {
      qt: this.qtHistory.map(h => h.qt),
      rr: this.qtHistory.map(h => h.rr)
    };
  }

  /**
   * Predict the upcoming beat's ec-Systole (R + 180..320 ms, baroreceptor-active)
   * and ec-Diastole (R + 450 ms..nextR - 50 ms, baroreceptor-quiet) windows
   * to compensate for BLE packet latency in cardiac-phase-gated labs.
   */
  getPhasePrediction(nowMs?: number): CardiacPhasePrediction | null {
    if (this.peaks.length < 4) return null;
    const recentPeaks = this.peaks.slice(-9);
    const rrs: number[] = [];
    for (let i = 1; i < recentPeaks.length; i++) {
      const a = recentPeaks[i - 1].trueT ?? recentPeaks[i - 1].t;
      const b = recentPeaks[i].trueT ?? recentPeaks[i].t;
      const rr = b - a;
      if (rr >= 300 && rr <= 2000) rrs.push(rr);
    }
    if (rrs.length < 3) return null;

    // Median + recency blend resists single ectopic jumps while tracking respiratory sinus arrhythmia.
    const medRr = median(rrs);
    const lastRr = rrs[rrs.length - 1];
    const expectedRrMs = 0.65 * medRr + 0.35 * lastRr;

    const mad = median(rrs.map(v => Math.abs(v - medRr))) * 1.4826;
    const relJitter = mad / Math.max(300, medRr);
    const confidence = Math.max(0, Math.min(1, 1 - relJitter * 5));

    const lastPeak = recentPeaks[recentPeaks.length - 1];
    const lastRMs = lastPeak.trueT ?? lastPeak.t;
    const refNow = nowMs ?? (this.t.length > 0 ? this.t[this.t.length - 1] : lastRMs);

    // Roll forward by integer expected cycles if BLE transport latency pushed nowMs past lastRMs.
    let predictedNextRMs = lastRMs + expectedRrMs;
    let steps = 0;
    while (predictedNextRMs < refNow + 40 && steps < 4) {
      predictedNextRMs += expectedRrMs;
      steps++;
    }

    const systoleStart = predictedNextRMs + 180;
    const systoleEnd = predictedNextRMs + 320;
    const diastoleStart = predictedNextRMs + 450;
    const diastoleEnd = Math.max(diastoleStart + 40, predictedNextRMs + expectedRrMs - 50);

    return {
      lastRMs,
      predictedNextRMs,
      expectedRrMs,
      systoleWindowMs: [systoleStart, systoleEnd],
      diastoleWindowMs: [diastoleStart, diastoleEnd],
      confidence
    };
  }

  snapshot(): EcgStripData {
    return {
      t: this.t.slice(),
      raw: this.raw.slice(),
      disp: this.disp.slice(),
      ana: this.ana.slice(),
      peaks: this.peaks.slice(),
      edr: this.edr.slice()
    };
  }

  /**
   * The raw strip filtered forward and then backward, so every wave keeps its place and shape.
   * The live filters cannot do that: they push the T wave about 90 ms late and bend it.
   */
  private undistorted(): number[] {
    const out = this.raw.slice();
    for (let pass = 0; pass < 2; pass++) {
      const stages: Biquad[] = [];
      if (40 < this.fs * 0.45) stages.push(Biquad.lowpass(40, this.fs));
      if (this.notch > 0 && this.notch < this.fs * 0.49) stages.push(Biquad.notch(this.notch, this.fs));
      const chain = new FilterChain(stages);
      const start = out[0];
      for (let i = 0; i < out.length; i++) out[i] = chain.process(out[i] - start) + start;
      out.reverse();
    }
    return out;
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
    const clean = quality.level === 'NO_SIGNAL' ? [] : this.undistorted();
    const beats = this.peaks.map(p => ({ ...p, t: p.trueT ?? p.t }));
    const template = clean.length > 0 ? buildTemplate(this.t, clean, beats) : null;

    let qrsMs: number | null = null;
    let prMs: number | null = null;
    let qtMs: number | null = null;
    let qtcB: number | null = null;
    let qtcF: number | null = null;
    let qtvi: number | null = null;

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
        qtvi = estimateQtvi(this.t, clean, beats, template, this.qtHistory);
      }
    }

    const edr = computeEdrState(this.edr, this.peaks, this.breathBeats);
    const phasePrediction = stale ? null : this.getPhasePrediction();

    return {
      hrBpm: rrMs && !stale ? 60000 / rrMs : null,
      rrMs: stale ? null : rrMs,
      qrsMs,
      prMs,
      qtMs,
      qtcBazett: qtcB,
      qtcFridericia: qtcF,
      qtvi,
      edr,
      phasePrediction,
      filterGroupDelayMs: this.anaGroupDelayMs,
      template,
      quality,
      fs: this.fs
    };
  }
}

// ---------------------------------------------------------------------------
// ECG-derived breathing: fused rate, slope-range phase
// ---------------------------------------------------------------------------

function computeEdrState(edr: EdrSample[], peaks: readonly RPeak[], breathBeats: readonly BreathBeat[]): EdrState {
  const empty: EdrState = {
    breathingRateBpm: null,
    breathingHz: null,
    phaseRad: null,
    isExhaling: null,
    confidence: 0,
    samples: edr.slice(-60)
  };
  if (edr.length < 8) return empty;

  const t0 = edr[0].t;
  const tEnd = edr[edr.length - 1].t;
  const spanSec = (tEnd - t0) / 1000;
  if (spanSec < 8) return empty;

  // Resample slope-range series onto a uniform 4 Hz grid via linear interpolation.
  const fs = 4;
  const dt = 1000 / fs;
  const n = Math.min(120, Math.floor((tEnd - t0) / dt) + 1);
  if (n < 32) return empty;
  const startT = tEnd - (n - 1) * dt;

  const ts = edr.map(s => s.t);
  const vs = edr.map(s => s.slopeRange);
  const grid: number[] = new Array(n);
  let mean = 0;
  for (let k = 0; k < n; k++) {
    const val = interpAt(ts, vs, startT + k * dt) ?? vs[vs.length - 1];
    grid[k] = val;
    mean += val;
  }
  mean /= n;

  // Zero-phase forward-backward bandpass 0.06 - 0.50 Hz (zero group-delay distortion at sample tEnd).
  const centered = grid.map(v => v - mean);
  const pad = Math.min(16, n - 1);
  const bpFwd = new FilterChain([Biquad.highpass(0.06, fs), Biquad.lowpass(0.5, fs)]);
  for (let k = pad; k >= 1; k--) bpFwd.process(2 * centered[0] - centered[k]);
  const fwd: number[] = new Array(n);
  for (let k = 0; k < n; k++) fwd[k] = bpFwd.process(centered[k]);

  const bpRev = new FilterChain([Biquad.highpass(0.06, fs), Biquad.lowpass(0.5, fs)]);
  for (let k = pad; k >= 1; k--) bpRev.process(2 * fwd[n - 1] - fwd[n - 1 - k]);
  const filt: number[] = new Array(n);
  for (let k = n - 1; k >= 0; k--) filt[k] = bpRev.process(fwd[k]);

  const skip = Math.min(8, Math.floor(n / 4));
  const seg = filt.slice(skip);
  const m = seg.length;

  // Polarity-anchor +seg to lung inspiration via physiological RSA (inspiration shortens RR):
  // neutralizes Lead-I QRS slope inversion relative to Lead-II straps.
  if (peaks.length >= 6) {
    const rTs: number[] = [];
    const rVals: number[] = [];
    for (let i = 1; i < peaks.length; i++) {
      const rr = peaks[i].t - peaks[i - 1].t;
      if (rr >= 300 && rr <= 2200) {
        rTs.push(peaks[i].t);
        rVals.push(rr);
      }
    }
    if (rTs.length >= 4) {
      let cov = 0;
      let rrSum = 0;
      const rrGrid: number[] = new Array(m);
      for (let i = 0; i < m; i++) {
        const ti = startT + (skip + i) * dt;
        const rv = interpAt(rTs, rVals, ti) ?? rVals[rVals.length - 1];
        rrGrid[i] = rv;
        rrSum += rv;
      }
      const rrMean = rrSum / m;
      for (let i = 0; i < m; i++) {
        cov += seg[i] * -(rrGrid[i] - rrMean);
      }
      if (cov < -1e-4) {
        for (let i = 0; i < m; i++) seg[i] = -seg[i];
      }
    }
  }
  let segMean = 0;
  for (let i = 0; i < m; i++) segMean += seg[i];
  segMean /= m;
  let energy = 0;
  for (let i = 0; i < m; i++) {
    seg[i] -= segMean;
    energy += seg[i] * seg[i];
  }
  if (energy <= 1e-9) return empty;

  const breath = estimateBreathing(breathBeats);
  let phaseRad: number | null = null;
  let isExhaling: boolean | null = null;
  // The 4 Hz series above is low-passed at 0.5 Hz, so its phase is only valid up to 30 breaths/min.
  if (breath && breath.hz <= 0.5) {
    // Instantaneous forward-advancing phase from filtered value and negative derivative.
    const xNow = seg[m - 1];
    const dxNow = (seg[m - 1] - seg[m - 2]) * fs;
    phaseRad = Math.atan2(-dxNow / (2 * Math.PI * breath.hz), xNow);
    isExhaling = dxNow < 0;
  }

  return {
    breathingRateBpm: breath ? breath.hz * 60 : null,
    breathingHz: breath?.hz ?? null,
    phaseRad,
    isExhaling,
    confidence: breath?.confidence ?? 0,
    samples: edr.slice(-60)
  };
}

// ---------------------------------------------------------------------------
// Exploratory Beat-to-Beat QT Variability Index (QTVI)
// ---------------------------------------------------------------------------

function estimateQtvi(
  t: number[],
  v: number[],
  peaks: RPeak[],
  template: BeatTemplate,
  qtHistory: { peakT: number; qt: number; rr: number }[]
): number | null {
  const { qrsOnset, qrsOffset, tPeak, tEnd } = template.fid;
  if (qrsOnset === null || tPeak === null || tEnd === null) return null;
  if (peaks.length < 4 || t.length < 20) return null;
  const tplQt = tEnd - qrsOnset;
  if (tplQt < 180 || tplQt > 640) return null;

  const firstT = t[0];
  const lastT = t[t.length - 1];
  const usable = peaks.filter(p => p.t - 120 >= firstT && p.t + 600 <= lastT).slice(-20);
  if (usable.length < 2) return null;

  // Berger (1997) / Baumert (2016) ST-T template time-stretching: normalize template ST-T segment
  const stStart = Math.max(40, (qrsOffset ?? 40) + 16);
  const stEnd = Math.min(POST_MS - 20, tEnd + 24);
  if (stEnd - stStart < 60) return null;

  const tauGrid: number[] = [];
  for (let tau = stStart; tau <= stEnd; tau += 8) tauGrid.push(tau);
  if (tauGrid.length < 6) return null;

  const sign = median(usable.map(p => p.amp)) >= 0 ? 1 : -1;
  const tplVec = new Float64Array(tauGrid.length);
  let tplMean = 0;
  for (let k = 0; k < tauGrid.length; k++) {
    const tv = valueAt(template.offsets, template.values, tauGrid[k]);
    tplVec[k] = tv;
    tplMean += tv;
  }
  tplMean /= tauGrid.length;
  let tplVar = 0;
  for (let k = 0; k < tauGrid.length; k++) {
    tplVec[k] -= tplMean;
    tplVar += tplVec[k] * tplVec[k];
  }
  const tplNorm = Math.sqrt(tplVar);
  if (!(tplNorm > 1e-4)) return null;
  for (let k = 0; k < tauGrid.length; k++) tplVec[k] /= tplNorm;

  const alphaLo = 0.78;
  const alphaHi = 1.24;
  const alphaStep = 0.02;
  const nAlphas = Math.round((alphaHi - alphaLo) / alphaStep) + 1;
  const sses = new Float64Array(nAlphas);
  const beatVec = new Float64Array(tauGrid.length);
  const lastRecordedT = qtHistory.length > 0 ? qtHistory[qtHistory.length - 1].peakT : -Infinity;

  for (let b = 1; b < usable.length; b++) {
    const pT = usable[b].t;
    if (pT <= lastRecordedT + 50) continue;
    const rr = pT - usable[b - 1].t;
    if (rr < 250 || rr > 2200) continue;

    let bestAi = -1;
    let bestSse = Infinity;
    for (let ai = 0; ai < nAlphas; ai++) {
      const alpha = alphaLo + ai * alphaStep;
      let bm = 0;
      let valid = true;
      for (let k = 0; k < tauGrid.length; k++) {
        const offset = qrsOnset + alpha * (tauGrid[k] - qrsOnset);
        const rawVal = interpAt(t, v, pT + offset);
        if (rawVal === null) {
          valid = false;
          break;
        }
        const sv = rawVal * sign;
        beatVec[k] = sv;
        bm += sv;
      }
      if (!valid) {
        sses[ai] = Infinity;
        continue;
      }
      bm /= tauGrid.length;
      let bVar = 0;
      for (let k = 0; k < tauGrid.length; k++) {
        beatVec[k] -= bm;
        bVar += beatVec[k] * beatVec[k];
      }
      const bNorm = Math.sqrt(bVar);
      if (!(bNorm > 1e-4)) {
        sses[ai] = Infinity;
        continue;
      }
      let sse = 0;
      for (let k = 0; k < tauGrid.length; k++) {
        const d = beatVec[k] / bNorm - tplVec[k];
        sse += d * d;
      }
      sses[ai] = sse;
      if (sse < bestSse) {
        bestSse = sse;
        bestAi = ai;
      }
    }

    if (bestAi < 0 || !Number.isFinite(bestSse) || bestSse > 0.85) continue;
    let alphaBest = alphaLo + bestAi * alphaStep;
    if (bestAi > 0 && bestAi < nAlphas - 1) {
      const ym = sses[bestAi - 1];
      const y0 = sses[bestAi];
      const yp = sses[bestAi + 1];
      if (Number.isFinite(ym) && Number.isFinite(yp)) {
        const den = ym - 2 * y0 + yp;
        if (den > 1e-9) {
          const frac = Math.max(-0.5, Math.min(0.5, (0.5 * (ym - yp)) / den));
          alphaBest += frac * alphaStep;
        }
      }
    }
    const qt = alphaBest * tplQt;
    if (qt >= 200 && qt <= 640) {
      qtHistory.push({ peakT: pT, qt, rr });
      if (qtHistory.length > 128) qtHistory.shift();
    }
  }

  // Delegate strictly to the unified 60-beat Berger QTVI estimator
  const res = computeQtvi(
    qtHistory.map(h => h.qt),
    qtHistory.map(h => h.rr)
  );
  return res.ready ? res.qtvi : null;
}

// ---------------------------------------------------------------------------
// Median beat template + fiducials
// ---------------------------------------------------------------------------

const PRE_MS = 320;
const POST_MS = 600;
const STEP_MS = 2;

export function buildTemplate(t: number[], v: number[], peaks: RPeak[]): BeatTemplate | null {
  if (t.length < 10 || peaks.length < 4) return null;
  const firstT = Math.max(t[0], t[t.length - 1] - TEMPLATE_WINDOW_MS);
  const lastT = t[t.length - 1];
  const usable = peaks
    .filter(p => p.t - PRE_MS >= firstT && p.t + POST_MS <= lastT)
    .slice(-TEMPLATE_MAX_BEATS);
  if (usable.length < 3) return null;

  // Polarity: align to the dominant R direction.
  const sign = median(usable.map(p => p.amp)) >= 0 ? 1 : -1;

  const offsets: number[] = [];
  for (let o = -PRE_MS; o <= POST_MS; o += STEP_MS) offsets.push(o);
  const values: number[] = new Array(offsets.length);
  const col: number[] = new Array(usable.length);
  // Each beat is measured from its own baseline, so drift between beats cannot smear the average.
  const levels = usable.map(p =>
    median(v.slice(lowerBound(t, p.t + PR_LEVEL_MS[0]), lowerBound(t, p.t + PR_LEVEL_MS[1]) + 1))
  );
  for (let k = 0; k < offsets.length; k++) {
    let m = 0;
    for (let b = 0; b < usable.length; b++) {
      const val = cubicAt(t, v, usable[b].t + offsets[k]);
      if (val !== null) col[m++] = (val - levels[b]) * sign;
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
  const slope = (i: number, reach = 1) =>
    (values[Math.min(values.length - 1, i + reach)] - values[Math.max(0, i - reach)]) / (2 * reach * STEP_MS);

  // Max absolute slope inside the QRS (±60 ms)
  let maxSlope = 0;
  for (let i = idxOf(offsets, -60); i <= idxOf(offsets, 60); i++) maxSlope = Math.max(maxSlope, Math.abs(slope(i)));
  const flat = maxSlope * 0.08;
  const sustain = 4; // 8 ms of flatness

  // Provisional PR-segment baseline so a flat Q/S trough is never mistaken for onset/offset.
  const prSeg: number[] = [];
  for (let i = idxOf(offsets, PR_LEVEL_MS[0]); i <= idxOf(offsets, PR_LEVEL_MS[1]); i++) prSeg.push(values[i]);
  const base = median(prSeg);
  const rAmp0 = Math.max(1e-6, Math.abs(values[iR] - base));

  let qrsOnset: number | null = null;
  for (let i = iR, run = 0; i >= idxOf(offsets, -160); i--) {
    // Tight enough that the bottom of a small Q wave does not pass for the baseline.
    const ok = Math.abs(slope(i)) < flat && Math.abs(values[i] - base) < rAmp0 * 0.05;
    run = ok ? run + 1 : 0;
    if (run >= sustain) {
      qrsOnset = offsets[i + sustain - 1];
      break;
    }
  }
  let qrsOffset: number | null = null;
  for (let i = iR, run = 0; i <= idxOf(offsets, 180); i++) {
    const ok = Math.abs(slope(i)) < flat && Math.abs(values[i] - base) < rAmp0 * 0.08;
    run = ok ? run + 1 : 0;
    if (run >= sustain) {
      qrsOffset = offsets[i - sustain + 1];
      break;
    }
  }
  if (qrsOnset === null || qrsOffset === null) {
    return { pOnset: null, pPeak: null, qrsOnset, qrsOffset, tPeak: null, tEnd: null };
  }

  // T wave: largest deflection from the baseline between J+50 ms and ~0.6 RR
  const tFrom = qrsOffset + 50;
  const tTo = Math.min(POST_MS - 20, Math.max(tFrom + 80, rrMs * 0.62));
  let tPeak: number | null = null;
  let tAmp = 0;
  for (let i = idxOf(offsets, tFrom); i <= idxOf(offsets, tTo); i++) {
    const a = Math.abs(values[i] - base);
    if (a > tAmp) {
      tAmp = a;
      tPeak = offsets[i];
    }
  }
  let tEnd: number | null = null;
  if (tPeak !== null && tAmp > Math.max(0.03, rAmp0 * 0.04)) {
    // Tangent method: the steepest part of the falling limb, extended to the baseline. The search
    // stops short of the next beat, whose far steeper QRS would otherwise win at a fast heart rate.
    const sgn = Math.sign(valueAt(offsets, values, tPeak) - base) || 1;
    const nextBeat = rrMs + qrsOnset;
    let best = 0;
    let bestI = -1;
    for (let i = idxOf(offsets, tPeak); i <= idxOf(offsets, Math.min(POST_MS - 4, tPeak + 140, nextBeat - 40)); i++) {
      const s = -slope(i, 5) * sgn;
      if (s > best) {
        best = s;
        bestI = i;
      }
    }
    if (bestI >= 0) {
      const end = offsets[bestI] + Math.max(0, (values[bestI] - base) * sgn) / best;
      if (end > tPeak && end < Math.min(POST_MS, nextBeat)) tEnd = end;
    }
  }

  // P wave: largest deflection 50-280 ms before QRS onset, but after the previous beat's T wave
  const pFrom = Math.max(qrsOnset - 280, tEnd !== null ? tEnd - rrMs + 20 : -PRE_MS);
  let pPeak: number | null = null;
  let pAmp = 0;
  for (let i = idxOf(offsets, pFrom); i <= idxOf(offsets, qrsOnset - 50); i++) {
    const a = Math.abs(values[i] - base);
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
    if (pRel > Math.max(0.03, rAmp0 * 0.04)) {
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
