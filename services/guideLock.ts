/**
 * Is the heart moving with the breathing guide?
 *
 * Breathing in speeds the heart up and breathing out slows it down. When a person follows the guide, their
 * heart rate rises and falls once per guide cycle, always at the same point of it. This fits one wave at the
 * guide's own pace to the last minute of heart rate, with one overtone because hearts speed up faster than
 * they slow down, and asks how much of the heart's movement that wave explains.
 */

export interface TimedBeat {
  /** Beat time in ms. */
  t: number;
  /** Interval before the beat in ms. */
  rr: number;
}

export interface GuideLock {
  /** Share of the heart's movement that follows the guide, 0 to 1, with what chance alone would give taken off. */
  follow: number;
  /** How far the heart swings with each guided breath, peak to trough in beats a minute. */
  swingBpm: number;
  /** Seconds of guided breathing this rests on. */
  seconds: number;
  ready: boolean;
}

export const GUIDE_WINDOW_SEC = 60;
/** Under 45 s, chance explains too much of the curve: free breathing reached 0.8 at half a minute. */
export const GUIDE_MIN_SEC = 45;
const MIN_CYCLES = 3;
const STEP_MS = 250;
/** Heart rate keeps about this many independent values a second, which is what chance has to work with. */
const FREE_VALUES_PER_SEC = 0.55;
/** The slow drift set aside first is a curve of this order. */
const DRIFT_ORDER = 3;
const NOT_READY: GuideLock = { follow: 0, swingBpm: 0, seconds: 0, ready: false };

const median = (a: readonly number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : 0;
};

/** Heart rate at an even step, with intervals far from their neighbours left out. */
function heartRateCurve(beats: readonly TimedBeat[], fromMs: number, toMs: number): { t: number[]; hr: number[] } {
  const near = beats.filter(b => b.t >= fromMs - 3000 && b.t <= toMs && b.rr > 250 && b.rr < 2500);
  const mid = median(near.map(b => b.rr));
  const good = near.filter((b, i) => {
    const around = median(near.slice(Math.max(0, i - 2), i + 3).map(x => x.rr));
    return Math.abs(b.rr - around) < 0.3 * mid;
  });
  const t: number[] = [];
  const hr: number[] = [];
  let k = 0;
  for (let at = fromMs; at <= toMs; at += STEP_MS) {
    while (k + 1 < good.length && good[k + 1].t < at) k++;
    const a = good[k];
    const b = good[k + 1];
    if (!a || !b || at < a.t || b.t - a.t > 4000) continue;
    const u = (at - a.t) / (b.t - a.t);
    t.push(at);
    hr.push((60000 / a.rr) * (1 - u) + (60000 / b.rr) * u);
  }
  return { t, hr };
}

/** Least squares by elimination. Returns null when the columns cannot be told apart. */
function solve(columns: readonly number[][], y: readonly number[]): number[] | null {
  const n = columns.length;
  const m = columns.map((c, i) => [...columns.map(d => c.reduce((s, v, k) => s + v * d[k], 0)), c.reduce((s, v, k) => s + v * y[k], 0), i]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    if (Math.abs(m[p][i]) < 1e-9) return null;
    [m[i], m[p]] = [m[p], m[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = m[r][i] / m[i][i];
      for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c];
    }
  }
  return m.slice(0, n).map((row, i) => row[n] / row[i]);
}

const errorOf = (columns: readonly number[][], w: readonly number[], y: readonly number[]): number =>
  y.reduce((s, v, k) => s + (v - columns.reduce((a, c, i) => a + c[k] * w[i], 0)) ** 2, 0);

/**
 * @param phaseAt the guide's own position in cycles (12.25 is a quarter into the thirteenth breath) at a time in ms.
 *   Using the real position keeps this right through sweeps, tapers and Auto-Tune, where the pace moves.
 * @param startedAtMs when the guide started. Beats before it say nothing about following.
 */
export function measureGuideLock(
  beats: readonly TimedBeat[],
  phaseAt: (tMs: number) => number,
  startedAtMs: number,
  nowMs: number
): GuideLock {
  const from = Math.max(startedAtMs, nowMs - GUIDE_WINDOW_SEC * 1000);
  const { t, hr } = heartRateCurve(beats, from, nowMs);
  const seconds = (t.length * STEP_MS) / 1000;
  if (seconds < GUIDE_MIN_SEC || phaseAt(nowMs) - phaseAt(from) < MIN_CYCLES) return { ...NOT_READY, seconds };
  const mid = (from + nowMs) / 2;
  const half = Math.max(1, (nowMs - from) / 2);
  // The heart settles over the first breaths and drifts later on. A slow curve is not breathing, so it is set aside first.
  const line = Array.from({ length: DRIFT_ORDER + 1 }, (_, p) => t.map(x => ((x - mid) / half) ** p));
  const turn = t.map(x => 2 * Math.PI * (phaseAt(x) % 1));
  const wave = [turn.map(Math.cos), turn.map(Math.sin), turn.map(a => Math.cos(2 * a)), turn.map(a => Math.sin(2 * a))];
  const flat = solve(line, hr);
  const all = [...line, ...wave];
  const w = solve(all, hr);
  if (!flat || !w) return { ...NOT_READY, seconds };
  const before = errorOf(line, flat, hr);
  if (!(before / hr.length > 0.01)) return { ...NOT_READY, seconds }; // a heart rate that does not move at all
  const explained = 1 - errorOf(all, w, hr) / before;
  const free = FREE_VALUES_PER_SEC * seconds;
  const follow = Math.max(0, Math.min(1, 1 - ((1 - explained) * (free - 1)) / (free - 5)));
  const [c1, s1, c2, s2] = w.slice(line.length);
  let hi = -Infinity;
  let lo = Infinity;
  for (let i = 0; i < 48; i++) {
    const a = (2 * Math.PI * i) / 48;
    const v = c1 * Math.cos(a) + s1 * Math.sin(a) + c2 * Math.cos(2 * a) + s2 * Math.sin(2 * a);
    hi = Math.max(hi, v);
    lo = Math.min(lo, v);
  }
  return { follow, swingBpm: hi - lo, seconds, ready: true };
}

/** The guide's own position over time. Pace changes and jumps are kept, so a sweep or a taper stays right. */
export class GuideLog {
  private marks: { t: number; cycles: number; cycleMs: number }[] = [];
  startedAtMs: number | null = null;
  /** When the pace last changed. */
  paceSinceMs = 0;
  /** When the guide last started or stopped: beats from before then belong to other breathing. */
  toggledAtMs = 0;

  /** Where the guide stands now: `place` is the share of the running breath that is over, 0 to 1. */
  note(nowMs: number, place: number, cycleMs: number): void {
    if (!(cycleMs > 0)) return;
    if (this.startedAtMs === null) {
      this.startedAtMs = this.toggledAtMs = this.paceSinceMs = nowMs;
      this.marks = [{ t: nowMs, cycles: place, cycleMs }];
      return;
    }
    const last = this.marks[this.marks.length - 1];
    const expected = this.phaseAt(nowMs);
    const cycles = expected + shortestTurn(place - expected);
    const newPace = Math.abs(cycleMs - last.cycleMs) > 1;
    if (newPace) this.paceSinceMs = nowMs;
    if (!newPace && Math.abs(cycles - expected) < 0.01) return;
    this.marks.push({ t: nowMs, cycles, cycleMs });
    const from = nowMs - 2 * GUIDE_WINDOW_SEC * 1000;
    while (this.marks.length > 1 && this.marks[1].t < from) this.marks.shift();
  }

  stop(nowMs: number): void {
    if (this.startedAtMs === null) return;
    this.startedAtMs = null;
    this.toggledAtMs = nowMs;
  }

  /** Breaths since the start, with the place in the running one after the point. */
  phaseAt = (tMs: number): number => {
    let i = this.marks.length - 1;
    while (i > 0 && this.marks[i].t > tMs) i--;
    const m = this.marks[i];
    return m ? m.cycles + (tMs - m.t) / m.cycleMs : 0;
  };
}

/** The same turn as the shortest way round, -0.5 to 0.5. */
export const shortestTurn = (turns: number): number => turns - Math.round(turns);

export interface BreathShape {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

/** How the lungs move at a place in the guide's breath, in radians: 0 empty, pi full, 2 pi empty again. */
export function lungAngle(place: number, b: BreathShape): number {
  const at = (place - Math.floor(place)) * (b.inhale + b.holdIn + b.exhale + b.holdOut);
  if (at < b.inhale) return (Math.PI * at) / b.inhale;
  const out = at - b.inhale - b.holdIn;
  return Math.PI * (1 + Math.max(0, Math.min(1, out / b.exhale)));
}

/** Following starts here: 83% of guided minutes reach it and 0.6% of free ones, in 208 public recordings. */
export const FOLLOWING = 0.6;

export const guideLog = new GuideLog();
let lock: GuideLock | null = null;
const listeners = new Set<() => void>();

/** Null while no guide runs. */
export const getGuideLock = (): GuideLock | null => lock;

export function subscribeGuideLock(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Measures the newest minute against the running guide. Call once a second. */
export function updateGuideLock(beats: () => readonly TimedBeat[], nowMs: number): GuideLock | null {
  const from = guideLog.startedAtMs;
  if (from === null && lock === null) return null;
  lock = from === null ? null : measureGuideLock(beats(), guideLog.phaseAt, from, nowMs);
  listeners.forEach(fn => fn());
  return lock;
}
