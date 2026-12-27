import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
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
import { CalmText } from '../../shared/CalmText';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import { ActionSegmentedControl, ActionToggleButton } from '../../shared/ModuleTemplatePrimitives';
import {
  NORM_MAX_AGE,
  NORM_MIN_AGE,
  getStratifiedAutonomicNorms,
  type VagalAgeEntry,
  type VagalSex
} from '../../../services/vagalAgeNorms';
import { VAGAL_WARMUP_SEC, type VagalReadinessState } from '../../../services/vagal_ageDsp';
import type { HrCorrectedHrvMetrics, VagalMetrics } from '../../../types';

type InspectorKey = 'AGE' | 'ZSCORE' | 'LN_RMSSD' | null;
type ChartView = 'NORMS' | 'TREND' | 'LIVE';

interface VagalAgeEmpiricalBentoProps {
  id: string;
  userAge: number;
  ageDraft: string;
  sex: VagalSex;
  profileSessionOnlyNote: boolean;
  isConnected?: boolean;
  isSimulating: boolean;
  hasLiveSignal: boolean;
  readiness: VagalReadinessState;
  effectiveArtifactPct: number;
  capture: { startTs: number; durationSec: number } | null;
  durationSec: number;
  durations: readonly number[];
  captureProgress: number;
  captureChime: boolean;
  isMasterMuted: boolean;
  captureNotice: { text: string; tone: 'amber' | 'cyan' } | null;
  lastResultId: string | null;
  latest: VagalAgeEntry | null;
  ageStr: string;
  settledLn: number;
  settledZ: number;
  settledPct: number;
  ageDelta: number;
  statusColor: string;
  ghostLn: number | null;
  ghostAge: { age: number; bound: 'below' | 'above' | null } | null;
  baseline: { mean: number; sd: number; count: number; morningOnly: boolean } | null;
  isPacedDisplay: boolean;
  pacerActiveNow: boolean;
  canStopPacer: boolean;
  view: ChartView;
  readinessText: string;
  chartLegendHtml: string;
  inspectorText: Record<Exclude<InspectorKey, null>, string>;
  metrics: VagalMetrics;
  sdnn?: number;
  alpha1?: number;
  alpha1Ready?: boolean;
  sampEn?: number;
  hrCorrectedHrv?: HrCorrectedHrvMetrics;
  log: VagalAgeEntry[];
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  t: (intuitive: string, empirical: string, frontier?: string) => string;
  onAgeDraftChange: (v: string) => void;
  onUpdateAge: (age: number) => void;
  onUpdateSex: (sex: VagalSex) => void;
  onSetDurationSec: (sec: number) => void;
  onToggleCaptureChime: () => void;
  onStartCapture: () => void;
  onCancelCapture: () => void;
  onStopLinkedPacer: () => void;
  onOpenBreathPacer?: () => void;
  onChangeView: (v: ChartView) => void;
  onDrawMainChart: (frame: CanvasDrawContext) => void;
  onChartPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onChartPointerLeave: () => void;
  onExportCsv: () => void;
  onDeleteLogEntry: (id: string) => void;
  onClearLog: () => void;
  formatAgo: (ts: number) => string;
  formatAgeForEntry: (entry: VagalAgeEntry) => { str: string; color: string };
}

export const VagalAgeEmpiricalBento: React.FC<VagalAgeEmpiricalBentoProps> = ({
  id,
  userAge,
  ageDraft,
  sex,
  profileSessionOnlyNote,
  isConnected,
  isSimulating,
  hasLiveSignal,
  readiness,
  effectiveArtifactPct,
  capture,
  durationSec,
  durations,
  captureProgress,
  captureChime,
  isMasterMuted,
  captureNotice,
  lastResultId,
  latest,
  ageStr,
  settledLn,
  settledZ,
  settledPct,
  ageDelta,
  statusColor,
  ghostLn,
  ghostAge,
  baseline,
  isPacedDisplay,
  pacerActiveNow,
  canStopPacer,
  view,
  readinessText,
  chartLegendHtml,
  inspectorText,
  metrics,
  sdnn,
  alpha1,
  alpha1Ready,
  sampEn,
  hrCorrectedHrv,
  log,
  isDarkMode,
  isHidden,
  isPowered,
  t,
  onAgeDraftChange,
  onUpdateAge,
  onUpdateSex,
  onSetDurationSec,
  onToggleCaptureChime,
  onStartCapture,
  onCancelCapture,
  onStopLinkedPacer,
  onOpenBreathPacer,
  onChangeView,
  onDrawMainChart,
  onChartPointerMove,
  onChartPointerLeave,
  onExportCsv,
  onDeleteLogEntry,
  onClearLog,
  formatAgo,
  formatAgeForEntry
}) => {
  const [logOpen, setLogOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [selectedMetric, setSelectedMetric] = useState<InspectorKey>(null);

  const textHeading = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const textSubtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const textMuted = isDarkMode ? 'text-slate-500' : 'text-slate-500';
  const cardSurface = isDarkMode ? 'bg-slate-900/45 border-slate-800' : 'bg-slate-50 border-slate-200';
  const innerCardSurface = isDarkMode ? 'bg-slate-950/70 border-slate-800/90' : 'bg-white border-slate-200';
  const btn = isDarkMode
    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:text-white hover:border-slate-500'
    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950 hover:border-slate-400';
  const warnBanner = isDarkMode
    ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
    : 'border-amber-400 bg-amber-50 text-amber-900';
  const infoBanner = isDarkMode
    ? 'border-cyan-500/35 bg-cyan-950/25 text-cyan-200'
    : 'border-cyan-300 bg-cyan-50 text-cyan-900';

  const fmtAgeBound = (age: number, bound: 'below' | 'above' | null) => {
    if (!Number.isFinite(age)) return '--';
    if (bound === 'below') return `<${NORM_MIN_AGE}`;
    if (bound === 'above') return `>${NORM_MAX_AGE}`;
    return `${Math.round(age)}`;
  };

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {readiness.signalNoisy && isConnected && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${warnBanner}`}
        >
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span className="font-medium break-words">
              {t(
                'Signal noise detected — adjust your chest strap and stay still briefly. Saving is paused until your heartbeats settle cleanly.',
                'Signal quality gate active (>20% beat artifacts or epoch rejected) — live EMA and baseline persistence paused until clean NN intervals return.',
                'High-artifact epoch detected — vagal trajectory smoothing and bio-age logging paused to preserve baseline integrity.'
              )}
            </span>
          </div>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {effectiveArtifactPct > 0 ? `${effectiveArtifactPct}% artifacts` : 'SQI gated'}
          </span>
        </div>
      )}

      {(isSimulating || (!isSimulating && isConnected === false)) && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${infoBanner}`}
        >
          <span className="break-words">
            {isSimulating
              ? t(
                  'Demo mode active — live numbers are simulated.',
                  'Simulator active — live telemetry is synthetic (Model). Real-hardware-only guard blocks saving readings or profile changes.',
                  'Synthetic stream active — live vagal field is simulated; personal longitudinal history remains protected.'
                )
              : t(
                  'No heart strap connected — connect your sensor to record.',
                  'Hardware disconnected — connect a Polar H10 or BLE HRM strap to persist settled readings and profile updates.',
                  'Sensor offline — connect live cardiac hardware to anchor new biological-time readings.'
                )}
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wider shrink-0">
            {isSimulating ? 'Demo Only' : 'Sensor Offline'}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className={`text-xs font-medium ${textSubtle}`}>
            {t('Your age', 'Chronological age', 'Calendar age')}
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateAge(userAge - 1)}
              className={`p-1.5 rounded border transition-colors ${btn}`}
              aria-label="Decrease age"
            >
              <Minus size={12} />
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
              className={`w-14 text-center text-sm font-mono tabular-nums rounded border py-0.5 ${
                isDarkMode ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
              }`}
              aria-label="Chronological age"
            />
            <button
              type="button"
              onClick={() => onUpdateAge(userAge + 1)}
              className={`p-1.5 rounded border transition-colors ${btn}`}
              aria-label="Increase age"
            >
              <Plus size={12} />
            </button>
          </div>
          {profileSessionOnlyNote && (
            <span className={`text-[10px] font-mono ${textMuted}`}>
              (session only until strap connects)
            </span>
          )}
        </div>

        <ActionSegmentedControl<VagalSex>
          ariaLabel="Reference sex cohort"
          value={sex}
          onChange={onUpdateSex}
          accent="cyan"
          isDarkMode={isDarkMode}
          options={[
            { value: 'female', label: 'Female' },
            { value: 'male', label: 'Male' },
            { value: 'pooled', label: 'Pooled' }
          ]}
        />
      </div>

      <div className={`rounded-xl border px-3 py-2.5 flex flex-col gap-2 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-[min(210px,100%)] flex-1">
            <span
              className="inline-block w-2 h-2 rounded-full shrink-0 transition-colors duration-500"
              style={{
                backgroundColor: capture
                  ? isDarkMode
                    ? '#38bdf8'
                    : '#0284c7'
                  : readiness.signalNoisy
                    ? isDarkMode
                      ? '#fbbf24'
                      : '#b45309'
                    : readiness.ready
                      ? isDarkMode
                        ? '#2dd4bf'
                        : '#0d9488'
                      : '#94a3b8'
              }}
              aria-hidden="true"
            />
            <span className={`text-xs leading-snug break-words ${textSubtle}`}><CalmText>{readinessText}</CalmText></span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {!capture && (
              <ActionSegmentedControl<number>
                ariaLabel="Capture duration"
                value={durationSec}
                onChange={onSetDurationSec}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={durations.map(dur => ({
                  value: dur,
                  label: `${dur / 60}m`
                }))}
              />
            )}

            <ActionToggleButton
              active={captureChime && !isMasterMuted}
              onClick={onToggleCaptureChime}
              icon={captureChime && !isMasterMuted ? <Volume2 size={11} /> : <VolumeX size={11} />}
              label={isMasterMuted ? 'Muted' : captureChime ? 'Chime On' : 'Chime'}
              accent="emerald"
              isDarkMode={isDarkMode}
              title={
                isMasterMuted
                  ? 'Global app audio is muted'
                  : 'Optional gentle singing-bowl chime when settled capture finishes (off by default)'
              }
            />

            {capture ? (
              <button
                type="button"
                onClick={onCancelCapture}
                className={`h-8 sm:h-7 inline-flex items-center gap-1 px-2.5 rounded-lg border text-xs font-medium ${btn}`}
              >
                <Square size={11} /> Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartCapture}
                disabled={!isPowered || readiness.count < 4 || readiness.signalNoisy}
                className={`h-8 sm:h-7 inline-flex items-center gap-1 px-2.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  isDarkMode
                    ? 'bg-cyan-950/60 border-cyan-600/60 text-cyan-200 hover:bg-cyan-900/60'
                    : 'bg-cyan-50 border-cyan-400 text-cyan-800 hover:bg-cyan-100'
                }`}
              >
                <Play size={11} /> Start
              </button>
            )}
          </div>
        </div>

        {!capture && hasLiveSignal && readiness.code === 'WARMING_UP' && (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
              <span className={textSubtle}>
                {t(
                  'Gathering calm heartbeats...',
                  'Warming up 30 s resting stationarity buffer...',
                  'Calibrating resting parasympathetic window...'
                )}
              </span>
              <span className={textMuted}>
                {Math.round(readiness.warmupSec)}/{VAGAL_WARMUP_SEC}s · {readiness.count} beats
              </span>
            </div>
            <div className={`h-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500/75 transition-[width] duration-500 ease-out"
                style={{ width: `${Math.max(5, readiness.warmupProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {capture && (
          <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-cyan-500 transition-[width] duration-500 ease-linear"
              style={{ width: `${Math.max(2, captureProgress * 100)}%` }}
            />
          </div>
        )}

        {isPacedDisplay && (
          <div className={`rounded-lg border px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${warnBanner}`}>
            <span className="break-words min-w-[min(210px,100%)] flex-1">
              {t(
                'Slow breathing detected.',
                'Paced or slow breathing (<9 BPM) detected — amplified RSA inflates RMSSD relative to spontaneous resting age norms. Breathe spontaneously for valid bio-age comparisons.',
                'Slow resonant breathing (<9 BPM) engages baroreflex-RSA amplification, transiently shifting apparent vagal age younger. Return to spontaneous breathing for true resting tone.'
              )}
            </span>
            {pacerActiveNow && canStopPacer && (
              <button
                type="button"
                onClick={onStopLinkedPacer}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium shrink-0 transition-colors ${
                  isDarkMode
                    ? 'border-amber-400/50 bg-amber-900/40 text-amber-100 hover:bg-amber-800/50'
                    : 'border-amber-500 bg-white text-amber-900 hover:bg-amber-100'
                }`}
              >
                <Square size={10} /> Stop Breath Pacer
              </button>
            )}
          </div>
        )}

        {captureNotice && (
          <div
            role="status"
            className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug break-words ${
              captureNotice.tone === 'amber' ? warnBanner : infoBanner
            }`}
          >
            {captureNotice.text}
          </div>
        )}

        {!capture && lastResultId && latest?.id === lastResultId && (
          <div className={`text-[11px] leading-snug break-words ${textSubtle}`}>
            {t(
              `Saved ~${ageStr}y.`,
              `Saved: ${latest.rmssd.toFixed(0)} ms, vagal age ~${ageStr}y, quality ${Math.round(latest.quality)}/100${latest.pacedBreathing ? ' · tagged paced breathing' : ''}.`,
              `Anchored: ${latest.rmssd.toFixed(0)} ms (bio-time ~${ageStr}y, Q${Math.round(latest.quality)})${latest.pacedBreathing ? ' · paced' : ''}.`
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <ActionSegmentedControl<ChartView>
            ariaLabel="Vagal age visualization view"
            value={view}
            onChange={onChangeView}
            accent="cyan"
            isDarkMode={isDarkMode}
            options={[
              { value: 'NORMS', label: t('Vs my age', 'Age norms', 'Cohort curve') },
              { value: 'TREND', label: t('My trend', 'Longitudinal', 'Bio-time arc') },
              { value: 'LIVE', label: t('Live calm', 'Live 60s', 'Live window') }
            ]}
          />
          {onOpenBreathPacer && !isPacedDisplay && (
            <button
              type="button"
              onClick={onOpenBreathPacer}
              className={`inline-flex items-center gap-1 text-[11px] font-medium hover:underline shrink-0 ${
                isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
              }`}
            >
              <Wind size={11} />
              <span>{t('Train with Breath Guide', 'Open Breath Pacer', 'Resonance Breath Studio')}</span>
            </button>
          )}
        </div>
        <div className={`text-[10px] font-mono leading-snug break-words ${textMuted}`}>
          {chartLegendHtml}
        </div>
      </div>

      <div
        className={`w-full h-56 rounded-xl border overflow-hidden cursor-crosshair ${
          isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
        }`}
        onPointerMove={onChartPointerMove}
        onPointerLeave={onChartPointerLeave}
      >
        <CanvasStage
          mode="continuous"
          maxFps={60}
          onDraw={onDrawMainChart}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Age and sex RMSSD norm percentile chart"
        />
      </div>

      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5 min-w-0">
        <MetricReadout
          label={t('Nervous-system age', 'Vagal Age', 'Biological Vagal Age')}
          value={ageStr}
          unit="yrs"
          provenance="MODEL"
          tooltip="Inverse projection of settled ln(RMSSD) onto Nunan/Voss/Umetani age-sex median curve."
          sublabel={
            latest ? `${ageDelta > 0 ? '+' : ''}${ageDelta}y vs ${userAge} · ${formatAgo(latest.timestamp)}` : 'Take a settled reading'
          }
          accentColor={statusColor}
          isDarkMode={isDarkMode}
          onClick={() => setSelectedMetric(p => (p === 'AGE' ? null : 'AGE'))}
        />
        <MetricReadout
          label={t('Vs people your age', 'Cohort Percentile', 'Cohort Displacement')}
          value={latest ? Math.round(settledPct) : '--'}
          unit={latest ? 'P' : undefined}
          provenance="MODEL"
          tooltip="Normal percentile derived from cohort Z-score = [ln(RMSSD) - mu(age, sex)] / 0.50."
          sublabel={
            latest
              ? `Z ${settledZ >= 0 ? '+' : ''}${settledZ.toFixed(2)} ${t('SD', 'SD', 'sigma')}`
              : '--'
          }
          accentColor={statusColor}
          isDarkMode={isDarkMode}
          onClick={() => setSelectedMetric(p => (p === 'ZSCORE' ? null : 'ZSCORE'))}
        />
        <MetricReadout
          label={t('Saved recovery score', 'Settled RMSSD', 'Anchored Vagal Tone')}
          value={latest ? latest.rmssd.toFixed(0) : '--'}
          unit={latest ? 'ms' : undefined}
          provenance={latest ? 'MEASURED' : isSimulating ? 'MODEL' : 'MEASURED'}
          tooltip="Ectopic-filtered beat-to-beat RMSSD saved exclusively from real connected hardware."
          sublabel={
            latest
              ? `ln ${settledLn.toFixed(2)} · Q${Math.round(latest.quality)}`
              : isSimulating
                ? 'Connect strap to save'
                : '--'
          }
          isDarkMode={isDarkMode}
          onClick={() => setSelectedMetric(p => (p === 'LN_RMSSD' ? null : 'LN_RMSSD'))}
        />
        <MetricReadout
          label={t('Right now', 'Live (smoothed)', 'Live Vagal Field')}
          value={ghostLn && hasLiveSignal && !readiness.signalNoisy ? Math.exp(ghostLn).toFixed(0) : '--'}
          unit={ghostLn && hasLiveSignal && !readiness.signalNoisy ? 'ms' : undefined}
          provenance={isSimulating ? 'MODEL' : 'MEASURED'}
          tooltip={
            isSimulating
              ? 'Generated by the built-in physiological simulator (not real sensor data).'
              : '20 s exponential moving average of live clean RMSSD; pauses on SQI noise and is not saved.'
          }
          sublabel={
            readiness.signalNoisy
              ? 'Paused (SQI gate)'
              : ghostAge && Number.isFinite(ghostAge.age) && hasLiveSignal
                ? `${isSimulating ? 'sim' : 'live'} ~${fmtAgeBound(ghostAge.age, ghostAge.bound)}y`
                : readiness.code === 'WARMING_UP'
                  ? `Warming up (${Math.round(readiness.warmupSec)}/${VAGAL_WARMUP_SEC}s)`
                  : 'Awaiting beats'
          }
          isDarkMode={isDarkMode}
        />
      </div>

      {selectedMetric && (
        <div
          className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed break-words ${
            isDarkMode ? 'bg-slate-900/90 border-cyan-500/40 text-slate-200' : 'bg-cyan-50 border-cyan-200 text-slate-800'
          }`}
        >
          {inspectorText[selectedMetric]}
        </div>
      )}

      {(() => {
        const norms = getStratifiedAutonomicNorms(userAge, sex);
        const streamValid = hasLiveSignal && !readiness.signalNoisy;
        const liveSdnn = streamValid ? sdnn ?? metrics.sdnn ?? 0 : 0;
        const liveRmssd = streamValid ? metrics.rmssd ?? 0 : 0;
        const cRmssd = streamValid && hrCorrectedHrv?.ready ? hrCorrectedHrv.correctedRmssd : null;
        const hasValidAlpha1 =
          streamValid && alpha1Ready !== false && typeof alpha1 === 'number' && Number.isFinite(alpha1) && alpha1 > 0;
        const hasValidSampEn = streamValid && typeof sampEn === 'number' && Number.isFinite(sampEn) && sampEn > 0;

        const sdnnLo = norms.expectedSdnnMs * 0.6;
        const sdnnHi = norms.expectedSdnnMs * 1.5;
        const rmssdLo = norms.expectedRmssdMs * 0.55;
        const rmssdHi = norms.expectedRmssdMs * 1.65;
        const a1Lo = Math.max(0.75, norms.expectedAlpha1 - 0.18);
        const a1Hi = Math.min(1.4, norms.expectedAlpha1 + 0.18);
        const seLo = Math.max(0.8, norms.expectedSampEn - 0.35);
        const seHi = norms.expectedSampEn + 0.35;

        const frontierSexNote =
          sex === 'pooled'
            ? 'Pooled 5-min autonomic elasticity benchmarks across linear variance, fractal scaling, and sample entropy.'
            : `Sex-stratified 5-min autonomic elasticity trajectory (${sex}, age ${userAge}) spanning linear reserve and nonlinear complexity.`;

        const rows = [
          {
            key: 'sdnn',
            name: t('Overall Rhythm Range', 'SDNN (5m)', 'Macro Variance (SDNN)'),
            live: liveSdnn > 0 ? `${liveSdnn.toFixed(0)} ms` : hasLiveSignal ? 'Warming up' : '--',
            norm: `${norms.expectedSdnnMs.toFixed(0)} ms (${sdnnLo.toFixed(0)}-${sdnnHi.toFixed(0)})`,
            inRange: liveSdnn >= sdnnLo && liveSdnn <= sdnnHi,
            hasVal: liveSdnn > 0
          },
          {
            key: 'rmssd',
            name: t('Beat-to-Beat Recovery', cRmssd !== null ? 'RMSSD / cRMSSD' : 'RMSSD', cRmssd !== null ? 'Vagal Reserve / cRMSSD' : 'Vagal Reserve (RMSSD)'),
            live:
              liveRmssd > 0
                ? cRmssd !== null
                  ? `${liveRmssd.toFixed(0)} ms · ${cRmssd.toFixed(1)}%`
                  : `${liveRmssd.toFixed(0)} ms`
                : hasLiveSignal
                  ? 'Warming up'
                  : '--',
            norm: `${norms.expectedRmssdMs.toFixed(0)} ms (${rmssdLo.toFixed(0)}-${rmssdHi.toFixed(0)})`,
            inRange: liveRmssd >= rmssdLo && liveRmssd <= rmssdHi,
            hasVal: liveRmssd > 0
          },
          {
            key: 'alpha1',
            name: t('Rhythm Smoothness', 'DFA alpha1', 'Fractal Scaling (alpha1)'),
            live: hasValidAlpha1 ? (alpha1 as number).toFixed(2) : hasLiveSignal ? 'Calibrating' : '--',
            norm: `${norms.expectedAlpha1.toFixed(2)} (${a1Lo.toFixed(2)}-${a1Hi.toFixed(2)})`,
            inRange: Boolean(hasValidAlpha1 && (alpha1 as number) >= a1Lo && (alpha1 as number) <= a1Hi),
            hasVal: hasValidAlpha1
          },
          {
            key: 'sampen',
            name: t('Rhythm Adaptability', 'SampEn', 'Entropy Reserve (SampEn)'),
            live: hasValidSampEn ? (sampEn as number).toFixed(2) : hasLiveSignal ? 'Calibrating' : '--',
            norm: `${norms.expectedSampEn.toFixed(2)} (${seLo.toFixed(2)}-${seHi.toFixed(2)})`,
            inRange: Boolean(hasValidSampEn && (sampEn as number) >= seLo && (sampEn as number) <= seHi),
            hasVal: hasValidSampEn
          }
        ];

        const inRangeText = isDarkMode ? 'text-teal-400' : 'text-teal-700';
        const outRangeText = isDarkMode ? 'text-amber-300' : 'text-amber-700';

        return (
          <div className={`rounded-xl border px-3 py-2.5 flex flex-col gap-2 min-w-0 ${cardSurface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
              <span className={`font-semibold break-words ${textHeading}`}>
                {t('Benchmarks', `${norms.cohort} Stratified Norms`, 'Multi-Scale Autonomic Elasticity & Complexity Norms')}
              </span>
              <span className={`font-mono text-[10px] shrink-0 ${textMuted}`}>
                Age {userAge} · {sex === 'female' ? 'Female' : sex === 'male' ? 'Male' : 'Pooled'}
                {isSimulating ? ' · Demo' : ''}
              </span>
            </div>
            <div className={`text-[10px] leading-snug break-words ${textSubtle}`}>
              {t(norms.sexSlopeNote, norms.sexSlopeNote, frontierSexNote)}
            </div>
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums min-w-0">
              {rows.map(r => (
                <div key={r.key} className={`rounded-lg border px-2.5 py-2 min-w-0 flex flex-col gap-0.5 ${innerCardSurface}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[10px] min-w-0">
                    <span className={`break-words ${textSubtle}`}>{r.name}</span>
                    <span className={`font-semibold shrink-0 ${!r.hasVal ? textMuted : r.inRange ? inRangeText : outRangeText}`}>
                      {r.live}
                    </span>
                  </div>
                  <div className={`text-[10px] leading-snug break-words ${textMuted}`}>Norm {r.norm}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      <div className={`rounded-xl border min-w-0 ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
        <button
          type="button"
          onClick={() => setLogOpen(o => !o)}
          className={`w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-left ${textSubtle}`}
          aria-expanded={logOpen}
        >
          <span className="break-words">
            {t('Your saved readings', 'Reading log', 'Anchored bio-age log')} · {log.length}{' '}
            {log.length === 1 ? 'entry' : 'entries'}
            {baseline ? ` · baseline ${Math.exp(baseline.mean).toFixed(0)} ms` : ''}
          </span>
          {logOpen ? <ChevronUp size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
        </button>
        {logOpen && (
          <div className="px-3 pb-3 flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExportCsv}
                disabled={!log.length}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] disabled:opacity-40 ${btn}`}
              >
                <Download size={11} /> Export CSV
              </button>
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClearLog();
                      setConfirmClear(false);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                      isDarkMode
                        ? 'border-rose-500/60 text-rose-300 bg-rose-950/40 hover:bg-rose-900/50'
                        : 'border-rose-400 text-rose-800 bg-rose-50 hover:bg-rose-100'
                    }`}
                  >
                    <Trash2 size={11} /> Confirm clear all
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className={`px-2 py-1 rounded border text-[11px] ${btn}`}
                  >
                    Keep
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  disabled={!log.length}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] disabled:opacity-40 ${btn}`}
                >
                  <Trash2 size={11} /> Clear...
                </button>
              )}
            </div>
            <div className={`max-h-56 overflow-y-auto flex flex-col divide-y ${isDarkMode ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
              {log.length === 0 && <div className={`text-[11px] py-2 ${textMuted}`}>No settled readings saved yet.</div>}
              {log.map(entry => {
                const dtObj = new Date(entry.timestamp);
                const { str, color } = formatAgeForEntry(entry);
                return (
                  <div key={entry.id} className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 py-1.5 text-[11px] font-mono tabular-nums min-w-0">
                    <span className={`shrink-0 ${textMuted}`}>
                      {dtObj.getMonth() + 1}/{dtObj.getDate()} {String(dtObj.getHours()).padStart(2, '0')}:
                      {String(dtObj.getMinutes()).padStart(2, '0')}
                      {entry.morning ? ' AM' : ''}
                      {entry.pacedBreathing ? ' [paced]' : ''}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ml-auto">
                      <span className={textHeading}>{entry.rmssd.toFixed(0)}ms</span>
                      <span className="font-semibold" style={{ color }}>
                        ~{str}y
                      </span>
                      <span className={textMuted}>{Math.round(entry.meanHr)}bpm</span>
                      <span className={textMuted}>Q{Math.round(entry.quality)}</span>
                      <button
                        type="button"
                        onClick={() => onDeleteLogEntry(entry.id)}
                        className={`p-1 rounded transition-colors ${isDarkMode ? 'text-slate-500 hover:text-rose-400' : 'text-slate-400 hover:text-rose-600'}`}
                        aria-label="Delete reading"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <DualLensPanel
        moduleId={id}
        classicalTitle="Age- and Sex-Normalized Parasympathetic Decline"
        classicalBody="Short-term resting RMSSD declines steepest from the 20s to the 50s, then plateaus. ln(RMSSD) is approximately normal within each age-sex stratum, allowing transparent Z-scores and percentiles. Vagal age is the age whose cohort median equals your settled ectopic-filtered ln(RMSSD). Readiness evaluates true linear HR drift rather than beat-to-beat CV so healthy high-RSA users are never penalized."
        classicalFormula="Z = [ ln(RMSSD) - mu(age, sex) ] / 0.50   ·   VagalAge = mu^-1( ln RMSSD )"
        frontierTitle="Adaptive Biological Time"
        frontierBody="Chronological age advances linearly, whereas vagal elasticity responds over weeks to sleep, aerobic conditioning, and resonance breathing. The personal 7-day rolling mean against your own morning baseline band carries the true adaptive signal; single days reflect acute load."
        frontierCitation="Reference curve: composite of Nunan 2010, Voss 2015 (PLoS One), Umetani 1998 (JACC). Educational, not diagnostic."
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
