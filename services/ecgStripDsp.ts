/**
 * Pure DSP, playhead smoothing, freshness/SQI gating, and export utilities
 * for the Live ECG module (`components/modules/EcgModule.tsx`).
 *
 * All functions here are pure, allocation-light, and decoupled from React/DOM
 * so they can be verified deterministically in Node unit tests.
 */
import type { BeatTemplate, EcgStripData, EdrSample, QualityLevel, RPeak, SignalQuality } from './ecgDsp.ts';
import { lowerBound } from './ecgDsp.ts';

export const ECG_STALE_MS = 4000;
export const ECG_WARMUP_MIN_SEC = 3.5;
export const ECG_WARMUP_MIN_BEATS = 4;
export const ECG_ARTIFACT_GATE_THRESHOLD = 0.20;

export type EcgSourceMode = 'POLAR_PMD' | 'POLAR_HRM' | 'CAMERA_PPG' | 'SIMULATOR' | 'STANDBY';
export type EcgEffectiveQuality = QualityLevel | 'WARMING_UP' | 'STALE';
export type EcgMetricProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

// ---------------------------------------------------------------------------
// Sub-sample linear interpolation (binary search on monotonic timestamps)
// ---------------------------------------------------------------------------

export function interpSeriesAt(t: readonly number[], v: readonly number[], target: number): number {
  const n = Math.min(t.length, v.length);
  if (n === 0) return 0;
  const i = lowerBound(t as number[], target);
  if (i <= 0) return v[0] ?? 0;
  if (i >= n) return v[n - 1] ?? 0;
  const dt = t[i] - t[i - 1];
  if (dt <= 1e-6) return v[i];
  const f = (target - t[i - 1]) / dt;
  return v[i - 1] + (v[i] - v[i - 1]) * f;
}

// ---------------------------------------------------------------------------
// 60 fps Adaptive Real-Data Conveyor Playhead
// Smooths both ~20 ms simulator ticks and ~560 ms Polar H10 BLE bursts into
// a monotonic 60 fps playhead that NEVER extrapolates future samples.
// ---------------------------------------------------------------------------

export interface EcgPlayheadState {
  playheadT: number;
  primed: boolean;
  lastSampleT: number;
  lastPacketWallMs: number;
  cadenceEmaMs: number;
  targetLagMs: number;
}

export function createEcgPlayheadState(): EcgPlayheadState {
  return {
    playheadT: 0,
    primed: false,
    lastSampleT: 0,
    lastPacketWallMs: 0,
    cadenceEmaMs: 120,
    targetLagMs: 120
  };
}

/**
 * Notify playhead when new ECG samples arrive in the processor buffer.
 * Adapts target real-data conveyor lag to cover observed packet spacing without
 * excessive delay (~90 ms on simulator, ~620 ms on 560 ms Polar H10 PMD packets).
 */
export function recordEcgPacketArrival(
  state: EcgPlayheadState,
  newestSampleT: number,
  wallNowMs: number
): EcgPlayheadState {
  if (!Number.isFinite(newestSampleT) || newestSampleT <= 0) return state;

  let cadenceEmaMs = state.cadenceEmaMs;
  if (state.lastPacketWallMs > 0 && newestSampleT > state.lastSampleT) {
    const gapWall = wallNowMs - state.lastPacketWallMs;
    if (gapWall >= 12 && gapWall <= 1200) {
      // Fast rise for bursty BLE packets, gentle relaxation when feed becomes denser
      const alpha = gapWall > cadenceEmaMs ? 0.35 : 0.08;
      cadenceEmaMs = cadenceEmaMs + (gapWall - cadenceEmaMs) * alpha;
    }
  }

  // Cover 1.12x the inter-packet interval plus a 40 ms jitter cushion, clamped to [75, 720] ms
  const targetLagMs = Math.max(75, Math.min(720, cadenceEmaMs * 1.12 + 40));

  return {
    ...state,
    lastSampleT: newestSampleT,
    lastPacketWallMs: wallNowMs,
    cadenceEmaMs,
    targetLagMs
  };
}

/**
 * Advance visual playhead by `dtSec` at 60 fps.
 * Guarantees:
 *  - strictly monotonic forward progression (except on reset/discontinuity > 2500 ms),
 *  - never exceeds `latestSampleT` (zero future extrapolation / zero invented samples),
 *  - holds still when frozen or when the sample feed has drained up to `latestSampleT`.
 */
export function stepEcgPlayhead(
  state: EcgPlayheadState,
  latestSampleT: number,
  earliestSampleT: number,
  dtSec: number,
  isFrozen: boolean
): EcgPlayheadState {
  if (!Number.isFinite(latestSampleT) || latestSampleT <= 0) {
    return createEcgPlayheadState();
  }

  const clampedDtMs = Math.max(0, Math.min(100, (Number.isFinite(dtSec) ? dtSec : 0) * 1000));
  const desiredT = Math.max(earliestSampleT, latestSampleT - state.targetLagMs);

  // First sample or large discontinuity (source switch / reconnect / long tab sleep)
  if (
    !state.primed ||
    latestSampleT < state.playheadT - 50 ||
    Math.abs(desiredT - state.playheadT) > 2500
  ) {
    return {
      ...state,
      playheadT: desiredT,
      primed: true
    };
  }

  if (isFrozen || clampedDtMs <= 0) {
    return state;
  }

  // Nominal real-time advance + gentle proportional phase-lock toward desired real-data lag
  const errMs = desiredT - state.playheadT;
  const pullRate = errMs > 0 ? 3.2 : 1.6;
  const pullMs = errMs * (1 - Math.exp(-pullRate * (clampedDtMs / 1000)));
  let nextT = state.playheadT + clampedDtMs + pullMs;

  // Hard invariants: never go backwards, never overtake real measured samples
  if (nextT < state.playheadT) nextT = state.playheadT;
  if (nextT > latestSampleT) nextT = latestSampleT;

  return {
    ...state,
    playheadT: nextT,
    primed: true
  };
}

// ---------------------------------------------------------------------------
// Telemetry Status: Freshness, Warmup, SQI Gate & Hardware Provenance
// ---------------------------------------------------------------------------

export interface EcgTelemetryInput {
  sampleCount: number;
  streamSpanSec: number;
  peakCount: number;
  lastArrivalWallMs: number;
  wallNowMs: number;
  quality: SignalQuality | null;
  isSimulating: boolean;
  isConnected?: boolean;
  isPolar: boolean;
  isCameraActive?: boolean;
  pmdEcgActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
}

export interface EcgTelemetryStatus {
  sourceMode: EcgSourceMode;
  isHardwareLive: boolean;
  isPolarPmd: boolean;
  isFresh: boolean;
  isStale: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  effectiveQualityLevel: EcgEffectiveQuality;
  sqiGated: boolean;
  sqiGateKind: 'NONE' | 'ECG_POOR' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT';
  artifactPct: number;
  suppressMorphology: boolean;
  primaryProvenance: 'MEASURED' | 'MODEL';
}

export function evaluateEcgTelemetryStatus(input: EcgTelemetryInput): EcgTelemetryStatus {
  const isHardwareLive = Boolean((input.isConnected ?? input.isPolar) && !input.isSimulating);
  const isPolarPmd = Boolean(isHardwareLive && (input.pmdEcgActive ?? input.isPolar));
  const isCamera = Boolean(!input.isSimulating && !isPolarPmd && input.isCameraActive);

  const sourceMode: EcgSourceMode = input.isSimulating
    ? 'SIMULATOR'
    : isPolarPmd
      ? 'POLAR_PMD'
      : isCamera
        ? 'CAMERA_PPG'
        : isHardwareLive && input.isPolar
          ? 'POLAR_HRM'
          : 'STANDBY';

  const hasSource = input.isSimulating || isHardwareLive;
  const arrivalAgeMs =
    input.lastArrivalWallMs > 0 ? Math.max(0, input.wallNowMs - input.lastArrivalWallMs) : Infinity;

  const isFresh =
    input.sampleCount >= 20 &&
    arrivalAgeMs <= ECG_STALE_MS &&
    (hasSource || arrivalAgeMs <= 2000);

  const isStale = input.sampleCount > 0 && !isFresh;

  const rawQuality = input.quality?.level ?? 'NO_SIGNAL';
  const rawIssue = input.quality?.issue ?? '';
  const isFlatOrSaturated =
    rawQuality === 'NO_SIGNAL' ||
    /saturated|high noise/i.test(rawIssue);

  // During Pan-Tompkins adaptive threshold learning (~2.6 s) and initial 4-beat template lock,
  // avoid screaming red "POOR: No beats detected" on a healthy new stream.
  const waitingFirstBeats =
    isFresh &&
    !isFlatOrSaturated &&
    (input.streamSpanSec < ECG_WARMUP_MIN_SEC ||
      (input.peakCount < ECG_WARMUP_MIN_BEATS && input.streamSpanSec < 9.0));

  const timeProgress = Math.min(1, Math.max(0, input.streamSpanSec / ECG_WARMUP_MIN_SEC));
  const beatProgress = Math.min(1, Math.max(0, input.peakCount / ECG_WARMUP_MIN_BEATS));
  const warmupPct = !isFresh
    ? 0
    : Math.round(Math.min(100, (0.45 * timeProgress + 0.55 * beatProgress) * 100));

  let effectiveQualityLevel: EcgEffectiveQuality;
  if (input.sampleCount < 20) {
    effectiveQualityLevel = 'NO_SIGNAL';
  } else if (isStale) {
    effectiveQualityLevel = 'STALE';
  } else if (rawQuality === 'NO_SIGNAL') {
    effectiveQualityLevel = 'NO_SIGNAL';
  } else if (waitingFirstBeats && (rawQuality === 'POOR' || input.peakCount < ECG_WARMUP_MIN_BEATS)) {
    effectiveQualityLevel = 'WARMING_UP';
  } else {
    effectiveQualityLevel = rawQuality;
  }

  const clampedArtifactRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? Math.max(0, Math.min(1, input.artifactRate))
      : 0;
  const artifactPct = Math.round(clampedArtifactRate * 100);

  let sqiGateKind: EcgTelemetryStatus['sqiGateKind'] = 'NONE';
  if (effectiveQualityLevel === 'POOR') {
    sqiGateKind = 'ECG_POOR';
  } else if (input.epochRejected && isFresh && !waitingFirstBeats) {
    sqiGateKind = 'EPOCH_REJECTED';
  } else if (clampedArtifactRate > ECG_ARTIFACT_GATE_THRESHOLD && isFresh && !waitingFirstBeats) {
    sqiGateKind = 'HIGH_ARTIFACT';
  }

  const sqiGated = sqiGateKind !== 'NONE';
  const suppressMorphology =
    !isFresh ||
    waitingFirstBeats ||
    sqiGated ||
    effectiveQualityLevel === 'NO_SIGNAL' ||
    effectiveQualityLevel === 'STALE';

  // Strict provenance invariant: simulated or disconnected data is NEVER labeled MEASURED.
  const primaryProvenance: 'MEASURED' | 'MODEL' = isHardwareLive && isFresh ? 'MEASURED' : 'MODEL';

  return {
    sourceMode,
    isHardwareLive,
    isPolarPmd,
    isFresh,
    isStale,
    isWarmingUp: waitingFirstBeats,
    warmupPct,
    effectiveQualityLevel,
    sqiGated,
    sqiGateKind,
    artifactPct,
    suppressMorphology,
    primaryProvenance
  };
}

export interface CameraEcgBeatMetrics {
  hrBpm: number | null;
  rrMs: number | null;
  validRrMs: number[];
}

/**
 * Extracts live heart speed and beat spacing from fingertip camera beats when no
 * electrical ECG strip is available. Never fabricates ECG morphology.
 */
export function computeCameraEcgBeatMetrics(
  rrIntervals: readonly number[] | undefined,
  bpm: number
): CameraEcgBeatMetrics {
  const validRrMs = (rrIntervals ?? []).filter(v => Number.isFinite(v) && v >= 280 && v <= 2200);
  let rrMs: number | null = null;
  if (validRrMs.length > 0) {
    const recent = validRrMs.slice(-10).sort((a, b) => a - b);
    const mid = Math.floor(recent.length / 2);
    rrMs = recent.length % 2 === 1 ? recent[mid] : (recent[mid - 1] + recent[mid]) / 2;
  } else if (Number.isFinite(bpm) && bpm > 0) {
    rrMs = 60_000 / bpm;
  }
  const hrBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : rrMs ? 60_000 / rrMs : null;
  return { hrBpm, rrMs, validRrMs };
}

// ---------------------------------------------------------------------------
// Cached Per-Beat Lab Transforms (run at 1 Hz outside 60 fps canvas loop)
// ---------------------------------------------------------------------------

export interface RrTachogramPoint {
  t: number;
  rrMs: number;
  hrBpm: number;
}

export interface RrTachogramSummary {
  points: RrTachogramPoint[];
  minHr: number;
  maxHr: number;
  meanRr: number | null;
  rmssdMs: number | null;
}

export function extractRrTachogram(peaks: readonly RPeak[], maxBeats = 40): RrTachogramSummary {
  const points: RrTachogramPoint[] = [];
  if (peaks.length < 2) {
    return { points, minHr: 50, maxHr: 100, meanRr: null, rmssdMs: null };
  }

  const start = Math.max(1, peaks.length - maxBeats);
  let rrSum = 0;
  let diffSqSum = 0;
  let diffCount = 0;
  let minHr = Infinity;
  let maxHr = -Infinity;

  for (let i = start; i < peaks.length; i++) {
    const tPrev = peaks[i - 1].trueT ?? peaks[i - 1].t;
    const tCurr = peaks[i].trueT ?? peaks[i].t;
    const rr = tCurr - tPrev;
    if (rr < 270 || rr > 2200) continue;
    const hr = 60000 / rr;
    if (points.length > 0) {
      const prevRr = points[points.length - 1].rrMs;
      const d = rr - prevRr;
      // Ignore single missed-beat gaps (> 350 ms jump) in short RMSSD display summary
      if (Math.abs(d) < 350) {
        diffSqSum += d * d;
        diffCount++;
      }
    }
    points.push({ t: tCurr, rrMs: rr, hrBpm: hr });
    rrSum += rr;
    if (hr < minHr) minHr = hr;
    if (hr > maxHr) maxHr = hr;
  }

  if (points.length === 0) {
    return { points, minHr: 50, maxHr: 100, meanRr: null, rmssdMs: null };
  }

  return {
    points,
    minHr,
    maxHr,
    meanRr: rrSum / points.length,
    rmssdMs: diffCount >= 2 ? Math.sqrt(diffSqSum / diffCount) : null
  };
}

export interface EdrCurvePoint {
  t: number;
  norm: number;
}

export function extractEdrCurve(edr: readonly EdrSample[] | undefined, maxPoints = 48): EdrCurvePoint[] {
  if (!edr || edr.length < 2) return [];
  const slice = edr.slice(-maxPoints);
  const out: EdrCurvePoint[] = [];
  for (let i = 0; i < slice.length; i++) {
    const s = slice[i];
    if (!Number.isFinite(s.t) || !Number.isFinite(s.normalized)) continue;
    out.push({ t: s.t, norm: Math.max(-3.5, Math.min(3.5, s.normalized)) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Caliper & Beat Template Helpers
// ---------------------------------------------------------------------------

export interface CaliperPoint {
  t: number;
  v: number;
}

export interface CaliperMeasurement {
  dtMs: number | null;
  dvMv: number | null;
  rateBpm: number | null;
}

export function computeCaliperMeasurements(
  caliperA: CaliperPoint | null,
  caliperB: CaliperPoint | null
): CaliperMeasurement {
  if (!caliperA || !caliperB) {
    return { dtMs: null, dvMv: null, rateBpm: null };
  }
  const dtMs = Math.abs(caliperB.t - caliperA.t);
  const dvMv = caliperB.v - caliperA.v;
  const rateBpm = dtMs > 150 ? Math.round(60000 / dtMs) : null;
  return { dtMs, dvMv, rateBpm };
}

export interface BeatTemplateStats {
  rAmpMv: number | null;
  tAmpMv: number | null;
  trRatio: number | null;
  nBeats: number;
}

export function computeBeatTemplateStats(template: BeatTemplate | null): BeatTemplateStats {
  if (!template || template.offsets.length < 4 || template.values.length !== template.offsets.length) {
    return { rAmpMv: null, tAmpMv: null, trRatio: null, nBeats: 0 };
  }
  const rVal = interpSeriesAt(template.offsets, template.values, template.fid.rPeak) - template.iso;
  const rAmpMv = Number.isFinite(rVal) ? Math.abs(rVal) : null;
  let tAmpMv: number | null = null;
  if (template.fid.tPeak !== null) {
    const tVal = interpSeriesAt(template.offsets, template.values, template.fid.tPeak) - template.iso;
    if (Number.isFinite(tVal)) tAmpMv = tVal;
  }
  const trRatio =
    rAmpMv !== null && rAmpMv > 0.05 && tAmpMv !== null
      ? Math.abs(tAmpMv) / rAmpMv
      : null;

  return {
    rAmpMv,
    tAmpMv,
    trRatio,
    nBeats: template.nBeats
  };
}

// ---------------------------------------------------------------------------
// Provenance-Stamped CSV Export
// ---------------------------------------------------------------------------

export interface EcgCsvExportMeta {
  sourceLabel: string;
  isSimulating: boolean;
  fs: number;
  filterLabel: string;
  notchLabel: string;
}

export function buildEcgCsvExport(data: EcgStripData, meta: EcgCsvExportMeta): string {
  if (data.t.length === 0) return '';
  const peakSet = new Set<number>();
  for (const p of data.peaks) {
    const i = lowerBound(data.t, p.t);
    const j = i > 0 && (i >= data.t.length || p.t - data.t[i - 1] < data.t[i] - p.t) ? i - 1 : i;
    if (j >= 0 && j < data.t.length) peakSet.add(j);
  }
  const t0 = data.t[0];
  const provenanceStamp = meta.isSimulating
    ? 'SIMULATED SYNTHETIC ECG (NOT LIVE HARDWARE)'
    : 'LIVE SENSOR MEASUREMENT';
  const lines = [
    `# Lead-I ECG export | ${provenanceStamp} | ${meta.sourceLabel} | fs~${meta.fs.toFixed(1)} Hz | ${meta.filterLabel} | ${meta.notchLabel}`,
    'time_ms,epoch_ms,raw_mv,filtered_mv,r_peak'
  ];
  for (let i = 0; i < data.t.length; i++) {
    lines.push(
      `${(data.t[i] - t0).toFixed(1)},${Math.round(data.t[i])},${data.raw[i].toFixed(4)},${data.disp[i].toFixed(4)},${peakSet.has(i) ? 1 : 0}`
    );
  }
  return lines.join('\n');
}
