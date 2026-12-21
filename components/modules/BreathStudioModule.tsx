import React, { useState, useRef, useEffect, useCallback, useMemo, useContext } from 'react';
import {
  Wind,
  Play,
  Square,
  Sliders,
  Fingerprint,
  Infinity as InfinityIcon,
  ArrowUp,
  ArrowDown,
  ArrowDownUp,
  Trash2,
  Plus,
  RotateCcw,
  Waves,
  Volume2,
  VolumeX,
  AudioWaveform,
  Bell,
  BellOff,
  Undo2,
  Copy,
  AlignHorizontalJustifyStart,
  Timer,
  Sparkles,
  Download,
  Upload,
  Bookmark,
  ArrowRight,
  Mic,
  Smartphone,
  Flame,
  Trophy,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
  MetricReadout,
  ScienceLens
} from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { PacerIntuitiveBento } from './pacer/PacerIntuitiveBento';
import { PacerEmpiricalBento } from './pacer/PacerEmpiricalBento';
import { BreathDawTimeline } from '../shared/BreathDawTimeline';
import { audioArbiter } from '../../services/audioArbiter';
import {
  breathAudioEngine,
  NOISE_PROFILES,
  NOISE_PROFILE_MAP
} from '../../services/breathAudioEngine';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { breathSessionBridge, DockedBreathMode } from '../../services/breathSessionBridge';
import {
  SpectrumFluid,
  WaveformFluid,
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import {
  ARTIFACT_GATE_RATE,
  CaduceusStep,
  GoldenDirection,
  GoldenIEMode,
  LEHRER_F_MAX,
  LEHRER_F_MIN,
  MIN_OSC_BEATS,
  MIN_OSC_WINDOW_SEC,
  MIN_RMSSD_BEATS,
  OscPlusSessionRecord,
  PHI,
  analyzeLehrerSpectrum,
  buildCaduceusSteps,
  buildLehrerTachogram,
  calcTailOscAmplitudeBpm,
  calcTailRmssdMs,
  canPersistHardwareRetention,
  canPersistRealHardwarePacer,
  computeEffectiveAudioFade,
  computeExternalRateConfig,
  computeLungEnvelope,
  computePacerBioStats,
  detectRrShift,
  evaluateAutoPaceStep,
  roundHalf,
  roundTenth
} from '../../services/pacerDsp';
import {
  BreathPhase,
  BellType,
  BreathBlock,
  BreathType,
  BreathAudioConfig,
  NoiseColor,
  SavedBreathRoutine,
  RetentionRoundRecord
} from '../../types';

interface Props {
  pacerState: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  breathConfig: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  setBreathConfig: React.Dispatch<
    React.SetStateAction<{
      inhale: number;
      holdIn: number;
      exhale: number;
      holdOut: number;
    }>
  >;
  audioConfig: BreathAudioConfig;
  setAudioConfig: React.Dispatch<React.SetStateAction<BreathAudioConfig>>;
  resonantFreq?: number;
  bpm?: number;
  coherenceScore?: number;
  coherence60s?: number;
  rrIntervals?: number[];
  spectrum?: { f: number; p: number }[];
  /** Optional SQI, hardware provenance, and chest-ACC respiration props */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  chestRespBpm?: number;
  isPacerRunning: boolean;
  togglePacer: () => void;
  audioEnabled: boolean;
  toggleAudio: () => void;
  showAudioSettings: boolean;
  setShowAudioSettings: (show: boolean) => void;
  isPacerDocked: boolean;
  setIsPacerDocked: (docked: boolean) => void;
  stopPacer: () => void;
  theme: any;
  mode: any;
  isDarkMode: boolean;
  id: string;
  index: number;
  isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

type StudioMode = DockedBreathMode;
type GoldenPhase = 'IDLE' | 'USER_INHALE' | 'INHALE' | 'EXHALE' | 'HOLD';
type RetentionPhase = 'IDLE' | 'CHARGE_IN' | 'CHARGE_OUT' | 'RETENTION' | 'RECOVERY_IN' | 'RECOVERY_HOLD';

const SNAP_SEC = 0.5;
const SIGNAL_STALE_MS = 8000;
const LEHRER_WINDOW_SEC = 30;
const LEHRER_FS = 4;
const LEHRER_COLS = LEHRER_WINDOW_SEC * LEHRER_FS + 1;
const COMPOSER_STORAGE_KEY = 'bio_breath_composer_blocks_v1';
const ROUTINES_STORAGE_KEY = 'bio_breath_saved_routines_v1';
const RETENTION_STORAGE_KEY = 'bio_breath_retention_log_v1';
const OSC_PLUS_STORAGE_KEY = 'bio_breath_osc_plus_v1';

const BLOCK_META: Record<BreathType, { label: string; shortLabel: string; color: string; lane: number }> = {
  INHALE: { label: 'Inhale', shortLabel: 'Inhale', color: '#06b6d4', lane: 0 },
  HOLD_FULL: { label: 'Hold Full', shortLabel: 'Hold Full', color: '#f59e0b', lane: 1 },
  EXHALE: { label: 'Exhale', shortLabel: 'Exhale', color: '#10b981', lane: 2 },
  HOLD_EMPTY: { label: 'Hold Empty', shortLabel: 'Hold Out', color: '#a855f7', lane: 3 }
};

const STANDARD_PRESETS = [
  { id: 'coherent', label: 'Coherent 5.5s', intuitiveLabel: 'Calm Sync 5.5s', inhale: 5.5, holdIn: 0, exhale: 5.5, holdOut: 0 },
  { id: 'resonance6', label: '6 BPM (5-5)', intuitiveLabel: 'Steady 5-5', inhale: 5.0, holdIn: 0, exhale: 5.0, holdOut: 0 },
  { id: 'vagal46', label: 'Vagal 4-6', intuitiveLabel: 'Long Exhale 4-6', inhale: 4.0, holdIn: 0, exhale: 6.0, holdOut: 0 },
  { id: 'box', label: 'Box 4-4-4-4', intuitiveLabel: 'Box 4-4-4-4', inhale: 4.0, holdIn: 4.0, exhale: 4.0, holdOut: 4.0 },
  { id: '478', label: 'Relax 4-7-8', intuitiveLabel: 'Deep Unwind 4-7-8', inhale: 4.0, holdIn: 7.0, exhale: 8.0, holdOut: 0 }
];

const SESSION_TIMER_OPTIONS = [
  { label: 'Open', minutes: 0 },
  { label: '3m', minutes: 3 },
  { label: '5m', minutes: 5 },
  { label: '10m', minutes: 10 },
  { label: '15m', minutes: 15 },
  { label: '20m', minutes: 20 }
];

const INITIAL_BLOCKS: BreathBlock[] = [
  { id: 'b1', type: 'INHALE', startTime: 0, duration: 4 },
  { id: 'b2', type: 'HOLD_FULL', startTime: 4, duration: 4 },
  { id: 'b3', type: 'EXHALE', startTime: 8, duration: 4 },
  { id: 'b4', type: 'HOLD_EMPTY', startTime: 12, duration: 4 }
];

interface PacerLensCopy {
  title: string;
  subtitles: Record<StudioMode, string>;
  coachingPrefix: string;
  scopeTitle: string;
  scopeSubtitle: string;
  cadenceLabel: string;
  oscLabel: string;
  peakLabel: string;
  rmssdLabel: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', PacerLensCopy> = {
  INTUITIVE: {
    title: 'Guided Breath Pacer',
    subtitles: {
      STANDARD: 'Follow the glowing breath wave & colored ocean noise to sync heart and lungs',
      COMPOSER: 'Build your own custom breathing routine block by block',
      CADUCEUS: 'Smooth golden-ratio wave shrinking to stillness and expanding back out',
      RETENTION: 'Rhythmic charge breaths, calm empty-lung hold, and full recovery breath'
    },
    coachingPrefix: 'Breath Guide',
    scopeTitle: 'Live Heart-Breath Sync Scope',
    scopeSubtitle: 'Watch your heartbeat rise gently on inhale and settle cleanly during early exhale',
    cadenceLabel: 'Breathing Pace',
    oscLabel: 'Heart Wave Swing',
    peakLabel: 'Heart Rhythm Peak',
    rmssdLabel: 'Beat-to-Beat Calm'
  },
  CLASSICAL: {
    title: 'Unified Breath Studio',
    subtitles: {
      STANDARD: 'Resonant Baroreflex Pacer · HRV Auto-Pace · Ocean-Wave Soundscape',
      COMPOSER: 'Interactive Breath Timeline Composer & Routine Library',
      CADUCEUS: 'Golden Phi Caduceus Envelope',
      RETENTION: 'Charge & Empty-Lung Retention Builder'
    },
    coachingPrefix: 'Respiratory Entrainment',
    scopeTitle: 'Lehrer & Vaschillo Resonant-Frequency Biofeedback',
    scopeSubtitle: 'Superfluid 60 fps cardiotachometer + asymmetric 42/58 breath phase + 0.005-0.40 Hz spectrum',
    cadenceLabel: 'Target Cadence',
    oscLabel: 'Osc+ HR Swing',
    peakLabel: 'Spectral Peak',
    rmssdLabel: 'Tail RMSSD'
  }
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export const BreathStudioModule: React.FC<Props> = ({
  pacerState,
  breathConfig,
  setBreathConfig,
  audioConfig,
  setAudioConfig,
  resonantFreq = 6.0,
  bpm = 0,
  coherenceScore = 0,
  coherence60s,
  rrIntervals = [],
  spectrum = [],
  epochRejected = false,
  artifactRate = 0,
  isConnected,
  isSimulating = false,
  chestRespBpm,
  isPacerRunning,
  togglePacer,
  audioEnabled,
  toggleAudio,
  showAudioSettings,
  setShowAudioSettings,
  isPacerDocked,
  setIsPacerDocked,
  stopPacer,
  theme,
  mode,
  isDarkMode,
  id,
  index,
  isMinimized,
  onToggleMinimize,
  onDragStart,
  onDragOver,
  onDrop,
  onOpenInfo,
  onTogglePower,
  isPowered = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const isIntuitive = globalLens === 'INTUITIVE';
  const lensCopy = isIntuitive ? LENS_COPY.INTUITIVE : LENS_COPY.CLASSICAL;
  const isRealHardware = isConnected === true && !isSimulating;

  const [studioMode, setStudioMode] = useState<StudioMode>('STANDARD');

  // --- AUDIO ARBITER MUTE + SENSORY MASTER VOLUME SYNC ---
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [sensoryMasterVol, setSensoryMasterVol] = useState<number>(
    () => sensoryCueEngine.getConfig().masterVolume
  );
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const sensoryMasterVolRef = useRef<number>(sensoryMasterVol);
  sensoryMasterVolRef.current = sensoryMasterVol;
  const isMasterMutedRef = useRef<boolean>(isMasterMuted);
  isMasterMutedRef.current = isMasterMuted;

  // Stabilized callback refs (prevents inline App.tsx prop arrows from tearing down rAF/bridge)
  const stopPacerRef = useRef(stopPacer);
  stopPacerRef.current = stopPacer;
  const togglePacerRef = useRef(togglePacer);
  togglePacerRef.current = togglePacer;
  const toggleAudioRef = useRef(toggleAudio);
  toggleAudioRef.current = toggleAudio;
  const setBreathConfigRef = useRef(setBreathConfig);
  setBreathConfigRef.current = setBreathConfig;

  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;

  // --- SESSION TIMER & GENTLE FADE-OUT ---
  const [targetMinutes, setTargetMinutes] = useState<number>(0); // 0 = Open
  const [sessionSec, setSessionSec] = useState<number>(0);
  const [sessionCompletedNotice, setSessionCompletedNotice] = useState<string | null>(null);
  const [completedBreaths, setCompletedBreaths] = useState<number>(0);
  const prevStdPhaseRef = useRef<BreathPhase>(pacerState.phase);

  // --- SIGNAL FRESHNESS & EMPTY-BUFFER TRACKING ---
  const [isSignalFresh, setIsSignalFresh] = useState<boolean>(() => rrIntervals.length > 0);
  const isSignalFreshRef = useRef<boolean>(isSignalFresh);
  isSignalFreshRef.current = isSignalFresh;
  const prevRrRef = useRef<readonly number[]>(rrIntervals);
  const rrPacketSeqRef = useRef<number>(0);
  const rrAnchorMsRef = useRef<number>(rrIntervals.length > 0 ? performance.now() : 0);
  const lastRrArrivalMsRef = useRef<number>(rrIntervals.length > 0 ? Date.now() : 0);

  // --- LIVE HRV-ADAPTIVE BIOFEEDBACK AUTO-PACING ---
  const [biofeedbackOn, setBiofeedbackOn] = useState<boolean>(false);
  const [biofeedbackNote, setBiofeedbackNote] = useState<string>('Ready');
  const bioRef = useRef({
    epochBreaths: 0,
    cohSamples: [] as number[],
    prevMeanCoh: 0,
    nudgeDir: 1 as 1 | -1
  });

  // --- OSC+ RESTING HRV MEDIATION TRACKER (Real-Hardware-Only Persistence) ---
  const [oscPersistedLog, setOscPersistedLog] = useState<OscPlusSessionRecord[]>(() =>
    loadJsonStorage<OscPlusSessionRecord[]>(OSC_PLUS_STORAGE_KEY, []).slice(0, 30)
  );
  const [oscSessionLog, setOscSessionLog] = useState<OscPlusSessionRecord[]>([]);
  const oscPlusLog = useMemo(
    () => [...oscSessionLog, ...oscPersistedLog].slice(0, 30),
    [oscSessionLog, oscPersistedLog]
  );

  const oscSessionRef = useRef<{
    active: boolean;
    startedAtMs: number;
    baselineRmssdMs: number;
    peakOscBpm: number;
    cadenceBpm: number;
  }>({ active: false, startedAtMs: 0, baselineRmssdMs: 0, peakOscBpm: 0, cadenceBpm: 6.0 });
  const latestRrRef = useRef<number[]>(rrIntervals);
  latestRrRef.current = rrIntervals;

  // --- COMPOSER & NAMED ROUTINES STATE (User design config, always persists) ---
  const [blocks, setBlocks] = useState<BreathBlock[]>(() => {
    const loaded = loadJsonStorage<BreathBlock[]>(COMPOSER_STORAGE_KEY, INITIAL_BLOCKS);
    return Array.isArray(loaded) && loaded.length > 0 ? loaded : INITIAL_BLOCKS;
  });
  const [savedRoutines, setSavedRoutines] = useState<SavedBreathRoutine[]>(() =>
    loadJsonStorage<SavedBreathRoutine[]>(ROUTINES_STORAGE_KEY, [])
  );
  const [routineNameInput, setRoutineNameInput] = useState<string>('');
  const [showRoutineLibrary, setShowRoutineLibrary] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [undoStack, setUndoStack] = useState<BreathBlock[][]>([]);
  const [selectedType, setSelectedType] = useState<BreathType>('INHALE');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [isComposerPlaying, setIsComposerPlaying] = useState<boolean>(false);
  const [composerPlayhead, setComposerPlayhead] = useState<number>(0);

  // --- GOLDEN CADUCEUS STATE ---
  const [goldenPhase, setGoldenPhase] = useState<GoldenPhase>('IDLE');
  const [goldenDirection, setGoldenDirection] = useState<GoldenDirection>('HOURGLASS');
  const [goldenIeMode, setGoldenIeMode] = useState<GoldenIEMode>('1:1');
  const [stillPointSec, setStillPointSec] = useState<number>(5);
  const [startFib, setStartFib] = useState<number>(13);
  const [measuredSeedSec, setMeasuredSeedSec] = useState<number | null>(null);
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(-1);
  const [breathIndex, setBreathIndex] = useState<number>(0);

  // --- WIM HOF / BREATH-HOLD RETENTION STATE (Real-Hardware-Only PB Persistence) ---
  const [retPhase, setRetPhase] = useState<RetentionPhase>('IDLE');
  const [retChargeTarget, setRetChargeTarget] = useState<number>(30);
  const [retChargePaceSec, setRetChargePaceSec] = useState<number>(2.6);
  const [retRecoveryHoldSec, setRetRecoveryHoldSec] = useState<number>(15);
  const [retBreathCount, setRetBreathCount] = useState<number>(0);
  const [retRoundNum, setRetRoundNum] = useState<number>(1);
  const [retHoldElapsedSec, setRetHoldElapsedSec] = useState<number>(0);
  const [retPersistedLogs, setRetPersistedLogs] = useState<RetentionRoundRecord[]>(() =>
    loadJsonStorage<RetentionRoundRecord[]>(RETENTION_STORAGE_KEY, [])
  );
  const [retSessionLogs, setRetSessionLogs] = useState<RetentionRoundRecord[]>([]);
  const retentionLogs = useMemo(
    () => [...retSessionLogs, ...retPersistedLogs].slice(0, 20),
    [retSessionLogs, retPersistedLogs]
  );

  // Remember non-zero tone/chime volumes for 1-click mute toggles
  const lastToneVolRef = useRef<number>(0.28);
  const lastChimeVolRef = useRef<number>(0.6);

  // --- STANDARD DERIVED METRICS & PER-BEAT MEMOIZED DSP (strictly outside 60 fps canvas loop) ---
  const cycleSeconds =
    breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
  const targetBpm = cycleSeconds > 0 ? 60 / cycleSeconds : 6.0;
  const ieRatio = breathConfig.inhale > 0 ? breathConfig.exhale / breathConfig.inhale : 1.0;
  const inSweetSpot = targetBpm >= 4.5 && targetBpm <= 6.5;

  const pacerBioStats = useMemo(
    () => computePacerBioStats(rrIntervals, cycleSeconds > 0 ? cycleSeconds : 10),
    [rrIntervals, cycleSeconds]
  );

  const lehrerTach = useMemo(
    () => buildLehrerTachogram(rrIntervals, LEHRER_WINDOW_SEC, LEHRER_FS),
    [rrIntervals]
  );
  const lehrerTachSmooth = useMemo(
    () =>
      lehrerTach.hrGrid.length >= 3
        ? smoothGaussian1D(lehrerTach.hrGrid, 1.0)
        : new Float64Array(0),
    [lehrerTach]
  );
  const lehrerSpec = useMemo(
    () => analyzeLehrerSpectrum(spectrum, LEHRER_F_MIN, LEHRER_F_MAX),
    [spectrum]
  );

  const effectiveArtifactRate = Math.max(
    Number.isFinite(artifactRate) ? artifactRate : 0,
    pacerBioStats.localArtifactRate
  );
  const signalNoisy = Boolean(epochRejected) || effectiveArtifactRate > ARTIFACT_GATE_RATE;
  const signalNoisyRef = useRef<boolean>(signalNoisy);
  signalNoisyRef.current = signalNoisy;

  const hasLiveBio = isSignalFresh && pacerBioStats.validBeatCount > 0;
  const hasLiveSpectrum = isSignalFresh && lehrerSpec.freqs.length >= 2 && lehrerSpec.maxPower > 0;
  const liveOscAmpBpm = hasLiveBio && !signalNoisy ? pacerBioStats.liveOscAmpBpm : 0;

  const bioProvenance: MetricProvenance = isRealHardware ? 'MEASURED' : 'MODEL';
  const cadenceProvenance: MetricProvenance = 'MODEL';

  const oscRmssdTrendDelta = useMemo(() => {
    if (oscPlusLog.length < 2) return null;
    const latest = oscPlusLog[0].baselineRmssdMs;
    const oldest = oscPlusLog[oscPlusLog.length - 1].baselineRmssdMs;
    if (!(latest > 0 && oldest > 0)) return null;
    return +(latest - oldest).toFixed(1);
  }, [oscPlusLog]);

  // --- LEHRER SUPERFLUID 60 FPS CANVAS REFS ---
  const [lehrerOpen, setLehrerOpen] = useState<boolean>(true);
  const tachFluidRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: LEHRER_COLS, windowSec: LEHRER_WINDOW_SEC, omega: 12 })
  );
  const specFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 6.2, floor: 0 }));
  const tachYBoundsRef = useRef<{ lo: number; hi: number } | null>(null);
  const peakHzGlideRef = useRef<number | null>(null);

  // Detect new beats & enforce immediate empty-buffer reset
  useEffect(() => {
    const { shift, reset } = detectRrShift(prevRrRef.current, rrIntervals);
    prevRrRef.current = rrIntervals;

    if (rrIntervals.length === 0) {
      tachFluidRef.current.reset();
      tachYBoundsRef.current = null;
      bioRef.current.cohSamples = [];
      bioRef.current.epochBreaths = 0;
      oscSessionRef.current.active = false;
      setIsSignalFresh(false);
      return;
    }

    if (reset) {
      tachFluidRef.current.reset();
      tachYBoundsRef.current = null;
    }

    if (shift > 0 || reset) {
      rrPacketSeqRef.current += 1;
      rrAnchorMsRef.current = performance.now();
      lastRrArrivalMsRef.current = Date.now();
      setIsSignalFresh(true);
    }
  }, [rrIntervals]);

  // Immediate empty-buffer reset for spectrum fluid
  useEffect(() => {
    if (spectrum.length === 0 || lehrerSpec.freqs.length < 2) {
      specFluidRef.current.reset();
      peakHzGlideRef.current = null;
    }
  }, [spectrum.length, lehrerSpec.freqs.length]);

  // Signal freshness monitor (pauses when hidden, powered off, or buffer empty)
  useEffect(() => {
    if (isHidden || !isPowered || rrIntervals.length === 0) return;
    const idTimer = window.setInterval(() => {
      const stale = Date.now() - lastRrArrivalMsRef.current > SIGNAL_STALE_MS;
      setIsSignalFresh(prev => (prev === !stale ? prev : !stale));
    }, 1000);
    return () => window.clearInterval(idTimer);
  }, [isHidden, isPowered, rrIntervals.length]);

  // Persist user-authored Composer blocks & Saved Routines (design tools, not biometric PRs)
  useEffect(() => {
    saveJsonStorage(COMPOSER_STORAGE_KEY, blocks);
  }, [blocks]);

  useEffect(() => {
    saveJsonStorage(ROUTINES_STORAGE_KEY, savedRoutines);
  }, [savedRoutines]);

  const effectiveCaduceusSeed = measuredSeedSec ?? startFib;
  const caduceusSteps = useMemo(
    () => buildCaduceusSteps(effectiveCaduceusSeed, goldenDirection, goldenIeMode, stillPointSec),
    [effectiveCaduceusSeed, goldenDirection, goldenIeMode, stillPointSec]
  );

  const totalCaduceusSec = useMemo(
    () =>
      caduceusSteps.reduce(
        (sum, s) => sum + (s.kind === 'STILL' ? s.stillSec : s.inhaleSec + s.exhaleSec),
        0
      ),
    [caduceusSteps]
  );

  const bestRetentionSec = useMemo(
    () => retentionLogs.reduce((best, r) => Math.max(best, r.holdSec), 0),
    [retentionLogs]
  );

  // Refs for stable headless / 60fps loops
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const breathConfigRef = useRef(breathConfig);
  breathConfigRef.current = breathConfig;
  const audioConfigRef = useRef(audioConfig);
  audioConfigRef.current = audioConfig;
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;
  const isIntuitiveRef = useRef(isIntuitive);
  isIntuitiveRef.current = isIntuitive;
  const coherenceRef = useRef(coherenceScore);
  coherenceRef.current = coherenceScore;
  const hasLiveBioRef = useRef(hasLiveBio);
  hasLiveBioRef.current = hasLiveBio;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const studioModeRef = useRef(studioMode);
  studioModeRef.current = studioMode;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;
  const isComposerPlayingRef = useRef(isComposerPlaying);
  isComposerPlayingRef.current = isComposerPlaying;
  const isLoopingRef = useRef(isLooping);
  isLoopingRef.current = isLooping;
  const goldenDirectionRef = useRef(goldenDirection);
  goldenDirectionRef.current = goldenDirection;
  const goldenIeModeRef = useRef(goldenIeMode);
  goldenIeModeRef.current = goldenIeMode;
  const stillPointSecRef = useRef(stillPointSec);
  stillPointSecRef.current = stillPointSec;
  const caduceusStepsRef = useRef(caduceusSteps);
  caduceusStepsRef.current = caduceusSteps;
  const retConfigRef = useRef({
    chargeTarget: retChargeTarget,
    chargePaceSec: retChargePaceSec,
    recoveryHoldSec: retRecoveryHoldSec,
    roundNum: retRoundNum
  });
  retConfigRef.current = {
    chargeTarget: retChargeTarget,
    chargePaceSec: retChargePaceSec,
    recoveryHoldSec: retRecoveryHoldSec,
    roundNum: retRoundNum
  };

  // Shared live visual state updated by headless engine (read by BOTH CanvasStage AND Dock Pill!)
  const liveVisualRef = useRef({
    phaseLabel: 'Ready',
    targetScale: 0.45,
    countdownText: '0.0 s',
    subCaption: '6.0 BPM',
    accentHex: '#06b6d4',
    cycleFrac: 0,
    progress: 0
  });

  const engineRef = useRef({
    composerStartMs: 0,
    composerTimeSec: 0,
    goldenPhase: 'IDLE' as GoldenPhase,
    goldenStartMs: 0,
    goldenDuration: 0,
    goldenBreathCount: 0,
    goldenStepIdx: -1,
    goldenSteps: [] as CaduceusStep[],
    retPhase: 'IDLE' as RetentionPhase,
    retStartMs: 0,
    retBreathNum: 0,
    retHoldSec: 0,
    lastUiSyncMs: 0
  });

  const orbAnimRef = useRef({
    scale: 0.45,
    scaleVel: 0,
    r: 6,
    g: 182,
    b: 212,
    coherenceGlow: 0
  });

  const isAnyRunning =
    (studioMode === 'STANDARD' && isPacerRunning) ||
    (studioMode === 'COMPOSER' && isComposerPlaying) ||
    (studioMode === 'CADUCEUS' && goldenPhase !== 'IDLE') ||
    (studioMode === 'RETENTION' && retPhase !== 'IDLE');

  const effectiveAudioActive = audioEnabled && !isMasterMuted && isPowered;

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) {
      window.clearTimeout(audioNoticeTimerRef.current);
    }
    audioNoticeTimerRef.current = window.setTimeout(() => {
      setAudioNotice(null);
      audioNoticeTimerRef.current = null;
    }, 4500);
  }, []);

  const stopAllLocalEngines = useCallback(() => {
    setIsComposerPlaying(false);
    setComposerPlayhead(0);
    engineRef.current.composerTimeSec = 0;
    engineRef.current.goldenPhase = 'IDLE';
    engineRef.current.goldenStepIdx = -1;
    engineRef.current.retPhase = 'IDLE';
    engineRef.current.retBreathNum = 0;
    engineRef.current.retHoldSec = 0;
    setGoldenPhase('IDLE');
    setActiveStepIdx(-1);
    setBreathIndex(0);
    setRetPhase('IDLE');
    setRetBreathCount(0);
    setRetHoldElapsedSec(0);
    if (!isPacerRunningRef.current) {
      breathAudioEngine.stop();
    }
  }, []);

  const handleStopAudio = useCallback(() => {
    breathAudioEngine.stop();
    sensoryCueEngine.cancelSpeech();
    if (audioEnabledRef.current) {
      toggleAudioRef.current();
    }
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (!audioEnabledRef.current && audioArbiter.isMuted()) {
      flashAudioNotice(
        'Master audio is muted in the top bar — unmute global audio to enable Breath Studio soundscape.'
      );
      return;
    }
    setAudioNotice(null);
    toggleAudioRef.current();
  }, [flashAudioNotice]);

  // Subscribe to global master mute & sensoryCueEngine masterVolume
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setIsMasterMuted(muted);
      if (muted) {
        breathAudioEngine.stop();
        sensoryCueEngine.cancelSpeech();
        if (audioEnabledRef.current) {
          toggleAudioRef.current();
        }
      } else {
        setAudioNotice(null);
      }
    });
    const unsubSensory = sensoryCueEngine.subscribe(cfg => {
      const vol = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      setSensoryMasterVol(vol);
    });
    return () => {
      unsubMute();
      unsubSensory();
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
      }
    };
  }, []);

  // Register with AudioArbiter ONCE & clean up dock bridge on true unmount
  useEffect(() => {
    const unregister = audioArbiter.register('breath_studio', 'PACER', () => {
      breathAudioEngine.stop();
      sensoryCueEngine.cancelSpeech();
      if (audioArbiter.isMuted()) {
        // Master mute silences audio without aborting silent visual breathing guidance
        if (audioEnabledRef.current) {
          toggleAudioRef.current();
        }
      } else {
        // Another pacer channel explicitly claimed PACER
        stopAllLocalEngines();
        stopPacerRef.current();
      }
    });
    return () => {
      unregister();
      breathAudioEngine.stop();
      breathSessionBridge.publish(null);
    };
  }, [stopAllLocalEngines]);

  // Lifecycle power-off & hidden undocked cleanup
  useEffect(() => {
    if (!isPowered) {
      stopAllLocalEngines();
      if (isPacerRunningRef.current) {
        stopPacerRef.current();
      }
      breathAudioEngine.stop();
      sensoryCueEngine.cancelSpeech();
      breathSessionBridge.publish(null);
      return;
    }
    // When minimized without docking, stop local engines (Composer/Caduceus/Retention have no auto-dock pill)
    if (isHidden && !isPacerDocked) {
      const localActive =
        isComposerPlayingRef.current ||
        engineRef.current.goldenPhase !== 'IDLE' ||
        engineRef.current.retPhase !== 'IDLE';
      if (localActive) {
        stopAllLocalEngines();
      }
    }
  }, [isPowered, isHidden, isPacerDocked, stopAllLocalEngines]);

  // --- SESSION TIMER + 8-SECOND GENTLE FADE-OUT + CLOSING TIBETAN BOWL ---
  const sessionTargetSec = targetMinutes > 0 ? targetMinutes * 60 : null;
  const sessionRemainingSec =
    sessionTargetSec !== null ? Math.max(0, sessionTargetSec - sessionSec) : null;
  const sessionRemainingSecRef = useRef<number | null>(sessionRemainingSec);
  sessionRemainingSecRef.current = sessionRemainingSec;

  const syncBreathMasterGain = useCallback(() => {
    const eff = computeEffectiveAudioFade(
      isAnyRunning ? sessionRemainingSecRef.current : null,
      sensoryMasterVolRef.current,
      isMasterMutedRef.current
    );
    breathAudioEngine.setSessionFade(eff);
  }, [isAnyRunning]);

  // Keep shared breathAudioEngine started for Composer / Caduceus / Retention (respecting mute & power)
  useEffect(() => {
    const localActive = isComposerPlaying || goldenPhase !== 'IDLE' || retPhase !== 'IDLE';
    if (localActive && effectiveAudioActive && (!isHidden || isPacerDocked)) {
      breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
      syncBreathMasterGain();
    } else if (!localActive && !isPacerRunning) {
      breathAudioEngine.stop();
    } else if (isPacerRunning && effectiveAudioActive) {
      syncBreathMasterGain();
    }
  }, [
    effectiveAudioActive,
    isHidden,
    isPacerDocked,
    isComposerPlaying,
    goldenPhase,
    retPhase,
    isPacerRunning,
    syncBreathMasterGain
  ]);

  // Keep sensoryCueEngine masterVolume & mute synchronized in real time
  useEffect(() => {
    if (isMasterMuted) {
      breathAudioEngine.stop();
      return;
    }
    syncBreathMasterGain();
  }, [sensoryMasterVol, isMasterMuted, sessionRemainingSec, isAnyRunning, syncBreathMasterGain]);

  useEffect(() => {
    if (!isAnyRunning || !isPowered) {
      setSessionSec(0);
      setCompletedBreaths(0);
      return;
    }
    setSessionCompletedNotice(null);
    const timer = window.setInterval(() => {
      setSessionSec(s => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAnyRunning, isPowered]);

  useEffect(() => {
    if (!isAnyRunning || sessionTargetSec === null || !isPowered) {
      syncBreathMasterGain();
      return;
    }
    const remaining = sessionTargetSec - sessionSec;
    if (remaining <= 0) {
      if (
        audioEnabledRef.current &&
        !audioArbiter.isMuted() &&
        sensoryMasterVolRef.current > 0.01
      ) {
        breathAudioEngine.playClosingBowl({
          ...audioConfigRef.current,
          chimeVolume: (audioConfigRef.current.chimeVolume ?? 0.6) * sensoryMasterVolRef.current
        });
      }
      stopAllLocalEngines();
      stopPacerRef.current();
      breathAudioEngine.stop();
      setSessionCompletedNotice(`${targetMinutes}-min session complete`);
    } else {
      syncBreathMasterGain();
    }
  }, [
    sessionSec,
    sessionTargetSec,
    isAnyRunning,
    isPowered,
    targetMinutes,
    stopAllLocalEngines,
    syncBreathMasterGain
  ]);

  // --- OSC+ RESTING HRV SESSION TRACKER (SQI-gated & Real-Hardware-Only Persistence) ---
  const recordOscPlusSession = useCallback((rec: OscPlusSessionRecord) => {
    if (
      canPersistRealHardwarePacer({
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current,
        signalNoisy: signalNoisyRef.current,
        isSignalFresh: isSignalFreshRef.current
      })
    ) {
      setOscPersistedLog(prev => {
        const next = [rec, ...prev].slice(0, 30);
        saveJsonStorage(OSC_PLUS_STORAGE_KEY, next);
        return next;
      });
    } else {
      setOscSessionLog(prev => [rec, ...prev].slice(0, 15));
    }
  }, []);

  useEffect(() => {
    const cfg = breathConfigRef.current;
    const cyc = cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut;
    const curCadence = cyc > 0 ? +(60 / cyc).toFixed(2) : 6.0;
    if (isPacerRunning && isPowered && !oscSessionRef.current.active) {
      oscSessionRef.current = {
        active: true,
        startedAtMs: Date.now(),
        baselineRmssdMs: signalNoisyRef.current
          ? 0
          : +calcTailRmssdMs(latestRrRef.current).toFixed(1),
        peakOscBpm: signalNoisyRef.current
          ? 0
          : +calcTailOscAmplitudeBpm(latestRrRef.current, cyc > 0 ? cyc : 10).toFixed(1),
        cadenceBpm: curCadence
      };
    } else if ((!isPacerRunning || !isPowered) && oscSessionRef.current.active) {
      const durSec = Math.round((Date.now() - oscSessionRef.current.startedAtMs) / 1000);
      if (durSec >= 30 && oscSessionRef.current.peakOscBpm > 0) {
        recordOscPlusSession({
          ts: Date.now(),
          cadenceBpm: oscSessionRef.current.cadenceBpm,
          baselineRmssdMs: oscSessionRef.current.baselineRmssdMs,
          peakOscAmplitudeBpm: oscSessionRef.current.peakOscBpm,
          durationSec: durSec
        });
      }
      oscSessionRef.current.active = false;
    }
  }, [isPacerRunning, isPowered, recordOscPlusSession]);

  useEffect(() => {
    if (!isPacerRunning || !isPowered || !oscSessionRef.current.active) return;
    if (signalNoisy || !isSignalFresh) return;
    const cfg = breathConfigRef.current;
    const cyc = cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut;
    const osc = calcTailOscAmplitudeBpm(rrIntervals, cyc > 0 ? cyc : 10);
    if (osc > oscSessionRef.current.peakOscBpm) {
      oscSessionRef.current.peakOscBpm = +osc.toFixed(1);
    }
    if (oscSessionRef.current.baselineRmssdMs <= 0) {
      const rmssd = calcTailRmssdMs(rrIntervals);
      if (rmssd > 0) {
        oscSessionRef.current.baselineRmssdMs = +rmssd.toFixed(1);
      }
    }
  }, [isPacerRunning, isPowered, rrIntervals, signalNoisy, isSignalFresh]);

  // --- LIVE HRV BIOFEEDBACK AUTO-PACING (SQI-gated Standard Pacer) ---
  const autoPaceCoherence = coherence60s ?? coherenceScore;
  useEffect(() => {
    if (!isPacerRunning || !isPowered || studioMode !== 'STANDARD') {
      prevStdPhaseRef.current = pacerState.phase;
      bioRef.current.epochBreaths = 0;
      bioRef.current.cohSamples = [];
      return;
    }

    if (biofeedbackOn && signalNoisy) {
      setBiofeedbackNote('Paused · High artifact rate');
      prevStdPhaseRef.current = pacerState.phase;
      return;
    }

    if (biofeedbackOn && !hasLiveBio) {
      setBiofeedbackNote('Awaiting clean HR signal');
      prevStdPhaseRef.current = pacerState.phase;
      return;
    }

    if (biofeedbackOn && autoPaceCoherence > 0) {
      bioRef.current.cohSamples.push(autoPaceCoherence);
      if (bioRef.current.cohSamples.length > 40) bioRef.current.cohSamples.shift();
    }

    if (prevStdPhaseRef.current !== 'Inhale' && pacerState.phase === 'Inhale') {
      setCompletedBreaths(n => n + 1);

      if (biofeedbackOn && autoPaceCoherence > 0) {
        bioRef.current.epochBreaths += 1;
        // Evaluate every 2 full breath cycles (~20s) to give RSA baroreflex loop time to respond
        if (bioRef.current.epochBreaths >= 2) {
          const samples = bioRef.current.cohSamples;
          const meanCoh =
            samples.length > 0
              ? samples.reduce((a, b) => a + b, 0) / samples.length
              : autoPaceCoherence;
          const stepRes = evaluateAutoPaceStep({
            meanCoh,
            prevMeanCoh: bioRef.current.prevMeanCoh,
            nudgeDir: bioRef.current.nudgeDir,
            config: breathConfigRef.current,
            signalNoisy: signalNoisyRef.current
          });
          if (stepRes.nextConfig) {
            setBreathConfigRef.current(stepRes.nextConfig);
          }
          bioRef.current.nudgeDir = stepRes.nextNudgeDir;
          bioRef.current.prevMeanCoh = stepRes.nextPrevMeanCoh;
          setBiofeedbackNote(stepRes.note);
          bioRef.current.epochBreaths = 0;
          bioRef.current.cohSamples = [];
        }
      }
    }
    prevStdPhaseRef.current = pacerState.phase;
  }, [
    pacerState.phase,
    isPacerRunning,
    isPowered,
    studioMode,
    biofeedbackOn,
    autoPaceCoherence,
    signalNoisy,
    hasLiveBio
  ]);

  // --- RETENTION LOG HELPER (Real-Hardware-Only PB Persistence) ---
  const recordRetentionRound = useCallback((rec: RetentionRoundRecord) => {
    if (
      canPersistHardwareRetention({
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current
      })
    ) {
      setRetPersistedLogs(prev => {
        const next = [rec, ...prev].slice(0, 20);
        saveJsonStorage(RETENTION_STORAGE_KEY, next);
        return next;
      });
    } else {
      setRetSessionLogs(prev => [rec, ...prev].slice(0, 20));
    }
  }, []);

  // --- LEHRER 60 FPS SUPERFLUID CANVAS RENDERER (zero DSP inside draw loop) ---
  const lehrerRef = useRef({
    lehrerTach,
    lehrerTachSmooth,
    lehrerSpec,
    pacerState,
    breathConfig,
    isDarkMode,
    isPacerRunning,
    studioMode,
    isSignalFresh,
    signalNoisy
  });
  lehrerRef.current = {
    lehrerTach,
    lehrerTachSmooth,
    lehrerSpec,
    pacerState,
    breathConfig,
    isDarkMode,
    isPacerRunning,
    studioMode,
    isSignalFresh,
    signalNoisy
  };

  const drawLehrerPanel = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      lehrerTach: tach,
      lehrerTachSmooth: smoothHr,
      lehrerSpec: spec,
      pacerState: ps,
      breathConfig: cfg,
      isDarkMode: dark,
      isPacerRunning: pacerRunning,
      studioMode: curStudioMode,
      isSignalFresh: fresh,
      signalNoisy: noisy
    } = lehrerRef.current;

    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));
    ctx.clearRect(0, 0, width, height);

    const padL = 36;
    const padR = 12;
    const padT = 10;
    const gap = 22;
    const padB = 18;
    const plotW = Math.max(10, width - padL - padR);
    const topH = Math.max(46, (height - padT - padB - gap) * 0.56);
    const botTop = padT + topH + gap;
    const botH = Math.max(36, height - botTop - padB);

    const pal = dark
      ? {
          grid: 'rgba(148,163,184,0.12)',
          gridSub: 'rgba(148,163,184,0.06)',
          muted: '#94a3b8',
          hr: '#2dd4bf',
          hrFillTop: 'rgba(45,212,191,0.18)',
          hrFillBot: 'rgba(45,212,191,0.00)',
          breath: 'rgba(56,189,248,0.68)',
          gate: 'rgba(45,212,191,0.10)',
          spec: '#38bdf8',
          specFillTop: 'rgba(56,189,248,0.22)',
          specFillBot: 'rgba(56,189,248,0.02)',
          rfLine: 'rgba(251,191,36,0.72)',
          rfText: '#fbbf24',
          noisyTint: 'rgba(245,158,11,0.06)'
        }
      : {
          grid: 'rgba(15,23,42,0.10)',
          gridSub: 'rgba(15,23,42,0.05)',
          muted: '#475569',
          hr: '#0d9488',
          hrFillTop: 'rgba(13,148,136,0.15)',
          hrFillBot: 'rgba(13,148,136,0.00)',
          breath: 'rgba(2,132,199,0.68)',
          gate: 'rgba(13,148,136,0.10)',
          spec: '#0284c7',
          specFillTop: 'rgba(2,132,199,0.18)',
          specFillBot: 'rgba(2,132,199,0.02)',
          rfLine: 'rgba(180,83,9,0.72)',
          rfText: '#b45309',
          noisyTint: 'rgba(217,119,6,0.07)'
        };

    // --- TOP PLOT: Superfluid 60 FPS Cardiotachometer + Asymmetric Breath Phase ---
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, topH);

    // Subtle horizontal midline
    ctx.beginPath();
    ctx.moveTo(padL, padT + topH * 0.5);
    ctx.lineTo(padL + plotW, padT + topH * 0.5);
    ctx.strokeStyle = pal.gridSub;
    ctx.stroke();

    if (noisy && fresh) {
      ctx.fillStyle = pal.noisyTint;
      ctx.fillRect(padL + 1, padT + 1, plotW - 2, topH - 2);
    }

    const cycleSec = Math.max(4, cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut);
    const showBreathOverlay = pacerRunning && curStudioMode === 'STANDARD';

    if (showBreathOverlay) {
      const nowPhaseOffset = ps.totalProgress * cycleSec;
      const numSteps = 120;
      const bXs = new Float32Array(numSteps + 1);
      const bYs = new Float32Array(numSteps + 1);
      const colW = plotW / numSteps;

      for (let i = 0; i <= numSteps; i++) {
        const frac = i / numSteps;
        const tAgo = (1 - frac) * LEHRER_WINDOW_SEC;
        const cyclePos = (((nowPhaseOffset - tAgo) % cycleSec) + cycleSec) % cycleSec;
        const { lung, isEarlyExhaleGate } = computeLungEnvelope(cyclePos / cycleSec, cfg);
        const x = padL + frac * plotW;
        const y = padT + topH - (0.12 + lung * 0.76) * topH;
        bXs[i] = x;
        bYs[i] = y;
        if (isEarlyExhaleGate && i < numSteps) {
          ctx.fillStyle = pal.gate;
          ctx.fillRect(x, padT + 1, colW + 0.8, topH - 2);
        }
      }

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, bXs, bYs, numSteps + 1);
      ctx.strokeStyle = pal.breath;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
    }

    // Step WaveformFluid at 60 fps for liquid-smooth continuous cardiotachometer scrolling
    const tachFluid = tachFluidRef.current;
    if (fresh && smoothHr.length >= 3) {
      const elapsedSincePacket = Math.max(
        0,
        Math.min(2.5, (performance.now() - rrAnchorMsRef.current) / 1000)
      );
      const lastIdx = smoothHr.length - 1;
      const fs = tach.fs;

      tachFluid.step(
        ageSec => {
          const dataAge = ageSec - elapsedSincePacket;
          if (dataAge < 0) {
            return smoothHr[lastIdx];
          }
          const pos = lastIdx - dataAge * fs;
          if (pos < 0) return null;
          const i0 = Math.floor(pos);
          if (i0 >= lastIdx) return smoothHr[lastIdx];
          const frac = pos - i0;
          return smoothHr[i0] + (smoothHr[i0 + 1] - smoothHr[i0]) * frac;
        },
        safeDt,
        safeDt,
        rrPacketSeqRef.current
      );
    }

    if (fresh && tachFluid.ready) {
      const startCol = tachFluid.validStart;
      const count = tachFluid.columns - startCol;
      if (count >= 2) {
        let localMin = Infinity;
        let localMax = -Infinity;
        for (let k = startCol; k < tachFluid.columns; k++) {
          const v = tachFluid.values[k];
          if (v < localMin) localMin = v;
          if (v > localMax) localMax = v;
        }
        const desiredLo = localMin - 2;
        const desiredHi = Math.max(localMin + 8, localMax + 2);
        if (!tachYBoundsRef.current) {
          tachYBoundsRef.current = { lo: desiredLo, hi: desiredHi };
        } else {
          tachYBoundsRef.current.lo = glide(tachYBoundsRef.current.lo, desiredLo, 3.2, safeDt);
          tachYBoundsRef.current.hi = glide(tachYBoundsRef.current.hi, desiredHi, 3.2, safeDt);
        }
        const lo = tachYBoundsRef.current.lo;
        const hi = Math.max(lo + 6, tachYBoundsRef.current.hi);
        const span = hi - lo;

        const xs = new Float32Array(count);
        const ys = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          const col = startCol + i;
          xs[i] = padL + (col / (tachFluid.columns - 1)) * plotW;
          const norm = Math.max(0, Math.min(1, (tachFluid.values[col] - lo) / span));
          ys[i] = padT + topH - (0.06 + norm * 0.88) * topH;
        }

        // Subtle area fill under HR curve
        const areaGrad = ctx.createLinearGradient(0, padT, 0, padT + topH);
        areaGrad.addColorStop(0, pal.hrFillTop);
        areaGrad.addColorStop(1, pal.hrFillBot);
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, count);
        ctx.lineTo(xs[count - 1], padT + topH);
        ctx.lineTo(xs[0], padT + topH);
        ctx.closePath();
        ctx.fillStyle = areaGrad;
        ctx.fill();

        // Crisp monotone spline HR trace
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, count);
        ctx.strokeStyle = pal.hr;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Live right-edge beat dot
        ctx.beginPath();
        ctx.arc(xs[count - 1], ys[count - 1], 3, 0, Math.PI * 2);
        ctx.fillStyle = pal.hr;
        ctx.fill();

        // Y-axis numeric labels
        ctx.fillStyle = pal.muted;
        ctx.font = '9px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(hi)}`, padL - 5, padT + 9);
        ctx.fillText(`${Math.round(lo)}`, padL - 5, padT + topH - 1);
      }
    } else {
      ctx.fillStyle = pal.muted;
      ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      const msg =
        tach.cleanBeats > 0 && fresh
          ? `Warming up cardiotachometer (${tach.cleanBeats}/3 clean beats)...`
          : 'Awaiting live beat-to-beat cardiotachometer...';
      ctx.fillText(msg, padL + plotW / 2, padT + topH / 2 + 3);
    }

    // --- BOTTOM PLOT: Superfluid 60 FPS 0.005-0.40 Hz Spectrum ---
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, botTop, plotW, botH);

    const mapFx = (f: number) =>
      padL +
      ((Math.max(LEHRER_F_MIN, Math.min(LEHRER_F_MAX, f)) - LEHRER_F_MIN) /
        (LEHRER_F_MAX - LEHRER_F_MIN)) *
        plotW;

    // 0.075-0.115 Hz baroreflex RF corridor highlight
    const rfLeft = mapFx(0.075);
    const rfRight = mapFx(0.115);
    ctx.fillStyle = dark ? 'rgba(251,191,36,0.06)' : 'rgba(180,83,9,0.06)';
    ctx.fillRect(rfLeft, botTop + 1, rfRight - rfLeft, botH - 2);

    // 0.10 Hz Lehrer target line
    const x010 = mapFx(0.10);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = pal.rfLine;
    ctx.beginPath();
    ctx.moveTo(x010, botTop);
    ctx.lineTo(x010, botTop + botH);
    ctx.stroke();
    ctx.restore();

    const specFluid = specFluidRef.current;
    if (fresh && spec.freqs.length >= 2 && spec.maxPower > 0) {
      specFluid.step(spec.freqs, spec.powers, safeDt);
      const maxDisplayed = Math.max(1e-6, specFluid.maxIn(LEHRER_F_MIN, LEHRER_F_MAX));
      const ceil = specFluid.stepCeiling(Math.max(spec.maxPower, maxDisplayed) * 1.12, safeDt, 5.5, 1.2);

      const n = specFluid.values.length;
      if (n >= 2) {
        const sXs = new Float32Array(n);
        const sYs = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          sXs[i] = mapFx(specFluid.freqs[i]);
          const norm = Math.max(0, Math.min(1, specFluid.values[i] / ceil));
          sYs[i] = botTop + botH - norm * (botH - 6);
        }

        const sGrad = ctx.createLinearGradient(0, botTop, 0, botTop + botH);
        sGrad.addColorStop(0, pal.specFillTop);
        sGrad.addColorStop(1, pal.specFillBot);

        ctx.beginPath();
        traceMonotoneSpline(ctx, sXs, sYs, n);
        ctx.lineTo(sXs[n - 1], botTop + botH);
        ctx.lineTo(sXs[0], botTop + botH);
        ctx.closePath();
        ctx.fillStyle = sGrad;
        ctx.fill();

        ctx.beginPath();
        traceMonotoneSpline(ctx, sXs, sYs, n);
        ctx.strokeStyle = pal.spec;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Smoothly glided dominant peak indicator
        peakHzGlideRef.current =
          peakHzGlideRef.current === null
            ? spec.peakHz
            : glide(peakHzGlideRef.current, spec.peakHz, 6.0, safeDt);
        const pkX = mapFx(peakHzGlideRef.current);
        const pkVal = specFluid.sampleAt(peakHzGlideRef.current);
        const pkY = botTop + botH - Math.max(0, Math.min(1, pkVal / ceil)) * (botH - 6);

        ctx.beginPath();
        ctx.arc(pkX, pkY, 3, 0, Math.PI * 2);
        ctx.fillStyle = pal.rfText;
        ctx.fill();

        if (width >= 240) {
          ctx.fillStyle = pal.rfText;
          ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
          ctx.textAlign = 'right';
          ctx.fillText(
            `Peak ${spec.peakHz.toFixed(3)} Hz (${spec.peakBpm.toFixed(1)}/m)`,
            width - padR - 4,
            botTop + 11
          );
        }
      }
    } else {
      ctx.fillStyle = pal.muted;
      ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        'Awaiting 0.005-0.40 Hz HRV spectrum...',
        padL + plotW / 2,
        botTop + botH / 2 + 3
      );
    }

    // Bottom frequency ticks & compact axis label
    ctx.fillStyle = pal.muted;
    ctx.font = '9px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('PSD (0.005-0.40 Hz)', padL + 2, botTop - 5);
    ctx.textAlign = 'right';
    ctx.fillText('0.10 Hz RF', width - padR, botTop - 5);

    ctx.textAlign = 'center';
    const ticks = width >= 300 ? [0.04, 0.10, 0.15, 0.25, 0.40] : [0.04, 0.10, 0.25, 0.40];
    ticks.forEach(f => {
      ctx.fillText(`${f.toFixed(2)}`, mapFx(f), height - 4);
    });
    ctx.textAlign = 'left';
  }, []);

  const activePresetId = useMemo(() => {
    const found = STANDARD_PRESETS.find(
      p =>
        Math.abs(p.inhale - breathConfig.inhale) < 0.05 &&
        Math.abs(p.holdIn - breathConfig.holdIn) < 0.05 &&
        Math.abs(p.exhale - breathConfig.exhale) < 0.05 &&
        Math.abs(p.holdOut - breathConfig.holdOut) < 0.05
    );
    return found?.id ?? null;
  }, [breathConfig]);

  const syncToResonantFreq = () => {
    const clampedRate = Math.max(4, Math.min(8, resonantFreq));
    const cycleSec = roundTenth(60 / clampedRate);
    const inhale = roundTenth(cycleSec / 2);
    const exhale = roundTenth(cycleSec - inhale);
    setBreathConfig({ inhale, holdIn: 0, exhale, holdOut: 0 });
  };

  // --- MODE SWITCHING ---
  const handleModeSwitch = (nextMode: StudioMode) => {
    stopAllLocalEngines();
    stopPacerRef.current();
    setStudioMode(nextMode);
  };

  // --- COMPOSER INTERACTION ---
  const pushUndoSnapshot = useCallback((snapshot: BreathBlock[]) => {
    setUndoStack(stack => [...stack.slice(-14), snapshot]);
  }, []);

  const commitBlocks = useCallback((updater: (prev: BreathBlock[]) => BreathBlock[]) => {
    setBlocks(prev => {
      const next = updater(prev);
      setUndoStack(stack => [...stack.slice(-14), prev]);
      return next;
    });
  }, []);

  // --- SEND TO COMPOSER (from Standard OR Caduceus) ---
  const sendStandardToComposer = () => {
    stopAllLocalEngines();
    stopPacerRef.current();
    const next: BreathBlock[] = [];
    let t = 0;
    for (let i = 0; i < 2; i++) {
      if (breathConfig.inhale > 0) {
        next.push({ id: `std_i_${i}_${Date.now()}`, type: 'INHALE', startTime: roundHalf(t), duration: roundHalf(breathConfig.inhale) });
        t += roundHalf(breathConfig.inhale);
      }
      if (breathConfig.holdIn > 0) {
        next.push({ id: `std_hf_${i}_${Date.now()}`, type: 'HOLD_FULL', startTime: roundHalf(t), duration: roundHalf(breathConfig.holdIn) });
        t += roundHalf(breathConfig.holdIn);
      }
      if (breathConfig.exhale > 0) {
        next.push({ id: `std_e_${i}_${Date.now()}`, type: 'EXHALE', startTime: roundHalf(t), duration: roundHalf(breathConfig.exhale) });
        t += roundHalf(breathConfig.exhale);
      }
      if (breathConfig.holdOut > 0) {
        next.push({ id: `std_he_${i}_${Date.now()}`, type: 'HOLD_EMPTY', startTime: roundHalf(t), duration: roundHalf(breathConfig.holdOut) });
        t += roundHalf(breathConfig.holdOut);
      }
    }
    commitBlocks(() => next);
    setStudioMode('COMPOSER');
  };

  const sendCaduceusToComposer = () => {
    stopAllLocalEngines();
    stopPacerRef.current();
    const next: BreathBlock[] = [];
    let t = 0;
    caduceusSteps.forEach((step, idx) => {
      if (step.kind === 'STILL') {
        const d = Math.max(0.5, roundHalf(step.stillSec));
        next.push({ id: `cad_st_${idx}_${Date.now()}`, type: 'HOLD_EMPTY', startTime: roundHalf(t), duration: d });
        t += d;
      } else {
        const inD = Math.max(0.5, roundHalf(step.inhaleSec));
        const exD = Math.max(0.5, roundHalf(step.exhaleSec));
        next.push({ id: `cad_in_${idx}_${Date.now()}`, type: 'INHALE', startTime: roundHalf(t), duration: inD });
        t += inD;
        next.push({ id: `cad_ex_${idx}_${Date.now()}`, type: 'EXHALE', startTime: roundHalf(t), duration: exD });
        t += exD;
      }
    });
    commitBlocks(() => next);
    setStudioMode('COMPOSER');
  };

  const loopDurationSeconds = useMemo(() => {
    const maxEnd = blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0);
    return Math.max(4, roundHalf(maxEnd));
  }, [blocks]);

  const composerStats = useMemo(() => {
    const inhaleCount = blocks.filter(b => b.type === 'INHALE').length;
    const totalInhaleSec = blocks.filter(b => b.type === 'INHALE').reduce((s, b) => s + b.duration, 0);
    const totalExhaleSec = blocks.filter(b => b.type === 'EXHALE').reduce((s, b) => s + b.duration, 0);
    const avgBpm = loopDurationSeconds > 0 && inhaleCount > 0 ? (inhaleCount / loopDurationSeconds) * 60 : 0;
    const ie = totalInhaleSec > 0 ? totalExhaleSec / totalInhaleSec : 1;
    return { inhaleCount, avgBpm, ie };
  }, [blocks, loopDurationSeconds]);

  const selectedBlock = useMemo(
    () => blocks.find(b => b.id === selectedBlockId) ?? null,
    [blocks, selectedBlockId]
  );

  const handleScrubComposer = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(loopDurationSeconds, sec));
      setComposerPlayhead(clamped);
      engineRef.current.composerTimeSec = clamped;
      engineRef.current.composerStartMs = performance.now() - clamped * 1000;
    },
    [loopDurationSeconds]
  );

  const appendBlockToEnd = () => {
    const end = roundHalf(blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0));
    const created: BreathBlock = {
      id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type: selectedType,
      startTime: end,
      duration: 4
    };
    commitBlocks(prev => [...prev, created]);
    setSelectedBlockId(created.id);
  };

  const packBlocksGapless = () => {
    commitBlocks(prev => {
      let cursor = 0;
      return [...prev]
        .sort((a, b) => a.startTime - b.startTime)
        .map(b => {
          const packed = { ...b, startTime: roundHalf(cursor) };
          cursor += b.duration;
          return packed;
        });
    });
  };

  const duplicateSequence = () => {
    if (blocks.length === 0) return;
    const end = roundHalf(blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0));
    if (end > 90) return;
    commitBlocks(prev => [
      ...prev,
      ...prev.map((b, i) => ({
        ...b,
        id: `dup_${Date.now()}_${i}`,
        startTime: roundHalf(b.startTime + end)
      }))
    ]);
  };

  const undoBlocks = () => {
    setUndoStack(stack => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      setBlocks(last);
      setSelectedBlockId(null);
      return stack.slice(0, -1);
    });
  };

  const adjustSelectedDuration = (delta: number) => {
    if (!selectedBlockId) return;
    commitBlocks(prev => {
      const sorted = [...prev].sort((a, b) => a.startTime - b.startTime);
      const idx = sorted.findIndex(b => b.id === selectedBlockId);
      if (idx < 0) return prev;
      const target = sorted[idx];
      const nextDur = Math.max(SNAP_SEC, Math.min(30, roundHalf(target.duration + delta)));
      const diff = nextDur - target.duration;
      return sorted.map((b, i) => {
        if (i === idx) return { ...b, duration: nextDur };
        if (i > idx && diff > 0) return { ...b, startTime: roundHalf(b.startTime + diff) };
        return b;
      });
    });
  };

  const loadComposerPreset = (preset: 'COHERENT' | 'SIGH' | 'BOX' | '478' | 'RAMP' | 'WIMHOF') => {
    setIsComposerPlaying(false);
    setComposerPlayhead(0);
    setSelectedBlockId(null);
    const next: BreathBlock[] = [];
    let t = 0;

    if (preset === 'COHERENT') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `coh_i_${i}`, type: 'INHALE', startTime: t, duration: 5.5 });
        t += 5.5;
        next.push({ id: `coh_e_${i}`, type: 'EXHALE', startTime: t, duration: 5.5 });
        t += 5.5;
      }
    } else if (preset === 'SIGH') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `sigh_i1_${i}`, type: 'INHALE', startTime: t, duration: 2.5 });
        t += 2.5;
        next.push({ id: `sigh_i2_${i}`, type: 'INHALE', startTime: t, duration: 1.5 });
        t += 1.5;
        next.push({ id: `sigh_e_${i}`, type: 'EXHALE', startTime: t, duration: 7.0 });
        t += 7.0;
        next.push({ id: `sigh_h_${i}`, type: 'HOLD_EMPTY', startTime: t, duration: 1.0 });
        t += 1.0;
      }
    } else if (preset === 'WIMHOF') {
      for (let i = 0; i < 10; i++) {
        next.push({ id: `wh_i_${i}`, type: 'INHALE', startTime: t, duration: 1.5 });
        t += 1.5;
        next.push({ id: `wh_e_${i}`, type: 'EXHALE', startTime: t, duration: 1.0 });
        t += 1.0;
      }
      next.push({ id: 'wh_ret', type: 'HOLD_EMPTY', startTime: t, duration: 20 });
      t += 20;
      next.push({ id: 'wh_rec_in', type: 'INHALE', startTime: t, duration: 2.5 });
      t += 2.5;
      next.push({ id: 'wh_rec_hold', type: 'HOLD_FULL', startTime: t, duration: 15 });
      t += 15;
      next.push({ id: 'wh_rec_out', type: 'EXHALE', startTime: t, duration: 3 });
    } else if (preset === 'BOX') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `box_i_${i}`, type: 'INHALE', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `box_hf_${i}`, type: 'HOLD_FULL', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `box_e_${i}`, type: 'EXHALE', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `box_he_${i}`, type: 'HOLD_EMPTY', startTime: t, duration: 4 });
        t += 4;
      }
    } else if (preset === '478') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `r478_i_${i}`, type: 'INHALE', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `r478_h_${i}`, type: 'HOLD_FULL', startTime: t, duration: 7 });
        t += 7;
        next.push({ id: `r478_e_${i}`, type: 'EXHALE', startTime: t, duration: 8 });
        t += 8;
      }
    } else {
      const steps: [number, number][] = [
        [4, 4],
        [4, 6],
        [5, 7],
        [5, 8]
      ];
      steps.forEach(([inDur, exDur], i) => {
        next.push({ id: `ramp_i_${i}`, type: 'INHALE', startTime: t, duration: inDur });
        t += inDur;
        next.push({ id: `ramp_e_${i}`, type: 'EXHALE', startTime: t, duration: exDur });
        t += exDur;
      });
    }
    commitBlocks(() => next);
  };

  // --- NAMED SAVED ROUTINES + EXPORT / IMPORT JSON ---
  const handleSaveRoutine = () => {
    const cleanName = routineNameInput.trim();
    if (!cleanName || blocks.length === 0) return;
    const routine: SavedBreathRoutine = {
      id: `rt_${Date.now()}`,
      name: cleanName,
      blocks: blocks.map(b => ({ ...b })),
      createdAt: Date.now()
    };
    setSavedRoutines(prev => [routine, ...prev.slice(0, 19)]);
    setRoutineNameInput('');
  };

  const handleExportRoutinesJson = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      currentTimeline: blocks,
      savedRoutines
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `breath-routines-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportRoutinesJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const validTypes = new Set<BreathType>(['INHALE', 'EXHALE', 'HOLD_FULL', 'HOLD_EMPTY']);
        const sanitizeBlocks = (arr: unknown): BreathBlock[] => {
          if (!Array.isArray(arr)) return [];
          return arr
            .filter(
              (item): item is BreathBlock =>
                item &&
                typeof item === 'object' &&
                validTypes.has(item.type) &&
                typeof item.startTime === 'number' &&
                typeof item.duration === 'number' &&
                item.duration >= 0.5
            )
            .map((b, i) => ({
              id: b.id || `imp_${Date.now()}_${i}`,
              type: b.type,
              startTime: Math.max(0, roundHalf(b.startTime)),
              duration: Math.max(0.5, Math.min(60, roundHalf(b.duration)))
            }));
        };

        if (Array.isArray(parsed)) {
          const imported = sanitizeBlocks(parsed);
          if (imported.length === 0) throw new Error('No valid breath blocks found.');
          commitBlocks(() => imported);
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.currentTimeline)) {
            const imported = sanitizeBlocks(parsed.currentTimeline);
            if (imported.length > 0) commitBlocks(() => imported);
          }
          if (Array.isArray(parsed.savedRoutines)) {
            const routines: SavedBreathRoutine[] = parsed.savedRoutines
              .filter((r: any) => r && typeof r.name === 'string' && Array.isArray(r.blocks))
              .map((r: any, i: number) => ({
                id: `imp_rt_${Date.now()}_${i}`,
                name: r.name.slice(0, 40),
                blocks: sanitizeBlocks(r.blocks),
                createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now()
              }))
              .filter((r: SavedBreathRoutine) => r.blocks.length > 0);
            if (routines.length > 0) {
              setSavedRoutines(prev => [...routines, ...prev].slice(0, 25));
            }
          }
        } else {
          throw new Error('Invalid JSON structure.');
        }
      } catch (err: any) {
        setImportError(err?.message || 'Could not import JSON file.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const toggleComposerPlayback = useCallback(() => {
    if (isComposerPlayingRef.current) {
      setIsComposerPlaying(false);
      setComposerPlayhead(0);
      breathAudioEngine.stop();
    } else {
      if (blocksRef.current.length === 0) return;
      stopPacerRef.current();
      engineRef.current.composerStartMs = performance.now() - engineRef.current.composerTimeSec * 1000;
      setIsComposerPlaying(true);
      if (audioEnabledRef.current && !audioArbiter.isMuted()) {
        breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
        breathAudioEngine.setSessionFade(
          computeEffectiveAudioFade(
            sessionRemainingSecRef.current,
            sensoryMasterVolRef.current,
            audioArbiter.isMuted()
          )
        );
      }
    }
  }, []);

  // DAW Composer keyboard shortcuts: Cmd/Ctrl+Z undo, Space play/pause (Focus Theater aware via isHidden)
  useEffect(() => {
    if (studioMode !== 'COMPOSER' || isHidden || isPacerDocked || !isPowered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setUndoStack(stack => {
          if (stack.length === 0) return stack;
          const last = stack[stack.length - 1];
          setBlocks(last);
          setSelectedBlockId(null);
          return stack.slice(0, -1);
        });
      } else if (e.code === 'Space' && tag !== 'BUTTON') {
        e.preventDefault();
        toggleComposerPlayback();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioMode, isHidden, isPacerDocked, isPowered, toggleComposerPlayback]);

  // --- GOLDEN CADUCEUS CONTROLS ---
  const handleSelectGoldenDirection = (dir: GoldenDirection) => {
    setGoldenDirection(dir);
    setMeasuredSeedSec(null);
    if (dir === 'UP' && startFib > 8) setStartFib(3);
    else if (dir !== 'UP' && startFib < 5) setStartFib(13);
  };

  const startGoldenCascade = useCallback(
    (customSteps?: CaduceusStep[], startAtPhase: 'INHALE' | 'EXHALE' = 'INHALE') => {
      stopPacerRef.current();
      const steps = customSteps ?? caduceusStepsRef.current;
      if (steps.length === 0) return;
      const first = steps[0];
      const now = performance.now();
      engineRef.current.goldenSteps = steps;
      engineRef.current.goldenStepIdx = 0;
      engineRef.current.goldenStartMs = now;
      engineRef.current.goldenBreathCount = first.kind === 'BREATH' ? 1 : 0;

      if (first.kind === 'STILL') {
        engineRef.current.goldenPhase = 'HOLD';
        engineRef.current.goldenDuration = first.stillSec;
        setGoldenPhase('HOLD');
      } else if (startAtPhase === 'EXHALE') {
        engineRef.current.goldenPhase = 'EXHALE';
        engineRef.current.goldenDuration = first.exhaleSec;
        setGoldenPhase('EXHALE');
      } else {
        engineRef.current.goldenPhase = 'INHALE';
        engineRef.current.goldenDuration = first.inhaleSec;
        setGoldenPhase('INHALE');
      }
      setActiveStepIdx(0);
      setBreathIndex(1);
      if (audioEnabledRef.current && !audioArbiter.isMuted()) {
        breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
        breathAudioEngine.setSessionFade(
          computeEffectiveAudioFade(
            sessionRemainingSecRef.current,
            sensoryMasterVolRef.current,
            audioArbiter.isMuted()
          )
        );
      }
    },
    []
  );

  const beginFreestyleInhale = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (engineRef.current.goldenPhase !== 'IDLE') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    stopPacerRef.current();
    const now = performance.now();
    engineRef.current.goldenPhase = 'USER_INHALE';
    engineRef.current.goldenStartMs = now;
    engineRef.current.goldenDuration = 0;
    engineRef.current.goldenBreathCount = 1;
    engineRef.current.goldenStepIdx = 0;
    setGoldenPhase('USER_INHALE');
    setActiveStepIdx(0);
    setBreathIndex(1);
    if (audioEnabledRef.current && !audioArbiter.isMuted()) {
      breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
      breathAudioEngine.setSessionFade(
        computeEffectiveAudioFade(
          sessionRemainingSecRef.current,
          sensoryMasterVolRef.current,
          audioArbiter.isMuted()
        )
      );
    }
  };

  const releaseFreestyleInhale = (e?: React.PointerEvent<HTMLButtonElement>) => {
    if (engineRef.current.goldenPhase !== 'USER_INHALE') return;
    if (e) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    const now = performance.now();
    const measured = roundTenth(
      Math.max(2.0, Math.min(24, (now - engineRef.current.goldenStartMs) / 1000))
    );
    setMeasuredSeedSec(measured);
    const customSteps = buildCaduceusSteps(
      measured,
      goldenDirectionRef.current,
      goldenIeModeRef.current,
      stillPointSecRef.current
    );
    startGoldenCascade(customSteps, 'EXHALE');
  };

  // --- WIM HOF / RETENTION BUILDER CONTROLS ---
  const startRetentionRound = useCallback(() => {
    stopPacerRef.current();
    const now = performance.now();
    engineRef.current.retPhase = 'CHARGE_IN';
    engineRef.current.retStartMs = now;
    engineRef.current.retBreathNum = 1;
    engineRef.current.retHoldSec = 0;
    setRetPhase('CHARGE_IN');
    setRetBreathCount(1);
    setRetHoldElapsedSec(0);
    if (audioEnabledRef.current && !audioArbiter.isMuted()) {
      breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
      breathAudioEngine.setSessionFade(
        computeEffectiveAudioFade(
          sessionRemainingSecRef.current,
          sensoryMasterVolRef.current,
          audioArbiter.isMuted()
        )
      );
    }
  }, []);

  const enterRetentionNow = useCallback(() => {
    if (engineRef.current.retPhase === 'IDLE') return;
    const now = performance.now();
    engineRef.current.retPhase = 'RETENTION';
    engineRef.current.retStartMs = now;
    engineRef.current.retHoldSec = 0;
    setRetPhase('RETENTION');
    setRetHoldElapsedSec(0);
  }, []);

  const triggerRecoveryBreath = useCallback(() => {
    if (engineRef.current.retPhase !== 'RETENTION') return;
    const now = performance.now();
    const held = Math.max(1, Math.round((now - engineRef.current.retStartMs) / 1000));
    engineRef.current.retHoldSec = held;
    engineRef.current.retPhase = 'RECOVERY_IN';
    engineRef.current.retStartMs = now;
    setRetHoldElapsedSec(held);
    setRetPhase('RECOVERY_IN');
  }, []);

  // --- AUDIO QUICK TOGGLES ---
  const isToneOn = (audioConfig.toneVolume ?? 0) > 0.01;
  const isChimeOn = (audioConfig.chimeVolume ?? 0) > 0.01;

  const toggleTone = () => {
    if (isToneOn) {
      lastToneVolRef.current = Math.max(0.15, audioConfig.toneVolume ?? 0.28);
      setAudioConfig(prev => ({ ...prev, toneVolume: 0 }));
    } else {
      setAudioConfig(prev => ({ ...prev, toneVolume: lastToneVolRef.current || 0.28 }));
    }
  };

  const toggleChime = () => {
    if (isChimeOn) {
      lastChimeVolRef.current = Math.max(0.25, audioConfig.chimeVolume ?? 0.6);
      setAudioConfig(prev => ({ ...prev, chimeVolume: 0 }));
    } else {
      setAudioConfig(prev => ({ ...prev, chimeVolume: lastChimeVolRef.current || 0.6 }));
    }
  };

  const selectNoiseColor = (color: NoiseColor) => {
    setAudioConfig(prev => ({ ...prev, noiseType: color }));
    if (color !== 'off' && !audioEnabled) {
      if (audioArbiter.isMuted()) {
        flashAudioNotice(
          'Master audio is muted in the top bar — unmute global audio to hear ocean waves.'
        );
      } else {
        toggleAudioRef.current();
      }
    } else if (effectiveAudioActive && isAnyRunning) {
      breathAudioEngine.setNoiseColor(color);
    }
  };

  // --- CRITICAL EXTERNAL MAYER WAVE / RESONANCE TUNER BRIDGE HANDLER ---
  const handleExternalSetRateBpm = useCallback(
    (nextRate: number, startIfStopped?: boolean, inhaleFrac = 0.42) => {
      if (studioModeRef.current !== 'STANDARD') {
        stopAllLocalEngines();
        studioModeRef.current = 'STANDARD';
        setStudioMode('STANDARD');
      }
      const nextCfg = computeExternalRateConfig(nextRate, inhaleFrac);
      setBreathConfigRef.current(prev => ({
        ...prev,
        ...nextCfg
      }));
      if (startIfStopped && !isPacerRunningRef.current) {
        togglePacerRef.current();
      }
    },
    [stopAllLocalEngines]
  );

  // Shared single-step evaluator for BOTH idle snapshot publishing (zero rAF) AND active 22fps headless driver
  const evaluateAndPublishBridgeStep = useCallback(
    (perfNow: number) => {
      const modeNow = studioModeRef.current;
      const eng = engineRef.current;
      const lv = liveVisualRef.current;
      const remSec = sessionRemainingSecRef.current;
      const currentFadeFactor =
        remSec !== null && remSec <= 8 ? Math.max(0.02, remSec / 8) : 1;
      const canEmitAudio = audioEnabledRef.current && !audioArbiter.isMuted();

      if (modeNow === 'STANDARD') {
        const ps = pacerStateRef.current;
        const cfg = breathConfigRef.current;
        const cSec = cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut;
        const rate = cSec > 0 ? 60 / cSec : 6;
        const ie = cfg.inhale > 0 ? cfg.exhale / cfg.inhale : 1;

        if (isPacerRunningRef.current) {
          const p = Math.max(0, Math.min(1, ps.progress));
          let scale = 0.45;
          let hex = '#06b6d4';
          if (ps.phase === 'Inhale') {
            scale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
            hex = '#06b6d4';
          } else if (ps.phase === 'Hold (Full)') {
            scale = 1.0;
            hex = '#f59e0b';
          } else if (ps.phase === 'Exhale') {
            scale = 0.30 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.70;
            hex = '#10b981';
          } else {
            scale = 0.30;
            hex = '#a855f7';
          }
          lv.phaseLabel = ps.phase;
          lv.targetScale = scale;
          lv.countdownText = `${Math.max(0, ps.timeLeft).toFixed(1)} s`;
          lv.subCaption = isIntuitiveRef.current
            ? `${rate.toFixed(1)} breaths/min`
            : `${rate.toFixed(1)} BPM · ${(rate / 60).toFixed(3)} Hz`;
          lv.accentHex = hex;
          lv.cycleFrac = Math.max(0, Math.min(1, ps.totalProgress));
          lv.progress = p;
        } else {
          lv.phaseLabel = isIntuitiveRef.current ? 'Ready to Breathe' : 'Ready';
          lv.targetScale = 0.46;
          lv.countdownText = `${cSec.toFixed(1)} s`;
          lv.subCaption = isIntuitiveRef.current
            ? `${rate.toFixed(1)} breaths/min`
            : `${rate.toFixed(1)} BPM · 1:${ie.toFixed(1)} I:E`;
          lv.accentHex = '#06b6d4';
          lv.cycleFrac = 0;
          lv.progress = 0;
        }

        breathSessionBridge.publish({
          mode: 'STANDARD',
          modeLabel: 'Standard',
          isRunning: isPacerRunningRef.current,
          phaseLabel: lv.phaseLabel,
          orbScale: lv.targetScale,
          progress: lv.progress,
          timeText: lv.countdownText,
          metaText: `${rate.toFixed(1)}/m`,
          rateBpm: rate,
          accentHex: lv.accentHex,
          sessionRemainingSec: remSec,
          fadeFactor: currentFadeFactor,
          onToggleRun: () => togglePacerRef.current(),
          onSetRateBpm: handleExternalSetRateBpm,
          secondaryAction: null
        });
        return;
      }

      if (modeNow === 'COMPOSER') {
        const curBlocks = blocksRef.current;
        const total = Math.max(4, curBlocks.reduce((a, b) => Math.max(a, b.startTime + b.duration), 0));

        if (isComposerPlayingRef.current && curBlocks.length > 0) {
          const t = ((perfNow - eng.composerStartMs) / 1000) % total;
          eng.composerTimeSec = t;
          if (perfNow - eng.lastUiSyncMs > 70) {
            eng.lastUiSyncMs = perfNow;
            setComposerPlayhead(t);
          }

          const blk = curBlocks.find(b => t >= b.startTime && t < b.startTime + b.duration);
          if (blk) {
            const p = Math.max(0, Math.min(1, (t - blk.startTime) / blk.duration));
            const rem = blk.duration - (t - blk.startTime);
            lv.phaseLabel = BLOCK_META[blk.type].label;
            lv.accentHex = BLOCK_META[blk.type].color;
            lv.countdownText = `${rem.toFixed(1)} s`;
            lv.subCaption = `Loop ${t.toFixed(1)} / ${total.toFixed(1)} s`;
            lv.cycleFrac = t / total;
            lv.progress = p;
            if (blk.type === 'INHALE') lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
            else if (blk.type === 'HOLD_FULL') lv.targetScale = 1.0;
            else if (blk.type === 'EXHALE') lv.targetScale = 0.30 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.70;
            else lv.targetScale = 0.30;

            if (canEmitAudio) {
              breathAudioEngine.update(blk.type, p, audioConfigRef.current);
            }
          } else {
            lv.phaseLabel = 'Rest Gap';
            lv.targetScale = 0.30;
            lv.accentHex = '#64748b';
            lv.countdownText = `${t.toFixed(1)} s`;
            lv.subCaption = `Loop ${total.toFixed(1)} s`;
            lv.cycleFrac = t / total;
            lv.progress = 0;
            if (canEmitAudio) {
              breathAudioEngine.update('IDLE', 0, audioConfigRef.current);
            }
          }
        } else {
          lv.phaseLabel = isIntuitiveRef.current ? 'Custom Rhythm' : 'Composer Idle';
          lv.targetScale = 0.44;
          lv.accentHex = '#06b6d4';
          lv.countdownText = `${total.toFixed(1)} s`;
          lv.subCaption = `${curBlocks.length} blocks`;
          lv.cycleFrac = 0;
          lv.progress = 0;
        }

        breathSessionBridge.publish({
          mode: 'COMPOSER',
          modeLabel: 'Composer',
          isRunning: isComposerPlayingRef.current,
          phaseLabel: lv.phaseLabel,
          orbScale: lv.targetScale,
          progress: lv.progress,
          timeText: lv.countdownText,
          metaText: `Composer · ${total.toFixed(0)}s`,
          accentHex: lv.accentHex,
          sessionRemainingSec: remSec,
          fadeFactor: currentFadeFactor,
          onToggleRun: toggleComposerPlayback,
          onSetRateBpm: handleExternalSetRateBpm,
          secondaryAction: null
        });
        return;
      }

      if (modeNow === 'CADUCEUS') {
        const gPhase = eng.goldenPhase;
        const elSec = (perfNow - eng.goldenStartMs) / 1000;

        if (gPhase === 'USER_INHALE') {
          const p = Math.min(1, elSec / 12);
          lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
          lv.phaseLabel = 'Measuring Inhale';
          lv.accentHex = '#06b6d4';
          lv.countdownText = `${elSec.toFixed(1)} s`;
          lv.subCaption = 'Release to begin Φ cascade';
          lv.cycleFrac = p;
          lv.progress = p;
          if (canEmitAudio) {
            breathAudioEngine.update('USER_INHALE', p, audioConfigRef.current);
          }
        } else if (gPhase !== 'IDLE') {
          const steps = eng.goldenSteps;
          const curStep = steps[eng.goldenStepIdx];
          const dur = Math.max(0.5, eng.goldenDuration);
          const p = Math.min(1, elSec / dur);
          const rem = Math.max(0, dur - elSec);
          lv.cycleFrac = steps.length > 0 ? (eng.goldenStepIdx + p) / steps.length : p;
          lv.progress = p;

          if (gPhase === 'INHALE') {
            lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
            lv.phaseLabel = 'Inhale';
            lv.accentHex = '#06b6d4';
          } else if (gPhase === 'EXHALE') {
            lv.targetScale = 0.30 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.70;
            lv.phaseLabel = 'Exhale';
            lv.accentHex = '#10b981';
          } else {
            lv.targetScale = 0.30;
            lv.phaseLabel = 'Still Point';
            lv.accentHex = '#f59e0b';
          }

          lv.countdownText = `${rem.toFixed(1)} s`;
          const legLabel = curStep?.leg === 'STILL' ? 'Zero Point' : curStep?.leg === 'UP' ? '× Φ' : '÷ Φ';
          lv.subCaption = `Step ${eng.goldenStepIdx + 1}/${Math.max(1, steps.length)} · ${legLabel}`;

          if (canEmitAudio) {
            breathAudioEngine.update(gPhase, p, audioConfigRef.current);
          }

          if (elSec >= dur) {
            if (gPhase === 'INHALE' && curStep && curStep.kind === 'BREATH') {
              eng.goldenPhase = 'EXHALE';
              eng.goldenStartMs = perfNow;
              eng.goldenDuration = curStep.exhaleSec;
              setGoldenPhase('EXHALE');
            } else {
              const nextIdx = eng.goldenStepIdx + 1;
              if (nextIdx < steps.length) {
                const nextStep = steps[nextIdx];
                eng.goldenStepIdx = nextIdx;
                eng.goldenStartMs = perfNow;
                setActiveStepIdx(nextIdx);
                if (nextStep.kind === 'STILL') {
                  eng.goldenPhase = 'HOLD';
                  eng.goldenDuration = nextStep.stillSec;
                  setGoldenPhase('HOLD');
                } else {
                  eng.goldenPhase = 'INHALE';
                  eng.goldenDuration = nextStep.inhaleSec;
                  eng.goldenBreathCount += 1;
                  setGoldenPhase('INHALE');
                  setBreathIndex(eng.goldenBreathCount);
                }
              } else if (isLoopingRef.current && steps.length > 0) {
                const first = steps[0];
                eng.goldenStepIdx = 0;
                eng.goldenStartMs = perfNow;
                eng.goldenBreathCount = 1;
                setActiveStepIdx(0);
                setBreathIndex(1);
                if (first.kind === 'STILL') {
                  eng.goldenPhase = 'HOLD';
                  eng.goldenDuration = first.stillSec;
                  setGoldenPhase('HOLD');
                } else {
                  eng.goldenPhase = 'INHALE';
                  eng.goldenDuration = first.inhaleSec;
                  setGoldenPhase('INHALE');
                }
              } else {
                eng.goldenPhase = 'IDLE';
                eng.goldenStepIdx = -1;
                setGoldenPhase('IDLE');
                setActiveStepIdx(-1);
                setBreathIndex(0);
                breathAudioEngine.stop();
              }
            }
          }
        } else {
          lv.phaseLabel = isIntuitiveRef.current ? 'Golden Wave' : 'Caduceus Ready';
          lv.targetScale = 0.45;
          lv.accentHex = '#a855f7';
          lv.countdownText = `${effectiveCaduceusSeed.toFixed(effectiveCaduceusSeed % 1 === 0 ? 0 : 1)} s`;
          lv.subCaption = `${caduceusStepsRef.current.length} steps · Φ = ${PHI.toFixed(3)}`;
          lv.cycleFrac = 0;
          lv.progress = 0;
        }

        breathSessionBridge.publish({
          mode: 'CADUCEUS',
          modeLabel: 'Φ Caduceus',
          isRunning: gPhase !== 'IDLE',
          phaseLabel: lv.phaseLabel,
          orbScale: lv.targetScale,
          progress: lv.progress,
          timeText: lv.countdownText,
          metaText: gPhase !== 'IDLE' ? `Φ ${eng.goldenStepIdx + 1}/${Math.max(1, eng.goldenSteps.length)}` : 'Φ Caduceus',
          accentHex: lv.accentHex,
          sessionRemainingSec: remSec,
          fadeFactor: currentFadeFactor,
          onToggleRun: () => {
            if (eng.goldenPhase === 'IDLE') startGoldenCascade();
            else stopAllLocalEngines();
          },
          onSetRateBpm: handleExternalSetRateBpm,
          secondaryAction: null
        });
        return;
      }

      // RETENTION (Wim Hof Charge -> Empty-Lung Hold Stopwatch -> Recovery Hold)
      const rPhase = eng.retPhase;
      const rCfg = retConfigRef.current;
      const elSec = (perfNow - eng.retStartMs) / 1000;

      if (rPhase === 'CHARGE_IN') {
        const dur = rCfg.chargePaceSec * 0.56;
        const p = Math.min(1, elSec / dur);
        lv.phaseLabel = 'Charge In';
        lv.targetScale = 0.32 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.68;
        lv.accentHex = '#06b6d4';
        lv.countdownText = `${eng.retBreathNum} / ${rCfg.chargeTarget}`;
        lv.subCaption = `Round ${rCfg.roundNum} · Deep nasal/mouth charge`;
        lv.cycleFrac = eng.retBreathNum / Math.max(1, rCfg.chargeTarget);
        lv.progress = p;
        if (canEmitAudio) breathAudioEngine.update('CHARGE_IN', p, audioConfigRef.current);

        if (elSec >= dur) {
          eng.retPhase = 'CHARGE_OUT';
          eng.retStartMs = perfNow;
          setRetPhase('CHARGE_OUT');
        }
      } else if (rPhase === 'CHARGE_OUT') {
        const dur = rCfg.chargePaceSec * 0.44;
        const p = Math.min(1, elSec / dur);
        lv.phaseLabel = 'Let Go';
        lv.targetScale = 0.36 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.64;
        lv.accentHex = '#10b981';
        lv.countdownText = `${eng.retBreathNum} / ${rCfg.chargeTarget}`;
        lv.subCaption = `Round ${rCfg.roundNum} · Relax exhale`;
        lv.cycleFrac = eng.retBreathNum / Math.max(1, rCfg.chargeTarget);
        lv.progress = p;
        if (canEmitAudio) breathAudioEngine.update('CHARGE_OUT', p, audioConfigRef.current);

        if (elSec >= dur) {
          if (eng.retBreathNum >= rCfg.chargeTarget) {
            eng.retPhase = 'RETENTION';
            eng.retStartMs = perfNow;
            eng.retHoldSec = 0;
            setRetPhase('RETENTION');
            setRetHoldElapsedSec(0);
          } else {
            eng.retBreathNum += 1;
            eng.retPhase = 'CHARGE_IN';
            eng.retStartMs = perfNow;
            setRetBreathCount(eng.retBreathNum);
            setRetPhase('CHARGE_IN');
          }
        }
      } else if (rPhase === 'RETENTION') {
        const held = Math.floor(elSec);
        if (perfNow - eng.lastUiSyncMs > 200) {
          eng.lastUiSyncMs = perfNow;
          setRetHoldElapsedSec(held);
        }
        lv.phaseLabel = 'Empty Hold';
        lv.targetScale = 0.30;
        lv.accentHex = '#a855f7';
        lv.countdownText = formatTimer(elSec);
        lv.subCaption = `Round ${rCfg.roundNum} · Tap Recovery when ready`;
        lv.cycleFrac = Math.min(1, elSec / 180);
        lv.progress = (elSec % 60) / 60;
        if (canEmitAudio) breathAudioEngine.update('RETENTION', 0, audioConfigRef.current);
      } else if (rPhase === 'RECOVERY_IN') {
        const dur = 2.6;
        const p = Math.min(1, elSec / dur);
        lv.phaseLabel = 'Recovery Inhale';
        lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
        lv.accentHex = '#06b6d4';
        lv.countdownText = `${Math.max(0, dur - elSec).toFixed(1)} s`;
        lv.subCaption = 'Fill lungs fully';
        lv.cycleFrac = p;
        lv.progress = p;
        if (canEmitAudio) breathAudioEngine.update('RECOVERY_IN', p, audioConfigRef.current);

        if (elSec >= dur) {
          eng.retPhase = 'RECOVERY_HOLD';
          eng.retStartMs = perfNow;
          setRetPhase('RECOVERY_HOLD');
        }
      } else if (rPhase === 'RECOVERY_HOLD') {
        const dur = rCfg.recoveryHoldSec;
        const p = Math.min(1, elSec / dur);
        const rem = Math.max(0, dur - elSec);
        lv.phaseLabel = 'Recovery Hold';
        lv.targetScale = 1.0;
        lv.accentHex = '#f59e0b';
        lv.countdownText = `${rem.toFixed(1)} s`;
        lv.subCaption = `Hold full · Held ${formatTimer(eng.retHoldSec)}`;
        lv.cycleFrac = p;
        lv.progress = p;
        if (canEmitAudio) breathAudioEngine.update('RECOVERY_HOLD', p, audioConfigRef.current);

        if (elSec >= dur) {
          recordRetentionRound({
            id: `ret_${Date.now()}`,
            round: rCfg.roundNum,
            chargeBreaths: Math.max(1, eng.retBreathNum),
            holdSec: eng.retHoldSec,
            recoverySec: dur,
            timestamp: Date.now()
          });
          setRetRoundNum(r => r + 1);
          if (canEmitAudio && sensoryMasterVolRef.current > 0.01) {
            breathAudioEngine.playClosingBowl({
              ...audioConfigRef.current,
              chimeVolume: (audioConfigRef.current.chimeVolume ?? 0.6) * sensoryMasterVolRef.current
            });
          }
          eng.retPhase = 'IDLE';
          setRetPhase('IDLE');
          breathAudioEngine.stop();
        }
      } else {
        lv.phaseLabel = 'Retention Ready';
        lv.targetScale = 0.45;
        lv.accentHex = '#f97316';
        lv.countdownText = `${rCfg.chargeTarget} br`;
        lv.subCaption = `Round ${rCfg.roundNum} · Charge -> Hold -> ${rCfg.recoveryHoldSec}s`;
        lv.cycleFrac = 0;
        lv.progress = 0;
      }

      breathSessionBridge.publish({
        mode: 'RETENTION',
        modeLabel: 'Retention',
        isRunning: rPhase !== 'IDLE',
        phaseLabel: lv.phaseLabel,
        orbScale: lv.targetScale,
        progress: lv.progress,
        timeText: lv.countdownText,
        metaText:
          rPhase !== 'IDLE'
            ? `R${rCfg.roundNum} · ${rPhase === 'RETENTION' ? 'Hold' : `${eng.retBreathNum}/${rCfg.chargeTarget}`}`
            : 'Retention',
        accentHex: lv.accentHex,
        sessionRemainingSec: remSec,
        fadeFactor: currentFadeFactor,
        onToggleRun: () => {
          if (eng.retPhase === 'IDLE') startRetentionRound();
          else stopAllLocalEngines();
        },
        onSetRateBpm: handleExternalSetRateBpm,
        secondaryAction:
          rPhase === 'RETENTION' ? { label: 'Recover', onClick: triggerRecoveryBreath } : null
      });
    },
    [
      effectiveCaduceusSeed,
      handleExternalSetRateBpm,
      toggleComposerPlayback,
      startGoldenCascade,
      stopAllLocalEngines,
      startRetentionRound,
      triggerRecoveryBreath,
      recordRetentionRound
    ]
  );

  // Idle bridge publication (ZERO rAF when idle, preserves handleExternalSetRateBpm across ALL 4 modes)
  useEffect(() => {
    if (!isPowered || isAnyRunning) return;
    evaluateAndPublishBridgeStep(performance.now());
  }, [
    isPowered,
    isAnyRunning,
    studioMode,
    breathConfig,
    blocks,
    effectiveCaduceusSeed,
    caduceusSteps,
    retChargeTarget,
    retRoundNum,
    retRecoveryHoldSec,
    sessionRemainingSec,
    isIntuitive,
    evaluateAndPublishBridgeStep
  ]);

  // Active headless 22 fps engine + dock pill bridge (runs ONLY while actively running & powered)
  useEffect(() => {
    if (!isPowered || !isAnyRunning) return;
    let rafId = 0;
    let lastTick = 0;

    const stepEngine = (perfNow: number) => {
      rafId = requestAnimationFrame(stepEngine);
      if (perfNow - lastTick < 45) return; // ~22fps headless state + audio driver
      lastTick = perfNow;
      evaluateAndPublishBridgeStep(perfNow);
    };

    evaluateAndPublishBridgeStep(performance.now());
    rafId = requestAnimationFrame(stepEngine);
    return () => cancelAnimationFrame(rafId);
  }, [isPowered, isAnyRunning, evaluateAndPublishBridgeStep]);

  // --- SUPERFLUID 60 FPS COSINE-EASED BREATH ORB RENDERER (pure visual consumer) ---
  const drawBreathOrb = useCallback(({ ctx, width, height, elapsed, dt }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));
    const modeNow = studioModeRef.current;
    const anim = orbAnimRef.current;
    const lv = liveVisualRef.current;

    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height * 0.47;
    const maxR = Math.max(32, Math.min(width * 0.34, (height - 48) * 0.42));
    const minR = maxR * 0.30;

    const isIdle =
      (modeNow === 'STANDARD' && !isPacerRunningRef.current) ||
      (modeNow === 'COMPOSER' && !isComposerPlayingRef.current) ||
      (modeNow === 'CADUCEUS' && engineRef.current.goldenPhase === 'IDLE') ||
      (modeNow === 'RETENTION' && engineRef.current.retPhase === 'IDLE');

    const targetScale = isIdle
      ? lv.targetScale + Math.sin(elapsed * 1.1) * 0.03
      : lv.targetScale;

    // Critically-damped spring for liquid-smooth 60fps expansion/contraction
    const omega = 9.0;
    const acc = omega * omega * (targetScale - anim.scale) - 2 * omega * anim.scaleVel;
    anim.scaleVel += acc * safeDt;
    anim.scale = Math.max(0.24, Math.min(1.06, anim.scale + anim.scaleVel * safeDt));

    // Smooth RGB color crossfade
    const [tr, tg, tb] = hexToRgb(lv.accentHex);
    const colEase = 1 - Math.exp(-5.0 * safeDt);
    anim.r += (tr - anim.r) * colEase;
    anim.g += (tg - anim.g) * colEase;
    anim.b += (tb - anim.b) * colEase;
    const rc = Math.round(anim.r);
    const gc = Math.round(anim.g);
    const bc = Math.round(anim.b);
    const colRgb = `rgb(${rc}, ${gc}, ${bc})`;
    // Deepen phase label color slightly in light mode for crisp readability
    const labelRgb = dark
      ? colRgb
      : `rgb(${Math.round(rc * 0.72)}, ${Math.round(gc * 0.72)}, ${Math.round(bc * 0.72)})`;

    const cleanCoherence =
      hasLiveBioRef.current && !signalNoisyRef.current ? coherenceRef.current : 0;
    const targetCohGlow = Math.max(0, Math.min(1, (cleanCoherence - 55) / 35));
    anim.coherenceGlow += (targetCohGlow - anim.coherenceGlow) * (1 - Math.exp(-2.5 * safeDt));

    // Outer calibration + cycle progress ring
    const ringColor = dark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.14)';
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 6, 0, Math.PI * 2);
    ctx.stroke();

    if (lv.cycleFrac > 0.002) {
      ctx.beginPath();
      ctx.arc(cx, cy, maxR + 6, -Math.PI / 2, -Math.PI / 2 + lv.cycleFrac * Math.PI * 2);
      ctx.strokeStyle = `rgba(${rc}, ${gc}, ${bc}, ${dark ? 0.78 : 0.85})`;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Inner Phi reference ring
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, maxR / PHI, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle golden spiral petals in Caduceus mode
    if (modeNow === 'CADUCEUS') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(elapsed * 0.22);
      ctx.strokeStyle = dark ? 'rgba(168,85,247,0.22)' : 'rgba(126,34,206,0.22)';
      ctx.lineWidth = 1;
      for (let arm = 0; arm < 2; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const theta = (i / 80) * Math.PI * 3 + arm * Math.PI;
          const sr = Math.min(maxR, 4 * Math.exp(0.19 * (i / 80) * Math.PI * 3));
          const x = Math.cos(theta) * sr;
          const y = Math.sin(theta) * sr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle HRV Coherence golden halo (clean signal only)
    const r = Math.max(minR, anim.scale * maxR);
    if (anim.coherenceGlow > 0.05) {
      const haloR = r + 18;
      const hGrad = ctx.createRadialGradient(cx, cy, r * 0.75, cx, cy, haloR);
      hGrad.addColorStop(0, `rgba(251, 191, 36, ${(0.2 * anim.coherenceGlow).toFixed(3)})`);
      hGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Concentric soft ocean-wave breath rings
    for (let w = 1; w <= 2; w++) {
      const wr = r * (1 - w * 0.22);
      if (wr > 12) {
        ctx.beginPath();
        ctx.arc(cx, cy, wr, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rc}, ${gc}, ${bc}, ${(0.24 - w * 0.06).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Liquid active breath orb
    const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    grad.addColorStop(0, `rgba(${rc}, ${gc}, ${bc}, ${dark ? 0.42 : 0.30})`);
    grad.addColorStop(0.68, `rgba(${rc}, ${gc}, ${bc}, ${dark ? 0.16 : 0.14})`);
    grad.addColorStop(1, `rgba(${rc}, ${gc}, ${bc}, 0.04)`);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = colRgb;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Center typography
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
    const numFontPx = Math.max(14, Math.min(22, r * 0.36));
    ctx.font = `600 ${numFontPx.toFixed(1)}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.fillText(lv.countdownText, cx, cy - 7, Math.max(44, r * 1.56));

    ctx.fillStyle = labelRgb;
    const labelFontPx = Math.max(8, Math.min(10.5, r * 0.19));
    ctx.font = `600 ${labelFontPx.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(lv.phaseLabel.toUpperCase(), cx, cy + 12, Math.max(44, r * 1.56));

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(lv.subCaption, cx, Math.min(height - 10, cy + maxR + 20));
  }, []);

  const activeNoiseMeta =
    NOISE_PROFILE_MAP[audioConfig.noiseType || 'brown'] || NOISE_PROFILE_MAP.brown;

  const coachingText = useMemo(() => {
    if (sessionCompletedNotice) {
      return `${sessionCompletedNotice} — ocean waves faded gently with a closing Tibetan bowl. Notice the warmth and stillness in your chest.`;
    }
    if (signalNoisy && isSignalFresh) {
      return isIntuitive
        ? 'Sensor signal looks noisy right now — keep breathing calmly while Auto-Pace and wave records pause until contact steadies.'
        : 'SQI gate active (>20% artifact rate or rejected epoch): HRV Auto-Pace nudges and Osc+ peak logging are paused until clean beat detection resumes.';
    }
    if (studioMode === 'RETENTION') {
      if (retPhase === 'RETENTION') {
        return 'Relax completely on empty lungs. Stay calm and watch the timer — tap Take Recovery Breath whenever you feel the first gentle urge.';
      }
      return isIntuitive
        ? 'Practice seated or lying down (never in water or driving). Complete the rhythmic breaths, exhale softly, and relax into the empty hold.'
        : 'Hyperventilation-retention protocol lowers PaCO2 transiently to extend empty-lung apnea, followed by a 15s full-lung recovery squeeze. Practice seated/supine only.';
    }
    if (isAnyRunning) {
      if (hasLiveBio && coherenceScore >= 70) {
        if (isIntuitive) {
          return `Steady rhythm — your heart calm is at ${Math.round(coherenceScore)}%. Keep breathing softly with the ${activeNoiseMeta.shortLabel.toLowerCase()} wave.`;
        }
        return `Strong baroreflex entrainment (${Math.round(coherenceScore)}% HRV coherence at ${targetBpm.toFixed(1)} BPM); maintain unforced nasal transitions.`;
      }
      if (isIntuitive) {
        return 'Breathe smoothly through your nose as the circle opens; let the exhale fall out like a receding ocean wave.';
      }
      return `Pacing at ${targetBpm.toFixed(1)} BPM (${(targetBpm / 60).toFixed(3)} Hz · I:E 1:${ieRatio.toFixed(1)}); allow 60-90 seconds for vagal RSA amplitude to build.`;
    }
    if (isIntuitive) {
      return 'Pick a calm pace, choose your ocean wave color (Brown, Green, Pink, Blue), set a fade-out timer if desired, or dock to the floating pill anytime.';
    }
    return 'Target 4.5-6.5 BPM (0.075-0.11 Hz) for arterial baroreflex resonance, enable HRV Auto-Pace to optimize live, or compose custom multi-phase routines.';
  }, [
    sessionCompletedNotice,
    signalNoisy,
    isSignalFresh,
    studioMode,
    retPhase,
    isAnyRunning,
    hasLiveBio,
    coherenceScore,
    activeNoiseMeta.shortLabel,
    targetBpm,
    ieRatio,
    isIntuitive
  ]);

  // High-contrast light/dark tone helpers
  const activeCyanCls = isDarkMode
    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
    : 'border-cyan-500 bg-cyan-50 text-cyan-800';
  const activeEmeraldCls = isDarkMode
    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
    : 'border-emerald-500 bg-emerald-50 text-emerald-800';
  const activeAmberCls = isDarkMode
    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
    : 'border-amber-500 bg-amber-50 text-amber-800';
  const activePurpleCls = isDarkMode
    ? 'border-purple-500/50 bg-purple-500/15 text-purple-300'
    : 'border-purple-500 bg-purple-50 text-purple-800';
  const activeOrangeCls = isDarkMode
    ? 'border-orange-500/60 bg-orange-500/15 text-orange-300'
    : 'border-orange-500 bg-orange-50 text-orange-800';
  const mutedTextCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongTextCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  const hasChestResp = Number.isFinite(chestRespBpm ?? NaN) && (chestRespBpm as number) > 0;
  const rmssdSublabel = useMemo(() => {
    if (!hasLiveBio) return 'Awaiting sensor';
    if (!pacerBioStats.isRmssdWarmupReady) {
      return `${pacerBioStats.cleanBeatCount}/${MIN_RMSSD_BEATS} clean beats`;
    }
    const parts: string[] = [];
    if (oscRmssdTrendDelta !== null) {
      parts.push(`Rest ${oscRmssdTrendDelta >= 0 ? '+' : ''}${oscRmssdTrendDelta} ms`);
    } else if (coherenceScore > 0 && !signalNoisy) {
      parts.push(`${Math.round(coherenceScore)}% ${isIntuitive ? 'calm' : 'coh'}`);
    }
    if (hasChestResp) {
      parts.push(`Chest ${(chestRespBpm as number).toFixed(1)}/m`);
    }
    return parts.length > 0 ? parts.join(' · ') : '30-beat clean NN tail';
  }, [
    hasLiveBio,
    pacerBioStats.isRmssdWarmupReady,
    pacerBioStats.cleanBeatCount,
    oscRmssdTrendDelta,
    coherenceScore,
    signalNoisy,
    isIntuitive,
    hasChestResp,
    chestRespBpm
  ]);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={lensCopy.title}
      subtitle={lensCopy.subtitles[studioMode]}
      icon={<Wind className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      theme={theme}
      mode={mode}
      isDarkMode={isDarkMode}
      headerContent={
        !isPacerDocked ? (
          <HeaderStatusReadout
            label={
              studioMode === 'STANDARD'
                ? 'Pace'
                : studioMode === 'COMPOSER'
                  ? 'Loop'
                  : studioMode === 'CADUCEUS'
                    ? 'Φ'
                    : 'Hold'
            }
            value={
              studioMode === 'STANDARD'
                ? `${targetBpm.toFixed(1)}/m`
                : studioMode === 'COMPOSER'
                  ? `${loopDurationSeconds}s`
                  : studioMode === 'CADUCEUS'
                    ? breathIndex > 0
                      ? `S${activeStepIdx + 1}`
                      : `${effectiveCaduceusSeed}s`
                    : retPhase === 'RETENTION'
                      ? formatTimer(retHoldElapsedSec)
                      : bestRetentionSec > 0
                        ? `PB ${formatTimer(bestRetentionSec)}`
                        : `R${retRoundNum}`
            }
            accentColor={isAnyRunning ? (isDarkMode ? '#22d3ee' : '#0e7490') : '#94a3b8'}
          />
        ) : undefined
      }
      coachingPrefix={isIntuitive ? undefined : lensCopy.coachingPrefix}
      coachingAccentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
      coachingCue={isIntuitive ? undefined : coachingText}
      audioOverride={{
        active: effectiveAudioActive,
        onToggle: handleToggleAudio,
        onStop: handleStopAudio,
        onPreempt: handleStopAudio,
        reportInRail: effectiveAudioActive && isAnyRunning,
        profileLabel: `${activeNoiseMeta.label} Ocean Wave & Chimes`,
        tuningSummary: isMasterMuted
          ? 'Master muted'
          : isAnyRunning
            ? `${activeNoiseMeta.shortLabel} wave · ${studioMode.toLowerCase()} · ${Math.round(sensoryMasterVol * 100)}%`
            : isIntuitive
              ? 'Ready · press Start to hear the ocean breath sound'
              : 'Armed · Press Start to hear ocean breath waves'
      }}
    >
      {isPacerDocked ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-4 rounded-lg border border-dashed min-w-0 ${
            isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs min-w-0">
            <Wind size={16} className={isDarkMode ? 'text-cyan-400 shrink-0' : 'text-cyan-700 shrink-0'} />
            <span className="break-words">
              Breath Studio ({studioMode === 'STANDARD' ? `${targetBpm.toFixed(1)}/m` : studioMode}) is docked to the floating bottom pill ({activeNoiseMeta.label}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsPacerDocked(false)}
            className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors shrink-0 ${
              isDarkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 hover:bg-slate-100 text-slate-900'
            }`}
          >
            Restore Full Studio
          </button>
        </div>
      ) : isIntuitive ? (
        <PacerIntuitiveBento
          studioMode={studioMode}
          onSelectStudioMode={handleModeSwitch}
          breathConfig={breathConfig}
          onUpdateBreathConfig={patch => setBreathConfig(prev => ({ ...prev, ...patch }))}
          presets={STANDARD_PRESETS.map(p => ({
            id: p.id,
            label: p.intuitiveLabel,
            inhale: p.inhale,
            holdIn: p.holdIn,
            exhale: p.exhale,
            holdOut: p.holdOut
          }))}
          activePresetId={activePresetId}
          targetBpm={targetBpm}
          resonantFreq={resonantFreq}
          inSweetSpot={inSweetSpot}
          biofeedbackOn={biofeedbackOn}
          biofeedbackNote={biofeedbackNote}
          onToggleBiofeedback={() => {
            setBiofeedbackOn(v => !v);
            setBiofeedbackNote(signalNoisy ? 'Paused - signal noise' : 'Listening...');
          }}
          onSyncToResonantFreq={syncToResonantFreq}
          hasLiveBio={hasLiveBio}
          signalNoisy={signalNoisy}
          coherenceScore={coherenceScore}
          bpm={bpm}
          rrIntervals={rrIntervals}
          liveOscAmpBpm={liveOscAmpBpm}
          isOscWarmupReady={pacerBioStats.isOscWarmupReady}
          isAnyRunning={isAnyRunning}
          completedBreaths={completedBreaths}
          sessionSec={sessionSec}
          sessionRemainingSec={sessionRemainingSec}
          sessionCompletedNotice={sessionCompletedNotice}
          timerOptions={SESSION_TIMER_OPTIONS}
          targetMinutes={targetMinutes}
          onSelectTargetMinutes={setTargetMinutes}
          audioConfig={audioConfig}
          setAudioConfig={setAudioConfig}
          effectiveAudioActive={effectiveAudioActive}
          isMasterMuted={isMasterMuted}
          isToneOn={isToneOn}
          isChimeOn={isChimeOn}
          showAudioSettings={showAudioSettings}
          sensoryMasterVol={sensoryMasterVol}
          audioNotice={audioNotice}
          onToggleAudio={handleToggleAudio}
          onToggleTone={toggleTone}
          onToggleChime={toggleChime}
          onToggleAudioSettings={() => setShowAudioSettings(!showAudioSettings)}
          onSelectNoiseColor={selectNoiseColor}
          onStartStopPrimary={studioMode === 'STANDARD' ? togglePacer : toggleComposerPlayback}
          onDockPacer={() => setIsPacerDocked(true)}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onDrawBreathOrb={drawBreathOrb}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          nonStandardControls={
            studioMode === 'COMPOSER' ? (
              <div className="space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'COHERENT', label: '5.5s Sync' },
                      { id: 'SIGH', label: 'Deep Sigh' },
                      { id: 'BOX', label: 'Box 4s' },
                      { id: '478', label: '4-7-8' },
                      { id: 'RAMP', label: 'Calm Ramp' },
                      { id: 'WIMHOF', label: 'Energize' }
                    ] as const
                  ).map(preset => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => loadComposerPreset(preset.id)}
                      className={`px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isDarkMode
                          ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-teal-500/40'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={appendBlockToEnd}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                      isDarkMode
                        ? 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                        : 'border-teal-400 bg-teal-50 text-teal-800'
                    }`}
                  >
                    <Plus size={11} /> Add
                  </button>
                  <button
                    type="button"
                    onClick={packBlocksGapless}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                      isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <AlignHorizontalJustifyStart size={11} /> Pack
                  </button>
                  <button
                    type="button"
                    onClick={duplicateSequence}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                      isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <Copy size={11} /> x2
                  </button>
                  <button
                    type="button"
                    onClick={undoBlocks}
                    disabled={undoStack.length === 0}
                    className={`p-1.5 rounded border disabled:opacity-40 ${
                      isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-300 bg-white text-slate-700'
                    }`}
                    title="Undo"
                  >
                    <Undo2 size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsComposerPlaying(false);
                      setSelectedBlockId(null);
                      commitBlocks(() => []);
                    }}
                    className={`p-1.5 rounded border ${
                      isDarkMode ? 'border-rose-500/30 text-rose-400' : 'border-rose-300 bg-white text-rose-700'
                    }`}
                    title="Clear timeline"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
                <BreathDawTimeline
                  blocks={blocks}
                  onChangeBlocks={setBlocks}
                  onPushUndo={pushUndoSnapshot}
                  playheadSec={composerPlayhead}
                  isPlaying={isComposerPlaying}
                  onScrub={handleScrubComposer}
                  selectedBlockId={selectedBlockId}
                  onSelectBlock={setSelectedBlockId}
                  onSelectType={setSelectedType}
                  isDarkMode={isDarkMode}
                />
                <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${mutedTextCls}`}>
                  <span>Loop {loopDurationSeconds.toFixed(1)}s{composerStats.avgBpm > 0 ? ` · ${composerStats.avgBpm.toFixed(1)}/m` : ''}</span>
                  <span className="font-sans">Drag lanes to draw · Click to adjust</span>
                </div>
              </div>
            ) : studioMode === 'CADUCEUS' ? (
              <div className="space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className={`inline-flex flex-wrap p-0.5 rounded-lg border ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
                    {(
                      [
                        { id: 'DOWN' as const, label: 'Wind Down' },
                        { id: 'HOURGLASS' as const, label: 'Hourglass' },
                        { id: 'UP' as const, label: 'Wake Up' }
                      ] as const
                    ).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => handleSelectGoldenDirection(opt.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                          goldenDirection === opt.id
                            ? isDarkMode
                              ? 'bg-teal-600 text-white'
                              : 'bg-teal-600 text-white'
                            : mutedTextCls
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setGoldenIeMode(goldenIeMode === '1:1' ? 'PHI' : '1:1')}
                      disabled={goldenPhase !== 'IDLE'}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
                        isDarkMode ? 'border-slate-700 text-slate-200' : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {goldenIeMode === '1:1' ? 'Even' : 'Longer Out-Breath'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsLooping(l => !l)}
                      className={`px-2 py-1 rounded-md border text-[11px] font-semibold ${
                        isLooping ? activeEmeraldCls : isDarkMode ? 'border-slate-700 text-slate-400' : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {isLooping ? 'Loop' : 'Once'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Starting Pace</div>
                    <div className="grid grid-cols-4 gap-1">
                      {(goldenDirection === 'UP' ? [2, 3, 5, 8] : [5, 8, 13, 21]).map(sec => (
                        <button
                          key={sec}
                          type="button"
                          disabled={goldenPhase !== 'IDLE'}
                          onClick={() => {
                            setMeasuredSeedSec(null);
                            setStartFib(sec);
                          }}
                          className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                            measuredSeedSec === null && startFib === sec
                              ? activeCyanCls
                              : isDarkMode
                                ? 'border-slate-800 text-slate-400'
                                : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Quiet Pause</div>
                    <div className="grid grid-cols-4 gap-1">
                      {[3, 5, 8, 13].map(sp => (
                        <button
                          key={sp}
                          type="button"
                          disabled={goldenPhase !== 'IDLE'}
                          onClick={() => setStillPointSec(sp)}
                          className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                            stillPointSec === sp
                              ? activeAmberCls
                              : isDarkMode
                                ? 'border-slate-800 text-slate-400'
                                : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {sp}s
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (goldenPhase === 'IDLE') startGoldenCascade();
                    else stopAllLocalEngines();
                  }}
                  className={`w-full py-2 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 ${
                    goldenPhase === 'IDLE'
                      ? 'bg-teal-600 hover:bg-teal-500 text-white'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  {goldenPhase === 'IDLE' ? <Play size={12} fill="currentColor" /> : <RotateCcw size={12} />}
                  {goldenPhase === 'IDLE'
                    ? `Start ${effectiveCaduceusSeed}s ${goldenDirection === 'HOURGLASS' ? 'Hourglass' : goldenDirection === 'UP' ? 'Wake Up' : 'Wind Down'}`
                    : 'Stop Sequence'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 min-w-0">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className={`p-2 rounded-lg border ${isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Charge Breaths</div>
                    <div className="grid grid-cols-3 gap-1">
                      {[20, 30, 40].map(n => (
                        <button
                          key={n}
                          type="button"
                          disabled={retPhase !== 'IDLE'}
                          onClick={() => setRetChargeTarget(n)}
                          className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                            retChargeTarget === n ? activeOrangeCls : isDarkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={`p-2 rounded-lg border ${isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Tempo</div>
                    <div className="grid grid-cols-3 gap-1">
                      {[
                        { label: 'Fast', sec: 2.2 },
                        { label: 'Std', sec: 2.6 },
                        { label: 'Slow', sec: 3.2 }
                      ].map(opt => (
                        <button
                          key={opt.label}
                          type="button"
                          disabled={retPhase !== 'IDLE'}
                          onClick={() => setRetChargePaceSec(opt.sec)}
                          className={`py-1 rounded border text-[11px] font-medium ${
                            Math.abs(retChargePaceSec - opt.sec) < 0.05 ? activeCyanCls : isDarkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={`p-2 rounded-lg border ${isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Recovery Pause</div>
                    <div className="grid grid-cols-2 gap-1">
                      {[15, 20].map(sec => (
                        <button
                          key={sec}
                          type="button"
                          disabled={retPhase !== 'IDLE'}
                          onClick={() => setRetRecoveryHoldSec(sec)}
                          className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                            retRecoveryHoldSec === sec ? activeAmberCls : isDarkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {retPhase === 'IDLE' ? (
                    <button
                      type="button"
                      onClick={startRetentionRound}
                      className="sm:col-span-2 py-2 px-4 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                    >
                      <Flame size={13} /> Start Round {retRoundNum} ({retChargeTarget} breaths)
                    </button>
                  ) : retPhase === 'CHARGE_IN' || retPhase === 'CHARGE_OUT' ? (
                    <>
                      <button type="button" onClick={enterRetentionNow} className="py-2 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold">
                        Skip to Hold ({retBreathCount}/{retChargeTarget})
                      </button>
                      <button type="button" onClick={stopAllLocalEngines} className="py-2 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold">
                        Stop Round
                      </button>
                    </>
                  ) : retPhase === 'RETENTION' ? (
                    <>
                      <button type="button" onClick={triggerRecoveryBreath} className="py-2 px-4 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-bold">
                        Take Recovery Breath ({formatTimer(retHoldElapsedSec)})
                      </button>
                      <button type="button" onClick={stopAllLocalEngines} className="py-2 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold">
                        Cancel Round
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={stopAllLocalEngines} className="sm:col-span-2 py-2 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold">
                      Stop Recovery Hold
                    </button>
                  )}
                </div>
                {bestRetentionSec > 0 && (
                  <div className={`text-[11px] font-mono ${mutedTextCls}`}>
                    Best Hold: <strong className={strongTextCls}>{formatTimer(bestRetentionSec)}</strong>
                  </div>
                )}
              </div>
            )
          }
        />
      ) : (
        <PacerEmpiricalBento>
        <div className="space-y-3 min-w-0">
          {/* SQI Protection Banner (pauses Auto-Pace & Osc+ records on noisy/rejected epochs) */}
          {signalNoisy && isSignalFresh && (
            <div
              role="status"
              className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
                isDarkMode
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-500" />
                <span className="leading-snug break-words">
                  {isIntuitive
                    ? `Noisy heart signal (${Math.round(effectiveArtifactRate * 100)}% artifacts) — Auto-Pace and wave records are paused until sensor contact steadies.`
                    : `SQI gate active (${epochRejected ? 'epoch rejected' : `${Math.round(effectiveArtifactRate * 100)}% artifact rate > 20%`}) — HRV Auto-Pace nudges, Osc+ peak updates, and baseline saves paused.`}
                </span>
              </div>
            </div>
          )}

          {/* Audio Master Mute Feedback Banner */}
          {audioNotice && (
            <div
              role="status"
              className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
                isDarkMode
                  ? 'bg-slate-900/80 border-amber-500/40 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <span className="leading-snug break-words">{audioNotice}</span>
              <button
                type="button"
                onClick={() => setAudioNotice(null)}
                className={`text-[11px] font-medium underline shrink-0 ${
                  isDarkMode ? 'text-amber-300' : 'text-amber-800'
                }`}
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Primary Action Bar: 4 Mode Tabs + Sound/Tone/Chime/Mixer/Dock/Start */}
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div
              className={`inline-flex flex-wrap p-0.5 rounded-lg border max-w-full ${
                isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
              role="tablist"
              aria-label={isIntuitive ? 'Breathing style' : 'Breath studio mode'}
            >
              {(
                [
                  { id: 'STANDARD', label: isIntuitive ? 'Guided' : 'Standard' },
                  { id: 'COMPOSER', label: isIntuitive ? 'Custom' : 'Composer' },
                  { id: 'CADUCEUS', label: isIntuitive ? 'Golden Φ' : 'Φ Caduceus' },
                  { id: 'RETENTION', label: isIntuitive ? 'Breath hold' : 'Retention' }
                ] as { id: StudioMode; label: string }[]
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={studioMode === tab.id}
                  onClick={() => handleModeSwitch(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    studioMode === tab.id
                      ? isDarkMode
                        ? 'bg-slate-800 text-cyan-300'
                        : 'bg-white text-slate-900 shadow-sm'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={handleToggleAudio}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  effectiveAudioActive
                    ? activeCyanCls
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900'
                }`}
                title={
                  isMasterMuted
                    ? 'Global app audio is muted'
                    : effectiveAudioActive
                      ? 'Mute ocean-wave audio'
                      : 'Enable ocean-wave audio'
                }
                aria-pressed={effectiveAudioActive}
              >
                {effectiveAudioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
                <span>
                  {isMasterMuted ? 'Muted' : effectiveAudioActive ? 'Sound On' : 'Sound Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleTone}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isToneOn
                    ? activeEmeraldCls
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                }`}
                title={
                  isToneOn
                    ? 'Mute gliding harmonic tone (Shepard-like sweep)'
                    : 'Enable gliding harmonic tone (off by default)'
                }
                aria-pressed={isToneOn}
              >
                <AudioWaveform size={12} />
                <span>{isToneOn ? 'Tone On' : 'Tone Off'}</span>
              </button>

              <button
                type="button"
                onClick={toggleChime}
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isChimeOn
                    ? activeAmberCls
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                }`}
                title={isChimeOn ? 'Mute phase chimes' : 'Enable phase chimes'}
                aria-pressed={isChimeOn}
              >
                {isChimeOn ? <Bell size={12} /> : <BellOff size={12} />}
              </button>

              <button
                type="button"
                onClick={() => setShowAudioSettings(!showAudioSettings)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showAudioSettings
                    ? activeCyanCls
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
                title={isIntuitive ? 'Adjust the ocean sound, voice and chimes' : 'Ocean Wave Noise, Voice Cues & Chime Mixer'}
                aria-pressed={showAudioSettings}
              >
                <Sliders size={12} />
                <span>{isIntuitive ? 'Sounds' : 'Mixer'}</span>
              </button>

              {(studioMode === 'STANDARD' || studioMode === 'COMPOSER') && (
                <button
                  type="button"
                  onClick={studioMode === 'STANDARD' ? togglePacer : toggleComposerPlayback}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isAnyRunning
                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                      : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                  }`}
                >
                  {isAnyRunning ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                  {isAnyRunning ? 'Stop' : isIntuitive ? 'Start Breathing' : 'Start Session'}
                </button>
              )}
            </div>
          </div>

          {/* Ocean-Wave Colored Noise Quick Selector + Session Fade-Out Timer */}
          <div
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0 ${
              isDarkMode ? 'bg-slate-900/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <div className={`flex items-center gap-1 text-[11px] font-medium mr-1 ${mutedTextCls}`}>
                <Waves size={13} style={{ color: activeNoiseMeta.colorHex }} />
                <span>Ocean Wave:</span>
              </div>
              {NOISE_PROFILES.map(n => {
                const active = (audioConfig.noiseType || 'brown') === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => selectNoiseColor(n.id)}
                    title={`${n.label} — ${n.vibe}`}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 border-cyan-500/50 text-white'
                          : 'bg-cyan-50 border-cyan-500 text-cyan-900 font-semibold'
                        : isDarkMode
                          ? 'border-slate-800/90 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: n.colorHex }} />
                    <span>{n.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Session Countdown & Gentle Fade-Out Timer */}
            <div className="flex flex-wrap items-center gap-1">
              <Timer size={12} className={isDarkMode ? 'text-amber-400 mr-0.5 shrink-0' : 'text-amber-700 mr-0.5 shrink-0'} />
              {SESSION_TIMER_OPTIONS.map(opt => {
                const active = targetMinutes === opt.minutes;
                return (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => setTargetMinutes(opt.minutes)}
                    title={
                      opt.minutes === 0
                        ? 'Open-ended session (no timer)'
                        : `${opt.minutes}-minute session with 8s gentle wave fade-out & closing Tibetan bowl`
                    }
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors ${
                      active
                        ? activeAmberCls
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Audio, Voice, Haptics & Chime Mixer */}
          {showAudioSettings && (
            <div
              className={`rounded-lg border p-3 space-y-3 min-w-0 ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="min-w-0">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className={mutedTextCls}>Ocean Wave</span>
                    <span className={`font-mono tabular-nums ${strongTextCls}`}>{Math.round(audioConfig.waveVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioConfig.waveVolume}
                    onChange={e => setAudioConfig(p => ({ ...p, waveVolume: parseFloat(e.target.value) }))}
                    className="w-full h-1.5 accent-cyan-500"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className={mutedTextCls}>Glide Tone</span>
                    <span className={`font-mono tabular-nums ${strongTextCls}`}>{Math.round((audioConfig.toneVolume ?? 0) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioConfig.toneVolume ?? 0}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      if (val > 0) lastToneVolRef.current = val;
                      setAudioConfig(p => ({ ...p, toneVolume: val }));
                    }}
                    className="w-full h-1.5 accent-emerald-500"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className={mutedTextCls}>Phase Chime</span>
                    <span className={`font-mono tabular-nums ${strongTextCls}`}>{Math.round(audioConfig.chimeVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioConfig.chimeVolume}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      if (val > 0) lastChimeVolRef.current = val;
                      setAudioConfig(p => ({ ...p, chimeVolume: val }));
                    }}
                    className="w-full h-1.5 accent-amber-500"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className={mutedTextCls}>Chime Voice</span>
                    <span className={`font-mono text-[10px] ${mutedTextCls}`}>
                      Master {Math.round(sensoryMasterVol * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['bowl', 'bell', 'chime'] as BellType[]).map(bt => (
                      <button
                        key={bt}
                        type="button"
                        onClick={() => setAudioConfig(p => ({ ...p, bellType: bt }))}
                        className={`py-1 rounded border text-[10px] font-medium capitalize transition-colors ${
                          audioConfig.bellType === bt
                            ? activeAmberCls
                            : isDarkMode
                              ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                              : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        {bt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Voice Whisper Phase Cues + Haptics + Optional Pitch Controls */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${
                  isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAudioConfig(p => ({ ...p, voiceCues: !p.voiceCues }))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      audioConfig.voiceCues
                        ? activeCyanCls
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <Mic size={11} />
                    <span>Whisper Voice Cues {audioConfig.voiceCues ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAudioConfig(p => ({ ...p, hapticCues: !p.hapticCues }))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      audioConfig.hapticCues
                        ? activePurpleCls
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <Smartphone size={11} />
                    <span>Haptic Pulse {audioConfig.hapticCues ? 'On' : 'Off'}</span>
                  </button>
                </div>

                {!isIntuitive && (
                  <div className={`flex flex-wrap items-center gap-3 text-[11px] font-mono ${mutedTextCls}`}>
                    <label className="flex items-center gap-1.5">
                      <span>In {audioConfig.inhalePitch}Hz</span>
                      <input
                        type="range"
                        min={110}
                        max={440}
                        step={5}
                        value={audioConfig.inhalePitch}
                        onChange={e => setAudioConfig(p => ({ ...p, inhalePitch: parseFloat(e.target.value) }))}
                        className="w-16 h-1 accent-cyan-500"
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span>Ex {audioConfig.exhalePitch}Hz</span>
                      <input
                        type="range"
                        min={110}
                        max={528}
                        step={5}
                        value={audioConfig.exhalePitch}
                        onChange={e => setAudioConfig(p => ({ ...p, exhalePitch: parseFloat(e.target.value) }))}
                        className="w-16 h-1 accent-cyan-500"
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Main Asymmetric Split: Superfluid 60 FPS Breath Orb + Mode Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-w-0">
            {/* Left: Superfluid 60 FPS Cosine-Eased Breath Orb */}
            <div
              className={`${
                studioMode === 'COMPOSER' ? 'lg:col-span-4' : 'lg:col-span-5'
              } rounded-lg border relative overflow-hidden min-h-[256px] min-w-0 ${
                isDarkMode ? 'bg-[#070b14] border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <CanvasStage
                onDraw={drawBreathOrb}
                isMinimized={isHidden}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel={
                  isIntuitive
                    ? 'Glowing orb that grows as you breathe in and shrinks as you breathe out'
                    : 'Superfluid cosine-eased breath pacing orb'
                }
              />

              {/* Top Overlay: Elapsed/Remaining Timer + Live Clean HR/Coherence */}
              {isAnyRunning && (
                <div className="absolute top-2.5 left-3 right-3 flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono tabular-nums pointer-events-none">
                  <span className={mutedTextCls}>
                    {sessionRemainingSec !== null
                      ? `-${formatTimer(sessionRemainingSec)}`
                      : formatTimer(sessionSec)}
                    {studioMode === 'STANDARD' && completedBreaths > 0 ? ` · ${completedBreaths} br` : ''}
                  </span>
                  {hasLiveBio && bpm > 0 && (
                    <span
                      className={
                        signalNoisy
                          ? isDarkMode
                            ? 'text-amber-300'
                            : 'text-amber-700'
                          : coherenceScore >= 65
                            ? isDarkMode
                              ? 'text-amber-300'
                              : 'text-amber-700'
                            : mutedTextCls
                      }
                    >
                      {signalNoisy
                        ? `${Math.round(bpm)} HR · Noisy`
                        : `${Math.round(bpm)} HR · ${Math.round(coherenceScore)}% ${isIntuitive ? 'Calm' : 'Coh'}`}
                    </span>
                  )}
                </div>
              )}

              {sessionCompletedNotice && !isAnyRunning && (
                <div
                  className={`absolute top-2.5 left-1/2 -translate-x-1/2 max-w-[92%] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-mono ${
                    isDarkMode
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-400 text-emerald-800'
                  }`}
                >
                  <CheckCircle2 size={11} className="shrink-0" />
                  <span className="break-words">{sessionCompletedNotice}</span>
                </div>
              )}
            </div>

            {/* Right: Mode-Specific Controls */}
            <div
              className={`${
                studioMode === 'COMPOSER' ? 'lg:col-span-8' : 'lg:col-span-7'
              } flex flex-col justify-between gap-3 min-w-0`}
            >
              {/* === MODE 1: STANDARD PACER === */}
              {studioMode === 'STANDARD' && (
                <div className="space-y-3 min-w-0">
                  {/* Presets + Resonance Sync + HRV Biofeedback Auto-Pacer + Send to Composer */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {STANDARD_PRESETS.map(p => {
                      const isActive = activePresetId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            setBreathConfig({
                              inhale: p.inhale,
                              holdIn: p.holdIn,
                              exhale: p.exhale,
                              holdOut: p.holdOut
                            })
                          }
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isActive
                              ? activeCyanCls
                              : isDarkMode
                                ? 'bg-slate-900 border-slate-800 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-cyan-500'
                          }`}
                        >
                          {isIntuitive ? p.intuitiveLabel : p.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={syncToResonantFreq}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isDarkMode
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          : 'border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      Sync {resonantFreq.toFixed(1)}/m
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBiofeedbackOn(v => !v);
                        setBiofeedbackNote(signalNoisy ? 'Paused · High artifact rate' : 'Listening...');
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        biofeedbackOn
                          ? activeAmberCls
                          : isDarkMode
                            ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-amber-300'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-amber-400'
                      }`}
                      title={
                        isIntuitive
                          ? 'Gently adjusts your breathing pace to find where your heart is calmest'
                          : 'Automatically nudges inhale/exhale +/-0.25s within 4.5-6.5 BPM to chase your highest live HRV coherence'
                      }
                    >
                      <Sparkles size={11} />
                      <span>{isIntuitive ? 'Find my pace' : 'HRV Auto-Pace'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={sendStandardToComposer}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/40'
                          : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900'
                      }`}
                      title={
                        isIntuitive
                          ? 'Open this pattern in Custom to change single breaths'
                          : 'Send this breath pattern to Timeline Composer to customize individual breaths'
                      }
                    >
                      <span>{isIntuitive ? 'Edit in Custom' : 'To Composer'}</span>
                      <ArrowRight size={11} />
                    </button>
                  </div>

                  {/* 4 Phase Sliders */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'inhale', label: 'Inhale', min: 1, max: 12, color: isDarkMode ? '#06b6d4' : '#0891b2' },
                        { key: 'holdIn', label: 'Hold (Full)', min: 0, max: 12, color: isDarkMode ? '#f59e0b' : '#b45309' },
                        { key: 'exhale', label: 'Exhale', min: 1, max: 14, color: isDarkMode ? '#10b981' : '#059669' },
                        { key: 'holdOut', label: 'Hold (Empty)', min: 0, max: 12, color: isDarkMode ? '#a855f7' : '#7e22ce' }
                      ] as const
                    ).map(item => (
                      <div
                        key={item.key}
                        className={`p-2.5 rounded-lg border min-w-0 ${
                          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex justify-between text-[11px] mb-1.5">
                          <span className={mutedTextCls}>{item.label}</span>
                          <span className="font-mono tabular-nums font-semibold" style={{ color: item.color }}>
                            {breathConfig[item.key].toFixed(2).replace(/\.00$/, '.0')} s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={item.min}
                          max={item.max}
                          step={0.5}
                          value={breathConfig[item.key]}
                          onChange={e =>
                            setBreathConfig(prev => ({ ...prev, [item.key]: parseFloat(e.target.value) }))
                          }
                          className="w-full h-1.5 rounded-lg cursor-pointer"
                          style={{ accentColor: item.color }}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Cycle Telemetry Summary + Biofeedback / Sweet Spot Badge */}
                  <div className={`flex flex-wrap items-center justify-between gap-2 text-xs font-mono px-1 ${mutedTextCls}`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Cycle <strong className={strongTextCls}>{cycleSeconds.toFixed(1)} s</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Rate <strong className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>{targetBpm.toFixed(2)}/m</strong>
                        {!isIntuitive && ` (${(targetBpm / 60).toFixed(3)} Hz)`}
                      </span>
                      {!isIntuitive && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            I:E <strong className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>1 : {ieRatio.toFixed(2)}</strong>
                          </span>
                        </>
                      )}
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded border ${
                        biofeedbackOn
                          ? activeAmberCls
                          : inSweetSpot
                            ? activeEmeraldCls
                            : isDarkMode
                              ? 'bg-slate-800/60 border-slate-700 text-slate-300'
                              : 'bg-slate-100 border-slate-300 text-slate-700'
                      }`}
                    >
                      {biofeedbackOn
                        ? `Biofeedback: ${biofeedbackNote}`
                        : inSweetSpot
                          ? isIntuitive
                            ? 'Heart-Sync Sweet Spot'
                            : 'Baroreflex Zone (0.075-0.11 Hz)'
                          : 'Custom Pace'}
                    </span>
                  </div>

                  {/* Osc+ Resting HRV Mediation Summary (Real-Hardware-Only Persisted History) */}
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono ${
                      isDarkMode
                        ? 'bg-slate-900/45 border-slate-800 text-slate-300'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={mutedTextCls}>
                        {isIntuitive ? 'Pulse wave swing (Osc+)' : 'Osc+ HR Swing Mediation'}
                      </span>
                      {!isRealHardware && (
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded border ${
                            isDarkMode
                              ? 'border-slate-700 bg-slate-800/80 text-slate-400'
                              : 'border-slate-300 bg-white text-slate-600'
                          }`}
                        >
                          {isSimulating ? 'Demo · unsaved' : 'Session only'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                        Live{' '}
                        {!hasLiveBio
                          ? '--'
                          : signalNoisy
                            ? 'Paused'
                            : pacerBioStats.isOscWarmupReady
                              ? `${liveOscAmpBpm.toFixed(1)} bpm`
                              : `Warmup (${pacerBioStats.cleanBeatCount}/${MIN_OSC_BEATS})`}
                      </span>
                      <span>
                        Sessions: <strong>{oscPlusLog.length}</strong>
                      </span>
                      {oscPlusLog.length > 0 && (
                        <span className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>
                          Last Peak {oscPlusLog[0].peakOscAmplitudeBpm.toFixed(1)} bpm
                        </span>
                      )}
                      {oscRmssdTrendDelta !== null && (
                        <span
                          className={
                            oscRmssdTrendDelta >= 0
                              ? isDarkMode
                                ? 'text-teal-400'
                                : 'text-teal-700'
                              : isDarkMode
                                ? 'text-amber-400'
                                : 'text-amber-700'
                          }
                        >
                          Rest RMSSD {oscRmssdTrendDelta >= 0 ? '+' : ''}
                          {oscRmssdTrendDelta} ms
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* === MODE 2: TIMELINE COMPOSER === */}
              {studioMode === 'COMPOSER' && (
                <div className="space-y-2.5 min-w-0">
                  {/* Presets & Editing Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: 'COHERENT', label: '5.5s Sync' },
                          { id: 'SIGH', label: 'Physio Sigh' },
                          { id: 'BOX', label: 'Box 4s' },
                          { id: '478', label: '4-7-8' },
                          { id: 'RAMP', label: 'Vagal Ramp' },
                          { id: 'WIMHOF', label: 'Wim Hof' }
                        ] as const
                      ).map(preset => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => loadComposerPreset(preset.id)}
                          className={`px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isDarkMode
                              ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowRoutineLibrary(v => !v)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors ${
                          showRoutineLibrary
                            ? activePurpleCls
                            : isDarkMode
                              ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Saved routines & JSON export/import"
                      >
                        <Bookmark size={11} />
                        <span>Routines{savedRoutines.length > 0 ? ` (${savedRoutines.length})` : ''}</span>
                      </button>
                      <button
                        type="button"
                        onClick={appendBlockToEnd}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode
                            ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
                            : 'border-cyan-400 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                        }`}
                        title="Append selected phase block"
                      >
                        <Plus size={11} /> Add
                      </button>
                      <button
                        type="button"
                        onClick={packBlocksGapless}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode
                            ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Remove gaps and pack blocks end-to-end"
                      >
                        <AlignHorizontalJustifyStart size={11} /> Pack
                      </button>
                      <button
                        type="button"
                        onClick={duplicateSequence}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode
                            ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Repeat sequence (x2)"
                      >
                        <Copy size={11} /> ×2
                      </button>
                      <button
                        type="button"
                        onClick={undoBlocks}
                        disabled={undoStack.length === 0}
                        className={`p-1.5 rounded border transition-colors ${
                          undoStack.length > 0
                            ? isDarkMode
                              ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            : isDarkMode
                              ? 'border-slate-800/50 text-slate-600 cursor-not-allowed'
                              : 'border-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                        title="Undo"
                      >
                        <Undo2 size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsComposerPlaying(false);
                          setSelectedBlockId(null);
                          commitBlocks(() => []);
                        }}
                        className={`p-1.5 rounded border ${
                          isDarkMode
                            ? 'border-rose-500/30 text-rose-400 hover:bg-rose-500/10'
                            : 'border-rose-300 bg-white text-rose-700 hover:bg-rose-50'
                        }`}
                        title="Clear timeline"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>

                  {/* Collapsible Named Saved Routines + Export/Import JSON */}
                  {showRoutineLibrary && (
                    <div
                      className={`rounded-lg border p-2.5 space-y-2 ${
                        isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={routineNameInput}
                          onChange={e => setRoutineNameInput(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleSaveRoutine();
                          }}
                          placeholder="Name current routine (e.g. Pre-Sleep Downshift)..."
                          className={`flex-1 min-w-[160px] px-2.5 py-1 rounded border text-xs outline-none ${
                            isDarkMode
                              ? 'bg-slate-950 border-slate-700 text-slate-200 placeholder:text-slate-500'
                              : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={handleSaveRoutine}
                          disabled={!routineNameInput.trim() || blocks.length === 0}
                          className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-medium"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={handleExportRoutinesJson}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                            isDarkMode
                              ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                          title="Export routines as JSON"
                        >
                          <Download size={11} /> Export
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                            isDarkMode
                              ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                          title="Import JSON routine file"
                        >
                          <Upload size={11} /> Import
                        </button>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".json,application/json"
                          onChange={handleImportRoutinesJson}
                          className="hidden"
                        />
                      </div>

                      {importError && <p className={`text-[11px] ${isDarkMode ? 'text-rose-400' : 'text-rose-700'}`}>{importError}</p>}

                      {savedRoutines.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {savedRoutines.map(r => (
                            <div
                              key={r.id}
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] ${
                                isDarkMode
                                  ? 'bg-slate-950 border-slate-800 text-slate-200'
                                  : 'bg-white border-slate-200 text-slate-800'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setIsComposerPlaying(false);
                                  setComposerPlayhead(0);
                                  commitBlocks(() => r.blocks.map(b => ({ ...b })));
                                }}
                                className={isDarkMode ? 'hover:text-cyan-400 font-medium' : 'hover:text-cyan-700 font-medium'}
                              >
                                {r.name}
                              </button>
                              <span className="text-[10px] font-mono text-slate-500">{r.blocks.length}b</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSavedRoutines(prev => prev.filter(item => item.id !== r.id))
                                }
                                className="text-slate-500 hover:text-rose-500"
                                title="Delete saved routine"
                              >
                                <Trash2 size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className={`text-[11px] ${mutedTextCls}`}>
                          No saved routines yet — name your timeline above to save or import a JSON routine.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Phase Brush Selector + Selected Block Inspector */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['INHALE', 'HOLD_FULL', 'EXHALE', 'HOLD_EMPTY'] as BreathType[]).map(t => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSelectedType(t)}
                          className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                            selectedType === t ? 'opacity-100' : 'opacity-65 hover:opacity-90'
                          }`}
                          style={{
                            borderColor: BLOCK_META[t].color,
                            color: BLOCK_META[t].color,
                            backgroundColor: selectedType === t ? `${BLOCK_META[t].color}18` : 'transparent'
                          }}
                        >
                          {BLOCK_META[t].label}
                        </button>
                      ))}
                    </div>

                    {selectedBlock && (
                      <div
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-mono ${
                          isDarkMode
                            ? 'bg-slate-900 border-slate-700 text-slate-200'
                            : 'bg-white border-slate-300 text-slate-800'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: BLOCK_META[selectedBlock.type].color }}
                        />
                        <span>{BLOCK_META[selectedBlock.type].shortLabel}</span>
                        <button
                          type="button"
                          onClick={() => adjustSelectedDuration(-0.5)}
                          className={`px-1.5 rounded ${
                            isDarkMode
                              ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                              : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                          }`}
                        >
                          -
                        </button>
                        <span className="tabular-nums font-semibold">{selectedBlock.duration.toFixed(1)}s</span>
                        <button
                          type="button"
                          onClick={() => adjustSelectedDuration(0.5)}
                          className={`px-1.5 rounded ${
                            isDarkMode
                              ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                              : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                          }`}
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            commitBlocks(prev => prev.filter(b => b.id !== selectedBlock.id));
                            setSelectedBlockId(null);
                          }}
                          className={isDarkMode ? 'text-rose-400 hover:text-rose-300 pl-0.5' : 'text-rose-600 hover:text-rose-800 pl-0.5'}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive DAW Piano-Roll Breath Timeline */}
                  <BreathDawTimeline
                    blocks={blocks}
                    onChangeBlocks={setBlocks}
                    onPushUndo={pushUndoSnapshot}
                    playheadSec={composerPlayhead}
                    isPlaying={isComposerPlaying}
                    onScrub={handleScrubComposer}
                    selectedBlockId={selectedBlockId}
                    onSelectBlock={setSelectedBlockId}
                    onSelectType={setSelectedType}
                    isDarkMode={isDarkMode}
                  />

                  <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono px-0.5 ${mutedTextCls}`}>
                    <span>
                      Loop <strong className={strongTextCls}>{loopDurationSeconds.toFixed(1)}s</strong>
                      {composerStats.avgBpm > 0 && (
                        <>
                          {' · '}
                          <strong className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                            {composerStats.avgBpm.toFixed(1)}/m
                          </strong>
                        </>
                      )}
                      {!isIntuitive && composerStats.inhaleCount > 0 && (
                        <>
                          {' · I:E '}
                          <strong className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>
                            1:{composerStats.ie.toFixed(1)}
                          </strong>
                        </>
                      )}
                    </span>
                    <span className={`font-sans ${mutedTextCls}`}>
                      Drag lanes to draw · Move 2D across phases · Alt+Drag copy · Right-click/Del erase · Space play · Ctrl/Cmd+Z undo
                    </span>
                  </div>
                </div>
              )}

              {/* === MODE 3: GOLDEN Φ CADUCEUS === */}
              {studioMode === 'CADUCEUS' && (
                <div className="space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`inline-flex flex-wrap p-0.5 rounded-lg border ${
                        isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => handleSelectGoldenDirection('DOWN')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          goldenDirection === 'DOWN'
                            ? 'bg-cyan-600 text-white'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        <ArrowDown size={11} /> Implode
                      </button>
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => handleSelectGoldenDirection('HOURGLASS')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          goldenDirection === 'HOURGLASS'
                            ? 'bg-amber-600 text-white'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        <ArrowDownUp size={11} /> Hourglass
                      </button>
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => handleSelectGoldenDirection('UP')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          goldenDirection === 'UP'
                            ? 'bg-purple-600 text-white'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        <ArrowUp size={11} /> Expand
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={sendCaduceusToComposer}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          isDarkMode
                            ? 'border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40'
                            : 'border-slate-300 bg-white text-slate-700 hover:text-slate-900'
                        }`}
                        title={
                          isIntuitive
                            ? 'Open this golden pattern in Custom to change single breaths'
                            : 'Materialize this exact Φ cascade into Timeline Composer to tweak individual breaths'
                        }
                      >
                        <span>{isIntuitive ? 'Edit in Custom' : 'To Composer'}</span>
                        <ArrowRight size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsLooping(l => !l)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          isLooping
                            ? activeEmeraldCls
                            : isDarkMode
                              ? 'border-slate-800 text-slate-400'
                              : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        <InfinityIcon size={12} />
                        {isLooping ? 'Loop' : '1×'}
                      </button>
                    </div>
                  </div>

                  {/* Seed + I:E Ratio + Still Point */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5 min-w-0">
                      <div className={`text-[10px] mb-1 flex justify-between ${mutedTextCls}`}>
                        <span>{goldenDirection === 'UP' ? 'Start Seed' : 'Peak Fibonacci Seed'}</span>
                        {measuredSeedSec !== null && (
                          <span className={isDarkMode ? 'text-cyan-400 font-mono' : 'text-cyan-700 font-mono'}>
                            {measuredSeedSec.toFixed(1)}s
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {(goldenDirection === 'UP' ? [2, 3, 5, 8] : [5, 8, 13, 21]).map(sec => (
                          <button
                            key={sec}
                            type="button"
                            disabled={goldenPhase !== 'IDLE'}
                            onClick={() => {
                              setMeasuredSeedSec(null);
                              setStartFib(sec);
                            }}
                            className={`py-1.5 rounded-md border font-mono text-[11px] font-semibold transition-colors ${
                              measuredSeedSec === null && startFib === sec
                                ? activePurpleCls
                                : isDarkMode
                                  ? 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sm:col-span-4 min-w-0">
                      <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Inhale : Exhale</div>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          disabled={goldenPhase !== 'IDLE'}
                          onClick={() => setGoldenIeMode('1:1')}
                          className={`py-1.5 rounded-md border font-mono text-[11px] font-medium transition-colors ${
                            goldenIeMode === '1:1'
                              ? activeCyanCls
                              : isDarkMode
                                ? 'border-slate-800 bg-slate-900/60 text-slate-400'
                                : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          1 : 1
                        </button>
                        <button
                          type="button"
                          disabled={goldenPhase !== 'IDLE'}
                          onClick={() => setGoldenIeMode('PHI')}
                          className={`py-1.5 rounded-md border font-mono text-[11px] font-medium transition-colors ${
                            goldenIeMode === 'PHI'
                              ? activeEmeraldCls
                              : isDarkMode
                                ? 'border-slate-800 bg-slate-900/60 text-slate-400'
                                : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          1 : Φ
                        </button>
                      </div>
                    </div>

                    <div className="sm:col-span-3 min-w-0">
                      <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Still Point</div>
                      <div className="grid grid-cols-4 gap-1">
                        {[3, 5, 8, 13].map(sp => (
                          <button
                            key={sp}
                            type="button"
                            disabled={goldenPhase !== 'IDLE'}
                            onClick={() => setStillPointSec(sp)}
                            className={`py-1.5 rounded-md border font-mono text-[10px] font-semibold transition-colors ${
                              stillPointSec === sp
                                ? activeAmberCls
                                : isDarkMode
                                  ? 'border-slate-800 bg-slate-900/60 text-slate-400'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {sp}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Visual WYSIWYG Φ Cascade Sequence Preview */}
                  <div
                    className={`rounded-lg border p-2.5 ${
                      isDarkMode ? 'bg-slate-950/70 border-slate-800/90' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className={`flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono mb-2 ${mutedTextCls}`}>
                      <span>Φ Cascade Preview ({caduceusSteps.length} steps)</span>
                      <span className="tabular-nums">
                        Total {Math.round(totalCaduceusSec)}s ({(totalCaduceusSec / 60).toFixed(1)} min)
                      </span>
                    </div>
                    <div className="flex items-end gap-1 h-12">
                      {caduceusSteps.map((step, i) => {
                        const maxDur = Math.max(
                          ...caduceusSteps.map(s => (s.kind === 'STILL' ? s.stillSec : s.exhaleSec)),
                          8
                        );
                        const durVal = step.kind === 'STILL' ? step.stillSec : step.exhaleSec;
                        const hPct = Math.max(22, Math.round((durVal / maxDur) * 100));
                        const isActive = activeStepIdx === i;
                        const isPast = activeStepIdx > i;
                        const barColor =
                          step.kind === 'STILL' ? '#f59e0b' : step.leg === 'UP' ? '#a855f7' : '#06b6d4';
                        return (
                          <div
                            key={step.idx}
                            className="flex-1 flex flex-col items-center justify-end gap-1 h-full min-w-0"
                            title={
                              step.kind === 'STILL'
                                ? `Still Point Hold: ${step.stillSec}s`
                                : `Inhale ${step.inhaleSec}s · Exhale ${step.exhaleSec}s`
                            }
                          >
                            <div
                              className="w-full rounded-t transition-all duration-200"
                              style={{
                                height: `${hPct}%`,
                                backgroundColor: barColor,
                                opacity: isActive ? 1 : isPast ? 0.3 : 0.7,
                                boxShadow: isActive ? `0 0 10px ${barColor}99` : undefined
                              }}
                            />
                            <span
                              className={`text-[9px] font-mono tabular-nums leading-tight break-words ${
                                isActive
                                  ? `${strongTextCls} font-semibold`
                                  : mutedTextCls
                              }`}
                            >
                              {step.kind === 'STILL'
                                ? `H${step.stillSec}`
                                : durVal >= 10
                                  ? Math.round(durVal)
                                  : durVal.toFixed(1)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Start Cascade + Pointer-Captured Freestyle Inhale */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (goldenPhase === 'IDLE') startGoldenCascade();
                        else stopAllLocalEngines();
                      }}
                      className={`py-2.5 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                        goldenPhase === 'IDLE'
                          ? 'bg-purple-600 hover:bg-purple-500 text-white'
                          : 'bg-rose-600 hover:bg-rose-500 text-white'
                      }`}
                    >
                      {goldenPhase === 'IDLE' ? (
                        <>
                          <Play size={13} fill="currentColor" /> Start {effectiveCaduceusSeed}s{' '}
                          {goldenDirection === 'HOURGLASS' ? 'Hourglass' : goldenDirection === 'UP' ? 'Expand' : 'Implode'}
                        </>
                      ) : (
                        <>
                          <RotateCcw size={13} /> Stop Cascade
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onPointerDown={beginFreestyleInhale}
                      onPointerUp={releaseFreestyleInhale}
                      onPointerCancel={releaseFreestyleInhale}
                      disabled={goldenPhase !== 'IDLE' && goldenPhase !== 'USER_INHALE'}
                      className={`py-2.5 px-4 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 select-none touch-none transition-colors ${
                        goldenPhase === 'USER_INHALE'
                          ? activeCyanCls
                          : goldenPhase === 'IDLE'
                            ? isDarkMode
                              ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/50'
                              : 'border-slate-300 bg-white text-slate-800 hover:border-cyan-500'
                            : 'opacity-45 border-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Fingerprint size={14} />
                      {goldenPhase === 'USER_INHALE' ? 'Release to Begin Cascade...' : 'Hold to Measure Inhale'}
                    </button>
                  </div>
                </div>
              )}

              {/* === MODE 4: WIM HOF / BREATH-HOLD RETENTION BUILDER === */}
              {studioMode === 'RETENTION' && (
                <div className="space-y-3 min-w-0">
                  {/* Charge Breaths + Pace + Recovery Hold Config */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div
                      className={`p-2 rounded-lg border min-w-0 ${
                        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Charge Breaths</div>
                      <div className="grid grid-cols-3 gap-1">
                        {[20, 30, 40].map(n => (
                          <button
                            key={n}
                            type="button"
                            disabled={retPhase !== 'IDLE'}
                            onClick={() => setRetChargeTarget(n)}
                            className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                              retChargeTarget === n
                                ? activeOrangeCls
                                : isDarkMode
                                  ? 'border-slate-800 text-slate-400'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className={`p-2 rounded-lg border min-w-0 ${
                        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Charge Tempo</div>
                      <div className="grid grid-cols-3 gap-1">
                        {[
                          { label: 'Fast', sec: 2.2 },
                          { label: 'Std', sec: 2.6 },
                          { label: 'Slow', sec: 3.2 }
                        ].map(opt => (
                          <button
                            key={opt.label}
                            type="button"
                            disabled={retPhase !== 'IDLE'}
                            onClick={() => setRetChargePaceSec(opt.sec)}
                            className={`py-1 rounded border text-[11px] font-medium ${
                              Math.abs(retChargePaceSec - opt.sec) < 0.05
                                ? activeCyanCls
                                : isDarkMode
                                  ? 'border-slate-800 text-slate-400'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className={`p-2 rounded-lg border min-w-0 ${
                        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className={`text-[10px] mb-1 ${mutedTextCls}`}>Recovery Hold</div>
                      <div className="grid grid-cols-2 gap-1">
                        {[15, 20].map(sec => (
                          <button
                            key={sec}
                            type="button"
                            disabled={retPhase !== 'IDLE'}
                            onClick={() => setRetRecoveryHoldSec(sec)}
                            className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                              retRecoveryHoldSec === sec
                                ? activeAmberCls
                                : isDarkMode
                                  ? 'border-slate-800 text-slate-400'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Interactive Retention Stage Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {retPhase === 'IDLE' ? (
                      <button
                        type="button"
                        onClick={startRetentionRound}
                        className="sm:col-span-2 py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                      >
                        <Flame size={14} className="shrink-0" />
                        <span>Start Round {retRoundNum} ({retChargeTarget} Charge Breaths)</span>
                      </button>
                    ) : retPhase === 'CHARGE_IN' || retPhase === 'CHARGE_OUT' ? (
                      <>
                        <button
                          type="button"
                          onClick={enterRetentionNow}
                          className="py-2.5 px-4 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition-colors"
                        >
                          Skip to Empty Hold ({retBreathCount}/{retChargeTarget})
                        </button>
                        <button
                          type="button"
                          onClick={stopAllLocalEngines}
                          className="py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                        >
                          Stop Round
                        </button>
                      </>
                    ) : retPhase === 'RETENTION' ? (
                      <>
                        <button
                          type="button"
                          onClick={triggerRecoveryBreath}
                          className="py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors"
                        >
                          Take Recovery Breath ({formatTimer(retHoldElapsedSec)})
                        </button>
                        <button
                          type="button"
                          onClick={stopAllLocalEngines}
                          className="py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                        >
                          Cancel Round
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={stopAllLocalEngines}
                        className="sm:col-span-2 py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                      >
                        Stop Recovery Hold
                      </button>
                    )}
                  </div>

                  {/* Retention History & Personal Best Log (Real-Hardware-Only Persistence) */}
                  <div
                    className={`rounded-lg border p-2.5 space-y-1.5 ${
                      isDarkMode ? 'bg-slate-950/70 border-slate-800/90' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            isDarkMode ? 'text-amber-300' : 'text-amber-800'
                          }`}
                        >
                          <Trophy size={12} />
                          Personal Best: {bestRetentionSec > 0 ? formatTimer(bestRetentionSec) : '--:--'}
                        </span>
                        {!isRealHardware && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded border ${
                              isDarkMode
                                ? 'border-slate-700 bg-slate-900 text-slate-400'
                                : 'border-slate-300 bg-white text-slate-600'
                            }`}
                          >
                            {isSimulating ? 'Demo · PB unsaved' : 'Connect sensor to save PB'}
                          </span>
                        )}
                      </div>
                      {retentionLogs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRetSessionLogs([]);
                            setRetPersistedLogs([]);
                            saveJsonStorage(RETENTION_STORAGE_KEY, []);
                            setRetRoundNum(1);
                          }}
                          className={`text-[10px] ${
                            isDarkMode ? 'text-slate-400 hover:text-rose-400' : 'text-slate-600 hover:text-rose-700'
                          }`}
                        >
                          Reset Log
                        </button>
                      )}
                    </div>
                    {retentionLogs.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {retentionLogs.slice(0, 8).map(log => (
                          <span
                            key={log.id}
                            className={`px-2 py-0.5 rounded border text-[10px] font-mono tabular-nums ${
                              log.holdSec === bestRetentionSec
                                ? activeAmberCls
                                : isDarkMode
                                  ? 'border-slate-800 bg-slate-900 text-slate-300'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            R{log.round}: {formatTimer(log.holdSec)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className={`text-[11px] ${mutedTextCls}`}>
                        Complete a Charge -&gt; Empty-Lung Hold -&gt; {retRecoveryHoldSec}s Recovery round to log your hold times.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Provenance-Tagged Responsive Telemetry Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
            <MetricReadout
              label={lensCopy.cadenceLabel}
              value={
                studioMode === 'STANDARD'
                  ? targetBpm.toFixed(2)
                  : studioMode === 'COMPOSER'
                    ? composerStats.avgBpm > 0
                      ? composerStats.avgBpm.toFixed(1)
                      : loopDurationSeconds.toFixed(1)
                    : studioMode === 'CADUCEUS'
                      ? effectiveCaduceusSeed.toFixed(effectiveCaduceusSeed % 1 === 0 ? 0 : 1)
                      : `R${retRoundNum}`
              }
              unit={
                studioMode === 'STANDARD'
                  ? '/m'
                  : studioMode === 'COMPOSER'
                    ? composerStats.avgBpm > 0
                      ? '/m'
                      : 's'
                    : studioMode === 'CADUCEUS'
                      ? 's'
                      : `${retChargeTarget} br`
              }
              sublabel={
                studioMode === 'STANDARD'
                  ? `${(targetBpm / 60).toFixed(3)} Hz · 1:${ieRatio.toFixed(1)} I:E`
                  : studioMode === 'COMPOSER'
                    ? `Loop ${loopDurationSeconds.toFixed(1)}s · ${blocks.length} clips`
                    : studioMode === 'CADUCEUS'
                      ? `${caduceusSteps.length} steps · ${Math.round(totalCaduceusSec)}s`
                      : `Best ${bestRetentionSec > 0 ? formatTimer(bestRetentionSec) : '--:--'}`
              }
              provenance={cadenceProvenance}
              accentColor={isDarkMode ? '#22d3ee' : '#0e7490'}
              isDarkMode={isDarkMode}
            />

            <MetricReadout
              label={lensCopy.oscLabel}
              value={
                !hasLiveBio
                  ? '--'
                  : signalNoisy
                    ? 'Paused'
                    : !pacerBioStats.isOscWarmupReady
                      ? 'Warmup'
                      : liveOscAmpBpm.toFixed(1)
              }
              unit={hasLiveBio && !signalNoisy && pacerBioStats.isOscWarmupReady ? 'bpm' : undefined}
              sublabel={
                !hasLiveBio
                  ? 'Awaiting clean RR stream'
                  : signalNoisy
                    ? `SQI gate (${Math.round(effectiveArtifactRate * 100)}% art.)`
                    : !pacerBioStats.isOscWarmupReady
                      ? `${pacerBioStats.cleanBeatCount}/${MIN_OSC_BEATS} beats · ${Math.floor(pacerBioStats.coveredSec)}/${MIN_OSC_WINDOW_SEC}s`
                      : oscPlusLog.length > 0
                        ? `Last peak ${oscPlusLog[0].peakOscAmplitudeBpm.toFixed(1)} bpm`
                        : 'p05-p95 ectopic-gated'
              }
              provenance={bioProvenance}
              accentColor={
                hasLiveBio && !signalNoisy && pacerBioStats.isOscWarmupReady
                  ? isDarkMode
                    ? '#2dd4bf'
                    : '#0f766e'
                  : undefined
              }
              isDarkMode={isDarkMode}
            />

            <MetricReadout
              label={lensCopy.peakLabel}
              value={hasLiveSpectrum ? lehrerSpec.peakHz.toFixed(3) : '--'}
              unit={hasLiveSpectrum ? 'Hz' : undefined}
              sublabel={
                hasLiveSpectrum
                  ? `${lehrerSpec.peakBpm.toFixed(1)} br/m · ${lehrerSpec.inRfZone ? 'In RF corridor' : 'Outside RF'}`
                  : 'Warming 0.005-0.40 Hz PSD'
              }
              provenance={bioProvenance}
              accentColor={
                hasLiveSpectrum && lehrerSpec.inRfZone
                  ? isDarkMode
                    ? '#fbbf24'
                    : '#b45309'
                  : undefined
              }
              isDarkMode={isDarkMode}
            />

            <MetricReadout
              label={lensCopy.rmssdLabel}
              value={
                !hasLiveBio
                  ? '--'
                  : !pacerBioStats.isRmssdWarmupReady
                    ? 'Warmup'
                    : pacerBioStats.tailRmssdMs.toFixed(0)
              }
              unit={hasLiveBio && pacerBioStats.isRmssdWarmupReady ? 'ms' : undefined}
              sublabel={rmssdSublabel}
              provenance={bioProvenance}
              accentColor={
                hasLiveBio && pacerBioStats.isRmssdWarmupReady
                  ? isDarkMode
                    ? '#34d399'
                    : '#047857'
                  : undefined
              }
              isDarkMode={isDarkMode}
            />
          </div>

          {/* Lehrer & Vaschillo Superfluid 60 FPS Resonant-Frequency Biofeedback Deck */}
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800/90' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="min-w-[min(210px,100%)] flex-1">
                <div className={`text-xs font-semibold leading-snug break-words ${isDarkMode ? 'text-teal-400' : 'text-teal-700'}`}>
                  {lensCopy.scopeTitle}
                </div>
                <div className={`text-[11px] leading-snug break-words ${mutedTextCls}`}>
                  {lensCopy.scopeSubtitle}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const targetPeriod =
                      resonantFreq > 0 ? 60 / Math.max(4.5, Math.min(7.0, resonantFreq)) : 10.0;
                    const inh = Math.round(targetPeriod * 0.42 * 10) / 10;
                    const exh = Math.round(targetPeriod * 0.58 * 10) / 10;
                    setBreathConfig({ inhale: inh, holdIn: 0, exhale: exh, holdOut: 0 });
                    setStudioMode('STANDARD');
                  }}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    isDarkMode
                      ? 'bg-teal-500/15 border-teal-500/40 text-teal-200 hover:bg-teal-500/25'
                      : 'bg-teal-50 border-teal-300 text-teal-800 hover:bg-teal-100'
                  }`}
                >
                  Apply 42/58 RF ({(resonantFreq || 6.0).toFixed(1)} br/m)
                </button>
                <button
                  type="button"
                  onClick={() => setLehrerOpen(v => !v)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    isDarkMode
                      ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {lehrerOpen ? 'Hide Scope' : 'Show Scope'}
                </button>
              </div>
            </div>

            {lehrerOpen && (
              <div className="flex flex-col gap-2 min-w-0">
                {/* Wrapping HTML legend (eliminates narrow-viewport canvas text clipping) */}
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono ${mutedTextCls}`}>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-0.5 rounded-full"
                      style={{ backgroundColor: isDarkMode ? '#2dd4bf' : '#0d9488' }}
                    />
                    <span>Cardiotachometer (30s)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-0.5 border-t border-dashed"
                      style={{ borderColor: isDarkMode ? '#38bdf8' : '#0284c7' }}
                    />
                    <span>
                      {isPacerRunning && studioMode === 'STANDARD'
                        ? 'Asymmetric breath phase'
                        : 'Start Standard Pacer for breath overlay'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2 rounded-sm"
                      style={{
                        backgroundColor: isDarkMode
                          ? 'rgba(45,212,191,0.28)'
                          : 'rgba(13,148,136,0.24)'
                      }}
                    />
                    <span>Early-exhale baroreflex gate</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-0.5 border-t border-dashed"
                      style={{ borderColor: isDarkMode ? '#fbbf24' : '#b45309' }}
                    />
                    <span>0.10 Hz RF target</span>
                  </span>
                </div>

                <div
                  className={`w-full h-56 rounded-lg border overflow-hidden ${
                    isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
                  }`}
                >
                  <CanvasStage
                    mode="continuous"
                    maxFps={60}
                    onDraw={drawLehrerPanel}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    ariaLabel="Lehrer and Vaschillo resonant frequency biofeedback cardiotachometer and moving spectrum"
                  />
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${mutedTextCls}`}>
                  <span>
                    Phase: <strong className={strongTextCls}>{pacerState.phase}</strong> · In/Ex{' '}
                    <strong className={strongTextCls}>
                      {breathConfig.inhale.toFixed(1)}s / {breathConfig.exhale.toFixed(1)}s
                    </strong>
                  </span>
                  <span>
                    Baroreflex Gate:{' '}
                    <strong
                      className={
                        pacerState.phase === 'Exhale' && pacerState.progress <= 0.42
                          ? isDarkMode
                            ? 'text-teal-400'
                            : 'text-teal-700'
                          : strongTextCls
                      }
                    >
                      {pacerState.phase === 'Exhale' && pacerState.progress <= 0.42
                        ? 'Early-Expiration Peak'
                        : 'Transition / Inhale'}
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>

          <DualLensPanel
            laymanTitle="Finding Your Body's Sweet-Spot Breathing Rhythm"
            laymanBody="Breathing slowly near 5 to 6 breaths per minute with a slightly longer exhale synchronizes your lungs, heart rate, and blood-pressure reflex into one smooth wave. Use Guided mode for effortless baroreflex pacing, Custom to design your own routine, Golden Phi for tapering into stillness, or Breath Hold for calm retention rounds."
            laymanTakeaway="Smooth, unforced nasal breaths matter more than breathing deeply. Watch the teal heart-rate curve rise and fall with your breath wave."
            classicalTitle="Baroreflex Respiratory Pacing, Lehrer RF & Mechanical Stretch"
            classicalBody="Slow asymmetric breathing (42% inhale / 58% exhale) near 4.5-6.5 breaths/min synchronizes thoracic pressure with the ~10-second arterial baroreflex loop (0.10 Hz), maximizing RSA amplitude and early-expiration vagal gating (Lehrer & Vaschillo). Alongside vagal outflow, mechanical sinoatrial node stretch from venous return adds a +90 deg phase-lead RSA component proportional to lung-volume rate of change (Saul & Bernardi)."
            classicalFormula="f_resp = 1 / (T_in + T_hold1 + T_ex + T_hold2) · Optimal Resonance = 0.075-0.115 Hz · 42/58 Inhale/Exhale"
            frontierTitle="Golden Ratio Caduceus Envelope & Standing-Wave Coupling"
            frontierBody="In the Hourglass Caduceus protocol, consecutive breath periods scale by Phi = 1.61803 into a central Still Point and mirror back out, modeling phase-conjugate wave compression without harmonic clashing while coupling the respiratory oscillator to arterial standing modes."
            frontierCitation="Lehrer & Vaschillo (2000) · Saul & Bernardi · Oschman & Oschman (2015)"
            isDarkMode={isDarkMode}
          />
        </div>
        </PacerEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
