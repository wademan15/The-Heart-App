/**
 * Pure DSP, respiratory source provenance, SQI gating, buffer-reset detection,
 * and hardware persistence gating for the Cardio-Pulmonary Phase Lock module.
 *
 * Imports only pure DSP, so it runs identically in Vite, TypeScript typecheck,
 * and Node `--experimental-strip-types` unit tests.
 */

import type { DiagnosticsMetrics, SensorSource } from '../types';
import { reconstructBeatsKamath } from './beatReconstruction.ts';

// ---------------------------------------------------------------------------
// Core DSP constants
// ---------------------------------------------------------------------------
export const CPC_FS = 4; // Hz common grid for respiration + RR
export const CPC_DT_MS = 1000 / CPC_FS;
export const CPC_MAX_SAMPLES = CPC_FS * 90; // 90 s rolling history
export const CPC_WINDOW_SAMPLES = CPC_FS * 60; // 60 s Welch analysis window
export const CPC_MIN_SAMPLES = CPC_FS * 32; // >= 3 overlapping 16 s Welch segments
export const CPC_SEG_LEN = 64; // 16 s segments at 4 Hz
export const CPC_SEG_STEP = 32; // 50% overlap
export const CPC_NFFT = 256; // zero-padded FFT for smooth 0..0.4 Hz grid
export const CPC_F_MAX = 0.4;
export const CPC_F_SPLIT = 0.1; // Thomas et al. (2005) LFC / HFC boundary
export const CPC_TREND_LEN = 120; // 2 min of 1 Hz CPC history
export const CPC_LOCK_HOLD_S = 5; // hysteresis dwell (seconds)
export const CPC_LOCK_EXIT_MARGIN = 8; // percentage points below lock threshold
export const CPC_ARTIFACT_GATE_RATE = 0.2; // >20% beat artifacts triggers SQI gate
export const CPC_SIGNAL_STALE_MS = 8000; // pause lock/logging when RR stalls >8 s
export const CPC_ACC_FRESH_MS = 2500; // ACC freshness timeout
export const CPC_ACC_GAP_RESET_MS = 2000; // gap reset threshold for 4 Hz filter continuity
export const CPC_BREATH_MIN_SD_G = 0.0015; // 1.5 mG minimum respiratory-band chest motion

export type CpcLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';
export type CpcRespSource = 'CHEST_ACC' | 'PACER' | 'GLOBAL' | 'NONE';
export type CpcConfidence = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
export type CpcProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type CpcMetricKind = 'PRIMARY' | 'MODEL' | 'EXPLORATORY';

export interface AccSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface AccIngestState {
  lastAccT: number;
  lastAccWall: number;
  binStart: number;
  binSum: [number, number, number];
  binN: number;
  t: number[];
  raw: [number[], number[], number[]];
  axis: number;
  dirty: boolean;
}

export interface SpectralCouplingResult {
  freqs: number[];
  coherence: number[];
  rawCoherence: number[];
  coupling: number[]; // Thomas-style |Pxy| * MSC, normalized 0..1
  segments: number;
  breathHz: number;
  breathProminence: number;
  cpcAtBreath: number; // 0..100
  phaseDeg: number; // RR relative to respiration at breath frequency (-180..180)
  phaseStability: number; // Mean resultant length R * 100 (0..100)
  hfcLfcRatio: number;
  phaseSlopePsi?: number; // Multi-bin Phase Slope Index across breath band (-1..+1)
}

export interface OrbitFrameCache {
  ready: boolean;
  /** Normalized X coordinates in [-1.15, 1.15] (respiration). */
  xNorm: Float32Array;
  /** Normalized Y coordinates in [-1.15, 1.15] (RR oscillation). */
  yNorm: Float32Array;
  count: number;
  source: 'CHEST_ACC' | 'PACER' | 'NONE';
}

export interface RrBufferFingerprint {
  length: number;
  head: number;
  tail1: number;
  tail2: number;
  tail3: number;
}

export type RrBufferTransition = 'EMPTY' | 'RESET' | 'NEW_BEAT' | 'UNCHANGED';

export interface CpcQualityParams {
  epochRejected?: boolean;
  artifactRate?: number;
  diagnostics?: DiagnosticsMetrics;
  rrFresh: boolean;
  accFresh: boolean;
  pacerActive: boolean;
  validSamples: number;
  source: CpcRespSource;
  confidence: CpcConfidence;
  cpc: number | null;
  isConnected?: boolean;
  isSimulating?: boolean;
}

export interface CpcQualityState {
  hardwareConnected: boolean;
  effectiveEpochRejected: boolean;
  effectiveArtifactRate: number;
  signalNoisy: boolean;
  warmupSec: number;
  warmupTargetSec: number;
  warmupPct: number;
  isWarmingUp: boolean;
  canEvaluateLock: boolean;
  canPersistHardware: boolean;
  canLogToMemory: boolean;
}

export interface LockHysteresisState {
  locked: boolean;
  enterCount: number;
  exitCount: number;
}

export interface LockHysteresisStep {
  state: LockHysteresisState;
  justLocked: boolean;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export const safeFinite = (n: number, fb = 0): number => (Number.isFinite(n) ? n : fb);

// ---------------------------------------------------------------------------
// Filtering & basic statistics
// ---------------------------------------------------------------------------
export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  isHighPass: boolean;
}

export function makeBiquad(type: 'lp' | 'hp', fc: number, fs: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * fc) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = type === 'lp' ? (1 - cos) / 2 : (1 + cos) / 2;
  const b1 = type === 'lp' ? 1 - cos : -(1 + cos);
  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b0 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
    isHighPass: type === 'hp'
  };
}

const RESP_HP_4HZ = makeBiquad('hp', 0.05, CPC_FS);
const RESP_LP_4HZ = makeBiquad('lp', 0.5, CPC_FS);

export function runBiquad(x: ArrayLike<number>, c: BiquadCoeffs): number[] {
  const n = x.length;
  const y = new Array<number>(n);
  let x1 = n > 0 ? x[0] : 0;
  let x2 = x1;
  let y1 = c.isHighPass ? 0 : x1;
  let y2 = y1;
  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const v = c.b0 * xi + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/**
 * Zero-phase 0.05-0.50 Hz bandpass filter (forward-backward biquad with reflected padding).
 * Removes DC / VLF baseline drift and >0.5 Hz motion/heartbeat jitter with zero phase distortion.
 */
export function bandpassRespBand(src: ArrayLike<number>, fs = CPC_FS): number[] {
  const n = src.length;
  if (n < 8) return new Array<number>(n).fill(0);
  const hp = fs === CPC_FS ? RESP_HP_4HZ : makeBiquad('hp', 0.05, fs);
  const lp = fs === CPC_FS ? RESP_LP_4HZ : makeBiquad('lp', 0.5, fs);

  let mean = 0;
  for (let i = 0; i < n; i++) mean += safeFinite(src[i], 0);
  mean /= n;

  const pad = Math.min(n - 1, Math.round(fs * 10));
  const ext = new Array<number>(n + 2 * pad);
  const first = safeFinite(src[0], mean);
  const last = safeFinite(src[n - 1], mean);

  for (let i = 0; i < pad; i++) {
    const mirrorIdx = pad - i;
    ext[i] = 2 * first - safeFinite(src[mirrorIdx], first) - mean;
  }
  for (let i = 0; i < n; i++) {
    ext[pad + i] = safeFinite(src[i], mean) - mean;
  }
  for (let i = 0; i < pad; i++) {
    const mirrorIdx = n - 2 - i;
    ext[pad + n + i] = 2 * last - safeFinite(src[mirrorIdx], last) - mean;
  }

  let y = runBiquad(runBiquad(ext, hp), lp);
  y.reverse();
  y = runBiquad(runBiquad(y, hp), lp);
  y.reverse();
  return y.slice(pad, pad + n);
}

export function stdOf(a: ArrayLike<number>): number {
  const n = a.length;
  if (n < 2) return 0;
  let m = 0;
  for (let i = 0; i < n; i++) m += a[i];
  m /= n;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i] - m;
    s += d * d;
  }
  return Math.sqrt(s / (n - 1));
}

/** Breath frequency from mean interval between hysteresis-gated upward zero crossings. */
export function zeroCrossHz(x: ArrayLike<number>, fs = CPC_FS): number | null {
  const sd = stdOf(x);
  if (sd <= 1e-9) return null;
  const hyst = sd * 0.3;
  const ups: number[] = [];
  let armed = false;
  for (let i = 1; i < x.length; i++) {
    if (x[i] < -hyst) armed = true;
    if (armed && x[i - 1] < 0 && x[i] >= 0) {
      const denom = x[i - 1] - x[i];
      const frac = denom !== 0 ? x[i - 1] / denom : 0;
      ups.push(i - 1 + frac);
      armed = false;
    }
  }
  if (ups.length < 3) return null;
  const span = ups[ups.length - 1] - ups[0];
  if (span <= 0) return null;
  const hz = ((ups.length - 1) * fs) / span;
  return hz >= 0.04 && hz <= 0.6 ? hz : null;
}

// ---------------------------------------------------------------------------
// Fast radix-2 FFT & Welch cardiopulmonary coupling analysis
// ---------------------------------------------------------------------------
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wCos = Math.cos(ang);
    const wSin = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let j = 0; j < half; j++) {
        const u = i + j;
        const v = u + half;
        const vr = re[v] * wr - im[v] * wi;
        const vi = re[v] * wi + im[v] * wr;
        re[v] = re[u] - vr;
        im[v] = im[u] - vi;
        re[u] += vr;
        im[u] += vi;
        const nextWr = wr * wCos - wi * wSin;
        wi = wr * wSin + wi * wCos;
        wr = nextWr;
      }
    }
  }
}

/**
 * Welch magnitude-squared coherence + Benignus (1969) finite-sample bias adjustment
 * + circular per-segment phase statistics at the respiratory spectral peak.
 */
export function analyzeCoupling(
  rr: ArrayLike<number>,
  br: ArrayLike<number>,
  fs = CPC_FS,
  options?: { motionArtifactRatio?: number }
): SpectralCouplingResult | null {
  const n = Math.min(rr.length, br.length);
  const segLen = Math.round(16 * fs);
  const segStep = Math.max(1, Math.round(segLen / 2));
  const minSamples = segLen + 2 * segStep; // >= 3 Welch segments
  if (n < minSamples) return null;

  let nfft = CPC_NFFT;
  while (nfft < segLen) nfft <<= 1;

  const kMax = Math.min((nfft >> 1) - 1, Math.floor((CPC_F_MAX * nfft) / fs));
  const kMin = 1;
  const nb = kMax - kMin + 1;
  if (nb < 4) return null;

  const pxx = new Float64Array(nb);
  const pyy = new Float64Array(nb);
  const pxyRe = new Float64Array(nb);
  const pxyIm = new Float64Array(nb);
  const segRe: Float64Array[] = [];
  const segIm: Float64Array[] = [];

  const hann = new Float64Array(segLen);
  for (let i = 0; i < segLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (segLen - 1)));
  }

  const xRe = new Float64Array(nfft);
  const xIm = new Float64Array(nfft);
  const yRe = new Float64Array(nfft);
  const yIm = new Float64Array(nfft);

  const segMeanIdx = (segLen - 1) / 2;
  let segS2 = 0;
  let segS4 = 0;
  for (let i = 0; i < segLen; i++) {
    const di = i - segMeanIdx;
    const di2 = di * di;
    segS2 += di2;
    segS4 += di2 * di2;
  }
  const segQuadDet = segLen * segS4 - segS2 * segS2;
  let segments = 0;
  for (let start = 0; start + segLen <= n; start += segStep) {
    let sx0 = 0;
    let sy0 = 0;
    let sx1 = 0;
    let sy1 = 0;
    let sx2 = 0;
    let sy2 = 0;
    for (let i = 0; i < segLen; i++) {
      const rx = safeFinite(rr[start + i], 0);
      const bx = safeFinite(br[start + i], 0);
      const di = i - segMeanIdx;
      const di2 = di * di;
      sx0 += rx;
      sy0 += bx;
      sx1 += di * rx;
      sy1 += di * bx;
      sx2 += di2 * rx;
      sy2 += di2 * bx;
    }
    const b1x = segS2 > 0 ? sx1 / segS2 : 0;
    const b1y = segS2 > 0 ? sy1 / segS2 : 0;
    const b2x = segQuadDet > 1e-9 ? (segLen * sx2 - segS2 * sx0) / segQuadDet : 0;
    const b2y = segQuadDet > 1e-9 ? (segLen * sy2 - segS2 * sy0) / segQuadDet : 0;
    const b0x = (sx0 - b2x * segS2) / segLen;
    const b0y = (sy0 - b2y * segS2) / segLen;

    xRe.fill(0);
    xIm.fill(0);
    yRe.fill(0);
    yIm.fill(0);
    for (let i = 0; i < segLen; i++) {
      const rx = safeFinite(rr[start + i], b0x);
      const bx = safeFinite(br[start + i], b0y);
      const di = i - segMeanIdx;
      xRe[i] = (rx - (b0x + b1x * di + b2x * di * di)) * hann[i];
      yRe[i] = (bx - (b0y + b1y * di + b2y * di * di)) * hann[i];
    }
    fftRadix2(xRe, xIm);
    fftRadix2(yRe, yIm);

    const cRe = new Float64Array(nb);
    const cIm = new Float64Array(nb);
    for (let b = 0; b < nb; b++) {
      const k = b + kMin;
      const xr = xRe[k];
      const xi = xIm[k];
      const yr = yRe[k];
      const yi = yIm[k];
      pxx[b] += xr * xr + xi * xi;
      pyy[b] += yr * yr + yi * yi;
      // X * conj(Y)
      const re = xr * yr + xi * yi;
      const im = xi * yr - xr * yi;
      pxyRe[b] += re;
      pxyIm[b] += im;
      cRe[b] = re;
      cIm[b] = im;
    }
    segRe.push(cRe);
    segIm.push(cIm);
    segments++;
  }
  if (segments < 3) return null;

  // Effective degrees-of-freedom factor for 50%-overlapping Hann segments
  const kEff = Math.max(1.8, 0.9 * segments);
  const freqs: number[] = new Array(nb);
  const rawCoherence: number[] = new Array(nb);
  const coherence: number[] = new Array(nb);
  const crossMag: number[] = new Array(nb);

  for (let b = 0; b < nb; b++) {
    freqs[b] = ((b + kMin) * fs) / nfft;
    const den = pxx[b] * pyy[b];
    const cm = Math.hypot(pxyRe[b], pxyIm[b]);
    const raw = den > 1e-18 ? clamp((cm * cm) / den, 0, 1) : 0;
    // Benignus (1969) 1st-order bias correction: preserves true high coherence while suppressing noise floor
    const bias = ((1 - raw) * (1 - raw)) / kEff;
    rawCoherence[b] = raw;
    coherence[b] = clamp(raw - bias, 0, 1);
    crossMag[b] = cm;
  }

  // Locate dominant respiratory peak from respiration auto-spectrum (0.05..0.40 Hz)
  let peakB = -1;
  let peakV = 0;
  let sumV = 0;
  let cnt = 0;
  for (let b = 0; b < nb; b++) {
    if (freqs[b] < 0.05) continue;
    sumV += pyy[b];
    cnt++;
    if (pyy[b] > peakV) {
      peakV = pyy[b];
      peakB = b;
    }
  }
  if (peakB < 0 || peakV <= 1e-18) return null;
  const breathProminence = cnt > 0 && sumV > 0 ? peakV / (sumV / cnt) : 0;

  let cohSum = 0;
  let cohN = 0;
  for (let b = Math.max(0, peakB - 1); b <= Math.min(nb - 1, peakB + 1); b++) {
    cohSum += coherence[b];
    cohN++;
  }

  // Circular statistics of RR-breath cross-spectral phase across segments at peak bin
  let sRe = 0;
  let sIm = 0;
  let validPhaseSegs = 0;
  for (let s = 0; s < segments; s++) {
    const m = Math.hypot(segRe[s][peakB], segIm[s][peakB]);
    if (m < 1e-18) continue;
    sRe += segRe[s][peakB] / m;
    sIm += segIm[s][peakB] / m;
    validPhaseSegs++;
  }
  const R = validPhaseSegs > 0 ? Math.hypot(sRe, sIm) / validPhaseSegs : 0;
  const phaseDeg = validPhaseSegs > 0 ? (Math.atan2(sIm, sRe) * 180) / Math.PI : 0;

  // Concave-down parabolic sub-bin refinement of spectral peak
  let refinedHz = freqs[peakB];
  if (peakB > 0 && peakB < nb - 1) {
    const a = pyy[peakB - 1];
    const c = pyy[peakB + 1];
    const den = a - 2 * peakV + c;
    if (den < -1e-18) {
      refinedHz += clamp((0.5 * (a - c)) / den, -0.5, 0.5) * (fs / nfft);
    }
  }

  const tailBr: number[] = new Array(n);
  for (let i = 0; i < n; i++) tailBr[i] = br[br.length - n + i];
  const zc = zeroCrossHz(tailBr, fs);
  const breathHz =
    zc !== null && Math.abs(zc - refinedHz) <= 0.08 ? zc : refinedHz;

  const couplingRaw = crossMag.map((cm, b) => cm * coherence[b]);
  let maxC = 1e-18;
  let lfc = 0;
  let hfc = 0;
  for (let b = 0; b < nb; b++) {
    const v = couplingRaw[b];
    if (v > maxC) maxC = v;
    if (freqs[b] < CPC_F_SPLIT) lfc += v;
    else hfc += v;
  }

  // Multi-bin cross-spectral Phase Slope Index around breath peak
  let psiNum = 0;
  let psiDen = 0;
  const psiLo = Math.max(0, peakB - 2);
  const psiHi = Math.min(nb - 2, peakB + 1);
  for (let b = psiLo; b <= psiHi; b++) {
    const denA = Math.sqrt(Math.max(1e-18, pxx[b] * pyy[b]));
    const denB = Math.sqrt(Math.max(1e-18, pxx[b + 1] * pyy[b + 1]));
    const c1Re = pxyRe[b] / denA;
    const c1Im = pxyIm[b] / denA;
    const c2Re = pxyRe[b + 1] / denB;
    const c2Im = pxyIm[b + 1] / denB;
    psiNum += c1Re * c2Im - c1Im * c2Re;
    psiDen += Math.hypot(c1Re, c1Im) * Math.hypot(c2Re, c2Im);
  }
  const phaseSlopePsi = psiDen > 1e-9 ? clamp(psiNum / psiDen, -1, 1) : 0;
  const motionRatio = options?.motionArtifactRatio ?? 0;
  const motionAtten = motionRatio > 2.5 ? clamp(1 - (motionRatio - 2.5) / 5.0, 0.25, 1) : 1;

  return {
    freqs,
    coherence,
    rawCoherence,
    coupling: couplingRaw.map(v => v / maxC),
    segments,
    breathHz,
    breathProminence,
    cpcAtBreath: (cohSum / Math.max(1, cohN)) * 100 * motionAtten,
    phaseDeg,
    phaseStability: clamp(R * 100, 0, 100),
    hfcLfcRatio: lfc > 1e-18 ? hfc / lfc : 0,
    phaseSlopePsi
  };
}

// ---------------------------------------------------------------------------
// RR resampling, ACC 4 Hz ingestion, and cached orbit framing
// ---------------------------------------------------------------------------
export function resampleRrOntoGrid(
  rrIntervals: ArrayLike<number>,
  anchorTsMs: number,
  gridMs: ArrayLike<number>
): number[] {
  const n = rrIntervals.length;
  const gLen = gridMs.length;
  if (n < 4 || gLen === 0 || !Number.isFinite(anchorTsMs)) return [];

  const clean = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    clean[i] = clamp(safeFinite(rrIntervals[i], 850), 280, 2200);
  }

  const times = new Float64Array(n);
  times[n - 1] = anchorTsMs;
  for (let i = n - 2; i >= 0; i--) {
    times[i] = times[i + 1] - clean[i + 1];
  }

  const out = new Array<number>(gLen);
  let j = 0;
  for (let g = 0; g < gLen; g++) {
    const tg = gridMs[g];
    if (!Number.isFinite(tg)) {
      out[g] = clean[n - 1];
      continue;
    }
    if (tg <= times[0]) {
      out[g] = clean[0];
      continue;
    }
    while (j < n - 2 && times[j + 1] < tg) j++;
    if (tg >= times[n - 1]) {
      out[g] = clean[n - 1];
      continue;
    }
    const span = Math.max(1, times[j + 1] - times[j]);
    const f = clamp((tg - times[j]) / span, 0, 1);
    out[g] = clean[j] + (clean[j + 1] - clean[j]) * f;
  }
  return out;
}

export function createAccIngestState(): AccIngestState {
  return {
    lastAccT: 0,
    lastAccWall: 0,
    binStart: 0,
    binSum: [0, 0, 0],
    binN: 0,
    t: [],
    raw: [[], [], []],
    axis: 0,
    dirty: false
  };
}

export function resetAccIngestState(state: AccIngestState): void {
  state.lastAccT = 0;
  state.lastAccWall = 0;
  state.binStart = 0;
  state.binSum = [0, 0, 0];
  state.binN = 0;
  state.t = [];
  state.raw = [[], [], []];
  state.axis = 0;
  state.dirty = true;
}

/**
 * Downsample streaming accelerometer packets onto a uniform 4 Hz grid.
 * Safely detects empty-buffer clears, backwards timestamp resets (e.g. simulator restart),
 * and >2 s pause discontinuities so bandpass filters never ingest jumps or stale tails.
 */
export function ingestAccSamples(
  state: AccIngestState,
  samples: readonly AccSample[] | null | undefined,
  nowWall: number
): { resetDetected: boolean; samplesAdded: number } {
  if (!samples || samples.length === 0) {
    if (state.t.length > 0 || state.lastAccT > 0) {
      resetAccIngestState(state);
      return { resetDetected: true, samplesAdded: 0 };
    }
    return { resetDetected: false, samplesAdded: 0 };
  }

  let resetDetected = false;
  const newestT = samples[samples.length - 1].t;
  // Backwards timestamp jump -> engine or simulator reset with a new clock epoch
  if (state.lastAccT > 0 && newestT < state.lastAccT - 500) {
    resetAccIngestState(state);
    resetDetected = true;
  }

  let added = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!Number.isFinite(s.t) || s.t <= state.lastAccT) continue;
    state.lastAccT = s.t;
    state.lastAccWall = nowWall;

    if (state.binStart === 0) state.binStart = s.t;
    if (s.t - state.binStart > CPC_ACC_GAP_RESET_MS) {
      state.t = [];
      state.raw = [[], [], []];
      state.binStart = s.t;
      state.binSum = [0, 0, 0];
      state.binN = 0;
      state.dirty = true;
      resetDetected = true;
    }

    while (s.t - state.binStart >= CPC_DT_MS) {
      if (state.binN > 0) {
        state.t.push(state.binStart + CPC_DT_MS / 2);
        for (let a = 0; a < 3; a++) state.raw[a].push(state.binSum[a] / state.binN);
      } else if (state.t.length > 0) {
        state.t.push(state.binStart + CPC_DT_MS / 2);
        for (let a = 0; a < 3; a++) {
          const arr = state.raw[a];
          arr.push(arr[arr.length - 1]);
        }
      }
      state.binStart += CPC_DT_MS;
      state.binSum = [0, 0, 0];
      state.binN = 0;
      if (state.t.length > CPC_MAX_SAMPLES) {
        state.t.shift();
        for (let a = 0; a < 3; a++) state.raw[a].shift();
      }
      state.dirty = true;
      added++;
    }

    state.binSum[0] += safeFinite(s.x, 0);
    state.binSum[1] += safeFinite(s.y, 0);
    state.binSum[2] += safeFinite(s.z, 0);
    state.binN++;
  }

  return { resetDetected, samplesAdded: added };
}

/**
 * Select the accelerometer axis with strongest respiratory-band excursion
 * using a 25% sticky hysteresis margin to avoid rapid axis flipping.
 */
export function selectBestBreathAxis(
  filteredAxes: readonly number[][],
  prevAxis: number
): { axis: number; sd: number } {
  const sds = filteredAxes.map(stdOf);
  let best = prevAxis >= 0 && prevAxis < sds.length ? prevAxis : 0;
  for (let a = 0; a < sds.length; a++) {
    if (sds[a] > sds[best] * 1.25) best = a;
  }
  return { axis: best, sd: sds[best] ?? 0 };
}

/**
 * Build normalized Lissajous phase-orbit coordinates outside the 60 fps canvas loop
 * (avoids per-frame array slicing and standard-deviation recomputation).
 */
export function buildOrbitFrame(
  fBreath: ArrayLike<number>,
  fRr: ArrayLike<number>,
  breathHz: number | null,
  source: 'CHEST_ACC' | 'PACER' | 'NONE',
  fs = CPC_FS,
  windowSamples = CPC_WINDOW_SAMPLES
): OrbitFrameCache {
  const n = Math.min(fBreath.length, fRr.length);
  if (n < 24 || source === 'NONE') {
    return {
      ready: false,
      xNorm: new Float32Array(0),
      yNorm: new Float32Array(0),
      count: 0,
      source: 'NONE'
    };
  }

  const periodSec = breathHz && breathHz >= 0.05 ? 1 / breathHz : 10;
  const span = Math.min(n, Math.round(clamp(periodSec * 1.6, 15, 30) * fs));
  const statLen = Math.min(n, windowSamples);

  const statB = new Float64Array(statLen);
  const statR = new Float64Array(statLen);
  for (let i = 0; i < statLen; i++) {
    statB[i] = safeFinite(fBreath[n - statLen + i], 0);
    statR[i] = safeFinite(fRr[n - statLen + i], 0);
  }

  const sb = Math.max(1e-6, safeFinite(stdOf(statB), 0) * 2.4);
  const sr = Math.max(1e-6, safeFinite(stdOf(statR), 0) * 2.4);

  const xNorm = new Float32Array(span);
  const yNorm = new Float32Array(span);
  const offset = n - span;
  for (let i = 0; i < span; i++) {
    xNorm[i] = clamp(safeFinite(fBreath[offset + i], 0) / sb, -1.15, 1.15);
    yNorm[i] = clamp(safeFinite(fRr[offset + i], 0) / sr, -1.15, 1.15);
  }

  return {
    ready: true,
    xNorm,
    yNorm,
    count: span,
    source
  };
}

// ---------------------------------------------------------------------------
// RR buffer fingerprinting & reset detection
// ---------------------------------------------------------------------------
export function fingerprintRrBuffer(arr: readonly number[] | null | undefined): RrBufferFingerprint | null {
  if (!arr || arr.length === 0) return null;
  const n = arr.length;
  return {
    length: n,
    head: arr[0] ?? 0,
    tail1: arr[n - 1] ?? 0,
    tail2: n >= 2 ? arr[n - 2] : 0,
    tail3: n >= 3 ? arr[n - 3] : 0
  };
}

export function detectRrBufferChange(
  prev: RrBufferFingerprint | null,
  next: RrBufferFingerprint | null
): RrBufferTransition {
  if (!next || next.length === 0) return prev ? 'EMPTY' : 'UNCHANGED';
  if (!prev) return 'NEW_BEAT';
  if (next.length < prev.length) return 'RESET';
  if (
    next.length === prev.length &&
    next.head === prev.head &&
    next.tail1 === prev.tail1 &&
    next.tail2 === prev.tail2 &&
    next.tail3 === prev.tail3
  ) {
    return 'UNCHANGED';
  }
  return 'NEW_BEAT';
}

// ---------------------------------------------------------------------------
// Unified Breath Pacer phase mapping (matches computeBaselliArxSplit gating)
// ---------------------------------------------------------------------------
export function computePacerPhaseRad(
  phaseLabel: string | null | undefined,
  progress: number | null | undefined
): number | undefined {
  if (!phaseLabel || typeof progress !== 'number' || !Number.isFinite(progress)) return undefined;
  const p = clamp(progress, 0, 1);
  const label = phaseLabel.toLowerCase();
  if (label.includes('hold') && label.includes('full')) return Math.PI;
  if (label.includes('hold') && label.includes('empty')) return 0;
  if (label.includes('exhale')) return Math.PI + p * Math.PI;
  if (label.includes('inhale')) return p * Math.PI;
  return p * 2 * Math.PI;
}

// ---------------------------------------------------------------------------
// Honest Hardware, Provenance, SQI, & Lock Hysteresis Gates
// ---------------------------------------------------------------------------
/**
 * Fail-closed hardware connection check.
 * Never returns true while `isSimulating` is active.
 */
export function resolveHardwareConnected(
  isConnectedProp: boolean | undefined,
  telemetrySource: SensorSource | undefined,
  isSimulating: boolean
): boolean {
  if (isSimulating) return false;
  if (typeof isConnectedProp === 'boolean') return isConnectedProp;
  if (telemetrySource === 'POLAR_H10_PMD' || telemetrySource === 'BLE_HRM') return true;
  return false;
}

/**
 * Hardware-only persistence gate: localStorage / Coherence Memory snapshots
 * may NEVER persist during simulation or when hardware is disconnected.
 */
export function canPersistCpcHardware(
  hardwareConnected: boolean,
  isSimulating: boolean
): boolean {
  return hardwareConnected && !isSimulating;
}

/**
 * Honest provenance resolver for Cardiopulmonary Coupling metrics.
 *
 * CRITICAL INVARIANT:
 * - Simulated streams, synthetic pacer sine waves, unverified global analyzer proxies,
 *   and disconnected sessions are NEVER labeled 'MEASURED'.
 * - ONLY live connected real-hardware chest accelerometer respiration paired with
 *   live RR intervals qualifies as 'MEASURED'.
 */
export function resolveCpcProvenance(
  source: CpcRespSource,
  hardwareConnected: boolean,
  isSimulating: boolean,
  kind: CpcMetricKind = 'PRIMARY'
): CpcProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'MODEL') return 'MODEL';
  if (isSimulating || !hardwareConnected) return 'MODEL';
  if (source === 'CHEST_ACC') return 'MEASURED';
  return 'MODEL';
}

export function describeRespSource(
  source: CpcRespSource,
  hardwareConnected: boolean,
  isSimulating: boolean,
  lens: CpcLens
): string {
  const plain = lens === 'INTUITIVE';
  if (source === 'NONE') {
    return plain ? 'No breathing signal yet' : 'No breath reference';
  }
  if (isSimulating) {
    if (source === 'CHEST_ACC') {
      return plain ? 'Demo breathing wave (simulated)' : 'Simulated Chest ACC (Synthetic Model)';
    }
    if (source === 'PACER') {
      return plain ? 'Demo heart + Breath Pacer' : 'Simulated RR x Breath Pacer (Model)';
    }
    return plain ? 'Demo estimate (simulated)' : 'Simulated Analyzer Proxy (Model)';
  }
  if (source === 'CHEST_ACC') {
    if (hardwareConnected) {
      return plain ? 'Chest strap movement (Polar H10)' : 'Polar H10 Chest ACC (Measured)';
    }
    return plain ? 'Chest motion buffer (offline)' : 'Chest ACC Buffer (Unverified)';
  }
  if (source === 'PACER') {
    return plain ? 'Breath Pacer guide (target wave)' : 'Breath Pacer Reference (Synthetic Model)';
  }
  return plain
    ? 'Estimated from heartbeat (rough)'
    : 'Global Analyzer (EDR/ACC Proxy, Model)';
}

export function evaluateCpcQuality({
  epochRejected = false,
  artifactRate = 0,
  diagnostics,
  rrFresh,
  accFresh,
  pacerActive,
  validSamples,
  source,
  confidence,
  cpc,
  isConnected,
  isSimulating = false
}: CpcQualityParams): CpcQualityState {
  const hardwareConnected = resolveHardwareConnected(
    isConnected,
    diagnostics?.telemetry?.source,
    isSimulating
  );

  const diagEpochRejected = Boolean(diagnostics?.sanitizerReport?.epochRejected);
  const diagArtifactRate = diagnostics?.sanitizerReport
    ? Math.max(0, 1 - safeFinite(diagnostics.sanitizerReport.validEpochPct, 100) / 100)
    : safeFinite(diagnostics?.readinessArtifacts ?? 0, 0) / 100;

  const effectiveEpochRejected = Boolean(epochRejected || diagEpochRejected);
  const effectiveArtifactRate = clamp(
    Math.max(safeFinite(artifactRate, 0), diagArtifactRate),
    0,
    1
  );
  const signalNoisy =
    effectiveEpochRejected || effectiveArtifactRate > CPC_ARTIFACT_GATE_RATE;

  const warmupTargetSec = CPC_MIN_SAMPLES / CPC_FS;
  const warmupSec = Math.min(warmupTargetSec, Math.max(0, validSamples / CPC_FS));
  const warmupPct = clamp((warmupSec / warmupTargetSec) * 100, 0, 100);
  const hasActiveBreathInput = accFresh || pacerActive;
  const isWarmingUp = hasActiveBreathInput && rrFresh && validSamples < CPC_MIN_SAMPLES;

  const canEvaluateLock =
    !signalNoisy &&
    rrFresh &&
    cpc !== null &&
    (source === 'CHEST_ACC' || source === 'PACER') &&
    confidence !== 'LOW' &&
    confidence !== 'NONE';

  const canPersistHardware = canPersistCpcHardware(hardwareConnected, isSimulating);
  const canLogToMemory =
    canPersistHardware &&
    !signalNoisy &&
    rrFresh &&
    source === 'CHEST_ACC' &&
    cpc !== null &&
    confidence !== 'LOW' &&
    confidence !== 'NONE';

  return {
    hardwareConnected,
    effectiveEpochRejected,
    effectiveArtifactRate,
    signalNoisy,
    warmupSec,
    warmupTargetSec,
    warmupPct,
    isWarmingUp,
    canEvaluateLock,
    canPersistHardware,
    canLogToMemory
  };
}

/**
 * Pure 1 Hz lock hysteresis update.
 * Pauses streak entry when SQI gate (`signalNoisy`) is active so noisy epochs
 * never trigger false phase-lock confirmations or chimes.
 */
export function stepLockHysteresis(
  prev: LockHysteresisState,
  params: {
    cpc: number | null;
    phaseStability: number | null;
    confidence: CpcConfidence;
    hasSpectral: boolean;
    threshold: number;
    signalNoisy: boolean;
    rrFresh: boolean;
  }
): LockHysteresisStep {
  const { cpc, phaseStability, confidence, hasSpectral, threshold, signalNoisy, rrFresh } = params;

  if (signalNoisy) {
    // Freeze lock progression during transient beat noise; do not fire lock chimes
    return {
      state: { ...prev, enterCount: 0 },
      justLocked: false
    };
  }

  const canEnter =
    rrFresh &&
    cpc !== null &&
    hasSpectral &&
    phaseStability !== null &&
    confidence !== 'LOW' &&
    confidence !== 'NONE' &&
    cpc >= threshold &&
    phaseStability >= 50;

  const mustExit =
    !rrFresh ||
    cpc === null ||
    !hasSpectral ||
    cpc < threshold - CPC_LOCK_EXIT_MARGIN;

  if (!prev.locked) {
    const enterCount = canEnter ? prev.enterCount + 1 : 0;
    if (enterCount >= CPC_LOCK_HOLD_S) {
      return {
        state: { locked: true, enterCount: CPC_LOCK_HOLD_S, exitCount: 0 },
        justLocked: true
      };
    }
    return {
      state: { locked: false, enterCount, exitCount: 0 },
      justLocked: false
    };
  }

  const exitCount = mustExit ? prev.exitCount + 1 : 0;
  if (exitCount >= CPC_LOCK_HOLD_S) {
    return {
      state: { locked: false, enterCount: 0, exitCount: 0 },
      justLocked: false
    };
  }
  return {
    state: { locked: true, enterCount: prev.enterCount, exitCount },
    justLocked: false
  };
}

/** Compute recent 60 s HR (bpm) and RMSSD (ms) from beat-to-beat RR array, early and missed beats repaired. */
export function summarizeRecentRr(rawRr: readonly number[]): { bpm: number; rmssd: number; meanRrMs: number } {
  const rr = rawRr ? reconstructBeatsKamath(rawRr.slice(-240)).nnIntervals : [];
  if (rr.length < 3) return { bpm: 0, rmssd: 0, meanRrMs: 0 };
  let acc = 0;
  let k = rr.length - 1;
  while (k > 0 && acc < 60000) {
    acc += clamp(safeFinite(rr[k], 850), 280, 2200);
    k--;
  }
  const start = Math.max(0, k);
  const count = rr.length - start;
  if (count < 3) return { bpm: 0, rmssd: 0, meanRrMs: 0 };

  let sum = 0;
  let sq = 0;
  for (let i = start; i < rr.length; i++) {
    const v = clamp(safeFinite(rr[i], 850), 280, 2200);
    sum += v;
    if (i > start) {
      const prev = clamp(safeFinite(rr[i - 1], 850), 280, 2200);
      const d = v - prev;
      sq += d * d;
    }
  }
  const meanRrMs = sum / count;
  const bpm = meanRrMs > 0 ? 60000 / meanRrMs : 0;
  const rmssd = Math.sqrt(sq / Math.max(1, count - 1));
  return {
    bpm: Math.round(bpm),
    rmssd: Math.round(rmssd),
    meanRrMs: Math.round(meanRrMs)
  };
}
