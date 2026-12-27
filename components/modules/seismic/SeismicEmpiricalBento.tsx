import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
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
  SEISMIC_LIVE_WINDOW_SEC,
  SEISMIC_MIN_WARMUP_BEATS,
  SEISMIC_STILLNESS_GATE,
  SEISMIC_VALVE_HI_HZ,
  SEISMIC_VALVE_LO_HZ,
  type ScgDetectionMode,
  type SeismicBaseline,
  type SeismicEvaluation,
  type SeismicOperationalState,
  type SeismicPersonalRecords,
  type SeismicProvenance,
  type SeismicRawSnapshot
} from '../../../services/seismicDsp';
import { BEAT_STANDS_OUT_SE, TYPICAL_QRS_LEAD_MS } from '../../../services/beatAverage';

export type SeismicGainZoom = 1 | 2 | 4;
export type SeismicViewMode = 'FOCUS' | 'LAB';

export interface SeismicNoticeBanner {
  title: string;
  detail: string;
  tone: 'amber' | 'cyan' | 'emerald';
}

export interface SeismicEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  viewMode: SeismicViewMode;
  onChangeViewMode: (vm: SeismicViewMode) => void;
  gainZoom: SeismicGainZoom;
  onChangeGainZoom: (z: SeismicGainZoom) => void;
  scgMode: ScgDetectionMode;
  onChangeScgMode: (m: ScgDetectionMode) => void;
  highlightValveBand: boolean;
  onToggleHighlightValveBand: () => void;
  isFrozen: boolean;
  onToggleFrozen: () => void;
  audioActive: boolean;
  isMasterMuted: boolean;
  onHearPreview: () => void;
  onToggleLiveAudio: () => void;
  sourceBadge: { label: string; tag: string; cls: string; dot: string };
  stateLabel: string;
  opState: SeismicOperationalState;
  streakSec: number;
  fmtDuration: (sec: number) => string;
  chestRespBpm?: number;
  linkedPacer: { running: boolean; phaseLabel: string; rateText: string };
  canControlPacer: boolean;
  onStopPacer?: () => void;
  onToggleBreathGuide: () => void;
  notice: SeismicNoticeBanner | null;
  provenance: SeismicProvenance;
  isConnected?: boolean;
  isSimulating?: boolean;
  epochRejected: boolean;
  effectiveSnap: SeismicRawSnapshot;
  evaluation: SeismicEvaluation;
  valvePct: number;
  showValveValue: boolean;
  showStillValue: boolean;
  showConsValue: boolean;
  fiducialsValid: boolean;
  accProv: MetricProvenance;
  fidProv: MetricProvenance;
  pepProv: MetricProvenance;
  hasEcgBuffer: boolean;
  L: Record<string, string>;
  onDrawLiveTrace: (frame: CanvasDrawContext) => void;
  onDrawSpectrogram: (frame: CanvasDrawContext) => void;
  onDrawEnsemble: (frame: CanvasDrawContext) => void;
  onDrawLabTrend: (frame: CanvasDrawContext) => void;
  onLiveHoverX: (x: number | null) => void;
  onEnsHoverX: (x: number | null) => void;
  historyVersion: number;
  records: SeismicPersonalRecords;
  activeBaseline: SeismicBaseline | null;
  sessionBaseline: SeismicBaseline | null;
  onCaptureBaseline: () => void;
  onExportCsv: () => void;
  onClearRecords: () => void;
}

export const SeismicEmpiricalBento: React.FC<SeismicEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  viewMode,
  onChangeViewMode,
  gainZoom,
  onChangeGainZoom,
  scgMode,
  onChangeScgMode,
  highlightValveBand,
  onToggleHighlightValveBand,
  isFrozen,
  onToggleFrozen,
  audioActive,
  isMasterMuted,
  onHearPreview,
  onToggleLiveAudio,
  sourceBadge,
  stateLabel,
  opState,
  streakSec,
  fmtDuration,
  chestRespBpm,
  linkedPacer,
  canControlPacer,
  onStopPacer,
  onToggleBreathGuide,
  notice,
  provenance,
  isConnected,
  isSimulating,
  epochRejected,
  effectiveSnap,
  evaluation,
  valvePct,
  showValveValue,
  showStillValue,
  showConsValue,
  fiducialsValid,
  accProv,
  fidProv,
  pepProv,
  hasEcgBuffer,
  L,
  onDrawLiveTrace,
  onDrawSpectrogram,
  onDrawEnsemble,
  onDrawLabTrend,
  onLiveHoverX,
  onEnsHoverX,
  historyVersion,
  records,
  activeBaseline,
  sessionBaseline,
  onCaptureBaseline,
  onExportCsv,
  onClearRecords
}) => {
  const cardSurface = isDarkMode
    ? 'bg-slate-950/60 border-slate-800/80 text-slate-200'
    : 'bg-white border-slate-200 text-slate-800';
  const canvasFrame = isDarkMode
    ? 'rounded-xl border border-slate-800/80 overflow-hidden bg-[#05080f]'
    : 'rounded-xl border border-slate-200 overflow-hidden bg-[#f8fafc]';
  const subText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const faintText = isDarkMode ? 'text-slate-500' : 'text-slate-500';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <ModuleActionStrip
        left={
          <>
            <ActionSegmentedControl<SeismicViewMode>
              ariaLabel="SCG view mode"
              options={[
                { value: 'FOCUS', label: 'Focus' },
                { value: 'LAB', label: 'Lab' }
              ]}
              value={viewMode}
              onChange={onChangeViewMode}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionSegmentedControl<SeismicGainZoom>
              ariaLabel="SCG display gain"
              options={[
                { value: 1, label: '1x' },
                { value: 2, label: '2x' },
                { value: 4, label: '4x' }
              ]}
              value={gainZoom}
              onChange={onChangeGainZoom}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionSegmentedControl<ScgDetectionMode>
              ariaLabel="SCG beat gating mode"
              options={[
                { value: 'TEMPLATE', label: 'Template' },
                { value: 'ECG_GATED', label: 'ECG-Gated' }
              ]}
              value={scgMode}
              onChange={onChangeScgMode}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </>
        }
        right={
          <>
            <ActionToggleButton
              active={highlightValveBand}
              onClick={onToggleHighlightValveBand}
              icon={<Sparkles className="w-3.5 h-3.5" />}
              label="Valve Band"
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              onClick={onHearPreview}
              icon={<Volume2 className="w-3.5 h-3.5" />}
              label="Hear S1/S2"
              accent="cyan"
              isDarkMode={isDarkMode}
              disabled={isMasterMuted}
              title={
                isMasterMuted
                  ? 'Global master mute is active'
                  : 'Audition two S1/S2 pairs using measured rate and AO-AC gap'
              }
            />
            <ActionToggleButton
              active={audioActive}
              onClick={onToggleLiveAudio}
              icon={isMasterMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
              label={
                isMasterMuted ? 'Master Muted' : audioActive ? 'Live S1/S2 On' : 'Live S1/S2'
              }
              accent="amber"
              isDarkMode={isDarkMode}
              title="Opt-in real-time acoustic S1/S2 monitor synced to detected beats"
            />
            <ActionToggleButton
              active={isFrozen}
              onClick={onToggleFrozen}
              icon={isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={isFrozen ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </>
        }
      />

      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] min-w-0 ${cardSurface}`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] ${sourceBadge.cls}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${sourceBadge.dot}`} aria-hidden="true" />
            <span className="break-words">{sourceBadge.label}</span>
            <span className="opacity-70 uppercase">({sourceBadge.tag})</span>
          </span>

          <span className={`font-mono text-[10px] ${subText}`}>{stateLabel}</span>

          {streakSec > 0 && (
            <span
              className={`font-mono text-[10px] tabular-nums ${
                isDarkMode ? 'text-emerald-300' : 'text-emerald-700'
              }`}
            >
              · Clean streak {fmtDuration(streakSec)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm >= 3 && chestRespBpm <= 30 && (
            <span className={`font-mono text-[10px] tabular-nums ${subText}`}>
              Chest Resp {chestRespBpm.toFixed(1)}/min
            </span>
          )}
          {linkedPacer.running && (
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-800'
              }`}
            >
              <Wind className="w-3 h-3 shrink-0" />
              <span>
                {linkedPacer.phaseLabel} · {linkedPacer.rateText}
              </span>
            </span>
          )}
          {canControlPacer && (
            <button
              type="button"
              onClick={onToggleBreathGuide}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                linkedPacer.running
                  ? isDarkMode
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                    : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : isDarkMode
                    ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-600'
                    : 'border-slate-300 bg-slate-50 text-slate-700 hover:text-slate-950 hover:border-slate-400'
              }`}
              title="Uses the single unified app Breath Pacer (never spawns a duplicate pacer)"
            >
              {linkedPacer.running ? (
                <>
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>{onStopPacer ? 'Stop Pacer' : 'Breath Studio'}</span>
                </>
              ) : (
                <>
                  <Wind className="w-3 h-3" />
                  <span>Guide 6.0/min Exhale</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-baseline justify-between gap-2 ${
            notice.tone === 'emerald'
              ? isDarkMode
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : notice.tone === 'cyan'
                ? isDarkMode
                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-900'
                : isDarkMode
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="min-w-0 break-words">
            <span className="font-semibold mr-1.5">{notice.title}:</span>
            <span>{notice.detail}</span>
          </div>
        </div>
      )}

      {(opState === 'WARMUP' ||
        (isConnected &&
          !isSimulating &&
          (opState === 'SQI_GATED' ||
            opState === 'MOTION_ARTIFACT' ||
            opState === 'LOW_RATE' ||
            opState === 'NO_CLEAR_BEAT'))) && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs flex flex-col gap-1.5 ${
            opState === 'WARMUP'
              ? isDarkMode
                ? 'border-sky-500/35 bg-sky-500/10 text-sky-200'
                : 'border-sky-300 bg-sky-50 text-sky-900'
              : opState === 'MOTION_ARTIFACT'
                ? isDarkMode
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
                : isDarkMode
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-semibold">{stateLabel}</span>
            <span className="opacity-85 break-words">
              {opState === 'SQI_GATED'
                ? `Artifact rate ${provenance.artifactPct}%${epochRejected ? ' (epoch rejected)' : ''}. Valve fiducials, streaks, and hardware record updates are paused.`
                : opState === 'MOTION_ARTIFACT'
                  ? `Motion RMS ${effectiveSnap.motionRmsMg.toFixed(0)} mG (stillness ${effectiveSnap.stillness}% < ${SEISMIC_STILLNESS_GATE}%). Fiducials suppressed.`
                  : opState === 'LOW_RATE'
                    ? `Measured ACC rate ${Math.round(effectiveSnap.fs)} Hz (Nyquist ${Math.round(effectiveSnap.nyquist)} Hz) < 100 Hz minimum for 15-45 Hz valve band.`
                    : opState === 'NO_CLEAR_BEAT'
                      ? `Nothing in the ${effectiveSnap.beats}-beat average clears ${BEAT_STANDS_OUT_SE} standard errors. Fiducials appear once a beat does.`
                      : `Collecting >= ${SEISMIC_MIN_WARMUP_BEATS} aligned cardiac cycles (${effectiveSnap.beats}/${SEISMIC_MIN_WARMUP_BEATS}) and initial STFT frames.`}
            </span>
          </div>
          {opState === 'WARMUP' && (
            <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-sky-200/80'}`}>
              <div
                className="h-full bg-sky-400 transition-all duration-300"
                style={{ width: `${Math.round(evaluation.warmupProgress * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}

      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-1.5 min-w-0">
          <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
            {L.liveTitle}
          </span>
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono ${faintText}`}>
            <span>{SEISMIC_LIVE_WINDOW_SEC.toFixed(1)}s window · {gainZoom}x</span>
            {highlightValveBand && effectiveSnap.bandSupported && (
              <span className={isDarkMode ? 'text-amber-300/90' : 'text-amber-700'}>
                Ribbon: 15-45 Hz envelope
              </span>
            )}
            {scgMode === 'ECG_GATED' && (
              <span className={isDarkMode ? 'text-sky-300/90' : 'text-sky-700'}>
                Dashed: ECG R-peaks
              </span>
            )}
          </div>
        </div>
        <div
          className={`w-full h-44 sm:h-48 ${canvasFrame}`}
          onMouseMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            onLiveHoverX(e.clientX - rect.left);
          }}
          onMouseLeave={() => onLiveHoverX(null)}
        >
          <CanvasStage
            mode={isFrozen ? 'ondemand' : 'continuous'}
            maxFps={60}
            redrawKey={`${effectiveSnap.version}-${gainZoom}-${highlightValveBand}-${scgMode}-${isFrozen}-${isDarkMode}-CLASSICAL`}
            onDraw={onDrawLiveTrace}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Live 60 fps dorso-ventral Z-axis seismocardiogram waveform with 15-45 Hz valve envelope"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 min-w-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1.5 min-w-0">
            <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
              {L.specTitle}
            </span>
            <span className={`text-[10px] font-mono ${isDarkMode ? 'text-amber-300/85' : 'text-amber-700'}`}>
              {effectiveSnap.bandSupported
                ? `${SEISMIC_VALVE_LO_HZ}-${Math.min(SEISMIC_VALVE_HI_HZ, Math.floor(effectiveSnap.nyquist))} Hz band`
                : effectiveSnap.fs > 0
                  ? `${Math.round(effectiveSnap.fs)} Hz ACC`
                  : '0-100 Hz'}
            </span>
          </div>
          <div className={`w-full h-44 ${canvasFrame}`}>
            <CanvasStage
              mode={isFrozen ? 'ondemand' : 'continuous'}
              maxFps={60}
              redrawKey={`${effectiveSnap.version}-${gainZoom}-${highlightValveBand}-${isFrozen}-${isDarkMode}-CLASSICAL`}
              onDraw={onDrawSpectrogram}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Z-axis seismocardiogram STFT spectrogram with live frequency power slice"
            />
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1.5 min-w-0">
            <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
              {L.ensTitle}
            </span>
            <span className={`text-[10px] font-mono ${faintText}`}>
              {effectiveSnap.detectionMode === 'ECG_GATED' && effectiveSnap.ecgGatedReady
                ? 'ECG R-locked AO'
                : 'Self-gated AO'}
            </span>
          </div>
          <div
            className={`w-full h-44 ${canvasFrame}`}
            onMouseMove={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              onEnsHoverX(e.clientX - rect.left);
            }}
            onMouseLeave={() => onEnsHoverX(null)}
          >
            <CanvasStage
              mode={isFrozen ? 'ondemand' : 'continuous'}
              maxFps={60}
              redrawKey={`${effectiveSnap.version}-${isDarkMode}-CLASSICAL-${opState}`}
              onDraw={onDrawEnsemble}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Beat-averaged zero-phase seismocardiogram ensemble with MC, AO and AC markers"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
        <MetricReadout
          label={L.valve}
          value={showValveValue ? `${valvePct}` : '--'}
          unit={showValveValue ? '%' : undefined}
          sublabel={L.valveSub}
          tooltip={L.valveTip}
          provenance={accProv}
          accentColor={isDarkMode ? '#fb923c' : '#ea580c'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={L.still}
          value={showStillValue ? effectiveSnap.stillness : '--'}
          unit={showStillValue ? '%' : undefined}
          sublabel={
            !showStillValue
              ? L.stillSub
              : `${L.stillSub}: ${effectiveSnap.motionRmsMg.toFixed(0)}`
          }
          tooltip={L.stillTip}
          provenance={accProv}
          accentColor={
            !showStillValue
              ? undefined
              : effectiveSnap.stillness < SEISMIC_STILLNESS_GATE
                ? isDarkMode
                  ? '#f87171'
                  : '#dc2626'
                : isDarkMode
                  ? '#34d399'
                  : '#059669'
          }
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={L.cons}
          value={showConsValue ? (effectiveSnap.consistency / 100).toFixed(2) : '--'}
          sublabel={showConsValue ? `${L.consSub} · Q ${evaluation.quality}` : L.consSub}
          tooltip={L.consTip}
          provenance={accProv}
          accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={L.ivct}
          value={fiducialsValid && effectiveSnap.ivctMs !== null ? effectiveSnap.ivctMs : '--'}
          unit={fiducialsValid && effectiveSnap.ivctMs !== null ? 'ms' : undefined}
          sublabel={L.ivctSub}
          tooltip={L.ivctTip}
          provenance={fidProv}
          accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={L.lvet}
          value={fiducialsValid && effectiveSnap.lvetMs !== null ? effectiveSnap.lvetMs : '--'}
          unit={fiducialsValid && effectiveSnap.lvetMs !== null ? 'ms' : undefined}
          sublabel={L.lvetSub}
          tooltip={L.lvetTip}
          provenance={fidProv}
          accentColor={isDarkMode ? '#f472b6' : '#db2777'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={L.bpm}
          value={effectiveSnap.bpm !== null && opState !== 'STALE' ? effectiveSnap.bpm : '--'}
          unit={effectiveSnap.bpm !== null && opState !== 'STALE' ? 'bpm' : undefined}
          sublabel={L.bpmSub}
          tooltip={L.bpmTip}
          provenance={accProv}
          isDarkMode={isDarkMode}
        />
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-mono tabular-nums min-w-0 ${cardSurface}`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className={`text-[10px] uppercase ${faintText}`}>
            {effectiveSnap.detectionMode === 'ECG_GATED'
              ? 'ECG-Gated SCG (R-Peak to AO)'
              : 'Template SCG (+34 ms Modeled EMD)'}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${
              pepProv === 'MEASURED'
                ? isDarkMode
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-emerald-100 text-emerald-800'
                : isDarkMode
                  ? 'bg-cyan-500/15 text-cyan-300'
                  : 'bg-cyan-100 text-cyan-800'
            }`}
          >
            {pepProv === 'MEASURED' ? 'Measured' : 'Model'}
          </span>
          <span className={subText}>
            {effectiveSnap.detectionMode === 'ECG_GATED' && !hasEcgBuffer ? (
              'Awaiting raw ECG stream for R-peak gating'
            ) : effectiveSnap.detectionMode === 'ECG_GATED' && !effectiveSnap.ecgGatedReady ? (
              'Acquiring ECG R-peaks for R-to-AO gating...'
            ) : (
              <>
                {effectiveSnap.detectionMode === 'ECG_GATED' ? 'R-AO' : 'Est. PEP'}{' '}
                {fiducialsValid && effectiveSnap.pepMs !== null
                  ? `${Math.round(effectiveSnap.pepMs)} ms`
                  : '--'}{' '}
                · LVET{' '}
                {fiducialsValid && effectiveSnap.lvetMs !== null
                  ? `${Math.round(effectiveSnap.lvetMs)} ms`
                  : '--'}
              </>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 sm:shrink-0">
          <span className={`text-[10px] uppercase ${faintText}`}>PEP/LVET Ratio</span>
          <span
            className={`font-semibold ${
              !fiducialsValid || effectiveSnap.pepLvetRatio === null
                ? faintText
                : effectiveSnap.pepLvetRatio <= 0.42
                  ? isDarkMode
                    ? 'text-emerald-400'
                    : 'text-emerald-700'
                  : isDarkMode
                    ? 'text-amber-400'
                    : 'text-amber-700'
            }`}
          >
            {fiducialsValid && effectiveSnap.pepLvetRatio !== null
              ? effectiveSnap.pepLvetRatio.toFixed(2)
              : '--'}
          </span>
          <span className={`text-[10px] ${faintText}`}>
            {effectiveSnap.detectionMode === 'ECG_GATED' ? `(PEP = R-AO + ${TYPICAL_QRS_LEAD_MS} ms, norm 0.28-0.40)` : '(norm 0.28-0.40)'}
          </span>
        </div>
      </div>

      {viewMode === 'LAB' && (
        <div className="flex flex-col gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 min-w-0">
              <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
                Rolling Valve-Band Clarity &amp; Stillness Trend
              </span>
              <div className={`flex flex-wrap items-center gap-3 text-[10px] font-mono ${faintText}`}>
                <span className={isDarkMode ? 'text-orange-400' : 'text-orange-600'}>Orange: VBR %</span>
                <span className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>Green: Stillness %</span>
              </div>
            </div>
            <div className={`w-full h-32 ${canvasFrame}`}>
              <CanvasStage
                mode="ondemand"
                redrawKey={`${historyVersion}-${isDarkMode}`}
                onDraw={onDrawLabTrend}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Rolling seismocardiogram valve clarity and stillness history"
              />
            </div>
          </div>

          <div className={`rounded-lg border p-3 flex flex-col gap-2.5 text-xs min-w-0 ${cardSurface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold">SCG Resting Baseline &amp; Hardware PRs</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                    provenance.canPersistRecords
                      ? isDarkMode
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-emerald-100 text-emerald-800'
                      : isDarkMode
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {provenance.canPersistRecords ? 'Polar H10 Storage Active' : 'Demo / Unverified - Storage Locked'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <ActionToggleButton
                  onClick={onCaptureBaseline}
                  icon={<Bookmark className="w-3.5 h-3.5" />}
                  label="Capture Baseline"
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  disabled={!fiducialsValid}
                />
                <ActionToggleButton
                  onClick={onExportCsv}
                  icon={<Download className="w-3.5 h-3.5" />}
                  label="Export CSV"
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
                {(records.bestValvePct > 0 || records.baseline || sessionBaseline) && (
                  <ActionToggleButton
                    onClick={onClearRecords}
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                    label="Reset"
                    accent="rose"
                    isDarkMode={isDarkMode}
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
              <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[10px] ${faintText}`}>Best H10 Clarity</div>
                <div className="font-semibold mt-0.5">{records.bestValvePct > 0 ? `${records.bestValvePct}%` : '--'}</div>
              </div>
              <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[10px] ${faintText}`}>Best H10 Match</div>
                <div className="font-semibold mt-0.5">{records.bestConsistency > 0 ? `${records.bestConsistency}%` : '--'}</div>
              </div>
              <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[10px] ${faintText}`}>Longest Still Streak</div>
                <div className="font-semibold mt-0.5">
                  {records.longestStillStreakSec > 0 ? fmtDuration(records.longestStillStreakSec) : '--'}
                </div>
              </div>
              <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[10px] ${faintText}`}>
                  {records.baseline ? 'H10 Baseline LVET' : sessionBaseline ? 'Session Baseline LVET' : 'Baseline LVET'}
                </div>
                <div className="font-semibold mt-0.5">
                  {activeBaseline?.lvetMs !== null && activeBaseline?.lvetMs !== undefined
                    ? `${activeBaseline.lvetMs} ms`
                    : '--'}
                  {activeBaseline?.lvetMs && fiducialsValid && effectiveSnap.lvetMs !== null && (
                    <span className={`ml-1.5 text-[10px] ${subText}`}>
                      ({effectiveSnap.lvetMs - activeBaseline.lvetMs >= 0 ? '+' : ''}
                      {effectiveSnap.lvetMs - activeBaseline.lvetMs})
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <DualLensPanel
        laymanTitle="Listening to Your Heart's Tiny Valve Taps"
        laymanBody="Every time your heart valves snap shut and push blood into your body, they send a tiny vibration through your chest wall. When you sit still and breathe slowly, the motion sensor inside your chest strap can feel both taps of each heartbeat: the first valve closure (lub) and the second closure (dub), plus the short beat-by-beat pause in between."
        laymanTakeaway="Keep the chest strap snug, rest your back, and exhale slowly. Watch the orange wave settle into clean repeating pairs and the stillness meter stay well above 35%."
        classicalTitle="Chest-Wall Seismocardiography (SCG)"
        classicalBody="Continuous 5-45 Hz dorso-ventral (Z-axis) accelerometry paired with 75%-overlapping zero-padded Hann STFT (0-fs/2) and zero-phase Butterworth ensemble averaging. Valve-Band Ratio compares the 15-45 Hz energy that rises above its own median (the sensor hiss) with 1-8 Hz body movement, over 12 s and without the tilt of the breath (requires ACC fs >= 100 Hz). Supports self-gated AO alignment (+34 ms modeled EMD) and raw ECG R-peak-locked gating (measured R-to-AO PEP), with HR-adaptive Weissler AC bounds and automatic stillness/SQI gating. Consumer accelerometer SCG is experimental and non-diagnostic."
        classicalFormula="S(t,f) = |FFT((z[n] - a - b*n) * w_Hann[n])|^2  |  VBR = P_v / (P_v + mean P(1-8 Hz)), P_v = mean - median of P(15-45 Hz) over 12 s  |  LVET_Weissler ~ 413 - 1.7 * HR"
        frontierTitle="Acoustic-Mechanical Cardiac Signature"
        frontierBody="Each cardiac contraction strikes the precordium like a resonant shell: mitral closure, aortic opening, and aortic closure launch crisp 15-45 Hz compression waves through bone and soft tissue while coupling mechanical ejection timing to the aortic pressure pulse."
        frontierCitation="Inan et al. (2015) IEEE JBHI - Ballistocardiography & Seismocardiography; Taebi et al. (2019) Vibration - SCG Review; Weissler et al. (1968) Circulation - Systolic Time Intervals"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
