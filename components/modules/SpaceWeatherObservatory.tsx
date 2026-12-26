import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import type { ScienceLens } from '../shared/DualLensCard';
import type { KpPoint, SolarWindPoint } from '../../services/spaceWeather';
import type { GeoHrvEntry } from '../../services/spaceWeatherJournal';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import {
  buildHrvPlotCache,
  buildKpPlotCache,
  buildWindPlotCache,
  type ContiguousSegment,
  type HrvPlotCache,
  kpColorFor,
  type KpPlotCache,
  type WindPlotCache
} from '../../services/space_weatherDsp';

export type ObservatoryView = 'KP' | 'WIND' | 'HRV';

export interface LiveHrvMarker {
  kp: number;
  coherence: number;
}

interface Props {
  view: ObservatoryView;
  kpHistory: KpPoint[];
  windTrend: SolarWindPoint[];
  journal: GeoHrvEntry[];
  isDarkMode: boolean;
  /** Caller passes `isHidden` (isMinimized && focusedModuleId !== id) so Focus Theater renders live. */
  isMinimized: boolean;
  isPowered: boolean;
  simulated: boolean;
  /** Intuitive lens fallback (backward-compatible). */
  plain?: boolean;
  /** Dual-lens selector (INTUITIVE / CLASSICAL). */
  lens?: ScienceLens;
  /** Optional live real-hardware HRV point for the HRV vs Kp scatter (strictly null when sim/offline/noisy). */
  liveHrvPoint?: LiveHrvMarker | null;
  /** Optional explicit Tailwind height class for the chart wrapper (default 'h-56'). */
  heightClass?: string;
}

export const kpColor = (kp: number, isDarkMode = true): string => kpColorFor(kp, isDarkMode);

interface Palette {
  axis: string;
  grid: string;
  stormGrid: string;
  stormZone: string;
  stormLabel: string;
  text: string;
  muted: string;
  speedLine: string;
  speedFillTop: string;
  speedFillBot: string;
  bzLine: string;
  bzSouthFill: string;
  bandRibbon: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  tooltipSub: string;
  simBadgeBg: string;
  simBadgeBorder: string;
  simBadgeText: string;
  crosshair: string;
  liveBeacon: string;
}

const makePalette = (dark: boolean): Palette =>
  dark
    ? {
        axis: '#475569',
        grid: 'rgba(148,163,184,0.14)',
        stormGrid: 'rgba(244,63,94,0.28)',
        stormZone: 'rgba(244,63,94,0.08)',
        stormLabel: 'rgba(251,113,133,0.88)',
        text: '#e2e8f0',
        muted: '#94a3b8',
        speedLine: '#22d3ee',
        speedFillTop: 'rgba(34,211,238,0.18)',
        speedFillBot: 'rgba(34,211,238,0.01)',
        bzLine: '#a78bfa',
        bzSouthFill: 'rgba(244,63,94,0.22)',
        bandRibbon: 'rgba(148,163,184,0.14)',
        tooltipBg: 'rgba(9,13,22,0.94)',
        tooltipBorder: 'rgba(100,116,139,0.55)',
        tooltipText: '#f1f5f9',
        tooltipSub: '#94a3b8',
        simBadgeBg: 'rgba(120,53,15,0.45)',
        simBadgeBorder: 'rgba(245,158,11,0.55)',
        simBadgeText: '#fcd34d',
        crosshair: 'rgba(226,232,240,0.38)',
        liveBeacon: '#22d3ee'
      }
    : {
        axis: '#64748b',
        grid: 'rgba(100,116,139,0.2)',
        stormGrid: 'rgba(225,29,72,0.26)',
        stormZone: 'rgba(225,29,72,0.06)',
        stormLabel: '#be123c',
        text: '#0f172a',
        muted: '#475569',
        speedLine: '#0891b2',
        speedFillTop: 'rgba(8,145,178,0.16)',
        speedFillBot: 'rgba(8,145,178,0.01)',
        bzLine: '#7c3aed',
        bzSouthFill: 'rgba(225,29,72,0.16)',
        bandRibbon: 'rgba(71,85,105,0.12)',
        tooltipBg: 'rgba(255,255,255,0.96)',
        tooltipBorder: 'rgba(148,163,184,0.7)',
        tooltipText: '#0f172a',
        tooltipSub: '#475569',
        simBadgeBg: 'rgba(254,243,199,0.95)',
        simBadgeBorder: 'rgba(217,119,6,0.55)',
        simBadgeText: '#92400e',
        crosshair: 'rgba(15,23,42,0.32)',
        liveBeacon: '#0891b2'
      };

const FONT = '10px "JetBrains Mono", ui-monospace, monospace';
const FONT_BOLD = '600 10px "JetBrains Mono", ui-monospace, monospace';

interface ScratchBuffers {
  xs: Float32Array;
  ys: Float32Array;
}

function ensureScratch(buf: ScratchBuffers, needed: number): ScratchBuffers {
  if (buf.xs.length < needed) {
    const cap = Math.max(needed, buf.xs.length * 2, 160);
    buf.xs = new Float32Array(cap);
    buf.ys = new Float32Array(cap);
  }
  return buf;
}

interface AnimState {
  kpBars: Float32Array;
  windPrimed: boolean;
  sMin: number;
  sMax: number;
  bAbs: number;
  hoverAlpha: number;
}

interface PointerPos {
  x: number;
  y: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawTooltipBox(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  anchorX: number,
  anchorY: number,
  lines: string[],
  p: Palette,
  alpha = 1
) {
  if (lines.length === 0 || alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = FONT;
  const padX = 8;
  const padY = 6;
  const lineH = 13;
  let maxW = 0;
  for (let i = 0; i < lines.length; i++) {
    const mw = ctx.measureText(lines[i]).width;
    if (mw > maxW) maxW = mw;
  }
  const boxW = Math.min(w - 16, Math.ceil(maxW + padX * 2));
  const boxH = padY * 2 + lines.length * lineH;

  let bx = anchorX + 10;
  if (bx + boxW > w - 8) bx = anchorX - boxW - 10;
  bx = Math.max(8, Math.min(w - boxW - 8, bx));

  let by = anchorY - boxH - 8;
  if (by < 8) by = anchorY + 12;
  by = Math.max(8, Math.min(h - boxH - 8, by));

  drawRoundedRect(ctx, bx, by, boxW, boxH, 6);
  ctx.fillStyle = p.tooltipBg;
  ctx.fill();
  ctx.strokeStyle = p.tooltipBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (let i = 0; i < lines.length; i++) {
    ctx.font = i === 0 ? FONT_BOLD : FONT;
    ctx.fillStyle = i === 0 ? p.tooltipText : p.tooltipSub;
    ctx.fillText(lines[i], bx + padX, by + padY + i * lineH, boxW - padX * 2);
  }
  ctx.restore();
}

function drawEmptyState(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: Palette,
  msg: string
) {
  ctx.save();
  ctx.fillStyle = p.muted;
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fillWrappedCentered(ctx, msg, w / 2, h / 2, Math.max(40, w - 24));
  ctx.restore();
}

function drawSimPill(
  ctx: CanvasRenderingContext2D,
  w: number,
  p: Palette,
  label: string
): number {
  ctx.save();
  ctx.font = FONT_BOLD;
  const textW = ctx.measureText(label).width;
  const pillW = Math.ceil(textW + 12);
  const pillH = 15;
  const x = w - pillW - 6;
  const y = 2;
  drawRoundedRect(ctx, x, y, pillW, pillH, 4);
  ctx.fillStyle = p.simBadgeBg;
  ctx.fill();
  ctx.strokeStyle = p.simBadgeBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = p.simBadgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + pillW / 2, y + pillH / 2 + 0.5);
  ctx.restore();
  return pillW + 14;
}

function drawKpView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dt: number,
  elapsed: number,
  p: Palette,
  dark: boolean,
  cache: KpPlotCache,
  anim: AnimState,
  pointer: PointerPos | null,
  lens: 'INTUITIVE' | 'CLASSICAL',
  reservedTopRightPx: number
) {
  const plain = lens === 'INTUITIVE';
  const pts = cache.points;
  if (pts.length === 0) {
    drawEmptyState(
      ctx,
      w,
      h,
      p,
      plain
        ? 'No magnetic activity history yet'
        : 'No Kp history available yet'
    );
    return;
  }

  // Smoothly glide animated bar heights on data / scenario change
  if (anim.kpBars.length !== pts.length) {
    const next = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      next[i] = anim.kpBars.length > 0 ? anim.kpBars[Math.min(i, anim.kpBars.length - 1)] : pts[i].kp * 0.15;
    }
    anim.kpBars = next;
  }
  for (let i = 0; i < pts.length; i++) {
    anim.kpBars[i] = glide(anim.kpBars[i], pts[i].kp, 11, dt);
  }

  const L = 30;
  const R = 38;
  const T = 20;
  const B = 24;
  const pw = Math.max(20, w - L - R);
  const ph = Math.max(20, h - T - B);
  const span = Math.max(1, cache.t1 - cache.t0);
  const x = (t: number) => L + ((t - cache.t0) / span) * pw;
  const y = (kp: number) => T + ph - (Math.max(0, Math.min(9, kp)) / 9) * ph;

  // Compact panel title (clears top-right sim badge cleanly)
  ctx.font = FONT;
  ctx.fillStyle = p.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const kpTitle =
    w < 430
      ? plain
        ? 'Magnetic activity (0-9)'
        : 'Planetary Kp (0-9)'
      : plain
        ? 'Earth magnetic activity: past 7 days + 3-day outlook'
        : 'NOAA SWPC Planetary Kp (7d observed + 3d forecast)';
  ctx.fillText(kpTitle, L, 4, Math.max(40, w - L - reservedTopRightPx - 8));

  // Storm region soft highlight (Kp >= 5)
  ctx.fillStyle = p.stormZone;
  ctx.fillRect(L, y(9), pw, y(5) - y(9));

  // G-scale grid lines
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  for (let k = 0; k <= 9; k++) {
    ctx.strokeStyle = k >= 5 ? p.stormGrid : p.grid;
    ctx.lineWidth = k === 5 ? 1.15 : 1;
    ctx.setLineDash(k === 5 ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(L, y(k));
    ctx.lineTo(L + pw, y(k));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    if (k % 3 === 0) ctx.fillText(String(k), L - 6, y(k));
    if (k >= 5 && k <= 9) {
      ctx.textAlign = 'left';
      ctx.fillStyle = p.stormLabel;
      const labelY = k === 9 ? y(9) : (y(k) + y(k + 1)) / 2;
      ctx.fillText(plain ? (k === 5 ? 'storm' : '') : `G${k - 4}`, L + pw + 6, labelY);
    }
  }

  // Hover hit-test
  const bw = Math.max(1.5, pw / Math.max(1, span / (3 * 3600000)) - 1.5);
  let hoverIdx = -1;
  if (
    pointer &&
    pointer.x >= L &&
    pointer.x <= L + pw &&
    pointer.y >= T &&
    pointer.y <= T + ph
  ) {
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const cx = x(pts[i].t) + 0.75 + bw / 2;
      const d = Math.abs(pointer.x - cx);
      if (d < bestDist) {
        bestDist = d;
        hoverIdx = i;
      }
    }
    if (bestDist > Math.max(14, bw * 1.6)) hoverIdx = -1;
  }

  // Bars
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    const kpVal = anim.kpBars[i];
    const bx = x(pt.t) + 0.75;
    const by = y(kpVal);
    const barH = Math.max(1, T + ph - by);
    const col = kpColorFor(pt.kp, dark);
    const isHovered = i === hoverIdx;

    ctx.save();
    ctx.globalAlpha = isHovered
      ? 1
      : pt.kind === 'predicted'
        ? 0.34
        : pt.kind === 'estimated'
          ? 0.68
          : 0.88;
    ctx.fillStyle = col;
    ctx.fillRect(bx, by, bw, barH);
    ctx.restore();

    if (pt.kind === 'predicted' || isHovered) {
      ctx.strokeStyle = isHovered ? p.text : col;
      ctx.lineWidth = isHovered ? 1.4 : 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, Math.max(0, bw - 1), Math.max(0, barH - 1));
    }
  }

  // Now marker with gentle 60 fps pulse
  const now = Date.now();
  if (now > cache.t0 && now < cache.t1) {
    const nx = x(now);
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.5);
    ctx.save();
    ctx.strokeStyle = p.text;
    ctx.globalAlpha = 0.45 + 0.15 * pulse;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(nx, T);
    ctx.lineTo(nx, T + ph);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.liveBeacon;
    ctx.globalAlpha = 0.7 + 0.3 * pulse;
    ctx.beginPath();
    ctx.arc(nx, T + 3, 2.4 + pulse * 0.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.9;
    ctx.fillStyle = p.text;
    const labelRight = nx + 30 < L + pw;
    ctx.textAlign = labelRight ? 'left' : 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('now', labelRight ? nx + 5 : nx - 5, T + 1);
    ctx.restore();
  }

  // Day labels
  ctx.fillStyle = p.muted;
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const dayMs = 86400000;
  let lastLabelX = -100;
  for (let d = Math.ceil(cache.t0 / dayMs) * dayMs; d < cache.t1; d += dayMs) {
    const lx = x(d);
    if (lx - lastLabelX < 42 || lx < L + 16 || lx > L + pw - 16) continue;
    lastLabelX = lx;
    ctx.fillText(
      new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      lx,
      T + ph + 6
    );
  }

  // Floating hover tooltip
  if (hoverIdx >= 0 && pointer) {
    const pt = pts[hoverIdx];
    const g = pt.kp >= 9 ? 5 : pt.kp >= 8 ? 4 : pt.kp >= 7 ? 3 : pt.kp >= 6 ? 2 : pt.kp >= 5 ? 1 : 0;
    const when = new Date(pt.t).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
    const kindWord = plain
      ? pt.kind === 'predicted'
        ? 'forecast'
        : pt.kind === 'estimated'
          ? 'best guess'
          : 'measured'
      : pt.kind;
    drawTooltipBox(
      ctx,
      w,
      h,
      x(pt.t) + bw / 2,
      y(pt.kp),
      [
        plain ? `Activity ${pt.kp.toFixed(1)} / 9${g > 0 ? ' (Storm)' : ''}` : `Kp ${pt.kp.toFixed(1)}${g > 0 ? ` · G${g}` : ''}`,
        `${when} · ${kindWord}`
      ],
      p,
      anim.hoverAlpha
    );
  }
}

function traceSmoothSegments(
  ctx: CanvasRenderingContext2D,
  segments: readonly ContiguousSegment[],
  xFn: (t: number) => number,
  yFn: (v: number) => number,
  scratch: ScratchBuffers,
  color: string,
  fillGrad?: CanvasGradient | null,
  fillBaseY?: number
) {
  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    const n = seg.ts.length;
    if (n === 0) continue;
    ensureScratch(scratch, n);
    for (let i = 0; i < n; i++) {
      scratch.xs[i] = xFn(seg.ts[i]);
      scratch.ys[i] = yFn(seg.vs[i]);
    }
    if (n === 1) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(scratch.xs[0], scratch.ys[0], 2.2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    if (fillGrad && fillBaseY !== undefined) {
      ctx.beginPath();
      traceMonotoneSpline(ctx, scratch.xs, scratch.ys, n, false);
      ctx.lineTo(scratch.xs[n - 1], fillBaseY);
      ctx.lineTo(scratch.xs[0], fillBaseY);
      ctx.closePath();
      ctx.fillStyle = fillGrad;
      ctx.fill();
    }

    ctx.beginPath();
    traceMonotoneSpline(ctx, scratch.xs, scratch.ys, n, false);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.85;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

function drawWindView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dt: number,
  elapsed: number,
  p: Palette,
  cache: WindPlotCache,
  anim: AnimState,
  scratch: ScratchBuffers,
  pointer: PointerPos | null,
  lens: 'INTUITIVE' | 'CLASSICAL',
  reservedTopRightPx: number
) {
  const plain = lens === 'INTUITIVE';
  const pts = cache.points;
  if (pts.length < 2) {
    drawEmptyState(
      ctx,
      w,
      h,
      p,
      plain
        ? 'No live solar wind data yet'
        : 'No real-time L1 solar wind telemetry available yet'
    );
    return;
  }

  // Smooth Y-axis glide on scenario/data changes
  if (!anim.windPrimed) {
    anim.sMin = cache.sMin;
    anim.sMax = cache.sMax;
    anim.bAbs = cache.bAbs;
    anim.windPrimed = true;
  } else {
    anim.sMin = glide(anim.sMin, cache.sMin, 8, dt);
    anim.sMax = glide(anim.sMax, cache.sMax, 8, dt);
    anim.bAbs = glide(anim.bAbs, cache.bAbs, 8, dt);
  }

  const L = 42;
  const R = 12;
  const T = 20;
  const B = 22;
  const gap = 22;
  const pw = Math.max(20, w - L - R);
  const panelH = Math.max(24, (h - T - B - gap) / 2);
  const span = Math.max(1, cache.t1 - cache.t0);
  const x = (t: number) => L + ((t - cache.t0) / span) * pw;
  const ys = (v: number) =>
    T + panelH - ((v - anim.sMin) / Math.max(1, anim.sMax - anim.sMin)) * panelH;
  const T2 = T + panelH + gap;
  const bAbsSafe = Math.max(5, anim.bAbs);
  const yb = (v: number) => T2 + panelH / 2 - (v / bAbsSafe) * (panelH / 2);

  ctx.font = FONT;

  // --- Speed Panel ---
  const speedTicks = [anim.sMin, (anim.sMin + anim.sMax) / 2, anim.sMax];
  for (let i = 0; i < speedTicks.length; i++) {
    const v = speedTicks[i];
    const py = ys(v);
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(L, py);
    ctx.lineTo(L + pw, py);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(v)), L - 6, py);
  }

  ctx.fillStyle = p.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const speedTitle =
    w < 440
      ? plain
        ? 'Solar wind (km/s)'
        : 'Wind speed (km/s)'
      : plain
        ? 'How fast the solar wind is blowing (km per second)'
        : 'L1 solar wind speed (km/s)';
  ctx.fillText(speedTitle, L, 4, Math.max(40, w - L - reservedTopRightPx - 8));

  const speedGrad = ctx.createLinearGradient(0, T, 0, T + panelH);
  speedGrad.addColorStop(0, p.speedFillTop);
  speedGrad.addColorStop(1, p.speedFillBot);
  traceSmoothSegments(
    ctx,
    cache.speedSegments,
    x,
    ys,
    scratch,
    p.speedLine,
    speedGrad,
    T + panelH
  );

  // --- IMF Bz Panel ---
  const zeroY = yb(0);

  // Smooth southward (Bz < 0) shaded area clipped strictly below Bz=0 per contiguous segment
  ctx.save();
  ctx.beginPath();
  ctx.rect(L, zeroY, pw, T2 + panelH - zeroY);
  ctx.clip();
  for (let s = 0; s < cache.bzSegments.length; s++) {
    const seg = cache.bzSegments[s];
    const n = seg.ts.length;
    if (n < 2) continue;
    ensureScratch(scratch, n);
    for (let i = 0; i < n; i++) {
      scratch.xs[i] = x(seg.ts[i]);
      scratch.ys[i] = yb(seg.vs[i]);
    }
    ctx.beginPath();
    traceMonotoneSpline(ctx, scratch.xs, scratch.ys, n, false);
    ctx.lineTo(scratch.xs[n - 1], zeroY);
    ctx.lineTo(scratch.xs[0], zeroY);
    ctx.closePath();
    ctx.fillStyle = p.bzSouthFill;
    ctx.fill();
  }
  ctx.restore();

  const bzTicks = [-bAbsSafe, 0, bAbsSafe];
  for (let i = 0; i < bzTicks.length; i++) {
    const v = bzTicks[i];
    const py = yb(v);
    ctx.strokeStyle = v === 0 ? p.axis : p.grid;
    ctx.lineWidth = v === 0 ? 1.15 : 1;
    ctx.beginPath();
    ctx.moveTo(L, py);
    ctx.lineTo(L + pw, py);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const rounded = Math.round(v);
    ctx.fillText(`${rounded > 0 ? '+' : ''}${rounded}`, L - 6, py);
  }

  ctx.fillStyle = p.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  const bzTitle =
    w < 460
      ? plain
        ? 'Sun field · red = south'
        : 'IMF Bz (nT) · red = south'
      : plain
        ? 'Solar magnetic field · red = pointing south (lets energy in)'
        : 'IMF Bz (nT) · shaded = southward coupling';
  ctx.fillText(bzTitle, L, T2 - 4, Math.max(40, pw));

  traceSmoothSegments(ctx, cache.bzSegments, x, yb, scratch, p.bzLine);

  // Subtle live pulsing endpoints on the newest valid samples
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.6);
  if (cache.latestSpeedIdx >= 0) {
    const lp = pts[cache.latestSpeedIdx];
    if (lp.speed !== null) {
      const lx = x(lp.t);
      const ly = ys(lp.speed);
      ctx.save();
      ctx.fillStyle = p.speedLine;
      ctx.globalAlpha = 0.25 + 0.25 * pulse;
      ctx.beginPath();
      ctx.arc(lx, ly, 4.5 + pulse * 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(lx, ly, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  if (cache.latestBzIdx >= 0) {
    const lp = pts[cache.latestBzIdx];
    if (lp.bz !== null) {
      const lx = x(lp.t);
      const ly = yb(lp.bz);
      const dotCol = lp.bz < 0 ? '#f43f5e' : p.bzLine;
      ctx.save();
      ctx.fillStyle = dotCol;
      ctx.globalAlpha = 0.25 + 0.25 * pulse;
      ctx.beginPath();
      ctx.arc(lx, ly, 4.5 + pulse * 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(lx, ly, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Time labels
  ctx.fillStyle = p.muted;
  ctx.textBaseline = 'top';
  const fmt = (t: number) =>
    new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  ctx.textAlign = 'left';
  ctx.fillText(fmt(cache.t0), L, h - B + 6);
  if (pw > 180) {
    ctx.textAlign = 'center';
    ctx.fillText(fmt((cache.t0 + cache.t1) / 2), L + pw / 2, h - B + 6);
  }
  ctx.textAlign = 'right';
  ctx.fillText(fmt(cache.t1), L + pw, h - B + 6);

  // Hover crosshair across both panels
  if (
    pointer &&
    pointer.x >= L &&
    pointer.x <= L + pw &&
    pointer.y >= T &&
    pointer.y <= T2 + panelH
  ) {
    const hoverT = cache.t0 + ((pointer.x - L) / pw) * span;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const diff = Math.abs(pts[i].t - hoverT);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    const hp = pts[bestIdx];
    const hx = x(hp.t);
    ctx.save();
    ctx.strokeStyle = p.crosshair;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, T);
    ctx.lineTo(hx, T + panelH);
    ctx.moveTo(hx, T2);
    ctx.lineTo(hx, T2 + panelH);
    ctx.stroke();
    ctx.setLineDash([]);

    if (hp.speed !== null) {
      ctx.fillStyle = p.speedLine;
      ctx.beginPath();
      ctx.arc(hx, ys(hp.speed), 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (hp.bz !== null) {
      ctx.fillStyle = hp.bz < 0 ? '#f43f5e' : p.bzLine;
      ctx.beginPath();
      ctx.arc(hx, yb(hp.bz), 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const lines = [
      fmt(hp.t),
      hp.speed !== null
        ? `${plain ? 'Wind' : 'Speed'} ${hp.speed} km/s${hp.density !== null ? ` · ${hp.density} p/cm3` : ''}`
        : `${plain ? 'Wind' : 'Speed'} gap`,
      hp.bz !== null
        ? `${plain ? 'Field' : 'IMF Bz'} ${hp.bz > 0 ? '+' : ''}${hp.bz.toFixed(1)} nT${hp.bt !== null && !plain ? ` · Bt ${hp.bt.toFixed(1)}` : ''}`
        : `${plain ? 'Field' : 'IMF Bz'} gap`
    ];
    drawTooltipBox(ctx, w, h, hx, pointer.y, lines, p, anim.hoverAlpha);
  }
}

function drawHrvView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  elapsed: number,
  p: Palette,
  dark: boolean,
  cache: HrvPlotCache,
  anim: AnimState,
  pointer: PointerPos | null,
  lens: 'INTUITIVE' | 'CLASSICAL',
  liveHrvPoint?: LiveHrvMarker | null
) {
  const plain = lens === 'INTUITIVE';
  if (cache.points.length === 0 && !liveHrvPoint) {
    drawEmptyState(
      ctx,
      w,
      h,
      p,
      plain
        ? 'Save a few real-sensor readings across calm and stormy days to compare'
        : 'Log real-hardware sessions across quiet and storm days to compare personal HRV vs Kp'
    );
    return;
  }

  const L = 34;
  const R = 12;
  const T = 22;
  const B = 24;
  const pw = Math.max(20, w - L - R);
  const ph = Math.max(20, h - T - B);
  const x = (kp: number) => L + (Math.max(0, Math.min(9, kp)) / 9) * pw;
  const y = (c: number) => T + ph - (Math.max(0, Math.min(100, c)) / 100) * ph;

  ctx.font = FONT;

  // Storm region (Kp >= 5)
  ctx.fillStyle = p.stormZone;
  ctx.fillRect(x(5), T, x(9) - x(5), ph);

  // Horizontal grid
  const yTicks = [0, 25, 50, 75, 100];
  for (let i = 0; i < yTicks.length; i++) {
    const c = yTicks[i];
    const py = y(c);
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(L, py);
    ctx.lineTo(L + pw, py);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(c), L - 6, py);
  }

  // X axis labels
  ctx.fillStyle = p.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let k = 0; k <= 9; k += 1) {
    ctx.fillText(String(k), x(k), T + ph + 6);
  }

  // Band means & +/-1 SD ribbons (strictly require n >= 3 per band)
  const spans: Record<string, [number, number]> = {
    Quiet: [0, 4],
    Active: [4, 5],
    Storm: [5, 9]
  };
  for (let i = 0; i < cache.bandStats.length; i++) {
    const s = cache.bandStats[i];
    if (!s.comparable || s.coherenceMean === null) continue;
    const spanBounds = spans[s.label];
    if (!spanBounds) continue;
    const [a, b] = spanBounds;
    const xa = x(a) + 2;
    const xb = x(b) - 2;

    if (s.coherenceSd !== null && s.coherenceSd > 0) {
      const yHi = y(Math.min(100, s.coherenceMean + s.coherenceSd));
      const yLo = y(Math.max(0, s.coherenceMean - s.coherenceSd));
      ctx.fillStyle = p.bandRibbon;
      ctx.fillRect(xa, yHi, Math.max(0, xb - xa), Math.max(1, yLo - yHi));
    }

    ctx.save();
    ctx.strokeStyle = p.text;
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xa, y(s.coherenceMean));
    ctx.lineTo(xb, y(s.coherenceMean));
    ctx.stroke();
    ctx.restore();
  }

  // Find hovered scatter point
  let hoverIdx = -1;
  if (pointer) {
    let bestD2 = 14 * 14;
    for (let i = 0; i < cache.points.length; i++) {
      const pt = cache.points[i];
      const dx = x(pt.clampedKp) - pointer.x;
      const dy = y(pt.coherence) - pointer.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        hoverIdx = i;
      }
    }
  }

  // Scatter points
  for (let i = 0; i < cache.points.length; i++) {
    const pt = cache.points[i];
    const px = x(pt.clampedKp);
    const py = y(pt.coherence);
    const col = kpColorFor(pt.entry.kp, dark);
    const isHov = i === hoverIdx;
    ctx.save();
    ctx.fillStyle = col;
    ctx.globalAlpha = isHov ? 1 : 0.78;
    ctx.beginPath();
    ctx.arc(px, py, isHov ? 4.8 : 3.2, 0, Math.PI * 2);
    ctx.fill();
    if (isHov) {
      ctx.strokeStyle = p.text;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Optional live real-hardware HRV point (strictly omitted in sim/offline/noisy/warmup)
  if (liveHrvPoint) {
    const lx = x(liveHrvPoint.kp);
    const ly = y(liveHrvPoint.coherence);
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.8);
    ctx.save();
    ctx.strokeStyle = p.liveBeacon;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.35 + 0.4 * pulse;
    ctx.beginPath();
    ctx.arc(lx, ly, 6.5 + pulse * 2.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.liveBeacon;
    ctx.beginPath();
    ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.text;
    ctx.font = FONT_BOLD;
    const alignRight = lx + 34 > L + pw;
    ctx.textAlign = alignRight ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Now', alignRight ? lx - 9 : lx + 9, ly);
    ctx.restore();
  }

  // Title (width-aware so it never clips)
  ctx.fillStyle = p.text;
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const title =
    w < 430
      ? plain
        ? 'Calm (0-100) vs activity (0-9)'
        : 'Coherence vs Kp (line = mean)'
      : plain
        ? 'Your calm score (0-100) vs magnetic activity (0-9) · line = average'
        : 'Logged HRV coherence (0-100) vs Kp · line = band mean +/- 1 SD';
  ctx.fillText(title, L, 4, Math.max(40, pw));

  // Hover tooltip
  if (hoverIdx >= 0) {
    const pt = cache.points[hoverIdx];
    const e = pt.entry;
    const when = new Date(e.t).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
    const lines = [
      `${when} · ${plain ? 'Activity' : 'Kp'} ${e.kp.toFixed(1)}`,
      `${plain ? 'Calm' : 'Coherence'} ${e.coherence}%${e.rmssd !== null ? ` · RMSSD ${e.rmssd} ms` : ''}${e.bz !== null && !plain ? ` · Bz ${e.bz} nT` : ''}`
    ];
    if (e.note) {
      lines.push(`Note: ${e.note.slice(0, 40)}`);
    }
    drawTooltipBox(ctx, w, h, x(pt.clampedKp), y(pt.coherence), lines, p, anim.hoverAlpha);
  }
}

export const SpaceWeatherObservatory: React.FC<Props> = ({
  view,
  kpHistory,
  windTrend,
  journal,
  isDarkMode,
  isMinimized,
  isPowered,
  simulated,
  plain = false,
  lens: lensProp,
  liveHrvPoint = null,
  heightClass = 'h-56'
}) => {
  const isPlain = lensProp ? lensProp === 'INTUITIVE' : plain;
  const effectiveLens: 'INTUITIVE' | 'CLASSICAL' = isPlain ? 'INTUITIVE' : 'CLASSICAL';

  // Precompute all DSP/bounds/segments/jitter outside the 60 fps canvas loop
  const kpCache = useMemo(() => buildKpPlotCache(kpHistory), [kpHistory]);
  const windCache = useMemo(() => buildWindPlotCache(windTrend), [windTrend]);
  const hrvCache = useMemo(() => buildHrvPlotCache(journal), [journal]);

  const animRef = useRef<AnimState>({
    kpBars: new Float32Array(0),
    windPrimed: false,
    sMin: 300,
    sMax: 600,
    bAbs: 5,
    hoverAlpha: 0
  });
  const scratchRef = useRef<ScratchBuffers>({
    xs: new Float32Array(160),
    ys: new Float32Array(160)
  });
  const pointerRef = useRef<PointerPos | null>(null);

  // Empty-buffer reset so stale bars/ranges never linger when inputs clear to []
  useEffect(() => {
    if (kpHistory.length === 0) {
      animRef.current.kpBars = new Float32Array(0);
    }
  }, [kpHistory.length]);

  useEffect(() => {
    if (windTrend.length < 2) {
      animRef.current.windPrimed = false;
    }
  }, [windTrend.length]);

  useEffect(() => {
    pointerRef.current = null;
  }, [view]);

  const onDraw = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const p = makePalette(isDarkMode);
      const anim = animRef.current;
      const pointer = pointerRef.current;
      anim.hoverAlpha = glide(anim.hoverAlpha, pointer ? 1 : 0, 14, dt);

      const showSimBadge = simulated && view !== 'HRV';
      const reservedTopRightPx = showSimBadge
        ? drawSimPill(ctx, width, p, isPlain ? 'PRETEND DATA' : 'SIMULATED')
        : 0;

      if (view === 'KP') {
        drawKpView(
          ctx,
          width,
          height,
          dt,
          elapsed,
          p,
          isDarkMode,
          kpCache,
          anim,
          pointer,
          effectiveLens,
          reservedTopRightPx
        );
      } else if (view === 'WIND') {
        drawWindView(
          ctx,
          width,
          height,
          dt,
          elapsed,
          p,
          windCache,
          anim,
          scratchRef.current,
          pointer,
          effectiveLens,
          reservedTopRightPx
        );
      } else {
        drawHrvView(
          ctx,
          width,
          height,
          elapsed,
          p,
          isDarkMode,
          hrvCache,
          anim,
          pointer,
          effectiveLens,
          liveHrvPoint
        );
      }

      // Redraw simulation badge on top so curves/bars never paint over it
      if (showSimBadge) {
        drawSimPill(ctx, width, p, isPlain ? 'PRETEND DATA' : 'SIMULATED');
      }
    },
    [
      view,
      kpCache,
      windCache,
      hrvCache,
      isDarkMode,
      simulated,
      isPlain,
      effectiveLens,
      liveHrvPoint
    ]
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    pointerRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }, []);

  const handlePointerLeave = useCallback(() => {
    pointerRef.current = null;
  }, []);

  return (
    <div
      className={`w-full ${heightClass} select-none cursor-crosshair`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
    >
      <CanvasStage
        onDraw={onDraw}
        mode="continuous"
        maxFps={60}
        isMinimized={isMinimized}
        isPowered={isPowered}
        ariaLabel={
          isPlain
            ? 'Space weather chart'
            : view === 'KP'
              ? 'Seven-day planetary Kp history with three-day NOAA forecast'
              : view === 'WIND'
                ? 'Two-hour L1 solar wind speed and IMF Bz trend'
                : 'Your logged HRV coherence plotted against planetary Kp'
        }
      />
    </div>
  );
};
