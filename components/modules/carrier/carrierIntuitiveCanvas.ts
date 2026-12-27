import { getChartColors, setChartFont } from '../../../services/chartColors.ts';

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
  /** The person's own Steady signal wave goal is reached right now. */
  atGoal: boolean;
  isDarkMode: boolean;
  isFrozen: boolean;
}): void {
  const { ctx, width, height, clarityPct, atGoal } = args;
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.39;

  ctx.lineWidth = 11;
  ctx.strokeStyle = c.track;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  if (clarityPct !== null && clarityPct > 0) {
    const ringColor = atGoal ? c.goal : clarityPct >= 60 ? c.heart : c.attention;
    ctx.strokeStyle = ringColor;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (clarityPct / 100));
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, 32, 'number', 700);
  ctx.fillText(clarityPct !== null ? `${clarityPct}%` : '--', cx, cy - 8);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'body', 600);
  ctx.fillText(clarityPct !== null ? 'BREATH CLARITY' : 'WAITING', cx, cy + 16);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}
