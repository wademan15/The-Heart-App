/**
 * Runs the two-minute reading. It lives outside React so the reading keeps going
 * while the person looks at another part of the app.
 */
import { captureCosmicContext } from './cosmicContext.ts';
import { computeReadingNumbers, DAILY_READING_SEC, saveDailyReading, takeLastSeconds } from './dailyReading.ts';
import { getLiveHeart } from './liveHeart.ts';
import { liveSessionGate } from './liveSessionGate.ts';

export type ReadingStop = 'signal_lost' | 'paced' | 'unclear' | 'storage';

export interface ReadingRun {
  running: boolean;
  remainingSec: number;
  /** Why the last run ended without a result. */
  stopped: ReadingStop | null;
}

/** Silence this long means beats are missing from the two minutes. */
const MAX_BEAT_GAP_MS = 6000;
const TICK_MS = 500;

let run: ReadingRun = { running: false, remainingSec: DAILY_READING_SEC, stopped: null };
let timer: ReturnType<typeof setInterval> | null = null;
let endsAt = 0;
const listeners = new Set<() => void>();

function set(next: ReadingRun) {
  run = next;
  listeners.forEach(fn => fn());
}

function stop(reason: ReadingStop | null) {
  if (timer !== null) clearInterval(timer);
  timer = null;
  liveSessionGate.set('daily-reading', false);
  set({ running: false, remainingSec: DAILY_READING_SEC, stopped: reason });
}

function tick() {
  const heart = getLiveHeart();
  const now = Date.now();
  if (!heart.source || now - heart.rrAt > MAX_BEAT_GAP_MS) return stop('signal_lost');
  if (heart.isPaced) return stop('paced');
  const remainingSec = Math.max(0, Math.ceil((endsAt - now) / 1000));
  if (remainingSec > 0) {
    if (remainingSec !== run.remainingSec) set({ ...run, remainingSec });
    return;
  }
  const numbers = computeReadingNumbers(takeLastSeconds(heart.rrIntervals, DAILY_READING_SEC));
  if (!numbers) return stop('unclear');
  const saved = saveDailyReading({
    ...numbers,
    timestamp: now,
    balance: heart.getBalance(),
    source: heart.source,
    context: captureCosmicContext(now)
  });
  stop(saved ? null : 'storage');
}

export function startDailyReading(): void {
  const heart = getLiveHeart();
  if (run.running || !heart.source || heart.isPaced) return;
  endsAt = Date.now() + DAILY_READING_SEC * 1000;
  liveSessionGate.set('daily-reading', true);
  set({ running: true, remainingSec: DAILY_READING_SEC, stopped: null });
  timer = setInterval(tick, TICK_MS);
}

export const cancelDailyReading = (): void => stop(null);
export const getReadingRun = (): ReadingRun => run;

export function subscribeReadingRun(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
