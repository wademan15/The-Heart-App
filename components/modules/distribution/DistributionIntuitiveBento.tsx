import React, { useCallback } from 'react';
import { Bookmark, Camera, Pause, Play, Square, Trash2, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveDerivedRrNoticeCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  buildDistributionIntuitiveCoaching,
  computeDistributionIntuitiveSummary,
  drawDistributionComfortDialCanvas
} from './distributionIntuitiveCanvas';
import type { DistributionStats, DistributionWindow } from '../../../services/distributionTopology';
import type {
  DistributionQualityState,
  DistributionTrendSummary
} from '../../../services/distributionDsp';

interface DistributionIntuitiveBentoProps {
  stats: DistributionStats;
  quality: DistributionQualityState;
  trendSummary: DistributionTrendSummary;
  baselineWidthDeltaMs: number | null;
  windowSel: DistributionWindow;
  onChangeWindow: (w: DistributionWindow) => void;
  hasBaseline: boolean;
  onToggleBaseline: () => void;
  isDerivedRr: boolean;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  pacerRunning: boolean;
  onTogglePacer: () => void;
  audioActive: boolean;
  onToggleAudio: () => void;
  onExportPng: () => void;
  onDrawHill: (frame: CanvasDrawContext) => void;
  onHillPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onHillPointerLeave: () => void;
  chartBoxRef: React.RefObject<HTMLDivElement | null>;
  hoverBin: { start: number; end: number; count: number; pct: number } | null;
  hoverX: number;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const DistributionIntuitiveBento: React.FC<DistributionIntuitiveBentoProps> = ({
  stats,
  quality,
  trendSummary,
  baselineWidthDeltaMs,
  windowSel,
  onChangeWindow,
  hasBaseline,
  onToggleBaseline,
  isDerivedRr,
  isFrozen,
  onToggleFreeze,
  pacerRunning,
  onTogglePacer,
  audioActive,
  onToggleAudio,
  onExportPng,
  onDrawHill,
  onHillPointerMove,
  onHillPointerLeave,
  chartBoxRef,
  hoverBin,
  hoverX,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const summary = useCalmReadout(computeDistributionIntuitiveSummary({
    stats,
    quality,
    trendSummary,
    isDerivedRr,
    baselineWidthDeltaMs
  }));

  const coaching = buildDistributionIntuitiveCoaching({
    summary,
    quality,
    sampleCount: stats.sampleCount,
    minBeats: 20,
    isDerivedRr,
    isFrozen,
    pacerRunning
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      drawDistributionComfortDialCanvas(frame, {
        pct: summary.calmComfortPct,
        warmupPct: quality.warmupBeatsPct,
        tierTone: summary.tierTone,
        isDarkMode
      });
    },
    [summary.calmComfortPct, summary.tierTone, quality.warmupBeatsPct, isDarkMode]
  );

  const pillCls = (active: boolean) =>
    `px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
      active
        ? isDarkMode
          ? 'bg-teal-500/20 text-teal-200 border border-teal-400/50'
          : 'bg-teal-50 text-teal-900 border border-teal-500'
        : isDarkMode
          ? 'text-slate-400 hover:text-slate-200 border border-transparent'
          : 'text-slate-600 hover:text-slate-900 border border-transparent'
    }`;

  const utilBtnCls = (active: boolean) =>
    `h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
      active
        ? isDarkMode
          ? 'border-teal-400/50 bg-teal-500/15 text-teal-200'
          : 'border-teal-500 bg-teal-50 text-teal-900'
        : isDarkMode
          ? 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600'
          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
    }`;

  const chartBoxW = chartBoxRef.current?.clientWidth ?? 320;
  const tooltipOnLeft = hoverX > chartBoxW * 0.56;
  const winTag = windowSel === 'all' ? 'All Time' : `${windowSel}m Window`;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <button data-breath-twin="true"
            type="button"
            onClick={onTogglePacer}
            className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              pacerRunning
                ? isDarkMode
                  ? 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                  : 'bg-teal-700 text-white hover:bg-teal-800'
                : isDarkMode
                  ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                  : 'bg-teal-600 text-white hover:bg-teal-700'
            }`}
          >
            {pacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={13} />}
            <span>{pacerRunning ? 'Stop Guide' : 'Start 6/min Breath Guide'}</span>
          </button>
        }
        controls={
          <>
            <div
              role="group"
              aria-label="Time window"
              className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              {([1, 2, 5, 'all'] as DistributionWindow[]).map(w => (
                <button
                  key={String(w)}
                  type="button"
                  onClick={() => onChangeWindow(w)}
                  className={pillCls(windowSel === w)}
                >
                  {w === 'all' ? 'All' : `${w}m`}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleBaseline}
              disabled={!hasBaseline && !quality.canSaveBaseline}
              className={`${utilBtnCls(hasBaseline)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              {hasBaseline ? <Trash2 size={12} /> : <Bookmark size={12} />}
              <span>{hasBaseline ? 'Clear Outline' : 'Save Calm Outline'}</span>
            </button>
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleFreeze} className={utilBtnCls(isFrozen)}>
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              <span>{isFrozen ? 'Resume' : 'Pause'}</span>
            </button>
            <button type="button" onClick={onToggleAudio} className={utilBtnCls(audioActive)}>
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Comfort Tone</span>
            </button>
            <button type="button" onClick={onExportPng} className={utilBtnCls(false)}>
              <Camera size={12} />
              <span>Save Picture</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="CALM COMFORT SCORE"
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[192px] sm:h-[208px] shrink-0">
            <CanvasStage
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              themed
              ariaLabel="Calm comfort percentage dial"
            />
          </div>

          <div className="flex justify-center">
            <span
              className={`text-xs font-semibold px-3 py-1 rounded-full border ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-200'
                    : 'border-teal-500/60 bg-teal-50 text-teal-800'
                  : summary.tierTone === 'amber'
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                      : 'border-amber-400 bg-amber-50 text-amber-900'
                    : summary.tierTone === 'sky'
                      ? isDarkMode
                        ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                        : 'border-sky-400 bg-sky-50 text-sky-900'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                        : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {summary.comfortTier}
            </span>
          </div>

          <SegmentedReserveBar
            pct={summary.calmComfortPct}
            isDarkMode={isDarkMode}
            ariaLabel="Calm comfort reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {isDerivedRr ? (
            <IntuitiveDerivedRrNoticeCard featureTitle="Spread & Calm" isDarkMode={isDarkMode} />
          ) : (
            <IntuitiveBentoCard
              title="HEARTBEAT SPREAD HILL"
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {winTag}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div
                ref={chartBoxRef}
                className="relative w-full h-[204px] sm:h-[220px] shrink-0 cursor-crosshair"
                onPointerMove={onHillPointerMove}
                onPointerLeave={onHillPointerLeave}
              >
                <CanvasStage
                  mode={isFrozen ? 'ondemand' : 'continuous'}
                  maxFps={60}
                  onDraw={onDrawHill}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  themed
                  ariaLabel="Smooth heartbeat spread hill compared against saved calm outline"
                />
                {hoverBin && (
                  <div
                    className={`pointer-events-none absolute top-2 px-2 py-1 rounded-md text-[10px] font-medium tabular-nums border max-w-[calc(100%-16px)] ${
                      isDarkMode
                        ? 'bg-slate-900/95 border-slate-700 text-slate-200'
                        : 'bg-white/95 border-slate-300 text-slate-800 shadow-sm'
                    }`}
                    style={
                      tooltipOnLeft
                        ? { right: Math.max(8, chartBoxW - hoverX + 10) }
                        : { left: Math.max(8, Math.min(hoverX + 10, chartBoxW - 180)) }
                    }
                  >
                    {Math.round(hoverBin.start)}-{Math.round(hoverBin.end)} ms apart · {hoverBin.count} beats ({hoverBin.pct.toFixed(1)}%)
                  </div>
                )}
              </div>
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] ${subtleText}`}>
                <span>
                  {summary.ready ? `Typical Gap: ${Math.round(stats.baevsky.mo * 1000)} ms` : 'Gathering beats'}
                </span>
                <span>{hasBaseline ? 'Dashed line shows Saved Calm Outline' : 'Save a calm outline anytime'}</span>
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="HEARTBEAT ROOM" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.roomValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.roomSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="SESSION CALM TIME" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight tabular-nums ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.calmTimeValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.directionLabel}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
