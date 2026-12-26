/**
 * Breath retention lab: what the heart does during a breath hold.
 * Pure functions over a beat timeline (performance.now() ms). No DOM, no React.
 */
import { ingestRrPacket } from './prestimulus_labDsp.ts';
import type { BeatSample } from './prestimulusStats.ts';

export type HoldLung = 'empty' | 'full';
export type RetentionProgram = 'ROUNDS' | 'SHORTER_RESTS' | 'LONGER_HOLDS';
export type HoldTableKind = Exclude<RetentionProgram, 'ROUNDS'>;

// --- How the practice is paced ---
/** Longest hold any program will run. */
export const HOLD_CEILING_SEC = 180;
/** Limit for an open hold until the person's own best carries it further. */
export const FIRST_HOLD_SEC = 60;
/** An open hold may pass the person's best by this much per session. */
export const HOLD_STEP_SEC = 5;
/** Table rests never go below this. */
export const TABLE_MIN_REST_SEC = 60;
export const TABLE_MAX_REST_SEC = 120;
const TABLE_REST_STEP_SEC = 10;
export const TABLE_HOLDS = 8;
/** Ordinary breathing between the recovery hold and the next charge. */
export const ROUND_REST_SEC = 30;
export const CLOSING_REST_SEC = 60;
export const RECOVERY_INHALE_SEC = 2.6;
export const TABLE_INHALE_SEC = 4;

// --- Beat rules ---
const RR_MIN_MS = 300;
const RR_MAX_MS = 2000;
/** The usual 20% jump rule would throw away real fast slowing at the start of a hold. */
const HOLD_JUMP_LIMIT = 0.32;
/** A deep breathing swing outruns the median, but one beat follows the next smoothly. */
const NEIGHBOUR_LIMIT = 0.2;
const MIN_CLEAN_FRACTION = 0.7;
const MIN_REST_WINDOW_SEC = 30;
const MIN_RMSSD_BEATS = 20;
const REBOUND_WINDOW_SEC = 30;
const SETTLE_BAND = 0.05;
const SETTLE_SEC = 10;

export interface HoldMark {
  index: number;
  lung: HoldLung;
  startMs: number;
  endMs: number;
  targetSec: number;
  endedBy: 'tap' | 'target';
  chargeBreaths: number;
  /** When the next charge, next hold or the end of the session begins; null while still ahead. */
  nextMs: number | null;
}

export interface HoldBody {
  startHr: number | null;
  lowestHr: number | null;
  lowestAtSec: number | null;
  dropBpm: number | null;
  dropPct: number | null;
  /** Positive means the heart slows: beats per minute lost every 10 s. */
  slowingPer10s: number | null;
  endHr: number | null;
  reboundHr: number | null;
  reboundAtSec: number | null;
  settleSec: number | null;
  holdRmssd: number | null;
}

export interface HoldResult extends HoldBody {
  index: number;
  lung: HoldLung;
  holdSec: number;
  targetSec: number;
  endedBy: 'tap' | 'target';
  chargeBreaths: number;
  cleanPct: number;
}

export interface RestResult {
  hr: number;
  rmssd: number | null;
  seconds: number;
}

export interface RetentionSession {
  id: string;
  startedAt: number;
  durationSec: number;
  program: RetentionProgram;
  /** One open hold that measures the full-lung best the tables are built from. */
  measuring: boolean;
  completed: boolean;
  holds: HoldResult[];
  baseline: RestResult | null;
  closing: RestResult | null;
}

export interface HoldPlan {
  lung: HoldLung;
  charge: boolean;
  restBeforeSec: number;
  targetSec: number;
}

const EMPTY_BODY: HoldBody = {
  startHr: null,
  lowestHr: null,
  lowestAtSec: null,
  dropBpm: null,
  dropPct: null,
  slowingPer10s: null,
  endHr: null,
  reboundHr: null,
  reboundAtSec: null,
  settleSec: null,
  holdRmssd: null
};

const round1 = (v: number) => Math.round(v * 10) / 10;
const avg = (a: readonly number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const median = (a: readonly number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// --- Practice plan ---

/** Limit for an open hold: a small step past the person's own best, never past the ceiling. */
export function nextHoldLimitSec(bestSec: number): number {
  if (!(bestSec > 0)) return FIRST_HOLD_SEC;
  return Math.min(HOLD_CEILING_SEC, Math.max(FIRST_HOLD_SEC, Math.floor(bestSec) + HOLD_STEP_SEC));
}

export function buildHoldTable(
  kind: HoldTableKind,
  bestSec: number
): { restBeforeSec: number; targetSec: number }[] {
  const best = Math.max(0, Math.min(HOLD_CEILING_SEC, bestSec));
  return Array.from({ length: TABLE_HOLDS }, (_, i) =>
    kind === 'SHORTER_RESTS'
      ? {
          restBeforeSec: Math.max(TABLE_MIN_REST_SEC, TABLE_MAX_REST_SEC - i * TABLE_REST_STEP_SEC),
          targetSec: Math.round(best * 0.5)
        }
      : {
          restBeforeSec: TABLE_MAX_REST_SEC,
          targetSec: Math.round(best * (0.4 + (0.4 * i) / (TABLE_HOLDS - 1)))
        }
  );
}

export function buildSessionPlan(params: {
  program: RetentionProgram;
  rounds: number;
  bestEmptySec: number;
  bestFullSec: number;
  measureFull: boolean;
}): HoldPlan[] {
  const { program, rounds, bestEmptySec, bestFullSec, measureFull } = params;
  if (program === 'ROUNDS') {
    const targetSec = nextHoldLimitSec(bestEmptySec);
    return Array.from({ length: Math.max(1, Math.min(5, rounds)) }, (_, i) => ({
      lung: 'empty' as const,
      charge: true,
      restBeforeSec: i === 0 ? 0 : ROUND_REST_SEC,
      targetSec
    }));
  }
  if (measureFull || !(bestFullSec > 0)) {
    return [
      {
        lung: 'full',
        charge: false,
        restBeforeSec: TABLE_MIN_REST_SEC,
        targetSec: nextHoldLimitSec(bestFullSec)
      }
    ];
  }
  return buildHoldTable(program, bestFullSec).map(row => ({ lung: 'full', charge: false, ...row }));
}

// --- Beat timeline ---

/**
 * Appends the beats of a new RR packet. The strap delivers beats in bursts, so the
 * timeline follows the intervals themselves and only re-anchors to arrival time
 * when the two drift apart (a dropped packet or a stall).
 */
export function appendRrPacket(params: {
  timeline: BeatSample[];
  prevRr: readonly number[];
  currRr: readonly number[];
  nowMs: number;
  lastPacketMs: number;
}): { timeline: BeatSample[]; added: number } {
  const { timeline, prevRr, currRr, nowMs, lastPacketMs } = params;
  if (currRr.length === 0 || currRr === prevRr) return { timeline, added: 0 };

  let fresh: number[];
  if (prevRr.length === 0) {
    // First look at the buffer: everything the strap has already delivered, newest beat last
    fresh = currRr.slice(-180);
  } else {
    const res = ingestRrPacket({
      prevRr,
      currRr,
      existingBeats: [],
      nowMs,
      elapsedSinceLastPacketMs: lastPacketMs > 0 ? nowMs - lastPacketMs : 0,
      lastBeatTimeChanged: true
    });
    // A shorter buffer is a restarted stream: its beats are all new
    fresh = res.reset ? currRr.slice(-16) : currRr.slice(currRr.length - res.addedCount);
    if (!res.reset && res.addedCount === 0) return { timeline, added: 0 };
  }

  const span = fresh.reduce((s, v) => s + v, 0);
  const last = timeline.length ? timeline[timeline.length - 1].t : null;
  let t = nowMs - span;
  if (last !== null) {
    const drift = nowMs - (last + span);
    if (drift >= -400 && drift <= 2500) t = last;
    else if (t < last) t = last;
  }
  const next = timeline.slice();
  for (const rr of fresh) {
    t += rr;
    next.push({ t, rr, valid: rr >= RR_MIN_MS && rr <= RR_MAX_MS });
  }
  return { timeline: next, added: fresh.length };
}

/**
 * Keeps beats of 300 to 2000 ms within 32% of the median of the last 5 kept beats,
 * or within 20% of a kept beat right before them.
 * Four rejected beats in a row that agree with each other are a new level, not noise.
 */
export function cleanHoldBeats(timeline: readonly BeatSample[]): BeatSample[] {
  const out = timeline.map(b => ({ ...b, valid: false }));
  let recent: number[] = [];
  let rejected: number[] = [];
  for (let i = 0; i < out.length; i++) {
    const { rr } = out[i];
    if (!(rr >= RR_MIN_MS && rr <= RR_MAX_MS)) {
      rejected = [];
      continue;
    }
    const smooth = i > 0 && out[i - 1].valid && Math.abs(rr - out[i - 1].rr) / out[i - 1].rr <= NEIGHBOUR_LIMIT;
    if (recent.length === 0 || smooth || Math.abs(rr - median(recent)) / median(recent) <= HOLD_JUMP_LIMIT) {
      out[i].valid = true;
      recent = [...recent.slice(-4), rr];
      rejected = [];
      continue;
    }
    rejected.push(i);
    if (rejected.length >= 4) {
      const vals = rejected.slice(-4).map(k => out[k].rr);
      const mid = median(vals);
      if (vals.every(v => Math.abs(v - mid) / mid <= 0.12)) {
        for (const k of rejected.slice(-4)) out[k].valid = true;
        recent = vals;
        rejected = [];
      }
    }
  }
  return out;
}

export interface HrPoint {
  t: number;
  hr: number;
}

/** Median heart rate of every 3 consecutive kept beats, placed at the middle beat. */
export function threeBeatHr(beats: readonly BeatSample[], t0 = -Infinity, t1 = Infinity): HrPoint[] {
  const kept = beats.filter(b => b.valid && b.t - b.rr >= t0 && b.t <= t1);
  const out: HrPoint[] = [];
  for (let i = 1; i < kept.length - 1; i++) {
    out.push({ t: kept[i].t, hr: 60000 / median([kept[i - 1].rr, kept[i].rr, kept[i + 1].rr]) });
  }
  return out;
}

/** Share of [t0, t1] covered by kept beats, 0 to 1. */
export function beatCoverage(beats: readonly BeatSample[], t0: number, t1: number): number {
  if (!(t1 > t0)) return 0;
  let covered = 0;
  for (const b of beats) {
    if (b.valid) covered += Math.max(0, Math.min(t1, b.t) - Math.max(t0, b.t - b.rr));
  }
  return Math.min(1, covered / (t1 - t0));
}

function windowHr(beats: readonly BeatSample[], t0: number, t1: number): number | null {
  const rrs = beats.filter(b => b.valid && b.t > t0 && b.t <= t1).map(b => b.rr);
  return rrs.length >= 3 ? 60000 / avg(rrs) : null;
}

/** RMSSD over pairs of neighbouring kept beats, so a rejected beat never joins its two sides. */
function windowRmssd(beats: readonly BeatSample[], t0: number, t1: number): number | null {
  let kept = 0;
  let sum = 0;
  let pairs = 0;
  let prev: BeatSample | null = null;
  for (const b of beats) {
    if (b.t - b.rr < t0 || b.t > t1) continue;
    if (b.valid) {
      kept++;
      if (prev) {
        sum += (b.rr - prev.rr) ** 2;
        pairs++;
      }
    }
    prev = b.valid ? b : null;
  }
  return kept >= MIN_RMSSD_BEATS && pairs > 0 ? Math.sqrt(sum / pairs) : null;
}

/** Heart rate and RMSSD over up to 60 s of rest; null with under 30 s of beats. */
export function measureRest(beats: readonly BeatSample[], t0: number, t1: number): RestResult | null {
  const seconds = (beatCoverage(beats, t0, t1) * (t1 - t0)) / 1000;
  const hr = windowHr(beats, t0, t1);
  if (hr === null || seconds < MIN_REST_WINDOW_SEC) return null;
  const rmssd = windowRmssd(beats, t0, t1);
  return { hr: round1(hr), rmssd: rmssd === null ? null : round1(rmssd), seconds: Math.round(seconds) };
}

function slopePerSec(points: readonly { x: number; y: number }[]): number | null {
  if (points.length < 4) return null;
  const mx = avg(points.map(p => p.x));
  const my = avg(points.map(p => p.y));
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.x - mx) * (p.y - my);
    den += (p.x - mx) ** 2;
  }
  return den > 0 ? num / den : null;
}

function measureSettle(
  beats: readonly BeatSample[],
  baselineHr: number,
  endMs: number,
  untilMs: number
): number | null {
  const kept = beats.filter(b => b.valid && b.t > endMs && b.t <= untilMs);
  let since: number | null = null;
  for (let i = 2; i < kept.length - 2; i++) {
    const hr = 60000 / median(kept.slice(i - 2, i + 3).map(b => b.rr));
    if (Math.abs(hr - baselineHr) <= baselineHr * SETTLE_BAND) {
      if (since === null) since = kept[i].t;
      if (kept[i].t - since >= SETTLE_SEC * 1000) return (since - endMs) / 1000;
    } else {
      since = null;
    }
  }
  return null;
}

/** `beats` come from cleanHoldBeats. */
export function measureHold(
  beats: readonly BeatSample[],
  mark: HoldMark,
  baselineHr: number | null
): HoldResult {
  const { startMs, endMs } = mark;
  const coverage = beatCoverage(beats, startMs, endMs);
  const base = {
    index: mark.index,
    lung: mark.lung,
    holdSec: round1((endMs - startMs) / 1000),
    targetSec: mark.targetSec,
    endedBy: mark.endedBy,
    chargeBreaths: mark.chargeBreaths,
    cleanPct: Math.round(coverage * 100)
  };
  if (coverage < MIN_CLEAN_FRACTION) return { ...base, ...EMPTY_BODY };

  const startHr = windowHr(beats, startMs - 10000, startMs);
  const inHold = threeBeatHr(beats, startMs, endMs);
  const lowest = inHold.reduce<HrPoint | null>((lo, p) => (lo === null || p.hr < lo.hr ? p : lo), null);
  const drop = startHr !== null && lowest !== null ? startHr - lowest.hr : null;
  const slope =
    lowest === null
      ? null
      : slopePerSec(inHold.filter(p => p.t <= lowest.t).map(p => ({ x: (p.t - startMs) / 1000, y: p.hr })));

  const afterEnd = Math.min(mark.nextMs ?? Infinity, endMs + REBOUND_WINDOW_SEC * 1000);
  const rebound = threeBeatHr(beats, endMs, afterEnd).reduce<HrPoint | null>(
    (hi, p) => (hi === null || p.hr > hi.hr ? p : hi),
    null
  );
  const settle =
    baselineHr === null ? null : measureSettle(beats, baselineHr, endMs, mark.nextMs ?? Infinity);
  const endHr = windowHr(beats, Math.max(startMs, endMs - 5000), endMs);
  const rmssd = windowRmssd(beats, startMs, endMs);

  return {
    ...base,
    startHr: startHr === null ? null : round1(startHr),
    lowestHr: lowest === null ? null : round1(lowest.hr),
    lowestAtSec: lowest === null ? null : round1((lowest.t - startMs) / 1000),
    dropBpm: drop === null ? null : round1(drop),
    dropPct: drop === null || startHr === null ? null : round1((100 * drop) / startHr),
    slowingPer10s: slope === null ? null : round1(-slope * 10),
    endHr: endHr === null ? null : round1(endHr),
    reboundHr: rebound === null ? null : round1(rebound.hr),
    reboundAtSec: rebound === null ? null : round1((rebound.t - endMs) / 1000),
    settleSec: settle === null ? null : Math.round(settle),
    holdRmssd: rmssd === null ? null : round1(rmssd)
  };
}

/** Heart rate right now against the 10 s before the hold. Null when the last beats are stale. */
export function liveHoldHr(
  beats: readonly BeatSample[],
  holdStartMs: number,
  nowMs: number
): { hr: number; startHr: number | null } | null {
  const kept = beats.filter(b => b.valid).slice(-3);
  if (kept.length < 3 || nowMs - kept[2].t > 6000) return null;
  return {
    hr: 60000 / median(kept.map(b => b.rr)),
    startHr: windowHr(beats, holdStartMs - 10000, holdStartMs)
  };
}

// --- Across days ---

export interface RetentionProgress {
  sessions: number;
  bestSec: number;
  medianHoldSec: number | null;
  typicalDropBpm: number | null;
  /** Change per session over the last 30 sessions; null under 3 sessions. */
  holdTrendSec: number | null;
  dropTrendBpm: number | null;
  /** Oldest first. */
  points: { startedAt: number; holdSec: number; dropBpm: number | null }[];
}

export function bestHoldSec(sessions: readonly RetentionSession[], lung: HoldLung): number {
  let best = 0;
  for (const s of sessions) for (const h of s.holds) if (h.lung === lung) best = Math.max(best, h.holdSec);
  return best;
}

/** `sessions` newest first, as stored. */
export function summarizeRetention(sessions: readonly RetentionSession[], lung: HoldLung): RetentionProgress {
  const withHolds = sessions
    .map(s => ({ startedAt: s.startedAt, holds: s.holds.filter(h => h.lung === lung) }))
    .filter(s => s.holds.length > 0);
  const recent = withHolds.slice(0, 30);
  const drops = recent.flatMap(s => s.holds.flatMap(h => (h.dropBpm === null ? [] : [h.dropBpm])));
  const points = recent
    .map(s => {
      const d = s.holds.flatMap(h => (h.dropBpm === null ? [] : [h.dropBpm]));
      return {
        startedAt: s.startedAt,
        holdSec: Math.max(...s.holds.map(h => h.holdSec)),
        dropBpm: d.length ? round1(median(d)) : null
      };
    })
    .reverse();
  const trend = (vals: (number | null)[]) => {
    const pts = vals.flatMap((y, x) => (y === null ? [] : [{ x, y }]));
    if (pts.length < 3) return null;
    const mx = avg(pts.map(p => p.x));
    const my = avg(pts.map(p => p.y));
    const den = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0);
    return Math.round((100 * pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0)) / den) / 100;
  };
  const lastTen = withHolds.slice(0, 10).flatMap(s => s.holds.map(h => h.holdSec));
  return {
    sessions: withHolds.length,
    bestSec: bestHoldSec(sessions, lung),
    medianHoldSec: lastTen.length ? round1(median(lastTen)) : null,
    typicalDropBpm: drops.length ? round1(median(drops)) : null,
    holdTrendSec: trend(points.map(p => p.holdSec)),
    dropTrendBpm: trend(points.map(p => p.dropBpm)),
    points
  };
}
