import React from 'react';
import { Crosshair, Pause, Play, RotateCcw, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import type { AutonomicState, AutonomicThresholds, PersonalBaseline } from '../../../hooks/usePolyvagalLogic';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import { ActionSegmentedControl, ActionToggleButton, ModuleActionStrip } from '../../shared/ModuleTemplatePrimitives';
import {
  ACTIVE_BERNTSON_QUADRANTS,
  ACTIVE_CLASSIC_STATES,
  POLYVAGAL_CAPTURE_SECONDS,
  POLYVAGAL_DWELL_SECONDS,
  POLYVAGAL_WARMUP_SECONDS,
  type CompassViewMode,
  type PolyvagalBreathProtocol,
  type PolyvagalLinkedPacerState,
  type PolyvagalProvenance,
  type PolyvagalQualityState,
  type PolyvagalTickSnapshot,
  type ThresholdMode
} from '../../../services/polyvagalDsp';
import type {
  BerntsonAutonomicMetrics,
  BerntsonQuadrant,
  DynamicHrvGuardrailMetrics,
  HighOrderInfoMetrics
} from '../../../types';
import { HighOrderNetworkStrip } from '../research/Frontier2026Strips';
import { readableInk } from '../../../services/themeRuntime';

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

export interface CompassStateCopy {
  label: string;
  shortLabel: string;
  description: string;
  cue: string;
}

interface CompassEmpiricalBentoProps {
  viewMode: CompassViewMode;
  effectiveMode: ThresholdMode;
  userAge: number;
  bpm: number;
  ageNorm: number;
  thresholds: AutonomicThresholds;
  baseline: PersonalBaseline | null;
  snap: PolyvagalTickSnapshot;
  quality: PolyvagalQualityState;
  elapsedSinceFreshMs: number;
  isSimulating: boolean;
  isConnected?: boolean;
  isFrozen: boolean;
  audioActive: boolean;
  chestRespBpm?: number;
  statusNotice: { text: string; tone: 'amber' | 'teal' } | null;
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  highOrderInfo?: HighOrderInfoMetrics;
  guardrails?: DynamicHrvGuardrailMetrics;
  st: AutonomicState;
  bivQ: BerntsonQuadrant;
  primaryLabel: string;
  primaryAccent: string;
  primaryDesc: string;
  classicMeta: CompassStateCopy;
  classicText: Record<AutonomicState, CompassStateCopy>;
  berntsonText: Record<BerntsonQuadrant, CompassStateCopy>;
  classicColors: Record<AutonomicState, string>;
  berntsonColors: Record<BerntsonQuadrant, string>;
  sympSourceLabels: Record<BerntsonAutonomicMetrics['sympatheticSource'], string>;
  viewLabels: { berntson: string; classic: string };
  isPulseIntervalProxy: boolean;
  showWarmupStrip: boolean;
  showBreathBar: boolean;
  linkedPacer: PolyvagalLinkedPacerState | null;
  breathProtocol: PolyvagalBreathProtocol;
  tisTotal: number;
  calmPct: number;
  activeRecoveries: number[];
  lastRecovery: number | null;
  medianRecovery: number | null;
  zHr: number | null;
  zRv: number | null;
  telemetryProv: PolyvagalProvenance;
  coumelProv: PolyvagalProvenance;
  bivParaProv: PolyvagalProvenance;
  bivSympProv: PolyvagalProvenance;
  stateModelProv: PolyvagalProvenance;
  hasStopPacer: boolean;
  hasBreathStudioJump: boolean;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onSelectViewMode: (m: CompassViewMode) => void;
  onSelectThresholdMode: (m: ThresholdMode) => void;
  onToggleAudio: () => void;
  onToggleFreeze: () => void;
  onStartCapture: () => void;
  onCancelCapture: () => void;
  onClearBaseline: () => void;
  onResetSession: () => void;
  onStartRecommendedPace: () => void;
  onStopLinkedPacer: () => void;
  onOpenBreathStudio: () => void;
  onDrawCompass: (frame: CanvasDrawContext) => void;
  onDrawTimeline: (frame: CanvasDrawContext) => void;
  onCompassPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onCompassPointerLeave: () => void;
  onTimelinePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTimelinePointerLeave: () => void;
}

export const CompassEmpiricalBento: React.FC<CompassEmpiricalBentoProps> = ({
  viewMode,
  effectiveMode,
  userAge,
  bpm,
  ageNorm,
  thresholds,
  baseline,
  snap,
  quality,
  elapsedSinceFreshMs,
  isSimulating,
  isConnected,
  isFrozen,
  audioActive,
  chestRespBpm,
  statusNotice,
  bivariateAutonomic,
  highOrderInfo,
  guardrails,
  st,
  bivQ,
  primaryLabel,
  primaryAccent,
  primaryDesc,
  classicMeta,
  classicText,
  berntsonText,
  classicColors,
  berntsonColors,
  sympSourceLabels,
  viewLabels,
  isPulseIntervalProxy,
  showWarmupStrip,
  showBreathBar,
  linkedPacer,
  breathProtocol,
  tisTotal,
  calmPct,
  activeRecoveries,
  lastRecovery,
  medianRecovery,
  zHr,
  zRv,
  telemetryProv,
  coumelProv,
  bivParaProv,
  bivSympProv,
  stateModelProv,
  hasStopPacer,
  hasBreathStudioJump,
  isDarkMode,
  isHidden,
  isPowered,
  onSelectViewMode,
  onSelectThresholdMode,
  onToggleAudio,
  onToggleFreeze,
  onStartCapture,
  onCancelCapture,
  onClearBaseline,
  onResetSession,
  onStartRecommendedPace,
  onStopLinkedPacer,
  onOpenBreathStudio,
  onDrawCompass,
  onDrawTimeline,
  onCompassPointerMove,
  onCompassPointerLeave,
  onTimelinePointerMove,
  onTimelinePointerLeave
}) => {
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const muted = 'text-slate-500';
  const btn = `h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'bg-slate-900/80 border-slate-700 text-slate-200 hover:border-teal-500/60'
      : 'bg-white border-slate-300 text-slate-800 hover:border-teal-500/60'
  }`;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* SQI Protection Banner */}
      {quality.signalNoisy && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="font-medium leading-snug break-words min-w-0">
            SQI protection gate active (&gt;20% beat artifacts or epoch rejected) — dwell transitions, time-in-state, and baseline capture paused until clean NN returns.
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {quality.effectiveArtifactRate > 0
              ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts`
              : 'Epoch gated'}
          </span>
        </div>
      )}

      {/* Signal Freshness Stale Notice */}
      {quality.isStale && !quality.signalNoisy && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-slate-700 bg-slate-900/70 text-slate-300'
              : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span className="leading-snug break-words min-w-0">
            Telemetry stale (&gt;8 s without fresh beats) — holding last plane coordinates and pausing session tallies.
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {Math.round(elapsedSinceFreshMs / 1000)}s stale
          </span>
        </div>
      )}

      {/* Top Action Strip */}
      <ModuleActionStrip
        left={
          <ActionSegmentedControl
            ariaLabel="Autonomic compass plane view"
            value={viewMode}
            onChange={onSelectViewMode}
            accent="cyan"
            isDarkMode={isDarkMode}
            options={[
              { value: 'BERNTSON', label: viewLabels.berntson },
              { value: 'CLASSIC', label: viewLabels.classic }
            ]}
          />
        }
        right={
          <div className="flex flex-wrap items-center gap-1.5">
            <ActionToggleButton
              active={audioActive}
              onClick={onToggleAudio}
              icon={audioActive ? <Volume2 size={11} /> : <VolumeX size={11} />}
              label={audioActive ? 'Audio On' : 'Audio'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title={
                audioActive
                  ? 'Stop Polyvagal grounding tone'
                  : 'Start optional 136.1 Hz ventral grounding tone (off by default)'
              }
            />
            <ActionToggleButton
              active={isFrozen}
              onClick={onToggleFreeze}
              icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={isFrozen ? 'Resume' : 'Freeze'}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            {snap.captureProgress !== null ? (
              <button type="button" onClick={onCancelCapture} className={btn}>
                Cancel capture
              </button>
            ) : (
              <button
                type="button"
                disabled={!isPowered || !quality.canPersistBaseline}
                onClick={onStartCapture}
                className={btn}
                title={
                  isSimulating
                    ? 'Disabled during simulation to protect your personal resting baseline'
                    : isConnected === false
                      ? 'Connect Polar H10 hardware to capture and save a personal baseline'
                      : quality.signalNoisy
                        ? 'Paused while signal artifacts exceed 20%'
                        : 'Average 60 s of resting HR and ln(RMSSD) from live hardware'
                }
              >
                <Crosshair size={11} />
                <span>{baseline ? 'Recapture (60s)' : 'Baseline (60s)'}</span>
              </button>
            )}
            {baseline && (
              <button
                type="button"
                onClick={onClearBaseline}
                className={`h-8 sm:h-7 w-8 sm:w-7 inline-flex items-center justify-center rounded-lg border shrink-0 ${
                  isDarkMode
                    ? 'border-slate-700 text-slate-400 hover:text-white'
                    : 'border-slate-300 text-slate-500 hover:text-slate-900'
                }`}
                title="Clear saved baseline"
                aria-label="Clear saved personal baseline"
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>
        }
      />

      {/* Active State Headline & Provenance Strip */}
      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
        <div className="min-w-[min(210px,100%)] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="text-sm font-semibold leading-snug break-words transition-colors duration-500"
              style={{ color: readableInk(primaryAccent) }}
            >
              {primaryLabel}
            </span>
            {isSimulating && (
              <span
                className={`px-1.5 py-0.5 rounded border text-[10px] uppercase tracking-wider shrink-0 ${
                  isDarkMode
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-amber-400 bg-amber-50 text-amber-800'
                }`}
              >
                Simulator · Model
              </span>
            )}
            {typeof chestRespBpm === 'number' && chestRespBpm >= 3 && chestRespBpm <= 30 && (
              <span
                className={`px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums shrink-0 ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                    : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                ACC Resp {chestRespBpm.toFixed(1)}/m
              </span>
            )}
          </div>
          <div className={`text-xs mt-0.5 leading-snug break-words ${subtle}`}>{primaryDesc}</div>
          {viewMode === 'CLASSIC' && snap.pending && snap.pending !== st && st !== 'CALIBRATING' && (
            <div className={`text-[10px] mt-1 tabular-nums ${muted}`}>
              Dwell shifting toward {classicText[snap.pending].label} · <span className="font-mono">{Math.round(snap.pendingSecs)}/
              {POLYVAGAL_DWELL_SECONDS}s</span>
            </div>
          )}
          {viewMode === 'BERNTSON' &&
            snap.bivPending &&
            snap.bivPending !== bivQ &&
            bivQ !== 'CALIBRATING' && (
              <div className={`text-[10px] mt-1 tabular-nums ${muted}`}>
                Dwell shifting toward {berntsonText[snap.bivPending].label} · <span className="font-mono">{Math.round(snap.bivPendingSecs)}/
                {POLYVAGAL_DWELL_SECONDS}s</span>
              </div>
            )}
          {statusNotice && (
            <div
              role="status"
              className={`text-[11px] mt-1 leading-snug break-words ${
                statusNotice.tone === 'teal'
                  ? isDarkMode
                    ? 'text-teal-300'
                    : 'text-teal-700'
                  : isDarkMode
                    ? 'text-amber-300'
                    : 'text-amber-700'
              }`}
            >
              {statusNotice.text}
            </div>
          )}
        </div>
      </div>

      {/* Baseline Capture Progress Bar */}
      {snap.captureProgress !== null && (
        <div className="space-y-1">
          <div className={`flex items-center justify-between text-[10px] ${subtle}`}>
            <span>Resting ln(RMSSD) baseline capture</span>
            <span className="font-mono tabular-nums">
              {snap.captureSamples} / {POLYVAGAL_CAPTURE_SECONDS}s
            </span>
          </div>
          <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-teal-400/90 transition-[width] duration-700 ease-linear"
              style={{ width: `${Math.min(100, Math.round(snap.captureProgress * 100))}%` }}
            />
          </div>
        </div>
      )}

      {/* Warmup Progress Strip */}
      {showWarmupStrip && (
        <div className="space-y-1">
          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] ${subtle}`}>
            <span>
              {viewMode === 'BERNTSON'
                ? 'Calibrating Berntson 2D Plane (waiting for >=24 clean NN beats)...'
                : `EMA warmup · ${Math.floor(snap.warmupSecs)}/${POLYVAGAL_WARMUP_SECONDS}s before zone logging`}
            </span>
            {viewMode === 'CLASSIC' && <span className="font-mono tabular-nums">{quality.classicWarmupPct}%</span>}
          </div>
          <div className={`h-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-sky-500 transition-all duration-500"
              style={{
                width: `${
                  viewMode === 'CLASSIC'
                    ? Math.max(8, quality.classicWarmupPct)
                    : Math.max(12, Math.min(92, quality.classicWarmupPct))
                }%`
              }}
            />
          </div>
        </div>
      )}

      {/* Threshold Selector */}
      {viewMode === 'CLASSIC' && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className={muted}>Thresholds</span>
          <ActionSegmentedControl
            ariaLabel="Autonomic threshold reference"
            value={effectiveMode}
            onChange={val => {
              if (val === 'PERSONAL' && !baseline) return;
              onSelectThresholdMode(val);
            }}
            accent="cyan"
            isDarkMode={isDarkMode}
            options={[
              { value: 'POPULATION', label: `Age norm (${userAge}y)` },
              {
                value: 'PERSONAL',
                label: baseline ? 'Personal baseline' : 'Personal (capture first)'
              }
            ]}
          />
          <span className={`font-mono tabular-nums leading-snug break-words ${muted}`}>
            HR {Math.round(thresholds.hrSplit)} BPM · RMSSD {Math.round(thresholds.rmssdLow)} ms below it, {Math.round(thresholds.rmssdSplit)} ms above
          </span>
        </div>
      )}

      {/* Tulppo alpha1 Coactivation Alert */}
      {bivariateAutonomic?.coactivationAlpha1Alert && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs leading-snug break-words ${
            isDarkMode
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <strong>Tulppo alpha1 Coactivation Alert:</strong> High sympathetic + vagal coactivation detected with depressed short-term fractal scaling (DFA alpha1 &lt; 0.75) — characteristic of cold/dive reflex or autonomic conflict.
        </div>
      )}

      {/* Primary 60 fps Autonomic Compass Plane */}
      <div
        className={`w-full h-64 sm:h-72 rounded-xl border overflow-hidden cursor-crosshair ${
          isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
        }`}
        onPointerMove={onCompassPointerMove}
        onPointerLeave={onCompassPointerLeave}
      >
        <CanvasStage
          themed
          mode="continuous"
          maxFps={60}
          onDraw={onDrawCompass}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel={
            viewMode === 'BERNTSON'
              ? `${viewLabels.berntson}. Current zone: ${primaryLabel}.`
              : `${viewLabels.classic}. Current state: ${classicMeta.label}.`
          }
        />
      </div>

      {/* Compact 60 fps 3-Min Autonomic Balance Trajectory */}
      <div
        className={`rounded-xl border px-2.5 py-2 flex flex-col gap-1 ${
          isDarkMode ? 'heart-bento-card border-slate-800/80' : 'heart-bento-card border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <span className={subtle}>
            {viewMode === 'BERNTSON'
              ? 'Parasympathetic vs Sympathetic Trajectory · last 3 min'
              : 'RMSSD & HR Trajectory · last 3 min'}
          </span>
          <span className={muted}>
            {snap.timelineLen > 1 ? `n=${snap.timelineLen}s · point or touch to inspect` : 'collecting'}
          </span>
        </div>
        <div
          className="w-full h-20 cursor-crosshair"
          onPointerMove={onTimelinePointerMove}
          onPointerLeave={onTimelinePointerLeave}
        >
          <CanvasStage
            themed
            mode="continuous"
            maxFps={60}
            onDraw={onDrawTimeline}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Autonomic branch trajectory over the last 3 minutes"
          />
        </div>
      </div>

      {/* Berntson Bivariate Readouts */}
      {viewMode === 'BERNTSON' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Sympathetic Axis"
            value={quality.berntsonReady && bivariateAutonomic ? Math.round(bivariateAutonomic.sympatheticAxis) : '--'}
            unit="/100"
            provenance={bivSympProv}
            sublabel={bivariateAutonomic ? sympSourceLabels[bivariateAutonomic.sympatheticSource] : 'awaiting signal'}
            tooltip={
              bivSympProv === 'EXPLORATORY'
                ? 'Estimated from pulse-interval dynamics alone; pair SCG PEP or optical RPI for orthogonal sympathetic separation.'
                : 'Normalized orthogonal sympathetic drive axis (0-100) from fused physiological timing.'
            }
            accentColor={berntsonColors.RECIPROCAL_SYMPATHETIC}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Parasympathetic Axis"
            value={quality.berntsonReady && bivariateAutonomic ? Math.round(bivariateAutonomic.parasympatheticAxis) : '--'}
            unit="/100"
            provenance={bivParaProv}
            sublabel={
              quality.berntsonReady && bivariateAutonomic
                ? `V_index ${bivariateAutonomic.vIndex.toFixed(2)}${
                    bivariateAutonomic.vagalSaturationRatio > 0.7 ? ' · sat plateau' : ''
                  }`
                : 'Kiviniemi V_index'
            }
            tooltip="Kiviniemi saturation-free parasympathetic V_index evaluated inside the linear unsaturated RR window."
            accentColor={berntsonColors.RECIPROCAL_VAGAL}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Coumel Harmony"
            value={quality.berntsonReady && bivariateAutonomic ? bivariateAutonomic.coumelHarmonyR.toFixed(2) : '--'}
            unit="r"
            provenance={coumelProv}
            sublabel={
              quality.berntsonReady && bivariateAutonomic
                ? `slope ${bivariateAutonomic.coumelHarmonySlope.toFixed(2)} · CV ${bivariateAutonomic.coumelCvPct.toFixed(1)}%`
                : 'pulse-interval space'
            }
            tooltip="Linear correlation between local mean pulse interval (ms) and beat-to-beat RMSSD without hyperbolic HR distortion."
            accentColor={berntsonColors.COACTIVATION}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Mean Pulse Interval"
            value={quality.berntsonReady && bivariateAutonomic ? Math.round(bivariateAutonomic.meanPulseIntervalMs) : '--'}
            unit="ms"
            provenance={telemetryProv}
            sublabel={
              quality.berntsonReady && bivariateAutonomic
                ? `PLF ${bivariateAutonomic.plfHz.toFixed(2)} Hz`
                : 'ms-space (non-inverted)'
            }
            isDarkMode={isDarkMode}
          />
        </div>
      )}

      {/* C-GRASP Guardrails & High-Order Network Physiology Strip */}
      {(highOrderInfo || guardrails) && (
        <div className="space-y-2">
          {guardrails &&
            (guardrails.zScorePriorityActive ||
              guardrails.rsaInLfContaminated ||
              guardrails.lowBurdenEctopyAlert) && (
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                {guardrails.zScorePriorityActive && guardrails.personalDeltaZRmssd !== null && (
                  <span
                    className={`px-2 py-0.5 rounded border leading-snug break-words ${
                      isDarkMode
                        ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                        : 'border-cyan-400 bg-cyan-50 text-cyan-800'
                    }`}
                  >
                    Personal Baseline dZ: <span className="font-mono tabular-nums">{guardrails.personalDeltaZRmssd >= 0 ? '+' : ''}
                    {guardrails.personalDeltaZRmssd.toFixed(2)} SD</span>
                  </span>
                )}
                {guardrails.rsaInLfContaminated && (
                  <span
                    className={`px-2 py-0.5 rounded border leading-snug break-words ${
                      isDarkMode
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-amber-400 bg-amber-50 text-amber-800'
                    }`}
                  >
                    RSA-in-LF active (&lt;9 bpm): LF/HF reflects breath shift, not sympathetic surge
                  </span>
                )}
                {guardrails.lowBurdenEctopyAlert && (
                  <span
                    className={`px-2 py-0.5 rounded border leading-snug break-words ${
                      isDarkMode
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-amber-400 bg-amber-50 text-amber-800'
                    }`}
                  >
                    Low-burden ectopy detected (repaired beats guarded)
                  </span>
                )}
              </div>
            )}
          {highOrderInfo && <HighOrderNetworkStrip info={highOrderInfo} isDarkMode={isDarkMode} />}
        </div>
      )}

      {/* Session Time-in-State Distribution */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] mb-1">
          <span className={subtle}>
            Session time-in-state
            {tisTotal > 0 && <span className="font-mono tabular-nums"> · {fmtDuration(tisTotal)}</span>}
          </span>
          {tisTotal > 0 && (
            <button type="button" onClick={onResetSession} className={`underline-offset-2 hover:underline ${subtle}`}>
              Reset
            </button>
          )}
        </div>
        <div className={`flex h-2.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
          {tisTotal > 0 &&
            (viewMode === 'BERNTSON'
              ? ACTIVE_BERNTSON_QUADRANTS.map(q => (
                  <div
                    key={q}
                    className="h-full transition-[width] duration-700 ease-linear"
                    style={{
                      width: `${(snap.bivTis[q] / tisTotal) * 100}%`,
                      backgroundColor: berntsonColors[q],
                      opacity: 0.82
                    }}
                    title={`${berntsonText[q].label}: ${fmtDuration(snap.bivTis[q])}`}
                  />
                ))
              : ACTIVE_CLASSIC_STATES.map(k => (
                  <div
                    key={k}
                    className="h-full transition-[width] duration-700 ease-linear"
                    style={{
                      width: `${(snap.tis[k] / tisTotal) * 100}%`,
                      backgroundColor: classicColors[k],
                      opacity: 0.82
                    }}
                    title={`${classicText[k].label}: ${fmtDuration(snap.tis[k])}`}
                  />
                )))}
        </div>
        <div className={`flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[10px] ${subtle}`}>
          {viewMode === 'BERNTSON'
            ? ACTIVE_BERNTSON_QUADRANTS.map(q => (
                <span key={q} className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: berntsonColors[q] }} />
                  <span>
                    {berntsonText[q].label}
                    {isPulseIntervalProxy && (q === 'COACTIVATION' || q === 'COINHIBITION') ? ' (proxy)' : ''}
                  </span>
                  {tisTotal > 0 && (
                    <span className="font-mono tabular-nums">{Math.round((snap.bivTis[q] / tisTotal) * 100)}%</span>
                  )}
                </span>
              ))
            : ACTIVE_CLASSIC_STATES.map(k => (
                <span key={k} className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: classicColors[k] }} />
                  <span>{classicText[k].label}</span>
                  {tisTotal > 0 && (
                    <span className="font-mono tabular-nums">{Math.round((snap.tis[k] / tisTotal) * 100)}%</span>
                  )}
                </span>
              ))}
        </div>
      </div>

      {/* Single Unified Breath Pacer Linkage Bar */}
      {showBreathBar && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            linkedPacer
              ? isDarkMode
                ? 'border-teal-500/40 bg-teal-950/25 text-slate-200'
                : 'border-teal-400 bg-teal-50/70 text-slate-800'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900/60 text-slate-300'
                : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          <div className="min-w-0 flex-1 leading-snug break-words">
            {linkedPacer ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-teal-700 dark:text-teal-400">Linked · Unified Breath Pacer</span>
                <span className="text-[11px]">
                  <span className="font-mono tabular-nums">{linkedPacer.rateBpm.toFixed(1)}/m</span> · {linkedPacer.phaseLabel}
                </span>
              </div>
            ) : (
              <span>{breathProtocol.promptEmpirical}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {linkedPacer ? (
              <>
                {hasStopPacer && (
                  <button type="button" onClick={onStopLinkedPacer} className={btn}>
                    <Square size={10} />
                    <span>Stop Pacer</span>
                  </button>
                )}
                {hasBreathStudioJump && (
                  <button type="button" onClick={onOpenBreathStudio} className={btn}>
                    <Wind size={11} />
                    <span>Breath Studio</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onStartRecommendedPace}
                  className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-teal-500/50 bg-teal-950/60 text-teal-300 hover:border-teal-400'
                      : 'border-teal-600/50 bg-teal-50 text-teal-800 hover:bg-teal-100/70'
                  }`}
                >
                  <Wind size={11} />
                  <span>{breathProtocol.labelEmpirical}</span>
                </button>
                {hasBreathStudioJump && (
                  <button type="button" onClick={onOpenBreathStudio} className={btn}>
                    <span>Open Studio</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Core 4 Telemetry & Session Readouts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
        <MetricReadout
          label="HR (smoothed)"
          value={quality.hasRawSignal && snap.smoothBpm > 0 ? Math.round(snap.smoothBpm) : '--'}
          unit="BPM"
          provenance={telemetryProv}
          sublabel={
            zHr !== null
              ? `z ${zHr >= 0 ? '+' : ''}${zHr.toFixed(1)} vs base`
              : `live ${quality.hasRawSignal && bpm > 0 ? Math.round(bpm) : '--'}`
          }
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="RMSSD (smoothed)"
          value={quality.hasRawSignal && snap.smoothRmssd > 0 ? snap.smoothRmssd.toFixed(0) : '--'}
          unit="ms"
          provenance={telemetryProv}
          sublabel={
            zRv !== null
              ? `z ${zRv >= 0 ? '+' : ''}${zRv.toFixed(1)} (ln) vs base`
              : `age median ~${Math.round(ageNorm)} ms`
          }
          accentColor={primaryAccent}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={viewMode === 'BERNTSON' ? 'Recip. Vagal share' : 'Ventral share'}
          value={tisTotal > 0 ? calmPct : '--'}
          unit="%"
          provenance={stateModelProv}
          sublabel={tisTotal > 0 ? `dwell-filtered (${fmtDuration(tisTotal)})` : 'post-warmup TIS'}
          accentColor={classicColors.VENTRAL}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={viewMode === 'BERNTSON' ? 'Vagal recovery' : 'Ventral recovery'}
          value={lastRecovery !== null ? fmtDuration(lastRecovery) : '--'}
          provenance={stateModelProv}
          sublabel={
            medianRecovery !== null
              ? `median ${fmtDuration(medianRecovery)} · n=${activeRecoveries.length}`
              : viewMode === 'BERNTSON'
                ? 'excursion -> recip. vagal'
                : 'excursion -> ventral'
          }
          isDarkMode={isDarkMode}
        />
      </div>

      <DualLensPanel
        classicalTitle="Berntson & Cacioppo 2D Bivariate Autonomic Plane"
        classicalBody="Replacing one-dimensional LF/HF heuristics, Berntson & Cacioppo map orthogonal Sympathetic drive (PEP + optical RPI when paired, or pulse-interval ms-space proxy) against Parasympathetic outflow (Kiviniemi saturation-free V_index). This distinguishes Reciprocal Vagal, Reciprocal Sympathetic, Coinhibition, and Coactivation — flagging Tulppo alpha1 coactivation collapse when both branches fire simultaneously. Switch to Classic HR x RMSSD anytime for age-normed or hardware-captured 60 s personal baseline zones."
        classicalFormula="Plane = (Symp_PEP/RPI, Para_V_index)  ·  Pulse-interval space dRR = RR_i - RR_{i-1} (avoids hyperbolic HR distortion)  ·  Dwell = 8 s"
        frontierTitle="Neuroception & Autonomic Field Readiness"
        frontierBody="Reciprocal ventral vagal dominance holds an open, low-noise somatic baseline in which heart-brain afferent signalling supports intuitive perception and rapid emotional recovery. Separating coactivation from coinhibition reveals whether mobilized energy still retains an active vagal brake."
        frontierCitation="Berntson et al. (1991) · Kiviniemi et al. (2004) · Tulppo et al. (1998) · Porges (2011)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
