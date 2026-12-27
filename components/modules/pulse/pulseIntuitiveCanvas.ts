import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import { beatGlow } from '../../../services/beatGlow.ts';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';

export interface PulseIntuitiveSummaryInput {
  bpm: number;
  rsa: number;
  cleanPct: number;
  isWarmupReady: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  isDerivedRr: boolean;
  isFrozen: boolean;
}

export interface PulseIntuitiveSummary {
  breathSwingPct: number | null;
  statusLabel: string;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function computePulseIntuitiveSummary(input: PulseIntuitiveSummaryInput): PulseIntuitiveSummary {
  const { bpm, rsa, isWarmupReady, isSignalFresh, signalNoisy, isDerivedRr, isFrozen } = input;
  const breathSwingPct =
    isSignalFresh && isWarmupReady && !signalNoisy && !isDerivedRr && Number.isFinite(rsa) && rsa >= 0
      ? clamp(Math.round((rsa / 15) * 100), 0, 100)
      : null;

  let statusLabel = 'Waiting';
  if (isFrozen) statusLabel = 'Paused';
  else if (!isSignalFresh && bpm <= 0) statusLabel = 'Waiting';
  else if (signalNoisy) statusLabel = 'Adjust Strap';
  else if (isDerivedRr) statusLabel = 'Beat Rate Only';
  else if (!isWarmupReady || breathSwingPct === null) statusLabel = 'Warming Up';
  else if (breathSwingPct >= 65) statusLabel = 'Deep Swing';
  else if (breathSwingPct >= 30) statusLabel = 'Steady Wave';
  else statusLabel = 'Gentle Wave';

  return { breathSwingPct, statusLabel };
}

export function buildPulseIntuitiveCoachingLine(input: {
  bpm: number;
  rsa: number;
  cleanCount: number;
  isWarmupReady: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  isDerivedRr: boolean;
  isFrozen: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  if (input.isFrozen) {
    return {
      tone: 'sky',
      text: 'Pulse wave paused. Point at or touch the curve to inspect individual beats, or tap Resume.'
    };
  }
  if (input.signalNoisy) {
    return {
      tone: 'amber',
      text: 'Signal looks jumpy right now — settle still and adjust your strap until clean beats return.'
    };
  }
  if (!input.isSignalFresh && input.bpm <= 0) {
    return {
      tone: 'slate',
      text: 'Connect your heart strap or start Demo mode to watch your heartbeat wave live.'
    };
  }
  if (input.isDerivedRr) {
    return {
      tone: 'sky',
      text: 'Showing live heart speed — connect a chest strap with beat-to-beat timing for full breath-wave swing.'
    };
  }
  if (!input.isWarmupReady) {
    return {
      tone: 'sky',
      text: `Collecting your first few clean heartbeats (${Math.min(6, input.cleanCount)} of 6).`
    };
  }
  const hr = Math.round(input.bpm);
  if (input.rsa >= 6) {
    return {
      tone: 'teal',
      text: `About ${hr} beats/min, rising and falling smoothly with your breath${input.pacerRunning ? ' in step with the guide' : ''}.`
    };
  }
  return {
    tone: 'teal',
    text: `About ${hr} beats/min. Soft, slower out-breaths usually widen your smooth pulse wave.`
  };
}

export function drawPulseSwingDialCanvas(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  bpm: number;
  breathSwingPct: number | null;
  deltaText: string | null;
  isDarkMode: boolean;
  isFrozen: boolean;
}): void {
  const { ctx, width, height, bpm, breathSwingPct, deltaText, isFrozen } = params;
  ctx.clearRect(0, 0, width, height);
  if (width < 20 || height < 20) return;

  const c = getChartColors();
  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.38;
  const startAngle = Math.PI * 0.78;
  const sweepFull = Math.PI * 1.44;
  const pct01 = breathSwingPct !== null ? Math.max(0, Math.min(1, breathSwingPct / 100)) : 0;

  const trackColor = c.track;
  const accentColor =
    breathSwingPct === null
      ? c.muted
      : breathSwingPct >= 65
        ? c.goal
        : breathSwingPct >= 30
          ? c.heart
          : c.heartSoft;
  const accentText =
    breathSwingPct === null
      ? c.muted
      : breathSwingPct >= 65
        ? c.goalText
        : breathSwingPct >= 30
          ? c.heartText
          : c.heartSoftText;

  const baseLineW = Math.max(8, radius * 0.15);
  const pulse = isFrozen ? 0 : beatGlow();

  // Track arc
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, startAngle + sweepFull);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = baseLineW;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Active breath swing arc (real beat glow widens and brightens the arc itself)
  if (pct01 > 0.01) {
    const endAngle = startAngle + sweepFull * pct01;
    if (pulse > 0.01) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.strokeStyle = fade(accentColor, 0.28 * pulse);
      ctx.lineWidth = baseLineW + pulse * 5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = baseLineW + pulse * 1.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Center readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, Math.round(Math.max(24, radius * 0.56)), 'number', 700);
  ctx.fillText(bpm > 0 ? String(Math.round(bpm)) : '--', cx, cy - 6);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, Math.round(Math.max(10, radius * 0.14)), 'body', 600);
  ctx.fillText('BEATS / MIN', cx, cy + radius * 0.34);

  if (deltaText) {
    ctx.fillStyle = accentText;
    setChartFont(ctx, Math.round(Math.max(10, radius * 0.14)), 'number', 600);
    ctx.fillText(deltaText, cx, cy + radius * 0.72);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}
