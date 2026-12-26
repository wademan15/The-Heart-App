/**
 * Pure DSP, provenance, SQI gating, 60 fps playhead, and electromechanical
 * coupling math for the 4-Channel Bioinformation Reference Carrier module.
 *
 * Zero DOM / React dependencies; safe to run in Node unit tests and browser frames.
 */

export type ChannelId = 'ecg' | 'scg' | 'torsion' | 'ppg';

export type ChannelProvenance =
  | 'MEASURED'
  | 'SIMULATED'
  | 'SCHEMATIC'
  | 'MODEL'
  | 'WARMING_UP'
  | 'UNAVAILABLE';

export type SourceMode = 'HARDWARE' | 'SIMULATOR' | 'DISCONNECTED' | 'STREAM';

export interface BeatRecord {
  /** Wall-clock performance.now() when beat arrived on main thread (ms). */
  at: number;
  /** Source-clock R-peak timestamp (ms). */
  srcT: number;
  /** Inter-beat interval (ms), or null if gap/first beat. */
  rr: number | null;
  /** Measured SCG pre-ejection period (R -> aortic valve opening, ms). */
  pep: number | null;
  /** Left ventricular ejection time (ms), present when SCG PEP is live. */
  lvet: number | null;
  /** Optical pulse arrival time (R -> PPG foot, ms). */
  pat: number | null;
  /** Beat-level pulse transit time (PAT - PEP, ms) when both PEP & PAT exist on the same beat. */
  ptt: number | null;
  /** Raw QT duration (ms). */
  qt: number | null;
  /** QRS duration (ms). */
  qrs: number | null;
  /** Forward-modeled LV apical twist (deg). */
  twist: number;
}

export interface ChannelState {
  id: ChannelId;
  quality: number;
  prov: ChannelProvenance;
  rateHz: number;
  hasLiveWaveform: boolean;
  detail: string;
}

export interface ChannelEvalInput {
  sourceMode: SourceMode;
  beatsLive: boolean;
  beatCount: number;
  hasRawEcg: boolean;
  ecgFresh: boolean;
  carrierStatus: 'BUFFERING' | 'ACTIVE' | 'ECTOPIC_IGNORED';
  carrierIntegrity: number;
  hasLiveAcc: boolean;
  accFresh: boolean;
  scgBuffer: ArrayLike<number>;
  valveCrispness: number;
  scgRateHz: number;
  ppgCameraState: 'OFF' | 'SEARCHING' | 'COVER_LENS' | 'MEASURING' | 'COOLDOWN';
  ppgFresh: boolean;
  ppgBufferLen: number;
  ppgSignalQuality: number;
  scalarCancellationIndex: number;
  apicalTwistDeg: number;
  enabled: Record<ChannelId, boolean>;
}

export interface ChannelSummary {
  channels: Record<ChannelId, ChannelState>;
  activeIds: ChannelId[];
  sensorActiveIds: ChannelId[];
  liveCount: number;
  sensorLiveCount: number;
  compositeQuality: number | null;
  heuristicIndexDb: number | null;
  warmingUp: boolean;
  kpiProvenance: 'MEASURED' | 'MODEL';
}

export interface SqiGateResult {
  signalNoisy: boolean;
  beatArtifact: boolean;
  artifactPct: number;
  reason: 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACTS' | 'ECTOPIC';
}

export interface StatSummary {
  m: number;
  s: number;
  n: number;
}

export interface TimingStats {
  pep: StatSummary | null;
  pat: StatSummary | null;
  ptt: StatSummary | null;
  qt: StatSummary | null;
  qrs: StatSummary | null;
  rr: StatSummary | null;
  torsion: StatSummary | null;
}

export type MatrixCell =
  | { kind: 'diag' }
  | { kind: 'off' }
  | { kind: 'warming'; have: number; need: number }
  | { kind: 'na' }
  | {
      kind: 'val';
      lagMs: number;
      jitterMs: number;
      stability: number;
      model: boolean;
      n: number;
    };

export interface WeakestLink {
  id: ChannelId;
  quality: number;
  prov: ChannelProvenance;
}

export interface CarrierBaselineSnapshot {
  capturedAt: number;
  pepMs: number | null;
  patMs: number | null;
  pttMs: number | null;
  compositeQuality: number | null;
  couplingStability: number | null;
  beatCount: number;
}

export interface TimelineMarkInput {
  key: string;
  label: string;
  intuitive: string;
  frontier: string;
  ms: number;
  spread: number;
  color: string;
  isModel?: boolean;
}

export interface TimelineMarkLayout extends TimelineMarkInput {
  pctPos: number;
  bandLeftPct: number;
  bandWidthPct: number;
  row: 'top' | 'bottom';
  /** 0 is the label row next to the line, 1 the row beyond it. */
  lane: 0 | 1;
  align: 'left' | 'center' | 'right';
}

export interface PlayheadState {
  displayT: number;
  lastSrcT: number;
  lastArrivalPerf: number;
  primed: boolean;
}

export interface LinkedBreathPacerInfo {
  running: boolean;
  phaseLabel: string;
  volume01: number;
  rateBpm: number | null;
  isExhale: boolean;
}

export const SCOPE_WINDOW_MS = 6000;
export const MAX_BEATS = 32;
export const MIN_BEATS_FOR_STATS = 4;
export const SQI_ARTIFACT_THRESHOLD = 0.2;
export const ECG_STALE_MS = 3500;
export const SCG_STALE_MS = 4000;
export const PPG_STALE_MS = 3000;
export const BEAT_STALE_MS = 4000;
export const PLAYHEAD_LAG_MS = 120;

export const CHANNEL_ORDER: ChannelId[] = ['ecg', 'scg', 'torsion', 'ppg'];

export const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export const finiteNum = (v: number | null | undefined, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

export const mean = (xs: ArrayLike<number>): number => {
  const n = xs.length;
  if (n === 0) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += xs[i];
  return s / n;
};

export const sampleSd = (xs: ArrayLike<number>): number => {
  const n = xs.length;
  if (n < 2) return 0;
  const m = mean(xs);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const d = xs[i] - m;
    acc += d * d;
  }
  return Math.sqrt(acc / (n - 1));
};

/**
 * Normalizes KinematicAnalyzer valveCrispness (0..1 spectral ratio in signalProcessing.ts)
 * into a 0..100 integer percentage while remaining safe if a caller passes 0..100.
 */
export function normalizeValveCrispness(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const pct = raw <= 1.05 ? raw * 100 : raw;
  return clamp(Math.round(pct), 0, 100);
}

/** Returns true when an array contains finite non-constant samples (rejects dead zero-filled buffers). */
export function hasDynamicVariance(buf: ArrayLike<number>, minSpan = 1e-5): boolean {
  const n = buf.length;
  if (n < 4) return false;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = buf[i];
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return Number.isFinite(lo) && Number.isFinite(hi) && hi - lo > minSpan;
}

/** Resolves honest stream source provenance from optional App.tsx flags. */
export function resolveSourceMode(
  isConnected?: boolean,
  isSimulating?: boolean,
  hasHwTimestamp?: boolean
): SourceMode {
  if (isSimulating === true) return 'SIMULATOR';
  if (isConnected === true) return 'HARDWARE';
  if (isConnected === false) return 'DISCONNECTED';
  if (hasHwTimestamp === true) return 'HARDWARE';
  return 'STREAM';
}

/**
 * Strict SQI protection gate honoring epochRejected and artifactRate > 0.20,
 * plus per-beat ectopic rejection from CarrierWaveAnalyzer.
 */
export function evaluateSqiGate(opts: {
  epochRejected?: boolean;
  artifactRate?: number;
  carrierStatus?: 'BUFFERING' | 'ACTIVE' | 'ECTOPIC_IGNORED';
}): SqiGateResult {
  const rawRate = finiteNum(opts.artifactRate, 0);
  const clampedRate = clamp(rawRate, 0, 1);
  const epochBad = Boolean(opts.epochRejected);
  const highArtifacts = clampedRate > SQI_ARTIFACT_THRESHOLD;
  const beatArtifact = opts.carrierStatus === 'ECTOPIC_IGNORED';
  const signalNoisy = epochBad || highArtifacts;

  let reason: SqiGateResult['reason'] = 'NONE';
  if (epochBad) reason = 'EPOCH_REJECTED';
  else if (highArtifacts) reason = 'HIGH_ARTIFACTS';
  else if (beatArtifact) reason = 'ECTOPIC';

  return {
    signalNoisy,
    beatArtifact,
    artifactPct: Math.round(clampedRate * 100),
    reason
  };
}

/**
 * Authoritative real-hardware persistence gate (Pillar 4).
 * Never persists while simulating, disconnected, unverified, noisy, or warming up.
 */
export function canPersistHardwareBaseline(
  isConnected: boolean | undefined,
  isSimulating: boolean | undefined,
  signalNoisy: boolean,
  beatCount: number
): boolean {
  return (
    isConnected === true &&
    isSimulating !== true &&
    !signalNoisy &&
    beatCount >= MIN_BEATS_FOR_STATS
  );
}

/**
 * Computes honest per-channel provenance, normalized quality scores,
 * composite sensor quality (excluding forward models), and warmup flags.
 */
export function evaluateChannelStates(input: ChannelEvalInput): ChannelSummary {
  const { sourceMode, beatsLive, beatCount } = input;
  const disconnected = sourceMode === 'DISCONNECTED';
  const liveSensorProv: ChannelProvenance =
    sourceMode === 'SIMULATOR' ? 'SIMULATED' : 'MEASURED';

  // 1. ECG channel
  let ecg: ChannelState;
  if (disconnected) {
    ecg = {
      id: 'ecg',
      quality: 0,
      prov: 'UNAVAILABLE',
      rateHz: 0,
      hasLiveWaveform: false,
      detail: 'Disconnected'
    };
  } else if (input.hasRawEcg && input.ecgFresh) {
    const carrierReady = input.carrierStatus !== 'BUFFERING' && input.carrierIntegrity > 0;
    if (carrierReady) {
      ecg = {
        id: 'ecg',
        quality: clamp(Math.round(input.carrierIntegrity), 0, 100),
        prov: liveSensorProv,
        rateHz: 130,
        hasLiveWaveform: true,
        detail: sourceMode === 'SIMULATOR' ? '130 Hz ODE' : '130 Hz ECG'
      };
    } else {
      ecg = {
        id: 'ecg',
        quality: 0,
        prov: 'WARMING_UP',
        rateHz: 130,
        hasLiveWaveform: true,
        detail: 'Calibrating R-envelope'
      };
    }
  } else if (beatsLive) {
    const hasQuality = input.carrierStatus !== 'BUFFERING' && input.carrierIntegrity > 0;
    const isWarming = !hasQuality && beatCount < MIN_BEATS_FOR_STATS;
    ecg = {
      id: 'ecg',
      quality: hasQuality ? clamp(Math.round(input.carrierIntegrity), 0, 100) : 0,
      prov: isWarming ? 'WARMING_UP' : sourceMode === 'SIMULATOR' ? 'SIMULATED' : 'SCHEMATIC',
      rateHz: 0,
      hasLiveWaveform: false,
      detail: 'Beat timing only (no raw ECG)'
    };
  } else {
    ecg = {
      id: 'ecg',
      quality: 0,
      prov: 'UNAVAILABLE',
      rateHz: 0,
      hasLiveWaveform: false,
      detail: 'No ECG or beat stream'
    };
  }

  // 2. SCG channel (thoracic accelerometer Z-axis)
  const scgDynamic =
    (input.hasLiveAcc && input.accFresh) ||
    (input.scgBuffer.length >= 32 && hasDynamicVariance(input.scgBuffer));
  const crispPct = normalizeValveCrispness(input.valveCrispness);
  let scg: ChannelState;
  if (disconnected || !scgDynamic) {
    scg = {
      id: 'scg',
      quality: 0,
      prov: 'UNAVAILABLE',
      rateHz: 0,
      hasLiveWaveform: false,
      detail: 'No chest accelerometer'
    };
  } else if (crispPct <= 0) {
    scg = {
      id: 'scg',
      quality: 0,
      prov: 'WARMING_UP',
      rateHz: input.scgRateHz,
      hasLiveWaveform: true,
      detail: 'Acquiring SCG spectrum'
    };
  } else {
    scg = {
      id: 'scg',
      quality: crispPct,
      prov: liveSensorProv,
      rateHz: input.scgRateHz,
      hasLiveWaveform: true,
      detail: `${input.scgRateHz} Hz SCG`
    };
  }

  // 3. LV Torsion channel (strictly forward biophysical model — never measured directly)
  let torsion: ChannelState;
  if (disconnected || !beatsLive) {
    torsion = {
      id: 'torsion',
      quality: 0,
      prov: 'UNAVAILABLE',
      rateHz: 0,
      hasLiveWaveform: false,
      detail: 'Awaiting beat clock'
    };
  } else {
    const modelScore = clamp(
      Math.round(
        finiteNum(input.scalarCancellationIndex) * 0.6 +
          Math.min(100, Math.max(0, finiteNum(input.apicalTwistDeg)) * 4.5) * 0.4
      ),
      0,
      100
    );
    torsion = {
      id: 'torsion',
      quality: modelScore,
      prov: 'MODEL',
      rateHz: 0,
      hasLiveWaveform: true,
      detail: 'HVMB forward model'
    };
  }

  // 4. Optical PPG channel
  let ppg: ChannelState;
  const ppgHasSamples = input.ppgFresh || input.ppgBufferLen >= 30;
  if (disconnected || input.ppgCameraState === 'OFF' || input.ppgCameraState === 'COOLDOWN') {
    ppg = {
      id: 'ppg',
      quality: 0,
      prov: 'UNAVAILABLE',
      rateHz: 0,
      hasLiveWaveform: false,
      detail: input.ppgCameraState === 'COOLDOWN' ? 'Camera cooling' : 'Optical gate off'
    };
  } else if (
    input.ppgCameraState === 'COVER_LENS' ||
    input.ppgCameraState === 'SEARCHING' ||
    !ppgHasSamples ||
    input.ppgSignalQuality <= 0
  ) {
    ppg = {
      id: 'ppg',
      quality: 0,
      prov: 'WARMING_UP',
      rateHz: 30,
      hasLiveWaveform: ppgHasSamples,
      detail: input.ppgCameraState === 'COVER_LENS' ? 'Cover camera lens' : 'Acquiring fingertip pulse'
    };
  } else {
    ppg = {
      id: 'ppg',
      quality: clamp(Math.round(input.ppgSignalQuality), 0, 100),
      prov: liveSensorProv,
      rateHz: 30,
      hasLiveWaveform: true,
      detail: sourceMode === 'SIMULATOR' ? 'Simulated optical PPG' : 'Camera PPG'
    };
  }

  const channels: Record<ChannelId, ChannelState> = { ecg, scg, torsion, ppg };
  const activeIds = CHANNEL_ORDER.filter(k => input.enabled[k]);

  // Only real/simulated sensor channels contribute to composite quality; Torsion model NEVER inflates it.
  const sensorScored = activeIds.filter(k => {
    const p = channels[k].prov;
    return (
      (p === 'MEASURED' || p === 'SIMULATED' || p === 'SCHEMATIC') &&
      channels[k].quality > 0
    );
  });

  const sensorLiveIds = activeIds.filter(k => {
    const p = channels[k].prov;
    return p === 'MEASURED' || p === 'SIMULATED' || p === 'SCHEMATIC';
  });

  const liveCount = activeIds.filter(k => channels[k].prov !== 'UNAVAILABLE').length;
  const anyWarming = activeIds.some(k => channels[k].prov === 'WARMING_UP');

  const compositeQuality =
    sensorScored.length > 0
      ? Math.round(mean(sensorScored.map(k => channels[k].quality)))
      : null;

  let heuristicIndexDb: number | null = null;
  if (compositeQuality !== null) {
    const p = Math.max(1, compositeQuality) / 100;
    const noise = Math.max(0.04, 1 - p * 0.94);
    heuristicIndexDb = +(10 * Math.log10((p * p) / (noise * noise))).toFixed(1);
  }

  const hasHardwareMeasuredChannel = sensorLiveIds.some(
    k => channels[k].prov === 'MEASURED'
  );
  const kpiProvenance: 'MEASURED' | 'MODEL' =
    sourceMode === 'HARDWARE' && hasHardwareMeasuredChannel ? 'MEASURED' : 'MODEL';

  const warmingUp =
    !disconnected &&
    ((anyWarming && compositeQuality === null) ||
      (beatsLive && beatCount < MIN_BEATS_FOR_STATS));

  return {
    channels,
    activeIds,
    sensorActiveIds: sensorLiveIds,
    liveCount,
    sensorLiveCount: sensorLiveIds.length,
    compositeQuality,
    heuristicIndexDb,
    warmingUp,
    kpiProvenance
  };
}

/** Event latency (ms after R-peak) of a channel on one beat, or null if absent. */
export function lagOfChannel(ch: ChannelId, b: BeatRecord): number | null {
  switch (ch) {
    case 'ecg':
      return 0;
    case 'scg':
      return b.pep;
    case 'ppg':
      return b.pat;
    case 'torsion':
      if (b.pep !== null && b.lvet !== null) return b.pep + b.lvet * 0.78;
      return b.qt !== null ? b.qt * 0.9 : null;
  }
}

const summarize = (vals: number[]): StatSummary | null =>
  vals.length > 0 ? { m: mean(vals), s: sampleSd(vals), n: vals.length } : null;

/** Computes mean and SD timing statistics across clean beats, including true per-beat PTT. */
export function computeTimingStats(beats: BeatRecord[]): TimingStats {
  const pep: number[] = [];
  const pat: number[] = [];
  const ptt: number[] = [];
  const qt: number[] = [];
  const qrs: number[] = [];
  const rr: number[] = [];
  const torsion: number[] = [];

  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (b.pep !== null) pep.push(b.pep);
    if (b.pat !== null) pat.push(b.pat);
    if (b.ptt !== null) ptt.push(b.ptt);
    else if (b.pat !== null && b.pep !== null && b.pat - b.pep > 20) {
      ptt.push(b.pat - b.pep);
    }
    if (b.qt !== null) qt.push(b.qt);
    if (b.qrs !== null) qrs.push(b.qrs);
    if (b.rr !== null) rr.push(b.rr);
    const tLag = lagOfChannel('torsion', b);
    if (tLag !== null) torsion.push(tLag);
  }

  return {
    pep: summarize(pep),
    pat: summarize(pat),
    ptt: summarize(ptt),
    qt: summarize(qt),
    qrs: summarize(qrs),
    rr: summarize(rr),
    torsion: summarize(torsion)
  };
}

/** Pairwise timing-stability matrix across the 4 channels. */
export function computeStabilityMatrix(
  beats: BeatRecord[],
  enabled: Record<ChannelId, boolean>,
  channels: Record<ChannelId, ChannelState>
): MatrixCell[][] {
  return CHANNEL_ORDER.map(rowId =>
    CHANNEL_ORDER.map(colId => {
      if (rowId === colId) return { kind: 'diag' };
      if (!enabled[rowId] || !enabled[colId]) return { kind: 'off' };

      const rowProv = channels[rowId].prov;
      const colProv = channels[colId].prov;
      if (rowProv === 'UNAVAILABLE' || colProv === 'UNAVAILABLE') {
        return { kind: 'na' };
      }

      const diffs: number[] = [];
      for (let i = 0; i < beats.length; i++) {
        const a = lagOfChannel(rowId, beats[i]);
        const c = lagOfChannel(colId, beats[i]);
        if (a !== null && c !== null) diffs.push(c - a);
      }

      if (diffs.length < MIN_BEATS_FOR_STATS) {
        if (diffs.length > 0 || rowProv === 'WARMING_UP' || colProv === 'WARMING_UP') {
          return { kind: 'warming', have: diffs.length, need: MIN_BEATS_FOR_STATS };
        }
        return { kind: 'na' };
      }

      const jitter = sampleSd(diffs);
      return {
        kind: 'val',
        lagMs: Math.round(mean(diffs)),
        jitterMs: Math.round(jitter),
        stability: Math.round(100 * Math.exp(-jitter / 20)),
        model: rowId === 'torsion' || colId === 'torsion',
        n: diffs.length
      };
    })
  );
}

/** Mean coupling stability across active non-model sensor pairs (upper triangle). */
export function computeOverallCouplingStability(matrix: MatrixCell[][]): number | null {
  const vals: number[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = r + 1; c < matrix[r].length; c++) {
      const cell = matrix[r][c];
      if (cell.kind === 'val' && !cell.model) {
        vals.push(cell.stability);
      }
    }
  }
  return vals.length > 0 ? Math.round(mean(vals)) : null;
}

/** Finds weakest enabled non-model sensor channel. */
export function findWeakestChannel(
  activeIds: ChannelId[],
  channels: Record<ChannelId, ChannelState>
): WeakestLink | null {
  const candidates = activeIds.filter(k => channels[k].prov !== 'MODEL');
  if (candidates.length === 0) return null;

  const unavailable = candidates.find(k => channels[k].prov === 'UNAVAILABLE');
  if (unavailable) {
    return { id: unavailable, quality: 0, prov: 'UNAVAILABLE' };
  }
  const warming = candidates.find(k => channels[k].prov === 'WARMING_UP');
  if (warming) {
    return { id: warming, quality: 0, prov: 'WARMING_UP' };
  }
  const worst = [...candidates].sort((a, b) => channels[a].quality - channels[b].quality)[0];
  return { id: worst, quality: channels[worst].quality, prov: channels[worst].prov };
}

/**
 * High-pass baseline removal for raw SCG Z-axis acceleration (strips 1G gravity
 * and slow respiratory tilt while preserving cardiac valve/recoil vibrations).
 */
export function highPassScg(rawZ: ArrayLike<number>, windowSamples = 25): Float64Array {
  const n = rawZ.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const half = Math.max(1, Math.floor(windowSamples / 2));
  let sum = 0;
  let cnt = 0;

  for (let i = 0; i < Math.min(n, half); i++) {
    const v = rawZ[i];
    if (Number.isFinite(v)) {
      sum += v;
      cnt++;
    }
  }
  for (let i = 0; i < n; i++) {
    const addIdx = i + half;
    if (addIdx < n && Number.isFinite(rawZ[addIdx])) {
      sum += rawZ[addIdx];
      cnt++;
    }
    const remIdx = i - half - 1;
    if (remIdx >= 0 && Number.isFinite(rawZ[remIdx])) {
      sum -= rawZ[remIdx];
      cnt--;
    }
    const cur = Number.isFinite(rawZ[i]) ? rawZ[i] : 0;
    out[i] = cur - (cnt > 0 ? sum / cnt : 0);
  }
  return out;
}

/**
 * Robust percentile bounds resistant to single-sample motion spikes.
 */
export function computeRobustBounds(
  vals: ArrayLike<number>,
  loPct = 0.02,
  hiPct = 0.98,
  minSpan = 1e-4
): { lo: number; hi: number } {
  const clean: number[] = [];
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    if (Number.isFinite(v)) clean.push(v);
  }
  if (clean.length === 0) return { lo: -1, hi: 1 };
  clean.sort((a, b) => a - b);
  const n = clean.length;
  const loIdx = Math.min(n - 1, Math.floor(n * clamp(loPct, 0, 0.45)));
  const hiIdx = Math.max(loIdx, Math.min(n - 1, Math.ceil(n * clamp(hiPct, 0.55, 1)) - 1));
  let lo = clean[loIdx];
  let hi = clean[hiIdx];
  if (hi - lo < minSpan) {
    const mid = 0.5 * (lo + hi);
    lo = mid - minSpan * 0.5;
    hi = mid + minSpan * 0.5;
  }
  return { lo, hi };
}

/** Creates an unprimed 60 fps phase-locked playhead state. */
export function createPlayheadState(): PlayheadState {
  return { displayT: 0, lastSrcT: 0, lastArrivalPerf: 0, primed: false };
}

/**
 * Advances a smooth wall-clock playhead trailing `lagMs` behind the latest source sample
 * so bursty BLE/worker packet arrivals scroll smoothly at 60 fps without snapping or reversing.
 */
export function stepPlayhead(
  state: PlayheadState,
  latestSrcT: number,
  nowPerfMs: number,
  dtSec: number,
  frozen: boolean,
  lagMs = PLAYHEAD_LAG_MS
): number {
  if (!(latestSrcT > 0)) {
    state.displayT = 0;
    state.lastSrcT = 0;
    state.lastArrivalPerf = 0;
    state.primed = false;
    return 0;
  }

  // Detect new sample arrival or large reset/clock jump
  if (latestSrcT !== state.lastSrcT) {
    if (!state.primed || Math.abs(latestSrcT - state.lastSrcT) > 3500) {
      state.displayT = latestSrcT - lagMs;
      state.primed = true;
    }
    state.lastSrcT = latestSrcT;
    state.lastArrivalPerf = nowPerfMs;
  }

  if (frozen) return state.displayT;

  // Estimate current source-clock time smoothly between packet bursts (capped at 400 ms extrapolation)
  const sinceArrival = clamp(nowPerfMs - state.lastArrivalPerf, 0, 400);
  const targetDisplayT = Math.min(latestSrcT, latestSrcT + sinceArrival - lagMs);

  const safeDt = clamp(dtSec, 0, 0.1);
  const nominalStep = safeDt * 1000;
  const err = targetDisplayT - state.displayT;

  if (Math.abs(err) > 2500) {
    state.displayT = targetDisplayT;
  } else if (err > 0) {
    // Smooth PLL catch-up while preserving steady 1:1 wall-clock glide
    const catchup = nominalStep + (err - nominalStep) * (1 - Math.exp(-6.5 * safeDt));
    state.displayT = Math.min(targetDisplayT, state.displayT + Math.max(0, catchup));
  }
  // Never jerk backward when packets jitter slightly
  return state.displayT;
}

/** Beat-locked schematic ECG morphology (used ONLY when raw 130 Hz ECG is unavailable). */
export function evalSchematicEcgAt(dtMs: number, qrsMs = 95, qtMs = 380): number {
  if (dtMs < -60 || dtMs > qtMs + 140) return 0;
  const qrsW = clamp(qrsMs, 60, 160);
  const qt = clamp(qtMs, 250, 520);
  const r = Math.exp(-Math.pow(dtMs - qrsW * 0.4, 2) / (2 * Math.pow(qrsW * 0.14, 2)));
  const qDip = -0.14 * Math.exp(-Math.pow(dtMs - qrsW * 0.12, 2) / (2 * Math.pow(qrsW * 0.08, 2)));
  const sDip = -0.18 * Math.exp(-Math.pow(dtMs - qrsW * 0.68, 2) / (2 * Math.pow(qrsW * 0.09, 2)));
  const tw = 0.28 * Math.exp(-Math.pow(dtMs - qt * 0.78, 2) / (2 * Math.pow(qt * 0.1, 2)));
  return r + qDip + sDip + tw;
}

/** Forward-modeled LV apical twist waveform anchored to SCG PEP/LVET or QT fallback. */
export function evalModeledTorsionAt(
  dtMs: number,
  pepMs: number | null,
  lvetMs: number | null,
  qtMs: number | null,
  twistDeg: number
): number {
  if (dtMs <= 0) return 0;
  const qt = clamp(qtMs ?? 380, 250, 520);
  const pep = pepMs ?? 90;
  const peak =
    pepMs !== null && lvetMs !== null
      ? clamp(pepMs + lvetMs * 0.78, pep + 120, 480)
      : qt * 0.9;
  const amp = clamp(twistDeg / 22, 0.25, 1);
  if (dtMs > pep && dtMs <= peak) {
    return amp * Math.sin(((dtMs - pep) / Math.max(40, peak - pep)) * (Math.PI / 2));
  }
  if (dtMs > peak) {
    return amp * Math.exp(-(dtMs - peak) / 110);
  }
  return 0;
}

/**
 * Collision-free electromechanical timeline label layout:
 * - Clamps left/right edges so markers at 0% or 100% never clip outside the container.
 * - Alternates top/bottom rows based on horizontal proximity so nearby intervals (e.g. QRS & PEP)
 *   do not overlap.
 */
/** Labels are spaced for the narrowest track, a 390 px phone, so they clear each other everywhere. */
const TIMELINE_PHONE_TRACK_PX = 290;

function timelineLabelPx(m: TimelineMarkInput): number {
  const numbers = `${m.ms > 0 ? ` ${Math.round(m.ms)}` : ''}${m.spread > 0 ? `+${Math.round(m.spread)}` : ''}`;
  return Math.max(`${m.label}${numbers}`.length, m.intuitive.length) * 6.1;
}

export function layoutTimelineMarks(
  marks: TimelineMarkInput[],
  tlEndMs: number
): TimelineMarkLayout[] {
  const safeEnd = Math.max(350, tlEndMs);
  const sorted = [...marks].sort((a, b) => a.ms - b.ms);
  const out: TimelineMarkLayout[] = [];
  // Right edge (percent) of the last label in each lane, nearest the line first
  const lanes: { row: 'top' | 'bottom'; lane: 0 | 1; right: number }[] = [
    { row: 'top', lane: 0, right: -100 },
    { row: 'bottom', lane: 0, right: -100 },
    { row: 'top', lane: 1, right: -100 },
    { row: 'bottom', lane: 1, right: -100 }
  ];

  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i];
    const pctPos = clamp((m.ms / safeEnd) * 100, 0, 100);
    const bandLeftPct = clamp(((m.ms - m.spread) / safeEnd) * 100, 0, 100);
    const bandRightPct = clamp(((m.ms + m.spread) / safeEnd) * 100, 0, 100);
    const bandWidthPct = Math.max(m.spread > 0 ? 0.6 : 0, bandRightPct - bandLeftPct);

    const align: TimelineMarkLayout['align'] =
      pctPos <= 10 ? 'left' : pctPos >= 90 ? 'right' : 'center';

    const labelPct = (timelineLabelPx(m) / TIMELINE_PHONE_TRACK_PX) * 100;
    const labelLeft = align === 'left' ? pctPos : align === 'right' ? pctPos - labelPct : pctPos - labelPct / 2;
    const slot =
      lanes.find(l => labelLeft >= l.right) ?? lanes.reduce((best, l) => (l.right < best.right ? l : best));
    slot.right = labelLeft + labelPct + 2;

    out.push({
      ...m,
      pctPos,
      bandLeftPct,
      bandWidthPct,
      row: slot.row,
      lane: slot.lane,
      align
    });
  }
  return out;
}

/**
 * Resolves live state from either the shared BreathSessionBridge or optional App.tsx pacer props
 * without ever spawning an independent breath pacer clock.
 */
export function resolveLinkedBreathPacer(opts: {
  bridgeSnap?: {
    isRunning?: boolean;
    orbScale?: number;
    phaseLabel?: string;
    rateBpm?: number;
    metaText?: string;
  } | null;
  pacerState?: {
    phase: string;
    progress: number;
  };
  breathConfig?: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  isPacerRunning?: boolean;
}): LinkedBreathPacerInfo | null {
  const snap = opts.bridgeSnap;
  if (snap && snap.isRunning && Number.isFinite(snap.orbScale)) {
    const vol = clamp(((snap.orbScale as number) - 0.3) / 0.7, 0, 1);
    let rate: number | null = null;
    if (typeof snap.rateBpm === 'number' && Number.isFinite(snap.rateBpm) && snap.rateBpm > 0) {
      rate = Math.round(snap.rateBpm * 10) / 10;
    } else if (snap.metaText) {
      const m = /([\d.]+)\s*\/m/.exec(snap.metaText);
      if (m) rate = Math.round(parseFloat(m[1]) * 10) / 10;
    }
    const phaseLabel = snap.phaseLabel || 'Breathing';
    return {
      running: true,
      phaseLabel,
      volume01: vol,
      rateBpm: rate,
      isExhale: /exhale|empty/i.test(phaseLabel)
    };
  }

  if (opts.isPacerRunning && opts.pacerState && opts.breathConfig) {
    const p = clamp(opts.pacerState.progress, 0, 1);
    let vol = 0.5;
    if (opts.pacerState.phase === 'Inhale') vol = 0.5 - 0.5 * Math.cos(Math.PI * p);
    else if (opts.pacerState.phase === 'Hold (Full)') vol = 1.0;
    else if (opts.pacerState.phase === 'Exhale') vol = 0.5 + 0.5 * Math.cos(Math.PI * p);
    else vol = 0.0;

    const cycleSec =
      opts.breathConfig.inhale +
      opts.breathConfig.holdIn +
      opts.breathConfig.exhale +
      opts.breathConfig.holdOut;
    const rateBpm = cycleSec > 0 ? Math.round((60 / cycleSec) * 10) / 10 : null;
    return {
      running: true,
      phaseLabel: opts.pacerState.phase,
      volume01: vol,
      rateBpm,
      isExhale: opts.pacerState.phase === 'Exhale' || opts.pacerState.phase === 'Hold (Empty)'
    };
  }

  return null;
}

/** Formats the recorded beat ledger as clean RFC-4180 CSV for lab inspection. */
export function buildBioinfoCarrierCsv(
  beats: BeatRecord[],
  sourceMode: SourceMode
): string {
  const header =
    'beat_index,source_mode,source_timestamp_ms,rr_ms,qrs_ms,qt_ms,pep_ms,lvet_ms,pat_ms,ptt_ms,modeled_twist_deg';
  const f1 = (v: number | null) => (v !== null && Number.isFinite(v) ? v.toFixed(1) : '');
  const rows = beats.map((b, idx) =>
    [
      idx + 1,
      sourceMode,
      Number.isFinite(b.srcT) ? Math.round(b.srcT) : '',
      f1(b.rr),
      f1(b.qrs),
      f1(b.qt),
      f1(b.pep),
      f1(b.lvet),
      f1(b.pat),
      f1(b.ptt),
      Number.isFinite(b.twist) ? b.twist.toFixed(1) : '0.0'
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
