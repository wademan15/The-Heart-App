import React, { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import {
  Radio,
  Square,
  Play,
  RotateCcw,
  CheckCircle2,
  Volume2,
  VolumeX,
  Headphones,
  History,
  Trash2,
  Download,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Wind,
  Link2
} from 'lucide-react';
import {
  RESONANCE_STEPS,
  paceBelowWinner,
  RESONANCE_PROTOCOL_PRESETS,
  RESONANCE_MIN_LIVE_BEATS,
  RESONANCE_TRACE_WINDOW_SEC,
  RESONANCE_TRACE_FS,
  QUALITY_THRESHOLD,
  settleMsFor,
  diffNewRrIntervals,
  evaluateResonanceGate,
  resolveResonanceProvenance,
  resolveLinkedBreathPacer,
  pacedBreathVolumeAt,
  evaluateResonanceStep,
  rescoreResonanceSteps,
  buildRefineSteps,
  buildProfileFromSweep,
  profileToCurveDisplaySteps,
  resampleBeatsToUniformHr,
  resolveSecondaryRespRate,
  type Beat,
  type StepAnalysis,
  type ResonanceScanState,
  type ResonanceProtocolPreset,
  type ResonanceStepResult,
  type ResonanceOutcome,
  type QueuedResonanceStep,
  type UniformHrSeries,
  type ProfileCurvePoint
} from '../../services/resonanceDsp';
import {
  ResonanceSweepRecord,
  appendResonanceSweep,
  buildResonanceCsv,
  clearResonanceSweeps,
  deleteResonanceSweep,
  downloadText,
  loadResonanceSweeps,
  subscribeResonanceSweeps
} from '../../services/resonanceHistory';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  getPersonalResonanceProfile,
  isPaceCheckDue,
  savePersonalResonanceProfile,
  subscribePersonalResonanceProfile,
  type PersonalResonanceProfile
} from '../../services/resonanceProfileStore';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { audioArbiter } from '../../services/audioArbiter';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { resonanceAudio } from '../../services/resonanceAudio';
import { ResonanceIntuitiveBento } from './resonance/ResonanceIntuitiveBento';
import { ResonanceEmpiricalBento } from './resonance/ResonanceEmpiricalBento';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { BellType, BreathPhase, DiagnosticsMetrics, NoiseColor } from '../../types';
import {
  SpectrumFluid,
  WaveformFluid,
  glide,
  sampleMonotoneCubic,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';

interface Props {
  bpm: number;
  rrIntervals: number[];
  diagnostics?: DiagnosticsMetrics;
  /** exhaleRatio: fraction of the cycle spent exhaling (0.5 = even, 0.6 = longer exhale). */
  onLockFrequency: (freq: number, exhaleRatio?: number) => void;
  audioConfig?: {
    waveVolume: number;
    toneVolume?: number;
    chimeVolume: number;
    inhalePitch: number;
    exhalePitch: number;
    noiseType: NoiseColor;
    bellType: BellType;
  };
  setAudioConfig?: React.Dispatch<React.SetStateAction<any>>;
  audioEnabled?: boolean;
  toggleAudio?: () => void;
  playChime?: (pitch: number) => void;
  playOceanWave?: (direction: 'In' | 'Out', duration: number) => void;
  stopOceanWaves?: () => void;
  isSimulating?: boolean;
  /** Optional hardware connection flag from App.tsx; blocks localStorage persistence when false. */
  isConnected?: boolean;
  /** Optional SQI epoch rejection flag from App.tsx sanitizer report. */
  epochRejected?: boolean;
  /** Optional beat artifact fraction (0..1); >0.20 activates SQI gate. */
  artifactRate?: number;
  /** Optional Polar H10 chest accelerometer respiration rate (breaths/min). */
  chestRespBpm?: number;
  /** Optional Polar H10 accelerometer active flag. */
  isAccActive?: boolean;
  /** Unified central Breath Pacer linkage (no competing internal pacer). */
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
  mode: any;
  theme: any;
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
  isDragOver?: boolean;
}

const PREFS_KEY = 'heart_resonance_prefs_v2';
interface SweepPrefs {
  presetId: ResonanceProtocolPreset['id'];
  refine: boolean;
  exhaleRatio: 0.5 | 0.6;
}
const DEFAULT_PREFS: SweepPrefs = {
  presetId: 'standard',
  refine: true,
  exhaleRatio: 0.5
};

/** Strictly opt-in audio layers: ALL start OFF on mount (zero surprise sounds). */
interface ResonanceAudioPrefs {
  resonanceDrone: boolean;
  stepChimes: boolean;
  breathTicks: boolean;
  spokenGuide: boolean;
}
const DEFAULT_AUDIO_PREFS: ResonanceAudioPrefs = {
  resonanceDrone: false,
  stepChimes: false,
  breathTicks: false,
  spokenGuide: false
};

interface AudioNotice {
  title: string;
  detail: string;
  tone: 'emerald' | 'amber';
}

const TRACE_COLS = RESONANCE_TRACE_WINDOW_SEC * RESONANCE_TRACE_FS + 1;
const TICK_MS = 250;
const LIVE_ANALYSIS_EVERY_TICKS = 4;

const loadPrefs = (): SweepPrefs => {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw);
    const presetId: SweepPrefs['presetId'] =
      p?.presetId === 'quick' || p?.presetId === 'standard' || p?.presetId === 'clinical'
        ? p.presetId
        : DEFAULT_PREFS.presetId;
    const refine = typeof p?.refine === 'boolean' ? p.refine : DEFAULT_PREFS.refine;
    const exhaleRatio: 0.5 | 0.6 = p?.exhaleRatio === 0.6 ? 0.6 : 0.5;
    return { presetId, refine, exhaleRatio };
  } catch {
    return DEFAULT_PREFS;
  }
};

const fmtMin = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
};

const EMPTY_HR_SERIES: UniformHrSeries = {
  hr: new Float64Array(TRACE_COLS),
  valid: new Uint8Array(TRACE_COLS),
  validCount: 0,
  minHr: 55,
  maxHr: 75,
  meanHr: 65,
  endMs: 0,
  lastValidMs: 0,
  fs: RESONANCE_TRACE_FS,
  windowSec: RESONANCE_TRACE_WINDOW_SEC
};

export const ResonanceTunerModule: React.FC<Props> = ({
  bpm,
  rrIntervals,
  diagnostics,
  onLockFrequency,
  audioConfig,
  stopOceanWaves,
  isSimulating = false,
  isConnected,
  epochRejected,
  artifactRate,
  chestRespBpm,
  isAccActive = false,
  pacerState,
  breathConfig,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  mode,
  theme,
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
  isPowered = true,
  isDragOver
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const intuitive = globalLens === 'INTUITIVE';

  // ---- Preferences & UI drawers ----
  const [prefs, setPrefs] = useState<SweepPrefs>(loadPrefs);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const updatePrefs = (patch: Partial<SweepPrefs>) =>
    setPrefs(p => {
      const next = { ...p, ...patch };
      prefsRef.current = next;
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable
      }
      return next;
    });

  const preset =
    RESONANCE_PROTOCOL_PRESETS.find(p => p.id === prefs.presetId) || RESONANCE_PROTOCOL_PRESETS[1];

  // Opt-in audio: strictly OFF by default on mount
  const [audioPrefs, setAudioPrefs] = useState<ResonanceAudioPrefs>(DEFAULT_AUDIO_PREFS);
  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [audioNotice, setAudioNotice] = useState<AudioNotice | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const [showHistory, setShowHistory] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [lockedBanner, setLockedBanner] = useState<string | null>(null);
  const [persistenceNotice, setPersistenceNotice] = useState<string | null>(null);

  // Synced shared Personal Resonance Profile & sweep history
  const [savedProfile, setSavedProfile] = useState<PersonalResonanceProfile | null>(() =>
    getPersonalResonanceProfile()
  );
  const [history, setHistory] = useState<ResonanceSweepRecord[]>(loadResonanceSweeps);
  const [bridgeRunning, setBridgeRunning] = useState<boolean>(() =>
    Boolean(breathSessionBridge.getSnapshot()?.isRunning)
  );

  useEffect(() => subscribePersonalResonanceProfile(setSavedProfile), []);
  useEffect(() => subscribeResonanceSweeps(setHistory), []);
  useEffect(() => {
    return breathSessionBridge.subscribe(snap => {
      const running = Boolean(snap?.isRunning);
      setBridgeRunning(prev => (prev === running ? prev : running));
    });
  }, []);

  // ---- Sweep Engine State (lifecycle-aware, SQI-gated, empty-buffer-safe) ----
  const [status, setStatus] = useState<ResonanceScanState>('IDLE');
  const [currentStep, setCurrentStep] = useState<QueuedResonanceStep>({
    frequency: RESONANCE_STEPS[0],
    pass: 'sweep',
    retry: false
  });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stepNumber, setStepNumber] = useState(0);
  const [plannedSteps, setPlannedSteps] = useState(RESONANCE_STEPS.length);
  const [results, setResults] = useState<ResonanceStepResult[]>([]);
  const [outcome, setOutcome] = useState<ResonanceOutcome | null>(null);
  const [liveAnalysis, setLiveAnalysis] = useState<StepAnalysis | null>(null);
  const [freshnessTick, setFreshnessTick] = useState(0);

  // Refs synced for 60 fps canvases & intervals (zero stale closures)
  const statusRef = useRef<ResonanceScanState>(status);
  statusRef.current = status;
  const currentRef = useRef<QueuedResonanceStep>(currentStep);
  currentRef.current = currentStep;
  const resultsRef = useRef<ResonanceStepResult[]>(results);
  resultsRef.current = results;
  const outcomeRef = useRef<ResonanceOutcome | null>(outcome);
  outcomeRef.current = outcome;
  const liveAnalysisRef = useRef<StepAnalysis | null>(liveAnalysis);
  liveAnalysisRef.current = liveAnalysis;
  const savedProfileRef = useRef<PersonalResonanceProfile | null>(savedProfile);
  savedProfileRef.current = savedProfile;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;
  const intuitiveRef = useRef(intuitive);
  intuitiveRef.current = intuitive;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const audioConfigRef = useRef(audioConfig);
  audioConfigRef.current = audioConfig;
  const stopOceanWavesRef = useRef(stopOceanWaves);
  stopOceanWavesRef.current = stopOceanWaves;
  const onLockFrequencyRef = useRef(onLockFrequency);
  onLockFrequencyRef.current = onLockFrequency;
  const onSetPacerRateRef = useRef(onSetPacerRate);
  onSetPacerRateRef.current = onSetPacerRate;
  const onStopPacerRef = useRef(onStopPacer);
  onStopPacerRef.current = onStopPacer;
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const breathConfigRef = useRef(breathConfig);
  breathConfigRef.current = breathConfig;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;

  // Beat stream & sweep execution refs
  const beatsRef = useRef<Beat[]>([]);
  const stepBeatsRef = useRef<Beat[]>([]);
  const stepBreathSamplesRef = useRef<{ t: number; v: number }[]>([]);
  const queueRef = useRef<QueuedResonanceStep[]>([]);
  const stepStartRef = useRef(0);
  const stepSecRef = useRef(preset.stepSec);
  const sqiGatedMsRef = useRef(0);
  const lastTickWallMsRef = useRef(0);
  const hiddenAtRef = useRef<number | null>(null);
  const prevBufRef = useRef<number[]>(rrIntervals);
  const lastBeatTRef = useRef<number | null>(null);
  const lastBeatWallMsRef = useRef<number>(0);
  const beatSeqRef = useRef<number>(0);
  const sweepTaintedRef = useRef<boolean>(false);
  const pacerOwnedBySweepRef = useRef<boolean>(false);
  const pacerLinkedAtStartRef = useRef<boolean>(false);
  const lastPacerPhaseRef = useRef<'INHALE' | 'EXHALE' | null>(null);
  const breathBufRef = useRef<{ t: number; v: number }[]>([]);
  const visualBreathBufRef = useRef<{ t: number; v: number }[]>([]);

  // Live SQI, freshness & hardware persistence gate
  const elapsedSinceLastBeatMs =
    lastBeatWallMsRef.current > 0 ? Math.max(0, performance.now() - lastBeatWallMsRef.current) : Infinity;

  const gate = useMemo(
    () =>
      evaluateResonanceGate({
        beatsCount: beatsRef.current.length,
        elapsedSinceLastBeatMs,
        isSimulating,
        isConnected,
        epochRejected,
        artifactRate,
        diagnosticsEpochRejected: diagnostics?.sanitizerReport?.epochRejected,
        diagnosticsValidEpochPct: diagnostics?.sanitizerReport?.validEpochPct,
        sweepTainted: sweepTaintedRef.current
      }),
    // freshnessTick & beatSeqRef.current keep freshness/beat counts reactive cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      freshnessTick,
      rrIntervals,
      isSimulating,
      isConnected,
      epochRejected,
      artifactRate,
      diagnostics?.sanitizerReport?.epochRejected,
      diagnostics?.sanitizerReport?.validEpochPct,
      status
    ]
  );

  const gateRef = useRef(gate);
  gateRef.current = gate;

  // ---- Audio notices & opt-in audio controls ----
  const flashAudioNotice = useCallback(
    (title: string, detail: string, tone: AudioNotice['tone'] = 'emerald') => {
      setAudioNotice({ title, detail, tone });
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
      audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4500);
    },
    []
  );

  const updateAudioPrefs = useCallback(
    (patch: Partial<ResonanceAudioPrefs>) => {
      if (patch.resonanceDrone === true) {
        const started = resonanceAudio.start();
        if (!started) {
          flashAudioNotice(
            'Master audio muted',
            'Unmute global app audio to enable the Resonance Harmonic Drone.',
            'amber'
          );
          return;
        }
      } else if (patch.resonanceDrone === false) {
        resonanceAudio.stop();
      }
      setAudioPrefs(prev => {
        const next = { ...prev, ...patch };
        audioPrefsRef.current = next;
        return next;
      });
    },
    [flashAudioNotice]
  );

  const silenceAllAudio = useCallback(() => {
    resonanceAudio.stopAll();
    sensoryCueEngine.cancelSpeech();
    stopOceanWavesRef.current?.();
    setAudioPrefs(DEFAULT_AUDIO_PREFS);
    audioPrefsRef.current = DEFAULT_AUDIO_PREFS;
  }, []);

  // Keep UI synced if audioArbiter preempts drone or global mute engages
  useEffect(() => {
    return resonanceAudio.subscribe(active => {
      setAudioPrefs(prev => {
        if (prev.resonanceDrone === active) return prev;
        const next = { ...prev, resonanceDrone: active };
        audioPrefsRef.current = next;
        return next;
      });
    });
  }, []);

  // ---- Unified Central Breath Pacer Helpers (Zero Competing Pacer) ----
  const readLinkedPacer = useCallback(
    () =>
      resolveLinkedBreathPacer({
        bridgeSnap: breathSessionBridge.getSnapshot(),
        isPacerRunning: isPacerRunningRef.current,
        pacerState: pacerStateRef.current,
        breathConfig: breathConfigRef.current
      }),
    []
  );

  const driveCentralPacer = useCallback(
    (rateBpm: number, startIfStopped: boolean, inhaleFrac: number): boolean => {
      if (onSetPacerRateRef.current) {
        onSetPacerRateRef.current(rateBpm, startIfStopped, inhaleFrac);
        return true;
      }
      const snap = breathSessionBridge.getSnapshot();
      if (snap?.onSetRateBpm) {
        snap.onSetRateBpm(rateBpm, startIfStopped, inhaleFrac);
        return true;
      }
      // Fallback: sync breathConfig & resonantFreq via onLockFrequency without spawning a competing pacer
      onLockFrequencyRef.current(rateBpm, 1 - inhaleFrac);
      return false;
    },
    []
  );

  const stopCentralPacer = useCallback(() => {
    if (onStopPacerRef.current) {
      onStopPacerRef.current();
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap && snap.isRunning && snap.onToggleRun) {
      snap.onToggleRun();
    }
  }, []);

  // ---- Superfluid canvas caches (reset cleanly on empty buffers) ----
  const traceFluidRef = useRef(
    new WaveformFluid({
      columns: TRACE_COLS,
      windowSec: RESONANCE_TRACE_WINDOW_SEC,
      omega: 6.0
    })
  );
  const traceCacheRef = useRef<{ beatSeq: number; series: UniformHrSeries }>({
    beatSeq: -1,
    series: EMPTY_HR_SERIES
  });
  const traceScaleLoRef = useRef(55);
  const traceScaleHiRef = useRef(75);
  const traceScalePrimedRef = useRef(false);
  const traceXsRef = useRef(new Float32Array(TRACE_COLS));
  const traceYsRef = useRef(new Float32Array(TRACE_COLS));
  const traceBreathXsRef = useRef(new Float32Array(TRACE_COLS));
  const traceBreathYsRef = useRef(new Float32Array(TRACE_COLS));
  const traceHeartAtBreathYsRef = useRef(new Float32Array(TRACE_COLS));
  const traceHoverRef = useRef<number | null>(null);
  const curveHoverRef = useRef<number | null>(null);
  const [curveHovering, setCurveHovering] = useState(false);
  const heartEdgeMsRef = useRef(0);
  const orbScaleGlideRef = useRef(0.35);

  const [curveGliding, setCurveGliding] = useState(false);
  const curveGlidingRef = useRef(false);
  curveGlidingRef.current = curveGliding;
  useEffect(() => {
    if (results.length === 0 && status === 'IDLE' && !savedProfile) {
      setCurveGliding(false);
      return;
    }
    setCurveGliding(true);
    const t = window.setTimeout(() => setCurveGliding(false), 1400);
    return () => window.clearTimeout(t);
  }, [results.length, status, savedProfile]);

  const curveFluidRef = useRef({
    scores: new SpectrumFluid({ omega: 5.5, floor: 0 }),
    grid: new Float32Array(0),
    target: new Float32Array(0),
    xs: new Float32Array(0),
    ys: new Float32Array(0)
  });

  // ---- Beat Ingestion with Empty-Buffer Reset & SQI Quarantine ----
  useEffect(() => {
    const { fresh, reset } = diffNewRrIntervals(prevBufRef.current, rrIntervals);
    prevBufRef.current = rrIntervals;

    if (reset) {
      beatsRef.current = [];
      stepBeatsRef.current = [];
      stepBreathSamplesRef.current = [];
      lastBeatTRef.current = null;
      lastBeatWallMsRef.current = 0;
      beatSeqRef.current = 0;
      traceCacheRef.current = { beatSeq: -1, series: EMPTY_HR_SERIES };
      traceFluidRef.current.reset();
      traceScalePrimedRef.current = false;
      heartEdgeMsRef.current = 0;
      setLiveAnalysis(null);
      setFreshnessTick(t => t + 1);
      return;
    }

    if (fresh.length === 0) return;

    const now = performance.now();
    const sum = fresh.reduce((a, b) => a + b, 0);
    const last = lastBeatTRef.current;
    let t = last !== null && Math.abs(last + sum - now) < 3000 ? last : now - sum;

    const isNoisyNow = gateRef.current.signalNoisy;
    if (statusRef.current === 'SCANNING' && (isSimulatingRef.current || isConnectedRef.current === false)) {
      sweepTaintedRef.current = true;
    }

    const beats = beatsRef.current;
    for (const rr of fresh) {
      t += rr;
      beats.push({ t, rr });
      if (statusRef.current === 'SCANNING' && !isNoisyNow) {
        const rel = t - stepStartRef.current;
        if (rel >= settleMsFor(stepSecRef.current) && rel <= stepSecRef.current * 1000) {
          stepBeatsRef.current.push({ t: rel, rr });
        }
      }
    }
    lastBeatTRef.current = t;
    lastBeatWallMsRef.current = now;
    beatSeqRef.current += 1;

    const cutoff = now - 90000;
    while (beats.length && beats[0].t < cutoff) beats.shift();
  }, [rrIntervals]);

  // ---- Sweep Step Control ----
  const beginStep = useCallback(
    (step: QueuedResonanceStep, announce = true): boolean => {
      currentRef.current = step;
      setCurrentStep(step);
      stepStartRef.current = performance.now();
      stepBeatsRef.current = [];
      stepBreathSamplesRef.current = [];
      sqiGatedMsRef.current = 0;
      setElapsedSec(0);
      setLiveAnalysis(null);
      setStepNumber(n => n + 1);

      const inhaleFrac = 1 - prefsRef.current.exhaleRatio;
      const linked = driveCentralPacer(step.frequency, true, inhaleFrac);

      if (announce) {
        if (audioPrefsRef.current.stepChimes) {
          resonanceAudio.playStepChime(false);
        }
        if (audioPrefsRef.current.spokenGuide) {
          sensoryCueEngine.speak(
            `Next pace: ${step.frequency.toFixed(2).replace(/\.?0+$/, '')} breaths per minute.`,
            { interrupt: true, force: true }
          );
        }
      }
      return linked;
    },
    [driveCentralPacer]
  );

  const stopScanInternal = useCallback(
    (releasePacer = true) => {
      queueRef.current = [];
      statusRef.current = 'IDLE';
      setStatus('IDLE');
      setElapsedSec(0);
      setLiveAnalysis(null);
      sqiGatedMsRef.current = 0;
      hiddenAtRef.current = null;
      stopOceanWavesRef.current?.();
      if (releasePacer && pacerOwnedBySweepRef.current) {
        pacerOwnedBySweepRef.current = false;
        pacerLinkedAtStartRef.current = false;
        stopCentralPacer();
      }
    },
    [stopCentralPacer]
  );

  const handleStartSweep = useCallback(() => {
    const activePreset =
      RESONANCE_PROTOCOL_PRESETS.find(p => p.id === prefsRef.current.presetId) ||
      RESONANCE_PROTOCOL_PRESETS[1];
    stepSecRef.current = activePreset.stepSec;
    const queue: QueuedResonanceStep[] = RESONANCE_STEPS.map(f => ({
      frequency: f,
      pass: 'sweep',
      retry: false
    }));
    const first = queue.shift()!;
    queueRef.current = queue;
    resultsRef.current = [];
    setResults([]);
    setOutcome(null);
    setLockedBanner(null);
    setPersistenceNotice(null);
    setStepNumber(0);
    setPlannedSteps(RESONANCE_STEPS.length + (prefsRef.current.refine ? 2 : 0));
    sweepTaintedRef.current = isSimulatingRef.current || isConnectedRef.current === false;
    breathBufRef.current = [];
    visualBreathBufRef.current = [];
    curveFluidRef.current.scores.reset();

    statusRef.current = 'SCANNING';
    setStatus('SCANNING');

    const linked = beginStep(first, false);
    pacerOwnedBySweepRef.current = true;
    pacerLinkedAtStartRef.current = linked;
  }, [beginStep]);

  const handleStopSweep = useCallback(() => {
    stopScanInternal(true);
  }, [stopScanInternal]);

  const finishStep = useCallback(() => {
    const step = currentRef.current;
    const stepSec = stepSecRef.current;
    const windowMs = Math.max(1, stepSec * 1000 - settleMsFor(stepSec));
    const { analysis, valid, sqiRejectedFrac } = evaluateResonanceStep(
      stepBeatsRef.current,
      step.frequency,
      windowMs,
      sqiGatedMsRef.current,
      stepBreathSamplesRef.current
    );

    const kept = resultsRef.current.filter(
      r => !(step.retry && r.frequency === step.frequency && r.pass === step.pass)
    );
    const { list, outcome: nextOutcome } = rescoreResonanceSteps([
      ...kept,
      {
        frequency: step.frequency,
        pass: step.pass,
        analysis,
        valid,
        retried: step.retry,
        sqiRejectedFrac,
        score: 0
      }
    ]);
    resultsRef.current = list;
    setResults(list);

    if (!valid && !step.retry) {
      queueRef.current.push({ ...step, retry: true });
      setPlannedSteps(p => p + 1);
    }

    const slower = queueRef.current.length === 0 && step.pass === 'sweep'
      ? paceBelowWinner(nextOutcome?.best, list.filter(r => r.pass === 'sweep').map(r => r.frequency))
      : null;
    if (slower !== null) {
      queueRef.current.push({ frequency: slower, pass: 'sweep', retry: false });
      setPlannedSteps(p => p + 1);
    }

    // Queue +-0.25 BPM refine pass after coarse sweep completes
    if (!queueRef.current.length && step.pass === 'sweep' && prefsRef.current.refine && nextOutcome) {
      const measured = new Set(list.map(r => r.frequency));
      const refineSteps = buildRefineSteps(nextOutcome.best, measured);
      queueRef.current.push(...refineSteps);
      setPlannedSteps(p => p - 2 + refineSteps.length);
    } else if (
      !queueRef.current.length &&
      step.pass === 'sweep' &&
      prefsRef.current.refine &&
      !nextOutcome
    ) {
      setPlannedSteps(p => p - 2);
    }

    const next = queueRef.current.shift();
    if (next) {
      beginStep(next, true);
      return;
    }

    setOutcome(nextOutcome);
    setLiveAnalysis(null);
    const finalStatus: ResonanceScanState = nextOutcome ? 'COMPLETE' : 'NO_SIGNAL';
    statusRef.current = finalStatus;
    setStatus(finalStatus);

    if (pacerOwnedBySweepRef.current) {
      pacerOwnedBySweepRef.current = false;
      pacerLinkedAtStartRef.current = false;
      stopCentralPacer();
    }

    if (nextOutcome) {
      if (audioPrefsRef.current.stepChimes) {
        resonanceAudio.playStepChime(true);
      }
      if (audioPrefsRef.current.spokenGuide) {
        sensoryCueEngine.speak(
          `Sweep complete. Your best pace today is ${nextOutcome.refined.toFixed(2)} breaths per minute.`,
          { interrupt: true, force: true }
        );
      }
    }
  }, [beginStep, stopCentralPacer]);

  // ---- Lifecycle Cleanup on Hide / Power-Off / Unmount ----
  useEffect(() => {
    if (!isPowered) {
      stopScanInternal(true);
      silenceAllAudio();
      return;
    }
    if (isHidden) {
      resonanceAudio.onUnmount();
      sensoryCueEngine.cancelSpeech();
      stopOceanWavesRef.current?.();
      if (statusRef.current === 'SCANNING' && hiddenAtRef.current === null) {
        hiddenAtRef.current = performance.now();
      }
    } else if (hiddenAtRef.current !== null) {
      // Shift step anchor forward by hidden duration so resume never skips beats/steps
      const pausedMs = Math.max(0, performance.now() - hiddenAtRef.current);
      if (statusRef.current === 'SCANNING') {
        stepStartRef.current += pausedMs;
      }
      hiddenAtRef.current = null;
    }
  }, [isHidden, isPowered, stopScanInternal, silenceAllAudio]);

  useEffect(() => {
    return () => {
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
      resonanceAudio.onUnmount();
      sensoryCueEngine.cancelSpeech();
      stopOceanWavesRef.current?.();
      if (pacerOwnedBySweepRef.current) {
        pacerOwnedBySweepRef.current = false;
        stopCentralPacer();
      }
    };
  }, [stopCentralPacer]);

  // ---- Unified 4 Hz Sweep & Central Pacer Watcher (Strictly paused when isHidden || !isPowered) ----
  useEffect(() => {
    if (isHidden || !isPowered) {
      lastPacerPhaseRef.current = null;
      return;
    }
    let ticks = 0;
    lastTickWallMsRef.current = performance.now();

    const iv = window.setInterval(() => {
      const now = performance.now();
      const dtMs = Math.max(0, Math.min(2000, now - lastTickWallMsRef.current));
      lastTickWallMsRef.current = now;
      ticks += 1;

      if (ticks % 4 === 0) {
        setFreshnessTick(t => t + 1);
      }

      // 1. Sample single unified central Breath Pacer
      const linked = readLinkedPacer();
      const bBuf = breathBufRef.current;
      if (linked) {
        bBuf.push({ t: now, v: linked.volume01 });
        const cutoff = now - (RESONANCE_TRACE_WINDOW_SEC + 3) * 1000;
        while (bBuf.length && bBuf[0].t < cutoff) bBuf.shift();
        if (statusRef.current === 'SCANNING') {
          const relMs = now - stepStartRef.current;
          const settleMs = settleMsFor(stepSecRef.current);
          if (relMs >= settleMs && relMs <= stepSecRef.current * 1000) {
            stepBreathSamplesRef.current.push({ t: relMs, v: linked.volume01 });
          }
        }

        if (lastPacerPhaseRef.current && lastPacerPhaseRef.current !== linked.phase) {
          if (audioPrefsRef.current.breathTicks) {
            const isIn = linked.phase === 'INHALE';
            resonanceAudio.playBreathTick(
              isIn,
              isIn ? audioConfigRef.current?.inhalePitch : audioConfigRef.current?.exhalePitch
            );
          }
        }
        lastPacerPhaseRef.current = linked.phase;

        if (resonanceAudio.isActive()) {
          resonanceAudio.update({
            smoothness01: liveAnalysisRef.current?.smoothness ?? 0.35,
            breathVolume01: linked.volume01,
            signalNoisy: gateRef.current.signalNoisy
          });
        }
      } else {
        lastPacerPhaseRef.current = null;
        if (bBuf.length && now - bBuf[bBuf.length - 1].t > 5000) {
          breathBufRef.current = [];
        }
        if (resonanceAudio.isActive()) {
          resonanceAudio.update({
            smoothness01: liveAnalysisRef.current?.smoothness ?? 0.25,
            breathVolume01: null,
            signalNoisy: gateRef.current.signalNoisy
          });
        }
      }

      // 2. Sweep progression (only while SCANNING)
      if (statusRef.current !== 'SCANNING') return;

      const elapsed = (now - stepStartRef.current) / 1000;
      setElapsedSec(elapsed);

      // Sync sweep stop if the user explicitly stops the central Breath Pacer externally
      if (pacerLinkedAtStartRef.current && !linked && elapsed > 1.8) {
        stopScanInternal(false);
        pacerOwnedBySweepRef.current = false;
        pacerLinkedAtStartRef.current = false;
        return;
      }

      // Track SQI downtime during the scoring portion of the step
      const settleMs = settleMsFor(stepSecRef.current);
      if (elapsed * 1000 >= settleMs && gateRef.current.signalNoisy) {
        sqiGatedMsRef.current += dtMs;
      }

      if (
        ticks % LIVE_ANALYSIS_EVERY_TICKS === 0 &&
        elapsed * 1000 >= settleMs &&
        stepBeatsRef.current.length >= RESONANCE_MIN_LIVE_BEATS &&
        gateRef.current.isSignalFresh
      ) {
        const evalRes = evaluateResonanceStep(
          stepBeatsRef.current,
          currentRef.current.frequency,
          Math.max(1, elapsed * 1000 - settleMs),
          sqiGatedMsRef.current,
          stepBreathSamplesRef.current
        );
        setLiveAnalysis(evalRes.analysis);
      }

      if (elapsed >= stepSecRef.current) {
        finishStep();
      }
    }, TICK_MS);

    return () => window.clearInterval(iv);
  }, [isHidden, isPowered, readLinkedPacer, finishStep, stopScanInternal]);

  // ---- Real-Hardware-Only Persistence on Sweep Complete ----
  const savedRunRef = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'COMPLETE' || !outcome) return;
    const key = `${stepNumber}_${outcome.best}_${results.length}`;
    if (savedRunRef.current === key) return;
    savedRunRef.current = key;

    const persistGate = evaluateResonanceGate({
      beatsCount: beatsRef.current.length,
      elapsedSinceLastBeatMs: 0,
      isSimulating: isSimulatingRef.current,
      isConnected: isConnectedRef.current,
      epochRejected,
      artifactRate,
      diagnosticsEpochRejected: diagnostics?.sanitizerReport?.epochRejected,
      diagnosticsValidEpochPct: diagnostics?.sanitizerReport?.validEpochPct,
      sweepTainted: sweepTaintedRef.current
    });

    if (!persistGate.canPersistHardware) {
      const reasonMsg =
        persistGate.persistenceBlockReason === 'SIMULATING' ||
        persistGate.persistenceBlockReason === 'TAINTED_SWEEP'
          ? 'Demo mode active — sweep results are preview-only (Personal Profile and sweep history not saved).'
          : persistGate.persistenceBlockReason === 'DISCONNECTED'
            ? 'Sensor disconnected — connect Polar H10 hardware to persist Personal Profile and sweep history.'
            : 'Signal quality gate active — sweep not saved to Personal Profile.';
      setPersistenceNotice(reasonMsg);
      return;
    }

    setPersistenceNotice(null);
    const valid = results.filter(r => r.valid);
    const meanHr = valid.length ? valid.reduce((a, r) => a + r.analysis.meanHr, 0) / valid.length : bpm;
    const bestStep = results.find(r => r.frequency === outcome.best);

    appendResonanceSweep({
      protocol: preset.id,
      stepSec: stepSecRef.current,
      bestFreq: outcome.best,
      refinedFreq: outcome.refined,
      confidence: outcome.confidence,
      meanHr,
      steps: results.map(r => ({
        frequency: r.frequency,
        pass: r.pass,
        rsaAmplitude: r.analysis.rsaAmplitude,
        lfPower: r.analysis.lfPower,
        phaseDeg: r.analysis.phaseDeg,
        rmssd: r.analysis.rmssd,
        quality: r.analysis.quality,
        score: r.score,
        valid: r.valid
      }))
    });

    const profilePayload = buildProfileFromSweep(outcome, results, prefsRef.current.exhaleRatio);
    savePersonalResonanceProfile(profilePayload);

    try {
      const smoothnessPct = Math.round(
        Math.max(0, Math.min(100, (bestStep?.analysis.smoothness || 0) * 100))
      );
      appendCoherenceSession({
        bpm: Math.round(meanHr),
        rmssd: Math.round(bestStep?.analysis.rmssd || 0),
        coherenceScore: smoothnessPct,
        syntropyIndex: 0,
        breathCadenceBpm: outcome.refined,
        sourceMetricType: 'RESONANCE_SCAN',
        tag: 'Breathwork',
        captureMode: 'auto',
        note: `Resonance sweep · peak ${outcome.best.toFixed(2)} BPM (refined ${outcome.refined.toFixed(2)}) · R² ${smoothnessPct}% · conf ${Math.round(outcome.confidence * 100)}%`
      });
    } catch {
      // Optional coherence ledger
    }
  }, [
    status,
    outcome,
    results,
    stepNumber,
    preset.id,
    bpm,
    epochRejected,
    artifactRate,
    diagnostics?.sanitizerReport?.epochRejected,
    diagnostics?.sanitizerReport?.validEpochPct
  ]);

  // ---- Palette (Clean Dark + Light Mode Contrast) ----
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.14)',
            text: '#94a3b8',
            textStrong: '#f8fafc',
            heart: '#38bdf8',
            breath: '#ec4899',
            breathStroke: 'rgba(236,72,153,0.72)',
            emerald: '#10b981',
            amber: '#f59e0b',
            violet: '#a855f7',
            cyan: '#06b6d4',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.34)',
            dotStroke: '#020617'
          }
        : {
            grid: 'rgba(15,23,42,0.12)',
            text: '#475569',
            textStrong: '#0f172a',
            heart: '#0284c7',
            breath: '#db2777',
            breathStroke: 'rgba(219,39,119,0.72)',
            emerald: '#059669',
            amber: '#d97706',
            violet: '#7c3aed',
            cyan: '#0891b2',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(15,23,42,0.22)',
            dotStroke: '#f8fafc'
          },
    [isDarkMode]
  );
  const palRef = useRef(pal);
  palRef.current = pal;

  // ---- Cached Curve Data (Computed only when sweep/profile updates, NEVER per 60 fps frame) ----
  const preparedCurve = useMemo(() => {
    const bestMap = new Map<number, ResonanceStepResult>();
    results.forEach(r => {
      const ex = bestMap.get(r.frequency);
      if (!ex || r.score > ex.score) bestMap.set(r.frequency, r);
    });

    const showingSavedProfile =
      status === 'IDLE' && results.length === 0 && Boolean(savedProfile && savedProfile.steps.length >= 2);
    const savedPoints: ProfileCurvePoint[] = showingSavedProfile
      ? profileToCurveDisplaySteps(savedProfile)
      : [];
    const savedMap = new Map<number, ProfileCurvePoint>();
    savedPoints.forEach(pt => savedMap.set(pt.frequency, pt));

    const freqSet = new Set<number>([...RESONANCE_STEPS]);
    results.forEach(r => freqSet.add(r.frequency));
    if (showingSavedProfile) {
      savedPoints.forEach(pt => freqSet.add(pt.frequency));
    }
    if (status === 'SCANNING') {
      freqSet.add(currentStep.frequency);
    }

    const freqs = Array.from(freqSet).sort((a, b) => b - a);
    return {
      freqs,
      bestMap,
      savedMap,
      showingSavedProfile,
      savedRateBpm: savedProfile?.rateBpm ?? null
    };
  }, [results, status, currentStep.frequency, savedProfile]);

  const preparedCurveRef = useRef(preparedCurve);
  preparedCurveRef.current = preparedCurve;

  // ---- Canvas 1: Synchronized Breath Mirror Orb (60 fps) ----
  const drawPacerOrb = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const p = palRef.current;
      const dark = isDarkModeRef.current;
      const pl = intuitiveRef.current;
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const maxR = Math.min(width, height) * 0.36;
      const minR = maxR * 0.32;

      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const st = statusRef.current;
      const linked = readLinkedPacer();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (st === 'SCANNING' || linked) {
        const freq =
          st === 'SCANNING'
            ? currentRef.current.frequency
            : linked && linked.rateBpm > 0
              ? linked.rateBpm
              : savedProfileRef.current?.rateBpm ?? 6.0;
        const elapsedStepSec = Math.max(0, (performance.now() - stepStartRef.current) / 1000);
        const inhaleFrac = 1 - prefsRef.current.exhaleRatio;

        let targetVol: number;
        let isInhale: boolean;
        if (linked) {
          targetVol = linked.volume01;
          isInhale = linked.phase === 'INHALE';
        } else {
          const guide = pacedBreathVolumeAt(elapsedStepSec, freq, inhaleFrac);
          targetVol = guide.volume01;
          isInhale = guide.phase === 'INHALE';
        }

        const smoothVol = (orbScaleGlideRef.current = glide(
          orbScaleGlideRef.current,
          targetVol,
          14,
          dt
        ));
        const r = minR + smoothVol * (maxR - minR);
        const isSettling =
          st === 'SCANNING' && elapsedStepSec * 1000 < settleMsFor(stepSecRef.current);
        const accent = gateRef.current.signalNoisy
          ? p.amber
          : isInhale
            ? p.breath
            : p.emerald;

        const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        grad.addColorStop(0, `${accent}${dark ? '48' : '34'}`);
        grad.addColorStop(1, `${accent}0d`);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Step progress ring during active sweep
        if (st === 'SCANNING') {
          const prog = Math.min(1, elapsedStepSec / Math.max(1, stepSecRef.current));
          ctx.beginPath();
          ctx.arc(cx, cy, maxR + 6, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
          ctx.strokeStyle = isSettling ? p.amber : p.breath;
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.fillStyle = p.textStrong;
        ctx.font = '600 19px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillText(
          `${freq.toFixed(2).replace(/0$/, '')}${pl ? '/m' : ' BPM'}`,
          cx,
          cy - 8
        );
        ctx.fillStyle = accent;
        ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(
          isInhale ? (pl ? 'BREATHE IN' : 'INHALE') : pl ? 'BREATHE OUT' : 'EXHALE',
          cx,
          cy + 12
        );

        if (linked && st !== 'SCANNING') {
          ctx.fillStyle = p.text;
          ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText('LINKED PACER', cx, height - 10);
        }
      } else {
        const out = outcomeRef.current;
        const prof = savedProfileRef.current;
        if (st === 'COMPLETE' && out) {
          ctx.beginPath();
          ctx.arc(cx, cy, maxR * 0.74, 0, Math.PI * 2);
          ctx.fillStyle = dark ? 'rgba(16,185,129,0.14)' : 'rgba(5,150,105,0.10)';
          ctx.fill();
          ctx.strokeStyle = p.emerald;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = p.textStrong;
          ctx.font = '600 20px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText(`${out.refined.toFixed(2)}${pl ? '/m' : ' BPM'}`, cx, cy - 8);
          ctx.fillStyle = p.emerald;
          ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText(
            pl
              ? `${(60 / out.refined).toFixed(1)}s PER BREATH`
              : `${(60 / out.refined).toFixed(1)}s CYCLE`,
            cx,
            cy + 13
          );
        } else if (st === 'NO_SIGNAL') {
          ctx.fillStyle = p.amber;
          ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.fillText(pl ? 'Not enough clean beats' : 'Quality gate not met', cx, cy - 6);
          ctx.fillStyle = p.text;
          ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.fillText(
            pl ? 'Check strap contact and retry' : 'Verify sensor contact & retry sweep',
            cx,
            cy + 12
          );
        } else if (prof) {
          ctx.beginPath();
          ctx.arc(cx, cy, maxR * 0.62, 0, Math.PI * 2);
          ctx.fillStyle = dark ? 'rgba(16,185,129,0.10)' : 'rgba(5,150,105,0.08)';
          ctx.fill();
          ctx.strokeStyle = p.emerald;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = p.textStrong;
          ctx.font = '600 18px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText(`${prof.rateBpm.toFixed(2)}${pl ? '/m' : ' BPM'}`, cx, cy - 8);
          ctx.fillStyle = p.emerald;
          ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText(pl ? 'YOUR SAVED PACE' : 'SYNCED RF PROFILE', cx, cy + 12);
        } else {
          ctx.beginPath();
          ctx.arc(cx, cy, maxR * 0.74, 0, Math.PI * 2);
          ctx.strokeStyle = p.breathStroke;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = p.textStrong;
          ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText(pl ? '7.0 -> 4.5 /min' : '7.0 -> 4.5 BPM', cx, cy - 6, maxR * 1.32);
          ctx.fillStyle = p.text;
          ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.fillText(
            pl ? `tests ${RESONANCE_STEPS.length} slow paces` : `${RESONANCE_STEPS.length}-step sweep`,
            cx,
            cy + 13,
            maxR * 1.28
          );
        }
      }
    },
    [readLinkedPacer]
  );

  // ---- Canvas 2: 60 fps Superfluid HR vs Breath Trace (Cached Per-Beat DSP) ----
  const drawTrace = useCallback(
    ({ ctx, width, height, dt, elapsed, calm }: CanvasDrawContext) => {
      const p = palRef.current;
      const dark = isDarkModeRef.current;
      ctx.clearRect(0, 0, width, height);

      const padL = 28;
      const padR = 8;
      const padT = 8;
      const padB = 10;
      const w = Math.max(20, width - padL - padR);
      const h = Math.max(16, height - padT - padB);
      const wallNow = performance.now();

      // Update cached 4 Hz resampled + Gaussian-smoothed HR ONLY when a new beat arrives
      const curSeq = beatSeqRef.current;
      if (traceCacheRef.current.beatSeq !== curSeq) {
        const endMs = lastBeatTRef.current ?? wallNow;
        traceCacheRef.current = {
          beatSeq: curSeq,
          series: resampleBeatsToUniformHr(
            beatsRef.current,
            endMs,
            RESONANCE_TRACE_WINDOW_SEC,
            RESONANCE_TRACE_FS
          )
        };
      }

      // Capture smooth ~35 Hz visual breath trail from linked central pacer
      const linked = readLinkedPacer();
      const vBreathBuf = visualBreathBufRef.current;
      if (linked) {
        const lastPt = vBreathBuf.length > 0 ? vBreathBuf[vBreathBuf.length - 1] : null;
        if (!lastPt || wallNow - lastPt.t >= 28) {
          vBreathBuf.push({ t: wallNow, v: linked.volume01 });
          const cutoff = wallNow - (RESONANCE_TRACE_WINDOW_SEC + 3) * 1000;
          while (vBreathBuf.length && vBreathBuf[0].t < cutoff) vBreathBuf.shift();
        }
      } else if (vBreathBuf.length && wallNow - vBreathBuf[vBreathBuf.length - 1].t > 5000) {
        visualBreathBufRef.current = [];
      }

      const cached = traceCacheRef.current.series;
      const isFresh = gateRef.current.isSignalFresh;

      if (cached.validCount < 4 || !isFresh) {
        ctx.fillStyle = p.text;
        ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          cached.validCount > 0 && !isFresh
            ? intuitiveRef.current
              ? 'Signal paused — waiting for live beats...'
              : 'Signal stale (>8 s) — awaiting beats...'
            : intuitiveRef.current
              ? 'Waiting for heartbeats...'
              : 'Awaiting live RR beats...',
          width / 2,
          height / 2
        );
        return;
      }

      // Phase-locked 1-beat real-data conveyor: Heart tip glides smoothly on confirmed beats
      // (strictly <= lastValidMs so the leading edge never dips to 0 or whips backward)
      const fluid = traceFluidRef.current;
      const nCols = cached.hr.length;
      const endMs = cached.endMs;
      const lastValidMs = cached.lastValidMs > 0 ? cached.lastValidMs : endMs;
      const startMs = endMs - RESONANCE_TRACE_WINDOW_SEC * 1000;
      const spanMs = RESONANCE_TRACE_WINDOW_SEC * 1000;

      const desiredEdgeMs = wallNow - 900;
      const targetEdgeMs = Math.min(desiredEdgeMs, lastValidMs);
      const prevEdgeMs = heartEdgeMsRef.current;
      let heartEdgeMs: number;
      if (prevEdgeMs <= 0 || Math.abs(targetEdgeMs - prevEdgeMs) > 3500) {
        heartEdgeMs = targetEdgeMs;
      } else if (targetEdgeMs >= prevEdgeMs) {
        const lagDiff = targetEdgeMs - prevEdgeMs;
        heartEdgeMs =
          lagDiff <= dt * 1000 * 1.4 ? targetEdgeMs : glide(prevEdgeMs, targetEdgeMs, 4.5, dt);
      } else {
        heartEdgeMs = prevEdgeMs;
      }
      heartEdgeMsRef.current = heartEdgeMs;
      const advanceSec =
        prevEdgeMs > 0 ? Math.max(0, Math.min(0.25, (heartEdgeMs - prevEdgeMs) / 1000)) : 0;
      const heartLagSec = Math.max(
        0.05,
        Math.min(RESONANCE_TRACE_WINDOW_SEC - 2, (wallNow - heartEdgeMs) / 1000)
      );

      fluid.step(
        ageFromHeartHead => {
          const tSample = heartEdgeMs - ageFromHeartHead * 1000;
          const pos = ((tSample - startMs) / spanMs) * (nCols - 1);
          if (pos < 0 || pos > nCols - 1) return null;
          const i0 = Math.floor(pos);
          const i1 = Math.min(nCols - 1, i0 + 1);
          if (!cached.valid[i0] || !cached.valid[i1]) return null;
          return sampleMonotoneCubic(cached.hr, pos);
        },
        dt,
        advanceSec,
        curSeq
      );

      if (!fluid.ready) return;

      // Smooth breathing Y range
      if (!traceScalePrimedRef.current) {
        traceScaleLoRef.current = cached.minHr;
        traceScaleHiRef.current = cached.maxHr;
        traceScalePrimedRef.current = true;
      } else {
        traceScaleLoRef.current = glide(traceScaleLoRef.current, cached.minHr, 3.0, dt);
        traceScaleHiRef.current = glide(traceScaleHiRef.current, cached.maxHr, 3.0, dt);
      }
      const lo = traceScaleLoRef.current;
      const hi = Math.max(lo + 6, traceScaleHiRef.current);

      const xOfAge = (ageSec: number) => padL + w - (ageSec / RESONANCE_TRACE_WINDOW_SEC) * w;
      const yOfHr = (hrVal: number) => padT + h - ((hrVal - lo) / (hi - lo)) * h;

      // Subtle midline grid
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT + h * 0.5);
      ctx.lineTo(padL + w, padT + h * 0.5);
      ctx.stroke();

      // Build Heart spline points shifted by heartLagSec so x aligns to real wall-clock age
      const xs = traceXsRef.current;
      const ys = traceYsRef.current;
      let firstVisibleCol = TRACE_COLS;
      let cnt = 0;
      for (let k = fluid.validStart; k < TRACE_COLS; k++) {
        const wallAge = heartLagSec + fluid.ageOf(k);
        if (wallAge > RESONANCE_TRACE_WINDOW_SEC + 1e-4) continue;
        if (firstVisibleCol === TRACE_COLS) firstVisibleCol = k;
        xs[cnt] = xOfAge(wallAge);
        ys[cnt] = yOfHr(fluid.values[k]);
        cnt++;
      }

      // Build Breath spline points (linked central pacer buffer OR analytical step guide when scanning)
      const activeBreathBuf = vBreathBuf.length >= 2 ? vBreathBuf : breathBufRef.current;
      const hasLinkedBuf = activeBreathBuf.length >= 2;
      const isScanning = statusRef.current === 'SCANNING';
      const inhaleFrac = 1 - prefsRef.current.exhaleRatio;
      const stepFreq = currentRef.current.frequency;
      const stepOrigin = stepStartRef.current;

      const bXs = traceBreathXsRef.current;
      const bYs = traceBreathYsRef.current;
      const hAtBYs = traceHeartAtBreathYsRef.current;
      let bCnt = 0;

      if ((hasLinkedBuf || isScanning) && firstVisibleCol < TRACE_COLS) {
        let bi = 0;
        for (let k = firstVisibleCol; k < TRACE_COLS; k++) {
          const wallAge = heartLagSec + fluid.ageOf(k);
          const tMs = wallNow - wallAge * 1000;
          let vol: number | null = null;
          if (hasLinkedBuf) {
            const firstPt = activeBreathBuf[0];
            const lastPt = activeBreathBuf[activeBreathBuf.length - 1];
            if (tMs >= firstPt.t && tMs <= lastPt.t) {
              while (bi < activeBreathBuf.length - 2 && activeBreathBuf[bi + 1].t < tMs) bi++;
              const b0 = activeBreathBuf[bi];
              const b1 = activeBreathBuf[Math.min(bi + 1, activeBreathBuf.length - 1)];
              const frac = b1.t > b0.t ? Math.max(0, Math.min(1, (tMs - b0.t) / (b1.t - b0.t))) : 0;
              vol = b0.v + (b1.v - b0.v) * frac;
            }
          } else if (isScanning && tMs >= stepOrigin) {
            vol = pacedBreathVolumeAt((tMs - stepOrigin) / 1000, stepFreq, inhaleFrac).volume01;
          }
          if (vol === null) continue;
          bXs[bCnt] = xOfAge(wallAge);
          bYs[bCnt] = padT + h - vol * h;
          hAtBYs[bCnt] = yOfHr(fluid.values[k]);
          bCnt++;
        }
      }

      // Soft translucent coupling ribbon between HR and Breath
      if (bCnt >= 3) {
        ctx.save();
        ctx.fillStyle = dark ? 'rgba(236,72,153,0.10)' : 'rgba(219,39,119,0.08)';
        ctx.beginPath();
        traceMonotoneSpline(ctx, bXs, hAtBYs, bCnt);
        traceMonotoneSplineReverse(ctx, bXs, bYs, bCnt, true);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Breath curve
        ctx.save();
        ctx.strokeStyle = p.breathStroke;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, bXs, bYs, bCnt);
        ctx.stroke();
        ctx.restore();
      }

      // Primary HR Superfluid Spline + leading halo
      if (cnt >= 2) {
        const lineColor = gateRef.current.signalNoisy ? p.amber : p.heart;
        ctx.save();
        ctx.strokeStyle = lineColor;
        ctx.globalAlpha = dark ? 0.22 : 0.14;
        ctx.lineWidth = 4.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, cnt);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.85;
        ctx.stroke();

        // Leading pulse dot
        const headX = xs[cnt - 1];
        const headY = ys[cnt - 1];
        ctx.fillStyle = lineColor;
        ctx.globalAlpha = 0.26;
        ctx.beginPath();
        ctx.arc(headX, headY, 4.5 + 1.2 * Math.sin(elapsed * 3.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(headX, headY, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Y-axis bounds
      ctx.fillStyle = p.text;
      ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(calm('hi', hi.toFixed(0)), padL - 4, padT);
      ctx.textBaseline = 'bottom';
      ctx.fillText(calm('lo', lo.toFixed(0)), padL - 4, height - padB);

      // Interactive hover crosshair probe
      const hx = traceHoverRef.current;
      if (hx !== null && hx >= 0 && hx <= 1) {
        const px = padL + hx * w;
        const secAgo = (1 - hx) * RESONANCE_TRACE_WINDOW_SEC;
        const heartAge = secAgo - heartLagSec;
        const sample = heartAge >= 0 ? fluid.sampleAtAge(heartAge) : null;
        if (sample !== null) {
          const py = yOfHr(sample);
          ctx.save();
          ctx.strokeStyle = p.text;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(px, padT);
          ctx.lineTo(px, padT + h);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = p.heart;
          ctx.beginPath();
          ctx.arc(px, py, 3, 0, Math.PI * 2);
          ctx.fill();

          const lbl = `-${secAgo.toFixed(0)}s · ${sample.toFixed(1)} bpm`;
          ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
          const tw = ctx.measureText(lbl).width + 10;
          const bx = Math.max(padL + 2, Math.min(padL + w - tw - 2, px + 6));
          ctx.fillStyle = p.probeBg;
          ctx.strokeStyle = p.probeBorder;
          ctx.fillRect(bx, padT, tw, 15);
          ctx.strokeRect(bx, padT, tw, 15);
          ctx.fillStyle = p.textStrong;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, bx + 5, padT + 7.5);
          ctx.restore();
        }
      }
    },
    [readLinkedPacer]
  );

  // ---- Canvas 3: Superfluid Resonance Curve (Cached layout + Saved Profile + Hover Probe) ----
  const drawCurve = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const p = palRef.current;
    const dark = isDarkModeRef.current;
    const fl = curveFluidRef.current;
    const prep = preparedCurveRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 30;
    const padR = 14;
    const padT = 18;
    const padB = 24;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);
    const baseY = padT + plotH;
    const fMin = Math.min(4.25, ...prep.freqs.map(f => f - 0.2));
    const fMax = 7.25;
    const xOf = (f: number) => padL + ((fMax - f) / (fMax - fMin)) * plotW;
    const yOf = (s: number) => baseY - Math.min(1, Math.max(0, s)) * plotH;

    // Grid
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = p.text;
    ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const y = yOf(i / 4);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(`${i * 25}`, padL - 5, y);
    }

    const freqs = prep.freqs;
    const nFreqs = freqs.length;
    const st = statusRef.current;
    const out = outcomeRef.current;
    const liveA = liveAnalysisRef.current;

    // Step fluid scores cleanly
    const hasPlotPoints = prep.bestMap.size > 0 || prep.showingSavedProfile;
    if (!hasPlotPoints) {
      fl.scores.reset();
    } else if (nFreqs >= 2) {
      if (fl.grid.length < nFreqs) {
        fl.grid = new Float32Array(nFreqs);
        fl.target = new Float32Array(nFreqs);
        fl.xs = new Float32Array(nFreqs);
        fl.ys = new Float32Array(nFreqs);
      }
      for (let i = 0; i < nFreqs; i++) {
        const f = freqs[i];
        fl.grid[i] = fMax - f;
        if (prep.showingSavedProfile) {
          fl.target[i] = prep.savedMap.get(f)?.score ?? 0;
        } else {
          const r = prep.bestMap.get(f);
          fl.target[i] = r && r.valid ? r.score : 0;
        }
      }
      const gridView = fl.grid.subarray(0, nFreqs);
      const targetView = fl.target.subarray(0, nFreqs);
      if (st === 'SCANNING' || curveGlidingRef.current) {
        fl.scores.step(gridView, targetView, dt);
      } else {
        fl.scores.snap(gridView, targetView);
      }
    }

    // Synced Personal RF vertical reference marker when idle/scanning
    if (prep.savedRateBpm && st !== 'COMPLETE' && prep.savedRateBpm >= fMin && prep.savedRateBpm <= fMax) {
      const rx = xOf(prep.savedRateBpm);
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(16,185,129,0.55)' : 'rgba(5,150,105,0.55)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(rx, padT);
      ctx.lineTo(rx, baseY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = p.emerald;
      ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${intuitiveRef.current ? 'Saved' : 'RF'} ${prep.savedRateBpm.toFixed(2)}`, rx, padT - 2);
      ctx.restore();
    }

    // Confidence band around the refined peak when sweep completes
    if (st === 'COMPLETE' && out) {
      const x0 = xOf(Math.min(fMax, out.high));
      const x1 = xOf(Math.max(fMin, out.low));
      ctx.fillStyle = dark ? 'rgba(16,185,129,0.12)' : 'rgba(5,150,105,0.10)';
      ctx.fillRect(x0, padT, x1 - x0, plotH);
      ctx.strokeStyle = p.emerald;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xOf(out.refined), padT);
      ctx.lineTo(xOf(out.refined), baseY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const barW = Math.min(18, plotW / 16);
    const useFluid = fl.scores.values.length === nFreqs;
    let ptCount = 0;

    for (let idx = 0; idx < nFreqs; idx++) {
      const f = freqs[idx];
      const x = xOf(f);
      const r = prep.bestMap.get(f);
      const savedPt = prep.showingSavedProfile ? prep.savedMap.get(f) : undefined;
      const isLive = st === 'SCANNING' && currentRef.current.frequency === f;
      const isBest =
        (st === 'COMPLETE' && out?.best === f) || Boolean(savedPt && savedPt.isBest);

      if (r) {
        if (r.valid) {
          const score = useFluid ? fl.scores.values[idx] : r.score;
          const y = yOf(score);
          ctx.fillStyle = isBest
            ? dark
              ? 'rgba(16,185,129,0.28)'
              : 'rgba(5,150,105,0.22)'
            : r.pass === 'refine'
              ? dark
                ? 'rgba(168,85,247,0.24)'
                : 'rgba(124,58,237,0.18)'
              : dark
                ? 'rgba(6,182,212,0.22)'
                : 'rgba(8,145,178,0.16)';
          ctx.fillRect(x - barW / 2, y, barW, baseY - y);
          ctx.strokeStyle = isBest ? p.emerald : r.pass === 'refine' ? p.violet : p.cyan;
          ctx.lineWidth = 1.25;
          ctx.strokeRect(x - barW / 2, y, barW, baseY - y);
          fl.xs[ptCount] = x;
          fl.ys[ptCount] = y;
          ptCount++;
        } else {
          ctx.strokeStyle = p.amber;
          ctx.setLineDash([2, 2]);
          ctx.strokeRect(x - barW / 2, baseY - 10, barW, 10);
          ctx.setLineDash([]);
        }
      } else if (savedPt) {
        const score = useFluid ? fl.scores.values[idx] : savedPt.score;
        const y = yOf(score);
        ctx.fillStyle = isBest
          ? dark
            ? 'rgba(16,185,129,0.24)'
            : 'rgba(5,150,105,0.18)'
          : dark
            ? 'rgba(56,189,248,0.16)'
            : 'rgba(2,132,199,0.13)';
        ctx.fillRect(x - barW / 2, y, barW, baseY - y);
        ctx.strokeStyle = isBest ? p.emerald : p.heart;
        ctx.lineWidth = 1.15;
        ctx.strokeRect(x - barW / 2, y, barW, baseY - y);
        fl.xs[ptCount] = x;
        fl.ys[ptCount] = y;
        ptCount++;
      } else if (isLive) {
        const liveScore = liveA ? Math.max(0.08, Math.min(0.95, liveA.smoothness * 0.7 + liveA.quality * 0.3)) : 0.08;
        const y = yOf(liveScore);
        ctx.fillStyle = dark ? 'rgba(236,72,153,0.18)' : 'rgba(219,39,119,0.14)';
        ctx.fillRect(x - barW / 2, y, barW, baseY - y);
        ctx.strokeStyle = p.breath;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - barW / 2, y, barW, baseY - y);
      } else {
        ctx.fillStyle = dark ? 'rgba(148,163,184,0.10)' : 'rgba(15,23,42,0.08)';
        ctx.fillRect(x - barW / 2, baseY - 3, barW, 3);
      }

      if (RESONANCE_STEPS.includes(f)) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = isBest ? p.emerald : isLive ? p.breath : p.text;
        ctx.font = `${isBest || isLive ? '700' : '500'} 9px "IBM Plex Mono", ui-monospace, monospace`;
        ctx.fillText(f.toFixed(1), x, baseY + 6);
      }
    }

    // Zero-overshoot monotone cubic spline through valid steps with translucent fill & crest glow
    if (ptCount >= 2) {
      const crestColor = st === 'COMPLETE' || prep.showingSavedProfile ? p.emerald : p.heart;
      const grad = ctx.createLinearGradient(0, padT, 0, baseY);
      grad.addColorStop(0, `${crestColor}${dark ? '34' : '24'}`);
      grad.addColorStop(0.75, `${crestColor}${dark ? '10' : '0a'}`);
      grad.addColorStop(1, `${crestColor}02`);

      ctx.beginPath();
      ctx.moveTo(fl.xs[0], baseY);
      traceMonotoneSpline(ctx, fl.xs, fl.ys, ptCount, true);
      ctx.lineTo(fl.xs[ptCount - 1], baseY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, ptCount);
      ctx.strokeStyle = crestColor;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = dark ? 0.2 : 0.12;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.15;
      ctx.stroke();
      ctx.restore();

      for (let i = 0; i < ptCount; i++) {
        ctx.beginPath();
        ctx.arc(fl.xs[i], fl.ys[i], 3, 0, Math.PI * 2);
        ctx.fillStyle = crestColor;
        ctx.fill();
        ctx.strokeStyle = p.dotStroke;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }

    // Interactive hover probe over tested frequencies
    const hx = curveHoverRef.current;
    if (hx !== null && hx >= 0 && hx <= 1 && nFreqs > 0) {
      const targetX = padL + hx * plotW;
      let nearestIdx = 0;
      let nearestDist = Infinity;
      for (let i = 0; i < nFreqs; i++) {
        const d = Math.abs(xOf(freqs[i]) - targetX);
        if (d < nearestDist) {
          nearestDist = d;
          nearestIdx = i;
        }
      }
      const f = freqs[nearestIdx];
      const rx = xOf(f);
      const r = prep.bestMap.get(f);
      const savedPt = prep.showingSavedProfile ? prep.savedMap.get(f) : undefined;

      ctx.save();
      ctx.strokeStyle = p.text;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(rx, padT);
      ctx.lineTo(rx, baseY);
      ctx.stroke();
      ctx.setLineDash([]);

      let label = `${f.toFixed(2)} BPM (${(f / 60).toFixed(3)} Hz)`;
      if (r && r.valid) {
        label = `${f.toFixed(2)}/m · score ${Math.round(r.score * 100)} · ΔHR ${r.analysis.rsaAmplitude.toFixed(1)} · R² ${Math.round(r.analysis.smoothness * 100)}%`;
      } else if (r && !r.valid) {
        label = `${f.toFixed(2)}/m · below quality gate (${Math.round(r.analysis.quality * 100)}%)`;
      } else if (savedPt) {
        label = `${f.toFixed(2)}/m (saved) · ΔHR ${savedPt.rsaAmplitude.toFixed(1)} · R² ${Math.round(savedPt.smoothness * 100)}%`;
      }

      ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
      const tw = ctx.measureText(label).width + 10;
      const bx = Math.max(padL + 2, Math.min(padL + plotW - tw - 2, rx - tw / 2));
      ctx.fillStyle = p.probeBg;
      ctx.strokeStyle = p.probeBorder;
      ctx.fillRect(bx, 1, tw, 15);
      ctx.strokeRect(bx, 1, tw, 15);
      ctx.fillStyle = p.textStrong;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 5, 8.5);
      ctx.restore();
    }
  }, []);

  // ---- Canvas 4: Sweep History Trend (Smooth Monotone Spline) ----
  const historyRef = useRef(history);
  historyRef.current = history;
  const drawTrend = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const p = palRef.current;
    const dark = isDarkModeRef.current;
    ctx.clearRect(0, 0, width, height);

    const recs = [...historyRef.current].reverse().slice(-30);
    const pad = 8;
    const padL = 26;
    const yOf = (f: number) => pad + ((7.25 - f) / 3) * (height - pad * 2);

    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    [7, 6, 5].forEach(f => {
      ctx.beginPath();
      ctx.moveTo(padL, yOf(f));
      ctx.lineTo(width - pad, yOf(f));
      ctx.stroke();
      ctx.fillStyle = p.text;
      ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.toFixed(0), padL - 6, yOf(f));
    });

    const prof = savedProfileRef.current;
    if (prof && prof.rateBpm >= 4 && prof.rateBpm <= 7.25) {
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(16,185,129,0.4)' : 'rgba(5,150,105,0.4)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, yOf(prof.rateBpm));
      ctx.lineTo(width - pad, yOf(prof.rateBpm));
      ctx.stroke();
      ctx.restore();
    }

    if (!recs.length) return;
    const n = recs.length;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = n === 1 ? (padL + width - pad) / 2 : padL + (i / (n - 1)) * (width - padL - pad);
      ys[i] = yOf(recs[i].refinedFreq);
    }

    if (n >= 2) {
      const grad = ctx.createLinearGradient(0, pad, 0, height - pad);
      grad.addColorStop(0, `${p.emerald}${dark ? '30' : '22'}`);
      grad.addColorStop(1, `${p.emerald}02`);
      ctx.beginPath();
      ctx.moveTo(xs[0], height - pad);
      traceMonotoneSpline(ctx, xs, ys, n, true);
      ctx.lineTo(xs[n - 1], height - pad);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.strokeStyle = p.emerald;
      ctx.lineWidth = 1.75;
      ctx.stroke();
    }

    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.arc(xs[i], ys[i], 2.5 + recs[i].confidence * 1.5, 0, Math.PI * 2);
      ctx.fillStyle = p.emerald;
      ctx.globalAlpha = 0.45 + recs[i].confidence * 0.55;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }, []);

  // ---- Derived Display State ----
  const stepSec = status === 'SCANNING' ? stepSecRef.current : preset.stepSec;
  const settleMs = settleMsFor(stepSec);
  const settling = status === 'SCANNING' && elapsedSec * 1000 < settleMs;
  const settleLeft = Math.max(0, settleMs / 1000 - elapsedSec);
  const remainingInStep = Math.max(0, stepSec - elapsedSec);
  const stepPct = Math.min(100, Math.max(0, (elapsedSec / Math.max(1, stepSec)) * 100));

  const bestResult = outcome ? results.find(r => r.frequency === outcome.best) : undefined;
  const shown = status === 'SCANNING' ? (settling ? null : liveAnalysis) : bestResult?.analysis ?? null;
  const totalSec = useMemo(
    () => RESONANCE_STEPS.length * preset.stepSec + (prefs.refine ? 2 * preset.stepSec : 0),
    [preset.stepSec, prefs.refine]
  );

  const secondaryResp = useMemo(
    () =>
      resolveSecondaryRespRate(
        chestRespBpm,
        isAccActive,
        diagnostics?.ecgBreathBpm ?? undefined
      ),
    [chestRespBpm, isAccActive, diagnostics?.ecgBreathBpm]
  );

  const linkedPacerNow = Boolean(isPacerRunning || bridgeRunning);
  const activeAudioCount =
    (audioPrefs.resonanceDrone ? 1 : 0) +
    (audioPrefs.stepChimes ? 1 : 0) +
    (audioPrefs.breathTicks ? 1 : 0) +
    (audioPrefs.spokenGuide ? 1 : 0);

  const directProvenance = resolveResonanceProvenance('DIRECT_SIGNAL', isConnected, isSimulating);
  const modelProvenance = resolveResonanceProvenance('MODEL', isConnected, isSimulating);

  const lockLabel = (f: number) =>
    intuitive
      ? `${f.toFixed(2)} breaths/min · ${prefs.exhaleRatio === 0.5 ? 'even' : 'longer exhale'}`
      : `${f.toFixed(2)} BPM · ${prefs.exhaleRatio === 0.5 ? '50/50' : '40/60'}`;

  const handleApplyToPacer = () => {
    const targetFreq = outcome?.refined ?? savedProfile?.rateBpm;
    if (!targetFreq) return;
    const inhaleFrac = 1 - prefs.exhaleRatio;
    onLockFrequency(targetFreq, prefs.exhaleRatio);
    driveCentralPacer(targetFreq, false, inhaleFrac);
    setLockedBanner(lockLabel(targetFreq));

    // Only persist updated exhaleRatio to shared profile when on live connected hardware
    if (outcome && gate.canPersistHardware) {
      savePersonalResonanceProfile(buildProfileFromSweep(outcome, results, prefs.exhaleRatio));
    }
  };

  const handleTogglePracticePacer = () => {
    if (linkedPacerNow) {
      stopCentralPacer();
      return;
    }
    const targetFreq = outcome?.refined ?? savedProfile?.rateBpm ?? 6.0;
    const exhaleR = savedProfile?.exhaleRatio ?? prefs.exhaleRatio;
    driveCentralPacer(targetFreq, true, 1 - exhaleR);
  };

  const statusText = (() => {
    if (status === 'SCANNING') {
      const passLabel =
        currentStep.pass === 'refine'
          ? intuitive
            ? 'fine-tune'
            : 'refine'
          : currentStep.retry
            ? intuitive
              ? 'retry'
              : 'retry'
            : '';
      return `${intuitive ? 'Pace' : 'Step'} ${stepNumber}/${plannedSteps}${passLabel ? ` · ${passLabel}` : ''} · ${
        settling
          ? intuitive
            ? `settling ${Math.ceil(settleLeft)}s`
            : `settle ${Math.ceil(settleLeft)}s`
          : `${Math.ceil(remainingInStep)}s left`
      }`;
    }
    if (status === 'COMPLETE' && outcome) {
      return intuitive
        ? `Best pace today: ${outcome.refined.toFixed(2)}/min`
        : `Peak ${outcome.refined.toFixed(2)} BPM · conf ${Math.round(outcome.confidence * 100)}%`;
    }
    if (status === 'NO_SIGNAL') {
      return intuitive ? 'Signal too noisy — retry' : 'No valid steps (quality gate)';
    }
    if (savedProfile) {
      return intuitive
        ? `Saved pace: ${savedProfile.rateBpm.toFixed(2)}/min`
        : `Synced RF ${savedProfile.rateBpm.toFixed(2)} BPM`;
    }
    return intuitive ? 'Ready' : 'Idle';
  })();

  const coachingCueText = (() => {
    if (gate.signalNoisy) {
      return intuitive
        ? 'Signal noise detected — adjust the chest strap and breathe gently. Noisy beats are excluded from scoring.'
        : 'SQI gate active (>20% beat artifacts or epoch rejected): noisy beats are excluded and profile persistence is paused.';
    }
    if (status === 'SCANNING') {
      if (settling) {
        return intuitive
          ? `Ease into ${currentStep.frequency.toFixed(2)} breaths/min. Measuring begins in ${Math.ceil(settleLeft)} s once your heart adjusts.`
          : `Settle window (${Math.ceil(settleLeft)} s remaining): initial beats discarded while the cardiorespiratory loop adapts to ${currentStep.frequency.toFixed(2)} BPM.`;
      }
      if (shown && shown.quality < QUALITY_THRESHOLD) {
        return intuitive
          ? 'Signal is patchy — stay relaxed and check strap fit. This pace will retry automatically if needed.'
          : `Low step quality (${Math.round(shown.quality * 100)}% < ${Math.round(QUALITY_THRESHOLD * 100)}% gate). Step auto-requeues if noise persists.`;
      }
      return intuitive
        ? 'Breathe smoothly with the orb. Relaxed belly, effortless pace — let the blue heart wave grow large and smooth.'
        : 'Scoring active: measuring Lomb-Scargle LF power (50%), per-breath ΔHR swing (30%), and sinusoidal smoothness R² (20%).';
    }
    if (status === 'COMPLETE' && outcome) {
      return intuitive
        ? `Your best pace today is ${outcome.refined.toFixed(2)} breaths/min. It moves a little from day to day, so check again in two weeks.`
        : `Sweep converged at ${outcome.refined.toFixed(2)} BPM (coarse peak ${outcome.best.toFixed(2)} BPM, confidence ${Math.round(outcome.confidence * 100)}%).`;
    }
    if (savedProfile) {
      return intuitive
        ? `Your saved breathing pace (${savedProfile.rateBpm.toFixed(2)} breaths/min) is used across the app. ${isPaceCheckDue(savedProfile) ? 'It is two weeks old or more, and the best pace moves: find today\'s.' : 'Run a fresh sweep anytime.'}`
        : `Personal RF profile (${savedProfile.rateBpm.toFixed(2)} BPM · ${savedProfile.source === 'MAYER' ? 'Mayer Wave' : 'Resonance Sweep'}) synced with shared profile store.`;
    }
    return intuitive
      ? 'Start a sweep to test slow paces from 7.0 down to 4.5 breaths/min and find your best pace today.'
      : 'Start a Lehrer-Vaschillo sweep (7.0 -> 4.5 BPM) driven through the central Breath Pacer to calibrate your personal RF.';
  })();

  const coachingPrefix = (() => {
    if (gate.signalNoisy) return intuitive ? 'Signal Gate' : 'SQI Gate';
    if (status === 'SCANNING') {
      return settling
        ? intuitive
          ? 'Settling'
          : 'Settle Window'
        : intuitive
          ? 'Measuring'
          : 'Scoring';
    }
    if (status === 'COMPLETE') return intuitive ? 'Sweep Done' : 'Resonance Peak';
    if (savedProfile) return intuitive ? 'Synced Pace' : 'Profile Synced';
    return intuitive ? 'Pace Finder' : 'Lehrer-Vaschillo';
  })();

  const exportJson = () =>
    downloadText(`resonance-sweeps-${Date.now()}.json`, JSON.stringify(history, null, 2), 'application/json');
  const exportCsv = () =>
    downloadText(`resonance-sweeps-${Date.now()}.csv`, buildResonanceCsv(history), 'text/csv');

  const handleTracePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    traceHoverRef.current = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  };

  const handleCurvePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    curveHoverRef.current = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  };

  // ---- Consistent Dark + Light Surface Tokens ----
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const panel = isDarkMode
    ? 'bg-slate-950/80 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const cardBg = isDarkMode
    ? 'bg-slate-900/60 border-slate-800'
    : 'bg-white border-slate-200';
  const chipClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
      active
        ? isDarkMode
          ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
          : 'border-rose-400 bg-rose-50 text-rose-800'
        : isDarkMode
          ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-white'
          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-950'
    }`;

  const activeDisplayRate =
    status === 'COMPLETE' && outcome
      ? outcome.refined
      : status === 'SCANNING'
        ? currentStep.frequency
        : savedProfile?.rateBpm ?? null;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Best Breathing Pace Finder',
        empirical: 'Resonance Frequency Tuner'
      }}
      subtitle={{
        intuitive: 'Find the slow breathing pace that makes your heart wave biggest and smoothest',
        empirical: 'Lehrer-Vaschillo Baroreflex Sweep · Synced RF Profile'
      }}
      icon={<Radio className={isDarkMode ? 'text-pink-400' : 'text-pink-600'} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      isDragOver={isDragOver}
      mode={mode}
      theme={theme}
      isDarkMode={isDarkMode}
      coachingPrefix={intuitive ? undefined : coachingPrefix}
      coachingCue={intuitive ? undefined : coachingCueText}
      coachingAccentColor={
        gate.signalNoisy ? '#f59e0b' : status === 'COMPLETE' ? '#10b981' : '#ec4899'
      }
      journeyValue={shown ? shown.smoothness * 100 : null}
      headerContent={
        <HeaderStatusReadout
          label={status === 'SCANNING' ? `${stepNumber}/${plannedSteps}` : undefined}
          value={activeDisplayRate !== null ? activeDisplayRate.toFixed(2) : '--'}
          unit={intuitive ? '/min' : 'BPM'}
          accentColor={
            gate.signalNoisy
              ? '#f59e0b'
              : status === 'COMPLETE'
                ? '#10b981'
                : status === 'SCANNING'
                  ? '#ec4899'
                  : undefined
          }
        />
      }
      audioOverride={{
        active: audioPrefs.resonanceDrone,
        onToggle: () => updateAudioPrefs({ resonanceDrone: !audioPrefs.resonanceDrone }),
        onStop: () => updateAudioPrefs({ resonanceDrone: false }),
        onPreempt: () => updateAudioPrefs({ resonanceDrone: false }),
        profileLabel: intuitive
          ? 'Resonance Calm Hum (165 Hz)'
          : 'Resonance Harmonic Tonic Drone (165 Hz)',
        tuningSummary:
          status === 'SCANNING'
            ? `${currentStep.frequency.toFixed(2)} BPM · ${settling ? 'settling' : `R² ${Math.round((liveAnalysis?.smoothness ?? 0) * 100)}%`}`
            : savedProfile
              ? `Synced RF ${savedProfile.rateBpm.toFixed(2)} BPM`
              : 'Opt-in harmonic biofeedback'
      }}
    >
      {intuitive ? (
        <ResonanceIntuitiveBento
          status={status}
          signalNoisy={gate.signalNoisy}
          isSignalFresh={gate.isSignalFresh}
          settling={settling}
          settleLeftSec={settleLeft}
          stepNumber={stepNumber}
          plannedSteps={plannedSteps}
          stepPct={stepPct}
          activeStepRateBpm={currentStep.frequency}
          totalSec={totalSec}
          presets={RESONANCE_PROTOCOL_PRESETS.map(p => ({ id: p.id, label: p.intuitiveLabel }))}
          selectedPresetId={prefs.presetId}
          refineEnabled={prefs.refine}
          exhaleRatio={prefs.exhaleRatio}
          rsaAmplitude={shown && shown.cycles > 0 ? shown.rsaAmplitude : null}
          smoothnessPct={shown ? Math.round((shown.smoothness ?? 0) * 100) : null}
          qualityPct={shown ? Math.round(shown.quality * 100) : null}
          outcomeRateBpm={outcome ? outcome.refined : null}
          outcomeConfidence={outcome ? outcome.confidence : null}
          savedProfileRateBpm={savedProfile ? savedProfile.rateBpm : null}
          showingSavedProfile={preparedCurve.showingSavedProfile}
          linkedPacerNow={linkedPacerNow}
          lockedBanner={lockedBanner}
          persistenceNotice={persistenceNotice}
          audioNotice={audioNotice}
          showAudioDrawer={showAudioDrawer}
          audioPrefs={audioPrefs}
          activeAudioCount={activeAudioCount}
          showHistory={showHistory}
          history={history}
          confirmClear={confirmClear}
          curveRedrawKey={`${status}_${results.length}_${currentStep.frequency}_${outcome?.refined ?? 0}_${savedProfile?.rateBpm ?? 0}_${isDarkMode}_${intuitive}_${curveGliding}_${curveHovering}`}
          curveContinuous={status === 'SCANNING' || curveGliding || curveHovering}
          trendRedrawKey={`${history.length}_${history[0]?.id ?? ''}_${savedProfile?.rateBpm ?? 0}_${isDarkMode}`}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onDrawOrb={drawPacerOrb}
          onDrawCurve={drawCurve}
          onDrawTrend={drawTrend}
          onCurvePointerEnter={() => setCurveHovering(true)}
          onCurvePointerMove={handleCurvePointer}
          onCurvePointerLeave={() => {
            curveHoverRef.current = null;
            setCurveHovering(false);
          }}
          onSelectPreset={idVal => updatePrefs({ presetId: idVal as ResonanceProtocolPreset['id'] })}
          onToggleRefine={next => updatePrefs({ refine: next })}
          onSelectExhaleRatio={r => updatePrefs({ exhaleRatio: r })}
          onStartSweep={handleStartSweep}
          onStopSweep={handleStopSweep}
          onTogglePracticePacer={handleTogglePracticePacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onApplyToPacer={handleApplyToPacer}
          onToggleAudioDrawer={() => setShowAudioDrawer(v => !v)}
          onUpdateAudioPrefs={updateAudioPrefs}
          onSilenceAllAudio={silenceAllAudio}
          onPreviewAudio={kind => {
            if (kind === 'chime') {
              const ok = resonanceAudio.playStepChime(false);
              if (!ok) flashAudioNotice('Master audio muted', 'Unmute global app audio to hear chimes.', 'amber');
            } else if (kind === 'tick') {
              const ok = resonanceAudio.playBreathTick(true, audioConfig?.inhalePitch);
              if (!ok) flashAudioNotice('Master audio muted', 'Unmute global app audio to hear ticks.', 'amber');
              else window.setTimeout(() => resonanceAudio.playBreathTick(false, audioConfig?.exhalePitch), 420);
            } else {
              if (audioArbiter.isMuted()) {
                flashAudioNotice('Master audio muted', 'Unmute global app audio to hear spoken callouts.', 'amber');
                return;
              }
              sensoryCueEngine.speak('Next pace: 6 breaths per minute.', { interrupt: true, force: true });
            }
          }}
          onToggleHistory={() => setShowHistory(s => !s)}
          onDeleteRun={deleteResonanceSweep}
          onExportJson={exportJson}
          onExportCsv={exportCsv}
          onSetConfirmClear={setConfirmClear}
          onClearHistory={() => {
            clearResonanceSweeps();
            setConfirmClear(false);
          }}
          onDismissNotice={() => {
            setPersistenceNotice(null);
            setAudioNotice(null);
          }}
        />
      ) : (
        <ResonanceEmpiricalBento>
        <div className="space-y-3.5 min-w-0">
        {/* Signal Quality Gate Notice (>20% beat artifacts or epoch rejected) */}
        {gate.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="inline-flex items-start gap-1.5 font-medium leading-snug min-w-0">
              <AlertTriangle size={13} className="shrink-0 mt-0.5" />
              <span>
                {intuitive
                  ? 'Signal noise detected — adjust your strap and stay still briefly. Noisy beats are excluded and profile saves are paused.'
                  : 'Signal quality gate active (>20% beat artifacts or contact drop) — noisy beats quarantined from step scoring and profile persistence paused.'}
              </span>
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {gate.effectiveArtifactRate > 0
                ? `${Math.round(gate.effectiveArtifactRate * 100)}% artifacts`
                : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Synced Personal Resonance Profile Strip (Bidirectional with Mayer Wave & Breath Studio) */}
        {savedProfile && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
              isDarkMode
                ? 'border-emerald-500/35 bg-emerald-950/20 text-slate-200'
                : 'border-emerald-300 bg-emerald-50/70 text-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <Link2
                size={13}
                className={isDarkMode ? 'text-emerald-400 shrink-0' : 'text-emerald-700 shrink-0'}
              />
              <span className={`font-semibold ${heading}`}>
                {intuitive ? 'Synced Personal Pace:' : 'Synced Personal RF:'}
              </span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                }`}
              >
                {savedProfile.rateBpm.toFixed(2)} {intuitive ? 'breaths/min' : 'BPM'}
              </span>
              <span className={`text-[11px] font-mono ${subtle}`}>
                ({(savedProfile.rateBpm / 60).toFixed(3)} Hz ·{' '}
                {savedProfile.source === 'MAYER'
                  ? 'from Mayer Wave'
                  : savedProfile.source === 'RESONANCE_TUNER'
                    ? 'from Resonance Sweep'
                    : 'Manual'}
                )
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {status !== 'SCANNING' && (
                <button
                  type="button"
                  onClick={handleTogglePracticePacer}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    linkedPacerNow
                      ? isDarkMode
                        ? 'border-rose-500/45 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                        : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : isDarkMode
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                        : 'border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  {linkedPacerNow ? <Square size={10} fill="currentColor" /> : <Wind size={11} />}
                  <span>
                    {linkedPacerNow
                      ? 'Stop Pacer'
                      : intuitive
                        ? `Breathe at ${savedProfile.rateBpm.toFixed(1)}/m`
                        : `Practice ${savedProfile.rateBpm.toFixed(2)}/m`}
                  </span>
                </button>
              )}
              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`text-[11px] font-medium px-2 py-1 rounded-lg hover:underline whitespace-nowrap shrink-0 ${subtle}`}
                >
                  Breath Studio -&gt;
                </button>
              )}
            </div>
          </div>
        )}

        {/* Top Action Strip */}
        <ModuleActionStrip
          left={
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className={status === 'SCANNING' ? 'opacity-55 pointer-events-none' : ''}>
                <ActionSegmentedControl
                  ariaLabel="Resonance sweep duration preset"
                  value={prefs.presetId}
                  onChange={v => updatePrefs({ presetId: v })}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  options={RESONANCE_PROTOCOL_PRESETS.map(p => ({
                    value: p.id,
                    label: intuitive ? p.intuitiveLabel : p.label
                  }))}
                />
              </div>
              <label
                className={`inline-flex items-center gap-1.5 text-xs select-none cursor-pointer ${subtle} ${
                  status === 'SCANNING' ? 'opacity-55' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={prefs.refine}
                  disabled={status === 'SCANNING'}
                  onChange={e => updatePrefs({ refine: e.target.checked })}
                  className="accent-pink-500"
                />
                <span>{intuitive ? 'Fine-tune ±0.25' : 'Refine ±0.25 BPM'}</span>
              </label>
            </div>
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionToggleButton
                active={showAudioDrawer || activeAudioCount > 0}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={activeAudioCount > 0 ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={activeAudioCount > 0 ? `Audio (${activeAudioCount})` : 'Audio Off'}
                accent="rose"
                isDarkMode={isDarkMode}
                title="Optional sweep audio layers — all sounds start off until explicitly enabled"
              />
              {status === 'SCANNING' ? (
                <button
                  type="button"
                  onClick={handleStopSweep}
                  className="h-8 sm:h-7 inline-flex items-center gap-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Square size={11} fill="currentColor" /> Stop Sweep
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartSweep}
                  className="h-8 sm:h-7 inline-flex items-center gap-1.5 px-3 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {status === 'IDLE' ? (
                    <Play size={11} fill="currentColor" />
                  ) : (
                    <RotateCcw size={11} />
                  )}
                  <span>
                    {status === 'IDLE'
                      ? `${intuitive ? 'Start' : 'Start Sweep'} · ~${fmtMin(totalSec)}`
                      : intuitive
                        ? 'Run Again'
                        : 'New Sweep'}
                  </span>
                </button>
              )}
            </div>
          }
        />

        {/* Strictly Opt-In Audio Drawer (Zero Surprise Sounds) */}
        {showAudioDrawer && (
          <div className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold ${heading}`}>
                  {intuitive ? 'Optional Sweep Sounds' : 'Opt-In Resonance Audio Layers'}
                </span>
                <span className={`text-[10px] ${subtle}`}>
                  All layers start silent and respect global master mute and volume. Breath pacing audio is managed by the unified Breath Pacer.
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {activeAudioCount > 0 && (
                  <button type="button" onClick={silenceAllAudio} className={chipClass(false)}>
                    <VolumeX size={11} /> Silence All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAudioDrawer(false)}
                  className={chipClass(false)}
                >
                  Done
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  {
                    key: 'resonanceDrone' as const,
                    title: 'Harmonic Tonic Drone',
                    detail: '165 Hz warm drone that blooms with wave smoothness R².',
                    preview: () => {
                      if (audioPrefs.resonanceDrone) {
                        updateAudioPrefs({ resonanceDrone: false });
                      } else {
                        updateAudioPrefs({ resonanceDrone: true });
                      }
                    },
                    previewLabel: audioPrefs.resonanceDrone ? 'Stop' : 'Start'
                  },
                  {
                    key: 'stepChimes' as const,
                    title: 'Step & Complete Chimes',
                    detail: 'Soft harmonic cue when advancing to the next pace or finishing.',
                    preview: () => {
                      const ok = resonanceAudio.playStepChime(false);
                      if (!ok) {
                        flashAudioNotice(
                          'Master audio muted',
                          'Unmute global app audio to hear chimes.',
                          'amber'
                        );
                      }
                    },
                    previewLabel: 'Hear'
                  },
                  {
                    key: 'breathTicks' as const,
                    title: 'Breath Turn Ticks',
                    detail: 'Gentle high/low tone on each linked pacer inhale and exhale turn.',
                    preview: () => {
                      const ok = resonanceAudio.playBreathTick(true, audioConfig?.inhalePitch);
                      if (!ok) {
                        flashAudioNotice(
                          'Master audio muted',
                          'Unmute global app audio to hear ticks.',
                          'amber'
                        );
                      } else {
                        window.setTimeout(
                          () => resonanceAudio.playBreathTick(false, audioConfig?.exhalePitch),
                          420
                        );
                      }
                    },
                    previewLabel: 'Hear'
                  },
                  {
                    key: 'spokenGuide' as const,
                    title: 'Spoken Pace Callouts',
                    detail: 'Calm voice announces each pace transition and your winning pace.',
                    preview: () => {
                      if (audioArbiter.isMuted()) {
                        flashAudioNotice(
                          'Master audio muted',
                          'Unmute global app audio to hear spoken callouts.',
                          'amber'
                        );
                        return;
                      }
                      sensoryCueEngine.speak('Next pace: 6 breaths per minute.', {
                        interrupt: true,
                        force: true
                      });
                    },
                    previewLabel: 'Hear'
                  }
                ] as const
              ).map(item => (
                <div
                  key={item.key}
                  className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                    audioPrefs[item.key]
                      ? isDarkMode
                        ? 'border-rose-500/40 bg-rose-950/20'
                        : 'border-rose-300 bg-rose-50/60'
                      : isDarkMode
                        ? 'border-slate-800 bg-slate-950/60'
                        : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <label className="flex items-start gap-2 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={audioPrefs[item.key]}
                      onChange={e => updateAudioPrefs({ [item.key]: e.target.checked })}
                      className="mt-0.5 accent-pink-500"
                    />
                    <span className="flex flex-col min-w-0">
                      <span className={`font-semibold leading-snug ${heading}`}>{item.title}</span>
                      <span className={`text-[10px] leading-snug break-words ${subtle}`}>
                        {item.detail}
                      </span>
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
              ))}
            </div>

            {audioNotice && (
              <div
                role="status"
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                  audioNotice.tone === 'amber'
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                    : isDarkMode
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                }`}
              >
                <span>
                  <strong>{audioNotice.title}</strong> · {audioNotice.detail}
                </span>
                <button
                  type="button"
                  onClick={() => setAudioNotice(null)}
                  className="text-[10px] font-mono hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active Step Warmup / Settle & Scoring Progress Bar */}
        {status === 'SCANNING' && (
          <div className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${panel}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-2 font-medium min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    gate.signalNoisy
                      ? 'bg-amber-500'
                      : settling
                        ? 'bg-amber-400'
                        : 'bg-emerald-500'
                  }`}
                />
                <span className={heading}>{statusText}</span>
              </span>
              <span className={`text-[10px] font-mono tabular-nums ${subtle}`}>
                {linkedPacerNow ? 'Unified Breath Pacer Active' : 'Guide Active'} ·{' '}
                {prefs.exhaleRatio === 0.5 ? '50/50' : '40/60'}
              </span>
            </div>
            <div
              className={`h-1.5 w-full rounded-full overflow-hidden ${
                isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
              }`}
            >
              <div
                className={`h-full transition-all duration-200 ${
                  gate.signalNoisy
                    ? 'bg-amber-500'
                    : settling
                      ? 'bg-amber-400'
                      : 'bg-pink-500'
                }`}
                style={{ width: `${Math.max(2, stepPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Main Viewports: Synchronized Breath Mirror + 60 fps Superfluid Trace + Resonance Curve */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
          <div className={`md:col-span-5 rounded-lg border overflow-hidden flex flex-col min-w-0 ${panel}`}>
            <div className="relative min-h-[196px] flex-1">
              <CanvasStage
                onDraw={drawPacerOrb}
                isMinimized={isHidden}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel={
                  intuitive
                    ? 'Synchronized breathing guide orb'
                    : 'Unified Breath Pacer mirror orb for resonance sweep'
                }
              />
            </div>
            <div
              className={`border-t px-2.5 pt-1.5 pb-1 ${
                isDarkMode ? 'border-slate-800' : 'border-slate-200'
              }`}
            >
              <div className={`flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono ${subtle}`}>
                <span>
                  {intuitive
                    ? 'Heart wave (blue) vs breath (pink)'
                    : '4 Hz Superfluid HR (blue) vs breath (pink) · 45 s'}
                </span>
                {!gate.isSignalFresh && (
                  <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                    {gate.hasBeats ? 'Stale' : 'Warmup'}
                  </span>
                )}
              </div>
              <div
                className="h-[76px] cursor-crosshair"
                onPointerMove={handleTracePointer}
                onPointerLeave={() => {
                  traceHoverRef.current = null;
                }}
              >
                <CanvasStage
                  onDraw={drawTrace}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  maxFps={60}
                  ariaLabel={
                    intuitive
                      ? 'Your smooth heart-rate wave moving with your breath'
                      : 'Superfluid 60 fps heart rate trace overlaid with linked breath wave'
                  }
                />
              </div>
            </div>
          </div>

          <div className={`md:col-span-7 rounded-lg border p-2.5 flex flex-col min-h-[224px] min-w-0 ${panel}`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono px-1 mb-1 ${subtle}`}>
              <span className="leading-snug break-words">
                {preparedCurve.showingSavedProfile
                  ? intuitive
                    ? 'Your saved breathing pace response curve'
                    : 'Saved Personal RF Calibration Curve (synced)'
                  : intuitive
                    ? 'How strongly your heart responded at each pace'
                    : 'Composite resonance score (50% LF · 30% RSA · 20% R²)'}
              </span>
              <span className="shrink-0">{intuitive ? 'breaths/min' : 'BPM'}</span>
            </div>
            <div
              className="flex-1 min-h-[175px] cursor-crosshair"
              onPointerEnter={() => setCurveHovering(true)}
              onPointerMove={handleCurvePointer}
              onPointerLeave={() => {
                curveHoverRef.current = null;
                setCurveHovering(false);
              }}
            >
              <CanvasStage
                onDraw={drawCurve}
                mode={status === 'SCANNING' || curveGliding || curveHovering ? 'continuous' : 'ondemand'}
                maxFps={60}
                redrawKey={`${status}_${results.length}_${currentStep.frequency}_${outcome?.refined ?? 0}_${savedProfile?.rateBpm ?? 0}_${isDarkMode}_${intuitive}_${curveGliding}_${curveHovering}`}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  intuitive
                    ? 'How well each breathing pace worked'
                    : 'Composite resonance score across swept breathing frequencies'
                }
              />
            </div>
            <div className={`flex flex-wrap gap-x-3 gap-y-1 text-[10px] px-1 pt-1.5 ${subtle}`}>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm bg-cyan-500/70" />
                {intuitive ? 'paces tried' : 'coarse sweep'}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm bg-purple-500/70" />
                {intuitive ? 'fine-tune' : 'refine ±0.25'}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm border border-amber-500 border-dashed" />
                {intuitive ? 'too noisy' : 'SQI / quality gate'}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm bg-emerald-500/70" />
                {intuitive ? 'best pace' : 'peak ± conf'}
              </span>
            </div>
          </div>
        </div>

        {/* 6 Precision Telemetry Readouts (Explicit Provenance + Zero Duplication) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label={intuitive ? 'Target / Best Pace' : 'Active / Peak Rate'}
            value={activeDisplayRate !== null ? activeDisplayRate.toFixed(2) : '--'}
            unit={intuitive ? '/min' : 'BPM'}
            sublabel={
              activeDisplayRate !== null
                ? intuitive
                  ? `${(60 / activeDisplayRate).toFixed(1)}s per breath`
                  : `${(activeDisplayRate / 60).toFixed(3)} Hz · ${(60 / activeDisplayRate).toFixed(1)}s`
                : `~${fmtMin(totalSec)} sweep`
            }
            provenance={modelProvenance}
            accentColor={status === 'COMPLETE' || savedProfile ? pal.emerald : pal.breath}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Heart Wave' : 'RSA Amplitude'}
            value={shown && shown.cycles > 0 ? shown.rsaAmplitude.toFixed(1) : '--'}
            unit={intuitive ? 'bpm' : 'BPM'}
            sublabel={
              settling
                ? `settling (${Math.ceil(settleLeft)}s)`
                : status === 'SCANNING' && !shown
                  ? 'collecting cycles'
                  : intuitive
                    ? 'bigger is calmer'
                    : 'mean per-breath ΔHR'
            }
            tooltip={
              intuitive
                ? 'How much your heart rate rises and falls with each breath.'
                : 'Average peak-to-trough heart rate swing across complete breath cycles.'
            }
            provenance={directProvenance}
            accentColor={pal.cyan}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Rhythm Power' : 'LF Power'}
            value={shown && shown.lfPower > 0 ? Math.round(shown.lfPower).toLocaleString() : '--'}
            unit={intuitive ? undefined : 'ms²'}
            sublabel={
              settling
                ? 'settling window'
                : intuitive
                  ? 'slow wave energy'
                  : 'Lomb-Scargle 0.04–0.15 Hz'
            }
            tooltip={
              intuitive
                ? 'Strength of the slow calming wave in your heart rhythm.'
                : 'Parseval-normalized Lomb-Scargle power of RR intervals in the baroreflex band.'
            }
            provenance={directProvenance}
            accentColor={pal.heart}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Wave Smoothness' : 'Sinusoidal R²'}
            value={shown ? Math.round((shown.smoothness ?? 0) * 100).toString() : '--'}
            unit="%"
            sublabel={
              settling
                ? 'settling window'
                : intuitive
                  ? 'clean smooth wave'
                  : '20% of sweep score'
            }
            tooltip={
              intuitive
                ? 'How closely your heart rate forms a clean, smooth wave at this breathing pace.'
                : 'Least-squares sinusoidal goodness-of-fit (R²) at the driven breath frequency.'
            }
            provenance={modelProvenance}
            accentColor={pal.violet}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Signal Quality' : 'Step Quality'}
            value={shown ? Math.round(shown.quality * 100).toString() : '--'}
            unit="%"
            sublabel={
              shown
                ? `${shown.beats} beats · ${shown.cycles} cycles`
                : `gate >= ${Math.round(QUALITY_THRESHOLD * 100)}%`
            }
            provenance={directProvenance}
            accentColor={shown && shown.quality < QUALITY_THRESHOLD ? pal.amber : pal.emerald}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Sureness' : 'Confidence'}
            value={outcome ? Math.round(outcome.confidence * 100).toString() : '--'}
            unit="%"
            sublabel={
              outcome
                ? intuitive
                  ? `${outcome.low.toFixed(1)} to ${outcome.high.toFixed(1)} a minute`
                  : `90% range ${outcome.low.toFixed(2)}-${outcome.high.toFixed(2)}`
                : intuitive
                  ? 'after sweep'
                  : 'share of redraws'
            }
            provenance={modelProvenance}
            accentColor={pal.emerald}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Secondary Physiology Bar (Non-Duplicate: Phase Offset, PB-RSA Applicability, Secondary Resp Cross-Check) */}
        <div
          className={`rounded-lg border px-3 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] font-mono tabular-nums ${panel}`}
        >
          <div className="min-w-0">
            <span className={subtle}>
              {intuitive ? 'Breath-Heart Timing: ' : 'HR-Breath Phase: '}
            </span>
            <strong className={isDarkMode ? 'text-violet-400' : 'text-violet-700'}>
              {shown ? `${shown.phaseDeg > 0 ? '+' : ''}${shown.phaseDeg.toFixed(0)}°` : '--'}
            </strong>
            <div className={`text-[10px] leading-snug break-words mt-0.5 ${subtle}`}>
              {intuitive
                ? 'Varies naturally by person (not penalized in score)'
                : 'Informational only · baroreflex resonance locks ~180° HR-BP'}
            </div>
          </div>

          <div className="min-w-0">
            <span className={subtle}>
              {intuitive ? 'Normal-Pace Wave Metric: ' : 'Porges-Bohrer RSA (0.12-0.40 Hz): '}
            </span>
            {status === 'SCANNING' || (status === 'COMPLETE' && outcome && outcome.refined < 7.2) ? (
              <>
                <strong className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                  {intuitive ? 'Paused at slow paces (<7.2/m)' : 'Inapplicable (<7.2 BPM)'}
                </strong>
                <div className={`text-[10px] leading-snug break-words mt-0.5 ${subtle}`}>
                  {intuitive
                    ? 'That measure only works at faster normal breathing; slow sweeps use your main wave score above.'
                    : 'Bandpass begins at 0.12 Hz (7.2 BPM); resonance sweeps target LF (0.075-0.117 Hz)'}
                </div>
              </>
            ) : (
              <>
                <strong className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                  {diagnostics?.porgesBohrerRsa?.ready
                    ? `${diagnostics.porgesBohrerRsa.pbRsaLnMs2.toFixed(2)} ${intuitive ? 'index' : 'ln(ms²)'}`
                    : '--'}
                </strong>
                <div className={`text-[10px] leading-snug break-words mt-0.5 ${subtle}`}>
                  {intuitive
                    ? 'Applies when breathing 7.2+ breaths/min'
                    : `Valid >= 7.2 BPM · P2T ${diagnostics?.porgesBohrerRsa?.ready ? `${diagnostics.porgesBohrerRsa.p2tRsaMs.toFixed(1)} ms` : '--'}`}
                </div>
              </>
            )}
          </div>

          <div className="min-w-0">
            <span className={subtle}>
              {intuitive
                ? secondaryResp.source === 'CHEST_ACC'
                  ? 'Measured Chest Breath: '
                  : 'Heart-Derived Breath: '
                : secondaryResp.source === 'CHEST_ACC'
                  ? 'Chest ACC Resp: '
                  : 'Single-Lead QRS EDR: '}
            </span>
            <strong className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>
              {secondaryResp.bpm !== null
                ? `${secondaryResp.bpm.toFixed(1)} ${intuitive ? '/min' : 'BPM'}`
                : '--'}
            </strong>
            <div className={`text-[10px] leading-snug break-words mt-0.5 ${subtle}`}>
              {intuitive
                ? secondaryResp.source === 'CHEST_ACC'
                  ? 'Live breathing pace measured from chest strap motion'
                  : 'Breathing pace estimated from heart waveform shape'
                : secondaryResp.source === 'CHEST_ACC'
                  ? 'Measured Polar H10 chest accelerometer respiration cross-check'
                  : 'ECG-derived respiration cross-check (slope-range)'}
            </div>
          </div>
        </div>

        {/* Demo / Disconnected / SQI Persistence Notice */}
        {persistenceNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{persistenceNotice}</span>
            <button
              type="button"
              onClick={() => setPersistenceNotice(null)}
              className="text-[10px] font-mono shrink-0 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Apply & Exhale Split Bar */}
        <div
          className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 ${panel}`}
        >
          <div className={`text-[11px] leading-snug break-words min-w-0 ${subtle}`}>
            {status === 'NO_SIGNAL' ? (
              <span
                className={`inline-flex items-center gap-1.5 ${
                  isDarkMode ? 'text-amber-400' : 'text-amber-700'
                }`}
              >
                <AlertTriangle size={12} className="shrink-0" />
                {intuitive
                  ? 'The signal was too noisy at every pace, so there is nothing to apply yet.'
                  : 'No step passed the quality gate. Check sensor contact and retry.'}
              </span>
            ) : outcome ? (
              intuitive
                ? 'Send your winning pace and breath ratio to the central Breath Pacer.'
                : 'Apply refined resonance frequency and exhale ratio to the unified Breath Pacer.'
            ) : savedProfile ? (
              intuitive
                ? 'Choose your inhale/exhale feel or send your saved pace to the Breath Pacer.'
                : 'Configure sweep exhale split (50/50 or 40/60) or push synced RF to Breath Pacer.'
            ) : (
              intuitive
                ? 'Finish a sweep to lock your personal best pace into Breath Studio.'
                : 'Complete a sweep on live hardware to calibrate and sync your personal resonance profile.'
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ActionSegmentedControl
              ariaLabel="Inhale to exhale split"
              value={prefs.exhaleRatio}
              onChange={v => updatePrefs({ exhaleRatio: v })}
              accent="rose"
              isDarkMode={isDarkMode}
              options={[
                { value: 0.5 as const, label: intuitive ? 'Even 50/50' : 'Even 50/50' },
                { value: 0.6 as const, label: intuitive ? 'Longer exhale' : 'Long exhale 40/60' }
              ]}
            />
            <button
              type="button"
              disabled={!outcome && !savedProfile}
              onClick={handleApplyToPacer}
              className="h-8 sm:h-7 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCircle2 size={13} />
              <span>
                {activeDisplayRate !== null && lockedBanner === lockLabel(activeDisplayRate)
                  ? `${intuitive ? 'Applied' : 'Synced'} ${lockedBanner}`
                  : outcome
                    ? `${intuitive ? 'Use' : 'Apply'} ${lockLabel(outcome.refined)}`
                    : savedProfile
                      ? `${intuitive ? 'Use' : 'Apply'} ${lockLabel(savedProfile.rateBpm)}`
                      : intuitive
                        ? 'Use'
                        : 'Apply'}
              </span>
            </button>
          </div>
        </div>

        {/* Sweep History Ledger (Real Hardware Runs Only) */}
        <div className={`rounded-lg border ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
          <button
            type="button"
            onClick={() => setShowHistory(s => !s)}
            className={`w-full flex items-center justify-between px-3 py-2 text-xs transition-colors ${subtle} ${
              isDarkMode ? 'hover:text-slate-200' : 'hover:text-slate-900'
            }`}
            aria-expanded={showHistory}
          >
            <span className="inline-flex items-center gap-1.5">
              <History size={13} /> {intuitive ? 'Past hardware runs' : 'Hardware sweep history'} (
              {history.length})
            </span>
            {showHistory ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {showHistory && (
            <div className="px-3 pb-3 space-y-2.5">
              <div className="h-[74px]">
                <CanvasStage
                  onDraw={drawTrend}
                  mode="ondemand"
                  redrawKey={`${history.length}_${history[0]?.id ?? ''}_${savedProfile?.rateBpm ?? 0}_${isDarkMode}`}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    intuitive
                      ? 'Your best pace across past runs'
                      : 'Refined peak resonance frequency trend across past hardware sweeps'
                  }
                />
              </div>

              {history.length === 0 ? (
                <div className={`text-[11px] ${subtle}`}>
                  {intuitive
                    ? 'No saved runs yet. Complete a sweep with a live heart strap to log your trend.'
                    : 'No completed live-hardware sweeps recorded yet.'}
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto overflow-x-auto">
                  <table className="w-full text-[11px] font-mono tabular-nums">
                    <thead className={subtle}>
                      <tr className="text-left">
                        <th className="py-1 pr-2 font-medium">Date</th>
                        <th className="pr-2 font-medium">{intuitive ? 'Best pace' : 'Peak'}</th>
                        <th className="pr-2 font-medium">{intuitive ? 'Sureness' : 'Conf'}</th>
                        <th className="pr-2 font-medium">{intuitive ? 'Length' : 'Protocol'}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                      {history.map(r => (
                        <tr
                          key={r.id}
                          className={`border-t ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}
                        >
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {new Date(r.timestamp).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </td>
                          <td className="pr-2">{r.refinedFreq.toFixed(2)}</td>
                          <td className="pr-2">{Math.round(r.confidence * 100)}%</td>
                          <td className="pr-2">{r.protocol}</td>
                          <td className="text-right">
                            <button
                              type="button"
                              onClick={() => deleteResonanceSweep(r.id)}
                              className="text-slate-500 hover:text-rose-500 p-1"
                              title={intuitive ? 'Delete this run' : 'Delete this sweep'}
                              aria-label={intuitive ? 'Delete this run' : 'Delete this sweep'}
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={exportJson}
                  disabled={!history.length}
                  className={`${chipClass(false)} disabled:opacity-40`}
                >
                  <Download size={12} /> {intuitive ? 'Data file' : 'JSON'}
                </button>
                <button
                  type="button"
                  onClick={exportCsv}
                  disabled={!history.length}
                  className={`${chipClass(false)} disabled:opacity-40`}
                >
                  <Download size={12} /> {intuitive ? 'Spreadsheet' : 'CSV'}
                </button>
                {confirmClear ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        clearResonanceSweeps();
                        setConfirmClear(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                    >
                      <Trash2 size={12} /> {intuitive ? 'Yes, delete all' : 'Confirm clear all'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className={chipClass(false)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    disabled={!history.length}
                    className={`${chipClass(false)} disabled:opacity-40`}
                  >
                    <Trash2 size={12} /> {intuitive ? 'Delete all...' : 'Clear...'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <DualLensPanel
          classicalTitle="Lehrer-Vaschillo & Vaschillo-Modified Resonance Protocol"
          classicalBody="Paced breathing driven through the unified central Breath Pacer from 7.0 down to 4.5 breaths/min (1-3 min per step, initial settle window discarded, SQI-gated against >20% beat artifacts). Each step is scored from Parseval Lomb-Scargle LF power (50%), mean per-breath peak-to-trough RSA (30%), and sinusoidal smoothness R² (20%) without penalizing individual HR-breath phase angle, then refined via 3-point Lagrange quadratic peak interpolation."
          classicalFormula="Score = 0.50·(LF/LFmax) + 0.30·(RSA/RSAmax) + 0.20·R²_sin · PB-RSA valid >= 0.12 Hz (7.2 BPM)"
          frontierTitle="0.10 Hz Cardiorespiratory Standing-Wave Calibration"
          frontierBody="At personal resonance frequency, the ~5 s arterial baroreflex feedback delay aligns constructively with slow paced respiration so heart rate and arterial blood pressure oscillate ~180 degrees out of phase, amplifying vascular standing-wave coherence and vagal outflow while synchronizing your calibrated profile across Mayer Wave and Breath Studio."
          frontierCitation="Vaschillo et al. (2006) · Lehrer et al. (2000, 2020) · Porges & Bohrer (1990) · Shaffer & Meehan (2020)"
          laymanTitle="A Personal Speed Test for Your Calmest Breathing Pace"
          laymanBody="Your heart naturally speeds up slightly as you breathe in and slows down as you breathe out. At one special slow breathing pace unique to your body, those heart waves grow as big and smooth as possible. This sweeper guides your central Breath Pacer through several slow paces, excludes noisy moments automatically, and saves your winning pace across the whole app."
          laymanTakeaway="Intuitive tip: Run a Standard sweep with a live chest strap once a week, then practice daily with your synced pace."
          isDarkMode={isDarkMode}
        />
      </div>
        </ResonanceEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
