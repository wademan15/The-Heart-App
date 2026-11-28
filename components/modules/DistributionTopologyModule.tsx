import React, { useMemo, useRef } from 'react';
import { BarChart3 } from 'lucide-react';
import { BaevskyMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface DistributionTopologyModuleProps {
  id: string;
  index: number;
  rrIntervals: number[];
  baevsky: BaevskyMetrics;
  hti: number;
  tinn: number;
  skewness: number;
  kurtosis: number;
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

const ZONE_META: Record<BaevskyMetrics['zone'], { label: string; color: string }> = {
  ATHLETE: { label: 'Deep Parasympathetic Reserve', color: '#38bdf8' },
  READY: { label: 'Balanced Homeostasis', color: '#34d399' },
  LOAD: { label: 'Sympathetic Activation', color: '#fbbf24' },
  STRESS: { label: 'High Sympathetic Constriction', color: '#f43f5e' }
};

/**
 * Unified RR Distribution & Stress Topology Instrument.
 * Consolidates Baevsky Stress Index (SI, AMo, Mo, MxDM), HRV Triangular Index (HTI/TINN),
 * and true Empirical Skewness & Kurtosis KDE into one authoritative geometric analysis card.
 */
export const DistributionTopologyModule: React.FC<DistributionTopologyModuleProps> = ({
  id,
  index,
  rrIntervals,
  baevsky,
  hti,
  tinn,
  skewness,
  kurtosis,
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
  // Compute real 50 ms bins + empirical Gaussian Kernel Density Estimate (reflects real skewness/kurtosis)
  const dist = useMemo(() => {
    const clean = rrIntervals.filter(r => r >= 350 && r <= 1800).slice(-240);
    if (clean.length < 10) {
      return {
        bins: [] as { center: number; count: number; pct: number }[],
        kde: [] as { x: number; y: number }[],
        minX: 600,
        maxX: 1100,
        mean: 850,
        maxDensity: 1,
        sampleCount: clean.length
      };
    }

    const minVal = Math.min(...clean);
    const maxVal = Math.max(...clean);
    const mean = clean.reduce((a, b) => a + b, 0) / clean.length;
    const variance = clean.reduce((a, b) => a + (b - mean) ** 2, 0) / clean.length;
    const std = Math.max(12, Math.sqrt(variance));

    // Standard 50 ms bin width (Baevsky & Task Force 1996 geometric standard)
    const binSize = 50;
    const startBin = Math.floor((minVal - 50) / binSize) * binSize;
    const endBin = Math.ceil((maxVal + 50) / binSize) * binSize;
    const binCount = Math.max(5, Math.min(24, Math.round((endBin - startBin) / binSize)));

    const counts = new Array<number>(binCount).fill(0);
    for (let i = 0; i < clean.length; i++) {
      const idx = Math.floor((clean[i] - startBin) / binSize);
      if (idx >= 0 && idx < binCount) counts[idx]++;
    }

    const bins = counts.map((count, i) => ({
      center: startBin + (i + 0.5) * binSize,
      count,
      pct: (count / clean.length) * 100
    }));

    // Silverman's rule of thumb bandwidth for true empirical KDE
    const h = Math.max(18, 1.06 * std * Math.pow(clean.length, -0.2));
    const minX = startBin;
    const maxX = startBin + binCount * binSize;
    const steps = 96;
    const kde: { x: number; y: number }[] = [];
    let maxDensity = 1e-6;

    for (let s = 0; s <= steps; s++) {
      const x = minX + (s / steps) * (maxX - minX);
      let sum = 0;
      for (let i = 0; i < clean.length; i++) {
        const u = (x - clean[i]) / h;
        sum += Math.exp(-0.5 * u * u);
      }
      // Scale KDE to percentage-per-bin-width so it overlays cleanly on histogram bars
      const densityPct = (sum / (clean.length * h * Math.sqrt(2 * Math.PI))) * binSize * 100;
      if (densityPct > maxDensity) maxDensity = densityPct;
      kde.push({ x, y: densityPct });
    }

    const maxBinPct = Math.max(...bins.map(b => b.pct), maxDensity, 5);
    return { bins, kde, minX, maxX, mean, maxDensity: maxBinPct, sampleCount: clean.length };
  }, [rrIntervals]);

  const zoneInfo = ZONE_META[baevsky.zone] || ZONE_META.READY;

  const drawRef = useRef({ dist, baevsky, tinn, zoneInfo, isDarkMode });
  drawRef.current = { dist, baevsky, tinn, zoneInfo, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { dist: d, baevsky: b, tinn: tinnVal, zoneInfo: zi, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 34;
    const padR = 14;
    const padT = 18;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    // Subtle Y grid lines
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    if (d.bins.length === 0) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`Collecting RR intervals (${d.sampleCount}/10) for 50 ms geometric histogram...`, width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    const spanX = Math.max(100, d.maxX - d.minX);
    const mapX = (rr: number) => padL + ((rr - d.minX) / spanX) * plotW;
    const mapY = (pct: number) => padT + plotH - (pct / (d.maxDensity * 1.12)) * plotH;

    // 1. Empirical 50 ms Histogram Bars
    const barW = Math.max(4, plotW / d.bins.length - 3);
    d.bins.forEach(bin => {
      const cx = mapX(bin.center);
      const topY = mapY(bin.pct);
      const barH = padT + plotH - topY;
      ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.22)' : 'rgba(2, 132, 199, 0.22)';
      ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(2, 132, 199, 0.45)';
      ctx.lineWidth = 1;
      ctx.fillRect(cx - barW / 2, topY, barW, Math.max(0, barH));
      ctx.strokeRect(cx - barW / 2, topY, barW, Math.max(0, barH));
    });

    // 2. Triangular TINN Approximation Overlay (dashed amber triangle from Mode)
    const modeMs = b.mo > 0 ? b.mo * 1000 : d.mean;
    const modePct = b.amo > 0 ? Math.min(d.maxDensity, b.amo) : d.maxDensity * 0.85;
    if (tinnVal > 30) {
      const halfBase = tinnVal / 2;
      const xLeft = Math.max(padL, mapX(modeMs - halfBase));
      const xPeak = Math.max(padL, Math.min(width - padR, mapX(modeMs)));
      const xRight = Math.min(width - padR, mapX(modeMs + halfBase));
      const yPeak = mapY(modePct);

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(xLeft, padT + plotH);
      ctx.lineTo(xPeak, yPeak);
      ctx.lineTo(xRight, padT + plotH);
      ctx.stroke();
      ctx.restore();
    }

    // 3. True Empirical KDE Density Curve (captures real skewness & kurtosis)
    if (d.kde.length > 1) {
      ctx.beginPath();
      d.kde.forEach((pt, idx) => {
        const x = mapX(pt.x);
        const y = mapY(pt.y);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = zi.color;
      ctx.lineWidth = 2.25;
      ctx.stroke();
    }

    // Mode Vertical Marker
    const modeX = Math.max(padL, Math.min(width - padR, mapX(modeMs)));
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.45)' : 'rgba(15,23,42,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(modeX, padT);
    ctx.lineTo(modeX, padT + plotH);
    ctx.stroke();

    // Axis Labels
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(d.minX)} ms`, padL, height - 7);
    ctx.textAlign = 'center';
    ctx.fillText(`Mo ${Math.round(modeMs)} ms`, modeX, padT - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(d.maxX)} ms`, width - padR, height - 7);

    // Y-axis AMo scale
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(d.maxDensity)}%`, padL - 5, padT + 9);
    ctx.fillText('0%', padL - 5, padT + plotH);
    ctx.textAlign = 'left';
  };

  const skewLabel =
    Math.abs(skewness) < 0.35
      ? 'Symmetric'
      : skewness > 0
        ? 'Right-Tail (Vagal Slowing)'
        : 'Left-Tail (Accel Pull)';

  const kurtLabel =
    kurtosis > 0.75
      ? 'Leptokurtic (Narrow Lock)'
      : kurtosis < -0.5
        ? 'Platykurtic (Broad Reserve)'
        : 'Mesokurtic (Balanced)';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="RR Distribution & Stress Topology"
      subtitle={`Baevsky SI · HTI/TINN · Empirical KDE (${dist.sampleCount} beats)`}
      icon={<BarChart3 className="w-4 h-4 text-amber-400" />}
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
      theme={theme}
    >
      <div className="flex flex-col gap-4">
        {/* Status Header Row */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <span
              className="text-3xl font-mono font-semibold tabular-nums"
              style={{ color: zoneInfo.color }}
            >
              {Math.round(baevsky.si)}
            </span>
            <span className="text-xs font-mono text-slate-400">SI (s⁻²)</span>
            <span className="text-xs font-medium text-slate-300 ml-1">
              {zoneInfo.label}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            AMo {baevsky.amo.toFixed(0)}% · Mo {(baevsky.mo * 1000).toFixed(0)} ms · MxDM {(baevsky.mxdm * 1000).toFixed(0)} ms
          </div>
        </div>

        {/* True Empirical 50ms Histogram + KDE + TINN Triangle */}
        <div
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${dist.sampleCount}-${Math.round(baevsky.si)}-${Math.round(tinn)}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Empirical 50ms RR interval histogram with Gaussian KDE and TINN overlay"
          />
        </div>

        {/* 4 Geometric & Higher-Moment Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Triangular Index (HTI)"
            value={hti.toFixed(1)}
            sublabel={hti >= 15 ? 'High Reserve' : 'Narrow Peak'}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="TINN Base Width"
            value={Math.round(tinn)}
            unit="ms"
            sublabel="Triangular interpolation"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Skewness (γ₁)"
            value={`${skewness >= 0 ? '+' : ''}${skewness.toFixed(2)}`}
            sublabel={skewLabel}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Excess Kurtosis (γ₂)"
            value={`${kurtosis >= 0 ? '+' : ''}${kurtosis.toFixed(2)}`}
            sublabel={kurtLabel}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Task Force Geometric HRV & Baevsky Index"
          classicalBody="Constructs a standard 50 ms RR histogram overlaid with a true Silverman-bandwidth empirical density curve (reflecting actual skewness and kurtosis) and the TINN triangular fit. Sympathetic stress narrows MxDM and spikes AMo, driving Baevsky SI upward; parasympathetic vitality widens the base and lifts HTI."
          classicalFormula="SI = AMo / (2 · Mo · MxDM)   |   HTI = N_total / N_modal_bin"
          frontierTitle="Phase-Distribution Plasticity"
          frontierBody="A broad, mildly right-skewed distribution indicates an open adaptive manifold capable of rapid vagal deceleration without becoming trapped in rigid, leptokurtic sympathetic attractors."
          frontierCitation="Baevsky (2009) & Task Force ESC/NASPE (1996) Geometric Standards"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
