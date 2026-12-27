import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Bluetooth,
  ChevronDown,
  Moon,
  PanelLeft,
  Play,
  Sun,
  Volume2,
  VolumeX
} from 'lucide-react';
import { getHeartThemeById } from '../../config/themes';
import { ScienceLens } from '../shared/DualLensCard';
import { BreathAudioConfig, BreathPhase, NoiseColor, SimPreset } from '../../types';
import { SessionDurationSec } from '../../services/calmSessionJournal';
import { HeaderBreathPacerPopover } from '../shared/HeaderBreathPacerPopover';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { HeartLinkState } from '../../services/heartLink';
import { BrandWordmark } from './BrandWordmark';
import { distilledView } from '../../services/distilledView';
import { audioArbiter } from '../../services/audioArbiter';
import { useMasterMute, useShownHeartRate } from '../../hooks/useSettled';
import type { FooterTabId } from './AppFooterNav';
import { SignalMenuContent, isStrapBusy, resolveActiveSignalSource } from './SignalMenu';
import {
  resolveHeaderSignalButtonLabel,
  resolveHeaderStatusBadge
} from '../../services/signalLabels';
import { formatStaleHeartRateAriaLabel } from '../../services/heartRateStaleness';
import { isMotionCalm } from '../../services/motionPreference';
import { scrollElementBelowHeader, shouldScrollHomeWaveOnStart } from '../../services/guidedSessionUi';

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
  activeTab?: FooterTabId;
  onSelectTab: (tab: FooterTabId) => void;
  // Signal menu: the one place that chooses where the heartbeat comes from
  isConnected: boolean;
  isConnecting: boolean;
  btState?: HeartLinkState;
  onConnectBluetooth: () => void;
  onCancelConnect?: () => void;
  onDisconnect: () => void;
  isCameraActive: boolean;
  onToggleCamera: () => void;
  isPulseTapMode: boolean;
  onTogglePulseTap: () => void;
  pulseTapBpm?: number | null;
  isSimulating: boolean;
  isReplaying?: boolean;
  isHrStale?: boolean;
  simPreset: SimPreset;
  onSelectSimPreset: (preset: SimPreset) => void;
  onToggleSim: () => void;
  // Live vitals
  bpm: number;
  coherenceScore: number;
  coherenceReady?: boolean;
  globalLens: ScienceLens;
  onChangeGlobalLens: (lens: ScienceLens) => void;
  themeMode: 'day' | 'night';
  onToggleDayNight: () => void;
  railOpen: boolean;
  onToggleRail: () => void;
  onCloseStyleEditor?: () => void;
  activeThemeId?: string;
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
  onStartProgramSession?: () => void;
  /** Session strip (recording, replay, notices). Rendered inside the sticky shell so --shell-header-h includes it. */
  sessionStrip?: React.ReactNode;
}

/**
 * Quiet Single-Row Desktop / Clean Two-Row Mobile Shell Header:
 * - Desktop (md+): [Sidebar] + BrandWordmark | Prominent Breath Pacer Split Pill | BPM · Coh% + Intuitive/Empirical + Theme Swatches + Day/Night + Mute + Polar H10
 * - Mobile (<md): Row 1 [Sidebar] + BrandWordmark | BPM | Polar H10; Row 2 Breath Pacer Split Pill + Intuitive/Empirical + Day/Night + Mute
 * - Under-header 3px glowing Breath Tide hairline synchronized to live breathing phase.
 */
const DIAL_IN = import.meta.env.VITE_DIAL_IN === '1';

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  activeTab,
  onSelectTab,
  isConnected,
  isConnecting,
  btState = 'idle',
  onConnectBluetooth,
  onCancelConnect,
  onDisconnect,
  isCameraActive,
  onToggleCamera,
  isPulseTapMode,
  onTogglePulseTap,
  pulseTapBpm = null,
  isSimulating,
  isReplaying = false,
  isHrStale = false,
  simPreset,
  onSelectSimPreset,
  onToggleSim,
  bpm,
  coherenceScore,
  coherenceReady,
  globalLens,
  onChangeGlobalLens,
  themeMode,
  onToggleDayNight,
  railOpen,
  onToggleRail,
  onCloseStyleEditor,
  activeThemeId,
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
  onOpenBreathStudio,
  onStartProgramSession,
  sessionStrip
}) => {
  const [pacerPopoverOpen, setPacerPopoverOpen] = useState(false);
  const [pacerPopoverPos, setPacerPopoverPos] = useState<{ left: number; top: number } | null>(null);
  const [signalMenuOpen, setSignalMenuOpen] = useState(false);
  const [signalMenuPos, setSignalMenuPos] = useState<{ left: number; top: number } | null>(null);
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

  // A non-periodic mode (a breath hold, for example) has no pace to show.
  const showCadence = !useBridgePacer || Boolean(bridgeSnap?.rateBpm && bridgeSnap.rateBpm > 2);
  const bridgeAction = useBridgePacer ? bridgeSnap?.secondaryAction ?? null : null;
  const isIntuitive = globalLens === 'INTUITIVE';
  // Distilled shows only while an instrument that has such a picture is open. The private dial-in copy
  // shows it on every screen, and there it leads back to the one instrument that has it.
  const isOffered = useSyncExternalStore(distilledView.subscribe, distilledView.isOffered);
  const offersDistilled = isOffered || DIAL_IN;
  const isDistilled = useSyncExternalStore(distilledView.subscribe, distilledView.isOn);
  const chooseLens = (lens: ScienceLens) => {
    distilledView.set(false);
    if (globalLens !== lens) onChangeGlobalLens(lens);
  };
  const chooseDistilled = () => {
    if (!isIntuitive) onChangeGlobalLens('INTUITIVE');
    distilledView.set(true);
    if (DIAL_IN && !isOffered) window.location.hash = '#/lab/mechanics_somatic_suite/seismic';
  };
  // The copy opens in Distilled
  useEffect(() => {
    if (DIAL_IN) chooseDistilled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const views = [
    ...(offersDistilled
      ? [{
          label: 'Distilled',
          on: isDistilled,
          night: 'text-amber-200',
          day: 'text-amber-800',
          choose: chooseDistilled
        }]
      : []),
    { label: 'Intuitive', on: isIntuitive && !isDistilled, night: 'text-emerald-300', day: 'text-emerald-700', choose: () => chooseLens('INTUITIVE') },
    { label: 'Empirical', on: !isIntuitive && !isDistilled, night: 'text-cyan-300', day: 'text-slate-900', choose: () => chooseLens('CLASSICAL') }
  ];
  /** On a phone the switch gets a row of its own, so that all three ways to look are in plain sight. */
  const viewSwitch = (wide: boolean) => (
    <div
      className={`${wide ? 'flex w-full' : 'inline-flex'} items-center p-0.5 rounded-lg border ${
        isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
      }`}
      role="group"
      aria-label="Global science lens"
    >
      {views.map(v => (
        <button
          key={v.label}
          type="button"
          onClick={v.choose}
          aria-pressed={v.on}
          className={`${wide ? 'h-10 flex-1 text-xs' : 'h-7 px-2 text-[11px]'} font-medium rounded-md transition-colors whitespace-nowrap ${
            v.on
              ? isDarkMode
                ? `bg-slate-800 ${v.night}`
                : `bg-white shadow-sm ${v.day}`
              : isDarkMode
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
  const hasLiveBpm = bpm > 0;
  const showCoherence = !blindLocked && hasLiveBpm && (coherenceReady ?? coherenceScore > 0);
  const activeTheme = getHeartThemeById(activeThemeId);

  const shellHeaderRef = useRef<HTMLDivElement>(null);
  const pacerPopoverRef = useRef<HTMLDivElement>(null);
  const mobilePacerPopoverRef = useRef<HTMLDivElement>(null);
  const pacerPopoverPanelRef = useRef<HTMLDivElement>(null);
  const pacerAnchorElRef = useRef<HTMLElement | null>(null);
  const pacerTriggerElRef = useRef<HTMLButtonElement | null>(null);
  const waveScrollRafRef = useRef<number | null>(null);
  const signalAnchorElRef = useRef<HTMLElement | null>(null);
  const signalPanelRef = useRef<HTMLDivElement>(null);

  const headerDotRef = useRef<HTMLSpanElement>(null);
  const mobileDotRef = useRef<HTMLSpanElement>(null);
  const pillFillRef = useRef<HTMLSpanElement>(null);
  const mobilePillFillRef = useRef<HTMLSpanElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const desktopPhaseRef = useRef<HTMLSpanElement>(null);
  const mobilePhaseRef = useRef<HTMLSpanElement>(null);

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

  const computeSignalMenuPos = (anchor: HTMLElement | null): { left: number; top: number } => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const popW = Math.min(360, vw - 16);
    if (!anchor) {
      return { left: Math.max(8, vw - popW - 12), top: 60 };
    }
    const r = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(Math.round(r.right - popW), vw - popW - 8));
    const top = Math.max(52, Math.round(r.bottom + 8));
    return { left, top };
  };

  useEffect(() => {
    if (!pacerPopoverOpen && !signalMenuOpen) return;
    const syncPos = () => {
      if (pacerPopoverOpen) setPacerPopoverPos(computePacerPopoverPos(pacerAnchorElRef.current));
      if (signalMenuOpen) setSignalMenuPos(computeSignalMenuPos(signalAnchorElRef.current));
    };
    syncPos();
    window.addEventListener('resize', syncPos);
    return () => window.removeEventListener('resize', syncPos);
  }, [pacerPopoverOpen, signalMenuOpen]);

  useEffect(() => {
    return () => {
      if (waveScrollRafRef.current !== null) {
        cancelAnimationFrame(waveScrollRafRef.current);
      }
    };
  }, []);

  const returnFocusToBreathPill = () => {
    const direct = pacerTriggerElRef.current;
    if (direct && direct.isConnected && direct.getClientRects().length > 0) {
      direct.focus({ preventScroll: true });
      return;
    }
    const toggles = shellHeaderRef.current?.querySelectorAll<HTMLButtonElement>('[data-pacer-toggle]');
    if (!toggles) return;
    for (const btn of toggles) {
      if (btn.isConnected && btn.getClientRects().length > 0) {
        btn.focus({ preventScroll: true });
        return;
      }
    }
  };

  const closePacerPopover = (returnFocus = false) => {
    setPacerPopoverOpen(false);
    if (returnFocus) returnFocusToBreathPill();
  };

  const handlePacerSessionStarted = () => {
    if (!shouldScrollHomeWaveOnStart(activeTab) || typeof window === 'undefined') return;
    if (waveScrollRafRef.current !== null) {
      cancelAnimationFrame(waveScrollRafRef.current);
    }
    waveScrollRafRef.current = window.requestAnimationFrame(() => {
      waveScrollRafRef.current = null;
      scrollElementBelowHeader('home-heart-wave', shellHeaderRef.current, isMotionCalm());
    });
  };

  useEffect(() => {
    if (!pacerPopoverOpen && !signalMenuOpen) return;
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
        signalMenuOpen &&
        (!signalAnchorElRef.current || !signalAnchorElRef.current.contains(target)) &&
        (!signalPanelRef.current || !signalPanelRef.current.contains(target))
      ) {
        setSignalMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pacerPopoverOpen) closePacerPopover(true);
        setSignalMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pacerPopoverOpen, signalMenuOpen]);

  const closeAllPopovers = () => {
    setPacerPopoverOpen(false);
    setSignalMenuOpen(false);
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
      onStartProgramSession={onStartProgramSession}
      onClose={() => closePacerPopover(true)}
      onSessionStart={handlePacerSessionStarted}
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

  const signalState = { isConnected, isConnecting, btState, isCameraActive, isPulseTapMode, isSimulating, isReplaying };
  const signalSource = resolveActiveSignalSource(signalState);
  const strapBusy = isStrapBusy(signalState);
  const signalLabel = resolveHeaderSignalButtonLabel(signalSource, btState, strapBusy);

  /**
   * One Signal button. It never connects or disconnects on its own: it opens the
   * Signal menu, so a stray tap cannot drop a live strap.
   */
  const renderSignalButton = (compact: boolean) => {
    const isLive = isConnected || signalSource === 'camera' || signalSource === 'tap';
    const isReplayActive = signalSource === 'replay';
    const tone = isLive
      ? isDarkMode
        ? 'border border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
        : 'border border-emerald-500 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
      : strapBusy || isReplayActive
        ? isDarkMode
          ? 'border border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
          : 'border border-cyan-400 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
        : 'heart-primary-cta hover:brightness-110';
    return (
      <button
        type="button"
        onClick={e => {
          const opening = !signalMenuOpen;
          if (opening) {
            onCloseStyleEditor?.();
            setPacerPopoverOpen(false);
            signalAnchorElRef.current = e.currentTarget;
            setSignalMenuPos(computeSignalMenuPos(e.currentTarget));
          }
          setSignalMenuOpen(o => !o);
        }}
        aria-haspopup="dialog"
        aria-expanded={signalMenuOpen}
        aria-label={`${signalLabel || 'Connect Sensor'}. Signal source, open the menu`}
        title="Signal: choose where your heartbeat comes from"
        data-testid="signal-menu-button"
        className={`h-9 inline-flex items-center gap-1.5 pl-2.5 pr-2 lg:pl-3.5 lg:pr-2.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${tone}`}
        style={
          !isLive && !strapBusy && !isReplayActive
            ? { backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }
            : undefined
        }
      >
        {isLive ? (
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
        ) : isReplayActive ? (
          <Play size={12} className={`shrink-0 ${compact ? 'max-[389px]:hidden' : ''}`} />
        ) : (
          <Bluetooth size={13} className={`shrink-0 ${compact ? 'max-[389px]:hidden' : ''}`} />
        )}
        {signalLabel ? (
          <span>{signalLabel}</span>
        ) : (
          <>
            <span className={compact ? 'hidden' : 'hidden xl:inline'}>Connect Sensor</span>
            <span className={compact ? '' : 'xl:hidden'}>Connect</span>
          </>
        )}
        <ChevronDown size={12} className={`shrink-0 transition-transform ${signalMenuOpen ? 'rotate-180' : ''}`} />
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

  const shownBpm = useShownHeartRate(bpm);
  const bpmValue = blindLocked ? '--' : pulseTapBpm ?? shownBpm ?? '--';
  const isHrDimmed = Boolean(isHrStale && !blindLocked && pulseTapBpm === null && shownBpm !== null);
  const statusBadgeKind = resolveHeaderStatusBadge({
    blindLocked,
    pulseTapActive: pulseTapBpm !== null,
    signalSource,
    isReplaying,
    isSimulating,
    isConnected
  });

  const statusBadge = statusBadgeKind === 'BLIND' ? (
    <span
      title="Heart rate hidden during active blind heartbeat trial"
      className="px-1 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border border-indigo-400/40 leading-none"
    >
      BLIND
    </span>
  ) : statusBadgeKind === 'TAP' ? (
    <span className="px-1 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-400/40 leading-none">
      TAP
    </span>
  ) : statusBadgeKind === 'CAM' ? (
    <span className="px-1 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-400/40 leading-none">
      CAM
    </span>
  ) : statusBadgeKind === 'REPLAY' ? (
    <span className="px-1 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-400/40 leading-none">
      REPLAY
    </span>
  ) : statusBadgeKind === 'DEMO' ? (
    <span className="px-1 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-400/40 leading-none">
      DEMO
    </span>
  ) : null;

  return (
    <div ref={shellHeaderRef} data-shell-header="true" data-heart-chrome="true" className="sticky top-0 z-[60] w-full">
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
                onSelectTab('home');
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
                {showCadence && (
                  <>
                    <span className={isDarkMode ? 'text-slate-500' : 'text-slate-400'} aria-hidden="true">
                      ·
                    </span>
                    <span className="tabular-nums opacity-90">{`${activeCadenceBpm.toFixed(1)}/m`}</span>
                  </>
                )}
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

              {bridgeAction && (
                <button
                  type="button"
                  onClick={bridgeAction.onClick}
                  className={`h-9 px-3 inline-flex items-center border-l text-xs font-semibold whitespace-nowrap shrink-0 border-[rgb(var(--ht-border-rgb)/0.72)] ${
                    isDarkMode ? 'text-slate-100 hover:bg-white/10' : 'text-slate-900 hover:bg-black/5'
                  }`}
                >
                  {bridgeAction.label}
                </button>
              )}

              <button
                type="button"
                data-pacer-toggle="true"
                onClick={e => {
                  const opening = !pacerPopoverOpen;
                  if (opening) {
                    onCloseStyleEditor?.();
                    pacerTriggerElRef.current = e.currentTarget;
                    const anchor =
                      (e.currentTarget.closest('[data-pacer-anchor]') as HTMLElement | null) || e.currentTarget;
                    pacerAnchorElRef.current = anchor;
                    setPacerPopoverPos(computePacerPopoverPos(anchor));
                  }
                  setSignalMenuOpen(false);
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

          {/* Right: live vitals + Intuitive/Empirical + Day/Night + Mute + Signal menu */}
          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
            <div className="hidden xl:flex items-center gap-1.5 text-xs font-mono tabular-nums whitespace-nowrap pr-1">
              <span
                aria-label={isHrDimmed ? formatStaleHeartRateAriaLabel(bpmValue) : undefined}
                title={isHrDimmed ? 'Last reading before the strap dropped out' : undefined}
                className={`${isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}${isHrDimmed ? ' opacity-45' : ''}`}
              >
                {bpmValue} <span className="text-[10.5px] text-slate-500 font-normal">BPM</span>
              </span>
              {statusBadge}
              {!isIntuitive && (
                <>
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
                    Coh {showCoherence ? `${Math.round(coherenceScore)}%` : '--'}
                  </span>
                </>
              )}
            </div>

            {viewSwitch(false)}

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

            {renderSignalButton(false)}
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
                  onSelectTab('home');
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
                <span
                  aria-label={isHrDimmed ? formatStaleHeartRateAriaLabel(bpmValue) : undefined}
                  title={isHrDimmed ? 'Last reading before the strap dropped out' : undefined}
                  className={`${isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}${isHrDimmed ? ' opacity-45' : ''}`}
                >
                  {bpmValue}
                  <span className="text-[10px] text-slate-500 font-normal ml-0.5 max-[429px]:hidden">BPM</span>
                </span>
                {statusBadge}
              </div>
              {renderSignalButton(true)}
            </div>
          </div>

          {/* Row 2: Prominent Breath Pacer Split Pill + Intuitive/Empirical + Day/Night + Mute.
              Distilled leaves it out unless the pacer runs or the app is muted. */}
          <div className={`flex items-center gap-1.5 ${isDistilled && !effectivePacerRunning && !masterMuted ? 'hidden' : ''}`}>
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
                  {showCadence && (
                    <span className="tabular-nums opacity-85 ml-auto text-[11px]">
                      {`${activeCadenceBpm.toFixed(1)}/m`}
                    </span>
                  )}
                  <span
                    ref={mobilePillFillRef}
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[2px] origin-left will-change-transform"
                    style={{ transform: 'scaleX(0)', backgroundColor: 'var(--ht-primary)' }}
                  />
                </button>

                {bridgeAction && (
                  <button
                    type="button"
                    onClick={bridgeAction.onClick}
                    className={`h-9 px-2.5 inline-flex items-center border-l text-xs font-semibold whitespace-nowrap shrink-0 border-[rgb(var(--ht-border-rgb)/0.72)] ${
                      isDarkMode ? 'text-slate-100' : 'text-slate-900'
                    }`}
                  >
                    {bridgeAction.label}
                  </button>
                )}

                <button
                  type="button"
                  data-pacer-toggle="true"
                  onClick={e => {
                    const opening = !pacerPopoverOpen;
                    if (opening) {
                      onCloseStyleEditor?.();
                      pacerTriggerElRef.current = e.currentTarget;
                      const anchor =
                        (e.currentTarget.closest('[data-pacer-anchor]') as HTMLElement | null) || e.currentTarget;
                      pacerAnchorElRef.current = anchor;
                      setPacerPopoverPos(computePacerPopoverPos(anchor));
                    }
                    setSignalMenuOpen(false);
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

            {!offersDistilled && (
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
            )}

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

          {offersDistilled && viewSwitch(true)}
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

      {/* SESSION STRIP: only present while recording, replaying or showing a notice */}
      {sessionStrip}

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

      {/* SIGNAL MENU: the single home for choosing the heartbeat source */}
      {signalMenuOpen && signalMenuPos && (
        <div
          ref={signalPanelRef}
          role="dialog"
          aria-label="Signal menu"
          className={`fixed z-[65] w-[min(360px,calc(100vw-16px))] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl ${
            isDarkMode
              ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.97)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-100'
              : 'bg-[rgb(var(--ht-card-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-900'
          }`}
          style={{ left: signalMenuPos.left, top: signalMenuPos.top }}
        >
          <SignalMenuContent
            isDarkMode={isDarkMode}
            isIntuitive={isIntuitive}
            isConnected={isConnected}
            isConnecting={isConnecting}
            btState={btState}
            isCameraActive={isCameraActive}
            isPulseTapMode={isPulseTapMode}
            isSimulating={isSimulating}
            isReplaying={isReplaying}
            simPreset={simPreset}
            onSelectSimPreset={onSelectSimPreset}
            onToggleSim={onToggleSim}
            onConnectBluetooth={onConnectBluetooth}
            onCancelConnect={onCancelConnect}
            onDisconnect={onDisconnect}
            onToggleCamera={onToggleCamera}
            onTogglePulseTap={() => {
              const turningOn = !isPulseTapMode;
              onTogglePulseTap();
              // The tap pad lives on Home, so turning it on takes you there.
              if (turningOn) {
                onCloseStyleEditor?.();
                onSelectTab('home');
              }
            }}
            onDone={closeAllPopovers}
          />
        </div>
      )}
    </div>
  );
};
