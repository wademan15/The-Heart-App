import React, { useMemo, useRef, useState } from 'react';
import { Crosshair, Pause, Play, Bookmark, X } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface PoincareModuleProps {
  id: string;
  index: number;
  rrIntervals: number[];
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

interface BaselineEllipse {
  meanRr: number;
  sd1: number;
  sd2: number;
}

export const PoincareModule: React.FC<PoincareModuleProps> = ({
  id,
  index,
  rrIntervals,
  sd1,
  sd2,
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
  const [trailWindow, setTrailWindow] = useState<TrailWindow>(120);
  const [baseline, setBaseline] = useState<BaselineEllipse | null>(null);
  const [frozen, setFrozen] = useState<{ rr: number[]; sd1: number; sd2: number } | null>(null);

  const activeRr = frozen ? frozen.rr : rrIntervals;
  const activeSd1 = frozen ? frozen.sd1 : sd1;
  const activeSd2 = frozen ? frozen.sd2 : sd2;

  const geometry = useMemo(() => {
    const clean = activeRr.filter(r => r > 320 && r < 1850).slice(-trailWindow);
    const pairs: { x: number; y: number }[] = [];
    for (let i = 0; i < clean.length - 1; i++) {
      pairs.push({ x: clean[i], y: clean[i + 1] });
    }
    const meanRr = clean.length > 0 ? clean.reduce((a, b) => a + b, 0) / clean.length : 850;
    const ratio = activeSd2 > 0.1 ? activeSd1 / activeSd2 : 0;
    // Toichi Cardiac Vagal Index (log10(16 * SD1 * SD2)) & Sympathetic Index (SD2 / SD1)
    const cvi = activeSd1 > 0.5 && activeSd2 > 0.5 ? Math.log10(16 * activeSd1 * activeSd2) : 0;
    const csi = activeSd1 > 0.5 ? activeSd2 / activeSd1 : 0;
    return { pairs, meanRr, ratio, cvi, csi };
  }, [activeRr, trailWindow, activeSd1, activeSd2]);

  const drawRef = useRef({ geometry, sd1: activeSd1, sd2: activeSd2, baseline, isDarkMode });
  drawRef.current = { geometry, sd1: activeSd1, sd2: activeSd2, baseline, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { geometry: g, sd1: s1, sd2: s2, baseline: base, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const pad = 34;
    const size = Math.min(width - pad * 1.6, height - pad * 1.4);
    const originX = (width - size) / 2 + 8;
    const originY = (height - size) / 2 - 4;

    // Auto-centered dynamic square bounds around mean RR
    const maxAxis = Math.max(s1, s2, base ? Math.max(base.sd1, base.sd2) : 0);
    const halfSpan = Math.max(160, Math.min(420, maxAxis * 3.4));
    const minRr = Math.max(300, Math.round((g.meanRr - halfSpan) / 50) * 50);
    const maxRr = Math.min(1900, Math.round((g.meanRr + halfSpan) / 50) * 50);
    const span = Math.max(200, maxRr - minRr);

    const mapX = (rr: number) => originX + ((rr - minRr) / span) * size;
    const mapY = (rr: number) => originY + size - ((rr - minRr) / span) * size;

    // Square plot frame & 4x4 subtle grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(originX, originY, size, size);
    for (let i = 1; i < 4; i++) {
      const gx = originX + (size * i) / 4;
      const gy = originY + (size * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, originY);
      ctx.lineTo(gx, originY + size);
      ctx.moveTo(originX, gy);
      ctx.lineTo(originX + size, gy);
      ctx.stroke();
    }

    // Identity diagonal line (RR_n = RR_{n+1})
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
      ctx.fillText('Awaiting beat pairs for Poincaré return map...', width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    // Optional Baseline Ghost Ellipse (amber dashed reference)
    if (base) {
      const bcx = mapX(base.meanRr);
      const bcy = mapY(base.meanRr);
      const brx = Math.max(4, ((base.sd2 * 1.5) / span) * size);
      const bry = Math.max(4, ((base.sd1 * 1.5) / span) * size);

      ctx.save();
      ctx.beginPath();
      ctx.rect(originX, originY, size, size);
      ctx.clip();
      ctx.translate(bcx, bcy);
      ctx.rotate(-Math.PI / 4);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, brx, bry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Fitted 1.5σ SD1/SD2 Ellipse rotated 45° along the identity line
    const cx = mapX(g.meanRr);
    const cy = mapY(g.meanRr);
    const rx = Math.max(4, ((s2 * 1.5) / span) * size);
    const ry = Math.max(4, ((s1 * 1.5) / span) * size);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 4);

    // Ellipse fill & stroke
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = dark ? 'rgba(34, 211, 238, 0.10)' : 'rgba(2, 132, 199, 0.08)';
    ctx.fill();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // SD2 axis (longitudinal, amber)
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.lineTo(rx, 0);
    ctx.stroke();

    // SD1 axis (transverse, teal)
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.lineTo(0, ry);
    ctx.stroke();

    ctx.restore();

    // Recency-shaded beat cloud
    const total = g.pairs.length;
    for (let i = 0; i < total; i++) {
      const p = g.pairs[i];
      const px = mapX(p.x);
      const py = mapY(p.y);
      if (px < originX || px > originX + size || py < originY || py > originY + size) continue;

      const age = i / Math.max(1, total - 1);
      const isLast = i === total - 1;
      ctx.beginPath();
      ctx.arc(px, py, isLast ? 4.2 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = isLast
        ? '#fbbf24'
        : `rgba(34, 211, 238, ${(0.22 + age * 0.72).toFixed(2)})`;
      ctx.fill();
    }

    // Axis ticks & labels
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${minRr}`, originX, originY + size + 14);
    ctx.textAlign = 'center';
    ctx.fillText('RRₙ (ms)', originX + size / 2, originY + size + 14);
    ctx.textAlign = 'right';
    ctx.fillText(`${maxRr}`, originX + size, originY + size + 14);

    ctx.fillText(`${maxRr}`, originX - 5, originY + 8);
    ctx.fillText(`${minRr}`, originX - 5, originY + size);
    ctx.textAlign = 'left';
  };

  const toggleBaseline = () => {
    if (baseline) {
      setBaseline(null);
    } else if (geometry.pairs.length >= 3) {
      setBaseline({ meanRr: geometry.meanRr, sd1: activeSd1, sd2: activeSd2 });
    }
  };

  const toggleFreeze = () => {
    setFrozen(prev => (prev ? null : { rr: rrIntervals.slice(-140), sd1, sd2 }));
  };

  const deltaSd1 = baseline ? activeSd1 - baseline.sd1 : null;
  const coachingCue =
    deltaSd1 !== null
      ? `SD1 shifted ${deltaSd1 >= 0 ? '+' : ''}${deltaSd1.toFixed(1)} ms against your amber baseline ellipse (${baseline!.sd1.toFixed(1)} ms) — ${deltaSd1 >= 3 ? 'wider transverse dispersion reflects heightened vagal braking.' : deltaSd1 <= -3 ? 'narrower transverse spread reflects tighter sympathetic tone.' : 'holding steady around your baseline dispersion.'}`
      : activeSd1 >= 40
        ? `Broad transverse SD1 (${activeSd1.toFixed(1)} ms) and ${geometry.pairs.length}-beat comet spread confirm elastic beat-to-beat parasympathetic modulation.`
        : activeSd1 >= 20
          ? `Moderate transverse dispersion (SD1 ${activeSd1.toFixed(1)} ms) — longer unhurried exhales widen the teal SD1 axis perpendicular to the diagonal.`
          : `Compact beat cloud (SD1 ${activeSd1.toFixed(1)} ms) — capture a Baseline Ellipse, then lengthen your exhale to watch the teal axis expand.`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Poincaré Return Map"
      subtitle={`RRₙ vs RRₙ₊₁ Ellipse · ${geometry.pairs.length} pairs${frozen ? ' · Frozen' : ''}`}
      icon={<Crosshair className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label="SD1"
          value={activeSd1.toFixed(1)}
          unit="ms"
          accentColor="#2dd4bf"
        />
      }
      coachingCue={coachingCue}
      coachingPrefix="Poincaré"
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
      theme={theme}
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <ActionSegmentedControl<TrailWindow>
              ariaLabel="Poincaré beat trail length"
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
                active={!!baseline}
                onClick={toggleBaseline}
                icon={baseline ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={baseline ? 'Clear Baseline' : 'Baseline Ellipse'}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!baseline && geometry.pairs.length < 3}
                title="Capture or clear an amber dashed baseline SD1/SD2 reference ellipse"
              />
              <ActionToggleButton
                active={!!frozen}
                onClick={toggleFreeze}
                icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozen ? 'Resume' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-64 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${geometry.pairs.length}-${trailWindow}-${activeSd1.toFixed(1)}-${activeSd2.toFixed(1)}-${baseline ? `${baseline.sd1.toFixed(1)}-${baseline.sd2.toFixed(1)}` : 'none'}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Poincaré RR_n versus RR_n+1 return map with SD1 and SD2 ellipse"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="SD1 (Short-Term)"
            value={activeSd1.toFixed(1)}
            unit="ms"
            sublabel={deltaSd1 !== null ? `Δ ${deltaSd1 >= 0 ? '+' : ''}${deltaSd1.toFixed(1)} ms vs ref` : 'Transverse · Vagal'}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="SD2 (Long-Term)"
            value={activeSd2.toFixed(1)}
            unit="ms"
            sublabel="Longitudinal · Overall"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="SD1 / SD2 Ratio"
            value={geometry.ratio.toFixed(2)}
            sublabel="Autonomic balance"
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Toichi CVI / CSI"
            value={geometry.cvi > 0 ? geometry.cvi.toFixed(2) : '--'}
            sublabel={`CSI ${geometry.csi.toFixed(2)}`}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Brennan Poincaré Ellipse & Toichi Indices"
          classicalBody="Plots each inter-beat interval against its successor. Transverse dispersion (SD1) quantifies rapid beat-to-beat parasympathetic modulation, while longitudinal dispersion (SD2) captures slower baroreflex and sympathetic variability. Healthy physiology forms a comet-shaped cloud widening at longer RR intervals."
          classicalFormula="SD1 = √(Var(RRₙ₊₁ − RRₙ) / 2)   |   CVI = log₁₀(16 · SD1 · SD2)"
          frontierTitle="2D Phase-Space Elasticity"
          frontierBody="The aspect ratio between rapid vagal dispersion (SD1) and slow orbital excursion (SD2) visualizes how freely the cardiac oscillator breathes around its equilibrium diagonal."
          frontierCitation="Brennan et al. (2001) IEEE TBME & Toichi et al. (1997) JANS"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};

