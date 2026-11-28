import React, { useRef } from 'react';
import { Layers } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface ChronoStrataModuleProps {
  id: string;
  index: number;
  d3: number; // 16-32 Hz (EMG / High-Freq)
  d4: number; // 8-16 Hz (QRS Core)
  a4: number; // 0-8 Hz (Slow Wave / Baseline)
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

const safe = (n: number, fb = 0) => (Number.isFinite(n) && !Number.isNaN(n) ? Math.max(0, n) : fb);

export const ChronoStrataModule: React.FC<ChronoStrataModuleProps> = ({
  id,
  index,
  d3,
  d4,
  a4,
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
  const eD3 = safe(d3);
  const eD4 = safe(d4);
  const eA4 = safe(a4);
  const total = Math.max(1e-6, eD3 + eD4 + eA4);
  const pctD3 = (eD3 / total) * 100;
  const pctD4 = (eD4 / total) * 100;
  const pctA4 = (eA4 / total) * 100;

  const drawRef = useRef({ eD3, eD4, eA4, isDarkMode });
  drawRef.current = { eD3, eD4, eA4, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { eD3: d3v, eD4: d4v, eA4: a4v, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const drawStratum = (
      energy: number,
      fillColor: string,
      strokeColor: string,
      yBase: number,
      freq: number,
      speed: number,
      label: string
    ) => {
      const amp = Math.min(height * 0.16, Math.log1p(energy) * 6.5 + 2.5);
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 4) {
        const y =
          yBase +
          Math.sin(x * freq + elapsed * speed) * amp +
          Math.sin(x * freq * 1.9 - elapsed * speed * 0.6) * (amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = fillColor;
      ctx.fill();

      ctx.beginPath();
      for (let x = 0; x <= width; x += 4) {
        const y =
          yBase +
          Math.sin(x * freq + elapsed * speed) * amp +
          Math.sin(x * freq * 1.9 - elapsed * speed * 0.6) * (amp * 0.35);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = strokeColor;
      ctx.font = '10px monospace';
      ctx.fillText(label, 10, Math.max(14, yBase - amp - 5));
    };

    // Ordered back-to-front: Top D3 (EMG/Noise), Middle D4 (QRS Core), Deep A4 (Baseline Flow)
    drawStratum(
      d3v,
      dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.2)',
      '#94a3b8',
      height * 0.28,
      0.045,
      3.8,
      'D3 · 16–32 Hz (Surface / EMG)'
    );
    drawStratum(
      d4v,
      dark ? 'rgba(251, 146, 60, 0.25)' : 'rgba(234, 88, 12, 0.22)',
      '#fb923c',
      height * 0.56,
      0.026,
      2.2,
      'D4 · 8–16 Hz (QRS Depolarization)'
    );
    drawStratum(
      a4v,
      dark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(2, 132, 199, 0.22)',
      '#38bdf8',
      height * 0.80,
      0.014,
      1.1,
      'A4 · 0–8 Hz (Low-Freq Envelope)'
    );
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Chrono-Strata (DWT Wavelet Bands)"
      subtitle="Multi-Resolution ECG Time-Scale Decomposition"
      icon={<Layers className="w-4 h-4 text-sky-400" />}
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
            ariaLabel="3-band discrete wavelet transform energy strata"
          />
        </div>

        {/* Relative Band Share Bar */}
        <div className="w-full h-2 rounded-full overflow-hidden flex bg-slate-800">
          <div style={{ width: `${pctD3}%` }} className="bg-slate-400 transition-all duration-300" />
          <div style={{ width: `${pctD4}%` }} className="bg-orange-400 transition-all duration-300" />
          <div style={{ width: `${pctA4}%` }} className="bg-sky-400 transition-all duration-300" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="D3 (16–32 Hz)"
            value={eD3.toFixed(1)}
            sublabel={`${pctD3.toFixed(0)}% · Muscle/EMG`}
            accentColor="#94a3b8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="D4 (8–16 Hz)"
            value={eD4.toFixed(1)}
            sublabel={`${pctD4.toFixed(0)}% · QRS Core`}
            accentColor="#fb923c"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="A4 (0–8 Hz)"
            value={eA4.toFixed(1)}
            sublabel={`${pctA4.toFixed(0)}% · Deep Baseline`}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Discrete Wavelet Transform (DWT) Multi-Scale Filter Bank"
          classicalBody="Separates raw ECG biopotential into nested octave bands without losing time localization: D4 (8–16 Hz) isolates the primary QRS energy, A4 (0–8 Hz) captures T/P morphology and respiratory baseline sway, and D3 (16–32 Hz) exposes skeletal EMG or motion noise."
          classicalFormula="E_j = Σ | c_j[k] |²   (Haar / Daubechies Sub-Band Energy)"
          frontierTitle="Nested Temporal Harmonics"
          frontierBody="Illustrates how fast ventricular transients ride smoothly atop slower respiratory and autonomic waves when muscular surface interference (D3) remains quiet."
          frontierCitation="Mallat (1989) Multiresolution Signal Decomposition — Wavelet Filter Banks"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
