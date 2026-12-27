import React, { useCallback, useRef, useState } from 'react';
import { Orbit, Volume2, VolumeX, Wind } from 'lucide-react';
import { PROBE_MAX_CM, PROBE_MIN_CM, chartCmForX } from '../../../services/mcg_dipoleDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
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
  MCG_INTUITIVE_DISTANCE_PRESETS,
  drawMcgFieldDialCanvas,
  drawMcgIntuitiveDropoffCanvas,
  type McgCoachingTone,
  type McgIntuitiveStageMode,
  type McgIntuitiveSummary,
  type McgLiveCoaching
} from './mcgIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface McgIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  probeCm: number;
  effectiveAudioOn: boolean;
  masterMuted: boolean;
  audioNotice: string | null;
  showVectorLoop: boolean;
  calmMotion: boolean;
  pacerActive: boolean;
  hasBreathPacerControl: boolean;
  tiltStatusLabel: string | null;
  summary: McgIntuitiveSummary;
  coaching: McgLiveCoaching;
  onSetProbeCm: (cm: number) => void;
  onToggleAudio: () => void;
  onSpeakPlainProbe: () => void;
  onToggleVectorLoop: () => void;
  onToggleMotion: () => void;
  onToggleBreathPacer: () => void;
  onDismissAudioNotice: () => void;
  onInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDrawIntuitivePulse: (ctx: CanvasDrawContext) => void;
}

const badgeToneClass = (tone: McgCoachingTone, isDarkMode: boolean): string => {
  if (tone === 'teal') {
    return isDarkMode
      ? 'border-teal-500/40 bg-teal-950/35 text-teal-200'
      : 'border-teal-400/70 bg-teal-50 text-teal-800';
  }
  if (tone === 'amber') {
    return isDarkMode
      ? 'border-amber-500/40 bg-amber-950/35 text-amber-200'
      : 'border-amber-400/70 bg-amber-50 text-amber-900';
  }
  if (tone === 'sky') {
    return isDarkMode
      ? 'border-sky-500/40 bg-sky-950/35 text-sky-200'
      : 'border-sky-400/70 bg-sky-50 text-sky-800';
  }
  return isDarkMode
    ? 'border-slate-700 bg-slate-900/70 text-slate-300'
    : 'border-slate-300 bg-slate-100 text-slate-700';
};

export const McgIntuitiveBento: React.FC<McgIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  probeCm,
  effectiveAudioOn,
  masterMuted,
  audioNotice,
  showVectorLoop,
  calmMotion,
  pacerActive,
  hasBreathPacerControl,
  tiltStatusLabel,
  summary: liveSummary,
  coaching,
  onSetProbeCm,
  onToggleAudio,
  onSpeakPlainProbe,
  onToggleVectorLoop,
  onToggleMotion,
  onToggleBreathPacer,
  onDismissAudioNotice,
  onInit3D,
  onDrawIntuitivePulse
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<McgIntuitiveStageMode>('3d');
  const [hoverCm, setHoverCm] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const phaseRef = useRef(0);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };
  const dropoffRef = useRef({ probeCm, hoverCm, isDarkMode });
  dropoffRef.current = { probeCm, hoverCm, isDarkMode };

  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawMcgFieldDialCanvas(ctx, width, height, {
      pct: cur.nearFieldSharePct,
      tierTone: cur.tierTone,
      active: cur.pulseDrivePct !== 0,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const drawDropoff = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const { probeCm: p, hoverCm: h, isDarkMode: dark } = dropoffRef.current;
    drawMcgIntuitiveDropoffCanvas(ctx, width, height, {
      probeCm: p,
      hoverCm: h,
      isDarkMode: dark
    });
  }, []);

  const pillGroupClass = isDarkMode
    ? 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-0.5'
    : 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-100 p-0.5';

  const activePillClass = isDarkMode
    ? 'bg-teal-500/20 text-teal-200 border border-teal-500/40'
    : 'bg-white text-teal-800 border border-teal-400/70 shadow-2xs';

  const amberActivePillClass = isDarkMode
    ? 'bg-amber-500/20 text-amber-200 border border-amber-400/45'
    : 'bg-amber-50 text-amber-900 border border-amber-400 shadow-2xs';

  const idlePillClass = isDarkMode
    ? 'text-slate-400 hover:text-slate-200 border border-transparent'
    : 'text-slate-600 hover:text-slate-900 border border-transparent';

  const pointerCm = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return chartCmForX(e.clientX - rect.left, rect.width);
  };

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              onClick={onToggleAudio}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                effectiveAudioOn
                  ? isDarkMode
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                  : isDarkMode
                    ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                    : 'bg-cyan-600 hover:bg-cyan-700 text-white'
              }`}
            >
              {effectiveAudioOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>{effectiveAudioOn ? 'Stop Field Tone' : 'Play Field Tone'}</span>
            </button>

            <div role="group" aria-label="Magnetic field view" className={pillGroupClass}>
              {(
                [
                  { id: '3d', label: '3D Field Bubble' },
                  { id: 'dropoff', label: 'Distance Drop-Off' },
                  { id: 'pulse', label: 'Pulse Wave' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={stageMode === opt.id}
                  onClick={() => setStageMode(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    stageMode === opt.id ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div role="group" aria-label="Distance presets" className={pillGroupClass}>
              {MCG_INTUITIVE_DISTANCE_PRESETS.map(preset => {
                const active = Math.abs(probeCm - preset.cm) <= 1;
                return (
                  <button
                    key={preset.cm}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSetProbeCm(preset.cm)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active ? amberActivePillClass : idlePillClass
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </>
        }
        controls={
          <>
            {stageMode === '3d' && (
              <button
                type="button"
                aria-pressed={showVectorLoop}
                onClick={onToggleVectorLoop}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  showVectorLoop
                    ? isDarkMode
                      ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
                      : 'bg-rose-50 border-rose-400 text-rose-800'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <Orbit size={12} />
                <span>Heart Loop</span>
              </button>
            )}

            <button
              type="button"
              aria-pressed={calmMotion}
              onClick={onToggleMotion}
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                calmMotion
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/45 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <span>{calmMotion ? 'Gentle Spin' : 'Still View'}</span>
            </button>

            {hasBreathPacerControl && (
              <button data-breath-twin="true"
                type="button"
                aria-pressed={pacerActive}
                onClick={onToggleBreathPacer}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  pacerActive
                    ? isDarkMode
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-sky-50 border-sky-400 text-sky-800'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <Wind size={12} />
                <span>{pacerActive ? '6/min Guide On' : '6/min Breath'}</span>
              </button>
            )}
          </>
        }
        utilities={
          <button
            type="button"
            disabled={masterMuted}
            onClick={onSpeakPlainProbe}
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap disabled:opacity-45 ${
              isDarkMode
                ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
            }`}
          >
            <Volume2 size={12} />
            <span>Read Out Loud</span>
          </button>
        }
      />

      <IntuitiveAudioNotice
        notice={audioNotice}
        onDismiss={onDismissAudioNotice}
        isDarkMode={isDarkMode}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        <IntuitiveBentoCard
          title="FIELD LEFT AT THIS DISTANCE"
          caption="How much of the field at your skin still reaches this far. It follows the distance you pick."
          isDarkMode={isDarkMode}
          rightHeader={
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${badgeToneClass(
                summary.tierTone,
                isDarkMode
              )}`}
            >
              {summary.tierLabel}
            </span>
          }
        >
          <div className="w-full h-[184px] sm:h-[200px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Near-chest magnetic field share dial"
            />
          </div>

          <div className="flex flex-col gap-2 text-[11px]">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Close-Zone Coupling</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.closeZonePct}%</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-amber-400' : 'bg-amber-600'}`}
                  style={{ width: `${summary.closeZonePct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Your spark next to a typical one</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.pulseDrivePct === null ? '--' : `${summary.pulseDrivePct}%`}</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-teal-400' : 'bg-teal-600'}`}
                  style={{ width: `${Math.min(100, summary.pulseDrivePct ?? 0)}%` }}
                />
              </div>
            </div>
          </div>

          <SegmentedReserveBar
            pct={summary.nearFieldSharePct}
            isDarkMode={isDarkMode}
            ariaLabel="Magnetic field strength reserve bar"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={
              stageMode === '3d'
                ? '3D HEART MAGNETIC BUBBLE'
                : stageMode === 'dropoff'
                  ? 'HOW FAST IT FADES WITH DISTANCE'
                  : 'LIVE HEARTBEAT MAGNETIC PULSE'
            }
            caption={
              stageMode === '3d'
                ? 'Drag to orbit the tilted magnetic loops around your heart. Slide below to expand the distance shell.'
                : stageMode === 'dropoff'
                  ? 'Tap or drag anywhere across the curve to move your distance from the chest.'
                  : 'Derived pulse shape scaled from your heartbeat rhythm (chest straps sense electricity, not magnetism directly).'
            }
            isDarkMode={isDarkMode}
            rightHeader={
              <span className={`text-[11px] font-medium tabular-nums whitespace-nowrap ${subtleText}`}>
                {(probeCm / 2.54).toFixed(1)} in ({Math.round(probeCm)} cm)
                {tiltStatusLabel ? ` · ${tiltStatusLabel}` : ''}
              </span>
            }
          >
            {stageMode === '3d' ? (
              <ThreeStage
                onInit={onInit3D}
                cameraPosition={[0, 1.1, 4.9]}
                autoRotate={false}
                heightClass="h-[204px] sm:h-[220px]"
                isMinimized={isHidden}
                isPowered={isPowered}
                isDarkMode={isDarkMode}
              />
            ) : stageMode === 'dropoff' ? (
              <div
                className={`w-full h-[204px] sm:h-[220px] rounded-xl border overflow-hidden cursor-crosshair touch-none select-none ${innerSurface}`}
                onPointerDown={e => {
                  draggingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onSetProbeCm(pointerCm(e));
                }}
                onPointerMove={e => {
                  const cm = pointerCm(e);
                  if (draggingRef.current) onSetProbeCm(cm);
                  else setHoverCm(cm);
                }}
                onPointerUp={e => {
                  draggingRef.current = false;
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }}
                onPointerLeave={() => setHoverCm(null)}
              >
                <CanvasStage
                  onDraw={drawDropoff}
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Heart magnetic field distance drop-off curve"
                />
              </div>
            ) : summary.pulseDrivePct === null ? (
              <IntuitiveRrOnlyFallbackCard featureTitle="Your magnetic pulse" isDarkMode={isDarkMode} />
            ) : (
              <div className={`w-full h-[204px] sm:h-[220px] rounded-xl border overflow-hidden ${innerSurface}`}>
                <CanvasStage
                  onDraw={onDrawIntuitivePulse}
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Heartbeat magnetic pulse wave"
                />
              </div>
            )}

            <div className="flex items-center gap-3 pt-1 text-[11px]">
              <span className={`font-medium whitespace-nowrap ${subtleText}`}>2 in</span>
              <input
                type="range"
                min={PROBE_MIN_CM}
                max={PROBE_MAX_CM}
                step={1}
                value={probeCm}
                onChange={e => onSetProbeCm(Number(e.target.value))}
                aria-label="Distance from chest in centimeters"
                className="w-full h-1.5 cursor-pointer accent-cyan-500"
              />
              <span className={`font-medium whitespace-nowrap ${subtleText}`}>5 ft</span>
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="DISTANCE FROM CHEST" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.distanceDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.distanceSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="REAL-WORLD SCALE" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight ${headingText}`}>
                {summary.scaleDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.scaleSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
