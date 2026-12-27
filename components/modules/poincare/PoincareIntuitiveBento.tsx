import React, { useCallback, useRef } from 'react';
import { Bookmark, Pause, Play, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { ActionSegmentedControl } from '../../shared/ModuleTemplatePrimitives';
import { POINCARE_ELLIPSE_SCALE, POINCARE_MIN_ELLIPSE_PAIRS } from '../../../services/poincareDsp';
import type { PoincareBaseline, PoincareStats } from '../../../services/poincareAnalysis';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';
import {
  buildPoincareIntuitiveCoachingLine,
  computeBeatFlexibilityPct,
  computeSlowingSharePct,
  drawIntuitiveBeatCloudCanvas,
  drawIntuitiveFlexSessionCanvas,
  translateCloudShapeIntuitive
} from './poincareIntuitiveCanvas';

type TrailWindow = 30 | 60 | 120;
type CompareMode = 'off' | 'rest' | 'last';

interface PoincareIntuitiveBentoProps {
  hasSignal: boolean;
  sqiGated: boolean;
  hasLocal: boolean;
  hasExtended: boolean;
  isFrozen: boolean;
  stats: PoincareStats;
  sd1: number;
  sd2: number;
  dSd1Pct: number | null;
  espererClass: string;
  guzikGiPct: number | null;
  hraDefined: boolean;
  reference: PoincareBaseline | null;
  refName: string;
  compare: CompareMode;
  hasRestBaseline: boolean;
  hasLastBaseline: boolean;
  trailWindow: TrailWindow;
  trend: ReadonlyArray<{ t: number; sd1: number; ratio: number }>;
  canSaveBaseline: boolean;
  confirmOverwrite: boolean;
  canStartLinkedPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  audioActive: boolean;
  statusNotice: { text: string; tone: 'amber' | 'cyan' } | null;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onChangeTrailWindow: (w: TrailWindow) => void;
  onChangeCompare: (c: CompareMode) => void;
  onToggleFreeze: () => void;
  onSaveRest: () => void;
  onTogglePacer: () => void;
  onOpenBreathPacer?: () => void;
  onToggleAudio: () => void;
  onDismissNotice: () => void;
}

export const PoincareIntuitiveBento: React.FC<PoincareIntuitiveBentoProps> = ({
  hasSignal,
  sqiGated,
  hasLocal,
  hasExtended,
  isFrozen,
  stats,
  sd1: sd1Now,
  sd2: sd2Now,
  dSd1Pct: dSd1PctNow,
  espererClass,
  guzikGiPct: guzikGiPctNow,
  hraDefined,
  reference,
  refName,
  compare,
  hasRestBaseline,
  hasLastBaseline,
  trailWindow,
  trend,
  canSaveBaseline,
  confirmOverwrite,
  canStartLinkedPacer,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  audioActive,
  statusNotice,
  isDarkMode,
  isHidden,
  isPowered,
  onChangeTrailWindow,
  onChangeCompare,
  onToggleFreeze,
  onSaveRest,
  onTogglePacer,
  onOpenBreathPacer,
  onToggleAudio,
  onDismissNotice
}) => {
  // The printed numbers turn over together; the cloud itself follows every beat
  const { sd1, sd2, dSd1Pct, guzikGiPct, validCount } = useCalmReadout({
    sd1: sd1Now,
    sd2: sd2Now,
    dSd1Pct: dSd1PctNow,
    guzikGiPct: guzikGiPctNow,
    validCount: stats.validCount
  });
  const s = getIntuitiveBentoSurface(isDarkMode);
  const chart = useChartColors();
  const waveHoverRef = useRef<number | null>(null);

  const flexPct = computeBeatFlexibilityPct(sd1, hasLocal, hasSignal);
  const shape = translateCloudShapeIntuitive(espererClass, hasExtended);
  const slowingShare = computeSlowingSharePct(guzikGiPct, hraDefined);
  const speedingShare = 100 - slowingShare;

  const coach = buildPoincareIntuitiveCoachingLine({
    hasSignal,
    sqiGated,
    hasLocal,
    validCount,
    minPairs: POINCARE_MIN_ELLIPSE_PAIRS,
    dSd1Pct,
    refName,
    sd1Ms: sd1
  });

  const cloudRef = useRef({
    isDarkMode,
    hasSignal,
    sqiGated,
    hasLocal,
    meanRr: stats.meanRr,
    sd1,
    sd2,
    pairs: stats.pairs,
    reference,
    referenceLabel: compare === 'last' ? 'Last session oval' : 'Your Saved Calm Oval',
    trailWindow,
    breathPhaseLabel: linkedPacerRunning ? linkedPhaseLabel : null
  });
  cloudRef.current = {
    isDarkMode,
    hasSignal,
    sqiGated,
    hasLocal,
    meanRr: stats.meanRr,
    sd1,
    sd2,
    pairs: stats.pairs,
    reference,
    referenceLabel: compare === 'last' ? 'Last session oval' : 'Your Saved Calm Oval',
    trailWindow,
    breathPhaseLabel: linkedPacerRunning ? linkedPhaseLabel : null
  };

  const waveRef = useRef({
    isDarkMode,
    sqiGated,
    trend
  });
  waveRef.current = { isDarkMode, sqiGated, trend };

  const handleDrawCloud = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    drawIntuitiveBeatCloudCanvas({
      ctx,
      width,
      height,
      ...cloudRef.current,
      ellipseScale: POINCARE_ELLIPSE_SCALE,
      elapsed
    });
  }, []);

  const handleDrawWave = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    drawIntuitiveFlexSessionCanvas({
      ctx,
      width,
      height,
      ...waveRef.current,
      hoverRelX: waveHoverRef.current
    });
  }, []);

  const flexTier =
    flexPct == null
      ? 'Warming up'
      : flexPct >= 68
        ? 'Open & flexible'
        : flexPct >= 42
          ? 'Balanced'
          : 'Compact cluster';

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
          (canStartLinkedPacer || linkedPacerRunning) ? (
            <button data-breath-twin="true"
              type="button"
              onClick={onTogglePacer}
              className={`h-8 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                linkedPacerRunning
                  ? isDarkMode
                    ? 'border-teal-500/50 bg-teal-950/40 text-teal-200'
                    : 'border-teal-500 bg-teal-50 text-teal-800'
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
          <div className="flex flex-wrap items-center gap-2">
            <ActionSegmentedControl<TrailWindow>
              ariaLabel="Beat history trail"
              options={[
                { value: 30, label: '30 beats' },
                { value: 60, label: '60 beats' },
                { value: 120, label: '120 beats' }
              ]}
              value={trailWindow}
              onChange={onChangeTrailWindow}
              accent="cyan"
              isDarkMode={isDarkMode}
            />

            <ActionSegmentedControl<CompareMode>
              ariaLabel="Compare oval"
              options={[
                { value: 'off', label: 'Live only' },
                { value: 'rest', label: hasRestBaseline ? 'Calm ref' : 'No calm ref' },
                { value: 'last', label: hasLastBaseline ? 'Last session' : 'No prior' }
              ]}
              value={compare}
              onChange={onChangeCompare}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          </div>
        }
        utilities={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onSaveRest}
              disabled={!canSaveBaseline}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 transition disabled:opacity-45 disabled:cursor-not-allowed ${
                confirmOverwrite
                  ? isDarkMode
                    ? 'border-amber-500/60 bg-amber-950/45 text-amber-200'
                    : 'border-amber-500 bg-amber-50 text-amber-900'
                  : `${s.innerSurface} ${s.headingText}`
              }`}
            >
              <Bookmark size={12} />
              {confirmOverwrite ? 'Tap to update' : hasRestBaseline ? 'Update Calm' : 'Save Calm'}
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

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,320px)_1fr] gap-3.5 min-w-0">
        {/* Left Card: Beat Flexibility + Slowing/Speeding Balance + Shape + Wave */}
        <IntuitiveBentoCard
          title="Beat flexibility"
          caption={flexTier}
          rightHeader={
            flexPct != null ? (
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                  isDarkMode
                    ? 'border-teal-500/40 text-teal-300'
                    : 'border-teal-500/40 text-teal-700'
                }`}
              >
                {dSd1Pct !== null
                  ? `${dSd1Pct >= 0 ? '+' : ''}${Math.round(dSd1Pct)}% vs ref`
                  : `${Math.round(sd1)} ms swing`}
              </span>
            ) : undefined
          }
          isDarkMode={isDarkMode}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className={`text-3xl font-bold tabular-nums tracking-tight ${s.headingText}`}>
              {flexPct !== null ? `${flexPct}%` : '--'}
            </span>
            <span className={`text-[11px] ${s.subtleText}`}>
              {hasLocal ? `${validCount} clean beats` : `Collecting (${validCount}/${POINCARE_MIN_ELLIPSE_PAIRS})`}
            </span>
          </div>

          <SegmentedReserveBar pct={flexPct} isDarkMode={isDarkMode} ariaLabel="Beat flexibility meter" />

          {/* Slowing vs. Speeding Balance */}
          <div className={`rounded-xl border px-3 py-2.5 flex flex-col gap-1.5 mt-1 ${s.innerSurface}`}>
            <div className="flex items-center justify-between text-[11px]">
              <span className={isDarkMode ? 'text-teal-300 font-medium' : 'text-teal-700 font-medium'}>
                Slowing {slowingShare}%
              </span>
              <span className={s.subtleText}>Balance</span>
              <span className={isDarkMode ? 'text-sky-300 font-medium' : 'text-sky-700 font-medium'}>
                Speeding {speedingShare}%
              </span>
            </div>
            <div className={`h-2 w-full rounded-full overflow-hidden flex ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className={isDarkMode ? 'bg-teal-400 transition-all duration-500' : 'bg-teal-600 transition-all duration-500'}
                style={{ width: `${slowingShare}%` }}
              />
              <div
                className={isDarkMode ? 'bg-sky-400 transition-all duration-500' : 'bg-sky-600 transition-all duration-500'}
                style={{ width: `${speedingShare}%` }}
              />
            </div>
            <div className={`text-[10px] leading-snug ${s.subtleText}`}>
              Calm rest usually leans slightly toward slowing down between beats.
            </div>
          </div>

          {/* Cloud Shape Tile */}
          <div className={`rounded-xl border px-3 py-2 flex flex-col gap-0.5 ${s.innerSurface}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-medium ${s.subtleText}`}>Cloud shape</span>
              <span className={`text-xs font-semibold ${s.headingText}`}>{shape.label}</span>
            </div>
            <p className={`text-[11px] leading-snug ${s.subtleText}`}>{shape.summary}</p>
          </div>

          {/* Session Flexibility Wave */}
          <div
            className={`w-full h-[90px] rounded-xl border overflow-hidden cursor-crosshair ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
            }`}
            onPointerMove={e => {
              const r = e.currentTarget.getBoundingClientRect();
              waveHoverRef.current = (e.clientX - r.left) / Math.max(1, r.width);
            }}
            onPointerLeave={() => {
              waveHoverRef.current = null;
            }}
          >
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawWave}
              isMinimized={isHidden}
              isPowered={isPowered}
              themed
              ariaLabel="Session flexibility wave"
            />
          </div>
        </IntuitiveBentoCard>

        {/* Right Card: Live Beat-to-Beat Cloud */}
        <IntuitiveBentoCard
          title="Live beat-to-beat cloud"
          caption="Wider oval away from the diagonal means freer beat-to-beat flexibility"
          mobilePrimaryPicture
          rightHeader={
            <div className="flex items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ background: chart.heart }} />
                <span className={s.subtleText}>Live</span>
              </span>
              {reference && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 border-t-2 border-dashed" style={{ borderColor: chart.neutral }} />
                  <span className={s.subtleText}>Saved calm</span>
                </span>
              )}
            </div>
          }
          isDarkMode={isDarkMode}
        >
          <div
            className={`w-full h-[296px] rounded-xl border overflow-hidden ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
            }`}
          >
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawCloud}
              isMinimized={isHidden}
              isPowered={isPowered}
              themed
              ariaLabel="Live beat-to-beat heartbeat cloud"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1 min-w-0">
            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className={`text-[11px] font-medium ${s.subtleText}`}>Beat-to-beat width</div>
              <div className={`mt-1 text-lg font-bold tabular-nums ${s.headingText}`}>
                {hasLocal ? `${Math.round(sd1)} ms` : '--'}
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {hasLocal ? 'Side-to-side quickness between beats' : 'Gathering steady pairs'}
              </div>
            </div>

            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-medium ${s.subtleText}`}>Breath wave sweep</span>
                {onOpenBreathPacer && (
                  <button
                    type="button"
                    onClick={onOpenBreathPacer}
                    className={`inline-flex items-center gap-1 text-[11px] font-medium hover:underline whitespace-nowrap shrink-0 ${
                      isDarkMode ? 'text-teal-300' : 'text-teal-700'
                    }`}
                  >
                    <Wind size={11} /> Breath guide
                  </button>
                )}
              </div>
              <div className={`mt-1 text-lg font-bold tabular-nums ${s.headingText}`}>
                {hasLocal ? `${Math.round(sd2)} ms` : '--'}
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {hasLocal ? 'Overall stretch along slow breath cycles' : 'Expands cleanly with slow exhales'}
              </div>
            </div>
          </div>
        </IntuitiveBentoCard>
      </div>
    </div>
  );
};
