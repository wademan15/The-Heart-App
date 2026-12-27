import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Triangle,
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
import {
  DistributionStats,
  DistributionWindow,
  GEOMETRIC_MIN_MINUTES
} from '../../../services/distributionTopology';
import {
  DISTRIBUTION_MIN_BEATS,
  type BaselineDelta,
  type DistributionBaselineSnapshot,
  type DistributionEnrichment,
  type DistributionQualityState,
  type DistributionTrendSummary,
  type SiMode
} from '../../../services/distributionDsp';
import { useCalmAdvice } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';
import { useSteadyHeight } from '../../../hooks/useSteadyHeight';
import { fade } from '../../../services/chartColors';
import { readableInk } from '../../../services/themeRuntime';

export interface DistributionEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  quality: DistributionQualityState;
  stats: DistributionStats;
  hasData: boolean;
  displaySi: number;
  moMs: number;
  zoneLabel: string;
  zoneColor: string;
  confMeta: { label: string; color: string };
  geoNote?: string;
  skewLabel: string;
  kurtLabel: string;
  siMode: SiMode;
  onToggleSiMode: () => void;
  windowSel: DistributionWindow;
  onChangeWindow: (w: DistributionWindow) => void;
  binSize: 20 | 35 | 50;
  onChangeBinSize: (b: 20 | 35 | 50) => void;
  showTinn: boolean;
  onToggleTinn: () => void;
  canStartLinkedPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  onBreathLinkToggle: () => void;
  onOpenBreathPacer?: () => void;
  activeBaseline: DistributionBaselineSnapshot | null;
  isSessionBaseline: boolean;
  onToggleBaseline: () => void;
  frozenRr: number[] | null;
  onToggleFreeze: () => void;
  statusNotice: { text: string; tone: 'cyan' | 'amber' } | null;
  onDismissStatusNotice: () => void;
  showWarmupStrip: boolean;
  chartBoxRef: React.RefObject<HTMLDivElement | null>;
  onDrawHill: (frame: CanvasDrawContext) => void;
  onHillPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onHillPointerLeave: () => void;
  hoverBin: { start: number; end: number; count: number; pct: number } | null;
  hoverX: number;
  onExportPng: () => void;
  onExportCsv: () => void;
  trendSummary: DistributionTrendSummary;
  trendDirLabel: string | null;
  trendVersion: number;
  trendHoverVer: number;
  onTrendDraw: (frame: CanvasDrawContext) => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  baseDelta: BaselineDelta | null;
  enrichment: DistributionEnrichment;
  directProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  modelProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  exploratoryProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
}

const formatSiDisplay = (si: number): string =>
  !Number.isFinite(si) ? '--' : si < 100 ? si.toFixed(0) : Math.round(si).toString();

export const DistributionEmpiricalBento: React.FC<DistributionEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  quality,
  stats,
  hasData,
  displaySi,
  moMs,
  zoneLabel,
  zoneColor,
  confMeta,
  geoNote,
  skewLabel,
  kurtLabel,
  siMode,
  onToggleSiMode,
  windowSel,
  onChangeWindow,
  binSize,
  onChangeBinSize,
  showTinn,
  onToggleTinn,
  canStartLinkedPacer,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  onBreathLinkToggle,
  onOpenBreathPacer,
  activeBaseline,
  isSessionBaseline,
  onToggleBaseline,
  frozenRr,
  onToggleFreeze,
  statusNotice,
  onDismissStatusNotice,
  showWarmupStrip,
  chartBoxRef,
  onDrawHill,
  onHillPointerMove,
  onHillPointerLeave,
  hoverBin,
  hoverX,
  onExportPng,
  onExportCsv,
  trendSummary,
  trendDirLabel,
  trendVersion,
  trendHoverVer,
  onTrendDraw,
  onTrendPointerMove,
  onTrendPointerLeave,
  baseDelta,
  enrichment,
  directProvenance,
  modelProvenance,
  exploratoryProvenance
}) => {
  const chart = useChartColors();
  const panelBg = isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongText = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const chartBoxW = chartBoxRef.current?.clientWidth ?? 320;
  const tooltipOnLeft = hoverX > chartBoxW * 0.56;
  const twoLevels = useCalmAdvice(stats.bimodalFlag);
  const trendTitle = useSteadyHeight<HTMLDivElement>(`${trendSummary.count} ${trendDirLabel}`);

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/45 bg-amber-950/30 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="font-medium leading-snug break-words">
              SQI gate active (&gt;20% beat artifacts or 5-min epoch &lt;80% valid NN) — trend logging &amp; baseline persistence paused; geometric indices are provisional.
            </span>
          </div>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {quality.effectiveArtifactRate > 0 ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts` : 'Epoch rejected'}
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
          <span>Beat stream stalled (&gt;8 s since last RR interval) — trend logging &amp; baseline saving suspended.</span>
          <span className="text-[10px] shrink-0">Stale</span>
        </div>
      )}

      {hasData && twoLevels && (
        <div
          role="status"
          className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
            isDarkMode ? 'bg-amber-950/25 border-amber-500/35 text-amber-300' : 'bg-amber-50 border-amber-300 text-amber-800'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>Two heart-rate levels in this window, such as rest and activity. TINN and HTI fit one level: a shorter window shows each on its own.</span>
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
          <span>{statusNotice.text}</span>
          <button type="button" onClick={onDismissStatusNotice} className="text-[10px] underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <>
            <ActionSegmentedControl<DistributionWindow>
              ariaLabel="Analysis window"
              options={[
                { value: 1, label: '1m' },
                { value: 2, label: '2m' },
                { value: 5, label: '5m' },
                { value: 'all', label: 'All' }
              ]}
              value={windowSel}
              onChange={onChangeWindow}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionSegmentedControl<20 | 35 | 50>
              ariaLabel="Histogram bin width"
              options={[
                { value: 20, label: '20' },
                { value: 35, label: '35' },
                { value: 50, label: '50 ms' }
              ]}
              value={binSize}
              onChange={onChangeBinSize}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          </>
        }
        right={
          <>
            <ActionToggleButton active={siMode === 'robust'} onClick={onToggleSiMode} icon={<ShieldCheck className="w-3.5 h-3.5" />} label={siMode === 'robust' ? 'Robust SI' : 'Classic SI'} accent="cyan" isDarkMode={isDarkMode} />
            <ActionToggleButton active={showTinn} onClick={onToggleTinn} icon={<Triangle className="w-3.5 h-3.5" />} label="TINN" accent="amber" isDarkMode={isDarkMode} />
            {(canStartLinkedPacer || linkedPacerRunning) && (
              <ActionToggleButton
                active={linkedPacerRunning}
                onClick={onBreathLinkToggle}
                icon={linkedPacerRunning ? <Square className="w-3 h-3" /> : <Wind className="w-3.5 h-3.5" />}
                label={linkedPacerRunning ? `${linkedPhaseLabel ?? 'Pacer'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''} · Stop` : 'Pace 6.0/m'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            )}
            {onOpenBreathPacer && (
              <button type="button" onClick={onOpenBreathPacer} className={`text-[11px] font-medium px-1.5 py-1 hover:underline shrink-0 ${subtleText}`}>
                Breath Studio
              </button>
            )}
            <ActionToggleButton active={Boolean(activeBaseline)} onClick={onToggleBaseline} icon={activeBaseline ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />} label={activeBaseline ? (isSessionBaseline ? 'Clear Session Ref' : 'Clear Baseline') : 'Mark Baseline'} accent="cyan" isDarkMode={isDarkMode} disabled={!activeBaseline && !quality.canSaveBaseline} />
            <ActionToggleButton active={Boolean(frozenRr)} onClick={onToggleFreeze} icon={frozenRr ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />} label={frozenRr ? 'Resume' : 'Freeze'} accent="cyan" isDarkMode={isDarkMode} />
          </>
        }
      />

      {showWarmupStrip && (
        <div className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${panelBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium ${strongText}`}>Warming up RR distribution &amp; Baevsky SI ({stats.sampleCount}/{DISTRIBUTION_MIN_BEATS} clean beats)</span>
            <span className={`font-mono text-[10px] tabular-nums ${subtleText}`}>{Math.round(quality.warmupBeatsPct)}%</span>
          </div>
          <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full bg-amber-500 transition-all duration-500" style={{ width: `${Math.max(4, quality.warmupBeatsPct)}%` }} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2 min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
          <span className="text-3xl font-mono font-semibold tabular-nums leading-none" style={{ color: zoneColor }}>
            {hasData ? formatSiDisplay(displaySi) : '--'}
          </span>
          <span className={`text-xs ${subtleText}`}>{siMode === 'robust' ? 'Robust SI' : 'Baevsky SI'}</span>
          {hasData && <span className={`text-xs font-medium ${strongText}`}>{zoneLabel}</span>}
        </div>
        <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] min-w-0 ${subtleText}`}>
          <span className="px-2 py-0.5 rounded-md border shrink-0" style={{ color: readableInk(confMeta.color), borderColor: fade(confMeta.color, 0.35) }}>
            {confMeta.label} · <span className="font-mono tabular-nums">{stats.durationMin.toFixed(1)} min</span>
          </span>
          {hasData && (
            <span className="font-mono tabular-nums">
              AMo {stats.baevsky.amo}% · Mo {Math.round(moMs)} ms · {siMode === 'robust' ? `95% span ${Math.round(stats.robustRangeMs)}` : `MxDM ${Math.round(stats.baevsky.mxdm * 1000)}`} ms
            </span>
          )}
        </div>
      </div>

      <div
        ref={chartBoxRef}
        className={`relative w-full h-56 rounded-xl border overflow-hidden cursor-crosshair ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}
        onPointerMove={onHillPointerMove}
        onPointerLeave={onHillPointerLeave}
      >
        <CanvasStage
          mode={frozenRr ? 'ondemand' : 'continuous'}
          maxFps={60}
          redrawKey={`${stats.sampleCount}-${stats.rr[stats.rr.length - 1] ?? 0}-${binSize}-${windowSel}-${showTinn}-${activeBaseline?.savedAt ?? 0}-${hoverBin?.start ?? -1}-${zoneColor}-${isDarkMode}-${Boolean(frozenRr)}`}
          onDraw={onDrawHill}
          isMinimized={isHidden}
          isPowered={isPowered}
          themed
          ariaLabel="RR interval histogram with 60 fps kernel density curve, TINN triangle, and baseline comparison"
        />
        {hoverBin && (
          <div
            className={`pointer-events-none absolute top-2 px-2 py-1 rounded-md text-[10px] font-mono tabular-nums border ${
              isDarkMode ? 'bg-slate-900/95 border-slate-700 text-slate-200' : 'bg-white/95 border-slate-300 text-slate-800 shadow-sm'
            }`}
            style={tooltipOnLeft ? { right: Math.max(8, chartBoxW - hoverX + 10) } : { left: Math.max(8, Math.min(hoverX + 10, chartBoxW - 180)) }}
          >
            {Math.round(hoverBin.start)}-{Math.round(hoverBin.end)} ms · {hoverBin.count} beats · {hoverBin.pct.toFixed(1)}%
          </div>
        )}
      </div>

      <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[10px] ${subtleText} -mt-1.5`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
          <span>KDE density</span>
          {showTinn && <span>TINN triangle{stats.geometricValid ? '' : ' (prov.)'}</span>}
          {activeBaseline && <span>{isSessionBaseline ? 'session ref (demo)' : `baseline ${new Date(activeBaseline.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}</span>}
          <span>Outliers</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={onExportPng} className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] ${isDarkMode ? 'border-slate-800 text-slate-400 hover:text-slate-100' : 'border-slate-200 text-slate-600 hover:text-slate-900'}`}>
            <Download className="w-3 h-3" /><span>PNG</span>
          </button>
          <button type="button" onClick={onExportCsv} disabled={!hasData} className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] disabled:opacity-40 ${isDarkMode ? 'border-slate-800 text-slate-400 hover:text-slate-100' : 'border-slate-200 text-slate-600 hover:text-slate-900'}`}>
            <FileSpreadsheet className="w-3 h-3" /><span>CSV</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1 min-w-0">
        <div ref={trendTitle} className={`flex flex-wrap items-center justify-between gap-2 text-[10px] ${subtleText}`}>
          <span>Session {siMode === 'robust' ? 'Robust SI' : 'SI'} Trend (1 Hz)</span>
          {trendSummary.count >= 2 && (
            <span className="font-mono tabular-nums">min {trendSummary.minSi} · mean {trendSummary.meanSi} · max {trendSummary.maxSi} · &lt;=100 {trendSummary.calmPct}%{trendDirLabel ? ` · ${trendDirLabel}` : ''}</span>
          )}
        </div>
        <div
          className={`w-full h-20 rounded-lg border overflow-hidden cursor-crosshair ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}
          onPointerMove={onTrendPointerMove}
          onPointerLeave={onTrendPointerLeave}
        >
          <CanvasStage mode={frozenRr ? 'ondemand' : 'continuous'} maxFps={60} redrawKey={`${trendVersion}-${trendHoverVer}-${siMode}-${isDarkMode}-${Boolean(frozenRr)}`} onDraw={onTrendDraw} isMinimized={isHidden} isPowered={isPowered} themed ariaLabel="Baevsky stress index smooth trend over this session" />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 min-w-0">
        <MetricReadout label="HTI" value={hasData ? stats.hti.toFixed(1) : '--'} provenance={directProvenance} sublabel={geoNote ?? (stats.hti >= 15 ? 'High dispersion' : 'Low dispersion')} accentColor={stats.geometricValid ? chart.heart : chart.muted} isDarkMode={isDarkMode} />
        <MetricReadout label="TINN" value={hasData ? Math.round(stats.tinn) : '--'} unit={hasData ? 'ms' : undefined} provenance={modelProvenance} sublabel={geoNote ?? `N ${Math.round(stats.tinnN)} to M ${Math.round(stats.tinnM)}`} accentColor={stats.geometricValid ? chart.heartSoft : chart.muted} isDarkMode={isDarkMode} />
        <MetricReadout label="Decay tau" value={hasData && stats.negExpDecayTauMs > 0 ? Math.round(stats.negExpDecayTauMs) : '--'} unit={hasData && stats.negExpDecayTauMs > 0 ? 'ms' : undefined} provenance={modelProvenance} sublabel={!hasData ? 'Warming up' : stats.bimodalFlag ? 'Bimodal flag' : 'Log-linear |dRR| fit'} isDarkMode={isDarkMode} />
        <MetricReadout label="Skewness" value={hasData ? `${stats.skewness >= 0 ? '+' : ''}${stats.skewness.toFixed(2)}` : '--'} provenance={directProvenance} sublabel={skewLabel} isDarkMode={isDarkMode} />
        <MetricReadout label="Kurtosis" value={hasData ? `${stats.kurtosis >= 0 ? '+' : ''}${stats.kurtosis.toFixed(2)}` : '--'} provenance={directProvenance} sublabel={kurtLabel} isDarkMode={isDarkMode} />
      </div>

      {baseDelta && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
          <MetricReadout label="Delta Mo" value={`${baseDelta.moMs >= 0 ? '+' : ''}${baseDelta.moMs}`} unit="ms" provenance={directProvenance} sublabel={isSessionBaseline ? 'vs demo session ref' : 'vs hardware baseline'} isDarkMode={isDarkMode} />
          <MetricReadout label="Delta SI" value={`${baseDelta.si >= 0 ? '+' : ''}${baseDelta.si}`} unit="s^-2" provenance={directProvenance} sublabel={baseDelta.si <= -10 ? 'Reduced sympathetic tension' : baseDelta.si >= 10 ? 'Elevated sympathetic tension' : 'Near baseline'} isDarkMode={isDarkMode} />
          <MetricReadout label="Delta 95% Width" value={`${baseDelta.widthMs >= 0 ? '+' : ''}${baseDelta.widthMs}`} unit="ms" provenance={directProvenance} sublabel={baseDelta.widthPct !== null ? `${baseDelta.widthPct >= 0 ? '+' : ''}${baseDelta.widthPct}% 95% spread` : '95% distribution width'} isDarkMode={isDarkMode} />
        </div>
      )}

      <div className={`rounded-lg border p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0 ${panelBg}`}>
        <MetricReadout label="Shannon Bin Entropy (H)" value={enrichment.shannonEntropyBits !== null ? enrichment.shannonEntropyBits.toFixed(2) : '--'} unit={enrichment.shannonEntropyBits !== null ? 'bits' : undefined} provenance={exploratoryProvenance} sublabel={enrichment.occupiedBins > 0 ? `${enrichment.occupiedBins} active ${binSize} ms bins` : 'Awaiting distribution density'} accentColor={chart.heart} isDarkMode={isDarkMode} />
        <MetricReadout label="State-Space Evenness" value={enrichment.evennessPct !== null ? enrichment.evennessPct.toFixed(0) : '--'} unit={enrichment.evennessPct !== null ? '%' : undefined} provenance={exploratoryProvenance} sublabel="H / log2(occupied bins)" accentColor={chart.heartSoft} isDarkMode={isDarkMode} />
        <MetricReadout label="HR-Normalized Bandwidth" value={enrichment.relativeBandwidthPct !== null ? enrichment.relativeBandwidthPct.toFixed(1) : '--'} unit={enrichment.relativeBandwidthPct !== null ? '% Mo' : undefined} provenance={exploratoryProvenance} sublabel="95% span / modal RR" accentColor={chart.heart} isDarkMode={isDarkMode} />
      </div>

      <DualLensPanel
        classicalTitle="Task Force Geometric HRV & Baevsky Stress Index"
        classicalBody={`All values are derived from one Kamath-sanitized RR window. HTI and TINN are Task Force valid on recordings of ${GEOMETRIC_MIN_MINUTES} minutes or longer.`}
        classicalFormula="SI = AMo / (2 * Mo * MxDM) | HTI = N / N_modal | TINN = M - N"
        frontierTitle="Phase-Distribution Plasticity"
        frontierBody="Treat the RR density curve as the probability footprint of the autonomic state space. A broad, high-entropy footprint indicates many accessible rhythms; a tall narrow peak indicates confinement to a rigid sympathetic attractor."
        frontierCitation="Baevsky & Chernikova (2017); Task Force ESC/NASPE (1996); Malik & Camm"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
