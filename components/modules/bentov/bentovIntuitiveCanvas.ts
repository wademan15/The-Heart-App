/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of Chest Pulse Echo (`bentov_wave`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type BentovIntuitiveStageMode = 'wave' | 'spectrum' | 'vortex3d';

export type BentovCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface BentovLiveCoaching {
  text: string;
  tone: BentovCoachingTone;
}

export interface BentovIntuitiveSummaryInput {
  hasActiveSignal: boolean;
  isWarmedUp: boolean;
  warmupLeftSec: number;
  sqiGated: boolean;
  isLocked: boolean;
  peakFreqHz: number;
  spectralPurity: number;
  dynamicRmsG: number;
  restPointsPerSec: number;
  gainRatio: number | null;
  currentStreakSec: number;
  longestLockStreakSec: number;
  isSimulating: boolean;
}

export interface BentovIntuitiveSummary {
  ready: boolean;
  echoClarityPct: number | null;
  sweetSpotFitPct: number;
  stillnessPct: number;
  tierLabel: string;
  tierTone: BentovCoachingTone;
  rhythmDisplay: string;
  rhythmSub: string;
  boostDisplay: string;
  boostSub: string;
}

export interface BentovCoachingInput {
  hasActiveSignal: boolean;
  isSignalStale: boolean;
  isWarmedUp: boolean;
  warmupLeftSec: number;
  sqiGated: boolean;
  sqiReason: 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT' | 'EXCESSIVE_MOTION';
  isLocked: boolean;
  peakFreqHz: number;
  spectralPurity: number;
  stage: 'IDLE' | 'BASELINE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN' | 'COMPLETE';
  pauseDurationCap: 10 | 15 | 20;
  isConnected: boolean;
  isSimulating: boolean;
  isAccActive: boolean;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function computeBentovIntuitiveSummary(
  input: BentovIntuitiveSummaryInput
): BentovIntuitiveSummary {
  const ready = input.hasActiveSignal && input.isWarmedUp && !input.sqiGated;

  const distFromBandHz =
    input.peakFreqHz >= 6.8 && input.peakFreqHz <= 7.5
      ? 0
      : input.peakFreqHz < 6.8
        ? 6.8 - input.peakFreqHz
        : input.peakFreqHz - 7.5;

  const sweetSpotFitPct = ready
    ? clamp(Math.round(100 - (distFromBandHz / 1.85) * 100), 0, 100)
    : 0;

  const purityPct = ready ? clamp(Math.round(input.spectralPurity), 0, 100) : 0;

  const stillnessPct = !input.hasActiveSignal
    ? 0
    : input.sqiGated
      ? 18
      : clamp(Math.round(100 - (Math.max(0, input.dynamicRmsG) / 0.45) * 85), 25, 100);

  const echoClarityPct = ready
    ? clamp(Math.round(0.65 * purityPct + 0.35 * sweetSpotFitPct), 0, 100)
    : null;

  let tierLabel = 'Listening';
  let tierTone: BentovCoachingTone = 'slate';
  if (input.hasActiveSignal && !input.isWarmedUp) {
    tierLabel = 'Settling In';
    tierTone = 'sky';
  } else if (input.hasActiveSignal && input.sqiGated) {
    tierLabel = 'Too Much Motion';
    tierTone = 'amber';
  } else if (ready && (input.isLocked || (echoClarityPct !== null && echoClarityPct >= 72))) {
    tierLabel = 'Ringing Clearly';
    tierTone = 'teal';
  } else if (ready && echoClarityPct !== null && echoClarityPct >= 44) {
    tierLabel = 'Echo Building';
    tierTone = 'amber';
  } else if (ready) {
    tierLabel = 'Settling In';
    tierTone = 'sky';
  }

  const rhythmDisplay = ready && input.peakFreqHz > 0 ? `${input.peakFreqHz.toFixed(2)} Hz` : '--';
  const inSweetSpot = input.peakFreqHz >= 6.8 && input.peakFreqHz <= 7.5;
  const rhythmSub = !input.hasActiveSignal
    ? 'Waiting for chest motion'
    : !input.isWarmedUp
      ? `Warming up (${input.warmupLeftSec.toFixed(1)}s left)`
      : input.sqiGated
        ? 'Sit softly still to resume'
        : inSweetSpot
          ? `Inside 6.8 to 7.5 Hz sweet spot · ${input.restPointsPerSec.toFixed(1)} turns/s`
          : `Settling near 7 Hz · ${input.restPointsPerSec.toFixed(1)} turns/s`;

  const boostDisplay =
    input.gainRatio !== null && input.gainRatio > 0
      ? `${input.gainRatio.toFixed(2)}x boost`
      : input.currentStreakSec > 0
        ? fmtDuration(input.currentStreakSec)
        : 'Ready';

  const bestStreakText =
    input.longestLockStreakSec > 0 ? `Best streak ${fmtDuration(input.longestLockStreakSec)}` : 'Soft effortless pauses';

  const boostSub =
    input.gainRatio !== null && input.gainRatio > 0
      ? `Clear echo streak ${fmtDuration(input.currentStreakSec)}`
      : input.isSimulating
        ? 'Guided pause practice ready'
        : bestStreakText;

  return {
    ready,
    echoClarityPct,
    sweetSpotFitPct,
    stillnessPct,
    tierLabel,
    tierTone,
    rhythmDisplay,
    rhythmSub,
    boostDisplay,
    boostSub
  };
}

export function buildBentovIntuitiveCoaching(input: BentovCoachingInput): BentovLiveCoaching {
  if (input.isConnected && !input.isSimulating && !input.isAccActive && !input.hasActiveSignal) {
    return {
      text: 'This view listens for tiny chest vibrations from a Polar H10 chest strap or demo mode.',
      tone: 'amber'
    };
  }
  if (!input.hasActiveSignal) {
    return {
      text: input.isSignalStale
        ? 'Chest motion paused. Check your strap contact or turn on demo mode to continue.'
        : 'Connect your Polar H10 chest strap or start demo mode to watch your gentle chest pulse echo.',
      tone: 'neutral'
    };
  }
  if (input.sqiGated) {
    return {
      text:
        input.sqiReason === 'EXCESSIVE_MOTION'
          ? 'Chest movement detected. Soften your shoulders and sit still so the wave settles cleanly.'
          : 'Signal noise detected. Stay still briefly and check strap contact while echo reading settles.',
      tone: 'amber'
    };
  }
  if (input.stage === 'EXHALE_PAUSE') {
    return {
      text: `Keep the pause soft and effortless (up to ${input.pauseDurationCap}s). Press Spacebar anytime you want air.`,
      tone: 'amber'
    };
  }
  if (input.stage === 'BASELINE') {
    return {
      text: 'Step 1 of 3: breathe naturally and rest your shoulders while your starting wave settles.',
      tone: 'sky'
    };
  }
  if (input.stage === 'MEDITATIVE_SUSTAIN') {
    return {
      text: 'Step 3 of 3: continue with quiet, shallow breathing to keep your chest pulse echo smooth.',
      tone: 'teal'
    };
  }
  if (!input.isWarmedUp) {
    return {
      text: `Listening to your chest motion (${input.warmupLeftSec.toFixed(1)}s left before the echo graph settles).`,
      tone: 'sky'
    };
  }
  if (input.isLocked) {
    return {
      text: `Your chest pulse echo is ringing smoothly at ${input.peakFreqHz.toFixed(2)} Hz (${Math.round(input.spectralPurity)}% clarity). Keep pauses soft and effortless.`,
      tone: 'teal'
    };
  }
  return {
    text: 'Sit softly still and allow a gentle pause after your out-breath so your natural ~7 Hz echo can rise.',
    tone: 'slate'
  };
}

export interface BentovDialDrawOptions {
  pct: number | null;
  tierTone: BentovCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawBentovClarityDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: BentovDialDrawOptions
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

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 2.1) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 4, 0, Math.PI * 2);
    ctx.strokeStyle =
      opts.tierTone === 'teal'
        ? `rgba(45, 212, 191, ${(0.08 + pulse * 0.10).toFixed(3)})`
        : opts.tierTone === 'amber'
          ? `rgba(251, 191, 36, ${(0.08 + pulse * 0.09).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.08 + pulse * 0.09).toFixed(3)})`;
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
    opts.pct !== null ? 'ECHO CLARITY' : '7 HZ ECHO',
    cx,
    cy + radius * 0.28,
    Math.round(innerR * 1.62)
  );
}
