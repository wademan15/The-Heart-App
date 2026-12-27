import React, { useCallback, useRef } from 'react';
import {
  Award,
  Check,
  Eye,
  EyeOff,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Save,
  Square,
  Target,
  Volume2,
  VolumeX,
  Wind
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
import {
  buildMayerIntuitiveCoachingLine,
  computeWaveLockProgress,
  createMayerIntuitiveAnimState,
  drawMayerWaveLockOrb,
  type MayerWaveOrbLinkedState
} from './mayerIntuitiveCanvas';

export interface MayerFinderStepSummary {
  rateBpm: number;
  swingBpm: number;
  lockScore: number;
  lfPower: number;
  samples: number;
  composite: number;
}

export interface MayerIntuitiveRecap {
  kind: 'PRACTICE' | 'SWEEP';
  durationSec: number;
  timeInLockPct: number;
  longestStreakSec: number;
  meanSwingBpm: number;
  peakSwingBpm: number;
  discoveredRateBpm?: number;
  sweepSteps?: MayerFinderStepSummary[];
  earnedNewBest: boolean;
  demoUnsaved?: boolean;
}

export interface MayerIntuitiveAudioPrefs {
  harmonicHum: boolean;
  spokenGuide: boolean;
  milestoneChimes: boolean;
  breathTicks: boolean;
}

interface MayerIntuitiveBentoProps {
  hasData: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  warmupLeftSec: number;
  dataSec: number;
  warmupSec: number;
  lockScore: number;
  locked: boolean;
  swingBpm: number;
  bestSwingBpm: number;
  longestStreakSec: number;
  currentStreakSec: number;
  unassistedStreakSec: number;
  breathBpm: number;
  phaseDeg: number | null;
  phaseSubLabel: string;
  isGuidedActive: boolean;
  isTrainerActive: boolean;
  targetPaceBpm: number;
  chestRespBpm: number;
  savedPaceBpm: number | null;
  blindFlightOn: boolean;
  blindFlightEngageSec: number;
  isFrozen: boolean;
  finderActive: boolean;
  finderStepIdx: number;
  finderRates: number[];
  finderResults: MayerFinderStepSummary[];
  finderElapsedSec: number;
  finderStepSec: number;
  finderSettleSec: number;
  finderLiveSwing: number;
  finderLiveLock: number;
  maxComposite: number;
  showSweepPreflight: boolean;
  sweepPreset: 'QUICK' | 'FULL';
  showAudioDrawer: boolean;
  audioPrefs: MayerIntuitiveAudioPrefs;
  activeAudioCount: number;
  cueNotice: { soundLabel: string; reason: string } | null;
  savedNote: string | null;
  recap: MayerIntuitiveRecap | null;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  readLinkedPacer: () => MayerWaveOrbLinkedState | null;
  onDrawTrace: (ctx: CanvasDrawContext) => void;
  onTracePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTracePointerLeave: () => void;
  onStartTrainer: (rateBpm: number) => void;
  onStopGuided: () => void;
  onOpenBreathPacer?: () => void;
  onToggleSweepPreflight: () => void;
  onSelectSweepPreset: (p: 'QUICK' | 'FULL') => void;
  onStartFinder: (p: 'QUICK' | 'FULL') => void;
  onStopFinder: () => void;
  onToggleBlindFlight: () => void;
  onToggleFreeze: () => void;
  onToggleAudioDrawer: () => void;
  onUpdateAudioPrefs: (patch: Partial<MayerIntuitiveAudioPrefs>) => void;
  onSilenceAllAudio: () => void;
  onPreviewCue: (kind: 'lock' | 'spoken' | 'ticks') => void;
  onSaveSnapshot: () => void;
  onResetSession: () => void;
  onDismissCueNotice: () => void;
  onDismissRecap: () => void;
}

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const MayerIntuitiveBento: React.FC<MayerIntuitiveBentoProps> = ({
  hasData,
  signalNoisy,
  isStale,
  isWarmingUp,
  warmupPct: warmupPctNow,
  warmupLeftSec: warmupLeftSecNow,
  dataSec,
  warmupSec,
  lockScore: lockScoreNow,
  locked,
  swingBpm: swingBpmNow,
  bestSwingBpm: bestSwingBpmNow,
  longestStreakSec: longestStreakSecNow,
  currentStreakSec: currentStreakSecNow,
  unassistedStreakSec: unassistedStreakSecNow,
  breathBpm: breathBpmNow,
  phaseDeg: phaseDegNow,
  phaseSubLabel,
  isGuidedActive,
  isTrainerActive,
  targetPaceBpm,
  chestRespBpm,
  savedPaceBpm,
  blindFlightOn,
  blindFlightEngageSec,
  isFrozen,
  finderActive,
  finderStepIdx,
  finderRates,
  finderResults,
  finderElapsedSec,
  finderStepSec,
  finderSettleSec,
  finderLiveSwing: finderLiveSwingNow,
  finderLiveLock,
  maxComposite,
  showSweepPreflight,
  sweepPreset,
  showAudioDrawer,
  audioPrefs,
  activeAudioCount,
  cueNotice,
  savedNote,
  recap,
  isDarkMode,
  isHidden,
  isPowered,
  readLinkedPacer,
  onDrawTrace,
  onTracePointerMove,
  onTracePointerLeave,
  onStartTrainer,
  onStopGuided,
  onOpenBreathPacer,
  onToggleSweepPreflight,
  onSelectSweepPreset,
  onStartFinder,
  onStopFinder,
  onToggleBlindFlight,
  onToggleFreeze,
  onToggleAudioDrawer,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onPreviewCue,
  onSaveSnapshot,
  onResetSession,
  onDismissCueNotice,
  onDismissRecap
}) => {
  // The printed numbers turn over together; the orb and the trace follow every beat
  const {
    warmupPct,
    warmupLeftSec,
    lockScore,
    swingBpm,
    bestSwingBpm,
    longestStreakSec,
    currentStreakSec,
    unassistedStreakSec,
    breathBpm,
    phaseDeg,
    finderLiveSwing
  } = useCalmReadout({
    warmupPct: warmupPctNow,
    warmupLeftSec: warmupLeftSecNow,
    lockScore: lockScoreNow,
    swingBpm: swingBpmNow,
    bestSwingBpm: bestSwingBpmNow,
    longestStreakSec: longestStreakSecNow,
    currentStreakSec: currentStreakSecNow,
    unassistedStreakSec: unassistedStreakSecNow,
    breathBpm: breathBpmNow,
    phaseDeg: phaseDegNow,
    finderLiveSwing: finderLiveSwingNow
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const orbAnimRef = useRef(createMayerIntuitiveAnimState());

  const finderStepRate = finderRates[finderStepIdx] ?? targetPaceBpm;
  const finderIsScoring = finderElapsedSec >= finderSettleSec;
  const finderRemSec = Math.max(0, finderStepSec - finderElapsedSec);
  const blindFadeAlpha =
    !finderActive && blindFlightOn && currentStreakSecNow >= blindFlightEngageSec
      ? Math.max(0.14, 1 - ((currentStreakSecNow - blindFlightEngageSec) / 15) * 0.86)
      : 1;

  const progress = computeWaveLockProgress({
    hasData,
    signalNoisy,
    isStale,
    isWarmingUp,
    warmupPct,
    lockScore,
    locked,
    swingBpm
  });

  const coaching = buildMayerIntuitiveCoachingLine({
    hasData,
    signalNoisy,
    isStale,
    finderActive,
    finderStepIdx,
    finderTotalSteps: Math.max(1, finderRates.length),
    finderStepRate,
    finderIsScoring,
    finderLiveSwing,
    isWarmingUp,
    warmupLeftSec,
    locked,
    lockScore,
    phaseDeg,
    blindFlightActive: Boolean(blindFlightOn && isTrainerActive && currentStreakSec >= blindFlightEngageSec),
    unassistedStreakSec,
    isGuidedActive,
    targetPaceBpm
  });

  const drawRef = useRef({
    hasData,
    signalNoisy,
    isStale,
    isWarmingUp,
    warmupPct,
    lockScore,
    locked,
    finderActive,
    finderProgress01: Math.min(1, finderElapsedSec / Math.max(1, finderStepSec)),
    finderIsScoring,
    finderRemText: fmtDuration(finderRemSec),
    chestRespBpm,
    savedPaceBpm,
    blindFadeAlpha,
    isDarkMode
  });
  drawRef.current = {
    hasData,
    signalNoisy,
    isStale,
    isWarmingUp,
    warmupPct,
    lockScore,
    locked,
    finderActive,
    finderProgress01: Math.min(1, finderElapsedSec / Math.max(1, finderStepSec)),
    finderIsScoring,
    finderRemText: fmtDuration(finderRemSec),
    chestRespBpm,
    savedPaceBpm,
    blindFadeAlpha,
    isDarkMode
  };

  const handleDrawOrb = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const d = drawRef.current;
      drawMayerWaveLockOrb({
        ctx,
        width,
        height,
        dt,
        nowMs: performance.now(),
        anim: orbAnimRef.current,
        linked: readLinkedPacer(),
        hasData: d.hasData,
        signalNoisy: d.signalNoisy,
        isStale: d.isStale,
        isWarmingUp: d.isWarmingUp,
        warmupPct: d.warmupPct,
        lockScore: d.lockScore,
        locked: d.locked,
        finderActive: d.finderActive,
        finderProgress01: d.finderProgress01,
        finderIsScoring: d.finderIsScoring,
        finderRemText: d.finderRemText,
        chestRespBpm: d.chestRespBpm,
        savedPaceBpm: d.savedPaceBpm,
        blindFadeAlpha: d.blindFadeAlpha,
        isDarkMode: d.isDarkMode
      });
    },
    [readLinkedPacer]
  );

  const pillCls =
    progress.statusLabel === 'Locked In'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : progress.statusLabel === 'Building Wave' || progress.statusLabel === 'Warming Up'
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

  const noticeText = cueNotice ? `${cueNotice.soundLabel} - ${cueNotice.reason}` : savedNote;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={noticeText} onDismiss={onDismissCueNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {finderActive ? (
              <button type="button" className={btnCls} onClick={onStopFinder}>
                <Square size={11} /> Stop Pace Check
              </button>
            ) : !isGuidedActive ? (
              <>
                <button type="button" className={primaryBtnCls} onClick={() => onStartTrainer(savedPaceBpm ?? 6.0)}>
                  <Wind size={12} /> Start {(savedPaceBpm ?? 6.0).toFixed(1)}/m Guide
                </button>
                <button type="button" className={btnCls} onClick={onToggleSweepPreflight}>
                  <Target size={12} /> Find My Pace
                </button>
              </>
            ) : (
              <button type="button" className={btnCls} onClick={onStopGuided}>
                <Square size={11} /> {isTrainerActive ? 'Finish Guide' : 'Stop Guide'}
              </button>
            )}
            {isGuidedActive && !finderActive && (
              <button
                type="button"
                className={blindFlightOn ? primaryBtnCls : btnCls}
                onClick={onToggleBlindFlight}
                aria-pressed={blindFlightOn}
              >
                {blindFlightOn ? <EyeOff size={11} /> : <Eye size={11} />}
                Blind Feel
              </button>
            )}
          </>
        }
        controls={
          <>
            <button type="button" className={btnCls} onClick={onSaveSnapshot}>
              <Save size={11} /> Save Snapshot
            </button>
            <button type="button" className={btnCls} onClick={onResetSession}>
              <RotateCcw size={11} /> Reset
            </button>
          </>
        }
        utilities={
          <>
            <button type="button" className={btnCls} onClick={onToggleFreeze}>
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume' : 'Pause'}
            </button>
            <button type="button" className={activeAudioCount > 0 || showAudioDrawer ? primaryBtnCls : btnCls} onClick={onToggleAudioDrawer}>
              {activeAudioCount > 0 ? <Volume2 size={11} /> : <VolumeX size={11} />}
              {activeAudioCount > 0 ? `Sounds (${activeAudioCount})` : 'Sounds'}
            </button>
          </>
        }
      />

      {/* Inline Pre-flight Pace Finder Panel */}
      {showSweepPreflight && !finderActive && (
        <IntuitiveBentoCard title="Find Your Best Calming Pace" isDarkMode={isDarkMode}>
          <p className={`text-xs leading-snug ${subtleText}`}>
            Follow the breathing orb for 2 minutes per pace. We measure which slow rhythm creates your smoothest, widest heart wave.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
              {(
                [
                  { id: 'QUICK' as const, label: 'Quick (6 min)' },
                  { id: 'FULL' as const, label: 'Full (10 min)' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectSweepPreset(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    sweepPreset === opt.id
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
            <div className="flex items-center gap-2">
              <button type="button" className={btnCls} onClick={onToggleSweepPreflight}>
                Cancel
              </button>
              <button type="button" className={primaryBtnCls} onClick={() => onStartFinder(sweepPreset)}>
                <Play size={11} /> Start Pace Check
              </button>
            </div>
          </div>
        </IntuitiveBentoCard>
      )}

      {/* Optional Audio Drawer */}
      {showAudioDrawer && (
        <IntuitiveBentoCard
          title="Optional Sound Layers"
          caption="Everything starts silent. Enable only the sounds you want."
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
                key: 'harmonicHum' as const,
                title: 'Warm Harmonic Hum',
                desc: 'Deepens gently as your wave locks in.',
                onClick: () => onUpdateAudioPrefs({ harmonicHum: !audioPrefs.harmonicHum }),
                btnLabel: audioPrefs.harmonicHum ? 'Stop' : 'Start'
              },
              {
                key: 'spokenGuide' as const,
                title: 'Spoken Callouts',
                desc: 'Calm voice announces lock and pace shifts.',
                onClick: () => onPreviewCue('spoken'),
                btnLabel: 'Hear'
              },
              {
                key: 'milestoneChimes' as const,
                title: 'Lock & Streak Chimes',
                desc: 'Soft bowl chime on wave lock and milestones.',
                onClick: () => onPreviewCue('lock'),
                btnLabel: 'Hear'
              },
              {
                key: 'breathTicks' as const,
                title: 'Breath Turn Ticks',
                desc: 'Soft high/low tone on each inhale and exhale.',
                onClick: () => onPreviewCue('ticks'),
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

      {recap && (
        <IntuitiveBentoCard isDarkMode={isDarkMode}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Award size={14} className={isDarkMode ? 'text-teal-400 shrink-0' : 'text-teal-700 shrink-0'} />
              <span className={`text-xs font-semibold ${headingText}`}>
                {recap.kind === 'SWEEP'
                  ? recap.discoveredRateBpm
                    ? `Pace Check Complete - Best Pace: ${recap.discoveredRateBpm.toFixed(1)}/min`
                    : 'Pace Check Summary'
                  : `Session Complete - ${fmtDuration(recap.durationSec)}`}
              </span>
              {recap.earnedNewBest && (
                <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                  New Personal Best
                </span>
              )}
              {recap.demoUnsaved && (
                <span className={`text-[11px] ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  Demo mode (not saved)
                </span>
              )}
            </div>
            <button type="button" onClick={onDismissRecap} className={`text-[11px] hover:underline ${subtleText}`}>
              Dismiss
            </button>
          </div>

          <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums ${subtleText}`}>
            <span>
              In sync <strong className={headingText}>{recap.timeInLockPct.toFixed(0)}%</strong>
            </span>
            <span>
              Longest streak <strong className={headingText}>{fmtDuration(recap.longestStreakSec)}</strong>
            </span>
            <span>
              Peak swing <strong className={headingText}>{recap.peakSwingBpm.toFixed(1)} bpm</strong>
            </span>
          </div>

          {recap.sweepSteps && recap.sweepSteps.length > 0 && (
            <div className="flex flex-col gap-1.5 pt-1">
              {recap.sweepSteps.map(r => {
                const isWinner = recap.discoveredRateBpm === r.rateBpm;
                const topComp = recap.sweepSteps!.reduce((m, s) => Math.max(m, s.composite), 0) || 1;
                return (
                  <div key={r.rateBpm} className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-[11px] font-mono tabular-nums">
                    <span className={`w-14 shrink-0 ${isWinner ? (isDarkMode ? 'text-teal-300 font-semibold' : 'text-teal-700 font-semibold') : subtleText}`}>
                      {r.rateBpm.toFixed(1)}/m
                    </span>
                    <div className={`flex-1 min-w-[80px] h-2 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className={`h-2 rounded-full ${isWinner ? 'bg-teal-500' : isDarkMode ? 'bg-sky-400/70' : 'bg-sky-500/70'}`}
                        style={{ width: `${Math.max(4, (r.composite / topComp) * 100)}%` }}
                      />
                    </div>
                    <span className={`shrink-0 ${isWinner ? (isDarkMode ? 'text-teal-300 font-semibold' : 'text-teal-700 font-semibold') : subtleText}`}>
                      {r.swingBpm.toFixed(1)} bpm{isWinner ? ' (Best)' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {recap.discoveredRateBpm && (
              <button type="button" className={primaryBtnCls} onClick={() => onStartTrainer(recap.discoveredRateBpm!)}>
                <Check size={12} /> Practice at {recap.discoveredRateBpm.toFixed(1)}/m
              </button>
            )}
            <button type="button" className={btnCls} onClick={onSaveSnapshot}>
              <Save size={12} /> Save Snapshot
            </button>
          </div>
        </IntuitiveBentoCard>
      )}

      {/* Main 2-Column Bento */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: 10-Second Wave Lock */}
        <IntuitiveBentoCard
          title="10-Second Wave Lock"
          caption="Breathe smoothly to line up your heart with your natural 10-second wave."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {progress.statusLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[216px] sm:h-[232px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawOrb}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="10-second calm wave lock breathing orb"
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                10-Second Wave Sync
              </span>
              <span className={`text-xs font-semibold ${progress.syncPct !== null ? 'font-mono tabular-nums' : ''} ${headingText}`}>
                {progress.syncPct !== null ? `${progress.syncPct}%` : progress.statusLabel}
              </span>
            </div>

            <SegmentedReserveBar pct={progress.syncPct} isDarkMode={isDarkMode} ariaLabel="10-second wave sync gauge" />

            {isWarmingUp && hasData && !signalNoisy && (
              <div className="space-y-1 pt-1">
                <div className={`flex items-center justify-between text-[10px] ${subtleText}`}>
                  <span>Warming up reading</span>
                  <span className="font-mono tabular-nums">
                    {Math.min(warmupSec, Math.floor(dataSec))} / {warmupSec}s
                  </span>
                </div>
                <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-full bg-sky-500 transition-[width] duration-500"
                    style={{ width: `${Math.max(4, Math.min(100, warmupPct))}%` }}
                  />
                </div>
              </div>
            )}

            {finderActive && (
              <div className="flex flex-col gap-1.5 pt-1">
                {finderResults.map(r => (
                  <div key={r.rateBpm} className="flex items-center gap-2 text-[10px] font-mono tabular-nums">
                    <span className={`w-12 shrink-0 ${subtleText}`}>{r.rateBpm.toFixed(1)}/m</span>
                    <div className={`flex-1 h-1.5 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className={`h-1.5 rounded-full ${isDarkMode ? 'bg-sky-400' : 'bg-sky-600'}`}
                        style={{ width: `${Math.max(4, (r.composite / maxComposite) * 100)}%` }}
                      />
                    </div>
                    <span className={`shrink-0 ${subtleText}`}>{r.swingBpm.toFixed(1)} bpm</span>
                  </div>
                ))}
                <div className="flex items-center gap-2 text-[10px]">
                  <span className={`w-12 shrink-0 font-mono tabular-nums font-semibold ${finderIsScoring ? (isDarkMode ? 'text-teal-300' : 'text-teal-700') : (isDarkMode ? 'text-sky-300' : 'text-sky-700')}`}>
                    {finderStepRate.toFixed(1)}/m
                  </span>
                  <div className={`flex-1 h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className={`h-1.5 rounded-full ${finderIsScoring ? 'bg-teal-500' : 'bg-sky-500'}`}
                      style={{
                        width: `${Math.max(
                          4,
                          ((finderLiveSwing * (0.6 + 0.4 * (finderLiveLock / 100))) / maxComposite) * 100
                        )}%`
                      }}
                    />
                  </div>
                  <span className={`shrink-0 ${subtleText}`}>{finderIsScoring ? 'scoring' : 'settling'}</span>
                </div>
              </div>
            )}
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Live 90s Wave + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title="Live Heart & Breath Wave - Last 90 Seconds"
            caption="Solid line = your heart rhythm · Dashed line = your breathing guide."
            rightHeader={
              isFrozen ? (
                <span className={`text-[10px] font-semibold ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  Paused
                </span>
              ) : null
            }
            isDarkMode={isDarkMode}
          >
            <div
              className="w-full h-[192px] sm:h-[208px] cursor-crosshair"
              onPointerMove={onTracePointerMove}
              onPointerLeave={onTracePointerLeave}
            >
              <CanvasStage
                themed
                mode="continuous"
                maxFps={60}
                onDraw={onDrawTrace}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Heart-rate wave and breathing curve over the last 90 seconds"
              />
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Heart Wave Swing */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Heart Wave Swing
                </span>
                <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                  {bestSwingBpm > 0 ? `Best ${bestSwingBpm.toFixed(1)}` : 'Live'}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {hasData && !signalNoisy && swingBpm > 0 ? swingBpm.toFixed(1) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>bpm</span>
              </div>
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${subtleText}`}>
                <span>{progress.swingTierLabel}</span>
                <span className="font-mono tabular-nums">
                  Streak {fmtDuration(currentStreakSec)}
                  {longestStreakSec > 0 ? ` · Best ${fmtDuration(longestStreakSec)}` : ''}
                </span>
              </div>
            </IntuitiveBentoCard>

            {/* Tile 2: Breathing Pace & Timing */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Breathing Pace & Timing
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
                  {breathBpm > 0 ? breathBpm.toFixed(1) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>breaths/min</span>
              </div>
              <span className={`text-[11px] leading-snug ${subtleText}`}>{phaseSubLabel}</span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
