import React, { useCallback, useRef, useState } from 'react';
import { Activity, Square, Timer, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  PLANETARY_MOOD_OPTIONS,
  drawPlanetaryAlignmentDialCanvas,
  friendlyMoodLabel,
  type PlanetaryIntuitiveStageMode,
  type PlanetaryIntuitiveSummary,
  type PlanetaryLiveCoaching,
  type PlanetaryMoodFamily
} from './planetaryIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface PlanetaryIntuitiveBentoProps {
  earthStrip: React.ReactNode;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  audioEnabled: boolean;
  masterMuted: boolean;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  onToggleAudio: () => void;
  pacerRunning: boolean;
  canControlPacer: boolean;
  onTogglePacer: () => void;
  selectedMood: PlanetaryMoodFamily;
  onSelectMood: (mood: PlanetaryMoodFamily) => void;
  heartPulseEnabled: boolean;
  onToggleHeartPulse: () => void;
  fadeMinutes: 0 | 5 | 10 | 20;
  fadeRemainingMin: number | null;
  onSelectFadeMinutes: (m: 0 | 5 | 10 | 20) => void;
  showOfflinePreviewToggle: boolean;
  isPreviewActive: boolean;
  onTogglePreview: () => void;
  summary: PlanetaryIntuitiveSummary;
  coaching: PlanetaryLiveCoaching;
  drawLattice: (ctx: CanvasDrawContext) => void;
  drawExciterTrace: (ctx: CanvasDrawContext) => void;
  onStageClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  onStageMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStageLeave: () => void;
  onTraceMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTraceLeave: () => void;
}

const FADE_OPTIONS: ReadonlyArray<{ value: 0 | 5 | 10 | 20; label: string }> = [
  { value: 0, label: 'No Fade' },
  { value: 5, label: '5m' },
  { value: 10, label: '10m' },
  { value: 20, label: '20m' }
];

export const PlanetaryIntuitiveBento: React.FC<PlanetaryIntuitiveBentoProps> = ({
  earthStrip,
  isDarkMode,
  isHidden,
  isPowered,
  audioEnabled,
  masterMuted,
  audioNotice,
  onDismissAudioNotice,
  onToggleAudio,
  pacerRunning,
  canControlPacer,
  onTogglePacer,
  selectedMood,
  onSelectMood,
  heartPulseEnabled,
  onToggleHeartPulse,
  fadeMinutes,
  fadeRemainingMin,
  onSelectFadeMinutes,
  showOfflinePreviewToggle,
  isPreviewActive,
  onTogglePreview,
  summary: liveSummary,
  coaching,
  drawLattice,
  drawExciterTrace,
  onStageClick,
  onStageMove,
  onStageLeave,
  onTraceMove,
  onTraceLeave
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<PlanetaryIntuitiveStageMode>('rings');
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const moodLabel = friendlyMoodLabel(selectedMood);

  const dialRef = useRef({ summary, moodLabel, isDarkMode });
  dialRef.current = { summary, moodLabel, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, moodLabel: mLabel, isDarkMode: dark } = dialRef.current;
    drawPlanetaryAlignmentDialCanvas(ctx, width, height, {
      pct: cur.droneAlignmentPct,
      tierLabel: cur.tierLabel,
      tierTone: cur.tierTone,
      moodLabel: mLabel,
      ready: cur.ready,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const pillGroupClass = isDarkMode
    ? 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-0.5'
    : 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-100 p-0.5';

  const activePillClass = isDarkMode
    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
    : 'bg-white text-cyan-800 border border-cyan-400/70 shadow-2xs';

  const idlePillClass = isDarkMode
    ? 'text-slate-400 hover:text-slate-200 border border-transparent'
    : 'text-slate-600 hover:text-slate-900 border border-transparent';

  const soundPlaying = audioEnabled && !masterMuted;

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
                soundPlaying
                  ? isDarkMode
                    ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/55 hover:bg-cyan-500/30'
                    : 'bg-cyan-600 text-white border border-cyan-700 hover:bg-cyan-700'
                  : isDarkMode
                    ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                    : 'bg-cyan-600 hover:bg-cyan-700 text-white'
              }`}
            >
              {soundPlaying ? <Volume2 size={13} /> : <VolumeX size={13} />}
              <span>{soundPlaying ? 'Stop Drone' : 'Start Harmonic Drone'}</span>
            </button>

            {canControlPacer && (
              <button data-breath-twin="true"
                type="button"
                onClick={onTogglePacer}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap ${
                  pacerRunning
                    ? isDarkMode
                      ? 'bg-sky-500/15 border-sky-500/45 text-sky-200 hover:bg-sky-500/25'
                      : 'bg-sky-50 border-sky-300 text-sky-800 hover:bg-sky-100'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-200 hover:border-cyan-500/50'
                      : 'bg-white border-slate-300 text-slate-800 hover:border-cyan-500'
                }`}
              >
                {pacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                <span>{pacerRunning ? 'Stop Guide' : 'Start 6/min Breath'}</span>
              </button>
            )}

            <div role="group" aria-label="Harmonic drone display view" className={pillGroupClass}>
              {(
                [
                  { id: 'rings', label: 'Resonance Rings' },
                  { id: 'drift', label: '60s Drift Path' }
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
          <div role="group" aria-label="Soundscape mood" className={pillGroupClass}>
            {PLANETARY_MOOD_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={selectedMood === opt.id}
                title={opt.toneHint}
                onClick={() => onSelectMood(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  selectedMood === opt.id ? activePillClass : idlePillClass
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
              aria-pressed={heartPulseEnabled}
              onClick={onToggleHeartPulse}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                heartPulseEnabled
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-100 border-teal-400 text-teal-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity size={12} />
              <span>Heart Pulse</span>
            </button>

            <div role="group" aria-label="Fade out timer" className={pillGroupClass}>
              <span className={`inline-flex items-center pl-1.5 pr-0.5 ${subtleText}`} aria-hidden="true">
                <Timer size={11} />
              </span>
              {FADE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={fadeMinutes === opt.value}
                  onClick={() => onSelectFadeMinutes(opt.value)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    fadeMinutes === opt.value ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                  {fadeMinutes === opt.value && fadeRemainingMin !== null ? ` (${fadeRemainingMin}m)` : ''}
                </button>
              ))}
            </div>

            {showOfflinePreviewToggle && (
              <button
                type="button"
                aria-pressed={isPreviewActive}
                onClick={onTogglePreview}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  isPreviewActive
                    ? isDarkMode
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-sky-100 border-sky-400 text-sky-900'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <span>60 BPM Preview</span>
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

      {earthStrip}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="HARMONIC ALIGNMENT"
          caption="How closely your heart tempo rests inside the active mood ring."
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                    : 'border-cyan-500/60 bg-cyan-50 text-cyan-800'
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
              themed
              mode={summary.ready ? 'continuous' : 'ondemand'}
              redrawKey={`${summary.droneAlignmentPct}-${summary.tierLabel}-${selectedMood}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Harmonic alignment orbital dial"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Tone Match</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.toneMatchPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600'
                  }`}
                  style={{ width: `${summary.toneMatchPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Breath Coherence</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.breathCoherencePct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.breathCoherencePct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.droneAlignmentPct}
                isDarkMode={isDarkMode}
                ariaLabel="Harmonic alignment segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={stageMode === 'rings' ? 'HEART-PACED RESONANCE RINGS' : '60-SECOND HEART DRIFT PATH'}
            caption={
              stageMode === 'rings'
                ? 'Glowing rings shimmer gently as your slow breathing brings your pulse into tune.'
                : 'Watch your heartbeat path glide smoothly across soft target mood bands.'
            }
            rightHeader={
              <span className={`text-[11px] font-medium ${subtleText}`}>{moodLabel}</span>
            }
            isDarkMode={isDarkMode}
          >
            {stageMode === 'rings' ? (
              <div
                onClick={onStageClick}
                onPointerMove={onStageMove}
                onPointerLeave={onStageLeave}
                className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden cursor-pointer ${innerSurface}`}
              >
                <CanvasStage
                  themed
                  onDraw={drawLattice}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  maxFps={60}
                  ariaLabel="Heart-paced concentric resonance rings"
                />
              </div>
            ) : (
              <div
                onPointerMove={onTraceMove}
                onPointerLeave={onTraceLeave}
                className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
              >
                <CanvasStage
                  themed
                  onDraw={drawExciterTrace}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  maxFps={60}
                  ariaLabel="60-second heart drift path across mood bands"
                />
              </div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="HEART-PACED TEMPO" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.tempoDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.tempoSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="IN-TUNE STREAK" isDarkMode={isDarkMode}>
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
