/**
 * Pure canvas & coaching helpers for VagalAgeModule Intuitive Bento view.
 * Zero React/DOM imports so deterministic tests run cleanly in Node.
 */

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
      detail: `Your nervous system matches a typical ${input.ageStr}-year-old. Morning readings give the cleanest comparison.`,
      tone: 'teal'
    };
  }
  if (input.ageDelta <= 2) {
    return {
      title: 'Right on your calendar age',
      detail: `Your calm reading matches a typical ${input.ageStr}-year-old. Weekly mornings show steady trends best.`,
      tone: 'sky'
    };
  }
  return {
    title: 'Recovery is working harder today',
    detail: `Reads near age ${input.ageStr} today. Sleep, stress, and caffeine shift this quickly; watch your 7-day curve.`,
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
  isDarkMode,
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
  accentColor,
  elapsed
}: VagalAgeHeroDialInput): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.52;
  const radius = Math.max(38, Math.min(width, height) * 0.36);

  const trackStroke = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const subStroke = isDarkMode ? 'rgba(148,163,184,0.28)' : 'rgba(51,65,85,0.20)';
  const textStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const textMuted = isDarkMode ? '#94a3b8' : '#475569';
  const pulse = signalNoisy ? 0 : Math.sin(elapsed * 2.4) * 1.4;

  // Ambient aura inside the ring when signal is live
  if (!isOffline) {
    const aura = ctx.createRadialGradient(cx, cy, radius * 0.15, cx, cy, radius * 1.25);
    const tint = captureActive
      ? isDarkMode
        ? 'rgba(56,189,248,0.16)'
        : 'rgba(2,132,199,0.12)'
      : signalNoisy
        ? 'rgba(245,158,11,0.14)'
        : isDarkMode
          ? 'rgba(45,212,191,0.14)'
          : 'rgba(13,148,136,0.10)';
    aura.addColorStop(0, tint);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer dial track
  ctx.lineCap = 'round';
  ctx.strokeStyle = trackStroke;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI * 0.85, Math.PI * 0.85);
  ctx.stroke();

  // Active sweep arc: capture countdown OR warmup progress OR relative peer arc
  const startAngle = -Math.PI * 0.85;
  const fullSweep = Math.PI * 1.7;
  let fillFrac = 0;
  let arcColor = accentColor;

  if (captureActive) {
    fillFrac = Math.max(0.03, Math.min(1, captureProgress));
    arcColor = isDarkMode ? '#38bdf8' : '#0284c7';
  } else if (isOffline) {
    fillFrac = 0;
    arcColor = '#64748b';
  } else if (signalNoisy) {
    fillFrac = 0.25;
    arcColor = isDarkMode ? '#fbbf24' : '#d97706';
  } else if (hasLatest) {
    // Shift left/right around 0.65: younger delta fills more of the recovery ring
    fillFrac = Math.max(0.18, Math.min(0.96, 0.62 - ageDelta * 0.025));
  } else if (hasLiveSignal) {
    fillFrac = Math.max(0.08, Math.min(0.95, warmupProgress));
    arcColor = isDarkMode ? '#38bdf8' : '#0284c7';
  }

  if (fillFrac > 0) {
    ctx.strokeStyle = arcColor;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + pulse * 0.35, startAngle, startAngle + fullSweep * fillFrac);
    ctx.stroke();
  }

  // Inner reference calendar ring tick at 62% mark (your calendar age anchor)
  const calAngle = startAngle + fullSweep * 0.62;
  ctx.strokeStyle = subStroke;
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
    ctx.fillStyle = textStrong;
    ctx.font = '700 28px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(`${mins}:${secs}`, cx, cy + 4);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('capturing calm', cx, cy + 23);
  } else if (hasLatest) {
    ctx.fillStyle = textStrong;
    ctx.font = '700 32px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(ageStr, cx, cy + 4);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    const sub =
      ageDelta <= -2
        ? `${Math.abs(ageDelta)} yrs younger`
        : ageDelta >= 2
          ? `+${ageDelta} yrs vs ${userAge}`
          : `near your ${userAge} yrs`;
    ctx.fillText(sub, cx, cy + 23);
  } else if (ghostAgeStr && hasLiveSignal && !signalNoisy) {
    ctx.fillStyle = textStrong;
    ctx.font = '700 26px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(`~${ghostAgeStr}`, cx, cy + 4);
    ctx.fillStyle = textMuted;
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('live preview yrs', cx, cy + 23);
  } else {
    ctx.fillStyle = textMuted;
    ctx.font = '700 26px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText('--', cx, cy + 4);
    ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(isOffline ? 'sensor offline' : signalNoisy ? 'adjust strap' : 'warming up', cx, cy + 23);
  }
}
