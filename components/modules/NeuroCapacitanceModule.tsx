import React, { useRef, useState } from 'react';
import { Brain, Bookmark, X } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionRangeControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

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
  const [reserveGate, setReserveGate] = useState<number>(70);
  const [baselineAnchor, setBaselineAnchor] = useState<number | null>(null);

  const cap = Math.max(0, Math.min(100, safe(capacitance)));
  const color = cap >= reserveGate ? '#2dd4bf' : cap >= reserveGate * 0.58 ? '#fbbf24' : '#f43f5e';
  const loadLabel =
    cap >= reserveGate
      ? 'High Prefrontal Reserve'
      : cap >= reserveGate * 0.58
        ? 'Active Executive Load'
        : 'Depleted Reserve';

  const drawRef = useRef({ cap, color, reserveGate, baselineAnchor, state, isDarkMode });
  drawRef.current = { cap, color, reserveGate, baselineAnchor, state, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const {
      cap: pct,
      color: col,
      reserveGate: gate,
      baselineAnchor: anchor,
      isDarkMode: dark
    } = drawRef.current;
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

    // Target Reserve Gate notch on the arc
    const gateAngle = Math.PI + Math.PI * (gate / 100);
    ctx.strokeStyle = dark ? 'rgba(248, 250, 252, 0.8)' : 'rgba(15, 23, 42, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(gateAngle) * (radius - 8), cy + Math.sin(gateAngle) * (radius - 8));
    ctx.lineTo(cx + Math.cos(gateAngle) * (radius + 8), cy + Math.sin(gateAngle) * (radius + 8));
    ctx.stroke();

    // Optional Baseline Anchor notch (amber)
    if (anchor !== null) {
      const anchorAngle = Math.PI + Math.PI * (anchor / 100);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(anchorAngle) * (radius - 10), cy + Math.sin(anchorAngle) * (radius - 10));
      ctx.lineTo(cx + Math.cos(anchorAngle) * (radius + 10), cy + Math.sin(anchorAngle) * (radius + 10));
      ctx.stroke();
    }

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
    ctx.fillText(`Gate ${gate}%`, cx, cy - radius - 16);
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

  const deltaCap = baselineAnchor !== null ? Math.round(cap - baselineAnchor) : null;
  const coachingCue =
    deltaCap !== null
      ? `Prefrontal reserve shifted ${deltaCap >= 0 ? '+' : ''}${deltaCap}% from your ${Math.round(baselineAnchor!)}% session anchor — ${deltaCap >= 5 ? 'active vagal recharge is expanding cognitive headroom.' : deltaCap <= -5 ? 'mental demand is drawing down vagal capacitance.' : 'holding steady around your session anchor.'}`
      : cap >= reserveGate
        ? `Capacitance (${Math.round(cap)}%) exceeds your ${reserveGate}% reserve gate — strong prefrontal-vagal bandwidth for calm executive focus.`
        : `Capacitance (${Math.round(cap)}%) is below your ${reserveGate}% gate — a 2-minute slow exhale pause restores neurovisceral headroom.`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Neuro-Capacitance"
      subtitle={`Prefrontal-Vagal Cognitive Reserve · ${loadLabel}`}
      icon={<Brain className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label="RESERVE"
          value={Math.round(cap)}
          unit="%"
          accentColor={color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix="Neurovisceral"
      coachingAccentColor={color}
      haloAccentHex={color}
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
            <ActionRangeControl
              label="Gate"
              value={reserveGate}
              min={40}
              max={80}
              step={5}
              valueLabel={`${reserveGate}%`}
              onChange={setReserveGate}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <ActionToggleButton
              active={baselineAnchor !== null}
              onClick={() => setBaselineAnchor(prev => (prev !== null ? null : cap))}
              icon={baselineAnchor !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
              label={baselineAnchor !== null ? `Clear ${Math.round(baselineAnchor)}%` : 'Baseline Anchor'}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          }
        />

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
            sublabel={deltaCap !== null ? `Δ ${deltaCap >= 0 ? '+' : ''}${deltaCap}% vs anchor` : loadLabel}
            accentColor={color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Cognitive State"
            value={state}
            sublabel={`Gate ${reserveGate}% · Thayer Index`}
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

