// A lightweight, zero-centered LSTM + online adaptive predictor for RR interval forecasting.
// Operates in seconds (deltaRR in seconds) and tracks genuine prediction accuracy for confidence.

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

    public reset() {
        this.hiddenState.fill(0);
        this.cellState.fill(0);
        this.Wout.fill(0);
        this.lastPredictedDeltaSec = 0;
        this.hasPrediction = false;
        this.emaAbsErrorMs = 50;
        this.sampleCount = 0;
    }
}
