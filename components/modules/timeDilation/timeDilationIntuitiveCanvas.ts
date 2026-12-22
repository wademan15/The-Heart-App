/**
 * Pure scoring, blind-safe plain-language coaching, and LM-007 2-line ring-dial
 * renderer for the Intuitive Bento view of Time Perception (`time_dilation`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type TimeDilationCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface TimeDilationLiveCoaching {
  text: string;
  tone: TimeDilationCoachingTone;
}

export interface TimeDilationIntuitiveSummaryInput {
  drillMode: 'BLIND_INTERVAL' | 'ANALOG_ABSORPTION';
  isRunning: boolean;
  runPhase: 'IDLE' | 'CUEING' | 'ANALOG_WATCH' | 'ACTIVE';
  targetSec: number;
  latest: {
    targetSec: number;
    objectiveSec: number;
    ratio: number;
    meanCoherence: number;
  } | null;
  avgRatio: number | null;
  modeTrialsCount: number;
  calmCount: number;
  baseCount: number;
  calmMeanRatio: number | null;
  baseMeanRatio: number | null;
  liveCoherence: number | null;
}

export interface TimeDilationIntuitiveSummary {
  clockAccuracyPct: number | null;
  calmContextPct: number;
  tierLabel: string;
  tierTone: TimeDilationCoachingTone;
  lastGuessDisplay: string;
  lastGuessSub: string;
  compareDisplay: string;
  compareSub: string;
}

export interface TimeDilationCoachingInput {
  drillMode: 'BLIND_INTERVAL' | 'ANALOG_ABSORPTION';
  runPhase: 'IDLE' | 'CUEING' | 'ANALOG_WATCH' | 'ACTIVE';
  targetSec: number;
  pacerActive: boolean;
  signalNoisy: boolean;
  latest: {
    targetSec: number;
    objectiveSec: number;
    ratio: number;
    meanCoherence: number;
  } | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeTimeDilationIntuitiveSummary(
  input: TimeDilationIntuitiveSummaryInput
): TimeDilationIntuitiveSummary {
  const relErr = input.latest
    ? Math.abs(input.latest.objectiveSec - input.latest.targetSec) / Math.max(1, input.latest.targetSec)
    : null;
  const latestMatchPct = relErr !== null ? clamp(Math.round(100 - relErr * 150), 0, 100) : null;
  const avgRelErr =
    input.avgRatio !== null && input.avgRatio > 0 ? Math.abs(1 / input.avgRatio - 1) : null;
  const avgMatchPct = avgRelErr !== null ? clamp(Math.round(100 - avgRelErr * 150), 0, 100) : null;

  const clockAccuracyPct =
    latestMatchPct !== null && avgMatchPct !== null
      ? Math.round(0.6 * latestMatchPct + 0.4 * avgMatchPct)
      : latestMatchPct;

  const calmContextPct = input.latest
    ? clamp(Math.round(input.latest.meanCoherence), 0, 100)
    : input.liveCoherence !== null
      ? clamp(Math.round(input.liveCoherence), 0, 100)
      : 0;

  let tierLabel = 'Ready to Check';
  let tierTone: TimeDilationCoachingTone = 'slate';
  if (input.isRunning) {
    tierLabel = 'Sensing Time';
    tierTone = 'amber';
  } else if (input.latest) {
    if (input.latest.ratio >= 1.04) {
      tierLabel = 'Time Stretched';
      tierTone = 'amber';
    } else if (input.latest.ratio <= 0.96) {
      tierLabel = 'Time Flew By';
      tierTone = 'sky';
    } else {
      tierLabel = 'Right on Clock';
      tierTone = 'teal';
    }
  }

  let lastGuessDisplay = 'Ready';
  let lastGuessSub =
    input.drillMode === 'BLIND_INTERVAL'
      ? `For ${input.targetSec}s stillness goal`
      : 'For 10s watch-hand laps';

  if (input.isRunning) {
    lastGuessDisplay = 'Clock hidden';
    lastGuessSub =
      input.runPhase === 'ANALOG_WATCH'
        ? 'Watch the smooth hand for 10 seconds'
        : 'Press Spacebar when it feels complete';
  } else if (input.latest) {
    const feelWord =
      input.latest.ratio >= 1.04
        ? `Stretched ${input.latest.ratio.toFixed(2)}x`
        : input.latest.ratio <= 0.96
          ? `Flew ${input.latest.ratio.toFixed(2)}x`
          : 'Matched Clock';
    lastGuessDisplay = `${input.latest.objectiveSec.toFixed(1)} sec real`;
    lastGuessSub = `For ${input.latest.targetSec}s goal · ${feelWord}`;
  }

  let compareDisplay = 'Needs 2 checks';
  let compareSub = 'Try 1 normal & 1 calm check';
  if (
    input.calmCount > 0 &&
    input.baseCount > 0 &&
    input.calmMeanRatio !== null &&
    input.baseMeanRatio !== null
  ) {
    const pctDiff = Math.round((input.calmMeanRatio - input.baseMeanRatio) * 100);
    compareDisplay =
      pctDiff > 2
        ? `+${pctDiff}% wider`
        : pctDiff < -2
          ? `${pctDiff}% faster`
          : 'About the same';
    compareSub =
      pctDiff > 2
        ? 'Time felt slower during calm runs'
        : pctDiff < -2
          ? 'Time felt quicker during calm runs'
          : `${input.calmCount} calm vs ${input.baseCount} baseline`;
  } else if (input.avgRatio !== null && input.modeTrialsCount > 0) {
    const avgPct = Math.round((input.avgRatio - 1) * 100);
    compareDisplay =
      avgPct > 2
        ? `Avg +${avgPct}% wider`
        : avgPct < -2
          ? `Avg ${avgPct}% faster`
          : 'On the clock';
    compareSub = `${input.modeTrialsCount} check${input.modeTrialsCount === 1 ? '' : 's'} logged`;
  }

  return {
    clockAccuracyPct,
    calmContextPct,
    tierLabel,
    tierTone,
    lastGuessDisplay,
    lastGuessSub,
    compareDisplay,
    compareSub
  };
}

export function buildTimeDilationIntuitiveCoaching(
  input: TimeDilationCoachingInput
): TimeDilationLiveCoaching {
  if (input.runPhase === 'CUEING') {
    return {
      text: 'Listen for the opening chime, keep your eyes closed, and avoid counting.',
      tone: 'sky'
    };
  }
  if (input.runPhase === 'ANALOG_WATCH') {
    return {
      text: 'Follow the smooth sweep hand for 10 seconds, then close your eyes and tap Spacebar each lap.',
      tone: 'sky'
    };
  }
  if (input.runPhase === 'ACTIVE') {
    return {
      text:
        input.drillMode === 'BLIND_INTERVAL'
          ? 'Clock stays hidden. Rest quietly and press Spacebar when the goal feels complete.'
          : 'Clock dimmed. Tap Spacebar gently every time 10 seconds feel complete.',
      tone: 'amber'
    };
  }
  if (input.pacerActive) {
    return {
      text: 'Breathing guide is active. Pause it before a blind check so steady breaths do not cue time.',
      tone: 'amber'
    };
  }
  if (input.signalNoisy) {
    return {
      text: 'Your heart signal feels jumpy right now. Sit still briefly before logging a calm comparison check.',
      tone: 'amber'
    };
  }
  if (input.latest) {
    const t = input.latest;
    const feel =
      t.ratio >= 1.04
        ? `time stretched ${t.ratio.toFixed(2)}x wider`
        : t.ratio <= 0.96
          ? `time felt faster (${t.ratio.toFixed(2)}x)`
          : 'your inner clock matched real time';
    return {
      text: `${t.targetSec}s felt complete in ${t.objectiveSec.toFixed(1)} real seconds -- ${feel} (heart calm ${Math.round(t.meanCoherence)}%).`,
      tone: t.ratio >= 1.04 ? 'amber' : t.ratio <= 0.96 ? 'sky' : 'teal'
    };
  }
  return {
    text:
      input.drillMode === 'BLIND_INTERVAL'
        ? `Pick ${input.targetSec}s, press Start Time Check, close your eyes, and tap Spacebar when it feels done.`
        : 'Press Start Time Check, watch the 10-second sweep, then tap Spacebar every perceived 10 seconds.',
    tone: 'slate'
  };
}

export interface TimeDilationDialDrawOptions {
  pct: number | null;
  tierTone: TimeDilationCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawTimeDilationDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TimeDilationDialDrawOptions
): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(44, Math.min(width, height) * 0.41);
  const trackWidth = Math.max(8, radius * 0.145);

  const trackColor = opts.isDarkMode ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.10)';
  const accentColor =
    opts.tierTone === 'teal'
      ? opts.isDarkMode ? '#2dd4bf' : '#0d9488'
      : opts.tierTone === 'amber'
        ? opts.isDarkMode ? '#fbbf24' : '#d97706'
        : opts.tierTone === 'sky'
          ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
          : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.1) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(251, 191, 36, ${(0.08 + pulse * 0.10).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  if (opts.pct !== null) {
    const frac = clamp(opts.pct / 100, 0, 1);
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + frac * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = trackWidth;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  const innerR = radius - trackWidth * 1.15;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.06)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Strictly 2 centered lines inside ring (LM-007): digits/% or '--' + uppercase label
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.52)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : '--', cx, cy - radius * 0.10, Math.round(innerR * 1.72));

  ctx.fillStyle = opts.pct !== null ? (opts.isDarkMode ? '#94a3b8' : '#475569') : accentColor;
  ctx.font = `600 ${Math.max(9.5, Math.round(radius * 0.12))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(
    opts.pct !== null ? 'CLOCK ACCURACY' : 'INNER CLOCK',
    cx,
    cy + radius * 0.28,
    Math.round(innerR * 1.62)
  );
}
