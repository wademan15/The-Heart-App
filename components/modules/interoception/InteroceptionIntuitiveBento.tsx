import React, { useCallback, useRef, useState } from 'react';
import {
  Check,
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
  InteroTab,
  MaiaCalibrationSummary,
  MaiaScores,
  SchandryPhase,
  SchandryTrial,
  WhiteheadPhase,
  WhiteheadTrial
} from '../../../services/interoception_labDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { EyesClosedPulseFrame } from '../../shared/SensoryCueControls';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveRrOnlyFallbackCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useShownHeartRate } from '../../../hooks/useSettled';
import {
  drawInteroSenseDialCanvas,
  type InteroIntuitiveStageMode,
  type InteroIntuitiveSummary,
  type InteroLiveCoaching
} from './interoceptionIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface InteroceptionIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  tab: InteroTab;
  setTab: (tab: InteroTab) => void;
  windowSec: 25 | 35 | 45;
  setWindowSec: (sec: 25 | 35 | 45) => void;
  schandryPhase: SchandryPhase;
  whPhase: WhiteheadPhase;
  whTonesPlayed: number;
  countedInput: string;
  setCountedInput: (v: string) => void;
  bpm: number;
  hasLiveSignal: boolean;
  isBlinded: boolean;
  isRunningActive: boolean;
  whiteheadTimingValid: boolean;
  exhaleGatedFocus: boolean;
  onToggleExhaleGate: () => void;
  pacerActive: boolean;
  onTogglePacer: () => void;
  isMasterMuted: boolean;
  audioPrefs: {
    whiteheadTones: boolean;
    protocolChimes: boolean;
    spokenGuide: boolean;
  };
  onUpdateAudioPrefs: (patch: Partial<{ whiteheadTones: boolean; protocolChimes: boolean; spokenGuide: boolean }>) => void;
  onMuteAllLocalAudio: () => void;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  canStartSchandry: boolean;
  canStartWhitehead: boolean;
  onStartSchandry: () => void;
  onSubmitSchandryCount: (e: React.FormEvent) => void;
  onStartWhitehead: () => void;
  onSubmitWhiteheadJudgment: (choice: 'SYNC_200' | 'DELAY_500') => void;
  onCancelActiveProtocol: () => void;
  onClearActiveTrials: () => void;
  activeSchandryTrials: SchandryTrial[];
  activeWhTrials: WhiteheadTrial[];
  trendPointsCount: number;
  maiaScores: MaiaScores;
  maiaCalib: MaiaCalibrationSummary;
  onUpdateMaia: (field: keyof MaiaScores, val: number) => void;
  summary: InteroIntuitiveSummary;
  coaching: InteroLiveCoaching;
  drawInteroCanvas: (ctx: CanvasDrawContext) => void;
  drawTrendCanvas: (ctx: CanvasDrawContext) => void;
  redrawKey: string;
}

export const InteroceptionIntuitiveBento: React.FC<InteroceptionIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  tab,
  setTab,
  windowSec,
  setWindowSec,
  schandryPhase,
  whPhase,
  countedInput,
  setCountedInput,
  bpm: bpmNow,
  hasLiveSignal,
  isBlinded,
  isRunningActive,
  whiteheadTimingValid,
  exhaleGatedFocus,
  onToggleExhaleGate,
  pacerActive,
  onTogglePacer,
  isMasterMuted,
  audioPrefs,
  onUpdateAudioPrefs,
  onMuteAllLocalAudio,
  audioNotice,
  onDismissAudioNotice,
  canStartSchandry,
  canStartWhitehead,
  onStartSchandry,
  onSubmitSchandryCount,
  onStartWhitehead,
  onSubmitWhiteheadJudgment,
  onCancelActiveProtocol,
  onClearActiveTrials,
  activeSchandryTrials,
  activeWhTrials,
  trendPointsCount,
  maiaScores,
  maiaCalib,
  onUpdateMaia,
  summary: liveSummary,
  coaching,
  drawInteroCanvas,
  drawTrendCanvas,
  redrawKey
}) => {
  const bpm = useShownHeartRate(bpmNow) ?? 0;
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<InteroIntuitiveStageMode>('ring');
  const [showSoundDrawer, setShowSoundDrawer] = useState(false);
  const [showConfidenceCard, setShowConfidenceCard] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode, isBlinded });
  dialRef.current = { summary, isDarkMode, isBlinded };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark, isBlinded: blind } = dialRef.current;
    drawInteroSenseDialCanvas(ctx, width, height, {
      pct: cur.innerSensePct,
      caption: cur.dialCaption,
      tierTone: cur.tierTone,
      active: blind || cur.innerSensePct !== null,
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

  const activeCount = tab === 'SCHANDRY' ? activeSchandryTrials.length : activeWhTrials.length;
  const activeAudioCount =
    (audioPrefs.whiteheadTones && !isMasterMuted ? 1 : 0) +
    (audioPrefs.protocolChimes && !isMasterMuted ? 1 : 0) +
    (audioPrefs.spokenGuide && !isMasterMuted ? 1 : 0);

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {tab === 'SCHANDRY' ? (
              schandryPhase === 'IDLE' ? (
                <button
                  type="button"
                  disabled={!canStartSchandry}
                  onClick={onStartSchandry}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Play size={12} fill="currentColor" />
                  <span>Start {windowSec}s Count</span>
                </button>
              ) : schandryPhase === 'INPUT' ? (
                <form onSubmit={onSubmitSchandryCount} className="inline-flex flex-wrap items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={200}
                    autoFocus
                    value={countedInput}
                    onChange={e => setCountedInput(e.target.value)}
                    placeholder="Beats felt"
                    aria-label="Heartbeats felt"
                    className={`w-24 rounded-xl border px-2.5 py-1 text-xs tabular-nums ${
                      isDarkMode
                        ? 'bg-slate-950 border-slate-700 text-white placeholder:text-slate-500'
                        : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400'
                    }`}
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                  >
                    <Check size={12} />
                    <span>Check Score</span>
                  </button>
                  <button
                    type="button"
                    onClick={onCancelActiveProtocol}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs whitespace-nowrap ${
                      isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    Discard
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={onCancelActiveProtocol}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    isDarkMode
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                      : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  <Square size={10} fill="currentColor" />
                  <span>Cancel Count</span>
                </button>
              )
            ) : whPhase === 'IDLE' ? (
              <button
                type="button"
                disabled={!canStartWhitehead}
                onClick={onStartWhitehead}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Play size={12} fill="currentColor" />
                <span>Start 8-Beep Test</span>
              </button>
            ) : whPhase === 'JUDGING' ? (
              <div className="inline-flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSubmitWhiteheadJudgment('SYNC_200')}
                  className="rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  In-Sync (S)
                </button>
                <button
                  type="button"
                  onClick={() => onSubmitWhiteheadJudgment('DELAY_500')}
                  className="rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  Delayed (D)
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onCancelActiveProtocol}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-rose-500/15 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                    : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                }`}
              >
                <Square size={10} fill="currentColor" />
                <span>Cancel Test</span>
              </button>
            )}

            <div role="group" aria-label="Heartbeat sense game" className={pillGroupClass}>
              {(
                [
                  { id: 'SCHANDRY', label: 'Silent Count' },
                  { id: 'WHITEHEAD', label: 'Sync or Delayed' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={tab === opt.id}
                  onClick={() => {
                    setTab(opt.id);
                    if (isRunningActive || schandryPhase !== 'IDLE' || whPhase !== 'IDLE') {
                      onCancelActiveProtocol();
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    tab === opt.id ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div role="group" aria-label="Heartbeat sense view" className={pillGroupClass}>
              {(
                [
                  { id: 'ring', label: 'Heartbeat Ring' },
                  { id: 'trend', label: 'Accuracy Trend' }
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
            {tab === 'SCHANDRY' && (
              <div role="group" aria-label="Silent count length" className={pillGroupClass}>
                {([25, 35, 45] as const).map(sec => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isRunningActive}
                    aria-pressed={windowSec === sec}
                    onClick={() => setWindowSec(sec)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap disabled:opacity-45 ${
                      windowSec === sec ? activePillClass : idlePillClass
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={isRunningActive}
              onClick={onToggleExhaleGate}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                exhaleGatedFocus
                  ? isDarkMode
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-400 text-emerald-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <Wind size={11} />
              <span>Out-Breath Focus</span>
            </button>

            <button data-breath-twin="true"
              type="button"
              onClick={onTogglePacer}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                pacerActive
                  ? isDarkMode
                    ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
                    : 'bg-rose-50 border-rose-300 text-rose-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {pacerActive ? <Square size={9} fill="currentColor" /> : <Wind size={11} />}
              <span>{pacerActive ? 'Stop Breath' : '6/min Breath'}</span>
            </button>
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
              <span>Test Sounds</span>
            </button>

            {activeCount > 0 && !isRunningActive && (
              <button
                type="button"
                onClick={onClearActiveTrials}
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
            {(
              [
                { key: 'whiteheadTones' as const, label: '8 Pulse Beeps' },
                { key: 'protocolChimes' as const, label: 'Start & End Chimes' },
                { key: 'spokenGuide' as const, label: 'Spoken Voice' }
              ] as const
            ).map(item => (
              <label key={item.key} className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={audioPrefs[item.key] && !isMasterMuted}
                  disabled={isMasterMuted}
                  onChange={e => onUpdateAudioPrefs({ [item.key]: e.target.checked })}
                  className="accent-teal-500"
                />
                <span className={headingText}>{item.label}</span>
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {activeAudioCount > 0 && (
              <button
                type="button"
                onClick={onMuteAllLocalAudio}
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
          title="INNER PULSE SENSE"
          caption="Updated only after each round finishes so hidden beats stay fair."
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-200'
                    : 'border-teal-500/60 bg-teal-50 text-teal-800'
                  : summary.tierTone === 'rose'
                    ? isDarkMode
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                      : 'border-rose-400 bg-rose-50 text-rose-800'
                    : summary.tierTone === 'sky'
                      ? isDarkMode
                        ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                        : 'border-sky-400 bg-sky-50 text-sky-900'
                      : summary.tierTone === 'amber'
                        ? isDarkMode
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                          : 'border-amber-400 bg-amber-50 text-amber-900'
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
              mode={isBlinded ? 'continuous' : 'ondemand'}
              redrawKey={`${summary.innerSensePct}-${summary.dialCaption}-${summary.tierTone}-${isBlinded}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Inner pulse accuracy circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Beat Count Match</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.countPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.countPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Beep Sync Match</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.syncPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.syncPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.innerSensePct}
                isDarkMode={isDarkMode}
                ariaLabel="Inner pulse sense reserve segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <EyesClosedPulseFrame
            intensity={isRunningActive ? 0.65 : 0.14}
            accentHex="#f43f5e"
            active={isRunningActive}
            isDarkMode={isDarkMode}
          >
            {tab === 'WHITEHEAD' && !whiteheadTimingValid ? (
              <div className="flex flex-col gap-2">
                <IntuitiveRrOnlyFallbackCard
                  featureTitle="Sync or Delayed"
                  isDarkMode={isDarkMode}
                />
                <button
                  type="button"
                  onClick={() => setTab('SCHANDRY')}
                  className={`self-start rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    isDarkMode ? 'bg-teal-500 text-slate-950' : 'bg-teal-600 text-white'
                  }`}
                >
                  Switch to Silent Count
                </button>
              </div>
            ) : (
              <IntuitiveBentoCard
                title={stageMode === 'ring' ? 'HEARTBEAT PULSE & PAUSE RING' : 'ROUND-BY-ROUND ACCURACY'}
                caption={
                  stageMode === 'ring'
                    ? 'Auto-hides live heart rate and pulse markers during every blind round.'
                    : 'Your score trend across completed rounds in the current mode.'
                }
                rightHeader={
                  <span className={`text-[11px] font-medium tabular-nums ${isBlinded ? (isDarkMode ? 'text-rose-300' : 'text-rose-700') : subtleText}`}>
                    {isBlinded
                      ? 'Heart Rate Hidden'
                      : hasLiveSignal
                        ? `${Math.round(bpm)} beats/min`
                        : 'Waiting for sensor'}
                  </span>
                }
                isDarkMode={isDarkMode}
              >
                {stageMode === 'ring' ? (
                  <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                    <CanvasStage
                      mode="continuous"
                      maxFps={60}
                      onDraw={drawInteroCanvas}
                      redrawKey={redrawKey}
                      isMinimized={isHidden}
                      isPowered={isPowered}
                      ariaLabel="Heartbeat pulse and quiet pause ring"
                    />
                  </div>
                ) : (
                  <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                    {trendPointsCount >= 2 ? (
                      <CanvasStage
                        mode="continuous"
                        maxFps={60}
                        onDraw={drawTrendCanvas}
                        redrawKey={`trend-${redrawKey}-${trendPointsCount}`}
                        isMinimized={isHidden}
                        isPowered={isPowered}
                        ariaLabel="Heartbeat awareness accuracy trend"
                      />
                    ) : (
                      <div className={`w-full h-full flex items-center justify-center text-xs px-4 text-center ${subtleText}`}>
                        Finish 2 rounds to draw your accuracy trend curve.
                      </div>
                    )}
                  </div>
                )}
              </IntuitiveBentoCard>
            )}
          </EyesClosedPulseFrame>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="LATEST ROUND" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.latestDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.latestSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="OUT-BREATH BOOST & CALM" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.boostDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.boostSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Body Confidence & Recent Rounds */}
      <div
        className={`rounded-2xl border min-w-0 ${
          isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200/95 shadow-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowConfidenceCard(v => !v)}
          aria-expanded={showConfidenceCard}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            Body Confidence &amp; Recent Rounds ({activeCount})
          </span>
          {showConfidenceCard ? (
            <ChevronUp size={15} className={subtleText} />
          ) : (
            <ChevronDown size={15} className={subtleText} />
          )}
        </button>

        {showConfidenceCard && (
          <div className="px-4 pb-3.5 flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
              {(
                [
                  ['noticing', 'Body Noticing'],
                  ['attention', 'Steady Focus'],
                  ['trusting', 'Body Trust']
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className={`rounded-xl border p-2.5 flex flex-col gap-1.5 ${innerSurface}`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={subtleText}>{label}</span>
                    <span className={`font-semibold tabular-nums ${headingText}`}>{maiaScores[key]}/5</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={maiaScores[key]}
                    onChange={e => onUpdateMaia(key, Number(e.target.value))}
                    className="w-full accent-teal-500 cursor-pointer"
                  />
                </label>
              ))}

              <div className={`rounded-xl border p-2.5 flex flex-col justify-between ${innerSurface}`}>
                <span className={`text-[11px] ${subtleText}`}>Confidence vs Actual</span>
                <div className={`text-sm font-bold tabular-nums ${headingText}`}>
                  {maiaCalib.sensibilityPct}% vs {maiaCalib.empiricalIaccPct !== null ? `${maiaCalib.empiricalIaccPct}%` : '--'}
                </div>
                <span className={`text-[11px] ${subtleText}`}>
                  {maiaCalib.alignment === 'UNSCORED'
                    ? 'Finish a count round'
                    : maiaCalib.alignment === 'CALIBRATED'
                      ? 'Well matched'
                      : maiaCalib.alignment === 'OVERCONFIDENT'
                        ? 'Confidence higher'
                        : 'Stronger than expected'}
                </span>
              </div>
            </div>

            {activeCount > 0 && (
              <div className="overflow-x-auto">
                <table className={`w-full text-xs tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  <thead className={subtleText}>
                    <tr className="text-left">
                      <th className="py-1 pr-3 font-medium">Round</th>
                      <th className="py-1 pr-3 font-medium">Result</th>
                      <th className="py-1 pr-3 font-medium">Score</th>
                      <th className="py-1 font-medium">Heart Calm</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tab === 'SCHANDRY'
                      ? activeSchandryTrials.slice(0, 8).map((t, i) => (
                          <tr key={t.id} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-100'}>
                            <td className="py-1.5 pr-3">#{activeSchandryTrials.length - i} ({t.durationSec}s)</td>
                            <td className="py-1.5 pr-3">Felt {t.countedBeats} of {t.actualBeats}</td>
                            <td className="py-1.5 pr-3 font-semibold">{Math.round(t.accuracy * 100)}%</td>
                            <td className="py-1.5">{t.meanCoherence}%</td>
                          </tr>
                        ))
                      : activeWhTrials.slice(0, 8).map((t, i) => (
                          <tr key={t.id} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-100'}>
                            <td className="py-1.5 pr-3">#{activeWhTrials.length - i}</td>
                            <td className="py-1.5 pr-3">{t.condition === 'SYNC_200' ? 'In-Sync' : 'Delayed'}</td>
                            <td className="py-1.5 pr-3 font-semibold">{t.correct ? 'Correct' : 'Missed'}</td>
                            <td className="py-1.5">{t.meanCoherence}%</td>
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
