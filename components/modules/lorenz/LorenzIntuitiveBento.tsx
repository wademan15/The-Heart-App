import React, { useCallback } from 'react';
import { Camera, RotateCw, Snowflake, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import { ThreeSceneHandles, ThreeStage } from '../../shared/ThreeStage';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  IntuitiveDerivedRrNoticeCard,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  buildLorenzIntuitiveCoaching,
  computeLorenzIntuitiveSummary,
  drawLorenzClarityDialCanvas
} from './lorenzIntuitiveCanvas';
import type { LorenzColorMode, LorenzViewMode } from '../../../services/lorenzDsp';
import type { TakensState } from '../../../services/takensAnalytics';

interface LorenzIntuitiveBentoProps {
  ready: boolean;
  state: TakensState;
  d2: number | null;
  predictability: number;
  lle: number | null;
  netInfoFlow?: number;
  infoFlowReady?: boolean;
  beatsAvailable: number;
  minBeats: number;
  warmupPct: number;
  hasSignal: boolean;
  sqiGated: boolean;
  isStale: boolean;
  isDerivedRr: boolean;
  view: LorenzViewMode;
  onChangeView: (v: LorenzViewMode) => void;
  colorMode: LorenzColorMode;
  onChangeColorMode: (m: LorenzColorMode) => void;
  autoOrbit: boolean;
  onToggleAutoOrbit: () => void;
  hasGhost: boolean;
  canFreezeBaseline: boolean;
  onToggleGhost: () => void;
  pacerRunning: boolean;
  onTogglePacer: () => void;
  audioActive: boolean;
  onToggleAudio: () => void;
  onSnapshot: () => void;
  specLabel: string;
  onInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDraw2D: (frame: CanvasDrawContext) => void;
  on2DPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  on2DPointerLeave: () => void;
  stageWrapRef: React.RefObject<HTMLDivElement | null>;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const LorenzIntuitiveBento: React.FC<LorenzIntuitiveBentoProps> = ({
  ready,
  state,
  d2,
  predictability,
  lle,
  netInfoFlow,
  infoFlowReady,
  beatsAvailable,
  minBeats,
  warmupPct,
  hasSignal,
  sqiGated,
  isStale,
  isDerivedRr,
  view,
  onChangeView,
  colorMode,
  onChangeColorMode,
  autoOrbit,
  onToggleAutoOrbit,
  hasGhost,
  canFreezeBaseline,
  onToggleGhost,
  pacerRunning,
  onTogglePacer,
  audioActive,
  onToggleAudio,
  onSnapshot,
  specLabel,
  onInit3D,
  onDraw2D,
  on2DPointerMove,
  on2DPointerLeave,
  stageWrapRef,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const effectiveView: '3d' | 'xy' = view === '3d' ? '3d' : 'xy';
  const effectiveColor: LorenzColorMode =
    colorMode === 'scalingAlpha' ? 'infoFlow' : colorMode;

  const summary = useCalmReadout(computeLorenzIntuitiveSummary({
    ready,
    state,
    d2,
    predictability,
    lle,
    netInfoFlow,
    infoFlowReady,
    sqiGated,
    isStale,
    isDerivedRr
  }));

  const coaching = buildLorenzIntuitiveCoaching({
    summary,
    beatsAvailable,
    minBeats,
    warmupPct,
    hasSignal,
    sqiGated,
    isStale,
    isDerivedRr,
    pacerRunning
  });

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      drawLorenzClarityDialCanvas(frame, {
        pct: summary.loopClarityPct,
        warmupPct,
        tierTone: summary.tierTone,
        isDarkMode
      });
    },
    [summary.loopClarityPct, summary.tierTone, warmupPct, isDarkMode]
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
            <button data-breath-twin="true"
              type="button"
              onClick={onTogglePacer}
              className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                pacerRunning
                  ? isDarkMode
                    ? 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                    : 'bg-teal-700 text-white hover:bg-teal-800'
                  : isDarkMode
                    ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                    : 'bg-teal-600 text-white hover:bg-teal-700'
              }`}
            >
              {pacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={13} />}
              <span>{pacerRunning ? 'Stop Guide' : 'Start 6/min Breath Guide'}</span>
            </button>
            <div
              role="group"
              aria-label="Rhythm shape view"
              className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button
                type="button"
                onClick={() => onChangeView('3d')}
                className={pillCls(effectiveView === '3d')}
              >
                3D Shape
              </button>
              <button
                type="button"
                onClick={() => onChangeView('xy')}
                className={pillCls(effectiveView === 'xy')}
              >
                Flat Slice
              </button>
            </div>
          </>
        }
        controls={
          <>
            <div
              role="group"
              aria-label="Ribbon color mode"
              className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button
                type="button"
                onClick={() => onChangeColorMode('infoFlow')}
                className={pillCls(effectiveColor === 'infoFlow')}
              >
                Flow
              </button>
              <button
                type="button"
                onClick={() => onChangeColorMode('accel')}
                className={pillCls(effectiveColor === 'accel')}
              >
                Speed
              </button>
              <button
                type="button"
                onClick={() => onChangeColorMode('age')}
                className={pillCls(effectiveColor === 'age')}
              >
                Time
              </button>
            </div>
            <button
              type="button"
              onClick={onToggleGhost}
              disabled={!hasGhost && !canFreezeBaseline}
              className={`${utilBtnCls(hasGhost)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Snowflake size={12} />
              <span>{hasGhost ? 'Clear Outline' : 'Keep Outline'}</span>
            </button>
          </>
        }
        utilities={
          <>
            {effectiveView === '3d' && (
              <button type="button" onClick={onToggleAutoOrbit} className={utilBtnCls(autoOrbit)}>
                <RotateCw size={12} />
                <span>Slow Orbit</span>
              </button>
            )}
            <button type="button" onClick={onToggleAudio} className={utilBtnCls(audioActive)}>
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Chord</span>
            </button>
            <button type="button" onClick={onSnapshot} className={utilBtnCls(false)}>
              <Camera size={12} />
              <span>Save Picture</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="RHYTHM LOOP CLARITY"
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
          <div className="w-full h-[196px] sm:h-[212px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Rhythm loop clarity percentage dial"
            />
          </div>

          <div className="flex flex-col gap-2">
            {!summary.ready && hasSignal && !sqiGated && !isDerivedRr && (
              <div className="flex flex-col gap-1">
                <div className={`flex items-center justify-between text-[10px] font-medium ${subtleText}`}>
                  <span>Gathering beats</span>
                  <span>
                    {Math.min(beatsAvailable, minBeats)} of {minBeats}
                  </span>
                </div>
                <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-full rounded-full bg-teal-500 transition-all duration-500"
                    style={{ width: `${Math.max(4, Math.min(100, warmupPct))}%` }}
                  />
                </div>
              </div>
            )}
            <SegmentedReserveBar
              pct={summary.loopClarityPct}
              isDarkMode={isDarkMode}
              ariaLabel="Rhythm loop clarity reserve gauge"
            />
          </div>
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {isDerivedRr ? (
            <IntuitiveDerivedRrNoticeCard featureTitle="3D Rhythm Shape" isDarkMode={isDarkMode} />
          ) : (
            <IntuitiveBentoCard
              title={
                effectiveView === '3d'
                  ? 'LIVE 3D HEART RHYTHM SHAPE'
                  : 'FLAT RHYTHM SLICE (THIS BEAT VS NEXT)'
              }
              rightHeader={
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                  {specLabel}
                </span>
              }
              isDarkMode={isDarkMode}
            >
              <div ref={stageWrapRef} className="w-full min-w-0">
                {effectiveView === '3d' ? (
                  <ThreeStage
                    onInit={onInit3D}
                    cameraPosition={[3.4, 2.5, 3.8]}
                    cameraTarget={[0, 0, 0]}
                    autoRotate={false}
                    autoRotateSpeed={0.25}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    heightClass="h-[244px] sm:h-[260px]"
                    specLabel={specLabel}
                  />
                ) : (
                  <div
                    className="relative w-full h-[244px] sm:h-[260px] cursor-crosshair"
                    onPointerMove={on2DPointerMove}
                    onPointerLeave={on2DPointerLeave}
                  >
                    <CanvasStage
                      themed
                      onDraw={onDraw2D}
                      mode="continuous"
                      maxFps={60}
                      isMinimized={isHidden}
                      isPowered={isPowered}
                      ariaLabel="Flat view of the heart rhythm shape"
                    />
                  </div>
                )}
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="SHAPE CHARACTER" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.shapeCharacter}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.shapeSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="NEXT-BEAT FLOW" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.nextBeatFlowValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.nextBeatFlowSub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
