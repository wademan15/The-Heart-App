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

/** Intentional ceiling for guided slow-resonance pacing sessions (breaths/min). */
export const MAX_GUIDED_RESONANCE_CADENCE_BPM = 8.5;

export interface RhythmSmoothnessCoordinate {
  sdnnMs: number;
  rmssdMs: number;
  pip: number;
  pas: number;
  lag1Autocorr: number;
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
  const signs = new Int8Array(n - 1);

  for (let i = 0; i < n; i++) {
    const dev = valid[i] - mean;
    varSum += dev * dev;
    if (i < n - 1) {
      acNum += dev * (valid[i + 1] - mean);
      const d = valid[i + 1] - valid[i];
      diffSqSum += d * d;
      // 0.5 ms deadband prevents sub-millisecond floating-point rounding dust from counting as reversals
      signs[i] = Math.abs(d) <= 0.5 ? 0 : d > 0 ? 1 : -1;
    }
  }

  const sdnnMs = Math.sqrt(varSum / n);
  const rmssdMs = Math.sqrt(diffSqSum / Math.max(1, n - 1));
  const lag1Autocorr = varSum > 1e-6 ? clamp(acNum / varSum, -0.99, 0.99) : 0;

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

  // Nyquist-safe fragmentation gate:
  // Bradycardic athletes breathing ~16.5/min (~3 beats/breath) legitimately have PIP ~62-68%
  // with low sustained PAS (<15%) and positive lag-1 autocorrelation -> keep smoothnessFactor = 1.
  let fragSeverity = 0;
  if (pas > 28) {
    fragSeverity = Math.max(fragSeverity, (pas - 28) / 55);
  }
  if (lag1Autocorr < -0.35 && pas > 18) {
    fragSeverity = Math.max(fragSeverity, ((-lag1Autocorr - 0.35) / 0.5) * clamp(pas / 40, 0, 1));
  }
  if (beatsPerBreath >= 4.0 && pip > 68 && pas > 16) {
    fragSeverity = Math.max(fragSeverity, ((pip - 68) / 28) * clamp((pas - 16) / 24, 0, 1));
  }

  const smoothnessFactor = clamp(1 - fragSeverity * 0.82, 0.18, 1);
  return {
    sdnnMs,
    rmssdMs,
    pip,
    pas,
    lag1Autocorr,
    beatsPerBreath,
    amplitudeFactor,
    smoothnessFactor,
    combinedFactor: amplitudeFactor * smoothnessFactor
  };
}
