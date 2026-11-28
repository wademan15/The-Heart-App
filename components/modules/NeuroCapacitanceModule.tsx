import React, { useRef } from 'react';
import { Brain } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface NeuroCapacitanceModuleProps {
  id: string;
  index: number;
  capacitance: number;
  state: string;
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

const safe = (n: number, fb = 0) => (Number.isFinite(n) && !Number.isNaN(n) ? n : fb);

export const NeuroCapacitanceModule: React.FC<NeuroCapacitanceModuleProps> = ({
  id,
  index,
  capacitance,
  state,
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
  const cap = Math.max(0, Math.min(100, safe(capacitance)));
  const color = cap >= 70 ? '#2dd4bf' : cap >= 40 ? '#fbbf24' : '#f43f5e';
  const loadLabel =
    cap >= 70 ? 'High Prefrontal Reserve' : cap >= 40 ? 'Active Executive Load' : 'Depleted Reserve';

  const drawRef = useRef({ cap, color, state, isDarkMode });
  drawRef.current = { cap, color, state, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { cap: pct, color: col, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height * 0.72;
    const radius = Math.min(width * 0.36, height * 0.56);
    const frac = pct / 100;

    // Background 180° capacitance arc track
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, Math.PI * 2);
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Active charged arc
    const endAngle = Math.PI + Math.PI * frac;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, endAngle);
    ctx.strokeStyle = col;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Subtle concentric resonant field shell above arc
    const breathR = radius + 12 + Math.sin(elapsed * 2.2) * (2.5 * frac + 0.5);
    ctx.beginPath();
    ctx.arc(cx, cy, breathR, Math.PI + 0.1, Math.PI * 2 - 0.1);
    ctx.strokeStyle = `${col}44`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Tick marks (0%, 50%, 100%)
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0%', cx - radius, cy + 16);
    ctx.fillText('50%', cx, cy - radius - 16);
    ctx.fillText('100%', cx + radius, cy + 16);

    // Center tabular readout
    ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
    ctx.font = 'bold 28px monospace';
    ctx.fillText(`${Math.round(pct)}%`, cx, cy - 12);
    ctx.fillStyle = col;
    ctx.font = '10px monospace';
    ctx.fillText('COGNITIVE CAPACITANCE', cx, cy + 6);
    ctx.textAlign = 'left';
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Neuro-Capacitance"
      subtitle={`Prefrontal-Vagal Cognitive Reserve · ${loadLabel}`}
      icon={<Brain className="w-4 h-4 text-cyan-400" />}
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
        <div
          className={`w-full h-44 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Neuro-capacitance cognitive reserve semicircular gauge"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <MetricReadout
            label="Autonomic Capacitance"
            value={Math.round(cap)}
            unit="%"
            sublabel={loadLabel}
            accentColor={color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Cognitive State"
            value={state}
            sublabel="Thayer Neurovisceral Index"
            accentColor={color}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Thayer Neurovisceral Integration Model"
          classicalBody="Prefrontal executive networks directly regulate sinoatrial firing via the vagus nerve. Sustained mental overload suppresses rapid vagal withdrawal flexibility; high capacitance reflects preserved prefrontal-autonomic headroom for complex decision-making."
          classicalFormula="Capacitance = f(ln(RMSSD), HF_nu, Respiratory Phase Lock)"
          frontierTitle="Bioelectric Membrane Headroom"
          frontierBody="Functions as a physiological capacitor: an electrically calm, coherent autonomic baseline absorbs sudden attentional spikes without collapsing into sympathetic noise."
          frontierCitation="Thayer et al. (2009) Annals of Behavioral Medicine — Neurovisceral Integration"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
