import React, { useCallback, useState } from 'react';
import { BookmarkPlus, Check, Pause, Play, Square, Target, Volume2, VolumeX, Wind, X } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveSensorFallbackCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  buildSparkIntuitiveCoaching,
  computeSparkIntuitiveSummary,
  drawSparkRelaxedDialCanvas
} from './sparkIntuitiveCanvas';
import type { SparkGateState } from '../../../services/sparkDsp';
import type { PepBaseline } from './sparkPepEngine';

type SparkIntuitiveView = 'BEAT' | 'LIVE' | 'TREND';

interface SparkIntuitiveBentoProps {
  gate: SparkGateState;
  zScore: number | null;
  slope: number | null;
  activeBaseline: PepBaseline | null;
  calibActive: boolean;
  calibRemainingSec: number;
  isFrozen: boolean;
  pacerRunning: boolean;
  canDrivePacer: boolean;
  beatCueActive: boolean;
  logged: boolean;
  noticeText: string | null;
  redrawKeyEnsemble: string;
  redrawKeyLive: string;
  redrawKeyTrend: string;
  onDrawEnsemble: (frame: CanvasDrawContext) => void;
  onDrawLive: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onEnsemblePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onEnsemblePointerLeave: () => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  onTogglePacer: () => void;
  onToggleCalib: () => void;
  onClearBaseline: () => void;
  onLogCheckIn: () => void;
  onHearGap: () => void;
  onToggleBeatCue: () => void;
  onToggleFreeze: () => void;
  onDismissNotice: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const SparkIntuitiveBento: React.FC<SparkIntuitiveBentoProps> = ({
  gate,
  zScore,
  slope,
  activeBaseline,
  calibActive,
  calibRemainingSec,
  isFrozen,
  pacerRunning,
  canDrivePacer,
  beatCueActive,
  logged,
  noticeText,
  redrawKeyEnsemble,
  redrawKeyLive,
  redrawKeyTrend,
  onDrawEnsemble,
  onDrawLive,
  onDrawTrend,
  onEnsemblePointerMove,
  onEnsemblePointerLeave,
  onTrendPointerMove,
  onTrendPointerLeave,
  onTogglePacer,
  onToggleCalib,
  onClearBaseline,
  onLogCheckIn,
  onHearGap,
  onToggleBeatCue,
  onToggleFreeze,
  onDismissNotice,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [view, setView] = useState<SparkIntuitiveView>('BEAT');

  const summary = useCalmReadout(computeSparkIntuitiveSummary({
    gate,
    zScore,
    slope,
    activeBaseline,
    calibActive,
    calibRemainingSec
  }));

  const coaching = buildSparkIntuitiveCoaching({
    gate,
    zScore,
    slope,
    summary,
    calibActive,
    calibRemainingSec,
    isFrozen,
    pacerRunning
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      drawSparkRelaxedDialCanvas(frame, {
        pct: summary.relaxedPacingPct,
        warmupPct: summary.warmupPct,
        tierTone: summary.tierTone,
        isDarkMode
      });
    },
    [summary.relaxedPacingPct, summary.warmupPct, summary.tierTone, isDarkMode]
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

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {canDrivePacer && (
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
            )}
            <div
              role="group"
              aria-label="Spark-to-beat view"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button type="button" onClick={() => setView('BEAT')} className={pillCls(view === 'BEAT')}>
                Averaged Beat
              </button>
              <button type="button" onClick={() => setView('LIVE')} className={pillCls(view === 'LIVE')}>
                Live Dual Wave
              </button>
              <button type="button" onClick={() => setView('TREND')} className={pillCls(view === 'TREND')}>
                5-Min Trend
              </button>
            </div>
          </>
        }
        controls={
          <>
            <button
              type="button"
              onClick={onToggleCalib}
              disabled={!calibActive && !gate.canCalibrate}
              className={`${utilBtnCls(calibActive)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Target size={12} />
              <span>
                {calibActive
                  ? `Cancel (${calibRemainingSec}s)`
                  : activeBaseline
                    ? 'Relearn Rest'
                    : 'Learn My Rest'}
              </span>
            </button>
            {activeBaseline && !calibActive && (
              <button type="button" onClick={onClearBaseline} className={utilBtnCls(false)}>
                <X size={12} />
                <span>Forget</span>
              </button>
            )}
            {gate.canLogToMemory && (
              <button type="button" onClick={onLogCheckIn} className={utilBtnCls(logged)}>
                {logged ? <Check size={12} /> : <BookmarkPlus size={12} />}
                <span>{logged ? 'Saved' : 'Save Check-In'}</span>
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onHearGap} className={utilBtnCls(false)}>
              <Volume2 size={12} />
              <span>Hear Gap</span>
            </button>
            <button type="button" onClick={onToggleBeatCue} className={utilBtnCls(beatCueActive)}>
              {beatCueActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>{beatCueActive ? 'Sound On' : 'Beat Sound'}</span>
            </button>
            <button type="button" onClick={onToggleFreeze} className={utilBtnCls(isFrozen)}>
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              <span>{isFrozen ? 'Resume' : 'Pause'}</span>
            </button>
          </>
        }
      />

      <IntuitiveAudioNotice notice={noticeText} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="RELAXED PACING SCORE"
          isDarkMode={isDarkMode}
          className="justify-between"
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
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
              {summary.tierLabel}
            </span>
          }
        >
          <div className="w-full h-[184px] sm:h-[200px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Relaxed pacing score dial"
            />
          </div>

          <div className="grid grid-cols-[92px_1fr_32px] items-center gap-2 text-[11px] my-1">
            <span className={`truncate ${subtleText}`}>Signal Clarity</span>
            <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                }`}
                style={{ width: `${summary.clarityPct}%` }}
              />
            </div>
            <span className={`text-right font-mono tabular-nums ${subtleText}`}>{summary.clarityPct}%</span>
          </div>

          <SegmentedReserveBar
            pct={summary.relaxedPacingPct}
            isDarkMode={isDarkMode}
            ariaLabel="Relaxed pacing reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {summary.sensorUnsupported ? (
            <IntuitiveSensorFallbackCard
              badgeLabel="Dual Signal Needed"
              title="Spark-to-Beat Delay needs both heart wave and chest motion"
              description="Your connected sensor does not stream both the electrical heartbeat wave and chest motion together. Connect a Polar H10 chest strap (or enable Demo Mode) to measure this calm gap."
              isDarkMode={isDarkMode}
            />
          ) : (
            <IntuitiveBentoCard
              title={
                view === 'BEAT'
                  ? 'AVERAGED SPARK & CHEST BEAT'
                  : view === 'LIVE'
                    ? 'LIVE DUAL WAVE'
                    : '5-MINUTE GAP TREND'
              }
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {view === 'BEAT'
                    ? `${gate.beatsUsed} Beats Averaged`
                    : view === 'LIVE'
                      ? '4s Rolling Sweep'
                      : '5-Minute Window'}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div
                className="w-full h-[212px] sm:h-[232px] shrink-0"
                onPointerMove={
                  view === 'BEAT'
                    ? onEnsemblePointerMove
                    : view === 'TREND'
                      ? onTrendPointerMove
                      : undefined
                }
                onPointerLeave={
                  view === 'BEAT'
                    ? onEnsemblePointerLeave
                    : view === 'TREND'
                      ? onTrendPointerLeave
                      : undefined
                }
              >
                <CanvasStage
                  themed
                  onDraw={view === 'BEAT' ? onDrawEnsemble : view === 'LIVE' ? onDrawLive : onDrawTrend}
                  mode={isFrozen ? 'ondemand' : 'continuous'}
                  maxFps={60}
                  redrawKey={view === 'BEAT' ? redrawKeyEnsemble : view === 'LIVE' ? redrawKeyLive : redrawKeyTrend}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    view === 'BEAT'
                      ? 'Averaged electrical spark and chest beat waves'
                      : view === 'LIVE'
                        ? 'Live dual electrical spark and chest beat waves'
                        : 'Five-minute spark-to-beat delay trend'
                  }
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="SPARK-TO-BEAT GAP" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.gapValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.gapSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="5-MINUTE DIRECTION" isDarkMode={isDarkMode}>
              <div
                className={`text-xl sm:text-2xl font-bold tracking-tight ${
                  summary.directionTone === 'teal'
                    ? isDarkMode
                      ? 'text-teal-300'
                      : 'text-teal-700'
                    : summary.directionTone === 'amber'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-700'
                      : summary.directionTone === 'sky'
                        ? isDarkMode
                          ? 'text-sky-300'
                          : 'text-sky-700'
                        : headingText
                }`}
              >
                {summary.directionValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.directionSub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
