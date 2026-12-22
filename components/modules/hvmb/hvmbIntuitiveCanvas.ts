/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of 3D Twisting Heart (`hvmb_heart`).
 *
 * Strictly zero DOM/React/Three dependencies so unit tests run directly under Node.
 */

export type HvmbIntuitiveStageMode = '3d' | 'timeline';

export type HvmbCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface HvmbLiveCoaching {
  text: string;
  tone: HvmbCoachingTone;
}

export interface HvmbIntuitiveSummaryInput {
  hasActiveSignal: boolean;
  isWarmedUp: boolean;
  sqiGated: boolean;
  animateBeat: boolean;
  coherentLocked: boolean;
  scalarCancellationIndex: number;
  coherenceScore: number;
  apicalTwistDeg: number;
  basalCoilRatio: number;
  hasMeasuredScg: boolean;
  currentStreakSec: number;
  longestHardwareStreakSec: number;
  isRealHardware: boolean;
  beatsCollected: number;
  beatsRequired: number;
}

export interface HvmbIntuitiveSummary {
  ready: boolean;
  spiralFlowPct: number | null;
  twistStrengthPct: number;
  balanceFitPct: number;
  tierLabel: string;
  tierTone: HvmbCoachingTone;
  twistDisplay: string;
  twistSub: string;
  streakDisplay: string;
  streakSub: string;
}

export interface HvmbCoachingInput {
  hasActiveSignal: boolean;
  isWarmedUp: boolean;
  sqiGated: boolean;
  sqiReason: 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT' | 'EXCESSIVE_MOTION';
  beatsCollected: number;
  beatsRequired: number;
  beatsRemaining: number;
  explodeRatio: number;
  segmentFocus: 'ALL' | 'BASAL' | 'APICAL' | 'SEPTUM';
  animateBeat: boolean;
  mobiusState: 'CALIBRATING' | 'PHASE_CONJUGATE' | 'COILED_FLOW' | 'TURBULENT_VORTEX';
  apicalTwistDeg: number;
  scalarCancellationIndex: number;
  activeStageLabel: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};

export function computeHvmbIntuitiveSummary(
  input: HvmbIntuitiveSummaryInput
): HvmbIntuitiveSummary {
  const ready = input.hasActiveSignal && input.isWarmedUp && !input.sqiGated;

  const harmonyPct = ready
    ? clamp(Math.round(0.65 * input.scalarCancellationIndex + 0.35 * input.coherenceScore), 0, 100)
    : 0;

  const twistDeg =
    ready && Number.isFinite(input.apicalTwistDeg) ? Math.max(0, input.apicalTwistDeg) : 0;

  const twistStrengthPct = ready
    ? clamp(Math.round((Math.min(twistDeg, 18.5) / 18.5) * 100), 0, 100)
    : 0;

  const coilErr =
    ready && Number.isFinite(input.basalCoilRatio) && input.basalCoilRatio > 0
      ? Math.abs(input.basalCoilRatio - 1.0)
      : 1;

  const balanceFitPct = ready
    ? clamp(Math.round(100 - Math.min(1, coilErr / 0.55) * 100), 0, 100)
    : 0;

  const spiralFlowPct = ready
    ? clamp(Math.round(0.50 * harmonyPct + 0.25 * twistStrengthPct + 0.25 * balanceFitPct), 0, 100)
    : null;

  let tierLabel = 'Ready to Explore';
  let tierTone: HvmbCoachingTone = 'slate';
  if (!input.animateBeat && !ready) {
    tierLabel = 'Inspect Mode';
    tierTone = 'sky';
  } else if (!input.hasActiveSignal) {
    tierLabel = 'Ready to Explore';
    tierTone = 'slate';
  } else if (input.sqiGated) {
    tierLabel = 'Settling Motion';
    tierTone = 'amber';
  } else if (!input.isWarmedUp) {
    tierLabel = 'Warming Up';
    tierTone = 'sky';
  } else if (input.coherentLocked || (spiralFlowPct !== null && spiralFlowPct >= 75)) {
    tierLabel = 'Smooth Spiral';
    tierTone = 'teal';
  } else if (spiralFlowPct !== null && spiralFlowPct >= 50) {
    tierLabel = 'Steady Wringing';
    tierTone = 'sky';
  } else {
    tierLabel = 'Settling Rhythm';
    tierTone = 'amber';
  }

  const twistDisplay =
    ready && twistDeg > 0
      ? `${twistDeg.toFixed(1)} deg`
      : !input.animateBeat
        ? `${(Number.isFinite(input.apicalTwistDeg) && input.apicalTwistDeg > 0 ? input.apicalTwistDeg : 14.5).toFixed(1)} deg`
        : '--';

  const twistSub =
    ready && input.hasMeasuredScg
      ? 'Counter-clockwise squeeze · Chest-motion synced'
      : ready
        ? 'Heartbeat-paced twist model'
        : !input.animateBeat
          ? 'Paused model preview · Drag or tap stages'
          : input.hasActiveSignal
            ? 'Gathering steady heartbeats'
            : 'Tap any stage or Pause to inspect';

  const streakDisplay =
    input.currentStreakSec > 0 ? fmtDuration(input.currentStreakSec) : ready ? 'Steady' : 'Ready';

  const streakSub =
    input.longestHardwareStreakSec > 0 && input.isRealHardware
      ? `Best streak ${fmtDuration(input.longestHardwareStreakSec)} · Steady squeeze & refill`
      : ready
        ? 'Smooth squeeze & elastic refill'
        : !input.hasActiveSignal
          ? 'Connect strap or start demo for live pulse'
          : `${input.beatsCollected} of ${input.beatsRequired} steady beats`;

  return {
    ready,
    spiralFlowPct,
    twistStrengthPct,
    balanceFitPct,
    tierLabel,
    tierTone,
    twistDisplay,
    twistSub,
    streakDisplay,
    streakSub
  };
}

export function buildHvmbIntuitiveCoaching(input: HvmbCoachingInput): HvmbLiveCoaching {
  if (!input.animateBeat) {
    return {
      text: `Inspecting ${input.activeStageLabel}: drag the 3D heart or pick another stage pill below, then tap Resume Live Beat anytime.`,
      tone: 'sky'
    };
  }
  if (!input.hasActiveSignal) {
    return {
      text: 'Drag the 3D heart to explore from any angle, or tap Pause & Inspect Beat to step through each squeeze and refill stage.',
      tone: 'neutral'
    };
  }
  if (input.sqiGated) {
    return {
      text:
        input.sqiReason === 'EXCESSIVE_MOTION'
          ? 'Chest movement detected -- soften your shoulders and sit still briefly so the spiral squeeze timing settles cleanly.'
          : 'Signal noise detected -- adjust your chest strap slightly and stay still while the rhythm clears.',
      tone: 'amber'
    };
  }
  if (!input.isWarmedUp) {
    return {
      text: `Gathering ${input.beatsRemaining} more steady beat${input.beatsRemaining === 1 ? '' : 's'} (${input.beatsCollected} of ${input.beatsRequired}) to sync the spiral squeeze.`,
      tone: 'sky'
    };
  }
  if (input.explodeRatio > 0.65) {
    return {
      text: 'Unrolled view: the whole heart muscle opens into one continuous strap from lung vessel around to the main body vessel.',
      tone: 'sky'
    };
  }
  if (input.segmentFocus === 'SEPTUM') {
    return {
      text: 'Center cross view: watch how the inner downward spiral and outer upward spiral cross like an X between both chambers.',
      tone: 'sky'
    };
  }
  if (input.mobiusState === 'PHASE_CONJUGATE') {
    return {
      text: `Smooth spiral flow (${Math.round(input.scalarCancellationIndex)}%) -- slow out-breaths help your heart wring and refill in one unhurried wave.`,
      tone: 'teal'
    };
  }
  if (input.mobiusState === 'TURBULENT_VORTEX') {
    return {
      text: 'Rhythm feels slightly choppy right now -- try the 6/min Breath guide to settle the squeeze and refill into one smooth wave.',
      tone: 'amber'
    };
  }
  return {
    text: `Steady wringing flow (~${(input.apicalTwistDeg > 0 ? input.apicalTwistDeg : 14.5).toFixed(1)} deg estimated twist). Try From Below to watch the counter-clockwise spiral.`,
    tone: 'teal'
  };
}

export interface HvmbDialDrawOptions {
  pct: number | null;
  tierTone: HvmbCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawHvmbSpiralDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: HvmbDialDrawOptions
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
      : opts.tierTone === 'sky'
        ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
        : opts.tierTone === 'amber'
          ? opts.isDarkMode ? '#fbbf24' : '#d97706'
          : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 2.1) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 4, 0, Math.PI * 2);
    ctx.strokeStyle =
      opts.tierTone === 'teal'
        ? `rgba(45, 212, 191, ${(0.08 + pulse * 0.10).toFixed(3)})`
        : opts.tierTone === 'sky'
          ? `rgba(56, 189, 248, ${(0.08 + pulse * 0.09).toFixed(3)})`
          : `rgba(251, 191, 36, ${(0.08 + pulse * 0.08).toFixed(3)})`;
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

  // Strictly 2 centered lines inside ring: numeric/% or '--' (no descenders) + uppercase label (LM-007)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.52)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : '--', cx, cy - radius * 0.10, Math.round(innerR * 1.72));

  ctx.fillStyle = opts.pct !== null ? (opts.isDarkMode ? '#94a3b8' : '#475569') : accentColor;
  ctx.font = `600 ${Math.max(9.5, Math.round(radius * 0.12))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(
    opts.pct !== null ? 'SPIRAL FLOW' : 'TWISTING HEART',
    cx,
    cy + radius * 0.28,
    Math.round(innerR * 1.62)
  );
}
