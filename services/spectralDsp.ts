/**
 * Pure, dependency-free DSP, SQI, layout, colormap, provenance, and persistence
 * helpers for the Spectral Coherence instrument (`components/modules/SpectralCoherenceModule.tsx`).
 */
import type {
  IciPrecisionMetrics,
  SanitizerReport,
  SensorSource
} from '../types';
import type { AnalysisWindow, SpectralSummary } from './spectralWelch';

export const SPECTRAL_SEGMENT_SEC = 64;

export type SpectralProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export type CoherenceTier =
  | 'WARMING_UP'
  | 'NOISY'
  | 'SCATTERED'
  | 'SETTLING'
  | 'SMOOTH'
  | 'DEEP_LOCK';

export interface SpectralSqiInput {
  epochRejected?: boolean;
  artifactRate?: number;
  sanitizerReport?: SanitizerReport;
  localArtifactPct?: number;
}

export interface SpectralSqiStatus {
  signalNoisy: boolean;
  /** Fraction in [0, 1]. */
  effectiveArtifactRate: number;
  /** Moderate correction warning (> 5% and <= 20%). */
  moderateNoise: boolean;
  reason: 'CLEAN' | 'MODERATE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACTS';
}

export interface SpectralSnapshotData {
  freqs: number[];
  psd: number[];
  summary: SpectralSummary;
  dataSec: number;
  segments: number;
  artifacts: number;
  artifactPct: number;
  vlfValid: boolean;
  vlfDataSec: number;
  windowSec: AnalysisWindow;
  takenAt: number;
}

export interface SpectralPersonalRecords {
  bestCoherenceRatio: number;
  bestPeakSharePct: number;
  longestLockSec: number;
  totalLockedSec: number;
  updatedAt: number;
}

export const SPECTRAL_RECORDS_KEY = 'heart.spectral.records.v1';

export const EMPTY_SPECTRAL_RECORDS: SpectralPersonalRecords = {
  bestCoherenceRatio: 0,
  bestPeakSharePct: 0,
  longestLockSec: 0,
  totalLockedSec: 0,
  updatedAt: 0
};

/** Round up to a clean 1-2-5 step so Y-axis scale ticks stay readable and stable. */
export function niceCeil(v: number): number {
  if (!Number.isFinite(v) || !(v > 0)) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / e;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e;
}

/** Compute the target 1-2-5 Y ceiling for a frequency domain across live and optional ghost PSDs. */
export function computeDomainYMax(
  freqs: ArrayLike<number>,
  psd: ArrayLike<number>,
  domain: [number, number],
  ghostPsd?: ArrayLike<number> | null
): number {
  const n = Math.min(freqs.length, psd.length);
  if (n === 0) return 1;
  const [f0, f1] = domain;
  let maxVal = 0;
  for (let i = 0; i < n; i++) {
    const f = freqs[i];
    if (f < f0 || f > f1) continue;
    const p = psd[i];
    if (Number.isFinite(p) && p > maxVal) maxVal = p;
  }
  if (ghostPsd) {
    const gn = Math.min(freqs.length, ghostPsd.length);
    for (let i = 0; i < gn; i++) {
      const f = freqs[i];
      if (f < f0 || f > f1) continue;
      const p = ghostPsd[i];
      if (Number.isFinite(p) && p > maxVal) maxVal = p;
    }
  }
  return niceCeil(Math.max(1, maxVal * 1.08));
}

/**
 * Compute live beat sampling frequency fs_beat = 1000 / meanRR (Hz) from recent NN/RR intervals.
 * Clamped to physiologically plausible [0.5, 3.5] Hz (30-210 BPM).
 */
export function computeLiveBeatSamplingRateHz(
  cleanNn: ArrayLike<number> | undefined,
  rawRr: ArrayLike<number> | undefined,
  fallbackMeanRr?: number
): number {
  const src = cleanNn && cleanNn.length >= 8 ? cleanNn : rawRr;
  if (src && src.length >= 8) {
    const len = Math.min(src.length, 96);
    let sum = 0;
    let count = 0;
    for (let i = src.length - len; i < src.length; i++) {
      const v = src[i];
      if (Number.isFinite(v) && v >= 300 && v <= 2000) {
        sum += v;
        count++;
      }
    }
    if (count > 0) {
      const fs = 1000 / Math.max(300, sum / count);
      return Math.max(0.5, Math.min(3.5, fs));
    }
  }
  if (
    typeof fallbackMeanRr === 'number' &&
    Number.isFinite(fallbackMeanRr) &&
    fallbackMeanRr >= 300 &&
    fallbackMeanRr <= 2000
  ) {
    return Math.max(0.5, Math.min(3.5, 1000 / fallbackMeanRr));
  }
  return 1.1;
}

/**
 * Unified Signal Quality Index (SQI) gate.
 * Pauses narrowband lock streaks, PRs, and waterfall row ingestion whenever
 * epochRejected is flagged or artifact fraction exceeds 20%.
 */
export function evaluateSpectralSqi(input: SpectralSqiInput): SpectralSqiStatus {
  const propRate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? Math.max(0, Math.min(1, input.artifactRate))
      : 0;
  const sanitizerRate =
    input.sanitizerReport && Number.isFinite(input.sanitizerReport.validEpochPct)
      ? Math.max(0, Math.min(1, 1 - input.sanitizerReport.validEpochPct / 100))
      : 0;
  const localRate =
    typeof input.localArtifactPct === 'number' && Number.isFinite(input.localArtifactPct)
      ? Math.max(0, Math.min(1, input.localArtifactPct / 100))
      : 0;

  const effectiveArtifactRate = Math.max(propRate, sanitizerRate, localRate);
  const rejected = Boolean(input.epochRejected || input.sanitizerReport?.epochRejected);
  const highArtifacts = effectiveArtifactRate > 0.2;
  const signalNoisy = rejected || highArtifacts;
  const moderateNoise = !signalNoisy && effectiveArtifactRate > 0.05;

  const reason: SpectralSqiStatus['reason'] = rejected
    ? 'EPOCH_REJECTED'
    : highArtifacts
      ? 'HIGH_ARTIFACTS'
      : moderateNoise
        ? 'MODERATE'
        : 'CLEAN';

  return {
    signalNoisy,
    effectiveArtifactRate,
    moderateNoise,
    reason
  };
}

/**
 * Resolve hardware vs. simulation provenance so simulated data is NEVER labeled
 * as live Polar H10 `MEASURED`.
 */
export function resolveSpectralProvenance(opts: {
  isConnected?: boolean;
  isSimulating?: boolean;
  telemetrySource?: SensorSource;
  ecgSource?: string;
}): {
  isSimulating: boolean;
  isConnected: boolean;
  isLiveHardware: boolean;
  directMetricProvenance: 'MEASURED' | 'MODEL';
} {
  const inferredSim =
    opts.telemetrySource === 'SIMULATOR' ||
    Boolean(opts.ecgSource && /sim/i.test(opts.ecgSource));
  const inferredConn =
    opts.telemetrySource === 'POLAR_H10_PMD' || opts.telemetrySource === 'BLE_HRM';

  const isSimulating = opts.isSimulating !== undefined ? Boolean(opts.isSimulating) : inferredSim;
  const isConnected = opts.isConnected !== undefined ? Boolean(opts.isConnected) : inferredConn;
  const isLiveHardware = isConnected && !isSimulating;

  return {
    isSimulating,
    isConnected,
    isLiveHardware,
    directMetricProvenance: isLiveHardware ? 'MEASURED' : 'MODEL'
  };
}

/**
 * Hardware-only persistence gate. Never permits localStorage PR persistence while
 * simulating, disconnected, noisy, stale, or warming up.
 */
export function canPersistSpectralRecords(opts: {
  isConnected: boolean;
  isSimulating: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  ready: boolean;
}): boolean {
  return opts.isConnected && !opts.isSimulating && !opts.signalNoisy && !opts.isStale && opts.ready;
}

/** Classify coherence ratio into clean state tier + normalized 0..1 audio/halo intensity. */
export function classifyCoherenceState(
  summary: SpectralSummary | null,
  signalNoisy: boolean
): {
  tier: CoherenceTier;
  locked: boolean;
  normalized: number;
  intuitiveWord: string;
  empiricalWord: string;
  frontierWord: string;
} {
  if (signalNoisy) {
    return {
      tier: 'NOISY',
      locked: false,
      normalized: 0,
      intuitiveWord: 'Noisy signal',
      empiricalWord: 'SQI Gated',
      frontierWord: 'SQI Gated'
    };
  }
  if (!summary) {
    return {
      tier: 'WARMING_UP',
      locked: false,
      normalized: 0,
      intuitiveWord: 'Warming up',
      empiricalWord: 'Buffering',
      frontierWord: 'Buffering'
    };
  }
  const r = Number.isFinite(summary.coherenceRatio) ? Math.max(0, summary.coherenceRatio) : 0;
  // Smooth saturating map: ratio 0 -> 0, ratio 1 -> 0.5, ratio 3 -> 0.75, ratio 6 -> 0.86
  const normalized = Math.max(0, Math.min(1, r / (1 + r)));

  if (r >= 3) {
    return {
      tier: 'DEEP_LOCK',
      locked: true,
      normalized,
      intuitiveWord: 'Very smooth',
      empiricalWord: 'Deep Lock',
      frontierWord: 'Harmonic Lock'
    };
  }
  if (r >= 1) {
    return {
      tier: 'SMOOTH',
      locked: true,
      normalized,
      intuitiveWord: 'Smooth',
      empiricalWord: 'Narrowband Lock',
      frontierWord: 'Coherent Mode'
    };
  }
  if (r >= 0.5) {
    return {
      tier: 'SETTLING',
      locked: false,
      normalized,
      intuitiveWord: 'Settling',
      empiricalWord: 'Converging',
      frontierWord: 'Converging'
    };
  }
  return {
    tier: 'SCATTERED',
    locked: false,
    normalized,
    intuitiveWord: 'Scattered',
    empiricalWord: 'Broadband',
    frontierWord: 'Dispersed'
  };
}

/**
 * Choose a clean frequency tick step (Hz) so X-axis labels never crowd or collide
 * even on narrow mobile cards.
 */
export function computeAdaptiveTickStep(
  domainSpanHz: number,
  plotWidthPx: number,
  minLabelSpacingPx = 44
): number {
  const span = Math.max(1e-4, domainSpanHz);
  const maxTicks = Math.max(2, Math.floor(Math.max(40, plotWidthPx) / Math.max(20, minLabelSpacingPx)));
  const candidates = [0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.2];
  for (const step of candidates) {
    if (span / step <= maxTicks) return step;
  }
  return 0.2;
}

/**
 * Vertically de-conflict canvas overlay labels (e.g. LF vs. HF end-of-ridge callouts)
 * while respecting top/bottom canvas bounds.
 */
export function deconflictLabelPositions<T extends { y: number }>(
  items: T[],
  minGapPx: number,
  minY: number,
  maxY: number
): (T & { resolvedY: number })[] {
  if (items.length === 0) return [];
  const indexed = items.map((item, origIdx) => ({
    item,
    origIdx,
    y: Math.max(minY, Math.min(maxY, item.y))
  }));
  indexed.sort((a, b) => a.y - b.y);

  // Forward push pass
  for (let i = 1; i < indexed.length; i++) {
    if (indexed[i].y - indexed[i - 1].y < minGapPx) {
      indexed[i].y = indexed[i - 1].y + minGapPx;
    }
  }
  // Backward clamp pass if bottom overflowed
  const last = indexed[indexed.length - 1];
  if (last.y > maxY) {
    last.y = maxY;
    for (let i = indexed.length - 2; i >= 0; i--) {
      if (indexed[i + 1].y - indexed[i].y < minGapPx) {
        indexed[i].y = Math.max(minY, indexed[i + 1].y - minGapPx);
      }
    }
  }

  const out: (T & { resolvedY: number })[] = new Array(items.length);
  for (const entry of indexed) {
    out[entry.origIdx] = { ...entry.item, resolvedY: entry.y };
  }
  return out;
}

/** Perceptual colormaps for Dark and Light mode time-frequency & waterfall canvases. */
const DARK_STOPS: [number, [number, number, number]][] = [
  [0.0, [2, 6, 23]],
  [0.32, [12, 74, 110]],
  [0.64, [34, 211, 238]],
  [0.85, [250, 204, 21]],
  [1.0, [254, 243, 199]]
];

const LIGHT_STOPS: [number, [number, number, number]][] = [
  [0.0, [241, 245, 249]],
  [0.30, [186, 230, 253]],
  [0.60, [14, 165, 233]],
  [0.82, [217, 119, 6]],
  [1.0, [159, 18, 57]]
];

export function sampleSpectralColormapRgb(
  t: number,
  isDarkMode: boolean
): [number, number, number] {
  const stops = isDarkMode ? DARK_STOPS : LIGHT_STOPS;
  const v = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  for (let i = 1; i < stops.length; i++) {
    const [p1, c1] = stops[i];
    const [p0, c0] = stops[i - 1];
    if (v <= p1) {
      const k = p1 > p0 ? (v - p0) / (p1 - p0) : 0;
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * k),
        Math.round(c0[1] + (c1[1] - c0[1]) * k),
        Math.round(c0[2] + (c1[2] - c0[2]) * k)
      ];
    }
  }
  const tail = stops[stops.length - 1][1];
  return [tail[0], tail[1], tail[2]];
}

/** Precomputed 256-entry RGBA LUT for fast offscreen ImageData heatmap rendering. */
export function buildColormapLut(isDarkMode: boolean): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = sampleSpectralColormapRgb(i / 255, isDarkMode);
    const o = i * 4;
    lut[o] = r;
    lut[o + 1] = g;
    lut[o + 2] = b;
    lut[o + 3] = 255;
  }
  return lut;
}

/** Compute log10 normalization bounds for the spectral waterfall across a domain. */
export function computeWaterfallLogRange(
  freqs: ArrayLike<number>,
  rows: ArrayLike<ArrayLike<number>>,
  domain: [number, number]
): { lo: number; hi: number; maxPower: number } {
  const [f0, f1] = domain;
  let maxPower = 0;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const len = Math.min(freqs.length, row.length);
    for (let i = 0; i < len; i++) {
      const f = freqs[i];
      if (f < f0 || f > f1) continue;
      const p = row[i];
      if (Number.isFinite(p) && p > maxPower) maxPower = p;
    }
  }
  const hi = Math.log10(Math.max(1e-6, maxPower));
  const lo = Math.log10(Math.max(1e-9, maxPower * 1e-3));
  return { lo, hi: hi > lo ? hi : lo + 1, maxPower };
}

/** Build a signature for an RR interval array to detect genuine new beat arrivals. */
export function rrBufferSignature(rrIntervals: ArrayLike<number> | undefined): string {
  if (!rrIntervals || rrIntervals.length === 0) return 'empty';
  const n = rrIntervals.length;
  const last = rrIntervals[n - 1];
  const prev = n >= 2 ? rrIntervals[n - 2] : 0;
  const first = rrIntervals[0];
  return `${n}:${Math.round(first * 10)}:${Math.round(prev * 10)}:${Math.round(last * 10)}`;
}

/** Load hardware personal records safely from localStorage. */
export function loadSpectralRecords(storage?: Pick<Storage, 'getItem'>): SpectralPersonalRecords {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return { ...EMPTY_SPECTRAL_RECORDS };
    const raw = store.getItem(SPECTRAL_RECORDS_KEY);
    if (!raw) return { ...EMPTY_SPECTRAL_RECORDS };
    const p = JSON.parse(raw);
    return {
      bestCoherenceRatio: Number.isFinite(p?.bestCoherenceRatio) ? Math.max(0, p.bestCoherenceRatio) : 0,
      bestPeakSharePct: Number.isFinite(p?.bestPeakSharePct) ? Math.max(0, Math.min(100, p.bestPeakSharePct)) : 0,
      longestLockSec: Number.isFinite(p?.longestLockSec) ? Math.max(0, p.longestLockSec) : 0,
      totalLockedSec: Number.isFinite(p?.totalLockedSec) ? Math.max(0, p.totalLockedSec) : 0,
      updatedAt: Number.isFinite(p?.updatedAt) ? p.updatedAt : 0
    };
  } catch {
    return { ...EMPTY_SPECTRAL_RECORDS };
  }
}

/** Save hardware personal records safely to localStorage. */
export function saveSpectralRecords(
  records: SpectralPersonalRecords,
  storage?: Pick<Storage, 'setItem'>
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return false;
    store.setItem(SPECTRAL_RECORDS_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

/** Pure helper to advance records by one clean locked/unlocked interval (only persists when allowed). */
export function mergeSpectralRecords(
  prev: SpectralPersonalRecords,
  sample: {
    coherenceRatio: number;
    peakSharePct: number;
    currentLockStreakSec: number;
    deltaLockedSec: number;
    nowMs: number;
  }
): { next: SpectralPersonalRecords; changed: boolean; isNewBestRatio: boolean; isNewBestStreak: boolean } {
  const ratio = Number.isFinite(sample.coherenceRatio) ? Math.max(0, Math.min(99, sample.coherenceRatio)) : 0;
  const share = Number.isFinite(sample.peakSharePct) ? Math.max(0, Math.min(100, sample.peakSharePct)) : 0;
  const streak = Math.max(0, Math.floor(sample.currentLockStreakSec));
  const deltaLocked = Math.max(0, Math.floor(sample.deltaLockedSec));

  const isNewBestRatio = ratio > prev.bestCoherenceRatio && ratio >= 0.5;
  const isNewBestStreak = streak > prev.longestLockSec && streak >= 10;
  const isNewBestShare = share > prev.bestPeakSharePct && share >= 15;
  const changed = isNewBestRatio || isNewBestStreak || isNewBestShare || deltaLocked > 0;

  if (!changed) {
    return { next: prev, changed: false, isNewBestRatio: false, isNewBestStreak: false };
  }

  return {
    next: {
      bestCoherenceRatio: isNewBestRatio ? ratio : prev.bestCoherenceRatio,
      bestPeakSharePct: isNewBestShare ? share : prev.bestPeakSharePct,
      longestLockSec: isNewBestStreak ? streak : prev.longestLockSec,
      totalLockedSec: prev.totalLockedSec + deltaLocked,
      updatedAt: sample.nowMs
    },
    changed: true,
    isNewBestRatio,
    isNewBestStreak
  };
}

/** Build the Spectral Coherence CSV export string with Welch + optional Offline ICI + provenance metadata. */
export function buildSpectralCsv(
  snapshot: SpectralSnapshotData,
  opts: {
    ghostPsd?: number[] | null;
    offlineIci?: IciPrecisionMetrics | null;
    provenance: 'MEASURED' | 'MODEL';
    sqiGated: boolean;
    segmentSec?: number;
  }
): string {
  const s = snapshot.summary;
  const n = (v: number | null, d: number) => (v === null || !Number.isFinite(v) ? '' : v.toFixed(d));
  const ghostValid = Boolean(opts.ghostPsd && opts.ghostPsd.length === snapshot.freqs.length);

  const segSec = opts.segmentSec ?? SPECTRAL_SEGMENT_SEC;
  const takenIso =
    Number.isFinite(snapshot.takenAt) &&
    snapshot.takenAt >= -8.64e15 &&
    snapshot.takenAt <= 8.64e15
      ? new Date(snapshot.takenAt).toISOString()
      : '';
  const lines = [
    `# Spectral Coherence export ${takenIso}`,
    `# provenance=${opts.provenance},sqi_gated=${opts.sqiGated},window_s=${snapshot.windowSec},data_s=${snapshot.dataSec.toFixed(0)},segments=${snapshot.segments},segment_s=${segSec},overlap=50%+,window_fn=hann,resample_hz=4,artifacts_corrected=${snapshot.artifacts},artifact_pct=${snapshot.artifactPct.toFixed(1)}`,
    `# vlf_ms2=${n(s.vlf, 2)},lf_ms2=${s.lf.toFixed(2)},hf_ms2=${s.hf.toFixed(2)},total_ms2=${s.total.toFixed(2)},lf_hf=${n(s.lfHf, 3)},lf_nu=${s.lfNu.toFixed(1)},hf_nu=${s.hfNu.toFixed(1)}`,
    `# peak_hz=${n(s.peakFreq, 4)},peak_power_ms2=${s.peakPower.toFixed(2)},coherence_ratio=${s.coherenceRatio.toFixed(3)},peak_share=${s.peakShare.toFixed(3)},fwhm_hz=${n(s.peakFwhm, 4)}`,
    opts.offlineIci?.ready
      ? `# offline_ici_lf_hz=${opts.offlineIci.lfFreqHz.toFixed(4)},offline_ici_hf_hz=${opts.offlineIci.hfFreqHz.toFixed(4)},ici_lag_window_samp=${opts.offlineIci.adaptiveLagWindow},ici_tfpf_engaged=${opts.offlineIci.tfpfApplied},snr_db=${opts.offlineIci.snrDb.toFixed(2)}`
      : '# offline_ici=insufficient_beats',
    ghostValid ? 'freq_hz,psd_ms2_per_hz,ghost_psd_ms2_per_hz' : 'freq_hz,psd_ms2_per_hz'
  ];

  for (let i = 0; i < snapshot.freqs.length; i++) {
    const f = snapshot.freqs[i];
    const p = snapshot.psd[i];
    if (ghostValid && opts.ghostPsd) {
      lines.push(`${f.toFixed(5)},${p.toFixed(4)},${opts.ghostPsd[i].toFixed(4)}`);
    } else {
      lines.push(`${f.toFixed(5)},${p.toFixed(4)}`);
    }
  }
  return lines.join('\n');
}
