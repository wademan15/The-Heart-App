import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Bookmark, Pause, Play, PlusCircle, RotateCcw, Square, Trash2, Volume2, VolumeX, Wind } from 'lucide-react';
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
import { useChartColors } from '../../../hooks/useChartColors';
import { useCoarsePointer } from '../../../hooks/useCoarsePointer';
import {
  computeDailyBodyClockSummary,
  computeStrataPuritySummary,
  drawDailyBodyClockDialCanvas,
  drawDailyCalmCurveCanvas,
  drawIntuitiveFourLayerWavesCanvas,
  drawStrataPurityDialCanvas,
  formatClockHour12,
  formatStrataDuration
} from './strataIntuitiveCanvas';
import {
  ChronobiologyEpoch,
  clearChronobiologyEpochs,
  fitMultiHarmonicCosinor,
  generateSynthetic24hDataset,
  loadChronobiologyEpochs,
  loadContextTags,
  epochFromMetrics,
  saveChronobiologyEpoch,
  saveContextTags
} from '../../../services/chronobiologyStore';
import type { StrataShares, StratumKey } from '../../../services/strataDsp';
import type { DiagnosticsMetrics, ThermalContextTag } from '../../../types';

type SuiteTab = 'HAAR' | 'CHRONO_24H';
type Focus = 'ALL' | StratumKey;

interface StrataIntuitiveBentoProps {
  suiteTab: SuiteTab;
  onChangeSuiteTab: (t: SuiteTab) => void;
  sourceMode: string;
  hasLiveSignal: boolean;
  isWarmingUp: boolean;
  warmupProgress: number;
  sqiGated: boolean;
  isStale: boolean;
  shares: StrataShares | null;
  emgIndex: number;
  cleanStreakSec: number;
  reconRef: React.RefObject<Record<StratumKey, Float32Array> | null>;
  focus: Focus;
  onChangeFocus: (f: Focus) => void;
  hasActiveBaseline: boolean;
  baselineQrsDeltaPct: number | null;
  linkedPacerRunning: boolean;
  linkedRateBpm: number | null;
  hasPacerControl: boolean;
  frozen: boolean;
  audioActive: boolean;
  statusNotice: string | null;
  diagnostics?: DiagnosticsMetrics;
  isConnected?: boolean;
  isSimulating?: boolean;
  onStartCalmPacer: () => void;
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

const CONTEXT_OPTIONS: { id: ThermalContextTag; label: string }[] = [
  { id: 'NEUTRAL', label: 'Normal' },
  { id: 'SAUNA_HEAT', label: 'Warm / Sauna' },
  { id: 'COLD_EXPOSURE', label: 'Cold' }
];

export const StrataIntuitiveBento: React.FC<StrataIntuitiveBentoProps> = ({
  suiteTab,
  onChangeSuiteTab,
  sourceMode,
  hasLiveSignal,
  isWarmingUp,
  warmupProgress,
  sqiGated,
  isStale,
  shares,
  emgIndex,
  cleanStreakSec: cleanStreakSecNow,
  reconRef,
  focus,
  onChangeFocus,
  hasActiveBaseline,
  baselineQrsDeltaPct: baselineQrsDeltaPctNow,
  linkedPacerRunning,
  linkedRateBpm,
  hasPacerControl,
  frozen,
  audioActive,
  statusNotice,
  diagnostics,
  isConnected,
  isSimulating,
  onStartCalmPacer,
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
  // The printed numbers turn over together; the four waves follow every beat
  const { cleanStreakSec, baselineQrsDeltaPct } = useCalmReadout({
    cleanStreakSec: cleanStreakSecNow,
    baselineQrsDeltaPct: baselineQrsDeltaPctNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const chart = useChartColors();
  const isTouch = useCoarsePointer();

  // Daily Body Clock state
  const [clockSource, setClockSource] = useState<'SAMPLE' | 'LOCAL'>('SAMPLE');
  const [localEpochs, setLocalEpochs] = useState<ChronobiologyEpoch[]>(() => loadChronobiologyEpochs());
  const [thermalTag, setThermalTag] = useState<ThermalContextTag>(() => loadContextTags().thermalContext);
  const [showLogHistory, setShowLogHistory] = useState(false);
  const clockHoverXRef = useRef<number | null>(null);

  const puritySummary = useCalmReadout(computeStrataPuritySummary({
    sourceMode,
    hasLiveSignal,
    isWarmingUp,
    warmupProgress,
    sqiGated,
    isStale,
    shares,
    emgIndex
  }));

  const activeEpochs = useMemo(
    () => (clockSource === 'SAMPLE' ? generateSynthetic24hDataset('NORMAL_CIRCADIAN') : localEpochs),
    [clockSource, localEpochs]
  );
  const cosinor = useMemo(() => fitMultiHarmonicCosinor(activeEpochs, e => e.rmssdMs), [activeEpochs]);
  const clockSummary = useMemo(
    () =>
      computeDailyBodyClockSummary({
        ready: cosinor.ready,
        rSquared: cosinor.rSquared,
        amplitude24h: cosinor.amplitude24h,
        acrophase24hHours: cosinor.acrophase24hHours,
        circadianStatus: cosinor.circadianStatus,
        epochCount: activeEpochs.length
      }),
    [cosinor, activeEpochs.length]
  );

  const liveBpm = typeof diagnostics?.meanHr === 'number' && Number.isFinite(diagnostics.meanHr) ? diagnostics.meanHr : 0;
  const liveRmssd = typeof diagnostics?.rmssd === 'number' && Number.isFinite(diagnostics.rmssd) ? diagnostics.rmssd : 0;
  const canLogCheckIn = Boolean(isConnected) && !isSimulating && liveBpm > 0 && liveRmssd > 0;

  const handleLogCheckIn = useCallback(() => {
    if (!canLogCheckIn || !diagnostics) return;
    const saved = saveChronobiologyEpoch(epochFromMetrics(diagnostics, thermalTag));
    setLocalEpochs(saved);
    setClockSource('LOCAL');
  }, [canLogCheckIn, diagnostics, thermalTag]);

  const handleThermalChange = (next: ThermalContextTag) => {
    setThermalTag(next);
    const cur = loadContextTags();
    saveContextTags({ ...cur, thermalContext: next });
  };

  const drawRef = useRef({
    purityPct: puritySummary.heartbeatPurityPct,
    warmupProgress,
    isWarmingUp,
    focus,
    dailyRhythmPct: clockSummary.dailyRhythmPct,
    peakHour: cosinor.acrophase24hHours,
    curve: cosinor.fittedCurve,
    isDarkMode
  });
  drawRef.current = {
    purityPct: puritySummary.heartbeatPurityPct,
    warmupProgress,
    isWarmingUp,
    focus,
    dailyRhythmPct: clockSummary.dailyRhythmPct,
    peakHour: cosinor.acrophase24hHours,
    curve: cosinor.fittedCurve,
    isDarkMode
  };

  const handleDrawPurityDial = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawStrataPurityDialCanvas({
      ctx,
      width,
      height,
      elapsed,
      purityPct: d.purityPct,
      warmupProgress: d.warmupProgress,
      isWarmingUp: d.isWarmingUp,
      isDarkMode: d.isDarkMode
    });
  }, []);

  const handleDrawWaves = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawIntuitiveFourLayerWavesCanvas({
      ctx,
      width,
      height,
      recon: reconRef.current,
      focus: d.focus,
      isDarkMode: d.isDarkMode
    });
  }, [reconRef]);

  const handleDrawClockDial = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawDailyBodyClockDialCanvas({
      ctx,
      width,
      height,
      dailyRhythmPct: d.dailyRhythmPct,
      peakHour: d.peakHour,
      isDarkMode: d.isDarkMode
    });
  }, []);

  const handleDrawCalmCurve = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawDailyCalmCurveCanvas({
      ctx,
      width,
      height,
      curve: d.curve,
      hoverX: clockHoverXRef.current,
      isDarkMode: d.isDarkMode
    });
  }, []);

  const activePillTone = suiteTab === 'HAAR' ? puritySummary.tierTone : clockSummary.tierTone;
  const pillCls =
    activePillTone === 'teal'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : activePillTone === 'amber'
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

  const primaryBtnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'border-teal-500/60 bg-teal-950/60 text-teal-200 hover:border-teal-400 hover:bg-teal-900/60'
      : 'border-teal-600/60 bg-teal-600 text-white hover:bg-teal-700'
  }`;

  const isRrOnlyStrap = sourceMode === 'BLE_HRM_RR_ONLY';

  const eqRows: { key: StratumKey; label: string; color: string; pctVal: number }[] = [
    { key: 'QRS', label: 'Sharp Heart Spark', color: chart.heart, pctVal: shares ? Math.round(shares.QRS * 100) : 0 },
    { key: 'SLOPE', label: 'Smooth Recovery Wave', color: chart.heartSoft, pctVal: shares ? Math.round(shares.SLOPE * 100) : 0 },
    { key: 'SLOW', label: 'Slow Breathing Tide', color: chart.breath, pctVal: shares ? Math.round(shares.SLOW * 100) : 0 },
    { key: 'SURFACE', label: 'Chest Muscle Static', color: chart.neutral, pctVal: shares ? Math.round(shares.SURFACE * 100) : 0 }
  ];

  const viewSwitcher = (
    <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
      {(
        [
          { id: 'HAAR' as SuiteTab, label: 'Signal Layers' },
          { id: 'CHRONO_24H' as SuiteTab, label: 'Daily Body Clock' }
        ] as const
      ).map(opt => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onChangeSuiteTab(opt.id)}
          className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
            suiteTab === opt.id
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
  );

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={statusNotice} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      {suiteTab === 'HAAR' ? (
        <>
          <IntuitiveCommandBar
            isDarkMode={isDarkMode}
            coaching={{ tone: puritySummary.tierTone, text: puritySummary.statusLine }}
            primary={
              <>
                {(hasPacerControl || linkedPacerRunning) && (
                  <button data-breath-twin="true"
                    type="button"
                    onClick={linkedPacerRunning ? onStopLinkedPacer : onStartCalmPacer}
                    className={linkedPacerRunning ? btnCls : primaryBtnCls}
                  >
                    {linkedPacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={12} />}
                    {linkedPacerRunning
                      ? `Stop Guide${linkedRateBpm ? ` (${linkedRateBpm.toFixed(1)}/m)` : ''}`
                      : 'Start 6/min Breath Guide'}
                  </button>
                )}
                {viewSwitcher}
              </>
            }
            controls={
              <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
                {(
                  [
                    { id: 'ALL' as Focus, label: 'All Layers' },
                    { id: 'QRS' as Focus, label: 'Heart Spark' },
                    { id: 'SLOPE' as Focus, label: 'Recovery' },
                    { id: 'SLOW' as Focus, label: 'Breath Tide' },
                    { id: 'SURFACE' as Focus, label: 'Muscle Static' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeFocus(opt.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      focus === opt.id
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
                <button
                  type="button"
                  onClick={onSaveBaseline}
                  disabled={!hasLiveSignal || isWarmingUp}
                  className={hasActiveBaseline ? primaryBtnCls : btnCls}
                >
                  <Bookmark size={11} />
                  {hasActiveBaseline ? 'Update Baseline' : 'Save Baseline'}
                </button>
                {hasActiveBaseline && (
                  <button type="button" onClick={onClearBaseline} className={btnCls} aria-label="Clear baseline">
                    <RotateCcw size={11} />
                  </button>
                )}
                <button type="button" onClick={onToggleFreeze} className={btnCls}>
                  {frozen ? <Play size={11} /> : <Pause size={11} />}
                  {frozen ? 'Resume' : 'Pause'}
                </button>
                <button type="button" onClick={onToggleAudio} className={audioActive ? primaryBtnCls : btnCls}>
                  {audioActive ? <Volume2 size={11} /> : <VolumeX size={11} />}
                  Hum
                </button>
              </>
            }
          />

          <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
            {/* Left Hero Card: Signal Purity Equalizer */}
            <IntuitiveBentoCard
              title="Signal Purity Equalizer"
              caption="Strong heart spark with thin muscle static means a crystal-clear heartbeat."
              rightHeader={
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
                  {puritySummary.tierLabel}
                </span>
              }
              isDarkMode={isDarkMode}
              className="justify-between"
            >
              <div className="flex flex-col gap-3">
                <div className="w-full h-[132px]">
                  <CanvasStage
                    themed
                    mode="continuous"
                    maxFps={60}
                    onDraw={handleDrawPurityDial}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Signal purity percentage dial"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  {eqRows.map(row => {
                    const active = focus === 'ALL' || focus === row.key;
                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => onChangeFocus(focus === row.key ? 'ALL' : row.key)}
                        className={`flex flex-col gap-1 text-left transition-opacity ${active ? 'opacity-100' : 'opacity-45'}`}
                      >
                        <div className="flex items-center justify-between text-[10px]">
                          <span className={subtleText}>{row.label}</span>
                          <span className={`font-mono tabular-nums ${headingText}`}>{row.pctVal}%</span>
                        </div>
                        <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                          <div
                            className="h-full rounded-full transition-[width] duration-300"
                            style={{ width: `${row.pctVal}%`, backgroundColor: row.color }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`pt-3 mt-2 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                <SegmentedReserveBar
                  pct={puritySummary.heartbeatPurityPct}
                  isDarkMode={isDarkMode}
                  ariaLabel="Heartbeat layer purity gauge"
                />
              </div>
            </IntuitiveBentoCard>

            {/* Right Column: Live 4-Layer Separation + Twin Tiles */}
            <div className="flex flex-col gap-3.5 min-w-0">
              {isRrOnlyStrap ? (
                <IntuitiveRrOnlyFallbackCard
                  featureTitle="Signal Layers"
                  isDarkMode={isDarkMode}
                  onOpenPulse={onOpenPulse}
                />
              ) : (
                <IntuitiveBentoCard
                  title="Live 4-Layer Heartbeat Separation"
                  caption="Tap any layer pill above to spotlight that wave and soften the others."
                  isDarkMode={isDarkMode}
                >
                  <div className={`w-full h-[212px] sm:h-[228px] rounded-xl border overflow-hidden ${innerSurface}`}>
                    <CanvasStage
                      themed
                      mode="continuous"
                      maxFps={60}
                      onDraw={handleDrawWaves}
                      isMinimized={isHidden}
                      isPowered={isPowered}
                      ariaLabel="Four stacked live heartbeat signal layers"
                    />
                  </div>
                </IntuitiveBentoCard>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
                <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
                  <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                    Chest &amp; Shoulder Stillness
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                      {puritySummary.muscleStillnessPct !== null ? `${puritySummary.muscleStillnessPct}%` : '--'}
                    </span>
                    <span className={`text-xs ${subtleText}`}>still</span>
                  </div>
                  <span className={`text-[11px] ${subtleText}`}>
                    {puritySummary.muscleStillnessPct === null
                      ? 'Waiting for live beats'
                      : puritySummary.muscleStillnessPct >= 80
                        ? 'Relaxed chest muscles'
                        : 'Try dropping your shoulders'}
                  </span>
                </IntuitiveBentoCard>

                <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
                  <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                    Clean Signal Streak
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                      {formatStrataDuration(cleanStreakSec)}
                    </span>
                  </div>
                  <span className={`text-[11px] ${subtleText}`}>
                    {baselineQrsDeltaPct !== null
                      ? `${baselineQrsDeltaPct >= 0 ? '+' : ''}${Math.round(baselineQrsDeltaPct)}% vs saved baseline`
                      : 'Time spent with clear contact'}
                  </span>
                </IntuitiveBentoCard>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <IntuitiveCommandBar
            isDarkMode={isDarkMode}
            coaching={{ tone: clockSummary.tierTone, text: clockSummary.statusLine }}
            primary={
              <>
                <button
                  type="button"
                  onClick={handleLogCheckIn}
                  disabled={!canLogCheckIn}
                  title={
                    canLogCheckIn
                      ? 'Save a quick check-in for the current hour'
                      : 'Connect a live heart strap to save personal check-ins'
                  }
                  className={primaryBtnCls}
                >
                  <PlusCircle size={12} />
                  Log Check-In Now
                </button>
                {viewSwitcher}
              </>
            }
            controls={
              <>
                <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
                  <button
                    type="button"
                    onClick={() => setClockSource('SAMPLE')}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      clockSource === 'SAMPLE'
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-teal-800 shadow-xs'
                        : subtleText
                    }`}
                  >
                    Sample Healthy Day
                  </button>
                  <button
                    type="button"
                    onClick={() => setClockSource('LOCAL')}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      clockSource === 'LOCAL'
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-teal-800 shadow-xs'
                        : subtleText
                    }`}
                  >
                    My Check-Ins ({localEpochs.length})
                  </button>
                </div>

                <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
                  {CONTEXT_OPTIONS.map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleThermalChange(opt.id)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        thermalTag === opt.id
                          ? isDarkMode
                            ? 'bg-slate-800 text-sky-300'
                            : 'bg-white text-sky-800 shadow-xs'
                          : subtleText
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </>
            }
            utilities={
              clockSource === 'LOCAL' && localEpochs.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    clearChronobiologyEpochs();
                    setLocalEpochs([]);
                  }}
                  className={btnCls}
                >
                  <Trash2 size={11} /> Clear
                </button>
              ) : undefined
            }
          />

          <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
            {/* Left Hero Card: 24-Hour Body Clock */}
            <IntuitiveBentoCard
              title="24-Hour Body Clock"
              caption="Highlighted arc marks your deepest overnight calm recovery window."
              rightHeader={
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
                  {clockSummary.tierLabel}
                </span>
              }
              isDarkMode={isDarkMode}
              className="justify-between"
            >
              <div className="w-full h-[212px] sm:h-[224px]">
                <CanvasStage
                  themed
                  mode="ondemand"
                  redrawKey={`${isDarkMode ? 'd' : 'l'}-${clockSource}-${localEpochs.length}-${clockSummary.dailyRhythmPct ?? 'n'}-${cosinor.acrophase24hHours.toFixed(1)}`}
                  onDraw={handleDrawClockDial}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="24-hour daily body clock dial"
                />
              </div>

              <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                    Daily Rhythm Strength
                  </span>
                  <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                    {clockSummary.dailyRhythmPct !== null ? `${clockSummary.dailyRhythmPct}%` : '--'}
                  </span>
                </div>
                <SegmentedReserveBar pct={clockSummary.dailyRhythmPct} isDarkMode={isDarkMode} ariaLabel="Daily body clock rhythm gauge" />
              </div>
            </IntuitiveBentoCard>

            {/* Right Column: 24-Hour Calm Curve + Twin Tiles */}
            <div className="flex flex-col gap-3.5 min-w-0">
              <IntuitiveBentoCard
                title="24-Hour Calm & Energy Curve"
                caption={`${isTouch ? 'Touch' : 'Hover'} across the day to see how your calm reserve rises overnight.`}
                isDarkMode={isDarkMode}
              >
                <div
                  className={`w-full h-[200px] sm:h-[216px] rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
                  onPointerDown={e => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    clockHoverXRef.current = e.clientX - rect.left;
                  }}
                  onPointerMove={e => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    clockHoverXRef.current = e.clientX - rect.left;
                  }}
                  onPointerLeave={() => {
                    clockHoverXRef.current = null;
                  }}
                >
                  <CanvasStage
                    themed
                    mode="continuous"
                    maxFps={30}
                    onDraw={handleDrawCalmCurve}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Smooth 24-hour calm and energy curve"
                  />
                </div>
              </IntuitiveBentoCard>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
                <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
                  <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                    Peak Calm Time
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                      {clockSummary.peakCalmTime}
                    </span>
                  </div>
                  <span className={`text-[11px] ${subtleText}`}>
                    Deepest overnight recovery peak
                  </span>
                </IntuitiveBentoCard>

                <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
                  <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                    Daily Calm Swing
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                      {clockSummary.swingMs !== null ? `${clockSummary.swingMs}` : '--'}
                    </span>
                    <span className={`text-xs ${subtleText}`}>ms</span>
                  </div>
                  <span className={`text-[11px] ${subtleText}`}>
                    {clockSource === 'SAMPLE'
                      ? 'Healthy sample day pattern'
                      : `${localEpochs.length} personal check-ins saved`}
                  </span>
                </IntuitiveBentoCard>
              </div>
            </div>
          </div>

          {clockSource === 'LOCAL' && localEpochs.length > 0 && (
            <IntuitiveBentoCard
              title={`Saved Check-Ins (${localEpochs.length})`}
              isDarkMode={isDarkMode}
              rightHeader={
                <button type="button" onClick={() => setShowLogHistory(v => !v)} className={btnCls}>
                  {showLogHistory ? 'Hide' : 'Show'}
                </button>
              }
            >
              {showLogHistory && (
                <div className="flex flex-col divide-y divide-slate-800/40 max-h-48 overflow-y-auto">
                  {[...localEpochs].reverse().slice(0, 12).map(ep => (
                    <div key={ep.id} className="py-1.5 flex items-center justify-between gap-2 text-xs font-mono">
                      <span className={subtleText}>{formatClockHour12(ep.hourOfDay)}</span>
                      <span className={headingText}>{Math.round(ep.rmssdMs)} ms calm</span>
                      <span className={subtleText}>{Math.round(ep.meanHrBpm)} bpm</span>
                    </div>
                  ))}
                </div>
              )}
            </IntuitiveBentoCard>
          )}
        </>
      )}
    </div>
  );
};
