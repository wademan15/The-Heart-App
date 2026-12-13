import type { DiagnosticsMetrics, SanitizerReport } from '../types';
import type { PolarPmdStats } from './polarPmd';

export type DiagnosticsSignalSource = 'OFFLINE' | 'SIMULATOR' | 'POLAR_H10_PMD' | 'BLE_HRM';
export type DiagnosticsProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type DiagnosticsSqiTier = 'OFFLINE' | 'STALE' | 'REJECTED' | 'DEGRADED' | 'CLEAN';
export type DiagnosticsWarmupStage =
  | 'STANDBY'
  | 'ACQUIRING_HRV'
  | 'ACQUIRING_SPECTRAL'
  | 'ACQUIRING_DFA'
  | 'READY';
export type DiagnosticsRangeStatus = 'low' | 'typical' | 'high' | 'none';

export interface SignalSourceInput {
  isSimulating?: boolean;
  isConnected?: boolean;
  pmdStats?: Pick<PolarPmdStats, 'ecgActive' | 'accActive' | 'packetsPerSec' | 'deviceName'> | null;
  bpm?: number;
  rrCount?: number;
}

export interface DiagnosticsSqiInput {
  isOffline: boolean;
  sqi?: number;
  readinessArtifactsPct?: number;
  /** Optional 0..1 artifact fraction prop from App.tsx (e.g. 0.25 = 25%). */
  artifactRateProp?: number;
  epochRejectedProp?: boolean;
  sanitizerReport?: Pick<SanitizerReport, 'epochRejected' | 'validEpochPct' | 'totalRawBeats'>;
  lastUpdateAgeMs?: number;
  staleThresholdMs?: number;
}

export interface DiagnosticsSqiEvaluation {
  tier: DiagnosticsSqiTier;
  sqiPct: number;
  artifactFraction: number;
  artifactPct: number;
  epochRejected: boolean;
  isStale: boolean;
  sqiGateActive: boolean;
  reason: string;
}

export interface WarmupStatusInput {
  isOffline: boolean;
  rrCount: number;
  spectrumBins: number;
  alpha1Ready?: boolean;
  alpha2Ready?: boolean;
}

export interface WarmupStatus {
  stage: DiagnosticsWarmupStage;
  timeDomainReady: boolean;
  spectralReady: boolean;
  nonlinearReady: boolean;
  dfa1Ready: boolean;
  dfa2Ready: boolean;
  overallPct: number;
  beatsToHrv: number;
  beatsToSpectral: number;
  beatsToDfa1: number;
}

export interface SpectrumBinInput {
  f: number;
  p: number;
}

export interface DiagnosticsSpectrumSummary {
  ready: boolean;
  freqs: Float32Array;
  powers: Float32Array;
  binCount: number;
  dfHz: number;
  vlfPower: number;
  lfPower: number;
  mayerPower: number;
  hfPower: number;
  totalPower: number;
  vlfPct: number;
  lfPct: number;
  hfPct: number;
  peakHz: number;
  peakPower: number;
  maxPower: number;
}

export const EMPTY_SPECTRUM_SUMMARY: DiagnosticsSpectrumSummary = {
  ready: false,
  freqs: new Float32Array(0),
  powers: new Float32Array(0),
  binCount: 0,
  dfHz: 0,
  vlfPower: 0,
  lfPower: 0,
  mayerPower: 0,
  hfPower: 0,
  totalPower: 0,
  vlfPct: 0,
  lfPct: 0,
  hfPct: 0,
  peakHz: 0,
  peakPower: 0,
  maxPower: 0
};

export const DIAGNOSTICS_WARMUP_BEATS = {
  TIME_DOMAIN: 10,
  SPECTRAL: 30,
  NONLINEAR: 32,
  DFA1: 64,
  DFA2: 150
} as const;

export const ARTIFACT_GATE_THRESHOLD = 0.2;
export const SQI_DEGRADED_THRESHOLD = 55;
export const SIGNAL_STALE_MS = 8000;

/**
 * Classifies the live telemetry signal origin so simulated streams are never
 * presented as Polar H10 hardware measurements.
 */
export function resolveSignalSource(input: SignalSourceInput): DiagnosticsSignalSource {
  const { isSimulating = false, isConnected, pmdStats, bpm = 0, rrCount = 0 } = input;
  if (isSimulating) return 'SIMULATOR';

  const hasPmdStream = Boolean(
    pmdStats && (pmdStats.ecgActive || pmdStats.accActive || pmdStats.packetsPerSec > 0)
  );
  const hasLiveBeats = bpm > 0 || rrCount > 0;

  if (isConnected === false) return 'OFFLINE';
  if (hasPmdStream) return 'POLAR_H10_PMD';
  if (isConnected === true && (hasLiveBeats || Boolean(pmdStats?.deviceName))) return 'BLE_HRM';
  if (hasLiveBeats) return 'BLE_HRM';
  return 'OFFLINE';
}

/**
 * Strict Pillar 4 real-hardware persistence guard.
 * Returns true ONLY when real hardware is connected and simulator mode is OFF.
 * When `isConnected` is omitted (optional prop before wiring), requires active PMD
 * or named hardware stream so disconnected/standby sessions never persist.
 */
export function canPersistRealHardware(input: SignalSourceInput): boolean {
  const { isSimulating = false, isConnected, pmdStats, bpm = 0, rrCount = 0 } = input;
  if (isSimulating) return false;
  if (isConnected === false) return false;
  const hasPmdEvidence = Boolean(
    pmdStats && (pmdStats.ecgActive || pmdStats.accActive || pmdStats.packetsPerSec > 0 || pmdStats.deviceName)
  );
  if (isConnected === true) {
    return hasPmdEvidence || bpm > 0 || rrCount > 0;
  }
  return hasPmdEvidence && (bpm > 0 || rrCount > 0);
}

/**
 * Resolves transparent provenance ('MEASURED' | 'MODEL' | 'EXPLORATORY') for any
 * diagnostic biomarker. Never returns 'MEASURED' when simulating or offline.
 */
export function resolveMetricProvenance(opts: {
  key: string;
  baseProvenance?: DiagnosticsProvenance;
  source: DiagnosticsSignalSource;
  isSurrogateProxy?: boolean;
  independentChannels?: number;
}): DiagnosticsProvenance {
  const { key, baseProvenance = 'MODEL', source, isSurrogateProxy, independentChannels } = opts;

  if (baseProvenance === 'EXPLORATORY') return 'EXPLORATORY';
  if (source === 'SIMULATOR' || source === 'OFFLINE') return 'MODEL';

  // O-Information / PID is only direct multi-channel measurement when 3 real hardware channels run
  if (key === 'oinfo' || key === 'pidsyn') {
    if (!isSurrogateProxy && (independentChannels ?? 1) >= 3) {
      return 'MEASURED';
    }
    return 'MODEL';
  }

  return baseProvenance;
}

/**
 * Evaluates live signal quality, artifact burden (>20% gate), epoch rejection,
 * and stream freshness.
 */
export function evaluateDiagnosticsSqi(input: DiagnosticsSqiInput): DiagnosticsSqiEvaluation {
  const {
    isOffline,
    sqi,
    readinessArtifactsPct = 0,
    artifactRateProp,
    epochRejectedProp = false,
    sanitizerReport,
    lastUpdateAgeMs = 0,
    staleThresholdMs = SIGNAL_STALE_MS
  } = input;

  if (isOffline) {
    return {
      tier: 'OFFLINE',
      sqiPct: Number.NaN,
      artifactFraction: 0,
      artifactPct: 0,
      epochRejected: false,
      isStale: false,
      sqiGateActive: false,
      reason: 'No active sensor stream'
    };
  }

  const sqiPct = typeof sqi === 'number' && Number.isFinite(sqi) ? Math.max(0, Math.min(100, sqi)) : Number.NaN;

  // Normalize artifact fraction across optional App prop (0..1), sanitizer validEpochPct, and readinessArtifacts (%)
  let propFraction = 0;
  if (typeof artifactRateProp === 'number' && Number.isFinite(artifactRateProp) && artifactRateProp > 0) {
    propFraction = artifactRateProp > 1 ? Math.min(1, artifactRateProp / 100) : artifactRateProp;
  }
  const sanitizerFraction =
    sanitizerReport && sanitizerReport.totalRawBeats > 0 && Number.isFinite(sanitizerReport.validEpochPct)
      ? Math.max(0, Math.min(1, 1 - sanitizerReport.validEpochPct / 100))
      : 0;
  const readinessFraction =
    typeof readinessArtifactsPct === 'number' && Number.isFinite(readinessArtifactsPct) && readinessArtifactsPct > 0
      ? Math.max(0, Math.min(1, readinessArtifactsPct / 100))
      : 0;

  const artifactFraction = Math.max(propFraction, sanitizerFraction, readinessFraction);
  const artifactPct = artifactFraction * 100;

  const epochRejected = Boolean(
    epochRejectedProp ||
      sanitizerReport?.epochRejected ||
      artifactFraction > ARTIFACT_GATE_THRESHOLD
  );
  const isStale = Number.isFinite(lastUpdateAgeMs) && lastUpdateAgeMs > staleThresholdMs;
  const lowSqi = Number.isFinite(sqiPct) && sqiPct < SQI_DEGRADED_THRESHOLD;
  const sqiGateActive = epochRejected || isStale || lowSqi;

  let tier: DiagnosticsSqiTier = 'CLEAN';
  let reason = 'Clean sinus telemetry within artifact threshold';

  if (isStale) {
    tier = 'STALE';
    reason = `Telemetry feed stalled (${Math.round(lastUpdateAgeMs / 1000)} s since last packet)`;
  } else if (epochRejected) {
    tier = 'REJECTED';
    reason =
      artifactFraction > ARTIFACT_GATE_THRESHOLD
        ? `Artifact burden ${artifactPct.toFixed(1)}% exceeds 20% epoch gate`
        : '5-minute sinus epoch rejected (<80% valid NN beats)';
  } else if (lowSqi) {
    tier = 'DEGRADED';
    reason = `Signal Quality Index degraded (${Math.round(sqiPct)}%)`;
  }

  return {
    tier,
    sqiPct,
    artifactFraction,
    artifactPct,
    epochRejected,
    isStale,
    sqiGateActive,
    reason
  };
}

/**
 * Evaluates explicit warmup gates across HRV time-domain, Welch spectral,
 * nonlinear entropy, and DFA horizons so Diagnostics never presents misleading zeros.
 */
export function evaluateWarmupStatus(input: WarmupStatusInput): WarmupStatus {
  const { isOffline, rrCount, spectrumBins, alpha1Ready, alpha2Ready } = input;
  const beats = Math.max(0, Math.floor(Number.isFinite(rrCount) ? rrCount : 0));

  if (isOffline) {
    return {
      stage: 'STANDBY',
      timeDomainReady: false,
      spectralReady: false,
      nonlinearReady: false,
      dfa1Ready: false,
      dfa2Ready: false,
      overallPct: 0,
      beatsToHrv: DIAGNOSTICS_WARMUP_BEATS.TIME_DOMAIN,
      beatsToSpectral: DIAGNOSTICS_WARMUP_BEATS.SPECTRAL,
      beatsToDfa1: DIAGNOSTICS_WARMUP_BEATS.DFA1
    };
  }

  const timeDomainReady = beats >= DIAGNOSTICS_WARMUP_BEATS.TIME_DOMAIN;
  const spectralReady = beats >= DIAGNOSTICS_WARMUP_BEATS.SPECTRAL && spectrumBins >= 4;
  const nonlinearReady = beats >= DIAGNOSTICS_WARMUP_BEATS.NONLINEAR;
  const dfa1Ready = alpha1Ready === true || (alpha1Ready === undefined && beats >= DIAGNOSTICS_WARMUP_BEATS.DFA1);
  const dfa2Ready = alpha2Ready === true || (alpha2Ready === undefined && beats >= DIAGNOSTICS_WARMUP_BEATS.DFA2);

  const overallPct = Math.min(100, Math.round((beats / DIAGNOSTICS_WARMUP_BEATS.DFA1) * 100));

  let stage: DiagnosticsWarmupStage = 'READY';
  if (!timeDomainReady) stage = 'ACQUIRING_HRV';
  else if (!spectralReady) stage = 'ACQUIRING_SPECTRAL';
  else if (!dfa1Ready) stage = 'ACQUIRING_DFA';

  return {
    stage,
    timeDomainReady,
    spectralReady,
    nonlinearReady,
    dfa1Ready,
    dfa2Ready,
    overallPct,
    beatsToHrv: Math.max(0, DIAGNOSTICS_WARMUP_BEATS.TIME_DOMAIN - beats),
    beatsToSpectral: Math.max(0, DIAGNOSTICS_WARMUP_BEATS.SPECTRAL - beats),
    beatsToDfa1: Math.max(0, DIAGNOSTICS_WARMUP_BEATS.DFA1 - beats)
  };
}

/**
 * Pure per-packet spectral cache builder (runs outside the 60 fps canvas loop).
 * Sanitizes input spectrum bins over [0, 0.45 Hz], integrates VLF/LF/Mayer/HF
 * power via trapezoidal quadrature, and locates the dominant 0.04-0.40 Hz peak.
 */
export function analyzeDiagnosticsSpectrum(
  spectrum: readonly SpectrumBinInput[],
  maxFreqHz = 0.45
): DiagnosticsSpectrumSummary {
  if (!Array.isArray(spectrum) || spectrum.length < 2) {
    return EMPTY_SPECTRUM_SUMMARY;
  }

  const valid: SpectrumBinInput[] = [];
  for (let i = 0; i < spectrum.length; i++) {
    const pt = spectrum[i];
    if (!pt) continue;
    const f = pt.f;
    const p = pt.p;
    if (Number.isFinite(f) && Number.isFinite(p) && f >= 0 && f <= maxFreqHz) {
      valid.push({ f, p: Math.max(0, p) });
    }
  }

  if (valid.length < 2) {
    return EMPTY_SPECTRUM_SUMMARY;
  }

  // Ensure strictly ascending frequency order
  let needsSort = false;
  for (let i = 1; i < valid.length; i++) {
    if (valid[i].f < valid[i - 1].f) {
      needsSort = true;
      break;
    }
  }
  if (needsSort) valid.sort((a, b) => a.f - b.f);

  const n = valid.length;
  const freqs = new Float32Array(n);
  const powers = new Float32Array(n);

  let maxPower = 0;
  let peakHz = 0;
  let peakPower = 0;

  for (let i = 0; i < n; i++) {
    const f = valid[i].f;
    const p = valid[i].p;
    freqs[i] = f;
    powers[i] = p;
    if (p > maxPower) maxPower = p;
    if (f >= 0.04 && f <= 0.4 && p > peakPower) {
      peakPower = p;
      peakHz = f;
    }
  }

  // Exact trapezoidal band integration over segment intersections
  const integrateBand = (lo: number, hi: number): number => {
    let area = 0;
    for (let i = 0; i < n - 1; i++) {
      const f0 = freqs[i];
      const f1 = freqs[i + 1];
      if (f1 <= lo || f0 >= hi || f1 <= f0) continue;
      const a = Math.max(f0, lo);
      const b = Math.min(f1, hi);
      if (b <= a) continue;
      const span = f1 - f0;
      const p0 = powers[i];
      const p1 = powers[i + 1];
      const pa = p0 + ((a - f0) / span) * (p1 - p0);
      const pb = p0 + ((b - f0) / span) * (p1 - p0);
      area += 0.5 * (pa + pb) * (b - a);
    }
    return area;
  };

  const vlfPower = integrateBand(0.003, 0.04);
  const lfPower = integrateBand(0.04, 0.15);
  const mayerPower = integrateBand(0.08, 0.12);
  const hfPower = integrateBand(0.15, 0.4);
  const totalPower = vlfPower + lfPower + hfPower;

  const invTotal = totalPower > 1e-9 ? 100 / totalPower : 0;
  const dfHz = n > 1 ? Math.max(0, freqs[1] - freqs[0]) : 0;

  return {
    ready: maxPower > 0 || totalPower > 0,
    freqs,
    powers,
    binCount: n,
    dfHz,
    vlfPower,
    lfPower,
    mayerPower,
    hfPower,
    totalPower,
    vlfPct: vlfPower * invTotal,
    lfPct: lfPower * invTotal,
    hfPct: hfPower * invTotal,
    peakHz,
    peakPower,
    maxPower
  };
}

/**
 * Classifies a formatted metric value against reference ranges while strictly
 * preventing warmup or inactive-stream rows from generating false out-of-range flags.
 */
export function classifyMetricRow(opts: {
  key: string;
  val: string;
  isWarmup?: boolean;
  zeroMeansNoSource: ReadonlySet<string>;
  referenceRanges: Readonly<Record<string, { low: number; high: number }>>;
}): {
  num: number;
  noSource: boolean;
  isWarmup: boolean;
  status: DiagnosticsRangeStatus;
  range?: { low: number; high: number };
} {
  const { key, val, isWarmup = false, zeroMeansNoSource, referenceRanges } = opts;
  const range = referenceRanges[key];

  if (isWarmup) {
    return { num: Number.NaN, noSource: false, isWarmup: true, status: 'none', range };
  }

  const nums = (val.match(/-?\d+(\.\d+)?/g) || []).map(Number);
  const num = nums.length > 0 ? nums[0] : Number.NaN;
  const noSource =
    nums.length === 0 || (zeroMeansNoSource.has(key) && nums.every((n) => n === 0));

  let status: DiagnosticsRangeStatus = 'none';
  if (range && !noSource && Number.isFinite(num)) {
    status = num < range.low ? 'low' : num > range.high ? 'high' : 'typical';
  }

  return { num, noSource, isWarmup: false, status, range };
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === 'number') return Number.isFinite(value) ? `"${value}"` : '""';
  let s = String(value);
  if (s === 'NaN' || s === 'Infinity' || s === '-Infinity') {
    s = '';
  } else if (
    /^[=+\-@\t\r]/.test(s) &&
    !/^(--|[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?(\s*[a-zA-Z%/\u00b5\u00b0]+)?)$/.test(s.trim())
  ) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export interface ExportCsvRow {
  category: string;
  section: string;
  label: string;
  val: string;
  unit?: string;
  provenance: DiagnosticsProvenance;
  status: DiagnosticsRangeStatus;
  desc: string;
}

/**
 * Serializes the biomarker matrix to RFC-4180 CSV with explicit source provenance
 * and SQI audit header lines so simulated/corrupted epochs are never misread.
 */
export function buildDiagnosticsCsv(opts: {
  timestamp: string;
  sourceMode: DiagnosticsSignalSource;
  isSimulating: boolean;
  simPreset?: string;
  sqiTier: DiagnosticsSqiTier;
  epochRejected: boolean;
  rows: readonly ExportCsvRow[];
}): string {
  const { timestamp, sourceMode, isSimulating, simPreset, sqiTier, epochRejected, rows } = opts;
  const sourceLabel = isSimulating
    ? `ODE_SIMULATOR:${simPreset || 'RESONANCE_FLOW'}`
    : sourceMode;

  const lines: string[] = [
    `# HeArt Diagnostics Snapshot | source=${sourceLabel} | sqiTier=${sqiTier} | epochRejected=${epochRejected}`,
    ['timestamp', 'source', 'category', 'section', 'metric', 'value', 'unit', 'provenance', 'range_status', 'description']
      .map(escapeCsvCell)
      .join(',')
  ];

  for (const r of rows) {
    lines.push(
      [
        timestamp,
        sourceLabel,
        r.category,
        r.section,
        r.label,
        r.val,
        r.unit || '',
        r.provenance,
        r.status,
        r.desc
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}

export interface DiagnosticsRecordedSample {
  t: string;
  bpm: number;
  source: DiagnosticsSignalSource;
  sqiValid: boolean;
  values: Record<string, string>;
}

/**
 * Serializes a time-series Diagnostics session recording to CSV with Dong Offline ICI
 * and per-sample provenance + SQI validity columns.
 */
export function buildSessionRecordingCsv(opts: {
  keys: readonly string[];
  samples: readonly DiagnosticsRecordedSample[];
  iciComment?: string;
}): string {
  const { keys, samples, iciComment } = opts;
  const lines: string[] = [];
  if (iciComment) lines.push(iciComment);
  lines.push(['timestamp', 'source', 'sqi_valid', 'bpm', ...keys].map(escapeCsvCell).join(','));
  for (const s of samples) {
    lines.push(
      [
        s.t,
        s.source,
        s.sqiValid ? 'VALID' : 'GATED',
        Number.isFinite(s.bpm) ? String(Math.round(s.bpm)) : '',
        ...keys.map((k) => s.values[k] ?? '')
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

/**
 * Helper to check if a DiagnosticsMetrics payload has any live non-zero stream values.
 */
export function hasLiveDiagnosticsStream(
  metrics: Pick<DiagnosticsMetrics, 'signalQualityIndex' | 'rmssd'> | undefined,
  bpm: number,
  rrCount: number
): boolean {
  if (bpm > 0 || rrCount > 0) return true;
  return Boolean(metrics && metrics.rmssd > 0 && Number.isFinite(metrics.signalQualityIndex) && metrics.signalQualityIndex > 0);
}
