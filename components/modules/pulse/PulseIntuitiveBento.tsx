import React, { useCallback, useRef } from 'react';
import { Bookmark, Pause, Play, RotateCcw, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';
import { useCoarsePointer } from '../../../hooks/useCoarsePointer';
import { useShownHeartRate } from '../../../hooks/useSettled';
import {
  buildPulseIntuitiveCoachingLine,
  computePulseIntuitiveSummary,
  drawPulseSwingDialCanvas
} from './pulseIntuitiveCanvas';
import type { PulsePlotView, RestingDay } from '../../../services/pulseDsp';

interface PulseIntuitiveBentoProps {
  bpm: number;
  rsa: number;
  cleanPct: number;
  cleanCount: number;
  winLen: number;
  isWarmupReady: boolean;
  isSignalFresh: boolean;
  signalNoisy: boolean;
  isDerivedRr: boolean;
  isFrozen: boolean;
  view: PulsePlotView;
  windowBeats: 30 | 60 | 120;
  pacerRunning: boolean;
  pacerRateBpm: number | null;
  canControlPacer: boolean;
  activeBaselineHr: number | null;
  deltaText: string | null;
  canSaveBaseline: boolean;
  warmupSec: number;
  baselineWindowSec: number;
  warmupProgress: number;
  showWarmupStrip: boolean;
  restingToday: number | null;
  restingPriorAvg: number | null;
  restingTrend: RestingDay[];
  canPersistHardware: boolean;
  isSimulating: boolean;
  audioActive: boolean;
  audioNotice: string | null;
  statusNote: string | null;
  onTogglePacer: () => void;
  onChangeView: (v: PulsePlotView) => void;
  onChangeWindowBeats: (w: 30 | 60 | 120) => void;
  onSaveBaseline: () => void;
  onClearBaseline: () => void;
  onToggleFreeze: () => void;
  onToggleAudio: () => void;
  onDismissAudioNotice: () => void;
  onDrawTachogram: (frame: CanvasDrawContext) => void;
  onPlotPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPlotPointerLeave: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const PulseIntuitiveBento: React.FC<PulseIntuitiveBentoProps> = ({
  bpm: bpmNow,
  rsa: rsaNow,
  cleanPct: cleanPctNow,
  cleanCount: cleanCountNow,
  winLen,
  isWarmupReady,
  isSignalFresh,
  signalNoisy,
  isDerivedRr,
  isFrozen,
  view,
  windowBeats,
  pacerRunning,
  pacerRateBpm,
  canControlPacer,
  activeBaselineHr,
  deltaText,
  canSaveBaseline,
  warmupSec,
  baselineWindowSec,
  warmupProgress,
  showWarmupStrip,
  restingToday,
  restingPriorAvg,
  restingTrend,
  canPersistHardware,
  isSimulating,
  audioActive,
  audioNotice,
  statusNote,
  onTogglePacer,
  onChangeView,
  onChangeWindowBeats,
  onSaveBaseline,
  onClearBaseline,
  onToggleFreeze,
  onToggleAudio,
  onDismissAudioNotice,
  onDrawTachogram,
  onPlotPointerMove,
  onPlotPointerLeave,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  // The printed numbers turn over together; the wave follows every beat
  const { rsa, cleanPct, cleanCount } = useCalmReadout({
    rsa: rsaNow,
    cleanPct: cleanPctNow,
    cleanCount: cleanCountNow
  });
  const bpm = useShownHeartRate(bpmNow) ?? 0;
  const chart = useChartColors();
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const isTouch = useCoarsePointer();

  const summary = useCalmReadout(computePulseIntuitiveSummary({
    bpm,
    rsa,
    cleanPct,
    isWarmupReady,
    isSignalFresh,
    signalNoisy,
    isDerivedRr,
    isFrozen
  }));

  const coaching = buildPulseIntuitiveCoachingLine({
    bpm,
    rsa,
    cleanCount,
    isWarmupReady,
    isSignalFresh,
    signalNoisy,
    isDerivedRr,
    isFrozen,
    pacerRunning
  });

  const dialRef = useRef({
    bpm,
    breathSwingPct: summary.breathSwingPct,
    deltaText,
    isDarkMode,
    isFrozen
  });
  dialRef.current = {
    bpm,
    breathSwingPct: summary.breathSwingPct,
    deltaText,
    isDarkMode,
    isFrozen
  };

  const handleDrawDial = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const d = dialRef.current;
    drawPulseSwingDialCanvas({
      ctx,
      width,
      height,
      bpm: d.bpm,
      breathSwingPct: d.breathSwingPct,
      deltaText: d.deltaText,
      isDarkMode: d.isDarkMode,
      isFrozen: d.isFrozen
    });
  }, []);

  const pillCls =
    summary.statusLabel === 'Deep Swing' || summary.statusLabel === 'Steady Wave'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : summary.statusLabel === 'Adjust Strap'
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

  const noticeText = audioNotice ?? statusNote;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={noticeText} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {canControlPacer && (
              <button data-breath-twin="true" type="button" onClick={onTogglePacer} className={pacerRunning ? btnCls : primaryBtnCls}>
                {pacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={12} />}
                {pacerRunning
                  ? `Stop Guide${pacerRateBpm ? ` (${pacerRateBpm.toFixed(1)}/m)` : ''}`
                  : 'Start 6/min Breath Guide'}
              </button>
            )}
            <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
              {(
                [
                  { id: 'HR' as PulsePlotView, label: 'Heart Rate' },
                  { id: 'RR' as PulsePlotView, label: 'Beat Gap' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeView(opt.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    view === opt.id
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
          </>
        }
        controls={
          <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
            {([30, 60, 120] as const).map(w => (
              <button
                key={w}
                type="button"
                onClick={() => onChangeWindowBeats(w)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  windowBeats === w
                    ? isDarkMode
                      ? 'bg-slate-800 text-teal-300'
                      : 'bg-white text-teal-800 shadow-xs'
                    : subtleText
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={onSaveBaseline}
              disabled={!canSaveBaseline}
              className={activeBaselineHr !== null ? primaryBtnCls : btnCls}
            >
              <Bookmark size={11} />
              {activeBaselineHr !== null ? `Normal: ${Math.round(activeBaselineHr)}` : 'Save Normal'}
            </button>
            {activeBaselineHr !== null && (
              <button type="button" onClick={onClearBaseline} className={btnCls} aria-label="Clear saved normal">
                <RotateCcw size={11} />
              </button>
            )}
            <button type="button" onClick={onToggleFreeze} className={btnCls}>
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume' : 'Pause'}
            </button>
            <button type="button" onClick={onToggleAudio} className={audioActive ? primaryBtnCls : btnCls}>
              {audioActive ? <Volume2 size={11} /> : <VolumeX size={11} />}
              Sound
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Breath-to-Pulse Swing */}
        <IntuitiveBentoCard
          title="Breath-to-Pulse Swing"
          caption="A smooth wave shows your heart rising on inhale and softening on exhale."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.statusLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[196px] sm:h-[212px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Live heart rate and breathing swing dial"
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Breath Swing Depth
              </span>
              <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                {summary.breathSwingPct !== null ? `${summary.breathSwingPct}%` : summary.statusLabel}
              </span>
            </div>
            <SegmentedReserveBar pct={summary.breathSwingPct} isDarkMode={isDarkMode} ariaLabel="Breath swing depth gauge" />

            {showWarmupStrip && (
              <div className="space-y-1 pt-1">
                <div className={`flex items-center justify-between text-[10px] ${subtleText}`}>
                  <span>Settling 30s normal</span>
                  <span className="font-mono tabular-nums">
                    {warmupSec} / {baselineWindowSec}s
                  </span>
                </div>
                <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full transition-[width] duration-500 ${isDarkMode ? 'bg-teal-400' : 'bg-teal-600'}`}
                    style={{ width: `${Math.max(4, Math.round(warmupProgress * 100))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Live Beat-by-Beat Pulse Wave + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title="Live Beat-by-Beat Pulse Wave"
            caption={`${isTouch ? 'Touch' : 'Hover'} anywhere on the wave to inspect individual heartbeats.`}
            rightHeader={
              <span className={`text-[10px] tabular-nums whitespace-nowrap ${subtleText}`}>
                {isFrozen ? 'Paused' : `${windowBeats} beats`}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            <div
              className={`w-full h-[196px] sm:h-[212px] rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
              onPointerDown={onPlotPointerMove}
              onPointerMove={onPlotPointerMove}
              onPointerLeave={onPlotPointerLeave}
            >
              <CanvasStage
                themed
                mode="continuous"
                maxFps={60}
                onDraw={onDrawTachogram}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Live beat-by-beat pulse wave"
              />
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Resting Floor
                </span>
                {restingTrend.length >= 2 && (() => {
                  const hrs = restingTrend.map(d => d.hr);
                  const minH = Math.min(...hrs);
                  const spanH = Math.max(2, Math.max(...hrs) - minH);
                  const poly = restingTrend
                    .map((d, i) => {
                      const x = (i / Math.max(1, restingTrend.length - 1)) * 64 + 2;
                      const y = 16 - ((d.hr - minH) / spanH) * 14;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <svg width={68} height={18} viewBox="0 0 68 18" aria-label="Recent resting heart rate trend">
                      <polyline
                        fill="none"
                        stroke={chart.heart}
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={poly}
                      />
                    </svg>
                  );
                })()}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {restingToday !== null ? restingToday.toFixed(1) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>bpm</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {!canPersistHardware
                  ? isSimulating
                    ? 'Saves automatically on real heart strap'
                    : 'Connect strap to save daily floor'
                  : restingPriorAvg !== null
                    ? `7-day avg: ${restingPriorAvg.toFixed(1)} bpm`
                    : 'Records after 30 calm seconds'}
              </span>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Breath Rise &amp; Fall
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {isWarmupReady && !isDerivedRr && rsa > 0 ? rsa.toFixed(1) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>bpm swing</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {winLen > 0 ? `${Math.round(cleanPct)}% clean beats` : 'Waiting for beats'}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
