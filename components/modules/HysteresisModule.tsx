import React, { useRef, useState } from 'react';
import { RefreshCcw, Bookmark, Navigation, Pause, Play, X } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface HysteresisPoint {
  hr: number;
  hrv: number;
}

interface HysteresisModuleProps {
  id: string;
  index: number;
  history: HysteresisPoint[];
  area: number;
  elasticity: number;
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

export const HysteresisModule: React.FC<HysteresisModuleProps> = ({
  id,
  index,
  history,
  area,
  elasticity,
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
  const [ghostLoop, setGhostLoop] = useState<HysteresisPoint[] | null>(null);
  const [showArrows, setShowArrows] = useState<boolean>(true);
  const [frozen, setFrozen] = useState<{
    history: HysteresisPoint[];
    area: number;
    elasticity: number;
  } | null>(null);

  const activeHistory = frozen ? frozen.history : history;
  const activeArea = frozen ? frozen.area : area;
  const activeElasticity = frozen ? frozen.elasticity : elasticity;

  const drawRef = useRef({ history: activeHistory, ghostLoop, showArrows, isDarkMode });
  drawRef.current = { history: activeHistory, ghostLoop, showArrows, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { history: pts, ghostLoop: ghost, showArrows: arrows, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 38;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    // Subtle 4x3 grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    for (let i = 1; i < 4; i++) {
      const gx = padL + (plotW * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
    }
    for (let j = 1; j < 3; j++) {
      const gy = padT + (plotH * j) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    const valid = pts.filter(p => Number.isFinite(p.hr) && Number.isFinite(p.hrv) && p.hr > 25);
    const validGhost = (ghost || []).filter(p => Number.isFinite(p.hr) && Number.isFinite(p.hrv) && p.hr > 25);

    if (valid.length < 3) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Accumulating HR × RMSSD loop coordinates...', width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    // Adaptive bounds combining live loop and optional ghost loop
    const combined = validGhost.length >= 3 ? [...valid, ...validGhost] : valid;
    const hrs = combined.map(p => p.hr);
    const hrvs = combined.map(p => p.hrv);
    const minHr = Math.max(35, Math.floor((Math.min(...hrs) - 6) / 5) * 5);
    const maxHr = Math.min(200, Math.ceil((Math.max(...hrs) + 6) / 5) * 5);
    const minHrv = Math.max(0, Math.floor((Math.min(...hrvs) - 8) / 10) * 10);
    const maxHrv = Math.min(260, Math.ceil((Math.max(...hrvs) + 8) / 10) * 10);

    const spanHr = Math.max(15, maxHr - minHr);
    const spanHrv = Math.max(20, maxHrv - minHrv);

    const mapX = (hr: number) => padL + ((hr - minHr) / spanHr) * plotW;
    const mapY = (hrv: number) => padT + plotH - ((hrv - minHrv) / spanHrv) * plotH;

    // Optional Ghost Baseline Loop Overlay (amber dashed)
    if (validGhost.length >= 3) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      validGhost.forEach((p, idx) => {
        const x = mapX(p.hr);
        const y = mapY(p.hrv);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Translucent enclosed loop fill
    ctx.beginPath();
    valid.forEach((p, idx) => {
      const x = mapX(p.hr);
      const y = mapY(p.hrv);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(2, 132, 199, 0.08)';
    ctx.fill();

    // Color-coded segments: Amber when HR rising (Load), Teal when HR falling (Recovery)
    for (let i = 1; i < valid.length; i++) {
      const a = valid[i - 1];
      const b = valid[i];
      const x1 = mapX(a.hr);
      const y1 = mapY(a.hrv);
      const x2 = mapX(b.hr);
      const y2 = mapY(b.hrv);
      const isLoading = b.hr >= a.hr;
      const alpha = 0.25 + (i / valid.length) * 0.75;

      ctx.strokeStyle = isLoading
        ? `rgba(251, 191, 36, ${alpha.toFixed(2)})`
        : `rgba(45, 212, 191, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Draw directional arrowheads every ~12 steps so loop orientation (CW vs CCW) is legible
      if (arrows && (i % 12 === 0 || i === valid.length - 1)) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len > 4) {
          const angle = Math.atan2(dy, dx);
          const head = 6;
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
        }
      }
    }

    // Start marker (slate ring) & Live leading marker (white-rimmed emerald dot)
    const first = valid[0];
    ctx.beginPath();
    ctx.arc(mapX(first.hr), mapY(first.hrv), 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = dark ? '#94a3b8' : '#475569';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const last = valid[valid.length - 1];
    ctx.beginPath();
    ctx.arc(mapX(last.hr), mapY(last.hrv), 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#2dd4bf';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Axis ticks & legend
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${minHr} bpm`, padL, height - 7);
    ctx.textAlign = 'right';
    ctx.fillText(`${maxHr} bpm`, width - padR, height - 7);
    ctx.fillText(`${maxHrv}`, padL - 5, padT + 9);
    ctx.fillText(`${minHrv}`, padL - 5, padT + plotH);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('→ Load (HR↑)', padL + 4, padT - 5);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillText('← Recovery (HR↓)', padL + 92, padT - 5);
  };

  const elasticityState =
    activeElasticity >= 0.8
      ? { label: 'Elastic Rebound', color: '#2dd4bf' }
      : activeElasticity >= 0.45
        ? { label: 'Moderate Lag', color: '#fbbf24' }
        : { label: 'Recovery Debt', color: '#f43f5e' };

  const toggleGhostLoop = () => {
    setGhostLoop(prev => (prev ? null : activeHistory.slice()));
  };

  const toggleFreeze = () => {
    setFrozen(prev =>
      prev ? null : { history: history.slice(), area, elasticity }
    );
  };

  const coachingCue =
    activeElasticity >= 0.8
      ? `Tight, reversible hysteresis loop (elasticity ${activeElasticity.toFixed(2)}) — vagal RMSSD rebounds swiftly as heart rate drops.`
      : activeElasticity >= 0.45
        ? `Moderate autonomic lag (area ${Math.round(activeArea)} u²) — capture a Ghost Loop and lengthen recovery exhales to tighten the return arc.`
        : `Wide recovery debt loop (elasticity ${activeElasticity.toFixed(2)}) — heart rate is falling faster than vagal reactivation; pause for slow nasal exhales.`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Autonomic Hysteresis Loop"
      subtitle={`Load vs. Recovery Trajectory · ${elasticityState.label}${frozen ? ' · Frozen' : ''}`}
      icon={<RefreshCcw className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label="ELAST"
          value={activeElasticity.toFixed(2)}
          accentColor={elasticityState.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix="Hysteresis"
      coachingAccentColor={elasticityState.color}
      haloAccentHex={elasticityState.color}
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
            <ActionToggleButton
              active={!!ghostLoop}
              onClick={toggleGhostLoop}
              icon={ghostLoop ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
              label={ghostLoop ? 'Clear Ghost Loop' : 'Ghost Loop'}
              accent="amber"
              isDarkMode={isDarkMode}
              disabled={!ghostLoop && activeHistory.length < 3}
              title="Overlay an amber dashed reference hysteresis loop"
            />
          }
          right={
            <>
              <ActionToggleButton
                active={showArrows}
                onClick={() => setShowArrows(v => !v)}
                icon={<Navigation className="w-3.5 h-3.5" />}
                label="Vectors"
                accent="emerald"
                isDarkMode={isDarkMode}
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
          className={`w-full h-52 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${activeHistory.length}-${ghostLoop ? ghostLoop.length : 0}-${showArrows}-${activeArea.toFixed(1)}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Autonomic HR vs RMSSD hysteresis loop with directional arrowheads"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Loop Area (Debt)"
            value={Math.round(activeArea)}
            unit="u²"
            sublabel="Shoelace hysteresis"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Recovery Elasticity"
            value={activeElasticity.toFixed(2)}
            sublabel={elasticityState.label}
            accentColor={elasticityState.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Loop Samples"
            value={activeHistory.length}
            unit="pts"
            sublabel="Adaptive HR × HRV axes"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Physiological Hysteresis & Vagal Lag"
          classicalBody="Tracks heart rate against RMSSD over time. During exertion or stress (amber), HR climbs while RMSSD drops; during recovery (teal), vagal reactivation lags behind HR decline, opening a hysteresis loop whose area quantifies transient autonomic recovery debt."
          classicalFormula="Area = ½ | Σ (HRᵢ · HRVᵢ₊₁ − HRᵢ₊₁ · HRVᵢ) |  (Shoelace Formula)"
          frontierTitle="Thermodynamic Work Loop"
          frontierBody="Analogous to a mechanical stress-strain hysteresis curve, a tight reversible loop reflects elastic physiological efficiency with minimal dissipative energy loss between activation and rest."
          frontierCitation="Autonomic Stress-Recovery Hysteresis Mechanics"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};

