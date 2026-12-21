/**
 * Pure telemetry transforms & 60 fps canvas renderer for the Breath Studio
 * Intuitive Bento Dashboard (`Living Breath Guide` + `Live Heart & Breath Wave`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { glide, traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives.tsx';

export type PacerStudioModeLike = 'STANDARD' | 'COMPOSER' | 'CADUCEUS' | 'RETENTION';

export interface PacerCalmSyncSummary {
  calmSyncPct: number | null;
  statusLabel: 'In Sweet Spot' | 'Synced' | 'Breathing' | 'Ready' | 'Paused';
  paceSummaryLabel: string;
  swingLabel: string;
}

export interface PacerIntuitiveWaveState {
  phase: number;
  hi: number;
  lo: number;
  primed: boolean;
}

export function createPacerIntuitiveWaveState(): PacerIntuitiveWaveState {
  return {
    phase: 0,
    hi: 76,
    lo: 58,
    primed: false
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

export function computePacerCalmSyncSummary(params: {
  hasLiveBio: boolean;
  signalNoisy: boolean;
  coherenceScore: number;
  liveOscAmpBpm: number;
  isOscWarmupReady: boolean;
  targetBpm: number;
  inSweetSpot: boolean;
  isAnyRunning: boolean;
}): PacerCalmSyncSummary {
  const {
    hasLiveBio,
    signalNoisy,
    coherenceScore,
    liveOscAmpBpm,
    isOscWarmupReady,
    targetBpm,
    inSweetSpot,
    isAnyRunning
  } = params;

  const paceSummaryLabel = `${targetBpm.toFixed(1)} breaths/min (${(60 / Math.max(1, targetBpm)).toFixed(1)}s cycle)`;
  const swingLabel =
    !hasLiveBio || signalNoisy
      ? 'Waiting for clean beats'
      : !isOscWarmupReady
        ? 'Warming up heart swing'
        : `${liveOscAmpBpm.toFixed(1)} bpm heart swing`;

  if (signalNoisy) {
    return {
      calmSyncPct: null,
      statusLabel: 'Paused',
      paceSummaryLabel,
      swingLabel: 'Adjust strap to resume'
    };
  }

  if (!hasLiveBio) {
    return {
      calmSyncPct: null,
      statusLabel: isAnyRunning ? 'Breathing' : inSweetSpot ? 'In Sweet Spot' : 'Ready',
      paceSummaryLabel,
      swingLabel
    };
  }

  const calmSyncPct = Math.round(clamp(coherenceScore, 0, 100));
  const statusLabel: PacerCalmSyncSummary['statusLabel'] =
    calmSyncPct >= 65
      ? 'Synced'
      : inSweetSpot
        ? 'In Sweet Spot'
        : isAnyRunning
          ? 'Breathing'
          : 'Ready';

  return {
    calmSyncPct,
    statusLabel,
    paceSummaryLabel,
    swingLabel
  };
}

export function buildPacerIntuitiveCoachingLine(params: {
  studioMode: PacerStudioModeLike;
  isAnyRunning: boolean;
  signalNoisy: boolean;
  hasLiveBio: boolean;
  calmSyncPct: number | null;
  targetBpm: number;
  inSweetSpot: boolean;
  completedBreaths: number;
}): IntuitiveLiveCoaching {
  const {
    studioMode,
    isAnyRunning,
    signalNoisy,
    hasLiveBio,
    calmSyncPct,
    targetBpm,
    inSweetSpot,
    completedBreaths
  } = params;

  if (signalNoisy && hasLiveBio) {
    return {
      tone: 'amber',
      text: 'Signal noise detected — adjust your chest strap gently. Auto-tune and wave records are paused.'
    };
  }
  if (studioMode === 'RETENTION') {
    return {
      tone: isAnyRunning ? 'sky' : 'neutral',
      text: isAnyRunning
        ? 'Stay relaxed through your gentle breath-hold round and tap Recovery Breath whenever you wish.'
        : 'Set your comfortable charge breaths and start a guided breath-hold round.'
    };
  }
  if (studioMode === 'CADUCEUS') {
    return {
      tone: isAnyRunning ? 'teal' : 'neutral',
      text: isAnyRunning
        ? 'Ride each smoothly tapering breath down to the quiet pause and back out.'
        : 'Choose Wind Down, Hourglass, or Wake Up for a smooth tapering breath sequence.'
    };
  }
  if (studioMode === 'COMPOSER') {
    return {
      tone: isAnyRunning ? 'teal' : 'neutral',
      text: isAnyRunning
        ? 'Following your custom breathing sequence — soften your shoulders on every out-breath.'
        : 'Pick a quick preset or draw custom breath blocks on the timeline below.'
    };
  }
  if (isAnyRunning) {
    if (calmSyncPct !== null && calmSyncPct >= 65) {
      return {
        tone: 'teal',
        text: `Smooth sync (${calmSyncPct}%) — ${completedBreaths > 0 ? `${completedBreaths} calm breaths logged. ` : ''}Keep each breath light and effortless.`
      };
    }
    return {
      tone: 'sky',
      text: `Following ${targetBpm.toFixed(1)} breaths/min — breathe gently through your nose with relaxed shoulders.`
    };
  }
  if (inSweetSpot) {
    return {
      tone: 'teal',
      text: `Ready in your Calm Sweet Spot (${targetBpm.toFixed(1)}/min). Tap Start Breathing whenever you are ready.`
    };
  }
  return {
    tone: 'neutral',
    text: 'Pick a breathing style, adjust your pace if you like, and tap Start Breathing to begin.'
  };
}

export function drawIntuitivePacerHeartWave(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  anim: PacerIntuitiveWaveState;
  rrIntervals: number[];
  targetBpm: number;
  isAnyRunning: boolean;
  signalNoisy: boolean;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, dt, anim, rrIntervals, targetBpm, isAnyRunning, signalNoisy, isDarkMode } = params;
  ctx.clearRect(0, 0, width, height);

  const padX = 8;
  const padY = 10;
  const plotW = Math.max(40, width - padX * 2);
  const plotH = Math.max(28, height - padY * 2);

  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const inkSub = isDarkMode ? '#94a3b8' : '#475569';
  const gridCol = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.09)';

  // Subtle midline
  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, padY + plotH * 0.5);
  ctx.lineTo(padX + plotW, padY + plotH * 0.5);
  ctx.stroke();

  // Gentle breath guide wave overlay when running
  const hz = clamp(targetBpm / 60, 0.05, 0.35);
  if (isAnyRunning) {
    anim.phase += dt * Math.PI * 2 * hz;
  }
  const breathPts = 48;
  const bx = new Float32Array(breathPts);
  const by = new Float32Array(breathPts);
  for (let i = 0; i < breathPts; i++) {
    const t = i / (breathPts - 1);
    bx[i] = padX + t * plotW;
    const w = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 * 2.5 - anim.phase);
    by[i] = padY + plotH * (0.82 - 0.64 * w);
  }
  ctx.save();
  ctx.strokeStyle = sky;
  ctx.globalAlpha = isAnyRunning ? 0.55 : 0.25;
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  traceMonotoneSpline(ctx, bx, by, breathPts);
  ctx.stroke();
  ctx.restore();

  // Live heart-rate wave from recent clean RR intervals
  const validHr: number[] = [];
  const slice = rrIntervals.slice(-36);
  for (let i = 0; i < slice.length; i++) {
    const rr = slice[i];
    if (Number.isFinite(rr) && rr >= 320 && rr <= 1800) {
      validHr.push(60000 / rr);
    }
  }

  if (validHr.length < 4 || signalNoisy) {
    ctx.fillStyle = inkSub;
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      signalNoisy ? 'Paused while signal settles...' : 'Waiting for smooth heart wave...',
      padX + plotW / 2,
      padY + plotH / 2
    );
    return;
  }

  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let i = 0; i < validHr.length; i++) {
    if (validHr[i] < rawMin) rawMin = validHr[i];
    if (validHr[i] > rawMax) rawMax = validHr[i];
  }
  const span = Math.max(8, rawMax - rawMin);
  const mid = (rawMax + rawMin) / 2;
  const targetHi = mid + span * 0.62;
  const targetLo = mid - span * 0.62;

  if (!anim.primed) {
    anim.hi = targetHi;
    anim.lo = targetLo;
    anim.primed = true;
  } else {
    anim.hi = glide(anim.hi, targetHi, 2.5, dt);
    anim.lo = glide(anim.lo, targetLo, 2.5, dt);
  }

  const denom = Math.max(1, anim.hi - anim.lo);
  const xs = new Float32Array(validHr.length);
  const ys = new Float32Array(validHr.length);
  for (let i = 0; i < validHr.length; i++) {
    xs[i] = padX + (i / (validHr.length - 1)) * plotW;
    ys[i] = padY + plotH - clamp((validHr[i] - anim.lo) / denom, 0, 1) * plotH;
  }

  const grad = ctx.createLinearGradient(0, padY, 0, padY + plotH);
  grad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.30)' : 'rgba(13,148,136,0.22)');
  grad.addColorStop(1, 'rgba(45,212,191,0.01)');

  ctx.beginPath();
  ctx.moveTo(xs[0], padY + plotH);
  traceMonotoneSpline(ctx, xs, ys, validHr.length, true);
  ctx.lineTo(xs[validHr.length - 1], padY + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, ys, validHr.length);
  ctx.strokeStyle = teal;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = teal;
  ctx.beginPath();
  ctx.arc(xs[validHr.length - 1], ys[validHr.length - 1], 3.2, 0, Math.PI * 2);
  ctx.fill();
}
