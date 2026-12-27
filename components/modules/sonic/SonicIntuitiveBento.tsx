import React, { useCallback, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Headphones, Mic2, MicOff, Pause, Play, Speaker, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import type { HumRecord } from '../../../services/voicePitch';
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
  drawSonicSteadinessDialCanvas,
  type SonicIntuitiveStageMode,
  type SonicIntuitiveSummary,
  type SonicLiveCoaching
} from './sonicIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface SonicIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isMicActive: boolean;
  isRequestingMic: boolean;
  isHumPlaying: boolean;
  headphones: boolean;
  isFrozen: boolean;
  pacerActive: boolean;
  canControlPacer: boolean;
  targetHz: number;
  targetOptions: ReadonlyArray<{ value: number; label: string }>;
  summary: SonicIntuitiveSummary;
  coaching: SonicLiveCoaching;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  onToggleMic: () => void;
  onToggleHum: () => void;
  onToggleHeadphones: () => void;
  onToggleFreeze: () => void;
  onToggleExhalePacer: () => void;
  onSelectTargetHz: (hz: number) => void;
  drawSpectrum: (ctx: CanvasDrawContext) => void;
  drawTrace: (ctx: CanvasDrawContext) => void;
  onSpecMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onSpecLeave: () => void;
  onTraceMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onTraceLeave: () => void;
  redrawKey: string;
  hums: HumRecord[];
}

export const SonicIntuitiveBento: React.FC<SonicIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isMicActive,
  isRequestingMic,
  isHumPlaying,
  headphones,
  isFrozen,
  pacerActive,
  canControlPacer,
  targetHz,
  targetOptions,
  summary: liveSummary,
  coaching,
  audioNotice,
  onDismissAudioNotice,
  onToggleMic,
  onToggleHum,
  onToggleHeadphones,
  onToggleFreeze,
  onToggleExhalePacer,
  onSelectTargetHz,
  drawSpectrum,
  drawTrace,
  onSpecMove,
  onSpecLeave,
  onTraceMove,
  onTraceLeave,
  redrawKey,
  hums
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<SonicIntuitiveStageMode>('trail');
  const [showRecent, setShowRecent] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, targetHz, isDarkMode });
  dialRef.current = { summary, targetHz, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, targetHz: tgt, isDarkMode: dark } = dialRef.current;
    drawSonicSteadinessDialCanvas(ctx, width, height, {
      pct: cur.humCalmPct,
      tierLabel: cur.tierLabel,
      tierTone: cur.tierTone,
      targetHz: tgt,
      activeHum: cur.activeHum,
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

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              disabled={isRequestingMic}
              onClick={onToggleMic}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                isMicActive
                  ? isDarkMode
                    ? 'bg-teal-500/20 text-teal-200 border border-teal-400/50 hover:bg-teal-500/30'
                    : 'bg-teal-600 text-white border border-teal-700 hover:bg-teal-700'
                  : isDarkMode
                    ? 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
              }`}
            >
              {isMicActive ? <Mic2 size={13} /> : <MicOff size={13} />}
              <span>{isMicActive ? 'Mic Listening' : 'Start Microphone'}</span>
            </button>

            {canControlPacer && (
              <button
                type="button"
                onClick={onToggleExhalePacer}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap ${
                  pacerActive
                    ? isDarkMode
                      ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200 hover:bg-cyan-500/25'
                      : 'bg-cyan-50 border-cyan-300 text-cyan-800 hover:bg-cyan-100'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-200 hover:border-teal-500/50'
                      : 'bg-white border-slate-300 text-slate-800 hover:border-teal-500'
                }`}
              >
                {pacerActive ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                <span>{pacerActive ? 'Stop Guide' : 'Start 6/min Exhale Guide'}</span>
              </button>
            )}

            <div role="group" aria-label="Voice display view" className={pillGroupClass}>
              {(
                [
                  { id: 'trail', label: 'Pitch Trail' },
                  { id: 'wave', label: 'Voice Wave' }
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
          <div role="group" aria-label="Target humming note" className={pillGroupClass}>
            {targetOptions.map(opt => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={targetHz === opt.value}
                onClick={() => onSelectTargetHz(opt.value)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  targetHz === opt.value ? activePillClass : idlePillClass
                }`}
              >
                {opt.value === 136.1 ? '136.1 Hz' : opt.value === 172.1 ? '172.1 Hz' : opt.label}
              </button>
            ))}
          </div>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={onToggleHum}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                isHumPlaying
                  ? isDarkMode
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-amber-100 border-amber-400 text-amber-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              {isHumPlaying ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>{isHumPlaying ? 'Stop Note' : 'Play Note'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleHeadphones}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                headphones
                  ? isDarkMode
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-cyan-100 border-cyan-400 text-cyan-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              {headphones ? <Headphones size={12} /> : <Speaker size={12} />}
              <span>{headphones ? 'Headphones' : 'Speakers'}</span>
            </button>

            {isMicActive && (
              <button
                type="button"
                onClick={onToggleFreeze}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  isFrozen
                    ? isDarkMode
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                      : 'bg-cyan-100 border-cyan-400 text-cyan-900'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                {isFrozen ? <Play size={11} /> : <Pause size={11} />}
                <span>{isFrozen ? 'Resume' : 'Pause'}</span>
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

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="HUM STEADINESS"
          caption="Combines pitch focus and smooth vocal tone during your out-breath."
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
              themed
              mode={summary.activeHum && !isFrozen ? 'continuous' : 'ondemand'}
              redrawKey={`${summary.humCalmPct}-${summary.tierLabel}-${targetHz}-${isDarkMode}-${isFrozen}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Live hum steadiness circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>On-Note Focus</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.onNoteFocusPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.onNoteFocusPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Tone Smoothness</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.toneSmoothnessPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.toneSmoothnessPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.humCalmPct}
                isDarkMode={isDarkMode}
                ariaLabel="Hum steadiness reserve segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={stageMode === 'trail' ? '20-SECOND HUM PITCH TRAIL' : 'LIVE VOICE HARMONICS'}
            caption={
              stageMode === 'trail'
                ? 'Keep your humming line inside the On Note band as you exhale.'
                : 'Your live voice wave highlighting the calming low-hum zone and target note.'
            }
            rightHeader={
              <span className={`text-[11px] font-medium tabular-nums ${subtleText}`}>
                Target {targetHz} Hz
              </span>
            }
            isDarkMode={isDarkMode}
          >
            {stageMode === 'trail' ? (
              <div
                onMouseMove={onTraceMove}
                onMouseLeave={onTraceLeave}
                className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
              >
                <CanvasStage
                  themed
                  mode={isMicActive && !isFrozen ? 'continuous' : 'ondemand'}
                  redrawKey={`trail-${redrawKey}`}
                  maxFps={60}
                  onDraw={drawTrace}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="20-second hum pitch trail"
                />
              </div>
            ) : (
              <div
                onMouseMove={onSpecMove}
                onMouseLeave={onSpecLeave}
                className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
              >
                <CanvasStage
                  themed
                  mode={isMicActive && !isFrozen ? 'continuous' : 'ondemand'}
                  redrawKey={`wave-${redrawKey}`}
                  maxFps={60}
                  onDraw={drawSpectrum}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Live voice harmonics curve"
                />
              </div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="YOUR HUM NOTE & HOLD" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.humPitchDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.humPitchSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="BREATH-HEART HUM SYNC" isDarkMode={isDarkMode}>
              <div className={`text-xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.heartSyncDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.heartSyncSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Recent Hums (Hidden when empty, collapsed by default) */}
      {hums.length > 0 && (
        <div
          className={`rounded-2xl border min-w-0 heart-bento-card ${
            isDarkMode ? 'border-slate-800/85' : 'border-slate-200/95 shadow-xs'
          }`}
        >
          <button
            type="button"
            onClick={() => setShowRecent(prev => !prev)}
            aria-expanded={showRecent}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
          >
            <span className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
              Recent Hums ({hums.length})
            </span>
            {showRecent ? (
              <ChevronUp size={15} className={subtleText} />
            ) : (
              <ChevronDown size={15} className={subtleText} />
            )}
          </button>

          {showRecent && (
            <div className="px-4 pb-3 overflow-x-auto">
              <table className={`w-full text-xs tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                <thead className={subtleText}>
                  <tr className="text-left">
                    <th className="py-1 pr-3 font-medium">Length</th>
                    <th className="py-1 pr-3 font-medium">Pitch</th>
                    <th className="py-1 pr-3 font-medium">On Note</th>
                    <th className="py-1 font-medium">Steady</th>
                  </tr>
                </thead>
                <tbody>
                  {hums.slice(0, 8).map(h => (
                    <tr
                      key={h.id}
                      className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-100'}
                    >
                      <td className="py-1.5 pr-3 whitespace-nowrap">{h.durationSec.toFixed(1)} sec</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{Math.round(h.meanF0)} Hz</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{Math.round(h.lockFraction * 100)}%</td>
                      <td className={`py-1.5 font-semibold whitespace-nowrap ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                        {Math.round(h.steadiness)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
