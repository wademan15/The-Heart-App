/**
 * Dyadic "Two-Heart" Synchronization DSP & Dual-BLE Partner B Receiver
 * Computes uniform-grid Cross-Spectral HRV Coherence, Phase-Locking Value (PLV),
 * and directional Cross-Correlation Lead/Lag between Subject A and Partner B.
 */

export type PartnerSourceMode = 'IDLE' | 'BLE_HRM_B' | 'SIM_COUPLED';
export type SimPartnerRegime = 'COUPLED_MIRROR' | 'LEAD_LAG' | 'INDEPENDENT' | 'ANTI_PHASE';

export interface DyadicMetrics {
  ready: boolean;
  crossCoherence: number;   // 0 - 100 %
  plv: number;              // 0.00 - 1.00 Phase-Locking Value
  leadLagSec: number;       // + = Subject A leads Partner B, - = Partner B leads Subject A
  phaseDiffDeg: number;     // -180 .. +180 instantaneous mean phase offset
  state: 'CALIBRATING' | 'DEEP_SYNC' | 'ENTRAINING' | 'PARTIAL' | 'INDEPENDENT';
  traceA: number[];         // Resampled detrended BPM trace A (last 60 pts @ 2 Hz)
  traceB: number[];         // Resampled detrended BPM trace B (last 60 pts @ 2 Hz)
}

/**
 * Resample an RR interval array (ms) onto a uniform grid of `count` samples at `fs` Hz.
 */
function resampleRRToBpmGrid(rrMs: number[], count: number, fs: number): Float64Array | null {
  if (!rrMs || rrMs.length < 8) return null;

  // Build cumulative time series from end backwards
  const n = rrMs.length;
  const times = new Float64Array(n);
  const bpms = new Float64Array(n);
  let accT = 0;
  for (let i = 0; i < n; i++) {
    const rr = Math.max(320, Math.min(1800, rrMs[i]));
    accT += rr / 1000;
    times[i] = accT;
    bpms[i] = 60000 / rr;
  }

  const totalSpan = times[n - 1] - times[0];
  const desiredSpan = (count - 1) / fs;
  if (totalSpan < Math.min(8, desiredSpan * 0.45)) return null;

  const endT = times[n - 1];
  const startT = Math.max(times[0], endT - desiredSpan);
  const dt = (endT - startT) / (count - 1);

  const out = new Float64Array(count);
  let idx = 0;
  let mean = 0;
  for (let k = 0; k < count; k++) {
    const t = startT + k * dt;
    while (idx < n - 2 && times[idx + 1] < t) idx++;
    const t0 = times[idx];
    const t1 = times[idx + 1];
    const frac = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 0;
    const val = bpms[idx] + frac * (bpms[idx + 1] - bpms[idx]);
    out[k] = val;
    mean += val;
  }
  mean /= count;

  // Detrend (remove mean)
  for (let k = 0; k < count; k++) out[k] -= mean;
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
 * Fast discrete Hilbert transform via radix-2 FFT (N = 64) to extract instantaneous phase angles.
 */
function analyticPhases(signal: Float64Array): Float64Array {
  const N = signal.length;
  const re = new Float64Array(signal);
  const im = new Float64Array(N);

  fftRadix2(re, im, false);

  // Zero negative frequencies, double positive frequencies (analytic signal)
  const half = N >> 1;
  for (let k = 1; k < half; k++) {
    re[k] *= 2;
    im[k] *= 2;
  }
  for (let k = half + 1; k < N; k++) {
    re[k] = 0;
    im[k] = 0;
  }

  fftRadix2(re, im, true);

  const phases = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    phases[n] = Math.atan2(im[n], re[n]);
  }
  return phases;
}

export function computeDyadicSync(rrA: number[], rrB: number[]): DyadicMetrics {
  const N = 64;
  const fs = 2.0; // 2 Hz -> 32s window
  const sigA = resampleRRToBpmGrid(rrA.slice(-60), N, fs);
  const sigB = resampleRRToBpmGrid(rrB.slice(-60), N, fs);

  if (!sigA || !sigB) {
    return {
      ready: false,
      crossCoherence: 0,
      plv: 0,
      leadLagSec: 0,
      phaseDiffDeg: 0,
      state: 'CALIBRATING',
      traceA: [],
      traceB: []
    };
  }

  // 1. Instantaneous Phase-Locking Value (PLV) over interior points to avoid edge artifacts
  const phA = analyticPhases(sigA);
  const phB = analyticPhases(sigB);
  let sumCos = 0;
  let sumSin = 0;
  const trim = 6;
  const count = N - 2 * trim;
  for (let i = trim; i < N - trim; i++) {
    const dPhi = phA[i] - phB[i];
    sumCos += Math.cos(dPhi);
    sumSin += Math.sin(dPhi);
  }
  const plv = Math.min(1, Math.sqrt(sumCos * sumCos + sumSin * sumSin) / Math.max(1, count));
  const phaseDiffDeg = (Math.atan2(sumSin, sumCos) * 180) / Math.PI;

  // 2. Normalized Cross-Correlation across lags [-4s .. +4s] (steps of 0.5s)
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < N; i++) {
    normA += sigA[i] * sigA[i];
    normB += sigB[i] * sigB[i];
  }
  const denom = Math.sqrt(normA * normB) + 1e-9;

  const maxLagBins = 8; // ±4.0 sec
  let bestCorr = -2;
  let bestLag = 0;
  for (let lag = -maxLagBins; lag <= maxLagBins; lag++) {
    let dot = 0;
    for (let i = 0; i < N; i++) {
      const j = i + lag;
      if (j >= 0 && j < N) {
        dot += sigA[i] * sigB[j];
      }
    }
    const r = dot / denom;
    if (r > bestCorr) {
      bestCorr = r;
      bestLag = lag;
    }
  }
  const leadLagSec = +(bestLag / fs).toFixed(2);

  // 3. Band-limited Cross-Spectral Coherence (0.04–0.25 Hz) via radix-2 FFT
  const reA = new Float64Array(N);
  const imA = new Float64Array(N);
  const reB = new Float64Array(N);
  const imB = new Float64Array(N);
  const invNm1 = (2 * Math.PI) / (N - 1);
  for (let n = 0; n < N; n++) {
    const win = 0.5 * (1 - Math.cos(invNm1 * n));
    reA[n] = sigA[n] * win;
    reB[n] = sigB[n] * win;
  }
  fftRadix2(reA, imA, false);
  fftRadix2(reB, imB, false);

  let numReal = 0;
  let numImag = 0;
  let pAA = 0;
  let pBB = 0;
  for (let k = 1; k <= 8; k++) {
    const ar = reA[k], ai = imA[k], br = reB[k], bi = imB[k];
    numReal += ar * br + ai * bi;
    numImag += ai * br - ar * bi;
    pAA += ar * ar + ai * ai;
    pBB += br * br + bi * bi;
  }
  const magCross = Math.sqrt(numReal * numReal + numImag * numImag);
  const specCoh = pAA * pBB > 1e-9 ? Math.min(1, magCross / Math.sqrt(pAA * pBB)) : 0;
  const crossCoherence = Math.round(Math.max(0, Math.min(100, (specCoh * 0.65 + plv * 0.35) * 100)));

  const state: DyadicMetrics['state'] =
    plv >= 0.75 && crossCoherence >= 72
      ? 'DEEP_SYNC'
      : plv >= 0.55 || crossCoherence >= 55
        ? 'ENTRAINING'
        : plv >= 0.35
          ? 'PARTIAL'
          : 'INDEPENDENT';

  return {
    ready: true,
    crossCoherence,
    plv: +plv.toFixed(2),
    leadLagSec,
    phaseDiffDeg: +phaseDiffDeg.toFixed(1),
    state,
    traceA: Array.from(sigA.slice(-48)).map(v => +v.toFixed(2)),
    traceB: Array.from(sigB.slice(-48)).map(v => +v.toFixed(2))
  };
}

/**
 * Parse standard BLE Heart Rate Measurement characteristic (0x2A37) for Partner B strap.
 */
export function parseBleHeartRatePacket(value: DataView): { bpm: number; rrs: number[] } {
  const flags = value.getUint8(0);
  const is16Bit = (flags & 0x01) !== 0;
  let offset = 1;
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
