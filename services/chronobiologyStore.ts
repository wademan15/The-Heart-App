/**
 * Chronobiology, Multi-Day Local Persistence & Synthetic 24h Demo Engine (Tracks 3 & 8)
 *
 * Implements:
 *  - LocalStorage rolling persistence for circadian epochs, 24-48h post-exercise load tags,
 *    inline context tags (speech, dyadic, thermal contrast), and session SAA/QTVI history
 *  - Deterministic 24-hour synthetic demo datasets (Normal Circadian, Flattened Stress,
 *    Inverted Shift) for immediate Chronobiology Suite exploration
 *  - Multi-harmonic Cosinor fitting (24h + 12h + 8h) yielding Mesor, Amplitude, Acrophase
 *  - Mathias & Alam CUSUM circadian drift curves exposing flattening or phase inversion
 *  - Compressed Spectral Array (CSA) waterfall with 6 AM - 12 PM sympathetic morning surge
 *    and postprandial/warm-environment markers
 *  - Continuous Wavelet Transform (Morlet CWT) for non-stationary VLF / sleep-stage signatures
 *  - Thermal vasomotor entrainment (< 0.1 Hz sauna/cold contrast) quantification
 */

import type { DiagnosticsMetrics, DyadicContextTag, ThermalContextTag } from '../types';

export interface ChronobiologyEpoch {
  id: string;
  timestampMs: number;
  hourOfDay: number; // 0..23.99
  meanHrBpm: number;
  rmssdMs: number;
  lfPower: number;
  hfPower: number;
  vlfPower: number;
  /** These four need minutes of beats, so a check-in can come before they are ready: null then. */
  dcMs: number | null;
  qtvi: number | null;
  saaRatio: number | null;
  fractalPct: number | null;
  thermalTag: ThermalContextTag;
  exerciseLoadNote?: string;
}

export interface ExerciseLoadRecord {
  timestampMs: number;
  intensity: 'MODERATE' | 'HIGH' | 'MAXIMAL';
  label: string;
}

export interface ContextTagsState {
  lastExercise: ExerciseLoadRecord | null;
  speechActive: boolean;
  dyadicContext: DyadicContextTag;
  thermalContext: ThermalContextTag;
}

export interface CosinorHarmonicResult {
  periodHours: number;
  amplitude: number;
  acrophaseHours: number;
}

export interface MultiCosinorResult {
  ready: boolean;
  mesor: number;
  amplitude24h: number;
  acrophase24hHours: number;
  rSquared: number;
  harmonics: CosinorHarmonicResult[];
  fittedCurve: { hour: number; observed: number; fitted: number }[];
  circadianStatus: 'ROBUST_RHYTHM' | 'FLATTENED' | 'PHASE_INVERTED';
}

export interface CusumResult {
  ready: boolean;
  points: { hour: number; cusumVal: number; zDelta: number }[];
  peakHour: number;
  troughHour: number;
  range: number;
  inversionFlag: boolean;
  flatteningFlag: boolean;
}

export interface CsaWaterfallSlice {
  hour: number;
  vlfNorm: number;
  lfNorm: number;
  hfNorm: number;
  lfHfRatio: number;
  morningSurgeWindow: boolean;
  postprandialWindow: boolean;
}

export interface CwtVlfResult {
  ready: boolean;
  /** True ultradian wavelet center frequencies in Hz (strictly below hourly Nyquist 0.000139 Hz). */
  scalesHz: number[];
  /** Ultradian wavelet periods in hours (2.5 h - 12 h, strictly above 2 h hourly Nyquist period). */
  scalePeriodsHours?: number[];
  /** Ultradian wavelet frequencies in cycles/hour (0.083 - 0.40 cycles/hr). */
  scalesCyclesPerHour?: number[];
  hours: number[];
  powerMatrix: number[][]; // [scaleIdx][timeIdx] 0..1
  thermalEntrainmentScore: number; // Measured ultradian rhythmic concentration (0..100, no flat bonus)
  dominantVlfHz: number;
  dominantPeriodHours?: number;
  dominantCyclesPerHour?: number;
  sleepStageHint: string;
}

export type SyntheticDemoPreset = 'NORMAL_CIRCADIAN' | 'FLATTENED_STRESS' | 'INVERTED_SHIFT';

const EPOCHS_KEY = 'heart_app_chronobiology_epochs_v1';
const CONTEXT_KEY = 'heart_app_context_tags_v1';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function safeStorageGet(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Ignore restricted iframe / Node test runtime
  }
  return null;
}

function safeStorageSet(key: string, val: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, val);
    }
  } catch {
    // Ignore storage quota or Node test runtime
  }
}

export function loadChronobiologyEpochs(): ChronobiologyEpoch[] {
  const raw = safeStorageGet(EPOCHS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e: unknown): e is ChronobiologyEpoch =>
        Boolean(e) &&
        typeof e === 'object' &&
        typeof (e as ChronobiologyEpoch).timestampMs === 'number' &&
        Number.isFinite((e as ChronobiologyEpoch).timestampMs) &&
        typeof (e as ChronobiologyEpoch).hourOfDay === 'number' &&
        Number.isFinite((e as ChronobiologyEpoch).hourOfDay) &&
        typeof (e as ChronobiologyEpoch).meanHrBpm === 'number' &&
        Number.isFinite((e as ChronobiologyEpoch).meanHrBpm) &&
        typeof (e as ChronobiologyEpoch).rmssdMs === 'number' &&
        Number.isFinite((e as ChronobiologyEpoch).rmssdMs)
    ).map(e => ({
      ...e,
      // Earlier versions saved "not ready yet" as 0
      dcMs: e.dcMs || null,
      qtvi: e.qtvi || null,
      saaRatio: e.saaRatio || null,
      fractalPct: e.fractalPct || null
    }));
  } catch {
    return [];
  }
}

/** A check-in made of what is measured right now. */
export function epochFromMetrics(m: DiagnosticsMetrics, thermalTag: ThermalContextTag): Omit<ChronobiologyEpoch, 'id'> {
  const now = new Date();
  const rounded = (v: number | undefined, digits: number) =>
    v !== undefined && Number.isFinite(v) ? Number(v.toFixed(digits)) : null;
  return {
    timestampMs: now.getTime(),
    hourOfDay: Number((now.getHours() + now.getMinutes() / 60).toFixed(2)),
    meanHrBpm: Number(m.meanHr.toFixed(1)),
    rmssdMs: Number(m.rmssd.toFixed(1)),
    lfPower: Math.round(m.lf || 0),
    hfPower: Math.round(m.hf || 0),
    vlfPower: Math.round(m.vlf || 0),
    dcMs: rounded(m.shortTermPrsa?.ready ? m.shortTermPrsa.dcMs : m.decelerationCapacity || undefined, 2),
    qtvi: m.qtvi?.ready ? rounded(m.qtvi.qtvi, 2) : null,
    saaRatio: m.maestriNonlinear?.ready ? rounded(m.maestriNonlinear.saaRatio, 2) : null,
    fractalPct: m.cgsa?.ready ? rounded(m.cgsa.fractalPowerPct, 1) : null,
    thermalTag
  };
}

export function saveChronobiologyEpoch(epoch: Omit<ChronobiologyEpoch, 'id'>): ChronobiologyEpoch[] {
  const existing = loadChronobiologyEpochs();
  const next: ChronobiologyEpoch[] = [
    ...existing,
    { ...epoch, id: `${epoch.timestampMs}-${Math.round(epoch.hourOfDay * 10)}` }
  ].slice(-96); // Retain up to 4 days of hourly/session snapshots
  safeStorageSet(EPOCHS_KEY, JSON.stringify(next));
  return next;
}

export function clearChronobiologyEpochs(): void {
  safeStorageSet(EPOCHS_KEY, JSON.stringify([]));
}

let lastRawContextJson: string | null | undefined;
let cachedContextTags: ContextTagsState | null = null;

export function loadContextTags(): ContextTagsState {
  const raw = safeStorageGet(CONTEXT_KEY);
  if (raw === lastRawContextJson && cachedContextTags) {
    return cachedContextTags;
  }
  const fallback: ContextTagsState = {
    lastExercise: null,
    speechActive: false,
    dyadicContext: 'CO_BREATHING',
    thermalContext: 'NEUTRAL'
  };
  let parsed = fallback;
  if (raw) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const ex = obj.lastExercise;
        const validEx =
          ex === null
            ? null
            : ex &&
                typeof ex === 'object' &&
                typeof ex.timestampMs === 'number' &&
                Number.isFinite(ex.timestampMs) &&
                typeof ex.label === 'string' &&
                (ex.intensity === 'MODERATE' || ex.intensity === 'HIGH' || ex.intensity === 'MAXIMAL')
              ? { timestampMs: ex.timestampMs, intensity: ex.intensity, label: ex.label }
              : fallback.lastExercise;
        parsed = {
          lastExercise: validEx,
          speechActive: typeof obj.speechActive === 'boolean' ? obj.speechActive : fallback.speechActive,
          dyadicContext:
            obj.dyadicContext === 'SOLO' ||
            obj.dyadicContext === 'CO_BREATHING' ||
            obj.dyadicContext === 'DYAD_INTERACTION'
              ? obj.dyadicContext
              : fallback.dyadicContext,
          thermalContext:
            obj.thermalContext === 'NEUTRAL' ||
            obj.thermalContext === 'COOLING' ||
            obj.thermalContext === 'WARM'
              ? obj.thermalContext
              : fallback.thermalContext
        };
      }
    } catch {
      parsed = fallback;
    }
  }
  lastRawContextJson = raw;
  cachedContextTags = parsed;
  return parsed;
}

export function saveContextTags(tags: ContextTagsState): void {
  const serialized = JSON.stringify(tags);
  lastRawContextJson = serialized;
  cachedContextTags = { ...tags };
  safeStorageSet(CONTEXT_KEY, serialized);
}

/**
 * Deterministic 24-hour Synthetic Chronobiology Demo Generator.
 * Encodes authentic nocturnal NREM vagal peaks (fractal ~40%), 6 AM-12 PM sympathetic morning surge,
 * postprandial afternoon dip (13:00-15:00), and optional circadian flattening or shift inversion.
 */
export function generateSynthetic24hDataset(
  preset: SyntheticDemoPreset = 'NORMAL_CIRCADIAN'
): ChronobiologyEpoch[] {
  const now = Date.now();
  const epochs: ChronobiologyEpoch[] = [];
  const ampScale = preset === 'FLATTENED_STRESS' ? 0.16 : 1.0;
  const phaseShiftH = preset === 'INVERTED_SHIFT' ? 12 : 0;

  for (let h = 0; h < 24; h++) {
    const shifted = (h + phaseShiftH) % 24;
    // Deep NREM vagal peak around 03:00, daytime sympathetic peak around 09:30-11:30
    const rad24 = (2 * Math.PI * (shifted - 3)) / 24;
    const rad12 = (2 * Math.PI * (shifted - 14)) / 12;
    const rad8 = (2 * Math.PI * (shifted - 9)) / 8;

    const morningSurge = shifted >= 6 && shifted <= 12 ? Math.sin(((shifted - 6) / 6) * Math.PI) * ampScale : 0;
    const postprandial = shifted >= 13 && shifted <= 15 ? 0.8 * ampScale : 0;
    const sleepDepth = shifted >= 0 && shifted <= 5 ? Math.cos(((shifted - 2.5) / 3) * (Math.PI / 2)) * ampScale : 0;

    const baseRmssd = preset === 'FLATTENED_STRESS' ? 28 : 48;
    const rmssdMs = clamp(
      baseRmssd + 20 * ampScale * Math.cos(rad24) - 6 * morningSurge - 4 * postprandial + 4 * ampScale * Math.cos(rad12),
      14,
      110
    );
    const meanHrBpm = clamp(
      65 - 11 * ampScale * Math.cos(rad24) + 9 * morningSurge + 4 * postprandial + 2 * Math.sin(rad8),
      46,
      105
    );
    const lfPower = clamp(
      620 + 480 * morningSurge - 180 * sleepDepth + 95 * Math.cos(rad12) + 40 * Math.sin(rad8),
      160,
      1800
    );
    const hfPower = clamp(
      440 + 520 * Math.max(0, Math.cos(rad24)) * ampScale + 220 * sleepDepth - 140 * morningSurge,
      90,
      1900
    );
    const vlfPower = clamp(
      540 + 260 * Math.cos((2 * Math.PI * (shifted - 4)) / 24) * ampScale + (h === 18 ? 380 : 0),
      150,
      1500
    );
    const fractalPct = clamp(84 - 42 * Math.max(0, sleepDepth) - (preset === 'FLATTENED_STRESS' ? -6 : 0), 38, 92);
    const dcMs = clamp(4.5 + (rmssdMs / 10) * 1.15 - 1.2 * morningSurge, 3.2, 16.5);
    const qtvi = clamp(-1.35 + (preset === 'FLATTENED_STRESS' ? 0.72 : 0) + 0.25 * morningSurge - 0.18 * sleepDepth, -2.0, 0.2);
    const saaRatio = clamp(1.12 + 0.28 * Math.cos(rad24) * ampScale - 0.14 * morningSurge, 0.65, 1.85);

    epochs.push({
      id: `demo-${preset}-${h}`,
      timestampMs: now - (23 - h) * 3600000,
      hourOfDay: h,
      meanHrBpm: Number(meanHrBpm.toFixed(1)),
      rmssdMs: Number(rmssdMs.toFixed(1)),
      lfPower: Math.round(lfPower),
      hfPower: Math.round(hfPower),
      vlfPower: Math.round(vlfPower),
      dcMs: Number(dcMs.toFixed(2)),
      qtvi: Number(qtvi.toFixed(2)),
      saaRatio: Number(saaRatio.toFixed(2)),
      fractalPct: Number(fractalPct.toFixed(1)),
      thermalTag: h === 18 ? 'CONTRAST_CYCLE' : 'NEUTRAL'
    });
  }

  return epochs;
}

/**
 * Solve small dense linear system A x = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    const tmp = M[col];
    M[col] = M[pivot];
    M[pivot] = tmp;
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) continue;
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map(row => row[n]);
}

/**
 * Multi-Harmonic Cosinor Fit (24h + 12h + 8h) via Ordinary Least Squares:
 *   y(t) = M + sum_{p in [24, 12, 8]} [ beta_p cos(2*pi*t/p) + gamma_p sin(2*pi*t/p) ]
 */
export function fitMultiHarmonicCosinor(
  epochs: ChronobiologyEpoch[],
  selector: (e: ChronobiologyEpoch) => number = e => e.rmssdMs
): MultiCosinorResult {
  if (epochs.length < 8) {
    return {
      ready: false,
      mesor: 0,
      amplitude24h: 0,
      acrophase24hHours: 0,
      rSquared: 0,
      harmonics: [],
      fittedCurve: [],
      circadianStatus: 'FLATTENED'
    };
  }

  // Cap harmonic complexity when n < 12 so 8-11 sparse samples are never overfit:
  // n < 10 -> 1 harmonic (24h, 3 params); 10..11 -> 2 harmonics (24h+12h, 5 params); >= 12 -> 3 harmonics (7 params)
  const periods = epochs.length < 10 ? [24] : epochs.length < 12 ? [24, 12] : [24, 12, 8];
  const dim = 1 + periods.length * 2;
  const XtX = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const Xty = new Array<number>(dim).fill(0);

  const basis = (h: number) => {
    const row = [1];
    for (const p of periods) {
      const ang = (2 * Math.PI * h) / p;
      row.push(Math.cos(ang), Math.sin(ang));
    }
    return row;
  };

  const ys = epochs.map(selector);
  for (let i = 0; i < epochs.length; i++) {
    const row = basis(epochs[i].hourOfDay);
    const y = ys[i];
    for (let r = 0; r < dim; r++) {
      Xty[r] += row[r] * y;
      for (let c = 0; c < dim; c++) XtX[r][c] += row[r] * row[c];
    }
  }
  // Tiny ridge regularization to stay well-conditioned on sparse local user logs
  for (let d = 1; d < dim; d++) XtX[d][d] += 1e-4;

  const coeffs = solveLinearSystem(XtX, Xty);
  const mesor = coeffs[0];
  const harmonics: CosinorHarmonicResult[] = periods.map((p, idx) => {
    const beta = coeffs[1 + idx * 2];
    const gamma = coeffs[2 + idx * 2];
    const amplitude = Math.hypot(beta, gamma);
    let phiRad = Math.atan2(gamma, beta);
    if (phiRad < 0) phiRad += 2 * Math.PI;
    const acrophaseHours = (phiRad / (2 * Math.PI)) * p;
    return { periodHours: p, amplitude, acrophaseHours };
  });

  const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
  let ssTot = 0;
  let ssRes = 0;
  const fittedCurve = epochs
    .map((e, i) => {
      const row = basis(e.hourOfDay);
      let yHat = 0;
      for (let d = 0; d < dim; d++) yHat += coeffs[d] * row[d];
      ssTot += (ys[i] - meanY) * (ys[i] - meanY);
      ssRes += (ys[i] - yHat) * (ys[i] - yHat);
      return { hour: e.hourOfDay, observed: ys[i], fitted: yHat };
    })
    .sort((a, b) => a.hour - b.hour);

  const rSquared = ssTot > 1e-9 ? clamp(1 - ssRes / ssTot, 0, 1) : 0;
  const amp24 = harmonics[0].amplitude;
  const acro24 = harmonics[0].acrophaseHours;
  const relAmp = Math.abs(mesor) > 1e-6 ? amp24 / Math.abs(mesor) : 0;

  // Healthy vagal RMSSD acrophase peaks nocturnally (22:00..07:00); daytime peak (10:00..19:00) indicates inversion
  const circadianStatus: MultiCosinorResult['circadianStatus'] =
    relAmp < 0.14
      ? 'FLATTENED'
      : acro24 >= 10 && acro24 <= 19
        ? 'PHASE_INVERTED'
        : 'ROBUST_RHYTHM';

  return {
    ready: true,
    mesor,
    amplitude24h: amp24,
    acrophase24hHours: acro24,
    rSquared,
    harmonics,
    fittedCurve,
    circadianStatus
  };
}

/**
 * Mathias & Alam CUSUM Circadian Drift Plot.
 * Accumulates standardized deviations from the 24h mean to expose flattened or inverted rhythms.
 */
export function computeMathiasCusum(
  epochs: ChronobiologyEpoch[],
  selector: (e: ChronobiologyEpoch) => number = e => e.rmssdMs
): CusumResult {
  if (epochs.length < 6) {
    return {
      ready: false,
      points: [],
      peakHour: 0,
      troughHour: 0,
      range: 0,
      inversionFlag: false,
      flatteningFlag: false
    };
  }
  const sorted = [...epochs].sort((a, b) => a.hourOfDay - b.hourOfDay);
  const vals = sorted.map(selector);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / vals.length) || 1;

  let acc = 0;
  let maxVal = -Infinity;
  let minVal = Infinity;
  let peakHour = 0;
  let troughHour = 0;
  const points = sorted.map((e, i) => {
    const zDelta = (vals[i] - mean) / std;
    acc += vals[i] - mean;
    if (acc > maxVal) {
      maxVal = acc;
      peakHour = e.hourOfDay;
    }
    if (acc < minVal) {
      minVal = acc;
      troughHour = e.hourOfDay;
    }
    return { hour: e.hourOfDay, cusumVal: acc, zDelta };
  });

  const range = maxVal - minVal;
  const relRange = range / Math.max(1, mean * sorted.length * 0.08);
  const flatteningFlag = relRange < 0.45;
  // Normally vagal CUSUM peaks after nocturnal high values (around 06:00-10:00); evening peak indicates inversion
  const inversionFlag = !flatteningFlag && peakHour >= 16 && peakHour <= 22;

  return {
    ready: true,
    points,
    peakHour,
    troughHour,
    range,
    inversionFlag,
    flatteningFlag
  };
}

/**
 * Compressed Spectral Array (CSA) Waterfall across 24h epochs.
 */
export function buildCsaWaterfall(epochs: ChronobiologyEpoch[]): CsaWaterfallSlice[] {
  if (epochs.length === 0) return [];
  const sorted = [...epochs].sort((a, b) => a.hourOfDay - b.hourOfDay);
  let maxBand = 1;
  for (const e of sorted) {
    maxBand = Math.max(maxBand, e.vlfPower, e.lfPower, e.hfPower);
  }
  return sorted.map(e => ({
    hour: e.hourOfDay,
    vlfNorm: clamp(e.vlfPower / maxBand, 0, 1),
    lfNorm: clamp(e.lfPower / maxBand, 0, 1),
    hfNorm: clamp(e.hfPower / maxBand, 0, 1),
    lfHfRatio: e.lfPower / Math.max(1, e.hfPower),
    morningSurgeWindow: e.hourOfDay >= 6 && e.hourOfDay <= 12,
    postprandialWindow: e.hourOfDay >= 13 && e.hourOfDay <= 15
  }));
}

/**
 * Continuous Wavelet Transform (Morlet CWT) over genuine ultradian scales
 * resolvable by hourly circadian epochs (Nyquist = 0.5 cycles/hr = 0.000139 Hz;
 * periods 2.5 h - 12 h = 0.083 - 0.40 cycles/hr).
 */
export function computeMorletCwtVlf(
  epochs: ChronobiologyEpoch[],
  _thermalContext: ThermalContextTag = 'NEUTRAL'
): CwtVlfResult {
  if (epochs.length < 6) {
    return {
      ready: false,
      scalesHz: [],
      scalePeriodsHours: [],
      scalesCyclesPerHour: [],
      hours: [],
      powerMatrix: [],
      thermalEntrainmentScore: 0,
      dominantVlfHz: 0,
      dominantPeriodHours: 0,
      dominantCyclesPerHour: 0,
      sleepStageHint: 'Insufficient epochs'
    };
  }
  const sorted = [...epochs].sort((a, b) => a.hourOfDay - b.hourOfDay);
  const n = sorted.length;
  const hours = sorted.map(e => e.hourOfDay);
  const vlfSeries = sorted.map(e => e.vlfPower);
  const mean = vlfSeries.reduce((a, b) => a + b, 0) / n;
  const centered = vlfSeries.map(v => v - mean);

  // Genuine sub-Nyquist ultradian periods for hourly sampling (Nyquist period = 2.0 h, 0.50 cycles/hr)
  const scalePeriodsHours = [12, 8, 6, 4.5, 3.2, 2.5];
  const scalesCyclesPerHour = scalePeriodsHours.map(p => Number((1 / p).toFixed(3)));
  const scalesHz = scalePeriodsHours.map(p => 1 / (p * 3600));
  const rawMatrix: number[][] = [];
  let maxPow = 1e-6;
  let bestScalePow = -1;
  let dominantIdx = 0;

  for (let si = 0; si < scalePeriodsHours.length; si++) {
    const periodH = scalePeriodsHours[si];
    // Gaussian width sigma = 0.85 * period gives Morlet omega0 ~ 5.34 (admissible zero-mean wavelet)
    const sigmaH = Math.max(1.2, periodH * 0.85);
    const normScale = 1 / Math.sqrt(sigmaH);
    const row = new Array<number>(n).fill(0);
    let scaleEnergy = 0;
    for (let t = 0; t < n; t++) {
      let re = 0;
      let im = 0;
      for (let k = 0; k < n; k++) {
        const dtH = hours[k] - hours[t];
        const u = dtH / sigmaH;
        const env = Math.exp(-0.5 * u * u);
        const omega = (2 * Math.PI * dtH) / periodH;
        re += centered[k] * env * Math.cos(omega);
        im += centered[k] * env * Math.sin(omega);
      }
      const p = Math.hypot(re, im) * normScale;
      row[t] = p;
      scaleEnergy += p;
      if (p > maxPow) maxPow = p;
    }
    if (scaleEnergy > bestScalePow) {
      bestScalePow = scaleEnergy;
      dominantIdx = si;
    }
    rawMatrix.push(row);
  }

  const powerMatrix = rawMatrix.map(row => row.map(v => v / maxPow));
  // Pure measured ultradian concentration (no flat +18 thermal tag bonus)
  const thermalEntrainmentScore = clamp((bestScalePow / Math.max(1e-6, maxPow * n)) * 100, 0, 100);
  const dominantPeriodHours = scalePeriodsHours[dominantIdx];
  const dominantCyclesPerHour = scalesCyclesPerHour[dominantIdx];
  const dominantVlfHz = scalesHz[dominantIdx];

  const nocturnal = sorted.filter(e => e.hourOfDay <= 5);
  const nightFractals = nocturnal.map(e => e.fractalPct).filter((v): v is number => v !== null);
  const sleepStageHint =
    nightFractals.length === 0
      ? 'No night readings yet. Check in between midnight and 5 AM to see your sleep floor.'
      : Math.min(...nightFractals) < 52
      ? 'Deep NREM harmonic drop detected (~40% fractal floor); cold ambient stress remains absent.'
      : 'Elevated nocturnal VLF/fractal floor — inspect REM bursts, sleep fragmentation, or cold ambient vasomotor load.';

  return {
    ready: true,
    scalesHz,
    scalePeriodsHours,
    scalesCyclesPerHour,
    hours,
    powerMatrix,
    thermalEntrainmentScore,
    dominantVlfHz,
    dominantPeriodHours,
    dominantCyclesPerHour,
    sleepStageHint
  };
}
