import React, { useCallback, useState } from 'react';
import { BookmarkPlus, Pause, Play, RotateCcw, Square, Volume2, VolumeX, Wind, X } from 'lucide-react';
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
  buildSyntropyWaveIntuitiveCoaching,
  computeSyntropyWaveIntuitiveSummary,
  drawSyntropyFlowDialCanvas
} from './syntropyWaveIntuitiveCanvas';
import type {
  SyntropyHorizonEntry,
  SyntropyRegime,
  SyntropySignalState
} from '../../../services/syntropy_waveDsp';

type SyntropyIntuitiveView = 'FIELD' | 'TREND';

interface SyntropyWaveIntuitiveBentoProps {
  signalState: SyntropySignalState;
  regime: SyntropyRegime;
  syn: number;
  net: number;
  porta: number;
  guzik: number;
  beatCount: number;
  coreMinBeats: number;
  breathHeartDirection?: string;
  currentStreakSec: number;
  longestStreakSec: number;
  isDerivedRr: boolean;
  isStill: boolean;
  onToggleStill: () => void;
  hasPacerControl: boolean;
  pacerActive: boolean;
  onTogglePacer: () => void;
  audioActive: boolean;
  audioNotice: string | null;
  onToggleAudio: () => void;
  onDismissAudioNotice: () => void;
  canReset: boolean;
  onReset: () => void;
  canCaptureSnapshot: boolean;
  noteDraft: string;
  onChangeNoteDraft: (val: string) => void;
  onSaveSnapshot: () => void;
  snapshots: SyntropyHorizonEntry[];
  onDeleteSnapshot: (id: string) => void;
  onDrawInterference: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onTrendPointerMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  trendRedrawKey: string;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
};

export const SyntropyWaveIntuitiveBento: React.FC<SyntropyWaveIntuitiveBentoProps> = ({
  signalState,
  regime,
  syn,
  net,
  porta,
  guzik,
  beatCount,
  coreMinBeats,
  breathHeartDirection,
  currentStreakSec: currentStreakSecNow,
  longestStreakSec: longestStreakSecNow,
  isDerivedRr,
  isStill,
  onToggleStill,
  hasPacerControl,
  pacerActive,
  onTogglePacer,
  audioActive,
  audioNotice,
  onToggleAudio,
  onDismissAudioNotice,
  canReset,
  onReset,
  canCaptureSnapshot,
  noteDraft,
  onChangeNoteDraft,
  onSaveSnapshot,
  snapshots,
  onDeleteSnapshot,
  onDrawInterference,
  onDrawTrend,
  onTrendPointerMove,
  onTrendPointerLeave,
  trendRedrawKey,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  // The printed numbers turn over together
  const { currentStreakSec, longestStreakSec } = useCalmReadout({
    currentStreakSec: currentStreakSecNow,
    longestStreakSec: longestStreakSecNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [intuitiveView, setIntuitiveView] = useState<SyntropyIntuitiveView>('FIELD');
  const [saveDrawerOpen, setSaveDrawerOpen] = useState(false);

  const summary = useCalmReadout(computeSyntropyWaveIntuitiveSummary({
    signalState,
    regime,
    syn,
    net,
    porta,
    guzik,
    breathHeartDirection,
    isDerivedRr
  }));

  const coaching = buildSyntropyWaveIntuitiveCoaching({
    summary,
    signalState,
    beatCount,
    coreMinBeats,
    isDerivedRr,
    isStill,
    pacerRunning: pacerActive
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      const atGoal = instrumentJourney.isAtGoal('syntropy_wave');
      drawSyntropyFlowDialCanvas(frame, {
        pct: summary.organizedFlowPct,
        warmupPct: signalState.coreWarmupPct,
        tierTone: summary.tierTone,
        isDarkMode,
        atGoal
      });
    },
    [summary.organizedFlowPct, summary.tierTone, signalState.coreWarmupPct, isDarkMode]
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
            {hasPacerControl && (
              <button data-breath-twin="true"
                type="button"
                onClick={onTogglePacer}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  pacerActive
                    ? isDarkMode
                      ? 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                      : 'bg-teal-700 text-white hover:bg-teal-800'
                    : isDarkMode
                      ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                      : 'bg-teal-600 text-white hover:bg-teal-700'
                }`}
              >
                {pacerActive ? <Square size={11} fill="currentColor" /> : <Wind size={13} />}
                <span>{pacerActive ? 'Stop Guide' : 'Start 6/min Breath Guide'}</span>
              </button>
            )}
            <div
              role="group"
              aria-label="Order vs Chaos view"
              className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button
                type="button"
                onClick={() => setIntuitiveView('FIELD')}
                className={pillCls(intuitiveView === 'FIELD')}
              >
                Live Wave Field
              </button>
              <button
                type="button"
                onClick={() => setIntuitiveView('TREND')}
                className={pillCls(intuitiveView === 'TREND')}
              >
                Session Trend
              </button>
            </div>
          </>
        }
        controls={
          <button
            type="button"
            onClick={() => setSaveDrawerOpen(v => !v)}
            className={utilBtnCls(saveDrawerOpen)}
          >
            <BookmarkPlus size={12} />
            <span>Save Moment</span>
          </button>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleStill} className={utilBtnCls(isStill)}>
              {isStill ? <Play size={12} /> : <Pause size={12} />}
              <span>{isStill ? 'Resume' : 'Pause'}</span>
            </button>
            <button type="button" onClick={onToggleAudio} className={utilBtnCls(audioActive)}>
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Wave Sound</span>
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={!canReset}
              className={`${utilBtnCls(false)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          </>
        }
      />

      {saveDrawerOpen && (
        <div
          className={`heart-bento-card rounded-xl border px-3 py-2 flex flex-wrap items-center gap-2 min-w-0 ${
            isDarkMode ? 'border-slate-800/85' : 'border-slate-200'
          }`}
        >
          <input
            type="text"
            value={noteDraft}
            onChange={e => onChangeNoteDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && canCaptureSnapshot) {
                onSaveSnapshot();
                setSaveDrawerOpen(false);
              }
            }}
            maxLength={120}
            placeholder="Optional short note (for example: after calm breathing)"
            className={`flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border text-xs focus:outline-none ${
              isDarkMode
                ? 'bg-slate-900/70 border-slate-700 text-slate-100 placeholder:text-slate-500'
                : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400'
            }`}
          />
          <button
            type="button"
            disabled={!canCaptureSnapshot}
            onClick={() => {
              onSaveSnapshot();
              setSaveDrawerOpen(false);
            }}
            className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
              isDarkMode
                ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                : 'bg-teal-600 text-white hover:bg-teal-700'
            }`}
          >
            Save Now
          </button>
        </div>
      )}

      <IntuitiveAudioNotice
        notice={audioNotice}
        onDismiss={onDismissAudioNotice}
        isDarkMode={isDarkMode}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="ORGANIZED FLOW SCORE"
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
              {summary.regimeBadge}
            </span>
          }
        >
          <div className="w-full h-[188px] sm:h-[204px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Organized flow percentage dial"
            />
          </div>

          <div className="flex flex-col gap-1.5 my-1">
            <div className={`flex items-center justify-between text-[10.5px] font-medium ${subtleText}`}>
              <span>Scattered</span>
              <span className={headingText}>Order vs. Scatter Balance</span>
              <span>Organized</span>
            </div>
            <div className={`relative h-2.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-400/70" aria-hidden="true" />
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-teal-400 transition-all duration-300"
                style={{ width: `${summary.balancePositionPct}%` }}
              />
            </div>
          </div>

          <SegmentedReserveBar
            showsJourney
            pct={summary.organizedFlowPct}
            isDarkMode={isDarkMode}
            ariaLabel="Organized flow reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {isDerivedRr ? (
            <IntuitiveDerivedRrNoticeCard featureTitle="Order vs. Chaos" isDarkMode={isDarkMode} />
          ) : (
            <IntuitiveBentoCard
              title={
                intuitiveView === 'FIELD'
                  ? 'DUAL-WAVE FLOW FIELD'
                  : 'SESSION ORGANIZED FLOW TREND'
              }
              isDarkMode={isDarkMode}
            >
              {intuitiveView === 'FIELD' ? (
                <div className="relative w-full h-[216px] sm:h-[232px] shrink-0 rounded-xl overflow-hidden">
                  <CanvasStage
                    themed
                    onDraw={onDrawInterference}
                    mode={isStill ? 'ondemand' : 'continuous'}
                    redrawKey={isStill ? trendRedrawKey : undefined}
                    maxFps={60}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Live dual-wave flow field showing balance between organized rhythm and scatter"
                  />
                </div>
              ) : (
                <div
                  className="relative w-full h-[216px] sm:h-[232px] shrink-0 rounded-xl overflow-hidden cursor-crosshair"
                  onMouseMove={onTrendPointerMove}
                  onMouseLeave={onTrendPointerLeave}
                >
                  <CanvasStage
                    themed
                    onDraw={onDrawTrend}
                    mode={isStill ? 'ondemand' : 'continuous'}
                    redrawKey={trendRedrawKey}
                    maxFps={60}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Session trend of organized flow score"
                  />
                </div>
              )}
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="BREATH-HEART LEAD" isDarkMode={isDarkMode}>
              <div className={`text-lg sm:text-xl font-bold tracking-tight ${isDarkMode ? 'text-sky-300' : 'text-sky-700'}`}>
                {summary.breathLeadLabel}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.breathLeadSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="SWEET-SPOT STREAK" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight tabular-nums ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {fmtDuration(currentStreakSec)}
              </div>
              <div className={`text-xs ${subtleText}`}>Best: {fmtDuration(longestStreakSec)}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {snapshots.length > 0 && (
        <IntuitiveBentoCard
          title={`SAVED MOMENTS (${snapshots.length})`}
          isDarkMode={isDarkMode}
        >
          <div className="flex flex-col gap-1.5">
            {snapshots.slice(0, 4).map(s => (
              <div
                key={s.id}
                className={`px-3 py-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${innerSurface}`}
              >
                <div className="min-w-0">
                  <div className={`font-semibold tabular-nums ${headingText}`}>
                    Organized Flow {s.syntropyIndex}%
                    {s.note ? ` · ${s.note}` : ''}
                  </div>
                  <div className={`text-[10.5px] ${subtleText}`}>
                    {new Date(s.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteSnapshot(s.id)}
                  className={`p-1 rounded ${subtleText} hover:text-amber-400`}
                  aria-label="Delete saved moment"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        </IntuitiveBentoCard>
      )}
    </div>
  );
};
