import React, { useCallback, useRef, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Headphones,
  Play,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX
} from 'lucide-react';
import {
  BENTOV_TARGET_MAX_HZ,
  BENTOV_TARGET_MIN_HZ,
  SCHUMANN_FUNDAMENTAL_HZ,
  type BentovAnalysisResult
} from '../../../services/bentovDsp';
import type { BentovProtocolSummary } from '../../../services/bentov_waveDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
import { SuperfluidSpectrumCanvas } from '../../shared/SuperfluidSpectrumCanvas';
import { EyesClosedPulseFrame } from '../../shared/SensoryCueControls';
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
  drawBentovClarityDialCanvas,
  type BentovIntuitiveStageMode,
  type BentovIntuitiveSummary,
  type BentovLiveCoaching
} from './bentovIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface BentovIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isConnected: boolean;
  isSimulating: boolean;
  isAccActive: boolean;
  hasActiveSignal: boolean;
  isWarmedUp: boolean;
  sqiGated: boolean;
  isLocked: boolean;
  pulseIntensity: number;
  stage: 'IDLE' | 'BASELINE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN' | 'COMPLETE';
  protocolRunning: boolean;
  pauseDurationCap: 10 | 15 | 20;
  slowMoScale: 0.1 | 0.25 | 0.5;
  carrierBaseHz: number;
  liveBeatHz: number;
  masterMuted: boolean;
  audioPrefs: {
    binauralLock: boolean;
    spokenGuide: boolean;
    protocolChimes: boolean;
  };
  visualPulseEnabled: boolean;
  masterVolume: number;
  analysis: BentovAnalysisResult;
  completedSummary: BentovProtocolSummary | null;
  loggedToMemory: boolean;
  canSaveSummaryNow: boolean;
  saveNotice: string | null;
  audioNotice: string | null;
  summary: BentovIntuitiveSummary;
  coaching: BentovLiveCoaching;
  stepperNode: React.ReactNode;
  oscilloscopeNode: React.ReactNode;
  onStartProtocol: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  onStopProtocol: () => void;
  onReleasePause: () => void;
  onSelectPauseCap: (sec: 10 | 15 | 20) => void;
  onSelectSlowMo: (scale: 0.1 | 0.25 | 0.5) => void;
  onSelectCarrierHz: (hz: number) => void;
  onToggleBinaural: () => void;
  onUpdateAudioPrefs: (patch: Partial<{ binauralLock: boolean; spokenGuide: boolean; protocolChimes: boolean }>) => void;
  onSilenceAllAudio: () => void;
  onToggleVisualHalo: () => void;
  onChangeMasterVolume: (vol: number) => void;
  onPreviewChime: () => void;
  onPreviewVoice: () => void;
  onLogToMemory: () => void;
  onDismissAudioNotice: () => void;
  onInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
}

const CARRIER_CHOICES: ReadonlyArray<{ hz: number; label: string }> = [
  { hz: 136.1, label: 'Deep 136 Hz' },
  { hz: 216, label: 'Warm 216 Hz' },
  { hz: 256, label: 'Bright 256 Hz' }
];

const SLOW_MO_CHOICES = [0.1, 0.25, 0.5] as const;

export const BentovIntuitiveBento: React.FC<BentovIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isConnected,
  isSimulating,
  isAccActive,
  hasActiveSignal,
  isWarmedUp,
  sqiGated,
  isLocked,
  pulseIntensity,
  stage,
  protocolRunning,
  pauseDurationCap,
  slowMoScale,
  carrierBaseHz,
  liveBeatHz,
  masterMuted,
  audioPrefs,
  visualPulseEnabled,
  masterVolume,
  analysis,
  completedSummary,
  loggedToMemory,
  canSaveSummaryNow,
  saveNotice,
  audioNotice,
  summary: liveSummary,
  coaching,
  stepperNode,
  oscilloscopeNode,
  onStartProtocol,
  onStopProtocol,
  onReleasePause,
  onSelectPauseCap,
  onSelectSlowMo,
  onSelectCarrierHz,
  onToggleBinaural,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onToggleVisualHalo,
  onChangeMasterVolume,
  onPreviewChime,
  onPreviewVoice,
  onLogToMemory,
  onDismissAudioNotice,
  onInit3D
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<BentovIntuitiveStageMode>('wave');
  const [showSoundDrawer, setShowSoundDrawer] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawBentovClarityDialCanvas(ctx, width, height, {
      pct: cur.echoClarityPct,
      tierTone: cur.tierTone,
      active: cur.ready,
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

  const showAccFallback = isConnected && !isSimulating && !isAccActive && !hasActiveSignal;
  const activeAudioCount =
    (audioPrefs.binauralLock && !masterMuted ? 1 : 0) +
    (audioPrefs.spokenGuide ? 1 : 0) +
    (audioPrefs.protocolChimes ? 1 : 0);

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {!protocolRunning ? (
              <button
                type="button"
                onClick={onStartProtocol}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                }`}
              >
                <Play size={12} fill="currentColor" />
                <span>Start Guided Practice</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                {stage === 'EXHALE_PAUSE' && (
                  <button
                    type="button"
                    onClick={onReleasePause}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors whitespace-nowrap ${
                      isDarkMode
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30'
                        : 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                    }`}
                  >
                    <span>Breathe Now (Space)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStopProtocol}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap ${
                    isDarkMode
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                      : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  <Square size={10} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </div>
            )}

            <div role="group" aria-label="Chest pulse echo view" className={pillGroupClass}>
              {(
                [
                  { id: 'wave', label: 'Echo Wave' },
                  { id: 'spectrum', label: 'Spectrum Mountain' },
                  { id: 'vortex3d', label: '3D Heart & Artery' }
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
          <div role="group" aria-label="Max pause length" className={pillGroupClass}>
            {([10, 15, 20] as const).map(sec => (
              <button
                key={sec}
                type="button"
                disabled={protocolRunning}
                aria-pressed={pauseDurationCap === sec}
                onClick={() => onSelectPauseCap(sec)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                  pauseDurationCap === sec ? activePillClass : idlePillClass
                }`}
              >
                {sec}s Pause
              </button>
            ))}
          </div>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={onToggleBinaural}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                audioPrefs.binauralLock && !masterMuted
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              {audioPrefs.binauralLock && !masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>{audioPrefs.binauralLock && !masterMuted ? `${liveBeatHz.toFixed(1)} Hz On` : 'Echo Tone'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSoundDrawer(v => !v)}
              aria-expanded={showSoundDrawer}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                showSoundDrawer || activeAudioCount > 0
                  ? isDarkMode
                    ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                    : 'bg-amber-50 border-amber-400 text-amber-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <SlidersHorizontal size={12} />
              <span>Voice &amp; Chimes</span>
            </button>

            {stage === 'COMPLETE' && completedSummary && canSaveSummaryNow && (
              <button
                type="button"
                onClick={onLogToMemory}
                disabled={loggedToMemory}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                  loggedToMemory
                    ? isDarkMode
                      ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                      : 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : isDarkMode
                      ? 'bg-teal-500/20 border-teal-400/50 text-teal-200 hover:bg-teal-500/30'
                      : 'bg-teal-600 border-teal-700 text-white hover:bg-teal-700'
                }`}
              >
                {loggedToMemory ? <BookmarkCheck size={12} /> : <BookmarkPlus size={12} />}
                <span>{loggedToMemory ? 'Saved' : 'Save to Calm Journal'}</span>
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
          className={`rounded-2xl border p-3 flex flex-col gap-2.5 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200 shadow-xs'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`font-semibold ${headingText}`}>
              Optional Sounds for Eyes-Closed Practice
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeAudioCount > 0 && (
                <button
                  type="button"
                  onClick={onSilenceAllAudio}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-700'
                  }`}
                >
                  Silence All
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSoundDrawer(false)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  isDarkMode
                    ? 'border-slate-700 text-slate-300 hover:text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                Done
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={audioPrefs.spokenGuide}
                onChange={e => onUpdateAudioPrefs({ spokenGuide: e.target.checked })}
                className="accent-teal-500"
              />
              <span className={headingText}>Spoken Prompts</span>
            </label>
            <button
              type="button"
              onClick={onPreviewVoice}
              className={`rounded-lg border px-2 py-0.5 text-[10px] ${
                isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
              }`}
            >
              Hear
            </button>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] ml-2">
              <input
                type="checkbox"
                checked={audioPrefs.protocolChimes}
                onChange={e => onUpdateAudioPrefs({ protocolChimes: e.target.checked })}
                className="accent-teal-500"
              />
              <span className={headingText}>Pause Chimes</span>
            </label>
            <button
              type="button"
              onClick={onPreviewChime}
              className={`rounded-lg border px-2 py-0.5 text-[10px] ${
                isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
              }`}
            >
              Hear
            </button>

            <button
              type="button"
              onClick={onToggleVisualHalo}
              className={`ml-auto rounded-lg border px-2 py-1 text-[11px] font-medium ${
                visualPulseEnabled
                  ? isDarkMode
                    ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                    : 'border-amber-400 bg-amber-50 text-amber-900'
                  : isDarkMode
                    ? 'border-slate-700 text-slate-400'
                    : 'border-slate-300 text-slate-600'
              }`}
            >
              Visual Halo {visualPulseEnabled ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-700/30">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`inline-flex items-center gap-1 text-[11px] ${subtleText}`}>
                <Headphones size={11} />
                Tone:
              </span>
              <div role="group" aria-label="Headphone carrier tone" className={pillGroupClass}>
                {CARRIER_CHOICES.map(opt => (
                  <button
                    key={opt.hz}
                    type="button"
                    aria-pressed={carrierBaseHz === opt.hz}
                    onClick={() => onSelectCarrierHz(opt.hz)}
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                      carrierBaseHz === opt.hz ? activePillClass : idlePillClass
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className={`text-[11px] tabular-nums ${subtleText}`}>
                Volume {Math.round(masterVolume * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={masterVolume}
                onChange={e => onChangeMasterVolume(parseFloat(e.target.value))}
                aria-label="Chest pulse echo sound volume"
                className="w-24 accent-teal-500 cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}

      {stepperNode}

      {stage === 'COMPLETE' && completedSummary && (
        <div
          className={`rounded-2xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            isDarkMode
              ? 'bg-emerald-950/20 border-emerald-500/35 text-emerald-100'
              : 'bg-emerald-50 border-emerald-300 text-emerald-950'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 size={14} />
              <span>Practice Complete</span>
            </span>
            <span className="tabular-nums">
              Stillness Boost{' '}
              <strong>
                {completedSummary.gainRatio !== null ? `${completedSummary.gainRatio.toFixed(2)}x` : '--'}
              </strong>
            </span>
            <span className="tabular-nums">
              Best Clarity <strong>{completedSummary.sustainPurityPeak}%</strong>
            </span>
            <span className="tabular-nums">
              Echo{' '}
              <strong>
                {completedSummary.meanPeakFreqHz > 0 ? `${completedSummary.meanPeakFreqHz.toFixed(2)} Hz` : '--'}
              </strong>
            </span>
          </div>
          {saveNotice && <span className={`text-[11px] ${subtleText}`}>{saveNotice}</span>}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="ECHO CLARITY"
          caption="Combines chest pulse clarity with fit inside the 6.8 to 7.5 Hz sweet spot."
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
              mode={summary.ready ? 'continuous' : 'ondemand'}
              redrawKey={`${summary.echoClarityPct}-${summary.tierTone}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Echo clarity circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>7 Hz Sweet-Spot Fit</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.sweetSpotFitPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.sweetSpotFitPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Chest Stillness</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.stillnessPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.stillnessPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.echoClarityPct}
                isDarkMode={isDarkMode}
                ariaLabel="Echo clarity reserve segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <EyesClosedPulseFrame
            intensity={pulseIntensity}
            accentHex={stage === 'EXHALE_PAUSE' ? '#f59e0b' : isLocked ? '#10b981' : '#06b6d4'}
            active={hasActiveSignal && !sqiGated && (protocolRunning || isLocked || analysis.inStandingWaveZone)}
            isDarkMode={isDarkMode}
          >
            {showAccFallback ? (
              <IntuitiveSensorFallbackCard
                badgeLabel="Chest Motion Sensor Needed"
                title="Chest Pulse Echo needs chest motion sensing"
                description="Your connected sensor sends heartbeat timing without chest vibration data, so the echo wave stays paused instead of guessing. Connect a Polar H10 chest strap or switch on Demo Mode to explore."
                isDarkMode={isDarkMode}
              />
            ) : (
              <IntuitiveBentoCard
                title={
                  stageMode === 'wave'
                    ? 'STANDING CHEST WAVE'
                    : stageMode === 'spectrum'
                      ? 'ECHO SPECTRUM MOUNTAIN'
                      : '3D HEART & ARTERY ECHO'
                }
                caption={
                  stageMode === 'wave'
                    ? 'Dots mark calm turn-around peaks in your chest wave.'
                    : stageMode === 'spectrum'
                      ? 'Aim for one smooth peak inside the shaded 6.8 to 7.5 Hz sweet spot.'
                      : 'Drag to rotate the 3D artery and watch the amber ring pulse with your echo.'
                }
                rightHeader={
                  stageMode === 'vortex3d' ? (
                    <div role="group" aria-label="3D slow motion speed" className={pillGroupClass}>
                      {SLOW_MO_CHOICES.map(s => (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={slowMoScale === s}
                          onClick={() => onSelectSlowMo(s)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-medium whitespace-nowrap ${
                            slowMoScale === s ? activePillClass : idlePillClass
                          }`}
                        >
                          {s}x
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className={`text-[11px] font-medium tabular-nums ${subtleText}`}>
                      {stageMode === 'wave' ? '4 Locked Cycles' : '4.5 to 9.5 Hz'}
                    </span>
                  )
                }
                isDarkMode={isDarkMode}
              >
                {stageMode === 'wave' ? (
                  <div className={`w-full rounded-xl border p-2 overflow-hidden ${innerSurface}`}>
                    {oscilloscopeNode}
                  </div>
                ) : stageMode === 'spectrum' ? (
                  <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                    {hasActiveSignal ? (
                      <SuperfluidSpectrumCanvas
                        spectrum={analysis.spectrum}
                        domainMin={4.5}
                        domainMax={9.5}
                        targetBand={[BENTOV_TARGET_MIN_HZ, BENTOV_TARGET_MAX_HZ]}
                        referenceLine={{
                          hz: SCHUMANN_FUNDAMENTAL_HZ,
                          label: 'Earth 7.83 Hz',
                          color: isDarkMode ? '#06b6d4' : '#0e7490'
                        }}
                        peakFreqHz={analysis.peakFreqHz}
                        inTargetZone={isLocked || (isWarmedUp && analysis.inStandingWaveZone)}
                        accentHex="#f59e0b"
                        valueLabel="Echo Strength"
                        minYCeiling={2.4}
                        isDarkMode={isDarkMode}
                        isMinimized={isHidden}
                        isPowered={isPowered}
                        heightClass="h-[212px] sm:h-[232px]"
                        ariaLabel="How strong your chest pulse echo is across speeds"
                      />
                    ) : (
                      <div className={`w-full h-full flex items-center justify-center text-xs px-4 text-center ${subtleText}`}>
                        Turn on Demo Mode or connect a Polar H10 chest strap to watch your echo mountain.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className={`h-[224px] sm:h-[236px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                    <ThreeStage
                      onInit={onInit3D}
                      cameraPosition={[0.15, -0.05, 4.55]}
                      cameraTarget={[-0.12, -0.18, 0]}
                      specLabel={
                        !hasActiveSignal
                          ? '3D Heart & Artery · Waiting for Signal'
                          : isWarmedUp
                            ? `3D Pulse Echo · ${analysis.peakFreqHz.toFixed(2)} Hz`
                            : '3D Pulse Echo · Warming Up'
                      }
                      heightClass="h-[224px] sm:h-[236px]"
                      isMinimized={isHidden}
                      isPowered={isPowered}
                    />
                  </div>
                )}
              </IntuitiveBentoCard>
            )}
          </EyesClosedPulseFrame>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="PULSE ECHO RHYTHM" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.rhythmDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.rhythmSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="PAUSE BOOST & STREAK" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.boostDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.boostSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
