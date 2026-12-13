import React, { useCallback, useRef } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCoachingBanner,
  IntuitiveMicroDock,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import {
  INTUITIVE_REFLEX_STEPS,
  buildReflexIntuitiveCoachingLine,
  computeReflexSubPhase,
  drawReflexActionCoachCanvas,
  drawReflexResponseCurveCanvas,
  translateReflexStatusIntuitive,
  type ReflexStepId
} from './reflexIntuitiveCanvas';

export interface ReflexStepOutcomeView {
  id: ReflexStepId;
  title: string;
  value: number;
  unit: string;
  normalRule: string;
  status: 'NORMAL' | 'BORDERLINE' | 'IMPAIRED';
  detail: string;
}

interface ReflexIntuitiveBentoProps {
  activeIdx: number;
  running: boolean;
  elapsedSec: number;
  hasLiveSignal: boolean;
  sqiGated: boolean;
  bpm: number;
  chimeEnabled: boolean;
  isMasterMuted: boolean;
  statusNotice: string | null;
  outcomes: Record<string, ReflexStepOutcomeView>;
  capturedPoints: ReadonlyArray<{ tSec: number; hrBpm: number }>;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onSelectStep: (idx: number) => void;
  onStartStep: (idx: number) => void;
  onFinishNow: () => void;
  onResetAll: () => void;
  onToggleChime: () => void;
  onDismissNotice: () => void;
}

export const ReflexIntuitiveBento: React.FC<ReflexIntuitiveBentoProps> = ({
  activeIdx,
  running,
  elapsedSec,
  hasLiveSignal,
  sqiGated,
  bpm,
  chimeEnabled,
  isMasterMuted,
  statusNotice,
  outcomes,
  capturedPoints,
  isDarkMode,
  isHidden,
  isPowered,
  onSelectStep,
  onStartStep,
  onFinishNow,
  onResetAll,
  onToggleChime,
  onDismissNotice
}) => {
  const s = getIntuitiveBentoSurface(isDarkMode);
  const stepMeta = INTUITIVE_REFLEX_STEPS[activeIdx] ?? INTUITIVE_REFLEX_STEPS[0];
  const subPhase = computeReflexSubPhase(stepMeta.id, elapsedSec, running);
  const completedCount = Object.keys(outcomes).length;
  const progressPct = running ? Math.round(Math.min(100, (elapsedSec / stepMeta.durationSec) * 100)) : completedCount > 0 ? Math.round((completedCount / INTUITIVE_REFLEX_STEPS.length) * 100) : null;

  const coach = buildReflexIntuitiveCoachingLine({
    hasLiveSignal,
    sqiGated,
    running,
    stepId: stepMeta.id,
    elapsedSec,
    completedCount,
    totalSteps: INTUITIVE_REFLEX_STEPS.length
  });

  const coachCanvasRef = useRef({
    isDarkMode,
    hasLiveSignal,
    sqiGated,
    running,
    durationSec: stepMeta.durationSec,
    elapsedSec,
    subPhase,
    bpm
  });
  coachCanvasRef.current = {
    isDarkMode,
    hasLiveSignal,
    sqiGated,
    running,
    durationSec: stepMeta.durationSec,
    elapsedSec,
    subPhase,
    bpm
  };

  const curveCanvasRef = useRef({
    isDarkMode,
    running,
    durationSec: stepMeta.durationSec,
    points: capturedPoints,
    liveBpm: bpm,
    stepId: stepMeta.id
  });
  curveCanvasRef.current = {
    isDarkMode,
    running,
    durationSec: stepMeta.durationSec,
    points: capturedPoints,
    liveBpm: bpm,
    stepId: stepMeta.id
  };

  const handleDrawCoach = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    drawReflexActionCoachCanvas({
      ctx,
      width,
      height,
      ...coachCanvasRef.current,
      elapsed
    });
  }, []);

  const handleDrawCurve = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    drawReflexResponseCurveCanvas({
      ctx,
      width,
      height,
      ...curveCanvasRef.current
    });
  }, []);

  const hasNextIncomplete = activeIdx < INTUITIVE_REFLEX_STEPS.length - 1;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCoachingBanner coaching={coach} isDarkMode={isDarkMode} />

      <IntuitiveAudioNotice notice={statusNotice} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      {/* 5-Step Guided Progress Bar Chips */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 min-w-0">
        {INTUITIVE_REFLEX_STEPS.map((st, idx) => {
          const done = outcomes[st.id];
          const isCur = idx === activeIdx;
          const translated = done ? translateReflexStatusIntuitive(st.id, done.value, done.status) : null;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => onSelectStep(idx)}
              className={`text-left rounded-xl border px-3 py-2 transition min-w-0 ${
                isCur
                  ? isDarkMode
                    ? 'border-teal-500/60 bg-teal-950/35'
                    : 'border-teal-500 bg-teal-50'
                  : `${s.cardSurface}`
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[10px]">
                <span className={s.subtleText}>{st.durationSec}s</span>
                {translated ? (
                  <CheckCircle2
                    size={13}
                    className={
                      translated.tone === 'teal'
                        ? isDarkMode
                          ? 'text-teal-400'
                          : 'text-teal-600'
                        : isDarkMode
                          ? 'text-amber-400'
                          : 'text-amber-600'
                    }
                  />
                ) : (
                  <span className={s.subtleText}>--</span>
                )}
              </div>
              <div className={`mt-1 text-xs font-semibold truncate ${s.headingText}`}>
                {st.shortTitle}
              </div>
              <div className={`text-[10px] truncate ${s.subtleText}`}>
                {translated ? translated.statusLabel : st.targetPlain}
              </div>
            </button>
          );
        })}
      </div>

      {/* 2-Column Bento Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,340px)_1fr] gap-3.5 min-w-0">
        {/* Left Card: Live Action Coach */}
        <IntuitiveBentoCard
          title="Live action coach"
          caption={stepMeta.plainInstruction}
          rightHeader={
            <span className={`text-[11px] font-semibold ${s.subtleText}`}>
              Step {activeIdx + 1}/{INTUITIVE_REFLEX_STEPS.length}
            </span>
          }
          isDarkMode={isDarkMode}
        >
          <div className="w-full h-[200px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawCoach}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Live guided reflex step coach ring"
            />
          </div>

          <div className="flex flex-col gap-1.5 mt-1">
            <div className={`flex items-center justify-between text-[11px] ${s.subtleText}`}>
              <span>{running ? subPhase.subline : 'Overall progress'}</span>
              <span className="font-mono tabular-nums">
                {running
                  ? `${Math.round(elapsedSec)}/${stepMeta.durationSec}s`
                  : `${completedCount}/${INTUITIVE_REFLEX_STEPS.length} done`}
              </span>
            </div>
            <SegmentedReserveBar
              pct={progressPct}
              isDarkMode={isDarkMode}
              ariaLabel="Reflex check progress"
            />
          </div>
        </IntuitiveBentoCard>

        {/* Right Stage: Live Heart Response Curve + Checkup Summary */}
        <IntuitiveBentoCard
          title={stepMeta.title}
          caption="Watches how smoothly your heart speed rises and settles during the maneuver"
          rightHeader={
            <span className={`text-[11px] font-semibold tabular-nums ${s.headingText}`}>
              {bpm > 0 ? `${Math.round(bpm)} bpm` : '--'}
            </span>
          }
          isDarkMode={isDarkMode}
        >
          <div
            className={`w-full h-[176px] rounded-xl border overflow-hidden ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800/80' : 'bg-white border-slate-200'
            }`}
          >
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawCurve}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Live heart rate response curve during reflex check"
            />
          </div>

          {/* Non-Diagnostic Checkup Scorecard */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1 min-w-0">
            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className={`text-[11px] font-medium ${s.subtleText}`}>Current step goal</div>
              <div className={`mt-1 text-sm font-bold ${s.headingText}`}>{stepMeta.targetPlain}</div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {outcomes[stepMeta.id]
                  ? translateReflexStatusIntuitive(
                      stepMeta.id,
                      outcomes[stepMeta.id].value,
                      outcomes[stepMeta.id].status
                    ).metricSummary
                  : running
                    ? 'Capturing live heartbeats...'
                    : 'Press Start check when seated & relaxed'}
              </div>
            </div>

            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className={`text-[11px] font-medium ${s.subtleText}`}>Completed checks</div>
              <div className={`mt-1 text-sm font-bold tabular-nums ${s.headingText}`}>
                {completedCount} of {INTUITIVE_REFLEX_STEPS.length} recorded
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                Educational wellness feedback only — retest on a rested morning if anything looks low.
              </div>
            </div>
          </div>

          {completedCount > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
              {INTUITIVE_REFLEX_STEPS.map(st => {
                const res = outcomes[st.id];
                if (!res) return null;
                const tr = translateReflexStatusIntuitive(st.id, res.value, res.status);
                return (
                  <div
                    key={st.id}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${s.innerSurface}`}
                  >
                    <div className="min-w-0">
                      <div className={`text-xs font-semibold truncate ${s.headingText}`}>{st.shortTitle}</div>
                      <div className={`text-[11px] truncate ${s.subtleText}`}>{tr.metricSummary}</div>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                        tr.tone === 'teal'
                          ? isDarkMode
                            ? 'bg-teal-950/60 text-teal-300'
                            : 'bg-teal-50 text-teal-700'
                          : isDarkMode
                            ? 'bg-amber-950/60 text-amber-300'
                            : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {tr.statusLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </IntuitiveBentoCard>
      </div>

      {/* Micro-Dock Controls */}
      <IntuitiveMicroDock
        isDarkMode={isDarkMode}
        hint="Follow each short check at your own pace. Skip or stop anytime if you feel lightheaded."
        left={
          <div className="flex flex-wrap items-center gap-2">
            {!running ? (
              <button
                type="button"
                onClick={() => onStartStep(activeIdx)}
                disabled={!hasLiveSignal || sqiGated}
                className={`h-8 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDarkMode
                    ? 'border-teal-500/60 bg-teal-950/50 text-teal-200 hover:bg-teal-900/50'
                    : 'border-teal-500 bg-teal-50 text-teal-900 hover:bg-teal-100'
                }`}
              >
                <Play size={12} /> {hasLiveSignal ? 'Start check' : 'No signal'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onFinishNow}
                className={`h-8 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                  isDarkMode
                    ? 'border-amber-500/60 bg-amber-950/45 text-amber-200'
                    : 'border-amber-500 bg-amber-50 text-amber-900'
                }`}
              >
                <Square size={11} /> Finish step now
              </button>
            )}

            {hasNextIncomplete && !running && (
              <button
                type="button"
                onClick={() => onSelectStep(activeIdx + 1)}
                className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 ${s.innerSurface} ${s.headingText}`}
              >
                Next step <ChevronRight size={12} />
              </button>
            )}
          </div>
        }
        right={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleChime}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 ${
                chimeEnabled && !isMasterMuted
                  ? isDarkMode
                    ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-200'
                    : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                  : `${s.innerSurface} ${s.subtleText}`
              }`}
            >
              {chimeEnabled && !isMasterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {isMasterMuted ? 'Muted' : chimeEnabled ? 'Chimes On' : 'Chimes'}
            </button>

            <button
              type="button"
              onClick={onResetAll}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 ${s.innerSurface} ${s.subtleText}`}
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>
        }
      />
    </div>
  );
};
