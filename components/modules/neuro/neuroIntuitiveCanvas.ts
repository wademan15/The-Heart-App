/**
 * Pure telemetry transforms & 60 fps canvas renderers for the Brain Battery
 * (Neuro-Capacitance) Intuitive Bento Dashboard (`Live Brain Battery Gauge` + `5-Min Reserve Wave`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { glide, traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';
import {
  NEURO_HISTORY_LEN,
  clamp,
  safeNum,
  sampleTraceHover,
  type NeuroTier,
  type TestPhase
} from '../../../services/neuroDsp.ts';
import type { CanvasDrawContext } from '../../shared/CanvasStage.tsx';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives.ts';

function fmtSecAgo(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `-${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `-${m}m ${String(rem).padStart(2, '0')}s`;
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return `rgba(148, 163, 184, ${alpha})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha.toFixed(3)})`;
}

/**
 * Computes the Calm Focus Sync percentage (0-100) for the Brain Battery Intuitive card,
 * preferring live worker flowCoherence when active and falling back cleanly to live reserve.
 */
export function computeCalmFocusSyncPct(params: {
  flowCoherence?: number;
  cognitiveState?: string;
  cap: number;
  calibrating: boolean;
  isOffline: boolean;
}): number | null {
  const { flowCoherence, cognitiveState, cap, calibrating, isOffline } = params;
  if (isOffline || calibrating) return null;
  if (
    typeof flowCoherence === 'number' &&
    Number.isFinite(flowCoherence) &&
    cognitiveState !== 'CALIBRATING' &&
    cognitiveState !== 'DISENGAGED'
  ) {
    return Math.round(clamp(flowCoherence, 0, 100));
  }
  return Math.round(clamp(cap, 0, 100));
}

/**
 * Generates the single plain-English top coaching line for Brain Battery Intuitive mode.
 */
export function buildNeuroIntuitiveCoachingLine(params: {
  testPhase: TestPhase;
  taskMode: 'STROOP' | 'MATH';
  isOffline: boolean;
  sqiGated: boolean;
  isStale: boolean;
  calibrating: boolean;
  warmupRemainingSec: number;
  cap: number;
  reserveGate: number;
  tier: NeuroTier;
  deltaCap: number | null;
  baselineAnchor: number | null;
  personalRfBpm: number;
}): IntuitiveLiveCoaching {
  const {
    testPhase,
    taskMode,
    isOffline,
    sqiGated,
    isStale,
    calibrating,
    warmupRemainingSec,
    cap,
    reserveGate,
    tier,
    deltaCap,
    baselineAnchor,
    personalRfBpm
  } = params;

  if (testPhase === 'rest') {
    return {
      tone: 'teal',
      text: 'Brain Test, step 1 of 3: sit still and breathe comfortably while we measure your starting reserve.'
    };
  }
  if (testPhase === 'task') {
    return {
      tone: 'amber',
      text:
        taskMode === 'STROOP'
          ? 'Brain Test, step 2 of 3: tap the INK COLOR of each word quickly, ignoring what the word spells.'
          : 'Brain Test, step 2 of 3: tap the exact subtraction answer quickly while we watch how your battery responds.'
    };
  }
  if (testPhase === 'recovery') {
    return {
      tone: 'teal',
      text: 'Brain Test, step 3 of 3: pause the drill and take slow, easy out-breaths while we time how fast your battery refills.'
    };
  }
  if (isOffline) {
    return {
      tone: 'neutral',
      text: 'Connect your chest strap (or turn on Demo mode) to watch your mental battery reserve.'
    };
  }
  if (sqiGated) {
    return {
      tone: 'amber',
      text: 'Signal noise detected — adjust your chest strap gently and pause briefly while beats settle.'
    };
  }
  if (isStale) {
    return {
      tone: 'neutral',
      text: 'Waiting for fresh heartbeats — holding your current battery level.'
    };
  }
  if (calibrating) {
    return {
      tone: 'neutral',
      text: `Warming up your brain battery — sit comfortably for ${Math.max(1, warmupRemainingSec)} more seconds.`
    };
  }
  if (deltaCap !== null && baselineAnchor !== null) {
    return {
      tone: deltaCap >= -4 ? 'teal' : 'amber',
      text:
        deltaCap >= 5
          ? `Battery is +${deltaCap} points above your saved mark (${Math.round(baselineAnchor)}) — plenty of calm focus available.`
          : deltaCap <= -5
            ? `Battery is ${deltaCap} points below your saved mark (${Math.round(baselineAnchor)}) — a short 2-minute slow breath helps refill it.`
            : `Battery is holding steady right near your saved mark (${Math.round(baselineAnchor)}).`
    };
  }
  if (tier === 'HIGH') {
    return {
      tone: 'teal',
      text: `Battery ${Math.round(cap)}/100 — well above your low line (${reserveGate}). Plenty of calm energy for deep work.`
    };
  }
  if (tier === 'MID') {
    return {
      tone: 'teal',
      text: `Battery ${Math.round(cap)}/100 — active focus zone. Steady, unhurried exhales help keep your reserve topped up.`
    };
  }
  return {
    tone: 'amber',
    text: `Battery ${Math.round(cap)}/100 — running below your ${reserveGate} line. Try 2 minutes of slow breathing (${personalRfBpm.toFixed(1)}/min) to recharge.`
  };
}

export interface NeuroGaugeDrawParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  elapsed: number;
  cap: number;
  warmupPct: number;
  reserveGate: number;
  baselineAnchor: number | null;
  baselineBand: { mean: number; sd: number } | null;
  accentColor: string;
  tierLabel: string;
  calibrating: boolean;
  isOffline: boolean;
  sqiGated: boolean;
  isDarkMode: boolean;
  displayCapRef: { current: number };
  displayWarmupRef: { current: number };
  displayBandMeanRef: { current: number | null };
  displayBandSdRef: { current: number | null };
  calm: CanvasDrawContext['calm'];
}

export function drawNeuroBatteryHeroCanvas(p: NeuroGaugeDrawParams): void {
  const {
    ctx,
    width,
    height,
    dt,
    elapsed,
    cap,
    warmupPct,
    reserveGate,
    baselineAnchor,
    baselineBand,
    accentColor,
    tierLabel,
    calibrating,
    isOffline,
    sqiGated,
    isDarkMode,
    displayCapRef,
    displayWarmupRef,
    displayBandMeanRef,
    displayBandSdRef,
    calm
  } = p;

  ctx.clearRect(0, 0, width, height);

  const safeDt = clamp(safeNum(dt, 0.016), 0.001, 0.1);
  displayCapRef.current = glide(displayCapRef.current, calibrating ? 0 : cap, 2.6, safeDt);
  displayWarmupRef.current = glide(displayWarmupRef.current, warmupPct, 4.5, safeDt);

  if (baselineBand && !calibrating) {
    displayBandMeanRef.current =
      displayBandMeanRef.current === null
        ? baselineBand.mean
        : glide(displayBandMeanRef.current, baselineBand.mean, 2.2, safeDt);
    displayBandSdRef.current =
      displayBandSdRef.current === null
        ? baselineBand.sd
        : glide(displayBandSdRef.current, baselineBand.sd, 2.2, safeDt);
  }

  const shown = clamp(displayCapRef.current, 0, 100);
  const shownWarmup = clamp(displayWarmupRef.current, 0, 100);

  const cx = width * 0.5;
  const cy = Math.round(height * 0.72);
  const radius = clamp(Math.min(width * 0.34, cy - 28), 48, 104);
  const angleOf = (val: number) => Math.PI + Math.PI * (clamp(val, 0, 100) / 100);

  const mutedArc = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.11)';
  const tickCol = isDarkMode ? 'rgba(148,163,184,0.32)' : 'rgba(15,23,42,0.22)';
  const bandCol = isDarkMode ? 'rgba(148,163,184,0.42)' : 'rgba(71,85,105,0.36)';
  const gateCol = isDarkMode ? 'rgba(248,250,252,0.82)' : 'rgba(15,23,42,0.75)';
  const anchorCol = isDarkMode ? '#fbbf24' : '#d97706';
  const warmupCol = isDarkMode ? '#38bdf8' : '#0284c7';
  const sqiCol = isDarkMode ? '#f59e0b' : '#d97706';
  const textStrong = isDarkMode ? '#f8fafc' : '#0f172a';
  const textSub = isDarkMode ? '#94a3b8' : '#475569';

  if (!isOffline && !calibrating) {
    const auraR = radius * 1.32;
    const aura = ctx.createRadialGradient(cx, cy - radius * 0.2, radius * 0.15, cx, cy, auraR);
    aura.addColorStop(0, hexToRgba(accentColor, (isDarkMode ? 0.16 : 0.11) * (0.45 + 0.55 * (shown / 100))));
    aura.addColorStop(1, hexToRgba(accentColor, 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, auraR, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = tickCol;
  ctx.lineWidth = 1;
  for (let t = 0; t <= 100; t += 25) {
    const a = angleOf(t);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (radius - 14), cy + Math.sin(a) * (radius - 14));
    ctx.lineTo(cx + Math.cos(a) * (radius - 9), cy + Math.sin(a) * (radius - 9));
    ctx.stroke();
  }

  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI, Math.PI * 2);
  ctx.strokeStyle = mutedArc;
  ctx.lineWidth = 12;
  ctx.stroke();

  if (displayBandMeanRef.current !== null && displayBandSdRef.current !== null && !calibrating) {
    const lo = clamp(displayBandMeanRef.current - displayBandSdRef.current, 0, 100);
    const hi = clamp(displayBandMeanRef.current + displayBandSdRef.current, 0, 100);
    if (hi - lo > 0.8) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 13, angleOf(lo), angleOf(hi));
      ctx.strokeStyle = bandCol;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  if (!isOffline) {
    if (calibrating && shownWarmup > 0.5) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI, angleOf(shownWarmup));
      ctx.strokeStyle = sqiGated ? sqiCol : warmupCol;
      ctx.lineWidth = 8;
      ctx.stroke();
    } else if (!calibrating && shown > 0.5) {
      const endA = angleOf(shown);
      const grad = ctx.createLinearGradient(cx - radius, cy, cx + radius, cy);
      grad.addColorStop(0, hexToRgba(accentColor, 0.55));
      grad.addColorStop(1, accentColor);

      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI, endA);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 12;
      ctx.stroke();

      const tx = cx + Math.cos(endA) * radius;
      const ty = cy + Math.sin(endA) * radius;
      const pulse = sqiGated ? 0 : Math.sin(elapsed * 3.0) * 1.1;
      ctx.fillStyle = hexToRgba(accentColor, 0.28);
      ctx.beginPath();
      ctx.arc(tx, ty, 7.5 + pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tx, ty, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const drawNotch = (val: number, col: string, lw: number, len: number) => {
    const a = angleOf(val);
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (radius - len), cy + Math.sin(a) * (radius - len));
    ctx.lineTo(cx + Math.cos(a) * (radius + len), cy + Math.sin(a) * (radius + len));
    ctx.stroke();
  };
  drawNotch(reserveGate, gateCol, 2, 9);
  if (baselineAnchor !== null) {
    drawNotch(baselineAnchor, anchorCol, 2.5, 11);
  }

  ctx.lineCap = 'butt';
  ctx.fillStyle = textSub;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('0', cx - radius, cy + 16);
  ctx.fillText('100', cx + radius, cy + 16);

  ctx.fillStyle = textStrong;
  ctx.font = '700 34px ui-sans-serif, system-ui, -apple-system, sans-serif';
  // The arc glides; the number says where it is going instead of counting through every step
  const centerValue = isOffline ? '--' : calibrating ? `${Math.round(warmupPct)}%` : `${Math.round(cap)}`;
  ctx.fillText(calm('center', centerValue), cx, cy - 22);

  ctx.fillStyle = isOffline ? textSub : accentColor;
  ctx.font = '600 12px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText(tierLabel, cx, cy - 2);
  ctx.textAlign = 'left';
}

export interface NeuroWaveDrawParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  elapsed: number;
  trace: Float64Array;
  xs: Float32Array;
  ys: Float32Array;
  reserveGate: number;
  baselineAnchor: number | null;
  bandMean: number | null;
  bandSd: number | null;
  accentColor: string;
  calibrating: boolean;
  isOffline: boolean;
  sqiGated: boolean;
  hoverRel: number | null;
  isDarkMode: boolean;
}

export function drawNeuroReserveWaveCanvas(p: NeuroWaveDrawParams): void {
  const {
    ctx,
    width,
    height,
    elapsed,
    trace,
    xs,
    ys,
    reserveGate,
    baselineAnchor,
    bandMean,
    bandSd,
    accentColor,
    calibrating,
    isOffline,
    sqiGated,
    hoverRel,
    isDarkMode
  } = p;

  ctx.clearRect(0, 0, width, height);

  const left = 32;
  const right = width - 12;
  const top = 14;
  const bottom = height - 18;
  const plotW = Math.max(40, right - left);
  const plotH = Math.max(30, bottom - top);
  const yOf = (val: number) => bottom - (clamp(val, 0, 100) / 100) * plotH;

  const gridCol = isDarkMode ? 'rgba(148,163,184,0.11)' : 'rgba(15,23,42,0.08)';
  const textSub = isDarkMode ? '#94a3b8' : '#64748b';
  const textStrong = isDarkMode ? '#f8fafc' : '#0f172a';
  const gateCol = isDarkMode ? 'rgba(248,250,252,0.34)' : 'rgba(15,23,42,0.30)';
  const anchorCol = isDarkMode ? '#fbbf24' : '#d97706';
  const bandFill = isDarkMode ? 'rgba(148,163,184,0.10)' : 'rgba(71,85,105,0.08)';
  const probeBg = isDarkMode ? 'rgba(15,23,42,0.94)' : 'rgba(255,255,255,0.96)';
  const probeBorder = isDarkMode ? 'rgba(148,163,184,0.40)' : 'rgba(15,23,42,0.22)';

  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = textSub;
  ctx.textAlign = 'right';
  for (const g of [25, 50, 75]) {
    const gy = yOf(g);
    ctx.beginPath();
    ctx.moveTo(left, gy);
    ctx.lineTo(right, gy);
    ctx.stroke();
    ctx.fillText(`${g}`, left - 6, gy + 3);
  }

  if (bandMean !== null && bandSd !== null && !calibrating) {
    const yHi = yOf(bandMean + bandSd);
    const yLo = yOf(bandMean - bandSd);
    ctx.fillStyle = bandFill;
    ctx.fillRect(left, yHi, plotW, Math.max(2, yLo - yHi));
  }

  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = gateCol;
  ctx.beginPath();
  ctx.moveTo(left, yOf(reserveGate));
  ctx.lineTo(right, yOf(reserveGate));
  ctx.stroke();

  if (baselineAnchor !== null) {
    ctx.strokeStyle = hexToRgba(anchorCol, 0.65);
    ctx.beginPath();
    ctx.moveTo(left, yOf(baselineAnchor));
    ctx.lineTo(right, yOf(baselineAnchor));
    ctx.stroke();
  }
  ctx.restore();

  const n = trace.length;
  if (n >= 2 && !isOffline) {
    const stepX = plotW / (NEURO_HISTORY_LEN - 1);
    const x0 = right - (n - 1) * stepX;
    for (let i = 0; i < n; i++) {
      xs[i] = x0 + i * stepX;
      ys[i] = yOf(trace[i]);
    }

    const fillGrad = ctx.createLinearGradient(0, top, 0, bottom);
    fillGrad.addColorStop(0, hexToRgba(accentColor, isDarkMode ? 0.24 : 0.16));
    fillGrad.addColorStop(1, hexToRgba(accentColor, 0.01));
    ctx.beginPath();
    ctx.moveTo(xs[0], bottom);
    traceMonotoneSpline(ctx, xs, ys, n, true);
    ctx.lineTo(xs[n - 1], bottom);
    ctx.closePath();
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    const headX = xs[n - 1];
    const headY = ys[n - 1];
    const pulse = sqiGated ? 0 : Math.sin(elapsed * 3.0) * 1.0;
    ctx.fillStyle = hexToRgba(accentColor, 0.28);
    ctx.beginPath();
    ctx.arc(headX, headY, 5.5 + pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(headX, headY, 2.6, 0, Math.PI * 2);
    ctx.fill();

    if (hoverRel !== null) {
      const hit = sampleTraceHover(trace, hoverRel, NEURO_HISTORY_LEN);
      if (hit) {
        const startRel = 1 - (n - 1) / (NEURO_HISTORY_LEN - 1);
        const clampedRel = clamp(hoverRel, startRel, 1);
        const hx = left + clampedRel * plotW;
        const hy = yOf(hit.value);
        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = textSub;
        ctx.beginPath();
        ctx.moveTo(hx, top);
        ctx.lineTo(hx, bottom);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.arc(hx, hy, 3.4, 0, Math.PI * 2);
        ctx.fill();

        const label = `${fmtSecAgo(hit.secAgo)} · ${Math.round(hit.value)}/100`;
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(label).width + 12;
        const bx = clamp(hx + 8, left + 2, right - tw - 2);
        const by = top + 2;
        ctx.fillStyle = probeBg;
        ctx.strokeStyle = probeBorder;
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeRect(bx, by, tw, 18);
        ctx.fillStyle = textStrong;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, by + 12.5);
        ctx.restore();
      }
    }
  } else {
    ctx.fillStyle = textSub;
    ctx.font = '12px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isOffline ? 'Connect heart strap or Demo mode to plot 5-min battery history' : 'Building 5-minute battery wave...',
      left + plotW * 0.5,
      top + plotH * 0.5
    );
  }

  ctx.fillStyle = textSub;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('5m ago', left, height - 4);
  ctx.textAlign = 'right';
  ctx.fillText('Now', right, height - 4);
  ctx.textAlign = 'left';
}
