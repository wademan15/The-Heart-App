/**
 * Pure DSP, Transform Caching, Warmup/Freshness, SQI Gating, Honest Provenance,
 * Lock Hysteresis & Real-Hardware-Only Persistence Helpers for `heart_dna`.
 *
 * Strictly DOM/React-free so every calculation is deterministic and directly
 * verifiable in Node unit tests (`node --experimental-strip-types --test`).
 */

export const HEART_DNA_PHI = 1.61803398875;
export const HEART_DNA_CONTROL_RATIOS = [1.3, 1.85, 2.3] as const;
export const HEART_DNA_RUNG_COUNT = 22;
export const HEART_DNA_RUNG_F_MIN = 0.03;
export const HEART_DNA_RUNG_F_MAX = 0.45;
export const HEART_DNA_PSD_F_MIN = 0.01;
export const HEART_DNA_PSD_F_MAX = 0.50;
export const HEART_DNA_PSD_DB_MIN = -5;
export const HEART_DNA_PSD_DB_MAX = 25;
export const HEART_DNA_TREND_WINDOW_S = 300;
export const HEART_DNA_TREND_SAMPLE_MS = 2000;
export const HEART_DNA_SIGNAL_STALE_MS = 8000;
export const HEART_DNA_ARTIFACT_GATE_RATE = 0.20;
export const HEART_DNA_MIN_SPECTRUM_BINS = 10;
export const HEART_DNA_MIN_FUNDAMENTAL_HZ = 0.02;
export const HEART_DNA_LOCK_ENTER = 60;
export const HEART_DNA_LOCK_EXIT = 48;
export const HEART_DNA_LOCK_CONFIRM_TICKS = 2;
export const HEART_DNA_MIN_LOCK_SNR = 3.0;

export type HeartDnaProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';
export type HeartDnaMetricKind = 'DIRECT_SPECTRAL' | 'STATISTICAL_MODEL' | 'EXPLORATORY_CONSTRUCT';
export type HeartDnaDataSource = 'POLAR_H10_LIVE' | 'SIMULATOR' | 'UNVERIFIED_STREAM';
export type HeartDnaReadinessState = 'WAITING' | 'WARMUP' | 'STALE' | 'SQI_GATED' | 'READY';
export type HeartDnaRungCategory = 'FUNDAMENTAL' | 'INTEGER' | 'PHI';

export interface SpectrumBinLike {
  f: number;
  p: number;
}

export interface CepstrumPointLike {
  q: number;
  a: number;
}

export interface HeartDnaTrendSample {
  t: number; // seconds (epoch / 1000)
  integer: number;
  phi: number;
  control: number;
  coupling: number;
}

export interface HeartDnaSnapshot {
  timestamp: string;
  dataSource: HeartDnaDataSource;
  sqiClean: boolean;
  fundamentalHz: number;
  integerLock: number;
  phiLock: number;
  controlLock: number;
  phiAdvantage: number;
  phiZScore: number;
  phiPValue: number;
  couplingIndex: number;
  fundamentalSnr: number;
  peakPowerFraction: number;
  measuredPhiRatio: number;
  peakQuefrency: number;
  coherence: number;
  dominantMode: string;
  confidence: string;
}

export interface VoiceFoldResult {
  voiceF0Hz: number;
  subHz: number;
  sub2Hz: number;
  octaves: number;
  centsOff: number | null;
  matchPct: number | null;
}

export interface SpectralPlotCache {
  count: number;
  freqs: Float32Array;
  linVals: Float32Array;
  logVals: Float32Array;
  maxLin: number;
}

export interface CepstrumPlotCache {
  count: number;
  quefrencies: Float32Array;
  amplitudes: Float32Array;
  maxQ: number;
}

export interface HarmonicMarkerSpec {
  id: 'f0' | 'int2' | 'int3' | 'phi1' | 'phi2' | 'ctl0' | 'ctl1' | 'ctl2';
  f: number;
  category: 'FUNDAMENTAL' | 'INTEGER' | 'PHI' | 'CONTROL';
  priority: number;
}

export interface LabelLayoutInput {
  id: string;
  x: number;
  priority: number;
}

export interface LabelLayoutPlacement {
  id: string;
  x: number;
  tier: 0 | 1;
  visible: boolean;
}

export interface HeartDnaSqiGate {
  gated: boolean;
  reason: 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT';
  artifactPct: number;
}

export interface HeartDnaReadiness {
  state: HeartDnaReadinessState;
  isReady: boolean;
  hasSignal: boolean;
  isStale: boolean;
  warmupPct: number;
}

export interface HeartDnaLockState {
  locked: boolean;
  pendingTicks: number;
  streakSec: number;
  longestStreakSec: number;
}

export const INITIAL_HEART_DNA_LOCK_STATE: HeartDnaLockState = {
  locked: false,
  pendingTicks: 0,
  streakSec: 0,
  longestStreakSec: 0
};

export interface HeartDnaPersonalRecords {
  bestCoupling: number;
  bestIntegerLock: number;
  bestPhiLock: number;
  longestStreakSec: number;
  bestFundamentalSnr: number;
  updatedAt: number;
}

export const EMPTY_HEART_DNA_RECORDS: HeartDnaPersonalRecords = {
  bestCoupling: 0,
  bestIntegerLock: 0,
  bestPhiLock: 0,
  longestStreakSec: 0,
  bestFundamentalSnr: 0,
  updatedAt: 0
};

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/**
 * Computes median PSD noise floor across [0.03, 0.45] Hz, preferring an explicit
 * positive floor from upstream DSP when available.
 */
export function computeSpectralNoiseFloor(
  spectrum: readonly SpectrumBinLike[],
  explicitFloor?: number
): number {
  if (typeof explicitFloor === 'number' && Number.isFinite(explicitFloor) && explicitFloor > 0) {
    return Math.max(1e-9, explicitFloor);
  }
  if (!spectrum || spectrum.length === 0) return 1e-9;

  const vals: number[] = [];
  for (let i = 0; i < spectrum.length; i++) {
    const pt = spectrum[i];
    if (
      pt &&
      Number.isFinite(pt.f) &&
      Number.isFinite(pt.p) &&
      pt.f >= HEART_DNA_RUNG_F_MIN &&
      pt.f <= HEART_DNA_RUNG_F_MAX &&
      pt.p > 0
    ) {
      vals.push(pt.p);
    }
  }
  if (vals.length === 0) return 1e-9;
  vals.sort((a, b) => a - b);
  return Math.max(1e-9, vals[Math.floor(vals.length / 2)]);
}

/**
 * Maps live PSD bins onto the 3D helix rungs (one rung per equal frequency slice
 * from 0.03 Hz bottom to 0.45 Hz top, log-SNR normalized 0..1).
 */
export function computeRungLevels(
  spectrum: readonly SpectrumBinLike[],
  noiseFloor: number,
  rungCount = HEART_DNA_RUNG_COUNT
): number[] {
  const count = Math.max(1, Math.floor(rungCount));
  const levels = new Array<number>(count).fill(0);
  if (!spectrum || spectrum.length < 4) return levels;

  const step = (HEART_DNA_RUNG_F_MAX - HEART_DNA_RUNG_F_MIN) / count;
  const floor = Math.max(1e-9, Number.isFinite(noiseFloor) ? noiseFloor : 1e-9);

  for (let i = 0; i < count; i++) {
    const lo = HEART_DNA_RUNG_F_MIN + i * step;
    const hi = lo + step;
    let maxP = 0;
    for (let j = 0; j < spectrum.length; j++) {
      const pt = spectrum[j];
      if (!pt || !Number.isFinite(pt.f) || !Number.isFinite(pt.p)) continue;
      if (pt.f >= lo && pt.f < hi && pt.p > maxP) {
        maxP = pt.p;
      }
    }
    levels[i] = clamp(Math.log10(Math.max(maxP, 1e-12) / floor) / 1.3, 0, 1);
  }
  return levels;
}

/** Maps a frequency (Hz) to its helix rung index, or -1 if out of [0.03, 0.45) Hz. */
export function rungIndexForFreq(freqHz: number, rungCount = HEART_DNA_RUNG_COUNT): number {
  if (!Number.isFinite(freqHz) || freqHz < HEART_DNA_RUNG_F_MIN || freqHz >= HEART_DNA_RUNG_F_MAX) {
    return -1;
  }
  const idx = Math.floor(
    ((freqHz - HEART_DNA_RUNG_F_MIN) / (HEART_DNA_RUNG_F_MAX - HEART_DNA_RUNG_F_MIN)) * rungCount
  );
  return Math.max(0, Math.min(rungCount - 1, idx));
}

/**
 * Computes rung category markers for f0, integer overtones (2f0, 3f0),
 * and exploratory golden-ratio cascade targets (Phi*f0, Phi^2*f0).
 * Priority order: FUNDAMENTAL > INTEGER > PHI so f0 is never overwritten.
 */
export function computeMarkerRungMap(
  fundamentalHz: number,
  rungCount = HEART_DNA_RUNG_COUNT
): Map<number, HeartDnaRungCategory> {
  const map = new Map<number, HeartDnaRungCategory>();
  if (!Number.isFinite(fundamentalHz) || fundamentalHz <= HEART_DNA_RUNG_F_MIN) {
    return map;
  }

  const put = (f: number, cat: HeartDnaRungCategory) => {
    const idx = rungIndexForFreq(f, rungCount);
    if (idx >= 0 && !map.has(idx)) {
      map.set(idx, cat);
    }
  };

  put(fundamentalHz, 'FUNDAMENTAL');
  put(fundamentalHz * 2, 'INTEGER');
  put(fundamentalHz * 3, 'INTEGER');
  put(fundamentalHz * HEART_DNA_PHI, 'PHI');
  put(fundamentalHz * HEART_DNA_PHI * HEART_DNA_PHI, 'PHI');
  return map;
}

/**
 * Precomputes typed-array spectral buffers (0.01..0.50 Hz, both linear and dB)
 * once per incoming spectrum update so the 60 fps canvas loop performs zero log10 work.
 */
export function prepareSpectralPlotCache(
  spectrum: readonly SpectrumBinLike[],
  noiseFloor: number,
  dbMin = HEART_DNA_PSD_DB_MIN,
  dbMax = HEART_DNA_PSD_DB_MAX
): SpectralPlotCache {
  if (!spectrum || spectrum.length === 0) {
    return {
      count: 0,
      freqs: new Float32Array(0),
      linVals: new Float32Array(0),
      logVals: new Float32Array(0),
      maxLin: 0
    };
  }

  let cnt = 0;
  for (let i = 0; i < spectrum.length; i++) {
    const pt = spectrum[i];
    if (
      pt &&
      Number.isFinite(pt.f) &&
      Number.isFinite(pt.p) &&
      pt.f >= HEART_DNA_PSD_F_MIN &&
      pt.f <= HEART_DNA_PSD_F_MAX
    ) {
      cnt++;
    }
  }

  if (cnt === 0) {
    return {
      count: 0,
      freqs: new Float32Array(0),
      linVals: new Float32Array(0),
      logVals: new Float32Array(0),
      maxLin: 0
    };
  }

  const freqs = new Float32Array(cnt);
  const linVals = new Float32Array(cnt);
  const logVals = new Float32Array(cnt);
  const floor = Math.max(1e-9, Number.isFinite(noiseFloor) ? noiseFloor : 1e-9);

  let k = 0;
  let maxLin = 0;
  for (let i = 0; i < spectrum.length; i++) {
    const pt = spectrum[i];
    if (
      !pt ||
      !Number.isFinite(pt.f) ||
      !Number.isFinite(pt.p) ||
      pt.f < HEART_DNA_PSD_F_MIN ||
      pt.f > HEART_DNA_PSD_F_MAX
    ) {
      continue;
    }
    const lin = Math.max(0, pt.p);
    const db = 10 * Math.log10(Math.max(lin, 1e-12) / floor);
    freqs[k] = pt.f;
    linVals[k] = lin;
    logVals[k] = clamp(db, dbMin, dbMax);
    if (lin > maxLin) maxLin = lin;
    k++;
  }

  return { count: cnt, freqs, linVals, logVals, maxLin };
}

/**
 * Precomputes typed-array cepstrum buffers once per update outside the 60 fps draw loop.
 */
export function prepareCepstrumPlotCache(
  graphData: readonly CepstrumPointLike[] | undefined
): CepstrumPlotCache {
  if (!graphData || graphData.length === 0) {
    return {
      count: 0,
      quefrencies: new Float32Array(0),
      amplitudes: new Float32Array(0),
      maxQ: 1
    };
  }

  let cnt = 0;
  for (let i = 0; i < graphData.length; i++) {
    const pt = graphData[i];
    if (pt && Number.isFinite(pt.q) && Number.isFinite(pt.a)) cnt++;
  }

  if (cnt === 0) {
    return {
      count: 0,
      quefrencies: new Float32Array(0),
      amplitudes: new Float32Array(0),
      maxQ: 1
    };
  }

  const quefrencies = new Float32Array(cnt);
  const amplitudes = new Float32Array(cnt);
  let k = 0;
  let maxQ = 1;
  for (let i = 0; i < graphData.length; i++) {
    const pt = graphData[i];
    if (!pt || !Number.isFinite(pt.q) || !Number.isFinite(pt.a)) continue;
    const q = Math.max(0, pt.q);
    quefrencies[k] = q;
    amplitudes[k] = Math.max(0, pt.a);
    if (q > maxQ) maxQ = q;
    k++;
  }

  return { count: cnt, quefrencies, amplitudes, maxQ };
}

/**
 * Exploratory aesthetic octave-folding of a vocal fundamental (Hz) into the
 * HRV band (~0.075..0.16 Hz) and pitch alignment relative to cardiac f0.
 * Not a biophysical resonance measurement.
 */
export function foldVoiceIntoHrvBand(
  voiceF0Hz: number,
  heartF0Hz: number
): VoiceFoldResult | null {
  if (!Number.isFinite(voiceF0Hz) || voiceF0Hz < 60 || voiceF0Hz > 2000) return null;
  let subHz = voiceF0Hz;
  let octaves = 0;
  while (subHz > 0.16 && octaves < 16) {
    subHz *= 0.5;
    octaves++;
  }
  const sub2Hz = subHz * 2;
  let centsOff: number | null = null;
  let matchPct: number | null = null;
  if (Number.isFinite(heartF0Hz) && heartF0Hz > HEART_DNA_RUNG_F_MIN) {
    const rawCents = 1200 * Math.log2(subHz / heartF0Hz);
    const wrapped = ((((rawCents + 600) % 1200) + 1200) % 1200) - 600;
    centsOff = Math.round(wrapped);
    matchPct = Math.round(Math.max(0, 100 - Math.abs(wrapped) / 3));
  }
  return { voiceF0Hz, subHz, sub2Hz, octaves, centsOff, matchPct };
}

/**
 * Returns all in-band (<= 0.49 Hz) harmonic markers (fundamental, integer overtones,
 * exploratory Phi targets, and control ratios) for spectrum rendering.
 */
export function computeHarmonicMarkers(fundamentalHz: number): HarmonicMarkerSpec[] {
  if (!Number.isFinite(fundamentalHz) || fundamentalHz <= HEART_DNA_RUNG_F_MIN) {
    return [];
  }
  const raw: HarmonicMarkerSpec[] = [
    { id: 'f0', f: fundamentalHz, category: 'FUNDAMENTAL', priority: 5 },
    { id: 'int2', f: fundamentalHz * 2, category: 'INTEGER', priority: 4 },
    { id: 'int3', f: fundamentalHz * 3, category: 'INTEGER', priority: 3 },
    { id: 'phi1', f: fundamentalHz * HEART_DNA_PHI, category: 'PHI', priority: 4 },
    { id: 'phi2', f: fundamentalHz * HEART_DNA_PHI * HEART_DNA_PHI, category: 'PHI', priority: 3 },
    ...HEART_DNA_CONTROL_RATIOS.map((r, i) => ({
      id: `ctl${i}` as 'ctl0' | 'ctl1' | 'ctl2',
      f: fundamentalHz * r,
      category: 'CONTROL' as const,
      priority: 1
    }))
  ];
  return raw.filter(m => m.f <= 0.49);
}

/**
 * Deterministic 2-tier non-overlapping horizontal label layout for canvas markers.
 * Higher-priority labels place first on tier 0; conflicting labels step to tier 1,
 * and hide gracefully if both tiers collide on ultra-narrow viewports.
 */
export function layoutNonOverlappingLabels(
  items: readonly LabelLayoutInput[],
  minGapPx = 30
): LabelLayoutPlacement[] {
  const sorted = [...items].sort((a, b) => b.priority - a.priority || a.x - b.x);
  const tier0Xs: number[] = [];
  const tier1Xs: number[] = [];
  const placed = new Map<string, LabelLayoutPlacement>();

  const fits = (xs: number[], x: number) => xs.every(px => Math.abs(px - x) >= minGapPx);

  for (const item of sorted) {
    if (fits(tier0Xs, item.x)) {
      tier0Xs.push(item.x);
      placed.set(item.id, { id: item.id, x: item.x, tier: 0, visible: true });
    } else if (fits(tier1Xs, item.x)) {
      tier1Xs.push(item.x);
      placed.set(item.id, { id: item.id, x: item.x, tier: 1, visible: true });
    } else {
      placed.set(item.id, { id: item.id, x: item.x, tier: 0, visible: false });
    }
  }

  return items.map(it => placed.get(it.id) ?? { id: it.id, x: it.x, tier: 0, visible: false });
}

/**
 * Evaluates Signal Quality Index (SQI) gating from upstream sanitizer telemetry.
 * Gates when `epochRejected` is true OR `artifactRate > 0.20` (strictly > 20%).
 */
export function evaluateHeartDnaSqiGate(input: {
  epochRejected?: boolean;
  artifactRate?: number;
}): HeartDnaSqiGate {
  const rate =
    typeof input.artifactRate === 'number' && Number.isFinite(input.artifactRate)
      ? clamp(input.artifactRate, 0, 1)
      : 0;
  const artifactPct = Math.round(rate * 100);

  if (input.epochRejected) {
    return { gated: true, reason: 'EPOCH_REJECTED', artifactPct };
  }
  if (rate > HEART_DNA_ARTIFACT_GATE_RATE) {
    return { gated: true, reason: 'HIGH_ARTIFACT', artifactPct };
  }
  return { gated: false, reason: 'NONE', artifactPct };
}

/**
 * Explicit warmup, staleness, and readiness classifier so the UI never displays
 * misleading zeros before the HRV spectrum settles or after a stalled feed.
 */
export function evaluateHeartDnaReadiness(input: {
  spectrumCount: number;
  fundamentalHz: number;
  dominantMode: string;
  lastFreshMs: number;
  nowMs: number;
  sqiGated: boolean;
  staleMs?: number;
}): HeartDnaReadiness {
  const staleThreshold = input.staleMs ?? HEART_DNA_SIGNAL_STALE_MS;
  const count = Math.max(0, Math.floor(Number.isFinite(input.spectrumCount) ? input.spectrumCount : 0));
  const f0Valid =
    Number.isFinite(input.fundamentalHz) && input.fundamentalHz > HEART_DNA_MIN_FUNDAMENTAL_HZ;

  if (count === 0) {
    return {
      state: 'WAITING',
      isReady: false,
      hasSignal: false,
      isStale: false,
      warmupPct: 0
    };
  }

  const isStale =
    input.lastFreshMs > 0 &&
    Number.isFinite(input.nowMs) &&
    input.nowMs - input.lastFreshMs > staleThreshold;

  const binPct = Math.min(100, Math.round((count / HEART_DNA_MIN_SPECTRUM_BINS) * 100));
  const isCalibrating =
    input.dominantMode === 'CALIBRATING' || count < HEART_DNA_MIN_SPECTRUM_BINS || !f0Valid;

  if (isStale) {
    return {
      state: 'STALE',
      isReady: false,
      hasSignal: false,
      isStale: true,
      warmupPct: isCalibrating ? Math.min(95, binPct) : 100
    };
  }

  if (isCalibrating) {
    return {
      state: 'WARMUP',
      isReady: false,
      hasSignal: true,
      isStale: false,
      warmupPct: f0Valid ? Math.min(95, binPct) : Math.min(85, binPct)
    };
  }

  if (input.sqiGated) {
    return {
      state: 'SQI_GATED',
      isReady: false,
      hasSignal: true,
      isStale: false,
      warmupPct: 100
    };
  }

  return {
    state: 'READY',
    isReady: true,
    hasSignal: true,
    isStale: false,
    warmupPct: 100
  };
}

/**
 * Honest provenance resolver for all `heart_dna` metrics:
 * - Exploratory constructs (Conformational Coupling Index, Phi Cascade Lock,
 *   3D Helix visual metaphor, 7-Band Chakra mapping, Voice Octave-Fold) are
 *   ALWAYS `EXPLORATORY`, even on live Polar H10 hardware.
 * - Statistical null tests (199x surrogate ensemble) are ALWAYS `MODEL`.
 * - Direct HRV FFT / cepstral metrics are `MEASURED` ONLY when live hardware is
 *   connected (`isConnected === true`) and NOT simulating (`isSimulating === false`).
 */
export function resolveHeartDnaProvenance(
  kind: HeartDnaMetricKind,
  opts: { isConnected: boolean; isSimulating: boolean }
): HeartDnaProvenance {
  if (kind === 'EXPLORATORY_CONSTRUCT') return 'EXPLORATORY';
  if (kind === 'STATISTICAL_MODEL') return 'MODEL';
  if (opts.isSimulating || !opts.isConnected) return 'MODEL';
  return 'MEASURED';
}

export function resolveHeartDnaSourceTag(opts: {
  isConnected: boolean;
  isSimulating: boolean;
}): HeartDnaDataSource {
  if (opts.isSimulating) return 'SIMULATOR';
  if (opts.isConnected) return 'POLAR_H10_LIVE';
  return 'UNVERIFIED_STREAM';
}

/**
 * Hysteresis lock state machine for sustained coherent harmonic-braid tracking.
 * Requires `HEART_DNA_LOCK_CONFIRM_TICKS` consecutive ready ticks at
 * coupling >= 60 and fundamentalSnr >= 3.0 to enter lock, holds down to 48,
 * and unlocks immediately on SQI gate, warmup, or stale signal.
 */
export function stepHeartDnaLockHysteresis(
  prev: HeartDnaLockState,
  input: {
    isReady: boolean;
    sqiGated: boolean;
    couplingIndex: number;
    fundamentalSnr: number;
    dtSec?: number;
  }
): HeartDnaLockState {
  const stepSec = Math.max(0, Number.isFinite(input.dtSec ?? 2) ? (input.dtSec ?? 2) : 2);
  if (!input.isReady || input.sqiGated) {
    return {
      locked: false,
      pendingTicks: 0,
      streakSec: 0,
      longestStreakSec: prev.longestStreakSec
    };
  }

  const coupling = Number.isFinite(input.couplingIndex) ? input.couplingIndex : 0;
  const snr = Number.isFinite(input.fundamentalSnr) ? input.fundamentalSnr : 0;

  if (prev.locked) {
    if (coupling >= HEART_DNA_LOCK_EXIT && snr >= HEART_DNA_MIN_LOCK_SNR * 0.75) {
      const nextStreak = prev.streakSec + stepSec;
      return {
        locked: true,
        pendingTicks: 0,
        streakSec: nextStreak,
        longestStreakSec: Math.max(prev.longestStreakSec, nextStreak)
      };
    }
    return {
      locked: false,
      pendingTicks: 0,
      streakSec: 0,
      longestStreakSec: prev.longestStreakSec
    };
  }

  if (coupling >= HEART_DNA_LOCK_ENTER && snr >= HEART_DNA_MIN_LOCK_SNR) {
    const nextPending = prev.pendingTicks + 1;
    if (nextPending >= HEART_DNA_LOCK_CONFIRM_TICKS) {
      const initialStreak = stepSec;
      return {
        locked: true,
        pendingTicks: 0,
        streakSec: initialStreak,
        longestStreakSec: Math.max(prev.longestStreakSec, initialStreak)
      };
    }
    return {
      locked: false,
      pendingTicks: nextPending,
      streakSec: 0,
      longestStreakSec: prev.longestStreakSec
    };
  }

  return {
    locked: false,
    pendingTicks: 0,
    streakSec: 0,
    longestStreakSec: prev.longestStreakSec
  };
}

/**
 * Strict real-hardware-only persistence gate.
 * Returns true ONLY when connected to live hardware, not simulating,
 * warmed up & fresh, and clean of SQI artifacts.
 */
export function canPersistHeartDnaData(input: {
  isConnected: boolean;
  isSimulating: boolean;
  isReady: boolean;
  sqiGated: boolean;
}): boolean {
  return (
    input.isConnected === true &&
    input.isSimulating === false &&
    input.isReady === true &&
    input.sqiGated === false
  );
}

export function sanitizeHeartDnaRecords(raw: unknown): HeartDnaPersonalRecords {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_HEART_DNA_RECORDS };
  const r = raw as Partial<HeartDnaPersonalRecords>;
  return {
    bestCoupling: clamp(Number(r.bestCoupling ?? 0), 0, 100),
    bestIntegerLock: clamp(Number(r.bestIntegerLock ?? 0), 0, 100),
    bestPhiLock: clamp(Number(r.bestPhiLock ?? 0), 0, 100),
    longestStreakSec: Math.max(0, Number.isFinite(Number(r.longestStreakSec)) ? Number(r.longestStreakSec) : 0),
    bestFundamentalSnr: Math.max(0, Number.isFinite(Number(r.bestFundamentalSnr)) ? Number(r.bestFundamentalSnr) : 0),
    updatedAt: Math.max(0, Number.isFinite(Number(r.updatedAt)) ? Number(r.updatedAt) : 0)
  };
}

export function mergeHeartDnaRecords(
  current: HeartDnaPersonalRecords,
  sample: {
    couplingIndex: number;
    integerLock: number;
    phiLock: number;
    streakSec: number;
    fundamentalSnr: number;
    nowMs: number;
  },
  canPersist: boolean
): { records: HeartDnaPersonalRecords; changed: boolean } {
  if (!canPersist) {
    return { records: current, changed: false };
  }
  const c = clamp(sample.couplingIndex, 0, 100);
  const intL = clamp(sample.integerLock, 0, 100);
  const phiL = clamp(sample.phiLock, 0, 100);
  const streak = Math.max(0, Number.isFinite(sample.streakSec) ? sample.streakSec : 0);
  const snr = Math.max(0, Number.isFinite(sample.fundamentalSnr) ? sample.fundamentalSnr : 0);

  const next: HeartDnaPersonalRecords = {
    bestCoupling: Math.max(current.bestCoupling, Number(c.toFixed(1))),
    bestIntegerLock: Math.max(current.bestIntegerLock, Number(intL.toFixed(1))),
    bestPhiLock: Math.max(current.bestPhiLock, Number(phiL.toFixed(1))),
    longestStreakSec: Math.max(current.longestStreakSec, Math.floor(streak)),
    bestFundamentalSnr: Math.max(current.bestFundamentalSnr, Number(snr.toFixed(2))),
    updatedAt: current.updatedAt
  };

  const changed =
    next.bestCoupling > current.bestCoupling ||
    next.bestIntegerLock > current.bestIntegerLock ||
    next.bestPhiLock > current.bestPhiLock ||
    next.longestStreakSec > current.longestStreakSec ||
    next.bestFundamentalSnr > current.bestFundamentalSnr;

  if (changed) {
    next.updatedAt = Number.isFinite(sample.nowMs) ? sample.nowMs : Date.now();
  }
  return { records: changed ? next : current, changed };
}

/**
 * Pure rolling trend buffer updater: appends a validated sample and prunes
 * entries older than `windowSec` relative to the newest timestamp.
 */
export function appendHeartDnaTrendSample(
  prev: readonly HeartDnaTrendSample[],
  sample: HeartDnaTrendSample,
  windowSec = HEART_DNA_TREND_WINDOW_S
): HeartDnaTrendSample[] {
  if (
    !Number.isFinite(sample.t) ||
    !Number.isFinite(sample.integer) ||
    !Number.isFinite(sample.phi) ||
    !Number.isFinite(sample.control) ||
    !Number.isFinite(sample.coupling)
  ) {
    return [...prev];
  }
  const next = prev.filter(s => sample.t - s.t <= windowSec && s.t <= sample.t);
  next.push({
    t: sample.t,
    integer: clamp(sample.integer, 0, 100),
    phi: clamp(sample.phi, 0, 100),
    control: clamp(sample.control, 0, 100),
    coupling: clamp(sample.coupling, 0, 100)
  });
  return next;
}

/**
 * Serializes session snapshots into RFC-safe CSV with explicit provenance columns.
 */
export function serializeSnapshotsToCsv(snapshots: readonly HeartDnaSnapshot[]): string {
  if (!snapshots || snapshots.length === 0) return '';
  const cols: (keyof HeartDnaSnapshot)[] = [
    'timestamp',
    'dataSource',
    'sqiClean',
    'fundamentalHz',
    'integerLock',
    'phiLock',
    'controlLock',
    'phiAdvantage',
    'phiZScore',
    'phiPValue',
    'couplingIndex',
    'fundamentalSnr',
    'peakPowerFraction',
    'measuredPhiRatio',
    'peakQuefrency',
    'coherence',
    'dominantMode',
    'confidence'
  ];
  const escapeCell = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
    let s = String(val);
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s.trim())) {
      s = `'${s}`;
    }
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = cols.join(',');
  const rows = snapshots.map(snap => cols.map(c => escapeCell(snap[c])).join(','));
  return [header, ...rows].join('\n');
}
