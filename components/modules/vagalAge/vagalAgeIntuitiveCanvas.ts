/**
 * Pure canvas & coaching helpers for VagalAgeModule Intuitive Bento view.
 * Zero React/DOM imports so deterministic tests run cleanly in Node.
 */

import { getChartColors, setChartFont } from '../../../services/chartColors.ts';
import { aboutAge, personOfAge } from './ageText.ts';

export interface VagalAgeCoachInput {
  isOffline: boolean;
  signalNoisy: boolean;
  captureActive: boolean;
  captureRemainingSec: number;
  hasLatest: boolean;
  ageStr: string;
  ageDelta: number;
  readinessCode: 'NO_SIGNAL' | 'NOISY' | 'WARMING_UP' | 'SETTLING' | 'PACED' | 'READY';
  warmupRemainingSec: number;
}

export interface VagalAgeHeroDialInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  isOffline: boolean;
  signalNoisy: boolean;
  hasLiveSignal: boolean;
  captureActive: boolean;
  captureProgress: number;
  captureRemainingSec: number;
  ageStr: string;
  userAge: number;
  ageDelta: number;
  hasLatest: boolean;
  ghostAgeStr: string | null;
  warmupProgress: number;
  accentColor: string;
  elapsed: number;
}

export function buildVagalAgeIntuitiveCoachingLine(input: VagalAgeCoachInput): {
  title: string;
  detail: string;
  tone: 'teal' | 'sky' | 'amber' | 'rose' | 'slate';
} {
  if (input.isOffline) {
    return {
      title: 'Sensor offline',
      detail: 'Connect your heart strap or enable Demo mode to measure your nervous-system age.',
      tone: 'slate'
    };
  }
  if (input.signalNoisy) {
    return {
      title: 'Steady your heart strap',
      detail: 'Noise detected. Adjust your strap and sit still briefly before taking a reading.',
      tone: 'amber'
    };
  }
  if (input.captureActive) {
    return {
      title: 'Taking your calm reading',
      detail: `Sit still and breathe naturally for ${Math.max(0, Math.round(input.captureRemainingSec))}s left.`,
      tone: 'sky'
    };
  }
  if (!input.hasLatest) {
    if (input.readinessCode === 'WARMING_UP') {
      return {
        title: 'Warming up',
        detail: `Gathering steady heartbeats (${Math.max(1, Math.round(input.warmupRemainingSec))}s left) before you press Start.`,
        tone: 'sky'
      };
    }
    return {
      title: 'Ready for a calm reading',
      detail: 'Sit or lie still for 30 seconds, then press Start to take a calm 3-minute reading.',
      tone: 'teal'
    };
  }
  if (input.ageDelta <= -2) {
    return {
      title: `Reads ${Math.abs(input.ageDelta)} yrs younger`,
      detail: `Your nervous system matches a typical ${personOfAge(input.ageStr)}. Morning readings give the cleanest comparison.`,
      tone: 'teal'
    };
  }
  if (input.ageDelta <= 2) {
    return {
      title: 'Right on your calendar age',
      detail: `Your calm reading matches a typical ${personOfAge(input.ageStr)}. Weekly mornings show steady trends best.`,
      tone: 'sky'
    };
  }
  return {
    title: 'Recovery is working harder today',
    detail: `Reads like a typical ${personOfAge(input.ageStr)} today. Sleep, stress, and caffeine shift this quickly; watch your 7-day curve.`,
    tone: 'amber'
  };
}

export function computePeerComparisonPct(
  hasLatest: boolean,
  settledPct: number,
  isOffline: boolean
): number {
  if (isOffline || !hasLatest || !Number.isFinite(settledPct)) return 0;
  return Math.max(0, Math.min(100, Math.round(settledPct)));
}

export function drawVagalAgeHeroDialCanvas({
  ctx,
  width,
  height,
  isDarkMode: _isDarkMode,
  isOffline,
  signalNoisy,
  hasLiveSignal,
  captureActive,
  captureProgress,
  captureRemainingSec,
  ageStr,
  userAge,
  ageDelta,
  hasLatest,
  ghostAgeStr,
  warmupProgress,
  accentColor: _accentColor,
  elapsed: _elapsed
}: VagalAgeHeroDialInput): void {
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const cx = width * 0.5;
  const cy = height * 0.52;
  const radius = Math.max(38, Math.min(width, height) * 0.36);

  // Outer dial track
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.track;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI * 0.85, Math.PI * 0.85);
  ctx.stroke();

  // Active sweep arc: capture countdown OR warmup progress OR relative peer arc
  const startAngle = -Math.PI * 0.85;
  const fullSweep = Math.PI * 1.7;
  let fillFrac = 0;
  let arcColor = c.muted;

  if (captureActive) {
    fillFrac = Math.max(0.03, Math.min(1, captureProgress));
    arcColor = c.breath;
  } else if (isOffline) {
    fillFrac = 0;
    arcColor = c.muted;
  } else if (signalNoisy) {
    fillFrac = 0.25;
    arcColor = c.attention;
  } else if (hasLatest) {
    // Shift left/right around 0.62: younger delta fills more of the recovery ring
    fillFrac = Math.max(0.18, Math.min(0.96, 0.62 - ageDelta * 0.025));
    arcColor = ageDelta <= 2 ? c.heart : ageDelta <= 8 ? c.heartSoft : c.attention;
  } else if (hasLiveSignal) {
    fillFrac = Math.max(0.08, Math.min(0.95, warmupProgress));
    arcColor = c.muted;
  }

  if (fillFrac > 0) {
    ctx.strokeStyle = arcColor;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + fullSweep * fillFrac);
    ctx.stroke();
  }

  // Inner reference calendar ring tick at 62% mark (your calendar age anchor)
  const calAngle = startAngle + fullSweep * 0.62;
  ctx.strokeStyle = c.neutral;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(calAngle) * (radius - 9), cy + Math.sin(calAngle) * (radius - 9));
  ctx.lineTo(cx + Math.cos(calAngle) * (radius + 9), cy + Math.sin(calAngle) * (radius + 9));
  ctx.stroke();

  // Center readout
  ctx.textAlign = 'center';
  if (captureActive) {
    const mins = Math.floor(Math.max(0, captureRemainingSec) / 60);
    const secs = String(Math.max(0, Math.ceil(captureRemainingSec)) % 60).padStart(2, '0');
    ctx.fillStyle = c.ink;
    setChartFont(ctx, 28, 'number', 700);
    ctx.fillText(`${mins}:${secs}`, cx, cy + 4);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText('capturing calm', cx, cy + 23);
  } else if (hasLatest) {
    ctx.fillStyle = c.ink;
    setChartFont(ctx, ageStr.length > 3 ? 19 : 32, 'number', 700);
    ctx.fillText(ageStr, cx, cy + 4);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    const sub =
      ageDelta <= -2
        ? `${Math.abs(ageDelta)} yrs younger`
        : ageDelta >= 2
          ? `+${ageDelta} yrs vs ${userAge}`
          : `near your ${userAge} yrs`;
    ctx.fillText(sub, cx, cy + 23);
  } else if (ghostAgeStr && hasLiveSignal && !signalNoisy) {
    ctx.fillStyle = c.ink;
    setChartFont(ctx, ghostAgeStr.length > 3 ? 19 : 26, 'number', 700);
    ctx.fillText(aboutAge(ghostAgeStr, ''), cx, cy + 4);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText('live preview yrs', cx, cy + 23);
  } else {
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 26, 'number', 700);
    ctx.fillText('--', cx, cy + 4);
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText(isOffline ? 'sensor offline' : signalNoisy ? 'adjust strap' : 'warming up', cx, cy + 23);
  }
  ctx.textAlign = 'left';
}
