import React from 'react';
import {
  Award,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Headphones,
  Play,
  Radio,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import {
  BENTOV_BAND_MAX_HZ,
  BENTOV_BAND_MIN_HZ,
  BENTOV_TARGET_MAX_HZ,
  BENTOV_TARGET_MIN_HZ,
  SCHUMANN_FUNDAMENTAL_HZ,
  type BentovAnalysisResult
} from '../../../services/bentovDsp';
import {
  BENTOV_WARMUP_SEC,
  type BentovPersonalRecords,
  type BentovProtocolSummary,
  type BentovSqiGate
} from '../../../services/bentov_waveDsp';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
import { SuperfluidSpectrumCanvas } from '../../shared/SuperfluidSpectrumCanvas';
import {
  DualLensPanel,
  MetricReadout,
  type MetricProvenance
} from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { EyesClosedPulseFrame } from '../../shared/SensoryCueControls';

export interface BentovEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isConnected: boolean;
  isSimulating: boolean;
  viewTab: 'STANDING_WAVE' | 'LV_VORTEX_3D';
  setViewTab: (tab: 'STANDING_WAVE' | 'LV_VORTEX_3D') => void;
  showAudioDrawer: boolean;
  setShowAudioDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  showTuneDrawer: boolean;
  setShowTuneDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  showDeepPhysics: boolean;
  setShowDeepPhysics: React.Dispatch<React.SetStateAction<boolean>>;
  pauseDurationCap: 10 | 15 | 20;
  setPauseDurationCap: (sec: 10 | 15 | 20) => void;
  stage: 'IDLE' | 'BASELINE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN' | 'COMPLETE';
  protocolRunning: boolean;
  baselineAmp: number | null;
  sustainPurityPeak: number;
  completedSummary: BentovProtocolSummary | null;
  loggedToMemory: boolean;
  canSaveSummaryNow: boolean;
  saveNotice: string | null;
  audioPrefs: {
    binauralLock: boolean;
    spokenGuide: boolean;
    protocolChimes: boolean;
  };
  activeAudioCount: number;
  audioButtonLabel: string;
  masterMuted: boolean;
  cueCfg: { visualPulseEnabled: boolean; masterVolume: number };
  cueNotice: { soundLabel: string; reason: string; tone: 'emerald' | 'amber' } | null;
  onDismissCueNotice: () => void;
  carrierBaseHz: number;
  setCarrierBaseHz: (hz: number) => void;
  liveBeatHz: number;
  slowMoScale: 0.1 | 0.25 | 0.5;
  setSlowMoScale: (scale: 0.1 | 0.25 | 0.5) => void;
  linkedPacerRunning: boolean;
  bridgeRateBpm?: number;
  chestRespBpm?: number;
  onOpenBreathPacer?: () => void;
  onPauseUnifiedPacerIfRunning: () => void;
  onStartProtocol: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  onStopProtocol: () => void;
  onReleasePause: () => void;
  onToggleBinaural: () => void;
  onUpdateAudioPrefs: (patch: Partial<{ binauralLock: boolean; spokenGuide: boolean; protocolChimes: boolean }>) => void;
  onSilenceAllAudio: () => void;
  onToggleVisualHalo: () => void;
  onChangeMasterVolume: (vol: number) => void;
  onPreviewVoice: () => void;
  onPreviewChime: () => void;
  onLogToMemory: () => void;
  copy: {
    spectrumTab: string;
    vortexTab: string;
    peakLabel: string;
    purityLabel: string;
    gainLabel: string;
    restLabel: string;
  };
  liveState: { label: string; dotCls: string; pillCls: string };
  sqiGate: BentovSqiGate;
  hasActiveSignal: boolean;
  isWarmedUp: boolean;
  warmupLeftSec: number;
  isLocked: boolean;
  pulseIntensity: number;
  telemetryStatus: {
    spanSec: number;
    warmupPct: number;
    isSignalStale: boolean;
    currentStreakSec: number;
  };
  analysis: BentovAnalysisResult;
  gainRatio: number | null;
  records: BentovPersonalRecords;
  coherenceScore: number;
  sensorProvenance: MetricProvenance;
  stepperNode: React.ReactNode;
  oscilloscopeNode: React.ReactNode;
  onInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
}

const CARRIER_OPTIONS = [136.1, 216, 256] as const;
const SLOW_MO_OPTIONS = [0.1, 0.25, 0.5] as const;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const formatCranialMm = (mm: number) =>
  mm > 0 && Number.isFinite(mm) ? `~${Number(mm.toPrecision(2))} mm` : '--';

export const BentovEmpiricalBento: React.FC<BentovEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isConnected,
  isSimulating,
  viewTab,
  setViewTab,
  showAudioDrawer,
  setShowAudioDrawer,
  showTuneDrawer,
  setShowTuneDrawer,
  showDeepPhysics,
  setShowDeepPhysics,
  pauseDurationCap,
  setPauseDurationCap,
  stage,
  protocolRunning,
  baselineAmp,
  sustainPurityPeak,
  completedSummary,
  loggedToMemory,
  canSaveSummaryNow,
  saveNotice,
  audioPrefs,
  activeAudioCount,
  audioButtonLabel,
  masterMuted,
  cueCfg,
  cueNotice,
  onDismissCueNotice,
  carrierBaseHz,
  setCarrierBaseHz,
  liveBeatHz,
  slowMoScale,
  setSlowMoScale,
  linkedPacerRunning,
  bridgeRateBpm,
  chestRespBpm,
  onOpenBreathPacer,
  onPauseUnifiedPacerIfRunning,
  onStartProtocol,
  onStopProtocol,
  onReleasePause,
  onToggleBinaural,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onToggleVisualHalo,
  onChangeMasterVolume,
  onPreviewVoice,
  onPreviewChime,
  onLogToMemory,
  copy,
  liveState,
  sqiGate,
  hasActiveSignal,
  isWarmedUp,
  warmupLeftSec,
  isLocked,
  pulseIntensity,
  telemetryStatus,
  analysis,
  gainRatio,
  records,
  coherenceScore,
  sensorProvenance,
  stepperNode,
  oscilloscopeNode,
  onInit3D
}) => {
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {sqiGate.gated && hasActiveSignal && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="font-medium leading-snug break-words min-w-0">
            {sqiGate.reason === 'EXCESSIVE_MOTION'
              ? 'Thoracic motion artifact (>0.45 G dynamic RMS) -- standing-wave lock streaks, protocol sampling & PR persistence paused.'
              : 'Signal quality gate active (>20% beat artifacts or epoch rejection) -- standing-wave streaks & record persistence paused until clean signal returns.'}
          </span>
          <span className="font-mono text-[10px] shrink-0">
            {sqiGate.reason === 'EXCESSIVE_MOTION'
              ? 'Motion gated'
              : sqiGate.artifactPct > 0
                ? `${sqiGate.artifactPct}% artifacts`
                : 'Epoch gated'}
          </span>
        </div>
      )}

      <ModuleActionStrip
        left={
          <div className="flex flex-wrap items-center gap-2">
            <ActionSegmentedControl<'STANDING_WAVE' | 'LV_VORTEX_3D'>
              ariaLabel="Bentov standing wave view mode"
              value={viewTab}
              onChange={setViewTab}
              accent="amber"
              isDarkMode={isDarkMode}
              options={[
                { value: 'STANDING_WAVE', label: copy.spectrumTab },
                { value: 'LV_VORTEX_3D', label: copy.vortexTab }
              ]}
            />

            <ActionToggleButton
              active={showAudioDrawer || activeAudioCount > 0}
              onClick={() => setShowAudioDrawer(v => !v)}
              icon={masterMuted || activeAudioCount === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
              label={audioButtonLabel}
              accent={masterMuted ? 'rose' : 'emerald'}
              isDarkMode={isDarkMode}
              title="Choose optional audio layers -- all audio stays silent until explicitly enabled"
            />

            <ActionToggleButton
              active={showTuneDrawer}
              onClick={() => setShowTuneDrawer(v => !v)}
              icon={<SlidersHorizontal size={12} />}
              label={`Protocol · ${pauseDurationCap}s`}
              accent="amber"
              isDarkMode={isDarkMode}
              title="Adjust safe exhale-pause cap and binaural carrier tone"
            />
          </div>
        }
        right={
          <div className="flex flex-wrap items-center gap-2">
            {linkedPacerRunning && !protocolRunning && (
              <button
                type="button"
                onClick={onPauseUnifiedPacerIfRunning}
                className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-violet-500/40 bg-violet-500/15 text-violet-300 hover:bg-violet-500/25'
                    : 'border-violet-400 bg-violet-50 text-violet-800 hover:bg-violet-100'
                }`}
              >
                <Wind size={12} />
                <span>Pacer On{bridgeRateBpm ? ` (${bridgeRateBpm.toFixed(1)}/m)` : ''} · Pause</span>
              </button>
            )}

            {!protocolRunning ? (
              <button
                type="button"
                onClick={onStartProtocol}
                className="h-8 sm:h-7 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={12} fill="currentColor" />
                <span>Start Eyes-Closed Protocol</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {stage === 'EXHALE_PAUSE' && (
                  <button
                    type="button"
                    onClick={onReleasePause}
                    className={`h-8 sm:h-7 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isDarkMode
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
                        : 'bg-emerald-100 border-emerald-400 text-emerald-900 hover:bg-emerald-200/80'
                    }`}
                  >
                    <span>Release Breath Now</span>
                    <kbd
                      className={`px-1.5 py-0.5 text-[10px] font-mono rounded border ${
                        isDarkMode
                          ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
                          : 'bg-white border-emerald-400 text-emerald-800'
                      }`}
                    >
                      Space
                    </kbd>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStopProtocol}
                  className={`h-8 sm:h-7 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-300 hover:bg-rose-500/30'
                      : 'bg-rose-100 border-rose-400 text-rose-800 hover:bg-rose-200/80'
                  }`}
                >
                  <Square size={11} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </div>
            )}
          </div>
        }
      />

      {showAudioDrawer && (
        <div
          className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${
            isDarkMode ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col min-w-0">
              <span className={`font-semibold ${heading}`}>Opt-In Biofeedback Audio &amp; Halo</span>
              <span className={`text-[10px] leading-snug ${subtle}`}>
                {masterMuted
                  ? 'Global app master mute is active -- unmute app audio to hear binaural, voice, or chimes.'
                  : 'All audio layers start silent on load. Enable only the cues you want for eyes-closed practice.'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {activeAudioCount > 0 && (
                <button
                  type="button"
                  onClick={onSilenceAllAudio}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                    isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-300 bg-slate-50 text-slate-700'
                  }`}
                >
                  <VolumeX size={11} />
                  <span>Silence All</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAudioDrawer(false)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                Done
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                key: 'binauralLock' as const,
                title: 'Aortic Binaural Lock',
                sound: `${carrierBaseHz} Hz + ${liveBeatHz.toFixed(2)} Hz`,
                when: 'Stereo beat tracks parabolic aortic peak (5.5-8.5 Hz, headphones recommended).',
                preview: onToggleBinaural,
                previewLabel: audioPrefs.binauralLock ? 'Stop' : 'Start'
              },
              {
                key: 'spokenGuide' as const,
                title: 'Spoken Stage Guide',
                sound: 'Calm voice transitions',
                when: 'Announces Settle, Exhale-Pause, Shallow Sustain, and Complete.',
                preview: onPreviewVoice,
                previewLabel: 'Hear'
              },
              {
                key: 'protocolChimes' as const,
                title: 'Protocol Chimes & 3-2-1 Ticks',
                sound: 'Bowl · countdown · chord',
                when: 'Soft bowl on pause start, final 3s ticks, and completion chime.',
                preview: onPreviewChime,
                previewLabel: 'Hear'
              }
            ].map(item => (
              <div
                key={item.key}
                className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                  audioPrefs[item.key] && !masterMuted
                    ? isDarkMode
                      ? 'border-emerald-500/40 bg-emerald-950/20'
                      : 'border-emerald-500/50 bg-emerald-50/50'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-950/50'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={audioPrefs[item.key] && !(item.key === 'binauralLock' && masterMuted)}
                    onChange={e => onUpdateAudioPrefs({ [item.key]: e.target.checked })}
                    className="mt-0.5 accent-emerald-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug break-words ${heading}`}>{item.title}</span>
                    <span className={`text-[10px] font-mono ${subtle}`}>{item.sound}</span>
                    <span className={`text-[10px] leading-snug mt-0.5 ${subtle}`}>{item.when}</span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={item.preview}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 ${
                    isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  <Headphones size={10} />
                  <span>{item.previewLabel}</span>
                </button>
              </div>
            ))}
          </div>

          <div className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <button
              type="button"
              onClick={onToggleVisualHalo}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${
                cueCfg.visualPulseEnabled
                  ? isDarkMode
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    : 'bg-amber-50 text-amber-800 border-amber-400'
                  : isDarkMode
                    ? 'bg-slate-900/60 text-slate-400 border-slate-800'
                    : 'bg-white text-slate-600 border-slate-300'
              }`}
            >
              {cueCfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
              <span>Visual Halo {cueCfg.visualPulseEnabled ? 'On' : 'Off'}</span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <span className={`text-[10px] font-mono ${subtle}`}>Master Vol {Math.round(cueCfg.masterVolume * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={cueCfg.masterVolume}
                onChange={e => onChangeMasterVolume(parseFloat(e.target.value))}
                aria-label="Bentov biofeedback master volume"
                className="w-24 accent-amber-500 cursor-pointer"
              />
            </div>
          </div>

          {cueNotice && (
            <div role="status" aria-live="polite" className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px] ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
              <span className="leading-snug break-words">
                <strong className={heading}>{cueNotice.soundLabel}</strong>
                <span className={subtle}> · {cueNotice.reason}</span>
              </span>
              <button type="button" onClick={onDismissCueNotice} className={`text-[10px] font-mono hover:underline shrink-0 ${subtle}`}>
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {showTuneDrawer && (
        <div
          className={`rounded-lg border px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
            isDarkMode ? 'bg-slate-900/60 border-slate-800/90 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] font-medium ${subtle}`}>Binaural Carrier:</span>
            <div className="flex flex-wrap items-center gap-1">
              {CARRIER_OPTIONS.map(hz => (
                <button
                  key={hz}
                  type="button"
                  onClick={() => setCarrierBaseHz(hz)}
                  className={`px-2 py-1 rounded border text-[11px] font-mono ${
                    carrierBaseHz === hz
                      ? isDarkMode
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-amber-100 text-amber-900 border-amber-400 font-semibold'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-400'
                        : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {hz} Hz
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] font-medium ${subtle}`}>Safe Pause Cap:</span>
            <div className="flex items-center gap-1">
              {([10, 15, 20] as const).map(sec => (
                <button
                  key={sec}
                  type="button"
                  disabled={protocolRunning}
                  onClick={() => setPauseDurationCap(sec)}
                  className={`px-2 py-1 rounded border text-[11px] font-mono disabled:opacity-40 ${
                    pauseDurationCap === sec
                      ? isDarkMode
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-amber-100 text-amber-900 border-amber-400 font-semibold'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-400'
                        : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          {onOpenBreathPacer && (
            <button
              type="button"
              onClick={onOpenBreathPacer}
              className={`inline-flex items-center gap-1.5 text-[11px] font-medium hover:underline ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}
            >
              <Wind size={12} />
              <span>Open Unified Breath Pacer</span>
            </button>
          )}
        </div>
      )}

      {!showAudioDrawer && cueNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/35 bg-amber-950/25 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="leading-snug break-words">
            <strong>{cueNotice.soundLabel}</strong> · {cueNotice.reason}
          </span>
          <button type="button" onClick={onDismissCueNotice} className="text-[10px] font-mono hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {stepperNode}

      {stage === 'COMPLETE' && completedSummary && (
        <div
          className={`rounded-lg border px-3.5 py-3 flex flex-col gap-2 ${
            isDarkMode ? 'bg-emerald-950/25 border-emerald-500/35 text-slate-200' : 'bg-emerald-50 border-emerald-300 text-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs min-w-0">
              <span className={`inline-flex items-center gap-1.5 font-semibold ${isDarkMode ? 'text-emerald-400' : 'text-emerald-800'}`}>
                <CheckCircle2 size={14} />
                <span>Protocol Summary</span>
              </span>
              <span className="font-mono text-xs">
                Base <strong className={heading}>{completedSummary.baselineAmp} mG</strong> to Pause{' '}
                <strong className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>{completedSummary.pauseAmp} mG</strong>
              </span>
              <span className="font-mono text-xs">
                Gain <strong className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>{completedSummary.gainRatio !== null ? `${completedSummary.gainRatio.toFixed(2)}x` : '--'}</strong>
              </span>
              <span className="font-mono text-xs">
                Sustain Peak <strong className={isDarkMode ? 'text-emerald-300' : 'text-emerald-800'}>{completedSummary.sustainPurityPeak}%</strong>
              </span>
              <span className={`font-mono text-xs ${subtle}`}>
                Mean {completedSummary.meanPeakFreqHz > 0 ? `${completedSummary.meanPeakFreqHz.toFixed(2)} Hz` : '--'}
              </span>
              {completedSummary.demoUnsaved && (
                <span className={`font-mono text-[11px] ${isDarkMode ? 'text-amber-300' : 'text-amber-800'}`}>
                  {isSimulating ? '· Demo mode (not persisted)' : '· Sensor disconnected (not persisted)'}
                </span>
              )}
              {!completedSummary.sqiClean && (
                <span className={`font-mono text-[11px] ${isDarkMode ? 'text-rose-300' : 'text-rose-700'}`}>
                  · Signal noise during capture
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onLogToMemory}
              disabled={loggedToMemory}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 ${
                loggedToMemory
                  ? isDarkMode
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 cursor-default'
                    : 'bg-emerald-100 border-emerald-400 text-emerald-800 cursor-default'
                  : canSaveSummaryNow
                    ? isDarkMode
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-amber-100 border-amber-400 text-amber-900'
                    : isDarkMode
                      ? 'bg-slate-900/60 border-slate-700 text-slate-400'
                      : 'bg-white border-slate-300 text-slate-600'
              }`}
            >
              {loggedToMemory ? <BookmarkCheck size={13} /> : <BookmarkPlus size={13} />}
              <span>{loggedToMemory ? 'Saved to Memory' : 'Save to Coherence Memory'}</span>
            </button>
          </div>
          {saveNotice && (
            <div role="status" className={`text-[11px] font-medium ${loggedToMemory ? (isDarkMode ? 'text-emerald-300' : 'text-emerald-800') : isDarkMode ? 'text-amber-300' : 'text-amber-800'}`}>
              {saveNotice}
            </div>
          )}
        </div>
      )}

      <EyesClosedPulseFrame
        intensity={pulseIntensity}
        accentHex={stage === 'EXHALE_PAUSE' ? '#f59e0b' : isLocked ? '#10b981' : '#06b6d4'}
        active={hasActiveSignal && !sqiGate.gated && (protocolRunning || isLocked || analysis.inStandingWaveZone)}
        isDarkMode={isDarkMode}
        className="max-sm:order-[-20]"
      >
        {viewTab === 'STANDING_WAVE' ? (
          <div className={`p-3.5 sm:p-4 max-sm:flex max-sm:flex-col max-sm:gap-2.5 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
            {hasActiveSignal && !isWarmedUp && (
              <div className="mb-3 max-sm:mb-0 flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className={`font-medium ${heading}`}>
                    Calibrating 4.0 s narrowband ACC window -- {Math.ceil(warmupLeftSec)} s until lock metrics settle
                  </span>
                  <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
                    {telemetryStatus.spanSec.toFixed(1)} / {BENTOV_WARMUP_SEC.toFixed(1)} s
                  </span>
                </div>
                <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div className="h-full bg-sky-500 transition-all duration-300" style={{ width: `${Math.max(5, telemetryStatus.warmupPct)}%` }} />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 max-sm:mb-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 ${liveState.pillCls}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${liveState.dotCls}`} />
                  <span>{liveState.label}</span>
                </span>
                {isSimulating && (
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono shrink-0 ${isDarkMode ? 'border-amber-500/45 bg-amber-500/15 text-amber-300' : 'border-amber-400 bg-amber-100 text-amber-900'}`}>
                    Simulated 2.75x pause gain active
                  </span>
                )}
                <span className={`font-mono text-[10px] leading-snug break-words ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Zero-Phase Butterworth + Goertzel (4.5-9.5 Hz) · {analysis.sampleRateHz || 0} Hz fs · g={analysis.gravityAlignedAxis}
                  {isSimulating ? ' · Simulator' : isConnected ? ' · Live Polar H10' : ' · Standby'}
                </span>
              </div>
              <span className={`text-[10px] font-mono leading-snug ${isDarkMode ? 'text-amber-400' : 'text-amber-700 font-medium'}`}>
                Target: {BENTOV_TARGET_MIN_HZ}-{BENTOV_TARGET_MAX_HZ} Hz · Band: {BENTOV_BAND_MIN_HZ}-{BENTOV_BAND_MAX_HZ} Hz · Schumann: {SCHUMANN_FUNDAMENTAL_HZ} Hz
              </span>
            </div>

            <div className="w-full h-56 max-sm:order-[-20]">
              {hasActiveSignal ? (
                <SuperfluidSpectrumCanvas
                  spectrum={analysis.spectrum}
                  domainMin={4.5}
                  domainMax={9.5}
                  targetBand={[BENTOV_TARGET_MIN_HZ, BENTOV_TARGET_MAX_HZ]}
                  referenceLine={{
                    hz: SCHUMANN_FUNDAMENTAL_HZ,
                    label: '7.83 Hz',
                    color: isDarkMode ? '#06b6d4' : '#0e7490'
                  }}
                  peakFreqHz={analysis.peakFreqHz}
                  inTargetZone={isLocked || (isWarmedUp && analysis.inStandingWaveZone)}
                  accentHex="#f59e0b"
                  valueLabel="Compensated Peak"
                  unit="mG"
                  minYCeiling={2.4}
                  isDarkMode={isDarkMode}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  heightClass="h-56"
                  ariaLabel="Superfluid 4.5 to 9.5 Hz aortic standing-wave resonance spectrum"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-center gap-1.5 px-3">
                  <Radio size={20} className="text-slate-500" />
                  <p className={`text-xs font-mono leading-relaxed ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    {telemetryStatus.isSignalStale
                      ? 'Thoracic ACC stream stalled (>6 s without samples). Reconnect Polar H10 PMD ACC or resume simulator.'
                      : `Start Simulator or connect Polar H10 (200 Hz ACC) to sample the ${BENTOV_TARGET_MIN_HZ}-${BENTOV_TARGET_MAX_HZ} Hz aortic band.`}
                  </p>
                </div>
              )}
            </div>

            {oscilloscopeNode}
          </div>
        ) : (
          <ThreeStage
            onInit={onInit3D}
            cameraPosition={[0.15, -0.05, 4.55]}
            cameraTarget={[-0.12, -0.18, 0]}
            specLabel={
              !hasActiveSignal
                ? 'LV 60 deg Oblique Vortex · Awaiting Thoracic ACC'
                : `LV 60 deg Oblique Vortex · Aortic 1/2-lambda Standing Wave · ${isWarmedUp ? `${analysis.peakFreqHz.toFixed(2)} Hz` : 'Calibrating'} (${slowMoScale}x view)`
            }
            heightClass="h-80"
            isMinimized={isHidden}
            isPowered={isPowered}
            controlsDock={
              <div className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[10px] font-mono ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                <div className="flex items-center gap-1.5">
                  <span>Wave View Speed:</span>
                  {SLOW_MO_OPTIONS.map(s => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSlowMoScale(s)}
                      className={`px-2 py-0.5 rounded border ${
                        slowMoScale === s
                          ? isDarkMode
                            ? 'bg-amber-500/25 text-amber-300 border-amber-500/50'
                            : 'bg-amber-50 text-amber-800 border-amber-500 font-semibold'
                          : isDarkMode
                            ? 'border-slate-700 text-slate-400'
                            : 'border-slate-300 bg-slate-100 text-slate-700'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
                <span className="hidden sm:inline text-slate-500">|</span>
                <span className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700 font-medium'}>
                  Nodes: Valve &amp; Iliac Fork · Antinode: {hasActiveSignal ? `${analysis.bandAmplitudeMg.toFixed(2)} mG RMS` : '--'}
                </span>
              </div>
            }
          />
        )}
      </EyesClosedPulseFrame>

      <div
        className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
          isDarkMode ? 'bg-slate-900/45 border-slate-800/80 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="inline-flex items-center gap-1.5">
            <Award size={12} className={isLocked ? 'text-emerald-700 dark:text-emerald-500 shrink-0' : 'text-amber-700 dark:text-amber-500 shrink-0'} />
            <span className={isLocked ? (isDarkMode ? 'text-emerald-300 font-semibold' : 'text-emerald-700 font-semibold') : ''}>
              7 Hz Lock Streak {fmtDuration(telemetryStatus.currentStreakSec)}
            </span>
          </span>
          {typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm >= 3 && chestRespBpm <= 35 && (
            <span className={subtle}>ACC Resp {chestRespBpm.toFixed(1)}/min</span>
          )}
        </div>
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] ${subtle}`}>
          <span>Best Streak {records.longestLockStreakSec > 0 ? fmtDuration(records.longestLockStreakSec) : '--'}</span>
          <span>Best Gain {records.bestGainRatio > 0 ? `${records.bestGainRatio.toFixed(2)}x` : '--'}</span>
          <span>Best Purity {records.bestSustainPurity > 0 ? `${records.bestSustainPurity}%` : '--'}</span>
          {isSimulating && <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>PRs paused in demo</span>}
        </div>
      </div>

      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <MetricReadout
          label={copy.peakLabel}
          value={isWarmedUp ? analysis.peakFreqHz.toFixed(2) : hasActiveSignal ? '...' : '--'}
          unit="Hz"
          sublabel={!hasActiveSignal ? 'Awaiting 200 Hz ACC' : !isWarmedUp ? `Warming up (${Math.floor(telemetryStatus.spanSec)} / 4 s)` : isLocked ? `Standing-Wave Lock (${BENTOV_BAND_MIN_HZ}-${BENTOV_BAND_MAX_HZ} Hz)` : 'Monitoring 5.5-8.5 Hz'}
          tooltip="Parabolic-interpolated peak frequency of the aortic pressure reflection inside the 4.5-9.5 Hz band (orthogonal vertical + AP spectral power)."
          provenance={sensorProvenance}
          accentColor={isLocked ? '#10b981' : analysis.inStandingWaveZone && isWarmedUp ? '#f59e0b' : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.purityLabel}
          value={isWarmedUp ? analysis.spectralPurity : hasActiveSignal ? '...' : '--'}
          unit={isWarmedUp ? '%' : undefined}
          sublabel={!hasActiveSignal ? 'Awaiting ACC spectrum' : !isWarmedUp ? 'Settling Hann ENBW' : sustainPurityPeak > 0 ? `Sustain Peak ${sustainPurityPeak}% · Q=${analysis.qFactor.toFixed(1)}` : `Resonator Q ~ ${analysis.qFactor.toFixed(1)}`}
          tooltip="Share of narrowband power focused around the peak frequency; higher Q means a sharper, cleaner resonant ring."
          provenance={sensorProvenance}
          accentColor={isWarmedUp && analysis.spectralPurity >= 50 ? '#10b981' : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.gainLabel}
          value={gainRatio !== null ? `${gainRatio.toFixed(2)}x` : isWarmedUp ? analysis.bandAmplitudeMg.toFixed(2) : hasActiveSignal ? '...' : '--'}
          unit={gainRatio !== null || !isWarmedUp ? undefined : 'mG'}
          sublabel={isSimulating ? 'Simulated 2.75x pause gain active' : baselineAmp !== null ? `Base ${baselineAmp} mG · Target ~3x` : '6.5-7.8 Hz RMS · Run Exhale-Pause'}
          tooltip="Parseval-calibrated 6.5-7.8 Hz RMS amplitude (mG) and settled exhale-pause gain ratio vs normal breathing baseline."
          provenance={sensorProvenance}
          accentColor={gainRatio !== null && gainRatio >= 1.8 ? '#f59e0b' : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.restLabel}
          value={isWarmedUp ? analysis.restPointsPerSec.toFixed(1) : hasActiveSignal ? '...' : '--'}
          unit={isWarmedUp ? '/s' : undefined}
          sublabel={isWarmedUp ? `Cranial Est ${formatCranialMm(analysis.brainMicroAccelMm)} (model)` : 'Zero-velocity turning points'}
          tooltip="True zero-velocity turning points (v(t)=0 from integrated bandpass acceleration) paired with a 0.22-coupled cranial displacement model."
          provenance="MODEL"
          isDarkMode={isDarkMode}
        />
      </div>

      <button
        type="button"
        onClick={() => setShowDeepPhysics(v => !v)}
        aria-expanded={showDeepPhysics}
        className={`self-start inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors ${
          isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <ChevronDown size={13} className={`transition-transform ${showDeepPhysics ? 'rotate-180' : ''}`} />
        <span>{showDeepPhysics ? 'Hide 4-Stage Deep Biophysics Chain' : 'Show 4-Stage Coupled Oscillator Chain'}</span>
      </button>

      {showDeepPhysics && (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3 rounded-lg border text-xs ${
            isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
              <span className={subtle}>01. Heart-Aorta 1/2-lambda</span>
              <span className={`text-[9px] uppercase ${sensorProvenance === 'MEASURED' ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700') : isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                {sensorProvenance === 'MEASURED' ? 'Measured' : 'Model'}
              </span>
            </div>
            <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
              {isWarmedUp ? `${analysis.peakFreqHz.toFixed(2)} Hz · ${analysis.bandAmplitudeMg.toFixed(2)} mG` : hasActiveSignal ? 'Calibrating...' : '--'}
            </div>
            <div className={`text-[10px] ${subtle}`}>Valve to iliac bifurcation RMS</div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
              <span className={subtle}>02. Cranial Micro-Motion</span>
              <span className={`text-[9px] uppercase ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>Model</span>
            </div>
            <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
              {isWarmedUp ? formatCranialMm(analysis.brainMicroAccelMm) : '--'}
            </div>
            <div className={`text-[10px] ${subtle}`}>Scaled d = a / omega^2 (0.22 coupling)</div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
              <span className={subtle}>03. Earth-Ionosphere</span>
              <span className={`text-[9px] uppercase ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>Exploratory</span>
            </div>
            <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
              {isWarmedUp ? `Delta ${analysis.schumannOffsetHz.toFixed(2)} Hz` : '--'}
            </div>
            <div className={`text-[10px] ${subtle}`}>7.83 Hz textbook · ~200 V/m gradient</div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
              <span className={subtle}>04. Resonator Q &amp; Coupling</span>
              <span className={`text-[9px] uppercase ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>Exploratory</span>
            </div>
            <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
              {isWarmedUp ? `Q ${analysis.qFactor.toFixed(1)} · Coh ${Math.round(coherenceScore)}%` : hasActiveSignal ? `Coh ${Math.round(coherenceScore)}%` : '--'}
            </div>
            <div className={`text-[10px] ${subtle}`}>Bentov 10 cm (4 in) near-field knee</div>
          </div>
        </div>
      )}

      <div
        className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-xs leading-relaxed ${
          isDarkMode ? 'bg-slate-900/60 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'
        }`}
      >
        <ShieldAlert size={14} className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-600'}`} />
        <span className="min-w-0 break-words">
          Practice note: Exhale-pauses are strictly capped at 10-20 seconds and should remain effortless and unstrained. Press Spacebar or tap Release immediately at any sign of air hunger or lightheadedness. Experimental biofeedback model -- not a medical diagnostic tool.
        </span>
      </div>

      <DualLensPanel
        classicalTitle="Ballistocardiography (BCG) & Zero-Phase Narrowband Accelerometry"
        classicalBody="Every left-ventricular ejection launches a pressure pulse down the thoracic aorta that reflects off the iliac bifurcation. Gravity-aligned axis projection and a zero-phase 2nd-order Butterworth bandpass (3.0-10.5 Hz) followed by a Hann-windowed Goertzel DFT with 3-point parabolic peak interpolation isolate this mechanical resonance without passband bias."
        classicalFormula="X(f) = (2 / (W * |H(f)|^2)) |Sum w[n] * a_bp[n] * e^(-i*2*pi*f*n/fs)| · Gain = A_pause / A_baseline"
        frontierTitle="Bentov Micromotion & Helical LV Vortex Coupling"
        frontierBody="Itzhak Bentov hypothesized that when breath interference subsides during meditation or gentle exhale-pause, the aorta behaves as a half-wavelength ~7 Hz standing-wave resonator (~3x amplitude buildup) coupling subtle cranial micromotion (0.005-0.010 mm) toward the Earth-ionosphere 7.83 Hz cavity; Kilner & Buckberg highlight the heart's 60 deg oblique counterclockwise LV vortex minimizing systolic inertia."
        frontierCitation="Bentov (1977) Stalking the Wild Pendulum pp. 26-44 · Burleson & Schwartz (2005) · Kilner (Nature 2000)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
