import React, { useCallback, useRef } from 'react';
import { Crosshair, Pause, Play, RotateCcw, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import type { AutonomicState, AutonomicThresholds, PersonalBaseline } from '../../../hooks/usePolyvagalLogic';
import {
  ACTIVE_BERNTSON_QUADRANTS,
  ACTIVE_CLASSIC_STATES,
  POLYVAGAL_CAPTURE_SECONDS,
  type CompassViewMode,
  type PolyvagalLinkedPacerState,
  type PolyvagalQualityState,
  type PolyvagalTickSnapshot
} from '../../../services/polyvagalDsp';
import type { BerntsonAutonomicMetrics, BerntsonQuadrant } from '../../../types';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  buildCompassIntuitiveCoachingLine,
  computeCalmVsDriveBalance,
  drawIntuitiveCompassCanvas,
  drawIntuitiveCompassWaveCanvas,
  type CompassIntuitivePhysics,
  type CompassWaveCache
} from './compassIntuitiveCanvas';
import { readableInk } from '../../../services/themeRuntime';

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

const BERNTSON_INTUITIVE_META: Record<BerntsonQuadrant, { label: string; colorDark: string; colorLight: string }> = {
  RECIPROCAL_VAGAL: { label: 'Calm & Restorative', colorDark: '#2dd4bf', colorLight: '#0d9488' },
  COACTIVATION: { label: 'Brake + Gas', colorDark: '#38bdf8', colorLight: '#0284c7' },
  RECIPROCAL_SYMPATHETIC: { label: 'Revved Up', colorDark: '#fbbf24', colorLight: '#d97706' },
  COINHIBITION: { label: 'Low Tone', colorDark: '#fb7185', colorLight: '#e11d48' },
  CALIBRATING: { label: 'Settling', colorDark: '#94a3b8', colorLight: '#64748b' }
};

const CLASSIC_INTUITIVE_META: Record<AutonomicState, { label: string; colorDark: string; colorLight: string }> = {
  VENTRAL: { label: 'Calm & Connected', colorDark: '#2dd4bf', colorLight: '#0d9488' },
  PLAY: { label: 'Energized & Steady', colorDark: '#38bdf8', colorLight: '#0284c7' },
  SYMPATHETIC: { label: 'Revved Up', colorDark: '#fbbf24', colorLight: '#d97706' },
  DORSAL: { label: 'Low Battery', colorDark: '#fb7185', colorLight: '#e11d48' },
  CALIBRATING: { label: 'Settling', colorDark: '#94a3b8', colorLight: '#64748b' }
};

interface CompassIntuitiveBentoProps {
  viewMode: CompassViewMode;
  snap: PolyvagalTickSnapshot;
  quality: PolyvagalQualityState;
  thresholds: AutonomicThresholds;
  baseline: PersonalBaseline | null;
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  bivState: BerntsonQuadrant;
  linkedPacer: PolyvagalLinkedPacerState | null;
  breathRateLabel: string;
  canStartBreathGuide: boolean;
  isFrozen: boolean;
  audioActive: boolean;
  statusNotice: { text: string; tone: 'amber' | 'teal' } | null;
  physicsRef: React.MutableRefObject<CompassIntuitivePhysics>;
  waveCacheRef: React.MutableRefObject<CompassWaveCache>;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onSelectViewMode: (m: CompassViewMode) => void;
  onToggleFreeze: () => void;
  onToggleAudio: () => void;
  onStartCapture: () => void;
  onCancelCapture: () => void;
  onClearBaseline: () => void;
  onResetSession: () => void;
  onToggleBreathGuide: () => void;
  onDismissNotice: () => void;
  calmPct: number;
  tisTotal: number;
  lastRecovery: number | null;
  medianRecovery: number | null;
}

export const CompassIntuitiveBento: React.FC<CompassIntuitiveBentoProps> = ({
  viewMode,
  snap,
  quality,
  thresholds,
  baseline,
  bivariateAutonomic,
  bivState,
  linkedPacer,
  breathRateLabel,
  canStartBreathGuide,
  isFrozen,
  audioActive,
  statusNotice,
  physicsRef,
  waveCacheRef,
  isDarkMode,
  isHidden,
  isPowered,
  onSelectViewMode,
  onToggleFreeze,
  onToggleAudio,
  onStartCapture,
  onCancelCapture,
  onClearBaseline,
  onResetSession,
  onToggleBreathGuide,
  onDismissNotice,
  calmPct: calmPctNow,
  tisTotal: tisTotalNow,
  lastRecovery: lastRecoveryNow,
  medianRecovery: medianRecoveryNow
}) => {
  // The printed numbers turn over together; the compass itself follows every beat
  const { calmPct, tisTotal, lastRecovery, medianRecovery, recordedSec } = useCalmReadout({
    calmPct: calmPctNow,
    tisTotal: tisTotalNow,
    lastRecovery: lastRecoveryNow,
    medianRecovery: medianRecoveryNow,
    recordedSec: snap.timelineLen
  });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const coaching = buildCompassIntuitiveCoachingLine({
    isDisconnected: quality.isDisconnected,
    signalNoisy: quality.signalNoisy,
    isStale: quality.isStale,
    captureSamples: snap.captureProgress !== null ? snap.captureSamples : null,
    captureTotalSec: POLYVAGAL_CAPTURE_SECONDS,
    viewMode,
    berntsonReady: quality.berntsonReady,
    isWarmingUpClassic: quality.isWarmingUpClassic,
    warmupLeftSec: quality.classicWarmupLeftSec,
    bivState,
    classicState: snap.state,
    coactivationAlert: bivariateAutonomic?.coactivationAlpha1Alert
  });

  const balance = useCalmReadout(computeCalmVsDriveBalance({
    viewMode,
    berntsonReady: quality.berntsonReady,
    paraAxis: bivariateAutonomic?.parasympatheticAxis,
    sympAxis: bivariateAutonomic?.sympatheticAxis,
    hasRawSignal: quality.hasRawSignal,
    smoothBpm: snap.smoothBpm,
    smoothRmssd: snap.smoothRmssd,
    hrSplit: thresholds.hrSplit,
    rmssdSplit: thresholds.rmssdSplit,
    isStale: quality.isStale
  }));

  const drawRef = useRef({
    viewMode,
    snap,
    quality,
    thresholds,
    baseline,
    bivariateAutonomic,
    bivState,
    linkedPacer,
    isFrozen,
    isDarkMode
  });
  drawRef.current = {
    viewMode,
    snap,
    quality,
    thresholds,
    baseline,
    bivariateAutonomic,
    bivState,
    linkedPacer,
    isFrozen,
    isDarkMode
  };

  const handleDrawCompass = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const d = drawRef.current;
      drawIntuitiveCompassCanvas({
        ctx,
        width,
        height,
        dt,
        elapsed,
        viewMode: d.viewMode,
        physics: physicsRef.current,
        linkedPacer: d.linkedPacer,
        berntsonReady: Boolean(d.quality.berntsonReady && d.bivariateAutonomic?.ready),
        bivState: d.bivState,
        bivPending: d.snap.bivPending,
        bivPendingSecs: d.snap.bivPendingSecs,
        sympAxis: d.bivariateAutonomic?.sympatheticAxis ?? 50,
        paraAxis: d.bivariateAutonomic?.parasympatheticAxis ?? 50,
        classicState: d.snap.state,
        classicPending: d.snap.pending,
        classicPendingSecs: d.snap.pendingSecs,
        smoothBpm: d.snap.smoothBpm,
        smoothRmssd: d.snap.smoothRmssd,
        thresholds: d.thresholds,
        baseline: d.baseline,
        hasRawSignal: d.quality.hasRawSignal,
        isWarmingUpClassic: d.quality.isWarmingUpClassic,
        warmupLeftSec: d.quality.classicWarmupLeftSec,
        isDisconnected: d.quality.isDisconnected,
        signalNoisy: d.quality.signalNoisy,
        isStale: d.quality.isStale,
        isFrozen: d.isFrozen,
        isDarkMode: d.isDarkMode
      });
    },
    [physicsRef]
  );

  const handleDrawWave = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const d = drawRef.current;
      drawIntuitiveCompassWaveCanvas({
        ctx,
        width,
        height,
        viewMode: d.viewMode,
        cache: waveCacheRef.current,
        isDarkMode: d.isDarkMode
      });
    },
    [waveCacheRef]
  );

  const zoneLabel =
    viewMode === 'BERNTSON'
      ? BERNTSON_INTUITIVE_META[bivState].label
      : CLASSIC_INTUITIVE_META[snap.state].label;
  const zoneColor =
    viewMode === 'BERNTSON'
      ? isDarkMode
        ? BERNTSON_INTUITIVE_META[bivState].colorDark
        : BERNTSON_INTUITIVE_META[bivState].colorLight
      : isDarkMode
        ? CLASSIC_INTUITIVE_META[snap.state].colorDark
        : CLASSIC_INTUITIVE_META[snap.state].colorLight;

  const calmZoneActive =
    (viewMode === 'BERNTSON' && bivState === 'RECIPROCAL_VAGAL') ||
    (viewMode === 'CLASSIC' && snap.state === 'VENTRAL');

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={statusNotice?.text ?? null} onDismiss={onDismissNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {canStartBreathGuide && (
              <button
                type="button"
                data-breath-twin="true"
                onClick={onToggleBreathGuide}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  linkedPacer
                    ? isDarkMode
                      ? 'border border-teal-500/50 bg-slate-900 text-teal-200'
                      : 'border border-teal-500 bg-white text-teal-900'
                    : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                }`}
              >
                {linkedPacer ? <Square size={11} fill="currentColor" /> : <Wind size={12} />}
                <span>{linkedPacer ? 'Stop Guide' : breathRateLabel}</span>
              </button>
            )}
            <div
              role="tablist"
              aria-label="Compass view"
              className={`inline-flex items-center p-0.5 rounded-xl border ${innerSurface}`}
            >
              {(
                [
                  { value: 'BERNTSON', label: 'Stress & Calm' },
                  { value: 'CLASSIC', label: 'Rate & Reserve' }
                ] as const
              ).map(opt => {
                const active = viewMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectViewMode(opt.value)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-slate-900 shadow-xs'
                        : subtleText
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </>
        }
        controls={
          <div className="flex flex-wrap items-center gap-2">
            {snap.captureProgress !== null ? (
              <button
                type="button"
                onClick={onCancelCapture}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium ${innerSurface} ${headingText}`}
              >
                <Square size={11} />
                <span>Cancel</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!isPowered || !quality.canPersistBaseline}
                onClick={onStartCapture}
                title={
                  quality.canPersistBaseline
                    ? 'Sit still for 1 minute to save your personal normal zone'
                    : 'Connect your heart strap with a clean signal to save your normal zone'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${innerSurface} ${headingText}`}
              >
                <Crosshair size={12} />
                <span>{baseline ? 'Relearn Normal' : 'Learn Normal (1m)'}</span>
              </button>
            )}

            {baseline && (
              <button
                type="button"
                onClick={onClearBaseline}
                aria-label="Clear saved normal"
                title="Forget saved normal"
                className={`p-1.5 rounded-xl border ${innerSurface} ${subtleText}`}
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>
        }
        utilities={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleFreeze}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${innerSurface} ${headingText}`}
            >
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              <span>{isFrozen ? 'Resume' : 'Pause'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleAudio}
              aria-pressed={audioActive}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                audioActive
                  ? isDarkMode
                    ? 'bg-teal-500/15 border-teal-500/45 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : `${innerSurface} ${subtleText}`
              }`}
            >
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Tone</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,320px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Live Nervous-System Compass + Calm vs Drive Balance Bar */}
        <IntuitiveBentoCard
          mobilePrimaryPicture
          title="Live Nervous-System Compass"
          caption="Shows whether your calming brake or stress drive is leading right now."
          rightHeader={
            <span
              className="text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap"
              style={{
                color: readableInk(zoneColor),
                borderColor: `${zoneColor}55`,
                backgroundColor: `${zoneColor}18`
              }}
            >
              {zoneLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[224px] sm:h-[242px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawCompass}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={`Live nervous-system compass currently in ${zoneLabel}`}
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                Calm vs. Drive Balance
              </span>
              <span className={`text-xs font-mono font-semibold tabular-nums ${headingText}`}>
                {balance ? `${balance.calmPct}% Calm · ${balance.drivePct}% Drive` : 'Settling'}
              </span>
            </div>

            <div
              className={`h-2.5 w-full rounded-full overflow-hidden flex ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}
              role="img"
              aria-label="Calm versus drive balance bar"
            >
              {balance && (
                <>
                  <div
                    className={`h-full transition-[width] duration-300 ${isDarkMode ? 'bg-teal-400' : 'bg-teal-600'}`}
                    style={{ width: `${balance.calmPct}%` }}
                  />
                  <div
                    className={`h-full transition-[width] duration-300 ${isDarkMode ? 'bg-amber-400' : 'bg-amber-500'}`}
                    style={{ width: `${balance.drivePct}%` }}
                  />
                </>
              )}
            </div>

            <div className={`flex items-center justify-between text-[10px] font-mono ${subtleText}`}>
              <span>Calming Brake</span>
              <span>{balance ? balance.summaryLabel : 'Waiting for clean beats'}</span>
              <span>Energy Drive</span>
            </div>

            {snap.captureProgress !== null && (
              <div className="pt-1 space-y-1">
                <div className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${subtleText}`}>
                  <span>Learning your normal…</span>
                  <span>
                    {snap.captureSamples} / {POLYVAGAL_CAPTURE_SECONDS}s
                  </span>
                </div>
                <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-full bg-teal-400 transition-[width] duration-500"
                    style={{ width: `${Math.min(100, Math.round(snap.captureProgress * 100))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: 3-Min Wave + Twin Human-Scale Stat Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title="Last 3 Minutes: Calm vs. Drive"
            caption="Teal wave = your calming brake · Amber wave = active energy and stress drive."
            rightHeader={
              <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                {recordedSec > 1 ? `${recordedSec}s recorded` : 'Collecting'}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            <div className="w-full h-[180px] sm:h-[196px]">
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={handleDrawWave}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Three-minute calm versus energy wave"
              />
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Time in Calm Zone */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Time in Calm Zone
                </span>
                <span
                  className={`text-2xl font-mono font-bold tabular-nums ${
                    tisTotal > 0 ? (isDarkMode ? 'text-teal-300' : 'text-teal-700') : subtleText
                  }`}
                >
                  {tisTotal > 0 ? `${calmPct}%` : '--'}
                </span>
              </div>

              <div className={`flex h-3 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                {tisTotal > 0 &&
                  (viewMode === 'BERNTSON'
                    ? ACTIVE_BERNTSON_QUADRANTS.map(q => {
                        const col = isDarkMode
                          ? BERNTSON_INTUITIVE_META[q].colorDark
                          : BERNTSON_INTUITIVE_META[q].colorLight;
                        return (
                          <div
                            key={q}
                            className="h-full transition-[width] duration-500"
                            style={{ width: `${(snap.bivTis[q] / tisTotal) * 100}%`, backgroundColor: col }}
                            title={`${BERNTSON_INTUITIVE_META[q].label}: ${fmtDuration(snap.bivTis[q])}`}
                          />
                        );
                      })
                    : ACTIVE_CLASSIC_STATES.map(k => {
                        const col = isDarkMode
                          ? CLASSIC_INTUITIVE_META[k].colorDark
                          : CLASSIC_INTUITIVE_META[k].colorLight;
                        return (
                          <div
                            key={k}
                            className="h-full transition-[width] duration-500"
                            style={{ width: `${(snap.tis[k] / tisTotal) * 100}%`, backgroundColor: col }}
                            title={`${CLASSIC_INTUITIVE_META[k].label}: ${fmtDuration(snap.tis[k])}`}
                          />
                        );
                      }))}
              </div>

              <div className={`flex items-center justify-between gap-2 text-[11px] ${subtleText}`}>
                <span>
                  {tisTotal > 0 ? `${fmtDuration(tisTotal)} tracked this session` : 'Starts after warmup settles'}
                </span>
                {tisTotal > 0 && (
                  <button type="button" onClick={onResetSession} className="underline hover:opacity-80 shrink-0">
                    Reset
                  </button>
                )}
              </div>
            </IntuitiveBentoCard>

            {/* Tile 2: Bounce-Back Speed */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Bounce-Back Speed
                </span>
                {quality.hasRawSignal && snap.smoothBpm > 0 && (
                  <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                    {Math.round(snap.smoothBpm)} bpm
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-2">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {lastRecovery !== null
                    ? fmtDuration(lastRecovery)
                    : calmZoneActive
                      ? 'Calm'
                      : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>
                  {lastRecovery !== null
                    ? 'to return to calm'
                    : calmZoneActive
                      ? 'resting in calm zone'
                      : 'return time'}
                </span>
              </div>

              <span className={`text-[11px] leading-snug ${subtleText}`}>
                {medianRecovery !== null
                  ? `Typical return: ${fmtDuration(medianRecovery)} · Live calm reserve ${Math.round(snap.smoothRmssd)} ms`
                  : quality.hasRawSignal && snap.smoothRmssd > 0
                    ? `Live calm reserve ${Math.round(snap.smoothRmssd)} ms`
                    : 'Waiting for steady heartbeats.'}
              </span>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
