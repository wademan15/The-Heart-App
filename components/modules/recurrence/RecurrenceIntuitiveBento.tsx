import React, { useCallback, useState } from 'react';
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
  buildRecurrenceIntuitiveCoaching,
  computeRecurrenceIntuitiveSummary,
  drawRecurrenceEchoWeaveCanvas,
  drawRecurrenceHarmonyDialCanvas,
  drawRecurrenceHarmonyTrendCanvas,
  type EchoWeaveHoverCell,
  type RecurrenceEchoFilter
} from './recurrenceIntuitiveCanvas';
import type { RqaResult } from '../../../services/rqaEngine';
import type {
  RecurrenceEnrichment,
  RecurrenceQualityState,
  RecurrenceTrendPoint
} from '../../../services/recurrenceDsp';

type RecurrenceIntuitiveView = 'WEAVE' | 'TREND';

interface RecurrenceIntuitiveBentoProps {
  result: RqaResult;
  enrichment: RecurrenceEnrichment;
  quality: RecurrenceQualityState;
  trend: RecurrenceTrendPoint[];
  minBeats: number;
  filterMode: RecurrenceEchoFilter;
  onChangeFilterMode: (f: RecurrenceEchoFilter) => void;
  hasBaseline: boolean;
  onSaveBaseline: () => void;
  onClearBaseline: () => void;
  isDerivedRr: boolean;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  pacerRunning: boolean;
  onTogglePacer: () => void;
  audioActive: boolean;
  onToggleAudio: () => void;
  onExportPng: () => void;
  weaveWrapRef: React.RefObject<HTMLDivElement | null>;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const RecurrenceIntuitiveBento: React.FC<RecurrenceIntuitiveBentoProps> = ({
  result,
  enrichment,
  quality,
  trend,
  minBeats,
  filterMode,
  onChangeFilterMode,
  hasBaseline,
  onSaveBaseline,
  onClearBaseline,
  isDerivedRr,
  isFrozen,
  onToggleFreeze,
  pacerRunning,
  onTogglePacer,
  audioActive,
  onToggleAudio,
  onExportPng,
  weaveWrapRef,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [intuitiveView, setIntuitiveView] = useState<RecurrenceIntuitiveView>('WEAVE');
  const [hoverCell, setHoverCell] = useState<EchoWeaveHoverCell | null>(null);

  const summary = useCalmReadout(computeRecurrenceIntuitiveSummary({
    result,
    enrichment,
    quality,
    isDerivedRr
  }));

  const coaching = buildRecurrenceIntuitiveCoaching({
    summary,
    quality,
    beats: result.beats,
    minBeats,
    isDerivedRr,
    isFrozen,
    pacerRunning
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      drawRecurrenceHarmonyDialCanvas(frame, {
        pct: summary.echoHarmonyPct,
        warmupPct: quality.warmupMatrixPct,
        tierTone: summary.tierTone,
        isDarkMode
      });
    },
    [summary.echoHarmonyPct, summary.tierTone, quality.warmupMatrixPct, isDarkMode]
  );

  const handleDrawWeave = useCallback(
    (frame: CanvasDrawContext) => {
      drawRecurrenceEchoWeaveCanvas(frame, {
        result,
        filter: filterMode,
        hoverCell,
        isDarkMode
      });
    },
    [result, filterMode, hoverCell, isDarkMode]
  );

  const handleDrawTrend = useCallback(
    (frame: CanvasDrawContext) => {
      drawRecurrenceHarmonyTrendCanvas(frame, {
        trend,
        livePct: summary.echoHarmonyPct,
        isDarkMode
      });
    },
    [trend, summary.echoHarmonyPct, isDarkMode]
  );

  const handleWeavePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!result.ok || !result.cells || result.n < 2) {
      setHoverCell(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const padX = 28;
    const padT = 10;
    const padB = 26;
    const size = Math.max(80, Math.min(rect.width - padX * 2, rect.height - padT - padB));
    const ox = (rect.width - size) / 2;
    const oy = padT + (rect.height - padT - padB - size) / 2;
    const lx = e.clientX - rect.left - ox;
    const ly = e.clientY - rect.top - oy;
    if (lx < 0 || ly < 0 || lx > size || ly > size) {
      setHoverCell(null);
      return;
    }
    const i = Math.max(0, Math.min(result.n - 1, Math.floor((lx / size) * result.n)));
    const j = Math.max(0, Math.min(result.n - 1, Math.floor((1 - ly / size) * result.n)));
    const cls = result.cells[i * result.n + j];
    setHoverCell({ i, j, lagBeats: Math.abs(i - j), cls });
  };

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

  const stripeShare = summary.flowingStripesPct ?? 0;
  const stuckShare = summary.stuckBlocksPct ?? 0;
  const balanceDenom = Math.max(1, stripeShare + stuckShare);
  const stripeBarPct = summary.ready ? Math.round((stripeShare / balanceDenom) * 100) : 50;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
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
            <div
              role="group"
              aria-label="Echo map view"
              className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button
                type="button"
                onClick={() => setIntuitiveView('WEAVE')}
                className={pillCls(intuitiveView === 'WEAVE')}
              >
                Echo Weave
              </button>
              <button
                type="button"
                onClick={() => setIntuitiveView('TREND')}
                className={pillCls(intuitiveView === 'TREND')}
              >
                5-Min Flow Trend
              </button>
            </div>
          </>
        }
        controls={
          <>
            {intuitiveView === 'WEAVE' && (
              <div
                role="group"
                aria-label="Echo weave spotlight"
                className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
              >
                <button
                  type="button"
                  onClick={() => onChangeFilterMode('ALL')}
                  className={pillCls(filterMode === 'ALL')}
                >
                  All Echoes
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFilterMode('DET')}
                  className={pillCls(filterMode === 'DET')}
                >
                  Flowing Stripes
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFilterMode('LAM')}
                  className={pillCls(filterMode === 'LAM')}
                >
                  Stuck Blocks
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onSaveBaseline}
              disabled={!quality.canSaveBaseline}
              className={`${utilBtnCls(hasBaseline)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Bookmark size={12} />
              <span>{hasBaseline ? 'Update Calm Ref' : 'Save Calm Ref'}</span>
            </button>
            {hasBaseline && (
              <button type="button" onClick={onClearBaseline} className={utilBtnCls(false)}>
                <Trash2 size={12} />
                <span>Clear</span>
              </button>
            )}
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
              <span>Pattern Tone</span>
            </button>
            <button
              type="button"
              onClick={onExportPng}
              disabled={!result.ok}
              className={`${utilBtnCls(false)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Camera size={12} />
              <span>Save Picture</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="RHYTHM ECHO HARMONY"
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[184px] sm:h-[196px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Rhythm echo harmony percentage dial"
            />
          </div>

          <div className="flex flex-col gap-1.5 my-1">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className={isDarkMode ? 'text-teal-300' : 'text-teal-700'}>
                Flowing Stripes {summary.flowingStripesPct !== null ? `${summary.flowingStripesPct}%` : '--'}
              </span>
              <span className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}>
                Stuck Blocks {summary.stuckBlocksPct !== null ? `${summary.stuckBlocksPct}%` : '--'}
              </span>
            </div>
            <div className={`h-2.5 w-full rounded-full overflow-hidden flex ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-teal-400 transition-all duration-300"
                style={{ width: `${summary.ready ? stripeBarPct : 0}%` }}
              />
              <div
                className="h-full bg-amber-400 transition-all duration-300"
                style={{ width: `${summary.ready ? 100 - stripeBarPct : 0}%` }}
              />
            </div>
          </div>

          <SegmentedReserveBar
            pct={summary.echoHarmonyPct}
            isDarkMode={isDarkMode}
            ariaLabel="Rhythm echo harmony reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {isDerivedRr ? (
            <IntuitiveDerivedRrNoticeCard featureTitle="Pattern Echoes" isDarkMode={isDarkMode} />
          ) : (
            <IntuitiveBentoCard
              title={
                intuitiveView === 'WEAVE'
                  ? 'LIVE RHYTHM ECHO WEAVE'
                  : '5-MINUTE ECHO HARMONY TREND'
              }
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {result.ok ? `${result.beats} Beats` : 'Warming Up'}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div
                ref={weaveWrapRef}
                className="w-full h-[224px] sm:h-[240px] shrink-0 cursor-crosshair"
                onPointerMove={intuitiveView === 'WEAVE' ? handleWeavePointerMove : undefined}
                onPointerLeave={intuitiveView === 'WEAVE' ? () => setHoverCell(null) : undefined}
              >
                <CanvasStage
                  themed
                  onDraw={intuitiveView === 'WEAVE' ? handleDrawWeave : handleDrawTrend}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    intuitiveView === 'WEAVE'
                      ? 'Antialiased woven tapestry of repeating heart rhythm echoes'
                      : 'Five-minute trend of rhythm echo harmony'
                  }
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="LONGEST SMOOTH RUN" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.longestRunLabel}
              </div>
              <div className={`text-xs ${subtleText}`}>
                {summary.ready ? 'Repeating cleanly' : 'Warming up'}
              </div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="RHYTHM TEXTURE" isDarkMode={isDarkMode}>
              <div
                className={`text-xl sm:text-2xl font-bold tracking-tight ${
                  summary.tierTone === 'teal'
                    ? isDarkMode
                      ? 'text-teal-300'
                      : 'text-teal-700'
                    : summary.tierTone === 'amber'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-700'
                      : headingText
                }`}
              >
                {summary.textureLabel}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.textureSub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
