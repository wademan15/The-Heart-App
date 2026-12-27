import React from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Keyboard,
  Play,
  RotateCcw,
  Sparkles,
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
import { VoiceCustomizerPanel } from '../../shared/VoiceCustomizerPanel';
import { CalmText } from '../../shared/CalmText';

export interface InteroceptionEmpiricalBentoProps {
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
  whAwaitingSpeech: boolean;
  waitingExhaleGate: boolean;
  countedInput: string;
  setCountedInput: (v: string) => void;
  bpm: number;
  coherenceScore: number;
  hasLiveSignal: boolean;
  isLiveWarm: boolean;
  warmupBeats: number;
  warmupRequired: number;
  isBlinded: boolean;
  isRunningActive: boolean;
  isDemoSession: boolean;
  whiteheadTimingValid: boolean;
  hasHighHrWarning: boolean;
  delayPlan: { delayedMs: number; isOverlapRisk: boolean; rrMs: number };
  sqi: { isDegraded: boolean; artifactPct: number };
  exhaleGatedFocus: boolean;
  setExhaleGatedFocus: React.Dispatch<React.SetStateAction<boolean>>;
  exhaleGateBlocked: boolean;
  respGate: { hasBreathSource: boolean; isExhaleWindow: boolean; breathSourceKind: string; respPhase: string };
  liveRespRateLabel: string | null;
  exhaleStats: { exhaleCount: number; exhaleSchAcc: number | null; inhaleSchAcc: number | null; exhaleWhAcc: number | null; inhaleWhAcc: number | null };
  isMasterMuted: boolean;
  audioPrefs: { whiteheadTones: boolean; protocolChimes: boolean; spokenGuide: boolean };
  activeAudioCount: number;
  hasAnyAudioEnabled: boolean;
  showAudioDrawer: boolean;
  setShowAudioDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  showVoiceStudio: boolean;
  setShowVoiceStudio: React.Dispatch<React.SetStateAction<boolean>>;
  sensoryCfg: { visualPulseEnabled: boolean; masterVolume: number };
  onUpdateSensoryConfig: (patch: Partial<{ visualPulseEnabled: boolean; masterVolume: number }>) => void;
  protocolNotice: { text: string; tone: 'amber' | 'rose' | 'emerald' | 'cyan' } | null;
  statusBadge: { label: string; cls: string };
  copy: {
    schandryTab: string;
    whiteheadTab: string;
    exhaleToggle: string;
    schandryMetric: string;
    whiteheadMetric: string;
    sdtMetric: string;
    coherenceMetric: string;
    maiaHeading: string;
    maiaSubtitle: string;
    maiaMfLabel: string;
    maiaCompareLabel: string;
  };
  lastSchandryFeedback: SchandryTrial | null;
  lastWhFeedback: WhiteheadTrial | null;
  activeSchandryTrials: SchandryTrial[];
  activeWhTrials: WhiteheadTrial[];
  realTrialsTotal: number;
  schandrySummary: { count: number; meanAccPct: number | null; meanBiasBeats: number | null };
  whCorrectCount: number;
  whAccuracyPct: number | null;
  sdtStats: { dPrime: number; criterionC: number; aboveChanceP: number } | null;
  hardwareLiveProvenance: MetricProvenance;
  schandryProvenance: MetricProvenance;
  whiteheadProvenance: MetricProvenance;
  trendPointsCount: number;
  maiaScores: MaiaScores;
  maiaCalib: MaiaCalibrationSummary;
  maiaSessionOnlyNote: boolean;
  mfPowerText: string;
  mfWorkloadState: string;
  onUpdateMaia: (field: keyof MaiaScores, val: number) => void;
  canStartSchandry: boolean;
  canStartWhitehead: boolean;
  onStartSchandry: () => void;
  onSubmitSchandryCount: (e: React.FormEvent) => void;
  onStartWhitehead: () => void;
  onSubmitWhiteheadJudgment: (choice: 'SYNC_200' | 'DELAY_500') => void;
  onCancelActiveProtocol: () => void;
  onUpdateAudioPrefs: (patch: Partial<{ whiteheadTones: boolean; protocolChimes: boolean; spokenGuide: boolean }>) => void;
  onMuteAllLocalAudio: () => void;
  onPreviewTone: () => void;
  onPreviewChime: () => void;
  onPreviewVoice: () => void;
  onStartLinkedPacer: () => void;
  onStopLinkedPacer?: () => void;
  onOpenBreathPacer?: () => void;
  onExportCsv: () => void;
  onClearActiveTrials: () => void;
  drawInteroCanvas: (ctx: CanvasDrawContext) => void;
  drawTrendCanvas: (ctx: CanvasDrawContext) => void;
}

export const InteroceptionEmpiricalBento: React.FC<InteroceptionEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  tab,
  setTab,
  windowSec,
  setWindowSec,
  schandryPhase,
  whPhase,
  whTonesPlayed,
  whAwaitingSpeech,
  waitingExhaleGate,
  countedInput,
  setCountedInput,
  bpm,
  coherenceScore,
  hasLiveSignal,
  isLiveWarm,
  warmupBeats,
  warmupRequired,
  isBlinded,
  isRunningActive,
  isDemoSession,
  whiteheadTimingValid,
  hasHighHrWarning,
  delayPlan,
  sqi,
  exhaleGatedFocus,
  setExhaleGatedFocus,
  exhaleGateBlocked,
  respGate,
  liveRespRateLabel,
  exhaleStats,
  isMasterMuted,
  audioPrefs,
  activeAudioCount,
  hasAnyAudioEnabled,
  showAudioDrawer,
  setShowAudioDrawer,
  showVoiceStudio,
  setShowVoiceStudio,
  sensoryCfg,
  onUpdateSensoryConfig,
  protocolNotice,
  statusBadge,
  copy,
  lastSchandryFeedback,
  lastWhFeedback,
  activeSchandryTrials,
  activeWhTrials,
  realTrialsTotal,
  schandrySummary,
  whCorrectCount,
  whAccuracyPct,
  sdtStats,
  hardwareLiveProvenance,
  schandryProvenance,
  whiteheadProvenance,
  trendPointsCount,
  maiaScores,
  maiaCalib,
  maiaSessionOnlyNote,
  mfPowerText,
  mfWorkloadState,
  onUpdateMaia,
  canStartSchandry,
  canStartWhitehead,
  onStartSchandry,
  onSubmitSchandryCount,
  onStartWhitehead,
  onSubmitWhiteheadJudgment,
  onCancelActiveProtocol,
  onUpdateAudioPrefs,
  onMuteAllLocalAudio,
  onPreviewTone,
  onPreviewChime,
  onPreviewVoice,
  onStartLinkedPacer,
  onStopLinkedPacer,
  onOpenBreathPacer,
  onExportCsv,
  onClearActiveTrials,
  drawInteroCanvas,
  drawTrendCanvas
}) => (
  <div className="flex flex-col gap-3.5 min-w-0">
    {isDemoSession && (
      <div
        role="status"
        className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
          isDarkMode ? 'bg-cyan-950/30 border-cyan-500/35 text-cyan-200' : 'bg-cyan-50 border-cyan-300 text-cyan-900'
        }`}
      >
        <span>
          Simulator Mode — trial logs and MAIA ratings remain session-only and never persist to real hardware baselines.
        </span>
        <span className="font-mono text-[10px] shrink-0">{realTrialsTotal} real saved</span>
      </div>
    )}

    {sqi.isDegraded && hasLiveSignal && (
      <div
        role="status"
        className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
          isDarkMode ? 'bg-amber-950/35 border-amber-500/45 text-amber-200' : 'bg-amber-50 border-amber-400 text-amber-900'
        }`}
      >
        <div className="flex items-start gap-2 min-w-0">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>Signal Quality Gate active (&gt;20% beat artifacts or epoch rejected) — real baseline persistence is paused until clean NN beats return.</span>
        </div>
        <span className="font-mono text-[10px] shrink-0 tabular-nums">
          {sqi.artifactPct > 0 ? `${sqi.artifactPct}% artifacts` : 'Epoch rejected'}
        </span>
      </div>
    )}

    {protocolNotice && (
      <div
        role="status"
        className={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 ${
          protocolNotice.tone === 'rose'
            ? isDarkMode
              ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
              : 'bg-rose-50 border-rose-300 text-rose-900'
            : protocolNotice.tone === 'emerald'
              ? isDarkMode
                ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                : 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : protocolNotice.tone === 'cyan'
                ? isDarkMode
                  ? 'bg-cyan-950/35 border-cyan-500/40 text-cyan-200'
                  : 'bg-cyan-50 border-cyan-300 text-cyan-900'
                : isDarkMode
                  ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}
      >
        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
        <span className="min-w-0 break-words">{protocolNotice.text}</span>
      </div>
    )}

    <ModuleActionStrip
      left={
        <>
          <ActionSegmentedControl
            ariaLabel="Interoception protocol selector"
            value={tab}
            onChange={nextTab => {
              setTab(nextTab);
              if (schandryPhase !== 'IDLE' || whPhase !== 'IDLE') onCancelActiveProtocol();
            }}
            accent="rose"
            isDarkMode={isDarkMode}
            options={[
              { value: 'SCHANDRY', label: copy.schandryTab },
              { value: 'WHITEHEAD', label: copy.whiteheadTab }
            ]}
          />
          <span className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
        </>
      }
      right={
        <>
          <span
            className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums whitespace-nowrap ${
              isBlinded
                ? isDarkMode
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                  : 'bg-rose-50 border-rose-300 text-rose-800'
                : isDarkMode
                  ? 'bg-slate-900/60 border-slate-800 text-slate-300'
                  : 'bg-slate-100 border-slate-300 text-slate-700'
            }`}
          >
            <CalmText>{isBlinded ? 'BPM Blinded' : hasLiveSignal ? `${Math.round(bpm)} BPM` : 'No Signal'}</CalmText>
          </span>

          <ActionToggleButton
            active={exhaleGatedFocus}
            disabled={isRunningActive}
            onClick={() => setExhaleGatedFocus(v => !v)}
            icon={<Wind size={11} />}
            label={copy.exhaleToggle}
            accent="emerald"
            isDarkMode={isDarkMode}
            title="PMC11016802: Strictly gate trial onset and Whitehead tones to exhalation when cortical HEP gain peaks"
          />

          <ActionToggleButton
            active={showAudioDrawer || (hasAnyAudioEnabled && !isMasterMuted)}
            onClick={() => setShowAudioDrawer(v => !v)}
            icon={hasAnyAudioEnabled && !isMasterMuted ? <Volume2 size={11} /> : <VolumeX size={11} />}
            label={isMasterMuted ? 'Muted' : hasAnyAudioEnabled ? `Audio (${activeAudioCount})` : 'Audio Off'}
            accent="rose"
            isDarkMode={isDarkMode}
          />
        </>
      }
    />

    {showAudioDrawer && (
      <div className={`p-3 rounded-lg border space-y-2.5 ${isDarkMode ? 'bg-slate-900/55 border-slate-800/90' : 'bg-slate-50 border-slate-200'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className={`font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
            Opt-In Interoception Audio Layers (Synced to AudioArbiter)
          </span>
          {isMasterMuted ? (
            <span className={`font-mono text-[10px] px-2 py-0.5 rounded border ${isDarkMode ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-amber-50 border-amber-300 text-amber-800'}`}>
              Global App Mute Active
            </span>
          ) : (
            hasAnyAudioEnabled && (
              <button type="button" onClick={onMuteAllLocalAudio} className={`text-[10px] font-mono underline ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                Turn All Off
              </button>
            )
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          {[
            { key: 'whiteheadTones' as const, title: 'Whitehead R-Peak Tones', desc: '587 Hz sine scheduled at R+200 / R+500 ms', preview: onPreviewTone },
            { key: 'protocolChimes' as const, title: 'Protocol Chimes', desc: 'Crystal open, singing bowl close, hit/miss', preview: onPreviewChime },
            { key: 'spokenGuide' as const, title: 'Spoken Eyes-Closed Guide', desc: 'Web Speech cues for blind trial transitions', preview: onPreviewVoice }
          ].map(layer => {
            const active = audioPrefs[layer.key] && !isMasterMuted;
            return (
              <div
                key={layer.key}
                className={`flex flex-col justify-between gap-2 p-2.5 rounded-lg border ${
                  active
                    ? isDarkMode
                      ? 'bg-rose-950/25 border-rose-500/40'
                      : 'bg-rose-50 border-rose-300'
                    : isDarkMode
                      ? 'bg-slate-950/50 border-slate-800'
                      : 'bg-white border-slate-200'
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={active}
                    disabled={isMasterMuted}
                    onChange={e => onUpdateAudioPrefs({ [layer.key]: e.target.checked })}
                    className="mt-0.5 accent-rose-500"
                  />
                  <span className="min-w-0">
                    <span className={`block font-medium text-[11px] ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>{layer.title}</span>
                    <span className={`block text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>{layer.desc}</span>
                  </span>
                </label>
                <button
                  type="button"
                  disabled={isMasterMuted}
                  onClick={layer.preview}
                  className={`self-start px-2 py-0.5 rounded border text-[10px] font-mono disabled:opacity-40 ${isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}
                >
                  Hear Preview
                </button>
              </div>
            );
          })}
        </div>

        <div className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdateSensoryConfig({ visualPulseEnabled: !sensoryCfg.visualPulseEnabled })}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                sensoryCfg.visualPulseEnabled
                  ? isDarkMode
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    : 'bg-amber-50 text-amber-800 border-amber-300'
                  : isDarkMode
                    ? 'bg-slate-900/60 text-slate-400 border-slate-800'
                    : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {sensoryCfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
              <span>Visual Halo {sensoryCfg.visualPulseEnabled ? 'On' : 'Off'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowVoiceStudio(v => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium ${isDarkMode ? 'bg-slate-900/60 text-slate-300 border-slate-800' : 'bg-white text-slate-700 border-slate-200'}`}
            >
              <span>Voice Style</span>
              <ChevronDown size={11} className={`transition-transform ${showVoiceStudio ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-[10px] font-mono tabular-nums ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              Master Vol {Math.round(sensoryCfg.masterVolume * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={sensoryCfg.masterVolume}
              onChange={e => onUpdateSensoryConfig({ masterVolume: parseFloat(e.target.value) })}
              className="w-24 accent-rose-500 cursor-pointer"
            />
          </div>
        </div>

        {showVoiceStudio && (
          <div className={`p-2.5 rounded-lg border ${isDarkMode ? 'bg-slate-950/60 border-slate-800/80' : 'bg-white border-slate-200'}`}>
            <VoiceCustomizerPanel isDarkMode={isDarkMode} compact />
          </div>
        )}
      </div>
    )}

    {tab === 'SCHANDRY' && lastSchandryFeedback && schandryPhase === 'IDLE' && (
      <div className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center gap-2 ${lastSchandryFeedback.accuracy >= 0.75 ? (isDarkMode ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200' : 'bg-emerald-50 border-emerald-300 text-emerald-900') : isDarkMode ? 'bg-rose-500/10 border-rose-500/35 text-rose-200' : 'bg-rose-50 border-rose-300 text-rose-900'}`}>
        <Sparkles size={13} className="shrink-0 opacity-80" />
        <span>
          Counted <strong>{lastSchandryFeedback.countedBeats}</strong> of <strong>{lastSchandryFeedback.actualBeats}</strong> beats ({Math.round(lastSchandryFeedback.accuracy * 100)}% IAcc).
          {lastSchandryFeedback.exhaleGated ? ' · Exhale-gated onset' : ''}
          {lastSchandryFeedback.sqiFlagged ? ' · SQI noisy (not saved)' : lastSchandryFeedback.isDemo ? ' · Demo (not saved)' : ''}
        </span>
      </div>
    )}

    {tab === 'WHITEHEAD' && lastWhFeedback && whPhase === 'IDLE' && (
      <div className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center gap-2 ${lastWhFeedback.correct ? (isDarkMode ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200' : 'bg-emerald-50 border-emerald-300 text-emerald-900') : isDarkMode ? 'bg-amber-500/10 border-amber-500/35 text-amber-200' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
        <Sparkles size={13} className="shrink-0 opacity-80" />
        <span>
          {lastWhFeedback.correct ? 'HIT — ' : 'MISS — '}
          {lastWhFeedback.condition === 'SYNC_200' ? 'R + 200 ms systole' : `R + ${lastWhFeedback.delayMs} ms diastole`}
          {lastWhFeedback.exhaleGated ? ' · Exhale-gated HEP' : ''}
        </span>
      </div>
    )}

    {(exhaleGatedFocus || exhaleStats.exhaleCount > 0 || respGate.hasBreathSource) && (
      <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono ${isDarkMode ? 'bg-slate-900/55 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span>
            {exhaleGatedFocus
              ? !respGate.hasBreathSource
                ? 'Exhale Gate Armed: start Breath Pacer or Polar ACC to fire trials'
                : respGate.isExhaleWindow
                  ? 'EXHALE GATE OPEN (PEAK HEP GAIN)'
                  : `Exhale Gate Holding (${respGate.respPhase} · awaiting expiration)`
              : 'Exhale vs. Inhale HEP Split'}
          </span>
          {liveRespRateLabel && <span className="opacity-75">· {liveRespRateLabel}</span>}
          {exhaleGatedFocus && !respGate.hasBreathSource && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={onStartLinkedPacer} className="px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold">
                Start Breath Pacer (6.0/m)
              </button>
              {onOpenBreathPacer && (
                <button type="button" onClick={onOpenBreathPacer} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-[10px]">
                  <ExternalLink size={10} /> Open Pacer
                </button>
              )}
            </div>
          )}
          {respGate.breathSourceKind === 'PACER' && onStopLinkedPacer && (
            <button type="button" onClick={onStopLinkedPacer} className="px-2 py-0.5 rounded border border-slate-700 text-[10px]">
              Stop Pacer
            </button>
          )}
        </div>
        <span className="tabular-nums shrink-0">
          Exhale: <strong>{tab === 'SCHANDRY' ? (exhaleStats.exhaleSchAcc !== null ? `${exhaleStats.exhaleSchAcc}%` : '--') : exhaleStats.exhaleWhAcc !== null ? `${exhaleStats.exhaleWhAcc}%` : '--'}</strong> | Inhale:{' '}
          <strong>{tab === 'SCHANDRY' ? (exhaleStats.inhaleSchAcc !== null ? `${exhaleStats.inhaleSchAcc}%` : '--') : exhaleStats.inhaleWhAcc !== null ? `${exhaleStats.inhaleWhAcc}%` : '--'}</strong>
        </span>
      </div>
    )}

    <EyesClosedPulseFrame intensity={isRunningActive ? 0.72 : 0.14} accentHex="#f43f5e" active={isRunningActive} isDarkMode={isDarkMode}>
      <div className={`p-4 sm:p-5 flex flex-col gap-4 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
        <div className={`w-full h-40 sm:h-44 rounded-lg border overflow-hidden ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={drawInteroCanvas}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Cardiac systolic R+200ms vs diastolic R+500ms interoception phase ring"
          />
        </div>

        {tab === 'SCHANDRY' ? (
          <div className="flex flex-col items-center text-center gap-3.5">
            <div className={`flex flex-wrap items-center justify-center gap-2 text-xs font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              <span className="text-[10px] uppercase tracking-wider">Window:</span>
              {([25, 35, 45] as const).map(sec => (
                <button
                  key={sec}
                  type="button"
                  disabled={schandryPhase === 'PREP' || schandryPhase === 'COUNTING'}
                  onClick={() => setWindowSec(sec)}
                  className={`px-2.5 py-1 rounded border text-xs tabular-nums disabled:opacity-40 ${
                    windowSec === sec
                      ? isDarkMode
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        : 'bg-rose-50 text-rose-800 border-rose-400'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-400'
                        : 'border-slate-300 text-slate-700'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            {schandryPhase === 'IDLE' && (
              <>
                <p className={`text-xs max-w-md leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Close your eyes without taking a manual pulse. After a 3 s eyes-closed lead-in, silently count every heartbeat felt across the blinded window (BPM &amp; timer stay masked).
                </p>
                <button
                  type="button"
                  disabled={!canStartSchandry}
                  onClick={onStartSchandry}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs disabled:opacity-40"
                >
                  <Play size={14} fill="currentColor" />
                  <span>{!hasLiveSignal ? 'Awaiting Live Heartbeats' : exhaleGateBlocked ? 'Start Breath Pacer for Exhale Gate' : `Begin ${windowSec}s Blind Count`}</span>
                </button>
              </>
            )}

            {(schandryPhase === 'PREP' || schandryPhase === 'COUNTING') && (
              <div className="flex flex-col items-center gap-2.5 py-1">
                <div className={`text-sm font-semibold ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  {schandryPhase === 'PREP' ? (waitingExhaleGate ? 'Holding for Exhale onset...' : 'Close your eyes and settle...') : 'Blind Counting Window Active'}
                </div>
                <button type="button" onClick={onCancelActiveProtocol} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs">
                  <Square size={11} fill="currentColor" /> <span>Cancel</span>
                </button>
              </div>
            )}

            {schandryPhase === 'INPUT' && (
              <form onSubmit={onSubmitSchandryCount} className="flex flex-col sm:flex-row items-center justify-center gap-2.5 w-full">
                <input
                  type="number"
                  min={0}
                  max={200}
                  autoFocus
                  value={countedInput}
                  onChange={e => setCountedInput(e.target.value)}
                  placeholder="Beats felt (e.g. 26)"
                  className={`px-3.5 py-2 rounded-lg border font-mono text-sm w-full sm:w-48 max-w-xs ${isDarkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
                />
                <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs">
                  <Check size={14} /> <span>Score Trial</span>
                </button>
                <button type="button" onClick={onCancelActiveProtocol} className="px-3 py-2 rounded-lg border border-slate-700 text-xs">
                  Discard
                </button>
              </form>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center text-center gap-3.5">
            {!whiteheadTimingValid && (
              <div className={`inline-flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono text-left max-w-lg ${isDarkMode ? 'bg-rose-500/10 border-rose-500/35 text-rose-300' : 'bg-rose-50 border-rose-300 text-rose-800'}`}>
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>Polar H10 raw PMD ECG (or Simulator) is required for Whitehead R+200 ms vs. R+500 ms discrimination. Standard BLE HRM (0x2A37) packets have 0-1000 ms notification jitter.</span>
              </div>
            )}
            <div className={`inline-flex items-start gap-2 px-3 py-1.5 rounded-lg border text-[10px] font-mono text-left max-w-lg ${isDarkMode ? 'bg-amber-500/10 border-amber-500/25 text-amber-300/90' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              <span>Use wired headphones or built-in speakers — Bluetooth audio adds 150-250 ms output latency and shifts R+200 ms tones into diastole.</span>
            </div>
            {hasHighHrWarning && (
              <div className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                Elevated HR ({Math.round(bpm)} BPM) — delayed tone auto-clamped to R+{delayPlan.delayedMs} ms mid-diastole.
              </div>
            )}
            {whPhase === 'IDLE' && (
              <button
                type="button"
                disabled={!canStartWhitehead}
                onClick={onStartWhitehead}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs disabled:opacity-40"
              >
                <Play size={14} fill="currentColor" />
                <span>{!whiteheadTimingValid ? 'Requires Polar H10 PMD ECG' : isMasterMuted ? 'Unmute App Audio' : !hasLiveSignal ? 'Awaiting Live Heartbeats' : 'Start Whitehead Trial (8 Tones)'}</span>
              </button>
            )}
            {whPhase === 'LISTENING' && (
              <div className="flex flex-col items-center gap-2">
                <div className="text-xl font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                  {whAwaitingSpeech ? 'Preparing tones...' : `Tone ${whTonesPlayed} / 8`}
                </div>
                <button type="button" onClick={onCancelActiveProtocol} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs">
                  <Square size={11} fill="currentColor" /> <span>Cancel</span>
                </button>
              </div>
            )}
            {whPhase === 'JUDGING' && (
              <div className="flex flex-col items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs font-mono text-slate-400">
                  <Keyboard size={13} /> <span>Press S (In-Sync) or D (Delayed)</span>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button type="button" onClick={() => onSubmitWhiteheadJudgment('SYNC_200')} className="px-5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs">
                    In-Sync · R+200ms (S)
                  </button>
                  <button type="button" onClick={() => onSubmitWhiteheadJudgment('DELAY_500')} className="px-5 py-2.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs">
                    Delayed · Diastole (D)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </EyesClosedPulseFrame>

    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
      <MetricReadout label={copy.schandryMetric} value={schandrySummary.meanAccPct !== null ? schandrySummary.meanAccPct : '--'} unit={schandrySummary.meanAccPct !== null ? '%' : undefined} provenance={schandryProvenance} sublabel={schandrySummary.count > 0 ? `${schandrySummary.count} runs · bias ${schandrySummary.meanBiasBeats ?? 0}` : '0 windows'} isDarkMode={isDarkMode} />
      <MetricReadout label={copy.whiteheadMetric} value={whAccuracyPct !== null ? whAccuracyPct : '--'} unit={whAccuracyPct !== null ? '%' : undefined} provenance={whiteheadProvenance} sublabel={`${whCorrectCount}/${activeWhTrials.length} correct`} isDarkMode={isDarkMode} />
      <MetricReadout label={copy.sdtMetric} value={sdtStats !== null ? sdtStats.dPrime.toFixed(2) : '--'} provenance="MODEL" sublabel={sdtStats !== null ? `c = ${sdtStats.criterionC.toFixed(2)} · p=${sdtStats.aboveChanceP.toFixed(2)}` : 'Need >=4 balanced trials'} isDarkMode={isDarkMode} />
      <MetricReadout label={copy.coherenceMetric} value={isLiveWarm ? Math.round(coherenceScore) : '--'} unit={isLiveWarm ? '%' : undefined} provenance={hardwareLiveProvenance} sublabel={!hasLiveSignal ? 'Awaiting sensor' : !isLiveWarm ? `Warming up (${warmupBeats}/${warmupRequired} bts)` : 'Autonomic Quietness'} isDarkMode={isDarkMode} />
    </div>

    {((tab === 'SCHANDRY' && activeSchandryTrials.length > 0) || (tab === 'WHITEHEAD' && activeWhTrials.length > 0)) && (
      <div className={`rounded-lg border overflow-hidden ${isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
        <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b text-[10px] font-mono ${isDarkMode ? 'border-slate-800/60 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
          <span>{tab === 'SCHANDRY' ? `Beat-Count Trials (${activeSchandryTrials.length})` : `Sync/Delay Trials (${activeWhTrials.length})`}</span>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={onExportCsv} className="inline-flex items-center gap-1 hover:underline">
              <Download size={11} /> Export CSV
            </button>
            <button type="button" onClick={onClearActiveTrials} className="inline-flex items-center gap-1 hover:underline">
              <RotateCcw size={11} /> {isDemoSession ? 'Clear Demo' : 'Clear'}
            </button>
          </div>
        </div>
        {trendPointsCount >= 2 && (
          <div className={`w-full h-24 border-b ${isDarkMode ? 'border-slate-800/60' : 'border-slate-200'}`}>
            <CanvasStage mode="continuous" maxFps={60} onDraw={drawTrendCanvas} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Interoceptive accuracy calibration trajectory" />
          </div>
        )}
        <div className={`max-h-44 overflow-y-auto divide-y ${isDarkMode ? 'divide-slate-800/40' : 'divide-slate-200/80'}`}>
          {tab === 'SCHANDRY'
            ? activeSchandryTrials.slice(0, 10).map((t, i) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 text-xs font-mono tabular-nums">
                  <span>#{activeSchandryTrials.length - i} · {t.durationSec}s{t.exhaleGated ? ' · EXH' : ''}{t.sqiFlagged ? ' · SQI' : ''}</span>
                  <span>{t.countedBeats} / {t.actualBeats} ({t.biasBeats > 0 ? `+${t.biasBeats}` : t.biasBeats})</span>
                  <span>{Math.round(t.accuracy * 100)}%</span>
                  <span>Coh {t.meanCoherence}%</span>
                </div>
              ))
            : activeWhTrials.slice(0, 12).map((t, i) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 text-xs font-mono tabular-nums">
                  <span>#{activeWhTrials.length - i}{t.exhaleGated ? ' · EXH' : ''}{t.sqiFlagged ? ' · SQI' : ''}</span>
                  <span>{t.condition === 'SYNC_200' ? 'R+200ms' : `R+${t.delayMs}ms`}</span>
                  <span>{t.correct ? 'HIT' : 'MISS'}</span>
                  <span>Coh {t.meanCoherence}%</span>
                </div>
              ))}
        </div>
      </div>
    )}

    <div className={`rounded-xl border p-3.5 space-y-3 ${isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>{copy.maiaHeading}</div>
          <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>{copy.maiaSubtitle}</div>
        </div>
        <div className="font-mono tabular-nums text-xs flex flex-wrap items-center gap-3 shrink-0">
          <span>{copy.maiaMfLabel}: {mfPowerText}</span>
          <span>{mfWorkloadState}</span>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
        {([['noticing', 'MAIA Noticing'], ['attention', 'Attention Reg.'], ['trusting', 'Body Trusting']] as const).map(([key, label]) => (
          <label key={key} className={`p-2.5 rounded-lg border flex flex-col justify-between gap-1.5 ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
            <div className="flex justify-between gap-1 text-[10px]">
              <span>{label}</span>
              <span>{maiaScores[key]}/5</span>
            </div>
            <input type="range" min={1} max={5} step={1} value={maiaScores[key]} onChange={e => onUpdateMaia(key, Number(e.target.value))} className="w-full accent-cyan-500 cursor-pointer" />
          </label>
        ))}
        <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="text-[10px]">{copy.maiaCompareLabel}</div>
          <div className="text-sm font-semibold">{maiaCalib.sensibilityPct}% vs {maiaCalib.empiricalIaccPct !== null ? `${maiaCalib.empiricalIaccPct}%` : '--'}</div>
          <div className="text-[10px]">{maiaCalib.alignment}</div>
        </div>
      </div>
      {maiaSessionOnlyNote && <div className="text-[10px] font-mono text-amber-800 dark:text-amber-300">Session preview only — connect real heart hardware to save your MAIA-lite baseline.</div>}
    </div>

    <DualLensPanel
      laymanTitle="Feeling Your Heartbeat from the Inside"
      laymanBody="This lab measures how clearly your brain hears your own pulse without touching your wrist or neck."
      laymanTakeaway="Gentle out-breaths relax your chest wall and make your heartbeat much easier to notice."
      classicalTitle="Empirical Cardiac Interoception (Schandry & Whitehead Paradigms)"
      classicalBody="Quantifies interoceptive accuracy using the two gold-standard psychophysiological protocols: silent heartbeat counting (Schandry 1981) and R-peak-locked 200 ms vs. 500 ms tone discrimination (Whitehead 1977)."
      classicalFormula="IAcc = 1 - |N_real - N_counted| / N_real · d' = Z(Hit) - Z(FA) · c = -0.5*(Z(Hit) + Z(FA))"
      frontierTitle="Heart-Brain Afferent Channel Calibration"
      frontierBody="Garfinkel et al. (2015) frame cardiac interoception across objective accuracy (IAcc / d'), subjective sensibility (MAIA), and metacognitive insight."
      frontierCitation="Schandry (1981) Psychophysiology · Whitehead (1977) · Garfinkel et al. (2015) · PMC11016802"
      isDarkMode={isDarkMode}
    />
  </div>
);
