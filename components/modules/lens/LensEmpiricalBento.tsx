import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Wind,
  X
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { HrCorrectionToggleStrip } from '../research/ResearchTelemetryStrips';
import {
  LENS_ARTIFACT_GATE_RATE,
  LENS_MIN_BEATS,
  LENS_RING_BEATS,
  SEG_ACCEL,
  SEG_ALT,
  SEG_DECEL,
  type HrfMetrics,
  type LensBaselineSnapshot,
  type LensQualityState,
  type LensTrendPoint,
  type LensWindowAnalysis,
  type LensWindowMode
} from '../../../services/lensDsp';
import type { DiagnosticsMetrics } from '../../../types';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';
import { useSteadyHeight } from '../../../hooks/useSteadyHeight';

interface LensEmpiricalBentoProps {
  quality: LensQualityState;
  usingLegacy: boolean;
  snapshot: LensWindowAnalysis;
  m: HrfMetrics;
  pasValue: number;
  deltaPas: number | null;
  statusColor: string;
  statusNotice: { text: string; tone: 'amber' | 'teal' } | null;
  windowMode: LensWindowMode;
  alertGate: number;
  activeBaseline: LensBaselineSnapshot | null;
  baselinePas: number | null;
  isSessionBaseline: boolean;
  frozen: boolean;
  trendCount: number;
  pacerLinkAvailable: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  chestRespBpm?: number;
  hasChestResp: boolean;
  hoveredBeatInfo: { cls: number; deltaMs: number; beatsAgo: number } | null;
  hoveredTrendPoint: LensTrendPoint | null;
  trendSummary: {
    count: number;
    smoothPct: number;
    direction: string;
    meanPas: number;
    minPas: number;
    maxPas: number;
  };
  directProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  exploratoryProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  diagnostics?: DiagnosticsMetrics;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onDismissNotice: () => void;
  onChangeWindowMode: (m: LensWindowMode) => void;
  onChangeAlertGate: (g: number) => void;
  onToggleLinkedPacer: () => void;
  onOpenBreathPacer?: () => void;
  onToggleBaseline: () => void;
  onToggleFreeze: () => void;
  onExportCsv: () => void;
  onDrawRing: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onRingPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onRingPointerLeave: () => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
}

export const LensEmpiricalBento: React.FC<LensEmpiricalBentoProps> = ({
  quality,
  usingLegacy,
  snapshot,
  m,
  pasValue,
  deltaPas,
  statusColor,
  statusNotice,
  windowMode,
  alertGate,
  activeBaseline,
  baselinePas,
  isSessionBaseline,
  frozen,
  trendCount,
  pacerLinkAvailable,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  chestRespBpm,
  hasChestResp,
  hoveredBeatInfo,
  hoveredTrendPoint,
  trendSummary: liveTrendSummary,
  directProvenance,
  exploratoryProvenance,
  diagnostics,
  isDarkMode,
  isHidden,
  isPowered,
  onDismissNotice,
  onChangeWindowMode,
  onChangeAlertGate,
  onToggleLinkedPacer,
  onOpenBreathPacer,
  onToggleBaseline,
  onToggleFreeze,
  onExportCsv,
  onDrawRing,
  onDrawTrend,
  onRingPointerMove,
  onRingPointerLeave,
  onTrendPointerMove,
  onTrendPointerLeave
}) => {
  const chart = useChartColors();
  const trendSummary = useCalmReadout(liveTrendSummary);
  const trendTitle = useSteadyHeight<HTMLDivElement>(hoveredTrendPoint ?? trendSummary);
  const fullHrfReady = quality.calibrated && !usingLegacy;
  const showPas = (v: number, digits = 1) => (quality.calibrated ? v.toFixed(digits) : '--');
  const showFullMetric = (v: number, digits = 1) => (fullHrfReady ? v.toFixed(digits) : '--');
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const cardBg = isDarkMode ? 'heart-bento-card border-slate-800/80' : 'heart-bento-card border-slate-200';
  const stripBg = isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode ? 'border-amber-500/45 bg-amber-950/30 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-500" />
            <span className="leading-snug break-words font-medium">
              Kamath SQI gate active (&gt;{Math.round(LENS_ARTIFACT_GATE_RATE * 100)}% beat artifacts or epoch rejected) — HRF trend recording, paradox flags, and hardware reference saving paused until clean NN returns.
            </span>
          </div>
          <span className="font-mono text-[10px] tabular-nums shrink-0">
            {quality.artifactPct.toFixed(0)}% artifacts · A:{snapshot.typeACount} B:{snapshot.typeBCount} S:{snapshot.splineRepairedCount}
          </span>
        </div>
      )}

      {!quality.sqiGated && (quality.isStale || quality.isFlatline) && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode ? 'border-amber-500/35 bg-amber-950/20 text-amber-200' : 'border-amber-300 bg-amber-50/90 text-amber-900'
          }`}
        >
          <span className="leading-snug break-words">
            {quality.isStale
              ? 'Signal freshness gate: >8 s since last RR arrival. Trend and baseline writes paused.'
              : `Degenerate flatline (${m.nonZeroCount} non-zero delta-NN across ${m.nBeats} beats) — HRF indices suppressed rather than reporting 0% fragmentation.`}
          </span>
        </div>
      )}

      {!usingLegacy && quality.hasSignal && !quality.calibrated && !quality.isFlatline && (
        <div className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 min-w-0 ${stripBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              Calibrating Costa HRF window · {quality.beatsRemaining} Kamath-clean NN beats remaining
            </span>
            <span className={`font-mono tabular-nums text-[10px] shrink-0 ${subtle}`}>
              {m.nBeats} / {LENS_MIN_BEATS} NN ({Math.round(quality.warmupPct)}%)
            </span>
          </div>
          <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full bg-teal-500 transition-all duration-500" style={{ width: `${Math.max(4, quality.warmupPct)}%` }} />
          </div>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2 min-w-0 ${
            statusNotice.tone === 'amber'
              ? isDarkMode ? 'border-amber-500/40 bg-amber-950/25 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
              : isDarkMode ? 'border-teal-500/40 bg-teal-950/25 text-teal-200' : 'border-teal-300 bg-teal-50 text-teal-900'
          }`}
        >
          <span className="leading-snug break-words">{statusNotice.text}</span>
          <button type="button" onClick={onDismissNotice} aria-label="Dismiss notice" className="opacity-70 hover:opacity-100 shrink-0">
            <X size={12} />
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <ActionSegmentedControl<LensWindowMode>
            ariaLabel="Fragmentation analysis window"
            options={[
              { value: '2M', label: '2 min' },
              { value: '5M', label: '5 min' },
              { value: 'ALL', label: 'All NN' }
            ]}
            value={windowMode}
            onChange={onChangeWindowMode}
            accent="cyan"
            isDarkMode={isDarkMode}
          />
        }
        right={
          <>
            <ActionRangeControl
              label="PAS gate"
              value={alertGate}
              min={10}
              max={50}
              step={5}
              valueLabel={`${alertGate}%`}
              onChange={onChangeAlertGate}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            {pacerLinkAvailable && (
              <ActionToggleButton
                active={linkedPacerRunning}
                onClick={onToggleLinkedPacer}
                icon={linkedPacerRunning ? <Square size={11} /> : <Wind size={12} />}
                label={linkedPacerRunning ? 'Stop Pacer' : 'Pace 6.0/m'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Link to the single central Breath Pacer at 6.0 breaths/min (42/58) to restore smooth multi-beat RSA waves"
              />
            )}
            <ActionToggleButton
              active={activeBaseline !== null}
              onClick={onToggleBaseline}
              disabled={activeBaseline === null && !quality.canSaveBaseline}
              icon={activeBaseline !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
              label={activeBaseline !== null ? 'Clear ref' : 'Anchor ref'}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={frozen}
              onClick={onToggleFreeze}
              icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={frozen ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={false}
              onClick={onExportCsv}
              disabled={!quality.calibrated && trendCount === 0}
              icon={<Download className="w-3.5 h-3.5" />}
              label="CSV"
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </>
        }
      />

      {linkedPacerRunning && (
        <div
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode ? 'border-sky-500/35 bg-sky-950/20 text-sky-200' : 'border-sky-300 bg-sky-50 text-sky-900'
          }`}
        >
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <Wind size={12} className="shrink-0 text-sky-700 dark:text-sky-400" />
            <span>
              Unified Breath Pacer Linked
              {linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/min` : ''}
              {linkedPhaseLabel ? ` · ${linkedPhaseLabel}` : ''}
            </span>
          </span>
          {onOpenBreathPacer && (
            <button type="button" onClick={onOpenBreathPacer} className="text-[10px] underline underline-offset-2 shrink-0 hover:opacity-80">
              Open Breath Studio
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
        <div className={`w-full rounded-xl border overflow-hidden flex flex-col min-w-0 ${cardBg}`}>
          <div className="px-2.5 pt-2 pb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] min-w-0">
            <span className={subtle}>{LENS_RING_BEATS}-beat HRF ring · inner = dNN · outer = PIP (66.7% tick)</span>
            {hoveredBeatInfo && (
              <span className={`font-mono tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                -{hoveredBeatInfo.beatsAgo}b · {hoveredBeatInfo.deltaMs >= 0 ? '+' : ''}
                {hoveredBeatInfo.deltaMs.toFixed(0)} ms ·{' '}
                {hoveredBeatInfo.cls === SEG_ALT
                  ? 'Alternation (PAS)'
                  : hoveredBeatInfo.cls === SEG_DECEL
                    ? 'Decel (dNN > 0)'
                    : hoveredBeatInfo.cls === SEG_ACCEL
                      ? 'Accel (dNN < 0)'
                      : 'Flat (dNN = 0)'}
              </span>
            )}
          </div>
          <div className="h-48 w-full cursor-crosshair" onPointerMove={onRingPointerMove} onPointerLeave={onRingPointerLeave}>
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={onDrawRing}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Live 60 fps radial ring of the 72 most recent beat transitions"
            />
          </div>
          <div className={`px-2.5 py-1.5 border-t flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] ${isDarkMode ? 'border-slate-800/70 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
            <span className="inline-flex items-center gap-1 whitespace-nowrap"><span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: chart.heart }} aria-hidden="true" />Decel (dNN &gt; 0)</span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap"><span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: chart.heartSoft }} aria-hidden="true" />Accel (dNN &lt; 0)</span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap"><span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: chart.attention }} aria-hidden="true" />Alternation (PAS)</span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap"><span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: chart.muted }} aria-hidden="true" />Flat (dNN = 0)</span>
          </div>
        </div>

        <div className={`w-full rounded-xl border overflow-hidden flex flex-col min-w-0 ${cardBg}`}>
          <div ref={trendTitle} className="px-2.5 pt-2 pb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] min-w-0">
            <span className={subtle}>
              {hoveredTrendPoint ? (
                <span className={`font-mono tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  {new Date(hoveredTrendPoint.t).toLocaleTimeString([], { minute: '2-digit', second: '2-digit' })} · PAS {hoveredTrendPoint.pas.toFixed(1)}% · PIP {hoveredTrendPoint.pip.toFixed(1)}% · PSS {hoveredTrendPoint.pss.toFixed(0)}%
                </span>
              ) : (
                `PAS (filled) · PIP (thin line) · 30m max · gate dashed${baselinePas !== null ? ' · ref band' : ''}`
              )}
            </span>
            {trendSummary.count >= 2 && !hoveredTrendPoint && (
              <span className={`font-mono tabular-nums shrink-0 ${subtle}`}>
                {trendSummary.smoothPct}% smooth{trendSummary.direction === 'SMOOTHING' ? ' · smoothing' : trendSummary.direction === 'FRAGMENTING' ? ' · rising' : ''}
              </span>
            )}
          </div>
          <div className="h-48 w-full cursor-crosshair" onPointerMove={onTrendPointerMove} onPointerLeave={onTrendPointerLeave}>
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={onDrawTrend}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Superfluid PAS and PIP fragmentation trend over time"
            />
          </div>
          <div className={`px-2.5 py-1.5 border-t flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] ${isDarkMode ? 'border-slate-800/70 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
            <span className={trendSummary.count >= 2 ? 'font-mono tabular-nums' : undefined}>
              {trendSummary.count >= 2
                ? `Mean ${trendSummary.meanPas.toFixed(1)}% · Range ${trendSummary.minPas.toFixed(0)}-${trendSummary.maxPas.toFixed(0)}%`
                : '5 s trend sampling · 66.7% white-noise line'}
            </span>
            {activeBaseline && (
              <span className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}>
                {isSessionBaseline ? 'Session ref' : 'Hardware ref'} <span className="font-mono tabular-nums">{activeBaseline.pas.toFixed(1)}%</span>
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 min-w-0">
        <MetricReadout
          label="Alternation (PAS)"
          value={showPas(pasValue, 1)}
          unit={quality.calibrated ? '%' : ''}
          provenance={directProvenance}
          sublabel={deltaPas !== null ? `delta ${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} pts vs ref` : 'runs >= 4 alternating beats'}
          accentColor={statusColor}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Inflection Points (PIP)"
          value={showFullMetric(m.pip, 1)}
          unit={fullHrfReady ? '%' : ''}
          provenance={directProvenance}
          sublabel="sign changes (random = 66.7%)"
          accentColor={chart.heartText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Short Segments (PSS)"
          value={showFullMetric(m.pss, 0)}
          unit={fullHrfReady ? '%' : ''}
          provenance={directProvenance}
          sublabel="segments < 3 beats long"
          accentColor={chart.heartSoftText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Inv. Avg Length (IALS)"
          value={showFullMetric(m.ials, 2)}
          provenance={directProvenance}
          sublabel={fullHrfReady ? `mean run ${m.meanRunLength.toFixed(2)} b · ${m.nBeats} NN` : usingLegacy ? 'Requires raw RR stream' : `${m.nBeats}/${LENS_MIN_BEATS} Kamath NN`}
          accentColor={chart.heartText}
          isDarkMode={isDarkMode}
        />
      </div>

      <div className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[11px] min-w-0 ${stripBg}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className={`inline-flex items-center gap-1 font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
            <ShieldCheck size={12} className={quality.sqiGated ? 'text-amber-700 dark:text-amber-500' : quality.artifactWarn ? 'text-amber-700 dark:text-amber-400' : 'text-teal-700 dark:text-teal-500'} />
            Kamath SQI <span className="font-mono tabular-nums">{quality.hasSignal ? `${snapshot.validEpochPct.toFixed(0)}%` : '--'}</span>
          </span>
          <span className={`font-mono tabular-nums ${subtle}`}>Type A:{snapshot.typeACount} · B:{snapshot.typeBCount} · Spline:{snapshot.splineRepairedCount}</span>
          {hasChestResp && <span className={`font-mono tabular-nums ${isDarkMode ? 'text-sky-300' : 'text-sky-700'}`}>Chest Resp {chestRespBpm!.toFixed(1)}/min</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          {fullHrfReady ? (
            <>
              <span className="font-mono tabular-nums" style={{ color: chart.heartText }}>Runs &gt;=3 {m.runBreakdown.len3PlusPct.toFixed(0)}%</span>
              <span className={`font-mono tabular-nums ${subtle}`}>Len 2 {m.runBreakdown.len2Pct.toFixed(0)}%</span>
              <span className="font-mono tabular-nums" style={{ color: chart.attentionText }}>Len 1 {m.runBreakdown.len1Pct.toFixed(0)}%</span>
              <span className={`font-mono tabular-nums ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                Order {m.wavefrontOrderPct.toFixed(0)}% ({exploratoryProvenance.toLowerCase()})
              </span>
            </>
          ) : (
            <span className={subtle}>{usingLegacy ? 'Run-length spectrum requires raw RR stream' : `Run-length spectrum awaits >=${LENS_MIN_BEATS} clean NN`}</span>
          )}
        </div>
      </div>

      {quality.paradoxFlag && (
        <div role="alert" className={`p-2.5 rounded-lg border text-xs leading-relaxed break-words ${isDarkMode ? 'border-amber-500/50 bg-amber-500/10 text-amber-300' : 'border-amber-300 bg-amber-50 text-amber-800'}`}>
          {quality.paradoxReason}
        </div>
      )}

      {diagnostics && <HrCorrectionToggleStrip metrics={diagnostics} compact />}

      <DualLensPanel
        laymanTitle="Smooth waves vs. flip-flopping"
        laymanBody="A healthy resting heartbeat speeds up and slows down in smooth waves that follow your breath. Fragmentation means the beat flips faster-slower-faster-slower from one beat to the next."
        laymanTakeaway="Lower fragmentation at rest is better. Check Kamath SQI first, then try slow 6/min nasal breathing."
        classicalTitle="Costa Heart Rate Fragmentation (HRF)"
        classicalBody="HRF separates vagally mediated multi-beat respiratory oscillation from non-vagal beat-to-beat alternation downstream of Kamath Type A/B and bounded spline beat reconstruction. PIP is the share of inflection points, IALS inverse mean segment length, PSS short segments (<3 beats), and PAS alternation runs >=4."
        classicalFormula="PAS = 100 * (dNN in alt runs >= 4) / N(dNN != 0) · PIP_random = 66.7%"
        frontierTitle="Sinoatrial Wavefront Continuity"
        frontierBody="Fluent beat-to-beat continuity preserves clean phase propagation along the cardiac cycle. Beat-to-beat alternation fractures cardiorespiratory coherence."
        frontierCitation="Costa, Davis & Goldberger (2017) Frontiers in Physiology 8:255 — Heart Rate Fragmentation"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
