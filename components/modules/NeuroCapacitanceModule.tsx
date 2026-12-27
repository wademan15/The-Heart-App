import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Brain } from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { NeuroIntuitiveBento } from './neuro/NeuroIntuitiveBento';
import { NeuroEmpiricalBento } from './neuro/NeuroEmpiricalBento';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import {
  DEFAULT_NEURO_PERSISTED,
  NEURO_BASELINE_MIN,
  NEURO_CALIBRATION_MIN,
  NEURO_HISTORY_LEN,
  NEURO_MOTION_WINDOW,
  NEURO_PHASE_DURATIONS,
  NEURO_SAMPLE_MS,
  NEURO_STALE_INVALID_TICKS,
  NEURO_TREND_MIN_SAMPLES,
  NEURO_TREND_WINDOW,
  DrillPrompt,
  NeuroBaselineEstimate,
  NeuroPersistedState,
  NeuroTier,
  NeuroTrendDir,
  TaskMode,
  TestPhase,
  canPersistHardware,
  clamp,
  classifyCapacitanceTier,
  classifyTrendDirection,
  computePersonalBaseline,
  computeRawCapacitanceIndex,
  evaluateLoadTest,
  evaluateNeuroQuality,
  foldLongTermBaseline,
  linearSlope,
  makeMathPrompt,
  makeStroopPrompt,
  mean,
  median,
  mergeLoadTests,
  persistNeuroState,
  readNeuroPersisted,
  resolveNeuroProvenance,
  safeNum,
  sampleTraceHover,
  sd,
  smoothTraceForDisplay,
  stepNeuroEma
} from '../../services/neuroDsp';
import { neuroCapacitanceAudio } from '../../services/neuroAudio';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  getPersonalResonanceProfile,
  subscribePersonalResonanceProfile
} from '../../services/resonanceProfileStore';
import type { BreathPhase, DiagnosticsMetrics } from '../../types';

interface NeuroCapacitanceModuleProps {
  id: string;
  index: number;
  /** Legacy worker capacitance (HF/1000 x motion). Retained for prop compatibility. */
  capacitance: number;
  state: string;
  /** Beat-to-beat RMSSD in ms. */
  rmssd?: number;
  /** HF normalized units (0-100). */
  hfNu?: number;
  /** Spectral coherence score (0-100). */
  coherenceScore?: number;
  /** Accelerometer kinetic energy (g, per-sample delta magnitude). */
  motion?: number;
  /** Live respiratory rate (breaths/min) to avoid slow-breathing HF-band under-scoring. */
  respRate?: number;
  /** Optional chest-ACC respiratory rate (breaths/min) fallback from Polar H10 ACC. */
  chestRespBpm?: number;
  /** Live torso tilt angle (deg, ~0 upright, ~90 supine) from Polar H10 ACC for orthostatic posture compensation. */
  postureAngle?: number;
  /** Optional flag indicating whether live accelerometer data is streaming. */
  isAccActive?: boolean;
  /** Optional SQI epoch rejection flag from RR sanitizer. */
  epochRejected?: boolean;
  /** Optional beat artifact fraction (0..1) from RR sanitizer. */
  artifactRate?: number;
  /** Optional full diagnostics bundle for fallback SQI checks. */
  diagnostics?: DiagnosticsMetrics;
  /** Optional RR interval buffer for immediate empty-buffer reset detection. */
  rrIntervals?: number[];
  /** Linked single central Breath Pacer state & controls (never spawns a duplicate internal pacer). */
  pacerState?: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
  isSimulating?: boolean;
  isConnected?: boolean;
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

const RECHARGE_INHALE_FRAC = 0.4; // 40% inhale / 60% extended exhale for vagal rebound

const NEURO_PALETTE = {
  dark: {
    high: '#2dd4bf',
    mid: '#fbbf24',
    low: '#f43f5e',
    mutedArc: 'rgba(148, 163, 184, 0.16)',
    warmupArc: '#38bdf8',
    sqiArc: '#f59e0b',
    tick: 'rgba(148, 163, 184, 0.32)',
    grid: 'rgba(148, 163, 184, 0.12)',
    bandStroke: 'rgba(148, 163, 184, 0.42)',
    bandFill: 'rgba(148, 163, 184, 0.11)',
    gateStroke: 'rgba(248, 250, 252, 0.78)',
    gateDash: 'rgba(248, 250, 252, 0.32)',
    anchor: '#fbbf24',
    textStrong: '#f8fafc',
    textDim: '#94a3b8',
    probeBg: 'rgba(15, 23, 42, 0.94)',
    probeBorder: 'rgba(148, 163, 184, 0.42)',
    tipCore: '#ffffff'
  },
  light: {
    high: '#0d9488',
    mid: '#d97706',
    low: '#e11d48',
    mutedArc: 'rgba(15, 23, 42, 0.11)',
    warmupArc: '#0284c7',
    sqiArc: '#d97706',
    tick: 'rgba(15, 23, 42, 0.25)',
    grid: 'rgba(15, 23, 42, 0.09)',
    bandStroke: 'rgba(71, 85, 105, 0.36)',
    bandFill: 'rgba(71, 85, 105, 0.09)',
    gateStroke: 'rgba(15, 23, 42, 0.78)',
    gateDash: 'rgba(15, 23, 42, 0.30)',
    anchor: '#d97706',
    textStrong: '#0f172a',
    textDim: '#475569',
    probeBg: 'rgba(255, 255, 255, 0.96)',
    probeBorder: 'rgba(100, 116, 139, 0.42)',
    tipCore: '#ffffff'
  }
} as const;

const LENS_COPY: Record<
  'INTUITIVE' | 'CLASSICAL',
  {
    title: string;
    subtitleBase: string;
    prefix: string;
    header: string;
    kpi1: string;
    kpi2: string;
    kpi3: string;
    kpi4: string;
    kpi5: string;
    kpi6: string;
    tiers: Record<NeuroTier, string>;
    stateWords: Record<NeuroTier, string>;
    trends: Record<NeuroTrendDir, string>;
    canvasCaption: string;
    canvasWarmup: string;
    canvasSqi: string;
    canvasOffline: string;
    rangeLabel: string;
    anchorLabel: string;
    testLabel: string;
  }
> = {
  INTUITIVE: {
    title: 'Brain Battery',
    subtitleBase: 'Calm mental energy reserve',
    prefix: 'Brain battery',
    header: 'RESERVE',
    kpi1: 'Mental Reserve',
    kpi2: 'Right Now',
    kpi3: 'Direction',
    kpi4: 'Bounce-back',
    kpi5: 'Heart Recovery',
    kpi6: 'Calm Breath Share',
    tiers: { HIGH: 'Plenty in the tank', MID: 'Working hard', LOW: 'Running low' },
    stateWords: { HIGH: 'Plenty left', MID: 'Working hard', LOW: 'Running low' },
    trends: { up: 'Refilling', down: 'Draining', flat: 'Steady' },
    canvasCaption: 'BATTERY',
    canvasWarmup: 'GETTING READY',
    canvasSqi: 'SIGNAL NOISE',
    canvasOffline: 'OFFLINE',
    rangeLabel: 'Low line',
    anchorLabel: 'Mark level',
    testLabel: 'Brain Test'
  },
  CLASSICAL: {
    title: 'Neuro-Capacitance',
    subtitleBase: 'Prefrontal-Vagal Cognitive Reserve',
    prefix: 'Neurovisceral',
    header: 'RESERVE',
    kpi1: 'Capacitance Index',
    kpi2: 'Cognitive State',
    kpi3: 'Reserve Trend',
    kpi4: 'T1/2 Recovery',
    kpi5: 'Vagal RMSSD',
    kpi6: 'RSA & Posture',
    tiers: { HIGH: 'High Vagal Reserve', MID: 'Active Executive Load', LOW: 'Depleted Reserve' },
    stateWords: { HIGH: 'FLOW', MID: 'FOCUSED', LOW: 'OVERLOAD' },
    trends: { up: 'Recharging', down: 'Draining', flat: 'Stable' },
    canvasCaption: 'CAPACITANCE',
    canvasWarmup: 'CALIBRATING',
    canvasSqi: 'SQI GATED',
    canvasOffline: 'OFFLINE',
    rangeLabel: 'Gate',
    anchorLabel: 'Anchor',
    testLabel: 'Load Test'
  }
};

function fmtSecAgo(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `-${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `-${m}m ${String(rem).padStart(2, '0')}s`;
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return `rgba(148, 163, 184, ${alpha})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha.toFixed(3)})`;
}

export const NeuroCapacitanceModule: React.FC<NeuroCapacitanceModuleProps> = ({
  id,
  index,
  capacitance,
  state: _workerState,
  rmssd,
  hfNu,
  coherenceScore,
  motion,
  respRate = 0,
  chestRespBpm = 0,
  postureAngle = 0,
  isAccActive,
  epochRejected = false,
  artifactRate = 0,
  diagnostics,
  rrIntervals,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  isSimulating = false,
  isConnected,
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
  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const copy = LENS_COPY[lens];
  const pal = isDarkMode ? NEURO_PALETTE.dark : NEURO_PALETTE.light;

  const isRealHardware = canPersistHardware(isConnected, isSimulating);
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;

  // Strictly isolated persisted real-hardware ledger vs ephemeral demo/offline session state.
  // Demo or disconnected runs NEVER mutate hardwareState and NEVER write to localStorage.
  const [hardwareState, setHardwareState] = useState<NeuroPersistedState>(() => readNeuroPersisted());
  const hardwareStateRef = useRef<NeuroPersistedState>(hardwareState);
  hardwareStateRef.current = hardwareState;

  const [sessionState, setSessionState] = useState<NeuroPersistedState>(() => ({
    ...DEFAULT_NEURO_PERSISTED,
    gate: readNeuroPersisted().gate,
    tests: []
  }));
  const sessionStateRef = useRef<NeuroPersistedState>(sessionState);
  sessionStateRef.current = sessionState;

  const activeState = isRealHardware ? hardwareState : sessionState;
  const reserveGate = activeState.gate;
  const baselineAnchor = activeState.anchor;

  const commitHardwarePatch = useCallback(
    (patch: Partial<NeuroPersistedState>, sqiGatedNow: boolean): boolean => {
      if (!canPersistHardware(isConnectedRef.current, isSimulatingRef.current) || sqiGatedNow) {
        return false;
      }
      const next: NeuroPersistedState = { ...hardwareStateRef.current, ...patch };
      const res = persistNeuroState(next, {
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current,
        sqiGated: sqiGatedNow
      });
      if (res.persisted) {
        hardwareStateRef.current = next;
        setHardwareState(next);
        return true;
      }
      return false;
    },
    []
  );

  const updateGate = useCallback((nextGate: number) => {
    const cleanGate = Math.round(clamp(nextGate, 40, 80) / 5) * 5;
    if (canPersistHardware(isConnectedRef.current, isSimulatingRef.current)) {
      commitHardwarePatch({ gate: cleanGate }, false);
    } else {
      setSessionState(prev => {
        const next = { ...prev, gate: cleanGate };
        sessionStateRef.current = next;
        return next;
      });
    }
  }, [commitHardwarePatch]);

  const updateAnchor = useCallback(
    (nextAnchor: number | null, sqiGatedNow: boolean) => {
      const cleanAnchor = nextAnchor === null ? null : Math.round(clamp(nextAnchor, 0, 100));
      if (canPersistHardware(isConnectedRef.current, isSimulatingRef.current)) {
        // Clearing an existing anchor is always permitted on real hardware; setting a new anchor requires clean SQI.
        if (cleanAnchor === null) {
          commitHardwarePatch({ anchor: null }, false);
        } else if (!sqiGatedNow) {
          commitHardwarePatch({ anchor: cleanAnchor }, false);
        }
      } else {
        setSessionState(prev => {
          const next = { ...prev, anchor: cleanAnchor };
          sessionStateRef.current = next;
          return next;
        });
      }
    },
    [commitHardwarePatch]
  );

  // Unified Breath Pacer linkage (never creates a duplicate internal breath clock)
  const dockedBreath = useDockedBreathSnapshot();
  const [personalRfBpm, setPersonalRfBpm] = useState<number>(
    () => getPersonalResonanceProfile()?.rateBpm ?? 6.0
  );
  useEffect(() => {
    return subscribePersonalResonanceProfile(profile => {
      setPersonalRfBpm(profile?.rateBpm ?? 6.0);
    });
  }, []);

  const linkedPacerRunning = Boolean(isPacerRunning || dockedBreath?.isRunning);
  const canDrivePacer = Boolean(
    onSetPacerRate || dockedBreath?.onSetRateBpm || onOpenBreathPacer
  );

  const handleToggleRechargePacer = useCallback(() => {
    if (linkedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else dockedBreath?.onToggleRun?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(personalRfBpm, true, RECHARGE_INHALE_FRAC);
    } else if (dockedBreath?.onSetRateBpm) {
      dockedBreath.onSetRateBpm(personalRfBpm, true, RECHARGE_INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [linkedPacerRunning, onStopPacer, dockedBreath, onSetPacerRate, personalRfBpm, onOpenBreathPacer]);

  // Opt-in Native Audio (OFF by default, arbiter-registered, mute-hygienic)
  const [audioActive, setAudioActive] = useState<boolean>(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) {
      window.clearTimeout(audioNoticeTimerRef.current);
    }
    audioNoticeTimerRef.current = window.setTimeout(() => {
      audioNoticeTimerRef.current = null;
      setAudioNotice(null);
    }, 4500);
  }, []);

  useEffect(() => {
    return neuroCapacitanceAudio.subscribe(setAudioActive);
  }, []);

  useEffect(() => {
    if (!isPowered) {
      neuroCapacitanceAudio.stop();
    } else if (isHidden) {
      neuroCapacitanceAudio.onUnmount();
    }
    return () => {
      neuroCapacitanceAudio.onUnmount();
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = null;
      }
    };
  }, [isHidden, isPowered]);

  const handleAudioToggle = useCallback(() => {
    if (neuroCapacitanceAudio.isActive()) {
      neuroCapacitanceAudio.stop();
      return;
    }
    const started = neuroCapacitanceAudio.start();
    if (!started) {
      flashAudioNotice(
        'Master audio is muted — unmute app audio to enable the Neuro-Capacitance harmonic drone.'
      );
    }
  }, [flashAudioNotice]);

  // Latest inputs ref (read by 1 Hz sampler without tearing down interval)
  const inputsRef = useRef({
    rmssd,
    hfNu,
    coherenceScore,
    motion,
    capacitance,
    respRate,
    chestRespBpm,
    postureAngle,
    isAccActive,
    epochRejected,
    artifactRate,
    diagnostics,
    pacerState,
    dockedBreath
  });
  inputsRef.current = {
    rmssd,
    hfNu,
    coherenceScore,
    motion,
    capacitance,
    respRate,
    chestRespBpm,
    postureAngle,
    isAccActive,
    epochRejected,
    artifactRate,
    diagnostics,
    pacerState,
    dockedBreath
  };

  // Freshness timestamp: refreshed whenever incoming telemetry updates
  const lastTelemetryAtRef = useRef<number>(0);
  useEffect(() => {
    if (isConnected === false && !isSimulating) return;
    if (
      (typeof rmssd === 'number' && Number.isFinite(rmssd) && rmssd > 1) ||
      (rrIntervals && rrIntervals.length > 0)
    ) {
      lastTelemetryAtRef.current = Date.now();
    }
  }, [
    rmssd,
    hfNu,
    coherenceScore,
    motion,
    capacitance,
    respRate,
    chestRespBpm,
    postureAngle,
    rrIntervals,
    isConnected,
    isSimulating
  ]);

  // Rolling runtime DSP & pre-cached visual buffers (zero allocations in 60 fps draw loop)
  const lnBufRef = useRef<number[]>([]);
  const motionBufRef = useRef<number[]>([]);
  const historyRef = useRef<number[]>([]);
  const smoothedHistoryRef = useRef<Float64Array>(new Float64Array(0));
  const traceXsRef = useRef<Float32Array>(new Float32Array(NEURO_HISTORY_LEN));
  const traceYsRef = useRef<Float32Array>(new Float32Array(NEURO_HISTORY_LEN));
  const traceHoverRelRef = useRef<number | null>(null);
  const smoothRef = useRef<number | null>(null);
  const validCountRef = useRef(0);
  const staleTicksRef = useRef(0);

  // Smooth 60 fps glide states
  const displayCapRef = useRef(0);
  const displayWarmupRef = useRef(0);
  const displayBandMeanRef = useRef<number | null>(null);
  const displayBandSdRef = useRef<number | null>(null);

  // UI telemetry state
  const [index01, setIndex01] = useState<number | null>(null);
  const [staleOffline, setStaleOffline] = useState<boolean>(isConnected === false && !isSimulating);
  const [validCount, setValidCount] = useState<number>(0);
  const [lnSampleCount, setLnSampleCount] = useState<number>(0);
  const [zScore, setZScore] = useState<number>(0);
  const [motionFactor, setMotionFactor] = useState<number>(1);
  const [slowRsaActive, setSlowRsaActive] = useState<boolean>(false);
  const [postureFactor, setPostureFactor] = useState<number>(1);
  const [effectiveRespBpm, setEffectiveRespBpm] = useState<number>(0);
  const [liveRmssd, setLiveRmssd] = useState<number | null>(null);
  const [liveRsaShare, setLiveRsaShare] = useState<number | null>(null);
  const [trendPerMin, setTrendPerMin] = useState<number>(0);
  const [baselineBand, setBaselineBand] = useState<{ mean: number; sd: number } | null>(null);
  const [baselineSource, setBaselineSource] = useState<NeuroBaselineEstimate['source']>('NONE');
  const [tickNowMs, setTickNowMs] = useState<number>(() => Date.now());

  // Cognitive Load Test + Interactive Drill state
  const [testPhase, setTestPhase] = useState<TestPhase>('idle');
  const [taskMode, setTaskMode] = useState<TaskMode>('STROOP');
  const [phaseElapsed, setPhaseElapsed] = useState<number>(0);
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [drillPrompt, setDrillPrompt] = useState<DrillPrompt>(() => makeStroopPrompt());
  const [drillStats, setDrillStats] = useState({
    correct: 0,
    total: 0,
    streak: 0,
    rtSumMs: 0,
    lastOk: null as boolean | null
  });
  const drillStatsRef = useRef(drillStats);
  drillStatsRef.current = drillStats;
  const taskModeRef = useRef<TaskMode>(taskMode);
  taskModeRef.current = taskMode;

  const testRef = useRef<{
    rest: number[];
    task: number[];
    recovery: number[];
    sqiInterruptedTicks: number;
    totalTicks: number;
  }>({ rest: [], task: [], recovery: [], sqiInterruptedTicks: 0, totalTicks: 0 });
  const testPhaseRef = useRef<TestPhase>('idle');
  const phaseElapsedRef = useRef<number>(0);
  testPhaseRef.current = testPhase;

  const nextDrillPrompt = useCallback((m: TaskMode) => {
    setDrillPrompt(m === 'STROOP' ? makeStroopPrompt() : makeMathPrompt());
  }, []);

  useEffect(() => {
    if (testPhase === 'task') {
      setDrillStats({ correct: 0, total: 0, streak: 0, rtSumMs: 0, lastOk: null });
      nextDrillPrompt(taskModeRef.current);
    }
  }, [testPhase, nextDrillPrompt]);

  const answerDrill = (choiceId: string) => {
    if (testPhase !== 'task') return;
    const rt = clamp(performance.now() - drillPrompt.issuedAt, 120, 8000);
    const ok = choiceId === drillPrompt.answer;
    setDrillStats(prev => ({
      correct: prev.correct + (ok ? 1 : 0),
      total: prev.total + 1,
      streak: ok ? prev.streak + 1 : 0,
      rtSumMs: prev.rtSumMs + rt,
      lastOk: ok
    }));
    nextDrillPrompt(taskMode);
  };

  const resetRuntimeBuffers = useCallback(() => {
    lnBufRef.current = [];
    motionBufRef.current = [];
    historyRef.current = [];
    smoothedHistoryRef.current = new Float64Array(0);
    traceHoverRelRef.current = null;
    smoothRef.current = null;
    validCountRef.current = 0;
    staleTicksRef.current = 0;
    lastTelemetryAtRef.current = 0;
    displayCapRef.current = 0;
    displayWarmupRef.current = 0;
    displayBandMeanRef.current = null;
    displayBandSdRef.current = null;
    setIndex01(null);
    setValidCount(0);
    setLnSampleCount(0);
    setZScore(0);
    setMotionFactor(1);
    setSlowRsaActive(false);
    setPostureFactor(1);
    setEffectiveRespBpm(0);
    setLiveRmssd(null);
    setLiveRsaShare(null);
    setTrendPerMin(0);
    setBaselineBand(null);
    setBaselineSource('NONE');
    testRef.current = { rest: [], task: [], recovery: [], sqiInterruptedTicks: 0, totalTicks: 0 };
    phaseElapsedRef.current = 0;
    setTestPhase('idle');
    setPhaseElapsed(0);
  }, []);

  // Reset immediately when sensor disconnects, simulation toggles, or RR buffer clears to []
  const prevRealHwRef = useRef<boolean>(isRealHardware);
  useEffect(() => {
    if (prevRealHwRef.current !== isRealHardware) {
      prevRealHwRef.current = isRealHardware;
      resetRuntimeBuffers();
      setSessionState(prev => {
        const next: NeuroPersistedState = {
          ...DEFAULT_NEURO_PERSISTED,
          gate: hardwareStateRef.current.gate,
          tests: prev.tests
        };
        sessionStateRef.current = next;
        return next;
      });
    }
    if (isConnected === false && !isSimulating) {
      resetRuntimeBuffers();
      setStaleOffline(true);
    } else if (isConnected === true || isSimulating) {
      setStaleOffline(false);
    }
  }, [isConnected, isSimulating, isRealHardware, resetRuntimeBuffers]);

  const prevRrLenRef = useRef<number>(rrIntervals?.length ?? 0);
  useEffect(() => {
    const len = rrIntervals?.length ?? 0;
    if (prevRrLenRef.current > 0 && len === 0) {
      resetRuntimeBuffers();
      if (isConnectedRef.current === false && !isSimulatingRef.current) {
        setStaleOffline(true);
      }
    }
    prevRrLenRef.current = len;
  }, [rrIntervals, resetRuntimeBuffers]);

  const finishTest = useCallback(() => {
    const tr = testRef.current;
    const ds = drillStatsRef.current;
    const result = evaluateLoadTest({
      rest: tr.rest,
      task: tr.task,
      recovery: tr.recovery,
      taskMode: taskModeRef.current,
      correct: ds.correct,
      total: ds.total,
      rtSumMs: ds.rtSumMs,
      sqiInterruptedTicks: tr.sqiInterruptedTicks,
      totalPhaseTicks: tr.totalTicks
    });

    setTestPhase('idle');
    setPhaseElapsed(0);
    phaseElapsedRef.current = 0;

    if (!result) {
      setTestNotice(
        'Load test had too few clean beats (signal noise or disconnect) and was discarded.'
      );
      return;
    }

    const canSave =
      canPersistHardware(isConnectedRef.current, isSimulatingRef.current) && !result.sqiCorrupted;

    if (canSave) {
      const nextTests = [...hardwareStateRef.current.tests, result].slice(-20);
      commitHardwarePatch({ tests: nextTests }, false);
      setTestNotice(null);
    } else {
      setSessionState(prev => {
        const next = { ...prev, tests: [...prev.tests, result].slice(-20) };
        sessionStateRef.current = next;
        return next;
      });
      setTestNotice(
        isSimulatingRef.current
          ? 'Demo load test completed (shown for this session only; not saved to hardware history).'
          : result.sqiCorrupted
            ? 'Load test completed with >20% signal artifacts (not saved to hardware history).'
            : 'Offline load test completed (not saved to hardware history).'
      );
    }
  }, [commitHardwarePatch]);

  // ─── 1 Hz Sampler (Paused cleanly when isHidden || !isPowered) ─────────
  useEffect(() => {
    if (!isPowered || isHidden) return;
    let lastBaselineSave = Date.now();

    const tick = () => {
      const nowMs = Date.now();
      setTickNowMs(nowMs);

      if (isConnectedRef.current === false && !isSimulatingRef.current) {
        return;
      }

      const inp = inputsRef.current;
      const hwPersist = canPersistHardware(isConnectedRef.current, isSimulatingRef.current);
      const q = evaluateNeuroQuality({
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current,
        staleOffline: false,
        validSamples: validCountRef.current,
        lnSamples: lnBufRef.current.length,
        hasPersistedBaseline:
          hardwareStateRef.current.lnRmssdMean !== null &&
          hardwareStateRef.current.lnRmssdSd !== null,
        diagnostics: inp.diagnostics,
        externalEpochRejected: inp.epochRejected,
        externalArtifactRate: inp.artifactRate,
        lastTelemetryAtMs: lastTelemetryAtRef.current,
        nowMs
      });

      const r = safeNum(inp.rmssd, 0);
      motionBufRef.current.push(Math.abs(safeNum(inp.motion, 0)));
      if (motionBufRef.current.length > NEURO_MOTION_WINDOW) motionBufRef.current.shift();

      const ph = testPhaseRef.current;
      if (ph !== 'idle') {
        testRef.current.totalTicks += 1;
        if (q.sqiGated || q.isStale) {
          testRef.current.sqiInterruptedTicks += 1;
        }
      }

      if (q.sqiGated) {
        // Hold current reserve without ingesting corrupted artifact beats into baseline or trace.
        if (neuroCapacitanceAudio.isActive()) {
          neuroCapacitanceAudio.update({
            capacitance: smoothRef.current ?? 0,
            reserveGate: (hwPersist ? hardwareStateRef.current : sessionStateRef.current).gate,
            tier: classifyCapacitanceTier(
              smoothRef.current ?? 0,
              (hwPersist ? hardwareStateRef.current : sessionStateRef.current).gate
            ),
            calibrating: validCountRef.current < NEURO_CALIBRATION_MIN,
            isOffline: false,
            sqiGated: true
          });
        }
      } else if (r > 1 && r < 400 && !q.isStale) {
        staleTicksRef.current = 0;
        setStaleOffline(false);

        const lnR = Math.log(r);
        lnBufRef.current.push(lnR);
        if (lnBufRef.current.length > NEURO_HISTORY_LEN) lnBufRef.current.shift();
        validCountRef.current += 1;
        setValidCount(validCountRef.current);
        setLnSampleCount(lnBufRef.current.length);
        setLiveRmssd(r);

        // Real hardware uses persisted personal baseline; Demo mode stays strictly isolated.
        const hw = hardwareStateRef.current;
        const baseEst = computePersonalBaseline(
          lnBufRef.current,
          hw.lnRmssdMean,
          hw.lnRmssdSd,
          hwPersist
        );
        setBaselineSource(baseEst.source);

        const raw = computeRawCapacitanceIndex({
          lnRmssd: lnR,
          baseMean: baseEst.mean,
          baseSd: baseEst.sd,
          hfNu: safeNum(inp.hfNu, 0),
          coherence: safeNum(inp.coherenceScore, 0),
          motionMedian: median(motionBufRef.current),
          respRate: safeNum(inp.respRate, 0),
          chestRespBpm: safeNum(inp.chestRespBpm, 0),
          postureAngle: safeNum(inp.postureAngle, 0),
          isAccActive: inp.isAccActive
        });

        smoothRef.current = stepNeuroEma(smoothRef.current, raw.value);
        const v = smoothRef.current;
        setLiveRsaShare(raw.rsaShare);
        setEffectiveRespBpm(raw.effectiveRespBpm);

        if (validCountRef.current >= NEURO_CALIBRATION_MIN) {
          historyRef.current.push(v);
          if (historyRef.current.length > NEURO_HISTORY_LEN) historyRef.current.shift();
          // Pre-compute display-only Gaussian smoothing once per 1 Hz beat outside the 60 fps rAF loop
          smoothedHistoryRef.current = smoothTraceForDisplay(historyRef.current, 1.1);

          setIndex01(v);
          setZScore(raw.z);
          setMotionFactor(raw.motionFactor);
          setSlowRsaActive(raw.slowBreathing);
          setPostureFactor(raw.postureFactor);

          const recent = historyRef.current.slice(-NEURO_TREND_WINDOW);
          setTrendPerMin(recent.length >= NEURO_TREND_MIN_SAMPLES ? linearSlope(recent) * 60 : 0);

          if (historyRef.current.length >= NEURO_BASELINE_MIN) {
            setBaselineBand({ mean: mean(historyRef.current), sd: sd(historyRef.current) });
          }

          if (ph !== 'idle') {
            testRef.current[ph].push(v);
          }
        }

        // Sync opt-in native audio with live reserve & optional central Breath Pacer swell
        if (neuroCapacitanceAudio.isActive()) {
          let breathVol: number | null = null;
          if (inp.dockedBreath?.isRunning && Number.isFinite(inp.dockedBreath.orbScale)) {
            breathVol = clamp((inp.dockedBreath.orbScale - 0.28) / 0.72, 0, 1);
          } else if (inp.pacerState) {
            const p = clamp(inp.pacerState.progress, 0, 1);
            if (inp.pacerState.phase === 'Inhale') breathVol = 0.5 - 0.5 * Math.cos(Math.PI * p);
            else if (inp.pacerState.phase === 'Hold (Full)') breathVol = 1;
            else if (inp.pacerState.phase === 'Exhale') breathVol = 0.5 + 0.5 * Math.cos(Math.PI * p);
            else breathVol = 0;
          }
          const activeGate = (hwPersist ? hw : sessionStateRef.current).gate;
          neuroCapacitanceAudio.update({
            capacitance: v,
            reserveGate: activeGate,
            tier: classifyCapacitanceTier(v, activeGate),
            calibrating: validCountRef.current < NEURO_CALIBRATION_MIN,
            isOffline: false,
            sqiGated: false,
            breathVol
          });
        }

        // Fold clean session into long-term hardware baseline at most once/min — STRICTLY hardware-only + clean SQI
        if (
          hwPersist &&
          lnBufRef.current.length >= NEURO_BASELINE_MIN &&
          nowMs - lastBaselineSave > 60_000
        ) {
          const folded = foldLongTermBaseline(hw.lnRmssdMean, hw.lnRmssdSd, lnBufRef.current);
          if (folded) {
            lastBaselineSave = nowMs;
            commitHardwarePatch(folded, false);
          }
        }
      } else if (!(r > 1 && r < 400)) {
        staleTicksRef.current += 1;
        const activelyLinked = isConnectedRef.current === true || isSimulatingRef.current;
        if (
          staleTicksRef.current >= NEURO_STALE_INVALID_TICKS &&
          (validCountRef.current > 0 || smoothRef.current !== null)
        ) {
          resetRuntimeBuffers();
          if (!activelyLinked) setStaleOffline(true);
        } else if (staleTicksRef.current >= NEURO_STALE_INVALID_TICKS && !activelyLinked) {
          setStaleOffline(true);
        }
      }

      // Advance Load Test clock
      if (ph !== 'idle') {
        const next = phaseElapsedRef.current + 1;
        if (next >= NEURO_PHASE_DURATIONS[ph]) {
          phaseElapsedRef.current = 0;
          setPhaseElapsed(0);
          if (ph === 'rest') setTestPhase('task');
          else if (ph === 'task') setTestPhase('recovery');
          else finishTest();
        } else {
          phaseElapsedRef.current = next;
          setPhaseElapsed(next);
        }
      }
    };

    const handle = window.setInterval(tick, NEURO_SAMPLE_MS);
    return () => window.clearInterval(handle);
  }, [isPowered, isHidden, commitHardwarePatch, finishTest, resetRuntimeBuffers]);

  // Quality & derived display state
  const quality = useMemo(
    () =>
      evaluateNeuroQuality({
        isConnected,
        isSimulating,
        staleOffline: staleOffline && index01 === null,
        validSamples: validCount,
        lnSamples: lnSampleCount,
        hasPersistedBaseline:
          hardwareState.lnRmssdMean !== null && hardwareState.lnRmssdSd !== null,
        diagnostics,
        externalEpochRejected: epochRejected,
        externalArtifactRate: artifactRate,
        lastTelemetryAtMs: lastTelemetryAtRef.current,
        nowMs: tickNowMs
      }),
    [
      isConnected,
      isSimulating,
      staleOffline,
      index01,
      validCount,
      lnSampleCount,
      hardwareState.lnRmssdMean,
      hardwareState.lnRmssdSd,
      diagnostics,
      epochRejected,
      artifactRate,
      tickNowMs
    ]
  );

  const isOffline = quality.isOffline;
  const calibrating = isOffline || index01 === null || quality.isCalibrating;
  const cap = calibrating ? 0 : clamp(index01 ?? 0, 0, 100);
  const tier: NeuroTier = classifyCapacitanceTier(cap, reserveGate);
  const accentColor = isOffline
    ? '#64748b'
    : quality.sqiGated
      ? pal.sqiArc
      : calibrating
        ? pal.warmupArc
        : tier === 'HIGH'
          ? pal.high
          : tier === 'MID'
            ? pal.mid
            : pal.low;

  const loadLabel = isOffline
    ? lens === 'INTUITIVE'
      ? 'Sensor offline'
      : 'Offline - No Sensor'
    : quality.sqiGated
      ? lens === 'INTUITIVE'
        ? 'Signal noise - pausing'
        : 'SQI Gated - Paused'
      : calibrating
        ? lens === 'INTUITIVE'
          ? `Getting ready (${quality.warmupPct}%)`
          : `Calibrating (${quality.warmupPct}%)`
        : copy.tiers[tier];

  const stateWord = isOffline
    ? 'OFFLINE'
    : quality.sqiGated
      ? 'SQI GATE'
      : calibrating
        ? 'WARMUP'
        : copy.stateWords[tier];

  const trendDir = classifyTrendDirection(trendPerMin);
  const trendLabel = copy.trends[trendDir];
  const directProvenance = resolveNeuroProvenance('DIRECT', isConnected, isSimulating);
  const compositeProvenance = 'MODEL';

  const displayTests = useMemo(
    () =>
      isRealHardware
        ? hardwareState.tests.map(t => ({ ...t, persisted: true }))
        : mergeLoadTests(hardwareState.tests, sessionState.tests),
    [isRealHardware, hardwareState.tests, sessionState.tests]
  );
  const lastTest = displayTests.length > 0 ? displayTests[displayTests.length - 1] : null;
  const deltaCap =
    baselineAnchor !== null && !calibrating && !quality.sqiGated
      ? Math.round(cap - baselineAnchor)
      : null;

  // ─── 60 FPS Fluid Gauge + Monotone Spline Trace Canvas ─────────────────
  const drawRef = useRef({
    cap,
    accentColor,
    reserveGate,
    baselineAnchor,
    isDarkMode,
    calibrating,
    isOffline,
    sqiGated: quality.sqiGated,
    warmupPct: quality.warmupPct,
    baselineBand,
    pal,
    caption: copy.canvasCaption,
    warmupCaption: copy.canvasWarmup,
    sqiCaption: copy.canvasSqi,
    offlineCaption: copy.canvasOffline,
    plain: lens === 'INTUITIVE'
  });
  drawRef.current = {
    cap,
    accentColor,
    reserveGate,
    baselineAnchor,
    isDarkMode,
    calibrating,
    isOffline,
    sqiGated: quality.sqiGated,
    warmupPct: quality.warmupPct,
    baselineBand,
    pal,
    caption: copy.canvasCaption,
    warmupCaption: copy.canvasWarmup,
    sqiCaption: copy.canvasSqi,
    offlineCaption: copy.canvasOffline,
    plain: lens === 'INTUITIVE'
  };

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padX = 12;
    const plotW = Math.max(1, rect.width - padX * 2);
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (relY < 0.56) {
      traceHoverRelRef.current = null;
      return;
    }
    const relX = (e.clientX - rect.left - padX) / plotW;
    traceHoverRelRef.current = relX >= 0 && relX <= 1 ? relX : null;
  }, []);

  const handleCanvasPointerLeave = useCallback(() => {
    traceHoverRelRef.current = null;
  }, []);

  const handleDraw = useCallback(({ ctx, width, height, dt, elapsed, calm }: CanvasDrawContext) => {
    const d = drawRef.current;
    const p = d.pal;
    ctx.clearRect(0, 0, width, height);

    const safeDt = clamp(safeNum(dt, 0.016), 0.001, 0.1);
    displayCapRef.current = glide(displayCapRef.current, d.calibrating ? 0 : d.cap, 2.6, safeDt);
    displayWarmupRef.current = glide(displayWarmupRef.current, d.warmupPct, 4.5, safeDt);

    if (d.baselineBand && !d.calibrating) {
      displayBandMeanRef.current =
        displayBandMeanRef.current === null
          ? d.baselineBand.mean
          : glide(displayBandMeanRef.current, d.baselineBand.mean, 2.2, safeDt);
      displayBandSdRef.current =
        displayBandSdRef.current === null
          ? d.baselineBand.sd
          : glide(displayBandSdRef.current, d.baselineBand.sd, 2.2, safeDt);
    }

    const shown = clamp(displayCapRef.current, 0, 100);
    const shownWarmup = clamp(displayWarmupRef.current, 0, 100);

    // ─── Top Zone: Semicircular Capacitance Gauge ───
    const gaugeBottom = Math.round(height * 0.56);
    const cx = width / 2;
    const cy = gaugeBottom - 6;
    const radius = clamp(Math.min(width * 0.29, (gaugeBottom - 22) * 0.86), 30, 86);
    const angleOf = (val: number) => Math.PI + Math.PI * (clamp(val, 0, 100) / 100);

    // Subtle radial charge aura when active
    if (!d.isOffline && !d.calibrating) {
      const auraR = radius * 1.28;
      const aura = ctx.createRadialGradient(cx, cy - radius * 0.2, radius * 0.15, cx, cy, auraR);
      const auraAlpha = d.isDarkMode ? 0.14 : 0.10;
      aura.addColorStop(0, hexToRgba(d.accentColor, auraAlpha * (0.4 + 0.6 * (shown / 100))));
      aura.addColorStop(1, hexToRgba(d.accentColor, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    }

    // Inner graduation ticks (0, 25, 50, 75, 100)
    ctx.strokeStyle = p.tick;
    ctx.lineWidth = 1;
    for (let t = 0; t <= 100; t += 25) {
      const a = angleOf(t);
      const r0 = radius - 12;
      const r1 = radius - 8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Track arc
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, Math.PI * 2);
    ctx.strokeStyle = p.mutedArc;
    ctx.lineWidth = 10;
    ctx.stroke();

    // Personal baseline band (session mean +/- 1 SD) on outer rim
    if (
      displayBandMeanRef.current !== null &&
      displayBandSdRef.current !== null &&
      !d.calibrating
    ) {
      const lo = clamp(displayBandMeanRef.current - displayBandSdRef.current, 0, 100);
      const hi = clamp(displayBandMeanRef.current + displayBandSdRef.current, 0, 100);
      if (hi - lo > 0.8) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius + 11, angleOf(lo), angleOf(hi));
        ctx.strokeStyle = p.bandStroke;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }
    }

    // Active reserve arc or warmup progress arc
    if (!d.isOffline) {
      if (d.calibrating && shownWarmup > 0.5) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, Math.PI, angleOf(shownWarmup));
        ctx.strokeStyle = d.sqiGated ? p.sqiArc : p.warmupArc;
        ctx.lineWidth = 6;
        ctx.stroke();
      } else if (!d.calibrating && shown > 0.5) {
        const endA = angleOf(shown);
        const arcGrad = ctx.createLinearGradient(cx - radius, cy, cx + radius, cy);
        arcGrad.addColorStop(0, hexToRgba(d.accentColor, 0.58));
        arcGrad.addColorStop(1, d.accentColor);

        ctx.save();
        ctx.strokeStyle = d.accentColor;
        ctx.shadowColor = d.accentColor;
        ctx.shadowBlur = d.isDarkMode ? 10 : 5;
        ctx.globalAlpha = d.isDarkMode ? 0.35 : 0.22;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, Math.PI, endA);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(cx, cy, radius, Math.PI, endA);
        ctx.strokeStyle = arcGrad;
        ctx.lineWidth = 10;
        ctx.stroke();

        // Luminous leading bead at arc tip
        const tx = cx + Math.cos(endA) * radius;
        const ty = cy + Math.sin(endA) * radius;
        const pulse = d.sqiGated ? 0 : Math.sin(elapsed * 3.2) * 1.1;
        ctx.fillStyle = hexToRgba(d.accentColor, 0.3);
        ctx.beginPath();
        ctx.arc(tx, ty, 6.2 + pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = p.tipCore;
        ctx.beginPath();
        ctx.arc(tx, ty, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const drawNotch = (val: number, stroke: string, lineW: number, len: number) => {
      const a = angleOf(val);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineW;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (radius - len), cy + Math.sin(a) * (radius - len));
      ctx.lineTo(cx + Math.cos(a) * (radius + len), cy + Math.sin(a) * (radius + len));
      ctx.stroke();
    };
    drawNotch(d.reserveGate, p.gateStroke, 2, 8);
    if (d.baselineAnchor !== null) {
      drawNotch(d.baselineAnchor, p.anchor, 2.5, 10);
    }

    // Scale labels
    ctx.lineCap = 'butt';
    ctx.fillStyle = p.textDim;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0', cx - radius, cy + 13);
    ctx.fillText('100', cx + radius, cy + 13);

    // Center value readout
    ctx.fillStyle = p.textStrong;
    ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    const centerText = d.isOffline
      ? '--'
      : d.calibrating
        ? `${Math.round(d.warmupPct)}%`
        : `${Math.round(d.cap)}`;
    // The arc glides; the number says where it is going instead of counting through every step
    ctx.fillText(calm('center', centerText), cx, cy - 16);

    ctx.fillStyle = d.isOffline ? p.textDim : d.accentColor;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const subCaption = d.isOffline
      ? d.offlineCaption
      : d.sqiGated
        ? d.sqiCaption
        : d.calibrating
          ? d.warmupCaption
          : d.caption;
    ctx.fillText(subCaption, cx, cy + 1);

    // ─── Bottom Zone: 5-Minute Reserve Monotone Spline Trace ───
    const top = gaugeBottom + 16;
    const bottom = height - 10;
    const left = 12;
    const right = width - 12;
    const plotW = right - left;
    const plotH = bottom - top;
    if (plotH < 20 || plotW < 40) return;
    const yOf = (val: number) => bottom - (clamp(val, 0, 100) / 100) * plotH;

    // Frame & horizontal guide lines
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(left, top, plotW, plotH);
    for (const g of [25, 50, 75]) {
      const gy = yOf(g);
      ctx.beginPath();
      ctx.moveTo(left, gy);
      ctx.lineTo(right, gy);
      ctx.stroke();
    }

    // Baseline corridor shading (+/- 1 SD)
    if (
      displayBandMeanRef.current !== null &&
      displayBandSdRef.current !== null &&
      !d.calibrating
    ) {
      const yHi = yOf(displayBandMeanRef.current + displayBandSdRef.current);
      const yLo = yOf(displayBandMeanRef.current - displayBandSdRef.current);
      ctx.fillStyle = p.bandFill;
      ctx.fillRect(left + 1, yHi, plotW - 2, Math.max(1, yLo - yHi));
    }

    // Dashed Gate threshold line
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = p.gateDash;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, yOf(d.reserveGate));
    ctx.lineTo(right, yOf(d.reserveGate));
    ctx.stroke();

    // Dashed Anchor line
    if (d.baselineAnchor !== null) {
      ctx.strokeStyle = hexToRgba(p.anchor, 0.55);
      ctx.beginPath();
      ctx.moveTo(left, yOf(d.baselineAnchor));
      ctx.lineTo(right, yOf(d.baselineAnchor));
      ctx.stroke();
    }
    ctx.restore();

    // Cached display-smoothed spline curve
    const trace = smoothedHistoryRef.current;
    const n = trace.length;
    if (n >= 2 && !d.isOffline) {
      const xs = traceXsRef.current;
      const ys = traceYsRef.current;
      const stepX = plotW / (NEURO_HISTORY_LEN - 1);
      const x0 = right - (n - 1) * stepX;

      for (let i = 0; i < n; i++) {
        xs[i] = x0 + i * stepX;
        ys[i] = yOf(trace[i]);
      }

      // Soft vertical area fill under spline
      const fillGrad = ctx.createLinearGradient(0, top, 0, bottom);
      fillGrad.addColorStop(0, hexToRgba(d.accentColor, d.isDarkMode ? 0.24 : 0.16));
      fillGrad.addColorStop(1, hexToRgba(d.accentColor, 0.01));
      ctx.beginPath();
      ctx.moveTo(xs[0], bottom);
      traceMonotoneSpline(ctx, xs, ys, n, true);
      ctx.lineTo(xs[n - 1], bottom);
      ctx.closePath();
      ctx.fillStyle = fillGrad;
      ctx.fill();

      // Crisp spline stroke
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.strokeStyle = d.accentColor;
      ctx.lineWidth = 1.9;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Live head bead at right edge
      const headX = xs[n - 1];
      const headY = ys[n - 1];
      const tipPulse = d.sqiGated ? 0 : Math.sin(elapsed * 3.2) * 0.9;
      ctx.fillStyle = hexToRgba(d.accentColor, 0.28);
      ctx.beginPath();
      ctx.arc(headX, headY, 4.8 + tipPulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = d.accentColor;
      ctx.beginPath();
      ctx.arc(headX, headY, 2.3, 0, Math.PI * 2);
      ctx.fill();

      // Interactive Hover Crosshair Probe
      const hoverRel = traceHoverRelRef.current;
      if (hoverRel !== null) {
        const hit = sampleTraceHover(trace, hoverRel, NEURO_HISTORY_LEN);
        if (hit) {
          const startRel = 1 - (n - 1) / (NEURO_HISTORY_LEN - 1);
          const clampedRel = clamp(hoverRel, startRel, 1);
          const hx = left + clampedRel * plotW;
          const hy = yOf(hit.value);
          ctx.save();
          ctx.setLineDash([2, 2]);
          ctx.strokeStyle = p.textDim;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, top);
          ctx.lineTo(hx, bottom);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = d.accentColor;
          ctx.beginPath();
          ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
          ctx.fill();

          const probeLabel = `${fmtSecAgo(hit.secAgo)} | ${Math.round(hit.value)}/100`;
          ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tw = ctx.measureText(probeLabel).width + 12;
          const bx = clamp(hx + 8, left + 2, right - tw - 2);
          const by = top + 3;
          ctx.fillStyle = p.probeBg;
          ctx.strokeStyle = p.probeBorder;
          ctx.fillRect(bx, by, tw, 17);
          ctx.strokeRect(bx, by, tw, 17);
          ctx.fillStyle = p.textStrong;
          ctx.textAlign = 'left';
          ctx.fillText(probeLabel, bx + 6, by + 12);
          ctx.restore();
        }
      }
    } else {
      ctx.fillStyle = p.textDim;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      fillWrappedCentered(
        ctx,
        d.isOffline
          ? d.plain
            ? 'Connect heart strap or Demo mode to plot 5-min battery history'
            : 'Offline - connect sensor or Demo mode for 5-min reserve trace'
          : d.plain
            ? 'Building 5-minute battery trace...'
            : 'Acquiring 15 s calibration before plotting 5-min reserve trace...',
        left + plotW / 2,
        top + plotH / 2 + 3,
        plotW - 16
      );
    }

    // Time axis labels
    ctx.fillStyle = p.textDim;
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(d.plain ? '5 min ago' : '-5 min', left + 4, top + 11);
    ctx.textAlign = 'right';
    ctx.fillText('now', right - 4, top + 11);
    ctx.textAlign = 'left';
  }, []);

  // ─── Dual-Lens Coaching Copy ────────────────────────────────────────────
  let coachingCue: string;
  if (testPhase === 'rest') {
    coachingCue =
      lens === 'INTUITIVE'
        ? 'Brain test, part 1: sit still and breathe easily while we measure your starting reserve.'
        : 'Load test, epoch 1 (Rest): sit still and breathe naturally while measuring resting vagal reserve.';
  } else if (testPhase === 'task') {
    coachingCue =
      taskMode === 'STROOP'
        ? 'Load test, epoch 2 (Stroop): tap the INK COLOR of each word as fast and accurately as possible, ignoring the written word.'
        : 'Load test, epoch 2 (Mental Math): select the exact subtraction answer as quickly and accurately as possible.';
  } else if (testPhase === 'recovery') {
    coachingCue =
      lens === 'INTUITIVE'
        ? 'Brain test, part 3: stop the drill and take slow, easy out-breaths while we time how fast your battery rebounds.'
        : 'Load test, epoch 3 (Recovery): cease cognitive load and use slow exhales while timing T1/2 vagal rebound.';
  } else if (isOffline) {
    coachingCue =
      lens === 'INTUITIVE'
        ? 'Sensor disconnected. Connect your heart strap (or enable Demo mode) to track your brain battery.'
        : 'Sensor offline - connect a BLE heart rate strap (or enable Simulator) to compute neuro-cardiac capacitance.';
  } else if (quality.sqiGated) {
    coachingCue =
      lens === 'INTUITIVE'
        ? 'Signal noise detected - adjust your chest strap and stay still briefly. Baseline updates and tests pause until beats settle.'
        : 'SQI gate active (>20% beat artifacts or rejected epoch) - personal baseline updates and load-test recording paused until clean NN intervals return.';
  } else if (quality.isStale) {
    coachingCue =
      lens === 'INTUITIVE'
        ? 'Heartbeat stream paused for a moment. Holding your last battery level until fresh beats arrive.'
        : 'Telemetry stream stalled (>10 s without fresh beat update) - holding reserve and pausing baseline updates.';
  } else if (calibrating) {
    coachingCue =
      lens === 'INTUITIVE'
        ? `Getting ready - sit still for ${quality.warmupRemainingSec} more seconds while your heart rhythm settles.`
        : `Calibrating (${quality.warmupRemainingSec} s remaining) - collecting clean beat-to-beat intervals before computing capacitance.`;
  } else if (deltaCap !== null) {
    const verb =
      deltaCap >= 5 ? 'expanding above' : deltaCap <= -5 ? 'drawing down below' : 'holding near';
    coachingCue =
      lens === 'INTUITIVE'
        ? `You are ${deltaCap >= 0 ? '+' : ''}${deltaCap} vs your saved mark of ${Math.round(baselineAnchor!)}. Your reserve is ${deltaCap >= 5 ? 'growing' : deltaCap <= -5 ? 'being used up' : 'holding steady'}.`
        : `Reserve delta ${deltaCap >= 0 ? '+' : ''}${deltaCap} vs ${Math.round(baselineAnchor!)} anchor: vagal capacitance ${verb} the reference mark.`;
  } else if (tier === 'HIGH') {
    coachingCue =
      lens === 'INTUITIVE'
        ? `Battery ${Math.round(cap)}, above your low line of ${reserveGate}. Plenty left for focused work.`
        : `Index ${Math.round(cap)} >= gate ${reserveGate} (ln RMSSD z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}): preserved prefrontal-vagal headroom.`;
  } else {
    coachingCue =
      lens === 'INTUITIVE'
        ? `Battery ${Math.round(cap)}, below your low line of ${reserveGate}. Two minutes of slow breathing (${personalRfBpm.toFixed(1)}/min) helps top it back up.`
        : `Index ${Math.round(cap)} < gate ${reserveGate} (ln RMSSD z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}): vagal withdrawal under load. Engage the unified Breath Pacer (${personalRfBpm.toFixed(1)}/min) for 2 min.`;
  }

  const startTest = () => {
    setTestNotice(null);
    testRef.current = { rest: [], task: [], recovery: [], sqiInterruptedTicks: 0, totalTicks: 0 };
    phaseElapsedRef.current = 0;
    setPhaseElapsed(0);
    setDrillStats({ correct: 0, total: 0, streak: 0, rtSumMs: 0, lastOk: null });
    setTestPhase('rest');
  };

  const cancelTest = () => {
    phaseElapsedRef.current = 0;
    setTestPhase('idle');
    setPhaseElapsed(0);
  };

  const phaseLabel = {
    idle: '',
    rest: 'Rest',
    task: taskMode === 'STROOP' ? 'Stroop Color-Word' : 'Mental Math',
    recovery: 'Recovery'
  }[testPhase];
  const phaseDur = testPhase === 'idle' ? 1 : NEURO_PHASE_DURATIONS[testPhase];
  const phaseRemaining = Math.max(0, phaseDur - phaseElapsed);

  const baselineTag =
    baselineSource === 'BLENDED'
      ? 'Personal + session baseline'
      : baselineSource === 'PERSISTED'
        ? 'Personal HW baseline'
        : baselineSource === 'SESSION'
          ? isSimulating
            ? 'Demo session baseline'
            : 'Session baseline'
          : `Building baseline (${Math.min(lnSampleCount, NEURO_BASELINE_MIN)}/${NEURO_BASELINE_MIN} s)`;

  const isIntuitive = lens === 'INTUITIVE';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={copy.title}
      subtitle={`${copy.subtitleBase} · ${loadLabel}`}
      icon={<Brain className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label={copy.header}
          value={
            isOffline
              ? '--'
              : calibrating
                ? `${quality.warmupPct}`
                : Math.round(cap)
          }
          unit={isOffline ? '' : calibrating ? '% cal' : '/100'}
          accentColor={accentColor}
        />
      }
      audioOverride={{
        active: audioActive,
        onToggle: handleAudioToggle,
        onStop: () => neuroCapacitanceAudio.stop(),
        onPreempt: () => neuroCapacitanceAudio.stop(),
        profileLabel: isIntuitive
          ? 'Brain Battery Calm Drone (152 Hz)'
          : 'Neuro-Capacitance Harmonic Drone (152 Hz)',
        tuningSummary: isOffline
          ? 'Standby'
          : calibrating
            ? `Warmup ${quality.warmupPct}%`
            : isIntuitive
              ? `${Math.round(cap)}/100`
              : `${Math.round(cap)}/100 · Gate ${reserveGate}`
      }}
      coachingCue={isIntuitive ? undefined : coachingCue}
      coachingPrefix={isIntuitive ? undefined : copy.prefix}
      coachingAccentColor={accentColor}
      haloAccentHex={accentColor}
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
    >
      {isIntuitive ? (
        <NeuroIntuitiveBento
          cap={cap}
          tier={tier}
          trendDir={trendDir}
          trendPerMin={trendPerMin}
          reserveGate={reserveGate}
          baselineAnchor={baselineAnchor}
          baselineBand={baselineBand}
          calibrating={calibrating}
          isOffline={isOffline}
          quality={quality}
          accentColor={accentColor}
          motionFactor={motionFactor}
          slowRsaActive={slowRsaActive}
          personalRfBpm={personalRfBpm}
          linkedPacerRunning={linkedPacerRunning}
          canDrivePacer={canDrivePacer}
          isRealHardware={isRealHardware}
          flowCoherence={diagnostics?.cognitive?.flowCoherence}
          cognitiveState={diagnostics?.cognitive?.state}
          testPhase={testPhase}
          taskMode={taskMode}
          phaseElapsed={phaseElapsed}
          phaseDur={phaseDur}
          phaseRemaining={phaseRemaining}
          drillPrompt={drillPrompt}
          drillStats={drillStats}
          lastTest={lastTest}
          displayTests={displayTests}
          testNotice={testNotice}
          audioActive={audioActive}
          audioNotice={audioNotice}
          isDarkMode={isDarkMode}
          isHidden={isMinimized}
          isPowered={isPowered}
          smoothedHistoryRef={smoothedHistoryRef}
          traceXsRef={traceXsRef}
          traceYsRef={traceYsRef}
          traceHoverRelRef={traceHoverRelRef}
          displayCapRef={displayCapRef}
          displayWarmupRef={displayWarmupRef}
          displayBandMeanRef={displayBandMeanRef}
          displayBandSdRef={displayBandSdRef}
          onSelectTaskMode={setTaskMode}
          onToggleAnchor={() =>
            updateAnchor(baselineAnchor !== null ? null : Math.round(cap), quality.sqiGated)
          }
          onTogglePacer={handleToggleRechargePacer}
          onToggleAudio={handleAudioToggle}
          onStartTest={startTest}
          onCancelTest={cancelTest}
          onAnswerDrill={answerDrill}
          onDismissTestNotice={() => setTestNotice(null)}
          onDismissAudioNotice={() => setAudioNotice(null)}
        />
      ) : (
        <NeuroEmpiricalBento
          cap={cap}
          reserveGate={reserveGate}
          baselineAnchor={baselineAnchor}
          calibrating={calibrating}
          isOffline={isOffline}
          isSimulating={isSimulating}
          isConnected={isConnected}
          isRealHardware={isRealHardware}
          quality={quality}
          validCount={validCount}
          accentColor={accentColor}
          loadLabel={loadLabel}
          stateWord={stateWord}
          trendLabel={trendLabel}
          trendPerMin={trendPerMin}
          deltaCap={deltaCap}
          motionFactor={motionFactor}
          slowRsaActive={slowRsaActive}
          postureFactor={postureFactor}
          effectiveRespBpm={effectiveRespBpm}
          liveRmssd={liveRmssd}
          liveRsaShare={liveRsaShare}
          zScore={zScore}
          baselineTag={baselineTag}
          personalRfBpm={personalRfBpm}
          linkedPacerRunning={linkedPacerRunning}
          canDrivePacer={canDrivePacer}
          taskMode={taskMode}
          testPhase={testPhase}
          phaseLabel={phaseLabel}
          phaseElapsed={phaseElapsed}
          phaseDur={phaseDur}
          phaseRemaining={phaseRemaining}
          drillPrompt={drillPrompt}
          drillStats={drillStats}
          lastTest={lastTest}
          displayTests={displayTests}
          testNotice={testNotice}
          audioNotice={audioNotice}
          compositeProvenance={compositeProvenance}
          directProvenance={directProvenance}
          isDarkMode={isDarkMode}
          isHidden={isMinimized}
          isPowered={isPowered}
          onUpdateGate={updateGate}
          onSelectTaskMode={setTaskMode}
          onTogglePacer={handleToggleRechargePacer}
          onToggleAnchor={() =>
            updateAnchor(baselineAnchor !== null ? null : Math.round(cap), quality.sqiGated)
          }
          onStartTest={startTest}
          onCancelTest={cancelTest}
          onAnswerDrill={answerDrill}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onDismissTestNotice={() => setTestNotice(null)}
          onDraw={handleDraw}
          onCanvasPointerMove={handleCanvasPointerMove}
          onCanvasPointerLeave={handleCanvasPointerLeave}
        />
      )}
    </ModuleWrapper>
  );
};
