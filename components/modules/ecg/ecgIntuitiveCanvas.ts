import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';

export interface EcgIntuitiveSummaryInput {
  hasFreshEcg: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  sqiGated: boolean;
  isStale: boolean;
  isFrozen: boolean;
  isRrOnlyStrap: boolean;
  isCameraMode?: boolean;
  qualityLevel: 'GOOD' | 'FAIR' | 'POOR' | 'WARMING_UP' | 'STALE' | 'NO_SIGNAL';
  noiseUv: number;
  liveHr: number | null;
  rrMs: number | null;
  rrIntervalsMs?: ReadonlyArray<number>;
}

export interface EcgIntuitiveSummary {
  signalClarityPct: number | null;
  rhythmSteadinessPct: number | null;
  statusLabel: string;
  paceLabel: string;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function computeIqr(values: ReadonlyArray<number>): { median: number; iqr: number } | null {
  const valid = values.filter(v => Number.isFinite(v) && v >= 280 && v <= 2200).slice(-20);
  if (valid.length < 4) return null;
  const sorted = [...valid].sort((a, b) => a - b);
  const q = (p: number) => {
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  };
  return { median: q(0.5), iqr: Math.max(0, q(0.75) - q(0.25)) };
}

export function computeEcgIntuitiveSummary(input: EcgIntuitiveSummaryInput): EcgIntuitiveSummary {
  const {
    hasFreshEcg,
    isWarmingUp,
    sqiGated,
    isStale,
    isFrozen,
    isRrOnlyStrap,
    isCameraMode = false,
    qualityLevel,
    noiseUv,
    liveHr,
    rrIntervalsMs
  } = input;

  const canScoreClarity =
    hasFreshEcg && !isWarmingUp && !isStale && !isRrOnlyStrap && !isCameraMode && qualityLevel !== 'NO_SIGNAL';

  let signalClarityPct: number | null = null;
  if (canScoreClarity) {
    const levelWeight =
      qualityLevel === 'GOOD' ? 1.0 : qualityLevel === 'FAIR' ? 0.78 : sqiGated || qualityLevel === 'POOR' ? 0.38 : 0.78;
    const noisePenalty = Math.min(55, (Math.max(0, Number.isFinite(noiseUv) ? noiseUv : 0) / 60) * 55);
    signalClarityPct = clamp(Math.round((100 - noisePenalty) * levelWeight), 0, 100);
  }

  let rhythmSteadinessPct: number | null = null;
  const canScoreSteadiness =
    (hasFreshEcg && !isWarmingUp && !isStale && !sqiGated && !isRrOnlyStrap) ||
    (isCameraMode && !sqiGated);
  if (canScoreSteadiness && rrIntervalsMs && rrIntervalsMs.length >= 4) {
    const stats = computeIqr(rrIntervalsMs);
    if (stats) {
      rhythmSteadinessPct = clamp(
        Math.round(100 - Math.min(60, (stats.iqr / Math.max(400, stats.median)) * 220)),
        0,
        100
      );
    }
  }

  const statusLabel = isFrozen
    ? 'Paused'
    : isCameraMode
      ? 'Camera Beats'
      : isRrOnlyStrap
        ? 'Beat-Timing Sensor'
        : !hasFreshEcg || isStale
          ? 'Waiting'
          : isWarmingUp
            ? 'Warming Up'
            : sqiGated || qualityLevel === 'POOR'
              ? 'Adjust Strap'
              : 'Clear Trace';

  const paceLabel =
    liveHr === null || !Number.isFinite(liveHr) || liveHr <= 0
      ? 'Waiting for beats'
      : liveHr < 68
        ? 'Calm resting pace'
        : liveHr < 90
          ? 'Steady active pace'
          : 'Elevated pace';

  return {
    signalClarityPct,
    rhythmSteadinessPct,
    statusLabel,
    paceLabel
  };
}

export function buildEcgIntuitiveCoachingLine(input: {
  isRrOnlyStrap: boolean;
  isCameraMode?: boolean;
  liveHr?: number | null;
  isFrozen: boolean;
  dtMs: number | null;
  caliperRate: number | null;
  isStale: boolean;
  hasFreshEcg: boolean;
  isWarmingUp: boolean;
  peakCount: number;
  sqiGated: boolean;
  qualityLevel: 'GOOD' | 'FAIR' | 'POOR' | 'WARMING_UP' | 'STALE' | 'NO_SIGNAL';
}): IntuitiveLiveCoaching {
  if (input.isFrozen && input.dtMs !== null) {
    return {
      tone: 'sky',
      text: `Your two points are ${Math.round(input.dtMs)} ms apart${input.caliperRate ? `, equal to ${input.caliperRate} beats per minute` : ''}. Drag either marker to fine-tune.`
    };
  }
  if (input.isFrozen) {
    return {
      tone: 'sky',
      text: 'Trace paused. Tap any two points on the wave to measure the time between beats, or drag the bar below to scroll back.'
    };
  }
  if (input.isCameraMode) {
    const hasSpeed = typeof input.liveHr === 'number' && Number.isFinite(input.liveHr) && input.liveHr > 0;
    return {
      tone: 'sky',
      text: hasSpeed
        ? 'Fingertip camera gives your heart speed and steadiness. Only the electrical trace needs a chest strap.'
        : 'Fingertip camera will show your heart speed and steadiness once beats lock in. Only the electrical trace needs a chest strap.'
    };
  }
  if (input.isRrOnlyStrap) {
    return {
      tone: 'amber',
      text: 'Your connected sensor sends beat timing rather than the electrical wave. Switch to Pulse & Rhythm for live pacing.'
    };
  }
  if (!input.hasFreshEcg || input.isStale) {
    return {
      tone: 'slate',
      text: 'Connect a Polar H10 chest strap or start Demo mode to watch your live electrical heartbeat wave.'
    };
  }
  if (input.sqiGated || input.qualityLevel === 'POOR') {
    return {
      tone: 'amber',
      text: 'Signal looks noisy right now — sit still and moisten the chest strap pads until clean spikes return.'
    };
  }
  if (input.isWarmingUp) {
    return {
      tone: 'sky',
      text: `Settling your live heartbeat shape (${Math.min(4, input.peakCount)} of 4 clean beats).`
    };
  }
  return {
    tone: 'teal',
    text: 'Crisp, steady electrical signal — tap Pause & Measure anytime to inspect a single beat up close.'
  };
}
