import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';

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
      text: 'Pulse wave paused — hover the curve to inspect individual beats, or tap Resume.'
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
  elapsed: number;
  bpm: number;
  breathSwingPct: number | null;
  deltaText: string | null;
  isDarkMode: boolean;
  isFrozen: boolean;
}): void {
  const { ctx, width, height, elapsed, bpm, breathSwingPct, deltaText, isDarkMode, isFrozen } = params;
  ctx.clearRect(0, 0, width, height);
  if (width < 20 || height < 20) return;

  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.38;
  const startAngle = Math.PI * 0.78;
  const sweepFull = Math.PI * 1.44;
  const pct01 = breathSwingPct !== null ? Math.max(0, Math.min(1, breathSwingPct / 100)) : 0;

  const trackColor = isDarkMode ? 'rgba(51, 65, 85, 0.55)' : 'rgba(203, 213, 225, 0.85)';
  const accentColor =
    breathSwingPct !== null && breathSwingPct >= 50
      ? isDarkMode
        ? '#2dd4bf'
        : '#0d9488'
      : isDarkMode
        ? '#38bdf8'
        : '#0284c7';

  // Soft animated outer halo tied to live HR cadence
  if (bpm > 30 && !isFrozen) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * (bpm / 60) * Math.PI * 2);
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 5 + pulse * 5, 0, Math.PI * 2);
    ctx.strokeStyle = isDarkMode
      ? `rgba(45, 212, 191, ${(0.08 + pulse * 0.12).toFixed(3)})`
      : `rgba(13, 148, 136, ${(0.07 + pulse * 0.1).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Track arc
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, startAngle + sweepFull);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = Math.max(8, radius * 0.15);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Active breath swing arc
  if (pct01 > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + sweepFull * pct01);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(8, radius * 0.15);
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Center readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(Math.max(24, radius * 0.56))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(bpm > 0 ? String(Math.round(bpm)) : '--', cx, cy - 6);

  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.round(Math.max(9, radius * 0.14))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('BEATS / MIN', cx, cy + radius * 0.34);

  if (deltaText) {
    ctx.fillStyle = accentColor;
    ctx.font = `600 ${Math.round(Math.max(9, radius * 0.14))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(deltaText, cx, cy + radius * 0.72);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}
