import React, { useCallback, useRef, useState } from 'react';
import { Bookmark, Pause, Play, RotateCcw, Square, Volume2, VolumeX, Wind } from 'lucide-react';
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
import type { AlternansEffectiveVerdict } from '../../../services/alternansDsp';
import { describeQtSteadiness } from '../../../services/qtSteadiness';
import type { QtviMetrics } from '../../../types';
import {
  computeAlternansSteadinessSummary,
  drawBeatSteadinessDialCanvas,
  drawIntuitiveEvenOddWavesCanvas,
  drawIntuitiveSteadinessTrendCanvas
} from './alternansIntuitiveCanvas';

type IntuitiveAlternansTab = 'WAVES' | 'TREND';

interface AlternansIntuitiveBentoProps {
  gateOpen: boolean;
  sourceMode: string;
  phase: string;
  sqiGated: boolean;
  isStale: boolean;
  cleanTracking: boolean;
  deltaUv: number;
  noiseUv: number;
  tAmpUv: number;
  verdict: AlternansEffectiveVerdict;
  heldBeats: number;
  progress: number;
  validBeats: number;
  respAliasingAtRisk: boolean;
  respBpm?: number;
  isSimulating: boolean;
  hasTemplates: boolean;
  times: ArrayLike<number>;
  evenVals: ArrayLike<number>;
  oddVals: ArrayLike<number>;
  winIndices: ReadonlyArray<number>;
  trendPoints: ReadonlyArray<{ ageSec: number; deltaUv: number; noiseUv: number; tAmpUv: number }>;
  /** QT from beat to beat, or null while the trace is paused or noisy. */
  qtSteadiness: QtviMetrics | null;
  hasActiveBaseline: boolean;
  baselineDeltaUv: number | null;
  linkedPacerRunning: boolean;
  linkedRateBpm: number | null;
  hasPacerControl: boolean;
  audioActive: boolean;
  isFrozen: boolean;
  statusNotice: string | null;
  onStartCalmBreath: () => void;
  onStopLinkedPacer: () => void;
  onSaveBaseline: () => void;
  onClearBaseline: () => void;
  onToggleFreeze: () => void;
  onToggleAudio: () => void;
  onDismissNotice: () => void;
  onOpenPulse?: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const AlternansIntuitiveBento: React.FC<AlternansIntuitiveBentoProps> = ({
  gateOpen,
  sourceMode,
  phase,
  sqiGated,
  isStale,
  cleanTracking,
  deltaUv,
  noiseUv,
  tAmpUv,
  verdict,
  heldBeats,
  progress,
  validBeats,
  respAliasingAtRisk,
  respBpm,
  isSimulating,
  hasTemplates,
  times,
  evenVals,
  oddVals,
  winIndices,
  trendPoints,
  qtSteadiness,
  hasActiveBaseline,
  baselineDeltaUv,
  linkedPacerRunning,
  linkedRateBpm,
  hasPacerControl,
  audioActive,
  isFrozen,
  statusNotice,
  onStartCalmBreath,
  onStopLinkedPacer,
  onSaveBaseline,
  onClearBaseline,
  onToggleFreeze,
  onToggleAudio,
  onDismissNotice,
  onOpenPulse,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [tab, setTab] = useState<IntuitiveAlternansTab>('WAVES');
  const trendHoverXRef = useRef<number | null>(null);

  const summary = useCalmReadout(computeAlternansSteadinessSummary({
    gateOpen,
    sourceMode,
    phase,
    sqiGated,
    isStale,
    cleanTracking,
    deltaUv,
    noiseUv,
    tAmpUv,
    verdict,
    heldBeats,
    progress,
    validBeats,
    respAliasingAtRisk,
    respBpm,
    isSimulating
  }));

  const drawRef = useRef({
    steadinessPct: summary.steadinessPct,
    tone: summary.tierTone,
    progress,
    validBeats,
    hasTemplates,
    times,
    evenVals,
    oddVals,
    winIndices,
    trendPoints,
    isDarkMode,
    isFrozen
  });
  drawRef.current = {
    steadinessPct: summary.steadinessPct,
    tone: summary.tierTone,
    progress,
    validBeats,
    hasTemplates,
    times,
    evenVals,
    oddVals,
    winIndices,
    trendPoints,
    isDarkMode,
    isFrozen
  };

  const handleDrawDial = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawBeatSteadinessDialCanvas({
      ctx,
      width,
      height,
      elapsed,
      steadinessPct: d.steadinessPct,
      tone: d.tone,
      progress: d.progress,
      isDarkMode: d.isDarkMode,
      isFrozen: d.isFrozen
    });
  }, []);

  const handleDrawStage = useCallback(
    ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
      const d = drawRef.current;
      if (tab === 'WAVES') {
        drawIntuitiveEvenOddWavesCanvas({
          ctx,
          width,
          height,
          elapsed,
          times: d.times,
          evenVals: d.evenVals,
          oddVals: d.oddVals,
          winIndices: d.winIndices,
          hasTemplates: d.hasTemplates,
          progress: d.progress,
          validBeats: d.validBeats,
          tone: d.tone,
          isDarkMode: d.isDarkMode,
          isFrozen: d.isFrozen
        });
      } else {
        drawIntuitiveSteadinessTrendCanvas({
          ctx,
          width,
          height,
          points: d.trendPoints,
          hoverX: trendHoverXRef.current,
          isDarkMode: d.isDarkMode
        });
      }
    },
    [tab]
  );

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

  const isRrOnlyStrap = !gateOpen && sourceMode === 'BLE_HRM_RR_ONLY';

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={statusNotice} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={{ tone: summary.tierTone, text: summary.statusLine }}
        primary={
          hasPacerControl || linkedPacerRunning ? (
            <button data-breath-twin="true"
              type="button"
              onClick={linkedPacerRunning ? onStopLinkedPacer : onStartCalmBreath}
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
            <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
              {(
                [
                  { id: 'WAVES' as const, label: 'Overlapped Beats' },
                  { id: 'TREND' as const, label: '6-Min Steadiness' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTab(opt.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    tab === opt.id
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

            {gateOpen && (
              <>
                <button
                  type="button"
                  onClick={onSaveBaseline}
                  disabled={!cleanTracking}
                  className={hasActiveBaseline ? primaryBtnCls : btnCls}
                >
                  <Bookmark size={11} />
                  {hasActiveBaseline ? 'Update Calm Ref' : 'Save Calm Reference'}
                </button>
                {hasActiveBaseline && (
                  <button type="button" onClick={onClearBaseline} className={btnCls} aria-label="Clear calm reference">
                    <RotateCcw size={11} />
                  </button>
                )}
              </>
            )}
          </>
        }
        utilities={
          <>
            {gateOpen && (
              <button type="button" onClick={onToggleFreeze} className={btnCls}>
                {isFrozen ? <Play size={11} /> : <Pause size={11} />}
                {isFrozen ? 'Resume' : 'Pause'}
              </button>
            )}
            <button type="button" onClick={onToggleAudio} className={audioActive ? primaryBtnCls : btnCls}>
              {audioActive ? <Volume2 size={11} /> : <VolumeX size={11} />}
              Tone
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Concentric Twin-Ring Harmony Dial */}
        <IntuitiveBentoCard
          title="Even vs. Odd Beat Match"
          caption="Twin rings align tightly when every beat recharges the same way."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.tierLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[204px] sm:h-[220px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Even versus odd heartbeat match harmony dial"
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Beat Steadiness
              </span>
              <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                {summary.steadinessPct !== null
                  ? `${summary.steadinessPct}%`
                  : phase === 'ACQUIRING'
                    ? `${Math.round(progress * 100)}%`
                    : summary.tierLabel}
              </span>
            </div>
            <SegmentedReserveBar
              pct={summary.steadinessPct !== null ? summary.steadinessPct : phase === 'ACQUIRING' ? Math.round(progress * 100) : null}
              isDarkMode={isDarkMode}
              ariaLabel="Even-odd beat steadiness gauge"
            />
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Twin Recovery Wave Overlay / 6-Min Steadiness + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {isRrOnlyStrap ? (
            <IntuitiveRrOnlyFallbackCard
              featureTitle="Beat Steadiness"
              isDarkMode={isDarkMode}
              onOpenPulse={onOpenPulse}
            />
          ) : (
            <IntuitiveBentoCard
              title={tab === 'WAVES' ? 'Twin Recovery Wave Overlay' : '6-Min Steadiness'}
              caption={
                tab === 'WAVES'
                  ? 'Even beats and odd beats overlapped - tighter overlap means calmer recovery.'
                  : 'Higher readings in the shaded steady zone mean steadier beat-to-beat recovery.'
              }
              isDarkMode={isDarkMode}
            >
              <div
                className={`w-full h-[200px] sm:h-[216px] rounded-xl border overflow-hidden ${tab === 'TREND' ? 'cursor-crosshair' : ''} ${innerSurface}`}
                onPointerMove={
                  tab === 'TREND'
                    ? e => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        trendHoverXRef.current = e.clientX - rect.left;
                      }
                    : undefined
                }
                onPointerLeave={
                  tab === 'TREND'
                    ? () => {
                        trendHoverXRef.current = null;
                      }
                    : undefined
                }
              >
                <CanvasStage
                  themed
                  mode="continuous"
                  maxFps={60}
                  onDraw={handleDrawStage}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    tab === 'WAVES'
                      ? 'Overlapping even and odd heartbeat recovery waves'
                      : 'Six-minute heartbeat steadiness trend'
                  }
                />
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Every-Other-Beat Match
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {summary.steadinessPct !== null ? `${summary.steadinessPct}%` : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>identical</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {hasActiveBaseline && baselineDeltaUv !== null
                  ? Math.abs(baselineDeltaUv) <= 5
                    ? 'Matches your saved calm reference'
                    : 'Shifted gently from saved calm reference'
                  : gateOpen
                    ? phase === 'ACQUIRING'
                      ? `Warming up: ${validBeats}/64 beats`
                      : `${validBeats} clean beats compared`
                    : 'Waiting for chest strap wave'}
              </span>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Recharge Timing Rhythm
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {cleanTracking && qtSteadiness && qtSteadiness.qtMeanMs > 0 ? Math.round(qtSteadiness.qtMeanMs) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>ms</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {describeQtSteadiness(cleanTracking ? qtSteadiness : null, true).text}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
