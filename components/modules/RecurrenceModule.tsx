import React, { useMemo, useRef, useState } from 'react';
import { Grid, Pause, Play } from 'lucide-react';
import { RQAMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionRangeControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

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

type RqaFilter = 'ALL' | 'DET' | 'LAM';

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
 * - Diagonal Deterministic Structures (adjacent along i+1, j+1, length >= lMin): Cyan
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
  const [filterMode, setFilterMode] = useState<RqaFilter>('ALL');
  const [minLineLen, setMinLineLen] = useState<number>(2);
  const [frozenMetrics, setFrozenMetrics] = useState<RQAMetrics | null>(null);

  const activeMetrics = frozenMetrics || metrics;
  const hasMatrix = !!(activeMetrics.matrix && activeMetrics.matrix.length > 2);

  // Precompute diagonal run length for each (i, j) so minLineLen genuinely filters deterministic lines
  const diagLenGrid = useMemo(() => {
    const mat = activeMetrics.matrix;
    if (!mat || mat.length < 3) return null;
    const n = mat.length;
    const grid: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j || mat[i]?.[j] !== 1) continue;
        // Start of a diagonal run if predecessor isn't 1
        if (i > 0 && j > 0 && mat[i - 1]?.[j - 1] === 1) continue;
        let len = 0;
        while (i + len < n && j + len < n && i + len !== j + len && mat[i + len]?.[j + len] === 1) {
          len++;
        }
        for (let k = 0; k < len; k++) {
          grid[i + k][j + k] = len;
        }
      }
    }
    return grid;
  }, [activeMetrics.matrix]);

  const drawRef = useRef({ metrics: activeMetrics, diagLenGrid, filterMode, minLineLen, isDarkMode });
  drawRef.current = { metrics: activeMetrics, diagLenGrid, filterMode, minLineLen, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { metrics: m, diagLenGrid: dGrid, filterMode: flt, minLineLen: lMin, isDarkMode: dark } = drawRef.current;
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
          const runLen = dGrid ? dGrid[i][j] : 0;
          const isDet = runLen >= lMin;
          const orthoNeighbor =
            (i > 0 && mat[i - 1]?.[j] === 1) ||
            (i < n - 1 && mat[i + 1]?.[j] === 1) ||
            (j > 0 && mat[i]?.[j - 1] === 1) ||
            (j < n - 1 && mat[i]?.[j + 1] === 1);

          if (isDet) {
            if (flt === 'LAM') continue;
            ctx.fillStyle = '#22d3ee'; // Deterministic diagonal structure >= lMin
          } else if (orthoNeighbor) {
            if (flt === 'DET') continue;
            ctx.fillStyle = '#fbbf24'; // Laminar vertical/horizontal trap
          } else {
            if (flt !== 'ALL') continue;
            ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.5)'; // Isolated chaotic point
          }
        }

        ctx.fillRect(px, py, Math.max(1.2, cell - 0.3), Math.max(1.2, cell - 0.3));
      }
    }
  };

  const accent = STATE_ACCENT[activeMetrics.state] || '#22d3ee';

  const coachingCue =
    activeMetrics.state === 'CALIBRATING'
      ? 'Accumulating at least 32 consecutive RR intervals to construct the phase-space recurrence matrix.'
      : activeMetrics.state === 'PERIODIC'
        ? `Strong cyan diagonals (DET ${activeMetrics.det.toFixed(0)}%, LMAX ${activeMetrics.lmax} beats) show your heart rhythm revisiting coherent periodic trajectories.`
        : activeMetrics.state === 'LAMINAR'
          ? `Amber laminar blocks dominate — the rhythm is pausing in low-variation plateaus; gentle rhythmic breathing restores diagonal flow.`
          : `Scattered isolated recurrences (DET ${activeMetrics.det.toFixed(0)}%) show high beat-to-beat irregularity — slow exhales lengthen deterministic diagonals.`;

  const toggleFreeze = () => {
    setFrozenMetrics(prev =>
      prev
        ? null
        : {
            ...metrics,
            matrix: metrics.matrix ? metrics.matrix.map(r => [...r]) : undefined
          }
    );
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Recurrence Quantification (RQA)"
      subtitle={`Phase-Space Return Matrix · ${activeMetrics.state}${frozenMetrics ? ' · Frozen' : ''}`}
      icon={<Grid className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label="DET"
          value={activeMetrics.det.toFixed(0)}
          unit="%"
          accentColor={accent}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={activeMetrics.state}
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
            <ActionSegmentedControl<RqaFilter>
              ariaLabel="Recurrence matrix structure filter"
              options={[
                { value: 'ALL', label: 'All Points' },
                { value: 'DET', label: 'Diagonals' },
                { value: 'LAM', label: 'Laminar' }
              ]}
              value={filterMode}
              onChange={setFilterMode}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionRangeControl
                label="Min l"
                value={minLineLen}
                min={2}
                max={6}
                step={1}
                valueLabel={`${minLineLen}b`}
                onChange={setMinLineLen}
                accent="cyan"
                isDarkMode={isDarkMode}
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

        {/* Pixel Classification Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-cyan-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400 inline-block" /> Diagonal ≥{minLineLen} (DET)
            </span>
            <span className="flex items-center gap-1.5 text-amber-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" /> Laminar Block
            </span>
            <span className="flex items-center gap-1.5 text-slate-400">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 inline-block" /> Isolated
            </span>
          </div>
          <span style={{ color: accent }} className="font-semibold">
            {activeMetrics.state}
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
            redrawKey={`${activeMetrics.rec.toFixed(1)}-${activeMetrics.det.toFixed(1)}-${activeMetrics.lmax}-${filterMode}-${minLineLen}-${isDarkMode}`}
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
            value={activeMetrics.rec.toFixed(1)}
            unit="%"
            sublabel="State-revisit density"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Determinism (DET)"
            value={activeMetrics.det.toFixed(1)}
            unit="%"
            sublabel="Diagonal line ratio"
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Max Line (LMAX)"
            value={activeMetrics.lmax}
            unit="beats"
            sublabel="Attractor stability"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Line Entropy (ENTR)"
            value={activeMetrics.entr.toFixed(2)}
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

