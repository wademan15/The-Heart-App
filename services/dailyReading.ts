/**
 * Daily reading: two minutes of natural breathing on a real sensor, scored against the
 * person's own normal range. Beat repair and HRV come from the engine's own functions, run
 * over exactly the beats of the reading.
 */
import { reconstructBeatsKamath } from './beatReconstruction.ts';
import { toDateKey } from './calmSessionJournal.ts';
import type { CosmicContext } from './cosmicContext.ts';
import { VagalAnalyzer } from './signalProcessing.ts';

export const DAILY_READING_SEC = 120;
export const DAILY_READINGS_STORAGE_KEY = 'heartapp_daily_readings_v1';
export const MIN_READINGS_FOR_RANGE = 5;
export const RANGE_DAYS = 60;
const TREND_DAYS = 7;
const MAX_READINGS = 1500;
/** Share of the two minutes that must be covered by beats. */
const MIN_COVERAGE = 0.85;

export interface DailyReading {
  id: string;
  timestamp: number;
  dateKey: string;
  restingBpm: number;
  rmssdMs: number;
  lnRmssd: number;
  sdnnMs: number;
  balance: number;
  /** Share of beats that had to be repaired, 0 to 1. */
  repairedShare: number;
  beats: number;
  source: 'hardware' | 'camera';
  context: CosmicContext;
  tags?: string[];
}

export type ReadingNumbers = Pick<
  DailyReading,
  'restingBpm' | 'rmssdMs' | 'lnRmssd' | 'sdnnMs' | 'repairedShare' | 'beats'
>;

/** The newest beats that fit inside the last `sec` seconds. */
export function takeLastSeconds(rr: readonly number[], sec: number): number[] {
  let left = sec * 1000;
  let i = rr.length;
  while (i > 0 && rr[i - 1] <= left) left -= rr[--i];
  return rr.slice(i);
}

/** Returns null when too few beats arrived or too many needed repair to trust the numbers. */
export function computeReadingNumbers(rr: readonly number[], sec = DAILY_READING_SEC): ReadingNumbers | null {
  const covered = rr.reduce((a, b) => a + b, 0) / 1000;
  if (rr.length < 40 || covered < sec * MIN_COVERAGE) return null;
  const rec = reconstructBeatsKamath(rr);
  if (rec.epochRejected) return null;
  const { metrics } = VagalAnalyzer.process(rec.nnIntervals, 35);
  if (!(metrics.rmssd > 1) || !(metrics.meanHr > 0)) return null;
  return {
    restingBpm: Number(metrics.meanHr.toFixed(1)),
    rmssdMs: Number(metrics.rmssd.toFixed(1)),
    lnRmssd: Number(Math.log(metrics.rmssd).toFixed(3)),
    sdnnMs: Number(metrics.sdnn.toFixed(1)),
    repairedShare: Number((1 - rec.validEpochPct / 100).toFixed(3)),
    beats: rr.length
  };
}

// ---------------------------------------------------------------------------
// Normal range and trend
// ---------------------------------------------------------------------------

/** Whole calendar days from a date key, so summer time never shifts a day. */
export function dayIndex(dateKey: string): number {
  return Math.round(Date.parse(`${dateKey}T00:00:00Z`) / 86400_000);
}

export type RangeState = 'within' | 'above' | 'below';

export interface NormalRange {
  /** Readings the range rests on: the 60 days before the scored reading. */
  n: number;
  mean: number;
  sd: number;
  low: number;
  high: number;
  state: RangeState;
}

/**
 * Scores one reading against the readings of the 60 days before it (mean plus and minus one
 * standard deviation of ln RMSSD). The scored reading is left out of its own range.
 * null until five readings exist in the window, the scored one included.
 */
export function computeNormalRange(readings: readonly DailyReading[], target: DailyReading): NormalRange | null {
  const day = dayIndex(target.dateKey);
  const base = readings
    .filter(r => {
      const ago = day - dayIndex(r.dateKey);
      return ago > 0 && ago <= RANGE_DAYS;
    })
    .map(r => r.lnRmssd);
  if (base.length + 1 < MIN_READINGS_FOR_RANGE) return null;
  const mean = base.reduce((a, b) => a + b, 0) / base.length;
  const sd = Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / (base.length - 1));
  const low = mean - sd;
  const high = mean + sd;
  const state = target.lnRmssd > high ? 'above' : target.lnRmssd < low ? 'below' : 'within';
  return { n: base.length, mean, sd, low, high, state };
}

/** 7-day rolling mean of ln RMSSD at each reading, oldest first. */
export function computeRollingMean(readings: readonly DailyReading[]): { day: number; mean: number; n: number }[] {
  const points = readings
    .map(r => ({ day: dayIndex(r.dateKey), v: r.lnRmssd }))
    .sort((a, b) => a.day - b.day);
  return points.map(p => {
    const win = points.filter(q => q.day <= p.day && q.day > p.day - TREND_DAYS);
    return { day: p.day, mean: win.reduce((a, b) => a + b.v, 0) / win.length, n: win.length };
  });
}

/** Days in a row with a reading, ending today or yesterday. */
export function computeReadingStreak(readings: readonly DailyReading[], nowMs = Date.now()): number {
  const days = new Set(readings.map(r => dayIndex(r.dateKey)));
  const today = dayIndex(toDateKey(nowMs));
  let cursor = days.has(today) ? today : today - 1;
  let streak = 0;
  while (days.has(cursor--)) streak++;
  return streak;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

type Listener = (readings: DailyReading[]) => void;
const listeners = new Set<Listener>();

const isReading = (r: any): r is DailyReading =>
  Boolean(r) &&
  typeof r.id === 'string' &&
  typeof r.dateKey === 'string' &&
  Number.isFinite(r.timestamp) &&
  Number.isFinite(dayIndex(r.dateKey)) &&
  Number.isFinite(r.lnRmssd) &&
  (r.source === 'hardware' || r.source === 'camera');

/** Newest first. */
export function loadDailyReadings(): DailyReading[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(DAILY_READINGS_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter(isReading).sort((a, b) => b.timestamp - a.timestamp) : [];
  } catch {
    return [];
  }
}

/** False when the browser refused to store it. */
function save(readings: DailyReading[]): boolean {
  const next = readings.slice(0, MAX_READINGS);
  try {
    localStorage.setItem(DAILY_READINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  listeners.forEach(fn => fn(next));
  return true;
}

export function subscribeDailyReadings(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** One reading counts per day: a later one replaces it and keeps the day's tags. */
export function saveDailyReading(input: Omit<DailyReading, 'id' | 'dateKey'>): DailyReading | null {
  const dateKey = toDateKey(input.timestamp);
  const all = loadDailyReadings();
  const earlier = all.find(r => r.dateKey === dateKey);
  const reading: DailyReading = {
    ...input,
    tags: input.tags ?? earlier?.tags,
    id: `reading-${input.timestamp}`,
    dateKey
  };
  return save([reading, ...all.filter(r => r.dateKey !== dateKey)]) ? reading : null;
}

export function updateDailyReadingTags(id: string, tags: string[]): void {
  save(loadDailyReadings().map(r => (r.id === id ? { ...r, tags } : r)));
}

export function deleteDailyReading(id: string): void {
  save(loadDailyReadings().filter(r => r.id !== id));
}
