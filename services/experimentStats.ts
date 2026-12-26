/**
 * Pure statistics shared by the heart experiments: the normal distribution, evidence that
 * adds up across sessions, a Bayes factor, and a time-shift test for two coupled series.
 */

/** Standard normal cumulative probability (Hart 1968 / West 2005, about 1e-15 accuracy). */
export function normCdf(x: number): number {
  if (Number.isNaN(x)) return NaN;
  const a = Math.abs(x);
  let upper: number;
  if (a > 37) {
    upper = 0;
  } else {
    const e = Math.exp((-a * a) / 2);
    if (a < 7.07106781186547) {
      let num = 3.52624965998911e-2 * a + 0.700383064443688;
      num = num * a + 6.37396220353165;
      num = num * a + 33.912866078383;
      num = num * a + 112.079291497871;
      num = num * a + 221.213596169931;
      num = num * a + 220.206867912376;
      let den = 8.83883476483184e-2 * a + 1.75566716318264;
      den = den * a + 16.064177579207;
      den = den * a + 86.7807322029461;
      den = den * a + 296.564248779674;
      den = den * a + 637.333633378831;
      den = den * a + 793.826512519948;
      den = den * a + 440.413735824752;
      upper = (e * num) / den;
    } else {
      const f = a + 1 / (a + 2 / (a + 3 / (a + 4 / (a + 0.65))));
      upper = e / f / 2.506628274631;
    }
  }
  return x > 0 ? 1 - upper : upper;
}

/** Inverse of `normCdf` (Acklam's approximation with one Halley refinement). */
export function normInv(p: number): number {
  if (!(p >= 0 && p <= 1)) return NaN;
  if (p === 0) return -Infinity;
  if (p === 1) return Infinity;
  if (p > 0.5) return -normInv(1 - p);
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-7.784894002430293e-3, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  let x: number;
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    x =
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else {
    const q = p - 0.5;
    const r = q * q;
    x =
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const u = (normCdf(x) - p) * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/** z for a two-sided p-value, carrying the sign of the measured effect. */
export function signedZFromP(pTwoSided: number, effect: number): number {
  if (effect === 0 || pTwoSided >= 1) return 0;
  return Math.sign(effect) * -normInv(pTwoSided / 2);
}

/** Combines independent z scores: sum(w z) / sqrt(sum(w^2)). Null when there is nothing to combine. */
export function stoufferZ(zs: readonly number[], weights?: readonly number[]): number | null {
  let num = 0;
  let den = 0;
  for (let i = 0; i < zs.length; i++) {
    const w = weights ? weights[i] : 1;
    num += w * zs[i];
    den += w * w;
  }
  return den > 0 ? num / Math.sqrt(den) : null;
}

/**
 * Bayes factor BF10 for a normal mean, with a N(0, tau^2) prior on the per-unit effect.
 * Above 1 the data favour an effect, below 1 they favour chance.
 */
export function bayesFactorNormal(z: number, n: number, tau: number): number {
  const v = n * tau * tau;
  return Math.exp(((z * z) / 2) * (v / (1 + v))) / Math.sqrt(1 + v);
}

/** Pearson correlation. Null for fewer than 3 pairs or a series that never moves. */
export function pearson(x: readonly number[], y: readonly number[]): number | null {
  const n = Math.min(x.length, y.length);
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i];
    my += y[i];
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxx > 1e-12 && syy > 1e-12 ? sxy / Math.sqrt(sxx * syy) : null;
}

export interface CircularShiftResult {
  r: number;
  /** One-sided: how often a shifted pairing correlates at least this strongly */
  p: number;
  /** r measured in standard deviations of the shifted pairings */
  z: number;
  shiftedMean: number;
  shiftedSd: number;
  shifts: number;
}

/**
 * Tests whether x and y move together in time by comparing their correlation with every
 * circular time shift of x from `minShift` to n - `minShift`. Shifting keeps each series'
 * own rhythm intact and breaks only the alignment between them.
 */
export function circularShiftTest(
  x: readonly number[],
  y: readonly number[],
  minShift: number
): CircularShiftResult | null {
  const n = Math.min(x.length, y.length);
  const first = Math.max(1, Math.floor(minShift));
  if (n - first < first) return null;
  const r = pearson(x, y);
  if (r === null) return null;
  const y0 = y.slice(0, n);
  let sum = 0;
  let sumSq = 0;
  let atLeast = 0;
  let shifts = 0;
  for (let s = first; s <= n - first; s++) {
    const rs = pearson([...x.slice(s, n), ...x.slice(0, s)], y0) ?? 0;
    sum += rs;
    sumSq += rs * rs;
    if (rs >= r) atLeast++;
    shifts++;
  }
  const shiftedMean = sum / shifts;
  const shiftedSd = Math.sqrt(Math.max(0, sumSq / shifts - shiftedMean * shiftedMean));
  if (shiftedSd < 1e-12) return null;
  return { r, p: (atLeast + 1) / (shifts + 1), z: (r - shiftedMean) / shiftedSd, shiftedMean, shiftedSd, shifts };
}
