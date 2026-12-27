/**
 * Pure Breath Studio & Pacer DSP / Protocol Utilities.
 * Zero browser/DOM dependencies so every estimator, ectopic gate, SQI rule,
 * Caduceus envelope, and persistence guard is deterministic and unit-testable in Node.
 */

import { earlyBeats, inSmoothSwing } from './beatSwing.ts';

export const PHI = 1.61803398875;
export const ARTIFACT_GATE_RATE = 0.20;
export const MIN_RR_MS = 300;
export const MAX_RR_MS = 2000;
export const ECTOPIC_REL_TOL = 0.25;
export const MIN_OSC_BEATS = 8;
export const MIN_OSC_WINDOW_SEC = 8;
export const MIN_RMSSD_BEATS = 10;
export const LEHRER_F_MIN = 0.005;
export const LEHRER_F_MAX = 0.40;
export const RF_ZONE_MIN_HZ = 0.075; // 4.5 br/m
export const RF_ZONE_MAX_HZ = 0.115; // 6.9 br/m

export type GoldenDirection = 'DOWN' | 'UP' | 'HOURGLASS';
export type GoldenIEMode = '1:1' | 'PHI';

export interface PacerBreathConfig {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

export interface CaduceusStep {
  idx: number;
  kind: 'BREATH' | 'STILL';
  inhaleSec: number;
  exhaleSec: number;
  stillSec: number;
  leg: 'DOWN' | 'STILL' | 'UP';
}

export interface OscPlusSessionRecord {
  ts: number;
  cadenceBpm: number;
  baselineRmssdMs: number;
  peakOscAmplitudeBpm: number;
  durationSec: number;
}

export interface CleanRrWindow {
  /** Chronological (oldest -> newest) range-gated RR intervals in ms */
  validRr: number[];
  /** Boolean mask aligned with validRr: true when beat deviates >25% from local 5-beat median */
  ectopicFlags: boolean[];
  /** Chronological ectopic-free RR intervals in ms */
  cleanRr: number[];
  /** Chronological ectopic-free instantaneous HR in bpm */
  cleanHrs: number[];
  validCount: number;
  ectopicCount: number;
  artifactRate: number;
  coveredSec: number;
}

export interface PacerBioStats {
  validBeatCount: number;
  cleanBeatCount: number;
  coveredSec: number;
  localArtifactRate: number;
  tailRmssdMs: number;
  liveOscAmpBpm: number;
  isOscWarmupReady: boolean;
  isRmssdWarmupReady: boolean;
  meanHrBpm: number;
}

export interface LehrerTachogramData {
  /** Uniform resampled instantaneous HR at fs Hz (oldest -> newest); empty when <3 clean beats */
  hrGrid: Float64Array;
  fs: number;
  durationSec: number;
  minHr: number;
  maxHr: number;
  cleanBeats: number;
  artifactRate: number;
}

export interface LehrerSpectrumSummary {
  freqs: Float32Array;
  powers: Float32Array;
  peakHz: number;
  peakBpm: number;
  maxPower: number;
  inRfZone: boolean;
}

export interface AutoPaceStepInput {
  meanCoh: number;
  prevMeanCoh: number;
  nudgeDir: 1 | -1;
  config: PacerBreathConfig;
  signalNoisy: boolean;
}

export interface AutoPaceStepResult {
  nextConfig: PacerBreathConfig | null;
  nextNudgeDir: 1 | -1;
  nextPrevMeanCoh: number;
  note: string;
}

export function roundHalf(v: number): number {
  return Math.round(v * 2) / 2;
}

export function roundQuarter(v: number): number {
  return Math.round(v * 4) / 4;
}

export function roundTenth(v: number): number {
  return Math.round(v * 10) / 10;
}

export function medianOfArray(vals: readonly number[]): number {
  if (vals.length === 0) return 0;
  const s = Array.from(vals).sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

export function percentileSorted(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(1, p)) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.min(sorted.length - 1, Math.ceil(idx));
  const frac = idx - lo;
  return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
}

/**
 * Extracts a chronological physiological RR window from the tail of `rr`,
 * range-gating to [300, 2000] ms and flagging isolated ectopic deviations >25%
 * relative to a local 5-beat rolling median (never deadlocking on steady HR shifts).
 */
export function extractCleanRrWindow(
  rr: readonly number[],
  targetSec = 30,
  minBeatsBeforeTimeStop = 12,
  maxBeats = 90
): CleanRrWindow {
  const validRr: number[] = [];
  let accSec = 0;

  for (let i = rr.length - 1; i >= 0 && validRr.length < maxBeats; i--) {
    const r = rr[i];
    if (!Number.isFinite(r) || r < MIN_RR_MS || r > MAX_RR_MS) continue;
    validRr.push(r);
    accSec += r / 1000;
    if (accSec >= targetSec && validRr.length >= minBeatsBeforeTimeStop) break;
  }
  validRr.reverse();

  const validCount = validRr.length;
  if (validCount === 0) {
    return {
      validRr: [],
      ectopicFlags: [],
      cleanRr: [],
      cleanHrs: [],
      validCount: 0,
      ectopicCount: 0,
      artifactRate: 0,
      coveredSec: 0
    };
  }

  const ectopicFlags = new Array<boolean>(validCount).fill(false);
  const cleanRr: number[] = [];
  const cleanHrs: number[] = [];
  let ectopicCount = 0;
  let cleanSec = 0;
  const early = earlyBeats(validRr);

  for (let i = 0; i < validCount; i++) {
    const start = Math.max(0, i - 2);
    const end = Math.min(validCount, i + 3);
    const locMed = medianOfArray(validRr.slice(start, end));
    const isEctopic =
      !(locMed > 0) ||
      early[i] === 1 ||
      (Math.abs(validRr[i] - locMed) / locMed > ECTOPIC_REL_TOL && !inSmoothSwing(validRr, i, locMed));
    ectopicFlags[i] = isEctopic;
    if (isEctopic) {
      ectopicCount += 1;
    } else {
      cleanRr.push(validRr[i]);
      cleanHrs.push(60000 / validRr[i]);
      cleanSec += validRr[i] / 1000;
    }
  }

  return {
    validRr,
    ectopicFlags,
    cleanRr,
    cleanHrs,
    validCount,
    ectopicCount,
    artifactRate: validCount > 0 ? ectopicCount / validCount : 0,
    coveredSec: cleanSec
  };
}

/**
 * Ectopic-gated tail RMSSD (ms) over up to the last 30 physiological beats.
 * Only sums successive differences between adjacent clean beats (never bridging
 * across an excluded ectopic interval) and requires >= 10 clean beats (>= 9 pairs).
 */
export function calcTailRmssdMs(rr: readonly number[]): number {
  const win = extractCleanRrWindow(rr, 45, 30, 30);
  if (win.cleanRr.length < MIN_RMSSD_BEATS) return 0;

  let sqSum = 0;
  let pairs = 0;
  for (let i = 1; i < win.validRr.length; i++) {
    if (!win.ectopicFlags[i] && !win.ectopicFlags[i - 1]) {
      const d = win.validRr[i] - win.validRr[i - 1];
      sqSum += d * d;
      pairs += 1;
    }
  }
  if (pairs < MIN_RMSSD_BEATS - 1) return 0;
  return Math.sqrt(sqSum / pairs);
}

/**
 * Cycle-adaptive Osc+ HR oscillation amplitude (bpm, p05-p95 of 3-beat median-filtered HR)
 * over at least 1.25 full breath cycles (clamped 12-30 s).
 * Rejects ectopic spikes and returns 0 during warmup (<8 clean beats or <8 s clean data).
 */
export function calcTailOscAmplitudeBpm(rr: readonly number[], cycleSec = 10): number {
  const safeCycle = Number.isFinite(cycleSec) && cycleSec > 0 ? cycleSec : 10;
  const targetSec = Math.max(12, Math.min(30, safeCycle * 1.25));
  const win = extractCleanRrWindow(rr, targetSec, 12, 90);
  if (win.cleanHrs.length < MIN_OSC_BEATS || win.coveredSec < MIN_OSC_WINDOW_SEC) {
    return 0;
  }

  const medHrs: number[] = win.cleanHrs.map((_, i) => {
    const s = Math.max(0, i - 1);
    const e = Math.min(win.cleanHrs.length, i + 2);
    return medianOfArray(win.cleanHrs.slice(s, e));
  });
  medHrs.sort((a, b) => a - b);
  const p05 = percentileSorted(medHrs, 0.05);
  const p95 = percentileSorted(medHrs, 0.95);
  return p95 > p05 ? p95 - p05 : 0;
}

/**
 * Computes all per-beat Pacer biofeedback stats outside the 60 fps canvas loop.
 */
export function computePacerBioStats(rr: readonly number[], cycleSec = 10): PacerBioStats {
  const safeCycle = Number.isFinite(cycleSec) && cycleSec > 0 ? cycleSec : 10;
  const targetSec = Math.max(12, Math.min(30, safeCycle * 1.25));
  const win = extractCleanRrWindow(rr, targetSec, 12, 90);
  const tailRmssdMs = calcTailRmssdMs(rr);
  const liveOscAmpBpm = calcTailOscAmplitudeBpm(rr, safeCycle);

  let meanHrBpm = 0;
  if (win.cleanHrs.length > 0) {
    let sum = 0;
    for (let i = 0; i < win.cleanHrs.length; i++) sum += win.cleanHrs[i];
    meanHrBpm = sum / win.cleanHrs.length;
  }

  return {
    validBeatCount: win.validCount,
    cleanBeatCount: win.cleanHrs.length,
    coveredSec: win.coveredSec,
    localArtifactRate: win.artifactRate,
    tailRmssdMs,
    liveOscAmpBpm,
    isOscWarmupReady: win.cleanHrs.length >= MIN_OSC_BEATS && win.coveredSec >= MIN_OSC_WINDOW_SEC,
    isRmssdWarmupReady: tailRmssdMs > 0,
    meanHrBpm
  };
}

/**
 * Builds an ectopic-gated, uniformly resampled (default 4 Hz) cardiotachometer grid
 * over the most recent `windowSec` seconds for superfluid 60 fps scrolling rendering.
 * Never lets an isolated ectopic spike blow up the Y-axis.
 */
export function buildLehrerTachogram(
  rr: readonly number[],
  windowSec = 30,
  fs = 4
): LehrerTachogramData {
  const safeWindow = Math.max(10, windowSec);
  const safeFs = Math.max(1, fs);
  const win = extractCleanRrWindow(rr, safeWindow + 2, 12, 120);

  if (win.cleanRr.length < 3) {
    return {
      hrGrid: new Float64Array(0),
      fs: safeFs,
      durationSec: 0,
      minHr: 50,
      maxHr: 90,
      cleanBeats: win.cleanRr.length,
      artifactRate: win.artifactRate
    };
  }

  // Assign physiological cumulative timestamps (newest beat at t = 0, older beats negative)
  // while keeping ectopic intervals in the time axis so clean beat timing stays exact.
  const pts: { t: number; hr: number }[] = [];
  let acc = 0;
  for (let i = win.validRr.length - 1; i >= 0; i--) {
    const r = win.validRr[i];
    if (!win.ectopicFlags[i]) {
      pts.push({ t: -acc, hr: 60000 / r });
    }
    acc += r / 1000;
    if (acc > safeWindow + 1.5 && pts.length >= 4) break;
  }
  pts.reverse();

  if (pts.length < 3) {
    return {
      hrGrid: new Float64Array(0),
      fs: safeFs,
      durationSec: 0,
      minHr: 50,
      maxHr: 90,
      cleanBeats: pts.length,
      artifactRate: win.artifactRate
    };
  }

  const oldestT = pts[0].t;
  const newestT = pts[pts.length - 1].t;
  const spanSec = Math.min(safeWindow, Math.max(0.5, newestT - oldestT));
  const stepSec = 1 / safeFs;
  const nGrid = Math.max(2, Math.floor(spanSec * safeFs) + 1);
  const hrGrid = new Float64Array(nGrid);

  let minHr = Infinity;
  let maxHr = -Infinity;
  let pIdx = 0;

  for (let k = 0; k < nGrid; k++) {
    const tQuery = newestT - (nGrid - 1 - k) * stepSec;
    while (pIdx + 1 < pts.length && pts[pIdx + 1].t < tQuery) {
      pIdx += 1;
    }
    let val: number;
    if (tQuery <= pts[0].t) {
      val = pts[0].hr;
    } else if (pIdx + 1 >= pts.length) {
      val = pts[pts.length - 1].hr;
    } else {
      const a = pts[pIdx];
      const b = pts[pIdx + 1];
      const dt = b.t - a.t;
      const frac = dt > 1e-6 ? (tQuery - a.t) / dt : 0;
      val = a.hr + (b.hr - a.hr) * frac;
    }
    hrGrid[k] = val;
    if (val < minHr) minHr = val;
    if (val > maxHr) maxHr = val;
  }

  return {
    hrGrid,
    fs: safeFs,
    durationSec: (nGrid - 1) * stepSec,
    minHr: Number.isFinite(minHr) ? minHr : 50,
    maxHr: Number.isFinite(maxHr) ? maxHr : 90,
    cleanBeats: pts.length,
    artifactRate: win.artifactRate
  };
}

/**
 * Extracts and summarizes the Lehrer 0.005-0.40 Hz band spectrum outside the draw loop.
 */
export function analyzeLehrerSpectrum(
  spectrum: readonly { f: number; p: number }[],
  fMin = LEHRER_F_MIN,
  fMax = LEHRER_F_MAX
): LehrerSpectrumSummary {
  const filtered: { f: number; p: number }[] = [];
  for (let i = 0; i < spectrum.length; i++) {
    const pt = spectrum[i];
    if (
      pt &&
      Number.isFinite(pt.f) &&
      Number.isFinite(pt.p) &&
      pt.f >= fMin &&
      pt.f <= fMax &&
      pt.p >= 0
    ) {
      filtered.push(pt);
    }
  }

  if (filtered.length < 2) {
    return {
      freqs: new Float32Array(0),
      powers: new Float32Array(0),
      peakHz: 0,
      peakBpm: 0,
      maxPower: 0,
      inRfZone: false
    };
  }

  filtered.sort((a, b) => a.f - b.f);
  const n = filtered.length;
  const freqs = new Float32Array(n);
  const powers = new Float32Array(n);
  let maxPower = 0;
  let peakHz = 0;

  for (let i = 0; i < n; i++) {
    freqs[i] = filtered[i].f;
    powers[i] = filtered[i].p;
    if (filtered[i].p > maxPower) {
      maxPower = filtered[i].p;
      peakHz = filtered[i].f;
    }
  }

  return {
    freqs,
    powers,
    peakHz: maxPower > 0 ? peakHz : 0,
    peakBpm: maxPower > 0 ? peakHz * 60 : 0,
    maxPower,
    inRfZone: maxPower > 0 && peakHz >= RF_ZONE_MIN_HZ && peakHz <= RF_ZONE_MAX_HZ
  };
}

/**
 * Cosine-eased asymmetric respiratory volume envelope [0..1] and early-expiration
 * baroreflex gating window (first 42% of exhale phase per Lehrer & Vaschillo).
 */
export function computeLungEnvelope(
  phaseFrac: number,
  config: PacerBreathConfig
): { lung: number; isEarlyExhaleGate: boolean } {
  const cycleSec = Math.max(0.5, config.inhale + config.holdIn + config.exhale + config.holdOut);
  const f = ((phaseFrac % 1) + 1) % 1;
  const inhaleFrac = Math.max(0, config.inhale) / cycleSec;
  const holdInFrac = Math.max(0, config.holdIn) / cycleSec;
  const exhaleFrac = Math.max(0, config.exhale) / cycleSec;

  if (f < inhaleFrac && inhaleFrac > 0) {
    const p = f / inhaleFrac;
    return { lung: 0.5 - 0.5 * Math.cos(Math.PI * p), isEarlyExhaleGate: false };
  }
  if (holdInFrac > 0 && f < inhaleFrac + holdInFrac) {
    return { lung: 1, isEarlyExhaleGate: false };
  }
  if (f < inhaleFrac + holdInFrac + exhaleFrac && exhaleFrac > 0) {
    const exP = (f - inhaleFrac - holdInFrac) / exhaleFrac;
    return {
      lung: 0.5 + 0.5 * Math.cos(Math.PI * exP),
      isEarlyExhaleGate: exP >= 0 && exP <= 0.42
    };
  }
  return { lung: 0, isEarlyExhaleGate: false };
}

/**
 * Builds the Golden-Ratio (Phi) Caduceus sequence for Implode, Expand, or Hourglass cascades.
 */
export function buildCaduceusSteps(
  seedSec: number,
  direction: GoldenDirection,
  ieMode: GoldenIEMode,
  stillPointSec: number
): CaduceusStep[] {
  const safeSeed = Math.max(1.5, Math.min(24, Number.isFinite(seedSec) ? seedSec : 13));
  const safeStill = Math.max(1, Math.min(30, Number.isFinite(stillPointSec) ? stillPointSec : 5));

  const makeBreath = (baseDur: number, leg: 'DOWN' | 'UP', idx: number): CaduceusStep => {
    const d = roundTenth(baseDur);
    if (ieMode === 'PHI') {
      return {
        idx,
        kind: 'BREATH',
        inhaleSec: Math.max(0.8, roundTenth(d / PHI)),
        exhaleSec: Math.max(1.2, d),
        stillSec: 0,
        leg
      };
    }
    return { idx, kind: 'BREATH', inhaleSec: d, exhaleSec: d, stillSec: 0, leg };
  };

  const downDurs: number[] = [];
  if (direction === 'DOWN' || direction === 'HOURGLASS') {
    let d = safeSeed;
    while (d >= 1.4 && downDurs.length < 7) {
      downDurs.push(d);
      d = d / PHI;
    }
  }

  const upDurs: number[] = [];
  if (direction === 'UP') {
    let d = safeSeed;
    while (d <= 22 && upDurs.length < 6) {
      upDurs.push(d);
      d = d * PHI;
    }
  } else if (direction === 'HOURGLASS') {
    for (let i = downDurs.length - 1; i >= 0; i--) {
      upDurs.push(downDurs[i]);
    }
  }

  const steps: CaduceusStep[] = [];
  downDurs.forEach(d => steps.push(makeBreath(d, 'DOWN', steps.length)));
  if (direction === 'DOWN' || direction === 'HOURGLASS') {
    steps.push({
      idx: steps.length,
      kind: 'STILL',
      inhaleSec: 0,
      exhaleSec: 0,
      stillSec: safeStill,
      leg: 'STILL'
    });
  }
  upDurs.forEach(d => steps.push(makeBreath(d, 'UP', steps.length)));
  if (direction === 'UP') {
    steps.push({
      idx: steps.length,
      kind: 'STILL',
      inhaleSec: 0,
      exhaleSec: 0,
      stillSec: safeStill,
      leg: 'STILL'
    });
  }
  return steps;
}

/**
 * Pure external cadence mapper preserving exact Mayer Wave / Resonance Tuner linkage
 * via breathSessionBridge.onSetRateBpm.
 */
export function computeExternalRateConfig(
  nextRate: number,
  inhaleFrac = 0.42
): PacerBreathConfig {
  const safeRate = Number.isFinite(nextRate) ? nextRate : 6.0;
  const clamped = Math.max(3.5, Math.min(12, safeRate));
  const frac = Math.max(0.25, Math.min(0.65, Number.isFinite(inhaleFrac) ? inhaleFrac : 0.42));
  const cycle = 60 / clamped;
  const inh = Math.round(cycle * frac * 10) / 10;
  const exh = Math.round((cycle - inh) * 10) / 10;
  return {
    inhale: Math.max(1.5, inh),
    holdIn: 0,
    exhale: Math.max(1.5, exh),
    holdOut: 0
  };
}

/**
 * Pure SQI-gated HRV Auto-Pace hill-climbing step.
 * Pauses safely during noisy/rejected epochs without corrupting the baseline coherence anchor.
 */
export function evaluateAutoPaceStep(input: AutoPaceStepInput): AutoPaceStepResult {
  const { meanCoh, prevMeanCoh, nudgeDir, config, signalNoisy } = input;
  if (signalNoisy) {
    return {
      nextConfig: null,
      nextNudgeDir: nudgeDir,
      nextPrevMeanCoh: prevMeanCoh,
      note: 'Paused · Noisy signal'
    };
  }
  if (!(meanCoh > 0)) {
    return {
      nextConfig: null,
      nextNudgeDir: nudgeDir,
      nextPrevMeanCoh: prevMeanCoh,
      note: 'Awaiting HRV coherence'
    };
  }
  if (!(prevMeanCoh > 0)) {
    return {
      nextConfig: null,
      nextNudgeDir: nudgeDir,
      nextPrevMeanCoh: meanCoh,
      note: `Baseline ${Math.round(meanCoh)}% Coh`
    };
  }

  const delta = meanCoh - prevMeanCoh;
  if (Math.abs(delta) < 1.5 && meanCoh >= 72) {
    return {
      nextConfig: null,
      nextNudgeDir: nudgeDir,
      nextPrevMeanCoh: meanCoh,
      note: `Locked · ${Math.round(meanCoh)}% Coh`
    };
  }

  let nextDir: 1 | -1 = nudgeDir;
  if (delta < -1.0) {
    nextDir = nudgeDir === 1 ? -1 : 1;
  }

  const curCycle = config.inhale + config.holdIn + config.exhale + config.holdOut;
  const step = 0.25 * nextDir;
  const nextCycle = curCycle + step * 2;

  // Keep safely within physiological baroreflex sweet spot (9.2s - 13.4s => 4.5-6.5 BPM)
  if (nextCycle >= 9.2 && nextCycle <= 13.4) {
    const nextConfig: PacerBreathConfig = {
      ...config,
      inhale: Math.max(3.5, Math.min(7.0, roundQuarter(config.inhale + step))),
      exhale: Math.max(4.0, Math.min(8.0, roundQuarter(config.exhale + step)))
    };
    return {
      nextConfig,
      nextNudgeDir: nextDir,
      nextPrevMeanCoh: meanCoh,
      note:
        delta >= 0
          ? `Climbing (+${delta.toFixed(1)}% Coh)`
          : `Exploring ${nextDir > 0 ? 'slower' : 'faster'}`
    };
  }

  return {
    nextConfig: null,
    nextNudgeDir: nextDir === 1 ? -1 : 1,
    nextPrevMeanCoh: meanCoh,
    note: `Sweet-spot bound (${Math.round(meanCoh)}%)`
  };
}

/**
 * Detects how many new beats arrived between two RR array snapshots and whether
 * the feed cleared or reset (for smooth 60 fps conveyor scroll & empty-buffer reset).
 */
export function detectRrShift(
  prev: readonly number[],
  next: readonly number[]
): { shift: number; reset: boolean } {
  const np = prev.length;
  const nn = next.length;

  if (nn === 0) return { shift: 0, reset: np > 0 };
  if (prev === next) return { shift: 0, reset: false };
  if (np === 0) return { shift: nn, reset: true };
  if (nn < np) return { shift: nn, reset: true };

  const grow = nn - np;
  const maxCheck = Math.min(20, nn);

  if (grow > 0 && grow <= maxCheck) {
    const cmp = Math.min(12, np);
    let exact = true;
    for (let j = 0; j < cmp; j++) {
      if (Math.abs(prev[np - 1 - j] - next[nn - 1 - grow - j]) > 1e-6) {
        exact = false;
        break;
      }
    }
    if (exact) return { shift: grow, reset: false };
  }

  const cmp = Math.min(16, np, nn);
  for (let s = 1; s <= Math.min(maxCheck, nn - cmp); s++) {
    let ok = true;
    for (let j = 0; j < cmp; j++) {
      if (Math.abs(prev[np - 1 - j] - next[nn - 1 - s - j]) > 1e-6) {
        ok = false;
        break;
      }
    }
    if (ok) return { shift: s, reset: false };
  }

  // Rolling cap with identical metronomic RR values on a fresh array reference
  if (np === nn) {
    let same = true;
    for (let j = 0; j < cmp; j++) {
      if (Math.abs(prev[np - 1 - j] - next[nn - 1 - j]) > 1e-6) {
        same = false;
        break;
      }
    }
    if (same) {
      let constantTail = true;
      for (let j = 1; j < cmp; j++) {
        if (Math.abs(next[nn - 1 - j] - next[nn - 1]) > 1e-6) {
          constantTail = false;
          break;
        }
      }
      return { shift: constantTail ? 1 : 0, reset: false };
    }
  }

  return { shift: nn, reset: true };
}

/**
 * Real-hardware-only persistence guard for biometric Osc+ HR swing & RMSSD baselines.
 * Strictly blocks writes while simulating, disconnected, noisy, or stale.
 */
export function canPersistRealHardwarePacer(opts: {
  isConnected?: boolean;
  isSimulating?: boolean;
  signalNoisy?: boolean;
  isSignalFresh?: boolean;
}): boolean {
  return (
    opts.isConnected === true &&
    !opts.isSimulating &&
    !opts.signalNoisy &&
    opts.isSignalFresh !== false
  );
}

/**
 * Real-hardware-only persistence guard for Retention PB journal logs.
 * Strictly blocks localStorage writes while simulating or disconnected.
 */
export function canPersistHardwareRetention(opts: {
  isConnected?: boolean;
  isSimulating?: boolean;
}): boolean {
  return opts.isConnected === true && !opts.isSimulating;
}

/**
 * Computes effective master gain multiplier combining 8-second session closing fade-out,
 * global sensoryCueEngine.masterVolume, and hard master mute gate.
 */
export function computeEffectiveAudioFade(
  sessionRemainingSec: number | null,
  sensoryMasterVolume: number,
  isMasterMuted: boolean
): number {
  if (isMasterMuted) return 0;
  const master = Number.isFinite(sensoryMasterVolume)
    ? Math.max(0, Math.min(1, sensoryMasterVolume))
    : 0.65;
  const sessionFade =
    sessionRemainingSec !== null && sessionRemainingSec <= 8
      ? Math.max(0.02, Math.max(0, sessionRemainingSec) / 8)
      : 1.0;
  return Math.max(0, Math.min(1, sessionFade * master));
}
