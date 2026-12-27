import React, { useCallback, useRef, useState } from 'react';
import { Music, Pause, Play, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import type { TuningSystem } from '../../../types';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveDerivedRrNoticeCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  HARMONICS_INTUITIVE_SCALES,
  drawHarmonicsSweetnessDialCanvas,
  friendlyScaleLabel,
  type HarmonicsIntuitiveStageMode,
  type HarmonicsIntuitiveSummary,
  type HarmonicsLiveCoaching
} from './harmonicsIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface HarmonicsIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isAudioActive: boolean;
  volume: number;
  onChangeVolume: (v: number) => void;
  pluckOn: boolean;
  onTogglePluck: () => void;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  onToggleAudio: () => void;
  linkedPacerActive: boolean;
  canControlPacer: boolean;
  onToggleLinkedPacer: () => void;
  tuning: TuningSystem;
  onSetTuningSystem: (s: TuningSystem) => void;
  isAveragedHrOnly: boolean;
  summary: HarmonicsIntuitiveSummary;
  coaching: HarmonicsLiveCoaching;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  drawInterferometer: (ctx: CanvasDrawContext) => void;
  drawHistogram: (ctx: CanvasDrawContext) => void;
  onHistPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onHistPointerLeave: () => void;
}

export const HarmonicsIntuitiveBento: React.FC<HarmonicsIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isAudioActive,
  volume,
  onChangeVolume,
  pluckOn,
  onTogglePluck,
  isFrozen,
  onToggleFreeze,
  onToggleAudio,
  linkedPacerActive,
  canControlPacer,
  onToggleLinkedPacer,
  tuning,
  onSetTuningSystem,
  isAveragedHrOnly,
  summary: liveSummary,
  coaching,
  audioNotice,
  onDismissAudioNotice,
  drawInterferometer,
  drawHistogram,
  onHistPointerMove,
  onHistPointerLeave
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<HarmonicsIntuitiveStageMode>('orbit');
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawHarmonicsSweetnessDialCanvas(ctx, width, height, {
      pct: cur.musicSweetnessPct,
      tierLabel: cur.tierLabel,
      tierTone: cur.tierTone,
      ready: cur.ready,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const pillGroupClass = isDarkMode
    ? 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-0.5'
    : 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-100 p-0.5';

  const activePillClass = isDarkMode
    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
    : 'bg-white text-emerald-800 border border-emerald-400/70 shadow-2xs';

  const idlePillClass = isDarkMode
    ? 'text-slate-400 hover:text-slate-200 border border-transparent'
    : 'text-slate-600 hover:text-slate-900 border border-transparent';

  const needlePct = ((summary.tuningOffsetNorm + 1) / 2) * 100;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              onClick={onToggleAudio}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isAudioActive
                  ? isDarkMode
                    ? 'bg-emerald-500/20 text-emerald-100 border border-emerald-400/55 hover:bg-emerald-500/30'
                    : 'bg-emerald-600 text-white border border-emerald-700 hover:bg-emerald-700'
                  : isDarkMode
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {isAudioActive ? <Volume2 size={13} /> : <VolumeX size={13} />}
              <span>{isAudioActive ? 'Stop Music' : 'Play Heart Music'}</span>
            </button>

            {canControlPacer && (
              <button data-breath-twin="true"
                type="button"
                onClick={onToggleLinkedPacer}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap ${
                  linkedPacerActive
                    ? isDarkMode
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                      : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-200 hover:border-emerald-500/50'
                      : 'bg-white border-slate-300 text-slate-800 hover:border-emerald-500'
                }`}
              >
                {linkedPacerActive ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                <span>{linkedPacerActive ? 'Stop Guide' : 'Start 6/min Breath'}</span>
              </button>
            )}

            <div role="group" aria-label="Heart music display view" className={pillGroupClass}>
              {(
                [
                  { id: 'orbit', label: 'Harmony Orbit' },
                  { id: 'steps', label: 'Note Steps' }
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
          <div role="group" aria-label="Musical scale" className={pillGroupClass}>
            {HARMONICS_INTUITIVE_SCALES.map(opt => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={tuning === opt.id}
                onClick={() => onSetTuningSystem(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  tuning === opt.id ? activePillClass : idlePillClass
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
        utilities={
          <>
            <button
              type="button"
              aria-pressed={pluckOn}
              onClick={onTogglePluck}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                pluckOn
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-100 border-teal-400 text-teal-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Music size={12} />
              <span>Beat Pluck</span>
            </button>

            <button
              type="button"
              onClick={onToggleFreeze}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                isFrozen
                  ? isDarkMode
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-amber-100 border-amber-400 text-amber-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              <span>{isFrozen ? 'Resume' : 'Pause'}</span>
            </button>
          </>
        }
      />

      {isAudioActive && (
        <div
          className={`rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200/95'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`font-medium ${subtleText}`}>Sound Level</span>
            <input
              type="range"
              min={0}
              max={0.8}
              step={0.01}
              value={volume}
              onChange={e => onChangeVolume(parseFloat(e.target.value))}
              aria-label="Heart music volume"
              className="w-28 accent-emerald-500 cursor-pointer"
            />
            <span className={`font-semibold tabular-nums ${headingText}`}>
              {Math.round((volume / 0.8) * 100)}%
            </span>
          </div>
          <span className={`text-[11px] ${subtleText}`}>
            {pluckOn ? 'Playing root drone and soft beat pluck' : 'Playing calm root drone'}
          </span>
        </div>
      )}

      <IntuitiveAudioNotice
        notice={audioNotice}
        onDismiss={onDismissAudioNotice}
        isDarkMode={isDarkMode}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="HARMONY SWEETNESS"
          caption="Tracks how smoothly your beat-to-beat timing lands inside musical steps."
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-emerald-500/60 bg-emerald-50 text-emerald-800'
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
              mode={summary.ready && !isFrozen ? 'continuous' : 'ondemand'}
              redrawKey={`${summary.musicSweetnessPct}-${summary.tierLabel}-${isDarkMode}-${isFrozen}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Harmony sweetness circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>In-Tune Steps</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.inTuneStepsPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-emerald-400' : 'bg-emerald-600'
                  }`}
                  style={{ width: `${summary.inTuneStepsPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Relaxing Out-Breath</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.relaxingOutBreathPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.relaxingOutBreathPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.musicSweetnessPct}
                isDarkMode={isDarkMode}
                ariaLabel="Harmony sweetness segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {isAveragedHrOnly ? (
            <IntuitiveDerivedRrNoticeCard featureTitle="Heart Music" isDarkMode={isDarkMode} />
          ) : (
            <IntuitiveBentoCard
              title={stageMode === 'orbit' ? 'LIVE HARMONY ORBIT' : 'HEARTBEAT NOTE STEPS'}
              caption={
                stageMode === 'orbit'
                  ? 'Smooth looping petals appear when successive heartbeats move in relaxed harmony.'
                  : 'See whether recent heartbeats gently sped up or slowed down across scale notes.'
              }
              rightHeader={
                <span className={`text-[11px] font-medium ${subtleText}`}>
                  {friendlyScaleLabel(tuning)}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              {stageMode === 'orbit' ? (
                <>
                  <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                    <CanvasStage
                      onDraw={drawInterferometer}
                      mode="continuous"
                      isMinimized={isHidden}
                      isPowered={isPowered}
                      maxFps={60}
                      ariaLabel="Live harmony orbit drawn by your heartbeat rhythm"
                    />
                  </div>
                  <div className="pt-1 flex flex-col gap-1">
                    <div className={`relative h-2 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className="absolute top-0 bottom-0 bg-emerald-500/25 rounded"
                        style={{ left: '40%', width: '20%' }}
                      />
                      <div
                        className={`absolute top-0 bottom-0 left-1/2 w-px ${
                          isDarkMode ? 'bg-slate-400/60' : 'bg-slate-500/60'
                        }`}
                      />
                      {summary.ready && (
                        <div
                          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 ${
                            isDarkMode ? 'bg-emerald-400 border-white' : 'bg-emerald-600 border-slate-900'
                          }`}
                          style={{ left: `${needlePct}%`, transition: 'left 450ms ease-out' }}
                        />
                      )}
                    </div>
                    <div className={`flex items-center justify-between text-[10px] font-medium ${subtleText}`}>
                      <span>Slightly Flat</span>
                      <span>Right in Tune</span>
                      <span>Slightly Sharp</span>
                    </div>
                  </div>
                </>
              ) : (
                <div
                  onPointerMove={onHistPointerMove}
                  onPointerLeave={onHistPointerLeave}
                  className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
                >
                  <CanvasStage
                    onDraw={drawHistogram}
                    mode="continuous"
                    maxFps={60}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Distribution of recent heartbeat musical steps"
                  />
                </div>
              )}
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="YOUR HEART NOTE & CHORD" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold leading-tight ${headingText}`}>
                {summary.chordDisplay ? `${summary.noteDisplay} · ${summary.chordDisplay}` : summary.noteDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.noteChordSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="IN-TUNE BEAT STREAK" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.streakDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.streakSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
