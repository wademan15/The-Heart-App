import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import type { CanvasDrawContext } from '../shared/CanvasStage';
import {
  GlobalLensContext,
  MetricProvenance,
  ScienceLens
} from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { TimeDilationIntuitiveBento } from './timeDilation/TimeDilationIntuitiveBento';
import { TimeDilationEmpiricalBento } from './timeDilation/TimeDilationEmpiricalBento';
import {
  buildTimeDilationIntuitiveCoaching,
  computeTimeDilationIntuitiveSummary
} from './timeDilation/timeDilationIntuitiveCanvas';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { audioArbiter } from '../../services/audioArbiter';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { fitBannerSegments, layoutHorizonCone } from '../../services/canvasText';
import {
  analyzeBentovStandingWave,
  AccSamplePoint,
  BentovAnalysisResult
} from '../../services/bentovDsp';
import { timeDilationAudio } from '../../services/time_dilationAudio';
import type { DiagnosticsMetrics } from '../../types';
import {
  ANALOG_WATCH_MS,
  CALM_COHERENCE_THRESHOLD,
  CardiacPhaseTrial,
  DrillMode,
  MAX_STORED_TRIALS,
  MIN_CARDIAC_PHASE_BIN_N,
  MIN_MARK_GUARD_MS,
  MIN_PEARSON_N,
  RunPhase,
  TimeDilationTrial,
  buildTrajectoryCache,
  classifyCardiacPhase,
  computeDilationMetrics,
  computeSessionInsights,
  computeTrialPhysiologySummary,
  evaluateTimeDilationPersistenceGuard,
  evaluateTimeDilationSignalState,
  formatTrialsCsv,
  parseStoredTrials,
  summarizeCardiacPhaseTrials
} from '../../services/time_dilationDsp';

export type { TimeDilationTrial } from '../../services/time_dilationDsp';

interface TimeDilationModuleProps {
  id: string;
  index: number;
  coherenceScore: number;
  bpm?: number;
  lastBeatTime?: number;
  rrIntervals?: number[];
  diagnostics?: DiagnosticsMetrics;
  accBuffer: React.MutableRefObject<AccSamplePoint[]>;
  bentovMetrics?: BentovAnalysisResult;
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
  pmdEcgActive?: boolean;
  isSimulating?: boolean;
  /** Optional live Polar H10 hardware connection state (blocks persistence when false) */
  isConnected?: boolean;
  /** Optional signal quality gate from beat sanitizer */
  epochRejected?: boolean;
  /** Optional fraction of rejected beats in recent epoch (0..1) */
  artifactRate?: number;
  /** Optional central Breath Pacer linkage (never duplicates a pacer internally) */
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
  /** Optional chest accelerometer respiratory rate (breaths/min) */
  chestRespBpm?: number;
}

/** Strictly opt-in audio layers: all start OFF on mount so zero surprise audio plays. */
interface TimeDilationAudioPrefs {
  thetaBed: boolean;
  trialChimes: boolean;
  spokenGuide: boolean;
}

interface CueNotice {
  title: string;
  detail: string;
  tone: 'amber' | 'cyan';
}

interface HistVectorCache {
  rad: number;
  magFrac: number;
  positive: boolean;
  alpha: number;
  sqiDegraded: boolean;
}

interface LensCopy {
  title: string;
  subtitle: string;
  headerLabel: string;
  coachingPrefix: string;
  audioProfileLabel: string;
  blindTab: string;
  analogTab: string;
  blindShort: string;
  analogShort: string;
  targetLabel: string;
  startButton: string;
  audioButton: string;
  canvasBannerIdle: string;
  canvasBannerActive: string;
  analogBannerIdle: string;
  expansionZone: string;
  compressionZone: string;
  horizonLabel: string;
  cardiacTitle: string;
  cardiacReadyHint: string;
  cardiacUnavailableHint: string;
  cardiacStartBtn: string;
  cardiacTapBtn: string;
  cardiacIbiLabel: string;
  cardiacSysLabel: string;
  cardiacDiaLabel: string;
  cardiacDeltaLabel: string;
}

const STORAGE_KEY = 'bio_time_dilation_trials_v1';

const LENS_COPY: Record<ScienceLens, LensCopy> = {
  INTUITIVE: {
    title: 'Time Perception',
    subtitle: 'Close your eyes and test whether deep calm stretches your sense of time',
    headerLabel: 'Feel',
    coachingPrefix: 'Inner Clock',
    audioProfileLabel: 'Calm Theta Tone (7.1 Hz)',
    blindTab: 'Stillness Timer',
    analogTab: 'Watch-Hand Drill',
    blindShort: 'Stillness',
    analogShort: 'Watch-Hand',
    targetLabel: 'Goal:',
    startButton: 'Start Test',
    audioButton: 'Voice & Sound',
    canvasBannerIdle: 'INNER CLOCK HORIZON · ABOVE = TIME STRETCHED · BELOW = TIME FLEW',
    canvasBannerActive: 'EYES CLOSED · PRESS SPACE WHEN IT FEELS COMPLETE',
    analogBannerIdle: 'SMOOTH SECOND-HAND DRILL (10s LAPS)',
    expansionZone: '+ Time Stretched (Felt Slower)',
    compressionZone: '- Time Flew By (Felt Faster)',
    horizonLabel: 'Real Clock (1.0x)',
    cardiacTitle: 'Heartbeat Timing Mini-Test (Squeeze vs. Rest)',
    cardiacReadyHint:
      'Tap once to start a 1-second guess and tap again when 1 second feels done. Compares guesses started during a heartbeat squeeze vs. the quiet rest between beats.',
    cardiacUnavailableHint:
      'Needs live Polar H10 ECG (or Demo Mode) with clean heartbeat timing to tell heartbeat squeeze from rest.',
    cardiacStartBtn: 'Start 1s Heartbeat Guess',
    cardiacTapBtn: 'Tap at 1.0 s',
    cardiacIbiLabel: 'Beat Gap',
    cardiacSysLabel: 'Squeeze Phase',
    cardiacDiaLabel: 'Rest Phase',
    cardiacDeltaLabel: 'Squeeze vs. Rest'
  },
  CLASSICAL: {
    title: 'Interval Production & Autonomic Time-Perception Lab',
    subtitle: 'Blind Interval Psychophysics · Internal Clock Ratio & Cardiac-Phase Timing',
    headerLabel: 'Ratio',
    coachingPrefix: 'Psychophysics',
    audioProfileLabel: '7.1 Hz Stereo Theta Bed',
    blindTab: 'Blind Production',
    analogTab: 'Analog 10s Laps',
    blindShort: 'Blind Production',
    analogShort: 'Analog 10s',
    targetLabel: 'Target:',
    startButton: 'Start Trial',
    audioButton: 'Audio & Voice',
    canvasBannerIdle: 'INTERNAL CLOCK HORIZON · ABOVE = UNDER-PRODUCTION (FELT SLOWER) · BELOW = OVER-PRODUCTION',
    canvasBannerActive: 'BLIND PRODUCTION ACTIVE · PRESS SPACE AT TARGET DURATION',
    analogBannerIdle: 'ANALOG ABSORPTION DRILL (10s LAPS)',
    expansionZone: '+ Under-Production (Time Felt Slower)',
    compressionZone: '- Over-Production (Time Felt Faster)',
    horizonLabel: 'Unity Clock (1.00x · 0°)',
    cardiacTitle: 'Intra-Beat Cardiac-Phase Timing (ec-Systole R+180-320 ms vs. ec-Diastole)',
    cardiacReadyHint:
      'Tap once to initiate a 1.0 s interval production and tap again when 1.0 s feels complete. Trial onset is tagged to live hardware R-peak cardiac phase and instantaneous IBI.',
    cardiacUnavailableHint:
      'Requires Polar H10 PMD ECG (or Simulator) with fresh R-peak timestamps and clean SQI. Offline or BLE-HRS-only jitter cannot resolve intra-beat systole vs. diastole.',
    cardiacStartBtn: 'Start 1.0 s Cardiac-Phase Trial',
    cardiacTapBtn: 'Tap at 1.0 s',
    cardiacIbiLabel: 'Instantaneous IBI',
    cardiacSysLabel: 'ec-Systole Ratio',
    cardiacDiaLabel: 'ec-Diastole Ratio',
    cardiacDeltaLabel: 'Systole - Diastole Δ'
  },
  FRONTIER: {
    title: 'Subjective Time-Dilation & ψ-Angle Lab',
    subtitle: 'Bentov Ch. 4 Spacetime Axis Rotation · Blind Interval & Analog Drills',
    headerLabel: 'ψ',
    coachingPrefix: 'Temporal Axis',
    audioProfileLabel: '7.1 Hz Theta Resonance Bed',
    blindTab: 'Blind Interval Test',
    analogTab: 'Analog Second-Hand',
    blindShort: 'Blind Interval',
    analogShort: 'Analog 10s',
    targetLabel: 'Target:',
    startButton: 'Start Trial',
    audioButton: 'Audio & Voice',
    canvasBannerIdle: 'BENTOV SPACETIME AXIS ROTATION · t_subj / t_obj = 1 / cos(ψ)',
    canvasBannerActive: 'BLIND INTERVAL ACTIVE · PRESS SPACE WHEN READY',
    analogBannerIdle: 'ANALOG ABSORPTION CLOCK (10s LAPS)',
    expansionZone: '+ Subjective Expansion (+ψ)',
    compressionZone: '- Time Compression (-ψ)',
    horizonLabel: 'Clock Horizon (t_obj · 0°)',
    cardiacTitle: 'Baroreceptor Cardiac-Phase Gate (ec-Systole R+180-320 ms vs. ec-Diastole)',
    cardiacReadyHint:
      'Tap once to launch a 1.0 s duration probe and tap again at perceived 1.0 s. Tests whether systolic baroreceptor discharge shifts subjective time differently than diastolic stillness.',
    cardiacUnavailableHint:
      'Requires Polar H10 PMD ECG (or Simulator) with fresh R-peaks and clean SQI to resolve systolic vs. diastolic interoceptive windows.',
    cardiacStartBtn: 'Start 1.0 s Phase Probe',
    cardiacTapBtn: 'Tap at 1.0 s',
    cardiacIbiLabel: 'Live Beat Period',
    cardiacSysLabel: 'Systolic Gate',
    cardiacDiaLabel: 'Diastolic Gate',
    cardiacDeltaLabel: 'Systole - Diastole Δ'
  }
};

function loadStoredTrials(): TimeDilationTrial[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    return parseStoredTrials(window.localStorage.getItem(STORAGE_KEY), MAX_STORED_TRIALS);
  } catch {
    return [];
  }
}

function writeStoredTrials(trials: TimeDilationTrial[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trials.slice(0, MAX_STORED_TRIALS)));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function describeTrialByLens(t: TimeDilationTrial, lens: ScienceLens): string {
  const errSec = t.objectiveSec - t.targetSec;
  const errSign = errSec >= 0 ? '+' : '';
  const sqiTag = t.sqiDegraded ? ' [SQI degraded]' : '';

  if (lens === 'INTUITIVE') {
    if (t.ratio >= 1.04) {
      return `${t.targetSec}s felt complete in ${t.objectiveSec.toFixed(1)} real seconds -- time stretched ${t.ratio.toFixed(2)}x wider inside (Calm ${t.meanCoherence}%).`;
    }
    if (t.ratio <= 0.96) {
      return `${t.objectiveSec.toFixed(1)} real seconds passed while ${t.targetSec}s felt done -- clock time flew by (${t.ratio.toFixed(2)}x, Calm ${t.meanCoherence}%).`;
    }
    return `Right on the clock -- ${t.objectiveSec.toFixed(1)} real seconds for a ${t.targetSec}s goal (Calm ${t.meanCoherence}%).`;
  }

  if (lens === 'CLASSICAL') {
    const dir =
      t.ratio >= 1.04
        ? 'under-production (time felt slower)'
        : t.ratio <= 0.96
          ? 'over-production (time felt faster)'
          : 'clock-aligned production';
    return `${t.objectiveSec.toFixed(1)}s elapsed for ${t.targetSec}s target (${errSign}${errSec.toFixed(1)}s, ratio ${t.ratio.toFixed(2)}x -- ${dir}) · Coh ${t.meanCoherence}%.${sqiTag}`;
  }

  if (t.ratio >= 1.04) {
    return `${t.objectiveSec.toFixed(1)}s elapsed for ${t.targetSec}s target (${t.ratio.toFixed(2)}x expansion, ψ = +${t.psiDeg.toFixed(1)}°) · Coh ${t.meanCoherence}% · 7 Hz ${t.meanPurity}%.${sqiTag}`;
  }
  if (t.ratio <= 0.96) {
    return `${t.objectiveSec.toFixed(1)}s elapsed for ${t.targetSec}s target (${t.ratio.toFixed(2)}x compression, ψ = ${t.psiDeg.toFixed(1)}°) · Coh ${t.meanCoherence}% · 7 Hz ${t.meanPurity}%.${sqiTag}`;
  }
  return `Near-unity calibration: ${t.objectiveSec.toFixed(1)}s vs ${t.targetSec}s (${t.ratio.toFixed(2)}x, ψ = ${t.psiDeg >= 0 ? '+' : ''}${t.psiDeg.toFixed(1)}°) · Coh ${t.meanCoherence}%.${sqiTag}`;
}

export const TimeDilationModule: React.FC<TimeDilationModuleProps> = ({
  id,
  index,
  coherenceScore,
  bpm = 0,
  lastBeatTime = 0,
  rrIntervals,
  diagnostics,
  accBuffer,
  bentovMetrics,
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
  isDarkMode = true,
  pmdEcgActive,
  isSimulating = false,
  isConnected,
  epochRejected = false,
  artifactRate = 0,
  isPacerRunning,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  chestRespBpm
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const isIntuitive = globalLens === 'INTUITIVE';
  const isClassical = globalLens === 'CLASSICAL';
  const copy = LENS_COPY[globalLens] ?? LENS_COPY.CLASSICAL;

  // Single unified Breath Pacer linkage (never spawns a duplicate pacer)
  const breathSnap = useDockedBreathSnapshot();
  const pacerActive = Boolean(isPacerRunning || breathSnap?.isRunning);
  const pacerActiveRef = useRef(pacerActive);
  pacerActiveRef.current = pacerActive;

  const [drillMode, setDrillMode] = useState<DrillMode>('BLIND_INTERVAL');
  const drillModeRef = useRef<DrillMode>('BLIND_INTERVAL');
  drillModeRef.current = drillMode;
  const [targetSec, setTargetSec] = useState<15 | 30 | 60>(30);
  const [runPhase, setRunPhase] = useState<RunPhase>('IDLE');
  const runPhaseRef = useRef<RunPhase>('IDLE');
  const isRunning = runPhase !== 'IDLE';

  // Keep persisted real-hardware trials strictly isolated from simulator & offline/noisy session trials
  const [savedTrials, setSavedTrials] = useState<TimeDilationTrial[]>(() => loadStoredTrials());
  const [simTrials, setSimTrials] = useState<TimeDilationTrial[]>([]);
  const [transientTrials, setTransientTrials] = useState<TimeDilationTrial[]>([]);
  const [transientIds, setTransientIds] = useState<Set<number>>(() => new Set());
  const [lastSaveBlockedNote, setLastSaveBlockedNote] = useState<string | null>(null);

  const activeTrials = useMemo(() => {
    if (isSimulating) return simTrials;
    if (transientTrials.length === 0) return savedTrials;
    return [...transientTrials, ...savedTrials].slice(0, MAX_STORED_TRIALS);
  }, [isSimulating, simTrials, transientTrials, savedTrials]);

  // Opt-in audio state: strictly ALL OFF on mount
  const [audioPrefs, setAudioPrefs] = useState<TimeDilationAudioPrefs>({
    thetaBed: false,
    trialChimes: false,
    spokenGuide: false
  });
  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;

  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [showVoiceStudio, setShowVoiceStudio] = useState(false);
  const [analogDimAfter10s, setAnalogDimAfter10s] = useState(true);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [cueNotice, setCueNotice] = useState<CueNotice | null>(null);
  const cueNoticeTimerRef = useRef<number | null>(null);

  // Freshness & warmup clock (paused when hidden or powered off)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const freshSinceMsRef = useRef<number>(0);
  const prevFreshRef = useRef<boolean>(false);

  useEffect(() => {
    if (isHidden || !isPowered) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered]);

  useEffect(() => {
    if (!isHidden && isPowered && lastBeatTime > 0) {
      setNowMs(Date.now());
    }
  }, [lastBeatTime, bpm, isHidden, isPowered]);

  const signalState = useMemo(
    () =>
      evaluateTimeDilationSignalState({
        nowMs,
        bpm,
        lastBeatTime,
        coherenceScore,
        freshSinceMs: freshSinceMsRef.current,
        epochRejected,
        artifactRate,
        isConnected,
        isSimulating,
        bentovHasData: Boolean(bentovMetrics?.hasData && accBuffer.current.length > 0),
        bentovPurity: bentovMetrics?.hasData ? bentovMetrics.spectralPurity : undefined
      }),
    [
      nowMs,
      bpm,
      lastBeatTime,
      coherenceScore,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      bentovMetrics,
      accBuffer
    ]
  );

  // Track freshness transitions and reset stale buffers when sensor disconnects/clears
  useEffect(() => {
    if (signalState.isSignalFresh && !prevFreshRef.current) {
      freshSinceMsRef.current = Date.now();
    } else if (!signalState.isSignalFresh && prevFreshRef.current) {
      freshSinceMsRef.current = 0;
      if (runPhaseRef.current === 'IDLE') {
        coherenceSamplesRef.current = [];
        puritySamplesRef.current = [];
      }
    }
    prevFreshRef.current = signalState.isSignalFresh;
  }, [signalState.isSignalFresh]);

  // Clear stale trial caches when mode or simulation switches
  const signalStateRef = useRef(signalState);
  signalStateRef.current = signalState;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const chestRespRef = useRef<number | undefined>(
    Number.isFinite(chestRespBpm ?? NaN) && (chestRespBpm as number) > 2 && (chestRespBpm as number) < 40
      ? chestRespBpm
      : undefined
  );
  chestRespRef.current =
    Number.isFinite(chestRespBpm ?? NaN) && (chestRespBpm as number) > 2 && (chestRespBpm as number) < 40
      ? chestRespBpm
      : undefined;

  // Intra-beat cardiac-phase timing state (ec-Systole R+180..320 ms vs ec-Diastole)
  const canTagCardiacPhase =
    Boolean(pmdEcgActive || isSimulating) &&
    signalState.isSignalFresh &&
    !signalState.signalNoisy;
  const [phaseTrialActive, setPhaseTrialActive] = useState(false);
  const phaseStartRef = useRef<{
    tPerf: number;
    phase: 'SYSTOLE' | 'DIASTOLE';
    ibiMs: number;
    rOffsetMs: number;
  } | null>(null);
  const [phaseTrials, setPhaseTrials] = useState<CardiacPhaseTrial[]>([]);

  useEffect(() => {
    if (!canTagCardiacPhase && phaseTrialActive) {
      phaseStartRef.current = null;
      setPhaseTrialActive(false);
    }
  }, [canTagCardiacPhase, phaseTrialActive]);

  const handleCardiacPhaseTap = useCallback(() => {
    if (!phaseTrialActive) {
      if (!canTagCardiacPhase) return;
      const pmdTs = diagnostics?.pmdEcgRPeakMs;
      const refBeatMs =
        typeof pmdTs === 'number' && pmdTs > 0 && Math.abs(Date.now() - pmdTs) < 2200
          ? pmdTs
          : lastBeatTime;
      const recentRr =
        rrIntervals && rrIntervals.length > 0 ? rrIntervals[rrIntervals.length - 1] : undefined;
      const cls = classifyCardiacPhase(Date.now(), refBeatMs, bpm, recentRr);
      if (!cls) return;
      phaseStartRef.current = {
        tPerf: performance.now(),
        phase: cls.phase,
        ibiMs: cls.ibiMs,
        rOffsetMs: cls.rOffsetMs
      };
      setPhaseTrialActive(true);
    } else if (phaseStartRef.current) {
      const elapsedMs = Math.max(120, Math.round(performance.now() - phaseStartRef.current.tPerf));
      const ratio = +(1000 / elapsedMs).toFixed(3);
      const { phase, ibiMs, rOffsetMs } = phaseStartRef.current;
      setPhaseTrials(prev =>
        [{ id: Date.now(), phase, elapsedMs, ibiMs, rOffsetMs, ratio }, ...prev].slice(0, 40)
      );
      phaseStartRef.current = null;
      setPhaseTrialActive(false);
    }
  }, [phaseTrialActive, canTagCardiacPhase, diagnostics?.pmdEcgRPeakMs, lastBeatTime, bpm, rrIntervals]);

  const startTimeRef = useRef<number>(0);
  const analogWatchStartRef = useRef<number>(0);
  const lastAnalogMarkRef = useRef<number>(0);
  const cueTimersRef = useRef<{ fallback?: number; watch?: number; unsub?: () => void }>({});
  const coherenceSamplesRef = useRef<number[]>([]);
  const puritySamplesRef = useRef<number[]>([]);
  const sampleTicksRef = useRef<{ total: number; noisy: number }>({ total: 0, noisy: 0 });
  const latestCoherenceRef = useRef<number>(coherenceScore);
  latestCoherenceRef.current = coherenceScore;
  const latestBentovRef = useRef<BentovAnalysisResult | undefined>(bentovMetrics);
  latestBentovRef.current = bentovMetrics;

  const flashCueNotice = useCallback((title: string, detail: string, tone: CueNotice['tone'] = 'amber') => {
    setCueNotice({ title, detail, tone });
    if (cueNoticeTimerRef.current !== null) window.clearTimeout(cueNoticeTimerRef.current);
    cueNoticeTimerRef.current = window.setTimeout(() => {
      cueNoticeTimerRef.current = null;
      setCueNotice(null);
    }, 4500);
  }, []);

  const clearRunTimers = useCallback(() => {
    const t = cueTimersRef.current;
    if (t.fallback !== undefined) window.clearTimeout(t.fallback);
    if (t.watch !== undefined) window.clearTimeout(t.watch);
    if (t.unsub) t.unsub();
    cueTimersRef.current = {};
  }, []);

  // Sync audioArbiter mute, sensoryCueEngine config, and timeDilationAudio active state (zero UI desync)
  const enterActiveTimingRef = useRef<(modeForRun: DrillMode) => void>(() => {});
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setMasterMuted(muted);
      if (muted) {
        sensoryCueEngine.cancelSpeech();
        if (runPhaseRef.current === 'CUEING') {
          clearRunTimers();
          enterActiveTimingRef.current(drillModeRef.current);
        }
      }
    });
    const unsubCfg = sensoryCueEngine.subscribe(setCueCfg);
    const unsubAudio = timeDilationAudio.subscribe(active => {
      setAudioPrefs(prev => {
        if (prev.thetaBed === active) return prev;
        const next = { ...prev, thetaBed: active };
        audioPrefsRef.current = next;
        return next;
      });
    });
    return () => {
      unsubMute();
      unsubCfg();
      unsubAudio();
    };
  }, [clearRunTimers]);

  const stopThetaBed = useCallback(() => {
    timeDilationAudio.stop();
  }, []);

  const toggleThetaBed = useCallback(() => {
    if (audioPrefsRef.current.thetaBed) {
      timeDilationAudio.stop();
      return;
    }
    if (audioArbiter.isMuted()) {
      flashCueNotice(
        'Master audio muted',
        'Unmute global app audio in the top bar to enable the 7.1 Hz Theta Bed.',
        'amber'
      );
      return;
    }
    const started = timeDilationAudio.start(144, 7.1);
    if (!started) {
      flashCueNotice(
        'Audio unavailable',
        'Web Audio could not start. Check browser audio permissions or global mute.',
        'amber'
      );
    }
  }, [flashCueNotice]);

  const updateAudioPrefs = useCallback(
    (patch: Partial<TimeDilationAudioPrefs>) => {
      if (patch.thetaBed === true) {
        if (audioArbiter.isMuted()) {
          flashCueNotice(
            'Master audio muted',
            'Unmute global app audio to enable the 7.1 Hz Theta Bed.',
            'amber'
          );
          return;
        }
        const ok = timeDilationAudio.start(144, 7.1);
        if (!ok) return;
      } else if (patch.thetaBed === false) {
        timeDilationAudio.stop();
      }

      if ((patch.trialChimes === true || patch.spokenGuide === true) && audioArbiter.isMuted()) {
        flashCueNotice(
          'Master audio muted',
          'Preference saved for this session, but sound stays silent while global mute is active.',
          'amber'
        );
      }

      setAudioPrefs(prev => {
        const next = { ...prev, ...patch };
        audioPrefsRef.current = next;
        return next;
      });
    },
    [flashCueNotice]
  );

  const silenceAllAudio = useCallback(() => {
    timeDilationAudio.stop();
    sensoryCueEngine.cancelSpeech();
    const next: TimeDilationAudioPrefs = {
      thetaBed: false,
      trialChimes: false,
      spokenGuide: false
    };
    audioPrefsRef.current = next;
    setAudioPrefs(next);
  }, []);

  const playOptInChime = useCallback(
    (kind: 'crystal' | 'tick' | 'lock' | 'release', freqHz?: number, preview = false) => {
      if (audioArbiter.isMuted()) {
        if (preview) {
          flashCueNotice('Master audio muted', 'Unmute global app audio to preview chimes.', 'amber');
        }
        return;
      }
      if (!preview && !audioPrefsRef.current.trialChimes) return;
      sensoryCueEngine.playChime(kind, { freqHz, force: true });
    },
    [flashCueNotice]
  );

  const speakOptIn = useCallback(
    (text: string, preview = false) => {
      if (audioArbiter.isMuted()) {
        if (preview) {
          flashCueNotice('Master audio muted', 'Unmute global app audio to preview voice prompts.', 'amber');
        }
        return;
      }
      if (!preview && !audioPrefsRef.current.spokenGuide) return;
      sensoryCueEngine.speak(text, { interrupt: true, force: true });
    },
    [flashCueNotice]
  );

  // Pillar 1: Pause all timers, audio, speech, and active capture whenever hidden or powered off
  useEffect(() => {
    if (!isHidden && isPowered) return;
    clearRunTimers();
    timeDilationAudio.stop();
    sensoryCueEngine.cancelSpeech();
    if (runPhaseRef.current !== 'IDLE') {
      runPhaseRef.current = 'IDLE';
      setRunPhase('IDLE');
    }
    if (phaseStartRef.current !== null) {
      phaseStartRef.current = null;
      setPhaseTrialActive(false);
    }
  }, [isHidden, isPowered, clearRunTimers]);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      clearRunTimers();
      timeDilationAudio.stop();
      sensoryCueEngine.cancelSpeech();
      if (cueNoticeTimerRef.current !== null) window.clearTimeout(cueNoticeTimerRef.current);
    };
  }, [clearRunTimers]);

  // Ref-based 500 ms physiological sampler (runs ONLY during ACTIVE measurement while visible & powered)
  useEffect(() => {
    if (runPhase !== 'ACTIVE' || isHidden || !isPowered) return;
    const timer = window.setInterval(() => {
      const sig = signalStateRef.current;
      sampleTicksRef.current.total += 1;
      if (sig.signalNoisy) {
        sampleTicksRef.current.noisy += 1;
        return;
      }
      if (sig.isSignalFresh && Number.isFinite(latestCoherenceRef.current)) {
        coherenceSamplesRef.current.push(latestCoherenceRef.current);
      }
      if (sig.isSignalFresh && accBuffer.current.length > 0) {
        const shared = latestBentovRef.current;
        const res =
          shared && shared.hasData ? shared : analyzeBentovStandingWave(accBuffer.current, 3.0);
        if (res.hasData) puritySamplesRef.current.push(res.spectralPurity);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [runPhase, isHidden, isPowered, accBuffer]);

  const seedPhysiologyAccumulators = useCallback(() => {
    const sig = signalStateRef.current;
    sampleTicksRef.current = { total: 1, noisy: sig.signalNoisy ? 1 : 0 };
    if (sig.signalNoisy || !sig.isSignalFresh) {
      coherenceSamplesRef.current = [];
      puritySamplesRef.current = [];
      return;
    }
    coherenceSamplesRef.current = Number.isFinite(latestCoherenceRef.current)
      ? [latestCoherenceRef.current]
      : [];
    const shared = latestBentovRef.current;
    puritySamplesRef.current =
      shared && shared.hasData && accBuffer.current.length > 0 ? [shared.spectralPurity] : [];
  }, [accBuffer]);

  const enterActiveTiming = useCallback(
    (modeForRun: DrillMode) => {
      const now = performance.now();
      seedPhysiologyAccumulators();

      if (modeForRun === 'BLIND_INTERVAL') {
        startTimeRef.current = now;
        lastAnalogMarkRef.current = now;
        runPhaseRef.current = 'ACTIVE';
        setRunPhase('ACTIVE');
        playOptInChime('crystal', 528);
      } else {
        // Dedicated 10 s visual watch phase BEFORE lap-1 timing begins (prevents 20.0s / 0.50x lap-1 bias)
        analogWatchStartRef.current = now;
        startTimeRef.current = now;
        lastAnalogMarkRef.current = now;
        runPhaseRef.current = 'ANALOG_WATCH';
        setRunPhase('ANALOG_WATCH');
        playOptInChime('crystal', 528);
        cueTimersRef.current.watch = window.setTimeout(() => {
          if (runPhaseRef.current !== 'ANALOG_WATCH') return;
          const lapZero = performance.now();
          lastAnalogMarkRef.current = lapZero;
          seedPhysiologyAccumulators();
          runPhaseRef.current = 'ACTIVE';
          setRunPhase('ACTIVE');
          playOptInChime('tick', 660);
          speakOptIn('Close your eyes now. Tap spacebar every ten seconds.');
        }, ANALOG_WATCH_MS);
      }
    },
    [seedPhysiologyAccumulators, playOptInChime, speakOptIn]
  );
  enterActiveTimingRef.current = enterActiveTiming;

  const beginTrial = useCallback(() => {
    if (isHidden || !isPowered) return;
    clearRunTimers();
    setLastSaveBlockedNote(null);

    const cfg = sensoryCueEngine.getConfig();
    const canSpeak =
      audioPrefsRef.current.spokenGuide &&
      !audioArbiter.isMuted() &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window;
    const modeForRun = drillMode;

    if (!canSpeak) {
      enterActiveTiming(modeForRun);
      return;
    }

    // Wait until spoken cue finishes before anchoring startTimeRef = performance.now()
    runPhaseRef.current = 'CUEING';
    setRunPhase('CUEING');

    const cueText =
      modeForRun === 'BLIND_INTERVAL'
        ? `Ready. Close your eyes. Press spacebar when ${targetSec} seconds feel complete. Begin at the chime.`
        : 'Ready. Watch the sweep hand for ten seconds, then close your eyes at the second chime and press spacebar every ten seconds.';

    let startedSpeaking = false;
    let settled = false;
    const finishCue = () => {
      if (settled) return;
      settled = true;
      clearRunTimers();
      if (runPhaseRef.current !== 'CUEING') return;
      enterActiveTiming(modeForRun);
    };

    const unsub = sensoryCueEngine.subscribeSpeaking(speaking => {
      if (speaking) {
        startedSpeaking = true;
      } else if (startedSpeaking) {
        if (cueTimersRef.current.fallback !== undefined) {
          window.clearTimeout(cueTimersRef.current.fallback);
        }
        cueTimersRef.current.fallback = window.setTimeout(finishCue, 220);
      }
    });
    cueTimersRef.current.unsub = unsub;

    sensoryCueEngine.speak(cueText, { interrupt: true, force: true });

    const estimatedMs = Math.max(
      2000,
      Math.min(7000, Math.round(((cueText.length / 13) * 1000) / Math.max(0.6, cfg.voiceRate)))
    );
    cueTimersRef.current.fallback = window.setTimeout(finishCue, estimatedMs + 600);
  }, [isHidden, isPowered, clearRunTimers, drillMode, targetSec, enterActiveTiming]);

  const commitRecordedTrial = useCallback((entry: TimeDilationTrial) => {
    const sig = signalStateRef.current;
    const guard = evaluateTimeDilationPersistenceGuard({
      isSimulating: isSimulatingRef.current,
      isConnected: sig.effectiveConnected,
      isSignalFresh: sig.isSignalFresh,
      sqiDegraded: Boolean(entry.sqiDegraded)
    });

    if (guard.reason === 'SIMULATING') {
      setSimTrials(prev => [entry, ...prev].slice(0, MAX_STORED_TRIALS));
      setLastSaveBlockedNote(null);
      return;
    }

    if (guard.allowed) {
      setSavedTrials(prev => {
        const next = [entry, ...prev].slice(0, MAX_STORED_TRIALS);
        writeStoredTrials(next);
        return next;
      });
      setLastSaveBlockedNote(null);
      return;
    }

    // Real hardware disconnected, stale, or noisy SQI: keep session-only and never write localStorage
    setTransientTrials(prev => [entry, ...prev].slice(0, MAX_STORED_TRIALS));
    setTransientIds(prev => {
      const next = new Set(prev);
      next.add(entry.id);
      return next;
    });
    if (guard.reason === 'NOISY_SQI') {
      setLastSaveBlockedNote(
        'Latest trial kept session-only (not persisted to hardware records) because signal quality was degraded during capture.'
      );
    } else if (guard.reason === 'DISCONNECTED' || guard.reason === 'STALE_SIGNAL') {
      setLastSaveBlockedNote(
        'Latest trial kept session-only (not persisted to localStorage) because no fresh Polar H10 stream was connected.'
      );
    }
  }, []);

  const recordMark = useCallback(() => {
    if (runPhaseRef.current !== 'ACTIVE' || isHidden || !isPowered) return;
    const now = performance.now();

    if (drillMode === 'BLIND_INTERVAL') {
      const elapsedMs = now - startTimeRef.current;
      if (elapsedMs < MIN_MARK_GUARD_MS) return; // Guard against accidental double-press
      const metrics = computeDilationMetrics(targetSec, elapsedMs);
      if (!metrics) return;

      const physio = computeTrialPhysiologySummary(
        coherenceSamplesRef.current,
        puritySamplesRef.current,
        sampleTicksRef.current.total,
        sampleTicksRef.current.noisy
      );

      const entry: TimeDilationTrial = {
        id: Date.now(),
        mode: 'BLIND_INTERVAL',
        targetSec,
        objectiveSec: metrics.objectiveSec,
        ratio: metrics.ratio,
        psiDeg: metrics.psiDeg,
        meanCoherence: physio.meanCoherence,
        meanPurity: physio.meanPurity,
        timestamp: Date.now(),
        sqiDegraded: physio.sqiDegraded,
        pacedBreathing: pacerActiveRef.current,
        respBpm: chestRespRef.current
      };

      commitRecordedTrial(entry);
      clearRunTimers();
      runPhaseRef.current = 'IDLE';
      setRunPhase('IDLE');
      playOptInChime('lock', 396);

      const dirWord =
        metrics.direction === 'EXPANSION'
          ? 'time stretched wider'
          : metrics.direction === 'COMPRESSION'
            ? 'time felt faster'
            : 'right on the clock';
      speakOptIn(`Recorded ${metrics.objectiveSec.toFixed(1)} real seconds. ${dirWord}.`);
    } else {
      // Analog Absorption Drill: marks every perceived 10-second lap after the 10s visual watch countdown
      const elapsedMs = now - lastAnalogMarkRef.current;
      if (elapsedMs < MIN_MARK_GUARD_MS) return;
      const metrics = computeDilationMetrics(10, elapsedMs);
      if (!metrics) return;
      lastAnalogMarkRef.current = now;

      const physio = computeTrialPhysiologySummary(
        coherenceSamplesRef.current,
        puritySamplesRef.current,
        sampleTicksRef.current.total,
        sampleTicksRef.current.noisy
      );

      // Reset physiology accumulators cleanly for the next 10-second lap
      seedPhysiologyAccumulators();

      const entry: TimeDilationTrial = {
        id: Date.now(),
        mode: 'ANALOG_ABSORPTION',
        targetSec: 10,
        objectiveSec: metrics.objectiveSec,
        ratio: metrics.ratio,
        psiDeg: metrics.psiDeg,
        meanCoherence: physio.meanCoherence,
        meanPurity: physio.meanPurity,
        timestamp: Date.now(),
        sqiDegraded: physio.sqiDegraded,
        pacedBreathing: pacerActiveRef.current,
        respBpm: chestRespRef.current
      };

      commitRecordedTrial(entry);
      playOptInChime('tick', 528);
    }
  }, [
    isHidden,
    isPowered,
    drillMode,
    targetSec,
    commitRecordedTrial,
    clearRunTimers,
    playOptInChime,
    speakOptIn,
    seedPhysiologyAccumulators
  ]);

  const stopDrill = useCallback(() => {
    clearRunTimers();
    runPhaseRef.current = 'IDLE';
    setRunPhase('IDLE');
    sensoryCueEngine.cancelSpeech();
    playOptInChime('release', 432);
  }, [clearRunTimers, playOptInChime]);

  // Eyes-closed Spacebar / Escape hotkey handler (strictly guarded on !isHidden && isPowered)
  useEffect(() => {
    if (!isRunning || isHidden || !isPowered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        if (runPhaseRef.current === 'ACTIVE') recordMark();
      } else if (e.code === 'Escape') {
        stopDrill();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRunning, isHidden, isPowered, recordMark, stopDrill]);

  // Stratified session insights (never pools BLIND_INTERVAL & ANALOG_ABSORPTION; excludes sqiDegraded from physio r)
  const sessionInsights = useMemo(
    () => computeSessionInsights(activeTrials, drillMode),
    [activeTrials, drillMode]
  );
  const modeTrials = sessionInsights.modeTrials;
  const latest = modeTrials[0] || null;
  const avgPsi = sessionInsights.avgPsi;
  const avgRatio = sessionInsights.avgRatio;

  const modeLabelShort = drillMode === 'BLIND_INTERVAL' ? copy.blindShort : copy.analogShort;

  const cardiacSummary = useMemo(
    () => summarizeCardiacPhaseTrials(phaseTrials),
    [phaseTrials]
  );

  // Pre-compute trajectory spline & historical polar vectors outside the 60 fps canvas loop
  const trajectoryCache = useMemo(
    () => buildTrajectoryCache(modeTrials, 20),
    [modeTrials]
  );
  const histVectorsCache = useMemo<HistVectorCache[]>(() => {
    const out: HistVectorCache[] = [];
    const cap = Math.min(11, modeTrials.length);
    for (let i = 1; i < cap; i++) {
      const t = modeTrials[i];
      out.push({
        rad: (Math.max(-55, Math.min(75, t.psiDeg)) * Math.PI) / 180,
        magFrac: 0.42 + Math.min(0.54, (t.meanCoherence / 100) * 0.54),
        positive: t.psiDeg >= 0,
        alpha: Math.max(0.16, 0.54 - (i - 1) * 0.045),
        sqiDegraded: Boolean(t.sqiDegraded)
      });
    }
    return out;
  }, [modeTrials]);

  const handleClearTrials = useCallback(() => {
    if (isSimulating) {
      setSimTrials([]);
      return;
    }
    setTransientTrials([]);
    setTransientIds(new Set());
    setLastSaveBlockedNote(null);
    // Only mutate localStorage when verified hardware is connected (never write while disconnected/simulating)
    if (signalState.effectiveConnected) {
      setSavedTrials([]);
      writeStoredTrials([]);
    }
  }, [isSimulating, signalState.effectiveConnected]);

  const exportTrialsCsv = useCallback(() => {
    if (activeTrials.length === 0) return;
    const csv = formatTrialsCsv(activeTrials);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `time-dilation-trials-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeTrials]);

  // Unified Dark + Light high-contrast canvas & UI palette
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            fg: '#e2e8f0',
            muted: '#94a3b8',
            grid: 'rgba(148,163,184,0.15)',
            horizon: 'rgba(226,232,240,0.58)',
            vertRef: 'rgba(71,85,105,0.48)',
            exp: '#f59e0b',
            expText: '#fbbf24',
            expSoft: 'rgba(245,158,11,0.24)',
            expFillTop: 'rgba(245,158,11,0.22)',
            expFillBase: 'rgba(245,158,11,0.03)',
            comp: '#818cf8',
            compText: '#a5b4fc',
            compSoft: 'rgba(129,140,248,0.24)',
            compFillTop: 'rgba(129,140,248,0.22)',
            compFillBase: 'rgba(129,140,248,0.03)',
            cyan: '#22d3ee',
            cyanTick: '#06b6d4',
            dialRing: '#334155',
            panelBg: 'rgba(15,23,42,0.55)',
            panelBorder: 'rgba(51,65,85,0.65)',
            emerald: '#34d399'
          }
        : {
            fg: '#0f172a',
            muted: '#475569',
            grid: 'rgba(15,23,42,0.11)',
            horizon: 'rgba(15,23,42,0.58)',
            vertRef: 'rgba(100,116,139,0.45)',
            exp: '#d97706',
            expText: '#b45309',
            expSoft: 'rgba(217,119,6,0.20)',
            expFillTop: 'rgba(217,119,6,0.20)',
            expFillBase: 'rgba(217,119,6,0.02)',
            comp: '#4f46e5',
            compText: '#4338ca',
            compSoft: 'rgba(79,70,229,0.20)',
            compFillTop: 'rgba(79,70,229,0.20)',
            compFillBase: 'rgba(79,70,229,0.02)',
            cyan: '#0e7490',
            cyanTick: '#0891b2',
            dialRing: '#cbd5e1',
            panelBg: 'rgba(255,255,255,0.72)',
            panelBorder: 'rgba(203,213,225,0.85)',
            emerald: '#047857'
          },
    [isDarkMode]
  );

  // Live status badge (Dark + Light mode contrast verified)
  const statusBadge = useMemo(() => {
    const cyanBadge = isDarkMode
      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
      : 'bg-cyan-50 text-cyan-800 border-cyan-300';
    const amberBadge = isDarkMode
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
      : 'bg-amber-50 text-amber-800 border-amber-300';
    const indigoBadge = isDarkMode
      ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35'
      : 'bg-indigo-50 text-indigo-800 border-indigo-300';
    const emeraldBadge = isDarkMode
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
      : 'bg-emerald-50 text-emerald-800 border-emerald-300';
    const neutralBadge = isDarkMode
      ? 'bg-slate-800/80 text-slate-300 border-slate-700'
      : 'bg-slate-100 text-slate-700 border-slate-300';

    if (runPhase === 'CUEING') {
      return { label: isIntuitive ? 'Get Ready...' : 'Voice Cue Lead-In', cls: cyanBadge };
    }
    if (runPhase === 'ANALOG_WATCH') {
      return { label: isIntuitive ? 'Watch Sweep (10s)...' : '10s Watch Countdown', cls: cyanBadge };
    }
    if (runPhase === 'ACTIVE') {
      return { label: isIntuitive ? 'Sensing Time...' : 'Blind Run Active', cls: amberBadge };
    }
    if (!latest) {
      return { label: isIntuitive ? 'Ready to Test' : 'Awaiting Trial', cls: neutralBadge };
    }
    if (latest.ratio >= 1.04) {
      return {
        label: isIntuitive
          ? 'Time Stretched'
          : isClassical
            ? 'Under-Production'
            : 'Subjective Expansion',
        cls: amberBadge
      };
    }
    if (latest.ratio <= 0.96) {
      return {
        label: isIntuitive
          ? 'Time Flew By'
          : isClassical
            ? 'Over-Production'
            : 'Time Compression',
        cls: indigoBadge
      };
    }
    return { label: isIntuitive ? 'Matched Clock' : 'Clock-Aligned', cls: emeraldBadge };
  }, [runPhase, latest, isIntuitive, isClassical, isDarkMode]);

  // Superfluid 60 FPS spring & glide state (zero per-frame heap allocation)
  const animRef = useRef({
    psiRad: 0,
    psiVel: 0,
    needleMagFrac: 0.65,
    analogAlpha: 1,
    runBlend: 0
  });
  const trajXsRef = useRef(new Float32Array(24));
  const trajYsRef = useRef(new Float32Array(24));

  // Snap spring back to 0 horizon when trial history clears completely
  useEffect(() => {
    if (modeTrials.length === 0) {
      animRef.current.psiRad = 0;
      animRef.current.psiVel = 0;
    }
  }, [modeTrials.length]);

  const drawRef = useRef({
    drillMode,
    runPhase,
    isRunning,
    latest,
    histVectors: histVectorsCache,
    trajectory: trajectoryCache,
    pal,
    lens: globalLens,
    copy,
    analogDimAfter10s
  });
  drawRef.current = {
    drillMode,
    runPhase,
    isRunning,
    latest,
    histVectors: histVectorsCache,
    trajectory: trajectoryCache,
    pal,
    lens: globalLens,
    copy,
    analogDimAfter10s
  };

  const handleDraw = useCallback(({ ctx, width, height, elapsed, dt }: CanvasDrawContext) => {
    const {
      drillMode: dMode,
      runPhase: rPhase,
      isRunning: running,
      latest: last,
      histVectors,
      trajectory,
      pal: p,
      lens,
      copy: c,
      analogDimAfter10s: dimAfter10
    } = drawRef.current;

    const anim = animRef.current;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

    // Critically-damped spring toward latest trial's psi angle (radians, clamped to [-60 deg, +75 deg])
    const targetDeg = last ? Math.max(-60, Math.min(75, last.psiDeg)) : 0;
    const targetRad = (targetDeg * Math.PI) / 180;
    const omega = 6.2;
    const disp = targetRad - anim.psiRad;
    const acc = omega * omega * disp - 2 * omega * anim.psiVel;
    anim.psiVel += acc * safeDt;
    anim.psiRad += anim.psiVel * safeDt;

    const targetMag = last ? 0.46 + Math.min(0.50, (last.meanCoherence / 100) * 0.50) : 0.65;
    anim.needleMagFrac = glide(anim.needleMagFrac, targetMag, 4.5, safeDt);
    anim.runBlend = glide(anim.runBlend, running ? 1 : 0, 4.0, safeDt);

    ctx.clearRect(0, 0, width, height);

    const activeColor = anim.psiRad >= -0.02 ? p.exp : p.comp;
    const activeSoft = anim.psiRad >= -0.02 ? p.expSoft : p.compSoft;

    // Helper: draw bipolar spacetime horizon cone (-55 deg to +75 deg)
    const drawBipolarCone = (ox: number, oy: number, axisLen: number, compact: boolean) => {
      const maxPosRad = (75 * Math.PI) / 180;
      const maxNegRad = (-55 * Math.PI) / 180;

      // Concentric range rings
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      const rings = compact ? [0.5, 1] : [0.33, 0.66, 1];
      for (let i = 0; i < rings.length; i++) {
        ctx.beginPath();
        ctx.arc(ox, oy, axisLen * rings[i], -maxPosRad, -maxNegRad);
        ctx.stroke();
      }

      // Degree spokes
      const degSpokes = compact ? [-45, -30, 30, 45, 60] : [-45, -30, -15, 15, 30, 45, 60, 75];
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      for (let i = 0; i < degSpokes.length; i++) {
        const deg = degSpokes[i];
        const r = (deg * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(r) * axisLen, oy - Math.sin(r) * axisLen);
        ctx.strokeStyle = p.grid;
        ctx.lineWidth = 1;
        ctx.stroke();

        if (!compact || deg === 45 || deg === -30) {
          const lx = ox + Math.cos(r) * (axisLen + 5);
          const ly = oy - Math.sin(r) * (axisLen + 5) + 3;
          if (lx < width - 28 && ly > 22 && ly < height - 6) {
            ctx.fillStyle = p.muted;
            ctx.textAlign = 'left';
            const tickText =
              lens === 'INTUITIVE'
                ? deg === 60
                  ? '2.0x'
                  : deg === 45
                    ? '1.4x'
                    : deg === 30
                      ? '1.2x'
                      : deg === -30
                        ? '0.9x'
                        : deg === -45
                          ? '0.7x'
                          : ''
                : `${deg > 0 ? '+' : ''}${deg}°`;
            if (tickText) ctx.fillText(tickText, lx, ly);
          }
        }
      }

      // Clock Horizon (0 deg Neutral Equator)
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + axisLen, oy);
      ctx.strokeStyle = p.horizon;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Vertical reference limit
      ctx.beginPath();
      ctx.moveTo(ox, oy - axisLen * 0.96);
      ctx.lineTo(ox, oy + axisLen * 0.72);
      ctx.strokeStyle = p.vertRef;
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      // Luminous swept dilation wedge between 0 deg horizon and spring-smoothed psi
      if (Math.abs(anim.psiRad) > 0.015) {
        const wedgeMag = axisLen * 0.88;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        if (anim.psiRad > 0) {
          ctx.arc(ox, oy, wedgeMag, -anim.psiRad, 0);
        } else {
          ctx.arc(ox, oy, wedgeMag, 0, -anim.psiRad);
        }
        ctx.closePath();
        const grad = ctx.createRadialGradient(ox, oy, 4, ox, oy, wedgeMag);
        if (anim.psiRad >= 0) {
          grad.addColorStop(0, p.expFillBase);
          grad.addColorStop(1, p.expFillTop);
        } else {
          grad.addColorStop(0, p.compFillBase);
          grad.addColorStop(1, p.compFillTop);
        }
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Pre-computed historical trial vectors (zero per-frame allocations)
      const histCount = Math.min(histVectors.length, compact ? 5 : 9);
      for (let i = 0; i < histCount; i++) {
        const hv = histVectors[i];
        const mag = axisLen * hv.magFrac;
        const ex = ox + Math.cos(hv.rad) * mag;
        const ey = oy - Math.sin(hv.rad) * mag;
        ctx.save();
        ctx.globalAlpha = hv.sqiDegraded ? hv.alpha * 0.55 : hv.alpha;
        if (hv.sqiDegraded) ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = hv.positive ? p.exp : p.comp;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.globalAlpha = Math.min(0.9, hv.alpha + 0.2);
        ctx.beginPath();
        ctx.arc(ex, ey, 2.5, 0, Math.PI * 2);
        if (hv.sqiDegraded) {
          ctx.strokeStyle = hv.positive ? p.exp : p.comp;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else {
          ctx.fillStyle = hv.positive ? p.exp : p.comp;
          ctx.fill();
        }
        ctx.restore();
      }

      // Active spring-gliding psi needle
      if (last) {
        const activeMag = axisLen * anim.needleMagFrac;
        const ex = ox + Math.cos(anim.psiRad) * activeMag;
        const ey = oy - Math.sin(anim.psiRad) * activeMag;

        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = activeSoft;
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = activeColor;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(ex, ey, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = activeSoft;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = activeColor;
        ctx.fill();
      }

      // Origin anchor dot
      ctx.beginPath();
      ctx.arc(ox, oy, 3, 0, Math.PI * 2);
      ctx.fillStyle = p.fg;
      ctx.fill();
    };

    if (dMode === 'ANALOG_ABSORPTION') {
      const nowPerf = performance.now();
      const activeRunSec =
        rPhase === 'CUEING'
          ? 0
          : rPhase === 'ANALOG_WATCH'
            ? Math.max(0, (nowPerf - analogWatchStartRef.current) / 1000)
            : rPhase === 'ACTIVE'
              ? Math.max(0, (nowPerf - startTimeRef.current) / 1000)
              : elapsed;
      const shouldDim = rPhase === 'ACTIVE' && dimAfter10;
      anim.analogAlpha = glide(anim.analogAlpha, shouldDim ? 0.22 : 1.0, 2.8, safeDt);

      const showSideCone = width >= 430;
      const cx = showSideCone ? width * 0.27 : width * 0.5;
      const cy = height * 0.54;
      const r = Math.min(showSideCone ? width * 0.20 : width * 0.34, height * 0.37);

      ctx.save();
      ctx.globalAlpha = anim.analogAlpha;

      // Dial ring
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = p.dialRing;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // 10s visual watch countdown ring during ANALOG_WATCH
      if (rPhase === 'ANALOG_WATCH') {
        const watchFrac = Math.max(0, Math.min(1, activeRunSec / 10));
        ctx.beginPath();
        ctx.arc(cx, cy, r + 5, -Math.PI / 2, -Math.PI / 2 + watchFrac * Math.PI * 2);
        ctx.strokeStyle = p.cyan;
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // 60 ticks with highlighted 10-second markers
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
        const isTenSec = i % 10 === 0;
        const isFiveSec = i % 5 === 0;
        const len = isTenSec ? 10 : isFiveSec ? 6 : 3.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (r - len), cy + Math.sin(a) * (r - len));
        ctx.lineTo(cx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1));
        ctx.strokeStyle = isTenSec ? p.cyanTick : isFiveSec ? p.fg : p.muted;
        ctx.lineWidth = isTenSec ? 2.0 : isFiveSec ? 1.4 : 0.9;
        ctx.stroke();
      }

      // Smooth 60 FPS sweep hand + trailing wedge
      const secAngle = ((activeRunSec % 60) / 60) * Math.PI * 2 - Math.PI / 2;
      const trailArc = 0.42;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r - 11, secAngle - trailArc, secAngle);
      ctx.closePath();
      ctx.fillStyle = p.expSoft;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(secAngle) * (r - 11), cy + Math.sin(secAngle) * (r - 11));
      ctx.strokeStyle = p.exp;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = p.exp;
      ctx.fill();

      ctx.restore();

      // Status banner above dial
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle =
        rPhase === 'ACTIVE'
          ? p.expText
          : rPhase === 'ANALOG_WATCH' || rPhase === 'CUEING'
            ? p.cyan
            : p.muted;
      const watchLeftSec = Math.max(0, 10 - activeRunSec);
      ctx.fillText(
        rPhase === 'CUEING'
          ? 'READY · LISTEN FOR START CHIME'
          : rPhase === 'ANALOG_WATCH'
            ? `WATCH SWEEP (${Math.ceil(watchLeftSec)}s) · DO NOT MARK YET`
            : rPhase === 'ACTIVE'
              ? 'EYES-CLOSED PHASE · TAP SPACE EVERY 10s'
              : c.analogBannerIdle,
        12,
        16
      );

      // Right side: Compact Bipolar Horizon when width permits zero overlap
      if (showSideCone) {
        const ox = width * 0.56;
        const oy = height * 0.56;
        const axisLen = Math.min(width * 0.34, height * 0.40);
        drawBipolarCone(ox, oy, axisLen, true);

        ctx.fillStyle = p.expText;
        ctx.textAlign = 'left';
        ctx.fillText(
          lens === 'INTUITIVE' ? '+ Time Stretched' : lens === 'CLASSICAL' ? '+ Felt Slower' : '+ Expansion (+ψ)',
          ox + 6,
          Math.max(30, oy - axisLen * 0.88)
        );
        ctx.fillStyle = p.compText;
        ctx.fillText(
          lens === 'INTUITIVE' ? '- Time Flew' : lens === 'CLASSICAL' ? '- Felt Faster' : '- Compression (-ψ)',
          ox + 6,
          Math.min(height - 8, oy + axisLen * 0.68)
        );
      }
      return;
    }

    // BLIND INTERVAL MODE: Left = Bipolar Spacetime Horizon, Right = Superfluid Trial Trajectory (or Masked Blind Aura)
    const hasSidePanel = width >= 500;
    const { oy, axisLen, topLabelY, bottomLabelY } = layoutHorizonCone(
      height,
      hasSidePanel ? width * 0.36 : width * 0.64
    );
    const ox = hasSidePanel ? Math.max(24, width * 0.06) : Math.max(24, width * 0.12);

    drawBipolarCone(ox, oy, axisLen, hasSidePanel && width < 600);

    const drawBanner = (text: string) => {
      const beaconW = running && !hasSidePanel ? 28 : 0;
      ctx.fillText(fitBannerSegments(s => ctx.measureText(s).width, text, width - 24 - beaconW), 12, 16);
    };

    // Clear horizon & zone labels
    ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = p.expText;
    ctx.fillText(c.expansionZone, ox + 8, topLabelY);

    ctx.fillStyle = p.compText;
    ctx.fillText(c.compressionZone, ox + 8, bottomLabelY);

    ctx.fillStyle = p.muted;
    ctx.fillText(c.horizonLabel, ox + 6, oy + 14);

    // Right panel: Non-duplicate Chronological Monotone Spline Trajectory (masked during active blind run)
    if (hasSidePanel) {
      const px = Math.max(ox + axisLen + 46, width * 0.54);
      const pw = Math.max(120, width - px - 14);
      const py = 30;
      const ph = Math.max(96, height - 44);

      ctx.save();
      ctx.fillStyle = p.panelBg;
      ctx.strokeStyle = p.panelBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(px, py, pw, ph, 8);
      } else {
        ctx.rect(px, py, pw, ph);
      }
      ctx.fill();
      ctx.stroke();

      if (running) {
        // Strictly aperiodic golden-ratio sum so visual drift can NEVER cue rhythmic timing
        const drift =
          0.5 + 0.28 * Math.sin(elapsed * 0.41) + 0.22 * Math.sin(elapsed * 0.663 + 1.3);
        const cxAura = px + pw * 0.5;
        const cyAura = py + ph * 0.43;

        const rOuter = 20 + drift * 14;
        const grad = ctx.createRadialGradient(cxAura, cyAura, 2, cxAura, cyAura, rOuter);
        grad.addColorStop(0, rPhase === 'CUEING' ? 'rgba(34,211,238,0.34)' : 'rgba(245,158,11,0.32)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cxAura, cyAura, rOuter, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cxAura, cyAura, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = rPhase === 'CUEING' ? p.cyan : p.exp;
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = rPhase === 'CUEING' ? p.cyan : p.expText;
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.fillText(
          rPhase === 'CUEING'
            ? lens === 'INTUITIVE'
              ? 'Listen for Start Chime...'
              : 'Voice Cue Lead-In...'
            : lens === 'INTUITIVE'
              ? 'Eyes Closed · Sensing Time'
              : 'Blind Capture Active',
          cxAura,
          py + ph * 0.72
        );
        ctx.fillStyle = p.muted;
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.fillText(
          rPhase === 'CUEING' ? 'Stopwatch starts at chime' : 'Clock hidden · Tap Spacebar',
          cxAura,
          py + ph * 0.85
        );
      } else if (trajectory.count >= 2) {
        const padL = 28;
        const padR = 12;
        const padT = 24;
        const padB = 20;
        const gx = px + padL;
        const gy = py + padT;
        const gw = Math.max(40, pw - padL - padR);
        const gh = Math.max(40, ph - padT - padB);

        const ySpan = Math.max(20, trajectory.maxPsi - trajectory.minPsi);
        const yOfPsi = (deg: number) => gy + gh * (1 - (deg - trajectory.minPsi) / ySpan);
        const yZero = yOfPsi(0);

        // Panel header
        ctx.textAlign = 'left';
        ctx.fillStyle = p.muted;
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.fillText(
          lens === 'INTUITIVE'
            ? `TREND (${trajectory.count} TESTS)`
            : lens === 'CLASSICAL'
              ? `TRIAL TRAJECTORY (n=${trajectory.count})`
              : `ψ TRAJECTORY (n=${trajectory.count})`,
          px + 10,
          py + 14
        );

        // 0 deg Clock Horizon reference line
        ctx.beginPath();
        ctx.moveTo(gx, yZero);
        ctx.lineTo(gx + gw, yZero);
        ctx.strokeStyle = p.horizon;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);

        // Y-axis mini ticks
        ctx.textAlign = 'right';
        ctx.fillStyle = p.muted;
        ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
        if (lens === 'INTUITIVE') {
          const fmtMult = (deg: number) => {
            const c = Math.max(0.25, Math.cos((Math.abs(deg) * Math.PI) / 180));
            return `${(deg >= 0 ? 1 / c : c).toFixed(1)}x`;
          };
          ctx.fillText('1.0x', gx - 4, yZero + 3);
          ctx.fillStyle = p.expText;
          ctx.fillText(fmtMult(trajectory.maxPsi), gx - 4, gy + 6);
          ctx.fillStyle = p.compText;
          ctx.fillText(fmtMult(trajectory.minPsi), gx - 4, gy + gh + 2);
        } else {
          ctx.fillText('0°', gx - 4, yZero + 3);
          ctx.fillStyle = p.expText;
          ctx.fillText(`+${Math.round(trajectory.maxPsi)}°`, gx - 4, gy + 6);
          ctx.fillStyle = p.compText;
          ctx.fillText(`${Math.round(trajectory.minPsi)}°`, gx - 4, gy + gh + 2);
        }

        const nPts = Math.min(trajectory.count, trajXsRef.current.length);
        const xs = trajXsRef.current;
        const ys = trajYsRef.current;
        for (let i = 0; i < nPts; i++) {
          xs[i] = gx + (i / Math.max(1, nPts - 1)) * gw;
          ys[i] = yOfPsi(trajectory.psiDegs[i]);
        }

        // Smooth translucent fill toward 0 deg horizon
        ctx.save();
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, nPts);
        ctx.lineTo(xs[nPts - 1], yZero);
        ctx.lineTo(xs[0], yZero);
        ctx.closePath();
        const areaGrad = ctx.createLinearGradient(0, gy, 0, gy + gh);
        const zeroStop = Math.max(0.05, Math.min(0.95, (yZero - gy) / gh));
        areaGrad.addColorStop(0, p.expFillTop);
        areaGrad.addColorStop(zeroStop, 'rgba(0,0,0,0)');
        areaGrad.addColorStop(1, p.compFillTop);
        ctx.fillStyle = areaGrad;
        ctx.fill();
        ctx.restore();

        // Monotone cubic spline curve
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, nPts);
        ctx.strokeStyle = p.cyan;
        ctx.lineWidth = 1.9;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Node markers (filled = clean physiology; amber >= 0, indigo < 0; hollow = SQI-flagged; cyan halo = Calm >= 65%)
        for (let i = 0; i < nPts; i++) {
          const isCalm = trajectory.coherences[i] >= CALM_COHERENCE_THRESHOLD && trajectory.sqiFlags[i] === 0;
          const col = trajectory.psiDegs[i] >= 0 ? p.exp : p.comp;
          if (isCalm) {
            ctx.beginPath();
            ctx.arc(xs[i], ys[i], 5.2, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(34, 211, 238, 0.24)';
            ctx.fill();
          }
          ctx.beginPath();
          ctx.arc(xs[i], ys[i], i === nPts - 1 ? 3.5 : 2.6, 0, Math.PI * 2);
          if (trajectory.sqiFlags[i] === 1) {
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.3;
            ctx.stroke();
          } else {
            ctx.fillStyle = col;
            ctx.fill();
          }
        }

        // Compact legend
        ctx.textAlign = 'right';
        ctx.fillStyle = p.muted;
        ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
        ctx.fillText(
          lens === 'INTUITIVE' ? 'Cyan ring = Calm (>=65%)' : 'Halo = Coh >= 65%',
          px + pw - 8,
          py + ph - 6
        );
      } else {
        const cxEmpty = px + pw * 0.5;
        const cyEmpty = py + ph * 0.46;
        ctx.textAlign = 'center';
        ctx.fillStyle = p.fg;
        ctx.font = '500 11px system-ui, sans-serif';
        ctx.fillText(
          trajectory.count === 1
            ? lens === 'INTUITIVE'
              ? '1 test logged'
              : '1 trial logged'
            : lens === 'INTUITIVE'
              ? 'No tests logged yet'
              : 'Awaiting first trial',
          cxEmpty,
          cyEmpty
        );
        ctx.fillStyle = p.muted;
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.fillText(
          trajectory.count === 1
            ? 'Run 1 more to plot trend'
            : 'Tap Start, close eyes, press Space',
          cxEmpty,
          cyEmpty + 16
        );
      }
      ctx.restore();
    }

    // Top banner + aperiodic beacon when running
    ctx.textAlign = 'left';
    if (running) {
      const drift =
        0.5 + 0.28 * Math.sin(elapsed * 0.41) + 0.22 * Math.sin(elapsed * 0.663 + 1.3);
      if (!hasSidePanel) {
        const ax = width - 24;
        const ay = 18;
        ctx.beginPath();
        ctx.arc(ax, ay, 6 + drift * 5, 0, Math.PI * 2);
        ctx.fillStyle = p.expSoft;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ax, ay, 3, 0, Math.PI * 2);
        ctx.fillStyle = p.exp;
        ctx.fill();
      }
      ctx.fillStyle = rPhase === 'CUEING' ? p.cyan : p.expText;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      drawBanner(rPhase === 'CUEING' ? 'VOICE CUE ACTIVE · CLOCK STARTS AT CHIME' : c.canvasBannerActive);
    } else {
      ctx.fillStyle = p.muted;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      drawBanner(c.canvasBannerIdle);
    }
  }, []);

  // Provenance discipline: NEVER label simulated or disconnected data as Polar H10 MEASURED
  const hardwareMeasuredProvenance: MetricProvenance =
    !isSimulating && signalState.effectiveConnected && !signalState.signalNoisy
      ? 'MEASURED'
      : 'MODEL';

  // Formatted summary values
  const intuitiveTimeFeel = !latest
    ? 'Ready'
    : latest.ratio >= 1.04
      ? `Stretched ${latest.ratio.toFixed(2)}x`
      : latest.ratio <= 0.96
        ? `Flew ${latest.ratio.toFixed(2)}x`
        : 'Matched Clock';

  const intuitiveAvgDeltaPct =
    avgRatio !== null ? Math.round((avgRatio - 1) * 100) : null;

  const headerValue = useMemo(() => {
    if (isIntuitive) {
      return intuitiveAvgDeltaPct !== null
        ? `${intuitiveAvgDeltaPct >= 0 ? '+' : ''}${intuitiveAvgDeltaPct}%`
        : '--';
    }
    if (isClassical) {
      return avgRatio !== null ? `${avgRatio.toFixed(2)}x` : '--';
    }
    return avgPsi !== null ? `${avgPsi >= 0 ? '+' : ''}${avgPsi.toFixed(1)}°` : '--';
  }, [isIntuitive, isClassical, intuitiveAvgDeltaPct, avgRatio, avgPsi]);

  const coachingCue = useMemo(() => {
    if (signalState.signalNoisy) {
      return isIntuitive
        ? 'Heartbeat signal is noisy right now -- sit still for a few seconds before logging a calm comparison test.'
        : `SQI degraded (${epochRejected ? 'epoch rejected' : `artifact rate ${signalState.artifactPct}%`}); pause physiological correlation capture until contact stabilizes.`;
    }
    if (avgPsi !== null && avgRatio !== null) {
      if (isIntuitive) {
        return `Across ${modeTrials.length} ${modeLabelShort.toLowerCase()} trial${modeTrials.length === 1 ? '' : 's'}, your inner clock averaged ${
          intuitiveAvgDeltaPct !== null && intuitiveAvgDeltaPct > 3
            ? `${intuitiveAvgDeltaPct}% wider (slower-feeling time)`
            : intuitiveAvgDeltaPct !== null && intuitiveAvgDeltaPct < -3
              ? `${Math.abs(intuitiveAvgDeltaPct)}% faster-feeling time`
              : 'right alongside the real clock'
        }. Compare a normal baseline run against a calm slow-breathing run.`;
      }
      if (isClassical) {
        const errPct = sessionInsights.avgClockErrorPct ?? 0;
        const rTxt =
          sessionInsights.cohRatioR !== null
            ? ` (Coh <-> Ratio r = ${sessionInsights.cohRatioR >= 0 ? '+' : ''}${sessionInsights.cohRatioR.toFixed(2)})`
            : '';
        return `Mean production ratio (${modeLabelShort}) is ${avgRatio.toFixed(2)}x (bias ${errPct >= 0 ? '+' : ''}${errPct.toFixed(1)}%) across ${modeTrials.length} trial${modeTrials.length === 1 ? '' : 's'}${rTxt}. Keep Breath Pacer off during blind trials to avoid external metronome entrainment.`;
      }
      return `Mean subjective axis rotation (${modeLabelShort}) is ${avgPsi >= 0 ? '+' : ''}${avgPsi.toFixed(1)}° across ${modeTrials.length} trial${modeTrials.length === 1 ? '' : 's'}${
        sessionInsights.cohPsiR !== null
          ? ` (Coh <-> ψ r = ${sessionInsights.cohPsiR >= 0 ? '+' : ''}${sessionInsights.cohPsiR.toFixed(2)})`
          : ''
      }; deeper stillness often rotates subjective time above the clock horizon.`;
    }
    if (isIntuitive) {
      return 'Pick 30s, press Start Test, close your eyes, and tap Spacebar when it feels done -- no mental counting.';
    }
    if (isClassical) {
      return 'Run a 30s blind interval production trial with eyes closed and no silent counting; compare baseline autonomic state vs. post-breathing calm state.';
    }
    return 'Run a 30s blind interval with eyes closed -- rest in somatic stillness rather than mental counting to sample subjective time dilation.';
  }, [
    signalState.signalNoisy,
    signalState.artifactPct,
    epochRejected,
    avgPsi,
    avgRatio,
    isIntuitive,
    isClassical,
    modeTrials.length,
    modeLabelShort,
    intuitiveAvgDeltaPct,
    sessionInsights.avgClockErrorPct,
    sessionInsights.cohRatioR,
    sessionInsights.cohPsiR
  ]);

  const handlePauseLinkedPacer = useCallback(() => {
    if (onStopPacer) {
      onStopPacer();
    } else if (breathSnap?.isRunning && breathSnap.onToggleRun) {
      breathSnap.onToggleRun();
    }
  }, [onStopPacer, breathSnap]);

  const handleStartCalmPrepPacer = useCallback(() => {
    if (onSetPacerRate) {
      onSetPacerRate(6.0, true, 0.42);
    } else if (breathSnap?.onSetRateBpm) {
      breathSnap.onSetRateBpm(6.0, true, 0.42);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [onSetPacerRate, breathSnap, onOpenBreathPacer]);

  const canControlPacer = Boolean(onSetPacerRate || breathSnap?.onSetRateBpm || onOpenBreathPacer);
  const activeAudioCount =
    (audioPrefs.thetaBed ? 1 : 0) +
    (audioPrefs.trialChimes ? 1 : 0) +
    (audioPrefs.spokenGuide ? 1 : 0);

  const tdSummary = useMemo(
    () =>
      computeTimeDilationIntuitiveSummary({
        drillMode,
        isRunning,
        runPhase,
        targetSec,
        latest: latest
          ? {
              targetSec: latest.targetSec,
              objectiveSec: latest.objectiveSec,
              ratio: latest.ratio,
              meanCoherence: latest.meanCoherence
            }
          : null,
        avgRatio,
        modeTrialsCount: modeTrials.length,
        calmCount: sessionInsights.calmCount,
        baseCount: sessionInsights.baseCount,
        calmMeanRatio: sessionInsights.calmMeanRatio,
        baseMeanRatio: sessionInsights.baseMeanRatio,
        liveCoherence: signalState.liveCoherence
      }),
    [drillMode, isRunning, runPhase, targetSec, latest, avgRatio, modeTrials.length, sessionInsights, signalState.liveCoherence]
  );

  const tdCoaching = useMemo(
    () =>
      buildTimeDilationIntuitiveCoaching({
        drillMode,
        runPhase,
        targetSec,
        pacerActive,
        signalNoisy: signalState.signalNoisy,
        latest: latest
          ? {
              targetSec: latest.targetSec,
              objectiveSec: latest.objectiveSec,
              ratio: latest.ratio,
              meanCoherence: latest.meanCoherence
            }
          : null
      }),
    [drillMode, runPhase, targetSec, pacerActive, signalState.signalNoisy, latest]
  );

  const tdRedrawKey = `${drillMode}-${runPhase}-${targetSec}-${analogDimAfter10s ? 1 : 0}-${modeTrials.length}-${isDarkMode ? 1 : 0}-${isIntuitive ? 1 : 0}`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={copy.title}
      subtitle={copy.subtitle}
      icon={<Clock className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />}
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
        active: audioPrefs.thetaBed,
        onToggle: toggleThetaBed,
        onStop: stopThetaBed,
        onPreempt: stopThetaBed,
        buttonLabel: masterMuted ? 'Muted' : audioPrefs.thetaBed ? 'Tone On' : 'Audio',
        profileLabel: copy.audioProfileLabel,
        tuningSummary: audioPrefs.thetaBed
          ? '144 Hz L / 151.1 Hz R · 7.1 Hz Theta'
          : 'Off (opt-in)'
      }}
      journeyValue={avgRatio !== null ? Math.abs(avgRatio - 1) * 100 : null}
      headerContent={
        <HeaderStatusReadout
          label={copy.headerLabel}
          value={headerValue}
          accentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
        />
      }
      coachingPrefix={isIntuitive ? undefined : copy.coachingPrefix}
      coachingAccentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
      coachingCue={isIntuitive ? undefined : coachingCue}
    >
      {isIntuitive ? (
        <TimeDilationIntuitiveBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          drillMode={drillMode}
          setDrillMode={setDrillMode}
          targetSec={targetSec}
          setTargetSec={setTargetSec}
          analogDimAfter10s={analogDimAfter10s}
          setAnalogDimAfter10s={setAnalogDimAfter10s}
          runPhase={runPhase}
          isRunning={isRunning}
          canControlPacer={canControlPacer}
          isPacerRunning={pacerActive}
          onStartCalmPrepPacer={handleStartCalmPrepPacer}
          onPauseLinkedPacer={handlePauseLinkedPacer}
          onBeginTrial={beginTrial}
          onRecordMark={recordMark}
          onStopDrill={stopDrill}
          onClearTrials={handleClearTrials}
          modeTrials={modeTrials}
          masterMuted={masterMuted}
          audioPrefs={audioPrefs}
          onToggleThetaBed={toggleThetaBed}
          onUpdateAudioPrefs={updateAudioPrefs}
          onSilenceAllAudio={silenceAllAudio}
          audioNotice={cueNotice ? `${cueNotice.title}: ${cueNotice.detail}` : null}
          onDismissAudioNotice={() => setCueNotice(null)}
          summary={tdSummary}
          coaching={tdCoaching}
          onDrawStage={handleDraw}
          redrawKey={tdRedrawKey}
        />
      ) : (
        <TimeDilationEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          isIntuitive={isIntuitive}
          isClassical={isClassical}
          globalLens={globalLens}
          isSimulating={Boolean(isSimulating)}
          pmdEcgActive={Boolean(pmdEcgActive)}
          drillMode={drillMode}
          setDrillMode={setDrillMode}
          targetSec={targetSec}
          setTargetSec={setTargetSec}
          analogDimAfter10s={analogDimAfter10s}
          setAnalogDimAfter10s={setAnalogDimAfter10s}
          runPhase={runPhase}
          isRunning={isRunning}
          statusBadge={statusBadge}
          signalState={signalState}
          epochRejected={Boolean(epochRejected)}
          chestRespRate={chestRespRef.current}
          copy={copy as unknown as Record<string, string>}
          audioPrefs={audioPrefs}
          activeAudioCount={activeAudioCount}
          showAudioDrawer={showAudioDrawer}
          setShowAudioDrawer={setShowAudioDrawer}
          showVoiceStudio={showVoiceStudio}
          setShowVoiceStudio={setShowVoiceStudio}
          masterMuted={masterMuted}
          cueCfg={cueCfg}
          onUpdateCueConfig={patch => sensoryCueEngine.updateConfig(patch)}
          cueNotice={cueNotice}
          pacerActive={pacerActive}
          canControlPacer={canControlPacer}
          breathRateBpm={breathSnap?.rateBpm}
          hasPacerRateSetter={Boolean(onSetPacerRate || breathSnap?.onSetRateBpm)}
          onStartCalmPrepPacer={handleStartCalmPrepPacer}
          onPauseLinkedPacer={handlePauseLinkedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          lastSaveBlockedNote={lastSaveBlockedNote}
          latest={latest}
          modeTrials={modeTrials}
          modeLabelShort={modeLabelShort}
          transientTrials={transientTrials}
          transientIds={transientIds}
          avgRatio={avgRatio}
          avgPsi={avgPsi}
          intuitiveTimeFeel={intuitiveTimeFeel}
          intuitiveAvgDeltaPct={intuitiveAvgDeltaPct}
          hardwareMeasuredProvenance={hardwareMeasuredProvenance}
          sessionInsights={sessionInsights}
          pal={pal}
          canTagCardiacPhase={canTagCardiacPhase}
          phaseTrialActive={phaseTrialActive}
          phaseTrials={phaseTrials}
          setPhaseTrials={setPhaseTrials}
          cardiacSummary={cardiacSummary}
          onCardiacPhaseTap={handleCardiacPhaseTap}
          onBeginTrial={beginTrial}
          onRecordMark={recordMark}
          onStopDrill={stopDrill}
          onUpdateAudioPrefs={updateAudioPrefs}
          onToggleThetaBed={toggleThetaBed}
          onPlayPreviewChime={() => playOptInChime('crystal', 528, true)}
          onSilenceAllAudio={silenceAllAudio}
          onExportTrialsCsv={exportTrialsCsv}
          onClearTrials={handleClearTrials}
          onDraw={handleDraw}
          describeTrialByLens={describeTrialByLens}
        />
      )}
        </ModuleWrapper>
  );
};
