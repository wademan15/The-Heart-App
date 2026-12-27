import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Headphones,
  Image as ImageIcon,
  Lock,
  Play,
  Square,
  Unlock,
  VolumeX
} from 'lucide-react';
import type { LabSession, LabTrial } from '../../../services/prestimulus_labDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawPreStimulusReadinessDialCanvas,
  type PreStimulusIntuitiveStageMode,
  type PreStimulusIntuitiveSummary,
  type PreStimulusLiveCoaching
} from './prestimulusIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface PreStimulusIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  phase: 'IDLE' | 'BASELINE' | 'ANTICIPATION' | 'STIMULUS' | 'COOLDOWN' | 'COMPLETE';
  isRunning: boolean;
  canStartProtocol: boolean;
  startButtonTitle: string;
  plannedTrials: 10 | 20 | 30;
  currentTrialIdx: number;
  sealed: boolean;
  hideResults: boolean;
  scope: 'session' | 'all';
  setScope: (scope: 'session' | 'all') => void;
  completedSessionsCount: number;
  scopeTrials: LabTrial[];
  sessions: LabSession[];
  activeSessionId: string | null;
  effectiveAudioOn: boolean;
  masterMuted: boolean;
  volume: number;
  onStartProtocol: () => void;
  onStopProtocol: () => void;
  onUpdateSettings: (patch: Partial<{ plannedTrials: 10 | 20 | 30; sealed: boolean; volume: number }>) => void;
  onToggleAudio: () => void;
  onExportPng: () => void;
  onSelectSession: (id: string) => void;
  statusNoticeText: string | null;
  summary: PreStimulusIntuitiveSummary;
  coaching: PreStimulusLiveCoaching;
  drawStage: (ctx: CanvasDrawContext) => void;
  drawChart: (ctx: CanvasDrawContext) => void;
  stageRedrawKey: string;
  chartRedrawKey: string;
  chartWrapRef: React.RefObject<HTMLDivElement | null>;
  curvesReady: boolean;
  evidencePanel: React.ReactNode;
  experimentSwitch: React.ReactNode;
}

const signed = (v: number, digits = 2): string => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

export const PreStimulusIntuitiveBento: React.FC<PreStimulusIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  phase,
  isRunning,
  canStartProtocol,
  startButtonTitle,
  plannedTrials,
  currentTrialIdx,
  sealed,
  hideResults,
  scope,
  setScope,
  completedSessionsCount,
  scopeTrials,
  sessions,
  activeSessionId,
  effectiveAudioOn,
  masterMuted,
  volume,
  onStartProtocol,
  onStopProtocol,
  onUpdateSettings,
  onToggleAudio,
  onExportPng,
  onSelectSession,
  statusNoticeText,
  summary: liveSummary,
  coaching,
  drawStage,
  drawChart,
  stageRedrawKey,
  chartRedrawKey,
  chartWrapRef,
  curvesReady,
  evidencePanel,
  experimentSwitch
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<PreStimulusIntuitiveStageMode>('screen');
  const [showPastRounds, setShowPastRounds] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  // Auto-switch stage: Picture Screen while running, Reaction Curve upon completion
  useEffect(() => {
    if (isRunning) {
      setStageMode('screen');
    } else if (phase === 'COMPLETE' && !hideResults) {
      setStageMode('curve');
    }
  }, [isRunning, phase, hideResults]);

  const dialRef = useRef({ summary, isDarkMode, isRunning });
  dialRef.current = { summary, isDarkMode, isRunning };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark, isRunning: running } = dialRef.current;
    drawPreStimulusReadinessDialCanvas(ctx, width, height, {
      pct: cur.dialPct,
      caption: cur.dialCaption,
      tierTone: cur.tierTone,
      active: running || cur.dialPct !== null,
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

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {experimentSwitch}
            {!isRunning ? (
              <button
                type="button"
                disabled={!canStartProtocol}
                onClick={onStartProtocol}
                title={startButtonTitle}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Play size={12} fill="currentColor" />
                <span>{phase === 'COMPLETE' ? 'Go Again' : 'Start Hunch Check'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStopProtocol}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-rose-500/15 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                    : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                }`}
              >
                <Square size={10} fill="currentColor" />
                <span>Stop ({currentTrialIdx + 1}/{plannedTrials})</span>
              </button>
            )}

            <div role="group" aria-label="Heart hunch view" className={pillGroupClass}>
              {(
                [
                  { id: 'screen', label: 'Picture Screen' },
                  { id: 'curve', label: 'Reaction Curve' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={stageMode === opt.id}
                  onClick={() => setStageMode(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    stageMode === opt.id ? activePillClass : idlePillClass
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
            <div role="group" aria-label="Number of surprise pictures" className={pillGroupClass}>
              {([10, 20, 30] as const).map(n => (
                <button
                  key={n}
                  type="button"
                  disabled={isRunning}
                  aria-pressed={plannedTrials === n}
                  onClick={() => onUpdateSettings({ plannedTrials: n })}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap disabled:opacity-45 ${
                    plannedTrials === n ? activePillClass : idlePillClass
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>

            {completedSessionsCount > 0 && (
              <div role="group" aria-label="Round scope" className={pillGroupClass}>
                {(
                  [
                    { id: 'session', label: 'This Session' },
                    { id: 'all', label: 'All Counted' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={scope === opt.id}
                    onClick={() => setScope(opt.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                      scope === opt.id ? activePillClass : idlePillClass
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={isRunning}
              aria-pressed={sealed}
              onClick={() => onUpdateSettings({ sealed: !sealed })}
              title={sealed ? 'Results open when the last picture is done' : 'Results show as you go. This session will not count toward the total.'}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap disabled:opacity-45 ${
                sealed
                  ? isDarkMode
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-amber-50 border-amber-400 text-amber-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {sealed ? <Lock size={11} /> : <Unlock size={11} />}
              <span>{sealed ? 'Keep Sealed' : 'Show Live'}</span>
            </button>
          </>
        }
        utilities={
          <>
            <button
              type="button"
              aria-pressed={effectiveAudioOn}
              onClick={onToggleAudio}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                effectiveAudioOn
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {masterMuted ? <VolumeX size={12} /> : <Headphones size={12} />}
              <span>Trial Sounds</span>
            </button>

            {sessions.length > 0 && (
              <button
                type="button"
                onClick={onExportPng}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <ImageIcon size={11} />
                <span>Save Picture</span>
              </button>
            )}
          </>
        }
      />

      {effectiveAudioOn && (
        <div
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-3 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/90 border-slate-800/80' : 'bg-white border-slate-200'
          }`}
        >
          <span className={subtleText}>Trial Sound Volume</span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(volume * 100)}
              onChange={e => onUpdateSettings({ volume: Number(e.target.value) / 100 })}
              aria-label="Trial sound volume"
              className="w-28 accent-teal-500 cursor-pointer"
            />
            <span className={`font-semibold tabular-nums w-9 text-right ${headingText}`}>
              {Math.round(volume * 100)}%
            </span>
          </div>
        </div>
      )}

      {statusNoticeText && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-1.5 text-xs ${
            isDarkMode
              ? 'bg-amber-950/30 border-amber-500/35 text-amber-200'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          {statusNoticeText}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="SIGNAL & HUNCH CHECK"
          caption="Checks whether heart shifts beat a fair coin flip once 10 clean rounds finish."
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
              redrawKey={`${summary.dialPct}-${summary.dialCaption}-${summary.tierTone}-${isRunning}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Heart hunch progress and fair-chance circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Clean Beat Coverage</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.cleanCoveragePct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.cleanCoveragePct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Rounds Completed</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.roundsProgressPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.roundsProgressPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.dialPct}
                isDarkMode={isDarkMode}
                ariaLabel="Heart hunch check reserve segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={stageMode === 'screen' ? 'SURPRISE PICTURE SCREEN' : 'BEFORE-PICTURE HEART CURVE'}
            caption={
              stageMode === 'screen'
                ? 'Rest, wait 5 seconds, then view a calm or startling scene chosen by a fair coin flip.'
                : 'Average heart-rate shift before and after calm vs startling pictures.'
            }
            rightHeader={
              <span className={`text-[11px] font-medium tabular-nums ${subtleText}`}>
                {hideResults
                  ? 'Results sealed'
                  : isRunning
                    ? `Round ${currentTrialIdx + 1} of ${plannedTrials}`
                    : `${scopeTrials.length} picture${scopeTrials.length === 1 ? '' : 's'}`}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            {stageMode === 'screen' ? (
              <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                <CanvasStage
                  onDraw={drawStage}
                  mode={isRunning ? 'continuous' : 'ondemand'}
                  redrawKey={stageRedrawKey}
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Surprise picture fixation screen"
                />
              </div>
            ) : (
              <div
                ref={chartWrapRef}
                className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}
              >
                <CanvasStage
                  onDraw={drawChart}
                  mode={curvesReady && !hideResults ? 'continuous' : 'ondemand'}
                  redrawKey={chartRedrawKey}
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Heart-rate shift curve before and after pictures"
                />
              </div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="EARLY HEART SHIFT" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.shiftDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.shiftSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="FAIR-CHANCE CHECK" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.chanceDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.chanceSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {evidencePanel}

      {/* Collapsible Past Rounds */}
      <div
        className={`rounded-2xl border min-w-0 ${
          isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200/95 shadow-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowPastRounds(v => !v)}
          aria-expanded={showPastRounds}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            Past Rounds ({sessions.length})
          </span>
          {showPastRounds ? (
            <ChevronUp size={15} className={subtleText} />
          ) : (
            <ChevronDown size={15} className={subtleText} />
          )}
        </button>

        {showPastRounds && (
          <div className="px-4 pb-3.5 flex flex-col gap-3">
            {sessions.length === 0 ? (
              <p className={`text-xs ${subtleText}`}>
                No completed rounds yet. Start a {plannedTrials}-picture check to log your first session.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className={`w-full text-xs tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  <thead className={subtleText}>
                    <tr className="text-left">
                      <th className="py-1 pr-3 font-medium">When</th>
                      <th className="py-1 pr-3 font-medium">Pictures</th>
                      <th className="py-1 pr-3 font-medium">Results</th>
                      <th className="py-1 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.slice().reverse().slice(0, 8).map(sess => (
                      <tr
                        key={sess.id}
                        onClick={() => {
                          onSelectSession(sess.id);
                          setScope('session');
                        }}
                        className={`cursor-pointer ${
                          isDarkMode ? 'border-t border-slate-800/70 hover:bg-slate-800/40' : 'border-t border-slate-100 hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-1.5 pr-3">
                          {new Date(sess.startedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                        </td>
                        <td className="py-1.5 pr-3">{sess.trials.length}/{sess.plannedTrials}</td>
                        <td className="py-1.5 pr-3">{sess.sealed ? 'Sealed' : 'Open'}</td>
                        <td className="py-1.5">
                          {sess.id === activeSessionId
                            ? 'Active'
                            : sess.completed
                              ? sess.protocolVersion === undefined
                                ? 'Earlier method'
                                : sess.persisted === false
                                  ? 'Practice, not saved'
                                  : sess.sealed
                                    ? 'Counted'
                                    : 'Shown live, not counted'
                              : 'Stopped early'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!hideResults && scopeTrials.length > 0 && (
              <div className="overflow-x-auto">
                <table className={`w-full text-xs tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  <thead className={subtleText}>
                    <tr className="text-left">
                      <th className="py-1 pr-3 font-medium">#</th>
                      <th className="py-1 pr-3 font-medium">Picture</th>
                      <th className="py-1 pr-3 font-medium">Before Shift</th>
                      <th className="py-1 font-medium">Counted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scopeTrials.slice(-8).reverse().map((tr, i) => (
                      <tr key={`${tr.timestamp}-${i}`} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-100'}>
                        <td className="py-1.5 pr-3">{tr.trialIndex}</td>
                        <td className="py-1.5 pr-3 font-semibold">
                          {tr.stimulusType === 'AROUSING' ? 'Startling' : 'Calm'}
                        </td>
                        <td className="py-1.5 pr-3">{signed(tr.preHrDelta, 2)} beats/min</td>
                        <td className="py-1.5">{tr.excluded ? 'Skipped' : 'Yes'}</td>
                      </tr>
                    ))}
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
