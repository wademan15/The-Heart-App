/**
 * Pure telemetry transforms & 60 fps canvas renderers for the Cardiopulmonary Lock
 * Intuitive Bento Dashboard (`Breath-Heart Sync` + `Live Breath-vs-Heart Loop`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { glide } from '../../../services/superfluidSpectrum.ts';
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
      : 'Tap Start 6/min Breath Guide below to bring your heart and lungs into one steady loop.'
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
}): void {
  const {
    ctx,
    width,
    height,
    dt,
    elapsed,
    anim,
    syncPct,
    lockThreshold,
    locked,
    breathBpm,
    signalNoisy,
    isFrozen,
    isDarkMode
  } = params;

  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const rOuter = Math.max(54, Math.min(width, height) / 2 - 14);
  const rInner = rOuter - 16;

  const targetSync = syncPct ?? 0;
  if (!anim.primed) {
    anim.sync = targetSync;
    anim.primed = true;
  } else if (!isFrozen) {
    anim.sync = glide(anim.sync, targetSync, 3.8, dt);
  }

  const paceHz = breathBpm && breathBpm >= 3 && breathBpm <= 30 ? breathBpm / 60 : 0.1;
  if (!isFrozen) {
    anim.breathAngle += dt * Math.PI * 2 * paceHz;
  }

  const trackCol = isDarkMode ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.11)';
  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const violet = isDarkMode ? '#a78bfa' : '#7c3aed';
  const amber = isDarkMode ? '#fbbf24' : '#d97706';
  const inkStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const inkSub = isDarkMode ? '#94a3b8' : '#475569';

  const mainCol = signalNoisy ? amber : locked ? teal : sky;

  // Outer sync track
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = trackCol;
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
  ctx.stroke();

  // Goal tick mark on outer ring
  const goalAng = -Math.PI / 2 + clamp(lockThreshold / 100, 0, 1) * Math.PI * 2;
  ctx.strokeStyle = isDarkMode ? 'rgba(251,191,36,0.75)' : 'rgba(217,119,6,0.75)';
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

  // Concentric breath & heart orbiting markers
  ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.09)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
  ctx.stroke();

  const bx = cx + Math.cos(anim.breathAngle - Math.PI / 2) * rInner;
  const by = cy + Math.sin(anim.breathAngle - Math.PI / 2) * rInner;
  // Heart marker trails smoothly when unaligned and overlaps breath marker when locked
  const offsetRad = locked ? 0.06 * Math.sin(elapsed * 2) : 0.72 * (1 - frac);
  const hx = cx + Math.cos(anim.breathAngle - Math.PI / 2 - offsetRad) * rInner;
  const hy = cy + Math.sin(anim.breathAngle - Math.PI / 2 - offsetRad) * rInner;

  ctx.fillStyle = violet;
  ctx.beginPath();
  ctx.arc(bx, by, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = mainCol;
  ctx.beginPath();
  ctx.arc(hx, hy, 5, 0, Math.PI * 2);
  ctx.fill();

  // Center readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = inkStrong;
  ctx.font = '700 30px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(syncPct !== null ? `${Math.round(syncPct)}%` : '--', cx, cy - 8);

  ctx.fillStyle = inkSub;
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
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
  const { ctx, width, height, dt, elapsed, anim, orbit, locked, isFrozen, signalNoisy, isDarkMode } = params;
  ctx.clearRect(0, 0, width, height);

  const padT = 18;
  const padB = 26;
  const cx = width / 2;
  const cy = padT + (height - padT - padB) / 2;
  const radius = Math.max(36, Math.min(width - 56, height - padT - padB) * 0.46);

  const gridCol = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const inkSub = isDarkMode ? '#94a3b8' : '#475569';
  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const amber = isDarkMode ? '#fbbf24' : '#d97706';

  // Soft crosshair axes
  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - radius - 10, cy);
  ctx.lineTo(cx + radius + 10, cy);
  ctx.moveTo(cx, cy - radius - 6);
  ctx.lineTo(cx, cy + radius + 6);
  ctx.stroke();

  // Reference circle
  ctx.strokeStyle = gridCol;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.85, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Plain axis labels
  ctx.fillStyle = inkSub;
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Breathe Out  --  Breathe In', cx, height - 8);
  ctx.textAlign = 'left';
  ctx.fillText('Faster heart', cx + 8, padT + 4);
  ctx.fillText('Slower heart', cx + 8, height - padB - 2);

  if (orbit.count < 4 || signalNoisy) {
    ctx.fillStyle = inkSub;
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      signalNoisy ? 'Paused while signal settles...' : 'Gathering breathing loop...',
      cx,
      cy
    );
    return;
  }

  const loopCol = signalNoisy ? amber : locked ? teal : sky;
  const px = (v: number) => cx + v * radius;
  const py = (v: number) => cy - v * radius;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const cnt = orbit.count;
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

    ctx.globalAlpha = 0.08 + prog * prog * 0.82;
    ctx.strokeStyle = loopCol;
    ctx.lineWidth = 1.4 + prog * 2.0;
    ctx.beginPath();
    ctx.moveTo(prevX, prevY);
    ctx.quadraticCurveTo(x0, y0, mx, my);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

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

  ctx.fillStyle = loopCol;
  ctx.globalAlpha = 0.24;
  ctx.beginPath();
  ctx.arc(anim.headX, anim.headY, 8 + 1.4 * Math.sin(elapsed * 3.0), 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(anim.headX, anim.headY, 4.5, 0, Math.PI * 2);
  ctx.fill();
}
