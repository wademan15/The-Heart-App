import { inSmoothSwing } from './beatSwing.ts';
import type { MSEMetrics } from '../types.ts';

/**
 * COARSE GRAINING
 * Averages the time series over non-overlapping windows of length `scale`.
 */
const coarseGrain = (data: number[], scale: number): number[] => {
    if (scale <= 1) return data;
    const len = Math.floor(data.length / scale);
    if (len === 0) return [];
    const output = new Array<number>(len);

    for (let i = 0; i < len; i++) {
        let sum = 0;
        const base = i * scale;
        for (let j = 0; j < scale; j++) {
            sum += data[base + j];
        }
        output[i] = sum / scale;
    }
    return output;
};

/**
 * SAMPLE ENTROPY (SampEn)
 * Measures the negative natural logarithm of the conditional probability that
 * two sequences similar for `m` points remain similar at `m + 1` points
 * within Chebyshev distance `r * sd`.
 *
 * When `fixedSd` is provided (standard Costa et al. 2002 MSE), the original
 * series standard deviation is held constant across coarse-grained scales.
 */
export const sampleEntropy = (
    rawData: number[],
    m: number = 2,
    r: number = 0.2,
    fixedSd?: number
): number => {
    const start = Math.max(0, rawData.length - 600);
    const data: number[] = [];
    for (let i = start; i < rawData.length; i++) {
        if (Number.isFinite(rawData[i])) data.push(rawData[i]);
    }
    const N = data.length;
    if (N < m + 5) return 0;

    let sd = fixedSd;
    if (sd === undefined) {
        let sum = 0;
        for (let i = 0; i < N; i++) sum += data[i];
        const mean = sum / N;
        let sqSum = 0;
        for (let i = 0; i < N; i++) {
            const d = data[i] - mean;
            sqSum += d * d;
        }
        sd = Math.sqrt(sqSum / (N - 1));
    }

    if (!Number.isFinite(sd) || sd <= 1e-9) return 0;
    const tolerance = r * sd;

    let countM = 0;
    let countM1 = 0;
    const limit = N - m;

    for (let i = 0; i < limit; i++) {
        for (let j = i + 1; j < limit; j++) {
            let match = true;
            for (let k = 0; k < m; k++) {
                if (Math.abs(data[i + k] - data[j + k]) > tolerance) {
                    match = false;
                    break;
                }
            }

            if (match) {
                countM++;
                if (Math.abs(data[i + m] - data[j + m]) <= tolerance) {
                    countM1++;
                }
            }
        }
    }

    if (countM === 0 || countM1 === 0) return 0;
    const val = -Math.log(countM1 / countM);
    return Number.isFinite(val) ? Math.max(0, val) : 0;
};

/**
 * MULTI-SCALE ENTROPY (Costa et al., 2002)
 * Computes SampEn across coarse-grained scales using the original series' SD
 * for tolerance `r * SD_orig`.
 */
export const calculateMSE = (rawRrIntervals: number[], maxScale: number = 5): MSEMetrics => {
    const start = Math.max(0, rawRrIntervals.length - 600);
    const rrIntervals: number[] = [];
    for (let i = start; i < rawRrIntervals.length; i++) {
        if (Number.isFinite(rawRrIntervals[i])) rrIntervals.push(rawRrIntervals[i]);
    }
    const N = rrIntervals.length;
    if (N < 60) {
        return { scales: [], entropy: [], complexityIndex: 0 };
    }

    // Compute original signal SD once (standard MSE convention)
    let sum = 0;
    for (let i = 0; i < N; i++) sum += rrIntervals[i];
    const mean = sum / N;
    let sqSum = 0;
    for (let i = 0; i < N; i++) {
        const d = rrIntervals[i] - mean;
        sqSum += d * d;
    }
    const origSd = Math.sqrt(sqSum / (N - 1));
    if (!Number.isFinite(origSd) || origSd <= 1e-9) {
        return { scales: [], entropy: [], complexityIndex: 0 };
    }

    const scales: number[] = [];
    const entropy: number[] = [];
    let complexityIndex = 0;

    for (let scale = 1; scale <= maxScale; scale++) {
        const coarseData = coarseGrain(rrIntervals, scale);
        if (coarseData.length < 20) break;

        // m=2, r=0.15 with original SD are standard cardiac MSE parameters
        const en = sampleEntropy(coarseData, 2, 0.15, origSd);
        scales.push(scale);
        entropy.push(en);
        complexityIndex += en;
    }

    return { scales, entropy, complexityIndex };
};

/* ------------------------------------------------------------------------ */
/* Resilience engine: artifact-cleaned Refined Composite MSE + surrogate     */
/* ------------------------------------------------------------------------ */

export const RESILIENCE_MAX_SCALE = 5;
export const RESILIENCE_WINDOW_BEATS = 500;
/** Below this many clean beats nothing is reported (τ1 alone would be noisy). */
export const RESILIENCE_MIN_BEATS = 120;
export const RESILIENCE_RECOMPUTE_MS = 5000;
/**
 * A scale is only reported when its pooled (m+1)-length match count reaches this
 * value. The relative error of SampEn is roughly 1/sqrt(A), so fewer matches
 * means the estimate is dominated by chance and is flagged undefined instead.
 */
export const RESILIENCE_MIN_MATCHES = 20;
/** 19 shuffles: the smallest ensemble for a one-sided rank test at p = 0.05. */
export const RESILIENCE_SURROGATES = 19;

export const cleanRrSegmentsForEntropy = (
    rr: number[]
): { segments: number[][]; clean: number[]; artifactPct: number } => {
    const clean: number[] = [];
    const segments: number[][] = [];
    let currentSeg: number[] = [];
    const flush = () => {
        if (currentSeg.length > 0) {
            segments.push(currentSeg);
            currentSeg = [];
        }
    };
    const half = 2;
    for (let i = 0; i < rr.length; i++) {
        const v = rr[i];
        if (!Number.isFinite(v) || v < 300 || v > 2000) {
            flush();
            continue;
        }
        const neigh: number[] = [];
        for (let j = Math.max(0, i - half); j <= Math.min(rr.length - 1, i + half); j++) {
            if (j === i) continue;
            const nv = rr[j];
            if (Number.isFinite(nv) && nv >= 300 && nv <= 2000) neigh.push(nv);
        }
        let ok = true;
        if (neigh.length >= 2) {
            neigh.sort((a, b) => a - b);
            const mid = Math.floor(neigh.length / 2);
            const med = neigh.length % 2 ? neigh[mid] : (neigh[mid - 1] + neigh[mid]) / 2;
            ok = Math.abs(v - med) <= 0.2 * med || inSmoothSwing(rr, i, med);
        }
        if (ok) {
            clean.push(v);
            currentSeg.push(v);
        } else {
            flush();
        }
    }
    flush();
    const artifactPct = rr.length ? ((rr.length - clean.length) / rr.length) * 100 : 0;
    return { segments, clean, artifactPct };
};

/**
 * Removes physiologically impossible beats and ectopic / missed-beat artifacts.
 * A beat is rejected when it is outside 300–2000 ms or deviates more than 20%
 * from the median of its 4 surrounding neighbours without being part of a deep breath's swing. Rejected beats are dropped
 * (not interpolated) so no synthetic values enter the entropy estimate.
 */
export const cleanRrForEntropy = (rr: number[]): { clean: number[]; artifactPct: number } => {
    const { clean, artifactPct } = cleanRrSegmentsForEntropy(rr);
    return { clean, artifactPct };
};

/**
 * Counts template pairs matching for m points (B) and for m+1 points (A) within
 * a Chebyshev tolerance. Both use the same N-m templates and exclude self-matches
 * (Richman & Moorman 2000).
 */
const countMatches = (data: number[], m: number, tolerance: number): { B: number; A: number } => {
    const limit = data.length - m;
    let B = 0;
    let A = 0;
    for (let i = 0; i < limit; i++) {
        for (let j = i + 1; j < limit; j++) {
            let match = true;
            for (let k = 0; k < m; k++) {
                if (Math.abs(data[i + k] - data[j + k]) > tolerance) {
                    match = false;
                    break;
                }
            }
            if (match) {
                B++;
                if (Math.abs(data[i + m] - data[j + m]) <= tolerance) A++;
            }
        }
    }
    return { B, A };
};

const coarseGrainOffset = (data: number[], scale: number, offset: number): number[] => {
    const len = Math.floor((data.length - offset) / scale);
    const out = new Array<number>(Math.max(0, len));
    for (let i = 0; i < len; i++) {
        let sum = 0;
        const base = offset + i * scale;
        for (let j = 0; j < scale; j++) sum += data[base + j];
        out[i] = sum / scale;
    }
    return out;
};

const stdDev = (data: number[]): number => {
    const N = data.length;
    if (N < 2) return 0;
    let sum = 0;
    for (let i = 0; i < N; i++) sum += data[i];
    const mean = sum / N;
    let sq = 0;
    for (let i = 0; i < N; i++) sq += (data[i] - mean) ** 2;
    return Math.sqrt(sq / (N - 1));
};

/** Least-squares slope of entropy against scale number (entropy units per scale). */
const scaleSlope = (entropy: number[]): number => {
    const n = entropy.length;
    if (n < 2) return 0;
    const mx = (n + 1) / 2;
    let my = 0;
    for (let i = 0; i < n; i++) my += entropy[i];
    my /= n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
        num += (i + 1 - mx) * (entropy[i] - my);
        den += (i + 1 - mx) ** 2;
    }
    return den > 0 ? num / den : 0;
};

export interface RcmseResult {
    entropy: number[];
    valid: boolean[];
    /** Pooled (m+1)-length match count per scale. */
    matches: number[];
    /**
     * Unthresholded estimate per scale: +Infinity when no (m+1) matches were found,
     * NaN when it cannot be formed at all. Used only for rank tests, where a
     * shuffle with too few matches must still count as "higher entropy".
     */
    raw: number[];
}

/**
 * Count Chebyshev (m) and (m+1) template matches pooled across disjoint contiguous segments
 * without allowing any template to straddle an excised artifact gap.
 */
const countPooledSegmentMatches = (
    cgSegments: number[][],
    m: number,
    tol: number
): { B: number; A: number } => {
    const segIdx: number[] = [];
    const offsets: number[] = [];
    for (let s = 0; s < cgSegments.length; s++) {
        const limit = cgSegments[s].length - m;
        for (let k = 0; k < limit; k++) {
            segIdx.push(s);
            offsets.push(k);
        }
    }
    const nTpl = segIdx.length;
    let B = 0;
    let A = 0;
    for (let p = 0; p < nTpl - 1; p++) {
        const sP = cgSegments[segIdx[p]];
        const oP = offsets[p];
        for (let q = p + 1; q < nTpl; q++) {
            const sQ = cgSegments[segIdx[q]];
            const oQ = offsets[q];
            let match = true;
            for (let d = 0; d < m; d++) {
                if (Math.abs(sP[oP + d] - sQ[oQ + d]) > tol) {
                    match = false;
                    break;
                }
            }
            if (!match) continue;
            B++;
            if (Math.abs(sP[oP + m] - sQ[oQ + m]) <= tol) {
                A++;
            }
        }
    }
    return { B, A };
};

/**
 * REFINED COMPOSITE MSE (Wu, Wu, Lin, Lee & Peng 2014, Physics Letters A 378).
 * For each scale τ the series is coarse-grained from all τ start offsets, the
 * template-match counts are pooled, and the log is taken once:
 *   RCMSE(τ) = -ln( Σ_k A_k / Σ_k B_k )
 * The tolerance is r × SD of the ORIGINAL series at every scale (Costa 2002).
 * Cross-segment non-bridging templates are pooled so scattered ectopic gaps do not
 * discard valid cross-epoch matches.
 */
export const calculateRCMSE = (
    rr: number[],
    maxScale: number = RESILIENCE_MAX_SCALE,
    m: number = 2,
    r: number = 0.15,
    minMatches: number = RESILIENCE_MIN_MATCHES,
    segments?: number[][]
): RcmseResult => {
    const entropy: number[] = [];
    const valid: boolean[] = [];
    const matches: number[] = [];
    const raw: number[] = [];
    const sd = stdDev(rr);
    const degenerate = !Number.isFinite(sd) || sd <= 1e-9;
    const tol = r * sd;
    const activeSegs = segments && segments.length > 0 ? segments : [rr];
    for (let scale = 1; scale <= maxScale; scale++) {
        let B = 0;
        let A = 0;
        if (!degenerate) {
            for (let k = 0; k < scale; k++) {
                const cgPool: number[][] = [];
                for (let si = 0; si < activeSegs.length; si++) {
                    const seg = activeSegs[si];
                    if (seg.length < scale * (m + 1) + k) continue;
                    const cg = coarseGrainOffset(seg, scale, k);
                    if (cg.length > m) cgPool.push(cg);
                }
                if (cgPool.length > 0) {
                    const c = countPooledSegmentMatches(cgPool, m, tol);
                    B += c.B;
                    A += c.A;
                }
            }
        }
        const val = A > 0 && B > 0 ? -Math.log(A / B) : NaN;
        const ok = A >= minMatches && Number.isFinite(val);
        valid.push(ok);
        entropy.push(ok ? Math.max(0, val) : 0);
        matches.push(A);
        raw.push(B > 0 ? (A > 0 ? Math.max(0, val) : Infinity) : NaN);
    }
    return { entropy, valid, matches, raw };
};

/** Seeded mulberry32 generator so a surrogate ensemble is reproducible. */
const mulberry32 = (seed: number) => {
    let t = seed >>> 0;
    return () => {
        t = (t + 0x6d2b79f5) >>> 0;
        let x = Math.imul(t ^ (t >>> 15), 1 | t);
        x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
};

const shuffled = (data: number[], rand: () => number): number[] => {
    const out = data.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
    }
    return out;
};

/**
 * Artifact-cleaned RCMSE over the last 500 beats with a shuffled-surrogate test.
 *
 * Shuffling keeps the exact beat distribution (and therefore the tolerance) but
 * destroys temporal order. Two one-sided rank tests against the ensemble:
 *  - structureP: is beat-to-beat (τ1) entropy LOWER than every shuffle, i.e. does
 *    the rhythm carry real temporal structure rather than uncorrelated noise?
 *  - persistenceP: does entropy hold up across scales better than shuffles (whose
 *    entropy always falls with scale), i.e. is the across-scale slope higher?
 * With 19 surrogates the smallest attainable p is 1/20 = 0.05.
 *
 * The Complexity Index is only reported when all five scales are defined; a
 * partial sum would read as falsely low complexity.
 */
export const analyzeResilience = (
    rr: number[],
    now: number = Date.now(),
    surrogateCount: number = RESILIENCE_SURROGATES,
    seed: number = now
): MSEMetrics => {
    const window = rr.length > RESILIENCE_WINDOW_BEATS ? rr.slice(-RESILIENCE_WINDOW_BEATS) : rr;
    const { segments, clean, artifactPct } = cleanRrSegmentsForEntropy(window);
    const base: MSEMetrics = {
        scales: [],
        entropy: [],
        complexityIndex: 0,
        valid: [],
        ciDefined: false,
        beatsUsed: clean.length,
        artifactPct,
        method: 'RCMSE',
        computedAt: now
    };
    if (clean.length < RESILIENCE_MIN_BEATS) return base;

    const real = calculateRCMSE(clean, RESILIENCE_MAX_SCALE, 2, 0.15, RESILIENCE_MIN_MATCHES, segments);
    const scales = real.entropy.map((_, i) => i + 1);
    const ciDefined = real.valid.length === RESILIENCE_MAX_SCALE && real.valid.every(Boolean);
    const result: MSEMetrics = {
        ...base,
        scales,
        entropy: real.entropy,
        valid: real.valid,
        matches: real.matches,
        ciDefined,
        complexityIndex: ciDefined ? real.entropy.reduce((a, v) => a + v, 0) : 0
    };

    if (!real.valid[0] || surrogateCount < 1) return result;

    const rand = mulberry32(seed);
    const n = real.entropy.length;
    const sum = new Array<number>(n).fill(0);
    const cnt = new Array<number>(n).fill(0);
    const lo = new Array<number>(n).fill(Infinity);
    const hi = new Array<number>(n).fill(-Infinity);
    let tau1Used = 0;
    let tau1AtOrBelow = 0;
    let slopeUsed = 0;
    let slopeAtOrAbove = 0;
    let slopeSum = 0;
    const realSlope = ciDefined ? scaleSlope(real.entropy) : 0;
    const segLengths = segments.map(s => s.length);

    for (let s = 0; s < surrogateCount; s++) {
        const shuf = shuffled(clean, rand);
        let surSegs: number[][] | undefined;
        if (segLengths.length > 1) {
            surSegs = [];
            let pos = 0;
            for (let k = 0; k < segLengths.length; k++) {
                const len = segLengths[k];
                surSegs.push(shuf.slice(pos, pos + len));
                pos += len;
            }
        }
        const sur = calculateRCMSE(shuf, RESILIENCE_MAX_SCALE, 2, 0.15, RESILIENCE_MIN_MATCHES, surSegs);
        for (let i = 0; i < n; i++) {
            if (!sur.valid[i]) continue;
            sum[i] += sur.entropy[i];
            cnt[i]++;
            if (sur.entropy[i] < lo[i]) lo[i] = sur.entropy[i];
            if (sur.entropy[i] > hi[i]) hi[i] = sur.entropy[i];
        }
        // Rank tests use the raw estimates: discarding shuffles with few matches would
        // throw away exactly the high-entropy ones and bias the test toward "noise".
        if (!Number.isNaN(sur.raw[0])) {
            tau1Used++;
            if (sur.raw[0] <= real.entropy[0]) tau1AtOrBelow++;
        }
        if (ciDefined && sur.raw.every(Number.isFinite)) {
            const sl = scaleSlope(sur.raw);
            slopeUsed++;
            slopeSum += sl;
            if (sl >= realSlope) slopeAtOrAbove++;
        }
    }

    // A scale is only drawn for the surrogate when most shuffles defined it.
    const enough = (c: number) => c >= Math.ceil(surrogateCount / 2);
    result.surrogateValid = cnt.map(enough);
    result.surrogateEntropy = sum.map((v, i) => (enough(cnt[i]) ? v / cnt[i] : 0));
    result.surrogateLo = lo.map((v, i) => (enough(cnt[i]) ? v : 0));
    result.surrogateHi = hi.map((v, i) => (enough(cnt[i]) ? v : 0));
    result.surrogateCount = surrogateCount;
    if (enough(tau1Used)) {
        result.structureP = (1 + tau1AtOrBelow) / (tau1Used + 1);
    }
    if (ciDefined && enough(slopeUsed)) {
        result.scaleSlope = realSlope;
        result.surrogateSlope = slopeSum / slopeUsed;
        result.persistenceP = (1 + slopeAtOrAbove) / (slopeUsed + 1);
    }
    return result;
};

let resilienceCache: { at: number; result: MSEMetrics } | null = null;

/**
 * Throttled entry point for the live pipeline: recomputed at most every 5 s so
 * the UI receives calm, stable updates instead of per-beat jitter. While still
 * collecting beats it refreshes every second so the beat counter stays current.
 */
export const computeResilienceMSE = (rr: number[], now: number = Date.now()): MSEMetrics => {
    if (resilienceCache) {
        const age = now - resilienceCache.at;
        const hold = resilienceCache.result.scales.length ? RESILIENCE_RECOMPUTE_MS : 1000;
        if (age >= 0 && age < hold) return resilienceCache.result;
    }
    const result = analyzeResilience(rr, now);
    resilienceCache = { at: now, result };
    return result;
};

/** Clears the throttle cache (new recording / engine reset). */
export const resetResilienceMSE = (): void => {
    resilienceCache = null;
};
