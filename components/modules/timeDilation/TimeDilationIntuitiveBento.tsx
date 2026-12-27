import React, { useCallback, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import type {
  DrillMode,
  RunPhase,
  TimeDilationTrial
} from '../../../services/time_dilationDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { EyesClosedPulseFrame } from '../../shared/SensoryCueControls';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawTimeDilationDialCanvas,
  type TimeDilationIntuitiveSummary,
  type TimeDilationLiveCoaching
} from './timeDilationIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface TimeDilationIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  drillMode: DrillMode;
  setDrillMode: (mode: DrillMode) => void;
  targetSec: 15 | 30 | 60;
  setTargetSec: (sec: 15 | 30 | 60) => void;
  analogDimAfter10s: boolean;
  setAnalogDimAfter10s: React.Dispatch<React.SetStateAction<boolean>>;
  runPhase: RunPhase;
  isRunning: boolean;
  canControlPacer: boolean;
  isPacerRunning: boolean;
  onStartCalmPrepPacer: () => void;
  onPauseLinkedPacer: () => void;
  onBeginTrial: () => void;
  onRecordMark: () => void;
  onStopDrill: () => void;
  onClearTrials: () => void;
  modeTrials: TimeDilationTrial[];
  masterMuted: boolean;
  audioPrefs: {
    thetaBed: boolean;
    trialChimes: boolean;
    spokenGuide: boolean;
  };
  onToggleThetaBed: () => void;
  onUpdateAudioPrefs: (patch: Partial<{ thetaBed: boolean; trialChimes: boolean; spokenGuide: boolean }>) => void;
  onSilenceAllAudio: () => void;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  summary: TimeDilationIntuitiveSummary;
  coaching: TimeDilationLiveCoaching;
  onDrawStage: (ctx: CanvasDrawContext) => void;
  redrawKey: string;
}

export const TimeDilationIntuitiveBento: React.FC<TimeDilationIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  drillMode,
  setDrillMode,
  targetSec,
  setTargetSec,
  analogDimAfter10s,
  setAnalogDimAfter10s,
  runPhase,
  isRunning,
  canControlPacer,
  isPacerRunning,
  onStartCalmPrepPacer,
  onPauseLinkedPacer,
  onBeginTrial,
  onRecordMark,
  onStopDrill,
  onClearTrials,
  modeTrials,
  masterMuted,
  audioPrefs,
  onToggleThetaBed,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  audioNotice,
  onDismissAudioNotice,
  summary: liveSummary,
  coaching,
  onDrawStage,
  redrawKey
}) => {
  const summary = useCalmReadout(liveSummary);
  const [showSoundDrawer, setShowSoundDrawer] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode, isRunning });
  dialRef.current = { summary, isDarkMode, isRunning };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark, isRunning: running } = dialRef.current;
    drawTimeDilationDialCanvas(ctx, width, height, {
      pct: running ? null : cur.clockAccuracyPct,
      tierTone: cur.tierTone,
      active: running || cur.clockAccuracyPct !== null,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const pillGroupClass = isDarkMode
    ? 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-0.5'
    : 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-100 p-0.5';

  const activePillClass = isDarkMode
    ? 'bg-teal-500/20 text-teal-200 border border-teal-500/40'
    : 'bg-white text-teal-800 border border-teal-400/70 shadow-2xs';

  const idlePillClass = isDarkMode
    ? 'text-slate-400 hover:text-slate-200 border border-transparent'
    : 'text-slate-600 hover:text-slate-900 border border-transparent';

  const activeAudioCount =
    (audioPrefs.thetaBed && !masterMuted ? 1 : 0) +
    (audioPrefs.trialChimes && !masterMuted ? 1 : 0) +
    (audioPrefs.spokenGuide && !masterMuted ? 1 : 0);

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {!isRunning ? (
              <button
                type="button"
                onClick={onBeginTrial}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Play size={12} fill="currentColor" />
                <span>Start Time Check</span>
              </button>
            ) : runPhase === 'ACTIVE' ? (
              <div className="inline-flex max-sm:w-full flex-wrap items-center gap-1.5">
                {/* Eyes are closed: on a phone this has to be found by feel */}
                <button
                  type="button"
                  onClick={onRecordMark}
                  className="max-sm:w-full max-sm:h-28 max-sm:text-base rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  {drillMode === 'BLIND_INTERVAL' ? 'Mark Done' : 'Mark Lap'}
                  <span className="max-sm:hidden font-normal"> (Space)</span>
                </button>
                <button
                  type="button"
                  onClick={onStopDrill}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    isDarkMode
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
                      : 'bg-rose-50 border-rose-300 text-rose-800'
                  }`}
                >
                  <Square size={9} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onStopDrill}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-rose-500/15 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                    : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                }`}
              >
                <Square size={10} fill="currentColor" />
                <span>Cancel Check</span>
              </button>
            )}

            <div role="group" aria-label="Time perception mode" className={pillGroupClass}>
              {(
                [
                  { id: 'BLIND_INTERVAL', label: 'Stillness Timer' },
                  { id: 'ANALOG_ABSORPTION', label: '10s Watch Drill' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isRunning}
                  aria-pressed={drillMode === opt.id}
                  onClick={() => setDrillMode(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                    drillMode === opt.id ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        }
        controls={
          <>
            {drillMode === 'BLIND_INTERVAL' ? (
              <div role="group" aria-label="Target stillness duration" className={pillGroupClass}>
                {([15, 30, 60] as const).map(sec => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isRunning}
                    aria-pressed={targetSec === sec}
                    onClick={() => setTargetSec(sec)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap disabled:opacity-45 ${
                      targetSec === sec ? activePillClass : idlePillClass
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                aria-pressed={analogDimAfter10s}
                onClick={() => setAnalogDimAfter10s(v => !v)}
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                  analogDimAfter10s
                    ? isDarkMode
                      ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                      : 'bg-teal-50 border-teal-400 text-teal-800'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                      : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                Dim After 10s
              </button>
            )}

            {canControlPacer && (
              <button
                type="button"
                onClick={isPacerRunning ? onPauseLinkedPacer : onStartCalmPrepPacer}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                  isPacerRunning
                    ? isDarkMode
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-amber-50 border-amber-400 text-amber-900'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                      : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <Wind size={11} />
                <span>{isPacerRunning ? 'Pause Breath Guide' : '1-Min Calm Prep (6/m)'}</span>
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={() => setShowSoundDrawer(v => !v)}
              aria-expanded={showSoundDrawer}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                showSoundDrawer || activeAudioCount > 0
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {activeAudioCount > 0 ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Sounds</span>
            </button>

            {modeTrials.length > 0 && !isRunning && (
              <button
                type="button"
                onClick={onClearTrials}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <RotateCcw size={11} />
                <span>Clear</span>
              </button>
            )}
          </>
        }
      />

      <IntuitiveAudioNotice
        notice={audioNotice}
        onDismiss={onDismissAudioNotice}
        isDarkMode={isDarkMode}
      />

      {showSoundDrawer && (
        <div
          className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200 shadow-xs'
          }`}
        >
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={audioPrefs.thetaBed && !masterMuted}
                disabled={masterMuted}
                onChange={onToggleThetaBed}
                className="accent-teal-500"
              />
              <span className={headingText}>Calm Tone (7.1 Hz)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={audioPrefs.trialChimes && !masterMuted}
                disabled={masterMuted}
                onChange={e => onUpdateAudioPrefs({ trialChimes: e.target.checked })}
                className="accent-teal-500"
              />
              <span className={headingText}>Start &amp; Mark Chimes</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={audioPrefs.spokenGuide && !masterMuted}
                disabled={masterMuted}
                onChange={e => onUpdateAudioPrefs({ spokenGuide: e.target.checked })}
                className="accent-teal-500"
              />
              <span className={headingText}>Spoken Voice</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            {activeAudioCount > 0 && (
              <button
                type="button"
                onClick={onSilenceAllAudio}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                }`}
              >
                Mute All
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSoundDrawer(false)}
              className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
              }`}
            >
              Done
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="TIME FEEL & CLOCK MATCH"
          caption="Measures how closely your eyes-closed sense of time matches the real clock."
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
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
          isDarkMode={isDarkMode}
        >
          <div className="h-[184px] sm:h-[200px] w-full relative">
            <CanvasStage
              mode={isRunning ? 'continuous' : 'ondemand'}
              redrawKey={`${summary.clockAccuracyPct}-${summary.tierTone}-${isRunning}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Inner clock accuracy circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Clock Match</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>
                  {isRunning || summary.clockAccuracyPct === null ? '--' : `${summary.clockAccuracyPct}%`}
                </span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-amber-400' : 'bg-amber-500'
                  }`}
                  style={{ width: `${isRunning || summary.clockAccuracyPct === null ? 0 : summary.clockAccuracyPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Heart Calm During Check</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.calmContextPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.calmContextPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={isRunning ? null : summary.clockAccuracyPct}
                isDarkMode={isDarkMode}
                ariaLabel="Inner clock match reserve segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Horizon Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <EyesClosedPulseFrame
            intensity={isRunning ? 0.65 : 0.14}
            accentHex="#f59e0b"
            active={isRunning}
            isDarkMode={isDarkMode}
          >
            <IntuitiveBentoCard
              title={drillMode === 'BLIND_INTERVAL' ? 'INNER CLOCK HORIZON' : 'SMOOTH 10-SECOND WATCH DRILL'}
              caption={
                drillMode === 'BLIND_INTERVAL'
                  ? 'Above the line means time felt slower and wider; below means time flew by.'
                  : 'Follow the smooth hand for 10 seconds, then close your eyes and tap Mark Lap each time.'
              }
              rightHeader={
                <span className={`text-[11px] font-medium tabular-nums ${isRunning ? (isDarkMode ? 'text-amber-300' : 'text-amber-700') : subtleText}`}>
                  {isRunning ? 'Clock hidden' : drillMode === 'BLIND_INTERVAL' ? `${targetSec}s goal` : '10s laps'}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={onDrawStage}
                  redrawKey={redrawKey}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Inner clock horizon and time perception chart"
                />
              </div>
            </IntuitiveBentoCard>
          </EyesClosedPulseFrame>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="LAST CHECK RESULT" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.lastGuessDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.lastGuessSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="CALM VS BASELINE" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.compareDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.compareSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Recent Time Checks */}
      <div
        className={`rounded-2xl border min-w-0 ${
          isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200/95 shadow-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowHistory(v => !v)}
          aria-expanded={showHistory}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            Recent Time Checks ({modeTrials.length})
          </span>
          {showHistory ? (
            <ChevronUp size={15} className={subtleText} />
          ) : (
            <ChevronDown size={15} className={subtleText} />
          )}
        </button>

        {showHistory && (
          <div className="px-4 pb-3.5">
            {modeTrials.length === 0 ? (
              <p className={`text-xs ${subtleText}`}>
                No checks yet. Run a {targetSec}s Stillness Timer check to log your first result.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className={`w-full text-xs tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  <thead className={subtleText}>
                    <tr className="text-left">
                      <th className="py-1 pr-3 font-medium">Check</th>
                      <th className="py-1 pr-3 font-medium">Goal vs Real</th>
                      <th className="py-1 pr-3 font-medium">Time Feel</th>
                      <th className="py-1 font-medium">Heart Calm</th>
                    </tr>
                  </thead>
                  <tbody>
                    {modeTrials.slice(0, 10).map((t, i) => {
                      const feel =
                        t.ratio >= 1.04
                          ? `Stretched ${t.ratio.toFixed(2)}x`
                          : t.ratio <= 0.96
                            ? `Flew ${t.ratio.toFixed(2)}x`
                            : 'Matched Clock';
                      return (
                        <tr key={t.id} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-100'}>
                          <td className="py-1.5 pr-3">#{modeTrials.length - i}</td>
                          <td className="py-1.5 pr-3">
                            {t.targetSec}s goal, {t.objectiveSec.toFixed(1)}s real
                          </td>
                          <td className="py-1.5 pr-3 font-semibold">{feel}</td>
                          <td className="py-1.5">{Math.round(t.meanCoherence)}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
