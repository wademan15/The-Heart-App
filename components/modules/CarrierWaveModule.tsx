import React, { useRef, useState } from 'react';
import { Waves, Bookmark, Layers, Pause, Play, X } from 'lucide-react';
import { CarrierWaveMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface CarrierWaveModuleProps {
  id: string;
  index: number;
  metrics: CarrierWaveMetrics;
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

export const CarrierWaveModule: React.FC<CarrierWaveModuleProps> = ({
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
  const [showCorridor, setShowCorridor] = useState<boolean>(true);
  const [baselineMv, setBaselineMv] = useState<number | null>(null);
  const [frozenMetrics, setFrozenMetrics] = useState<CarrierWaveMetrics | null>(null);

  const activeMetrics = frozenMetrics || metrics;
  const integrity = safe(activeMetrics.integrity_score);
  const amplitude = safe(activeMetrics.amplitude_mv);
  const jitter = safe(activeMetrics.jitter_percent);
  const envelope = activeMetrics.envelopeBuffer || [];

  const accent =
    activeMetrics.status === 'BUFFERING'
      ? '#94a3b8'
      : activeMetrics.state === 'LOCKED'
        ? '#2dd4bf'
        : activeMetrics.state === 'JITTER'
          ? '#fbbf24'
          : '#f43f5e';

  const drawRef = useRef({ envelope, amplitude, accent, showCorridor, baselineMv, isDarkMode });
  drawRef.current = { envelope, amplitude, accent, showCorridor, baselineMv, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const {
      envelope: env,
      amplitude: amp,
      accent: col,
      showCorridor: corridor,
      baselineMv: refMv,
      isDarkMode: dark
    } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 36;
    const padR = 14;
    const padT = 18;
    const padB = 22;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const y = padT + (plotH * i) / 2;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    const valid = env.filter(v => Number.isFinite(v) && v > 0).slice(-60);
    if (valid.length < 3) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Accumulating R-wave peak amplitude envelope...', width / 2, height / 2 + 4);
      ctx.textAlign = 'left';
      return;
    }

    const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
    const minCandidate = refMv !== null ? Math.min(...valid, mean * 0.8, refMv * 0.92) : Math.min(...valid, mean * 0.8);
    const maxCandidate = refMv !== null ? Math.max(...valid, mean * 1.2, refMv * 1.08) : Math.max(...valid, mean * 1.2);
    const minV = Math.max(0, minCandidate * 0.9);
    const maxV = maxCandidate * 1.08;
    const span = Math.max(0.2, maxV - minV);

    const mapX = (i: number) => padL + (i / (valid.length - 1)) * plotW;
    const mapY = (v: number) => padT + plotH - ((v - minV) / span) * plotH;

    // ±10% carrier stability corridor
    if (corridor) {
      const topBand = mapY(mean * 1.1);
      const botBand = mapY(mean * 0.9);
      ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.08)' : 'rgba(13, 148, 136, 0.08)';
      ctx.fillRect(padL, topBand, plotW, Math.max(2, botBand - topBand));
    }

    // Optional Baseline Amplitude Reference Line (amber dashed)
    if (refMv !== null) {
      const ry = mapY(refMv);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(padL, ry);
      ctx.lineTo(width - padR, ry);
      ctx.stroke();
      ctx.restore();
    }

    // Mean dashed reference
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.4)' : 'rgba(71, 85, 105, 0.4)';
    ctx.beginPath();
    ctx.moveTo(padL, mapY(mean));
    ctx.lineTo(width - padR, mapY(mean));
    ctx.stroke();
    ctx.restore();

    // R-wave amplitude envelope stroke
    ctx.beginPath();
    valid.forEach((v, i) => {
      const x = mapX(i);
      const y = mapY(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Sample markers
    valid.forEach((v, i) => {
      const x = mapX(i);
      const y = mapY(v);
      ctx.beginPath();
      ctx.arc(x, y, i === valid.length - 1 ? 3.5 : 1.8, 0, Math.PI * 2);
      ctx.fillStyle = i === valid.length - 1 ? '#fbbf24' : col;
      ctx.fill();
    });

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxV.toFixed(2)}`, padL - 5, padT + 8);
    ctx.fillText(`${minV.toFixed(2)}`, padL - 5, padT + plotH);
    ctx.textAlign = 'left';
    ctx.fillText(`R-Peak Envelope (mV) · ${corridor ? '±10% Band On' : 'Raw Envelope'}`, padL + 4, padT - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`μ ${amp.toFixed(2)} mV`, width - padR, height - 6);
    ctx.textAlign = 'left';
  };

  const toggleFreeze = () => {
    setFrozenMetrics(prev =>
      prev
        ? null
        : {
            ...metrics,
            envelopeBuffer: metrics.envelopeBuffer ? [...metrics.envelopeBuffer] : []
          }
    );
  };

  const deltaMv = baselineMv !== null ? amplitude - baselineMv : null;
  const coachingCue =
    deltaMv !== null
      ? `R-wave amplitude is ${deltaMv >= 0 ? '+' : ''}${deltaMv.toFixed(2)} mV vs your ${baselineMv!.toFixed(2)} mV anchor — ${Math.abs(deltaMv) > 0.15 ? 'notable shift indicates posture change or strap drift.' : 'stable electrode contact across the chest wall.'}`
      : activeMetrics.state === 'LOCKED'
        ? `Locked carrier envelope (${integrity.toFixed(0)}% integrity, ${jitter.toFixed(1)}% jitter) — gentle cyclic ripple reflects clean ECG-derived respiration.`
        : `Amplitude jitter at ${jitter.toFixed(1)}% — moisten chest strap electrodes or steady ribcage posture to settle back inside the ±10% corridor.`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Carrier Wave Integrity"
      subtitle={`R-Peak Envelope Stability · ${activeMetrics.status === 'BUFFERING' ? 'BUFFERING' : activeMetrics.state}${frozenMetrics ? ' · Frozen' : ''}`}
      icon={<Waves className="w-4 h-4 text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label="CARRIER"
          value={integrity.toFixed(0)}
          unit="%"
          accentColor={accent}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix="Carrier"
      coachingAccentColor={accent}
      haloAccentHex={accent}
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
              active={showCorridor}
              onClick={() => setShowCorridor(v => !v)}
              icon={<Layers className="w-3.5 h-3.5" />}
              label="±10% Band"
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={baselineMv !== null}
                onClick={() => setBaselineMv(prev => (prev !== null ? null : amplitude))}
                icon={baselineMv !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={baselineMv !== null ? `Ref ${baselineMv.toFixed(2)}mV` : 'Anchor mV'}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={baselineMv === null && amplitude <= 0}
              />
              <ActionToggleButton
                active={!!frozenMetrics}
                onClick={toggleFreeze}
                icon={frozenMetrics ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenMetrics ? 'Resume' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-44 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${envelope.length}-${integrity.toFixed(1)}-${showCorridor}-${baselineMv ?? 'none'}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Beat-to-beat R-wave peak amplitude envelope chart"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Envelope Integrity"
            value={integrity.toFixed(1)}
            unit="%"
            sublabel={activeMetrics.state}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Peak R-Wave"
            value={amplitude.toFixed(2)}
            unit="mV"
            sublabel={deltaMv !== null ? `Δ ${deltaMv >= 0 ? '+' : ''}${deltaMv.toFixed(2)} mV vs ref` : 'Lead-I depolarization'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Amplitude Jitter"
            value={jitter.toFixed(1)}
            unit="%"
            sublabel="EDR + contact drift"
            accentColor={jitter > 12 ? '#fbbf24' : '#2dd4bf'}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="ECG-Derived Respiration & Electrode Contact Integrity"
          classicalBody="Tracks beat-to-beat R-peak voltage stability across the ±10% reference corridor. Smooth rhythmic oscillation in R-peak amplitude reflects physiological chest-wall respiratory modulation (EDR), while sudden spikes or dropouts expose strap slippage or ectopy."
          classicalFormula="Jitter = (σ_Rpeak / μ_Rpeak) × 100%   |   Integrity = 100 − scaled(Jitter)"
          frontierTitle="Bioelectromagnetic Carrier Modulation"
          frontierBody="A low-jitter cardiac voltage envelope preserves a clean carrier wave for downstream respiratory and autonomic phase modulation across the torso's conductive fascia."
          frontierCitation="Moody et al. (1985) ECG-Derived Respiration (EDR) Amplitude Tracking"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};

