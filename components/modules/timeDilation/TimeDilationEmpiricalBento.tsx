import React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  Headphones,
  Keyboard,
  MessageSquare,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  DualLensPanel,
  MetricReadout,
  type MetricProvenance,
  type ScienceLens
} from '../../shared/DualLensCard';
import { EyesClosedPulseFrame } from '../../shared/SensoryCueControls';
import { VoiceCustomizerPanel } from '../../shared/VoiceCustomizerPanel';
import {
  CALM_COHERENCE_THRESHOLD,
  MIN_CARDIAC_PHASE_BIN_N,
  MIN_PEARSON_N,
  type CardiacPhaseTrial,
  type DrillMode,
  type RunPhase,
  type TimeDilationTrial
} from '../../../services/time_dilationDsp';
import type { SensoryCueConfig } from '../../../services/sensoryCueEngine';

export interface TimeDilationEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isIntuitive: boolean;
  isClassical: boolean;
  globalLens: ScienceLens;
  isSimulating: boolean;
  pmdEcgActive: boolean;
  drillMode: DrillMode;
  setDrillMode: (m: DrillMode) => void;
  targetSec: 15 | 30 | 60;
  setTargetSec: (sec: 15 | 30 | 60) => void;
  analogDimAfter10s: boolean;
  setAnalogDimAfter10s: React.Dispatch<React.SetStateAction<boolean>>;
  runPhase: RunPhase;
  isRunning: boolean;
  statusBadge: { label: string; cls: string };
  signalState: {
    signalNoisy: boolean;
    artifactPct: number;
    isSignalFresh: boolean;
    isWarmingUp: boolean;
    warmupLeftSec: number;
    liveCoherence: number | null;
    livePurity: number | null;
    effectiveConnected: boolean;
    liveIbiMs: number | null;
  };
  epochRejected: boolean;
  chestRespRate: number | undefined;
  copy: Record<string, string>;
  audioPrefs: { thetaBed: boolean; trialChimes: boolean; spokenGuide: boolean };
  activeAudioCount: number;
  showAudioDrawer: boolean;
  setShowAudioDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  showVoiceStudio: boolean;
  setShowVoiceStudio: React.Dispatch<React.SetStateAction<boolean>>;
  masterMuted: boolean;
  cueCfg: SensoryCueConfig;
  onUpdateCueConfig: (patch: Partial<SensoryCueConfig>) => void;
  cueNotice: { title: string; detail: string; tone: 'amber' | 'cyan' } | null;
  pacerActive: boolean;
  canControlPacer: boolean;
  breathRateBpm: number | null | undefined;
  hasPacerRateSetter: boolean;
  onStartCalmPrepPacer: () => void;
  onPauseLinkedPacer: () => void;
  onOpenBreathPacer?: () => void;
  lastSaveBlockedNote: string | null;
  latest: TimeDilationTrial | null;
  modeTrials: TimeDilationTrial[];
  modeLabelShort: string;
  transientTrials: TimeDilationTrial[];
  transientIds: Set<number>;
  avgRatio: number | null;
  avgPsi: number | null;
  intuitiveTimeFeel: string;
  intuitiveAvgDeltaPct: number | null;
  hardwareMeasuredProvenance: MetricProvenance;
  sessionInsights: {
    cohRatioR: number | null;
    cohPsiR: number | null;
    deltaPsi: number | null;
    calmMeanPsi: number | null;
    baseMeanPsi: number | null;
    calmMeanRatio: number | null;
    baseMeanRatio: number | null;
    deltaRatio: number | null;
    calmCount: number;
    baseCount: number;
  };
  pal: { exp: string; comp: string; cyan: string };
  canTagCardiacPhase: boolean;
  phaseTrialActive: boolean;
  phaseTrials: CardiacPhaseTrial[];
  setPhaseTrials: React.Dispatch<React.SetStateAction<CardiacPhaseTrial[]>>;
  cardiacSummary: {
    sysCount: number;
    diaCount: number;
    sysMeanRatio: number | null;
    diaMeanRatio: number | null;
    hasDeltaPower: boolean;
    deltaRatio: number | null;
  };
  onCardiacPhaseTap: () => void;
  onBeginTrial: () => void;
  onRecordMark: () => void;
  onStopDrill: () => void;
  onUpdateAudioPrefs: (patch: Partial<{ thetaBed: boolean; trialChimes: boolean; spokenGuide: boolean }>) => void;
  onToggleThetaBed: () => void;
  onPlayPreviewChime: () => void;
  onSilenceAllAudio: () => void;
  onExportTrialsCsv: () => void;
  onClearTrials: () => void;
  onDraw: (ctx: CanvasDrawContext) => void;
  describeTrialByLens: (t: TimeDilationTrial, lens: ScienceLens) => string;
}

export const TimeDilationEmpiricalBento: React.FC<TimeDilationEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isIntuitive,
  isClassical,
  globalLens,
  isSimulating,
  pmdEcgActive,
  drillMode,
  setDrillMode,
  targetSec,
  setTargetSec,
  analogDimAfter10s,
  setAnalogDimAfter10s,
  runPhase,
  isRunning,
  statusBadge,
  signalState,
  epochRejected,
  chestRespRate,
  copy,
  audioPrefs,
  activeAudioCount,
  showAudioDrawer,
  setShowAudioDrawer,
  showVoiceStudio,
  setShowVoiceStudio,
  masterMuted,
  cueCfg,
  onUpdateCueConfig,
  cueNotice,
  pacerActive,
  canControlPacer,
  breathRateBpm,
  hasPacerRateSetter,
  onStartCalmPrepPacer,
  onPauseLinkedPacer,
  onOpenBreathPacer,
  lastSaveBlockedNote,
  latest,
  modeTrials,
  modeLabelShort,
  transientTrials,
  transientIds,
  avgRatio,
  avgPsi,
  intuitiveTimeFeel,
  intuitiveAvgDeltaPct,
  hardwareMeasuredProvenance,
  sessionInsights,
  pal,
  canTagCardiacPhase,
  phaseTrialActive,
  phaseTrials,
  setPhaseTrials,
  cardiacSummary,
  onCardiacPhaseTap,
  onBeginTrial,
  onRecordMark,
  onStopDrill,
  onUpdateAudioPrefs,
  onToggleThetaBed,
  onPlayPreviewChime,
  onSilenceAllAudio,
  onExportTrialsCsv,
  onClearTrials,
  onDraw,
  describeTrialByLens
}) => {
  const beginTrial = onBeginTrial;
  const recordMark = onRecordMark;
  const stopDrill = onStopDrill;
  const updateAudioPrefs = onUpdateAudioPrefs;
  const toggleThetaBed = onToggleThetaBed;
  const playOptInChime = (_kind: string, _freq: number, _force?: boolean) => onPlayPreviewChime();
  const silenceAllAudio = onSilenceAllAudio;
  const exportTrialsCsv = onExportTrialsCsv;
  const handleClearTrials = onClearTrials;
  const handleStartCalmPrepPacer = onStartCalmPrepPacer;
  const handlePauseLinkedPacer = onPauseLinkedPacer;
  const handleCardiacPhaseTap = onCardiacPhaseTap;
  const handleDraw = onDraw;
  const chestRespRef = { current: chestRespRate };
  const breathSnap = { rateBpm: breathRateBpm, onSetRateBpm: hasPacerRateSetter ? true : false };
  const onSetPacerRate = hasPacerRateSetter;
  const sensoryCueEngine = { updateConfig: onUpdateCueConfig };
  return (
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Primary Action Bar: Mode Switcher + Status + Live Sensor Chip + Audio Drawer + Start/Mark */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div
              className={`inline-flex flex-wrap items-center p-1 rounded-lg border ${
                isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
              role="tablist"
              aria-label="Time dilation protocol mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={drillMode === 'BLIND_INTERVAL'}
                disabled={isRunning}
                onClick={() => setDrillMode('BLIND_INTERVAL')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  drillMode === 'BLIND_INTERVAL'
                    ? isDarkMode
                      ? 'bg-slate-800 text-cyan-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-50`}
              >
                {copy.blindTab}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drillMode === 'ANALOG_ABSORPTION'}
                disabled={isRunning}
                onClick={() => setDrillMode('ANALOG_ABSORPTION')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  drillMode === 'ANALOG_ABSORPTION'
                    ? isDarkMode
                      ? 'bg-slate-800 text-cyan-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-50`}
              >
                {copy.analogTab}
              </button>
            </div>

            <span
              className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>

            {/* Explicit Warmup / Disconnected / Live Physiology Telemetry Chip (zero misleading 0%) */}
            <span
              className={`inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                signalState.signalNoisy
                  ? isDarkMode
                    ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                    : 'bg-rose-50 border-rose-300 text-rose-800'
                  : isDarkMode
                    ? 'bg-slate-900/50 border-slate-800 text-slate-300'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
              title={
                isIntuitive
                  ? 'Live heart calm reading saved alongside each test'
                  : 'Live physiological telemetry sampled at 2 Hz during active intervals'
              }
            >
              {!signalState.isSignalFresh ? (
                <span>{isIntuitive ? 'No heart sensor' : 'Awaiting HR stream'}</span>
              ) : signalState.signalNoisy ? (
                <span>SQI Noisy ({signalState.artifactPct}%)</span>
              ) : signalState.isWarmingUp ? (
                <span>
                  {isIntuitive ? 'Warming up' : 'Coh warmup'} ({signalState.warmupLeftSec}s)
                </span>
              ) : (
                <>
                  <span>
                    {isIntuitive ? 'Calm' : 'Coh'}{' '}
                    {signalState.liveCoherence !== null ? `${signalState.liveCoherence}%` : '--'}
                  </span>
                  {signalState.livePurity !== null && (
                    <>
                      <span className="opacity-40">·</span>
                      <span>
                        {isIntuitive ? 'Chest echo' : '7Hz'} {signalState.livePurity}%
                      </span>
                    </>
                  )}
                  {chestRespRef.current !== undefined && (
                    <>
                      <span className="opacity-40">·</span>
                      <span>{chestRespRef.current.toFixed(1)} br/m</span>
                    </>
                  )}
                </>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {drillMode === 'BLIND_INTERVAL' ? (
              <div
                className={`flex flex-wrap items-center gap-1 text-xs font-mono ${
                  isDarkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                <span className="text-[10px] uppercase tracking-wider">{copy.targetLabel}</span>
                {([15, 30, 60] as const).map(sec => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setTargetSec(sec)}
                    className={`px-2 py-1 rounded border text-xs tabular-nums transition-colors ${
                      targetSec === sec
                        ? isDarkMode
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/45'
                          : 'bg-cyan-50 text-cyan-800 border-cyan-400 font-semibold'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 text-slate-600 hover:text-slate-900'
                    } disabled:opacity-40`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setAnalogDimAfter10s(v => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono transition-colors ${
                  analogDimAfter10s
                    ? isDarkMode
                      ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300'
                      : 'bg-cyan-50 border-cyan-400 text-cyan-800'
                    : isDarkMode
                      ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 text-slate-600 hover:text-slate-900'
                } disabled:opacity-40`}
                title={
                  isIntuitive
                    ? 'Gently dims the clock after 10 seconds as a cue to close your eyes'
                    : 'Softly dims the analog dial after 10 seconds to cue eyes-closed 10s interval marking'
                }
              >
                {analogDimAfter10s
                  ? isIntuitive
                    ? 'Dims after 10s'
                    : 'Auto-Dim @ 10s'
                  : isIntuitive
                    ? 'Stays bright'
                    : 'Keep Dial Bright'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAudioDrawer(v => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showAudioDrawer || activeAudioCount > 0
                  ? isDarkMode
                    ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300'
                    : 'bg-cyan-50 border-cyan-400 text-cyan-800'
                  : isDarkMode
                    ? 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white'
                    : 'bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-900'
              }`}
              aria-expanded={showAudioDrawer}
            >
              <SlidersHorizontal size={12} />
              <span>
                {copy.audioButton}
                {activeAudioCount > 0 ? ` (${activeAudioCount})` : ''}
              </span>
            </button>

            {!isRunning ? (
              <button
                type="button"
                onClick={beginTrial}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={13} fill="currentColor" />
                <span>{copy.startButton}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={runPhase !== 'ACTIVE'}
                  onClick={recordMark}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Keyboard size={13} />
                  <span>
                    {runPhase === 'CUEING'
                      ? 'Wait for Start Chime...'
                      : runPhase === 'ANALOG_WATCH'
                        ? 'Watch Sweep (10s)...'
                        : drillMode === 'BLIND_INTERVAL'
                          ? isIntuitive
                            ? 'Feels Done (Space)'
                            : 'Mark Elapsed (Space)'
                          : 'Mark 10s Lap (Space)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={stopDrill}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-300 hover:bg-rose-500/30'
                      : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  <Square size={11} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Strictly Opt-In Audio & Voice Controls Drawer */}
        {showAudioDrawer && (
          <div
            className={`p-3 rounded-lg border flex flex-col gap-2.5 min-w-0 ${
              isDarkMode ? 'bg-slate-900/55 border-slate-800/90' : 'bg-slate-50 border-slate-200'
            }`}
          >
            {masterMuted && (
              <div
                className={`px-2.5 py-1.5 rounded-md border text-[11px] font-mono flex items-center gap-2 ${
                  isDarkMode
                    ? 'bg-amber-950/35 border-amber-500/35 text-amber-300'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}
              >
                <VolumeX size={13} className="shrink-0" />
                <span>Global master mute is active -- all tones, chimes, and spoken prompts stay silent until unmuted.</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateAudioPrefs({ trialChimes: !audioPrefs.trialChimes })}
                  aria-pressed={audioPrefs.trialChimes}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    audioPrefs.trialChimes
                      ? isDarkMode
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                        : 'bg-cyan-50 text-cyan-800 border-cyan-400'
                      : isDarkMode
                        ? 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                  }`}
                >
                  {audioPrefs.trialChimes ? <Volume2 size={12} /> : <VolumeX size={12} />}
                  <span>Trial Chimes {audioPrefs.trialChimes ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => updateAudioPrefs({ spokenGuide: !audioPrefs.spokenGuide })}
                  aria-pressed={audioPrefs.spokenGuide}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    audioPrefs.spokenGuide
                      ? isDarkMode
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-amber-50 text-amber-800 border-amber-400'
                      : isDarkMode
                        ? 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                  }`}
                >
                  <MessageSquare size={12} />
                  <span>Spoken Guide {audioPrefs.spokenGuide ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleThetaBed}
                  aria-pressed={audioPrefs.thetaBed}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    audioPrefs.thetaBed
                      ? isDarkMode
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-amber-50 text-amber-800 border-amber-400'
                      : isDarkMode
                        ? 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                  }`}
                  title="Opt-in stereo 7.1 Hz binaural theta bed (headphones recommended)"
                >
                  <Headphones size={12} />
                  <span>
                    {isIntuitive
                      ? audioPrefs.thetaBed
                        ? 'Calm Tone On'
                        : 'Calm Tone'
                      : audioPrefs.thetaBed
                        ? '7.1 Hz Theta Bed On'
                        : '7.1 Hz Theta Bed'}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => playOptInChime('crystal', 528, true)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isDarkMode
                      ? 'border-slate-800 text-slate-300 hover:text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950'
                  }`}
                >
                  Hear Chime
                </button>
                <button
                  type="button"
                  onClick={() => setShowVoiceStudio(v => !v)}
                  aria-expanded={showVoiceStudio}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    showVoiceStudio
                      ? isDarkMode
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-amber-50 text-amber-800 border-amber-400'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-300 hover:text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <span>Voice Style</span>
                  <ChevronDown
                    size={11}
                    className={`transition-transform ${showVoiceStudio ? 'rotate-180' : ''}`}
                  />
                </button>
                {activeAudioCount > 0 && (
                  <button
                    type="button"
                    onClick={silenceAllAudio}
                    className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                      isDarkMode
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                        : 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                    }`}
                  >
                    Silence All
                  </button>
                )}
              </div>
            </div>

            {/* Shared Volume & Peripheral Halo Row (synced to sensoryCueEngine & timeDilationAudio) */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${
                isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })
                }
                aria-pressed={cueCfg.visualPulseEnabled}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                  cueCfg.visualPulseEnabled
                    ? isDarkMode
                      ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300'
                      : 'bg-cyan-50 border-cyan-400 text-cyan-800'
                    : isDarkMode
                      ? 'border-slate-800 text-slate-400'
                      : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {cueCfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
                <span>Visual Halo {cueCfg.visualPulseEnabled ? 'On' : 'Off'}</span>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  Master Vol {Math.round(cueCfg.masterVolume * 100)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={cueCfg.masterVolume}
                  onChange={e =>
                    sensoryCueEngine.updateConfig({ masterVolume: parseFloat(e.target.value) })
                  }
                  aria-label="Master audio cue volume"
                  className="w-24 accent-cyan-500 cursor-pointer"
                />
              </div>
            </div>

            {showVoiceStudio && (
              <div
                className={`pt-2 border-t ${
                  isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
                }`}
              >
                <VoiceCustomizerPanel isDarkMode={isDarkMode} compact />
              </div>
            )}

            {!isIntuitive && (
              <p className={`text-[10px] font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                Psychophysics note: All audio starts off by default. For unassisted blind interval tests, keep the 7.1 Hz binaural bed off so rhythmic beats do not act as a subconscious pacer.
              </p>
            )}
          </div>
        )}

        {/* Transient Audio Notice (e.g., attempting to play while master mute is active) */}
        {cueNotice && (
          <div
            className={`px-3 py-1.5 rounded-lg border text-[11px] flex flex-wrap items-center gap-1.5 ${
              cueNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/35 bg-amber-950/30 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-950/30 text-cyan-200'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-900'
            }`}
          >
            <strong className="font-semibold">{cueNotice.title}:</strong>
            <span>{cueNotice.detail}</span>
          </div>
        )}

        {/* SQI Protection Banner (honors epochRejected / artifactRate > 20%) */}
        {signalState.signalNoisy && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center gap-2 ${
              isDarkMode
                ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 break-words">
              {isIntuitive
                ? `Heartbeat signal is noisy (${signalState.artifactPct}% motion/noise) -- calm tagging and hardware saving are paused until the strap settles.`
                : `SQI guard active (${epochRejected ? 'epoch rejected' : `artifact rate ${signalState.artifactPct}% > 20%`}) -- physiological sampling, cardiac-phase tagging, and hardware persistence are paused to prevent corrupted baselines.`}
            </span>
          </div>
        )}

        {/* Single Unified Breath Pacer Linkage Strip (never duplicates an internal pacer) */}
        {(pacerActive || canControlPacer) && (
          <div
            className={`px-3 py-1.5 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
              pacerActive
                ? isDarkMode
                  ? 'bg-violet-950/25 border-violet-500/35 text-violet-200'
                  : 'bg-violet-50 border-violet-300 text-violet-900'
                : isDarkMode
                  ? 'bg-slate-900/45 border-slate-800/80 text-slate-400'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Wind size={12} className="shrink-0" />
              <span className="break-words">
                {pacerActive
                  ? isIntuitive
                    ? `Central Breath Pacer is running${breathSnap?.rateBpm ? ` (${breathSnap.rateBpm.toFixed(1)}/min)` : ''} -- pause it before a blind test so breathing rhythm does not cue the clock.`
                    : `Central Breath Pacer active${breathSnap?.rateBpm ? ` (${breathSnap.rateBpm.toFixed(1)} bpm)` : ''} -- external rhythmic pacing can confound unassisted interval production.`
                  : isIntuitive
                    ? 'Want a calm comparison run? Use the central Breath Pacer for 1-2 minutes of slow breathing first.'
                    : 'Calm vs. Baseline A/B: prime high HRV coherence via the unified Breath Pacer, then pause it before blind capture.'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {pacerActive ? (
                <button
                  type="button"
                  onClick={handlePauseLinkedPacer}
                  className={`px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap transition-colors ${
                    isDarkMode
                      ? 'border-violet-500/45 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30'
                      : 'border-violet-400 bg-white text-violet-800 hover:bg-violet-100'
                  }`}
                >
                  Pause Pacer for Blind Test
                </button>
              ) : (
                <>
                  {(onSetPacerRate || breathSnap?.onSetRateBpm) && !isRunning && (
                    <button
                      type="button"
                      onClick={handleStartCalmPrepPacer}
                      className={`px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-cyan-500/50'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-500'
                      }`}
                    >
                      Calm Prep (6 bpm)
                    </button>
                  )}
                  {onOpenBreathPacer && (
                    <button
                      type="button"
                      onClick={onOpenBreathPacer}
                      className={`px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      Open Breath Pacer
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Persistence Isolation Notice (Simulator or Disconnected Hardware) */}
        {(isSimulating || !signalState.effectiveConnected || lastSaveBlockedNote) && (
          <div
            className={`px-3 py-1.5 rounded-lg border text-[11px] font-mono break-words ${
              isDarkMode
                ? 'border-amber-500/30 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            {isSimulating
              ? 'Simulator active -- trials stay session-only and never overwrite Polar H10 hardware records.'
              : lastSaveBlockedNote
                ? lastSaveBlockedNote
                : 'Polar H10 disconnected -- trials run in session-only mode and will not persist to localStorage until live hardware is streaming.'}
          </div>
        )}

        {/* Instant Latest Trial Interpretation Banner */}
        {latest && !isRunning && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 min-w-0 ${
              latest.ratio >= 1.04
                ? isDarkMode
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
                : latest.ratio <= 0.96
                  ? isDarkMode
                    ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200'
                    : 'bg-indigo-50 border-indigo-300 text-indigo-900'
                  : isDarkMode
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-900'
            }`}
          >
            <Sparkles size={13} className="shrink-0 mt-0.5 opacity-80" />
            <span className="break-words">{describeTrialByLens(latest, globalLens)}</span>
          </div>
        )}

        {/* Superfluid 60 FPS Bipolar Spacetime Horizon + Trajectory Canvas Stage */}
        <EyesClosedPulseFrame
          intensity={isRunning ? 0.65 : latest ? Math.min(1, Math.abs(latest.psiDeg) / 60) : 0.14}
          accentHex="#06b6d4"
          active={isRunning}
          isDarkMode={isDarkMode}
        >
          <div className={`w-full h-64 sm:h-72 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDraw}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Interactive diagram showing whether time felt stretched or rushed across tests'
                  : isClassical
                    ? 'Internal clock production ratio horizon and chronological trial trajectory'
                    : 'Bipolar subjective time-dilation horizon plot and chronological psi-angle trajectory'
              }
            />
          </div>
        </EyesClosedPulseFrame>

        {/* Tri-Lens Adaptive Readouts with Strict Provenance Discipline */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
            <MetricReadout
              label="Time Feel"
              value={intuitiveTimeFeel}
              sublabel={
                latest
                  ? latest.ratio >= 1.04
                    ? 'Felt wider / slower inside'
                    : latest.ratio <= 0.96
                      ? 'Clock moved faster than you felt'
                      : 'Inner clock matched real time'
                  : 'Run your first eyes-closed test'
              }
              accentColor={
                latest && latest.ratio >= 1.04
                  ? pal.exp
                  : latest && latest.ratio <= 0.96
                    ? pal.comp
                    : pal.cyan
              }
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Real Clock"
              value={latest ? latest.objectiveSec.toFixed(1) : '--'}
              unit="s"
              sublabel={latest ? `vs ${latest.targetSec}s goal` : 'Hidden while eyes are closed'}
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Your Average"
              value={
                intuitiveAvgDeltaPct !== null
                  ? `${intuitiveAvgDeltaPct >= 0 ? '+' : ''}${intuitiveAvgDeltaPct}`
                  : '--'
              }
              unit="%"
              sublabel={
                modeTrials.length > 0
                  ? `${modeLabelShort}: ${modeTrials.length} trial${modeTrials.length === 1 ? '' : 's'}`
                  : `No ${modeLabelShort.toLowerCase()} trials yet`
              }
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
          </div>
        ) : isClassical ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 min-w-0">
            <MetricReadout
              label="Interval Ratio"
              value={latest ? latest.ratio.toFixed(2) : '--'}
              unit="x"
              tooltip="Target duration divided by produced stopwatch duration (t_target / t_elapsed). Values > 1.00x indicate under-production (subjective time felt slower)."
              sublabel={
                latest
                  ? latest.ratio >= 1.04
                    ? 'Under-production (slower)'
                    : latest.ratio <= 0.96
                      ? 'Over-production (faster)'
                      : 'Clock-aligned'
                  : 'No trial yet'
              }
              accentColor={
                latest && latest.ratio >= 1.04
                  ? pal.exp
                  : latest && latest.ratio <= 0.96
                    ? pal.comp
                    : pal.cyan
              }
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Stopwatch Span"
              value={latest ? latest.objectiveSec.toFixed(1) : '--'}
              unit="s"
              tooltip="Exact elapsed stopwatch duration recorded when you pressed Spacebar. Kept hidden during blind runs."
              sublabel={latest ? `Target ${latest.targetSec}s` : 'Hidden during run'}
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Timing Bias (Δt)"
              value={
                latest
                  ? `${latest.objectiveSec - latest.targetSec >= 0 ? '+' : ''}${(latest.objectiveSec - latest.targetSec).toFixed(1)}`
                  : '--'
              }
              unit="s"
              tooltip="Signed production error (t_elapsed - t_target). Negative values mean the target felt complete before the clock reached it."
              sublabel={
                latest
                  ? `${(((latest.objectiveSec - latest.targetSec) / latest.targetSec) * 100 >= 0 ? '+' : '')}${(((latest.objectiveSec - latest.targetSec) / latest.targetSec) * 100).toFixed(1)}% vs target`
                  : 't_elapsed - t_target'
              }
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Session Mean Ratio"
              value={avgRatio !== null ? avgRatio.toFixed(2) : '--'}
              unit="x"
              tooltip={`Mean production ratio stratified to ${modeLabelShort} trials, paired with Pearson r between clean HRV coherence and ratio once ${MIN_PEARSON_N}+ clean trials exist.`}
              sublabel={
                sessionInsights.cohRatioR !== null
                  ? `${modeLabelShort} n=${modeTrials.length} · r=${sessionInsights.cohRatioR >= 0 ? '+' : ''}${sessionInsights.cohRatioR.toFixed(2)}`
                  : `${modeLabelShort} n=${modeTrials.length} (r needs >=${MIN_PEARSON_N})`
              }
              provenance="MODEL"
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 min-w-0">
            <MetricReadout
              label="Latest ψ-Angle"
              value={latest ? `${latest.psiDeg > 0 ? '+' : ''}${latest.psiDeg.toFixed(1)}` : '--'}
              unit="°"
              tooltip="Bentov spacetime axis rotation angle ψ = sign(t_subj - t_obj) * arccos(min(t_obj / t_subj, t_subj / t_obj)). Positive (+ψ) = subjective expansion; negative (-ψ) = time compression."
              sublabel={
                latest
                  ? latest.ratio >= 1.04
                    ? 'Subjective Expansion'
                    : latest.ratio <= 0.96
                      ? 'Time Compression'
                      : 'Aligned with Clock'
                  : 'No trial yet'
              }
              accentColor={
                latest && latest.ratio >= 1.04
                  ? pal.exp
                  : latest && latest.ratio <= 0.96
                    ? pal.comp
                    : pal.cyan
              }
              provenance="EXPLORATORY"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Dilation Ratio"
              value={latest ? latest.ratio.toFixed(2) : '--'}
              unit="x"
              tooltip="Ratio of perceived duration (target) to actual stopwatch duration (t_target / t_objective). Values > 1.0x indicate time felt wider/slower internally."
              sublabel="t_subj / t_obj"
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Objective Span"
              value={latest ? latest.objectiveSec.toFixed(1) : '--'}
              unit="s"
              tooltip="Exact stopwatch time elapsed before you tapped Spacebar. Kept hidden during blind runs to preserve psychophysical validity."
              sublabel={latest ? `Target ${latest.targetSec}s` : 'Hidden during run'}
              provenance={hardwareMeasuredProvenance}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Session Mean ψ"
              value={avgPsi !== null ? `${avgPsi >= 0 ? '+' : ''}${avgPsi.toFixed(1)}` : '--'}
              unit="°"
              tooltip={`Mean rotation angle stratified to ${modeLabelShort} trials, paired with Pearson r between clean HRV coherence and ψ once ${MIN_PEARSON_N}+ clean trials exist.`}
              sublabel={
                sessionInsights.cohPsiR !== null
                  ? `${modeLabelShort} n=${modeTrials.length} · r=${sessionInsights.cohPsiR >= 0 ? '+' : ''}${sessionInsights.cohPsiR.toFixed(2)}`
                  : `${modeLabelShort} n=${modeTrials.length} (r needs >=${MIN_PEARSON_N})`
              }
              provenance="EXPLORATORY"
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Calm vs. Baseline Comparison Strip (clean SQI trials only, stratified by active drillMode) */}
        {sessionInsights.deltaPsi !== null &&
          sessionInsights.calmMeanPsi !== null &&
          sessionInsights.baseMeanPsi !== null &&
          sessionInsights.calmMeanRatio !== null &&
          sessionInsights.baseMeanRatio !== null &&
          sessionInsights.deltaRatio !== null && (
            <div
              className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 min-w-0 ${
                isDarkMode
                  ? 'bg-slate-900/50 border-slate-800/80 text-slate-300'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {isIntuitive ? (
                <span className="break-words">
                  <strong className={isDarkMode ? 'text-cyan-400 font-medium' : 'text-cyan-700 font-medium'}>
                    Calm vs. Busy Comparison:
                  </strong>{' '}
                  During calmer runs (&gt;=65% calm), time felt{' '}
                  <strong className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                    {sessionInsights.deltaPsi >= 3
                      ? 'noticeably wider'
                      : sessionInsights.deltaPsi <= -3
                        ? 'slightly faster'
                        : 'about the same'}
                  </strong>{' '}
                  compared to busier baseline runs ({sessionInsights.calmCount} calm /{' '}
                  {sessionInsights.baseCount} baseline).
                </span>
              ) : isClassical ? (
                <>
                  <span
                    className={`font-mono text-[10px] uppercase tracking-wider ${
                      isDarkMode ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    {modeLabelShort} · Coh &gt;= {CALM_COHERENCE_THRESHOLD}% vs Baseline (Clean SQI)
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                    <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                      Calm ({sessionInsights.calmCount}): {sessionInsights.calmMeanRatio.toFixed(2)}x
                    </span>
                    <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
                      Base ({sessionInsights.baseCount}): {sessionInsights.baseMeanRatio.toFixed(2)}x
                    </span>
                    <span className={isDarkMode ? 'text-cyan-400 font-semibold' : 'text-cyan-700 font-semibold'}>
                      ΔRatio {sessionInsights.deltaRatio >= 0 ? '+' : ''}
                      {sessionInsights.deltaRatio.toFixed(2)}x
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <span
                    className={`font-mono text-[10px] uppercase tracking-wider ${
                      isDarkMode ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    {modeLabelShort} · Coh &gt;= {CALM_COHERENCE_THRESHOLD}% vs Baseline (Clean SQI)
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                    <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                      Calm ({sessionInsights.calmCount}): {sessionInsights.calmMeanPsi >= 0 ? '+' : ''}
                      {sessionInsights.calmMeanPsi.toFixed(1)}°
                    </span>
                    <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
                      Base ({sessionInsights.baseCount}): {sessionInsights.baseMeanPsi >= 0 ? '+' : ''}
                      {sessionInsights.baseMeanPsi.toFixed(1)}°
                    </span>
                    <span className={isDarkMode ? 'text-cyan-400 font-semibold' : 'text-cyan-700 font-semibold'}>
                      Δψ {sessionInsights.deltaPsi >= 0 ? '+' : ''}
                      {sessionInsights.deltaPsi.toFixed(1)}°
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

        {/* Trial Log Table (stratified to active mode; zero horizontal clip, full Dark + Light contrast) */}
        {modeTrials.length > 0 && (
          <div
            className={`rounded-lg border overflow-hidden min-w-0 ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b text-[10px] font-mono ${
                isDarkMode
                  ? 'border-slate-800/60 text-slate-400'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              <span>
                {isIntuitive
                  ? `${isSimulating ? 'Simulated' : 'Logged'} ${modeLabelShort} Tests (${modeTrials.length})`
                  : `${isSimulating ? 'Simulated' : 'Logged'} ${modeLabelShort} Trials (${modeTrials.length})`}
              </span>
              <div className="flex flex-wrap items-center gap-3">
                {!isIntuitive && (
                  <button
                    type="button"
                    onClick={exportTrialsCsv}
                    className={`inline-flex items-center gap-1 transition-colors ${
                      isDarkMode ? 'hover:text-cyan-300' : 'hover:text-cyan-700'
                    }`}
                  >
                    <Download size={11} /> Export CSV
                  </button>
                )}
                {(isSimulating || signalState.effectiveConnected || transientTrials.length > 0) ? (
                  <button
                    type="button"
                    onClick={handleClearTrials}
                    className={`inline-flex items-center gap-1 transition-colors ${
                      isDarkMode ? 'hover:text-slate-200' : 'hover:text-slate-900'
                    }`}
                  >
                    <RotateCcw size={11} />{' '}
                    {isSimulating
                      ? 'Clear Sim'
                      : signalState.effectiveConnected
                        ? 'Clear Saved'
                        : 'Clear Session'}
                  </button>
                ) : (
                  <span className={isDarkMode ? 'text-slate-500' : 'text-slate-500'}>
                    Read-only offline
                  </span>
                )}
              </div>
            </div>

            <div
              className={`max-h-44 overflow-y-auto divide-y ${
                isDarkMode ? 'divide-slate-800/50' : 'divide-slate-200/80'
              }`}
            >
              {modeTrials.slice(0, 10).map((t, i) => {
                const isUnsavedSession = !isSimulating && transientIds.has(t.id);
                return isIntuitive ? (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 text-xs tabular-nums min-w-0"
                  >
                    <span className={`font-mono text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                      #{modeTrials.length - i}
                      {isUnsavedSession ? ' (session)' : ''}
                    </span>
                    <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                      {t.targetSec}s goal -&gt; <strong>{t.objectiveSec.toFixed(1)}s</strong> real
                    </span>
                    <span
                      className={`font-medium ${
                        t.ratio >= 1.04
                          ? isDarkMode
                            ? 'text-amber-400'
                            : 'text-amber-700'
                          : t.ratio <= 0.96
                            ? isDarkMode
                              ? 'text-indigo-400'
                              : 'text-indigo-700'
                            : isDarkMode
                              ? 'text-emerald-400'
                              : 'text-emerald-700'
                      }`}
                    >
                      {t.ratio >= 1.04
                        ? `Stretched ${t.ratio.toFixed(2)}x`
                        : t.ratio <= 0.96
                          ? `Flew ${t.ratio.toFixed(2)}x`
                          : 'On Clock'}
                    </span>
                    <span className={`font-mono text-[10px] ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                      {t.sqiDegraded ? 'SQI noisy' : `Calm ${t.meanCoherence}%`}
                    </span>
                  </div>
                ) : (
                  <div
                    key={t.id}
                    className="grid grid-cols-2 sm:grid-cols-6 gap-x-2 gap-y-1 px-3 py-1.5 text-xs font-mono tabular-nums min-w-0"
                  >
                    <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>
                      #{modeTrials.length - i}
                      {isUnsavedSession ? ' *' : ''}
                    </span>
                    <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                      {t.objectiveSec.toFixed(1)}s / {t.targetSec}s
                    </span>
                    <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
                      {t.ratio.toFixed(2)}x
                    </span>
                    <span
                      className={
                        t.psiDeg >= 0
                          ? isDarkMode
                            ? 'text-amber-400'
                            : 'text-amber-700'
                          : isDarkMode
                            ? 'text-indigo-400'
                            : 'text-indigo-700'
                      }
                    >
                      {isClassical
                        ? `${t.objectiveSec - t.targetSec >= 0 ? '+' : ''}${(t.objectiveSec - t.targetSec).toFixed(1)}s`
                        : `ψ ${t.psiDeg >= 0 ? '+' : ''}${t.psiDeg.toFixed(1)}°`}
                    </span>
                    <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                      {t.sqiDegraded ? 'SQI noisy' : `Coh ${t.meanCoherence}%`}
                    </span>
                    <span className={`sm:text-right ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {t.pacedBreathing ? 'Paced' : `7Hz ${t.meanPurity}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Intra-Beat Cardiac-Phase Timing Mode (ec-Systole vs ec-Diastole + Live IBI) */}
        <div
          className={`rounded-xl border p-3.5 space-y-2.5 min-w-0 ${
            isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
            <div className="min-w-[min(210px,100%)] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className={`text-xs font-semibold break-words ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                  {copy.cardiacTitle}
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider ${
                    !isSimulating && signalState.effectiveConnected && pmdEcgActive && !signalState.signalNoisy
                      ? isDarkMode
                        ? 'text-emerald-400/85'
                        : 'text-emerald-700'
                      : isDarkMode
                        ? 'text-cyan-400/85'
                        : 'text-cyan-700'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      !isSimulating && signalState.effectiveConnected && pmdEcgActive && !signalState.signalNoisy
                        ? 'bg-emerald-400'
                        : 'bg-cyan-400'
                    }`}
                    aria-hidden="true"
                  />
                  {!isSimulating && signalState.effectiveConnected && pmdEcgActive && !signalState.signalNoisy
                    ? 'Measured'
                    : 'Model'}
                </span>
              </div>
              <div className={`text-[11px] leading-snug break-words mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {canTagCardiacPhase ? copy.cardiacReadyHint : copy.cardiacUnavailableHint}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!phaseTrialActive && !canTagCardiacPhase}
                onClick={handleCardiacPhaseTap}
                title={
                  canTagCardiacPhase
                    ? 'Tag 1.0 s tap onset to live ec-Systole vs ec-Diastole phase'
                    : 'Requires fresh Polar H10 PMD ECG (or Simulator) R-peaks with clean SQI'
                }
                className={`px-3 py-1.5 rounded-md text-xs font-mono font-semibold border transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  phaseTrialActive
                    ? isDarkMode
                      ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                      : 'bg-amber-50 border-amber-400 text-amber-800'
                    : isDarkMode
                      ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300 hover:bg-cyan-500/25'
                      : 'bg-cyan-50 border-cyan-400 text-cyan-800 hover:bg-cyan-100'
                }`}
              >
                {phaseTrialActive
                  ? copy.cardiacTapBtn
                  : canTagCardiacPhase
                    ? copy.cardiacStartBtn
                    : signalState.signalNoisy
                      ? 'Paused (Noisy SQI)'
                      : 'Requires PMD ECG + Live R-Peaks'}
              </button>
              {phaseTrials.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPhaseTrials([])}
                  className={`text-[11px] font-mono transition-colors ${
                    isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs min-w-0">
            <div
              className={`p-2 rounded border min-w-0 break-words ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {copy.cardiacIbiLabel}
              </div>
              <div className={`font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {signalState.liveIbiMs !== null ? `${signalState.liveIbiMs} ms` : '--'}
              </div>
            </div>

            <div
              className={`p-2 rounded border min-w-0 break-words ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {copy.cardiacSysLabel} (n={cardiacSummary.sysCount})
              </div>
              <div className={`font-semibold mt-0.5 ${isDarkMode ? 'text-rose-400' : 'text-rose-700'}`}>
                {cardiacSummary.sysMeanRatio !== null ? `${cardiacSummary.sysMeanRatio.toFixed(2)}x` : '--'}
              </div>
            </div>

            <div
              className={`p-2 rounded border min-w-0 break-words ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {copy.cardiacDiaLabel} (n={cardiacSummary.diaCount})
              </div>
              <div className={`font-semibold mt-0.5 ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                {cardiacSummary.diaMeanRatio !== null ? `${cardiacSummary.diaMeanRatio.toFixed(2)}x` : '--'}
              </div>
            </div>

            <div
              className={`p-2 rounded border min-w-0 break-words ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {copy.cardiacDeltaLabel}
              </div>
              <div className={`font-semibold mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                {cardiacSummary.hasDeltaPower && cardiacSummary.deltaRatio !== null
                  ? `${cardiacSummary.deltaRatio >= 0 ? '+' : ''}${cardiacSummary.deltaRatio.toFixed(2)}x`
                  : `Need >=${MIN_CARDIAC_PHASE_BIN_N} each (${Math.min(cardiacSummary.sysCount, cardiacSummary.diaCount)}/${MIN_CARDIAC_PHASE_BIN_N})`}
              </div>
            </div>
          </div>
        </div>

        <DualLensPanel
          laymanTitle="Does Deep Calm Stretch Your Sense of Time?"
          laymanBody="When your mind is racing, seconds fly by or feel jagged; when you settle into deep, steady breathing, time often feels wider and slower. This lab lets you close your eyes and tap when 15, 30, or 60 seconds feel done, then compares your gut feeling against the real clock and your heart rhythm."
          laymanTakeaway="Intuitive cue: It tests whether a calmer heartbeat actually changes how fast or slow time feels to you."
          classicalTitle="Internal Clock Psychophysics & Autonomic Time Perception"
          classicalBody="Blind interval production measures how accurately your internal pacemaker estimates objective clock durations (15s / 30s / 60s) without visual counters. Heartbeat salience, baroreceptor phase (systole vs. diastole), parasympathetic vagal tone, and meditative absorption reproducibly shift subjective duration perception."
          classicalFormula="Ratio = t_target / t_elapsed · Bias Δt = t_elapsed - t_target · Systole window = R+180..320 ms"
          frontierTitle="Bentov Ch. 4 Subjective Spacetime Axis Rotation"
          frontierBody="In Stalking the Wild Pendulum (Ch. 4), Bentov modeled altered time perception as a geometric rotation of the subjective time vector by angle ψ away from the objective clock axis (t_subj / t_obj = 1 / cos ψ). Comparing ψ across baseline and high-coherence trials lets you test whether deeper stillness rotates subjective time above the clock horizon."
          frontierCitation="Bentov (1977) Ch. 4 Figs. 24-25 · Craig (2009) Interoceptive Time Perception · Critchley & Garfinkel (2018)"
          isDarkMode={isDarkMode}
        />
      </div>
  );
};
