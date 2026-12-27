/**
 * Pure beat-to-beat pulse & tachogram DSP utilities.
 * Zero browser/DOM globals so every function is deterministic and unit-testable in Node.
 */

import { earlyBeats, inSmoothSwing } from './beatSwing.ts';

export interface PulseBeat {
  rr: number;
  hr: number;
  /** Seconds relative to the newest beat (newest = 0, older = negative). */
  t: number;
  ectopic: boolean;
}

export interface StoredBaseline {
  meanHr: number;
  sdHr: number;
  beats: number;
  at: number;
}

export interface RestingDay {
  day: string;
  hr: number;
}

export type PulsePlotView = 'HR' | 'RR';

export interface PulseWindowStats {
  win: PulseBeat[];
  clean: PulseBeat[];
  diffs: number[];
  diffTimes: number[];
  lastRr: number;
  lastHr: number;
  meanHr: number;
  meanRr: number;
  minHr: number;
  maxHr: number;
  sdnn: number;
  rmssd: number;
  pnn50: number;
  rsa: number;
  cleanPct: number;
  localArtifactRate: number;
  settled30: number | null;
  settled30Sd: number;
  settled30Beats: number;
  settled30AccMs: number;
  warmupProgress: number;
  isWarmupReady: boolean;
  windowSpanSec: number;
  maxAbsDiff: number;
}

export interface BeatShiftResult {
  shift: number;
  reset: boolean;
  addedRrMs: number;
}

export const RR_MIN_MS = 300;
export const RR_MAX_MS = 2000;
export const ECTOPIC_TOLERANCE = 0.25; // Local 5-beat rolling-median check (prevents deadlock across HR shifts)
export const BASELINE_WINDOW_MS = 30_000;
export const MIN_SETTLED_BEATS = 15;
export const MIN_WARMUP_CLEAN_BEATS = 6;
export const MIN_RMSSD_PAIRS = 5;
export const ARTIFACT_GATE_RATE = 0.2;

export const median = (arr: readonly number[]): number => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const mean = (arr: readonly number[]): number =>
  arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

export const stdDev = (arr: readonly number[]): number => {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (arr.length - 1));
};

/**
 * Range-gate RR intervals to [300, 2000] ms, flag ectopic/artifact beats against a
 * centered 5-beat rolling median (no lockout across rapid HR changes), and assign
 * relative beat timestamps (newest = 0 s, older = negative s).
 */
export const buildBeats = (rrIntervals: readonly number[], maxBeats = 240): PulseBeat[] => {
  const raw: number[] = [];
  const startRaw = Math.max(0, rrIntervals.length - maxBeats * 2);
  for (let i = startRaw; i < rrIntervals.length; i++) {
    const r = rrIntervals[i];
    if (Number.isFinite(r) && r >= RR_MIN_MS && r <= RR_MAX_MS) {
      raw.push(r);
    }
  }
  const sliced = raw.length > maxBeats ? raw.slice(-maxBeats) : raw;
  const n = sliced.length;
  const out: PulseBeat[] = new Array(n);
  const early = earlyBeats(sliced);

  for (let i = 0; i < n; i++) {
    const rr = sliced[i];
    let ectopic = early[i] === 1;
    if (n >= 3 && !ectopic) {
      const start = Math.max(0, Math.min(n - 5, i - 2));
      const end = Math.min(n, start + 5);
      const med = median(sliced.slice(start, end));
      ectopic = med > 0 && Math.abs(rr - med) / med > ECTOPIC_TOLERANCE && !inSmoothSwing(sliced, i, med);
    }
    out[i] = { rr, hr: 60000 / rr, t: 0, ectopic };
  }

  let acc = 0;
  for (let i = n - 1; i >= 0; i--) {
    out[i].t = acc === 0 ? 0 : -acc / 1000;
    acc += out[i].rr;
  }
  return out;
};

/**
 * Mean peak-to-trough HR excursion across successive respiratory swings using
 * hysteresis turning points (avoids counting sub-1-BPM jitter as breath cycles).
 */
export const computeRsaAmplitude = (hr: readonly number[], hysteresis = 1.0): number => {
  if (hr.length < MIN_WARMUP_CLEAN_BEATS) return 0;
  const turns: number[] = [];
  let dir = 0; // 1 = rising toward peak, -1 = falling toward trough, 0 = undecided
  let hi = hr[0];
  let lo = hr[0];

  for (let i = 1; i < hr.length; i++) {
    const v = hr[i];
    if (!Number.isFinite(v)) continue;
    if (dir === 0) {
      if (v > hi) hi = v;
      if (v < lo) lo = v;
      if (v - lo >= hysteresis) {
        dir = 1;
        hi = v;
      } else if (hi - v >= hysteresis) {
        dir = -1;
        lo = v;
      }
    } else if (dir === 1) {
      if (v > hi) hi = v;
      else if (hi - v >= hysteresis) {
        turns.push(hi);
        dir = -1;
        lo = v;
      }
    } else {
      if (v < lo) lo = v;
      else if (v - lo >= hysteresis) {
        turns.push(lo);
        dir = 1;
        hi = v;
      }
    }
  }

  if (turns.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < turns.length; i++) {
    sum += Math.abs(turns[i] - turns[i - 1]);
  }
  return sum / (turns.length - 1);
};

/**
 * Compute all window & 30-second settling statistics for the tachogram.
 * Never fabricates RR/HRV metrics from fallback BPM when beat data is absent.
 */
export const computePulseStats = (
  allBeats: readonly PulseBeat[],
  windowBeats: number
): PulseWindowStats => {
  const win = allBeats.slice(-Math.max(1, windowBeats));
  const clean: PulseBeat[] = [];
  const cleanHr: number[] = [];
  const cleanRr: number[] = [];

  for (let i = 0; i < win.length; i++) {
    if (!win[i].ectopic) {
      clean.push(win[i]);
      cleanHr.push(win[i].hr);
      cleanRr.push(win[i].rr);
    }
  }

  const lastClean = clean.length > 0 ? clean[clean.length - 1] : null;

  // Adjacent clean-to-clean successive RR differences (delta NN)
  const diffs: number[] = [];
  const diffTimes: number[] = [];
  let sumSqDiff = 0;
  let countOver50 = 0;
  let maxAbsDiff = 0;

  for (let i = 1; i < win.length; i++) {
    if (!win[i].ectopic && !win[i - 1].ectopic) {
      const d = win[i].rr - win[i - 1].rr;
      diffs.push(d);
      diffTimes.push(win[i].t);
      sumSqDiff += d * d;
      const absD = Math.abs(d);
      if (absD > 50) countOver50 += 1;
      if (absD > maxAbsDiff) maxAbsDiff = absD;
    }
  }

  const rmssd = diffs.length >= MIN_RMSSD_PAIRS ? Math.sqrt(sumSqDiff / diffs.length) : 0;
  const pnn50 = diffs.length >= MIN_RMSSD_PAIRS ? (countOver50 / diffs.length) * 100 : 0;
  const sdnn = cleanRr.length >= MIN_WARMUP_CLEAN_BEATS ? stdDev(cleanRr) : 0;
  const rsa = cleanHr.length >= MIN_WARMUP_CLEAN_BEATS ? computeRsaAmplitude(cleanHr) : 0;

  // Rolling 30 s settling window for pinned baseline and daily resting HR
  const recent30Hr: number[] = [];
  let recent30Total = 0;
  let accMs = 0;
  for (let i = allBeats.length - 1; i >= 0 && accMs < BASELINE_WINDOW_MS; i--) {
    accMs += allBeats[i].rr;
    recent30Total += 1;
    if (!allBeats[i].ectopic) recent30Hr.push(allBeats[i].hr);
  }
  const recent30CleanRatio = recent30Total > 0 ? recent30Hr.length / recent30Total : 0;
  const settled30 =
    accMs >= BASELINE_WINDOW_MS * 0.9 &&
    recent30Hr.length >= MIN_SETTLED_BEATS &&
    recent30CleanRatio >= 1 - ARTIFACT_GATE_RATE
      ? mean(recent30Hr)
      : null;

  const cleanPct = win.length > 0 ? (clean.length / win.length) * 100 : 0;
  const localArtifactRate = win.length >= 5 ? 1 - clean.length / win.length : 0;

  return {
    win,
    clean,
    diffs,
    diffTimes,
    lastRr: lastClean ? lastClean.rr : 0,
    lastHr: lastClean ? lastClean.hr : 0,
    meanHr: cleanHr.length > 0 ? mean(cleanHr) : 0,
    meanRr: cleanRr.length > 0 ? mean(cleanRr) : 0,
    minHr: cleanHr.length > 0 ? Math.min(...cleanHr) : 0,
    maxHr: cleanHr.length > 0 ? Math.max(...cleanHr) : 0,
    sdnn,
    rmssd,
    pnn50,
    rsa,
    cleanPct,
    localArtifactRate,
    settled30,
    settled30Sd: recent30Hr.length > 1 ? stdDev(recent30Hr) : 0,
    settled30Beats: recent30Hr.length,
    settled30AccMs: Math.min(BASELINE_WINDOW_MS, accMs),
    warmupProgress: Math.max(0, Math.min(1, accMs / BASELINE_WINDOW_MS)),
    isWarmupReady: clean.length >= MIN_WARMUP_CLEAN_BEATS,
    windowSpanSec: win.length >= 2 ? Math.max(0, -win[0].t) : 0,
    maxAbsDiff
  };
};

/**
 * Detects how many new beats were appended between `prevRr` and `nextRr`, handling
 * both growing arrays and rolling buffer caps (e.g. 1500-beat cap in App.tsx)
 * without horizontal phase jump or reset misfires.
 */
export const detectBeatShift = (
  prevRr: ArrayLike<number>,
  nextRr: ArrayLike<number>,
  maxShift = 24
): BeatShiftResult => {
  const np = prevRr.length;
  const nn = nextRr.length;

  if (nn === 0) return { shift: 0, reset: true, addedRrMs: 0 };
  if (prevRr === nextRr) return { shift: 0, reset: false, addedRrMs: 0 };
  if (np === 0) return { shift: nn, reset: true, addedRrMs: 0 };
  if (nn < np) return { shift: 0, reset: true, addedRrMs: 0 };

  const sumAdded = (shift: number): number => {
    let total = 0;
    const start = Math.max(0, nn - shift);
    for (let i = start; i < nn; i++) {
      const r = nextRr[i];
      if (Number.isFinite(r) && r >= RR_MIN_MS && r <= RR_MAX_MS) {
        total += r;
      }
    }
    return total;
  };

  const matchesAt = (shift: number): boolean => {
    const availNext = nn - shift;
    if (availNext <= 0) return false;
    const cmpLen = Math.min(12, np, availNext);
    for (let j = 0; j < cmpLen; j++) {
      const a = prevRr[np - 1 - j];
      const b = nextRr[nn - 1 - shift - j];
      if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > 0.5) {
        return false;
      }
    }
    return true;
  };

  const delta = nn - np;
  if (delta > 0) {
    if (delta <= maxShift && matchesAt(delta)) {
      return { shift: delta, reset: false, addedRrMs: sumAdded(delta) };
    }
    return { shift: 0, reset: true, addedRrMs: 0 };
  }

  // Equal length (e.g. rolling buffer at 1500 cap): check shift 1..maxShift first so
  // constant-RR streams still advance cleanly when a new array reference arrives.
  const limit = Math.min(maxShift, nn - 1);
  for (let s = 1; s <= limit; s++) {
    if (matchesAt(s)) {
      return { shift: s, reset: false, addedRrMs: sumAdded(s) };
    }
  }
  if (matchesAt(0)) {
    return { shift: 0, reset: false, addedRrMs: 0 };
  }

  return { shift: 0, reset: true, addedRrMs: 0 };
};

/**
 * Pure Y-axis range solver for the tachogram with step snapping and minimum span.
 */
export const computeTachogramBounds = (
  values: readonly number[],
  view: PulsePlotView,
  baseline: { meanHr: number; sdHr: number } | null
): { lo: number; hi: number } => {
  if (values.length === 0) {
    return view === 'HR' ? { lo: 55, hi: 85 } : { lo: 700, hi: 1100 };
  }
  let tLo = Infinity;
  let tHi = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (v < tLo) tLo = v;
    if (v > tHi) tHi = v;
  }
  if (!Number.isFinite(tLo) || !Number.isFinite(tHi)) {
    return view === 'HR' ? { lo: 55, hi: 85 } : { lo: 700, hi: 1100 };
  }
  if (baseline && view === 'HR') {
    tLo = Math.min(tLo, baseline.meanHr - baseline.sdHr);
    tHi = Math.max(tHi, baseline.meanHr + baseline.sdHr);
  }
  const step = view === 'HR' ? 5 : 50;
  const minSpan = view === 'HR' ? 10 : 100;
  tLo = Math.floor((tLo - step * 0.4) / step) * step;
  tHi = Math.ceil((tHi + step * 0.4) / step) * step;
  if (tHi - tLo < minSpan) {
    const mid = (tHi + tLo) / 2;
    tLo = Math.floor((mid - minSpan / 2) / step) * step;
    tHi = tLo + minSpan;
  }
  return { lo: tLo, hi: tHi };
};

/**
 * Pure persistence guard: strictly permits localStorage writes ONLY on real connected
 * native-RR hardware when live, fresh, unfrozen, and clean SQI.
 */
export const canPersistRealHardwarePulse = (params: {
  isConnected?: boolean;
  isSimulating?: boolean;
  isFrozen: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  isDerivedRr: boolean;
}): boolean =>
  params.isConnected === true &&
  params.isSimulating !== true &&
  !params.isFrozen &&
  params.isSignalFresh &&
  !params.signalNoisy &&
  !params.isDerivedRr;

/**
 * Pure reducer for the 30-day lowest settled 30-second resting HR log.
 */
export const updateRestingLog = (
  log: readonly RestingDay[],
  day: string,
  settledHr: number,
  maxDays = 30
): RestingDay[] => {
  if (!day || !Number.isFinite(settledHr) || settledHr < 30 || settledHr > 220) {
    return [...log];
  }
  const rounded = Math.round(settledHr * 10) / 10;
  const existing = log.find(d => d.day === day);
  if (existing && existing.hr <= rounded) {
    return [...log];
  }
  return [...log.filter(d => d.day !== day), { day, hr: rounded }]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-maxDays);
};

export const summarizeRestingLog = (
  log: readonly RestingDay[],
  today: string
): { today: number | null; priorAvg: number | null; days: number; recentTrend: RestingDay[] } => {
  const sorted = [...log].sort((a, b) => a.day.localeCompare(b.day));
  const todayEntry = sorted.find(d => d.day === today)?.hr ?? null;
  const prior = sorted.filter(d => d.day !== today).slice(-7);
  const priorAvg = prior.length > 0 ? mean(prior.map(d => d.hr)) : null;
  return {
    today: todayEntry,
    priorAvg,
    days: prior.length,
    recentTrend: sorted.slice(-14)
  };
};

/**
 * Export window beats and adjacent clean delta-NN values to CSV text.
 */
export const formatPulseCsv = (
  beats: readonly PulseBeat[],
  meta: { source: string; timestampIso: string }
): string => {
  const lines = [
    `# HeART Pulse Tachogram Export,source=${meta.source.replace(/,/g, ' ')},exported_at=${meta.timestampIso}`,
    'beat_index,rel_time_s,rr_ms,instant_hr_bpm,ectopic,delta_nn_ms'
  ];
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const prev = i > 0 ? beats[i - 1] : null;
    const deltaNn = prev && !b.ectopic && !prev.ectopic ? (b.rr - prev.rr).toFixed(1) : '';
    lines.push(
      [
        i + 1,
        b.t.toFixed(3),
        b.rr.toFixed(1),
        b.hr.toFixed(2),
        b.ectopic ? 1 : 0,
        deltaNn
      ].join(',')
    );
  }
  return lines.join('\n');
};
