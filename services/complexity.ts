import { MSEMetrics } from '../types';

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
    data: number[],
    m: number = 2,
    r: number = 0.2,
    fixedSd?: number
): number => {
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
export const calculateMSE = (rrIntervals: number[], maxScale: number = 5): MSEMetrics => {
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
