import React, { useCallback, useRef, useState } from 'react';
import {
  GitBranch,
  Pause,
  Play,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wind,
  Zap
} from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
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
  drawHvmbSpiralDialCanvas,
  type HvmbCoachingTone,
  type HvmbIntuitiveStageMode,
  type HvmbIntuitiveSummary,
  type HvmbLiveCoaching
} from './hvmbIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface HvmbCameraPresetOption {
  id: 'OBLIQUE' | 'SEPTUM' | 'APEX' | 'BASE' | 'DISSECTION';
  label: string;
}

export interface HvmbPhaseOption {
  id: 'IVC' | 'EJECTION' | 'IVR' | 'FILLING' | 'DIASTASIS';
  label: string;
  desc: string;
}

export interface HvmbIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  hasActiveSignal: boolean;
  bpm: number;
  safeRrMs: number;
  animateBeat: boolean;
  scrubPhase: number;
  activePreset: HvmbCameraPresetOption['id'];
  cameraPresets: HvmbCameraPresetOption[];
  phases: HvmbPhaseOption[];
  activePhase: HvmbPhaseOption;
  showDtMri: boolean;
  showPurkinje: boolean;
  showBloodVortex: boolean;
  canLinkPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPacerRate?: number;
  masterMuted: boolean;
  audioPrefs: { valveAudio: boolean; spokenStages: boolean };
  audioNotice: string | null;
  summary: HvmbIntuitiveSummary;
  coaching: HvmbLiveCoaching;
  onTogglePlay: () => void;
  onResumeLive: () => void;
  onSelectPreset: (id: HvmbCameraPresetOption['id']) => void;
  onSelectStage: (id: HvmbPhaseOption['id']) => void;
  onScrubPhase: (phase: number) => void;
  onScrubPointer: (e: React.PointerEvent<HTMLDivElement>) => void;
  onToggleDtMri: () => void;
  onTogglePurkinje: () => void;
  onToggleBloodVortex: () => void;
  onBreathPacerAction: () => void;
  onUpdateAudioPrefs: (patch: Partial<{ valveAudio: boolean; spokenStages: boolean }>) => void;
  onSilenceAllAudio: () => void;
  onPreviewValvePair: () => void;
  onPreviewVoice: () => void;
  onDismissAudioNotice: () => void;
  onInitScene: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDrawCycleTimeline: (ctx: CanvasDrawContext) => void;
}

const badgeToneClass = (tone: HvmbCoachingTone, isDarkMode: boolean): string => {
  if (tone === 'teal') {
    return isDarkMode
      ? 'border-teal-500/40 bg-teal-950/35 text-teal-200'
      : 'border-teal-400/70 bg-teal-50 text-teal-800';
  }
  if (tone === 'amber') {
    return isDarkMode
      ? 'border-amber-500/40 bg-amber-950/35 text-amber-200'
      : 'border-amber-400/70 bg-amber-50 text-amber-900';
  }
  if (tone === 'sky') {
    return isDarkMode
      ? 'border-sky-500/40 bg-sky-950/35 text-sky-200'
      : 'border-sky-400/70 bg-sky-50 text-sky-800';
  }
  return isDarkMode
    ? 'border-slate-700 bg-slate-900/70 text-slate-300'
    : 'border-slate-300 bg-slate-100 text-slate-700';
};

export const HvmbIntuitiveBento: React.FC<HvmbIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  hasActiveSignal,
  bpm: bpmNow,
  safeRrMs,
  animateBeat,
  scrubPhase,
  activePreset,
  cameraPresets,
  phases,
  activePhase,
  showDtMri,
  showPurkinje,
  showBloodVortex,
  canLinkPacer,
  linkedPacerRunning,
  linkedPacerRate,
  masterMuted,
  audioPrefs,
  audioNotice,
  summary: liveSummary,
  coaching,
  onTogglePlay,
  onResumeLive,
  onSelectPreset,
  onSelectStage,
  onScrubPhase,
  onScrubPointer,
  onToggleDtMri,
  onTogglePurkinje,
  onToggleBloodVortex,
  onBreathPacerAction,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onPreviewValvePair,
  onPreviewVoice,
  onDismissAudioNotice,
  onInitScene,
  onDrawCycleTimeline
}) => {
  const bpm = useShownHeartRate(bpmNow) ?? 0;
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<HvmbIntuitiveStageMode>('3d');
  const [showSoundDrawer, setShowSoundDrawer] = useState(false);
  const timelineDraggingRef = useRef(false);
  const phaseRef = useRef(0);
  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawHvmbSpiralDialCanvas(ctx, width, height, {
      pct: cur.spiralFlowPct,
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

  const activeAudioCount =
    (audioPrefs.valveAudio && !masterMuted ? 1 : 0) +
    (audioPrefs.spokenStages && !masterMuted ? 1 : 0);

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              onClick={onTogglePlay}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                animateBeat
                  ? isDarkMode
                    ? 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
                  : isDarkMode
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
              }`}
            >
              {animateBeat ? <Pause size={12} /> : <Play size={12} fill="currentColor" />}
              <span>{animateBeat ? 'Pause & Inspect Beat' : 'Resume Live Beat'}</span>
            </button>

            <div role="group" aria-label="Twisting heart view" className={pillGroupClass}>
              {(
                [
                  { id: '3d', label: '3D Heart' },
                  { id: 'timeline', label: 'Beat Timeline' }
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

            {stageMode === '3d' && (
              <div role="group" aria-label="Camera angle" className={`${pillGroupClass} hidden sm:inline-flex`}>
                {cameraPresets.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={activePreset === preset.id}
                    onClick={() => onSelectPreset(preset.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      activePreset === preset.id ? activePillClass : idlePillClass
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </>
        }
        controls={
          <>
            <div role="group" aria-label="Heart layers" className={pillGroupClass}>
              <button
                type="button"
                aria-pressed={showDtMri}
                onClick={onToggleDtMri}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  showDtMri ? activePillClass : idlePillClass
                }`}
              >
                <GitBranch size={11} />
                <span>Muscle Fibers</span>
              </button>
              <button
                type="button"
                aria-pressed={showPurkinje}
                onClick={onTogglePurkinje}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  showPurkinje ? activePillClass : idlePillClass
                }`}
              >
                <Zap size={11} />
                <span>Spark Tree</span>
              </button>
              <button
                type="button"
                aria-pressed={showBloodVortex}
                onClick={onToggleBloodVortex}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  showBloodVortex ? activePillClass : idlePillClass
                }`}
              >
                <Wind size={11} />
                <span>Blood Swirl</span>
              </button>
            </div>

            {canLinkPacer && (
              <button
                type="button"
                onClick={onBreathPacerAction}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  linkedPacerRunning
                    ? isDarkMode
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-sky-50 border-sky-400 text-sky-800'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <Wind size={12} />
                <span>
                  {linkedPacerRunning
                    ? `6/min Guide On${linkedPacerRate ? ` (${linkedPacerRate.toFixed(1)}/m)` : ''}`
                    : '6/min Breath'}
                </span>
              </button>
            )}
          </>
        }
        utilities={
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
            <span>Heart Sounds</span>
          </button>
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
            isDarkMode ? 'border-slate-800 bg-slate-900/75 text-slate-200' : 'border-slate-200 bg-white text-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`font-semibold ${headingText}`}>Optional Heartbeat Valve Sound &amp; Stage Notes</span>
            <div className="flex items-center gap-1.5">
              {activeAudioCount > 0 && (
                <button
                  type="button"
                  onClick={onSilenceAllAudio}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                    isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-300 bg-slate-50 text-slate-700'
                  }`}
                >
                  <VolumeX size={11} />
                  <span>Silence All</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSoundDrawer(false)}
                className={`rounded-lg border px-2 py-1 text-[11px] ${
                  isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                Done
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className={`rounded-xl border p-2.5 flex items-start justify-between gap-2 ${innerSurface}`}>
              <label className="flex items-start gap-2 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={audioPrefs.valveAudio && !masterMuted}
                  onChange={e => onUpdateAudioPrefs({ valveAudio: e.target.checked })}
                  className="mt-0.5 accent-teal-500 shrink-0"
                />
                <span className="min-w-0">
                  <span className={`block font-medium ${headingText}`}>Soft Lub-Dub &amp; Calm Hum</span>
                  <span className={`block text-[11px] ${subtleText}`}>
                    Gentle harmonic bed with soft valve taps timed to each squeeze and release.
                  </span>
                </span>
              </label>
              <button
                type="button"
                onClick={onPreviewValvePair}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] shrink-0 ${
                  isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <Volume2 size={11} />
                <span>Hear</span>
              </button>
            </div>

            <div className={`rounded-xl border p-2.5 flex items-start justify-between gap-2 ${innerSurface}`}>
              <label className="flex items-start gap-2 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={audioPrefs.spokenStages && !masterMuted}
                  onChange={e => onUpdateAudioPrefs({ spokenStages: e.target.checked })}
                  className="mt-0.5 accent-teal-500 shrink-0"
                />
                <span className="min-w-0">
                  <span className={`block font-medium ${headingText}`}>Spoken Stage Notes</span>
                  <span className={`block text-[11px] ${subtleText}`}>
                    Explains each heartbeat stage out loud when you tap one to pause and inspect.
                  </span>
                </span>
              </label>
              <button
                type="button"
                onClick={onPreviewVoice}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] shrink-0 ${
                  isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <Volume2 size={11} />
                <span>Hear</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        <IntuitiveBentoCard
          title="SPIRAL FLOW"
          caption="Blends spiral muscle harmony, estimated tip twist, and upper-to-lower squeeze balance."
          isDarkMode={isDarkMode}
          rightHeader={
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${badgeToneClass(
                summary.tierTone,
                isDarkMode
              )}`}
            >
              {summary.tierLabel}
            </span>
          }
        >
          <div className="w-full h-[184px] sm:h-[200px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Spiral flow score dial"
            />
          </div>

          <div className="flex flex-col gap-2 text-[11px]">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Twist Strength</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.twistStrengthPct}%</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-sky-400' : 'bg-sky-600'}`}
                  style={{ width: `${summary.twistStrengthPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Squeeze-Refill Balance</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.balanceFitPct}%</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-teal-400' : 'bg-teal-600'}`}
                  style={{ width: `${summary.balanceFitPct}%` }}
                />
              </div>
            </div>
          </div>

          <SegmentedReserveBar
            pct={summary.spiralFlowPct}
            isDarkMode={isDarkMode}
            ariaLabel="Spiral flow reserve bar"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0 order-first md:order-none">
          <IntuitiveBentoCard
            title={stageMode === '3d' ? 'LIVE 3D SPIRAL HEART' : 'ONE-BEAT SQUEEZE & REFILL TIMELINE'}
            caption={
              stageMode === '3d'
                ? 'Drag to orbit the opposing spiral muscle layers, inner electrical spark tree, and swirling blood flow.'
                : 'Click or drag anywhere across the heartbeat strip to pause and inspect that exact moment.'
            }
            isDarkMode={isDarkMode}
            rightHeader={
              <span className={`text-[11px] font-medium tabular-nums whitespace-nowrap ${subtleText}`}>
                {hasActiveSignal && bpm > 30 ? `${activePhase.label} · ${Math.round(bpm)} beats/min` : activePhase.label}
              </span>
            }
          >
            {stageMode === '3d' ? (
              <ThreeStage
                onInit={onInitScene}
                cameraPosition={[0.52, 0.65, 5.1]}
                cameraTarget={[0.05, -0.05, 0]}
                backgroundHex={0x070a10}
                fogDensity={0.030}
                isMinimized={isHidden}
                isPowered={isPowered}
                isDarkMode={isDarkMode}
                heightClass="h-[224px] sm:h-[244px]"
              />
            ) : (
              <div className="flex flex-col gap-2 min-w-0">
                <div className={`flex flex-wrap items-center justify-end gap-3 text-[10px] ${subtleText}`}>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-amber-400 inline-block rounded-full" />
                    <span>Spark</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-cyan-400 inline-block rounded-full" />
                    <span>Squeeze</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-emerald-400 inline-block rounded-full" />
                    <span>Untwist</span>
                  </span>
                </div>
                <div
                  className={`w-full h-[180px] sm:h-[200px] rounded-xl border overflow-hidden cursor-ew-resize touch-none ${innerSurface}`}
                  onPointerDown={e => {
                    timelineDraggingRef.current = true;
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    onScrubPointer(e);
                  }}
                  onPointerMove={e => {
                    if (timelineDraggingRef.current) onScrubPointer(e);
                  }}
                  onPointerUp={e => {
                    timelineDraggingRef.current = false;
                    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                  onPointerCancel={() => {
                    timelineDraggingRef.current = false;
                  }}
                >
                  <CanvasStage
                    mode="continuous"
                    maxFps={60}
                    onDraw={onDrawCycleTimeline}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="One heartbeat squeeze and refill timeline"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 min-w-0">
              <div role="group" aria-label="Heartbeat stages" className={pillGroupClass}>
                {phases.map(stage => {
                  const selected = !animateBeat && activePhase.id === stage.id;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSelectStage(stage.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                        selected ? activePillClass : idlePillClass
                      }`}
                    >
                      {stage.label}
                    </button>
                  );
                })}
              </div>

              {!animateBeat && (
                <button
                  type="button"
                  onClick={onResumeLive}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                    isDarkMode
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      : 'border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  Back to Live
                </button>
              )}
            </div>

            {!animateBeat && (
              <div className={`pt-2 border-t flex flex-col gap-1.5 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className={subtleText}>{activePhase.desc}</span>
                  <span className={`font-mono tabular-nums shrink-0 ${headingText}`}>
                    {Math.round(scrubPhase * 100)}% · {Math.round(scrubPhase * safeRrMs)} ms
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.99}
                  step={0.01}
                  value={scrubPhase}
                  onChange={e => onScrubPhase(parseFloat(e.target.value))}
                  aria-label="Slide through one heartbeat"
                  className="w-full h-1.5 cursor-pointer accent-teal-500"
                />
              </div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="ESTIMATED TIP TWIST" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.twistDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.twistSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="SMOOTH FLOW STREAK" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.streakDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.streakSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
