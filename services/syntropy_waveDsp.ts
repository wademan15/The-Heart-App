/**
 * Pure DSP, EMA Smoothing, Regime Hysteresis, Warmup/SQI Gate, Persistence Guard,
 * Unified Breath Pacing, Dual-Wave Interference Profile & Trend Spline Cache
 * for the Syntropy & Retrocausal Entropy Wave (`syntropy_wave`) module.
 *
 * Strictly zero DOM / browser globals so unit tests execute natively in Node.
 */
import { smoothGaussian1D } from './superfluidSpectrum.ts';

export type SyntropyRegime =
  | 'CALIBRATING'
  | 'SYNTROPIC_ATTRACTOR'
  | 'BALANCED'
  | 'ENTROPIC_DISPERSION'
  | 'RIGID_LOCK';

export type SyntropyProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

export type SyntropyWarmupStage =
  | 'WAITING'
  | 'CALIBRATING'
  | 'PRELIMINARY'
  | 'FULL_HORIZON';

export type SyntropyBreathSource =
  | 'PACER'
  | 'CHEST_ACC'
  | 'RESP_EST'
  | 'FALLBACK';

export type SyntropyPersistenceReason =
  | 'OK'
  | 'SIMULATING'
  | 'DISCONNECTED'
  | 'CALIBRATING'
  | 'STALE_SIGNAL'
  | 'NOISY_SQI';

export interface SyntropyTelemetrySample {
  syntropyIndex: number;
  netNegentropy: number;
  convergingGain: number;
  retardedDivergence: number;
  predictiveMutualInfo: number;
  portaIndex: number;
  guzikIndex: number;
  regime: SyntropyRegime;
}

export interface SyntropySmoothState {
  syn: number;
  net: number;
  conv: number;
  ret: number;
  porta: number;
  guzik: number;
  mi: number;
  init: boolean;
  lastT: number;
}

export interface RegimeHysteresisState {
  stable: SyntropyRegime;
  candidate: SyntropyRegime;
  since: number;
}

export interface SyntropyRawSample {
  t: number;
  syn: number;
  net: number;
  a1: number;
  a2: number;
  se: number;
}

export interface SyntropyTrendPoint {
  t: number;
  syn: number;
  net: number;
  regime: SyntropyRegime;
}

export interface SyntropyHorizonEntry {
  id: string;
  timestamp: number;
  syntropyIndex: number;
  netNegentropy: number;
  alpha1: number;
  alpha2: number;
  sampEn: number;
  regime: SyntropyRegime;
  /** Seconds of telemetry averaged into this snapshot (0 = single tick). */
  windowSec?: number;
  note?: string;
  /** True for in-memory simulator captures that are never written to localStorage. */
  ephemeral?: boolean;
}

export interface SyntropySignalInput {
  nowMs: number;
  beatCount: number;
  regime: SyntropyRegime;
  lastTelemetryAtMs: number;
  lastBeatTime?: number;
  epochRejected?: boolean;
  artifactRate?: number;
  readinessArtifactPct?: number;
  readinessStatusReason?: 'BUFFERING' | 'NOISE' | 'ACTIVE';
  isConnected?: boolean;
  isSimulating?: boolean;
}

export interface SyntropySignalState {
  effectiveArtifactRate: number;
  artifactPct: number;
  signalNoisy: boolean;
  dfaArtifactCaution: boolean;
  isSignalFresh: boolean;
  effectiveConnected: boolean;
  isHardwareLive: boolean;
  warmupStage: SyntropyWarmupStage;
  warmupPct: number;
  coreWarmupPct: number;
  coreReady: boolean;
  alpha2Ready: boolean;
}

export interface SyntropyPersistenceGuard {
  allowed: boolean;
  reason: SyntropyPersistenceReason;
}

export interface SyntropyBreathInput {
  bridgeRunning?: boolean;
  bridgeOrbScale?: number;
  bridgeRateBpm?: number;
  bridgePhaseLabel?: string;
  bridgeMetaText?: string;
  isPacerRunning?: boolean;
  pacerPhase?: 'Inhale' | 'Hold (Full)' | 'Exhale' | 'Hold (Empty)';
  pacerProgress?: number;
  breathConfig?: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  chestRespBpm?: number;
  respRate?: number;
}

export interface SyntropyBreathPacing {
  hz: number;
  bpm: number;
  source: SyntropyBreathSource;
  /** 0..1 normalized lung fill when driven directly by the central Breath Pacer, else null. */
  normalizedSwell: number | null;
  phaseLabel: string | null;
}

export interface SyntropySessionStats {
  sampleCount: number;
  meanSyn: number | null;
  peakSyn: number | null;
  meanNet: number | null;
  attractorSamples: number;
  timeInAttractorPct: number;
}

export interface SyntropyTrendCache {
  count: number;
  times: Float64Array;
  synSmooth: Float64Array;
  netSmooth: Float64Array;
  tMin: number;
  tMax: number;
  stats: SyntropySessionStats;
}

export interface SettledSnapshotValues {
  syn: number;
  net: number;
  a1: number;
  a2: number;
  se: number;
  windowSec: number;
}

export const SMOOTH_TAU_SEC = 15;
export const REGIME_HOLD_MS = 10_000;
export const SETTLE_WINDOW_MS = 15_000;
export const TREND_SAMPLE_MS = 2_000;
export const TREND_MAX_POINTS = 900; // 30 min at 2 s
export const TRAIL_MAX = 32;
export const CORE_MIN_BEATS = 16;
export const SAMPEN_MIN_BEATS = 30;
export const SURROGATE_MIN_BEATS = 32;
export const ALPHA1_MIN_BEATS = 64;
export const ALPHA2_MIN_BEATS = 400;
export const SIGNAL_STALE_MS = 8_000;
export const ARTIFACT_REJECT_THRESHOLD = 0.20;
export const DFA_ARTIFACT_CAUTION_THRESHOLD = 0.05;
export const FALLBACK_BREATH_HZ = 0.10;
export const FALLBACK_BREATH_BPM = 6.0;
export const MAX_SNAPSHOTS = 50;
export const WAVE_GRID_POINTS = 96;

const VALID_REGIMES: ReadonlySet<string> = new Set<SyntropyRegime>([
  'CALIBRATING',
  'SYNTROPIC_ATTRACTOR',
  'BALANCED',
  'ENTROPIC_DISPERSION',
  'RIGID_LOCK'
]);

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

export function createSyntropySmoothState(): SyntropySmoothState {
  return {
    syn: 0,
    net: 0,
    conv: 0,
    ret: 0,
    porta: 50,
    guzik: 50,
    mi: 0,
    init: false,
    lastT: 0
  };
}

export function createRegimeHysteresisState(): RegimeHysteresisState {
  return {
    stable: 'CALIBRATING',
    candidate: 'CALIBRATING',
    since: 0
  };
}

/**
 * Time-invariant exponential smoothing step for Syntropy telemetry.
 * Resets cleanly on CALIBRATING and clamps dt so pauses never overshoot.
 */
export function stepSyntropySmooth(
  prev: SyntropySmoothState,
  sample: SyntropyTelemetrySample,
  nowMs: number,
  tauSec: number = SMOOTH_TAU_SEC
): SyntropySmoothState {
  if (sample.regime === 'CALIBRATING') {
    return createSyntropySmoothState();
  }

  const syn = clamp(sample.syntropyIndex, 0, 100);
  const net = clamp(sample.netNegentropy, -100, 100);
  const conv = clamp(sample.convergingGain, 0, 100);
  const ret = clamp(sample.retardedDivergence, 0, 100);
  const porta = Number.isFinite(sample.portaIndex) && sample.portaIndex >= 0
    ? clamp(sample.portaIndex, 0, 100)
    : 50;
  const guzik = Number.isFinite(sample.guzikIndex) && sample.guzikIndex >= 0
    ? clamp(sample.guzikIndex, 0, 100)
    : 50;
  const mi = Math.max(0, Number.isFinite(sample.predictiveMutualInfo) ? sample.predictiveMutualInfo : 0);

  if (!prev.init || prev.lastT <= 0) {
    return {
      syn,
      net,
      conv,
      ret,
      porta,
      guzik,
      mi,
      init: true,
      lastT: nowMs
    };
  }

  const safeTau = Math.max(0.5, Number.isFinite(tauSec) ? tauSec : SMOOTH_TAU_SEC);
  const dtSec = clamp((nowMs - prev.lastT) / 1000, 0, 10);
  const k = 1 - Math.exp(-dtSec / safeTau);

  return {
    syn: prev.syn + (syn - prev.syn) * k,
    net: prev.net + (net - prev.net) * k,
    conv: prev.conv + (conv - prev.conv) * k,
    ret: prev.ret + (ret - prev.ret) * k,
    porta: prev.porta + (porta - prev.porta) * k,
    guzik: prev.guzik + (guzik - prev.guzik) * k,
    mi: prev.mi + (mi - prev.mi) * k,
    init: true,
    lastT: nowMs
  };
}

/**
 * Regime transition hysteresis: immediately adopts the first active regime after
 * CALIBRATING, resets immediately to CALIBRATING on signal drop, and requires
 * `holdMs` persistence before switching between active regimes.
 */
export function stepRegimeHysteresis(
  prev: RegimeHysteresisState,
  incoming: SyntropyRegime,
  nowMs: number,
  holdMs: number = REGIME_HOLD_MS
): RegimeHysteresisState {
  if (incoming === 'CALIBRATING') {
    return {
      stable: 'CALIBRATING',
      candidate: 'CALIBRATING',
      since: nowMs
    };
  }

  if (prev.stable === 'CALIBRATING') {
    return {
      stable: incoming,
      candidate: incoming,
      since: nowMs
    };
  }

  if (incoming !== prev.candidate) {
    return {
      stable: prev.stable,
      candidate: incoming,
      since: nowMs
    };
  }

  if (prev.candidate !== prev.stable && nowMs - prev.since >= holdMs) {
    return {
      stable: prev.candidate,
      candidate: prev.candidate,
      since: prev.since
    };
  }

  return prev;
}

/**
 * Detects buffer clears, disconnects, or preset resets so stale EMA/trend/trail
 * caches are never carried across distinct sessions.
 */
export function shouldResetSessionBuffers(
  prevBeatCount: number,
  nextBeatCount: number,
  incomingRegime: SyntropyRegime
): boolean {
  const prev = Math.max(0, Number.isFinite(prevBeatCount) ? prevBeatCount : 0);
  const next = Math.max(0, Number.isFinite(nextBeatCount) ? nextBeatCount : 0);

  if (next === 0 && prev > 0) return true;
  if (prev >= CORE_MIN_BEATS && incomingRegime === 'CALIBRATING') return true;
  // Beat buffer shrunk noticeably (e.g., simulator preset switched or sensor reconnected)
  if (prev > 0 && next + 4 < prev) return true;
  return false;
}

/**
 * Evaluates live signal freshness, SQI artifact gating, hardware link status,
 * and progressive warmup milestones (16 -> 30 -> 32 -> 64 -> 400 beats).
 */
export function evaluateSyntropySignalState(
  input: SyntropySignalInput
): SyntropySignalState {
  const {
    nowMs,
    beatCount,
    regime,
    lastTelemetryAtMs,
    lastBeatTime,
    epochRejected = false,
    artifactRate,
    readinessArtifactPct,
    readinessStatusReason,
    isConnected,
    isSimulating = false
  } = input;

  const safeBeats = Math.max(0, Number.isFinite(beatCount) ? Math.floor(beatCount) : 0);

  const effectiveArtifactRate =
    typeof artifactRate === 'number' && Number.isFinite(artifactRate)
      ? clamp(artifactRate, 0, 1)
      : typeof readinessArtifactPct === 'number' && Number.isFinite(readinessArtifactPct)
        ? clamp(readinessArtifactPct / 100, 0, 1)
        : 0;

  const artifactPct = Math.round(effectiveArtifactRate * 100);
  const signalNoisy =
    Boolean(epochRejected) || effectiveArtifactRate > ARTIFACT_REJECT_THRESHOLD;

  const dfaArtifactCaution =
    !signalNoisy &&
    (effectiveArtifactRate > DFA_ARTIFACT_CAUTION_THRESHOLD ||
      readinessStatusReason === 'NOISE');

  const explicitlyDisconnected = isConnected === false && !isSimulating;

  let isSignalFresh = false;
  if (!explicitlyDisconnected && safeBeats > 0) {
    if (typeof lastBeatTime === 'number' && Number.isFinite(lastBeatTime) && lastBeatTime > 0) {
      const beatAgeMs = nowMs - lastBeatTime;
      isSignalFresh = beatAgeMs >= -2000 && beatAgeMs <= SIGNAL_STALE_MS;
    } else if (Number.isFinite(lastTelemetryAtMs) && lastTelemetryAtMs > 0) {
      const telAgeMs = nowMs - lastTelemetryAtMs;
      isSignalFresh = telAgeMs >= -2000 && telAgeMs <= SIGNAL_STALE_MS;
    }
  }

  const effectiveConnected = isSimulating
    ? false
    : typeof isConnected === 'boolean'
      ? isConnected
      : isSignalFresh;

  const isHardwareLive = !isSimulating && effectiveConnected && isSignalFresh;

  const coreWarmupPct = Math.round(clamp((safeBeats / CORE_MIN_BEATS) * 100, 0, 100));
  const warmupPct = Math.round(clamp((safeBeats / ALPHA2_MIN_BEATS) * 100, 0, 100));
  const coreReady = safeBeats >= CORE_MIN_BEATS && regime !== 'CALIBRATING' && isSignalFresh;
  const alpha2Ready = safeBeats >= ALPHA2_MIN_BEATS && coreReady;

  let warmupStage: SyntropyWarmupStage = 'WAITING';
  if (!isSignalFresh || safeBeats === 0) {
    warmupStage = 'WAITING';
  } else if (safeBeats < CORE_MIN_BEATS || regime === 'CALIBRATING') {
    warmupStage = 'CALIBRATING';
  } else if (safeBeats < ALPHA2_MIN_BEATS) {
    warmupStage = 'PRELIMINARY';
  } else {
    warmupStage = 'FULL_HORIZON';
  }

  return {
    effectiveArtifactRate,
    artifactPct,
    signalNoisy,
    dfaArtifactCaution,
    isSignalFresh,
    effectiveConnected,
    isHardwareLive,
    warmupStage,
    warmupPct,
    coreWarmupPct,
    coreReady,
    alpha2Ready
  };
}

/**
 * Strictly gates localStorage persistence to verified real-hardware telemetry
 * with fresh cardiac stream, active calibration, and clean SQI.
 */
export function evaluateSyntropyPersistenceGuard(input: {
  isSimulating: boolean;
  isConnected: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  calibrating: boolean;
}): SyntropyPersistenceGuard {
  if (input.isSimulating) {
    return { allowed: false, reason: 'SIMULATING' };
  }
  if (!input.isConnected) {
    return { allowed: false, reason: 'DISCONNECTED' };
  }
  if (!input.isSignalFresh) {
    return { allowed: false, reason: 'STALE_SIGNAL' };
  }
  if (input.calibrating) {
    return { allowed: false, reason: 'CALIBRATING' };
  }
  if (input.signalNoisy) {
    return { allowed: false, reason: 'NOISY_SQI' };
  }
  return { allowed: true, reason: 'OK' };
}

/**
 * Honest provenance guard: simulated or disconnected telemetry is NEVER labeled MEASURED.
 */
export function resolveMetricProvenance(
  base: SyntropyProvenance,
  isSimulating: boolean,
  isHardwareLive: boolean
): SyntropyProvenance {
  if (base === 'EXPLORATORY') return 'EXPLORATORY';
  if (base === 'MODEL') return 'MODEL';
  return !isSimulating && isHardwareLive ? 'MEASURED' : 'MODEL';
}

/**
 * Unified breath-pacing resolution without ever spawning an internal pacer:
 * Priority: Central Breath Pacer (bridge / props) -> Chest ACC -> EDR/RSA respRate -> 0.10 Hz fallback.
 */
export function resolveBreathPacing(input: SyntropyBreathInput): SyntropyBreathPacing {
  if (
    input.bridgeRunning &&
    typeof input.bridgeOrbScale === 'number' &&
    Number.isFinite(input.bridgeOrbScale)
  ) {
    const swell = clamp((input.bridgeOrbScale - 0.30) / 0.70, 0, 1);
    let bpm = FALLBACK_BREATH_BPM;
    if (
      typeof input.bridgeRateBpm === 'number' &&
      Number.isFinite(input.bridgeRateBpm) &&
      input.bridgeRateBpm >= 2 &&
      input.bridgeRateBpm <= 35
    ) {
      bpm = input.bridgeRateBpm;
    } else if (input.bridgeMetaText) {
      const m = /([\d.]+)\s*\/m/.exec(input.bridgeMetaText);
      const parsed = m ? parseFloat(m[1]) : NaN;
      if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 35) bpm = parsed;
    }
    return {
      hz: bpm / 60,
      bpm,
      source: 'PACER',
      normalizedSwell: swell,
      phaseLabel: input.bridgePhaseLabel || 'Breathing'
    };
  }

  if (input.isPacerRunning && input.pacerPhase && input.breathConfig) {
    const p = clamp(input.pacerProgress ?? 0, 0, 1);
    let swell = 0.5;
    if (input.pacerPhase === 'Inhale') swell = 0.5 - 0.5 * Math.cos(Math.PI * p);
    else if (input.pacerPhase === 'Hold (Full)') swell = 1.0;
    else if (input.pacerPhase === 'Exhale') swell = 0.5 + 0.5 * Math.cos(Math.PI * p);
    else swell = 0.0;

    const cfg = input.breathConfig;
    const cycleSec =
      (Number.isFinite(cfg.inhale) ? cfg.inhale : 0) +
      (Number.isFinite(cfg.holdIn) ? cfg.holdIn : 0) +
      (Number.isFinite(cfg.exhale) ? cfg.exhale : 0) +
      (Number.isFinite(cfg.holdOut) ? cfg.holdOut : 0);
    const bpm = cycleSec > 0 ? clamp(60 / cycleSec, 2, 35) : FALLBACK_BREATH_BPM;
    return {
      hz: bpm / 60,
      bpm,
      source: 'PACER',
      normalizedSwell: swell,
      phaseLabel: input.pacerPhase
    };
  }

  if (
    typeof input.chestRespBpm === 'number' &&
    Number.isFinite(input.chestRespBpm) &&
    input.chestRespBpm >= 3 &&
    input.chestRespBpm <= 35
  ) {
    return {
      hz: input.chestRespBpm / 60,
      bpm: input.chestRespBpm,
      source: 'CHEST_ACC',
      normalizedSwell: null,
      phaseLabel: null
    };
  }

  if (
    typeof input.respRate === 'number' &&
    Number.isFinite(input.respRate) &&
    input.respRate >= 3 &&
    input.respRate <= 35
  ) {
    return {
      hz: input.respRate / 60,
      bpm: input.respRate,
      source: 'RESP_EST',
      normalizedSwell: null,
      phaseLabel: null
    };
  }

  return {
    hz: FALLBACK_BREATH_HZ,
    bpm: FALLBACK_BREATH_BPM,
    source: 'FALLBACK',
    normalizedSwell: null,
    phaseLabel: null
  };
}

/**
 * Evaluates a zero-allocation standing dual-wave profile across x in [-1, 1]:
 * - Converging (advanced / syntropic) wave focuses toward x = 0
 * - Diverging (retarded / entropic) wave disperses outward from x = 0
 * - Net interference wave = converging - diverging
 */
export function computeDualWaveProfile(
  convNorm: number,
  retNorm: number,
  breathMod: number,
  travelPhaseRad: number,
  outNet: Float32Array,
  outConv: Float32Array,
  outRet: Float32Array
): void {
  const n = Math.min(outNet.length, outConv.length, outRet.length);
  if (n < 2) return;

  const cAmp = clamp(convNorm, 0, 1);
  const rAmp = clamp(retNorm, 0, 1);
  const bMod = clamp(breathMod, -1, 1);
  const kConv = 2.6 * Math.PI;
  const kRet = 3.2 * Math.PI;
  const phase = Number.isFinite(travelPhaseRad) ? travelPhaseRad : 0;

  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1; // -1 .. +1
    const r = Math.abs(u);
    const edgeWindow = 0.5 * (1 + Math.cos(Math.PI * r)); // Smooth Hann taper to 0 at edges

    // Advanced converging wave: peaks near center, travels inward (r + phase)
    const convEnv = Math.exp(-2.4 * r * r) * (0.85 + 0.15 * bMod);
    const convVal = cAmp * convEnv * Math.cos(kConv * r + phase);

    // Retarded diverging wave: spreads outward with higher spatial wavenumber (r - phase)
    const retEnv = edgeWindow * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, r + 0.15)));
    const retVal = rAmp * retEnv * Math.sin(kRet * r - phase * 1.15);

    outConv[i] = convVal || 0;
    outRet[i] = retVal || 0;
    outNet[i] = (convVal - retVal * 0.75) || 0;
  }
}

/**
 * Pre-computes Gaussian-smoothed session trend splines and aggregate session metrics
 * outside the 60 fps canvas render loop.
 */
export function buildTrendSplineCache(
  points: readonly SyntropyTrendPoint[]
): SyntropyTrendCache {
  const n = points.length;
  if (n === 0) {
    return {
      count: 0,
      times: new Float64Array(0),
      synSmooth: new Float64Array(0),
      netSmooth: new Float64Array(0),
      tMin: 0,
      tMax: 0,
      stats: {
        sampleCount: 0,
        meanSyn: null,
        peakSyn: null,
        meanNet: null,
        attractorSamples: 0,
        timeInAttractorPct: 0
      }
    };
  }

  const times = new Float64Array(n);
  const synRaw = new Float64Array(n);
  const netRaw = new Float64Array(n);

  let sumSyn = 0;
  let peakSyn = -Infinity;
  let sumNet = 0;
  let attractorSamples = 0;

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const syn = clamp(p.syn, 0, 100);
    const net = clamp(p.net, -100, 100);
    times[i] = p.t;
    synRaw[i] = syn;
    netRaw[i] = net;
    sumSyn += syn;
    if (syn > peakSyn) peakSyn = syn;
    sumNet += net;
    if (p.regime === 'SYNTROPIC_ATTRACTOR') attractorSamples++;
  }

  // Gentle display-only zero-phase Gaussian smoother (sigma = 1.2 samples = 2.4 s)
  const synSmooth = n >= 4 ? smoothGaussian1D(synRaw, 1.2) : synRaw;
  const netSmooth = n >= 4 ? smoothGaussian1D(netRaw, 1.2) : netRaw;

  const tMin = times[0];
  const tMax = Math.max(times[n - 1], tMin + 60_000);

  return {
    count: n,
    times,
    synSmooth,
    netSmooth,
    tMin,
    tMax,
    stats: {
      sampleCount: n,
      meanSyn: Number((sumSyn / n).toFixed(1)),
      peakSyn: Number(peakSyn.toFixed(1)),
      meanNet: Number((sumNet / n).toFixed(1)),
      attractorSamples,
      timeInAttractorPct: Math.round((attractorSamples / n) * 100)
    }
  };
}

/**
 * Binary search returning the nearest trend point to `targetT`.
 */
export function findNearestTrendPoint(
  points: readonly SyntropyTrendPoint[],
  targetT: number
): SyntropyTrendPoint | null {
  const n = points.length;
  if (n === 0 || !Number.isFinite(targetT)) return null;
  if (n === 1) return points[0];
  if (targetT <= points[0].t) return points[0];
  if (targetT >= points[n - 1].t) return points[n - 1];

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= targetT) lo = mid;
    else hi = mid;
  }

  return Math.abs(points[lo].t - targetT) <= Math.abs(points[hi].t - targetT)
    ? points[lo]
    : points[hi];
}

/**
 * Computes settled 15 s rolling average values for snapshot capture.
 */
export function computeSettledSnapshotValues(
  rawSamples: readonly SyntropyRawSample[],
  fallback: { syn: number; net: number; a1: number; a2: number; se: number },
  settledCapture: boolean
): SettledSnapshotValues {
  if (!settledCapture || rawSamples.length < 2) {
    return {
      syn: Number(clamp(fallback.syn, 0, 100).toFixed(1)),
      net: Number(clamp(fallback.net, -100, 100).toFixed(1)),
      a1: Number(Math.max(0, Number.isFinite(fallback.a1) ? fallback.a1 : 0).toFixed(2)),
      a2: Number(Math.max(0, Number.isFinite(fallback.a2) ? fallback.a2 : 0).toFixed(2)),
      se: Number(Math.max(0, Number.isFinite(fallback.se) ? fallback.se : 0).toFixed(2)),
      windowSec: 0
    };
  }

  let synSum = 0;
  let netSum = 0;
  let a1Sum = 0;
  let a2Sum = 0;
  let seSum = 0;
  let count = 0;
  let firstT = Infinity;
  let lastT = -Infinity;

  for (let i = 0; i < rawSamples.length; i++) {
    const s = rawSamples[i];
    if (!Number.isFinite(s.t) || !Number.isFinite(s.syn) || !Number.isFinite(s.net)) continue;
    synSum += clamp(s.syn, 0, 100);
    netSum += clamp(s.net, -100, 100);
    a1Sum += Number.isFinite(s.a1) ? Math.max(0, s.a1) : 0;
    a2Sum += Number.isFinite(s.a2) ? Math.max(0, s.a2) : 0;
    seSum += Number.isFinite(s.se) ? Math.max(0, s.se) : 0;
    if (s.t < firstT) firstT = s.t;
    if (s.t > lastT) lastT = s.t;
    count++;
  }

  if (count < 2) {
    return computeSettledSnapshotValues([], fallback, false);
  }

  return {
    syn: Number((synSum / count).toFixed(1)),
    net: Number((netSum / count).toFixed(1)),
    a1: Number((a1Sum / count).toFixed(2)),
    a2: Number((a2Sum / count).toFixed(2)),
    se: Number((seSum / count).toFixed(2)),
    windowSec: Math.max(1, Math.round((lastT - firstT) / 1000))
  };
}

/**
 * Safely parses and validates persisted Horizon snapshots from JSON storage.
 */
export function parseStoredSnapshots(
  rawJson: string | null,
  maxSnapshots: number = MAX_SNAPSHOTS
): SyntropyHorizonEntry[] {
  if (!rawJson) return [];
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];

    const out: SyntropyHorizonEntry[] = [];
    for (let i = 0; i < parsed.length && out.length < maxSnapshots; i++) {
      const item = parsed[i] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') continue;
      const ts = Number(item.timestamp);
      const syn = Number(item.syntropyIndex);
      const net = Number(item.netNegentropy);
      if (!Number.isFinite(ts) || ts <= 0 || !Number.isFinite(syn) || !Number.isFinite(net)) {
        continue;
      }
      const rawRegime = typeof item.regime === 'string' ? item.regime : 'BALANCED';
      const regime: SyntropyRegime = VALID_REGIMES.has(rawRegime)
        ? (rawRegime as SyntropyRegime)
        : 'BALANCED';
      const a1 = Number(item.alpha1);
      const a2 = Number(item.alpha2);
      const se = Number(item.sampEn);
      const win = Number(item.windowSec);

      out.push({
        id: typeof item.id === 'string' && item.id.length > 0 ? item.id : `${ts}-${i}`,
        timestamp: ts,
        syntropyIndex: Number(clamp(syn, 0, 100).toFixed(1)),
        netNegentropy: Number(clamp(net, -100, 100).toFixed(1)),
        alpha1: Number.isFinite(a1) ? Number(Math.max(0, a1).toFixed(2)) : 0,
        alpha2: Number.isFinite(a2) ? Number(Math.max(0, a2).toFixed(2)) : 0,
        sampEn: Number.isFinite(se) ? Number(Math.max(0, se).toFixed(2)) : 0,
        regime,
        windowSec: Number.isFinite(win) && win >= 0 ? Math.round(win) : 0,
        note: typeof item.note === 'string' && item.note.trim() ? item.note.trim().slice(0, 120) : undefined
      });
    }
    return out;
  } catch {
    return [];
  }
}

const csvEscape = (v: string): string => {
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Formats horizon snapshots as RFC-4180 CSV with formula-injection protection.
 */
export function formatSnapshotsCsv(snapshots: readonly SyntropyHorizonEntry[]): string {
  const header = 'timestamp,syntropyIndex,netNegentropy,alpha1,alpha2,sampEn,regime,windowSec,source,note';
  const rows = snapshots.map(s =>
    [
      Number.isFinite(s.timestamp) && s.timestamp >= -8.64e15 && s.timestamp <= 8.64e15
        ? new Date(s.timestamp).toISOString()
        : '',
      s.syntropyIndex,
      s.netNegentropy,
      s.alpha1,
      s.alpha2,
      s.sampEn,
      s.regime,
      s.windowSec ?? 0,
      s.ephemeral ? 'DEMO_UNSAVED' : 'HARDWARE',
      csvEscape(s.note ?? '')
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
