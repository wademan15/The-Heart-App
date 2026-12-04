/**
 * Pure DSP, Provenance, SQI Gating, and Stream Health Analytics for the Hardware Telemetry Module.
 *
 * Kept strictly DOM-free and React-free so every calculation is deterministic,
 * cached outside 60 fps canvas loops, and directly unit-testable under Node.
 */

import type { PolarPmdStats } from './polarPmd';
import type { ContactStatus, TelemetryHealthSnapshot } from './telemetryHealth';
import type { SanitizerReport, SimPreset, TelemetryMetrics } from '../types';

export type TelemetrySourceKind =
  | 'POLAR_PMD'
  | 'BLE_HRM'
  | 'OPTICAL_PPG'
  | 'SIMULATOR'
  | 'STANDBY';

export type TelemetryProvenanceTag = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export type TelemetrySqiGrade =
  | 'STANDBY'
  | 'WARMING_UP'
  | 'STALE'
  | 'EXCELLENT'
  | 'GOOD'
  | 'CAUTION'
  | 'CRITICAL';

export type ClockLinkGrade =
  | 'LOCKED_LOW_JITTER'
  | 'ELEVATED_JITTER'
  | 'CLIPPING_WARNING'
  | 'UNSYNCED'
  | 'UNAVAILABLE';

export const TELEMETRY_HISTORY_LEN = 60;
export const TELEMETRY_WARMUP_BEATS = 5;
export const TELEMETRY_RR_GAP_MS = 2000;
export const TELEMETRY_STALE_PACKET_MS = 6000;
export const TELEMETRY_STALE_RR_MS = 8000;
export const TELEMETRY_ARTIFACT_GATE_RATE = 0.20;
export const TELEMETRY_SQI_DROP_ENTER = 50;
export const TELEMETRY_SQI_DROP_RECOVER = 60;
export const TELEMETRY_CHECK_SECONDS = 30;
export const TELEMETRY_CHECK_MIN_SAMPLES = 20;

export interface TelemetryHistorySample {
  /** Wall-clock timestamp (ms) when this 1 Hz slot was recorded. */
  t: number;
  /** Signal Quality Index (0..100), or null when standby / warming up / no active stream. */
  sqi: number | null;
  /** Total BLE packets/sec (PMD + HRM) on real BLE hardware, or null when simulated/offline. */
  pps: number | null;
  /** True when the 1 Hz slot had SQI gating active (epochRejected or artifacts > 20% or poor contact). */
  gated: boolean;
  /** Source kind active during this sample so real vs simulated data is never blended. */
  source: TelemetrySourceKind;
}

export interface TelemetryHistorySummary {
  activeSamples: number;
  meanSqi: number | null;
  minSqi: number | null;
  goodSharePct: number | null;
  gatedSeconds: number;
  dropoutSeconds: number;
  meanPps: number | null;
  peakPps: number | null;
}

export interface AcquisitionProvenance {
  sourceKind: TelemetrySourceKind;
  hasStream: boolean;
  /** Strictly true ONLY for live BLE hardware (never true when isSimulating is true). */
  isRealHardware: boolean;
  /** Provenance for primary sensor metrics: MEASURED only on live BLE hardware, MODEL on simulator/optical. */
  metricProvenance: TelemetryProvenanceTag | undefined;
  /** Measured live battery % (0..100) from real hardware GATT, else null. */
  batteryPctMeasured: number | null;
  /** Measured live ECG sample rate (Hz) counted from PMD frames, else null. */
  ecgHzMeasured: number | null;
  /** Measured live ACC sample rate (Hz) counted from PMD frames, else null. */
  accHzMeasured: number | null;
  /** Nominal simulator ECG rate when simulating, else null. */
  ecgHzNominalSim: number | null;
  /** Nominal simulator ACC rate when simulating, else null. */
  accHzNominalSim: number | null;
  /** Measured BLE transport notifications/sec (PMD + HRM) on real BLE only, else null. */
  transportPpsMeasured: number | null;
  /** True when Polar H10 PMD raw streams (ECG or ACC) are actively delivering frames. */
  isPmdActive: boolean;
  deviceName: string;
}

export interface TelemetrySqiEvaluation {
  hasStream: boolean;
  isWarmingUp: boolean;
  warmupBeats: number;
  warmupTargetBeats: number;
  warmupPct: number;
  isStale: boolean;
  staleMs: number;
  sqi: number | null;
  /** Normalized 0..1 artifact rate combining optional artifactRate, artifactPct, and sanitizerReport. */
  effectiveArtifactRate: number;
  effectiveArtifactPct: number;
  epochRejected: boolean;
  contactPoor: boolean;
  /** True when corrupted epoch, >20% artifacts, or poor BLE skin contact should gate records/streaks. */
  signalGated: boolean;
  gateReason: 'EPOCH_REJECTED' | 'HIGH_ARTIFACTS' | 'POOR_CONTACT' | null;
  grade: TelemetrySqiGrade;
  accentHex: string;
}

export interface SignalCheckSample {
  sqi: number;
  artifactPct: number;
  contact: ContactStatus;
  gated?: boolean;
}

export interface SignalCheckResult {
  pass: boolean;
  meanSqi: number;
  minSqi: number;
  maxArtifact: number;
  gaps: number;
  contactPoorPct: number;
  gatedPct: number;
  sampleCount: number;
  reasons: string[];
  aborted?: boolean;
}

export interface HardwareCheckRecord {
  timestamp: number;
  deviceName: string;
  meanSqi: number;
  maxArtifact: number;
  gaps: number;
  contactPoorPct: number;
  ecgHz: number | null;
  accHz: number | null;
}

export interface ClockLinkHealth {
  grade: ClockLinkGrade;
  hwClockLocked: boolean;
  bleLatencyMs: number | null;
  bleJitterMs: number | null;
  accRangeG: number | null;
  accClippedSamples: number;
  firmware: string | null;
  pmdStatus: PolarPmdStats['pmdStatus'] | 'unavailable';
  pmdMessage: string | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/**
 * Resolve true acquisition source and strict real-vs-simulated provenance.
 * Simulation ALWAYS takes precedence over stale hardware flags so synthetic
 * ODE output can never be labeled as live Polar H10 MEASURED telemetry.
 */
export function resolveAcquisitionProvenance(input: {
  isConnected: boolean;
  isSimulating: boolean;
  isOpticalGateActive: boolean;
  metrics?: TelemetryMetrics | null;
  pmdStats?: PolarPmdStats | null;
  health?: Pick<TelemetryHealthSnapshot, 'hrmPacketsPerSec'> | null;
}): AcquisitionProvenance {
  const { isConnected, isSimulating, isOpticalGateActive, metrics, pmdStats, health } = input;

  if (isSimulating) {
    const simEcg =
      typeof metrics?.ecgSampleRate === 'number' && Number.isFinite(metrics.ecgSampleRate) && metrics.ecgSampleRate > 0
        ? Math.round(metrics.ecgSampleRate)
        : 130;
    const simAcc =
      typeof metrics?.accSampleRate === 'number' && Number.isFinite(metrics.accSampleRate) && metrics.accSampleRate > 0
        ? Math.round(metrics.accSampleRate)
        : 130;
    return {
      sourceKind: 'SIMULATOR',
      hasStream: true,
      isRealHardware: false,
      metricProvenance: 'MODEL',
      batteryPctMeasured: null,
      ecgHzMeasured: null,
      accHzMeasured: null,
      ecgHzNominalSim: simEcg,
      accHzNominalSim: simAcc,
      transportPpsMeasured: null,
      isPmdActive: false,
      deviceName: 'ODE Physiological Simulator'
    };
  }

  if (isConnected) {
    const ecgActive = Boolean(pmdStats?.ecgActive);
    const accActive = Boolean(pmdStats?.accActive);
    const isPmdActive = ecgActive || accActive;

    const pmdBatt = pmdStats?.batteryLevel;
    const metricsBatt = metrics?.batteryLevel;
    const batteryPctMeasured =
      typeof pmdBatt === 'number' && Number.isFinite(pmdBatt) && pmdBatt >= 0 && pmdBatt <= 100
        ? Math.round(pmdBatt)
        : typeof metricsBatt === 'number' && Number.isFinite(metricsBatt) && metricsBatt > 0 && metricsBatt <= 100
        ? Math.round(metricsBatt)
        : null;

    const ecgHzMeasured =
      ecgActive && typeof pmdStats?.ecgSampleRate === 'number' && Number.isFinite(pmdStats.ecgSampleRate) && pmdStats.ecgSampleRate > 0
        ? Math.round(pmdStats.ecgSampleRate)
        : null;

    const accHzMeasured =
      accActive && typeof pmdStats?.accSampleRate === 'number' && Number.isFinite(pmdStats.accSampleRate) && pmdStats.accSampleRate > 0
        ? Math.round(pmdStats.accSampleRate)
        : null;

    const pmdPps =
      typeof pmdStats?.packetsPerSec === 'number' && Number.isFinite(pmdStats.packetsPerSec) && pmdStats.packetsPerSec >= 0
        ? pmdStats.packetsPerSec
        : 0;
    const hrmPps =
      typeof health?.hrmPacketsPerSec === 'number' && Number.isFinite(health.hrmPacketsPerSec) && health.hrmPacketsPerSec >= 0
        ? health.hrmPacketsPerSec
        : 0;

    return {
      sourceKind: isPmdActive ? 'POLAR_PMD' : 'BLE_HRM',
      hasStream: true,
      isRealHardware: true,
      metricProvenance: 'MEASURED',
      batteryPctMeasured,
      ecgHzMeasured,
      accHzMeasured,
      ecgHzNominalSim: null,
      accHzNominalSim: null,
      transportPpsMeasured: Math.round(pmdPps + hrmPps),
      isPmdActive,
      deviceName: pmdStats?.deviceName?.trim() || metrics?.deviceName?.trim() || (isPmdActive ? 'Polar H10' : 'BLE HRM Strap')
    };
  }

  if (isOpticalGateActive) {
    return {
      sourceKind: 'OPTICAL_PPG',
      hasStream: true,
      isRealHardware: false,
      metricProvenance: 'MODEL',
      batteryPctMeasured: null,
      ecgHzMeasured: null,
      accHzMeasured: null,
      ecgHzNominalSim: null,
      accHzNominalSim: null,
      transportPpsMeasured: null,
      isPmdActive: false,
      deviceName: 'Optical Camera PPG'
    };
  }

  return {
    sourceKind: 'STANDBY',
    hasStream: false,
    isRealHardware: false,
    metricProvenance: undefined,
    batteryPctMeasured: null,
    ecgHzMeasured: null,
    accHzMeasured: null,
    ecgHzNominalSim: null,
    accHzNominalSim: null,
    transportPpsMeasured: null,
    isPmdActive: false,
    deviceName: 'No Sensor Connected'
  };
}

/**
 * Reconcile normalized artifactRate (0..1), legacy artifactPct (0..100), and sanitizerReport validEpochPct.
 * Returns normalized fraction in [0, 1].
 */
export function computeEffectiveArtifactRate(input: {
  artifactRate?: number;
  artifactPct?: number;
  sanitizerReport?: SanitizerReport | null;
}): number {
  const fromRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate) && input.artifactRate >= 0
      ? clamp(input.artifactRate, 0, 1)
      : 0;
  const fromPct =
    typeof input.artifactPct === 'number' && Number.isFinite(input.artifactPct) && input.artifactPct >= 0
      ? clamp(input.artifactPct / 100, 0, 1)
      : 0;
  const fromSanitizer =
    input.sanitizerReport &&
    input.sanitizerReport.totalRawBeats >= TELEMETRY_WARMUP_BEATS &&
    Number.isFinite(input.sanitizerReport.validEpochPct)
      ? clamp(1 - input.sanitizerReport.validEpochPct / 100, 0, 1)
      : 0;
  return Math.max(fromRate, fromPct, fromSanitizer);
}

/**
 * Evaluate live Telemetry SQI with explicit warmup, staleness, and SQI protection gating.
 * Prevents displaying misleading 0% or 100% quality before initial beats arrive.
 */
export function evaluateTelemetrySqi(input: {
  provenance: AcquisitionProvenance;
  rawSqi?: number;
  artifactRate?: number;
  artifactPct?: number;
  epochRejected?: boolean;
  sanitizerReport?: SanitizerReport | null;
  rrCount: number;
  bpm: number;
  health?: TelemetryHealthSnapshot | null;
  nowMs?: number;
  lastBeatAdvanceAtMs?: number;
}): TelemetrySqiEvaluation {
  const {
    provenance,
    rawSqi,
    artifactRate,
    artifactPct,
    epochRejected,
    sanitizerReport,
    rrCount,
    bpm,
    health,
    nowMs = Date.now(),
    lastBeatAdvanceAtMs = 0
  } = input;

  if (!provenance.hasStream) {
    return {
      hasStream: false,
      isWarmingUp: false,
      warmupBeats: 0,
      warmupTargetBeats: TELEMETRY_WARMUP_BEATS,
      warmupPct: 0,
      isStale: false,
      staleMs: 0,
      sqi: null,
      effectiveArtifactRate: 0,
      effectiveArtifactPct: 0,
      epochRejected: false,
      contactPoor: false,
      signalGated: false,
      gateReason: null,
      grade: 'STANDBY',
      accentHex: '#64748b'
    };
  }

  const beatsObserved = provenance.isRealHardware
    ? Math.max(rrCount, health?.beatsLast60s ?? 0)
    : rrCount;

  const effectiveEpochRejected = Boolean(epochRejected || sanitizerReport?.epochRejected);
  const effectiveArtifactRate = computeEffectiveArtifactRate({
    artifactRate,
    artifactPct,
    sanitizerReport
  });
  const effectiveArtifactPct = effectiveArtifactRate * 100;
  const contactPoor = provenance.isRealHardware && health?.contact === 'poor';

  // Detect staleness on active stream
  let staleMs = 0;
  let isStale = false;
  if (provenance.isRealHardware && health) {
    if (health.lastRrAt > 0) {
      staleMs = Math.max(0, nowMs - health.lastRrAt);
      isStale = staleMs > TELEMETRY_STALE_RR_MS;
    } else if (health.lastPacketAt > 0) {
      staleMs = Math.max(0, nowMs - health.lastPacketAt);
      isStale = staleMs > TELEMETRY_STALE_PACKET_MS;
    }
  } else if (lastBeatAdvanceAtMs > 0 && beatsObserved >= TELEMETRY_WARMUP_BEATS) {
    staleMs = Math.max(0, nowMs - lastBeatAdvanceAtMs);
    isStale = staleMs > TELEMETRY_STALE_RR_MS;
  }

  // Initial warmup: wait until enough beats arrive (or engine emits non-zero SQI with active BPM)
  const sqiNumeric = typeof rawSqi === 'number' && Number.isFinite(rawSqi) ? clamp(Math.round(rawSqi), 0, 100) : null;
  const isWarmingUp =
    !contactPoor &&
    (beatsObserved < TELEMETRY_WARMUP_BEATS || (sqiNumeric === 0 && bpm <= 0 && !effectiveEpochRejected));

  if (isWarmingUp) {
    return {
      hasStream: true,
      isWarmingUp: true,
      warmupBeats: Math.min(beatsObserved, TELEMETRY_WARMUP_BEATS),
      warmupTargetBeats: TELEMETRY_WARMUP_BEATS,
      warmupPct: clamp((beatsObserved / TELEMETRY_WARMUP_BEATS) * 100, 0, 100),
      isStale: false,
      staleMs: 0,
      sqi: null,
      effectiveArtifactRate,
      effectiveArtifactPct,
      epochRejected: effectiveEpochRejected,
      contactPoor: false,
      signalGated: false,
      gateReason: null,
      grade: 'WARMING_UP',
      accentHex: '#38bdf8'
    };
  }

  // Reconcile engine SQI with sanitizer/artifact rate so SQI never overstates corrupted epochs
  const artifactCappedSqi = Math.round(clamp((1 - effectiveArtifactRate) * 100, 0, 100));
  const sqi =
    sqiNumeric !== null
      ? effectiveArtifactRate > 0
        ? Math.min(sqiNumeric, artifactCappedSqi)
        : sqiNumeric
      : artifactCappedSqi;

  const gateReason: TelemetrySqiEvaluation['gateReason'] = contactPoor
    ? 'POOR_CONTACT'
    : effectiveEpochRejected
    ? 'EPOCH_REJECTED'
    : effectiveArtifactRate > TELEMETRY_ARTIFACT_GATE_RATE
    ? 'HIGH_ARTIFACTS'
    : null;
  const signalGated = gateReason !== null;

  let grade: TelemetrySqiGrade;
  let accentHex: string;
  if (isStale) {
    grade = 'STALE';
    accentHex = '#f59e0b';
  } else if (contactPoor || sqi < 50) {
    grade = 'CRITICAL';
    accentHex = '#f43f5e';
  } else if (signalGated || sqi < 80) {
    grade = 'CAUTION';
    accentHex = '#f59e0b';
  } else if (sqi >= 92) {
    grade = 'EXCELLENT';
    accentHex = '#10b981';
  } else {
    grade = 'GOOD';
    accentHex = '#10b981';
  }

  return {
    hasStream: true,
    isWarmingUp: false,
    warmupBeats: TELEMETRY_WARMUP_BEATS,
    warmupTargetBeats: TELEMETRY_WARMUP_BEATS,
    warmupPct: 100,
    isStale,
    staleMs,
    sqi,
    effectiveArtifactRate,
    effectiveArtifactPct,
    epochRejected: effectiveEpochRejected,
    contactPoor,
    signalGated,
    gateReason,
    grade,
    accentHex
  };
}

/**
 * Strict Real-Hardware-Only Persistence Gate.
 * Any localStorage hardware certification or telemetry baseline MUST pass this guard.
 */
export function canPersistHardwareTelemetry(input: {
  isConnected: boolean;
  isSimulating: boolean;
  signalGated: boolean;
  isStale?: boolean;
  isWarmingUp?: boolean;
}): boolean {
  return (
    input.isConnected === true &&
    input.isSimulating === false &&
    input.signalGated === false &&
    input.isStale !== true &&
    input.isWarmingUp !== true
  );
}

/**
 * Pure 30-second HRV-Grade Hardware Signal Check evaluator.
 */
export function evaluateSignalCheck(input: {
  samples: readonly SignalCheckSample[];
  gaps: number;
  isConnected: boolean;
  isSimulating: boolean;
}): SignalCheckResult {
  const { samples, gaps, isConnected, isSimulating } = input;

  if (isSimulating) {
    return {
      pass: false,
      meanSqi: 0,
      minSqi: 0,
      maxArtifact: 0,
      gaps,
      contactPoorPct: 100,
      gatedPct: 100,
      sampleCount: 0,
      reasons: ['Simulator mode cannot pass hardware Signal Check'],
      aborted: true
    };
  }

  if (!isConnected) {
    return {
      pass: false,
      meanSqi: 0,
      minSqi: 0,
      maxArtifact: 0,
      gaps,
      contactPoorPct: 100,
      gatedPct: 100,
      sampleCount: 0,
      reasons: ['BLE sensor disconnected -- signal check aborted'],
      aborted: true
    };
  }

  if (samples.length < TELEMETRY_CHECK_MIN_SAMPLES) {
    return {
      pass: false,
      meanSqi: 0,
      minSqi: 0,
      maxArtifact: 0,
      gaps,
      contactPoorPct: 0,
      gatedPct: 0,
      sampleCount: samples.length,
      reasons: [`insufficient live samples (${samples.length}/${TELEMETRY_CHECK_MIN_SAMPLES} required)`],
      aborted: true
    };
  }

  let sqiSum = 0;
  let minSqi = 100;
  let maxArtifact = 0;
  let poorCount = 0;
  let gatedCount = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const sqiVal = clamp(s.sqi, 0, 100);
    const artVal = clamp(s.artifactPct, 0, 100);
    sqiSum += sqiVal;
    if (sqiVal < minSqi) minSqi = sqiVal;
    if (artVal > maxArtifact) maxArtifact = artVal;
    if (s.contact === 'poor') poorCount++;
    if (s.gated) gatedCount++;
  }

  const n = samples.length;
  const meanSqi = sqiSum / n;
  const contactPoorPct = (poorCount / n) * 100;
  const gatedPct = (gatedCount / n) * 100;

  const reasons: string[] = [];
  if (meanSqi < 80) {
    reasons.push(`average signal quality ${Math.round(meanSqi)}% (needs 80%+)`);
  }
  if (maxArtifact > 5) {
    reasons.push(`artifacts peaked at ${maxArtifact.toFixed(1)}% (needs 5% or less)`);
  }
  if (gaps > 0) {
    reasons.push(`${gaps} beat gap${gaps > 1 ? 's' : ''} over 2 s`);
  }
  if (contactPoorPct > 10) {
    reasons.push(`poor skin contact ${Math.round(contactPoorPct)}% of the time`);
  }
  if (gatedPct > 10) {
    reasons.push(`SQI protection gate active ${Math.round(gatedPct)}% of the check`);
  }

  return {
    pass: reasons.length === 0,
    meanSqi,
    minSqi,
    maxArtifact,
    gaps,
    contactPoorPct,
    gatedPct,
    sampleCount: n,
    reasons
  };
}

/**
 * Summarize the 60-second rolling stream health ring buffer (cached outside 60 fps canvas loop).
 */
export function summarizeStreamHistory(
  history: readonly TelemetryHistorySample[]
): TelemetryHistorySummary {
  let activeSamples = 0;
  let sqiSum = 0;
  let minSqi = Infinity;
  let goodCount = 0;
  let gatedSeconds = 0;
  let dropoutSeconds = 0;
  let ppsSamples = 0;
  let ppsSum = 0;
  let peakPps = 0;

  for (let i = 0; i < history.length; i++) {
    const s = history[i];
    if (s.sqi !== null && Number.isFinite(s.sqi)) {
      activeSamples++;
      sqiSum += s.sqi;
      if (s.sqi < minSqi) minSqi = s.sqi;
      if (s.sqi >= 80 && !s.gated) goodCount++;
      if (s.gated) gatedSeconds++;
    }
    if (s.pps !== null && Number.isFinite(s.pps)) {
      ppsSamples++;
      ppsSum += s.pps;
      if (s.pps > peakPps) peakPps = s.pps;
      if (s.pps === 0) dropoutSeconds++;
    }
  }

  return {
    activeSamples,
    meanSqi: activeSamples > 0 ? sqiSum / activeSamples : null,
    minSqi: activeSamples > 0 ? minSqi : null,
    goodSharePct: activeSamples > 0 ? (goodCount / activeSamples) * 100 : null,
    gatedSeconds,
    dropoutSeconds,
    meanPps: ppsSamples > 0 ? ppsSum / ppsSamples : null,
    peakPps: ppsSamples > 0 ? peakPps : null
  };
}

/**
 * Grade Polar H10 PMD onboard crystal synchronization, BLE latency/jitter, and ACC clipping.
 */
export function computeClockLinkHealth(
  pmdStats: PolarPmdStats | null | undefined,
  isRealHardware: boolean
): ClockLinkHealth {
  if (!isRealHardware || !pmdStats || (!pmdStats.ecgActive && !pmdStats.accActive)) {
    return {
      grade: 'UNAVAILABLE',
      hwClockLocked: false,
      bleLatencyMs: null,
      bleJitterMs: null,
      accRangeG: null,
      accClippedSamples: 0,
      firmware: isRealHardware && pmdStats?.firmware ? pmdStats.firmware : null,
      pmdStatus: isRealHardware ? pmdStats?.pmdStatus ?? 'unavailable' : 'unavailable',
      pmdMessage: isRealHardware && pmdStats?.pmdMessage ? pmdStats.pmdMessage : null
    };
  }

  const hwClockLocked = Boolean(pmdStats.hwClockLocked);
  const bleLatencyMs =
    typeof pmdStats.bleLatencyMs === 'number' && Number.isFinite(pmdStats.bleLatencyMs)
      ? Math.max(0, pmdStats.bleLatencyMs)
      : null;
  const bleJitterMs =
    typeof pmdStats.bleJitterMs === 'number' && Number.isFinite(pmdStats.bleJitterMs)
      ? Math.max(0, pmdStats.bleJitterMs)
      : null;
  const accRangeG =
    typeof pmdStats.accRangeG === 'number' && Number.isFinite(pmdStats.accRangeG) && pmdStats.accRangeG > 0
      ? pmdStats.accRangeG
      : null;
  const accClippedSamples =
    typeof pmdStats.accClippedSamples === 'number' && Number.isFinite(pmdStats.accClippedSamples)
      ? Math.max(0, Math.round(pmdStats.accClippedSamples))
      : 0;

  let grade: ClockLinkGrade;
  if (accClippedSamples > 0) {
    grade = 'CLIPPING_WARNING';
  } else if (!hwClockLocked) {
    grade = 'UNSYNCED';
  } else if ((bleJitterMs ?? 0) > 25 || (bleLatencyMs ?? 0) > 80) {
    grade = 'ELEVATED_JITTER';
  } else {
    grade = 'LOCKED_LOW_JITTER';
  }

  return {
    grade,
    hwClockLocked,
    bleLatencyMs,
    bleJitterMs,
    accRangeG,
    accClippedSamples,
    firmware: pmdStats.firmware ?? null,
    pmdStatus: pmdStats.pmdStatus ?? 'ok',
    pmdMessage: pmdStats.pmdMessage ?? null
  };
}

/**
 * Pure SQI drop hysteresis state transition (enters alert below 50%, clears at or above 60%).
 */
export function updateSqiDropHysteresis(
  wasLow: boolean,
  sqi: number | null,
  hasActiveSignal: boolean
): { nextLow: boolean; triggeredDrop: boolean; recovered: boolean } {
  if (!hasActiveSignal || sqi === null || !Number.isFinite(sqi)) {
    return { nextLow: false, triggeredDrop: false, recovered: false };
  }
  if (!wasLow && sqi < TELEMETRY_SQI_DROP_ENTER) {
    return { nextLow: true, triggeredDrop: true, recovered: false };
  }
  if (wasLow && sqi >= TELEMETRY_SQI_DROP_RECOVER) {
    return { nextLow: false, triggeredDrop: false, recovered: true };
  }
  return { nextLow: wasLow, triggeredDrop: false, recovered: false };
}

/**
 * Pure R-R gap detector (> 2000 ms on live BLE hardware only).
 */
export function detectRrGapTransition(
  wasGapOpen: boolean,
  isRealHardware: boolean,
  lastRrAtMs: number,
  nowMs: number,
  gapThresholdMs = TELEMETRY_RR_GAP_MS
): { nextGapOpen: boolean; triggeredGap: boolean } {
  if (!isRealHardware || lastRrAtMs <= 0) {
    return { nextGapOpen: false, triggeredGap: false };
  }
  const gap = nowMs - lastRrAtMs;
  if (gap > gapThresholdMs && !wasGapOpen) {
    return { nextGapOpen: true, triggeredGap: true };
  }
  if (gap <= gapThresholdMs && wasGapOpen) {
    return { nextGapOpen: false, triggeredGap: false };
  }
  return { nextGapOpen: wasGapOpen, triggeredGap: false };
}

/**
 * Build a transparent JSON telemetry snapshot that unambiguously encodes real vs simulated provenance.
 */
export function buildTelemetryExportPayload(input: {
  timestampIso: string;
  provenance: AcquisitionProvenance;
  simPreset?: SimPreset;
  sqiEval: TelemetrySqiEvaluation;
  clockHealth: ClockLinkHealth;
  summary: TelemetryHistorySummary;
  bpm: number;
  rrCount: number;
  contact: ContactStatus;
  health: TelemetryHealthSnapshot;
  sanitizerReport?: SanitizerReport | null;
  lastSetupCheck: SignalCheckResult | null;
  lastVerifiedHardwareCheck: HardwareCheckRecord | null;
  events: readonly { t: number; kind: string; text: string }[];
}): Record<string, unknown> {
  const {
    timestampIso,
    provenance,
    simPreset,
    sqiEval,
    clockHealth,
    summary,
    bpm,
    rrCount,
    contact,
    health,
    sanitizerReport,
    lastSetupCheck,
    lastVerifiedHardwareCheck,
    events
  } = input;

  return {
    timestamp: timestampIso,
    provenance: {
      sourceKind: provenance.sourceKind,
      isRealHardware: provenance.isRealHardware,
      metricProvenance: provenance.metricProvenance ?? 'NONE',
      deviceName: provenance.deviceName,
      simPreset: provenance.sourceKind === 'SIMULATOR' ? simPreset ?? null : null
    },
    stream: {
      bpm: Number.isFinite(bpm) ? Math.round(bpm) : 0,
      sqiPct: sqiEval.sqi,
      grade: sqiEval.grade,
      isWarmingUp: sqiEval.isWarmingUp,
      isStale: sqiEval.isStale,
      artifactPct: Number(sqiEval.effectiveArtifactPct.toFixed(2)),
      epochRejected: sqiEval.epochRejected,
      signalGated: sqiEval.signalGated,
      contact: provenance.isRealHardware ? contact : 'unknown',
      batteryPct: provenance.batteryPctMeasured,
      ecgHz: provenance.ecgHzMeasured ?? provenance.ecgHzNominalSim ?? 0,
      ecgHzMeasured: provenance.ecgHzMeasured !== null,
      accHz: provenance.accHzMeasured ?? provenance.accHzNominalSim ?? 0,
      accHzMeasured: provenance.accHzMeasured !== null,
      transportPktPerSec: provenance.transportPpsMeasured,
      beatsLast60s: provenance.isRealHardware ? health.beatsLast60s : null,
      rejectedRrLast60s: provenance.isRealHardware ? health.rejectedLast60s : null,
      rrWindow: rrCount
    },
    clockLink: clockHealth,
    history60s: summary,
    sanitizer: sanitizerReport ?? null,
    lastSetupCheck,
    lastVerifiedHardwareCheck,
    events: events.map(e => ({
      time: new Date(e.t).toISOString(),
      kind: e.kind,
      text: e.text
    }))
  };
}
