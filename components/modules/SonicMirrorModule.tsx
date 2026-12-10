import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Download,
  Headphones,
  Mic2,
  MicOff,
  Pause,
  Play,
  Speaker,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { BreathPhase, DiagnosticsMetrics, VoiceMetrics } from '../../types';
import { loadContextTags, saveContextTags } from '../../services/chronobiologyStore';
import {
  ENVELOPE_FREQS,
  ENVELOPE_MAX_HZ,
  ENVELOPE_MIN_HZ,
  ENVELOPE_POINTS,
  HumRecord,
  HumTracker,
  LOCK_CENTS,
  centsBetween,
  detectPitchYin,
  estimateFormants,
  measurePerturbation,
  vowelHint
} from '../../services/voicePitch';
import { audioArbiter } from '../../services/audioArbiter';
import { moduleAudioFocus } from '../../services/moduleAudioFocus';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { sonicHumAudio } from '../../services/sonicAudio';
import {
  EMPTY_SONIC_RECORDS,
  PitchTraceSample,
  SONIC_ANALYSIS_MS,
  SONIC_DISPLAY_MS,
  SONIC_EMIT_MS,
  SONIC_LOCK_HOLD_MS,
  SONIC_MIC_WARMUP_MS,
  SONIC_RECORDS_STORAGE_KEY,
  SONIC_SILENCE_RESET_MS,
  SONIC_TRACE_WINDOW_MS,
  SONIC_VAGAL_BAND_MAX_HZ,
  SONIC_VAGAL_BAND_MIN_HZ,
  SONIC_ZERO_VOICE,
  SonicPersonalRecords,
  assessAcousticFrameQuality,
  blendNormalizedEnvelopeDb,
  buildHumCsvExport,
  buildLogFreqAxis,
  buildVoiceEmission,
  computeRecentSteadiness,
  computeVagalBandEnergyRatio,
  evaluateSonicSqi,
  extractVoicedTraceSegments,
  hzAtPlotX,
  mergeSonicRecords,
  plotXOfHz,
  resampleLogSpectrumDb,
  sampleCurveAtHz,
  sanitizeSonicRecords,
  summarizeHumSession
} from '../../services/sonicDsp';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout
} from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl
} from '../shared/ModuleTemplatePrimitives';

const TARGET_HUM_OPTIONS = [
  { value: 108, label: '108 Hz' },
  { value: 128, label: '128 Hz' },
  { value: 136.1, label: '136.1' },
  { value: 144, label: '144 Hz' },
  { value: 172.1, label: '172.1' },
  { value: 216, label: '216 Hz' }
];

const HEADPHONES_KEY = 'sonicMirror.headphones';
const HUM_PACER_RATE_BPM = 6.0;
/** 38% inhale / 62% extended exhale ideal for relaxed sustained humming. */
const HUM_PACER_INHALE_FRAC = 0.38;

interface LiveDisplay {
  f0: number;
  cents: number | null;
  clarity: number;
  jitter: number;
  shimmer: number;
  hnr: number;
  pertReady: boolean;
  f1: number;
  f2: number;
  formantReady: boolean;
  holdSec: number;
  locked: boolean;
  humSec: number;
  liveSteadiness: number | null;
  vagalBandPct: number;
  rmsDbfs: number;
  clipping: boolean;
  micWarmingUp: boolean;
  gated: boolean;
}

const IDLE_DISPLAY: LiveDisplay = {
  f0: 0,
  cents: null,
  clarity: 0,
  jitter: 0,
  shimmer: 0,
  hnr: 0,
  pertReady: false,
  f1: 0,
  f2: 0,
  formantReady: false,
  holdSec: 0,
  locked: false,
  humSec: 0,
  liveSteadiness: null,
  vagalBandPct: 0,
  rmsDbfs: -120,
  clipping: false,
  micWarmingUp: false,
  gated: false
};

interface SonicMirrorModuleProps {
  id: string;
  index: number;
  diagnostics?: DiagnosticsMetrics;
  onAnalysis?: (metrics: VoiceMetrics) => void;
  /** Optional App.tsx hardware, SQI & unified Breath Pacer props with safe fallbacks. */
  isConnected?: boolean;
  isSimulating?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
  pacerState?: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  breathConfig?: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

interface SonicLensCopy {
  title: string;
  subtitle: string;
  coachingPrefix: string;
  vagalZoneLabel: string;
  targetLabel: (hz: number) => string;
  idleSpectrumMsg: string;
  warmupSpectrumMsg: string;
  traceCaption: (hz: number) => string;
  traceLeftLabel: string;
  traceGatedMsg: string;
  micOnLabel: string;
  micOffLabel: string;
  freezeLabel: string;
  resumeLabel: string;
  pitchLabel: string;
  holdLabel: string;
  steadinessLabel: string;
  smoothnessLabel: string;
  wobbleLabel: string;
  formantLabel: string;
  syncTitle: string;
  paganiBanner: string;
  speechBtnOn: string;
  speechBtnOff: string;
  clippingBanner: string;
  cardiacSqiBanner: (pct: number) => string;
  pacerTitle: string;
  pacerStartLabel: string;
  pacerStopLabel: string;
  pacerOpenLabel: string;
  exhalePrompt: string;
  inhalePrompt: string;
  holdPrompt: string;
  logTitle: string;
  logEmpty: string;
  hardwarePrLabel: string;
  demoPrNote: string;
  mutedNotice: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', SonicLensCopy> = {
  INTUITIVE: {
    title: 'Calming Hum Coach',
    subtitle: 'Hum along to a note and watch how steady and smooth your voice stays',
    coachingPrefix: 'Calming Hum',
    vagalZoneLabel: 'calming hum zone',
    targetLabel: hz => `your note ${hz} Hz`,
    idleSpectrumMsg: 'Turn on the mic, then hum gently on a slow breath out',
    warmupSpectrumMsg: 'Listening to the room for a moment...',
    traceCaption: () => 'How close your hum stays to the note (last 20 seconds)',
    traceLeftLabel: '20 s ago',
    traceGatedMsg: 'Listen to the note... your turn when it fades',
    micOnLabel: 'Turn off mic',
    micOffLabel: 'Turn on mic',
    freezeLabel: 'Pause view',
    resumeLabel: 'Resume view',
    pitchLabel: 'Your Pitch',
    holdLabel: 'Holding Steady',
    steadinessLabel: 'Steadiness',
    smoothnessLabel: 'Voice Smoothness',
    wobbleLabel: 'Pitch Wobble',
    formantLabel: 'Mouth Shape',
    syncTitle: 'Breath-Heart Hum Sync',
    paganiBanner: 'Humming tag active -- calm stress scores pause while you speak or hum',
    speechBtnOn: 'Humming / Speaking',
    speechBtnOff: 'Quiet Rest',
    clippingBanner: 'Mic sound is too loud -- move slightly back from the mic for clear readings.',
    cardiacSqiBanner: pct =>
      `Heart strap signal is noisy (${pct}%). Heart-sync tracking and saved bests are paused until it settles.`,
    pacerTitle: 'Breathing Guide Sync',
    pacerStartLabel: 'Guide 6/min Exhale',
    pacerStopLabel: 'Stop Guide',
    pacerOpenLabel: 'Open Guide',
    exhalePrompt: 'Breathe out slowly -- hum now',
    inhalePrompt: 'Breathe in gently',
    holdPrompt: 'Soft pause',
    logTitle: 'Your Hums This Session',
    logEmpty: `Each hum longer than ${HumTracker.MIN_HUM_SEC} seconds is logged automatically when you pause to breathe in.`,
    hardwarePrLabel: 'Best saved',
    demoPrNote: 'Session only (connect heart strap outside demo to save personal bests)',
    mutedNotice: 'App sound is muted -- unmute global audio to hear the reference note.'
  },
  CLASSICAL: {
    title: 'Sonic Mirror (Vocal Vagal Spectrum)',
    subtitle: 'Precision Hum Pitch Lock · Jitter, Shimmer, HNR & LPC Formants',
    coachingPrefix: 'Laryngeal Vagal Tone',
    vagalZoneLabel: 'vagal hum band (100-150 Hz)',
    targetLabel: hz => `target ${hz} Hz`,
    idleSpectrumMsg: 'Enable Mic, then sustain a relaxed hum on a slow exhale',
    warmupSpectrumMsg: 'Filling 341 ms raw analysis window...',
    traceCaption: hz => `Pitch deviation vs ${hz} Hz target, cents (+/-${LOCK_CENTS}c lock corridor)`,
    traceLeftLabel: '-20 s',
    traceGatedMsg: 'Reference cue playing through speakers; mic gated until decay finishes',
    micOnLabel: 'Disable Mic',
    micOffLabel: 'Enable Mic',
    freezeLabel: 'Freeze',
    resumeLabel: 'Unfreeze',
    pitchLabel: 'Fundamental (f0)',
    holdLabel: 'Lock Hold',
    steadinessLabel: 'Steadiness Score',
    smoothnessLabel: 'HNR & Pitch Clarity',
    wobbleLabel: 'Jitter / Shimmer',
    formantLabel: 'Formants F1 / F2',
    syncTitle: 'Cysarz Vocalization Sync',
    paganiBanner: 'Pagani Guard: Active vocalization alters LF/HF -- autonomic stress scoring suspended',
    speechBtnOn: 'Mode: Speech / Humming (Tagged)',
    speechBtnOff: 'Mode: Silent Rest',
    clippingBanner:
      'Acoustic clipping detected (>= 98% full scale) -- back off microphone to protect HNR, jitter, and shimmer accuracy.',
    cardiacSqiBanner: pct =>
      `Cardiac SQI gate active (${pct}% artifact burden or rejected epoch) -- Cysarz sync & hardware PR persistence paused.`,
    pacerTitle: 'Unified Breath Pacer Link',
    pacerStartLabel: 'Start 6.0 BPM (38/62)',
    pacerStopLabel: 'Stop Pacer',
    pacerOpenLabel: 'Open Pacer',
    exhalePrompt: 'Exhale phase -- sustain nasal hum',
    inhalePrompt: 'Inhale phase -- silent recovery',
    holdPrompt: 'Transitional hold',
    logTitle: 'Hum Session Log',
    logEmpty: `Each hum longer than ${HumTracker.MIN_HUM_SEC} s is logged automatically when you pause to breathe in.`,
    hardwarePrLabel: 'Hardware PRs',
    demoPrNote: 'Session memory only -- hardware PR persistence requires connected strap (non-sim)',
    mutedNotice: 'Master audio is muted -- unmute global audio in the top bar to play the reference hum.'
  }
};

const readHeadphonesPref = (): boolean => {
  try {
    return window.localStorage.getItem(HEADPHONES_KEY) === '1';
  } catch {
    return false;
  }
};

const loadSonicRecords = (): SonicPersonalRecords => {
  try {
    const raw = window.localStorage.getItem(SONIC_RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_SONIC_RECORDS };
    return sanitizeSonicRecords(JSON.parse(raw));
  } catch {
    return { ...EMPTY_SONIC_RECORDS };
  }
};

const persistSonicRecords = (rec: SonicPersonalRecords): void => {
  try {
    window.localStorage.setItem(SONIC_RECORDS_STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // storage unavailable
  }
};

/**
 * Create an input-only Web Audio context for microphone analysis.
 * Deliberately NOT routed through `createAudioContext()` (which hooks global output
 * speaker mute onto `ctx.resume`) because mic capture never connects to `ctx.destination`
 * and must still analyze your voice when speakers are muted.
 */
const createMicInputContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
};

const downloadTextFile = (content: string, filename: string, mime = 'text/csv;charset=utf-8;') => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};

const fmtCents = (c: number) => `${c >= 0 ? '+' : ''}${Math.round(c)}c`;

const parseBridgePhase = (label: string | undefined): BreathPhase | null => {
  if (!label) return null;
  const u = label.toUpperCase();
  if (u.includes('EXHALE')) return 'Exhale';
  if (u.includes('INHALE')) return 'Inhale';
  if (u.includes('EMPTY')) return 'Hold (Empty)';
  if (u.includes('HOLD')) return 'Hold (Full)';
  return null;
};

export const SonicMirrorModule: React.FC<SonicMirrorModuleProps> = ({
  id,
  index,
  diagnostics,
  onAnalysis,
  isConnected,
  isSimulating,
  epochRejected,
  artifactRate,
  chestRespBpm,
  pacerState,
  breathConfig,
  isPacerRunning,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  theme,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;
  const isIntuitive = globalLens === 'INTUITIVE';
  const lens: 'INTUITIVE' | 'CLASSICAL' = isIntuitive ? 'INTUITIVE' : 'CLASSICAL';
  const copy = LENS_COPY[lens];

  const breathSnap = useDockedBreathSnapshot();

  // ---- Lifecycle & async safety refs ----
  const mountedRef = useRef(true);
  const isPoweredRef = useRef(isPowered);
  isPoweredRef.current = isPowered;
  const isHiddenRef = useRef(isHidden);
  isHiddenRef.current = isHidden;
  const micReqIdRef = useRef(0);
  const micPausedByHideRef = useRef(false);
  const micStartedAtRef = useRef(0);

  // ---- Microphone analysis refs ----
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timeBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const freqBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const analysisTimerRef = useRef<number | null>(null);
  const trackerRef = useRef(new HumTracker());

  /** Smoothed spectrum (dBFS) and peak-normalised LPC envelope (dB) on the log grid. */
  const specDbRef = useRef(new Float32Array(ENVELOPE_POINTS).fill(-120));
  const envDbRef = useRef(new Float32Array(ENVELOPE_POINTS).fill(-60));
  const envValidRef = useRef(false);
  const traceRef = useRef<PitchTraceSample[]>([]);
  const liveRef = useRef({
    ...IDLE_DISPLAY,
    holdStart: 0,
    lastVoicedAt: 0,
    lastDisplay: 0,
    lastEmit: 0,
    lastEmitted: SONIC_ZERO_VOICE,
    tick: 0
  });
  const onAnalysisRef = useRef(onAnalysis);
  onAnalysisRef.current = onAnalysis;

  // ---- UI state ----
  const [isMicActive, setIsMicActive] = useState(false);
  const [isRequestingMic, setIsRequestingMic] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);
  const [targetHz, setTargetHz] = useState<number>(136.1);
  const [isHumPlaying, setIsHumPlaying] = useState<boolean>(() => sonicHumAudio.isActive());
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [headphones, setHeadphones] = useState<boolean>(readHeadphonesPref);
  const [isFrozen, setIsFrozen] = useState(false);
  const frozenAtRef = useRef<number | null>(null);
  const frozenRef = useRef(isFrozen);
  frozenRef.current = isFrozen;

  const [display, setDisplay] = useState<LiveDisplay>(IDLE_DISPLAY);
  const [hums, setHums] = useState<HumRecord[]>([]);
  const [records, setRecords] = useState<SonicPersonalRecords>(() => loadSonicRecords());
  const [speechTagActive, setSpeechTagActive] = useState<boolean>(() => loadContextTags().speechActive);

  // Canvas interactive hover refs (zero React churn at 60 fps)
  const specHoverXRef = useRef<number | null>(null);
  const traceHoverXRef = useRef<number | null>(null);
  const [hoverTick, setHoverTick] = useState(0);

  const targetRef = useRef(targetHz);
  targetRef.current = targetHz;
  const headphonesRef = useRef(headphones);
  headphonesRef.current = headphones;
  const recordsRef = useRef(records);
  recordsRef.current = records;

  // ---- Unified SQI, provenance & hardware-only persistence gating ----
  const sqi = useMemo(
    () =>
      evaluateSonicSqi({
        micActive: isMicActive,
        micWarmingUp: display.micWarmingUp,
        gated: display.gated,
        clipping: display.clipping,
        voiced: isMicActive && display.f0 > 0,
        clarity: display.clarity,
        epochRejected,
        artifactRate,
        isConnected,
        isSimulating,
        diagnostics
      }),
    [
      isMicActive,
      display.micWarmingUp,
      display.gated,
      display.clipping,
      display.f0,
      display.clarity,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      diagnostics
    ]
  );

  const sqiRef = useRef(sqi);
  sqiRef.current = sqi;

  // ---- Unified Breath Pacer state (zero duplicate internal pacer) ----
  const pacerActive = Boolean(isPacerRunning ?? breathSnap?.isRunning);
  const pacerPhase: BreathPhase | null = pacerActive
    ? pacerState?.phase ?? parseBridgePhase(breathSnap?.phaseLabel)
    : null;
  const pacerProgress = pacerActive ? pacerState?.progress ?? breathSnap?.progress ?? 0 : 0;
  const pacerRateBpm = useMemo(() => {
    if (breathConfig) {
      const cycle =
        (breathConfig.inhale || 0) +
        (breathConfig.holdIn || 0) +
        (breathConfig.exhale || 0) +
        (breathConfig.holdOut || 0);
      if (cycle > 1) return 60 / cycle;
    }
    if (breathSnap?.rateBpm && Number.isFinite(breathSnap.rateBpm)) return breathSnap.rateBpm;
    const chest = chestRespBpm ?? diagnostics?.mechRespRate;
    return chest && Number.isFinite(chest) && chest > 2 ? chest : null;
  }, [breathConfig, breathSnap?.rateBpm, chestRespBpm, diagnostics?.mechRespRate]);
  const isExhalePaced = pacerActive && pacerPhase === 'Exhale';
  const isExhalePacedRef = useRef(isExhalePaced);
  isExhalePacedRef.current = isExhalePaced;

  const canControlPacer = Boolean(
    onSetPacerRate || onStopPacer || breathSnap?.onSetRateBpm || breathSnap?.onToggleRun
  );

  const handleToggleExhalePacer = useCallback(() => {
    if (pacerActive) {
      if (onStopPacer) onStopPacer();
      else breathSessionBridge.getSnapshot()?.onToggleRun?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(HUM_PACER_RATE_BPM, true, HUM_PACER_INHALE_FRAC);
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.onSetRateBpm) {
      snap.onSetRateBpm(HUM_PACER_RATE_BPM, true, HUM_PACER_INHALE_FRAC);
    } else if (snap?.onToggleRun) {
      snap.onToggleRun();
    }
  }, [pacerActive, onSetPacerRate, onStopPacer]);

  // Persist headphones routing preference (safe UI audio-routing setting, not biometric PR)
  useEffect(() => {
    try {
      window.localStorage.setItem(HEADPHONES_KEY, headphones ? '1' : '0');
    } catch {
      // storage unavailable
    }
  }, [headphones]);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => {
      audioNoticeTimerRef.current = null;
      setAudioNotice(null);
    }, 4500);
  }, []);

  // Subscribe to native reference hum audio engine + master mute (zero UI desync)
  useEffect(() => {
    const unsubAudio = sonicHumAudio.subscribe(snap => {
      setIsHumPlaying(snap.active);
    });
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setMasterMuted(muted);
    });
    return () => {
      unsubAudio();
      unsubMute();
    };
  }, []);

  // Glide an active reference hum to a new target frequency
  useEffect(() => {
    if (isHumPlaying) {
      sonicHumAudio.setFrequency(targetHz);
    }
  }, [targetHz, isHumPlaying]);

  // Switching to headphones mid-cue promotes the short cue to a continuous drone
  useEffect(() => {
    if (headphones && sonicHumAudio.isActive()) {
      sonicHumAudio.promoteToContinuous();
    }
  }, [headphones]);

  const stopHumDrone = useCallback(() => {
    sonicHumAudio.stop({ keepGateTail: true });
  }, []);

  const toggleHum = useCallback(() => {
    if (sonicHumAudio.isActive()) {
      sonicHumAudio.stop({ keepGateTail: true });
      return;
    }
    // Speaker + mic active -> short cue so mic doesn't capture speaker bleed; otherwise continuous drone
    const asCue = !headphonesRef.current && Boolean(analyserRef.current);
    const started = sonicHumAudio.start(targetRef.current, { asCue });
    if (!started) {
      flashAudioNotice(copy.mutedNotice);
    }
  }, [copy.mutedNotice, flashAudioNotice]);

  // Pagani speech/humming confound tag: persist to localStorage ONLY on real connected hardware (non-sim)
  const toggleSpeechGuard = useCallback(() => {
    setSpeechTagActive(prev => {
      const next = !prev;
      if (sqiRef.current.effectiveIsConnected && !sqiRef.current.effectiveIsSimulating) {
        const current = loadContextTags();
        saveContextTags({ ...current, speechActive: next });
      }
      return next;
    });
  }, []);

  // ------------------------------------------------------------------
  // Canvas fluid caches & clean reset helper
  // ------------------------------------------------------------------
  const specFluidRef = useRef({
    spec: new SpectrumFluid({ omega: 9 }),
    env: new SpectrumFluid({ omega: 6.2 }),
    axisW: -1,
    axisPadL: -1,
    xs: new Float32Array(ENVELOPE_POINTS),
    ys: new Float32Array(ENVELOPE_POINTS),
    f0: 0,
    f1: 0,
    f2: 0
  });

  const traceFluidRef = useRef({
    liveCents: 0,
    liveCentsPrimed: false,
    lockGlow: 0
  });

  const resetAcousticCaches = useCallback(() => {
    traceRef.current = [];
    envValidRef.current = false;
    specDbRef.current.fill(-120);
    envDbRef.current.fill(-60);
    const sf = specFluidRef.current;
    sf.spec.reset();
    sf.env.reset();
    sf.f0 = 0;
    sf.f1 = 0;
    sf.f2 = 0;
    const tf = traceFluidRef.current;
    tf.liveCents = 0;
    tf.liveCentsPrimed = false;
    tf.lockGlow = 0;
    Object.assign(liveRef.current, IDLE_DISPLAY, { holdStart: 0, lastVoicedAt: 0 });
    setDisplay(IDLE_DISPLAY);
  }, []);

  // ------------------------------------------------------------------
  // Microphone + analysis loop
  // ------------------------------------------------------------------
  const emitVoice = useCallback((m: VoiceMetrics) => {
    liveRef.current.lastEmitted = m;
    onAnalysisRef.current?.(m);
  }, []);

  const commitHardwareRecords = useCallback((hum: HumRecord | null, holdLockSec: number) => {
    const canPersist = sqiRef.current.canPersistHardware;
    const merged = mergeSonicRecords(recordsRef.current, hum, holdLockSec, canPersist);
    if (merged.updated) {
      recordsRef.current = merged.next;
      setRecords(merged.next);
      persistSonicRecords(merged.next);
    }
  }, []);

  const finishHum = useCallback(
    (rec: HumRecord | null) => {
      if (!rec) return;
      setHums(prev => [rec, ...prev].slice(0, 20));
      commitHardwareRecords(rec, 0);
    },
    [commitHardwareRecords]
  );

  const stopMic = useCallback(() => {
    micReqIdRef.current++;
    micPausedByHideRef.current = false;
    if (analysisTimerRef.current !== null) {
      window.clearInterval(analysisTimerRef.current);
      analysisTimerRef.current = null;
    }
    finishHum(trackerRef.current.flush(performance.now()));
    trackerRef.current.reset();
    audioArbiter.clearSoundscapeDuck('sonic-mic');
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    timeBufRef.current = null;
    freqBufRef.current = null;
    setIsFrozen(false);
    frozenAtRef.current = null;
    resetAcousticCaches();
    const last = liveRef.current.lastEmitted;
    if (last.hnr !== 0 || last.formantTuning !== 0 || (last.f0Hz ?? 0) !== 0) {
      emitVoice(SONIC_ZERO_VOICE);
    }
  }, [emitVoice, finishHum, resetAcousticCaches]);

  const runAnalysis = useCallback(() => {
    if (isHiddenRef.current || !isPoweredRef.current) return;
    if (frozenRef.current) return;

    const analyser = analyserRef.current;
    const timeBuf = timeBufRef.current;
    const freqBuf = freqBufRef.current;
    const actx = audioCtxRef.current;
    if (!analyser || !timeBuf || !freqBuf || !actx || actx.state !== 'running') return;

    const sr = actx.sampleRate;
    const now = performance.now();
    const live = liveRef.current;
    const target = targetRef.current;
    live.tick++;

    // Explicit 350 ms ring-buffer fill warmup so initial zero-padded frames never distort metrics
    const micWarmingUp = now - micStartedAtRef.current < SONIC_MIC_WARMUP_MS;
    if (micWarmingUp) {
      live.micWarmingUp = true;
      if (now - live.lastDisplay >= SONIC_DISPLAY_MS) {
        live.lastDisplay = now;
        setDisplay(prev => (prev.micWarmingUp ? prev : { ...IDLE_DISPLAY, micWarmingUp: true }));
      }
      return;
    }
    live.micWarmingUp = false;

    analyser.getFloatTimeDomainData(timeBuf);
    const gated = !headphonesRef.current && now < sonicHumAudio.getGateUntilMs();

    // Latest 4096 samples (~85 ms) for crisp YIN pitch & LPC formants;
    // >= 200 ms continuous wider-band window for glottal jitter/shimmer/HNR.
    const yinWin = timeBuf.length > 4096 ? timeBuf.subarray(timeBuf.length - 4096) : timeBuf;
    const pertLen = Math.min(timeBuf.length, Math.max(4096, Math.round(sr * 0.22)));
    const pertWin = timeBuf.length > pertLen ? timeBuf.subarray(timeBuf.length - pertLen) : timeBuf;

    const fq = assessAcousticFrameQuality(yinWin);
    live.rmsDbfs = fq.rmsDbfs;
    live.clipping = !gated && fq.clipping;

    const frame = gated
      ? { f0: 0, clarity: 0, rms: 0, voiced: false }
      : detectPitchYin(yinWin, sr);
    const pert = frame.voiced && !live.clipping ? measurePerturbation(pertWin, sr, frame.f0) : null;
    const { f0, finished } = trackerRef.current.push(now, frame, pert, target);
    if (frame.voiced && f0 >= 75 && f0 <= 360 && !live.clipping) {
      moduleAudioFocus.setDetectedVoicePitchHz(f0);
    }
    if (!live.clipping) finishHum(finished);

    const cents = f0 > 0 ? centsBetween(f0, target) : null;
    const trace = traceRef.current;
    trace.push({ t: now, c: cents ?? Number.NaN });
    while (trace.length && now - trace[0].t > SONIC_TRACE_WINDOW_MS) trace.shift();

    if (cents !== null && Math.abs(cents) <= LOCK_CENTS && !live.clipping) {
      if (!live.holdStart) live.holdStart = now;
    } else {
      if (live.holdStart > 0) {
        const endedHoldSec = (now - live.holdStart) / 1000;
        if (endedHoldSec >= SONIC_LOCK_HOLD_MS / 1000) {
          commitHardwareRecords(null, endedHoldSec);
        }
      }
      live.holdStart = 0;
    }

    // Smooth perturbation EMAs & clear cleanly across silences (> 600 ms unvoiced)
    if (frame.voiced) {
      live.lastVoicedAt = now;
      if (pert && pert.cycles >= 3 && !live.clipping) {
        const a = 0.2;
        live.jitter = live.pertReady ? live.jitter + a * (pert.jitter - live.jitter) : pert.jitter;
        live.shimmer = live.pertReady
          ? live.shimmer + a * (pert.shimmer - live.shimmer)
          : pert.shimmer;
        live.hnr = live.pertReady ? live.hnr + a * (pert.hnr - live.hnr) : pert.hnr;
        live.pertReady = true;
      }
      live.clarity = live.clarity + 0.2 * (frame.clarity - live.clarity);
    } else if (live.lastVoicedAt > 0 && now - live.lastVoicedAt > SONIC_SILENCE_RESET_MS) {
      live.jitter = 0;
      live.shimmer = 0;
      live.hnr = 0;
      live.pertReady = false;
      live.clarity = 0;
      live.f1 = 0;
      live.f2 = 0;
      live.formantReady = false;
      envValidRef.current = false;
    } else {
      live.clarity = live.clarity * 0.8;
    }

    // Smoothed magnitude spectrum on the shared log grid (pure DSP helper)
    analyser.getFloatFrequencyData(freqBuf);
    const binHz = sr / analyser.fftSize;
    resampleLogSpectrumDb(freqBuf, binHz, ENVELOPE_FREQS, specDbRef.current, 0.14);

    // LPC vocal-tract formants (~6.6 Hz on voiced non-clipped frames)
    if (frame.voiced && !live.clipping && live.tick % 3 === 0) {
      const fm = estimateFormants(yinWin, sr);
      if (fm) {
        const valid = blendNormalizedEnvelopeDb(
          fm.envelopeDb,
          envDbRef.current,
          envValidRef.current,
          0.2
        );
        if (valid) envValidRef.current = true;
        if (fm.f1 > 0) {
          live.f1 = live.formantReady && live.f1 > 0 ? live.f1 + 0.25 * (fm.f1 - live.f1) : fm.f1;
          live.formantReady = true;
        }
        if (fm.f2 > 0) {
          live.f2 = live.f2 > 0 ? live.f2 + 0.25 * (fm.f2 - live.f2) : fm.f2;
        }
      }
    }

    live.f0 = f0;
    live.cents = cents;
    live.gated = gated;
    live.holdSec = live.holdStart ? (now - live.holdStart) / 1000 : 0;
    live.locked = live.holdStart > 0 && now - live.holdStart >= SONIC_LOCK_HOLD_MS;
    live.humSec = trackerRef.current.activeHumSec;

    if (now - live.lastDisplay >= SONIC_DISPLAY_MS) {
      live.lastDisplay = now;
      const liveSteadiness = computeRecentSteadiness(trace, now, live.pertReady ? live.jitter : 0);
      const vagalBandPct = computeVagalBandEnergyRatio(specDbRef.current, ENVELOPE_FREQS);
      live.liveSteadiness = liveSteadiness;
      live.vagalBandPct = vagalBandPct;
      if (live.locked) {
        commitHardwareRecords(null, live.holdSec);
      }
      setDisplay({
        f0: live.f0,
        cents: live.cents,
        clarity: live.clarity,
        jitter: live.jitter,
        shimmer: live.shimmer,
        hnr: live.hnr,
        pertReady: live.pertReady,
        f1: live.f1,
        f2: live.f2,
        formantReady: live.formantReady,
        holdSec: live.holdSec,
        locked: live.locked,
        humSec: live.humSec,
        liveSteadiness,
        vagalBandPct,
        rmsDbfs: live.rmsDbfs,
        clipping: live.clipping,
        micWarmingUp: false,
        gated: live.gated
      });
    }

    // Feed global bio engine at most 1 Hz and only on meaningful change
    if (now - live.lastEmit >= SONIC_EMIT_MS) {
      live.lastEmit = now;
      const { next, changed } = buildVoiceEmission(live.lastEmitted, {
        f0: live.f0,
        clarity: live.clarity,
        jitter: live.jitter,
        shimmer: live.shimmer,
        hnr: live.hnr,
        pertReady: live.pertReady
      });
      if (changed) emitVoice(next);
    }
  }, [commitHardwareRecords, emitVoice, finishHum]);

  const toggleMic = async () => {
    setMicError(null);
    if (isRequestingMic) return;
    if (isMicActive) {
      stopMic();
      setIsMicActive(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone API unavailable in this browser context.');
      return;
    }

    const reqId = ++micReqIdRef.current;
    setIsRequestingMic(true);
    try {
      // Raw capture: browser voice processing distorts HNR, jitter and shimmer
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1
        }
      });

      // Guard against unmount, power-off, hide, or concurrent stop while permission prompt was open
      if (
        !mountedRef.current ||
        !isPoweredRef.current ||
        isHiddenRef.current ||
        micReqIdRef.current !== reqId
      ) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }

      const ctx = createMicInputContext();
      if (!ctx) {
        stream.getTracks().forEach(t => t.stop());
        throw new Error('no audio context');
      }

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      // 16384 samples (~341 ms at 48 kHz) ensures >= 200 ms continuous perturbation window
      analyser.fftSize = 16384;
      analyser.smoothingTimeConstant = 0.85;
      src.connect(analyser);

      analyserRef.current = analyser;
      timeBufRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      freqBufRef.current = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4));
      trackerRef.current.reset();
      resetAcousticCaches();
      micStartedAtRef.current = performance.now();
      micPausedByHideRef.current = false;
      setDisplay({ ...IDLE_DISPLAY, micWarmingUp: true });
      analysisTimerRef.current = window.setInterval(runAnalysis, SONIC_ANALYSIS_MS);
      setIsMicActive(true);
      audioArbiter.setSoundscapeDuck('sonic-mic', 0.08);

      // A continuous speaker drone would bleed into the mic: convert to a brief cue
      if (sonicHumAudio.isActive() && !headphonesRef.current) {
        sonicHumAudio.convertToShortCue(1500);
      }
    } catch {
      if (mountedRef.current && micReqIdRef.current === reqId) {
        streamRef.current?.getTracks().forEach(t => t.stop());
        streamRef.current = null;
        setMicError('Microphone access denied or unavailable.');
      }
    } finally {
      if (mountedRef.current) setIsRequestingMic(false);
    }
  };

  // Lifecycle: Pause mic analysis, tracks, audio, and reset transient buffers cleanly on isHidden || !isPowered
  useEffect(() => {
    if (!isPowered) {
      sonicHumAudio.stop({ keepGateTail: false });
      if (analyserRef.current || streamRef.current || isMicActive) {
        stopMic();
        setIsMicActive(false);
      }
      return;
    }

    if (isHidden) {
      // Stop native audio immediately when hidden (minimized & not in Focus Theater)
      sonicHumAudio.stop({ keepGateTail: false });
      // Pause microphone analysis interval, disable tracks, and suspend input AudioContext
      if (analysisTimerRef.current !== null) {
        window.clearInterval(analysisTimerRef.current);
        analysisTimerRef.current = null;
      }
      if (streamRef.current && audioCtxRef.current) {
        finishHum(trackerRef.current.flush(performance.now()));
        trackerRef.current.reset();
        streamRef.current.getAudioTracks().forEach(t => {
          t.enabled = false;
        });
        if (audioCtxRef.current.state === 'running') {
          audioCtxRef.current.suspend().catch(() => {});
        }
        resetAcousticCaches();
        const last = liveRef.current.lastEmitted;
        if (last.hnr !== 0 || last.formantTuning !== 0 || (last.f0Hz ?? 0) !== 0) {
          emitVoice(SONIC_ZERO_VOICE);
        }
        micPausedByHideRef.current = true;
      }
      return;
    }

    // Returning to visible view (including Focus Theater): seamlessly resume paused mic capture
    if (!isHidden && isPowered && micPausedByHideRef.current) {
      micPausedByHideRef.current = false;
      const stream = streamRef.current;
      const actx = audioCtxRef.current;
      const hasLiveTrack = Boolean(stream?.getAudioTracks().some(t => t.readyState === 'live'));
      if (stream && actx && actx.state !== 'closed' && hasLiveTrack) {
        stream.getAudioTracks().forEach(t => {
          t.enabled = true;
        });
        if (actx.state === 'suspended') {
          actx.resume().catch(() => {});
        }
        trackerRef.current.reset();
        resetAcousticCaches();
        micStartedAtRef.current = performance.now();
        setDisplay({ ...IDLE_DISPLAY, micWarmingUp: true });
        if (analysisTimerRef.current === null) {
          analysisTimerRef.current = window.setInterval(runAnalysis, SONIC_ANALYSIS_MS);
        }
      } else {
        stopMic();
        setIsMicActive(false);
      }
    }
  }, [isHidden, isPowered, isMicActive, emitVoice, finishHum, resetAcousticCaches, runAnalysis, stopMic]);

  // Unmount cleanup
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = null;
      }
      stopMic();
      sonicHumAudio.stop({ keepGateTail: false });
    };
  }, [stopMic]);

  // Reset hold lock timer when target frequency changes
  useEffect(() => {
    liveRef.current.holdStart = 0;
  }, [targetHz]);

  const handleToggleFreeze = useCallback(() => {
    setIsFrozen(prev => {
      const next = !prev;
      frozenAtRef.current = next ? performance.now() : null;
      return next;
    });
  }, []);

  const handleExportCsv = useCallback(() => {
    if (hums.length === 0) return;
    const csv = buildHumCsvExport(hums, {
      targetHz,
      hardwareConnected: sqi.effectiveIsConnected,
      simulating: sqi.effectiveIsSimulating
    });
    downloadTextFile(csv, `sonic-mirror-hums-${Math.round(targetHz)}hz.csv`);
  }, [hums, targetHz, sqi.effectiveIsConnected, sqi.effectiveIsSimulating]);

  // ------------------------------------------------------------------
  // Dark + Light high-contrast canvas palette
  // ------------------------------------------------------------------
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.11)',
            gridStrong: 'rgba(148,163,184,0.22)',
            muted: '#64748b',
            label: '#94a3b8',
            vagalFill: 'rgba(45, 212, 191, 0.10)',
            vagalText: '#2dd4bf',
            targetActive: '#fbbf24',
            targetIdle: 'rgba(245, 158, 11, 0.65)',
            specFillTop: 'rgba(52, 211, 153, 0.30)',
            specFillBot: 'rgba(16, 185, 129, 0.03)',
            specStroke: 'rgba(52, 211, 153, 0.78)',
            envStroke: 'rgba(196, 181, 253, 0.90)',
            envText: '#c4b5fd',
            lock: '#10b981',
            lockBand: 'rgba(16, 185, 129, 0.13)',
            lockGlow: 'rgba(16, 185, 129, 0.30)',
            pitch: '#2dd4bf',
            clip: '#fb7185',
            exhaleTint: 'rgba(16, 185, 129, 0.07)',
            probeBg: 'rgba(15, 23, 42, 0.94)',
            probeBorder: 'rgba(148, 163, 184, 0.35)',
            probeText: '#e2e8f0'
          }
        : {
            grid: 'rgba(15,23,42,0.09)',
            gridStrong: 'rgba(15,23,42,0.20)',
            muted: '#64748b',
            label: '#475569',
            vagalFill: 'rgba(13, 148, 136, 0.10)',
            vagalText: '#0f766e',
            targetActive: '#b45309',
            targetIdle: 'rgba(180, 83, 9, 0.68)',
            specFillTop: 'rgba(5, 150, 105, 0.24)',
            specFillBot: 'rgba(5, 150, 105, 0.02)',
            specStroke: 'rgba(5, 150, 105, 0.80)',
            envStroke: 'rgba(109, 40, 217, 0.85)',
            envText: '#6d28d9',
            lock: '#059669',
            lockBand: 'rgba(5, 150, 105, 0.12)',
            lockGlow: 'rgba(5, 150, 105, 0.25)',
            pitch: '#0d9488',
            clip: '#e11d48',
            exhaleTint: 'rgba(5, 150, 105, 0.07)',
            probeBg: 'rgba(255, 255, 255, 0.96)',
            probeBorder: 'rgba(15, 23, 42, 0.22)',
            probeText: '#0f172a'
          },
    [isDarkMode]
  );

  // ------------------------------------------------------------------
  // 60 fps Superfluid Drawing Callbacks
  // ------------------------------------------------------------------
  const drawRef = useRef({
    isMicActive,
    isDarkMode,
    targetHz,
    isHumPlaying,
    isIntuitive,
    isFrozen,
    copy,
    pal
  });
  drawRef.current = {
    isMicActive,
    isDarkMode,
    targetHz,
    isHumPlaying,
    isIntuitive,
    isFrozen,
    copy,
    pal
  };

  const drawSpectrum = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      isMicActive: active,
      targetHz: tgt,
      isHumPlaying: humOn,
      isIntuitive: intu,
      isFrozen: frozen,
      copy: cpy,
      pal: p
    } = drawRef.current;
    const live = liveRef.current;
    const sf = specFluidRef.current;

    ctx.clearRect(0, 0, width, height);
    const padL = 8;
    const padR = 8;
    const padT = 20;
    const padB = 18;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);

    // Cache log-frequency X grid outside the 60 fps draw loop (recompute only on width change)
    if (sf.axisW !== plotW || sf.axisPadL !== padL) {
      buildLogFreqAxis(ENVELOPE_FREQS, padL, plotW, sf.xs);
      sf.axisW = plotW;
      sf.axisPadL = padL;
    }

    // Vagal hum resonance corridor (100-150 Hz)
    const x100 = plotXOfHz(SONIC_VAGAL_BAND_MIN_HZ, padL, plotW);
    const x150 = plotXOfHz(SONIC_VAGAL_BAND_MAX_HZ, padL, plotW);
    ctx.fillStyle = p.vagalFill;
    ctx.fillRect(x100, padT, x150 - x100, plotH);

    // Top labels with collision guard for narrow mobile cards
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const rightTxt = cpy.targetLabel(tgt);
    const rightW = ctx.measureText(rightTxt).width;
    const leftTxt = cpy.vagalZoneLabel;
    const leftW = ctx.measureText(leftTxt).width;
    if (x100 + 2 + leftW + 10 < width - padR - rightW) {
      ctx.fillStyle = p.vagalText;
      ctx.textAlign = 'left';
      ctx.fillText(leftTxt, x100 + 2, padT - 6);
    }

    // Vertical log-frequency gridlines
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = p.label;
    ctx.textAlign = 'left';
    for (const hz of [100, 200, 500, 1000, 2000, 4000]) {
      const x = plotXOfHz(hz, padL, plotW);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      const t = hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
      ctx.fillText(t, Math.min(width - 24, x + 2), height - 5);
    }

    // Target frequency marker
    const xT = plotXOfHz(tgt, padL, plotW);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = humOn ? p.targetActive : p.targetIdle;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xT, padT);
    ctx.lineTo(xT, padT + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = p.targetActive;
    ctx.textAlign = 'right';
    ctx.fillText(rightTxt, width - padR, padT - 6);
    ctx.textAlign = 'left';

    if (!active) {
      sf.spec.reset();
      sf.env.reset();
      sf.f0 = 0;
      sf.f1 = 0;
      sf.f2 = 0;
      ctx.fillStyle = p.muted;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(cpy.idleSpectrumMsg, width / 2, padT + plotH / 2, Math.max(40, width - 24));
      ctx.textAlign = 'left';
      return;
    }

    if (live.micWarmingUp) {
      ctx.fillStyle = p.vagalText;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(cpy.warmupSpectrumMsg, width / 2, padT + plotH / 2);
      ctx.textAlign = 'left';
      return;
    }

    // Superfluid critically damped spring step (freeze holds curves stationary)
    const stepDt = frozen ? 0 : dt;
    const xs = sf.xs;
    const ys = sf.ys;
    if (!sf.spec.ready) {
      sf.spec.snap(ENVELOPE_FREQS, specDbRef.current);
    } else if (!frozen) {
      sf.spec.step(ENVELOPE_FREQS, specDbRef.current, stepDt);
    }
    const spec = sf.spec.values;
    const yOfDb = (db: number) =>
      padT + plotH * (1 - Math.max(0, Math.min(1, (db + 110) / 90)));

    for (let i = 0; i < ENVELOPE_POINTS; i++) ys[i] = yOfDb(spec[i]);

    // Soft vertical gradient fill under smoothed Superfluid vocal spectrum
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, p.specFillTop);
    grad.addColorStop(1, p.specFillBot);

    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH);
    traceMonotoneSpline(ctx, xs, ys, ENVELOPE_POINTS, true);
    ctx.lineTo(padL + plotW, padT + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp hairline top edge along monotone spline
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, ENVELOPE_POINTS);
    ctx.strokeStyle = live.clipping ? p.clip : p.specStroke;
    ctx.lineWidth = 1.35;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // LPC vocal-tract formant envelope (peak-normalised, 40 dB range)
    if (envValidRef.current) {
      if (!sf.env.ready) {
        sf.env.snap(ENVELOPE_FREQS, envDbRef.current);
      } else if (!frozen) {
        sf.env.step(ENVELOPE_FREQS, envDbRef.current, stepDt);
      }
      const env = sf.env.values;
      for (let i = 0; i < ENVELOPE_POINTS; i++) {
        ys[i] =
          padT +
          plotH * 0.08 +
          plotH * 0.88 * Math.min(1, Math.max(0, -env[i] / 40));
      }
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, ENVELOPE_POINTS);
      ctx.strokeStyle = p.envStroke;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.stroke();

      if (!frozen) {
        sf.f1 = live.f1 > 0 ? (sf.f1 > 0 ? glide(sf.f1, live.f1, 6, stepDt) : live.f1) : 0;
        sf.f2 = live.f2 > 0 ? (sf.f2 > 0 ? glide(sf.f2, live.f2, 6, stepDt) : live.f2) : 0;
      }

      ctx.fillStyle = p.envText;
      ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      let lastLabelRight = -Infinity;
      for (const [name, f] of [
        ['F1', sf.f1],
        ['F2', sf.f2]
      ] as const) {
        if (f > ENVELOPE_MIN_HZ && f < ENVELOPE_MAX_HZ) {
          const x = plotXOfHz(f, padL, plotW);
          ctx.fillRect(x - 0.75, padT + plotH - 10, 1.5, 10);
          if (!intu) {
            const lbl = `${name} ${Math.round(f)}`;
            const lw = ctx.measureText(lbl).width;
            const lx = Math.min(width - padR - lw, x + 3);
            if (lx > lastLabelRight + 4) {
              ctx.fillText(lbl, lx, padT + plotH - 2);
              lastLabelRight = lx + lw;
            }
          }
        }
      }
    }

    // f0 + harmonic comb ticks (smooth glide between pitch readings)
    if (!frozen) {
      sf.f0 = live.f0 > 0 ? (sf.f0 > 0 ? glide(sf.f0, live.f0, 10, stepDt) : live.f0) : 0;
    }
    if (sf.f0 > 0) {
      ctx.fillStyle = live.clipping ? p.clip : live.locked ? p.lock : p.pitch;
      for (let h = 1; h <= 8; h++) {
        const hz = sf.f0 * h;
        if (hz > ENVELOPE_MAX_HZ) break;
        const x = plotXOfHz(hz, padL, plotW);
        const len = h === 1 ? 15 : 6;
        ctx.globalAlpha = h === 1 ? 1 : 0.55;
        ctx.fillRect(x - (h === 1 ? 1 : 0.5), padT, h === 1 ? 2 : 1, len);
      }
      ctx.globalAlpha = 1;
    }

    // Interactive hover probe crosshair
    const hx = specHoverXRef.current;
    if (hx !== null && hx >= padL && hx <= padL + plotW && sf.spec.ready) {
      const hoverHz = hzAtPlotX(hx, padL, plotW);
      const hoverDb = sampleCurveAtHz(spec, hoverHz, ENVELOPE_FREQS);
      const hy = yOfDb(hoverDb);

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = p.gridStrong;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = p.pitch;
      ctx.beginPath();
      ctx.arc(hx, hy, 3, 0, Math.PI * 2);
      ctx.fill();

      const hMult = sf.f0 > 20 ? Math.round(hoverHz / sf.f0) : 0;
      const harmonicTag =
        hMult >= 1 && hMult <= 8 && sf.f0 > 20 && Math.abs(hoverHz - sf.f0 * hMult) / (sf.f0 * hMult) < 0.04
          ? hMult === 1
            ? ' · f0'
            : ` · ${hMult}f0`
          : '';
      const probeTxt = intu
        ? `${Math.round(hoverHz)} Hz`
        : `${hoverHz >= 1000 ? `${(hoverHz / 1000).toFixed(2)} kHz` : `${Math.round(hoverHz)} Hz`} · ${hoverDb.toFixed(0)} dBFS${harmonicTag}`;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(probeTxt).width + 10;
      const bx = hx + tw + 10 > width - padR ? Math.max(padL, hx - tw - 6) : hx + 6;
      const by = padT + 4;
      ctx.fillStyle = p.probeBg;
      ctx.strokeStyle = p.probeBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 18, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = p.probeText;
      ctx.fillText(probeTxt, bx + 5, by + 12.5);
    }
  }, []);

  const drawTrace = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      isMicActive: active,
      isIntuitive: intu,
      isFrozen: frozen,
      copy: cpy,
      pal: p
    } = drawRef.current;
    const live = liveRef.current;
    const tf = traceFluidRef.current;

    ctx.clearRect(0, 0, width, height);
    const padL = 38;
    const padR = 10;
    const padT = 10;
    const padB = 16;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const RANGE = 150;
    const yOf = (c: number) =>
      padT + plotH / 2 - (Math.max(-RANGE, Math.min(RANGE, c)) / RANGE) * (plotH / 2);

    // Subtle background tint when unified Breath Pacer is in EXHALE phase
    if (isExhalePacedRef.current) {
      ctx.fillStyle = p.exhaleTint;
      ctx.fillRect(padL, padT, plotW, plotH);
    }

    // +/-25c lock corridor band
    ctx.fillStyle = p.lockBand;
    ctx.fillRect(padL, yOf(LOCK_CENTS), plotW, yOf(-LOCK_CENTS) - yOf(LOCK_CENTS));

    // Horizontal reference gridlines
    ctx.strokeStyle = p.gridStrong;
    ctx.lineWidth = 1;
    ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = p.label;
    ctx.textAlign = 'right';
    for (const c of [100, 0, -100]) {
      const y = yOf(c);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      const lbl = intu
        ? c === 0
          ? 'on'
          : c > 0
            ? 'high'
            : 'low'
        : c === 0
          ? '0c'
          : fmtCents(c);
      ctx.fillText(lbl, padL - 5, y + 3);
    }

    ctx.textAlign = 'left';
    ctx.fillText(cpy.traceLeftLabel, padL, height - 3);
    ctx.textAlign = 'right';
    ctx.fillText(frozen ? 'frozen' : 'now', padL + plotW, height - 3);
    ctx.textAlign = 'left';

    if (!active) {
      tf.liveCentsPrimed = false;
      tf.lockGlow = 0;
      return;
    }

    const now = frozen && frozenAtRef.current !== null ? frozenAtRef.current : performance.now();
    const trace = traceRef.current;
    const segments = extractVoicedTraceSegments(
      trace,
      now,
      SONIC_TRACE_WINDOW_MS,
      padL,
      plotW,
      yOf
    );

    // 60 fps monotone cubic spline through each contiguous voiced segment
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let s = 0; s < segments.length; s++) {
      const seg = segments[s];
      ctx.strokeStyle = live.clipping
        ? p.clip
        : seg.inLockFraction >= 0.7 || live.locked
          ? p.lock
          : p.pitch;
      ctx.beginPath();
      if (seg.length === 1) {
        ctx.arc(seg.xs[0], seg.ys[0], 1.8, 0, Math.PI * 2);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fill();
      } else {
        traceMonotoneSpline(ctx, seg.xs, seg.ys, seg.length);
        ctx.stroke();
      }
    }

    // Smoothly glided live right-edge pitch bead with lock halo
    if (live.cents !== null && !live.micWarmingUp) {
      const stepDt = frozen ? 0 : dt;
      tf.liveCents = tf.liveCentsPrimed ? glide(tf.liveCents, live.cents, 16, stepDt) : live.cents;
      tf.liveCentsPrimed = true;
      tf.lockGlow = glide(tf.lockGlow, live.locked ? 1 : 0, 8, stepDt);

      const cx = padL + plotW;
      const cy = yOf(tf.liveCents);
      if (tf.lockGlow > 0.05) {
        ctx.fillStyle = p.lockGlow;
        ctx.beginPath();
        ctx.arc(cx, cy, 4 + tf.lockGlow * 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = live.clipping ? p.clip : live.locked ? p.lock : p.pitch;
      ctx.beginPath();
      ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (live.gated) {
      tf.liveCentsPrimed = false;
      ctx.fillStyle = p.targetActive;
      ctx.textAlign = 'center';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(cpy.traceGatedMsg, padL + plotW / 2, padT + 13);
      ctx.textAlign = 'left';
    } else {
      tf.liveCentsPrimed = false;
    }

    // Interactive hover probe on 20 s pitch stability trace
    const hx = traceHoverXRef.current;
    if (hx !== null && hx >= padL && hx <= padL + plotW && trace.length > 0) {
      const frac = (hx - padL) / plotW;
      const hoverT = now - (1 - frac) * SONIC_TRACE_WINDOW_MS;
      let nearest: PitchTraceSample | null = null;
      let bestDt = 220;
      for (let i = 0; i < trace.length; i++) {
        const s = trace[i];
        if (!Number.isFinite(s.c)) continue;
        const d = Math.abs(s.t - hoverT);
        if (d < bestDt) {
          bestDt = d;
          nearest = s;
        }
      }

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = p.gridStrong;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.restore();

      const ageSec = Math.max(0, (now - hoverT) / 1000);
      if (nearest) {
        const py = yOf(nearest.c);
        ctx.fillStyle = Math.abs(nearest.c) <= LOCK_CENTS ? p.lock : p.pitch;
        ctx.beginPath();
        ctx.arc(hx, py, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      const probeTxt = nearest
        ? intu
          ? `-${ageSec.toFixed(1)}s · ${Math.abs(nearest.c) <= LOCK_CENTS ? 'on note' : nearest.c > 0 ? 'high' : 'low'}`
          : `-${ageSec.toFixed(1)}s · ${fmtCents(nearest.c)}`
        : `-${ageSec.toFixed(1)}s · unvoiced`;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(probeTxt).width + 10;
      const bx = hx + tw + 10 > width - padR ? Math.max(padL, hx - tw - 6) : hx + 6;
      const by = padT + 2;
      ctx.fillStyle = p.probeBg;
      ctx.strokeStyle = p.probeBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 17, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = p.probeText;
      ctx.fillText(probeTxt, bx + 5, by + 12);
    }
  }, []);

  // Hover event handlers (trigger on-demand redraw only when frozen/paused)
  const handleSpecMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      specHoverXRef.current = e.clientX - rect.left;
      if (frozenRef.current || !isMicActive) setHoverTick(t => t + 1);
    },
    [isMicActive]
  );

  const handleSpecLeave = useCallback(() => {
    specHoverXRef.current = null;
    if (frozenRef.current || !isMicActive) setHoverTick(t => t + 1);
  }, [isMicActive]);

  const handleTraceMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      traceHoverXRef.current = e.clientX - rect.left;
      if (frozenRef.current || !isMicActive) setHoverTick(t => t + 1);
    },
    [isMicActive]
  );

  const handleTraceLeave = useCallback(() => {
    traceHoverXRef.current = null;
    if (frozenRef.current || !isMicActive) setHoverTick(t => t + 1);
  }, [isMicActive]);

  // ------------------------------------------------------------------
  // Derived telemetry & tri-lens text
  // ------------------------------------------------------------------
  const d = display;
  const voiced = isMicActive && !d.micWarmingUp && d.f0 > 0;
  const sessionStats = useMemo(() => summarizeHumSession(hums), [hums]);
  const lastHum = hums[0];
  const vowel = voiced && d.formantReady ? vowelHint(d.f1, d.f2) : '--';

  const pitchWord = (c: number | null) => {
    if (c === null) return 'no hum detected';
    if (Math.abs(c) <= LOCK_CENTS) return 'right on target';
    if (Math.abs(c) <= 100) return c > 0 ? 'a little high' : 'a little low';
    return c > 0 ? 'well above target' : 'well below target';
  };
  const smoothWord = (hnr: number) =>
    hnr >= 20 ? 'very smooth' : hnr >= 12 ? 'smooth' : hnr >= 7 ? 'a bit breathy' : 'breathy';

  const coachingCue = (() => {
    if (!isMicActive) {
      if (isIntuitive) {
        return `Turn on the mic, breathe in, then hum "mmm" gently on a long exhale. Tap Play Note first if you want to hear ${targetHz} Hz.`;
      }
      return `Enable Mic (raw capture, no AGC/denoise). Sustain "mm" on the exhale; f0 via YIN, local jitter/shimmer per glottal cycle, HNR by autocorrelation.`;
    }
    if (d.micWarmingUp) {
      return isIntuitive
        ? 'Warming up the microphone for a split second...'
        : 'Filling the 341 ms raw analysis window before computing pitch and perturbation.';
    }
    if (d.clipping) {
      return copy.clippingBanner;
    }
    if (d.gated) {
      return isIntuitive
        ? 'Listen to the reference note... hum it back softly as it fades.'
        : 'Reference cue playing through speakers; mic detection gated to prevent speaker bleed.';
    }
    if (!voiced) {
      return isIntuitive
        ? 'Ready when you are. Breathe in gently, then hum on a slow exhale.'
        : 'Unvoiced: waiting for a periodic signal (clarity >= 0.65, 70-500 Hz).';
    }
    if (isIntuitive) {
      const smoothPart = d.pertReady ? ` Your hum sounds ${smoothWord(d.hnr)}.` : '';
      return `${Math.round(d.f0)} Hz, ${pitchWord(d.cents)}.${smoothPart}${d.locked ? ` Holding steady for ${d.holdSec.toFixed(0)} s.` : ''}`;
    }
    const pertTxt = d.pertReady
      ? ` · jitter ${d.jitter.toFixed(2)}% · shimmer ${d.shimmer.toFixed(1)}% · HNR ${d.hnr.toFixed(1)} dB`
      : ' · sampling glottal cycles...';
    return `f0 ${d.f0.toFixed(1)} Hz (${d.cents !== null ? fmtCents(d.cents) : '--'})${pertTxt}.`;
  })();

  const headerValue = d.micWarmingUp
    ? isIntuitive
      ? 'Starting'
      : 'Warmup'
    : d.clipping
      ? 'Clipping'
      : voiced
        ? `${Math.round(d.f0)} Hz`
        : isMicActive
          ? 'Listening'
          : isHumPlaying
            ? `${targetHz} Hz`
            : isIntuitive
              ? 'Mic off'
              : 'Mic Idle';

  const headerAccent = d.clipping
    ? '#fb7185'
    : d.locked
      ? '#10b981'
      : voiced
        ? '#2dd4bf'
        : isHumPlaying
          ? '#f59e0b'
          : '#94a3b8';

  const humButtonLabel = isIntuitive
    ? isHumPlaying
      ? 'Stop note'
      : `Play note (${targetHz} Hz)`
    : isHumPlaying
      ? 'Stop Ref Hum'
      : headphones || !isMicActive
        ? `Ref Hum ${targetHz} Hz`
        : `Cue ${targetHz} Hz`;

  // Cysarz vocalization sync display with explicit provenance & SQI guard
  const cysarzSyncDisplay = (() => {
    if (!isMicActive || !voiced) {
      return isIntuitive ? '-- (hum to measure)' : '-- (mic silent/off)';
    }
    if (sqi.cardiacSqiBlocked) {
      return isIntuitive ? 'Paused (noisy heart signal)' : 'Paused (cardiac SQI gate)';
    }
    if (!sqi.effectiveIsConnected && !sqi.effectiveIsSimulating) {
      return isIntuitive ? 'Mic only (no heart strap)' : 'Mic only (no HR strap)';
    }
    if (!diagnostics?.cardioPulmonary?.ready) {
      return isIntuitive ? 'Warming up heartbeats...' : 'Buffering cardiac beats...';
    }
    return `${Math.round(diagnostics.cardioPulmonary.vocalizationSyncScore)}% (${diagnostics.cardioPulmonary.lockingRatioLabel})`;
  })();

  const cardiacSourceTag = sqi.effectiveIsSimulating
    ? isIntuitive
      ? 'Demo Heartbeat'
      : 'SIMULATED HEARTBEAT · MODEL'
    : sqi.effectiveIsConnected
      ? isIntuitive
        ? 'Heart Strap + Mic'
        : 'H10 + MIC · MEASURED'
      : isIntuitive
        ? 'Mic Only'
        : 'MIC ONLY';

  const pacerPhasePrompt =
    pacerPhase === 'Exhale'
      ? copy.exhalePrompt
      : pacerPhase === 'Inhale'
        ? copy.inhalePrompt
        : copy.holdPrompt;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: LENS_COPY.INTUITIVE.title,
        empirical: LENS_COPY.CLASSICAL.title
      }}
      subtitle={{
        intuitive: LENS_COPY.INTUITIVE.subtitle,
        empirical: LENS_COPY.CLASSICAL.subtitle
      }}
      icon={<Mic2 className="w-4 h-4 text-emerald-400" />}
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
      theme={theme}
      isDarkMode={isDarkMode}
      audioOverride={{
        active: isHumPlaying,
        onToggle: toggleHum,
        onStop: stopHumDrone,
        onPreempt: stopHumDrone,
        buttonLabel: humButtonLabel,
        profileLabel: 'Vocal Hum Reference',
        tuningSummary: `${targetHz} Hz`
      }}
      headerContent={
        <HeaderStatusReadout
          label={
            d.clipping
              ? 'SQI'
              : d.locked
                ? isIntuitive
                  ? 'On note'
                  : 'Locked'
                : isHumPlaying
                  ? isIntuitive
                    ? 'Note'
                    : 'Ref'
                  : undefined
          }
          value={headerValue}
          accentColor={headerAccent}
        />
      }
      coachingPrefix={copy.coachingPrefix}
      coachingAccentColor={d.clipping ? '#fb7185' : d.locked ? '#10b981' : '#2dd4bf'}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Layer 2: Primary Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionToggleButton
                active={isMicActive}
                accent="emerald"
                isDarkMode={isDarkMode}
                disabled={isRequestingMic}
                onClick={toggleMic}
                icon={isMicActive ? <Mic2 size={12} /> : <MicOff size={12} />}
                label={isMicActive ? copy.micOnLabel : copy.micOffLabel}
              />
              <ActionToggleButton
                active={isHumPlaying}
                accent="amber"
                isDarkMode={isDarkMode}
                onClick={toggleHum}
                icon={isHumPlaying ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={humButtonLabel}
                title={
                  masterMuted
                    ? copy.mutedNotice
                    : isIntuitive
                      ? headphones
                        ? 'Plays the note continuously so you can hum along'
                        : 'Plays the note briefly, then fades so the mic only hears you'
                      : headphones
                        ? 'Continuous reference drone (headphones prevent speaker bleed)'
                        : 'Through speakers the reference plays as a short cue, then fades so the mic only hears you'
                }
              />
              <ActionToggleButton
                active={headphones}
                accent="violet"
                isDarkMode={isDarkMode}
                onClick={() => setHeadphones(h => !h)}
                icon={headphones ? <Headphones size={12} /> : <Speaker size={12} />}
                label={headphones ? 'Headphones' : 'Speakers'}
                title={
                  isIntuitive
                    ? 'With headphones on, the note can keep playing while you hum'
                    : 'On headphones the reference can drone continuously while you hum along'
                }
              />
              {isMicActive && (
                <ActionToggleButton
                  active={isFrozen}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={handleToggleFreeze}
                  icon={isFrozen ? <Play size={12} /> : <Pause size={12} />}
                  label={isFrozen ? copy.resumeLabel : copy.freezeLabel}
                  title="Freeze spectrum and pitch trace for hover inspection"
                />
              )}
            </>
          }
          right={
            <ActionSegmentedControl
              value={targetHz}
              onChange={v => setTargetHz(Number(v))}
              options={TARGET_HUM_OPTIONS}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel={isIntuitive ? 'Which note to hum' : 'Target vocal hum frequency'}
            />
          }
        />

        {/* Inline Notices & SQI Protection Banners */}
        {micError && (
          <div
            className={`text-xs font-mono rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
              isDarkMode
                ? 'text-rose-300 bg-rose-950/35 border-rose-500/35'
                : 'text-rose-800 bg-rose-50 border-rose-300'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>{micError}</span>
          </div>
        )}

        {audioNotice && (
          <div
            className={`text-xs font-mono rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
              isDarkMode
                ? 'text-amber-300 bg-amber-950/30 border-amber-500/35'
                : 'text-amber-900 bg-amber-50 border-amber-300'
            }`}
          >
            <VolumeX size={14} className="shrink-0 mt-0.5" />
            <span>{audioNotice}</span>
          </div>
        )}

        {d.clipping && (
          <div
            className={`text-xs rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
              isDarkMode
                ? 'text-rose-200 bg-rose-950/35 border-rose-500/40'
                : 'text-rose-900 bg-rose-50 border-rose-300'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-400" />
            <span>{copy.clippingBanner}</span>
          </div>
        )}

        {sqi.cardiacSqiBlocked && (
          <div
            className={`text-xs rounded-lg border px-3 py-2 flex items-start gap-2 min-w-0 break-words ${
              isDarkMode
                ? 'text-amber-200 bg-amber-950/30 border-amber-500/35'
                : 'text-amber-900 bg-amber-50 border-amber-300'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-400" />
            <span>{copy.cardiacSqiBanner(Math.round(sqi.effectiveArtifactRate * 100))}</span>
          </div>
        )}

        {/* Primary Canvas 1: 60 fps Superfluid Vocal Spectrum & LPC Formant Envelope */}
        <div
          onMouseMove={handleSpecMove}
          onMouseLeave={handleSpecLeave}
          className={`w-full h-44 rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={isMicActive && !isFrozen ? 'continuous' : 'ondemand'}
            redrawKey={`${isMicActive}-${isHumPlaying}-${targetHz}-${isDarkMode}-${lens}-${isFrozen}-${d.micWarmingUp}-${hoverTick}`}
            maxFps={60}
            onDraw={drawSpectrum}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              isIntuitive
                ? 'Picture of your voice with the note to hum'
                : 'Smoothed vocal spectrum with LPC vocal-tract envelope, formant markers, vagal hum band and target pitch'
            }
          />
        </div>

        {/* Primary Canvas 2: 60 fps Superfluid 20-Second Pitch Stability Trace */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <div
              className={`text-[10px] font-mono uppercase tracking-wider break-words ${
                isDarkMode ? 'text-slate-400' : 'text-slate-600'
              }`}
            >
              {copy.traceCaption(targetHz)}
            </div>
            {isMicActive && !d.micWarmingUp && (
              <div
                className={`text-[10px] font-mono tabular-nums ${
                  isDarkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                {isIntuitive
                  ? `Hum zone energy: ${Math.round(d.vagalBandPct)}%`
                  : `100-150 Hz energy ${Math.round(d.vagalBandPct)}% · ${d.rmsDbfs > -115 ? `${d.rmsDbfs.toFixed(0)} dBFS` : 'quiet'}`}
              </div>
            )}
          </div>
          <div
            onMouseMove={handleTraceMove}
            onMouseLeave={handleTraceLeave}
            className={`w-full h-32 rounded-xl border overflow-hidden cursor-crosshair ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <CanvasStage
              mode={isMicActive && !isFrozen ? 'continuous' : 'ondemand'}
              redrawKey={`${isMicActive}-${targetHz}-${isDarkMode}-${lens}-${isFrozen}-${isExhalePaced}-${hoverTick}`}
              maxFps={60}
              onDraw={drawTrace}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'How close your hum stayed to the note over 20 seconds'
                  : 'Twenty-second pitch stability spline trace in cents relative to the target'
              }
            />
          </div>
        </div>

        {/* Unified Breath Pacer Exhale Sync Strip (Links to global pacer; zero duplicate pacer) */}
        <div
          className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0 ${
            isExhalePaced
              ? isDarkMode
                ? 'bg-emerald-950/25 border-emerald-500/40'
                : 'bg-emerald-50/80 border-emerald-300'
              : isDarkMode
                ? 'bg-slate-900/40 border-slate-800/85'
                : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] min-w-0">
              <Wind
                size={13}
                className={
                  isExhalePaced
                    ? isDarkMode
                      ? 'text-emerald-400 shrink-0'
                      : 'text-emerald-600 shrink-0'
                    : isDarkMode
                      ? 'text-slate-400 shrink-0'
                      : 'text-slate-500 shrink-0'
                }
              />
              <span
                className={`font-medium break-words ${
                  isDarkMode ? 'text-slate-200' : 'text-slate-800'
                }`}
              >
                {copy.pacerTitle}
              </span>
              {pacerRateBpm !== null && (
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  {pacerRateBpm.toFixed(1)} {isIntuitive ? 'breaths/min' : 'BPM'}
                </span>
              )}
              {pacerActive && (
                <span
                  className={`font-mono text-[10px] font-semibold ${
                    isExhalePaced
                      ? isDarkMode
                        ? 'text-emerald-300'
                        : 'text-emerald-700'
                      : isDarkMode
                        ? 'text-cyan-300'
                        : 'text-cyan-700'
                  }`}
                >
                  {pacerPhasePrompt}
                </span>
              )}
            </div>
            {pacerActive && (
              <div
                className={`w-full h-1.5 rounded-full overflow-hidden ${
                  isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
                }`}
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${Math.round(Math.max(0, Math.min(1, pacerProgress)) * 100)}%`,
                    backgroundColor: isExhalePaced ? '#10b981' : '#38bdf8'
                  }}
                />
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {canControlPacer && (
              <ActionToggleButton
                active={pacerActive}
                accent={pacerActive ? 'rose' : 'emerald'}
                isDarkMode={isDarkMode}
                onClick={handleToggleExhalePacer}
                icon={pacerActive ? <Square size={10} fill="currentColor" /> : <Play size={11} />}
                label={pacerActive ? copy.pacerStopLabel : copy.pacerStartLabel}
              />
            )}
            {onOpenBreathPacer && (
              <ActionToggleButton
                active={false}
                accent="cyan"
                isDarkMode={isDarkMode}
                onClick={onOpenBreathPacer}
                icon={<Wind size={11} />}
                label={copy.pacerOpenLabel}
              />
            )}
          </div>
        </div>

        {/* 6 Precision MetricReadouts with Explicit Provenance & Warmup Guards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
          <MetricReadout
            label={copy.pitchLabel}
            value={voiced ? (isIntuitive ? Math.round(d.f0) : d.f0.toFixed(1)) : '--'}
            unit="Hz"
            provenance="MEASURED"
            sublabel={
              d.micWarmingUp
                ? isIntuitive
                  ? 'Warming up...'
                  : 'Filling mic buffer...'
                : voiced && d.cents !== null
                  ? isIntuitive
                    ? pitchWord(d.cents)
                    : `${fmtCents(d.cents)} vs ${targetHz} Hz`
                  : isIntuitive
                    ? `Note: ${targetHz} Hz`
                    : `Target ${targetHz} Hz`
            }
            accentColor={d.clipping ? '#fb7185' : d.locked ? '#10b981' : '#2dd4bf'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.holdLabel}
            value={voiced ? d.holdSec.toFixed(1) : '--'}
            unit={isIntuitive ? 'sec' : 's'}
            provenance="MEASURED"
            sublabel={
              d.locked
                ? isIntuitive
                  ? 'On the note'
                  : 'Locked'
                : isIntuitive
                  ? `Stay on the note for ${SONIC_LOCK_HOLD_MS / 1000} sec`
                  : `Within +/-${LOCK_CENTS}c for ${SONIC_LOCK_HOLD_MS / 1000} s to lock`
            }
            accentColor={d.locked ? '#10b981' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.steadinessLabel}
            value={
              d.liveSteadiness !== null
                ? Math.round(d.liveSteadiness)
                : lastHum
                  ? Math.round(lastHum.steadiness)
                  : '--'
            }
            unit="/100"
            provenance="MODEL"
            sublabel={
              d.liveSteadiness !== null
                ? isIntuitive
                  ? 'Right now'
                  : 'Live (last 2 s)'
                : lastHum
                  ? isIntuitive
                    ? 'Last hum'
                    : 'Last logged hum'
                  : isIntuitive
                    ? 'Hum for 2 seconds'
                    : 'Hum >= 2 s to score'
            }
            accentColor={isDarkMode ? '#34d399' : '#059669'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.smoothnessLabel}
            value={voiced && d.pertReady ? d.hnr.toFixed(1) : '--'}
            unit={isIntuitive ? undefined : 'dB'}
            provenance="MEASURED"
            sublabel={
              voiced
                ? d.pertReady
                  ? isIntuitive
                    ? smoothWord(d.hnr)
                    : `Pitch clarity ${(d.clarity * 100).toFixed(0)}%`
                  : isIntuitive
                    ? 'Measuring smoothness...'
                    : 'Sampling glottal cycles...'
                : isIntuitive
                  ? 'clear tone vs breathiness'
                  : 'Harmonics-to-noise · YIN clarity'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.wobbleLabel}
            value={voiced && d.pertReady ? d.jitter.toFixed(2) : '--'}
            unit="%"
            provenance="MEASURED"
            sublabel={
              voiced
                ? d.pertReady
                  ? isIntuitive
                    ? `loudness wobble ${d.shimmer.toFixed(1)}%`
                    : `Shimmer ${d.shimmer.toFixed(1)}%`
                  : isIntuitive
                    ? 'Sampling steady cycles...'
                    : 'Awaiting >= 3 glottal cycles'
                : isIntuitive
                  ? 'lower is steadier'
                  : 'Cycle-to-cycle local perturbation'
            }
            tooltip={
              isIntuitive
                ? 'How much your pitch and loudness wobble from moment to moment. A relaxed, steady hum is usually under 1% pitch wobble.'
                : 'Local jitter: period-to-period variation. Local shimmer: amplitude-to-amplitude variation. Typical healthy sustained voice: jitter < 1%, shimmer < 4%.'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.formantLabel}
            value={
              voiced && d.formantReady
                ? isIntuitive
                  ? `"${vowel}"`
                  : `${Math.round(d.f1)}/${Math.round(d.f2)}`
                : '--'
            }
            unit={isIntuitive ? undefined : 'Hz'}
            provenance="MODEL"
            sublabel={
              voiced && d.formantReady
                ? isIntuitive
                  ? 'Approximate mouth shape'
                  : `"${vowel}" (12th-order LPC)`
                : isIntuitive
                  ? 'the vowel shape of your hum'
                  : 'Vocal-tract LPC resonances'
            }
            accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Cysarz Rhythmic Vocalization Sync + Pagani Speech/Silent Rest Confound Guard */}
        <div
          className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums min-w-0 ${
            isDarkMode
              ? 'bg-slate-900/45 border-slate-800 text-slate-300'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <span className="break-words">
              <strong className={isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}>
                {copy.syncTitle}:
              </strong>{' '}
              {cysarzSyncDisplay}
            </span>
            <span
              className={`text-[9.5px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                sqi.effectiveIsSimulating
                  ? isDarkMode
                    ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
                    : 'border-cyan-300 bg-cyan-50 text-cyan-800'
                  : sqi.effectiveIsConnected
                    ? isDarkMode
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : isDarkMode
                      ? 'border-slate-700 bg-slate-800/60 text-slate-400'
                      : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {cardiacSourceTag}
            </span>
            {speechTagActive && (
              <span className={isDarkMode ? 'text-amber-300 break-words' : 'text-amber-800 break-words'}>
                {copy.paganiBanner}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSpeechGuard}
            aria-pressed={speechTagActive}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors shrink-0 ${
              speechTagActive
                ? isDarkMode
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-amber-400 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {speechTagActive ? copy.speechBtnOn : copy.speechBtnOff}
          </button>
        </div>

        {/* Hum Session Log + Hardware-Only Personal Bests + CSV Export */}
        <div
          className={`rounded-xl border min-w-0 ${
            isDarkMode ? 'border-slate-800/80 bg-slate-900/30' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <span
                className={`text-[11px] font-mono uppercase tracking-wider ${
                  isDarkMode ? 'text-slate-300' : 'text-slate-700'
                }`}
              >
                {copy.logTitle}
              </span>
              {sessionStats.count > 0 && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  {sessionStats.count} hum{sessionStats.count === 1 ? '' : 's'} · best{' '}
                  {Math.round(sessionStats.bestSteadiness)} · {isIntuitive ? 'average' : 'avg'}{' '}
                  {Math.round(sessionStats.avgSteadiness)} · longest{' '}
                  {sessionStats.longestHumSec.toFixed(1)} s
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {records.totalHums > 0 && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-mono tabular-nums px-2 py-0.5 rounded border ${
                    isDarkMode
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  }`}
                  title="All-time records saved only during connected hardware sessions (non-simulated)"
                >
                  <Award size={10} />
                  <span>
                    {copy.hardwarePrLabel}: {Math.round(records.bestSteadiness)}/100 ·{' '}
                    {records.longestHumSec.toFixed(1)} s
                  </span>
                </span>
              )}
              {hums.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className={`h-6 px-2 inline-flex items-center gap-1 rounded border text-[10px] font-mono transition-colors ${
                      isDarkMode
                        ? 'border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
                        : 'border-slate-300 text-slate-700 hover:text-slate-950 hover:border-slate-400'
                    }`}
                    title="Export session hum log as CSV"
                  >
                    <Download size={10} />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHums([])}
                    className={`p-1 rounded transition-colors ${
                      isDarkMode
                        ? 'text-slate-500 hover:text-slate-300'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                    title={isIntuitive ? 'Clear these hums' : "Clear this session's hums"}
                    aria-label={isIntuitive ? 'Clear these hums' : 'Clear hum log'}
                  >
                    <Trash2 size={12} />
                  </button>
                </>
              )}
            </div>
          </div>

          {!sqi.canPersistHardware && (
            <div
              className={`px-3 pb-2 text-[10px] font-mono ${
                isDarkMode ? 'text-slate-500' : 'text-slate-500'
              }`}
            >
              {copy.demoPrNote}
            </div>
          )}

          {hums.length === 0 ? (
            <div className={`px-3 pb-3 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              {copy.logEmpty}
            </div>
          ) : (
            <div className="overflow-x-auto px-3 pb-2.5">
              <table
                className={`w-full text-[11px] font-mono tabular-nums ${
                  isDarkMode ? 'text-slate-300' : 'text-slate-700'
                }`}
              >
                <thead className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
                  <tr className="text-left">
                    <th className="py-1 pr-2 font-normal whitespace-nowrap">#</th>
                    <th className="py-1 pr-2 font-normal whitespace-nowrap">
                      {isIntuitive ? 'Length' : 'Dur'}
                    </th>
                    <th className="py-1 pr-2 font-normal whitespace-nowrap">
                      {isIntuitive ? 'Pitch' : 'Mean f0'}
                    </th>
                    <th className="py-1 pr-2 font-normal whitespace-nowrap">
                      {isIntuitive ? 'vs Note' : 'Delta'}
                    </th>
                    <th className="py-1 pr-2 font-normal whitespace-nowrap">
                      {isIntuitive ? 'On note' : 'In lock'}
                    </th>
                    {!isIntuitive && (
                      <th className="py-1 pr-2 font-normal whitespace-nowrap">SD</th>
                    )}
                    {!isIntuitive && (
                      <th className="py-1 pr-2 font-normal whitespace-nowrap">HNR</th>
                    )}
                    <th className="py-1 pr-2 font-normal whitespace-nowrap">
                      {isIntuitive ? 'Steady' : 'Score'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {hums.map(h => (
                    <tr
                      key={h.id}
                      className={
                        isDarkMode
                          ? 'border-t border-slate-800/70'
                          : 'border-t border-slate-100'
                      }
                    >
                      <td className="py-1 pr-2 text-slate-500 whitespace-nowrap">{h.id}</td>
                      <td className="py-1 pr-2 whitespace-nowrap">{h.durationSec.toFixed(1)} s</td>
                      <td className="py-1 pr-2 whitespace-nowrap">{h.meanF0.toFixed(1)} Hz</td>
                      <td className="py-1 pr-2 whitespace-nowrap">
                        {isIntuitive
                          ? Math.abs(h.meanCentsVsTarget) < 10
                            ? 'on'
                            : h.meanCentsVsTarget > 0
                              ? 'a bit high'
                              : 'a bit low'
                          : fmtCents(h.meanCentsVsTarget)}
                      </td>
                      <td className="py-1 pr-2 whitespace-nowrap">
                        {Math.round(h.lockFraction * 100)}%
                      </td>
                      {!isIntuitive && (
                        <td className="py-1 pr-2 whitespace-nowrap">
                          +/-{h.centsSd.toFixed(0)}c
                        </td>
                      )}
                      {!isIntuitive && (
                        <td className="py-1 pr-2 whitespace-nowrap">{h.hnr.toFixed(1)} dB</td>
                      )}
                      <td
                        className={`py-1 pr-2 font-semibold whitespace-nowrap ${
                          isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                        }`}
                      >
                        {Math.round(h.steadiness)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Tri-Lens Scientific Panel */}
        <DualLensPanel
          laymanTitle="How Steady and Soothing Does Your Hum Sound?"
          laymanBody="A slow, relaxed low hum gently vibrates your throat and chest on a long breath out, helping calm your nervous system. Using your microphone, this mirror tracks whether your hum stays steady on one note and sounds smooth rather than tense or breathy."
          laymanTakeaway="Intuitive cue: Follow a slow exhale and keep your hum relaxed and smooth inside the green target band."
          classicalTitle="Laryngeal Vagal Afferents & Voice Perturbation"
          classicalBody="Humming on a long exhale slows breathing and vibrates tissue innervated by the vagus nerve (recurrent and superior laryngeal branches). f0 is tracked with the YIN estimator; local jitter and shimmer measure cycle-to-cycle variation in glottal period and peak amplitude; HNR compares periodic to aperiodic energy. Steady, low-jitter phonation reflects relaxed vocal-fold tension. Formants F1/F2 are vocal-tract resonances estimated by 12th-order linear prediction (LPC)."
          classicalFormula="Jitter = mean|Ti - Ti-1| / mean T * 100%   |   HNR = 10*log10( r / (1 - r) ) dB"
          frontierTitle="Acoustic Self-Entrainment"
          frontierBody="A sustained nasal hum sets up a self-generated mechanical vibration through the sternum and paranasal sinuses, raising nasal nitric oxide output roughly fifteen-fold versus quiet breathing. Holding pitch inside a narrow harmonic corridor on an extended exhale couples respiratory, laryngeal, and cardiac baroreflex rhythms into one coherent loop."
          frontierCitation="Porges (2011) Polyvagal Theory · Weitzberg & Lundberg (2002) Humming & nasal NO · Cysarz et al. (2004)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
