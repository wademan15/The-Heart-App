import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  ShieldCheck,
  Triangle,
  X
} from 'lucide-react';
import { BaevskyMetrics, SanitizerReport } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  binsToCsv,
  computeDistribution,
  DistributionStats,
  DistributionWindow,
  GEOMETRIC_MIN_MINUTES
} from '../../services/distributionTopology';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';

interface DistributionTopologyModuleProps {
  id: string;
  index: number;
  rrIntervals: number[];
  /** Legacy worker metrics; the module now recomputes everything from one windowed series. */
  baevsky?: BaevskyMetrics;
  hti?: number;
  tinn?: number;
  skewness?: number;
  kurtosis?: number;
  sanitizerReport?: SanitizerReport;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type BinWidthMs = 20 | 35 | 50;
type SiMode = 'classic' | 'robust';

interface BaselineSnapshot {
  savedAt: number;
  binWidth: number;
  kde: { x: number; density: number }[];
  moMs: number;
  si: number;
  robustSi: number;
  widthMs: number;
}

const BASELINE_KEY = 'heart.distribution.baseline.v1';
const TREND_MAX_POINTS = 900;
const TREND_INTERVAL_MS = 1000;

const ZONE_META: Record<
  BaevskyMetrics['zone'],
  { intuitive: string; empirical: string; frontier: string; color: string }
> = {
  ATHLETE: {
    intuitive: 'Relaxed & Flexible',
    empirical: 'Low SI (<50)',
    frontier: 'Open Adaptive Manifold',
    color: '#38bdf8'
  },
  READY: {
    intuitive: 'Balanced',
    empirical: 'Normal SI (50–100)',
    frontier: 'Homeostatic Basin',
    color: '#34d399'
  },
  LOAD: {
    intuitive: 'Working Hard',
    empirical: 'Elevated SI (100–150)',
    frontier: 'Narrowing Attractor',
    color: '#fbbf24'
  },
  STRESS: {
    intuitive: 'Stressed & Tight',
    empirical: 'High SI (>150)',
    frontier: 'Rigid Sympathetic Lock',
    color: '#f43f5e'
  }
};

const loadBaseline = (): BaselineSnapshot | null => {
  try {
    const raw = window.localStorage.getItem(BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BaselineSnapshot;
    return Array.isArray(parsed?.kde) ? parsed : null;
  } catch {
    return null;
  }
};

const saveBaseline = (b: BaselineSnapshot | null) => {
  try {
    if (b) window.localStorage.setItem(BASELINE_KEY, JSON.stringify(b));
    else window.localStorage.removeItem(BASELINE_KEY);
  } catch {
    /* storage unavailable */
  }
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const PAD = { l: 36, r: 14, t: 20, b: 28 };

/**
 * RR Distribution Topology & Baevsky Stress.
 * One artifact-cleaned, windowed RR series drives the histogram, KDE, Task Force TINN
 * triangle (true N–Mo–M fit), Baevsky SI (classic + robust), HTI and higher moments.
 */
export const DistributionTopologyModule: React.FC<DistributionTopologyModuleProps> = ({
  id,
  index,
  rrIntervals,
  sanitizerReport,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  const [binSize, setBinSize] = useState<BinWidthMs>(50);
  const [windowSel, setWindowSel] = useState<DistributionWindow>(2);
  const [siMode, setSiMode] = useState<SiMode>('robust');
  const [showTinn, setShowTinn] = useState<boolean>(true);
  const [baseline, setBaseline] = useState<BaselineSnapshot | null>(() => loadBaseline());
  const [frozenRr, setFrozenRr] = useState<number[] | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState<number>(0);

  const sourceRr = frozenRr ?? rrIntervals;
  const stats: DistributionStats = useMemo(
    () => computeDistribution(sourceRr, windowSel, binSize),
    [sourceRr, windowSel, binSize]
  );

  const hasData = stats.bins.length > 0;
  const displaySi = siMode === 'robust' ? stats.robustSi : stats.baevsky.si;
  const zoneKey: BaevskyMetrics['zone'] = !hasData
    ? 'READY'
    : displaySi > 150
      ? 'STRESS'
      : displaySi > 100
        ? 'LOAD'
        : displaySi < 50
          ? 'ATHLETE'
          : 'READY';
  const zone = ZONE_META[zoneKey];
  const zoneLabel = isIntuitive ? zone.intuitive : isFrontier ? zone.frontier : zone.empirical;
  const zoneColor = hasData ? zone.color : '#64748b';
  const moMs = stats.baevsky.mo * 1000;

  // ---------- Slow SI trend (≤1 Hz, session only) ----------
  const trendRef = useRef<{ t: number; si: number }[]>([]);
  const lastTrendAt = useRef(0);
  const [trendVersion, setTrendVersion] = useState(0);
  useEffect(() => {
    if (!hasData || frozenRr) return;
    const now = Date.now();
    if (now - lastTrendAt.current < TREND_INTERVAL_MS) return;
    lastTrendAt.current = now;
    trendRef.current.push({ t: now, si: displaySi });
    if (trendRef.current.length > TREND_MAX_POINTS) trendRef.current.shift();
    setTrendVersion(v => v + 1);
  }, [stats, displaySi, hasData, frozenRr]);

  // ---------- Histogram draw ----------
  const layoutRef = useRef({ minX: 0, spanX: 1, plotW: 1 });
  const drawRef = useRef({
    stats,
    binSize,
    showTinn,
    baseline,
    isDarkMode,
    zoneColor,
    hoverIdx,
    isIntuitive,
    isFrozen: !!frozenRr
  });
  drawRef.current = {
    stats,
    binSize,
    showTinn,
    baseline,
    isDarkMode,
    zoneColor,
    hoverIdx,
    isIntuitive,
    isFrozen: !!frozenRr
  };

  const fluidRef = useRef({
    kde: new SpectrumFluid({ omega: 5.2, floor: 0 }),
    bins: new SpectrumFluid({ omega: 6.2, floor: 0 }),
    minX: NaN,
    maxX: NaN,
    moMs: NaN,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    tmpF: new Float32Array(0),
    tmpV: new Float32Array(0),
    binF: new Float32Array(0),
    binV: new Float32Array(0),
    baseXs: new Float32Array(0),
    baseYs: new Float32Array(0)
  });

  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      stats: s,
      binSize: bw,
      showTinn: drawTinn,
      baseline: base,
      isDarkMode: dark,
      zoneColor: zc,
      hoverIdx: hi,
      isIntuitive: intu,
      isFrozen
    } = drawRef.current;
    const fl = fluidRef.current;
    ctx.clearRect(0, 0, width, height);
    const plotW = width - PAD.l - PAD.r;
    const plotH = height - PAD.t - PAD.b;
    const muted = dark ? '#94a3b8' : '#475569';

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = PAD.t + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(PAD.l, y);
      ctx.lineTo(width - PAD.r, y);
      ctx.stroke();
    }

    if (s.bins.length === 0) {
      fl.kde.reset();
      fl.bins.reset();
      fl.minX = NaN;
      fl.maxX = NaN;
      fl.moMs = NaN;
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        intu ? `Listening to your heartbeat… (${s.sampleCount}/20 beats)` : `Collecting clean RR intervals (${s.sampleCount}/20)…`,
        width / 2,
        height / 2
      );
      ctx.textAlign = 'left';
      return;
    }

    // Shared x-range covers live and baseline curves.
    let targetMinX = s.minX;
    let targetMaxX = s.maxX;
    if (base) {
      const bx = base.kde.filter(p => p.density * bw * 100 > 0.2).map(p => p.x);
      if (bx.length) {
        targetMinX = Math.min(targetMinX, Math.min(...bx));
        targetMaxX = Math.max(targetMaxX, Math.max(...bx));
      }
    }

    const nKde = s.kde.length;
    if (fl.tmpF.length < nKde) {
      fl.tmpF = new Float32Array(nKde);
      fl.tmpV = new Float32Array(nKde);
      fl.xs = new Float32Array(nKde);
      fl.ys = new Float32Array(nKde);
    }
    let peakVal = 5;
    for (let i = 0; i < nKde; i++) {
      fl.tmpF[i] = s.kde[i].x;
      const pct = s.kde[i].density * bw * 100;
      fl.tmpV[i] = pct;
      if (pct > peakVal) peakVal = pct;
    }

    const nBins = s.bins.length;
    if (fl.binF.length < nBins) {
      fl.binF = new Float32Array(nBins);
      fl.binV = new Float32Array(nBins);
    }
    for (let i = 0; i < nBins; i++) {
      fl.binF[i] = s.bins[i].center;
      fl.binV[i] = s.bins[i].pct;
      if (s.bins[i].pct > peakVal) peakVal = s.bins[i].pct;
    }

    const basePct = base ? base.kde.map(p => p.density * bw * 100) : [];
    for (let i = 0; i < basePct.length; i++) {
      if (basePct[i] > peakVal) peakVal = basePct[i];
    }

    const targetMo = s.baevsky.mo * 1000;
    const kdeFView = fl.tmpF.subarray(0, nKde);
    const kdeVView = fl.tmpV.subarray(0, nKde);
    const binFView = fl.binF.subarray(0, nBins);
    const binVView = fl.binV.subarray(0, nBins);

    if (isFrozen) {
      fl.kde.snap(kdeFView, kdeVView);
      if (nBins >= 2) fl.bins.snap(binFView, binVView);
      fl.minX = targetMinX;
      fl.maxX = targetMaxX;
      fl.moMs = targetMo;
      fl.kde.ceiling = peakVal * 1.12;
    } else {
      fl.kde.step(kdeFView, kdeVView, dt);
      if (nBins >= 2) fl.bins.step(binFView, binVView, dt);
      fl.minX = glide(fl.minX, targetMinX, 4.5, dt);
      fl.maxX = glide(fl.maxX, targetMaxX, 4.5, dt);
      fl.moMs = glide(fl.moMs, targetMo, 5.5, dt);
      const drawnPeak = Math.max(peakVal, fl.kde.maxIn(-Infinity, Infinity), fl.bins.maxIn(-Infinity, Infinity));
      fl.kde.stepCeiling(drawnPeak * 1.12, dt, 5.5, 1.4);
    }

    const minX = Number.isFinite(fl.minX) ? fl.minX : targetMinX;
    const maxX = Number.isFinite(fl.maxX) ? fl.maxX : targetMaxX;
    const spanX = Math.max(100, maxX - minX);
    layoutRef.current = { minX, spanX, plotW };
    const mapX = (rr: number) => PAD.l + ((rr - minX) / spanX) * plotW;

    const yMax = Math.max(5.6, fl.kde.ceiling || peakVal * 1.12);
    const baseY = PAD.t + plotH;
    const mapY = (pct: number) => baseY - (Math.max(0, pct) / yMax) * plotH;

    // 1. Smoothed histogram bars
    const barW = Math.max(2, (bw / spanX) * plotW - 2);
    const useFluidBins = fl.bins.values.length === nBins;
    s.bins.forEach((bin, i) => {
      const cx = mapX(bin.center);
      const pct = useFluidBins ? fl.bins.values[i] : bin.pct;
      const topY = mapY(pct);
      const isHover = hi === i;
      ctx.fillStyle = isHover
        ? dark ? 'rgba(56,189,248,0.40)' : 'rgba(2,132,199,0.34)'
        : dark ? 'rgba(56,189,248,0.16)' : 'rgba(2,132,199,0.16)';
      ctx.strokeStyle = dark ? 'rgba(56,189,248,0.36)' : 'rgba(2,132,199,0.38)';
      ctx.lineWidth = 1;
      ctx.fillRect(cx - barW / 2, topY, barW, baseY - topY);
      ctx.strokeRect(cx - barW / 2, topY, barW, baseY - topY);
    });

    // 2. Robust range shading (2.5–97.5 percentile) + dim outlier rug
    ctx.fillStyle = dark ? 'rgba(148,163,184,0.05)' : 'rgba(15,23,42,0.04)';
    ctx.fillRect(mapX(s.p025), PAD.t, mapX(s.p975) - mapX(s.p025), plotH);
    ctx.strokeStyle = 'rgba(244,63,94,0.45)';
    ctx.lineWidth = 1;
    for (const r of s.rr) {
      if (r < s.p025 || r > s.p975) {
        const x = mapX(r);
        ctx.beginPath();
        ctx.moveTo(x, baseY + 2);
        ctx.lineTo(x, baseY + 7);
        ctx.stroke();
      }
    }

    // 3. Baseline ghost curve (monotone spline)
    if (base && base.kde.length > 1) {
      const nb = base.kde.length;
      if (fl.baseXs.length < nb) {
        fl.baseXs = new Float32Array(nb);
        fl.baseYs = new Float32Array(nb);
      }
      for (let i = 0; i < nb; i++) {
        fl.baseXs[i] = mapX(base.kde[i].x);
        fl.baseYs[i] = mapY(basePct[i]);
      }
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = dark ? 'rgba(226,232,240,0.40)' : 'rgba(30,41,59,0.36)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.baseXs, fl.baseYs, nb);
      ctx.stroke();
      ctx.restore();
    }

    // 4. True Task Force TINN triangle: N → modal peak → M
    if (drawTinn && s.tinn > 0) {
      const modal = s.bins[s.modalBinIdx];
      const modalPct = useFluidBins ? fl.bins.values[s.modalBinIdx] : modal.pct;
      const xN = mapX(s.tinnN);
      const xM = mapX(s.tinnM);
      const xPk = mapX(modal.center);
      const yPk = mapY(modalPct);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = s.geometricValid ? 'rgba(251,191,36,0.82)' : 'rgba(251,191,36,0.42)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(xN, baseY);
      ctx.lineTo(xPk, yPk);
      ctx.lineTo(xM, baseY);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(xPk, yPk, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Superfluid KDE curve (monotone spline + translucent under-fill + luminous crest)
    const drawnN = fl.kde.values.length;
    if (drawnN >= 2) {
      if (fl.xs.length < drawnN) {
        fl.xs = new Float32Array(drawnN);
        fl.ys = new Float32Array(drawnN);
      }
      for (let i = 0; i < drawnN; i++) {
        fl.xs[i] = mapX(fl.kde.freqs[i]);
        fl.ys[i] = mapY(fl.kde.values[i]);
      }

      const grad = ctx.createLinearGradient(0, PAD.t, 0, baseY);
      grad.addColorStop(0, `${zc}${dark ? '38' : '2b'}`);
      grad.addColorStop(0.75, `${zc}${dark ? '12' : '0c'}`);
      grad.addColorStop(1, `${zc}02`);
      ctx.beginPath();
      ctx.moveTo(fl.xs[0], baseY);
      traceMonotoneSpline(ctx, fl.xs, fl.ys, drawnN, true);
      ctx.lineTo(fl.xs[drawnN - 1], baseY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, drawnN);
      ctx.strokeStyle = zc;
      ctx.globalAlpha = dark ? 0.18 : 0.11;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.25;
      ctx.stroke();
      ctx.restore();
    }

    // 6. Gliding Mo marker (Baevsky 50 ms modal bin centre)
    const moDraw = Number.isFinite(fl.moMs) ? fl.moMs : targetMo;
    const moX = mapX(moDraw);
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.45)' : 'rgba(15,23,42,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(moX, PAD.t);
    ctx.lineTo(moX, baseY);
    ctx.stroke();
    if (fl.kde.ready) {
      const moY = mapY(fl.kde.sampleAt(moDraw));
      ctx.beginPath();
      ctx.arc(moX, moY, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = zc;
      ctx.fill();
      ctx.strokeStyle = dark ? '#070a11' : '#f8fafc';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    if (base) {
      const bx = mapX(base.moMs);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = dark ? 'rgba(226,232,240,0.35)' : 'rgba(30,41,59,0.35)';
      ctx.beginPath();
      ctx.moveTo(bx, PAD.t);
      ctx.lineTo(bx, baseY);
      ctx.stroke();
      ctx.restore();
    }

    // Axis labels
    ctx.fillStyle = muted;
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(minX)} ms`, PAD.l, height - 6);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(minX + spanX)} ms`, width - PAD.r, height - 6);
    ctx.textAlign = 'center';
    ctx.fillText(`${intu ? 'Typical beat' : 'Mo'} ${Math.round(moDraw)} ms`, moX, PAD.t - 6);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(yMax / 1.12)}%`, PAD.l - 5, PAD.t + 9);
    ctx.fillText('0%', PAD.l - 5, baseY);
    ctx.textAlign = 'left';
  }, []);

  // ---------- Trend draw ----------
  const handleTrendDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const pts = trendRef.current;
    const dark = drawRef.current.isDarkMode;
    const intu = drawRef.current.isIntuitive;
    ctx.clearRect(0, 0, width, height);
    const pl = 30;
    const pr = 8;
    const pt = 6;
    const pb = 14;
    const w = width - pl - pr;
    const h = height - pt - pb;
    const yMax = Math.max(200, ...pts.map(p => p.si)) * 1.05;
    const mapY = (v: number) => pt + h - (Math.min(v, yMax) / yMax) * h;
    const bands: [number, number, string][] = [
      [0, 50, 'rgba(56,189,248,0.07)'],
      [50, 100, 'rgba(52,211,153,0.07)'],
      [100, 150, 'rgba(251,191,36,0.07)'],
      [150, yMax, 'rgba(244,63,94,0.07)']
    ];
    for (const [lo, hiV, col] of bands) {
      ctx.fillStyle = col;
      ctx.fillRect(pl, mapY(hiV), w, mapY(lo) - mapY(hiV));
    }
    ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    [50, 100, 150].forEach(v => ctx.fillText(String(v), pl - 4, mapY(v) + 3));
    if (pts.length < 2) {
      ctx.textAlign = 'center';
      ctx.fillText(intu ? 'Your stress score over time shows up here…' : 'SI trend builds once per second…', pl + w / 2, pt + h / 2 + 3);
      ctx.textAlign = 'left';
      return;
    }
    const t0 = pts[0].t;
    const tSpan = Math.max(60000, pts[pts.length - 1].t - t0);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = pl + ((p.t - t0) / tSpan) * w;
      const y = mapY(p.si);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = dark ? '#e2e8f0' : '#334155';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(tSpan / 60000)} min`, pl, height - 2);
    ctx.textAlign = 'right';
    ctx.fillText('now', width - pr, height - 2);
    ctx.textAlign = 'left';
  };

  // ---------- Interactions ----------
  const chartBoxRef = useRef<HTMLDivElement>(null);
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasData) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const { minX, spanX, plotW } = layoutRef.current;
    const rr = minX + ((px - PAD.l) / plotW) * spanX;
    const idx = stats.bins.findIndex(b => rr >= b.start && rr < b.end);
    setHoverIdx(idx >= 0 ? idx : null);
    setHoverX(px);
  };

  const markBaseline = () => {
    if (baseline) {
      setBaseline(null);
      saveBaseline(null);
      return;
    }
    if (!hasData) return;
    const snap: BaselineSnapshot = {
      savedAt: Date.now(),
      binWidth: binSize,
      kde: stats.kde,
      moMs,
      si: stats.baevsky.si,
      robustSi: stats.robustSi,
      widthMs: stats.robustRangeMs
    };
    setBaseline(snap);
    saveBaseline(snap);
  };

  const toggleFreeze = () => setFrozenRr(prev => (prev ? null : rrIntervals.slice()));

  const exportPng = () => {
    const canvas = chartBoxRef.current?.querySelector('canvas');
    if (!canvas) return;
    canvas.toBlob(blob => {
      if (blob) downloadBlob(blob, `rr-distribution-${Date.now()}.png`);
    }, 'image/png');
  };

  const exportCsv = () => {
    if (!hasData) return;
    downloadBlob(new Blob([binsToCsv(stats, binSize)], { type: 'text/csv' }), `rr-distribution-${Date.now()}.csv`);
  };

  // ---------- Labels & coaching ----------
  const skewLabel = !hasData
    ? '—'
    : Math.abs(stats.skewness) < 0.35
      ? isIntuitive ? 'Even on both sides' : 'Symmetric'
      : stats.skewness > 0
        ? isIntuitive ? 'More slow beats' : 'Right-skewed (long-RR tail)'
        : isIntuitive ? 'More quick beats' : 'Left-skewed (short-RR tail)';
  const kurtLabel = !hasData
    ? '—'
    : stats.kurtosis > 0.75
      ? isIntuitive ? 'Tightly bunched' : 'Leptokurtic (peaked)'
      : stats.kurtosis < -0.5
        ? isIntuitive ? 'Widely spread' : 'Platykurtic (flat)'
        : isIntuitive ? 'Normal spread' : 'Mesokurtic';

  const confMeta = {
    NONE: { label: isIntuitive ? 'Warming up' : 'No data', color: '#64748b' },
    LOW: { label: isIntuitive ? 'Early read' : 'Low confidence', color: '#f43f5e' },
    FAIR: { label: isIntuitive ? 'Fair read' : 'Short-term', color: '#fbbf24' },
    GOOD: { label: isIntuitive ? 'Solid read' : 'Task Force valid', color: '#34d399' }
  }[stats.confidence];

  const geoNote = stats.geometricValid
    ? undefined
    : isIntuitive
      ? `Needs ${GEOMETRIC_MIN_MINUTES} minutes (${stats.durationMin.toFixed(1)} so far)`
      : `Needs ${GEOMETRIC_MIN_MINUTES} min (${stats.durationMin.toFixed(1)})`;

  const baseDelta = baseline && hasData
    ? {
        mo: Math.round(moMs - baseline.moMs),
        si: Math.round(displaySi - (siMode === 'robust' ? baseline.robustSi : baseline.si)),
        width: Math.round(stats.robustRangeMs - baseline.widthMs)
      }
    : null;

  const coachingCue = (() => {
    if (!hasData) {
      return isIntuitive
        ? 'Sit still and breathe normally while a picture of your heartbeat spacing builds up.'
        : 'Collecting artifact-cleaned RR intervals for the geometric histogram.';
    }
    if (baseDelta) {
      const sign = (v: number) => (v >= 0 ? `+${v}` : `${v}`);
      if (isIntuitive) {
        return baseDelta.width >= 15
          ? 'Your beat spacing is spreading out compared with your saved baseline. That usually means you are calmer.'
          : baseDelta.width <= -15
            ? 'Your beat spacing is tighter than your saved baseline. Long, slow exhales can help it widen.'
            : 'You are holding close to your saved baseline.';
      }
      return `vs baseline: Mo ${sign(baseDelta.mo)} ms · SI ${sign(baseDelta.si)} · 95% width ${sign(baseDelta.width)} ms.`;
    }
    if (isIntuitive) {
      return displaySi < 100
        ? 'Your heartbeat spacing is nicely varied. That is a sign of a relaxed, flexible nervous system.'
        : displaySi < 150
          ? 'Your heartbeat spacing is getting a bit narrow. Try slower, longer breaths out.'
          : 'Your heartbeat spacing is very tight, a common sign of stress. Slow exhales can loosen it.';
    }
    if (isFrontier) {
      return displaySi < 100
        ? `Broad distribution (95% width ${Math.round(stats.robustRangeMs)} ms) suggests a wide adaptive state space.`
        : `Distribution contracting (SI ${displaySi}); dynamics are settling into a narrower attractor.`;
    }
    return `${siMode === 'robust' ? 'Robust' : 'Classic'} SI ${displaySi} over ${stats.durationMin.toFixed(1)} min (${stats.sampleCount} beats, ${stats.corrections} corrected).${stats.geometricValid ? '' : ` HTI/TINN provisional until ${GEOMETRIC_MIN_MINUTES} min.`}`;
  })();

  const hoverBin = hoverIdx !== null ? stats.bins[hoverIdx] : null;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Heartbeat Spacing & Stress', empirical: 'RR Distribution & Stress Topology' }}
      subtitle={
        isIntuitive
          ? `How evenly spaced your heartbeats are · ${windowSel === 'all' ? 'whole session' : `last ${windowSel} min`} · ${stats.sampleCount} beats${frozenRr ? ' · Paused' : ''}`
          : `Baevsky SI · HTI/TINN · ${windowSel === 'all' ? 'all' : `${windowSel} min`} · ${binSize} ms bins (${stats.sampleCount} beats)${frozenRr ? ' · Frozen' : ''}`
      }
      icon={<BarChart3 className="w-4 h-4 text-amber-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'Stress' : siMode === 'robust' ? 'rSI' : 'SI'}
          value={hasData ? displaySi : '—'}
          unit={isIntuitive ? '' : 's⁻²'}
          accentColor={zoneColor}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={hasData ? zoneLabel.toUpperCase() : isIntuitive ? 'WARMING UP' : 'CALIBRATING'}
      coachingAccentColor={zoneColor}
      haloAccentHex={zoneColor}
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<DistributionWindow>
                ariaLabel={isIntuitive ? 'How much time to look at' : 'Analysis window'}
                options={[
                  { value: 1, label: isIntuitive ? '1 min' : '1m' },
                  { value: 2, label: isIntuitive ? '2 min' : '2m' },
                  { value: 5, label: isIntuitive ? '5 min' : '5m' },
                  { value: 'all', label: 'All' }
                ]}
                value={windowSel}
                onChange={setWindowSel}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<BinWidthMs>
                ariaLabel={isIntuitive ? 'Bar width' : 'Histogram bin width'}
                options={[
                  { value: 20, label: isIntuitive ? 'Fine' : '20' },
                  { value: 35, label: isIntuitive ? 'Medium' : '35' },
                  { value: 50, label: isIntuitive ? 'Coarse' : '50 ms' }
                ]}
                value={binSize}
                onChange={setBinSize}
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={siMode === 'robust'}
                onClick={() => setSiMode(m => (m === 'robust' ? 'classic' : 'robust'))}
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                label={siMode === 'robust' ? (isIntuitive ? 'Ignore odd beats' : 'Robust SI') : isIntuitive ? 'Count every beat' : 'Classic SI'}
                title={isIntuitive ? 'Ignore the odd beat so one glitch can’t throw off your stress score' : "Robust SI uses the 2.5–97.5 percentile range so one bad beat can't spike it"}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showTinn}
                onClick={() => setShowTinn(v => !v)}
                icon={<Triangle className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Show triangle' : 'TINN'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={!!baseline}
                onClick={markBaseline}
                icon={baseline ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={baseline ? (isIntuitive ? 'Forget my normal' : 'Clear Baseline') : isIntuitive ? 'Mark as my normal' : 'Mark Baseline'}
                accent="violet"
                isDarkMode={isDarkMode}
                disabled={!baseline && !hasData}
              />
              <ActionToggleButton
                active={!!frozenRr}
                onClick={toggleFreeze}
                icon={frozenRr ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenRr ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Status row */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <span className="text-3xl font-mono font-semibold tabular-nums" style={{ color: zoneColor }}>
              {hasData ? displaySi : '—'}
            </span>
            <span className="text-xs font-mono text-slate-400">
              {isIntuitive ? 'stress score' : `${siMode === 'robust' ? 'robust ' : ''}SI (s⁻²)`}
            </span>
            {hasData && <span className="text-xs font-medium text-slate-300 ml-1">{zoneLabel}</span>}
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
            <span
              className="px-2 py-0.5 rounded-md border"
              style={{ color: confMeta.color, borderColor: `${confMeta.color}55` }}
              title={`${stats.sampleCount} beats · ${stats.durationMin.toFixed(1)} min · ${stats.corrections} ${isIntuitive ? 'glitches cleaned up' : 'artifact corrections'}`}
            >
              {confMeta.label} · {stats.durationMin.toFixed(1)} min
            </span>
            {hasData && !isIntuitive && (
              <span>
                AMo {stats.baevsky.amo}% · Mo {Math.round(moMs)} · MxDM {Math.round(stats.baevsky.mxdm * 1000)} ms
              </span>
            )}
          </div>
        </div>

        {/* Bimodality & epoch warning strip (Malik & Camm geometric caveat) */}
        {(stats.bimodalFlag || sanitizerReport?.epochRejected) && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {stats.bimodalFlag
                ? isIntuitive
                  ? 'Two separate heartbeat clusters appeared (like a mix of rest and active states). Geometric scores work best on one steady state at a time.'
                  : 'Bimodal RR distribution detected (multi-state / circadian shift). Single-triangle TINN/HTI assumes a unimodal epoch; interpret geometric indices with caution.'
                : 'Current 5-minute epoch has <80% valid normal-to-normal beats; geometric indices are provisional.'}
            </span>
          </div>
        )}

        {/* Histogram + KDE + TINN + baseline ghost */}
        <div
          ref={chartBoxRef}
          className={`relative w-full h-52 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <CanvasStage
            mode={frozenRr ? 'ondemand' : 'continuous'}
            maxFps={60}
            redrawKey={`${stats.sampleCount}-${stats.rr[stats.rr.length - 1] ?? 0}-${binSize}-${windowSel}-${showTinn}-${baseline?.savedAt ?? 0}-${hoverIdx}-${zoneColor}-${isDarkMode}-${globalLens}-${!!frozenRr}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Bar chart of how far apart your heartbeats are' : 'RR interval histogram with density curve, TINN triangle and baseline comparison'}
          />
          {hoverBin && (
            <div
              className={`pointer-events-none absolute top-2 px-2 py-1 rounded-md text-[10px] font-mono tabular-nums border ${
                isDarkMode ? 'bg-slate-900/90 border-slate-700 text-slate-200' : 'bg-white/95 border-slate-300 text-slate-700'
              }`}
              style={{ left: Math.max(4, Math.min(hoverX + 10, (chartBoxRef.current?.clientWidth ?? 300) - 140)) }}
            >
              {Math.round(hoverBin.start)}–{Math.round(hoverBin.end)} ms {isIntuitive ? 'apart' : ''} · {hoverBin.count} beats · {hoverBin.pct.toFixed(1)}%
            </div>
          )}
          <div className="absolute bottom-1.5 right-2 flex gap-1">
            <button
              type="button"
              onClick={exportPng}
              title={isIntuitive ? 'Save the chart as a picture' : 'Download chart as PNG'}
              className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={exportCsv}
              title={isIntuitive ? 'Save the numbers as a spreadsheet' : 'Download bins as CSV'}
              disabled={!hasData}
              className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 transition-colors disabled:opacity-40"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] font-mono text-slate-500">
          <span><span style={{ color: zoneColor }}>━</span> {isIntuitive ? 'your shape now' : 'KDE (live)'}</span>
          {showTinn && <span><span className="text-amber-400">┄</span> {isIntuitive ? 'triangle fit' : `TINN N–M${stats.geometricValid ? '' : ' (provisional)'}`}</span>}
          {baseline && <span><span className="text-slate-300">┄</span> {isIntuitive ? 'your baseline' : `baseline ${new Date(baseline.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}</span>}
          <span><span className="text-rose-400">╷</span> {isIntuitive ? 'unusual beats' : 'outside 2.5–97.5%'}</span>
        </div>

        {/* SI trend strip */}
        <div
          className={`w-full h-16 rounded-lg border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${trendVersion}-${isDarkMode}-${isIntuitive}`}
            onDraw={handleTrendDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Your stress score over this session' : 'Stress index trend over this session'}
          />
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Spread Score' : 'Triangular Index (HTI)'}
            value={hasData ? stats.hti.toFixed(1) : '—'}
            sublabel={geoNote ?? (stats.hti >= 15 ? (isIntuitive ? 'Wide spread' : 'High') : isIntuitive ? 'Narrow spread' : 'Low')}
            tooltip={isIntuitive ? 'How spread out your heartbeat spacing is. Higher is usually more relaxed. Needs about 5 minutes to be reliable.' : 'Total beats divided by the beats in the busiest 7.8 ms bin. Valid on 5+ minute recordings.'}
            accentColor={stats.geometricValid ? '#38bdf8' : '#64748b'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Base Width' : 'TINN'}
            value={hasData ? Math.round(stats.tinn) : '—'}
            unit="ms"
            sublabel={geoNote ?? (isIntuitive ? 'wider = more relaxed' : `N ${Math.round(stats.tinnN)} → M ${Math.round(stats.tinnM)}`)}
            tooltip={isIntuitive ? 'The width of a triangle drawn over the bars. Wider means your heartbeats vary more.' : 'Base of the least-squares triangle fitted to the histogram (Task Force 1996).'}
            accentColor={stats.geometricValid ? '#fbbf24' : '#64748b'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Tail Decay' : 'Neg-Exp Decay τ'}
            value={hasData && stats.negExpDecayTauMs > 0 ? Math.round(stats.negExpDecayTauMs) : '—'}
            unit="ms"
            sublabel={stats.bimodalFlag ? (isIntuitive ? '2 peaks seen' : 'Bimodal flag') : isIntuitive ? 'Artifact-safe tail' : 'Log-linear flank fit'}
            tooltip="Artifact-immune negative-exponential flank decay constant (τ) fitted to the histogram tails outside outlier spikes."
            accentColor={stats.bimodalFlag ? '#f59e0b' : '#34d399'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Lean' : 'Skewness (γ₁)'}
            value={hasData ? `${stats.skewness >= 0 ? '+' : ''}${stats.skewness.toFixed(2)}` : '—'}
            sublabel={skewLabel}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Peakiness' : 'Excess Kurtosis (γ₂)'}
            value={hasData ? `${stats.kurtosis >= 0 ? '+' : ''}${stats.kurtosis.toFixed(2)}` : '—'}
            sublabel={kurtLabel}
            isDarkMode={isDarkMode}
          />
        </div>

        {baseDelta && !isIntuitive && (
          <div className="grid grid-cols-3 gap-2.5">
            <MetricReadout label="Δ Mo vs baseline" value={`${baseDelta.mo >= 0 ? '+' : ''}${baseDelta.mo}`} unit="ms" isDarkMode={isDarkMode} />
            <MetricReadout label="Δ SI vs baseline" value={`${baseDelta.si >= 0 ? '+' : ''}${baseDelta.si}`} isDarkMode={isDarkMode} />
            <MetricReadout label="Δ 95% width" value={`${baseDelta.width >= 0 ? '+' : ''}${baseDelta.width}`} unit="ms" isDarkMode={isDarkMode} />
          </div>
        )}

        <DualLensPanel
          classicalTitle="Task Force Geometric HRV & Baevsky Index"
          classicalBody="All values come from one artifact-cleaned RR window. Baevsky SI uses 50 ms bins (AMo, Mo) and MxDM; the robust variant swaps max−min for the 2.5–97.5 percentile range so single ectopic or missed beats cannot dominate. HTI and TINN use 1/128 s bins with a least-squares triangle (true N and M bases) and are only considered valid on recordings of 5 minutes or more."
          classicalFormula="SI = AMo / (2 · Mo · MxDM)   |   HTI = N / N_modal   |   TINN = M − N"
          frontierTitle="Phase-Distribution Plasticity"
          frontierBody="Treat the RR distribution as the footprint of the autonomic state space. A broad footprint suggests many accessible rhythms; a tall narrow one suggests the system is confined to a few. Comparing against your saved baseline shows whether a practice is widening or narrowing that footprint. This is an interpretive frame, not an established clinical measure."
          frontierCitation="Baevsky & Chernikova (2017); Task Force ESC/NASPE (1996)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
