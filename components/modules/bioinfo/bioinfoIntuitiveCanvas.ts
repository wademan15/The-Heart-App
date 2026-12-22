/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of Four Heart Views (`bioinfo_carrier`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type BioinfoIntuitiveStageMode = 'tracks' | 'sequence';

export type BioinfoCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface BioinfoLiveCoaching {
  text: string;
  tone: BioinfoCoachingTone;
}

export interface BioinfoIntuitiveSummaryInput {
  compositeQuality: number | null;
  warmingUp: boolean;
  warmupPct: number;
  sqiNoisy: boolean;
  liveCount: number;
  sensorLiveCount: number;
  couplingStability: number | null;
  pttMeanMs: number | null;
  bpm: number;
  isSimulator: boolean;
  hasBaseline: boolean;
  deltaPttMs: number | null;
  weakestLabel: string | null;
  weakestState: string | null;
}

export interface BioinfoIntuitiveSummary {
  ready: boolean;
  clarityPct: number | null;
  sensorClarityPct: number;
  timingLockPct: number;
  tierLabel: string;
  tierTone: BioinfoCoachingTone;
  activeTracksDisplay: string;
  activeTracksSub: string;
  transitDisplay: string;
  transitSub: string;
}

export interface BioinfoCoachingInput {
  compositeQuality: number | null;
  warmingUp: boolean;
  beatsCount: number;
  beatsNeeded: number;
  sqiNoisy: boolean;
  liveCount: number;
  isSimulator: boolean;
  weakestLabel: string | null;
  weakestState: string | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeBioinfoIntuitiveSummary(
  input: BioinfoIntuitiveSummaryInput
): BioinfoIntuitiveSummary {
  const ready =
    !input.sqiNoisy &&
    !input.warmingUp &&
    input.compositeQuality !== null &&
    input.sensorLiveCount > 0;

  const clarityPct =
    ready && input.compositeQuality !== null
      ? clamp(Math.round(input.compositeQuality), 0, 100)
      : null;

  const sensorClarityPct =
    ready && input.compositeQuality !== null
      ? clamp(Math.round(input.compositeQuality), 0, 100)
      : 0;

  const timingLockPct =
    ready && input.couplingStability !== null
      ? clamp(Math.round(input.couplingStability), 0, 100)
      : 0;

  let tierLabel = 'Listening';
  let tierTone: BioinfoCoachingTone = 'slate';
  if (input.sqiNoisy) {
    tierLabel = 'Settling Motion';
    tierTone = 'amber';
  } else if (input.liveCount === 0) {
    tierLabel = 'Listening';
    tierTone = 'slate';
  } else if (input.warmingUp || input.compositeQuality === null) {
    tierLabel = 'Warming Up';
    tierTone = 'sky';
  } else if (clarityPct !== null && clarityPct >= 80 && timingLockPct >= 75) {
    tierLabel = 'Views Locked';
    tierTone = 'teal';
  } else if (clarityPct !== null && clarityPct >= 60) {
    tierLabel = 'Tracks Clear';
    tierTone = 'sky';
  } else {
    tierLabel = 'Settling';
    tierTone = 'amber';
  }

  const activeTracksDisplay = `${clamp(input.liveCount, 0, 4)} / 4`;
  const activeTracksSub =
    input.liveCount === 0
      ? 'Connect strap, demo mode, or camera pulse'
      : input.isSimulator
        ? `${input.sensorLiveCount} demo sensor tracks + twist view`
        : input.weakestLabel && input.weakestState
          ? `Lightest track: ${input.weakestLabel} (${input.weakestState})`
          : `${input.sensorLiveCount} live sensor tracks aligned`;

  const transitDisplay =
    !input.sqiNoisy && input.pttMeanMs !== null && input.pttMeanMs > 0
      ? `${Math.round(input.pttMeanMs)} ms`
      : '--';

  const transitSub = input.sqiNoisy
    ? 'Paused briefly while motion clears'
    : input.pttMeanMs !== null && input.pttMeanMs > 0
      ? input.hasBaseline && input.deltaPttMs !== null
        ? `${input.deltaPttMs >= 0 ? '+' : ''}${Math.round(input.deltaPttMs)} ms vs saved rest`
        : 'Chest valve to fingertip pulse travel'
      : input.bpm > 0
        ? `Live rate ${Math.round(input.bpm)} bpm (add finger pulse for timing)`
        : 'Needs chest tap and fingertip pulse together';

  return {
    ready,
    clarityPct,
    sensorClarityPct,
    timingLockPct,
    tierLabel,
    tierTone,
    activeTracksDisplay,
    activeTracksSub,
    transitDisplay,
    transitSub
  };
}

export function buildBioinfoIntuitiveCoaching(
  input: BioinfoCoachingInput
): BioinfoLiveCoaching {
  if (input.sqiNoisy) {
    return {
      text: 'Pause and sit softly still while the traces settle -- noisy beats are set aside so your timing stays clear.',
      tone: 'amber'
    };
  }
  if (input.liveCount === 0) {
    return {
      text: 'Connect your chest strap, start demo mode, or turn on the camera pulse to stack all four views of one heartbeat.',
      tone: 'neutral'
    };
  }
  if (input.warmingUp || input.compositeQuality === null) {
    return {
      text: `Gathering clean heartbeats (${input.beatsCount} of ${input.beatsNeeded}) so each track lines up smoothly.`,
      tone: 'sky'
    };
  }
  const srcNote = input.isSimulator ? ' (demo preview)' : '';
  const weakNote =
    input.weakestLabel && input.weakestState
      ? ` Lightest track: ${input.weakestLabel} (${input.weakestState}).`
      : '';
  if (input.compositeQuality >= 75) {
    return {
      text: `${input.liveCount} of 4 tracks clear${srcNote} at ${Math.round(input.compositeQuality)}% clarity.${weakNote} Keep breathing slowly and smoothly.`,
      tone: 'teal'
    };
  }
  return {
    text: `${input.liveCount} of 4 tracks active${srcNote} at ${Math.round(input.compositeQuality)}% clarity.${weakNote} Stay still to sharpen timing lock.`,
    tone: 'sky'
  };
}

export interface BioinfoDialDrawOptions {
  pct: number | null;
  tierTone: BioinfoCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

const dialAccentForTone = (tone: BioinfoCoachingTone, isDarkMode: boolean): string => {
  switch (tone) {
    case 'teal':
      return isDarkMode ? '#2dd4bf' : '#0d9488';
    case 'sky':
      return isDarkMode ? '#38bdf8' : '#0284c7';
    case 'amber':
      return isDarkMode ? '#fbbf24' : '#d97706';
    case 'rose':
      return isDarkMode ? '#fb7185' : '#e11d48';
    default:
      return isDarkMode ? '#64748b' : '#94a3b8';
  }
};

export function drawBioinfoAlignmentDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: BioinfoDialDrawOptions
): void {
  const { pct, tierTone, active, isDarkMode, phaseSec } = opts;
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);
  const radius = Math.max(46, minDim * 0.42);
  const ringW = Math.max(8, Math.round(radius * 0.145));
  const innerR = radius - ringW * 0.65;

  // Solid circular backing guarantees crisp contrast in Day and Night mode.
  ctx.beginPath();
  ctx.arc(cx, cy, innerR + 1, 0, Math.PI * 2);
  ctx.fillStyle = isDarkMode ? 'rgba(15, 23, 42, 0.85)' : '#ffffff';
  ctx.fill();

  // Outer track ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(51, 65, 85, 0.55)' : 'rgba(203, 213, 225, 0.85)';
  ctx.lineWidth = ringW;
  ctx.stroke();

  // Subtle inner guide ring
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(20, radius - ringW * 1.15), 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(148, 163, 184, 0.18)' : 'rgba(100, 116, 139, 0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const accent = dialAccentForTone(tierTone, isDarkMode);
  const hasValue = active && pct !== null && Number.isFinite(pct);

  if (hasValue) {
    const frac = clamp(pct / 100, 0, 1);
    const startAngle = -Math.PI * 0.5;
    const endAngle = startAngle + Math.PI * 2 * frac;
    const pulse = 0.88 + 0.12 * Math.sin(phaseSec * 2.1);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.strokeStyle = accent;
    ctx.lineWidth = ringW;
    ctx.lineCap = 'round';
    ctx.globalAlpha = pulse;
    ctx.stroke();
    ctx.restore();
  }

  // Strictly 2 centered text lines (LM-007): digits/% or '--' above, short uppercase label below.
  const valueText = hasValue ? `${Math.round(clamp(pct, 0, 100))}%` : '--';
  const labelText = hasValue ? 'VIEW ALIGNMENT' : 'FOUR VIEWS';
  const digitFontPx = Math.round(radius * 0.52);
  const labelFontPx = Math.max(9.5, Math.round(radius * 0.12));

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = `700 ${digitFontPx}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = isDarkMode ? '#f8fafc' : '#0f172a';
  ctx.fillText(valueText, cx, cy - radius * 0.10, Math.round(innerR * 1.72));

  ctx.font = `600 ${labelFontPx}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.fillText(labelText, cx, cy + radius * 0.28, Math.round(innerR * 1.62));
}
