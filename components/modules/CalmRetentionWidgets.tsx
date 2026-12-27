import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { instrumentJourney } from '../../services/instrumentJourney';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Compass,
  ImageDown,
  RotateCcw,
  Sparkles,
  SunMedium,
  Undo2,
  Wind,
  X
} from 'lucide-react';
import {
  HOW_I_FEEL_TAGS,
  PRACTICE_CONTEXT_TAGS,
  computeComfortBand,
  computeRhythmPath,
  getDaily3DSpotlight,
  getTimeOfDaySuggestion,
  isMeasuredSource,
  updateCalmEntryMeta,
  type CalmPracticeEntry,
  type HowIFeelTag,
  type PracticeContextTag
} from '../../services/calmSessionJournal';
import type { QuickBreathProtocolId } from '../../services/workspacePrefs';
import type { AlienChamberId, AlienLookIndex } from '../alien/alienTypes';
import { SessionReplayView } from '../journey/SessionReplayView';
import { useLens } from '../shared/lens';
import { SessionTagRow } from '../journey/SessionTagRow';
import { useGuideLock, useTrainingState } from '../../hooks/useTraining';
import { formatZoneTime, swingLine, ZONE_NAMES } from '../../services/coherenceTraining';
import { FOLLOWING, getGuideLock, GUIDE_MIN_SEC, type GuideLock } from '../../services/guideLock';
import { paceBelowWinner } from '../../services/resonanceDsp';
import { savePersonalResonanceProfile } from '../../services/resonanceProfileStore';
import { resolveSessionCompleteDemoLabels } from '../../services/signalLabels';

export interface CalmMomentumStripProps {
  journal: CalmPracticeEntry[];
  latestBalance: number;
  isDarkMode: boolean;
  onSelectProtocol: (id: QuickBreathProtocolId) => void;
  onEnterSpotlight: (chamberId: AlienChamberId, lookIndex: AlienLookIndex) => void;
}

export const CalmMomentumStrip: React.FC<CalmMomentumStripProps> = ({
  journal,
  latestBalance,
  isDarkMode,
  onSelectProtocol,
  onEnterSpotlight
}) => {
  const suggestion = useMemo(() => getTimeOfDaySuggestion(new Date()), []);
  const spotlight = useMemo(() => getDaily3DSpotlight(new Date()), []);
  const rhythm = useMemo(() => computeRhythmPath(journal, Date.now(), instrumentJourney.allDayKeys()), [journal]);
  const band = useMemo(() => computeComfortBand(journal, latestBalance), [journal, latestBalance]);

  const cardCls = isDarkMode
    ? 'border-slate-800/80 bg-slate-950/50 text-slate-200'
    : 'border-slate-200 bg-slate-50/90 text-slate-800';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="flex flex-col gap-2 min-w-0">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${cardCls}`}>
          <div className="min-w-0">
            <div className={`text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
              <SunMedium size={12} />
              <span>{`${suggestion.periodLabel} Pick`}</span>
            </div>
            <div className="text-xs font-medium truncate">{suggestion.headline}</div>
          </div>
          <button
            type="button"
            onClick={() => onSelectProtocol(suggestion.protocolId)}
            className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              isDarkMode
                ? 'border-teal-400/50 bg-teal-500/15 text-teal-200 hover:bg-teal-500/25'
                : 'border-teal-600/50 bg-teal-50 text-teal-900 hover:bg-teal-100'
            }`}
          >
            Start
          </button>
        </div>

        <div className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${cardCls}`}>
          <div className="min-w-0">
            <div className={`text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
              <Compass size={12} />
              <span>{"Today's 3D Room"}</span>
            </div>
            <div className="text-xs font-medium truncate">{`${spotlight.roman} · ${spotlight.name}`}</div>
          </div>
          <button
            type="button"
            onClick={() => onEnterSpotlight(spotlight.chamberId, spotlight.lookIndex)}
            className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              isDarkMode
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
                : 'border-amber-500/60 bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            Enter 3D
          </button>
        </div>
      </div>

      {journal.length > 0 && (
        <div
          className={`px-3 py-1.5 rounded-lg border text-[11px] flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
            isDarkMode ? 'border-slate-800/70 bg-slate-900/40 text-slate-300' : 'border-slate-200 bg-white text-slate-700'
          }`}
        >
          <span className={`font-semibold ${isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}`}>
            {rhythm.statusLabel}
          </span>
          <span className={mutedCls}>
            {`${rhythm.activeDays7d} active day${rhythm.activeDays7d === 1 ? '' : 's'} this week (rest days protected)`}
          </span>
          {band.count7d >= 2 && (
            <span className={mutedCls}>{`· 7-Day Comfort Band ${band.low}-${band.high}`}</span>
          )}
        </div>
      )}
    </div>
  );
};

export interface SessionCompleteCardProps {
  entry: CalmPracticeEntry;
  journal: CalmPracticeEntry[];
  isDarkMode: boolean;
  isReplaying?: boolean;
  onUpdateMeta: (id: string, patch: { feeling?: HowIFeelTag; contextTag?: PracticeContextTag }) => void;
  onUndo: (id: string) => void;
  onClose: () => void;
  onExportShareCard: () => void;
}

export const SessionCompleteCard: React.FC<SessionCompleteCardProps> = ({
  entry,
  journal,
  isDarkMode,
  isReplaying = false,
  onUpdateMeta,
  onUndo,
  onClose,
  onExportShareCard
}) => {
  const band = useMemo(
    () => computeComfortBand(journal, entry.afterBalance),
    [journal, entry.afterBalance]
  );

  const { t } = useLens();
  const isDemo = entry.source === 'demo';
  const { lastSummary } = useTrainingState();
  const training = lastSummary?.entryId === entry.id ? lastSummary : null;
  // The label belongs to the finished session, so it must not change when the replay stops.
  const replayAtFinishRef = useRef({ entryId: entry.id, isReplaying });
  if (replayAtFinishRef.current.entryId !== entry.id) replayAtFinishRef.current = { entryId: entry.id, isReplaying };
  const demoLabels = resolveSessionCompleteDemoLabels(replayAtFinishRef.current.isReplaying);

  const deltaBpm = entry.afterBpm - entry.beforeBpm;
  const deltaBal = entry.beforeBalance > 0 && entry.afterBalance > 0 ? entry.afterBalance - entry.beforeBalance : null;
  const scoredSec = training ? training.zoneSec.low + training.zoneSec.mid + training.zoneSec.high : 0;
  const swing = swingLine(training?.swingBpm);
  const deltaHrv = entry.afterHrvMs - entry.beforeHrvMs;
  const fmtDelta = (v: number, unit = '') => (v === 0 ? `steady` : `${v > 0 ? '+' : ''}${v}${unit}`);
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  const chipCls = (active: boolean) =>
    `min-h-[38px] px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
      active
        ? isDarkMode
          ? 'border-teal-400/60 bg-teal-500/20 text-teal-100'
          : 'border-teal-600 bg-teal-50 text-teal-900'
        : isDarkMode
          ? 'border-slate-700/80 bg-slate-900/60 text-slate-300 hover:border-slate-500'
          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
    }`;

  return (
    <div
      id="session-complete-card"
      style={{ scrollMarginTop: 'calc(var(--shell-header-h, 58px) + 12px)' }}
      role="region"
      aria-label="Session Complete"
      className={`rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-3 ${
        isDarkMode
          ? 'border-emerald-400/45 bg-emerald-950/20 text-slate-100'
          : 'border-emerald-500/50 bg-emerald-50/60 text-slate-900'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CheckCircle2 size={16} className={isDarkMode ? 'text-emerald-300' : 'text-emerald-700'} />
          <span className="text-sm font-semibold">Session Complete</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[10.5px] font-medium ${
              isMeasuredSource(entry.source)
                ? isDarkMode
                  ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-emerald-500 bg-emerald-100 text-emerald-900'
                : isDarkMode
                  ? 'border-amber-400/45 bg-amber-950/60 text-amber-200'
                  : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            {entry.source === 'hardware'
              ? 'Saved to Private Calm Journal'
              : entry.source === 'camera'
                ? 'Saved · Fingertip camera'
              : entry.source === 'demo'
                ? demoLabels.sourceBadge
                : 'Saved Locally'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {!isDemo && <button
            type="button"
            onClick={() => onUndo(entry.id)}
            className={`min-h-[36px] px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-medium ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950'
            }`}
          >
            <Undo2 size={13} />
            <span>Undo Save</span>
          </button>}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close session summary"
            className={`min-h-[36px] px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-medium ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950'
            }`}
          >
            <X size={13} />
            <span>Close</span>
          </button>
        </div>
      </div>

      {entry.replay && <SessionReplayView key={entry.id} replay={entry.replay} isDarkMode={isDarkMode} />}

      {training && training.averageScore !== null && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'Time in sync', value: formatZoneTime(training.zoneSec.high), sub: `of ${formatZoneTime(scoredSec)} scored` },
              { label: 'Average score', value: `${training.averageScore}`, sub: 'of 100, how your heart followed the guide' }
            ].map(tile => (
              <div
                key={tile.label}
                className={`rounded-xl border p-3 ${isDarkMode ? 'border-emerald-400/40 bg-slate-950/50' : 'border-emerald-500/50 bg-white'}`}
              >
                <div className={`text-[11px] ${mutedCls}`}>{tile.label}</div>
                <div className="text-2xl font-bold font-mono tabular-nums">{tile.value}</div>
                <div className={`text-[11px] ${mutedCls}`}>{tile.sub}</div>
              </div>
            ))}
          </div>
          {swing && !entry.replay && <p className="text-sm font-medium">{`${swing}.`}</p>}
        </div>
      )}

      {/* Before -> After Summary. The replay already holds the heart rate. */}
      <div className={`grid ${entry.replay ? 'grid-cols-2' : 'grid-cols-3'} gap-2 font-mono tabular-nums`}>
        {!entry.replay && <div className={`rounded-xl border p-2.5 ${isDarkMode ? 'border-slate-800/80 bg-slate-950/50' : 'border-slate-200 bg-white'}`}>
          <div className={`text-[10px] font-sans ${mutedCls}`}>{t('Heartbeats a minute', 'Heart Rate (BPM)')}</div>
          <div className="text-xs sm:text-sm font-semibold mt-0.5 whitespace-nowrap">
            {`${entry.beforeBpm > 0 ? entry.beforeBpm : '--'} to ${entry.afterBpm > 0 ? entry.afterBpm : '--'}`}
          </div>
          <div className={`text-[10.5px] ${mutedCls}`}>{fmtDelta(deltaBpm, t(' beats', ' BPM'))}</div>
        </div>}

        <div className={`rounded-xl border p-2.5 ${isDarkMode ? 'border-slate-800/80 bg-slate-950/50' : 'border-slate-200 bg-white'}`}>
          <div className={`text-[10px] font-sans ${mutedCls}`}>Resting Balance (/100)</div>
          <div className="text-xs sm:text-sm font-semibold mt-0.5 whitespace-nowrap">
            {`${entry.beforeBalance > 0 ? entry.beforeBalance : '--'} to ${entry.afterBalance > 0 ? entry.afterBalance : '--'}`}
          </div>
          <div className={`text-[10.5px] ${mutedCls}`}>{deltaBal === null ? 'Needs a minute of beats first' : fmtDelta(deltaBal, ' pts')}</div>
        </div>

        <div className={`rounded-xl border p-2.5 ${isDarkMode ? 'border-slate-800/80 bg-slate-950/50' : 'border-slate-200 bg-white'}`}>
          <div className={`text-[10px] font-sans ${mutedCls}`}>{t('Beat-to-beat change (ms)', 'RMSSD (ms)')}</div>
          <div className="text-xs sm:text-sm font-semibold mt-0.5 whitespace-nowrap">
            {`${entry.beforeHrvMs > 0 ? entry.beforeHrvMs : '--'} to ${entry.afterHrvMs > 0 ? entry.afterHrvMs : '--'}`}
          </div>
          <div className={`text-[10.5px] ${mutedCls}`}>{fmtDelta(deltaHrv, ' ms')}</div>
        </div>
      </div>

      {training && (
        <div className={`rounded-xl border p-2.5 space-y-1.5 ${isDarkMode ? 'border-slate-800/80 bg-slate-950/50' : 'border-slate-200 bg-white'}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
            <span className="font-semibold">
              {training.leveledUp ? `You reached level ${training.level + 1}` : `Training level ${training.level}`}
            </span>
            <span className={mutedCls}>
              {training.isDemo ? demoLabels.trainingNote : `Longest stretch in sync ${formatZoneTime(training.longestHighSec)}`}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['low', 'mid', 'high'] as const).map(zone => (
              <div key={zone}>
                <div className={`text-[11px] ${mutedCls}`}>{ZONE_NAMES[zone]}</div>
                <div className="text-sm font-semibold font-mono tabular-nums">{formatZoneTime(training.zoneSec[zone])}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={`text-xs ${mutedCls}`}>{band.summaryText}</div>

      {/* Notes belong to a saved session */}
      {!isDemo && <>
      {/* 1-tap How I Feel */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`text-[11px] font-medium mr-1 ${mutedCls}`}>How I Feel:</span>
        {HOW_I_FEEL_TAGS.map(tag => (
          <button
            key={tag}
            type="button"
            aria-pressed={entry.feeling === tag}
            onClick={() => onUpdateMeta(entry.id, { feeling: tag })}
            className={chipCls(entry.feeling === tag)}
          >
            {tag}
          </button>
        ))}
      </div>

      {/* 1-tap Context Tags */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`text-[11px] font-medium mr-1 ${mutedCls}`}>Context:</span>
        {PRACTICE_CONTEXT_TAGS.map(tag => (
          <button
            key={tag}
            type="button"
            aria-pressed={entry.contextTag === tag}
            onClick={() => onUpdateMeta(entry.id, { contextTag: tag })}
            className={chipCls(entry.contextTag === tag)}
          >
            {tag}
          </button>
        ))}
      </div>

      <SessionTagRow
        tags={journal.find(e => e.id === entry.id)?.tags}
        onChange={tags => updateCalmEntryMeta(entry.id, { tags })}
        isDarkMode={isDarkMode}
      />
      </>}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className={`text-[11px] ${mutedCls}`}>
          {`${entry.protocolLabel} · ${entry.cadenceBpm.toFixed(1)} breaths/min`}
        </span>
        <button
          type="button"
          onClick={onExportShareCard}
          className={`min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors ${
            isDarkMode
              ? 'border-amber-400/50 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
              : 'border-amber-500/60 bg-amber-50 text-amber-900 hover:bg-amber-100'
          }`}
        >
          <ImageDown size={14} />
          <span>Download Share Card (PNG)</span>
        </button>
      </div>
    </div>
  );
};

export interface SweetSpotWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  isConnected: boolean;
  isDarkMode: boolean;
  onSetPacerRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onLockWinner?: (rateBpm: number) => void;
}

const WIZARD_RATES = [6.5, 6.0, 5.5, 5.0, 4.5] as const;
const STEP_SECONDS = 60;

interface WizardStep {
  rate: number;
  /** How the heart followed this pace and how far it swung, once the pace has run for 45 s. */
  lock: GuideLock | null;
  skippedForComfort: boolean;
}

const wizardStep = (rate: number): WizardStep => ({ rate, lock: null, skippedForComfort: false });

/** The pace with the widest swing, among those the heart followed. One pace alone has nothing to win against. */
const widest = (steps: readonly WizardStep[]): WizardStep | null =>
  steps.filter(s => s.lock !== null).length < 2
    ? null
    : steps
        .filter(s => !s.skippedForComfort && s.lock !== null && s.lock.follow >= FOLLOWING)
        .reduce<WizardStep | null>((best, s) => (best && best.lock!.swingBpm >= s.lock!.swingBpm ? best : s), null);

export const SweetSpotWizardModal: React.FC<SweetSpotWizardModalProps> = ({
  isOpen,
  onClose,
  isConnected,
  isDarkMode,
  onSetPacerRate,
  onLockWinner
}) => {
  const popup = useDialogFocus();
  const guideLock = useGuideLock();
  const [stepIdx, setStepIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState(STEP_SECONDS);
  const [finished, setFinished] = useState(false);
  const [comfortNote, setComfortNote] = useState<string | null>(null);
  const [lockedRate, setLockedRate] = useState<number | null>(null);
  const [steps, setSteps] = useState<WizardStep[]>(() => WIZARD_RATES.map(wizardStep));
  const stepsRef = useRef(steps);
  stepsRef.current = steps;

  const start = useCallback(() => {
    setStepIdx(0);
    setRemainingSec(STEP_SECONDS);
    setFinished(false);
    setComfortNote(null);
    setLockedRate(null);
    setSteps(WIZARD_RATES.map(wizardStep));
    onSetPacerRate(WIZARD_RATES[0], true, 0.42);
  }, [onSetPacerRate]);

  useEffect(() => {
    if (isOpen) start();
  }, [isOpen, start]);

  const goOn = useCallback(() => {
    const all = stepsRef.current;
    const next = stepIdx + 1;
    // When the slowest pace wins, the best one may be slower still
    const slower = next < all.length ? null : paceBelowWinner(widest(all)?.rate, all.map(s => s.rate));
    if (next >= all.length && slower === null) {
      setFinished(true);
      setRemainingSec(0);
      return;
    }
    if (slower !== null) setSteps(prev => [...prev, wizardStep(slower)]);
    setStepIdx(next);
    setRemainingSec(STEP_SECONDS);
    onSetPacerRate(slower ?? all[next].rate, true, 0.42);
  }, [stepIdx, onSetPacerRate]);
  const goOnRef = useRef(goOn);
  goOnRef.current = goOn;

  useEffect(() => {
    if (!isOpen || finished) return;
    let left = STEP_SECONDS;
    const id = window.setInterval(() => {
      const lock = getGuideLock();
      if (lock?.ready && STEP_SECONDS - left >= GUIDE_MIN_SEC) {
        setSteps(prev => prev.map((s, i) => (i === stepIdx ? { ...s, lock } : s)));
      }
      left -= 1;
      if (left <= 0) goOnRef.current();
      else setRemainingSec(left);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isOpen, finished, stepIdx]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const winner = widest(steps);
  const topSwing = Math.max(1, ...steps.map(s => s.lock?.swingBpm ?? 0));
  const currentRate = steps[stepIdx]?.rate ?? 6.0;
  const measuredCount = steps.filter(s => s.lock !== null).length;

  const handleAirHungerStepUp = () => {
    const saferRate = Math.min(7.0, Number((currentRate + 0.5).toFixed(1)));
    onSetPacerRate(saferRate, true, 0.42);
    setSteps(prev => prev.map((s, i) => (i >= stepIdx ? { ...s, skippedForComfort: true } : s)));
    setComfortNote(
      `Stepped up to a gentler pace (${saferRate.toFixed(1)} breaths/min) — keep breaths light and effortless.`
    );
    setFinished(true);
  };

  const handleLockWinner = () => {
    if (!winner) return;
    const rate = winner.rate;
    const cycle = 60 / rate;
    const inh = Math.max(1.8, Math.round(cycle * 0.42 * 10) / 10);
    const exh = Math.max(2.2, Math.round((cycle - inh) * 10) / 10);
    try {
      savePersonalResonanceProfile({
        rateBpm: rate,
        exhaleRatio: 0.58,
        source: isConnected ? 'RESONANCE_TUNER' : 'MANUAL',
        timestamp: Date.now(),
        steps: steps.map(s => ({
          rateBpm: s.rate,
          swingBpm: Number((s.lock?.swingBpm ?? 0).toFixed(1)),
          lockScore: Math.round(100 * (s.lock?.follow ?? 0)),
          lfPower: 0,
          samples: Math.round(s.lock?.seconds ?? 0),
          composite: s.lock ? Math.round((100 * s.lock.swingBpm) / topSwing) : 0
        }))
      });
    } catch {
      // Ignore profile storage errors
    }
    onSetPacerRate(rate, true, 0.42);
    onLockWinner?.(rate);
    setLockedRate(rate);
    setComfortNote(`Locked ${rate.toFixed(1)} breaths/min (${inh}s in / ${exh}s out) across all views.`);
  };

  const panelCls = isDarkMode
    ? 'bg-[#0b0f17] border-slate-700/80 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  const modalContent = (
    <div
      ref={popup}
      role="dialog"
      aria-modal="true"
      aria-label="Personal Sweet-Spot Finder"
      className="fixed inset-0 z-[115] flex items-center justify-center p-3 sm:p-5 bg-black/75"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-2xl border p-4 sm:p-5 shadow-2xl space-y-4 ${panelCls}`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className={`text-[10.5px] font-semibold uppercase tracking-wider flex items-center gap-1.5 ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
              <Sparkles size={13} />
              <span>5-Minute Sweet-Spot Finder</span>
            </div>
            <h2 className="text-base sm:text-lg font-semibold mt-0.5">
              {!finished
                ? `Step ${stepIdx + 1} of ${steps.length} · ${currentRate.toFixed(1)} breaths/min`
                : winner
                  ? `Your best pace today: ${winner.rate.toFixed(1)}/min`
                  : 'No clear winner this time'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sweet-Spot Finder"
            className={`min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border shrink-0 ${
              isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-600 hover:text-slate-950'
            }`}
          >
            <X size={16} />
          </button>
        </div>

        <p className={`text-xs leading-relaxed ${mutedCls}`}>
          {finished
            ? winner
              ? `Your heart swung ${Math.round(winner.lock!.swingBpm)} beats with each breath here. The best pace moves from day to day, so check again in two weeks.`
              : 'Your heart was not on the wave long enough to compare. Breathe each pace for its full minute with your sensor on.'
            : 'Breathe softly with the guide for 60 seconds at each pace. Your body does not need big breaths — keep them quiet and easy.'}
        </p>

        {/* Live Heart-Swing Comparison Bars */}
        <div className="space-y-1">
          <div className={`text-[10px] font-mono text-right ${mutedCls}`}>Heart swing with each breath (beats)</div>
          <div className="grid gap-2 pt-0.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((m, idx) => {
            const isCurrent = !finished && idx === stepIdx;
            const isWinner = finished && winner?.rate === m.rate && !m.skippedForComfort;
            const barPct = m.skippedForComfort || !m.lock ? 8 : Math.max(10, (100 * m.lock.swingBpm) / topSwing);
            return (
              <div key={m.rate} className="flex flex-col items-center gap-1.5">
                <span className={`text-[10px] font-mono tabular-nums ${isWinner ? (isDarkMode ? 'text-teal-300 font-bold' : 'text-teal-700 font-bold') : mutedCls}`}>
                  {m.skippedForComfort ? 'skip' : m.lock ? `${Math.round(m.lock.swingBpm)}` : '--'}
                </span>
                <div className={`w-full h-24 rounded-xl border flex items-end p-1 overflow-hidden ${isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-slate-100'}`}>
                  <div
                    className={`w-full rounded-lg transition-all duration-500 ${
                      m.skippedForComfort
                        ? 'bg-slate-600/40'
                        : isWinner
                          ? 'bg-emerald-400'
                          : isCurrent
                            ? 'bg-teal-400'
                            : 'bg-cyan-500/60'
                    }`}
                    style={{ height: `${barPct}%` }}
                  />
                </div>
                <span className={`text-[11px] font-mono tabular-nums ${isCurrent || isWinner ? 'font-bold' : mutedCls}`}>
                  {m.rate.toFixed(1)}
                </span>
              </div>
            );
          })}
          </div>
        </div>

        {comfortNote && (
          <div
            className={`px-3 py-2 rounded-xl border text-xs ${
              isDarkMode ? 'border-emerald-400/40 bg-emerald-950/30 text-emerald-200' : 'border-emerald-500/40 bg-emerald-50 text-emerald-900'
            }`}
          >
            {comfortNote}
          </div>
        )}

        {!finished ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className={mutedCls}>{`Step timer: ${remainingSec}s left`}</span>
              <span className={isDarkMode ? 'text-teal-300' : 'text-teal-700'}>{guideLock?.ready ? `Following ${Math.round(100 * guideLock.follow)} of 100` : 'Finding your rhythm'}</span>
            </div>

            <button
              type="button"
              onClick={handleAirHungerStepUp}
              className={`w-full min-h-[40px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                isDarkMode
                  ? 'border-amber-400/50 bg-amber-950/40 text-amber-100 hover:bg-amber-900/50'
                  : 'border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100'
              }`}
            >
              Feeling Air Hunger? Step Up Safely
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={goOn}
                className={`flex-1 min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                  isDarkMode
                    ? 'border-teal-400/60 bg-teal-500/20 text-teal-100 hover:bg-teal-500/30'
                    : 'border-teal-600 bg-teal-600 text-white hover:bg-teal-700'
                }`}
              >
                <Wind size={13} />
                <span>{stepIdx < steps.length - 1 ? 'Next Pace' : 'See Result'}</span>
              </button>
              {measuredCount >= 2 && (
                <button
                  type="button"
                  onClick={() => setFinished(true)}
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium ${
                    isDarkMode ? 'border-slate-700 text-slate-200 hover:border-slate-500' : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  Finish Early
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {winner && <button
              type="button"
              onClick={handleLockWinner}
              className={`flex-1 min-h-[42px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                lockedRate !== null
                  ? isDarkMode
                    ? 'bg-emerald-500/25 border border-emerald-400/60 text-emerald-100'
                    : 'bg-emerald-600 text-white'
                  : isDarkMode
                    ? 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                    : 'bg-teal-700 text-white hover:bg-teal-800'
              }`}
            >
              {lockedRate !== null ? `Using ${lockedRate.toFixed(1)}/min` : 'Use It Everywhere'}
            </button>}
            {lockedRate !== null && (
              <button
                type="button"
                onClick={onClose}
                className={`min-h-[42px] px-4 rounded-xl border text-xs font-semibold transition-colors ${
                  isDarkMode
                    ? 'border-teal-400/60 bg-teal-500/20 text-teal-100 hover:bg-teal-500/30'
                    : 'border-teal-600 bg-teal-50 text-teal-900 hover:bg-teal-100'
                }`}
              >
                Done
              </button>
            )}
            <button
              type="button"
              onClick={start}
              className={`min-h-[42px] px-3 inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium ${
                isDarkMode ? 'border-slate-700 text-slate-200 hover:border-slate-500' : 'border-slate-300 text-slate-700 hover:border-slate-400'
              }`}
            >
              <RotateCcw size={13} />
              <span>Run Again</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : null;
};
