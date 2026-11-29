import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Pause, Play, Bookmark, Eye, EyeOff } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout, GlobalLensContext, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  analyzePoincare,
  loadPoincareBaselines,
  saveRestBaseline,
  saveSessionDraft,
  PoincareBaseline,
  PoincareStats
} from '../../services/poincareAnalysis';
import type { PoincareExtendedMetrics } from '../../types';

interface PoincareModuleProps {
  id: string;
  index: number;
  /** Beat-to-beat RR intervals (ms). */
  rrIntervals: number[];
  /** Engine SD1/SD2, used only as a fallback before enough clean pairs exist. */
  sd1: number;
  sd2: number;
  poincareExtended?: PoincareExtendedMetrics;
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

type TrailWindow = 30 | 60 | 120;
type CompareMode = 'off' | 'rest' | 'last';
type PoincareViewMode = 'MULTILAG_HRVF' | 'CLASSIC';

interface TrendPoint {
  t: number;
  sd1: number;
  ratio: number;
}

const TREND_INTERVAL_MS = 5000;
const TREND_MAX_POINTS = 120; // 10 minutes
const DRAFT_INTERVAL_MS = 30000;
const MIN_PAIRS = 8;
/** Ellipse semi-axes drawn at ±2 SD. */
const ELLIPSE_SCALE = 2;

const LABELS: Record<ScienceLens, { sd1: string; sd2: string; ratio: string; cvi: string; header: string }> = {
  INTUITIVE: {
    sd1: 'Beat-to-beat flexibility',
    sd2: 'Slow rhythm range',
    ratio: 'Flex vs range',
    cvi: 'Calm index',
    header: 'Flex'
  },
  CLASSICAL: {
    sd1: 'SD1 (Short-Term)',
    sd2: 'SD2 (Long-Term)',
    ratio: 'SD1 / SD2 Ratio',
    cvi: 'Toichi CVI / CSI',
    header: 'SD1'
  },
  FRONTIER: {
    sd1: 'SD1 · Transverse',
    sd2: 'SD2 · Orbital',
    ratio: 'Aspect (SD1/SD2)',
    cvi: 'CVI / CSI',
    header: 'SD1'
  }
};

const pct = (cur: number, ref: number) => (ref > 0.1 ? ((cur - ref) / ref) * 100 : 0);
const fmtPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`;
const niceStep = (span: number) => (span <= 300 ? 50 : span <= 700 ? 100 : 200);
const ease = (cur: number, target: number, dt: number, rate = 2.5) =>
  cur + (target - cur) * (1 - Math.exp(-dt * rate));

export const PoincareModule: React.FC<PoincareModuleProps> = ({
  id,
  index,
  rrIntervals,
  sd1: engineSd1,
  sd2: engineSd2,
  poincareExtended,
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
  theme,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const lens: ScienceLens = globalLens;
  const L = LABELS[lens];

  const [viewMode, setViewMode] = useState<PoincareViewMode>('MULTILAG_HRVF');
  const [trailWindow, setTrailWindow] = useState<TrailWindow>(120);
  const [frozenRr, setFrozenRr] = useState<number[] | null>(null);
  const [showArtifacts, setShowArtifacts] = useState(true);
  const [baselines, setBaselines] = useState<{ rest?: PoincareBaseline; last?: PoincareBaseline }>(() =>
    loadPoincareBaselines()
  );
  const [compare, setCompare] = useState<CompareMode>(() => (baselines.rest ? 'rest' : 'off'));
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [trend, setTrend] = useState<TrendPoint[]>([]);

  const activeRr = frozenRr ?? rrIntervals;
  // +1 beat so the window yields `trailWindow` pairs.
  const stats: PoincareStats = useMemo(() => analyzePoincare(activeRr, trailWindow + 1), [activeRr, trailWindow]);
  const ext: PoincareExtendedMetrics = poincareExtended?.ready ? poincareExtended : stats.extended;

  const hasLocal = stats.validCount >= MIN_PAIRS;
  const sd1 = hasLocal ? stats.sd1 : engineSd1;
  const sd2 = hasLocal ? stats.sd2 : engineSd2;
  const ratio = hasLocal ? stats.ratio : engineSd2 > 0.1 ? engineSd1 / engineSd2 : 0;
  const cvi = hasLocal ? stats.cvi : 0;
  const csi = hasLocal ? stats.csi : 0;

  const reference: PoincareBaseline | undefined =
    compare === 'rest' ? baselines.rest : compare === 'last' ? baselines.last : undefined;

  // ---- Latest stats ref for timers ----------------------------------------
  const latestRef = useRef({ stats, sd1, sd2, frozen: !!frozenRr, isPowered });
  latestRef.current = { stats, sd1, sd2, frozen: !!frozenRr, isPowered };

  // Slow trend sampling (every 5 s) so the strip never flickers.
  useEffect(() => {
    const tick = () => {
      const { stats: s, frozen, isPowered: on } = latestRef.current;
      if (frozen || !on || s.validCount < MIN_PAIRS) return;
      setTrend(prev => {
        const next = [...prev, { t: Date.now(), sd1: s.sd1, ratio: s.ratio }];
        return next.length > TREND_MAX_POINTS ? next.slice(-TREND_MAX_POINTS) : next;
      });
    };
    const h = window.setInterval(tick, TREND_INTERVAL_MS);
    return () => window.clearInterval(h);
  }, []);

  // Persist this session as a draft; it becomes "Last session" next time.
  useEffect(() => {
    const save = () => {
      const { stats: s, frozen, isPowered: on } = latestRef.current;
      if (frozen || !on || s.validCount < 30) return;
      saveSessionDraft({ meanRr: s.meanRr, sd1: s.sd1, sd2: s.sd2, pairs: s.validCount, savedAt: Date.now() });
    };
    const h = window.setInterval(save, DRAFT_INTERVAL_MS);
    return () => window.clearInterval(h);
  }, []);

  useEffect(() => {
    if (!confirmOverwrite) return;
    const h = window.setTimeout(() => setConfirmOverwrite(false), 4000);
    return () => window.clearTimeout(h);
  }, [confirmOverwrite]);

  const handleSaveRest = () => {
    if (!hasLocal) return;
    if (baselines.rest && !confirmOverwrite) {
      setConfirmOverwrite(true);
      return;
    }
    const b: PoincareBaseline = {
      meanRr: stats.meanRr,
      sd1: stats.sd1,
      sd2: stats.sd2,
      pairs: stats.validCount,
      savedAt: Date.now()
    };
    saveRestBaseline(b);
    setBaselines(prev => ({ ...prev, rest: b }));
    setCompare('rest');
    setConfirmOverwrite(false);
  };

  const toggleFreeze = () => setFrozenRr(prev => (prev ? null : rrIntervals.slice(-160)));

  // ---- Main canvas ---------------------------------------------------------
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const viewRef = useRef({ center: 0, half: 0, haloX: 0, haloY: 0, init: false });
  const plain = lens === 'INTUITIVE';
  const drawRef = useRef({ stats, ext, viewMode, sd1, sd2, reference, isDarkMode, showArtifacts, hasLocal, plain });
  drawRef.current = { stats, ext, viewMode, sd1, sd2, reference, isDarkMode, showArtifacts, hasLocal, plain };

  const handleDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      stats: g,
      ext: ex,
      viewMode: vm,
      sd1: s1,
      sd2: s2,
      reference: base,
      isDarkMode: dark,
      showArtifacts: showArt,
      hasLocal: local
    } = drawRef.current;
    const view = viewRef.current;
    ctx.clearRect(0, 0, width, height);

    if (vm === 'MULTILAG_HRVF') {
      const splitX = Math.floor(width * 0.5);
      const pad = 16;
      const labelColor = dark ? '#94a3b8' : '#475569';
      const gridStroke = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.1)';

      // --- LEFT: Malik & Sosnowski 16x16 (0.1s) 3D HRVF Density Grid ---
      const gridSize = Math.max(80, Math.min(splitX - pad * 2 - 16, height - 46));
      const gx0 = Math.floor((splitX - gridSize) / 2);
      const gy0 = 24;
      const cell = gridSize / 16;

      ctx.fillStyle = labelColor;
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`16×16 HRVF Density (0.1s bins) · HRVF ${(ex.hrvf * 100).toFixed(0)}%`, gx0, 14);

      if (ex.ready && ex.grid16x16.length === 256) {
        for (let r = 0; r < 16; r++) {
          for (let c = 0; c < 16; c++) {
            const val = ex.grid16x16[r * 16 + c];
            const px = gx0 + c * cell;
            const py = gy0 + (15 - r) * cell;
            if (val > 0.005) {
              const alpha = Math.min(1, 0.14 + Math.pow(val, 0.65) * 0.86);
              const hue = 192 - val * 150; // cyan -> amber peak
              ctx.fillStyle = `hsla(${hue.toFixed(0)}, 85%, ${dark ? 56 : 45}%, ${alpha.toFixed(2)})`;
              ctx.fillRect(px + 0.5, py + 0.5, Math.max(1, cell - 1), Math.max(1, cell - 1));
              // Subtle 3D elevation highlight on high-density peaks
              if (val > 0.35) {
                ctx.fillStyle = `rgba(255,255,255,${(val * 0.35).toFixed(2)})`;
                ctx.fillRect(px + 1, py + 1, Math.max(1, cell - 2), 1.5);
              }
            }
          }
        }
      } else {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.textAlign = 'center';
        ctx.fillText('Collecting beats for 16×16 HRVF…', gx0 + gridSize / 2, gy0 + gridSize / 2);
        ctx.textAlign = 'left';
      }

      // Identity diagonal & border
      ctx.strokeStyle = gridStroke;
      ctx.strokeRect(gx0, gy0, gridSize, gridSize);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = dark ? 'rgba(148,163,184,0.35)' : 'rgba(71,85,105,0.35)';
      ctx.beginPath();
      ctx.moveTo(gx0, gy0 + gridSize);
      ctx.lineTo(gx0 + gridSize, gy0);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = labelColor;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('0.3s → RRₙ → 1.9s', gx0 + gridSize / 2, gy0 + gridSize + 13);

      // Divider
      ctx.strokeStyle = gridStroke;
      ctx.beginPath();
      ctx.moveTo(splitX, 14);
      ctx.lineTo(splitX, height - 14);
      ctx.stroke();

      // --- RIGHT: Multi-Lag (m = 1..8) SD1 / SD2 / SD12 Curvilinearity Plot ---
      const rx0 = splitX + 34;
      const rw = Math.max(60, width - rx0 - 14);
      const ry0 = 26;
      const rh = Math.max(60, height - 56);

      ctx.fillStyle = labelColor;
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`Multi-Lag SD1/SD2 (m=1..8) · curve ${ex.curvilinearitySlope.toFixed(2)}`, rx0, 14);
      ctx.strokeStyle = gridStroke;
      ctx.strokeRect(rx0, ry0, rw, rh);

      if (ex.ready && ex.lags.length >= 2) {
        const maxMs = Math.max(30, ...ex.lags.map(l => Math.max(l.sd1, l.sd2))) * 1.12;
        const mapLx = (m: number) => rx0 + ((m - 1) / Math.max(1, ex.lags.length - 1)) * rw;
        const mapLy = (v: number) => ry0 + rh - (Math.min(maxMs, v) / maxMs) * rh;

        const plotSeries = (vals: number[], color: string, dashed = false) => {
          ctx.save();
          if (dashed) ctx.setLineDash([4, 3]);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          vals.forEach((v, idx) => {
            const x = mapLx(ex.lags[idx].lag);
            const y = mapLy(v);
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
          ctx.restore();
          vals.forEach((v, idx) => {
            ctx.beginPath();
            ctx.arc(mapLx(ex.lags[idx].lag), mapLy(v), 2.8, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
          });
        };

        plotSeries(ex.lags.map(l => l.sd2), '#fbbf24', true);
        plotSeries(ex.lags.map(l => l.sd1), '#2dd4bf', false);

        ctx.fillStyle = labelColor;
        ctx.font = '9px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(maxMs)}ms`, rx0 - 4, ry0 + 8);
        ctx.fillText('0', rx0 - 4, ry0 + rh);
        ctx.textAlign = 'center';
        ex.lags.forEach(l => {
          ctx.fillText(`m${l.lag}`, mapLx(l.lag), ry0 + rh + 12);
        });
        ctx.textAlign = 'left';
        ctx.fillStyle = '#2dd4bf';
        ctx.fillText('— SD1', rx0 + 4, ry0 + 12);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText('- - SD2', rx0 + 52, ry0 + 12);
      } else {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Awaiting m=1..8 lag series…', rx0 + rw / 2, ry0 + rh / 2);
      }
      ctx.textAlign = 'left';
      return;
    }

    const padL = 40;
    const padB = 26;
    const size = Math.max(60, Math.min(width - padL - 12, height - padB - 12));
    const originX = padL + (width - padL - 12 - size) / 2;
    const originY = (height - padB - size) / 2 + 4;

    // Target bounds, eased so the axes never jump.
    const maxAxis = Math.max(s1, s2, base ? Math.max(base.sd1, base.sd2) : 0);
    const targetHalf = Math.max(160, Math.min(450, maxAxis * ELLIPSE_SCALE * 1.7));
    const targetCenter = g.meanRr;
    if (!view.init) {
      view.center = targetCenter;
      view.half = targetHalf;
      view.init = true;
    } else {
      view.center = ease(view.center, targetCenter, dt, 1.2);
      view.half = ease(view.half, targetHalf, dt, 1.2);
    }
    const minRr = Math.max(250, view.center - view.half);
    const maxRr = Math.min(2000, view.center + view.half);
    const span = Math.max(200, maxRr - minRr);

    const mapX = (rr: number) => originX + ((rr - minRr) / span) * size;
    const mapY = (rr: number) => originY + size - ((rr - minRr) / span) * size;
    const inPlot = (px: number, py: number) =>
      px >= originX && px <= originX + size && py >= originY && py <= originY + size;

    const gridColor = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    const labelColor = dark ? '#94a3b8' : '#475569';

    // Frame
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.15)';
    ctx.lineWidth = 1;
    ctx.strokeRect(originX, originY, size, size);

    // Ticks & grid
    const step = niceStep(span);
    ctx.font = '10px monospace';
    ctx.fillStyle = labelColor;
    for (let v = Math.ceil(minRr / step) * step; v <= maxRr; v += step) {
      const gx = mapX(v);
      const gy = mapY(v);
      ctx.strokeStyle = gridColor;
      ctx.beginPath();
      ctx.moveTo(gx, originY);
      ctx.lineTo(gx, originY + size);
      ctx.moveTo(originX, gy);
      ctx.lineTo(originX + size, gy);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(`${v}`, gx, originY + size + 12);
      ctx.textAlign = 'right';
      ctx.fillText(`${v}`, originX - 4, gy + 3);
    }
    ctx.textAlign = 'center';
    ctx.fillText(drawRef.current.plain ? 'This beat (ms)' : 'RRₙ (ms)', originX + size / 2, originY + size + 23);
    ctx.save();
    ctx.translate(10, originY + size / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(drawRef.current.plain ? 'Next beat (ms)' : 'RRₙ₊₁ (ms)', 0, 0);
    ctx.restore();

    // Identity line
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.4)' : 'rgba(71, 85, 105, 0.4)';
    ctx.beginPath();
    ctx.moveTo(originX, originY + size);
    ctx.lineTo(originX + size, originY);
    ctx.stroke();
    ctx.restore();

    if (g.pairs.length < 3) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(drawRef.current.plain ? 'Waiting for a few heartbeats…' : 'Awaiting beat pairs for Poincaré return map…', originX + size / 2, originY + size / 2);
      ctx.textAlign = 'left';
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(originX, originY, size, size);
    ctx.clip();

    // Reference ellipse (amber dashed)
    if (base) {
      ctx.save();
      ctx.translate(mapX(base.meanRr), mapY(base.meanRr));
      ctx.rotate(-Math.PI / 4);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        Math.max(4, ((base.sd2 * ELLIPSE_SCALE) / span) * size),
        Math.max(4, ((base.sd1 * ELLIPSE_SCALE) / span) * size),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    // Live ellipse from the displayed clean pairs
    if (local) {
      const rx = Math.max(4, ((s2 * ELLIPSE_SCALE) / span) * size);
      const ry = Math.max(4, ((s1 * ELLIPSE_SCALE) / span) * size);
      ctx.save();
      ctx.translate(mapX(g.meanRr), mapY(g.meanRr));
      ctx.rotate(-Math.PI / 4);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = dark ? 'rgba(34, 211, 238, 0.08)' : 'rgba(2, 132, 199, 0.07)';
      ctx.fill();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.strokeStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.lineTo(rx, 0);
      ctx.stroke();
      ctx.strokeStyle = '#2dd4bf';
      ctx.beginPath();
      ctx.moveTo(0, -ry);
      ctx.lineTo(0, ry);
      ctx.stroke();
      ctx.restore();
    }

    // Beat cloud (recency shaded); artifacts as faint hollow rings
    const total = g.pairs.length;
    for (let i = 0; i < total; i++) {
      const p = g.pairs[i];
      const px = mapX(p.x);
      const py = mapY(p.y);
      if (!inPlot(px, py)) continue;
      if (!p.valid) {
        if (!showArt) continue;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.strokeStyle = dark ? 'rgba(244, 114, 182, 0.45)' : 'rgba(190, 24, 93, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
        continue;
      }
      const age = i / Math.max(1, total - 1);
      ctx.beginPath();
      ctx.arc(px, py, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = dark
        ? `rgba(34, 211, 238, ${(0.22 + age * 0.68).toFixed(2)})`
        : `rgba(8, 145, 178, ${(0.25 + age * 0.65).toFixed(2)})`;
      ctx.fill();
    }

    // Latest beat: soft halo that glides to its new position (no pulsing)
    const last = g.pairs[total - 1];
    const tx = mapX(last.x);
    const ty = mapY(last.y);
    if (!Number.isFinite(view.haloX) || view.haloX === 0) {
      view.haloX = tx;
      view.haloY = ty;
    } else {
      view.haloX = ease(view.haloX, tx, dt, 4);
      view.haloY = ease(view.haloY, ty, dt, 4);
    }
    const grad = ctx.createRadialGradient(view.haloX, view.haloY, 0, view.haloX, view.haloY, 11);
    grad.addColorStop(0, 'rgba(251, 191, 36, 0.75)');
    grad.addColorStop(0.45, 'rgba(251, 191, 36, 0.25)');
    grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(view.haloX, view.haloY, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore(); // clip

    // Hover crosshair + nearest-pair readout
    const hover = hoverRef.current;
    if (hover && inPlot(hover.x, hover.y)) {
      let best = -1;
      let bestD = 14 * 14;
      for (let i = 0; i < total; i++) {
        const p = g.pairs[i];
        if (!p.valid && !showArt) continue;
        const dx = mapX(p.x) - hover.x;
        const dy = mapY(p.y) - hover.y;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.18)' : 'rgba(15, 23, 42, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hover.x, originY);
      ctx.lineTo(hover.x, originY + size);
      ctx.moveTo(originX, hover.y);
      ctx.lineTo(originX + size, hover.y);
      ctx.stroke();

      if (best >= 0) {
        const p = g.pairs[best];
        const px = mapX(p.x);
        const py = mapY(p.y);
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.strokeStyle = dark ? '#e2e8f0' : '#0f172a';
        ctx.stroke();
        const d = p.y - p.x;
        const text = drawRef.current.plain
          ? `This beat ${Math.round(p.x)} ms · next ${Math.round(p.y)} ms · change ${d >= 0 ? '+' : ''}${Math.round(d)} ms${p.valid ? '' : ' · skipped (glitch)'}`
          : `RRₙ ${Math.round(p.x)} · RRₙ₊₁ ${Math.round(p.y)} · ΔRR ${d >= 0 ? '+' : ''}${Math.round(d)} ms${p.valid ? '' : ' · artifact'}`;
        ctx.font = '10px monospace';
        const tw = ctx.measureText(text).width + 12;
        const bx = Math.min(originX + size - tw, Math.max(originX, px - tw / 2));
        const by = py - 26 < originY ? py + 10 : py - 26;
        ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
        ctx.fillRect(bx, by, tw, 17);
        ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.3)' : 'rgba(15, 23, 42, 0.2)';
        ctx.strokeRect(bx, by, tw, 17);
        ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
        ctx.textAlign = 'left';
        ctx.fillText(text, bx + 6, by + 12);
      }
    }
    ctx.textAlign = 'left';
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    hoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerLeave = () => {
    hoverRef.current = null;
  };

  // ---- Trend strip ---------------------------------------------------------
  const trendRef = useRef({ trend, isDarkMode, plain });
  trendRef.current = { trend, isDarkMode, plain };

  const drawTrend = ({ ctx, width, height }: CanvasDrawContext) => {
    const { trend: tr, isDarkMode: dark, plain: pl } = trendRef.current;
    ctx.clearRect(0, 0, width, height);
    const pad = 6;
    ctx.font = '10px monospace';
    if (tr.length < 2) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(pl ? 'Your trend appears after a few seconds…' : 'Session trend builds every 5 s…', width / 2, height / 2 + 3);
      ctx.textAlign = 'left';
      return;
    }
    const maxSd1 = Math.max(20, ...tr.map(p => p.sd1)) * 1.15;
    const x = (i: number) => pad + (i / (TREND_MAX_POINTS - 1)) * (width - pad * 2);
    const offset = TREND_MAX_POINTS - tr.length;

    const line = (vals: number[], max: number, color: string, dash: number[]) => {
      ctx.save();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      vals.forEach((v, i) => {
        const px = x(i + offset);
        const py = height - pad - (Math.min(v, max) / max) * (height - pad * 2);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    };
    line(tr.map(p => p.sd1), maxSd1, '#2dd4bf', []);
    line(tr.map(p => p.ratio), 1, dark ? 'rgba(34, 211, 238, 0.7)' : 'rgba(8, 145, 178, 0.8)', [4, 3]);

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.fillText(`${pl ? 'Flexibility' : 'SD1'} ${tr[tr.length - 1].sd1.toFixed(1)} ms`, pad, 12);
    ctx.textAlign = 'right';
    ctx.fillText(`${pl ? 'flex vs range' : 'ratio'} ${tr[tr.length - 1].ratio.toFixed(2)}`, width - pad, 12);
    ctx.textAlign = 'left';
  };

  // ---- Copy ----------------------------------------------------------------
  const dSd1 = reference ? pct(sd1, reference.sd1) : null;
  const dSd2 = reference ? pct(sd2, reference.sd2) : null;
  const refName = compare === 'rest' ? 'rest baseline' : 'last session';

  const coachingCue = (() => {
    if (!hasLocal) {
      return lens === 'INTUITIVE'
        ? 'Sit still and breathe normally while a few dozen clean beats collect.'
        : `Collecting clean beat pairs (${stats.validCount}/${MIN_PAIRS}) before fitting the SD1/SD2 ellipse.`;
    }
    if (dSd1 !== null && reference) {
      if (lens === 'INTUITIVE') {
        return dSd1 >= 10
          ? `Your beat-to-beat flexibility is ${fmtPct(dSd1)} above your ${refName}. Your body's calming side is more active.`
          : dSd1 <= -10
            ? `Flexibility is ${fmtPct(dSd1)} below your ${refName}. Try slower, longer exhales.`
            : `You're right around your ${refName}.`;
      }
      return `SD1 ${sd1.toFixed(1)} ms (${fmtPct(dSd1)}) and SD2 ${sd2.toFixed(1)} ms (${fmtPct(dSd2 ?? 0)}) vs ${refName} (${reference.sd1.toFixed(1)} / ${reference.sd2.toFixed(1)} ms).`;
    }
    if (lens === 'INTUITIVE') {
      return sd1 >= 40
        ? 'Wide cloud across the diagonal: your heart is shifting gears freely.'
        : sd1 >= 20
          ? 'Moderate spread. Long, unhurried exhales widen the cloud.'
          : 'Tight cluster. Save a calm reference, then slow your breath and watch it widen.';
    }
    if (lens === 'FRONTIER') {
      return `Aspect ${ratio.toFixed(2)} · GI ${stats.guzikGi.toFixed(0)}% · PI ${stats.portaPi.toFixed(0)}% · lag-SD1 ${stats.lagSd1[0].toFixed(0)}→${stats.lagSd1[4].toFixed(0)} ms.`;
    }
    return sd1 >= 40
      ? `Broad transverse SD1 (${sd1.toFixed(1)} ms) across ${stats.validCount} clean pairs indicates strong vagal modulation.`
      : sd1 >= 20
        ? `Moderate transverse dispersion (SD1 ${sd1.toFixed(1)} ms). Longer exhales widen the teal SD1 axis.`
        : `Compact cloud (SD1 ${sd1.toFixed(1)} ms). Save a rest baseline, then lengthen your exhale.`;
  })();

  const artifactPct = stats.pairs.length > 0 ? (stats.rejectedCount / stats.pairs.length) * 100 : 0;
  const lagMax = Math.max(1, ...stats.lagSd1);
  const panelBg = isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Heartbeat Pattern Map' : 'Poincaré Return Map'}
      subtitle={
        plain
          ? `Each dot is one heartbeat and the next · ${stats.validCount} beats${frozenRr ? ' · Paused' : ''}`
          : `RRₙ vs RRₙ₊₁ · ${stats.validCount} clean pairs${stats.rejectedCount ? ` · ${stats.rejectedCount} rejected` : ''}${frozenRr ? ' · Frozen' : ''}`
      }
      icon={<Crosshair className="w-4 h-4 text-cyan-400" />}
      headerContent={<HeaderStatusReadout label={L.header} value={sd1.toFixed(1)} unit="ms" accentColor="#2dd4bf" />}
      coachingCue={coachingCue}
      coachingPrefix={plain ? 'Beat Map' : 'Poincaré'}
      coachingAccentColor="#2dd4bf"
      haloAccentHex="#22d3ee"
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
            <div className="flex flex-wrap items-center gap-2">
              <ActionSegmentedControl<PoincareViewMode>
                ariaLabel="Poincaré display mode"
                options={[
                  { value: 'MULTILAG_HRVF', label: 'Multi-Lag & HRVF' },
                  { value: 'CLASSIC', label: 'Classic Lag-1' }
                ]}
                value={viewMode}
                onChange={setViewMode}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<TrailWindow>
                ariaLabel="Poincaré beat window"
                options={[
                  { value: 30, label: '30 beats' },
                  { value: 60, label: '60 beats' },
                  { value: 120, label: '120 beats' }
                ]}
                value={trailWindow}
                onChange={setTrailWindow}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </div>
          }
          right={
            <>
              <ActionToggleButton
                active={showArtifacts}
                onClick={() => setShowArtifacts(v => !v)}
                icon={showArtifacts ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                label={plain ? 'Glitches' : 'Artifacts'}
                accent="rose"
                isDarkMode={isDarkMode}
                title={plain ? 'Show skipped glitchy beats as faint rings' : 'Show rejected (ectopic / out-of-range) beat pairs as faint rings'}
              />
              <ActionToggleButton
                active={!!frozenRr}
                onClick={toggleFreeze}
                icon={frozenRr ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenRr ? 'Resume' : plain ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <ModuleActionStrip
          left={
            <ActionSegmentedControl<CompareMode>
              ariaLabel="Compare against baseline"
              options={[
                { value: 'off', label: 'No compare' },
                { value: 'rest', label: baselines.rest ? 'Rest' : 'Rest (none)' },
                { value: 'last', label: baselines.last ? 'Last session' : 'Last (none)' }
              ]}
              value={compare}
              onChange={setCompare}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <ActionToggleButton
              active={confirmOverwrite}
              onClick={handleSaveRest}
              icon={<Bookmark className="w-3.5 h-3.5" />}
              label={confirmOverwrite ? 'Tap again to overwrite' : baselines.rest ? 'Update rest' : 'Save rest baseline'}
              accent="amber"
              isDarkMode={isDarkMode}
              disabled={!hasLocal}
              title={plain ? 'Save this as your calm reference to compare with later' : 'Save the current ellipse as your resting reference (kept between sessions)'}
            />
          }
        />

        <div
          className={`w-full h-72 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Poincaré RR_n versus RR_n+1 return map with SD1 and SD2 ellipse"
          />
        </div>

        <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] ${plain ? '' : 'font-mono'} text-slate-500 -mt-2`}>
          <span><span className="text-cyan-400">●</span> {plain ? 'heartbeats' : 'clean beats'}</span>
          {showArtifacts && <span><span className="text-pink-400">○</span> {plain ? 'glitches' : 'artifacts'} ({artifactPct.toFixed(0)}%)</span>}
          <span><span className="text-amber-400">●</span> {plain ? 'newest beat' : 'latest'}</span>
          {reference && <span><span className="text-amber-400">- -</span> {refName}</span>}
          <span>{plain ? 'oval = your usual spread' : 'ellipse ±2 SD'}</span>
        </div>

        <div className={`w-full h-14 rounded-lg border overflow-hidden ${panelBg}`}>
          <CanvasStage
            mode="ondemand"
            redrawKey={`${trend.length}-${trend[trend.length - 1]?.t ?? 0}-${isDarkMode}`}
            onDraw={drawTrend}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Session trend of SD1 and SD1/SD2 ratio"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label={L.sd1}
            value={sd1.toFixed(1)}
            unit="ms"
            sublabel={dSd1 !== null ? `${fmtPct(dSd1)} vs ${compare === 'rest' ? 'rest' : 'last'}` : lens === 'INTUITIVE' ? 'How easily your heart adjusts' : 'Transverse · Vagal'}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.sd2}
            value={sd2.toFixed(1)}
            unit="ms"
            sublabel={dSd2 !== null ? `${fmtPct(dSd2)} vs ${compare === 'rest' ? 'rest' : 'last'}` : lens === 'INTUITIVE' ? 'Overall swing' : 'Longitudinal · Overall'}
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.ratio}
            value={ratio.toFixed(2)}
            sublabel={lens === 'INTUITIVE' ? 'Higher = more relaxed' : 'Autonomic balance'}
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.cvi}
            value={cvi > 0 ? cvi.toFixed(2) : '--'}
            sublabel={lens === 'INTUITIVE' ? `Stress index ${csi.toFixed(2)}` : `CSI ${csi.toFixed(2)}`}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Multi-Lag Curvilinearity, 3D HRVF & Esperer 10-Class Morphology */}
        {ext.ready && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <MetricReadout
              label="Esperer Morphology"
              value={ext.espererClass.replace(/_/g, ' ')}
              sublabel={ext.espererDescription}
              accentColor="#38bdf8"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Malik–Sosnowski HRVF"
              value={(ext.hrvf * 100).toFixed(1)}
              unit="%"
              sublabel="16×16 (0.1s) 3D density"
              accentColor="#2dd4bf"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Lag Curvilinearity"
              value={ext.curvilinearitySlope.toFixed(2)}
              sublabel={ext.curvilinearitySlope < 0.08 ? 'flattened (uncoupled)' : 'healthy curved memory'}
              accentColor={ext.curvilinearitySlope < 0.08 ? '#fbbf24' : '#22d3ee'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="SD12 (m=1 → m=8)"
              value={
                ext.lags.length >= 8
                  ? `${ext.lags[0].sd12.toFixed(2)} → ${ext.lags[7].sd12.toFixed(2)}`
                  : '--'
              }
              sublabel="multi-lag aspect ratio"
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {lens === 'FRONTIER' && (
          <div className={`rounded-lg border p-3 ${panelBg}`}>
            <div className="grid grid-cols-2 gap-2.5 mb-3">
              <MetricReadout
                label="Guzik GI (HRA)"
                value={hasLocal ? stats.guzikGi.toFixed(0) : '--'}
                unit="%"
                sublabel="Deceleration share · ~50% symmetric"
                tooltip="Share of off-identity distance from beats that lengthen (above the line). Healthy rest is often slightly above 50%."
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Porta PI (HRA)"
                value={hasLocal ? stats.portaPi.toFixed(0) : '--'}
                unit="%"
                sublabel="Acceleration count share"
                tooltip="Percentage of off-identity points below the line (beats that shorten)."
                isDarkMode={isDarkMode}
              />
            </div>
            <div className="text-[11px] font-medium text-slate-400 mb-1.5">Lag-m SD1 profile (ms)</div>
            <div className="flex items-end gap-2 h-16">
              {stats.lagSd1.map((v, i) => (
                <div key={i} className="flex-1 flex flex-col items-center justify-end h-full">
                  <div className="text-[10px] font-mono text-slate-500 mb-0.5">{v > 0 ? v.toFixed(0) : '--'}</div>
                  <div
                    className="w-full rounded-sm bg-teal-400/60 transition-[height] duration-700"
                    style={{ height: `${Math.max(2, (v / lagMax) * 70)}%` }}
                  />
                  <div className="text-[10px] font-mono text-slate-500 mt-0.5">m={i + 1}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Multi-Lag Poincaré (m=1..8), 3D HRVF & Esperer Morphology"
          classicalBody="Extending lag-1 Brennan ellipses across lags m = 1..8 reveals autonomic curvilinearity — healthy vagal-baroreflex coupling curves SD1/SD2 across lags, whereas uncoupled rhythms flatten. The 16×16 (0.1 s) 3D density grid computes Malik & Sosnowski's HRV Fraction (HRVF), and Esperer's 10-class taxonomy classifies scatter geometry (Comet, Torpedo, Fan, Island, Side-Lobe, etc.) to distinguish healthy respiratory modulation from ectopy."
          classicalFormula="SD1(m) = SD((RR_{n+m}−RR_n)/√2) · HRVF = peak 3D box fraction · Esperer 10-Class Taxonomy"
          frontierTitle="Phase-Space Elasticity & Heart-Rate Asymmetry"
          frontierBody="Accelerations and decelerations are not mirror images: Guzik's index measures how much of the off-diagonal spread comes from lengthening beats, and Porta's index counts shortening beats. Multi-lag curvilinearity maps how beat-to-beat memory unfolds into slower orbital motion."
          frontierCitation="Brennan (2001) · Malik & Sosnowski · Esperer (2008) · Guzik (2006) · Porta (2008)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
