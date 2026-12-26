const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface CarrierIntuitiveSummary {
  clarityPct: number | null;
  tierLabel: 'Locked Clear' | 'Steady Signal' | 'Warming Up' | 'Adjust Strap' | 'Beat-Timing Sensor' | 'Standby';
  tierTone: 'teal' | 'sky' | 'amber';
  statusLine: string;
}

export interface CarrierIntuitiveInput {
  opState: string;
  envelopeReady: boolean;
  edrReady: boolean;
  isStale: boolean;
  isSqiGated: boolean;
  integrity: number;
  edrBpm: number;
  cleanBeatCount: number;
  minEnvelopeBeats: number;
  minEdrBeats: number;
  spanSec: number;
  minEdrSpanSec: number;
  deltaMv: number | null;
}

export function computeCarrierIntuitiveSummary(input: CarrierIntuitiveInput): CarrierIntuitiveSummary {
  if (input.opState === 'DISCONNECTED') {
    return {
      clarityPct: null,
      tierLabel: 'Standby',
      tierTone: 'sky',
      statusLine: 'Connect a Polar H10 chest strap (or start Demo Mode) to watch your breathing shape each heartbeat.'
    };
  }

  if (input.opState === 'NO_ECG') {
    return {
      clarityPct: null,
      tierLabel: 'Beat-Timing Sensor',
      tierTone: 'amber',
      statusLine: 'This sensor sends beat timing only — connect a Polar H10 chest strap to read the breath envelope.'
    };
  }

  if (input.opState === 'STALE' || input.isStale) {
    return {
      clarityPct: null,
      tierLabel: 'Adjust Strap',
      tierTone: 'amber',
      statusLine: 'Heartbeat signal paused for several seconds — check chest strap contact.'
    };
  }

  if (input.opState === 'SQI_GATED' || input.isSqiGated) {
    return {
      clarityPct: null,
      tierLabel: 'Adjust Strap',
      tierTone: 'amber',
      statusLine: 'Too much movement or contact wobble right now — relax your shoulders and hold still.'
    };
  }

  if (input.opState === 'WARMUP_ENVELOPE' || !input.envelopeReady) {
    return {
      clarityPct: null,
      tierLabel: 'Warming Up',
      tierTone: 'sky',
      statusLine: `Settling the first ${input.minEnvelopeBeats} clean heartbeats (${input.cleanBeatCount}/${input.minEnvelopeBeats}).`
    };
  }

  const clarityPct = clamp(Math.round(input.integrity), 0, 100);

  if (input.opState === 'WARMUP_EDR') {
    return {
      clarityPct,
      tierLabel: 'Steady Signal',
      tierTone: 'sky',
      statusLine: `Heartbeat strength is live. Keep breathing gently (${input.cleanBeatCount}/${input.minEdrBeats} beats) so your breath wave appears.`
    };
  }

  if (input.deltaMv !== null && Math.abs(input.deltaMv) > 0.15) {
    return {
      clarityPct,
      tierLabel: 'Adjust Strap',
      tierTone: 'amber',
      statusLine: `Heartbeat strength shifted ${input.deltaMv > 0 ? 'up' : 'down'} from your normal range — check posture or strap position.`
    };
  }

  if (input.opState === 'LOCKED' || clarityPct >= 82) {
    return {
      clarityPct,
      tierLabel: 'Locked Clear',
      tierTone: 'teal',
      statusLine: input.edrReady
        ? `Clean steady contact. Your breathing rides smoothly at about ${input.edrBpm.toFixed(1)} breaths/min.`
        : 'Clean, steady strap contact. Breathe slowly and smoothly to bring out the swell.'
    };
  }

  return {
    clarityPct,
    tierLabel: clarityPct >= 60 ? 'Steady Signal' : 'Adjust Strap',
    tierTone: clarityPct >= 60 ? 'sky' : 'amber',
    statusLine: 'Signal is slightly bouncy — moisten strap pads and relax your shoulders.'
  };
}

export function buildCarrierIntuitiveCoachingLine(input: CarrierIntuitiveInput): string {
  return computeCarrierIntuitiveSummary(input).statusLine;
}

export function formatCarrierDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${String(r).padStart(2, '0')}s` : `${r}s`;
}

/**
 * 60 fps Breath-in-Beat Clarity dial with pulsing outer halo when breathing locks smoothly.
 */
export function drawCarrierClarityDialCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  elapsed: number;
  clarityPct: number | null;
  isLocked: boolean;
  isDarkMode: boolean;
  isFrozen: boolean;
}): void {
  const { ctx, width, height, elapsed, clarityPct, isLocked, isDarkMode, isFrozen } = args;
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.39;
  const track = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const violet = isDarkMode ? '#a78bfa' : '#7c3aed';
  const amber = isDarkMode ? '#fbbf24' : '#b45309';
  const ink = isDarkMode ? '#f1f5f9' : '#0f172a';
  const muted = isDarkMode ? '#94a3b8' : '#475569';

  const t = isFrozen ? 0 : elapsed;
  const pulse = 0.5 + 0.5 * Math.sin(t * 1.15);

  // Subtle pulsing outer halo when breath and beat envelope lock cleanly
  if (isLocked && clarityPct !== null) {
    const haloR = radius + 8 + pulse * 10;
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.7, cx, cy, haloR + 6);
    grad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.16)' : 'rgba(13,148,136,0.10)');
    grad.addColorStop(1, 'rgba(45,212,191,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, haloR + 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = isDarkMode ? `rgba(167,139,250,${0.25 + pulse * 0.25})` : `rgba(124,58,237,${0.18 + pulse * 0.16})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 9 + pulse * 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.lineWidth = 11;
  ctx.strokeStyle = track;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  if (clarityPct !== null && clarityPct > 0) {
    const ringColor = isLocked || clarityPct >= 82 ? teal : clarityPct >= 60 ? sky : amber;
    ctx.strokeStyle = ringColor;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (clarityPct / 100));
    ctx.stroke();

    if (isLocked) {
      ctx.strokeStyle = violet;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (0.35 + pulse * 0.65));
      ctx.stroke();
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(clarityPct !== null ? `${clarityPct}%` : '--', cx, cy - 8);

  ctx.fillStyle = muted;
  ctx.font = '600 9.5px Inter, system-ui, sans-serif';
  ctx.fillText(clarityPct !== null ? 'BREATH CLARITY' : 'WAITING', cx, cy + 16);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}
