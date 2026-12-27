import React, { useCallback, useRef } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Mic,
  Minimize2,
  Play,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  Timer,
  Volume2,
  VolumeX,
  Waves,
  AudioWaveform
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useShownHeartRate } from '../../../hooks/useSettled';
import {
  buildPacerIntuitiveCoachingLine,
  computePacerCalmSyncSummary,
  createPacerIntuitiveWaveState,
  drawIntuitivePacerHeartWave,
  type PacerStudioModeLike
} from './pacerIntuitiveCanvas';
import type { BellType, BreathAudioConfig, NoiseColor } from '../../../types';
import { NOISE_PROFILES } from '../../../services/breathAudioEngine';
import { useChartColors } from '../../../hooks/useChartColors';

interface PacerIntuitivePreset {
  id: string;
  label: string;
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

interface PacerIntuitiveBentoProps {
  studioMode: PacerStudioModeLike;
  onSelectStudioMode: (m: PacerStudioModeLike) => void;
  breathConfig: { inhale: number; holdIn: number; exhale: number; holdOut: number };
  onUpdateBreathConfig: (patch: Partial<{ inhale: number; holdIn: number; exhale: number; holdOut: number }>) => void;
  presets: PacerIntuitivePreset[];
  activePresetId: string | null;
  targetBpm: number;
  resonantFreq: number;
  inSweetSpot: boolean;
  biofeedbackOn: boolean;
  biofeedbackNote: string;
  onToggleBiofeedback: () => void;
  onSyncToResonantFreq: () => void;
  hasLiveBio: boolean;
  signalNoisy: boolean;
  coherenceScore: number;
  bpm: number;
  rrIntervals: number[];
  liveOscAmpBpm: number;
  isOscWarmupReady: boolean;
  isAnyRunning: boolean;
  completedBreaths: number;
  sessionSec: number;
  sessionRemainingSec: number | null;
  sessionCompletedNotice: string | null;
  timerOptions: { label: string; minutes: number }[];
  targetMinutes: number;
  onSelectTargetMinutes: (m: number) => void;
  audioConfig: BreathAudioConfig;
  setAudioConfig: React.Dispatch<React.SetStateAction<BreathAudioConfig>>;
  effectiveAudioActive: boolean;
  isMasterMuted: boolean;
  isToneOn: boolean;
  isChimeOn: boolean;
  showAudioSettings: boolean;
  sensoryMasterVol: number;
  audioNotice: string | null;
  onToggleAudio: () => void;
  onToggleTone: () => void;
  onToggleChime: () => void;
  onToggleAudioSettings: () => void;
  onSelectNoiseColor: (c: NoiseColor) => void;
  onStartStopPrimary: () => void;
  /** Set while a breath hold is running: tapping the orb ends it */
  onOrbTap?: () => void;
  onDockPacer: () => void;
  onDismissAudioNotice: () => void;
  onDrawBreathOrb: (ctx: CanvasDrawContext) => void;
  /** Full interactive controls rendered inside the right card for Custom / Smooth Taper / Breath Hold modes */
  nonStandardControls: React.ReactNode;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

const fmtTimer = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};

export const PacerIntuitiveBento: React.FC<PacerIntuitiveBentoProps> = ({
  studioMode,
  onSelectStudioMode,
  breathConfig,
  onUpdateBreathConfig,
  presets,
  activePresetId,
  targetBpm,
  resonantFreq,
  inSweetSpot,
  biofeedbackOn,
  biofeedbackNote,
  onToggleBiofeedback,
  onSyncToResonantFreq,
  hasLiveBio,
  signalNoisy,
  coherenceScore: coherenceScoreNow,
  bpm: bpmNow,
  rrIntervals,
  liveOscAmpBpm: liveOscAmpBpmNow,
  isOscWarmupReady,
  isAnyRunning,
  completedBreaths,
  sessionSec,
  sessionRemainingSec,
  sessionCompletedNotice,
  timerOptions,
  targetMinutes,
  onSelectTargetMinutes,
  audioConfig,
  setAudioConfig,
  effectiveAudioActive,
  isMasterMuted,
  isToneOn,
  isChimeOn,
  showAudioSettings,
  sensoryMasterVol,
  audioNotice,
  onToggleAudio,
  onToggleTone,
  onToggleChime,
  onToggleAudioSettings,
  onSelectNoiseColor,
  onStartStopPrimary,
  onOrbTap,
  onDockPacer,
  onDismissAudioNotice,
  onDrawBreathOrb,
  nonStandardControls,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  // The printed numbers turn over together
  const { liveOscAmpBpm, coherenceScore } = useCalmReadout({
    liveOscAmpBpm: liveOscAmpBpmNow,
    coherenceScore: coherenceScoreNow
  });
  const bpm = useShownHeartRate(bpmNow) ?? 0;
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const chart = useChartColors();
  const waveAnimRef = useRef(createPacerIntuitiveWaveState());

  const summary = useCalmReadout(computePacerCalmSyncSummary({
    hasLiveBio,
    signalNoisy,
    coherenceScore,
    liveOscAmpBpm,
    isOscWarmupReady,
    targetBpm,
    inSweetSpot,
    isAnyRunning
  }));

  const coaching = buildPacerIntuitiveCoachingLine({
    studioMode,
    isAnyRunning,
    signalNoisy,
    hasLiveBio,
    calmSyncPct: summary.calmSyncPct,
    targetBpm,
    inSweetSpot,
    completedBreaths
  });

  const drawRef = useRef({
    rrIntervals,
    targetBpm,
    isAnyRunning,
    signalNoisy,
    isDarkMode
  });
  drawRef.current = {
    rrIntervals,
    targetBpm,
    isAnyRunning,
    signalNoisy,
    isDarkMode
  };

  const handleDrawHeartWave = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawIntuitivePacerHeartWave({
      ctx,
      width,
      height,
      dt,
      anim: waveAnimRef.current,
      rrIntervals: d.rrIntervals,
      targetBpm: d.targetBpm,
      isAnyRunning: d.isAnyRunning,
      signalNoisy: d.signalNoisy,
      isDarkMode: d.isDarkMode
    });
  }, []);

  const pillCls =
    summary.statusLabel === 'Synced' || summary.statusLabel === 'In Sweet Spot'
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
      <IntuitiveAudioNotice notice={audioNotice} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {studioMode !== 'CADUCEUS' && (
              <button
                type="button"
                onClick={onStartStopPrimary}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isAnyRunning
                    ? 'bg-amber-600 hover:bg-amber-500 text-white'
                    : isDarkMode
                      ? 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                      : 'bg-teal-600 hover:bg-teal-700 text-white'
                }`}
              >
                {isAnyRunning ? <Square size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
                {studioMode === 'RETENTION'
                  ? isAnyRunning ? 'Stop Session' : 'Start Session'
                  : isAnyRunning ? 'Stop Breathing' : 'Start Breathing'}
              </button>
            )}
            <button type="button" onClick={onToggleAudio} className={effectiveAudioActive ? primaryBtnCls : btnCls}>
              {effectiveAudioActive ? <Volume2 size={11} /> : <VolumeX size={11} />}
              {isMasterMuted ? 'Muted' : effectiveAudioActive ? 'Sound On' : 'Sound Off'}
            </button>
            <button
              type="button"
              onClick={onDockPacer}
              className={btnCls}
              title="Minimize guide into the floating bottom pill while exploring other labs"
            >
              <Minimize2 size={11} /> Dock Pill
            </button>
          </>
        }
        controls={
          <>
            <div className={`inline-flex flex-wrap items-center gap-1 ${subtleText}`}>
              <Waves size={12} className="shrink-0" />
              {NOISE_PROFILES.map(n => {
                const active = (audioConfig.noiseType || 'brown') === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectNoiseColor(n.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-semibold whitespace-nowrap ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 border-teal-500/50 text-teal-200'
                          : 'bg-teal-50 border-teal-500 text-teal-900'
                        : `${innerSurface} ${subtleText}`
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: n.colorHex }} />
                    {n.shortLabel}
                  </button>
                );
              })}
            </div>
            <button type="button" onClick={onToggleTone} className={isToneOn ? primaryBtnCls : btnCls}>
              <AudioWaveform size={11} /> {isToneOn ? 'Tone On' : 'Tone Off'}
            </button>
            <button type="button" onClick={onToggleChime} className={isChimeOn ? primaryBtnCls : btnCls}>
              {isChimeOn ? <Bell size={11} /> : <BellOff size={11} />} Chimes
            </button>
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleAudioSettings} className={showAudioSettings ? primaryBtnCls : btnCls}>
              <Sliders size={11} /> Sound Mixer
            </button>
            <div className={studioMode === 'RETENTION' ? 'hidden' : 'inline-flex flex-wrap items-center gap-1'}>
              <Timer size={12} className={subtleText} />
              {timerOptions.map(opt => (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => onSelectTargetMinutes(opt.minutes)}
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                    targetMinutes === opt.minutes
                      ? isDarkMode
                        ? 'border-teal-500/50 bg-teal-950/40 text-teal-300'
                        : 'border-teal-500 bg-teal-50 text-teal-800'
                      : `${innerSurface} ${subtleText}`
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        }
      />

      {/* Collapsible Sound Mixer Drawer */}
      {showAudioSettings && (
        <IntuitiveBentoCard
          title="Breath Sound Mixer"
          caption={`Master volume ${Math.round(sensoryMasterVol * 100)}%`}
          rightHeader={
            <button type="button" onClick={onToggleAudioSettings} className={btnCls}>
              Done
            </button>
          }
          isDarkMode={isDarkMode}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="min-w-0">
              <div className="flex justify-between text-[11px] mb-1">
                <span className={subtleText}>Ocean Wave</span>
                <span className={`font-mono tabular-nums ${headingText}`}>{Math.round(audioConfig.waveVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioConfig.waveVolume}
                onChange={e => setAudioConfig(p => ({ ...p, waveVolume: parseFloat(e.target.value) }))}
                className="w-full h-1.5 accent-teal-500"
              />
            </div>
            <div className="min-w-0">
              <div className="flex justify-between text-[11px] mb-1">
                <span className={subtleText}>Glide Tone</span>
                <span className={`font-mono tabular-nums ${headingText}`}>{Math.round((audioConfig.toneVolume ?? 0) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioConfig.toneVolume ?? 0}
                onChange={e => setAudioConfig(p => ({ ...p, toneVolume: parseFloat(e.target.value) }))}
                className="w-full h-1.5 accent-sky-500"
              />
            </div>
            <div className="min-w-0">
              <div className="flex justify-between text-[11px] mb-1">
                <span className={subtleText}>Phase Chime</span>
                <span className={`font-mono tabular-nums ${headingText}`}>{Math.round(audioConfig.chimeVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioConfig.chimeVolume}
                onChange={e => setAudioConfig(p => ({ ...p, chimeVolume: parseFloat(e.target.value) }))}
                className="w-full h-1.5 accent-amber-500"
              />
            </div>
            <div className="min-w-0">
              <div className={`text-[11px] mb-1 ${subtleText}`}>Chime Voice</div>
              <div className="grid grid-cols-3 gap-1">
                {(['bowl', 'bell', 'chime'] as BellType[]).map(bt => (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => setAudioConfig(p => ({ ...p, bellType: bt }))}
                    className={`py-1 rounded border text-[10px] font-semibold capitalize ${
                      audioConfig.bellType === bt
                        ? isDarkMode
                          ? 'border-teal-500/50 bg-teal-950/40 text-teal-300'
                          : 'border-teal-500 bg-teal-50 text-teal-800'
                        : `${innerSurface} ${subtleText}`
                    }`}
                  >
                    {bt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className={`flex flex-wrap items-center gap-2 pt-2 border-t ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
            <button
              type="button"
              onClick={() => setAudioConfig(p => ({ ...p, voiceCues: !p.voiceCues }))}
              className={audioConfig.voiceCues ? primaryBtnCls : btnCls}
            >
              <Mic size={11} /> Whisper Voice {audioConfig.voiceCues ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => setAudioConfig(p => ({ ...p, hapticCues: !p.hapticCues }))}
              className={audioConfig.hapticCues ? primaryBtnCls : btnCls}
            >
              <Smartphone size={11} /> Haptic Pulse {audioConfig.hapticCues ? 'On' : 'Off'}
            </button>
          </div>
        </IntuitiveBentoCard>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Living Breath Guide */}
        <IntuitiveBentoCard
          mobilePrimaryPicture
          title="Living Breath Guide"
          caption="Expand softly as you breathe in, soften slowly as you breathe out."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.statusLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className={studioMode === 'RETENTION' ? 'self-start w-full' : 'justify-between'}
        >
          <div className={`relative w-full h-[204px] sm:h-[220px] rounded-xl border overflow-hidden ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <CanvasStage
              onDraw={onDrawBreathOrb}
              isMinimized={isHidden}
              isPowered={isPowered}
              maxFps={60}
              ariaLabel="Glowing breathing orb that expands as you inhale and softens as you exhale"
              themed
            />
            {isAnyRunning && (
              <div className="absolute top-2.5 left-3 right-3 flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono tabular-nums pointer-events-none">
                <span className={subtleText}>
                  {sessionRemainingSec !== null ? `-${fmtTimer(sessionRemainingSec)}` : fmtTimer(sessionSec)}
                  {studioMode === 'STANDARD' && completedBreaths > 0 ? ` · ${completedBreaths} br` : ''}
                </span>
                {hasLiveBio && bpm > 0 && (
                  <span className={signalNoisy ? (isDarkMode ? 'text-amber-300' : 'text-amber-700') : subtleText}>
                    {signalNoisy ? `${Math.round(bpm)} bpm · Noisy` : `${Math.round(bpm)} bpm`}
                  </span>
                )}
              </div>
            )}
            {onOrbTap && (
              <button type="button" onClick={onOrbTap} aria-label="Breathe now" className="absolute inset-0 w-full h-full" />
            )}
            {sessionCompletedNotice && !isAnyRunning && (
              <div
                className={`absolute top-2.5 left-1/2 -translate-x-1/2 max-w-[92%] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] ${
                  isDarkMode
                    ? 'bg-teal-950/75 border-teal-500/40 text-teal-200'
                    : 'bg-teal-50 border-teal-300 text-teal-800'
                }`}
              >
                <CheckCircle2 size={11} className="shrink-0" />
                <span className="truncate">{sessionCompletedNotice}</span>
              </div>
            )}
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Heart-Breath Calm Sync
              </span>
              <span className={`text-xs font-semibold ${summary.calmSyncPct !== null ? 'font-mono tabular-nums' : ''} ${headingText}`}>
                {summary.calmSyncPct !== null ? `${summary.calmSyncPct}%` : summary.statusLabel}
              </span>
            </div>

            <SegmentedReserveBar pct={summary.calmSyncPct} isDarkMode={isDarkMode} ariaLabel="Heart-breath calm sync gauge" />
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Style & Timing Card + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title="Breathing Style & Timing"
            caption="Choose a calm guided pace, build a custom sequence, taper gently, or practice breath holds."
            rightHeader={
              <div
                className={`inline-flex flex-wrap p-0.5 rounded-lg border max-w-full ${innerSurface}`}
                role="tablist"
                aria-label="Breathing style"
              >
                {(
                  [
                    { id: 'STANDARD' as const, label: 'Guided' },
                    { id: 'COMPOSER' as const, label: 'Custom' },
                    { id: 'CADUCEUS' as const, label: 'Smooth Taper' },
                    { id: 'RETENTION' as const, label: 'Breath Hold' }
                  ] as const
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={studioMode === tab.id}
                    onClick={() => onSelectStudioMode(tab.id)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      studioMode === tab.id
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-teal-800 shadow-xs'
                        : subtleText
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
            isDarkMode={isDarkMode}
          >
            {studioMode === 'STANDARD' ? (
              <div className="space-y-3 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {presets.map(p => {
                    const active = activePresetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          onUpdateBreathConfig({
                            inhale: p.inhale,
                            holdIn: p.holdIn,
                            exhale: p.exhale,
                            holdOut: p.holdOut
                          })
                        }
                        className={active ? primaryBtnCls : btnCls}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                  <button type="button" onClick={onSyncToResonantFreq} className={btnCls}>
                    Match Best Pace ({resonantFreq.toFixed(1)}/m)
                  </button>
                  <button type="button" onClick={onToggleBiofeedback} className={biofeedbackOn ? primaryBtnCls : btnCls}>
                    <Sparkles size={11} />
                    {biofeedbackOn ? `Auto-Tune: ${biofeedbackNote}` : 'Auto-Tune Pace'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      { key: 'inhale', label: 'Breathe In', min: 1, max: 12, color: chart.breath, textColor: chart.breathText },
                      { key: 'holdIn', label: 'Full Pause', min: 0, max: 12, color: chart.neutral, textColor: chart.muted },
                      { key: 'exhale', label: 'Breathe Out', min: 1, max: 14, color: chart.breath, textColor: chart.breathText },
                      { key: 'holdOut', label: 'Empty Pause', min: 0, max: 12, color: chart.neutral, textColor: chart.muted }
                    ] as const
                  ).map(item => (
                    <div key={item.key} className={`p-2.5 rounded-xl border min-w-0 ${innerSurface}`}>
                      <div className="flex justify-between text-[11px] mb-1.5">
                        <span className={subtleText}>{item.label}</span>
                        <span className="font-mono tabular-nums font-semibold" style={{ color: item.textColor }}>
                          {breathConfig[item.key].toFixed(2).replace(/\.00$/, '.0')}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        step={0.5}
                        value={breathConfig[item.key]}
                        onChange={e => onUpdateBreathConfig({ [item.key]: parseFloat(e.target.value) })}
                        aria-label={`${item.label} seconds`}
                        className="w-full h-1.5 rounded-lg cursor-pointer"
                        style={{ accentColor: item.color }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="min-w-0">{nonStandardControls}</div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Live Heart & Breath Wave */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <span className={`text-[11px] font-semibold tracking-wider uppercase whitespace-nowrap ${subtleText}`}>
                  Heart & Breath Wave
                </span>
                <span className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${subtleText}`}>
                  {hasLiveBio && !signalNoisy && isOscWarmupReady ? `${liveOscAmpBpm.toFixed(1)} bpm` : 'Live'}
                </span>
              </div>
              <div className="w-full h-[96px]">
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={handleDrawHeartWave}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Live heart rate wave with breathing guide overlay"
                  themed
                />
              </div>
              <span className={`text-[11px] ${subtleText}`}>{summary.swingLabel}</span>
            </IntuitiveBentoCard>

            {/* Tile 2: Calm Sync & Session */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Calm Sync & Session
                </span>
                <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                  {completedBreaths > 0 ? `${completedBreaths} breaths` : 'Ready'}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {summary.calmSyncPct !== null ? `${summary.calmSyncPct}%` : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>calm sync</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>{summary.paceSummaryLabel}</span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
