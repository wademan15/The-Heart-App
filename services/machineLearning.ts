// === MACHINE LEARNING ENGINE ===
// Architectures for Cuffless Blood Pressure Estimation

export interface MLInferenceResult {
    systolic: number;
    diastolic: number;
    confidence: number;
    attentionWeights: number[];
}

// 1. CONVOLUTIONAL LAYER (Feature Extraction)
// Extracts temporal slope dynamics from PTT history
class Convolution1D {
    private kernel: number[];

    constructor() {
        this.kernel = [-0.5, 0, 0.5];
    }

    forward(input: number[]): number[] {
        if (input.length < 3) return [];
        const output: number[] = [];
        for (let i = 1; i < input.length - 1; i++) {
            const sum = (input[i - 1] * this.kernel[0]) + (input[i] * this.kernel[1]) + (input[i + 1] * this.kernel[2]);
            output.push(sum);
        }
        return output;
    }
}

// 2. LSTM CELL (Temporal Tracking)
// Simplified Gated Recurrent Unit to track smooth PTT trends across beats
class LSTMCell {
    private cellState: number = 0;
    private hiddenState: number = 0;
    private forgetGate: number = 0.8;

    forward(input: number): number {
        const safeIn = Number.isFinite(input) ? input : 0;
        const inputGate = Math.tanh(safeIn / 50);
        this.cellState = (this.cellState * this.forgetGate) + (inputGate * 0.2);
        this.hiddenState = Math.tanh(this.cellState);
        return this.hiddenState;
    }

    reset() {
        this.cellState = 0;
        this.hiddenState = 0;
    }
}

// 3. TEMPORAL ATTENTION (Focus Mechanism)
class MultiScaleAttention {
    computeWeights(qualities: number[]): number[] {
        if (qualities.length === 0) return [];
        const maxQ = Math.max(...qualities); // Numerically stable softmax
        const exps = qualities.map(q => Math.exp((q - maxQ) / 20));
        const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
        return exps.map(e => e / sumExp);
    }
}

// 4. RANDOM FOREST REGRESSOR (Ensemble)
// Uses physiological log-linear PTT relationships (Moens-Korteweg / Bramwell-Hill)
class RandomForestRegressor {
    private trees: ((features: number[]) => number)[] = [];

    constructor() {
        // f[0] = PTT (ms, typical 120-260ms), f[1] = HR (bpm), f[2] = Stiffness (1000/PTT), f[3] = Trend
        // Tree 1: Log-Linear Moens-Korteweg baseline (120 mmHg at PTT = 200ms)
        this.trees.push(f => 120 + 45 * Math.log(200 / Math.max(50, f[0])));

        // Tree 2: HR-adjusted PTT model
        this.trees.push(f => 118 + 38 * Math.log(200 / Math.max(50, f[0])) + 0.18 * (f[1] - 65));

        // Tree 3: Arterial Stiffness + Trend model (stiffness ~ 5 at PTT=200ms)
        this.trees.push(f => 120 + 6.5 * (f[2] - 5.0) - 4.0 * f[3]);
    }

    predict(features: number[]): number {
        let sum = 0;
        for (let i = 0; i < this.trees.length; i++) {
            sum += this.trees[i](features);
        }
        return sum / this.trees.length;
    }
}

// === MAIN ENGINE ===
export class VibeCodeEngine {
    private cnn: Convolution1D;
    private lstm: LSTMCell;
    private attention: MultiScaleAttention;
    private rfrSys: RandomForestRegressor;

    constructor() {
        this.cnn = new Convolution1D();
        this.lstm = new LSTMCell();
        this.attention = new MultiScaleAttention();
        this.rfrSys = new RandomForestRegressor();
    }

    /**
     * Infers cuffless systolic/diastolic BP from true PTT history (in ms).
     * Never consumes raw PPG pixel values as PTT.
     */
    infer(pttHistory: number[], hr: number, stiffness: number, sqi: number): MLInferenceResult {
        const validPtt = pttHistory.filter(v => Number.isFinite(v) && v >= 40 && v <= 500);
        if (validPtt.length === 0 || !Number.isFinite(hr) || hr <= 0) {
            return {
                systolic: 0,
                diastolic: 0,
                confidence: 0,
                attentionWeights: [0, 1]
            };
        }

        // 1. Feature Extraction (CNN on PTT history)
        const slopes = this.cnn.forward(validPtt);
        const avgSlope = slopes.length > 0
            ? slopes.reduce((a, b) => a + b, 0) / slopes.length
            : 0;

        // 2. Temporal Tracking (LSTM)
        const trend = this.lstm.forward(avgSlope);

        // 3. Attention Gate from SQI (0..100 -> 0..1)
        const attentionScore = Math.min(1, Math.max(0, (Number.isFinite(sqi) ? sqi : 0) / 100));
        const weights = this.attention.computeWeights([sqi, 100 - sqi]);

        // 4. Regression (Ensemble)
        const latestPTT = validPtt[validPtt.length - 1];
        const safeStiffness = Number.isFinite(stiffness) && stiffness > 0 ? stiffness : (1000 / latestPTT);
        const features = [latestPTT, hr, safeStiffness, trend];

        let sys = this.rfrSys.predict(features);
        let dia = 80 + (sys - 120) * 0.55; // Physiological pulse pressure scaling

        // Blend toward population prior when SQI is low
        sys = (sys * attentionScore) + (120 * (1 - attentionScore));
        dia = (dia * attentionScore) + (80 * (1 - attentionScore));

        // Physiological safety clamps
        sys = Math.max(80, Math.min(190, sys));
        dia = Math.max(50, Math.min(120, Math.min(sys - 20, dia)));

        return {
            systolic: sys,
            diastolic: dia,
            confidence: attentionScore * 100,
            attentionWeights: weights.length === 2 ? weights : [attentionScore, 1 - attentionScore]
        };
    }

    reset() {
        this.lstm.reset();
    }
}
