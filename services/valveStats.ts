/**
 * Statistics behind the averaged beat: how sure each interval is, and how the beat changes
 * between two kinds of moments. Pure functions over beats that are already lined up.
 */
import {
  computeEnsembleConsistency,
  detectScgFiducials,
  type ScgDetectionMode
} from './seismicDsp.ts';

export type ValveInterval = 'pep' | 'ivct' | 'lvet';

/** Half-width of the 95% interval of each time, in ms. Null where it cannot be worked out. */
export type ValveErrors = Record<ValveInterval, number | null>;

const mean = (beats: readonly Float32Array[], skip = -1): Float32Array => {
  const out = new Float32Array(beats[0].length);
  const n = beats.length - (skip >= 0 ? 1 : 0);
  beats.forEach((beat, i) => {
    if (i !== skip) for (let k = 0; k < out.length; k++) out[k] += beat[k] / n;
  });
  return out;
};

/**
 * Jackknife: the average is made again with each beat left out in turn, and the valves are timed
 * again. How much the times move says how sure they are.
 */
export function valveErrors(
  beats: readonly Float32Array[],
  bpm: number | null,
  mode: ScgDetectionMode,
  pepMs: number | null
): ValveErrors {
  const none: ValveErrors = { pep: null, ivct: null, lvet: null };
  const n = beats.length;
  if (n < 6) return none;
  const runs = { ao: [] as number[], mc: [] as number[], ac: [] as number[] };
  for (let skip = 0; skip < n; skip++) {
    const average = mean(beats, skip);
    const { markers } = detectScgFiducials(average, bpm, mode, pepMs);
    for (const key of ['ao', 'mc', 'ac'] as const) {
      const at = markers[key];
      runs[key].push(at === null ? NaN : at + peakOffset(average, at));
    }
  }
  const halfWidth = (values: number[]): number | null => {
    if (values.some(v => !Number.isFinite(v))) return null;
    const m = values.reduce((a, b) => a + b, 0) / n;
    const se = Math.sqrt(((n - 1) / n) * values.reduce((a, v) => a + (v - m) ** 2, 0));
    return Math.max(1, Math.round(1.96 * se * 5));
  };
  return {
    // With the ECG the beats are lined up on the R peak, so the opening itself moves
    pep: mode === 'ECG_GATED' && pepMs !== null ? halfWidth(runs.ao) : null,
    ivct: halfWidth(runs.ao.map((ao, i) => ao - runs.mc[i])),
    lvet: halfWidth(runs.ac.map((ac, i) => ac - runs.ao[i]))
  };
}

/** Where between the 5 ms points the top of a deflection lies. */
function peakOffset(y: Float32Array, i: number): number {
  if (i <= 0 || i >= y.length - 1) return 0;
  const bend = y[i - 1] - 2 * y[i] + y[i + 1];
  return Math.abs(bend) < 1e-12 ? 0 : Math.max(-0.5, Math.min(0.5, (0.5 * (y[i - 1] - y[i + 1])) / bend));
}

export interface BeatGroup {
  mean: Float32Array;
  count: number;
}

/** The averaged beat after short gaps against the one after long gaps: a heart that fills longer pushes longer. */
export function splitByGap(
  beats: readonly Float32Array[],
  gaps: readonly number[]
): { faster: BeatGroup; slower: BeatGroup; gapMs: [number, number] } | null {
  const pairs = beats.map((beat, i) => ({ beat, gap: gaps[i] })).filter(p => p.gap > 300 && p.gap < 2000);
  if (pairs.length < 10) return null;
  pairs.sort((a, b) => a.gap - b.gap);
  const half = pairs.length >> 1;
  const group = (list: typeof pairs): BeatGroup => ({ mean: mean(list.map(p => p.beat)), count: list.length });
  const middle = (list: typeof pairs) => list[list.length >> 1].gap;
  const short = pairs.slice(0, half);
  const long = pairs.slice(-half);
  return { faster: group(short), slower: group(long), gapMs: [middle(short), middle(long)] };
}

/** How strong and how alike the taps were in one half of the breath test. */
export interface TapReading {
  /** Height of the opening tap over the noise around it, in mG. */
  tapMg: number;
  match: number;
  bpm: number | null;
}

export function readTaps(beats: readonly Float32Array[], bpm: number | null): TapReading | null {
  if (beats.length < 4) return null;
  const average = mean(beats);
  let top = 0;
  for (let k = 20; k <= 42; k++) top = Math.max(top, Math.abs(average[k]));
  return { tapMg: top * 1000, match: computeEnsembleConsistency(beats, average), bpm };
}

/** What slow breathing did to the taps, in plain words. A change under a tenth is no change. */
export function compareTaps(before: TapReading, after: TapReading): 'stronger' | 'softer' | 'same' {
  const change = (after.tapMg - before.tapMg) / Math.max(0.5, before.tapMg);
  return change > 0.1 ? 'stronger' : change < -0.1 ? 'softer' : 'same';
}
