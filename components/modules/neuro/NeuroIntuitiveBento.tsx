import React, { useCallback, useRef } from 'react';
import { Bookmark, Play, Square, Volume2, VolumeX, Wind, X } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  clamp,
  type DrillPrompt,
  type LoadTestResult,
  type NeuroQualityState,
  type NeuroTier,
  type NeuroTrendDir,
  type TaskMode,
  type TestPhase
} from '../../../services/neuroDsp';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';
import { fade } from '../../../services/chartColors';
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  buildNeuroIntuitiveCoachingLine,
  computeCalmFocusSyncPct,
  drawNeuroBatteryHeroCanvas,
  drawNeuroReserveWaveCanvas
} from './neuroIntuitiveCanvas';
import { readableInk } from '../../../services/themeRuntime';

interface NeuroIntuitiveBentoProps {
  cap: number;
  tier: NeuroTier;
  trendDir: NeuroTrendDir;
  trendPerMin: number;
  reserveGate: number;
  baselineAnchor: number | null;
  baselineBand: { mean: number; sd: number } | null;
  calibrating: boolean;
  isOffline: boolean;
  quality: NeuroQualityState;
  accentColor: string;
  motionFactor: number;
  slowRsaActive: boolean;
  personalRfBpm: number;
  linkedPacerRunning: boolean;
  canDrivePacer: boolean;
  isRealHardware: boolean;
  flowCoherence?: number;
  cognitiveState?: string;
  testPhase: TestPhase;
  taskMode: TaskMode;
  phaseElapsed: number;
  phaseDur: number;
  phaseRemaining: number;
  drillPrompt: DrillPrompt;
  drillStats: { correct: number; total: number; streak: number; rtSumMs: number; lastOk: boolean | null };
  lastTest: (LoadTestResult & { persisted?: boolean }) | null;
  displayTests: (LoadTestResult & { persisted?: boolean })[];
  testNotice: string | null;
  audioActive: boolean;
  audioNotice: string | null;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  smoothedHistoryRef: React.MutableRefObject<Float64Array>;
  traceXsRef: React.MutableRefObject<Float32Array>;
  traceYsRef: React.MutableRefObject<Float32Array>;
  traceHoverRelRef: React.MutableRefObject<number | null>;
  displayCapRef: React.MutableRefObject<number>;
  displayWarmupRef: React.MutableRefObject<number>;
  displayBandMeanRef: React.MutableRefObject<number | null>;
  displayBandSdRef: React.MutableRefObject<number | null>;
  onSelectTaskMode: (m: TaskMode) => void;
  onToggleAnchor: () => void;
  onTogglePacer: () => void;
  onToggleAudio: () => void;
  onStartTest: () => void;
  onCancelTest: () => void;
  onAnswerDrill: (id: string) => void;
  onDismissTestNotice: () => void;
  onDismissAudioNotice: () => void;
}

const TIER_INTUITIVE: Record<NeuroTier, string> = {
  HIGH: 'Plenty in the tank',
  MID: 'Working hard',
  LOW: 'Running low'
};

const TREND_INTUITIVE: Record<NeuroTrendDir, string> = {
  up: 'Refilling',
  down: 'Draining',
  flat: 'Steady'
};

export const NeuroIntuitiveBento: React.FC<NeuroIntuitiveBentoProps> = ({
  cap: capNow,
  tier,
  trendDir,
  trendPerMin: trendPerMinNow,
  reserveGate,
  baselineAnchor,
  baselineBand,
  calibrating,
  isOffline,
  quality: qualityNow,
  accentColor,
  motionFactor: motionFactorNow,
  slowRsaActive,
  personalRfBpm,
  linkedPacerRunning,
  canDrivePacer,
  isRealHardware,
  flowCoherence: flowCoherenceNow,
  cognitiveState,
  testPhase,
  taskMode,
  phaseElapsed,
  phaseDur,
  phaseRemaining,
  drillPrompt,
  drillStats,
  lastTest,
  displayTests,
  testNotice,
  audioActive,
  audioNotice,
  isDarkMode,
  isHidden,
  isPowered,
  smoothedHistoryRef,
  traceXsRef,
  traceYsRef,
  traceHoverRelRef,
  displayCapRef,
  displayWarmupRef,
  displayBandMeanRef,
  displayBandSdRef,
  onSelectTaskMode,
  onToggleAnchor,
  onTogglePacer,
  onToggleAudio,
  onStartTest,
  onCancelTest,
  onAnswerDrill,
  onDismissTestNotice,
  onDismissAudioNotice
}) => {
  // The printed numbers turn over together
  const { cap, trendPerMin, quality, motionFactor, flowCoherence } = useCalmReadout({
    cap: capNow,
    trendPerMin: trendPerMinNow,
    quality: qualityNow,
    motionFactor: motionFactorNow,
    flowCoherence: flowCoherenceNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const chart = useChartColors();
  const deltaCap =
    baselineAnchor !== null && !calibrating && !quality.sqiGated ? Math.round(cap - baselineAnchor) : null;

  const coaching = buildNeuroIntuitiveCoachingLine({
    testPhase,
    taskMode,
    isOffline,
    sqiGated: quality.sqiGated,
    isStale: quality.isStale,
    calibrating,
    warmupRemainingSec: quality.warmupRemainingSec,
    cap,
    reserveGate,
    tier,
    deltaCap,
    baselineAnchor,
    personalRfBpm
  });

  const syncPct = computeCalmFocusSyncPct({
    flowCoherence,
    cognitiveState,
    cap,
    calibrating,
    isOffline
  });

  const tierLabel = isOffline
    ? 'Offline'
    : quality.sqiGated
      ? 'Settling noise'
      : calibrating
        ? 'Warming up'
        : TIER_INTUITIVE[tier];

  const drawRef = useRef({
    cap,
    warmupPct: quality.warmupPct,
    reserveGate,
    baselineAnchor,
    baselineBand,
    accentColor,
    tierLabel,
    calibrating,
    isOffline,
    sqiGated: quality.sqiGated,
    isDarkMode
  });
  drawRef.current = {
    cap,
    warmupPct: quality.warmupPct,
    reserveGate,
    baselineAnchor,
    baselineBand,
    accentColor,
    tierLabel,
    calibrating,
    isOffline,
    sqiGated: quality.sqiGated,
    isDarkMode
  };

  const handleDrawGauge = useCallback(
    ({ ctx, width, height, dt, elapsed, calm }: CanvasDrawContext) => {
      const d = drawRef.current;
      drawNeuroBatteryHeroCanvas({
        ctx,
        width,
        height,
        dt,
        elapsed,
        cap: d.cap,
        warmupPct: d.warmupPct,
        reserveGate: d.reserveGate,
        baselineAnchor: d.baselineAnchor,
        baselineBand: d.baselineBand,
        accentColor: d.accentColor,
        tierLabel: d.tierLabel,
        calibrating: d.calibrating,
        isOffline: d.isOffline,
        sqiGated: d.sqiGated,
        isDarkMode: d.isDarkMode,
        displayCapRef,
        displayWarmupRef,
        displayBandMeanRef,
        displayBandSdRef,
        calm,
        atGoal: instrumentJourney.isAtGoal('neuro')
      });
    },
    [displayCapRef, displayWarmupRef, displayBandMeanRef, displayBandSdRef]
  );

  const handleDrawWave = useCallback(
    ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
      const d = drawRef.current;
      drawNeuroReserveWaveCanvas({
        ctx,
        width,
        height,
        elapsed,
        trace: smoothedHistoryRef.current,
        xs: traceXsRef.current,
        ys: traceYsRef.current,
        reserveGate: d.reserveGate,
        baselineAnchor: d.baselineAnchor,
        bandMean: displayBandMeanRef.current,
        bandSd: displayBandSdRef.current,
        accentColor: d.accentColor,
        calibrating: d.calibrating,
        isOffline: d.isOffline,
        sqiGated: d.sqiGated,
        hoverRel: traceHoverRelRef.current,
        isDarkMode: d.isDarkMode
      });
    },
    [smoothedHistoryRef, traceXsRef, traceYsRef, traceHoverRelRef, displayBandMeanRef, displayBandSdRef]
  );

  const handleWavePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const left = 32;
      const plotW = Math.max(1, rect.width - left - 12);
      const relX = (e.clientX - rect.left - left) / plotW;
      traceHoverRelRef.current = relX >= 0 && relX <= 1 ? relX : null;
    },
    [traceHoverRelRef]
  );

  const handleWavePointerLeave = useCallback(() => {
    traceHoverRelRef.current = null;
  }, [traceHoverRelRef]);

  const phaseTitle =
    testPhase === 'rest'
      ? 'Part 1 of 3 · Calm Baseline'
      : testPhase === 'task'
        ? taskMode === 'STROOP'
          ? 'Part 2 of 3 · Color Match'
          : 'Part 2 of 3 · Quick Math'
        : 'Part 3 of 3 · Breath Rebound';

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={audioNotice} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />
      <IntuitiveAudioNotice notice={testNotice} onDismiss={onDismissTestNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={(calibrating || quality.sqiGated) && testPhase === 'idle'}
              onClick={testPhase === 'idle' ? onStartTest : onCancelTest}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
                testPhase !== 'idle'
                  ? isDarkMode
                    ? 'border border-amber-500/45 bg-amber-500/15 text-amber-200'
                    : 'border border-amber-400 bg-amber-50 text-amber-900'
                  : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
              }`}
            >
              {testPhase === 'idle' ? <Play size={12} fill="currentColor" /> : <Square size={11} />}
              <span>{testPhase === 'idle' ? 'Start Brain Test' : 'Stop Test'}</span>
            </button>
            {canDrivePacer && (
              <button data-breath-twin="true"
                type="button"
                onClick={onTogglePacer}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                  linkedPacerRunning
                    ? isDarkMode
                      ? 'bg-teal-500/15 border-teal-500/45 text-teal-200'
                      : 'bg-teal-50 border-teal-400 text-teal-800'
                    : `${innerSurface} ${headingText}`
                }`}
              >
                {linkedPacerRunning ? <Square size={11} /> : <Wind size={12} />}
                <span>{linkedPacerRunning ? 'Stop Breath' : `Recharge ${personalRfBpm.toFixed(1)}/m`}</span>
              </button>
            )}
          </div>
        }
        controls={
          <div
            role="tablist"
            aria-label="Select brain challenge"
            className={`inline-flex items-center p-0.5 rounded-xl border ${innerSurface}`}
          >
            {(
              [
                { value: 'STROOP', label: 'Color Match' },
                { value: 'MATH', label: 'Quick Math' }
              ] as const
            ).map(opt => {
              const active = taskMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={testPhase !== 'idle'}
                  onClick={() => onSelectTaskMode(opt.value)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-45 ${
                    active
                      ? isDarkMode
                        ? 'bg-slate-800 text-teal-300'
                        : 'bg-white text-slate-900 shadow-xs'
                      : subtleText
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        }
        utilities={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={(calibrating || quality.sqiGated) && baselineAnchor === null}
              onClick={onToggleAnchor}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors disabled:opacity-45 ${
                baselineAnchor !== null
                  ? isDarkMode
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-200'
                    : 'bg-amber-50 border-amber-400 text-amber-900'
                  : `${innerSurface} ${headingText}`
              }`}
            >
              {baselineAnchor !== null ? <X size={12} /> : <Bookmark size={12} />}
              <span>{baselineAnchor !== null ? `Clear ${Math.round(baselineAnchor)}` : 'Mark Level'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleAudio}
              aria-pressed={audioActive}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                audioActive
                  ? isDarkMode
                    ? 'bg-teal-500/15 border-teal-500/45 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : `${innerSurface} ${subtleText}`
              }`}
            >
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Tone</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,320px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Live Brain Battery Gauge + Calm Focus Sync Bar */}
        <IntuitiveBentoCard
          title="Live Brain Battery"
          caption="Blends heart recovery, calm breathing, and stillness into a live mental reserve tank."
          rightHeader={
            <span
              className="text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap"
              style={{
                color: readableInk(accentColor),
                borderColor: fade(accentColor, 0.34),
                backgroundColor: fade(accentColor, 0.09)
              }}
            >
              {tierLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[214px] sm:h-[232px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawGauge}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={`Brain battery gauge at ${calibrating || isOffline ? 'warming up' : `${Math.round(cap)} out of 100`}`}
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Calm Focus Sync
              </span>
              <span className={`text-sm font-mono font-bold tabular-nums ${headingText}`}>
                {syncPct !== null ? `${syncPct}%` : '--'}
              </span>
            </div>

            <div className={`h-2.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${
                  syncPct !== null && syncPct >= reserveGate
                    ? isDarkMode
                      ? 'bg-teal-400'
                      : 'bg-teal-600'
                    : isDarkMode
                      ? 'bg-sky-400'
                      : 'bg-sky-600'
                }`}
                style={{ width: `${syncPct !== null ? clamp(syncPct, 4, 100) : 0}%` }}
              />
            </div>

            <p className={`text-[11px] leading-snug ${subtleText}`}>
              {deltaCap !== null
                ? `${deltaCap >= 0 ? '+' : ''}${deltaCap} vs your saved mark of ${Math.round(baselineAnchor!)}`
                : slowRsaActive
                  ? 'Slow breathing active — protecting your full calm-breath score.'
                  : 'Steady focus without tension keeps your mental reserve charged.'}
            </p>
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: 5-Min Timeline (or Active Brain Test Arena) + Twin Stat Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {testPhase === 'idle' ? (
            <IntuitiveBentoCard
              title="Last 5 Minutes of Reserve"
              caption="Shaded band = your usual range · Dashed line = low-battery reminder."
              rightHeader={
                <span className={`text-[11px] tabular-nums ${subtleText}`}>
                  Low line <span className="font-mono">{reserveGate}</span>
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div
                className="w-full h-[188px] sm:h-[204px] cursor-crosshair"
                onPointerMove={handleWavePointerMove}
                onPointerLeave={handleWavePointerLeave}
              >
                <CanvasStage
                  themed
                  mode="continuous"
                  maxFps={60}
                  onDraw={handleDrawWave}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Five-minute brain battery reserve wave"
                />
              </div>
            </IntuitiveBentoCard>
          ) : (
            <IntuitiveBentoCard
              title="Brain Test in Progress"
              caption={phaseTitle}
              rightHeader={
                <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                  {Math.floor(phaseRemaining / 60)}:{String(phaseRemaining % 60).padStart(2, '0')}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full rounded-full bg-teal-400 transition-[width] duration-700"
                  style={{ width: `${Math.min(100, (phaseElapsed / Math.max(1, phaseDur)) * 100)}%` }}
                />
              </div>

              {testPhase === 'task' ? (
                <div className="pt-2 flex flex-col items-center gap-3">
                  <div className={`w-full flex items-center justify-between text-[11px] ${subtleText}`}>
                    <span>{taskMode === 'STROOP' ? 'Tap the INK COLOR' : 'Select the answer'}</span>
                    <span className="font-mono tabular-nums">
                      {drillStats.total > 0
                        ? `${Math.round((drillStats.correct / drillStats.total) * 100)}% · ${drillStats.total} tries`
                        : 'Ready'}
                    </span>
                  </div>
                  <div
                    className="text-2xl sm:text-3xl font-bold tracking-wider select-none py-1 tabular-nums"
                    style={{ color: drillPrompt.inkHex ?? chart.ink }}
                  >
                    {drillPrompt.text}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                    {drillPrompt.options.map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onAnswerDrill(opt.id)}
                        className={`py-2 px-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                          isDarkMode
                            ? 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800'
                            : 'bg-white border-slate-300 text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="w-full h-[112px]">
                  <CanvasStage
                    themed
                    mode="continuous"
                    maxFps={60}
                    onDraw={handleDrawWave}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Live brain battery wave during test"
                  />
                </div>
              )}

              {testPhase === 'recovery' && canDrivePacer && !linkedPacerRunning && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <span className={subtleText}>Slow out-breaths ({personalRfBpm.toFixed(1)}/min) speed up rebound.</span>
                  <button data-breath-twin="true"
                    type="button"
                    onClick={onTogglePacer}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 px-3 py-1 text-xs font-semibold"
                  >
                    <Wind size={12} />
                    <span>Start Slow Breath ({personalRfBpm.toFixed(1)}/m)</span>
                  </button>
                </div>
              )}
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Refill / Drain Pace */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Refill vs. Drain Pace
                </span>
                <span
                  className={`text-sm font-mono font-semibold tabular-nums ${
                    trendDir === 'up'
                      ? isDarkMode
                        ? 'text-teal-300'
                        : 'text-teal-700'
                      : trendDir === 'down'
                        ? isDarkMode
                          ? 'text-amber-300'
                          : 'text-amber-700'
                        : subtleText
                  }`}
                >
                  {calibrating ? '--' : `${trendPerMin >= 0 ? '+' : ''}${trendPerMin.toFixed(1)}/m`}
                </span>
              </div>

              <div className={`text-2xl font-bold ${headingText}`}>
                {calibrating ? 'Settling' : TREND_INTUITIVE[trendDir]}
              </div>

              <span className={`text-[11px] leading-snug ${subtleText}`}>
                {motionFactor < 0.92
                  ? 'Movement lowers reserve readings slightly until you sit still.'
                  : 'Direction over the last 60 seconds.'}
              </span>
            </IntuitiveBentoCard>

            {/* Tile 2: Focus Bounce-Back */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Focus Bounce-Back
                </span>
                {displayTests.length > 0 && (
                  <span className={`text-[11px] font-mono ${subtleText}`}>
                    {displayTests.length} {displayTests.length === 1 ? 'test' : 'tests'}
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-2">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {lastTest
                    ? lastTest.halfRecoverySec === null
                      ? '>90s'
                      : `${lastTest.halfRecoverySec}s`
                    : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>
                  {lastTest ? 'halfway refill time' : 'run a 4m Brain Test'}
                </span>
              </div>

              <span className={`text-[11px] leading-snug ${subtleText}`}>
                {lastTest
                  ? `Dropped ${lastTest.drop} pts${
                      lastTest.accuracyPct !== undefined ? ` · ${lastTest.accuracyPct}% accurate` : ''
                    }${!lastTest.persisted && !isRealHardware ? ' · demo only' : ''}`
                  : 'Tests how fast your focus battery rebounds after mental effort.'}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
