import React, { useRef } from 'react';
import { ScanEye } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface FragmentationLensModuleProps {
  id: string;
  index: number;
  pas: number; // Percentage of Alternation Segments (0-100%)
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

export const FragmentationLensModule: React.FC<FragmentationLensModuleProps> = ({
  id,
  index,
  pas,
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
  const safePas = Math.max(0, Math.min(100, pas || 0));
  const continuity = Math.max(0, 100 - safePas);
  const status =
    safePas < 25
      ? { label: 'Smooth Fluid Modulation', color: '#2dd4bf' }
      : safePas < 50
        ? { label: 'Mild Alternation', color: '#fbbf24' }
        : { label: 'High Beat Fragmentation', color: '#f43f5e' };

  const drawRef = useRef({ safePas, status, isDarkMode });
  drawRef.current = { safePas, status, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { safePas: p, status: st, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const baseR = Math.min(width, height) * 0.34;
    const frac = p / 100;

    // Subtle concentric optical calibration rings
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    [0.55, 1.0, 1.25].forEach(scale => {
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * scale, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Deterministic segmented optical ring — unbroken when PAS is low, fractured into alternating shards as PAS rises
    const segments = 36;
    const gapFraction = frac * 0.42;
    const radialJitter = frac * 14;
    const spin = elapsed * (0.2 + frac * 0.5);

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2 + spin;
      const step = (Math.PI * 2) / segments;
      const a1 = a0 + step * (1 - gapFraction);

      // Deterministic alternating radial offset (+ / - like Costa alternation segments)
      const dir = i % 2 === 0 ? 1 : -1;
      const r = baseR + dir * radialJitter * (0.65 + 0.35 * Math.sin(i * 1.7 + elapsed * 1.5));

      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.strokeStyle = i % 2 === 0 ? st.color : dark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(71, 85, 105, 0.65)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Center continuity readout
    ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${(100 - p).toFixed(0)}%`, cx, cy + 4);
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText('CONTINUITY', cx, cy + 18);
    ctx.textAlign = 'left';
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Heart Rate Fragmentation Lens"
      subtitle={`Costa PAS Alternation · ${status.label}`}
      icon={<ScanEye className="w-4 h-4 text-teal-400" />}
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
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Heart rate fragmentation optical continuity ring"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="PAS Fragmentation"
            value={safePas.toFixed(1)}
            unit="%"
            sublabel="≥4 alternating inflections"
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Fluent Continuity"
            value={continuity.toFixed(1)}
            unit="%"
            sublabel="Smooth respiratory arcs"
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Rhythm Quality"
            value={safePas < 25 ? 'FLUID' : safePas < 50 ? 'MIXED' : 'CHOPPY'}
            sublabel="Vagal vs noise screen"
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Costa Heart Rate Fragmentation (HRF)"
          classicalBody="Distinguishes true high-frequency vagal HRV (smooth multi-beat respiratory waves) from non-vagal 'erratic' beat-to-beat alternation (+/−/+/−). High RMSSD paired with high PAS signals fragmented sinoatrial jitter or ectopic/sensor artifacts rather than healthy vagal tone."
          classicalFormula="PAS = % of ΔRR intervals inside alternation segments of length ≥ 4"
          frontierTitle="Coherent Wavefront Continuity"
          frontierBody="Fluent beat-to-beat continuity preserves clean phase propagation along the cardiac cycle, preventing destructive high-frequency jitter from fracturing lower-frequency cardiorespiratory coherence."
          frontierCitation="Costa, Davis & Goldberger (2017) Frontiers in Physiology — Heart Rate Fragmentation"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
