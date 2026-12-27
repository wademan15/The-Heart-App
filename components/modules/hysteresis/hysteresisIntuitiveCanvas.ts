/**
 * Pure canvas & coaching helpers for HysteresisModule Intuitive Bento view.
 * Zero React/DOM imports so deterministic tests run cleanly in Node.
 */

import { getChartColors, setChartFont } from '../../../services/chartColors.ts';

export type HysteresisPhaseKind = 'CALIBRATING' | 'REST' | 'LOAD' | 'RECOVERY';

export interface HysteresisCoachInput {
  hasSignal: boolean;
  sqiGated: boolean;
  isCalibrating: boolean;
  warmupRemainingSec: number;
  phase: HysteresisPhaseKind;
  elasticity: number | null;
  hrvRecovery: number | null;
  hrr60: number | null;
}

export interface HysteresisCoachOrbInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  hasSignal: boolean;
  sqiGated: boolean;
  isCalibrating: boolean;
  warmupPct: number;
  phase: HysteresisPhaseKind;
  bounceBackPct: number | null;
  hrRiseBpm: number | null;
  accentColor: string;
  elapsed: number;
  atGoal?: boolean;
}

export function computeBounceBackPct(
  elasticity: number | null | undefined,
  hasSignal: boolean,
  isCalibrating: boolean
): number | null {
  if (!hasSignal || isCalibrating || elasticity == null || !Number.isFinite(elasticity)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(elasticity * 100)));
}

export function computeReturnToCalmPct(
  hrvRecovery: number | null | undefined,
  phase: HysteresisPhaseKind,
  hasSignal: boolean,
  isCalibrating: boolean
): number | null {
  if (!hasSignal || isCalibrating) return null;
  if (phase === 'REST' && hrvRecovery == null) return null;
  if (hrvRecovery == null || !Number.isFinite(hrvRecovery)) {
    return phase === 'LOAD' ? 12 : null;
  }
  return Math.max(0, Math.min(100, Math.round(hrvRecovery * 100)));
}

export function buildHysteresisIntuitiveCoachingLine(input: HysteresisCoachInput): {
  text: string;
  tone: 'teal' | 'sky' | 'amber' | 'slate' | 'rose';
} {
  if (!input.hasSignal) {
    return {
      text: 'Connect your heart strap or start Demo mode to watch how smoothly your heart bounces back after effort.',
      tone: 'slate'
    };
  }
  if (input.sqiGated) {
    return {
      text: 'Signal looks noisy right now — adjust your chest strap and stay still briefly while tracking pauses.',
      tone: 'amber'
    };
  }
  if (input.isCalibrating) {
    return {
      text: `Sit comfortably for about ${Math.max(1, Math.round(input.warmupRemainingSec))} more seconds so the loop learns your calm zone.`,
      tone: 'sky'
    };
  }
  if (input.phase === 'LOAD') {
    return {
      text: 'Effort in progress. When you stop or tap Start Cool-down, watch the curve steer back into your calm zone.',
      tone: 'amber'
    };
  }
  if (input.phase === 'REST' && input.elasticity == null) {
    return {
      text: 'Resting steady. Do a short effort like stairs or brisk movement (or tap Start Effort), then pause to measure your bounce-back.',
      tone: 'slate'
    };
  }
  if (input.elasticity != null && input.elasticity >= 0.75) {
    return {
      text: `Clean, fast bounce-back (${Math.round(input.elasticity * 100)}% score). Your heart slowed quickly and calm strength returned tightly.`,
      tone: 'teal'
    };
  }
  if (input.elasticity != null && input.elasticity >= 0.45) {
    return {
      text: 'Settling steadily. Slow extended exhales help your calm signal catch up to your heart rate.',
      tone: 'sky'
    };
  }
  if (input.phase === 'RECOVERY' && input.elasticity == null) {
    return {
      text: 'Cool-down started — stay seated and breathe smoothly as your calm signal refills.',
      tone: 'sky'
    };
  }
  return {
    text: 'Heart is still catching its breath. Sit still and lengthen each exhale; fatigue or warmth naturally widens the loop.',
    tone: 'amber'
  };
}

export function drawHysteresisCoachOrbCanvas({
  ctx,
  width,
  height,
  isDarkMode: _isDarkMode,
  hasSignal,
  sqiGated,
  isCalibrating,
  warmupPct,
  phase,
  bounceBackPct,
  hrRiseBpm,
  accentColor: _accentColor,
  elapsed: _elapsed,
  atGoal = false
}: HysteresisCoachOrbInput): void {
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const cx = width * 0.5;
  const cy = height * 0.51;
  const radius = Math.max(38, Math.min(width, height) * 0.36);

  // Outer dial track
  const startAngle = -Math.PI * 0.85;
  const fullSweep = Math.PI * 1.7;
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.track;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, startAngle + fullSweep);
  ctx.stroke();

  let frac = 0;
  let strokeColor = c.muted;
  if (!hasSignal) {
    frac = 0;
    strokeColor = c.muted;
  } else if (sqiGated) {
    frac = 0.25;
    strokeColor = c.attention;
  } else if (isCalibrating) {
    frac = Math.max(0.06, Math.min(1, warmupPct / 100));
    strokeColor = c.muted;
  } else if (phase === 'LOAD') {
    frac = Math.max(0.2, Math.min(0.95, 0.28 + Math.max(0, hrRiseBpm ?? 0) / 45));
    strokeColor = c.heartSoft;
  } else if (bounceBackPct != null) {
    frac = Math.max(0.12, Math.min(1, bounceBackPct / 100));
    strokeColor = atGoal ? c.goal : bounceBackPct >= 45 ? c.heart : c.heartSoft;
  } else {
    frac = 0.5;
    strokeColor = c.muted;
  }

  if (frac > 0) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + fullSweep * frac);
    ctx.stroke();
  }

  // Center numeric/phase focal readout
  ctx.textAlign = 'center';
  if (!hasSignal) {
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 26, 'number', 700);
    ctx.fillText('--', cx, cy + 4);
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText('waiting for beats', cx, cy + 23);
  } else if (sqiGated) {
    ctx.fillStyle = c.attentionText;
    setChartFont(ctx, 18, 'body', 700);
    ctx.fillText('Adjust strap', cx, cy + 2);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText('tracking paused', cx, cy + 21);
  } else if (isCalibrating) {
    ctx.fillStyle = c.ink;
    setChartFont(ctx, 28, 'number', 700);
    ctx.fillText(`${Math.round(warmupPct)}%`, cx, cy + 4);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText('learning calm zone', cx, cy + 23);
  } else if (phase === 'LOAD') {
    ctx.fillStyle = c.ink;
    setChartFont(ctx, 26, hrRiseBpm != null ? 'number' : 'body', 700);
    ctx.fillText(hrRiseBpm != null ? `+${Math.round(hrRiseBpm)} bpm` : 'Effort', cx, cy + 4);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText('effort rising', cx, cy + 23);
  } else if (bounceBackPct != null) {
    ctx.fillStyle = c.ink;
    setChartFont(ctx, 32, 'number', 700);
    ctx.fillText(`${bounceBackPct}%`, cx, cy + 4);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText(phase === 'RECOVERY' ? 'bouncing back' : 'bounce-back', cx, cy + 23);
  } else {
    ctx.fillStyle = c.ink;
    setChartFont(ctx, 22, 'body', 700);
    ctx.fillText('At Rest', cx, cy + 3);
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillText('ready for effort', cx, cy + 22);
  }
  ctx.textAlign = 'left';
}
