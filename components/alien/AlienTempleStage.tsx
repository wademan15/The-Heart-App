import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ALIEN_CHAMBERS,
  AdaptiveQualityGovernor,
  DEFAULT_HORIZON_1A_TUNING,
  computeDemoHeartRateBpm,
  resolveAlienQuality,
  type AlienChamberId,
  type AlienLookIndex,
  type AlienQualityPreset,
  type AlienRenderFrame,
  type AlienStageProps,
  type HorizonLook1ATuning,
  type InteroStarNode,
  type PeaceStarNode,
  type ResolvedAlienQuality
} from './alienTypes';
import {
  BlindFeelEyeGlyph,
  BreathApertureGlyph,
  ChamberGlyph,
  ConstellationIrisGlyph,
  SoundwaveGlyph,
  StarBirthGlyph,
  ZenFullscreenGlyph
} from './AlienGlyphs';
import { renderChamber1Horizon } from './renderers/renderChamber1Horizon';
import { renderChamber2Cymatic } from './renderers/renderChamber2Cymatic';
import { renderChamber3Vessel } from './renderers/renderChamber3Vessel';
import { renderChamber4Mind } from './renderers/renderChamber4Mind';
import { renderChamber5Peace } from './renderers/renderChamber5Peace';
import { OpticalBloomPass } from './renderers/alienBloom';
import { AlienCodexModal } from './AlienCodexModal';
import {
  AlienHorizonTunerPanel,
  type HorizonTunerPreviewMode
} from './AlienHorizonTunerPanel';
import { AlienTutorialOverlay } from './AlienTutorialOverlay';
import { AlienAudioMixerPopover } from './AlienAudioMixerPopover';
import { getTutorialForLook } from './alienTutorialData';
import { lazyWithReload } from '../../utils/lazyWithReload';

const AlienGlassHeart3D = lazyWithReload(() => import('./AlienGlassHeart3D'));
const AlienHorizonGlass3D = lazyWithReload(() => import('./AlienHorizonGlass3D'));
import {
  alienAudioEngine,
  computePacerBreathPhaseRad,
  type AlienAudioMixerConfig,
  type SoundscapeLoadingState
} from '../../services/alienAudioEngine';
import { getPhoneHeartKind, getPhoneHeartLabel } from '../../services/phoneHeartSource';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { getCircleSyncForVisuals } from '../../services/circleLink';
import { readRecentRPeaks } from '../../services/ppgBus';
import { breathPace, rateAt, recentBeats, RESTING_BPM, type TraceBeat } from './liveHeartTrace';
import {
  appendCoherenceSession,
  computeOptimalResonance,
  loadCoherenceSessions,
  subscribeCoherenceSessions,
  type CoherenceSessionRecord
} from '../../services/coherenceMemory';
import { fetchLiveSpaceWeather } from '../../services/spaceWeather';
import { MODULE_MAP } from '../../config/moduleCatalog';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { useLens } from '../shared/lens';
import { useShownHeartRate } from '../../hooks/useSettled';
import { isMotionCalm } from '../../services/motionPreference';

const CHAMBER_STORAGE_KEY = 'heartapp_alien_temple_state_v2';
const HORIZON_1A_TUNING_KEY = 'heartapp_horizon_1a_tuning_v2';
const ALIEN_QUALITY_KEY = 'heartapp_alien_quality_v1';
/** How quickly the ribbon moves to each beat of a real heart: settled within about half a second. */
const LIVE_RIBBON_OMEGA = 5;

const QUALITY_PILLS: { id: AlienQualityPreset; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'performance', label: 'Perf' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' }
];

function loadSavedQuality(): AlienQualityPreset {
  try {
    const raw = localStorage.getItem(ALIEN_QUALITY_KEY);
    if (raw === 'auto' || raw === 'performance' || raw === 'balanced' || raw === 'high' || raw === 'ultra') {
      return raw;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

function loadSaved1ATuning(): HorizonLook1ATuning {
  try {
    const raw = localStorage.getItem(HORIZON_1A_TUNING_KEY);
    if (!raw) return { ...DEFAULT_HORIZON_1A_TUNING };
    const parsed = JSON.parse(raw) as Partial<HorizonLook1ATuning>;
    const merged: HorizonLook1ATuning = { ...DEFAULT_HORIZON_1A_TUNING };
    for (const k of Object.keys(DEFAULT_HORIZON_1A_TUNING) as (keyof HorizonLook1ATuning)[]) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v)) {
        merged[k] = v;
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_HORIZON_1A_TUNING };
  }
}

const LOOK_CODES = ['A', 'B', 'C', 'D', 'E'] as const;
const CHAMBER_DOCK_LABELS: Record<AlienChamberId, string> = {
  horizon: 'Horizon',
  cymatic: 'Cymatic',
  vessel: 'Heart',
  mind: 'Mind',
  peace: 'Peace'
};
const QUICK_BREATH_RATES = [4.5, 5.0, 5.5, 6.0, 6.5, 7.0] as const;
const EMPTY_ECG_TAIL: number[] = [];
const CANVAS_2D_MAX_DPR: Record<ResolvedAlienQuality, number> = {
  performance: 1.0,
  balanced: 1.25,
  high: 1.5,
  ultra: 2.0
};

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function recordsToPeaceStars(records: CoherenceSessionRecord[]): PeaceStarNode[] {
  return records.slice(0, 48).map((r) => {
    const dt = new Date(r.timestamp);
    const hours = dt.getHours() + dt.getMinutes() / 60;
    const hourAngleRad = (hours / 24) * Math.PI * 2;
    const cohNorm = clamp((r.coherenceScore || 50) / 100, 0, 1);
    return {
      id: r.id,
      hourAngleRad,
      radiusNorm: clamp(0.26 + (1 - cohNorm) * 0.66, 0.25, 0.95),
      coherence: clamp(r.coherenceScore || 50, 0, 100),
      isHardware: r.note?.includes('H10') ?? false,
      timestamp: r.timestamp
    };
  });
}

function loadSavedSelection(): {
  chamber: AlienChamberId;
  looks: Record<AlienChamberId, AlienLookIndex>;
} {
  const defaults: Record<AlienChamberId, AlienLookIndex> = {
    horizon: 0,
    cymatic: 0,
    vessel: 0,
    mind: 0,
    peace: 0
  };
  try {
    const raw = localStorage.getItem(CHAMBER_STORAGE_KEY);
    if (!raw) return { chamber: 'horizon', looks: defaults };
    const parsed = JSON.parse(raw);
    const validChambers: AlienChamberId[] = ['horizon', 'cymatic', 'vessel', 'mind', 'peace'];
    const chamber: AlienChamberId = validChambers.includes(parsed.chamber) ? parsed.chamber : 'horizon';
    const looks = { ...defaults };
    for (const c of validChambers) {
      const idx = parsed.looks?.[c];
      if (idx === 0 || idx === 1 || idx === 2 || idx === 3 || idx === 4) {
        looks[c] = idx;
      }
    }
    return { chamber, looks };
  } catch {
    return { chamber: 'horizon', looks: defaults };
  }
}

export const AlienTempleStage: React.FC<AlienStageProps> = React.memo((props) => {
  const { isIntuitive } = useLens();
  const initial = useMemo(() => loadSavedSelection(), []);
  const [activeChamber, setActiveChamber] = useState<AlienChamberId>(initial.chamber);
  const [lookByChamber, setLookByChamber] = useState<Record<AlienChamberId, AlienLookIndex>>(initial.looks);
  const [audioOn, setAudioOn] = useState<boolean>(() => alienAudioEngine.isActive());
  const [audioConfig, setAudioConfig] = useState<AlienAudioMixerConfig>(() => alienAudioEngine.getConfig());
  const [audioLoading, setAudioLoading] = useState<SoundscapeLoadingState>(() => alienAudioEngine.getLoadingState());
  const [activeDockPopover, setActiveDockPopover] = useState<'none' | 'breath' | 'audio'>('none');
  const breathDockRef = useRef<HTMLDivElement | null>(null);
  const breathPopoverPanelRef = useRef<HTMLDivElement | null>(null);
  const breathShiftRef = useRef(0);
  const [breathShiftX, setBreathShiftX] = useState(0);

  useLayoutEffect(() => {
    if (activeDockPopover !== 'breath') {
      if (breathShiftRef.current !== 0) {
        breathShiftRef.current = 0;
        setBreathShiftX(0);
      }
      return;
    }
    const clampBreathPopover = () => {
      const el = breathPopoverPanelRef.current;
      if (!el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const baseLeft = rect.left - breathShiftRef.current;
      const baseRight = rect.right - breathShiftRef.current;
      const vw = window.innerWidth;
      let next = 0;
      if (baseLeft < 8) next = 8 - baseLeft;
      else if (baseRight > vw - 8) next = vw - 8 - baseRight;
      const rounded = Math.round(next);
      if (rounded !== breathShiftRef.current) {
        breathShiftRef.current = rounded;
        setBreathShiftX(rounded);
      }
    };
    clampBreathPopover();
    window.addEventListener('resize', clampBreathPopover);
    return () => window.removeEventListener('resize', clampBreathPopover);
  }, [activeDockPopover, props.isPacerRunning]);
  const audioDockRef = useRef<HTMLDivElement | null>(null);
  const popoverCloseTimerRef = useRef<number | null>(null);
  const isDraggingAudioRef = useRef(false);
  const audioPopoverPinnedRef = useRef(false);
  const [showIrisDrawer, setShowIrisDrawer] = useState(false);
  const [showCodex, setShowCodex] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialBeatIdx, setTutorialBeatIdx] = useState(0);
  const [showHorizonTuner, setShowHorizonTuner] = useState(false);
  const [tunerPreviewMode, setTunerPreviewMode] = useState<HorizonTunerPreviewMode>('live');
  const [look1ATuning, setLook1ATuning] = useState<HorizonLook1ATuning>(() => loadSaved1ATuning());
  const [qualityPreset, setQualityPreset] = useState<AlienQualityPreset>(() => loadSavedQuality());
  const resolvedQuality = useMemo(() => resolveAlienQuality(qualityPreset), [qualityPreset]);
  const [autoTier, setAutoTier] = useState<ResolvedAlienQuality>(() => resolveAlienQuality('auto'));
  const effectiveQuality: ResolvedAlienQuality = qualityPreset === 'auto' ? autoTier : resolvedQuality;
  const effectiveQualityRef = useRef<ResolvedAlienQuality>(effectiveQuality);
  effectiveQualityRef.current = effectiveQuality;
  const qualityPresetRef = useRef<AlienQualityPreset>(qualityPreset);
  qualityPresetRef.current = qualityPreset;
  const governorRef = useRef<AdaptiveQualityGovernor | null>(null);
  if (!governorRef.current) {
    governorRef.current = new AdaptiveQualityGovernor(resolveAlienQuality('auto'));
    if (typeof performance !== 'undefined') {
      governorRef.current.setWarmup(performance.now() + 2000);
    }
  }
  const [liveFps, setLiveFps] = useState<number | null>(null);
  const [liveFrameMs, setLiveFrameMs] = useState<number>(0);
  const fpsListenRef = useRef(false);
  const stage3DRenderRef = useRef<((nowMs: number) => void) | null>(null);
  fpsListenRef.current = showIrisDrawer || showHorizonTuner;
  const [zenMode, setZenMode] = useState(false);
  const [blindFeelMode, setBlindFeelMode] = useState(false);
  const [hudDimmed, setHudDimmed] = useState(false);
  const [whisperText, setWhisperText] = useState<string>('');
  const [whisperVisible, setWhisperVisible] = useState(false);
  const [fadeVeil, setFadeVeil] = useState(0);
  const [starAnchoredPulse, setStarAnchoredPulse] = useState(false);
  const [unfoldHelix, setUnfoldHelix] = useState(false);
  const [emphasizeFibers, setEmphasizeFibers] = useState(false);
  const [horizon3DFallback, setHorizon3DFallback] = useState(false);
  const horizon3DFallbackRef = useRef(false);
  horizon3DFallbackRef.current = horizon3DFallback;
  const latestFrameRef = useRef<AlienRenderFrame | null>(null);

  // Persistent Peace Constellation & Space Weather (Chamber V)
  const [peaceRecords, setPeaceRecords] = useState<CoherenceSessionRecord[]>(() => loadCoherenceSessions());
  const [spaceWeather, setSpaceWeather] = useState<{ kp: number; wind: number }>({ kp: 2.2, wind: 385 });

  const activeLook: AlienLookIndex = lookByChamber[activeChamber];
  const chamberSpec = useMemo(
    () => ALIEN_CHAMBERS.find((c) => c.id === activeChamber) ?? ALIEN_CHAMBERS[0],
    [activeChamber]
  );
  const lookSpec = chamberSpec.looks[activeLook];
  const tutorialAnchorsRef = useRef<Record<string, { xPct: number; yPct: number }>>({});
  const activeTutorialBeats = useMemo(
    () => getTutorialForLook(activeChamber, activeLook),
    [activeChamber, activeLook]
  );
  const tutorialBeat =
    showTutorial && activeTutorialBeats
      ? activeTutorialBeats[Math.max(0, Math.min(activeTutorialBeats.length - 1, tutorialBeatIdx))]
      : null;

  const showTutorialRef = useRef(false);
  showTutorialRef.current = showTutorial && !zenMode;
  const onActiveChamberChangeRef = useRef(props.onActiveChamberChange);
  onActiveChamberChangeRef.current = props.onActiveChamberChange;

  useEffect(() => {
    onActiveChamberChangeRef.current?.(activeChamber);
  }, [activeChamber]);

  useEffect(() => {
    const base = resolveAlienQuality('auto');
    governorRef.current?.reset(
      base,
      typeof performance !== 'undefined' ? performance.now() + 1200 : 0
    );
    if (qualityPreset === 'auto') {
      setAutoTier(base);
    }
  }, [qualityPreset]);

  const tutorialTargetRef = useRef<{
    active: boolean;
    coherence: number;
    mayerLock: number;
    pastGoldFill: number;
  }>({ active: false, coherence: 0.7, mayerLock: 0.7, pastGoldFill: 0.3 });

  const tunerTarget =
    showHorizonTuner && activeChamber === 'horizon' && activeLook === 0 && tunerPreviewMode !== 'live'
      ? tunerPreviewMode === 'scattered'
        ? { coherence: 0.14, mayerLock: 0.12, pastGoldFill: 0.0 }
        : tunerPreviewMode === 'approach'
          ? { coherence: 0.56, mayerLock: 0.54, pastGoldFill: 0.35 }
          : tunerPreviewMode === 'ignition'
            ? { coherence: 0.78, mayerLock: 0.78, pastGoldFill: 0.65 }
            : { coherence: 0.96, mayerLock: 0.96, pastGoldFill: 1.0 }
      : null;

  tutorialTargetRef.current = tutorialBeat
    ? {
        active: true,
        coherence: tutorialBeat.demoState.coherence,
        mayerLock: tutorialBeat.demoState.mayerLock,
        pastGoldFill: tutorialBeat.demoState.pastGoldFill
      }
    : tunerTarget
      ? { active: true, ...tunerTarget }
      : { active: false, coherence: 0.7, mayerLock: 0.7, pastGoldFill: 0.3 };

  const closeDockPopover = useCallback(() => {
    if (popoverCloseTimerRef.current) {
      window.clearTimeout(popoverCloseTimerRef.current);
      popoverCloseTimerRef.current = null;
    }
    isDraggingAudioRef.current = false;
    audioPopoverPinnedRef.current = false;
    setActiveDockPopover('none');
  }, []);

  const openDockPopover = useCallback((which: 'breath' | 'audio') => {
    if (popoverCloseTimerRef.current) {
      window.clearTimeout(popoverCloseTimerRef.current);
      popoverCloseTimerRef.current = null;
    }
    if (which !== 'audio') {
      audioPopoverPinnedRef.current = false;
    }
    setActiveDockPopover(which);
  }, []);

  const scheduleDockPopoverClose = useCallback(() => {
    if (isDraggingAudioRef.current || audioPopoverPinnedRef.current) return;
    if (popoverCloseTimerRef.current) window.clearTimeout(popoverCloseTimerRef.current);
    popoverCloseTimerRef.current = window.setTimeout(() => {
      popoverCloseTimerRef.current = null;
      if (!isDraggingAudioRef.current && !audioPopoverPinnedRef.current) {
        setActiveDockPopover('none');
      }
    }, 260);
  }, []);

  const toggleZenMode = useCallback(() => {
    setZenMode((prev) => {
      const next = !prev;
      if (next) {
        setShowIrisDrawer(false);
        setShowTutorial(false);
        setShowCodex(false);
        setShowHorizonTuner(false);
        setTunerPreviewMode('live');
        closeDockPopover();
      }
      return next;
    });
  }, [closeDockPopover]);

  useEffect(() => {
    if (activeDockPopover === 'none') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (breathDockRef.current?.contains(target) || audioDockRef.current?.contains(target)) {
        return;
      }
      closeDockPopover();
    };
    const onPointerUpGlobal = () => {
      isDraggingAudioRef.current = false;
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUpGlobal);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUpGlobal);
    };
  }, [activeDockPopover, closeDockPopover]);

  useEffect(() => {
    if (showIrisDrawer || showTutorial || showCodex || showHorizonTuner || activeDockPopover !== 'none') {
      setHudDimmed(false);
    }
  }, [showIrisDrawer, showTutorial, showCodex, showHorizonTuner, activeDockPopover]);

  useEffect(() => {
    return () => {
      if (popoverCloseTimerRef.current) {
        window.clearTimeout(popoverCloseTimerRef.current);
      }
    };
  }, []);

  const startTutorialFor = useCallback(
    (ch: AlienChamberId, lk: AlienLookIndex) => {
      const beats = getTutorialForLook(ch, lk);
      if (!beats) return;
      if (ch !== activeChamber) setActiveChamber(ch);
      if (lk !== lookByChamber[ch]) {
        setLookByChamber((prev) => ({ ...prev, [ch]: lk }));
      }
      setTutorialBeatIdx(0);
      setShowTutorial(true);
      setShowCodex(false);
      setShowIrisDrawer(false);
      setShowHorizonTuner(false);
      setTunerPreviewMode('live');
      closeDockPopover();
      alienAudioEngine.triggerDecodeTick(0);
    },
    [activeChamber, lookByChamber, closeDockPopover]
  );

  const handleTutorialBeatChange = useCallback((nextIdx: number) => {
    setTutorialBeatIdx(nextIdx);
    alienAudioEngine.triggerDecodeTick(nextIdx);
  }, []);

  const personalOpt = useMemo(() => computeOptimalResonance(peaceRecords), [peaceRecords]);
  const peaceStars = useMemo(() => recordsToPeaceStars(peaceRecords), [peaceRecords]);

  // Persist user's active chamber + per-chamber look
  useEffect(() => {
    try {
      localStorage.setItem(
        CHAMBER_STORAGE_KEY,
        JSON.stringify({ chamber: activeChamber, looks: lookByChamber })
      );
    } catch {
      // ignore storage errors
    }
  }, [activeChamber, lookByChamber]);

  // Persist adaptive 3D graphics quality preset
  useEffect(() => {
    try {
      localStorage.setItem(ALIEN_QUALITY_KEY, qualityPreset);
    } catch {
      // ignore storage errors
    }
  }, [qualityPreset]);

  // Persist Look I-A Plasma & Optics tuner values
  useEffect(() => {
    try {
      localStorage.setItem(HORIZON_1A_TUNING_KEY, JSON.stringify(look1ATuning));
    } catch {
      // ignore storage errors
    }
  }, [look1ATuning]);

  // Sync audio running state & mixer config from singleton
  useEffect(() => {
    return alienAudioEngine.subscribeConfig((cfg, active) => {
      setAudioConfig(cfg);
      setAudioOn(active);
    });
  }, []);

  useEffect(() => {
    return alienAudioEngine.subscribeLoading((st) => {
      setAudioLoading(st);
    });
  }, []);

  // Subscribe to coherence memory sessions (Chamber V Peace Constellation)
  useEffect(() => {
    return subscribeCoherenceSessions((records) => setPeaceRecords(records));
  }, []);

  // Fetch live NOAA Space Weather lazily only when opening Chamber V (Peace)
  const noaaFetchedRef = useRef(false);
  useEffect(() => {
    if (activeChamber !== 'peace' || noaaFetchedRef.current) return;
    noaaFetchedRef.current = true;
    let alive = true;
    fetchLiveSpaceWeather()
      .then((snap) => {
        if (!alive) return;
        setSpaceWeather({
          kp: typeof snap.kpIndex === 'number' && Number.isFinite(snap.kpIndex) ? snap.kpIndex : 2.2,
          wind:
            typeof snap.solarWindSpeedKmS === 'number' && Number.isFinite(snap.solarWindSpeedKmS)
              ? snap.solarWindSpeedKmS
              : 385
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeChamber]);

  // Whisper caption helper (shows briefly on chamber/look change, then dissolves into void)
  const whisperTimerRef = useRef<number | null>(null);
  const flashWhisper = useCallback((label: string) => {
    setWhisperText(label);
    setWhisperVisible(true);
    if (whisperTimerRef.current) window.clearTimeout(whisperTimerRef.current);
    whisperTimerRef.current = window.setTimeout(() => setWhisperVisible(false), 2600);
  }, []);

  // Gentle ceremonial fade veil when switching chamber or look
  const veilTimerRef = useRef<number | null>(null);
  const triggerTransitionVeil = useCallback(() => {
    setFadeVeil(0.55);
    if (veilTimerRef.current) window.clearTimeout(veilTimerRef.current);
    veilTimerRef.current = window.setTimeout(() => setFadeVeil(0), 160);
  }, []);

  const selectChamber = useCallback(
    (id: AlienChamberId) => {
      if (id === activeChamber) return;
      if (typeof performance !== 'undefined') {
        governorRef.current?.setWarmup(performance.now() + 1200);
      }
      setShowTutorial(false);
      setShowHorizonTuner(false);
      setTunerPreviewMode('live');
      triggerTransitionVeil();
      setActiveChamber(id);
      const spec = ALIEN_CHAMBERS.find((c) => c.id === id);
      if (spec) {
        const lk = spec.looks[lookByChamber[id]];
        flashWhisper(`${lk.code} · ${lk.name}`);
      }
    },
    [activeChamber, lookByChamber, triggerTransitionVeil, flashWhisper]
  );

  const selectLook = useCallback(
    (idx: AlienLookIndex) => {
      if (idx === activeLook) return;
      if (typeof performance !== 'undefined') {
        governorRef.current?.setWarmup(performance.now() + 1200);
      }
      setShowTutorial(false);
      setShowHorizonTuner(false);
      setTunerPreviewMode('live');
      triggerTransitionVeil();
      setLookByChamber((prev) => ({ ...prev, [activeChamber]: idx }));
      const lk = chamberSpec.looks[idx];
      flashWhisper(`${lk.code} · ${lk.name}`);
    },
    [activeChamber, activeLook, chamberSpec, triggerTransitionVeil, flashWhisper]
  );

  // Auto-dim top micro-HUD after 4.5 s of pointer stillness so the cosmic void stays serene
  useEffect(() => {
    let idleTimer: number | null = null;
    let lastWakeMs = -Infinity;
    const wake = () => {
      const now = performance.now();
      if (now - lastWakeMs < 250) return;
      lastWakeMs = now;
      setHudDimmed((prev) => (prev ? false : prev));
      if (idleTimer) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setHudDimmed(true), 4500);
    };
    wake();
    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('keydown', wake);
    return () => {
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', wake);
      if (idleTimer) window.clearTimeout(idleTimer);
    };
  }, []);

  // Latest props ref for zero-rebind 60 fps animation loop
  const propsRef = useRef(props);
  propsRef.current = props;

  const activeStateRef = useRef({
    chamber: activeChamber,
    look: activeLook,
    blindFeelMode,
    peaceStars,
    spaceWeather
  });
  activeStateRef.current = {
    chamber: activeChamber,
    look: activeLook,
    blindFeelMode,
    peaceStars,
    spaceWeather
  };

  // Smooth interactive & physiological animation refs (zero React re-renders during 60 fps animation!)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const irisBladesRef = useRef<SVGGElement | null>(null);
  const irisRingRef = useRef<SVGCircleElement | null>(null);

  const animStateRef = useRef({
    lastTimeMs: performance.now(),
    /** Clock for shimmer, drift and flow; it stops while motion is calm */
    decorSec: 0,
    beatCount: 0,
    beatPulse: 0,
    beatEnvFast: 0,
    beatEnvSlow: 0,
    beatPhase: 0,
    beatPhaseRateMul: 1.0,
    lastBeatEventMs: 0,
    /** Rate of the newest beats, for the ribbon; 0 before any are known */
    swingBpm: 0,
    /** The breath last read from the strap, and when it reached the screen */
    breathSeen: { rad: 0, atMs: 0, perfMs: -Infinity },
    lastLiveBeatPerfMs: 0,
    breathPhaseRad: 0,
    lastBreathPhaseRad: 0,
    smoothBreathRateBpm: 5.5,
    streakCount: 0,
    smoothBpm: RESTING_BPM,
    hrPos: RESTING_BPM,
    hrVel: 0,
    hrScrollAcc: 0,
    /** What the ribbon is drawing */
    ribbonOf: '' as '' | 'heart' | 'preview' | 'nobody',
    smoothCoh: 0,
    smoothMayer: 0,
    smoothRmssd: 56,
    smoothBreath: 0.5,
    smoothAlphaT: 1.0,
    smoothDistEn: 0.8,
    smoothStillness: 0.86,
    smoothConsonance: 0.76,
    smoothHvmbTwist: 14.5,
    smoothValveCrisp: 0.78,
    smoothPosture: 0,
    smoothHarmonicRatio: 1.5,
    smoothVoiceLevel: 0,
    smoothVoiceFormant: 0,
    smoothNeuroCap: 0.78,
    smoothDyadicPlv: 0,
    smoothMde: [0.84, 0.81, 0.78, 0.75, 0.72],
    waveformSmooth: new Float64Array(160),
    demoCoh: 0.68,
    demoMayer: 0.68,
    demoPastGold: 0.24,
    demoWasActive: false,
    breathHistory: new Float32Array(260),
    breathHistoryCount: 0,
    lastSamplePushSec: 0,
    lastAudioPushSec: 0,
    // Interactive Chamber IV interoception & time-horizon states
    interoStars: [] as InteroStarNode[],
    interoArcFlash: 0,
    interoArcAngle: -Math.PI * 0.5,
    holdStartSec: 0,
    holdDurationSec: 0,
    lastHoldRatio: 0.96,
    // Interactive Chamber V peace ripples
    peaceRipples: [] as { bornAt: number; strength: number }[]
  });

  // Interactive Chamber IV-A: Interoceptive heartbeat tap!
  const handleInteroTap = useCallback(() => {
    const st = animStateRef.current;
    // Distance from exact R-peak phase (0 or 1)
    const phaseDist = Math.min(st.beatPhase, 1 - st.beatPhase);
    // Tolerance window ~280 ms around felt beat
    const accuracy = clamp(1 - phaseDist / 0.32, 0, 1);
    const nowSec = performance.now() / 1000;

    if (accuracy >= 0.25) {
      st.interoArcFlash = Math.max(st.interoArcFlash, 0.7 + accuracy * 0.3);
      st.interoArcAngle = -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.4;
      st.interoStars = [
        ...st.interoStars.slice(-17),
        {
          angle: Math.random() * Math.PI * 2,
          radiusFrac: 1.32 + Math.random() * 0.42,
          birthTime: nowSec,
          accuracy
        }
      ];
      alienAudioEngine.triggerInteroStarChime(accuracy);
    } else {
      // Gentle dim shimmer acknowledging tap outside beat window
      st.interoArcFlash = Math.max(st.interoArcFlash, 0.22);
    }
  }, []);

  // Interactive Chamber V: Anchor a glowing Peace Star permanently into coherenceMemory
  const handleAnchorPeaceStar = useCallback(() => {
    const p = propsRef.current;
    const st = animStateRef.current;
    const totalCycleSec =
      (p.breathConfig.inhale || 4.5) +
      (p.breathConfig.holdIn || 0) +
      (p.breathConfig.exhale || 5.5) +
      (p.breathConfig.holdOut || 0);
    const cadence = totalCycleSec > 0 ? +(60 / totalCycleSec).toFixed(1) : null;

    // A star keeps only what was measured, so it waits until there is a coherence and a variability to keep
    const live = p.isConnected && !p.isSimulating;
    const coherence = p.diagnostics.coherence60s || p.spectral.coherenceScore || 0;
    const rmssd = p.vagal.rmssd || p.diagnostics.rmssd || 0;
    const canPersistStar =
      live && !p.diagnostics?.sanitizerReport?.epochRejected && p.bpm > 30 && coherence > 0 && rmssd > 0;
    if (canPersistStar) {
      appendCoherenceSession({
        bpm: Math.round(p.bpm),
        rmssd: Math.round(rmssd),
        coherenceScore: Math.round(clamp(coherence, 0, 100)),
        syntropyIndex: Math.round(p.syntropy.syntropyIndex || 0),
        breathCadenceBpm: p.isPacerRunning ? cadence : null,
        sourceMetricType: 'SPECTRAL',
        tag: 'Meditation',
        captureMode: 'instant',
        note: `Alien Peace Star (${getPhoneHeartLabel() ?? 'H10'})`
      });
    }

    const nowSec = performance.now() / 1000;
    st.peaceRipples = [...st.peaceRipples.slice(-6), { bornAt: nowSec, strength: clamp(st.smoothCoh + 0.25, 0.5, 1) }];
    alienAudioEngine.triggerResonanceBloom('peace', Math.max(1, st.streakCount), true);
    setStarAnchoredPulse(true);
    window.setTimeout(() => setStarAnchoredPulse(false), 1200);
    flashWhisper(
      canPersistStar
        ? 'Peace Star anchored into constellation'
        : live
          ? 'Peace Star shimmered (a minute of clean beats lets it stay)'
          : 'Peace Star shimmered (connect Polar H10 to save)'
    );
  }, [flashWhisper]);

  // Toggle meditative audio biofeedback (eyes-closed ready across all 5 chambers)
  const handleToggleAudio = useCallback(() => {
    const nowOn = alienAudioEngine.toggle(activeChamber);
    setAudioOn(nowOn);
    flashWhisper(nowOn ? 'Meditative Audio Biofeedback · Active' : 'Audio Biofeedback · Paused');
  }, [activeChamber, flashWhisper]);

  // Toggle breath pacer on/off
  const handleTogglePacer = useCallback(() => {
    const p = propsRef.current;
    if (p.isPacerRunning) {
      p.onStopPacer();
      flashWhisper('Breath Horizon · Free Rhythm');
    } else {
      const rfBpm =
        p.resonantFreq > 0 ? (p.resonantFreq <= 1.5 ? p.resonantFreq * 60 : p.resonantFreq) : 5.5;
      const targetRate = personalOpt.hasEnoughData
        ? personalOpt.recommendedCadenceBpm
        : clamp(rfBpm, 4.5, 6.5);
      p.onSetPacerRate(targetRate, true);
      flashWhisper(`Breath Horizon · ${targetRate.toFixed(1)} breaths/min`);
    }
  }, [personalOpt, flashWhisper]);

  // Canvas pointer interaction (Chamber IV-A tap, Chamber IV-C press-and-hold, Chamber V ripple pulse)
  const handleCanvasPointerDown = useCallback(() => {
    const { chamber, look } = activeStateRef.current;
    const nowSec = performance.now() / 1000;
    const st = animStateRef.current;

    if (chamber === 'mind' && look === 0) {
      handleInteroTap();
    } else if (chamber === 'mind' && look === 2) {
      st.holdStartSec = nowSec;
      st.holdDurationSec = 0.01;
    } else if (chamber === 'peace') {
      st.peaceRipples = [...st.peaceRipples.slice(-6), { bornAt: nowSec, strength: clamp(st.smoothCoh + 0.2, 0.45, 1) }];
      alienAudioEngine.triggerResonanceBloom('peace', Math.max(1, st.streakCount), true);
    }
  }, [handleInteroTap]);

  const handleCanvasPointerUp = useCallback(() => {
    const st = animStateRef.current;
    if (st.holdStartSec > 0) {
      const dur = Math.max(0.2, performance.now() / 1000 - st.holdStartSec);
      st.lastHoldRatio = clamp(dur / 5.0, 0.25, 1.8);
      st.holdStartSec = 0;
      st.holdDurationSec = 0;
      const errPct = Math.abs(dur - 5.0) / 5.0;
      alienAudioEngine.triggerInteroStarChime(clamp(1 - errPct * 2, 0.2, 1));
    }
  }, []);

  // Keyboard shortcuts for effortless navigation & eyes-closed control
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'Escape') {
        if (activeDockPopover !== 'none') closeDockPopover();
        else if (showHorizonTuner) {
          setShowHorizonTuner(false);
          setTunerPreviewMode('live');
        } else if (showIrisDrawer) setShowIrisDrawer(false);
        else if (zenMode) setZenMode(false);
        return;
      }

      // Shift + 1..5 switches Chamber I..V
      if (e.shiftKey && ['!', '@', '#', '$', '%', '1', '2', '3', '4', '5'].includes(e.key)) {
        const idxMap: Record<string, number> = { '!': 0, '@': 1, '#': 2, $: 3, '%': 4, '1': 0, '2': 1, '3': 2, '4': 3, '5': 4 };
        const idx = idxMap[e.key];
        if (idx !== undefined && ALIEN_CHAMBERS[idx]) {
          e.preventDefault();
          selectChamber(ALIEN_CHAMBERS[idx].id);
        }
        return;
      }

      // 1..5 switches Look A..E within the active Chamber
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key >= '1' && e.key <= '5') {
        const idx = (parseInt(e.key, 10) - 1) as AlienLookIndex;
        selectLook(idx);
        return;
      }

      if (e.key === 'ArrowRight') {
        selectLook(((activeLook + 1) % 5) as AlienLookIndex);
      } else if (e.key === 'ArrowLeft') {
        selectLook(((activeLook + 4) % 5) as AlienLookIndex);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const curIdx = ALIEN_CHAMBERS.findIndex((c) => c.id === activeChamber);
        const nextIdx = e.key === 'ArrowDown' ? (curIdx + 1) % 5 : (curIdx + 4) % 5;
        selectChamber(ALIEN_CHAMBERS[nextIdx].id);
      } else if (e.key === ' ' && activeChamber === 'mind' && activeLook === 0) {
        e.preventDefault();
        handleInteroTap();
      } else if (e.key === 'a' || e.key === 'A') {
        handleToggleAudio();
      } else if (e.key === 'p' || e.key === 'P') {
        handleTogglePacer();
      } else if (e.key === 'f' || e.key === 'F') {
        toggleZenMode();
      } else if ((e.key === 'b' || e.key === 'B') && activeChamber === 'mind') {
        setBlindFeelMode((b) => !b);
      } else if (e.key === 'i' || e.key === 'I' || e.key === '?') {
        setShowCodex((c) => {
          const next = !c;
          if (next) {
            setShowIrisDrawer(false);
            setShowTutorial(false);
            setShowHorizonTuner(false);
            setTunerPreviewMode('live');
            closeDockPopover();
          }
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeChamber,
    activeLook,
    activeDockPopover,
    closeDockPopover,
    handleInteroTap,
    handleToggleAudio,
    handleTogglePacer,
    selectChamber,
    selectLook,
    showHorizonTuner,
    showIrisDrawer,
    toggleZenMode,
    zenMode
  ]);

  // Core 60 FPS Canvas & Audio Biofeedback Engine Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    const bloomPass = new OpticalBloomPass();
    const MIN_FRAME_INTERVAL_MS = 6.2; // Skip odd 240 Hz vblanks cleanly (~120 FPS lock) while allowing 120/144 Hz jitter-free
    let lastTickMs = -Infinity;
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    let workMsAccum = 0;

    const recordFrameTiming = (nowMs: number, frameWorkStart: number) => {
      workMsAccum += performance.now() - frameWorkStart;
      fpsFrames++;
      const fpsElapsed = nowMs - fpsWindowStart;
      if (fpsElapsed >= 500) {
        const fps = (fpsFrames * 1000) / fpsElapsed;
        const avgWorkMs = workMsAccum / Math.max(1, fpsFrames);
        fpsFrames = 0;
        workMsAccum = 0;
        fpsWindowStart = nowMs;
        if (fpsListenRef.current) {
          setLiveFps(Math.round(fps));
          setLiveFrameMs(Math.round(avgWorkMs * 10) / 10);
        }
        if (qualityPresetRef.current === 'auto' && governorRef.current) {
          const nextTier = governorRef.current.sample(fps, nowMs, fpsElapsed);
          if (nextTier !== effectiveQualityRef.current) {
            setAutoTier(nextTier);
          }
        }
      }
    };
    let last2dDpr = 0;
    let last2dIs3D = false;
    let lastIrisRotDeg = -999;
    let lastIrisRingScale = -999;
    let irisOriginSet = false;
    let irisRingOriginSet = false;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const stState = activeStateRef.current;
      const is3DNow =
        (stState.chamber === 'vessel' && (stState.look === 0 || stState.look === 4)) ||
        (stState.chamber === 'horizon' && !horizon3DFallbackRef.current);
      if (is3DNow) {
        if (canvas.width !== 1 || canvas.height !== 1) {
          canvas.width = 1;
          canvas.height = 1;
        }
        last2dIs3D = true;
        return;
      }
      last2dIs3D = false;
      const dpr = Math.min(window.devicePixelRatio || 1, CANVAS_2D_MAX_DPR[effectiveQualityRef.current]);
      last2dDpr = dpr;
      const w = Math.max(320, parent.clientWidth);
      const h = Math.max(360, parent.clientHeight);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      if (nowMs - lastTickMs < MIN_FRAME_INTERVAL_MS) {
        return;
      }
      lastTickMs = nowMs;
      const frameWorkStart = performance.now();
      const st = animStateRef.current;
      const p = propsRef.current;
      const { chamber, look, blindFeelMode: blind, peaceStars: stars, spaceWeather: sw } = activeStateRef.current;
      const is3DGlassHeartActive = chamber === 'vessel' && (look === 0 || look === 4);
      const is3DHorizonActive = chamber === 'horizon' && !horizon3DFallbackRef.current;
      const is3DActive = is3DHorizonActive || is3DGlassHeartActive;

      const dt = clamp((nowMs - st.lastTimeMs) / 1000, 0.001, 0.033);
      st.lastTimeMs = nowMs;
      const nowSec = nowMs / 1000;
      const calm = isMotionCalm();
      if (!calm) st.decorSec += dt;
      // A swell on every beat is decoration; the heart in Chamber III keeps contracting on beatPhase
      const shownPulse = () => (calm ? 0 : st.beatPulse);

      let dpr = last2dDpr || 1;
      let W = canvas.parentElement?.clientWidth || window.innerWidth || 1280;
      let H = canvas.parentElement?.clientHeight || window.innerHeight || 720;
      if (!is3DActive) {
        dpr = Math.min(window.devicePixelRatio || 1, CANVAS_2D_MAX_DPR[effectiveQualityRef.current]);
        if (last2dIs3D || canvas.width <= 2 || dpr !== last2dDpr) {
          resize();
        }
        W = canvas.width / dpr;
        H = canvas.height / dpr;
      }

      const hasLiveSignal = (p.isConnected || p.isSimulating) && p.bpm > 25;

      const tut = tutorialTargetRef.current;
      // A strap that sends no beat times still has a rate to beat at
      const beating = tut.active || hasLiveSignal;

      // 1. Differential Continuous Breath Phase Clock (ZERO phase teleports when breath rate changes!)
      const totalCycleSec =
        (p.breathConfig.inhale || 4.5) +
        (p.breathConfig.holdIn || 0) +
        (p.breathConfig.exhale || 5.5) +
        (p.breathConfig.holdOut || 0);
      const bridgeSnap = p.isPacerRunning ? breathSessionBridge.getSnapshot() : null;
      const targetBreathRateBpm = p.isPacerRunning
        ? clamp(bridgeSnap?.rateBpm || (totalCycleSec > 0 ? 60 / totalCycleSec : 5.5), 3.5, 14)
        : clamp(p.chestRespBpm || p.spectral.respRate || 5.5, 3.8, 16);

      st.smoothBreathRateBpm += (targetBreathRateBpm - st.smoothBreathRateBpm) * (1 - Math.exp(-dt * 1.4));
      const breathRateBpm = st.smoothBreathRateBpm;
      const breathPeriodSec = 60 / Math.max(3.5, breathRateBpm);

      // Integrate phase monotonically via dt: toward the breath the strap feels, or locked to the pacer when it runs
      const felt = p.diagnostics.breathPhase;
      if (felt && felt.atMs !== st.breathSeen.atMs) st.breathSeen = { ...felt, perfMs: nowMs };
      const feltAgeSec = (nowMs - st.breathSeen.perfMs) / 1000;
      const pace =
        hasLiveSignal && !tut.active && feltAgeSec < 8
          ? breathPace(st.breathPhaseRad, st.breathSeen.rad + (feltAgeSec / breathPeriodSec) * Math.PI * 2)
          : 1;
      st.breathPhaseRad = (st.breathPhaseRad + (dt / breathPeriodSec) * Math.PI * 2 * pace) % (Math.PI * 2);
      let breathVal = 0.5 - 0.5 * Math.cos(st.breathPhaseRad);
      if (p.isPacerRunning && bridgeSnap && Number.isFinite(bridgeSnap.orbScale)) {
        // Track continuous 60 fps bridge orbScale smoothly (0.28..1.0 -> 0..1)
        const bridgeVol = clamp((bridgeSnap.orbScale - 0.28) / 0.72, 0, 1);
        breathVal = bridgeVol;
        const syncedPhase = computePacerBreathPhaseRad(
          bridgeSnap.phaseLabel,
          bridgeSnap.progress,
          bridgeSnap.orbScale
        );
        if (syncedPhase !== null) {
          st.breathPhaseRad = syncedPhase;
        }
      }
      const breathPhaseRad = st.breathPhaseRad;

      // Smoothly interpolate tutorial / tuner preview target coherence first so live HR tip equation follows it naturally
      if (tut.active) {
        if (!st.demoWasActive) {
          st.demoWasActive = true;
          st.demoCoh = tut.coherence;
          st.demoMayer = tut.mayerLock;
          st.demoPastGold = tut.pastGoldFill;
        } else {
          const kTut = 1 - Math.exp(-dt * 2.2);
          st.demoCoh += (tut.coherence - st.demoCoh) * kTut;
          st.demoMayer += (tut.mayerLock - st.demoMayer) * kTut;
          st.demoPastGold += (tut.pastGoldFill - st.demoPastGold) * kTut;
        }
      } else {
        st.demoWasActive = false;
      }

      // 2. Critically Damped Spring HR & Monotonic PLL Beat Phase (ZERO snapping backward!)
      const beatTs = p.lastBeatTime || 0;
      const newBeat = hasLiveSignal && beatTs > 0 && beatTs !== st.lastBeatEventMs;
      const ribbonOf = tut.active ? 'preview' : hasLiveSignal ? 'heart' : 'nobody';
      // The guide draws on from what is there; afterwards the real beats come back, with the time it took
      const relayRibbon = ribbonOf !== st.ribbonOf && !(ribbonOf === 'preview' && st.ribbonOf);
      st.ribbonOf = ribbonOf;
      let beats: TraceBeat[] = [];
      if (ribbonOf === 'heart' && (newBeat || relayRibbon)) {
        beats = recentBeats(readRecentRPeaks(), p.rrIntervals, Date.now());
        st.swingBpm = rateAt(beats, Infinity) ?? 0;
      }
      const targetBpm =
        ribbonOf === 'preview'
          ? computeDemoHeartRateBpm(breathPhaseRad, Math.max(st.demoCoh, st.demoMayer), nowSec, breathPeriodSec)
          : ribbonOf === 'heart'
            ? st.swingBpm || clamp(p.bpm, 35, 195)
            : RESTING_BPM;
      st.smoothBpm += (targetBpm - st.smoothBpm) * (1 - Math.exp(-dt * 2.2));
      const rrMs = 60000 / Math.max(35, st.smoothBpm);

      // Critically damped 2nd-order spring (fast zero-lag tracking for the Guide; silky smoothing of a real heart's beat steps)
      const omega = ribbonOf === 'heart' ? LIVE_RIBBON_OMEGA : 24.0;
      const acc = omega * omega * (targetBpm - st.hrPos) - 2 * omega * st.hrVel;
      st.hrVel += acc * dt;
      st.hrPos += st.hrVel * dt;

      // Advance beatPhase monotonically with smooth PLL correction toward real arriving R-peaks
      let beatTriggered = false;
      if (newBeat) {
        st.lastBeatEventMs = beatTs;
        if (nowMs - st.lastLiveBeatPerfMs >= 240) {
          st.lastLiveBeatPerfMs = nowMs;
          beatTriggered = true;
          // Circular phase error in (-0.5..+0.5): gently nudge rate multiplier instead of snapping phase!
          const err = st.beatPhase > 0.5 ? 1 - st.beatPhase : -st.beatPhase;
          st.beatPhaseRateMul = clamp(1.0 + err * 0.45, 0.82, 1.22);
        } else {
          st.beatPhaseRateMul += (1.0 - st.beatPhaseRateMul) * (1 - Math.exp(-dt * 2.0));
        }
      } else {
        st.beatPhaseRateMul += (1.0 - st.beatPhaseRateMul) * (1 - Math.exp(-dt * 2.0));
      }

      // With no heart the last contraction finishes and the chambers wait, filled
      if (beating || st.beatPhase < 0.65) st.beatPhase += ((dt * 1000) / rrMs) * st.beatPhaseRateMul;
      if (st.beatPhase >= 1) {
        st.beatPhase -= 1;
        if (tut.active || (hasLiveSignal && beatTs === 0)) beatTriggered = true;
      }

      // Dual-exponential living heartbeat envelope (~42 ms organic systolic rise -> ~230 ms smooth decay!)
      if (beatTriggered) {
        st.beatCount += 1;
        st.beatEnvFast = 1.0;
        st.beatEnvSlow = Math.min(1.15, st.beatEnvSlow + 0.92);
        alienAudioEngine.onHeartbeat(
          chamber,
          st.smoothHarmonicRatio,
          st.smoothCoh,
          st.smoothStillness
        );
      }
      st.beatEnvFast *= Math.exp(-dt * 18.0);
      st.beatEnvSlow *= Math.exp(-dt * 4.4);
      st.beatPulse = clamp((st.beatEnvSlow - st.beatEnvFast * 0.85) * 1.35, 0, 1);

      // Detect completed coherent breath cycles -> increment streak + trigger resonance audio bloom & peace ripple
      if (breathPhaseRad < st.lastBreathPhaseRad - Math.PI) {
        if (st.smoothCoh >= 0.58 || st.smoothMayer >= 0.58) {
          st.streakCount = Math.min(99, st.streakCount + 1);
          alienAudioEngine.triggerResonanceBloom(chamber, st.streakCount);
          st.peaceRipples = [
            ...st.peaceRipples.slice(-6),
            { bornAt: nowSec, strength: clamp(st.smoothCoh, 0.45, 1) }
          ];
        } else {
          st.streakCount = Math.max(0, st.streakCount - 1);
        }
      }
      st.lastBreathPhaseRad = breathPhaseRad;

      // 3. Universal Frame-Rate-Independent Exponential Smoothing on ALL Live Telemetry (zero 1 Hz jumps!)
      // Gold is earned: no heart, or none measured yet, glows with no coherence
      const rawCoh = hasLiveSignal
        ? clamp((p.diagnostics.coherence60s || p.spectral.coherenceScore || 0) / 100, 0, 1)
        : 0;
      const rawMayer = hasLiveSignal
        ? clamp((p.mayer.lockScore || p.mayer.resonanceScore || 0) / 100, 0, 1)
        : 0;
      const rawAlphaT =
        hasLiveSignal && p.diagnostics.ddfa?.ready
          ? clamp(p.diagnostics.ddfa.alphaT, 0.35, 1.7)
          : hasLiveSignal && p.diagnostics.alpha1 > 0.2
            ? clamp(p.diagnostics.alpha1, 0.35, 1.7)
            : 1.0;
      const rawDistEn =
        hasLiveSignal && p.diagnostics.distEntropy?.ready
          ? clamp(p.diagnostics.distEntropy.distEn, 0, 1)
          : 0.82;
      // Halfway stands for "not measured": neither still nor restless, neither in tune nor out
      const rawStill = clamp((hasLiveSignal && (p.diagnostics.zpScore || p.diagnostics.somaticScore) || 50) / 100, 0, 1);
      const rawCons = clamp(
        (hasLiveSignal && (p.harmonics.consonanceScore || p.diagnostics.harmonicConsonance) || 50) / 100,
        0,
        1
      );

      const kSlow = 1 - Math.exp(-dt * 1.8);
      const kMed = 1 - Math.exp(-dt * 3.5);
      const kFast = 1 - Math.exp(-dt * 7.5);
      st.smoothCoh += (rawCoh - st.smoothCoh) * kSlow;
      st.smoothMayer += (rawMayer - st.smoothMayer) * kSlow;
      st.smoothRmssd += ((hasLiveSignal ? p.vagal.rmssd || p.diagnostics.rmssd || 48 : 56) - st.smoothRmssd) * kSlow;
      st.smoothBreath += (breathVal - st.smoothBreath) * kFast;
      st.smoothAlphaT += (rawAlphaT - st.smoothAlphaT) * kSlow;
      st.smoothDistEn += (rawDistEn - st.smoothDistEn) * kSlow;
      st.smoothStillness += (rawStill - st.smoothStillness) * kSlow;
      st.smoothConsonance += (rawCons - st.smoothConsonance) * kSlow;
      st.smoothHvmbTwist += ((p.diagnostics.hvmb?.apicalTwistDeg ?? 14.5) - st.smoothHvmbTwist) * kMed;
      st.smoothValveCrisp += (clamp((p.diagnostics.seismic?.valveCrispness ?? 78) / 100, 0, 1) - st.smoothValveCrisp) * kMed;
      st.smoothPosture += ((p.diagnostics.postureAngle ?? 0) - st.smoothPosture) * kMed;
      st.smoothHarmonicRatio += ((p.harmonics.currentInterval?.ratio ?? p.diagnostics.harmonicRatio ?? 1.5) - st.smoothHarmonicRatio) * kMed;
      st.smoothVoiceLevel += (clamp((p.voiceMetrics.hnr || 0) / 30, 0, 1) - st.smoothVoiceLevel) * kFast;
      st.smoothVoiceFormant += (clamp((p.voiceMetrics.formantTuning || 0) / 100, 0, 1) - st.smoothVoiceFormant) * kMed;
      st.smoothNeuroCap += (clamp((p.diagnostics.cognitive?.capacitance ?? 78) / 100, 0.12, 1) - st.smoothNeuroCap) * kSlow;
      st.smoothDyadicPlv += (getCircleSyncForVisuals().pairPlv - st.smoothDyadicPlv) * kSlow;

      const mdeSrc = p.diagnostics.distEntropy?.mde;
      for (let mi = 0; mi < 5; mi++) {
        const tgt =
          mdeSrc && mdeSrc.length >= 5
            ? clamp(mdeSrc[mi], 0.15, 1)
            : clamp(0.84 - mi * 0.03, 0.15, 1);
        st.smoothMde[mi] += (tgt - st.smoothMde[mi]) * kSlow;
      }

      // Decay interoception flash & update active time-horizon hold
      st.interoArcFlash *= Math.exp(-dt * 2.6);
      if (st.holdStartSec > 0) {
        st.holdDurationSec = nowSec - st.holdStartSec;
      }

      // 4. Continuous Time-Stamped 60 FPS Scrolling HR River (ZERO 1 Hz beat-array stair-steps!)
      const wfTarget = st.waveformSmooth;
      const wfLen = wfTarget.length;
      const wfSpanSec = breathPeriodSec * 2.6;
      const wfStepSec = wfSpanSec / wfLen;
      if (relayRibbon) {
        // The ribbon opens with the last half minute already on it: the person's own beats, smoothed as they are live
        const newestMs = beats.length > 0 ? beats[beats.length - 1].t : 0;
        const rateBack = (backSec: number): number =>
          ribbonOf === 'preview'
            ? computeDemoHeartRateBpm(breathPhaseRad - (backSec / breathPeriodSec) * Math.PI * 2, 0.88, nowSec - backSec, breathPeriodSec)
            : (ribbonOf === 'heart' && rateAt(beats, newestMs - backSec * 1000)) || targetBpm;
        st.hrPos = rateBack(wfSpanSec);
        st.hrVel = 0;
        for (let i = 0; i < wfLen; i++) {
          const rate = rateBack(((wfLen - 1 - i) / wfLen) * wfSpanSec);
          for (let k = 0; k < 8; k++) {
            st.hrVel += (omega * omega * (rate - st.hrPos) - 2 * omega * st.hrVel) * (wfStepSec / 8);
            st.hrPos += st.hrVel * (wfStepSec / 8);
          }
          wfTarget[i] = st.hrPos;
        }
      } else {
        st.hrScrollAcc += dt;
        while (st.hrScrollAcc >= wfStepSec) {
          st.hrScrollAcc -= wfStepSec;
          wfTarget.copyWithin(0, 1);
          wfTarget[wfLen - 1] = st.hrPos;
        }
        wfTarget[wfLen - 1] = st.hrPos;
      }
      const hrScrollFrac = clamp(st.hrScrollAcc / Math.max(0.001, wfStepSec), 0, 0.999);

      // Push breath history ring at ~10 Hz
      if (nowSec - st.lastSamplePushSec >= 0.1) {
        st.lastSamplePushSec = nowSec;
        const bh = st.breathHistory;
        bh.copyWithin(0, 1);
        bh[bh.length - 1] = st.smoothBreath;
        st.breathHistoryCount = Math.min(bh.length, st.breathHistoryCount + 1);
      }

      const effectiveCoh = tut.active ? st.demoCoh : st.smoothCoh;
      const effectiveMayer = tut.active ? st.demoMayer : st.smoothMayer;
      const frameWaveform = st.waveformSmooth;

      // Continuous meditative audio update (~15 Hz)
      if (nowSec - st.lastAudioPushSec >= 0.065) {
        st.lastAudioPushSec = nowSec;
        alienAudioEngine.update({
          chamber,
          bpm: st.smoothBpm,
          breathVal: st.smoothBreath,
          breathPhaseRad,
          coherence: effectiveCoh,
          mayerLock: effectiveMayer,
          alphaT: st.smoothAlphaT,
          distEn: st.smoothDistEn,
          pip: p.diagnostics.costaHrf?.pip ?? 36,
          stillness: st.smoothStillness,
          consonance: st.smoothConsonance,
          harmonicRatio: st.smoothHarmonicRatio,
          dyadicPlv: st.smoothDyadicPlv,
          neuroCap: st.smoothNeuroCap,
          pacerActive: p.isPacerRunning,
          rrIntervalMs: rrMs,
          cardioRespPhaseLock: p.diagnostics.cardioPulmonary?.ready
            ? clamp(p.diagnostics.cardioPulmonary.phaseLockIndex, 0, 1)
            : effectiveCoh,
          vagalAirRatio:
            (p.diagnostics.hfNu || 0) > 0 || (p.diagnostics.lfNu || 0) > 0
              ? clamp(p.diagnostics.hfNu / 100, 0, 1)
              : 0.5,
          vascularPttMs:
            (p.diagnostics.hemo?.pttMs ?? 0) > 0
              ? p.diagnostics.hemo!.pttMs
              : (p.diagnostics.pulseTransitTime || 0) > 0
                ? p.diagnostics.pulseTransitTime
                : 210,
          postureTiltBias: clamp((st.smoothPosture || 0) / 45, -1, 1),
          geomagneticKpNorm: clamp((sw.kp || 2) / 9, 0, 1),
          signalQualityGate: hasLiveSignal ? clamp((p.diagnostics.signalQualityIndex ?? 90) / 100, 0, 1) : 1
        });
      }

      // 5. Direct 60 FPS DOM Mutation for Breath Aperture Iris (ZERO React Re-Renders!)
      if (irisBladesRef.current) {
        const rotDeg = st.smoothBreath * 42;
        if (!irisOriginSet) {
          irisBladesRef.current.style.transformOrigin = '14px 14px';
          irisBladesRef.current.removeAttribute('transform');
          irisOriginSet = true;
        }
        if (Math.abs(rotDeg - lastIrisRotDeg) >= 0.25) {
          lastIrisRotDeg = rotDeg;
          irisBladesRef.current.style.transform = `rotate(${rotDeg.toFixed(1)}deg)`;
        }
      }
      if (irisRingRef.current) {
        if (!irisRingOriginSet) {
          irisRingRef.current.style.transformOrigin = '14px 14px';
          irisRingOriginSet = true;
        }
        const openScale = (3.2 + clamp(st.smoothBreath, 0, 1) * 4.4) / 5.4;
        if (Math.abs(openScale - lastIrisRingScale) >= 0.008) {
          lastIrisRingScale = openScale;
          irisRingRef.current.style.transform = `scale(${openScale.toFixed(3)})`;
        }
      }

      // Mutate stable AlienRenderFrame in place (zero per-frame object churn)
      let frame = latestFrameRef.current;
      if (!frame) {
        frame = {
          nowSec: st.decorSec,
          clockSec: nowSec,
          dt,
          width: W,
          height: H,
          hasLiveSignal,
          bpm: st.smoothBpm,
          rrMs,
          beatPulse: shownPulse(),
          beatPhase: st.beatPhase,
          beatCount: st.beatCount,
          breathVal: st.smoothBreath,
          breathPhaseRad,
          breathPhase: p.pacerState.phase,
          breathRateBpm,
          pacerActive: p.isPacerRunning,
          coherence: effectiveCoh,
          mayerLock: effectiveMayer,
          rmssd: st.smoothRmssd,
          pbRsa: p.diagnostics.porgesBohrerRsa?.pbRsaLnMs2 ?? 6.2,
          streakCount: st.streakCount,
          waveformSmooth: frameWaveform,
          hrScrollFrac,
          waveformSpanSec: wfSpanSec,
          breathHistory: st.breathHistory,
          breathHistoryCount: st.breathHistoryCount,
          spectrum: p.spectrum,
          alphaT: st.smoothAlphaT,
          spectralBeta: p.diagnostics.cgsa?.spectralBeta ?? -1.0,
          fractalPct: clamp((p.diagnostics.cgsa?.fractalPowerPct ?? 82) / 100, 0, 1),
          distEn: st.smoothDistEn,
          mdeScales: st.smoothMde,
          pip: hasLiveSignal && p.diagnostics.costaHrf?.ready ? p.diagnostics.costaHrf.pip : 34,
          rqaDet: clamp((p.diagnostics.rqa?.det ?? 72) / 100, 0, 1),
          lorenzPoints: p.lorenz.points,
          hvmbTwistDeg: st.smoothHvmbTwist + shownPulse() * 5.0,
          valveCrispness: st.smoothValveCrisp,
          postureAngleDeg: st.smoothPosture,
          stillness: st.smoothStillness,
          pttMs: p.diagnostics.hemo?.pttMs || p.diagnostics.pulseTransitTime || 215,
          rawEcgTail: EMPTY_ECG_TAIL,
          harmonicRatio: st.smoothHarmonicRatio,
          consonance: st.smoothConsonance,
          voiceLevel: st.smoothVoiceLevel,
          voiceFormant: st.smoothVoiceFormant,
          oraclePhase: clamp(
            p.oracle.nextBeatMs > 0 ? st.beatPhase : 0.5,
            0,
            1
          ),
          neuroCap: st.smoothNeuroCap,
          interoStars: st.interoStars,
          interoArcFlash: st.interoArcFlash,
          interoArcAngle: st.interoArcAngle,
          blindFeelMode: blind,
          holdDurationSec: st.holdDurationSec,
          lastHoldRatio: st.lastHoldRatio,
          dyadicPlv: st.smoothDyadicPlv,
          kpIndex: sw.kp,
          solarWindKms: sw.wind,
          peaceStars: stars,
          peaceRipples: st.peaceRipples,
          syntropy: clamp((p.syntropy.syntropyIndex ?? 70) / 100, 0, 1)
        };
        latestFrameRef.current = frame;
      } else {
        frame.nowSec = st.decorSec;
        frame.clockSec = nowSec;
        frame.dt = dt;
        frame.width = W;
        frame.height = H;
        frame.hasLiveSignal = hasLiveSignal;
        frame.bpm = st.smoothBpm;
        frame.rrMs = rrMs;
        frame.beatPulse = shownPulse();
        frame.beatPhase = st.beatPhase;
        frame.beatCount = st.beatCount;
        frame.breathVal = st.smoothBreath;
        frame.breathPhaseRad = breathPhaseRad;
        frame.breathPhase = p.pacerState.phase;
        frame.breathRateBpm = breathRateBpm;
        frame.pacerActive = p.isPacerRunning;
        frame.coherence = effectiveCoh;
        frame.mayerLock = effectiveMayer;
        frame.rmssd = st.smoothRmssd;
        frame.pbRsa = p.diagnostics.porgesBohrerRsa?.pbRsaLnMs2 ?? 6.2;
        frame.streakCount = st.streakCount;
        frame.waveformSmooth = frameWaveform;
        frame.hrScrollFrac = hrScrollFrac;
        frame.waveformSpanSec = wfSpanSec;
        frame.breathHistory = st.breathHistory;
        frame.breathHistoryCount = st.breathHistoryCount;
        frame.spectrum = p.spectrum;
        frame.alphaT = st.smoothAlphaT;
        frame.spectralBeta = p.diagnostics.cgsa?.spectralBeta ?? -1.0;
        frame.fractalPct = clamp((p.diagnostics.cgsa?.fractalPowerPct ?? 82) / 100, 0, 1);
        frame.distEn = st.smoothDistEn;
        frame.mdeScales = st.smoothMde;
        frame.pip = hasLiveSignal && p.diagnostics.costaHrf?.ready ? p.diagnostics.costaHrf.pip : 34;
        frame.rqaDet = clamp((p.diagnostics.rqa?.det ?? 72) / 100, 0, 1);
        frame.lorenzPoints = p.lorenz.points;
        frame.hvmbTwistDeg = st.smoothHvmbTwist + shownPulse() * 5.0;
        frame.valveCrispness = st.smoothValveCrisp;
        frame.postureAngleDeg = st.smoothPosture;
        frame.stillness = st.smoothStillness;
        frame.pttMs = p.diagnostics.hemo?.pttMs || p.diagnostics.pulseTransitTime || 215;
        frame.harmonicRatio = st.smoothHarmonicRatio;
        frame.consonance = st.smoothConsonance;
        frame.voiceLevel = st.smoothVoiceLevel;
        frame.voiceFormant = st.smoothVoiceFormant;
        frame.oraclePhase = clamp(
          p.oracle.nextBeatMs > 0 ? st.beatPhase : 0.5,
          0,
          1
        );
        frame.neuroCap = st.smoothNeuroCap;
        frame.interoStars = st.interoStars;
        frame.interoArcFlash = st.interoArcFlash;
        frame.interoArcAngle = st.interoArcAngle;
        frame.blindFeelMode = blind;
        frame.holdDurationSec = st.holdDurationSec;
        frame.lastHoldRatio = st.lastHoldRatio;
        frame.dyadicPlv = st.smoothDyadicPlv;
        frame.kpIndex = sw.kp;
        frame.solarWindKms = sw.wind;
        frame.peaceStars = stars;
        frame.peaceRipples = st.peaceRipples;
        frame.syntropy = clamp((p.syntropy.syntropyIndex ?? 70) / 100, 0, 1);
      }

      if (is3DActive) {
        if (!last2dIs3D) {
          resize();
        }
        stage3DRenderRef.current?.(nowMs);
        recordFrameTiming(nowMs, frameWorkStart);
        return;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      switch (chamber) {
        case 'horizon':
          renderChamber1Horizon(ctx, look, frame);
          break;
        case 'cymatic':
          renderChamber2Cymatic(ctx, look, frame);
          break;
        case 'vessel':
          renderChamber3Vessel(ctx, look, frame, is3DGlassHeartActive);
          break;
        case 'mind':
          renderChamber4Mind(ctx, look, frame);
          break;
        case 'peace':
          renderChamber5Peace(ctx, look, frame);
          break;
      }

      // Apply authentic HDR optical glow bloom pass on 2D chambers (skipped in performance tier)
      if (!is3DGlassHeartActive && !is3DHorizonActive && effectiveQualityRef.current !== 'performance') {
        const bloomStrength =
          chamber === 'vessel' && look === 1
            ? 0.28 // keep obsidian water mirror crisp
            : chamber === 'mind' && look === 0
              ? 0.42 // preserve liquid-glass porcelain sphere detail
              : 0.56;
        bloomPass.apply(canvas, ctx, W, H, bloomStrength, 11);
      }

      ctx.restore();
      recordFrameTiming(nowMs, frameWorkStart);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const shownBpm = useShownHeartRate(props.isConnected || props.isSimulating ? props.bpm : 0);
  const displayBpm = shownBpm ?? '--';
  const show3DGlassHeart = activeChamber === 'vessel' && (activeLook === 0 || activeLook === 4);
  const show3DHorizon = activeChamber === 'horizon';
  const hasContextualActions =
    show3DGlassHeart || (activeChamber === 'mind' && activeLook === 0) || activeChamber === 'peace';

  return (
    <div className="relative w-full h-[100dvh] bg-[#02040a] select-none overflow-hidden touch-none">
      {/* Full-bleed 60 fps live physics canvas (hidden behind opaque 3D stages to avoid dual-canvas compositing) */}
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        style={{
          visibility: (show3DHorizon && !horizon3DFallback) || show3DGlassHeart ? 'hidden' : 'visible'
        }}
        className={`block w-full h-full ${
          activeChamber === 'mind' || activeChamber === 'peace' ? 'cursor-pointer' : 'cursor-default'
        }`}
      />

      {/* Full-3D Smoked Blown-Glass & Molten-Gold Chamber I Stage (I-A through I-E) */}
      {show3DHorizon && (
        <Suspense fallback={null}>
          <AlienHorizonGlass3D
            look={activeLook}
            frameRef={latestFrameRef}
            anchorsRef={tutorialAnchorsRef}
            projectAnchorsEnabled={showTutorial && !zenMode}
            quality={effectiveQuality}
            look1ATuning={look1ATuning}
            onFallbackChange={setHorizon3DFallback}
            renderStepRef={stage3DRenderRef}
          />
        </Suspense>
      )}

      {/* Full-3D Interactive Optical Glassmorphic Buckberg/Torrent-Guasp Helical Heart (III-A & III-E) */}
      {show3DGlassHeart && (
        <Suspense fallback={null}>
          <AlienGlassHeart3D
            mode={activeLook === 0 ? 'torus' : 'aorta'}
            frameRef={latestFrameRef}
            quality={effectiveQuality}
            unfoldHelix={unfoldHelix}
            emphasizeFibers={emphasizeFibers}
            onUserInteract={() => setHudDimmed(false)}
            renderStepRef={stage3DRenderRef}
          />
        </Suspense>
      )}

      {/* Liquid transition fade veil */}
      <div
        className="pointer-events-none absolute inset-0 z-[15] bg-[#02040a] transition-opacity duration-200"
        style={{ opacity: fadeVeil }}
      />

      {/* Single Unified Non-Overlapping Top Bar (Flexbox guarantees zero button collision at any viewport width) */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] transition-opacity duration-700 ${
          zenMode
            ? 'opacity-0 hover:opacity-85'
            : hudDimmed && !showIrisDrawer && !showTutorial && !showCodex && !showHorizonTuner && activeDockPopover === 'none'
              ? 'opacity-45 hover:opacity-100'
              : 'opacity-95 hover:opacity-100'
        }`}
      >
        {/* Left: Easy 1-tap return to Main Setup + truncating Chamber badge */}
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={props.onSwitchToLabWorkspace}
            className="shrink-0 min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border border-slate-500/35 bg-[#040814]/[0.90] text-[10px] font-medium tracking-[0.14em] sm:tracking-[0.16em] uppercase text-slate-200/90 hover:border-cyan-300/60 hover:text-cyan-100 transition-colors"
            title="Return to Main Setup (Holistic Biofeedback Console)"
          >
            <span aria-hidden="true">&#8592;</span>
            <span>Main</span>
          </button>

          <div
            className="min-w-0 truncate px-2 sm:px-3 py-1.5 rounded-full border border-slate-500/25 bg-[#040814]/[0.88] text-[10px] font-light tracking-[0.12em] sm:tracking-[0.2em] uppercase text-slate-200/90"
            title={`Chamber ${chamberSpec.roman}: ${chamberSpec.name} — ${chamberSpec.goal}`}
          >
            {chamberSpec.roman} · {chamberSpec.name}
          </div>
        </div>

        {/* Right: Sensor, Demo, Constellation Iris, Desktop Zen */}
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={props.isConnected ? undefined : props.onConnectBluetooth}
            className={`shrink-0 min-h-[36px] inline-flex items-center px-2.5 sm:px-3 py-1.5 rounded-full border text-[10px] font-light tracking-[0.14em] uppercase transition-colors ${
              props.isConnected
                ? 'border-emerald-400/45 bg-emerald-950/90 text-emerald-200'
                : 'border-cyan-400/35 bg-[#040814]/[0.90] text-cyan-200/90 hover:bg-cyan-500/15 hover:border-cyan-300/60'
            }`}
            title={props.isConnected ? `${getPhoneHeartLabel() ?? 'Polar H10'} connected live` : 'Connect Polar H10 Bluetooth sensor'}
          >
            {props.isConnected ? (getPhoneHeartKind() ? 'Camera Live' : 'H10 Live') : 'H10'}
          </button>

          {!props.isConnected && (
            <button
              type="button"
              onClick={props.onToggleSim}
              className={`shrink-0 min-h-[36px] inline-flex items-center px-2.5 sm:px-3 py-1.5 rounded-full border text-[10px] tracking-[0.14em] uppercase transition-colors ${
                props.isSimulating
                  ? 'border-amber-300/75 bg-amber-950/90 text-amber-100 font-medium hover:bg-amber-900/90'
                  : 'border-slate-500/30 bg-[#040814]/[0.90] text-slate-300/85 font-light hover:text-amber-200'
              }`}
              title={props.isSimulating ? 'Pause live demo signal' : 'Start live physiological demo signal'}
            >
              {props.isSimulating ? 'Demo On' : 'Demo'}
            </button>
          )}

          {/* Cinematic Alien-to-English Live Visual Tutorial Trigger */}
          {activeTutorialBeats && (
            <button
              type="button"
              onClick={() => {
                if (showTutorial) {
                  setShowTutorial(false);
                } else {
                  startTutorialFor(activeChamber, activeLook);
                }
              }}
              className={`hidden sm:inline-flex shrink-0 px-2 sm:px-2.5 py-1.5 rounded-full border text-[10px] font-light tracking-[0.14em] uppercase transition-colors ${
                showTutorial
                  ? 'border-cyan-300/65 bg-cyan-950/85 text-cyan-100'
                  : 'border-amber-300/35 bg-[#040814]/[0.90] text-amber-100/90 hover:border-amber-300/65 hover:bg-amber-400/15'
              }`}
              title={`Watch Alien-to-English Visual Tutorial for ${lookSpec.code}`}
              aria-label="Open Visual Tutorial"
            >
              Guide
            </button>
          )}

          {/* Chamber I-A Live Plasma Filament & Optics Tuner Toggle */}
          {activeChamber === 'horizon' && activeLook === 0 && (
            <button
              type="button"
              onClick={() => {
                setShowIrisDrawer(false);
                setShowCodex(false);
                setShowTutorial(false);
                closeDockPopover();
                setShowHorizonTuner((prev) => {
                  const next = !prev;
                  if (!next) setTunerPreviewMode('live');
                  return next;
                });
              }}
              className={`hidden sm:inline-flex shrink-0 px-2 sm:px-2.5 py-1.5 rounded-full border text-[10px] font-light tracking-[0.14em] uppercase transition-colors ${
                showHorizonTuner
                  ? 'border-amber-300/70 bg-amber-950/85 text-amber-100'
                  : 'border-cyan-400/35 bg-[#040814]/[0.90] text-cyan-100/90 hover:border-amber-300/60 hover:text-amber-100'
              }`}
              title="Open Chamber I-A Plasma Filament and Optics Tuner"
              aria-label="Open I-A Physics Tuner"
            >
              Tune
            </button>
          )}

          {/* Alien Biofeedback 5x5 Codex Info Button */}
          <button
            type="button"
            onClick={() => {
              setShowIrisDrawer(false);
              setShowTutorial(false);
              setShowHorizonTuner(false);
              setTunerPreviewMode('live');
              closeDockPopover();
              setShowCodex((v) => !v);
            }}
            className={`hidden sm:inline-flex shrink-0 w-7 h-7 sm:w-8 sm:h-8 items-center justify-center rounded-full border text-[11px] font-serif italic transition-colors ${
              showCodex
                ? 'border-amber-300/65 bg-amber-950/85 text-amber-100'
                : 'border-slate-500/30 bg-[#040814]/[0.90] text-slate-200/85 hover:border-amber-300/55 hover:text-amber-100'
            }`}
            title="Biofeedback Guide & Sound Map — How visuals and every sound work (I)"
            aria-label="Open 5x5 Alien Biofeedback Info Guide"
          >
            i
          </button>

          {/* Constellation Iris Drawer Trigger */}
          <button
            type="button"
            onClick={() => {
              setShowIrisDrawer((v) => {
                const next = !v;
                if (next) {
                  setShowTutorial(false);
                  setShowCodex(false);
                  setShowHorizonTuner(false);
                  setTunerPreviewMode('live');
                  closeDockPopover();
                }
                return next;
              });
            }}
            className={`shrink-0 min-w-[36px] min-h-[36px] inline-flex items-center justify-center p-1.5 sm:p-2 rounded-full border transition-colors ${
              showIrisDrawer
                ? 'border-amber-300/75 bg-amber-950/90 text-amber-100'
                : 'border-amber-300/45 bg-[#040814]/[0.90] text-amber-100/95 hover:border-amber-300/75 hover:text-amber-50'
            }`}
            title={`Looks & Instruments for ${chamberSpec.name}`}
            aria-label="Open Chamber Looks and Instruments"
          >
            <ConstellationIrisGlyph />
          </button>

          {/* Zen Pure Void Toggle (Desktop; on mobile available cleanly inside Iris Drawer) */}
          <button
            type="button"
            onClick={toggleZenMode}
            className="hidden sm:inline-flex shrink-0 p-2 rounded-full border border-slate-500/30 bg-[#040814]/[0.90] text-slate-200/85 hover:border-cyan-300/50 hover:text-cyan-100 transition-colors"
            title={zenMode ? 'Exit Zen Void (Esc)' : 'Pure Zen Void (F)'}
            aria-label="Toggle Pure Zen Void"
          >
            <ZenFullscreenGlyph active={zenMode} />
          </button>
        </div>
      </div>

      {/* Contextual Chamber Actions cleanly below Top-Right (zero overlap with top bar or whisper) */}
      {!zenMode && hasContextualActions && (
        <div
          className={`absolute right-3 sm:right-5 z-20 flex items-center gap-1.5 transition-opacity duration-700 ${
            hudDimmed && !showIrisDrawer ? 'opacity-45 hover:opacity-100' : 'opacity-95'
          }`}
          style={{ top: 'calc(max(0.75rem, env(safe-area-inset-top)) + 2.85rem)' }}
        >
          {show3DGlassHeart && (
            <>
              <button
                type="button"
                onClick={() => {
                  setUnfoldHelix((u) => {
                    const next = !u;
                    flashWhisper(
                      next
                        ? 'Buckberg HVMB Band Unfolded · Drag to orbit 3D'
                        : 'Double-Helix Heart Folded · Drag to orbit 3D'
                    );
                    return next;
                  });
                }}
                className={`min-h-[36px] px-3 py-1.5 inline-flex items-center rounded-full border text-[10px] font-light tracking-[0.14em] uppercase transition-colors ${
                  unfoldHelix
                    ? 'border-amber-300/65 bg-amber-950/85 text-amber-100'
                    : 'border-slate-500/35 bg-[#040814]/[0.90] text-slate-200/90 hover:border-cyan-300/60 hover:text-cyan-100'
                }`}
                title="Smoothly unfold Torrent-Guasp / Buckberg continuous myocardial band (drag 3D to inspect)"
              >
                {unfoldHelix ? 'Fold Heart' : 'Unfold Helix'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setEmphasizeFibers((x) => {
                    const next = !x;
                    flashWhisper(
                      next
                        ? '±60° Helical Fibers & Purkinje Conduction Highlighted'
                        : 'Blown-Glass Optical Shell Restored'
                    );
                    return next;
                  });
                }}
                className={`min-h-[36px] px-3 py-1.5 inline-flex items-center rounded-full border text-[10px] font-light tracking-[0.14em] uppercase transition-colors ${
                  emphasizeFibers
                    ? 'border-cyan-300/65 bg-cyan-950/85 text-cyan-100'
                    : 'border-slate-500/35 bg-[#040814]/[0.90] text-slate-200/90 hover:border-cyan-300/60 hover:text-cyan-100'
                }`}
                title="Highlight internal ±60° Buckberg transmural fiber weave & His-Purkinje lightning"
              >
                ±60° Fibers
              </button>
            </>
          )}

          {activeChamber === 'mind' && activeLook === 0 && (
            <button
              type="button"
              onClick={() => {
                setBlindFeelMode((b) => {
                  const next = !b;
                  flashWhisper(next ? 'Blind-Feel Mode · Tap sphere on felt beat' : 'Visual Beat Ripples Restored');
                  return next;
                });
              }}
              className={`p-2 rounded-full border transition-all ${
                blindFeelMode
                  ? 'border-amber-300/60 bg-amber-950/85 text-amber-100'
                  : 'border-slate-500/30 bg-[#040814]/[0.90] text-slate-200/85 hover:text-cyan-200 hover:border-cyan-300/50'
              }`}
              title="Toggle Blind-Feel Interoception (B) — tap Space or sphere on your heartbeat"
              aria-label="Toggle Blind-Feel Interoception"
            >
              <BlindFeelEyeGlyph blind={blindFeelMode} />
            </button>
          )}

          {activeChamber === 'peace' && (
            <button
              type="button"
              onClick={handleAnchorPeaceStar}
              className={`p-2 rounded-full border transition-all ${
                starAnchoredPulse
                  ? 'border-amber-300 bg-amber-950/90 text-amber-100 scale-110'
                  : 'border-amber-300/40 bg-[#040814]/[0.90] text-amber-200/90 hover:border-amber-300/70 hover:text-amber-100'
              }`}
              title="Anchor current calm state as a permanent star in your Peace Constellation"
              aria-label="Anchor Peace Star"
            >
              <StarBirthGlyph />
            </button>
          )}
        </div>
      )}

      {/* Auto-fading whisper caption cleanly spaced below contextual bar so zero elements ever overlap */}
      {whisperVisible && !zenMode && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 z-10 max-w-[82vw] sm:max-w-[56vw] transition-opacity duration-700 opacity-90"
          style={{
            top: hasContextualActions
              ? 'calc(max(0.75rem, env(safe-area-inset-top)) + 5.35rem)'
              : 'calc(max(0.75rem, env(safe-area-inset-top)) + 2.85rem)'
          }}
        >
          <div className="px-3.5 py-1 rounded-full bg-[#040814]/[0.90] border border-slate-500/25 text-[10px] sm:text-[11px] font-extralight tracking-[0.18em] sm:tracking-[0.22em] uppercase text-amber-100/95 truncate">
            {whisperText}
          </div>
        </div>
      )}

      {/* Dismissible Bluetooth status / error banner inside full-bleed Alien Temple */}
      {(props.isConnecting || props.btError) && !zenMode && (
        <div
          className="absolute left-1/2 -translate-x-1/2 z-40 w-[min(28rem,calc(100vw-1.5rem))] px-3.5 py-2.5 rounded-xl border border-amber-300/45 bg-[#040814]/[0.95] text-xs text-slate-100 shadow-2xl flex items-center justify-between gap-2.5"
          style={{ top: 'calc(max(0.75rem, env(safe-area-inset-top)) + 3.25rem)' }}
          role="status"
        >
          <span className="leading-snug">
            {props.isConnecting ? 'Looking for Bluetooth heart strap...' : props.btError}
          </span>
          {props.isConnecting && props.onCancelConnect ? (
            <button
              type="button"
              onClick={props.onCancelConnect}
              className="shrink-0 min-h-[36px] px-3 rounded-lg border border-amber-300/60 bg-amber-500/20 text-[11px] font-medium text-amber-100 hover:bg-amber-500/30"
            >
              Cancel
            </button>
          ) : !props.isConnecting && props.onDismissBtError ? (
            <button
              type="button"
              onClick={props.onDismissBtError}
              className="shrink-0 min-h-[36px] px-3 rounded-lg border border-slate-600/60 text-[11px] text-slate-200 hover:border-amber-300/60"
            >
              Dismiss
            </button>
          ) : null}
        </div>
      )}

      {/* Subtle Slide-Over Constellation Iris Drawer (All Underlying Modules Wired In) */}
      {!zenMode && showIrisDrawer && (
        <div
          className="absolute right-3 sm:right-5 w-[min(19.5rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-10.5rem)] overflow-y-auto rounded-2xl border border-slate-500/25 bg-[#040814]/[0.95] p-4 shadow-2xl z-30"
          style={{
            top: hasContextualActions
              ? 'calc(max(0.75rem, env(safe-area-inset-top)) + 5.4rem)'
              : 'calc(max(0.75rem, env(safe-area-inset-top)) + 2.9rem)'
          }}
        >
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-[10px] uppercase tracking-[0.22em] text-amber-200/80 font-light">
                Chamber {chamberSpec.roman} · {chamberSpec.goal}
              </div>
              <div className="text-sm font-light text-slate-100 tracking-wide">{chamberSpec.name}</div>
            </div>
            <button
              type="button"
              onClick={() => setShowIrisDrawer(false)}
              className="min-h-[38px] min-w-[48px] px-3 rounded-lg border border-slate-600/50 bg-slate-900/70 text-xs text-slate-200 hover:text-white hover:border-amber-300/55 shrink-0"
            >
              Close
            </button>
          </div>

          {/* Mobile Quick Controls (moved from top bar below sm: for zero collision) */}
          <div className="sm:hidden mb-3 pb-3 border-b border-slate-700/40 grid grid-cols-1 gap-1.5">
            {activeTutorialBeats && (
              <button
                type="button"
                onClick={() => {
                  setShowIrisDrawer(false);
                  startTutorialFor(activeChamber, activeLook);
                }}
                className="w-full min-h-[40px] px-3 rounded-lg border border-amber-300/40 bg-amber-950/40 text-xs text-amber-100 text-left flex items-center justify-between"
              >
                <span>Visual Guide</span>
                <span className="text-[10px] uppercase tracking-widest text-amber-200/80">Open</span>
              </button>
            )}
            {activeChamber === 'horizon' && activeLook === 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowIrisDrawer(false);
                  setShowHorizonTuner(true);
                }}
                className="w-full min-h-[40px] px-3 rounded-lg border border-cyan-400/40 bg-cyan-950/35 text-xs text-cyan-100 text-left flex items-center justify-between"
              >
                <span>Physics Tuner</span>
                <span className="text-[10px] uppercase tracking-widest text-cyan-200/80">Open</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowIrisDrawer(false);
                setShowCodex(true);
              }}
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-600/45 bg-slate-900/60 text-xs text-slate-100 text-left flex items-center justify-between"
            >
              <span>Biofeedback Codex</span>
              <span className="text-[10px] uppercase tracking-widest text-slate-300/80">Info</span>
            </button>
          </div>

          {/* 5 Visual Looks quick picker */}
          <div className="mb-3 pb-3 border-b border-slate-700/40">
            <div className="text-[9px] uppercase tracking-[0.2em] text-slate-400 mb-2">
              5 Live Visual Modes (Keys 1–5)
            </div>
            <div className="space-y-1">
              {chamberSpec.looks.map((lk) => {
                const isSel = lk.index === activeLook;
                return (
                  <button
                    key={lk.code}
                    type="button"
                    onClick={() => selectLook(lk.index)}
                    className={`w-full min-h-[36px] text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between ${
                      isSel
                        ? 'bg-amber-400/15 border border-amber-300/40 text-amber-100'
                        : 'hover:bg-slate-800/60 text-slate-300/85 border border-transparent'
                    }`}
                  >
                    <span className="text-xs font-light truncate">{lk.name}</span>
                    <span className="text-[10px] tracking-widest text-slate-400 ml-2">{lk.code}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Underlying Deep Instruments */}
          <div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-slate-400 mb-2">
              Wired Instruments ({chamberSpec.underlyingModules.length})
            </div>
            <div className="grid grid-cols-1 gap-1">
              {chamberSpec.underlyingModules.map((modId) => {
                const meta = MODULE_MAP[modId];
                const label = (isIntuitive && getModuleIntuitiveCopy(modId)?.title) || meta?.shortTitle || modId.replace(/_/g, ' ');
                return (
                  <button
                    key={modId}
                    type="button"
                    onClick={() => {
                      setShowIrisDrawer(false);
                      props.onOpenModuleInTheater(modId);
                    }}
                    className="w-full min-h-[36px] text-left px-2.5 py-2 rounded-lg hover:bg-cyan-500/10 border border-transparent hover:border-cyan-400/30 transition-colors flex items-center justify-between group"
                  >
                    <span className="text-xs font-light text-slate-300 group-hover:text-cyan-100 truncate">
                      {label}
                    </span>
                    <span className="text-[9px] uppercase tracking-widest text-slate-500 group-hover:text-cyan-300">
                      Open
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Graphics Quality Preset (Mobile/Laptop Adaptive Tiering) */}
          <div className="mt-3 pt-2.5 border-t border-slate-700/40">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[9px] uppercase tracking-[0.18em] text-slate-400">
                Graphics {qualityPreset === 'auto' ? `(${effectiveQuality})` : ''}
              </span>
              <span className="text-[9px] font-mono tabular-nums text-cyan-200/85">
                {liveFps !== null ? `${liveFps} FPS · ${liveFrameMs.toFixed(1)}ms` : '-- FPS'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUALITY_PILLS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setQualityPreset(opt.id)}
                  className={`min-h-[36px] px-2.5 inline-flex items-center rounded-md border text-[10px] uppercase tracking-[0.06em] transition-colors whitespace-nowrap ${
                    qualityPreset === opt.id
                      ? 'border-cyan-300/70 bg-cyan-400/20 text-cyan-100'
                      : 'border-slate-700/50 bg-slate-900/55 text-slate-300/85 hover:border-amber-300/45'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick View Actions inside Iris Drawer (handy on mobile too) */}
          <div className="mt-3 pt-2.5 border-t border-slate-700/40 flex items-center gap-2">
            <button
              type="button"
              onClick={toggleZenMode}
              className="flex-1 min-h-[38px] py-1.5 rounded-lg border border-slate-600/40 bg-slate-800/50 text-[10px] uppercase tracking-[0.14em] text-slate-200 hover:border-cyan-400/40 transition-colors"
            >
              {zenMode ? 'Exit Zen' : 'Pure Zen Void'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowIrisDrawer(false);
                props.onSwitchToLabWorkspace();
              }}
              className="flex-1 min-h-[38px] py-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 text-[10px] uppercase tracking-[0.14em] text-cyan-200 hover:bg-cyan-500/20 transition-colors"
            >
              Main Setup
            </button>
          </div>

          <div className="mt-2.5 pt-2 border-t border-slate-700/30 text-[9px] font-mono tracking-wider text-slate-500 text-center">
            Build · {typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : 'local'}
          </div>
        </div>
      )}

      {/* Single subtle floating Exit Zen pill (keeps Zen Mode truly chrome-free while 1-tap exitable on touch) */}
      {zenMode && (
        <button
          type="button"
          onClick={toggleZenMode}
          className="fixed right-3 z-40 min-h-[36px] px-3 rounded-full border border-slate-500/35 bg-[#040814]/75 text-[10px] uppercase tracking-[0.14em] text-slate-200/80 opacity-45 hover:opacity-100 transition-opacity"
          style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
          aria-label="Exit Zen Mode"
        >
          Exit Zen
        </button>
      )}

      {/* Minimalist Bottom Glyph Dock (Locked to 100dvh, hidden completely in Zen Mode) */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center justify-end pt-2 transition-opacity duration-500 ${
          zenMode ? 'opacity-0 pointer-events-none' : 'opacity-100'
        } ${activeDockPopover !== 'none' ? 'z-[35]' : 'z-20'}`}
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        {/* Subtle interactive room prompt for rooms with tap / orbit / hold / hum affordances */}
        {!zenMode &&
          activeDockPopover === 'none' &&
          (() => {
            let prompt: string | null = null;
            if (activeChamber === 'vessel' && (activeLook === 0 || activeLook === 4)) {
              prompt = 'Drag to orbit 3D heart';
            } else if (activeChamber === 'mind' && activeLook === 0) {
              prompt = 'Tap sphere or press Space on each felt beat';
            } else if (activeChamber === 'mind' && activeLook === 2) {
              prompt = 'Hold sphere to test felt time';
            } else if (activeChamber === 'mind' && activeLook === 3) {
              prompt = 'Hum gently into mic to align halos';
            } else if (activeChamber === 'peace' && (activeLook === 0 || activeLook === 4)) {
              prompt = 'Tap star icon above to anchor calm state';
            }
            if (!prompt) return null;
            return (
              <div className="pointer-events-none mb-1 px-2.5 py-0.5 rounded-full bg-[#040814]/85 border border-slate-600/30 text-[10px] text-amber-100/90">
                {prompt}
              </div>
            );
          })()}

        {/* 5 Look Selector Micro-Pips (A · B · C · D · E) right above the glyph dock */}
        <div className="pointer-events-auto relative z-10 flex items-center gap-2 sm:gap-2.5 mb-1.5 sm:mb-2.5">
          {chamberSpec.looks.map((lk, idx) => {
            const isSel = idx === activeLook;
            return (
                <button
                  key={lk.code}
                  type="button"
                  onClick={(e) => {
                    selectLook(idx as AlienLookIndex);
                    e.currentTarget.blur();
                  }}
                  title={`${lk.code} · ${lk.name} — ${lk.shortHint} (Key ${idx + 1})`}
                  className="group relative min-w-[36px] min-h-[36px] p-2.5 flex items-center justify-center focus:outline-none"
                  aria-label={`${lk.code} ${lk.name}`}
                >
                <span
                  className={`block transition-all duration-300 rotate-45 ${
                    isSel
                      ? 'w-2.5 h-2.5 bg-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.95)]'
                      : 'w-2 h-2 border-[1.5px] border-slate-200/80 bg-slate-900/80 group-hover:border-cyan-200 group-hover:scale-125'
                  }`}
                />
                {activeDockPopover === 'none' && (
                  <span className="pointer-events-none hidden sm:block absolute -top-7 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity px-2 py-0.5 rounded bg-[#040814]/90 border border-slate-600/30 text-[9px] tracking-[0.15em] text-slate-200 whitespace-nowrap">
                    {LOOK_CODES[idx]} · {lk.name}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Main Dock Row: 5 Chamber Glyphs + Breath Aperture + Audio Soundwave + Whisper BPM */}
        <div className="pointer-events-auto relative z-10 flex items-center gap-0.5 sm:gap-4 px-1 sm:px-4 max-w-full">
          {/* 5 Chambers with crisp 1-word labels */}
          <div className="flex items-center gap-0.5 sm:gap-3">
            {ALIEN_CHAMBERS.map((ch) => {
              const isAct = ch.id === activeChamber;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => selectChamber(ch.id)}
                  title={`Chamber ${ch.roman}: ${ch.name} — ${ch.goal}`}
                  aria-label={`Chamber ${ch.roman}: ${ch.name}`}
                  className={`relative min-w-[38px] sm:min-w-[52px] min-h-[42px] px-0.5 sm:px-1.5 py-1 inline-flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all duration-300 focus:outline-none ${
                    isAct
                      ? 'text-amber-200 bg-amber-400/15 border border-amber-300/65 shadow-[0_0_16px_rgba(251,191,36,0.38)]'
                      : 'text-slate-100/90 bg-white/[0.06] border border-slate-300/30 hover:text-cyan-100 hover:border-cyan-300/60 hover:bg-cyan-400/12'
                  }`}
                >
                  <ChamberGlyph id={ch.id} active={isAct} className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span className="text-[8px] sm:text-[9.5px] leading-none font-medium tracking-wide">
                    {CHAMBER_DOCK_LABELS[ch.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="h-5 w-px bg-slate-300/40 shrink-0" aria-hidden="true" />

          {/* Breath Aperture Glyph + Floating Pace Selector (zero-gap hover bridge + click pin) */}
          <div
            ref={breathDockRef}
            className="relative flex items-center"
            onMouseEnter={() => openDockPopover('breath')}
            onMouseLeave={scheduleDockPopoverClose}
          >
            <button
              type="button"
              onClick={() => {
                handleTogglePacer();
                openDockPopover('breath');
              }}
              title={props.isPacerRunning ? 'Pause Breath Horizon (P)' : 'Start Guided Breath Horizon (P)'}
              aria-label="Toggle Breath Horizon Pacer"
              className={`min-w-[36px] min-h-[36px] p-1.5 sm:p-2 inline-flex items-center justify-center rounded-full transition-all duration-300 focus:outline-none ${
                props.isPacerRunning
                  ? 'text-cyan-200 bg-cyan-400/15 border border-cyan-300/65 shadow-[0_0_16px_rgba(56,189,248,0.38)]'
                  : 'text-slate-100/90 bg-white/[0.06] border border-slate-300/30 hover:text-cyan-100 hover:border-cyan-300/60 hover:bg-cyan-400/12'
              }`}
            >
              <BreathApertureGlyph
                active={props.isPacerRunning}
                className="w-5 h-5 sm:w-6 sm:h-6"
                bladesRef={irisBladesRef}
                ringRef={irisRingRef}
              />
            </button>

            {activeDockPopover === 'breath' && (
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 pb-3 z-[35]">
                <div className="pb-8 sm:pb-9">
                <div
                  ref={breathPopoverPanelRef}
                  style={breathShiftX ? { transform: `translateX(${breathShiftX}px)` } : undefined}
                  className="flex flex-wrap sm:flex-nowrap items-center justify-center gap-0.5 sm:gap-1 max-w-[calc(100vw-1rem)] w-max px-2 py-1.5 rounded-2xl sm:rounded-full bg-[#040814]/[0.95] border border-slate-600/35 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={handleTogglePacer}
                    className={`min-h-[34px] px-2.5 inline-flex items-center rounded-full text-[10px] uppercase tracking-[0.12em] border transition-colors ${
                      props.isPacerRunning
                        ? 'bg-cyan-400/20 text-cyan-100 border-cyan-300/40'
                        : 'border-slate-600/45 text-slate-300 hover:text-white'
                    }`}
                  >
                    {props.isPacerRunning ? 'On' : 'Off'}
                  </button>
                  {props.isPacerRunning && (
                    <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[10px] font-medium text-cyan-100">
                      {props.pacerState.phase === 'Inhale' ? 'Inhale' : props.pacerState.phase === 'Exhale' ? 'Exhale' : 'Hold'}
                    </span>
                  )}
                  <span className="h-3 w-px bg-slate-600/40 shrink-0" aria-hidden="true" />
                  {QUICK_BREATH_RATES.map((rate) => {
                    const totalSec =
                      (props.breathConfig.inhale || 4.5) +
                      (props.breathConfig.holdIn || 0) +
                      (props.breathConfig.exhale || 5.5) +
                      (props.breathConfig.holdOut || 0);
                    const curRate = totalSec > 0 ? 60 / totalSec : 5.5;
                    const isCur = props.isPacerRunning && Math.abs(curRate - rate) < 0.2;
                    return (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => {
                          props.onSetPacerRate(rate, true);
                          flashWhisper(`Breath Pace · ${rate.toFixed(1)} breaths/min`);
                        }}
                        className={`min-h-[34px] px-2.5 inline-flex items-center rounded-full text-[10px] font-light tracking-wider transition-colors ${
                          isCur
                            ? 'bg-cyan-400/20 text-cyan-100 border border-cyan-300/40'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {rate.toFixed(1)}
                      </button>
                    );
                  })}
                </div>
                </div>
              </div>
            )}
          </div>

          {/* Meditative Audio Biofeedback Soundwave Glyph + Sound Mixer Popover (click-to-open) */}
          <div ref={audioDockRef} className="relative flex items-center">
            <button
              type="button"
              onClick={() => {
                if (!audioOn) {
                  handleToggleAudio();
                  audioPopoverPinnedRef.current = true;
                  openDockPopover('audio');
                } else if (activeDockPopover !== 'audio') {
                  audioPopoverPinnedRef.current = true;
                  openDockPopover('audio');
                } else {
                  closeDockPopover();
                }
              }}
              data-tutorial-target="audio-btn"
              title={audioOn ? 'Open Sound Mixer (A to toggle audio)' : 'Start Audio & Open Sound Mixer (A)'}
              aria-label="Toggle Meditative Audio Biofeedback"
              className={`min-w-[36px] min-h-[36px] p-1.5 sm:p-2 inline-flex items-center justify-center rounded-full transition-all duration-300 focus:outline-none ${
                audioOn
                  ? 'text-amber-200 bg-amber-400/15 border border-amber-300/65 shadow-[0_0_16px_rgba(251,191,36,0.38)]'
                  : 'text-slate-100/90 bg-white/[0.06] border border-slate-300/30 hover:text-amber-100 hover:border-amber-300/60 hover:bg-amber-400/12'
              }`}
            >
              <SoundwaveGlyph active={audioOn} className="w-6 h-4 sm:w-7 sm:h-5" />
            </button>

            {activeDockPopover === 'audio' && (
              <div className="absolute bottom-full right-[-3rem] sm:right-[-5rem] md:right-[-8rem] lg:left-1/2 lg:-translate-x-1/2 lg:right-auto pb-3 z-[35]">
                <AlienAudioMixerPopover
                  active={audioOn}
                  config={audioConfig}
                  loadingState={audioLoading}
                  onToggleActive={handleToggleAudio}
                  onUpdateConfig={(partial) => {
                    alienAudioEngine.updateConfig(partial);
                    audioPopoverPinnedRef.current = true;
                  }}
                  onReset={() => {
                    alienAudioEngine.resetConfig();
                    flashWhisper('Sound Mixer · Reset to Defaults');
                  }}
                  onAudition={(ch) => {
                    alienAudioEngine.audition(ch);
                    audioPopoverPinnedRef.current = true;
                  }}
                  onClose={closeDockPopover}
                  onInteractStart={() => {
                    isDraggingAudioRef.current = true;
                    audioPopoverPinnedRef.current = true;
                    if (popoverCloseTimerRef.current) {
                      window.clearTimeout(popoverCloseTimerRef.current);
                      popoverCloseTimerRef.current = null;
                    }
                  }}
                  onInteractEnd={() => {
                    isDraggingAudioRef.current = false;
                  }}
                />
              </div>
            )}
          </div>

          {/* The one number in the temple: the heart rate every other screen shows, or none without a heart */}
          <div className="pl-0.5 sm:pl-1 flex flex-col items-end justify-center shrink-0 leading-none">
            <div
              className="text-[12px] sm:text-[13px] font-light tracking-[0.08em] text-slate-100 tabular-nums whitespace-nowrap text-right"
              title={`Live heart rate (${displayBpm} BPM) · ${lookSpec.code} ${lookSpec.name}`}
            >
              {displayBpm} BPM
            </div>
            {props.isSimulating && !props.isConnected && (
              <span className="text-[8px] font-medium tracking-[0.16em] uppercase text-amber-200/90 mt-0.5">
                DEMO
              </span>
            )}
          </div>
        </div>
      </div>
      {/* Cinematic Alien-to-English Visual Tutorial Overlay */}
      {activeTutorialBeats && (
        <AlienTutorialOverlay
          isOpen={showTutorial && !zenMode}
          chamber={activeChamber}
          look={activeLook}
          beats={activeTutorialBeats}
          beatIndex={tutorialBeatIdx}
          anchorsRef={tutorialAnchorsRef}
          onChangeBeat={handleTutorialBeatChange}
          onClose={() => setShowTutorial(false)}
        />
      )}

      {/* Chamber I-A Live Plasma Filament & Optics Tuner Drawer */}
      {showHorizonTuner && activeChamber === 'horizon' && activeLook === 0 && !zenMode && (
        <AlienHorizonTunerPanel
          isOpen={true}
          tuning={look1ATuning}
          previewMode={tunerPreviewMode}
          qualityPreset={qualityPreset}
          resolvedQuality={effectiveQuality}
          liveFps={liveFps}
          onChangeTuning={setLook1ATuning}
          onChangePreviewMode={setTunerPreviewMode}
          onChangeQualityPreset={setQualityPreset}
          onReset={() => setLook1ATuning({ ...DEFAULT_HORIZON_1A_TUNING })}
          onClose={() => {
            setShowHorizonTuner(false);
            setTunerPreviewMode('live');
          }}
        />
      )}

      {/* 5x5 Poetic Alien Biofeedback Codex Modal (Visual, Eyes-Closed Audio & 44 Data Streams) */}
      <AlienCodexModal
        isOpen={showCodex}
        activeChamber={activeChamber}
        activeLook={activeLook}
        onClose={() => setShowCodex(false)}
        onOpenModuleInTheater={props.onOpenModuleInTheater}
        onStartTutorial={startTutorialFor}
        onJumpToLook={(ch, lk) => {
          setShowTutorial(false);
          setShowHorizonTuner(false);
          setTunerPreviewMode('live');
          if (ch !== activeChamber) selectChamber(ch);
          setLookByChamber((prev) => ({ ...prev, [ch]: lk }));
          const spec = ALIEN_CHAMBERS.find((c) => c.id === ch);
          const lookObj = spec?.looks[lk];
          if (lookObj) flashWhisper(`${lookObj.code} · ${lookObj.name}`);
        }}
      />
    </div>
  );
});

export default AlienTempleStage;
