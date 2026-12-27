import { computeGeometricExtras, reconstructBeatsKamath } from './beatReconstruction.ts';
import type { BaevskyMetrics } from '../types.ts';

/**
 * Self-contained RR distribution analytics for the Distribution & Baevsky module.
 * Every number shown in the module is computed here from ONE cleaned, windowed RR
 * series, so the histogram and the readouts can never disagree.
 */

export type DistributionWindow = 1 | 2 | 5 | 'all';

export interface DistributionBin {
  start: number;
  end: number;
  center: number;
  count: number;
  pct: number;
}

export interface DistributionStats {
  rr: number[];
  sampleCount: number;
  durationMin: number;
  corrections: number;
  mean: number;
  std: number;
  bins: DistributionBin[];
  /** KDE density in probability per ms (scale by binWidth*100 for %-per-bin). */
  kde: { x: number; density: number }[];
  minX: number;
  maxX: number;
  modalBinIdx: number;
  baevsky: BaevskyMetrics;
  /** Robust SI using the 2.5–97.5 percentile range in place of max−min. */
  robustSi: number;
  robustRangeMs: number;
  p025: number;
  p975: number;
  hti: number;
  tinn: number;
  tinnN: number;
  tinnM: number;
  /** Exact 7.8125 ms (1/128 s) modal peak center used for the Task Force TINN fit. */
  tinnModeMs: number;
  skewness: number;
  kurtosis: number;
  confidence: 'NONE' | 'LOW' | 'FAIR' | 'GOOD';
  geometricValid: boolean;
  /** The window holds two heart-rate levels, such as rest and activity */
  bimodalFlag: boolean;
  /** Negative-exponential interpolation decay constant tau (ms) on |dRR| histogram */
  negExpDecayTauMs: number;
}

export const GEOMETRIC_MIN_MINUTES = 5;
const MIN_BEATS = 20;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function baevskyZone(si: number): BaevskyMetrics['zone'] {
  if (si > 150) return 'STRESS';
  if (si > 100) return 'LOAD';
  if (si > 0 && si < 50) return 'ATHLETE';
  return 'READY';
}

/** Baevsky (2009) with standard 50 ms bins. */
function baevskyOf(rr: number[], rangeMs: number): { metrics: BaevskyMetrics; si: number } {
  const bins = new Map<number, number>();
  let modeCount = 0;
  let modeBin = 0;
  for (const r of rr) {
    const b = Math.floor(r / 50) * 50;
    const c = (bins.get(b) || 0) + 1;
    bins.set(b, c);
    if (c > modeCount) {
      modeCount = c;
      modeBin = b;
    }
  }
  const amo = (modeCount / rr.length) * 100;
  const mo = (modeBin + 25) / 1000;
  const mxdm = rangeMs / 1000;
  // Zero-variance flatline (mxdm <= 0) reflects extreme rigidity / invalid flatline, never SI=0 (ATHLETE)
  if (!(mxdm > 1e-6) || !(mo > 0)) {
    const rigidSi = 9999;
    return { metrics: { si: rigidSi, amo: Math.round(amo), mo, mxdm: 0, zone: 'STRESS' }, si: rigidSi };
  }
  const si = amo / (2 * mo * mxdm);
  return { metrics: { si: Math.round(si), amo: Math.round(amo), mo, mxdm, zone: baevskyZone(si) }, si };
}

/** Task Force (1996) HTI + TINN on 1/128 s (7.8125 ms) bins, keeping fitted N, M, and modal center. */
function geometricOf(rawRr: number[]): { hti: number; tinn: number; n: number; m: number; modeMs: number } {
  const rr = rawRr.filter(v => Number.isFinite(v) && v >= 200 && v <= 4000);
  if (rr.length === 0) {
    return { hti: 0, tinn: 0, n: 0, m: 0, modeMs: 0 };
  }
  const binSize = 1000 / 128;
  const bins = new Map<number, number>();
  let maxCount = 0;
  let modeBin = 0;
  let minBin = Infinity;
  let maxBin = -Infinity;
  for (const r of rr) {
    const b = Math.floor(r / binSize);
    const c = (bins.get(b) || 0) + 1;
    bins.set(b, c);
    if (c > maxCount) {
      maxCount = c;
      modeBin = b;
    }
    if (b < minBin) minBin = b;
    if (b > maxBin) maxBin = b;
  }
  if (maxCount <= 0 || !Number.isFinite(minBin) || !Number.isFinite(maxBin)) {
    return { hti: 0, tinn: 0, n: 0, m: 0, modeMs: 0 };
  }
  const hti = rr.length / maxCount;
  const modeMs = (modeBin + 0.5) * binSize;
  const span = maxBin - minBin + 1;
  if (!Number.isFinite(span) || span <= 0) {
    return { hti: 0, tinn: 0, n: 0, m: 0, modeMs: 0 };
  }
  if (span < 3) {
    return { hti, tinn: span * binSize, n: minBin * binSize, m: (maxBin + 1) * binSize, modeMs };
  }
  if (span > 512) {
    return { hti, tinn: Math.min(4000, span * binSize), n: minBin * binSize, m: (maxBin + 1) * binSize, modeMs };
  }
  const hist = new Float64Array(span);
  bins.forEach((count, idx) => {
    hist[idx - minBin] = count;
  });
  const peakIdx = modeBin - minBin;
  const peak = maxCount;

  const pad = Math.max(6, Math.ceil(span * 0.45));
  let bestN = -1;
  let minLeft = Infinity;
  for (let n = -pad; n < peakIdx; n++) {
    let err = 0;
    const denom = peakIdx - n;
    for (let k = -pad; k < peakIdx; k++) {
      const hVal = k >= 0 ? hist[k] : 0;
      const tri = k <= n ? 0 : (peak * (k - n)) / denom;
      err += (hVal - tri) ** 2;
    }
    if (err < minLeft) {
      minLeft = err;
      bestN = n;
    }
  }
  let bestM = span;
  let minRight = Infinity;
  for (let m = peakIdx + 1; m < span + pad; m++) {
    let err = 0;
    const denom = m - peakIdx;
    for (let k = peakIdx + 1; k < span + pad; k++) {
      const hVal = k < span ? hist[k] : 0;
      const tri = k >= m ? 0 : (peak * (m - k)) / denom;
      err += (hVal - tri) ** 2;
    }
    if (err < minRight) {
      minRight = err;
      bestM = m;
    }
  }
  const nMs = (minBin + bestN + 0.5) * binSize;
  const mMs = (minBin + bestM + 0.5) * binSize;
  return { hti, tinn: Math.max(binSize, mMs - nMs), n: nMs, m: mMs, modeMs };
}

function moments(rr: number[], mean: number): { std: number; skew: number; kurt: number } {
  const n = rr.length;
  let m2 = 0;
  for (const r of rr) m2 += (r - mean) ** 2;
  const s = Math.sqrt(m2 / (n - 1));
  if (s === 0 || n < 4) return { std: s, skew: 0, kurt: 0 };
  let a3 = 0;
  let a4 = 0;
  for (const r of rr) {
    const z = (r - mean) / s;
    a3 += z ** 3;
    a4 += z ** 4;
  }
  const skew = (n / ((n - 1) * (n - 2))) * a3;
  const kurt =
    ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * a4 - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
  return { std: s, skew, kurt };
}

/** Slice the most recent `minutes` of RR (by summed duration). */
export function windowRr(rr: number[], win: DistributionWindow): number[] {
  if (win === 'all') return rr.slice();
  const target = win * 60000;
  let acc = 0;
  let i = rr.length - 1;
  for (; i >= 0; i--) {
    acc += rr[i];
    if (acc >= target) break;
  }
  return rr.slice(Math.max(0, i));
}

export function computeDistribution(
  rawRr: number[],
  win: DistributionWindow,
  binWidth: number
): DistributionStats {
  const plausible = rawRr.filter(r => Number.isFinite(r) && r >= 150 && r <= 4000);
  // Slice the active time window FIRST so Kamath reconstruction & correction counts are exact in-window
  const rawWindow = windowRr(plausible, win);
  const rec = reconstructBeatsKamath(rawWindow);
  const rr = rec.nnIntervals.filter(r => r >= 300 && r <= 2000);
  const n = rr.length;
  const durationMin = rr.reduce((a, b) => a + b, 0) / 60000;
  const repaired = rec.typeACount + rec.typeBCount + rec.splineRepairedCount;
  const invalidPct = Math.max(0, 100 - rec.validEpochPct);
  const corrections = Math.max(repaired, Math.round((invalidPct / 100) * rawWindow.length));

  const empty: DistributionStats = {
    rr,
    sampleCount: n,
    durationMin,
    corrections,
    mean: 0,
    std: 0,
    bins: [],
    kde: [],
    minX: 600,
    maxX: 1100,
    modalBinIdx: -1,
    baevsky: { si: 0, amo: 0, mo: 0, mxdm: 0, zone: 'READY' },
    robustSi: 0,
    robustRangeMs: 0,
    p025: 0,
    p975: 0,
    hti: 0,
    tinn: 0,
    tinnN: 0,
    tinnM: 0,
    tinnModeMs: 0,
    skewness: 0,
    kurtosis: 0,
    confidence: 'NONE',
    geometricValid: false,
    bimodalFlag: false,
    negExpDecayTauMs: 0
  };
  if (n < MIN_BEATS) return empty;

  const sorted = rr.slice().sort((a, b) => a - b);
  const minVal = sorted[0];
  const maxVal = sorted[n - 1];
  const mean = rr.reduce((a, b) => a + b, 0) / n;
  const { std, skew, kurt } = moments(rr, mean);
  const p025 = percentile(sorted, 0.025);
  const p975 = percentile(sorted, 0.975);

  const { metrics: baevsky } = baevskyOf(rr, maxVal - minVal);
  const robust = baevskyOf(rr, p975 - p025);
  const geo = geometricOf(rr);

  // Display histogram on the user-selected bin width.
  const startBin = Math.floor((minVal - binWidth) / binWidth) * binWidth;
  const endBin = Math.ceil((maxVal + binWidth) / binWidth) * binWidth;
  const binCount = Math.max(5, Math.min(60, Math.round((endBin - startBin) / binWidth)));
  const counts = new Array<number>(binCount).fill(0);
  for (const r of rr) {
    const idx = Math.floor((r - startBin) / binWidth);
    if (idx >= 0 && idx < binCount) counts[idx]++;
  }
  let modalBinIdx = 0;
  const bins = counts.map((count, i) => {
    if (count > counts[modalBinIdx]) modalBinIdx = i;
    return {
      start: startBin + i * binWidth,
      end: startBin + (i + 1) * binWidth,
      center: startBin + (i + 0.5) * binWidth,
      count,
      pct: (count / n) * 100
    };
  });

  const minX = startBin;
  const maxX = startBin + binCount * binWidth;
  const h = Math.max(8, 1.06 * Math.max(std, 8) * Math.pow(n, -0.2));
  const steps = 120;
  const norm = 1 / (n * h * Math.sqrt(2 * Math.PI));
  const kde: { x: number; density: number }[] = [];
  for (let s = 0; s <= steps; s++) {
    const x = minX + (s / steps) * (maxX - minX);
    let sum = 0;
    for (const r of rr) {
      const u = (x - r) / h;
      sum += Math.exp(-0.5 * u * u);
    }
    kde.push({ x, density: sum * norm });
  }

  const confidence: DistributionStats['confidence'] =
    durationMin >= GEOMETRIC_MIN_MINUTES ? 'GOOD' : durationMin >= 1 && n >= 60 ? 'FAIR' : 'LOW';

  const geoExtras = computeGeometricExtras(rr);

  return {
    rr,
    sampleCount: n,
    durationMin,
    corrections,
    mean,
    std,
    bins,
    kde,
    minX,
    maxX,
    modalBinIdx,
    baevsky,
    robustSi: Math.round(robust.si),
    robustRangeMs: p975 - p025,
    p025,
    p975,
    hti: geo.hti,
    tinn: geo.tinn,
    tinnN: geo.n,
    tinnM: geo.m,
    tinnModeMs: geo.modeMs,
    skewness: skew,
    kurtosis: kurt,
    confidence,
    geometricValid: durationMin >= GEOMETRIC_MIN_MINUTES,
    bimodalFlag: geoExtras.bimodalFlag,
    negExpDecayTauMs: geoExtras.negExpDecayTauMs
  };
}

export function binsToCsv(stats: DistributionStats, binWidth: number): string {
  const lines = [
    `# RR distribution export ${new Date().toISOString()}`,
    `# beats=${stats.sampleCount} minutes=${stats.durationMin.toFixed(2)} binWidthMs=${binWidth}`,
    `# SI=${stats.baevsky.si} robustSI=${stats.robustSi} AMo%=${stats.baevsky.amo} MoMs=${Math.round(stats.baevsky.mo * 1000)} MxDMms=${Math.round(stats.baevsky.mxdm * 1000)}`,
    `# HTI=${stats.hti.toFixed(2)} TINNms=${Math.round(stats.tinn)} skewness=${stats.skewness.toFixed(3)} excessKurtosis=${stats.kurtosis.toFixed(3)}`,
    'bin_start_ms,bin_end_ms,count,percent'
  ];
  for (const b of stats.bins) {
    lines.push(`${b.start},${b.end},${b.count},${b.pct.toFixed(3)}`);
  }
  return lines.join('\n');
}
