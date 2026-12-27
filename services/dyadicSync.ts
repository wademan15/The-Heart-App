/**
 * Dyadic "Two-Heart" Synchronization DSP & Dual-BLE Partner B Receiver
 *
 * Both RR tachograms are placed on a shared wall-clock time base, resampled to a
 * uniform 2 Hz grid, linearly detrended and band-limited to the HRV/respiratory
 * band (0.04–0.26 Hz). From there we compute:
 *  - Phase-Locking Value (PLV) from the band-limited analytic (Hilbert) signals
 *  - Welch-averaged magnitude-squared cross-spectral coherence (3 × 50%-overlap Hann segments)
 *  - Lead/lag from normalised cross-correlation (±4 s), aware of anti-phase coupling
 *
 * Pure functions with no imports so they can be unit-tested directly (see tests/dyadicSync.test.ts).
 */

import { evaluateRhythmSmoothness } from './rhythmSmoothness.ts';

export type PartnerSourceMode = 'IDLE' | 'BLE_HRM_B' | 'SIM_COUPLED' | 'REMOTE_PEER';
export type SimPartnerRegime = 'COUPLED_MIRROR' | 'LEAD_LAG' | 'INDEPENDENT' | 'ANTI_PHASE';
export type DyadicState = 'CALIBRATING' | 'DEEP_SYNC' | 'ENTRAINING' | 'PARTIAL' | 'INDEPENDENT' | 'ANTI_PHASE';

export interface DyadicMetrics {
  ready: boolean;
  crossCoherence: number;   // 0 - 100 % (Welch MSC, bias-corrected, band 0.04–0.26 Hz)
  plv: number;              // 0.00 - 1.00 Phase-Locking Value (band-limited)
  leadLagSec: number;       // + = Subject A leads Partner B, - = Partner B leads Subject A
  lagCorrelation: number;   // -1 .. +1 correlation at the best lag (negative = anti-phase)
  antiPhase: boolean;       // true when the dominant coupling is inverted (≈180°)
  phaseDiffDeg: number;     // -180 .. +180 mean phase offset (A − B)
  state: DyadicState;
  traceA: number[];         // Band-limited BPM deviation trace A (last 64 pts @ 2 Hz = 32 s)
  traceB: number[];         // Band-limited BPM deviation trace B (last 64 pts @ 2 Hz = 32 s)
  staleStream?: boolean;    // true when A/B wall-clock skew exceeds MAX_ALIGN_SKEW_SEC (6 s)
  skewSec?: number;         // absolute wall-clock skew in seconds when staleStream is true
  syncMode?: 'SHARED_PACE_ZERO_LAG' | 'LEADER_FOLLOWER' | 'ANTI_PHASE' | 'UNCOUPLED';
  sharedRateBpm?: number;   // swings per minute when both hearts' strongest rhythm is the same one
}

export interface DyadicTiming {
  /** Wall-clock time (ms) of Subject A's most recent beat. Omit to assume both series end together. */
  endTimeA?: number;
  /** Wall-clock time (ms) of Partner B's most recent beat. */
  endTimeB?: number;
}

export const DYADIC_FS_HZ = 2;
export const DYADIC_WINDOW_SAMPLES = 128; // 64 s analysis window
export const DYADIC_BAND_HZ: [number, number] = [0.04, 0.26];
const SEGMENT = 64;
const SEGMENT_HOP = 32;
const MAX_LAG_SEC = 4;
const MAX_ALIGN_SKEW_SEC = 6;

export const EMPTY_DYADIC_METRICS: DyadicMetrics = {
  ready: false,
  crossCoherence: 0,
  plv: 0,
  leadLagSec: 0,
  lagCorrelation: 0,
  antiPhase: false,
  phaseDiffDeg: 0,
  state: 'CALIBRATING',
  traceA: [],
  traceB: []
};

export interface BeatSeries {
  times: Float64Array; // seconds, relative to the shared reference (last beat at endSec)
  bpms: Float64Array;
}

export function buildBeatSeries(rrMs: number[], endSec: number): BeatSeries | null {
  if (!rrMs || rrMs.length < 8 || !Number.isFinite(endSec)) return null;
  const clean: number[] = [];
  for (let i = 0; i < rrMs.length; i++) {
    const v = rrMs[i];
    if (!Number.isFinite(v) || v <= 0) return null;
    clean.push(Math.max(320, Math.min(1800, v)));
  }
  const n = clean.length;
  const times = new Float64Array(n);
  const bpms = new Float64Array(n);
  // Walk backwards from the last beat so its timestamp is exactly endSec
  let t = endSec;
  for (let i = n - 1; i >= 0; i--) {
    const rr = clean[i];
    times[i] = t;
    bpms[i] = 60000 / rr;
    t -= rr / 1000;
  }
  return { times, bpms };
}

/** Linear interpolation of instantaneous BPM onto a uniform grid ending at gridEndSec. */
export function resampleOnGrid(series: BeatSeries, gridEndSec: number, count: number, fs: number): Float64Array | null {
  const { times, bpms } = series;
  const n = times.length;
  const gridStart = gridEndSec - (count - 1) / fs;
  if (times[0] > gridStart + 0.5 * (count / fs)) return null; // less than half the window covered
  const out = new Float64Array(count);
  let idx = 0;
  for (let k = 0; k < count; k++) {
    const t = gridStart + k / fs;
    if (t <= times[0]) {
      out[k] = bpms[0];
      continue;
    }
    if (t >= times[n - 1]) {
      out[k] = bpms[n - 1];
      continue;
    }
    while (idx < n - 2 && times[idx + 1] < t) idx++;
    const t0 = times[idx];
    const t1 = times[idx + 1];
    const frac = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    out[k] = bpms[idx] + frac * (bpms[idx + 1] - bpms[idx]);
  }
  return out;
}

export function linearDetrend(x: Float64Array): Float64Array {
  const n = x.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += i; sy += x[i]; sxx += i * i; sxy += i * x[i];
  }
  const den = n * sxx - sx * sx;
  const slope = den !== 0 ? (n * sxy - sx * sy) / den : 0;
  const icept = (sy - slope * sx) / n;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i] - (icept + slope * i);
  return out;
}

/**
 * In-place radix-2 Cooley-Tukey FFT (power-of-two length N).
 */
function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const N = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1 / N;
    for (let i = 0; i < N; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

/**
 * Band-limited analytic signal in one pass: FFT, keep only positive-frequency bins inside
 * the band (doubled), inverse FFT. Real part = band-passed signal, angle = instantaneous phase.
 */
export function bandAnalytic(x: Float64Array, fs: number, band: [number, number]): { re: Float64Array; im: Float64Array } {
  const N = x.length;
  const re = new Float64Array(x);
  const im = new Float64Array(N);
  fftRadix2(re, im, false);
  const df = fs / N;
  const half = N >> 1;
  for (let k = 0; k < N; k++) {
    const f = k * df;
    const inBand = k > 0 && k < half && f >= band[0] && f <= band[1];
    if (inBand) {
      re[k] *= 2;
      im[k] *= 2;
    } else {
      re[k] = 0;
      im[k] = 0;
    }
  }
  fftRadix2(re, im, true);
  return { re, im };
}

/** Welch magnitude-squared coherence pooled across the band, bias-corrected for the segment count. */
function welchBandCoherence(a: Float64Array, b: Float64Array, fs: number, band: [number, number]): number {
  const N = a.length;
  const kLo = Math.max(1, Math.ceil((band[0] * SEGMENT) / fs));
  const kHi = Math.min(SEGMENT / 2 - 1, Math.floor((band[1] * SEGMENT) / fs));
  const bins = kHi - kLo + 1;
  if (bins <= 0) return 0;
  const sxyRe = new Float64Array(bins);
  const sxyIm = new Float64Array(bins);
  const sxx = new Float64Array(bins);
  const syy = new Float64Array(bins);
  const reA = new Float64Array(SEGMENT);
  const imA = new Float64Array(SEGMENT);
  const reB = new Float64Array(SEGMENT);
  const imB = new Float64Array(SEGMENT);
  let segments = 0;
  for (let start = 0; start + SEGMENT <= N; start += SEGMENT_HOP) {
    let mA = 0, mB = 0;
    for (let n = 0; n < SEGMENT; n++) { mA += a[start + n]; mB += b[start + n]; }
    mA /= SEGMENT; mB /= SEGMENT;
    for (let n = 0; n < SEGMENT; n++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (SEGMENT - 1)));
      reA[n] = (a[start + n] - mA) * w; imA[n] = 0;
      reB[n] = (b[start + n] - mB) * w; imB[n] = 0;
    }
    fftRadix2(reA, imA, false);
    fftRadix2(reB, imB, false);
    for (let j = 0; j < bins; j++) {
      const k = kLo + j;
      const ar = reA[k], ai = imA[k], br = reB[k], bi = imB[k];
      sxyRe[j] += ar * br + ai * bi;
      sxyIm[j] += ai * br - ar * bi;
      sxx[j] += ar * ar + ai * ai;
      syy[j] += br * br + bi * bi;
    }
    segments++;
  }
  if (segments === 0) return 0;

  // Power-weighted mean of per-bin MSC so bins carrying the shared rhythm dominate
  let num = 0;
  let wSum = 0;
  for (let j = 0; j < bins; j++) {
    const p = sxx[j] * syy[j];
    if (p <= 1e-12) continue;
    const msc = (sxyRe[j] * sxyRe[j] + sxyIm[j] * sxyIm[j]) / p;
    const w = Math.sqrt(p);
    num += msc * w;
    wSum += w;
  }
  if (wSum <= 0) return 0;
  const raw = Math.min(1, num / wSum);
  // Independent signals give MSC ≈ 1/K_eff on average; 50% overlap Hann → K_eff ≈ 0.85·K
  const floor = 1 / Math.max(1, segments * 0.85);
  return Math.max(0, Math.min(1, (raw - floor) / (1 - floor)));
}

/** Normalised cross-correlation over overlapping samples at each lag; picks the largest |r|. */
function bestLag(a: Float64Array, b: Float64Array, fs: number): { lagSec: number; r: number } {
  const N = a.length;
  const maxLag = Math.round(MAX_LAG_SEC * fs);
  let best = 0;
  let bestR = 0;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < N; i++) {
      const j = i + lag;
      if (j < 0 || j >= N) continue;
      dot += a[i] * b[j];
      na += a[i] * a[i];
      nb += b[j] * b[j];
    }
    const r = na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
    if (Math.abs(r) > Math.abs(bestR) + 1e-9) {
      bestR = r;
      best = lag;
    }
  }
  return { lagSec: best / fs, r: bestR };
}

/** How many times a minute the heart's strongest rhythm swings, read between the spectrum's bins. */
function strongestRate(x: Float64Array, fs: number, band: [number, number]): number {
  const N = x.length;
  const re = x.map((v, i) => v * 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1))));
  const im = new Float64Array(N);
  fftRadix2(re, im, false);
  const power = (k: number) => Math.log(re[k] * re[k] + im[k] * im[k] + 1e-12);
  let top = Math.max(1, Math.ceil((band[0] * N) / fs));
  for (let k = top; k <= (band[1] * N) / fs; k++) if (power(k) > power(top)) top = k;
  const [a, b, c] = [power(top - 1), power(top), power(top + 1)];
  const between = a + c < 2 * b ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  return ((top + Math.max(-0.5, Math.min(0.5, between))) * fs * 60) / N;
}

/** Two rates this close (a minute) are one rhythm: the window cannot tell them apart. */
export const SAME_RATE_BPM = 0.8;

export function classifyDyadicState(plv: number, crossCoherence: number): DyadicState {
  if (plv >= 0.75 && crossCoherence >= 70) return 'DEEP_SYNC';
  if (plv >= 0.55 && crossCoherence >= 45) return 'ENTRAINING';
  if (plv >= 0.35 || crossCoherence >= 35) return 'PARTIAL';
  return 'INDEPENDENT';
}

export function computeDyadicSync(rrA: number[], rrB: number[], timing: DyadicTiming = {}): DyadicMetrics {
  const N = DYADIC_WINDOW_SAMPLES;
  const fs = DYADIC_FS_HZ;
  if (!rrA || !rrB || rrA.length < 8 || rrB.length < 8) return EMPTY_DYADIC_METRICS;

  // Shared wall-clock reference: the grid ends at the earlier of the two last beats.
  // If stream skew exceeds MAX_ALIGN_SKEW_SEC (6 s), one strap has stalled/dropped —
  // never silently zero skew and fabricate synchrony between a stale buffer and a live strap.
  let endA = 0;
  let endB = 0;
  if (timing.endTimeA !== undefined || timing.endTimeB !== undefined) {
    const tA = timing.endTimeA;
    const tB = timing.endTimeB;
    if ((tA !== undefined && !Number.isFinite(tA)) || (tB !== undefined && !Number.isFinite(tB))) {
      return EMPTY_DYADIC_METRICS;
    }
    if (tA !== undefined && tB !== undefined && (tA > 0 || tB > 0)) {
      const skew = (tA - tB) / 1000;
      if (!Number.isFinite(skew)) return EMPTY_DYADIC_METRICS;
      if (Math.abs(skew) > MAX_ALIGN_SKEW_SEC) {
        return {
          ...EMPTY_DYADIC_METRICS,
          ready: false,
          state: 'CALIBRATING',
          staleStream: true,
          skewSec: +Math.abs(skew).toFixed(1)
        };
      }
      endA = skew > 0 ? skew : 0;
      endB = skew > 0 ? 0 : -skew;
    }
  }
  const tailA = rrA.slice(-140);
  const tailB = rrB.slice(-140);
  const gridEnd = Math.min(endA, endB);
  const seriesA = buildBeatSeries(tailA, endA);
  const seriesB = buildBeatSeries(tailB, endB);
  if (!seriesA || !seriesB) return EMPTY_DYADIC_METRICS;
  const rawA = resampleOnGrid(seriesA, gridEnd, N, fs);
  const rawB = resampleOnGrid(seriesB, gridEnd, N, fs);
  if (!rawA || !rawB) return EMPTY_DYADIC_METRICS;

  const smA = evaluateRhythmSmoothness(tailA);
  const smB = evaluateRhythmSmoothness(tailB);
  const pairSmooth = Math.sqrt(smA.combinedFactor * smB.combinedFactor);

  const sigA = linearDetrend(rawA);
  const sigB = linearDetrend(rawB);

  // Amplitude floor: flatlines or sub-millisecond noise have zero real oscillatory coupling
  let eA = 0;
  let eB = 0;
  for (let i = 0; i < N; i++) {
    eA += sigA[i] * sigA[i];
    eB += sigB[i] * sigB[i];
  }
  if (Math.sqrt(eA / N) < 0.08 || Math.sqrt(eB / N) < 0.08 || pairSmooth < 0.12) {
    return {
      ...EMPTY_DYADIC_METRICS,
      ready: true,
      state: 'INDEPENDENT',
      syncMode: 'UNCOUPLED'
    };
  }

  // 1. Band-limited analytic signals -> PLV over the interior (edges carry FFT wrap-around)
  const anA = bandAnalytic(sigA, fs, DYADIC_BAND_HZ);
  const anB = bandAnalytic(sigB, fs, DYADIC_BAND_HZ);
  const trim = 12;
  const midIdx = trim + Math.floor((N - 2 * trim) / 2);
  let sumCos = 0;
  let sumSin = 0;
  let cos1 = 0, sin1 = 0;
  let cos2 = 0, sin2 = 0;
  let unwrappedDrift = 0;
  let prevPhi = 0;
  let count = 0;
  let bandAmpSqA = 0;
  let bandAmpSqB = 0;
  for (let i = trim; i < N - trim; i++) {
    bandAmpSqA += anA.re[i] * anA.re[i] + anA.im[i] * anA.im[i];
    bandAmpSqB += anB.re[i] * anB.re[i] + anB.im[i] * anB.im[i];
    const dPhi = Math.atan2(anA.im[i], anA.re[i]) - Math.atan2(anB.im[i], anB.re[i]);
    const c = Math.cos(dPhi);
    const s = Math.sin(dPhi);
    sumCos += c;
    sumSin += s;
    if (i < midIdx) {
      cos1 += c;
      sin1 += s;
    } else {
      cos2 += c;
      sin2 += s;
    }
    if (count > 0) {
      let step = dPhi - prevPhi;
      while (step > Math.PI) step -= 2 * Math.PI;
      while (step < -Math.PI) step += 2 * Math.PI;
      unwrappedDrift += step;
    }
    prevPhi = dPhi;
    count++;
  }
  if (Math.sqrt(bandAmpSqA / Math.max(1, count)) < 0.08 || Math.sqrt(bandAmpSqB / Math.max(1, count)) < 0.08) {
    return {
      ...EMPTY_DYADIC_METRICS,
      ready: true,
      state: 'INDEPENDENT',
      syncMode: 'UNCOUPLED'
    };
  }
  const rawPlv = Math.min(1, Math.sqrt(sumCos * sumCos + sumSin * sumSin) / Math.max(1, count));
  const phaseDiffDeg = (Math.atan2(sumSin, sumCos) * 180) / Math.PI;

  // Split-half phase stationarity: reject nearby independent frequencies (e.g. 0.100 vs 0.104 Hz)
  // that yield artificially high narrowband PLV/MSC while steadily drifting apart over 64 s,
  // preserving genuine 0-deg co-breathing and fixed-lag partner entrainment.
  const phiHalf1 = Math.atan2(sin1, cos1);
  const phiHalf2 = Math.atan2(sin2, cos2);
  let halfDiffRad = phiHalf2 - phiHalf1;
  while (halfDiffRad > Math.PI) halfDiffRad -= 2 * Math.PI;
  while (halfDiffRad < -Math.PI) halfDiffRad += 2 * Math.PI;
  const absHalfShiftDeg = Math.abs((halfDiffRad * 180) / Math.PI);
  const unwrappedDriftDeg = Math.abs((unwrappedDrift * 180) / Math.PI);
  const driftAtten =
    unwrappedDriftDeg > 42 && absHalfShiftDeg > 24
      ? Math.max(0.25, Math.min(1, 1 - (absHalfShiftDeg - 18) / 36))
      : 1;
  const plv = rawPlv * driftAtten * pairSmooth;

  // 2. Lead/lag on the band-passed signals (interior only)
  const innerA = anA.re.subarray(trim, N - trim);
  const innerB = anB.re.subarray(trim, N - trim);
  const lag = bestLag(innerA, innerB, fs);

  // 3. Welch cross-spectral coherence on the detrended (unfiltered) signals
  const coh = welchBandCoherence(sigA, sigB, fs, DYADIC_BAND_HZ) * driftAtten * pairSmooth;
  const crossCoherence = Math.round(coh * 100);

  const [rateA, rateB] = [sigA, sigB].map(sig => strongestRate(sig, fs, DYADIC_BAND_HZ));

  const traceLen = 64;
  const antiPhase = lag.r < -0.3 && Math.abs(phaseDiffDeg) > 120;
  // Locked but inverted (one heart speeds up while the other slows) is its own state, not "deep sync"
  const rawState: DyadicState = antiPhase && plv >= 0.55 ? 'ANTI_PHASE' : classifyDyadicState(plv, crossCoherence);
  const state: DyadicState =
    (smA.isFragmented || smB.isFragmented) && rawState === 'DEEP_SYNC' ? 'PARTIAL' : rawState;
  const syncMode: DyadicMetrics['syncMode'] =
    state === 'ANTI_PHASE'
      ? 'ANTI_PHASE'
      : state === 'DEEP_SYNC' || state === 'ENTRAINING'
        ? Math.abs(lag.lagSec) <= 0.4
          ? 'SHARED_PACE_ZERO_LAG'
          : 'LEADER_FOLLOWER'
        : 'UNCOUPLED';
  return {
    ready: true,
    crossCoherence,
    plv: +plv.toFixed(2),
    leadLagSec: +lag.lagSec.toFixed(1),
    lagCorrelation: +lag.r.toFixed(2),
    antiPhase,
    phaseDiffDeg: +phaseDiffDeg.toFixed(1),
    state,
    syncMode,
    ...(Math.abs(rateA - rateB) <= SAME_RATE_BPM ? { sharedRateBpm: +((rateA + rateB) / 2).toFixed(1) } : {}),
    traceA: Array.from(anA.re.subarray(N - traceLen)).map(v => +v.toFixed(2)),
    traceB: Array.from(anB.re.subarray(N - traceLen)).map(v => +v.toFixed(2))
  };
}

/** RMSSD (ms) of the last `n` RR intervals, used when logging a dyad session. */
export function rmssdOf(rrMs: number[], n = 60): number {
  const rr = rrMs.slice(-n).filter(r => r >= 320 && r <= 1800);
  if (rr.length < 3) return 0;
  let sum = 0;
  for (let i = 1; i < rr.length; i++) {
    const d = rr[i] - rr[i - 1];
    sum += d * d;
  }
  return Math.sqrt(sum / (rr.length - 1));
}

/**
 * Parse standard BLE Heart Rate Measurement characteristic (0x2A37) for Partner B strap.
 */
export function parseBleHeartRatePacket(value: DataView): { bpm: number; rrs: number[] } {
  if (!value || value.byteLength < 2) return { bpm: 0, rrs: [] };
  const flags = value.getUint8(0);
  const is16Bit = (flags & 0x01) !== 0;
  let offset = 1;
  if (is16Bit) {
    if (offset + 2 > value.byteLength) return { bpm: 0, rrs: [] };
  } else if (offset + 1 > value.byteLength) {
    return { bpm: 0, rrs: [] };
  }
  const bpm = is16Bit ? value.getUint16(offset, true) : value.getUint8(offset);
  offset += is16Bit ? 2 : 1;

  if (flags & 0x08) offset += 2; // Energy expended present

  const rrs: number[] = [];
  if (flags & 0x10) {
    while (offset + 1 < value.byteLength) {
      const raw = value.getUint16(offset, true);
      const ms = Math.round((raw / 1024) * 1000);
      if (ms >= 320 && ms <= 1800) rrs.push(ms);
      offset += 2;
    }
  }
  return { bpm, rrs };
}
