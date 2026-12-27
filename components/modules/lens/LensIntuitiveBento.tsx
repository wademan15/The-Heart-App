import React, { useCallback, useRef } from 'react';
import { Bookmark, Pause, Play, Square, Volume2, VolumeX, Wind, X } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { ActionSegmentedControl } from '../../shared/ModuleTemplatePrimitives';
import {
  LENS_RING_BEATS,
  SEG_ACCEL,
  SEG_ALT,
  SEG_DECEL,
  type LensQualityState,
  type LensTrendPoint,
  type LensWindowMode
} from '../../../services/lensDsp';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  buildLensIntuitiveCoachingLine,
  computeWaveSmoothnessPct,
  drawIntuitiveBeatWaveRibbonCanvas,
  drawIntuitiveSmoothnessHaloCanvas,
  evaluateGenuineCalmCheck
} from './lensIntuitiveCanvas';

interface LensIntuitiveBentoProps {
  quality: LensQualityState;
  pip: number;
  pasValue: number;
  meanRunLength: number;
  windowRmssd: number;
  ringCount: number;
  ringClasses: Uint8Array;
  ringNormDelta: Float32Array;
  trendPoints: ReadonlyArray<LensTrendPoint>;
  baselinePas: number | null;
  baselinePip: number | null;
  isSessionBaseline: boolean;
  windowMode: LensWindowMode;
  isFrozen: boolean;
  canSaveBaseline: boolean;
  hasActiveBaseline: boolean;
  pacerLinkAvailable: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  linkedOrbScale: number | null;
  audioActive: boolean;
  statusNotice: { text: string; tone: 'amber' | 'teal' } | null;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onChangeWindowMode: (m: LensWindowMode) => void;
  onToggleBaseline: () => void;
  onToggleFreeze: () => void;
  onTogglePacer: () => void;
  onOpenBreathPacer?: () => void;
  onToggleAudio: () => void;
  onDismissNotice: () => void;
}

export const LensIntuitiveBento: React.FC<LensIntuitiveBentoProps> = ({
  quality: qualityNow,
  pip: pipNow,
  pasValue: pasValueNow,
  meanRunLength: meanRunLengthNow,
  windowRmssd: windowRmssdNow,
  ringCount,
  ringClasses,
  ringNormDelta,
  trendPoints,
  baselinePas,
  baselinePip,
  isSessionBaseline,
  windowMode,
  isFrozen,
  canSaveBaseline,
  hasActiveBaseline,
  pacerLinkAvailable,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  linkedOrbScale,
  audioActive,
  statusNotice,
  isDarkMode,
  isHidden,
  isPowered,
  onChangeWindowMode,
  onToggleBaseline,
  onToggleFreeze,
  onTogglePacer,
  onOpenBreathPacer,
  onToggleAudio,
  onDismissNotice
}) => {
  // The printed numbers turn over together; the ring and the ribbon follow every beat
  const { pip, pasValue, meanRunLength, windowRmssd, quality } = useCalmReadout({
    pip: pipNow,
    pasValue: pasValueNow,
    meanRunLength: meanRunLengthNow,
    windowRmssd: windowRmssdNow,
    quality: qualityNow
  });
  const s = getIntuitiveBentoSurface(isDarkMode);

  const smoothnessPct = computeWaveSmoothnessPct(
    pip,
    pasValue,
    quality.calibrated,
    quality.hasSignal,
    quality.isFlatline
  );
  const baselineSmoothPct =
    baselinePas !== null && baselinePip !== null
      ? computeWaveSmoothnessPct(baselinePip, baselinePas, true, true, false)
      : null;
  const deltaSmoothPct =
    smoothnessPct !== null && baselineSmoothPct !== null ? smoothnessPct - baselineSmoothPct : null;

  const calmCheck = evaluateGenuineCalmCheck(smoothnessPct, windowRmssd, quality.paradoxFlag);
  const coach = buildLensIntuitiveCoachingLine({
    hasSignal: quality.hasSignal,
    isStale: quality.isStale,
    isFlatline: quality.isFlatline,
    calibrated: quality.calibrated,
    beatsRemaining: quality.beatsRemaining,
    sqiGated: quality.sqiGated,
    paradoxFlag: quality.paradoxFlag,
    smoothnessPct,
    deltaSmoothPct,
    hasSessionBaseline: isSessionBaseline
  });

  const haloRef = useRef({
    isDarkMode,
    hasSignal: quality.hasSignal,
    isFlatline: quality.isFlatline,
    calibrated: quality.calibrated,
    warmupPct: quality.warmupPct,
    smoothnessPct,
    ringCount,
    ringClasses,
    ringNormDelta,
    breathOrbScale: linkedOrbScale
  });
  haloRef.current = {
    isDarkMode,
    hasSignal: quality.hasSignal,
    isFlatline: quality.isFlatline,
    calibrated: quality.calibrated,
    warmupPct: quality.warmupPct,
    smoothnessPct,
    ringCount,
    ringClasses,
    ringNormDelta,
    breathOrbScale: linkedOrbScale
  };

  const ribbonRef = useRef({
    isDarkMode,
    ringCount,
    ringClasses,
    ringNormDelta,
    trendPoints,
    baselineSmoothPct
  });
  ribbonRef.current = {
    isDarkMode,
    ringCount,
    ringClasses,
    ringNormDelta,
    trendPoints,
    baselineSmoothPct
  };

  const handleDrawHalo = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const cur = haloRef.current;
    drawIntuitiveSmoothnessHaloCanvas({
      ctx,
      width,
      height,
      ...cur,
      segDecel: SEG_DECEL,
      segAccel: SEG_ACCEL,
      segAlt: SEG_ALT,
      ringTotalSlots: LENS_RING_BEATS,
      elapsed
    });
  }, []);

  const handleDrawRibbon = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const cur = ribbonRef.current;
    const smoothPts = cur.trendPoints.map(pt => ({
      t: pt.t,
      smoothnessPct: computeWaveSmoothnessPct(pt.pip, pt.pas, true, true, false) ?? 50
    }));
    drawIntuitiveBeatWaveRibbonCanvas({
      ctx,
      width,
      height,
      isDarkMode: cur.isDarkMode,
      ringCount: cur.ringCount,
      ringClasses: cur.ringClasses,
      ringNormDelta: cur.ringNormDelta,
      segAlt: SEG_ALT,
      trendSmoothPts: smoothPts,
      baselineSmoothPct: cur.baselineSmoothPct
    });
  }, []);

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice
        notice={statusNotice?.text ?? null}
        onDismiss={onDismissNotice}
        isDarkMode={isDarkMode}
      />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coach}
        primary={
          pacerLinkAvailable ? (
            <button data-breath-twin="true"
              type="button"
              onClick={onTogglePacer}
              className={`h-8 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                linkedPacerRunning
                  ? isDarkMode
                    ? 'border-violet-500/50 bg-violet-950/40 text-violet-200'
                    : 'border-violet-500 bg-violet-50 text-violet-800'
                  : isDarkMode
                    ? 'border-teal-500/60 bg-teal-950/60 text-teal-200 hover:bg-teal-900/60'
                    : 'border-teal-600/60 bg-teal-600 text-white hover:bg-teal-700'
              }`}
            >
              {linkedPacerRunning ? <Square size={11} /> : <Wind size={12} />}
              {linkedPacerRunning
                ? `${linkedPhaseLabel ?? 'Pacer'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''}`
                : 'Pace 6/min'}
            </button>
          ) : undefined
        }
        controls={
          <ActionSegmentedControl<LensWindowMode>
            ariaLabel="Analysis window"
            options={[
              { value: '2M', label: '2 min' },
              { value: '5M', label: '5 min' },
              { value: 'ALL', label: 'Session' }
            ]}
            value={windowMode}
            onChange={onChangeWindowMode}
            accent="emerald"
            isDarkMode={isDarkMode}
          />
        }
        utilities={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleBaseline}
              disabled={!hasActiveBaseline && !canSaveBaseline}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 transition disabled:opacity-45 disabled:cursor-not-allowed ${
                hasActiveBaseline
                  ? isDarkMode
                    ? 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                    : 'border-amber-400 bg-amber-50 text-amber-900'
                  : `${s.innerSurface} ${s.headingText}`
              }`}
            >
              {hasActiveBaseline ? <X size={12} /> : <Bookmark size={12} />}
              {hasActiveBaseline ? 'Clear calm' : 'Save calm'}
            </button>

            <button
              type="button"
              onClick={onToggleFreeze}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 ${
                isFrozen
                  ? isDarkMode
                    ? 'border-sky-500/50 bg-sky-950/40 text-sky-200'
                    : 'border-sky-400 bg-sky-50 text-sky-800'
                  : `${s.innerSurface} ${s.subtleText}`
              }`}
            >
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume' : 'Pause'}
            </button>

            <button
              type="button"
              onClick={onToggleAudio}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 ${
                audioActive
                  ? isDarkMode
                    ? 'border-teal-500/50 bg-teal-950/40 text-teal-200'
                    : 'border-teal-500 bg-teal-50 text-teal-800'
                  : `${s.innerSurface} ${s.subtleText}`
              }`}
            >
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              Sound
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Card: 72-Beat Smoothness Halo */}
        <IntuitiveBentoCard
          title="Wave smoothness"
          caption="Last 72 beats · smooth waves in teal/sky, quick flip steps lifted outward"
          rightHeader={
            smoothnessPct !== null ? (
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                  smoothnessPct >= 70
                    ? isDarkMode
                      ? 'border-teal-500/40 text-teal-300'
                      : 'border-teal-500/40 text-teal-700'
                    : isDarkMode
                      ? 'border-amber-500/40 text-amber-300'
                      : 'border-amber-500/40 text-amber-700'
                }`}
              >
                {smoothnessPct}% smooth
              </span>
            ) : undefined
          }
          isDarkMode={isDarkMode}
        >
          <div className="w-full h-[212px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawHalo}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="72-beat wave smoothness halo"
            />
          </div>

          <div className="flex flex-col gap-1.5 mt-1">
            <div className={`flex items-center justify-between text-[11px] ${s.subtleText}`}>
              <span>{quality.calibrated ? 'Smooth flow meter' : 'Warming up wave check'}</span>
              <span className="font-mono tabular-nums">
                {quality.calibrated && smoothnessPct !== null
                  ? baselineSmoothPct !== null
                    ? `mark ${baselineSmoothPct}%`
                    : `${smoothnessPct}%`
                  : `${Math.round(quality.warmupPct)}%`}
              </span>
            </div>
            <SegmentedReserveBar
              pct={quality.calibrated ? smoothnessPct : Math.round(quality.warmupPct)}
              isDarkMode={isDarkMode}
              ariaLabel="Wave smoothness score"
            />
          </div>
        </IntuitiveBentoCard>

        {/* Right Stage: Live Beat-Step Wave Ribbon + Twin Tiles */}
        <IntuitiveBentoCard
          title="Live beat-step wave"
          caption="Follows whether your heart flows across several beats or flip-flops every single beat"
          rightHeader={
            onOpenBreathPacer ? (
              <button
                type="button"
                onClick={onOpenBreathPacer}
                className={`inline-flex items-center gap-1 text-[11px] font-medium hover:underline whitespace-nowrap shrink-0 ${
                  isDarkMode ? 'text-teal-300' : 'text-teal-700'
                }`}
              >
                <Wind size={11} /> Breath guide
              </button>
            ) : undefined
          }
          isDarkMode={isDarkMode}
        >
          <div
            className={`w-full h-[160px] rounded-xl border overflow-hidden ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800/80' : 'bg-white border-slate-200'
            }`}
          >
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawRibbon}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Live beat-step wave ribbon and smoothness trend"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1 min-w-0">
            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className={`text-[11px] font-medium ${s.subtleText}`}>Avg wave length</div>
              <div className={`mt-1 text-lg font-bold tabular-nums ${s.headingText}`}>
                {quality.calibrated && Number.isFinite(meanRunLength) && meanRunLength > 0
                  ? `${meanRunLength.toFixed(1)} beats`
                  : '--'}
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {quality.calibrated
                  ? '3+ beats per wave reflects calm breath pacing'
                  : 'Gathering 60 steady heartbeats'}
              </div>
            </div>

            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-medium ${s.subtleText}`}>Genuine calm check</span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                    calmCheck.tone === 'teal'
                      ? isDarkMode
                        ? 'bg-teal-950/60 text-teal-300'
                        : 'bg-teal-50 text-teal-700'
                      : calmCheck.tone === 'amber'
                        ? isDarkMode
                          ? 'bg-amber-950/60 text-amber-300'
                          : 'bg-amber-50 text-amber-800'
                        : isDarkMode
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {calmCheck.tone === 'teal' ? 'Clear' : calmCheck.tone === 'amber' ? 'Watch' : 'Wait'}
                </span>
              </div>
              <div className={`mt-1 text-sm font-bold ${s.headingText}`}>{calmCheck.label}</div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>{calmCheck.detail}</div>
            </div>
          </div>
        </IntuitiveBentoCard>
      </div>
    </div>
  );
};
