import React from 'react';
import {
  AlertTriangle,
  Bluetooth,
  Eye,
  EyeOff,
  Headphones,
  RotateCcw,
  Save,
  Square,
  Unplug,
  Users,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import type { DyadicContextTag } from '../../../types';
import type { DyadicMetrics, SimPartnerRegime } from '../../../services/dyadicSync';
import {
  DYADIC_MIN_OVERLAP_SEC,
  type DyadicPartnerSource,
  type DyadicPersonalRecords,
  type DyadicReadinessReport
} from '../../../services/dyadic_syncDsp';
import type { SensoryCueConfig } from '../../../services/sensoryCueEngine';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  DualLensPanel,
  MetricReadout,
  type MetricProvenance,
  type ScienceLens
} from '../../shared/DualLensCard';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { EyesClosedPulseFrame } from '../../shared/SensoryCueControls';
import { CalmText } from '../../shared/CalmText';

const fmtMmSs = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export interface DyadicSyncEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isConnected?: boolean;
  isIntuitive: boolean;
  lens: ScienceLens;
  signalNoisy: boolean;
  combinedArtifactRate: number;
  isLiveReady: boolean;
  readiness: DyadicReadinessReport;
  partnerSource: DyadicPartnerSource;
  circlePanel: React.ReactNode;
  onToggleCirclePanel: () => void;
  delayKnown: boolean;
  partnerDeviceName: string;
  bleStatus: string;
  bleBanner: React.ReactNode;
  bleError: string | null;
  isUnifiedPacerRunning: boolean;
  linkedPacerUi: { label: string; metaText: string } | null;
  cadenceRateBpm: number;
  showAudioDrawer: boolean;
  setShowAudioDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  activeAudioCount: number;
  masterMuted: boolean;
  audioButtonLabel: string;
  cueNotice: { label: string; detail: string; tone: 'emerald' | 'amber' | 'violet' } | null;
  setCueNotice: (v: null) => void;
  audioPrefs: { stereoBed: boolean; stereoHeartChimes: boolean; syncAlerts: boolean; pacerChime: boolean };
  cueCfg: SensoryCueConfig;
  onUpdateCueConfig: (patch: Partial<SensoryCueConfig>) => void;
  flashCueNotice: (label: string, detail: string, tone?: 'emerald' | 'amber' | 'violet') => void;
  simRegime: SimPartnerRegime;
  selectRegime: (r: SimPartnerRegime) => void;
  couplingStrength: number;
  setCouplingStrength: (v: number) => void;
  REGIME_OPTIONS_BY_LENS: Record<'INTUITIVE' | 'CLASSICAL', { value: SimPartnerRegime; label: string }[]>;
  CONTEXT_OPTIONS_BY_LENS: Record<'INTUITIVE' | 'CLASSICAL', { value: DyadicContextTag; label: string }[]>;
  CONTEXT_DESC_BY_LENS: Record<'INTUITIVE' | 'CLASSICAL', Record<DyadicContextTag, string>>;
  plvShown: number;
  cohShown: number;
  lagShown: number;
  stateShown: string;
  plvTier: 'LOW' | 'MID' | 'HIGH';
  dyadic: DyadicMetrics;
  specLabel3D: string;
  labels: { coh: string; plv: string; lag: string; hr: string };
  metricProvenance: MetricProvenance;
  stateText: string;
  leadLabel: string;
  subjectABpm: number;
  partnerBpm: number;
  sourcePairLabel: string;
  dyadicContext: DyadicContextTag;
  handleSetDyadicContext: (tag: DyadicContextTag) => void;
  sessionView: { readySec: number; deepSec: number; samples: number; meanPlv: number; bestDeepStreakSec: number };
  records: DyadicPersonalRecords;
  savedAt: number | null;
  realHardwareDyad: boolean;
  canSave: boolean;
  connectPartnerBle: () => void;
  useSimulatedPartner: () => void;
  handleToggleSharedPace: () => void;
  updateAudioPrefs: (patch: Partial<{ stereoBed: boolean; stereoHeartChimes: boolean; syncAlerts: boolean; pacerChime: boolean }>) => void;
  silenceAllAudio: () => void;
  handleInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  handleWavePointer: (e: React.PointerEvent<HTMLDivElement>) => void;
  clearWaveHover: () => void;
  drawWaveObservatory: (ctx: CanvasDrawContext) => void;
  drawPhaseDial: (ctx: CanvasDrawContext) => void;
  onOpenBreathPacer?: () => void;
  saveSession: () => void;
  resetSession: () => void;
  onPreviewHeartChimes: () => void;
  onPreviewSyncAlert: () => void;
  onPreviewPacerChime: () => void;
}

export const DyadicSyncEmpiricalBento: React.FC<DyadicSyncEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isConnected,
  isIntuitive,
  lens,
  signalNoisy,
  combinedArtifactRate,
  isLiveReady,
  readiness,
  partnerSource,
  circlePanel,
  onToggleCirclePanel,
  delayKnown,
  partnerDeviceName,
  bleStatus,
  bleBanner,
  bleError,
  isUnifiedPacerRunning,
  linkedPacerUi,
  cadenceRateBpm,
  showAudioDrawer,
  setShowAudioDrawer,
  activeAudioCount,
  masterMuted,
  audioButtonLabel,
  cueNotice,
  setCueNotice,
  audioPrefs,
  cueCfg,
  onUpdateCueConfig,
  simRegime,
  selectRegime,
  couplingStrength,
  setCouplingStrength,
  REGIME_OPTIONS_BY_LENS,
  CONTEXT_OPTIONS_BY_LENS,
  CONTEXT_DESC_BY_LENS,
  plvShown,
  cohShown,
  lagShown,
  stateShown,
  plvTier,
  dyadic,
  specLabel3D,
  labels,
  metricProvenance,
  stateText,
  leadLabel,
  subjectABpm,
  partnerBpm,
  sourcePairLabel,
  dyadicContext,
  handleSetDyadicContext,
  sessionView,
  records,
  savedAt,
  realHardwareDyad,
  canSave,
  connectPartnerBle,
  useSimulatedPartner,
  handleToggleSharedPace,
  updateAudioPrefs,
  silenceAllAudio,
  handleInit3D,
  handleWavePointer,
  clearWaveHover,
  drawWaveObservatory,
  drawPhaseDial,
  onOpenBreathPacer,
  saveSession,
  resetSession,
  onPreviewHeartChimes,
  onPreviewSyncAlert,
  onPreviewPacerChime
}) => {
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const panelClass = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';
  const btnClass = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
  }`;
  const props = { isPowered };
  const cadenceRef = { current: cadenceRateBpm };
  const sensoryCueEngine = { updateConfig: onUpdateCueConfig };
  const waveHoverRef = { current: null as null };
  const body = ``;
  void body;
  void waveHoverRef;
  return (
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate Notice (shown only when connected hardware strap is noisy) */}
        {signalNoisy && isConnected && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/35 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-500" />
              <span className="font-medium leading-snug">
                {isIntuitive
                  ? 'Signal noise detected — adjust your chest straps and stay still briefly. Sync streaks and logs are paused until beats settle.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — dyadic PLV streaks, history, and persistence paused until clean NN returns.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0">
              {combinedArtifactRate > 0 ? `${Math.round(combinedArtifactRate * 100)}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Warmup Progress Strip (honest progress instead of misleading zeros) */}
        {!isLiveReady && !signalNoisy && !readiness.isStale && (
          <div className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${panelClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${heading}`}>
                {readiness.status === 'WAITING_A'
                  ? isIntuitive
                    ? 'Waiting for your heartbeat signal...'
                    : 'Waiting for Subject A RR intervals...'
                  : readiness.status === 'WAITING_B'
                    ? isIntuitive
                      ? 'Waiting for partner heartbeat signal...'
                      : 'Waiting for Partner B RR intervals...'
                    : isIntuitive
                      ? `Listening to both hearts · about ${readiness.warmupRemainingSec} s until first sync reading`
                      : `Warming up dual-heart overlap · ~${readiness.warmupRemainingSec} s until first PLV & Welch coherence`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] shrink-0 ${subtle}`}>
                <CalmText>
                  {`A ${readiness.durationASec.toFixed(0)}s · B ${readiness.durationBSec.toFixed(0)}s / ${DYADIC_MIN_OVERLAP_SEC}s`}
                </CalmText>
              </span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, readiness.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Primary Action Strip: Partner Pairing, Unified Breath Pacer & Opt-In Audio Drawer */}
        <ModuleActionStrip
          left={
            <>
              {partnerSource === 'BLE_HRM_B' ? (
                <ActionToggleButton
                  active
                  onClick={useSimulatedPartner}
                  icon={<Unplug size={13} />}
                  label={`Disconnect ${partnerDeviceName || (isIntuitive ? 'partner' : 'Partner B')}`}
                  accent="rose"
                  isDarkMode={isDarkMode}
                />
              ) : partnerSource === 'REMOTE_PEER' ? null : (
                <ActionToggleButton
                  onClick={connectPartnerBle}
                  icon={<Bluetooth size={13} />}
                  label={
                    bleStatus === 'CONNECTING'
                      ? isIntuitive
                        ? 'Connecting...'
                        : 'Pairing...'
                      : isIntuitive
                        ? "Connect partner's strap"
                        : 'Pair Partner B Strap'
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  disabled={bleStatus === 'CONNECTING'}
                />
              )}
              <ActionToggleButton
                active={Boolean(circlePanel)}
                onClick={onToggleCirclePanel}
                icon={<Users size={13} />}
                label={partnerSource === 'REMOTE_PEER' ? 'Your Circle' : 'Invite Remote Partner'}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={isUnifiedPacerRunning}
                onClick={handleToggleSharedPace}
                icon={isUnifiedPacerRunning ? <Square size={11} /> : <Wind size={13} />}
                label={
                  isUnifiedPacerRunning
                    ? isIntuitive
                      ? `Stop breathing guide · ${linkedPacerUi?.label ?? ''}`
                      : `Shared Pace · ${linkedPacerUi?.label ?? 'Active'}`
                    : isIntuitive
                      ? `Breathe together (${cadenceRef.current.toFixed(1)}/m)`
                      : `Shared Pace (${cadenceRef.current.toFixed(1)}/m)`
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                title="Links directly to the app's unified central Breath Pacer (zero duplicate clocks)"
              />
            </>
          }
          right={
            <ActionToggleButton
              active={showAudioDrawer || activeAudioCount > 0}
              onClick={() => setShowAudioDrawer(v => !v)}
              icon={activeAudioCount > 0 && !masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
              label={audioButtonLabel}
              accent={masterMuted ? 'amber' : 'emerald'}
              isDarkMode={isDarkMode}
              title="Opt-in stereo audio layers — all sounds stay silent until enabled and follow Master Mute"
            />
          }
        />

        {circlePanel}

        {/* Inline Cue / Audio Status Notice */}
        {cueNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              cueNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            }`}
          >
            <span className="leading-snug min-w-0">
              <strong className="font-semibold">{cueNotice.label}</strong>
              <span> · {cueNotice.detail}</span>
            </span>
            <button
              type="button"
              onClick={() => setCueNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Opt-In Audio Drawer (Zero surprise sounds; synced to AudioArbiter Master Mute & Master Volume) */}
        {showAudioDrawer && (
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${
              isDarkMode ? 'border-slate-800 bg-slate-900/75' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold ${heading}`}>
                  {isIntuitive ? 'Optional Sound Feedback' : 'Opt-In Dyadic Audio & Master Volume'}
                </span>
                <span className={`text-[10px] ${subtle}`}>
                  {masterMuted
                    ? 'Global Master Mute is active. Unmute the app header audio icon to play sounds.'
                    : 'All layers start silent on load and suspend cleanly when minimized or powered off.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeAudioCount > 0 && (
                  <button type="button" onClick={silenceAllAudio} className={btnClass}>
                    <VolumeX size={11} /> Silence All
                  </button>
                )}
                <button type="button" onClick={() => setShowAudioDrawer(false)} className={btnClass}>
                  Done
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  key: 'stereoBed' as const,
                  title: isIntuitive ? 'Twin-Heart Stereo Hum' : 'Stereo Harmonic Bed',
                  sound: 'Left 144 Hz · Right 216 Hz',
                  when: isIntuitive
                    ? 'Soft continuous hum that settles into pure harmony as your hearts move in step.'
                    : 'Continuous L/R sine fifth converging as PLV rises, shifting to a fourth on anti-phase.',
                  preview: () => updateAudioPrefs({ stereoBed: !audioPrefs.stereoBed }),
                  previewLabel: audioPrefs.stereoBed && !masterMuted ? 'Stop' : 'Start'
                },
                {
                  key: 'stereoHeartChimes' as const,
                  title: isIntuitive ? 'Hear Both Heartbeats' : 'L/R Heartbeat Chimes',
                  sound: 'Left ear A · Right ear B',
                  when: isIntuitive
                    ? 'Gentle heartbeat tap in your left ear and partner beat in the right.'
                    : 'Stereo-panned pulse markers (-0.78 left Subject A, +0.78 right Partner B).',
                  preview: onPreviewHeartChimes,
                  previewLabel: 'Hear'
                },
                {
                  key: 'syncAlerts' as const,
                  title: isIntuitive ? 'In-Step Milestone Alert' : 'Deep Sync Lock Alert',
                  sound: 'Soft chord + calm voice',
                  when: isIntuitive
                    ? 'Plays once when your hearts lock in step (at most every 45 s).'
                    : 'Triggers on settled Deep Sync (PLV >= 0.75, Coh >= 70%), rate-limited to 45 s.',
                  preview: onPreviewSyncAlert,
                  previewLabel: 'Hear'
                },
                {
                  key: 'pacerChime' as const,
                  title: isIntuitive ? 'Shared Exhale Bowl' : 'Unified Pacer Exhale Chime',
                  sound: 'Soft L/R singing bowl',
                  when: isIntuitive
                    ? 'Gentle cue on each shared exhale when Breath Pacer is running.'
                    : 'Fires strictly on exhale onset of the unified central Breath Pacer.',
                  preview: onPreviewPacerChime,
                  previewLabel: 'Hear'
                }
              ].map(item => {
                const isOn = audioPrefs[item.key] && !masterMuted;
                return (
                  <div
                    key={item.key}
                    className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                      isOn
                        ? isDarkMode
                          ? 'border-emerald-500/40 bg-emerald-950/25'
                          : 'border-emerald-500/45 bg-emerald-50/60'
                        : isDarkMode
                          ? 'border-slate-800 bg-slate-950/50'
                          : 'border-slate-200 bg-slate-50/80'
                    }`}
                  >
                    <label className="flex items-start gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={isOn}
                        disabled={masterMuted}
                        onChange={e => updateAudioPrefs({ [item.key]: e.target.checked })}
                        className="mt-0.5 accent-emerald-500 disabled:opacity-40"
                      />
                      <span className="flex flex-col min-w-0">
                        <span className={`font-semibold leading-snug ${heading}`}>
                          {item.title} <span className={`font-normal ${subtle}`}>· {item.sound}</span>
                        </span>
                        <span className={`text-[10px] leading-snug ${subtle}`}>{item.when}</span>
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={item.preview}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                          : 'border-slate-300 text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <Headphones size={10} /> {item.previewLabel}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Synced Master Volume + Eyes-Closed Peripheral Halo */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${
                isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
              }`}
            >
              <ActionToggleButton
                active={cueCfg.visualPulseEnabled}
                onClick={() => sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })}
                icon={cueCfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
                label={`Visual Halo ${cueCfg.visualPulseEnabled ? 'On' : 'Off'}`}
                accent="amber"
                isDarkMode={isDarkMode}
                title="Toggle soft peripheral glow for eyes-closed practice"
              />
              <ActionRangeControl
                label="Master Volume"
                value={Math.round(cueCfg.masterVolume * 100)}
                min={0}
                max={100}
                step={5}
                valueLabel={`${Math.round(cueCfg.masterVolume * 100)}%`}
                onChange={v => sensoryCueEngine.updateConfig({ masterVolume: v / 100 })}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
            </div>
          </div>
        )}

        {/* Simulated Partner Regime Selector (only when Partner B is simulated) */}
        {partnerSource === 'SIM_COUPLED' && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
            <ActionSegmentedControl
              value={simRegime}
              onChange={selectRegime}
              options={REGIME_OPTIONS_BY_LENS[lens]}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel={isIntuitive ? 'How the simulated partner behaves' : 'Simulated partner pattern'}
            />
            <ActionRangeControl
              label={isIntuitive ? 'Pull' : 'Coupling'}
              value={couplingStrength}
              min={0}
              max={100}
              step={1}
              valueLabel={`${couplingStrength}%`}
              onChange={setCouplingStrength}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {bleBanner}
        {bleError && (
          <div
            role="alert"
            className={`text-xs font-mono border rounded-xl px-3 py-2 ${
              isDarkMode
                ? 'text-rose-200 bg-rose-950/35 border-rose-500/35'
                : 'text-rose-900 bg-rose-50 border-rose-300'
            }`}
          >
            {bleError}
          </div>
        )}

        {/* 3D Twin-Torus Field Visualization (Exploratory geometric metaphor driven by live PLV) */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[10px] font-mono">
            <span className={subtle}>
              {isIntuitive
                ? 'Live 3D visual of both heart rhythms'
                : '3D Twin-Torus Coupling Visual · Driven by Live PLV & Lead/Lag'}
            </span>
            <span className={isDarkMode ? 'text-amber-400/85' : 'text-amber-700'}>
              {isIntuitive ? 'Visual model' : 'Exploratory 3D Model'}
            </span>
          </div>
          <EyesClosedPulseFrame
            intensity={isLiveReady ? plvShown : 0}
            accentHex={stateShown === 'ANTI_PHASE' ? '#a78bfa' : '#10b981'}
            active={isLiveReady && plvShown >= 0.55}
            isDarkMode={isDarkMode}
          >
            <ThreeStage
              onInit={handleInit3D}
              cameraPosition={[0, 1.35, 5.4]}
              specLabel={specLabel3D}
              heightClass="h-60 sm:h-64"
              isMinimized={isHidden}
              isPowered={props.isPowered}
            />
          </EyesClosedPulseFrame>
        </div>

        {/* Responsive 60 fps Observatory Deck: Superfluid Dual Waves + History (left) | Phase Vector & Unified Breath Dial (right) */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_228px] gap-3 items-stretch min-w-0">
          <div
            className={`relative h-60 rounded-2xl border overflow-hidden cursor-crosshair min-w-0 ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-slate-200'
            }`}
            onPointerMove={handleWavePointer}
            onPointerLeave={clearWaveHover}
          >
            <CanvasStage
              onDraw={drawWaveObservatory}
              maxFps={60}
              isMinimized={isHidden}
              isPowered={props.isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Both heart waves over 28 seconds and how in step you have been over 2 minutes'
                  : 'Superfluid dual-heart band-passed waves and 2-minute PLV and cross-coherence history'
              }
            />
          </div>

          <div
            className={`rounded-2xl border p-2.5 flex flex-col items-center justify-between gap-2 min-w-0 ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="w-full flex items-center justify-between gap-2 px-1 text-[10px] font-mono">
              <span className={subtle}>{isIntuitive ? 'Phase Compass' : 'Phase Vector'}</span>
              <span className={isLiveReady ? heading : subtle}>
                {isLiveReady ? `Δφ ${Math.round(dyadic.phaseDiffDeg)}°` : '--'}
              </span>
            </div>

            <div className="w-full h-40 min-w-0">
              <CanvasStage
                onDraw={drawPhaseDial}
                maxFps={60}
                isMinimized={isHidden}
                isPowered={props.isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Phase compass showing whether hearts move together or opposite, with shared breathing guide'
                    : 'Dyadic phase difference vector dial with linked unified breath pacer orb'
                }
              />
            </div>

            <div
              className={`w-full flex flex-col items-center gap-1 pt-1.5 border-t ${
                isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
              }`}
            >
              <span className={`text-[10px] font-mono text-center leading-snug ${subtle}`}>
                {isUnifiedPacerRunning
                  ? `Breath Pacer · ${linkedPacerUi?.label ?? 'Running'} (${linkedPacerUi?.metaText ?? ''})`
                  : isIntuitive
                    ? 'Breath guide off'
                    : 'Unified Breath Pacer idle'}
              </span>
              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`text-[10px] font-medium hover:underline ${
                    isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                  }`}
                >
                  {isIntuitive ? 'Open Breathing Studio' : 'Open Breath Pacer Studio'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 4 Telemetry Metrics with Explicit Provenance (NEVER labels simulated data as MEASURED) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={labels.coh}
            value={isLiveReady ? Math.round(cohShown) : '--'}
            unit={isLiveReady ? '%' : undefined}
            provenance={metricProvenance}
            sublabel={isLiveReady ? stateText : `Warmup ${readiness.warmupPct}%`}
            tooltip={
              isIntuitive
                ? 'How closely both heart-rate waves share the same rhythm over the last minute.'
                : 'Bias-corrected Welch magnitude-squared cross-spectral coherence (0.04-0.26 Hz, 3x 50%-overlap Hann segments).'
            }
            accentColor={isLiveReady && cohShown >= 70 ? '#10b981' : isDarkMode ? '#22d3ee' : '#0891b2'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.plv}
            value={isLiveReady ? plvShown.toFixed(2) : '--'}
            provenance={metricProvenance}
            sublabel={
              !isLiveReady
                ? isIntuitive
                  ? 'waiting for overlap'
                  : `need ${DYADIC_MIN_OVERLAP_SEC} s overlap`
                : isIntuitive
                  ? dyadic.antiPhase
                    ? 'opposite rhythm'
                    : 'out of 1.00'
                  : `Δφ ${Math.round(dyadic.phaseDiffDeg)}°`
            }
            tooltip={
              isIntuitive
                ? 'Measures how steadily the timing between your two heart waves stays locked (0.00 to 1.00).'
                : 'Band-limited analytic (Hilbert) Phase-Locking Value across the interior of the 64 s shared-clock window.'
            }
            accentColor={
              !isLiveReady
                ? undefined
                : dyadic.antiPhase
                  ? '#a78bfa'
                  : plvTier === 'HIGH'
                    ? '#f59e0b'
                    : undefined
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.lag}
            value={isLiveReady && delayKnown ? `${lagShown > 0 ? '+' : ''}${lagShown.toFixed(1)}` : '--'}
            unit={isLiveReady && delayKnown ? 's' : undefined}
            provenance={metricProvenance}
            sublabel={leadLabel}
            tooltip={
              isIntuitive
                ? 'Shows whose heart rhythm shifts first when both waves move together.'
                : 'Peak normalized cross-correlation lag within +/-4 s (+ means Subject A leads Partner B).'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.hr}
            value={`${subjectABpm > 0 ? Math.round(subjectABpm) : '--'} / ${partnerBpm > 0 ? Math.round(partnerBpm) : '--'}`}
            unit={isIntuitive ? 'beats/min' : 'BPM'}
            provenance={metricProvenance}
            sublabel={sourcePairLabel}
            tooltip={
              isIntuitive
                ? 'Live heart rate for you (left) and your partner (right).'
                : 'Instantaneous heart rate for Subject A / Partner B. Marked Measured only when both straps are live hardware.'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Inline Interaction Context Tagging (Tri-Lens Parity) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
            isDarkMode ? 'bg-slate-950/50 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="space-y-0.5 min-w-[min(210px,100%)] flex-1">
            <div className={`text-[10px] font-mono uppercase tracking-wider ${subtle}`}>
              {isIntuitive ? 'What are you doing together?' : 'Interaction Context Tag'}
            </div>
            <div className={`text-[11px] leading-snug ${subtle}`}>
              {CONTEXT_DESC_BY_LENS[lens][dyadicContext]}
            </div>
          </div>
          <ActionSegmentedControl<DyadicContextTag>
            ariaLabel="Interaction context tag"
            value={dyadicContext}
            onChange={handleSetDyadicContext}
            accent="cyan"
            isDarkMode={isDarkMode}
            options={CONTEXT_OPTIONS_BY_LENS[lens]}
          />
        </div>

        {/* Session Summary & Real-Hardware-Only Persistence Footer */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
            isDarkMode ? 'border-slate-800 text-slate-300 bg-slate-950/35' : 'border-slate-200 text-slate-700 bg-white'
          }`}
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-mono tabular-nums leading-snug">
              {isIntuitive ? 'Together' : 'Session'} {fmtMmSs(sessionView.readySec)} ·{' '}
              {isIntuitive ? 'in step' : 'Deep Sync'} {fmtMmSs(sessionView.deepSec)} ·{' '}
              {isIntuitive ? 'average' : 'mean PLV'}{' '}
              {sessionView.samples > 0 ? sessionView.meanPlv.toFixed(2) : '--'}
            </span>
            {records.bestDeepStreakSec > 0 && (
              <span className={`text-[10px] font-mono tabular-nums ${subtle}`}>
                {isIntuitive ? 'Live two-heart bests' : 'Real Two-Sensor Records'}: streak{' '}
                {fmtMmSs(records.bestDeepStreakSec)} · mean PLV {records.bestMeanPlv.toFixed(2)} · total{' '}
                {fmtMmSs(records.totalDeepSyncSec)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <ActionToggleButton
              onClick={saveSession}
              icon={<Save size={13} />}
              label={
                savedAt
                  ? isIntuitive
                    ? 'Saved'
                    : 'Saved to Memory'
                  : !realHardwareDyad
                    ? isIntuitive
                      ? 'Two Live Hearts Only'
                      : 'Two Live Sensors Only'
                    : isIntuitive
                      ? 'Save this session'
                      : 'Save to Coherence Memory'
              }
              accent="emerald"
              active={Boolean(savedAt)}
              disabled={!canSave}
              isDarkMode={isDarkMode}
              title={
                !realHardwareDyad
                  ? 'Sessions are logged when both hearts are on live sensors, in the same room or in a circle.'
                  : signalNoisy
                    ? 'Wait for beat artifacts to settle below 20% before logging.'
                    : canSave
                      ? isIntuitive
                        ? 'Save this two-heart session to your local log'
                        : 'Log this measured dyad session (tagged Dyadic)'
                      : 'Available after 1 minute of clean readings from both hearts'
              }
            />
            <ActionToggleButton
              onClick={resetSession}
              icon={<RotateCcw size={13} />}
              label={isIntuitive ? 'Reset' : 'New Session'}
              isDarkMode={isDarkMode}
            />
          </div>
        </div>

        <DualLensPanel
          laymanTitle="Are our hearts in step?"
          laymanBody="When two people sit close and breathe together, their heart rhythms can start rising and falling at the same time. This lab reads both heartbeats and shows how closely they move together, who is leading, and when they move in opposite directions."
          laymanTakeaway="Breathing out together with the shared pacer is the simplest way to bring two heart rhythms into step."
          classicalTitle="Interpersonal Cross-Spectral HRV & Phase-Locking Value (PLV)"
          classicalBody="Both RR tachograms are placed on a shared wall-clock time base and resampled to 2 Hz over a 64 s window, linearly detrended and band-limited to 0.04-0.26 Hz. PLV is computed from the band-limited analytic (Hilbert) phases; coherence is Welch-averaged magnitude-squared coherence (3 x 50%-overlap Hann segments, bias-corrected); lead/lag is the peak of the normalized cross-correlation (+/-4 s), with inverted coupling reported as anti-phase. Freshness (>8 s), skew (>6 s), and SQI (>20% beat artifacts) gate streaks and real-hardware-only persistence."
          classicalFormula="PLV = (1/N) |Σ exp(i(φ_A[n] − φ_B[n]))| · C_AB(f) = |⟨S_AB⟩|² / (⟨S_AA⟩⟨S_BB⟩)"
          frontierTitle="Interpersonal Toroidal Field Interference & Bio-Entrainment"
          frontierBody="HeartMath and Palantzas & Anagnostouli (2026) investigate how two nearby hearts' electromagnetic and acoustic rhythms interact during empathetic connection, visualized here as an exploratory twin-torus field merging into a vesica bridge as PLV approaches 1.0, tilting toward whichever heart leads, and shifting violet under anti-phase (destructive) locking."
          frontierCitation="McCraty (HeartMath) The Energetic Heart · Palantzas & Anagnostouli (Sensors 2026, PMC12986840)"
          isDarkMode={isDarkMode}
        />
      </div>
  );
};
