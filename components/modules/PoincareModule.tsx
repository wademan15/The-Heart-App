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

interface PoincareModuleProps {
  id: string;
  index: number;
  /** Beat-to-beat RR intervals (ms). */
  rrIntervals: number[];
  /** Engine SD1/SD2, used only as a fallback before enough clean pairs exist. */
  sd1: number;
  sd2: number;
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
  const drawRef = useRef({ stats, sd1, sd2, reference, isDarkMode, showArtifacts, hasLocal, plain });
  drawRef.current = { stats, sd1, sd2, reference, isDarkMode, showArtifacts, hasLocal, plain };

  const handleDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { stats: g, sd1: s1, sd2: s2, reference: base, isDarkMode: dark, showArtifacts: showArt, hasLocal: local } =
      drawRef.current;
    const view = viewRef.current;
    ctx.clearRect(0, 0, width, height);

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
          classicalTitle="Brennan Poincaré Ellipse & Toichi Indices"
          classicalBody="Plots each inter-beat interval against its successor. Transverse dispersion (SD1) quantifies rapid beat-to-beat parasympathetic modulation, while longitudinal dispersion (SD2) captures slower baroreflex and sympathetic variability. SD1/SD2 here are computed from the clean pairs on screen; pairs whose beats change by more than 20% (Malik rule) or fall outside 320–1850 ms are rejected as likely ectopics or artifacts."
          classicalFormula="SD1 = SD((RRₙ₊₁ − RRₙ)/√2)   |   SD2 = SD((RRₙ₊₁ + RRₙ)/√2)   |   CVI = log₁₀(16 · SD1 · SD2)"
          frontierTitle="Phase-Space Elasticity & Heart-Rate Asymmetry"
          frontierBody="Accelerations and decelerations are not mirror images: Guzik's index measures how much of the off-diagonal spread comes from lengthening beats, and Porta's index counts shortening beats. Rising SD1 across lags shows how quickly beat-to-beat memory fades into slower orbital motion."
          frontierCitation="Brennan et al. (2001) IEEE TBME · Toichi et al. (1997) JANS · Guzik et al. (2006) Biomed Tech · Porta et al. (2008) Am J Physiol"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
