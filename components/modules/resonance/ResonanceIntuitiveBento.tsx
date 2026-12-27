import React from 'react';
import {
  CheckCircle2,
  Download,
  Headphones,
  History,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';
import { fade } from '../../../services/chartColors';
import {
  buildResonanceIntuitiveCoachingLine,
  computePaceFinderSummary,
  type ResonanceScanStateLike
} from './resonanceIntuitiveCanvas';
import type { ResonanceSweepRecord } from '../../../services/resonanceHistory';

export interface ResonanceIntuitiveAudioPrefs {
  resonanceDrone: boolean;
  stepChimes: boolean;
  breathTicks: boolean;
  spokenGuide: boolean;
}

interface ResonanceIntuitiveBentoProps {
  status: ResonanceScanStateLike;
  signalNoisy: boolean;
  isSignalFresh: boolean;
  settling: boolean;
  settleLeftSec: number;
  stepNumber: number;
  plannedSteps: number;
  stepPct: number;
  activeStepRateBpm: number;
  totalSec: number;
  presets: { id: string; label: string }[];
  selectedPresetId: string;
  refineEnabled: boolean;
  exhaleRatio: 0.5 | 0.6;
  rsaAmplitude: number | null;
  smoothnessPct: number | null;
  qualityPct: number | null;
  outcomeRateBpm: number | null;
  outcomeConfidence: number | null;
  savedProfileRateBpm: number | null;
  showingSavedProfile: boolean;
  linkedPacerNow: boolean;
  lockedBanner: string | null;
  persistenceNotice: string | null;
  audioNotice: { title: string; detail: string } | null;
  showAudioDrawer: boolean;
  audioPrefs: ResonanceIntuitiveAudioPrefs;
  activeAudioCount: number;
  showHistory: boolean;
  history: ResonanceSweepRecord[];
  confirmClear: boolean;
  curveRedrawKey: string;
  curveContinuous: boolean;
  trendRedrawKey: string;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onDrawOrb: (ctx: CanvasDrawContext) => void;
  onDrawCurve: (ctx: CanvasDrawContext) => void;
  onDrawTrend: (ctx: CanvasDrawContext) => void;
  onCurvePointerEnter: () => void;
  onCurvePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onCurvePointerLeave: () => void;
  onSelectPreset: (id: string) => void;
  onToggleRefine: (next: boolean) => void;
  onSelectExhaleRatio: (r: 0.5 | 0.6) => void;
  onStartSweep: () => void;
  onStopSweep: () => void;
  onTogglePracticePacer: () => void;
  onOpenBreathPacer?: () => void;
  onApplyToPacer: () => void;
  onToggleAudioDrawer: () => void;
  onUpdateAudioPrefs: (patch: Partial<ResonanceIntuitiveAudioPrefs>) => void;
  onSilenceAllAudio: () => void;
  onPreviewAudio: (kind: 'chime' | 'tick' | 'spoken') => void;
  onToggleHistory: () => void;
  onDeleteRun: (id: string) => void;
  onExportJson: () => void;
  onExportCsv: () => void;
  onSetConfirmClear: (v: boolean) => void;
  onClearHistory: () => void;
  onDismissNotice: () => void;
}

const fmtMin = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
};

export const ResonanceIntuitiveBento: React.FC<ResonanceIntuitiveBentoProps> = ({
  status,
  signalNoisy,
  isSignalFresh,
  settling,
  settleLeftSec,
  stepNumber,
  plannedSteps,
  stepPct,
  activeStepRateBpm,
  totalSec,
  presets,
  selectedPresetId,
  refineEnabled,
  exhaleRatio,
  rsaAmplitude,
  smoothnessPct,
  qualityPct,
  outcomeRateBpm,
  outcomeConfidence,
  savedProfileRateBpm,
  showingSavedProfile,
  linkedPacerNow,
  lockedBanner,
  persistenceNotice,
  audioNotice,
  showAudioDrawer,
  audioPrefs,
  activeAudioCount,
  showHistory,
  history,
  confirmClear,
  curveRedrawKey,
  curveContinuous,
  trendRedrawKey,
  isDarkMode,
  isHidden,
  isPowered,
  onDrawOrb,
  onDrawCurve,
  onDrawTrend,
  onCurvePointerEnter,
  onCurvePointerMove,
  onCurvePointerLeave,
  onSelectPreset,
  onToggleRefine,
  onSelectExhaleRatio,
  onStartSweep,
  onStopSweep,
  onTogglePracticePacer,
  onOpenBreathPacer,
  onApplyToPacer,
  onToggleAudioDrawer,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onPreviewAudio,
  onToggleHistory,
  onDeleteRun,
  onExportJson,
  onExportCsv,
  onSetConfirmClear,
  onClearHistory,
  onDismissNotice
}) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const chart = useChartColors();

  const summary = useCalmReadout(computePaceFinderSummary({
    status,
    signalNoisy,
    isSignalFresh,
    settling,
    activeStepRateBpm,
    outcomeRateBpm,
    outcomeConfidence,
    savedProfileRateBpm,
    liveSmoothness: smoothnessPct !== null ? smoothnessPct / 100 : null
  }));

  const coaching = buildResonanceIntuitiveCoachingLine({
    status,
    signalNoisy,
    isSignalFresh,
    settling,
    settleLeftSec,
    stepNumber,
    plannedSteps,
    activeStepRateBpm,
    outcomeRateBpm,
    savedProfileRateBpm,
    isPracticeRunning: linkedPacerNow
  });

  const pillCls =
    summary.statusLabel === 'Best Found' || summary.statusLabel === 'Saved Pace'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : summary.statusLabel === 'Testing Pace'
        ? isDarkMode
          ? 'border-sky-500/40 bg-sky-950/30 text-sky-300'
          : 'border-sky-300 bg-sky-50 text-sky-800'
        : isDarkMode
          ? 'border-slate-700 bg-slate-900 text-slate-300'
          : 'border-slate-200 bg-slate-100 text-slate-700';

  const btnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;

  const primaryBtnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-teal-500/60 bg-teal-950/60 text-teal-200 hover:border-teal-400 hover:bg-teal-900/60'
      : 'border-teal-600/60 bg-teal-600 text-white hover:bg-teal-700'
  }`;

  const noticeText = persistenceNotice ?? (audioNotice ? `${audioNotice.title} - ${audioNotice.detail}` : null);
  const canApply = outcomeRateBpm !== null || savedProfileRateBpm !== null;
  const applyTarget = outcomeRateBpm ?? savedProfileRateBpm;
  const applyLabel =
    applyTarget !== null
      ? lockedBanner === `${applyTarget.toFixed(2)}/m`
        ? `Synced ${applyTarget.toFixed(2)}/m`
        : `Use ${applyTarget.toFixed(2)}/m`
      : 'Use This Pace';

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={noticeText} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {status === 'SCANNING' ? (
              <button type="button" onClick={onStopSweep} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0">
                <Square size={11} fill="currentColor" /> Stop Sweep
              </button>
            ) : (
              <button type="button" onClick={onStartSweep} className={primaryBtnCls}>
                {status === 'IDLE' ? <Play size={11} fill="currentColor" /> : <RotateCcw size={11} />}
                {status === 'IDLE' ? `Start Sweep (${fmtMin(totalSec)})` : 'Run Again'}
              </button>
            )}
            <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface} ${status === 'SCANNING' ? 'opacity-55 pointer-events-none' : ''}`}>
              {presets.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPreset(p.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    selectedPresetId === p.id
                      ? isDarkMode
                        ? 'bg-slate-800 text-teal-300'
                        : 'bg-white text-teal-800 shadow-xs'
                      : subtleText
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {savedProfileRateBpm !== null && status !== 'SCANNING' && (
              <button type="button" onClick={onTogglePracticePacer} className={btnCls}>
                {linkedPacerNow ? <Square size={10} fill="currentColor" /> : <Wind size={11} />}
                {linkedPacerNow ? 'Stop Guide' : `Practice ${savedProfileRateBpm.toFixed(1)}/m`}
              </button>
            )}
          </>
        }
        controls={
          <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
            {(
              [
                { value: 0.5 as const, label: 'Even 50/50' },
                { value: 0.6 as const, label: 'Longer Exhale' }
              ] as const
            ).map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onSelectExhaleRatio(opt.value)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  exhaleRatio === opt.value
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
            <label className={`inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none ${subtleText} ${status === 'SCANNING' ? 'opacity-55' : ''}`}>
              <input
                type="checkbox"
                checked={refineEnabled}
                disabled={status === 'SCANNING'}
                onChange={e => onToggleRefine(e.target.checked)}
                className="accent-teal-500"
              />
              Fine-tune
            </label>
            <button type="button" onClick={onToggleAudioDrawer} className={activeAudioCount > 0 || showAudioDrawer ? primaryBtnCls : btnCls}>
              {activeAudioCount > 0 ? <Volume2 size={11} /> : <VolumeX size={11} />}
              {activeAudioCount > 0 ? `Sounds (${activeAudioCount})` : 'Sounds'}
            </button>
          </>
        }
      />

      {/* Optional Audio Drawer */}
      {showAudioDrawer && (
        <IntuitiveBentoCard
          title="Optional Sweep Sounds"
          caption="All layers start silent and follow global app mute."
          rightHeader={
            <div className="flex items-center gap-1.5">
              {activeAudioCount > 0 && (
                <button type="button" onClick={onSilenceAllAudio} className={btnCls}>
                  <VolumeX size={11} /> Silence All
                </button>
              )}
              <button type="button" onClick={onToggleAudioDrawer} className={btnCls}>
                Done
              </button>
            </div>
          }
          isDarkMode={isDarkMode}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[
              {
                key: 'resonanceDrone' as const,
                title: 'Warm Calm Hum',
                desc: 'Blooms softly as your heart wave smooths out.',
                onClick: () => onUpdateAudioPrefs({ resonanceDrone: !audioPrefs.resonanceDrone }),
                btnLabel: audioPrefs.resonanceDrone ? 'Stop' : 'Start'
              },
              {
                key: 'stepChimes' as const,
                title: 'Pace Shift Chimes',
                desc: 'Soft chime when stepping to the next speed.',
                onClick: () => onPreviewAudio('chime'),
                btnLabel: 'Hear'
              },
              {
                key: 'breathTicks' as const,
                title: 'Breath Turn Ticks',
                desc: 'High/low cue on each inhale and exhale turn.',
                onClick: () => onPreviewAudio('tick'),
                btnLabel: 'Hear'
              },
              {
                key: 'spokenGuide' as const,
                title: 'Spoken Callouts',
                desc: 'Calm voice announces pace changes and winner.',
                onClick: () => onPreviewAudio('spoken'),
                btnLabel: 'Hear'
              }
            ].map(item => (
              <div
                key={item.key}
                className={`flex items-start justify-between gap-2 rounded-xl border px-2.5 py-2 text-[11px] ${innerSurface}`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={audioPrefs[item.key]}
                    onChange={e => onUpdateAudioPrefs({ [item.key]: e.target.checked })}
                    className="mt-0.5 accent-teal-500"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold ${headingText}`}>{item.title}</span>
                    <span className={`text-[10px] leading-snug ${subtleText}`}>{item.desc}</span>
                  </span>
                </label>
                <button type="button" onClick={item.onClick} className={btnCls}>
                  <Headphones size={10} /> {item.btnLabel}
                </button>
              </div>
            ))}
          </div>
        </IntuitiveBentoCard>
      )}

      {/* Main 2-Column Bento */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Live Pace Coach */}
        <IntuitiveBentoCard
          title="Live Pace Coach"
          caption="Follow the breathing guide comfortably as each speed is tested."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {summary.statusLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[216px] sm:h-[232px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={onDrawOrb}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Synchronized breathing pace coach orb"
              themed
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                {status === 'COMPLETE' ? 'Pace Confidence' : 'Pace Match Strength'}
              </span>
              <span className={`text-xs font-semibold ${summary.matchScorePct !== null ? 'font-mono tabular-nums' : ''} ${headingText}`}>
                {summary.matchScorePct !== null ? `${summary.matchScorePct}%` : summary.statusLabel}
              </span>
            </div>

            <SegmentedReserveBar pct={summary.matchScorePct} isDarkMode={isDarkMode} ariaLabel="Pace match strength gauge" />

            {status === 'SCANNING' && (
              <div className="space-y-1 pt-1">
                <div className={`flex items-center justify-between text-[10px] ${subtleText}`}>
                  <span className="tabular-nums">
                    Step {stepNumber} of {plannedSteps} ({activeStepRateBpm.toFixed(1)}/min)
                  </span>
                  <span>{settling ? 'settling' : 'scoring'}</span>
                </div>
                <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full transition-[width] duration-300 ${settling ? 'bg-sky-500' : 'bg-teal-500'}`}
                    style={{ width: `${Math.max(3, Math.min(100, stepPct))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Pace Response Curve + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={showingSavedProfile ? 'Your Saved Pace Response Curve' : 'Pace Response Curve'}
            caption="Taller peak = bigger, smoother calming wave at that breathing speed."
            rightHeader={<span className={`text-[10px] ${subtleText}`}>breaths/min</span>}
            isDarkMode={isDarkMode}
          >
            <div
              className="w-full h-[192px] sm:h-[208px] cursor-crosshair"
              onPointerEnter={onCurvePointerEnter}
              onPointerMove={onCurvePointerMove}
              onPointerLeave={onCurvePointerLeave}
            >
              <CanvasStage
                onDraw={onDrawCurve}
                mode={curveContinuous ? 'continuous' : 'ondemand'}
                maxFps={60}
                redrawKey={curveRedrawKey}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Response strength across tested breathing paces"
                themed
              />
            </div>
            <div className={`flex flex-wrap gap-x-3 gap-y-1 text-[10px] ${subtleText}`}>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: fade(chart.heart, 0.45) }} />
                Paces tried
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: chart.heartSoft }} />
                Fine-tune
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: chart.heart }} />
                Best pace
              </span>
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Your Best Calming Pace */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Your Best Pace Today
                </span>
                {onOpenBreathPacer && (
                  <button
                    type="button"
                    onClick={onOpenBreathPacer}
                    className={`text-[11px] font-semibold hover:underline whitespace-nowrap shrink-0 ${
                      isDarkMode ? 'text-teal-300' : 'text-teal-700'
                    }`}
                  >
                    Breath Studio
                  </button>
                )}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {summary.bestOrActivePaceBpm !== null ? summary.bestOrActivePaceBpm.toFixed(2) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>breaths/min</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`text-[11px] ${subtleText}`}>
                  {summary.breathCycleSec !== null ? `${summary.breathCycleSec.toFixed(1)}s per breath` : 'Run a sweep to calibrate'}
                </span>
                {canApply && (
                  <button
                    type="button"
                    onClick={onApplyToPacer}
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold hover:underline whitespace-nowrap shrink-0 ${
                      isDarkMode ? 'text-teal-300' : 'text-teal-700'
                    }`}
                  >
                    <CheckCircle2 size={12} /> {applyLabel}
                  </button>
                )}
              </div>
            </IntuitiveBentoCard>

            {/* Tile 2: Heart Wave Response */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Heart Wave Response
                </span>
                <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                  {qualityPct !== null ? `${qualityPct}% clean` : 'Live'}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {rsaAmplitude !== null && !signalNoisy ? rsaAmplitude.toFixed(1) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>bpm swing</span>
              </div>
              <span className={`text-[11px] ${subtleText}`}>
                {smoothnessPct !== null && !signalNoisy
                  ? `${smoothnessPct}% smooth wave`
                  : settling
                    ? `Settling (${Math.ceil(settleLeftSec)}s)`
                    : 'Bigger and smoother is calmer'}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Past Runs */}
      <IntuitiveBentoCard isDarkMode={isDarkMode}>
        <button
          type="button"
          onClick={onToggleHistory}
          className="w-full flex items-center justify-between gap-2 text-left"
          aria-expanded={showHistory}
        >
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
            <History size={12} /> Past Runs ({history.length})
          </span>
          <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${subtleText}`}>
            {showHistory ? 'Hide' : 'Show'}
            {showHistory ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </span>
        </button>

        {showHistory && (
          <div className="flex flex-col gap-2.5 pt-1">
            <div className="w-full h-[80px]">
              <CanvasStage
                onDraw={onDrawTrend}
                mode="ondemand"
                redrawKey={trendRedrawKey}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Your best breathing pace across past runs"
                themed
              />
            </div>
            {history.length === 0 ? (
              <p className={`text-xs ${subtleText}`}>
                No saved runs yet. Complete a sweep with your chest strap connected to build your trend.
              </p>
            ) : (
              <div className="max-h-44 overflow-y-auto overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className={subtleText}>
                    <tr className="text-left">
                      <th className="py-1 pr-2 font-medium">Date</th>
                      <th className="pr-2 font-medium">Best Pace</th>
                      <th className="pr-2 font-medium">Match</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody className={`font-mono tabular-nums ${headingText}`}>
                    {history.map(r => (
                      <tr key={r.id} className={`border-t ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                        <td className="py-1 pr-2 whitespace-nowrap">
                          {new Date(r.timestamp).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </td>
                        <td className="pr-2">{r.refinedFreq.toFixed(2)}/m</td>
                        <td className="pr-2">{Math.round(r.confidence * 100)}%</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteRun(r.id)}
                            className={`p-1 hover:text-amber-500 ${subtleText}`}
                            aria-label="Delete this run"
                          >
                            <Trash2 size={12} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button type="button" onClick={onExportJson} disabled={!history.length} className={`${btnCls} disabled:opacity-40`}>
                <Download size={11} /> Save Data
              </button>
              <button type="button" onClick={onExportCsv} disabled={!history.length} className={`${btnCls} disabled:opacity-40`}>
                <Download size={11} /> Spreadsheet
              </button>
              {confirmClear ? (
                <>
                  <button type="button" onClick={onClearHistory} className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1.5 text-[11px] font-semibold">
                    <Trash2 size={11} /> Confirm Clear
                  </button>
                  <button type="button" onClick={() => onSetConfirmClear(false)} className={btnCls}>
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onSetConfirmClear(true)}
                  disabled={!history.length}
                  className={`${btnCls} disabled:opacity-40`}
                >
                  <Trash2 size={11} /> Clear All
                </button>
              )}
            </div>
          </div>
        )}
      </IntuitiveBentoCard>
    </div>
  );
};
