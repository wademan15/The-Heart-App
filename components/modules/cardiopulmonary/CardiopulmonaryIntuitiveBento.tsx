import React, { useCallback, useRef } from 'react';
import { Bell, BellOff, BookmarkPlus, Check, Pause, Play, Square, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  buildCardiopulmonaryIntuitiveCoachingLine,
  computeBreathHeartSyncSummary,
  createCardiopulmonaryIntuitiveAnimState,
  drawBreathHeartSyncDial,
  drawIntuitiveBreathHeartLoop
} from './cardiopulmonaryIntuitiveCanvas';
import type { OrbitFrameCache } from '../../../services/cardiopulmonaryDsp';

interface CardiopulmonaryIntuitiveBentoProps {
  cpc: number | null;
  stability: number | null;
  phaseDeg: number | null;
  breathBpm: number | null;
  locked: boolean;
  lockThreshold: number;
  isWarmingUp: boolean;
  warmupSec: number;
  warmupPct: number;
  signalNoisy: boolean;
  rrFresh: boolean;
  sourceLabel: string;
  beatsPerBreath: number | null;
  canControlPacer: boolean;
  linkedPacerRunning: boolean;
  linkedRateBpm: number | null;
  chimeOn: boolean;
  isFrozen: boolean;
  loggedAt: number | null;
  canLogToMemory: boolean;
  statusNotice: string | null;
  orbitCacheRef: React.MutableRefObject<OrbitFrameCache>;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onToggleUnifiedPacer: () => void;
  onOpenBreathPacer?: () => void;
  onChangeLockThreshold: (val: number) => void;
  onToggleChime: () => void;
  onToggleFreeze: () => void;
  onLogToMemory: () => void;
  onDismissNotice: () => void;
}

export const CardiopulmonaryIntuitiveBento: React.FC<CardiopulmonaryIntuitiveBentoProps> = ({
  cpc,
  stability,
  phaseDeg,
  breathBpm: breathBpmNow,
  locked,
  lockThreshold,
  isWarmingUp,
  warmupSec: warmupSecNow,
  warmupPct: warmupPctNow,
  signalNoisy,
  rrFresh,
  sourceLabel,
  beatsPerBreath,
  canControlPacer,
  linkedPacerRunning,
  linkedRateBpm,
  chimeOn,
  isFrozen,
  loggedAt,
  canLogToMemory,
  statusNotice,
  orbitCacheRef,
  isDarkMode,
  isHidden,
  isPowered,
  onToggleUnifiedPacer,
  onOpenBreathPacer,
  onChangeLockThreshold,
  onToggleChime,
  onToggleFreeze,
  onLogToMemory,
  onDismissNotice
}) => {
  // The printed numbers turn over together; the orbit follows every beat
  const { breathBpm, warmupSec, warmupPct } = useCalmReadout({
    breathBpm: breathBpmNow,
    warmupSec: warmupSecNow,
    warmupPct: warmupPctNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const animRef = useRef(createCardiopulmonaryIntuitiveAnimState());

  const summary = useCalmReadout(computeBreathHeartSyncSummary({
    cpc,
    stability,
    phaseDeg,
    locked,
    isWarmingUp,
    signalNoisy,
    rrFresh,
    beatsPerBreath
  }));

  const coaching = buildCardiopulmonaryIntuitiveCoachingLine({
    rrFresh,
    signalNoisy,
    isWarmingUp,
    warmupSec,
    summary,
    lockThreshold,
    pacerRunning: linkedPacerRunning
  });

  const drawRef = useRef({
    syncPct: summary.syncPct,
    lockThreshold,
    locked,
    breathBpm,
    signalNoisy,
    isFrozen,
    isDarkMode
  });
  drawRef.current = {
    syncPct: summary.syncPct,
    lockThreshold,
    locked,
    breathBpm,
    signalNoisy,
    isFrozen,
    isDarkMode
  };

  const handleDrawDial = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const d = drawRef.current;
    const atGoal = instrumentJourney.isAtGoal('cardiopulmonary');
    drawBreathHeartSyncDial({
      ctx,
      width,
      height,
      dt,
      elapsed,
      anim: animRef.current,
      syncPct: d.syncPct,
      lockThreshold: d.lockThreshold,
      locked: d.locked,
      breathBpm: d.breathBpm,
      signalNoisy: d.signalNoisy,
      isFrozen: d.isFrozen,
      isDarkMode: d.isDarkMode,
      atGoal
    });
  }, []);

  const handleDrawLoop = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const d = drawRef.current;
      drawIntuitiveBreathHeartLoop({
        ctx,
        width,
        height,
        dt,
        elapsed,
        anim: animRef.current,
        orbit: orbitCacheRef.current,
        locked: d.locked,
        isFrozen: d.isFrozen,
        signalNoisy: d.signalNoisy,
        isDarkMode: d.isDarkMode
      });
    },
    [orbitCacheRef]
  );

  const pillCls =
    summary.statusLabel === 'In Step'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : summary.statusLabel === 'Paused'
        ? isDarkMode
          ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
          : 'border-amber-300 bg-amber-50 text-amber-800'
        : isDarkMode
          ? 'border-sky-500/40 bg-sky-950/30 text-sky-300'
          : 'border-sky-300 bg-sky-50 text-sky-800';

  const btnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;

  const primaryBtnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-teal-500/60 bg-teal-950/60 text-teal-200 hover:border-teal-400 hover:bg-teal-900/60'
      : 'border-teal-600/60 bg-teal-600 text-white hover:bg-teal-700'
  }`;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={statusNotice} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          canControlPacer ? (
            <button data-breath-twin="true" type="button" onClick={onToggleUnifiedPacer} className={linkedPacerRunning ? btnCls : primaryBtnCls}>
              {linkedPacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={12} />}
              {linkedPacerRunning
                ? linkedRateBpm
                  ? `Stop Guide (${linkedRateBpm.toFixed(1)}/m)`
                  : 'Stop Guide'
                : 'Start 6/min Breath Guide'}
            </button>
          ) : undefined
        }
        controls={
          <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
            {[55, 60, 65, 75].map(goal => (
              <button
                key={goal}
                type="button"
                onClick={() => onChangeLockThreshold(goal)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors ${
                  lockThreshold === goal
                    ? isDarkMode
                      ? 'bg-slate-800 text-teal-300'
                      : 'bg-white text-teal-800 shadow-xs'
                    : subtleText
                }`}
              >
                {goal}%
              </button>
            ))}
          </div>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleChime} className={chimeOn ? primaryBtnCls : btnCls}>
              {chimeOn ? <Bell size={11} /> : <BellOff size={11} />}
              {chimeOn ? 'Chime On' : 'Chime Off'}
            </button>
            <button type="button" onClick={onLogToMemory} disabled={!canLogToMemory} className={`${btnCls} disabled:opacity-45`}>
              {loggedAt !== null ? <Check size={11} /> : <BookmarkPlus size={11} />}
              {loggedAt !== null ? 'Saved' : 'Save to Calm Journal'}
            </button>
            <button type="button" onClick={onToggleFreeze} className={btnCls}>
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume' : 'Pause'}
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Breath-Heart Sync */}
        <IntuitiveBentoCard
          title="Breath-Heart Sync"
          caption="Shows how closely your heartbeat follows your breathing."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.statusLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[212px] sm:h-[228px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Breath and heart sync dial"
              themed
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Sync Strength (Goal {lockThreshold}%)
              </span>
              <span className={`text-xs font-semibold ${summary.syncPct !== null ? 'font-mono tabular-nums' : ''} ${headingText}`}>
                {summary.syncPct !== null ? `${summary.syncPct}%` : summary.statusLabel}
              </span>
            </div>

            <SegmentedReserveBar showsJourney pct={summary.syncPct} isDarkMode={isDarkMode} ariaLabel="Breath-heart sync strength gauge" />

            {isWarmingUp && rrFresh && !signalNoisy && (
              <div className="space-y-1 pt-1">
                <div className={`flex items-center justify-between text-[10px] ${subtleText}`}>
                  <span>Warming up</span>
                  <span className="font-mono tabular-nums">{Math.round(warmupSec)} / 32s</span>
                </div>
                <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-full bg-sky-500 transition-[width] duration-300"
                    style={{ width: `${Math.max(4, Math.round(warmupPct))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Live Breath-vs-Heart Loop + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title="Live Breath-vs-Heart Loop"
            caption="A smooth, repeating oval shows your heart and lungs moving in step."
            rightHeader={
              <span className={`text-[10px] whitespace-nowrap ${subtleText}`}>
                {isFrozen ? 'Paused' : sourceLabel}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            <div className="w-full h-[192px] sm:h-[208px]">
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={handleDrawLoop}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Live breath versus heart loop"
                themed
              />
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Loop Steadiness & Timing */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Loop Steadiness
                </span>
                <span className={`text-[11px] ${subtleText}`}>Consistency</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {summary.steadinessPct !== null ? `${summary.steadinessPct}%` : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>steady</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>{summary.timingCue}</span>
            </IntuitiveBentoCard>

            {/* Tile 2: Breathing Pace */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Breathing Pace
                </span>
                {onOpenBreathPacer && (
                  <button
                    type="button"
                    onClick={onOpenBreathPacer}
                    className={`text-[11px] font-semibold hover:underline whitespace-nowrap shrink-0 ${
                      isDarkMode ? 'text-teal-300' : 'text-teal-700'
                    }`}
                  >
                    Breath Studio
                  </button>
                )}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {breathBpm !== null ? breathBpm : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>breaths/min</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>{summary.beatsPerBreathLabel}</span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
