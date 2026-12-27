import React, { useCallback, useRef, useState } from 'react';
import {
  Bluetooth,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Square,
  Unplug,
  Users,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import type { DyadicContextTag } from '../../../types';
import type { SimPartnerRegime } from '../../../services/dyadicSync';
import type { DyadicBleStatus, DyadicPartnerSource, DyadicPersonalRecords } from '../../../services/dyadic_syncDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
import { EyesClosedPulseFrame } from '../../shared/SensoryCueControls';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawTwoHeartSyncDialCanvas,
  type TwoHeartSyncIntuitiveSummary,
  type TwoHeartLiveCoaching,
  type TwoHeartStageView
} from './dyadicSyncIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface DyadicSyncIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  partnerSource: DyadicPartnerSource;
  circlePanel: React.ReactNode;
  onToggleCirclePanel: () => void;
  partnerDeviceName: string;
  bleStatus: DyadicBleStatus;
  bleError: string | null;
  isUnifiedPacerRunning: boolean;
  sharedPaceRateBpm: number;
  simRegime: SimPartnerRegime;
  couplingStrength: number;
  setCouplingStrength: (v: number) => void;
  onSelectRegime: (r: SimPartnerRegime) => void;
  dyadicContext: DyadicContextTag;
  onSetDyadicContext: (tag: DyadicContextTag) => void;
  youBpm: number;
  partnerBpm: number;
  isLiveReady: boolean;
  antiPhase: boolean;
  plvShown: number;
  sessionReadySec: number;
  sessionDeepSec: number;
  records: DyadicPersonalRecords;
  savedAt: number | null;
  canSave: boolean;
  masterMuted: boolean;
  audioPrefs: {
    stereoBed: boolean;
    stereoHeartChimes: boolean;
    syncAlerts: boolean;
    pacerChime: boolean;
  };
  onUpdateAudioPrefs: (
    patch: Partial<{
      stereoBed: boolean;
      stereoHeartChimes: boolean;
      syncAlerts: boolean;
      pacerChime: boolean;
    }>
  ) => void;
  onSilenceAllAudio: () => void;
  onConnectPartnerBle: () => void;
  onUseSimulatedPartner: () => void;
  onToggleSharedPace: () => void;
  onSaveSession: () => void;
  onResetSession: () => void;
  onWavePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onWavePointerLeave: () => void;
  drawWaveObservatory: (ctx: CanvasDrawContext) => void;
  drawPhaseDial: (ctx: CanvasDrawContext) => void;
  onInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  summary: TwoHeartSyncIntuitiveSummary;
  coaching: TwoHeartLiveCoaching;
}

const CONTEXT_PILLS: Array<{ id: DyadicContextTag; label: string }> = [
  { id: 'CO_BREATHING', label: 'Breathing' },
  { id: 'CONVERSATION', label: 'Talking' },
  { id: 'NOVEL_TASK', label: 'Shared Focus' },
  { id: 'HIGH_SOCIAL_LOAD', label: 'Tense Moment' }
];

const DEMO_PATTERNS: Array<{ id: SimPartnerRegime; label: string }> = [
  { id: 'COUPLED_MIRROR', label: 'In Step' },
  { id: 'LEAD_LAG', label: 'Follows You' },
  { id: 'INDEPENDENT', label: 'Own Rhythm' },
  { id: 'ANTI_PHASE', label: 'Opposite' }
];

const fmtMmSs = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export const DyadicSyncIntuitiveBento: React.FC<DyadicSyncIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  partnerSource,
  circlePanel,
  onToggleCirclePanel,
  partnerDeviceName,
  bleStatus,
  bleError,
  isUnifiedPacerRunning,
  sharedPaceRateBpm,
  simRegime,
  couplingStrength,
  setCouplingStrength,
  onSelectRegime,
  dyadicContext,
  onSetDyadicContext,
  youBpm: youBpmNow,
  partnerBpm: partnerBpmNow,
  isLiveReady,
  antiPhase,
  plvShown: plvShownNow,
  sessionReadySec: sessionReadySecNow,
  sessionDeepSec: sessionDeepSecNow,
  records,
  savedAt,
  canSave,
  masterMuted,
  audioPrefs,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onConnectPartnerBle,
  onUseSimulatedPartner,
  onToggleSharedPace,
  onSaveSession,
  onResetSession,
  onWavePointerMove,
  onWavePointerLeave,
  drawWaveObservatory,
  drawPhaseDial,
  onInit3D,
  summary: liveSummary,
  coaching
}) => {
  // The printed numbers turn over together; the two waves follow every beat
  const { youBpm, partnerBpm, plvShown, sessionReadySec, sessionDeepSec } = useCalmReadout({
    youBpm: youBpmNow,
    partnerBpm: partnerBpmNow,
    plvShown: plvShownNow,
    sessionReadySec: sessionReadySecNow,
    sessionDeepSec: sessionDeepSecNow
  });
  const summary = useCalmReadout(liveSummary);
  const [stageView, setStageView] = useState<TwoHeartStageView>('waves');
  const [showDemoDrawer, setShowDemoDrawer] = useState(false);
  const [showSoundDrawer, setShowSoundDrawer] = useState(false);
  const [showSessionCard, setShowSessionCard] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawTwoHeartSyncDialCanvas(ctx, width, height, {
      pct: cur.togetherSyncPct,
      caption: cur.dialCaption,
      tierTone: cur.tierTone,
      active: cur.togetherSyncPct !== null,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const pillGroupClass = isDarkMode
    ? 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-0.5'
    : 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-100 p-0.5';

  const activePillClass = isDarkMode
    ? 'bg-teal-500/20 text-teal-200 border border-teal-500/40'
    : 'bg-white text-teal-800 border border-teal-400/70 shadow-2xs';

  const idlePillClass = isDarkMode
    ? 'text-slate-400 hover:text-slate-200 border border-transparent'
    : 'text-slate-600 hover:text-slate-900 border border-transparent';

  const activeAudioCount =
    (audioPrefs.stereoBed && !masterMuted ? 1 : 0) +
    (audioPrefs.stereoHeartChimes && !masterMuted ? 1 : 0) +
    (audioPrefs.syncAlerts && !masterMuted ? 1 : 0) +
    (audioPrefs.pacerChime && !masterMuted ? 1 : 0);

  const stageTitle =
    stageView === 'waves'
      ? 'SHARED HEART RHYTHM WAVES (28S)'
      : stageView === 'field3d'
        ? '3D TWIN HEART FIELD'
        : 'SYNC & BREATH COMPASS';

  const stageCaption =
    stageView === 'waves'
      ? 'Cyan shows your heart rhythm; amber shows your partner rising and falling alongside you.'
      : stageView === 'field3d'
        ? 'Visual twin torus merges closer as both hearts move in step.'
        : 'Top means rising and falling in step; bottom means moving in opposite turns.';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              onClick={onToggleSharedPace}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isUnifiedPacerRunning
                  ? isDarkMode
                    ? 'bg-rose-500/20 border border-rose-500/45 text-rose-200'
                    : 'bg-rose-50 border border-rose-300 text-rose-800'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
              }`}
            >
              {isUnifiedPacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
              <span>
                {isUnifiedPacerRunning
                  ? 'Stop Shared Breath'
                  : `Breathe Together (${sharedPaceRateBpm.toFixed(1)}/m)`}
              </span>
            </button>

            {partnerSource === 'BLE_HRM_B' ? (
              <button
                type="button"
                onClick={onUseSimulatedPartner}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                  isDarkMode
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                    : 'border-rose-300 bg-rose-50 text-rose-800'
                }`}
              >
                <Unplug size={12} />
                <span>Disconnect {partnerDeviceName || 'Partner'}</span>
              </button>
            ) : partnerSource === 'REMOTE_PEER' ? null : (
              <button
                type="button"
                disabled={bleStatus === 'CONNECTING'}
                onClick={onConnectPartnerBle}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap disabled:opacity-45 ${
                  isDarkMode
                    ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                    : 'border-cyan-400 bg-cyan-50 text-cyan-900 hover:bg-cyan-100'
                }`}
              >
                <Bluetooth size={12} />
                <span>{bleStatus === 'CONNECTING' ? 'Connecting...' : 'Connect Partner Strap'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleCirclePanel}
              aria-expanded={Boolean(circlePanel)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                isDarkMode
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
              }`}
            >
              <Users size={12} />
              <span>{partnerSource === 'REMOTE_PEER' ? 'Your Circle' : 'Invite Someone Far Away'}</span>
            </button>

            <div role="group" aria-label="Two-heart sync view" className={pillGroupClass}>
              {(
                [
                  { id: 'waves', label: 'Heart Waves' },
                  { id: 'field3d', label: '3D Twin Field' },
                  { id: 'compass', label: 'Sync Compass' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={stageView === opt.id}
                  onClick={() => setStageView(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    stageView === opt.id ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        }
        controls={
          <div role="group" aria-label="Shared activity context" className={pillGroupClass}>
            {CONTEXT_PILLS.map(opt => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={dyadicContext === opt.id}
                onClick={() => onSetDyadicContext(opt.id)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                  dyadicContext === opt.id ? activePillClass : idlePillClass
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
        utilities={
          <>
            {partnerSource === 'SIM_COUPLED' && (
              <button
                type="button"
                onClick={() => setShowDemoDrawer(v => !v)}
                aria-expanded={showDemoDrawer}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                  showDemoDrawer
                    ? isDarkMode
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-amber-50 border-amber-400 text-amber-900'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                      : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <SlidersHorizontal size={11} />
                <span>Partner Demo</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSoundDrawer(v => !v)}
              aria-expanded={showSoundDrawer}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                showSoundDrawer || activeAudioCount > 0
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {activeAudioCount > 0 ? <Volume2 size={11} /> : <VolumeX size={11} />}
              <span>Sounds</span>
            </button>

            <button
              type="button"
              disabled={!canSave}
              onClick={onSaveSession}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                savedAt
                  ? isDarkMode
                    ? 'border-emerald-500/45 bg-emerald-500/20 text-emerald-200'
                    : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <Save size={11} />
              <span>{savedAt ? 'Saved' : 'Save Together'}</span>
            </button>
          </>
        }
      />

      {circlePanel}

      {showDemoDrawer && partnerSource === 'SIM_COUPLED' && (
        <div
          className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200 shadow-xs'
          }`}
        >
          <div role="group" aria-label="Demo partner behavior" className={pillGroupClass}>
            {DEMO_PATTERNS.map(opt => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={simRegime === opt.id}
                onClick={() => onSelectRegime(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                  simRegime === opt.id ? activePillClass : idlePillClass
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-2 text-[11px]">
            <span className={subtleText}>Link Strength</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={couplingStrength}
              onChange={e => setCouplingStrength(Number(e.target.value))}
              className="w-24 accent-teal-500 cursor-pointer"
            />
            <span className={`font-semibold tabular-nums w-8 ${headingText}`}>{couplingStrength}%</span>
          </label>
        </div>
      )}

      {showSoundDrawer && (
        <div
          className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200 shadow-xs'
          }`}
        >
          <div className="flex flex-wrap items-center gap-4">
            {(
              [
                { key: 'stereoBed' as const, label: 'Twin-Heart Hum' },
                { key: 'stereoHeartChimes' as const, label: 'Left/Right Heart Taps' },
                { key: 'syncAlerts' as const, label: 'In-Step Alert' },
                { key: 'pacerChime' as const, label: 'Exhale Bowl' }
              ] as const
            ).map(item => (
              <label key={item.key} className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={audioPrefs[item.key] && !masterMuted}
                  disabled={masterMuted}
                  onChange={e => onUpdateAudioPrefs({ [item.key]: e.target.checked })}
                  className="accent-teal-500"
                />
                <span className={headingText}>{item.label}</span>
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {activeAudioCount > 0 && (
              <button
                type="button"
                onClick={onSilenceAllAudio}
                className={`rounded-lg border px-2 py-1 text-[11px] ${
                  isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                }`}
              >
                Mute All
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSoundDrawer(false)}
              className={`rounded-lg border px-2 py-1 text-[11px] ${
                isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
              }`}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {bleError && (
        <div
          role="alert"
          className={`rounded-xl border px-3 py-1.5 text-xs ${
            isDarkMode ? 'bg-rose-950/35 border-rose-500/40 text-rose-200' : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          {bleError}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="TWO-HEART SYNC"
          caption="Combines steady timing lock and shared breathing wave between both hearts."
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-200'
                    : 'border-teal-500/60 bg-teal-50 text-teal-800'
                  : summary.tierTone === 'sky'
                    ? isDarkMode
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                      : 'border-sky-400 bg-sky-50 text-sky-900'
                    : summary.tierTone === 'amber'
                      ? isDarkMode
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        : 'border-amber-400 bg-amber-50 text-amber-900'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                        : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {summary.tierLabel}
            </span>
          }
          isDarkMode={isDarkMode}
        >
          <div className="h-[184px] sm:h-[200px] w-full relative">
            <CanvasStage
              mode="ondemand"
              redrawKey={`${summary.togetherSyncPct}-${summary.dialCaption}-${summary.tierTone}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Two-heart sync score circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Timing Lock</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.plvPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.plvPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Shared Rhythm Wave</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.rhythmMatchPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.rhythmMatchPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.togetherSyncPct}
                isDarkMode={isDarkMode}
                ariaLabel="Two-heart sync consistency segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <EyesClosedPulseFrame
            intensity={isLiveReady ? plvShown : 0}
            accentHex={antiPhase ? '#f59e0b' : '#10b981'}
            active={isLiveReady && plvShown >= 0.55}
            isDarkMode={isDarkMode}
          >
            <IntuitiveBentoCard
              title={stageTitle}
              caption={stageCaption}
              rightHeader={
                <span className={`text-[11px] font-medium tabular-nums ${subtleText}`}>
                  You {youBpm > 0 ? Math.round(youBpm) : '--'} · Partner {partnerBpm > 0 ? Math.round(partnerBpm) : '--'} bpm
                </span>
              }
              isDarkMode={isDarkMode}
            >
              {stageView === 'waves' ? (
                <div
                  className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
                  onPointerMove={onWavePointerMove}
                  onPointerLeave={onWavePointerLeave}
                >
                  <CanvasStage
                    onDraw={drawWaveObservatory}
                    maxFps={60}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Shared heart rhythm waves over 28 seconds"
                  />
                </div>
              ) : stageView === 'field3d' ? (
                <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                  <ThreeStage
                    onInit={onInit3D}
                    cameraPosition={[0, 1.35, 5.4]}
                    specLabel={`You ${youBpm > 0 ? Math.round(youBpm) : '--'} · Partner ${partnerBpm > 0 ? Math.round(partnerBpm) : '--'} bpm`}
                    heightClass="h-full"
                    isMinimized={isHidden}
                    isPowered={isPowered}
                  />
                </div>
              ) : (
                <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
                  <CanvasStage
                    onDraw={drawPhaseDial}
                    maxFps={60}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Sync and shared breathing compass"
                  />
                </div>
              )}
            </IntuitiveBentoCard>
          </EyesClosedPulseFrame>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="WHO IS LEADING" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.leadDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.leadSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="HEART RATES & STREAK" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.ratesDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.ratesSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Session Summary & Two-Heart Bests */}
      <div
        className={`rounded-2xl border min-w-0 ${
          isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200/95 shadow-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowSessionCard(v => !v)}
          aria-expanded={showSessionCard}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            Session Summary &amp; Two-Heart Bests
          </span>
          {showSessionCard ? <ChevronUp size={15} className={subtleText} /> : <ChevronDown size={15} className={subtleText} />}
        </button>

        {showSessionCard && (
          <div className="px-4 pb-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className={`flex flex-wrap items-center gap-3 tabular-nums ${subtleText}`}>
              <span>Together: <strong className={headingText}>{fmtMmSs(sessionReadySec)}</strong></span>
              <span>In step: <strong className={headingText}>{fmtMmSs(sessionDeepSec)}</strong></span>
              {records.bestDeepStreakSec > 0 && (
                <span>Best streak: <strong className={headingText}>{fmtMmSs(records.bestDeepStreakSec)}</strong></span>
              )}
              {records.sessionsLogged > 0 && (
                <span>Saved sessions: <strong className={headingText}>{records.sessionsLogged}</strong></span>
              )}
            </div>
            <button
              type="button"
              onClick={onResetSession}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium ${
                isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
              }`}
            >
              <RotateCcw size={11} />
              <span>Reset Session</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
