/**
 * Places recorded ECG samples onto an even sample grid without resampling or altering any value.
 * Preserves dropouts as zero-filled gaps between runs and follows the strap's own crystal rate.
 */
import type { HeartFlightRecordingV1 } from './sessionRecorder.ts';

const NOMINAL_DT_MS = 1000 / 130;
const DT_TOLERANCE = 0.05;
const MIN_RUN_FOR_DT = 260;
const HW_EPOCH_BACK_JUMP_MS = 5000;
const HW_GAP_THRESHOLD_MS = 20;
const HOST_GAP_THRESHOLD_MS = 100;

export interface EcgRun {
  /** First grid index of this contiguous run (inclusive). */
  start: number;
  /** Grid index after the last sample of this run (exclusive). */
  end: number;
}

export interface EcgTimeline {
  /** Epoch ms of grid index 0 (= rec.startedAtMs + first run anchor). */
  startMs: number;
  /** Sample spacing in ms (measured from the longest run when possible). */
  dtMs: number;
  /** Whole grid in integer microvolts, with 0 in gaps between runs. */
  uV: Int16Array;
  /** Contiguous spans of real measured samples on the grid (end exclusive). */
  runs: EcgRun[];
  /** Number of real measured samples placed on the grid. */
  measured: number;
}

interface RawRun {
  rawStart: number;
  rawEnd: number;
}

interface PlacedRun {
  rawStart: number;
  rawEnd: number;
  gridStart: number;
}

/** In-place numeric median of a non-empty Float64Array. */
function medianInPlace(arr: Float64Array): number {
  const n = arr.length;
  if (n === 0) return 0;
  arr.sort();
  const mid = n >> 1;
  return (n & 1) === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) * 0.5;
}

/**
 * Lays out all ECG samples from a recording onto an even grid in integer microvolts.
 * Returns null when the recording contains no valid ECG samples.
 */
export function layOutEcg(
  rec: Pick<HeartFlightRecordingV1, 'startedAtMs' | 'ecg'>
): EcgTimeline | null {
  const batches = rec.ecg;
  if (!batches || batches.length === 0) return null;

  // Pass 1: count valid samples and check whether every sample carries a finite strap crystal time.
  let total = 0;
  let allHaveHwT = true;
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const n = Math.min(batch.t.length, batch.v.length);
    const hw = batch.hwT;
    for (let i = 0; i < n; i++) {
      const ti = batch.t[i];
      const vi = batch.v[i];
      if (!Number.isFinite(ti) || !Number.isFinite(vi)) continue;
      total += 1;
      if (allHaveHwT) {
        const hi = hw && i < hw.length ? hw[i] : null;
        if (typeof hi !== 'number' || !Number.isFinite(hi)) {
          allHaveHwT = false;
        }
      }
    }
  }
  if (total === 0) return null;

  // Pass 2: flatten batches into typed arrays with microvolt clamping.
  const rawUV = new Int16Array(total);
  const rawT = new Float64Array(total);
  const rawHwT = allHaveHwT ? new Float64Array(total) : null;

  let idx = 0;
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const n = Math.min(batch.t.length, batch.v.length);
    const hw = batch.hwT;
    for (let i = 0; i < n; i++) {
      const ti = batch.t[i];
      const vi = batch.v[i];
      if (!Number.isFinite(ti) || !Number.isFinite(vi)) continue;
      const uv = Math.round(vi * 1000);
      rawUV[idx] = uv < -32768 ? -32768 : uv > 32767 ? 32767 : uv;
      rawT[idx] = ti;
      if (rawHwT && hw) {
        rawHwT[idx] = hw[i] as number;
      }
      idx += 1;
    }
  }

  // Resolve sample times (relative to rec.startedAtMs) and strap restart epochs.
  const epochStarts: number[] = [0];
  let times: Float64Array;
  if (rawHwT) {
    for (let i = 1; i < total; i++) {
      if (rawHwT[i] < rawHwT[i - 1] - HW_EPOCH_BACK_JUMP_MS) {
        epochStarts.push(i);
      }
    }
    times = new Float64Array(total);
    for (let e = 0; e < epochStarts.length; e++) {
      const start = epochStarts[e];
      const end = e + 1 < epochStarts.length ? epochStarts[e + 1] : total;
      const len = end - start;
      const diffs = new Float64Array(len);
      for (let k = 0; k < len; k++) {
        diffs[k] = rawT[start + k] - rawHwT[start + k];
      }
      const offset = medianInPlace(diffs);
      for (let k = 0; k < len; k++) {
        times[start + k] = rawHwT[start + k] + offset;
      }
    }
  } else {
    times = rawT;
  }

  // Split into contiguous runs at gaps or strap restart epochs.
  const gapThreshold = allHaveHwT ? HW_GAP_THRESHOLD_MS : HOST_GAP_THRESHOLD_MS;
  const rawRuns: RawRun[] = [];
  let runStart = 0;
  let nextEpochIdx = 1;
  for (let i = 1; i < total; i++) {
    const isNewEpoch = nextEpochIdx < epochStarts.length && i === epochStarts[nextEpochIdx];
    if (isNewEpoch) nextEpochIdx += 1;
    if (isNewEpoch || times[i] - times[i - 1] > gapThreshold) {
      rawRuns.push({ rawStart: runStart, rawEnd: i });
      runStart = i;
    }
  }
  rawRuns.push({ rawStart: runStart, rawEnd: total });

  // Measure sample spacing on the longest run (slope between 10% and 90%).
  let longest = rawRuns[0];
  for (let r = 1; r < rawRuns.length; r++) {
    if (rawRuns[r].rawEnd - rawRuns[r].rawStart > longest.rawEnd - longest.rawStart) {
      longest = rawRuns[r];
    }
  }
  let dtMs = NOMINAL_DT_MS;
  const longestLen = longest.rawEnd - longest.rawStart;
  if (longestLen >= MIN_RUN_FOR_DT) {
    const i10 = longest.rawStart + Math.floor(longestLen * 0.1);
    const i90 = longest.rawStart + Math.floor(longestLen * 0.9);
    const measuredDt = (times[i90] - times[i10]) / (i90 - i10);
    if (
      Number.isFinite(measuredDt) &&
      Math.abs(measuredDt - NOMINAL_DT_MS) <= NOMINAL_DT_MS * DT_TOLERANCE
    ) {
      dtMs = measuredDt;
    }
  }

  // Anchor each run by the median of (time_i - i * dtMs) so stretched post-dropout packets do not skew it.
  const placed: PlacedRun[] = new Array(rawRuns.length);
  const runs: EcgRun[] = [];
  let firstAnchor = 0;
  let prevGridEnd = 0;

  for (let r = 0; r < rawRuns.length; r++) {
    const { rawStart, rawEnd } = rawRuns[r];
    const len = rawEnd - rawStart;
    const residuals = new Float64Array(len);
    for (let k = 0; k < len; k++) {
      residuals[k] = times[rawStart + k] - k * dtMs;
    }
    const anchor = medianInPlace(residuals);
    let gridStart: number;
    if (r === 0) {
      firstAnchor = anchor;
      gridStart = 0;
    } else {
      gridStart = Math.round((anchor - firstAnchor) / dtMs);
      if (gridStart < prevGridEnd) {
        gridStart = prevGridEnd;
      }
    }
    const gridEnd = gridStart + len;
    placed[r] = { rawStart, rawEnd, gridStart };
    if (runs.length > 0 && runs[runs.length - 1].end === gridStart) {
      runs[runs.length - 1].end = gridEnd;
    } else {
      runs.push({ start: gridStart, end: gridEnd });
    }
    prevGridEnd = gridEnd;
  }

  const uV = new Int16Array(prevGridEnd);
  for (let r = 0; r < placed.length; r++) {
    const { rawStart, rawEnd, gridStart } = placed[r];
    uV.set(rawUV.subarray(rawStart, rawEnd), gridStart);
  }

  return {
    startMs: rec.startedAtMs + firstAnchor,
    dtMs,
    uV,
    runs,
    measured: total
  };
}
