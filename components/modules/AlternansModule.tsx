import React, { useRef } from 'react';
import { Activity } from 'lucide-react';
import { TWAMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface AlternansModuleProps {
  id: string;
  index: number;
  metrics: TWAMetrics;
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

export const AlternansModule: React.FC<AlternansModuleProps> = ({
  id,
  index,
  metrics,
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
  const volts = Number.isFinite(metrics.alternansVolts) ? Math.max(0, metrics.alternansVolts) : 0;
  const stabilityIdx = Number.isFinite(metrics.riskScore)
    ? Math.max(0, Math.min(100, 100 - metrics.riskScore))
    : 100;

  const status =
    volts > 15
      ? { label: 'Elevated AB-AB Split', color: '#f43f5e' }
      : volts > 6
        ? { label: 'Mild Alternation', color: '#fbbf24' }
        : { label: 'Uniform Repolarization', color: '#2dd4bf' };

  const drawRef = useRef({ volts, parity: metrics.beatParity, status, isDarkMode });
  drawRef.current = { volts, parity: metrics.beatParity, status, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { volts: v, parity, status: st, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 34;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baseY = padT + plotH * 0.78;

    // Subtle calibration grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    // Superimposed Even (A) vs Odd (B) T-wave repolarization envelopes
    // Separation scales smoothly with measured microvolt alternans (0..35 µV)
    const splitFrac = Math.min(1, v / 28);
    const ampBase = plotH * 0.56;
    const splitPx = splitFrac * plotH * 0.24;
    const breathMod = Math.sin(elapsed * 2.2) * 1.5;

    const evalTWave = (u: number, peakH: number) => {
      // Asymmetric Gaussian approximating physiological ST-T repolarization dome
      const center = 0.52;
      const sigma = u < center ? 0.16 : 0.11;
      const z = (u - center) / sigma;
      return peakH * Math.exp(-0.5 * z * z);
    };

    const steps = 80;

    // Shaded bifurcation delta corridor between Even & Odd T-wave
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = padL + u * plotW;
      const yEven = baseY - evalTWave(u, ampBase + splitPx * 0.5 + breathMod);
      if (i === 0) ctx.moveTo(x, yEven);
      else ctx.lineTo(x, yEven);
    }
    for (let i = steps; i >= 0; i--) {
      const u = i / steps;
      const x = padL + u * plotW;
      const yOdd = baseY - evalTWave(u, Math.max(8, ampBase - splitPx * 0.5 + breathMod));
      ctx.lineTo(x, yOdd);
    }
    ctx.closePath();
    ctx.fillStyle = `${st.color}2a`;
    ctx.fill();

    // Even beat trace (White/Cyan)
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = padL + u * plotW;
      const y = baseY - evalTWave(u, ampBase + splitPx * 0.5 + breathMod);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = dark ? '#e2e8f0' : '#0f172a';
    ctx.lineWidth = parity === 'EVEN' ? 2.4 : 1.5;
    ctx.stroke();

    // Odd beat trace (Status accent)
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = padL + u * plotW;
      const y = baseY - evalTWave(u, Math.max(8, ampBase - splitPx * 0.5 + breathMod));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = st.color;
    ctx.lineWidth = parity === 'ODD' ? 2.4 : 1.5;
    ctx.stroke();

    // Vertical delta callout at T-wave apex
    const apexX = padL + 0.52 * plotW;
    const topApex = baseY - (ampBase + splitPx * 0.5 + breathMod);
    const botApex = baseY - Math.max(8, ampBase - splitPx * 0.5 + breathMod);
    if (Math.abs(botApex - topApex) > 3) {
      ctx.strokeStyle = st.color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(apexX, topApex);
      ctx.lineTo(apexX, botApex);
      ctx.stroke();
    }

    // Legend & axis labels
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText('ST-Segment', padL, height - 7);
    ctx.textAlign = 'center';
    ctx.fillText(`T-Apex ΔV = ${v.toFixed(1)} µV`, apexX, height - 7);
    ctx.textAlign = 'right';
    ctx.fillText('T-End', width - padR, height - 7);

    ctx.textAlign = 'left';
    ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
    ctx.fillText('— Even (A)', padL + 4, padT - 5);
    ctx.fillStyle = st.color;
    ctx.fillText('— Odd (B)', padL + 74, padT - 5);
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="T-Wave Alternans (MTWA)"
      subtitle={`Repolarization Parity · ${status.label}`}
      icon={<Activity className="w-4 h-4 text-emerald-400" />}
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
            ariaLabel="Superimposed even and odd T-wave alternans envelope comparison"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Alternans ΔV"
            value={volts.toFixed(1)}
            unit="µV"
            sublabel="Even vs Odd apex"
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Repolarization Stability"
            value={Math.round(stabilityIdx)}
            unit="%"
            sublabel={status.label}
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Active Beat Parity"
            value={metrics.beatParity}
            sublabel="AB-AB cycle phase"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Microvolt T-Wave Alternans Research Metric"
          classicalBody="Compares beat-to-beat amplitude differences between consecutive even (A) and odd (B) T-waves during ventricular repolarization. On single-lead chest straps, respiratory baseline wander or electrode motion can elevate ΔV; treat readings strictly as experimental research telemetry, not clinical arrhythmia screening."
          classicalFormula="MTWA = | mean(T_even) − mean(T_odd) | (µV)"
          frontierTitle="Period-Doubling Bifurcation Dynamics"
          frontierBody="In nonlinear excitable media, alternating amplitude (AB-AB) marks a classic period-doubling bifurcation where intracellular calcium cycling splits into two alternating recovery trajectories."
          frontierCitation="Nearing & Verrier (2002) Modified Moving Average Alternans"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
