// A lightweight, zero-centered LSTM + online adaptive predictor for RR interval forecasting.
// Operates in seconds (deltaRR in seconds) and tracks genuine prediction accuracy for confidence,
// augmented with an Inverse Gaussian Point-Process (IGP) probabilistic head (arXiv:2604.13815v3).

import type { OracleMetrics } from '../types';

/** Abramowitz & Stegun 7.1.26 rational approximation of erf(x), max error < 1.5e-7. */
function erfApprox(x: number): number {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const poly =
        (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t);
    return sign * (1 - poly * Math.exp(-ax * ax));
}

function normCdf(z: number): number {
    if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
    if (z < -8) return 0;
    if (z > 8) return 1;
    return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

/**
 * Numerically stable Inverse Gaussian CDF F_IG(x; mu, lambda) in [0, 1].
 * Guards exp(2*lambda/mu) * Phi(-z) against Float64 overflow using log-space Mills ratio
 * when 2*lambda/mu is large (typical for HRV where mu ~ 800 ms, sigma ~ 30 ms).
 */
function inverseGaussianCdf(x: number, mu: number, lambda: number): number {
    if (!(x > 0) || !(mu > 0) || !(lambda > 0)) return 0.5;
    const sqrtLamOverX = Math.sqrt(lambda / x);
    const z1 = sqrtLamOverX * (x / mu - 1);
    const z2 = sqrtLamOverX * (x / mu + 1);
    const term1 = normCdf(z1);

    const exponent = (2 * lambda) / mu;
    let term2 = 0;
    if (exponent < 60 && z2 < 8) {
        term2 = Math.exp(exponent) * normCdf(-z2);
    } else {
        // Log-space asymptotic: exp(exponent) * Phi(-z2) ~ exp(exponent - 0.5*z2^2) / (z2 * sqrt(2*pi))
        const logTerm = exponent - 0.5 * z2 * z2 - Math.log(Math.max(1e-6, z2) * Math.sqrt(2 * Math.PI));
        if (logTerm > -700 && logTerm < 20) {
            term2 = Math.exp(logTerm);
        }
    }
    const cdf = term1 + term2;
    return Number.isFinite(cdf) ? Math.max(0, Math.min(1, cdf)) : 0.5;
}

export class MicroLSTM {
    private hiddenState: Float32Array;
    private cellState: Float32Array;
    private hiddenSize: number;

    // Deterministic, zero-centered reservoir weights (no positive saturation drift)
    private Wf: Float32Array;
    private Wi: Float32Array;
    private Wc: Float32Array;
    private Wo: Float32Array;
    private Wout: Float32Array;

    // Online LMS adaptation & error tracking
    private lastPredictedDeltaSec: number = 0;
    private hasPrediction: boolean = false;
    private emaAbsErrorMs: number = 50;
    private sampleCount: number = 0;

    // Inverse Gaussian Point-Process probabilistic head & KS time-rescaling tracker
    private emaVarMs2: number = 900;
    private prevIgMeanMs: number = 0;
    private prevIgLambdaMs: number = 0;
    private ksUniforms: number[] = [];

    constructor(inputSize: number = 1, hiddenSize: number = 6) {
        this.hiddenSize = hiddenSize;
        this.hiddenState = new Float32Array(hiddenSize);
        this.cellState = new Float32Array(hiddenSize);

        const cols = hiddenSize + inputSize;
        const size = hiddenSize * cols;

        this.Wf = this.initDeterministicWeights(size, 101, 0.35, 0.15);
        this.Wi = this.initDeterministicWeights(size, 203, 0.0, 0.25);
        this.Wc = this.initDeterministicWeights(size, 307, 0.0, 0.35);
        this.Wo = this.initDeterministicWeights(size, 409, 0.0, 0.25);
        this.Wout = this.initDeterministicWeights(hiddenSize, 521, 0.0, 0.05);
    }

    // Deterministic LCG PRNG so reservoir behavior is reproducible
    private initDeterministicWeights(size: number, seed: number, bias: number, scale: number): Float32Array {
        const w = new Float32Array(size);
        let s = seed;
        for (let i = 0; i < size; i++) {
            s = (s * 1664525 + 1013904223) >>> 0;
            const u = (s / 0xffffffff) * 2 - 1; // [-1, 1]
            w[i] = u * scale + bias;
        }
        return w;
    }

    private sigmoid(x: number): number {
        if (x < -20) return 0;
        if (x > 20) return 1;
        return 1 / (1 + Math.exp(-x));
    }

    /**
     * Takes the observed RR delta in SECONDS (e.g., (rr[t] - rr[t-1]) / 1000)
     * and returns the predicted NEXT RR delta in SECONDS.
     * Also updates online readout weights via normalized LMS for genuine accuracy.
     */
    public predict(inputDeltaSec: number): number {
        const x = Number.isFinite(inputDeltaSec)
            ? Math.max(-0.5, Math.min(0.5, inputDeltaSec))
            : 0;

        // 1. Evaluate previous prediction error & adapt output weights (online LMS)
        if (this.hasPrediction) {
            const errSec = x - this.lastPredictedDeltaSec;
            const errMs = Math.abs(errSec) * 1000;
            this.emaAbsErrorMs = this.emaAbsErrorMs * 0.85 + errMs * 0.15;

            let normSq = 1e-4;
            for (let h = 0; h < this.hiddenSize; h++) {
                normSq += this.hiddenState[h] * this.hiddenState[h];
            }
            const lr = 0.08 / normSq;
            for (let h = 0; h < this.hiddenSize; h++) {
                this.Wout[h] = Math.max(-1.0, Math.min(1.0, this.Wout[h] + lr * errSec * this.hiddenState[h]));
            }
        }

        // 2. Forward propagate LSTM cell
        const combinedLen = this.hiddenSize + 1;
        let idx = 0;
        for (let h = 0; h < this.hiddenSize; h++) {
            let sumF = 0, sumI = 0, sumC = 0, sumO = 0;
            for (let k = 0; k < combinedLen; k++) {
                const v = k < this.hiddenSize ? this.hiddenState[k] : x;
                sumF += v * this.Wf[idx];
                sumI += v * this.Wi[idx];
                sumC += v * this.Wc[idx];
                sumO += v * this.Wo[idx];
                idx++;
            }

            const f = this.sigmoid(sumF);
            const iGate = this.sigmoid(sumI);
            const cTilde = Math.tanh(sumC);
            const o = this.sigmoid(sumO);

            this.cellState[h] = f * this.cellState[h] + iGate * cTilde;
            this.hiddenState[h] = o * Math.tanh(this.cellState[h]);
        }

        // 3. Linear readout + damped momentum (RSA swings are smooth & mean-reverting)
        let learnedDelta = 0;
        for (let h = 0; h < this.hiddenSize; h++) {
            learnedDelta += this.hiddenState[h] * this.Wout[h];
        }

        // Damped persistence (0.45 * current delta) + learned nonlinear residual
        const predictedDeltaSec = Math.max(-0.25, Math.min(0.25, x * 0.45 + learnedDelta));
        this.lastPredictedDeltaSec = predictedDeltaSec;
        this.hasPrediction = true;
        this.sampleCount++;

        return predictedDeltaSec;
    }

    /**
     * Returns genuine 0..1 confidence based on recent EMA prediction error (ms).
     */
    public getConfidence(): number {
        if (this.sampleCount < 3) return 0;
        // 0ms error -> 0.99, 100ms error -> 0.20
        const conf = Math.exp(-this.emaAbsErrorMs / 80);
        return Math.max(0.05, Math.min(0.99, conf));
    }

    /**
     * Inverse Gaussian Point-Process (IGP) probabilistic forecast & KS time-rescaling fit.
     * Call after `predict()` on each beat with the observed RR interval (ms).
     */
    public predictInverseGaussian(observedRrMs: number): OracleMetrics {
        const obs = Number.isFinite(observedRrMs)
            ? Math.max(280, Math.min(2200, observedRrMs))
            : 800;

        // 1. Score previous IGP forecast via time-rescaling PIT u_t = F_IG(obs; mu_{t-1}, lambda_{t-1})
        if (this.prevIgMeanMs > 0 && this.prevIgLambdaMs > 0) {
            const errMs = obs - this.prevIgMeanMs;
            this.emaVarMs2 = Math.max(25, Math.min(40000, this.emaVarMs2 * 0.88 + errMs * errMs * 0.12));
            const u = inverseGaussianCdf(obs, this.prevIgMeanMs, this.prevIgLambdaMs);
            this.ksUniforms.push(u);
            if (this.ksUniforms.length > 32) this.ksUniforms.shift();
        }

        // 2. Compute next-beat Inverse Gaussian parameters (mu_t, lambda_t = mu_t^3 / sigma^2)
        const predictedNext = obs + this.lastPredictedDeltaSec * 1000;
        const igMeanMs = Math.max(300, Math.min(2000, predictedNext));
        const variance = Math.max(25, this.emaVarMs2);
        const igLambdaMs = (igMeanMs * igMeanMs * igMeanMs) / variance;
        const sdMs = Math.sqrt(variance);
        const ci90LowMs = Math.max(280, Math.min(2200, igMeanMs - 1.645 * sdMs));
        const ci90HighMs = Math.max(ci90LowMs + 5, Math.min(2200, igMeanMs + 1.645 * sdMs));

        // Hazard rate proxy at mean: 1000 / mu (beats/sec)
        const hazardRateHz = 1000 / Math.max(280, igMeanMs);

        // 3. Empirical Kolmogorov-Smirnov distance against Uniform(0,1)
        let ksStat = 0.25;
        if (this.ksUniforms.length >= 6) {
            const sorted = this.ksUniforms.slice().sort((a, b) => a - b);
            const m = sorted.length;
            let maxD = 0;
            for (let i = 0; i < m; i++) {
                const expected = (i + 0.5) / m;
                const d = Math.abs(sorted[i] - expected);
                if (d > maxD) maxD = d;
            }
            ksStat = maxD;
        }
        const ksGoodnessFit = Math.max(0, Math.min(1, 1 - ksStat * 2));

        this.prevIgMeanMs = igMeanMs;
        this.prevIgLambdaMs = igLambdaMs;

        return {
            nextBeatMs: igMeanMs,
            confidence: this.getConfidence(),
            igMeanMs,
            igLambdaMs,
            ci90LowMs,
            ci90HighMs,
            hazardRateHz,
            ksStat,
            ksGoodnessFit
        };
    }

    public reset() {
        this.hiddenState.fill(0);
        this.cellState.fill(0);
        this.Wout.fill(0);
        this.lastPredictedDeltaSec = 0;
        this.hasPrediction = false;
        this.emaAbsErrorMs = 50;
        this.sampleCount = 0;
        this.emaVarMs2 = 900;
        this.prevIgMeanMs = 0;
        this.prevIgLambdaMs = 0;
        this.ksUniforms = [];
    }
}
