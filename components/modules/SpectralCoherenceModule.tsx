import { fitBannerSegments, fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Pause,
  Play,
  Eye,
  Download,
  FileText,
  Ghost,
  Wind,
  Square,
  ChevronDown,
  ChevronUp,
  AlertTriangle
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import {
  DiagnosticsMetrics,
  SpectralMetrics,
  RecursionMetrics,
  MbdCplMetrics,
  TvArPoleMetrics
} from '../../types';
import { SpectrumPoint } from '../DiagnosticsSpectrogram';
import { DualLensPanel, MetricReadout, GlobalLensContext } from '../shared/DualLensCard';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { computeIciPrecisionTfd } from '../../services/advancedNeurocardiologyDsp';
import { reconstructBeatsKamath } from '../../services/beatReconstruction';
import { breathSessionBridge, type DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { spectralCoherenceAudio } from '../../services/spectralAudio';
import { SpectralIntuitiveBento } from './spectral/SpectralIntuitiveBento';
import { SpectralEmpiricalBento } from './spectral/SpectralEmpiricalBento';
import { fade, getChartColors, setChartFont, type ChartColors } from '../../services/chartColors';
import { useChartColors } from '../../hooks/useChartColors';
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
import {
  buildSpectralCsv,
  canPersistSpectralRecords,
  classifyCoherenceState,
  computeAdaptiveTickStep,
  computeDomainYMax,
  computeLiveBeatSamplingRateHz,
  computeWaterfallLogRange,
  deconflictLabelPositions,
  evaluateSpectralSqi,
  loadSpectralRecords,
  mergeSpectralRecords,
  resolveSpectralProvenance,
  rrBufferSignature,
  saveSpectralRecords,
  type SpectralPersonalRecords,
  type SpectralSnapshotData
} from '../../services/spectralDsp';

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
  /** Optional SQI & hardware provenance props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  chestRespBpm?: number;
  /** Optional unified Breath Pacer linkage (never spawns an internal duplicate pacer). */
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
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
type ViewMode = 'MBD_CPL' | 'Z_POLES' | 'SPECTRUM' | 'CGSA' | 'HISTORY';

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
const DRAW_OMEGA = 2.4;
const HISTORY_MAX = 60; // 5 min at one row per update
const SIGNAL_STALE_MS = 10000;
const TARGET_COHERENCE_BREATH_BPM = 6.0;
const INHALE_FRAC = 0.42;

/** Which colors a cached heat map was painted in. */
const heatKey = (c: ChartColors): string => c.surface + c.heart + c.ink;
let heatLut: { key: string; lut: Uint8ClampedArray } | null = null;

/** 256 steps from the empty picture through the heart color to a stronger tone at the peak. */
function getHeatLut(): Uint8ClampedArray {
  const c = getChartColors();
  const key = heatKey(c);
  if (heatLut?.key === key) return heatLut.lut;
  const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const [low, mid, ink] = [rgb(c.surface), rgb(c.heart), rgb(c.ink)];
  const high = mid.map((v, i) => v + (ink[i] - v) * 0.5);
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i += 1) {
    const t = i / 255;
    const [from, to, u] = t < 0.75 ? [low, mid, t / 0.75] : [mid, high, (t - 0.75) / 0.25];
    for (let k = 0; k < 3; k += 1) lut[i * 4 + k] = from[k] + (to[k] - from[k]) * u;
    lut[i * 4 + 3] = 255;
  }
  heatLut = { key, lut };
  return lut;
}

interface Palette {
  bg: string;
  grid: string;
  axis: string;
  text: string;
  textStrong: string;
  line: string;
  heartText: string;
  ghost: string;
  vlf: string;
  vlfDim: string;
  lf: string;
  lfLabel: string;
  hf: string;
  peak: string;
  lfStroke: string;
  hfStroke: string;
  breath: string;
  breathText: string;
  neutral: string;
  cursor: string;
  ok: string;
  warn: string;
  danger: string;
  attentionText: string;
  halo: string;
  probeBg: string;
  probeBorder: string;
  vlfMask: string;
  phiLight: [string, string, string];
}

const paletteFrom = (c: ChartColors): Palette => ({
  bg: c.surface,
  grid: c.grid,
  axis: c.muted,
  text: c.muted,
  textStrong: c.ink,
  line: c.heart,
  heartText: c.heartText,
  ghost: fade(c.neutral, 0.65),
  vlf: fade(c.neutral, c.isDark ? 0.10 : 0.08),
  vlfDim: fade(c.muted, 0.06),
  lf: c.zoneFill,
  lfLabel: c.zoneText,
  hf: fade(c.breath, c.isDark ? 0.10 : 0.08),
  peak: fade(c.heart, c.isDark ? 0.20 : 0.16),
  lfStroke: c.heart,
  hfStroke: c.breath,
  breath: c.breath,
  breathText: c.breathText,
  neutral: c.neutral,
  cursor: c.cursor,
  ok: c.heart,
  warn: c.attention,
  danger: c.attention,
  attentionText: c.attentionText,
  halo: fade(c.surface, c.isDark ? 0.84 : 0.88),
  probeBg: c.tipBg,
  probeBorder: c.tipBorder,
  vlfMask: fade(c.surface, c.isDark ? 0.84 : 0.88),
  phiLight: [c.heart, c.heartSoft, c.breath]
});

const MARGIN = { l: 48, r: 14, t: 22, b: 30 };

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
  peakGlideHz: number | null;
  peakSamplePower: number;
  breathFreqHz: number | null;
  showPhi: boolean;
  phiColors: string[];
  isDarkMode: boolean;
  vlfDim: boolean;
  hoverF: number | null;
  pal: Palette;
  plain?: boolean;
  xsBuf?: Float32Array;
  ysBuf?: Float32Array;
}

const trim = (v: number) => (v >= 100 || Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1));
const fmtPow = (v: number) =>
  !Number.isFinite(v)
    ? '0'
    : v >= 1e6
      ? `${trim(v / 1e6)}M`
      : v >= 1000
        ? `${trim(v / 1000)}k`
        : v >= 10
          ? v.toFixed(0)
          : v > 0 && v < 0.1
            ? v.toFixed(2)
            : v.toFixed(1);

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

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
    return MARGIN.t + ph - (Math.min(Math.max(0, p), yTop) / yTop) * ph;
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
  band(BANDS.VLF[0], BANDS.VLF[1], s.vlfDim ? pal.vlfDim : pal.vlf);
  band(BANDS.LF[0], BANDS.LF[1], pal.lf);
  band(BANDS.HF[0], BANDS.HF[1], pal.hf);

  // Grid + responsive axes (zero tick collisions on narrow widths)
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  setChartFont(ctx, 10, 'number', 500);
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const span = f1 - f0;
  const tickStep = computeAdaptiveTickStep(span, pw, 48);
  for (let f = Math.ceil(f0 / tickStep - 1e-9) * tickStep; f <= f1 + 1e-9; f += tickStep) {
    const x = xOf(f);
    ctx.beginPath();
    ctx.moveTo(x, MARGIN.t);
    ctx.lineTo(x, MARGIN.t + ph);
    ctx.stroke();
    ctx.fillText(s.plain ? `${(f * 60).toFixed(0)}` : f.toFixed(2), x, MARGIN.t + ph + 6);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const yTicks = s.logY
    ? [yTop * 1e-3, yTop * 1e-2, yTop * 1e-1, yTop]
    : [0, yTop * 0.25, yTop * 0.5, yTop * 0.75, yTop];
  for (const v of yTicks) {
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(MARGIN.l, y);
    ctx.lineTo(MARGIN.l + pw, y);
    ctx.stroke();
    ctx.fillText(fmtPow(v), MARGIN.l - 6, y);
  }
  setChartFont(ctx, 10, s.plain ? 'body' : 'number', 500);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(
    s.plain ? (s.logY ? 'strength (log)' : 'strength') : s.logY ? 'ms²/Hz (log)' : 'ms²/Hz',
    4,
    4
  );
  setChartFont(ctx, 10, 'number', 500);
  ctx.textAlign = 'right';
  ctx.fillText(s.plain ? '/min' : 'Hz', MARGIN.l - 6, MARGIN.t + ph + 6);

  // Band labels (skip/abbreviate if band pixel span is too narrow to prevent overlap)
  setChartFont(ctx, 10, 'body', 500);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const drawBandLbl = (lo: number, hi: number, full: string, short: string, color: string) => {
    const a = Math.max(f0, lo);
    const b = Math.min(f1, hi);
    if (b <= a) return;
    const availW = xOf(b) - xOf(a) - 6;
    if (availW < 18) return;
    const text = ctx.measureText(full).width <= availW ? full : ctx.measureText(short).width <= availW ? short : '';
    if (text) {
      ctx.fillStyle = color;
      ctx.fillText(text, xOf(a) + 4, MARGIN.t + 3);
    }
  };
  drawBandLbl(
    0,
    BANDS.VLF[1],
    s.vlfDim ? (s.plain ? 'Very slow (5m)' : 'VLF (needs 5 min)') : s.plain ? 'Very slow' : 'VLF',
    s.plain ? 'VS' : 'VLF',
    pal.axis
  );
  drawBandLbl(BANDS.LF[0], BANDS.LF[1], s.plain ? 'Slow waves' : 'LF', s.plain ? 'Slow' : 'LF', pal.lfLabel);
  drawBandLbl(BANDS.HF[0], BANDS.HF[1], s.plain ? 'Breathing' : 'HF', s.plain ? 'Breath' : 'HF', pal.axis);

  ctx.save();
  ctx.beginPath();
  ctx.rect(MARGIN.l, MARGIN.t, pw, ph);
  ctx.clip();

  // Peak window highlight
  const sum = s.summary;
  if (sum && sum.peakFreq !== null) {
    const a = xOf(sum.peakFreq - PEAK_HALF_WIDTH);
    const b = xOf(sum.peakFreq + PEAK_HALF_WIDTH);
    ctx.fillStyle = pal.peak;
    ctx.fillRect(a, MARGIN.t, b - a, ph);
  }

  // Linked Breath Pacer / Chest ACC reference marker
  if (s.breathFreqHz !== null && s.breathFreqHz >= f0 && s.breathFreqHz <= f1) {
    const bx = xOf(s.breathFreqHz);
    ctx.save();
    ctx.strokeStyle = pal.breath;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(bx, MARGIN.t + 14);
    ctx.lineTo(bx, MARGIN.t + ph);
    ctx.stroke();
    ctx.setLineDash([]);
    setChartFont(ctx, 10, 'number', 500);
    ctx.fillStyle = pal.breathText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      s.plain ? `breath ${(s.breathFreqHz * 60).toFixed(1)}/m` : `breath ${s.breathFreqHz.toFixed(2)} Hz`,
      bx,
      MARGIN.t + ph - 3
    );
    ctx.restore();
  }

  const { freqs } = s;
  const xs = s.xsBuf && s.xsBuf.length >= freqs.length ? s.xsBuf : new Float32Array(freqs.length);
  const ys = s.ysBuf && s.ysBuf.length >= freqs.length ? s.ysBuf : new Float32Array(freqs.length);

  // Monotone spline through the bins: smooth, never overshoots data
  const buildPath = (arr: ArrayLike<number>): number => {
    let n = 0;
    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
      if (f < f0 - 0.005 || f > f1 + 0.005) continue;
      xs[n] = xOf(f);
      ys[n] = yOf(arr[i]);
      n++;
    }
    ctx.beginPath();
    if (n === 0) return 0;
    traceMonotoneSpline(ctx, xs, ys, n);
    return n;
  };

  // Ghost overlay
  if (s.ghost && s.ghost.length === freqs.length) {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = pal.ghost;
    ctx.lineWidth = 1.25;
    if (buildPath(s.ghost) > 0) ctx.stroke();
    ctx.setLineDash([]);
  }

  // Live curve fill + stroke with exact vertical drops from spline endpoints
  const liveCount = buildPath(s.psd);
  if (liveCount > 0) {
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.lineTo(xs[liveCount - 1], MARGIN.t + ph);
    ctx.lineTo(xs[0], MARGIN.t + ph);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, MARGIN.t, 0, MARGIN.t + ph);
    g.addColorStop(0, fade(pal.line, 0.33));
    g.addColorStop(1, fade(pal.line, 0.025));
    ctx.fillStyle = g;
    ctx.fill();
  }

  // Smoothly glided dominant peak apex dot
  if (s.peakGlideHz !== null && s.peakGlideHz >= f0 && s.peakGlideHz <= f1) {
    const px = xOf(s.peakGlideHz);
    const py = yOf(s.peakSamplePower);
    ctx.fillStyle = pal.halo;
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.line;
    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Phi markers (theme-driven)
  if (s.showPhi && sum && sum.phi.f0 !== null && sum.phi.f1 !== null && sum.phi.f2 !== null) {
    const c0 = pal.phiLight[0];
    const c1 = pal.phiLight[1];
    const c2 = pal.phiLight[2];
    const marks: [number, string, string][] = [
      [sum.phi.f0, s.plain ? 'main' : 'f₀', c0],
      [sum.phi.f1, s.plain ? 'golden 1' : 'Φ·f₀', c1],
      [sum.phi.f2, s.plain ? 'golden 2' : 'Φ²·f₀', c2]
    ];
    setChartFont(ctx, 10, s.plain ? 'body' : 'number', 500);
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1.25;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let lastLabelRight = -Infinity;
    for (const [f, t, c] of marks) {
      if (f < f0 || f > f1) continue;
      const x = xOf(f);
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(x, MARGIN.t + 16);
      ctx.lineTo(x, MARGIN.t + ph);
      ctx.stroke();
      const tw = ctx.measureText(t).width;
      const yLbl = x - tw / 2 < lastLabelRight + 4 ? MARGIN.t + 28 : MARGIN.t + 16;
      lastLabelRight = Math.max(lastLabelRight, x + tw / 2);
      ctx.fillStyle = c;
      ctx.fillText(t, x, yLbl);
    }
    ctx.setLineDash([]);
  }
  ctx.restore();

  // Hover scrub
  if (s.hoverF !== null && s.hoverF >= f0 && s.hoverF <= f1 && freqs.length > 1) {
    const df = freqs[1] - freqs[0];
    const idx = df > 0 ? Math.max(0, Math.min(freqs.length - 1, Math.round((s.hoverF - freqs[0]) / df))) : 0;
    const f = freqs[idx];
    const p = s.psd[idx] ?? 0;
    const pm = s.measured[idx] ?? p;
    const x = xOf(f);
    ctx.strokeStyle = pal.cursor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, MARGIN.t);
    ctx.lineTo(x, MARGIN.t + ph);
    ctx.stroke();
    ctx.fillStyle = pal.line;
    ctx.beginPath();
    ctx.arc(x, yOf(p), 3.2, 0, Math.PI * 2);
    ctx.fill();
    const label = s.plain
      ? `${(f * 60).toFixed(1)} waves/min · strength ${fmtPow(pm)}`
      : `${f.toFixed(3)} Hz · ${(f * 60).toFixed(1)}/min · ${fmtPow(pm)} ms²/Hz`;
    setChartFont(ctx, 11, 'number', 500);
    const tw = ctx.measureText(label).width + 12;
    const bx = Math.min(Math.max(MARGIN.l, x - tw / 2), MARGIN.l + pw - tw);
    ctx.fillStyle = pal.probeBg;
    ctx.strokeStyle = pal.probeBorder;
    ctx.fillRect(bx, MARGIN.t + ph - 24, tw, 18);
    ctx.strokeRect(bx, MARGIN.t + ph - 24, tw, 18);
    ctx.fillStyle = pal.textStrong;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 6, MARGIN.t + ph - 15);
  }
}

/** Offscreen heatmap cache helper: rasterizes an arbitrary 2D scalar surface once per update via LUT. */
function rasterizeMbdOffscreen(
  mbd: MbdCplMetrics,
  existing: HTMLCanvasElement | null
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const nT = mbd.surface.length;
  const nF = mbd.freqsHz.length;
  if (nT < 1 || nF < 2) return null;

  const canvas = existing ?? document.createElement('canvas');
  if (canvas.width !== nT || canvas.height !== nF) {
    canvas.width = nT;
    canvas.height = nF;
  }
  const octx = canvas.getContext('2d');
  if (!octx) return null;
  const img = octx.createImageData(nT, nF);
  const data = img.data;
  const lut = getHeatLut();

  for (let t = 0; t < nT; t++) {
    const slice = mbd.surface[t];
    for (let fi = 0; fi < nF; fi++) {
      const val = Math.pow(Math.max(0, Math.min(1, slice[fi] ?? 0)), 0.7);
      const lutIdx = Math.min(255, Math.max(0, Math.round(val * 255))) * 4;
      // Row 0 = highest frequency (top), row nF-1 = lowest frequency (bottom)
      const row = nF - 1 - fi;
      const px = (row * nT + t) * 4;
      data[px] = lut[lutIdx];
      data[px + 1] = lut[lutIdx + 1];
      data[px + 2] = lut[lutIdx + 2];
      data[px + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return canvas;
}

function rasterizeHistoryOffscreen(
  freqs: number[],
  rows: number[][],
  domain: [number, number],
  existing: HTMLCanvasElement | null
): { canvas: HTMLCanvasElement | null; lo: number; hi: number } {
  if (typeof document === 'undefined' || rows.length === 0 || freqs.length < 2) {
    return { canvas: null, lo: 0, hi: 1 };
  }
  const [f0, f1] = domain;
  let i0 = 0;
  while (i0 < freqs.length && freqs[i0] < f0) i0++;
  let i1 = freqs.length - 1;
  while (i1 > i0 && freqs[i1] > f1) i1--;
  const nF = Math.max(1, i1 - i0 + 1);
  const nRows = rows.length;
  const { lo, hi } = computeWaterfallLogRange(freqs, rows, domain);
  const invSpan = 1 / Math.max(1e-6, hi - lo);
  const lut = getHeatLut();

  const canvas = existing ?? document.createElement('canvas');
  if (canvas.width !== nF || canvas.height !== nRows) {
    canvas.width = nF;
    canvas.height = nRows;
  }
  const octx = canvas.getContext('2d');
  if (!octx) return { canvas: null, lo, hi };
  const img = octx.createImageData(nF, nRows);
  const data = img.data;

  // Row 0 = newest (top)
  for (let ri = 0; ri < nRows; ri++) {
    const r = rows[nRows - 1 - ri];
    for (let k = 0; k < nF; k++) {
      const p = r[i0 + k] ?? 0;
      const t = (Math.log10(Math.max(1e-6, p)) - lo) * invSpan;
      const lutIdx = Math.min(255, Math.max(0, Math.round(Math.max(0, Math.min(1, t)) * 255))) * 4;
      const px = (ri * nF + k) * 4;
      data[px] = lut[lutIdx];
      data[px + 1] = lut[lutIdx + 1];
      data[px + 2] = lut[lutIdx + 2];
      data[px + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return { canvas, lo, hi };
}

interface MbdAnimState {
  lfHz: number;
  hfHz: number;
  primed: boolean;
}

/** Pillar 1: Modified B-Distribution (MBD) + 10-Connected CPL Ridge renderer (60 fps cached heatmap + splines). */
function drawMbdCpl(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mbd: MbdCplMetrics | undefined,
  offscreen: HTMLCanvasElement | null,
  anim: MbdAnimState,
  dt: number,
  _elapsed: number,
  breathFreqHz: number | null,
  hover: { relX: number; relY: number } | null,
  pal: Palette,
  plain: boolean,
  ridgeXs: Float32Array,
  ridgeYs: Float32Array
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
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fillWrappedCentered(
      ctx,
      plain
        ? 'Tracking live heart rhythms — gathering ~24 heartbeats'
        : 'Buffering beats for Modified B-Distribution (MBD β=0.015) + 10-connected CPL...',
      width / 2,
      height / 2,
      width - 16,
      16
    );
    return;
  }

  // Smoothly glide leading LF/HF ridge indicators at 60 fps
  if (!anim.primed) {
    anim.lfHz = mbd.currentLfHz;
    anim.hfHz = mbd.currentHfHz;
    anim.primed = true;
  } else {
    anim.lfHz = glide(anim.lfHz, mbd.currentLfHz, 7, dt);
    anim.hfHz = glide(anim.hfHz, mbd.currentHfHz, 7, dt);
  }

  // Draw pre-rasterized heatmap surface in a single GPU blit
  if (offscreen) {
    const fLo = mbd.freqsHz[0] ?? 0;
    const fHi = mbd.freqsHz[mbd.freqsHz.length - 1] ?? fMax;
    const yTop = yOf(fHi);
    const yBot = yOf(fLo);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(offscreen, MARGIN.l, yTop, pw, Math.max(1, yBot - yTop));
    ctx.restore();
  }

  // VLF (< 0.04 Hz) excluded mask
  const vlfY = yOf(0.04);
  ctx.fillStyle = pal.vlfMask;
  ctx.fillRect(MARGIN.l, vlfY, pw, MARGIN.t + ph - vlfY);

  // Horizontal reference lines
  ctx.strokeStyle = pal.grid;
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

  // Linked Breath Pacer / Chest ACC horizontal frequency guide
  if (breathFreqHz !== null && breathFreqHz >= 0.04 && breathFreqHz <= fMax) {
    const by = yOf(breathFreqHz);
    ctx.save();
    ctx.strokeStyle = pal.breath;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(MARGIN.l, by);
    ctx.lineTo(MARGIN.l + pw, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  const tMin = mbd.timesSec.length > 0 ? mbd.timesSec[0] : 0;
  const tSpan = Math.max(1e-3, (mbd.timesSec.length > 0 ? mbd.timesSec[mbd.timesSec.length - 1] : 1) - tMin);

  // 10-Connected CPL Ridges rendered via smooth monotone cubic splines
  interface RidgeLabelItem {
    y: number;
    text: string;
    stroke: string;
  }
  const labelItems: RidgeLabelItem[] = [];

  const drawRidge = (
    pts: { tSec: number; freqHz: number }[],
    stroke: string,
    textColor: string,
    label: string,
    glidedFreqHz: number
  ) => {
    if (pts.length < 2) return;
    const cap = Math.min(pts.length, ridgeXs.length);
    for (let i = 0; i < cap; i++) {
      const u = Math.max(0, Math.min(1, (pts[i].tSec - tMin) / tSpan));
      ridgeXs[i] = MARGIN.l + u * pw;
      const fPlot = i === cap - 1 && glidedFreqHz > 0 ? glidedFreqHz : pts[i].freqHz;
      ridgeYs[i] = yOf(fPlot);
    }

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Contrast halo understroke for crisp visibility in both dark & light themes
    ctx.strokeStyle = pal.halo;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    traceMonotoneSpline(ctx, ridgeXs, ridgeYs, cap);
    ctx.stroke();

    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    traceMonotoneSpline(ctx, ridgeXs, ridgeYs, cap);
    ctx.stroke();

    // Soft leading-edge beacon
    const lx = ridgeXs[cap - 1];
    const ly = ridgeYs[cap - 1];
    ctx.fillStyle = stroke;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(lx, ly, 6.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(lx, ly, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const lastFreq = glidedFreqHz > 0 ? glidedFreqHz : pts[cap - 1].freqHz;
    labelItems.push({
      y: ly,
      stroke: textColor,
      text: plain ? `${label} ${(lastFreq * 60).toFixed(1)}/m` : `${label} ${lastFreq.toFixed(3)} Hz`
    });
  };

  drawRidge(mbd.lfRidge, pal.lfStroke, pal.heartText, plain ? 'Slow' : 'LF IF', anim.lfHz);
  drawRidge(mbd.hfRidge, pal.hfStroke, pal.breathText, plain ? 'Breath' : 'HF IF', anim.hfHz);

  // De-conflicted pill badges for LF/HF ridge labels (zero overlap even when ridges approach)
  const resolvedLabels = deconflictLabelPositions(labelItems, 18, MARGIN.t + 12, MARGIN.t + ph - 12);
  setChartFont(ctx, 10, 'number', 600);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const item of resolvedLabels) {
    const tw = ctx.measureText(item.text).width + 10;
    const bx = MARGIN.l + pw - tw - 4;
    const by = item.resolvedY - 8;
    ctx.fillStyle = pal.probeBg;
    ctx.strokeStyle = pal.probeBorder;
    ctx.lineWidth = 1;
    ctx.fillRect(bx, by, tw, 16);
    ctx.strokeRect(bx, by, tw, 16);
    ctx.fillStyle = item.stroke;
    ctx.fillText(item.text, MARGIN.l + pw - 9, item.resolvedY);
  }

  // Axes
  setChartFont(ctx, 10, 'number', 500);
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  [0.04, 0.1, 0.15, 0.25, 0.4].forEach(f => {
    ctx.fillText(plain ? `${(f * 60).toFixed(0)}/m` : f.toFixed(2), MARGIN.l - 6, yOf(f));
  });

  setChartFont(ctx, 10, plain ? 'body' : 'number', 500);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const topLabel = plain
    ? `Live heart waves · ${mbd.tfpfApplied ? 'noise filter active' : 'clean signal'}`
    : `MBD β=${mbd.beta.toFixed(3)} · SNR ${mbd.snrDb.toFixed(1)} dB${mbd.tfpfApplied ? ' · TFPF active' : ''} · 10-Connected CPL`;
  ctx.save();
  ctx.beginPath();
  ctx.rect(MARGIN.l, 0, pw, MARGIN.t);
  ctx.clip();
  ctx.fillText(fitBannerSegments(s => ctx.measureText(s).width, topLabel, pw - 8), MARGIN.l + 4, 5);
  ctx.restore();

  setChartFont(ctx, 10, 'body', 500);
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'center';
  ctx.fillText(
    plain ? 'Recent time (newest on right)' : 'Time -> (non-stationary ridge evolution)',
    MARGIN.l + pw / 2,
    MARGIN.t + ph + 8
  );

  // Interactive hover crosshair
  if (hover && hover.relX >= 0 && hover.relX <= 1 && hover.relY >= 0 && hover.relY <= 1) {
    const hx = MARGIN.l + hover.relX * pw;
    const hy = MARGIN.t + hover.relY * ph;
    const freqAtHover = fMin + (1 - hover.relY) * (fMax - fMin);
    const secAgo = Math.max(0, (1 - hover.relX) * tSpan);
    ctx.save();
    ctx.strokeStyle = pal.cursor;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(hx, MARGIN.t);
    ctx.lineTo(hx, MARGIN.t + ph);
    ctx.moveTo(MARGIN.l, hy);
    ctx.lineTo(MARGIN.l + pw, hy);
    ctx.stroke();
    ctx.setLineDash([]);

    const label = plain
      ? `-${secAgo.toFixed(0)}s · ${(freqAtHover * 60).toFixed(1)} waves/min`
      : `-${secAgo.toFixed(0)}s · ${freqAtHover.toFixed(3)} Hz (${(freqAtHover * 60).toFixed(1)}/min)`;
    setChartFont(ctx, 10, 'number', 500);
    const tw = ctx.measureText(label).width + 12;
    const bx = Math.min(MARGIN.l + pw - tw - 2, Math.max(MARGIN.l + 2, hx - tw / 2));
    const by = MARGIN.t + 4;
    ctx.fillStyle = pal.probeBg;
    ctx.strokeStyle = pal.probeBorder;
    ctx.fillRect(bx, by, tw, 17);
    ctx.strokeRect(bx, by, tw, 17);
    ctx.fillStyle = pal.textStrong;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 6, by + 8.5);
    ctx.restore();
  }
}

interface ZPoleAnimState {
  re: number;
  im: number;
  radius: number;
  sharpness: number;
  primed: boolean;
}

/** Pillar 1: Cerutti-Bianchi-Mainardi Recursive TV-AR Complex z-Plane Pole Trajectory (60 fps glided, responsive). */
function drawZPlanePoles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tvAr: TvArPoleMetrics | undefined,
  anim: ZPoleAnimState,
  dt: number,
  _elapsed: number,
  pal: Palette,
  plain: boolean,
  fsBeat: number
) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);

  const isWide = width >= 460;
  const rUnit = isWide
    ? Math.min(width * 0.28, height * 0.41)
    : Math.min(width * 0.34, height * 0.37);
  const cx = isWide ? Math.max(rUnit + 30, width * 0.34) : width * 0.5;
  const cy = isWide ? height * 0.52 : height * 0.52;

  // Damping concentric rings (|z| = 0.5, 0.75, 0.88, 1.00)
  const rings = [
    { r: 0.5, stroke: pal.grid },
    { r: 0.75, stroke: pal.grid },
    { r: 0.88, stroke: fade(pal.warn, 0.4) },
    { r: 1.0, stroke: pal.axis }
  ];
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
  ctx.moveTo(cx - rUnit * 1.1, cy);
  ctx.lineTo(cx + rUnit * 1.1, cy);
  ctx.moveTo(cx, cy - rUnit * 1.1);
  ctx.lineTo(cx, cy + rUnit * 1.1);
  ctx.stroke();

  // Radial frequency rays matched to live beat sampling rate fsBeat = 1000 / meanRr
  const liveFs = Math.max(0.5, Math.min(3.5, fsBeat));
  const guideFreqs = [0.1, 0.15, 0.25, 0.4];
  setChartFont(ctx, 10, 'number', 500);
  ctx.fillStyle = pal.axis;
  ctx.textBaseline = 'middle';
  for (const f of guideFreqs) {
    if (f >= liveFs * 0.49) continue;
    const theta = (2 * Math.PI * f) / liveFs;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const gx = cx + c * rUnit;
    const gy = cy - s * rUnit;
    ctx.strokeStyle = pal.grid;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(gx, gy);
    ctx.stroke();
    // Outward radial alignment so left-hemisphere labels never collide with poles
    ctx.textAlign = c >= -0.05 ? 'left' : 'right';
    const lx = cx + c * (rUnit + 5);
    const ly = cy - s * (rUnit + 5);
    ctx.fillText(plain ? `${(f * 60).toFixed(0)}/m` : `${f.toFixed(2)}Hz`, lx, ly);
  }

  if (!tvAr || !tvAr.ready) {
    ctx.fillStyle = pal.axis;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      plain
        ? 'Gathering 40 heartbeats to map rhythm focus...'
        : 'Warming up recursive TV-AR pole tracker (needs 40 beats)...',
      width / 2,
      height / 2
    );
    return;
  }

  // Smoothly glide dominant pole coordinates & resonance sharpness at 60 fps
  const dom = tvAr.dominantPole;
  if (dom) {
    if (!anim.primed) {
      anim.re = dom.re;
      anim.im = dom.im;
      anim.radius = dom.radius;
      anim.sharpness = tvAr.resonanceSharpness;
      anim.primed = true;
    } else {
      anim.re = glide(anim.re, dom.re, 8, dt);
      anim.im = glide(anim.im, dom.im, 8, dt);
      anim.radius = glide(anim.radius, dom.radius, 8, dt);
      anim.sharpness = glide(anim.sharpness, tvAr.resonanceSharpness, 6, dt);
    }
  }

  // Beat-to-beat fading radial migration trail of dominant pole (upper + conjugate lower)
  if (tvAr.trail.length > 1) {
    const nTrail = tvAr.trail.length;
    for (const sign of [1, -1]) {
      for (let i = 1; i < nTrail; i++) {
        const p0 = tvAr.trail[i - 1];
        const p1 = tvAr.trail[i];
        const trailFrac = i / nTrail;
        ctx.strokeStyle = pal.hfStroke;
        ctx.globalAlpha = sign === 1 ? 0.1 + trailFrac * 0.65 : 0.05 + trailFrac * 0.25;
        ctx.lineWidth = sign === 1 ? 1.2 + trailFrac * 1.1 : 1.0;
        ctx.beginPath();
        ctx.moveTo(cx + p0.re * rUnit, cy - sign * p0.im * rUnit);
        ctx.lineTo(cx + p1.re * rUnit, cy - sign * p1.im * rUnit);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Live conjugate poles
  for (const pole of tvAr.poles) {
    const color = pole.band === 'LF' ? pal.lfStroke : pole.band === 'HF' ? pal.hfStroke : pal.axis;
    const isDom = Boolean(dom && Math.abs(pole.freqHz - dom.freqHz) < 0.002);
    const plotRe = isDom && anim.primed ? anim.re : pole.re;
    const plotIm = isDom && anim.primed ? anim.im : pole.im;
    for (const sign of [1, -1]) {
      if (sign === -1 && plotIm < 0.01) continue;
      const px = cx + plotRe * rUnit;
      const py = cy - sign * plotIm * rUnit;
      ctx.strokeStyle = color;
      ctx.lineWidth = isDom ? 2.2 : 1.4;
      const s = isDom ? 5.5 : 4;
      ctx.beginPath();
      ctx.moveTo(px - s, py - s);
      ctx.lineTo(px + s, py + s);
      ctx.moveTo(px + s, py - s);
      ctx.lineTo(px - s, py + s);
      ctx.stroke();
      if (isDom && sign === 1) {
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.strokeStyle = tvAr.dampingLossFlag ? pal.danger : color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }

  // Telemetry readout (wide: clean right column; narrow: non-overlapping corner badges)
  if (isWide) {
    const rx = Math.max(cx + rUnit + 28, width * 0.64);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    setChartFont(ctx, 10, plain ? 'body' : 'number', 600);
    ctx.fillStyle = pal.textStrong;
    ctx.fillText(
      plain ? 'LIVE RHYTHM FOCUS' : `TV-AR(${tvAr.order}) · w=${tvAr.forgettingFactor}`,
      rx,
      18
    );

    setChartFont(ctx, 11, 'number', 500);
    ctx.fillStyle = dom?.band === 'LF' ? pal.heartText : pal.breathText;
    ctx.fillText(
      plain
        ? `Main: ${dom ? `${(dom.freqHz * 60).toFixed(1)}/min` : '--'}`
        : `Dom: ${dom ? `${dom.freqHz.toFixed(3)} Hz` : '--'}`,
      rx,
      38
    );
    ctx.fillStyle = pal.text;
    ctx.fillText(
      plain
        ? `Focus: ${dom ? `${Math.round(anim.radius * 100)}%` : '--'}`
        : `|z| = ${dom ? anim.radius.toFixed(3) : '--'}`,
      rx,
      56
    );
    ctx.fillText(`Sharpness: ${Math.round(anim.sharpness)}%`, rx, 74);
    setChartFont(ctx, 11, 'body', 500);
    ctx.fillStyle = tvAr.dampingLossFlag ? pal.attentionText : pal.heartText;
    ctx.fillText(
      plain
        ? tvAr.dampingLossFlag
          ? 'Tight Resonance Ring'
          : 'Steady & Balanced'
        : tvAr.dampingLossFlag
          ? 'Damping Loss (|z|->1)'
          : 'Damped & Stable',
      rx,
      94
    );

    setChartFont(ctx, 10, 'body', 500);
    ctx.fillStyle = pal.heartText;
    ctx.fillText(plain ? 'x Slow Wave' : 'x LF Pole (0.04-0.15 Hz)', rx, height - 44);
    ctx.fillStyle = pal.breathText;
    ctx.fillText(plain ? 'x Breathing Wave' : 'x HF Pole (0.15-0.45 Hz)', rx, height - 26);
  } else {
    setChartFont(ctx, 10, 'number', 600);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = dom?.band === 'LF' ? pal.heartText : pal.breathText;
    ctx.fillText(
      plain
        ? `${dom ? `${(dom.freqHz * 60).toFixed(1)}/m` : '--'} · Focus ${Math.round(anim.radius * 100)}%`
        : `${dom ? `${dom.freqHz.toFixed(3)} Hz` : '--'} · |z|=${anim.radius.toFixed(2)}`,
      10,
      10
    );
    setChartFont(ctx, 10, plain ? 'body' : 'number', 600);
    ctx.textAlign = 'right';
    ctx.fillStyle = tvAr.dampingLossFlag ? pal.attentionText : pal.heartText;
    ctx.fillText(
      plain
        ? tvAr.dampingLossFlag ? 'Tight Ring' : 'Balanced'
        : tvAr.dampingLossFlag ? '|z|->1' : 'Stable',
      width - 10,
      10
    );

    setChartFont(ctx, 10, 'body', 500);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = pal.heartText;
    ctx.fillText(plain ? 'x Slow' : 'x LF', 10, height - 8);
    ctx.textAlign = 'right';
    ctx.fillStyle = pal.breathText;
    ctx.fillText(plain ? 'x Breath' : 'x HF', width - 10, height - 8);
  }
}

/** Yamamoto & Hughson CGSA 60 fps SpectrumFluid canvas (eliminates duplicate static SVG chart). */
function drawCgsa(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cgsa: DiagnosticsMetrics['cgsa'] | undefined,
  fractalFluid: SpectrumFluid,
  harmonicFluid: SpectrumFluid,
  dt: number,
  hoverF: number | null,
  pal: Palette,
  plain: boolean,
  xsBuf: Float32Array,
  ysBuf: Float32Array
) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);

  if (!cgsa || !cgsa.ready || cgsa.freqsHz.length < 2) {
    fractalFluid.reset();
    harmonicFluid.reset();
    ctx.fillStyle = pal.axis;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      plain
        ? 'Separating smooth rhythm from background drift — needs ~32 clean beats'
        : 'CGSA Fractal vs. Periodic Harmonic separation: buffering >= 32 clean beats...',
      width / 2,
      height / 2
    );
    return;
  }

  fractalFluid.step(cgsa.freqsHz, cgsa.fractalPsd, dt);
  harmonicFluid.step(cgsa.freqsHz, cgsa.harmonicPsd, dt);

  const pw = Math.max(10, width - MARGIN.l - MARGIN.r);
  const ph = Math.max(10, height - MARGIN.t - MARGIN.b);
  const f0 = cgsa.freqsHz[0];
  const f1 = Math.max(f0 + 0.05, cgsa.freqsHz[cgsa.freqsHz.length - 1]);
  const xOf = (f: number) => MARGIN.l + ((f - f0) / (f1 - f0)) * pw;

  const desiredMax = Math.max(1e-6, fractalFluid.maxIn(f0, f1), harmonicFluid.maxIn(f0, f1)) * 1.12;
  const yTop = harmonicFluid.stepCeiling(desiredMax, dt, 5, 1.2);
  const yOf = (p: number) => MARGIN.t + ph - (Math.min(Math.max(0, p), yTop) / yTop) * ph;

  // Band tint
  const tint = (lo: number, hi: number, color: string) => {
    const a = Math.max(f0, lo);
    const b = Math.min(f1, hi);
    if (b <= a) return;
    ctx.fillStyle = color;
    ctx.fillRect(xOf(a), MARGIN.t, xOf(b) - xOf(a), ph);
  };
  tint(BANDS.LF[0], BANDS.LF[1], pal.lf);
  tint(BANDS.HF[0], BANDS.HF[1], pal.hf);

  // Adaptive ticks
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  setChartFont(ctx, 10, 'number', 500);
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const tickStep = computeAdaptiveTickStep(f1 - f0, pw, 48);
  for (let f = Math.ceil(f0 / tickStep - 1e-9) * tickStep; f <= f1 + 1e-9; f += tickStep) {
    const x = xOf(f);
    ctx.beginPath();
    ctx.moveTo(x, MARGIN.t);
    ctx.lineTo(x, MARGIN.t + ph);
    ctx.stroke();
    ctx.fillText(plain ? `${(f * 60).toFixed(0)}` : f.toFixed(2), x, MARGIN.t + ph + 6);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const frac of [0, 0.5, 1]) {
    const v = yTop * frac;
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(MARGIN.l, y);
    ctx.lineTo(MARGIN.l + pw, y);
    ctx.stroke();
    ctx.fillText(fmtPow(v), MARGIN.l - 6, y);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(plain ? '/min' : 'Hz', MARGIN.l - 6, MARGIN.t + ph + 6);

  // Splines
  const ff = harmonicFluid.freqs;
  const n = Math.min(ff.length, xsBuf.length);
  const drawSplineCurve = (vals: Float32Array, stroke: string, dashed: boolean, fillGrad: boolean) => {
    for (let i = 0; i < n; i++) {
      xsBuf[i] = xOf(ff[i]);
      ysBuf[i] = yOf(vals[i]);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(MARGIN.l, MARGIN.t, pw, ph);
    ctx.clip();
    ctx.beginPath();
    traceMonotoneSpline(ctx, xsBuf, ysBuf, n);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = dashed ? 1.6 : 2.2;
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (fillGrad && n > 1) {
      ctx.lineTo(xsBuf[n - 1], MARGIN.t + ph);
      ctx.lineTo(xsBuf[0], MARGIN.t + ph);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, MARGIN.t, 0, MARGIN.t + ph);
      g.addColorStop(0, fade(stroke, 0.27));
      g.addColorStop(1, fade(stroke, 0.02));
      ctx.fillStyle = g;
      ctx.fill();
    }
    ctx.restore();
  };

  drawSplineCurve(fractalFluid.values, pal.neutral, true, false);
  drawSplineCurve(harmonicFluid.values, pal.line, false, true);

  // Top legend
  setChartFont(ctx, 10, 'number', 600);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = pal.heartText;
  ctx.fillText(
    plain
      ? `Smooth wave ${cgsa.harmonicPowerPct.toFixed(0)}%`
      : `Periodic Harmonic ${cgsa.harmonicPowerPct.toFixed(0)}% (${cgsa.harmonicPeakHz.toFixed(2)} Hz)`,
    MARGIN.l + 4,
    5
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = pal.axis;
  ctx.fillText(
    plain
      ? `Background ${cgsa.fractalPowerPct.toFixed(0)}%`
      : `1/f^β Fractal ${cgsa.fractalPowerPct.toFixed(0)}% · β=${cgsa.spectralBeta.toFixed(2)}`,
    MARGIN.l + pw - 4,
    5
  );

  // Hover scrub
  if (hoverF !== null && hoverF >= f0 && hoverF <= f1) {
    const x = xOf(hoverF);
    const hp = harmonicFluid.sampleAt(hoverF);
    const fp = fractalFluid.sampleAt(hoverF);
    ctx.strokeStyle = pal.cursor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, MARGIN.t);
    ctx.lineTo(x, MARGIN.t + ph);
    ctx.stroke();
    const label = plain
      ? `${(hoverF * 60).toFixed(1)}/m · wave ${fmtPow(hp)} · bg ${fmtPow(fp)}`
      : `${hoverF.toFixed(3)} Hz · harm ${fmtPow(hp)} · frac ${fmtPow(fp)}`;
    setChartFont(ctx, 10, 'number', 500);
    const tw = ctx.measureText(label).width + 12;
    const bx = Math.min(Math.max(MARGIN.l, x - tw / 2), MARGIN.l + pw - tw);
    ctx.fillStyle = pal.probeBg;
    ctx.strokeStyle = pal.probeBorder;
    ctx.fillRect(bx, MARGIN.t + ph - 22, tw, 17);
    ctx.strokeRect(bx, MARGIN.t + ph - 22, tw, 17);
    ctx.fillStyle = pal.textStrong;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 6, MARGIN.t + ph - 13.5);
  }
}

function drawHistory(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  freqs: number[],
  rows: number[][],
  offscreen: HTMLCanvasElement | null,
  domain: [number, number],
  hover: { relX: number; relY: number } | null,
  pal: Palette,
  plain: boolean
) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);
  const pw = Math.max(10, width - MARGIN.l - MARGIN.r);
  const ph = Math.max(10, height - MARGIN.t - MARGIN.b);
  const [f0, f1] = domain;
  const xOf = (f: number) => MARGIN.l + ((f - f0) / (f1 - f0)) * pw;

  if (rows.length === 0 || freqs.length < 2) {
    setChartFont(ctx, 11, 'body', 500);
    ctx.fillStyle = pal.axis;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      plain ? 'A new line is added every 5 seconds...' : 'History builds one row every 5 s...',
      width / 2,
      height / 2
    );
    return;
  }

  const filledH = (rows.length / HISTORY_MAX) * ph;
  if (offscreen) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offscreen, MARGIN.l, MARGIN.t, pw, Math.max(2, filledH));
    ctx.restore();
  }

  // Band dividers & adaptive X-axis ticks
  ctx.strokeStyle = pal.axis;
  ctx.globalAlpha = 0.45;
  ctx.setLineDash([3, 3]);
  for (const f of [BANDS.LF[0], BANDS.HF[0]]) {
    if (f <= f0 || f >= f1) continue;
    ctx.beginPath();
    ctx.moveTo(xOf(f), MARGIN.t);
    ctx.lineTo(xOf(f), MARGIN.t + ph);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  setChartFont(ctx, 10, 'number', 500);
  ctx.fillStyle = pal.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const tickStep = computeAdaptiveTickStep(f1 - f0, pw, 48);
  for (let f = Math.ceil(f0 / tickStep - 1e-9) * tickStep; f <= f1 + 1e-9; f += tickStep) {
    ctx.fillText(plain ? `${(f * 60).toFixed(0)}` : f.toFixed(2), xOf(f), MARGIN.t + ph + 6);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('now', MARGIN.l - 6, MARGIN.t + 6);
  ctx.fillText(plain ? '5 min' : '-5m', MARGIN.l - 6, MARGIN.t + ph - 4);
  ctx.textBaseline = 'top';
  ctx.fillText(plain ? '/min' : 'Hz', MARGIN.l - 6, MARGIN.t + ph + 6);

  // Hover scrub across waterfall rows
  if (hover && hover.relX >= 0 && hover.relX <= 1 && hover.relY >= 0 && hover.relY <= 1) {
    const f = f0 + hover.relX * (f1 - f0);
    const rowFromTop = Math.floor(hover.relY * HISTORY_MAX);
    const hx = MARGIN.l + hover.relX * pw;
    const hy = MARGIN.t + hover.relY * ph;
    ctx.save();
    ctx.strokeStyle = pal.cursor;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(hx, MARGIN.t);
    ctx.lineTo(hx, MARGIN.t + ph);
    ctx.moveTo(MARGIN.l, hy);
    ctx.lineTo(MARGIN.l + pw, hy);
    ctx.stroke();
    ctx.setLineDash([]);

    if (rowFromTop >= 0 && rowFromTop < rows.length) {
      const r = rows[rows.length - 1 - rowFromTop];
      const df = freqs[1] - freqs[0];
      const idx = df > 0 ? Math.max(0, Math.min(freqs.length - 1, Math.round((f - freqs[0]) / df))) : 0;
      const p = r[idx] ?? 0;
      const secAgo = rowFromTop * (UPDATE_MS / 1000);
      const label = plain
        ? `${secAgo}s ago · ${(f * 60).toFixed(1)}/min · strength ${fmtPow(p)}`
        : `-${secAgo}s · ${f.toFixed(3)} Hz · ${fmtPow(p)} ms²/Hz`;
      setChartFont(ctx, 10, 'number', 500);
      const tw = ctx.measureText(label).width + 12;
      const bx = Math.min(MARGIN.l + pw - tw - 2, Math.max(MARGIN.l + 2, hx - tw / 2));
      const by = MARGIN.t + ph - 22;
      ctx.fillStyle = pal.probeBg;
      ctx.strokeStyle = pal.probeBorder;
      ctx.fillRect(bx, by, tw, 17);
      ctx.strokeRect(bx, by, tw, 17);
      ctx.fillStyle = pal.textStrong;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 6, by + 8.5);
    }
    ctx.restore();
  }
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
  epochRejected,
  artifactRate,
  isConnected,
  isSimulating,
  chestRespBpm,
  isPacerRunning,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  ...props
}) => {
  const chart = useChartColors();
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;
  const isIntuitive = globalLens === 'INTUITIVE';
  const { isPowered } = props;

  const [bandFocus, setBandFocus] = useState<BandFocus>('ALL');
  const [windowSec, setWindowSec] = useState<AnalysisWindow>(150);
  const [view, setView] = useState<ViewMode>('MBD_CPL');
  const [logY, setLogY] = useState(false);
  const [showPhi, setShowPhi] = useState(true);
  const [frozen, setFrozen] = useState<SpectralSnapshotData | null>(null);
  const [ghost, setGhost] = useState<SpectralSnapshotData | null>(null);
  const [showGhost, setShowGhost] = useState(false);
  const [live, setLive] = useState<SpectralSnapshotData | null>(null);
  const [warmupSec, setWarmupSec] = useState(0);
  const [isStale, setIsStale] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [showResearchDrawer, setShowResearchDrawer] = useState(false);
  const [hrCorrected, setHrCorrected] = useState(false);
  const [audioActive, setAudioActive] = useState<boolean>(() => spectralCoherenceAudio.isActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [records, setRecords] = useState<SpectralPersonalRecords>(() => loadSpectralRecords());
  const [sessionLockSec, setSessionLockSec] = useState(0);
  const [breathSnap, setBreathSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );

  // Refs for fresh data, zero-allocation 60 fps drawing, and offscreen caches
  const rrRef = useRef<number[]>(rrIntervals ?? []);
  rrRef.current = rrIntervals ?? [];
  const lastRrSigRef = useRef<string>('empty');
  const lastBeatAtMsRef = useRef<number>(0);
  const lastAnalyzedSigRef = useRef<string>('');
  const historyRef = useRef<number[][]>([]);
  const audioNoticeTimerRef = useRef<number | null>(null);
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const lockStreakRef = useRef(0);

  const fluidRef = useRef(new SpectrumFluid({ omega: DRAW_OMEGA, floor: 0 }));
  const cgsaFractalFluidRef = useRef(new SpectrumFluid({ omega: 4.5, floor: 0 }));
  const cgsaHarmonicFluidRef = useRef(new SpectrumFluid({ omega: 4.5, floor: 0 }));
  const specXsRef = useRef(new Float32Array(512));
  const specYsRef = useRef(new Float32Array(512));
  const ridgeXsRef = useRef(new Float32Array(512));
  const ridgeYsRef = useRef(new Float32Array(512));
  const cgsaXsRef = useRef(new Float32Array(512));
  const cgsaYsRef = useRef(new Float32Array(512));
  const peakGlideRef = useRef<number | null>(null);
  const breathGlideRef = useRef<number | null>(null);
  const mbdAnimRef = useRef<MbdAnimState>({ lfHz: 0, hfHz: 0, primed: false });
  const zPoleAnimRef = useRef<ZPoleAnimState>({ re: 0, im: 0, radius: 0, sharpness: 0, primed: false });

  const mbdOffscreenRef = useRef<{
    source: MbdCplMetrics | undefined;
    look: string;
    canvas: HTMLCanvasElement | null;
  }>({ source: undefined, look: '', canvas: null });

  const histOffscreenRef = useRef<{
    version: number;
    domainKey: string;
    look: string;
    canvas: HTMLCanvasElement | null;
  }>({ version: -1, domainKey: '', look: '', canvas: null });

  const hoverFreqRef = useRef<number | null>(null);
  const hoverRelRef = useRef<{ relX: number; relY: number } | null>(null);

  const hasBeats = (rrIntervals?.length ?? 0) >= 8;

  // Provenance & unified SQI evaluation
  const prov = useMemo(
    () =>
      resolveSpectralProvenance({
        isConnected,
        isSimulating,
        telemetrySource: diagnostics?.telemetry?.source,
        ecgSource: diagnostics?.ecgSource
      }),
    [isConnected, isSimulating, diagnostics?.telemetry?.source, diagnostics?.ecgSource]
  );

  const sqi = useMemo(
    () =>
      evaluateSpectralSqi({
        epochRejected,
        artifactRate,
        sanitizerReport: diagnostics?.sanitizerReport,
        localArtifactPct: (frozen ?? live)?.artifactPct
      }),
    [epochRejected, artifactRate, diagnostics?.sanitizerReport, frozen, live]
  );

  const sqiRef = useRef(sqi);
  sqiRef.current = sqi;
  const provRef = useRef(prov);
  provRef.current = prov;

  // Subscribe to unified Breath Pacer bridge (never creates an internal duplicate pacer)
  useEffect(() => {
    return breathSessionBridge.subscribe(setBreathSnap);
  }, []);

  // Subscribe to native spectral audio engine (prevents UI desync on master mute or preemption)
  useEffect(() => {
    return spectralCoherenceAudio.subscribe(setAudioActive);
  }, []);

  // Automatically suspend/stop native audio whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      spectralCoherenceAudio.stop();
    } else if (isHidden) {
      spectralCoherenceAudio.onUnmount();
    }
    return () => {
      spectralCoherenceAudio.onUnmount();
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    };
  }, [isHidden, isPowered]);

  const liveRef = useRef(live);
  liveRef.current = live;

  // Empty-buffer reset + fresh beat arrival timestamping
  useEffect(() => {
    const sig = rrBufferSignature(rrIntervals);
    if (sig === 'empty') {
      if (lastRrSigRef.current === 'empty') return;
      lastRrSigRef.current = 'empty';
      lastAnalyzedSigRef.current = '';
      lastBeatAtMsRef.current = 0;
      historyRef.current = [];
      fluidRef.current.reset();
      cgsaFractalFluidRef.current.reset();
      cgsaHarmonicFluidRef.current.reset();
      peakGlideRef.current = null;
      breathGlideRef.current = null;
      mbdAnimRef.current = { lfHz: 0, hfHz: 0, primed: false };
      zPoleAnimRef.current = { re: 0, im: 0, radius: 0, sharpness: 0, primed: false };
      mbdOffscreenRef.current = { source: undefined, look: '', canvas: null };
      histOffscreenRef.current = { version: -1, domainKey: '', look: '', canvas: null };
      lockStreakRef.current = 0;
      setSessionLockSec(0);
      setLive(null);
      setFrozen(null);
      setGhost(null);
      setShowGhost(false);
      setWarmupSec(0);
      setIsStale(false);
      setHistoryVersion(v => v + 1);
      return;
    }

    if (sig !== lastRrSigRef.current) {
      lastRrSigRef.current = sig;
      lastBeatAtMsRef.current = Date.now();
      setIsStale(false);
      // Fast warmup estimate in seconds while waiting for the first 64 s Welch segment
      if (!liveRef.current && rrIntervals && rrIntervals.length > 0) {
        let ms = 0;
        for (let i = 0; i < rrIntervals.length; i++) {
          const v = rrIntervals[i];
          if (Number.isFinite(v) && v >= 300 && v <= 2000) ms += v;
        }
        setWarmupSec(Math.floor(ms / 1000));
      }
    }
  }, [rrIntervals]);

  // Clear history when analysis window length changes (preserving history across minimize/focus)
  useEffect(() => {
    historyRef.current = [];
    lastAnalyzedSigRef.current = '';
    setHistoryVersion(v => v + 1);
  }, [windowSec]);

  // --- Welch PSD on the fixed analysis window, recomputed every UPDATE_MS while visible & powered ---
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const run = (forceWindowRun = false) => {
      const rr = rrRef.current;
      if (!rr || rr.length < 8) {
        setWarmupSec(0);
        setLive(null);
        return;
      }
      const now = Date.now();
      const stale = lastBeatAtMsRef.current > 0 && now - lastBeatAtMsRef.current > SIGNAL_STALE_MS;
      setIsStale(stale);
      const sig = rrBufferSignature(rr);
      if (!forceWindowRun && sig === lastAnalyzedSigRef.current) {
        return;
      }

      const a = analyzeRr(rr, windowSec);
      setWarmupSec(Math.floor(a.dataSec));
      if (!a.ready || !a.summary) {
        setLive(null);
        return;
      }
      lastAnalyzedSigRef.current = sig;
      const snap: SpectralSnapshotData = {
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
        takenAt: now
      };
      setLive(snap);

      // Gate waterfall ingestion on fresh, SQI-clean data
      const localNoisy = a.artifactPct > 20 || sqiRef.current.signalNoisy;
      if (!stale && !localNoisy) {
        const rows = historyRef.current;
        rows.push(a.psd);
        if (rows.length > HISTORY_MAX) rows.shift();
        setHistoryVersion(v => v + 1);
      }
    };

    run(true);
    const id = window.setInterval(() => run(false), UPDATE_MS);
    return () => window.clearInterval(id);
  }, [windowSec, isPowered, isHidden, hasBeats]);

  // Trigger immediate Welch pass as soon as warmup crosses SEGMENT_SEC (avoid 5 s dead wait on first lock)
  useEffect(() => {
    if (isHidden || !isPowered || live || warmupSec < SEGMENT_SEC) return;
    const a = analyzeRr(rrRef.current, windowSec);
    if (a.ready && a.summary) {
      lastAnalyzedSigRef.current = rrBufferSignature(rrRef.current);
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
      if (a.artifactPct <= 20 && !sqiRef.current.signalNoisy) {
        historyRef.current.push(a.psd);
        if (historyRef.current.length > HISTORY_MAX) historyRef.current.shift();
        setHistoryVersion(v => v + 1);
      }
    }
  }, [warmupSec, live, windowSec, isHidden, isPowered]);

  // Freeze holds the curve AND every readout: everything below reads from `shown`.
  const shown = frozen ?? live;
  const sum = shown?.summary ?? null;
  const cohState = useMemo(() => classifyCoherenceState(sum, sqi.signalNoisy), [sum, sqi.signalNoisy]);

  // 1 Hz freshness watchdog + session narrowband lock streak + hardware-only PR persistence
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const stale =
        !frozen &&
        rrRef.current.length >= 8 &&
        lastBeatAtMsRef.current > 0 &&
        now - lastBeatAtMsRef.current > SIGNAL_STALE_MS;
      setIsStale(prev => (prev === stale ? prev : stale));

      if (frozen || !live || !live.summary || stale || sqiRef.current.signalNoisy) {
        if (sqiRef.current.signalNoisy || stale) {
          lockStreakRef.current = 0;
          setSessionLockSec(0);
        }
        return;
      }

      const isLockedNow = live.summary.coherenceRatio >= 1;
      if (isLockedNow) {
        lockStreakRef.current += 1;
        setSessionLockSec(lockStreakRef.current);
      } else {
        lockStreakRef.current = 0;
        setSessionLockSec(0);
      }

      const allowPersist = canPersistSpectralRecords({
        isConnected: provRef.current.isConnected,
        isSimulating: provRef.current.isSimulating,
        signalNoisy: sqiRef.current.signalNoisy,
        isStale: stale,
        ready: Boolean(live.summary)
      });

      if (allowPersist) {
        const merged = mergeSpectralRecords(recordsRef.current, {
          coherenceRatio: live.summary.coherenceRatio,
          peakSharePct: live.summary.peakShare * 100,
          currentLockStreakSec: lockStreakRef.current,
          deltaLockedSec: isLockedNow ? 1 : 0,
          nowMs: now
        });
        if (merged.changed) {
          recordsRef.current = merged.next;
          if (merged.isNewBestRatio || merged.isNewBestStreak || lockStreakRef.current % 5 === 0) {
            saveSpectralRecords(merged.next);
            setRecords(merged.next);
          }
        }
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isHidden, isPowered, frozen, live]);

  // Feed live spectral telemetry into opt-in native audio engine
  useEffect(() => {
    if (!audioActive) return;
    spectralCoherenceAudio.update({
      coherenceNorm: cohState.normalized,
      peakFreqHz: sum?.peakFreq ?? null,
      signalNoisy: sqi.signalNoisy
    });
  }, [audioActive, cohState.normalized, sum?.peakFreq, sqi.signalNoisy]);

  const ghostPsd =
    showGhost && ghost && !frozen && live && ghost.freqs.length === live.freqs.length ? ghost.psd : null;
  const domain = BAND_DOMAINS[bandFocus];
  const vlfDim = !shown || !shown.vlfValid;

  // Active breath rate from unified Breath Pacer bridge or Chest ACC (zero duplicate pacer)
  const activeBreathBpm = useMemo(() => {
    if (breathSnap?.isRunning && typeof breathSnap.rateBpm === 'number' && breathSnap.rateBpm >= 3 && breathSnap.rateBpm <= 30) {
      return breathSnap.rateBpm;
    }
    const chest = chestRespBpm ?? diagnostics?.mechRespRate ?? 0;
    if (Number.isFinite(chest) && chest >= 3 && chest <= 30) {
      return chest;
    }
    return null;
  }, [breathSnap?.isRunning, breathSnap?.rateBpm, chestRespBpm, diagnostics?.mechRespRate]);
  const activeBreathHz = activeBreathBpm !== null ? activeBreathBpm / 60 : null;
  const pacerRunningNow = Boolean(isPacerRunning || breathSnap?.isRunning);

  // Cache Kamath-cleaned NN intervals once per RR update for liveFsBeat, Offline ICI, and CSV
  const cleanNn = useMemo(
    () => (rrIntervals && rrIntervals.length >= 5 ? reconstructBeatsKamath(rrIntervals).nnIntervals : []),
    [rrIntervals]
  );

  const liveFsBeat = useMemo(
    () => computeLiveBeatSamplingRateHz(cleanNn, rrIntervals, diagnostics?.meanRr),
    [cleanNn, rrIntervals, diagnostics?.meanRr]
  );

  // Offline ICI precision runs ONLY when Research Workbench drawer is actually open (saves CPU)
  const offlineIci = useMemo(() => {
    if (!showResearchDrawer) return null;
    if (cleanNn.length >= 28) {
      return computeIciPrecisionTfd(cleanNn, { mode: 'ICI_OFFLINE' });
    }
    return diagnostics?.iciPrecision ?? null;
  }, [showResearchDrawer, cleanNn, diagnostics?.iciPrecision]);

  const targetYMax = useMemo(
    () => (shown ? computeDomainYMax(shown.freqs, shown.psd, domain, ghostPsd) : 1),
    [shown, ghostPsd, domain]
  );

  const look = heatKey(getChartColors());

  // Pre-rasterize MBD heatmap outside the 60 fps draw loop
  useEffect(() => {
    if (!mbdCpl?.ready) {
      mbdOffscreenRef.current = { source: undefined, look: '', canvas: null };
      return;
    }
    const cache = mbdOffscreenRef.current;
    if (cache.source !== mbdCpl || cache.look !== look) {
      cache.canvas = rasterizeMbdOffscreen(mbdCpl, cache.canvas);
      cache.source = mbdCpl;
      cache.look = look;
    }
  }, [mbdCpl, look]);

  // Pre-rasterize History waterfall outside the 60 fps draw loop
  useEffect(() => {
    const domainKey = `${domain[0]}-${domain[1]}`;
    const cache = histOffscreenRef.current;
    const freqs = live?.freqs ?? [];
    if (historyRef.current.length === 0 || freqs.length < 2) {
      cache.canvas = null;
      cache.version = historyVersion;
      cache.domainKey = domainKey;
      cache.look = look;
      return;
    }
    const res = rasterizeHistoryOffscreen(freqs, historyRef.current, domain, cache.canvas);
    cache.canvas = res.canvas;
    cache.version = historyVersion;
    cache.domainKey = domainKey;
    cache.look = look;
  }, [historyVersion, domain, look, live?.freqs]);

  // --- 60 fps Canvas draw callbacks ---
  const onDrawSpectrum = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const c = getChartColors();
      const pal = paletteFrom(c);
      const fluid = fluidRef.current;
      if (!shown) {
        fluid.reset();
        peakGlideRef.current = null;
        ctx.fillStyle = c.surface;
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = c.muted;
        setChartFont(ctx, 12, 'body', 500);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          warmupSec > 0
            ? isIntuitive
              ? `Gathering heartbeats: ${Math.min(warmupSec, SEGMENT_SEC)} of ${SEGMENT_SEC} s until first rhythm picture`
              : `Buffering Welch PSD: ${Math.min(warmupSec, SEGMENT_SEC)} / ${SEGMENT_SEC} s needed for first segment`
            : 'Waiting for heartbeats...',
          width / 2,
          height / 2
        );
        return;
      }

      if (frozen) {
        fluid.snap(shown.freqs, shown.psd);
        fluid.ceiling = targetYMax;
      } else {
        fluid.step(shown.freqs, shown.psd, dt);
        fluid.stepCeiling(targetYMax, dt, 4, 0.9);
      }

      // Smoothly glide peak apex dot & breath reference marker
      if (sum?.peakFreq !== null && sum?.peakFreq !== undefined) {
        peakGlideRef.current =
          peakGlideRef.current !== null && !frozen
            ? glide(peakGlideRef.current, sum.peakFreq, 6, dt)
            : sum.peakFreq;
      } else {
        peakGlideRef.current = null;
      }

      if (activeBreathHz !== null) {
        breathGlideRef.current =
          breathGlideRef.current !== null && !frozen
            ? glide(breathGlideRef.current, activeBreathHz, 5, dt)
            : activeBreathHz;
      } else {
        breathGlideRef.current = null;
      }

      if (specXsRef.current.length < fluid.freqs.length) {
        specXsRef.current = new Float32Array(fluid.freqs.length);
        specYsRef.current = new Float32Array(fluid.freqs.length);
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
        peakGlideHz: peakGlideRef.current,
        peakSamplePower: peakGlideRef.current !== null ? fluid.sampleAt(peakGlideRef.current) : 0,
        breathFreqHz: breathGlideRef.current,
        showPhi,
        phiColors,
        isDarkMode: c.isDark,
        vlfDim,
        hoverF: hoverFreqRef.current,
        pal,
        plain: isIntuitive,
        xsBuf: specXsRef.current,
        ysBuf: specYsRef.current
      });
    },
    [
      shown,
      frozen,
      warmupSec,
      targetYMax,
      ghostPsd,
      domain,
      logY,
      sum,
      activeBreathHz,
      showPhi,
      phiColors,
      vlfDim,
      isIntuitive
    ]
  );

  const onDrawMbd = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const c = getChartColors();
      const pal = paletteFrom(c);
      if (mbdCpl?.ready) {
        const needed = Math.max(mbdCpl.lfRidge.length, mbdCpl.hfRidge.length);
        if (ridgeXsRef.current.length < needed) {
          ridgeXsRef.current = new Float32Array(needed);
          ridgeYsRef.current = new Float32Array(needed);
        }
        const cache = mbdOffscreenRef.current;
        if (cache.source !== mbdCpl || cache.look !== heatKey(c)) {
          cache.canvas = rasterizeMbdOffscreen(mbdCpl, cache.canvas);
          cache.source = mbdCpl;
          cache.look = heatKey(c);
        }
      }
      drawMbdCpl(
        ctx,
        width,
        height,
        mbdCpl,
        mbdOffscreenRef.current.canvas,
        mbdAnimRef.current,
        dt,
        elapsed,
        activeBreathHz,
        hoverRelRef.current,
        pal,
        isIntuitive,
        ridgeXsRef.current,
        ridgeYsRef.current
      );
    },
    [mbdCpl, activeBreathHz, isIntuitive]
  );

  const onDrawZPoles = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const pal = paletteFrom(getChartColors());
      drawZPlanePoles(
        ctx,
        width,
        height,
        tvArPoles,
        zPoleAnimRef.current,
        dt,
        elapsed,
        pal,
        isIntuitive,
        liveFsBeat
      );
    },
    [tvArPoles, isIntuitive, liveFsBeat]
  );

  const onDrawCgsa = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const pal = paletteFrom(getChartColors());
      const cgsa = diagnostics?.cgsa;
      if (cgsa?.ready && cgsaXsRef.current.length < cgsa.freqsHz.length) {
        cgsaXsRef.current = new Float32Array(cgsa.freqsHz.length);
        cgsaYsRef.current = new Float32Array(cgsa.freqsHz.length);
      }
      drawCgsa(
        ctx,
        width,
        height,
        cgsa,
        cgsaFractalFluidRef.current,
        cgsaHarmonicFluidRef.current,
        dt,
        hoverFreqRef.current,
        pal,
        isIntuitive,
        cgsaXsRef.current,
        cgsaYsRef.current
      );
    },
    [diagnostics?.cgsa, isIntuitive]
  );

  const onDrawHistory = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const c = getChartColors();
      const pal = paletteFrom(c);
      const freqs = live?.freqs ?? [];
      const domainKey = `${domain[0]}-${domain[1]}`;
      const cache = histOffscreenRef.current;
      if (
        historyRef.current.length > 0 &&
        freqs.length >= 2 &&
        (cache.version !== historyVersion || cache.domainKey !== domainKey || cache.look !== heatKey(c))
      ) {
        const res = rasterizeHistoryOffscreen(freqs, historyRef.current, domain, cache.canvas);
        cache.canvas = res.canvas;
        cache.version = historyVersion;
        cache.domainKey = domainKey;
        cache.look = heatKey(c);
      }
      drawHistory(
        ctx,
        width,
        height,
        freqs,
        historyRef.current,
        cache.canvas,
        domain,
        hoverRelRef.current,
        pal,
        isIntuitive
      );
    },
    [historyVersion, domain, live?.freqs, isIntuitive]
  );

  // Unified pointer handler (mouse + touch) for hover crosshairs
  const handleCanvasPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pw = rect.width - MARGIN.l - MARGIN.r;
    const ph = rect.height - MARGIN.t - MARGIN.b;
    const x = e.clientX - rect.left - MARGIN.l;
    const y = e.clientY - rect.top - MARGIN.t;
    if (pw <= 0 || ph <= 0 || x < 0 || x > pw || y < 0 || y > ph) {
      hoverFreqRef.current = null;
      hoverRelRef.current = null;
      return;
    }
    const relX = x / pw;
    const relY = y / ph;
    hoverRelRef.current = { relX, relY };
    if (view === 'CGSA' && diagnostics?.cgsa?.ready && diagnostics.cgsa.freqsHz.length >= 2) {
      const f0 = diagnostics.cgsa.freqsHz[0];
      const f1 = diagnostics.cgsa.freqsHz[diagnostics.cgsa.freqsHz.length - 1];
      hoverFreqRef.current = f0 + relX * (f1 - f0);
    } else {
      hoverFreqRef.current = domain[0] + relX * (domain[1] - domain[0]);
    }
  };

  const clearCanvasHover = () => {
    hoverFreqRef.current = null;
    hoverRelRef.current = null;
  };

  // --- Audio controls (opt-in, mute-safe) ---
  const showTemporaryAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4500);
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (spectralCoherenceAudio.isActive()) {
      spectralCoherenceAudio.stop();
      return;
    }
    const started = spectralCoherenceAudio.start();
    if (!started) {
      showTemporaryAudioNotice(
        isIntuitive
          ? 'App sound is muted — unmute master audio in the header to turn on Spectral Audio.'
          : 'Master audio is muted — unmute global app audio to enable Spectral Coherence Audio.'
      );
      return;
    }
    spectralCoherenceAudio.update({
      coherenceNorm: cohState.normalized,
      peakFreqHz: sum?.peakFreq ?? null,
      signalNoisy: sqi.signalNoisy
    });
  }, [cohState.normalized, sum?.peakFreq, sqi.signalNoisy, isIntuitive, showTemporaryAudioNotice]);

  const handleStopAudio = useCallback(() => {
    spectralCoherenceAudio.stop();
  }, []);

  // --- Unified Breath Pacer linkage (zero duplicate pacer) ---
  const handleToggleBreathPacer = () => {
    if (pacerRunningNow) {
      if (onStopPacer) {
        onStopPacer();
      } else if (breathSnap?.onToggleRun) {
        breathSnap.onToggleRun();
      }
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(TARGET_COHERENCE_BREATH_BPM, true, INHALE_FRAC);
    } else if (breathSnap?.onSetRateBpm) {
      breathSnap.onSetRateBpm(TARGET_COHERENCE_BREATH_BPM, true, INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };
  const canLinkPacer = Boolean(
    onSetPacerRate || onStopPacer || onOpenBreathPacer || breathSnap?.onSetRateBpm || breathSnap?.onToggleRun
  );

  // --- Freeze / ghost / export ---
  const handleToggleFreeze = () => {
    if (frozen) {
      setGhost(frozen);
      setFrozen(null);
    } else if (live) {
      setFrozen(live);
    }
  };

  const fmtHz = (v: number | null, digits = 3) => (v === null ? '--' : v.toFixed(digits));

  const exportPng = () => {
    if (!shown) return;
    const themeColors = getChartColors();
    const exportPal = paletteFrom(themeColors);
    const W = 1200;
    const H = 640;
    const head = 70;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = themeColors.surface;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = themeColors.ink;
    setChartFont(ctx, 22, 'body', 600);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(isIntuitive ? 'Heart Rhythm Smoothness' : 'Spectral Coherence · Welch PSD', 24, 18);
    setChartFont(ctx, 14, 'number', 500);
    ctx.fillStyle = themeColors.muted;
    const s = shown.summary;
    ctx.fillText(
      `${new Date(shown.takenAt).toLocaleString()} · ${prov.directMetricProvenance} · ${Math.round(shown.dataSec)} s window (${shown.segments}x${SEGMENT_SEC} s) · ` +
        `coherence ${s.coherenceRatio.toFixed(2)} · peak ${fmtHz(s.peakFreq)} Hz · LF/HF ${s.lfHf === null ? '--' : s.lfHf.toFixed(2)}`,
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
      peakGlideHz: s.peakFreq,
      peakSamplePower:
        s.peakFreq !== null && shown.freqs.length > 1
          ? shown.psd[Math.max(0, Math.min(shown.psd.length - 1, Math.round(s.peakFreq / (shown.freqs[1] - shown.freqs[0]))))] ?? 0
          : 0,
      breathFreqHz: activeBreathHz,
      showPhi,
      phiColors,
      isDarkMode: themeColors.isDark,
      vlfDim,
      hoverF: null,
      pal: exportPal,
      plain: isIntuitive
    });
    ctx.restore();
    c.toBlob(b => b && downloadBlob(b, `spectral-psd-${shown.takenAt}.png`), 'image/png');
  };

  const exportCsv = () => {
    if (!shown) return;
    const exportIci =
      cleanNn.length >= 28 ? computeIciPrecisionTfd(cleanNn, { mode: 'ICI_OFFLINE' }) : diagnostics?.iciPrecision ?? null;
    const csv = buildSpectralCsv(shown, {
      ghostPsd,
      offlineIci: exportIci,
      provenance: prov.directMetricProvenance,
      sqiGated: sqi.signalNoisy,
      segmentSec: SEGMENT_SEC
    });
    downloadBlob(new Blob([csv], { type: 'text/csv' }), `spectral-psd-${shown.takenAt}.csv`);
  };

  // --- Derived display values (all from `shown`, so Freeze holds them too) ---
  const cohRatio = sum?.coherenceRatio ?? 0;
  const sharePct = (sum?.peakShare ?? 0) * 100;
  const peakF = sum?.peakFreq ?? null;
  const locked = cohState.locked;
  const accent = sqi.signalNoisy
    ? chart.attention
    : !sum
      ? chart.muted
      : locked
        ? chart.heart
        : chart.muted;

  const perMin = peakF !== null ? (peakF * 60).toFixed(1) : null;
  const phiSharePct = sum && sum.phi.share !== null ? sum.phi.share * 100 : null;
  const phiChancePct = sum && sum.phi.chance !== null ? sum.phi.chance * 100 : null;

  const mbdLiveWhileWelchWarming = !sum && view === 'MBD_CPL' && !!mbdCpl?.ready;
  const polesLiveWhileWelchWarming = !sum && view === 'Z_POLES' && !!tvArPoles?.ready;
  const cgsaLiveWhileWelchWarming = !sum && view === 'CGSA' && !!diagnostics?.cgsa?.ready;
  const warmupPct = Math.min(100, (warmupSec / SEGMENT_SEC) * 100);
  const welchWarmupLabel = isIntuitive
    ? `${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
    : `Welch ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`;

  const coachingCue = sqi.signalNoisy
    ? isIntuitive
      ? 'Too much noise in your heartbeat signal right now. Adjust your strap and sit still briefly until beats settle.'
      : `Signal quality gate active (${Math.round(sqi.effectiveArtifactRate * 100)}% artifacts or rejected epoch). Narrowband lock streaks, waterfall history, and hardware bests are paused until clean NN intervals return.`
    : isStale
      ? isIntuitive
        ? 'No new heartbeats have arrived for several seconds. Check your strap connection or start demo mode.'
        : 'Heartbeat feed stalled (>10 s without new RR packets). Spectral history and streaks are paused until new beats arrive.'
      : !sum
        ? mbdLiveWhileWelchWarming
          ? isIntuitive
            ? `Live wave tracking is active above. Full smoothness scores appear once ${SEGMENT_SEC} s of beats are gathered (${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s).`
            : `Live MBD+CPL ridges active (LF ${mbdCpl!.currentLfHz.toFixed(3)} Hz, HF ${mbdCpl!.currentHfHz.toFixed(3)} Hz). Welch KPIs require one full ${SEGMENT_SEC} s segment (${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s).`
          : polesLiveWhileWelchWarming
            ? isIntuitive
              ? `Live rhythm focus is tracking above. Full smoothness scores need ${SEGMENT_SEC} s (${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s).`
              : `Live TV-AR poles active (fs=${liveFsBeat.toFixed(2)} Hz). Welch KPIs require one full ${SEGMENT_SEC} s segment (${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s).`
            : cgsaLiveWhileWelchWarming
              ? isIntuitive
                ? `Wave vs. background separation is live above. Full smoothness scores appear at ${SEGMENT_SEC} s (${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s).`
                : `Live CGSA separation active (Harmonic ${diagnostics!.cgsa!.harmonicPowerPct.toFixed(0)}%, β=${diagnostics!.cgsa!.spectralBeta.toFixed(2)}). Welch KPIs require ${SEGMENT_SEC} s (${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s).`
              : isIntuitive
                ? 'Sit comfortably and breathe gently. The first full picture of your rhythm appears after about a minute.'
                : `Buffering beats: the first Welch estimate needs one full ${SEGMENT_SEC} s segment.`
        : isIntuitive
          ? peakF === null
            ? 'No single rhythm stands out yet. Slow, even breathing near 6 breaths a minute gathers it into one tall hill.'
            : locked
              ? `Your heart rhythm is ${cohState.intuitiveWord.toLowerCase()}: most of its rise and fall follows one steady wave, about ${perMin} per minute.`
              : `Your rhythm is ${cohState.intuitiveWord.toLowerCase()}. Slow, even breathing near 6 breaths a minute gathers it into one tall hill.`
          : peakF === null
            ? 'No peak in 0.04-0.26 Hz holds 5% of total power. Paced breathing near 0.10 Hz typically consolidates power into one LF peak.'
            : locked
              ? `Peak ${peakF.toFixed(3)} Hz holds ${sharePct.toFixed(0)}% of total power (ratio ${cohRatio.toFixed(2)}), consistent with respiratory-baroreflex coupling.`
              : `Peak ${peakF.toFixed(3)} Hz, ratio ${cohRatio.toFixed(2)}. Paced breathing near 0.10 Hz typically consolidates power into one LF peak.`;

  const labels = isIntuitive
    ? { coh: 'Rhythm Smoothness', peak: 'Main Rhythm', bal: 'Slow vs. Fast Swings', phi: 'Golden Spacing' }
    : { coh: 'Coherence Ratio', peak: 'Peak Frequency', bal: 'LF / HF Ratio', phi: 'Φ Window Share' };

  const panelBorder = isDarkMode ? 'border-slate-800 heart-bento-card' : 'border-slate-200 heart-bento-card';
  const cardBg = isDarkMode ? 'border-slate-800 heart-bento-card' : 'border-slate-200 heart-bento-card';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const headingText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  const badge = (tone: 'ok' | 'warn' | 'muted') =>
    `px-1.5 py-0.5 rounded border ${
      tone === 'ok'
        ? isDarkMode ? 'text-teal-300 border-teal-500/40 bg-teal-950/25' : 'text-teal-800 border-teal-400 bg-teal-50'
        : tone === 'warn'
          ? isDarkMode ? 'text-amber-300 border-amber-500/40 bg-amber-950/25' : 'text-amber-800 border-amber-400 bg-amber-50'
          : isDarkMode ? 'text-slate-400 border-slate-700' : 'text-slate-600 border-slate-300'
    }`;

  const bandCell = (name: string, range: [number, number], p: number | null, ln: number | null, dim = false) => (
    <span className={dim ? mutedText : ''}>
      {isIntuitive
        ? `${name}: ${p === null ? '--' : fmtPow(p)}`
        : `${name} ${range[0]}-${range[1]} Hz: ${p === null ? '--' : `${fmtPow(p)} ms² · ln ${ln === null ? '--' : ln.toFixed(2)}`}`}
    </span>
  );

  // Right-side contextual status readout for non-SPECTRUM tabs (fully Tri-Lens & wrap-safe)
  const rightStatusText = useMemo(() => {
    if (view === 'MBD_CPL') {
      if (mbdCpl?.ready) {
        return isIntuitive
          ? `Slow ${(mbdCpl.currentLfHz * 60).toFixed(1)}/min · Breath ${(mbdCpl.currentHfHz * 60).toFixed(1)}/min`
          : `LF ${mbdCpl.currentLfHz.toFixed(3)} Hz · HF ${mbdCpl.currentHfHz.toFixed(3)} Hz · SNR ${mbdCpl.snrDb.toFixed(1)} dB`;
      }
      return isIntuitive ? 'Live heart-wave tracker' : 'MBD β=0.015 · VLF <0.04 Hz excluded';
    }
    if (view === 'Z_POLES') {
      if (tvArPoles?.dominantPole) {
        return isIntuitive
          ? `Focus ${Math.round(tvArPoles.dominantPole.radius * 100)}% · ${(tvArPoles.dominantPole.freqHz * 60).toFixed(1)} waves/min`
          : `|z|=${tvArPoles.dominantPole.radius.toFixed(3)} · ${tvArPoles.dominantPole.freqHz.toFixed(3)} Hz · w=${tvArPoles.forgettingFactor}`;
      }
      return isIntuitive ? 'Live rhythm focus map' : 'Recursive TV-AR Complex Plane';
    }
    if (view === 'CGSA') {
      const c = diagnostics?.cgsa;
      if (c?.ready) {
        return isIntuitive
          ? `Smooth wave ${c.harmonicPowerPct.toFixed(0)}% · Background ${c.fractalPowerPct.toFixed(0)}%`
          : `Harmonic ${c.harmonicPowerPct.toFixed(0)}% · Fractal ${c.fractalPowerPct.toFixed(0)}% · β=${c.spectralBeta.toFixed(2)}`;
      }
      return isIntuitive ? 'Separating wave vs. background' : 'Yamamoto-Hughson CGSA';
    }
    return isIntuitive ? '5-minute rhythm history' : '5-second Spectral Waterfall';
  }, [view, mbdCpl, tvArPoles, diagnostics?.cgsa, isIntuitive]);

  const hrc = diagnostics?.hrCorrectedHrv;
  const activeRmssd = hrCorrected && hrc?.ready ? hrc.correctedRmssd : diagnostics?.rmssd ?? 0;
  const activeSdnn = hrCorrected && hrc?.ready ? hrc.correctedSdnn : diagnostics?.sdnn ?? 0;

  return (
    <ModuleWrapper
      title={{
        intuitive: 'Heart Rhythm Smoothness',
        empirical: 'Spectral Coherence · Welch PSD'
      }}
      subtitle={{
        intuitive: 'How smoothly your heart rhythm rises and falls',
        empirical: 'Welch PSD · MBD+CPL Ridges · Recursive TV-AR Poles'
      }}
      icon={<Sparkles size={16} />}
      isDarkMode={isDarkMode}
      haloAccentHex={accent}
      haloIntensity={sqi.signalNoisy || !sum ? 0.15 : cohState.normalized}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: handleStopAudio,
        onPreempt: handleStopAudio,
        profileLabel: isIntuitive
          ? 'Smooth Rhythm Swell (136.1 Hz)'
          : 'Spectral Coherence Harmonic Swell (136.1 Hz)',
        tuningSummary: sum
          ? `${peakF !== null ? `${peakF.toFixed(2)} Hz` : '0.10 Hz'} · ${isIntuitive ? cohState.intuitiveWord : `Ratio ${cohRatio.toFixed(2)}`}`
          : 'Warming up'
      }}
      journeyValue={sum && !sqi.signalNoisy ? cohRatio : null}
      headerContent={
        <HeaderStatusReadout
          label={
            sqi.signalNoisy
              ? isIntuitive ? 'Signal' : 'SQI'
              : !sum && mbdLiveWhileWelchWarming
                ? isIntuitive ? 'Live' : 'MBD LF'
                : isIntuitive ? 'Rhythm' : 'Coh'
          }
          value={
            sqi.signalNoisy
              ? isIntuitive ? 'Noisy' : 'Gated'
              : !sum
                ? mbdLiveWhileWelchWarming && mbdCpl!.currentLfHz > 0
                  ? isIntuitive
                    ? `${(mbdCpl!.currentLfHz * 60).toFixed(1)}`
                    : mbdCpl!.currentLfHz.toFixed(3)
                  : '--'
                : isIntuitive
                  ? cohState.intuitiveWord
                  : cohRatio >= 100
                    ? '>99'
                    : cohRatio.toFixed(2)
          }
          unit={
            sqi.signalNoisy
              ? undefined
              : !sum
                ? mbdLiveWhileWelchWarming && mbdCpl!.currentLfHz > 0
                  ? isIntuitive ? '/m' : 'Hz'
                  : undefined
                : isIntuitive
                  ? undefined
                  : 'ratio'
          }
          accentColor={!sum && mbdLiveWhileWelchWarming && !sqi.signalNoisy ? chart.heart : accent}
        />
      }
      coachingPrefix={
        isIntuitive
          ? undefined
          : sqi.signalNoisy
            ? 'Signal Settling'
            : isStale
              ? 'Signal Stale'
              : !sum
                ? mbdLiveWhileWelchWarming
                  ? `Live MBD · ${welchWarmupLabel}`
                  : polesLiveWhileWelchWarming
                    ? `Live Poles · ${welchWarmupLabel}`
                    : cgsaLiveWhileWelchWarming
                      ? `Live CGSA · ${welchWarmupLabel}`
                      : 'Warming Up'
                : cohState.empiricalWord
      }
      coachingAccentColor={accent}
      coachingCue={isIntuitive ? undefined : coachingCue}
      {...props}
    >
      {isIntuitive ? (
        <SpectralIntuitiveBento
          hasBeats={hasBeats}
          signalNoisy={sqi.signalNoisy}
          isStale={isStale}
          summary={sum}
          freqs={shown?.freqs ?? null}
          psd={shown?.psd ?? null}
          ghostFreqs={showGhost && ghost ? ghost.freqs : null}
          ghostPsd={showGhost && ghost ? ghost.psd : null}
          mbdCpl={mbdCpl}
          warmupSec={warmupSec}
          segmentSec={SEGMENT_SEC}
          windowSec={windowSec}
          logY={logY}
          isFrozen={Boolean(frozen)}
          sessionLockSec={sessionLockSec}
          bestPeakSharePct={records.bestPeakSharePct}
          canLinkPacer={canLinkPacer}
          pacerRunningNow={pacerRunningNow}
          activeBreathBpm={activeBreathBpm}
          audioNotice={audioNotice}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onChangeWindowSec={setWindowSec}
          onToggleLogY={() => setLogY(v => !v)}
          onToggleFreeze={handleToggleFreeze}
          onToggleBreathPacer={handleToggleBreathPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onExportPng={exportPng}
          onDismissAudioNotice={() => setAudioNotice(null)}
        />
      ) : (
        <SpectralEmpiricalBento>
        <div className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate Notice (pauses lock streaks, PRs, and waterfall rows on >20% artifacts) */}
        {sqi.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-500" />
              <span className="font-medium leading-snug break-words">
                {isIntuitive
                  ? 'Signal noise detected — adjust your chest strap and sit still briefly. Smoothness streaks and bests are paused until beats settle.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — narrowband lock streaks, history rows, and hardware PR recording paused until clean NN returns.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0">
              {sqi.effectiveArtifactRate > 0 ? `${Math.round(sqi.effectiveArtifactRate * 100)}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Audio mute notice (prevents silent-click confusion when master audio is muted) */}
        {audioNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/35 bg-amber-950/20 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="text-[10px] underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Warmup progress strip during first 64 s Welch collection */}
        {hasBeats && !sum && !frozen && !sqi.signalNoisy && (
          <div className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${panelBorder}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium leading-snug break-words ${headingText}`}>
                {isIntuitive
                  ? `Gathering your heart rhythm · ${Math.max(0, SEGMENT_SEC - warmupSec)} s until full smoothness score`
                  : `Welch PSD warmup · ${Math.max(0, SEGMENT_SEC - warmupSec)} s until first ${SEGMENT_SEC} s Hann segment`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] shrink-0 ${mutedText}`}>
                {Math.min(warmupSec, SEGMENT_SEC)} / {SEGMENT_SEC} s
              </span>
            </div>
            <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<ViewMode>
                ariaLabel={isIntuitive ? 'Chart view' : 'Spectral engine mode'}
                value={view}
                onChange={v => {
                  clearCanvasHover();
                  setView(v);
                }}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'MBD_CPL', label: isIntuitive ? 'Live Waves' : 'MBD + CPL' },
                  { value: 'Z_POLES', label: isIntuitive ? 'Focus Map' : 'z-Plane Poles' },
                  { value: 'SPECTRUM', label: isIntuitive ? 'Rhythm Curve' : 'Classic Welch' },
                  { value: 'CGSA', label: isIntuitive ? 'Wave Split' : 'CGSA' },
                  { value: 'HISTORY', label: 'History' }
                ]}
              />
              {(view === 'SPECTRUM' || view === 'HISTORY') && (
                <ActionSegmentedControl<BandFocus>
                  ariaLabel={isIntuitive ? 'Which speed of swings to show' : 'Frequency band focus'}
                  value={bandFocus}
                  onChange={v => setBandFocus(v)}
                  accent="cyan"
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
                    { value: 150, label: isIntuitive ? '2.5 min' : '2.5 m' },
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
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Compress tall hills so smaller waves stay visible'
                      : 'Logarithmic power axis so HF stays visible next to a tall LF peak'
                  }
                />
                <ActionToggleButton
                  active={showPhi}
                  onClick={() => setShowPhi(v => !v)}
                  icon={<Eye size={12} />}
                  label={isIntuitive ? 'Golden' : 'Φ'}
                  accent="amber"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Show or hide golden-ratio marks next to your main rhythm'
                      : 'Show or hide golden-ratio markers at f₀, Φ·f₀ and Φ²·f₀'
                  }
                />
                <ActionToggleButton
                  active={!!frozen}
                  onClick={handleToggleFreeze}
                  icon={frozen ? <Play size={11} /> : <Pause size={11} />}
                  label={frozen ? 'Resume' : 'Freeze'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Pause the picture and numbers together'
                      : 'Freeze the spectrum and every readout together'
                  }
                  disabled={!live && !frozen}
                />
                <ActionToggleButton
                  active={showGhost}
                  onClick={() => setShowGhost(v => !v)}
                  icon={<Ghost size={12} />}
                  label={isIntuitive ? 'Outline' : 'Ghost'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Show the paused curve faintly behind the live one'
                      : 'Overlay the last frozen spectrum on the live one'
                  }
                  disabled={!ghost}
                />
              </>
            ) : (
              <span className={`text-[11px] font-mono tabular-nums leading-snug break-words ${mutedText}`}>
                {rightStatusText}
              </span>
            )
          }
        />

        {/* 4 Core KPI MetricReadouts with explicit scientific provenance */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label={labels.coh}
            value={
              sqi.signalNoisy
                ? '--'
                : !sum
                  ? '--'
                  : isIntuitive
                    ? cohState.intuitiveWord
                    : cohRatio >= 100
                      ? '>99'
                      : cohRatio.toFixed(2)
            }
            unit={sqi.signalNoisy || isIntuitive || !sum ? undefined : 'ratio'}
            provenance={prov.directMetricProvenance}
            sublabel={
              sqi.signalNoisy
                ? isIntuitive ? 'Paused · noisy signal' : 'SQI gated (>20% artifacts)'
                : !sum
                  ? isIntuitive
                    ? `Gathering ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                    : mbdLiveWhileWelchWarming
                      ? `Welch ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s (MBD live)`
                      : `Welch ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                  : isIntuitive
                    ? `${sharePct.toFixed(0)}% follows one wave`
                    : `peak holds ${sharePct.toFixed(0)}% of total`
            }
            tooltip={
              isIntuitive
                ? 'How much of your heart rhythm follows one steady, smooth wave. Higher means smoother and more even.'
                : 'Power within +/-0.015 Hz of the tallest 0.04-0.26 Hz peak, divided by all other power from 0.0033 to 0.40 Hz (McCraty & Childre). Ratio 1 means the peak equals everything else.'
            }
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.peak}
            value={sqi.signalNoisy || peakF === null ? '--' : isIntuitive ? perMin ?? '--' : peakF.toFixed(3)}
            unit={sqi.signalNoisy || peakF === null ? undefined : isIntuitive ? '/min' : 'Hz'}
            provenance={prov.directMetricProvenance}
            sublabel={
              sqi.signalNoisy
                ? isIntuitive ? 'Waiting for clean beats' : 'Paused on high noise'
                : !sum
                  ? isIntuitive
                    ? `Gathering ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                    : mbdLiveWhileWelchWarming
                      ? `Welch ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                      : 'Warming up'
                  : peakF === null
                    ? isIntuitive ? 'No main wave yet' : 'No clear peak'
                    : isIntuitive
                      ? 'waves per minute'
                      : `${perMin}/min · width ${fmtHz(sum.peakFwhm)} Hz`
            }
            tooltip={
              isIntuitive
                ? 'How many times a minute your heart rate drifts up and back down in its strongest wave.'
                : `Tallest peak between 0.04 and 0.26 Hz. Width is full width at half maximum; minimum resolvable width is ${RESOLUTION_HZ.toFixed(3)} Hz.`
            }
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.bal}
            value={
              sqi.signalNoisy || !sum || sum.lfHf === null
                ? '--'
                : diagnostics?.dynamicHrvGuardrails?.rsaInLfContaminated
                  ? isIntuitive
                    ? 'Slow breath'
                    : 'RSA in LF'
                  : sum.lfHf >= 100
                    ? '>100'
                    : sum.lfHf.toFixed(2)
            }
            unit={
              sqi.signalNoisy ||
              !sum ||
              sum.lfHf === null ||
              isIntuitive ||
              Boolean(diagnostics?.dynamicHrvGuardrails?.rsaInLfContaminated)
                ? undefined
                : 'ratio'
            }
            provenance={prov.directMetricProvenance}
            sublabel={
              sqi.signalNoisy
                ? isIntuitive ? 'Waiting for clean beats' : 'Paused on high noise'
                : !sum
                  ? isIntuitive
                    ? `Gathering ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                    : mbdLiveWhileWelchWarming
                      ? `Welch ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                      : 'Warming up'
                  : diagnostics?.dynamicHrvGuardrails?.rsaInLfContaminated
                    ? isIntuitive
                      ? 'Slow breathing (<9/m) makes LF/HF meaningless'
                      : `Gated (<9 bpm): vagal RSA sits inside LF (raw ${sum.lfHf >= 100 ? '>100' : sum.lfHf.toFixed(1)})`
                    : isIntuitive
                      ? `slow ${Math.round(sum.lfNu)}% · fast ${Math.round(sum.hfNu)}%`
                      : `LF ${Math.round(sum.lfNu)} nu · HF ${Math.round(sum.hfNu)} nu`
            }
            tooltip={
              isIntuitive
                ? 'Compares slow swings with fast, breath-paced swings. Below 9 breaths/min your vagal breathing wave moves into the slow band, so this ratio is dimmed.'
                : 'Slow-Breath Band Note: below 9 breaths/min (<0.15 Hz), vagal respiratory sinus arrhythmia moves directly into the LF band (0.04-0.15 Hz), invalidating LF/HF as a sympathovagal index.'
            }
            accentColor={diagnostics?.dynamicHrvGuardrails?.rsaInLfContaminated ? chart.attention : chart.heart}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.phi}
            value={sqi.signalNoisy || phiSharePct === null ? '--' : phiSharePct.toFixed(0)}
            unit={sqi.signalNoisy || phiSharePct === null ? undefined : '%'}
            provenance="EXPLORATORY"
            sublabel={
              sqi.signalNoisy
                ? isIntuitive ? 'Waiting for clean beats' : 'Paused on high noise'
                : !sum
                  ? isIntuitive
                    ? `Gathering ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                    : mbdLiveWhileWelchWarming
                      ? `Welch ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`
                      : 'Warming up'
                  : sum.phi.f0 === null
                    ? isIntuitive ? 'No main wave yet' : 'f₀ undefined: no peak'
                    : isIntuitive
                      ? `chance alone gives ${phiChancePct === null ? '--' : phiChancePct.toFixed(0)}%`
                      : `vs ${phiChancePct === null ? '--' : phiChancePct.toFixed(0)}% flat · f₀ ${sum.phi.f0.toFixed(3)}`
            }
            tooltip={
              isIntuitive
                ? 'How much of the leftover rhythm sits at golden-ratio steps from your main wave. Only a value clearly above chance is notable. Exploratory.'
                : 'Share of off-peak power within +/-0.015 Hz of Φ·f₀ and Φ²·f₀ relative to a flat-spectrum chance baseline. Exploratory index, not a clinical standard.'
            }
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Single Unified 60 fps Viewport (Zero Duplicate Charts) */}
        <div
          className={`relative w-full h-64 rounded-xl border overflow-hidden cursor-crosshair min-w-0 ${
            isDarkMode ? 'border-slate-800' : 'border-slate-200'
          }`}
          onPointerMove={handleCanvasPointer}
          onPointerLeave={clearCanvasHover}
        >
          {view === 'MBD_CPL' ? (
            <CanvasStage
              themed
              onDraw={onDrawMbd}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Live chart tracking your slow heart wave and breathing wave over time'
                  : 'Modified B-Distribution time-frequency heatmap with 10-connected LF and HF component linking ridges'
              }
            />
          ) : view === 'Z_POLES' ? (
            <CanvasStage
              themed
              onDraw={onDrawZPoles}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Circle map showing how sharply your heart rhythm focuses toward one wave'
                  : 'Recursive Time-Variant AR complex z-plane conjugate pole trajectory inside unit circle'
              }
            />
          ) : view === 'SPECTRUM' ? (
            <CanvasStage
              themed
              onDraw={onDrawSpectrum}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Smooth curve showing how strongly your heart rhythm swings at each speed'
                  : 'Heart rate variability Welch power spectral density with VLF, LF and HF bands'
              }
            />
          ) : view === 'CGSA' ? (
            <CanvasStage
              themed
              onDraw={onDrawCgsa}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Comparison of your smooth repeating heart wave against background fractal drift'
                  : 'Coarse-Graining Spectral Analysis separating 1/f fractal floor from periodic harmonic power'
              }
            />
          ) : (
            <CanvasStage
              themed
              onDraw={onDrawHistory}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'How your heart rhythm waves changed over the last 5 minutes'
                  : '5-minute spectral history waterfall'
              }
            />
          )}

          {frozen && view === 'SPECTRUM' && (
            <span
              className={`absolute top-2 right-2 text-[10px] font-mono px-1.5 py-0.5 rounded border pointer-events-none ${
                isDarkMode
                  ? 'bg-slate-900/85 border-cyan-500/40 text-cyan-300'
                  : 'bg-white/95 border-cyan-400 text-cyan-800'
              }`}
            >
              {isIntuitive ? 'Paused' : 'FROZEN'} {new Date(frozen.takenAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {/* Absolute band powers + VLF readiness + SQI/Hardware status */}
        <div
          className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 rounded-lg border text-[11px] font-mono tabular-nums min-w-0 heart-bento-card ${
            isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'
          }`}
        >
          {bandCell(isIntuitive ? 'Very slow' : 'VLF', BANDS.VLF, sum ? sum.vlf : null, sum ? sum.lnVlf : null, vlfDim)}
          {bandCell(isIntuitive ? 'Slow' : 'LF', BANDS.LF, sum ? sum.lf : null, sum ? sum.lnLf : null)}
          {bandCell(isIntuitive ? 'Breathing' : 'HF', BANDS.HF, sum ? sum.hf : null, sum ? sum.lnHf : null)}
          <span className="flex flex-wrap items-center gap-2 ml-auto min-w-0">
            {shown && (
              <span
                className={badge(shown.vlfValid ? 'ok' : 'warn')}
                title={
                  isIntuitive
                    ? 'Very slow swings take minutes each, so this needs 5 minutes of heartbeats first.'
                    : 'VLF cycles span 25 s to 5 min and require a full 5-minute periodogram.'
                }
              >
                {isIntuitive
                  ? shown.vlfValid ? 'Very slow: ready' : `Very slow: ${Math.floor(shown.vlfDataSec)} of ${VLF_SEC} s`
                  : shown.vlfValid ? 'VLF from 5 min' : `VLF ${Math.floor(shown.vlfDataSec)}/${VLF_SEC} s`}
              </span>
            )}
            {sqi.moderateNoise && shown && (
              <span
                className={badge('warn')}
                title={
                  isIntuitive
                    ? 'Some heartbeats were missed or noisy and had to be fixed.'
                    : '5-20% of beats needed Kamath reconstruction; interpret with caution.'
                }
              >
                {Math.round(sqi.effectiveArtifactRate * 100)}% {isIntuitive ? 'beats fixed' : 'beats corrected'}
              </span>
            )}
            {sessionLockSec > 0 && (
              <span className={badge('ok')}>
                {isIntuitive ? `Smooth ${fmtDuration(sessionLockSec)}` : `Lock ${fmtDuration(sessionLockSec)}`}
              </span>
            )}
            {records.bestCoherenceRatio > 0 && (
              <span
                className={badge('muted')}
                title="Hardware-only personal best (never recorded during simulation)"
              >
                {isIntuitive
                  ? `Best ${records.bestPeakSharePct.toFixed(0)}%`
                  : `HW Best ${records.bestCoherenceRatio.toFixed(2)} · ${fmtDuration(records.longestLockSec)}`}
              </span>
            )}
            {prov.isSimulating && (
              <span className={badge('muted')}>
                {isIntuitive ? 'Demo · bests paused' : 'Sim · PRs paused'}
              </span>
            )}
            <span className={`leading-snug break-words ${mutedText}`}>
              {shown && isIntuitive
                ? `Window: ${WINDOW_LABEL[shown.windowSec]}${shown.dataSec < shown.windowSec ? ` (${Math.floor(shown.dataSec)} s)` : ''}`
                : shown
                  ? `${WINDOW_LABEL[shown.windowSec]}${shown.dataSec < shown.windowSec ? ` (${Math.floor(shown.dataSec)} s)` : ''} · ${shown.segments}x${SEGMENT_SEC} s Hann`
                  : isIntuitive
                    ? `gathering ${Math.min(warmupSec, SEGMENT_SEC)} of ${SEGMENT_SEC} s`
                    : `buffering ${Math.min(warmupSec, SEGMENT_SEC)}/${SEGMENT_SEC} s`}
            </span>
          </span>
        </div>

        {/* Unified Breath Pacer Linkage + Export + Collapsible Research Workbench Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {canLinkPacer && (
              <ActionToggleButton
                active={pacerRunningNow}
                onClick={handleToggleBreathPacer}
                icon={pacerRunningNow ? <Square size={10} /> : <Wind size={12} />}
                label={
                  pacerRunningNow
                    ? isIntuitive
                      ? `Stop Breathing Guide${activeBreathBpm ? ` (${activeBreathBpm.toFixed(1)}/m)` : ''}`
                      : `Stop Pacer${activeBreathBpm ? ` (${activeBreathBpm.toFixed(1)}/m)` : ''}`
                    : isIntuitive
                      ? 'Start 6/min Breathing Guide'
                      : 'Pace 0.10 Hz (6.0/m)'
                }
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Links directly to the unified Breath Pacer (never spawns a duplicate clock)"
              />
            )}
            {onOpenBreathPacer && pacerRunningNow && (
              <ActionToggleButton
                onClick={onOpenBreathPacer}
                label={isIntuitive ? 'Open Breathing Guide' : 'Breath Studio'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            )}
            {diagnostics && (
              <ActionToggleButton
                active={showResearchDrawer}
                onClick={() => setShowResearchDrawer(v => !v)}
                icon={showResearchDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                label={isIntuitive ? 'Extra Details' : 'Research DSP'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  isIntuitive
                    ? 'Show extra rhythm breakdown details'
                    : 'Toggle Offline ICI + TFPF, CGSA Fractal/Harmonic breakdown, and Sacha HR-Corrected HRV'
                }
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <ActionToggleButton
              onClick={exportPng}
              icon={<Download size={12} />}
              label="PNG"
              accent="cyan"
              isDarkMode={isDarkMode}
              title={isIntuitive ? 'Save this picture' : 'Download the current spectrum as an image'}
              disabled={!shown}
            />
            <ActionToggleButton
              onClick={exportCsv}
              icon={<FileText size={12} />}
              label={isIntuitive ? 'Spreadsheet' : 'CSV + ICI'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title={
                isIntuitive
                  ? 'Save the numbers as a spreadsheet file'
                  : 'Download frequencies, PSD, band powers, provenance, and offline ICI precision analysis as CSV'
              }
              disabled={!shown}
            />
          </div>
        </div>

        {/* Collapsible Theme- & Lens-Aware Research Workbench (Zero Duplicate Charts, Zero Broken dark: Classes) */}
        {showResearchDrawer && diagnostics && (
          <div className={`rounded-xl border p-3 flex flex-col gap-3 min-w-0 ${panelBorder}`}>
            {/* 1. Dong Offline ICI Precision + Auto-TFPF */}
            <div className={`rounded-lg border p-2.5 flex flex-col gap-2 min-w-0 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className={`text-xs font-semibold leading-snug break-words ${headingText}`}>
                    {isIntuitive
                      ? 'High-Precision Rhythm Check'
                      : 'Dong Offline ICI Adaptive Lag Estimator · Auto-TFPF (SNR <= 0 dB)'}
                  </div>
                  <div className={`text-[11px] leading-snug break-words ${mutedText}`}>
                    {isIntuitive
                      ? `Uses ${cleanNn.length} clean heartbeats for a sharp check without blurring changes.`
                      : `Kamath-sanitized NN (${cleanNn.length} beats) · independent of live MBD+CPL ridges above.`}
                  </div>
                </div>
                <span className={`text-[10px] uppercase tracking-wider shrink-0 ${mutedText}`}>
                  {prov.directMetricProvenance}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs min-w-0">
                <div className={`p-2 rounded border min-w-0 ${panelBorder}`}>
                  <div className={`text-[10px] ${mutedText}`}>{isIntuitive ? 'Window Fit' : 'Adaptive Lag h*'}</div>
                  <div className={`font-mono tabular-nums font-semibold break-words ${headingText}`}>
                    {offlineIci?.ready ? `${offlineIci.adaptiveLagWindow} samp` : '--'}
                  </div>
                </div>
                <div className={`p-2 rounded border min-w-0 ${panelBorder}`}>
                  <div className={`text-[10px] ${mutedText}`}>{isIntuitive ? 'Slow / Breath' : 'ICI LF / HF'}</div>
                  <div className="font-mono tabular-nums font-semibold break-words" style={{ color: chart.heartText }}>
                    {offlineIci?.ready
                      ? isIntuitive
                        ? `${(offlineIci.lfFreqHz * 60).toFixed(1)} / ${(offlineIci.hfFreqHz * 60).toFixed(1)}/m`
                        : `${offlineIci.lfFreqHz.toFixed(3)} / ${offlineIci.hfFreqHz.toFixed(3)} Hz`
                      : '--'}
                  </div>
                </div>
                <div className={`p-2 rounded border min-w-0 ${panelBorder}`}>
                  <div className={`text-[10px] ${mutedText}`}>{isIntuitive ? 'Est. Error' : 'Est. MSE (LF/HF)'}</div>
                  <div className={`font-mono tabular-nums font-semibold break-words ${headingText}`}>
                    {offlineIci?.ready
                      ? `${offlineIci.estimatedMseLf.toExponential(1)} / ${offlineIci.estimatedMseHf.toExponential(1)}`
                      : '--'}
                  </div>
                </div>
                <div className={`p-2 rounded border min-w-0 ${panelBorder}`}>
                  <div className={`text-[10px] ${mutedText}`}>{isIntuitive ? 'Clarity' : 'Signal SNR'}</div>
                  <div className={`font-mono tabular-nums font-semibold break-words ${headingText}`}>
                    {offlineIci?.ready ? `${offlineIci.snrDb.toFixed(1)} dB` : '--'}
                  </div>
                </div>
                <div className={`p-2 rounded border min-w-0 ${panelBorder}`}>
                  <div className={`text-[10px] ${mutedText}`}>{isIntuitive ? 'Noise Filter' : 'TFPF Gate'}</div>
                  <div
                    className="font-semibold break-words"
                    style={{ color: offlineIci?.ready ? (offlineIci.tfpfApplied ? chart.attentionText : chart.heartText) : undefined }}
                  >
                    {offlineIci?.ready ? (offlineIci.tfpfApplied ? 'ENGAGED' : 'STANDBY') : '--'}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. CGSA Summary + Sacha HR-Corrected HRV (No duplicate SVG chart) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
              <div className={`rounded-lg border p-2.5 flex flex-col justify-between gap-2 min-w-0 ${cardBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`text-xs font-semibold leading-snug break-words ${headingText}`}>
                    {isIntuitive
                      ? 'Smooth Wave vs. Background Drift'
                      : 'CGSA Fractal 1/f^β vs. Periodic Harmonic'}
                  </span>
                  {view !== 'CGSA' && (
                    <button
                      type="button"
                      onClick={() => setView('CGSA')}
                      className={`text-[10px] underline shrink-0 ${
                        isDarkMode ? 'text-cyan-400 hover:text-cyan-300' : 'text-cyan-700 hover:text-cyan-800'
                      }`}
                    >
                      {isIntuitive ? 'Open Split Chart' : 'View 60 fps CGSA'}
                    </button>
                  )}
                </div>
                {diagnostics.cgsa?.ready ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
                    <span style={{ color: chart.heartText }} className="font-semibold">
                      {isIntuitive ? 'Wave' : 'Harmonic'} {diagnostics.cgsa.harmonicPowerPct.toFixed(0)}%
                    </span>
                    <span style={{ color: chart.muted }}>
                      {isIntuitive ? 'Background' : 'Fractal'} {diagnostics.cgsa.fractalPowerPct.toFixed(0)}%
                    </span>
                    {!isIntuitive && (
                      <span className={mutedText}>β = {diagnostics.cgsa.spectralBeta.toFixed(2)}</span>
                    )}
                    <span className={`text-[11px] font-sans leading-snug break-words w-full ${mutedText}`}>
                      {diagnostics.cgsa.stateNote}
                    </span>
                  </div>
                ) : (
                  <span className={`text-[11px] ${mutedText}`}>
                    {isIntuitive ? 'Gathering >= 32 clean heartbeats...' : 'Buffering >= 32 clean beats...'}
                  </span>
                )}
              </div>

              <div className={`rounded-lg border p-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0 ${cardBg}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs min-w-0">
                  <div>
                    <span className={`text-[10px] uppercase mr-1.5 ${mutedText}`}>
                      {hrCorrected
                        ? isIntuitive ? 'Rate-Adjusted' : 'cRMSSD (Sacha)'
                        : isIntuitive ? 'Beat Swing' : 'Raw RMSSD'}
                    </span>
                    <span className="font-mono tabular-nums font-semibold" style={{ color: chart.heartText }}>
                      {activeRmssd > 0 ? `${activeRmssd.toFixed(1)} ms` : '--'}
                    </span>
                    {hrCorrected && hrc?.ready && (
                      <span className={`text-[10px] font-mono tabular-nums ml-1 ${mutedText}`}>({hrc.rmssdPerIbiPct.toFixed(2)}% IBI)</span>
                    )}
                  </div>
                  <div>
                    <span className={`text-[10px] uppercase mr-1.5 ${mutedText}`}>
                      {hrCorrected
                        ? isIntuitive ? 'Adjusted Spread' : 'cSDNN'
                        : isIntuitive ? 'Overall Spread' : 'Raw SDNN'}
                    </span>
                    <span className={`font-mono tabular-nums font-semibold ${headingText}`}>
                      {activeSdnn > 0 ? `${activeSdnn.toFixed(1)} ms` : '--'}
                    </span>
                  </div>
                </div>

                <ActionSegmentedControl<string>
                  ariaLabel="HRV heart-rate correction mode"
                  value={hrCorrected ? 'CORR' : 'RAW'}
                  onChange={v => setHrCorrected(v === 'CORR')}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'RAW', label: isIntuitive ? 'Raw' : 'Raw HRV' },
                    { value: 'CORR', label: isIntuitive ? 'HR-Adjusted' : 'HR-Corrected' }
                  ]}
                />
              </div>
            </div>
          </div>
        )}

        <DualLensPanel
          isDarkMode={isDarkMode}
          laymanTitle="Tracking drifting waves without blurring them"
          laymanBody="Classic heart-rhythm charts blur rapid shifts when your breathing or stress changes mid-minute. The Live Waves view tracks your slow heart rhythm wave and faster breathing wave moment by moment, the Focus Map shows how tightly your rhythm locks into one clean wave, and Wave Split separates smooth repeating waves from background drift."
          laymanTakeaway="Breathe slowly and evenly, about 6 breaths a minute, and watch the heart wave sharpen while the rhythm curve gathers into one tall peak."
          classicalTitle="Modified B-Distribution (MBD) + 10-Connected CPL, Recursive TV-AR Poles & Welch PSD"
          classicalBody="Detrended RR intervals are lifted into an analytic signal via the Hilbert transform and mapped through a lag-independent Modified B-Distribution (β = 0.015) that suppresses Wigner-Ville cross-terms between LF and HF. A 10-connected directional Component Linking (CPL) pass extracts continuous instantaneous frequency f_m(t) ridges while excluding VLF (< 0.04 Hz). Concurrently, a recursive Time-Variant AR (TV-AR, forgetting factor w = 0.96) updates conjugate z-plane poles per beat, while fixed 64 s Hann Welch segments compute Task Force band powers and McCraty-Childre coherence ratio."
          classicalFormula="G_β(t) = cosh^(-2β)(t) / ∫ cosh^(-2β)(ζ) dζ  ·  Coh = P_peak(±0.015 Hz) / (P_total - P_peak)"
          frontierTitle="Non-Stationary Autonomic Wave & Φ Harmonic Nesting"
          frontierBody="Tracking instantaneous frequency trajectories without fixed band fences reveals how baroreflex and respiratory oscillators drift, lock, separate from the 1/f^β fractal background (CGSA), and occasionally nest near golden-mean spacing (f₀, Φ·f₀, Φ²·f₀) during deep parasympathetic resonance."
          frontierCitation="Dong et al. (2012) IEEE ISSPA · Cerutti, Bianchi & Mainardi (1995) · Yamamoto & Hughson (1991) · Task Force (1996)"
        />
      </div>
        </SpectralEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
