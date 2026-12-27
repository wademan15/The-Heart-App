import React from 'react';
import {
  Bookmark,
  Download,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  Wind
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { RQA_SURROGATE_COUNT, type RqaResult, type RqaSettings, type SurrogateResult } from '../../../services/rqaEngine';
import { RECURRENCE_TRAPPING_THRESHOLD, type RecurrenceEnrichment, type RecurrenceHardwareBaseline, type RecurrenceQualityState } from '../../../services/recurrenceDsp';
import { readableInk } from '../../../services/themeRuntime';
import { useCoarsePointer } from '../../../hooks/useCoarsePointer';

export type RecurrenceEmpiricalFilter = 'ALL' | 'DET' | 'LAM';

export interface RecurrenceHoverInfo {
  i: number;
  j: number;
  lagBeats: number;
  rrI: number;
  rrJ: number;
  d: number;
  clsName: string;
}

export interface RecurrenceEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  quality: RecurrenceQualityState;
  statusNotice: { text: string; tone: 'cyan' | 'amber' } | null;
  onDismissStatusNotice: () => void;
  filterMode: RecurrenceEmpiricalFilter;
  onChangeFilterMode: (f: RecurrenceEmpiricalFilter) => void;
  canStartLinkedPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  onBreathLinkToggle: () => void;
  onOpenBreathPacer?: () => void;
  activeBaseline: RecurrenceHardwareBaseline | null;
  sessionBaseline: RecurrenceHardwareBaseline | null;
  onSaveRestBaseline: () => void;
  onClearBaseline: () => void;
  frozenSeries: number[] | null;
  sampledSeriesLen: number;
  onToggleFreeze: () => void;
  showSettings: boolean;
  onToggleSettings: () => void;
  onExportCsv: () => void;
  onExportPng: () => void;
  seriesLen: number;
  result: RqaResult;
  minBeats: number;
  stateBeats: number;
  settings: RqaSettings;
  onUpdateSettings: (patch: Partial<RqaSettings>) => void;
  onResetSettings: () => void;
  showWarmupStrip: boolean;
  warmupStripPct: number;
  stateLabel: string;
  accent: string;
  matrixWrapRef: React.RefObject<HTMLDivElement | null>;
  onPickCell: (e: React.PointerEvent<HTMLDivElement>) => void;
  onClearHover: () => void;
  onMatrixDraw: (frame: CanvasDrawContext) => void;
  hoverInfo: RecurrenceHoverInfo | null;
  baselineMatchesSettings: boolean;
  directProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  modelProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  exploratoryProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  surrogate: SurrogateResult;
  enrichment: RecurrenceEnrichment;
  recDeltaRest: number | null;
  detDeltaRest: number | null;
  lamDeltaRest: number | null;
  zText: string;
  trapText: string;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  onTrendDraw: (frame: CanvasDrawContext) => void;
}

export const RecurrenceEmpiricalBento: React.FC<RecurrenceEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  quality,
  statusNotice,
  onDismissStatusNotice,
  filterMode,
  onChangeFilterMode,
  canStartLinkedPacer,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  onBreathLinkToggle,
  onOpenBreathPacer,
  activeBaseline,
  sessionBaseline,
  onSaveRestBaseline,
  onClearBaseline,
  frozenSeries,
  sampledSeriesLen,
  onToggleFreeze,
  showSettings,
  onToggleSettings,
  onExportCsv,
  onExportPng,
  seriesLen,
  result,
  minBeats,
  stateBeats,
  settings,
  onUpdateSettings,
  onResetSettings,
  showWarmupStrip,
  warmupStripPct,
  stateLabel,
  accent,
  matrixWrapRef,
  onPickCell,
  onClearHover,
  onMatrixDraw,
  hoverInfo,
  baselineMatchesSettings,
  directProv,
  modelProv,
  exploratoryProv,
  surrogate,
  enrichment,
  recDeltaRest,
  detDeltaRest,
  lamDeltaRest,
  zText,
  trapText,
  onTrendPointerMove,
  onTrendPointerLeave,
  onTrendDraw
}) => {
  const panelCls = isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200';
  const isTouch = useCoarsePointer();
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const detAccent = isDarkMode ? '#22d3ee' : '#0e7490';
  const lamAccent = isDarkMode ? '#fbbf24' : '#b45309';
  const detTextCls = isDarkMode ? 'text-cyan-400' : 'text-cyan-700';
  const lamTextCls = isDarkMode ? 'text-amber-400' : 'text-amber-700';
  const bothTextCls = isDarkMode ? 'text-emerald-300' : 'text-emerald-700';
  const diagDotCls = isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600';
  const vertDotCls = isDarkMode ? 'bg-amber-400' : 'bg-amber-600';
  const bothDotCls = isDarkMode ? 'bg-emerald-400' : 'bg-emerald-600';

  const fmt = (v: number, d = 1) => (result.ok ? v.toFixed(d) : '--');
  const fmtDeltaPp = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} pp vs rest`;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/45 bg-amber-950/30 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="font-medium leading-snug break-words min-w-0">
            Signal quality gate active (&gt;20% beat artifacts or rejected epoch) — RQA state label, trend recording, and baseline saves paused until clean NN returns.
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {quality.effectiveArtifactRate > 0 ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {quality.isStale && !quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-slate-700 bg-slate-900/70 text-slate-300' : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span className="leading-snug break-words min-w-0">Beat stream paused (&gt;8 s since last RR interval) — trend &amp; baseline saving suspended.</span>
          <span className="font-mono text-[10px] shrink-0">Stale</span>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            statusNotice.tone === 'amber'
              ? isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
              : isDarkMode
                ? 'border-cyan-500/35 bg-cyan-950/20 text-cyan-200'
                : 'border-cyan-300 bg-cyan-50 text-cyan-900'
          }`}
        >
          <span className="leading-snug break-words min-w-0">{statusNotice.text}</span>
          <button type="button" onClick={onDismissStatusNotice} className="text-[10px] font-mono underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <ActionSegmentedControl<RecurrenceEmpiricalFilter>
            ariaLabel="Recurrence matrix structure filter"
            options={[
              { value: 'ALL', label: 'All Points' },
              { value: 'DET', label: 'Diagonals' },
              { value: 'LAM', label: 'Verticals' }
            ]}
            value={filterMode}
            onChange={onChangeFilterMode}
            accent="cyan"
            isDarkMode={isDarkMode}
          />
        }
        right={
          <>
            {(canStartLinkedPacer || linkedPacerRunning) && (
              <ActionToggleButton
                active={linkedPacerRunning}
                onClick={onBreathLinkToggle}
                icon={linkedPacerRunning ? <Square className="w-3 h-3" /> : <Wind className="w-3.5 h-3.5" />}
                label={
                  linkedPacerRunning
                    ? `${linkedPhaseLabel ?? 'Pacer'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''} · Stop`
                    : 'Pace 6.0/m'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
              />
            )}
            {onOpenBreathPacer && (
              <button type="button" onClick={onOpenBreathPacer} className={`text-[11px] font-medium px-1.5 py-1 hover:underline shrink-0 ${mutedText}`}>
                Breath Studio
              </button>
            )}
            <ActionToggleButton
              active={Boolean(activeBaseline)}
              onClick={onSaveRestBaseline}
              icon={<Bookmark className="w-3.5 h-3.5" />}
              label={activeBaseline ? (sessionBaseline ? 'Update rest (session)' : 'Update rest') : 'Save rest'}
              accent="amber"
              isDarkMode={isDarkMode}
              disabled={!quality.canSaveBaseline}
            />
            {activeBaseline && (
              <ActionToggleButton active={false} onClick={onClearBaseline} icon={<Trash2 className="w-3.5 h-3.5" />} label="Clear rest" accent="rose" isDarkMode={isDarkMode} />
            )}
            <ActionToggleButton
              active={Boolean(frozenSeries)}
              onClick={onToggleFreeze}
              disabled={!frozenSeries && sampledSeriesLen === 0}
              icon={frozenSeries ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={frozenSeries ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton active={showSettings} onClick={onToggleSettings} icon={<SlidersHorizontal className="w-3.5 h-3.5" />} label="Settings" accent="violet" isDarkMode={isDarkMode} />
            <ActionToggleButton active={false} onClick={onExportCsv} disabled={seriesLen === 0} icon={<Download className="w-3.5 h-3.5" />} label="CSV" accent="emerald" isDarkMode={isDarkMode} />
            <ActionToggleButton active={false} onClick={onExportPng} disabled={!result.ok} icon={<ImageIcon className="w-3.5 h-3.5" />} label="PNG" accent="emerald" isDarkMode={isDarkMode} />
          </>
        }
      />

      {showWarmupStrip && (
        <div className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${panelCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={isDarkMode ? 'text-slate-200 font-medium' : 'text-slate-800 font-medium'}>
              {!quality.matrixReady
                ? `Warming up recurrence matrix (${Math.min(result.beats, minBeats)}/${minBeats} clean beats)`
                : quality.windowTooSmallForState
                  ? `Window (${settings.window}b) < surrogate minimum (${stateBeats}b for m=${settings.m}, tau=${settings.tau})`
                  : `Matrix live (${result.n} vectors) — warming up surrogate rank test (${Math.min(result.beats, stateBeats)}/${stateBeats} beats)`}
            </span>
            <span className={`font-mono text-[10px] tabular-nums shrink-0 ${mutedText}`}>{Math.round(warmupStripPct)}%</span>
          </div>
          <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className={`h-full transition-all duration-500 ${isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600'}`} style={{ width: `${Math.max(4, warmupStripPct)}%` }} />
          </div>
        </div>
      )}

      {showSettings && (
        <div className={`rounded-xl border p-3 flex flex-col gap-3 min-w-0 ${panelCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-[11px] font-mono uppercase tracking-wider ${mutedText}`}>RQA parameters</span>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <ActionSegmentedControl<'SD' | 'FIXED_REC'>
                ariaLabel="Threshold mode"
                options={[
                  { value: 'SD', label: 'k * sqrt(m) * SD' },
                  { value: 'FIXED_REC', label: 'Fixed REC' }
                ]}
                value={settings.epsMode}
                onChange={v => onUpdateSettings({ epsMode: v })}
                accent="violet"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton active={false} onClick={onResetSettings} icon={<RotateCcw className="w-3.5 h-3.5" />} label="Kubios defaults" accent="violet" isDarkMode={isDarkMode} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 min-w-0">
            <ActionRangeControl label="Embed m" value={settings.m} min={1} max={16} step={1} valueLabel={`${settings.m}`} onChange={v => onUpdateSettings({ m: v })} accent="violet" isDarkMode={isDarkMode} />
            <ActionRangeControl label="Delay tau" value={settings.tau} min={1} max={6} step={1} valueLabel={`${settings.tau}b`} onChange={v => onUpdateSettings({ tau: v })} accent="violet" isDarkMode={isDarkMode} />
            {settings.epsMode === 'SD' ? (
              <ActionRangeControl label="eps factor k" value={settings.epsFactor} min={0.3} max={2} step={0.1} valueLabel={`${settings.epsFactor.toFixed(1)}`} onChange={v => onUpdateSettings({ epsFactor: v })} accent="violet" isDarkMode={isDarkMode} />
            ) : (
              <ActionRangeControl label="Target REC" value={settings.recTarget} min={1} max={20} step={0.5} valueLabel={`${settings.recTarget}%`} onChange={v => onUpdateSettings({ recTarget: v })} accent="violet" isDarkMode={isDarkMode} />
            )}
            <ActionRangeControl label="Theiler w" value={settings.theiler} min={1} max={20} step={1} valueLabel={`${settings.theiler}b`} onChange={v => onUpdateSettings({ theiler: v })} accent="violet" isDarkMode={isDarkMode} />
            <ActionRangeControl label="Min diag l" value={settings.lmin} min={2} max={10} step={1} valueLabel={`${settings.lmin}b`} onChange={v => onUpdateSettings({ lmin: v })} accent="violet" isDarkMode={isDarkMode} />
            <ActionRangeControl label="Min vert v" value={settings.vmin} min={2} max={10} step={1} valueLabel={`${settings.vmin}b`} onChange={v => onUpdateSettings({ vmin: v })} accent="violet" isDarkMode={isDarkMode} />
            <ActionRangeControl label="Window" value={settings.window} min={100} max={300} step={10} valueLabel={`${settings.window}b`} onChange={v => onUpdateSettings({ window: v })} accent="violet" isDarkMode={isDarkMode} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className={`flex items-center gap-1.5 ${detTextCls}`}><span className={`w-2.5 h-2.5 rounded-xs ${diagDotCls} inline-block shrink-0`} />Diagonal &gt;={settings.lmin}</span>
          <span className={`flex items-center gap-1.5 ${lamTextCls}`}><span className={`w-2.5 h-2.5 rounded-xs ${vertDotCls} inline-block shrink-0`} />Vertical &gt;={settings.vmin}</span>
          <span className={`flex items-center gap-1.5 ${bothTextCls}`}><span className={`w-2.5 h-2.5 rounded-xs ${bothDotCls} inline-block shrink-0`} />Both</span>
          <span className={`flex items-center gap-1.5 ${mutedText}`}><span className="w-2.5 h-2.5 rounded-xs bg-slate-500 inline-block shrink-0" />Isolated</span>
        </div>
        <span style={{ color: readableInk(accent) }} className="font-semibold shrink-0">{stateLabel}</span>
      </div>

      <div
        ref={matrixWrapRef}
        className={`w-full h-72 sm:h-80 rounded-xl border overflow-hidden touch-none cursor-crosshair ${panelCls}`}
        onPointerMove={onPickCell}
        onPointerDown={onPickCell}
        onPointerLeave={e => {
          if (e.pointerType === 'mouse') onClearHover();
        }}
      >
        <CanvasStage mode="continuous" maxFps={60} onDraw={onMatrixDraw} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Recurrence plot of embedded RR intervals" />
      </div>

      <div className={`text-[11px] font-mono min-h-[1.25rem] leading-snug break-words ${mutedText}`}>
        {hoverInfo
          ? `i=${hoverInfo.i + 1}, j=${hoverInfo.j + 1} (lag ${hoverInfo.lagBeats}) · RRi ${hoverInfo.rrI.toFixed(0)} ms, RRj ${hoverInfo.rrJ.toFixed(0)} ms · dist ${hoverInfo.d.toFixed(0)} ${hoverInfo.d <= result.eps ? '<=' : '>'} eps ${result.eps.toFixed(0)} · ${hoverInfo.clsName}`
          : result.ok
            ? `${isTouch ? 'Touch' : 'Hover or tap'} a cell to inspect the embedded vector pair.`
            : ''}
      </div>

      {activeBaseline && !baselineMatchesSettings && (
        <div className={`text-[10px] font-mono ${mutedText}`}>
          Saved resting baseline uses different embedding/threshold settings — deltas hidden until settings match.
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
        <MetricReadout label="Recurrence (REC)" value={fmt(result.rec)} unit={result.ok ? '%' : undefined} provenance={directProv} sublabel={recDeltaRest !== null ? fmtDeltaPp(recDeltaRest) : result.ok ? `eps ${result.eps.toFixed(0)} ms` : `Collecting ${result.beats}/${minBeats}`} isDarkMode={isDarkMode} />
        <MetricReadout label="Determinism (DET)" value={fmt(result.det)} unit={result.ok ? '%' : undefined} provenance={directProv} sublabel={detDeltaRest !== null ? fmtDeltaPp(detDeltaRest) : result.ok ? `Diagonal lines >= ${settings.lmin}` : 'Awaiting matrix'} accentColor={detAccent} isDarkMode={isDarkMode} />
        <MetricReadout label="Laminarity (LAM)" value={fmt(result.lam)} unit={result.ok ? '%' : undefined} provenance={directProv} sublabel={lamDeltaRest !== null ? fmtDeltaPp(lamDeltaRest) : result.ok ? `Vertical lines >= ${settings.vmin}` : 'Awaiting matrix'} accentColor={lamAccent} isDarkMode={isDarkMode} />
        <MetricReadout label="DET vs Surrogate" value={result.ok && surrogate.ok ? zText : '--'} unit={result.ok && surrogate.ok ? 'SD' : undefined} provenance={modelProv} sublabel={result.ok && surrogate.ok ? `p=${surrogate.detP.toFixed(2)} · mean ${surrogate.detMean.toFixed(0)}%` : `Shuffle test (${Math.min(result.beats, stateBeats)}/${stateBeats})`} accentColor={enrichment.surrogateSignificant ? detAccent : undefined} tooltip={`Non-parametric rank test against ${RQA_SURROGATE_COUNT} shuffled copies.`} isDarkMode={isDarkMode} />
        <MetricReadout label="Max line (Lmax)" value={result.ok ? result.lmax : '--'} unit={result.ok ? 'beats' : undefined} provenance={directProv} sublabel={result.ok ? `DIV ${enrichment.divergence.toFixed(3)}` : 'Warming up'} isDarkMode={isDarkMode} />
        <MetricReadout label="Mean line (Lmean)" value={fmt(result.lMean)} unit={result.ok ? 'beats' : undefined} provenance={directProv} sublabel={result.ok ? 'Diagonal length' : 'Warming up'} isDarkMode={isDarkMode} />
        <MetricReadout label="Trapping time (TT)" value={fmt(result.tt)} unit={result.ok ? 'beats' : undefined} provenance={directProv} sublabel={result.ok ? `Vmax ${result.vmax} · trap ${trapText}` : 'Warming up'} isDarkMode={isDarkMode} />
        <MetricReadout label="Line entropy (ENTR)" value={fmt(result.entr, 2)} unit={result.ok ? 'bits' : undefined} provenance={directProv} sublabel={result.ok ? 'Shannon, diagonal' : 'Warming up'} isDarkMode={isDarkMode} />
      </div>

      <div className={`rounded-xl border p-3 flex flex-col gap-3 min-w-0 ${panelCls}`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
          <MetricReadout label="Trapping Index" value={result.ok ? trapText : '--'} provenance={exploratoryProv} sublabel={result.ok ? (enrichment.trappingIndex >= RECURRENCE_TRAPPING_THRESHOLD ? `>= ${RECURRENCE_TRAPPING_THRESHOLD} · dwell-dominated` : `< ${RECURRENCE_TRAPPING_THRESHOLD} · orbit-dominated`) : 'Awaiting matrix'} accentColor={result.ok && enrichment.trappingIndex >= RECURRENCE_TRAPPING_THRESHOLD ? lamAccent : detAccent} isDarkMode={isDarkMode} />
          <MetricReadout label="Divergence (DIV)" value={result.ok ? enrichment.divergence.toFixed(3) : '--'} unit={result.ok ? '1/b' : undefined} provenance={exploratoryProv} sublabel={result.ok ? '1 / Lmax · orbital separation proxy' : 'Awaiting matrix'} isDarkMode={isDarkMode} />
          <MetricReadout label="RQA Ratio (DET/REC)" value={result.ok && enrichment.rqaRatio > 0 ? enrichment.rqaRatio.toFixed(2) : '--'} provenance={exploratoryProv} sublabel={result.ok ? 'Webber-Zbilut transition sensitivity' : 'Awaiting matrix'} isDarkMode={isDarkMode} />
        </div>
        <div className="flex flex-col gap-1 min-w-0">
          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono ${mutedText}`}>
            <span>Laminar Dwell (verticals)</span>
            <span>{result.ok ? `Orbit vs Dwell balance ${(enrichment.diagVertBalance * 100).toFixed(0)}% · threshold 50%` : 'Collecting phase-space trajectories'}</span>
            <span>Limit-Cycle Flow (diagonals)</span>
          </div>
          <div className={`relative h-2 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-400/75 z-10" aria-hidden="true" />
            {result.ok && (
              <div
                className={`h-full transition-all duration-500 ${enrichment.diagVertBalance >= 0.5 ? (isDarkMode ? 'bg-cyan-400/80' : 'bg-cyan-600/80') : isDarkMode ? 'bg-amber-400/80' : 'bg-amber-600/80'}`}
                style={{ width: `${Math.max(4, Math.min(96, enrichment.diagVertBalance * 100))}%` }}
              />
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono min-w-0">
          <span className={mutedText}>5-min trend · refreshed every 5 s</span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className={detTextCls}>DET</span>
            <span className={lamTextCls}>LAM</span>
            <span className={mutedText}>REC (dashed)</span>
          </div>
        </div>
        <div
          className={`w-full h-28 rounded-xl border overflow-hidden cursor-crosshair ${panelCls}`}
          onPointerMove={onTrendPointerMove}
          onPointerLeave={onTrendPointerLeave}
        >
          <CanvasStage mode="continuous" maxFps={60} onDraw={onTrendDraw} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Five-minute trend of determinism, laminarity and recurrence rate" />
        </div>
      </div>

      <DualLensPanel
        laymanTitle="A Visual Quilt of Repeating Heart Patterns"
        laymanBody="Every dot marks two moments when your heartbeat behaved almost identically. Diagonal stripes indicate smooth repeating cycles; vertical blocks show lingering states."
        classicalTitle="Eckmann-Marwan Recurrence Plot (embedded RR)"
        classicalBody={`RR intervals are embedded into ${settings.m}-dimensional vectors (delay tau=${settings.tau}). Diagonal lines >= lmin give DET, Lmean and Lmax; vertical lines >= vmin give LAM and TT.`}
        classicalFormula="R(i,j) = Theta(eps - ||x_i - x_j||) · DET = sum(l P(l)) / sum(R) · LAM = sum(v P(v)) / sum(R)"
        frontierTitle="Temporal Phase Memory Topology"
        frontierBody="Tracking DET, LAM, trapping index, and 1/Lmax divergence relative to a shuffled null distribution reveals transitions between rigid locking, resilient limit-cycle coherence, and unstructured noise."
        frontierCitation="Marwan et al. (2007) Physics Reports 438:237 · Zbilut & Webber (1992) · Tarvainen et al. (2014) Kubios HRV"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
