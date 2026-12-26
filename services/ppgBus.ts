// Lightweight main-thread ring buffer for raw optical PPG samples and ECG R-peak times.
// Fed per sample from useBioEngine so the Vascular scope can scroll smoothly at display
// rate instead of waiting for the once-per-beat HemodynamicMetrics snapshot.

const SAMPLE_CAP = 1024; // ~20 s at 50 Hz sim, ~34 s at 30 fps camera
const BEAT_CAP = 64;

const sampleT = new Float64Array(SAMPLE_CAP);
const sampleV = new Float32Array(SAMPLE_CAP);
const beatT = new Float64Array(BEAT_CAP);

let sampleHead = 0;
let sampleCount = 0;
let beatHead = 0;
let beatCount = 0;
let lastPushPerf = 0;

export function pushPpgSample(v: number, t: number): void {
  if (!Number.isFinite(v) || !Number.isFinite(t)) return;
  if (sampleCount > 0) {
    const newestIdx = (sampleHead - 1 + SAMPLE_CAP) % SAMPLE_CAP;
    if (t < sampleT[newestIdx] - 1000) {
      clearPpgBus();
    }
  }
  sampleT[sampleHead] = t;
  sampleV[sampleHead] = v;
  sampleHead = (sampleHead + 1) % SAMPLE_CAP;
  if (sampleCount < SAMPLE_CAP) sampleCount++;
  lastPushPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function pushRPeak(t: number): void {
  if (!Number.isFinite(t)) return;
  if (beatCount > 0) {
    const prevT = beatT[(beatHead - 1 + BEAT_CAP) % BEAT_CAP];
    if (t < prevT - 1000) {
      beatHead = beatCount = 0;
    } else if (Math.abs(t - prevT) < 220) {
      return;
    }
  }
  beatT[beatHead] = t;
  beatHead = (beatHead + 1) % BEAT_CAP;
  if (beatCount < BEAT_CAP) beatCount++;
}

/** Times of the latest R-peaks, oldest first, as epoch ms. */
export function readRecentRPeaks(): number[] {
  const out: number[] = [];
  for (let k = beatCount; k > 0; k--) out.push(beatT[(beatHead - k + BEAT_CAP) % BEAT_CAP]);
  return out;
}

export function clearPpgBus(): void {
  sampleHead = sampleCount = beatHead = beatCount = 0;
  lastPushPerf = 0;
}

export interface PpgWindow {
  t: number[];
  v: number[];
  rPeaks: number[];
  /** Timestamp of newest sample in the source clock (ms). */
  latestT: number;
  /** performance.now() when the newest sample arrived. */
  latestPerf: number;
}

/** Copy samples newer than (latest - windowMs) in chronological order. */
export function readPpgWindow(windowMs: number): PpgWindow {
  const t: number[] = [];
  const v: number[] = [];
  const rPeaks: number[] = [];
  if (sampleCount === 0) return { t, v, rPeaks, latestT: 0, latestPerf: 0 };

  const newestIdx = (sampleHead - 1 + SAMPLE_CAP) % SAMPLE_CAP;
  const latestT = sampleT[newestIdx];
  const cutoff = latestT - windowMs;

  for (let k = sampleCount; k >= 1; k--) {
    const idx = (sampleHead - k + SAMPLE_CAP) % SAMPLE_CAP;
    if (sampleT[idx] >= cutoff && sampleT[idx] <= latestT) {
      t.push(sampleT[idx]);
      v.push(sampleV[idx]);
    }
  }
  for (let k = beatCount; k >= 1; k--) {
    const idx = (beatHead - k + BEAT_CAP) % BEAT_CAP;
    if (beatT[idx] >= cutoff - 1000 && beatT[idx] <= latestT + 250) rPeaks.push(beatT[idx]);
  }
  return { t, v, rPeaks, latestT, latestPerf: lastPushPerf };
}
