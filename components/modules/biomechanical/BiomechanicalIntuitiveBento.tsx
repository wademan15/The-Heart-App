import React, { useCallback } from 'react';
import { Award, Compass, Play, RotateCcw, Square, Volume2, VolumeX, Wind } from 'lucide-react';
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
  buildBiomechanicalIntuitiveCoaching,
  computeBiomechanicalIntuitiveSummary,
  drawBiomechanicalStillnessDialCanvas
} from './biomechanicalIntuitiveCanvas';
import type { BiomechQualityState, StillnessLedgerSummary } from '../../../services/biomechanicalDsp';
import type { BiomechSnapshot, StillnessSessionRecord } from '../../../services/biomechanicsTracker';

export type BiomechFieldView = 'POSTURE' | 'BREATH' | 'SWAY';

interface BiomechanicalIntuitiveBentoProps {
  view: BiomechFieldView;
  onChangeView: (v: BiomechFieldView) => void;
  sessionLenMin: number;
  onChangeSessionLenMin: (m: number) => void;
  sessionRemaining: number | null;
  fmtCountdown: (sec: number) => string;
  quality: BiomechQualityState;
  snap: BiomechSnapshot | null;
  tilt: number | null;
  pitch: number | null;
  roll: number | null;
  referenced: boolean;
  isConnected?: boolean;
  isSimulating?: boolean;
  isStale: boolean;
  pacerActive: boolean;
  canControlPacer: boolean;
  droneActive: boolean;
  cuesArmed: boolean;
  audioNotice: string | null;
  lastResult: { record: StillnessSessionRecord; persisted: boolean } | null;
  ledgerSummary: StillnessLedgerSummary;
  onStartSession: () => void;
  onStopSession: () => void;
  onCalibrate: () => void;
  onClearRef: () => void;
  onTogglePacer: () => void;
  onToggleDrone: () => void;
  onToggleCues: () => void;
  onDismissAudioNotice: () => void;
  onDraw: (frame: CanvasDrawContext) => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const BiomechanicalIntuitiveBento: React.FC<BiomechanicalIntuitiveBentoProps> = ({
  view,
  onChangeView,
  sessionLenMin,
  onChangeSessionLenMin,
  sessionRemaining,
  fmtCountdown,
  quality,
  snap,
  tilt,
  pitch,
  roll,
  referenced,
  isConnected,
  isSimulating,
  isStale,
  pacerActive,
  canControlPacer,
  droneActive,
  cuesArmed,
  audioNotice,
  lastResult,
  ledgerSummary,
  onStartSession,
  onStopSession,
  onCalibrate,
  onClearRef,
  onTogglePacer,
  onToggleDrone,
  onToggleCues,
  onDismissAudioNotice,
  onDraw,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { cardSurface, innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const holdActive = sessionRemaining !== null;

  const summary = useCalmReadout(computeBiomechanicalIntuitiveSummary({
    quality,
    snap,
    tilt,
    pitch,
    roll,
    referenced,
    isConnected,
    isSimulating,
    isStale
  }));

  const coaching = buildBiomechanicalIntuitiveCoaching({
    quality,
    tilt,
    referenced,
    summary,
    holdActive,
    isStale
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      const atGoal = instrumentJourney.isAtGoal('biomechanical');
      drawBiomechanicalStillnessDialCanvas(frame, {
        pct: summary.postureCalmPct,
        warmupPct: summary.warmupPct,
        tierTone: summary.tierTone,
        isDarkMode,
        atGoal
      });
    },
    [summary.postureCalmPct, summary.warmupPct, summary.tierTone, isDarkMode]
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
            {holdActive ? (
              <button
                type="button"
                onClick={onStopSession}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-amber-600 text-white hover:bg-amber-700'
                }`}
              >
                <Square size={11} fill="currentColor" />
                <span>Stop Hold · {fmtCountdown(sessionRemaining)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartSession}
                disabled={!quality.streamActive}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDarkMode
                    ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                    : 'bg-teal-600 text-white hover:bg-teal-700'
                }`}
              >
                <Play size={11} fill="currentColor" />
                <span>Start {sessionLenMin}m Stillness Hold</span>
              </button>
            )}
            <div
              role="group"
              aria-label="Stillness hold duration"
              className={`inline-flex items-center gap-0.5 p-0.5 rounded-xl border ${innerSurface}`}
            >
              {[1, 2, 5].map(m => (
                <button
                  key={m}
                  type="button"
                  disabled={holdActive}
                  onClick={() => onChangeSessionLenMin(m)}
                  className={`${pillCls(sessionLenMin === m)} disabled:opacity-50`}
                >
                  {m}m
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label="Posture and motion view"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button type="button" onClick={() => onChangeView('POSTURE')} className={pillCls(view === 'POSTURE')}>
                Posture Level
              </button>
              <button type="button" onClick={() => onChangeView('BREATH')} className={pillCls(view === 'BREATH')}>
                Chest Breath
              </button>
              <button type="button" onClick={() => onChangeView('SWAY')} className={pillCls(view === 'SWAY')}>
                Body Sway
              </button>
            </div>
          </>
        }
        controls={
          <>
            <button
              type="button"
              onClick={onCalibrate}
              disabled={!quality.streamActive}
              className={`${utilBtnCls(referenced)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Compass size={12} />
              <span>{referenced ? 'Reset Upright' : 'Set Upright'}</span>
            </button>
            {referenced && (
              <button type="button" onClick={onClearRef} className={utilBtnCls(false)}>
                <RotateCcw size={12} />
                <span>Clear</span>
              </button>
            )}
            {canControlPacer && (
              <button data-breath-twin="true" type="button" onClick={onTogglePacer} className={utilBtnCls(pacerActive)}>
                {pacerActive ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                <span>{pacerActive ? 'Stop Guide' : '6/min Breath Guide'}</span>
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleDrone} className={utilBtnCls(droneActive)}>
              {droneActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Posture Hum</span>
            </button>
            <button type="button" onClick={onToggleCues} className={utilBtnCls(cuesArmed)}>
              {cuesArmed ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Drift Chimes</span>
            </button>
          </>
        }
      />

      <IntuitiveAudioNotice notice={audioNotice} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="UPRIGHT STILLNESS SCORE"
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
          <div className="w-full h-[180px] sm:h-[196px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Upright stillness percentage dial"
            />
          </div>

          <div className="flex flex-col gap-2 my-1">
            {[
              { label: 'Upright Alignment', pct: summary.alignPct },
              { label: 'Body Quietness', pct: summary.quietPct }
            ].map(bar => (
              <div key={bar.label} className="grid grid-cols-[104px_1fr_32px] items-center gap-2 text-[11px]">
                <span className={`truncate ${subtleText}`}>{bar.label}</span>
                <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                    }`}
                    style={{ width: `${bar.pct}%` }}
                  />
                </div>
                <span className={`text-right font-mono tabular-nums ${subtleText}`}>{bar.pct}%</span>
              </div>
            ))}
          </div>

          <SegmentedReserveBar
            showsJourney
            pct={summary.postureCalmPct}
            isDarkMode={isDarkMode}
            ariaLabel="Upright stillness reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {summary.sensorMissing ? (
            <IntuitiveSensorFallbackCard
              badgeLabel="Chest Motion Needed"
              title="Posture & Motion needs a chest-motion strap"
              description="Your connected sensor does not stream motion data right now. Connect a Polar H10 chest strap (or enable Demo Mode) to track your upright balance, breathing, and sway."
              isDarkMode={isDarkMode}
            />
          ) : (
            <IntuitiveBentoCard
              title={
                view === 'POSTURE'
                  ? 'LIVE POSTURE BALANCE LEVEL'
                  : view === 'BREATH'
                    ? 'CHEST BREATHING TIDE'
                    : '30-SECOND BODY SWAY HALO'
              }
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {view === 'POSTURE'
                    ? referenced
                      ? 'Centered on You'
                      : 'Vertical Guide'
                    : view === 'BREATH'
                      ? '30s Chest Wave'
                      : 'Gentle Drift'}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div className="w-full h-[212px] sm:h-[232px] shrink-0">
                <CanvasStage
                  themed
                  onDraw={onDraw}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    view === 'POSTURE'
                      ? 'Live posture balance bullseye target'
                      : view === 'BREATH'
                        ? 'Smooth chest breathing wave'
                        : 'Gentle 30-second body sway halo'
                  }
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="SITTING ALIGNMENT" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.alignValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.alignSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="CHEST BREATHING" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${headingText}`}>
                {summary.breathValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.breathSub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {(lastResult || ledgerSummary.count > 0) && (
        <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs min-w-0 ${cardSurface}`}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
            {lastResult ? (
              <>
                <span className={`font-semibold ${headingText}`}>Last Hold: {lastResult.record.score}%</span>
                <span className={subtleText}>Upright {lastResult.record.postureHoldPct}%</span>
                <span className={subtleText}>Still {lastResult.record.stillPct}%</span>
              </>
            ) : (
              <span className={subtleText}>
                {ledgerSummary.count} saved stillness session{ledgerSummary.count === 1 ? '' : 's'}
              </span>
            )}
          </div>
          {ledgerSummary.bestScore !== null && (
            <span className={`inline-flex items-center gap-1.5 font-medium shrink-0 ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
              <Award size={13} />
              <span>Best {ledgerSummary.bestScore}%</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
