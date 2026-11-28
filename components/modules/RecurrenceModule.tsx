import React, { useRef } from 'react';
import { Grid } from 'lucide-react';
import { RQAMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

interface RecurrenceModuleProps {
  id: string;
  index: number;
  metrics: RQAMetrics;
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

const STATE_ACCENT: Record<RQAMetrics['state'], string> = {
  PERIODIC: '#22d3ee',
  LAMINAR: '#fbbf24',
  CHAOS: '#f43f5e',
  CALIBRATING: '#94a3b8'
};

/**
 * Recurrence Quantification Analysis (RQA) Matrix Visualizer.
 * Classifies every individual recurrence pixel into:
 * - Identity Diagonal (i === j): Crisp white
 * - Diagonal Deterministic Structures (adjacent along i+1, j+1): Cyan
 * - Vertical / Horizontal Laminar Blocks: Amber
 * - Isolated Chaotic Recurrences: Muted Slate
 */
export const RecurrenceModule: React.FC<RecurrenceModuleProps> = ({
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
  const drawRef = useRef({ metrics, isDarkMode });
  drawRef.current = { metrics, isDarkMode };

  const hasMatrix = !!(metrics.matrix && metrics.matrix.length > 2);

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { metrics: m, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const pad = 16;
    const size = Math.min(width - pad * 2, height - pad * 2);
    const ox = (width - size) / 2;
    const oy = (height - size) / 2;

    // Matrix dark frame
    ctx.fillStyle = dark ? '#05080f' : '#f1f5f9';
    ctx.fillRect(ox, oy, size, size);
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, size, size);

    const mat = m.matrix;
    if (!mat || mat.length < 3) {
      // Animated idle phase-space radar scan while calibrating
      const cx = ox + size / 2;
      const cy = oy + size / 2;
      const maxR = size * 0.42;

      ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.18)' : 'rgba(2, 132, 199, 0.18)';
      [0.33, 0.66, 1.0].forEach(s => {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * s, 0, Math.PI * 2);
        ctx.stroke();
      });

      const angle = elapsed * 1.4;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * maxR, cy + Math.sin(angle) * maxR);
      ctx.stroke();

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('CALIBRATING RQA MATRIX (≥32 BEATS)', cx, oy + size - 10);
      ctx.textAlign = 'left';
      return;
    }

    const n = mat.length;
    const cell = size / n;

    // Render pixel-level structural classification (origin at bottom-left, standard Eckmann convention)
    for (let i = 0; i < n; i++) {
      const row = mat[i];
      if (!row) continue;
      for (let j = 0; j < n; j++) {
        if (row[j] !== 1) continue;

        const px = ox + i * cell;
        const py = oy + (n - 1 - j) * cell;

        if (i === j) {
          ctx.fillStyle = dark ? 'rgba(248, 250, 252, 0.85)' : 'rgba(15, 23, 42, 0.75)';
        } else {
          const diagNeighbor =
            (i > 0 && j > 0 && mat[i - 1]?.[j - 1] === 1) ||
            (i < n - 1 && j < n - 1 && mat[i + 1]?.[j + 1] === 1);
          const orthoNeighbor =
            (i > 0 && mat[i - 1]?.[j] === 1) ||
            (i < n - 1 && mat[i + 1]?.[j] === 1) ||
            (j > 0 && mat[i]?.[j - 1] === 1) ||
            (j < n - 1 && mat[i]?.[j + 1] === 1);

          if (diagNeighbor) {
            ctx.fillStyle = '#22d3ee'; // Deterministic diagonal structure
          } else if (orthoNeighbor) {
            ctx.fillStyle = '#fbbf24'; // Laminar vertical/horizontal trap
          } else {
            ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.5)'; // Isolated chaotic point
          }
        }

        ctx.fillRect(px, py, Math.max(1.2, cell - 0.3), Math.max(1.2, cell - 0.3));
      }
    }
  };

  const accent = STATE_ACCENT[metrics.state] || '#22d3ee';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Recurrence Quantification (RQA)"
      subtitle={`Phase-Space Return Matrix · ${metrics.state}`}
      icon={<Grid className="w-4 h-4 text-cyan-400" />}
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
        {/* Pixel Classification Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-cyan-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400 inline-block" /> Diagonal (DET)
            </span>
            <span className="flex items-center gap-1.5 text-amber-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" /> Laminar Block
            </span>
            <span className="flex items-center gap-1.5 text-slate-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 inline-block" /> Isolated
            </span>
          </div>
          <span style={{ color: accent }} className="font-semibold">
            {metrics.state}
          </span>
        </div>

        {/* Retina RQA Matrix Viewport */}
        <div
          className={`w-full h-60 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={hasMatrix ? 'ondemand' : 'continuous'}
            maxFps={24}
            redrawKey={`${metrics.rec.toFixed(1)}-${metrics.det.toFixed(1)}-${metrics.lmax}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Recurrence quantification matrix colored by diagonal determinism and laminar blocks"
          />
        </div>

        {/* 4 RQA Standard Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Recurrence (REC)"
            value={metrics.rec.toFixed(1)}
            unit="%"
            sublabel="State-revisit density"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Determinism (DET)"
            value={metrics.det.toFixed(1)}
            unit="%"
            sublabel="Diagonal line ratio"
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Max Line (LMAX)"
            value={metrics.lmax}
            unit="beats"
            sublabel="Attractor stability"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Line Entropy (ENTR)"
            value={metrics.entr.toFixed(2)}
            unit="bits"
            sublabel="Diagonal complexity"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Eckmann-Marwan Recurrence Plot"
          classicalBody="Maps every pair of beat states (i, j) that revisit the same neighborhood within threshold ε. Long parallel cyan diagonals quantify deterministic periodic stability (DET, LMAX), amber vertical/horizontal blocks indicate laminar freezing (sympathetic lock), and scattered dots indicate stochastic irregularity."
          classicalFormula="R(i,j) = Θ(ε − ‖xᵢ − xⱼ‖)   |   DET = Σ l·P(l) / Σ R(i,j)"
          frontierTitle="Temporal Phase Memory Topology"
          frontierBody="Recurrence diagonals reveal self-similar echoes of past autonomic states returning across time, visually exposing transitions between rigid laminar locking and resilient periodic coherence."
          frontierCitation="Marwan et al. (2007) Physics Reports — Recurrence Plots for Complex Systems"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
