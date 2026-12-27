/**
 * Personal patterns: what moves with this person's own numbers.
 *
 * Real sensor entries only. Each factor is compared with one outcome at a time:
 *  - numeric factors: Spearman's rho
 *  - circular factors (moon phase, sidereal time, clock hour): circular-linear correlation (Mardia)
 *  - tags: difference of medians with a rank-biserial effect size
 * Every result carries n and a permutation p-value from shuffling the outcome.
 */
import type { CalmPracticeEntry } from './calmSessionJournal.ts';
import type { CosmicContext } from './cosmicContext.ts';
import type { DailyReading } from './dailyReading.ts';

export const MIN_PATTERN_N = 12;
/** A tag needs this many days on each side before its medians mean anything. */
export const MIN_TAG_SIDE = 4;
export const PERMUTATIONS = 2000;

export type OutcomeId = 'reading_ln_rmssd' | 'session_balance' | 'session_gain';
export type PatternMethod = 'spearman' | 'circular' | 'tag';
export type FactorId = 'kp' | 'wind' | 'bz' | 'moon_light' | 'sleep' | 'moon_phase' | 'sidereal' | 'clock' | `tag:${string}`;

export interface PatternSample {
  outcome: number;
  timestamp: number;
  context?: CosmicContext;
  tags?: string[];
}

export interface PatternPoint {
  x: number;
  y: number;
}

export interface PatternResult {
  factor: FactorId;
  method: PatternMethod;
  n: number;
  /** Signed for spearman and tag (-1 to 1); 0 to 1 for circular. */
  effect: number;
  p: number;
  points: PatternPoint[];
  /** Circular factors only: where on the cycle the outcome runs highest, in the factor's own unit. */
  peakAt?: number;
  /** Tags only: median with the tag minus median without it, and how many carry it. */
  medianDiff?: number;
  tagged?: number;
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

/** Ranks from 1, ties share their average rank. */
export function rank(xs: readonly number[]): number[] {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && xs[order[j + 1]] === xs[order[i]]) j++;
    for (let k = i; k <= j; k++) out[order[k]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function pearson(x: readonly number[], y: readonly number[]): number {
  const mx = mean(x);
  const my = mean(y);
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < x.length; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    xy += dx * dy;
    xx += dx * dx;
    yy += dy * dy;
  }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
}

export const spearman = (x: readonly number[], y: readonly number[]): number => pearson(rank(x), rank(y));

/** Circular-linear correlation (Mardia 1976), 0 to 1. Angles in radians. */
export function circularLinear(angles: readonly number[], y: readonly number[]): number {
  const c = angles.map(Math.cos);
  const s = angles.map(Math.sin);
  const rxc = pearson(y, c);
  const rxs = pearson(y, s);
  const rcs = pearson(c, s);
  const denom = 1 - rcs * rcs;
  if (denom < 1e-9) return Math.min(1, Math.max(Math.abs(rxc), Math.abs(rxs)));
  return Math.sqrt(Math.min(1, Math.max(0, (rxc * rxc + rxs * rxs - 2 * rxc * rxs * rcs) / denom)));
}

/** Angle in radians where a cosine fitted to y peaks, or null when the angles do not spread enough to fit one. */
export function circularPeak(angles: readonly number[], y: readonly number[]): number | null {
  const c = angles.map(Math.cos);
  const s = angles.map(Math.sin);
  const [mc, ms, my] = [mean(c), mean(s), mean(y)];
  let cc = 0, ss = 0, cs = 0, cy = 0, sy = 0;
  for (let i = 0; i < y.length; i++) {
    const dc = c[i] - mc;
    const ds = s[i] - ms;
    const dy = y[i] - my;
    cc += dc * dc;
    ss += ds * ds;
    cs += dc * ds;
    cy += dc * dy;
    sy += ds * dy;
  }
  const det = cc * ss - cs * cs;
  if (det < 1e-9) return null;
  const a = (cy * ss - sy * cs) / det;
  const b = (sy * cc - cy * cs) / det;
  return Math.atan2(b, a);
}

export function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Rank-biserial correlation: 1 when every value in `a` is above every value in `b`, -1 when below. */
export function rankBiserial(a: readonly number[], b: readonly number[]): number {
  const r = rank([...a, ...b]);
  const rankSum = r.slice(0, a.length).reduce((x, y) => x + y, 0);
  const u = rankSum - (a.length * (a.length + 1)) / 2;
  return (2 * u) / (a.length * b.length) - 1;
}

/** Small seeded generator (mulberry32) so a p-value never changes between two looks at the same data. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Two-sided permutation p-value: how often a shuffled outcome lands at least this far from zero. */
export function permutationP(
  y: readonly number[],
  effectOf: (shuffled: readonly number[]) => number,
  seed = 1,
  rounds = PERMUTATIONS
): number {
  const observed = Math.abs(effectOf(y)) - 1e-12;
  const random = seededRandom(seed);
  const work = [...y];
  let hits = 0;
  for (let r = 0; r < rounds; r++) {
    for (let i = work.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [work[i], work[j]] = [work[j], work[i]];
    }
    if (Math.abs(effectOf(work)) >= observed) hits++;
  }
  return (hits + 1) / (rounds + 1);
}

// ---------------------------------------------------------------------------
// Samples and factors
// ---------------------------------------------------------------------------

const isReal = (source: string) => source === 'hardware' || source === 'camera';

export function buildSamples(
  outcome: OutcomeId,
  sessions: readonly CalmPracticeEntry[],
  readings: readonly DailyReading[]
): PatternSample[] {
  if (outcome === 'reading_ln_rmssd') {
    return readings
      .filter(r => isReal(r.source))
      .map(r => ({ outcome: r.lnRmssd, timestamp: r.timestamp, context: r.context, tags: r.tags }));
  }
  return sessions
    // Before December 27, 2026 the balance after a session was on another scale than the one before it
    .filter(e => isReal(e.source) && e.restBalance && e.afterBalance > 0 && (outcome === 'session_balance' || e.beforeBalance > 0))
    .map(e => ({
      outcome: outcome === 'session_balance' ? e.afterBalance : e.afterBalance - e.beforeBalance,
      timestamp: e.timestamp,
      context: e.context,
      tags: e.tags
    }));
}

const SLEEP_SCORE: Record<string, number> = { sleep_poor: 1, sleep_fair: 2, sleep_good: 3 };

const NUMERIC: [FactorId, (s: PatternSample) => number | null | undefined][] = [
  ['kp', s => s.context?.kp],
  ['wind', s => s.context?.windSpeedKmS],
  ['bz', s => s.context?.bzNt],
  ['moon_light', s => s.context?.moonIllumination],
  ['sleep', s => s.tags?.map(t => SLEEP_SCORE[t]).find(v => v !== undefined)]
];

/** Third value is the length of one full cycle in the factor's unit. */
const CIRCULAR: [FactorId, (s: PatternSample) => number | null | undefined, number][] = [
  ['moon_phase', s => s.context?.moonPhaseDeg, 360],
  ['sidereal', s => s.context?.siderealHours, 24],
  ['clock', s => { const d = new Date(s.timestamp); return d.getHours() + d.getMinutes() / 60; }, 24]
];

const pairs = (samples: readonly PatternSample[], get: (s: PatternSample) => number | null | undefined): PatternPoint[] =>
  samples.flatMap(s => {
    const x = get(s);
    return typeof x === 'number' && Number.isFinite(x) && Number.isFinite(s.outcome) ? [{ x, y: s.outcome }] : [];
  });

const varies = (xs: readonly number[]) => xs.some(x => x !== xs[0]);

/** Every factor with enough real samples, strongest first. */
export function findPatterns(samples: readonly PatternSample[]): PatternResult[] {
  const out: PatternResult[] = [];

  for (const [factor, get] of NUMERIC) {
    const points = pairs(samples, get);
    const x = points.map(p => p.x);
    const y = points.map(p => p.y);
    if (points.length < MIN_PATTERN_N || !varies(x) || !varies(y)) continue;
    const rx = rank(x);
    const ry = rank(y);
    out.push({
      factor,
      method: 'spearman',
      n: points.length,
      effect: pearson(rx, ry),
      p: permutationP(ry, r => pearson(rx, r)),
      points
    });
  }

  for (const [factor, get, cycle] of CIRCULAR) {
    const points = pairs(samples, get);
    const angles = points.map(p => (p.x / cycle) * 2 * Math.PI);
    const y = points.map(p => p.y);
    if (points.length < MIN_PATTERN_N || !varies(angles) || !varies(y)) continue;
    const peak = circularPeak(angles, y);
    out.push({
      factor,
      method: 'circular',
      n: points.length,
      effect: circularLinear(angles, y),
      p: permutationP(y, shuffled => circularLinear(angles, shuffled)),
      points,
      ...(peak === null ? {} : { peakAt: (((peak / (2 * Math.PI)) * cycle) % cycle + cycle) % cycle })
    });
  }

  // A sample counts for tags only once any tag was tapped, so an untouched row is not read as "no alcohol".
  const answered = samples.filter(s => s.tags && s.tags.length > 0 && Number.isFinite(s.outcome));
  const tagIds = new Set(answered.flatMap(s => s.tags!).filter(t => !(t in SLEEP_SCORE)));
  for (const tag of tagIds) {
    if (answered.length < MIN_PATTERN_N) break;
    const has = answered.map(s => s.tags!.includes(tag));
    const y = answered.map(s => s.outcome);
    const split = (v: readonly number[], want: boolean) => v.filter((_, i) => has[i] === want);
    const withTag = split(y, true);
    const without = split(y, false);
    if (withTag.length < MIN_TAG_SIDE || without.length < MIN_TAG_SIDE || !varies(y)) continue;
    out.push({
      factor: `tag:${tag}`,
      method: 'tag',
      n: y.length,
      effect: rankBiserial(withTag, without),
      p: permutationP(y, v => rankBiserial(split(v, true), split(v, false))),
      points: y.map((v, i) => ({ x: has[i] ? 1 : 0, y: v })),
      medianDiff: median(withTag) - median(without),
      tagged: withTag.length
    });
  }

  return out.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}
