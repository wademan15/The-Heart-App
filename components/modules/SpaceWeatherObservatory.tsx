import React, { useCallback } from 'react';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { KpPoint, SolarWindPoint } from '../../services/spaceWeather';
import { GeoHrvEntry, summarizeByKpBand } from '../../services/spaceWeatherJournal';

export type ObservatoryView = 'KP' | 'WIND' | 'HRV';

interface Props {
  view: ObservatoryView;
  kpHistory: KpPoint[];
  windTrend: SolarWindPoint[];
  journal: GeoHrvEntry[];
  isDarkMode: boolean;
  isMinimized: boolean;
  isPowered: boolean;
  simulated: boolean;
  /** Intuitive lens: plain-language chart labels. */
  plain?: boolean;
}

export const kpColor = (kp: number) =>
  kp >= 5 ? '#f43f5e' : kp >= 4 ? '#f59e0b' : kp >= 3 ? '#eab308' : '#10b981';

interface Palette {
  axis: string;
  grid: string;
  text: string;
  muted: string;
}

const palette = (dark: boolean): Palette =>
  dark
    ? { axis: '#475569', grid: 'rgba(100,116,139,0.18)', text: '#cbd5e1', muted: '#64748b' }
    : { axis: '#94a3b8', grid: 'rgba(100,116,139,0.18)', text: '#334155', muted: '#64748b' };

const FONT = '10px "JetBrains Mono", ui-monospace, monospace';

function emptyState(ctx: CanvasRenderingContext2D, w: number, h: number, p: Palette, msg: string) {
  ctx.fillStyle = p.muted;
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(msg, w / 2, h / 2);
}

function drawKp(ctx: CanvasRenderingContext2D, w: number, h: number, p: Palette, pts: KpPoint[], plain = false) {
  if (pts.length === 0) return emptyState(ctx, w, h, p, plain ? 'No magnetic activity history yet' : 'No Kp history available yet');
  const L = 30, R = 34, T = 10, B = 22;
  const pw = w - L - R, ph = h - T - B;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t + 3 * 3600000;
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * pw;
  const y = (kp: number) => T + ph - (kp / 9) * ph;

  // G-scale bands
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  for (let k = 0; k <= 9; k++) {
    ctx.strokeStyle = k >= 5 ? 'rgba(244,63,94,0.22)' : p.grid;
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
      ctx.fillStyle = 'rgba(244,63,94,0.7)';
      ctx.fillText(plain ? (k === 5 ? 'storm' : '') : `G${k - 4}`, L + pw + 6, (y(k) + y(Math.min(9, k + 1))) / 2 + (k === 9 ? 6 : 0));
    }
  }

  // Bars
  const bw = Math.max(1, (pw / ((t1 - t0) / (3 * 3600000))) - 1.5);
  pts.forEach(pt => {
    const bx = x(pt.t) + 0.75;
    const by = y(pt.kp);
    const col = kpColor(pt.kp);
    ctx.globalAlpha = pt.kind === 'predicted' ? 0.35 : pt.kind === 'estimated' ? 0.65 : 0.9;
    ctx.fillStyle = col;
    ctx.fillRect(bx, by, bw, T + ph - by);
    ctx.globalAlpha = 1;
    if (pt.kind === 'predicted') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, Math.max(0, bw - 1), T + ph - by - 1);
    }
  });

  // Now marker
  const now = Date.now();
  if (now > t0 && now < t1) {
    ctx.strokeStyle = p.text;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(x(now), T);
    ctx.lineTo(x(now), T + ph);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.text;
    ctx.textAlign = 'left';
    ctx.fillText('now', x(now) + 3, T + 6);
  }

  // Day labels (UTC midnight → local date label)
  ctx.fillStyle = p.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const day = 86400000;
  let lastLabelX = -100;
  for (let d = Math.ceil(t0 / day) * day; d < t1; d += day) {
    const lx = x(d);
    if (lx - lastLabelX < 36) continue;
    lastLabelX = lx;
    ctx.fillText(new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), lx, T + ph + 6);
  }
}

function drawSeries(
  ctx: CanvasRenderingContext2D,
  pts: { t: number; v: number | null }[],
  x: (t: number) => number,
  y: (v: number) => number,
  color: string
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let pen = false;
  pts.forEach(pt => {
    if (pt.v === null) {
      pen = false;
      return;
    }
    if (!pen) ctx.moveTo(x(pt.t), y(pt.v));
    else ctx.lineTo(x(pt.t), y(pt.v));
    pen = true;
  });
  ctx.stroke();
}

function drawWind(ctx: CanvasRenderingContext2D, w: number, h: number, p: Palette, pts: SolarWindPoint[], plain = false) {
  if (pts.length < 2) return emptyState(ctx, w, h, p, 'No real-time solar wind data available yet');
  const L = 40, R = 10, T = 14, B = 20, gap = 16;
  const pw = w - L - R;
  const panelH = (h - T - B - gap) / 2;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * pw;
  ctx.font = FONT;

  // Speed panel
  const speeds = pts.map(q => q.speed).filter((v): v is number => v !== null);
  const sMin = speeds.length ? Math.floor((Math.min(...speeds) - 20) / 50) * 50 : 300;
  const sMax = speeds.length ? Math.ceil((Math.max(...speeds) + 20) / 50) * 50 : 600;
  const ys = (v: number) => T + panelH - ((v - sMin) / Math.max(1, sMax - sMin)) * panelH;
  ctx.strokeStyle = p.grid;
  [sMin, (sMin + sMax) / 2, sMax].forEach(v => {
    ctx.beginPath();
    ctx.moveTo(L, ys(v));
    ctx.lineTo(L + pw, ys(v));
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(v)), L - 6, ys(v));
  });
  ctx.fillStyle = p.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(plain ? 'How fast the solar wind is blowing (km per second)' : 'Solar wind speed (km/s)', L, T - 2);
  drawSeries(ctx, pts.map(q => ({ t: q.t, v: q.speed })), x, ys, '#06b6d4');

  // Bz panel
  const T2 = T + panelH + gap;
  const bzs = pts.map(q => q.bz).filter((v): v is number => v !== null);
  const bAbs = Math.max(5, Math.ceil(Math.max(...bzs.map(Math.abs), 0) / 5) * 5);
  const yb = (v: number) => T2 + panelH / 2 - (v / bAbs) * (panelH / 2);
  // Southward shading
  ctx.fillStyle = 'rgba(244,63,94,0.16)';
  ctx.beginPath();
  ctx.moveTo(x(t0), yb(0));
  pts.forEach(q => ctx.lineTo(x(q.t), yb(q.bz !== null && q.bz < 0 ? q.bz : 0)));
  ctx.lineTo(x(t1), yb(0));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = p.grid;
  [-bAbs, 0, bAbs].forEach(v => {
    ctx.strokeStyle = v === 0 ? p.axis : p.grid;
    ctx.beginPath();
    ctx.moveTo(L, yb(v));
    ctx.lineTo(L + pw, yb(v));
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${v > 0 ? '+' : ''}${v}`, L - 6, yb(v));
  });
  ctx.fillStyle = p.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(plain ? 'Solar magnetic field direction · red = pointing south (lets energy in)' : 'IMF Bz (nT) · shaded = southward', L, T2 - 2);
  drawSeries(ctx, pts.map(q => ({ t: q.t, v: q.bz })), x, yb, '#a78bfa');

  // Time labels
  ctx.fillStyle = p.muted;
  ctx.textBaseline = 'top';
  const fmt = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  ctx.textAlign = 'left';
  ctx.fillText(fmt(t0), L, h - B + 6);
  ctx.textAlign = 'right';
  ctx.fillText(fmt(t1), L + pw, h - B + 6);
}

function drawHrv(ctx: CanvasRenderingContext2D, w: number, h: number, p: Palette, entries: GeoHrvEntry[], plain = false) {
  if (entries.length === 0) {
    return emptyState(ctx, w, h, p, plain ? 'Save a few readings on different days to compare calm days with storm days' : 'Log a few readings on different days to compare quiet vs storm');
  }
  const L = 34, R = 10, T = 22, B = 22;
  const pw = w - L - R, ph = h - T - B;
  const x = (kp: number) => L + (kp / 9) * pw;
  const y = (c: number) => T + ph - (Math.max(0, Math.min(100, c)) / 100) * ph;
  ctx.font = FONT;

  // Storm region
  ctx.fillStyle = 'rgba(244,63,94,0.07)';
  ctx.fillRect(x(5), T, x(9) - x(5), ph);
  ctx.strokeStyle = p.grid;
  [0, 25, 50, 75, 100].forEach(c => {
    ctx.beginPath();
    ctx.moveTo(L, y(c));
    ctx.lineTo(L + pw, y(c));
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(c), L - 6, y(c));
  });
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let k = 0; k <= 9; k += 1) ctx.fillText(String(k), x(k), T + ph + 6);

  // Points (deterministic horizontal jitter by id so the plot never shifts)
  entries.forEach(e => {
    let hsh = 0;
    for (let i = 0; i < e.id.length; i++) hsh = (hsh * 31 + e.id.charCodeAt(i)) | 0;
    const jitter = ((hsh % 100) / 100) * 0.25;
    ctx.fillStyle = kpColor(e.kp);
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(x(Math.min(9, e.kp + jitter)), y(e.coherence), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });

  // Band means
  const stats = summarizeByKpBand(entries);
  const spans: Record<string, [number, number]> = { Quiet: [0, 4], Active: [4, 5], Storm: [5, 9] };
  stats.forEach(s => {
    if (s.coherenceMean === null) return;
    const [a, b] = spans[s.label];
    ctx.strokeStyle = p.text;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x(a) + 2, y(s.coherenceMean));
    ctx.lineTo(x(b) - 2, y(s.coherenceMean));
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
  });

  ctx.fillStyle = p.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(plain ? 'Your calm score (0–100) vs magnetic activity (0–9) · line = average' : 'Your coherence (0–100) vs Kp · line = band average', L, T - 6);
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
  plain = false
}) => {
  const onDraw = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const p = palette(isDarkMode);
      if (view === 'KP') drawKp(ctx, width, height, p, kpHistory, plain);
      else if (view === 'WIND') drawWind(ctx, width, height, p, windTrend, plain);
      else drawHrv(ctx, width, height, p, journal, plain);
      if (simulated && view !== 'HRV') {
        ctx.font = FONT;
        ctx.fillStyle = 'rgba(245,158,11,0.85)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(plain ? 'PRETEND DATA' : 'SIMULATED', width - 8, 2);
      }
    },
    [view, kpHistory, windTrend, journal, isDarkMode, simulated, plain]
  );

  return (
    <div className="w-full h-56">
      {/* Static content: a low frame cap keeps it redrawn after resizes without any visible motion. */}
      <CanvasStage
        onDraw={onDraw}
        mode="continuous"
        maxFps={4}
        isMinimized={isMinimized}
        isPowered={isPowered}
        ariaLabel={
          plain
            ? 'Space weather chart'
            : view === 'KP'
            ? 'Seven-day planetary Kp history with three-day forecast'
            : view === 'WIND'
              ? 'Two-hour solar wind speed and IMF Bz trend'
              : 'Your logged coherence plotted against Kp'
        }
      />
    </div>
  );
};
