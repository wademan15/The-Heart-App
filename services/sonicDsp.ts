/**
 * Pure DSP, acoustic SQI, log-frequency coordinate caching, pitch-trace spline
 * segmentation, hardware persistence gating, and CSV export helpers for the
 * Sonic Mirror module (`components/modules/SonicMirrorModule.tsx`).
 *
 * Strictly zero DOM or Web Audio dependencies so every function is deterministic
 * and directly testable under Node (`--experimental-strip-types --test`).
 */
import type { DiagnosticsMetrics, SensorSource, VoiceMetrics } from '../types.ts';
import {
  ENVELOPE_FREQS,
  ENVELOPE_MAX_HZ,
  ENVELOPE_MIN_HZ,
  ENVELOPE_POINTS,
  LOCK_CENTS,
  type HumRecord,
  steadinessScore
} from './voicePitch.ts';

export const SONIC_ANALYSIS_MS = 50;
export const SONIC_DISPLAY_MS = 250;
export const SONIC_EMIT_MS = 1000;
export const SONIC_TRACE_WINDOW_MS = 20000;
export const SONIC_LOCK_HOLD_MS = 2000;
/** Allow the 16384-sample (~341 ms @ 48 kHz) AnalyserNode ring buffer to fill before scoring. */
export const SONIC_MIC_WARMUP_MS = 350;
export const SONIC_SILENCE_RESET_MS = 600;
export const SONIC_TRACE_GAP_MS = 250;
export const SONIC_CLIPPING_PEAK = 0.98;
export const SONIC_SILENCE_RMS = 0.006;
export const SONIC_CARDIAC_ARTIFACT_LIMIT = 0.2;
export const SONIC_VAGAL_BAND_MIN_HZ = 100;
export const SONIC_VAGAL_BAND_MAX_HZ = 150;
export const SONIC_RECORDS_STORAGE_KEY = 'heart.sonic.records.v1';

export const SONIC_ZERO_VOICE: VoiceMetrics = {
  formantTuning: 0,
  jitter: 0,
  shimmer: 0,
  hnr: 0,
  f0Hz: 0
};

export interface PitchTraceSample {
  /** Monotonic timestamp (ms), e.g., performance.now(). */
  t: number;
  /** Cents deviation relative to target Hz, or NaN when unvoiced/gated. */
  c: number;
}

export interface AcousticFrameQuality {
  peakAbs: number;
  rms: number;
  rmsDbfs: number;
  clipping: boolean;
  silent: boolean;
}

export type AcousticSqiState =
  | 'IDLE'
  | 'WARMING_UP'
  | 'GATED'
  | 'CLIPPING'
  | 'UNVOICED'
  | 'LOW_CLARITY'
  | 'GOOD';

export interface SonicSqiInput {
  micActive: boolean;
  micWarmingUp: boolean;
  gated: boolean;
  clipping: boolean;
  voiced: boolean;
  clarity: number;
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  diagnostics?: DiagnosticsMetrics;
}

export interface SonicSqiEvaluation {
  acousticState: AcousticSqiState;
  cardiacSqiBlocked: boolean;
  effectiveArtifactRate: number;
  effectiveIsSimulating: boolean;
  effectiveIsConnected: boolean;
  canLogHum: boolean;
  canPersistHardware: boolean;
  cardiacProvenance: 'MEASURED' | 'MODEL';
}

export interface SonicPersonalRecords {
  bestSteadiness: number;
  longestHumSec: number;
  longestLockSec: number;
  bestHnrDb: number;
  totalHums: number;
}

export const EMPTY_SONIC_RECORDS: SonicPersonalRecords = {
  bestSteadiness: 0,
  longestHumSec: 0,
  longestLockSec: 0,
  bestHnrDb: 0,
  totalHums: 0
};

export interface HumSessionSummary {
  count: number;
  bestSteadiness: number;
  avgSteadiness: number;
  longestHumSec: number;
  avgHnrDb: number;
  avgLockPct: number;
}

export interface VoicedTraceSegment {
  xs: Float32Array;
  ys: Float32Array;
  length: number;
  inLockFraction: number;
}

export interface SonicRecordMergeResult {
  next: SonicPersonalRecords;
  updated: boolean;
  newBestSteadiness: boolean;
  newBestDuration: boolean;
  newBestLock: boolean;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Single-pass acoustic frame quality assessment (peak level, RMS dBFS,
 * digital clipping guard, and silence gate).
 */
export function assessAcousticFrameQuality(buf: ArrayLike<number>): AcousticFrameQuality {
  const n = buf.length;
  if (n === 0) {
    return { peakAbs: 0, rms: 0, rmsDbfs: -120, clipping: false, silent: true };
  }
  let peakAbs = 0;
  let energy = 0;
  let valid = 0;
  for (let i = 0; i < n; i++) {
    const raw = buf[i];
    if (!Number.isFinite(raw)) continue;
    const a = Math.abs(raw);
    if (a > peakAbs) peakAbs = a;
    energy += raw * raw;
    valid++;
  }
  const rms = valid > 0 ? Math.sqrt(energy / valid) : 0;
  const rmsDbfs = rms > 1e-6 ? clamp(20 * Math.log10(rms), -120, 0) : -120;
  return {
    peakAbs,
    rms,
    rmsDbfs,
    clipping: peakAbs >= SONIC_CLIPPING_PEAK,
    silent: rms < SONIC_SILENCE_RMS
  };
}

/**
 * Resolve unified acoustic + cardiac SQI, provenance, and strict
 * real-hardware-only persistence gating.
 */
export function evaluateSonicSqi(input: SonicSqiInput): SonicSqiEvaluation {
  const source: SensorSource | undefined = input.diagnostics?.telemetry?.source;
  const effectiveIsSimulating =
    input.isSimulating !== undefined ? Boolean(input.isSimulating) : source === 'SIMULATOR';
  const effectiveIsConnected =
    input.isConnected !== undefined
      ? Boolean(input.isConnected)
      : source === 'POLAR_H10_PMD' || source === 'BLE_HRM';

  const fallbackArtifactRate =
    input.diagnostics?.sanitizerReport && Number.isFinite(input.diagnostics.sanitizerReport.validEpochPct)
      ? clamp(1 - input.diagnostics.sanitizerReport.validEpochPct / 100, 0, 1)
      : Number.isFinite(input.diagnostics?.readinessArtifacts ?? NaN)
        ? clamp((input.diagnostics!.readinessArtifacts as number) / 100, 0, 1)
        : 0;

  const effectiveArtifactRate =
    input.artifactRate !== undefined && Number.isFinite(input.artifactRate)
      ? clamp(input.artifactRate, 0, 1)
      : fallbackArtifactRate;

  const effectiveEpochRejected =
    input.epochRejected !== undefined
      ? Boolean(input.epochRejected)
      : Boolean(input.diagnostics?.sanitizerReport?.epochRejected);

  const cardiacSqiBlocked =
    effectiveEpochRejected || effectiveArtifactRate > SONIC_CARDIAC_ARTIFACT_LIMIT;

  let acousticState: AcousticSqiState;
  if (!input.micActive) {
    acousticState = 'IDLE';
  } else if (input.micWarmingUp) {
    acousticState = 'WARMING_UP';
  } else if (input.gated) {
    acousticState = 'GATED';
  } else if (input.clipping) {
    acousticState = 'CLIPPING';
  } else if (!input.voiced) {
    acousticState = 'UNVOICED';
  } else if (input.clarity < 0.78) {
    acousticState = 'LOW_CLARITY';
  } else {
    acousticState = 'GOOD';
  }

  const canLogHum = input.micActive && !input.micWarmingUp && !input.gated && !input.clipping;
  const canPersistHardware =
    effectiveIsConnected && !effectiveIsSimulating && !cardiacSqiBlocked && !input.clipping;
  const cardiacProvenance: 'MEASURED' | 'MODEL' =
    effectiveIsConnected && !effectiveIsSimulating ? 'MEASURED' : 'MODEL';

  return {
    acousticState,
    cardiacSqiBlocked,
    effectiveArtifactRate,
    effectiveIsSimulating,
    effectiveIsConnected,
    canLogHum,
    canPersistHardware,
    cardiacProvenance
  };
}

/**
 * Resample raw linear-bin FFT magnitude data (dBFS) onto the shared log-spaced
 * vocal frequency grid with linear bin interpolation and exponential smoothing.
 */
export function resampleLogSpectrumDb(
  freqBuf: ArrayLike<number>,
  binHz: number,
  targetFreqs: ArrayLike<number>,
  outSmoothedDb: Float32Array,
  alpha = 0.14
): void {
  const n = Math.min(targetFreqs.length, outSmoothedDb.length);
  const maxIdx = freqBuf.length - 1;
  if (n === 0 || maxIdx < 1 || !(binHz > 0)) return;
  const a = clamp(alpha, 0.01, 1);

  for (let p = 0; p < n; p++) {
    const pos = targetFreqs[p] / binHz;
    const i0 = Math.max(0, Math.min(maxIdx, Math.floor(pos)));
    const i1 = Math.min(maxIdx, i0 + 1);
    const fr = pos - Math.floor(pos);
    const v0 = freqBuf[i0];
    const v1 = freqBuf[i1];
    const v =
      Number.isFinite(v0) && Number.isFinite(v1)
        ? clamp(v0 + (v1 - v0) * fr, -140, 0)
        : Number.isFinite(v0)
          ? clamp(v0, -140, 0)
          : -140;
    const prev = Number.isFinite(outSmoothedDb[p]) ? outSmoothedDb[p] : -120;
    outSmoothedDb[p] = prev + a * (v - prev);
  }
}

/**
 * Peak-normalize an LPC vocal-tract envelope (0 dB crest) and blend smoothly
 * into `outEnvDb`. Returns true when valid finite values were written.
 */
export function blendNormalizedEnvelopeDb(
  rawEnvelopeDb: ArrayLike<number>,
  outEnvDb: Float32Array,
  primed: boolean,
  alpha = 0.2
): boolean {
  const n = Math.min(rawEnvelopeDb.length, outEnvDb.length);
  if (n === 0) return false;
  let maxVal = -Infinity;
  for (let p = 0; p < n; p++) {
    const v = rawEnvelopeDb[p];
    if (Number.isFinite(v) && v > maxVal) maxVal = v;
  }
  if (!Number.isFinite(maxVal)) return false;

  const k = primed ? clamp(alpha, 0.01, 1) : 1;
  for (let p = 0; p < n; p++) {
    const raw = rawEnvelopeDb[p];
    const norm = Number.isFinite(raw) ? clamp(raw - maxVal, -60, 0) : -60;
    const prev = Number.isFinite(outEnvDb[p]) ? outEnvDb[p] : -60;
    outEnvDb[p] = prev + k * (norm - prev);
  }
  return true;
}

/**
 * Live steadiness (0..100) over the recent voiced pitch window (default last 2 s).
 * Returns null until at least `minSamples` voiced frames exist in the window.
 */
export function computeRecentSteadiness(
  trace: ReadonlyArray<PitchTraceSample>,
  nowMs: number,
  jitterPct: number,
  windowMs = 2000,
  minSamples = 12
): number | null {
  let count = 0;
  let sum = 0;
  for (let i = trace.length - 1; i >= 0; i--) {
    const s = trace[i];
    if (nowMs - s.t > windowMs) break;
    if (!Number.isFinite(s.c)) continue;
    sum += s.c;
    count++;
  }
  if (count < minSamples) return null;

  const mean = sum / count;
  let sq = 0;
  for (let i = trace.length - 1; i >= 0; i--) {
    const s = trace[i];
    if (nowMs - s.t > windowMs) break;
    if (!Number.isFinite(s.c)) continue;
    const d = s.c - mean;
    sq += d * d;
  }
  const sd = Math.sqrt(sq / count);
  const safeJitter = Number.isFinite(jitterPct) ? Math.max(0, jitterPct) : 0;
  return steadinessScore(sd, safeJitter);
}

/**
 * Fraction (0..100%) of acoustic spectrum power concentrated inside the
 * 100..150 Hz vagal hum resonance corridor relative to the full 60..4000 Hz grid.
 */
export function computeVagalBandEnergyRatio(
  specDb: ArrayLike<number>,
  freqs: ArrayLike<number> = ENVELOPE_FREQS
): number {
  const n = Math.min(specDb.length, freqs.length);
  if (n < 2) return 0;
  let maxDb = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = specDb[i];
    if (Number.isFinite(v) && v > maxDb) maxDb = v;
  }
  if (!(maxDb > -105)) return 0;

  let totalPow = 0;
  let bandPow = 0;
  for (let i = 0; i < n; i++) {
    const db = specDb[i];
    if (!Number.isFinite(db)) continue;
    // Scale relative to peak so floating-point precision stays crisp
    const p = Math.pow(10, (db - maxDb) / 10);
    totalPow += p;
    const f = freqs[i];
    if (f >= SONIC_VAGAL_BAND_MIN_HZ && f <= SONIC_VAGAL_BAND_MAX_HZ) {
      bandPow += p;
    }
  }
  return totalPow > 1e-12 ? clamp((bandPow / totalPow) * 100, 0, 100) : 0;
}

/** Map frequency (Hz) to horizontal canvas coordinate on a log-frequency axis. */
export function plotXOfHz(
  hz: number,
  padL: number,
  plotW: number,
  minHz = ENVELOPE_MIN_HZ,
  maxHz = ENVELOPE_MAX_HZ
): number {
  const clampedHz = clamp(Number.isFinite(hz) ? hz : minHz, minHz, maxHz);
  const denom = Math.log(maxHz / minHz);
  if (!(denom > 0) || !(plotW > 0)) return padL;
  return padL + (Math.log(clampedHz / minHz) / denom) * plotW;
}

/** Inverse map horizontal canvas coordinate back to frequency (Hz) for hover probing. */
export function hzAtPlotX(
  x: number,
  padL: number,
  plotW: number,
  minHz = ENVELOPE_MIN_HZ,
  maxHz = ENVELOPE_MAX_HZ
): number {
  if (!(plotW > 0)) return minHz;
  const frac = clamp((x - padL) / plotW, 0, 1);
  return minHz * Math.pow(maxHz / minHz, frac);
}

/** Precompute log-frequency canvas X coordinates once per resize (outside 60 fps loop). */
export function buildLogFreqAxis(
  freqs: ArrayLike<number>,
  padL: number,
  plotW: number,
  outXs?: Float32Array,
  minHz = ENVELOPE_MIN_HZ,
  maxHz = ENVELOPE_MAX_HZ
): Float32Array {
  const n = freqs.length;
  const xs = outXs && outXs.length === n ? outXs : new Float32Array(n);
  const logMin = Math.log(minHz);
  const invLogSpan = 1 / Math.max(1e-9, Math.log(maxHz / minHz));
  for (let i = 0; i < n; i++) {
    const f = clamp(freqs[i], minHz, maxHz);
    xs[i] = padL + (Math.log(f) - logMin) * invLogSpan * plotW;
  }
  return xs;
}

/** Linearly sample a curve defined on `ENVELOPE_FREQS` at an arbitrary frequency `hz`. */
export function sampleCurveAtHz(
  values: ArrayLike<number>,
  hz: number,
  freqs: ArrayLike<number> = ENVELOPE_FREQS
): number {
  const n = Math.min(values.length, freqs.length);
  if (n === 0) return -120;
  if (hz <= freqs[0]) return values[0];
  if (hz >= freqs[n - 1]) return values[n - 1];
  // Binary search on strictly ascending log-frequency grid
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (freqs[mid] <= hz) lo = mid;
    else hi = mid;
  }
  const span = freqs[hi] - freqs[lo];
  const t = span > 0 ? (hz - freqs[lo]) / span : 0;
  return values[lo] + (values[hi] - values[lo]) * t;
}

/**
 * Split the rolling 20 s pitch-offset trace into contiguous voiced runs,
 * breaking cleanly on unvoiced `NaN` values, left-edge exits, or time gaps
 * (`> maxGapMs`) so 60 fps monotone splines never bridge across silences.
 */
export function extractVoicedTraceSegments(
  trace: ReadonlyArray<PitchTraceSample>,
  nowMs: number,
  windowMs: number,
  padL: number,
  plotW: number,
  yOfCents: (cents: number) => number,
  maxGapMs = SONIC_TRACE_GAP_MS
): VoicedTraceSegment[] {
  const segments: VoicedTraceSegment[] = [];
  if (trace.length === 0 || !(windowMs > 0) || !(plotW > 0)) return segments;

  let curX: number[] = [];
  let curY: number[] = [];
  let curInLock = 0;
  let lastT = -Infinity;

  const flush = () => {
    if (curX.length > 0) {
      const len = curX.length;
      const xs = new Float32Array(len);
      const ys = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        xs[i] = curX[i];
        ys[i] = curY[i];
      }
      segments.push({
        xs,
        ys,
        length: len,
        inLockFraction: curInLock / len
      });
      curX = [];
      curY = [];
      curInLock = 0;
    }
  };

  for (let i = 0; i < trace.length; i++) {
    const s = trace[i];
    const age = nowMs - s.t;
    if (age > windowMs || age < -50 || !Number.isFinite(s.c)) {
      flush();
      lastT = -Infinity;
      continue;
    }
    if (lastT > -Infinity && (s.t - lastT > maxGapMs || s.t <= lastT)) {
      flush();
    }
    const x = padL + plotW * (1 - age / windowMs);
    if (x < padL) {
      flush();
      lastT = -Infinity;
      continue;
    }
    curX.push(x);
    curY.push(yOfCents(s.c));
    if (Math.abs(s.c) <= LOCK_CENTS) curInLock++;
    lastT = s.t;
  }
  flush();
  return segments;
}

/**
 * Build a sanitized VoiceMetrics emission for the global bio engine and decide
 * whether meaningful hysteresis thresholds were crossed.
 */
export function buildVoiceEmission(
  prev: VoiceMetrics,
  live: {
    f0: number;
    clarity: number;
    jitter: number;
    shimmer: number;
    hnr: number;
    pertReady: boolean;
  }
): { next: VoiceMetrics; changed: boolean } {
  const voiced = Number.isFinite(live.f0) && live.f0 > 0;
  const next: VoiceMetrics = voiced
    ? {
        formantTuning: Math.round(clamp(live.clarity, 0, 1) * 100),
        jitter: live.pertReady && Number.isFinite(live.jitter) ? +live.jitter.toFixed(2) : 0,
        shimmer: live.pertReady && Number.isFinite(live.shimmer) ? +live.shimmer.toFixed(1) : 0,
        hnr: live.pertReady && Number.isFinite(live.hnr) ? +live.hnr.toFixed(1) : 0,
        f0Hz: +live.f0.toFixed(1)
      }
    : SONIC_ZERO_VOICE;

  const changed =
    Math.abs(next.formantTuning - prev.formantTuning) >= 2 ||
    Math.abs(next.hnr - prev.hnr) >= 0.5 ||
    Math.abs(next.jitter - prev.jitter) >= 0.1 ||
    Math.abs(next.shimmer - prev.shimmer) >= 0.5 ||
    Math.abs((next.f0Hz ?? 0) - (prev.f0Hz ?? 0)) >= 1.5 ||
    ((next.f0Hz ?? 0) === 0) !== ((prev.f0Hz ?? 0) === 0);

  return { next, changed };
}

/** Aggregate statistics across all hums captured in the current session. */
export function summarizeHumSession(hums: ReadonlyArray<HumRecord>): HumSessionSummary {
  const count = hums.length;
  if (count === 0) {
    return {
      count: 0,
      bestSteadiness: 0,
      avgSteadiness: 0,
      longestHumSec: 0,
      avgHnrDb: 0,
      avgLockPct: 0
    };
  }
  let bestSteadiness = 0;
  let sumSteadiness = 0;
  let longestHumSec = 0;
  let sumHnr = 0;
  let sumLock = 0;
  for (let i = 0; i < count; i++) {
    const h = hums[i];
    if (h.steadiness > bestSteadiness) bestSteadiness = h.steadiness;
    if (h.durationSec > longestHumSec) longestHumSec = h.durationSec;
    sumSteadiness += h.steadiness;
    sumHnr += h.hnr;
    sumLock += h.lockFraction;
  }
  return {
    count,
    bestSteadiness,
    avgSteadiness: sumSteadiness / count,
    longestHumSec,
    avgHnrDb: sumHnr / count,
    avgLockPct: (sumLock / count) * 100
  };
}

/** Validate and clamp persisted `localStorage` Sonic personal records. */
export function sanitizeSonicRecords(raw: unknown): SonicPersonalRecords {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_SONIC_RECORDS };
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, max) : 0;
  return {
    bestSteadiness: num(r.bestSteadiness, 100),
    longestHumSec: num(r.longestHumSec, 3600),
    longestLockSec: num(r.longestLockSec, 3600),
    bestHnrDb: num(r.bestHnrDb, 45),
    totalHums: Math.round(num(r.totalHums, 1_000_000))
  };
}

/**
 * Pure personal-record merger enforcing real-hardware-only + clean-SQI gating.
 * When `canPersist` is false (demo simulator, disconnected strap, or noisy SQI),
 * returns `prev` untouched with `updated: false`.
 */
export function mergeSonicRecords(
  prev: SonicPersonalRecords,
  hum: HumRecord | null,
  holdLockSec: number,
  canPersist: boolean
): SonicRecordMergeResult {
  if (!canPersist) {
    return {
      next: prev,
      updated: false,
      newBestSteadiness: false,
      newBestDuration: false,
      newBestLock: false
    };
  }
  const safeLock = Number.isFinite(holdLockSec) && holdLockSec >= SONIC_LOCK_HOLD_MS / 1000 ? holdLockSec : 0;
  let bestSteadiness = prev.bestSteadiness;
  let longestHumSec = prev.longestHumSec;
  let longestLockSec = prev.longestLockSec;
  let bestHnrDb = prev.bestHnrDb;
  let totalHums = prev.totalHums;

  let newBestSteadiness = false;
  let newBestDuration = false;
  let newBestLock = false;
  let updated = false;

  if (hum) {
    totalHums += 1;
    updated = true;
    if (hum.steadiness > bestSteadiness + 0.05) {
      bestSteadiness = +hum.steadiness.toFixed(1);
      newBestSteadiness = prev.totalHums > 0;
    }
    if (hum.durationSec > longestHumSec + 0.05) {
      longestHumSec = +hum.durationSec.toFixed(1);
      newBestDuration = prev.totalHums > 0;
    }
    if (hum.hnr > bestHnrDb + 0.05) {
      bestHnrDb = +hum.hnr.toFixed(1);
    }
  }

  if (safeLock > longestLockSec + 0.2) {
    longestLockSec = +safeLock.toFixed(1);
    newBestLock = prev.longestLockSec > 0;
    updated = true;
  }

  if (!updated) {
    return {
      next: prev,
      updated: false,
      newBestSteadiness: false,
      newBestDuration: false,
      newBestLock: false
    };
  }

  return {
    next: {
      bestSteadiness,
      longestHumSec,
      longestLockSec,
      bestHnrDb,
      totalHums
    },
    updated: true,
    newBestSteadiness,
    newBestDuration,
    newBestLock
  };
}

/** Build an RFC-4180 CSV export of logged vocal hums for lab analysis. */
export function buildHumCsvExport(
  hums: ReadonlyArray<HumRecord>,
  meta: { targetHz: number; hardwareConnected: boolean; simulating: boolean }
): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const provenance = meta.simulating
    ? 'MIC_MEASURED_CARDIAC_SIMULATED'
    : meta.hardwareConnected
      ? 'MIC_AND_HARDWARE_MEASURED'
      : 'MIC_ONLY_MEASURED';

  const lines: string[] = [
    `# Sonic Mirror Hum Log | Target: ${meta.targetHz} Hz | Provenance: ${provenance}`,
    'id,duration_sec,mean_f0_hz,mean_cents_vs_target,cents_sd,lock_pct,hnr_db,jitter_pct,shimmer_pct,steadiness_score'
  ];

  // Export chronological order (oldest first)
  const chronological = [...hums].reverse();
  for (const h of chronological) {
    lines.push(
      [
        h.id,
        h.durationSec.toFixed(2),
        h.meanF0.toFixed(2),
        h.meanCentsVsTarget.toFixed(1),
        h.centsSd.toFixed(1),
        Math.round(h.lockFraction * 100),
        h.hnr.toFixed(2),
        h.jitter.toFixed(3),
        h.shimmer.toFixed(2),
        h.steadiness.toFixed(1)
      ]
        .map(esc)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export { ENVELOPE_FREQS, ENVELOPE_MAX_HZ, ENVELOPE_MIN_HZ, ENVELOPE_POINTS, LOCK_CENTS };
