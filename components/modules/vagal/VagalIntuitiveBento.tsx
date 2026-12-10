import React, { useCallback, useEffect, useRef } from 'react';
import { Bell, BellOff, Check, Minus, Play, Plus, RotateCcw, Save, Square, Volume2, X } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import type { LinkedPacerState, VagalGateState } from '../../../services/vagal_dynamicsDsp';
import type { LiveBrakeState } from '../vagalDynamicsAnalytics';
import {
  DRILL_ORDER,
  DrillConfig,
  DrillId,
  DrillPersonalBest,
  GameMode
} from './waveSurferEngine';
import {
  buildIntuitiveLiveCoachingLine,
  computeCalmReservePct,
  createIntuitiveCanvasAnimState,
  drawVagalBrakeDial,
  drawVagalExhaleCurve,
  resetIntuitiveCanvasAnimState
} from './vagalIntuitiveCanvas';

export interface IntuitiveRoundSummary {
  drillId: DrillId;
  drillLabel: string;
  durationSec: number;
  approxBeats: number;
  score: number;
  isNewBest: boolean;
  demoUnsaved: boolean;
  catches: number;
  bestStreak: number;
  maxDropBpm: number;
  meanDropBpm: number;
  meanZoneLockPct: number | null;
  meanRmssd: number;
  meanDc: number | null;
  meanAc: number | null;
  meanRsaMs: number;
  meanBreathRate: number;
  meanSmoothness: number;
  meanCoherence: number;
  meanHr: number;
  timestamp: string;
}

const INTUITIVE_DRILL_LABELS: Record<DrillId, string> = {
  RESONANCE: 'Resonance',
  DEEP_DROP: 'Deep Brake',
  STEADY_GLIDE: 'Steady'
};

const INTUITIVE_DRILL_HINTS: Record<DrillId, string> = {
  RESONANCE: 'Resonance: Even, rhythmic breaths (~6/min) to sync heart and breathing.',
  DEEP_DROP: 'Deep Brake: Short inhale, long slow exhale to train your biggest calming drop.',
  STEADY_GLIDE: 'Steady: Gentle, unhurried breathing to smooth out tension and jitter.'
};

const DURATION_OPTIONS = [
  { sec: 60, label: '1m' },
  { sec: 120, label: '2m' },
  { sec: 300, label: '5m' }
] as const;

interface VagalIntuitiveBentoProps {
  beats: number[];
  lastBeatTime: number;
  liveBrake: LiveBrakeState;
  liveRmssd: number;
  baselineRmssd: number | null;
  vagalEfficiency: number;
  vIndex?: number;
  satRatio?: number;
  breathRateBpm: number;
  gate: VagalGateState;
  drillId: DrillId;
  activeDrill: DrillConfig;
  targetCadenceBpm: number;
  customCadenceBpm: number | null;
  drillDurationSec: number;
  remainingSec: number;
  gameMode: GameMode;
  countdownSec: number;
  deepStreak: number;
  currentBest: DrillPersonalBest;
  summary: IntuitiveRoundSummary | null;
  chimesOn: boolean;
  isSoundActive: boolean;
  savedToMemory: boolean;
  canSaveHardwareNow: boolean;
  audioNotice: string | null;
  isSimulating: boolean;
  isConnected?: boolean;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  reducedMotion: boolean;
  readLinkedPacer: () => LinkedPacerState | null;
  onSelectDrill: (id: DrillId) => void;
  onNudgeCadence: (delta: number) => void;
  onResetCadence: () => void;
  onSelectDuration: (sec: number) => void;
  onToggleChimes: () => void;
  onStartDrill: (id: DrillId) => void;
  onStopDrill: () => void;
  onSaveToMemory: () => void;
  onDismissSummary: () => void;
  onDismissAudioNotice: () => void;
}

export const VagalIntuitiveBento: React.FC<VagalIntuitiveBentoProps> = ({
  beats,
  lastBeatTime,
  liveBrake,
  liveRmssd,
  baselineRmssd,
  vagalEfficiency,
  vIndex,
  satRatio,
  breathRateBpm,
  gate,
  drillId,
  activeDrill,
  targetCadenceBpm,
  customCadenceBpm,
  drillDurationSec,
  remainingSec,
  gameMode,
  countdownSec,
  deepStreak,
  currentBest,
  summary,
  chimesOn,
  isSoundActive,
  savedToMemory,
  canSaveHardwareNow,
  audioNotice,
  isSimulating,
  isConnected,
  isDarkMode,
  isHidden,
  isPowered,
  reducedMotion,
  readLinkedPacer,
  onSelectDrill,
  onNudgeCadence,
  onResetCadence,
  onSelectDuration,
  onToggleChimes,
  onStartDrill,
  onStopDrill,
  onSaveToMemory,
  onDismissSummary,
  onDismissAudioNotice
}) => {
  const dialAnimRef = useRef(createIntuitiveCanvasAnimState());
  const curveAnimRef = useRef(createIntuitiveCanvasAnimState());

  useEffect(() => {
    if (beats.length === 0) {
      resetIntuitiveCanvasAnimState(dialAnimRef.current);
      resetIntuitiveCanvasAnimState(curveAnimRef.current);
    }
  }, [beats.length]);

  const drawRef = useRef({
    beats,
    lastBeatTime,
    liveBrake,
    deepDropBpm: activeDrill.deepDropBpm,
    targetCadenceBpm,
    inhaleRatio: activeDrill.inhaleRatio,
    gameMode,
    countdownSec,
    hasFreshSignal: gate.hasFreshSignal,
    isSignalStale: gate.isSignalStale,
    signalNoisy: gate.signalNoisy,
    isDarkMode,
    reducedMotion
  });

  drawRef.current = {
    beats,
    lastBeatTime,
    liveBrake,
    deepDropBpm: activeDrill.deepDropBpm,
    targetCadenceBpm,
    inhaleRatio: activeDrill.inhaleRatio,
    gameMode,
    countdownSec,
    hasFreshSignal: gate.hasFreshSignal,
    isSignalStale: gate.isSignalStale,
    signalNoisy: gate.signalNoisy,
    isDarkMode,
    reducedMotion
  };

  const handleDrawDial = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const s = drawRef.current;
      drawVagalBrakeDial({
        ctx,
        width,
        height,
        dt,
        anim: dialAnimRef.current,
        beats: s.beats,
        liveBrake: s.liveBrake,
        deepDropBpm: s.deepDropBpm,
        targetCadenceBpm: s.targetCadenceBpm,
        fallbackInhaleRatio: s.inhaleRatio,
        linkedPacer: readLinkedPacer(),
        gameMode: s.gameMode,
        countdownSec: s.countdownSec,
        lastBeatTime: s.lastBeatTime,
        hasFreshSignal: s.hasFreshSignal,
        isSignalStale: s.isSignalStale,
        signalNoisy: s.signalNoisy,
        isDarkMode: s.isDarkMode,
        reducedMotion: s.reducedMotion
      });
    },
    [readLinkedPacer]
  );

  const handleDrawCurve = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const s = drawRef.current;
      drawVagalExhaleCurve({
        ctx,
        width,
        height,
        dt,
        anim: curveAnimRef.current,
        beats: s.beats,
        lastBeatTime: s.lastBeatTime,
        liveBrake: s.liveBrake,
        deepDropBpm: s.deepDropBpm,
        linkedPacer: readLinkedPacer(),
        hasFreshSignal: s.hasFreshSignal,
        isSignalStale: s.isSignalStale,
        isDarkMode: s.isDarkMode,
        reducedMotion: s.reducedMotion
      });
    },
    [readLinkedPacer]
  );

  // Honest telemetry readouts (incorporates Kiviniemi V_index when high-tone ACh saturation applies)
  const reservePct = computeCalmReservePct(liveRmssd, vagalEfficiency, gate.hasFreshSignal, {
    vIndex,
    satRatio
  });
  const baselineReservePct =
    baselineRmssd !== null && baselineRmssd > 0
      ? computeCalmReservePct(baselineRmssd, vagalEfficiency, true)
      : null;
  const reserveDeltaPct =
    reservePct !== null && baselineReservePct !== null ? reservePct - baselineReservePct : null;
  const filledReserveSegs = reservePct !== null ? Math.max(1, Math.round(reservePct / 10)) : 0;

  const displayedStreak = deepStreak;
  const litDots = Math.min(8, Math.max(0, displayedStreak));

  const minsLeft = Math.floor(remainingSec / 60);
  const secsLeft = String(remainingSec % 60).padStart(2, '0');
  const elapsedPct =
    drillDurationSec > 0
      ? Math.max(0, Math.min(100, ((drillDurationSec - remainingSec) / drillDurationSec) * 100))
      : 0;

  const cardSurface = isDarkMode
    ? 'bg-[#0b1220]/95 border-slate-800/85'
    : 'bg-white border-slate-200/95 shadow-xs';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const headingText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  const smoothnessLabel = !gate.hasFreshSignal
    ? 'Settling'
    : liveBrake.smoothnessPct >= 82
      ? 'Smooth'
      : liveBrake.smoothnessPct >= 62
        ? 'Steady'
        : 'Shifting';

  const reserveStatusLabel =
    reservePct === null
      ? "Measuring your nervous system's stress & recovery buffer..."
      : reserveDeltaPct !== null && Math.abs(reserveDeltaPct) >= 2
        ? `Your nervous system's stress & recovery buffer right now · ${reserveDeltaPct > 0 ? '+' : '-'}${Math.abs(reserveDeltaPct)}% this session`
        : "Your nervous system's stress & recovery buffer right now";

  const dropBpm = !gate.hasFreshSignal
    ? 0
    : liveBrake.isBraking && liveBrake.activeDropBpm > 1
      ? Math.max(liveBrake.activeDropBpm, liveBrake.brakeDropBpm)
      : liveBrake.brakeDropBpm;
  const dropPct = Math.max(0, Math.min(100, (dropBpm / 30) * 100));
  const goalDrop = Math.round(activeDrill.deepDropBpm);
  const goalPct = Math.min(85, Math.max(15, (goalDrop / 30) * 100));
  const goalMet = gate.hasFreshSignal && dropBpm >= goalDrop;
  const dropTierLabel = !gate.hasFreshSignal
    ? 'Settling'
    : dropBpm >= goalDrop
      ? 'Strong'
      : dropBpm >= activeDrill.minDropBpm
        ? 'Steady'
        : 'Building';

  const coachingLine = buildIntuitiveLiveCoachingLine({
    signalNoisy: gate.signalNoisy,
    isSignalStale: gate.isSignalStale,
    hasFreshSignal: gate.hasFreshSignal,
    isWarmingUp: gate.isWarmingUp,
    gameMode,
    countdownSec,
    dropBpm,
    minDropBpm: activeDrill.minDropBpm,
    deepDropBpm: activeDrill.deepDropBpm
  });

  const bannerStyles =
    coachingLine.tone === 'amber'
      ? isDarkMode
        ? 'border-amber-500/35 bg-amber-950/20 text-amber-100'
        : 'border-amber-300 bg-amber-50 text-amber-950'
      : coachingLine.tone === 'teal'
        ? isDarkMode
          ? 'border-teal-500/30 bg-teal-950/20 text-teal-100'
          : 'border-teal-300 bg-teal-50/75 text-teal-950'
        : isDarkMode
          ? 'border-slate-800 bg-slate-900/60 text-slate-200'
          : 'border-slate-200 bg-slate-50 text-slate-800';

  const bannerDotColor =
    coachingLine.tone === 'amber'
      ? isDarkMode
        ? 'bg-amber-400'
        : 'bg-amber-600'
      : coachingLine.tone === 'teal'
        ? isDarkMode
          ? 'bg-teal-400'
          : 'bg-teal-600'
        : isDarkMode
          ? 'bg-slate-400'
          : 'bg-slate-500';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* Dynamic 1-Line Plain-English Explanation Banner */}
      <div
        role="status"
        className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs leading-snug ${bannerStyles}`}
      >
        <span aria-hidden="true" className={`h-2 w-2 rounded-full shrink-0 ${bannerDotColor}`} />
        <span className="min-w-0">{coachingLine.text}</span>
      </div>

      {audioNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
            isDarkMode
              ? 'border-amber-500/35 bg-amber-950/20 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <span>{audioNotice}</span>
          <button
            type="button"
            onClick={onDismissAudioNotice}
            className="text-[11px] font-mono shrink-0 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 2-Column 30J Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,350px)_1fr] gap-3.5 min-w-0">
        {/* Left Bento Card: Live Heart & Breath Orb + Labeled Exhale Drop Bar */}
        <div className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2 min-w-0 ${cardSurface}`}>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
              Live Heart & Breath
            </span>
            <p className={`text-[11px] leading-snug ${subtleText}`}>
              A healthy heart speeds up as you inhale and slows down as you exhale.
            </p>
          </div>

          <div className="w-full h-[218px] sm:h-[234px] lg:h-[248px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Living Breath and Heart Orb showing current heart rate, breathing phase, and peak-to-low heart swing"
            />
          </div>

          <div
            className={`pt-3 mt-1 border-t flex flex-col gap-2 ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
            }`}
          >
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Exhale Drop
                </span>
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-mono font-bold tabular-nums ${headingText}`}>
                    {gate.hasFreshSignal && dropBpm > 0 ? `-${Math.round(dropBpm)} bpm` : '--'}
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      goalMet
                        ? isDarkMode
                          ? 'bg-teal-500/15 text-teal-300 border border-teal-500/35'
                          : 'bg-teal-50 text-teal-800 border border-teal-500/35'
                        : isDarkMode
                          ? 'bg-slate-800/80 text-slate-300 border border-slate-700'
                          : 'bg-slate-100 text-slate-700 border border-slate-300'
                    }`}
                  >
                    {dropTierLabel}
                  </span>
                </div>
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>
                How much your out-breath slows your heart (bigger smooth drops = stronger calm reflex).
              </p>
            </div>

            <div className="relative flex flex-col gap-1.5">
              <div
                className={`relative h-2.5 w-full rounded-full overflow-hidden ${
                  isDarkMode ? 'bg-slate-800/85' : 'bg-slate-200'
                }`}
                aria-label={`Exhale drop ${gate.hasFreshSignal ? Math.round(dropBpm) : 0} bpm out of 30 bpm scale`}
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    goalMet
                      ? isDarkMode
                        ? 'bg-teal-400'
                        : 'bg-teal-600'
                      : isDarkMode
                        ? 'bg-sky-400'
                        : 'bg-sky-600'
                  }`}
                  style={{ width: `${dropPct}%` }}
                />
                <div
                  aria-hidden="true"
                  className={`absolute inset-y-0 w-0.5 ${
                    goalMet
                      ? isDarkMode
                        ? 'bg-teal-100'
                        : 'bg-teal-950'
                      : isDarkMode
                        ? 'bg-slate-200/80'
                        : 'bg-slate-700'
                  }`}
                  style={{ left: `${goalPct}%` }}
                />
              </div>

              <div className="relative h-4 text-[10px] font-mono tabular-nums">
                <span className={`absolute left-0 top-0 ${subtleText}`}>0</span>
                <span
                  className={`absolute top-0 -translate-x-1/2 font-semibold whitespace-nowrap ${
                    goalMet
                      ? isDarkMode
                        ? 'text-teal-300'
                        : 'text-teal-700'
                      : subtleText
                  }`}
                  style={{ left: `${goalPct}%` }}
                >
                  -{goalDrop} calm zone
                </span>
                <span className={`absolute right-0 top-0 ${subtleText}`}>-30+ bpm</span>
              </div>
            </div>
          </div>

          {isSoundActive && (
            <div
              className={`pt-2 border-t flex items-center justify-center gap-1.5 text-[11px] font-mono ${
                isDarkMode ? 'border-slate-800/80 text-teal-300' : 'border-slate-200 text-teal-700'
              }`}
            >
              <Volume2 size={12} />
              <span>Sound Lock · Breath Tone Active</span>
            </div>
          )}
        </div>

        {/* Right Column: Last 4 Breaths Curve + Twin Bottom Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {/* Top Right: Last 4 Breaths */}
          <div className={`rounded-2xl border p-3.5 flex flex-col gap-2 min-w-0 ${cardSurface}`}>
            <div className="flex flex-col gap-0.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                  <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                    Last 4 Breaths
                  </span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                      isDarkMode
                        ? 'border-teal-500/30 bg-teal-500/10 text-teal-300'
                        : 'border-teal-600/25 bg-teal-50 text-teal-800'
                    }`}
                  >
                    Calm Zone -{goalDrop} bpm
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs font-mono tabular-nums shrink-0">
                  <span className={isDarkMode ? 'text-sky-300 font-semibold' : 'text-sky-700 font-semibold'}>
                    {breathRateBpm > 0 ? `${breathRateBpm.toFixed(1)} / min` : `${targetCadenceBpm.toFixed(1)} / min`}
                  </span>
                  <span className={subtleText}>·</span>
                  <span className={isDarkMode ? 'text-teal-300 font-semibold' : 'text-teal-700 font-semibold'}>
                    {gate.hasFreshSignal && beats.length >= 8
                      ? `${liveBrake.smoothnessPct}% ${smoothnessLabel}`
                      : 'Warming up'}
                  </span>
                </div>
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>
                Amber peaks = inhale lift · Green shaded zone = deep calming exhale.
              </p>
            </div>

            <div className="w-full h-[188px] sm:h-[204px]">
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={handleDrawCurve}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Last 4 Breaths curve showing live heart waves dipping into the green calm zone"
              />
            </div>
          </div>

          {/* Bottom Twin Bento Stat Tiles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Calm Reserve */}
            <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 min-w-0 ${cardSurface}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Calm Reserve
                </span>
                <span
                  className={`text-2xl font-mono font-bold tabular-nums ${
                    reservePct !== null
                      ? isDarkMode
                        ? 'text-teal-300'
                        : 'text-teal-700'
                      : subtleText
                  }`}
                >
                  {reservePct !== null ? `${reservePct}%` : '--'}
                </span>
              </div>

              {/* 10 Segmented Sky-to-Teal Reserve Bars */}
              <div className="grid grid-cols-10 gap-1.5" aria-label="Calm reserve gauge">
                {Array.from({ length: 10 }, (_, idx) => {
                  const lit = idx < filledReserveSegs;
                  return (
                    <div
                      key={idx}
                      className={`h-6 rounded-md transition-colors duration-300 ${
                        lit
                          ? idx >= 6
                            ? isDarkMode
                              ? 'bg-teal-400'
                              : 'bg-teal-600'
                            : isDarkMode
                              ? 'bg-sky-400'
                              : 'bg-sky-600'
                          : isDarkMode
                            ? 'bg-slate-800/80'
                            : 'bg-slate-200'
                      }`}
                    />
                  );
                })}
              </div>

              <span className={`text-[11px] leading-snug ${subtleText}`}>{reserveStatusLabel}</span>
            </div>

            {/* Tile 2: Deep Streak */}
            <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2.5 min-w-0 ${cardSurface}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Deep Streak
                </span>
                {currentBest.bestStreak > 0 && (
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      isDarkMode ? 'text-slate-300' : 'text-slate-700'
                    }`}
                  >
                    Best {currentBest.bestStreak}
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-2">
                <span className={`text-3xl font-mono font-bold tabular-nums ${headingText}`}>
                  {gate.hasFreshSignal ? displayedStreak : 0}
                </span>
                <span className={`text-xs ${subtleText}`}>deep calm breaths in a row</span>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5" aria-label="Deep breath streak dots">
                    {Array.from({ length: 8 }, (_, idx) => {
                      const active = gate.hasFreshSignal && idx < litDots;
                      return (
                        <span
                          key={idx}
                          className={`h-2.5 w-2.5 rounded-full transition-colors duration-300 ${
                            active
                              ? isDarkMode
                                ? 'bg-teal-400'
                                : 'bg-teal-600'
                              : isDarkMode
                                ? 'bg-slate-800'
                                : 'bg-slate-200'
                          }`}
                        />
                      );
                    })}
                  </div>
                  {displayedStreak > 8 && (
                    <span className={`text-[11px] font-mono ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                      +{displayedStreak - 8}
                    </span>
                  )}
                </div>
                <span className={`text-[11px] leading-snug ${subtleText}`}>
                  Exhales that smoothly reached the green calm zone.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Session Complete Card */}
      {gameMode === 'SUMMARY' && summary && (
        <div
          className={`rounded-2xl border p-4 flex flex-col gap-3 min-w-0 ${
            isDarkMode ? 'bg-[#0b1626] border-teal-500/35' : 'bg-teal-50/80 border-teal-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
              <span className={headingText}>{INTUITIVE_DRILL_LABELS[summary.drillId]} Session Complete</span>
              <span className={`text-xs font-normal ${subtleText}`}>
                · {Math.round(summary.durationSec / 60)}m · {summary.catches} deep breaths
              </span>
              {summary.isNewBest && (
                <span className={`text-xs font-semibold ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  · New Personal Best
                </span>
              )}
              {summary.demoUnsaved && (
                <span className={`text-[11px] font-mono font-normal ${subtleText}`}>
                  · {isSimulating ? 'Demo stream' : isConnected === false ? 'Sensor disconnected' : 'Signal settling'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onStartDrill(summary.drillId)}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors"
              >
                <RotateCcw size={12} />
                <span>Again</span>
              </button>
              <button
                type="button"
                onClick={onSaveToMemory}
                disabled={savedToMemory || !canSaveHardwareNow || summary.demoUnsaved}
                title={
                  !canSaveHardwareNow || summary.demoUnsaved
                    ? 'Connect your Polar H10 chest strap to save sessions'
                    : 'Save session'
                }
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDarkMode ? 'border-slate-700 text-slate-200 hover:border-teal-500/50' : 'border-slate-300 text-slate-800'
                }`}
              >
                {savedToMemory ? <Check size={12} /> : <Save size={12} />}
                <span>{savedToMemory ? 'Saved' : 'Save'}</span>
              </button>
              <button
                type="button"
                onClick={onDismissSummary}
                aria-label="Close session summary"
                className={`p-1 ${subtleText}`}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
            <div>
              <span className={`block font-sans text-[11px] ${subtleText}`}>Avg / Best Drop</span>
              <span className={headingText}>
                -{summary.meanDropBpm.toFixed(1)} / -{summary.maxDropBpm.toFixed(1)} bpm
              </span>
            </div>
            <div>
              <span className={`block font-sans text-[11px] ${subtleText}`}>Best Streak</span>
              <span className={headingText}>{summary.bestStreak} breaths</span>
            </div>
            <div>
              <span className={`block font-sans text-[11px] ${subtleText}`}>Calm Reserve</span>
              <span className={headingText}>
                {computeCalmReservePct(summary.meanRmssd, 0, summary.meanRmssd > 0) ?? '--'}%
              </span>
            </div>
            <div>
              <span className={`block font-sans text-[11px] ${subtleText}`}>Smoothness</span>
              <span className={headingText}>{summary.meanSmoothness.toFixed(0)}%</span>
            </div>
          </div>
        </div>
      )}

      {/* Single Whisper-Clean Bottom Drill & Pace Micro-Dock with Selected Mode Hint */}
      <div className={`rounded-2xl border px-3 py-2.5 flex flex-col gap-2 min-w-0 ${cardSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          {/* Drill Selector */}
          <div
            role="tablist"
            aria-label="Select breathing brake mode"
            className={`inline-flex flex-wrap items-center p-0.5 rounded-xl border ${
              isDarkMode ? 'bg-[#070d18] border-slate-800/90' : 'bg-slate-100 border-slate-200'
            }`}
          >
            {DRILL_ORDER.map(dId => {
              const active = drillId === dId;
              return (
                <button
                  key={dId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectDrill(dId)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? isDarkMode
                        ? 'bg-slate-800 text-teal-300'
                        : 'bg-white text-slate-900 shadow-xs'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {INTUITIVE_DRILL_LABELS[dId]}
                </button>
              );
            })}
          </div>

          {/* Center: Compact Pace Stepper + Duration Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center rounded-xl border text-xs font-mono tabular-nums ${
                isDarkMode ? 'bg-[#070d18] border-slate-800/90 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              <button
                type="button"
                onClick={() => onNudgeCadence(-0.5)}
                disabled={targetCadenceBpm <= 4.5}
                aria-label="Slower breathing pace"
                className="px-2.5 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
              >
                <Minus size={11} />
              </button>
              <button
                type="button"
                onClick={onResetCadence}
                title={customCadenceBpm !== null ? 'Tap to reset to default pace' : 'Target breath pace'}
                className="px-1.5 text-[11px] whitespace-nowrap"
              >
                {targetCadenceBpm.toFixed(1)} <span className={subtleText}>/m</span>
              </button>
              <button
                type="button"
                onClick={() => onNudgeCadence(0.5)}
                disabled={targetCadenceBpm >= 7.5}
                aria-label="Faster breathing pace"
                className="px-2.5 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
              >
                <Plus size={11} />
              </button>
            </div>

            <div
              role="group"
              aria-label="Session length"
              className={`inline-flex items-center p-0.5 rounded-xl border ${
                isDarkMode ? 'bg-[#070d18] border-slate-800/90' : 'bg-slate-100 border-slate-200'
              }`}
            >
              {DURATION_OPTIONS.map(opt => {
                const active = drillDurationSec === opt.sec;
                return (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => onSelectDuration(opt.sec)}
                    disabled={gameMode === 'PLAYING' || gameMode === 'COUNTDOWN'}
                    aria-pressed={active}
                    className={`px-2.5 py-1 text-[11px] font-mono rounded-lg transition-colors whitespace-nowrap disabled:opacity-45 ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-slate-900 shadow-xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Quiet Chimes + Primary CTA with inline progress */}
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onToggleChimes}
              aria-pressed={chimesOn}
              title={chimesOn ? 'Mute breath catch chimes' : 'Enable subtle breath catch chimes'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                chimesOn
                  ? isDarkMode
                    ? 'bg-teal-500/15 border-teal-500/45 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-[#070d18] border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              {chimesOn ? <Bell size={12} /> : <BellOff size={12} />}
              <span>Chimes</span>
            </button>

            {gameMode === 'PLAYING' ? (
              <button
                type="button"
                onClick={onStopDrill}
                className={`relative overflow-hidden inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border text-xs font-mono font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  isDarkMode
                    ? 'border-teal-500/45 bg-slate-900 text-teal-200 hover:border-rose-400/60'
                    : 'border-teal-500 bg-white text-teal-900 hover:border-rose-500'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${
                    isDarkMode ? 'bg-teal-500/20' : 'bg-teal-500/15'
                  }`}
                  style={{ width: `${elapsedPct}%` }}
                />
                <Square size={11} fill="currentColor" className="relative z-10" />
                <span className="relative z-10">
                  {minsLeft}:{secsLeft} · Finish
                </span>
              </button>
            ) : gameMode === 'COUNTDOWN' ? (
              <button
                type="button"
                onClick={onStopDrill}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-mono font-semibold transition-colors whitespace-nowrap ${
                  isDarkMode
                    ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                    : 'border-amber-400 bg-amber-50 text-amber-900'
                }`}
              >
                <X size={12} />
                <span>Cancel ({countdownSec}s)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartDrill(drillId)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Play size={12} fill="currentColor" />
                <span>Start {Math.round(drillDurationSec / 60)}m</span>
              </button>
            )}
          </div>
        </div>

        <div className={`pt-2 border-t text-[11px] leading-snug ${isDarkMode ? 'border-slate-800/75 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
          {INTUITIVE_DRILL_HINTS[drillId]}
        </div>
      </div>
    </div>
  );
};
