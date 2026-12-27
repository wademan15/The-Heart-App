import React from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Pause,
  Play,
  Square,
  Target,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricProvenance, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import {
  SPARK_MIN_BEATS,
  type SparkGateState,
  type WeisslerContractility
} from '../../../services/sparkDsp';
import type { PepBaseline } from './sparkPepEngine';
import { useChartColors } from '../../../hooks/useChartColors';

export type SparkViewMode = 'ENSEMBLE' | 'LIVE';
export type SparkEnsembleN = 8 | 12 | 16;

export interface SparkEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  gate: SparkGateState;
  sqiReasonTitle: string;
  effectiveArtifactPct: number;
  statusNotice: { text: string; tone: 'cyan' | 'amber' } | null;
  onDismissStatusNotice: () => void;
  view: SparkViewMode;
  onChangeView: (v: SparkViewMode) => void;
  ensembleN: SparkEnsembleN;
  onChangeEnsembleN: (n: SparkEnsembleN) => void;
  beatCueActive: boolean;
  onToggleBeatCue: () => void;
  onHearSparkThud: () => void;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  effectiveRespBpm: number | null;
  driveLabel: string;
  driveColor: string;
  hasPacerControl: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  onStopLinkedPacer: () => void;
  onStartCalmBreath: () => void;
  redrawKeyEnsemble: string;
  redrawKeyLive: string;
  redrawKeyTrend: string;
  onDrawEnsemble: (frame: CanvasDrawContext) => void;
  onDrawLive: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onEnsembleMouseMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onEnsembleMouseLeave: () => void;
  onTrendMouseMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onTrendMouseLeave: () => void;
  pepDisplay: string | number;
  directProv: MetricProvenance;
  cycleProv: MetricProvenance;
  modelProv: MetricProvenance;
  zScore: number | null;
  activeBaseline: PepBaseline | null;
  hardwareBaseline: PepBaseline | null;
  demoBaseline: PepBaseline | null;
  slope: number | null;
  calibActive: boolean;
  calibRemainingSec: number;
  onToggleCalibration: () => void;
  onClearBaseline: () => void;
  logged: boolean;
  onLogToMemory: () => void;
  weissler: WeisslerContractility;
  palette: { amber: string; teal: string; slate: string };
}

export const SparkEmpiricalBento: React.FC<SparkEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  gate,
  sqiReasonTitle,
  effectiveArtifactPct,
  statusNotice,
  onDismissStatusNotice,
  view,
  onChangeView,
  ensembleN,
  onChangeEnsembleN,
  beatCueActive,
  onToggleBeatCue,
  onHearSparkThud,
  isFrozen,
  onToggleFreeze,
  effectiveRespBpm,
  driveLabel,
  driveColor,
  hasPacerControl,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  onStopLinkedPacer,
  onStartCalmBreath,
  redrawKeyEnsemble,
  redrawKeyLive,
  redrawKeyTrend,
  onDrawEnsemble,
  onDrawLive,
  onDrawTrend,
  onEnsembleMouseMove,
  onEnsembleMouseLeave,
  onTrendMouseMove,
  onTrendMouseLeave,
  pepDisplay,
  directProv,
  cycleProv,
  modelProv,
  zScore,
  activeBaseline,
  hardwareBaseline,
  demoBaseline,
  slope,
  calibActive,
  calibRemainingSec,
  onToggleCalibration,
  onClearBaseline,
  logged,
  onLogToMemory,
  weissler
}) => {
  const chart = useChartColors();
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const subtleCardBg = isDarkMode
    ? 'bg-slate-950/55 border-slate-800/80 text-slate-300'
    : 'bg-slate-50 border-slate-200 text-slate-700';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {gate.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-start justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 leading-snug break-words">
              <div className="font-semibold">{sqiReasonTitle}</div>
              <div className="mt-0.5 opacity-90">
                PEP readouts, 5-minute trend updates, baseline calibration, and persistence are suspended until signal quality recovers.
              </div>
            </div>
          </div>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {effectiveArtifactPct > 0 ? `${effectiveArtifactPct}% artifact` : `Q ${gate.quality}%`}
          </span>
        </div>
      )}

      {gate.isStale && !gate.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-slate-700 bg-slate-900/75 text-slate-300'
              : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span className="leading-snug break-words min-w-0">
            ECG + ACC stream stalled (&gt; 5 s without fresh beats) — calibration and persistence paused.
          </span>
          <span className="text-[10px] shrink-0">Stale</span>
        </div>
      )}

      {gate.phase === 'UNAVAILABLE' &&
        (gate.sourceMode === 'BLE_HRM_RR_ONLY' ||
          gate.sourceMode === 'ECG_ONLY' ||
          gate.sourceMode === 'ACC_ONLY') && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-cyan-500/35 bg-cyan-950/20 text-cyan-200'
                : 'border-cyan-300 bg-cyan-50 text-cyan-900'
            }`}
          >
            <span className="leading-snug break-words min-w-[min(210px,100%)] flex-1">
              {gate.sourceMode === 'BLE_HRM_RR_ONLY'
                ? `${gate.deviceName} (BLE HRM RR-only): PEP requires synchronized raw ECG + 200 Hz chest ACC (Polar H10 PMD). No placeholder or BLE-clock estimate is substituted.`
                : gate.sourceMode === 'ECG_ONLY'
                  ? 'Raw ECG is streaming without chest ACC/SCG. PEP stays unavailable until SCG aortic opening is present.'
                  : 'Chest ACC is streaming without raw ECG. PEP stays unavailable until ECG Q-onset is present.'}
            </span>
            <span className="text-[10px] shrink-0 uppercase">PEP Gated</span>
          </div>
        )}

      {statusNotice && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            statusNotice.tone === 'amber'
              ? isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
              : isDarkMode
                ? 'border-cyan-500/35 bg-cyan-950/20 text-cyan-200'
                : 'border-cyan-300 bg-cyan-50 text-cyan-900'
          }`}
        >
          <span className="leading-snug break-words min-w-0">{statusNotice.text}</span>
          <button
            type="button"
            onClick={onDismissStatusNotice}
            className="text-[10px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <>
            <ActionSegmentedControl<SparkViewMode>
              ariaLabel="Spark-Thud view"
              options={[
                { value: 'ENSEMBLE', label: 'Ensemble' },
                { value: 'LIVE', label: 'Live scope' }
              ]}
              value={view}
              onChange={onChangeView}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionSegmentedControl<SparkEnsembleN>
              ariaLabel="Beats averaged"
              options={[
                { value: 8, label: '8' },
                { value: 12, label: '12' },
                { value: 16, label: '16' }
              ]}
              value={ensembleN}
              onChange={onChangeEnsembleN}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </>
        }
        right={
          <>
            <ActionToggleButton
              active={beatCueActive}
              onClick={onToggleBeatCue}
              icon={beatCueActive ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              label={beatCueActive ? 'Beat cue on' : 'Beat cue off'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title="Opt-in stereo spark-to-thud pair on each clean beat (off by default; respects master mute)"
            />
            <ActionToggleButton
              onClick={onHearSparkThud}
              icon={<Volume2 className="w-3.5 h-3.5" />}
              label={gate.pepAvailable && gate.pepMs !== null ? `Hear ${Math.round(gate.pepMs)}ms` : 'Preview 95ms'}
              accent="amber"
              isDarkMode={isDarkMode}
              title={
                gate.pepAvailable
                  ? 'Audition your measured Q-to-AO delay once'
                  : 'Audition a reference 95 ms example interval (live PEP unavailable)'
              }
            />
            <ActionToggleButton
              active={isFrozen}
              onClick={onToggleFreeze}
              icon={isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={isFrozen ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className={`text-[11px] leading-snug break-words min-w-0 ${mutedText}`}>
          {gate.isRealHardware
            ? `Polar H10 PMD · ECG ${gate.ecgSampleRateHz || 130} Hz + ACC ${gate.accSampleRateHz || 200} Hz${
                gate.hwClockLocked ? ' · hwT locked' : ''
              }`
            : gate.isSimulating && gate.hasBothRawStreams
              ? `Simulated ECG + SCG model · ${gate.beatsUsed} beats · persistence locked`
              : `${gate.deviceName} · ${driveLabel}`}
          {effectiveRespBpm !== null && (
            <span className="ml-2 font-mono tabular-nums">· Resp {effectiveRespBpm.toFixed(1)}/min</span>
          )}
        </div>

        {hasPacerControl && (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {linkedPacerRunning ? (
              <>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-md border ${
                    isDarkMode
                      ? 'border-teal-500/35 bg-teal-950/25 text-teal-300'
                      : 'border-teal-400 bg-teal-50 text-teal-800'
                  }`}
                >
                  Pacer
                  {linkedPhaseLabel ? ` · ${linkedPhaseLabel}` : ''}
                  {linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''}
                </span>
                <ActionToggleButton
                  active
                  onClick={onStopLinkedPacer}
                  icon={<Square className="w-3 h-3" />}
                  label="Stop Pacer"
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              </>
            ) : (
              <ActionToggleButton
                onClick={onStartCalmBreath}
                icon={<Wind className="w-3.5 h-3.5" />}
                label="Pace 6.0/min"
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Link to the unified Breath Pacer at 6.0 breaths/min (42/58 exhale bias) to probe sympathetic PEP lengthening"
              />
            )}
          </div>
        )}
      </div>

      <div
        className={`w-full h-56 rounded-xl border overflow-hidden ${
          isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
        }`}
        onMouseMove={onEnsembleMouseMove}
        onMouseLeave={onEnsembleMouseLeave}
      >
        {view === 'ENSEMBLE' ? (
          <CanvasStage
            themed
            mode={isFrozen ? 'ondemand' : 'continuous'}
            maxFps={60}
            redrawKey={redrawKeyEnsemble}
            onDraw={onDrawEnsemble}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Beat-locked averaged ECG and zero-phase bandpassed SCG with Q-onset and aortic-opening markers"
          />
        ) : (
          <CanvasStage
            themed
            mode={isFrozen ? 'ondemand' : 'continuous'}
            maxFps={60}
            redrawKey={redrawKeyLive}
            onDraw={onDrawLive}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Live 60 fps ECG and seismocardiogram Z-axis wipe oscilloscope"
          />
        )}
      </div>

      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
        <MetricReadout
          label="PEP (Q-to-AO)"
          value={pepDisplay}
          unit="ms"
          provenance={directProv}
          tooltip={
            gate.isRealHardware
              ? 'Measured directly from beat-locked Polar H10 ECG Q-onset to SCG Z aortic opening.'
              : 'Model / simulator telemetry or unavailable stream; real Polar H10 ECG + ACC required for MEASURED provenance.'
          }
          sublabel={
            gate.phase === 'UNAVAILABLE'
              ? 'Dual ECG + ACC required'
              : gate.phase === 'SQI_GATED'
                ? 'Paused by SQI gate'
                : gate.phase === 'STALE'
                  ? 'Stream stale'
                  : gate.phase === 'WARMUP'
                    ? `Warmup ${gate.warmupBeats}/${SPARK_MIN_BEATS} beats`
                    : gate.isSimulating
                      ? 'Simulator Q-onset to AO'
                      : 'Q-onset to aortic opening'
          }
          accentColor={driveColor}
          isDarkMode={isDarkMode}
        />

        <MetricReadout
          label={
            zScore !== null
              ? gate.isSimulating
                ? 'vs. Demo Ref (z)'
                : 'vs. Rest (z)'
              : 'R-to-AO'
          }
          value={
            zScore !== null
              ? `${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}`
              : gate.rAoMs !== null
                ? Math.round(gate.rAoMs)
                : '--'
          }
          unit={zScore === null && gate.rAoMs !== null ? 'ms' : undefined}
          provenance={directProv}
          sublabel={
            activeBaseline
              ? `${gate.isSimulating ? 'Demo' : 'Rest'} ${Math.round(activeBaseline.mean)} +/- ${Math.round(activeBaseline.sd)} ms`
              : 'Reads ~20-40 ms below Q-to-AO PEP'
          }
          accentColor={driveColor}
          isDarkMode={isDarkMode}
        />

        <MetricReadout
          label="PEP / RR"
          value={gate.pepRrPct !== null ? gate.pepRrPct.toFixed(1) : '--'}
          unit="%"
          provenance={cycleProv}
          sublabel={gate.meanRrMs > 0 ? `Mean RR ${Math.round(gate.meanRrMs)} ms` : 'Awaiting beat window'}
          isDarkMode={isDarkMode}
        />

        <MetricReadout
          label="Ensemble quality"
          value={gate.hasBothRawStreams && gate.beatsUsed > 0 ? gate.quality : '--'}
          unit="%"
          provenance={directProv}
          sublabel={
            gate.hasBothRawStreams
              ? `${gate.beatsUsed} beats${gate.rejectedRecent > 0 ? ` · ${gate.rejectedRecent} skipped` : ''}`
              : 'No active ensemble'
          }
          accentColor={
            gate.sqiGated
              ? chart.attentionText
              : gate.quality >= 70
                ? chart.heartText
                : gate.quality >= 50
                  ? chart.attentionText
                  : chart.muted
          }
          isDarkMode={isDarkMode}
        />
      </div>

      <div className="flex flex-col gap-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className={`text-[11px] font-medium leading-snug break-words min-w-0 ${mutedText}`}>
            PEP trend · rolling median
            {slope !== null && (
              <span className="ml-2 tabular-nums font-mono" style={{ color: chart.muted }}>
                · {slope >= 0 ? '+' : ''}
                {slope.toFixed(1)} ms/min
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <ActionToggleButton
              active={calibActive}
              onClick={onToggleCalibration}
              icon={<Target className="w-3.5 h-3.5" />}
              label={
                calibActive
                  ? `Calibrating ${calibRemainingSec}s · Cancel`
                  : gate.isSimulating
                    ? demoBaseline
                      ? 'Recalibrate demo ref'
                      : 'Demo ref (60s, unsaved)'
                    : hardwareBaseline
                      ? 'Recalibrate rest'
                      : 'Calibrate rest (60s)'
              }
              accent="cyan"
              isDarkMode={isDarkMode}
              disabled={!calibActive && !gate.canCalibrate}
            />

            {activeBaseline && !calibActive && (
              <ActionToggleButton
                onClick={onClearBaseline}
                label={gate.isSimulating ? 'Clear demo ref' : 'Clear baseline'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            )}

            <ActionToggleButton
              onClick={onLogToMemory}
              icon={logged ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
              label={logged ? 'Saved' : gate.isSimulating ? 'Demo (not saved)' : 'Log to Memory'}
              accent="cyan"
              isDarkMode={isDarkMode}
              disabled={!gate.canLogToMemory}
            />
          </div>
        </div>

        <div
          className={`w-full h-20 rounded-lg border overflow-hidden ${
            isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
          }`}
          onMouseMove={onTrendMouseMove}
          onMouseLeave={onTrendMouseLeave}
        >
          <CanvasStage
            themed
            mode={isFrozen ? 'ondemand' : 'continuous'}
            maxFps={60}
            redrawKey={redrawKeyTrend}
            onDraw={onDrawTrend}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Five-minute PEP trend with resting baseline corridor"
          />
        </div>
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border px-3 py-2 text-xs min-w-0 ${subtleCardBg}`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
          <span className={`text-[10px] uppercase tracking-wider font-semibold ${mutedText}`}>
            Systolic Contractility Index
          </span>
          <span
            className={`inline-flex items-center gap-1 text-[10px] uppercase tracking-wider ${
              isDarkMode ? 'text-cyan-400/90' : 'text-cyan-700'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 opacity-85" aria-hidden="true" />
            {modelProv}
          </span>
          <span className={`font-mono tabular-nums leading-snug break-words ${mutedText}`}>
            PEP {gate.pepAvailable && gate.pepMs !== null ? `${Math.round(gate.pepMs)} ms` : '--'} · Est. LVET (Weissler){' '}
            {weissler.lvetEstMs !== null ? `${Math.round(weissler.lvetEstMs)} ms` : '--'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
          <span className={`text-[10px] uppercase ${mutedText}`}>PEP / Est. LVET</span>
          <span
            className={`font-mono tabular-nums font-semibold ${
              weissler.pepLvetRatio === null
                ? mutedText
                : weissler.state === 'PROLONGED'
                  ? isDarkMode
                    ? 'text-amber-400'
                    : 'text-amber-700'
                  : isDarkMode
                    ? 'text-teal-400'
                    : 'text-teal-700'
            }`}
          >
            {weissler.pepLvetRatio !== null ? weissler.pepLvetRatio.toFixed(2) : '--'}
          </span>
          <span className={`text-[10px] ${mutedText}`}>(HR-regressed LVET · ref 0.28-0.40)</span>
        </div>
      </div>

      <DualLensPanel
        laymanTitle="The split-second gap between spark and thud"
        laymanBody="Each beat starts with an electrical 'go' signal (the spark). A moment later the aortic valve snaps open and blood launches out (the thud). Adrenaline shortens that gap; calm lengthens it. We average clean heartbeats from both the electrical and chest-motion signals so one wobble cannot fool the reading."
        laymanTakeaway="Calibrate once while relaxed on a real Polar H10 chest strap, then watch whether slow exhales lengthen your gap relative to your own normal."
        classicalTitle="Pre-Ejection Period (Sympathetic Inotropy)"
        classicalBody="R-peaks are detected on raw ECG and aligned with thoracic SCG Z-axis epochs (-120 to +420 ms) on a 2 ms grid using the Polar H10 shared onboard crystal clock when available. Ectopic (delta RR > 25%) and motion-corrupted beats are rejected, then remaining beats are ensemble-averaged and zero-phase 5-35 Hz Butterworth bandpassed. Q-onset is found via slope-threshold walk-back before R; aortic opening (AO) is the dominant systolic SCG peak 40-210 ms after R. PEP is strictly gated whenever either raw stream is missing or SQI fails-never substituted with a 50 ms fallback."
        classicalFormula="PEP = t(SCG_AO) - t(ECG_Q-onset)   ·   R-to-AO approx PEP - QR   ·   Est. LVET = 413 - 1.7*HR   [typical rest PEP: 80-120 ms]"
        frontierTitle="Electromechanical Transduction Bridge"
        frontierBody="The spark-to-thud interval measures the time required for myocardial depolarization to become helical ventricular torsion and chamber pressure exceeding aortic diastolic pressure. Normalized by cycle length (PEP/RR) and tracked alongside slow-exhale vagal pacing, it captures moment-to-moment excitation-contraction coupling without fabricating readings when mechanical or electrical channels drop."
        frontierCitation="Cacioppo et al. (1994) Psychophysiology; Inan et al. (2015) IEEE JBHI - SCG ensemble averaging; Weissler et al. (1968)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
