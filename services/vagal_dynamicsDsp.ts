/**
 * Pure DSP, unified Breath Pacer linkage, SQI/freshness/persistence gating,
 * and beat-stream diff utilities for the Vagal Brake & PRSA module (`vagal_dynamics`).
 *
 * Strictly zero DOM/window dependencies so every function runs cleanly in Node unit tests.
 */

import type { BreathPhase } from '../types.ts';
import type { DockedBreathSnapshot } from './breathSessionBridge.ts';

export const VAGAL_SIGNAL_STALE_MS = 8000;
export const VAGAL_SQI_ARTIFACT_LIMIT = 0.20;
export const VAGAL_WARMUP_BEATS = 15;

export interface BreathConfigInput {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

export interface PacerStateInput {
  phase: BreathPhase;
  progress: number;
  timeLeft: number;
  totalProgress: number;
}

export interface LinkedPacerState {
  /** Normalized position in [0, 1) across one full breath cycle (0 = start inhale, inhaleRatio = start exhale). */
  phase01: number;
  /** Fraction of breath cycle spent inhaling (including top hold), clamped to [0.2, 0.75]. */
  inhaleRatio: number;
  /** Effective breathing cadence in breaths/min. */
  rateBpm: number;
  /** True during exhale / empty hold braking window. */
  isExhale: boolean;
  /** Smooth 0..1 breath volume proxy. */
  volume01: number;
  /** Current phase label for HUD readout. */
  phaseLabel: string;
  /** Source of the unified Breath Pacer state. */
  source: 'PROPS' | 'BRIDGE';
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/**
 * Resolves the single unified Breath Pacer state from App props and/or `breathSessionBridge`.
 * Returns `null` when the unified Breath Pacer is stopped — `vagal_dynamics` never spawns
 * a duplicate internal pacer clock.
 */
export function resolveLinkedPacerState(params: {
  bridgeSnap: DockedBreathSnapshot | null;
  isPacerRunning?: boolean;
  pacerState?: PacerStateInput;
  breathConfig?: BreathConfigInput;
  fallbackCadenceBpm?: number;
  fallbackInhaleRatio?: number;
}): LinkedPacerState | null {
  const {
    bridgeSnap,
    isPacerRunning = false,
    pacerState,
    breathConfig,
    fallbackCadenceBpm = 6.0,
    fallbackInhaleRatio = 0.42
  } = params;

  const safeFallbackRate = clamp(fallbackCadenceBpm, 3.5, 12);
  const safeFallbackInhale = clamp(fallbackInhaleRatio, 0.2, 0.75);

  // 1. Prefer exact App pacerState + breathConfig when Standard pacer is active
  const bridgeNonStandard = Boolean(bridgeSnap && bridgeSnap.isRunning && bridgeSnap.mode !== 'STANDARD');
  if (!bridgeNonStandard && isPacerRunning && pacerState && breathConfig) {
    const inhale = Math.max(0, Number.isFinite(breathConfig.inhale) ? breathConfig.inhale : 0);
    const holdIn = Math.max(0, Number.isFinite(breathConfig.holdIn) ? breathConfig.holdIn : 0);
    const exhale = Math.max(0, Number.isFinite(breathConfig.exhale) ? breathConfig.exhale : 0);
    const holdOut = Math.max(0, Number.isFinite(breathConfig.holdOut) ? breathConfig.holdOut : 0);
    const cycleSec = inhale + holdIn + exhale + holdOut;

    if (cycleSec > 0.5) {
      const rateBpm = clamp(60 / cycleSec, 3.5, 15);
      const inhaleRatio = clamp((inhale + holdIn) / cycleSec, 0.2, 0.75);
      const rawTotal = Number.isFinite(pacerState.totalProgress) ? pacerState.totalProgress : 0;
      const phase01 = ((rawTotal % 1) + 1) % 1;
      const p = clamp(pacerState.progress, 0, 1);

      let volume01 = 0.5;
      if (pacerState.phase === 'Inhale') volume01 = 0.5 - 0.5 * Math.cos(Math.PI * p);
      else if (pacerState.phase === 'Hold (Full)') volume01 = 1.0;
      else if (pacerState.phase === 'Exhale') volume01 = 0.5 + 0.5 * Math.cos(Math.PI * p);
      else volume01 = 0.0;

      const isExhale = pacerState.phase === 'Exhale' || pacerState.phase === 'Hold (Empty)';
      return {
        phase01,
        inhaleRatio,
        rateBpm,
        isExhale,
        volume01,
        phaseLabel: pacerState.phase,
        source: 'PROPS'
      };
    }
  }

  // 2. Fall back to live breathSessionBridge snapshot (covers Breath Studio Standard, Composer, Caduceus, Retention)
  if (bridgeSnap && bridgeSnap.isRunning) {
    let rateBpm = 0;
    if (typeof bridgeSnap.rateBpm === 'number' && Number.isFinite(bridgeSnap.rateBpm) && bridgeSnap.rateBpm > 0) {
      rateBpm = bridgeSnap.rateBpm;
    } else {
      const m = /([\d.]+)\s*(?:\/m|br\/m|bpm)/i.exec(bridgeSnap.metaText || '');
      if (m) rateBpm = parseFloat(m[1]);
    }
    if (!(rateBpm >= 3.0 && rateBpm <= 20.0)) {
      rateBpm = safeFallbackRate;
    }

    const phaseLabel = bridgeSnap.phaseLabel || 'Breathing';
    const progress = clamp(bridgeSnap.progress, 0, 1);
    const orbScale = Number.isFinite(bridgeSnap.orbScale) ? bridgeSnap.orbScale : 0.65;
    const volume01 = clamp((orbScale - 0.30) / 0.70, 0, 1);

    const isHoldEmpty = /hold.*empty|empty|retention/i.test(phaseLabel);
    const isHoldFull = /hold.*full|full|top/i.test(phaseLabel);
    const isExhale = isHoldEmpty || /exhale|out|recover/i.test(phaseLabel);

    let phase01: number;
    if (isHoldFull) {
      phase01 = safeFallbackInhale;
    } else if (isHoldEmpty) {
      phase01 = 0.995;
    } else if (isExhale) {
      phase01 = safeFallbackInhale + progress * (1 - safeFallbackInhale);
    } else {
      phase01 = progress * safeFallbackInhale;
    }

    return {
      phase01: ((phase01 % 1) + 1) % 1,
      inhaleRatio: safeFallbackInhale,
      rateBpm: clamp(rateBpm, 3.5, 15),
      isExhale,
      volume01,
      phaseLabel,
      source: 'BRIDGE'
    };
  }

  return null;
}

/**
 * Pure, side-effect-free beat-arrival delta counter for rolling RR arrays (e.g. 300-beat cap).
 * Safe under React 18 StrictMode double-invocations when callers store state in effects.
 */
export function countNewBeats(prev: readonly number[], cur: readonly number[]): number {
  const np = prev.length;
  const nc = cur.length;
  if (nc === 0) return 0;
  if (prev === cur) return 0;
  if (np === 0) return nc;

  // Growing buffer with matching prefix tail
  if (nc > np && Math.abs(cur[np - 1] - prev[np - 1]) < 1e-6) {
    return nc - np;
  }

  // Buffer reset / reconnect (significant shrink)
  if (nc < np - 5) {
    return nc;
  }

  // Sliding fixed-capacity buffer: match the last k beats of `prev` inside `cur`
  const k = Math.min(4, np, nc);
  let found = -1;
  for (let j = nc - 1; j >= k - 1; j--) {
    let ok = true;
    for (let m = 0; m < k; m++) {
      if (Math.abs(cur[j - (k - 1) + m] - prev[np - k + m]) > 1e-4) {
        ok = false;
        break;
      }
    }
    if (ok) {
      found = j;
      break;
    }
  }

  if (found >= 0) {
    return nc - 1 - found;
  }
  return nc !== np ? Math.max(0, nc - np) : 1;
}

export interface VagalGateInput {
  beatCount: number;
  isSimulating?: boolean;
  isConnected?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  elapsedSinceLastBeatMs?: number;
}

export interface VagalGateState {
  /** True when SQI gate triggers (>20% beat artifacts or epoch rejected). */
  signalNoisy: boolean;
  /** True when live beat feed has stalled longer than VAGAL_SIGNAL_STALE_MS. */
  isSignalStale: boolean;
  /** True when beat buffer has enough beats for live brake telemetry and feed is fresh. */
  hasFreshSignal: boolean;
  /** True while waiting for initial warmup beats (< VAGAL_WARMUP_BEATS). */
  isWarmingUp: boolean;
  /** 0..100 warmup progress toward baseline capture. */
  warmupPct: number;
  /** True when catches/streaks may be scored cleanly without artifact distortion. */
  canScoreCatch: boolean;
  /**
   * True ONLY when real hardware is connected (never simulating, never disconnected),
   * feed is fresh, and SQI is clean. Gates all localStorage PRs & Coherence Memory saves.
   */
  canPersistHardware: boolean;
  /** Accurate telemetry provenance tag (never 'MEASURED' during simulation or disconnected state). */
  liveProvenance: 'MEASURED' | 'MODEL';
}

export function evaluateVagalGate(input: VagalGateInput): VagalGateState {
  const {
    beatCount,
    isSimulating = false,
    isConnected,
    epochRejected = false,
    artifactRate = 0,
    elapsedSinceLastBeatMs = 0
  } = input;

  const safeArtifact = Number.isFinite(artifactRate) ? Math.max(0, artifactRate) : 0;
  const signalNoisy = Boolean(epochRejected) || safeArtifact > VAGAL_SQI_ARTIFACT_LIMIT;
  const isSignalStale = beatCount > 0 && elapsedSinceLastBeatMs > VAGAL_SIGNAL_STALE_MS;
  const hasFreshSignal = beatCount >= 5 && !isSignalStale;
  const isWarmingUp = beatCount < VAGAL_WARMUP_BEATS;
  const warmupPct = Math.max(0, Math.min(100, Math.round((beatCount / VAGAL_WARMUP_BEATS) * 100)));

  const isHardwareLive = !isSimulating && isConnected !== false;
  const canScoreCatch = hasFreshSignal && !signalNoisy;
  const canPersistHardware = isHardwareLive && hasFreshSignal && !signalNoisy;
  const liveProvenance: 'MEASURED' | 'MODEL' = isHardwareLive ? 'MEASURED' : 'MODEL';

  return {
    signalNoisy,
    isSignalStale,
    hasFreshSignal,
    isWarmingUp,
    warmupPct,
    canScoreCatch,
    canPersistHardware,
    liveProvenance
  };
}

/**
 * Ectopic-guarded RMSSD over a cleaned beat-to-beat RR window.
 * Filters single-beat premature/missed-beat jumps (>1.55x or <0.60x local 5-beat median)
 * while preserving 100% of deep slow-paced RSA oscillations.
 */
export function computeArtifactSafeRmssd(rr: readonly number[]): number {
  const n = rr.length;
  if (n < 3) return 0;

  const valid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = rr[i];
    if (!Number.isFinite(r) || r < 300 || r > 2000) continue;
    const winStart = Math.max(0, Math.min(Math.max(0, n - 5), i - 2));
    const winEnd = Math.min(n, winStart + 5);
    const neighbors: number[] = [];
    for (let j = winStart; j < winEnd; j++) {
      if (j !== i && Number.isFinite(rr[j]) && rr[j] >= 300 && rr[j] <= 2000) {
        neighbors.push(rr[j]);
      }
    }
    if (neighbors.length < 2) {
      valid[i] = 1;
      continue;
    }
    neighbors.sort((a, b) => a - b);
    const mid = Math.floor(neighbors.length / 2);
    const localMed =
      neighbors.length % 2 ? neighbors[mid] : (neighbors[mid - 1] + neighbors[mid]) * 0.5;
    if (r <= localMed * 1.55 && r >= localMed * 0.60) {
      valid[i] = 1;
    }
  }

  let sumSq = 0;
  let pairs = 0;
  for (let i = 1; i < n; i++) {
    if (valid[i] && valid[i - 1]) {
      const d = rr[i] - rr[i - 1];
      sumSq += d * d;
      pairs++;
    }
  }
  return pairs >= 2 ? Math.sqrt(sumSq / pairs) : 0;
}

/**
 * Resolves the effective breath rate and its source priority:
 *  1. Unified Breath Pacer (when running)
 *  2. Polar H10 Chest ACC mechanical respiration (when active and in physiological 3..30 br/min range)
 *  3. Beat-to-beat RSA cycle median breath rate
 */
export function resolveBreathRateSource(params: {
  linkedPacer: LinkedPacerState | null;
  chestRespBpm?: number;
  isAccActive?: boolean;
  rsaBreathRateBpm: number;
}): {
  breathRateBpm: number;
  source: 'PACER' | 'CHEST_ACC' | 'RSA' | 'NONE';
} {
  const { linkedPacer, chestRespBpm = 0, isAccActive = false, rsaBreathRateBpm } = params;

  if (linkedPacer && linkedPacer.rateBpm >= 3.0 && linkedPacer.rateBpm <= 20.0) {
    return { breathRateBpm: linkedPacer.rateBpm, source: 'PACER' };
  }
  if (isAccActive && Number.isFinite(chestRespBpm) && chestRespBpm >= 3.0 && chestRespBpm <= 30.0) {
    return { breathRateBpm: chestRespBpm, source: 'CHEST_ACC' };
  }
  if (Number.isFinite(rsaBreathRateBpm) && rsaBreathRateBpm >= 3.0 && rsaBreathRateBpm <= 30.0) {
    return { breathRateBpm: rsaBreathRateBpm, source: 'RSA' };
  }
  return { breathRateBpm: 0, source: 'NONE' };
}
