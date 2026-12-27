import React, { useCallback, useRef } from 'react';
import { Bookmark, Pause, Play, Trash2, Volume2, VolumeX } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveRrOnlyFallbackCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  computeLoopIntuitiveSummary,
  drawLoopOverlapDialCanvas
} from './loopIntuitiveCanvas';

type LoopViewMode = 'beat' | 'sweep';

interface LoopIntuitiveBentoProps {
  sourceMode: string;
  isFresh: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  sqiGated: boolean;
  isStale: boolean;
  isFrozen: boolean;
  consistency: number | null;
  openness: number | null;
  beats: number;
  oddCount: number;
  view: LoopViewMode;
  phaseColorOn: boolean;
  hasSavedTemplate: boolean;
  isDemoRefActive: boolean;
  canCaptureRef: boolean;
  confirmClear: boolean;
  audioOn: boolean;
  audioNotice: string | null;
  onChangeView: (v: LoopViewMode) => void;
  onTogglePhaseColor: () => void;
  onSetTemplate: () => void;
  onClearTemplate: () => void;
  onToggleFreeze: () => void;
  onToggleAudio: () => void;
  onDismissAudioNotice: () => void;
  onDrawLoop: (frame: CanvasDrawContext) => void;
  onOpenPulse?: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const LoopIntuitiveBento: React.FC<LoopIntuitiveBentoProps> = ({
  sourceMode,
  isFresh,
  isWarmingUp,
  warmupPct,
  sqiGated,
  isStale,
  isFrozen,
  consistency: consistencyNow,
  openness: opennessNow,
  beats: beatsNow,
  oddCount: oddCountNow,
  view,
  phaseColorOn,
  hasSavedTemplate,
  isDemoRefActive,
  canCaptureRef,
  confirmClear,
  audioOn,
  audioNotice,
  onChangeView,
  onTogglePhaseColor,
  onSetTemplate,
  onClearTemplate,
  onToggleFreeze,
  onToggleAudio,
  onDismissAudioNotice,
  onDrawLoop,
  onOpenPulse,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  // The printed numbers turn over together; the loop follows every beat
  const { consistency, openness, beats, oddCount } = useCalmReadout({
    consistency: consistencyNow,
    openness: opennessNow,
    beats: beatsNow,
    oddCount: oddCountNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const summary = useCalmReadout(computeLoopIntuitiveSummary({
    sourceMode,
    isFresh,
    isWarmingUp,
    warmupPct,
    sqiGated,
    isStale,
    isFrozen,
    consistency,
    openness,
    beats,
    oddCount,
    hasSavedTemplate,
    isDemoRefActive
  }));

  const dialRef = useRef({
    loopMatchPct: summary.loopMatchPct,
    warmupPct,
    isWarmingUp,
    isDarkMode,
    isFrozen
  });
  dialRef.current = {
    loopMatchPct: summary.loopMatchPct,
    warmupPct,
    isWarmingUp,
    isDarkMode,
    isFrozen
  };

  const handleDrawDial = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const d = dialRef.current;
    drawLoopOverlapDialCanvas({
      ctx,
      width,
      height,
      elapsed,
      loopMatchPct: d.loopMatchPct,
      atGoal: instrumentJourney.isAtGoal('loop'),
      warmupPct: d.warmupPct,
      isWarmingUp: d.isWarmingUp,
      isDarkMode: d.isDarkMode,
      isFrozen: d.isFrozen
    });
  }, []);

  const pillCls =
    summary.tierTone === 'teal'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : summary.tierTone === 'amber'
        ? isDarkMode
          ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
          : 'border-amber-300 bg-amber-50 text-amber-800'
        : isDarkMode
          ? 'border-sky-500/40 bg-sky-950/30 text-sky-300'
          : 'border-sky-300 bg-sky-50 text-sky-800';

  const btnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;

  const primaryBtnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-teal-500/60 bg-teal-950/60 text-teal-200 hover:border-teal-400 hover:bg-teal-900/60'
      : 'border-teal-600/60 bg-teal-600 text-white hover:bg-teal-700'
  }`;

  const isRrOnlyStrap = sourceMode === 'BLE_HRM' && !isFrozen;
  const steadyBeats = Math.max(0, beats - Math.max(0, oddCount));

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={audioNotice} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={{ tone: summary.tierTone, text: summary.statusLine }}
        primary={
          <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
            {(
              [
                { id: 'beat' as LoopViewMode, label: 'Last 8 Loops' },
                { id: 'sweep' as LoopViewMode, label: 'Live Ribbon' }
              ] as const
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeView(opt.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  view === opt.id
                    ? isDarkMode
                      ? 'bg-slate-800 text-teal-300'
                      : 'bg-white text-teal-800 shadow-xs'
                    : subtleText
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
        controls={
          <>
            <button type="button" onClick={onTogglePhaseColor} className={phaseColorOn ? primaryBtnCls : btnCls}>
              Spark &amp; recovery
            </button>
            <button
              type="button"
              onClick={onSetTemplate}
              disabled={!canCaptureRef}
              className={hasSavedTemplate ? primaryBtnCls : btnCls}
            >
              <Bookmark size={11} />
              {hasSavedTemplate ? 'Update Calm Loop' : 'Save Calm Loop'}
            </button>
            {hasSavedTemplate && (
              <button type="button" onClick={onClearTemplate} className={btnCls}>
                <Trash2 size={11} />
                {confirmClear ? 'Confirm Clear' : 'Clear'}
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleFreeze} className={btnCls}>
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume' : 'Pause'}
            </button>
            <button type="button" onClick={onToggleAudio} className={audioOn ? primaryBtnCls : btnCls}>
              {audioOn ? <Volume2 size={11} /> : <VolumeX size={11} />}
              Loop Tone
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Loop Overlap Match */}
        <IntuitiveBentoCard
          title="Loop Overlap Match"
          caption="Loops stacking tightly on one path show steady beat shape."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.tierLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[196px] sm:h-[212px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Heartbeat loop overlap match dial"
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Shape Match
              </span>
              <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                {summary.loopMatchPct !== null ? `${summary.loopMatchPct}%` : summary.tierLabel}
              </span>
            </div>
            <SegmentedReserveBar
              showsJourney
              pct={summary.loopMatchPct !== null ? summary.loopMatchPct : isWarmingUp ? warmupPct : null}
              isDarkMode={isDarkMode}
              ariaLabel="Heartbeat loop shape match gauge"
            />
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Live Heartbeat Loop + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {isRrOnlyStrap ? (
            <IntuitiveRrOnlyFallbackCard
              featureTitle="Heart Loop"
              isDarkMode={isDarkMode}
              onOpenPulse={onOpenPulse}
            />
          ) : (
            <IntuitiveBentoCard
              title="Live Heartbeat Loop"
              caption="One steady loop per heartbeat - no overlapping wobble means clean contact."
              isDarkMode={isDarkMode}
            >
              <div className={`w-full h-[224px] sm:h-[244px] rounded-xl border overflow-hidden ${innerSurface}`}>
                <CanvasStage
                  themed
                  mode="continuous"
                  maxFps={60}
                  onDraw={onDrawLoop}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Live folded heartbeat loop"
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Shape Consistency
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {summary.loopMatchPct !== null ? `${summary.loopMatchPct}%` : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>match</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {hasSavedTemplate
                  ? isDemoRefActive
                    ? 'vs demo reference loop'
                    : 'vs your saved calm loop'
                  : 'vs recent beats'}
              </span>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Steady Beats
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {beats > 0 ? `${steadyBeats} of ${beats}` : '--'}
                </span>
                {summary.steadyBeatPct !== null && (
                  <span className={`text-xs ${subtleText}`}>({summary.steadyBeatPct}%)</span>
                )}
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {summary.opennessPct !== null
                  ? `Loop openness: ${summary.opennessPct}%`
                  : 'Waiting for clean beats'}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
