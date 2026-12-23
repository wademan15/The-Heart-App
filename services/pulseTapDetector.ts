export interface PulseTapReading {
  /** Most recent valid inter-beat interval in milliseconds (null until >= 2 valid taps). */
  rrMs: number | null;
  /** Trimmed mean heart rate in BPM (null until >= 4 valid taps). */
  bpm: number | null;
  /** Root mean square of successive differences over recent intervals (null until >= 4 valid taps). */
  rmssd: number | null;
  /** Rhythm steadiness 0..100 based on coefficient of variation (null until >= 4 valid taps). */
  steadinessPct: number | null;
  /** Count of valid inter-beat intervals stored in the rolling window (max 14). */
  intervalCount: number;
  /** Count of valid taps recorded in the current streak. */
  tapCount: number;
  /** True when the tap was ignored as debounce (< 260 ms). */
  ignoredBounce: boolean;
  /** True when a gap > 2600 ms cleared the previous streak. */
  wasReset: boolean;
}

const MIN_INTERVAL_MS = 260;
const MAX_GAP_RESET_MS = 2600;
const MAX_INTERVAL_WINDOW = 14;
const MIN_TAPS_FOR_ESTIMATE = 4;
const MIN_BPM = 35;
const MAX_BPM = 195;

function computeTrimmedMean(values: number[]): number {
  if (values.length === 0) return 0;
  if (values.length < 4) {
    return values.reduce((acc, v) => acc + v, 0) / values.length;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const trimCount = Math.max(1, Math.floor(sorted.length * 0.15));
  const slice = sorted.slice(trimCount, sorted.length - trimCount);
  const target = slice.length > 0 ? slice : sorted;
  return target.reduce((acc, v) => acc + v, 0) / target.length;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export class PulseTapDetector {
  private lastTapMs: number | null = null;
  private intervals: number[] = [];
  private tapCount = 0;

  reset(): void {
    this.lastTapMs = null;
    this.intervals = [];
    this.tapCount = 0;
  }

  getState(): PulseTapReading {
    return this.buildReading(false, false);
  }

  tap(nowMs: number = Date.now()): PulseTapReading {
    if (!Number.isFinite(nowMs)) {
      return this.buildReading(false, false);
    }

    if (this.lastTapMs === null) {
      this.lastTapMs = nowMs;
      this.tapCount = 1;
      return this.buildReading(false, false);
    }

    const deltaMs = nowMs - this.lastTapMs;

    if (deltaMs < 0 || deltaMs > MAX_GAP_RESET_MS) {
      this.intervals = [];
      this.lastTapMs = nowMs;
      this.tapCount = 1;
      return this.buildReading(false, true);
    }

    if (deltaMs < MIN_INTERVAL_MS) {
      return this.buildReading(true, false);
    }

    this.lastTapMs = nowMs;
    this.tapCount += 1;
    this.intervals.push(deltaMs);
    if (this.intervals.length > MAX_INTERVAL_WINDOW) {
      this.intervals.shift();
    }

    return this.buildReading(false, false);
  }

  private buildReading(ignoredBounce: boolean, wasReset: boolean): PulseTapReading {
    const intervalCount = this.intervals.length;
    const rrMs = intervalCount > 0 ? Math.round(this.intervals[intervalCount - 1]) : null;

    if (this.tapCount < MIN_TAPS_FOR_ESTIMATE || intervalCount < MIN_TAPS_FOR_ESTIMATE - 1) {
      return {
        rrMs,
        bpm: null,
        rmssd: null,
        steadinessPct: null,
        intervalCount,
        tapCount: this.tapCount,
        ignoredBounce,
        wasReset,
      };
    }

    const meanRr = computeTrimmedMean(this.intervals);
    const rawBpm = meanRr > 0 ? 60000 / meanRr : 0;
    const bpm = Math.round(clamp(rawBpm, MIN_BPM, MAX_BPM));

    let sumSqDiff = 0;
    let diffCount = 0;
    for (let i = 1; i < this.intervals.length; i += 1) {
      const diff = this.intervals[i] - this.intervals[i - 1];
      sumSqDiff += diff * diff;
      diffCount += 1;
    }
    const rmssd = diffCount > 0 ? Math.round(Math.sqrt(sumSqDiff / diffCount)) : 0;

    const avg = this.intervals.reduce((acc, v) => acc + v, 0) / intervalCount;
    const variance =
      this.intervals.reduce((acc, v) => acc + (v - avg) * (v - avg), 0) / intervalCount;
    const stdDev = Math.sqrt(variance);
    const cv = avg > 0 ? stdDev / avg : 1;
    // Map CV: 0.00 -> 100%, 0.25 -> 0%
    const steadinessPct = Math.round(clamp((1 - cv / 0.25) * 100, 0, 100));

    return {
      rrMs,
      bpm,
      rmssd,
      steadinessPct,
      intervalCount,
      tapCount: this.tapCount,
      ignoredBounce,
      wasReset,
    };
  }
}
