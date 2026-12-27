import React, { useCallback, useState } from 'react';
import {
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  Lock,
  Pause,
  Play,
  Save,
  Sliders,
  Square,
  Trash2,
  Vibrate,
  VibrateOff,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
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
  buildVascularIntuitiveCoaching,
  computeVascularIntuitiveSummary,
  drawVascularEaseDialCanvas
} from './vascularIntuitiveCanvas';
import {
  CAL_SETTLE_SEC,
  CAL_STALE_HOURS,
  type CuffAnchor,
  type VascularGateResult,
  type VascularReading
} from '../../../services/vascularDsp';

type VascularIntuitiveView = 'WAVE' | 'TREND';

interface VascularIntuitiveBentoProps {
  gate: VascularGateResult;
  sqi: number;
  perfusion: number;
  primaryTransitMs: number;
  primaryDeltaMs: number | null;
  pwv: number;
  sys: number;
  dia: number;
  isCameraActive: boolean;
  hasStrap: boolean;
  effectiveSimulating: boolean;
  isFrozen: boolean;
  pacerRunning: boolean;
  canDrivePacer: boolean;
  hapticsOn: boolean;
  audioActive: boolean;
  audioNotice: string | null;
  showCalibrate: boolean;
  calSys: number;
  calDia: number;
  goodSignalSec: number;
  activeAnchor: CuffAnchor | null;
  activeReadings: VascularReading[];
  canSaveAnyReading: boolean;
  onToggleCamera?: () => void;
  onTogglePacer: () => void;
  onToggleCalibrate: () => void;
  onSetCalSys: (v: number) => void;
  onSetCalDia: (v: number) => void;
  onLockAnchor: () => void;
  onClearAnchor: () => void;
  onSaveReading: () => void;
  onDeleteReading: (ts: number) => void;
  onToggleHaptics: () => void;
  onToggleAudio: () => void;
  onToggleFreeze: () => void;
  onDismissAudioNotice: () => void;
  onDrawScope: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onScopePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onScopePointerLeave: () => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

export const VascularIntuitiveBento: React.FC<VascularIntuitiveBentoProps> = ({
  gate,
  sqi,
  perfusion,
  primaryTransitMs,
  primaryDeltaMs,
  pwv,
  sys,
  dia,
  isCameraActive,
  hasStrap,
  effectiveSimulating,
  isFrozen,
  pacerRunning,
  canDrivePacer,
  hapticsOn,
  audioActive,
  audioNotice,
  showCalibrate,
  calSys,
  calDia,
  goodSignalSec,
  activeAnchor,
  activeReadings,
  canSaveAnyReading,
  onToggleCamera,
  onTogglePacer,
  onToggleCalibrate,
  onSetCalSys,
  onSetCalDia,
  onLockAnchor,
  onClearAnchor,
  onSaveReading,
  onDeleteReading,
  onToggleHaptics,
  onToggleAudio,
  onToggleFreeze,
  onDismissAudioNotice,
  onDrawScope,
  onDrawTrend,
  onScopePointerMove,
  onScopePointerLeave,
  onTrendPointerMove,
  onTrendPointerLeave,
  isDarkMode,
  isHidden,
  isPowered
}) => {
  const { cardSurface, innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [view, setView] = useState<VascularIntuitiveView>('WAVE');
  const [historyOpen, setHistoryOpen] = useState(false);

  const summary = useCalmReadout(computeVascularIntuitiveSummary({
    gate,
    sqi,
    perfusion,
    primaryTransitMs,
    primaryDeltaMs,
    pwv,
    sys,
    dia,
    isCameraActive,
    hasStrap,
    isSimulating: effectiveSimulating
  }));

  const coaching = buildVascularIntuitiveCoaching({
    gate,
    primaryDeltaMs,
    summary,
    isFrozen,
    pacerRunning,
    isCameraActive,
    hasStrap,
    isSimulating: effectiveSimulating
  });

  const cameraFirstPrimary = Boolean(onToggleCamera && (!effectiveSimulating || isCameraActive));

  const handleDrawDial = useCallback(
    (frame: CanvasDrawContext) => {
      drawVascularEaseDialCanvas(frame, {
        pct: summary.vesselEasePct,
        warmupPct: summary.warmupPct,
        tierTone: summary.tierTone,
        isDarkMode
      });
    },
    [summary.vesselEasePct, summary.warmupPct, summary.tierTone, isDarkMode]
  );

  const pillCls = (active: boolean) =>
    `px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
      active
        ? isDarkMode
          ? 'bg-teal-500/20 text-teal-200 border border-teal-400/50'
          : 'bg-teal-50 text-teal-900 border border-teal-500'
        : isDarkMode
          ? 'text-slate-400 hover:text-slate-200 border border-transparent'
          : 'text-slate-600 hover:text-slate-900 border border-transparent'
    }`;

  const utilBtnCls = (active: boolean) =>
    `h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
      active
        ? isDarkMode
          ? 'border-teal-400/50 bg-teal-500/15 text-teal-200'
          : 'border-teal-500 bg-teal-50 text-teal-900'
        : isDarkMode
          ? 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600'
          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
    }`;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {cameraFirstPrimary ? (
              <button
                type="button"
                onClick={onToggleCamera}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isCameraActive
                    ? isDarkMode
                      ? 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                      : 'bg-teal-600 text-white hover:bg-teal-700'
                    : isDarkMode
                      ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                      : 'bg-teal-600 text-white hover:bg-teal-700'
                }`}
              >
                {isCameraActive ? <CameraOff size={13} /> : <Camera size={13} />}
                <span>{isCameraActive ? 'Camera Active' : 'Use Fingertip Camera'}</span>
              </button>
            ) : canDrivePacer ? (
              <button data-breath-twin="true"
                type="button"
                onClick={onTogglePacer}
                className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  pacerRunning
                    ? isDarkMode
                      ? 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                      : 'bg-teal-700 text-white hover:bg-teal-800'
                    : isDarkMode
                      ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                      : 'bg-teal-600 text-white hover:bg-teal-700'
                }`}
              >
                {pacerRunning ? <Square size={11} fill="currentColor" /> : <Wind size={13} />}
                <span>{pacerRunning ? 'Stop Guide' : 'Start 6/min Breath Guide'}</span>
              </button>
            ) : null}
            <div
              role="group"
              aria-label="Pulse travel view"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}
            >
              <button type="button" onClick={() => setView('WAVE')} className={pillCls(view === 'WAVE')}>
                Live Pulse Wave
              </button>
              <button type="button" onClick={() => setView('TREND')} className={pillCls(view === 'TREND')}>
                60-Beat Travel Trend
              </button>
            </div>
          </>
        }
        controls={
          <>
            {cameraFirstPrimary && canDrivePacer && (
              <button data-breath-twin="true" type="button" onClick={onTogglePacer} className={utilBtnCls(pacerRunning)}>
                {pacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                <span>{pacerRunning ? 'Stop Guide' : '6/min Breath Guide'}</span>
              </button>
            )}
            {!cameraFirstPrimary && onToggleCamera && (
              <button type="button" onClick={onToggleCamera} className={utilBtnCls(isCameraActive)}>
                <Camera size={12} />
                <span>Use Fingertip Camera</span>
              </button>
            )}
            <button type="button" onClick={onToggleCalibrate} className={utilBtnCls(showCalibrate || gate.isCalibrated)}>
              {gate.isCalibrated ? <Lock size={12} /> : <Sliders size={12} />}
              <span>{gate.isCalibrated ? 'Cuff Matched' : 'Match to Cuff'}</span>
            </button>
            <button
              type="button"
              onClick={onSaveReading}
              disabled={!canSaveAnyReading}
              className={`${utilBtnCls(false)} disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <Save size={12} />
              <span>Save Reading</span>
            </button>
          </>
        }
        utilities={
          <>
            <button type="button" onClick={onToggleHaptics} className={utilBtnCls(hapticsOn)}>
              {hapticsOn ? <Vibrate size={12} /> : <VibrateOff size={12} />}
              <span>Gentle Buzz</span>
            </button>
            <button type="button" onClick={onToggleAudio} className={utilBtnCls(audioActive)}>
              {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Pulse Tone</span>
            </button>
            <button type="button" onClick={onToggleFreeze} className={utilBtnCls(isFrozen)}>
              {isFrozen ? <Play size={12} /> : <Pause size={12} />}
              <span>{isFrozen ? 'Resume' : 'Pause'}</span>
            </button>
          </>
        }
      />

      {!isCameraActive && (
        <div className={`px-3 py-1.5 rounded-xl border text-[11px] flex items-center gap-2 ${innerSurface} ${subtleText}`}>
          <Camera size={12} className="shrink-0 opacity-80" />
          <span>On-device only: camera frames are processed in your browser and never leave your device or get saved.</span>
        </div>
      )}

      <IntuitiveAudioNotice notice={audioNotice} onDismiss={onDismissAudioNotice} isDarkMode={isDarkMode} />

      {showCalibrate && (
        <div className={`rounded-2xl border p-3.5 flex flex-col gap-3 min-w-0 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-xs font-semibold ${headingText}`}>Match to a blood pressure cuff</span>
            <button
              type="button"
              onClick={onToggleCalibrate}
              className={`p-1 rounded ${subtleText}`}
              aria-label="Close cuff match"
            >
              <X size={13} />
            </button>
          </div>
          <p className={`text-xs leading-relaxed ${subtleText}`}>
            Enter the two numbers from a normal arm cuff while your fingertip pulse is steady ({Math.min(goodSignalSec, CAL_SETTLE_SEC)} of {CAL_SETTLE_SEC} seconds clear). Cuff matches stay active for {CAL_STALE_HOURS} hours.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className={`text-[11px] flex flex-col gap-1 ${subtleText}`}>
              <span>Top number</span>
              <input
                type="number"
                min={70}
                max={220}
                value={calSys}
                onChange={e => onSetCalSys(parseInt(e.target.value, 10) || 0)}
                className={`px-2.5 py-1.5 rounded-lg border text-sm font-mono ${innerSurface} ${headingText}`}
              />
            </label>
            <label className={`text-[11px] flex flex-col gap-1 ${subtleText}`}>
              <span>Bottom number</span>
              <input
                type="number"
                min={40}
                max={140}
                value={calDia}
                onChange={e => onSetCalDia(parseInt(e.target.value, 10) || 0)}
                className={`px-2.5 py-1.5 rounded-lg border text-sm font-mono ${innerSurface} ${headingText}`}
              />
            </label>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-teal-500 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.round((goodSignalSec / Math.max(1, CAL_SETTLE_SEC)) * 100))}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onLockAnchor}
              disabled={!gate.canLockCuff}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                isDarkMode
                  ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                  : 'bg-teal-600 text-white hover:bg-teal-700'
              }`}
            >
              Save Cuff Match
            </button>
            {(activeAnchor || gate.isCalibrated) && (
              <button type="button" onClick={onClearAnchor} className={utilBtnCls(false)}>
                <Trash2 size={12} />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0 items-stretch">
        <IntuitiveBentoCard
          title="VESSEL RELAXATION & EASE"
          isDarkMode={isDarkMode}
          className="justify-between"
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-200'
                    : 'border-teal-500/60 bg-teal-50 text-teal-800'
                  : summary.tierTone === 'amber'
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                      : 'border-amber-400 bg-amber-50 text-amber-900'
                    : summary.tierTone === 'sky'
                      ? isDarkMode
                        ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                        : 'border-sky-400 bg-sky-50 text-sky-900'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                        : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {summary.tierLabel}
            </span>
          }
        >
          <div className="w-full h-[184px] sm:h-[200px] shrink-0">
            <CanvasStage
              themed
              onDraw={handleDrawDial}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Vessel relaxation and ease dial"
            />
          </div>

          <div className="grid grid-cols-[92px_1fr_32px] items-center gap-2 text-[11px] my-1">
            <span className={`truncate ${subtleText}`}>Pulse Clarity</span>
            <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                }`}
                style={{ width: `${summary.clarityPct}%` }}
              />
            </div>
            <span className={`text-right font-mono tabular-nums ${subtleText}`}>{summary.clarityPct}%</span>
          </div>

          <SegmentedReserveBar
            pct={summary.vesselEasePct}
            isDarkMode={isDarkMode}
            ariaLabel="Vessel ease reserve gauge"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={view === 'WAVE' ? 'LIVE FINGERTIP PULSE WAVE' : '60-BEAT TRAVEL TREND'}
            rightHeader={
              <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${innerSurface} ${subtleText}`}>
                {view === 'WAVE' ? '5s Live Sweep' : 'Last 60 Beats'}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            <div
              className="w-full h-[212px] sm:h-[232px] shrink-0"
              onPointerMove={view === 'WAVE' ? onScopePointerMove : onTrendPointerMove}
              onPointerLeave={view === 'WAVE' ? onScopePointerLeave : onTrendPointerLeave}
            >
              <CanvasStage
                themed
                onDraw={view === 'WAVE' ? onDrawScope : onDrawTrend}
                mode={isFrozen ? 'ondemand' : 'continuous'}
                maxFps={60}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  view === 'WAVE'
                    ? 'Live fingertip arterial pulse wave'
                    : 'Sixty-beat pulse travel trend'
                }
              />
            </div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <IntuitiveBentoCard title="TRAVEL SHIFT THIS SESSION" isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {summary.shiftValue}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.shiftSub}</div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title={summary.tile2Title} isDarkMode={isDarkMode}>
              <div className={`text-xl sm:text-2xl font-bold tracking-tight ${headingText}`}>
                {summary.tile2Value}
              </div>
              <div className={`text-xs ${subtleText}`}>{summary.tile2Sub}</div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {activeReadings.length > 0 && (
        <div className={`rounded-2xl border overflow-hidden min-w-0 ${cardSurface}`}>
          <button
            type="button"
            onClick={() => setHistoryOpen(o => !o)}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-medium"
          >
            <span className={headingText}>Saved Readings ({activeReadings.length})</span>
            {historyOpen ? <ChevronUp size={14} className={subtleText} /> : <ChevronDown size={14} className={subtleText} />}
          </button>
          {historyOpen && (
            <div className={`max-h-40 overflow-y-auto border-t ${isDarkMode ? 'border-slate-800/75' : 'border-slate-200'}`}>
              {activeReadings.slice(0, 15).map(r => (
                <div
                  key={r.ts}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2 text-[11px] font-mono tabular-nums border-b last:border-b-0 ${
                    isDarkMode ? 'border-slate-800/60 text-slate-300' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <span className={subtleText}>
                    {new Date(r.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span>travel {r.ptt} ms</span>
                  {r.calibrated && r.sys > 0 && r.dia > 0 && <span>{r.sys}/{r.dia} mmHg</span>}
                  <button
                    type="button"
                    onClick={() => onDeleteReading(r.ts)}
                    className="ml-auto opacity-65 hover:opacity-100"
                    aria-label="Delete saved reading"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
