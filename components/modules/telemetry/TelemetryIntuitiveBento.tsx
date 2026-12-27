import React, { useCallback, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Headphones,
  Pause,
  Play,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX
} from 'lucide-react';
import {
  TELEMETRY_CHECK_SECONDS,
  type AcquisitionProvenance,
  type HardwareCheckRecord,
  type SignalCheckResult,
  type TelemetryHistorySummary,
  type TelemetrySqiEvaluation
} from '../../../services/telemetryDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawTelemetryDialCanvas,
  type TelemetryIntuitiveSummary,
  type TelemetryLiveCoaching,
  type TelemetryStageView
} from './telemetryIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface TelemetryEventRow {
  t: number;
  kind: 'connect' | 'disconnect' | 'contact' | 'gap' | 'sqi' | 'gate';
  text: string;
}

export interface TelemetryIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  provenance: AcquisitionProvenance;
  sqiEval: TelemetrySqiEvaluation;
  historySummary: TelemetryHistorySummary;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  copyState: 'idle' | 'copied' | 'failed';
  onCopyJson: () => void;
  toneMonitorOn: boolean;
  voiceOn: boolean;
  masterMuted: boolean;
  audioNotice: string | null;
  onToggleToneMonitor: () => void;
  onToggleVoice: () => void;
  onPreviewTone: () => void;
  onSpeakCheck: () => void;
  onSilenceAllAudio: () => void;
  checkState: 'idle' | 'running' | 'done';
  checkElapsed: number;
  checkResult: SignalCheckResult | null;
  canRunCheck: boolean;
  savedHardwareCheck: HardwareCheckRecord | null;
  onStartCheck: () => void;
  onCancelCheck: () => void;
  onClearSavedCheck: () => void;
  events: TelemetryEventRow[];
  onClearEvents: () => void;
  plainEventText: (t: string) => string;
  onCanvasPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onCanvasPointerLeave: () => void;
  drawHistory: (ctx: CanvasDrawContext) => void;
  summary: TelemetryIntuitiveSummary;
  coaching: TelemetryLiveCoaching;
}

const fmtClock = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const fmtShortDateTime = (t: number) =>
  new Date(t).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

function getTierBadgeClasses(tone: TelemetryIntuitiveSummary['tierTone'], isDarkMode: boolean): string {
  if (tone === 'teal') {
    return isDarkMode
      ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
      : 'border-teal-500/45 bg-teal-50 text-teal-800';
  }
  if (tone === 'sky') {
    return isDarkMode
      ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
      : 'border-sky-500/45 bg-sky-50 text-sky-800';
  }
  if (tone === 'rose') {
    return isDarkMode
      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
      : 'border-rose-500/45 bg-rose-50 text-rose-800';
  }
  if (tone === 'amber') {
    return isDarkMode
      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
      : 'border-amber-500/45 bg-amber-50 text-amber-800';
  }
  return isDarkMode
    ? 'border-slate-700 bg-slate-800/70 text-slate-300'
    : 'border-slate-300 bg-slate-100 text-slate-700';
}

export const TelemetryIntuitiveBento: React.FC<TelemetryIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  provenance,
  sqiEval,
  historySummary,
  isFrozen,
  onToggleFreeze,
  copyState,
  onCopyJson,
  toneMonitorOn,
  voiceOn,
  masterMuted,
  audioNotice,
  onToggleToneMonitor,
  onToggleVoice,
  onPreviewTone,
  onSpeakCheck,
  onSilenceAllAudio,
  checkState,
  checkElapsed,
  checkResult,
  canRunCheck,
  savedHardwareCheck,
  onStartCheck,
  onCancelCheck,
  onClearSavedCheck,
  events,
  onClearEvents,
  plainEventText,
  onCanvasPointerMove,
  onCanvasPointerLeave,
  drawHistory,
  summary: liveSummary,
  coaching
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageView, setStageView] = useState<TelemetryStageView>('wave60s');
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const phaseRef = useRef(0);
  const { cardSurface, innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawTelemetryDialCanvas(ctx, width, height, {
      pct: cur.clarityPct,
      caption: cur.dialCaption,
      tierTone: cur.tierTone,
      active: cur.clarityPct !== null,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const activeAudioCount = (toneMonitorOn ? 1 : 0) + (voiceOn ? 1 : 0);
  const remainingSec = Math.max(0, TELEMETRY_CHECK_SECONDS - checkElapsed);
  const checkPct = Math.min(100, (checkElapsed / TELEMETRY_CHECK_SECONDS) * 100);

  const stageCaption = provenance.isRealHardware
    ? `${provenance.deviceName} · ${historySummary.dropoutSeconds}s dropouts`
    : provenance.sourceKind === 'SIMULATOR'
      ? 'Demo heart · Preview only'
      : provenance.sourceKind === 'OPTICAL_PPG'
        ? 'Camera pulse · Estimate'
        : 'Waiting for strap';

  const handlePrimaryCheck = () => {
    setStageView('check30s');
    onStartCheck();
  };

  const pillBtn = (active: boolean, accent: 'cyan' | 'emerald' | 'amber' | 'rose' = 'cyan') => {
    if (!active) {
      return isDarkMode
        ? 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-600'
        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
    }
    if (accent === 'emerald') {
      return isDarkMode
        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
        : 'border-emerald-500 bg-emerald-50 text-emerald-900';
    }
    if (accent === 'amber') {
      return isDarkMode
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
        : 'border-amber-500 bg-amber-50 text-amber-900';
    }
    if (accent === 'rose') {
      return isDarkMode
        ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
        : 'border-rose-500 bg-rose-50 text-rose-900';
    }
    return isDarkMode
      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
      : 'border-cyan-500 bg-cyan-50 text-cyan-900';
  };

  const barFill =
    summary.tierTone === 'rose'
      ? isDarkMode ? 'bg-rose-400' : 'bg-rose-600'
      : summary.tierTone === 'amber'
        ? isDarkMode ? 'bg-amber-400' : 'bg-amber-500'
        : summary.tierTone === 'sky'
          ? isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
          : isDarkMode ? 'bg-teal-400' : 'bg-teal-600';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        primary={
          <>
            {checkState === 'running' ? (
              <button
                type="button"
                onClick={onCancelCheck}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  isDarkMode
                    ? 'border-rose-500/60 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                    : 'border-rose-500 bg-rose-600 text-white hover:bg-rose-700'
                }`}
              >
                <ClipboardCheck size={13} />
                Cancel 30s Check ({remainingSec}s)
              </button>
            ) : (
              <button
                type="button"
                disabled={!canRunCheck}
                onClick={handlePrimaryCheck}
                title={
                  canRunCheck
                    ? 'Sit still for 30 seconds while we check your live chest strap signal'
                    : provenance.sourceKind === 'SIMULATOR'
                      ? 'Demo mode cannot be certified as a real strap. Connect a Polar H10 first.'
                      : sqiEval.isWarmingUp
                        ? 'Wait for the first few heartbeats to finish warming up'
                        : 'Connect a live chest strap in the top bar first'
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDarkMode
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                <ClipboardCheck size={13} />
                {checkState === 'done' ? 'Run 30s Check Again' : 'Run 30s Strap Check'}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleFreeze}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${pillBtn(isFrozen, 'amber')}`}
            >
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              {isFrozen ? 'Resume Chart' : 'Pause Chart'}
            </button>

            <div
              role="group"
              aria-label="Signal quality view switcher"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 rounded-xl border p-0.5 ${
                isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-slate-100'
              }`}
            >
              {(
                [
                  { id: 'wave60s', label: '60s Signal Wave' },
                  { id: 'check30s', label: '30s Check Card' }
                ] as Array<{ id: TelemetryStageView; label: string }>
              ).map(opt => {
                const active = stageView === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStageView(opt.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? isDarkMode
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/45'
                          : 'bg-white text-cyan-900 border border-cyan-400 shadow-xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200 border border-transparent'
                          : 'text-slate-600 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </>
        }
        utilities={
          <>
            <button
              type="button"
              aria-expanded={showAudioDrawer}
              onClick={() => setShowAudioDrawer(v => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${pillBtn(showAudioDrawer || activeAudioCount > 0, 'amber')}`}
            >
              {activeAudioCount > 0 && !masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
              Setup Sounds
            </button>
            <button
              type="button"
              onClick={onSpeakCheck}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${pillBtn(false)}`}
            >
              <Volume2 size={12} />
              Read Aloud
            </button>
            <button
              type="button"
              onClick={onCopyJson}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${pillBtn(copyState === 'copied', copyState === 'failed' ? 'rose' : 'emerald')}`}
            >
              {copyState === 'copied' ? <Check size={12} /> : <Copy size={12} />}
              {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy Failed' : 'Copy Summary'}
            </button>
          </>
        }
        coaching={{
          text: audioNotice ?? coaching.text,
          tone: audioNotice ? 'amber' : coaching.tone
        }}
      />

      {showAudioDrawer && (
        <div className={`rounded-2xl border p-3 flex flex-col gap-2.5 text-xs min-w-0 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className={`font-semibold ${headingText}`}>Optional Setup Sounds</div>
              <div className={`text-[11px] ${subtleText}`}>
                {masterMuted
                  ? 'App audio is muted. Unmute master sound in the top bar to hear setup cues.'
                  : 'Both sound options start off by default. Turn on only what helps while adjusting your strap.'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeAudioCount > 0 && (
                <button
                  type="button"
                  onClick={onSilenceAllAudio}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${pillBtn(true, 'rose')}`}
                >
                  Silence All
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAudioDrawer(false)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${pillBtn(false)}`}
              >
                Done
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className={`rounded-xl border p-2.5 flex items-start justify-between gap-2 ${innerSurface}`}>
              <label className="flex items-start gap-2 cursor-pointer min-w-0 flex-1">
                <input
                  type="checkbox"
                  checked={toneMonitorOn}
                  disabled={masterMuted}
                  onChange={onToggleToneMonitor}
                  className="mt-0.5 accent-teal-500 shrink-0"
                />
                <span className="flex flex-col min-w-0">
                  <span className={`font-semibold ${headingText}`}>Quality & Contact Tones</span>
                  <span className={`text-[11px] ${subtleText}`}>
                    Gentle chime when signal settles cleanly or strap contact slips.
                  </span>
                </span>
              </label>
              <button
                type="button"
                disabled={masterMuted}
                onClick={onPreviewTone}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium shrink-0 disabled:opacity-45 ${pillBtn(false)}`}
              >
                <Headphones size={11} />
                Hear
              </button>
            </div>

            <div className={`rounded-xl border p-2.5 flex items-start justify-between gap-2 ${innerSurface}`}>
              <label className="flex items-start gap-2 cursor-pointer min-w-0 flex-1">
                <input
                  type="checkbox"
                  checked={voiceOn}
                  disabled={masterMuted}
                  onChange={onToggleVoice}
                  className="mt-0.5 accent-teal-500 shrink-0"
                />
                <span className="flex flex-col min-w-0">
                  <span className={`font-semibold ${headingText}`}>Spoken Check Summary</span>
                  <span className={`text-[11px] ${subtleText}`}>
                    Reads out your 30-second check result so you can adjust eyes-closed.
                  </span>
                </span>
              </label>
              <button
                type="button"
                disabled={masterMuted}
                onClick={onSpeakCheck}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium shrink-0 disabled:opacity-45 ${pillBtn(false)}`}
              >
                <Volume2 size={11} />
                Read Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2-Column Responsive Bento Grid (breaks at md: 768px per LM-006) */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,330px)_minmax(0,1fr)] gap-3.5 items-stretch min-w-0">
        <IntuitiveBentoCard
          title="Strap Signal Clarity"
          caption="Combines clean beat timing, firm skin contact, and steady wireless flow."
          isDarkMode={isDarkMode}
          rightHeader={
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${getTierBadgeClasses(summary.tierTone, isDarkMode)}`}
            >
              {summary.tierLabel}
            </span>
          }
        >
          <div className="relative w-full h-[184px] sm:h-[200px]">
            <CanvasStage
              onDraw={drawDial}
              mode="continuous"
              maxFps={30}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={`Strap signal clarity dial: ${summary.clarityPct !== null ? `${summary.clarityPct}%` : 'waiting'} ${summary.dialCaption}`}
            />
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Clean Beats (No Glitches)</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.cleanBeatsPct}%</span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${barFill}`}
                  style={{ width: `${summary.cleanBeatsPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Last-Minute Stability</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.stabilityPct}%</span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${barFill}`}
                  style={{ width: `${summary.stabilityPct}%` }}
                />
              </div>
            </div>

            <SegmentedReserveBar
              pct={summary.clarityPct}
              isDarkMode={isDarkMode}
              ariaLabel="Signal clarity segments"
            />
          </div>
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          {stageView === 'wave60s' ? (
            <IntuitiveBentoCard
              title="Last 60 Seconds of Signal"
              caption="Smooth green line above the dashed 80% good line means trustworthy heartbeats."
              isDarkMode={isDarkMode}
              className="flex-1"
              rightHeader={
                <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                  {stageCaption}
                </span>
              }
            >
              <div
                className={`relative w-full h-[212px] sm:h-[232px] rounded-xl border overflow-hidden cursor-crosshair select-none ${innerSurface}`}
                onPointerMove={onCanvasPointerMove}
                onPointerLeave={onCanvasPointerLeave}
              >
                <CanvasStage
                  onDraw={drawHistory}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Last 60 seconds of strap signal clarity"
                />
              </div>
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums pt-0.5 ${subtleText}`}>
                <span>
                  60s avg:{' '}
                  <strong className={headingText}>
                    {historySummary.meanSqi !== null ? `${Math.round(historySummary.meanSqi)}%` : '--'}
                  </strong>
                </span>
                <span>
                  Clean time:{' '}
                  <strong className={headingText}>
                    {historySummary.goodSharePct !== null ? `${Math.round(historySummary.goodSharePct)}%` : '--'}
                  </strong>
                </span>
                <span>
                  {provenance.isRealHardware
                    ? `Avg flow: ${historySummary.meanPps !== null ? `${historySummary.meanPps.toFixed(1)} updates/s` : '--'}`
                    : provenance.sourceKind === 'SIMULATOR'
                      ? 'Demo stream (no wireless packets)'
                      : provenance.sourceKind === 'OPTICAL_PPG'
                        ? 'Camera pulse stream'
                        : 'Awaiting live strap'}
                </span>
              </div>
            </IntuitiveBentoCard>
          ) : (
            <IntuitiveBentoCard
              title="30-Second Live Strap Check"
              caption="Verifies clean heartbeats, minimal glitches, and firm contact from a real chest strap."
              isDarkMode={isDarkMode}
              className="flex-1"
              rightHeader={
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    savedHardwareCheck
                      ? isDarkMode
                        ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
                        : 'border-teal-500 bg-teal-50 text-teal-800'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                        : 'border-slate-300 bg-slate-100 text-slate-700'
                  }`}
                >
                  {savedHardwareCheck ? 'Verified Pass Saved' : 'Live Strap Only'}
                </span>
              }
            >
              <div className={`rounded-xl border p-4 min-h-[212px] sm:min-h-[232px] flex flex-col justify-between gap-3 ${innerSurface}`}>
                {checkState === 'running' ? (
                  <div className="flex flex-col gap-2.5 my-auto">
                    <div className="flex items-center justify-between text-xs">
                      <span className={`font-semibold ${headingText}`}>Sampling your live strap...</span>
                      <span className={`font-mono tabular-nums ${subtleText}`}>
                        {checkElapsed} / {TELEMETRY_CHECK_SECONDS}s
                      </span>
                    </div>
                    <div className={`h-2.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className={`h-full transition-[width] duration-500 ${isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600'}`}
                        style={{ width: `${Math.max(4, checkPct)}%` }}
                      />
                    </div>
                    <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                      Sit still and breathe comfortably. We are checking clarity, glitches, dropouts, and skin contact.
                    </p>
                  </div>
                ) : checkState === 'done' && checkResult ? (
                  <div className="flex flex-col gap-2 my-auto">
                    <div className={`flex items-center gap-2 text-sm font-bold ${
                      checkResult.pass
                        ? isDarkMode ? 'text-teal-300' : 'text-teal-700'
                        : isDarkMode ? 'text-amber-300' : 'text-amber-700'
                    }`}>
                      <ShieldCheck size={16} />
                      {checkResult.pass
                        ? 'Pass: your strap signal is clear and ready.'
                        : 'Needs a quick tweak before starting.'}
                    </div>
                    <div className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                      Avg clarity {Math.round(checkResult.meanSqi)}% · Peak glitches {checkResult.maxArtifact.toFixed(1)}% · Missed beats {checkResult.gaps} · Loose strap {Math.round(checkResult.contactPoorPct)}%
                    </div>
                    {!checkResult.pass && checkResult.reasons.length > 0 && (
                      <ul className={`text-[11px] list-disc pl-4 space-y-0.5 ${isDarkMode ? 'text-amber-200/90' : 'text-amber-800'}`}>
                        {checkResult.reasons.map(r => (
                          <li key={r}>{plainEventText(r)}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 my-auto">
                    <div className={`text-xs font-semibold ${headingText}`}>
                      {provenance.isRealHardware
                        ? 'Ready to verify your live chest strap.'
                        : provenance.sourceKind === 'SIMULATOR'
                          ? 'Demo mode cannot save a strap check.'
                          : 'Connect a live chest strap to run this 30-second check.'}
                    </div>
                    <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                      Tap Run 30s Strap Check in the top bar while sitting comfortably. Passing saves your latest verified strap score on this device.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    '80%+ Clarity',
                    'Under 5% Glitches',
                    'Zero 2s Dropouts',
                    'Firm Skin Contact'
                  ].map(item => (
                    <div
                      key={item}
                      className={`rounded-lg border px-2 py-1.5 text-[10px] font-medium text-center ${
                        isDarkMode
                          ? 'border-slate-800 bg-slate-900/70 text-slate-300'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {item}
                    </div>
                  ))}
                </div>

                {savedHardwareCheck && (
                  <div className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px] ${
                    isDarkMode ? 'border-slate-800/80 text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}>
                    <span className="font-mono tabular-nums">
                      Last Verified Strap Pass: <strong>{savedHardwareCheck.meanSqi}%</strong> · {savedHardwareCheck.deviceName} · {fmtShortDateTime(savedHardwareCheck.timestamp)}
                    </span>
                    <button
                      type="button"
                      onClick={onClearSavedCheck}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-medium ${pillBtn(false)}`}
                    >
                      <Trash2 size={10} />
                      Clear
                    </button>
                  </div>
                )}
              </div>
            </IntuitiveBentoCard>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <IntuitiveBentoCard title="Strap & Skin Contact" isDarkMode={isDarkMode}>
              <div className={`text-xl font-bold leading-tight ${headingText}`}>
                {summary.contactDisplay}
              </div>
              <div className={`text-[11px] leading-snug ${subtleText}`}>
                {summary.contactSub}
              </div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="Heart & Motion Flow" isDarkMode={isDarkMode}>
              <div className={`text-xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.flowDisplay}
              </div>
              <div className={`text-[11px] leading-snug ${subtleText}`}>
                {summary.flowSub}
              </div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Recent Connection Notes */}
      <div className={`rounded-2xl border min-w-0 ${cardSurface}`}>
        <button
          type="button"
          aria-expanded={notesOpen}
          onClick={() => setNotesOpen(v => !v)}
          className={`w-full flex items-center justify-between gap-2 px-4 py-3 text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}
        >
          <span>Recent Connection Notes ({events.length})</span>
          {notesOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {notesOpen && (
          <div className={`px-4 pb-3.5 pt-2 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] ${subtleText}`}>
                Session connection, contact, and pause notes.
              </span>
              {events.length > 0 && (
                <button
                  type="button"
                  onClick={onClearEvents}
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium ${pillBtn(false)}`}
                >
                  Clear Notes
                </button>
              )}
            </div>

            {events.length === 0 ? (
              <div className={`text-[11px] ${subtleText}`}>
                No dropouts or connection hiccups logged during this session.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {events.map((e, idx) => (
                  <div
                    key={`${e.t}-${e.kind}-${idx}`}
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums"
                  >
                    <span className={subtleText}>{fmtClock(e.t)}</span>
                    <span className={`leading-snug break-words min-w-0 flex-1 ${headingText}`}>
                      {plainEventText(e.text)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
