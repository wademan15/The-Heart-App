import type { TWAMetrics } from '../types';
import { StrapFilterUndo } from './strapFilter.ts';

/**
 * Single-lead T-wave alternans analyzer (research telemetry, not a diagnostic).
 *
 * The app's beat notifications come from BLE heart-rate packets, which are not
 * aligned to the ECG, so this analyzer finds its own R peaks in the raw stream
 * and works in sample-index time (packet receive timestamps jitter by tens of
 * milliseconds; the sample clock does not).
 *
 * Per beat:
 *  1. R peak located with sub-sample (parabolic) refinement.
 *  2. Isoelectric knot = mean of the PR segment (R-95 … R-55 ms).
 *  3. The ST-T segment (R+60 … R+520 ms, 10 ms grid) is resampled relative to the
 *     refined R position and referenced to a straight line drawn between this
 *     beat's PR knot and the next beat's PR knot (removes baseline wander).
 *  4. The beat is rejected if the RR before and after it differ by more than
 *     20 % (ectopy and the beats around it; smooth respiratory swings pass), if
 *     either RR is far from the running median, if R amplitude, baseline
 *     jump or segment amplitude is implausible, or if its ST-T shape is an
 *     outlier against the recent median beat.
 *
 * Parity is carried by an absolute beat counter, so rejected beats still advance
 * the A/B phase. A single missed beat (RR ≈ 2× median) advances it twice. A
 * longer gap means the phase is unknown, so the window is cleared and re-locked.
 *
 * Estimates over the last 64 beat slots:
 *  - Even and odd templates = median-clipped averages of the accepted beats
 *    (each time point clipped to its parity median ± 3.5 robust SDs, then averaged).
 *  - ΔV = max |even − odd| inside the ST-T window (full even–odd difference,
 *    the same convention as the Modified Moving Average method).
 *  - Noise floor = the identical estimator run with the beats weighted by a
 *    cosine at 0.36–0.47 cycles/beat instead of the 0.5 cycles/beat ABAB
 *    pattern. Those weights are orthogonal to true alternans and sit above the
 *    respiratory band, so they measure what the max-|Δ| statistic reads from
 *    noise alone (it is always > 0).
 *  - K = (ΔV − mean surrogate) / SD surrogate.
 *  - Noise clears any single bar now and then (K ≥ 3 about once in 90 looks), so a
 *    pattern counts only when K ≥ 4 and ΔV ≥ 2 x noise, with the same sign and place,
 *    for 16 more beats. That rule gave no false pattern in 100 ten-minute noise runs
 *    and still finds 10 µV.
 *  - When the R waves alternate along with the T waves, the whole beat is swinging
 *    (a breath or movement every second beat), and that is reported instead.
 *  - MMA ΔV = Nearing & Verrier modified moving average (1/8 update, step
 *    limited to ±32 µV per beat), reported as a secondary smoothed value.
 */

const GRID_START_MS = 60;
const GRID_STEP_MS = 10;
const GRID_N = 55; // 60 … 600 ms after R (prevents clipping QTc > 430 ms at lower HRs)
const WIN_START_MS = 90; // after the S wave / J point
const SLOTS = 64;
export const PATTERN_K = 4;
const PATTERN_RATIO = 2;
/** A pattern already proven is only let go once it falls under this. */
const RELEASE_K = 3;
export const PATTERN_HOLD_BEATS = 16;
const MIN_PER_PARITY = 12;
const RING = 8192;
const SURROGATE_BINS = [23, 24, 25, 26, 27, 28, 29, 30]; // of 64 → 0.36–0.47 cycles/beat
const SURROGATE_PHASES = [0.3, 0.3 + Math.PI / 2];
const KNOWN_RATES = [50, 125, 130, 250, 256, 500, 512];
const TREND_EVERY_MS = 5000;
const TREND_MAX = 72;

/** Lightweight RBJ biquad (transposed direct form II) for pre-resampling mains notch + anti-alias LPF. */
class TwaBiquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  static lowpass(f: number, fs: number, q = Math.SQRT1_2): TwaBiquad {
    const bq = new TwaBiquad();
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

  static notch(f: number, fs: number, q = 8): TwaBiquad {
    const bq = new TwaBiquad();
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

/** Full-height T waves (strap filter undone), then anti-alias (<= 35 Hz) and 50/60 Hz mains notches. */
class TwaPreFilter {
  private stages: { process(x: number): number }[];
  constructor(fs: number) {
    const stages: { process(x: number): number }[] = [new StrapFilterUndo(fs)];
    const lpfHz = Math.min(35, fs * 0.42);
    if (lpfHz > 5 && lpfHz < fs * 0.48) {
      stages.push(TwaBiquad.lowpass(lpfHz, fs));
    }
    if (50 < fs * 0.48) stages.push(TwaBiquad.notch(50, fs, 8));
    if (60 < fs * 0.48) stages.push(TwaBiquad.notch(60, fs, 8));
    this.stages = stages;
  }
  process(x: number): number {
    let y = x;
    for (let i = 0; i < this.stages.length; i++) y = this.stages[i].process(y);
    return y;
  }
}

type RejectReason = 'rhythm' | 'amplitude' | 'wander' | 'artifact' | 'morphology';

interface Detection {
  pos: number; // fractional absolute sample index of the R peak
  amp: number; // |R − local median| in mV
  knot: number; // PR isoelectric level in mV
  knotPos: number;
  idx: number; // absolute beat number (parity carrier)
}

interface Beat {
  idx: number;
  x: Float32Array; // µV on the grid, NaN where not covered
  r: number; // R height in mV
}

const median = (values: number[]): number => {
  const n = values.length;
  if (n === 0) return NaN;
  const s = values.slice().sort((a, b) => a - b);
  const m = n >> 1;
  return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const emptyTwaMetrics = (): TWAMetrics => ({
  alternansVolts: 0,
  riskScore: 0,
  beatParity: 'ODD',
  status: 'NO_ECG',
  verdict: 'NONE',
  confidence: 'NONE',
  deltaUv: 0,
  noiseUv: 0,
  kScore: 0,
  mmaUv: 0,
  validBeats: 0,
  rejectRate: 0,
  progress: 0
});

export class TwaAnalyzer {
  // Raw + anti-aliased/mains-notched sample rings, addressed by absolute sample index
  private rawRing = new Float64Array(RING);
  private ring = new Float64Array(RING);
  private preFilter: TwaPreFilter | null = null;
  private dcOffset: number | null = null;
  private n = 0;

  // Sample-clock state
  private fs = 0;
  private fixedRate = 0;
  private tFirst = 0;
  private lastT = 0;
  private lastWall = 0;
  private fsChecked = false;
  private blockMinDrift = Infinity;
  private prevBlockDrift = NaN;
  private blockEnd = 0;

  // R detector
  private detFrom = 0; // next sample index the detector will consume
  private diffRing = new Float64Array(512);
  private integ = 0;
  private spk = 0;
  private warmEnd = 0;
  private warmMax = 0;
  private inCand = false;
  private candStart = 0;
  private candMax = 0;
  private candMaxIdx = 0;
  private lastDetIdx = 0;
  private polAcc = 0;
  private polCount = 0;
  private polarity = 0;

  // Beat bookkeeping
  private dets: Detection[] = [];
  private beatIdx = 0;
  private rrHist: number[] = [];
  private ampHist: number[] = [];
  private beats: Beat[] = [];
  private rmsHist: number[] = [];
  private morphStreak = 0;
  private outcomes: boolean[] = [];
  private rejectCounts: Record<RejectReason, number> = {
    rhythm: 0,
    amplitude: 0,
    wander: 0,
    artifact: 0,
    morphology: 0
  };
  private mma: [Float32Array | null, Float32Array | null] = [null, null];
  private mmaCount: [number, number] = [0, 0];
  private finalized = 0;
  private computedAt = -1;
  /** The pattern being watched: since which beat, which way round, and where in the T wave. */
  private pattern: { from: number; sign: number; at: number; proven: boolean } | null = null;

  private trend: { d: number; n: number; t: number }[] = [];
  private lastTrendT = 0;
  private cached: TWAMetrics = emptyTwaMetrics();

  // ---------------------------------------------------------------- stream

  processSample(mv: number, t: number) {
    if (!Number.isFinite(mv) || !Number.isFinite(t)) return;
    this.lastWall = t;

    if (this.n > 0) {
      const gapMs = t - this.lastT;
      if (gapMs < -200 || gapMs > 1600) {
        this.resetStream();
      } else if (this.fs > 0 && gapMs > 200) {
        // Bridge single dropped Polar H10 PMD packets (<1.6s) with NaN slots so 64-beat parity survives
        const missing = Math.min(Math.round(1.6 * this.fs), Math.max(0, Math.round((gapMs * this.fs) / 1000) - 1));
        for (let m = 0; m < missing; m++) {
          const gSlot = this.n % RING;
          this.rawRing[gSlot] = NaN;
          this.ring[gSlot] = NaN;
          this.n++;
        }
        this.detFrom = this.n;
        this.inCand = false;
        this.diffRing.fill(0);
        this.integ = 0;
        this.blockMinDrift = Infinity;
      }
    }
    if (this.n === 0) {
      this.tFirst = t;
      this.dcOffset = mv;
    }
    this.lastT = t;
    const slot = this.n % RING;
    this.rawRing[slot] = mv;
    const centered = mv - (this.dcOffset ?? 0);
    this.ring[slot] = this.preFilter ? this.preFilter.process(centered) : centered;
    this.n++;

    if (this.fs === 0 && this.fixedRate > 0) {
      this.lockRate(this.fixedRate);
    } else if (this.fs === 0) {
      const span = t - this.tFirst;
      if (span < 3000 || this.n < 100) return;
      const est = ((this.n - 1) / span) * 1000;
      if (!(est > 30 && est < 1100) || this.n > RING - 64) {
        this.resetStream();
        return;
      }
      let snapped = est;
      for (const r of KNOWN_RATES) if (Math.abs(est / r - 1) < 0.06) snapped = r;
      this.lockRate(snapped);
      this.fsChecked = snapped !== est;
    } else if (this.fixedRate === 0) {
      // Lost-packet watchdog (0.9 s cadence): timestamps running ahead of the sample clock by a
      // sudden step means samples went missing, so beat timing can't be trusted.
      const drift = t - this.tFirst - ((this.n - 1) * 1000) / this.fs;
      if (drift < this.blockMinDrift) this.blockMinDrift = drift;
      if (this.n >= this.blockEnd) {
        const jump = this.blockMinDrift - this.prevBlockDrift;
        this.prevBlockDrift = this.blockMinDrift;
        this.blockMinDrift = Infinity;
        this.blockEnd = this.n + Math.max(10, Math.round(0.9 * this.fs));
        if (Number.isFinite(jump) && Math.abs(jump) > 250) {
          this.resetStream();
          return;
        }
      }
      // An unrecognised sample rate estimated from 3 s is re-checked at 12 s
      if (!this.fsChecked && t - this.tFirst > 12000) {
        const est = ((this.n - 1) / (t - this.tFirst)) * 1000;
        if (Math.abs(est / this.fs - 1) > 0.03) {
          this.resetStream();
          return;
        }
        this.fsChecked = true;
      }
    }

    while (this.detFrom < this.n) this.detect(this.detFrom++);
  }

  /**
   * Fix the sample rate instead of estimating it from timestamps (0 = estimate).
   * The built-in simulator generates 50 samples per simulated second but its
   * timer can run slow under load, so its wall-clock timestamps are not a clock.
   */
  setFixedRate(rate: number) {
    if (rate === this.fixedRate) return;
    this.fixedRate = rate;
    this.resetStream();
  }

  private lockRate(rate: number) {
    this.fs = rate;
    this.fsChecked = true;
    // Build anti-alias (<= 35 Hz) + 50/60 Hz mains notch chain and backfill buffered samples
    this.preFilter = new TwaPreFilter(rate);
    const startIdx = Math.max(0, this.n - RING);
    const dc = this.dcOffset ?? 0;
    for (let k = startIdx; k < this.n; k++) {
      this.ring[k % RING] = this.preFilter.process(this.rawRing[k % RING] - dc);
    }
    this.detFrom = Math.max(1, Math.round(0.02 * rate) + 1);
    this.warmEnd = Math.round(2 * rate);
    this.blockEnd = this.n + Math.max(10, Math.round(0.9 * rate));
  }

  private resetStream() {
    this.n = 0;
    this.fs = 0;
    this.preFilter = null;
    this.dcOffset = null;
    this.fsChecked = false;
    this.blockMinDrift = Infinity;
    this.prevBlockDrift = NaN;
    this.detFrom = 0;
    this.diffRing.fill(0);
    this.integ = 0;
    this.spk = 0;
    this.warmMax = 0;
    this.inCand = false;
    this.lastDetIdx = 0;
    this.polAcc = 0;
    this.polCount = 0;
    this.polarity = 0;
    this.dets = [];
    this.rrHist = [];
    this.ampHist = [];
    this.outcomes = [];
    this.relock();
  }

  /** Alternans phase is no longer known: drop everything that depends on parity. */
  private relock() {
    this.beats = [];
    this.rmsHist = [];
    this.morphStreak = 0;
    this.mma = [null, null];
    this.mmaCount = [0, 0];
    this.computedAt = -1;
    this.pattern = null;
  }

  private v(i: number): number {
    return this.ring[i % RING];
  }

  /** 4-point Catmull-Rom cubic interpolation at fractional sample index (linear fallback at boundaries). */
  private at(pos: number): number {
    const i = Math.floor(pos);
    const minValid = Math.max(0, this.n - RING + 1);
    if (i < minValid || i + 1 >= this.n) return NaN;
    const p1 = this.v(i);
    const p2 = this.v(i + 1);
    if (!Number.isFinite(p1) || !Number.isFinite(p2)) return NaN;
    const f = pos - i;
    if (i - 1 >= minValid && i + 2 < this.n) {
      const p0 = this.v(i - 1);
      const p3 = this.v(i + 2);
      if (Number.isFinite(p0) && Number.isFinite(p3)) {
        const f2 = f * f;
        const f3 = f2 * f;
        return (
          0.5 *
          (2 * p1 +
            (-p0 + p2) * f +
            (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 +
            (-p0 + 3 * p1 - 3 * p2 + p3) * f3)
        );
      }
    }
    return p1 + (p2 - p1) * f;
  }

  // -------------------------------------------------------------- detector

  private detect(i: number) {
    const fs = this.fs;
    const d = Math.max(1, Math.round(0.015 * fs));
    const w = Math.min(500, Math.max(2, Math.round(0.08 * fs)));
    if (i < d) return;

    const slot = i % w;
    const diff = this.v(i) - this.v(i - d);
    if (!Number.isFinite(diff)) {
      this.integ = Math.max(0, this.integ - this.diffRing[slot]);
      this.diffRing[slot] = 0;
      return;
    }
    const sq = diff * diff;
    this.integ += sq - this.diffRing[slot];
    this.diffRing[slot] = sq;
    const I = this.integ;

    if (i < this.warmEnd) {
      if (I > this.warmMax) this.warmMax = I;
      this.lastDetIdx = i;
      return;
    }
    if (this.spk === 0) this.spk = this.warmMax > 0 ? this.warmMax : 1e-12;

    // No beat for 2 s: the threshold is probably stuck high after an artifact
    if (!this.inCand && i - this.lastDetIdx > 2 * fs) {
      this.spk *= 0.5;
      this.lastDetIdx = i - Math.round(fs);
    }

    const thr = 0.3 * this.spk;
    const lastPos = this.dets.length ? this.dets[this.dets.length - 1].pos : -Infinity;

    if (!this.inCand) {
      if (I > thr && i - lastPos > 0.25 * fs) {
        this.inCand = true;
        this.candStart = i;
        this.candMax = I;
        this.candMaxIdx = i;
      }
      return;
    }

    if (I > this.candMax) {
      this.candMax = I;
      this.candMaxIdx = i;
    }
    if (I >= 0.5 * thr && i - this.candStart <= 0.2 * fs) return;
    this.inCand = false;

    // The integrator peaks as its window finishes covering the QRS, so the
    // R peak lies within one window length before that maximum.
    const from = Math.max(this.n - RING + 1, this.candMaxIdx - w - d - 1, 1);
    const to = Math.min(this.candMaxIdx, this.n - 2);
    if (to <= from) return;
    const pad = Math.round(0.1 * fs);
    const local: number[] = [];
    for (let k = Math.max(this.n - RING + 1, from - pad, 0); k <= Math.min(this.n - 1, to + pad); k++) {
      const vk = this.v(k);
      if (Number.isFinite(vk)) local.push(vk);
    }
    if (local.length === 0) return;
    const base = median(local);
    let maxDev = -Infinity;
    let maxIdx = from;
    let minDev = Infinity;
    let minIdx = from;
    for (let k = from; k <= to; k++) {
      const vk = this.v(k);
      if (!Number.isFinite(vk)) continue;
      const dev = vk - base;
      if (dev > maxDev) {
        maxDev = dev;
        maxIdx = k;
      }
      if (dev < minDev) {
        minDev = dev;
        minIdx = k;
      }
    }
    const dominant = maxDev >= -minDev ? 1 : -1;
    const pol = this.polarity !== 0 ? this.polarity : dominant;
    const peak = pol > 0 ? maxIdx : minIdx;
    const amp = Math.abs(pol > 0 ? maxDev : minDev);

    // Sub-sample refinement
    let pos = peak;
    const y0 = pol * this.v(peak - 1);
    const y1 = pol * this.v(peak);
    const y2 = pol * this.v(peak + 1);
    const den = y0 - 2 * y1 + y2;
    if (den < 0) pos = peak + Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den));

    if (pos - lastPos <= 0.25 * fs) return;

    // A small deflection arriving early is a T wave or artifact, not a beat
    const medAmp = this.ampHist.length >= 5 ? median(this.ampHist) : 0;
    const medRR = this.rrHist.length >= 5 ? median(this.rrHist) : 0;
    if (medAmp > 0 && medRR > 0 && amp < 0.45 * medAmp && ((pos - lastPos) / fs) * 1000 < 0.6 * medRR) {
      return;
    }

    this.spk = 0.875 * this.spk + 0.125 * this.candMax;
    this.lastDetIdx = i;

    // Lead polarity is learned once, so R is never confused with Q or S
    if (this.polarity === 0) {
      this.polAcc += dominant;
      this.polCount++;
      if (this.polCount >= 6) {
        this.polarity = this.polAcc >= 0 ? 1 : -1;
        this.dets = [];
        this.rrHist = [];
        this.ampHist = [];
        return;
      }
    }

    // PR isoelectric knot
    const kFrom = Math.ceil(pos - 0.095 * fs);
    const kTo = Math.floor(pos - 0.055 * fs);
    let knot = 0;
    let cnt = 0;
    for (let k = kFrom; k <= kTo; k++) {
      if (k < 0 || k < this.n - RING + 1) continue;
      const vk = this.v(k);
      if (!Number.isFinite(vk)) continue;
      knot += vk;
      cnt++;
    }
    knot = cnt >= 2 ? knot / cnt : this.at(pos - 0.075 * fs);

    this.onDetection({ pos, amp, knot, knotPos: pos - 0.075 * fs, idx: 0 });
  }

  // ----------------------------------------------------------------- beats

  private onDetection(det: Detection) {
    const fs = this.fs;
    const prev = this.dets[this.dets.length - 1];
    this.dets.push(det);
    if (this.dets.length > 3) this.dets.shift();
    this.ampHist.push(det.amp);
    if (this.ampHist.length > 15) this.ampHist.shift();

    if (prev) {
      const rr = ((det.pos - prev.pos) / fs) * 1000;
      const medRR = this.rrHist.length >= 5 ? median(this.rrHist) : 0;
      this.beatIdx++;
      if (medRR > 0) {
        if (rr > 2.3 * medRR || rr > 2500) {
          this.relock();
        } else if (rr > 1.7 * medRR) {
          this.beatIdx++; // one beat went undetected: keep the A/B phase
        }
      }
      det.idx = this.beatIdx;
      if (rr >= 300 && rr <= 2000) {
        this.rrHist.push(rr);
        if (this.rrHist.length > 15) this.rrHist.shift();
      }
    }

    // The middle detection now has both neighbours and can be finalized
    if (this.dets.length === 3 && this.polarity !== 0) {
      this.finalize(this.dets[0], this.dets[1], this.dets[2]);
    }
  }

  private windowEndIndex(medRR: number): number {
    const maxGridMs = GRID_START_MS + (GRID_N - 1) * GRID_STEP_MS;
    const tEnd = Math.min(medRR - 80, Math.max(380, Math.round(0.5 * medRR + 60)), maxGridMs);
    return Math.max(8, Math.min(GRID_N - 1, Math.floor((tEnd - GRID_START_MS) / GRID_STEP_MS)));
  }

  private finalize(a: Detection, b: Detection, c: Detection) {
    const fs = this.fs;
    const idx = b.idx;
    const medRR = this.rrHist.length >= 5 ? median(this.rrHist) : 0;
    const medAmp = this.ampHist.length >= 5 ? median(this.ampHist) : 0;
    if (medRR === 0 || medAmp === 0) return;
    this.finalized++;

    const rrPrev = ((b.pos - a.pos) / fs) * 1000;
    const rrNext = ((c.pos - b.pos) / fs) * 1000;
    const jS = (WIN_START_MS - GRID_START_MS) / GRID_STEP_MS;
    const jE = this.windowEndIndex(medRR);

    let reason: RejectReason | null = null;
    let x: Float32Array | null = null;

    // Ectopy shows as an abrupt RR step; slow breathing (RSA) swings RR widely but smoothly
    const abrupt = Math.abs(rrNext / rrPrev - 1) > 0.2;
    const farOff = (rr: number) => rr < 0.7 * medRR || rr > 1.5 * medRR;
    if (abrupt || farOff(rrPrev) || farOff(rrNext)) {
      reason = 'rhythm';
    } else if (b.amp < 0.6 * medAmp || b.amp > 1.5 * medAmp) {
      reason = 'amplitude';
    } else if (!Number.isFinite(b.knot) || !Number.isFinite(c.knot) || Math.abs(c.knot - b.knot) > 0.25) {
      reason = 'wander';
    } else {
      x = new Float32Array(GRID_N).fill(NaN);
      const slope = (c.knot - b.knot) / (c.knotPos - b.knotPos);
      const lastMs = rrNext - 75; // stop before the next beat's PR isoelectric knot
      for (let j = 0; j < GRID_N; j++) {
        const ms = GRID_START_MS + j * GRID_STEP_MS;
        if (ms > lastMs) break;
        const p = b.pos + (ms / 1000) * fs;
        const raw = this.at(p);
        if (!Number.isFinite(raw)) break;
        x[j] = (raw - (b.knot + slope * (p - b.knotPos))) * 1000;
      }
      let sum = 0;
      let cnt = 0;
      const ref = this.referenceBeat(jS, jE);
      for (let j = jS; j <= jE; j++) {
        const xv = x[j];
        if (!Number.isFinite(xv) || Math.abs(xv) > 3000) {
          reason = 'artifact';
          break;
        }
        if (ref) {
          const dv = xv - ref[j];
          sum += dv * dv;
          cnt++;
        }
      }
      if (!reason && ref && cnt > 0) {
        const rms = Math.sqrt(sum / cnt);
        const typical = median(this.rmsHist);
        if (this.rmsHist.length >= 8 && rms > 3 * typical + 15) {
          reason = 'morphology';
        } else {
          this.rmsHist.push(rms);
          if (this.rmsHist.length > 16) this.rmsHist.shift();
        }
      }
    }

    this.outcomes.push(!reason);
    if (this.outcomes.length > SLOTS) this.outcomes.shift();

    if (reason) {
      this.rejectCounts[reason]++;
      if (reason === 'morphology') {
        // A lasting shape change (posture, strap shift) is a new baseline, not noise
        if (++this.morphStreak >= 8) this.relock();
      }
      return;
    }
    this.morphStreak = 0;

    const beat: Beat = { idx, x: x as Float32Array, r: b.amp };
    this.beats.push(beat);
    while (this.beats.length && this.beats[0].idx <= idx - SLOTS) this.beats.shift();

    // Modified moving average (Nearing & Verrier): 1/8 update capped to +-32 uV max step per beat
    const p = idx & 1;
    const m = this.mma[p];
    if (!m) {
      this.mma[p] = beat.x.slice();
    } else {
      for (let j = 0; j < GRID_N; j++) {
        const xv = beat.x[j];
        if (!Number.isFinite(xv)) continue;
        if (!Number.isFinite(m[j])) {
          m[j] = xv;
          continue;
        }
        m[j] += Math.max(-32, Math.min(32, (xv - m[j]) / 8));
      }
    }
    this.mmaCount[p]++;
  }

  /** Pointwise median of the most recent accepted beats, used for outlier screening. */
  private referenceBeat(jS: number, jE: number): Float32Array | null {
    const recent = this.beats.slice(-16);
    if (recent.length < 6) return null;
    const ref = new Float32Array(GRID_N);
    const col: number[] = [];
    for (let j = jS; j <= jE; j++) {
      col.length = 0;
      for (const b of recent) if (Number.isFinite(b.x[j])) col.push(b.x[j]);
      ref[j] = col.length ? median(col) : 0;
    }
    return ref;
  }

  // ------------------------------------------------------------- estimates

  /**
   * Robust per-parity matrix: each grid column is clipped to its parity group's
   * median ± 3.5 robust SDs, so one odd beat cannot move an average. Averages of
   * the clipped values behave like medians against outliers, but stay linear
   * enough that the surrogate noise test below is statistically matched.
   */
  private clipGroup(group: Beat[]): Float64Array[] {
    const rows = group.map(() => new Float64Array(GRID_N).fill(NaN));
    const col: number[] = [];
    const dev: number[] = [];
    for (let j = 0; j < GRID_N; j++) {
      col.length = 0;
      for (const b of group) if (Number.isFinite(b.x[j])) col.push(b.x[j]);
      if (col.length < Math.max(4, 0.75 * group.length)) continue;
      const med = median(col);
      dev.length = 0;
      for (const q of col) dev.push(Math.abs(q - med));
      const lim = 3.5 * 1.4826 * median(dev) + 1e-6;
      for (let r = 0; r < group.length; r++) {
        const q = group[r].x[j];
        if (Number.isFinite(q)) rows[r][j] = Math.max(med - lim, Math.min(med + lim, q));
      }
    }
    return rows;
  }

  private columnMean(rows: Float64Array[], j: number): number {
    let sum = 0;
    let cnt = 0;
    for (const r of rows) {
      if (Number.isFinite(r[j])) {
        sum += r[j];
        cnt++;
      }
    }
    return cnt > 0 ? sum / cnt : NaN;
  }

  /** max |d| over the window after a 1-2-1 smooth across time. */
  private peakOf(diff: Float64Array): { peak: number; at: number } {
    const len = diff.length;
    let peak = 0;
    let at = 0;
    for (let k = 0; k < len; k++) {
      const lo = diff[Math.max(0, k - 1)];
      const hi = diff[Math.min(len - 1, k + 1)];
      const sm = Math.abs((lo + 2 * diff[k] + hi) / 4);
      if (sm > peak) {
        peak = sm;
        at = k;
      }
    }
    return { peak, at };
  }

  /** Beats for which the same alternation has stood clear of the noise, or 0. */
  private followPattern(stands: boolean, k: number, sign: number, at: number): number {
    const same =
      this.pattern !== null && this.pattern.sign === sign && Math.abs(this.pattern.at - at) * GRID_STEP_MS <= 40;
    if (same && (stands || (this.pattern!.proven && k >= RELEASE_K))) {
      this.pattern!.at = at;
    } else {
      this.pattern = stands ? { from: this.finalized, sign, at, proven: false } : null;
    }
    if (!this.pattern) return 0;
    const held = this.finalized - this.pattern.from;
    if (held >= PATTERN_HOLD_BEATS) this.pattern.proven = true;
    return held;
  }

  /** How much of the T-wave alternation the R waves show too: 1 = the whole beat grows and shrinks. */
  private wholeBeatShare(even: Beat[], odd: Beat[], tAmpUv: number, deltaUv: number): number {
    const mean = (g: Beat[]) => g.reduce((s, b) => s + b.r, 0) / g.length;
    const mE = mean(even);
    const mO = mean(odd);
    const spread = (g: Beat[], m: number) => g.reduce((s, b) => s + (b.r - m) ** 2, 0) / Math.max(1, g.length - 1);
    const se = Math.sqrt(spread(even, mE) / even.length + spread(odd, mO) / odd.length);
    const gap = Math.abs(mE - mO);
    if (gap < 4 * se || deltaUv <= 0) return 0;
    return ((gap / ((mE + mO) / 2)) * Math.abs(tAmpUv)) / deltaUv;
  }

  private compute(): TWAMetrics {
    const m = emptyTwaMetrics();
    m.status = 'ACQUIRING';
    m.sampleRate = Math.round(this.fs);
    m.beatParity = this.beatIdx % 2 === 0 ? 'EVEN' : 'ODD';
    const done = this.outcomes.length;
    const rejected = this.outcomes.filter(ok => !ok).length;
    m.rejectRate = done > 0 ? rejected / done : 0;
    m.rejectCounts = { ...this.rejectCounts };
    m.trend = this.trend.slice();

    const medRR = this.rrHist.length >= 5 ? median(this.rrHist) : 0;
    if (this.fs === 0 || medRR === 0) return m;
    m.heartRate = Math.round(60000 / medRR);

    const jS = (WIN_START_MS - GRID_START_MS) / GRID_STEP_MS;
    const jE = this.windowEndIndex(medRR);
    const lastIdx = this.beatIdx;
    const usable = this.beats.filter(b => {
      if (b.idx <= lastIdx - SLOTS) return false;
      for (let j = jS; j <= jE; j++) if (!Number.isFinite(b.x[j])) return false;
      return true;
    });
    const even = usable.filter(b => (b.idx & 1) === 0);
    const odd = usable.filter(b => (b.idx & 1) === 1);
    m.validBeats = usable.length;
    m.progress = Math.min(1, Math.min(even.length, odd.length) / MIN_PER_PARITY);
    if (even.length < MIN_PER_PARITY || odd.length < MIN_PER_PARITY) return m;

    const rowsE = this.clipGroup(even);
    const rowsO = this.clipGroup(odd);
    const len = jE - jS + 1;
    const nE = even.length;
    const nO = odd.length;

    // ΔV(τ) = robust mean of even beats − robust mean of odd beats
    const diff = new Float64Array(len);
    for (let j = jS; j <= jE; j++) diff[j - jS] = this.columnMean(rowsE, j) - this.columnMean(rowsO, j);
    const mainPk = this.peakOf(diff);
    const main = { peak: mainPk.peak, at: jS + mainPk.at };

    // Surrogates: the same beats weighted by a cosine at 0.36–0.47 cycles/beat
    // instead of the 0.5 cycles/beat alternans pattern. Weights are centred
    // within each parity group, which makes them exactly orthogonal to both the
    // mean beat and any true ABAB alternans, and they are scaled so that white
    // beat-to-beat noise gives the same variance as the even–odd difference.
    const sur: number[] = [];
    const wE = new Float64Array(nE);
    const wO = new Float64Array(nO);
    const sdiff = new Float64Array(len);
    for (const bin of SURROGATE_BINS) {
      for (const ph of SURROGATE_PHASES) {
        let mE = 0;
        let mO = 0;
        for (let r = 0; r < nE; r++) mE += wE[r] = Math.cos((2 * Math.PI * bin * (even[r].idx % SLOTS)) / SLOTS + ph);
        for (let r = 0; r < nO; r++) mO += wO[r] = Math.cos((2 * Math.PI * bin * (odd[r].idx % SLOTS)) / SLOTS + ph);
        mE /= nE;
        mO /= nO;
        let ss = 0;
        for (let r = 0; r < nE; r++) ss += (wE[r] -= mE) * wE[r];
        for (let r = 0; r < nO; r++) ss += (wO[r] -= mO) * wO[r];
        if (ss < 1e-9) continue;
        const scale = Math.sqrt((1 / nE + 1 / nO) / ss);
        for (let j = jS; j <= jE; j++) {
          let acc = 0;
          for (let r = 0; r < nE; r++) acc += wE[r] * rowsE[r][j];
          for (let r = 0; r < nO; r++) acc += wO[r] * rowsO[r][j];
          sdiff[j - jS] = acc * scale;
        }
        sur.push(this.peakOf(sdiff).peak);
      }
    }
    if (sur.length < 8) return m;
    const mean = sur.reduce((s, q) => s + q, 0) / sur.length;
    const sd = Math.sqrt(sur.reduce((s, q) => s + (q - mean) * (q - mean), 0) / (sur.length - 1));
    const noise = Math.sqrt(sur.reduce((s, q) => s + q * q, 0) / sur.length);
    const k = (main.peak - mean) / Math.max(sd, 0.15 * mean, 0.2);

    const round1 = (q: number) => Math.round(q * 10) / 10;
    const tplEven: number[] = [];
    const tplOdd: number[] = [];
    for (let j = 0; j < GRID_N; j++) {
      tplEven.push(round1(this.columnMean(rowsE, j)));
      tplOdd.push(round1(this.columnMean(rowsO, j)));
    }
    let tAmp = 0;
    for (let j = jS; j <= jE; j++) {
      const mid = (tplEven[j] + tplOdd[j]) / 2;
      if (Number.isFinite(mid) && Math.abs(mid) > Math.abs(tAmp)) tAmp = mid;
    }

    let mmaUv = 0;
    const ma = this.mma[0];
    const mo = this.mma[1];
    if (ma && mo && this.mmaCount[0] >= 8 && this.mmaCount[1] >= 8) {
      for (let j = jS; j <= jE; j++) {
        const lo = Math.max(jS, j - 1);
        const hi = Math.min(jE, j + 1);
        const s = Math.abs((ma[lo] - mo[lo] + 2 * (ma[j] - mo[j]) + (ma[hi] - mo[hi])) / 4);
        if (Number.isFinite(s) && s > mmaUv) mmaUv = s;
      }
    }

    m.status = 'TRACKING';
    m.deltaUv = main.peak;
    m.deltaAtMs = GRID_START_MS + main.at * GRID_STEP_MS;
    m.noiseUv = noise;
    m.kScore = k;
    m.mmaUv = mmaUv;
    m.tAmpUv = tAmp;
    const stands = k >= PATTERN_K && main.peak >= PATTERN_RATIO * noise;
    m.heldBeats = this.followPattern(stands, k, Math.sign(diff[mainPk.at]) || 1, main.at);
    m.verdict = this.pattern?.proven
      ? this.wholeBeatShare(even, odd, tAmp, main.peak) >= 0.4
        ? 'WHOLE_BEAT'
        : 'DETECTED'
      : stands || k >= 3
        ? 'BORDERLINE'
        : 'BELOW_NOISE';
    m.confidence =
      usable.length >= 48 && m.rejectRate <= 0.2 && noise <= 10
        ? 'HIGH'
        : usable.length >= 32 && m.rejectRate <= 0.4 && noise <= 25
          ? 'MEDIUM'
          : 'LOW';
    m.templates = {
      startMs: GRID_START_MS,
      stepMs: GRID_STEP_MS,
      even: tplEven,
      odd: tplOdd,
      winStartMs: WIN_START_MS,
      winEndMs: GRID_START_MS + jE * GRID_STEP_MS,
      nEven: even.length,
      nOdd: odd.length
    };
    // Legacy fields: only alternans that clears the noise floor is reported
    m.alternansVolts = m.verdict === 'DETECTED' ? Math.sqrt(Math.max(0, main.peak * main.peak - noise * noise)) : 0;
    m.riskScore = 0;
    return m;
  }

  getMetrics(now: number = Date.now()): TWAMetrics {
    if (this.n === 0 || now - this.lastWall > 3000) {
      const m = emptyTwaMetrics();
      m.trend = this.trend.slice();
      return m;
    }
    if (this.computedAt < 0 || this.finalized - this.computedAt >= 2 || this.cached.status === 'NO_ECG') {
      this.cached = this.compute();
      this.computedAt = this.finalized;
      if (this.cached.status === 'TRACKING' && this.lastT - this.lastTrendT >= TREND_EVERY_MS) {
        this.lastTrendT = this.lastT;
        this.trend.push({
          d: Math.round(this.cached.deltaUv * 10) / 10,
          n: Math.round(this.cached.noiseUv * 10) / 10,
          t: Math.round(this.cached.tAmpUv ?? 0)
        });
        if (this.trend.length > TREND_MAX) this.trend.shift();
        this.cached.trend = this.trend.slice();
      }
    }
    return this.cached;
  }
}
