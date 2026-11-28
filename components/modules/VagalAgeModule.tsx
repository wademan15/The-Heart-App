import React, { useMemo, useRef, useState } from 'react';
import { Sparkles, Minus, Plus } from 'lucide-react';
import { VagalMetrics, VagalVisuals } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';

interface VagalAgeModuleProps {
  id: string;
  index: number;
  metrics: VagalMetrics;
  visuals: VagalVisuals;
  userAge: number;
  setUserAge: (age: number) => void;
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

type InspectorKey = 'AGE' | 'ZSCORE' | 'LN_RMSSD' | null;

// Umetani et al. (1998) JACC normative median ln(RMSSD) trajectory from age 15 to 80
function expectedLnRmssdForAge(age: number): number {
  const clamped = Math.max(15, Math.min(85, age));
  return Math.max(2.3, 4.35 - 0.0235 * clamped);
}

export const VagalAgeModule: React.FC<VagalAgeModuleProps> = ({
  id,
  index,
  metrics,
  userAge,
  setUserAge,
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
  const [selectedMetric, setSelectedMetric] = useState<InspectorKey>(null);

  const ageDelta = Math.round(metrics.physioAge - userAge);
  const lnRmssd = metrics.lnRmssd || (metrics.rmssd > 0 ? Math.log(metrics.rmssd) : 0);

  const statusMeta = useMemo(() => {
    if (metrics.zScore >= 1.0) return { label: 'Above Age Cohort (+1σ)', color: '#2dd4bf' };
    if (metrics.zScore >= -0.5) return { label: 'Within Healthy Norm', color: '#38bdf8' };
    if (metrics.zScore >= -1.5) return { label: 'Below Cohort Median', color: '#fbbf24' };
    return { label: 'Low Vagal Reserve', color: '#f43f5e' };
  }, [metrics.zScore]);

  const drawRef = useRef({ userAge, lnRmssd, physioAge: metrics.physioAge, statusMeta, isDarkMode });
  drawRef.current = { userAge, lnRmssd, physioAge: metrics.physioAge, statusMeta, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { userAge: age, lnRmssd: lnVal, statusMeta: sm, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 36;
    const padR = 16;
    const padT = 18;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const minAge = 15;
    const maxAge = 80;
    const minLn = 2.0;
    const maxLn = 5.0;

    const mapX = (a: number) => padL + ((a - minAge) / (maxAge - minAge)) * plotW;
    const mapY = (ln: number) => padT + plotH - ((ln - minLn) / (maxLn - minLn)) * plotH;

    // Horizontal grid lines
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    [2.5, 3.5, 4.5].forEach(val => {
      const y = mapY(val);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    });

    // ±1 SD normative reference ribbon (SD ≈ 0.42 ln units in Umetani norms)
    ctx.beginPath();
    for (let a = minAge; a <= maxAge; a += 2) {
      const x = mapX(a);
      const y = mapY(Math.min(maxLn, expectedLnRmssdForAge(a) + 0.42));
      if (a === minAge) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let a = maxAge; a >= minAge; a -= 2) {
      const x = mapX(a);
      const y = mapY(Math.max(minLn, expectedLnRmssdForAge(a) - 0.42));
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(2, 132, 199, 0.12)';
    ctx.fill();

    // Normative median line
    ctx.beginPath();
    for (let a = minAge; a <= maxAge; a += 2) {
      const x = mapX(a);
      const y = mapY(expectedLnRmssdForAge(a));
      if (a === minAge) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.7)' : 'rgba(71, 85, 105, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // User crosshair & live marker
    const clampedAge = Math.max(minAge, Math.min(maxAge, age));
    const ux = mapX(clampedAge);
    const expectedY = mapY(expectedLnRmssdForAge(clampedAge));

    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.25)' : 'rgba(15,23,42,0.25)';
    ctx.beginPath();
    ctx.moveTo(ux, padT);
    ctx.lineTo(ux, padT + plotH);
    ctx.stroke();
    ctx.restore();

    if (lnVal > 0.5) {
      const clampedLn = Math.max(minLn, Math.min(maxLn, lnVal));
      const uy = mapY(clampedLn);

      // Vertical deviation stem from expected median
      ctx.strokeStyle = sm.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ux, expectedY);
      ctx.lineTo(ux, uy);
      ctx.stroke();

      // Glowing live marker
      ctx.beginPath();
      ctx.arc(ux, uy, 5, 0, Math.PI * 2);
      ctx.fillStyle = sm.color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Labels
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('4.5', padL - 5, mapY(4.5) + 3);
    ctx.fillText('3.5', padL - 5, mapY(3.5) + 3);
    ctx.fillText('2.5', padL - 5, mapY(2.5) + 3);

    ctx.textAlign = 'center';
    [20, 40, 60, 80].forEach(a => {
      ctx.fillText(`${a}y`, mapX(a), height - 6);
    });
    ctx.textAlign = 'left';
    ctx.fillText('Umetani Normative ln(RMSSD) ± 1σ Band', padL + 4, padT - 5);
  };

  const inspectorText: Record<Exclude<InspectorKey, null>, string> = {
    AGE: `Estimated autonomic bio-age (${Math.round(metrics.physioAge)} yrs) maps your resting ln(RMSSD) onto the Umetani et al. age-regression slope. ${
      ageDelta <= 0
        ? `Currently ${Math.abs(ageDelta)} yrs younger than your chronological age (${userAge} yrs).`
        : `Currently ${ageDelta} yrs older than chronological age — transient fatigue, caffeine, or acute stress shifts this immediately.`
    }`,
    ZSCORE: `Z-Score (${metrics.zScore >= 0 ? '+' : ''}${metrics.zScore.toFixed(2)}σ) measures standard deviations above or below the age-${userAge} population median. Values between −1.0σ and +1.0σ reflect typical resting autonomic distribution.`,
    LN_RMSSD: `Log-transformed RMSSD (${lnRmssd.toFixed(2)} ln ms; raw ${metrics.rmssd.toFixed(1)} ms) corrects the right-skew of raw HRV intervals, producing a linear Gaussian scale suitable for day-to-day longitudinal tracking.`
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Autonomic Bio-Age & Norms"
      subtitle={`Umetani Cohort Regression · ${statusMeta.label}`}
      icon={<Sparkles className="w-4 h-4 text-cyan-400" />}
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
          label="Bio-Age"
          value={metrics.physioAge > 0 ? Math.round(metrics.physioAge) : '--'}
          unit="yr"
          accentColor={statusMeta.color}
        />
      }
      coachingPrefix={statusMeta.label}
      coachingAccentColor={statusMeta.color}
      coachingCue={`ln(RMSSD) is ${lnRmssd.toFixed(2)} compared against the Umetani age-${userAge} reference norm; consistent slow-breathing practice raises resting vagal reserve over weeks.`}
    >
      <div className="flex flex-col gap-4">
        {/* Chronological Age Stepper Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-medium text-slate-400">
            Reference Cohort Age
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setUserAge(Math.max(15, userAge - 1))}
              className={`p-1.5 rounded border transition-colors ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                  : 'bg-slate-100 border-slate-300 text-slate-700'
              }`}
              aria-label="Decrease age"
            >
              <Minus size={12} />
            </button>
            <span className="text-sm font-mono font-semibold tabular-nums w-14 text-center">
              {userAge} yrs
            </span>
            <button
              type="button"
              onClick={() => setUserAge(Math.min(85, userAge + 1))}
              className={`p-1.5 rounded border transition-colors ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                  : 'bg-slate-100 border-slate-300 text-slate-700'
              }`}
              aria-label="Increase age"
            >
              <Plus size={12} />
            </button>
          </div>
        </div>

        {/* Normative Percentile Ribbon Chart */}
        <div
          className={`w-full h-44 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${userAge}-${lnRmssd.toFixed(2)}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Umetani normative ln(RMSSD) age trajectory chart"
          />
        </div>

        {/* Clickable Readout Cards (wired inspector!) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Autonomic Age"
            value={metrics.rmssd > 0 ? Math.round(metrics.physioAge) : '--'}
            unit="yrs"
            sublabel={metrics.rmssd > 0 ? `${ageDelta > 0 ? '+' : ''}${ageDelta}y vs chrono` : 'Awaiting beats'}
            accentColor={statusMeta.color}
            isDarkMode={isDarkMode}
            onClick={() => setSelectedMetric(prev => (prev === 'AGE' ? null : 'AGE'))}
          />
          <MetricReadout
            label="Cohort Z-Score"
            value={metrics.rmssd > 0 ? `${metrics.zScore >= 0 ? '+' : ''}${metrics.zScore.toFixed(2)}` : '--'}
            unit="σ"
            sublabel="Click to inspect"
            accentColor={statusMeta.color}
            isDarkMode={isDarkMode}
            onClick={() => setSelectedMetric(prev => (prev === 'ZSCORE' ? null : 'ZSCORE'))}
          />
          <MetricReadout
            label="ln(RMSSD)"
            value={lnRmssd > 0 ? lnRmssd.toFixed(2) : '--'}
            unit="ln ms"
            sublabel={`RMSSD ${metrics.rmssd.toFixed(1)} ms`}
            isDarkMode={isDarkMode}
            onClick={() => setSelectedMetric(prev => (prev === 'LN_RMSSD' ? null : 'LN_RMSSD'))}
          />
        </div>

        {/* Interactive Metric Inspector Drawer */}
        {selectedMetric && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
              isDarkMode
                ? 'bg-slate-900/90 border-cyan-500/40 text-slate-200'
                : 'bg-cyan-50 border-cyan-200 text-slate-800'
            }`}
          >
            {inspectorText[selectedMetric]}
          </div>
        )}

        <DualLensPanel
          classicalTitle="Age-Normalized Parasympathetic Decline"
          classicalBody="Vagal modulation naturally tapers ~2–3% per decade in population norms (Umetani et al., 1998). Taking the natural log of RMSSD linearizes this relationship so resting parasympathetic vitality can be benchmarked cleanly against your age cohort."
          classicalFormula="Z = [ ln(RMSSD) − μ_age ] / σ_age   (Umetani JACC 1998)"
          frontierTitle="Adaptive Biological Time"
          frontierBody="Chronological age advances linearly, whereas physiological elasticity responds dynamically to vagal training, sleep recovery, and resonant breathing — preserving high-dimensional cardiac responsiveness across decades."
          frontierCitation="Umetani et al. (1998) JACC — 24h HRV Age & Gender Norms"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
