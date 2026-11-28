import React, { useRef, useState, useCallback } from 'react';
import { Activity, Pause, Play, Crosshair, RotateCcw } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';

interface EcgSample {
  i: number;
  v: number;
}

interface EcgModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<EcgSample[]>;
  isPolar: boolean;
  isSimulating: boolean;
  bpm: number;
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

type GainOption = 0.5 | 1 | 2;

const WINDOW_SEC = 4.0; // 4 seconds across full width (standard 25mm/s paper feel)

export const EcgModule: React.FC<EcgModuleProps> = ({
  id,
  index,
  ecgBuffer,
  isPolar,
  isSimulating,
  bpm,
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
  const [gain, setGain] = useState<GainOption>(1);
  const [isFrozen, setIsFrozen] = useState(false);
  const [frozenSamples, setFrozenSamples] = useState<EcgSample[]>([]);
  const [caliperA, setCaliperA] = useState<{ tMs: number; vMv: number; xNorm: number } | null>(null);
  const [caliperB, setCaliperB] = useState<{ tMs: number; vMv: number; xNorm: number } | null>(null);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({
    gain,
    isFrozen,
    frozenSamples,
    caliperA,
    caliperB,
    isPolar,
    isSimulating,
    isDarkMode
  });
  stateRef.current = {
    gain,
    isFrozen,
    frozenSamples,
    caliperA,
    caliperB,
    isPolar,
    isSimulating,
    isDarkMode
  };

  const toggleFreeze = useCallback(() => {
    setIsFrozen(prev => {
      if (!prev) {
        const snapshot = [...(ecgBuffer.current || [])].slice(-520);
        setFrozenSamples(snapshot);
        setCaliperA(null);
        setCaliperB(null);
        return true;
      }
      setCaliperA(null);
      setCaliperB(null);
      return false;
    });
  }, [ecgBuffer]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isFrozen || frozenSamples.length < 4 || !stageWrapRef.current) return;
    const rect = stageWrapRef.current.getBoundingClientRect();
    const xNorm = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));

    const lastT = frozenSamples[frozenSamples.length - 1].i;
    const firstT = lastT - WINDOW_SEC * 1000;
    const targetT = firstT + xNorm * WINDOW_SEC * 1000;

    // Nearest sample
    let best = frozenSamples[0];
    let bestDist = Infinity;
    for (let k = 0; k < frozenSamples.length; k++) {
      const d = Math.abs(frozenSamples[k].i - targetT);
      if (d < bestDist) {
        bestDist = d;
        best = frozenSamples[k];
      }
    }

    const pt = { tMs: best.i, vMv: best.v, xNorm };
    if (!caliperA || (caliperA && caliperB)) {
      setCaliperA(pt);
      setCaliperB(null);
    } else {
      setCaliperB(pt);
    }
  };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const {
      gain: g,
      isFrozen: frozen,
      frozenSamples: snap,
      caliperA: cA,
      caliperB: cB,
      isDarkMode: dark
    } = stateRef.current;

    const samples = frozen ? snap : ecgBuffer.current || [];

    // Clinical oscilloscope / ECG paper background
    ctx.fillStyle = dark ? '#05080f' : '#fdfcfb';
    ctx.fillRect(0, 0, width, height);

    // Calibrated ECG Paper Grid: 4.0s total width -> 20 large boxes (200ms each), 100 small boxes (40ms each)
    const largeCols = 20;
    const smallCols = 100;
    const largeRows = 6; // ±1.5 mV at 1x gain -> 0.5 mV per large box
    const smallRows = 30;

    // Minor grid (40 ms x 0.1 mV at 1x)
    ctx.strokeStyle = dark ? 'rgba(244, 63, 94, 0.08)' : 'rgba(225, 29, 72, 0.08)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let i = 1; i < smallCols; i++) {
      const x = (i / smallCols) * width;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let j = 1; j < smallRows; j++) {
      const y = (j / smallRows) * height;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Major grid (200 ms x 0.5 mV at 1x)
    ctx.strokeStyle = dark ? 'rgba(244, 63, 94, 0.22)' : 'rgba(225, 29, 72, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= largeCols; i++) {
      const x = (i / largeCols) * width;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let j = 0; j <= largeRows; j++) {
      const y = (j / largeRows) * height;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Isoelectric 0 mV baseline
    const centerY = height * 0.58;
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(71, 85, 105, 0.25)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(width, centerY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 1.0 mV calibration square pulse on far left (standard clinical reference)
    const pxPerMv = (height / 3.0) * g; // 3.0 mV full span at 1x
    const calH = Math.min(height * 0.6, pxPerMv * 1.0);
    ctx.strokeStyle = dark ? '#22d3ee' : '#0284c7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(6, centerY);
    ctx.lineTo(12, centerY);
    ctx.lineTo(12, centerY - calH);
    ctx.lineTo(24, centerY - calH);
    ctx.lineTo(24, centerY);
    ctx.lineTo(30, centerY);
    ctx.stroke();

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText(`25 mm/s  |  ${(10 * g).toFixed(0)} mm/mV`, 36, 15);

    if (samples.length < 3) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting Single-Lead Biopotential Stream (Polar H10 PMD or Simulator)', width / 2, centerY - 12);
      ctx.textAlign = 'left';
      return;
    }

    const lastT = samples[samples.length - 1].i;
    const minT = lastT - WINDOW_SEC * 1000;

    // Draw ECG waveform using true timestamp mapping (exact 4.0s sweep)
    ctx.save();
    ctx.strokeStyle = dark ? '#34d399' : '#059669';
    ctx.lineWidth = 1.85;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();

    let started = false;
    for (let k = 0; k < samples.length; k++) {
      const pt = samples[k];
      if (pt.i < minT) continue;
      const x = ((pt.i - minT) / (WINDOW_SEC * 1000)) * width;
      const y = centerY - pt.v * pxPerMv;
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();

    // Draw interactive calipers when frozen
    if (frozen && cA) {
      const drawMarker = (xNorm: number, label: string, color: string) => {
        const x = xNorm * width;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = 'bold 10px monospace';
        ctx.fillText(label, Math.min(width - 20, x + 4), height - 8);
      };

      drawMarker(cA.xNorm, 'M1', '#fbbf24');
      if (cB) {
        drawMarker(cB.xNorm, 'M2', '#38bdf8');
        const x1 = Math.min(cA.xNorm, cB.xNorm) * width;
        const x2 = Math.max(cA.xNorm, cB.xNorm) * width;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
        ctx.fillRect(x1, 0, x2 - x1, height);
      }
    }
  };

  const dtMs = caliperA && caliperB ? Math.abs(caliperB.tMs - caliperA.tMs) : null;
  const dvMv = caliperA && caliperB ? caliperB.vMv - caliperA.vMv : null;
  const caliperRate = dtMs && dtMs > 150 ? Math.round(60000 / dtMs) : null;

  const sourceLabel = isPolar
    ? 'Polar H10 PMD · 130 Hz'
    : isSimulating
      ? 'McSharry-Clifford Sim · 50 Hz'
      : 'Standby';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Lead-I Biopotential Oscilloscope"
      subtitle={`Calibrated ECG · ${sourceLabel}`}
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
      headerContent={
        <HeaderStatusReadout
          value={bpm > 0 ? Math.round(bpm) : '--'}
          unit="BPM"
          accentColor="#10b981"
        />
      }
      coachingPrefix={isFrozen ? 'Frozen Inspection' : 'Lead-I Trace'}
      coachingAccentColor="#10b981"
      coachingCue={
        dtMs !== null
          ? `Caliper span measures ${Math.round(dtMs)} ms (${caliperRate ? `${caliperRate} BPM equivalent` : 'sub-beat interval'}) and ${dvMv !== null ? `${dvMv >= 0 ? '+' : ''}${dvMv.toFixed(2)} mV` : ''}.`
          : 'Freeze the trace and tap two points on the waveform to measure PR, QRS, QT, or beat-to-beat R–R intervals with millisecond precision.'
      }
    >
      <div className="flex flex-col gap-3.5">
        {/* Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {([0.5, 1, 2] as GainOption[]).map(opt => (
              <button
                key={opt}
                type="button"
                onClick={() => setGain(opt)}
                className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                  gain === opt
                    ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      : 'bg-slate-100 border-slate-300 text-slate-600'
                }`}
              >
                {opt}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {isFrozen && (caliperA || caliperB) && (
              <button
                type="button"
                onClick={() => {
                  setCaliperA(null);
                  setCaliperB(null);
                }}
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono border border-slate-700 text-slate-300 hover:text-white"
              >
                <RotateCcw size={11} /> Clear Calipers
              </button>
            )}
            <button
              type="button"
              onClick={toggleFreeze}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                isFrozen
                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-emerald-500/60'
                    : 'bg-slate-100 border-slate-300 text-slate-800'
              }`}
            >
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              {isFrozen ? 'Resume Live' : 'Freeze & Calipers'}
            </button>
          </div>
        </div>

        {/* Calibrated Canvas Viewport */}
        <div
          ref={stageWrapRef}
          onClick={handleCanvasClick}
          className={`w-full h-52 rounded-xl border overflow-hidden ${
            isFrozen ? 'cursor-crosshair border-amber-500/50' : 'border-slate-800/80'
          }`}
          title={isFrozen ? 'Click two points to measure Δt (ms) and ΔV (mV)' : undefined}
        >
          <CanvasStage
            mode={isFrozen ? 'ondemand' : 'continuous'}
            redrawKey={`${isFrozen}-${gain}-${caliperA?.tMs}-${caliperB?.tMs}-${isDarkMode}`}
            maxFps={45}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Calibrated clinical ECG trace"
          />
        </div>

        {isFrozen && (
          <div className="flex items-center gap-2 text-[11px] font-mono text-amber-400">
            <Crosshair size={13} />
            <span>
              {!caliperA
                ? 'Frozen: Click anywhere on the strip to place Caliper M1.'
                : !caliperB
                  ? 'M1 placed — click a second point to measure interval Δt and voltage ΔV.'
                  : 'Measurement locked — click again to reposition M1.'}
            </span>
          </div>
        )}

        {/* Telemetry & Caliper Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={dtMs !== null ? 'Caliper Δt' : 'Live Rate'}
            value={dtMs !== null ? Math.round(dtMs) : bpm > 0 ? Math.round(bpm) : '--'}
            unit={dtMs !== null ? 'ms' : 'BPM'}
            sublabel={caliperRate ? `≈ ${caliperRate} BPM equiv` : '200 ms / major div'}
            accentColor={dtMs !== null ? '#38bdf8' : '#34d399'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={dvMv !== null ? 'Caliper ΔV' : 'Vertical Scale'}
            value={dvMv !== null ? `${dvMv >= 0 ? '+' : ''}${dvMv.toFixed(2)}` : (10 * gain).toFixed(0)}
            unit={dvMv !== null ? 'mV' : 'mm/mV'}
            sublabel={dvMv !== null ? 'M2 minus M1' : '0.5 mV / major box'}
            accentColor={dvMv !== null ? '#fbbf24' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Sweep Window"
            value={WINDOW_SEC.toFixed(1)}
            unit="s"
            sublabel={isFrozen ? 'Inspection Freeze' : 'Real-Time Stream'}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Calibrated Single-Lead Surface ECG"
          classicalBody="Displays thoracic biopotential on a fixed clinical paper grid (40 ms minor / 200 ms major divisions) with a 1.0 mV calibration pulse so QRS amplitude is never distorted by auto-scaling. Freeze the strip to place dual calipers across PR, QRS, QT, or RR intervals. Single-lead chest straps are for rhythm/HRV research and are not diagnostic 12-lead ECGs."
          classicalFormula="1 minor box = 40 ms × 0.1 mV  |  1 major box = 200 ms × 0.5 mV (at 1x)"
          frontierTitle="Cardiac Electric Dipole & Tissue Matrix"
          frontierBody="Each ventricular depolarization generates the body's strongest rhythmic electric dipole (~1–2 mV at the chest surface), propagating instantly through conductive hydrated collagen networks and projecting measurable fields beyond the epidermis."
          frontierCitation="Oschman & Oschman (2015) — The Living Matrix Dipole"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
