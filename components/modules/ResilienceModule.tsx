import React, { useRef, useState } from 'react';
import { Sprout, Bookmark, Pause, Play, X } from 'lucide-react';
import { MSEMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface ResilienceModuleProps {
  id: string;
  index: number;
  mse?: MSEMetrics;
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

type ViewMode = 'SPLIT' | 'CURVE' | 'CANOPY';

/**
 * Multi-Scale Entropy (MSE) & Adaptive Complexity Canopy.
 * Renders BOTH the real 5-scale Costa MSE curve (τ = 1..5) AND the
 * recursive physiological complexity canopy in one unified Retina CanvasStage.
 */
export const ResilienceModule: React.FC<ResilienceModuleProps> = ({
  id,
  index,
  mse,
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
  const [viewMode, setViewMode] = useState<ViewMode>('SPLIT');
  const [baseline, setBaseline] = useState<{ entropy: number[]; ci: number } | null>(null);
  const [frozenMse, setFrozenMse] = useState<MSEMetrics | null>(null);

  const activeMse = frozenMse || mse;
  const scales = activeMse?.scales?.length ? activeMse.scales : [1, 2, 3, 4, 5];
  const entropy = activeMse?.entropy?.length ? activeMse.entropy : [0, 0, 0, 0, 0];
  const complexityIndex = activeMse?.complexityIndex || 0;

  const status =
    complexityIndex >= 5.5
      ? { label: 'High Multi-Scale Resilience', color: '#2dd4bf' }
      : complexityIndex >= 3.0
        ? { label: 'Adaptive Complexity', color: '#38bdf8' }
        : complexityIndex > 0.1
          ? { label: 'Narrow-Scale Rigidity', color: '#fbbf24' }
          : { label: 'Calibrating Scales', color: '#94a3b8' };

  const drawRef = useRef({
    scales,
    entropy,
    complexityIndex,
    status,
    viewMode,
    baseline,
    isFrozen: !!frozenMse,
    isDarkMode
  });
  drawRef.current = {
    scales,
    entropy,
    complexityIndex,
    status,
    viewMode,
    baseline,
    isFrozen: !!frozenMse,
    isDarkMode
  };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const {
      scales: sc,
      entropy: ent,
      complexityIndex: ci,
      status: st,
      viewMode: vm,
      baseline: base,
      isFrozen: frz,
      isDarkMode: dark
    } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padT = 20;
    const padB = 26;
    const splitX = vm === 'SPLIT' ? width * 0.56 : vm === 'CURVE' ? width : 0;

    // --- LEFT PANEL: Real 5-Scale Costa MSE Curve (τ = 1..5) ---
    if (vm !== 'CANOPY') {
      const padL = 34;
      const padR = 16;
      const plotW = Math.max(60, splitX - padL - padR);
      const plotH = height - padT - padB;

      const maxY = 2.4;
      const mapX = (idx: number) => padL + (idx / Math.max(1, sc.length - 1)) * plotW;
      const mapY = (val: number) => padT + plotH - (Math.min(maxY, Math.max(0, val)) / maxY) * plotH;

      // Grid lines
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
      ctx.lineWidth = 1;
      [0.6, 1.2, 1.8, 2.4].forEach(v => {
        const y = mapY(v);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
      });

      // Healthy 1/f pink-noise reference band (sustained SampEn ~ 1.1..1.7 across scales)
      ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.08)' : 'rgba(13, 148, 136, 0.08)';
      ctx.fillRect(padL, mapY(1.75), plotW, mapY(1.05) - mapY(1.75));

      // Optional Baseline Anchor Curve (amber dashed)
      if (base && base.entropy.length === ent.length) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        base.entropy.forEach((v, i) => {
          const x = mapX(i);
          const y = mapY(v);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Area under MSE curve (= Complexity Index)
      const hasData = ent.some(v => v > 0.01);
      if (hasData) {
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, `${st.color}44`);
        grad.addColorStop(1, `${st.color}05`);

        ctx.beginPath();
        ent.forEach((v, i) => {
          const x = mapX(i);
          const y = mapY(v);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.lineTo(mapX(ent.length - 1), padT + plotH);
        ctx.lineTo(padL, padT + plotH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        // MSE Curve Stroke
        ctx.beginPath();
        ent.forEach((v, i) => {
          const x = mapX(i);
          const y = mapY(v);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = st.color;
        ctx.lineWidth = 2.25;
        ctx.stroke();

        // Scale Nodes
        ent.forEach((v, i) => {
          const x = mapX(i);
          const y = mapY(v);
          ctx.beginPath();
          ctx.arc(x, y, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = st.color;
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        });
      } else {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Buffering scales τ1..τ5', padL + plotW / 2, padT + plotH / 2);
      }

      // Left Axis Labels
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('2.4', padL - 5, mapY(2.4) + 3);
      ctx.fillText('1.2', padL - 5, mapY(1.2) + 3);
      ctx.fillText('0.0', padL - 5, padT + plotH);

      ctx.textAlign = 'center';
      sc.forEach((tau, i) => {
        ctx.fillText(`τ${tau}`, mapX(i), height - 7);
      });
      ctx.textAlign = 'left';
      ctx.fillText('Costa MSE Curve (SampEn)', padL + 2, padT - 6);
    }

    if (vm === 'SPLIT') {
      // Subtle divider between chart and fractal canopy
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)';
      ctx.beginPath();
      ctx.moveTo(splitX, padT);
      ctx.lineTo(splitX, height - padB);
      ctx.stroke();
    }

    // --- RIGHT PANEL: Recursive Fractal Complexity Canopy driven by Complexity Index ---
    if (vm !== 'CURVE') {
      const panelW = width - splitX;
      const canopyCenterX = splitX + panelW / 2;
      const baseY = height - 18;
      const normCi = Math.max(0.18, Math.min(1, ci / 8.0));
      const maxDepth = Math.min(6, Math.max(2, Math.round(2 + normCi * 4)));
      const trunkLen = Math.min(height * 0.3, panelW * 0.25) * (0.75 + normCi * 0.3);
      const sway = frz ? 0 : Math.sin(elapsed * 1.1) * 0.045;

      const drawBranch = (x: number, y: number, len: number, angle: number, depth: number) => {
        if (depth <= 0 || len < 3) return;
        const nx = x + Math.sin(angle) * len;
        const ny = y - Math.cos(angle) * len;

        ctx.strokeStyle = depth <= 2 ? st.color : dark ? 'rgba(203, 213, 225, 0.7)' : 'rgba(51, 65, 85, 0.7)';
        ctx.lineWidth = Math.max(0.9, depth * 0.75);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();

        const spread = 0.34 + normCi * 0.18;
        drawBranch(nx, ny, len * 0.72, angle - spread + sway, depth - 1);
        drawBranch(nx, ny, len * 0.72, angle + spread + sway, depth - 1);
      };

      drawBranch(canopyCenterX, baseY, trunkLen, sway * 0.5, maxDepth);

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`Depth ${maxDepth} Canopy`, canopyCenterX, padT - 6);
      ctx.textAlign = 'left';
    }
  };

  const scale1 = entropy[0] || 0;
  const scale5 = entropy[entropy.length - 1] || 0;
  const slopeLabel =
    scale5 >= scale1 * 0.85 && scale1 > 0.1
      ? 'Sustained 1/f Pink'
      : scale1 > 0.1
        ? 'White-Noise Decay'
        : 'Calibrating';

  const toggleBaseline = () => {
    setBaseline(prev => (prev ? null : { entropy: [...entropy], ci: complexityIndex }));
  };

  const toggleFreeze = () => {
    setFrozenMse(prev =>
      prev
        ? null
        : {
            scales: [...scales],
            entropy: [...entropy],
            complexityIndex
          }
    );
  };

  const deltaCi = baseline ? complexityIndex - baseline.ci : null;
  const coachingCue =
    deltaCi !== null
      ? `Complexity Index shifted ${deltaCi >= 0 ? '+' : ''}${deltaCi.toFixed(2)} against your amber baseline curve (${baseline!.ci.toFixed(2)}) — ${deltaCi >= 0.3 ? 'richer multi-scale branching indicates deeper adaptive resilience.' : deltaCi <= -0.3 ? 'narrower area reflects tighter autonomic focus or fatigue.' : 'holding steady with your baseline profile.'}`
      : complexityIndex >= 5.5
        ? `Sustained 1/f complexity across scales τ1–τ5 (CI ${complexityIndex.toFixed(2)}) confirms deep adaptive physiological resilience.`
        : complexityIndex > 0.1
          ? `Multi-scale entropy CI at ${complexityIndex.toFixed(2)} (${slopeLabel.toLowerCase()}) — unhurried breath cycles lift coarse-scale τ5 entropy.`
          : 'Accumulating beat windows across coarse-graining scales τ1 through τ5 to map multi-scale resilience.';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Multi-Scale Entropy & Resilience"
      subtitle={`Costa MSE (τ1–τ5) · ${status.label}${frozenMse ? ' · Frozen' : ''}`}
      icon={<Sprout className="w-4 h-4 text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label="MSE CI"
          value={complexityIndex.toFixed(2)}
          accentColor={status.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix="Resilience"
      coachingAccentColor={status.color}
      haloAccentHex={status.color}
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
            <ActionSegmentedControl<ViewMode>
              ariaLabel="Resilience stage layout"
              options={[
                { value: 'SPLIT', label: 'Split View' },
                { value: 'CURVE', label: 'MSE Curve' },
                { value: 'CANOPY', label: 'Canopy' }
              ]}
              value={viewMode}
              onChange={setViewMode}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={!!baseline}
                onClick={toggleBaseline}
                icon={baseline ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={baseline ? 'Clear Ref' : 'Anchor CI'}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!baseline && complexityIndex <= 0.05}
              />
              <ActionToggleButton
                active={!!frozenMse}
                onClick={toggleFreeze}
                icon={frozenMse ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenMse ? 'Resume' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-52 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={frozenMse ? 'ondemand' : 'continuous'}
            maxFps={24}
            redrawKey={`${viewMode}-${complexityIndex.toFixed(2)}-${baseline ? baseline.ci.toFixed(2) : 'none'}-${!!frozenMse}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="5-scale Costa multiscale entropy curve and fractal resilience canopy"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Complexity Index"
            value={complexityIndex.toFixed(2)}
            sublabel={deltaCi !== null ? `Δ ${deltaCi >= 0 ? '+' : ''}${deltaCi.toFixed(2)} vs ref` : 'Area under τ1..τ5'}
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Fine Scale (τ1)"
            value={scale1.toFixed(2)}
            sublabel="Beat-to-beat SampEn"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Coarse Scale (τ5)"
            value={scale5.toFixed(2)}
            sublabel={slopeLabel}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Costa Multi-Scale Entropy (MSE)"
          classicalBody="Evaluates Sample Entropy across progressively coarse-grained time scales (τ = 1 to 5 beats). Pure white noise shows high entropy at τ1 that collapses rapidly at coarser scales, whereas healthy physiological 1/f complexity sustains rich information across every temporal horizon."
          classicalFormula="CI = Σ_{τ=1..5} SampEn(y^(τ), m=2, r=0.15·σ)"
          frontierTitle="Multi-Scale Adaptive Branching"
          frontierBody="Physiological resilience behaves like a living fractal canopy: the more nested temporal scales maintain active information exchange, the more gracefully the organism absorbs sudden autonomic perturbation."
          frontierCitation="Costa, Goldberger & Peng (2002) Physical Review Letters — Multiscale Entropy"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};

