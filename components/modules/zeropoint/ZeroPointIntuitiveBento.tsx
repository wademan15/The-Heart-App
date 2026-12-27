import React, { useCallback, useState } from 'react';
import { Bell, Headphones, Pause, Play, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveSensorFallbackCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  buildZeroPointIntuitiveCoaching,
  computeZeroPointIntuitiveSummary,
  drawZeroPointStillnessDialCanvas
} from './zeropointIntuitiveCanvas';
import type { ZeroPointEvaluation, ZeroPointProvenance } from '../../../services/zeropointDsp';

type ZeroPointIntuitiveView = 'POND' | 'CURVE';

export interface ZeroPointAudioPrefs {
  stillnessDrone: boolean;
  lockChime: boolean;
  spokenCues: boolean;
}

interface ZeroPointIntuitiveBentoProps {
  evalState: ZeroPointEvaluation;
  provenance: ZeroPointProvenance;
  streakSec: number;
  bestDisplayStreak: number;
  isFrozen: boolean;
  pacerRunning: boolean;
  canDrivePacer: boolean;
  audioPrefs: ZeroPointAudioPrefs;
  activeAudioCount: number;
  isMasterMuted: boolean;
  noticeText: string | null;
  onTogglePacer: () => void;
  onUpdateAudioPrefs: (patch: Partial<ZeroPointAudioPrefs>) => void;
  onSilenceAllAudio: () => void;
  onPreviewChime: () => void;
  onPreviewVoice: () => void;
  onToggleFreeze: () => void;
  onDismissNotice: () => void;
  onDrawHero: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const ZeroPointIntuitiveBento: React.FC<ZeroPointIntuitiveBentoProps> = ({
  evalState,
  provenance,
  streakSec,
  bestDisplayStreak,
  isFrozen,
  pacerRunning,
  canDrivePacer,
  audioPrefs,
  activeAudioCount,
  isMasterMuted,
  noticeText,
  onTogglePacer,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onPreviewChime,
  onPreviewVoice,
  onToggleFreeze,
  onDismissNotice,
  onDrawHero,
  onDrawTrend,
  onTrendPointerMove,
  onTrendPointerLeave,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { cardSurface, innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [view, setView] = useState<ZeroPointIntuitiveView>('POND');
  const [soundsOpen, setSoundsOpen] = useState(false);

  const summary = useCalmReadout(computeZeroPointIntuitiveSummary({
    evalState,
    provenance,
    streakSec,
    bestDisplayStreak
  }));

  const coaching = buildZeroPointIntuitiveCoaching({
    evalState,
    provenance,
    summary,
    isFrozen,
    pacerRunning
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      const atGoal = instrumentJourney.isAtGoal('zeropoint');
      drawZeroPointStillnessDialCanvas(frame, {
        pct: summary.restStillnessPct,
        warmupPct: summary.warmupPct,
        tierTone: summary.tierTone,
        isDarkMode,
        atGoal
      });
    },
    [summary.restStillnessPct, summary.warmupPct, summary.tierTone, isDarkMode]
  );

  const pillCls = (active: boolean) =>
    `px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
      active
        ? isDarkMode
          ? 'bg-teal-500/20 text-teal-200 border border-teal-400/50'
          : 'bg-teal-50 text-teal-900 border border-teal-500'
        : isDarkMode
          ? 'text-slate-400 hover:text-slate-200 border border-transparent'
          : 'text-slate-600 hover:text-slate-900 border border-transparent'
    }`;

  const utilBtnCls = (active: boolean) =>
    `h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
      active
        ? isDarkMode
          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
          : 'border-amber-500 bg-amber-50 text-amber-900'
        : isDarkMode
          ? 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600'
          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
    }`;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {canDrivePacer && (
              <button
                type="button"
                onClick={onTogglePacer}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  pacerRunning
                    ? isDarkMode
                      ? 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                      : 'bg-teal-700 text-white hover:bg-teal-800'
                    : isDarkMode
                      ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                      : 'bg-teal-600 text-white hover:bg-teal-700'
                }`}
              >
                {pacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={13} />}
                <span>{pacerRunning ? 'Stop Guide' : 'Start 5.5/m Slow Breath'}</span>
              </button>
            )}
            <div
              role="group"
              aria-label="Rest stillness view"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button type="button" onClick={() => setView('POND')} className={pillCls(view === 'POND')}>
                Stillness Pond
              </button>
              <button type="button" onClick={() => setView('CURVE')} className={pillCls(view === 'CURVE')}>
                90-Second Curve
              </button>
            </div>
          </>
        }
        utilities={
          <>
            <button type="button" onClick={() => setSoundsOpen(o => !o)} className={utilBtnCls(soundsOpen || activeAudioCount > 0)}>
              {isMasterMuted || activeAudioCount === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
              <span>{activeAudioCount > 0 ? `Sounds (${activeAudioCount})` : 'Sounds'}</span>
            </button>
            <button type="button" onClick={onToggleFreeze} className={utilBtnCls(isFrozen)}>
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              <span>{isFrozen ? 'Resume' : 'Pause'}</span>
            </button>
          </>
        }
      />

      <IntuitiveAudioNotice notice={noticeText} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      {soundsOpen && (
        <div className={`rounded-2xl border p-3.5 flex flex-col gap-2.5 text-xs min-w-0 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`font-semibold ${headingText}`}>Optional Stillness Sounds</span>
            <div className="flex items-center gap-1.5">
              {activeAudioCount > 0 && (
                <button type="button" onClick={onSilenceAllAudio} className={utilBtnCls(false)}>
                  Silence All
                </button>
              )}
              <button type="button" onClick={() => setSoundsOpen(false)} className={utilBtnCls(false)}>
                Done
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                key: 'stillnessDrone' as const,
                title: 'Stillness Hum',
                desc: 'Soft harmonic cushion that settles as you stay quiet.',
                actionLabel: audioPrefs.stillnessDrone ? 'Stop' : 'Start',
                onPreview: () => onUpdateAudioPrefs({ stillnessDrone: !audioPrefs.stillnessDrone })
              },
              {
                key: 'lockChime' as const,
                title: 'Lock Shimmer',
                desc: 'Gentle crystal chime when Deep Stillness holds.',
                actionLabel: 'Hear',
                onPreview: onPreviewChime
              },
              {
                key: 'spokenCues' as const,
                title: 'Spoken Milestones',
                desc: 'Calmly notes 30 s, 1 min, and 2 min stillness holds.',
                actionLabel: 'Hear',
                onPreview: onPreviewVoice
              }
            ].map(item => (
              <div
                key={item.key}
                className={`flex items-start justify-between gap-2 rounded-xl border p-2.5 min-w-0 ${innerSurface}`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={audioPrefs[item.key]}
                    onChange={e => onUpdateAudioPrefs({ [item.key]: e.target.checked })}
                    className="mt-0.5 accent-amber-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug ${headingText}`}>{item.title}</span>
                    <span className={`text-[10px] leading-snug ${subtleText}`}>{item.desc}</span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={item.onPreview}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] shrink-0 ${cardSurface} ${subtleText}`}
                >
                  {item.key === 'lockChime' ? <Bell size={10} /> : <Headphones size={10} />}
                  <span>{item.actionLabel}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="REST STILLNESS SCORE"
          isDarkMode={isDarkMode}
          className="justify-between"
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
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
        >
          <div className="w-full h-[184px] sm:h-[200px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Rest stillness percentage dial"
            />
          </div>

          <div className="grid grid-cols-[104px_1fr_32px] items-center gap-2 text-[11px] my-1">
            <span className={`truncate ${subtleText}`}>Quiet Pause Share</span>
            <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                }`}
                style={{ width: `${summary.quietPauseSharePct}%` }}
              />
            </div>
            <span className={`text-right font-mono tabular-nums ${subtleText}`}>{summary.quietPauseSharePct}%</span>
          </div>

          <SegmentedReserveBar
            showsJourney
            pct={summary.restStillnessPct}
            isDarkMode={isDarkMode}
            ariaLabel="Rest stillness reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {summary.sensorUnsupported ? (
            <IntuitiveSensorFallbackCard
              badgeLabel="Full Heart Wave Needed"
              title="Rest Stillness needs a Polar H10 chest strap"
              description="Your connected sensor sends beat timing only, so the quiet pause between beats stays paused instead of guessing. Connect a Polar H10 strap (or enable Demo Mode) to explore your Stillness Pond."
              isDarkMode={isDarkMode}
            />
          ) : (
            <IntuitiveBentoCard
              title={view === 'POND' ? 'STILLNESS POND' : '90-SECOND STILLNESS CURVE'}
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {view === 'POND' ? 'Center = Deep Rest' : 'Last 90 Seconds'}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div
                className={`w-full h-[212px] sm:h-[232px] shrink-0 ${view === 'CURVE' ? 'cursor-crosshair' : ''}`}
                onPointerMove={view === 'CURVE' ? onTrendPointerMove : undefined}
                onPointerLeave={view === 'CURVE' ? onTrendPointerLeave : undefined}
              >
                <CanvasStage
                  themed
                  onDraw={view === 'POND' ? onDrawHero : onDrawTrend}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    view === 'POND'
                      ? 'Stillness pond settling as your heart and body quiet'
                      : 'Ninety-second rest stillness curve'
                  }
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="QUIET PAUSE WINDOW" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.windowValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.windowSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="DEEP STILLNESS STREAK" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${streakSec > 0 ? (isDarkMode ? 'text-teal-300' : 'text-teal-700') : headingText}`}>
                {summary.streakValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.streakSub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
