/**
 * Shared vagal-age norm model.
 *
 * One reference curve drives the engine's physioAge / zScore AND the
 * VagalAgeModule chart, so the header, Z-score and plot can never disagree.
 *
 * Reference: approximate composite of short-term (2–5 min, rested, seated/supine)
 * RMSSD norms — Nunan et al. 2010 (Pacing Clin Electrophysiol, pooled short-term
 * review), Voss et al. 2015 (PLoS One, n≈1906, 5-min by decade & sex) and
 * Umetani et al. 1998 (JACC, decade trend). Knots are median RMSSD in ms;
 * interpolation is linear in ln space. σ of ln(RMSSD) ≈ 0.50 across cohorts.
 * This is an educational reference curve, not a clinical diagnostic norm.
 */

export type VagalSex = 'male' | 'female' | 'pooled';

export const NORM_MIN_AGE = 18;
export const NORM_MAX_AGE = 85;
export const LN_RMSSD_SD = 0.5;

// [age, median RMSSD ms]
const KNOTS: Record<'male' | 'female', Array<[number, number]>> = {
  male: [
    [18, 48], [20, 46], [30, 37], [40, 29], [50, 24], [60, 21], [70, 19], [85, 17.5]
  ],
  female: [
    [18, 52], [20, 49], [30, 39], [40, 30], [50, 24], [60, 20], [70, 18], [85, 16.5]
  ]
};

function lnKnots(sex: VagalSex): Array<[number, number]> {
  if (sex === 'pooled') {
    return KNOTS.male.map(([a, m], i) => [a, (Math.log(m) + Math.log(KNOTS.female[i][1])) / 2]);
  }
  return KNOTS[sex].map(([a, m]) => [a, Math.log(m)]);
}

const LN_CACHE: Record<VagalSex, Array<[number, number]>> = {
  male: lnKnots('male'),
  female: lnKnots('female'),
  pooled: lnKnots('pooled')
};

/** Median ln(RMSSD) for an age and sex. */
export function expectedLnRmssd(age: number, sex: VagalSex = 'pooled'): number {
  const k = LN_CACHE[sex];
  const a = Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, age));
  for (let i = 0; i < k.length - 1; i++) {
    const [a0, l0] = k[i];
    const [a1, l1] = k[i + 1];
    if (a <= a1) {
      const t = (a - a0) / (a1 - a0);
      return l0 + t * (l1 - l0);
    }
  }
  return k[k.length - 1][1];
}

/** ln(RMSSD) at a given cohort percentile (0–100). */
export function lnRmssdAtPercentile(age: number, pct: number, sex: VagalSex = 'pooled'): number {
  return expectedLnRmssd(age, sex) + normInv(pct / 100) * LN_RMSSD_SD;
}

/**
 * Vagal (autonomic) age: the age whose median ln(RMSSD) equals the reading.
 * Returns { age, bound } where bound flags readings beyond the reference range.
 */
export function vagalAgeFromLn(
  lnRmssd: number,
  sex: VagalSex = 'pooled'
): { age: number; bound: 'below' | 'above' | null } {
  if (!(lnRmssd > 0)) return { age: NaN, bound: null };
  const k = LN_CACHE[sex];
  if (lnRmssd >= k[0][1]) return { age: NORM_MIN_AGE, bound: 'below' };
  if (lnRmssd <= k[k.length - 1][1]) return { age: NORM_MAX_AGE, bound: 'above' };
  for (let i = 0; i < k.length - 1; i++) {
    const [a0, l0] = k[i];
    const [a1, l1] = k[i + 1];
    if (lnRmssd <= l0 && lnRmssd >= l1) {
      const t = (l0 - lnRmssd) / (l0 - l1 || 1);
      return { age: a0 + t * (a1 - a0), bound: null };
    }
  }
  return { age: NaN, bound: null };
}

export function zScoreFor(lnRmssd: number, age: number, sex: VagalSex = 'pooled'): number {
  if (!(lnRmssd > 0)) return 0;
  return (lnRmssd - expectedLnRmssd(age, sex)) / LN_RMSSD_SD;
}

export function percentileFromZ(z: number): number {
  return Math.max(0.5, Math.min(99.5, normCdf(z) * 100));
}

// Abramowitz–Stegun erf approximation
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(z * z) / 2));
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

// Acklam-style rational approximation of the inverse normal CDF
export function normInv(p: number): number {
  const pp = Math.max(1e-6, Math.min(1 - 1e-6, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  if (pp < plow) {
    const q = Math.sqrt(-2 * Math.log(pp));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (pp > 1 - plow) {
    const q = Math.sqrt(-2 * Math.log(1 - pp));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = pp - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// ---------------------------------------------------------------------------
// Profile + longitudinal log (localStorage, all access guarded)
// ---------------------------------------------------------------------------

export interface VagalAgeProfile {
  age: number;
  sex: VagalSex;
}

export interface VagalAgeEntry {
  id: string;
  timestamp: number;
  durationSec: number;
  lnRmssd: number;
  rmssd: number;
  meanHr: number;
  vagalAge: number;
  ageBound: 'below' | 'above' | null;
  zScore: number;
  percentile: number;
  chronoAge: number;
  sex: VagalSex;
  quality: number; // 0–100
  morning: boolean;
}

const PROFILE_KEY = 'heart_vagal_age_profile_v1';
const LOG_KEY = 'heart_vagal_age_log_v1';
const MAX_ENTRIES = 365;

export function loadVagalProfile(): VagalAgeProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    const age = Number(p.age);
    const sex: VagalSex = p.sex === 'male' || p.sex === 'female' ? p.sex : 'pooled';
    if (!isFinite(age)) return null;
    return { age: Math.round(Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, age))), sex };
  } catch {
    return null;
  }
}

export function saveVagalProfile(p: VagalAgeProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

export function loadVagalLog(): VagalAgeEntry[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.filter((e: any) => e && typeof e.timestamp === 'number' && typeof e.lnRmssd === 'number')
      : [];
  } catch {
    return [];
  }
}

function saveVagalLog(entries: VagalAgeEntry[]): void {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    /* storage unavailable */
  }
}

export function appendVagalEntry(e: Omit<VagalAgeEntry, 'id'>): VagalAgeEntry[] {
  const next = [{ ...e, id: `${e.timestamp}-${Math.random().toString(36).slice(2, 7)}` }, ...loadVagalLog()];
  saveVagalLog(next);
  return next.slice(0, MAX_ENTRIES);
}

export function deleteVagalEntry(id: string): VagalAgeEntry[] {
  const next = loadVagalLog().filter(e => e.id !== id);
  saveVagalLog(next);
  return next;
}

export function clearVagalLog(): VagalAgeEntry[] {
  saveVagalLog([]);
  return [];
}

export function vagalLogToCsv(entries: VagalAgeEntry[]): string {
  const header = 'timestamp_iso,duration_s,rmssd_ms,ln_rmssd,mean_hr_bpm,vagal_age_yr,chrono_age_yr,sex,z_score,percentile,quality,morning';
  const rows = entries.map(e =>
    [
      new Date(e.timestamp).toISOString(),
      e.durationSec,
      e.rmssd.toFixed(1),
      e.lnRmssd.toFixed(3),
      e.meanHr.toFixed(1),
      e.vagalAge.toFixed(1),
      e.chronoAge,
      e.sex,
      e.zScore.toFixed(2),
      e.percentile.toFixed(1),
      Math.round(e.quality),
      e.morning ? 1 : 0
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

/** Baseline stats of ln(RMSSD) over the most recent N entries (morning-only when enough exist). */
export function personalBaseline(entries: VagalAgeEntry[], n = 14): { mean: number; sd: number; count: number; morningOnly: boolean } | null {
  const morning = entries.filter(e => e.morning);
  const morningOnly = morning.length >= 3;
  const pool = (morningOnly ? morning : entries).slice(0, n);
  if (pool.length < 3) return null;
  const mean = pool.reduce((s, e) => s + e.lnRmssd, 0) / pool.length;
  const sd = Math.sqrt(pool.reduce((s, e) => s + (e.lnRmssd - mean) ** 2, 0) / (pool.length - 1));
  return { mean, sd, count: pool.length, morningOnly };
}

// ---------------------------------------------------------------------------
// Bonnemeier (2003), Koskinen (2009) & Acharya (2004) Age/Sex Linear & Nonlinear Norms
// ---------------------------------------------------------------------------

export interface StratifiedNormReference {
  cohort: 'Bonnemeier · Koskinen · Acharya';
  age: number;
  sex: VagalSex;
  /** Expected short-term SDNN median (ms) */
  expectedSdnnMs: number;
  /** Expected short-term RMSSD median (ms) */
  expectedRmssdMs: number;
  /** Expected nonlinear DFA alpha1 (Acharya / Voss age-sex trajectory) */
  expectedAlpha1: number;
  /** Expected nonlinear Sample Entropy (Acharya aging decline curve) */
  expectedSampEn: number;
  /** Sex-specific vagal advantage note (women < 50y higher HF/RMSSD, converging post-50) */
  sexSlopeNote: string;
}

function interpKnots(knots: Array<[number, number]>, age: number): number {
  const a = Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, age));
  for (let i = 0; i < knots.length - 1; i++) {
    const [a0, v0] = knots[i];
    const [a1, v1] = knots[i + 1];
    if (a <= a1) {
      const t = (a - a0) / (a1 - a0 || 1);
      return v0 + t * (v1 - v0);
    }
  }
  return knots[knots.length - 1][1];
}

const SDNN_KNOTS: Record<'male' | 'female', Array<[number, number]>> = {
  male: [[18, 66], [30, 56], [40, 47], [50, 40], [60, 35], [70, 31], [85, 28]],
  female: [[18, 62], [30, 53], [40, 45], [50, 39], [60, 34], [70, 30], [85, 27]]
};

const ALPHA1_KNOTS: Record<'male' | 'female', Array<[number, number]>> = {
  male: [[18, 1.02], [30, 1.07], [40, 1.12], [50, 1.16], [60, 1.19], [70, 1.21], [85, 1.22]],
  female: [[18, 0.96], [30, 1.01], [40, 1.07], [50, 1.13], [60, 1.17], [70, 1.20], [85, 1.21]]
};

const SAMPEN_KNOTS: Record<'male' | 'female', Array<[number, number]>> = {
  male: [[18, 1.72], [30, 1.58], [40, 1.46], [50, 1.35], [60, 1.26], [70, 1.18], [85, 1.10]],
  female: [[18, 1.78], [30, 1.64], [40, 1.50], [50, 1.37], [60, 1.27], [70, 1.18], [85, 1.10]]
};

/**
 * Returns Bonnemeier (2003), Koskinen (2009), and Acharya (2004) age- and sex-stratified
 * linear (SDNN, RMSSD) and nonlinear (DFA alpha1, SampEn) reference values.
 */
export function getStratifiedAutonomicNorms(
  age: number,
  sex: VagalSex = 'pooled'
): StratifiedNormReference {
  const evalPair = (table: Record<'male' | 'female', Array<[number, number]>>) =>
    sex === 'pooled'
      ? 0.5 * (interpKnots(table.male, age) + interpKnots(table.female, age))
      : interpKnots(table[sex], age);

  const expectedRmssdMs = Math.exp(expectedLnRmssd(age, sex));
  const expectedSdnnMs = evalPair(SDNN_KNOTS);
  const expectedAlpha1 = evalPair(ALPHA1_KNOTS);
  const expectedSampEn = evalPair(SAMPEN_KNOTS);

  const sexSlopeNote =
    sex === 'female'
      ? age < 50
        ? 'Female pre-50y curve: higher baseline vagal HF/RMSSD & SampEn, lower DFA α₁ (Bonnemeier/Koskinen).'
        : 'Female 50+ curve: autonomic linear & nonlinear trajectories converge with male norms post-menopause.'
      : sex === 'male'
        ? 'Male curve: slightly higher SDNN & DFA α₁ across young adulthood with steeper RMSSD decline.'
        : 'Sex-pooled reference curve; select Male or Female for Bonnemeier/Koskinen/Acharya stratification.';

  return {
    cohort: 'Bonnemeier · Koskinen · Acharya',
    age,
    sex,
    expectedSdnnMs,
    expectedRmssdMs,
    expectedAlpha1,
    expectedSampEn,
    sexSlopeNote
  };
}

