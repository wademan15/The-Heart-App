/**
 * High-contrast Dark + Light mode 60 fps canvas renderers for the Live ECG module.
 *
 * - Calibrated 25 mm/s Lead-I rhythm strip with phosphor erase-bar & silky scroll modes
 * - Monotone cubic spline Median Beat Template with collision-safe fiducial brackets
 * - 30 s Frozen Strip Overview scrubber
 * - Lab Inspector dual-lane R-R Tachogram & QRS Slope-Range EDR sparkline
 */
import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { BeatTemplate, RPeak } from '../../../services/ecgDsp';
import { lowerBound } from '../../../services/ecgDsp';
import type { CaliperPoint, EdrCurvePoint, RrTachogramSummary } from '../../../services/ecgStripDsp';
import { interpSeriesAt } from '../../../services/ecgStripDsp';
import { traceMonotoneSpline } from '../../../services/superfluidSpectrum';

export type GainMmPerMv = 5 | 10 | 20;
export const PAPER_SPEED_MM_S = 25;

export interface FluidStripOptions {
  t: number[];
  v: number[];
  peaks: RPeak[];
  windowMs: number;
  gain: GainMmPerMv;
  dark: boolean;
  sweep: boolean;
  viewEndT: number;
  liveHead?: boolean;
  caliperA?: CaliperPoint | null;
  caliperB?: CaliperPoint | null;
  marchOut?: boolean;
  emptyMessage?: string;
  statusTag?: { label: string; color: string } | null;
}

export interface StripLayout {
  pxPerMm: number;
  centerY: number;
  viewStartT: number;
}

export interface TemplateLabels {
  pr: string;
  qrs: string;
  qt: string;
}

const makePalette = (dark: boolean) => ({
  bg: dark ? '#05080f' : '#fdfcfb',
  minor: dark ? 'rgba(244, 63, 94, 0.07)' : 'rgba(225, 29, 72, 0.085)',
  major: dark ? 'rgba(244, 63, 94, 0.20)' : 'rgba(225, 29, 72, 0.22)',
  baseline: dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(71, 85, 105, 0.24)',
  trace: dark ? '#34d399' : '#047857',
  traceGlow: dark ? 'rgba(52, 211, 153, 0.32)' : 'rgba(4, 120, 87, 0.16)',
  traceCore: dark ? '#ecfdf5' : '#ffffff',
  cal: dark ? '#22d3ee' : '#0284c7',
  text: dark ? '#94a3b8' : '#475569',
  textStrong: dark ? '#e2e8f0' : '#0f172a',
  dim: dark ? '#64748b' : '#64748b',
  rMark: dark ? 'rgba(148, 163, 184, 0.62)' : 'rgba(51, 65, 85, 0.68)',
  cursor: dark ? 'rgba(52, 211, 153, 0.34)' : 'rgba(4, 120, 87, 0.26)',
  calA: dark ? '#fbbf24' : '#b45309',
  calB: dark ? '#38bdf8' : '#0284c7',
  calSpan: dark ? 'rgba(56, 189, 248, 0.11)' : 'rgba(2, 132, 199, 0.10)',
  march: dark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(2, 132, 199, 0.48)',
  fidLine: dark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(180, 83, 9, 0.65)',
  fidLineSoft: dark ? 'rgba(251, 191, 36, 0.36)' : 'rgba(180, 83, 9, 0.32)',
  fidText: dark ? '#fbbf24' : '#b45309',
  prColor: dark ? '#a78bfa' : '#7c3aed',
  qrsColor: dark ? '#38bdf8' : '#0284c7',
  qtColor: dark ? '#fb7185' : '#e11d48',
  edrLine: dark ? '#22d3ee' : '#0284c7',
  edrFillTop: dark ? 'rgba(34, 211, 238, 0.22)' : 'rgba(2, 132, 199, 0.16)',
  edrFillBot: dark ? 'rgba(34, 211, 238, 0.0)' : 'rgba(2, 132, 199, 0.0)',
  rrLine: dark ? '#34d399' : '#059669',
  rrFillTop: dark ? 'rgba(52, 211, 153, 0.20)' : 'rgba(5, 150, 105, 0.14)',
  rrFillBot: dark ? 'rgba(52, 211, 153, 0.0)' : 'rgba(5, 150, 105, 0.0)',
  pillBg: dark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.92)',
  pillBorder: dark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(15, 23, 42, 0.16)',
  divider: dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)'
});

/** Where the baseline sits, from the top; it snaps to the nearest major line. */
const BASELINE_FRAC = 0.6;

/** Draw calibrated 1 mm / 5 mm clinical ECG paper grid. Returns baseline Y snapped to major line. */
export function drawCalibratedPaper(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
  pxPerMm: number,
  dark: boolean,
  baselineFrac = BASELINE_FRAC
): number {
  const c = makePalette(dark);
  ctx.fillStyle = c.bg;
  ctx.fillRect(x0, y0, w, h);

  const majorPx = pxPerMm * 5;
  const centerY = y0 + Math.max(1, Math.round((h * baselineFrac) / majorPx)) * majorPx;

  if (pxPerMm >= 2.4) {
    ctx.strokeStyle = c.minor;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let x = x0; x <= x0 + w + 0.5; x += pxPerMm) {
      const rx = Math.round(x) + 0.5;
      ctx.moveTo(rx, y0);
      ctx.lineTo(rx, y0 + h);
    }
    for (let y = centerY; y >= y0; y -= pxPerMm) {
      const ry = Math.round(y) + 0.5;
      ctx.moveTo(x0, ry);
      ctx.lineTo(x0 + w, ry);
    }
    for (let y = centerY + pxPerMm; y <= y0 + h; y += pxPerMm) {
      const ry = Math.round(y) + 0.5;
      ctx.moveTo(x0, ry);
      ctx.lineTo(x0 + w, ry);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = c.major;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = x0; x <= x0 + w + 0.5; x += majorPx) {
    const rx = Math.round(x) + 0.5;
    ctx.moveTo(rx, y0);
    ctx.lineTo(rx, y0 + h);
  }
  for (let y = centerY; y >= y0; y -= majorPx) {
    const ry = Math.round(y) + 0.5;
    ctx.moveTo(x0, ry);
    ctx.lineTo(x0 + w, ry);
  }
  for (let y = centerY + majorPx; y <= y0 + h; y += majorPx) {
    const ry = Math.round(y) + 0.5;
    ctx.moveTo(x0, ry);
    ctx.lineTo(x0 + w, ry);
  }
  ctx.stroke();
  return centerY;
}

const GAINS: readonly GainMmPerMv[] = [20, 10, 5];

/**
 * The largest standard gain that keeps a whole beat on the strip. It steps back up only with a
 * fifth of the room to spare, so a wave near the limit does not make the picture jump.
 */
export function gainThatFits(
  w: number,
  h: number,
  windowMs: number,
  beatMv: readonly number[],
  current: GainMmPerMv
): GainMmPerMv {
  const pxPerMm = w / ((windowMs / 1000) * PAPER_SPEED_MM_S);
  const majorPx = pxPerMm * 5;
  const baseline = Math.max(1, Math.round((h * BASELINE_FRAC) / majorPx)) * majorPx;
  const up = Math.max(0, ...beatMv);
  const down = Math.max(0, ...beatMv.map(v => -v));
  const fits = (gain: GainMmPerMv) => {
    const spare = gain > current ? 1.25 : 1.05;
    return up * gain * pxPerMm * spare <= baseline - 14 && down * gain * pxPerMm * spare <= h - baseline;
  };
  return GAINS.find(fits) ?? 5;
}

export function drawFluidEcgStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  o: FluidStripOptions
): StripLayout {
  const c = makePalette(o.dark);
  const pxPerMm = w / ((o.windowMs / 1000) * PAPER_SPEED_MM_S);
  const centerY = drawCalibratedPaper(ctx, 0, 0, w, h, pxPerMm, o.dark);
  const pxPerMv = o.gain * pxPerMm;

  // Isoelectric reference
  ctx.strokeStyle = c.baseline;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, centerY + 0.5);
  ctx.lineTo(w, centerY + 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // 1 mV calibration pulse (exact gain mm tall, 200 ms wide)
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

  // Responsive bottom-right scale footer (shortens on narrow screens so it never touches cal pulse)
  ctx.fillStyle = c.text;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  const scaleText =
    w >= 380
      ? `${PAPER_SPEED_MM_S} mm/s · ${o.gain} mm/mV · 1 box = 40 ms x ${(1 / o.gain).toFixed(2)} mV`
      : `${PAPER_SPEED_MM_S} mm/s · ${o.gain} mm/mV`;
  ctx.fillText(scaleText, w - 8, h - 8);
  ctx.textAlign = 'left';

  const W = o.windowMs;
  const viewStartT = o.viewEndT - W;
  const layout: StripLayout = { pxPerMm, centerY, viewStartT };

  if (o.t.length < 3 || o.viewEndT <= 0) {
    ctx.fillStyle = c.dim;
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      o.emptyMessage ?? 'Awaiting single-lead ECG (Polar H10 PMD or simulator)',
      w / 2,
      centerY - 14
    );
    ctx.textAlign = 'left';
    return layout;
  }

  const mod = (t: number) => ((t % W) + W) % W;
  const gapMs = Math.min(220, W * 0.05);
  const fromT = o.sweep ? o.viewEndT - W + gapMs : viewStartT;
  const xOf = o.sweep
    ? (t: number) => (mod(t) / W) * w
    : (t: number) => ((t - viewStartT) / W) * w;

  const firstAvailT = o.t[0];
  const lastAvailT = o.t[o.t.length - 1];
  const headT = Math.min(o.viewEndT, lastAvailT);
  const startDrawT = Math.max(fromT, firstAvailT);

  // Waveform stroke (with subtle phosphor bloom in dark mode and sub-sample head interpolation)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  const i0 = lowerBound(o.t, startDrawT);
  const i1 = lowerBound(o.t, headT);

  const tracePath = () => {
    ctx.beginPath();
    let prevX = -Infinity;
    let prevT = -Infinity;

    // Sub-sample interpolated start edge (prevents left-edge popping in SCROLL mode)
    if (!o.sweep && startDrawT > firstAvailT && startDrawT < headT) {
      const vStart = interpSeriesAt(o.t, o.v, startDrawT);
      const sx = xOf(startDrawT);
      const sy = centerY - vStart * pxPerMv;
      ctx.moveTo(sx, sy);
      prevX = sx;
      prevT = startDrawT;
    }

    for (let i = i0; i < i1; i++) {
      const ti = o.t[i];
      if (ti > headT) break;
      const x = xOf(ti);
      const y = centerY - o.v[i] * pxPerMv;
      // Break across sweep wrap-around or BLE packet gaps (> 150 ms)
      if (prevX === -Infinity || x < prevX || (prevT > 0 && ti - prevT > 150)) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      prevX = x;
      prevT = ti;
    }

    // Sub-sample interpolated leading head at exact 60 fps `headT`
    if (headT >= startDrawT && headT <= lastAvailT) {
      const vHead = interpSeriesAt(o.t, o.v, headT);
      const hx = xOf(headT);
      const hy = centerY - vHead * pxPerMv;
      if (prevX === -Infinity || hx < prevX || (prevT > 0 && headT - prevT > 150)) {
        ctx.moveTo(hx, hy);
      } else {
        ctx.lineTo(hx, hy);
      }
    }
  };

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (o.dark) {
    ctx.strokeStyle = c.traceGlow;
    ctx.lineWidth = 4.2;
    tracePath();
    ctx.stroke();
  }
  ctx.strokeStyle = c.trace;
  ctx.lineWidth = 1.65;
  tracePath();
  ctx.stroke();

  // Leading phosphor head beam (live mode)
  if (o.liveHead && headT >= firstAvailT && headT <= lastAvailT) {
    const vHead = interpSeriesAt(o.t, o.v, headT);
    const hx = xOf(headT);
    const hy = centerY - vHead * pxPerMv;

    if (o.sweep) {
      // Soft clinical erase-bar curtain
      const beamGrad = ctx.createLinearGradient(hx, 0, hx + 16, 0);
      beamGrad.addColorStop(0, c.cursor);
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beamGrad;
      ctx.fillRect(hx, 0, 16, h);
    }

    const halo = ctx.createRadialGradient(hx, hy, 0.5, hx, hy, 7.5);
    halo.addColorStop(0, c.trace);
    halo.addColorStop(0.5, c.traceGlow);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(hx, hy, 7.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = c.traceCore;
    ctx.beginPath();
    ctx.arc(hx, hy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // R-peak carets + collision-guarded RR ms labels along the top rail
  const vis: RPeak[] = [];
  for (let i = 0; i < o.peaks.length; i++) {
    const p = o.peaks[i];
    if (p.t >= startDrawT && p.t <= headT) vis.push(p);
  }
  ctx.fillStyle = c.rMark;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  let lastLabelX = -Infinity;
  for (let k = 0; k < vis.length; k++) {
    const x = xOf(vis[k].t);
    ctx.beginPath();
    ctx.moveTo(x - 3.5, 6);
    ctx.lineTo(x + 3.5, 6);
    ctx.lineTo(x, 12);
    ctx.closePath();
    ctx.fill();
    if (k > 0) {
      const xp = xOf(vis[k - 1].t);
      const midX = (x + xp) / 2;
      if (x > xp && x - xp > 44 && midX - lastLabelX > 42 && midX > 22 && midX < w - 22) {
        ctx.fillText(`${Math.round(vis[k].t - vis[k - 1].t)}`, midX, 14);
        lastLabelX = midX;
      }
    }
  }
  ctx.textAlign = 'left';

  // Frozen calipers + March-Out harmonic ticks
  if (!o.sweep && o.caliperA) {
    const drawMarker = (cal: CaliperPoint, label: string, color: string) => {
      const x = xOf(cal.t);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, centerY - cal.v * pxPerMv, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(label, Math.max(4, Math.min(w - 22, x + 4)), h - 22);
    };

    if (o.caliperB) {
      const xa = xOf(o.caliperA.t);
      const xb = xOf(o.caliperB.t);
      ctx.fillStyle = c.calSpan;
      ctx.fillRect(Math.min(xa, xb), 0, Math.abs(xb - xa), h);

      if (o.marchOut) {
        const dt = Math.abs(o.caliperB.t - o.caliperA.t);
        if (dt > 40) {
          ctx.strokeStyle = c.march;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 5]);
          ctx.beginPath();
          const base = Math.max(o.caliperA.t, o.caliperB.t);
          for (let k = -40; k <= 40; k++) {
            const tt = base + k * dt;
            if (k === 0 || Math.abs(tt - Math.min(o.caliperA.t, o.caliperB.t)) < 1) continue;
            if (tt < viewStartT || tt > o.viewEndT) continue;
            const mx = xOf(tt);
            ctx.moveTo(mx, 18);
            ctx.lineTo(mx, h - 28);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    drawMarker(o.caliperA, 'M1', c.calA);
    if (o.caliperB) drawMarker(o.caliperB, 'M2', c.calB);
  }

  // Optional status pill overlay (e.g., Warmup / Stale)
  if (o.statusTag) {
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(o.statusTag.label).width + 14;
    const px = 8;
    const py = 18;
    ctx.fillStyle = c.pillBg;
    ctx.strokeStyle = c.pillBorder;
    ctx.lineWidth = 1;
    ctx.fillRect(px, py, tw, 18);
    ctx.strokeRect(px, py, tw, 18);
    ctx.fillStyle = o.statusTag.color;
    ctx.fillText(o.statusTag.label, px + 7, py + 12.5);
  }

  return layout;
}

/** Smooth monotone-spline Median Beat Template with high-contrast Light/Dark fiducials. */
export function drawFluidBeatTemplate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tpl: BeatTemplate | null,
  gain: GainMmPerMv,
  dark: boolean,
  labels: TemplateLabels,
  opts?: { emptyMessage?: string; gatedLabel?: string | null; calm?: CanvasDrawContext['calm'] }
): void {
  const c = makePalette(dark);
  const shown = opts?.calm ?? ((_key: string, text: string) => text);
  if (!tpl) {
    const pxPerMm = Math.max(3, w / 40);
    drawCalibratedPaper(ctx, 0, 0, w, h, pxPerMm, dark);
    ctx.fillStyle = c.dim;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(opts?.emptyMessage ?? 'Collecting beats for median template...', w / 2, h / 2);
    ctx.textAlign = 'left';
    return;
  }

  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < tpl.values.length; i++) {
    const rel = tpl.values[i] - tpl.iso;
    if (rel < vMin) vMin = rel;
    if (rel > vMax) vMax = rel;
  }
  const spanMs = Math.max(100, tpl.offsets[tpl.offsets.length - 1] - tpl.offsets[0]);
  const mmX = (spanMs / 1000) * PAPER_SPEED_MM_S;
  const mmY = Math.max(8, (vMax - Math.min(0, vMin)) * gain + 14);
  const pxPerMm = Math.max(2, Math.min(w / mmX, (h - 28) / mmY));
  const plotW = mmX * pxPerMm;
  const xOff = (w - plotW) / 2;

  const baseFrac = Math.min(0.76, Math.max(0.35, (vMax * gain + 6) / mmY));
  const centerY = drawCalibratedPaper(ctx, 0, 0, w, h, pxPerMm, dark, baseFrac);
  const pxPerMv = gain * pxPerMm;
  const xOf = (ms: number) => xOff + ((ms - tpl.offsets[0]) / spanMs) * plotW;

  // Isoelectric line
  ctx.strokeStyle = c.baseline;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(0, centerY + 0.5);
  ctx.lineTo(w, centerY + 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // Downsample gently to ~2-4 ms monotone spline knots for ultra-smooth morphology
  const n = tpl.values.length;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = xOf(tpl.offsets[i]);
    ys[i] = centerY - (tpl.values[i] - tpl.iso) * pxPerMv;
  }

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dark) {
    ctx.strokeStyle = c.traceGlow;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.stroke();
  }
  ctx.strokeStyle = c.trace;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, ys, n);
  ctx.stroke();
  ctx.restore();

  // Fiducials & interval brackets (suppressed cleanly when SQI gated)
  if (!opts?.gatedLabel) {
    const f = tpl.fid;
    const marks: [number | null, string][] = [
      [f.pOnset, 'P'],
      [f.qrsOnset, 'Q'],
      [f.qrsOffset, 'J'],
      [f.tPeak, 'Tp'],
      [f.tEnd, 'Te']
    ];
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    let lastMarkX = -Infinity;
    for (const [ms, label] of marks) {
      if (ms === null) continue;
      const x = xOf(ms);
      ctx.strokeStyle = label === 'Tp' ? c.fidLineSoft : c.fidLine;
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x, h - 26);
      ctx.stroke();
      if (label !== 'Tp' && x - lastMarkX > 14) {
        ctx.fillStyle = c.fidText;
        ctx.fillText(label, Math.max(8, Math.min(w - 8, x)), 11);
        lastMarkX = x;
      }
    }
    ctx.setLineDash([]);

    const drawBracket = (a: number | null, b: number | null, row: number, label: string, color: string) => {
      if (a === null || b === null) return;
      const xa = xOf(a);
      const xb = xOf(b);
      const y = h - 7 - row * 13;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(xa, y - 3);
      ctx.lineTo(xa, y);
      ctx.lineTo(xb, y);
      ctx.lineTo(xb, y - 3);
      ctx.stroke();
      ctx.fillStyle = color;
      const txt = shown(label, `${label} ${Math.round(b - a)}`);
      const halfW = ctx.measureText(txt).width / 2 + 4;
      const midX = Math.max(halfW, Math.min(w - halfW, (xa + xb) / 2));
      ctx.fillText(txt, midX, y - 3);
    };

    // One row each: PR and QT meet at the QRS onset, so their labels touch on a shared row
    drawBracket(f.pOnset, f.qrsOnset, 1, labels.pr, c.prColor);
    drawBracket(f.qrsOnset, f.qrsOffset, 2, labels.qrs, c.qrsColor);
    drawBracket(f.qrsOnset, f.tEnd, 0, labels.qt, c.qtColor);
    ctx.textAlign = 'left';
  } else {
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(opts.gatedLabel).width + 14;
    ctx.fillStyle = c.pillBg;
    ctx.strokeStyle = c.pillBorder;
    ctx.fillRect(6, h - 24, tw, 18);
    ctx.strokeRect(6, h - 24, tw, 18);
    ctx.fillStyle = c.fidText;
    ctx.fillText(opts.gatedLabel, 13, h - 11.5);
  }

  ctx.fillStyle = c.text;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(shown('beats', `median of ${tpl.nBeats} beats`), w - 6, 22);
  ctx.textAlign = 'left';
}

/** Compressed 30 s frozen overview with interactive viewport rectangle. */
export function drawFluidOverview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number[],
  v: number[],
  peaks: RPeak[],
  viewStartT: number,
  viewEndT: number,
  dark: boolean
): void {
  const c = makePalette(dark);
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, w, h);
  if (t.length < 3) return;
  const t0 = t[0];
  const t1 = t[t.length - 1];
  const span = Math.max(1, t1 - t0);
  let vMax = 0.2;
  for (let i = 0; i < v.length; i++) {
    const av = Math.abs(v[i]);
    if (av > vMax) vMax = av;
  }
  const mid = h / 2;
  const scale = (h * 0.44) / vMax;

  ctx.strokeStyle = c.trace;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1;
  ctx.beginPath();
  let px = -1;
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < t.length; i++) {
    const x = Math.floor(((t[i] - t0) / span) * (w - 1));
    if (x !== px) {
      if (px >= 0) {
        if (px === 0 || i === 0) ctx.moveTo(px + 0.5, mid - hi * scale);
        else ctx.lineTo(px + 0.5, mid - hi * scale);
        ctx.lineTo(px + 0.5, mid - lo * scale);
      }
      px = x;
      lo = v[i];
      hi = v[i];
    } else {
      if (v[i] < lo) lo = v[i];
      if (v[i] > hi) hi = v[i];
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = c.rMark;
  for (let i = 0; i < peaks.length; i++) {
    const x = ((peaks[i].t - t0) / span) * w;
    ctx.fillRect(Math.round(x), 0, 1, 3);
  }

  const xa = ((viewStartT - t0) / span) * w;
  const xb = ((viewEndT - t0) / span) * w;
  ctx.fillStyle = dark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(180, 83, 9, 0.14)';
  ctx.fillRect(xa, 0, Math.max(2, xb - xa), h);
  ctx.strokeStyle = c.calA;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(xa + 0.5, 0.5, Math.max(2, xb - xa - 1), h - 1);
}

/**
 * Lab Inspector dual-lane panel:
 * - Top lane: Beat-to-beat instantaneous HR tachogram (spline from cached 1 Hz peaks)
 * - Bottom lane: Single-lead QRS Slope-Range EDR respiratory envelope
 */
export function drawRhythmEdrStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tachogram: RrTachogramSummary,
  edrCurve: EdrCurvePoint[],
  dark: boolean,
  labels: {
    topTitle: string;
    bottomTitle: string;
    edrRateLabel: string;
    emptyTop: string;
    emptyBottom: string;
  }
): void {
  const c = makePalette(dark);
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, w, h);

  const midY = Math.round(h * 0.52);
  ctx.strokeStyle = c.divider;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY + 0.5);
  ctx.lineTo(w, midY + 0.5);
  ctx.stroke();

  const padL = 8;
  const padR = 8;
  const plotW = Math.max(20, w - padL - padR);

  // --- Top lane: Beat-to-beat HR tachogram ---
  const topY0 = 18;
  const topH = Math.max(18, midY - topY0 - 6);
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = c.text;
  ctx.textAlign = 'left';
  ctx.fillText(labels.topTitle, padL, 12);

  const pts = tachogram.points;
  if (pts.length >= 2) {
    const t0 = pts[0].t;
    const t1 = pts[pts.length - 1].t;
    const span = Math.max(1000, t1 - t0);
    const hrLo = Math.max(30, Math.floor(tachogram.minHr - 4));
    const hrHi = Math.max(hrLo + 10, Math.ceil(tachogram.maxHr + 4));

    const xs = new Float32Array(pts.length);
    const ys = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      xs[i] = padL + ((pts[i].t - t0) / span) * plotW;
      const norm = (pts[i].hrBpm - hrLo) / (hrHi - hrLo);
      ys[i] = topY0 + topH - Math.max(0, Math.min(1, norm)) * topH;
    }

    const grad = ctx.createLinearGradient(0, topY0, 0, topY0 + topH);
    grad.addColorStop(0, c.rrFillTop);
    grad.addColorStop(1, c.rrFillBot);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xs[0], topY0 + topH);
    traceMonotoneSpline(ctx, xs, ys, pts.length, true);
    ctx.lineTo(xs[pts.length - 1], topY0 + topH);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = c.rrLine;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, pts.length);
    ctx.stroke();

    ctx.fillStyle = c.rrLine;
    ctx.textAlign = 'right';
    const rangeTxt = `${Math.round(tachogram.minHr)}-${Math.round(tachogram.maxHr)} bpm${tachogram.rmssdMs ? ` · RMSSD ${Math.round(tachogram.rmssdMs)} ms` : ''}`;
    ctx.fillText(rangeTxt, w - padR, 12);
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = c.dim;
    ctx.textAlign = 'center';
    ctx.fillText(labels.emptyTop, w / 2, topY0 + topH / 2 + 4);
    ctx.textAlign = 'left';
  }

  // --- Bottom lane: Slope-Range EDR respiratory envelope ---
  const botY0 = midY + 18;
  const botH = Math.max(18, h - botY0 - 6);
  ctx.fillStyle = c.text;
  ctx.fillText(labels.bottomTitle, padL, midY + 12);
  ctx.fillStyle = c.edrLine;
  ctx.textAlign = 'right';
  ctx.fillText(labels.edrRateLabel, w - padR, midY + 12);
  ctx.textAlign = 'left';

  // Zero reference
  const botMid = botY0 + botH / 2;
  ctx.strokeStyle = c.baseline;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(padL, botMid);
  ctx.lineTo(padL + plotW, botMid);
  ctx.stroke();
  ctx.setLineDash([]);

  if (edrCurve.length >= 3) {
    const t0 = edrCurve[0].t;
    const t1 = edrCurve[edrCurve.length - 1].t;
    const span = Math.max(1000, t1 - t0);
    let maxAbs = 1.4;
    for (let i = 0; i < edrCurve.length; i++) {
      const a = Math.abs(edrCurve[i].norm);
      if (a > maxAbs) maxAbs = a;
    }

    const xs = new Float32Array(edrCurve.length);
    const ys = new Float32Array(edrCurve.length);
    for (let i = 0; i < edrCurve.length; i++) {
      xs[i] = padL + ((edrCurve[i].t - t0) / span) * plotW;
      ys[i] = botMid - (edrCurve[i].norm / (maxAbs * 1.15)) * (botH / 2);
    }

    const grad = ctx.createLinearGradient(0, botY0, 0, botY0 + botH);
    grad.addColorStop(0, c.edrFillTop);
    grad.addColorStop(1, c.edrFillBot);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xs[0], botMid);
    traceMonotoneSpline(ctx, xs, ys, edrCurve.length, true);
    ctx.lineTo(xs[edrCurve.length - 1], botMid);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = c.edrLine;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, edrCurve.length);
    ctx.stroke();
  } else {
    ctx.fillStyle = c.dim;
    ctx.textAlign = 'center';
    ctx.fillText(labels.emptyBottom, w / 2, botMid + 4);
    ctx.textAlign = 'left';
  }
}
