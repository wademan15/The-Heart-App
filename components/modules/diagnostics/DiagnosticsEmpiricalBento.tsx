import React from 'react';
import {
  Activity,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Cpu,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Info,
  Lock,
  Radio,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import type {
  BreathPhase,
  DiagnosticsMetrics,
  HeartDnaMetrics,
  HvmbMetrics,
  SimPreset,
  SyntropyMetrics
} from '../../../types';
import type { PolarPmdStats } from '../../../services/polarPmd';
import type {
  DiagnosticsProvenance,
  DiagnosticsRangeStatus,
  DiagnosticsSignalSource,
  DiagnosticsSqiEvaluation,
  DiagnosticsSpectrumSummary,
  WarmupStatus
} from '../../../services/diagnosticsDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DiagnosticsSpectrogram, type SpectrumPoint } from '../../DiagnosticsSpectrogram';
import { DualLensPanel, MetricReadout, type MetricProvenance } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { ProvocativeReflexBattery } from '../research/ProvocativeReflexBattery';
import { HrCorrectionToggleStrip, IciPrecisionStrip, MaestriFrontierPanel } from '../research/ResearchTelemetryStrips';
import { CGraspGuardrailBanner } from '../research/Frontier2026Strips';
import { CalmText } from '../../shared/CalmText';

export type ViewMode = 'FOCUS' | 'LAB' | 'REFLEX';
export type SpectralViewMode = 'LIVE_PSD' | 'WATERFALL';
export type ProvenanceFilter = 'ALL' | DiagnosticsProvenance;
export type CategoryFilter =
  | 'all'
  | 'autonomic'
  | 'spectral'
  | 'electrophysiology'
  | 'biomechanics'
  | 'frontier';

export interface EmpDisplayRow {
  key: string;
  label: string;
  val: string;
  unit?: string;
  desc: string;
  tone?: 'default' | 'cyan' | 'emerald' | 'amber' | 'violet' | 'rose';
  glossaryId?: string;
  num: number;
  noSource: boolean;
  isWarmup: boolean;
  status: DiagnosticsRangeStatus;
  range?: { low: number; high: number };
  provenance: DiagnosticsProvenance;
}

export interface EmpDisplaySection {
  id: string;
  category: Exclude<CategoryFilter, 'all'>;
  title: string;
  plainTitle?: string;
  accent: string;
  rows: EmpDisplayRow[];
}

export interface DiagnosticsEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isActiveView: boolean;
  plain: boolean;
  isOffline: boolean;
  isSimulating: boolean;
  simPreset?: SimPreset;
  pmdStats?: PolarPmdStats | null;
  sourceMode: DiagnosticsSignalSource;
  sourceDisplayLabel: (source: DiagnosticsSignalSource, simPreset?: SimPreset, deviceName?: string) => string;
  viewMode: ViewMode;
  setViewMode: (v: ViewMode) => void;
  spectralView: SpectralViewMode;
  setSpectralView: (v: SpectralViewMode) => void;
  spectrogramResetKey: number;
  visualizerData: SpectrumPoint[];
  spectrumSummary: DiagnosticsSpectrumSummary;
  drawLiveSpectrum: (ctx: CanvasDrawContext) => void;
  handleSpecPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleSpecPointerLeave: () => void;
  isHeld: boolean;
  setIsHeld: React.Dispatch<React.SetStateAction<boolean>>;
  chimeOn: boolean;
  setChimeOn: React.Dispatch<React.SetStateAction<boolean>>;
  isSpeaking: boolean;
  masterMuted: boolean;
  handleSpeakSummary: () => void;
  audioNotice: string | null;
  setAudioNotice: (v: string | null) => void;
  exportFeedback: string | null;
  copiedJson: boolean;
  handleCopyJson: () => void;
  handleExportJson: () => void;
  handleExportCsv: () => void;
  isRecording: boolean;
  setIsRecording: React.Dispatch<React.SetStateAction<boolean>>;
  recordEverySec: number;
  setRecordEverySec: (n: number) => void;
  recordCount: number;
  recordedGatedCount: number;
  exportRecording: (kind: 'csv' | 'json') => void;
  clearRecording: () => void;
  dspOpen: boolean;
  setDspOpen: React.Dispatch<React.SetStateAction<boolean>>;
  dsp: Array<{ label: string; value: string }>;
  researchOpen: boolean;
  setResearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  categoryTabs: Array<{ id: CategoryFilter; label: string; plain: string }>;
  activeCategory: CategoryFilter;
  setActiveCategory: (c: CategoryFilter) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  provenanceFilter: ProvenanceFilter;
  setProvenanceFilter: (p: ProvenanceFilter) => void;
  outOfRangeOnly: boolean;
  setOutOfRangeOnly: React.Dispatch<React.SetStateAction<boolean>>;
  outOfRangeCount: number;
  showInactive: boolean;
  setShowInactive: React.Dispatch<React.SetStateAction<boolean>>;
  inactiveCount: number;
  filteredSections: EmpDisplaySection[];
  totalVisibleMetrics: number;
  hasGlossaryId: (id?: string) => boolean;
  setSelectedMetricId: (id: string) => void;
  rrCount: number;
  rrIntervals: number[];
  bpm: number;
  snapMetrics: DiagnosticsMetrics;
  hvmb?: HvmbMetrics;
  syntropy?: SyntropyMetrics;
  heartDna?: HeartDnaMetrics;
  sqiEval: DiagnosticsSqiEvaluation;
  warmup: WarmupStatus;
  sqiAccent: string;
  kpiProvenance: (key: string, base: MetricProvenance) => MetricProvenance | undefined;
  exerciseTag: { timestampMs: number; intensity: 'MODERATE' | 'HIGH' | 'MAXIMAL'; label: string } | null;
  exercisePersisted: boolean;
  hardwarePersistenceAllowed: boolean;
  tagExerciseLoad: (intensity: 'MODERATE' | 'HIGH' | 'MAXIMAL' | 'CLEAR') => void;
  linkedPacerRunning: boolean;
  dockedBreathRateBpm?: number;
  hasDockedBreathSetter: boolean;
  pacerPhase?: BreathPhase;
  hasOnSetPacerRate: boolean;
  handleStartReflexPacer: () => void;
  handleStopLinkedPacer: () => void;
  onOpenBreathPacer?: () => void;
  cardCls: string;
  subCardCls: string;
  headingCls: string;
  mutedCls: string;
  subtleCls: string;
  toneClass: (tone?: EmpDisplayRow['tone']) => string;
  provPillStyle: (p: DiagnosticsProvenance) => string;
}

const SETTLE_MS = 3000;
const fmt = (val: number | undefined | null, digits = 1): string =>
  typeof val === 'number' && Number.isFinite(val) ? val.toFixed(digits) : '--';

export const DiagnosticsEmpiricalBento: React.FC<DiagnosticsEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isActiveView,
  plain,
  isOffline,
  isSimulating,
  simPreset,
  pmdStats,
  sourceMode,
  sourceDisplayLabel,
  viewMode,
  setViewMode,
  spectralView,
  setSpectralView,
  spectrogramResetKey,
  visualizerData,
  spectrumSummary,
  drawLiveSpectrum,
  handleSpecPointerMove,
  handleSpecPointerLeave,
  isHeld,
  setIsHeld,
  chimeOn,
  setChimeOn,
  isSpeaking,
  masterMuted,
  handleSpeakSummary,
  audioNotice,
  setAudioNotice,
  exportFeedback,
  copiedJson,
  handleCopyJson,
  handleExportJson,
  handleExportCsv,
  isRecording,
  setIsRecording,
  recordEverySec,
  setRecordEverySec,
  recordCount,
  recordedGatedCount,
  exportRecording,
  clearRecording,
  dspOpen,
  setDspOpen,
  dsp,
  researchOpen,
  setResearchOpen,
  categoryTabs,
  activeCategory,
  setActiveCategory,
  searchQuery,
  setSearchQuery,
  provenanceFilter,
  setProvenanceFilter,
  outOfRangeOnly,
  setOutOfRangeOnly,
  outOfRangeCount,
  showInactive,
  setShowInactive,
  inactiveCount,
  filteredSections,
  totalVisibleMetrics,
  hasGlossaryId,
  setSelectedMetricId,
  rrCount,
  rrIntervals,
  bpm,
  snapMetrics,
  sqiEval,
  warmup,
  sqiAccent,
  kpiProvenance,
  exerciseTag,
  exercisePersisted,
  hardwarePersistenceAllowed,
  tagExerciseLoad,
  linkedPacerRunning,
  dockedBreathRateBpm,
  hasDockedBreathSetter,
  pacerPhase,
  hasOnSetPacerRate,
  handleStartReflexPacer,
  handleStopLinkedPacer,
  onOpenBreathPacer,
  cardCls,
  subCardCls,
  headingCls,
  mutedCls,
  subtleCls,
  toneClass,
  provPillStyle
}) => {
  const renderSpectralStage = () => (
    <div className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 max-sm:order-[-20] ${cardCls}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className={`text-xs font-semibold leading-snug break-words ${headingCls}`}>
            {spectralView === 'LIVE_PSD'
              ? plain
                ? 'Live Rhythm Wave Spectrum (60 fps)'
                : 'Live Welch Spectral Density Monitor (0-0.45 Hz)'
              : plain
                ? 'Rhythm History Waterfall'
                : 'MBD + 10-Connected CPL / STFT Time-Frequency Waterfall'}
          </div>
          <div className={`text-[10px] font-mono tabular-nums leading-snug break-words ${mutedCls}`}>
            {isOffline
              ? 'Standby -- connect hardware or simulator'
              : spectrumSummary.ready
                ? `Peak ${spectrumSummary.peakHz.toFixed(3)} Hz · VLF ${spectrumSummary.vlfPct.toFixed(0)}% · LF ${spectrumSummary.lfPct.toFixed(0)}% · HF ${spectrumSummary.hfPct.toFixed(0)}%`
                : `Acquiring spectral buffer (${rrCount}/30 beats)`}
          </div>
        </div>

        <ActionSegmentedControl<SpectralViewMode>
          ariaLabel="Diagnostics spectral visualization mode"
          value={spectralView}
          onChange={setSpectralView}
          accent="cyan"
          isDarkMode={isDarkMode}
          options={[
            { value: 'LIVE_PSD', label: plain ? 'Live Wave' : 'Live PSD (60 fps)' },
            { value: 'WATERFALL', label: plain ? 'History' : 'T-F Waterfall' }
          ]}
        />
      </div>

      {spectralView === 'LIVE_PSD' ? (
        <div
          className={`relative w-full h-40 rounded-lg overflow-hidden border cursor-crosshair max-sm:order-[-20] ${
            isDarkMode ? 'bg-[#060a12] border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={handleSpecPointerMove}
          onPointerLeave={handleSpecPointerLeave}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={drawLiveSpectrum}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Live 60 fps heart-rate variability power spectrum across VLF, LF, Mayer, and HF bands"
          />
        </div>
      ) : (
        <DiagnosticsSpectrogram
          key={`diag-spec-${spectrogramResetKey}`}
          spectrum={visualizerData}
          mbdCpl={snapMetrics.mbdCpl}
          isDarkMode={isDarkMode}
          isActive={isActiveView}
          isMinimized={isHidden}
          isPowered={isPowered}
        />
      )}

      {!isOffline && spectrumSummary.ready && (
        <div className="space-y-1">
          <div className={`flex h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div style={{ width: `${spectrumSummary.vlfPct}%` }} className="bg-slate-400" title="VLF 0.003-0.04 Hz" />
            <div style={{ width: `${spectrumSummary.lfPct}%` }} className="bg-amber-400" title="LF 0.04-0.15 Hz" />
            <div style={{ width: `${spectrumSummary.hfPct}%` }} className="bg-cyan-400" title="HF 0.15-0.40 Hz" />
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${subtleCls}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>VLF {spectrumSummary.vlfPct.toFixed(0)}%</span>
              <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>LF {spectrumSummary.lfPct.toFixed(0)}%</span>
              <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>HF {spectrumSummary.hfPct.toFixed(0)}%</span>
            </div>
            <span>
              {isSimulating ? 'Simulated Spectrum · MODEL' : 'Hardware RR Spectrum · MEASURED'}
            </span>
          </div>
        </div>
      )}
    </div>
  );

  const renderRawDspPanel = () => (
    <div className={`rounded-xl border min-w-0 ${cardCls}`}>
      <button
        type="button"
        onClick={() => setDspOpen((o) => !o)}
        aria-expanded={dspOpen}
        className={`w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider ${
          isDarkMode ? 'text-sky-400' : 'text-sky-700'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <Cpu size={12} className="shrink-0" />
          <span className="break-words">{plain ? 'How the signal is processed' : 'Raw DSP Pipeline & Hardware Telemetry'}</span>
        </span>
        <span className="flex items-center gap-2 shrink-0 font-mono text-[10px] normal-case font-normal">
          <span className={mutedCls}>{sourceDisplayLabel(sourceMode, simPreset, pmdStats?.deviceName)}</span>
          {dspOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </span>
      </button>
      {dspOpen && (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-2 px-3.5 pb-3 pt-2 border-t ${
            isDarkMode ? 'border-slate-800/70' : 'border-slate-200/80'
          }`}
        >
          {dsp.map((d) => (
            <div key={d.label} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
              <span className={`text-[10px] leading-snug break-words ${mutedCls}`}>{d.label}</span>
              <span className={`text-[11px] font-mono tabular-nums leading-snug break-words ${headingCls}`}>
                {d.value}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-3.5 relative min-w-0">
        {/* Layer 2 Canonical Top Action Strip: Focus / Lab / Reflex + Hold + Opt-In Audio */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl<ViewMode>
              ariaLabel="Diagnostics view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'FOCUS', label: plain ? 'Overview' : 'Focus' },
                { value: 'LAB', label: plain ? 'All Readings' : 'Lab Inspector' },
                { value: 'REFLEX', label: plain ? 'Reflex Tests' : 'Reflex Battery' }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <ActionToggleButton
                active={isHeld}
                onClick={() => setIsHeld((h) => !h)}
                icon={isHeld ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                label={isHeld ? 'Held' : 'Hold'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  plain
                    ? isHeld
                      ? 'Start updating again'
                      : 'Hold the numbers still'
                    : isHeld
                      ? 'Resume 3 s settled updates'
                      : `Freeze displayed readouts and spectrum (otherwise settled every ${SETTLE_MS / 1000} s)`
                }
              />
              <ActionToggleButton
                active={chimeOn}
                onClick={() => setChimeOn((prev) => !prev)}
                icon={chimeOn ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                label={chimeOn ? 'Chime On' : 'Chime Off'}
                accent="violet"
                isDarkMode={isDarkMode}
                title="Opt-in soft chime before Speak Summary (starts OFF by default)"
              />
              <ActionToggleButton
                active={isSpeaking}
                onClick={handleSpeakSummary}
                icon={masterMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                label={
                  isSpeaking
                    ? 'Stop Voice'
                    : masterMuted
                      ? 'Muted'
                      : plain
                        ? 'Read to me'
                        : 'Speak Summary'
                }
                accent={masterMuted ? 'amber' : 'cyan'}
                isDarkMode={isDarkMode}
                title={
                  masterMuted
                    ? 'Global audio is muted — unmute app audio to use Speak Summary'
                    : 'Read an eyes-closed voice summary of source, SQI, BPM, RMSSD, and lock'
                }
              />
            </div>
          }
        />

        {/* Source & Provenance Audit Bar (Zero ambiguity between Polar H10 hardware vs ODE Simulator vs Standby) */}
        <div
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${subCardCls}`}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 font-mono font-semibold ${
                sourceMode === 'POLAR_H10_PMD'
                  ? isDarkMode
                    ? 'text-emerald-400'
                    : 'text-emerald-700'
                  : sourceMode === 'BLE_HRM'
                    ? isDarkMode
                      ? 'text-cyan-400'
                      : 'text-cyan-700'
                    : sourceMode === 'SIMULATOR'
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : mutedCls
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  sourceMode === 'POLAR_H10_PMD'
                    ? 'bg-emerald-400'
                    : sourceMode === 'BLE_HRM'
                      ? 'bg-cyan-400'
                      : sourceMode === 'SIMULATOR'
                        ? 'bg-amber-400'
                        : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="break-words">{sourceDisplayLabel(sourceMode, simPreset, pmdStats?.deviceName)}</span>
            </span>

            <span className={`text-[10px] font-mono leading-snug break-words ${mutedCls}`}>
              {sourceMode === 'SIMULATOR'
                ? 'Simulated ODE stream — direct readouts tagged MODEL (never Polar H10 MEASURED); persistence locked.'
                : sourceMode === 'OFFLINE'
                  ? 'No active hardware sensor — connect Polar H10 / BLE HRM or enable Simulator.'
                  : 'Live hardware telemetry — direct ECG/RR/ACC metrics tagged MEASURED; models & frontier tagged explicitly.'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[10px] shrink-0">
            <span className={mutedCls}>
              <CalmText>{`RR ${rrCount}`}</CalmText>
            </span>
            {isHeld && (
              <span className={isDarkMode ? 'text-amber-400 font-semibold' : 'text-amber-700 font-semibold'}>
                HELD
              </span>
            )}
            {exportFeedback && (
              <span className={isDarkMode ? 'text-emerald-400 font-semibold' : 'text-emerald-700 font-semibold'}>
                {exportFeedback}
              </span>
            )}
          </div>
        </div>

        {/* Audio Mute / Notice Banner (zero UI desync when master mute blocks speech) */}
        {audioNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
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

        {/* Pillar 3: SQI / Artifact (>20%) / Stale Stream Gate Banner */}
        {!isOffline && sqiEval.sqiGateActive && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
              sqiEval.tier === 'REJECTED'
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-950/30 text-rose-200'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
                : isDarkMode
                  ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <ShieldAlert size={14} className="shrink-0 mt-0.5" />
              <span className="leading-snug break-words">
                {plain
                  ? `Signal check warning: ${sqiEval.reason}. Moisten strap electrodes and stay still briefly; noisy epochs are flagged so baselines stay clean.`
                  : `SQI Gate Active (${sqiEval.tier}): ${sqiEval.reason}. Check strap contact; recorded samples are tagged GATED until valid sinus beats return.`}
              </span>
            </div>
            <span className="font-mono text-[10px] tabular-nums shrink-0">
              SQI {fmt(sqiEval.sqiPct, 0)}% · Artifacts {fmt(sqiEval.artifactPct, 1)}%
            </span>
          </div>
        )}

        {/* Pillar 3: Explicit Warmup Progress Bar (never misleads with 0.0 during buffer fill) */}
        {!isOffline && warmup.stage !== 'READY' && (
          <div className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${subCardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium leading-snug break-words ${headingCls}`}>
                {warmup.stage === 'ACQUIRING_HRV'
                  ? plain
                    ? `Gathering first heartbeats (${rrCount}/10 beats)...`
                    : `Warming up time-domain HRV (${rrCount}/10 beats) · Welch PSD at 30 · DFA-1 at 64`
                  : warmup.stage === 'ACQUIRING_SPECTRAL'
                    ? plain
                      ? `HRV ready — gathering beats for rhythm spectrum (${rrCount}/30 beats)...`
                      : `Time-domain HRV active · warming up Welch PSD (${rrCount}/30 beats) & DFA-1 (${rrCount}/64)`
                    : plain
                      ? `Spectrum ready — finishing complexity calibration (${rrCount}/64 beats)...`
                      : `HRV & Welch PSD active · warming up DFA alpha-1 (${rrCount}/64 beats)`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] shrink-0 ${mutedCls}`}>
                {Math.min(64, rrCount)} / 64 beats ({warmup.overallPct}%)
              </span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, warmup.overallPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* ======================== FOCUS VIEW ======================== */}
        {viewMode === 'FOCUS' && (
          <div className="flex flex-col gap-3.5 min-w-0 max-sm:order-[-20]">
            {/* 6 Precision MetricReadout KPIs with explicit MEASURED / MODEL / EXPLORATORY provenance */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <MetricReadout
                label={plain ? 'Signal Quality' : 'Signal Quality (SQI)'}
                value={isOffline ? '--' : fmt(sqiEval.sqiPct, 0)}
                unit={isOffline ? undefined : '%'}
                provenance={kpiProvenance('sqi', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'Awaiting live stream'
                    : `${sqiEval.tier} · Artifacts ${fmt(sqiEval.artifactPct, 1)}%`
                }
                tooltip="Live electrode contact & beat plausibility score. Below 55% or >20% artifacts triggers the SQI gate."
                accentColor={sqiAccent}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('sqi')}
              />

              <MetricReadout
                label={plain ? 'Heart Rate' : 'Heart Rate & Buffer'}
                value={isOffline || bpm <= 0 ? '--' : Math.round(bpm)}
                unit={isOffline || bpm <= 0 ? undefined : 'bpm'}
                provenance={kpiProvenance('rmssd', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'No beats buffered'
                    : `${rrCount} RR beats · ${pmdStats?.ecgActive ? `${fmt(pmdStats.ecgSampleRate, 0)} Hz ECG` : isSimulating ? 'ODE clock' : 'BLE RR'}`
                }
                accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('mean_hr')}
              />

              <MetricReadout
                label={plain ? 'Rest-and-Digest Tone' : 'Vagal Tone (RMSSD)'}
                value={isOffline || !warmup.timeDomainReady ? '--' : fmt(snapMetrics.rmssd, 1)}
                unit={isOffline || !warmup.timeDomainReady ? undefined : 'ms'}
                provenance={kpiProvenance('rmssd', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'Standby'
                    : !warmup.timeDomainReady
                      ? `Warmup: ${rrCount}/10 beats`
                      : `SDNN ${fmt(snapMetrics.sdnn, 1)} ms · DC ${fmt(snapMetrics.decelerationCapacity, 1)} ms`
                }
                accentColor={isDarkMode ? '#34d399' : '#059669'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('rmssd')}
              />

              <MetricReadout
                label={plain ? '5-Min Cleanliness' : 'Epoch Validity & Artifacts'}
                value={
                  isOffline
                    ? '--'
                    : snapMetrics.sanitizerReport && snapMetrics.sanitizerReport.totalRawBeats > 0
                      ? fmt(snapMetrics.sanitizerReport.validEpochPct, 1)
                      : fmt(Math.max(0, 100 - sqiEval.artifactPct), 1)
                }
                unit={isOffline ? undefined : '%'}
                provenance={kpiProvenance('epoch_validity', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'Awaiting Kamath sanitizer'
                    : sqiEval.epochRejected
                      ? 'EPOCH REJECTED (<80% valid NN)'
                      : `Kamath ${snapMetrics.sanitizerReport?.typeACount ?? 0}A / ${snapMetrics.sanitizerReport?.typeBCount ?? 0}B repairs`
                }
                accentColor={sqiEval.epochRejected ? '#f43f5e' : isDarkMode ? '#34d399' : '#059669'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('kamath_sanitizer')}
              />

              <MetricReadout
                label={plain ? 'Recovery & Confidence' : 'ANS Readiness · C-GRASP'}
                value={isOffline || !(snapMetrics.readinessScore > 0) ? '--' : fmt(snapMetrics.readinessScore, 0)}
                unit={isOffline || !(snapMetrics.readinessScore > 0) ? undefined : '/100'}
                provenance={kpiProvenance('readiness', 'MODEL')}
                sublabel={
                  isOffline
                    ? 'Standby'
                    : !warmup.timeDomainReady
                      ? `Warmup: ${rrCount}/10 beats`
                      : `${snapMetrics.readinessZone || 'CALIBRATING'} · Reliability ${snapMetrics.dynamicHrvGuardrails?.reliabilityScore ?? '--'}%`
                }
                accentColor={isDarkMode ? '#a78bfa' : '#6d28d9'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('readiness')}
              />

              <MetricReadout
                label={plain ? 'Heart-Breath Sync' : 'Mayer Peak & CPC Lock'}
                value={isOffline || !warmup.spectralReady ? '--' : fmt(snapMetrics.cpcCoherence, 0)}
                unit={isOffline || !warmup.spectralReady ? undefined : '%'}
                provenance={kpiProvenance('cpc', 'MODEL')}
                sublabel={
                  isOffline
                    ? 'Standby'
                    : !warmup.spectralReady
                      ? `Warmup: ${rrCount}/30 beats`
                      : `Peak ${fmt(snapMetrics.mayerPeak, 3)} Hz · LF/HF ${fmt(snapMetrics.lfHfRatio, 2)}`
                }
                accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('cpc')}
              />
            </div>

            {/* C-GRASP Clinical Guardrail Banner */}
            <CGraspGuardrailBanner metrics={snapMetrics} isDarkMode={isDarkMode} />

            {/* Unified 60 fps Spectral Monitor / Waterfall Stage (Zero Duplication) */}
            {renderSpectralStage()}

            {/* Collapsible Hardware & DSP Pipeline Strip */}
            {renderRawDspPanel()}

            {/* Quiet Focus Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <ActionToggleButton
                  active={copiedJson}
                  onClick={handleCopyJson}
                  icon={copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  label={copiedJson ? 'Copied' : plain ? 'Copy data' : 'Copy JSON'}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  onClick={handleExportJson}
                  icon={<Download className="w-3.5 h-3.5" />}
                  label={plain ? 'Save JSON' : 'Export JSON'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  onClick={handleExportCsv}
                  icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                  label={plain ? 'Save CSV' : 'Export CSV'}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                />
              </div>

              <button
                type="button"
                onClick={() => setViewMode('LAB')}
                className={`text-[11px] font-medium hover:underline ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}
              >
                {plain
                  ? 'Open All Readings, Recorder & Details ->'
                  : 'Open Lab Inspector (Full Biomarker Matrix, Recorder & Research DSP) ->'}
              </button>
            </div>

            {/* Tri-Lens Scientific Framing */}
            <DualLensPanel
              isDarkMode={isDarkMode}
              laymanTitle="Your heart's full dashboard"
              laymanBody="Every number the app measures about your heart, breathing, and body in one transparent place. Values settle calmly every 3 seconds, badges tell you what is directly measured versus modeled, and noisy epochs are flagged automatically."
              laymanTakeaway="Check Signal Quality first. When it is clean and real hardware is connected, the rest of the readings are trustworthy."
              classicalTitle="Empirical Biomarker Matrix, Provenance & Auto-ICI Pipeline"
              classicalBody="Integrates Kamath Type A/B beat sanitization, Pagani sub-millisecond parabolic R-peak fitting, time-domain HRV (RMSSD, SDNN, PRSA DC/AC), 60 fps Welch spectral density, MBD+CPL ridges, nonlinear complexity (DFA a1/a2, SampEn, DistEn, RQA), and single-lead research electrophysiology with explicit MEASURED / MODEL / EXPLORATORY provenance."
              classicalFormula="SQI Gate: artifact% > 20% or validEpoch < 80% | CV-RMSSD = 100 * RMSSD / Mean_RR | TP = integral PSD(f) df [0.003-0.40 Hz]"
              frontierTitle="Unified Classical + Oschman/Fantappie Telemetry Audit"
              frontierBody="Logs empirical autonomic invariants alongside experimental HVMB Mobius torsion, Fantappie converging-wave syntropy, O-Information/PID network synergy, and Phi-harmonic cascade indices in the same provenance-stamped JSON/CSV archive."
              frontierCitation="Task Force (1996) · Kamath & Fallen (1995) · Dong et al. (2012) · Maestri et al. · Oschman (2015)"
            />
          </div>
        )}

        {/* ======================== LAB INSPECTOR VIEW ======================== */}
        {viewMode === 'LAB' && (
          <div className="flex flex-col gap-3.5 min-w-0 max-sm:order-[-20]">
            <CGraspGuardrailBanner metrics={snapMetrics} isDarkMode={isDarkMode} />

            {/* Unified 60 fps Spectral Monitor / Waterfall Stage */}
            {renderSpectralStage()}

            {/* Session Recorder & Snapshot Export Strip */}
            <div className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <ActionToggleButton
                    active={isRecording}
                    onClick={() => setIsRecording((r) => !r)}
                    icon={isRecording ? <Square className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />}
                    label={isRecording ? 'Stop Recording' : 'Record Session'}
                    accent="rose"
                    isDarkMode={isDarkMode}
                    title="Log every biomarker at a fixed interval with per-sample provenance and SQI validity"
                  />
                  <ActionSegmentedControl
                    options={[
                      { value: 5, label: '5 s' },
                      { value: 15, label: '15 s' },
                      { value: 60, label: '60 s' }
                    ]}
                    value={recordEverySec}
                    onChange={setRecordEverySec}
                    accent="rose"
                    isDarkMode={isDarkMode}
                    ariaLabel="Recording interval"
                  />
                  <span className={`text-[11px] font-mono tabular-nums ${mutedCls}`}>
                    {recordCount} sample{recordCount === 1 ? '' : 's'}
                    {recordedGatedCount > 0 ? ` (${recordedGatedCount} gated)` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <ActionToggleButton
                    active={copiedJson}
                    onClick={handleCopyJson}
                    icon={copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    label={copiedJson ? 'Copied' : 'Copy JSON'}
                    accent="emerald"
                    isDarkMode={isDarkMode}
                  />
                  <ActionToggleButton
                    onClick={handleExportJson}
                    icon={<Download className="w-3.5 h-3.5" />}
                    label="Snapshot JSON"
                    accent="cyan"
                    isDarkMode={isDarkMode}
                  />
                  <ActionToggleButton
                    onClick={handleExportCsv}
                    icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                    label="Snapshot CSV"
                    accent="emerald"
                    isDarkMode={isDarkMode}
                  />
                  <ActionToggleButton
                    onClick={() => exportRecording('csv')}
                    icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                    label="Session CSV"
                    accent="emerald"
                    isDarkMode={isDarkMode}
                    disabled={recordCount === 0}
                  />
                  <ActionToggleButton
                    onClick={() => exportRecording('json')}
                    icon={<Download className="w-3.5 h-3.5" />}
                    label="Session JSON"
                    accent="cyan"
                    isDarkMode={isDarkMode}
                    disabled={recordCount === 0}
                  />
                  <ActionToggleButton
                    onClick={clearRecording}
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                    label="Clear"
                    accent="rose"
                    isDarkMode={isDarkMode}
                    disabled={recordCount === 0 || isRecording}
                  />
                </div>
              </div>
            </div>

            {/* Collapsible Raw DSP Pipeline */}
            {renderRawDspPanel()}

            {/* Category Tabs + Search Input (zero truncation, clean wrapping) */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 min-w-0">
              <div
                className={`flex flex-wrap gap-1 p-1 rounded-lg border min-w-0 ${
                  isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
                }`}
              >
                {categoryTabs.map((tab) => {
                  const active = activeCategory === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveCategory(tab.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? isDarkMode
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                            : 'bg-white text-cyan-800 border border-cyan-300 shadow-sm'
                          : isDarkMode
                            ? 'text-slate-400 hover:text-slate-200 border border-transparent'
                            : 'text-slate-600 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      {plain ? tab.plain : tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-auto sm:min-w-[200px]">
                <Search
                  size={13}
                  className={`absolute left-2.5 top-1/2 -translate-y-1/2 ${
                    isDarkMode ? 'text-slate-500' : 'text-slate-400'
                  }`}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={plain ? 'Search readings...' : 'Filter biomarkers or provenance...'}
                  className={`w-full pl-8 pr-7 py-1.5 rounded-lg text-xs border outline-none transition-colors ${
                    isDarkMode
                      ? 'bg-slate-900 border-slate-800 text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60'
                      : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-cyan-600'
                  }`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className={`absolute right-2 top-1/2 -translate-y-1/2 ${
                      isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
                    }`}
                    aria-label="Clear filter"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Range, Provenance & Source Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <ActionSegmentedControl<ProvenanceFilter>
                  ariaLabel="Filter biomarkers by provenance"
                  value={provenanceFilter}
                  onChange={setProvenanceFilter}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'ALL', label: 'All Sources' },
                    { value: 'MEASURED', label: 'Measured' },
                    { value: 'MODEL', label: 'Model' },
                    { value: 'EXPLORATORY', label: 'Exploratory' }
                  ]}
                />
                <ActionToggleButton
                  active={outOfRangeOnly}
                  onClick={() => setOutOfRangeOnly((v) => !v)}
                  icon={<ShieldAlert className="w-3.5 h-3.5" />}
                  label={plain ? `Unusual (${outOfRangeCount})` : `Out of range (${outOfRangeCount})`}
                  accent="amber"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  active={showInactive}
                  onClick={() => setShowInactive((v) => !v)}
                  icon={<Radio className="w-3.5 h-3.5" />}
                  label={
                    showInactive
                      ? `Showing no-source (${inactiveCount})`
                      : `Hidden: no source (${inactiveCount})`
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              </div>

              <span className={`text-[11px] font-mono tabular-nums ${mutedCls}`}>
                {totalVisibleMetrics} visible metric{totalVisibleMetrics === 1 ? '' : 's'}
              </span>
            </div>

            {/* Structured Biomarker Sections (Zero Truncation, Zero Overlap) */}
            {filteredSections.length === 0 ? (
              <div className={`text-center py-8 px-4 text-xs rounded-xl border ${subCardCls} ${mutedCls}`}>
                {searchQuery
                  ? `No biomarkers match "${searchQuery}".`
                  : isOffline && !showInactive
                    ? 'NO SIGNAL — Connect a Polar H10 / BLE heart-rate strap or enable the ODE simulator to populate live biomarkers.'
                    : provenanceFilter === 'MEASURED' && isSimulating
                      ? 'ODE Simulator is active: simulated readouts are tagged MODEL (never Polar H10 MEASURED). Switch provenance filter to Model or All Sources.'
                      : outOfRangeOnly
                        ? 'Every referenced metric is inside its typical resting range.'
                        : 'No biomarkers match the current filters.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 min-w-0">
                {filteredSections.map((section) => (
                  <div
                    key={section.id}
                    className={`rounded-xl border p-3.5 flex flex-col gap-1 min-w-0 ${cardCls}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-1 border-b border-current/10 min-w-0">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 leading-snug break-words min-w-0 ${section.accent}`}
                      >
                        {section.category === 'frontier' && <Sparkles size={11} className="shrink-0" />}
                        <span>
                          {plain
                            ? section.plainTitle ?? section.title
                            : section.title}
                        </span>
                      </span>
                      <span className={`text-[10px] font-mono tabular-nums shrink-0 ${subtleCls}`}>
                        {section.rows.length}
                      </span>
                    </div>

                    {section.rows.map((row) => {
                      const hasGlossary = !!(row.glossaryId && hasGlossaryId(row.glossaryId));
                      return (
                        <div
                          key={row.key}
                          onClick={() => {
                            if (hasGlossary && row.glossaryId) setSelectedMetricId(row.glossaryId);
                          }}
                          className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5 px-1.5 rounded-md transition-colors border-b last:border-b-0 min-w-0 ${
                            row.noSource ? 'opacity-50' : ''
                          } ${isDarkMode ? 'border-slate-800/60' : 'border-slate-100'} ${
                            hasGlossary
                              ? isDarkMode
                                ? 'cursor-pointer hover:bg-slate-800/60'
                                : 'cursor-pointer hover:bg-slate-50'
                              : ''
                          }`}
                        >
                          <div className="min-w-[160px] flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`text-xs font-medium leading-snug break-words ${headingCls}`}>
                                {row.label}
                              </span>
                              {hasGlossary && (
                                <Info
                                  size={11}
                                  className={isDarkMode ? 'text-slate-500 shrink-0' : 'text-slate-400 shrink-0'}
                                />
                              )}
                            </div>
                            <div className={`text-[10px] leading-snug break-words ${mutedCls}`}>{row.desc}</div>
                          </div>

                          <div className="flex flex-wrap items-baseline justify-end gap-x-1.5 gap-y-0.5 font-mono tabular-nums max-w-full min-w-0">
                            <span className={`text-xs font-bold break-words ${toneClass(row.tone)}`}>{row.val}</span>
                            {row.unit && <span className={`text-[10px] ${mutedCls}`}>{row.unit}</span>}

                            {!isOffline && !row.noSource && (
                              <span
                                className={`px-1 py-px rounded text-[9px] uppercase border leading-tight ${provPillStyle(row.provenance)}`}
                                title={
                                  isSimulating && row.provenance === 'MODEL'
                                    ? 'ODE Simulator output — tagged MODEL (not live Polar H10 hardware)'
                                    : `${row.provenance} provenance`
                                }
                              >
                                {row.provenance === 'MEASURED'
                                  ? 'Measured'
                                  : row.provenance === 'EXPLORATORY'
                                    ? 'Exploratory'
                                    : isSimulating
                                      ? 'Sim·Model'
                                      : 'Model'}
                              </span>
                            )}

                            {row.isWarmup ? (
                              <span
                                className={`px-1 py-px rounded text-[9px] uppercase border leading-tight ${
                                  isDarkMode
                                    ? 'border-sky-500/35 text-sky-300'
                                    : 'border-sky-300 text-sky-700'
                                }`}
                              >
                                warmup
                              </span>
                            ) : row.noSource ? (
                              <span className={`text-[9px] uppercase ${subtleCls}`}>
                                {plain ? 'not on' : 'no source'}
                              </span>
                            ) : row.status !== 'none' && row.range ? (
                              <span
                                title={`Typical resting range ${row.range.low}-${row.range.high} (non-diagnostic)`}
                                className={`px-1 py-px rounded text-[9px] uppercase border leading-tight ${
                                  row.status === 'typical'
                                    ? isDarkMode
                                      ? 'border-emerald-500/30 text-emerald-400'
                                      : 'border-emerald-300 text-emerald-700'
                                    : isDarkMode
                                      ? 'border-amber-500/40 text-amber-300'
                                      : 'border-amber-300 text-amber-800'
                                }`}
                              >
                                {plain ? (row.status === 'typical' ? 'usual' : 'unusual') : row.status}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            {/* Collapsible Research Neurocardiology & 24-48h Load Workbench */}
            <div className={`rounded-xl border min-w-0 ${cardCls}`}>
              <button
                type="button"
                onClick={() => setResearchOpen((o) => !o)}
                aria-expanded={researchOpen}
                className={`w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider ${
                  isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <FlaskConical size={12} className="shrink-0" />
                  <span className="break-words">
                    {plain
                      ? 'Advanced Heart-Rate Adjustments & Research Tools'
                      : '9-Track Neurocardiology Research DSP & Training Load Guard'}
                  </span>
                </span>
                {researchOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>

              {researchOpen && (
                <div
                  className={`p-3.5 pt-2.5 border-t flex flex-col gap-3 min-w-0 ${
                    isDarkMode ? 'border-slate-800/70' : 'border-slate-200/80'
                  }`}
                >
                  {/* 24-48h Exercise Load Context Tagger (Real-hardware-only persistence) */}
                  <div className={`rounded-lg border p-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0 ${subCardCls}`}>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono min-w-0">
                      <span className={mutedCls}>24-48h Training Load:</span>
                      {(['MODERATE', 'HIGH', 'MAXIMAL'] as const).map((lvl) => {
                        const active = exerciseTag?.intensity === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => tagExerciseLoad(lvl)}
                            className={`px-2 py-0.5 rounded border transition-colors ${
                              active
                                ? isDarkMode
                                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                                  : 'border-amber-500 bg-amber-50 text-amber-800'
                                : isDarkMode
                                  ? 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                                  : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900'
                            }`}
                          >
                            {lvl}
                          </button>
                        );
                      })}
                      {exerciseTag && (
                        <button
                          type="button"
                          onClick={() => tagExerciseLoad('CLEAR')}
                          className={`px-2 py-0.5 rounded border transition-colors ${
                            isDarkMode
                              ? 'border-slate-700 text-slate-400 hover:text-rose-400'
                              : 'border-slate-300 text-slate-600 hover:text-rose-600'
                          }`}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <span className={`text-[10px] font-mono ${subtleCls}`}>
                      {hardwarePersistenceAllowed
                        ? 'Persists to local context log (real hardware)'
                        : exercisePersisted
                          ? 'Real-hardware required to persist changes'
                          : 'Session-only preview (Simulator / Standby)'}
                    </span>
                  </div>

                  <HrCorrectionToggleStrip metrics={snapMetrics} />
                  <IciPrecisionStrip metrics={snapMetrics} rrIntervals={rrIntervals} />

                  {/* Explicit isDarkMode PRSA / HDIG / Motion & Recovery Guard Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono tabular-nums text-xs min-w-0">
                    <div className={`p-3 rounded-lg border space-y-1.5 min-w-0 ${subCardCls}`}>
                      <div className={`text-[10px] uppercase leading-snug break-words ${mutedCls}`}>
                        {plain ? 'Short-Term Brake & Gas (PRSA)' : 'Short-Term PRSA (2-5 min)'}
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>DC (Alert &lt;= 4.5 ms)</span>
                        <span
                          className={`font-semibold ${
                            snapMetrics.shortTermPrsa?.dcClinicalAlert
                              ? 'text-rose-700 dark:text-rose-500'
                              : isDarkMode
                                ? 'text-emerald-400'
                                : 'text-emerald-700'
                          }`}
                        >
                          {!isOffline && snapMetrics.shortTermPrsa?.ready
                            ? `${snapMetrics.shortTermPrsa.dcMs.toFixed(2)} ms`
                            : '--'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>AC (Alert &gt;= -4.5 ms)</span>
                        <span
                          className={`font-semibold ${
                            snapMetrics.shortTermPrsa?.acClinicalAlert
                              ? 'text-amber-700 dark:text-amber-500'
                              : isDarkMode
                                ? 'text-cyan-400'
                                : 'text-cyan-700'
                          }`}
                        >
                          {!isOffline && snapMetrics.shortTermPrsa?.ready
                            ? `${snapMetrics.shortTermPrsa.acMs.toFixed(2)} ms`
                            : '--'}
                        </span>
                      </div>
                    </div>

                    <div className={`p-3 rounded-lg border space-y-1.5 min-w-0 ${subCardCls}`}>
                      <div className={`text-[10px] uppercase leading-snug break-words ${mutedCls}`}>
                        {plain ? 'Instant Point-Process Fit' : 'HDIG Point-Process & BAND'}
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>Inst mu_RR / KS Fit</span>
                        <span className={`font-semibold ${headingCls}`}>
                          {!isOffline && snapMetrics.hdigPointProcess?.ready
                            ? `${snapMetrics.hdigPointProcess.instMeanRrMs.toFixed(0)} ms · ${(snapMetrics.hdigPointProcess.ksGoodnessFit * 100).toFixed(0)}%`
                            : '--'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>BAND Symp / Vagal</span>
                        <span className={`font-semibold ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                          {!isOffline && snapMetrics.hdigPointProcess?.ready
                            ? `${snapMetrics.hdigPointProcess.bandSympathetic.toFixed(0)} / ${snapMetrics.hdigPointProcess.bandVagal.toFixed(0)}`
                            : '--'}
                        </span>
                      </div>
                    </div>

                    <div className={`p-3 rounded-lg border space-y-1.5 min-w-0 ${subCardCls}`}>
                      <div className={`text-[10px] uppercase leading-snug break-words ${mutedCls}`}>
                        {plain ? 'Movement & Recovery Check' : 'Motion & Recovery Guard'}
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>Step-Freq Peak</span>
                        <span
                          className={`font-semibold ${
                            isOffline
                              ? subtleCls
                              : snapMetrics.stepArtifact?.detected
                                ? isDarkMode
                                  ? 'text-amber-400'
                                  : 'text-amber-700'
                                : isDarkMode
                                  ? 'text-emerald-400'
                                  : 'text-emerald-700'
                          }`}
                        >
                          {isOffline
                            ? 'NO SIGNAL'
                            : snapMetrics.stepArtifact?.detected
                              ? `${snapMetrics.stepArtifact.stepFreqHz.toFixed(2)} Hz`
                              : 'CLEAR'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>24-48h LF Lag</span>
                        <span
                          className={`font-semibold ${
                            exerciseTag || snapMetrics.stepArtifact?.postExerciseLagActive
                              ? isDarkMode
                                ? 'text-amber-400'
                                : 'text-amber-700'
                              : subtleCls
                          }`}
                        >
                          {exerciseTag ? `ACTIVE (${exerciseTag.intensity})` : 'NONE'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <MaestriFrontierPanel metrics={snapMetrics} />
                </div>
              )}
            </div>

            {/* Dual-Lens Scientific Framing */}
            <DualLensPanel
              isDarkMode={isDarkMode}
              laymanTitle="Your heart's full dashboard"
              laymanBody="Every number the app measures about your heart, breathing, and body in one place. Values settle calmly every 3 seconds, tags distinguish direct sensor readings from models, and you can record a session to export later."
              laymanTakeaway="Start with signal quality. When SQI is high and real hardware is connected, every reading below is reliable."
              classicalTitle="Empirical Biomarker Matrix & Snapshot Export"
              classicalBody="Time-domain (RMSSD, SDNN, pNN50, DC/AC), frequency-domain (Welch PSD VLF/LF/HF), nonlinear dynamics (DFA a1/a2, Sample Entropy, RQA, MSE, DistEn), and single-lead ECG/SCG research proxies computed live from RR, ECG, and accelerometer buffers. Single-lead consumer chest straps are non-diagnostic."
              classicalFormula="Kamath NN -> Welch PSD (0.003-0.40 Hz) | Dong Offline ICI + TFPF (SNR <= 0 dB) on Export"
              frontierTitle="Unified Classical + Oschman/Fantappie Telemetry"
              frontierBody="Logs empirical autonomic invariants alongside experimental HVMB Mobius torsion, Fantappie converging-wave syntropy, and Phi-harmonic DNA braiding indices in the same timestamped JSON/CSV snapshot for repeatable longitudinal research."
              frontierCitation="Task Force (1996) · Kamath & Fallen (1995) · Dong et al. (2012) · Oschman (2015)"
            />
          </div>
        )}

        {/* ======================== REFLEX BATTERY VIEW ======================== */}
        {viewMode === 'REFLEX' && (
          <div className="flex flex-col gap-3 min-w-0">
            {/* Pillar 5: Single Unified Breath Pacer Linkage (for 6 BPM Deep Breath Test) */}
            <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2.5 min-w-0 ${cardCls}`}>
              <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
                <Activity size={14} className={isDarkMode ? 'text-cyan-400 shrink-0 mt-0.5' : 'text-cyan-700 shrink-0 mt-0.5'} />
                <div className="min-w-0">
                  <div className={`text-xs font-semibold leading-snug break-words ${headingCls}`}>
                    {plain ? 'Linked Central Breathing Guide' : 'Unified Breath Pacer Linkage (Deep Breath 6.0 BPM)'}
                  </div>
                  <div className={`text-[11px] leading-snug break-words ${mutedCls}`}>
                    {linkedPacerRunning
                      ? `Central Breath Pacer running${dockedBreathRateBpm ? ` at ${dockedBreathRateBpm.toFixed(1)} breaths/min` : ''}${pacerPhase ? ` · ${pacerPhase}` : ''}.`
                      : 'Drive the shared central Breath Pacer at 6.0 breaths/min (5s inhale / 5s exhale) for Step 1 instead of running a separate timer.'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {!linkedPacerRunning ? (
                  <ActionToggleButton
                    onClick={handleStartReflexPacer}
                    icon={<Wind className="w-3.5 h-3.5" />}
                    label="Pace 6.0 /min"
                    accent="emerald"
                    isDarkMode={isDarkMode}
                    disabled={!hasOnSetPacerRate && !hasDockedBreathSetter}
                    title="Start the shared Breath Pacer at 6.0 breaths/min (50/50 split)"
                  />
                ) : (
                  <ActionToggleButton
                    active
                    onClick={handleStopLinkedPacer}
                    icon={<Square className="w-3.5 h-3.5" />}
                    label="Stop Pacer"
                    accent="amber"
                    isDarkMode={isDarkMode}
                  />
                )}
                {onOpenBreathPacer && (
                  <ActionToggleButton
                    onClick={onOpenBreathPacer}
                    icon={<Wind className="w-3.5 h-3.5" />}
                    label="Breath Studio"
                    accent="cyan"
                    isDarkMode={isDarkMode}
                  />
                )}
              </div>
            </div>

            <div className="min-w-0">
              <ProvocativeReflexBattery metrics={snapMetrics} rrIntervals={rrIntervals} bpm={bpm} />
            </div>
          </div>
        )}

    </div>
  );
};
