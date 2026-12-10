import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { useLens } from '../shared/DualLensCard';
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
  cleanBeats,
  computeCoherence,
  computeLiveBrakeState,
  computePrsa,
  computeRmssd,
  computeRsa
} from './vagalDynamicsAnalytics';
import {
  DRILL_CONFIGS,
  DrillId,
  GameMode,
  PersonalBestsMap,
  alignPacerForCountdown,
  consumeBreathZoneLockPct,
  createWaveSurferAnimState,
  drawEmpiricalTachogramCanvas,
  loadPersonalBests,
  resetWaveSurferAnimState,
  savePersonalBests
} from './vagal/waveSurferEngine';
import { IntuitiveRoundSummary, VagalIntuitiveBento } from './vagal/VagalIntuitiveBento';
import { VagalEmpiricalBento } from './vagal/VagalEmpiricalBento';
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
  /** Optional beat artifact fraction (0..1); >0.20 triggers SQI protection notice & pauses streaks/PRs. */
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

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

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

  // ---- Protocol & Deep-Threshold Streak State ----
  const [drillId, setDrillId] = useState<DrillId>('RESONANCE');
  const [drillDurationSec, setDrillDurationSec] = useState<number>(120);
  const [customCadenceBpm, setCustomCadenceBpm] = useState<number | null>(null);
  const [gameMode, setGameMode] = useState<GameMode>('FREE_SURF');
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [remainingSec, setRemainingSec] = useState<number>(120);
  const [deepStreak, setDeepStreak] = useState(0);
  const [bestDeepStreakRun, setBestDeepStreakRun] = useState(0);
  const [catches, setCatches] = useState(0);
  const [maxDropRun, setMaxDropRun] = useState(0);
  const [lastZoneLockPct, setLastZoneLockPct] = useState<number | null>(null);
  const [summary, setSummary] = useState<IntuitiveRoundSummary | null>(null);
  const [prevSummary, setPrevSummary] = useState<IntuitiveRoundSummary | null>(null);
  const [savedToMemory, setSavedToMemory] = useState(false);
  const [bests, setBests] = useState<PersonalBestsMap>(() => loadPersonalBests());
  const [baselineRmssd, setBaselineRmssd] = useState<number | null>(null);

  // ---- Opt-In Chimes & Sound Studio Synchronization ----
  const [chimesOn, setChimesOn] = useState(false);
  const [isDroneOn, setIsDroneOn] = useState<boolean>(() => vagalDynamicsAudio.isDroneActive());
  const [isSoundActive, setIsSoundActive] = useState<boolean>(() => vagalDynamicsAudio.isSoundscapeActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4000);
  }, []);

  useEffect(() => vagalDynamicsAudio.subscribeDrone(setIsDroneOn), []);
  useEffect(() => vagalDynamicsAudio.subscribeSoundscape(setIsSoundActive), []);

  useEffect(() => {
    return audioArbiter.subscribeMute(muted => {
      if (muted) {
        setChimesOn(false);
        setIsDroneOn(false);
      }
    });
  }, []);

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

  // ---- Active Protocol Config ----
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

  const prevBeatsRef = useRef<number[]>([]);
  const totalBeatsSeenRef = useRef<number>(0);
  const drillBeatsRef = useRef<number[]>([]);
  const lastBeatWallMsRef = useRef<number>(0);
  const [totalBeatsSeen, setTotalBeatsSeen] = useState<number>(0);
  const [elapsedSinceLastBeatMs, setElapsedSinceLastBeatMs] = useState<number>(0);

  const tachogramAnimRef = useRef(createWaveSurferAnimState());
  const prsaFluidRef = useRef({
    dc: new SpectrumFluid({ omega: 4.8 }),
    ac: new SpectrumFluid({ omega: 4.8 }),
    minC: NaN,
    maxC: NaN,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    grid: new Float32Array(0)
  });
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

  useEffect(() => {
    if (beats.length === 0) {
      prevBeatsRef.current = [];
      totalBeatsSeenRef.current = 0;
      drillBeatsRef.current = [];
      lastBeatWallMsRef.current = 0;
      lastTroughSigRef.current = '';
      lastCatchTimeRef.current = 0;
      zoneLockSamplesRef.current = [];
      resetWaveSurferAnimState(tachogramAnimRef.current);
      prsaFluidRef.current.dc.reset();
      prsaFluidRef.current.ac.reset();
      prsaFluidRef.current.minC = NaN;
      prsaFluidRef.current.maxC = NaN;
      setTotalBeatsSeen(0);
      setElapsedSinceLastBeatMs(0);
      setBaselineRmssd(null);
      setLastZoneLockPct(null);
      setDeepStreak(0);
      setBestDeepStreakRun(0);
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

  useEffect(() => {
    setBaselineRmssd(null);
    setLastZoneLockPct(null);
    setDeepStreak(0);
    setBestDeepStreakRun(0);
    lastTroughSigRef.current = '';
  }, [isSimulating]);

  useEffect(() => {
    if (gate.signalNoisy) setDeepStreak(0);
  }, [gate.signalNoisy]);

  useEffect(() => {
    if (isHidden || !isPowered) return;
    const iv = window.setInterval(() => {
      if (lastBeatWallMsRef.current > 0) {
        setElapsedSinceLastBeatMs(Math.max(0, performance.now() - lastBeatWallMsRef.current));
      }
    }, 1000);
    return () => window.clearInterval(iv);
  }, [isHidden, isPowered]);

  // ---- Analytics on True Beat-to-Beat RR ----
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
  const fallbackCoherence = useMemo(
    () => (typeof coherenceScore === 'number' && Number.isFinite(coherenceScore) ? null : computeCoherence(beats)),
    [beats, coherenceScore]
  );
  const localRmssd = useMemo(() => computeRmssd(beats.slice(-60)), [beats]);
  const liveBrake = useMemo(
    () => computeLiveBrakeState(beats, rsa, targetCadenceBpm, totalBeatsSeen),
    [beats, rsa, targetCadenceBpm, totalBeatsSeen]
  );

  // Feed rich live autonomic steering vector to Sound Studio whenever audio is active
  useEffect(() => {
    if ((!isDroneOn && !isSoundActive) || isHidden || !isPowered) return;
    const brakePower = gate.canScoreCatch ? liveBrake.brakeIntensity : 0;
    const smoothVal = gate.hasFreshSignal ? liveBrake.smoothnessPct : 50;
    const phaseLock =
      lastZoneLockPct !== null ? lastZoneLockPct / 100 : (liveBrake.cadenceLockPct || 50) / 100;
    vagalDynamicsAudio.updateDrone({
      brakeIntensity: brakePower,
      smoothnessPct: smoothVal,
      phaseLock01: phaseLock,
      rrIntervalMs: beats.length > 0 ? beats[beats.length - 1] : undefined,
      sqiClean: !gate.signalNoisy && gate.hasFreshSignal
    });
  }, [
    isDroneOn,
    isSoundActive,
    isHidden,
    isPowered,
    gate.canScoreCatch,
    gate.hasFreshSignal,
    gate.signalNoisy,
    liveBrake.brakeIntensity,
    liveBrake.smoothnessPct,
    liveBrake.cadenceLockPct,
    lastZoneLockPct,
    beats
  ]);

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

  const runStatsRef = useRef({
    deepStreak: 0,
    bestDeepStreak: 0,
    catches: 0,
    maxDrop: 0
  });
  runStatsRef.current = {
    deepStreak,
    bestDeepStreak: bestDeepStreakRun,
    catches,
    maxDrop: maxDropRun
  };

  // Detect each newly completed exhale trough & track uniform Deep Threshold Streaks (-deepDropBpm)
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
    const rawZoneLockPct = hasZoneGuide ? consumeBreathZoneLockPct(tachogramAnimRef.current) : null;
    if (rawZoneLockPct !== null) {
      setLastZoneLockPct(rawZoneLockPct);
      if (gameMode === 'PLAYING') {
        zoneLockSamplesRef.current.push(rawZoneLockPct);
      }
    }

    const smoothFloor = activeDrill.id === 'STEADY_GLIDE' ? 62 : 44;
    const smoothOk = liveBrake.smoothnessPct >= smoothFloor;
    const isDeep = smoothOk && trough.dropBpm >= activeDrill.deepDropBpm;

    if (isDeep) {
      const nextStreak = runStatsRef.current.deepStreak + 1;
      setDeepStreak(nextStreak);
      if (gameMode === 'PLAYING') {
        setBestDeepStreakRun(prev => Math.max(prev, nextStreak));
        setCatches(c => c + 1);
        setMaxDropRun(prev => Math.max(prev, trough.dropBpm));
      }
      if (chimesOn && !isHidden && isPowered) {
        vagalDynamicsAudio.playCatchChime(Math.min(5, 1 + Math.floor(nextStreak / 2)), true);
      }
    } else {
      setDeepStreak(0);
      if (gameMode === 'PLAYING' && smoothOk && trough.dropBpm >= activeDrill.minDropBpm) {
        setCatches(c => c + 1);
        setMaxDropRun(prev => Math.max(prev, trough.dropBpm));
        if (chimesOn && !isHidden && isPowered) {
          vagalDynamicsAudio.playCatchChime(1, false);
        }
      }
    }
  }, [
    gate.canScoreCatch,
    liveBrake.latestExhaleTrough,
    liveBrake.smoothnessPct,
    gameMode,
    activeDrill,
    chimesOn,
    isHidden,
    isPowered,
    readLinkedPacer
  ]);

  // ---- Protocol Timer & Telemetry Sampler ----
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

      // Real-Hardware-Only Persistence
      const canSaveHardware =
        !isSimulatingRef.current && isConnectedRef.current !== false && !gateRef.current.signalNoisy;
      const isNewBest =
        canSaveHardware && stats.bestDeepStreak > 0 && stats.bestDeepStreak > bests[selectedDrill].bestStreak;

      if (canSaveHardware && buf.length > 0) {
        setBests(prev => {
          const cur = prev[selectedDrill];
          const updated: PersonalBestsMap = {
            ...prev,
            [selectedDrill]: {
              bestScore: cur.bestScore,
              bestStreak: Math.max(cur.bestStreak, stats.bestDeepStreak),
              maxDropBpm: Math.max(cur.maxDropBpm, Number(peakDrop.toFixed(1))),
              sessionsCompleted: cur.sessionsCompleted + 1
            }
          };
          savePersonalBests(updated);
          return updated;
        });
      }

      const drillBeats = drillBeatsRef.current;
      const drillPrsa = computePrsa(drillBeats, true);
      const drillMeanDc = drillPrsa && drillPrsa.dcAnchors >= 5 ? drillPrsa.dc : null;
      const drillMeanAc = drillPrsa && drillPrsa.acAnchors >= 5 ? drillPrsa.ac : null;

      const nextSummary: IntuitiveRoundSummary = {
        drillId: selectedDrill,
        drillLabel: cfg.label,
        durationSec,
        approxBeats: drillBeats.length > 0 ? drillBeats.length : Math.round((durationSec * meanHr) / 60),
        score: 0,
        isNewBest,
        demoUnsaved: !canSaveHardware,
        catches: stats.catches,
        bestStreak: stats.bestDeepStreak,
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

  useEffect(() => {
    if (gameMode !== 'PLAYING') {
      pausedAtMsRef.current = null;
      return;
    }
    if (isHidden || !isPowered) {
      if (pausedAtMsRef.current === null) pausedAtMsRef.current = Date.now();
      return;
    }
    if (pausedAtMsRef.current !== null) {
      drillStartMsRef.current += Math.max(0, Date.now() - pausedAtMsRef.current);
      pausedAtMsRef.current = null;
    }
  }, [isHidden, isPowered, gameMode]);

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
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdownSec(c => c - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [gameMode, countdownSec, drillDurationSec, isHidden, isPowered, driveLinkedPacer, readLinkedPacer]);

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
    alignPacerForCountdown(tachogramAnimRef.current, nextCadence, 3);
    samplesRef.current = [];
    zoneLockSamplesRef.current = [];
    drillBeatsRef.current = [];
    pausedAtMsRef.current = null;
    setRemainingSec(drillDurationSec);
    setDeepStreak(0);
    setBestDeepStreakRun(0);
    setCatches(0);
    setMaxDropRun(0);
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
    if (gameMode !== 'PLAYING') setRemainingSec(sec);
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
      flashAudioNotice('Master audio is muted - unmute app audio to enable Sound Studio biofeedback.');
    }
  }, [flashAudioNotice]);

  // ---- Export & Coherence Memory ----
  const download = (content: string, type: string, ext: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vagal_brake_${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportJson = () =>
    summary && download(JSON.stringify({ round: summary, previous: prevSummary }, null, 2), 'application/json', 'json');

  const exportCsv = () => {
    if (!summary) return;
    const keys = Object.keys(summary) as (keyof IntuitiveRoundSummary)[];
    const rows = [summary, prevSummary].filter(Boolean) as IntuitiveRoundSummary[];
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
      note: `Vagal Brake (${summary.drillLabel}) · ${summary.bestStreak} deep streak · avg decel -${summary.meanDropBpm.toFixed(1)} bpm · DC ${dcStr}`
    });
    setSavedToMemory(true);
  };

  // ---- Empirical Clinical Tachogram 60 FPS Canvas Renderer ----
  const tachogramDrawRef = useRef({
    beats,
    lastBeatTime,
    liveBrake,
    activeDrill,
    targetCadenceBpm,
    gameMode,
    isDarkMode,
    reducedMotion,
    signalNoisy: gate.signalNoisy,
    isSignalStale: gate.isSignalStale
  });
  tachogramDrawRef.current = {
    beats,
    lastBeatTime,
    liveBrake,
    activeDrill,
    targetCadenceBpm,
    gameMode,
    isDarkMode,
    reducedMotion,
    signalNoisy: gate.signalNoisy,
    isSignalStale: gate.isSignalStale
  };

  const handleDrawTachogram = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const s = tachogramDrawRef.current;
      drawEmpiricalTachogramCanvas({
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
        isDarkMode: s.isDarkMode,
        reducedMotion: s.reducedMotion,
        anim: tachogramAnimRef.current,
        linkedPacer: readLinkedPacer(),
        signalNoisy: s.signalNoisy,
        isSignalStale: s.isSignalStale
      });
    },
    [readLinkedPacer]
  );

  // ---- Empirical PRSA DC/AC 60 FPS Canvas Renderer ----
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

    const padL = 36;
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
      ctx.fillText('Collecting deceleration anchors for PRSA...', width / 2, height / 2);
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

  const minsLeft = Math.floor(remainingSec / 60);
  const secsLeft = String(remainingSec % 60).padStart(2, '0');
  const satRatio = bivariateAutonomic?.ready ? bivariateAutonomic.vagalSaturationRatio : 0;
  const displayedHeaderDrop =
    gate.hasFreshSignal && liveBrake.brakeDropBpm > 0
      ? liveBrake.isBraking && liveBrake.activeDropBpm > 1
        ? liveBrake.activeDropBpm
        : liveBrake.brakeDropBpm
      : 0;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Vagal Brake',
        empirical: 'Vagal Brake & PRSA',
        frontier: 'Ventral Vagal Damping & PRSA'
      }}
      subtitle={
        isIntuitive
          ? gameMode === 'PLAYING'
            ? `${activeDrill.label} · ${deepStreak} deep streak`
            : gate.signalNoisy
              ? 'Signal noise - adjust strap gently'
              : gate.isSignalStale
                ? 'Waiting for heartbeat stream'
                : 'Exhale slow-down & nervous-system reserve'
          : gameMode === 'PLAYING'
            ? `${activeDrill.label} · ${minsLeft}:${secsLeft}`
            : gate.signalNoisy
              ? t('Signal noise - adjust strap', 'SQI gate active - clean NN required', 'Artifact gate active')
              : gate.isSignalStale
                ? t('Waiting for heartbeat stream', 'Heartbeat feed paused', 'Sinoatrial stream paused')
                : `${prsaReady ? `DC ${dc.toFixed(1)} ms · ` : ''}Exhale decel ${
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
          'Sound Studio · Calming Brake',
          'Sound Studio · Vagal Brake & PRSA',
          'Sound Studio · Ventral Vagal Steering'
        ),
        tuningSummary:
          gate.hasFreshSignal && liveBrake.brakeDropBpm > 0
            ? `Drop -${liveBrake.brakeDropBpm.toFixed(1)} bpm · ${liveBrake.smoothnessPct}% smooth`
            : 'Warming up'
      }}
      headerContent={
        <HeaderStatusReadout
          label={t('Calming Drop', 'Brake Drop', 'Vagal Drop')}
          value={displayedHeaderDrop > 0 ? `-${displayedHeaderDrop.toFixed(1)}` : '--'}
          unit="bpm"
          accentColor={statusColor}
        />
      }
    >
      {isIntuitive ? (
        <VagalIntuitiveBento
          beats={beats}
          lastBeatTime={lastBeatTime}
          liveBrake={liveBrake}
          liveRmssd={liveRmssd}
          baselineRmssd={baselineRmssd}
          vagalEfficiency={vagalEfficiency}
          vIndex={bivariateAutonomic?.ready ? bivariateAutonomic.vIndex : undefined}
          satRatio={satRatio}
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
          deepStreak={deepStreak}
          currentBest={currentBest}
          summary={summary}
          chimesOn={chimesOn}
          isSoundActive={isSoundActive}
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
        <VagalEmpiricalBento
          beatsCount={beats.length}
          liveBrake={liveBrake}
          liveRmssd={liveRmssd}
          baselineRmssd={baselineRmssd}
          dc={dc}
          ac={ac}
          anchors={anchors}
          prsaStage={prsaStage}
          prsaReady={prsaReady}
          rsa={rsa}
          vagalEfficiency={vagalEfficiency}
          bivariateAutonomic={bivariateAutonomic}
          breathRateBpm={breathRateMeta.breathRateBpm}
          breathSource={breathRateMeta.source}
          isPacedBreathing={isPacedBreathing}
          isLinkedPacerActive={isLinkedPacerActive}
          lastZoneLockPct={lastZoneLockPct}
          gate={gate}
          artifactRate={artifactRate}
          elapsedSinceLastBeatMs={elapsedSinceLastBeatMs}
          drillId={drillId}
          targetCadenceBpm={targetCadenceBpm}
          customCadenceBpm={customCadenceBpm}
          drillDurationSec={drillDurationSec}
          remainingSec={remainingSec}
          gameMode={gameMode}
          countdownSec={countdownSec}
          summary={summary}
          prevSummary={prevSummary}
          chimesOn={chimesOn}
          savedToMemory={savedToMemory}
          canSaveHardwareNow={canSaveHardwareNow}
          audioNotice={audioNotice}
          isSimulating={isSimulating}
          isConnected={isConnected}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onDrawPrsa={handleDrawPrsa}
          onDrawTachogram={handleDrawTachogram}
          onSelectDrill={handleSelectDrill}
          onNudgeCadence={handleNudgeCadence}
          onResetCadence={handleResetCadence}
          onSelectDuration={handleSelectDuration}
          onToggleLinkedPacer={handleToggleLinkedPacer}
          onToggleChimes={handleToggleChimes}
          onStartDrill={startDrill}
          onStopDrill={stopDrillEarly}
          onSaveToMemory={saveToMemory}
          onExportCsv={exportCsv}
          onExportJson={exportJson}
          onDismissSummary={() => setGameMode('FREE_SURF')}
          onDismissAudioNotice={() => setAudioNotice(null)}
        />
      )}
    </ModuleWrapper>
  );
};
