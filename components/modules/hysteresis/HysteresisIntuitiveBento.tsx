import React, { useCallback, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flag,
  Ghost,
  Navigation,
  Pause,
  Play,
  Square,
  Trash2,
  TrendingDown,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  MAX_EPISODES,
  type Baseline,
  type EpisodeMetrics,
  type HysteresisEpisode,
  type HysteresisPhase
} from '../../../services/hysteresisEngine';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { fade } from '../../../services/chartColors';
import { instrumentJourney } from '../../../services/instrumentJourney';
import {
  buildHysteresisIntuitiveCoachingLine,
  computeBounceBackPct,
  computeReturnToCalmPct,
  drawHysteresisCoachOrbCanvas
} from './hysteresisIntuitiveCanvas';

interface HysteresisIntuitiveBentoProps {
  hasSignal: boolean;
  sqiGated: boolean;
  isCalibrating: boolean;
  warmupPct: number;
  warmupRemainingSec: number;
  phase: HysteresisPhase;
  viewPhase: HysteresisPhase;
  elasticityLabel: string;
  elasticityColor: string;
  shownMetrics: EpisodeMetrics | null;
  baseline: Baseline | null;
  isFrozen: boolean;
  showArrows: boolean;
  canPhaseAction: boolean;
  audioActive: boolean;
  statusNotice: { text: string; tone: 'amber' | 'cyan' } | null;
  canControlPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  episodes: ReadonlyArray<HysteresisEpisode & { persisted: boolean }>;
  ghostId: string | null;
  hardwarePersistAllowed: boolean;
  isSimulating: boolean;
  confirmClear: boolean;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onDrawLoop: (frame: CanvasDrawContext) => void;
  onCanvasPointerMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onCanvasPointerLeave: () => void;
  onPhaseAction: () => void;
  onTogglePacer: () => void;
  onToggleArrows: () => void;
  onToggleFreeze: () => void;
  onToggleAudio: () => void;
  onToggleGhost: (epId: string) => void;
  onDeleteEpisode: (epId: string, persisted: boolean) => void;
  onClearEpisodes: () => void;
  onDismissNotice: () => void;
  formatTime: (t: number) => string;
}

export const HysteresisIntuitiveBento: React.FC<HysteresisIntuitiveBentoProps> = ({
  hasSignal,
  sqiGated,
  isCalibrating,
  warmupPct: warmupPctNow,
  warmupRemainingSec: warmupRemainingSecNow,
  phase,
  viewPhase,
  elasticityLabel,
  elasticityColor,
  shownMetrics: shownMetricsNow,
  baseline: baselineNow,
  isFrozen,
  showArrows,
  canPhaseAction,
  audioActive,
  statusNotice,
  canControlPacer,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  episodes,
  ghostId,
  hardwarePersistAllowed,
  confirmClear,
  isDarkMode,
  isHidden,
  isPowered,
  onDrawLoop,
  onCanvasPointerMove,
  onCanvasPointerLeave,
  onPhaseAction,
  onTogglePacer,
  onToggleArrows,
  onToggleFreeze,
  onToggleAudio,
  onToggleGhost,
  onDeleteEpisode,
  onClearEpisodes,
  onDismissNotice,
  formatTime
}) => {
  // The printed numbers turn over together; the loop itself follows every beat
  const { warmupPct, warmupRemainingSec, shownMetrics, baseline } = useCalmReadout({
    warmupPct: warmupPctNow,
    warmupRemainingSec: warmupRemainingSecNow,
    shownMetrics: shownMetricsNow,
    baseline: baselineNow
  });
  const s = getIntuitiveBentoSurface(isDarkMode);
  const [ledgerOpen, setLedgerOpen] = useState(false);

  const bounceBackPct = computeBounceBackPct(shownMetrics?.elasticity, hasSignal, isCalibrating);
  const calmReturnPct = computeReturnToCalmPct(
    shownMetrics?.hrvRecovery,
    viewPhase,
    hasSignal,
    isCalibrating
  );

  const coach = buildHysteresisIntuitiveCoachingLine({
    hasSignal,
    sqiGated,
    isCalibrating,
    warmupRemainingSec,
    phase: viewPhase,
    elasticity: shownMetrics?.elasticity ?? null,
    hrvRecovery: shownMetrics?.hrvRecovery ?? null,
    hrr60: shownMetrics?.hrr60 ?? null
  });

  const orbRef = useRef({
    isDarkMode,
    hasSignal,
    sqiGated,
    isCalibrating,
    warmupPct,
    phase: viewPhase,
    bounceBackPct,
    hrRiseBpm: shownMetrics?.rise ?? null,
    accentColor: elasticityColor
  });
  orbRef.current = {
    isDarkMode,
    hasSignal,
    sqiGated,
    isCalibrating,
    warmupPct,
    phase: viewPhase,
    bounceBackPct,
    hrRiseBpm: shownMetrics?.rise ?? null,
    accentColor: elasticityColor
  };

  const handleDrawOrb = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    drawHysteresisCoachOrbCanvas({
      ctx,
      width,
      height,
      ...orbRef.current,
      elapsed,
      atGoal: instrumentJourney.isAtGoal('hysteresis')
    });
  }, []);

  const primaryBtn =
    phase === 'LOAD'
      ? {
          label: 'Start Cool-down',
          icon: <TrendingDown size={12} />,
          cls: isDarkMode
            ? 'border-teal-500/60 bg-teal-950/50 text-teal-200 hover:bg-teal-900/50'
            : 'border-teal-500 bg-teal-50 text-teal-900 hover:bg-teal-100'
        }
      : phase === 'RECOVERY'
        ? {
            label: 'Finish & Save',
            icon: <Square size={12} />,
            cls: isDarkMode
              ? 'border-cyan-500/60 bg-cyan-950/50 text-cyan-200 hover:bg-cyan-900/50'
              : 'border-cyan-500 bg-cyan-50 text-cyan-900 hover:bg-cyan-100'
          }
        : {
            label: 'Start Effort',
            icon: <Flag size={12} />,
            cls: isDarkMode
              ? 'border-amber-500/60 bg-amber-950/45 text-amber-200 hover:bg-amber-900/45'
              : 'border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100'
          };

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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onPhaseAction}
              disabled={!canPhaseAction}
              className={`h-8 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-45 disabled:cursor-not-allowed ${primaryBtn.cls}`}
            >
              {primaryBtn.icon} {primaryBtn.label}
            </button>

            {canControlPacer && (
              <button data-breath-twin="true"
                type="button"
                onClick={onTogglePacer}
                className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 transition ${
                  linkedPacerRunning
                    ? isDarkMode
                      ? 'border-sky-500/50 bg-sky-950/40 text-sky-200'
                      : 'border-sky-400 bg-sky-50 text-sky-800'
                    : `${s.innerSurface} ${s.headingText}`
                }`}
              >
                <Wind size={12} />
                {linkedPacerRunning
                  ? `${linkedPhaseLabel ?? 'Breathing'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''}`
                  : 'Slow Breath Guide'}
              </button>
            )}
          </div>
        }
        controls={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleArrows}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 ${
                showArrows
                  ? isDarkMode
                    ? 'border-teal-500/50 bg-teal-950/40 text-teal-200'
                    : 'border-teal-400 bg-teal-50 text-teal-800'
                  : `${s.innerSurface} ${s.subtleText}`
              }`}
            >
              <Navigation size={11} /> Arrows
            </button>
            <button
              type="button"
              onClick={onToggleFreeze}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 ${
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
          </div>
        }
        utilities={
          <button
            type="button"
            onClick={onToggleAudio}
            className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 transition ${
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
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Card: Bounce-Back Coach Ring */}
        <IntuitiveBentoCard
          title="Bounce-back score"
          caption={elasticityLabel}
          rightHeader={
            bounceBackPct != null ? (
              <span
                className="text-[11px] font-semibold px-2 py-0.5 rounded-full border"
                style={{
                  color: elasticityColor,
                  borderColor: fade(elasticityColor, 0.27)
                }}
              >
                {bounceBackPct}%
              </span>
            ) : undefined
          }
          isDarkMode={isDarkMode}
        >
          <div className="w-full h-[196px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawOrb}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Bounce-back recovery score coach orb"
            />
          </div>

          <div className="flex flex-col gap-1.5 mt-1">
            <div className={`flex items-center justify-between text-[11px] ${s.subtleText}`}>
              <span>{isCalibrating ? 'Learning calm zone' : 'Return to calm zone'}</span>
              <span className="font-mono tabular-nums">
                {isCalibrating
                  ? `${warmupPct}%`
                  : calmReturnPct != null
                    ? `${calmReturnPct}%`
                    : baseline
                      ? `${Math.round(baseline.hr)} bpm calm`
                      : '--'}
              </span>
            </div>
            <SegmentedReserveBar
              pct={isCalibrating ? warmupPct : calmReturnPct}
              isDarkMode={isDarkMode}
              ariaLabel="Return to calm zone gauge"
            />
          </div>
        </IntuitiveBentoCard>

        {/* Right Stage: Effort & Recovery Loop + Twin Tiles */}
        <IntuitiveBentoCard
          title="Effort & recovery loop"
          caption="The outgoing side climbs during effort; the return side curves back toward calm as you settle"
          isDarkMode={isDarkMode}
        >
          <div
            onMouseMove={onCanvasPointerMove}
            onMouseLeave={onCanvasPointerLeave}
            className={`w-full h-[212px] rounded-xl border overflow-hidden cursor-crosshair ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
            }`}
          >
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={onDrawLoop}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Smooth loop showing your heart going up with effort and returning to calm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1 min-w-0">
            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className={`text-[11px] font-medium ${s.subtleText}`}>1-min heart drop</div>
              <div className={`mt-1 text-lg font-bold tabular-nums ${s.headingText}`}>
                {shownMetrics?.hrr60 != null ? `${Math.round(shownMetrics.hrr60)} bpm` : '--'}
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {shownMetrics?.hrr30 != null
                  ? `30s drop ${Math.round(shownMetrics.hrr30)} bpm · peak ${
                      shownMetrics.peakHr != null ? `${Math.round(shownMetrics.peakHr)} bpm` : '--'
                    }`
                  : 'Complete a short effort then stop to see drop speed'}
              </div>
            </div>

            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className={`text-[11px] font-medium ${s.subtleText}`}>Calm refill speed</div>
              <div className={`mt-1 text-lg font-bold tabular-nums ${s.headingText}`}>
                {shownMetrics?.hrvRecovery != null
                  ? `${Math.round(shownMetrics.hrvRecovery * 100)}% back`
                  : '--'}
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {shownMetrics?.hrvTau != null
                  ? `Settles in ~${Math.round(shownMetrics.hrvTau)}s · loop ${
                      shownMetrics.lagIndex != null ? `${Math.round(shownMetrics.lagIndex)}/100` : '--'
                    }`
                  : baseline
                    ? `Calm baseline ~${Math.round(baseline.hr)} bpm / ${Math.round(baseline.hrv)} ms`
                    : 'Tracks automatically after effort'}
              </div>
            </div>
          </div>
        </IntuitiveBentoCard>
      </div>

      {/* Collapsible Past Bounce-Backs Drawer */}
      <div className={`rounded-2xl border min-w-0 ${s.cardSurface}`}>
        <button
          type="button"
          onClick={() => setLedgerOpen(o => !o)}
          className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-left ${s.subtleText}`}
          aria-expanded={ledgerOpen}
        >
          <span>
            Past bounce-backs ({episodes.length}/{MAX_EPISODES})
          </span>
          {ledgerOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {ledgerOpen && (
          <div className="px-3.5 pb-3 flex flex-col gap-2 min-w-0">
            {episodes.length === 0 ? (
              <div className={`text-[11px] ${s.subtleText}`}>
                Nothing saved yet. Completed effort and cool-down sessions appear here.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] tabular-nums">
                  <thead className={s.subtleText}>
                    <tr className="text-left">
                      <th className="py-1 pr-2 font-normal">When</th>
                      <th className="py-1 pr-2 font-normal">Top HR</th>
                      <th className="py-1 pr-2 font-normal">1m Drop</th>
                      <th className="py-1 pr-2 font-normal">Calm Back</th>
                      <th className="py-1 pr-2 font-normal">Score</th>
                      <th className="py-1 font-normal" />
                    </tr>
                  </thead>
                  <tbody className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
                    {episodes.map(ep => (
                      <tr
                        key={ep.id}
                        className={isDarkMode ? 'border-t border-slate-800' : 'border-t border-slate-200'}
                      >
                        <td className="py-1 pr-2 whitespace-nowrap">
                          {formatTime(ep.startedAt)}
                          {!ep.persisted ? ' · demo' : ''}
                        </td>
                        <td className="py-1 pr-2">{ep.metrics.peakHr != null ? Math.round(ep.metrics.peakHr) : '--'}</td>
                        <td className="py-1 pr-2">{ep.metrics.hrr60 != null ? Math.round(ep.metrics.hrr60) : '--'}</td>
                        <td className="py-1 pr-2">
                          {ep.metrics.hrvRecovery != null
                            ? `${Math.round(ep.metrics.hrvRecovery * 100)}%`
                            : '--'}
                        </td>
                        <td className="py-1 pr-2 font-semibold">
                          {ep.metrics.elasticity != null ? `${Math.round(ep.metrics.elasticity * 100)}%` : '--'}
                        </td>
                        <td className="py-1 whitespace-nowrap text-right">
                          <button
                            type="button"
                            onClick={() => onToggleGhost(ep.id)}
                            title="Show faintly on chart to compare"
                            className={`p-1 rounded ${
                              ghostId === ep.id
                                ? isDarkMode
                                  ? 'text-cyan-400'
                                  : 'text-cyan-700'
                                : s.subtleText
                            }`}
                            aria-pressed={ghostId === ep.id}
                          >
                            <Ghost size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEpisode(ep.id, ep.persisted)}
                            title="Delete"
                            className={`p-1 rounded ${s.subtleText} hover:text-amber-400`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {episodes.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClearEpisodes}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                    confirmClear
                      ? isDarkMode
                        ? 'border-amber-500/60 text-amber-300 bg-amber-950/35'
                        : 'border-amber-400 text-amber-800 bg-amber-50'
                      : `${s.innerSurface} ${s.subtleText}`
                  }`}
                >
                  <Trash2 size={11} />
                  {confirmClear
                    ? 'Tap again to clear'
                    : hardwarePersistAllowed
                      ? 'Clear saved loops'
                      : 'Clear demo loops'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
