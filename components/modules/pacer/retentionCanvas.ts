import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { RetentionProgress } from '../../../services/retentionDsp';
import type { RetentionChartData } from './useRetentionLab';

const MONO = '500 10px "IBM Plex Mono", ui-monospace, monospace';
const PAD = { left: 30, right: 10, top: 14, bottom: 18 };
/** A break in the beats longer than this is drawn as a gap. */
const GAP_MS = 5000;

const inks = (dark: boolean) => ({
  text: dark ? '#94a3b8' : '#475569',
  grid: dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)',
  heart: dark ? '#2dd4bf' : '#0d9488',
  hold: dark ? 'rgba(168,85,247,0.18)' : 'rgba(126,34,206,0.10)',
  low: dark ? '#c4b5fd' : '#7c3aed',
  drop: dark ? '#c4b5fd' : '#7c3aed'
});

function drawAxis(ctx: CanvasRenderingContext2D, width: number, lo: number, hi: number, y: (v: number) => number, dark: boolean) {
  const ink = inks(dark);
  ctx.font = MONO;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (const v of [lo, (lo + hi) / 2, hi]) {
    ctx.strokeStyle = ink.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD.left, y(v));
    ctx.lineTo(width - PAD.right, y(v));
    ctx.stroke();
    ctx.fillStyle = ink.text;
    ctx.fillText(String(Math.round(v)), PAD.left - 5, y(v));
  }
}

/** Heart-rate line across the session: holds shaded, lowest points marked. */
export function drawRetentionSession({ ctx, width, height }: CanvasDrawContext, d: RetentionChartData, dark: boolean) {
  const ink = inks(dark);
  ctx.clearRect(0, 0, width, height);
  if (d.points.length < 2) return;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of d.points) {
    lo = Math.min(lo, p.hr);
    hi = Math.max(hi, p.hr);
  }
  lo = Math.floor((lo - 4) / 10) * 10;
  hi = Math.ceil((hi + 4) / 10) * 10;
  const bottom = height - PAD.bottom;
  const x = (t: number) => PAD.left + ((t - d.startMs) / (d.endMs - d.startMs)) * (width - PAD.left - PAD.right);
  const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - PAD.top);

  ctx.fillStyle = ink.hold;
  for (const h of d.holds) ctx.fillRect(x(h.startMs), PAD.top, Math.max(1, x(h.endMs) - x(h.startMs)), bottom - PAD.top);
  drawAxis(ctx, width, lo, hi, y, dark);

  ctx.strokeStyle = ink.heart;
  ctx.lineWidth = 1.75;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  d.points.forEach((p, i) => {
    if (i === 0 || p.t - d.points[i - 1].t > GAP_MS) ctx.moveTo(x(p.t), y(p.hr));
    else ctx.lineTo(x(p.t), y(p.hr));
  });
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  let lastLabelX = -Infinity;
  for (const h of d.holds) {
    if (!h.lowest) continue;
    const px = x(h.lowest.t);
    const py = y(h.lowest.hr);
    ctx.fillStyle = ink.low;
    ctx.beginPath();
    ctx.arc(px, py, 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (px - lastLabelX > 22) {
      ctx.fillText(String(Math.round(h.lowest.hr)), px, Math.min(bottom - 3, py + 14));
      lastLabelX = px;
    }
  }

  const minutes = (d.endMs - d.startMs) / 60000;
  const every = Math.max(1, Math.ceil(minutes / 6));
  ctx.fillStyle = ink.text;
  for (let m = 0; m <= minutes; m += every) {
    ctx.textAlign = m === 0 ? 'left' : 'center';
    const px = x(d.startMs + m * 60000);
    if (px < width - 14) ctx.fillText(`${m}m`, px, height - 4);
  }
}

/** Longest hold (bars, seconds) and typical slowing (dots, beats a minute) for each session. */
export function drawRetentionProgress(
  { ctx, width, height }: CanvasDrawContext,
  points: RetentionProgress['points'],
  dark: boolean
) {
  const ink = inks(dark);
  ctx.clearRect(0, 0, width, height);
  if (points.length === 0) return;
  const hi = Math.ceil(Math.max(30, ...points.map(p => p.holdSec), ...points.map(p => p.dropBpm ?? 0)) / 30) * 30;
  const bottom = height - 6;
  const y = (v: number) => bottom - (Math.max(0, v) / hi) * (bottom - PAD.top);
  drawAxis(ctx, width, 0, hi, y, dark);
  const slot = (width - PAD.left - PAD.right) / Math.max(8, points.length);
  const barW = Math.min(18, slot * 0.6);
  points.forEach((p, i) => {
    const cx = PAD.left + slot * (i + 0.5);
    ctx.fillStyle = ink.heart;
    ctx.fillRect(cx - barW / 2, y(p.holdSec), barW, bottom - y(p.holdSec));
    if (p.dropBpm !== null) {
      ctx.fillStyle = ink.drop;
      ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, y(p.dropBpm), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  });
}
