import React from 'react';
import {
  Crosshair,
  Download,
  Magnet,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  Volume2,
  VolumeX
} from 'lucide-react';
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
import {
  buildEcgIntuitiveCoachingLine,
  computeEcgIntuitiveSummary
} from './ecgIntuitiveCanvas';
import type { GainMmPerMv } from './ecgFluidRender';
import type { CaliperPoint } from '../../../services/ecgStripDsp';

interface EcgIntuitiveBentoProps {
  hasFreshEcg: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  peakCount: number;
  sqiGated: boolean;
  isStale: boolean;
  isRrOnlyStrap: boolean;
  isCameraMode?: boolean;
  qualityLevel: 'GOOD' | 'FAIR' | 'POOR' | 'WARMING_UP' | 'STALE' | 'NO_SIGNAL';
  noiseUv: number;
  liveHr: number | null;
  rrMs: number | null;
  rrIntervalsMs?: ReadonlyArray<number>;
  isFrozen: boolean;
  gain: GainMmPerMv;
  sweepMode: 'ERASE' | 'SCROLL';
  snap: boolean;
  marchOut: boolean;
  caliperA: CaliperPoint | null;
  caliperB: CaliperPoint | null;
  dtMs: number | null;
  caliperRate: number | null;
  frozenRange: { first: number; last: number } | null;
  viewEndT: number;
  clickOn: boolean;
  audioNotice: string | null;
  hasExportData: boolean;
  stripRedrawKey: string;
  templateRedrawKey: string;
  overviewRedrawKey: string;
  stageWrapRef: React.RefObject<HTMLDivElement | null>;
  overviewWrapRef: React.RefObject<HTMLDivElement | null>;
  onDrawStrip: (frame: CanvasDrawContext) => void;
  onDrawTemplate: (frame: CanvasDrawContext) => void;
  onDrawOverview: (frame: CanvasDrawContext) => void;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onSeekOverview: (clientX: number) => void;
  onToggleFreeze: () => void;
  onChangeSweepMode: (m: 'ERASE' | 'SCROLL') => void;
  onChangeGain: (g: GainMmPerMv) => void;
  onToggleSnap: () => void;
  onToggleMarchOut: () => void;
  onClearCalipers: () => void;
  onToggleClick: () => void;
  onExportPng: () => void;
  onDismissAudioNotice: () => void;
  onOpenPulse?: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const EcgIntuitiveBento: React.FC<EcgIntuitiveBentoProps> = ({
  hasFreshEcg,
  isWarmingUp,
  warmupPct: warmupPctNow,
  peakCount: peakCountNow,
  sqiGated,
  isStale,
  isRrOnlyStrap,
  isCameraMode = false,
  qualityLevel,
  noiseUv: noiseUvNow,
  liveHr: liveHrNow,
  rrMs: rrMsNow,
  rrIntervalsMs,
  isFrozen,
  gain,
  sweepMode,
  snap,
  marchOut,
  caliperA,
  caliperB,
  dtMs,
  caliperRate,
  frozenRange,
  viewEndT,
  clickOn,
  audioNotice,
  hasExportData,
  stripRedrawKey,
  templateRedrawKey,
  overviewRedrawKey,
  stageWrapRef,
  overviewWrapRef,
  onDrawStrip,
  onDrawTemplate,
  onDrawOverview,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onSeekOverview,
  onToggleFreeze,
  onChangeSweepMode,
  onChangeGain,
  onToggleSnap,
  onToggleMarchOut,
  onClearCalipers,
  onToggleClick,
  onExportPng,
  onDismissAudioNotice,
  onOpenPulse,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  // The printed numbers turn over together; the trace runs live
  const { warmupPct, peakCount, noiseUv, liveHr, rrMs } = useCalmReadout({
    warmupPct: warmupPctNow,
    peakCount: peakCountNow,
    noiseUv: noiseUvNow,
    liveHr: liveHrNow,
    rrMs: rrMsNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const overviewDragRef = React.useRef(false);

  const summary = useCalmReadout(computeEcgIntuitiveSummary({
    hasFreshEcg,
    isWarmingUp,
    warmupPct,
    sqiGated,
    isStale,
    isFrozen,
    isRrOnlyStrap,
    isCameraMode,
    qualityLevel,
    noiseUv,
    liveHr,
    rrMs,
    rrIntervalsMs
  }));

  const coaching = buildEcgIntuitiveCoachingLine({
    isRrOnlyStrap,
    isCameraMode,
    liveHr,
    isFrozen,
    dtMs,
    caliperRate,
    isStale,
    hasFreshEcg,
    isWarmingUp,
    peakCount,
    sqiGated,
    qualityLevel
  });

  const pillCls =
    summary.statusLabel === 'Clear Trace'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : summary.statusLabel === 'Adjust Strap' || summary.statusLabel === 'Beat-Timing Sensor'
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

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={audioNotice} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              onClick={onToggleFreeze}
              className={isFrozen ? primaryBtnCls : btnCls}
            >
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume Live' : 'Pause & Measure'}
            </button>

            {!isFrozen ? (
              <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
                {(
                  [
                    { id: 'ERASE' as const, label: 'Still Bar' },
                    { id: 'SCROLL' as const, label: 'Scroll' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeSweepMode(opt.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      sweepMode === opt.id
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-teal-800 shadow-xs'
                        : subtleText
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <button type="button" onClick={onToggleSnap} className={snap ? primaryBtnCls : btnCls}>
                  <Magnet size={11} /> Snap to Beats
                </button>
                <button type="button" onClick={onToggleMarchOut} className={marchOut ? primaryBtnCls : btnCls}>
                  <Ruler size={11} /> Repeat Gap
                </button>
                {(caliperA || caliperB) && (
                  <button type="button" onClick={onClearCalipers} className={btnCls}>
                    <RotateCcw size={11} /> Clear
                  </button>
                )}
              </>
            )}
          </>
        }
        controls={
          <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
            {(
              [
                { value: 5 as GainMmPerMv, label: 'Small' },
                { value: 10 as GainMmPerMv, label: 'Normal' },
                { value: 20 as GainMmPerMv, label: 'Big' }
              ] as const
            ).map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChangeGain(opt.value)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  gain === opt.value
                    ? isDarkMode
                      ? 'bg-slate-800 text-teal-300'
                      : 'bg-white text-teal-800 shadow-xs'
                    : subtleText
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleClick} className={clickOn ? primaryBtnCls : btnCls}>
              {clickOn ? <Volume2 size={11} /> : <VolumeX size={11} />}
              {clickOn ? 'Click On' : 'Beat Click'}
            </button>
            <button type="button" onClick={onExportPng} disabled={!hasExportData} className={btnCls}>
              <Download size={11} /> Save Picture
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Single Beat Shape & Clarity */}
        <IntuitiveBentoCard
          title="Single Beat Shape & Clarity"
          caption="Average shape of your last 10 clean heartbeats."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.statusLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className={`w-full h-[196px] sm:h-[212px] rounded-xl border overflow-hidden ${innerSurface}`}>
            <CanvasStage
              themed
              mode="ondemand"
              redrawKey={templateRedrawKey}
              onDraw={onDrawTemplate}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Averaged single heartbeat electrical shape"
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Signal Clarity
              </span>
              <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                {summary.signalClarityPct !== null
                  ? `${summary.signalClarityPct}%`
                  : isWarmingUp
                    ? `${Math.min(4, peakCount)}/4 beats`
                    : summary.statusLabel}
              </span>
            </div>
            <SegmentedReserveBar
              pct={isWarmingUp ? Math.max(8, warmupPct) : summary.signalClarityPct}
              isDarkMode={isDarkMode}
              ariaLabel="Heartbeat trace signal clarity gauge"
            />
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Live Heartbeat Trace + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {isRrOnlyStrap ? (
            <IntuitiveRrOnlyFallbackCard
              featureTitle="Heartbeat Trace"
              isDarkMode={isDarkMode}
              onOpenPulse={onOpenPulse}
            />
          ) : (
            <IntuitiveBentoCard
              title={isFrozen ? 'Paused Strip - Tap Two Points to Measure' : 'Live Heartbeat Trace'}
              caption={
                isFrozen
                  ? 'Drag the timeline bar underneath to look back up to 30 seconds.'
                  : 'Sharp tall spike = heartbeat squeeze; smooth small hill = calm reset.'
              }
              isDarkMode={isDarkMode}
            >
              <div
                ref={stageWrapRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className={`w-full h-[208px] sm:h-[224px] rounded-xl border overflow-hidden ${
                  isFrozen
                    ? 'cursor-crosshair border-amber-500/60 touch-none'
                    : isDarkMode
                      ? 'border-slate-800/90'
                      : 'border-slate-200'
                }`}
              >
                <CanvasStage
                  themed
                  mode={isFrozen ? 'ondemand' : 'continuous'}
                  redrawKey={stripRedrawKey}
                  maxFps={60}
                  onDraw={onDrawStrip}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Live electrical heartbeat trace"
                />
              </div>

              {isFrozen && frozenRange && (
                <div className="flex flex-col gap-1.5 min-w-0 pt-1">
                  <div
                    ref={overviewWrapRef}
                    className={`w-full h-9 rounded-md border overflow-hidden cursor-pointer touch-none ${
                      isDarkMode ? 'border-slate-800' : 'border-slate-300'
                    }`}
                    onPointerDown={e => {
                      overviewDragRef.current = true;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onSeekOverview(e.clientX);
                    }}
                    onPointerMove={e => overviewDragRef.current && onSeekOverview(e.clientX)}
                    onPointerUp={e => {
                      overviewDragRef.current = false;
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                    }}
                  >
                    <CanvasStage
                      themed
                      mode="ondemand"
                      redrawKey={overviewRedrawKey}
                      onDraw={onDrawOverview}
                      isMinimized={isHidden}
                      isPowered={isPowered}
                      ariaLabel="Frozen 30-second heartbeat trace scrubber"
                    />
                  </div>
                  <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${subtleText}`}>
                    <span className="inline-flex items-center gap-1.5">
                      <Crosshair size={12} />
                      {dtMs !== null
                        ? `Time Between: ${Math.round(dtMs)} ms${caliperRate ? ` - Equivalent Pace: ${caliperRate} beats/min` : ''}`
                        : 'Tap two points on the trace to measure time between them.'}
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      -{((frozenRange.last - viewEndT) / 1000).toFixed(1)}s /{' '}
                      {((frozenRange.last - frozenRange.first) / 1000).toFixed(0)}s
                    </span>
                  </div>
                </div>
              )}
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Heart Speed
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {liveHr !== null && liveHr > 0 ? Math.round(liveHr) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>beats/min</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>{summary.paceLabel}</span>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Beat Spacing Steadiness
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {rrMs !== null && rrMs > 0 ? Math.round(rrMs) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>ms between beats</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {summary.rhythmSteadinessPct !== null
                  ? `${summary.rhythmSteadinessPct}% steady spacing`
                  : 'Gathering steady beats'}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
