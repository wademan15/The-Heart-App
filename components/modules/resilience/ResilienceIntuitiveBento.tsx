import React, { useCallback, useState } from 'react';
import { Bookmark, NotebookPen, Pause, Play, Square, Volume2, VolumeX, Wind, X } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveDerivedRrNoticeCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  buildResilienceIntuitiveCoaching,
  computeResilienceIntuitiveSummary,
  drawResilienceDialCanvas,
  drawResilienceHorizonCanvas,
  drawResilienceSavedHistoryCanvas
} from './resilienceIntuitiveCanvas';
import type {
  ResilienceAnchorRecord,
  ResilienceDisplayState,
  ResilienceLogRecord,
  ResilienceQualityState
} from '../../../services/resilienceDsp';
import type { CimvaCsdMetrics } from '../../../types';

type ResilienceIntuitiveView = 'HORIZON' | 'HISTORY';

interface ResilienceIntuitiveBentoProps {
  display: ResilienceDisplayState;
  quality: ResilienceQualityState;
  cimvaCsd?: CimvaCsdMetrics;
  activeAnchor: ResilienceAnchorRecord | null;
  anchorCanSet: boolean;
  savedLog: ResilienceLogRecord[];
  canLogSnapshot: boolean;
  justLogged: boolean;
  isDerivedRr: boolean;
  isFrozen: boolean;
  pacerRunning: boolean;
  canDrivePacer: boolean;
  audioActive: boolean;
  audioNotice: string | null;
  onTogglePacer: () => void;
  onToggleAnchor: () => void;
  onLogSnapshot: () => void;
  onToggleFreeze: () => void;
  onToggleAudio: () => void;
  onDismissAudioNotice: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const ResilienceIntuitiveBento: React.FC<ResilienceIntuitiveBentoProps> = ({
  display,
  quality,
  cimvaCsd,
  activeAnchor,
  anchorCanSet,
  savedLog,
  canLogSnapshot,
  justLogged,
  isDerivedRr,
  isFrozen,
  pacerRunning,
  canDrivePacer,
  audioActive,
  audioNotice,
  onTogglePacer,
  onToggleAnchor,
  onLogSnapshot,
  onToggleFreeze,
  onToggleAudio,
  onDismissAudioNotice,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [intuitiveView, setIntuitiveView] = useState<ResilienceIntuitiveView>('HORIZON');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const summary = useCalmReadout(computeResilienceIntuitiveSummary({
    display,
    quality,
    cimvaCsd,
    isDerivedRr
  }));

  const coaching = buildResilienceIntuitiveCoaching({
    display,
    quality,
    summary,
    isDerivedRr,
    isFrozen,
    pacerRunning
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      drawResilienceDialCanvas(frame, {
        pct: summary.adaptabilityScorePct,
        warmupPct: quality.warmupPct,
        tierTone: summary.tierTone,
        isDarkMode,
        atGoal: instrumentJourney.isAtGoal('resilience')
      });
    },
    [summary.adaptabilityScorePct, summary.tierTone, quality.warmupPct, isDarkMode]
  );

  const handleDrawHorizon = useCallback(
    (frame: CanvasDrawContext) => {
      drawResilienceHorizonCanvas(frame, {
        display,
        activeAnchor,
        hoverIdx,
        isDarkMode
      });
    },
    [display, activeAnchor, hoverIdx, isDarkMode]
  );

  const handleDrawHistory = useCallback(
    (frame: CanvasDrawContext) => {
      drawResilienceSavedHistoryCanvas(frame, {
        log: savedLog,
        livePct: summary.adaptabilityScorePct,
        isDarkMode
      });
    },
    [savedLog, summary.adaptabilityScorePct, isDarkMode]
  );

  const handleHorizonPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 22;
    const padR = 22;
    const plotW = Math.max(80, rect.width - padL - padR);
    const relX = e.clientX - rect.left - padL;
    const idx = Math.round((relX / plotW) * 4);
    if (idx >= 0 && idx <= 4) setHoverIdx(idx);
    else setHoverIdx(null);
  };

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
          ? 'border-teal-400/50 bg-teal-500/15 text-teal-200'
          : 'border-teal-500 bg-teal-50 text-teal-900'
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
              <button data-breath-twin="true"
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
                <span>{pacerRunning ? 'Stop Guide' : 'Start 6/min Breath Guide'}</span>
              </button>
            )}
            <div
              role="group"
              aria-label="Adaptability view"
              className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button
                type="button"
                onClick={() => setIntuitiveView('HORIZON')}
                className={pillCls(intuitiveView === 'HORIZON')}
              >
                5-Scale Horizon
              </button>
              <button
                type="button"
                onClick={() => setIntuitiveView('HISTORY')}
                className={pillCls(intuitiveView === 'HISTORY')}
              >
                Saved Check-Ins{savedLog.length > 0 ? ` (${savedLog.length})` : ''}
              </button>
            </div>
          </>
        }
        controls={
          <>
            <button
              type="button"
              onClick={onToggleAnchor}
              disabled={!activeAnchor && !anchorCanSet}
              className={`${utilBtnCls(Boolean(activeAnchor))} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              {activeAnchor ? <X size={12} /> : <Bookmark size={12} />}
              <span>{activeAnchor ? 'Clear Reference' : 'Pin Calm Reference'}</span>
            </button>
            {canLogSnapshot && (
              <button type="button" onClick={onLogSnapshot} className={utilBtnCls(justLogged)}>
                <NotebookPen size={12} />
                <span>{justLogged ? 'Saved' : 'Save Check-In'}</span>
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleFreeze} className={utilBtnCls(isFrozen)}>
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              <span>{isFrozen ? 'Resume' : 'Pause'}</span>
            </button>
            <button type="button" onClick={onToggleAudio} className={utilBtnCls(audioActive)}>
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Canopy Hum</span>
            </button>
          </>
        }
      />

      <IntuitiveAudioNotice
        notice={audioNotice}
        onDismiss={onDismissAudioNotice}
        isDarkMode={isDarkMode}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="MULTI-SCALE ADAPTABILITY"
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
          <div className="w-full h-[176px] sm:h-[188px] shrink-0">
            <CanvasStage
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              themed
              ariaLabel="Multi-scale adaptability percentage dial"
            />
          </div>

          <div className="flex flex-col gap-1.5 my-1">
            {summary.scaleBars.map(bar => (
              <div key={bar.label} className="grid grid-cols-[88px_1fr] items-center gap-2 text-[11px]">
                <span className={`truncate ${subtleText}`}>{bar.label}</span>
                <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isDarkMode ? 'bg-gradient-to-r from-teal-400 to-sky-400' : 'bg-teal-600'
                    }`}
                    style={{ width: `${bar.pct ?? 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <SegmentedReserveBar
            showsJourney
            pct={summary.adaptabilityScorePct}
            isDarkMode={isDarkMode}
            ariaLabel="Multi-scale adaptability reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {isDerivedRr ? (
            <IntuitiveDerivedRrNoticeCard featureTitle="Adaptability" isDarkMode={isDarkMode} />
          ) : (
            <IntuitiveBentoCard
              title={
                intuitiveView === 'HORIZON'
                  ? '5-ZOOM-LEVEL RICHNESS HORIZON'
                  : 'SAVED ADAPTABILITY CHECK-INS'
              }
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {intuitiveView === 'HORIZON'
                    ? `${quality.validScales} of 5 Scales`
                    : `${savedLog.length} Saved`}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div
                className="w-full h-[208px] sm:h-[224px] shrink-0 cursor-crosshair"
                onPointerMove={intuitiveView === 'HORIZON' ? handleHorizonPointerMove : undefined}
                onPointerLeave={intuitiveView === 'HORIZON' ? () => setHoverIdx(null) : undefined}
              >
                <CanvasStage
                  onDraw={intuitiveView === 'HORIZON' ? handleDrawHorizon : handleDrawHistory}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  themed
                  ariaLabel={
                    intuitiveView === 'HORIZON'
                      ? 'Five zoom level richness curve compared against random shuffled band'
                      : 'Saved adaptability check-ins over time'
                  }
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="ZOOM-OUT PERSISTENCE" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.persistenceLabel}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.persistenceSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="RECOVERY ELASTICITY" isDarkMode={isDarkMode}>
              <div
                className={`text-xl sm:text-2xl font-bold tracking-tight ${
                  summary.elasticityTone === 'teal'
                    ? isDarkMode
                      ? 'text-sky-300'
                      : 'text-sky-700'
                    : summary.elasticityTone === 'amber'
                      ? isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-700'
                      : headingText
                }`}
              >
                {summary.elasticityLabel}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.elasticitySub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
