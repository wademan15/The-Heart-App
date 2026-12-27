import React, { useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FlaskConical,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Save,
  Square,
  Wind,
  X
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout, useLens } from '../../shared/DualLensCard';
import type { BerntsonAutonomicMetrics } from '../../../types';
import type { VagalGateState } from '../../../services/vagal_dynamicsDsp';
import {
  PRSA_HALF_WINDOW,
  PRSA_PROVISIONAL_ANCHORS,
  PRSA_SETTLED_ANCHORS,
  RSA_MIN_CYCLES_FOR_SLOPE,
  type LiveBrakeState,
  type PrsaCalibrationStage,
  type RsaSummary
} from '../vagalDynamicsAnalytics';
import { DRILL_CONFIGS, DRILL_ORDER, type DrillId, type GameMode } from './waveSurferEngine';
import type { IntuitiveRoundSummary } from './VagalIntuitiveBento';
import { CalmText } from '../../shared/CalmText';
import { useChartColors } from '../../../hooks/useChartColors';
import { fade } from '../../../services/chartColors';

const DURATION_OPTIONS = [
  { sec: 60, label: '1m' },
  { sec: 120, label: '2m' },
  { sec: 300, label: '5m' }
] as const;

const PROTOCOL_SHORT_LABELS: Record<DrillId, string> = {
  RESONANCE: 'Resonance',
  DEEP_DROP: 'Deep Brake',
  STEADY_GLIDE: 'Steady'
};

const formatSignedDelta = (delta: number, digits = 0, suffix = '') => {
  if (!Number.isFinite(delta) || Math.abs(delta) < Math.pow(10, -digits) * 0.5) return null;
  const sign = delta > 0 ? '+' : '-';
  return `${sign}${Math.abs(delta).toFixed(digits)}${suffix}`;
};

interface VagalEmpiricalBentoProps {
  beatsCount: number;
  liveBrake: LiveBrakeState;
  liveRmssd: number;
  baselineRmssd: number | null;
  dc: number;
  ac: number;
  anchors: number;
  prsaStage: PrsaCalibrationStage;
  prsaReady: boolean;
  rsa: RsaSummary;
  vagalEfficiency: number;
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  breathRateBpm: number;
  breathSource: 'PACER' | 'CHEST_ACC' | 'RSA' | 'NONE';
  isPacedBreathing: boolean;
  isLinkedPacerActive: boolean;
  lastZoneLockPct: number | null;
  gate: VagalGateState;
  artifactRate: number;
  elapsedSinceLastBeatMs: number;
  drillId: DrillId;
  targetCadenceBpm: number;
  customCadenceBpm: number | null;
  drillDurationSec: number;
  remainingSec: number;
  gameMode: GameMode;
  countdownSec: number;
  summary: IntuitiveRoundSummary | null;
  prevSummary: IntuitiveRoundSummary | null;
  chimesOn: boolean;
  savedToMemory: boolean;
  canSaveHardwareNow: boolean;
  audioNotice: string | null;
  isSimulating: boolean;
  isConnected?: boolean;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onDrawPrsa: (frame: CanvasDrawContext) => void;
  onDrawTachogram: (frame: CanvasDrawContext) => void;
  onSelectDrill: (id: DrillId) => void;
  onNudgeCadence: (delta: number) => void;
  onResetCadence: () => void;
  onSelectDuration: (sec: number) => void;
  onToggleLinkedPacer: () => void;
  onToggleChimes: () => void;
  onStartDrill: (id: DrillId) => void;
  onStopDrill: () => void;
  onSaveToMemory: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onDismissSummary: () => void;
  onDismissAudioNotice: () => void;
}

export const VagalEmpiricalBento: React.FC<VagalEmpiricalBentoProps> = ({
  beatsCount,
  liveBrake,
  liveRmssd,
  baselineRmssd,
  dc,
  ac,
  anchors,
  prsaStage,
  prsaReady,
  rsa,
  vagalEfficiency,
  bivariateAutonomic,
  breathRateBpm,
  breathSource,
  isPacedBreathing,
  isLinkedPacerActive,
  lastZoneLockPct,
  gate,
  artifactRate,
  elapsedSinceLastBeatMs,
  drillId,
  targetCadenceBpm,
  customCadenceBpm,
  drillDurationSec,
  remainingSec,
  gameMode,
  countdownSec,
  summary,
  prevSummary,
  chimesOn,
  savedToMemory,
  canSaveHardwareNow,
  audioNotice,
  isSimulating,
  isConnected,
  isDarkMode,
  isHidden,
  isPowered,
  onDrawPrsa,
  onDrawTachogram,
  onSelectDrill,
  onNudgeCadence,
  onResetCadence,
  onSelectDuration,
  onToggleLinkedPacer,
  onToggleChimes,
  onStartDrill,
  onStopDrill,
  onSaveToMemory,
  onExportCsv,
  onExportJson,
  onDismissSummary,
  onDismissAudioNotice
}) => {
  const { t } = useLens();
  const chart = useChartColors();
  const [methodsOpen, setMethodsOpen] = useState(false);

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const headingText = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const cardSurface = isDarkMode
    ? 'heart-bento-card border-slate-800/85'
    : 'heart-bento-card border-slate-200/95 shadow-xs';
  const canvasBox = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';

  const directProvenance = gate.liveProvenance;
  const satRatio = bivariateAutonomic?.ready ? bivariateAutonomic.vagalSaturationRatio : 0;
  const usePacedDcScale = isPacedBreathing || dc > 10;
  const dcScaleMax = usePacedDcScale ? Math.max(100, Math.ceil((Math.max(dc, 10) + 12) / 20) * 20) : 12;
  const dcMarkerPct = Math.max(1.5, Math.min(98.5, (Math.max(0, dc) / dcScaleMax) * 100));
  const calibPct = Math.max(0, Math.min(100, (anchors / PRSA_PROVISIONAL_ANCHORS) * 100));
  const hasPreliminaryDc = gate.hasFreshSignal && anchors >= 3 && Number.isFinite(dc) && dc > 0;
  const estPrsaSecLeft = Math.max(2, Math.round(Math.max(0, PRSA_PROVISIONAL_ANCHORS - anchors) * 2.1));

  const breathSourceLabel =
    breathSource === 'PACER'
      ? 'Unified Pacer'
      : breathSource === 'CHEST_ACC'
        ? isSimulating
          ? 'Sim Chest ACC'
          : 'Polar Chest ACC'
        : breathSource === 'RSA'
          ? t('Heart Wave', 'RSA Cycles', 'RSA Carrier')
          : 'Observing';

  const minsLeft = Math.floor(remainingSec / 60);
  const secsLeft = String(remainingSec % 60).padStart(2, '0');
  const elapsedPct =
    drillDurationSec > 0
      ? Math.max(0, Math.min(100, ((drillDurationSec - remainingSec) / drillDurationSec) * 100))
      : 0;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* Operational Status Banners (only rendered when triggered) */}
      {gate.signalNoisy && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="font-medium leading-snug break-words min-w-0">
            {t(
              'Signal noise detected - adjust strap gently.',
              'Signal quality gate active (>20% beat artifacts or contact drop) - PRSA anchor capture, baseline capture, and PR persistence paused.',
              'Ectopic/motion artifact rate exceeds 20% - PRSA anchors and ventral brake logging paused until clean sinus rhythm resumes.'
            )}
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {artifactRate > 0 ? `${Math.round(artifactRate * 100)}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {!gate.signalNoisy && gate.isSignalStale && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-slate-700 bg-slate-900/70 text-slate-300'
              : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span className="font-medium leading-snug break-words min-w-0">
            {t(
              'Heartbeat feed paused.',
              'RR interval feed stalled (>8 s without update) - live brake telemetry paused.',
              'Cardiac impulse stream stalled - holding phase manifold until packets resume.'
            )}
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {Math.round(elapsedSinceLastBeatMs / 1000)}s idle
          </span>
        </div>
      )}

      {audioNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
            isDarkMode
              ? 'border-amber-500/40 bg-amber-950/20 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <span>{audioNotice}</span>
          <button type="button" onClick={onDismissAudioNotice} className="text-[11px] hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {bivariateAutonomic?.ready && satRatio > 0.7 && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
            isDarkMode
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <strong>
            {t(
              `High Resting Calm Plateau (${Math.round(satRatio * 100)}%):`,
              `ACh Receptor Saturation Plateau (${Math.round(satRatio * 100)}%):`,
              `Sinoatrial Muscarinic Saturation (${Math.round(satRatio * 100)}%):`
            )}
          </strong>{' '}
          {t(
            'Very strong resting relaxation can flatten RMSSD.',
            'High tonic vagal tone compresses raw RMSSD; evaluate Kiviniemi V_index inside the linear 82%-92% RR window below.',
            'High tonic acetylcholine saturates sinoatrial M2 receptors; rely on unsaturated Kiviniemi V_index and PRSA DC below.'
          )}
        </div>
      )}

      {/* Row 1: Primary Scientific 2-Column Bento (Bauer PRSA + Clinical Tachogram) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,420px)_1fr] gap-3.5 min-w-0">
        {/* Left Bento Card: Bauer PRSA Instrument (Always Open) */}
        <div className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 min-w-0 ${cardSurface}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[11px]">
            <span className={`font-semibold ${headingText}`}>
              {t('Calming Brake Curve', 'Bauer PRSA · Phase-Rectified RR', 'Phase-Rectified Ventral DC / AC')}
            </span>
            <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
              <CalmText>
                {prsaStage === 'CALIBRATING'
                  ? `${anchors}/${PRSA_PROVISIONAL_ANCHORS} anchors (~${estPrsaSecLeft}s)`
                  : `${anchors} anchors · ${prsaStage.toLowerCase()}`}
              </CalmText>
            </span>
          </div>

          <div className={`w-full h-[184px] sm:h-[198px] rounded-xl border overflow-hidden ${canvasBox}`}>
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={onDrawPrsa}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Bauer PRSA deceleration and acceleration capacity curves"
            />
          </div>

          <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono tabular-nums ${subtle}`}>
            <div className="flex items-center gap-3">
              <span style={{ color: chart.heartText }}>
                -- DC {prsaReady ? `${dc.toFixed(1)} ms` : hasPreliminaryDc ? `~${dc.toFixed(1)} ms` : '--'}
              </span>
              <span style={{ color: chart.heartSoftText }}>
                - - AC {prsaReady ? `${ac.toFixed(1)} ms` : '--'}
              </span>
            </div>
            <span>t = 0 (+/-{PRSA_HALF_WINDOW}b)</span>
          </div>

          {/* Context-Aware Bauer Resting vs Paced Calibration Gauge */}
          <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-500/15">
            <div className={`flex flex-wrap items-baseline justify-between gap-2 text-[10px] ${subtle}`}>
              <span>
                {usePacedDcScale
                  ? t(
                      `Paced Scale (0-${dcScaleMax} ms)`,
                      `Paced DC Scale (0-${dcScaleMax} ms)`,
                      `Paced Cholinergic Scale (0-${dcScaleMax} ms)`
                    )
                  : t(
                      'Resting Ref (0-12 ms)',
                      'Bauer 2006 Resting (0-12 ms)',
                      'Bauer Resting Thresholds (0-12 ms)'
                    )}
              </span>
              <span className={`${prsaReady || hasPreliminaryDc ? 'font-mono tabular-nums' : ''} font-semibold ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {prsaReady ? `${dc.toFixed(1)} ms` : hasPreliminaryDc ? `est. ${dc.toFixed(1)} ms` : 'Calibrating'}
              </span>
            </div>

            <div className="relative py-1">
              <div className={`relative h-2 rounded-full overflow-hidden flex ${isDarkMode ? 'bg-slate-900/90' : 'bg-slate-200/80'}`}>
                {usePacedDcScale ? (
                  <>
                    <div style={{ width: `${(4.5 / dcScaleMax) * 100}%`, background: fade(chart.attention, 0.42) }} />
                    <div style={{ width: `${(20.5 / dcScaleMax) * 100}%`, background: fade(chart.heartSoft, 0.42) }} />
                    <div style={{ width: `${(35 / dcScaleMax) * 100}%`, background: fade(chart.breath, 0.36) }} />
                    <div style={{ flex: 1, background: fade(chart.heart, 0.44) }} />
                  </>
                ) : (
                  <>
                    <div style={{ width: `${(2.5 / 12) * 100}%`, background: fade(chart.attention, 0.45) }} />
                    <div style={{ width: `${(2.0 / 12) * 100}%`, background: fade(chart.heartSoft, 0.45) }} />
                    <div style={{ flex: 1, background: fade(chart.heart, 0.42) }} />
                  </>
                )}

                {!prsaReady && (
                  <div
                    className="absolute bottom-0 left-0 h-[2px] bg-teal-400/90 transition-[width] duration-300"
                    style={{ width: `${calibPct}%` }}
                  />
                )}
              </div>

              {(prsaReady || hasPreliminaryDc) && (
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none"
                  style={{
                    left: `${dcMarkerPct}%`,
                    transition: 'left 450ms cubic-bezier(0.16, 1, 0.3, 1)'
                  }}
                >
                  <div
                    className={`h-3.5 w-3.5 rounded-full border-2 shadow-xs ${
                      prsaReady
                        ? isDarkMode
                          ? 'bg-teal-300 border-slate-950'
                          : 'bg-teal-600 border-white'
                        : isDarkMode
                          ? 'bg-slate-300 border-slate-950'
                          : 'bg-slate-600 border-white'
                    }`}
                  />
                </div>
              )}
            </div>

            {usePacedDcScale ? (
              <div className={`flex flex-wrap justify-between gap-2 text-[10px] font-mono tabular-nums ${subtle}`}>
                <span>4.5 rest</span>
                <span>25 mod</span>
                <span>60 strong</span>
                <span>{dcScaleMax} ms</span>
              </div>
            ) : (
              <div className={`flex flex-wrap justify-between gap-2 text-[10px] font-mono tabular-nums ${subtle}`}>
                <span>0-2.5 low</span>
                <span>2.5-4.5 mod</span>
                <span>4.5-12 healthy</span>
              </div>
            )}
          </div>
        </div>

        {/* Right Bento Card: Clinical Beat-to-Beat RR / BPM Tachogram */}
        <div className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 min-w-0 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <span className={`font-semibold ${headingText}`}>
                {t('Heart Rate Wave', 'Beat-to-Beat Tachogram & RSA', 'Sinoatrial RR Tachogram & Carrier')}
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                    : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                {breathSourceLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums shrink-0">
              <span className={isDarkMode ? 'text-sky-300 font-semibold' : 'text-sky-700 font-semibold'}>
                <CalmText>
                  {breathRateBpm > 0 ? `${breathRateBpm.toFixed(1)} br/m` : `Target ${targetCadenceBpm.toFixed(1)} br/m`}
                </CalmText>
              </span>
              <span className={subtle}>·</span>
              <span className={isDarkMode ? 'text-teal-300 font-semibold' : 'text-teal-700 font-semibold'}>
                <CalmText>
                  {gate.hasFreshSignal && beatsCount >= 8 ? `${liveBrake.smoothnessPct}% smooth` : 'Warming up'}
                </CalmText>
              </span>
              {lastZoneLockPct !== null && isLinkedPacerActive && (
                <>
                  <span className={subtle}>·</span>
                  <span className={isDarkMode ? 'text-sky-300' : 'text-sky-700'}>{lastZoneLockPct}% lock</span>
                </>
              )}
            </div>
          </div>

          <div className={`w-full h-[240px] sm:h-[264px] rounded-xl border overflow-hidden ${canvasBox}`}>
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={onDrawTachogram}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Beat-to-beat heart rate and RR interval tachogram with RSA deceleration windows"
            />
          </div>

          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] ${subtle}`}>
            <span className="font-mono tabular-nums">
              <CalmText>
                {`Now ${gate.hasFreshSignal && liveBrake.currentHr > 0 ? `${Math.round(liveBrake.currentHr)} bpm` : '--'}${
                  gate.hasFreshSignal && liveBrake.brakeDropBpm > 0
                    ? ` · Mean RSA -${liveBrake.brakeDropBpm.toFixed(1)} bpm`
                    : ''
                }`}
              </CalmText>
            </span>
            <span>
              {isLinkedPacerActive ? 'Shaded bands = unified pacer exhale window' : 'Unpaced spontaneous respiration'}
            </span>
          </div>
        </div>
      </div>

      {/* Row 2: 8-Metric Autonomic Telemetry Bento Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
        <MetricReadout
          label={t('Calming Brake Power', 'Decel Capacity (DC)', 'Ventral DC (Bauer)')}
          value={prsaReady ? dc.toFixed(1) : '--'}
          unit="ms"
          sublabel={prsaReady ? `${anchors} anchors · ${prsaStage.toLowerCase()}` : `needs ${PRSA_PROVISIONAL_ANCHORS} anchors`}
          provenance={directProvenance}
          accentColor={chart.heartText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={t('Speed-Up Pull', 'Accel Capacity (AC)', 'Sympathetic AC')}
          value={prsaReady ? ac.toFixed(1) : '--'}
          unit="ms"
          sublabel={t('heart speed-up pull (< 0)', 'sympathetic pull (normally < 0)', 'acceleratory capacity (< 0)')}
          provenance={directProvenance}
          accentColor={chart.heartSoftText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={t('Calm Reserve', 'Calm Reserve (RMSSD)', 'Vagal Capacitance')}
          value={liveRmssd > 0 ? liveRmssd.toFixed(0) : '--'}
          unit="ms"
          sublabel={
            baselineRmssd !== null && liveRmssd > 0
              ? `Start ${baselineRmssd} ms (${liveRmssd - baselineRmssd >= 0 ? '+' : '-'}${Math.abs(Math.round(liveRmssd - baselineRmssd))} ms)`
              : gate.isWarmingUp
                ? `warming up (${beatsCount}/15 beats)`
                : 'beat-to-beat flexibility'
          }
          provenance={directProvenance}
          accentColor={chart.heartText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={t('Breath Wave Size', 'RSA Amplitude', 'RSA Modulation Depth')}
          value={gate.hasFreshSignal && rsa.amplitudeMs > 0 ? rsa.amplitudeMs.toFixed(0) : '--'}
          unit="ms"
          sublabel={
            gate.hasFreshSignal && rsa.cycles.length > 0
              ? `-${liveBrake.brakeDropBpm.toFixed(1)} bpm · ${rsa.cycles.length} cycles`
              : 'awaiting first breath cycle'
          }
          provenance={directProvenance}
          accentColor={chart.breathText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={t('Relative Flexibility', 'Vagal Index', 'Normalized Vagal Gain')}
          value={gate.hasFreshSignal && beatsCount >= 10 && vagalEfficiency > 0 ? vagalEfficiency.toFixed(1) : '--'}
          unit="%"
          sublabel={t('calm reserve vs beat spacing', 'RMSSD / mean RR', 'CV-normalized vagal reserve')}
          provenance={directProvenance}
          accentColor={chart.heartSoftText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={t('Breath-Heart Sensitivity', 'RSA-RR Slope', 'Porges Vagal Efficiency')}
          value={gate.hasFreshSignal && rsa.couplingSlope !== null ? rsa.couplingSlope.toFixed(2) : '--'}
          unit="ms/ms"
          sublabel={
            gate.hasFreshSignal && rsa.couplingSlope !== null
              ? `R^2 ${(rsa.couplingR2 ?? 0).toFixed(2)} · ${rsa.cycles.length} breaths`
              : `needs ${RSA_MIN_CYCLES_FOR_SLOPE} breaths`
          }
          provenance="MODEL"
          accentColor={chart.breathText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={t('Linear Calm Reserve', 'Kiviniemi V_index', 'Unsaturated V_index')}
          value={gate.hasFreshSignal && bivariateAutonomic?.ready ? bivariateAutonomic.vIndex.toFixed(2) : '--'}
          unit="ln"
          sublabel={
            gate.hasFreshSignal && bivariateAutonomic?.ready
              ? `PLF ${bivariateAutonomic.plfHz.toFixed(3)} Hz · sat ${Math.round(satRatio * 100)}%`
              : 'calibrating · needs ~60 beats'
          }
          provenance="MODEL"
          accentColor={chart.heartText}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={t('Fast vs Slow Sway', 'Coumel & ATREC', 'Coumel r & ATREC')}
          value={gate.hasFreshSignal && bivariateAutonomic?.ready ? bivariateAutonomic.coumelHarmonyR.toFixed(2) : '--'}
          unit="r"
          sublabel={
            gate.hasFreshSignal && bivariateAutonomic?.ready
              ? `SO/LO ${bivariateAutonomic.atrecSoMs.toFixed(0)}/${bivariateAutonomic.atrecLoMs.toFixed(0)} ms · ${bivariateAutonomic.atrecRatio.toFixed(2)}`
              : 'calibrating · needs ~60 beats'
          }
          provenance="EXPLORATORY"
          accentColor={chart.heartSoftText}
          isDarkMode={isDarkMode}
        />
      </div>

      {/* Inline Scientific Protocol Summary (after completing 1m / 2m / 5m run) */}
      {gameMode === 'SUMMARY' && summary && (() => {
        const dropDelta = prevSummary ? formatSignedDelta(summary.meanDropBpm - prevSummary.meanDropBpm, 1, ' bpm') : null;
        const rmssdDelta = prevSummary ? formatSignedDelta(summary.meanRmssd - prevSummary.meanRmssd, 0, ' ms') : null;
        const smoothDelta = prevSummary ? formatSignedDelta(summary.meanSmoothness - prevSummary.meanSmoothness, 0, '%') : null;

        return (
          <div
            className={`rounded-2xl border p-4 flex flex-col gap-3 min-w-0 ${
              isDarkMode ? 'heart-bento-card border-teal-500/35' : 'bg-teal-50/75 border-teal-300'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold min-w-0">
                <span className={headingText}>{PROTOCOL_SHORT_LABELS[summary.drillId]} Protocol Complete</span>
                <span className={`text-xs font-normal ${subtle}`}>
                  · {summary.durationSec}s · ~{summary.approxBeats} beats
                </span>
                {summary.demoUnsaved && (
                  <span className={`text-[11px] font-normal ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                    · {isSimulating ? 'Simulated (not persisted)' : isConnected === false ? 'Disconnected (not persisted)' : 'SQI gated'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onStartDrill(summary.drillId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors"
                >
                  <RotateCcw size={12} />
                  <span>Run Again</span>
                </button>
                <button
                  type="button"
                  onClick={onSaveToMemory}
                  disabled={savedToMemory || !canSaveHardwareNow || summary.demoUnsaved}
                  title={
                    !canSaveHardwareNow || summary.demoUnsaved
                      ? 'Connect a live hardware sensor with clean SQI to save to Coherence Memory'
                      : 'Save protocol to Coherence Memory'
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                    isDarkMode ? 'border-slate-700 text-slate-200 hover:border-teal-500/50' : 'border-slate-300 text-slate-800'
                  }`}
                >
                  {savedToMemory ? <Check size={12} /> : <Save size={12} />}
                  <span>{savedToMemory ? 'Saved' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  onClick={onExportCsv}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs transition-colors ${
                    isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700'
                  }`}
                >
                  <Download size={12} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={onExportJson}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs transition-colors ${
                    isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700'
                  }`}
                >
                  <Download size={12} />
                  <span>JSON</span>
                </button>
                <button
                  type="button"
                  onClick={onDismissSummary}
                  aria-label="Close protocol summary"
                  className={`p-1 ${subtle}`}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-2 border-t border-slate-500/15">
              <div className="min-w-0">
                <span className={`block text-[11px] ${subtle}`}>Avg / Peak Drop</span>
                <span className={`font-mono tabular-nums ${headingText}`}>
                  -{summary.meanDropBpm.toFixed(1)} / -{summary.maxDropBpm.toFixed(1)} bpm
                </span>
                {dropDelta && <span className={`block text-[10px] font-mono tabular-nums ${subtle}`}>{dropDelta} vs last</span>}
              </div>
              <div className="min-w-0">
                <span className={`block text-[11px] ${subtle}`}>Protocol DC / AC</span>
                <span className={`font-mono tabular-nums ${headingText}`}>
                  {summary.meanDc !== null ? `${summary.meanDc.toFixed(1)}` : '--'} /{' '}
                  {summary.meanAc !== null ? `${summary.meanAc.toFixed(1)} ms` : '--'}
                </span>
              </div>
              <div className="min-w-0">
                <span className={`block text-[11px] ${subtle}`}>Mean RMSSD</span>
                <span className={`font-mono tabular-nums ${headingText}`}>{summary.meanRmssd > 0 ? `${summary.meanRmssd.toFixed(0)} ms` : '--'}</span>
                {rmssdDelta && <span className={`block text-[10px] font-mono tabular-nums ${subtle}`}>{rmssdDelta} vs last</span>}
              </div>
              <div className="min-w-0">
                <span className={`block text-[11px] ${subtle}`}>Mean RSA Depth</span>
                <span className={`font-mono tabular-nums ${headingText}`}>{summary.meanRsaMs > 0 ? `${summary.meanRsaMs.toFixed(0)} ms` : '--'}</span>
              </div>
              <div className="min-w-0">
                <span className={`block text-[11px] ${subtle}`}>Smoothness · Lock</span>
                <span className={`font-mono tabular-nums ${headingText}`}>
                  {summary.meanSmoothness.toFixed(0)}% ·{' '}
                  {summary.meanZoneLockPct !== null ? `${Math.round(summary.meanZoneLockPct)}%` : 'unpaced'}
                </span>
                {smoothDelta && <span className={`block text-[10px] font-mono tabular-nums ${subtle}`}>{smoothDelta} vs last</span>}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Shared Single Bottom Micro-Dock (Matches Intuitive Placement & Ergonomics) */}
      <div
        className={`rounded-2xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0 ${cardSurface}`}
      >
        <div
          role="tablist"
          aria-label="Select vagal brake protocol"
          className={`inline-flex flex-wrap items-center p-0.5 rounded-xl border ${
            isDarkMode ? 'heart-inner-well border-slate-800/90' : 'bg-slate-100 border-slate-200'
          }`}
        >
          {DRILL_ORDER.map(dId => {
            const active = drillId === dId;
            return (
              <button
                key={dId}
                type="button"
                role="tab"
                aria-selected={active}
                title={DRILL_CONFIGS[dId].shortDesc}
                onClick={() => onSelectDrill(dId)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? isDarkMode
                      ? 'bg-slate-800 text-teal-300'
                      : 'bg-white text-slate-900 shadow-xs'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {PROTOCOL_SHORT_LABELS[dId]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center rounded-xl border text-xs ${
              isDarkMode ? 'heart-inner-well border-slate-800/90 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <button
              type="button"
              onClick={() => onNudgeCadence(-0.5)}
              disabled={targetCadenceBpm <= 4.5}
              aria-label="Slower breathing pace"
              className="px-2.5 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
            >
              <Minus size={11} />
            </button>
            <button
              type="button"
              onClick={onResetCadence}
              title={customCadenceBpm !== null ? 'Click to reset to protocol default pace' : 'Target cadence'}
              className="px-1.5 text-[11px] whitespace-nowrap"
            >
              <span className="font-mono tabular-nums">{targetCadenceBpm.toFixed(1)}</span> <span className={subtle}>br/m</span>
            </button>
            <button
              type="button"
              onClick={() => onNudgeCadence(0.5)}
              disabled={targetCadenceBpm >= 7.5}
              aria-label="Faster breathing pace"
              className="px-2.5 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
            >
              <Plus size={11} />
            </button>
          </div>

          <div
            role="group"
            aria-label="Protocol duration"
            className={`inline-flex items-center p-0.5 rounded-xl border ${
              isDarkMode ? 'heart-inner-well border-slate-800/90' : 'bg-slate-100 border-slate-200'
            }`}
          >
            {DURATION_OPTIONS.map(opt => {
              const active = drillDurationSec === opt.sec;
              return (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => onSelectDuration(opt.sec)}
                  disabled={gameMode === 'PLAYING' || gameMode === 'COUNTDOWN'}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] rounded-lg transition-colors whitespace-nowrap disabled:opacity-45 ${
                    active
                      ? isDarkMode
                        ? 'bg-slate-800 text-teal-300'
                        : 'bg-white text-slate-900 shadow-xs'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={onToggleLinkedPacer}
            aria-pressed={isLinkedPacerActive}
            title={
              isLinkedPacerActive
                ? 'Stop unified Breath Pacer'
                : 'Engage unified Breath Pacer at target cadence for paced PRSA'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
              isLinkedPacerActive
                ? isDarkMode
                  ? 'bg-sky-500/15 border-sky-500/45 text-sky-200'
                  : 'bg-sky-50 border-sky-400 text-sky-800'
                : isDarkMode
                  ? 'heart-inner-well border-slate-800 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-900'
            }`}
          >
            <Wind size={12} />
            <span>{isLinkedPacerActive ? 'Pacer On' : 'Pacer'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleChimes}
            aria-pressed={chimesOn}
            title={chimesOn ? 'Mute key-locked exhale catch chimes' : 'Enable key-locked exhale catch chimes'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
              chimesOn
                ? isDarkMode
                  ? 'bg-teal-500/15 border-teal-500/45 text-teal-200'
                  : 'bg-teal-50 border-teal-400 text-teal-800'
                : isDarkMode
                  ? 'heart-inner-well border-slate-800 text-slate-400 hover:text-slate-200'
                  : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            {chimesOn ? <Bell size={12} /> : <BellOff size={12} />}
            <span>Chimes</span>
          </button>

          {gameMode === 'PLAYING' ? (
            <button
              type="button"
              onClick={onStopDrill}
              className={`relative overflow-hidden inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'border-teal-500/45 bg-slate-900 text-teal-200 hover:border-amber-400/60'
                  : 'border-teal-500 bg-white text-teal-900 hover:border-amber-500'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${
                  isDarkMode ? 'bg-teal-500/20' : 'bg-teal-500/15'
                }`}
                style={{ width: `${elapsedPct}%` }}
              />
              <Square size={11} fill="currentColor" className="relative z-10" />
              <span className="relative z-10">
                <span className="font-mono tabular-nums">{minsLeft}:{secsLeft}</span> · Finish
              </span>
            </button>
          ) : gameMode === 'COUNTDOWN' ? (
            <button
              type="button"
              onClick={onStopDrill}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                  : 'border-amber-400 bg-amber-50 text-amber-900'
              }`}
            >
              <X size={12} />
              <span>Cancel ({countdownSec}s)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStartDrill(drillId)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Play size={12} fill="currentColor" />
              <span>Start {Math.round(drillDurationSec / 60)}m</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Methods, Equations & Citations Footer */}
      <div
        className={`rounded-xl border transition-colors min-w-0 ${
          isDarkMode ? 'heart-bento-card border-slate-800/80' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <button
          type="button"
          onClick={() => setMethodsOpen(o => !o)}
          aria-expanded={methodsOpen}
          className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs rounded-xl transition-colors ${
            isDarkMode ? 'hover:bg-slate-800/30 text-slate-300' : 'hover:bg-slate-100/80 text-slate-700'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <FlaskConical size={13} className={isDarkMode ? 'text-teal-400' : 'text-teal-700'} />
            <span>Methods, Equations & Citations (Bauer PRSA · Kiviniemi V_index · Coumel · ATREC)</span>
          </span>
          <span className={`inline-flex items-center gap-1 text-[11px] ${subtle}`}>
            <span>{methodsOpen ? 'Hide' : 'Show'}</span>
            {methodsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        {methodsOpen && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-500/15">
            <DualLensPanel
              laymanTitle="Testing Your Body's Built-In Calming Brake Pedal"
              laymanBody="Your vagus nerve acts like a fast, gentle brake pedal that slows your heart down on every exhale so you do not stay stuck in fight-or-flight. Starting a paced protocol or toggling the Pacer guides each exhale slow-down smoothly onto your live cardiac wave."
              laymanTakeaway="Smooth, slightly longer exhales create deeper deceleration waves and higher Calm Reserve."
              classicalTitle="Bauer PRSA, Kiviniemi V_index, Coumel Harmony & ATREC"
              classicalBody="PRSA separates vagal deceleration (DC) from sympathetic acceleration (AC). Provisional estimates unlock at 20 deceleration anchors (~45 s) and settle at 60+ anchors. Bauer's 2.5 / 4.5 ms clinical thresholds were calibrated on 24-hour resting Holter recordings; slow paced breathing (<9 br/min) elevates DC well above 10 ms. At very high resting vagal tone, sinoatrial ACh receptors saturate and flatten raw RMSSD, so Kiviniemi's V_index evaluates vagal modulation inside the linear 82%-92% RR regime."
              classicalFormula="DC = [X(0)+X(1)-X(-1)-X(-2)]/4 · V_index = ln(HF_linear_window) · ATREC SO(2-4b) vs LO(8-15b)"
              frontierTitle="Cholinergic Anti-Inflammatory Reflex & Ventral Damping Gate"
              frontierBody="Efferent vagus fibers modulate both the sinoatrial node and splenic alpha-7 nAChR macrophage receptors (Tracey's Cholinergic Anti-Inflammatory Reflex), dampening systemic cytokine cascades. Clean exhale deceleration and unsaturated V_index reflect an agile ventral vagal brake."
              frontierCitation="Bauer et al. (2006) Lancet · Kiviniemi et al. (2004) · Coumel (1995) · Tracey (2002) Nature"
              isDarkMode={isDarkMode}
            />
          </div>
        )}
      </div>
    </div>
  );
};
