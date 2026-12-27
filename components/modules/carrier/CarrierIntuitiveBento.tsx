import React, { useCallback, useRef } from 'react';
import { Bookmark, Headphones, Pause, Play, RotateCcw, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveRrOnlyFallbackCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  computeCarrierIntuitiveSummary,
  drawCarrierClarityDialCanvas,
  formatCarrierDuration
} from './carrierIntuitiveCanvas';

interface CarrierIntuitiveBentoProps {
  opState: string;
  sourceMode: string;
  envelopeReady: boolean;
  edrReady: boolean;
  isStale: boolean;
  isSqiGated: boolean;
  integrity: number;
  edrBpm: number;
  modIndex: number;
  rsaCoupling: number;
  streakSec: number;
  cleanBeatCount: number;
  minEnvelopeBeats: number;
  minEdrBeats: number;
  spanSec: number;
  minEdrSpanSec: number;
  deltaMv: number | null;
  hasActiveAnchor: boolean;
  canAnchor: boolean;
  showCorridor: boolean;
  showEdr: boolean;
  isFrozen: boolean;
  linkedPacerRunning: boolean;
  linkedRateBpm: number | null;
  canStartCentralPacer: boolean;
  showAudioDrawer: boolean;
  carrierToneOn: boolean;
  lockChimeOn: boolean;
  noticeText: string | null;
  onToggleCentralPacer: () => void;
  onToggleCorridor: () => void;
  onToggleEdr: () => void;
  onToggleAnchor: () => void;
  onClearAnchor: () => void;
  onToggleFreeze: () => void;
  onToggleAudioDrawer: () => void;
  onToggleCarrierTone: () => void;
  onToggleLockChime: () => void;
  onSilenceAllAudio: () => void;
  onDismissNotice: () => void;
  onDrawEnvelope: (frame: CanvasDrawContext) => void;
  onEnvPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onEnvPointerLeave: () => void;
  onOpenPulse?: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const CarrierIntuitiveBento: React.FC<CarrierIntuitiveBentoProps> = ({
  opState,
  sourceMode,
  envelopeReady,
  edrReady,
  isStale,
  isSqiGated,
  integrity: integrityNow,
  edrBpm: edrBpmNow,
  modIndex: modIndexNow,
  rsaCoupling: rsaCouplingNow,
  streakSec: streakSecNow,
  cleanBeatCount: cleanBeatCountNow,
  minEnvelopeBeats,
  minEdrBeats,
  spanSec: spanSecNow,
  minEdrSpanSec,
  deltaMv,
  hasActiveAnchor,
  canAnchor,
  showCorridor,
  showEdr,
  isFrozen,
  linkedPacerRunning,
  linkedRateBpm,
  canStartCentralPacer,
  showAudioDrawer,
  carrierToneOn,
  lockChimeOn,
  noticeText,
  onToggleCentralPacer,
  onToggleCorridor,
  onToggleEdr,
  onToggleAnchor,
  onClearAnchor,
  onToggleFreeze,
  onToggleAudioDrawer,
  onToggleCarrierTone,
  onToggleLockChime,
  onSilenceAllAudio,
  onDismissNotice,
  onDrawEnvelope,
  onEnvPointerMove,
  onEnvPointerLeave,
  onOpenPulse,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  // The printed numbers turn over together; the wave follows every beat
  const { integrity, edrBpm, modIndex, rsaCoupling, streakSec, cleanBeatCount, spanSec } = useCalmReadout({
    integrity: integrityNow,
    edrBpm: edrBpmNow,
    modIndex: modIndexNow,
    rsaCoupling: rsaCouplingNow,
    streakSec: streakSecNow,
    cleanBeatCount: cleanBeatCountNow,
    spanSec: spanSecNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const summary = useCalmReadout(computeCarrierIntuitiveSummary({
    opState,
    envelopeReady,
    edrReady,
    isStale,
    isSqiGated,
    integrity,
    edrBpm,
    cleanBeatCount,
    minEnvelopeBeats,
    minEdrBeats,
    spanSec,
    minEdrSpanSec,
    deltaMv
  }));

  const dialRef = useRef({
    clarityPct: summary.clarityPct,
    isDarkMode,
    isFrozen
  });
  dialRef.current = {
    clarityPct: summary.clarityPct,
    isDarkMode,
    isFrozen
  };

  const handleDrawDial = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const d = dialRef.current;
    drawCarrierClarityDialCanvas({
      ctx,
      width,
      height,
      elapsed,
      clarityPct: d.clarityPct,
      atGoal: instrumentJourney.isAtGoal('carrier'),
      isDarkMode: d.isDarkMode,
      isFrozen: d.isFrozen
    });
  }, []);

  const pillCls =
    summary.tierTone === 'teal'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : summary.tierTone === 'amber'
        ? isDarkMode
          ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
          : 'border-amber-300 bg-amber-50 text-amber-800'
        : isDarkMode
          ? 'border-sky-500/40 bg-sky-950/30 text-sky-300'
          : 'border-sky-300 bg-sky-50 text-sky-800';

  const btnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;

  const primaryBtnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-teal-500/60 bg-teal-950/60 text-teal-200 hover:border-teal-400 hover:bg-teal-900/60'
      : 'border-teal-600/60 bg-teal-600 text-white hover:bg-teal-700'
  }`;

  const isRrOnlyStrap = opState === 'NO_ECG' || sourceMode === 'RR_ONLY_UNSUPPORTED';
  const activeSoundCount = (carrierToneOn ? 1 : 0) + (lockChimeOn ? 1 : 0);

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={noticeText} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={{ tone: summary.tierTone, text: summary.statusLine }}
        primary={
          canStartCentralPacer || linkedPacerRunning ? (
            <button data-breath-twin="true"
              type="button"
              onClick={onToggleCentralPacer}
              className={linkedPacerRunning ? btnCls : primaryBtnCls}
            >
              {linkedPacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={12} />}
              {linkedPacerRunning
                ? `Stop Guide${linkedRateBpm ? ` (${linkedRateBpm.toFixed(1)}/m)` : ''}`
                : 'Start 6/min Breath Guide'}
            </button>
          ) : undefined
        }
        controls={
          <>
            <button type="button" onClick={onToggleCorridor} className={showCorridor ? primaryBtnCls : btnCls}>
              Normal Range
            </button>
            <button type="button" onClick={onToggleEdr} className={showEdr ? primaryBtnCls : btnCls}>
              Breath Wave
            </button>
            <button
              type="button"
              onClick={onToggleAnchor}
              disabled={!canAnchor && !hasActiveAnchor}
              className={hasActiveAnchor ? primaryBtnCls : btnCls}
            >
              <Bookmark size={11} />
              {hasActiveAnchor ? 'Normal Saved' : 'Mark Normal'}
            </button>
            {hasActiveAnchor && (
              <button type="button" onClick={onClearAnchor} className={btnCls} aria-label="Clear saved normal">
                <RotateCcw size={11} />
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleFreeze} className={btnCls}>
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={onToggleAudioDrawer}
              className={activeSoundCount > 0 || showAudioDrawer ? primaryBtnCls : btnCls}
            >
              <Headphones size={11} />
              {activeSoundCount > 0 ? `Sounds (${activeSoundCount})` : 'Sounds'}
            </button>
          </>
        }
      />

      {showAudioDrawer && (
        <div
          className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2.5 ${
            isDarkMode ? 'border-slate-800 bg-slate-950/75' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onToggleCarrierTone} className={carrierToneOn ? primaryBtnCls : btnCls}>
              {carrierToneOn ? <Volume2 size={11} /> : <VolumeX size={11} />}
              Calm Breath Hum
            </button>
            <button type="button" onClick={onToggleLockChime} className={lockChimeOn ? primaryBtnCls : btnCls}>
              {lockChimeOn ? <Volume2 size={11} /> : <VolumeX size={11} />}
              Clear Contact Chime
            </button>
          </div>
          {activeSoundCount > 0 && (
            <button type="button" onClick={onSilenceAllAudio} className={btnCls}>
              Silence All
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Breath-in-Beat Clarity */}
        <IntuitiveBentoCard
          title="Breath-in-Beat Clarity"
          caption="Steady contact lets your breathing swell shine clearly in every beat."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.tierLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[200px] sm:h-[216px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Breath-in-beat signal clarity dial"
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Envelope Clarity
              </span>
              <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                {summary.clarityPct !== null ? `${summary.clarityPct}%` : summary.tierLabel}
              </span>
            </div>
            <SegmentedReserveBar showsJourney pct={summary.clarityPct} isDarkMode={isDarkMode} ariaLabel="Envelope clarity gauge" />
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Heartbeat Peaks & Breath Wave + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {isRrOnlyStrap ? (
            <IntuitiveRrOnlyFallbackCard
              featureTitle="Breath Envelope"
              isDarkMode={isDarkMode}
              onOpenPulse={onOpenPulse}
            />
          ) : (
            <IntuitiveBentoCard
              title="Heartbeat Peaks & Breath Wave"
              caption="Gentle rising and falling wave shows each breath riding on your heartbeat."
              isDarkMode={isDarkMode}
            >
              <div
                className={`w-full h-[200px] sm:h-[216px] rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
                onPointerMove={onEnvPointerMove}
                onPointerLeave={onEnvPointerLeave}
              >
                <CanvasStage
                  themed
                  mode="continuous"
                  maxFps={60}
                  onDraw={onDrawEnvelope}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Live heartbeat peaks and breathing wave"
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Detected Breath Pace
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {edrReady && !isStale && edrBpm > 0 ? edrBpm.toFixed(1) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>breaths/min</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {envelopeReady && !isStale
                  ? `Swell depth: ${Math.round(Math.max(0, modIndex) * 100)}%`
                  : 'Gathering calm breaths'}
              </span>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Breath-Heart Sync
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {edrReady && !isStale && Number.isFinite(rsaCoupling)
                    ? `${Math.round(Math.max(0, Math.min(1, rsaCoupling)) * 100)}%`
                    : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>synced</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                Clean streak: {formatCarrierDuration(streakSec)}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
