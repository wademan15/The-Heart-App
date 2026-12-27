import React from 'react';
import {
  AlertTriangle,
  Award,
  Download,
  Headphones,
  Mic2,
  MicOff,
  Pause,
  Play,
  Speaker,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { LOCK_CENTS, type HumRecord } from '../../../services/voicePitch';
import {
  SONIC_LOCK_HOLD_MS,
  type HumSessionSummary,
  type SonicPersonalRecords,
  type SonicSqiEvaluation
} from '../../../services/sonicDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';

export interface SonicEmpiricalCopy {
  traceCaption: (hz: number) => string;
  micOnLabel: string;
  micOffLabel: string;
  freezeLabel: string;
  resumeLabel: string;
  pitchLabel: string;
  holdLabel: string;
  steadinessLabel: string;
  smoothnessLabel: string;
  wobbleLabel: string;
  formantLabel: string;
  syncTitle: string;
  paganiBanner: string;
  speechBtnOn: string;
  speechBtnOff: string;
  clippingBanner: string;
  cardiacSqiBanner: (pct: number) => string;
  pacerTitle: string;
  pacerStartLabel: string;
  pacerStopLabel: string;
  pacerOpenLabel: string;
  logTitle: string;
  logEmpty: string;
  hardwarePrLabel: string;
  demoPrNote: string;
  mutedNotice: string;
}

export interface SonicEmpiricalDisplay {
  f0: number;
  cents: number | null;
  clarity: number;
  jitter: number;
  shimmer: number;
  hnr: number;
  pertReady: boolean;
  f1: number;
  f2: number;
  formantReady: boolean;
  holdSec: number;
  locked: boolean;
  liveSteadiness: number | null;
  vagalBandPct: number;
  rmsDbfs: number;
  clipping: boolean;
  micWarmingUp: boolean;
}

export interface SonicEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isMicActive: boolean;
  isRequestingMic: boolean;
  isHumPlaying: boolean;
  masterMuted: boolean;
  headphones: boolean;
  isFrozen: boolean;
  voiced: boolean;
  targetHz: number;
  targetOptions: ReadonlyArray<{ value: number; label: string }>;
  humButtonLabel: string;
  micError: string | null;
  audioNotice: string | null;
  d: SonicEmpiricalDisplay;
  sqi: SonicSqiEvaluation;
  copy: SonicEmpiricalCopy;
  lens: 'INTUITIVE' | 'CLASSICAL';
  isExhalePaced: boolean;
  pacerActive: boolean;
  pacerRateBpm: number | null;
  pacerProgress: number;
  pacerPhasePrompt: string;
  canControlPacer: boolean;
  onOpenBreathPacer?: () => void;
  onToggleMic: () => void;
  onToggleHum: () => void;
  onToggleHeadphones: () => void;
  onToggleFreeze: () => void;
  onSelectTargetHz: (hz: number) => void;
  onToggleExhalePacer: () => void;
  onToggleSpeechGuard: () => void;
  speechTagActive: boolean;
  cysarzSyncDisplay: string;
  cardiacSourceTag: string;
  vowel: string;
  lastHum?: HumRecord;
  hums: HumRecord[];
  sessionStats: HumSessionSummary;
  records: SonicPersonalRecords;
  onExportCsv: () => void;
  onClearHums: () => void;
  drawSpectrum: (ctx: CanvasDrawContext) => void;
  drawTrace: (ctx: CanvasDrawContext) => void;
  handleSpecMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  handleSpecLeave: () => void;
  handleTraceMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  handleTraceLeave: () => void;
  hoverTick: number;
  fmtCents: (c: number) => string;
}

export const SonicEmpiricalBento: React.FC<SonicEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isMicActive,
  isRequestingMic,
  isHumPlaying,
  masterMuted,
  headphones,
  isFrozen,
  voiced,
  targetHz,
  targetOptions,
  humButtonLabel,
  micError,
  audioNotice,
  d,
  sqi,
  copy,
  lens,
  isExhalePaced,
  pacerActive,
  pacerRateBpm,
  pacerProgress,
  pacerPhasePrompt,
  canControlPacer,
  onOpenBreathPacer,
  onToggleMic,
  onToggleHum,
  onToggleHeadphones,
  onToggleFreeze,
  onSelectTargetHz,
  onToggleExhalePacer,
  onToggleSpeechGuard,
  speechTagActive,
  cysarzSyncDisplay,
  cardiacSourceTag,
  vowel,
  lastHum,
  hums,
  sessionStats,
  records,
  onExportCsv,
  onClearHums,
  drawSpectrum,
  drawTrace,
  handleSpecMove,
  handleSpecLeave,
  handleTraceMove,
  handleTraceLeave,
  hoverTick,
  fmtCents
}) => {
  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <ModuleActionStrip
        left={
          <>
            <ActionToggleButton
              active={isMicActive}
              accent="emerald"
              isDarkMode={isDarkMode}
              disabled={isRequestingMic}
              onClick={onToggleMic}
              icon={isMicActive ? <Mic2 size={12} /> : <MicOff size={12} />}
              label={isMicActive ? copy.micOnLabel : copy.micOffLabel}
            />
            <ActionToggleButton
              active={isHumPlaying}
              accent="amber"
              isDarkMode={isDarkMode}
              onClick={onToggleHum}
              icon={isHumPlaying ? <Volume2 size={12} /> : <VolumeX size={12} />}
              label={humButtonLabel}
              title={
                masterMuted
                  ? copy.mutedNotice
                  : headphones
                    ? 'Continuous reference drone (headphones prevent speaker bleed)'
                    : 'Through speakers the reference plays as a short cue, then fades so the mic only hears you'
              }
            />
            <ActionToggleButton
              active={headphones}
              accent="violet"
              isDarkMode={isDarkMode}
              onClick={onToggleHeadphones}
              icon={headphones ? <Headphones size={12} /> : <Speaker size={12} />}
              label={headphones ? 'Headphones' : 'Speakers'}
              title="On headphones the reference can drone continuously while you hum along"
            />
            {isMicActive && (
              <ActionToggleButton
                active={isFrozen}
                accent="cyan"
                isDarkMode={isDarkMode}
                onClick={onToggleFreeze}
                icon={isFrozen ? <Play size={12} /> : <Pause size={12} />}
                label={isFrozen ? copy.resumeLabel : copy.freezeLabel}
                title="Freeze spectrum and pitch trace for hover inspection"
              />
            )}
          </>
        }
        right={
          <ActionSegmentedControl
            value={targetHz}
            onChange={v => onSelectTargetHz(Number(v))}
            options={targetOptions.map(o => ({ value: o.value, label: o.label }))}
            accent="amber"
            isDarkMode={isDarkMode}
            ariaLabel="Target vocal hum frequency"
          />
        }
      />

      {micError && (
        <div
          className={`text-xs font-mono rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
            isDarkMode
              ? 'text-rose-300 bg-rose-950/35 border-rose-500/35'
              : 'text-rose-800 bg-rose-50 border-rose-300'
          }`}
        >
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>{micError}</span>
        </div>
      )}

      {audioNotice && (
        <div
          className={`text-xs font-mono rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
            isDarkMode
              ? 'text-amber-300 bg-amber-950/30 border-amber-500/35'
              : 'text-amber-900 bg-amber-50 border-amber-300'
          }`}
        >
          <VolumeX size={14} className="shrink-0 mt-0.5" />
          <span>{audioNotice}</span>
        </div>
      )}

      {d.clipping && (
        <div
          className={`text-xs rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
            isDarkMode
              ? 'text-rose-200 bg-rose-950/35 border-rose-500/40'
              : 'text-rose-900 bg-rose-50 border-rose-300'
          }`}
        >
          <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-700 dark:text-rose-400" />
          <span>{copy.clippingBanner}</span>
        </div>
      )}

      {sqi.cardiacSqiBlocked && (
        <div
          className={`text-xs rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
            isDarkMode
              ? 'text-amber-200 bg-amber-950/30 border-amber-500/35'
              : 'text-amber-900 bg-amber-50 border-amber-300'
          }`}
        >
          <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <span>{copy.cardiacSqiBanner(Math.round(sqi.effectiveArtifactRate * 100))}</span>
        </div>
      )}

      {/* Primary Canvas 1: 60 fps Superfluid Vocal Spectrum & LPC Formant Envelope */}
      <div
        onMouseMove={handleSpecMove}
        onMouseLeave={handleSpecLeave}
        className={`w-full h-44 rounded-xl border overflow-hidden cursor-crosshair ${
          isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <CanvasStage
          mode={isMicActive && !isFrozen ? 'continuous' : 'ondemand'}
          redrawKey={`${isMicActive}-${isHumPlaying}-${targetHz}-${isDarkMode}-${lens}-${isFrozen}-${d.micWarmingUp}-${hoverTick}`}
          maxFps={60}
          onDraw={drawSpectrum}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Smoothed vocal spectrum with LPC vocal-tract envelope, formant markers, vagal hum band and target pitch"
        />
      </div>

      {/* Primary Canvas 2: 60 fps Superfluid 20-Second Pitch Stability Trace */}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <div
            className={`text-[10px] font-mono uppercase tracking-wider break-words ${
              isDarkMode ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            {copy.traceCaption(targetHz)}
          </div>
          {isMicActive && !d.micWarmingUp && (
            <div
              className={`text-[10px] font-mono tabular-nums ${
                isDarkMode ? 'text-slate-400' : 'text-slate-600'
              }`}
            >
              100-150 Hz energy {Math.round(d.vagalBandPct)}% · {d.rmsDbfs > -115 ? `${d.rmsDbfs.toFixed(0)} dBFS` : 'quiet'}
            </div>
          )}
        </div>
        <div
          onMouseMove={handleTraceMove}
          onMouseLeave={handleTraceLeave}
          className={`w-full h-32 rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={isMicActive && !isFrozen ? 'continuous' : 'ondemand'}
            redrawKey={`${isMicActive}-${targetHz}-${isDarkMode}-${lens}-${isFrozen}-${isExhalePaced}-${hoverTick}`}
            maxFps={60}
            onDraw={drawTrace}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Twenty-second pitch stability spline trace in cents relative to the target"
          />
        </div>
      </div>

      {/* Unified Breath Pacer Exhale Sync Strip */}
      <div
        className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0 ${
          isExhalePaced
            ? isDarkMode
              ? 'bg-emerald-950/25 border-emerald-500/40'
              : 'bg-emerald-50/80 border-emerald-300'
            : isDarkMode
              ? 'bg-slate-900/40 border-slate-800/85'
              : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] min-w-0">
            <Wind
              size={13}
              className={
                isExhalePaced
                  ? isDarkMode
                    ? 'text-emerald-400 shrink-0'
                    : 'text-emerald-600 shrink-0'
                  : isDarkMode
                    ? 'text-slate-400 shrink-0'
                    : 'text-slate-500 shrink-0'
              }
            />
            <span className={`font-medium break-words ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              {copy.pacerTitle}
            </span>
            {pacerRateBpm !== null && (
              <span className={`font-mono text-[10px] tabular-nums ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {pacerRateBpm.toFixed(1)} BPM
              </span>
            )}
            {pacerActive && (
              <span
                className={`font-mono text-[10px] font-semibold ${
                  isExhalePaced
                    ? isDarkMode
                      ? 'text-emerald-300'
                      : 'text-emerald-700'
                    : isDarkMode
                      ? 'text-cyan-300'
                      : 'text-cyan-700'
                }`}
              >
                {pacerPhasePrompt}
              </span>
            )}
          </div>
          {pacerActive && (
            <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} aria-hidden="true">
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${Math.round(Math.max(0, Math.min(1, pacerProgress)) * 100)}%`,
                  backgroundColor: isExhalePaced ? '#10b981' : '#38bdf8'
                }}
              />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {canControlPacer && (
            <ActionToggleButton
              active={pacerActive}
              accent={pacerActive ? 'rose' : 'emerald'}
              isDarkMode={isDarkMode}
              onClick={onToggleExhalePacer}
              icon={pacerActive ? <Square size={10} fill="currentColor" /> : <Play size={11} />}
              label={pacerActive ? copy.pacerStopLabel : copy.pacerStartLabel}
            />
          )}
          {onOpenBreathPacer && (
            <ActionToggleButton
              active={false}
              accent="cyan"
              isDarkMode={isDarkMode}
              onClick={onOpenBreathPacer}
              icon={<Wind size={11} />}
              label={copy.pacerOpenLabel}
            />
          )}
        </div>
      </div>

      {/* 6 Precision MetricReadouts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
        <MetricReadout
          label={copy.pitchLabel}
          value={voiced ? d.f0.toFixed(1) : '--'}
          unit="Hz"
          provenance="MEASURED"
          sublabel={
            d.micWarmingUp
              ? 'Filling mic buffer...'
              : voiced && d.cents !== null
                ? `${fmtCents(d.cents)} vs ${targetHz} Hz`
                : `Target ${targetHz} Hz`
          }
          accentColor={d.clipping ? '#fb7185' : d.locked ? '#10b981' : '#2dd4bf'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.holdLabel}
          value={voiced ? d.holdSec.toFixed(1) : '--'}
          unit="s"
          provenance="MEASURED"
          sublabel={d.locked ? 'Locked' : `Within +/-${LOCK_CENTS}c for ${SONIC_LOCK_HOLD_MS / 1000} s to lock`}
          accentColor={d.locked ? '#10b981' : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.steadinessLabel}
          value={
            d.liveSteadiness !== null
              ? Math.round(d.liveSteadiness)
              : lastHum
                ? Math.round(lastHum.steadiness)
                : '--'
          }
          unit="/100"
          provenance="MODEL"
          sublabel={d.liveSteadiness !== null ? 'Live (last 2 s)' : lastHum ? 'Last logged hum' : 'Hum >= 2 s to score'}
          accentColor={isDarkMode ? '#34d399' : '#059669'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.smoothnessLabel}
          value={voiced && d.pertReady ? d.hnr.toFixed(1) : '--'}
          unit="dB"
          provenance="MEASURED"
          sublabel={
            voiced
              ? d.pertReady
                ? `Pitch clarity ${(d.clarity * 100).toFixed(0)}%`
                : 'Sampling glottal cycles...'
              : 'Harmonics-to-noise · YIN clarity'
          }
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.wobbleLabel}
          value={voiced && d.pertReady ? d.jitter.toFixed(2) : '--'}
          unit="%"
          provenance="MEASURED"
          sublabel={
            voiced
              ? d.pertReady
                ? `Shimmer ${d.shimmer.toFixed(1)}%`
                : 'Awaiting >= 3 glottal cycles'
              : 'Cycle-to-cycle local perturbation'
          }
          tooltip="Local jitter: period-to-period variation. Local shimmer: amplitude-to-amplitude variation. Typical healthy sustained voice: jitter < 1%, shimmer < 4%."
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.formantLabel}
          value={voiced && d.formantReady ? `${Math.round(d.f1)}/${Math.round(d.f2)}` : '--'}
          unit="Hz"
          provenance="MODEL"
          sublabel={voiced && d.formantReady ? `"${vowel}" (12th-order LPC)` : 'Vocal-tract LPC resonances'}
          accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
          isDarkMode={isDarkMode}
        />
      </div>

      {/* Cysarz Rhythmic Vocalization Sync + Pagani Guard */}
      <div
        className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums min-w-0 ${
          isDarkMode ? 'bg-slate-900/45 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="break-words">
            <strong className={isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}>{copy.syncTitle}:</strong>{' '}
            {cysarzSyncDisplay}
          </span>
          <span
            className={`text-[9.5px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${
              sqi.effectiveIsSimulating
                ? isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-800'
                : sqi.effectiveIsConnected
                  ? isDarkMode
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : isDarkMode
                    ? 'border-slate-700 bg-slate-800/60 text-slate-400'
                    : 'border-slate-300 bg-white text-slate-600'
            }`}
          >
            {cardiacSourceTag}
          </span>
          {speechTagActive && (
            <span className={isDarkMode ? 'text-amber-300 break-words' : 'text-amber-800 break-words'}>
              {copy.paganiBanner}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleSpeechGuard}
          aria-pressed={speechTagActive}
          className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors shrink-0 ${
            speechTagActive
              ? isDarkMode
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-amber-400 bg-amber-50 text-amber-900'
              : isDarkMode
                ? 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
          }`}
        >
          {speechTagActive ? copy.speechBtnOn : copy.speechBtnOff}
        </button>
      </div>

      {/* Hum Session Log + Hardware-Only PRs + CSV Export */}
      <div className={`rounded-xl border min-w-0 ${isDarkMode ? 'border-slate-800/80 bg-slate-900/30' : 'border-slate-200 bg-white'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
            <span className={`text-[11px] font-mono uppercase tracking-wider ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              {copy.logTitle}
            </span>
            {sessionStats.count > 0 && (
              <span className={`text-[11px] font-mono tabular-nums ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {sessionStats.count} hum{sessionStats.count === 1 ? '' : 's'} · best {Math.round(sessionStats.bestSteadiness)} · avg{' '}
                {Math.round(sessionStats.avgSteadiness)} · longest {sessionStats.longestHumSec.toFixed(1)} s
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {records.totalHums > 0 && (
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded border ${
                  isDarkMode
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                }`}
                title="All-time records saved only during connected hardware sessions (non-simulated)"
              >
                <Award size={10} />
                <span>
                  {copy.hardwarePrLabel}: {Math.round(records.bestSteadiness)}/100 · {records.longestHumSec.toFixed(1)} s
                </span>
              </span>
            )}
            {hums.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={onExportCsv}
                  className={`h-6 px-2 inline-flex items-center gap-1 rounded border text-[10px] font-mono transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
                      : 'border-slate-300 text-slate-700 hover:text-slate-950 hover:border-slate-400'
                  }`}
                  title="Export session hum log as CSV"
                >
                  <Download size={10} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={onClearHums}
                  className={`p-1 rounded transition-colors ${
                    isDarkMode ? 'text-slate-500 hover:text-slate-300' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Clear this session's hums"
                  aria-label="Clear hum log"
                >
                  <Trash2 size={12} />
                </button>
              </>
            )}
          </div>
        </div>

        {!sqi.canPersistHardware && (
          <div className="px-3 pb-2 text-[10px] font-mono text-slate-500">{copy.demoPrNote}</div>
        )}

        {hums.length === 0 ? (
          <div className={`px-3 pb-3 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>{copy.logEmpty}</div>
        ) : (
          <div className="overflow-x-auto px-3 pb-2.5">
            <table className={`w-full text-[11px] font-mono tabular-nums ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <thead className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
                <tr className="text-left">
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">#</th>
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">Dur</th>
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">Mean f0</th>
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">Delta</th>
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">In lock</th>
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">SD</th>
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">HNR</th>
                  <th className="py-1 pr-2 font-normal whitespace-nowrap">Score</th>
                </tr>
              </thead>
              <tbody>
                {hums.map(h => (
                  <tr
                    key={h.id}
                    className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-100'}
                  >
                    <td className="py-1 pr-2 text-slate-500 whitespace-nowrap">{h.id}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{h.durationSec.toFixed(1)} s</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{h.meanF0.toFixed(1)} Hz</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{fmtCents(h.meanCentsVsTarget)}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{Math.round(h.lockFraction * 100)}%</td>
                    <td className="py-1 pr-2 whitespace-nowrap">+/-{h.centsSd.toFixed(0)}c</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{h.hnr.toFixed(1)} dB</td>
                    <td className={`py-1 pr-2 font-semibold whitespace-nowrap ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
                      {Math.round(h.steadiness)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DualLensPanel
        laymanTitle="How Steady and Soothing Does Your Hum Sound?"
        laymanBody="A slow, relaxed low hum gently vibrates your throat and chest on a long breath out, helping calm your nervous system. Using your microphone, this mirror tracks whether your hum stays steady on one note and sounds smooth rather than tense or breathy."
        laymanTakeaway="Intuitive cue: Follow a slow exhale and keep your hum relaxed and smooth inside the green target band."
        classicalTitle="Laryngeal Vagal Afferents & Voice Perturbation"
        classicalBody="Humming on a long exhale slows breathing and vibrates tissue innervated by the vagus nerve (recurrent and superior laryngeal branches). f0 is tracked with the YIN estimator; local jitter and shimmer measure cycle-to-cycle variation in glottal period and peak amplitude; HNR compares periodic to aperiodic energy. Steady, low-jitter phonation reflects relaxed vocal-fold tension. Formants F1/F2 are vocal-tract resonances estimated by 12th-order linear prediction (LPC)."
        classicalFormula="Jitter = mean|Ti - Ti-1| / mean T * 100%   |   HNR = 10*log10( r / (1 - r) ) dB"
        frontierTitle="Acoustic Self-Entrainment"
        frontierBody="A sustained nasal hum sets up a self-generated mechanical vibration through the sternum and paranasal sinuses, raising nasal nitric oxide output roughly fifteen-fold versus quiet breathing. Holding pitch inside a narrow harmonic corridor on an extended exhale couples respiratory, laryngeal, and cardiac baroreflex rhythms into one coherent loop."
        frontierCitation="Porges (2011) Polyvagal Theory · Weitzberg & Lundberg (2002) Humming & nasal NO · Cysarz et al. (2004)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
