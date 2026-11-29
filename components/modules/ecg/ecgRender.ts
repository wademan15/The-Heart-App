import type { BeatTemplate, RPeak } from '../../../services/ecgDsp';
import { lowerBound } from '../../../services/ecgDsp';

export type GainMmPerMv = 5 | 10 | 20;
export const PAPER_SPEED_MM_S = 25;

export interface Caliper {
  t: number;
  v: number;
}

export interface StripRenderOptions {
  t: number[];
  v: number[];
  peaks: RPeak[];
  windowMs: number;
  gain: GainMmPerMv;
  dark: boolean;
  /** Erase-bar sweep (static trace). When false, a static/scrolling window ending at viewEndT is drawn. */
  sweep: boolean;
  viewEndT: number;
  caliperA?: Caliper | null;
  caliperB?: Caliper | null;
  marchOut?: boolean;
  emptyMessage?: string;
}

export interface StripLayout {
  pxPerMm: number;
  centerY: number;
  viewStartT: number;
}

const palette = (dark: boolean) => ({
  bg: dark ? '#05080f' : '#fdfcfb',
  minor: dark ? 'rgba(244, 63, 94, 0.07)' : 'rgba(225, 29, 72, 0.09)',
  major: dark ? 'rgba(244, 63, 94, 0.2)' : 'rgba(225, 29, 72, 0.24)',
  baseline: dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(71, 85, 105, 0.22)',
  trace: dark ? '#34d399' : '#047857',
  cal: dark ? '#22d3ee' : '#0284c7',
  text: dark ? '#94a3b8' : '#475569',
  dim: dark ? '#64748b' : '#94a3b8',
  rMark: dark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(71, 85, 105, 0.6)',
  cursor: dark ? 'rgba(52, 211, 153, 0.28)' : 'rgba(4, 120, 87, 0.25)'
});

/** Draw the calibrated mm paper grid. Returns px/mm and the baseline y (snapped to a major line). */
export function drawPaper(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
  pxPerMm: number,
  dark: boolean,
  baselineFrac = 0.6
): number {
  const c = palette(dark);
  ctx.fillStyle = c.bg;
  ctx.fillRect(x0, y0, w, h);

  const majorPx = pxPerMm * 5;
  const centerY = y0 + Math.max(1, Math.round((h * baselineFrac) / majorPx)) * majorPx;

  if (pxPerMm >= 2.5) {
    ctx.strokeStyle = c.minor;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let x = x0; x <= x0 + w + 0.5; x += pxPerMm) {
      ctx.moveTo(Math.round(x) + 0.5, y0);
      ctx.lineTo(Math.round(x) + 0.5, y0 + h);
    }
    for (let y = centerY; y >= y0; y -= pxPerMm) {
      ctx.moveTo(x0, Math.round(y) + 0.5);
      ctx.lineTo(x0 + w, Math.round(y) + 0.5);
    }
    for (let y = centerY + pxPerMm; y <= y0 + h; y += pxPerMm) {
      ctx.moveTo(x0, Math.round(y) + 0.5);
      ctx.lineTo(x0 + w, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = c.major;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = x0; x <= x0 + w + 0.5; x += majorPx) {
    ctx.moveTo(Math.round(x) + 0.5, y0);
    ctx.lineTo(Math.round(x) + 0.5, y0 + h);
  }
  for (let y = centerY; y >= y0; y -= majorPx) {
    ctx.moveTo(x0, Math.round(y) + 0.5);
    ctx.lineTo(x0 + w, Math.round(y) + 0.5);
  }
  for (let y = centerY + majorPx; y <= y0 + h; y += majorPx) {
    ctx.moveTo(x0, Math.round(y) + 0.5);
    ctx.lineTo(x0 + w, Math.round(y) + 0.5);
  }
  ctx.stroke();
  return centerY;
}

export function drawEcgStrip(ctx: CanvasRenderingContext2D, w: number, h: number, o: StripRenderOptions): StripLayout {
  const c = palette(o.dark);
  const pxPerMm = w / ((o.windowMs / 1000) * PAPER_SPEED_MM_S);
  const centerY = drawPaper(ctx, 0, 0, w, h, pxPerMm, o.dark);
  const pxPerMv = o.gain * pxPerMm;

  // Isoelectric reference
  ctx.strokeStyle = c.baseline;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, centerY + 0.5);
  ctx.lineTo(w, centerY + 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // 1 mV calibration pulse (exactly gain mm tall, 200 ms wide)
  const calW = 0.2 * PAPER_SPEED_MM_S * pxPerMm;
  ctx.strokeStyle = c.cal;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(4, centerY);
  ctx.lineTo(8, centerY);
  ctx.lineTo(8, centerY - pxPerMv);
  ctx.lineTo(8 + calW, centerY - pxPerMv);
  ctx.lineTo(8 + calW, centerY);
  ctx.lineTo(12 + calW, centerY);
  ctx.stroke();

  ctx.fillStyle = c.text;
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${PAPER_SPEED_MM_S} mm/s · ${o.gain} mm/mV · 1 box = 40 ms × ${(1 / o.gain).toFixed(2)} mV`, w - 8, h - 8);
  ctx.textAlign = 'left';

  const W = o.windowMs;
  const viewStartT = o.viewEndT - W;
  const layout: StripLayout = { pxPerMm, centerY, viewStartT };

  if (o.t.length < 3) {
    ctx.fillStyle = c.dim;
    ctx.font = '12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(o.emptyMessage ?? 'Awaiting ECG stream (Polar H10 or simulator)', w / 2, centerY - 14);
    ctx.textAlign = 'left';
    return layout;
  }

  const mod = (t: number) => ((t % W) + W) % W;
  const gapMs = Math.min(220, W * 0.045);
  const fromT = o.sweep ? o.viewEndT - W + gapMs : viewStartT;
  const xOf = o.sweep ? (t: number) => (mod(t) / W) * w : (t: number) => ((t - viewStartT) / W) * w;

  // Waveform
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.strokeStyle = c.trace;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  const i0 = Math.max(0, lowerBound(o.t, fromT) - (o.sweep ? 0 : 1));
  const i1 = Math.min(o.t.length, lowerBound(o.t, o.viewEndT + 0.001) + (o.sweep ? 0 : 1));
  let prevX = -Infinity;
  for (let i = i0; i < i1; i++) {
    const x = xOf(o.t[i]);
    const y = centerY - o.v[i] * pxPerMv;
    if (x < prevX) ctx.moveTo(x, y);
    else if (prevX === -Infinity) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    prevX = x;
  }
  ctx.stroke();
  ctx.restore();

  // Soft erase-bar cursor
  if (o.sweep) {
    const cx = xOf(o.viewEndT);
    ctx.fillStyle = c.cursor;
    ctx.fillRect(Math.round(cx), 0, 2, h);
  }

  // R-peak marks + RR labels (static text along the top edge)
  const vis = o.peaks.filter(p => p.t >= fromT && p.t <= o.viewEndT);
  ctx.fillStyle = c.rMark;
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  for (let k = 0; k < vis.length; k++) {
    const x = xOf(vis[k].t);
    ctx.beginPath();
    ctx.moveTo(x - 4, 6);
    ctx.lineTo(x + 4, 6);
    ctx.lineTo(x, 12);
    ctx.closePath();
    ctx.fill();
    if (k > 0) {
      const xp = xOf(vis[k - 1].t);
      if (x > xp && x - xp > 46) {
        ctx.fillText(`${Math.round(vis[k].t - vis[k - 1].t)}`, (x + xp) / 2, 14);
      }
    }
  }
  ctx.textAlign = 'left';

  // Calipers (frozen / scroll mapping only)
  if (!o.sweep && o.caliperA) {
    const drawMarker = (cal: Caliper, label: string, color: string) => {
      const x = xOf(cal.t);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, centerY - cal.v * pxPerMv, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.fillText(label, Math.min(w - 22, x + 4), h - 22);
    };
    if (o.caliperB) {
      const xa = xOf(o.caliperA.t);
      const xb = xOf(o.caliperB.t);
      ctx.fillStyle = o.dark ? 'rgba(56, 189, 248, 0.1)' : 'rgba(2, 132, 199, 0.1)';
      ctx.fillRect(Math.min(xa, xb), 0, Math.abs(xb - xa), h);
      if (o.marchOut) {
        const dt = Math.abs(o.caliperB.t - o.caliperA.t);
        if (dt > 40) {
          ctx.strokeStyle = o.dark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(2, 132, 199, 0.5)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 5]);
          ctx.beginPath();
          const base = Math.max(o.caliperA.t, o.caliperB.t);
          for (let k = -40; k <= 40; k++) {
            const tt = base + k * dt;
            if (k === 0 || tt === Math.min(o.caliperA.t, o.caliperB.t)) continue;
            if (tt < viewStartT || tt > o.viewEndT) continue;
            const x = xOf(tt);
            ctx.moveTo(x, 18);
            ctx.lineTo(x, h - 30);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    drawMarker(o.caliperA, 'M1', '#fbbf24');
    if (o.caliperB) drawMarker(o.caliperB, 'M2', '#38bdf8');
  }

  return layout;
}

export interface TemplateLabels {
  pr: string;
  qrs: string;
  qt: string;
}

/** Median-beat panel with fiducials, drawn on the same honest mm grid (auto-fit zoom). */
export function drawTemplate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tpl: BeatTemplate | null,
  gain: GainMmPerMv,
  dark: boolean,
  labels: TemplateLabels
) {
  const c = palette(dark);
  if (!tpl) {
    const pxPerMm = Math.max(3, w / 40);
    drawPaper(ctx, 0, 0, w, h, pxPerMm, dark);
    ctx.fillStyle = c.dim;
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Collecting beats for the averaged beat…', w / 2, h / 2);
    ctx.textAlign = 'left';
    return;
  }

  let vMin = Infinity;
  let vMax = -Infinity;
  for (const v of tpl.values) {
    vMin = Math.min(vMin, v - tpl.iso);
    vMax = Math.max(vMax, v - tpl.iso);
  }
  const spanMs = tpl.offsets[tpl.offsets.length - 1] - tpl.offsets[0];
  const mmX = (spanMs / 1000) * PAPER_SPEED_MM_S;
  const mmY = (vMax - Math.min(0, vMin)) * gain + 14;
  const pxPerMm = Math.max(2, Math.min(w / mmX, (h - 26) / mmY));
  const plotW = mmX * pxPerMm;
  const xOff = (w - plotW) / 2;

  const baseFrac = Math.min(0.78, Math.max(0.35, (vMax * gain + 6) / mmY));
  const centerY = drawPaper(ctx, 0, 0, w, h, pxPerMm, dark, baseFrac);
  const pxPerMv = gain * pxPerMm;
  const xOf = (ms: number) => xOff + ((ms - tpl.offsets[0]) / spanMs) * plotW;

  ctx.strokeStyle = c.trace;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < tpl.values.length; i++) {
    const x = xOf(tpl.offsets[i]);
    const y = centerY - (tpl.values[i] - tpl.iso) * pxPerMv;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const f = tpl.fid;
  const marks: [number | null, string][] = [
    [f.pOnset, 'P'],
    [f.qrsOnset, 'Q'],
    [f.qrsOffset, 'J'],
    [f.tPeak, 'Tp'],
    [f.tEnd, 'Te']
  ];
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.setLineDash([2, 3]);
  ctx.lineWidth = 1;
  for (const [ms, label] of marks) {
    if (ms === null) continue;
    const x = xOf(ms);
    ctx.strokeStyle = label === 'Tp' ? 'rgba(251, 191, 36, 0.4)' : 'rgba(251, 191, 36, 0.75)';
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.lineTo(x, h - 22);
    ctx.stroke();
    if (label !== 'Tp') {
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(label, x, 10);
    }
  }
  ctx.setLineDash([]);

  // Interval brackets
  const bracket = (a: number | null, b: number | null, row: number, label: string, color: string) => {
    if (a === null || b === null) return;
    const xa = xOf(a);
    const xb = xOf(b);
    const y = h - 8 - row * 12;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(xa, y - 3);
    ctx.lineTo(xa, y);
    ctx.lineTo(xb, y);
    ctx.lineTo(xb, y - 3);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(`${label} ${Math.round(b - a)}`, (xa + xb) / 2, y - 3);
  };
  bracket(f.pOnset, f.qrsOnset, 0, labels.pr, '#a78bfa');
  bracket(f.qrsOnset, f.qrsOffset, 1, labels.qrs, '#38bdf8');
  bracket(f.qrsOnset, f.tEnd, 0, labels.qt, '#fb7185');
  ctx.textAlign = 'left';

  ctx.fillStyle = c.text;
  ctx.textAlign = 'right';
  ctx.fillText(`median of ${tpl.nBeats} beats`, w - 6, 22);
  ctx.textAlign = 'left';
}

/** Compressed 30 s overview with the current inspection window highlighted. */
export function drawOverview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number[],
  v: number[],
  peaks: RPeak[],
  viewStartT: number,
  viewEndT: number,
  dark: boolean
) {
  const c = palette(dark);
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, w, h);
  if (t.length < 3) return;
  const t0 = t[0];
  const t1 = t[t.length - 1];
  const span = Math.max(1, t1 - t0);
  let vMax = 0.2;
  for (let i = 0; i < v.length; i++) vMax = Math.max(vMax, Math.abs(v[i]));
  const mid = h / 2;
  const scale = (h * 0.45) / vMax;

  // Per-pixel min/max decimation
  ctx.strokeStyle = c.trace;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1;
  ctx.beginPath();
  let px = -1;
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < t.length; i++) {
    const x = Math.floor(((t[i] - t0) / span) * (w - 1));
    if (x !== px) {
      if (px >= 0) {
        // Connected min/max envelope (works whether a pixel holds 1 or 100 samples).
        if (px === 0 || i === 0) ctx.moveTo(px + 0.5, mid - hi * scale);
        else ctx.lineTo(px + 0.5, mid - hi * scale);
        ctx.lineTo(px + 0.5, mid - lo * scale);
      }
      px = x;
      lo = v[i];
      hi = v[i];
    } else {
      lo = Math.min(lo, v[i]);
      hi = Math.max(hi, v[i]);
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = c.rMark;
  for (const p of peaks) {
    const x = ((p.t - t0) / span) * w;
    ctx.fillRect(Math.round(x), 0, 1, 3);
  }

  const xa = ((viewStartT - t0) / span) * w;
  const xb = ((viewEndT - t0) / span) * w;
  ctx.fillStyle = 'rgba(251, 191, 36, 0.14)';
  ctx.fillRect(xa, 0, xb - xa, h);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(xa + 0.5, 0.5, Math.max(2, xb - xa - 1), h - 1);
}
