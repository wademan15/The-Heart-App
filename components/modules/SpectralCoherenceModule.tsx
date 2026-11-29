import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Pause, Play, Eye, Layers, Download, FileText, Ghost } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { DiagnosticsMetrics, SpectralMetrics, RecursionMetrics, MbdCplMetrics, TvArPoleMetrics } from '../../types';
import { SpectrumPoint } from '../DiagnosticsSpectrogram';
import { DualLensPanel, MetricReadout, GlobalLensContext } from '../shared/DualLensCard';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SpectrumFluid, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { CgsaSeparationPanel, HrCorrectionToggleStrip, IciPrecisionStrip } from './research/ResearchTelemetryStrips';
import { computeIciPrecisionTfd } from '../../services/advancedNeurocardiologyDsp';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  AnalysisWindow,
  BANDS,
  PEAK_HALF_WIDTH,
  RESOLUTION_HZ,
  SEGMENT_SEC,
  VLF_SEC,
  SpectralSummary,
  analyzeRr
} from '../../services/spectralWelch';

interface Props {
  /** Raw beat-to-beat RR intervals (ms). Drives the module-local Welch PSD. */
  rrIntervals?: number[];
  metrics?: SpectralMetrics;
  diagnostics?: DiagnosticsMetrics;
  recursion?: RecursionMetrics;
  mbdCpl?: MbdCplMetrics;
  tvArPoles?: TvArPoleMetrics;
  visualizerData?: SpectrumPoint[];
  phiColors: string[];
  id: string;
  index: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type BandFocus = 'ALL' | 'VLF' | 'LF' | 'HF';
type ViewMode = 'MBD_CPL' | 'Z_POLES' | 'SPECTRUM' | 'HISTORY';

/** Chart domains use the exact band limits from BANDS, so buttons, legend and math always agree. */
const BAND_DOMAINS: Record<BandFocus, [number, number]> = {
  ALL: [0, BANDS.HF[1]],
  VLF: [0, BANDS.VLF[1]],
  LF: BANDS.LF,
  HF: BANDS.HF
};

/** The spectrum and every readout are recomputed together on this slow cadence. */
const UPDATE_MS = 5000;
/** Between updates every bin glides to the new shape on a critically damped spring (rad/s). */
const DRAW_OMEGA = 2.2;
const HISTORY_MAX = 60; // 5 min at one row per update

/** Round up to a 1-2-5 step so the Y-axis labels stay put between updates. */
const niceCeil = (v: number) => {
  if (!(v > 0)) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / e;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e;
};

interface Snapshot {
  freqs: number[];
  psd: number[];
  summary: SpectralSummary;
  dataSec: number;
  segments: number;
  artifacts: number;
  artifactPct: number;
  vlfValid: boolean;
  vlfDataSec: number;
  windowSec: AnalysisWindow;
  takenAt: number;
}

interface Palette {
  bg: string;
  grid: string;
  axis: string;
  text: string;
  line: string;
  ghost: string;
  vlf: string;
  lf: string;
  hf: string;
  peak: string;
}

const paletteFor = (dark: boolean): Palette =>
  dark
    ? {
        bg: '#020617',
        grid: 'rgba(148,163,184,0.10)',
        axis: '#94a3b8',
        text: '#cbd5e1',
        line: '#22d3ee',
        ghost: 'rgba(226,232,240,0.55)',
        vlf: 'rgba(245,158,11,0.10)',
        lf: 'rgba(34,211,238,0.08)',
        hf: 'rgba(52,211,153,0.08)',
        peak: 'rgba(34,211,238,0.22)'
      }
    : {
        bg: '#f8fafc',
        grid: 'rgba(71,85,105,0.12)',
        axis: '#475569',
        text: '#334155',
        line: '#0284c7',
        ghost: 'rgba(15,23,42,0.45)',
        vlf: 'rgba(217,119,6,0.10)',
        lf: 'rgba(2,132,199,0.08)',
        hf: 'rgba(5,150,105,0.08)',
        peak: 'rgba(2,132,199,0.20)'
      };

const MARGIN = { l: 46, r: 12, t: 20, b: 30 };

interface DrawSpec {
  freqs: ArrayLike<number>;
  /** Drawn (spring-smoothed) curve. */
  psd: ArrayLike<number>;
  /** Latest measured spectrum, used for hover numbers. */
  measured: ArrayLike<number>;
  ghost?: number[] | null;
  domain: [number, number];
  logY: boolean;
  yMax: number;
  summary: SpectralSummary | null;
  showPhi: boolean;
  phiColors: string[];
  vlfDim: boolean;
  hoverF: number | null;
  pal: Palette;
  plain?: boolean;
}

const trim = (v: number) => (v >= 100 || Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1));
const fmtPow = (v: number) =>
  v >= 1e6 ? `${trim(v / 1e6)}M` : v >= 1000 ? `${trim(v / 1000)}k` : v >= 10 ? v.toFixed(0) : v > 0 && v < 0.1 ? v.toFixed(2) : v.toFixed(1);

function drawSpectrum(ctx: CanvasRenderingContext2D, width: number, height: number, s: DrawSpec) {
  const { pal, domain } = s;
  const [f0, f1] = domain;
  const pw = Math.max(10, width - MARGIN.l - MARGIN.r);
  const ph = Math.max(10, height - MARGIN.t - MARGIN.b);
  const xOf = (f: number) => MARGIN.l + ((f - f0) / (f1 - f0)) * pw;

  const yTop = Math.max(1e-6, s.yMax);
  const yFloor = s.logY ? yTop * 1e-3 : 0;
  const yOf = (p: number) => {
    if (s.logY) {
      const v = Math.log10(Math.max(yFloor, p));
      const lo = Math.log10(yFloor);
      const hi = Math.log10(yTop);
      return MARGIN.t + ph - ((v - lo) / (hi - lo)) * ph;
    }
    return MARGIN.t + ph - (Math.min(p, yTop) / yTop) * ph;
  };

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);

  // Band fills
  const band = (lo: number, hi: number, color: string) => {
    const a = Math.max(f0, lo);
    const b = Math.min(f1, hi);
    if (b <= a) return;
    ctx.fillStyle = color;
    ctx.fillRect(xOf(a), MARGIN.t, xOf(b) - xOf(a), ph);
  };
  band(BANDS.VLF[0], BANDS.VLF[1], s.vlfDim ? 'rgba(100,116,139,0.10)' : pal.vlf);
  band(BANDS.LF[0], BANDS.LF[1], pal.lf);
  band(BANDS.HF[0], BANDS.HF[1], pal.hf);

  // Grid + axes
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const span = f1 - f0;
  const tickStep = span > 0.3 ? 0.05 : span > 0.1 ? 0.02 : 0.01;
  for (let f = Math.ceil(f0 / tickStep - 1e-9) * tickStep; f <= f1 + 1e-9; f += tickStep) {
    const x = xOf(f);
    ctx.beginPath();
    ctx.moveTo(x, MARGIN.t);
    ctx.lineTo(x, MARGIN.t + ph);
    ctx.stroke();
    ctx.fillText(f.toFixed(2), x, MARGIN.t + ph + 6);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const yTicks = s.logY ? [yTop * 1e-3, yTop * 1e-2, yTop * 1e-1, yTop] : [0, yTop * 0.25, yTop * 0.5, yTop * 0.75, yTop];
  for (const v of yTicks) {
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(MARGIN.l, y);
    ctx.lineTo(MARGIN.l + pw, y);
    ctx.stroke();
    ctx.fillText(fmtPow(v), MARGIN.l - 6, y);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(s.plain ? (s.logY ? 'strength (log scale)' : 'strength') : s.logY ? 'ms²/Hz (log)' : 'ms²/Hz', 4, 3);
  ctx.textAlign = 'right';
  ctx.fillText(s.plain ? 'waves/s' : 'Hz', MARGIN.l - 6, MARGIN.t + ph + 6);

  // Band labels
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = pal.axis;
  const lbl = (f: number, t: string) => {
    if (f >= f0 && f <= f1) ctx.fillText(t, xOf(f) + 4, MARGIN.t + 3);
  };
  const vName = s.plain ? 'Very slow' : 'VLF';
  lbl(Math.max(f0, 0), s.vlfDim ? (span > 0.3 ? `${vName}…` : `${vName} (needs 5 min)`) : vName);
  lbl(BANDS.LF[0], s.plain ? 'Slow' : 'LF');
  lbl(BANDS.HF[0], s.plain ? 'Breathing' : 'HF');

  ctx.save();
  ctx.beginPath();
  ctx.rect(MARGIN.l, MARGIN.t, pw, ph);
  ctx.clip();

  // Peak window
  const sum = s.summary;
  if (sum && sum.peakFreq !== null) {
    const a = xOf(sum.peakFreq - PEAK_HALF_WIDTH);
    const b = xOf(sum.peakFreq + PEAK_HALF_WIDTH);
    ctx.fillStyle = pal.peak;
    ctx.fillRect(a, MARGIN.t, b - a, ph);
  }

  const { freqs } = s;
  const xs = new Float32Array(freqs.length);
  const ys = new Float32Array(freqs.length);
  // Monotone spline through the bins: smooth, but never overshoots the data
  const path = (arr: ArrayLike<number>) => {
    let n = 0;
    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
      if (f < f0 - 0.005 || f > f1 + 0.005) continue;
      xs[n] = xOf(f);
      ys[n] = yOf(arr[i]);
      n++;
    }
    ctx.beginPath();
    if (n === 0) return false;
    traceMonotoneSpline(ctx, xs, ys, n);
    return true;
  };

  // Ghost overlay
  if (s.ghost && s.ghost.length === freqs.length) {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = pal.ghost;
    ctx.lineWidth = 1.25;
    if (path(s.ghost)) ctx.stroke();
    ctx.setLineDash([]);
  }

  // Live curve fill + line
  if (path(s.psd)) {
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineTo(xOf(Math.min(f1, freqs[freqs.length - 1])), MARGIN.t + ph);
    ctx.lineTo(xOf(f0), MARGIN.t + ph);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, MARGIN.t, 0, MARGIN.t + ph);
    g.addColorStop(0, pal.line + '55');
    g.addColorStop(1, pal.line + '05');
    ctx.fillStyle = g;
    ctx.fill();
  }

  // Φ markers
  if (s.showPhi && sum && sum.phi.f0 !== null && sum.phi.f1 !== null && sum.phi.f2 !== null) {
    const marks: [number, string, string][] = [
      [sum.phi.f0, s.plain ? 'main' : 'f₀', s.phiColors[0] || '#d946ef'],
      [sum.phi.f1, s.plain ? 'golden 1' : 'Φ·f₀', s.phiColors[1] || '#f59e0b'],
      [sum.phi.f2, s.plain ? 'golden 2' : 'Φ²·f₀', s.phiColors[2] || '#0ea5e9']
    ];
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1.25;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const [f, t, c] of marks) {
      if (f < f0 || f > f1) continue;
      const x = xOf(f);
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(x, MARGIN.t + 14);
      ctx.lineTo(x, MARGIN.t + ph);
      ctx.stroke();
      ctx.fillStyle = c;
      ctx.fillText(t, x, MARGIN.t + 16);
    }
    ctx.setLineDash([]);
  }
  ctx.restore();

  // Hover scrub
  if (s.hoverF !== null && s.hoverF >= f0 && s.hoverF <= f1 && freqs.length > 1) {
    const df = freqs[1] - freqs[0];
    const idx = Math.max(0, Math.min(freqs.length - 1, Math.round(s.hoverF / df)));
    const f = freqs[idx];
    const p = s.psd[idx] ?? 0;
    const pm = s.measured[idx] ?? p;
    const x = xOf(f);
    ctx.strokeStyle = pal.axis;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, MARGIN.t);
    ctx.lineTo(x, MARGIN.t + ph);
    ctx.stroke();
    ctx.fillStyle = pal.line;
    ctx.beginPath();
    ctx.arc(x, yOf(p), 3, 0, Math.PI * 2);
    ctx.fill();
    const label = s.plain
      ? `${(f * 60).toFixed(1)} waves/min · strength ${fmtPow(pm)}`
      : `${f.toFixed(3)} Hz · ${(f * 60).toFixed(1)}/min · ${fmtPow(pm)} ms²/Hz`;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(label).width + 12;
    const bx = Math.min(Math.max(MARGIN.l, x - tw / 2), MARGIN.l + pw - tw);
    ctx.fillStyle = pal.bg === '#020617' ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
    ctx.fillRect(bx, MARGIN.t + ph - 24, tw, 18);
    ctx.fillStyle = pal.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 6, MARGIN.t + ph - 15);
  }
}

/** Static, low-contrast colormap for the spectral-history waterfall. */
const WATERFALL_STOPS: [number, [number, number, number]][] = [
  [0, [2, 6, 23]],
  [0.35, [12, 74, 110]],
  [0.65, [34, 211, 238]],
  [0.85, [250, 204, 21]],
  [1, [254, 243, 199]]
];
const colormap = (t: number) => {
  const v = Math.max(0, Math.min(1, t));
  for (let i = 1; i < WATERFALL_STOPS.length; i++) {
    const [p1, c1] = WATERFALL_STOPS[i];
    const [p0, c0] = WATERFALL_STOPS[i - 1];
    if (v <= p1) {
      const k = (v - p0) / (p1 - p0);
      return `rgb(${Math.round(c0[0] + (c1[0] - c0[0]) * k)},${Math.round(c0[1] + (c1[1] - c0[1]) * k)},${Math.round(
        c0[2] + (c1[2] - c0[2]) * k
      )})`;
    }
  }
  return 'rgb(254,243,199)';
};

function drawHistory(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  freqs: number[],
  rows: number[][],
  domain: [number, number],
  pal: Palette,
  plain = false
) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);
  const pw = Math.max(10, width - MARGIN.l - MARGIN.r);
  const ph = Math.max(10, height - MARGIN.t - MARGIN.b);
  const [f0, f1] = domain;
  const xOf = (f: number) => MARGIN.l + ((f - f0) / (f1 - f0)) * pw;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';

  if (rows.length === 0 || freqs.length < 2) {
    ctx.fillStyle = pal.axis;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(plain ? 'A new line is added every 5 seconds…' : 'History builds one row every 5 s…', width / 2, height / 2);
    return;
  }

  let max = 0;
  for (const r of rows)
    for (let i = 0; i < r.length; i++) if (freqs[i] >= f0 && freqs[i] <= f1 && r[i] > max) max = r[i];
  const lo = Math.log10(Math.max(1e-6, max * 1e-3));
  const hi = Math.log10(Math.max(1e-6, max));
  const rowH = ph / HISTORY_MAX;
  const df = freqs[1] - freqs[0];
  const colW = Math.max(1, (df / (f1 - f0)) * pw + 0.5);

  // Newest row at the top, older rows below
  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[rows.length - 1 - ri];
    const y = MARGIN.t + ri * rowH;
    for (let i = 0; i < r.length; i++) {
      const f = freqs[i];
      if (f < f0 || f > f1) continue;
      const t = (Math.log10(Math.max(1e-6, r[i])) - lo) / (hi - lo || 1);
      ctx.fillStyle = colormap(t);
      ctx.fillRect(xOf(f) - colW / 2, y, colW, rowH + 0.5);
    }
  }

  // Band dividers & axes
  ctx.strokeStyle = 'rgba(226,232,240,0.35)';
  ctx.setLineDash([3, 3]);
  for (const f of [BANDS.LF[0], BANDS.HF[0]]) {
    if (f <= f0 || f >= f1) continue;
    ctx.beginPath();
    ctx.moveTo(xOf(f), MARGIN.t);
    ctx.lineTo(xOf(f), MARGIN.t + ph);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const span = f1 - f0;
  const tickStep = span > 0.3 ? 0.05 : span > 0.1 ? 0.02 : 0.01;
  for (let f = Math.ceil(f0 / tickStep - 1e-9) * tickStep; f <= f1 + 1e-9; f += tickStep) {
    ctx.fillText(f.toFixed(2), xOf(f), MARGIN.t + ph + 6);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('now', MARGIN.l - 6, MARGIN.t + rowH / 2 + 4);
  ctx.fillText(plain ? '5 min ago' : '−5m', MARGIN.l - 6, MARGIN.t + ph - 4);
}

/** Pillar 1: Modified B-Distribution (MBD) + 10-Connected CPL Ridge renderer (VLF < 0.04 Hz excluded). */
function drawMbdCpl(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mbd: MbdCplMetrics | undefined,
  pal: Palette,
  plain = false
) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);
  const pw = Math.max(10, width - MARGIN.l - MARGIN.r);
  const ph = Math.max(10, height - MARGIN.t - MARGIN.b);
  const fMin = 0.0;
  const fMax = 0.45;
  const yOf = (f: number) => MARGIN.t + ph - ((f - fMin) / (fMax - fMin)) * ph;

  if (!mbd || !mbd.ready || mbd.surface.length === 0 || mbd.freqsHz.length < 2) {
    ctx.fillStyle = pal.axis;
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      plain
        ? 'Tracking non-stationary heart rhythms… needs ~24 heartbeats'
        : 'Buffering beats for Modified B-Distribution (MBD β=0.015) + 10-connected CPL…',
      width / 2,
      height / 2
    );
    return;
  }

  const nT = mbd.surface.length;
  const nF = mbd.freqsHz.length;
  const colW = pw / Math.max(1, nT);

  for (let t = 0; t < nT; t++) {
    const slice = mbd.surface[t];
    const x = MARGIN.l + t * colW;
    for (let fi = 0; fi < nF; fi++) {
      const f = mbd.freqsHz[fi];
      const fNext = fi + 1 < nF ? mbd.freqsHz[fi + 1] : Math.min(fMax, f + 0.01);
      const yTop = yOf(fNext);
      const yBot = yOf(f);
      const val = Math.pow(Math.max(0, Math.min(1, slice[fi] ?? 0)), 0.7);
      ctx.fillStyle = colormap(val);
      ctx.fillRect(x, yTop, colW + 0.6, Math.max(1, yBot - yTop + 0.6));
    }
  }

  // VLF (< 0.04 Hz) excluded mask
  const vlfY = yOf(0.04);
  ctx.fillStyle = pal.bg === '#020617' ? 'rgba(2,6,23,0.84)' : 'rgba(226,232,240,0.88)';
  ctx.fillRect(MARGIN.l, vlfY, pw, MARGIN.t + ph - vlfY);

  // Horizontal reference lines
  ctx.strokeStyle = 'rgba(148,163,184,0.28)';
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  for (const f of [0.04, 0.1, 0.15, 0.3, 0.4]) {
    const y = yOf(f);
    ctx.beginPath();
    ctx.moveTo(MARGIN.l, y);
    ctx.lineTo(MARGIN.l + pw, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const tMin = mbd.timesSec.length > 0 ? mbd.timesSec[0] : 0;
  const tSpan = Math.max(1e-3, (mbd.timesSec.length > 0 ? mbd.timesSec[mbd.timesSec.length - 1] : 1) - tMin);

  // 10-Connected CPL Ridges
  const drawRidge = (pts: { tSec: number; freqHz: number }[], stroke: string, label: string) => {
    if (pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const u = Math.max(0, Math.min(1, (pts[i].tSec - tMin) / tSpan));
      const x = MARGIN.l + u * pw;
      const y = yOf(pts[i].freqHz);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const last = pts[pts.length - 1];
    const lx = MARGIN.l + Math.max(0, Math.min(1, (last.tSec - tMin) / tSpan)) * pw;
    const ly = yOf(last.freqHz);
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(lx, ly, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${label} ${last.freqHz.toFixed(3)} Hz`, MARGIN.l + pw - 6, Math.max(MARGIN.t + 14, ly - 4));
    ctx.restore();
  };

  drawRidge(mbd.lfRidge, '#fbbf24', plain ? 'Slow' : 'LF IF');
  drawRidge(mbd.hfRidge, '#22d3ee', plain ? 'Breath' : 'HF IF');

  // Axes
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  [0.04, 0.1, 0.15, 0.25, 0.4].forEach(f => {
    ctx.fillText(f.toFixed(2), MARGIN.l - 6, yOf(f));
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(
    plain
      ? `VLF excluded (<0.04 Hz) · SNR ${mbd.snrDb.toFixed(1)} dB`
      : `MBD β=${mbd.beta.toFixed(3)} · 10-Connected CPL · SNR ${mbd.snrDb.toFixed(1)} dB${mbd.tfpfApplied ? ' · TFPF active' : ''}`,
    MARGIN.l + 4,
    4
  );
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'center';
  ctx.fillText('Time → (non-stationary ridge evolution)', MARGIN.l + pw / 2, MARGIN.t + ph + 8);
}

/** Pillar 1: Cerutti-Bianchi-Mainardi Recursive TV-AR Complex z-Plane Pole Trajectory renderer. */
function drawZPlanePoles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tvAr: TvArPoleMetrics | undefined,
  pal: Palette,
  plain = false
) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);

  const cx = width * 0.44;
  const cy = height * 0.52;
  const rUnit = Math.min(width * 0.34, height * 0.41);

  // Damping concentric rings (|z| = 0.5, 0.75, 0.90, 1.00)
  const rings = [
    { r: 0.5, stroke: pal.grid, label: '0.50' },
    { r: 0.75, stroke: pal.grid, label: '0.75' },
    { r: 0.88, stroke: 'rgba(251,191,36,0.38)', label: '0.88' },
    { r: 1.0, stroke: pal.axis, label: '|z|=1' }
  ];
  ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (const rg of rings) {
    ctx.strokeStyle = rg.stroke;
    ctx.lineWidth = rg.r === 1 ? 1.4 : 1;
    ctx.setLineDash(rg.r === 0.88 ? [3, 3] : []);
    ctx.beginPath();
    ctx.arc(cx, cy, rUnit * rg.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Axes
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - rUnit * 1.12, cy);
  ctx.lineTo(cx + rUnit * 1.12, cy);
  ctx.moveTo(cx, cy - rUnit * 1.12);
  ctx.lineTo(cx, cy + rUnit * 1.12);
  ctx.stroke();

  // Radial frequency rays (assuming ~1.1 Hz mean beat rate for guide rays)
  const guideFreqs = [0.1, 0.15, 0.25, 0.4];
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const f of guideFreqs) {
    const theta = Math.min(Math.PI * 0.92, (2 * Math.PI * f) / 1.1);
    const gx = cx + Math.cos(theta) * rUnit;
    const gy = cy - Math.sin(theta) * rUnit;
    ctx.strokeStyle = 'rgba(148,163,184,0.14)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(gx, gy);
    ctx.stroke();
    ctx.fillText(`${f.toFixed(2)}Hz`, gx + 4, gy - 3);
  }

  if (!tvAr || !tvAr.ready) {
    ctx.fillStyle = pal.axis;
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Warming up recursive TV-AR pole tracker…', cx, cy);
    return;
  }

  // Beat-to-beat radial migration trail of dominant pole (upper + conjugate lower)
  if (tvAr.trail.length > 1) {
    for (const sign of [1, -1]) {
      ctx.beginPath();
      tvAr.trail.forEach((pt, idx) => {
        const px = cx + pt.re * rUnit;
        const py = cy - sign * pt.im * rUnit;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = sign === 1 ? 'rgba(34,211,238,0.55)' : 'rgba(34,211,238,0.22)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  // Live conjugate poles
  for (const pole of tvAr.poles) {
    const color = pole.band === 'LF' ? '#fbbf24' : pole.band === 'HF' ? '#22d3ee' : '#94a3b8';
    const isDom = tvAr.dominantPole && Math.abs(pole.freqHz - tvAr.dominantPole.freqHz) < 0.002;
    for (const sign of [1, -1]) {
      if (sign === -1 && pole.im < 0.01) continue;
      const px = cx + pole.re * rUnit;
      const py = cy - sign * pole.im * rUnit;
      ctx.strokeStyle = color;
      ctx.lineWidth = isDom ? 2.2 : 1.4;
      const s = isDom ? 5.5 : 4;
      // Classical pole '×' marker
      ctx.beginPath();
      ctx.moveTo(px - s, py - s);
      ctx.lineTo(px + s, py + s);
      ctx.moveTo(px + s, py - s);
      ctx.lineTo(px - s, py + s);
      ctx.stroke();
      if (isDom && sign === 1) {
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.strokeStyle = tvAr.dampingLossFlag ? '#f43f5e' : color;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }
  }

  // Right-side telemetry readout panel inside canvas
  const rx = Math.max(cx + rUnit + 26, width * 0.68);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = pal.text;
  ctx.fillText(plain ? 'LIVE RESONANCE POLES' : `TV-AR(${tvAr.order}) · w=${tvAr.forgettingFactor}`, rx, 18);

  const dom = tvAr.dominantPole;
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = dom?.band === 'LF' ? '#fbbf24' : '#22d3ee';
  ctx.fillText(`Dom: ${dom ? `${dom.freqHz.toFixed(3)} Hz` : '—'}`, rx, 38);
  ctx.fillStyle = pal.text;
  ctx.fillText(`|z| = ${dom ? dom.radius.toFixed(3) : '—'}`, rx, 56);
  ctx.fillText(`Sharpness: ${Math.round(tvAr.resonanceSharpness)}%`, rx, 74);
  ctx.fillStyle = tvAr.dampingLossFlag ? '#fb7185' : '#34d399';
  ctx.fillText(tvAr.dampingLossFlag ? 'Damping Loss (|z|→1)' : 'Damped & Stable', rx, 94);

  // Legend
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('× LF Pole (0.04–0.15 Hz)', rx, height - 48);
  ctx.fillStyle = '#22d3ee';
  ctx.fillText('× HF Pole (0.15–0.45 Hz)', rx, height - 32);
}

const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const WINDOW_LABEL: Record<AnalysisWindow, string> = { 64: '64 s', 150: '2.5 min', 300: '5 min' };

export const SpectralCoherenceModule: React.FC<Props> = ({
  rrIntervals,
  phiColors,
  isDarkMode = true,
  metrics: _metrics,
  diagnostics,
  recursion: _recursion,
  mbdCpl,
  tvArPoles,
  visualizerData: _visualizerData,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';
  const { isPowered, isMinimized } = props;

  const [bandFocus, setBandFocus] = useState<BandFocus>('ALL');
  const [windowSec, setWindowSec] = useState<AnalysisWindow>(150);
  const [view, setView] = useState<ViewMode>('MBD_CPL');
  const [logY, setLogY] = useState(false);
  const [showPhi, setShowPhi] = useState(true);
  const [frozen, setFrozen] = useState<Snapshot | null>(null);
  const [ghost, setGhost] = useState<Snapshot | null>(null);
  const [showGhost, setShowGhost] = useState(false);
  const [live, setLive] = useState<Snapshot | null>(null);
  const [warmupSec, setWarmupSec] = useState(0);
  const [historyVersion, setHistoryVersion] = useState(0);

  const rrRef = useRef<number[]>(rrIntervals ?? []);
  rrRef.current = rrIntervals ?? [];
  const historyRef = useRef<number[][]>([]);
  const hasBeats = (rrIntervals?.length ?? 0) >= 8;

  // --- Welch PSD on the fixed analysis window, recomputed every UPDATE_MS ----
  // Curve and readouts come from the same analysis, so they can never disagree,
  // and nothing on screen changes faster than once per update.
  useEffect(() => {
    historyRef.current = [];
    setHistoryVersion(v => v + 1);
    if (!isPowered) return;
    const run = () => {
      const a = analyzeRr(rrRef.current, windowSec);
      setWarmupSec(Math.floor(a.dataSec));
      if (!a.ready || !a.summary) {
        setLive(null);
        return;
      }
      setLive({
        freqs: a.freqs,
        psd: a.psd,
        summary: a.summary,
        dataSec: a.dataSec,
        segments: a.segments,
        artifacts: a.artifacts,
        artifactPct: a.artifactPct,
        vlfValid: a.vlfValid,
        vlfDataSec: a.vlfDataSec,
        windowSec,
        takenAt: Date.now()
      });
      const rows = historyRef.current;
      rows.push(a.psd);
      if (rows.length > HISTORY_MAX) rows.shift();
      setHistoryVersion(v => v + 1);
    };
    run();
    const id = window.setInterval(run, UPDATE_MS);
    return () => window.clearInterval(id);
    // hasBeats restarts the timer the moment a sensor starts delivering beats
  }, [windowSec, isPowered, hasBeats]);

  // Freeze holds the curve AND every readout: everything below reads from `shown`.
  const shown = frozen ?? live;
  const sum = shown?.summary ?? null;
  const ghostPsd = showGhost && ghost && !frozen && live && ghost.freqs.length === live.freqs.length ? ghost.psd : null;
  const domain = BAND_DOMAINS[bandFocus];
  const vlfDim = !shown || !shown.vlfValid;
  const pal = useMemo(() => paletteFor(isDarkMode), [isDarkMode]);

  // --- Canvas drawing: the curve glides between updates, it never snaps -----
  const fluidRef = useRef(new SpectrumFluid({ omega: DRAW_OMEGA, floor: 0 }));
  const hoverRef = useRef<number | null>(null);

  const targetYMax = useMemo(() => {
    if (!shown) return 1;
    let m = 0;
    const scan = (arr: number[]) => {
      for (let i = 0; i < arr.length; i++) {
        const f = shown.freqs[i];
        if (f >= domain[0] && f <= domain[1] && arr[i] > m) m = arr[i];
      }
    };
    scan(shown.psd);
    if (ghostPsd) scan(ghostPsd);
    return niceCeil(Math.max(1, m * 1.05));
  }, [shown, ghostPsd, domain]);

  const onDraw = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const fluid = fluidRef.current;
      if (!shown) {
        fluid.reset();
        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = pal.axis;
        ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          warmupSec > 0
            ? `Gathering heartbeats: ${Math.min(warmupSec, SEGMENT_SEC)} of ${SEGMENT_SEC} s needed for the first spectrum`
            : 'Waiting for heartbeats…',
          width / 2,
          height / 2
        );
        return;
      }
      // Superfluid: bins spring toward the latest spectrum; the 1-2-5 ceiling
      // rises quickly (no clipping) and eases down slowly. Freeze holds exactly.
      if (frozen) {
        fluid.snap(shown.freqs, shown.psd);
        fluid.ceiling = targetYMax;
      } else {
        fluid.step(shown.freqs, shown.psd, dt);
        fluid.stepCeiling(targetYMax, dt, 4, 0.9);
      }
      drawSpectrum(ctx, width, height, {
        freqs: fluid.freqs,
        psd: fluid.values,
        measured: shown.psd,
        ghost: ghostPsd,
        domain,
        logY,
        yMax: fluid.ceiling,
        summary: sum,
        showPhi,
        phiColors,
        vlfDim,
        hoverF: hoverRef.current,
        pal,
        plain: isIntuitive
      });
    },
    [shown, frozen, warmupSec, targetYMax, ghostPsd, domain, logY, sum, showPhi, phiColors, vlfDim, pal, isIntuitive]
  );

  const onDrawHistory = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      drawHistory(ctx, width, height, live?.freqs ?? [], historyRef.current, domain, pal, isIntuitive);
    },
    // historyVersion drives redraws; the frequency grid is fixed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [historyVersion, domain, pal, live?.freqs.length, isIntuitive]
  );

  const onDrawMbd = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      drawMbdCpl(ctx, width, height, mbdCpl, pal, isIntuitive);
    },
    [mbdCpl, pal, isIntuitive]
  );

  const onDrawZPoles = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      drawZPlanePoles(ctx, width, height, tvArPoles, pal, isIntuitive);
    },
    [tvArPoles, pal, isIntuitive]
  );

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pw = rect.width - MARGIN.l - MARGIN.r;
    const x = e.clientX - rect.left - MARGIN.l;
    hoverRef.current = x < 0 || x > pw ? null : domain[0] + (x / pw) * (domain[1] - domain[0]);
  };

  // --- Freeze / ghost / export ---------------------------------------------
  const handleToggleFreeze = () => {
    if (frozen) {
      setGhost(frozen);
      setFrozen(null);
    } else if (live) {
      setFrozen(live);
    }
  };

  const fmtHz = (v: number | null, digits = 3) => (v === null ? '—' : v.toFixed(digits));

  const exportPng = () => {
    if (!shown) return;
    const W = 1200, H = 640, head = 70;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = pal.text;
    ctx.font = '600 22px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(isIntuitive ? 'Heart Rhythm Smoothness' : 'Spectral Coherence · Welch PSD', 24, 18);
    ctx.font = '14px ui-monospace, SFMono-Regular, Menlo, monospace';
    const s = shown.summary;
    ctx.fillText(
      `${new Date(shown.takenAt).toLocaleString()} · ${Math.round(shown.dataSec)} s window (${shown.segments}×${SEGMENT_SEC} s) · ` +
        `coherence ratio ${s.coherenceRatio.toFixed(2)} · peak ${fmtHz(s.peakFreq)} Hz · LF/HF ${s.lfHf === null ? '—' : s.lfHf.toFixed(2)}`,
      24,
      46
    );
    ctx.save();
    ctx.translate(0, head);
    drawSpectrum(ctx, W, H - head, {
      freqs: shown.freqs,
      psd: shown.psd,
      measured: shown.psd,
      ghost: ghostPsd,
      domain,
      logY,
      yMax: targetYMax,
      summary: s,
      showPhi,
      phiColors,
      vlfDim,
      hoverF: null,
      pal,
      plain: isIntuitive
    });
    ctx.restore();
    c.toBlob(b => b && downloadBlob(b, `spectral-psd-${shown.takenAt}.png`), 'image/png');
  };

  const exportCsv = () => {
    if (!shown) return;
    const s = shown.summary;
    const n = (v: number | null, d: number) => (v === null ? '' : v.toFixed(d));
    const offlineIci =
      rrIntervals && rrIntervals.length >= 20 ? computeIciPrecisionTfd(rrIntervals) : diagnostics?.iciPrecision;
    const lines = [
      `# Spectral Coherence export ${new Date(shown.takenAt).toISOString()}`,
      `# window_s=${shown.windowSec},data_s=${shown.dataSec.toFixed(0)},segments=${shown.segments},segment_s=${SEGMENT_SEC},overlap=50%+,window_fn=hann,resample_hz=4,artifacts_corrected=${shown.artifacts}`,
      `# vlf_ms2=${n(s.vlf, 2)},lf_ms2=${s.lf.toFixed(2)},hf_ms2=${s.hf.toFixed(2)},total_ms2=${s.total.toFixed(2)},lf_hf=${n(s.lfHf, 3)},lf_nu=${s.lfNu.toFixed(1)},hf_nu=${s.hfNu.toFixed(1)}`,
      `# peak_hz=${n(s.peakFreq, 4)},peak_power_ms2=${s.peakPower.toFixed(2)},coherence_ratio=${s.coherenceRatio.toFixed(3)},peak_share=${s.peakShare.toFixed(3)},fwhm_hz=${n(s.peakFwhm, 4)}`,
      offlineIci?.ready
        ? `# offline_ici_lf_hz=${offlineIci.lfFreqHz.toFixed(4)},offline_ici_hf_hz=${offlineIci.hfFreqHz.toFixed(4)},ici_lag_window_samp=${offlineIci.adaptiveLagWindow},ici_tfpf_engaged=${offlineIci.tfpfApplied},snr_db=${offlineIci.snrDb.toFixed(2)}`
        : `# offline_ici=insufficient_beats`,
      ghostPsd ? 'freq_hz,psd_ms2_per_hz,ghost_psd_ms2_per_hz' : 'freq_hz,psd_ms2_per_hz'
    ];
    shown.freqs.forEach((f, i) => {
      lines.push(
        ghostPsd
          ? `${f.toFixed(5)},${shown.psd[i].toFixed(4)},${ghostPsd[i].toFixed(4)}`
          : `${f.toFixed(5)},${shown.psd[i].toFixed(4)}`
      );
    });
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), `spectral-psd-${shown.takenAt}.csv`);
  };

  // --- Derived display values (all from `shown`, so Freeze holds them too) ---
  const cohRatio = sum?.coherenceRatio ?? 0;
  const sharePct = (sum?.peakShare ?? 0) * 100;
  const peakF = sum?.peakFreq ?? null;
  const locked = cohRatio >= 1;
  const accent = !sum
    ? isDarkMode ? '#94a3b8' : '#64748b'
    : locked
      ? isDarkMode ? '#22d3ee' : '#0e7490'
      : isDarkMode ? '#f59e0b' : '#b45309';

  const cohWord = !sum ? '—' : cohRatio >= 3 ? 'Very smooth' : cohRatio >= 1 ? 'Smooth' : cohRatio >= 0.5 ? 'Settling' : 'Scattered';
  const perMin = peakF !== null ? (peakF * 60).toFixed(1) : null;
  const phiSharePct = sum && sum.phi.share !== null ? sum.phi.share * 100 : null;
  const phiChancePct = sum && sum.phi.chance !== null ? sum.phi.chance * 100 : null;
  const noisy = !!shown && shown.artifactPct > 5;

  const coachingCue = !sum
    ? isIntuitive
      ? 'Sit comfortably and breathe normally. The first picture of your rhythm appears after about a minute.'
      : `Buffering beats: the first Welch estimate needs one full ${SEGMENT_SEC} s segment.`
    : isIntuitive
      ? peakF === null
        ? 'No single rhythm stands out yet. Slow, even breathing near 6 breaths a minute gathers it into one tall hill.'
        : locked
          ? `Your heart rhythm is ${cohWord.toLowerCase()}: most of its rise and fall follows one steady wave, about ${perMin} per minute.`
          : `Your rhythm is ${cohWord.toLowerCase()}. Slow, even breathing near 6 breaths a minute gathers it into one tall hill.`
      : isFrontier
        ? sum.phi.f0 === null
          ? 'No dominant peak, so f₀ is undefined and no Φ cascade is drawn.'
          : `f₀ = ${sum.phi.f0.toFixed(3)} Hz measured from this spectrum. Φ-window share ${phiSharePct?.toFixed(0) ?? '—'}% against ${phiChancePct?.toFixed(0) ?? '—'}% expected from a flat spectrum.`
        : peakF === null
          ? 'No peak in 0.04–0.26 Hz holds 5% of total power. Paced breathing near 0.10 Hz typically consolidates power into one LF peak.'
          : locked
            ? `Peak ${peakF.toFixed(3)} Hz holds ${sharePct.toFixed(0)}% of total power (ratio ${cohRatio.toFixed(2)}), consistent with respiratory–baroreflex coupling.`
            : `Peak ${peakF.toFixed(3)} Hz, ratio ${cohRatio.toFixed(2)}. Paced breathing near 0.10 Hz typically consolidates power into one LF peak.`;

  const labels = isIntuitive
    ? { coh: 'Rhythm Smoothness', peak: 'Main Rhythm', bal: 'Slow vs. Fast Swings', phi: 'Golden Spacing' }
    : isFrontier
      ? { coh: 'Coherence Ratio', peak: 'Fundamental f₀', bal: 'LF / HF Ratio', phi: 'Φ Window Share' }
      : { coh: 'Coherence Ratio', peak: 'Peak Frequency', bal: 'LF / HF Ratio', phi: 'Φ Window Share' };

  const panelBorder = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const badge = (tone: 'ok' | 'warn' | 'muted') =>
    `px-1.5 py-0.5 rounded border ${
      tone === 'ok'
        ? isDarkMode ? 'text-emerald-300 border-emerald-500/40' : 'text-emerald-700 border-emerald-400'
        : tone === 'warn'
          ? isDarkMode ? 'text-amber-300 border-amber-500/40' : 'text-amber-700 border-amber-400'
          : isDarkMode ? 'text-slate-400 border-slate-700' : 'text-slate-500 border-slate-300'
    }`;

  const bandCell = (name: string, range: [number, number], p: number | null, ln: number | null, dim = false) => (
    <span className={dim ? mutedText : ''}>
      {isIntuitive
        ? `${name}: ${p === null ? '—' : fmtPow(p)}`
        : `${name} ${range[0]}–${range[1]} Hz: ${p === null ? '—' : `${fmtPow(p)} ms² · ln ${ln === null ? '—' : ln.toFixed(2)}`}`}
    </span>
  );

  return (
    <ModuleWrapper
      title={{ intuitive: 'Heart Rhythm Smoothness', empirical: 'Spectral Coherence & Φ Cascade' }}
      subtitle={isIntuitive ? 'How smoothly your heart rhythm rises and falls' : 'Welch PSD · Power Bands · Golden-Ratio Harmonics'}
      icon={<Sparkles size={16} />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'Rhythm' : 'Coh'}
          value={!sum ? '—' : isIntuitive ? cohWord : cohRatio.toFixed(2)}
          unit={isIntuitive || !sum ? undefined : 'ratio'}
          accentColor={accent}
        />
      }
      coachingPrefix={
        !sum ? 'Warming Up' : isIntuitive ? (locked ? 'In Rhythm' : 'Settling') : locked ? 'Narrowband Lock' : 'Spectral Balance'
      }
      coachingAccentColor={accent}
      coachingCue={coachingCue}
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<ViewMode>
                ariaLabel="Spectral engine mode"
                value={view}
                onChange={v => setView(v)}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'MBD_CPL', label: isIntuitive ? 'Live Ridges' : 'MBD + CPL' },
                  { value: 'Z_POLES', label: isIntuitive ? 'Resonance Poles' : 'z-Plane Poles' },
                  { value: 'SPECTRUM', label: isIntuitive ? 'Classic Curve' : 'Classic Welch' },
                  { value: 'HISTORY', label: 'History' }
                ]}
              />
              {(view === 'SPECTRUM' || view === 'HISTORY') && (
                <ActionSegmentedControl<BandFocus>
                  ariaLabel={isIntuitive ? 'Which speed of swings to show' : 'Frequency band focus'}
                  value={bandFocus}
                  onChange={v => setBandFocus(v)}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'ALL', label: 'All' },
                    { value: 'VLF', label: isIntuitive ? 'Very slow' : 'VLF' },
                    { value: 'LF', label: isIntuitive ? 'Slow' : 'LF' },
                    { value: 'HF', label: isIntuitive ? 'Breathing' : 'HF' }
                  ]}
                />
              )}
              {view === 'SPECTRUM' && (
                <ActionSegmentedControl<AnalysisWindow>
                  ariaLabel={isIntuitive ? 'How much time to look at' : 'Analysis window length'}
                  value={windowSec}
                  onChange={v => setWindowSec(v)}
                  accent="amber"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 64, label: isIntuitive ? '1 min' : '64 s' },
                    { value: 150, label: isIntuitive ? '2½ min' : '2.5 m' },
                    { value: 300, label: isIntuitive ? '5 min' : '5 m' }
                  ]}
                />
              )}
            </>
          }
          right={
            view === 'SPECTRUM' ? (
              <>
                <ActionToggleButton
                  active={logY}
                  onClick={() => setLogY(v => !v)}
                  label={isIntuitive ? 'Show small' : 'Log Y'}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  title={isIntuitive ? 'Squash the tall hill so the smaller bumps stay visible' : 'Logarithmic power axis so HF stays visible next to a tall LF peak'}
                />
                <ActionToggleButton
                  active={showPhi}
                  onClick={() => setShowPhi(v => !v)}
                  icon={<Eye size={12} />}
                  label={isIntuitive ? 'Golden' : 'Φ'}
                  accent="amber"
                  isDarkMode={isDarkMode}
                  title={isIntuitive ? 'Show or hide the golden-ratio marks next to your main rhythm' : 'Show or hide golden-ratio markers at f₀, Φ·f₀ and Φ²·f₀'}
                />
                <ActionToggleButton
                  active={!!frozen}
                  onClick={handleToggleFreeze}
                  icon={frozen ? <Play size={11} /> : <Pause size={11} />}
                  label={frozen ? 'Resume' : 'Freeze'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={isIntuitive ? 'Pause the picture and numbers.' : 'Freeze the spectrum and every readout together.'}
                  disabled={!live && !frozen}
                />
                <ActionToggleButton
                  active={showGhost}
                  onClick={() => setShowGhost(v => !v)}
                  icon={<Ghost size={12} />}
                  label={isIntuitive ? 'Outline' : 'Ghost'}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  title={isIntuitive ? 'Show the paused curve faintly behind the live one' : 'Overlay the last frozen spectrum on the live one'}
                  disabled={!ghost}
                />
              </>
            ) : (
              <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                {view === 'MBD_CPL'
                  ? mbdCpl?.ready
                    ? `LF ${mbdCpl.currentLfHz.toFixed(3)} Hz · HF ${mbdCpl.currentHfHz.toFixed(3)} Hz · SNR ${mbdCpl.snrDb.toFixed(1)} dB`
                    : 'MBD β=0.015 · VLF <0.04 Hz excluded'
                  : view === 'Z_POLES'
                    ? tvArPoles?.dominantPole
                      ? `|z|=${tvArPoles.dominantPole.radius.toFixed(3)} · ${tvArPoles.dominantPole.freqHz.toFixed(3)} Hz · w=${tvArPoles.forgettingFactor}`
                      : 'Recursive TV-AR Complex Plane'
                    : '5-second Spectral Waterfall'}
              </span>
            )
          }
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label={labels.coh}
            value={!sum ? '—' : isIntuitive ? cohWord : cohRatio.toFixed(2)}
            unit={isIntuitive || !sum ? undefined : 'ratio'}
            sublabel={
              !sum
                ? 'Warming up'
                : isIntuitive
                  ? `${sharePct.toFixed(0)}% follows one wave`
                  : `peak holds ${sharePct.toFixed(0)}% of total`
            }
            tooltip={isIntuitive ? 'How much of your heart rhythm follows one steady, smooth wave. Higher means smoother and more even.' : "Power within ±0.015 Hz of the tallest 0.04–0.26 Hz peak, divided by all other power from 0.0033 to 0.40 Hz (McCraty & Childre). 1 means the peak equals everything else. A perfectly steady rhythm reaches about 8 to 9 with 64 s segments."}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.peak}
            value={peakF === null ? '—' : isIntuitive ? perMin ?? '—' : peakF.toFixed(3)}
            unit={peakF === null ? undefined : isIntuitive ? '/min' : 'Hz'}
            sublabel={
              !sum
                ? 'Warming up'
                : peakF === null
                  ? isIntuitive ? 'No main wave yet' : 'No clear peak'
                  : isIntuitive
                    ? 'waves per minute'
                    : `${perMin}/min · width ${fmtHz(sum.peakFwhm)} Hz`
            }
            tooltip={isIntuitive ? 'How many times a minute your heart rate drifts up and back down in its strongest wave.' : `Tallest peak between 0.04 and 0.26 Hz. Width is the full width at half maximum; this estimator cannot show a peak narrower than ${RESOLUTION_HZ.toFixed(3)} Hz.`}
            accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.bal}
            value={!sum || sum.lfHf === null ? '—' : sum.lfHf >= 100 ? '>100' : sum.lfHf.toFixed(2)}
            unit={!sum || sum.lfHf === null || isIntuitive ? undefined : 'ratio'}
            sublabel={
              !sum
                ? 'Warming up'
                : isIntuitive
                  ? `slow ${Math.round(sum.lfNu)}% · fast ${Math.round(sum.hfNu)}%`
                  : `LF ${Math.round(sum.lfNu)} nu · HF ${Math.round(sum.hfNu)} nu`
            }
            tooltip={isIntuitive ? 'Compares slow swings with fast, breath-paced swings. Slow breathing shifts it toward slow. It is not a stress score.' : "LF/HF is shaped mostly by breathing rate: slow breathing moves breath-driven power into LF. Read it as context, not as a stress score."}
            accentColor={isDarkMode ? '#34d399' : '#047857'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.phi}
            value={phiSharePct === null ? '—' : phiSharePct.toFixed(0)}
            unit={phiSharePct === null ? undefined : '%'}
            sublabel={
              !sum
                ? 'Warming up'
                : sum.phi.f0 === null
                  ? isIntuitive ? 'No main wave yet' : 'f₀ undefined: no peak'
                  : isIntuitive
                    ? `chance alone gives ${phiChancePct === null ? '—' : phiChancePct.toFixed(0)}%`
                    : `vs ${phiChancePct === null ? '—' : phiChancePct.toFixed(0)}% if flat · f₀ ${sum.phi.f0.toFixed(3)}`
            }
            tooltip={isIntuitive ? 'How much of the leftover rhythm sits at golden-ratio steps from your main wave. Only a number well above the chance level means anything. Experimental.' : "Share of off-peak power lying within ±0.015 Hz of Φ·f₀ and Φ²·f₀, where f₀ is the peak measured from this spectrum. The flat-spectrum level is what random noise would give; only values clearly above it mean anything. Exploratory, not a validated measure."}
            accentColor={isDarkMode ? '#e879f9' : '#a21caf'}
            isDarkMode={isDarkMode}
          />
        </div>

        <div className={`relative w-full h-60 rounded-xl border overflow-hidden ${panelBorder}`}>
          {view === 'MBD_CPL' ? (
            <CanvasStage
              onDraw={onDrawMbd}
              mode="ondemand"
              redrawKey={`mbd-${mbdCpl?.currentLfHz ?? 0}-${mbdCpl?.currentHfHz ?? 0}-${mbdCpl?.lfRidge?.length ?? 0}-${isDarkMode}-${globalLens}`}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Modified B-Distribution time-frequency heatmap with 10-connected LF and HF component linking ridges"
            />
          ) : view === 'Z_POLES' ? (
            <CanvasStage
              onDraw={onDrawZPoles}
              mode="ondemand"
              redrawKey={`zpoles-${tvArPoles?.dominantPole?.radius ?? 0}-${tvArPoles?.dominantPole?.freqHz ?? 0}-${tvArPoles?.trail?.length ?? 0}-${isDarkMode}-${globalLens}`}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Recursive Time-Variant AR complex z-plane conjugate pole trajectory inside unit circle"
            />
          ) : view === 'SPECTRUM' ? (
            <div className="w-full h-full" onMouseMove={handleMove} onMouseLeave={() => (hoverRef.current = null)}>
              <CanvasStage
                onDraw={onDraw}
                mode="continuous"
                maxFps={60}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel={isIntuitive ? 'Picture of how strongly your heart rhythm swings at each speed' : 'Heart rate variability power spectral density with VLF, LF and HF bands'}
              />
            </div>
          ) : (
            <CanvasStage
              onDraw={onDrawHistory}
              mode="ondemand"
              redrawKey={`${historyVersion}-${bandFocus}-${isDarkMode}-${globalLens}`}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'How your rhythm changed over the last few minutes' : 'Spectral history waterfall'}
            />
          )}
          {frozen && view === 'SPECTRUM' && (
            <span
              className={`absolute top-2 right-2 text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                isDarkMode ? 'bg-slate-900/80 border-cyan-500/40 text-cyan-300' : 'bg-white/90 border-cyan-400 text-cyan-700'
              }`}
            >
              {isIntuitive ? 'Paused' : 'FROZEN'} {new Date(frozen.takenAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {/* Absolute band powers + data quality */}
        <div
          className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 rounded-lg border text-[11px] font-mono tabular-nums ${
            isDarkMode ? 'bg-slate-900/40 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          {bandCell(isIntuitive ? 'Very slow' : 'VLF', BANDS.VLF, sum ? sum.vlf : null, sum ? sum.lnVlf : null, vlfDim)}
          {bandCell(isIntuitive ? 'Slow' : 'LF', BANDS.LF, sum ? sum.lf : null, sum ? sum.lnLf : null)}
          {bandCell(isIntuitive ? 'Breathing' : 'HF', BANDS.HF, sum ? sum.hf : null, sum ? sum.lnHf : null)}
          <span className="flex flex-wrap items-center gap-2 ml-auto">
            {shown && (
              <span
                className={badge(shown.vlfValid ? 'ok' : 'warn')}
                title={isIntuitive ? 'The very slow swings take minutes each, so this needs 5 minutes of heartbeats first.' : 'VLF cycles last 25 s to 5 min, so it is measured from a separate 5-minute spectrum and stays blank until 5 minutes of beats exist.'}
              >
                {isIntuitive
                  ? shown.vlfValid ? 'Very slow: ready' : `Very slow: ${Math.floor(shown.vlfDataSec)} of ${VLF_SEC} s`
                  : shown.vlfValid ? 'VLF from 5 min' : `VLF warming up ${Math.floor(shown.vlfDataSec)}/${VLF_SEC} s`}
              </span>
            )}
            {noisy && shown && (
              <span className={badge('warn')} title={isIntuitive ? 'Some heartbeats were missed or noisy and had to be fixed, so these numbers are less reliable.' : 'More than 5% of beats needed correction; spectral values are less reliable.'}>
                {shown.artifactPct.toFixed(0)}% {isIntuitive ? 'beats fixed' : 'beats corrected'}
              </span>
            )}
            <span className={mutedText}>
              {shown && isIntuitive
                ? `Looking at ${WINDOW_LABEL[shown.windowSec]}${shown.dataSec < shown.windowSec ? ` (filling, ${Math.floor(shown.dataSec)} s so far)` : ''}`
                : shown
                ? `${WINDOW_LABEL[shown.windowSec]} window${shown.dataSec < shown.windowSec ? ` (filling ${Math.floor(shown.dataSec)} s)` : ''} · ${shown.segments}×${SEGMENT_SEC} s Hann${shown.segments === 1 ? ' (single segment, noisier)' : ''}`
                : isIntuitive
                  ? `gathering ${Math.min(warmupSec, SEGMENT_SEC)} of ${SEGMENT_SEC} s`
                  : `buffering ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <ActionToggleButton onClick={exportPng} icon={<Download size={12} />} label="PNG" accent="cyan" isDarkMode={isDarkMode} title={isIntuitive ? 'Save this picture' : 'Download the current spectrum as an image'} disabled={!shown} />
          <ActionToggleButton onClick={exportCsv} icon={<FileText size={12} />} label="CSV + ICI" accent="cyan" isDarkMode={isDarkMode} title={isIntuitive ? 'Save the numbers as a spreadsheet file' : 'Download frequencies, PSD, band powers, and automatic offline ICI precision analysis as CSV'} disabled={!shown} />
        </div>

        {/* Track 1 & 4: ICI Precision + TFPF Strip, CGSA Fractal/Harmonic Separation, and HR-Corrected HRV Toggle */}
        {diagnostics && (
          <>
            <IciPrecisionStrip metrics={diagnostics} rrIntervals={rrIntervals} />
            <CgsaSeparationPanel metrics={diagnostics} />
            <HrCorrectionToggleStrip metrics={diagnostics} compact />
          </>
        )}

        <DualLensPanel
          isDarkMode={isDarkMode}
          laymanTitle="Tracking drifting waves without blurring them"
          laymanBody="Classic heart-rhythm charts blur rapid shifts when your breathing or stress changes mid-minute. The live ridge view tracks your slow baroreflex wave (gold) and faster breathing wave (cyan) moment by moment, while the Resonance Poles view shows how tightly your rhythm is ringing toward pure resonance."
          laymanTakeaway="Breathe slowly and evenly, about 6 breaths a minute, and watch the gold ridge sharpen while the pole glides outward toward the unit circle."
          classicalTitle="Modified B-Distribution (MBD) + 10-Connected CPL & Recursive TV-AR Poles"
          classicalBody={`Detrended RR intervals are lifted into an analytic signal via the Hilbert transform and mapped through a lag-independent Modified B-Distribution (β = 0.015) that suppresses Wigner-Ville cross-terms between LF and HF. A 10-connected directional Component Linking (CPL) pass extracts continuous instantaneous frequency f_m(t) and amplitude a_m(t) ridges while excluding VLF (< 0.04 Hz). Concurrently, a recursive Time-Variant AR (TV-AR, forgetting factor w = 0.96) updates conjugate z-plane poles per beat; radial migration toward |z| → 1 visualizes resonance sharpening and damping loss.`}
          classicalFormula="G_β(t) = cosh^(-2β)(t) / ∫ cosh^(-2β)(ζ) dζ  ·  Δz_i = Σ (∂z_i / ∂a_k) Δa_k"
          frontierTitle="Non-Stationary Autonomic Wave & Φ Harmonic Nesting"
          frontierBody="Tracking instantaneous frequency trajectories without predefined band fences reveals how baroreflex and respiratory oscillators drift, lock, and occasionally nest near golden-mean spacing (f₀, Φ·f₀, Φ²·f₀) during deep parasympathetic resonance."
          frontierCitation="Dong et al. (2012) IEEE ISSPA · Cerutti, Bianchi & Mainardi (1995) · Task Force (1996)"
        />
      </div>
    </ModuleWrapper>
  );
};
