import React, { useCallback, useRef } from 'react';
import { Download, Pause, Play, Square, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  buildSpectralIntuitiveCoachingLine,
  computeRhythmEqualizerBands,
  createSpectralIntuitiveAnimState,
  drawCoherenceMountainCanvas,
  drawRhythmEqualizerDial
} from './spectralIntuitiveCanvas';
import type { SpectralSummary } from '../../../services/spectralWelch';
import type { MbdCplMetrics } from '../../../types';

interface SpectralIntuitiveBentoProps {
  hasBeats: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  summary: SpectralSummary | null;
  freqs: ArrayLike<number> | null;
  psd: ArrayLike<number> | null;
  ghostFreqs?: ArrayLike<number> | null;
  ghostPsd?: ArrayLike<number> | null;
  mbdCpl?: MbdCplMetrics;
  warmupSec: number;
  segmentSec: number;
  windowSec: 64 | 150 | 300;
  logY: boolean;
  isFrozen: boolean;
  sessionLockSec: number;
  bestPeakSharePct: number;
  canLinkPacer: boolean;
  pacerRunningNow: boolean;
  activeBreathBpm: number | null;
  audioNotice: string | null;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onChangeWindowSec: (w: 64 | 150 | 300) => void;
  onToggleLogY: () => void;
  onToggleFreeze: () => void;
  onToggleBreathPacer: () => void;
  onOpenBreathPacer?: () => void;
  onExportPng: () => void;
  onDismissAudioNotice: () => void;
}

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

export const SpectralIntuitiveBento: React.FC<SpectralIntuitiveBentoProps> = ({
  hasBeats,
  signalNoisy,
  isStale,
  summary: liveSummary,
  freqs,
  psd,
  ghostFreqs,
  ghostPsd,
  mbdCpl,
  warmupSec: warmupSecNow,
  segmentSec,
  windowSec,
  logY,
  isFrozen,
  sessionLockSec: sessionLockSecNow,
  bestPeakSharePct: bestPeakSharePctNow,
  canLinkPacer,
  pacerRunningNow,
  activeBreathBpm: activeBreathBpmNow,
  audioNotice,
  isDarkMode,
  isHidden,
  isPowered,
  onChangeWindowSec,
  onToggleLogY,
  onToggleFreeze,
  onToggleBreathPacer,
  onOpenBreathPacer,
  onExportPng,
  onDismissAudioNotice
}) => {
  // The printed numbers turn over together; the wave mountain follows the heart
  const { warmupSec, sessionLockSec, bestPeakSharePct, activeBreathBpm } = useCalmReadout({
    warmupSec: warmupSecNow,
    sessionLockSec: sessionLockSecNow,
    bestPeakSharePct: bestPeakSharePctNow,
    activeBreathBpm: activeBreathBpmNow
  });
  const summary = useCalmReadout(liveSummary);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const animRef = useRef(createSpectralIntuitiveAnimState());

  const eq = computeRhythmEqualizerBands({
    summary,
    mbdCpl,
    signalNoisy,
    isStale,
    hasBeats,
    warmupSec,
    segmentSec
  });

  const coaching = buildSpectralIntuitiveCoachingLine({
    hasBeats,
    signalNoisy,
    isStale,
    eq,
    warmupSec,
    segmentSec,
    pacerRunning: pacerRunningNow
  });

  const drawRef = useRef({
    eq,
    freqs,
    psd,
    ghostFreqs,
    ghostPsd,
    mbdCpl,
    logY,
    signalNoisy,
    isDarkMode
  });
  drawRef.current = {
    eq,
    freqs,
    psd,
    ghostFreqs,
    ghostPsd,
    mbdCpl,
    logY,
    signalNoisy,
    isDarkMode
  };

  const handleDrawEqualizer = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawRhythmEqualizerDial({
      ctx,
      width,
      height,
      dt,
      anim: animRef.current,
      eq: d.eq,
      isDarkMode: d.isDarkMode
    });
  }, []);

  const handleDrawMountain = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const d = drawRef.current;
    drawCoherenceMountainCanvas({
      ctx,
      width,
      height,
      dt,
      anim: animRef.current,
      freqs: d.freqs,
      psd: d.psd,
      ghostFreqs: d.ghostFreqs,
      ghostPsd: d.ghostPsd,
      peakWavesPerMin: d.eq.peakWavesPerMin,
      inSweetSpot: d.eq.inSweetSpot,
      mbdCpl: d.mbdCpl,
      logY: d.logY,
      signalNoisy: d.signalNoisy,
      isDarkMode: d.isDarkMode
    });
  }, []);

  const pillCls =
    eq.statusLabel === 'In Rhythm'
      ? isDarkMode
        ? 'border-teal-500/40 bg-teal-950/30 text-teal-300'
        : 'border-teal-300 bg-teal-50 text-teal-800'
      : eq.statusLabel === 'Paused'
        ? isDarkMode
          ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
          : 'border-amber-300 bg-amber-50 text-amber-800'
        : isDarkMode
          ? 'border-sky-500/40 bg-sky-950/30 text-sky-300'
          : 'border-sky-300 bg-sky-50 text-sky-800';

  const btnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;

  const primaryBtnCls = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-teal-500/60 bg-teal-950/60 text-teal-200 hover:border-teal-400 hover:bg-teal-900/60'
      : 'border-teal-600/60 bg-teal-600 text-white hover:bg-teal-700'
  }`;

  const bandRows = [
    { label: 'Slow Drift', pct: eq.slowDriftPct, color: isDarkMode ? 'bg-slate-400' : 'bg-slate-500' },
    { label: 'Calm Breath Zone', pct: eq.calmZonePct, color: isDarkMode ? 'bg-teal-400' : 'bg-teal-600' },
    { label: 'Fast Breath', pct: eq.fastBreathPct, color: isDarkMode ? 'bg-sky-400' : 'bg-sky-600' }
  ];

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveAudioNotice notice={audioNotice} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />

      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {canLinkPacer && (
              <button data-breath-twin="true" type="button" onClick={onToggleBreathPacer} className={pacerRunningNow ? btnCls : primaryBtnCls}>
                {pacerRunningNow ? <Square size={11} fill="currentColor" /> : <Wind size={12} />}
                {pacerRunningNow
                  ? `Stop Guide${activeBreathBpm ? ` (${activeBreathBpm.toFixed(1)}/m)` : ''}`
                  : 'Start 6/min Breath Guide'}
              </button>
            )}
            {onOpenBreathPacer && pacerRunningNow && (
              <button type="button" onClick={onOpenBreathPacer} className={btnCls}>
                Breath Studio
              </button>
            )}
          </>
        }
        controls={
          <>
            <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${innerSurface}`}>
              {(
                [
                  { w: 64 as const, label: '1m' },
                  { w: 150 as const, label: '2.5m' },
                  { w: 300 as const, label: '5m' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.w}
                  type="button"
                  onClick={() => onChangeWindowSec(opt.w)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    windowSec === opt.w
                      ? isDarkMode
                        ? 'bg-slate-800 text-teal-300'
                        : 'bg-white text-teal-800 shadow-xs'
                      : subtleText
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button type="button" onClick={onToggleLogY} className={logY ? primaryBtnCls : btnCls}>
              Show Small Waves
            </button>
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleFreeze} className={btnCls} disabled={!summary && !isFrozen}>
              {isFrozen ? <Play size={11} /> : <Pause size={11} />}
              {isFrozen ? 'Resume' : 'Pause'}
            </button>
            <button type="button" onClick={onExportPng} className={btnCls} disabled={!summary}>
              <Download size={11} /> Save Picture
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        {/* Left Hero Card: Heart Rhythm Equalizer */}
        <IntuitiveBentoCard
          title="Heart Rhythm Equalizer"
          caption="Splits your heart swings into slow drift, calm breath zone, and fast breath."
          rightHeader={
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${pillCls}`}>
              {eq.statusLabel}
            </span>
          }
          isDarkMode={isDarkMode}
          className="justify-between"
        >
          <div className="w-full h-[212px] sm:h-[228px]">
            <CanvasStage
              themed
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawEqualizer}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Heart rhythm equalizer gauge"
            />
          </div>

          <div className={`pt-3 mt-1 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex flex-col gap-1.5">
              {bandRows.map(b => (
                <div key={b.label} className="flex items-center gap-2 text-[11px]">
                  <span className={`w-28 shrink-0 ${subtleText}`}>{b.label}</span>
                  <div className={`flex-1 h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${b.color}`}
                      style={{ width: eq.ready ? `${Math.max(2, b.pct)}%` : '0%' }}
                    />
                  </div>
                  <span className={`w-9 text-right font-mono tabular-nums ${headingText}`}>
                    {eq.ready ? `${b.pct}%` : '--'}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-1 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[10px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Single-Wave Calm Share
                </span>
                <span className={`text-xs font-semibold ${eq.coherencePct !== null ? 'font-mono tabular-nums' : ''} ${headingText}`}>
                  {eq.coherencePct !== null ? `${eq.coherencePct}%` : 'Warming up'}
                </span>
              </div>
              <SegmentedReserveBar pct={eq.coherencePct} isDarkMode={isDarkMode} ariaLabel="Single-wave calm share gauge" />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Column: Smooth Coherence Mountain + Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title="Smooth Coherence Mountain"
            caption="One tall mountain inside the shaded Calm Zone (4.5 to 7.5 breaths/min) means smooth, steady calm."
            rightHeader={
              <span className={`text-[10px] whitespace-nowrap ${isFrozen ? '' : 'font-mono tabular-nums'} ${subtleText}`}>
                {isFrozen
                  ? 'Paused'
                  : eq.coherencePct === null && hasBeats
                    ? `${Math.min(warmupSec, segmentSec)} / ${segmentSec}s`
                    : `${windowSec === 64 ? '1m' : windowSec === 150 ? '2.5m' : '5m'} window`}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            <div className="w-full h-[192px] sm:h-[208px]">
              <CanvasStage
                themed
                mode="continuous"
                maxFps={60}
                onDraw={handleDrawMountain}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Smooth coherence mountain showing heart rhythm wave speed"
              />
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            {/* Tile 1: Main Heart Wave */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Main Heart Wave
                </span>
                {canLinkPacer && (
                  <button data-breath-twin="true"
                    type="button"
                    onClick={onToggleBreathPacer}
                    className={`text-[11px] font-semibold hover:underline whitespace-nowrap shrink-0 ${
                      isDarkMode ? 'text-teal-300' : 'text-teal-700'
                    }`}
                  >
                    {pacerRunningNow ? 'Stop Guide' : '6/min Guide'}
                  </button>
                )}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {eq.peakWavesPerMin !== null ? eq.peakWavesPerMin.toFixed(1) : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>waves/min</span>
              </div>
              <span className={`text-[11px] ${eq.inSweetSpot ? (isDarkMode ? 'text-teal-300' : 'text-teal-700') : subtleText}`}>
                {eq.peakWavesPerMin === null
                  ? 'Gathering your dominant wave'
                  : eq.inSweetSpot
                    ? 'Inside 4.5-7.5/min Sweet Spot'
                    : 'Shift breathing pace toward 6/min'}
              </span>
            </IntuitiveBentoCard>

            {/* Tile 2: Rhythm Purity & Streak */}
            <IntuitiveBentoCard isDarkMode={isDarkMode} className="justify-between">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  Rhythm Purity & Streak
                </span>
                {bestPeakSharePct > 0 && (
                  <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                    Best {bestPeakSharePct.toFixed(0)}%
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-bold tabular-nums ${headingText}`}>
                  {eq.coherencePct !== null ? `${eq.coherencePct}%` : '--'}
                </span>
                <span className={`text-xs ${subtleText}`}>single wave</span>
              </div>
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${subtleText}`}>
                <span>{eq.purityLabel}</span>
                {sessionLockSec > 0 && (
                  <span className="font-mono tabular-nums">Smooth {fmtDuration(sessionLockSec)}</span>
                )}
              </div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
