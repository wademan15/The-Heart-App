import React, { useCallback, useMemo, useState } from 'react';
import { Waves, BookmarkPlus, Download, Trash2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { SyntropyMetrics, ReadinessMetrics } from '../../types';

interface SyntropyWaveModuleProps {
  id: string;
  index: number;
  syntropy: SyntropyMetrics;
  readiness: ReadinessMetrics;
  alpha1: number;
  alpha2: number;
  sampEn: number;
  portaIndex: number;
  guzikIndex: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

interface HorizonLogEntry {
  id: string;
  timestamp: number;
  syntropyIndex: number;
  netNegentropy: number;
  alpha1: number;
  alpha2: number;
  sampEn: number;
  regime: string;
}

const STORAGE_KEY = 'heart_syntropy_horizon_v1';

function loadSavedSnapshots(): HorizonLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export const SyntropyWaveModule: React.FC<SyntropyWaveModuleProps> = ({
  id,
  index,
  syntropy,
  readiness,
  alpha1,
  alpha2,
  sampEn,
  portaIndex,
  guzikIndex,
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
  isDarkMode = true
}) => {
  const [snapshots, setSnapshots] = useState<HorizonLogEntry[]>(() => loadSavedSnapshots());

  const regimeColor = useMemo(() => {
    switch (syntropy.regime) {
      case 'SYNTROPIC_ATTRACTOR': return '#22d3ee';
      case 'BALANCED': return '#34d399';
      case 'ENTROPIC_DISPERSION': return '#fb7185';
      case 'RIGID_LOCK': return '#f59e0b';
      default: return '#94a3b8';
    }
  }, [syntropy.regime]);

  const saveSnapshot = () => {
    const entry: HorizonLogEntry = {
      id: `${Date.now()}`,
      timestamp: Date.now(),
      syntropyIndex: syntropy.syntropyIndex,
      netNegentropy: syntropy.netNegentropy,
      alpha1: Number((alpha1 || 0).toFixed(2)),
      alpha2: Number((alpha2 || 0).toFixed(2)),
      sampEn: Number((sampEn || 0).toFixed(2)),
      regime: syntropy.regime
    };
    const next = [entry, ...snapshots].slice(0, 15);
    setSnapshots(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const clearSnapshots = () => {
    setSnapshots([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const exportSnapshotsCsv = () => {
    if (!snapshots.length) return;
    const header = 'timestamp,syntropyIndex,netNegentropy,alpha1,alpha2,sampEn,regime';
    const rows = snapshots.map(
      s => `${new Date(s.timestamp).toISOString()},${s.syntropyIndex},${s.netNegentropy},${s.alpha1},${s.alpha2},${s.sampEn},${s.regime}`
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `syntropy-horizon-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Retina 2D Canvas: Converging Syntropic Wave vs. Diverging Entropic Wave + Time-Asymmetry Vector Inset
  const drawInterference = useCallback(
    ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = isDarkMode ? '#070a10' : '#0f172a';
      ctx.fillRect(0, 0, width, height);

      // Left 68%: D'Alembert Dual-Wave Interference Field
      const fieldW = width * 0.68;
      const cx = fieldW * 0.5;
      const cy = height * 0.5;
      const maxR = Math.min(fieldW, height) * 0.44;

      const convNorm = Math.max(0.08, syntropy.convergingGain / 100);
      const retNorm = Math.max(0.08, syntropy.retardedDivergence / 100);

      // Subtle coordinate crosshairs
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(16, cy);
      ctx.lineTo(fieldW - 16, cy);
      ctx.moveTo(cx, 16);
      ctx.lineTo(cx, height - 16);
      ctx.stroke();

      // 1. Outward-diverging Retarded (Entropic) Wavefronts — rose/amber
      const retRings = 6;
      for (let i = 0; i < retRings; i++) {
        const p = (elapsed * (0.35 + retNorm * 0.45) + i / retRings) % 1;
        const r = p * maxR;
        const alpha = (1 - p) * (0.18 + retNorm * 0.48);
        ctx.beginPath();
        for (let a = 0; a <= 64; a++) {
          const theta = (a / 64) * Math.PI * 2;
          const jitter = Math.sin(theta * 7 + elapsed * 3 + i) * retNorm * 5.5;
          const x = cx + Math.cos(theta) * (r + jitter);
          const y = cy + Math.sin(theta) * (r + jitter);
          if (a === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(251, 113, 133, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // 2. Inward-converging Advanced (Syntropic) Wavefronts — cyan-emerald coherent spirals
      const convRings = 7;
      for (let i = 0; i < convRings; i++) {
        const p = 1 - ((elapsed * (0.3 + convNorm * 0.35) + i / convRings) % 1);
        const r = Math.max(4, p * maxR);
        const alpha = (1 - Math.abs(p - 0.35)) * (0.22 + convNorm * 0.65);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(34, 211, 238, ${Math.max(0.05, alpha).toFixed(3)})`;
        ctx.lineWidth = 1.4 + convNorm * 0.9;
        ctx.stroke();
      }

      // Central Attractor Core
      const coreR = 8 + convNorm * 14;
      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, coreR * 2.2);
      grad.addColorStop(0, 'rgba(34, 211, 238, 0.95)');
      grad.addColorStop(0.5, 'rgba(34, 211, 238, 0.25)');
      grad.addColorStop(1, 'rgba(7, 10, 16, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Legend Top-Left
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#22d3ee';
      ctx.fillText(`← CONVERGING (SYNTROPY): ${syntropy.convergingGain.toFixed(0)}%`, 14, 18);
      ctx.fillStyle = '#fb7185';
      ctx.fillText(`→ DIVERGING (ENTROPY):   ${syntropy.retardedDivergence.toFixed(0)}%`, 14, 33);

      // Right 32%: Porta/Guzik Time-Irreversibility Vector Compass & DFA α1 Readiness Gauge
      const sepX = fieldW;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      ctx.moveTo(sepX, 14);
      ctx.lineTo(sepX, height - 14);
      ctx.stroke();

      const rightCx = sepX + (width - sepX) * 0.5;
      const rightCy = height * 0.5;
      const compassR = Math.min((width - sepX) * 0.36, height * 0.34);

      ctx.beginPath();
      ctx.arc(rightCx, rightCy, compassR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Crosshairs inside asymmetry compass (50%, 50% = time-symmetric center)
      ctx.beginPath();
      ctx.moveTo(rightCx - compassR, rightCy);
      ctx.lineTo(rightCx + compassR, rightCy);
      ctx.moveTo(rightCx, rightCy - compassR);
      ctx.lineTo(rightCx, rightCy + compassR);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.stroke();

      // Plot Porta (X) & Guzik (Y) vector from center (50, 50)
      const dx = Math.max(-1, Math.min(1, ((portaIndex || 50) - 50) / 18));
      const dy = Math.max(-1, Math.min(1, ((guzikIndex || 50) - 50) / 18));
      const px = rightCx + dx * compassR * 0.85;
      const py = rightCy - dy * compassR * 0.85;

      ctx.beginPath();
      ctx.moveTo(rightCx, rightCy);
      ctx.lineTo(px, py);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fill();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('TIME ASYMMETRY', rightCx, 18);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(
        `P ${(portaIndex || 50).toFixed(1)}% · G ${(guzikIndex || 50).toFixed(1)}%`,
        rightCx,
        height - 14
      );
    },
    [isDarkMode, syntropy, portaIndex, guzikIndex]
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Syntropy Dual-Wave & Complexity Engine"
      subtitle="Fantappiè Converging vs. Entropic Waves · DFA α1/α2 · Time Irreversibility"
      icon={<Waves size={16} />}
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
      isDarkMode={isDarkMode}
      headerContent={
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-slate-400">
            Net <strong className="tabular-nums" style={{ color: regimeColor }}>
              {syntropy.netNegentropy >= 0 ? '+' : ''}{syntropy.netNegentropy.toFixed(1)}
            </strong>
          </span>
          <span className="text-slate-600">·</span>
          <span style={{ color: regimeColor }} className="font-semibold">
            {syntropy.regime.replace(/_/g, ' ')}
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Dual-Wave Interference & Time-Asymmetry Canvas */}
        <div className="w-full h-64 rounded-xl overflow-hidden border border-slate-800/80">
          <CanvasStage
            onDraw={drawInterference}
            mode="continuous"
            maxFps={35}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Syntropy converging wave versus entropy diverging wave interference visualizer"
          />
        </div>

        {/* Calibrated Telemetry Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label="Syntropy Index"
            value={syntropy.syntropyIndex.toFixed(1)}
            unit="%"
            sublabel={syntropy.regime.replace(/_/g, ' ')}
            accentColor={regimeColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Net Negentropy"
            value={`${syntropy.netNegentropy >= 0 ? '+' : ''}${syntropy.netNegentropy.toFixed(1)}`}
            unit="Δ"
            sublabel="Conv − Diverg"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Lag-1 Mutual Info"
            value={syntropy.predictiveMutualInfo.toFixed(3)}
            unit="nats"
            sublabel="Anticipatory order"
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Sample Entropy"
            value={sampEn > 0 ? sampEn.toFixed(2) : '--'}
            unit="nats"
            sublabel={`Dispersion ${syntropy.entropyDispersion.toFixed(0)}%`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="DFA α1 (Short)"
            value={alpha1 > 0 ? alpha1.toFixed(2) : '--'}
            unit="slope"
            sublabel={`Readiness ${readiness.readinessScore.toFixed(0)}%`}
            accentColor="#34d399"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="DFA α2 (Horizon)"
            value={alpha2 > 0 ? alpha2.toFixed(2) : '--'}
            unit="slope"
            sublabel={`Asym ${syntropy.timeAsymmetryBias.toFixed(1)}%`}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Working Memory Horizon Snapshot Log */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-[11px] font-mono text-slate-400">
            Horizon Snapshots ({snapshots.length} stored locally)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={saveSnapshot}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/25 text-[11px] font-mono transition-colors"
            >
              <BookmarkPlus size={12} />
              <span>Record Snapshot</span>
            </button>
            {snapshots.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={exportSnapshotsCsv}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white text-[11px] font-mono transition-colors"
                >
                  <Download size={12} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={clearSnapshots}
                  className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 transition-colors"
                  title="Clear Snapshots"
                >
                  <Trash2 size={12} />
                </button>
              </>
            )}
          </div>
        </div>

        {snapshots.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {snapshots.slice(0, 3).map(s => (
              <div
                key={s.id}
                className="px-3 py-2 rounded-lg bg-slate-900/60 border border-slate-800/80 flex items-center justify-between text-[11px] font-mono"
              >
                <div>
                  <div className="text-slate-200 font-semibold tabular-nums">
                    Syn {s.syntropyIndex}% · α1 {s.alpha1} / α2 {s.alpha2}
                  </div>
                  <div className="text-slate-500 text-[10px]">
                    {new Date(s.timestamp).toLocaleTimeString()} · {s.regime.replace(/_/g, ' ')}
                  </div>
                </div>
                <span className="text-cyan-400 tabular-nums">
                  {s.netNegentropy >= 0 ? '+' : ''}{s.netNegentropy}
                </span>
              </div>
            ))}
          </div>
        )}

        <DualLensPanel
          classicalTitle="Empirical Nonlinear HRV & Temporal Irreversibility"
          classicalBody="Quantifies physiological complexity across four validated estimators: (1) Lag-1 Gaussian mutual information measuring short-term beat-to-beat predictability, (2) Detrended Fluctuation Analysis (DFA α1 short-range & α2 long-horizon 1/f scaling near 1.0), (3) Sample Entropy measuring stochastic dispersion, and (4) Porta & Guzik indices measuring asymmetry between cardiac acceleration and deceleration runs."
          classicalFormula="I(X_t; X_{t+1}) = -½ ln(1 − r₁²)  ·  1/f Optimal Criticality: α₁ ≈ 1.00  ·  Time Symmetry Center: Porta = Guzik = 50%"
          frontierTitle="Fantappiè & Szent-Györgyi Dual-Wave Syntropy Model"
          frontierBody="Luigi Fantappiè noted that the relativistic wave equation yields both retarded (diverging, entropic) and advanced (converging, syntropic) solutions. Albert Szent-Györgyi and Oschman (2015) proposed that living organisms maintain negentropic organization by coupling biochemical order to converging syntropic attractors—mapped here as the balance between coherent fractal order and entropic dispersion."
          frontierCitation="Fantappiè L (1941) · Di Corpo U & Vannini A · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
