import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Camera,
  Hand,
  Search,
  PanelLeft,
  Sliders,
  BookOpen,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  LayoutGrid,
  Rows3,
  Play,
  Square,
  Bell,
  MessageSquare,
  Unplug,
  ImageDown,
  ChevronDown,
  BellOff,
  Headphones,
  Wind,
  Circle,
  Upload,
  Pause,
  RotateCcw,
  X,
  Palette
} from 'lucide-react';
import { HEART_THEMES, getHeartThemeById } from '../../config/themes';
import { WORKSPACE_PRESETS } from '../../config/moduleCatalog';
import { ScienceLens } from '../shared/DualLensCard';
import { BreathPhase, SimPreset } from '../../types';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { PolarPmdStats } from '../../services/polarPmd';
import { HeartLinkState } from '../../services/heartLink';
import type { ExperienceDoor } from '../../services/workspacePrefs';
import { BrandWordmark } from './BrandWordmark';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { alienAudioEngine } from '../../services/alienAudioEngine';
import { audioArbiter } from '../../services/audioArbiter';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { SoundStudioPopover, useSoundStudioState } from '../shared/SoundStudioPopover';
import { useMasterMute } from '../../hooks/useSettled';

const PACER_CADENCE_OPTIONS = [4.5, 5.0, 5.5, 6.0, 6.5, 7.0];

function formatMmSs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

const SIM_PRESET_OPTIONS: { id: SimPreset; label: string; plainLabel: string }[] = [
  { id: 'RESONANCE_FLOW', label: 'Resonance Flow', plainLabel: 'Calm Flow' },
  { id: 'SYMPATHETIC_SURGE', label: 'Sympathetic Surge', plainLabel: 'High Alert' },
  { id: 'VAGAL_RECOVERY', label: 'Vagal Recovery', plainLabel: 'Deep Unwind' },
  { id: 'DEEP_SYNTROPY', label: 'Deep Syntropy', plainLabel: 'Steady Sync' },
  { id: 'DONG_CHIRP_BENCHMARK', label: 'Dong Chirp Benchmark', plainLabel: 'Rising Pace' },
  { id: 'PVC_ECTOPIC_STRESS', label: 'PVC & Ectopic Stress', plainLabel: 'Skip Beat Test' }
];

interface WorkspaceHeaderProps {
  activeLayoutId: string;
  onSelectLayout: (id: string) => void;
  experienceDoor?: ExperienceDoor;
  onSelectDoor?: (door: ExperienceDoor) => void;
  isCameraActive?: boolean;
  onToggleCamera?: () => void;
  isPulseTapMode?: boolean;
  onTogglePulseTap?: () => void;
  isConnected: boolean;
  isConnecting: boolean;
  btState?: HeartLinkState;
  isSimulating: boolean;
  simPreset: SimPreset;
  onSelectSimPreset: (preset: SimPreset) => void;
  onConnectBluetooth: () => void;
  onCancelConnect?: () => void;
  pulseTapBpm?: number | null;
  onDisconnect: () => void;
  onToggleSim: () => void;
  pmdStats: PolarPmdStats | null;
  bpm: number;
  coherenceScore: number;
  coherenceReady?: boolean;
  rmssd: number;
  vagalReady?: boolean;
  globalLens: ScienceLens;
  onChangeGlobalLens: (lens: ScienceLens) => void;
  gridMode: 'bento' | 'stack';
  onToggleGridMode: () => void;
  themeMode: 'day' | 'night';
  onToggleDayNight: () => void;
  railOpen: boolean;
  onToggleRail: () => void;
  onOpenSearch: () => void;
  onExportSessionPng: () => void;
  onToggleStyleEditor: () => void;
  onCloseStyleEditor?: () => void;
  onOpenThemeGallery?: () => void;
  activeThemeId?: string;
  showStyleEditor: boolean;
  onOpenGuide: () => void;
  primaryColor: string;
  isDarkMode: boolean;
  // Unified Breath Pacer (Header + Full-Width Under-Header Bar)
  breathConfig: { inhale: number; holdIn: number; exhale: number; holdOut: number };
  isPacerRunning: boolean;
  cycleStartMsRef: React.MutableRefObject<number>;
  onTogglePacer: () => void;
  onSetPacerRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  // Raw Polar H10 Session Flight Recorder & Replay
  isRecordingSession: boolean;
  recordingElapsedSec: number;
  onToggleRecordSession: () => void;
  hasLoadedRecording: boolean;
  isReplaying: boolean;
  isReplayPaused: boolean;
  replayProgressMs: number;
  replayDurationMs: number;
  replaySpeed: 1 | 2;
  onToggleReplay: () => void;
  onStopReplay: () => void;
  onSeekReplay: (ms: number) => void;
  onToggleReplaySpeed: () => void;
  onLoadRecordingFile: (file: File) => void;
  sessionNotice?: string | null;
}

/**
 * Calm, Uncluttered Sticky Shell:
 * - Row 1 (<header>, always sticky, 56px):
 *     Left: Permanently available Menu Sidebar toggle + Brand wordmark
 *     Center: 5 single-line Workspace links on md+, quiet unboxed BPM · Coh% readout on mobile
 *     Right: Single primary Hardware CTA (Connect Polar H10 / Disconnect)
 * - Row 2 (Desktop-only md+ Studio Ribbon, 44px):
 *     Clean single-line telemetry, demo regime, Cmd+K, Global Dual-Lens, Bento/Stack, Dim, Audio, PNG, Style, Guide.
 *     (On mobile <md, these live spaciously inside the always-available Sidebar drawer—eliminating all top clutter!)
 */
export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  activeLayoutId,
  onSelectLayout,
  experienceDoor,
  onSelectDoor,
  isCameraActive = false,
  onToggleCamera,
  isPulseTapMode = false,
  onTogglePulseTap,
  isConnected,
  isConnecting,
  btState = 'idle',
  isSimulating,
  simPreset,
  onSelectSimPreset,
  onConnectBluetooth,
  onCancelConnect,
  pulseTapBpm = null,
  onDisconnect,
  onToggleSim,
  pmdStats,
  bpm,
  coherenceScore,
  coherenceReady,
  rmssd,
  vagalReady,
  globalLens,
  onChangeGlobalLens,
  gridMode,
  onToggleGridMode,
  themeMode,
  onToggleDayNight,
  railOpen,
  onToggleRail,
  onOpenSearch,
  onExportSessionPng,
  onToggleStyleEditor,
  onCloseStyleEditor,
  onOpenThemeGallery,
  activeThemeId,
  showStyleEditor,
  onOpenGuide,
  primaryColor,
  isDarkMode,
  breathConfig,
  isPacerRunning,
  cycleStartMsRef,
  onTogglePacer,
  onSetPacerRate,
  isRecordingSession,
  recordingElapsedSec,
  onToggleRecordSession,
  hasLoadedRecording,
  isReplaying,
  isReplayPaused,
  replayProgressMs,
  replayDurationMs,
  replaySpeed,
  onToggleReplay,
  onStopReplay,
  onSeekReplay,
  onToggleReplaySpeed,
  onLoadRecordingFile,
  sessionNotice
}) => {
  const [soundPopoverOpen, setSoundPopoverOpen] = useState(false);
  const [voicePopoverOpen, setVoicePopoverOpen] = useState(false);
  const [morePopoverOpen, setMorePopoverOpen] = useState(false);
  const [sensorMenuOpen, setSensorMenuOpen] = useState(false);
  const [showMoreVoice, setShowMoreVoice] = useState(false);
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const soundState = useSoundStudioState();
  const [masterMuted, setMasterMuted] = useMasterMute();
  const [blindLocked, setBlindLocked] = useState<boolean>(() => audioArbiter.isBlindTrialLocked());
  useEffect(() => audioArbiter.subscribeBlindLock(setBlindLocked), []);
  const bridgeSnap = useDockedBreathSnapshot();
  const useBridgePacer = Boolean(bridgeSnap && bridgeSnap.mode !== 'STANDARD');
  const effectivePacerRunning = useBridgePacer ? Boolean(bridgeSnap?.isRunning) : isPacerRunning;
  const cycleSec =
    breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
  const baseRateBpm = cycleSec > 0 ? Math.round((60 / cycleSec) * 10) / 10 : 6.0;
  const activeCadenceBpm =
    useBridgePacer && bridgeSnap?.rateBpm && bridgeSnap.rateBpm > 2
      ? Math.round(bridgeSnap.rateBpm * 10) / 10
      : baseRateBpm;
  const cadenceOptions = PACER_CADENCE_OPTIONS.includes(activeCadenceBpm)
    ? PACER_CADENCE_OPTIONS
    : [...PACER_CADENCE_OPTIONS, activeCadenceBpm].sort((a, b) => a - b);

  const isIntuitive = globalLens === 'INTUITIVE';
  const isCalmSanctuary = experienceDoor === 'calm' && isIntuitive;
  const hasLiveBpm = bpm > 0;
  const showCoherence = !blindLocked && hasLiveBpm && (coherenceReady ?? coherenceScore > 0);
  const showVagal = !blindLocked && hasLiveBpm && (vagalReady ?? rmssd > 0);
  const shellHeaderRef = useRef<HTMLDivElement>(null);
  const soundPopoverRef = useRef<HTMLDivElement>(null);
  const voicePopoverRef = useRef<HTMLDivElement>(null);
  const morePopoverRef = useRef<HTMLDivElement>(null);
  const sensorMenuRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const desktopPhaseRef = useRef<HTMLSpanElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!effectivePacerRunning) {
      if (desktopPhaseRef.current) {
        desktopPhaseRef.current.textContent = 'Pacer';
      }
      if (progressFillRef.current) {
        progressFillRef.current.style.transform = 'scaleX(0)';
      }
      return;
    }

    let rafId = 0;
    let lastLabelMs = 0;
    const renderFrame = (nowPerf: number) => {
      rafId = requestAnimationFrame(renderFrame);
      const fillEl = progressFillRef.current;
      const labelEl = desktopPhaseRef.current;

      if (useBridgePacer) {
        const snap = breathSessionBridge.getSnapshot();
        if (snap) {
          const fill = Math.max(0.03, Math.min(1, (snap.orbScale - 0.28) / 0.72));
          if (fillEl) {
            fillEl.style.transform = `scaleX(${fill.toFixed(4)})`;
            fillEl.style.backgroundColor = snap.accentHex || '#06b6d4';
          }
          if (labelEl && nowPerf - lastLabelMs >= 90) {
            lastLabelMs = nowPerf;
            labelEl.textContent = `${snap.phaseLabel} · ${snap.timeText}`;
          }
        }
        return;
      }

      const { inhale, holdIn, exhale, holdOut } = breathConfig;
      const durMs = (inhale + holdIn + exhale + holdOut) * 1000;
      if (durMs <= 0) return;

      const elapsed = (((Date.now() - cycleStartMsRef.current) % durMs) + durMs) % durMs;
      let phase: BreathPhase = 'Inhale';
      let timeLeft = 0;
      let fill = 0;
      let color = '#06b6d4';

      if (elapsed < inhale * 1000) {
        phase = 'Inhale';
        const phaseDur = inhale * 1000;
        const p = phaseDur > 0 ? elapsed / phaseDur : 0;
        timeLeft = (phaseDur - elapsed) / 1000;
        fill = 0.015 + 0.985 * (0.5 - 0.5 * Math.cos(Math.PI * p));
        color = '#06b6d4';
      } else if (elapsed < (inhale + holdIn) * 1000) {
        phase = 'Hold (Full)';
        const phaseDur = holdIn * 1000;
        timeLeft = (phaseDur - (elapsed - inhale * 1000)) / 1000;
        fill = 1;
        color = '#f59e0b';
      } else if (elapsed < (inhale + holdIn + exhale) * 1000) {
        phase = 'Exhale';
        const phaseDur = exhale * 1000;
        const p = phaseDur > 0 ? (elapsed - (inhale + holdIn) * 1000) / phaseDur : 0;
        timeLeft = (phaseDur - (elapsed - (inhale + holdIn) * 1000)) / 1000;
        fill = 0.015 + 0.985 * (0.5 + 0.5 * Math.cos(Math.PI * p));
        color = '#10b981';
      } else {
        phase = 'Hold (Empty)';
        const phaseDur = holdOut * 1000;
        timeLeft = (phaseDur - (elapsed - (inhale + holdIn + exhale) * 1000)) / 1000;
        fill = 0.015;
        color = '#a855f7';
      }

      if (fillEl) {
        fillEl.style.transform = `scaleX(${fill.toFixed(4)})`;
        fillEl.style.backgroundColor = color;
      }
      if (labelEl && nowPerf - lastLabelMs >= 90) {
        lastLabelMs = nowPerf;
        const shortPhase =
          phase === 'Hold (Full)' ? 'Hold' : phase === 'Hold (Empty)' ? 'Rest' : phase;
        labelEl.textContent = `${shortPhase} ${Math.max(0, timeLeft).toFixed(1)}s`;
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [effectivePacerRunning, useBridgePacer, breathConfig, cycleStartMsRef, isIntuitive]);

  useEffect(() => {
    const el = shellHeaderRef.current;
    if (!el || typeof window === 'undefined') return;
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty('--shell-header-h', `${h}px`);
      }
    };
    syncHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, []);

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);

  useEffect(() => {
    if (!soundPopoverOpen && !voicePopoverOpen && !morePopoverOpen && !sensorMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (soundPopoverOpen && soundPopoverRef.current && !soundPopoverRef.current.contains(e.target as Node)) {
        setSoundPopoverOpen(false);
      }
      if (voicePopoverOpen && voicePopoverRef.current && !voicePopoverRef.current.contains(e.target as Node)) {
        setVoicePopoverOpen(false);
      }
      if (morePopoverOpen && morePopoverRef.current && !morePopoverRef.current.contains(e.target as Node)) {
        setMorePopoverOpen(false);
      }
      if (sensorMenuOpen && sensorMenuRef.current && !sensorMenuRef.current.contains(e.target as Node)) {
        setSensorMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSoundPopoverOpen(false);
        setVoicePopoverOpen(false);
        setMorePopoverOpen(false);
        setSensorMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [soundPopoverOpen, voicePopoverOpen, morePopoverOpen, sensorMenuOpen]);

  const closeAllPopovers = () => {
    setSoundPopoverOpen(false);
    setVoicePopoverOpen(false);
    setMorePopoverOpen(false);
    setSensorMenuOpen(false);
  };

  const activeTheme = getHeartThemeById(activeThemeId);

  const surfaceBg = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.80)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.65)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.84)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.72)]';

  const toolbarBg = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-rgb)/0.74)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.58)]'
    : 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.80)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.68)]';

  const iconBtn = `h-7.5 px-2 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
    isDarkMode
      ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
  }`;

  const calmUtilBtn = `h-8 px-2 inline-flex items-center gap-1.5 rounded-lg border border-transparent text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
    isDarkMode
      ? 'bg-white/[0.04] text-slate-300 hover:text-white hover:bg-white/[0.09]'
      : 'bg-black/[0.04] text-slate-700 hover:text-slate-950 hover:bg-black/[0.08]'
  }`;

  return (
    <div ref={shellHeaderRef} data-heart-chrome="true" className="sticky top-0 z-[60] w-full">
      {/* ALWAYS-STICKY TOP BAR (Sidebar Menu Permanently Accessible) */}
      <header className={`w-full border-b ${surfaceBg} transition-colors`}>
        <div className="max-w-[1600px] mx-auto px-2 sm:px-4 lg:px-6 min-h-14 py-1.5 flex items-center justify-between gap-1.5 sm:gap-2 md:gap-2.5 lg:gap-6">
          {/* Zone 1: Permanent Sidebar Trigger + Brand Wordmark */}
          <div className="flex items-center gap-1.5 sm:gap-2 lg:gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleRail}
              aria-label={railOpen ? 'Close instrument menu sidebar' : 'Open instrument menu sidebar'}
              aria-expanded={railOpen}
              title="Instrument & Studio Sidebar"
              className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                railOpen
                  ? isDarkMode
                    ? 'border-cyan-500/45 bg-cyan-500/10 text-cyan-300'
                    : 'border-cyan-500 bg-cyan-50 text-cyan-700'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950'
              }`}
            >
              <PanelLeft size={16} />
            </button>

            <button
              type="button"
              onClick={() => onSelectLayout('holistic_biofeedback')}
              aria-label="The HeART App"
              className={`text-[13px] sm:text-lg lg:text-xl tracking-tight whitespace-nowrap shrink-0 transition-opacity hover:opacity-85 ${
                isDarkMode ? 'text-slate-100' : 'text-slate-900'
              }`}
            >
              <BrandWordmark primaryColor={primaryColor} />
              <span className="sr-only">The HeART App</span>
            </button>
          </div>

          {/* Zone 2: Unified 3-Door Nav (Calm Sanctuary) or Full Lab Presets (Science Lab) */}
          <nav
            aria-label={experienceDoor === 'calm' && onSelectDoor ? 'Experience mode' : 'Workspace presets'}
            className="hidden md:flex flex-wrap items-center justify-center gap-x-2 lg:gap-x-5 xl:gap-x-6 gap-y-1 min-w-0"
          >
            {experienceDoor === 'calm' && onSelectDoor ? (
              (
                [
                  { id: 'calm', label: 'Calm Sanctuary' },
                  { id: 'immerse', label: '3D Immersion' },
                  { id: 'science', label: 'Science Lab' }
                ] as const
              ).map(door => {
                const active = experienceDoor === door.id;
                return (
                  <button
                    key={door.id}
                    type="button"
                    onClick={() => onSelectDoor(door.id)}
                    className={`relative py-2.5 text-xs lg:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? isDarkMode
                          ? 'text-white'
                          : 'text-slate-950'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {door.label}
                    {active && (
                      <span
                        className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                        style={{ backgroundColor: primaryColor }}
                      />
                    )}
                  </button>
                );
              })
            ) : (
              <>
                {onSelectDoor && (
                  <button
                    type="button"
                    onClick={() => onSelectDoor('calm')}
                    className={`relative py-2.5 text-[11px] lg:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Calm Sanctuary
                  </button>
                )}
                {WORKSPACE_PRESETS.filter(p => !onSelectDoor || p.id !== 'holistic_biofeedback').map(preset => {
                  const active = activeLayoutId === preset.id;
                  const isAlien = preset.id === 'alien_temple';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectLayout(preset.id)}
                      className={
                        isAlien
                          ? `min-h-[32px] px-2 lg:px-3 py-1 rounded-full border text-xs font-semibold tracking-wide whitespace-nowrap shrink-0 transition-all inline-flex items-center ${
                              active
                                ? 'border-amber-300/70 bg-amber-400/20 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.3)]'
                                : isDarkMode
                                  ? 'border-amber-400/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 hover:border-amber-300/60'
                                  : 'border-amber-500/50 bg-amber-50 text-amber-800 hover:bg-amber-100'
                            }`
                          : `relative py-2.5 text-[11px] lg:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                              active
                                ? isDarkMode
                                  ? 'text-white'
                                  : 'text-slate-950'
                                : isDarkMode
                                  ? 'text-slate-400 hover:text-slate-200'
                                  : 'text-slate-600 hover:text-slate-900'
                            }`
                      }
                    >
                      {isAlien && onSelectDoor ? '3D Immersion' : preset.shortName}
                      {active && !isAlien && (
                        <span
                          className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                          style={{ backgroundColor: primaryColor }}
                        />
                      )}
                    </button>
                  );
                })}
              </>
            )}
          </nav>

          {/* Mobile-Only Quiet Live Telemetry + 1-Tap Breath Pacer Toggle */}
          <div className="md:hidden flex items-center gap-1 text-xs font-mono tabular-nums min-w-0 shrink-0">
            {!isCalmSanctuary && (
              <span className={`whitespace-nowrap ${isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}`}>
                {blindLocked ? '--' : pulseTapBpm !== null ? pulseTapBpm : bpm > 0 ? Math.round(bpm) : '--'}
                <span className="text-[10px] text-slate-500 font-normal ml-0.5">BPM</span>
              </span>
            )}
            {blindLocked ? (
              <span
                title="Heart rate hidden during active blind heartbeat trial"
                className="px-1 py-0.5 rounded text-[8.5px] font-semibold uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 leading-none"
              >
                BLIND
              </span>
            ) : pulseTapBpm !== null ? (
              <span className="px-1 py-0.5 rounded text-[8.5px] font-semibold uppercase tracking-wider bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 leading-none">
                TAP
              </span>
            ) : !isCalmSanctuary && isSimulating && !isConnected ? (
              <span className="px-1.5 py-0.5 rounded text-[8.5px] font-medium tracking-wide bg-amber-500/15 text-amber-200/90 border border-amber-400/30 leading-none">
                DEMO
              </span>
            ) : null}
            {!isCalmSanctuary && (
              <>
                <span className={`hidden min-[445px]:inline ${isDarkMode ? 'text-slate-700' : 'text-slate-300'}`} aria-hidden="true">·</span>
                <span
                  className={`hidden min-[445px]:inline whitespace-nowrap ${
                    showCoherence && coherenceScore >= 70
                      ? isDarkMode
                        ? 'text-emerald-400 font-semibold'
                        : 'text-emerald-700 font-semibold'
                      : isDarkMode
                        ? 'text-slate-300'
                        : 'text-slate-700'
                  }`}
                >
                  {showCoherence ? `${Math.round(coherenceScore)}%` : '--'}
                </span>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                if (useBridgePacer && bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
                else onTogglePacer();
              }}
              aria-pressed={effectivePacerRunning}
              aria-label="Toggle breath pacer"
              title={effectivePacerRunning ? 'Stop breath pacer' : `Start breath pacer (${activeCadenceBpm.toFixed(1)}/m)`}
              className={`hidden min-[430px]:inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors shrink-0 ${
                effectivePacerRunning
                  ? isDarkMode
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                    : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wind size={13} />
            </button>
          </div>

          {/* Zone 3: Calm Sanctuary Single-Bar Utilities + Hardware Action */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isCalmSanctuary && (
              <div className="hidden md:flex items-center gap-1 mr-1">
                {(isRecordingSession || isReplaying) && (
                  isReplaying ? (
                    <button
                      type="button"
                      onClick={onStopReplay}
                      aria-label="Exit session replay"
                      className={`h-8 px-2 inline-flex items-center gap-1 rounded-lg border border-transparent text-[11px] font-mono whitespace-nowrap shrink-0 ${
                        isDarkMode ? 'bg-cyan-500/20 text-cyan-200' : 'bg-cyan-100 text-cyan-900'
                      }`}
                    >
                      <X size={11} />
                      <span>Exit Replay</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onToggleRecordSession}
                      className={`h-8 px-2 inline-flex items-center gap-1 rounded-lg border border-transparent text-[11px] font-mono whitespace-nowrap shrink-0 animate-pulse ${
                        isDarkMode ? 'bg-rose-500/20 text-rose-200' : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      <Square size={9} fill="currentColor" />
                      <span>{`Stop ${formatMmSs(recordingElapsedSec * 1000)}`}</span>
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={onOpenSearch}
                  className={`${calmUtilBtn} w-8 justify-center px-0`}
                  title="Quick Jump & Commands (Ctrl/Cmd + K)"
                  aria-label="Search instruments"
                >
                  <Search size={13} />
                </button>

                <div className="relative inline-flex items-center" ref={soundPopoverRef}>
                  <button
                    type="button"
                    onClick={() => {
                      onCloseStyleEditor?.();
                      if (masterMuted) {
                        setMasterMuted(false);
                        if (!soundState.active) alienAudioEngine.toggle('horizon');
                      } else {
                        alienAudioEngine.toggle('horizon');
                      }
                    }}
                    aria-pressed={soundState.active && !masterMuted}
                    className={`${calmUtilBtn} rounded-r-none pr-1.5 ${
                      masterMuted
                        ? isDarkMode
                          ? '!bg-rose-500/15 !text-rose-200/85'
                          : '!bg-rose-100/80 !text-rose-800'
                        : soundState.active
                          ? isDarkMode
                            ? '!bg-cyan-500/20 !text-cyan-200'
                            : '!bg-cyan-100 !text-cyan-900'
                          : ''
                    }`}
                    title={masterMuted ? 'Unmute and start Sound Studio' : soundState.active ? 'Pause Sound Studio' : 'Start Sound Studio Biofeedback'}
                  >
                    {soundState.active && !masterMuted ? <Headphones size={13} /> : <VolumeX size={13} />}
                    <span className="hidden lg:inline">Sound</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const opening = !soundPopoverOpen;
                      if (opening) onCloseStyleEditor?.();
                      setVoicePopoverOpen(false);
                      setMorePopoverOpen(false);
                      setSensorMenuOpen(false);
                      setSoundPopoverOpen(o => !o);
                    }}
                    aria-expanded={soundPopoverOpen}
                    aria-label="Open Sound Studio Mixer"
                    title="Sound Studio Mixer"
                    className={`h-8 w-6 inline-flex items-center justify-center rounded-r-lg border border-transparent text-xs transition-colors shrink-0 ${
                      soundPopoverOpen || soundState.active
                        ? isDarkMode
                          ? 'bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                          : 'bg-cyan-100 text-cyan-900 hover:bg-cyan-200'
                        : isDarkMode
                          ? 'bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.09]'
                          : 'bg-black/[0.04] text-slate-600 hover:text-slate-950 hover:bg-black/[0.08]'
                    }`}
                  >
                    <ChevronDown size={11} className={`transition-transform ${soundPopoverOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {soundPopoverOpen && (
                    <div className="absolute right-0 top-full mt-2 z-50">
                      <SoundStudioPopover
                        isDarkMode={isDarkMode}
                        globalLens={globalLens}
                        onClose={() => setSoundPopoverOpen(false)}
                        onBeforeMutate={() => onCloseStyleEditor?.()}
                      />
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onToggleDayNight}
                  className={`${calmUtilBtn} w-8 justify-center px-0 ${
                    themeMode === 'day'
                      ? '!bg-amber-100 !text-amber-900'
                      : ''
                  }`}
                  title={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
                  aria-label={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
                >
                  {themeMode === 'day' ? <Moon size={13} /> : <Sun size={13} />}
                </button>

                <div className="relative inline-flex items-center" ref={morePopoverRef}>
                  <button
                    type="button"
                    onClick={() => {
                      const opening = !morePopoverOpen;
                      if (opening) onCloseStyleEditor?.();
                      setSoundPopoverOpen(false);
                      setVoicePopoverOpen(false);
                      setSensorMenuOpen(false);
                      setMorePopoverOpen(o => !o);
                    }}
                    aria-expanded={morePopoverOpen}
                    aria-label="More audio and display controls"
                    title="Themes, Voice, Mute All, PNG Card, Style & Guide"
                    className={`${calmUtilBtn} w-8 justify-center px-0 ${
                      morePopoverOpen || showStyleEditor
                        ? isDarkMode
                          ? '!bg-white/[0.12] !text-white'
                          : '!bg-black/[0.10] !text-slate-950'
                        : ''
                    }`}
                  >
                    <Sliders size={13} />
                  </button>

                  {morePopoverOpen && (
                    <div
                      className={`absolute right-0 top-full mt-2 w-72 max-w-[92vw] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-xl border p-2 shadow-2xl z-50 flex flex-col gap-1 ${
                        isDarkMode
                          ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                          : 'bg-white border-slate-200 text-slate-800'
                      }`}
                    >
                      {onOpenThemeGallery && (
                        <button
                          type="button"
                          onClick={() => {
                            closeAllPopovers();
                            onCloseStyleEditor?.();
                            onOpenThemeGallery();
                          }}
                          className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                            isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <Palette size={13} className="text-slate-400" />
                            <span>Themes</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="truncate max-w-[110px]">{activeTheme.name}</span>
                            <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                              <span className="w-2 h-2 rounded-full border border-black/15" style={{ backgroundColor: activeTheme.accents.primary }} />
                              <span className="w-2 h-2 rounded-full border border-black/15" style={{ backgroundColor: activeTheme.accents.harmony }} />
                            </span>
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onCloseStyleEditor?.();
                          if (masterMuted) {
                            setMasterMuted(false);
                            sensoryCueEngine.updateConfig({ voiceEnabled: true });
                            sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                          } else {
                            const next = !cueCfg.voiceEnabled;
                            sensoryCueEngine.updateConfig({ voiceEnabled: next });
                            if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                          }
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                          isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <MessageSquare size={13} className={cueCfg.voiceEnabled && !masterMuted ? 'text-amber-400' : 'text-slate-400'} />
                          <span>Voice Prompts</span>
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          {masterMuted ? 'Muted' : cueCfg.voiceEnabled ? 'On' : 'Off'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowMoreVoice(v => !v)}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between transition-colors ${
                          isDarkMode ? 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <span>Voice Settings</span>
                        <ChevronDown size={11} className={`transition-transform ${showMoreVoice ? 'rotate-180' : ''}`} />
                      </button>

                      {showMoreVoice && (
                        <div className={`px-2 py-2 rounded-lg border ${isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
                          <VoiceCustomizerPanel isDarkMode={isDarkMode} showEnableToggle={false} />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onCloseStyleEditor?.();
                          setMasterMuted(!masterMuted);
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                          isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          {masterMuted ? <VolumeX size={13} className="text-rose-400" /> : <Volume2 size={13} className="text-slate-400" />}
                          <span>{masterMuted ? 'Unmute All Sound' : 'Mute All Sound'}</span>
                        </span>
                      </button>

                      <div className={`my-1 border-t ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`} />

                      <button
                        type="button"
                        onClick={() => {
                          closeAllPopovers();
                          onExportSessionPng();
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition-colors ${
                          isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                        }`}
                      >
                        <ImageDown size={13} className="text-slate-400" />
                        <span>Download Session Card</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          closeAllPopovers();
                          onToggleStyleEditor();
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition-colors ${
                          isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                        }`}
                      >
                        <Sliders size={13} className="text-slate-400" />
                        <span>Appearance &amp; Style</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          closeAllPopovers();
                          onOpenGuide();
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition-colors ${
                          isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                        }`}
                      >
                        <BookOpen size={13} className="text-slate-400" />
                        <span>System Guide</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
            {isConnected ? (
              <button
                type="button"
                onClick={onDisconnect}
                className={`h-9 inline-flex items-center gap-1.5 lg:gap-2 px-2.5 lg:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                    : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <Unplug size={13} />
                <span className="hidden lg:inline">Disconnect Sensor</span>
                <span className="lg:hidden">Disconnect</span>
              </button>
            ) : btState === 'reconnecting' ? (
              <button
                type="button"
                onClick={onDisconnect}
                title="Cancel automatic reconnection"
                className={`h-9 inline-flex items-center gap-1.5 lg:gap-2 px-2.5 lg:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <Bluetooth size={13} />
                <span className="hidden lg:inline">Reconnecting... (Cancel)</span>
                <span className="lg:hidden">Reconnecting...</span>
              </button>
            ) : btState === 'connecting' ? (
              <button
                type="button"
                onClick={onDisconnect}
                title="Cancel connection attempt"
                className={`h-9 inline-flex items-center gap-1.5 lg:gap-2 px-2.5 lg:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                    : 'border-cyan-400 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                }`}
              >
                <Bluetooth size={13} />
                <span className="hidden lg:inline">Connecting... (Cancel)</span>
                <span className="lg:hidden">Connecting...</span>
              </button>
            ) : isCalmSanctuary && (onTogglePulseTap || onToggleCamera) ? (
              <div className="relative inline-flex items-center" ref={sensorMenuRef}>
                <button
                  type="button"
                  onClick={isConnecting && onCancelConnect ? onCancelConnect : onConnectBluetooth}
                  className={`h-9 inline-flex items-center gap-1 sm:gap-1.5 lg:gap-2 px-2.5 lg:px-3.5 rounded-l-lg border border-r-0 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-amber-400/40 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20 hover:border-amber-300/60'
                      : 'border-amber-600/40 bg-amber-50/85 text-amber-950 hover:bg-amber-100'
                  }`}
                >
                  <Bluetooth size={13} />
                  <span className="hidden xl:inline">
                    {isConnecting ? 'Choosing... (Cancel)' : 'Connect Polar H10'}
                  </span>
                  <span className="xl:hidden">
                    {isConnecting ? 'Cancel Scan' : 'Polar H10'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const opening = !sensorMenuOpen;
                    if (opening) {
                      closeAllPopovers();
                      onCloseStyleEditor?.();
                    }
                    setSensorMenuOpen(opening);
                  }}
                  aria-expanded={sensorMenuOpen}
                  aria-label="No-strap sensor options"
                  title="Use Pulse Tap or Fingertip Camera without a strap"
                  className={`h-9 w-7 inline-flex items-center justify-center rounded-r-lg border text-xs transition-colors shrink-0 ${
                    sensorMenuOpen || isPulseTapMode || isCameraActive
                      ? isDarkMode
                        ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                        : 'border-cyan-600/50 bg-cyan-50 text-cyan-900'
                      : isDarkMode
                        ? 'border-amber-400/40 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20'
                        : 'border-amber-600/40 bg-amber-50/85 text-amber-950 hover:bg-amber-100'
                  }`}
                >
                  <ChevronDown size={12} className={`transition-transform ${sensorMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {sensorMenuOpen && (
                  <div
                    className={`absolute right-0 top-full mt-2 w-60 max-w-[90vw] rounded-xl border p-1.5 shadow-2xl z-50 flex flex-col gap-0.5 ${
                      isDarkMode
                        ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      No Strap? Try:
                    </div>
                    {onTogglePulseTap && (
                      <button
                        type="button"
                        onClick={() => {
                          setSensorMenuOpen(false);
                          onTogglePulseTap();
                        }}
                        aria-pressed={isPulseTapMode}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                          isPulseTapMode
                            ? isDarkMode
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'bg-cyan-50 text-cyan-900'
                            : isDarkMode
                              ? 'hover:bg-slate-800/70'
                              : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Hand size={13} className={isPulseTapMode ? 'text-cyan-400' : 'text-slate-400'} />
                          <span>Pulse Tap</span>
                        </span>
                        <span className="text-[10.5px] text-slate-400">{isPulseTapMode ? 'Active' : 'Wrist tap'}</span>
                      </button>
                    )}
                    {onToggleCamera && (
                      <button
                        type="button"
                        onClick={() => {
                          setSensorMenuOpen(false);
                          onToggleCamera();
                        }}
                        aria-pressed={isCameraActive}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                          isCameraActive
                            ? isDarkMode
                              ? 'bg-teal-500/20 text-teal-200'
                              : 'bg-teal-50 text-teal-900'
                            : isDarkMode
                              ? 'hover:bg-slate-800/70'
                              : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Camera size={13} className={isCameraActive ? 'text-teal-400' : 'text-slate-400'} />
                          <span>Fingertip Camera</span>
                        </span>
                        <span className="text-[10.5px] text-slate-400">{isCameraActive ? 'Active' : 'Optical'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={isConnecting && onCancelConnect ? onCancelConnect : onConnectBluetooth}
                className={
                  isCalmSanctuary
                    ? `h-9 inline-flex items-center gap-1 sm:gap-1.5 lg:gap-2 px-2.5 lg:px-3.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isDarkMode
                          ? 'border-amber-400/40 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20 hover:border-amber-300/60'
                          : 'border-amber-600/40 bg-amber-50/85 text-amber-950 hover:bg-amber-100'
                      }`
                    : 'h-9 inline-flex items-center gap-1 sm:gap-1.5 lg:gap-2 px-2 sm:px-2.5 lg:px-4 rounded-lg text-xs font-semibold transition-all hover:brightness-110 whitespace-nowrap shrink-0 heart-primary-cta'
                }
                style={
                  isCalmSanctuary
                    ? undefined
                    : { backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }
                }
              >
                <Bluetooth size={13} />
                <span className="hidden lg:inline">
                  {isConnecting ? 'Choosing... (Cancel)' : 'Connect Polar H10'}
                </span>
                <span className="lg:hidden">
                  {isConnecting ? 'Cancel Scan' : 'Polar H10'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* DESKTOP-ONLY TELEMETRY & UTILITY RIBBON (Science Lab / Empirical only — Calm Sanctuary uses single bar) */}
      {!isCalmSanctuary && (
      <div className={`hidden md:block w-full border-b ${toolbarBg} transition-colors`}>
        <div className="max-w-[1600px] mx-auto px-4 lg:px-6 min-h-11 py-1.5 flex flex-wrap items-center justify-between gap-x-2 2xl:gap-x-3 gap-y-1.5">
          {/* Left: Live Unboxed Telemetry Readout + Source / Sim Controls */}
          <div className="flex flex-wrap items-center gap-x-2 2xl:gap-x-3 gap-y-1.5 shrink-0 max-w-full">
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums whitespace-nowrap shrink-0">
              {!isCalmSanctuary && (
                <span className={isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}>
                  {blindLocked ? '--' : pulseTapBpm !== null ? pulseTapBpm : bpm > 0 ? Math.round(bpm) : '--'} <span className="text-slate-500 font-normal">BPM</span>
                </span>
              )}
              {blindLocked ? (
                <span
                  title="Heart rate hidden during active blind heartbeat trial"
                  className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 leading-none"
                >
                  BLIND
                </span>
              ) : pulseTapBpm !== null ? (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 leading-none">
                  TAP
                </span>
              ) : isSimulating && !isConnected ? (
                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-medium tracking-wide bg-amber-500/15 text-amber-200/90 border border-amber-400/30 leading-none">
                  {isCalmSanctuary ? 'Preview' : 'DEMO'}
                </span>
              ) : null}
              {!isCalmSanctuary && (
                <>
                  <span className={isDarkMode ? 'text-slate-700' : 'text-slate-300'} aria-hidden="true">·</span>
                  <span
                    className={
                      showCoherence && coherenceScore >= 70
                        ? isDarkMode
                          ? 'text-emerald-400 font-semibold'
                          : 'text-emerald-700 font-semibold'
                        : isDarkMode
                          ? 'text-slate-200'
                          : 'text-slate-800'
                    }
                  >
                    {showCoherence ? `${Math.round(coherenceScore)}%` : '--'}{' '}
                    <span className="text-slate-500 font-normal">Coherence</span>
                  </span>
                  <span className={`${isDarkMode ? 'text-slate-700' : 'text-slate-300'} hidden 2xl:inline`} aria-hidden="true">·</span>
                  <span className={`hidden 2xl:inline ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    {showVagal ? Math.round(rmssd) : '--'}{' '}
                    <span className="text-slate-500">{isIntuitive ? 'ms HRV' : 'ms RMSSD'}</span>
                  </span>
                </>
              )}
            </div>

            {experienceDoor === 'calm' && isIntuitive ? (
              <>
                {isConnected && (
                  <div className={`hidden lg:flex items-center gap-2 text-[11px] font-mono border-l pl-2.5 whitespace-nowrap shrink-0 ${isDarkMode ? 'text-cyan-400 border-slate-800/80' : 'text-cyan-700 border-slate-200'}`}>
                    <span>
                      {pmdStats?.ecgActive
                        ? `${pmdStats.deviceName || 'Polar H10'} · ${pmdStats.ecgSampleRate || 130} Hz ECG`
                        : `${pmdStats?.deviceName || 'BLE HRM'} · RR Stream`}
                    </span>
                    {pmdStats?.batteryLevel !== null && pmdStats?.batteryLevel !== undefined && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>Batt {pmdStats.batteryLevel}%</span>
                      </>
                    )}
                  </div>
                )}

                {(isRecordingSession || isReplaying) && (
                  <div className={`flex items-center gap-1.5 border-l pl-2.5 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                    {isReplaying ? (
                      <button
                        type="button"
                        onClick={onStopReplay}
                        aria-label="Exit session replay"
                        className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 ${
                          isDarkMode
                            ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                            : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                        }`}
                      >
                        <X size={11} />
                        <span>Exit Replay</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onToggleRecordSession}
                        className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 animate-pulse ${
                          isDarkMode
                            ? 'border-rose-500/60 bg-rose-500/20 text-rose-300'
                            : 'border-rose-400 bg-rose-50 text-rose-700'
                        }`}
                      >
                        <Square size={9} fill="currentColor" />
                        <span>{`Stop ${formatMmSs(recordingElapsedSec * 1000)}`}</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                {!isConnected && !isReplaying && (
                  <div className={`flex items-center gap-1.5 border-l pl-2 2xl:pl-3 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                    <button
                      type="button"
                      onClick={onToggleSim}
                      className={`min-h-[30px] h-7.5 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                        isSimulating
                          ? isDarkMode
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                            : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900'
                      }`}
                      title={isSimulating ? 'Pause live ODE simulator' : 'Start live ODE simulator'}
                    >
                      {isSimulating ? <Square size={9} fill="currentColor" /> : <Play size={9} fill="currentColor" />}
                      {isSimulating ? (
                        <>
                          <span className="2xl:hidden">Demo</span>
                          <span className="hidden 2xl:inline">Live Demo</span>
                        </>
                      ) : (
                        <span>Start Demo</span>
                      )}
                    </button>

                    <select
                      aria-label="Simulation physiological state"
                      value={simPreset}
                      onChange={e => onSelectSimPreset(e.target.value as SimPreset)}
                      className={`h-7.5 px-1.5 rounded-md border text-[11px] font-mono focus:outline-none shrink-0 min-w-[112px] max-w-[180px] w-auto ${
                        isDarkMode
                          ? 'bg-slate-900/90 border-slate-800 text-cyan-300'
                          : 'bg-white border-slate-300 text-slate-800'
                      }`}
                    >
                      {SIM_PRESET_OPTIONS.map(opt => (
                        <option key={opt.id} value={opt.id}>
                          {isIntuitive ? opt.plainLabel : opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isConnected && (
                  <div className={`hidden lg:flex items-center gap-2 text-[11px] font-mono border-l pl-2 2xl:pl-3 whitespace-nowrap shrink-0 ${isDarkMode ? 'text-cyan-400 border-slate-800/80' : 'text-cyan-700 border-slate-200'}`}>
                    <span>
                      {pmdStats?.ecgActive
                        ? `${pmdStats.deviceName || 'Polar H10'} · ${pmdStats.ecgSampleRate || 130} Hz ECG`
                        : `${pmdStats?.deviceName || 'BLE HRM'} · RR Stream`}
                    </span>
                    {pmdStats?.batteryLevel !== null && pmdStats?.batteryLevel !== undefined && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>Batt {pmdStats.batteryLevel}%</span>
                      </>
                    )}
                  </div>
                )}

                {/* Flight Recorder & Raw Session Replay (.json) */}
                <div className={`flex items-center gap-1 2xl:gap-1.5 border-l pl-2 2xl:pl-2.5 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    aria-label="Upload recorded session JSON"
                    className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) onLoadRecordingFile(file);
                      e.target.value = '';
                    }}
                  />

                  {isReplaying ? (
                    <>
                      <button
                        type="button"
                        onClick={onToggleReplay}
                        aria-label={isReplayPaused ? 'Resume session replay' : 'Pause session replay'}
                        className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 ${
                          isDarkMode
                            ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                            : 'border-cyan-500 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                        }`}
                      >
                        {isReplayPaused ? <Play size={10} fill="currentColor" /> : <Pause size={10} fill="currentColor" />}
                        <span>{isReplayPaused ? 'Resume' : 'Replay'}</span>
                      </button>

                      <input
                        type="range"
                        min={0}
                        max={Math.max(100, replayDurationMs)}
                        value={Math.min(replayDurationMs, Math.max(0, replayProgressMs))}
                        onChange={e => onSeekReplay(Number(e.target.value))}
                        aria-label="Replay timeline"
                        className="w-20 lg:w-28 h-1.5 accent-cyan-400 cursor-pointer shrink-0"
                      />

                      <span className={`text-[10px] font-mono tabular-nums whitespace-nowrap shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        {formatMmSs(replayProgressMs)} / {formatMmSs(replayDurationMs)}
                      </span>

                      <button
                        type="button"
                        onClick={onToggleReplaySpeed}
                        title="Toggle replay speed (1x / 2x)"
                        aria-label="Toggle replay speed"
                        className={`h-7 px-1.5 rounded-md border text-[10px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                          replaySpeed === 2
                            ? isDarkMode
                              ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                              : 'border-amber-400 bg-amber-50 text-amber-800'
                            : isDarkMode
                              ? 'border-slate-800 bg-slate-900 text-slate-300'
                              : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {replaySpeed}x
                      </button>

                      <button
                        type="button"
                        onClick={onStopReplay}
                        aria-label="Exit session replay"
                        title="Exit session replay"
                        className={`h-7 px-1.5 inline-flex items-center justify-center rounded-md border text-[11px] transition-colors shrink-0 ${
                          isDarkMode
                            ? 'border-slate-800 bg-slate-900 text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                            : 'border-slate-300 bg-white text-slate-600 hover:text-rose-700 hover:border-rose-300'
                        }`}
                      >
                        <X size={11} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={onToggleRecordSession}
                        disabled={!isRecordingSession && !isConnected && !isSimulating}
                        aria-label={isRecordingSession ? 'Stop and save session recording' : 'Record raw session'}
                        title={
                          isRecordingSession
                            ? 'Stop recording and save raw ECG/ACC/RR session (.json)'
                            : isConnected || isSimulating
                              ? 'Record raw 130 Hz ECG, 200 Hz ACC, RR & pacer session (.json)'
                              : 'Connect Polar H10 or Start Demo to record'
                        }
                        className={`min-h-[30px] h-7.5 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                          isRecordingSession
                            ? isDarkMode
                              ? 'border-rose-500/60 bg-rose-500/20 text-rose-300 animate-pulse'
                              : 'border-rose-400 bg-rose-50 text-rose-700 animate-pulse'
                            : isDarkMode
                              ? 'border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-700'
                              : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950'
                        }`}
                      >
                        {isRecordingSession ? (
                          <>
                            <Square size={9} fill="currentColor" />
                            <span>{`Stop & Save ${formatMmSs(recordingElapsedSec * 1000)}`}</span>
                          </>
                        ) : (
                          <>
                            <Circle size={9} fill="currentColor" className="text-rose-500" />
                            <span>Rec</span>
                          </>
                        )}
                      </button>

                      {hasLoadedRecording && !isRecordingSession && (
                        <button
                          type="button"
                          onClick={onToggleReplay}
                          aria-label="Replay recorded session"
                          title="Play back the most recently recorded or loaded session"
                          className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                            isDarkMode
                              ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
                              : 'border-cyan-400 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                          }`}
                        >
                          <RotateCcw size={10} />
                          <span>Replay</span>
                        </button>
                      )}

                      {!isRecordingSession && (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          aria-label="Load recorded session JSON"
                          title="Load a saved session .json file for live playback"
                          className={`min-h-[30px] h-7.5 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                            isDarkMode
                              ? 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                              : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Upload size={10} />
                          <span>Load</span>
                        </button>
                      )}
                    </>
                  )}

                  {sessionNotice && (
                    <span className={`hidden 2xl:inline text-[10px] font-mono truncate max-w-[170px] ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}`}>
                      {sessionNotice}
                    </span>
                  )}
                </div>

                {/* Unified Sticky Header Breath Pacer + Cadence Selector */}
                <div className={`flex items-center gap-1 border-l pl-2 2xl:pl-2.5 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                  <button
                    type="button"
                    onClick={() => {
                      if (useBridgePacer && bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
                      else onTogglePacer();
                    }}
                    aria-pressed={effectivePacerRunning}
                    aria-label="Toggle breath pacer"
                    title={effectivePacerRunning ? 'Stop breath pacer' : `Start breath pacer (${activeCadenceBpm.toFixed(1)} breaths/min)`}
                    className={`min-h-[30px] h-7.5 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                      effectivePacerRunning
                        ? isDarkMode
                          ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                          : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                        : isDarkMode
                          ? 'border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-700'
                          : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    {effectivePacerRunning ? <Square size={9} fill="currentColor" /> : <Wind size={11} />}
                    <span ref={desktopPhaseRef} className="tabular-nums">
                      Pacer
                    </span>
                  </button>

                  <select
                    aria-label="Breath pacer cadence"
                    value={activeCadenceBpm}
                    onChange={e => onSetPacerRate(Number(e.target.value), effectivePacerRunning, 0.42)}
                    title="Breathing pace (breaths per minute)"
                    className={`h-7 px-1 rounded-md border text-[11px] font-mono focus:outline-none shrink-0 w-auto ${
                      isDarkMode
                        ? 'bg-slate-900/90 border-slate-800 text-slate-300'
                        : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    {cadenceOptions.map(rate => (
                      <option key={rate} value={rate}>
                        {`${rate.toFixed(1)}/m`}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>

          {/* Right: Command Jump, Global Lens, Bento Density, Eyes-Closed Dim, Audio Popover, PNG Card, Style, Guide */}
          <div className="flex flex-wrap items-center gap-1 2xl:gap-1.5 max-w-full">
            <button
              type="button"
              onClick={onOpenSearch}
              className={iconBtn}
              title="Quick Jump & Commands (Ctrl/Cmd + K)"
              aria-label="Search instruments"
            >
              <Search size={13} />
              <span className="hidden 2xl:inline text-slate-400">Jump</span>
              <kbd className="hidden 2xl:inline text-[10px] font-mono text-slate-500 ml-0.5">⌘K</kbd>
            </button>

            {experienceDoor !== 'calm' && (
              <div
                className={`inline-flex items-center p-0.5 rounded-lg border ${
                  isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
                }`}
                role="group"
                aria-label="Global science lens"
              >
                <button
                  type="button"
                  onClick={() => onChangeGlobalLens('INTUITIVE')}
                  className={`min-h-[28px] px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    globalLens === 'INTUITIVE'
                      ? isDarkMode
                        ? 'bg-slate-800 text-emerald-300'
                        : 'bg-white text-emerald-700 shadow-sm'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Intuitive
                </button>
                <button
                  type="button"
                  onClick={() => onChangeGlobalLens('CLASSICAL')}
                  className={`min-h-[28px] px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    globalLens !== 'INTUITIVE'
                      ? isDarkMode
                        ? 'bg-slate-800 text-cyan-300'
                        : 'bg-white text-slate-900 shadow-sm'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Empirical
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onToggleGridMode}
              className={`hidden 2xl:inline-flex ${iconBtn}`}
              title={gridMode === 'bento' ? 'Switch to 1-Column Stack' : 'Switch to 2-Column Bento Grid'}
            >
              {gridMode === 'bento' ? <LayoutGrid size={13} /> : <Rows3 size={13} />}
            </button>

            {/* 1. Unified Sound Studio Split-Button + Full Sound Mixer Popover */}
            <div className="relative inline-flex items-center" ref={soundPopoverRef}>
              <button
                type="button"
                onClick={() => {
                  onCloseStyleEditor?.();
                  if (masterMuted) {
                    setMasterMuted(false);
                    if (!soundState.active) alienAudioEngine.toggle('horizon');
                  } else {
                    alienAudioEngine.toggle('horizon');
                  }
                }}
                aria-pressed={soundState.active && !masterMuted}
                className={`${iconBtn} rounded-r-none border-r-0 ${
                  masterMuted
                    ? isDarkMode
                      ? '!border-rose-500/35 !bg-rose-950/20 !text-rose-300/80'
                      : '!border-rose-300 !bg-rose-50/70 !text-rose-700'
                    : soundState.active
                      ? isDarkMode
                        ? '!border-cyan-500/45 !bg-cyan-500/15 !text-cyan-300'
                        : '!border-cyan-500 !bg-cyan-50 !text-cyan-800'
                      : ''
                }`}
                title={masterMuted ? 'Unmute and start Sound Studio' : soundState.active ? 'Pause Sound Studio' : 'Start Sound Studio Biofeedback'}
              >
                {soundState.active && !masterMuted ? <Headphones size={13} /> : <VolumeX size={13} />}
                <span>
                  {masterMuted ? (
                    <>Sound<span className="hidden 2xl:inline"> Muted</span></>
                  ) : (
                    <>Sound<span className="hidden 2xl:inline"> {soundState.active ? 'On' : 'Off'}</span></>
                  )}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const opening = !soundPopoverOpen;
                  if (opening) onCloseStyleEditor?.();
                  setVoicePopoverOpen(false);
                  setMorePopoverOpen(false);
                  setSoundPopoverOpen(o => !o);
                }}
                aria-expanded={soundPopoverOpen}
                aria-label="Open Sound Studio Mixer"
                title="Sound Studio Mixer (Starting Mixes, Channels, Heartbeat, Tuning & Halo)"
                className={`min-w-[32px] min-h-[32px] h-8 px-2 inline-flex items-center justify-center rounded-r-lg border text-xs transition-colors shrink-0 ${
                  soundPopoverOpen || soundState.active
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 hover:border-slate-300'
                }`}
              >
                <ChevronDown
                  size={12}
                  className={`transition-transform ${soundPopoverOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {soundPopoverOpen && (
                <div className="absolute right-0 top-full mt-2 z-50">
                  <SoundStudioPopover
                    isDarkMode={isDarkMode}
                    globalLens={globalLens}
                    onClose={() => setSoundPopoverOpen(false)}
                    onBeforeMutate={() => onCloseStyleEditor?.()}
                  />
                </div>
              )}
            </div>

            {/* 2. Direct 1-Tap Voice Guidance Toggle + Voice Customizer Popover (Science Lab / Empirical) */}
            {!isCalmSanctuary && (
              <div className="relative inline-flex items-center" ref={voicePopoverRef}>
                <button
                  type="button"
                  onClick={() => {
                    onCloseStyleEditor?.();
                    if (masterMuted) {
                      setMasterMuted(false);
                      sensoryCueEngine.updateConfig({ voiceEnabled: true });
                      sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                    } else {
                      const next = !cueCfg.voiceEnabled;
                      sensoryCueEngine.updateConfig({ voiceEnabled: next });
                      if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                    }
                  }}
                  aria-pressed={cueCfg.voiceEnabled && !masterMuted}
                  className={`${iconBtn} rounded-r-none border-r-0 ${
                    masterMuted
                      ? isDarkMode
                        ? '!border-rose-500/35 !bg-rose-950/20 !text-rose-300/80'
                        : '!border-rose-300 !bg-rose-50/70 !text-rose-700'
                      : cueCfg.voiceEnabled
                        ? isDarkMode
                          ? '!border-amber-500/45 !bg-amber-500/15 !text-amber-300'
                          : '!border-amber-400 !bg-amber-50 !text-amber-800'
                        : ''
                  }`}
                  title={masterMuted ? 'Unmute and turn Voice Prompts On' : cueCfg.voiceEnabled ? 'Turn Voice Prompts Off' : 'Turn Voice Prompts On'}
                >
                  <MessageSquare size={13} />
                  <span className="hidden 2xl:inline">
                    {masterMuted ? 'Voice Muted' : `Voice ${cueCfg.voiceEnabled ? 'On' : 'Off'}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const opening = !voicePopoverOpen;
                    if (opening) onCloseStyleEditor?.();
                    setSoundPopoverOpen(false);
                    setMorePopoverOpen(false);
                    setVoicePopoverOpen(o => !o);
                  }}
                  aria-expanded={voicePopoverOpen}
                  aria-label="Customize voice settings"
                  title="Customize Voice (Speaker, Speed, Pitch, Level)"
                  className={`min-w-[32px] min-h-[32px] h-8 px-2 inline-flex items-center justify-center rounded-r-lg border text-xs transition-colors shrink-0 ${
                    voicePopoverOpen || cueCfg.voiceEnabled
                      ? isDarkMode
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                        : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : isDarkMode
                        ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white hover:border-slate-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 hover:border-slate-300'
                  }`}
                >
                  <ChevronDown
                    size={12}
                    className={`transition-transform ${voicePopoverOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {voicePopoverOpen && (
                  <div
                    className={`absolute right-0 top-full mt-2 w-80 max-w-[92vw] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-xl border p-3.5 shadow-2xl z-50 ${
                      isDarkMode
                        ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <VoiceCustomizerPanel isDarkMode={isDarkMode} showEnableToggle />
                  </div>
                )}
              </div>
            )}

            {/* 3. App-wide Master Mute (Science Lab / Empirical — inside More menu in Calm Sanctuary) */}
            {!isCalmSanctuary && (
              <button
                type="button"
                onClick={() => {
                  onCloseStyleEditor?.();
                  setMasterMuted(!masterMuted);
                }}
                aria-pressed={masterMuted}
                className={`${iconBtn} ${
                  masterMuted
                    ? isDarkMode
                      ? '!border-rose-500/50 !bg-rose-500/15 !text-rose-300'
                      : '!border-rose-400 !bg-rose-50 !text-rose-700'
                    : ''
                }`}
                title={masterMuted ? 'Unmute all sound' : 'Mute all sound (music, chimes, voice)'}
              >
                {masterMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                <span className="hidden 2xl:inline">{masterMuted ? 'Muted' : 'Mute All'}</span>
              </button>
            )}

            {/* Day / Night Mode Toggle */}
            <button
              type="button"
              onClick={onToggleDayNight}
              className={`${iconBtn} ${
                themeMode === 'day'
                  ? '!border-amber-400 !bg-amber-50 !text-amber-800'
                  : ''
              }`}
              title={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
              aria-label={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
            >
              {themeMode === 'day' ? <Moon size={13} /> : <Sun size={13} />}
              <span className="hidden lg:inline">{themeMode === 'day' ? 'Night' : 'Day'}</span>
            </button>

            {/* 20-Theme Gallery Button (Science Lab / Empirical — inside More menu in Calm Sanctuary) */}
            {!isCalmSanctuary && onOpenThemeGallery && (
              <button
                type="button"
                onClick={() => {
                  closeAllPopovers();
                  onCloseStyleEditor?.();
                  onOpenThemeGallery();
                }}
                className={iconBtn}
                title={`Browse ${HEART_THEMES.length} themes (Active: ${activeTheme.name})`}
                aria-label="Open Theme Gallery"
              >
                <Palette size={13} />
                <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                  <span
                    className="w-2 h-2 rounded-full border border-black/15"
                    style={{ backgroundColor: activeTheme.accents.primary }}
                  />
                  <span
                    className="w-2 h-2 rounded-full border border-black/15"
                    style={{ backgroundColor: activeTheme.accents.harmony }}
                  />
                </span>
                <span className="hidden xl:inline">Themes</span>
              </button>
            )}

            {isCalmSanctuary ? (
              <div className="relative inline-flex items-center" ref={morePopoverRef}>
                <button
                  type="button"
                  onClick={() => {
                    const opening = !morePopoverOpen;
                    if (opening) onCloseStyleEditor?.();
                    setSoundPopoverOpen(false);
                    setVoicePopoverOpen(false);
                    setSensorMenuOpen(false);
                    setMorePopoverOpen(o => !o);
                  }}
                  aria-expanded={morePopoverOpen}
                  aria-label="More audio and display controls"
                  title="Themes, Voice, Mute All, PNG Card, Style & Guide"
                  className={`${iconBtn} ${
                    morePopoverOpen || showStyleEditor
                      ? isDarkMode
                        ? '!border-cyan-500/40 !text-cyan-300'
                        : '!border-cyan-500 !bg-cyan-50 !text-cyan-800'
                      : ''
                  }`}
                >
                  <Sliders size={13} />
                </button>

                {morePopoverOpen && (
                  <div
                    className={`absolute right-0 top-full mt-2 w-72 max-w-[92vw] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-xl border p-2 shadow-2xl z-50 flex flex-col gap-1 ${
                      isDarkMode
                        ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    {onOpenThemeGallery && (
                      <button
                        type="button"
                        onClick={() => {
                          closeAllPopovers();
                          onCloseStyleEditor?.();
                          onOpenThemeGallery();
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                          isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Palette size={13} className="text-slate-400" />
                          <span>Themes</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span className="truncate max-w-[110px]">{activeTheme.name}</span>
                          <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                            <span className="w-2 h-2 rounded-full border border-black/15" style={{ backgroundColor: activeTheme.accents.primary }} />
                            <span className="w-2 h-2 rounded-full border border-black/15" style={{ backgroundColor: activeTheme.accents.harmony }} />
                          </span>
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onCloseStyleEditor?.();
                        if (masterMuted) {
                          setMasterMuted(false);
                          sensoryCueEngine.updateConfig({ voiceEnabled: true });
                          sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                        } else {
                          const next = !cueCfg.voiceEnabled;
                          sensoryCueEngine.updateConfig({ voiceEnabled: next });
                          if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                        }
                      }}
                      className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                        isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MessageSquare size={13} className={cueCfg.voiceEnabled && !masterMuted ? 'text-amber-400' : 'text-slate-400'} />
                        <span>Voice Prompts</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {masterMuted ? 'Muted' : cueCfg.voiceEnabled ? 'On' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowMoreVoice(v => !v)}
                      className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between transition-colors ${
                        isDarkMode ? 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span>Voice Settings</span>
                      <ChevronDown size={11} className={`transition-transform ${showMoreVoice ? 'rotate-180' : ''}`} />
                    </button>

                    {showMoreVoice && (
                      <div className={`px-2 py-2 rounded-lg border ${isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
                        <VoiceCustomizerPanel isDarkMode={isDarkMode} showEnableToggle={false} />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onCloseStyleEditor?.();
                        setMasterMuted(!masterMuted);
                      }}
                      className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                        isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {masterMuted ? <VolumeX size={13} className="text-rose-400" /> : <Volume2 size={13} className="text-slate-400" />}
                        <span>{masterMuted ? 'Unmute All Sound' : 'Mute All Sound'}</span>
                      </span>
                    </button>

                    <div className={`my-1 border-t ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`} />

                    <button
                      type="button"
                      onClick={() => {
                        closeAllPopovers();
                        onExportSessionPng();
                      }}
                      className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition-colors ${
                        isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                      }`}
                    >
                      <ImageDown size={13} className="text-slate-400" />
                      <span>Download Session Card</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        closeAllPopovers();
                        onToggleStyleEditor();
                      }}
                      className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition-colors ${
                        isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                      }`}
                    >
                      <Sliders size={13} className="text-slate-400" />
                      <span>Appearance &amp; Style</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        closeAllPopovers();
                        onOpenGuide();
                      }}
                      className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition-colors ${
                        isDarkMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                      }`}
                    >
                      <BookOpen size={13} className="text-slate-400" />
                      <span>System Guide</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onExportSessionPng}
                  className={iconBtn}
                  title="Download PNG Session Summary Card"
                  aria-label="Download PNG Session Summary Card"
                >
                  <ImageDown size={13} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeAllPopovers();
                    onToggleStyleEditor();
                  }}
                  className={`${iconBtn} ${
                    showStyleEditor
                      ? isDarkMode
                        ? '!border-cyan-500/40 !text-cyan-300'
                        : '!border-cyan-500 !bg-cyan-50 !text-cyan-800'
                      : ''
                  }`}
                  title="Appearance & Style Console"
                  aria-label="Appearance & Style Console"
                >
                  <Sliders size={13} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeAllPopovers();
                    onOpenGuide();
                  }}
                  className={iconBtn}
                  title="Scientific User Guide"
                  aria-label="Scientific User Guide"
                >
                  <BookOpen size={13} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      )}

      {/* FULL-WIDTH UNDER-HEADER BREATH PACER PROGRESS BAR (All viewports: <md & md+) */}
      {effectivePacerRunning && (
        <div
          aria-hidden="true"
          data-testid="header-breath-progress-bar"
          className={`h-[3px] w-full overflow-hidden ${isDarkMode ? 'bg-slate-900/90' : 'bg-slate-200/90'}`}
        >
          <div
            ref={progressFillRef}
            className="h-full w-full origin-left will-change-transform"
            style={{ transform: 'scaleX(0)', backgroundColor: '#06b6d4' }}
          />
        </div>
      )}
    </div>
  );
};
