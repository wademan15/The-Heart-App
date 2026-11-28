import React, { useMemo, useRef, useState } from 'react';
import { Heart, RotateCcw } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';

interface PulseModuleProps {
  id: string;
  index: number;
  bpm: number;
  rrIntervals?: number[];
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

export const PulseModule: React.FC<PulseModuleProps> = ({
  id,
  index,
  bpm,
  rrIntervals = [],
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
  const [baselineBpm, setBaselineBpm] = useState<number | null>(null);

  const stats = useMemo(() => {
    const valid = rrIntervals.filter(r => r > 300 && r < 2000);
    const lastRr = valid.length > 0 ? valid[valid.length - 1] : bpm > 0 ? 60000 / bpm : 0;
    const recent = valid.slice(-60);
    const hrSeries = recent.map(r => 60000 / r);
    const meanHr = hrSeries.length > 0 ? hrSeries.reduce((a, b) => a + b, 0) / hrSeries.length : bpm;
    const minHr = hrSeries.length > 0 ? Math.min(...hrSeries) : bpm;
    const maxHr = hrSeries.length > 0 ? Math.max(...hrSeries) : bpm;
    const delta = baselineBpm !== null && bpm > 0 ? bpm - baselineBpm : null;
    return { lastRr, hrSeries, meanHr, minHr, maxHr, delta };
  }, [rrIntervals, bpm, baselineBpm]);

  const dataRef = useRef({ stats, bpm, isDarkMode, baselineBpm });
  dataRef.current = { stats, bpm, isDarkMode, baselineBpm };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { stats: s, isDarkMode: dark, baselineBpm: base } = dataRef.current;
    ctx.clearRect(0, 0, width, height);

    const padX = 10;
    const padY = 12;
    const plotW = width - padX * 2;
    const plotH = height - padY * 2;

    // Subtle horizontal guide lines
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const y = padY + (plotH * i) / 2;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - padX, y);
      ctx.stroke();
    }

    const series = s.hrSeries;
    if (series.length < 2) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting beat-to-beat tachogram stream...', width / 2, height / 2 + 4);
      return;
    }

    const lo = Math.max(35, Math.min(s.minHr, base ?? s.minHr) - 4);
    const hi = Math.min(200, Math.max(s.maxHr, base ?? s.maxHr) + 4);
    const span = Math.max(8, hi - lo);

    const mapY = (v: number) => padY + plotH - ((v - lo) / span) * plotH;

    // Baseline marker line if pinned
    if (base !== null) {
      const by = mapY(base);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.6)' : 'rgba(217, 119, 6, 0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, by);
      ctx.lineTo(width - padX, by);
      ctx.stroke();
      ctx.restore();
    }

    // Area fill beneath tachogram curve
    const grad = ctx.createLinearGradient(0, padY, 0, height - padY);
    grad.addColorStop(0, 'rgba(244, 63, 94, 0.28)');
    grad.addColorStop(1, 'rgba(244, 63, 94, 0.0)');

    ctx.beginPath();
    series.forEach((v, i) => {
      const x = padX + (i / (series.length - 1)) * plotW;
      const y = mapY(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(padX + plotW, height - padY);
    ctx.lineTo(padX, height - padY);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Primary stroke
    ctx.beginPath();
    series.forEach((v, i) => {
      const x = padX + (i / (series.length - 1)) * plotW;
      const y = mapY(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Leading sample dot
    const lastX = padX + plotW;
    const lastY = mapY(series[series.length - 1]);
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fb7185';
    ctx.fill();

    // Min/Max axis tags
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(hi)} bpm`, padX + 2, padY + 9);
    ctx.fillText(`${Math.round(lo)} bpm`, padX + 2, height - padY - 3);
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Instantaneous Pulse & Tachogram"
      subtitle="Beat-to-Beat Rate & RR Cadence"
      icon={<Heart className="w-4 h-4 text-rose-500" />}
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
          value={bpm > 0 ? Math.round(bpm) : '--'}
          unit="BPM"
          accentColor="#fb7185"
        />
      }
      coachingPrefix="RR Tachogram"
      coachingAccentColor="#fb7185"
      coachingCue={
        bpm > 0
          ? `Instantaneous heart rate is ${Math.round(bpm)} BPM (~${Math.round(60000 / bpm)} ms R–R interval); smooth sinusoidal rise-and-fall waves indicate healthy respiratory sinus arrhythmia.`
          : 'Connect a Polar H10 strap or run Demo mode to stream beat-to-beat heart rate cadence.'
      }
    >
      <div className="flex flex-col gap-4">
        {/* Primary Hero Row */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium text-slate-400 tracking-wide">
              Instantaneous Heart Rate
            </div>
            <div className="flex items-baseline mt-1">
              <span
                className={`text-5xl font-mono font-semibold tabular-nums tracking-tight ${
                  isDarkMode ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                {bpm > 0 ? Math.round(bpm) : '--'}
              </span>
              <span className="text-sm font-mono text-rose-500 ml-2">BPM</span>
              {stats.delta !== null && (
                <span
                  className={`ml-3 text-xs font-mono tabular-nums ${
                    stats.delta <= 0 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {stats.delta > 0 ? '+' : ''}
                  {stats.delta.toFixed(0)} vs base
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => bpm > 0 && setBaselineBpm(Math.round(bpm))}
              disabled={bpm <= 0}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-cyan-500/60'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:border-cyan-600'
              }`}
            >
              {baselineBpm !== null ? `Base: ${baselineBpm} BPM` : 'Pin Baseline'}
            </button>
            {baselineBpm !== null && (
              <button
                type="button"
                onClick={() => setBaselineBpm(null)}
                className="p-1.5 rounded-lg border border-slate-700/70 text-slate-400 hover:text-slate-200 transition-colors"
                title="Clear Baseline"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Rolling 60-Beat Tachogram Sparkline */}
        <div
          className={`w-full h-28 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${stats.hrSeries.length}-${Math.round(stats.lastRr)}-${baselineBpm}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="60-beat heart rate tachogram sparkline"
          />
        </div>

        {/* Secondary Precision Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Last RR Interval"
            value={stats.lastRr > 0 ? Math.round(stats.lastRr) : '--'}
            unit="ms"
            sublabel="Inter-beat period"
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="60-Beat Mean"
            value={stats.meanHr > 0 ? stats.meanHr.toFixed(1) : '--'}
            unit="BPM"
            sublabel={stats.hrSeries.length > 1 ? `Span ${Math.round(stats.minHr)}–${Math.round(stats.maxHr)}` : 'Buffering'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Beat-to-Beat Span"
            value={stats.hrSeries.length > 1 ? (stats.maxHr - stats.minHr).toFixed(1) : '--'}
            unit="BPM"
            sublabel="RSA excursion"
            accentColor="#f43f5e"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Empirical Sinoatrial Tachogram"
          classicalBody="Instantaneous heart rate is the reciprocal of each R-to-R interval (60,000 / RR ms). Healthy resting physiology exhibits continuous rhythmic oscillation around the baseline driven by vagal respiratory sinus arrhythmia rather than a flat metronomic pulse."
          classicalFormula="HR_i = 60,000 / RR_i (ms)   |   ΔHR = HR_live − HR_baseline"
          frontierTitle="Cardiac Pacemaker Carrier Frequency"
          frontierBody="In Oschman's bioelectromagnetic model, the sinoatrial cadence acts as the fundamental carrier frequency (~0.8–1.3 Hz) whose phase modulation encodes autonomic coherence across peripheral fascia and neural networks."
          frontierCitation="Oschman & Oschman (2015) — Cardiac Electromechanical Carrier"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
