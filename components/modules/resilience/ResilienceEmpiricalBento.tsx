import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Download,
  NotebookPen,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  Wind,
  X
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { DdfaThresholdStrip, DistEntropyComplexityStrip } from '../research/Frontier2026Strips';
import {
  RESILIENCE_MIN_BEATS,
  RESILIENCE_MIN_MATCHES,
  RESILIENCE_SURROGATES
} from '../../../services/complexity';
import {
  RESILIENCE_MIN_BAND_N,
  formatCimvaRisk,
  formatCriticalityRegime,
  type ResilienceAnchorRecord,
  type ResilienceBreathContext,
  type ResilienceDisplayState,
  type ResilienceLens,
  type ResilienceLogRecord,
  type ResiliencePersonalBand,
  type ResiliencePersistenceGuardResult,
  type ResilienceQualityState,
  type ResilienceViewMode,
  type StoredResilience
} from '../../../services/resilienceDsp';
import type {
  AdvancedComplexityMetrics,
  CimvaCsdMetrics,
  DdfaMetrics,
  DistEntropyMetrics
} from '../../../types';
import type { CimvaPersonalBaseline } from '../../../services/criticalityCimva';

export interface ResilienceEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isIntuitive: boolean;
  lens: ResilienceLens;
  isConnected?: boolean;
  isSimulating?: boolean;
  hardwarePersistable: boolean;
  display: ResilienceDisplayState;
  quality: ResilienceQualityState;
  statusColor: string;
  validCount: number;
  ciText: string;
  persistenceText: string;
  scale1: number;
  scale5: number;
  deltaCi: number | null;
  zScore: number | null;
  personalBand: ResiliencePersonalBand | null;
  directProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  modelProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  breathCtx: ResilienceBreathContext;
  canDrivePacer: boolean;
  onToggleRecoveryPacer: () => void;
  onOpenBreathPacer?: () => void;
  statusNotice: { text: string; tone: 'emerald' | 'amber' } | null;
  onDismissStatusNotice: () => void;
  viewMode: ResilienceViewMode;
  onChangeViewMode: (vm: ResilienceViewMode) => void;
  activeAnchor: ResilienceAnchorRecord | null;
  anchorCanSet: boolean;
  onToggleAnchor: () => void;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  swayOn: boolean;
  onToggleSway: () => void;
  stageContainerHeight: string;
  onStagePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStagePointerLeave: () => void;
  onDraw: (frame: CanvasDrawContext) => void;
  stageHover: { label: string } | null;
  qualityLine: string;
  advancedComplexity?: AdvancedComplexityMetrics;
  preparedFuzzy: { ready: boolean; area1to5: number; area6to20: number; hasScale6Plus: boolean };
  pd2Valid: boolean;
  betaValid: boolean;
  cimvaCsd?: CimvaCsdMetrics;
  cimvaRiskColorCls: string;
  cimvaCaptureAllowed: boolean;
  cimvaBaseline?: CimvaPersonalBaseline | null;
  onCaptureCimvaBaseline?: () => void;
  onClearCimvaBaseline?: () => void;
  ddfa?: DdfaMetrics;
  distEntropy?: DistEntropyMetrics;
  sampEn?: number;
  stored: StoredResilience;
  trendHover: ResilienceLogRecord | null;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  onTrendDraw: (frame: CanvasDrawContext) => void;
  justLogged: boolean;
  onLogSnapshot: () => void;
  canLogToMemory: boolean;
  persistenceGuard: ResiliencePersistenceGuardResult;
  onExportCsv: () => void;
  confirmClear: boolean;
  onClearLog: () => void;
  copy: Record<string, string>;
}

export const ResilienceEmpiricalBento: React.FC<ResilienceEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isIntuitive,
  lens,
  isConnected,
  isSimulating,
  hardwarePersistable,
  display,
  quality,
  statusColor,
  validCount,
  ciText,
  persistenceText,
  scale1,
  scale5,
  deltaCi,
  zScore,
  personalBand,
  directProvenance,
  modelProvenance,
  breathCtx,
  canDrivePacer,
  onToggleRecoveryPacer,
  onOpenBreathPacer,
  statusNotice,
  onDismissStatusNotice,
  viewMode,
  onChangeViewMode,
  activeAnchor,
  anchorCanSet,
  onToggleAnchor,
  isFrozen,
  onToggleFreeze,
  swayOn,
  onToggleSway,
  stageContainerHeight,
  onStagePointerMove,
  onStagePointerLeave,
  onDraw,
  stageHover,
  qualityLine,
  advancedComplexity,
  preparedFuzzy,
  pd2Valid,
  betaValid,
  cimvaCsd,
  cimvaRiskColorCls,
  cimvaCaptureAllowed,
  cimvaBaseline,
  onCaptureCimvaBaseline,
  onClearCimvaBaseline,
  ddfa,
  distEntropy,
  sampEn,
  stored,
  trendHover,
  onTrendPointerMove,
  onTrendPointerLeave,
  onTrendDraw,
  justLogged,
  onLogSnapshot,
  canLogToMemory,
  persistenceGuard,
  onExportCsv,
  confirmClear,
  onClearLog,
  copy
}) => {
  const headingCls = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const subtleCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const mutedCls = isDarkMode ? 'text-slate-500' : 'text-slate-500';
  const cardSurfaceCls = isDarkMode
    ? 'bg-slate-900/50 border-slate-800/90'
    : 'bg-slate-50 border-slate-200';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="font-medium leading-snug break-words">
              Signal quality gate active (&gt;20% beat artifacts or epoch rejected) — RCMSE smoothing, auto-logging, and baseline capture paused until clean NN intervals return.
            </span>
          </div>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {quality.effectiveArtifactPct > 0 ? `${quality.effectiveArtifactPct.toFixed(0)}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {quality.warmupStage !== 'READY' && (
        <div
          className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${
            isDarkMode ? 'bg-slate-900/45 border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium leading-snug break-words ${headingCls}`}>
              {quality.warmupStage === 'WAITING'
                ? 'Waiting for fresh RR intervals...'
                : quality.warmupStage === 'COLLECTING'
                  ? `Warming up RCMSE window (${display.beats}/${RESILIENCE_MIN_BEATS} clean beats needed)`
                  : `Defining coarse-grained scales (${validCount}/5 valid; CI withheld until all 5 pass >= ${RESILIENCE_MIN_MATCHES} matches)`}
            </span>
            <span className={`font-mono text-[10px] tabular-nums shrink-0 ${subtleCls}`}>
              {quality.warmupPct}%
            </span>
          </div>
          <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-teal-500 transition-all duration-500"
              style={{ width: `${Math.max(quality.warmupStage === 'WAITING' ? 0 : 4, quality.warmupPct)}%` }}
            />
          </div>
        </div>
      )}

      <div className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${cardSurfaceCls}`}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] shrink-0">
            <ShieldCheck
              className={`w-3.5 h-3.5 ${
                hardwarePersistable
                  ? isDarkMode
                    ? 'text-emerald-400'
                    : 'text-emerald-700'
                  : isDarkMode
                    ? 'text-amber-400'
                    : 'text-amber-700'
              }`}
            />
            <span className={headingCls}>
              {hardwarePersistable
                ? 'Live Hardware · Persistence Active'
                : isSimulating
                  ? 'Simulator Model · Storage Protected'
                  : 'Standby · Connect Hardware to Persist'}
            </span>
          </span>
          {breathCtx.source !== 'NONE' && (
            <span className={`font-mono text-[10px] leading-snug break-words ${subtleCls}`}>
              ·{' '}
              {breathCtx.isPaced
                ? `Central Pacer: ${breathCtx.phaseLabel ?? 'Active'}${breathCtx.rateBpm ? ` · ${breathCtx.rateBpm.toFixed(1)}/min` : ''}`
                : `Chest ACC Resp: ${breathCtx.rateBpm?.toFixed(1) ?? '--'}/min`}
            </span>
          )}
        </div>
        {(canDrivePacer || onOpenBreathPacer) && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {canDrivePacer && (
              <button
                type="button"
                onClick={onToggleRecoveryPacer}
                className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  breathCtx.isPaced
                    ? isDarkMode
                      ? 'border-violet-500/50 bg-violet-500/15 text-violet-300'
                      : 'border-violet-400 bg-violet-50 text-violet-800'
                    : isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                }`}
              >
                {breathCtx.isPaced ? <Square className="w-2.5 h-2.5" /> : <Wind className="w-3 h-3" />}
                <span>{breathCtx.isPaced ? 'Stop Pacer' : 'Pace 6.0/m'}</span>
              </button>
            )}
            {onOpenBreathPacer && (
              <button
                type="button"
                onClick={onOpenBreathPacer}
                className={`text-[10px] font-medium hover:underline whitespace-nowrap shrink-0 ${subtleCls}`}
              >
                Breath Studio
              </button>
            )}
          </div>
        )}
      </div>

      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            statusNotice.tone === 'emerald'
              ? isDarkMode
                ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="leading-snug break-words">{statusNotice.text}</span>
          <button type="button" onClick={onDismissStatusNotice} className="text-[10px] font-mono underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <ActionSegmentedControl<ResilienceViewMode>
            ariaLabel="Resilience stage layout"
            options={[
              { value: 'SPLIT', label: copy.viewSplit },
              { value: 'FUZZY_CSD', label: copy.viewFuzzy },
              { value: 'CURVE', label: copy.viewCurve },
              { value: 'CANOPY', label: copy.viewCanopy }
            ]}
            value={viewMode}
            onChange={onChangeViewMode}
            accent="emerald"
            isDarkMode={isDarkMode}
          />
        }
        right={
          <>
            <ActionToggleButton
              active={Boolean(activeAnchor)}
              onClick={onToggleAnchor}
              icon={activeAnchor ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
              label={
                activeAnchor
                  ? activeAnchor.ephemeral
                    ? 'Clear Session Ref'
                    : 'Clear Anchor'
                  : hardwarePersistable
                    ? 'Anchor'
                    : 'Session Ref'
              }
              accent="amber"
              isDarkMode={isDarkMode}
              disabled={!activeAnchor && !anchorCanSet}
            />
            <ActionToggleButton
              active={isFrozen}
              onClick={onToggleFreeze}
              icon={isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={isFrozen ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={swayOn}
              onClick={onToggleSway}
              icon={<Wind className="w-3.5 h-3.5" />}
              label="Sway"
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          </>
        }
      />

      <div
        className={`w-full ${stageContainerHeight} rounded-xl border overflow-hidden cursor-crosshair ${
          isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
        }`}
        onPointerMove={onStagePointerMove}
        onPointerLeave={onStagePointerLeave}
      >
        <CanvasStage
          mode="continuous"
          maxFps={60}
          onDraw={onDraw}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Multiscale Fuzzy Entropy, CIMVA Critical Slowing Down, and RCMSE resilience canopy"
        />
      </div>

      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono min-w-0 ${subtleCls}`}>
        {stageHover ? (
          <span className={`font-semibold leading-snug break-words ${headingCls}`}>{stageHover.label}</span>
        ) : viewMode === 'FUZZY_CSD' ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-teal-400" />
              Short scales (tau 1-5)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-sky-400" />
              Long scales (tau 6-20)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 border-t border-dashed border-amber-400" />
              CSD warn (AC1 0.85)
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5" style={{ background: statusColor }} /> Live
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 border-t border-dashed border-slate-400" />
              Shuffled surrogates (n={display.surrogateCount || RESILIENCE_SURROGATES}, min-max)
            </span>
            {activeAnchor && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 border-t border-dashed border-amber-400" />
                {activeAnchor.ephemeral ? 'Session ref (in-memory)' : 'Anchor'}
              </span>
            )}
          </>
        )}
        <span className="ml-auto tabular-nums break-words">{qualityLine}</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <MetricReadout
          label={copy.ci}
          value={ciText}
          provenance={directProvenance}
          sublabel={
            display.ci === null || !quality.isSignalFresh
              ? `${validCount}/5 scales defined`
              : deltaCi !== null
                ? `${deltaCi >= 0 ? '+' : ''}${deltaCi.toFixed(2)} vs anchor`
                : zScore !== null
                  ? `z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs your log`
                  : copy.ciSub
          }
          tooltip="Sum of Refined Composite Sample Entropy across scales 1..5. Shown only when every scale meets minimum match counts."
          accentColor={statusColor}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.fine}
          value={quality.isSignalFresh && display.valid[0] ? scale1.toFixed(2) : '--'}
          provenance={directProvenance}
          sublabel={quality.isSignalFresh && display.valid[0] ? copy.fineSub : 'Needs more beats'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.coarse}
          value={quality.isSignalFresh && display.valid[4] ? scale5.toFixed(2) : '--'}
          provenance={directProvenance}
          sublabel={quality.isSignalFresh && display.valid[4] ? copy.coarseSub : 'Needs more beats'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.margin}
          value={persistenceText}
          provenance={modelProvenance}
          sublabel={
            display.persistence === null || !quality.isSignalFresh
              ? display.ci === null
                ? 'Needs all 5 scales'
                : 'Needs more beats'
              : `${copy.marginSub} · ${display.persistenceSig ? 'p <= 0.05' : 'n.s.'}`
          }
          tooltip="Least-squares slope advantage of RCMSE across scales 1 to 5 vs the shuffled surrogate ensemble."
          accentColor={
            display.persistenceSig && (display.persistence ?? 0) > 0 && quality.isSignalFresh
              ? isDarkMode
                ? '#2dd4bf'
                : '#0f766e'
              : undefined
          }
          isDarkMode={isDarkMode}
        />
      </div>

      {(advancedComplexity?.ready || cimvaCsd?.ready) && (
        <div className="flex flex-col gap-2.5 min-w-0">
          {advancedComplexity?.fatTailBurstFlag && (
            <div
              className={`rounded-lg border px-3 py-1.5 text-[11px] leading-snug break-words ${
                isDarkMode
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <strong>Hayano Fat-Tail Burst Detected (lambda25s = {advancedComplexity.nonGaussianityLambda25.toFixed(2)}):</strong>{' '}
              Leptokurtic intermittent heart-rate surges detected — non-Gaussian bursts increase sympathetic stress load.
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
            <MetricReadout
              label={copy.fuzzyCard}
              value={
                preparedFuzzy.ready
                  ? `${preparedFuzzy.area1to5.toFixed(1)} / ${preparedFuzzy.hasScale6Plus ? preparedFuzzy.area6to20.toFixed(1) : '--'}`
                  : '--'
              }
              provenance={directProvenance}
              sublabel={copy.fuzzySub}
              accentColor={isDarkMode ? '#2dd4bf' : '#0f766e'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.pd2Card}
              value={pd2Valid ? advancedComplexity!.pd2Median.toFixed(2) : '--'}
              provenance={modelProvenance}
              sublabel={
                pd2Valid
                  ? `range ${advancedComplexity!.pd2Min.toFixed(1)}-${advancedComplexity!.pd2Max.toFixed(1)}`
                  : copy.pd2Sub
              }
              accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.lambdaCard}
              value={advancedComplexity?.ready ? advancedComplexity.nonGaussianityLambda25.toFixed(2) : '--'}
              provenance={modelProvenance}
              sublabel={
                advancedComplexity?.ready
                  ? advancedComplexity.fatTailBurstFlag
                    ? copy.lambdaSubBurst
                    : copy.lambdaSubCalm
                  : 'calibrating'
              }
              accentColor={
                advancedComplexity?.fatTailBurstFlag
                  ? isDarkMode
                    ? '#fbbf24'
                    : '#b45309'
                  : isDarkMode
                    ? '#94a3b8'
                    : '#64748b'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.betaCard}
              value={betaValid ? advancedComplexity!.spectralSlopeBeta.toFixed(2) : '--'}
              provenance={modelProvenance}
              sublabel={formatCriticalityRegime(advancedComplexity?.criticalityRegime, lens)}
              accentColor={
                advancedComplexity?.criticalityRegime === 'PINK_CRITICAL'
                  ? isDarkMode
                    ? '#2dd4bf'
                    : '#0f766e'
                  : advancedComplexity?.criticalityRegime === 'BROWN_RIGID'
                    ? isDarkMode
                      ? '#fbbf24'
                      : '#b45309'
                    : isDarkMode
                      ? '#a78bfa'
                      : '#7c3aed'
              }
              isDarkMode={isDarkMode}
            />
          </div>

          {cimvaCsd && (
            <div className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${cardSurfaceCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
                <span className={`font-semibold leading-snug break-words min-w-0 ${headingCls}`}>
                  {copy.cimvaPanelTitle} ·{' '}
                  <span className={cimvaRiskColorCls}>{formatCimvaRisk(cimvaCsd.csdRiskLevel, lens)}</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onCaptureCimvaBaseline && (
                    <button
                      type="button"
                      disabled={!cimvaCaptureAllowed}
                      onClick={() => {
                        if (cimvaCaptureAllowed) onCaptureCimvaBaseline();
                      }}
                      className={`px-2 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        isDarkMode
                          ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-teal-500/60'
                          : 'bg-white border-slate-300 text-slate-700 hover:border-teal-500'
                      }`}
                    >
                      {!hardwarePersistable
                        ? 'Live Sensor Required'
                        : cimvaBaseline
                          ? 'Update CIMVA Baseline'
                          : 'Capture CIMVA Baseline'}
                    </button>
                  )}
                  {cimvaBaseline && onClearCimvaBaseline && (
                    <button
                      type="button"
                      onClick={onClearCimvaBaseline}
                      className={`px-2 py-0.5 rounded border text-[10px] whitespace-nowrap shrink-0 transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-400 hover:text-rose-400'
                          : 'border-slate-300 text-slate-600 hover:text-rose-700'
                      }`}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums min-w-0">
                <div className="min-w-0">
                  <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>{copy.lag1Label}</span>
                  <span className={`font-semibold break-words ${headingCls}`}>
                    {cimvaCsd.ready ? cimvaCsd.lag1Autocorr.toFixed(2) : '--'}
                    {cimvaCsd.personalAcDeltaPct !== null
                      ? ` (${cimvaCsd.personalAcDeltaPct >= 0 ? '+' : ''}${cimvaCsd.personalAcDeltaPct.toFixed(0)}%)`
                      : ''}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>{copy.varSkewLabel}</span>
                  <span className={`font-semibold break-words ${headingCls}`}>
                    {cimvaCsd.ready
                      ? `${cimvaCsd.varianceShiftPct >= 0 ? '+' : ''}${cimvaCsd.varianceShiftPct.toFixed(0)}% · ${cimvaCsd.skewnessShift.toFixed(2)}`
                      : '--'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>{copy.flickerLabel}</span>
                  <span className={`font-semibold break-words ${headingCls}`}>
                    {cimvaCsd.ready ? cimvaCsd.flickeringIndex.toFixed(2) : '--'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>{copy.weberLabel}</span>
                  <span
                    className={`font-semibold break-words ${
                      cimvaCsd.ready
                        ? cimvaCsd.weberFastRecovery
                          ? isDarkMode
                            ? 'text-teal-400'
                            : 'text-teal-700'
                          : isDarkMode
                            ? 'text-amber-400'
                            : 'text-amber-700'
                        : subtleCls
                    }`}
                  >
                    {cimvaCsd.ready ? (cimvaCsd.weberFastRecovery ? copy.weberFast : copy.weberSlow) : '--'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {(ddfa || distEntropy) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 min-w-0">
          <DdfaThresholdStrip ddfa={ddfa} isDarkMode={isDarkMode} />
          <DistEntropyComplexityStrip
            distEntropy={distEntropy}
            sampEn={
              Number.isFinite(sampEn) && (sampEn ?? 0) > 0
                ? (sampEn ?? 0)
                : display.valid[0] && Number.isFinite(display.entropy[0]) && display.entropy[0] > 0
                  ? display.entropy[0]
                  : 0
            }
            isDarkMode={isDarkMode}
          />
        </div>
      )}

      <div
        className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${
          isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 justify-between min-w-0">
          <div className={`text-[11px] font-medium min-w-0 leading-snug break-words ${headingCls}`}>
            {isIntuitive ? 'Your history' : 'Saved CI trend'}
            <span className={`ml-2 font-mono text-[10px] ${subtleCls}`}>
              {trendHover
                ? `${new Date(trendHover.ts).toLocaleDateString()} ${new Date(trendHover.ts).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })} · CI ${trendHover.ci.toFixed(2)}${
                    trendHover.persistence !== null
                      ? ` · slope ${trendHover.persistence >= 0 ? '+' : ''}${trendHover.persistence.toFixed(2)}`
                      : ''
                  } · ${trendHover.beats} beats`
                : personalBand
                  ? `band = mean +/-1 SD (${personalBand.mean.toFixed(2)} +/- ${personalBand.sd.toFixed(2)}, n=${personalBand.n})`
                  : `usual-range band appears after ${RESILIENCE_MIN_BAND_N} snapshots (${stored.log.length} so far)`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <ActionToggleButton
              active={justLogged}
              onClick={onLogSnapshot}
              icon={justLogged ? <Check className="w-3.5 h-3.5" /> : <NotebookPen className="w-3.5 h-3.5" />}
              label={justLogged ? 'Logged' : canLogToMemory ? 'Log to Memory' : 'Log Snapshot'}
              accent="emerald"
              isDarkMode={isDarkMode}
              disabled={!persistenceGuard.allowed}
            />
            {stored.log.length > 0 && (
              <ActionToggleButton
                active={false}
                onClick={onExportCsv}
                icon={<Download className="w-3.5 h-3.5" />}
                label="CSV"
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            )}
            <ActionToggleButton
              active={confirmClear}
              onClick={onClearLog}
              icon={<Trash2 className="w-3.5 h-3.5" />}
              label={confirmClear ? 'Confirm Clear' : `Clear Log (${stored.log.length})`}
              accent="rose"
              isDarkMode={isDarkMode}
              disabled={stored.log.length === 0}
            />
          </div>
        </div>
        <div
          className="w-full h-16 cursor-crosshair"
          onPointerMove={onTrendPointerMove}
          onPointerLeave={onTrendPointerLeave}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${stored.log.length}-${stored.log[0]?.ts ?? 0}-${display.computedAt}-${
              activeAnchor ? `${activeAnchor.ts}-${activeAnchor.ephemeral ? 'e' : 'p'}` : 'none'
            }-${isDarkMode}-${statusColor}-${quality.isSignalFresh}-${trendHover?.ts ?? 0}`}
            onDraw={onTrendDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Saved complexity index snapshots with personal baseline band and live value"
          />
        </div>
      </div>

      <DualLensPanel
        laymanTitle="Measuring Deep Adaptability Across Short & Long Time Scales"
        laymanBody="True heart resilience is not a rigid metronome and not random static — it is the ability to stay rich and adaptable whether you look beat-by-beat or zoom out across longer stretches."
        laymanTakeaway="Intuitive cue: A curve that stays elevated above the dashed shuffled band across all 5 zoom levels signals deep, flexible adaptability."
        classicalTitle="Refined Composite MSE (tau 1-5), 20-Scale RC-FuzzyEn, PD2, Hayano lambda25s & CIMVA CSD"
        classicalBody="Refined Composite Multiscale Entropy (RCMSE) pools template matches across all tau start offsets (m=2, r=0.15 SD) and tests against 19 shuffled surrogates to separate true multiscale complexity from uncorrelated noise."
        classicalFormula="RCMSE(tau) = -ln(sum A_k / sum B_k) · FuzzyEn(tau 1..20) · PD2 · lambda25s · 1/f beta ~ -1.0 · CIMVA CSD"
        frontierTitle="Edge-of-Chaos Pink Criticality & Adaptive Fractal Branching"
        frontierBody="Healthy living systems operate near a 1/f pink critical boundary — neither frozen into brown rigidity nor dissolved into white noise."
        frontierCitation="Costa (2002) · Wu (2014) · Chen (2007) · Skinner & Vybiral · Hayano (2011) · Ahmad & Seely (2009) · Weber (2010)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
