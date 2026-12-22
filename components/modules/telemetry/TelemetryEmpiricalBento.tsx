import React from 'react';
import {
  Activity,
  AlertTriangle,
  Battery,
  Camera,
  Check,
  ClipboardCheck,
  Clock,
  Copy,
  Cpu,
  Hand,
  Headphones,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX
} from 'lucide-react';
import type { SanitizerReport } from '../../../types';
import type { ContactStatus, TelemetryHealthSnapshot } from '../../../services/telemetryHealth';
import {
  TELEMETRY_CHECK_SECONDS,
  type AcquisitionProvenance,
  type ClockLinkHealth,
  type HardwareCheckRecord,
  type SignalCheckResult,
  type TelemetryHistorySummary,
  type TelemetrySqiEvaluation
} from '../../../services/telemetryDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout, type MetricProvenance } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import type { TelemetryEventRow } from './TelemetryIntuitiveBento';

export type TelemetryViewMode = 'FOCUS' | 'LAB';

export interface TelemetryEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isIntuitive: boolean;
  isConnected: boolean;
  isSimulating: boolean;
  isOpticalGateActive: boolean;
  copy: {
    focusLabel: string;
    labLabel: string;
    pipelineLabel: string;
    stripTitle: string;
    sqiLabel: string;
    batteryLabel: string;
    ecgLabel: string;
    accLabel: string;
    throughputLabel: string;
    beatsLabel: string;
    checkTitle: string;
    sanitizerTitle: string;
    clockTitle: string;
  };
  viewMode: TelemetryViewMode;
  setViewMode: (v: TelemetryViewMode) => void;
  provenance: AcquisitionProvenance;
  sqiEval: TelemetrySqiEvaluation;
  clockHealth: ClockLinkHealth;
  health: TelemetryHealthSnapshot;
  sanitizerReport?: SanitizerReport;
  historySummary: TelemetryHistorySummary;
  contact: ContactStatus;
  contactLabel: string;
  contactHex: string;
  hasWebBluetooth: boolean;
  sourceLabel: string;
  sourceBadge: { label: string; cls: string };
  batteryVal: string;
  batteryUnit?: string;
  batteryProv?: MetricProvenance;
  ecgVal: string;
  ecgUnit?: string;
  ecgProv?: MetricProvenance;
  ecgSub: string;
  accVal: string;
  accUnit?: string;
  accProv?: MetricProvenance;
  accSub: string;
  sqiDisplayVal: string;
  sqiDisplayUnit?: string;
  sqiProv?: MetricProvenance;
  sqiSub: string;
  transportPps: number | null;
  transportProv?: MetricProvenance;
  beatCount: number;
  beatProv?: MetricProvenance;
  beatSub: string;
  showAudioDrawer: boolean;
  setShowAudioDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  activeAudioCount: number;
  audioBtnLabel: string;
  audioNotice: string | null;
  setAudioNotice: (v: string | null) => void;
  masterMuted: boolean;
  toneMonitorOn: boolean;
  voiceOn: boolean;
  toggleToneMonitor: () => void;
  toggleVoice: () => void;
  silenceAllAudio: () => void;
  onPreviewTone: () => void;
  handleSpeakCheck: () => void;
  isFrozen: boolean;
  handleToggleFreeze: () => void;
  copyState: 'idle' | 'copied' | 'failed';
  handleCopyJson: () => void;
  handleCanvasPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleCanvasPointerLeave: () => void;
  drawHistory: (ctx: CanvasDrawContext) => void;
  checkState: 'idle' | 'running' | 'done';
  checkElapsed: number;
  checkPct: number;
  checkResult: SignalCheckResult | null;
  canRunCheck: boolean;
  canPersistHardware: boolean;
  savedHardwareCheck: HardwareCheckRecord | null;
  startCheck: () => void;
  cancelCheck: () => void;
  handleClearSavedCheck: () => void;
  events: TelemetryEventRow[];
  setEvents: React.Dispatch<React.SetStateAction<TelemetryEventRow[]>>;
  plainText: (t: string) => string;
  surfaceClass: string;
  subPanelClass: string;
  mutedText: string;
  strongText: string;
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

export const TelemetryEmpiricalBento: React.FC<TelemetryEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isIntuitive,
  isConnected,
  isSimulating,
  isOpticalGateActive,
  copy,
  viewMode,
  setViewMode,
  provenance,
  sqiEval,
  clockHealth,
  sanitizerReport,
  historySummary,
  contactLabel,
  contactHex,
  hasWebBluetooth,
  sourceLabel,
  sourceBadge,
  batteryVal,
  batteryUnit,
  batteryProv,
  ecgVal,
  ecgUnit,
  ecgProv,
  ecgSub,
  accVal,
  accUnit,
  accProv,
  accSub,
  sqiDisplayVal,
  sqiDisplayUnit,
  sqiProv,
  sqiSub,
  transportPps,
  transportProv,
  beatCount,
  beatProv,
  beatSub,
  showAudioDrawer,
  setShowAudioDrawer,
  activeAudioCount,
  audioBtnLabel,
  audioNotice,
  setAudioNotice,
  masterMuted,
  toneMonitorOn,
  voiceOn,
  toggleToneMonitor,
  toggleVoice,
  silenceAllAudio,
  onPreviewTone,
  handleSpeakCheck,
  isFrozen,
  handleToggleFreeze,
  copyState,
  handleCopyJson,
  handleCanvasPointerMove,
  handleCanvasPointerLeave,
  drawHistory,
  checkState,
  checkElapsed,
  checkPct,
  checkResult,
  canRunCheck,
  canPersistHardware,
  savedHardwareCheck,
  startCheck,
  cancelCheck,
  handleClearSavedCheck,
  events,
  setEvents,
  plainText,
  surfaceClass,
  subPanelClass,
  mutedText,
  strongText
}) => {
  return (
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Protection Gate Banner (Pillar 3 — connected hardware strap only) */}
        {sqiEval.signalGated && isConnected && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              sqiEval.contactPoor
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-950/35 text-rose-200'
                  : 'border-rose-400 bg-rose-50 text-rose-900'
                : isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="font-medium leading-snug break-words">
                {sqiEval.contactPoor
                  ? isIntuitive
                    ? 'Chest strap lost skin contact -- wet the pads and adjust fit. Saved checks are paused.'
                    : 'Poor electrode skin contact (0x2A37) -- hardware certification and clean streak recording paused.'
                  : isIntuitive
                  ? 'High signal noise detected -- stay still briefly and check strap fit. Saved checks are paused until beats clear.'
                  : 'SQI protection gate active (>20% artifacts or 5m epoch rejected) -- hardware check persistence paused until clean NN intervals resume.'}
              </span>
            </div>
            <span className="font-mono text-[10px] tabular-nums shrink-0">
              {sqiEval.epochRejected
                ? `Epoch rejected · ${sqiEval.effectiveArtifactPct.toFixed(1)}% art`
                : `${sqiEval.effectiveArtifactPct.toFixed(1)}% artifacts`}
            </span>
          </div>
        )}

        {/* Audio mute / status notice (zero UI desync) */}
        {audioNotice && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Action Bar: Focus/Lab View Switch, Opt-In Audio Drawer, Freeze, Copy JSON */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Telemetry view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'FOCUS', label: copy.focusLabel },
                { value: 'LAB', label: copy.labLabel }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <ActionToggleButton
                active={showAudioDrawer || activeAudioCount > 0}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={activeAudioCount > 0 && !masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={audioBtnLabel}
                accent="amber"
                isDarkMode={isDarkMode}
                title="Opt-in telemetry audio cues (strictly silent by default on mount)"
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={
                  isFrozen
                    ? 'Resume live 60 s telemetry strip'
                    : 'Freeze the 60 s strip to inspect dropouts or spikes'
                }
              />
              <ActionToggleButton
                active={copyState === 'copied'}
                onClick={handleCopyJson}
                icon={
                  copyState === 'copied' ? (
                    <Check size={12} />
                  ) : copyState === 'failed' ? (
                    <AlertTriangle size={12} />
                  ) : (
                    <Copy size={12} />
                  )
                }
                label={
                  copyState === 'copied'
                    ? isIntuitive
                      ? 'Copied'
                      : 'Copied JSON'
                    : copyState === 'failed'
                    ? isIntuitive
                      ? 'Copy failed'
                      : 'Copy Failed'
                    : isIntuitive
                    ? 'Copy report'
                    : 'Copy JSON'
                }
                accent={copyState === 'failed' ? 'rose' : 'emerald'}
                isDarkMode={isDarkMode}
                title="Copy structured telemetry snapshot with explicit real-vs-simulated provenance"
              />
            </div>
          }
        />

        {/* Opt-In Audio Drawer (Pillar 6: Everything strictly OFF by default on mount) */}
        {showAudioDrawer && (
          <div className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] min-w-0 ${subPanelClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold ${strongText}`}>
                  {isIntuitive ? 'Optional Setup Sounds' : 'Opt-In Telemetry Audio Cues'}
                </span>
                <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
                  {masterMuted
                    ? 'Global app audio is currently muted. Unmute master audio in the top bar to enable cues.'
                    : 'All audio layers start off on mount. Enable only what helps for eyes-closed strap setup.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeAudioCount > 0 && (
                  <ActionToggleButton
                    onClick={silenceAllAudio}
                    icon={<VolumeX size={11} />}
                    label="Silence All"
                    accent="rose"
                    isDarkMode={isDarkMode}
                  />
                )}
                <ActionToggleButton
                  onClick={() => setShowAudioDrawer(false)}
                  label="Done"
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div
                className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                  toneMonitorOn
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/20'
                      : 'border-amber-500/40 bg-amber-50/50'
                    : surfaceClass
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-[min(190px,100%)] flex-1">
                  <input
                    type="checkbox"
                    checked={toneMonitorOn}
                    disabled={masterMuted}
                    onChange={toggleToneMonitor}
                    className="mt-0.5 accent-amber-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug break-words ${strongText}`}>
                      {isIntuitive ? 'Quality & Contact Tones' : 'Integrity Transition Tones'}
                    </span>
                    <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
                      {isIntuitive
                        ? 'Soft chime when signal settles cleanly or strap contact drops.'
                        : 'Low-pass harmonic cues on SQI drops (<50%), contact loss, R-R gaps, and check completion.'}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  disabled={masterMuted}
                  onClick={onPreviewTone}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 disabled:opacity-45 ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <Headphones size={10} /> Hear
                </button>
              </div>

              <div
                className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                  voiceOn
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/20'
                      : 'border-amber-500/40 bg-amber-50/50'
                    : surfaceClass
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-[min(190px,100%)] flex-1">
                  <input
                    type="checkbox"
                    checked={voiceOn}
                    disabled={masterMuted}
                    onChange={toggleVoice}
                    className="mt-0.5 accent-amber-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug break-words ${strongText}`}>
                      {isIntuitive ? 'Spoken Check Summary' : 'Voice Setup Readouts'}
                    </span>
                    <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
                      {isIntuitive
                        ? 'Reads out your 30-second check result so you can adjust eyes-closed.'
                        : 'Speaks 30 s Signal Check outcomes and enables on-demand SQI voice readout.'}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  disabled={masterMuted}
                  onClick={handleSpeakCheck}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 disabled:opacity-45 ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <Volume2 size={10} /> {isIntuitive ? 'Read now' : 'Speak'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Acquisition Provenance & Live Status Banner (Real Hardware vs Simulated Model unmistakably separated) */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start sm:justify-between gap-2 min-w-0">
            <div className="flex items-start gap-2.5 min-w-[min(210px,100%)] flex-1">
              <Cpu
                size={15}
                className={`shrink-0 mt-0.5 ${
                  provenance.isRealHardware
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : provenance.sourceKind === 'SIMULATOR'
                    ? isDarkMode
                      ? 'text-violet-400'
                      : 'text-violet-700'
                    : provenance.sourceKind === 'OPTICAL_PPG'
                    ? isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                    : isDarkMode
                    ? 'text-slate-500'
                    : 'text-slate-400'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${mutedText}`}>
                    {copy.pipelineLabel}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9px] font-mono font-semibold tracking-wider ${sourceBadge.cls}`}
                  >
                    {sourceBadge.label}
                  </span>
                </div>
                <div className={`mt-0.5 text-xs font-bold leading-snug break-words ${strongText}`}>
                  {sourceLabel}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums min-w-0">
              <span
                className="flex items-center gap-1"
                title={
                  isIntuitive
                    ? 'Whether the strap reports firm skin contact'
                    : 'Skin-contact status from BLE Heart Rate Measurement (0x2A37)'
                }
              >
                <Hand size={12} style={{ color: contactHex }} className="shrink-0" />
                <span className={mutedText}>{isIntuitive ? 'Skin contact:' : 'Contact:'}</span>
                <strong style={{ color: contactHex }}>{contactLabel}</strong>
              </span>

              {provenance.isPmdActive && (
                <span className="flex items-center gap-1">
                  <Clock
                    size={12}
                    className={`shrink-0 ${
                      clockHealth.hwClockLocked
                        ? isDarkMode
                          ? 'text-cyan-400'
                          : 'text-cyan-700'
                        : isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                    }`}
                  />
                  <span className={mutedText}>{isIntuitive ? 'Clock:' : 'XTAL:'}</span>
                  <strong
                    className={
                      clockHealth.hwClockLocked
                        ? isDarkMode
                          ? 'text-cyan-300'
                          : 'text-cyan-800'
                        : isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-800'
                    }
                  >
                    {clockHealth.hwClockLocked ? 'LOCKED' : 'SYNCING'}
                  </strong>
                </span>
              )}

              <span className={mutedText}>
                {isIntuitive ? 'Browser Bluetooth:' : 'WebBLE:'}{' '}
                <strong
                  className={
                    hasWebBluetooth
                      ? isDarkMode
                        ? 'text-emerald-400'
                        : 'text-emerald-700'
                      : isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                  }
                >
                  {hasWebBluetooth ? (isIntuitive ? 'ready' : 'READY') : isIntuitive ? 'no' : 'UNAVAILABLE'}
                </strong>
              </span>

              {isOpticalGateActive && (
                <span className={`flex items-center gap-1 ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  <Camera size={12} className="shrink-0" /> {isIntuitive ? 'Camera on' : 'PPG ON'}
                </span>
              )}
            </div>
          </div>

          {/* Explicit Warmup Progress Bar (never shows misleading 0% or 100% before initial beats) */}
          {sqiEval.isWarmingUp && (
            <div className="flex flex-col gap-1 pt-1">
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${mutedText}`}>
                <span>
                  {isIntuitive
                    ? 'Warming up sensor readout -- waiting for first steady heartbeats'
                    : 'Warming up beat buffer before unlocking SQI & artifact gating'}
                </span>
                <span className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                  {sqiEval.warmupBeats} / {sqiEval.warmupTargetBeats} beats
                </span>
              </div>
              <div className={`w-full h-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full transition-[width] duration-300 ${isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600'}`}
                  style={{ width: `${Math.max(8, sqiEval.warmupPct)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Fluid 60 fps Stream Health Monitor Canvas (Single unified chart, zero duplication) */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
          <div className="flex flex-wrap items-center justify-between text-[11px] gap-2 min-w-0">
            <span className={`flex items-center gap-1.5 font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              <ShieldCheck size={13} className={isDarkMode ? 'text-emerald-400' : 'text-emerald-600'} />
              <span>{copy.stripTitle}</span>
            </span>
            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] ${mutedText}`}>
              <span className="flex items-center gap-1">
                <span
                  className="inline-block w-3 h-0.5 rounded"
                  style={{ background: isDarkMode ? '#34d399' : '#059669' }}
                />
                {isIntuitive ? 'Quality' : 'SQI %'}
              </span>
              {provenance.isRealHardware && (
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 h-0.5 rounded"
                    style={{ background: isDarkMode ? '#a78bfa' : '#6d28d9' }}
                  />
                  {isIntuitive ? 'data rate' : 'pkt/s'}
                </span>
              )}
              <span className="flex items-center gap-1">
                <span
                  className="inline-block w-3 border-t border-dashed"
                  style={{ borderColor: isDarkMode ? '#34d399' : '#059669' }}
                />
                {isIntuitive ? 'good line (80%)' : '80% HRV floor'}
              </span>
            </div>
          </div>

          <div
            className={`w-full ${viewMode === 'LAB' ? 'h-32' : 'h-28'} cursor-crosshair select-none`}
            onPointerMove={handleCanvasPointerMove}
            onPointerLeave={handleCanvasPointerLeave}
          >
            <CanvasStage
              onDraw={drawHistory}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Signal quality over the last minute'
                  : '60 second live signal quality and BLE packet throughput monitor'
              }
            />
          </div>

          {/* Cached 60 s Aggregate Strip (computed outside 60 fps canvas loop) */}
          <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1 border-t text-[10px] font-mono tabular-nums ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200/90'} ${mutedText}`}>
            <span>
              {isIntuitive ? '60s avg:' : 'Mean SQI:'}{' '}
              <strong className={strongText}>
                {historySummary.meanSqi !== null ? `${Math.round(historySummary.meanSqi)}%` : '--'}
              </strong>
              {historySummary.minSqi !== null && (
                <span> (min {Math.round(historySummary.minSqi)}%)</span>
              )}
            </span>
            <span>
              {isIntuitive ? 'Clean time:' : '>=80% share:'}{' '}
              <strong className={strongText}>
                {historySummary.goodSharePct !== null ? `${Math.round(historySummary.goodSharePct)}%` : '--'}
              </strong>
            </span>
            {provenance.isRealHardware ? (
              <span>
                {isIntuitive ? 'Avg packets:' : 'Mean link:'}{' '}
                <strong className={strongText}>
                  {historySummary.meanPps !== null ? `${historySummary.meanPps.toFixed(1)} pkt/s` : '--'}
                </strong>
                {historySummary.dropoutSeconds > 0 && (
                  <span className={isDarkMode ? 'text-rose-400' : 'text-rose-700'}>
                    {' '}· {historySummary.dropoutSeconds}s drop
                  </span>
                )}
              </span>
            ) : (
              <span>
                {provenance.sourceKind === 'SIMULATOR'
                  ? isIntuitive
                    ? 'Demo stream (no Bluetooth packets)'
                    : 'Synthetic model (no BLE transport)'
                  : provenance.sourceKind === 'OPTICAL_PPG'
                  ? 'Optical camera stream'
                  : 'Awaiting live stream'}
              </span>
            )}
          </div>
        </div>

        {/* Metric Readouts: Focus (4 core KPIs) vs Lab Inspector (Full 6-KPI Telemetry Matrix) */}
        <div
          className={
            viewMode === 'FOCUS'
              ? 'grid grid-cols-2 sm:grid-cols-4 gap-2.5'
              : 'grid grid-cols-2 sm:grid-cols-3 gap-2.5'
          }
        >
          <MetricReadout
            label={copy.sqiLabel}
            value={sqiDisplayVal}
            unit={sqiDisplayUnit}
            sublabel={sqiSub}
            provenance={sqiProv}
            accentColor={
              sqiEval.grade === 'CRITICAL'
                ? isDarkMode
                  ? '#fb7185'
                  : '#e11d48'
                : sqiEval.grade === 'CAUTION' || sqiEval.grade === 'STALE'
                ? isDarkMode
                  ? '#fbbf24'
                  : '#d97706'
                : sqiEval.grade === 'WARMING_UP'
                ? isDarkMode
                  ? '#38bdf8'
                  : '#0284c7'
                : sqiEval.grade === 'STANDBY'
                ? isDarkMode
                  ? '#94a3b8'
                  : '#64748b'
                : isDarkMode
                ? '#34d399'
                : '#059669'
            }
            isDarkMode={isDarkMode}
            tooltip={
              isIntuitive
                ? 'How clean and glitch-free your heartbeat signal is right now (80% or higher is best).'
                : 'Live Signal Quality Index reconciled against Kamath beat artifacts and epoch validity.'
            }
          />
          <MetricReadout
            label={copy.batteryLabel}
            value={batteryVal}
            unit={batteryUnit}
            sublabel={
              provenance.batteryPctMeasured !== null
                ? isIntuitive
                  ? 'Live from strap'
                  : 'GATT Battery (0x180F)'
                : provenance.sourceKind === 'SIMULATOR'
                ? isIntuitive
                  ? 'Demo mode (no strap)'
                  : 'Synthetic ODE stream'
                : isIntuitive
                ? 'Waiting for strap'
                : 'Not reported'
            }
            provenance={batteryProv}
            accentColor={
              provenance.batteryPctMeasured !== null && provenance.batteryPctMeasured <= 20
                ? isDarkMode
                  ? '#fb7185'
                  : '#e11d48'
                : isDarkMode
                ? '#34d399'
                : '#059669'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.ecgLabel}
            value={ecgVal}
            unit={ecgUnit}
            sublabel={ecgSub}
            provenance={ecgProv}
            tooltip={
              isIntuitive
                ? 'How many raw heart-signal samples arrive each second.'
                : 'Raw ECG sample rate. Measured means counted from live PMD frames; Model indicates synthetic simulator rate.'
            }
            accentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.accLabel}
            value={accVal}
            unit={accUnit}
            sublabel={accSub}
            provenance={accProv}
            accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
            isDarkMode={isDarkMode}
          />

          {viewMode === 'LAB' && (
            <>
              <MetricReadout
                label={copy.throughputLabel}
                value={transportPps !== null ? `${transportPps}` : '--'}
                unit={transportPps !== null ? (isIntuitive ? 'per sec' : 'pkt/s') : undefined}
                sublabel={
                  transportPps !== null
                    ? isIntuitive
                      ? 'Live BLE bundles from strap'
                      : 'PMD + HRM notifications'
                    : provenance.sourceKind === 'SIMULATOR'
                    ? isIntuitive
                      ? 'No Bluetooth in demo'
                      : 'Simulated (no BLE link)'
                    : 'No BLE transport'
                }
                provenance={transportProv}
                accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.beatsLabel}
                value={provenance.hasStream ? `${beatCount}` : '--'}
                sublabel={beatSub}
                provenance={beatProv}
                accentColor={isDarkMode ? '#fb7185' : '#e11d48'}
                isDarkMode={isDarkMode}
              />
            </>
          )}
        </div>

        {/* LAB INSPECTOR ONLY: PMD Hardware Crystal Clock & BLE Transport Diagnostics */}
        {viewMode === 'LAB' && (
          <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${strongText}`}>
                <Radio size={13} className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'} />
                <span>{copy.clockTitle}</span>
              </span>
              <span
                className={`text-[10px] font-mono uppercase tracking-wider ${
                  clockHealth.grade === 'LOCKED_LOW_JITTER'
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : clockHealth.grade === 'CLIPPING_WARNING' || clockHealth.grade === 'ELEVATED_JITTER'
                    ? isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                    : mutedText
                }`}
              >
                {provenance.isRealHardware
                  ? clockHealth.grade.replace(/_/g, ' ')
                  : provenance.sourceKind === 'SIMULATOR'
                  ? 'HARDWARE PMD ONLY (DEMO)'
                  : 'STANDBY'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div className={`min-w-0 break-words ${mutedText}`}>
                Crystal Lock:{' '}
                <strong className={strongText}>
                  {provenance.isPmdActive ? (clockHealth.hwClockLocked ? 'LOCKED' : 'ACQUIRING') : '--'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                BLE Latency:{' '}
                <strong className={strongText}>
                  {clockHealth.bleLatencyMs !== null ? `${clockHealth.bleLatencyMs.toFixed(1)} ms` : '--'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                BLE Jitter:{' '}
                <strong
                  className={
                    (clockHealth.bleJitterMs ?? 0) > 25
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : strongText
                  }
                >
                  {clockHealth.bleJitterMs !== null ? `${clockHealth.bleJitterMs.toFixed(1)} ms` : '--'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                ACC Range:{' '}
                <strong
                  className={
                    clockHealth.accClippedSamples > 0
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : strongText
                  }
                >
                  {clockHealth.accRangeG !== null ? `±${clockHealth.accRangeG}G` : '--'}
                </strong>
                {clockHealth.accClippedSamples > 0 && (
                  <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                    {' '}({clockHealth.accClippedSamples} clip)
                  </span>
                )}
              </div>
            </div>

            {(clockHealth.firmware || clockHealth.pmdMessage) && (
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono pt-1 border-t ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'} ${mutedText}`}>
                {clockHealth.firmware && <span>Firmware: {clockHealth.firmware}</span>}
                {clockHealth.pmdMessage && <span className="break-words">{clockHealth.pmdMessage}</span>}
              </div>
            )}
          </div>
        )}

        {/* LAB INSPECTOR ONLY: Kamath Beat Sanitization, Pagani Fit & PVC Turbulence */}
        {viewMode === 'LAB' && sanitizerReport && (
          <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold leading-snug break-words ${strongText}`}>
                {copy.sanitizerTitle}
              </span>
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  sanitizerReport.epochRejected
                    ? isDarkMode
                      ? 'text-rose-400'
                      : 'text-rose-700'
                    : isDarkMode
                    ? 'text-emerald-400'
                    : 'text-emerald-700'
                }`}
              >
                {sanitizerReport.epochRejected
                  ? `5m Epoch Rejected (${sanitizerReport.validEpochPct.toFixed(1)}% < 80%)`
                  : `5m Epoch Valid (${sanitizerReport.validEpochPct.toFixed(1)}%)`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div className={`min-w-0 break-words ${mutedText}`}>
                Type A/B:{' '}
                <strong className={strongText}>
                  {sanitizerReport.typeACount}A / {sanitizerReport.typeBCount}B
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                Spline &lt;=4:{' '}
                <strong className={strongText}>{sanitizerReport.splineRepairedCount}</strong>
                {sanitizerReport.maxConsecutiveEctopic > 4 && (
                  <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                    {' '}(run {sanitizerReport.maxConsecutiveEctopic})
                  </span>
                )}
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                Pagani Fit:{' '}
                <strong
                  className={
                    sanitizerReport.parabolicFitActive
                      ? isDarkMode
                        ? 'text-cyan-400'
                        : 'text-cyan-700'
                      : strongText
                  }
                >
                  {sanitizerReport.parabolicFitActive ? 'SUB-MS ON' : 'NATIVE'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                PVC Tap:{' '}
                <strong
                  className={
                    sanitizerReport.pvcCount > 0
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : strongText
                  }
                >
                  {sanitizerReport.pvcCount}
                </strong>
                {sanitizerReport.pvcCount > 0 && (
                  <span>
                    {' '}· TO {sanitizerReport.turbulenceOnset.toFixed(1)}% · TS{' '}
                    {sanitizerReport.turbulenceSlope.toFixed(1)}
                  </span>
                )}
              </div>
            </div>

            {sanitizerReport.prvDivergenceFlag && (
              <div
                className={`text-[10px] font-mono rounded-lg border px-2 py-1 break-words ${
                  isDarkMode
                    ? 'border-amber-500/35 bg-amber-950/25 text-amber-200'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                Optical PRV divergence guardrail triggered (ratio {sanitizerReport.prvDivergenceRatio.toFixed(2)}x) -- ECG R-R remains gold standard under load.
              </div>
            )}
          </div>
        )}

        {/* 30 s HRV-Grade Hardware Signal Check (Available in both Focus & Lab; strictly hardware-only) */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${strongText}`}>
                <ClipboardCheck size={13} className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'} />
                <span>{copy.checkTitle}</span>
              </span>
              {savedHardwareCheck && (
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded border ${
                    isDarkMode
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                  }`}
                  title={`Last real-hardware verified pass on ${savedHardwareCheck.deviceName}`}
                >
                  Last HW Pass: {savedHardwareCheck.meanSqi}% · {fmtShortDateTime(savedHardwareCheck.timestamp)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {viewMode === 'LAB' && savedHardwareCheck && (
                <ActionToggleButton
                  onClick={handleClearSavedCheck}
                  icon={<Trash2 size={11} />}
                  label="Clear Saved"
                  accent="rose"
                  isDarkMode={isDarkMode}
                  title="Clear persisted real-hardware verification record"
                />
              )}
              {checkState === 'running' ? (
                <ActionToggleButton
                  onClick={cancelCheck}
                  label="Cancel"
                  accent="rose"
                  isDarkMode={isDarkMode}
                />
              ) : (
                <ActionToggleButton
                  onClick={startCheck}
                  disabled={!canRunCheck}
                  label={
                    isSimulating
                      ? 'Hardware Only'
                      : checkState === 'done'
                      ? isIntuitive
                        ? 'Check again'
                        : 'Run Again'
                      : isIntuitive
                      ? 'Check now'
                      : 'Start Check'
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={
                    canRunCheck
                      ? isIntuitive
                        ? 'Sit still for 30 seconds while we check the live strap signal'
                        : 'Sit still for 30 s while live BLE signal quality is verified'
                      : isSimulating
                      ? '30 s Signal Check is disabled in Simulator mode -- connect a live BLE strap'
                      : sqiEval.isWarmingUp
                      ? 'Wait for initial heartbeat warmup to complete'
                      : isIntuitive
                      ? 'Connect a chest strap first'
                      : 'Connect a live BLE sensor first'
                  }
                />
              )}
            </div>
          </div>

          {checkState === 'running' && (
            <>
              <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
                {isIntuitive
                  ? 'Sit still and breathe normally...'
                  : 'Sampling live SQI, artifact %, 0x2A37 skin contact, and R-R continuity...'}{' '}
                <span className="font-mono tabular-nums">
                  {checkElapsed} / {TELEMETRY_CHECK_SECONDS} s
                </span>
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full transition-[width] duration-700 ease-linear ${
                    isDarkMode ? 'bg-cyan-400/85' : 'bg-cyan-600/85'
                  }`}
                  style={{ width: `${checkPct}%` }}
                />
              </div>
            </>
          )}

          {checkState === 'done' && checkResult && (
            <div className="flex flex-col gap-1 min-w-0">
              <div
                className="text-xs font-bold leading-snug break-words"
                style={{ color: checkResult.pass ? '#10b981' : '#f59e0b' }}
              >
                {checkResult.pass
                  ? isIntuitive
                    ? 'Pass: your chest strap data is clean enough for HRV.'
                    : 'PASS · HRV-grade hardware acquisition verified'
                  : isIntuitive
                  ? 'Not quite: fix the items below and try again.'
                  : 'REVIEW · below HRV-grade hardware thresholds'}
              </div>
              <div className={`text-[10px] font-mono tabular-nums leading-snug break-words ${mutedText}`}>
                {isIntuitive
                  ? `Quality ${Math.round(checkResult.meanSqi)}% · worst glitches ${checkResult.maxArtifact.toFixed(1)}% · missed beats ${checkResult.gaps} · loose strap ${Math.round(checkResult.contactPoorPct)}% of the time`
                  : `Mean SQI ${Math.round(checkResult.meanSqi)}% (min ${Math.round(checkResult.minSqi)}%) · peak artifacts ${checkResult.maxArtifact.toFixed(1)}% · gaps ${checkResult.gaps} · poor contact ${Math.round(checkResult.contactPoorPct)}%`}
              </div>
              {!checkResult.pass && (
                <ul className={`text-[10px] list-disc pl-4 space-y-0.5 ${isDarkMode ? 'text-amber-200/90' : 'text-amber-800'}`}>
                  {checkResult.reasons.map(r => (
                    <li key={r} className="break-words">
                      {plainText(r)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {checkState === 'idle' && (
            <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
              {isSimulating
                ? isIntuitive
                  ? 'Demo mode cannot be certified as a real strap. Connect your Polar H10 to run and save a 30-second check.'
                  : 'Hardware-only verification: disabled while Simulator is active so synthetic runs are never stored as hardware passes.'
                : isIntuitive
                ? 'To pass: quality at least 80%, almost no glitches, no missed heartbeats, and firm strap skin contact.'
                : 'Pass requires live BLE hardware with mean SQI >= 80%, peak artifacts <= 5%, zero R-R gaps > 2 s, and >= 90% good contact.'}
            </div>
          )}

          {!canPersistHardware && provenance.hasStream && (
            <div className={`text-[10px] font-mono leading-snug break-words ${mutedText}`}>
              Persistence policy: verification records only save from clean, live BLE hardware (never simulator or gated epochs).
            </div>
          )}

          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] pt-1 ${mutedText}`}>
            <span className="flex items-center gap-1 min-w-0 break-words">
              <Battery size={11} className="shrink-0" />
              <span>
                {isIntuitive
                  ? 'A Polar H10 strap streams battery, heart rate, raw ECG, and chest motion over Bluetooth.'
                  : 'Polar H10 exposes Battery (0x180F), HRM (0x2A37), ECG & ACC PMD via Web Bluetooth.'}
              </span>
            </span>
            <span className="flex items-center gap-1 shrink-0 font-mono">
              <Activity size={11} />
              <span>{isIntuitive ? 'high-detail heart signal' : '24-bit µV ECG frames'}</span>
            </span>
          </div>
        </div>

        {/* LAB INSPECTOR ONLY: Session Transport & Contact Event Log */}
        {viewMode === 'LAB' && (
          <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold ${strongText}`}>
                {isIntuitive ? 'Connection & Glitch Log' : 'Session Transport & SQI Event Log'}{' '}
                <span className={`font-mono font-normal ${mutedText}`}>({events.length})</span>
              </span>
              {events.length > 0 && (
                <ActionToggleButton
                  onClick={() => setEvents([])}
                  label="Clear Log"
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              )}
            </div>

            <div className="flex flex-col gap-1 min-w-0">
              {events.length === 0 ? (
                <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
                  {isIntuitive
                    ? 'No hiccups or dropouts logged this session.'
                    : 'No dropouts, contact losses, SQI gates, or R-R gaps logged this session.'}
                </div>
              ) : (
                events.map((e, idx) => (
                  <div
                    key={`${e.t}-${e.kind}-${idx}`}
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[10px] font-mono tabular-nums min-w-0"
                  >
                    <span className={`shrink-0 ${mutedText}`}>{fmtClock(e.t)}</span>
                    <span
                      className={`leading-snug break-words min-w-0 flex-1 ${
                        e.kind === 'connect' || (e.kind === 'contact' && e.text.includes('restored'))
                          ? isDarkMode
                            ? 'text-emerald-400'
                            : 'text-emerald-700'
                          : e.kind === 'disconnect' || e.kind === 'contact'
                          ? isDarkMode
                            ? 'text-rose-400'
                            : 'text-rose-700'
                          : isDarkMode
                          ? 'text-amber-300'
                          : 'text-amber-700'
                      }`}
                    >
                      {plainText(e.text)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        <DualLensPanel
          isDarkMode={isDarkMode}
          laymanTitle="Is the sensor hearing your heart clearly?"
          laymanBody="This panel watches your chest strap itself: battery, skin contact, data flow, and how clean each heartbeat looks. It always tells you clearly whether you are seeing a real strap or Demo mode. If quality drops, every other instrument gets noisier numbers."
          laymanTakeaway="Wet the strap pads, wear it snug just below the chest, sit still, and run the 30-second check before a real hardware session."
          classicalTitle="Authentic BLE GATT / PMD Transport & Kamath SQI Gating"
          classicalBody="Monitors Web Bluetooth GATT streams: Heart Rate Measurement (0x2A37, including skin-contact bits 1-2), Battery Service (0x180F), and Polar Measurement Data (PMD) notifications for 24-bit raw ECG (~130 Hz) and triaxial ACC (~200 Hz) aligned to the onboard crystal clock. Sample rates are counted from live frames, separated strictly from nominal ODE simulator rates. Epochs with <80% valid NN or >20% artifacts trigger SQI gating."
          classicalFormula="SQI = min(SQI_engine, 100 · (1 - artifactRate)) · Gate when artifactRate > 0.20 or validEpoch < 80%"
          frontierTitle="Hardware-Grounded Bio-Field Fidelity"
          frontierBody="High-resolution raw ECG and triaxial SCG locked to a shared hardware crystal preserve sub-millisecond beat-to-beat phase micro-structure required for HVMB mechanical timing, DFA alpha-1 criticality, and nonlinear recurrence topology. Transport continuity matters: a single dropped beat or unflagged ectopic distorts short-term RMSSD and fractal scaling."
          frontierCitation="Bluetooth SIG Heart Rate Profile · Polar H10 BLE PMD Spec · Kamath & Cheung (1995)"
        />
      </div>
  );
};
