import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FlaskConical,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Save,
  Square,
  Trophy,
  Wind,
  X
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout, useLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  getPersonalResonanceProfile,
  subscribePersonalResonanceProfile
} from '../../services/resonanceProfileStore';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { vagalDynamicsAudio } from '../../services/vagal_dynamicsAudio';
import {
  BreathConfigInput,
  LinkedPacerState,
  PacerStateInput,
  VAGAL_WARMUP_BEATS,
  countNewBeats,
  evaluateVagalGate,
  resolveBreathRateSource,
  resolveLinkedPacerState
} from '../../services/vagal_dynamicsDsp';
import {
  PRSA_HALF_WINDOW,
  PRSA_PROVISIONAL_ANCHORS,
  PRSA_SETTLED_ANCHORS,
  RSA_MIN_CYCLES_FOR_SLOPE,
  cleanBeats,
  computeCoherence,
  computeLiveBrakeState,
  computePrsa,
  computeRmssd,
  computeRsa
} from './vagalDynamicsAnalytics';
import {
  DRILL_CONFIGS,
  DRILL_ORDER,
  DrillId,
  FloatingCallout,
  GameMode,
  PersonalBestsMap,
  alignPacerForCountdown,
  consumeBreathZoneLockPct,
  createWaveSurferAnimState,
  drawWaveSurferCanvas,
  loadPersonalBests,
  resetWaveSurferAnimState,
  savePersonalBests,
  scoreBreathCatch
} from './vagal/waveSurferEngine';
import { VagalIntuitiveBento } from './vagal/VagalIntuitiveBento';
import type { BerntsonAutonomicMetrics } from '../../types';

interface VagalDynamicsModuleProps {
  id: string;
  index: number;
  /** Beat-to-beat RR intervals (ms). */
  rrHistory: number[];
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  /** Optional explicit beat-to-beat RR intervals (ms); preferred over rrHistory when provided. */
  rrIntervals?: number[];
  /** Timestamp of the most recent heartbeat packet for exact 60 FPS beat-arrival syncing. */
  lastBeatTime?: number;
  resonantFreq?: number;
  rmssd: number;
  rmssd30s?: number;
  isSimulating?: boolean;
  /** Optional hardware connection flag; localStorage persistence is blocked when false or simulating. */
  isConnected?: boolean;
  /** Optional SQI epoch-rejection flag from sanitizer (>20% invalid beats / contact loss). */
  epochRejected?: boolean;
  /** Optional beat artifact fraction (0..1); >0.20 triggers SQI protection banner & pauses streaks/PRs. */
  artifactRate?: number;
  /** Optional Polar H10 chest accelerometer mechanical respiration rate (breaths/min). */
  chestRespBpm?: number;
  /** Optional Polar H10 accelerometer active flag. */
  isAccActive?: boolean;
  /** Optional unified Breath Pacer state & controls (never spawns a duplicate internal pacer). */
  pacerState?: PacerStateInput;
  breathConfig?: BreathConfigInput;
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
  brake: { dc: number; ac?: number };
  prsaCurve?: number[];
  /** Engine "vagal index" = RMSSD / mean RR * 100 (%). */
  vagalEfficiency: number;
  /** Optional engine coherence / syntropy scores (0-100) used when saving to Coherence Memory. */
  coherenceScore?: number;
  syntropyIndex?: number;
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

interface RoundSummary {
  drillId: DrillId;
  drillLabel: string;
  durationSec: number;
  approxBeats: number;
  score: number;
  isNewBest: boolean;
  demoUnsaved: boolean;
  catches: number;
  bestStreak: number;
  maxDropBpm: number;
  meanDropBpm: number;
  meanZoneLockPct: number | null;
  meanRmssd: number;
  meanDc: number | null;
  meanAc: number | null;
  meanRsaMs: number;
  meanBreathRate: number;
  meanSmoothness: number;
  meanCoherence: number;
  meanHr: number;
  timestamp: string;
}

interface RoundSample {
  rmssd: number;
  dc: number;
  ac: number;
  rsaMs: number;
  dropBpm: number;
  breathRate: number;
  smoothness: number;
  coherence: number;
  hr: number;
}

interface CatchFeedback {
  kind: 'DEEP' | 'CATCH' | 'MISS_DROP' | 'MISS_JITTER' | 'OFF_ZONE';
  dropBpm: number;
  targetDropBpm: number;
  smoothnessPct: number;
  zoneLockPct: number | null;
  inZoneBonus: boolean;
  atMs: number;
}

const DURATION_OPTIONS = [
  { sec: 60, label: '1m' },
  { sec: 120, label: '2m' },
  { sec: 300, label: '5m' }
] as const;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

const formatSignedDelta = (delta: number, digits = 0, suffix = '') => {
  if (!Number.isFinite(delta) || Math.abs(delta) < Math.pow(10, -digits) * 0.5) return null;
  const sign = delta > 0 ? '+' : '-';
  return `${sign}${Math.abs(delta).toFixed(digits)}${suffix}`;
};

const getTierColors = (isDarkMode: boolean) =>
  isDarkMode
    ? ({
        STRONG: '#2dd4bf',
        CATCHING: '#38bdf8',
        WARMING: '#94a3b8',
        LIGHT: '#d9b26a'
      } as const)
    : ({
        STRONG: '#0f766e',
        CATCHING: '#0369a1',
        WARMING: '#64748b',
        LIGHT: '#b45309'
      } as const);

export const VagalDynamicsModule: React.FC<VagalDynamicsModuleProps> = ({
  id,
  index,
  rrHistory,
  bivariateAutonomic,
  rrIntervals,
  lastBeatTime = 0,
  resonantFreq = 6.0,
  rmssd,
  rmssd30s,
  isSimulating = false,
  isConnected,
  epochRejected = false,
  artifactRate = 0,
  chestRespBpm,
  isAccActive = false,
  pacerState,
  breathConfig,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  brake,
  prsaCurve = [],
  vagalEfficiency,
  coherenceScore,
  syntropyIndex,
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
  const { isIntuitive, t } = useLens();
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  // ---- Shared Personal Resonance Profile sync ----
  const [profileRateBpm, setProfileRateBpm] = useState<number | null>(
    () => getPersonalResonanceProfile()?.rateBpm ?? null
  );
  useEffect(() => {
    return subscribePersonalResonanceProfile(next => {
      setProfileRateBpm(next ? next.rateBpm : null);
    });
  }, []);

  // ---- Unified Breath Pacer state refs (read at 60 FPS without React re-render churn) ----
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const breathConfigRef = useRef(breathConfig);
  breathConfigRef.current = breathConfig;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;
  const onSetPacerRateRef = useRef(onSetPacerRate);
  onSetPacerRateRef.current = onSetPacerRate;
  const onStopPacerRef = useRef(onStopPacer);
  onStopPacerRef.current = onStopPacer;

  const [bridgeRunning, setBridgeRunning] = useState<boolean>(() =>
    Boolean(breathSessionBridge.getSnapshot()?.isRunning)
  );
  const [bridgeRateBpm, setBridgeRateBpm] = useState<number>(() => {
    const r = breathSessionBridge.getSnapshot()?.rateBpm;
    return typeof r === 'number' && Number.isFinite(r) ? r : 0;
  });

  useEffect(() => {
    return breathSessionBridge.subscribe(snap => {
      const running = Boolean(snap?.isRunning);
      setBridgeRunning(prev => (prev === running ? prev : running));
      const r = typeof snap?.rateBpm === 'number' && Number.isFinite(snap.rateBpm) ? snap.rateBpm : 0;
      setBridgeRateBpm(prev => (Math.abs(prev - r) < 0.05 ? prev : r));
    });
  }, []);

  // ---- Wave Surfer Game State Machine ----
  const [drillId, setDrillId] = useState<DrillId>('RESONANCE');
  const [drillDurationSec, setDrillDurationSec] = useState<number>(120);
  const [customCadenceBpm, setCustomCadenceBpm] = useState<number | null>(null);
  const [gameMode, setGameMode] = useState<GameMode>('FREE_SURF');
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [remainingSec, setRemainingSec] = useState<number>(120);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [freeStreak, setFreeStreak] = useState(0);
  const [bestStreakRun, setBestStreakRun] = useState(0);
  const [combo, setCombo] = useState(1);
  const [catches, setCatches] = useState(0);
  const [maxDropRun, setMaxDropRun] = useState(0);
  const [lastZoneLockPct, setLastZoneLockPct] = useState<number | null>(null);
  const [lastCatchFeedback, setLastCatchFeedback] = useState<CatchFeedback | null>(null);
  const [summary, setSummary] = useState<RoundSummary | null>(null);
  const [prevSummary, setPrevSummary] = useState<RoundSummary | null>(null);
  const [savedToMemory, setSavedToMemory] = useState(false);
  const [bests, setBests] = useState<PersonalBestsMap>(() => loadPersonalBests());
  const [labOpen, setLabOpen] = useState(false);
  const [baselineRmssd, setBaselineRmssd] = useState<number | null>(null);

  // ---- Strictly Opt-In Native Audio (OFF on mount, Arbiter-governed, mute-hygienic) ----
  const [chimesOn, setChimesOn] = useState(false);
  const [isDroneOn, setIsDroneOn] = useState<boolean>(() => vagalDynamicsAudio.isDroneActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4000);
  }, []);

  useEffect(() => vagalDynamicsAudio.subscribeDrone(setIsDroneOn), []);

  useEffect(() => {
    return audioArbiter.subscribeMute(muted => {
      if (muted) {
        setChimesOn(false);
        setIsDroneOn(false);
      }
    });
  }, []);

  // Pause & suspend audio cleanly whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      vagalDynamicsAudio.stopDrone();
    } else if (isHidden) {
      vagalDynamicsAudio.onUnmount();
    }
    return () => {
      vagalDynamicsAudio.onUnmount();
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    };
  }, [isHidden, isPowered]);

  // Reduced motion preference
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  // ---- Active Drill Config ----
  const activeDrill = DRILL_CONFIGS[drillId];
  const defaultDrillCadence = useMemo(() => {
    if (drillId === 'RESONANCE') {
      if (profileRateBpm !== null && profileRateBpm >= 4 && profileRateBpm <= 8) {
        return Math.round(profileRateBpm * 2) / 2;
      }
      if (resonantFreq >= 4 && resonantFreq <= 8) {
        return Math.round(resonantFreq * 2) / 2;
      }
    }
    return activeDrill.defaultCadenceBpm;
  }, [drillId, profileRateBpm, resonantFreq, activeDrill.defaultCadenceBpm]);
  const targetCadenceBpm = customCadenceBpm ?? defaultDrillCadence;

  const targetCadenceRef = useRef(targetCadenceBpm);
  targetCadenceRef.current = targetCadenceBpm;
  const activeDrillRef = useRef(activeDrill);
  activeDrillRef.current = activeDrill;

  const readLinkedPacer = useCallback((): LinkedPacerState | null => {
    return resolveLinkedPacerState({
      bridgeSnap: breathSessionBridge.getSnapshot(),
      isPacerRunning: isPacerRunningRef.current,
      pacerState: pacerStateRef.current,
      breathConfig: breathConfigRef.current,
      fallbackCadenceBpm: targetCadenceRef.current,
      fallbackInhaleRatio: activeDrillRef.current.inhaleRatio
    });
  }, []);

  const pacerOwnedByDrillRef = useRef(false);

  const driveLinkedPacer = useCallback((rateBpm: number, startIfStopped: boolean, inhaleRatio: number): boolean => {
    const clampedRate = Math.max(3.5, Math.min(12, rateBpm));
    if (onSetPacerRateRef.current) {
      onSetPacerRateRef.current(clampedRate, startIfStopped, inhaleRatio);
      return true;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.onSetRateBpm) {
      snap.onSetRateBpm(clampedRate, startIfStopped, inhaleRatio);
      return true;
    }
    return false;
  }, []);

  const stopLinkedPacer = useCallback(() => {
    if (onStopPacerRef.current) {
      onStopPacerRef.current();
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap && snap.isRunning && snap.onToggleRun) {
      snap.onToggleRun();
    }
  }, []);

  // Never leave a drill-launched Breath Pacer orphaned on power-off or unmount
  useEffect(() => {
    if (!isPowered && pacerOwnedByDrillRef.current) {
      pacerOwnedByDrillRef.current = false;
      stopLinkedPacer();
    }
  }, [isPowered, stopLinkedPacer]);

  useEffect(() => {
    return () => {
      if (pacerOwnedByDrillRef.current) {
        pacerOwnedByDrillRef.current = false;
        stopLinkedPacer();
      }
    };
  }, [stopLinkedPacer]);

  const isLinkedPacerActive = Boolean(isPacerRunning || bridgeRunning);

  // ---- Live Hardware / SQI / Freshness Refs ----
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const gameModeRef = useRef<GameMode>(gameMode);
  gameModeRef.current = gameMode;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;

  const sourceRr = rrIntervals && rrIntervals.length ? rrIntervals : rrHistory;
  const beats = useMemo(() => cleanBeats(sourceRr || [], 300), [sourceRr]);

  // StrictMode-safe monotonic beat counter + freshness wall-clock tracker (mutates refs ONLY in useEffect)
  const prevBeatsRef = useRef<number[]>([]);
  const totalBeatsSeenRef = useRef<number>(0);
  const drillBeatsRef = useRef<number[]>([]);
  const lastBeatWallMsRef = useRef<number>(0);
  const [totalBeatsSeen, setTotalBeatsSeen] = useState<number>(0);
  const [elapsedSinceLastBeatMs, setElapsedSinceLastBeatMs] = useState<number>(0);

  // Hero & PRSA animation states (hoisted so empty-buffer reset clears all stale caches)
  const surferAnimRef = useRef(createWaveSurferAnimState());
  const prsaFluidRef = useRef({
    dc: new SpectrumFluid({ omega: 4.8 }),
    ac: new SpectrumFluid({ omega: 4.8 }),
    minC: NaN,
    maxC: NaN,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    grid: new Float32Array(0)
  });
  const calloutsRef = useRef<FloatingCallout[]>([]);
  const lastTroughSigRef = useRef<string>('');
  const lastCatchTimeRef = useRef<number>(0);
  const zoneLockSamplesRef = useRef<number[]>([]);

  const gate = useMemo(
    () =>
      evaluateVagalGate({
        beatCount: beats.length,
        isSimulating,
        isConnected,
        epochRejected,
        artifactRate,
        elapsedSinceLastBeatMs
      }),
    [beats.length, isSimulating, isConnected, epochRejected, artifactRate, elapsedSinceLastBeatMs]
  );

  const gateRef = useRef(gate);
  gateRef.current = gate;

  // Deterministic beat-arrival tracking + empty-buffer full cache reset
  useEffect(() => {
    if (beats.length === 0) {
      prevBeatsRef.current = [];
      totalBeatsSeenRef.current = 0;
      drillBeatsRef.current = [];
      lastBeatWallMsRef.current = 0;
      lastTroughSigRef.current = '';
      lastCatchTimeRef.current = 0;
      zoneLockSamplesRef.current = [];
      calloutsRef.current = [];
      resetWaveSurferAnimState(surferAnimRef.current);
      prsaFluidRef.current.dc.reset();
      prsaFluidRef.current.ac.reset();
      prsaFluidRef.current.minC = NaN;
      prsaFluidRef.current.maxC = NaN;
      setTotalBeatsSeen(0);
      setElapsedSinceLastBeatMs(0);
      setBaselineRmssd(null);
      setLastZoneLockPct(null);
      setLastCatchFeedback(null);
      setFreeStreak(0);
      return;
    }

    const delta = countNewBeats(prevBeatsRef.current, beats);
    prevBeatsRef.current = beats;
    if (delta > 0) {
      totalBeatsSeenRef.current += delta;
      lastBeatWallMsRef.current = performance.now();
      setTotalBeatsSeen(totalBeatsSeenRef.current);
      setElapsedSinceLastBeatMs(0);
      if (gameModeRef.current === 'PLAYING' && !gateRef.current.signalNoisy) {
        const arrived = beats.slice(-Math.min(delta, 12));
        for (let i = 0; i < arrived.length; i++) drillBeatsRef.current.push(arrived[i]);
      }
    }
  }, [beats]);

  // Also clear volatile baselines/caches when toggling between hardware and simulator
  useEffect(() => {
    setBaselineRmssd(null);
    setLastZoneLockPct(null);
    setLastCatchFeedback(null);
    setFreeStreak(0);
    lastTroughSigRef.current = '';
    calloutsRef.current = [];
  }, [isSimulating]);

  useEffect(() => {
    if (gate.signalNoisy) setFreeStreak(0);
  }, [gate.signalNoisy]);

  // Lightweight 1 Hz freshness watchdog (paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const iv = window.setInterval(() => {
      if (lastBeatWallMsRef.current > 0) {
        setElapsedSinceLastBeatMs(Math.max(0, performance.now() - lastBeatWallMsRef.current));
      }
    }, 1000);
    return () => window.clearInterval(iv);
  }, [isHidden, isPowered]);

  // ---- Analytics on True Beat-to-Beat RR (cached outside 60 FPS canvas loop) ----
  const rsa = useMemo(() => computeRsa(beats), [beats]);
  const linkedPacerUi = useMemo(
    () =>
      resolveLinkedPacerState({
        bridgeSnap: breathSessionBridge.getSnapshot(),
        isPacerRunning,
        pacerState,
        breathConfig,
        fallbackCadenceBpm: targetCadenceBpm,
        fallbackInhaleRatio: activeDrill.inhaleRatio
      }),
    [isPacerRunning, bridgeRunning, bridgeRateBpm, pacerState?.phase, breathConfig, targetCadenceBpm, activeDrill.inhaleRatio]
  );

  const breathRateMeta = useMemo(
    () =>
      resolveBreathRateSource({
        linkedPacer: linkedPacerUi,
        chestRespBpm,
        isAccActive,
        rsaBreathRateBpm: rsa.breathRateBpm
      }),
    [linkedPacerUi, chestRespBpm, isAccActive, rsa.breathRateBpm]
  );

  const isPacedBreathing =
    (breathRateMeta.breathRateBpm > 0 && breathRateMeta.breathRateBpm < 9.0) ||
    (isLinkedPacerActive && targetCadenceBpm < 9.0);
  const prsa = useMemo(() => computePrsa(beats, isPacedBreathing), [beats, isPacedBreathing]);
  // Skip expensive fallback DFT when App already supplies coherenceScore
  const fallbackCoherence = useMemo(
    () => (typeof coherenceScore === 'number' && Number.isFinite(coherenceScore) ? null : computeCoherence(beats)),
    [beats, coherenceScore]
  );
  const localRmssd = useMemo(() => computeRmssd(beats.slice(-60)), [beats]);
  const liveBrake = useMemo(
    () => computeLiveBrakeState(beats, rsa, targetCadenceBpm, totalBeatsSeen),
    [beats, rsa, targetCadenceBpm, totalBeatsSeen]
  );

  // Feed live vagal brake dynamics to opt-in tonic drone when active
  useEffect(() => {
    if (!isDroneOn || isHidden || !isPowered) return;
    const brakePower = gate.canScoreCatch ? liveBrake.brakeIntensity : 0;
    const smoothVal = gate.hasFreshSignal ? liveBrake.smoothnessPct : 50;
    vagalDynamicsAudio.updateDrone(brakePower, smoothVal);
  }, [isDroneOn, isHidden, isPowered, gate.canScoreCatch, gate.hasFreshSignal, liveBrake.brakeIntensity, liveBrake.smoothnessPct]);

  // Never show stale engine fallback values when buffer is empty or signal is stalled
  const liveRmssd = !gate.hasFreshSignal
    ? 0
    : beats.length >= 12 && localRmssd > 0
      ? localRmssd
      : rmssd30s && rmssd30s > 0
        ? rmssd30s
        : rmssd;
  const dc = !gate.hasFreshSignal ? 0 : prsa ? prsa.dc : brake?.dc || 0;
  const ac = !gate.hasFreshSignal ? 0 : prsa ? prsa.ac : -(brake?.ac ?? 0);
  const anchors = prsa?.dcAnchors ?? 0;
  const prsaStage = prsa?.stage ?? 'CALIBRATING';
  const prsaReady = gate.hasFreshSignal && prsaStage !== 'CALIBRATING';
  const hrNow = gate.hasFreshSignal ? liveBrake.currentHr : 0;
  const liveCoherence =
    typeof coherenceScore === 'number' && Number.isFinite(coherenceScore)
      ? coherenceScore
      : fallbackCoherence?.coherencePct ?? 0;

  // Capture quiet starting RMSSD baseline once warmup beats arrive on clean SQI
  useEffect(() => {
    if (baselineRmssd === null && beats.length >= VAGAL_WARMUP_BEATS && liveRmssd > 4 && gate.canScoreCatch) {
      setBaselineRmssd(Math.round(liveRmssd));
    } else if (beats.length < 5 && baselineRmssd !== null) {
      setBaselineRmssd(null);
    }
  }, [beats.length, liveRmssd, baselineRmssd, gate.canScoreCatch]);

  const tierColors = useMemo(() => getTierColors(isDarkMode), [isDarkMode]);
  const statusColor = gate.signalNoisy
    ? isDarkMode
      ? '#fbbf24'
      : '#b45309'
    : tierColors[liveBrake.tier];
  const currentBest = bests[drillId];

  // ---- Floating Catch Callouts & Instant Exhale-Trough Catch Detector ----
  const pushCallout = useCallback((text: string, color: string) => {
    const now = performance.now();
    calloutsRef.current = [
      ...calloutsRef.current.filter(c => now - c.createdAt < c.durationMs),
      { text, color, createdAt: now, durationMs: 1750 }
    ];
  }, []);

  const runStatsRef = useRef({
    score: 0,
    streak: 0,
    bestStreak: 0,
    combo: 1,
    catches: 0,
    maxDrop: 0
  });
  runStatsRef.current = {
    score,
    streak,
    bestStreak: bestStreakRun,
    combo,
    catches,
    maxDrop: maxDropRun
  };

  // Detect each newly completed EXHALE TROUGH within 1-2 beats of the bottom (SQI & freshness gated)
  useEffect(() => {
    if (!gate.canScoreCatch) return;
    const trough = liveBrake.latestExhaleTrough;
    if (!trough) return;
    if (trough.signature === lastTroughSigRef.current) return;

    const now = performance.now();
    const minCooldownMs = Math.max(2200, trough.exhaleDurationSec * 750);
    if (lastTroughSigRef.current !== '' && now - lastCatchTimeRef.current < minCooldownMs) {
      return;
    }

    const isFirstSeen = lastTroughSigRef.current === '';
    lastTroughSigRef.current = trough.signature;
    if (isFirstSeen) return;
    lastCatchTimeRef.current = now;

    const linkedNow = readLinkedPacer();
    const hasZoneGuide = linkedNow !== null;
    const rawZoneLockPct = hasZoneGuide ? consumeBreathZoneLockPct(surferAnimRef.current) : null;
    if (rawZoneLockPct !== null) {
      setLastZoneLockPct(rawZoneLockPct);
    }

    const dark = isDarkModeRef.current;
    const colGold = dark ? '#fbbf24' : '#b45309';
    const colTeal = dark ? '#5eead4' : '#0f766e';
    const colMuted = dark ? '#cbd5e1' : '#475569';
    const colMiss = dark ? '#94a3b8' : '#64748b';

    if (gameMode === 'PLAYING') {
      if (rawZoneLockPct !== null) {
        zoneLockSamplesRef.current.push(rawZoneLockPct);
      }
      // Neutral 50% when unguided so users without an active pacer neither get a fake Zone Lock bonus nor an unfair penalty
      const effectiveZonePct = rawZoneLockPct ?? 50;
      const res = scoreBreathCatch({
        dropBpm: trough.dropBpm,
        drill: activeDrill,
        smoothnessPct: liveBrake.smoothnessPct,
        cadenceLockPct: liveBrake.cadenceLockPct,
        zoneLockPct: effectiveZonePct,
        currentStreak: runStatsRef.current.streak
      });

      const feedbackKind: CatchFeedback['kind'] = !res.caught
        ? res.missReason === 'JITTER'
          ? 'MISS_JITTER'
          : 'MISS_DROP'
        : res.missReason === 'OFF_ZONE'
          ? 'OFF_ZONE'
          : res.tier === 'DEEP'
            ? 'DEEP'
            : 'CATCH';

      setLastCatchFeedback({
        kind: feedbackKind,
        dropBpm: trough.dropBpm,
        targetDropBpm: activeDrill.minDropBpm,
        smoothnessPct: liveBrake.smoothnessPct,
        zoneLockPct: rawZoneLockPct,
        inZoneBonus: res.inZoneBonus,
        atMs: Date.now()
      });

      if (res.caught) {
        const nextScore = runStatsRef.current.score + res.points;
        const nextBestStreak = Math.max(runStatsRef.current.bestStreak, res.nextStreak);
        const nextMaxDrop = Math.max(runStatsRef.current.maxDrop, trough.dropBpm);
        setScore(nextScore);
        setStreak(res.nextStreak);
        setBestStreakRun(nextBestStreak);
        setCombo(res.nextCombo);
        setCatches(c => c + 1);
        setMaxDropRun(nextMaxDrop);
        pushCallout(
          res.nextCombo > 1 && res.missReason !== 'OFF_ZONE'
            ? `${res.label} · x${res.nextCombo}`
            : res.label,
          res.missReason === 'OFF_ZONE'
            ? colMuted
            : res.tier === 'DEEP' || res.inZoneBonus
              ? colGold
              : colTeal
        );
        if (chimesOn && !isHidden && isPowered) {
          vagalDynamicsAudio.playCatchChime(res.nextCombo, res.tier === 'DEEP' || res.inZoneBonus);
        }
      } else {
        setStreak(0);
        setCombo(1);
        pushCallout(res.label, colMiss);
      }
    } else if (gameMode === 'FREE_SURF' && trough.dropBpm >= activeDrill.minDropBpm) {
      const inZone = rawZoneLockPct !== null && rawZoneLockPct >= 55;
      const isDeep = trough.dropBpm >= activeDrill.deepDropBpm;
      if (isDeep) {
        setFreeStreak(s => s + 1);
      } else {
        setFreeStreak(0);
      }
      const label = isDeep
        ? `Deep Brake · -${trough.dropBpm.toFixed(0)} bpm${inZone ? ' · Zone Lock' : ''}`
        : `Smooth Drop · -${trough.dropBpm.toFixed(0)} bpm${inZone ? ' · Zone Lock' : ''}`;
      pushCallout(label, isDeep || inZone ? colGold : colTeal);
      setLastCatchFeedback({
        kind: isDeep ? 'DEEP' : 'CATCH',
        dropBpm: trough.dropBpm,
        targetDropBpm: activeDrill.minDropBpm,
        smoothnessPct: liveBrake.smoothnessPct,
        zoneLockPct: rawZoneLockPct,
        inZoneBonus: inZone,
        atMs: Date.now()
      });
      if (chimesOn && !isHidden && isPowered) {
        vagalDynamicsAudio.playCatchChime(isDeep ? 3 : 1, isDeep || inZone);
      }
    } else if (gameMode === 'FREE_SURF') {
      setFreeStreak(0);
    }
  }, [
    gate.canScoreCatch,
    liveBrake.latestExhaleTrough,
    liveBrake.smoothnessPct,
    liveBrake.cadenceLockPct,
    gameMode,
    activeDrill,
    chimesOn,
    isHidden,
    isPowered,
    readLinkedPacer,
    pushCallout
  ]);

  // ---- Drill Timer & Round Telemetry Sampler ----
  const liveSampleRef = useRef<RoundSample>({
    rmssd: 0,
    dc: 0,
    ac: 0,
    rsaMs: 0,
    dropBpm: 0,
    breathRate: 0,
    smoothness: 0,
    coherence: 0,
    hr: 0
  });
  liveSampleRef.current = {
    rmssd: liveRmssd,
    dc,
    ac,
    rsaMs: rsa.amplitudeMs,
    dropBpm: liveBrake.brakeDropBpm,
    breathRate: breathRateMeta.breathRateBpm,
    smoothness: liveBrake.smoothnessPct,
    coherence: liveCoherence,
    hr: hrNow
  };

  const samplesRef = useRef<RoundSample[]>([]);
  const drillStartMsRef = useRef<number>(0);
  const pausedAtMsRef = useRef<number | null>(null);

  const finalizeDrill = useCallback(
    (selectedDrill: DrillId) => {
      if (pacerOwnedByDrillRef.current) {
        pacerOwnedByDrillRef.current = false;
        stopLinkedPacer();
      }

      const cfg = DRILL_CONFIGS[selectedDrill];
      const buf = samplesRef.current.filter(s => s.hr > 0);
      const durationSec = Math.max(1, Math.round((Date.now() - drillStartMsRef.current) / 1000));
      const meanHr = avg(buf.map(s => s.hr));
      const stats = runStatsRef.current;
      const meanDrop = avg(buf.map(s => s.dropBpm).filter(v => v > 0));
      const peakDrop = Math.max(stats.maxDrop, ...buf.map(s => s.dropBpm), 0);
      const meanZoneLockPct = zoneLockSamplesRef.current.length ? avg(zoneLockSamplesRef.current) : null;

      // Real-Hardware-Only Persistence: NEVER save localStorage PRs while simulating or disconnected
      const canSaveHardware =
        !isSimulatingRef.current && isConnectedRef.current !== false && !gateRef.current.signalNoisy;
      const isNewBest =
        canSaveHardware && stats.score > 0 && stats.score > bests[selectedDrill].bestScore;

      if (canSaveHardware && buf.length > 0) {
        setBests(prev => {
          const cur = prev[selectedDrill];
          const updated: PersonalBestsMap = {
            ...prev,
            [selectedDrill]: {
              bestScore: Math.max(cur.bestScore, stats.score),
              bestStreak: Math.max(cur.bestStreak, stats.bestStreak),
              maxDropBpm: Math.max(cur.maxDropBpm, Number(peakDrop.toFixed(1))),
              sessionsCompleted: cur.sessionsCompleted + 1
            }
          };
          savePersonalBests(updated);
          return updated;
        });
      }

      // Compute round PRSA DC/AC strictly from clean beats acquired during this drill
      const drillBeats = drillBeatsRef.current;
      const drillPrsa = computePrsa(drillBeats, true);
      const drillMeanDc = drillPrsa && drillPrsa.dcAnchors >= 5 ? drillPrsa.dc : null;
      const drillMeanAc = drillPrsa && drillPrsa.acAnchors >= 5 ? drillPrsa.ac : null;

      const nextSummary: RoundSummary = {
        drillId: selectedDrill,
        drillLabel: cfg.label,
        durationSec,
        approxBeats: drillBeats.length > 0 ? drillBeats.length : Math.round((durationSec * meanHr) / 60),
        score: stats.score,
        isNewBest,
        demoUnsaved: !canSaveHardware,
        catches: stats.catches,
        bestStreak: stats.bestStreak,
        maxDropBpm: peakDrop,
        meanDropBpm: meanDrop,
        meanZoneLockPct,
        meanRmssd: avg(buf.map(s => s.rmssd)),
        meanDc: drillMeanDc,
        meanAc: drillMeanAc,
        meanRsaMs: avg(buf.map(s => s.rsaMs)),
        meanBreathRate: avg(buf.map(s => s.breathRate).filter(v => v > 0)),
        meanSmoothness: avg(buf.map(s => s.smoothness)),
        meanCoherence: avg(buf.map(s => s.coherence)),
        meanHr,
        timestamp: new Date().toISOString()
      };

      setSummary(prev => {
        if (prev) setPrevSummary(prev);
        return nextSummary;
      });
      setGameMode('SUMMARY');
    },
    [bests, stopLinkedPacer]
  );

  // Shift drill start anchor forward while paused by isHidden || !isPowered so remainingSec never skips
  useEffect(() => {
    if (gameMode !== 'PLAYING') {
      pausedAtMsRef.current = null;
      return;
    }
    if (isHidden || !isPowered) {
      if (pausedAtMsRef.current === null) {
        pausedAtMsRef.current = Date.now();
      }
      return;
    }
    if (pausedAtMsRef.current !== null) {
      const pausedDelta = Math.max(0, Date.now() - pausedAtMsRef.current);
      drillStartMsRef.current += pausedDelta;
      pausedAtMsRef.current = null;
    }
  }, [isHidden, isPowered, gameMode]);

  // 3-2-1 Countdown (paused when isHidden || !isPowered) -> launches unified Breath Pacer at Go!
  useEffect(() => {
    if (gameMode !== 'COUNTDOWN' || isHidden || !isPowered) return;
    if (countdownSec <= 0) {
      const wasRunning = Boolean(readLinkedPacer());
      const linkedOk = driveLinkedPacer(targetCadenceRef.current, true, activeDrillRef.current.inhaleRatio);
      if (linkedOk && !wasRunning) {
        pacerOwnedByDrillRef.current = true;
      }
      samplesRef.current = gateRef.current.canScoreCatch ? [{ ...liveSampleRef.current }] : [];
      zoneLockSamplesRef.current = [];
      drillBeatsRef.current = [];
      drillStartMsRef.current = Date.now();
      pausedAtMsRef.current = null;
      setRemainingSec(drillDurationSec);
      setGameMode('PLAYING');
      pushCallout(
        `${activeDrill.label} · Go`,
        isDarkModeRef.current ? '#5eead4' : '#0f766e'
      );
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdownSec(c => c - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [gameMode, countdownSec, drillDurationSec, activeDrill.label, isHidden, isPowered, driveLinkedPacer, readLinkedPacer, pushCallout]);

  // Active Drill 1 Hz Ticker (paused when isHidden || !isPowered)
  useEffect(() => {
    if (gameMode !== 'PLAYING' || isHidden || !isPowered) return;
    const interval = window.setInterval(() => {
      if (gateRef.current.canScoreCatch) {
        samplesRef.current.push({ ...liveSampleRef.current });
      }
      const elapsed = Math.floor((Date.now() - drillStartMsRef.current) / 1000);
      const left = Math.max(0, drillDurationSec - elapsed);
      setRemainingSec(left);
      if (left <= 0) {
        window.clearInterval(interval);
        finalizeDrill(drillId);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [gameMode, drillDurationSec, drillId, isHidden, isPowered, finalizeDrill]);

  const startDrill = (targetDrill: DrillId = drillId) => {
    setDrillId(targetDrill);
    const nextCadence =
      customCadenceBpm ??
      (targetDrill === 'RESONANCE' && profileRateBpm !== null && profileRateBpm >= 4 && profileRateBpm <= 8
        ? Math.round(profileRateBpm * 2) / 2
        : targetDrill === 'RESONANCE' && resonantFreq >= 4 && resonantFreq <= 8
          ? Math.round(resonantFreq * 2) / 2
          : DRILL_CONFIGS[targetDrill].defaultCadenceBpm);
    alignPacerForCountdown(surferAnimRef.current, nextCadence, 3);
    samplesRef.current = [];
    zoneLockSamplesRef.current = [];
    drillBeatsRef.current = [];
    pausedAtMsRef.current = null;
    setRemainingSec(drillDurationSec);
    setScore(0);
    setStreak(0);
    setFreeStreak(0);
    setBestStreakRun(0);
    setCombo(1);
    setCatches(0);
    setMaxDropRun(0);
    setLastCatchFeedback(null);
    setSavedToMemory(false);
    setSummary(null);
    setCountdownSec(3);
    setGameMode('COUNTDOWN');
  };

  const stopDrillEarly = () => {
    if (gameMode === 'COUNTDOWN') {
      setGameMode('FREE_SURF');
      setCountdownSec(0);
      return;
    }
    finalizeDrill(drillId);
  };

  const handleSelectDrill = (nextId: DrillId) => {
    setDrillId(nextId);
    setCustomCadenceBpm(null);
    const nextCfg = DRILL_CONFIGS[nextId];
    const nextRate =
      nextId === 'RESONANCE' && profileRateBpm !== null && profileRateBpm >= 4 && profileRateBpm <= 8
        ? Math.round(profileRateBpm * 2) / 2
        : nextId === 'RESONANCE' && resonantFreq >= 4 && resonantFreq <= 8
          ? Math.round(resonantFreq * 2) / 2
          : nextCfg.defaultCadenceBpm;

    if (gameMode === 'PLAYING' || gameMode === 'COUNTDOWN') {
      startDrill(nextId);
    } else {
      if (isLinkedPacerActive) {
        driveLinkedPacer(nextRate, false, nextCfg.inhaleRatio);
      }
      setRemainingSec(drillDurationSec);
      if (gameMode === 'SUMMARY') setGameMode('FREE_SURF');
    }
  };

  const handleNudgeCadence = (delta: number) => {
    const next = Math.max(4.5, Math.min(7.5, Math.round((targetCadenceBpm + delta) * 2) / 2));
    setCustomCadenceBpm(next);
    if (isLinkedPacerActive || gameMode === 'PLAYING') {
      driveLinkedPacer(next, false, activeDrill.inhaleRatio);
    }
  };

  const handleResetCadence = () => {
    setCustomCadenceBpm(null);
    if (isLinkedPacerActive || gameMode === 'PLAYING') {
      driveLinkedPacer(defaultDrillCadence, false, activeDrill.inhaleRatio);
    }
  };

  const handleToggleLinkedPacer = () => {
    if (isLinkedPacerActive) {
      pacerOwnedByDrillRef.current = false;
      stopLinkedPacer();
      return;
    }
    const ok = driveLinkedPacer(targetCadenceBpm, true, activeDrill.inhaleRatio);
    if (!ok && onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };

  const handleSelectDuration = (sec: number) => {
    setDrillDurationSec(sec);
    if (gameMode !== 'PLAYING') {
      setRemainingSec(sec);
    }
  };

  const handleToggleChimes = () => {
    if (chimesOn) {
      setChimesOn(false);
      return;
    }
    if (audioArbiter.isMuted()) {
      flashAudioNotice('Master audio is muted - unmute app audio to enable catch chimes.');
      return;
    }
    setChimesOn(true);
    vagalDynamicsAudio.playCatchChime(2, false);
  };

  const handleToggleDrone = useCallback(() => {
    if (vagalDynamicsAudio.isDroneActive()) {
      vagalDynamicsAudio.stopDrone();
      return;
    }
    const started = vagalDynamicsAudio.startDrone();
    if (!started) {
      flashAudioNotice('Master audio is muted - unmute app audio to enable the Vagal Tonic Drone.');
    }
  }, [flashAudioNotice]);

  // ---- Export & Coherence Memory ----
  const download = (content: string, type: string, ext: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vagal_wave_surfer_${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportJson = () =>
    summary && download(JSON.stringify({ round: summary, previous: prevSummary }, null, 2), 'application/json', 'json');

  const exportCsv = () => {
    if (!summary) return;
    const keys = Object.keys(summary) as (keyof RoundSummary)[];
    const rows = [summary, prevSummary].filter(Boolean) as RoundSummary[];
    const csv = [
      keys.join(','),
      ...rows.map(r =>
        keys
          .map(k => {
            const val = r[k];
            if (val === null || val === undefined) return '';
            return typeof val === 'number' ? val.toFixed(2) : String(val);
          })
          .join(',')
      )
    ].join('\n');
    download(csv, 'text/csv', 'csv');
  };

  const canSaveHardwareNow = !isSimulating && isConnected !== false;

  const saveToMemory = () => {
    if (!summary || savedToMemory || !canSaveHardwareNow || summary.demoUnsaved) return;
    const pacedCadence =
      summary.meanBreathRate >= 3.5 && summary.meanBreathRate <= 8.5
        ? Math.round(summary.meanBreathRate * 10) / 10
        : targetCadenceBpm >= 3.5 && targetCadenceBpm <= 8.5
          ? targetCadenceBpm
          : null;
    const dcStr = summary.meanDc !== null ? `${summary.meanDc.toFixed(1)} ms` : 'prelim';
    appendCoherenceSession({
      bpm: Math.round(summary.meanHr),
      rmssd: Math.round(summary.meanRmssd),
      coherenceScore: Math.round(summary.meanCoherence),
      syntropyIndex: Math.round(syntropyIndex ?? summary.meanCoherence),
      breathCadenceBpm: pacedCadence,
      sourceMetricType: 'SPECTRAL',
      captureMode: 'settled',
      note: `Wave Surfer (${summary.drillLabel}) · ${summary.score} pts · ${summary.bestStreak} streak · avg brake -${summary.meanDropBpm.toFixed(1)} bpm · DC ${dcStr}`
    });
    setSavedToMemory(true);
  };

  // ---- Hero Wave Surfer 60 FPS Canvas Renderer ----
  const surferDrawRef = useRef({
    beats,
    lastBeatTime,
    liveBrake,
    activeDrill,
    targetCadenceBpm,
    gameMode,
    countdownSec,
    score,
    streak,
    combo,
    remainingSec,
    bestScore: currentBest.bestScore,
    isDarkMode,
    reducedMotion,
    signalNoisy: gate.signalNoisy,
    isSignalStale: gate.isSignalStale,
    isIntuitive
  });
  surferDrawRef.current = {
    beats,
    lastBeatTime,
    liveBrake,
    activeDrill,
    targetCadenceBpm,
    gameMode,
    countdownSec,
    score,
    streak,
    combo,
    remainingSec,
    bestScore: currentBest.bestScore,
    isDarkMode,
    reducedMotion,
    signalNoisy: gate.signalNoisy,
    isSignalStale: gate.isSignalStale,
    isIntuitive
  };

  const handleDrawWaveSurfer = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const s = surferDrawRef.current;
      drawWaveSurferCanvas({
        ctx,
        width,
        height,
        dt,
        beats: s.beats,
        lastBeatTime: s.lastBeatTime,
        liveBrake: s.liveBrake,
        drill: s.activeDrill,
        targetCadenceBpm: s.targetCadenceBpm,
        gameMode: s.gameMode,
        countdownSec: s.countdownSec,
        score: s.score,
        streak: s.streak,
        combo: s.combo,
        remainingSec: s.remainingSec,
        bestScore: s.bestScore,
        callouts: calloutsRef.current,
        isDarkMode: s.isDarkMode,
        reducedMotion: s.reducedMotion,
        anim: surferAnimRef.current,
        linkedPacer: readLinkedPacer(),
        signalNoisy: s.signalNoisy,
        isSignalStale: s.isSignalStale,
        isIntuitive: s.isIntuitive
      });
    },
    [readLinkedPacer]
  );

  // ---- Lab Drawer PRSA DC/AC 60 FPS Canvas Renderer (zero overlapping text; legend in HTML strips) ----
  const prsaDrawRef = useRef({ prsa, prsaCurve, anchors, prsaStage, isDarkMode, isIntuitive, hasFreshSignal: gate.hasFreshSignal });
  prsaDrawRef.current = { prsa, prsaCurve, anchors, prsaStage, isDarkMode, isIntuitive, hasFreshSignal: gate.hasFreshSignal };

  const handleDrawPrsa = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const d = prsaDrawRef.current;
    const fl = prsaFluidRef.current;
    const dark = d.isDarkMode;
    const muted = dark ? '#94a3b8' : '#64748b';
    const text = dark ? '#94a3b8' : '#475569';
    const dcColor = dark ? '#2dd4bf' : '#0f766e';
    const acColor = dark ? '#d9b26a' : '#b45309';
    ctx.clearRect(0, 0, width, height);

    const padL = 38;
    const padR = 14;
    const padT = 12;
    const padB = 20;
    const plotW = Math.max(40, width - padL - padR);
    const plotH = Math.max(40, height - padT - padB);
    const baseY = padT + plotH;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.09)' : 'rgba(15,23,42,0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    const dcCurve = d.hasFreshSignal ? (d.prsa?.dcCurve?.length ? d.prsa.dcCurve : d.prsaCurve) : [];
    const acCurve = d.hasFreshSignal ? (d.prsa?.acCurve ?? []) : [];
    if (!dcCurve || dcCurve.length < 5) {
      fl.dc.reset();
      fl.ac.reset();
      fl.minC = NaN;
      fl.maxC = NaN;
      ctx.fillStyle = muted;
      ctx.font = '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        d.isIntuitive
          ? 'Collecting heartbeats for your braking curve...'
          : 'Collecting deceleration anchors for PRSA...',
        width / 2,
        height / 2
      );
      ctx.textAlign = 'left';
      return;
    }

    const nDc = dcCurve.length;
    const maxLen = Math.max(nDc, acCurve.length);
    if (fl.grid.length < maxLen) fl.grid = new Float32Array(maxLen);
    for (let i = 0; i < maxLen; i++) fl.grid[i] = i;

    fl.dc.step(fl.grid.subarray(0, nDc), dcCurve, dt);
    if (acCurve.length >= 5) fl.ac.step(fl.grid.subarray(0, acCurve.length), acCurve, dt);
    else fl.ac.reset();

    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (let i = 0; i < fl.dc.values.length; i++) {
      if (fl.dc.values[i] < rawMin) rawMin = fl.dc.values[i];
      if (fl.dc.values[i] > rawMax) rawMax = fl.dc.values[i];
    }
    for (let i = 0; i < fl.ac.values.length; i++) {
      if (fl.ac.values[i] < rawMin) rawMin = fl.ac.values[i];
      if (fl.ac.values[i] > rawMax) rawMax = fl.ac.values[i];
    }
    if (!Number.isFinite(rawMin)) {
      rawMin = -6;
      rawMax = 6;
    }
    fl.minC = glide(fl.minC, rawMin - 4, 3.8, dt);
    fl.maxC = glide(fl.maxC, rawMax + 4, 3.8, dt);
    const minC = Number.isFinite(fl.minC) ? fl.minC : rawMin - 4;
    const maxC = Number.isFinite(fl.maxC) ? fl.maxC : rawMax + 4;
    const span = Math.max(12, maxC - minC);
    const L = Math.floor(nDc / 2);
    const mapX = (i: number) => padL + (i / (nDc - 1)) * plotW;
    const mapY = (v: number) => baseY - ((v - minC) / span) * plotH;

    // Shade Bauer's exact 4-beat calculation window: X(-2), X(-1), X(0), X(+1)
    if (L >= 2 && L + 1 < nDc) {
      const winX0 = mapX(L - 2);
      const winX1 = mapX(L + 1);
      ctx.save();
      ctx.fillStyle = dark ? 'rgba(45,212,191,0.09)' : 'rgba(13,148,136,0.10)';
      ctx.fillRect(winX0, padT, Math.max(4, winX1 - winX0), plotH);
      ctx.restore();
    }

    const anchorX = mapX(L);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = dark ? 'rgba(217,178,106,0.58)' : 'rgba(180,83,9,0.55)';
    ctx.beginPath();
    ctx.moveTo(anchorX, padT);
    ctx.lineTo(anchorX, baseY);
    ctx.stroke();
    ctx.restore();

    const drawCurve = (vals: ArrayLike<number>, color: string, dashed = false, withFill = false) => {
      const n = vals.length;
      if (n < 5) return;
      if (fl.xs.length < n) {
        fl.xs = new Float32Array(n);
        fl.ys = new Float32Array(n);
      }
      for (let i = 0; i < n; i++) {
        fl.xs[i] = mapX(i);
        fl.ys[i] = mapY(vals[i]);
      }
      ctx.save();
      ctx.globalAlpha = d.prsaStage === 'CALIBRATING' ? 0.52 : 1;

      if (withFill) {
        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, `${color}${dark ? '30' : '22'}`);
        grad.addColorStop(1, `${color}02`);
        ctx.beginPath();
        ctx.moveTo(fl.xs[0], baseY);
        traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
        ctx.lineTo(fl.xs[n - 1], baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      if (dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 1.8 : 2.2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Highlight the exact 4 beats in Bauer's DC formula: t = -2, -1, 0, +1
      if (!dashed && L >= 2 && L + 1 < n) {
        for (const offset of [-2, -1, 0, 1]) {
          const idx = L + offset;
          ctx.beginPath();
          ctx.arc(mapX(idx), mapY(vals[idx]), offset === 0 ? 3.5 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = offset >= 0 ? color : dark ? '#0b101b' : '#ffffff';
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      } else if (L < n) {
        ctx.beginPath();
        ctx.arc(mapX(L), mapY(vals[L]), 3.0, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.restore();
    };

    if (fl.ac.values.length >= 5) drawCurve(fl.ac.values, acColor, true, false);
    drawCurve(fl.dc.values, dcColor, false, true);

    // Clean, minimal axis ticks only (zero overlap at any viewport width)
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = text;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(maxC)}`, padL - 5, padT + 9);
    ctx.fillText(`${Math.round(minC)}`, padL - 5, baseY);

    ctx.textAlign = 'left';
    ctx.fillText(`-${PRSA_HALF_WINDOW}b`, padL, height - 5);
    ctx.textAlign = 'center';
    ctx.fillText('t = 0', anchorX, height - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`+${PRSA_HALF_WINDOW}b`, width - padR, height - 5);
    ctx.textAlign = 'left';
  }, []);

  // ---- Actionable Tri-Lens Coaching Cue ----
  const coachingCue = useMemo(() => {
    if (gate.signalNoisy) {
      return t(
        'Signal noise detected - adjust your chest strap and stay still briefly. Streaks and bests are paused until beats settle.',
        'Signal quality gate active (>20% beat artifacts or contact drop) - exhale catch streaks and PR recording paused until clean NN returns.',
        'Artifact perturbation exceeds 20% threshold - gating PRSA anchors and ventral brake scoring until clean sinus dynamics resume.'
      );
    }
    if (gate.isSignalStale) {
      return t(
        'Heartbeat feed paused - waiting for your sensor to send the next beats.',
        'Beat stream stalled (>8 s without RR update) - pausing brake dynamics and drill scoring until live packets resume.',
        'Sinoatrial packet stream quiescent - holding attractor state until live cardiac impulses resume.'
      );
    }
    if (gameMode === 'COUNTDOWN') {
      return t(
        `Starting the Breath Pacer in ${countdownSec}s. Take a gentle breath in on Go, then exhale smoothly through the glowing zone.`,
        `Aligning the unified Breath Pacer (${countdownSec}s). Inhale gently on Go, then exhale smoothly through the glowing deceleration zone.`,
        `Synchronizing respiratory carrier to ventral vagal gate (${countdownSec}s). Initiate smooth inspiratory crest on Go, then engage cholinergic exhale braking.`
      );
    }
    if (lastCatchFeedback && Date.now() - lastCatchFeedback.atMs < 16000) {
      if (lastCatchFeedback.kind === 'MISS_DROP') {
        return `Last exhale dropped -${lastCatchFeedback.dropBpm.toFixed(1)} bpm (target -${lastCatchFeedback.targetDropBpm.toFixed(1)} bpm). Relax your shoulders and lengthen the exhale by ~1 second.`;
      }
      if (lastCatchFeedback.kind === 'MISS_JITTER') {
        return `Good -${lastCatchFeedback.dropBpm.toFixed(1)} bpm drop, but wave jitter (${lastCatchFeedback.smoothnessPct}% smooth) broke your streak. Keep your inhale gentle and unhurried.`;
      }
      if (lastCatchFeedback.kind === 'OFF_ZONE') {
        return `Strong -${lastCatchFeedback.dropBpm.toFixed(1)} bpm drop, but it landed outside the glowing exhale zone${lastCatchFeedback.zoneLockPct !== null ? ` (${lastCatchFeedback.zoneLockPct}% aligned)` : ''}. Start exhaling as the teal band reaches your glider.`;
      }
      if (gameMode === 'PLAYING' && streak >= 3) {
        return `${streak}-breath streak locked in (x${combo}${lastCatchFeedback.zoneLockPct !== null && lastCatchFeedback.zoneLockPct > 0 ? ` · ${lastCatchFeedback.zoneLockPct}% zone lock` : ''}). Keep riding each glowing exhale slope smoothly.`;
      }
    }
    if (gameMode === 'PLAYING') {
      return `${activeDrill.label}: ${activeDrill.shortDesc}. ${isLinkedPacerActive ? 'Carve down inside each glowing exhale zone for a Zone Lock bonus.' : 'Link the Breath Pacer to unlock scrolling Zone Lock corridors.'}`;
    }
    if (!gate.hasFreshSignal || gate.isWarmingUp) {
      return t(
        'Warming up your calming wave - breathe naturally for a few seconds while we establish your rhythm.',
        `Collecting initial beat-to-beat RR buffer (${beats.length}/${VAGAL_WARMUP_BEATS} beats) before locking baseline RMSSD and brake drop.`,
        `Initializing sinoatrial RR manifold (${beats.length}/${VAGAL_WARMUP_BEATS} beats) to calibrate ventral vagal damping depth.`
      );
    }
    if (liveBrake.tier === 'STRONG') {
      return t(
        `Strong calming brake (-${liveBrake.brakeDropBpm.toFixed(1)} bpm drop, ${liveBrake.smoothnessPct}% smooth). Start a drill or link the Breath Pacer to build a streak.`,
        `Strong vagal brake (-${liveBrake.brakeDropBpm.toFixed(1)} bpm exhale drop, ${liveBrake.smoothnessPct}% smooth). Start a drill to drive the unified Breath Pacer and log a personal best.`,
        `High-gain ventral vagal damping (-${liveBrake.brakeDropBpm.toFixed(1)} bpm, ${liveBrake.smoothnessPct}% coherence). Engage a paced drill to test cholinergic braking endurance.`
      );
    }
    return t(
      isLinkedPacerActive
        ? 'Follow the glowing exhale zones from the linked Breath Pacer: breathe in gently, then exhale slowly to carve your glider down.'
        : 'Link the Breath Pacer or start a drill to project glowing exhale zones onto your live heart-rate wave.',
      `Live exhale deceleration -${liveBrake.brakeDropBpm.toFixed(1)} bpm (${liveBrake.smoothnessPct}% wave smoothness). Open Lab Telemetry below for Bauer PRSA, Kiviniemi V_index, and ATREC.`,
      `Exhale cholinergic deceleration -${liveBrake.brakeDropBpm.toFixed(1)} bpm (${liveBrake.smoothnessPct}% smoothness). Inspect Lab Telemetry for Bauer PRSA DC/AC, ACh saturation ratio, and ATREC oscillations.`
    );
  }, [
    gate.signalNoisy,
    gate.isSignalStale,
    gate.hasFreshSignal,
    gate.isWarmingUp,
    beats.length,
    gameMode,
    countdownSec,
    lastCatchFeedback,
    streak,
    combo,
    activeDrill,
    liveBrake,
    isLinkedPacerActive,
    t
  ]);

  const minsLeft = Math.floor(remainingSec / 60);
  const secsLeft = String(remainingSec % 60).padStart(2, '0');
  const usePacedDcScale = isPacedBreathing || dc > 10;
  const dcScaleMax = usePacedDcScale
    ? Math.max(100, Math.ceil((Math.max(dc, 10) + 12) / 20) * 20)
    : 12;
  const dcMarkerPct = Math.max(1.5, Math.min(98.5, (Math.max(0, dc) / dcScaleMax) * 100));
  const calibPct = Math.max(0, Math.min(100, (anchors / PRSA_PROVISIONAL_ANCHORS) * 100));
  const hasPreliminaryDc = gate.hasFreshSignal && anchors >= 3 && Number.isFinite(dc) && dc > 0;
  const satRatio = bivariateAutonomic?.ready ? bivariateAutonomic.vagalSaturationRatio : 0;
  const remainingAnchors = Math.max(0, PRSA_PROVISIONAL_ANCHORS - anchors);
  const estPrsaSecLeft = Math.max(2, Math.round(remainingAnchors * 2.1));

  // Provenance: NEVER label simulated or disconnected data as MEASURED
  const directProvenance = gate.liveProvenance;

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Vagal Brake',
        empirical: 'Vagal Brake · Wave Surfer & PRSA',
        frontier: 'Ventral Vagal Damping Gate & PRSA'
      }}
      subtitle={
        isIntuitive
          ? gameMode === 'PLAYING'
            ? `${activeDrill.label} · ${streak} deep streak`
            : gate.signalNoisy
              ? 'Signal noise - adjust strap gently'
              : gate.isSignalStale
                ? 'Waiting for heartbeat stream'
                : 'Exhale slow-down & nervous-system reserve'
          : gameMode === 'PLAYING'
            ? `${activeDrill.label} · ${score} pts · ${streak} streak`
            : gate.signalNoisy
              ? t('Signal noise - adjust strap', 'SQI gate active - clean NN required', 'Artifact gate active')
              : gate.isSignalStale
                ? t('Waiting for heartbeat stream', 'Heartbeat feed paused', 'Sinoatrial stream paused')
                : `${liveBrake.tierLabel} · ${t('Exhale drop', 'Exhale deceleration', 'Cholinergic drop')} ${
                    gate.hasFreshSignal && liveBrake.brakeDropBpm > 0
                      ? `-${liveBrake.brakeDropBpm.toFixed(1)} bpm`
                      : 'warming up'
                  }`
      }
      icon={<Activity className="w-4 h-4 text-teal-400" />}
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
        active: isDroneOn,
        onToggle: handleToggleDrone,
        onStop: () => vagalDynamicsAudio.stopDrone(),
        onPreempt: () => vagalDynamicsAudio.stopDrone(),
        profileLabel: t(
          'Calm Brake Hum (128 Hz)',
          'Vagal Brake Tonic Drone (128 Hz)',
          'Cholinergic Ventral Resonance Bed (128 Hz)'
        ),
        tuningSummary:
          gate.hasFreshSignal && liveBrake.brakeDropBpm > 0
            ? `Drop -${liveBrake.brakeDropBpm.toFixed(1)} bpm · ${liveBrake.smoothnessPct}% smooth`
            : 'Warming up'
      }}
      headerContent={
        <HeaderStatusReadout
          label={gameMode === 'PLAYING' ? 'Score' : t('Calming Drop', 'Brake Drop', 'Vagal Drop')}
          value={
            gameMode === 'PLAYING'
              ? `${score}`
              : gate.hasFreshSignal && liveBrake.brakeDropBpm > 0
                ? `-${liveBrake.brakeDropBpm.toFixed(1)}`
                : '--'
          }
          unit={gameMode === 'PLAYING' ? 'pts' : 'bpm'}
          accentColor={
            gameMode === 'PLAYING' && combo >= 3
              ? isDarkMode
                ? '#fbbf24'
                : '#b45309'
              : statusColor
          }
        />
      }
      coachingPrefix={
        isIntuitive
          ? undefined
          : gate.signalNoisy
            ? t('Signal Noise', 'SQI Gate', 'Artifact Gate')
            : gate.isSignalStale
              ? t('Paused', 'Feed Stalled', 'Quiescent')
              : gameMode === 'COUNTDOWN'
                ? `Starting (${countdownSec}s)`
                : gameMode === 'PLAYING'
                  ? `${activeDrill.label} (${minsLeft}:${secsLeft})`
                  : liveBrake.tierLabel
      }
      coachingAccentColor={statusColor}
      coachingCue={isIntuitive ? undefined : coachingCue}
    >
      {isIntuitive ? (
        <VagalIntuitiveBento
          beats={beats}
          lastBeatTime={lastBeatTime}
          liveBrake={liveBrake}
          liveRmssd={liveRmssd}
          baselineRmssd={baselineRmssd}
          vagalEfficiency={vagalEfficiency}
          breathRateBpm={breathRateMeta.breathRateBpm}
          gate={gate}
          drillId={drillId}
          activeDrill={activeDrill}
          targetCadenceBpm={targetCadenceBpm}
          customCadenceBpm={customCadenceBpm}
          drillDurationSec={drillDurationSec}
          remainingSec={remainingSec}
          gameMode={gameMode}
          countdownSec={countdownSec}
          streak={streak}
          freeStreak={freeStreak}
          currentBest={currentBest}
          summary={summary}
          chimesOn={chimesOn}
          isDroneOn={isDroneOn}
          savedToMemory={savedToMemory}
          canSaveHardwareNow={canSaveHardwareNow}
          audioNotice={audioNotice}
          isSimulating={isSimulating}
          isConnected={isConnected}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          reducedMotion={reducedMotion}
          readLinkedPacer={readLinkedPacer}
          onSelectDrill={handleSelectDrill}
          onNudgeCadence={handleNudgeCadence}
          onResetCadence={handleResetCadence}
          onSelectDuration={handleSelectDuration}
          onToggleChimes={handleToggleChimes}
          onStartDrill={startDrill}
          onStopDrill={stopDrillEarly}
          onSaveToMemory={saveToMemory}
          onDismissSummary={() => setGameMode('FREE_SURF')}
          onDismissAudioNotice={() => setAudioNotice(null)}
        />
      ) : (
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate / Stale Feed / Master-Mute Notice Banners */}
        {gate.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words min-w-0">
              {t(
                'Signal noise detected - adjust your chest strap and stay still briefly. Streaks and bests are paused until beats settle.',
                'Signal quality gate active (>20% beat artifacts or contact drop) - exhale catch streaks, baseline capture, and PR recording paused.',
                'Ectopic/motion artifact rate exceeds 20% - PRSA anchors and ventral brake scoring gated until clean sinus rhythm resumes.'
              )}
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {artifactRate > 0 ? `${Math.round(artifactRate * 100)}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {!gate.signalNoisy && gate.isSignalStale && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            <span className="font-medium leading-snug break-words min-w-0">
              {t(
                'Heartbeat feed paused - waiting for new pulses from your sensor.',
                'RR interval feed stalled (>8 s without update) - live brake telemetry paused.',
                'Cardiac impulse stream stalled - holding phase manifold until packets resume.'
              )}
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {Math.round(elapsedSinceLastBeatMs / 1000)}s idle
            </span>
          </div>
        )}

        {audioNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/20 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words min-w-0">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="text-[10px] font-mono shrink-0 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Warmup Progress Strip (prevents misleading zeros during first 15 beats) */}
        {gate.isWarmingUp && !gate.signalNoisy && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${
              isDarkMode ? 'border-slate-800/80 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {beats.length < 3
                  ? t('Waiting for your heartbeat...', 'Waiting for initial RR intervals...', 'Awaiting sinoatrial beats...')
                  : t(
                      'Calibrating your calming baseline - breathe comfortably...',
                      'Warming up beat-to-beat vagal brake & RMSSD baseline...',
                      'Initializing ventral vagal baseline manifold...'
                    )}
              </span>
              <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
                {beats.length} / {VAGAL_WARMUP_BEATS} beats
              </span>
            </div>
            <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-teal-500 transition-all duration-500"
                style={{ width: `${Math.max(4, gate.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Row 1: Action Bar (Drills + Pace/Duration + Unified Breath Pacer Linkage + Opt-in Chimes + Start CTA) */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div
              role="tablist"
              aria-label="Select vagal brake drill"
              className={`inline-flex flex-wrap items-center p-1 rounded-lg border max-w-full ${
                isDarkMode ? 'bg-[#0b101b] border-slate-800/90' : 'bg-slate-100 border-slate-200'
              }`}
            >
              {DRILL_ORDER.map(dId => {
                const cfg = DRILL_CONFIGS[dId];
                const active = drillId === dId;
                return (
                  <button
                    key={dId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectDrill(dId)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-slate-900 shadow-xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cfg.label}
                  </button>
                );
              })}
            </div>

            {/* Compact Pace Stepper (syncs unified Breath Pacer 4.5 - 7.5 br/min) */}
            <div
              className={`inline-flex items-center rounded-lg border text-xs font-mono tabular-nums ${
                isDarkMode ? 'bg-[#0b101b] border-slate-800/90 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
              }`}
              title="Adjust target breathing pace synced to the unified Breath Pacer (breaths per minute)"
            >
              <button
                type="button"
                onClick={() => handleNudgeCadence(-0.5)}
                disabled={targetCadenceBpm <= 4.5}
                aria-label="Slower breathing pace"
                className="px-2 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
              >
                <Minus size={11} />
              </button>
              <button
                type="button"
                onClick={handleResetCadence}
                title={customCadenceBpm !== null ? 'Click to reset to drill default pace' : 'Target breathing pace'}
                className="px-1 text-[11px] whitespace-nowrap"
              >
                {targetCadenceBpm.toFixed(1)} <span className="text-slate-500">br/m</span>
              </button>
              <button
                type="button"
                onClick={() => handleNudgeCadence(0.5)}
                disabled={targetCadenceBpm >= 7.5}
                aria-label="Faster breathing pace"
                className="px-2 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
              >
                <Plus size={11} />
              </button>
            </div>

            {/* Duration Selector (1m / 2m / 5m) */}
            <div
              role="group"
              aria-label="Drill duration"
              className={`inline-flex flex-wrap items-center p-0.5 rounded-lg border max-w-full ${
                isDarkMode ? 'bg-[#0b101b] border-slate-800/90' : 'bg-slate-100 border-slate-200'
              }`}
            >
              {DURATION_OPTIONS.map(opt => {
                const active = drillDurationSec === opt.sec;
                return (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => handleSelectDuration(opt.sec)}
                    disabled={gameMode === 'PLAYING' || gameMode === 'COUNTDOWN'}
                    aria-pressed={active}
                    className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap disabled:opacity-50 ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-slate-900 shadow-xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {/* Single Unified Breath Pacer Linkage Toggle (never runs a duplicate pacer) */}
            <button
              type="button"
              onClick={handleToggleLinkedPacer}
              aria-pressed={isLinkedPacerActive}
              title={
                isLinkedPacerActive
                  ? 'Linked to unified Breath Pacer - click to stop pacer'
                  : 'Start the unified Breath Pacer at this drill pace to project glowing exhale zones'
              }
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isLinkedPacerActive
                  ? isDarkMode
                    ? 'bg-violet-500/15 border-violet-500/45 text-violet-200'
                    : 'bg-violet-50 border-violet-400 text-violet-800'
                  : isDarkMode
                    ? 'bg-[#0b101b] border-slate-800 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-900'
              }`}
            >
              <Wind size={12} />
              <span>{isLinkedPacerActive ? 'Pacer Linked' : 'Link Pacer'}</span>
            </button>

            {onOpenBreathPacer && (
              <button
                type="button"
                onClick={onOpenBreathPacer}
                title="Open Breath Pacer Studio"
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'bg-[#0b101b] border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
                }`}
              >
                Studio
              </button>
            )}

            {/* Independent Opt-In Catch Chimes Toggle (OFF on mount, AudioArbiter mute-hygienic) */}
            <button
              type="button"
              onClick={handleToggleChimes}
              aria-pressed={chimesOn}
              title={chimesOn ? 'Mute Wave Surfer catch chimes' : 'Enable crisp pentatonic catch chimes'}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                chimesOn
                  ? isDarkMode
                    ? 'bg-teal-500/15 border-teal-500/45 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-[#0b101b] border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              {chimesOn ? <Bell size={12} /> : <BellOff size={12} />}
              <span>Chimes</span>
            </button>

            {gameMode === 'PLAYING' || gameMode === 'COUNTDOWN' ? (
              <button
                type="button"
                onClick={stopDrillEarly}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums ${
                  isDarkMode
                    ? 'border-rose-500/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                    : 'border-rose-400 bg-rose-50 text-rose-800 hover:bg-rose-100'
                }`}
              >
                <Square size={11} fill="currentColor" />
                <span>
                  {gameMode === 'COUNTDOWN' ? `Cancel (${countdownSec})` : `Finish · ${minsLeft}:${secsLeft}`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startDrill(drillId)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={12} fill="currentColor" />
                <span>Start {Math.round(drillDurationSec / 60)}:00</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Hero Wave Surfer Arena (60 FPS, Focus Theater isHidden-aware) */}
        <div
          className={`w-full h-[300px] rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070b14] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDrawWaveSurfer}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Wave Surfer vagal brake arena showing your live heart rate wave and unified Breath Pacer exhale zones"
          />
        </div>

        {/* Row 3: 3 Clean Tri-Lens Headline Readouts (zero overlap, warmup-safe, provenance-transparent) */}
        {(() => {
          const dropScaleMax = Math.max(18, activeDrill.deepDropBpm + 4);
          const minTickPct = Math.min(92, (activeDrill.minDropBpm / dropScaleMax) * 100);
          const deepTickPct = Math.min(96, (activeDrill.deepDropBpm / dropScaleMax) * 100);
          const displayedDrop = gate.hasFreshSignal ? liveBrake.brakeDropBpm : 0;
          const rmssdTrendLabel = !gate.hasFreshSignal || liveBrake.rmssdDeltaPct === null
            ? 'Warming up'
            : liveBrake.rmssdTrend === 'RISING'
              ? `Rising +${liveBrake.rmssdDeltaPct}%`
              : liveBrake.rmssdTrend === 'DIPPING'
                ? `Dipping ${liveBrake.rmssdDeltaPct}%`
                : 'Steady';
          const rmssdTrendColor =
            !gate.hasFreshSignal || liveBrake.rmssdDeltaPct === null
              ? subtle
              : liveBrake.rmssdTrend === 'RISING'
                ? isDarkMode
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : liveBrake.rmssdTrend === 'DIPPING'
                  ? isDarkMode
                    ? 'text-amber-400'
                    : 'text-amber-700'
                  : subtle;

          const breathSourceTag =
            breathRateMeta.source === 'PACER'
              ? 'Unified Pacer'
              : breathRateMeta.source === 'CHEST_ACC'
                ? isSimulating
                  ? 'Sim Chest ACC'
                  : 'Polar Chest ACC'
                : breathRateMeta.source === 'RSA'
                  ? t('Heart Wave', 'RSA Cycles', 'RSA Carrier')
                  : null;

          return (
            <div
              className={`grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x rounded-xl border ${
                isDarkMode
                  ? 'bg-[#0a0f1a]/80 border-slate-800/80 divide-slate-800/80'
                  : 'bg-white border-slate-200 divide-slate-200'
              }`}
            >
              {/* 1. Brake Drop with Live Active Drop + Catch/Deep Target Ticks */}
              <div className="px-4 py-3.5 flex flex-col gap-1 min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                  <span className={`text-xs font-medium ${subtle}`}>
                    {t('Calming Drop', 'Brake Drop', 'Vagal Decel Drop')}
                  </span>
                  <span className="text-[11px] font-medium font-mono tabular-nums" style={{ color: statusColor }}>
                    {gate.canScoreCatch && liveBrake.isBraking && liveBrake.activeDropBpm > 1
                      ? `Now -${liveBrake.activeDropBpm.toFixed(1)}`
                      : gate.hasFreshSignal
                        ? liveBrake.tierLabel
                        : 'Waiting'}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span className={`text-2xl font-mono font-semibold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {displayedDrop > 0 ? `-${displayedDrop.toFixed(1)}` : '--'}
                  </span>
                  <span className={`text-xs font-mono ${subtle}`}>bpm avg</span>
                </div>
                <div className={`relative mt-1 h-1.5 w-full rounded-full ${isDarkMode ? 'bg-slate-800/70' : 'bg-slate-200'}`}>
                  <div
                    className="h-full rounded-full transition-transform duration-300 origin-left"
                    style={{
                      transform: `scaleX(${displayedDrop > 0 ? Math.max(0.04, Math.min(1, displayedDrop / dropScaleMax)) : 0})`,
                      backgroundColor: statusColor
                    }}
                  />
                  {/* Catch target tick */}
                  <span
                    className={`absolute -top-0.5 h-2.5 w-[1.5px] ${isDarkMode ? 'bg-slate-300/75' : 'bg-slate-600/75'}`}
                    style={{ left: `${minTickPct}%` }}
                    title={`Catch target: -${activeDrill.minDropBpm} bpm`}
                  />
                  {/* Deep brake bonus tick */}
                  <span
                    className={`absolute -top-0.5 h-2.5 w-[1.5px] ${isDarkMode ? 'bg-amber-400/90' : 'bg-amber-600/90'}`}
                    style={{ left: `${deepTickPct}%` }}
                    title={`Deep brake bonus: -${activeDrill.deepDropBpm} bpm`}
                  />
                </div>
                <div className={`flex flex-wrap justify-between gap-x-2 text-[10px] font-mono tabular-nums mt-0.5 ${subtle}`}>
                  <span>catch -{activeDrill.minDropBpm.toFixed(0)}</span>
                  <span className={isDarkMode ? 'text-amber-400/85' : 'text-amber-700'}>
                    deep -{activeDrill.deepDropBpm.toFixed(0)} bpm
                  </span>
                </div>
              </div>

              {/* 2. Calm Reserve (RMSSD + Trend + Session Start Baseline + Saturation guard) */}
              <div className="px-4 py-3.5 flex flex-col gap-1 min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                  <span className={`text-xs font-medium ${subtle}`}>
                    {t('Calm Reserve', 'Calm Reserve (RMSSD)', 'Vagal Capacitance')}
                  </span>
                  <span className={`text-[11px] font-mono tabular-nums ${rmssdTrendColor}`}>
                    {rmssdTrendLabel}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span className={`text-2xl font-mono font-semibold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {liveRmssd > 0 ? liveRmssd.toFixed(0) : '--'}
                  </span>
                  <span className={`text-xs font-mono ${subtle}`}>
                    {t('ms reserve', 'ms RMSSD', 'ms RMSSD')}
                  </span>
                </div>
                <span className={`text-[11px] font-mono tabular-nums leading-snug break-words ${satRatio > 0.7 ? (isDarkMode ? 'text-amber-400' : 'text-amber-700') : subtle}`}>
                  {satRatio > 0.7
                    ? t(
                        `Very high calm plateau (${Math.round(satRatio * 100)}%) · see Deep Details`,
                        `High-tone plateau (${Math.round(satRatio * 100)}%) · see Lab`,
                        `ACh receptor plateau (${Math.round(satRatio * 100)}%) · use V_index`
                      )
                    : baselineRmssd !== null && liveRmssd > 0
                      ? `Start ${baselineRmssd} ms (${liveRmssd - baselineRmssd >= 0 ? '+' : '-'}${Math.abs(Math.round(liveRmssd - baselineRmssd))} ms)`
                      : isSimulating
                        ? 'Simulated model stream'
                        : t('Beat-to-beat calming flexibility', 'Beat-to-beat vagal flexibility', 'Fast cholinergic modulation')}
                </span>
              </div>

              {/* 3. Breath Rhythm, Smoothness & Unified Pacer Zone Lock */}
              <div className="px-4 py-3.5 flex flex-col gap-1 min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                  <span className={`text-xs font-medium ${subtle}`}>
                    {t('Breath Rhythm', 'Breath Rhythm', 'Respiratory Carrier')}
                  </span>
                  <span className={`text-[11px] font-mono tabular-nums ${subtle}`}>
                    {gate.hasFreshSignal && beats.length >= 8
                      ? `${liveBrake.smoothnessPct}% smooth`
                      : 'Warming up'}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span className={`text-2xl font-mono font-semibold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {breathRateMeta.breathRateBpm > 0 ? breathRateMeta.breathRateBpm.toFixed(1) : '--'}
                  </span>
                  <span className={`text-xs font-mono ${subtle}`}>br/min</span>
                </div>
                <span className={`text-[11px] font-mono tabular-nums leading-snug break-words ${subtle}`}>
                  {lastZoneLockPct !== null && isLinkedPacerActive
                    ? `Zone lock ${lastZoneLockPct}% · ${breathSourceTag ?? `Target ${targetCadenceBpm.toFixed(1)}`}`
                    : breathSourceTag
                      ? `${breathSourceTag} · Target ${targetCadenceBpm.toFixed(1)}`
                      : currentBest.bestScore > 0
                        ? `Best ${currentBest.bestScore} pts · ${currentBest.bestStreak} streak`
                        : `Target ${targetCadenceBpm.toFixed(1)} br/min`}
                </span>
              </div>
            </div>
          );
        })()}

        {/* Row 4: End-of-Round Summary Panel with Previous-Round Deltas & Hardware Persistence Status */}
        {gameMode === 'SUMMARY' && summary && (() => {
          const scoreDelta = prevSummary ? formatSignedDelta(summary.score - prevSummary.score, 0, ' pts') : null;
          const dropDelta = prevSummary ? formatSignedDelta(summary.meanDropBpm - prevSummary.meanDropBpm, 1, ' bpm') : null;
          const rmssdDelta = prevSummary ? formatSignedDelta(summary.meanRmssd - prevSummary.meanRmssd, 0, ' ms') : null;
          const smoothDelta = prevSummary ? formatSignedDelta(summary.meanSmoothness - prevSummary.meanSmoothness, 0, '%') : null;

          return (
            <div
              className={`rounded-xl border p-4 flex flex-col gap-3 min-w-0 ${
                isDarkMode ? 'bg-[#0b1320] border-teal-500/35' : 'bg-teal-50/70 border-teal-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold min-w-0">
                  <Trophy size={15} className={summary.isNewBest ? (isDarkMode ? 'text-amber-400' : 'text-amber-600') : (isDarkMode ? 'text-teal-400' : 'text-teal-700')} />
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.drillLabel} Complete
                  </span>
                  <span className={`text-xs font-normal ${subtle}`}>
                    · {summary.durationSec}s · ~{summary.approxBeats} beats
                  </span>
                  {summary.isNewBest && (
                    <span className={`text-xs font-semibold ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                      · New Personal Best
                    </span>
                  )}
                  {summary.demoUnsaved && (
                    <span className={`text-[11px] font-mono font-normal ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                      · {isSimulating ? 'Demo mode (PR not saved)' : isConnected === false ? 'Sensor disconnected (PR not saved)' : 'SQI gated (PR not saved)'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => startDrill(summary.drillId)}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <RotateCcw size={12} />
                    <span>Play Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={saveToMemory}
                    disabled={savedToMemory || !canSaveHardwareNow || summary.demoUnsaved}
                    title={
                      !canSaveHardwareNow || summary.demoUnsaved
                        ? 'Connect a live hardware sensor with clean signal quality to save to Coherence Memory'
                        : 'Save round to Coherence Memory'
                    }
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                      isDarkMode
                        ? 'border-slate-700 text-slate-200 hover:border-teal-500/50'
                        : 'border-slate-300 text-slate-700 hover:border-teal-500'
                    }`}
                  >
                    {savedToMemory ? <Check size={12} /> : <Save size={12} />}
                    <span>
                      {savedToMemory
                        ? 'Saved'
                        : !canSaveHardwareNow || summary.demoUnsaved
                          ? 'Live Sensor Only'
                          : 'Save'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={exportCsv}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap ${
                      isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    <Download size={12} />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportJson}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap ${
                      isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    <Download size={12} />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGameMode('FREE_SURF')}
                    className={`p-1 ${subtle} hover:text-slate-200`}
                    aria-label="Close round summary"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t text-xs font-mono tabular-nums ${isDarkMode ? 'border-slate-800/60' : 'border-teal-200/80'}`}>
                <div className="min-w-0">
                  <span className={`${subtle} block font-sans text-[11px]`}>Final Score</span>
                  <span className={`text-base font-semibold ${summary.isNewBest ? (isDarkMode ? 'text-amber-400' : 'text-amber-700') : isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                    {summary.score} pts
                  </span>
                  {scoreDelta && (
                    <span className={`block text-[10px] ${summary.score >= (prevSummary?.score ?? 0) ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700') : subtle}`}>
                      {scoreDelta} vs last
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <span className={`${subtle} block font-sans text-[11px]`}>Catches · Zone Lock</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.catches} ({summary.bestStreak}x) · {summary.meanZoneLockPct !== null ? `${Math.round(summary.meanZoneLockPct)}%` : 'unguided'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className={`${subtle} block font-sans text-[11px]`}>Avg / Peak Drop</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    -{summary.meanDropBpm.toFixed(1)} / -{summary.maxDropBpm.toFixed(1)} bpm
                  </span>
                  {dropDelta && (
                    <span className={`block text-[10px] ${summary.meanDropBpm >= (prevSummary?.meanDropBpm ?? 0) ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700') : subtle}`}>
                      {dropDelta} vs last
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <span className={`${subtle} block font-sans text-[11px]`}>Avg Calm Reserve</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.meanRmssd > 0 ? `${summary.meanRmssd.toFixed(0)} ms` : '--'}
                  </span>
                  {rmssdDelta && (
                    <span className={`block text-[10px] ${summary.meanRmssd >= (prevSummary?.meanRmssd ?? 0) ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700') : subtle}`}>
                      {rmssdDelta} vs last
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <span className={`${subtle} block font-sans text-[11px]`}>Smoothness · Rhythm</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.meanSmoothness.toFixed(0)}% · {summary.meanBreathRate > 0 ? `${summary.meanBreathRate.toFixed(1)} br/m` : '--'}
                  </span>
                  {smoothDelta && (
                    <span className={`block text-[10px] ${summary.meanSmoothness >= (prevSummary?.meanSmoothness ?? 0) ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700') : subtle}`}>
                      {smoothDelta} smooth vs last
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Row 5: Collapsible Lab Telemetry Drawer (Collapsed by default - zero clutter on Play surface) */}
        <div
          className={`rounded-xl border transition-colors min-w-0 ${
            isDarkMode ? 'bg-[#080d16] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setLabOpen(o => !o)}
            aria-expanded={labOpen}
            className={`w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left transition-colors rounded-xl ${
              isDarkMode ? 'hover:bg-slate-800/30' : 'hover:bg-slate-100/80'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <span className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                <FlaskConical size={13} className={isDarkMode ? 'text-teal-400' : 'text-teal-700'} />
                <span>{t('Deep Calming Details', 'Lab Telemetry', 'Ventral Gate & PRSA Lab')}</span>
              </span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className={`text-[11px] font-mono tabular-nums leading-snug break-words ${subtle}`}>
                {isIntuitive ? (
                  <>
                    Braking Power {prsaReady ? `${dc.toFixed(1)} ms` : `calibrating ${anchors}/${PRSA_PROVISIONAL_ANCHORS}`}
                    {' · '}Speed-Up Pull {prsaReady ? `${ac.toFixed(1)} ms` : '--'}
                  </>
                ) : (
                  <>
                    DC {prsaReady ? `${dc.toFixed(1)} ms` : `calibrating ${anchors}/${PRSA_PROVISIONAL_ANCHORS}`}
                    {' · '}AC {prsaReady ? `${ac.toFixed(1)} ms` : '--'}
                    {bivariateAutonomic?.ready ? ` · V_index ${bivariateAutonomic.vIndex.toFixed(2)}` : ''}
                    {prsaStage === 'PROVISIONAL' ? ' (provisional)' : ''}
                  </>
                )}
              </span>
            </div>
            <span className={`inline-flex items-center gap-1 text-[11px] shrink-0 ${subtle}`}>
              <span>{labOpen ? 'Hide' : 'Inspect'}</span>
              {labOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {labOpen && (
            <div className={`px-4 pb-4 pt-3 flex flex-col gap-4 border-t min-w-0 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
              {/* PRSA DC / AC Waveform with Zero-Overlap HTML Header & Footer Legend */}
              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[11px] font-mono">
                  <span className={`font-medium ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    {t(
                      'Average Heartbeat Slowing vs Speed-Up Curve',
                      'PRSA RR Average · Shaded = Bauer 4-Beat Window (-2..+1)',
                      'Phase-Rectified Ventral Deceleration vs Sympathetic Acceleration'
                    )}
                  </span>
                  <span className={`tabular-nums text-[10px] ${subtle}`}>
                    {prsaStage === 'CALIBRATING'
                      ? `Calibrating · ${anchors}/${PRSA_PROVISIONAL_ANCHORS} anchors (~${estPrsaSecLeft}s)`
                      : `${anchors} anchors (${prsaStage.toLowerCase()})`}
                  </span>
                </div>

                <div className={`w-full h-44 rounded-lg border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'}`}>
                  <CanvasStage
                    mode="continuous"
                    maxFps={60}
                    onDraw={handleDrawPrsa}
                    isMinimized={isHidden || !labOpen}
                    isPowered={isPowered}
                    ariaLabel="PRSA deceleration and acceleration capacity curves"
                  />
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10px] font-mono ${subtle}`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={isDarkMode ? 'text-teal-300' : 'text-teal-700'}>
                      -- {t('Slowing (Calming Brake)', 'DC (Deceleration)', 'DC (Ventral Brake)')}
                    </span>
                    <span className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}>
                      - - {t('Speed-Up (Rev Pull)', 'AC (Acceleration)', 'AC (Sympathetic Pull)')}
                    </span>
                  </div>
                  <span>t = 0 (+/-{PRSA_HALF_WINDOW} beats)</span>
                </div>
              </div>

              {/* Context-Aware Bauer Resting vs. Paced Calibration Gauge */}
              <div className="flex flex-col gap-2 min-w-0">
                <div className={`flex flex-wrap items-baseline justify-between gap-2 text-[11px] font-mono ${subtle}`}>
                  <span>
                    {usePacedDcScale
                      ? t(
                          `Calming Brake Scale · Slow Breathing (0-${dcScaleMax} ms)`,
                          `Deceleration Capacity · Paced Breathing Scale (0-${dcScaleMax} ms)`,
                          `Paced Cholinergic DC Scale (0-${dcScaleMax} ms)`
                        )
                      : t(
                          'Resting Calming Brake Reference (0-12 ms)',
                          'Bauer 2006 Resting Reference (0-12 ms)',
                          'Bauer Resting Risk Stratification (0-12 ms)'
                        )}
                  </span>
                  <span className="tabular-nums">
                    {prsaReady ? (
                      <span className={isDarkMode ? 'text-teal-300 font-semibold' : 'text-teal-700 font-semibold'}>
                        {dc.toFixed(1)} ms
                      </span>
                    ) : hasPreliminaryDc ? (
                      <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>est. {dc.toFixed(1)} ms</span>
                    ) : (
                      <span>-- ms</span>
                    )}
                    {' · '}
                    {anchors} anchors ·{' '}
                    {prsaStage === 'SETTLED'
                      ? 'settled'
                      : prsaStage === 'PROVISIONAL'
                        ? `provisional (${anchors}/${PRSA_SETTLED_ANCHORS})`
                        : `calibrating (${anchors}/${PRSA_PROVISIONAL_ANCHORS})`}
                  </span>
                </div>

                {/* Unclipped track container so live indicator thumb & calibration progress are always visible */}
                <div className="relative py-1.5">
                  <div
                    className={`relative h-2.5 rounded-full overflow-hidden flex ${
                      isDarkMode ? 'bg-slate-900/90' : 'bg-slate-200/80'
                    }`}
                  >
                    {usePacedDcScale ? (
                      <>
                        <div style={{ width: `${(4.5 / dcScaleMax) * 100}%`, background: 'rgba(224,122,138,0.42)' }} />
                        <div style={{ width: `${(20.5 / dcScaleMax) * 100}%`, background: 'rgba(217,178,106,0.42)' }} />
                        <div style={{ width: `${(35 / dcScaleMax) * 100}%`, background: 'rgba(56,189,248,0.36)' }} />
                        <div style={{ flex: 1, background: 'rgba(45,212,191,0.44)' }} />
                      </>
                    ) : (
                      <>
                        <div style={{ width: `${(2.5 / 12) * 100}%`, background: 'rgba(224,122,138,0.45)' }} />
                        <div style={{ width: `${(2.0 / 12) * 100}%`, background: 'rgba(217,178,106,0.45)' }} />
                        <div style={{ flex: 1, background: 'rgba(45,212,191,0.42)' }} />
                      </>
                    )}

                    {!prsaReady && (
                      <div
                        className="absolute bottom-0 left-0 h-[2px] bg-teal-400/90 transition-[width] duration-300"
                        style={{ width: `${calibPct}%` }}
                      />
                    )}
                  </div>

                  {(prsaReady || hasPreliminaryDc) && (
                    <div
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none"
                      style={{
                        left: `${dcMarkerPct}%`,
                        transition: 'left 450ms cubic-bezier(0.16, 1, 0.3, 1)'
                      }}
                    >
                      <div
                        className={`h-4 w-4 rounded-full border-2 shadow-sm ${
                          prsaReady
                            ? isDarkMode
                              ? 'bg-teal-300 border-slate-950'
                              : 'bg-teal-600 border-white'
                            : isDarkMode
                              ? 'bg-slate-200/80 border-slate-950'
                              : 'bg-slate-600/80 border-white'
                        }`}
                      />
                    </div>
                  )}
                </div>

                {/* Wrapping Zero-Overlap Scale Legend */}
                {usePacedDcScale ? (
                  <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono tabular-nums ${subtle}`}>
                    <span>0 - 4.5 ms resting ref</span>
                    <span>25 ms moderate</span>
                    <span>60 ms strong</span>
                    <span>{dcScaleMax} ms max</span>
                  </div>
                ) : (
                  <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono tabular-nums ${subtle}`}>
                    <span>0 - 2.5 ms low</span>
                    <span>2.5 - 4.5 ms moderate</span>
                    <span>4.5 - 12 ms healthy resting</span>
                  </div>
                )}
              </div>

              {/* ACh Receptor Saturation Warning */}
              {bivariateAutonomic?.ready && satRatio > 0.7 && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                    isDarkMode ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
                  }`}
                >
                  <strong>
                    {t(
                      `High Resting Calm Plateau (${Math.round(satRatio * 100)}%):`,
                      `ACh Receptor Saturation Plateau (${Math.round(satRatio * 100)}%):`,
                      `Sinoatrial Muscarinic Saturation (${Math.round(satRatio * 100)}%):`
                    )}
                  </strong>{' '}
                  {t(
                    'Very strong resting relaxation can flatten raw beat-to-beat numbers; rely on the Linear Calm Reserve reading below.',
                    'Very high resting vagal tone can flatten raw RMSSD; rely on Kiviniemi V_index (82%-92% linear RR window) below.',
                    'High tonic acetylcholine saturates sinoatrial M2 receptors and compresses raw RMSSD; evaluate Kiviniemi V_index inside the unsaturated 82%-92% RR regime.'
                  )}
                </div>
              )}

              {/* Clinical & Research Metrics Grid (Honest Provenance + Full Tri-Lens Parity) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <MetricReadout
                  label={t('Calming Brake Power', 'Decel Capacity (DC)', 'Ventral DC (Bauer)')}
                  value={prsaReady ? dc.toFixed(1) : '--'}
                  unit="ms"
                  sublabel={prsaReady ? `${anchors} anchors · ${prsaStage.toLowerCase()}` : `needs ${PRSA_PROVISIONAL_ANCHORS} anchors`}
                  provenance={directProvenance}
                  accentColor={isDarkMode ? '#2dd4bf' : '#0f766e'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={t('Speed-Up Pull', 'Accel Capacity (AC)', 'Sympathetic AC')}
                  value={prsaReady ? ac.toFixed(1) : '--'}
                  unit="ms"
                  sublabel={t('heart speed-up pull (< 0)', 'sympathetic pull (normally < 0)', 'acceleratory capacity (< 0)')}
                  provenance={directProvenance}
                  accentColor={isDarkMode ? '#d9b26a' : '#b45309'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={t('Breath Wave Size', 'RSA Amplitude', 'RSA Modulation Depth')}
                  value={gate.hasFreshSignal && rsa.amplitudeMs > 0 ? rsa.amplitudeMs.toFixed(0) : '--'}
                  unit="ms"
                  sublabel={
                    gate.hasFreshSignal && rsa.cycles.length > 0
                      ? `${rsa.amplitudeBpm.toFixed(1)} bpm · ${rsa.cycles.length} cycles`
                      : 'warming up · awaiting first breath cycle'
                  }
                  provenance={directProvenance}
                  accentColor={isDarkMode ? '#38bdf8' : '#0369a1'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={t('Relative Flexibility', 'Vagal Index', 'Normalized Vagal Gain')}
                  value={gate.hasFreshSignal && beats.length >= 10 && vagalEfficiency > 0 ? vagalEfficiency.toFixed(1) : '--'}
                  unit="%"
                  sublabel={t('calm reserve vs beat spacing', 'RMSSD / mean RR', 'CV-normalized vagal reserve')}
                  provenance={directProvenance}
                  accentColor={isDarkMode ? '#8fa6d8' : '#3b5998'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={t('Breath-Heart Sensitivity', 'RSA-RR Slope', 'Porges Vagal Efficiency')}
                  value={gate.hasFreshSignal && rsa.couplingSlope !== null ? rsa.couplingSlope.toFixed(2) : '--'}
                  unit="ms/ms"
                  sublabel={
                    gate.hasFreshSignal && rsa.couplingSlope !== null
                      ? `R^2 ${(rsa.couplingR2 ?? 0).toFixed(2)} · ${rsa.cycles.length} breaths`
                      : `needs ${RSA_MIN_CYCLES_FOR_SLOPE} breaths`
                  }
                  provenance="MODEL"
                  accentColor={isDarkMode ? '#a78bcf' : '#6d28d9'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={t('Linear Calm Reserve', 'Kiviniemi V_index', 'Unsaturated V_index')}
                  value={gate.hasFreshSignal && bivariateAutonomic?.ready ? bivariateAutonomic.vIndex.toFixed(2) : '--'}
                  unit="ln"
                  sublabel={
                    gate.hasFreshSignal && bivariateAutonomic?.ready
                      ? `PLF ${bivariateAutonomic.plfHz.toFixed(3)} Hz · sat ${Math.round(satRatio * 100)}%`
                      : 'calibrating · needs ~60 beats'
                  }
                  provenance="MODEL"
                  accentColor={isDarkMode ? '#2dd4bf' : '#0f766e'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={t('Rhythm Harmony', 'Coumel Harmony', 'Coumel HR-HRV Coupling')}
                  value={gate.hasFreshSignal && bivariateAutonomic?.ready ? bivariateAutonomic.coumelHarmonyR.toFixed(2) : '--'}
                  unit="r"
                  sublabel={
                    gate.hasFreshSignal && bivariateAutonomic?.ready
                      ? `slope ${bivariateAutonomic.coumelHarmonySlope.toFixed(2)} · CV ${bivariateAutonomic.coumelCvPct.toFixed(1)}%`
                      : 'calibrating · needs ~60 beats'
                  }
                  provenance="MODEL"
                  accentColor={isDarkMode ? '#38bdf8' : '#0369a1'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={t('Fast vs Slow Sway', 'ATREC SO / LO', 'ATREC Beat-Domain Ratio')}
                  value={
                    gate.hasFreshSignal && bivariateAutonomic?.ready
                      ? `${bivariateAutonomic.atrecSoMs.toFixed(0)} / ${bivariateAutonomic.atrecLoMs.toFixed(0)}`
                      : '-- / --'
                  }
                  unit="ms"
                  sublabel={
                    gate.hasFreshSignal && bivariateAutonomic?.ready
                      ? `ratio ${bivariateAutonomic.atrecRatio.toFixed(2)}`
                      : 'calibrating · needs ~60 beats'
                  }
                  provenance="EXPLORATORY"
                  accentColor={isDarkMode ? '#a78bcf' : '#6d28d9'}
                  isDarkMode={isDarkMode}
                />
              </div>

              <DualLensPanel
                laymanTitle="Testing Your Body's Built-In Calming Brake Pedal"
                laymanBody="Your vagus nerve acts like a fast, gentle brake pedal that slows your heart down on every exhale so you do not stay stuck in fight-or-flight. Linking the Breath Pacer projects each exhale window directly onto your live heart wave so you can train smooth, effortless slowing."
                laymanTakeaway="Intuitive cue: Smooth, slightly longer exhales create deeper, cleaner waves and stronger recovery."
                classicalTitle="Bauer PRSA, Kiviniemi V_index, Coumel Harmony & ATREC"
                classicalBody="PRSA separates vagal deceleration (DC) from sympathetic acceleration (AC). Provisional live estimates unlock at 20 deceleration anchors (~45 s) and settle at 60+ anchors. Bauer's 2.5 / 4.5 ms clinical thresholds were calibrated on 24-hour resting Holter recordings - slow paced breathing (<9 br/min) naturally elevates DC well above 10 ms. At very high resting vagal tone, sinoatrial ACh receptors saturate so raw RMSSD flattens; Kiviniemi's V_index evaluates vagal modulation inside the linear 82%-92% max RR window."
                classicalFormula="DC = [X(0)+X(1)-X(-1)-X(-2)]/4 · V_index = ln(HF_linear_window) · ATREC SO(2-4b) vs LO(8-15b)"
                frontierTitle="Cholinergic Anti-Inflammatory Reflex & Ventral Damping Gate"
                frontierBody="Efferent vagus fibers modulate both the sinoatrial node and splenic alpha-7 nAChR macrophage receptors (Tracey's Cholinergic Anti-Inflammatory Reflex), dampening systemic cytokine cascades. Smooth exhale deceleration and unsaturated V_index reflect an agile ventral vagal brake."
                frontierCitation="Bauer et al. (2006) Lancet · Kiviniemi et al. (2004) · Coumel (1995) · Tracey (2002) Nature"
                isDarkMode={isDarkMode}
              />
            </div>
          )}
        </div>
      </div>
      )}
    </ModuleWrapper>
  );
};
