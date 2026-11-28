import React, { useEffect, useRef, useState } from 'react';
import { Droplet, Sliders, Lock, X, Camera, CameraOff } from 'lucide-react';
import { HemodynamicMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface VascularTransitModuleProps {
  id: string;
  index: number;
  metrics: HemodynamicMetrics;
  isCameraActive?: boolean;
  mlConfidence?: number;
  onCalibrate?: (sys: number, dia: number) => void;
  onToggleCamera?: () => void;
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

export const VascularTransitModule: React.FC<VascularTransitModuleProps> = ({
  id,
  index,
  metrics,
  isCameraActive = false,
  mlConfidence = 0,
  onCalibrate,
  onToggleCamera,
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
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [calSys, setCalSys] = useState(120);
  const [calDia, setCalDia] = useState(80);

  const pat = safe(metrics.patMs);
  const ptt = safe(metrics.pttMs);
  const pep = safe(metrics.pepMs);
  const sys = safe(metrics.estSys, 120);
  const dia = safe(metrics.estDia, 80);
  const conf = safe(mlConfidence);
  const isIdle = pat <= 0;

  useEffect(() => {
    if (pat > 0 && isCameraActive && navigator.vibrate) {
      navigator.vibrate(5);
    }
  }, [pat, isCameraActive]);

  const liveRef = useRef({
    ppgBuffer: metrics.ppgBuffer || [],
    cameraState: metrics.cameraState || 'OFF',
    isCameraActive,
    isDarkMode
  });
  liveRef.current = {
    ppgBuffer: metrics.ppgBuffer || [],
    cameraState: metrics.cameraState || 'OFF',
    isCameraActive,
    isDarkMode
  };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { ppgBuffer, cameraState, isCameraActive: camOn, isDarkMode: dark } = liveRef.current;
    ctx.clearRect(0, 0, width, height);

    const padX = 12;
    const padY = 16;
    const plotW = width - padX * 2;
    const plotH = height - padY * 2;

    // Subtle oscilloscope reference grid
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const y = padY + (plotH * i) / 2;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - padX, y);
      ctx.stroke();
    }

    const slice = ppgBuffer.slice(-120);
    if (!camOn && slice.length < 10) {
      // Standby optical reticle
      const cx = width / 2;
      const cy = height / 2;
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.2)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const scanY = cy + Math.sin(elapsed * 2.1) * 30;
      ctx.fillStyle = 'rgba(244, 63, 94, 0.5)';
      ctx.fillRect(cx - 28, scanY, 56, 1.5);

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Tap Start Camera PPG above or Run Simulator for Optical PPG', cx, height - 10);
      ctx.textAlign = 'left';
      return;
    }

    if (slice.length < 8) {
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Buffering photoplethysmogram optical channel...', width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < slice.length; i++) {
      if (slice[i] < min) min = slice[i];
      if (slice[i] > max) max = slice[i];
    }
    const range = Math.max(0.01, max - min);
    min -= range * 0.12;
    max += range * 0.12;

    const traceColor = cameraState === 'MEASURING' || !camOn ? '#f43f5e' : '#fbbf24';

    // Area fill
    const grad = ctx.createLinearGradient(0, padY, 0, padY + plotH);
    grad.addColorStop(0, `${traceColor}33`);
    grad.addColorStop(1, `${traceColor}00`);

    ctx.beginPath();
    slice.forEach((val, idx) => {
      const x = padX + (idx / (slice.length - 1)) * plotW;
      const y = padY + plotH - ((val - min) / (max - min)) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(padX + plotW, padY + plotH);
    ctx.lineTo(padX, padY + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Primary PPG pulse wave stroke
    ctx.beginPath();
    slice.forEach((val, idx) => {
      const x = padX + (idx / (slice.length - 1)) * plotW;
      const y = padY + plotH - ((val - min) / (max - min)) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = traceColor;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText('Optical PPG Volume Pulse Wave', padX + 4, 13);
    ctx.textAlign = 'right';
    ctx.fillStyle = traceColor;
    ctx.fillText(camOn ? `CAM · ${cameraState}` : 'SIM PPG', width - padX, 13);
    ctx.textAlign = 'left';
  };

  const pttColor = isIdle ? '#94a3b8' : ptt < 140 ? '#fbbf24' : '#2dd4bf';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Vascular Transit & Optical PPG"
      subtitle={`Pulse Transit Time (PTT) · ${metrics.calibrationStatus}`}
      icon={<Droplet className="w-4 h-4 text-rose-400" />}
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
        <span className="text-[11px] font-mono tabular-nums" style={{ color: pttColor }}>
          {isIdle ? 'Standby' : `PTT ${Math.round(ptt)} ms`}
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Top Calibration & Camera PPG Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            {metrics.thermalState === 'COOLING'
              ? 'Torch Thermal Guard Active'
              : `Model Confidence ${Math.round(conf)}% · PEP ${Math.round(pep)} ms`}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onToggleCamera && (
              <button
                type="button"
                onClick={onToggleCamera}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isCameraActive
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 hover:bg-rose-500/25'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-rose-500/50'
                      : 'bg-slate-100 border-slate-300 text-slate-800 hover:border-rose-400'
                }`}
                aria-pressed={isCameraActive}
              >
                {isCameraActive ? <CameraOff size={12} /> : <Camera size={12} />}
                <span>{isCameraActive ? 'Stop Camera PPG' : 'Start Camera PPG'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCalibrate(s => !s)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                metrics.calibrationStatus === 'CALIBRATED'
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-cyan-500/60'
                    : 'bg-slate-100 border-slate-300 text-slate-800'
              }`}
            >
              {metrics.calibrationStatus === 'CALIBRATED' ? <Lock size={11} /> : <Sliders size={11} />}
              <span>{metrics.calibrationStatus === 'CALIBRATED' ? 'Recalibrate Cuff' : 'Calibrate Cuff'}</span>
            </button>
          </div>
        </div>

        {/* Inline Cuff Anchor Calibration Panel */}
        {showCalibrate && (
          <div
            className={`rounded-lg border p-3.5 flex flex-col gap-3 ${
              isDarkMode ? 'bg-slate-900/90 border-amber-500/40' : 'bg-amber-50 border-amber-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-400">
                Reference Sphygmomanometer Calibration
              </span>
              <button type="button" onClick={() => setShowCalibrate(false)} className="text-slate-400 hover:text-white">
                <X size={13} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-mono text-slate-400 flex flex-col gap-1">
                Systolic (mmHg)
                <input
                  type="number"
                  min={70}
                  max={220}
                  value={calSys}
                  onChange={e => setCalSys(parseInt(e.target.value, 10) || 0)}
                  className={`px-2.5 py-1.5 rounded border font-mono text-sm ${
                    isDarkMode ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </label>
              <label className="text-[11px] font-mono text-slate-400 flex flex-col gap-1">
                Diastolic (mmHg)
                <input
                  type="number"
                  min={40}
                  max={140}
                  value={calDia}
                  onChange={e => setCalDia(parseInt(e.target.value, 10) || 0)}
                  className={`px-2.5 py-1.5 rounded border font-mono text-sm ${
                    isDarkMode ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                if (calSys >= 70 && calSys <= 220 && calDia >= 40 && calDia <= 140 && calSys > calDia) {
                  onCalibrate?.(calSys, calDia);
                  setShowCalibrate(false);
                }
              }}
              className="py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors"
            >
              Lock Reference Anchor
            </button>
          </div>
        )}

        {/* PPG Canvas Stage */}
        <div
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={35}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Live photoplethysmogram optical pulse waveform"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Pulse Transit (PTT)"
            value={isIdle ? '--' : Math.round(ptt)}
            unit="ms"
            sublabel={isIdle ? 'Awaiting PPG' : ptt < 140 ? 'Faster wave speed' : 'Compliant vessels'}
            accentColor={pttColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Arrival (PAT)"
            value={isIdle ? '--' : Math.round(pat)}
            unit="ms"
            sublabel="R-peak to PPG foot"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Cuffless Trend"
            value={isIdle ? '-- / --' : `${Math.round(sys)}/${Math.round(dia)}`}
            unit="mmHg"
            sublabel={metrics.calibrationStatus === 'CALIBRATED' ? 'Anchored trend' : 'Uncalibrated proxy'}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Moens-Korteweg Pulse Wave Velocity & PTT"
          classicalBody="Computes Pulse Arrival Time (ECG R-peak to peripheral optical PPG foot) minus Pre-Ejection Period (PEP) to isolate arterial transit time. Shorter PTT reflects faster pulse wave velocity and higher transient vascular tone. Cuffless pressure readouts are experimental trend proxies and require validated cuff calibration."
          classicalFormula="PTT = PAT − PEP   |   PWV = √(E · h / (2 · ρ · r))"
          frontierTitle="Hydrodynamic Arterial Resonance"
          frontierBody="Arterial compliance modulates the hydraulic reflection timing of every systolic pressure wave—synchronizing mechanical vessel elasticity with vagal baroreflex feedback."
          frontierCitation="Mukkamala et al. (2015) IEEE TBME — Cuffless BP Monitoring via PTT"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
