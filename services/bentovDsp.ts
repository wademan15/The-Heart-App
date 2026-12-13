/**
 * Bentov Narrowband 4.5–9.5 Hz Aortic Standing-Wave & Mechanical Rest-Point DSP
 * Operates directly on the live 3-axis thoracic accelerometer stream
 * (Polar H10 200 Hz PMD ACC or ODE Simulator ACC).
 *
 * Key upgrades:
 * - Gravity-aligned orientation-invariant thoracic axis projection
 * - Zero-phase 2nd-order Butterworth bandpass (3.0–10.5 Hz, forward-backward) with
 *   exact per-bin transfer-function magnitude compensation (unbiased mG output)
 * - Hann-windowed Goertzel spectrum + 3-point parabolic peak frequency interpolation
 * - Parseval-calibrated narrowband RMS amplitude (both 4.0s standard & 2.0s fast window)
 * - Sample-rate-invariant zero-velocity turning-point detector with oscilloscope indices
 */

export interface AccSamplePoint {
  t: number; // ms
  x: number; // G
  y: number; // G
  z: number; // G
}

export interface BentovSpectrumBin {
  f: number; // Hz
  p: number; // Filter-compensated linear peak amplitude (mG)
}

export interface BentovAnalysisResult {
  hasData: boolean;
  sampleRateHz: number;
  spectrum: BentovSpectrumBin[];
  peakFreqHz: number;            // Parabolic-interpolated peak frequency (0.01 Hz precision)
  bandAmplitudeMg: number;       // Parseval-calibrated RMS mG in 6.5–7.8 Hz standing-wave band (4.0s)
  fastBandAmplitudeMg: number;   // Fast 2.0s window RMS mG (uncontaminated during exhale-pause)
  spectralPurity: number;        // 0–100% narrowband concentration around peak
  qFactor: number;               // Estimated resonator Q-factor (f0 / FWHM)
  restPointsPerSec: number;      // Sample-rate-invariant zero-velocity turning points / sec (~14/s at 7 Hz)
  brainMicroAccelMm: number;     // Estimated cranial displacement (Bentov 0.005–0.010 mm model)
  schumannOffsetHz: number;      // |peakFreqHz - 7.83| Hz
  inStandingWaveZone: boolean;
  verticalTrace: number[];       // Recent zero-phase bandpassed oscillations (mG) for oscilloscope
  verticalTraceTimes: number[];  // Exact millisecond timestamps aligned 1:1 with verticalTrace
  turningPointIndices: number[]; // Indices within verticalTrace where mechanical rest points occur
  gravityAlignedAxis: string;    // Diagnostic label of dominant detected gravity axis
}

export const BENTOV_TARGET_MIN_HZ = 6.8;
export const BENTOV_TARGET_MAX_HZ = 7.5;
export const BENTOV_BAND_MIN_HZ = 6.5;
export const BENTOV_BAND_MAX_HZ = 7.8;
export const SCHUMANN_FUNDAMENTAL_HZ = 7.83;

export const EMPTY_BENTOV_ANALYSIS: BentovAnalysisResult = {
  hasData: false,
  sampleRateHz: 0,
  spectrum: [],
  peakFreqHz: 7.0,
  bandAmplitudeMg: 0,
  fastBandAmplitudeMg: 0,
  spectralPurity: 0,
  qFactor: 0,
  restPointsPerSec: 0,
  brainMicroAccelMm: 0,
  schumannOffsetHz: 0.83,
  inStandingWaveZone: false,
  verticalTrace: [],
  verticalTraceTimes: [],
  turningPointIndices: [],
  gravityAlignedAxis: 'Y'
};

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designButterworthLowpass(fc: number, fs: number): BiquadCoeffs {
  const safeFc = Math.max(0.5, Math.min(fs * 0.45, fc));
  const k = Math.tan((Math.PI * safeFc) / fs);
  const k2 = k * k;
  const sqrt2k = Math.SQRT2 * k;
  const norm = 1 / (1 + sqrt2k + k2);
  return {
    b0: k2 * norm,
    b1: 2 * k2 * norm,
    b2: k2 * norm,
    a1: 2 * (k2 - 1) * norm,
    a2: (1 - sqrt2k + k2) * norm
  };
}

function designButterworthHighpass(fc: number, fs: number): BiquadCoeffs {
  const safeFc = Math.max(0.2, Math.min(fs * 0.42, fc));
  const k = Math.tan((Math.PI * safeFc) / fs);
  const k2 = k * k;
  const sqrt2k = Math.SQRT2 * k;
  const norm = 1 / (1 + sqrt2k + k2);
  return {
    b0: norm,
    b1: -2 * norm,
    b2: norm,
    a1: 2 * (k2 - 1) * norm,
    a2: (1 - sqrt2k + k2) * norm
  };
}

/**
 * Evaluate |H(e^(j*w))| of a biquad at frequency f (Hz) so we can compensate
 * any residual passband roll-off across 4.5–9.5 Hz.
 */
function biquadMag(c: BiquadCoeffs, f: number, fs: number): number {
  const w = (2 * Math.PI * f) / fs;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);
  const numRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const numIm = -(c.b1 * sin1 + c.b2 * sin2);
  const denRe = 1 + c.a1 * cos1 + c.a2 * cos2;
  const denIm = -(c.a1 * sin1 + c.a2 * sin2);
  const numMag = Math.hypot(numRe, numIm);
  const denMag = Math.max(1e-9, Math.hypot(denRe, denIm));
  return numMag / denMag;
}

/**
 * Forward-backward (zero-phase) biquad filter with mirror-padded edges
 * to eliminate startup transients and phase distortion.
 */
function filtfiltBiquad(input: Float64Array, c: BiquadCoeffs): Float64Array {
  const n = input.length;
  const pad = Math.min(24, Math.max(4, Math.floor(n / 6)));
  const total = n + pad * 2;
  const work = new Float64Array(total);

  // Odd-symmetric reflection around endpoints (minimizes step discontinuity)
  const first = input[0];
  const last = input[n - 1];
  for (let i = 0; i < pad; i++) {
    work[pad - 1 - i] = 2 * first - input[Math.min(n - 1, i + 1)];
    work[pad + n + i] = 2 * last - input[Math.max(0, n - 2 - i)];
  }
  work.set(input, pad);

  // Forward pass (Direct Form II Transposed)
  const fwd = new Float64Array(total);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < total; i++) {
    const x = work[i];
    const y = c.b0 * x + z1;
    z1 = c.b1 * x - c.a1 * y + z2;
    z2 = c.b2 * x - c.a2 * y;
    fwd[i] = y;
  }

  // Backward pass
  const out = new Float64Array(n);
  z1 = 0;
  z2 = 0;
  for (let i = total - 1; i >= 0; i--) {
    const x = fwd[i];
    const y = c.b0 * x + z1;
    z1 = c.b1 * x - c.a1 * y + z2;
    z2 = c.b2 * x - c.a2 * y;
    if (i >= pad && i < pad + n) {
      out[i - pad] = y;
    }
  }
  return out;
}

/**
 * Compute Parseval-calibrated narrowband RMS amplitude (mG) on a pre-filtered slice
 * over [BENTOV_BAND_MIN_HZ, BENTOV_BAND_MAX_HZ] using Hann-windowed Goertzel bins.
 */
function computeBandRmsMg(
  bp: Float64Array,
  startIdx: number,
  endIdx: number,
  fs: number,
  hpC: BiquadCoeffs,
  lpC: BiquadCoeffs
): number {
  const len = endIdx - startIdx;
  if (len < 24) return 0;

  const windowed = new Float64Array(len);
  let hannSum = 0;
  const invNm1 = (2 * Math.PI) / Math.max(1, len - 1);
  for (let i = 0; i < len; i++) {
    const w = 0.5 * (1 - Math.cos(invNm1 * i));
    windowed[i] = bp[startIdx + i] * w;
    hannSum += w;
  }

  const invFs = 1 / Math.max(1, fs);
  const normScale = 2 / Math.max(1, hannSum);
  const spanSec = Math.max(0.25, (len - 1) * invFs);
  // Hann window equivalent noise bandwidth (Hz)
  const enbwHz = 1.5 / spanSec;
  const df = 0.1;

  let powerSum = 0;
  for (let f = BENTOV_BAND_MIN_HZ; f <= BENTOV_BAND_MAX_HZ + 1e-6; f += df) {
    const omega = 2 * Math.PI * f * invFs;
    const cosW = Math.cos(omega);
    const sinW = Math.sin(omega);
    const coeff = 2 * cosW;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < len; i++) {
      const s0 = windowed[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const re = s1 - s2 * cosW;
    const im = s2 * sinW;
    // Zero-phase filtfilt squares the single-pass magnitude response
    const hpMag = biquadMag(hpC, f, fs);
    const lpMag = biquadMag(lpC, f, fs);
    const filtGain = Math.max(0.2, hpMag * hpMag * lpMag * lpMag);
    const peakAmp = (Math.hypot(re, im) * normScale) / filtGain;
    // RMS^2 of sinusoid = peakAmp^2 / 2
    powerSum += 0.5 * peakAmp * peakAmp;
  }

  // Normalize oversampled df grid by Hann ENBW so single-tone RMS equals A / sqrt(2)
  const calibratedPower = powerSum * (df / Math.max(df, enbwHz));
  return Math.sqrt(Math.max(0, calibratedPower));
}

// Lightweight memoization cache to avoid redundant recomputation if multiple
// main-thread callers invoke analyzeBentovStandingWave on the same buffer snapshot.
let lastCacheKey = '';
let lastCacheResult: BentovAnalysisResult | null = null;
let lastBentovSensorVec: [number, number, number] = [0, 0, 1];

export function resetBentovCache(): void {
  lastCacheKey = '';
  lastCacheResult = null;
  lastBentovSensorVec = [0, 0, 1];
}

/**
 * Compute zero-phase Butterworth-filtered, Hann-windowed narrowband DFT across
 * 4.5–9.5 Hz (0.1 Hz spacing + parabolic peak refinement) and sample-rate-invariant
 * mechanical rest-point detection from recent 3-axis thoracic ACC samples.
 */
export function analyzeBentovStandingWave(
  rawSamples: AccSamplePoint[],
  windowSec: number = 4.0
): BentovAnalysisResult {
  if (!rawSamples || rawSamples.length < 40 || !Number.isFinite(windowSec) || windowSec <= 0) {
    return EMPTY_BENTOV_ANALYSIS;
  }
  const samples = rawSamples.filter(
    s => s && Number.isFinite(s.t) && Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z)
  );
  if (samples.length < 40) {
    return EMPTY_BENTOV_ANALYSIS;
  }

  const first = samples[0];
  const mid = samples[samples.length >> 1];
  const last = samples[samples.length - 1];
  const latestT = last.t;
  const fp = `${first.x.toFixed(4)},${first.y.toFixed(4)},${first.z.toFixed(4)}|${mid.x.toFixed(4)},${mid.y.toFixed(4)},${mid.z.toFixed(4)}|${last.x.toFixed(4)},${last.y.toFixed(4)},${last.z.toFixed(4)}`;
  const cacheKey = `${samples.length}:${latestT.toFixed(1)}:${windowSec}:${fp}`;
  if (cacheKey === lastCacheKey && lastCacheResult) {
    return lastCacheResult;
  }

  // Extract trailing windowSec of samples
  const cutoffT = latestT - windowSec * 1000;
  let startIdx = samples.length - 1;
  while (startIdx > 0 && samples[startIdx].t >= cutoffT) {
    startIdx--;
  }
  const slice = samples.slice(startIdx);
  const N = slice.length;
  if (N < 32) {
    return EMPTY_BENTOV_ANALYSIS;
  }

  // Robust sample rate estimation: blend total span with median dt to dampen BLE/timer jitter
  const spanSec = Math.max(0.25, (slice[N - 1].t - slice[0].t) / 1000);
  const spanFs = (N - 1) / spanSec;
  let validDtSum = 0;
  let validDtCount = 0;
  for (let i = 1; i < N; i++) {
    const d = slice[i].t - slice[i - 1].t;
    if (d > 1 && d < 80) {
      validDtSum += d;
      validDtCount++;
    }
  }
  const meanDtFs = validDtCount > 10 ? 1000 / (validDtSum / validDtCount) : spanFs;
  const fs = Math.max(20, Math.min(400, 0.5 * spanFs + 0.5 * meanDtFs));

  // 1. Gravity-aligned orientation-invariant thoracic axis projection
  // Estimate static gravity vector g = (meanX, meanY, meanZ) over the window
  let meanX = 0;
  let meanY = 0;
  let meanZ = 0;
  for (let i = 0; i < N; i++) {
    meanX += slice[i].x;
    meanY += slice[i].y;
    meanZ += slice[i].z;
  }
  meanX /= N;
  meanY /= N;
  meanZ /= N;

  const gNorm = Math.hypot(meanX, meanY, meanZ);
  let gx = 0;
  let gy = 1;
  let gz = 0;
  let gravityAlignedAxis = 'Y';
  if (gNorm > 0.25) {
    gx = meanX / gNorm;
    gy = meanY / gNorm;
    gz = meanZ / gNorm;
    const ax = Math.abs(gx);
    const ay = Math.abs(gy);
    const az = Math.abs(gz);
    gravityAlignedAxis = ay >= ax && ay >= az ? 'Y' : az >= ax ? 'Z' : 'X';
  }

  // Construct an anteroposterior axis orthogonal to gravity (favoring Z unless Z is gravity)
  const refX = Math.abs(gz) < 0.85 ? 0 : 1;
  const refY = 0;
  const refZ = Math.abs(gz) < 0.85 ? 1 : 0;
  const dotRefG = refX * gx + refY * gy + refZ * gz;
  let apx = refX - dotRefG * gx;
  let apy = refY - dotRefG * gy;
  let apz = refZ - dotRefG * gz;
  const apNorm = Math.hypot(apx, apy, apz);
  if (apNorm > 1e-4) {
    apx /= apNorm;
    apy /= apNorm;
    apz /= apNorm;
  }

  // 3rd orthonormal basis vector (lat = g x ap) completes 3D thoracic basis (critical for supine meditation)
  const rawLx = gy * apz - gz * apy;
  const rawLy = gz * apx - gx * apz;
  const rawLz = gx * apy - gy * apx;
  const latNorm = Math.hypot(rawLx, rawLy, rawLz) || 1;
  const lx = rawLx / latNorm;
  const ly = rawLy / latNorm;
  const lz = rawLz / latNorm;

  // Project 3 orthogonal axes separately (mG) and combine via quadrature magnitude hypot(P_vert, P_ap, P_lat)
  const rawVert = new Float64Array(N);
  const rawAp = new Float64Array(N);
  const rawLat = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const dx = slice[i].x - meanX;
    const dy = slice[i].y - meanY;
    const dz = slice[i].z - meanZ;
    rawVert[i] = (dx * gx + dy * gy + dz * gz) * 1000;
    rawAp[i] = (dx * apx + dy * apy + dz * apz) * 1000;
    rawLat[i] = (dx * lx + dy * ly + dz * lz) * 1000;
  }

  // 2. Zero-phase 2nd-order Butterworth bandpass (3.0–10.5 Hz, effective 4th-order 24 dB/oct)
  const hpCoeffs = designButterworthHighpass(3.0, fs);
  const lpCoeffs = designButterworthLowpass(10.5, fs);
  const bpVert = filtfiltBiquad(filtfiltBiquad(rawVert, hpCoeffs), lpCoeffs);
  const bpAp = filtfiltBiquad(filtfiltBiquad(rawAp, hpCoeffs), lpCoeffs);
  const bpLat = filtfiltBiquad(filtfiltBiquad(rawLat, hpCoeffs), lpCoeffs);

  // 3. Hann-windowed narrowband Goertzel DFT across 4.5–9.5 Hz (51 bins, 0.1 Hz spacing)
  const winVert = new Float64Array(N);
  const winAp = new Float64Array(N);
  const winLat = new Float64Array(N);
  let hannSum = 0;
  const invNm1 = (2 * Math.PI) / Math.max(1, N - 1);
  for (let n = 0; n < N; n++) {
    const win = 0.5 * (1 - Math.cos(invNm1 * n));
    winVert[n] = bpVert[n] * win;
    winAp[n] = bpAp[n] * win;
    winLat[n] = bpLat[n] * win;
    hannSum += win;
  }

  const spectrum: BentovSpectrumBin[] = new Array(51);
  let totalPower = 0;
  let bandPowerSum = 0;
  let peakBinIdx = 25; // 7.0 Hz default
  let peakMag = 0;

  const invFs = 1 / fs;
  const normScale = 2 / Math.max(1, hannSum);
  const enbwHz = 1.5 / Math.max(0.25, (N - 1) * invFs);
  const df = 0.1;

  for (let k = 0; k <= 50; k++) {
    const f = +(4.5 + k * df).toFixed(2);
    const omegaBin = 2 * Math.PI * f * invFs;
    const cosW = Math.cos(omegaBin);
    const sinW = Math.sin(omegaBin);
    const coeff = 2 * cosW;

    let sv1 = 0;
    let sv2 = 0;
    let sa1 = 0;
    let sa2 = 0;
    let sl1 = 0;
    let sl2 = 0;
    for (let n = 0; n < N; n++) {
      const sv0 = winVert[n] + coeff * sv1 - sv2;
      sv2 = sv1;
      sv1 = sv0;

      const sa0 = winAp[n] + coeff * sa1 - sa2;
      sa2 = sa1;
      sa1 = sa0;

      const sl0 = winLat[n] + coeff * sl1 - sl2;
      sl2 = sl1;
      sl1 = sl0;
    }

    const reV = sv1 - sv2 * cosW;
    const imV = sv2 * sinW;
    const reA = sa1 - sa2 * cosW;
    const imA = sa2 * sinW;
    const reL = sl1 - sl2 * cosW;
    const imL = sl2 * sinW;

    // Compensate zero-phase filter magnitude squared at bin f for unbiased mG
    const hpMag = biquadMag(hpCoeffs, f, fs);
    const lpMag = biquadMag(lpCoeffs, f, fs);
    const filtGain = Math.max(0.25, hpMag * hpMag * lpMag * lpMag);
    const magVert = (Math.hypot(reV, imV) * normScale) / filtGain;
    const magAp = (Math.hypot(reA, imA) * normScale) / filtGain;
    const magLat = (Math.hypot(reL, imL) * normScale) / filtGain;
    const mag = Math.hypot(magVert, magAp, magLat);

    spectrum[k] = { f, p: +mag.toFixed(3) };
    const pwr = mag * mag;
    totalPower += pwr;

    if (f >= BENTOV_BAND_MIN_HZ - 1e-6 && f <= BENTOV_BAND_MAX_HZ + 1e-6) {
      bandPowerSum += 0.5 * pwr; // RMS^2
    }
    if (f >= 5.5 && f <= 8.5 && mag > peakMag) {
      peakMag = mag;
      peakBinIdx = k;
    }
  }

  // 4. 3-Point Parabolic Peak Frequency Interpolation (0.01 Hz continuous precision)
  let peakFreqHz = spectrum[peakBinIdx].f;
  if (peakBinIdx > 0 && peakBinIdx < spectrum.length - 1 && peakMag > 1e-6) {
    const yL = spectrum[peakBinIdx - 1].p;
    const yC = spectrum[peakBinIdx].p;
    const yR = spectrum[peakBinIdx + 1].p;
    const denom = yL - 2 * yC + yR;
    if (denom < -1e-9) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (yL - yR)) / denom));
      peakFreqHz = +(spectrum[peakBinIdx].f + delta * df).toFixed(2);
    }
  }

  // Narrowband spectral purity within ±0.45 Hz of refined peak vs total 4.5–9.5 Hz energy
  let peakNeighborhoodPower = 0;
  for (let i = 0; i < spectrum.length; i++) {
    if (Math.abs(spectrum[i].f - peakFreqHz) <= 0.45) {
      peakNeighborhoodPower += spectrum[i].p * spectrum[i].p;
    }
  }
  const spectralPurity =
    totalPower > 1e-6
      ? Math.max(0, Math.min(100, (peakNeighborhoodPower / totalPower) * 100))
      : 0;

  // Estimate resonator Q-factor from -3 dB (0.707 * peak) half-power bandwidth
  const halfPowerMag = peakMag * Math.SQRT1_2;
  let leftHz = spectrum[0].f;
  for (let i = peakBinIdx; i > 0; i--) {
    if (spectrum[i].p <= halfPowerMag) {
      leftHz = spectrum[i].f;
      break;
    }
  }
  let rightHz = spectrum[spectrum.length - 1].f;
  for (let i = peakBinIdx; i < spectrum.length - 1; i++) {
    if (spectrum[i].p <= halfPowerMag) {
      rightHz = spectrum[i].f;
      break;
    }
  }
  const fwhmHz = Math.max(0.35, rightHz - leftHz);
  const qFactor = Math.min(25, +(peakFreqHz / fwhmHz).toFixed(1));

  // Parseval-calibrated RMS amplitude in 6.5–7.8 Hz band (mG)
  const bandAmplitudeMg = Math.sqrt(Math.max(0, bandPowerSum * (df / Math.max(df, enbwHz))));

  // Fast 2.0s trailing band RMS combining 3 orthogonal axes (vert + AP + Lat)
  const fastCount = Math.min(N, Math.max(32, Math.round(fs * 2.0)));
  const fastBandAmplitudeMg =
    fastCount < N - 8
      ? Math.hypot(
          computeBandRmsMg(bpVert, N - fastCount, N, fs, hpCoeffs, lpCoeffs),
          computeBandRmsMg(bpAp, N - fastCount, N, fs, hpCoeffs, lpCoeffs),
          computeBandRmsMg(bpLat, N - fastCount, N, fs, hpCoeffs, lpCoeffs)
        )
      : bandAmplitudeMg;

  // 5. 3D Principal Standing-Wave Axis + True Zero-Velocity Turning-Point Detection
  let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
  for (let i = 0; i < N; i++) {
    const v0 = bpVert[i];
    const v1 = bpAp[i];
    const v2 = bpLat[i];
    c00 += v0 * v0; c01 += v0 * v1; c02 += v0 * v2;
    c11 += v1 * v1; c12 += v1 * v2; c22 += v2 * v2;
  }
  let u0 = c00 >= c11 && c00 >= c22 ? 1 : 0.25;
  let u1 = c11 > c00 && c11 >= c22 ? 1 : 0.25;
  let u2 = c22 > c00 && c22 > c11 ? 1 : 0.25;
  for (let it = 0; it < 20; it++) {
    const n0 = c00 * u0 + c01 * u1 + c02 * u2;
    const n1 = c01 * u0 + c11 * u1 + c12 * u2;
    const n2 = c02 * u0 + c12 * u1 + c22 * u2;
    const nm = Math.hypot(n0, n1, n2);
    if (nm < 1e-12) {
      u0 = 1; u1 = 0; u2 = 0;
      break;
    }
    u0 = n0 / nm; u1 = n1 / nm; u2 = n2 / nm;
  }
  // Project principal axis to body-fixed strap frame so basis transitions (|gz|=0.85, |u0|=0.1)
  // never invert standing-wave phase by 180 degrees.
  let sx = u0 * gx + u1 * apx + u2 * lx;
  let sy = u0 * gy + u1 * apy + u2 * ly;
  let sz = u0 * gz + u1 * apz + u2 * lz;
  const sensorRef =
    Math.abs(sz) >= 0.25
      ? sz
      : sx * lastBentovSensorVec[0] + sy * lastBentovSensorVec[1] + sz * lastBentovSensorVec[2];
  if (sensorRef < 0) {
    u0 = -u0; u1 = -u1; u2 = -u2;
    sx = -sx; sy = -sy; sz = -sz;
  }
  const sNorm = Math.hypot(sx, sy, sz);
  if (sNorm > 0.5) {
    lastBentovSensorVec = [sx / sNorm, sy / sNorm, sz / sNorm];
  }
  const bpPrincipal = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    bpPrincipal[i] = u0 * bpVert[i] + u1 * bpAp[i] + u2 * bpLat[i];
  }

  // Integrate principal standing-wave bandpass acceleration once via trapezoidal rule (mG -> mm/s)
  const rawVel = new Float64Array(N);
  const dtSec = 1 / fs;
  const mgToMmS2 = 9.80665;
  for (let i = 1; i < N; i++) {
    rawVel[i] = rawVel[i - 1] + 0.5 * (bpPrincipal[i - 1] + bpPrincipal[i]) * mgToMmS2 * dtSec;
  }
  const vel = filtfiltBiquad(rawVel, hpCoeffs);

  // Estimate velocity RMS for noise-immune zero-crossing gating
  let velSqSum = 0;
  for (let i = 0; i < N; i++) velSqSum += vel[i] * vel[i];
  const velRms = Math.sqrt(velSqSum / N);
  const minVelPeak = Math.max(0.02, velRms * 0.28);

  // Minimum time spacing between consecutive zero-velocity turning points (~35 ms -> <= 28.5/s)
  const minSepSamples = Math.max(1, Math.round(fs * 0.035));

  const allTurningIdx: number[] = [];
  let lastTurnIdx = -minSepSamples;
  let maxAbsSinceTurn = 0;

  for (let i = 1; i < N; i++) {
    const vPrev = vel[i - 1];
    const vCur = vel[i];
    const absCur = Math.abs(vCur);
    if (absCur > maxAbsSinceTurn) maxAbsSinceTurn = absCur;

    const crossed = (vPrev <= 0 && vCur > 0) || (vPrev >= 0 && vCur < 0);
    if (crossed && i - lastTurnIdx >= minSepSamples && maxAbsSinceTurn >= minVelPeak) {
      allTurningIdx.push(i);
      lastTurnIdx = i;
      maxAbsSinceTurn = absCur;
    }
  }

  const effectiveSpanSec = Math.max(0.25, (N - 1) / fs);
  const restPointsPerSec = Math.min(28, allTurningIdx.length / effectiveSpanSec);

  // Smooth principal standing-wave acceleration trace lightly for crisp oscilloscope display
  const smooth = new Float64Array(N);
  smooth[0] = bpPrincipal[0];
  smooth[N - 1] = bpPrincipal[N - 1];
  for (let i = 1; i < N - 1; i++) {
    smooth[i] = 0.25 * bpPrincipal[i - 1] + 0.5 * bpPrincipal[i] + 0.25 * bpPrincipal[i + 1];
  }

  // 6. Cranial Micro-Motion Estimate (mm): d_peak = a_peak / (2*pi*f)^2
  // 1 mG = 9.80665 mm/s^2; peak amplitude = RMS * sqrt(2); thoracic-to-cranial coupling ~0.22
  const omega = 2 * Math.PI * Math.max(5.0, peakFreqHz);
  const peakBandAccelMmS2 = bandAmplitudeMg * Math.SQRT2 * 9.80665;
  const thoracicDispMm = peakBandAccelMmS2 / (omega * omega);
  const brainMicroAccelMm = Math.min(0.04, thoracicDispMm * 0.22);

  const schumannOffsetHz = Math.abs(peakFreqHz - SCHUMANN_FUNDAMENTAL_HZ);
  const inStandingWaveZone =
    peakFreqHz >= BENTOV_BAND_MIN_HZ &&
    peakFreqHz <= BENTOV_BAND_MAX_HZ &&
    spectralPurity >= 38 &&
    bandAmplitudeMg >= 0.4;

  // 7. Return ~1.5s of recent bandpassed trace (downsampled cleanly to <=140 pts for crisp canvas)
  const traceSpanSamples = Math.min(N, Math.max(60, Math.round(fs * 1.5)));
  const traceStart = N - traceSpanSamples;
  const stride = Math.max(1, Math.floor(traceSpanSamples / 140));
  const verticalTrace: number[] = [];
  const verticalTraceTimes: number[] = [];
  for (let i = traceStart; i < N; i += stride) {
    verticalTrace.push(+smooth[i].toFixed(2));
    verticalTraceTimes.push(slice[i].t);
  }

  const turningPointIndices: number[] = [];
  for (let i = 0; i < allTurningIdx.length; i++) {
    const rawIdx = allTurningIdx[i];
    if (rawIdx >= traceStart) {
      const mapped = Math.round((rawIdx - traceStart) / stride);
      if (mapped >= 0 && mapped < verticalTrace.length) {
        if (
          turningPointIndices.length === 0 ||
          turningPointIndices[turningPointIndices.length - 1] !== mapped
        ) {
          turningPointIndices.push(mapped);
        }
      }
    }
  }

  const result: BentovAnalysisResult = {
    hasData: true,
    sampleRateHz: Math.round(fs),
    spectrum,
    peakFreqHz,
    bandAmplitudeMg: +bandAmplitudeMg.toFixed(2),
    fastBandAmplitudeMg: +fastBandAmplitudeMg.toFixed(2),
    spectralPurity: Math.round(spectralPurity),
    qFactor,
    restPointsPerSec: +restPointsPerSec.toFixed(1),
    brainMicroAccelMm: +brainMicroAccelMm.toFixed(4),
    schumannOffsetHz: +schumannOffsetHz.toFixed(2),
    inStandingWaveZone,
    verticalTrace,
    verticalTraceTimes,
    turningPointIndices,
    gravityAlignedAxis
  };

  lastCacheKey = cacheKey;
  lastCacheResult = result;
  return result;
}
