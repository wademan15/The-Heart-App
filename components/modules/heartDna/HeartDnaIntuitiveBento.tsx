import React, { useCallback, useRef, useState } from 'react';
import { Camera, Mic, Pause, Play, Square, Volume2, VolumeX, Waves, Wind } from 'lucide-react';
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
import {
  drawHeartDnaDialCanvas,
  type HeartDnaCoachingTone,
  type HeartDnaIntuitiveStageMode,
  type HeartDnaIntuitiveSummary,
  type HeartDnaLiveCoaching
} from './heartDnaIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface HeartDnaIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  pacerActive: boolean;
  canControlPacer: boolean;
  showFieldShell: boolean;
  motionOn: boolean;
  logScale: boolean;
  hasVoiceFold: boolean;
  showVoiceOverlay: boolean;
  audioActive: boolean;
  audioNotice: string | null;
  canSnapshot: boolean;
  snapshotsCount: number;
  summary: HeartDnaIntuitiveSummary;
  coaching: HeartDnaLiveCoaching;
  onTogglePacer: () => void;
  onSelectSpectralView: (view: 'SPECTRUM' | 'CEPSTRUM' | 'BANDS') => void;
  onToggleFieldShell: () => void;
  onToggleMotion: () => void;
  onToggleLogScale: () => void;
  onToggleVoiceOverlay: () => void;
  onToggleAudio: () => void;
  onTakeSnapshot: () => void;
  onDismissAudioNotice: () => void;
  onInitHelix: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDrawSpectral: (ctx: CanvasDrawContext) => void;
  onDrawTrend: (ctx: CanvasDrawContext) => void;
}

const badgeToneClass = (tone: HeartDnaCoachingTone, isDarkMode: boolean): string => {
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

export const HeartDnaIntuitiveBento: React.FC<HeartDnaIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  pacerActive,
  canControlPacer,
  showFieldShell,
  motionOn,
  logScale,
  hasVoiceFold,
  showVoiceOverlay,
  audioActive,
  audioNotice,
  canSnapshot,
  snapshotsCount,
  summary: liveSummary,
  coaching,
  onTogglePacer,
  onSelectSpectralView,
  onToggleFieldShell,
  onToggleMotion,
  onToggleLogScale,
  onToggleVoiceOverlay,
  onToggleAudio,
  onTakeSnapshot,
  onDismissAudioNotice,
  onInitHelix,
  onDrawSpectral,
  onDrawTrend
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<HeartDnaIntuitiveStageMode>('3d');
  const phaseRef = useRef(0);
  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawHeartDnaDialCanvas(ctx, width, height, {
      pct: cur.braidHarmonyPct,
      tierTone: cur.tierTone,
      active: cur.ready,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const handleSelectStage = (mode: HeartDnaIntuitiveStageMode) => {
    setStageMode(mode);
    if (mode === 'echoes') onSelectSpectralView('SPECTRUM');
    else if (mode === 'repeats') onSelectSpectralView('CEPSTRUM');
  };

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
            {canControlPacer ? (
              <button data-breath-twin="true"
                type="button"
                onClick={onTogglePacer}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  pacerActive
                    ? isDarkMode
                      ? 'bg-rose-500/20 border border-rose-400/50 text-rose-200 hover:bg-rose-500/30'
                      : 'bg-rose-50 border border-rose-400 text-rose-800 hover:bg-rose-100'
                    : isDarkMode
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {pacerActive ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                <span>{pacerActive ? 'Stop 6/min Guide' : 'Start 6/min Breath Guide'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onToggleMotion}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
                }`}
              >
                {motionOn ? <Pause size={12} /> : <Play size={12} fill="currentColor" />}
                <span>{motionOn ? 'Pause Braid Spin' : 'Resume Braid Spin'}</span>
              </button>
            )}

            <div role="group" aria-label="Harmonic braid view" className={pillGroupClass}>
              {(
                [
                  { id: '3d', label: '3D Braid' },
                  { id: 'echoes', label: 'Echo Peaks' },
                  { id: 'repeats', label: 'Repeat Pulse' },
                  { id: 'trend', label: '5-Min Trend' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={stageMode === opt.id}
                  onClick={() => handleSelectStage(opt.id)}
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
            {stageMode === '3d' && (
              <div role="group" aria-label="Braid display options" className={pillGroupClass}>
                <button
                  type="button"
                  aria-pressed={showFieldShell}
                  onClick={onToggleFieldShell}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    showFieldShell ? activePillClass : idlePillClass
                  }`}
                >
                  <Waves size={11} />
                  <span>Glow Shell</span>
                </button>
                <button
                  type="button"
                  aria-pressed={motionOn}
                  onClick={onToggleMotion}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    motionOn ? activePillClass : idlePillClass
                  }`}
                >
                  {motionOn ? <Pause size={11} /> : <Play size={11} />}
                  <span>{motionOn ? 'Slow Spin' : 'Still'}</span>
                </button>
              </div>
            )}

            {stageMode === 'echoes' && (
              <div role="group" aria-label="Peak scale options" className={pillGroupClass}>
                <button
                  type="button"
                  aria-pressed={logScale}
                  onClick={() => {
                    if (!logScale) onToggleLogScale();
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    logScale ? activePillClass : idlePillClass
                  }`}
                >
                  Small Peaks
                </button>
                <button
                  type="button"
                  aria-pressed={!logScale}
                  onClick={() => {
                    if (logScale) onToggleLogScale();
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    !logScale ? activePillClass : idlePillClass
                  }`}
                >
                  Tall Peaks
                </button>
                {hasVoiceFold && (
                  <button
                    type="button"
                    aria-pressed={showVoiceOverlay}
                    onClick={onToggleVoiceOverlay}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      showVoiceOverlay ? activePillClass : idlePillClass
                    }`}
                  >
                    <Mic size={11} />
                    <span>Voice Match</span>
                  </button>
                )}
              </div>
            )}
          </>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={onToggleAudio}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                audioActive
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>{audioActive ? 'Braid Tone On' : 'Braid Tone'}</span>
            </button>

            <button
              type="button"
              onClick={onTakeSnapshot}
              disabled={!canSnapshot}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap disabled:opacity-45 ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <Camera size={12} />
              <span>{snapshotsCount > 0 ? `Saved (${snapshotsCount})` : 'Save Moment'}</span>
            </button>
          </>
        }
      />

      <IntuitiveAudioNotice
        notice={audioNotice}
        onDismiss={onDismissAudioNotice}
        isDarkMode={isDarkMode}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        <IntuitiveBentoCard
          title="BRAID HARMONY"
          caption="Blends rhythm smoothness, 6-per-minute sweet-spot pacing, and repeating overtone echoes."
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
              ariaLabel="Braid harmony score dial"
            />
          </div>

          <div className="flex flex-col gap-2 text-[11px]">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Even Overtone Echoes</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.evenEchoesPct}%</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-sky-400' : 'bg-sky-600'}`}
                  style={{ width: `${summary.evenEchoesPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Golden Ratio Echoes</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.goldenEchoesPct}%</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-amber-400' : 'bg-amber-600'}`}
                  style={{ width: `${summary.goldenEchoesPct}%` }}
                />
              </div>
            </div>
          </div>

          <SegmentedReserveBar
            pct={summary.braidHarmonyPct}
            isDarkMode={isDarkMode}
            ariaLabel="Braid harmony reserve bar"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={
              stageMode === '3d'
                ? '3D RHYTHM OVERTONE BRAID'
                : stageMode === 'echoes'
                  ? 'REPEATING HEARTBEAT ECHO PEAKS'
                  : stageMode === 'repeats'
                    ? 'REPEAT INTERVAL PULSE'
                    : 'FIVE-MINUTE HARMONY TREND'
            }
            caption={
              stageMode === '3d'
                ? 'Each rung maps one rhythm speed from slow (bottom) to fast (top). Brighter rungs mean stronger repeating echoes.'
                : stageMode === 'echoes'
                  ? 'Compares clean even echoes (blue) and exploratory golden echoes (gold) inside the calm rhythm range.'
                  : stageMode === 'repeats'
                    ? 'Highlights the strongest repeating cycle length across your recent heartbeats.'
                    : 'Tracks even echoes, golden echoes, and a random check baseline over the last 5 minutes.'
            }
            isDarkMode={isDarkMode}
            rightHeader={
              <span className={`text-[11px] font-medium whitespace-nowrap ${subtleText}`}>
                {stageMode === '3d' ? '22 Rhythm Rungs · Slow to Fast' : stageMode === 'trend' ? '5-min window' : 'Live update'}
              </span>
            }
          >
            {stageMode === '3d' ? (
              <div className="flex flex-col gap-2 min-w-0">
                <ThreeStage
                  onInit={onInitHelix}
                  cameraPosition={[0, 0.2, 5.2]}
                  cameraTarget={[0, 0, 0]}
                  backgroundHex={0x070a10}
                  fogDensity={0.035}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  isDarkMode={isDarkMode}
                  heightClass="h-[214px] sm:h-[232px]"
                />
                <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${subtleText}`}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span>Main Pace</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full bg-sky-500 shrink-0" />
                    <span>Even Echoes</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    <span>Golden Echoes</span>
                  </span>
                </div>
              </div>
            ) : stageMode === 'trend' ? (
              <div className={`w-full h-[224px] sm:h-[244px] rounded-xl border overflow-hidden ${innerSurface}`}>
                <CanvasStage
                  onDraw={onDrawTrend}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Five minute overtone harmony trend"
                />
              </div>
            ) : (
              <div className={`w-full h-[224px] sm:h-[244px] rounded-xl border overflow-hidden ${innerSurface}`}>
                <CanvasStage
                  onDraw={onDrawSpectral}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Heartbeat repeating echo peaks"
                />
              </div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="MAIN RHYTHM PACE" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.paceDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.paceSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="ABOVE-CHANCE CHECK & STREAK" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight ${headingText}`}>
                {summary.chanceDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.chanceSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
