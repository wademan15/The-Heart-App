/**
 * Pure canvas & coaching helpers for HysteresisModule Intuitive Bento view.
 * Zero React/DOM imports so deterministic tests run cleanly in Node.
 */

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
  isDarkMode,
  hasSignal,
  sqiGated,
  isCalibrating,
  warmupPct,
  phase,
  bounceBackPct,
  hrRiseBpm,
  accentColor,
  elapsed
}: HysteresisCoachOrbInput): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.51;
  const radius = Math.max(38, Math.min(width, height) * 0.36);

  const trackStroke = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const textStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const textMuted = isDarkMode ? '#94a3b8' : '#475569';
  const pulse = sqiGated || !hasSignal ? 0 : Math.sin(elapsed * 2.5) * 1.4;

  // Ambient aura
  if (hasSignal) {
    const aura = ctx.createRadialGradient(cx, cy, radius * 0.12, cx, cy, radius * 1.25);
    const tint = sqiGated
      ? 'rgba(245,158,11,0.14)'
      : phase === 'LOAD'
        ? isDarkMode
          ? 'rgba(251,191,36,0.16)'
          : 'rgba(217,119,6,0.12)'
        : phase === 'RECOVERY' || (bounceBackPct != null && bounceBackPct >= 75)
          ? isDarkMode
            ? 'rgba(45,212,191,0.16)'
            : 'rgba(13,148,136,0.11)'
          : isDarkMode
            ? 'rgba(56,189,248,0.13)'
            : 'rgba(2,132,199,0.09)';
    aura.addColorStop(0, tint);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer dial track
  const startAngle = -Math.PI * 0.85;
  const fullSweep = Math.PI * 1.7;
  ctx.lineCap = 'round';
  ctx.strokeStyle = trackStroke;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, startAngle + fullSweep);
  ctx.stroke();

  let frac = 0;
  let strokeColor = accentColor;
  if (!hasSignal) {
    frac = 0;
    strokeColor = '#64748b';
  } else if (sqiGated) {
    frac = 0.25;
    strokeColor = isDarkMode ? '#fbbf24' : '#d97706';
  } else if (isCalibrating) {
    frac = Math.max(0.06, Math.min(1, warmupPct / 100));
    strokeColor = isDarkMode ? '#38bdf8' : '#0284c7';
  } else if (phase === 'LOAD') {
    frac = Math.max(0.2, Math.min(0.95, 0.28 + Math.max(0, hrRiseBpm ?? 0) / 45));
    strokeColor = isDarkMode ? '#fbbf24' : '#d97706';
  } else if (bounceBackPct != null) {
    frac = Math.max(0.12, Math.min(1, bounceBackPct / 100));
    strokeColor = accentColor;
  } else {
    frac = 0.5;
    strokeColor = isDarkMode ? '#38bdf8' : '#0284c7';
  }

  if (frac > 0) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + pulse * 0.35, startAngle, startAngle + fullSweep * frac);
    ctx.stroke();
  }

  // Center numeric/phase focal readout
  ctx.textAlign = 'center';
  if (!hasSignal) {
    ctx.fillStyle = textMuted;
    ctx.font = '700 26px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('--', cx, cy + 4);
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('waiting for beats', cx, cy + 23);
  } else if (sqiGated) {
    ctx.fillStyle = strokeColor;
    ctx.font = '700 18px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('Adjust strap', cx, cy + 2);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('tracking paused', cx, cy + 21);
  } else if (isCalibrating) {
    ctx.fillStyle = textStrong;
    ctx.font = '700 28px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(`${Math.round(warmupPct)}%`, cx, cy + 4);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('learning calm zone', cx, cy + 23);
  } else if (phase === 'LOAD') {
    ctx.fillStyle = textStrong;
    ctx.font = '700 26px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(hrRiseBpm != null ? `+${Math.round(hrRiseBpm)} bpm` : 'Effort', cx, cy + 4);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('effort rising', cx, cy + 23);
  } else if (bounceBackPct != null) {
    ctx.fillStyle = textStrong;
    ctx.font = '700 32px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(`${bounceBackPct}%`, cx, cy + 4);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(phase === 'RECOVERY' ? 'bouncing back' : 'bounce-back', cx, cy + 23);
  } else {
    ctx.fillStyle = textStrong;
    ctx.font = '700 22px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('At Rest', cx, cy + 3);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('ready for effort', cx, cy + 22);
  }
}
