/**
 * Statistics behind the averaged beat: how sure each interval is, and how the beat changes
 * between two kinds of moments. Pure functions over beats that are already lined up.
 */
import { parabolicOffset, TYPICAL_QRS_LEAD_MS } from './beatAverage.ts';
import {
  computeEnsembleConsistency,
  detectScgFiducials,
  type ScgDetectionMode
} from './seismicDsp.ts';

export type ValveInterval = 'pep' | 'ivct' | 'lvet' | 'total' | 'ratio';

/** Half-width of the 95% interval (Student-t jackknife). Times in ms, ratio unitless. Null where unavailable. */
export type ValveErrors = Record<ValveInterval, number | null>;

/** Two-tailed 95% Student-t critical values for df = 1..30; normal 1.96 beyond. */
const T_CRIT_95 = [
  0,
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
  2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042
];
const tCrit95 = (df: number): number => (df >= 1 && df <= 30 ? T_CRIT_95[df] : 1.96);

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
 * again. Propagates shared t_AO covariance directly for total (R->AC) and PEP/LVET ratio.
 */
export function valveErrors(
  beats: readonly Float32Array[],
  bpm: number | null,
  mode: ScgDetectionMode,
  pepMs: number | null
): ValveErrors {
  const none: ValveErrors = { pep: null, ivct: null, lvet: null, total: null, ratio: null };
  const n = beats.length;
  if (n < 6) return none;
  const runs = { ao: [] as number[], mc: [] as number[], ac: [] as number[] };
  for (let skip = 0; skip < n; skip++) {
    const average = mean(beats, skip);
    const { markers } = detectScgFiducials(average, bpm, mode, pepMs);
    for (const key of ['ao', 'mc', 'ac'] as const) {
      const at = markers[key];
      runs[key].push(at === null ? NaN : at + parabolicOffset(average, at));
    }
  }
  const crit = tCrit95(n - 1);
  const jackSe = (values: number[]): number | null => {
    if (values.some(v => !Number.isFinite(v))) return null;
    const m = values.reduce((a, b) => a + b, 0) / n;
    return Math.sqrt(((n - 1) / n) * values.reduce((a, v) => a + (v - m) ** 2, 0));
  };
  const halfWidthMs = (values: number[]): number | null => {
    const se = jackSe(values);
    return se === null ? null : Math.max(1, Math.round(crit * se * 5));
  };
  const gated = mode === 'ECG_GATED' && pepMs !== null;
  let ratioErr: number | null = null;
  if (gated && runs.ao.every(Number.isFinite) && runs.ac.every(Number.isFinite)) {
    const baseAo = runs.ao.reduce((a, b) => a + b, 0) / n;
    const ratios = runs.ao.map((ao, i) => {
      const pepQrs = pepMs + (ao - baseAo) * 5 + TYPICAL_QRS_LEAD_MS;
      const lvet = (runs.ac[i] - ao) * 5;
      return lvet > 120 ? pepQrs / lvet : NaN;
    });
    const se = jackSe(ratios);
    ratioErr = se === null ? null : crit * se;
  }
  return {
    // With the ECG the beats are lined up on the R peak, so the opening and closure both move with it
    pep: gated ? halfWidthMs(runs.ao) : null,
    ivct: halfWidthMs(runs.ao.map((ao, i) => ao - runs.mc[i])),
    lvet: halfWidthMs(runs.ac.map((ac, i) => ac - runs.ao[i])),
    total: gated ? halfWidthMs(runs.ac) : null,
    ratio: ratioErr
  };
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
