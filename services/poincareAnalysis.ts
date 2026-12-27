/**
 * Poincaré return-map analysis for the poincare module.
 * Pure functions: beat cleaning (local-median rule), SD1/SD2 from the
 * displayed pairs, Toichi CVI/CSI, heart-rate asymmetry (Guzik GI, Porta PI)
 * and a lag-m SD1 profile. Baselines persist in localStorage.
 */

import { earlyBeats, inSmoothSwing } from './beatSwing.ts';
import type { EspererMorphologyClass, PoincareExtendedMetrics, PoincareLagEntry } from '../types';

export const RR_MIN_MS = 320;
export const RR_MAX_MS = 1850;
/** Malik et al. ectopic rule: successive beats differing by more than 20% are suspect. */
export const MALIK_THRESHOLD = 0.2;

export interface PoincarePair {
  x: number;
  y: number;
  valid: boolean;
}

export interface PoincareStats {
  pairs: PoincarePair[];
  validCount: number;
  rejectedCount: number;
  meanRr: number;
  sd1: number;
  sd2: number;
  ratio: number;
  cvi: number;
  csi: number;
  /** Guzik index: % of off-identity distance contributed by decelerations (points above the line). */
  guzikGi: number;
  /** Porta index: % of off-identity points that are accelerations (below the line). */
  portaPi: number;
  /** SD1 at lag m = 1..8 beats (backward compatible prefix 1..5). */
  lagSd1: number[];
  /** Extended multi-lag curvilinearity, 16x16 3D HRVF density, and Esperer 10-class morphology. */
  extended: PoincareExtendedMetrics;
}

const std = (v: number[]): number => {
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  let s = 0;
  for (const x of v) s += (x - m) * (x - m);
  return Math.sqrt(s / (v.length - 1));
};

/**
 * Flags each beat as clean (true) or suspect (false) using the shared early-beat rule and local-median
 * outlier detection, so a single ectopic beat never cascades to reject the subsequent valid sinus beat.
 */
export function flagBeats(rr: number[]): boolean[] {
  const n = rr.length;
  const ok = rr.map(r => Number.isFinite(r) && r >= RR_MIN_MS && r <= RR_MAX_MS);
  if (n < 5) return ok;
  const early = earlyBeats(rr);
  for (let i = 0; i < n; i++) {
    if (early[i]) ok[i] = false;
    if (!ok[i]) continue;
    const neigh: number[] = [];
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) {
      if (j !== i && rr[j] >= RR_MIN_MS && rr[j] <= RR_MAX_MS) {
        neigh.push(rr[j]);
      }
    }
    if (neigh.length >= 3) {
      neigh.sort((a, b) => a - b);
      const mid = neigh.length >> 1;
      const locMed = neigh.length % 2 ? neigh[mid] : 0.5 * (neigh[mid - 1] + neigh[mid]);
      if (Math.abs(rr[i] - locMed) > Math.min(240, 0.25 * locMed) && !inSmoothSwing(rr, i, locMed)) {
        ok[i] = false;
      }
    }
  }
  return ok;
}

const lagEntryFor = (rr: number[], ok: boolean[], lag: number): PoincareLagEntry => {
  const perp: number[] = [];
  const along: number[] = [];
  for (let i = 0; i + lag < rr.length; i++) {
    if (ok[i] && ok[i + lag]) {
      perp.push((rr[i + lag] - rr[i]) / Math.SQRT2);
      along.push((rr[i + lag] + rr[i]) / Math.SQRT2);
    }
  }
  const sd1 = perp.length >= 3 ? std(perp) : 0;
  const sd2 = along.length >= 3 ? std(along) : 0;
  return { lag, sd1, sd2, sd12: sd2 > 0.1 ? sd1 / sd2 : 0 };
};

/**
 * Malik & Sosnowski 16x16 (0.1 s = 100 ms per bin over 200..1800 ms) 3D box density & HRVF:
 * HRVF = 1 - (max3x3Sum / totalPairs) captures the fraction of pairs dispersing beyond the
 * tallest 3x3 modal peak neighborhood across the 256-bin grid while returning normalized 0..1
 * box heights for 3D / heatmap rendering.
 */
function computeHrvf16x16(pairs: PoincarePair[]): { hrvf: number; grid16x16: number[]; occupiedBoxes: number; isolatedBoxes: number } {
  const grid = new Float64Array(256);
  let total = 0;
  for (const p of pairs) {
    if (!p.valid) continue;
    const gx = Math.max(0, Math.min(15, Math.floor((p.x - 200) / 100)));
    const gy = Math.max(0, Math.min(15, Math.floor((p.y - 200) / 100)));
    grid[gy * 16 + gx]++;
    total++;
  }
  if (total === 0) {
    return { hrvf: 0, grid16x16: Array.from(grid), occupiedBoxes: 0, isolatedBoxes: 0 };
  }
  let maxBox = 0;
  let peakIdx = 0;
  let occupiedBoxes = 0;
  let isolatedBoxes = 0;
  for (let i = 0; i < 256; i++) {
    if (grid[i] > 0) {
      occupiedBoxes++;
      if (grid[i] > maxBox) {
        maxBox = grid[i];
        peakIdx = i;
      }
      // Check 8-neighbors to detect separated side-lobes / islands
      const gx = i % 16;
      const gy = (i / 16) | 0;
      let neigh = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx >= 0 && nx < 16 && ny >= 0 && ny < 16 && grid[ny * 16 + nx] > 0) neigh++;
        }
      }
      if (neigh === 0) isolatedBoxes++;
    }
  }
  // True 3x3 modal peak sum centered on the tallest modal box
  const peakGx = peakIdx % 16;
  const peakGy = (peakIdx / 16) | 0;
  let max3x3Sum = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = peakGx + dx;
      const ny = peakGy + dy;
      if (nx >= 0 && nx < 16 && ny >= 0 && ny < 16) {
        max3x3Sum += grid[ny * 16 + nx];
      }
    }
  }
  // HRVF: fraction of valid pairs dispersing outside the tallest 3x3 modal peak
  const hrvf = Math.max(0, Math.min(1, 1 - max3x3Sum / total));
  const normGrid = new Array<number>(256);
  for (let i = 0; i < 256; i++) normGrid[i] = maxBox > 0 ? grid[i] / maxBox : 0;
  return { hrvf, grid16x16: normGrid, occupiedBoxes, isolatedBoxes };
}

/**
 * Esperer 10-Class Morphological Lorenz/Poincare Pattern Classifier:
 * Classifies comet, torpedo, fan, island, side-lobe, double side-lobe,
 * narrow cigar, circular cloud, complex cluster, and diffuse scatter.
 */
function classifyEspererMorphology(
  pairs: PoincarePair[],
  sd1: number,
  sd2: number,
  ratio: number,
  rejectedCount: number,
  isolatedBoxes: number
): { cls: EspererMorphologyClass; desc: string } {
  const valid = pairs.filter(p => p.valid);
  if (valid.length < 20) {
    return { cls: 'CALIBRATING', desc: 'Collecting beat pairs for morphological classification.' };
  }
  const rejectFrac = pairs.length > 0 ? rejectedCount / pairs.length : 0;

  // Measure widening along the identity axis (comet widens at higher RR; torpedo is uniform)
  const sortedAlong = valid.map(p => ({ along: (p.x + p.y) / 2, perp: Math.abs(p.y - p.x) / Math.SQRT2 }));
  sortedAlong.sort((a, b) => a.along - b.along);
  const third = Math.max(4, Math.floor(sortedAlong.length / 3));
  const lowWidth = sortedAlong.slice(0, third).reduce((s, p) => s + p.perp, 0) / third;
  const highWidth = sortedAlong.slice(-third).reduce((s, p) => s + p.perp, 0) / third;
  const taperRatio = lowWidth > 1e-3 ? highWidth / lowWidth : 1;

  // Check asymmetric side-lobe scatter (off-diagonal ectopic clusters)
  let upperOutliers = 0;
  let lowerOutliers = 0;
  const thresh = Math.max(45, sd1 * 2.8);
  for (const p of pairs) {
    const d = (p.y - p.x) / Math.SQRT2;
    if (d > thresh) upperOutliers++;
    else if (d < -thresh) lowerOutliers++;
  }

  if (upperOutliers >= 3 && lowerOutliers >= 3) {
    return {
      cls: 'DOUBLE_SIDE_LOBE',
      desc: 'Bilateral ectopic side-lobes flanking the main sinus identity axis.'
    };
  }
  if (upperOutliers >= 3 || lowerOutliers >= 3) {
    return {
      cls: 'SIDE_LOBE',
      desc: 'Unilateral off-axis side-lobe consistent with isolated premature beats or pauses.'
    };
  }
  if (isolatedBoxes >= 3 || rejectFrac > 0.12) {
    return {
      cls: 'ISLAND',
      desc: 'Disconnected satellite islands indicating intermittent ectopic or bigeminal clustering.'
    };
  }
  if (sd1 < 12 && sd2 < 28) {
    return {
      cls: 'NARROW_CIGAR',
      desc: 'Tightly constricted cigar profile reflecting low global variability and rigid tone.'
    };
  }
  if (ratio > 0.85 && sd1 > 45) {
    return {
      cls: 'DIFFUSE_SCATTER',
      desc: 'Wide isotropic scatter lacking strong beat-to-beat serial correlation.'
    };
  }
  if (ratio > 0.72 && sd1 >= 18) {
    return {
      cls: 'CIRCULAR_CLOUD',
      desc: 'Rounded cloud where beat-to-beat vagal swings match longer-range variance.'
    };
  }
  if (taperRatio >= 1.55 && sd2 >= 35) {
    return {
      cls: 'FAN',
      desc: 'Broadly flaring fan shape with strong vagal expansion at longer cycle lengths.'
    };
  }
  if (taperRatio >= 1.2 && sd2 >= 30 && ratio < 0.65) {
    return {
      cls: 'COMET',
      desc: 'Healthy classic comet widening smoothly along the identity line as HR slows.'
    };
  }
  if (ratio < 0.45 && taperRatio < 1.2 && sd2 >= 25) {
    return {
      cls: 'TORPEDO',
      desc: 'Uniform-width torpedo profile indicating blunted vagal widening across HR ranges.'
    };
  }
  return {
    cls: 'COMPLEX_CLUSTER',
    desc: 'Multi-regime clustered trajectory spanning shifting autonomic states.'
  };
}

/** Analyze the last `windowBeats` RR intervals. */
export function analyzePoincare(rrAll: number[], windowBeats: number): PoincareStats {
  const rr = rrAll.filter(r => Number.isFinite(r) && r > 0).slice(-windowBeats);
  const ok = flagBeats(rr);

  const pairs: PoincarePair[] = [];
  const perp: number[] = [];
  const along: number[] = [];
  const usedBeat = new Uint8Array(rr.length);
  const validBeats: number[] = [];
  let aboveSq = 0;
  let offSq = 0;
  let offCount = 0;
  let belowCount = 0;

  for (let i = 0; i < rr.length - 1; i++) {
    const x = rr[i];
    const y = rr[i + 1];
    const valid = ok[i] && ok[i + 1];
    pairs.push({ x, y, valid });
    if (!valid) continue;
    usedBeat[i] = 1;
    usedBeat[i + 1] = 1;
    const d = (y - x) / Math.SQRT2;
    perp.push(d);
    along.push((y + x) / Math.SQRT2);
    if (y !== x) {
      offCount++;
      offSq += d * d;
      if (y > x) aboveSq += d * d;
      else belowCount++;
    }
  }
  for (let i = 0; i < rr.length; i++) {
    if (usedBeat[i]) validBeats.push(rr[i]);
  }

  const validCount = perp.length;
  const sd1 = std(perp);
  const sd2 = std(along);
  const ratio = sd2 > 0.1 ? sd1 / sd2 : 0;
  const meanRr =
    validBeats.length > 0
      ? validBeats.reduce((a, b) => a + b, 0) / validBeats.length
      : rr.length > 0
        ? rr.reduce((a, b) => a + b, 0) / rr.length
        : 850;

  // m = 1..8 lagged SD1, SD2, SD12 + lag-response curvilinearity slope
  const lags: PoincareLagEntry[] = [1, 2, 3, 4, 5, 6, 7, 8].map(m => lagEntryFor(rr, ok, m));
  const lagSd1 = lags.map(l => l.sd1);
  // Curvilinearity: normalized slope of SD1(m) growth from lag 1 to peak lag (flattens when uncoupled)
  const sd1Base = lags[0].sd1;
  const sd1Mid = lags[3].sd1;
  const sd1Far = lags[7].sd1;
  const curvilinearitySlope =
    sd1Base > 0.5 ? ((sd1Mid - sd1Base) / sd1Base) - 0.35 * ((sd1Far - sd1Mid) / sd1Base) : 0;

  const box = computeHrvf16x16(pairs);
  const esperer = classifyEspererMorphology(
    pairs,
    sd1,
    sd2,
    ratio,
    pairs.length - validCount,
    box.isolatedBoxes
  );

  return {
    pairs,
    validCount,
    rejectedCount: pairs.length - validCount,
    meanRr,
    sd1,
    sd2,
    ratio,
    cvi: sd1 > 0.5 && sd2 > 0.5 ? Math.log10(16 * sd1 * sd2) : 0,
    csi: sd1 > 0.5 ? sd2 / sd1 : 0,
    guzikGi: offSq > 0 ? (aboveSq / offSq) * 100 : 50,
    portaPi: offCount > 0 ? (belowCount / offCount) * 100 : 50,
    lagSd1,
    extended: {
      ready: validCount >= 30,
      lags,
      curvilinearitySlope,
      hrvf: box.hrvf,
      grid16x16: box.grid16x16,
      espererClass: esperer.cls,
      espererDescription: esperer.desc
    }
  };
}

// ---------------------------------------------------------------------------
// Baseline persistence
// ---------------------------------------------------------------------------

export interface PoincareBaseline {
  meanRr: number;
  sd1: number;
  sd2: number;
  pairs: number;
  savedAt: number;
}

interface BaselineStore {
  rest?: PoincareBaseline;
  last?: PoincareBaseline;
  /** Written during the current session; promoted to `last` on next load. */
  draft?: PoincareBaseline;
}

const STORAGE_KEY = 'heart.poincare.baselines.v1';

const readStore = (): BaselineStore => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as BaselineStore) : {};
  } catch {
    return {};
  }
};

const writeStore = (s: BaselineStore) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: baselines stay in memory only */
  }
};

/** Loads baselines, promoting the previous session's draft to `last`. Call once per mount. */
export function loadPoincareBaselines(): { rest?: PoincareBaseline; last?: PoincareBaseline } {
  const s = readStore();
  if (s.draft) {
    s.last = s.draft;
    delete s.draft;
    writeStore(s);
  }
  return { rest: s.rest, last: s.last };
}

export function saveRestBaseline(b: PoincareBaseline) {
  const s = readStore();
  s.rest = b;
  writeStore(s);
}

export function clearRestBaseline() {
  const s = readStore();
  delete s.rest;
  writeStore(s);
}

export function saveSessionDraft(b: PoincareBaseline) {
  const s = readStore();
  s.draft = b;
  writeStore(s);
}
