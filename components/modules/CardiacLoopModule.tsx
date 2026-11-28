import React, { useRef, useState } from 'react';
import { Activity, Pause, Play, Copy, RotateCcw } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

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
  const [isFrozen, setIsFrozen] = useState(false);
  const [hasGhost, setHasGhost] = useState(false);
  const [vectorMag, setVectorMag] = useState(0);
  const [peakMag, setPeakMag] = useState(0);

  const frozenSliceRef = useRef<{ i: number; v: number }[]>([]);
  const ghostSliceRef = useRef<{ i: number; v: number }[]>([]);

  const liveRef = useRef({ delaySamples, isFrozen, hasGhost, isDarkMode });
  liveRef.current = { delaySamples, isFrozen, hasGhost, isDarkMode };
  const statsRef = useRef({ smoothMag: 0, peak: 0, lastSync: 0 });

  const handleToggleFreeze = () => {
    if (!isFrozen && ecgBuffer.current?.length) {
      frozenSliceRef.current = ecgBuffer.current.slice(-240);
    }
    setIsFrozen(v => !v);
  };

  const handleCaptureGhost = () => {
    const src = isFrozen && frozenSliceRef.current.length ? frozenSliceRef.current : ecgBuffer.current?.slice(-240) || [];
    if (src.length > 20) {
      ghostSliceRef.current = src;
      setHasGhost(true);
    }
  };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { delaySamples: tau, isFrozen: frozen, hasGhost: ghostOn, isDarkMode: dark } = liveRef.current;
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

    const buf = frozen && frozenSliceRef.current.length ? frozenSliceRef.current : ecgBuffer.current;
    if (!buf || buf.length < tau + 12) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting ECG stream for V(t) × V(t − τ) loop...', cx, cy - 8);
      ctx.textAlign = 'left';
      return;
    }

    const slice = frozen ? buf : buf.slice(-240);
    // Auto-scale cleanly without clipping high-amplitude QRS spikes
    let maxAbs = 0.5;
    for (let i = 0; i < slice.length; i++) {
      const a = Math.abs(slice[i].v);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = (radius * 0.92) / maxAbs;

    // Optional Baseline Ghost Loop overlay (amber dashed)
    if (ghostOn && ghostSliceRef.current.length > tau + 4) {
      const g = ghostSliceRef.current;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.48)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = tau; i < g.length; i++) {
        const gx = cx + g[i].v * scale;
        const gy = cy - g[i - tau].v * scale;
        if (i === tau) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();
      ctx.restore();
    }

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
      headerContent={
        <HeaderStatusReadout
          label="|V|"
          value={vectorMag.toFixed(2)}
          unit="mV"
          accentColor="#2dd4bf"
        />
      }
      coachingPrefix={hasGhost ? 'Ghost Comparison Active' : 'VCG Phase Orbit'}
      coachingAccentColor={hasGhost ? '#fbbf24' : '#2dd4bf'}
      coachingCue={
        hasGhost
          ? 'Amber dashed loop shows your captured reference beat; tight overlap with the live teal petals indicates consistent ventricular depolarization geometry.'
          : 'Capture a Ghost Reference loop at rest to spot subtle beat-to-beat QRS axis shifts or respiratory torsion changes.'
      }
    >
      <div className="flex flex-col gap-4">
        {/* Layer 2: Tactile Action Strip */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Embedding delay tau"
              value={delaySamples}
              onChange={setDelaySamples}
              accent="emerald"
              isDarkMode={isDarkMode}
              options={[
                { value: 2 as DelayOption, label: 'τ 15 ms' },
                { value: 4 as DelayOption, label: 'τ 30 ms' },
                { value: 6 as DelayOption, label: 'τ 45 ms' }
              ]}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={hasGhost}
                onClick={hasGhost ? () => { ghostSliceRef.current = []; setHasGhost(false); } : handleCaptureGhost}
                icon={hasGhost ? <RotateCcw size={11} /> : <Copy size={11} />}
                label={hasGhost ? 'Clear Ghost' : 'Ghost Ref'}
                accent="amber"
                isDarkMode={isDarkMode}
                title="Capture current QRS phase loop as a reference overlay"
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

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
