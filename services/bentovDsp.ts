/**
 * Bentov Narrowband 4.5–9.5 Hz Aortic Standing-Wave & Mechanical Rest-Point DSP
 * Operates directly on the live 3-axis thoracic accelerometer stream
 * (Polar H10 200 Hz PMD ACC or ODE Simulator ACC).
 */

export interface AccSamplePoint {
  t: number; // ms
  x: number; // G
  y: number; // G
  z: number; // G
}

export interface BentovSpectrumBin {
  f: number; // Hz
  p: number; // Normalized linear amplitude (mG)
}

export interface BentovAnalysisResult {
  hasData: boolean;
  sampleRateHz: number;
  spectrum: BentovSpectrumBin[];
  peakFreqHz: number;
  bandAmplitudeMg: number;      // RMS mG in 6.5–7.8 Hz Bentov aortic standing-wave band
  spectralPurity: number;       // 0–100% narrowband concentration around peak
  restPointsPerSec: number;     // Mechanical zero-velocity turning points / sec (~14/s at 7 Hz)
  brainMicroAccelMm: number;    // Estimated cranial displacement (Bentov 0.005–0.010 mm model)
  schumannOffsetHz: number;     // |peakFreqHz - 7.83| Hz
  inStandingWaveZone: boolean;
  verticalTrace: number[];      // Recent high-pass vertical oscillations (mG) for oscilloscope
}

const SCHUMANN_FUNDAMENTAL = 7.83;

/**
 * Compute Hann-windowed narrowband DFT across 4.5–9.5 Hz (0.1 Hz step)
 * plus mechanical zero-velocity turning points from recent thoracic ACC samples.
 */
export function analyzeBentovStandingWave(
  samples: AccSamplePoint[],
  windowSec: number = 4.0
): BentovAnalysisResult {
  if (!samples || samples.length < 40) {
    return {
      hasData: false,
      sampleRateHz: 0,
      spectrum: [],
      peakFreqHz: 7.0,
      bandAmplitudeMg: 0,
      spectralPurity: 0,
      restPointsPerSec: 0,
      brainMicroAccelMm: 0,
      schumannOffsetHz: 0.83,
      inStandingWaveZone: false,
      verticalTrace: []
    };
  }

  // Extract trailing windowSec of samples
  const latestT = samples[samples.length - 1].t;
  const cutoffT = latestT - windowSec * 1000;
  let startIdx = samples.length - 1;
  while (startIdx > 0 && samples[startIdx].t >= cutoffT) {
    startIdx--;
  }
  const slice = samples.slice(startIdx);
  const N = slice.length;
  if (N < 32) {
    return {
      hasData: false,
      sampleRateHz: 0,
      spectrum: [],
      peakFreqHz: 7.0,
      bandAmplitudeMg: 0,
      spectralPurity: 0,
      restPointsPerSec: 0,
      brainMicroAccelMm: 0,
      schumannOffsetHz: 0.83,
      inStandingWaveZone: false,
      verticalTrace: []
    };
  }

  const spanSec = Math.max(0.25, (slice[N - 1].t - slice[0].t) / 1000);
  const fs = (N - 1) / spanSec;

  // Combine vertical (Y) and anteroposterior thoracic recoil (Z) then remove DC & linear trend
  const raw = new Float64Array(N);
  let mean = 0;
  for (let i = 0; i < N; i++) {
    const val = (slice[i].y * 0.72 + slice[i].z * 0.68) * 1000; // Convert G -> mG
    raw[i] = val;
    mean += val;
  }
  mean /= N;

  // Simple 1-pole high-pass (~2.5 Hz) to strip slow breathing / postural tilt
  const dt = 1 / Math.max(15, fs);
  const rc = 1 / (2 * Math.PI * 2.5);
  const alphaHp = rc / (rc + dt);
  const hp = new Float64Array(N);
  let prevIn = raw[0] - mean;
  let prevOut = 0;
  for (let i = 0; i < N; i++) {
    const x = raw[i] - mean;
    prevOut = alphaHp * (prevOut + x - prevIn);
    prevIn = x;
    hp[i] = prevOut;
  }

  // Optional 1-pole low-pass (~10.5 Hz) to isolate Bentov's 4.5–9.5 Hz standing-wave band
  const rcLp = 1 / (2 * Math.PI * 10.5);
  const alphaLp = dt / (rcLp + dt);
  const bp = new Float64Array(N);
  let lpState = hp[0];
  for (let i = 0; i < N; i++) {
    lpState += alphaLp * (hp[i] - lpState);
    bp[i] = lpState;
  }

  // Precompute Hann-windowed signal once outside the 51-bin frequency loop
  const windowed = new Float64Array(N);
  let hannSum = 0;
  const invNm1 = (2 * Math.PI) / Math.max(1, N - 1);
  for (let n = 0; n < N; n++) {
    const win = 0.5 * (1 - Math.cos(invNm1 * n));
    windowed[n] = bp[n] * win;
    hannSum += win;
  }

  // Hann-windowed narrowband DFT across 4.5–9.5 Hz (51 bins, 0.1 Hz spacing)
  // Uses Goertzel's second-order recurrence (1 cos/sin per bin instead of N) for ~6x speedup.
  const spectrum: BentovSpectrumBin[] = new Array(51);
  let totalPower = 0;
  let bandPower = 0;
  let peakFreqHz = 7.0;
  let peakMag = 0;

  const invFs = 1 / Math.max(1, fs);
  const normScale = 2 / Math.max(1, hannSum);

  for (let k = 0; k <= 50; k++) {
    const f = +(4.5 + k * 0.1).toFixed(2);
    const omegaBin = 2 * Math.PI * f * invFs;
    const cosW = Math.cos(omegaBin);
    const sinW = Math.sin(omegaBin);
    const coeff = 2 * cosW;

    let s1 = 0;
    let s2 = 0;
    for (let n = 0; n < N; n++) {
      const s0 = windowed[n] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }

    const re = s1 - s2 * cosW;
    const im = s2 * sinW;
    const mag = Math.sqrt(re * re + im * im) * normScale;
    spectrum[k] = { f, p: +mag.toFixed(3) };
    const pwr = mag * mag;
    totalPower += pwr;

    if (f >= 6.4 && f <= 7.9) {
      bandPower += pwr;
    }
    if (f >= 5.5 && f <= 8.5 && mag > peakMag) {
      peakMag = mag;
      peakFreqHz = f;
    }
  }

  // Narrowband concentration within ±0.4 Hz of peak vs total 4.5–9.5 Hz energy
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

  // RMS amplitude in Bentov's 6.4–7.9 Hz standing-wave band (mG)
  const bandAmplitudeMg = Math.sqrt(bandPower / 16);

  // Mechanical zero-velocity turning points: sign changes in derivative d(bp)/dt
  // A pure 7 Hz sinusoidal standing wave has ~14 turning points per second (2 per cycle).
  let turningPoints = 0;
  let prevSlope = 0;
  const minSlopeThresh = Math.max(0.05, bandAmplitudeMg * 0.08);
  for (let i = 2; i < N; i++) {
    const slope = bp[i] - bp[i - 1];
    if (Math.abs(slope) < minSlopeThresh) continue;
    if (prevSlope !== 0 && ((prevSlope > 0 && slope < 0) || (prevSlope < 0 && slope > 0))) {
      turningPoints++;
    }
    prevSlope = slope;
  }
  const restPointsPerSec = Math.min(28, turningPoints / Math.max(0.25, spanSec));

  // Estimate cranial displacement in mm: d = a / (2*pi*f)^2
  // 1 mG = 0.00980665 m/s^2 = 9.80665 mm/s^2; typical thoracic-to-cranial coupling factor ~0.22
  const omega = 2 * Math.PI * Math.max(5.0, peakFreqHz);
  const thoracicDispMm = (bandAmplitudeMg * 9.80665) / (omega * omega);
  const brainMicroAccelMm = Math.min(0.04, thoracicDispMm * 0.22);

  const schumannOffsetHz = Math.abs(peakFreqHz - SCHUMANN_FUNDAMENTAL);
  const inStandingWaveZone =
    peakFreqHz >= 6.5 && peakFreqHz <= 7.8 && spectralPurity >= 38 && bandAmplitudeMg >= 0.4;

  // Return last 120 points for crisp oscilloscope display
  const traceStart = Math.max(0, N - 120);
  const verticalTrace: number[] = [];
  for (let i = traceStart; i < N; i++) {
    verticalTrace.push(+bp[i].toFixed(2));
  }

  return {
    hasData: true,
    sampleRateHz: Math.round(fs),
    spectrum,
    peakFreqHz,
    bandAmplitudeMg: +bandAmplitudeMg.toFixed(2),
    spectralPurity: Math.round(spectralPurity),
    restPointsPerSec: +restPointsPerSec.toFixed(1),
    brainMicroAccelMm: +brainMicroAccelMm.toFixed(4),
    schumannOffsetHz: +schumannOffsetHz.toFixed(2),
    inStandingWaveZone,
    verticalTrace
  };
}
