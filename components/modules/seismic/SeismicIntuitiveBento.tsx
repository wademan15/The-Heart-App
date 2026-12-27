import React, { useCallback, useState } from 'react';
import { Bookmark, Headphones, Pause, Play, Square, Volume2, VolumeX, Wind, X } from 'lucide-react';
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
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  buildSeismicIntuitiveCoaching,
  computeSeismicIntuitiveSummary,
  drawSeismicIntuitiveTrendCanvas,
  drawSeismicSingleBeatCanvas,
  drawSeismicValveClarityDialCanvas
} from './seismicIntuitiveCanvas';
import type {
  SeismicBaseline,
  SeismicHistoryPoint,
  SeismicOperationalState,
  SeismicProvenance,
  SeismicRawSnapshot
} from '../../../services/seismicDsp';

type SeismicIntuitiveView = 'BEAT' | 'WAVE' | 'TREND';

interface SeismicIntuitiveBentoProps {
  snap: SeismicRawSnapshot;
  opState: SeismicOperationalState;
  provenance: SeismicProvenance;
  history: SeismicHistoryPoint[];
  activeBaseline: SeismicBaseline | null;
  streakSec: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isAccActive?: boolean;
  isFrozen: boolean;
  pacerRunning: boolean;
  canDrivePacer: boolean;
  audioActive: boolean;
  isMasterMuted: boolean;
  noticeText: string | null;
  fiducialsValid: boolean;
  onDrawLiveWave: (frame: CanvasDrawContext) => void;
  onTogglePacer: () => void;
  onSaveCalmRef: () => void;
  onClearCalmRef: () => void;
  onHearPreview: () => void;
  onToggleAudio: () => void;
  onToggleFreeze: () => void;
  onDismissNotice: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const SeismicIntuitiveBento: React.FC<SeismicIntuitiveBentoProps> = ({
  snap,
  opState,
  provenance,
  history,
  activeBaseline,
  streakSec,
  isConnected,
  isSimulating,
  isAccActive,
  isFrozen,
  pacerRunning,
  canDrivePacer,
  audioActive,
  isMasterMuted,
  noticeText,
  fiducialsValid,
  onDrawLiveWave,
  onTogglePacer,
  onSaveCalmRef,
  onClearCalmRef,
  onHearPreview,
  onToggleAudio,
  onToggleFreeze,
  onDismissNotice,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [view, setView] = useState<SeismicIntuitiveView>('BEAT');

  const summary = useCalmReadout(computeSeismicIntuitiveSummary({
    snap,
    opState,
    provenance,
    activeBaseline,
    streakSec,
    isConnected,
    isSimulating,
    isAccActive
  }));

  const beatsAveraged = useCalmReadout(snap.beats);

  const coaching = buildSeismicIntuitiveCoaching({
    snap,
    opState,
    summary,
    isFrozen,
    pacerRunning
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      const atGoal = instrumentJourney.isAtGoal('seismic');
      drawSeismicValveClarityDialCanvas(frame, {
        pct: summary.valveClarityPct,
        warmupPct: summary.warmupPct,
        tierTone: summary.tierTone,
        isDarkMode,
        atGoal
      });
    },
    [summary.valveClarityPct, summary.warmupPct, summary.tierTone, isDarkMode]
  );

  const handleDrawBeat = useCallback(
    (frame: CanvasDrawContext) => {
      drawSeismicSingleBeatCanvas(frame, { snap, activeBaseline, isDarkMode });
    },
    [snap, activeBaseline, isDarkMode]
  );

  const handleDrawTrend = useCallback(
    (frame: CanvasDrawContext) => {
      drawSeismicIntuitiveTrendCanvas(frame, { history, activeBaseline, isDarkMode });
    },
    [history, activeBaseline, isDarkMode]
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
              aria-label="Valve motion view"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button type="button" onClick={() => setView('BEAT')} className={pillCls(view === 'BEAT')}>
                Single Beat Shape
              </button>
              <button type="button" onClick={() => setView('WAVE')} className={pillCls(view === 'WAVE')}>
                Live Valve Wave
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
              onClick={onSaveCalmRef}
              disabled={!fiducialsValid}
              className={`${utilBtnCls(Boolean(activeBaseline))} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Bookmark size={12} />
              <span>{activeBaseline ? 'Update Calm Ref' : 'Save Calm Ref'}</span>
            </button>
            {activeBaseline && (
              <button type="button" onClick={onClearCalmRef} className={utilBtnCls(false)}>
                <X size={12} />
                <span>Clear</span>
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={onHearPreview}
              disabled={isMasterMuted}
              className={`${utilBtnCls(false)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Volume2 size={12} />
              <span>Hear Lub-Dub</span>
            </button>
            <button type="button" onClick={onToggleAudio} className={utilBtnCls(audioActive)}>
              {isMasterMuted ? <VolumeX size={12} /> : <Headphones size={12} />}
              <span>{audioActive ? 'Sound On' : 'Live Sound'}</span>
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
          title="VALVE TAP CLARITY"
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
          <div className="w-full h-[180px] sm:h-[196px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Valve tap clarity percentage dial"
            />
          </div>

          <div className="flex flex-col gap-2 my-1">
            {[
              { label: 'Tap Sharpness', pct: summary.ready ? summary.valvePct : null },
              { label: 'Chest Stillness', pct: snap.hasData ? summary.stillnessPct : null }
            ].map(bar => (
              <div key={bar.label} className="grid grid-cols-[96px_1fr_32px] items-center gap-2 text-[11px]">
                <span className={`truncate ${subtleText}`}>{bar.label}</span>
                <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                    }`}
                    style={{ width: `${bar.pct ?? 0}%` }}
                  />
                </div>
                <span className={`text-right font-mono tabular-nums ${subtleText}`}>{bar.pct === null ? '--' : `${bar.pct}%`}</span>
              </div>
            ))}
          </div>

          <SegmentedReserveBar
            showsJourney
            pct={summary.valveClarityPct}
            isDarkMode={isDarkMode}
            ariaLabel="Valve tap clarity reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {summary.sensorMissing ? (
            <IntuitiveSensorFallbackCard
              badgeLabel="Chest Motion Needed"
              title="Valve Motion needs a chest-motion strap"
              description="Your connected sensor does not stream chest vibration data right now. Connect a Polar H10 strap (or enable Demo Mode) to watch both valve taps live."
              isDarkMode={isDarkMode}
            />
          ) : (
            <IntuitiveBentoCard
              title={
                view === 'BEAT'
                  ? 'SINGLE BEAT VALVE SHAPE'
                  : view === 'WAVE'
                    ? 'LIVE CHEST VALVE WAVE'
                    : '5-MINUTE CLARITY TREND'
              }
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {view === 'BEAT'
                    ? `${beatsAveraged} Beats Averaged`
                    : view === 'WAVE'
                      ? 'Smooth 4.5s Window'
                      : `${history.length} Samples`}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div className="w-full h-[212px] sm:h-[232px] shrink-0">
                <CanvasStage
                  themed
                  onDraw={view === 'BEAT' ? handleDrawBeat : view === 'WAVE' ? onDrawLiveWave : handleDrawTrend}
                  mode={isFrozen ? 'ondemand' : 'continuous'}
                  maxFps={60}
                  redrawKey={`${snap.version}-${view}-${isFrozen}-${isDarkMode}-${history.length}`}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    view === 'BEAT'
                      ? 'Averaged single heartbeat showing first tap lub and second tap dub'
                      : view === 'WAVE'
                        ? 'Live scrolling chest valve vibration wave'
                        : 'Five-minute valve tap clarity trend'
                  }
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="LUB-TO-DUB SQUEEZE" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.squeezeValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.squeezeSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="QUIET CHEST STREAK" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${summary.valveClarityPct !== null ? (isDarkMode ? 'text-teal-300' : 'text-teal-700') : headingText}`}>
                {summary.streakValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.streakSub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
