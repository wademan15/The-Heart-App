/**
 * Pure telemetry transforms & 60 fps canvas renderers for the Cardiopulmonary Lock
 * Intuitive Bento Dashboard (`Breath-Heart Sync` + `Live Breath-vs-Heart Loop`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { glide } from '../../../services/superfluidSpectrum.ts';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';
import type { OrbitFrameCache } from '../../../services/cardiopulmonaryDsp.ts';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives.tsx';

export interface BreathHeartSyncSummary {
  syncPct: number | null;
  steadinessPct: number | null;
  statusLabel: 'In Step' | 'Aligning' | 'Warming Up' | 'Paused';
  timingCue: string;
  beatsPerBreathLabel: string;
}

export interface CardiopulmonaryIntuitiveAnimState {
  sync: number;
  phaseRad: number;
  breathAngle: number;
  headX: number;
  headY: number;
  headPrimed: boolean;
  primed: boolean;
}

export function createCardiopulmonaryIntuitiveAnimState(): CardiopulmonaryIntuitiveAnimState {
  return {
    sync: 0,
    phaseRad: 0,
    breathAngle: 0,
    headX: 0,
    headY: 0,
    headPrimed: false,
    primed: false
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

export function computeBreathHeartSyncSummary(params: {
  cpc: number | null;
  stability: number | null;
  phaseDeg: number | null;
  locked: boolean;
  isWarmingUp: boolean;
  signalNoisy: boolean;
  rrFresh: boolean;
  beatsPerBreath?: number | null;
}): BreathHeartSyncSummary {
  const { cpc, stability, phaseDeg, locked, isWarmingUp, signalNoisy, rrFresh, beatsPerBreath } = params;

  const beatsPerBreathLabel =
    typeof beatsPerBreath === 'number' && Number.isFinite(beatsPerBreath) && beatsPerBreath > 0
      ? `~${beatsPerBreath} heartbeats per breath`
      : 'Waiting for steady cycles';

  if (signalNoisy) {
    return {
      syncPct: null,
      steadinessPct: null,
      statusLabel: 'Paused',
      timingCue: 'Adjust strap to resume',
      beatsPerBreathLabel
    };
  }

  if (!rrFresh || isWarmingUp || cpc === null) {
    return {
      syncPct: null,
      steadinessPct: null,
      statusLabel: 'Warming Up',
      timingCue: 'Gathering breathing cycles',
      beatsPerBreathLabel
    };
  }

  const syncPct = Math.round(clamp(cpc, 0, 100));
  const steadinessPct = stability !== null ? Math.round(clamp(stability, 0, 100)) : null;

  let timingCue = 'Matching your rhythm';
  if (phaseDeg !== null) {
    if (Math.abs(phaseDeg) <= 35) timingCue = 'Rising & slowing together';
    else if (phaseDeg > 35) timingCue = 'Heart leads slightly';
    else timingCue = 'Heart follows slightly';
  }

  return {
    syncPct,
    steadinessPct,
    statusLabel: locked ? 'In Step' : 'Aligning',
    timingCue,
    beatsPerBreathLabel
  };
}

export function buildCardiopulmonaryIntuitiveCoachingLine(params: {
  rrFresh: boolean;
  signalNoisy: boolean;
  isWarmingUp: boolean;
  warmupSec: number;
  summary: BreathHeartSyncSummary;
  lockThreshold: number;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { rrFresh, signalNoisy, isWarmingUp, warmupSec, summary, lockThreshold, pacerRunning } = params;

  if (!rrFresh) {
    return {
      tone: 'neutral',
      text: 'Connect your chest strap (or turn on Demo mode) to watch your heart and breathing move together.'
    };
  }
  if (signalNoisy) {
    return {
      tone: 'amber',
      text: 'Beat noise detected — adjust your chest strap and stay still briefly. Sync streaks are paused.'
    };
  }
  if (isWarmingUp || summary.syncPct === null) {
    const left = Math.max(1, Math.ceil(32 - warmupSec));
    return {
      tone: 'sky',
      text: `Gathering smooth breathing cycles — about ${left} seconds until your first sync score.`
    };
  }
  if (summary.statusLabel === 'In Step') {
    return {
      tone: 'teal',
      text: `In Step (${summary.syncPct}%) — your breathing and heartbeat are tracing one steady, repeating loop.`
    };
  }
  if (summary.syncPct >= lockThreshold) {
    return {
      tone: 'sky',
      text: `Already at ${summary.syncPct}%. Keep this gentle rhythm and the loop will settle in step.`
    };
  }
  if (summary.syncPct >= lockThreshold - 12) {
    return {
      tone: 'sky',
      text: `Getting close (${summary.syncPct}% vs ${lockThreshold}% goal) — soften the turns between breathing in and breathing out.`
    };
  }
  return {
    tone: 'neutral',
    text: pacerRunning
      ? 'Follow the 6/min guide smoothly so your loop unfolds into a clean, repeating oval.'
      : 'Press Breathe at the top to bring your heart and lungs into one steady loop.'
  };
}

export function drawBreathHeartSyncDial(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  elapsed: number;
  anim: CardiopulmonaryIntuitiveAnimState;
  syncPct: number | null;
  lockThreshold: number;
  locked: boolean;
  breathBpm: number | null;
  signalNoisy: boolean;
  isFrozen: boolean;
  isDarkMode: boolean;
  atGoal?: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    dt,
    elapsed: _elapsed,
    anim,
    syncPct,
    lockThreshold,
    locked,
    breathBpm: _breathBpm,
    signalNoisy,
    isFrozen,
    isDarkMode: _isDarkMode,
    atGoal = false
  } = params;

  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const cx = width / 2;
  const cy = height / 2;
  const rOuter = Math.max(54, Math.min(width, height) / 2 - 14);

  const targetSync = syncPct ?? 0;
  if (!anim.primed) {
    anim.sync = targetSync;
    anim.primed = true;
  } else if (!isFrozen) {
    anim.sync = glide(anim.sync, targetSync, 3.8, dt);
  }

  const mainCol = signalNoisy
    ? c.attention
    : syncPct === null
      ? c.muted
      : atGoal
        ? c.goal
        : syncPct >= 50
          ? c.heart
          : c.attention;

  // Outer sync track
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.track;
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
  ctx.stroke();

  // Goal tick mark on outer ring
  const goalAng = -Math.PI / 2 + clamp(lockThreshold / 100, 0, 1) * Math.PI * 2;
  ctx.strokeStyle = c.neutral;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(goalAng) * (rOuter - 8), cy + Math.sin(goalAng) * (rOuter - 8));
  ctx.lineTo(cx + Math.cos(goalAng) * (rOuter + 8), cy + Math.sin(goalAng) * (rOuter + 8));
  ctx.stroke();

  // Sync progress arc
  const frac = clamp(anim.sync / 100, 0, 1);
  if (frac > 0.005) {
    ctx.strokeStyle = mainCol;
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
  }

  // Center readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, 30, 'number', 700);
  ctx.fillText(syncPct !== null ? `${Math.round(syncPct)}%` : '--', cx, cy - 8);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, 11, 'body', 600);
  ctx.fillText(
    signalNoisy ? 'Paused' : syncPct === null ? 'Warming up' : locked ? 'In Step' : 'Aligning',
    cx,
    cy + 16
  );
}

export function drawIntuitiveBreathHeartLoop(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  elapsed: number;
  anim: CardiopulmonaryIntuitiveAnimState;
  orbit: OrbitFrameCache;
  locked: boolean;
  isFrozen: boolean;
  signalNoisy: boolean;
  isDarkMode: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    dt,
    elapsed: _elapsed,
    anim,
    orbit,
    locked,
    isFrozen,
    signalNoisy,
    isDarkMode: _isDarkMode
  } = params;
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const padT = 18;
  const padB = 26;
  const cx = width / 2;
  const cy = padT + (height - padT - padB) / 2;
  const radius = Math.max(36, Math.min(width - 56, height - padT - padB) * 0.46);

  // Soft crosshair axes
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - radius - 10, cy);
  ctx.lineTo(cx + radius + 10, cy);
  ctx.moveTo(cx, cy - radius - 6);
  ctx.lineTo(cx, cy + radius + 6);
  ctx.stroke();

  // Reference circle
  ctx.strokeStyle = c.grid;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.85, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Plain axis labels
  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'body', 600);
  ctx.textAlign = 'center';
  ctx.fillText('Breathe Out  --  Breathe In', cx, height - 8);
  ctx.textAlign = 'left';
  ctx.fillText('Faster heart', cx + 8, padT + 4);
  ctx.fillText('Slower heart', cx + 8, height - padB - 2);

  if (orbit.count < 4 || signalNoisy) {
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.fillText(
      signalNoisy ? 'Paused while signal settles...' : 'Gathering breathing loop...',
      cx,
      cy
    );
    return;
  }

  const loopCol = signalNoisy ? c.attention : c.heart;
  const px = (v: number) => cx + v * radius;
  const py = (v: number) => cy - v * radius;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const cnt = orbit.count;
  const baseWidth = locked ? 1.65 : 1.35;
  const tipWidth = locked ? 2.35 : 1.85;
  const maxAlpha = locked ? 0.90 : 0.76;
  for (let i = 1; i < cnt; i++) {
    const prog = i / cnt;
    const x0 = px(orbit.xNorm[i - 1]);
    const y0 = py(orbit.yNorm[i - 1]);
    const x1 = px(orbit.xNorm[i]);
    const y1 = py(orbit.yNorm[i]);
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const prevX = i > 1 ? (px(orbit.xNorm[i - 2]) + x0) * 0.5 : x0;
    const prevY = i > 1 ? (py(orbit.yNorm[i - 2]) + y0) * 0.5 : y0;

    ctx.strokeStyle = fade(loopCol, 0.08 + prog * prog * maxAlpha);
    ctx.lineWidth = baseWidth + prog * tipWidth;
    ctx.beginPath();
    ctx.moveTo(prevX, prevY);
    ctx.quadraticCurveTo(x0, y0, mx, my);
    ctx.stroke();
  }

  const tx = px(orbit.xNorm[cnt - 1]);
  const ty = py(orbit.yNorm[cnt - 1]);
  if (!anim.headPrimed) {
    anim.headX = tx;
    anim.headY = ty;
    anim.headPrimed = true;
  } else if (!isFrozen) {
    anim.headX = glide(anim.headX, tx, 6.5, dt);
    anim.headY = glide(anim.headY, ty, 6.5, dt);
  }

  ctx.fillStyle = fade(loopCol, locked ? 0.28 : 0.20);
  ctx.beginPath();
  ctx.arc(anim.headX, anim.headY, locked ? 8.5 : 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = loopCol;
  ctx.beginPath();
  ctx.arc(anim.headX, anim.headY, 4.5, 0, Math.PI * 2);
  ctx.fill();
}
