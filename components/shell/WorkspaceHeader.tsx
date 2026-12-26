import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  ChevronDown,
  Moon,
  PanelLeft,
  Play,
  Sliders,
  Sun,
  Unplug,
  Volume2,
  VolumeX
} from 'lucide-react';
import { HEART_THEMES, getHeartThemeById } from '../../config/themes';
import { ScienceLens } from '../shared/DualLensCard';
import { BreathAudioConfig, BreathPhase, NoiseColor, SimPreset } from '../../types';
import { SessionDurationSec } from '../../services/calmSessionJournal';
import { HeaderBreathPacerPopover } from '../shared/HeaderBreathPacerPopover';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { PolarPmdStats } from '../../services/polarPmd';
import { HeartLinkState } from '../../services/heartLink';
import { BrandWordmark } from './BrandWordmark';
import { audioArbiter } from '../../services/audioArbiter';
import { useMasterMute } from '../../hooks/useSettled';
import type { FooterTabId } from './AppFooterNav';

const DEFAULT_BREATH_AUDIO_CONFIG: BreathAudioConfig = {
  waveVolume: 0.45,
  toneVolume: 0.35,
  chimeVolume: 0.55,
  inhalePitch: 432,
  exhalePitch: 396,
  noiseType: 'brown',
  bellType: 'bowl'
};

function formatMmSs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

interface WorkspaceHeaderProps {
  activeLayoutId: string;
  onSelectLayout: (id: string) => void;
  activeTab?: FooterTabId;
  onSelectTab?: (tab: FooterTabId) => void;
  onSelectTheme?: (themeId: string) => void;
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
  // Unified Breath Pacer (Header Split Pill + Breath Pacer Studio Popover + Full-Width Under-Header Bar)
  breathConfig: { inhale: number; holdIn: number; exhale: number; holdOut: number };
  isPacerRunning: boolean;
  cycleStartMsRef: React.MutableRefObject<number>;
  onTogglePacer: () => void;
  onSetPacerRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onUpdateBreathConfig?: (
    next: { inhale: number; holdIn: number; exhale: number; holdOut: number },
    startIfStopped?: boolean
  ) => void;
  audioEnabled?: boolean;
  onToggleAudio?: () => void;
  onEnableAudio?: (noiseType?: NoiseColor) => void;
  audioConfig?: BreathAudioConfig;
  onUpdateAudioConfig?: (patch: Partial<BreathAudioConfig>) => void;
  sessionDurationSec?: SessionDurationSec;
  onSelectSessionDuration?: (sec: SessionDurationSec) => void;
  protocolRemainingSec?: number | null;
  sessionElapsedSec?: number;
  onFinishSession?: () => void;
  palmHapticsEnabled?: boolean;
  onTogglePalmHaptics?: () => void;
  onOpenSweetSpot?: () => void;
  onOpenBreathStudio?: () => void;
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
 * Quiet Single-Row Desktop / Clean Two-Row Mobile Shell Header:
 * - Desktop (md+): [Sidebar] + BrandWordmark | Prominent Breath Pacer Split Pill | BPM · Coh% + Intuitive/Empirical + Theme Swatches + Day/Night + Mute + Polar H10
 * - Mobile (<md): Row 1 [Sidebar] + BrandWordmark | BPM | Polar H10; Row 2 Breath Pacer Split Pill + Intuitive/Empirical + Day/Night + Mute
 * - Under-header 3px glowing Breath Tide hairline synchronized to live breathing phase.
 */
export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  onSelectLayout,
  onSelectTab,
  onSelectTheme,
  isConnected,
  isConnecting,
  btState = 'idle',
  isSimulating,
  onConnectBluetooth,
  onCancelConnect,
  pulseTapBpm = null,
  onDisconnect,
  bpm,
  coherenceScore,
  coherenceReady,
  globalLens,
  onChangeGlobalLens,
  themeMode,
  onToggleDayNight,
  railOpen,
  onToggleRail,
  onToggleStyleEditor,
  onCloseStyleEditor,
  onOpenThemeGallery,
  activeThemeId,
  showStyleEditor,
  primaryColor,
  isDarkMode,
  breathConfig,
  isPacerRunning,
  cycleStartMsRef,
  onTogglePacer,
  onSetPacerRate,
  onUpdateBreathConfig,
  audioEnabled = false,
  onToggleAudio,
  onEnableAudio,
  audioConfig = DEFAULT_BREATH_AUDIO_CONFIG,
  onUpdateAudioConfig,
  sessionDurationSec = 120,
  onSelectSessionDuration,
  protocolRemainingSec = null,
  sessionElapsedSec = 0,
  onFinishSession,
  palmHapticsEnabled = false,
  onTogglePalmHaptics,
  onOpenSweetSpot,
  onOpenBreathStudio
}) => {
  const [pacerPopoverOpen, setPacerPopoverOpen] = useState(false);
  const [pacerPopoverPos, setPacerPopoverPos] = useState<{ left: number; top: number } | null>(null);
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const [themePopoverPos, setThemePopoverPos] = useState<{ left: number; top: number } | null>(null);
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

  const isIntuitive = globalLens === 'INTUITIVE';
  const hasLiveBpm = bpm > 0;
  const showCoherence = !blindLocked && hasLiveBpm && (coherenceReady ?? coherenceScore > 0);
  const activeTheme = getHeartThemeById(activeThemeId);

  const shellHeaderRef = useRef<HTMLDivElement>(null);
  const pacerPopoverRef = useRef<HTMLDivElement>(null);
  const mobilePacerPopoverRef = useRef<HTMLDivElement>(null);
  const pacerPopoverPanelRef = useRef<HTMLDivElement>(null);
  const pacerAnchorElRef = useRef<HTMLElement | null>(null);
  const themeBtnRef = useRef<HTMLDivElement>(null);
  const themePanelRef = useRef<HTMLDivElement>(null);

  const headerDotRef = useRef<HTMLSpanElement>(null);
  const mobileDotRef = useRef<HTMLSpanElement>(null);
  const pillFillRef = useRef<HTMLSpanElement>(null);
  const mobilePillFillRef = useRef<HTMLSpanElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const desktopPhaseRef = useRef<HTMLSpanElement>(null);
  const mobilePhaseRef = useRef<HTMLSpanElement>(null);

  const quickThemes = React.useMemo(() => {
    const darks = HEART_THEMES.filter(t => t.mode === 'dark').slice(0, 3);
    const lights = HEART_THEMES.filter(t => t.mode === 'light').slice(0, 3);
    return [...darks, ...lights];
  }, []);

  useEffect(() => {
    if (!effectivePacerRunning) {
      if (desktopPhaseRef.current) desktopPhaseRef.current.textContent = 'Breathe';
      if (mobilePhaseRef.current) mobilePhaseRef.current.textContent = 'Breathe';
      if (progressFillRef.current) progressFillRef.current.style.transform = 'scaleX(0)';
      if (pillFillRef.current) pillFillRef.current.style.transform = 'scaleX(0)';
      if (mobilePillFillRef.current) mobilePillFillRef.current.style.transform = 'scaleX(0)';
      if (headerDotRef.current) {
        headerDotRef.current.style.transform = 'scale(0.88)';
        headerDotRef.current.style.backgroundColor = primaryColor;
      }
      if (mobileDotRef.current) {
        mobileDotRef.current.style.transform = 'scale(0.88)';
        mobileDotRef.current.style.backgroundColor = primaryColor;
      }
      return;
    }

    let rafId = 0;
    let lastLabelMs = 0;
    const renderFrame = (nowPerf: number) => {
      rafId = requestAnimationFrame(renderFrame);
      const fillEl = progressFillRef.current;
      const pillFillEl = pillFillRef.current;
      const mPillFillEl = mobilePillFillRef.current;
      const dotEl = headerDotRef.current;
      const mDotEl = mobileDotRef.current;
      const labelEl = desktopPhaseRef.current;
      const mLabelEl = mobilePhaseRef.current;

      const applyVisual = (fill: number, hex: string, text?: string) => {
        const s = `scaleX(${fill.toFixed(4)})`;
        if (fillEl) {
          fillEl.style.transform = s;
          fillEl.style.backgroundColor = hex;
        }
        if (pillFillEl) {
          pillFillEl.style.transform = s;
          pillFillEl.style.backgroundColor = hex;
        }
        if (mPillFillEl) {
          mPillFillEl.style.transform = s;
          mPillFillEl.style.backgroundColor = hex;
        }
        const dotScale = `scale(${(0.78 + fill * 0.4).toFixed(3)})`;
        if (dotEl) {
          dotEl.style.backgroundColor = hex;
          dotEl.style.transform = dotScale;
        }
        if (mDotEl) {
          mDotEl.style.backgroundColor = hex;
          mDotEl.style.transform = dotScale;
        }
        if (text && nowPerf - lastLabelMs >= 90) {
          lastLabelMs = nowPerf;
          if (labelEl) labelEl.textContent = text;
          if (mLabelEl) mLabelEl.textContent = text;
        }
      };

      if (useBridgePacer) {
        const snap = breathSessionBridge.getSnapshot();
        if (snap) {
          const fill = Math.max(0.03, Math.min(1, (snap.orbScale - 0.28) / 0.72));
          applyVisual(fill, snap.accentHex || activeTheme.accents.primary, `${snap.phaseLabel} ${snap.timeText}`);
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
      let color = activeTheme.accents.primary;

      if (elapsed < inhale * 1000) {
        phase = 'Inhale';
        const phaseDur = inhale * 1000;
        const p = phaseDur > 0 ? elapsed / phaseDur : 0;
        timeLeft = (phaseDur - elapsed) / 1000;
        fill = 0.02 + 0.98 * (0.5 - 0.5 * Math.cos(Math.PI * p));
        color = activeTheme.accents.primary;
      } else if (elapsed < (inhale + holdIn) * 1000) {
        phase = 'Hold (Full)';
        const phaseDur = holdIn * 1000;
        timeLeft = (phaseDur - (elapsed - inhale * 1000)) / 1000;
        fill = 1;
        color = activeTheme.accents.warmth;
      } else if (elapsed < (inhale + holdIn + exhale) * 1000) {
        phase = 'Exhale';
        const phaseDur = exhale * 1000;
        const p = phaseDur > 0 ? (elapsed - (inhale + holdIn) * 1000) / phaseDur : 0;
        timeLeft = (phaseDur - (elapsed - (inhale + holdIn) * 1000)) / 1000;
        fill = 0.02 + 0.98 * (0.5 + 0.5 * Math.cos(Math.PI * p));
        color = activeTheme.accents.harmony;
      } else {
        phase = 'Hold (Empty)';
        const phaseDur = holdOut * 1000;
        timeLeft = (phaseDur - (elapsed - (inhale + holdIn + exhale) * 1000)) / 1000;
        fill = 0.02;
        color = activeTheme.accents.breath;
      }

      const shortPhase =
        phase === 'Hold (Full)' ? 'Hold' : phase === 'Hold (Empty)' ? 'Rest' : phase;
      applyVisual(fill, color, `${shortPhase} ${Math.max(0, timeLeft).toFixed(1)}s`);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [effectivePacerRunning, useBridgePacer, breathConfig, cycleStartMsRef, isIntuitive, isDarkMode, primaryColor, activeTheme.accents]);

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

  const computePacerPopoverPos = (anchor: HTMLElement | null): { left: number; top: number } => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const popW = Math.min(420, vw - 16);
    if (!anchor) {
      return { left: Math.max(8, Math.round((vw - popW) / 2)), top: 60 };
    }
    const r = anchor.getBoundingClientRect();
    const left =
      vw < 768
        ? Math.max(8, Math.round((vw - popW) / 2))
        : Math.max(8, Math.min(Math.round(r.left), vw - popW - 8));
    const top = Math.max(52, Math.min(Math.round(r.bottom + 8), Math.max(52, vh - 160)));
    return { left, top };
  };

  const computeThemePopoverPos = (anchor: HTMLElement | null): { left: number; top: number } => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const popW = Math.min(280, vw - 16);
    if (!anchor) {
      return { left: Math.max(8, vw - popW - 12), top: 60 };
    }
    const r = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(Math.round(r.right - popW), vw - popW - 8));
    const top = Math.max(52, Math.min(Math.round(r.bottom + 8), Math.max(52, vh - 260)));
    return { left, top };
  };

  useEffect(() => {
    if (!pacerPopoverOpen && !themePopoverOpen) return;
    const syncPos = () => {
      if (pacerPopoverOpen) setPacerPopoverPos(computePacerPopoverPos(pacerAnchorElRef.current));
      if (themePopoverOpen) setThemePopoverPos(computeThemePopoverPos(themeBtnRef.current));
    };
    syncPos();
    window.addEventListener('resize', syncPos);
    return () => window.removeEventListener('resize', syncPos);
  }, [pacerPopoverOpen, themePopoverOpen]);

  useEffect(() => {
    if (!pacerPopoverOpen && !themePopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        pacerPopoverOpen &&
        (!pacerPopoverRef.current || !pacerPopoverRef.current.contains(target)) &&
        (!mobilePacerPopoverRef.current || !mobilePacerPopoverRef.current.contains(target)) &&
        (!pacerPopoverPanelRef.current || !pacerPopoverPanelRef.current.contains(target))
      ) {
        setPacerPopoverOpen(false);
      }
      if (
        themePopoverOpen &&
        (!themeBtnRef.current || !themeBtnRef.current.contains(target)) &&
        (!themePanelRef.current || !themePanelRef.current.contains(target))
      ) {
        setThemePopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPacerPopoverOpen(false);
        setThemePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pacerPopoverOpen, themePopoverOpen]);

  const closeAllPopovers = () => {
    setPacerPopoverOpen(false);
    setThemePopoverOpen(false);
  };

  const renderPacerPopoverContent = () => (
    <HeaderBreathPacerPopover
      isDarkMode={isDarkMode}
      breathConfig={breathConfig}
      isPacerRunning={isPacerRunning}
      cycleStartMsRef={cycleStartMsRef}
      onTogglePacer={onTogglePacer}
      onSetPacerRate={onSetPacerRate}
      onUpdateBreathConfig={(next, startIfStopped) => {
        if (onUpdateBreathConfig) {
          onUpdateBreathConfig(next, startIfStopped);
        } else {
          const cyc = next.inhale + next.holdIn + next.exhale + next.holdOut;
          if (cyc > 0) {
            onSetPacerRate(60 / cyc, startIfStopped, next.inhale / cyc);
          }
        }
      }}
      audioEnabled={audioEnabled}
      onToggleAudio={() => onToggleAudio?.()}
      onEnableAudio={onEnableAudio}
      audioConfig={audioConfig}
      onUpdateAudioConfig={patch => onUpdateAudioConfig?.(patch)}
      sessionDurationSec={sessionDurationSec}
      onSelectSessionDuration={sec => onSelectSessionDuration?.(sec)}
      protocolRemainingSec={protocolRemainingSec}
      sessionElapsedSec={sessionElapsedSec}
      onFinishSession={onFinishSession}
      palmHapticsEnabled={palmHapticsEnabled}
      onTogglePalmHaptics={() => onTogglePalmHaptics?.()}
      onOpenSweetSpot={onOpenSweetSpot}
      onOpenBreathStudio={onOpenBreathStudio}
      onClose={() => setPacerPopoverOpen(false)}
    />
  );

  const pacerTimerLabel = effectivePacerRunning
    ? protocolRemainingSec !== null
      ? formatMmSs(protocolRemainingSec * 1000)
      : sessionElapsedSec > 0
        ? formatMmSs(sessionElapsedSec * 1000)
        : ''
    : '';

  const surfaceBg = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.84)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.65)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.88)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.72)]';

  const iconBtn = `h-9 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
    isDarkMode
      ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
  }`;

  const renderHardwareCta = (compactLabel?: boolean) => {
    if (isConnected) {
      return (
        <button
          type="button"
          onClick={onDisconnect}
          className={`h-9 inline-flex items-center gap-1.5 px-2.5 lg:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
            isDarkMode
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
              : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
          }`}
        >
          <Unplug size={13} />
          <span className={compactLabel ? 'hidden lg:inline' : 'hidden xl:inline'}>Disconnect Sensor</span>
          <span className={compactLabel ? 'lg:hidden' : 'xl:hidden'}>H10 Live</span>
        </button>
      );
    }
    if (btState === 'reconnecting') {
      return (
        <button
          type="button"
          onClick={onDisconnect}
          title="Cancel automatic reconnection"
          className={`h-9 inline-flex items-center gap-1.5 px-2.5 lg:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
          }`}
        >
          <Bluetooth size={13} />
          <span className="hidden lg:inline">Reconnecting...</span>
          <span className="lg:hidden">Retry...</span>
        </button>
      );
    }
    if (btState === 'connecting') {
      return (
        <button
          type="button"
          onClick={onDisconnect}
          title="Cancel connection attempt"
          className={`h-9 inline-flex items-center gap-1.5 px-2.5 lg:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
            isDarkMode
              ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              : 'border-cyan-400 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
          }`}
        >
          <Bluetooth size={13} />
          <span className="hidden lg:inline">Connecting...</span>
          <span className="lg:hidden">Cancel</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={isConnecting && onCancelConnect ? onCancelConnect : onConnectBluetooth}
        className="h-9 inline-flex items-center gap-1.5 px-2.5 lg:px-3.5 rounded-lg text-xs font-semibold transition-all hover:brightness-110 whitespace-nowrap shrink-0 heart-primary-cta"
        style={{ backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }}
      >
        <Bluetooth size={13} />
        <span className="hidden xl:inline">{isConnecting ? 'Choosing...' : 'Connect Polar H10'}</span>
        <span className="xl:hidden">{isConnecting ? 'Cancel' : 'Polar H10'}</span>
      </button>
    );
  };

  const pacerPillStyle: React.CSSProperties = effectivePacerRunning
    ? {
        borderColor: 'rgb(var(--ht-primary-rgb) / 0.65)',
        backgroundColor: isDarkMode
          ? 'rgb(var(--ht-primary-rgb) / 0.16)'
          : 'rgb(var(--ht-primary-rgb) / 0.12)',
        boxShadow: isDarkMode
          ? '0 0 18px rgb(var(--ht-primary-rgb) / 0.24)'
          : '0 0 12px rgb(var(--ht-primary-rgb) / 0.16)'
      }
    : {
        borderColor: 'rgb(var(--ht-border-rgb) / 0.85)',
        backgroundColor: isDarkMode
          ? 'rgb(var(--ht-card-rgb) / 0.85)'
          : 'rgb(var(--ht-card-rgb) / 0.96)',
        boxShadow: 'inset 0 0 0 1px rgb(var(--ht-primary-rgb) / 0.14)'
      };

  const bpmValue = blindLocked ? '--' : pulseTapBpm !== null ? pulseTapBpm : bpm > 0 ? Math.round(bpm) : '--';

  const statusBadge = blindLocked ? (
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
  ) : isSimulating && !isConnected ? (
    <span className="px-1 py-0.5 rounded text-[8.5px] font-semibold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-400/40 leading-none">
      DEMO
    </span>
  ) : null;

  return (
    <div ref={shellHeaderRef} data-heart-chrome="true" className="sticky top-0 z-[60] w-full">
      <header className={`w-full border-b ${surfaceBg} transition-colors`}>
        {/* DESKTOP SINGLE-ROW QUIET HEADER (md+) */}
        <div className="hidden md:flex max-w-[1600px] mx-auto px-3 lg:px-5 h-14 items-center justify-between gap-2 lg:gap-4">
          {/* Left: Sidebar Toggle + Exact BrandWordmark */}
          <div className="flex items-center gap-2 lg:gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleRail}
              aria-label={railOpen ? 'Close instrument menu sidebar' : 'Open instrument menu sidebar'}
              aria-expanded={railOpen}
              title="Instrument & Studio Sidebar"
              className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                railOpen
                  ? isDarkMode
                    ? 'border-cyan-500/45 bg-cyan-500/12 text-cyan-300'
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
              onClick={() => {
                closeAllPopovers();
                onCloseStyleEditor?.();
                if (onSelectTab) onSelectTab('home');
                else onSelectLayout('holistic_biofeedback');
              }}
              aria-label="The HeART App"
              className={`inline-flex items-center h-9 leading-none text-base lg:text-lg tracking-tight whitespace-nowrap shrink-0 transition-opacity hover:opacity-85 ${
                isDarkMode ? 'text-slate-100' : 'text-slate-900'
              }`}
            >
              <BrandWordmark primaryColor={primaryColor} />
              <span className="sr-only">The HeART App</span>
            </button>
          </div>

          {/* Center: Prominent Glowing Breath Pacer Split Pill */}
          <div className="relative inline-flex items-center shrink-0" ref={pacerPopoverRef} data-pacer-anchor>
            <div
              className="inline-flex items-center rounded-full border overflow-hidden transition-all"
              style={pacerPillStyle}
            >
              <button
                type="button"
                onClick={() => {
                  onCloseStyleEditor?.();
                  if (useBridgePacer && bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
                  else onTogglePacer();
                }}
                aria-pressed={effectivePacerRunning}
                aria-label="Toggle breath pacer"
                title={
                  effectivePacerRunning
                    ? 'Stop breath pacer'
                    : `Start breath pacer (${activeCadenceBpm.toFixed(1)} breaths/min)`
                }
                className={`relative overflow-hidden h-9 pl-3.5 pr-3 inline-flex items-center gap-2 text-xs font-mono transition-colors whitespace-nowrap shrink-0 ${
                  effectivePacerRunning
                    ? isDarkMode
                      ? 'text-cyan-100 hover:bg-cyan-500/15'
                      : 'text-cyan-950 hover:bg-cyan-100/60'
                    : isDarkMode
                      ? 'text-slate-200 hover:bg-white/5'
                      : 'text-slate-800 hover:bg-slate-100/80'
                }`}
              >
                {effectivePacerRunning ? (
                  <span
                    ref={headerDotRef}
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-full shrink-0 transition-transform duration-100"
                    style={{ backgroundColor: 'var(--ht-primary)' }}
                  />
                ) : (
                  <Play size={11} fill="currentColor" style={{ color: primaryColor }} className="shrink-0" />
                )}
                <span ref={desktopPhaseRef} className="tabular-nums font-semibold font-sans tracking-tight">
                  Breathe
                </span>
                <span className={isDarkMode ? 'text-slate-500' : 'text-slate-400'} aria-hidden="true">
                  ·
                </span>
                <span className="tabular-nums opacity-90">{`${activeCadenceBpm.toFixed(1)}/m`}</span>
                {pacerTimerLabel && (
                  <span className="hidden lg:inline tabular-nums opacity-75">
                    {pacerTimerLabel}
                  </span>
                )}
                <span
                  ref={pillFillRef}
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 h-[2px] origin-left will-change-transform"
                  style={{ transform: 'scaleX(0)', backgroundColor: 'var(--ht-primary)' }}
                />
              </button>

              <button
                type="button"
                onClick={e => {
                  const opening = !pacerPopoverOpen;
                  if (opening) {
                    onCloseStyleEditor?.();
                    const anchor =
                      (e.currentTarget.closest('[data-pacer-anchor]') as HTMLElement | null) || e.currentTarget;
                    pacerAnchorElRef.current = anchor;
                    setPacerPopoverPos(computePacerPopoverPos(anchor));
                  }
                  setThemePopoverOpen(false);
                  setPacerPopoverOpen(o => !o);
                }}
                aria-expanded={pacerPopoverOpen}
                aria-label="Open Breath Pacer Studio"
                title="Breath Pacer Studio (Patterns, Timing, Timer, Haptics & Breath Audio)"
                className={`h-9 w-8 inline-flex items-center justify-center border-l transition-colors shrink-0 border-[rgb(var(--ht-border-rgb)/0.72)] ${
                  isDarkMode
                    ? 'text-slate-300 hover:text-white hover:bg-white/10'
                    : 'text-slate-600 hover:text-slate-950 hover:bg-black/5'
                }`}
              >
                <ChevronDown
                  size={13}
                  className={`transition-transform ${pacerPopoverOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
          </div>

          {/* Right: Quiet Telemetry + Intuitive/Empirical + Theme Swatches + Day/Night + Mute + Polar H10 */}
          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
            <div className="hidden xl:flex items-center gap-1.5 text-xs font-mono tabular-nums whitespace-nowrap pr-1">
              <span className={isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}>
                {bpmValue} <span className="text-[10.5px] text-slate-500 font-normal">BPM</span>
              </span>
              {statusBadge}
              <span className={isDarkMode ? 'text-slate-700' : 'text-slate-300'} aria-hidden="true">·</span>
              <span
                className={
                  showCoherence && coherenceScore >= 70
                    ? isDarkMode
                      ? 'text-emerald-400 font-semibold'
                      : 'text-emerald-700 font-semibold'
                    : isDarkMode
                      ? 'text-slate-300'
                      : 'text-slate-700'
                }
              >
                {showCoherence ? `${Math.round(coherenceScore)}%` : '--'}
              </span>
            </div>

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
                className={`h-7 px-2 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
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
                className={`h-7 px-2 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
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

            {/* Quick Theme Swatch Popover */}
            <div ref={themeBtnRef} className="relative inline-flex items-center">
              <button
                type="button"
                onClick={() => {
                  const opening = !themePopoverOpen;
                  if (opening) {
                    onCloseStyleEditor?.();
                    setPacerPopoverOpen(false);
                    setThemePopoverPos(computeThemePopoverPos(themeBtnRef.current));
                  }
                  setThemePopoverOpen(o => !o);
                }}
                aria-expanded={themePopoverOpen}
                aria-label="Quick Theme Switcher"
                title={`Theme: ${activeTheme.name}`}
                className={`${iconBtn} ${
                  themePopoverOpen
                    ? isDarkMode
                      ? '!border-cyan-500/45 !bg-cyan-500/12'
                      : '!border-cyan-500 !bg-cyan-50'
                    : ''
                }`}
              >
                <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-black/20"
                    style={{ backgroundColor: activeTheme.accents.primary }}
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-black/20"
                    style={{ backgroundColor: activeTheme.accents.harmony }}
                  />
                </span>
                <span className="hidden xl:inline text-[11px]">Themes</span>
              </button>
            </div>

            {/* Day / Night Mode Button */}
            <button
              type="button"
              onClick={() => {
                onCloseStyleEditor?.();
                onToggleDayNight();
              }}
              title={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
              aria-label={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
              className={`${iconBtn} ${
                themeMode === 'day' ? '!border-amber-400 !bg-amber-50 !text-amber-800' : ''
              }`}
            >
              {themeMode === 'day' ? <Moon size={14} /> : <Sun size={14} />}
              <span className="sr-only xl:not-sr-only text-[11px]">
                {themeMode === 'day' ? 'Night' : 'Day'}
              </span>
            </button>

            {/* Master Mute */}
            <button
              type="button"
              onClick={() => {
                onCloseStyleEditor?.();
                setMasterMuted(!masterMuted);
              }}
              aria-pressed={masterMuted}
              aria-label={masterMuted ? 'Unmute all sound' : 'Mute all sound'}
              title={masterMuted ? 'Unmute all sound' : 'Mute all sound'}
              className={`${iconBtn} w-9 px-0 ${
                masterMuted
                  ? isDarkMode
                    ? '!border-rose-500/50 !bg-rose-500/15 !text-rose-300'
                    : '!border-rose-400 !bg-rose-50 !text-rose-700'
                  : ''
              }`}
            >
              {masterMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>

            {renderHardwareCta(false)}
          </div>
        </div>

        {/* MOBILE CLEAN 2-ROW HEADER (<md) */}
        <div className="md:hidden px-2.5 pt-2 pb-2 flex flex-col gap-1.5">
          {/* Row 1: [Sidebar] Logo | quiet BPM | Polar H10 */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={onToggleRail}
                aria-label={railOpen ? 'Close instrument menu sidebar' : 'Open instrument menu sidebar'}
                aria-expanded={railOpen}
                className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border shrink-0 ${
                  railOpen
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-700'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-300'
                      : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <PanelLeft size={15} />
              </button>

              <button
                type="button"
                onClick={() => {
                  closeAllPopovers();
                  onCloseStyleEditor?.();
                  if (onSelectTab) onSelectTab('home');
                  else onSelectLayout('holistic_biofeedback');
                }}
                aria-label="The HeART App"
                className={`inline-flex items-center h-8 leading-none text-[15px] tracking-tight whitespace-nowrap shrink-0 ${
                  isDarkMode ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                <BrandWordmark primaryColor={primaryColor} />
                <span className="sr-only">The HeART App</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center gap-1 text-xs font-mono tabular-nums">
                <span className={isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}>
                  {bpmValue}
                  <span className="text-[10px] text-slate-500 font-normal ml-0.5">BPM</span>
                </span>
                {statusBadge}
              </div>
              {renderHardwareCta(true)}
            </div>
          </div>

          {/* Row 2: Prominent Breath Pacer Split Pill + Intuitive/Empirical + Day/Night + Mute */}
          <div className="flex items-center gap-1.5">
            <div
              className="relative flex-1 min-w-0 inline-flex items-center"
              ref={mobilePacerPopoverRef}
              data-pacer-anchor
            >
              <div
                className="w-full inline-flex items-center rounded-full border overflow-hidden"
                style={pacerPillStyle}
              >
                <button
                  type="button"
                  onClick={() => {
                    onCloseStyleEditor?.();
                    if (useBridgePacer && bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
                    else onTogglePacer();
                  }}
                  aria-pressed={effectivePacerRunning}
                  aria-label="Toggle breath pacer"
                  className={`relative overflow-hidden flex-1 min-w-0 h-9 pl-3 pr-2 inline-flex items-center gap-1.5 text-xs font-mono whitespace-nowrap ${
                    effectivePacerRunning
                      ? isDarkMode
                        ? 'text-cyan-100'
                        : 'text-cyan-950'
                      : isDarkMode
                        ? 'text-slate-200'
                        : 'text-slate-800'
                  }`}
                >
                  {effectivePacerRunning ? (
                    <span
                      ref={mobileDotRef}
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--ht-primary)' }}
                    />
                  ) : (
                    <Play size={10} fill="currentColor" style={{ color: primaryColor }} className="shrink-0" />
                  )}
                  <span ref={mobilePhaseRef} className="font-semibold font-sans truncate">
                    Breathe
                  </span>
                  <span className="tabular-nums opacity-85 ml-auto text-[11px]">
                    {`${activeCadenceBpm.toFixed(1)}/m`}
                  </span>
                  <span
                    ref={mobilePillFillRef}
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[2px] origin-left will-change-transform"
                    style={{ transform: 'scaleX(0)', backgroundColor: 'var(--ht-primary)' }}
                  />
                </button>

                <button
                  type="button"
                  onClick={e => {
                    const opening = !pacerPopoverOpen;
                    if (opening) {
                      onCloseStyleEditor?.();
                      const anchor =
                        (e.currentTarget.closest('[data-pacer-anchor]') as HTMLElement | null) || e.currentTarget;
                      pacerAnchorElRef.current = anchor;
                      setPacerPopoverPos(computePacerPopoverPos(anchor));
                    }
                    setThemePopoverOpen(false);
                    setPacerPopoverOpen(o => !o);
                  }}
                  aria-expanded={pacerPopoverOpen}
                  aria-label="Open Breath Pacer Studio"
                  className={`h-9 w-8 inline-flex items-center justify-center border-l shrink-0 border-[rgb(var(--ht-border-rgb)/0.72)] ${
                    isDarkMode ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  <ChevronDown size={13} className={`transition-transform ${pacerPopoverOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onChangeGlobalLens(isIntuitive ? 'CLASSICAL' : 'INTUITIVE')}
              className={`h-9 px-2 rounded-lg border text-[11px] font-medium shrink-0 ${
                isDarkMode
                  ? 'border-slate-800 bg-slate-900/75 text-emerald-300'
                  : 'border-slate-200 bg-white text-emerald-700'
              }`}
              title="Toggle Intuitive / Empirical lens"
            >
              {isIntuitive ? 'Intuitive' : 'Empirical'}
            </button>

            <button
              type="button"
              onClick={onToggleDayNight}
              aria-label={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
              className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border shrink-0 ${
                themeMode === 'day'
                  ? 'border-amber-400 bg-amber-50 text-amber-800'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/75 text-slate-300'
                    : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              {themeMode === 'day' ? <Moon size={14} /> : <Sun size={14} />}
              <span className="sr-only">{themeMode === 'day' ? 'Night' : 'Day'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMasterMuted(!masterMuted)}
              aria-pressed={masterMuted}
              aria-label={masterMuted ? 'Unmute all sound' : 'Mute all sound'}
              className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border shrink-0 ${
                masterMuted
                  ? isDarkMode
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-rose-400 bg-rose-50 text-rose-700'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/75 text-slate-300'
                    : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              {masterMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
        </div>
      </header>

      {/* FULL-WIDTH UNDER-HEADER 3PX BREATH TIDE HAIRLINE */}
      {effectivePacerRunning && (
        <div
          aria-hidden="true"
          data-testid="header-breath-progress-bar"
          className={`h-[3px] w-full overflow-hidden ${isDarkMode ? 'bg-slate-900/90' : 'bg-slate-200/90'}`}
        >
          <div
            ref={progressFillRef}
            className="h-full w-full origin-left will-change-transform"
            style={{ transform: 'scaleX(0)', backgroundColor: 'var(--ht-primary)' }}
          />
        </div>
      )}

      {/* SINGLE VIEWPORT-CLAMPED BREATH PACER STUDIO POPOVER (Desktop + Mobile) */}
      {pacerPopoverOpen && pacerPopoverPos && (
        <div
          ref={pacerPopoverPanelRef}
          className="fixed z-[65]"
          style={{ left: pacerPopoverPos.left, top: pacerPopoverPos.top }}
        >
          {renderPacerPopoverContent()}
        </div>
      )}

      {/* QUICK THEME SWATCH POPOVER */}
      {themePopoverOpen && themePopoverPos && (
        <div
          ref={themePanelRef}
          role="dialog"
          aria-label="Quick Theme Switcher"
          className={`fixed z-[65] w-[min(280px,calc(100vw-16px))] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-2xl border p-3.5 shadow-2xl space-y-3 backdrop-blur-xl ${
            isDarkMode
              ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.97)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-100'
              : 'bg-[rgb(var(--ht-card-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-900'
          }`}
          style={{ left: themePopoverPos.left, top: themePopoverPos.top }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">Quick Themes</span>
            <button
              type="button"
              onClick={onToggleDayNight}
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                themeMode === 'day'
                  ? 'border-amber-400 bg-amber-50 text-amber-800'
                  : isDarkMode
                    ? 'border-slate-700 bg-slate-900 text-slate-200'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              {themeMode === 'day' ? <Moon size={11} /> : <Sun size={11} />}
              <span>{themeMode === 'day' ? 'Night' : 'Day'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {quickThemes.map(t => {
              const selected = activeThemeId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onSelectTheme?.(t.id);
                    setThemePopoverOpen(false);
                  }}
                  className={`px-2 py-2 rounded-xl border text-left transition-colors ${
                    selected
                      ? isDarkMode
                        ? 'border-cyan-400/60 bg-cyan-500/15'
                        : 'border-cyan-500 bg-cyan-50'
                      : isDarkMode
                        ? 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                        : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-1 mb-1">
                    {t.swatch.slice(0, 3).map((hex, i) => (
                      <span
                        key={i}
                        className="h-2.5 w-2.5 rounded-full border border-black/15"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <span className={`text-[9px] ml-auto uppercase ${isDarkMode ? 'text-slate-500' : 'text-slate-500'}`}>
                      {t.mode === 'dark' ? 'N' : 'D'}
                    </span>
                  </div>
                  <div className="text-[11px] font-medium truncate">{t.name}</div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-700/30">
            {onOpenThemeGallery && (
              <button
                type="button"
                onClick={() => {
                  closeAllPopovers();
                  onCloseStyleEditor?.();
                  onOpenThemeGallery();
                }}
                className={`h-8 px-3 rounded-lg border text-xs font-medium ${
                  isDarkMode
                    ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                    : 'border-cyan-500/60 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                }`}
              >
                {`Browse All ${HEART_THEMES.length} Themes`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                onToggleStyleEditor();
              }}
              className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                showStyleEditor
                  ? isDarkMode
                    ? 'border-cyan-400/60 text-cyan-200'
                    : 'border-cyan-500 text-cyan-800'
                  : isDarkMode
                    ? 'border-slate-700 text-slate-300 hover:text-white'
                    : 'border-slate-200 text-slate-700 hover:text-slate-950'
              }`}
            >
              <Sliders size={12} />
              <span>Fine-Tune Appearance</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
