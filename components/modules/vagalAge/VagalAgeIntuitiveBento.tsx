import React, { useCallback, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Minus,
  Play,
  Plus,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { ActionSegmentedControl } from '../../shared/ModuleTemplatePrimitives';
import {
  NORM_MAX_AGE,
  NORM_MIN_AGE,
  type VagalAgeEntry,
  type VagalSex
} from '../../../services/vagalAgeNorms';
import { VAGAL_WARMUP_SEC, type VagalReadinessState } from '../../../services/vagal_ageDsp';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { fade } from '../../../services/chartColors';
import { aboutAge, personOfAge } from './ageText';
import {
  buildVagalAgeIntuitiveCoachingLine,
  computePeerComparisonPct,
  drawVagalAgeHeroDialCanvas
} from './vagalAgeIntuitiveCanvas';

export type VagalAgeChartView = 'NORMS' | 'TREND' | 'LIVE';

interface VagalAgeIntuitiveBentoProps {
  userAge: number;
  ageDraft: string;
  sex: VagalSex;
  profileSessionOnlyNote: boolean;
  isOffline: boolean;
  isSimulating: boolean;
  isConnected?: boolean;
  hasLiveSignal: boolean;
  readiness: VagalReadinessState;
  capture: { startTs: number; durationSec: number } | null;
  durationSec: number;
  captureProgress: number;
  captureRemaining: number;
  captureChime: boolean;
  isMasterMuted: boolean;
  captureNotice: { text: string; tone: 'amber' | 'cyan' } | null;
  lastResultId: string | null;
  latest: VagalAgeEntry | null;
  ageStr: string;
  ageDelta: number;
  settledPct: number;
  statusColor: string;
  statusLabel: string;
  ghostRmssdMs: number | null;
  ghostAgeStr: string | null;
  liveHr: number;
  baselineMeanMs: number | null;
  baselineCount: number;
  isPacedDisplay: boolean;
  pacerActiveNow: boolean;
  canStopPacer: boolean;
  view: VagalAgeChartView;
  log: VagalAgeEntry[];
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onAgeDraftChange: (v: string) => void;
  onUpdateAge: (age: number) => void;
  onUpdateSex: (sex: VagalSex) => void;
  onSetDurationSec: (sec: number) => void;
  onToggleCaptureChime: () => void;
  onStartCapture: () => void;
  onCancelCapture: () => void;
  onStopLinkedPacer: () => void;
  onOpenBreathPacer?: () => void;
  onDismissCaptureNotice: () => void;
  onChangeView: (v: VagalAgeChartView) => void;
  onDrawMainChart: (frame: CanvasDrawContext) => void;
  onChartPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onChartPointerLeave: () => void;
  onDeleteLogEntry: (id: string) => void;
  onClearLog: () => void;
  formatAgo: (ts: number) => string;
  formatAgeForEntry: (entry: VagalAgeEntry) => { str: string; color: string };
}

export const VagalAgeIntuitiveBento: React.FC<VagalAgeIntuitiveBentoProps> = ({
  userAge,
  ageDraft,
  sex,
  profileSessionOnlyNote,
  isOffline,
  isSimulating,
  hasLiveSignal,
  readiness: readinessNow,
  capture,
  durationSec,
  captureProgress,
  captureRemaining,
  captureChime,
  isMasterMuted,
  captureNotice,
  lastResultId,
  latest,
  ageStr: ageStrNow,
  ageDelta: ageDeltaNow,
  settledPct: settledPctNow,
  statusColor,
  statusLabel,
  ghostRmssdMs: ghostRmssdMsNow,
  ghostAgeStr: ghostAgeStrNow,
  liveHr: liveHrNow,
  baselineMeanMs: baselineMeanMsNow,
  baselineCount,
  isPacedDisplay,
  pacerActiveNow,
  canStopPacer,
  view,
  log,
  isDarkMode,
  isHidden,
  isPowered,
  onAgeDraftChange,
  onUpdateAge,
  onUpdateSex,
  onSetDurationSec,
  onToggleCaptureChime,
  onStartCapture,
  onCancelCapture,
  onStopLinkedPacer,
  onOpenBreathPacer,
  onDismissCaptureNotice,
  onChangeView,
  onDrawMainChart,
  onChartPointerMove,
  onChartPointerLeave,
  onDeleteLogEntry,
  onClearLog,
  formatAgo,
  formatAgeForEntry
}) => {
  // The printed numbers turn over together; only the reading countdown counts every second
  const {
    readiness,
    ageStr,
    ageDelta,
    settledPct,
    ghostRmssdMs,
    ghostAgeStr,
    liveHr,
    baselineMeanMs
  } = useCalmReadout({
    readiness: readinessNow,
    ageStr: ageStrNow,
    ageDelta: ageDeltaNow,
    settledPct: settledPctNow,
    ghostRmssdMs: ghostRmssdMsNow,
    ghostAgeStr: ghostAgeStrNow,
    liveHr: liveHrNow,
    baselineMeanMs: baselineMeanMsNow
  });
  const s = getIntuitiveBentoSurface(isDarkMode);
  const [logOpen, setLogOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const peerPct = computePeerComparisonPct(Boolean(latest), settledPct, isOffline);
  const coach = buildVagalAgeIntuitiveCoachingLine({
    isOffline,
    signalNoisy: readiness.signalNoisy,
    captureActive: Boolean(capture),
    captureRemainingSec: captureRemaining,
    hasLatest: Boolean(latest),
    ageStr,
    ageDelta,
    readinessCode: readiness.code,
    warmupRemainingSec: Math.max(0, VAGAL_WARMUP_SEC - readiness.warmupSec)
  });

  const heroRef = useRef({
    isDarkMode,
    isOffline,
    signalNoisy: readiness.signalNoisy,
    hasLiveSignal,
    captureActive: Boolean(capture),
    captureProgress,
    captureRemainingSec: captureRemaining,
    ageStr,
    userAge,
    ageDelta,
    hasLatest: Boolean(latest),
    ghostAgeStr,
    warmupProgress: readiness.warmupProgress,
    accentColor: statusColor
  });
  heroRef.current = {
    isDarkMode,
    isOffline,
    signalNoisy: readiness.signalNoisy,
    hasLiveSignal,
    captureActive: Boolean(capture),
    captureProgress,
    captureRemainingSec: captureRemaining,
    ageStr,
    userAge,
    ageDelta,
    hasLatest: Boolean(latest),
    ghostAgeStr,
    warmupProgress: readiness.warmupProgress,
    accentColor: statusColor
  };

  const handleDrawHero = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    drawVagalAgeHeroDialCanvas({
      ctx,
      width,
      height,
      ...heroRef.current,
      elapsed
    });
  }, []);

  const viewCaption =
    view === 'NORMS'
      ? 'Solid dot = saved reading · hollow ring = right now · shading = typical range for your age'
      : view === 'TREND'
        ? 'Solid = morning · hollow = other time · curve = weekly average · shading = usual range'
        : 'Last 60 seconds of live calm recovery · dashed line = typical for your age';

  const barLabel = capture
    ? 'Reading progress'
    : latest
      ? 'Vs people your age'
      : readiness.code === 'WARMING_UP'
        ? 'Settling rhythm'
        : 'Vs people your age';

  const barPct = capture
    ? Math.round(captureProgress * 100)
    : latest
      ? peerPct
      : readiness.code === 'WARMING_UP'
        ? Math.round(readiness.warmupProgress * 100)
        : hasLiveSignal
          ? 0
          : null;

  const barRightNote = capture
    ? `${captureRemaining}s left`
    : latest
      ? `Top ${Math.max(1, 100 - peerPct)}%`
      : hasLiveSignal
        ? `${readiness.count} beats`
        : '--';

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice
        notice={captureNotice?.text ?? null}
        onDismiss={onDismissCaptureNotice}
        isDarkMode={isDarkMode}
      />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={{
          text: `${coach.title}: ${coach.detail}`,
          tone: coach.tone
        }}
        primary={
          <div className="flex flex-wrap items-center gap-2">
            {capture ? (
              <button
                type="button"
                onClick={onCancelCapture}
                className={`h-8 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${
                  isDarkMode
                    ? 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                    : 'border-amber-400 bg-amber-50 text-amber-800'
                }`}
              >
                <Square size={11} /> Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartCapture}
                disabled={!isPowered || readiness.count < 4 || readiness.signalNoisy}
                className={`h-8 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDarkMode
                    ? 'border-teal-500/60 bg-teal-950/50 text-teal-200 hover:bg-teal-900/50'
                    : 'border-teal-500 bg-teal-50 text-teal-900 hover:bg-teal-100'
                }`}
              >
                <Play size={11} /> Start reading
              </button>
            )}
            {!capture && (
              <ActionSegmentedControl<number>
                ariaLabel="Reading duration"
                value={durationSec}
                onChange={onSetDurationSec}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={[
                  { value: 120, label: '2m' },
                  { value: 180, label: '3m' },
                  { value: 300, label: '5m' }
                ]}
              />
            )}
          </div>
        }
        controls={
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className={`text-[11px] font-medium ${s.subtleText}`}>Age</span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => onUpdateAge(userAge - 1)}
                className={`p-1.5 rounded-lg border ${s.innerSurface} ${s.headingText}`}
                aria-label="Decrease age"
              >
                <Minus size={11} />
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={NORM_MIN_AGE}
                max={NORM_MAX_AGE}
                value={ageDraft}
                onChange={e => {
                  const raw = e.target.value;
                  onAgeDraftChange(raw);
                  const n = parseInt(raw, 10);
                  if (/^\d{2}$/.test(raw.trim()) && Number.isFinite(n) && n >= NORM_MIN_AGE && n <= NORM_MAX_AGE) {
                    onUpdateAge(n);
                  }
                }}
                onBlur={() => {
                  const n = parseInt(ageDraft, 10);
                  if (Number.isFinite(n)) onUpdateAge(n);
                  else onAgeDraftChange(String(userAge));
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                className={`w-12 text-center text-xs font-semibold tabular-nums rounded-lg border py-1 ${
                  isDarkMode
                    ? 'bg-slate-950 border-slate-700 text-slate-100'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
                aria-label="Your age"
              />
              <button
                type="button"
                onClick={() => onUpdateAge(userAge + 1)}
                className={`p-1.5 rounded-lg border ${s.innerSurface} ${s.headingText}`}
                aria-label="Increase age"
              >
                <Plus size={11} />
              </button>
            </div>

            <ActionSegmentedControl<VagalSex>
              ariaLabel="Compare with"
              value={sex}
              onChange={onUpdateSex}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'female', label: 'Women' },
                { value: 'male', label: 'Men' },
                { value: 'pooled', label: 'All' }
              ]}
            />
            {profileSessionOnlyNote && (
              <span className={`text-[10px] ${s.subtleText}`}>preview only</span>
            )}
          </div>
        }
        utilities={
          <button
            type="button"
            onClick={onToggleCaptureChime}
            className={`h-8 px-2.5 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 transition ${
              captureChime && !isMasterMuted
                ? isDarkMode
                  ? 'border-teal-500/50 bg-teal-950/40 text-teal-200'
                  : 'border-teal-400 bg-teal-50 text-teal-800'
                : `${s.innerSurface} ${s.subtleText}`
            }`}
          >
            {captureChime && !isMasterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
            {isMasterMuted ? 'Muted' : captureChime ? 'Chime On' : 'Chime'}
          </button>
        }
      />

      {!capture && lastResultId && latest?.id === lastResultId && (
        <div
          className={`rounded-xl border px-3 py-2 text-[11px] leading-snug ${
            isDarkMode
              ? 'border-teal-500/40 bg-teal-950/25 text-teal-200'
              : 'border-teal-300 bg-teal-50 text-teal-900'
          }`}
        >
          Saved. Your nervous system reads like that of a {personOfAge(ageStr)} this time (reading quality{' '}
          {Math.round(latest.quality)} out of 100).
        </div>
      )}

      {isPacedDisplay && (
        <div
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${
            isDarkMode
              ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="break-words min-w-[min(210px,100%)] flex-1">
            Slow breathing boosts your reading temporarily — breathe naturally for a fair comparison.
          </span>
          {pacerActiveNow && canStopPacer && (
            <button
              type="button"
              onClick={onStopLinkedPacer}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium shrink-0 ${
                isDarkMode
                  ? 'border-amber-400/50 bg-amber-900/40 text-amber-100 hover:bg-amber-800/50'
                  : 'border-amber-500 bg-white text-amber-900 hover:bg-amber-100'
              }`}
            >
              <Square size={10} /> Stop Breath Guide
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Card: Hero Age Dial + Peer Comparison */}
        <IntuitiveBentoCard
          title="Nervous-system age"
          caption={statusLabel}
          rightHeader={
            latest ? (
              <span
                className="text-[11px] font-semibold px-2 py-0.5 rounded-full border"
                style={{
                  color: statusColor,
                  borderColor: fade(statusColor, 0.27)
                }}
              >
                {ageStr} yrs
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
              onDraw={handleDrawHero}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Nervous-system age calm reading dial"
            />
          </div>

          <div className="flex flex-col gap-1.5 mt-1">
            <div className={`flex items-center justify-between text-[11px] ${s.subtleText}`}>
              <span>{barLabel}</span>
              <span className="font-mono tabular-nums">{barRightNote}</span>
            </div>
            <SegmentedReserveBar pct={barPct} isDarkMode={isDarkMode} ariaLabel={barLabel} />
          </div>
        </IntuitiveBentoCard>

        {/* Right Stage: 3-View Calm Curve + Twin Tiles */}
        <IntuitiveBentoCard
          title="Your recovery curve"
          caption={viewCaption}
          rightHeader={
            <ActionSegmentedControl<VagalAgeChartView>
              ariaLabel="Calm age chart view"
              value={view}
              onChange={onChangeView}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'NORMS', label: 'Age map' },
                { value: 'TREND', label: '7-day curve' },
                { value: 'LIVE', label: 'Live 60s' }
              ]}
            />
          }
          isDarkMode={isDarkMode}
        >
          <div
            className={`w-full h-[204px] rounded-xl border overflow-hidden cursor-crosshair ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
            }`}
            onPointerMove={onChartPointerMove}
            onPointerLeave={onChartPointerLeave}
          >
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={onDrawMainChart}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Calm age comparison and recovery curve"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1 min-w-0">
            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className={`text-[11px] font-medium ${s.subtleText}`}>Saved calm baseline</div>
              <div className={`mt-1 text-lg font-bold tabular-nums ${s.headingText}`}>
                {latest ? `${ageStr} yrs` : 'No reading yet'}
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {latest
                  ? `${latest.rmssd.toFixed(0)} ms recovery · ${formatAgo(latest.timestamp)}`
                  : isSimulating
                    ? 'Connect heart strap to save personal history'
                    : 'Press Start reading to record your first baseline'}
              </div>
            </div>

            <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${s.innerSurface}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-medium ${s.subtleText}`}>Live heart rhythm</span>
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
                {ghostRmssdMs && hasLiveSignal && !readiness.signalNoisy
                  ? ghostAgeStr
                    ? aboutAge(ghostAgeStr, ' yrs')
                    : `${Math.round(ghostRmssdMs)} ms`
                  : '--'}
              </div>
              <div className={`mt-0.5 text-[11px] leading-snug ${s.subtleText}`}>
                {readiness.signalNoisy
                  ? 'Paused while strap adjusts'
                  : ghostRmssdMs && hasLiveSignal
                    ? `Recovery ~${Math.round(ghostRmssdMs)} ms · ${Math.round(liveHr)} bpm`
                    : baselineMeanMs && baselineCount >= 3
                      ? `Usual calm level ~${Math.round(baselineMeanMs)} ms`
                      : 'Waiting for steady beats'}
              </div>
            </div>
          </div>
        </IntuitiveBentoCard>
      </div>

      {/* Collapsible Saved Readings Drawer */}
      <div className={`rounded-2xl border min-w-0 ${s.cardSurface}`}>
        <button
          type="button"
          onClick={() => setLogOpen(o => !o)}
          className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-left ${s.subtleText}`}
          aria-expanded={logOpen}
        >
          <span>
            Saved calm readings ({log.length})
            {baselineMeanMs && baselineCount >= 3
              ? ` · usual ~${Math.round(baselineMeanMs)} ms`
              : ''}
          </span>
          {logOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {logOpen && (
          <div className="px-3.5 pb-3 flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-[11px] ${s.subtleText}`}>
                {log.length === 0
                  ? 'Readings saved with a real strap appear here.'
                  : 'Tap X on any row to remove a reading.'}
              </span>
              {log.length > 0 && (
                <div className="flex items-center gap-1.5">
                  {confirmClear ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onClearLog();
                          setConfirmClear(false);
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                          isDarkMode
                            ? 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                            : 'border-amber-400 bg-amber-50 text-amber-800'
                        }`}
                      >
                        <Trash2 size={11} /> Yes, clear all
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] ${s.innerSurface} ${s.subtleText}`}
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] ${s.innerSurface} ${s.subtleText}`}
                    >
                      <Trash2 size={11} /> Clear all
                    </button>
                  )}
                </div>
              )}
            </div>

            {log.length > 0 && (
              <div
                className={`max-h-44 overflow-y-auto flex flex-col divide-y ${
                  isDarkMode ? 'divide-slate-800/60' : 'divide-slate-200'
                }`}
              >
                {log.map(entry => {
                  const dt = new Date(entry.timestamp);
                  const { str, color } = formatAgeForEntry(entry);
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px] tabular-nums"
                    >
                      <span className={s.subtleText}>
                        {dt.getMonth() + 1}/{dt.getDate()} {String(dt.getHours()).padStart(2, '0')}:
                        {String(dt.getMinutes()).padStart(2, '0')}
                        {entry.morning ? ' AM' : ''}
                      </span>
                      <div className="flex items-center gap-2.5 ml-auto">
                        <span className={s.headingText}>{entry.rmssd.toFixed(0)} ms</span>
                        <span className="font-semibold" style={{ color }}>
                          {aboutAge(str, ' yr')}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteLogEntry(entry.id)}
                          className={`p-1 rounded ${
                            isDarkMode ? 'text-slate-500 hover:text-amber-400' : 'text-slate-400 hover:text-amber-600'
                          }`}
                          aria-label="Delete reading"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
