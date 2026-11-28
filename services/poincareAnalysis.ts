/**
 * Poincaré return-map analysis for the poincare module.
 * Pure functions: beat cleaning (Malik ±20% rule), SD1/SD2 from the
 * displayed pairs, Toichi CVI/CSI, heart-rate asymmetry (Guzik GI, Porta PI)
 * and a lag-m SD1 profile. Baselines persist in localStorage.
 */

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
  /** SD1 at lag m = 1..5 beats. */
  lagSd1: number[];
}

const std = (v: number[]): number => {
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  let s = 0;
  for (const x of v) s += (x - m) * (x - m);
  return Math.sqrt(s / (v.length - 1));
};

/** Flags each beat as clean (true) or suspect (false). */
export function flagBeats(rr: number[]): boolean[] {
  const ok = rr.map(r => r >= RR_MIN_MS && r <= RR_MAX_MS);
  for (let i = 1; i < rr.length; i++) {
    const prev = rr[i - 1];
    if (prev > 0 && Math.abs(rr[i] - prev) > MALIK_THRESHOLD * prev) {
      ok[i] = false;
    }
  }
  return ok;
}

const lagSd1For = (rr: number[], ok: boolean[], lag: number): number => {
  const d: number[] = [];
  for (let i = 0; i + lag < rr.length; i++) {
    if (ok[i] && ok[i + lag]) d.push((rr[i + lag] - rr[i]) / Math.SQRT2);
  }
  return d.length >= 3 ? std(d) : 0;
};

/** Analyze the last `windowBeats` RR intervals. */
export function analyzePoincare(rrAll: number[], windowBeats: number): PoincareStats {
  const rr = rrAll.filter(r => Number.isFinite(r) && r > 0).slice(-windowBeats);
  const ok = flagBeats(rr);

  const pairs: PoincarePair[] = [];
  const perp: number[] = [];
  const along: number[] = [];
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
    validBeats.push(x);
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

  const validCount = perp.length;
  const sd1 = std(perp);
  const sd2 = std(along);
  const meanRr =
    validBeats.length > 0
      ? validBeats.reduce((a, b) => a + b, 0) / validBeats.length
      : rr.length > 0
        ? rr.reduce((a, b) => a + b, 0) / rr.length
        : 850;

  return {
    pairs,
    validCount,
    rejectedCount: pairs.length - validCount,
    meanRr,
    sd1,
    sd2,
    ratio: sd2 > 0.1 ? sd1 / sd2 : 0,
    cvi: sd1 > 0.5 && sd2 > 0.5 ? Math.log10(16 * sd1 * sd2) : 0,
    csi: sd1 > 0.5 ? sd2 / sd1 : 0,
    guzikGi: offSq > 0 ? (aboveSq / offSq) * 100 : 0,
    portaPi: offCount > 0 ? (belowCount / offCount) * 100 : 0,
    lagSd1: [1, 2, 3, 4, 5].map(m => lagSd1For(rr, ok, m))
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
