/**
 * Recurrence Quantification Analysis (RQA) engine for RR-interval series.
 *
 * Follows the Marwan et al. (2007) definitions with HRV conventions used by
 * Kubios HRV (Tarvainen et al. 2014): time-delay embedding m = 10, τ = 1,
 * Euclidean norm, threshold ε = √m · SD(RR), minimum line length 2.
 *
 * Pure functions only, so it runs identically in the analysis worker
 * (default settings) and inside the module (user settings, surrogates).
 */

export type RqaEpsMode = 'SD' | 'FIXED_REC';

export interface RqaSettings {
  /** Embedding dimension */
  m: number;
  /** Embedding delay (beats) */
  tau: number;
  /** How ε is chosen */
  epsMode: RqaEpsMode;
  /** ε = epsFactor · √m · SD(RR) when epsMode = 'SD' */
  epsFactor: number;
  /** Target recurrence rate (%) when epsMode = 'FIXED_REC' */
  recTarget: number;
  /** Theiler window: cells with |i − j| < theiler are excluded (1 = line of identity only) */
  theiler: number;
  /** Minimum diagonal line length counted toward DET */
  lmin: number;
  /** Minimum vertical line length counted toward LAM */
  vmin: number;
  /** Number of most recent beats analysed */
  window: number;
}

export const RQA_KUBIOS_DEFAULTS: RqaSettings = {
  m: 10,
  tau: 1,
  epsMode: 'SD',
  epsFactor: 1,
  recTarget: 5,
  theiler: 1,
  lmin: 2,
  vmin: 2,
  window: 150
};

/** Beats retained by the worker so the module can re-run RQA with custom windows. */
export const RQA_SERIES_RETAIN = 300;

/** Shuffled copies used for the non-parametric rank test (19 surrogates -> exact p = 1/20 = 0.05 when rank #1). */
export const RQA_SURROGATE_COUNT = 19;

/** Vectors needed after embedding before results are meaningful. */
export const RQA_MIN_VECTORS = 30;

/**
 * Vectors needed before a state label is issued. Below this the surrogate test
 * has too little power: clearly periodic rhythms are often not separable from
 * shuffled copies, so the metrics are shown but the state stays CALIBRATING.
 */
export const RQA_MIN_STATE_VECTORS = 90;

export const rqaStateBeats = (s: RqaSettings) => (s.m - 1) * s.tau + RQA_MIN_STATE_VECTORS;

export const rqaMinBeats = (s: RqaSettings) => (s.m - 1) * s.tau + RQA_MIN_VECTORS;

/** Per-cell structural class in the flat matrix. */
export const CELL = {
  EMPTY: 0,
  ISOLATED: 1,
  DIAGONAL: 2,
  VERTICAL: 3,
  BOTH: 4,
  EXCLUDED: 5
} as const;

export interface RqaResult {
  ok: boolean;
  /** Embedded vector count (matrix is n × n) */
  n: number;
  /** Beats used */
  beats: number;
  eps: number;
  rec: number;
  det: number;
  lMean: number;
  lmax: number;
  div: number;
  /** Shannon entropy of diagonal line-length distribution, in bits */
  entr: number;
  lam: number;
  tt: number;
  vmax: number;
  /** Flat n×n class map (CELL values), row-major [i * n + j]; only when requested */
  cells?: Uint8Array;
  /** Diagonal line length through each cell (0 when not on a counted line) */
  diagLen?: Uint16Array;
  /** Vertical line length through each cell */
  vertLen?: Uint16Array;
  /** The analysed RR beats */
  rr: number[];
}

const EMPTY_RESULT = (rr: number[]): RqaResult => ({
  ok: false,
  n: 0,
  beats: rr.length,
  eps: 0,
  rec: 0,
  det: 0,
  lMean: 0,
  lmax: 0,
  div: 0,
  entr: 0,
  lam: 0,
  tt: 0,
  vmax: 0,
  rr
});

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

export function sanitizeSettings(s: Partial<RqaSettings> | null | undefined): RqaSettings {
  const d = RQA_KUBIOS_DEFAULTS;
  const src = s || {};
  return {
    m: clampInt(src.m ?? d.m, 1, 16),
    tau: clampInt(src.tau ?? d.tau, 1, 6),
    epsMode: src.epsMode === 'FIXED_REC' ? 'FIXED_REC' : 'SD',
    epsFactor: Math.max(0.1, Math.min(4, Number(src.epsFactor ?? d.epsFactor) || d.epsFactor)),
    recTarget: Math.max(0.5, Math.min(40, Number(src.recTarget ?? d.recTarget) || d.recTarget)),
    theiler: clampInt(src.theiler ?? d.theiler, 0, 20),
    lmin: clampInt(src.lmin ?? d.lmin, 2, 10),
    vmin: clampInt(src.vmin ?? d.vmin, 2, 10),
    window: clampInt(src.window ?? d.window, 100, RQA_SERIES_RETAIN)
  };
}

function stdDev(x: ArrayLike<number>): number {
  const n = x.length;
  if (n < 2) return 0;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n;
  let ss = 0;
  for (let i = 0; i < n; i++) ss += (x[i] - mean) ** 2;
  return Math.sqrt(ss / (n - 1));
}

/** Squared Euclidean distances between embedded vectors, upper triangle only (flat n×n). */
function embeddedDistances(rr: ArrayLike<number>, m: number, tau: number): { n: number; d2: Float64Array } {
  const n = rr.length - (m - 1) * tau;
  const d2 = new Float64Array(Math.max(0, n * n));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let s = 0;
      for (let k = 0; k < m; k++) {
        const diff = rr[i + k * tau] - rr[j + k * tau];
        s += diff * diff;
      }
      d2[i * n + j] = s;
    }
  }
  return { n, d2 };
}

/** Squared ε giving the target recurrence rate over the admissible (outside-Theiler) pairs. */
function quantileEps2(d2: Float64Array, n: number, theiler: number, recPct: number): number {
  const w = Math.max(1, theiler);
  let count = 0;
  for (let i = 0; i < n; i++) count += Math.max(0, n - i - w);
  if (count === 0) return 0;
  const vals = new Float64Array(count);
  let p = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + w; j < n; j++) vals[p++] = d2[i * n + j];
  }
  vals.sort();
  // Smallest ε whose recurrence count reaches the target: the k-th smallest distance, k = ⌈p·N⌉
  const k = Math.min(count, Math.max(1, Math.ceil((recPct / 100) * count - 1e-9)));
  return vals[k - 1];
}

interface CoreOptions {
  withCells?: boolean;
}

function analyseCore(rr: number[], s: RqaSettings, opts: CoreOptions): RqaResult {
  const { m, tau, lmin, vmin } = s;
  const theiler = Math.max(1, s.theiler);
  const { n, d2 } = embeddedDistances(rr, m, tau);
  if (n < RQA_MIN_VECTORS || n - theiler < RQA_MIN_VECTORS / 2) return EMPTY_RESULT(rr);

  // A flat series (no variability at all) has no phase-space structure to quantify
  const sd = stdDev(rr);
  if (!(sd > 1e-9)) return EMPTY_RESULT(rr);

  // Thresholding is done on squared distances; in fixed-REC mode ε² is taken
  // straight from the distance quantile so no pair is lost to sqrt round-off.
  const sdEps = s.epsFactor * Math.sqrt(m) * sd;
  const eps2 = s.epsMode === 'FIXED_REC' ? quantileEps2(d2, n, theiler, s.recTarget) : sdEps * sdEps;
  if (!(eps2 > 0)) return EMPTY_RESULT(rr);
  const eps = Math.sqrt(eps2);

  // Symmetric recurrence matrix (flat), Theiler band excluded
  const R = new Uint8Array(n * n);
  let recPoints = 0;
  let eligible = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + theiler; j < n; j++) {
      eligible += 2;
      if (d2[i * n + j] <= eps2) {
        R[i * n + j] = 1;
        R[j * n + i] = 1;
        recPoints += 2;
      }
    }
  }

  const diagLen = opts.withCells ? new Uint16Array(n * n) : undefined;
  const vertLen = opts.withCells ? new Uint16Array(n * n) : undefined;

  // Diagonal lines (upper triangle, mirrored ×2)
  const lineHist = new Map<number, number>();
  let detPoints = 0;
  let lineCount = 0;
  let lineSum = 0;
  let lmax = 0;
  const flushDiag = (k: number, endI: number, run: number) => {
    if (run < lmin) return;
    detPoints += run * 2;
    lineCount += 2;
    lineSum += run * 2;
    if (run > lmax) lmax = run;
    lineHist.set(run, (lineHist.get(run) || 0) + 2);
    if (diagLen) {
      for (let t = 0; t < run; t++) {
        const i = endI - t;
        const j = i + k;
        diagLen[i * n + j] = run;
        diagLen[j * n + i] = run;
      }
    }
  };
  for (let k = theiler; k < n; k++) {
    let run = 0;
    for (let i = 0; i + k < n; i++) {
      if (R[i * n + i + k]) run++;
      else {
        flushDiag(k, i - 1, run);
        run = 0;
      }
    }
    flushDiag(k, n - k - 1, run);
  }

  // Vertical lines (column-wise over full matrix; Theiler band acts as a break)
  let lamPoints = 0;
  let vCount = 0;
  let vSum = 0;
  let vmax = 0;
  for (let j = 0; j < n; j++) {
    let run = 0;
    for (let i = 0; i <= n; i++) {
      const on = i < n && R[i * n + j] === 1;
      if (on) run++;
      else {
        if (run >= vmin) {
          lamPoints += run;
          vCount++;
          vSum += run;
          if (run > vmax) vmax = run;
          if (vertLen) for (let t = 1; t <= run; t++) vertLen[(i - t) * n + j] = run;
        }
        run = 0;
      }
    }
  }

  let entr = 0;
  if (lineCount > 0) {
    lineHist.forEach(c => {
      const p = c / lineCount;
      if (p > 0) entr -= p * Math.log2(p);
    });
  }

  const res: RqaResult = {
    ok: true,
    n,
    beats: rr.length,
    eps,
    rec: eligible > 0 ? (recPoints / eligible) * 100 : 0,
    det: recPoints > 0 ? (detPoints / recPoints) * 100 : 0,
    lMean: lineCount > 0 ? lineSum / lineCount : 0,
    lmax,
    div: lmax > 0 ? 1 / lmax : 0,
    entr,
    lam: recPoints > 0 ? (lamPoints / recPoints) * 100 : 0,
    tt: vCount > 0 ? vSum / vCount : 0,
    vmax,
    rr
  };

  if (opts.withCells && diagLen && vertLen) {
    const cells = new Uint8Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const idx = i * n + j;
        if (Math.abs(i - j) < theiler) {
          cells[idx] = CELL.EXCLUDED;
          continue;
        }
        if (!R[idx]) continue;
        const dg = diagLen[idx] > 0;
        const vt = vertLen[idx] > 0;
        cells[idx] = dg && vt ? CELL.BOTH : dg ? CELL.DIAGONAL : vt ? CELL.VERTICAL : CELL.ISOLATED;
      }
    }
    res.cells = cells;
    res.diagLen = diagLen;
    res.vertLen = vertLen;
  }
  return res;
}

/** Run RQA on the most recent `settings.window` beats. */
export function computeRqa(rrAll: number[], settings: RqaSettings, opts: { withCells?: boolean } = {}): RqaResult {
  const rr = rrAll.slice(-settings.window).filter(v => Number.isFinite(v) && v > 0);
  if (rr.length < rqaMinBeats(settings)) return EMPTY_RESULT(rr);
  return analyseCore(rr, settings, { withCells: opts.withCells });
}

export interface SurrogateResult {
  ok: boolean;
  count: number;
  detMean: number;
  detSd: number;
  lamMean: number;
  lamSd: number;
  /** Robust z-score (vs surrogate median & MAD-scaled dispersion) */
  detZ: number;
  lamZ: number;
  /** Count of shuffled surrogates with DET >= observed DET */
  detExceed: number;
  /** Count of shuffled surrogates with LAM >= observed LAM */
  lamExceed: number;
  /** Non-parametric one-sided rank p-value: (exceed + 1) / (count + 1) */
  detP: number;
  /** Non-parametric one-sided rank p-value: (exceed + 1) / (count + 1) */
  lamP: number;
}

/** Deterministic PRNG so the score does not jitter when data is unchanged. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function robustScale(values: number[], med: number): number {
  if (values.length < 2) return 0.5;
  const absDevs = values.map(v => Math.abs(v - med));
  const madSigma = 1.4826 * medianOf(absDevs);
  const sd = stdDev(values);
  return Math.max(0.5, madSigma > 1e-6 ? madSigma : sd);
}

/**
 * Shuffle surrogates: destroy temporal order, keep the RR distribution.
 * ε is re-derived for every surrogate by the same rule as the data. In SD mode
 * that gives the identical ε (SD is order-invariant); in fixed-REC mode it keeps
 * the surrogate at the same recurrence rate, so DET and LAM are compared at
 * equal point density. Uses a non-parametric rank test (19 surrogates -> p = 1/20 = 0.05
 * when exceed === 0) paired with MAD-robust z-score reporting so ceiling skew near 100%
 * does not distort significance gating.
 */
export function computeSurrogates(base: RqaResult, settings: RqaSettings, count = RQA_SURROGATE_COUNT): SurrogateResult {
  const none: SurrogateResult = {
    ok: false,
    count: 0,
    detMean: 0,
    detSd: 0,
    lamMean: 0,
    lamSd: 0,
    detZ: 0,
    lamZ: 0,
    detExceed: 0,
    lamExceed: 0,
    detP: 1,
    lamP: 1
  };
  if (!base.ok) return none;
  const rng = mulberry32(base.rr.length * 7919 + Math.round(base.rr[base.rr.length - 1] || 0));
  const dets: number[] = [];
  const lams: number[] = [];
  const arr = base.rr.slice();
  for (let c = 0; c < count; c++) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    const r = analyseCore(arr, settings, {});
    if (r.ok) {
      dets.push(r.det);
      lams.push(r.lam);
    }
  }
  if (dets.length < 3) return none;
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const detMean = mean(dets);
  const lamMean = mean(lams);
  const detMed = medianOf(dets);
  const lamMed = medianOf(lams);
  const detSd = robustScale(dets, detMed);
  const lamSd = robustScale(lams, lamMed);

  let detExceed = 0;
  let lamExceed = 0;
  for (let i = 0; i < dets.length; i++) {
    if (dets[i] >= base.det - 1e-9) detExceed++;
    if (lams[i] >= base.lam - 1e-9) lamExceed++;
  }
  const detP = (detExceed + 1) / (dets.length + 1);
  const lamP = (lamExceed + 1) / (lams.length + 1);

  return {
    ok: true,
    count: dets.length,
    detMean,
    detSd,
    lamMean,
    lamSd,
    detZ: (base.det - detMed) / detSd,
    lamZ: (base.lam - lamMed) / lamSd,
    detExceed,
    lamExceed,
    detP,
    lamP
  };
}

export type RqaState = 'CHAOS' | 'LAMINAR' | 'PERIODIC' | 'CALIBRATING';

/** Reference robust z-score indicator (non-parametric rank test p <= 0.05 gates state). */
export const RQA_STRUCTURE_Z = 2.0;
/** Non-parametric rank-test significance threshold (exceed === 0 of 19 surrogates -> p = 0.05). */
export const RQA_RANK_ALPHA = 0.05;
/** Trapping index at or above which vertical (dwelling) structure dominates diagonal (cycling) structure. */
export const RQA_TRAPPING_THRESHOLD = 0.3;

/**
 * Trapping index = (LAM / DET) · (TT / L̄).
 * Near 0 when recurrences form long diagonals crossed by few, short verticals
 * (the trajectory keeps moving and retraces earlier paths: oscillation).
 * Near 1 when vertical lines are as common and as long as diagonals (the state
 * lingers: plateaus, slow drift). Both ratios are needed: at high recurrence
 * rates LAM ≈ DET for every signal and only the line lengths separate them,
 * while at low fixed recurrence rates lengths sit near the minimum and only
 * the LAM/DET share separates them.
 */
export function trappingIndex(r: RqaResult): number {
  if (!r.ok || !(r.det > 0) || !(r.lMean > 0)) return 0;
  return (r.lam / r.det) * (r.tt / r.lMean);
}

/**
 * State from DET and LAM together, judged against shuffled surrogates via
 * non-parametric rank test (exceed === 0 out of 19 surrogates => p = 1/20 = 0.05).
 * CALIBRATING: not enough vectors yet for a trustworthy label.
 * CHAOS (shown as "Irregular"): neither DET nor LAM clears the non-parametric rank test.
 * LAMINAR: structure is real and dominated by vertical lines (trapping index high).
 * PERIODIC: structure is real and dominated by diagonal lines.
 */
export function classifyRqa(r: RqaResult, sur?: SurrogateResult): RqaState {
  if (!r.ok || !sur || !sur.ok || r.n < RQA_MIN_STATE_VECTORS) return 'CALIBRATING';
  const detRankPass = sur.detExceed === 0 && sur.detP <= RQA_RANK_ALPHA + 1e-9;
  const lamRankPass = sur.lamExceed === 0 && sur.lamP <= RQA_RANK_ALPHA + 1e-9;
  if (!detRankPass && !lamRankPass) return 'CHAOS';
  return trappingIndex(r) >= RQA_TRAPPING_THRESHOLD ? 'LAMINAR' : 'PERIODIC';
}
