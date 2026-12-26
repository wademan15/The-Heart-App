/**
 * Pure DSP, Gating, Provenance & Hardware-Only Persistence Utilities for the
 * T-Wave Alternans (TWA) Module.
 *
 * Design guarantees:
 * - Strict 130 Hz PMD ECG gating: standard BLE HRM (RR-only) straps and
 *   sub-100 Hz streams are explicitly rejected so synthetic/stale values never appear.
 * - SQI gate triggers whenever `epochRejected` is true, RR artifact rate > 20%,
 *   or ECG beat rejection rate > 20%, suppressing false verdicts and blocking saves.
 * - Strict provenance: simulated or disconnected streams are NEVER labeled `MEASURED`.
 * - Real-hardware-only persistence: `localStorage` writes are strictly blocked
 *   when simulating, disconnected, BLE HRM RR-only, warming up, stale, or SQI-gated.
 */

import type { DiagnosticsMetrics, TWAMetrics } from '../types';

export type AlternansProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export type AlternansSourceMode =
  | 'POLAR_PMD_130HZ'
  | 'SIMULATOR_130HZ'
  | 'BLE_HRM_RR_ONLY'
  | 'LOW_RATE_ECG'
  | 'DISCONNECTED';

export type AlternansPhase = 'GATED' | 'ACQUIRING' | 'TRACKING';

export type AlternansSqiReason =
  | 'EPOCH_REJECTED'
  | 'RR_ARTIFACT_RATE'
  | 'ECG_BEAT_REJECTION'
  | null;

export type AlternansEffectiveVerdict =
  | 'NONE'
  | 'SQI_GATED'
  | 'BELOW_NOISE'
  | 'BORDERLINE'
  | 'DETECTED'
  | 'WHOLE_BEAT';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface AlternansGateInput {
  metrics: TWAMetrics;
  diagnostics?: DiagnosticsMetrics;
  isConnected?: boolean;
  isSimulating?: boolean;
  pmdEcgActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  lastUpdateWallMs: number;
  wallNowMs: number;
  isFrozen?: boolean;
}

export interface AlternansGateState {
  sourceMode: AlternansSourceMode;
  gateOpen: boolean;
  isHardwarePolarPmd: boolean;
  isSimulating: boolean;
  isConnected: boolean;
  pmdEcgActive: boolean;
  sampleRateHz: number;
  deviceName: string;
  phase: AlternansPhase;
  sqiGated: boolean;
  sqiReason: AlternansSqiReason;
  effectiveArtifactRate: number;
  rrArtifactRate: number;
  twaRejectRate: number;
  isStale: boolean;
  effectiveVerdict: AlternansEffectiveVerdict;
  canPersistBaseline: boolean;
  qtviAllowed: boolean;
}

export interface AlternansRejectCause {
  key: string;
  count: number;
}

export interface AlternansTemplateAnalysis {
  hasTemplates: boolean;
  timesMs: Float32Array;
  evenUv: Float32Array;
  oddUv: Float32Array;
  diffUv: Float32Array;
  absDiffUv: Float32Array;
  validMask: Uint8Array;
  validCount: number;
  winStartMs: number;
  winEndMs: number;
  startMs: number;
  endMs: number;
  stepMs: number;
  nEven: number;
  nOdd: number;
  overlayMinUv: number;
  overlayMaxUv: number;
  diffAbsMaxUv: number;
  tAmpUv: number;
  tPeakMs: number | null;
  alternansRatioPct: number | null;
  windowAreaUvMs: number;
  netDeltaUv: number;
  topRejectCauses: AlternansRejectCause[];
}

export interface AlternansTrendPoint {
  d: number;
  n: number;
  minutesAgo: number;
}

export interface AlternansTrendSummary {
  points: AlternansTrendPoint[];
  topUv: number;
  peakDeltaUv: number;
  medianNoiseUv: number;
  latestDeltaUv: number;
  latestNoiseUv: number;
  slots: number;
}

export interface AlternansRespAliasing {
  atRisk: boolean;
  respBpm: number | null;
  halfHrBpm: number | null;
  cyclesPerBeat: number | null;
}

export interface AlternansHardwareBaseline {
  deltaUv: number;
  noiseUv: number;
  kScore: number;
  tAmpUv: number;
  heartRate: number;
  validBeats: number;
  sampleRateHz: number;
  savedAt: number;
}

export type BaselineSaveReason =
  | 'OK'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'NO_PMD_130HZ'
  | 'WARMUP'
  | 'SQI_GATED'
  | 'STALE'
  | 'STORAGE_UNAVAILABLE';

export const ALTERNANS_MIN_ECG_HZ = 100;
export const ALTERNANS_SQI_ARTIFACT_LIMIT = 0.20;
export const ALTERNANS_STALE_MS = 8000;
export const ALTERNANS_TREND_SLOTS = 72;
export const ALTERNANS_TREND_STEP_SEC = 5;
export const ALTERNANS_BASELINE_STORAGE_KEY = 'heart.alternans.hardwareBaseline.v1';

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage unavailable (private browsing / SSR / Node test)
  }
  return null;
}

/**
 * Evaluate strict 130 Hz PMD ECG gating, SQI protection, signal freshness,
 * effective verdict, and hardware-only persistence eligibility.
 */
export function evaluateAlternansGate(input: AlternansGateInput): AlternansGateState {
  const {
    metrics,
    diagnostics,
    isConnected: isConnectedProp,
    isSimulating: isSimulatingProp,
    pmdEcgActive: pmdEcgActiveProp,
    epochRejected: epochRejectedProp,
    artifactRate: artifactRateProp,
    lastUpdateWallMs,
    wallNowMs,
    isFrozen = false
  } = input;

  const telemetrySource = diagnostics?.telemetry?.source;
  const isSimulating = Boolean(isSimulatingProp || telemetrySource === 'SIMULATOR');

  const isConnected =
    isConnectedProp !== undefined
      ? Boolean(isConnectedProp)
      : telemetrySource === 'POLAR_H10_PMD' || telemetrySource === 'BLE_HRM';

  const pmdEcgActive =
    pmdEcgActiveProp !== undefined
      ? Boolean(pmdEcgActiveProp)
      : Boolean(diagnostics?.pmdEcgActive);

  const reportedRates = [
    metrics.sampleRate,
    diagnostics?.ecgSampleRate,
    diagnostics?.telemetry?.ecgSampleRate
  ];
  let sampleRateHz = 0;
  for (const r of reportedRates) {
    if (typeof r === 'number' && Number.isFinite(r) && r > 0) {
      sampleRateHz = Math.round(r);
      break;
    }
  }

  const rawStatus = metrics.status ?? 'NO_ECG';
  const deviceName =
    diagnostics?.telemetry?.deviceName ||
    diagnostics?.ecgSource ||
    (isSimulating ? 'McSharry-Clifford Simulator' : isConnected ? 'Heart Sensor' : 'No Sensor');

  let sourceMode: AlternansSourceMode;
  if (isSimulating) {
    if (sampleRateHz > 0 && sampleRateHz < ALTERNANS_MIN_ECG_HZ) {
      sourceMode = 'LOW_RATE_ECG';
    } else if (
      pmdEcgActive ||
      rawStatus === 'ACQUIRING' ||
      rawStatus === 'TRACKING' ||
      sampleRateHz >= ALTERNANS_MIN_ECG_HZ
    ) {
      sourceMode = 'SIMULATOR_130HZ';
    } else {
      sourceMode = 'DISCONNECTED';
    }
  } else if (isConnectedProp === false) {
    sourceMode = 'DISCONNECTED';
  } else if (telemetrySource === 'BLE_HRM') {
    sourceMode = 'BLE_HRM_RR_ONLY';
  } else if (sampleRateHz > 0 && sampleRateHz < ALTERNANS_MIN_ECG_HZ) {
    sourceMode = 'LOW_RATE_ECG';
  } else if (
    pmdEcgActive &&
    (isConnected || telemetrySource === 'POLAR_H10_PMD' || sampleRateHz >= ALTERNANS_MIN_ECG_HZ)
  ) {
    sourceMode = 'POLAR_PMD_130HZ';
  } else if (
    rawStatus !== 'NO_ECG' &&
    sampleRateHz >= ALTERNANS_MIN_ECG_HZ &&
    telemetrySource !== 'IDLE'
  ) {
    sourceMode = 'POLAR_PMD_130HZ';
  } else if (isConnected) {
    // Connected BLE device without active 130 Hz PMD ECG (standard BLE HRM or PMD ECG inactive)
    sourceMode = 'BLE_HRM_RR_ONLY';
  } else {
    sourceMode = 'DISCONNECTED';
  }

  const gateOpen = sourceMode === 'POLAR_PMD_130HZ' || sourceMode === 'SIMULATOR_130HZ';

  // Confirm genuine hardware Polar H10 PMD (never simulator, never unverified disconnected state)
  const hardwareConfirmed =
    isConnectedProp === true ||
    (isConnectedProp === undefined && telemetrySource === 'POLAR_H10_PMD' && pmdEcgActive);
  const isHardwarePolarPmd =
    !isSimulating && sourceMode === 'POLAR_PMD_130HZ' && hardwareConfirmed;

  const hasTemplates = Boolean(
    metrics.templates &&
      Array.isArray(metrics.templates.even) &&
      Array.isArray(metrics.templates.odd) &&
      metrics.templates.even.length >= 2 &&
      metrics.templates.odd.length === metrics.templates.even.length
  );

  const phase: AlternansPhase = !gateOpen
    ? 'GATED'
    : rawStatus === 'TRACKING' && hasTemplates
      ? 'TRACKING'
      : 'ACQUIRING';

  // SQI protection: combine sanitizer epoch gate, RR artifact rate, and ECG TWA rejection rate
  const effectiveEpochRejected =
    epochRejectedProp !== undefined
      ? Boolean(epochRejectedProp)
      : Boolean(diagnostics?.sanitizerReport?.epochRejected);

  let rrArtifactRate = 0;
  if (typeof artifactRateProp === 'number' && Number.isFinite(artifactRateProp)) {
    rrArtifactRate = clamp01(artifactRateProp);
  } else if (
    diagnostics?.sanitizerReport &&
    diagnostics.sanitizerReport.totalRawBeats > 0 &&
    Number.isFinite(diagnostics.sanitizerReport.validEpochPct)
  ) {
    rrArtifactRate = clamp01(1 - diagnostics.sanitizerReport.validEpochPct / 100);
  }

  const twaRejectRate =
    typeof metrics.rejectRate === 'number' && Number.isFinite(metrics.rejectRate)
      ? clamp01(metrics.rejectRate)
      : 0;

  let sqiReason: AlternansSqiReason = null;
  if (gateOpen) {
    if (effectiveEpochRejected) {
      sqiReason = 'EPOCH_REJECTED';
    } else if (rrArtifactRate > ALTERNANS_SQI_ARTIFACT_LIMIT) {
      sqiReason = 'RR_ARTIFACT_RATE';
    } else if (twaRejectRate > ALTERNANS_SQI_ARTIFACT_LIMIT) {
      sqiReason = 'ECG_BEAT_REJECTION';
    }
  }

  const sqiGated = sqiReason !== null;
  const effectiveArtifactRate = gateOpen ? Math.max(rrArtifactRate, twaRejectRate) : rrArtifactRate;

  const isStale =
    gateOpen &&
    !isFrozen &&
    lastUpdateWallMs > 0 &&
    Number.isFinite(wallNowMs) &&
    wallNowMs - lastUpdateWallMs > ALTERNANS_STALE_MS;

  let effectiveVerdict: AlternansEffectiveVerdict = 'NONE';
  if (phase === 'TRACKING') {
    if (sqiGated) {
      effectiveVerdict = 'SQI_GATED';
    } else {
      effectiveVerdict = metrics.verdict ?? 'NONE';
    }
  }

  const canPersistBaseline =
    isHardwarePolarPmd &&
    phase === 'TRACKING' &&
    !sqiGated &&
    !isStale &&
    !isFrozen;

  const qtviAllowed = gateOpen && !sqiGated && !isStale;

  return {
    sourceMode,
    gateOpen,
    isHardwarePolarPmd,
    isSimulating,
    isConnected,
    pmdEcgActive,
    sampleRateHz,
    deviceName,
    phase,
    sqiGated,
    sqiReason,
    effectiveArtifactRate,
    rrArtifactRate,
    twaRejectRate,
    isStale,
    effectiveVerdict,
    canPersistBaseline,
    qtviAllowed
  };
}

/**
 * Strict MetricReadout provenance resolver.
 * Never labels simulated, offline, or non-PMD readings as `MEASURED`.
 */
export function resolveAlternansProvenance(
  kind: 'DIRECT_ECG' | 'ESTIMATOR' | 'EXPLORATORY',
  isHardwarePolarPmd: boolean
): AlternansProvenance {
  if (kind === 'EXPLORATORY') return 'EXPLORATORY';
  if (kind === 'ESTIMATOR') return 'MODEL';
  return isHardwarePolarPmd ? 'MEASURED' : 'MODEL';
}

/**
 * Precompute cached template arrays, bounds, difference waveform, integrated
 * ST-T split area, alternans ratio, and sorted rejection causes outside the 60 fps draw loop.
 */
export function analyzeAlternansTemplates(metrics: TWAMetrics): AlternansTemplateAnalysis {
  const tpl = metrics.templates;
  const topRejectCauses: AlternansRejectCause[] = Object.entries(metrics.rejectCounts ?? {})
    .filter(([, count]) => typeof count === 'number' && Number.isFinite(count) && count > 0)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count);

  if (
    !tpl ||
    !Array.isArray(tpl.even) ||
    !Array.isArray(tpl.odd) ||
    tpl.even.length < 2 ||
    tpl.odd.length !== tpl.even.length
  ) {
    return {
      hasTemplates: false,
      timesMs: new Float32Array(0),
      evenUv: new Float32Array(0),
      oddUv: new Float32Array(0),
      diffUv: new Float32Array(0),
      absDiffUv: new Float32Array(0),
      validMask: new Uint8Array(0),
      validCount: 0,
      winStartMs: 90,
      winEndMs: 420,
      startMs: 60,
      endMs: 600,
      stepMs: 10,
      nEven: 0,
      nOdd: 0,
      overlayMinUv: -60,
      overlayMaxUv: 60,
      diffAbsMaxUv: 20,
      tAmpUv: 0,
      tPeakMs: null,
      alternansRatioPct: null,
      windowAreaUvMs: 0,
      netDeltaUv: 0,
      topRejectCauses
    };
  }

  const n = tpl.even.length;
  const timesMs = new Float32Array(n);
  const evenUv = new Float32Array(n);
  const oddUv = new Float32Array(n);
  const diffUv = new Float32Array(n);
  const absDiffUv = new Float32Array(n);
  const validMask = new Uint8Array(n);

  let validCount = 0;
  let lo = 0;
  let hi = 0;
  let diffAbsMax = 0;
  let tPeakAbs = 0;
  let tPeakSigned = 0;
  let tPeakMs: number | null = null;

  for (let i = 0; i < n; i++) {
    const ms = tpl.startMs + i * tpl.stepMs;
    timesMs[i] = ms;
    const ev = tpl.even[i];
    const od = tpl.odd[i];
    if (Number.isFinite(ev) && Number.isFinite(od)) {
      validMask[i] = 1;
      validCount++;
      evenUv[i] = ev;
      oddUv[i] = od;
      const d = ev - od;
      diffUv[i] = d;
      const ad = Math.abs(d);
      absDiffUv[i] = ad;
      if (ev < lo) lo = ev;
      if (ev > hi) hi = ev;
      if (od < lo) lo = od;
      if (od > hi) hi = od;
      if (ms >= tpl.winStartMs && ms <= tpl.winEndMs) {
        if (ad > diffAbsMax) diffAbsMax = ad;
        const mean = 0.5 * (ev + od);
        if (Math.abs(mean) > tPeakAbs) {
          tPeakAbs = Math.abs(mean);
          tPeakSigned = mean;
          tPeakMs = ms;
        }
      }
    } else {
      validMask[i] = 0;
      evenUv[i] = NaN;
      oddUv[i] = NaN;
      diffUv[i] = NaN;
      absDiffUv[i] = NaN;
    }
  }

  // Trapezoidal integration of |even - odd| inside the ST-T analysis window (uV * ms)
  let windowAreaUvMs = 0;
  for (let i = 0; i < n - 1; i++) {
    if (!validMask[i] || !validMask[i + 1]) continue;
    const t0 = timesMs[i];
    const t1 = timesMs[i + 1];
    if (t1 <= tpl.winStartMs || t0 >= tpl.winEndMs) continue;
    const segStart = Math.max(t0, tpl.winStartMs);
    const segEnd = Math.min(t1, tpl.winEndMs);
    const dt = segEnd - segStart;
    if (dt > 0) {
      windowAreaUvMs += 0.5 * (absDiffUv[i] + absDiffUv[i + 1]) * dt;
    }
  }

  const span = Math.max(60, hi - lo);
  const overlayMinUv = lo - span * 0.14;
  const overlayMaxUv = hi + span * 0.14;

  const noiseUv = Number.isFinite(metrics.noiseUv) ? Math.max(0, metrics.noiseUv as number) : 0;
  const deltaUv = Number.isFinite(metrics.deltaUv) ? Math.max(0, metrics.deltaUv as number) : 0;
  const diffAbsMaxUv = Math.max(12, diffAbsMax, noiseUv * 1.6, deltaUv * 1.2) * 1.18;

  const reportedTAmp =
    typeof metrics.tAmpUv === 'number' && Number.isFinite(metrics.tAmpUv) && Math.abs(metrics.tAmpUv) > 0
      ? metrics.tAmpUv
      : tPeakSigned;
  const absTAmp = Math.abs(reportedTAmp);
  const alternansRatioPct = absTAmp > 20 ? (deltaUv / absTAmp) * 100 : null;
  const netDeltaUv =
    metrics.verdict === 'DETECTED' && deltaUv > noiseUv
      ? Math.sqrt(Math.max(0, deltaUv * deltaUv - noiseUv * noiseUv))
      : 0;

  return {
    hasTemplates: validCount >= 2,
    timesMs,
    evenUv,
    oddUv,
    diffUv,
    absDiffUv,
    validMask,
    validCount,
    winStartMs: tpl.winStartMs,
    winEndMs: tpl.winEndMs,
    startMs: tpl.startMs,
    endMs: tpl.startMs + (n - 1) * tpl.stepMs,
    stepMs: tpl.stepMs,
    nEven: tpl.nEven,
    nOdd: tpl.nOdd,
    overlayMinUv,
    overlayMaxUv,
    diffAbsMaxUv,
    tAmpUv: reportedTAmp,
    tPeakMs,
    alternansRatioPct,
    windowAreaUvMs,
    netDeltaUv,
    topRejectCauses
  };
}

/**
 * Precompute cached 6-minute trend statistics outside the 60 fps canvas loop.
 */
export function summarizeAlternansTrend(
  trend: { d: number; n: number }[] | undefined,
  slots = ALTERNANS_TREND_SLOTS
): AlternansTrendSummary {
  const raw = Array.isArray(trend) ? trend : [];
  const valid: { d: number; n: number }[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (p && Number.isFinite(p.d) && Number.isFinite(p.n) && p.d >= 0 && p.n >= 0) {
      valid.push({ d: p.d, n: p.n });
    }
  }

  const len = valid.length;
  if (len === 0) {
    return {
      points: [],
      topUv: 12,
      peakDeltaUv: 0,
      medianNoiseUv: 0,
      latestDeltaUv: 0,
      latestNoiseUv: 0,
      slots
    };
  }

  let peakDeltaUv = 0;
  let maxAny = 10;
  const noises: number[] = [];
  const points: AlternansTrendPoint[] = new Array(len);

  for (let i = 0; i < len; i++) {
    const p = valid[i];
    if (p.d > peakDeltaUv) peakDeltaUv = p.d;
    if (p.d > maxAny) maxAny = p.d;
    if (p.n > maxAny) maxAny = p.n;
    noises.push(p.n);
    points[i] = {
      d: p.d,
      n: p.n,
      minutesAgo: ((len - 1 - i) * ALTERNANS_TREND_STEP_SEC) / 60
    };
  }

  noises.sort((a, b) => a - b);
  const mid = noises.length >> 1;
  const medianNoiseUv =
    noises.length % 2 === 1 ? noises[mid] : 0.5 * (noises[mid - 1] + noises[mid]);

  return {
    points,
    topUv: maxAny * 1.18,
    peakDeltaUv,
    medianNoiseUv,
    latestDeltaUv: valid[len - 1].d,
    latestNoiseUv: valid[len - 1].n,
    slots
  };
}

/**
 * Detect 1:2 respiratory aliasing risk (respiration rate within +/-15% of HR / 2,
 * i.e. ~0.5 cycles/beat), which can modulate T-wave amplitude in an ABAB pattern.
 */
export function evaluateRespAliasingRisk(
  heartRateBpm: number | undefined,
  respBpm: number | undefined
): AlternansRespAliasing {
  if (
    typeof heartRateBpm !== 'number' ||
    !Number.isFinite(heartRateBpm) ||
    heartRateBpm < 35 ||
    heartRateBpm > 200 ||
    typeof respBpm !== 'number' ||
    !Number.isFinite(respBpm) ||
    respBpm < 3 ||
    respBpm > 60
  ) {
    return {
      atRisk: false,
      respBpm: null,
      halfHrBpm: null,
      cyclesPerBeat: null
    };
  }

  const halfHrBpm = heartRateBpm / 2;
  const relDiff = Math.abs(respBpm - halfHrBpm) / halfHrBpm;
  return {
    atRisk: relDiff <= 0.15,
    respBpm,
    halfHrBpm,
    cyclesPerBeat: respBpm / heartRateBpm
  };
}

/**
 * Deterministic fingerprint for detecting genuine incoming TWA packet progress
 * (used by the freshness watchdog without reacting to unchanged object clones).
 */
export function computeAlternansFingerprint(metrics: TWAMetrics): string {
  const status = metrics.status ?? 'NO_ECG';
  if (status === 'NO_ECG') return 'NO_ECG';
  const validBeats = metrics.validBeats ?? 0;
  const parity = metrics.beatParity ?? 'ODD';
  const prog = Math.round((metrics.progress ?? 0) * 1000);
  const d = Number.isFinite(metrics.deltaUv) ? Math.round((metrics.deltaUv as number) * 10) : -1;
  const n = Number.isFinite(metrics.noiseUv) ? Math.round((metrics.noiseUv as number) * 10) : -1;
  const k = Number.isFinite(metrics.kScore) ? Math.round((metrics.kScore as number) * 10) : -1;
  const mma = Number.isFinite(metrics.mmaUv) ? Math.round((metrics.mmaUv as number) * 10) : -1;
  const rej = Math.round((metrics.rejectRate ?? 0) * 1000);
  const trLen = metrics.trend?.length ?? 0;
  const trLast =
    trLen > 0 && metrics.trend
      ? `${metrics.trend[trLen - 1].d}:${metrics.trend[trLen - 1].n}`
      : '0';
  const tplCounts = metrics.templates
    ? `${metrics.templates.nEven}:${metrics.templates.nOdd}`
    : '0:0';
  return `${status}|${validBeats}|${parity}|${prog}|${d}|${n}|${k}|${mma}|${rej}|${trLen}|${trLast}|${tplCounts}`;
}

/**
 * Read-only load of a persisted Polar H10 resting TWA baseline (never mutates storage).
 */
export function readAlternansBaseline(
  storage: StorageLike | null = resolveDefaultStorage()
): AlternansHardwareBaseline | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ALTERNANS_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Number.isFinite(parsed.deltaUv) ||
      !Number.isFinite(parsed.noiseUv) ||
      !Number.isFinite(parsed.kScore) ||
      !Number.isFinite(parsed.savedAt)
    ) {
      return null;
    }
    return {
      deltaUv: Math.max(0, parsed.deltaUv),
      noiseUv: Math.max(0, parsed.noiseUv),
      kScore: parsed.kScore,
      tAmpUv: Number.isFinite(parsed.tAmpUv) ? parsed.tAmpUv : 0,
      heartRate: Number.isFinite(parsed.heartRate) ? parsed.heartRate : 0,
      validBeats: Number.isFinite(parsed.validBeats) ? parsed.validBeats : 0,
      sampleRateHz: Number.isFinite(parsed.sampleRateHz) ? parsed.sampleRateHz : 130,
      savedAt: parsed.savedAt
    };
  } catch {
    return null;
  }
}

/**
 * Real-hardware-only persistence of resting Polar H10 130 Hz PMD TWA baseline.
 * Strictly refuses any write during simulation, disconnection, BLE HRM RR-only,
 * warmup, SQI gate, or stale telemetry.
 */
export function saveAlternansHardwareBaseline(
  baseline: AlternansHardwareBaseline,
  gate: Pick<
    AlternansGateState,
    'isHardwarePolarPmd' | 'isSimulating' | 'isConnected' | 'phase' | 'sqiGated' | 'isStale'
  >,
  storage: StorageLike | null = resolveDefaultStorage()
): { persisted: boolean; reason: BaselineSaveReason; baseline: AlternansHardwareBaseline | null } {
  if (gate.isSimulating) {
    return { persisted: false, reason: 'SIMULATING', baseline: null };
  }
  if (!gate.isConnected) {
    return { persisted: false, reason: 'DISCONNECTED', baseline: null };
  }
  if (!gate.isHardwarePolarPmd) {
    return { persisted: false, reason: 'NO_PMD_130HZ', baseline: null };
  }
  if (gate.phase !== 'TRACKING') {
    return { persisted: false, reason: 'WARMUP', baseline: null };
  }
  if (gate.sqiGated) {
    return { persisted: false, reason: 'SQI_GATED', baseline: null };
  }
  if (gate.isStale) {
    return { persisted: false, reason: 'STALE', baseline: null };
  }
  if (!storage) {
    return { persisted: false, reason: 'STORAGE_UNAVAILABLE', baseline: null };
  }

  const sanitized: AlternansHardwareBaseline = {
    deltaUv: Math.max(0, Math.round(baseline.deltaUv * 10) / 10),
    noiseUv: Math.max(0, Math.round(baseline.noiseUv * 10) / 10),
    kScore: Math.round(baseline.kScore * 10) / 10,
    tAmpUv: Math.round(baseline.tAmpUv * 10) / 10,
    heartRate: Math.round(baseline.heartRate),
    validBeats: Math.max(0, Math.round(baseline.validBeats)),
    sampleRateHz: Math.max(ALTERNANS_MIN_ECG_HZ, Math.round(baseline.sampleRateHz)),
    savedAt: baseline.savedAt
  };

  try {
    storage.setItem(ALTERNANS_BASELINE_STORAGE_KEY, JSON.stringify(sanitized));
    return { persisted: true, reason: 'OK', baseline: sanitized };
  } catch {
    return { persisted: false, reason: 'STORAGE_UNAVAILABLE', baseline: null };
  }
}

export function clearAlternansBaseline(
  storage: StorageLike | null = resolveDefaultStorage()
): void {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(ALTERNANS_BASELINE_STORAGE_KEY);
    } else {
      storage.setItem(ALTERNANS_BASELINE_STORAGE_KEY, '');
    }
  } catch {
    // Storage unavailable
  }
}

export function computeBaselineDeltaUv(
  currentDeltaUv: number,
  baseline: AlternansHardwareBaseline | null
): number | null {
  if (!baseline || !Number.isFinite(currentDeltaUv) || !Number.isFinite(baseline.deltaUv)) {
    return null;
  }
  return Math.round((currentDeltaUv - baseline.deltaUv) * 10) / 10;
}
