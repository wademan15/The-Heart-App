import React from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Download,
  Lock,
  Pause,
  Play,
  Save,
  Sliders,
  Trash2,
  Vibrate,
  VibrateOff,
  Wind,
  X
} from 'lucide-react';
import type { DiagnosticsMetrics, SanitizerReport } from '../../../types';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import {
  ARTERIAL_PATH_M,
  ARTIFACT_GATE_RATE,
  BASELINE_WARMUP_BEATS,
  CAL_SETTLE_SEC,
  CAL_STALE_HOURS,
  MIN_PPG_SQI,
  type CuffAnchor,
  type LinkedPacerInfo,
  type PpgMorphologySummary,
  type PttTrendStats,
  type VascularGateResult,
  type VascularReading
} from '../../../services/vascularDsp';
import { BaselliClosedLoopPanel } from '../research/ResearchTelemetryStrips';

export type VascularViewMode = 'FOCUS' | 'LAB';

export interface VascularEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  viewMode: VascularViewMode;
  onChangeViewMode: (vm: VascularViewMode) => void;
  isCameraActive: boolean;
  onToggleCamera?: () => void;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  canControlLinkedPacer: boolean;
  linkedPacer: LinkedPacerInfo | null;
  onLinkedPacerAction: () => void;
  hapticsOn: boolean;
  onToggleHaptics: () => void;
  showCalibrate: boolean;
  onToggleCalibrate: () => void;
  gate: VascularGateResult;
  statusLine: string;
  effectiveSimulating: boolean;
  effectiveConnected: boolean;
  chestRespBpm?: number;
  audioNotice: string | null;
  steps: [string, string, string];
  placementStep: number;
  sqi: number;
  sqiColor: string;
  pepMeasured: boolean;
  effectiveEpochRejected: boolean;
  expiredAnchorHours: number | null;
  onDismissExpiredAnchor: () => void;
  sanitizerReport?: SanitizerReport;
  isHardwareMode: boolean;
  calSys: number;
  calDia: number;
  onSetCalSys: (v: number) => void;
  onSetCalDia: (v: number) => void;
  goodSignalSec: number;
  ptt: number;
  pat: number;
  pep: number;
  pwv: number;
  sys: number;
  dia: number;
  perfusion: number;
  primaryDeltaMs: number | null;
  primaryTransitMs: number;
  pttColor: string;
  pwvBandLabel: string;
  activeAnchor: CuffAnchor | null;
  onLockAnchor: () => void;
  onClearAnchor: () => void;
  onScopePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onScopePointerLeave: () => void;
  onDrawScope: (frame: CanvasDrawContext) => void;
  trendStats: PttTrendStats;
  canSaveAnyReading: boolean;
  onSaveReading: () => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  morphology: PpgMorphologySummary;
  displayBeats: number[];
  rejectedPct: number;
  diagnostics?: DiagnosticsMetrics;
  cameraState: string;
  activeReadings: VascularReading[];
  confirmClearLog: boolean;
  onExportCsv: () => void;
  onClearLog: () => void;
  onDeleteReading: (ts: number) => void;
}

export const VascularEmpiricalBento: React.FC<VascularEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  viewMode,
  onChangeViewMode,
  isCameraActive,
  onToggleCamera,
  isFrozen,
  onToggleFreeze,
  canControlLinkedPacer,
  linkedPacer,
  onLinkedPacerAction,
  hapticsOn,
  onToggleHaptics,
  showCalibrate,
  onToggleCalibrate,
  gate,
  statusLine,
  effectiveSimulating,
  effectiveConnected,
  chestRespBpm,
  audioNotice,
  steps,
  placementStep,
  sqi,
  sqiColor,
  pepMeasured,
  effectiveEpochRejected,
  expiredAnchorHours,
  onDismissExpiredAnchor,
  sanitizerReport,
  isHardwareMode,
  calSys,
  calDia,
  onSetCalSys,
  onSetCalDia,
  goodSignalSec,
  ptt,
  pat,
  pep,
  pwv,
  sys,
  dia,
  perfusion,
  primaryDeltaMs,
  primaryTransitMs,
  pttColor,
  pwvBandLabel,
  activeAnchor,
  onLockAnchor,
  onClearAnchor,
  onScopePointerMove,
  onScopePointerLeave,
  onDrawScope,
  trendStats,
  canSaveAnyReading,
  onSaveReading,
  onTrendPointerMove,
  onTrendPointerLeave,
  onDrawTrend,
  morphology,
  displayBeats,
  rejectedPct,
  diagnostics,
  cameraState,
  activeReadings,
  confirmClearLog,
  onExportCsv,
  onClearLog,
  onDeleteReading
}) => {
  const panelSurface = isDarkMode
    ? 'bg-slate-900/60 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <ModuleActionStrip
        left={
          <>
            <ActionSegmentedControl<VascularViewMode>
              value={viewMode}
              onChange={onChangeViewMode}
              accent="rose"
              isDarkMode={isDarkMode}
              ariaLabel="Vascular view mode"
              options={[
                { value: 'FOCUS', label: 'Focus' },
                { value: 'LAB', label: 'Lab' }
              ]}
            />
            {onToggleCamera && (
              <ActionToggleButton
                active={isCameraActive}
                onClick={onToggleCamera}
                accent="rose"
                isDarkMode={isDarkMode}
                icon={isCameraActive ? <CameraOff size={12} /> : <Camera size={12} />}
                label={isCameraActive ? 'Stop Camera PPG' : 'Start Camera PPG'}
              />
            )}
            <ActionToggleButton
              active={isFrozen}
              onClick={onToggleFreeze}
              accent="amber"
              isDarkMode={isDarkMode}
              icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={isFrozen ? 'Resume' : 'Freeze'}
            />
          </>
        }
        right={
          <>
            {canControlLinkedPacer && (
              <ActionToggleButton
                active={Boolean(linkedPacer?.running)}
                onClick={onLinkedPacerAction}
                accent="cyan"
                isDarkMode={isDarkMode}
                icon={<Wind size={12} />}
                label={
                  linkedPacer?.running
                    ? `${linkedPacer.phaseLabel} · ${linkedPacer.rateBpm > 0 ? `${linkedPacer.rateBpm.toFixed(1)}/m` : 'Pacer On'}`
                    : 'Pace 6.0/m'
                }
              />
            )}
            <ActionToggleButton
              active={hapticsOn}
              onClick={onToggleHaptics}
              accent="cyan"
              isDarkMode={isDarkMode}
              icon={hapticsOn ? <Vibrate size={12} /> : <VibrateOff size={12} />}
              label="Haptics"
            />
            <ActionToggleButton
              active={showCalibrate || gate.isCalibrated}
              onClick={onToggleCalibrate}
              accent={gate.isCalibrated ? 'emerald' : 'amber'}
              isDarkMode={isDarkMode}
              icon={gate.isCalibrated ? <Lock size={11} /> : <Sliders size={11} />}
              label={gate.isCalibrated ? 'Recalibrate Cuff' : 'Calibrate Cuff'}
            />
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums min-w-0">
        <span className={`${subtleText} break-words min-w-0`}>{statusLine}</span>
        <span className="flex flex-wrap items-center gap-2 shrink-0">
          {effectiveSimulating && (
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                isDarkMode
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-amber-400 bg-amber-50 text-amber-800'
              }`}
            >
              SIMULATED · UNSAVED
            </span>
          )}
          {!effectiveConnected && !effectiveSimulating && (
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                  : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              DISCONNECTED · NO STORAGE
            </span>
          )}
          {chestRespBpm !== undefined && Number.isFinite(chestRespBpm) && chestRespBpm > 0 && !linkedPacer?.running && (
            <span className={subtleText}>Resp {chestRespBpm.toFixed(1)}/m</span>
          )}
        </span>
      </div>

      {audioNotice && (
        <div
          className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
            isDarkMode
              ? 'bg-amber-950/35 border-amber-500/45 text-amber-300'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span className="break-words min-w-0">{audioNotice}</span>
        </div>
      )}

      {isCameraActive && (
        <div className={`rounded-lg border p-3 flex flex-col gap-2.5 ${panelSurface}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            {steps.map((label, i) => (
              <span
                key={label}
                className={`px-2 py-1 rounded-md text-[11px] font-medium border ${
                  i === placementStep
                    ? isDarkMode
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                      : 'border-rose-400 bg-rose-50 text-rose-800'
                    : i < placementStep
                      ? isDarkMode
                        ? 'border-emerald-500/40 text-emerald-400'
                        : 'border-emerald-400 text-emerald-700'
                      : isDarkMode
                        ? 'border-slate-700 text-slate-500'
                        : 'border-slate-300 text-slate-500'
                }`}
              >
                {i + 1}. {label}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className={`text-[11px] font-mono shrink-0 ${subtleText}`}>PPG Quality (SQI)</span>
            <div className={`flex-1 min-w-[120px] h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, Math.min(100, sqi))}%`, background: sqiColor }} />
            </div>
            <span className="text-[11px] font-mono tabular-nums text-right shrink-0" style={{ color: sqiColor }}>
              {Math.round(sqi)}%
            </span>
          </div>
        </div>
      )}

      {gate.stage === 'WARMUP' && (
        <div
          className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
            isDarkMode ? 'bg-cyan-950/25 border-cyan-500/35 text-cyan-300' : 'bg-cyan-50 border-cyan-300 text-cyan-900'
          }`}
        >
          <span className="break-words min-w-0">
            Baseline warmup: {gate.warmupBeats}/{BASELINE_WARMUP_BEATS} accepted beats ({gate.warmupPct}%)
          </span>
          <div className={`w-24 h-1.5 rounded-full overflow-hidden shrink-0 ${isDarkMode ? 'bg-slate-800' : 'bg-cyan-200'}`}>
            <div className="h-full rounded-full bg-cyan-500 transition-all duration-300" style={{ width: `${gate.warmupPct}%` }} />
          </div>
        </div>
      )}

      {gate.thermalCooling && (
        <div
          className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
            isDarkMode ? 'bg-amber-950/35 border-amber-500/50 text-amber-300' : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span className="break-words min-w-0">
            Torch Thermal Guard (45 s auto-stop): camera LED is in COOLDOWN to protect fingertip skin and sensor drift.
          </span>
        </div>
      )}

      {(effectiveEpochRejected || gate.effectiveArtifactRate > ARTIFACT_GATE_RATE) && (
        <div
          className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
            isDarkMode ? 'bg-rose-950/35 border-rose-500/45 text-rose-300' : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span className="break-words min-w-0">
            Signal Quality Hold ({effectiveEpochRejected ? 'epoch rejected · ' : ''}{Math.round(gate.effectiveArtifactRate * 100)}% artifact/rejected rate &gt; {Math.round(ARTIFACT_GATE_RATE * 100)}% limit).
          </span>
        </div>
      )}

      {(gate.anchorExpired || expiredAnchorHours !== null) && (
        <div
          className={`flex items-start justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] ${
            isDarkMode ? 'bg-amber-950/30 border-amber-500/40 text-amber-300' : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="break-words min-w-0">
              Same-session cuff anchor expired ({(expiredAnchorHours ?? gate.anchorAgeHours).toFixed(1)} h &gt; {CAL_STALE_HOURS} h limit). Numeric mmHg disabled until recalibrated.
            </span>
          </div>
          {expiredAnchorHours !== null && (
            <button type="button" onClick={onDismissExpiredAnchor} className="shrink-0 opacity-75 hover:opacity-100" aria-label="Dismiss expired cuff anchor notice">
              <X size={12} />
            </button>
          )}
        </div>
      )}

      {sanitizerReport?.prvDivergenceFlag && (
        <div
          className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
            isDarkMode ? 'bg-amber-950/30 border-amber-500/40 text-amber-300' : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span className="break-words min-w-0">
            Schafer-Vagedes PRV/HRV Divergence Note ({sanitizerReport.prvDivergenceRatio.toFixed(2)}x): prefer chest ECG for HF/RMSSD under stress or movement.
          </span>
        </div>
      )}

      {showCalibrate && (
        <div className={`rounded-lg border p-3.5 flex flex-col gap-3 ${isDarkMode ? 'bg-slate-900/90 border-amber-500/40' : 'bg-amber-50/80 border-amber-300'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-xs font-semibold ${isDarkMode ? 'text-amber-300' : 'text-amber-900'}`}>
              Same-session reference cuff calibration (4 h limit)
            </span>
            <button type="button" onClick={onToggleCalibrate} className={`p-1 rounded ${subtleText}`} aria-label="Close calibration">
              <X size={13} />
            </button>
          </div>
          <p className={`text-[11px] leading-relaxed ${subtleText}`}>
            Take a brachial cuff reading, enter it, and lock while optical PPG is clean (SQI &gt;= {MIN_PPG_SQI}%, artifacts &lt;= 20%) for {CAL_SETTLE_SEC} s.
          </p>
          {!isHardwareMode && (
            <div className={`text-[11px] font-mono px-2.5 py-1.5 rounded border ${isDarkMode ? 'border-amber-500/35 bg-amber-500/10 text-amber-300' : 'border-amber-300 bg-amber-100/70 text-amber-900'}`}>
              {effectiveSimulating ? 'Demo mode active: cuff lock stays in session memory only.' : 'Hardware strap disconnected: cuff anchor will not persist.'}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className={`text-[11px] font-mono flex flex-col gap-1 ${subtleText}`}>
              <span>Systolic (mmHg)</span>
              <input
                type="number"
                min={70}
                max={220}
                value={calSys}
                onChange={e => onSetCalSys(parseInt(e.target.value, 10) || 0)}
                className={`px-2.5 py-1.5 rounded border font-mono text-sm ${isDarkMode ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
              />
            </label>
            <label className={`text-[11px] font-mono flex flex-col gap-1 ${subtleText}`}>
              <span>Diastolic (mmHg)</span>
              <input
                type="number"
                min={40}
                max={140}
                value={calDia}
                onChange={e => onSetCalDia(parseInt(e.target.value, 10) || 0)}
                className={`px-2.5 py-1.5 rounded border font-mono text-sm ${isDarkMode ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
              />
            </label>
          </div>
          <div className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
            Clean settled signal {Math.min(goodSignalSec, CAL_SETTLE_SEC)}/{CAL_SETTLE_SEC} s{ptt > 0 ? ` · ref PTT ${Math.round(ptt)} ms` : ''}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onLockAnchor}
              disabled={!gate.canLockCuff}
              className="flex-1 min-w-[160px] py-1.5 px-3 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Lock reference anchor
            </button>
            {(activeAnchor || gate.isCalibrated) && (
              <ActionToggleButton onClick={onClearAnchor} accent="rose" isDarkMode={isDarkMode} icon={<Trash2 size={11} />} label="Clear Anchor" />
            )}
          </div>
        </div>
      )}

      <div
        className={`w-full h-48 rounded-xl border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'}`}
        onPointerMove={onScopePointerMove}
        onPointerLeave={onScopePointerLeave}
      >
        <CanvasStage
          mode="continuous"
          maxFps={60}
          onDraw={onDrawScope}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Live 60 fps optical photoplethysmogram with intersecting-tangent foot, systolic peak, dicrotic notch, and ECG R-peak markers"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
        <MetricReadout
          label={pepMeasured ? 'Relative Shift (PTT)' : 'Relative Shift (PAT)'}
          value={gate.baselineReady && primaryDeltaMs !== null ? `${primaryDeltaMs >= 0 ? '+' : ''}${primaryDeltaMs.toFixed(1)}` : gate.stage === 'WARMUP' ? `${gate.warmupBeats}/${BASELINE_WARMUP_BEATS}` : '--'}
          unit={gate.baselineReady && primaryDeltaMs !== null ? 'ms' : gate.stage === 'WARMUP' ? 'beats' : undefined}
          sublabel={gate.stage === 'WARMUP' ? 'Baseline warmup' : !gate.signalOk ? 'Gated by SQI/freshness' : 'Primary uncalibrated trend'}
          provenance={gate.directProvenance}
          accentColor={isDarkMode ? '#2dd4bf' : '#0f766e'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={pepMeasured ? 'Pulse Transit (PTT)' : 'Transit Proxy (PAT)'}
          value={gate.signalOk && primaryTransitMs > 0 ? Math.round(primaryTransitMs) : '--'}
          unit={gate.signalOk && primaryTransitMs > 0 ? 'ms' : undefined}
          sublabel={pepMeasured ? `PAT ${Math.round(pat)} - R-AO ${Math.round(pep)} ms` : 'R-AO Unmeasured (PAT Proxy)'}
          provenance={gate.directProvenance}
          accentColor={pttColor}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={gate.isCalibrated ? 'Pulse Wave Velocity' : pepMeasured ? 'Relative Shift (PTT)' : 'Relative Shift (PAT)'}
          value={gate.signalOk ? (gate.isCalibrated && pwv > 0 ? pwv.toFixed(1) : primaryDeltaMs !== null ? `${primaryDeltaMs >= 0 ? '+' : ''}${Math.round(primaryDeltaMs)}` : '--') : '--'}
          unit={gate.signalOk ? (gate.isCalibrated && pwv > 0 ? 'm/s' : 'ms') : undefined}
          sublabel={gate.isCalibrated && pwv > 0 ? pwvBandLabel : `Assumed path ${ARTERIAL_PATH_M.toFixed(1)} m`}
          provenance={gate.isCalibrated ? gate.pwvProvenance : gate.directProvenance}
          accentColor={isDarkMode ? '#a78bfa' : '#6d28d9'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Cuff-Anchored BP"
          value={gate.canShowMmHg ? `${Math.round(sys)}/${Math.round(dia)}` : gate.isCalibrated ? '-- / --' : 'Uncalibrated'}
          unit={gate.canShowMmHg ? 'mmHg' : undefined}
          sublabel={!gate.isCalibrated ? 'No mmHg without cuff anchor' : `Moens-Korteweg model (${Math.max(0, Math.ceil(CAL_STALE_HOURS - gate.anchorAgeHours))} h left)`}
          provenance={gate.bpProvenance}
          accentColor={gate.canShowMmHg ? (isDarkMode ? '#38bdf8' : '#0369a1') : isDarkMode ? '#94a3b8' : '#64748b'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="PPG Quality (SQI)"
          value={gate.isIdle && sqi <= 0 ? '--' : Math.round(sqi)}
          unit={gate.isIdle && sqi <= 0 ? undefined : '%'}
          sublabel={`Gate >= ${MIN_PPG_SQI}%`}
          provenance={gate.directProvenance}
          accentColor={sqiColor}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Perfusion Index"
          value={perfusion > 0 && !gate.isIdle ? perfusion.toFixed(1) : '--'}
          unit={perfusion > 0 && !gate.isIdle ? '%' : undefined}
          sublabel="AC/DC optical ratio"
          provenance={gate.directProvenance}
          isDarkMode={isDarkMode}
        />
      </div>

      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <span className={`text-[11px] font-medium ${subtleText}`}>Beat-to-beat PTT/PAT (last 60 beats, ms)</span>
            {trendStats.count >= 4 && gate.signalOk && (
              <span className={`text-[10px] font-mono tabular-nums ${subtleText}`}>
                mean {trendStats.meanMs.toFixed(0)} ms · SD {trendStats.sdMs.toFixed(1)} ms · slope {trendStats.slopeMsPer10Beats >= 0 ? '+' : ''}{trendStats.slopeMsPer10Beats.toFixed(1)} ms/10b
              </span>
            )}
          </div>
          <ActionToggleButton
            onClick={onSaveReading}
            disabled={!canSaveAnyReading}
            accent="emerald"
            isDarkMode={isDarkMode}
            icon={<Save size={11} />}
            label={gate.canPersistHardware ? 'Save reading' : effectiveSimulating ? 'Log demo reading' : 'Save (Hardware Only)'}
          />
        </div>
        <div
          className={`w-full h-24 rounded-lg border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'}`}
          onPointerMove={onTrendPointerMove}
          onPointerLeave={onTrendPointerLeave}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={onDrawTrend}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Fluid 60 fps beat-to-beat pulse transit time trend"
          />
        </div>
      </div>

      {viewMode === 'LAB' && (
        <div className="flex flex-col gap-3 min-w-0">
          <div className={`rounded-lg border p-3 flex flex-col gap-2 ${panelSurface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-xs font-semibold ${strongText}`}>Optical PPG Morphology &amp; Beat Jitter</span>
              <span className={`text-[10px] font-mono ${subtleText}`}>{gate.isRealHardware ? 'MEASURED OPTICAL' : 'MODELED / STANDBY'}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
              <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className={`text-[10px] ${subtleText}`}>Systolic Rise</div>
                <div className={`font-semibold mt-0.5 ${strongText}`}>{gate.signalOk && morphology.medianRiseTimeMs !== null ? `${Math.round(morphology.medianRiseTimeMs)} ms` : '--'}</div>
              </div>
              <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className={`text-[10px] ${subtleText}`}>Dicrotic Notch Lag</div>
                <div className={`font-semibold mt-0.5 ${strongText}`}>{gate.signalOk && morphology.medianNotchDelayMs !== null ? `${Math.round(morphology.medianNotchDelayMs)} ms` : '--'}</div>
              </div>
              <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className={`text-[10px] ${subtleText}`}>PTT Jitter (SD)</div>
                <div className={`font-semibold mt-0.5 ${strongText}`}>{gate.signalOk && trendStats.count >= 3 ? `${trendStats.sdMs.toFixed(1)} ms` : '--'}</div>
              </div>
              <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className={`text-[10px] ${subtleText}`}>Outlier Rejection</div>
                <div className={`font-semibold mt-0.5 ${rejectedPct > 20 ? (isDarkMode ? 'text-rose-400' : 'text-rose-700') : strongText}`}>{displayBeats.length > 0 ? `${Math.round(rejectedPct)}%` : '--'}</div>
              </div>
            </div>
          </div>

          {diagnostics && cameraState === 'MEASURING' ? (
            <BaselliClosedLoopPanel metrics={diagnostics} />
          ) : (
            <div className={`p-3 rounded-lg border font-mono text-xs ${isDarkMode ? 'border-slate-800 bg-[#0c1119] text-slate-400' : 'border-slate-200 bg-white text-slate-600'}`}>
              <div className="text-[10px] uppercase text-slate-500">Baselli 4-Pole Closed-Loop &amp; Pagani End-Diastolic Foot</div>
              <div className="mt-0.5 text-[11px]">Standby - activates when Camera PPG enters live MEASURING state.</div>
            </div>
          )}
        </div>
      )}

      {activeReadings.length > 0 && (
        <div className={`rounded-lg border ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className={`text-[11px] font-medium ${subtleText}`}>
              {isHardwareMode ? 'Saved hardware readings' : 'Demo session readings (unsaved)'} ({activeReadings.length})
            </span>
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={onExportCsv} className={`inline-flex items-center gap-1 text-[11px] ${isDarkMode ? 'text-cyan-400 hover:text-cyan-300' : 'text-cyan-700 hover:text-cyan-900'}`}>
                <Download size={11} />
                <span>CSV</span>
              </button>
              <button type="button" onClick={onClearLog} className={`text-[11px] ${confirmClearLog ? (isDarkMode ? 'text-rose-400 font-semibold' : 'text-rose-700 font-semibold') : subtleText}`}>
                {confirmClearLog ? 'Tap again to clear all' : 'Clear all'}
              </button>
            </div>
          </div>
          <div className="max-h-40 overflow-y-auto">
            {activeReadings.slice(0, 20).map(r => (
              <div key={r.ts} className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5 text-[11px] font-mono tabular-nums border-t ${isDarkMode ? 'border-slate-800/70 text-slate-300' : 'border-slate-200 text-slate-700'}`}>
                <span className="text-slate-500 whitespace-nowrap shrink-0">
                  {new Date(r.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </span>
                <span>{r.pepMeasured ? 'PTT' : 'PAT'} {r.ptt} ms</span>
                <span>PWV {r.pwv}</span>
                <span>{r.calibrated && r.sys > 0 && r.dia > 0 ? `${r.sys}/${r.dia} mmHg (model)` : 'PAT/PTT only'}</span>
                <button type="button" onClick={() => onDeleteReading(r.ts)} className="ml-auto opacity-65 hover:opacity-100" aria-label="Delete reading">
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <DualLensPanel
        laymanTitle="How fast your pulse travels"
        laymanBody="Each heartbeat sends a pressure wave down your arteries. The camera sees it arrive at your fingertip as a tiny change in skin color. The quicker it arrives, the stiffer or more tense your vessels are in that moment. Relaxed, flexible vessels slow the wave down."
        laymanTakeaway="Slower travel time usually means calmer, more flexible vessels. Watch the relative shift, not single numbers."
        classicalTitle="Moens-Korteweg Pulse Wave Velocity & PTT"
        classicalBody="PAT is measured from the ECG R-peak to the PPG intersecting-tangent foot, then the SCG delay from R-peak to aortic opening (R-AO) is subtracted when available to isolate arterial PTT (otherwise reported explicitly as a PAT proxy). Outlier beats are rejected against a running median, and readouts pause below 50% SQI or above 20% artifact rate. Uncalibrated PTT never fabricates mmHg; cuff-anchored pressure values remain forward model trend proxies valid within a 4-hour same-session window."
        classicalFormula="PTT = PAT - (R-AO)   |   PWV = L / PTT = sqrt(E * h / (2 * rho * r))"
        frontierTitle="Hydrodynamic Arterial Resonance"
        frontierBody="Arterial compliance sets the reflection timing of every systolic pressure wave. The dicrotic notch marks the returning reflected wave, so shifts in its position relative to the systolic foot track how vessel elasticity and 0.10 Hz vagal baroreflex feedback tune the arterial tree beat by beat."
        frontierCitation="Mukkamala et al. (2015) IEEE TBME - Cuffless BP Monitoring via PTT"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
