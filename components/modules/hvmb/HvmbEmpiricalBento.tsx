import React from 'react';
import {
  Award,
  Camera,
  GitBranch,
  Layers,
  Pause,
  Play,
  Radio,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Wind,
  Zap
} from 'lucide-react';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import type { HvmbMetrics } from '../../../types';
import type {
  HvmbPersonalRecords,
  HvmbPhaseId,
  HvmbProvenanceReport,
  HvmbSqiGate,
  HvmbWarmupStatus
} from '../../../services/hvmb_heartDsp';
import type { SegmentFocus } from './hvmbAnatomy';

export interface HvmbEmpiricalCameraPreset {
  id: 'OBLIQUE' | 'SEPTUM' | 'APEX' | 'BASE' | 'DISSECTION';
  empiricalLabel: string;
  intuitiveLabel: string;
  pos: [number, number, number];
  target: [number, number, number];
}

export interface HvmbEmpiricalPhaseInfo {
  id: HvmbPhaseId;
  intuitiveLabel: string;
  empiricalLabel: string;
  intuitiveShort: string;
  empiricalShort: string;
  intuitiveDesc: string;
  empiricalDesc: string;
}

export interface HvmbEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  hvmb: HvmbMetrics;
  safeRrMs: number;
  chestRespValid: boolean;
  chestRespBpm?: number;
  explodeRatio: number;
  segmentFocus: SegmentFocus;
  showDtMri: boolean;
  showPurkinje: boolean;
  showBloodVortex: boolean;
  showScalarField: boolean;
  wireframeMode: boolean;
  animateBeat: boolean;
  scrubPhase: number;
  activePreset: HvmbEmpiricalCameraPreset['id'];
  cameraPresets: HvmbEmpiricalCameraPreset[];
  phases: HvmbEmpiricalPhaseInfo[];
  scrubbedPhaseInfo: HvmbEmpiricalPhaseInfo;
  audioPrefs: { valveAudio: boolean; spokenStages: boolean };
  showAudioDrawer: boolean;
  masterMuted: boolean;
  audioNotice: string | null;
  activeAudioCount: number;
  audioButtonLabel: string;
  sqiGate: HvmbSqiGate;
  warmup: HvmbWarmupStatus;
  provenance: HvmbProvenanceReport;
  provenanceLabel: string;
  specLabel: string;
  showLiveMetrics: boolean;
  stateMeta: { color: string; label: string };
  records: HvmbPersonalRecords;
  currentStreakSec: number;
  canLinkPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPacerRate?: number;
  panelSurface: string;
  mutedText: string;
  subtleText: string;
  strongText: string;
  timelineDraggingRef: React.MutableRefObject<boolean>;
  copy: {
    segAll: string;
    segBasal: string;
    segApical: string;
    segSeptum: string;
    btnFibers: string;
    btnFibersTitle: string;
    btnSpark: string;
    btnSparkTitle: string;
    btnVortex: string;
    btnVortexTitle: string;
    btnScalar: string;
    btnScalarTitle: string;
    btnOutline: string;
    liveBtn: string;
    pausedBtn: string;
    unwrapLabel: string;
    stageHeading: string;
    stageHint: string;
    resumeLive: string;
    legendRb: string;
    legendLb: string;
    legendDs: string;
    legendAs: string;
    legendRv: string;
    twistScaleNote: string;
    stateStandby: string;
    stateWarmup: string;
    qtcFLabel: string;
    qtcFSub: string;
    qtcFTip: string;
    qtcBLabel: string;
    qtcBSubPrefix: string;
    qtcBTip: string;
    qrsLabel: string;
    qrsSub: string;
    qrsTip: string;
    twistLabel: string;
    twistTip: string;
    loopLabel: string;
    loopTip: string;
    scalarLabel: string;
    scalarTip: string;
    sqiMotionNotice: string;
    sqiArtifactNotice: string;
    pacerStartLabel: string;
    pacerRunningPrefix: string;
    timelineTitle: string;
    timelineHint: string;
    audioTitle: string;
    audioValveTitle: string;
    audioValveDesc: string;
    audioVoiceTitle: string;
    audioVoiceDesc: string;
  };
  onSetExplodeRatio: (v: number) => void;
  onSelectCameraPreset: (preset: HvmbEmpiricalCameraPreset) => void;
  onSetSegmentFocus: (v: SegmentFocus) => void;
  onToggleDtMri: () => void;
  onTogglePurkinje: () => void;
  onToggleBloodVortex: () => void;
  onToggleScalarField: () => void;
  onToggleWireframe: () => void;
  onBreathPacerAction: () => void;
  onToggleAudioDrawer: () => void;
  onSilenceAllAudio: () => void;
  onUpdateAudioPrefs: (patch: Partial<{ valveAudio: boolean; spokenStages: boolean }>) => void;
  onPreviewValvePair: () => void;
  onPreviewVoice: () => void;
  onTogglePlay: () => void;
  onResumeLive: () => void;
  onSelectStage: (stage: HvmbEmpiricalPhaseInfo) => void;
  onScrubPhase: (v: number) => void;
  onScrubTimelinePointer: (e: React.PointerEvent<HTMLDivElement>) => void;
  onInitScene: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDrawCycleTimeline: (ctx: CanvasDrawContext) => void;
}

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const HvmbEmpiricalBento: React.FC<HvmbEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  hvmb,
  safeRrMs,
  chestRespValid,
  chestRespBpm,
  explodeRatio,
  segmentFocus,
  showDtMri,
  showPurkinje,
  showBloodVortex,
  showScalarField,
  wireframeMode,
  animateBeat,
  scrubPhase,
  activePreset,
  cameraPresets,
  phases,
  scrubbedPhaseInfo,
  audioPrefs,
  showAudioDrawer,
  masterMuted,
  audioNotice,
  activeAudioCount,
  audioButtonLabel,
  sqiGate,
  warmup,
  provenance,
  provenanceLabel,
  specLabel,
  showLiveMetrics,
  stateMeta,
  records,
  currentStreakSec,
  canLinkPacer,
  linkedPacerRunning,
  linkedPacerRate,
  panelSurface,
  mutedText,
  subtleText,
  strongText,
  timelineDraggingRef,
  copy,
  onSetExplodeRatio,
  onSelectCameraPreset,
  onSetSegmentFocus,
  onToggleDtMri,
  onTogglePurkinje,
  onToggleBloodVortex,
  onToggleScalarField,
  onToggleWireframe,
  onBreathPacerAction,
  onToggleAudioDrawer,
  onSilenceAllAudio,
  onUpdateAudioPrefs,
  onPreviewValvePair,
  onPreviewVoice,
  onTogglePlay,
  onResumeLive,
  onSelectStage,
  onScrubPhase,
  onScrubTimelinePointer,
  onInitScene,
  onDrawCycleTimeline
}) => (
  <div className="flex flex-col gap-3.5 min-w-0">
    {sqiGate.gated && warmup.hasActiveSignal && (
      <div
        role="status"
        className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
          isDarkMode
            ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
            : 'border-amber-400 bg-amber-50 text-amber-900'
        }`}
      >
        <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
          <ShieldAlert
            size={14}
            className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}
          />
          <span className="font-medium leading-snug break-words min-w-0">
            {sqiGate.reason === 'EXCESSIVE_MOTION' ? copy.sqiMotionNotice : copy.sqiArtifactNotice}
          </span>
        </div>
        <span className="font-mono text-[10px] shrink-0">
          {sqiGate.reason === 'EXCESSIVE_MOTION'
            ? 'Motion gated'
            : sqiGate.artifactPct > 0
              ? `${sqiGate.artifactPct}% artifacts`
              : 'Epoch gated'}
        </span>
      </div>
    )}

    <ThreeStage
      onInit={onInitScene}
      cameraPosition={[0.52, 0.65, 5.1]}
      cameraTarget={[0.05, -0.05, 0]}
      backgroundHex={0x070a10}
      fogDensity={0.030}
      isMinimized={isHidden}
      isPowered={isPowered}
      heightClass="h-[380px]"
      specLabel={specLabel}
      controlsDock={
        <>
          <label className={`flex items-center gap-2 text-[11px] font-mono ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
            <span className="whitespace-nowrap">{copy.unwrapLabel}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={explodeRatio}
              onChange={e => onSetExplodeRatio(parseFloat(e.target.value))}
              className="w-24 accent-cyan-500 cursor-pointer"
            />
            <span className={`w-8 text-right tabular-nums ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700 font-semibold'}`}>
              {Math.round(explodeRatio * 100)}%
            </span>
          </label>

          <span className={`hidden sm:inline ${isDarkMode ? 'text-slate-700' : 'text-slate-300'}`} aria-hidden="true">|</span>

          <div className="flex items-center gap-1 flex-wrap justify-center">
            <Camera size={12} className={`mr-0.5 shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} />
            {cameraPresets.map(preset => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectCameraPreset(preset)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 border ${
                  activePreset === preset.id
                    ? isDarkMode
                      ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                      : 'bg-cyan-50 border-cyan-500 text-cyan-900 font-semibold'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                      : 'bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                {preset.empiricalLabel}
              </button>
            ))}
          </div>
        </>
      }
    />

    <ModuleActionStrip
      left={
        <>
          <ActionSegmentedControl<SegmentFocus>
            options={[
              { value: 'ALL', label: copy.segAll },
              { value: 'BASAL', label: copy.segBasal },
              { value: 'APICAL', label: copy.segApical },
              { value: 'SEPTUM', label: copy.segSeptum }
            ]}
            value={segmentFocus}
            onChange={onSetSegmentFocus}
            accent="rose"
            isDarkMode={isDarkMode}
            ariaLabel="Isolate myocardial band segment"
          />

          <ActionToggleButton
            active={showDtMri}
            onClick={onToggleDtMri}
            icon={<GitBranch size={12} />}
            label={copy.btnFibers}
            accent="emerald"
            isDarkMode={isDarkMode}
            title={copy.btnFibersTitle}
          />

          <ActionToggleButton
            active={showPurkinje}
            onClick={onTogglePurkinje}
            icon={<Zap size={12} />}
            label={copy.btnSpark}
            accent="amber"
            isDarkMode={isDarkMode}
            title={copy.btnSparkTitle}
          />

          <ActionToggleButton
            active={showBloodVortex}
            onClick={onToggleBloodVortex}
            icon={<Wind size={12} />}
            label={copy.btnVortex}
            accent="cyan"
            isDarkMode={isDarkMode}
            title={copy.btnVortexTitle}
          />

          <ActionToggleButton
            active={showScalarField}
            onClick={onToggleScalarField}
            icon={<Sparkles size={12} />}
            label={copy.btnScalar}
            accent="violet"
            isDarkMode={isDarkMode}
            title={copy.btnScalarTitle}
          />

          <ActionToggleButton
            active={wireframeMode}
            onClick={onToggleWireframe}
            icon={<Layers size={12} />}
            label={copy.btnOutline}
            accent="violet"
            isDarkMode={isDarkMode}
          />
        </>
      }
      right={
        <>
          {canLinkPacer && (
            <ActionToggleButton
              active={linkedPacerRunning}
              onClick={onBreathPacerAction}
              icon={<Wind size={12} />}
              label={
                linkedPacerRunning
                  ? `${copy.pacerRunningPrefix}${linkedPacerRate ? ` ${linkedPacerRate.toFixed(1)}/m` : ' On'}`
                  : copy.pacerStartLabel
              }
              accent="violet"
              isDarkMode={isDarkMode}
              title="Start the unified Breath Pacer near 6 breaths/min (0.10 Hz) to stabilize beat-to-beat coupling"
            />
          )}

          <ActionToggleButton
            active={showAudioDrawer || (activeAudioCount > 0 && !masterMuted)}
            onClick={onToggleAudioDrawer}
            icon={masterMuted || activeAudioCount === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
            label={audioButtonLabel}
            accent={masterMuted ? 'rose' : 'emerald'}
            isDarkMode={isDarkMode}
            title="Opt-in S1/S2 valve sound & stage walkthrough -- silent by default"
          />

          <ActionToggleButton
            active={!animateBeat}
            onClick={onTogglePlay}
            icon={animateBeat ? <Pause size={12} /> : <Play size={12} />}
            label={animateBeat ? copy.liveBtn : copy.pausedBtn}
            accent="emerald"
            isDarkMode={isDarkMode}
            title="Pause live beat to scrub manually through QRS excitation, systolic wringing, and IVR suction"
          />
        </>
      }
    />

    {showAudioDrawer && (
      <div
        className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] min-w-0 ${
          isDarkMode ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col min-w-0">
            <span className={`font-semibold leading-snug break-words ${strongText}`}>{copy.audioTitle}</span>
            <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
              {masterMuted
                ? 'Global app master mute is active -- unmute app audio to hear valve cadence or voice notes.'
                : 'All audio stays off by default. Suspends cleanly when minimized, hidden, or powered off.'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {activeAudioCount > 0 && (
              <button
                type="button"
                onClick={onSilenceAllAudio}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                    : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
                }`}
              >
                <VolumeX size={11} />
                <span>Silence All</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleAudioDrawer}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                  : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
              }`}
            >
              Done
            </button>
          </div>
        </div>

        {audioNotice && (
          <div
            role="status"
            className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-mono ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            {audioNotice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div
            className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
              audioPrefs.valveAudio && !masterMuted
                ? isDarkMode
                  ? 'border-emerald-500/40 bg-emerald-950/20'
                  : 'border-emerald-500/50 bg-emerald-50/50'
                : isDarkMode
                  ? 'border-slate-800 bg-slate-950/50'
                  : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <label className="flex items-start gap-2 cursor-pointer min-w-0">
              <input
                type="checkbox"
                checked={audioPrefs.valveAudio && !masterMuted}
                onChange={e => onUpdateAudioPrefs({ valveAudio: e.target.checked })}
                className="mt-0.5 accent-emerald-500 shrink-0"
              />
              <span className="flex flex-col min-w-0">
                <span className={`font-semibold leading-snug break-words ${strongText}`}>
                  {copy.audioValveTitle}
                </span>
                <span className={`text-[10px] leading-snug mt-0.5 break-words ${mutedText}`}>
                  {copy.audioValveDesc}
                </span>
              </span>
            </label>
            <button
              type="button"
              onClick={onPreviewValvePair}
              className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
              }`}
            >
              Hear
            </button>
          </div>

          <div
            className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
              audioPrefs.spokenStages && !masterMuted
                ? isDarkMode
                  ? 'border-emerald-500/40 bg-emerald-950/20'
                  : 'border-emerald-500/50 bg-emerald-50/50'
                : isDarkMode
                  ? 'border-slate-800 bg-slate-950/50'
                  : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <label className="flex items-start gap-2 cursor-pointer min-w-0">
              <input
                type="checkbox"
                checked={audioPrefs.spokenStages && !masterMuted}
                onChange={e => onUpdateAudioPrefs({ spokenStages: e.target.checked })}
                className="mt-0.5 accent-emerald-500 shrink-0"
              />
              <span className="flex flex-col min-w-0">
                <span className={`font-semibold leading-snug break-words ${strongText}`}>
                  {copy.audioVoiceTitle}
                </span>
                <span className={`text-[10px] leading-snug mt-0.5 break-words ${mutedText}`}>
                  {copy.audioVoiceDesc}
                </span>
              </span>
            </label>
            <button
              type="button"
              onClick={onPreviewVoice}
              className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
              }`}
            >
              Hear
            </button>
          </div>
        </div>
      </div>
    )}

    <div className={`px-3 py-2.5 rounded-lg border flex flex-col gap-2.5 min-w-0 ${panelSurface}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <span className={`text-[11px] mr-1 whitespace-nowrap ${mutedText}`}>{copy.stageHeading}</span>
          {phases.map(stage => {
            const isSelected = !animateBeat && scrubbedPhaseInfo.id === stage.id;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => onSelectStage(stage)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 border ${
                  isSelected
                    ? isDarkMode
                      ? 'bg-cyan-500/20 border-cyan-500/45 text-cyan-200'
                      : 'bg-cyan-50 border-cyan-500 text-cyan-900'
                    : isDarkMode
                      ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
                }`}
              >
                {stage.empiricalLabel}
              </button>
            );
          })}
        </div>

        {animateBeat ? (
          <span className={`text-[11px] font-mono leading-snug break-words ${subtleText}`}>{copy.stageHint}</span>
        ) : (
          <button
            type="button"
            onClick={onResumeLive}
            className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
              isDarkMode
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            {copy.resumeLive}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono min-w-0">
          <span className={`leading-snug break-words ${mutedText}`}>{copy.timelineTitle}</span>
          <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ${subtleText}`}>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-0.5 bg-amber-400 inline-block" />
              <span>QRS</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-0.5 bg-cyan-400 inline-block" />
              <span>Wringing</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-0.5 bg-emerald-400 inline-block" />
              <span>IVR Recoil</span>
            </span>
          </div>
        </div>
        <div
          className={`w-full h-[68px] rounded-md overflow-hidden border cursor-ew-resize touch-none ${
            isDarkMode ? 'border-slate-800/90 bg-[#05080f]' : 'border-slate-200 bg-white'
          }`}
          onPointerDown={e => {
            timelineDraggingRef.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            onScrubTimelinePointer(e);
          }}
          onPointerMove={e => {
            if (timelineDraggingRef.current) onScrubTimelinePointer(e);
          }}
          onPointerUp={e => {
            timelineDraggingRef.current = false;
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          }}
          onPointerCancel={() => {
            timelineDraggingRef.current = false;
          }}
          title={copy.timelineHint}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={onDrawCycleTimeline}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={copy.timelineTitle}
          />
        </div>
      </div>

      {!animateBeat && (
        <div className={`pt-2 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
            <span className={`leading-snug break-words min-w-0 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              {scrubbedPhaseInfo.empiricalDesc}
            </span>
            <span className={`font-mono tabular-nums shrink-0 ${mutedText}`}>
              {Math.round(scrubPhase * 100)}% · {Math.round(scrubPhase * safeRrMs)} ms
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={0.99}
            step={0.01}
            value={scrubPhase}
            onChange={e => onScrubPhase(parseFloat(e.target.value))}
            aria-label="Scrub cardiac cycle phase"
            className="w-full h-1.5 cursor-pointer accent-cyan-400"
          />
        </div>
      )}

      <div className={`flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono min-w-0 ${mutedText}`}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1.5 rounded-xs bg-[#e11d48]" />
            <span>{copy.legendRb}</span>
          </span>
          <span className={subtleText} aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1.5 rounded-xs bg-[#fb7185]" />
            <span>{copy.legendLb}</span>
          </span>
          <span className={subtleText} aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1.5 rounded-xs bg-[#06b6d4]" />
            <span>{copy.legendDs}</span>
          </span>
          <span className={subtleText} aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1.5 rounded-xs bg-[#f59e0b]" />
            <span>{copy.legendAs}</span>
          </span>
          <span className={subtleText} aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-1.5 rounded-xs bg-[#6366f1]" />
            <span>{copy.legendRv}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] min-w-0">
          <span
            className={`inline-flex items-center gap-1 leading-snug break-words ${
              provenance.mode === 'POLAR_ECG_SCG'
                ? isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                : provenance.mode === 'POLAR_ECG_ONLY'
                  ? isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                  : provenance.mode === 'SIMULATOR'
                    ? isDarkMode ? 'text-amber-400' : 'text-amber-700'
                    : mutedText
            }`}
          >
            <Radio size={10} className="shrink-0" />
            <span>{provenanceLabel}</span>
          </span>
          {chestRespValid && (
            <>
              <span className={subtleText} aria-hidden="true">·</span>
              <span className={mutedText}>Chest Resp {chestRespBpm!.toFixed(1)}/m</span>
            </>
          )}
          {records.longestCoherentStreakSec > 0 && provenance.isRealHardware && (
            <>
              <span className={subtleText} aria-hidden="true">·</span>
              <span
                className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-cyan-300' : 'text-cyan-800'}`}
                title="Best coherent spiral streak saved strictly from connected real Polar H10 sessions"
              >
                <Award size={10} className="shrink-0" />
                <span>HW Best {fmtDuration(records.longestCoherentStreakSec)}</span>
              </span>
            </>
          )}
          <span className={subtleText} aria-hidden="true">·</span>
          <span className={`leading-snug break-words ${subtleText}`}>{copy.twistScaleNote}</span>
        </div>
      </div>
    </div>

    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 min-w-0">
      <MetricReadout
        label={copy.qtcFLabel}
        value={showLiveMetrics && hvmb.qtcFridericia > 0 ? hvmb.qtcFridericia.toFixed(0) : '--'}
        unit="ms"
        sublabel={
          !warmup.hasActiveSignal
            ? copy.stateStandby
            : !warmup.isWarmedUp
              ? `${warmup.beatsCollected}/${warmup.beatsRequired} QRS`
              : hvmb.qtcFridericia <= 0
                ? 'No raw ECG stream'
                : records.restingQtcFMs > 0 && provenance.isRealHardware
                  ? `${copy.qtcFSub} · ref ${records.restingQtcFMs}`
                  : copy.qtcFSub
        }
        tooltip={copy.qtcFTip}
        provenance={provenance.ecgProvenance}
        isDarkMode={isDarkMode}
      />

      <MetricReadout
        label={copy.qtcBLabel}
        value={showLiveMetrics && hvmb.qtcBazett > 0 ? hvmb.qtcBazett.toFixed(0) : '--'}
        unit="ms"
        sublabel={
          showLiveMetrics && hvmb.rawQtMs > 0
            ? `${copy.qtcBSubPrefix} ${hvmb.rawQtMs.toFixed(0)} ms`
            : !warmup.hasActiveSignal
              ? copy.stateStandby
              : !warmup.isWarmedUp
                ? copy.stateWarmup
                : 'No raw ECG stream'
        }
        tooltip={copy.qtcBTip}
        provenance={provenance.ecgProvenance}
        isDarkMode={isDarkMode}
      />

      <MetricReadout
        label={copy.qrsLabel}
        value={showLiveMetrics && hvmb.qrsDuration > 0 ? hvmb.qrsDuration.toFixed(0) : '--'}
        unit="ms"
        sublabel={
          !warmup.hasActiveSignal
            ? copy.stateStandby
            : !warmup.isWarmedUp
              ? copy.stateWarmup
              : hvmb.qrsDuration <= 0
                ? 'No raw ECG stream'
                : copy.qrsSub
        }
        tooltip={copy.qrsTip}
        provenance={provenance.ecgProvenance}
        isDarkMode={isDarkMode}
      />

      <MetricReadout
        label={copy.twistLabel}
        value={showLiveMetrics && hvmb.apicalTwistDeg > 0 ? hvmb.apicalTwistDeg.toFixed(1) : '--'}
        unit="°"
        sublabel={
          !showLiveMetrics
            ? !warmup.hasActiveSignal
              ? copy.stateStandby
              : copy.stateWarmup
            : provenance.hasMeasuredScg && hvmb.shearThrustRatio
              ? `SCG-scaled · XY/Z ${hvmb.shearThrustRatio.toFixed(2)}x`
              : 'Modeled CCW (1x scale)'
        }
        tooltip={copy.twistTip}
        provenance={provenance.twistProvenance}
        accentColor="#38bdf8"
        isDarkMode={isDarkMode}
      />

      <MetricReadout
        label={copy.loopLabel}
        value={showLiveMetrics && hvmb.basalCoilRatio > 0 ? hvmb.basalCoilRatio.toFixed(2) : '--'}
        unit="ratio"
        sublabel={
          !showLiveMetrics
            ? !warmup.hasActiveSignal
              ? copy.stateStandby
              : copy.stateWarmup
            : hvmb.pepMs && hvmb.lvetMs
              ? `${provenance.hasMeasuredScg ? 'SCG PEP' : 'Model PEP'} ${hvmb.pepMs} / Est. LVET ${hvmb.lvetMs}ms`
              : 'RB+LB vs DS+AS'
        }
        tooltip={copy.loopTip}
        provenance={provenance.loopBalanceProvenance}
        isDarkMode={isDarkMode}
      />

      <MetricReadout
        label={copy.scalarLabel}
        value={showLiveMetrics ? hvmb.scalarCancellationIndex.toFixed(0) : '--'}
        unit="%"
        sublabel={
          !showLiveMetrics
            ? !warmup.hasActiveSignal
              ? copy.stateStandby
              : `${warmup.warmupPct}%`
            : currentStreakSec > 0
              ? `${stateMeta.label} · ${fmtDuration(currentStreakSec)}`
              : stateMeta.label
        }
        tooltip={copy.scalarTip}
        provenance={provenance.scalarProvenance}
        accentColor={stateMeta.color}
        isDarkMode={isDarkMode}
      />
    </div>

    <DualLensPanel
      laymanTitle="Your Heart Squeezes Like Wringing Out a Wet Towel"
      laymanBody="Rather than simply squeezing like a balloon, your heart muscle wraps in opposing spiral layers. On every beat an electrical spark fires down the center wall, the upper ring tightens, the spiral layers wring counter-clockwise to launch blood upward, and then the outer spiral springs back open to pull fresh blood inside. Live chest-strap timing anchors the beat speed and electrical reset, while the wringing angle shown is a live physical model."
      laymanTakeaway="Intuitive cue: Smooth, unhurried exhales steady the timing between beats so the spiral squeeze and elastic refill flow cleanly."
      classicalTitle="DT-MRI Transmural Helical Architecture & Ventricular Mechanics"
      classicalBody="Poveda et al. (2013) used diffusion tensor MRI (DT-MRI) multiresolution tractography to show a continuous biventricular helical myocardial architecture whose fiber helix angle rotates smoothly across the wall from -60° (subepicardium) through 0° (mid-wall) to +60° (subendocardium), crossing at ~120° across the interventricular septum. Electrical excitation sweeps first down the His-Purkinje network during the ECG QRS window, driving basal IVC narrowing, systolic wringing (apex CCW, base CW, base descent toward apex), and elastic recoil during IVR. Connected Polar H10 ECG + 3-axis SCG directly measure QTc/QRS and PEP timing, whereas apical twist degrees and LVET remain forward biomechanical models rather than direct cardiac MRI or speckle-tracking echocardiography."
      classicalFormula="alpha_helix(wall) in [-60° Epi -> 0° Mid -> +60° Endo] · QTcF = QT / RR^(1/3) · Twist_net = theta_apex(CCW) - theta_base(CW)"
      frontierTitle="Torrent-Guasp HVMB & Optional Exploratory Scalar Vortex"
      frontierBody="Francisco Torrent-Guasp’s anatomical dissection unfolds the continuous biventricular myocardium into a single folded band (Right Basal -> Left Basal -> Descending -> Ascending) linking pulmonary and aortic fibrous roots, with Gerald Buckberg’s model linking residual ascending-band recoil to active IVR diastolic suction. As an optional exploratory overlay (toggled off by default and explicitly tagged EXPLORATORY), Oschman & Oschman (2015) speculate that counter-wound +/-60° helical depolarization currents partially cancel far-field vectors in a caduceus-like geometry."
      frontierCitation="Poveda F, Gil D, Marti E et al. (2013), Rev Esp Cardiol 66(10):782-790 · Torrent-Guasp et al. (2001), J Thorac Cardiovasc Surg · Buckberg (2002)"
      isDarkMode={isDarkMode}
    />
  </div>
);
