/**
 * Clean-room physiological constants & lightweight O(N) rhythm smoothness
 * coordinates used to prevent heart-rate fragmentation (Costa 2017 HRF) and
 * sub-millisecond flatlines from aliasing into high resonant / vagal scores.
 *
 * Never mutates raw time-domain HRV (RMSSD, SDNN, SD1/SD2); intended solely
 * for interpreted coherence, age/tier classification, syntropy, and recovery.
 */

/** Task Force (1996) physical LF/HF boundary: 0.15 Hz * 60 = 9.0 breaths/min. */
export const TASK_FORCE_LF_HF_BOUNDARY_BPM = 9.0;

/**
 * With about three beats to a breath, as in a slow athletic heart, the rhythm has to turn at almost
 * every beat, so turning often is breathing and not fragmentation.
 */
export function turnsAreBreaths(heartBpm: number, breathBpm: number): boolean {
  return breathBpm > 0 && heartBpm / breathBpm < 4.2;
}

/** Intentional ceiling for guided slow-resonance pacing sessions (breaths/min). */
export const MAX_GUIDED_RESONANCE_CADENCE_BPM = 8.5;

export interface RhythmSmoothnessCoordinate {
  sdnnMs: number;
  rmssdMs: number;
  pip: number;
  pas: number;
  lag1Autocorr: number;
  diffLag1Autocorr: number;
  isFragmented: boolean;
  beatsPerBreath: number;
  amplitudeFactor: number;
  smoothnessFactor: number;
  combinedFactor: number;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  if (!(edge1 > edge0)) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Evaluates amplitude floor and Nyquist-safe Costa (2017) alternation (PAS / PIP)
 * on a trailing NN series (max 256 beats, O(N) single pass, zero heap churn).
 */
export function evaluateRhythmSmoothness(
  rrMs: ArrayLike<number>,
  respRateBpm?: number
): RhythmSmoothnessCoordinate {
  const rawN = rrMs?.length ?? 0;
  const start = Math.max(0, rawN - 256);
  const valid: number[] = [];
  for (let i = start; i < rawN; i++) {
    const v = rrMs[i];
    if (Number.isFinite(v) && v >= 240 && v <= 2400) valid.push(v);
  }
  const n = valid.length;
  if (n < 6) {
    return {
      sdnnMs: 0,
      rmssdMs: 0,
      pip: 0,
      pas: 0,
      lag1Autocorr: 0,
      diffLag1Autocorr: 0,
      isFragmented: false,
      beatsPerBreath: 4,
      amplitudeFactor: 0,
      smoothnessFactor: 1,
      combinedFactor: 0
    };
  }

  let mean = 0;
  for (let i = 0; i < n; i++) mean += valid[i];
  mean /= n;

  let varSum = 0;
  let acNum = 0;
  let diffSqSum = 0;
  let zeroDiffs = 0;
  let posSq = 0;
  let posN = 0;
  let negSq = 0;
  let negN = 0;
  let maxAbsDiff = 0;
  const diffs = new Float64Array(n - 1);
  const signs = new Int8Array(n - 1);

  for (let i = 0; i < n; i++) {
    const dev = valid[i] - mean;
    varSum += dev * dev;
    if (i < n - 1) {
      acNum += dev * (valid[i + 1] - mean);
      const d = valid[i + 1] - valid[i];
      diffs[i] = d;
      diffSqSum += d * d;
      const ad = Math.abs(d);
      if (ad > maxAbsDiff) maxAbsDiff = ad;
      // 0.5 ms deadband prevents sub-millisecond floating-point rounding dust from counting as reversals
      if (ad <= 0.5) {
        signs[i] = 0;
        zeroDiffs++;
      } else if (d > 0) {
        signs[i] = 1;
        posSq += d * d;
        posN++;
      } else {
        signs[i] = -1;
        negSq += d * d;
        negN++;
      }
    }
  }

  const sdnnMs = Math.sqrt(varSum / n);
  const rmssdMs = Math.sqrt(diffSqSum / Math.max(1, n - 1));
  const lag1Autocorr = varSum > 1e-6 ? clamp(acNum / varSum, -0.99, 0.99) : 0;

  let diffMean = 0;
  for (let i = 0; i < diffs.length; i++) diffMean += diffs[i];
  diffMean /= Math.max(1, diffs.length);
  let diffVar = 0;
  let diffAcNum = 0;
  for (let i = 0; i < diffs.length; i++) {
    const dv = diffs[i] - diffMean;
    diffVar += dv * dv;
    if (i + 1 < diffs.length) {
      diffAcNum += dv * (diffs[i + 1] - diffMean);
    }
  }
  const diffLag1Autocorr = diffVar > 1e-6 ? clamp(diffAcNum / diffVar, -0.99, 0.99) : 0;

  // Ramp/cliff asymmetry (e.g. trigeminy, quadrigeminy, period-3/4 sawtooth)
  const posRms = posN > 0 ? Math.sqrt(posSq / posN) : 0;
  const negRms = negN > 0 ? Math.sqrt(negSq / negN) : 0;
  const dirRmsRatio =
    posRms > 1 && negRms > 1 ? Math.max(posRms, negRms) / Math.min(posRms, negRms) : 1;
  const zeroFraction = diffs.length > 0 ? zeroDiffs / diffs.length : 0;
  const maxStepRatio = rmssdMs > 1e-6 ? maxAbsDiff / rmssdMs : 0;

  let inflectionCount = 0;
  let prevNonZero = 0;
  let totalNonZero = 0;
  for (let i = 0; i < signs.length; i++) {
    const s = signs[i];
    if (s === 0) continue;
    totalNonZero++;
    if (prevNonZero !== 0 && s !== prevNonZero) inflectionCount++;
    prevNonZero = s;
  }
  const pip = totalNonZero > 1 ? (inflectionCount / (totalNonZero - 1)) * 100 : 0;

  // Strict unmerged length-1 runs for Costa PAS (alternating segments of length >= 4)
  let altCount = 0;
  let idx = 0;
  while (idx < signs.length) {
    const s0 = signs[idx];
    if (s0 === 0) {
      idx++;
      continue;
    }
    let j = idx + 1;
    while (j < signs.length && signs[j] === s0) j++;
    const runLen = j - idx;
    if (runLen === 1) {
      let endIdx = j;
      let prevSign = s0;
      let streak = 1;
      while (endIdx < signs.length) {
        const nextS = signs[endIdx];
        if (nextS === 0 || nextS === prevSign) break;
        // Ensure run length of nextS is also 1
        if (endIdx + 1 < signs.length && signs[endIdx + 1] === nextS) break;
        prevSign = nextS;
        streak++;
        endIdx++;
      }
      if (streak >= 4) altCount += streak;
      idx = endIdx;
    } else {
      idx = j;
    }
  }
  const pas = signs.length > 0 ? clamp((altCount / signs.length) * 100, 0, 100) : 0;

  const meanHrBpm = mean > 0 ? 60000 / mean : 60;
  const effRespBpm =
    respRateBpm !== undefined && Number.isFinite(respRateBpm) && respRateBpm > 2
      ? respRateBpm
      : 12;
  const beatsPerBreath = meanHrBpm / Math.max(3.5, effRespBpm);

  // Physiological variability floor: 0 for literal flatlines / <1.5 ms noise, 1.0 by >= 4.5 ms
  const ampSpread = Math.max(sdnnMs, rmssdMs);
  const amplitudeFactor = ampSpread <= 1.5 ? 0 : smoothstep(1.5, 4.5, ampSpread);

  // Nyquist-safe fragmentation & impostor separation gate:
  // Bradycardic athletes breathing ~15-16.5/min (~2.5-3.3 beats/breath) legitimately have
  // symmetric sinusoid transitions (dirRmsRatio <= 1.55, low plateaus) -> keep smoothnessFactor = 1.
  // Every rule below looks at the whole series. The size of the single sharpest corner is not a rule:
  // in 60 to 256 ordinary beats it is always about three times the typical one.
  const isBradyNyquist =
    meanHrBpm < 53 &&
    beatsPerBreath < 4.5 &&
    dirRmsRatio <= 1.55 &&
    zeroFraction < 0.25 &&
    !(diffLag1Autocorr < -0.35 && pas > 22 && pip > 62);

  let fragSeverity = 0;
  if (!isBradyNyquist) {
    if (pas > 28) {
      fragSeverity = Math.max(fragSeverity, (pas - 28) / 48);
    }
    if (lag1Autocorr < -0.35 && pas > 18) {
      fragSeverity = Math.max(fragSeverity, ((-lag1Autocorr - 0.35) / 0.5) * clamp(pas / 36, 0, 1));
    }
    if (beatsPerBreath >= 4.0 && pip > 68 && pas > 16) {
      fragSeverity = Math.max(fragSeverity, ((pip - 68) / 26) * clamp((pas - 16) / 22, 0, 1));
    }
    // Uncorrelated Gaussian white noise / drift + white noise (rho_Delta(1) ~ -0.50, PIP ~ 67%, PAS ~ 20-35%)
    if (diffLag1Autocorr < -0.32 && pip >= 56 && pas >= 16 && lag1Autocorr < 0.72) {
      const acTerm = clamp((-diffLag1Autocorr - 0.25) / 0.25, 0, 1);
      const turnTerm = clamp((pip - 52) / 14, 0, 1) * clamp((pas - 14) / 12, 0, 1);
      fragSeverity = Math.max(fragSeverity, 0.72 + 0.28 * acTerm * turnTerm);
    }
    // Asymmetric ramp/cliff waveforms (trigeminy, quadrigeminy, period-3/4+ sawtooth)
    // A strong breath does this too: hearts speed up faster than they slow down, up to 4 times in real guided
    // breathing, but then the rhythm turns twice a breath and not every beat or two.
    const rampLimit = pip >= 48 ? 1.55 : 4.5;
    if (dirRmsRatio > rampLimit + 0.1) {
      fragSeverity = Math.max(fragSeverity, clamp((dirRmsRatio - rampLimit) / 0.5, 0, 1));
    }
    // Plateau + step waveforms (square wave, sporadic ectopic jumps on flat baselines)
    if (zeroFraction > 0.30 || (zeroFraction >= 0.20 && maxStepRatio > 1.68)) {
      const zTerm = zeroFraction > 0.30 ? clamp((zeroFraction - 0.25) / 0.35, 0, 1) : 0;
      const sTerm =
        zeroFraction >= 0.20 && maxStepRatio > 1.68
          ? clamp((maxStepRatio - 1.6) / 0.65, 0, 1)
          : 0;
      fragSeverity = Math.max(fragSeverity, zTerm, sTerm);
    }
  }

  const smoothnessFactor = clamp(1 - fragSeverity * 0.96, 0.04, 1);
  const isFragmented = fragSeverity >= 0.55;
  return {
    sdnnMs,
    rmssdMs,
    pip,
    pas,
    lag1Autocorr,
    diffLag1Autocorr,
    isFragmented,
    beatsPerBreath,
    amplitudeFactor,
    smoothnessFactor,
    combinedFactor: amplitudeFactor * smoothnessFactor
  };
}
