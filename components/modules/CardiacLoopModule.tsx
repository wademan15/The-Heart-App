import React, { useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface CardiacLoopModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>;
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

type DelayOption = 2 | 4 | 6; // samples (~15ms, ~30ms, ~45ms at 130Hz)

export const CardiacLoopModule: React.FC<CardiacLoopModuleProps> = ({
  id,
  index,
  ecgBuffer,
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
  const [delaySamples, setDelaySamples] = useState<DelayOption>(4);
  const [vectorMag, setVectorMag] = useState(0);
  const [peakMag, setPeakMag] = useState(0);

  const liveRef = useRef({ delaySamples, isDarkMode });
  liveRef.current = { delaySamples, isDarkMode };
  const statsRef = useRef({ smoothMag: 0, peak: 0, lastSync: 0 });

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { delaySamples: tau, isDarkMode: dark } = liveRef.current;
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.42;

    // Subtle polar reference grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    [0.5, 1.0].forEach(r => {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * r, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();

    const buf = ecgBuffer.current;
    if (!buf || buf.length < tau + 12) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting ECG stream for V(t) × V(t − τ) loop...', cx, cy - 8);
      ctx.textAlign = 'left';
      return;
    }

    const slice = buf.slice(-240);
    // Auto-scale cleanly without clipping high-amplitude QRS spikes
    let maxAbs = 0.5;
    for (let i = 0; i < slice.length; i++) {
      const a = Math.abs(slice[i].v);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = (radius * 0.92) / maxAbs;

    // Draw recency-faded vector trajectory
    const total = slice.length - tau;
    for (let i = tau + 1; i < slice.length; i++) {
      const v0 = slice[i - 1].v;
      const d0 = slice[i - 1 - tau].v;
      const v1 = slice[i].v;
      const d1 = slice[i - tau].v;

      const x0 = cx + v0 * scale;
      const y0 = cy - d0 * scale;
      const x1 = cx + v1 * scale;
      const y1 = cy - d1 * scale;

      const age = (i - tau) / Math.max(1, total);
      ctx.strokeStyle = `rgba(45, 212, 191, ${(0.12 + age * 0.85).toFixed(2)})`;
      ctx.lineWidth = 1.2 + age * 1.4;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Leading depolarization cursor
    const last = slice[slice.length - 1];
    const prev = slice[slice.length - 1 - tau];
    const hx = cx + last.v * scale;
    const hy = cy - prev.v * scale;

    ctx.beginPath();
    ctx.arc(hx, hy, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Update throttled React telemetry at ~5 Hz
    const mag = Math.hypot(last.v, prev.v);
    statsRef.current.smoothMag += (mag - statsRef.current.smoothMag) * 0.15;
    statsRef.current.peak = Math.max(statsRef.current.peak * 0.992, mag);
    const now = performance.now();
    if (now - statsRef.current.lastSync > 200) {
      statsRef.current.lastSync = now;
      setVectorMag(statsRef.current.smoothMag);
      setPeakMag(statsRef.current.peak);
    }

    // Axis labels
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('V(t) →', width - 10, cy - 5);
    ctx.textAlign = 'left';
    ctx.fillText('↑ V(t − τ)', cx + 6, 14);
  };

  const tauMs = Math.round((delaySamples / 130) * 1000);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Cardiac Phase Loop (VCG Proxy)"
      subtitle={`Delay Portrait V(t) × V(t − ${tauMs}ms)`}
      icon={<Activity className="w-4 h-4 text-teal-400" />}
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
        {/* Delay Embedding Selector */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-400">Embedding Delay (τ)</span>
          <div className="flex items-center gap-1.5">
            {([2, 4, 6] as DelayOption[]).map(opt => (
              <button
                key={opt}
                type="button"
                onClick={() => setDelaySamples(opt)}
                className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                  delaySamples === opt
                    ? 'bg-teal-500/20 border-teal-500/60 text-teal-300'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      : 'bg-slate-100 border-slate-300 text-slate-600'
                }`}
              >
                {Math.round((opt / 130) * 1000)} ms
              </button>
            ))}
          </div>
        </div>

        <div
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={45}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="2D ECG delay-embedding vectorcardiogram phase loop"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Instant Vector |V|"
            value={vectorMag.toFixed(2)}
            unit="mV"
            sublabel="RMS phase radius"
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Peak QRS Loop"
            value={peakMag.toFixed(2)}
            unit="mV"
            sublabel="Rolling envelope"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Delay τ"
            value={tauMs}
            unit="ms"
            sublabel={`${delaySamples} samples @ 130Hz`}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Single-Lead Phase-Space Vectorcardiogram"
          classicalBody="Reconstructs a 2D orbital portrait of the cardiac depolarization cycle by plotting ECG voltage V(t) against its time-delayed value V(t − τ). Normal beats trace crisp, repeatable petal-shaped QRS and T loops around the isoelectric origin; ectopic beats or artifacts immediately deform the loop trajectory."
          classicalFormula="P(t) = [ V(t), V(t − τ) ]   |   |V| = √(V(t)² + V(t − τ)²)"
          frontierTitle="Rotational Dipole Vortex"
          frontierBody="Reveals the rhythmic helical sweep of ventricular excitation as an orbital geometric figure rather than a flat linear trace."
          frontierCitation="Richter et al. (1998) Nonlinear Phase-Space ECG Embedding"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
