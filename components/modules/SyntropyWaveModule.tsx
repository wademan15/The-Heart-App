import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Waves,
  BookmarkPlus,
  Download,
  Trash2,
  Pause,
  Play,
  ChevronDown,
  ChevronUp,
  X,
  FileJson,
  RotateCcw,
  Wind,
  AlertTriangle,
  ShieldCheck,
  VolumeX
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout,
  ScienceLens
} from '../shared/DualLensCard';
import {
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  glide,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import {
  ALPHA1_MIN_BEATS,
  ALPHA2_MIN_BEATS,
  CORE_MIN_BEATS,
  MAX_SNAPSHOTS,
  REGIME_HOLD_MS,
  SAMPEN_MIN_BEATS,
  SETTLE_WINDOW_MS,
  SMOOTH_TAU_SEC,
  SURROGATE_MIN_BEATS,
  TRAIL_MAX,
  TREND_MAX_POINTS,
  TREND_SAMPLE_MS,
  WAVE_GRID_POINTS,
  buildTrendSplineCache,
  computeDualWaveProfile,
  computeSettledSnapshotValues,
  createRegimeHysteresisState,
  createSyntropySmoothState,
  evaluateSyntropyPersistenceGuard,
  evaluateSyntropySignalState,
  findNearestTrendPoint,
  formatSnapshotsCsv,
  parseStoredSnapshots,
  resolveBreathPacing,
  resolveMetricProvenance,
  shouldResetSessionBuffers,
  stepRegimeHysteresis,
  stepSyntropySmooth,
  type RegimeHysteresisState,
  type SyntropyBreathPacing,
  type SyntropyHorizonEntry,
  type SyntropyRawSample,
  type SyntropyRegime,
  type SyntropySignalState,
  type SyntropySmoothState,
  type SyntropyTrendCache,
  type SyntropyTrendPoint
} from '../../services/syntropy_waveDsp';
import { syntropyWaveAudio } from '../../services/syntropy_waveAudio';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge, type DockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  BreathPhase,
  ReadinessMetrics,
  SyntropyMetrics,
  TakensInfoFlowMetrics
} from '../../types';

interface SyntropyWaveModuleProps {
  id: string;
  index: number;
  syntropy: SyntropyMetrics;
  readiness: ReadinessMetrics;
  takensInfoFlow?: TakensInfoFlowMetrics;
  /** Optional live respiratory rate (breaths/min) to pace visual field rings to live breathing. */
  respRate?: number;
  /** Optional chest-accelerometer respiratory rate (breaths/min) from Polar H10 ACC. */
  chestRespBpm?: number;
  alpha1: number;
  alpha2: number;
  sampEn: number;
  portaIndex: number;
  guzikIndex: number;
  /** Optional sanitizer / SQI gate telemetry from App.tsx */
  epochRejected?: boolean;
  artifactRate?: number;
  /** Optional live hardware vs simulator provenance flags from App.tsx */
  isConnected?: boolean;
  isSimulating?: boolean;
  /** Optional latest beat timestamp (ms) for strict freshness detection */
  lastBeatTime?: number;
  /** Optional linked central Breath Pacer state & controls (never spawns a duplicate internal pacer) */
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
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

const STORAGE_KEY = 'heart_syntropy_horizon_v1';
const COHERENT_PACE_BPM = 6.0;
const COHERENT_INHALE_FRAC = 0.42;

const REGIME_COLORS_DARK: Record<SyntropyRegime, string> = {
  SYNTROPIC_ATTRACTOR: '#22d3ee',
  BALANCED: '#34d399',
  ENTROPIC_DISPERSION: '#fb7185',
  RIGID_LOCK: '#f59e0b',
  CALIBRATING: '#94a3b8'
};

const REGIME_COLORS_LIGHT: Record<SyntropyRegime, string> = {
  SYNTROPIC_ATTRACTOR: '#0891b2',
  BALANCED: '#059669',
  ENTROPIC_DISPERSION: '#e11d48',
  RIGID_LOCK: '#d97706',
  CALIBRATING: '#64748b'
};

const REGIME_LABELS: Record<ScienceLens, Record<SyntropyRegime, string>> = {
  INTUITIVE: {
    SYNTROPIC_ATTRACTOR: 'Gathering into order',
    BALANCED: 'Balanced',
    ENTROPIC_DISPERSION: 'Scattered',
    RIGID_LOCK: 'Too rigid',
    CALIBRATING: 'Listening'
  },
  CLASSICAL: {
    SYNTROPIC_ATTRACTOR: 'High complexity order',
    BALANCED: 'Balanced complexity',
    ENTROPIC_DISPERSION: 'High dispersion',
    RIGID_LOCK: 'Low-variability lock',
    CALIBRATING: 'Calibrating'
  },
  FRONTIER: {
    SYNTROPIC_ATTRACTOR: 'Syntropic attractor',
    BALANCED: 'Balanced dual-wave',
    ENTROPIC_DISPERSION: 'Entropic dispersion',
    RIGID_LOCK: 'Rigid lock',
    CALIBRATING: 'Calibrating'
  }
};

interface LensCopy {
  title: string;
  subtitle: string;
  syn: string;
  synSub: string;
  net: string;
  netSub: string;
  mi: string;
  miSub: string;
  se: string;
  a1: string;
  a2: string;
  conv: string;
  div: string;
  asym: string;
  asymShort: string;
  iaaftLabel: string;
  breathDirLabel: string;
  shuffleLabel: string;
  markovNet: string;
  markovCreate: string;
  markovDiss: string;
  markovSpread: string;
}

const LENS_COPY: Record<ScienceLens, LensCopy> = {
  INTUITIVE: {
    title: 'Order vs. Disorder in Your Heartbeat',
    subtitle: 'Is your rhythm healthily organized, too rigid, or too random?',
    syn: 'Order Score',
    synSub: 'how organized your rhythm is',
    net: 'Order vs. Noise',
    netSub: 'above 0 = more order',
    mi: 'Beat-to-Beat Memory',
    miSub: 'how steady each step is',
    se: 'Randomness',
    a1: 'Short-term Pattern',
    a2: 'Long-term Pattern',
    conv: 'ORDER',
    div: 'NOISE',
    asym: 'SPEED-UP vs SLOW-DOWN',
    asymShort: 'ASYMMETRY',
    iaaftLabel: 'Real Direction in Time?',
    breathDirLabel: 'Who Leads: Breath or Heart?',
    shuffleLabel: 'Beats Random Order?',
    markovNet: 'Rhythm Drift',
    markovCreate: 'Push Outward',
    markovDiss: 'Settling Inward',
    markovSpread: 'Pattern Variety'
  },
  CLASSICAL: {
    title: 'Nonlinear HRV Complexity & Time Irreversibility',
    subtitle: 'DFA alpha1/alpha2 · Sample Entropy · IAAFT Surrogates · Cardiorespiratory Coupling',
    syn: 'Complexity Composite',
    synSub: 'coherence + fractal balance',
    net: 'Net Order Balance',
    netSub: 'Order - Dispersion',
    mi: 'Lag-1 Mutual Info',
    miSub: 'Gaussian, nats',
    se: 'Sample Entropy',
    a1: 'DFA alpha1 (Short)',
    a2: 'DFA alpha2 (Long)',
    conv: 'ORDER TERM',
    div: 'DISPERSION',
    asym: 'TIME IRREVERSIBILITY',
    asymShort: 'IRREVERSIBILITY',
    iaaftLabel: 'Surrogate Irreversibility (IAAFT)',
    breathDirLabel: 'Breath <-> Heart Direction',
    shuffleLabel: 'Lag-1 Memory vs Shuffles',
    markovNet: 'Markov Net Flow',
    markovCreate: 'Info Creation (+Delta)',
    markovDiss: 'Info Dissipation (-Delta)',
    markovSpread: 'Scaling Spread'
  },
  FRONTIER: {
    title: 'Syntropy Dual-Wave & Retrocausal Entropy Field',
    subtitle: 'Fantappie Converging vs. Retarded Waves · DFA alpha1/alpha2 · Time Asymmetry',
    syn: 'Syntropy Index',
    synSub: 'converging-wave dominance',
    net: 'Net Negentropy',
    netSub: 'Converging - Retarded',
    mi: 'Predictive Mutual Info',
    miSub: 'lag-1 RR coupling, nats',
    se: 'Sample Entropy',
    a1: 'DFA alpha1 (Short)',
    a2: 'DFA alpha2 (Horizon)',
    conv: 'CONVERGING',
    div: 'DIVERGING',
    asym: 'TIME ASYMMETRY',
    asymShort: 'ASYMMETRY',
    iaaftLabel: 'Time-Arrow Test (99x IAAFT)',
    breathDirLabel: 'Cardio-Respiratory Flow',
    shuffleLabel: 'Temporal Memory vs Null',
    markovNet: 'Markov Net Info Flow',
    markovCreate: 'Entropy Creation (+Delta)',
    markovDiss: 'Negentropic Settling (-Delta)',
    markovSpread: 'Attractor Spread'
  }
};

function buildCoachingCopy(
  lens: ScienceLens,
  regime: SyntropyRegime,
  signalState: SyntropySignalState,
  beatCount: number,
  net: number
): { prefix: string; text: string } {
  if (signalState.signalNoisy) {
    if (lens === 'INTUITIVE') {
      return {
        prefix: 'Signal Pause',
        text: 'Chest-strap noise detected. Sit still briefly and adjust contact; tracking resumes automatically once clean heartbeats return.'
      };
    }
    return {
      prefix: 'SQI Gate Active',
      text: `Excess beat artifacts (${signalState.artifactPct}%) or epoch rejection paused EMA updates, attractor streaks, and snapshot recording until clean NN intervals return.`
    };
  }

  if (signalState.warmupStage === 'WAITING' || !signalState.isSignalFresh) {
    return {
      prefix: lens === 'INTUITIVE' ? 'Waiting for Heartbeat' : 'Awaiting Telemetry',
      text:
        lens === 'INTUITIVE'
          ? 'Connect your heart strap or start the live feed to watch your heartbeat pattern unfold.'
          : 'Waiting for fresh RR intervals (>= 16 beats) before initializing nonlinear complexity and time-asymmetry estimators.'
    };
  }

  if (signalState.warmupStage === 'CALIBRATING' || regime === 'CALIBRATING') {
    return {
      prefix: lens === 'INTUITIVE' ? 'Warming Up' : 'Calibrating',
      text:
        lens === 'INTUITIVE'
          ? `Collecting your first ${CORE_MIN_BEATS} clean heartbeats (${Math.min(beatCount, CORE_MIN_BEATS)}/${CORE_MIN_BEATS}). Breathe naturally while the picture settles.`
          : `Acquiring initial ${CORE_MIN_BEATS}-beat baseline (${Math.min(beatCount, CORE_MIN_BEATS)}/${CORE_MIN_BEATS}). DFA alpha1 activates at ${ALPHA1_MIN_BEATS} beats and alpha2 at ${ALPHA2_MIN_BEATS} beats.`
    };
  }

  if (regime === 'SYNTROPIC_ATTRACTOR') {
    if (lens === 'INTUITIVE') {
      return {
        prefix: 'Organized Flow',
        text: `Your heartbeat is flexible, smooth, and well-organized (balance ${net >= 0 ? '+' : ''}${net}). Keep breathing softly without forcing.`
      };
    }
    if (lens === 'CLASSICAL') {
      return {
        prefix: 'High Complexity Order',
        text: `Strong autonomic organization (net ${net >= 0 ? '+' : ''}${net}) balancing healthy 1/f scaling with coherent cardiorespiratory rhythm.`
      };
    }
    return {
      prefix: 'Syntropic Attractor',
      text: `Converging negentropic order leads diverging dispersion (net ${net >= 0 ? '+' : ''}${net}); fractal criticality and phase coupling are reinforcing constructively.`
    };
  }

  if (regime === 'ENTROPIC_DISPERSION') {
    if (lens === 'INTUITIVE') {
      return {
        prefix: 'Scattered Rhythm',
        text: 'Your rhythm is noisy and jumping around. Slow your exhale slightly or link the 6/min Breath Pacer to help it gather into order.'
      };
    }
    if (lens === 'CLASSICAL') {
      return {
        prefix: 'High Dispersion',
        text: 'Elevated Sample Entropy and reduced coherence dominate the window. Steady slow breathing near 0.10 Hz restores vagal-baroreflex structure.'
      };
    }
    return {
      prefix: 'Entropic Dispersion',
      text: 'Retarded diverging wave dominates over converging order. Couple into slow 0.10 Hz breathing to pull the field back toward positive negentropy.'
    };
  }

  if (regime === 'RIGID_LOCK') {
    if (lens === 'INTUITIVE') {
      return {
        prefix: 'Too Rigid',
        text: 'Your heartbeat is acting like a stiff metronome. Relax your jaw and shoulders and let each breath soften so natural variety returns.'
      };
    }
    if (lens === 'CLASSICAL') {
      return {
        prefix: 'Low-Variability Lock',
        text: 'High DFA alpha1 (> 1.25) with suppressed Sample Entropy indicates overly rigid regulation. Ease effortful pacing to restore adaptive 1/f complexity.'
      };
    }
    return {
      prefix: 'Rigid Lock',
      text: 'Over-constrained dynamics suppress adaptive complexity; soften respiratory effort so the system returns toward critical 1/f flexibility.'
    };
  }

  // BALANCED
  if (lens === 'INTUITIVE') {
    return {
      prefix: 'Balanced Rhythm',
      text: 'Your heartbeat sits comfortably between rigid and random. Gentle, unhurried exhales can lift order even higher.'
    };
  }
  if (lens === 'CLASSICAL') {
    return {
      prefix: 'Balanced Complexity',
      text: 'Short-range fractal order and stochastic entropy remain balanced. Unforced slow breathing near 6 breaths/min shifts balance toward higher coherence.'
    };
  }
  return {
    prefix: 'Balanced Dual-Wave',
    text: 'Converging syntropic and retarded entropic terms are near equilibrium. Smooth resonant breathing tips the interference field into net negentropy.'
  };
}

function loadSavedSnapshots(): SyntropyHorizonEntry[] {
  try {
    return parseStoredSnapshots(localStorage.getItem(STORAGE_KEY), MAX_SNAPSHOTS);
  } catch {
    return [];
  }
}

function persistHardwareSnapshots(list: SyntropyHorizonEntry[]): void {
  try {
    const persistentOnly = list.filter(item => !item.ephemeral).slice(0, MAX_SNAPSHOTS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persistentOnly));
  } catch {
    // Ignore storage quota errors
  }
}

function downloadBlob(content: string, type: string, filename: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const fmtNet = (v: number): string => `${v >= 0 ? '+' : ''}${v}`;

export const SyntropyWaveModule: React.FC<SyntropyWaveModuleProps> = ({
  id,
  index,
  syntropy,
  readiness,
  takensInfoFlow,
  respRate,
  chestRespBpm,
  alpha1,
  alpha2,
  sampEn,
  portaIndex,
  guzikIndex,
  epochRejected = false,
  artifactRate,
  isConnected,
  isSimulating = false,
  lastBeatTime,
  pacerState,
  breathConfig,
  isPacerRunning = false,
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

  const L = LENS_COPY[globalLens] ?? LENS_COPY.CLASSICAL;
  const plain = globalLens === 'INTUITIVE';
  const regimeLabels = REGIME_LABELS[globalLens] ?? REGIME_LABELS.CLASSICAL;
  const regimePalette = isDarkMode ? REGIME_COLORS_DARK : REGIME_COLORS_LIGHT;

  const [snapshots, setSnapshots] = useState<SyntropyHorizonEntry[]>(() => loadSavedSnapshots());
  const [isStill, setIsStill] = useState(false);
  const [settledCapture, setSettledCapture] = useState(true);
  const [noteDraft, setNoteDraft] = useState('');
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [audioActive, setAudioActive] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [hoveredPoint, setHoveredPoint] = useState<SyntropyTrendPoint | null>(null);
  const [bridgeSnap, setBridgeSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );

  const audioNoticeTimerRef = useRef<number | null>(null);
  const bridgeSnapRef = useRef<DockedBreathSnapshot | null>(bridgeSnap);
  bridgeSnapRef.current = bridgeSnap;

  useEffect(() => {
    return breathSessionBridge.subscribe(snap => {
      bridgeSnapRef.current = snap;
      setBridgeSnap(snap);
    });
  }, []);

  // Subscribe to native audio engine (OFF by default on mount; syncs immediately on mute/preemption)
  useEffect(() => {
    const unsubAudio = syntropyWaveAudio.subscribe(active => {
      setAudioActive(prev => (prev === active ? prev : active));
    });
    const unsubMute = audioArbiter.subscribeMute(muted => {
      if (!muted) setAudioNotice(null);
    });
    return () => {
      unsubAudio();
      unsubMute();
    };
  }, []);

  // Stop & suspend idle AudioContext when module is hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      syntropyWaveAudio.stop();
    } else if (isHidden) {
      syntropyWaveAudio.onUnmount();
    }
    return () => {
      syntropyWaveAudio.onUnmount();
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = null;
      }
    };
  }, [isHidden, isPowered]);

  // Live prop refs for 60 fps canvas & 1 Hz timers
  const syntropyRef = useRef(syntropy);
  syntropyRef.current = syntropy;
  const readinessRef = useRef(readiness);
  readinessRef.current = readiness;
  const epochRejectedRef = useRef(epochRejected);
  epochRejectedRef.current = epochRejected;
  const artifactRateRef = useRef(artifactRate);
  artifactRateRef.current = artifactRate;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const lastBeatTimeRef = useRef(lastBeatTime);
  lastBeatTimeRef.current = lastBeatTime;
  const chestRespBpmRef = useRef(chestRespBpm);
  chestRespBpmRef.current = chestRespBpm;
  const respRateRef = useRef(respRate);
  respRateRef.current = respRate;
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const breathConfigRef = useRef(breathConfig);
  breathConfigRef.current = breathConfig;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;
  const audioActiveRef = useRef(audioActive);
  audioActiveRef.current = audioActive;
  const isStillRef = useRef(isStill);
  isStillRef.current = isStill;

  // ---- Smoothed telemetry, regime hysteresis, trend cache & streak refs ----
  const smoothRef = useRef<SyntropySmoothState>(createSyntropySmoothState());
  const regimeRef = useRef<RegimeHysteresisState>(createRegimeHysteresisState());
  const rawRef = useRef<SyntropyRawSample[]>([]);
  const trendRef = useRef<SyntropyTrendPoint[]>([]);
  const trendCacheRef = useRef<SyntropyTrendCache>(buildTrendSplineCache([]));
  const trailRef = useRef<{ x: number; y: number }[]>([]);
  const lastTrendRef = useRef(0);
  const prevBeatCountRef = useRef(0);
  const lastTelemetryAtRef = useRef(0);
  const streakRef = useRef({ currentSec: 0, longestSec: 0 });

  // 60 fps glided visual state + zero-allocation wave & spline scratch buffers
  const visRef = useRef({
    syn: 0,
    net: 0,
    conv: 0,
    ret: 0,
    porta: 50,
    guzik: 50,
    swell: 0.5,
    breathPhase: 0,
    travelPhase: 0
  });
  const waveXRef = useRef(new Float32Array(WAVE_GRID_POINTS));
  const waveNetYRef = useRef(new Float32Array(WAVE_GRID_POINTS));
  const waveConvYRef = useRef(new Float32Array(WAVE_GRID_POINTS));
  const waveRetYRef = useRef(new Float32Array(WAVE_GRID_POINTS));
  const waveNetBufRef = useRef(new Float32Array(WAVE_GRID_POINTS));
  const waveConvBufRef = useRef(new Float32Array(WAVE_GRID_POINTS));
  const waveRetBufRef = useRef(new Float32Array(WAVE_GRID_POINTS));
  const trendXsRef = useRef(new Float32Array(TREND_MAX_POINTS));
  const trendSynYsRef = useRef(new Float32Array(TREND_MAX_POINTS));
  const trendNetYsRef = useRef(new Float32Array(TREND_MAX_POINTS));
  const trendBaseYsRef = useRef(new Float32Array(TREND_MAX_POINTS));
  const hoverXRef = useRef<number | null>(null);
  const trendRectRef = useRef({ padL: 34, padR: 34, width: 1 });

  const [display, setDisplay] = useState<{
    syn: number;
    net: number;
    mi: number;
    regime: SyntropyRegime;
    currentStreakSec: number;
    longestStreakSec: number;
    signalState: SyntropySignalState;
  }>(() => ({
    syn: 0,
    net: 0,
    mi: 0,
    regime: 'CALIBRATING',
    currentStreakSec: 0,
    longestStreakSec: 0,
    signalState: evaluateSyntropySignalState({
      nowMs: Date.now(),
      beatCount: syntropy.beatCount ?? 0,
      regime: syntropy.regime,
      lastTelemetryAtMs: 0,
      lastBeatTime,
      epochRejected,
      artifactRate,
      readinessArtifactPct: readiness?.artifactPercentage,
      readinessStatusReason: readiness?.statusReason,
      isConnected,
      isSimulating
    })
  }));
  const [trendVersion, setTrendVersion] = useState(0);
  const signalStateRef = useRef<SyntropySignalState>(display.signalState);
  signalStateRef.current = display.signalState;

  const resetSessionCaches = useCallback((clearSmooth = true) => {
    if (clearSmooth) {
      smoothRef.current = createSyntropySmoothState();
      regimeRef.current = createRegimeHysteresisState();
      rawRef.current = [];
      visRef.current.syn = 0;
      visRef.current.net = 0;
      visRef.current.conv = 0;
      visRef.current.ret = 0;
      visRef.current.porta = 50;
      visRef.current.guzik = 50;
    }
    trendRef.current = [];
    trendCacheRef.current = buildTrendSplineCache([]);
    trailRef.current = [];
    lastTrendRef.current = 0;
    streakRef.current = { currentSec: 0, longestSec: 0 };
    hoverXRef.current = null;
    setHoveredPoint(null);
    if (clearSmooth) {
      setDisplay(prev => ({
        ...prev,
        syn: 0,
        net: 0,
        mi: 0,
        regime: 'CALIBRATING',
        currentStreakSec: 0,
        longestStreakSec: 0
      }));
    } else {
      setDisplay(prev => ({
        ...prev,
        currentStreakSec: 0,
        longestStreakSec: 0
      }));
    }
    setTrendVersion(v => v + 1);
  }, []);

  const readBreathPacing = useCallback((): SyntropyBreathPacing => {
    const snap = bridgeSnapRef.current;
    return resolveBreathPacing({
      bridgeRunning: Boolean(snap?.isRunning),
      bridgeOrbScale: snap?.orbScale,
      bridgeRateBpm: snap?.rateBpm,
      bridgePhaseLabel: snap?.phaseLabel,
      bridgeMetaText: snap?.metaText,
      isPacerRunning: isPacerRunningRef.current,
      pacerPhase: pacerStateRef.current?.phase,
      pacerProgress: pacerStateRef.current?.progress,
      breathConfig: breathConfigRef.current,
      chestRespBpm: chestRespBpmRef.current,
      respRate: respRateRef.current
    });
  }, []);

  // ---- Telemetry ingestion (resets on empty buffer/drop; pauses updates during SQI gate) ----
  useEffect(() => {
    if (!isPowered) return;
    const now = Date.now();
    const beatCount = syntropy.beatCount ?? 0;

    if (beatCount > 0) {
      lastTelemetryAtRef.current = now;
    }

    if (
      shouldResetSessionBuffers(prevBeatCountRef.current, beatCount, syntropy.regime) ||
      (beatCount === 0 && (trendRef.current.length > 0 || smoothRef.current.init))
    ) {
      resetSessionCaches();
    }
    prevBeatCountRef.current = beatCount;

    const sig = evaluateSyntropySignalState({
      nowMs: now,
      beatCount,
      regime: syntropy.regime,
      lastTelemetryAtMs: lastTelemetryAtRef.current,
      lastBeatTime,
      epochRejected,
      artifactRate,
      readinessArtifactPct: readiness?.artifactPercentage,
      readinessStatusReason: readiness?.statusReason,
      isConnected,
      isSimulating
    });

    // Gate out noisy epochs (>20% artifacts or epochRejected) so corrupted beats never pollute EMA/trend/snapshots
    if (sig.signalNoisy || !sig.isSignalFresh) {
      return;
    }

    smoothRef.current = stepSyntropySmooth(
      smoothRef.current,
      {
        syntropyIndex: syntropy.syntropyIndex,
        netNegentropy: syntropy.netNegentropy,
        convergingGain: syntropy.convergingGain,
        retardedDivergence: syntropy.retardedDivergence,
        predictiveMutualInfo: syntropy.predictiveMutualInfo,
        portaIndex: portaIndex || 50,
        guzikIndex: guzikIndex || 50,
        regime: syntropy.regime
      },
      now,
      SMOOTH_TAU_SEC
    );

    regimeRef.current = stepRegimeHysteresis(
      regimeRef.current,
      syntropy.regime,
      now,
      REGIME_HOLD_MS
    );

    if (syntropy.regime !== 'CALIBRATING' && smoothRef.current.init) {
      rawRef.current.push({
        t: now,
        syn: syntropy.syntropyIndex,
        net: syntropy.netNegentropy,
        a1: alpha1 || 0,
        a2: alpha2 || 0,
        se: sampEn || 0
      });
      const cutoff = now - SETTLE_WINDOW_MS;
      while (rawRef.current.length && rawRef.current[0].t < cutoff) {
        rawRef.current.shift();
      }

      if (now - lastTrendRef.current >= TREND_SAMPLE_MS) {
        lastTrendRef.current = now;
        const s = smoothRef.current;
        const prevPt = trendRef.current[trendRef.current.length - 1];
        const pointT = prevPt ? Math.max(now, prevPt.t + 1) : now;
        trendRef.current.push({
          t: pointT,
          syn: s.syn,
          net: s.net,
          regime: regimeRef.current.stable
        });
        if (trendRef.current.length > TREND_MAX_POINTS) trendRef.current.shift();
        trendCacheRef.current = buildTrendSplineCache(trendRef.current);

        trailRef.current.push({ x: s.porta, y: s.guzik });
        if (trailRef.current.length > TRAIL_MAX) trailRef.current.shift();
        setTrendVersion(v => v + 1);
      }
    }
  }, [
    syntropy,
    readiness,
    portaIndex,
    guzikIndex,
    alpha1,
    alpha2,
    sampEn,
    epochRejected,
    artifactRate,
    isConnected,
    isSimulating,
    lastBeatTime,
    isPowered,
    resetSessionCaches
  ]);

  // Reset caches cleanly if hardware disconnects explicitly while not simulating
  useEffect(() => {
    if (isConnected === false && !isSimulating) {
      prevBeatCountRef.current = 0;
      lastTelemetryAtRef.current = 0;
      resetSessionCaches();
    }
  }, [isConnected, isSimulating, resetSessionCaches]);

  // ---- 1 Hz display refresh, freshness watchdog, attractor streak & native audio modulation ----
  useEffect(() => {
    if (!isPowered || isHidden) return;
    let lastTickMs = Date.now();

    const tick = () => {
      const now = Date.now();
      const dtSec = Math.max(0, Math.min(2, (now - lastTickMs) / 1000));
      lastTickMs = now;

      const synProps = syntropyRef.current;
      const rdProps = readinessRef.current;
      const sig = evaluateSyntropySignalState({
        nowMs: now,
        beatCount: synProps.beatCount ?? 0,
        regime: synProps.regime,
        lastTelemetryAtMs: lastTelemetryAtRef.current,
        lastBeatTime: lastBeatTimeRef.current,
        epochRejected: epochRejectedRef.current,
        artifactRate: artifactRateRef.current,
        readinessArtifactPct: rdProps?.artifactPercentage,
        readinessStatusReason: rdProps?.statusReason,
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current
      });

      const s = smoothRef.current;
      const stableRegime: SyntropyRegime =
        sig.coreReady && s.init ? regimeRef.current.stable : 'CALIBRATING';

      // Session Syntropic Attractor streak (strictly paused on SQI noise, stale signal, or freeze)
      if (!isStillRef.current && !sig.signalNoisy) {
        if (stableRegime === 'SYNTROPIC_ATTRACTOR' && sig.isSignalFresh) {
          streakRef.current.currentSec += dtSec;
          if (streakRef.current.currentSec > streakRef.current.longestSec) {
            streakRef.current.longestSec = streakRef.current.currentSec;
          }
        } else {
          streakRef.current.currentSec = 0;
        }
      }

      if (audioActiveRef.current) {
        const bp = readBreathPacing();
        syntropyWaveAudio.update(
          s.syn,
          s.net,
          sig.coreReady && !sig.signalNoisy && s.init,
          bp.normalizedSwell
        );
      }

      setDisplay(prev => {
        const nextSyn = s.init && sig.coreReady ? Math.round(s.syn) : 0;
        const nextNet = s.init && sig.coreReady ? Math.round(s.net) : 0;
        const nextMi = s.init && sig.coreReady ? Number(s.mi.toFixed(2)) : 0;
        const nextCurStreak = Math.floor(streakRef.current.currentSec);
        const nextBestStreak = Math.floor(streakRef.current.longestSec);
        const sameSig =
          prev.signalState.signalNoisy === sig.signalNoisy &&
          prev.signalState.dfaArtifactCaution === sig.dfaArtifactCaution &&
          prev.signalState.artifactPct === sig.artifactPct &&
          prev.signalState.isSignalFresh === sig.isSignalFresh &&
          prev.signalState.isHardwareLive === sig.isHardwareLive &&
          prev.signalState.warmupStage === sig.warmupStage &&
          prev.signalState.warmupPct === sig.warmupPct &&
          prev.signalState.coreReady === sig.coreReady;

        if (
          sameSig &&
          prev.syn === nextSyn &&
          prev.net === nextNet &&
          prev.mi === nextMi &&
          prev.regime === stableRegime &&
          prev.currentStreakSec === nextCurStreak &&
          prev.longestStreakSec === nextBestStreak
        ) {
          return prev;
        }
        return {
          syn: nextSyn,
          net: nextNet,
          mi: nextMi,
          regime: stableRegime,
          currentStreakSec: nextCurStreak,
          longestStreakSec: nextBestStreak,
          signalState: sig
        };
      });
    };

    tick();
    const h = window.setInterval(tick, 1000);
    return () => window.clearInterval(h);
  }, [isPowered, isHidden, readBreathPacing]);

  const signalState = display.signalState;
  const regimeColor = regimePalette[display.regime] ?? (isDarkMode ? '#94a3b8' : '#64748b');
  const beatCount = syntropy.beatCount ?? 0;
  const ready = syntropy.inputsReady;
  const warmingUp = !signalState.alpha2Ready;
  const persistenceGuard = evaluateSyntropyPersistenceGuard({
    isSimulating,
    isConnected: signalState.effectiveConnected,
    isSignalFresh: signalState.isSignalFresh,
    signalNoisy: signalState.signalNoisy,
    calibrating: display.regime === 'CALIBRATING'
  });

  // Allow demo-mode in-memory snapshots (clearly flagged unsaved) without ever writing localStorage
  const canCaptureSnapshot =
    display.regime !== 'CALIBRATING' &&
    signalState.isSignalFresh &&
    !signalState.signalNoisy &&
    (persistenceGuard.allowed || isSimulating);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => {
      setAudioNotice(null);
      audioNoticeTimerRef.current = null;
    }, 4500);
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (syntropyWaveAudio.isActive()) {
      syntropyWaveAudio.stop();
      setAudioNotice(null);
      return;
    }
    const started = syntropyWaveAudio.start();
    if (!started) {
      flashAudioNotice(
        plain
          ? 'Global app audio is muted. Unmute master audio in the header to enable Syntropy Field Audio.'
          : 'Master audio is muted — unmute global app audio to start Syntropy Field Audio.'
      );
    } else {
      setAudioNotice(null);
    }
  }, [flashAudioNotice, plain]);

  // Unified central Breath Pacer linkage (never spawns a duplicate internal pacer)
  const breathPacing = useMemo(
    () =>
      resolveBreathPacing({
        bridgeRunning: Boolean(bridgeSnap?.isRunning),
        bridgeOrbScale: bridgeSnap?.orbScale,
        bridgeRateBpm: bridgeSnap?.rateBpm,
        bridgePhaseLabel: bridgeSnap?.phaseLabel,
        bridgeMetaText: bridgeSnap?.metaText,
        isPacerRunning,
        pacerPhase: pacerState?.phase,
        pacerProgress: pacerState?.progress,
        breathConfig,
        chestRespBpm,
        respRate
      }),
    [bridgeSnap, isPacerRunning, pacerState, breathConfig, chestRespBpm, respRate]
  );

  const pacerActive = breathPacing.source === 'PACER';
  const hasPacerControl = Boolean(
    onSetPacerRate ||
      onStopPacer ||
      onOpenBreathPacer ||
      bridgeSnap?.onSetRateBpm ||
      bridgeSnap?.onToggleRun
  );

  const handleToggleLinkedPacer = useCallback(() => {
    const snap = bridgeSnapRef.current;
    if (pacerActive) {
      if (onStopPacer) {
        onStopPacer();
      } else if (snap?.onToggleRun) {
        snap.onToggleRun();
      } else if (onOpenBreathPacer) {
        onOpenBreathPacer();
      }
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(COHERENT_PACE_BPM, true, COHERENT_INHALE_FRAC);
    } else if (snap?.onSetRateBpm) {
      snap.onSetRateBpm(COHERENT_PACE_BPM, true, COHERENT_INHALE_FRAC);
    } else if (snap?.onToggleRun) {
      snap.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [pacerActive, onSetPacerRate, onStopPacer, onOpenBreathPacer]);

  // ---- Snapshots (hardware-only localStorage persistence) ----
  const saveSnapshot = () => {
    if (!canCaptureSnapshot) return;
    const settled = computeSettledSnapshotValues(
      rawRef.current,
      {
        syn: syntropy.syntropyIndex,
        net: syntropy.netNegentropy,
        a1: alpha1 || 0,
        a2: alpha2 || 0,
        se: sampEn || 0
      },
      settledCapture
    );

    const entry: SyntropyHorizonEntry = {
      id: `${Date.now()}`,
      timestamp: Date.now(),
      syntropyIndex: settled.syn,
      netNegentropy: settled.net,
      alpha1: settled.a1,
      alpha2: settled.a2,
      sampEn: settled.se,
      regime: regimeRef.current.stable,
      windowSec: settled.windowSec,
      note: noteDraft.trim() || undefined,
      ephemeral: !persistenceGuard.allowed
    };

    const next = [entry, ...snapshots].slice(0, MAX_SNAPSHOTS);
    setSnapshots(next);
    if (persistenceGuard.allowed) {
      persistHardwareSnapshots(next);
    }
    setNoteDraft('');
  };

  const deleteSnapshot = (sid: string) => {
    const target = snapshots.find(s => s.id === sid);
    const next = snapshots.filter(s => s.id !== sid);
    setSnapshots(next);
    if (target && !target.ephemeral) {
      persistHardwareSnapshots(next);
    }
  };

  const clearSnapshots = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    setSnapshots([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (!confirmClear) return;
    const h = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(h);
  }, [confirmClear]);

  const stamp = () => new Date().toISOString().slice(0, 10);

  const exportSnapshotsCsv = () => {
    if (!snapshots.length) return;
    downloadBlob(formatSnapshotsCsv(snapshots), 'text/csv', `syntropy-horizon-${stamp()}.csv`);
  };

  const exportSnapshotsJson = () => {
    if (!snapshots.length) return;
    downloadBlob(
      JSON.stringify(snapshots, null, 2),
      'application/json',
      `syntropy-horizon-${stamp()}.json`
    );
  };

  // ---- Stage 1: 60 fps Dual-Wave Interference Field + Time-Asymmetry Compass ----
  const drawInterference = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const dark = isDarkMode;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = dark ? '#070a10' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      const s = smoothRef.current;
      const v = visRef.current;
      const sig = signalStateRef.current;
      const liveBeats = syntropyRef.current.beatCount ?? 0;
      const calibrating = !s.init || !sig.coreReady;
      const noisy = sig.signalNoisy;
      const safeDt = Math.min(0.1, Math.max(0, dt || 1 / 60));

      // Glide visual scalars smoothly at 60 fps (zero stepped jumping between 1 Hz updates)
      const targetConv = calibrating ? 8 : s.conv;
      const targetRet = calibrating ? 8 : s.ret;
      const targetPorta = calibrating ? 50 : s.porta;
      const targetGuzik = calibrating ? 50 : s.guzik;

      if (isStill) {
        v.conv = targetConv;
        v.ret = targetRet;
        v.porta = targetPorta;
        v.guzik = targetGuzik;
      } else {
        v.conv = glide(v.conv, targetConv, 3.8, safeDt);
        v.ret = glide(v.ret, targetRet, 3.8, safeDt);
        v.porta = glide(v.porta, targetPorta, 4.2, safeDt);
        v.guzik = glide(v.guzik, targetGuzik, 4.2, safeDt);
      }

      const bp = readBreathPacing();
      if (!isStill) {
        v.breathPhase = (v.breathPhase + 2 * Math.PI * bp.hz * safeDt) % (Math.PI * 2);
        v.travelPhase = (v.travelPhase + 2 * Math.PI * 0.28 * safeDt) % (Math.PI * 2);
        if (bp.normalizedSwell !== null) {
          v.swell = glide(v.swell, bp.normalizedSwell, 8.0, safeDt);
        } else {
          v.swell = 0.5 + 0.5 * Math.sin(v.breathPhase);
        }
      }
      const breath = isStill ? 0 : (v.swell - 0.5) * 2; // -1..+1

      const narrow = width < 480;
      const fieldW = narrow ? width * 0.56 : width * 0.66;
      const cx = fieldW * 0.5;
      const cy = height * 0.52;
      const maxR = Math.min(fieldW, height) * 0.41;

      const convNorm = calibrating ? 0.12 : Math.max(0.08, v.conv / 100);
      const retNorm = calibrating ? 0.12 : Math.max(0.08, v.ret / 100);

      const gridStroke = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.08)';
      const sepStroke = dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.14)';
      const convRgb = dark ? '34, 211, 238' : '8, 145, 178';
      const retRgb = dark ? '251, 113, 133' : '225, 29, 72';
      const asymHex = dark ? '#fbbf24' : '#d97706';
      const asymRgb = dark ? '251, 191, 36' : '217, 119, 6';
      const sigRgb = dark ? '52, 211, 153' : '5, 150, 105';
      const mutedInk = dark ? '#94a3b8' : '#475569';
      const brightInk = dark ? '#e2e8f0' : '#0f172a';

      // Subtle axes in interference field
      ctx.strokeStyle = gridStroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(14, cy);
      ctx.lineTo(fieldW - 14, cy);
      ctx.moveTo(cx, 16);
      ctx.lineTo(cx, height - 16);
      ctx.stroke();

      // Entropic (retarded / diverging) concentric rings drifting outward
      const retRings = 5;
      const outDrift = (v.travelPhase / (Math.PI * 2)) % 1;
      for (let i = 0; i < retRings; i++) {
        const p = (i + outDrift) / retRings;
        const r = (0.22 + p * 0.78) * maxR * (1 + 0.025 * breath);
        const alpha = (1 - p) * (0.08 + retNorm * (dark ? 0.34 : 0.38)) * (noisy ? 0.45 : 1);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${retRgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([2 + retNorm * 5, 4 + retNorm * 7]);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Syntropic (advanced / converging) rings drawing gently inward toward core
      const convRings = 5;
      const inDrift = (1 - outDrift) % 1;
      for (let i = 0; i < convRings; i++) {
        const p = (i + inDrift) / convRings;
        const r = Math.max(5, (0.18 + p * 0.82) * maxR * (1 - 0.05 * breath * convNorm));
        const alpha = (0.1 + convNorm * (dark ? 0.44 : 0.48)) * (1 - p * 0.55) * (noisy ? 0.45 : 1);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${convRgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.15 + convNorm * 0.85;
        ctx.stroke();
      }

      // Live equatorial standing dual-wave interference ribbon (zero allocations, monotone spline)
      const xs = waveXRef.current;
      const netY = waveNetYRef.current;
      const convY = waveConvYRef.current;
      const retY = waveRetYRef.current;
      const netBuf = waveNetBufRef.current;
      const convBuf = waveConvBufRef.current;
      const retBuf = waveRetBufRef.current;

      computeDualWaveProfile(
        calibrating ? 0.14 : convNorm,
        calibrating ? 0.14 : retNorm,
        breath,
        v.travelPhase,
        netBuf,
        convBuf,
        retBuf
      );

      const wavePad = 14;
      const waveSpanW = Math.max(20, fieldW - wavePad * 2);
      const waveAmpPx = Math.min(height * 0.22, maxR * 0.58);
      for (let i = 0; i < WAVE_GRID_POINTS; i++) {
        xs[i] = wavePad + (i / (WAVE_GRID_POINTS - 1)) * waveSpanW;
        convY[i] = cy - convBuf[i] * waveAmpPx;
        retY[i] = cy - retBuf[i] * waveAmpPx * 0.85;
        netY[i] = cy - netBuf[i] * waveAmpPx;
      }

      // Retarded ghost wave
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, retY, WAVE_GRID_POINTS);
      ctx.strokeStyle = `rgba(${retRgb}, ${(noisy ? 0.16 : 0.34).toFixed(2)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Converging advanced wave
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, convY, WAVE_GRID_POINTS);
      ctx.strokeStyle = `rgba(${convRgb}, ${(noisy ? 0.22 : 0.48).toFixed(2)})`;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Net constructive interference wave
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, netY, WAVE_GRID_POINTS);
      ctx.strokeStyle = noisy
        ? `rgba(${asymRgb}, 0.55)`
        : dark
          ? 'rgba(226, 232, 240, 0.78)'
          : 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 1.7;
      ctx.stroke();

      // Attractor focal core
      const coreR = (7 + convNorm * 13) * (1 + 0.06 * breath);
      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, coreR * 2.2);
      if (noisy) {
        grad.addColorStop(0, `rgba(${asymRgb}, 0.45)`);
        grad.addColorStop(0.55, `rgba(${asymRgb}, 0.14)`);
        grad.addColorStop(1, `rgba(${asymRgb}, 0)`);
      } else {
        grad.addColorStop(0, `rgba(${convRgb}, ${(0.4 + convNorm * 0.48).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(${convRgb}, 0.16)`);
        grad.addColorStop(1, `rgba(${convRgb}, 0)`);
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Top-left live field annotations
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      if (noisy) {
        ctx.fillStyle = asymHex;
        ctx.fillText(
          plain ? 'Signal noise — holding steady' : `SQI gate (${sig.artifactPct}% artifacts)`,
          12,
          17
        );
      } else if (calibrating) {
        ctx.fillStyle = mutedInk;
        const waitText = !sig.isSignalFresh
          ? plain
            ? 'Awaiting heartbeat signal'
            : 'Awaiting RR stream'
          : plain
            ? `Collecting heartbeats (${Math.min(liveBeats, CORE_MIN_BEATS)}/${CORE_MIN_BEATS})`
            : `Calibrating (${Math.min(liveBeats, CORE_MIN_BEATS)}/${CORE_MIN_BEATS} beats)`;
        ctx.fillText(waitText, 12, 17);
      } else {
        ctx.fillStyle = `rgb(${convRgb})`;
        ctx.fillText(`${L.conv}: ${v.conv.toFixed(0)}%`, 12, 17);
        ctx.fillStyle = `rgb(${retRgb})`;
        ctx.fillText(`${L.div}: ${v.ret.toFixed(0)}%`, 12, 31);
      }

      // Bottom-right of left pane: breath-pacing source tag
      const paceTag =
        bp.source === 'PACER'
          ? `Pacer ${bp.bpm.toFixed(1)}/m`
          : bp.source === 'CHEST_ACC'
            ? `Chest ACC ${bp.bpm.toFixed(1)}/m`
            : bp.source === 'RESP_EST'
              ? `Resp ${bp.bpm.toFixed(1)}/m`
              : `Idle ${bp.bpm.toFixed(1)}/m`;
      ctx.textAlign = 'right';
      ctx.fillStyle = mutedInk;
      ctx.fillText(paceTag, fieldW - 10, height - 10);

      // ---- Right panel: Time-Asymmetry Compass (Porta vs Guzik) ----
      const sepX = fieldW;
      ctx.strokeStyle = sepStroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sepX, 12);
      ctx.lineTo(sepX, height - 12);
      ctx.stroke();

      const rightW = width - sepX;
      const rightCx = sepX + rightW * 0.5;
      const rightCy = height * 0.52;
      const compassR = Math.max(24, Math.min(rightW * 0.36, height * 0.32));

      // IAAFT significance glow halo when time irreversibility clears p < 0.05
      if (!calibrating && !noisy && syntropyRef.current.asymSignificant) {
        ctx.beginPath();
        ctx.arc(rightCx, rightCy, compassR + 4, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${sigRgb}, ${dark ? '0.45' : '0.55'})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(rightCx, rightCy, compassR, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(15, 23, 42, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(rightCx, rightCy, compassR * 0.5, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.10)';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(rightCx - compassR, rightCy);
      ctx.lineTo(rightCx + compassR, rightCy);
      ctx.moveTo(rightCx, rightCy - compassR);
      ctx.lineTo(rightCx, rightCy + compassR);
      ctx.strokeStyle = gridStroke;
      ctx.stroke();

      const toXY = (porta: number, guzik: number) => {
        const dx = Math.max(-1, Math.min(1, (porta - 50) / 18));
        const dy = Math.max(-1, Math.min(1, (guzik - 50) / 18));
        return {
          x: rightCx + dx * compassR * 0.86,
          y: rightCy - dy * compassR * 0.86
        };
      };

      const trail = trailRef.current;
      if (!calibrating && trail.length > 1) {
        for (let i = 1; i < trail.length; i++) {
          const p0 = toXY(trail[i - 1].x, trail[i - 1].y);
          const p1 = toXY(trail[i].x, trail[i].y);
          const frac = i / trail.length;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = `rgba(${asymRgb}, ${(0.08 + frac * 0.42).toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      if (!calibrating) {
        const pt = toXY(v.porta, v.guzik);
        ctx.beginPath();
        ctx.moveTo(rightCx, rightCy);
        ctx.lineTo(pt.x, pt.y);
        ctx.strokeStyle = asymHex;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = asymHex;
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(rightCx, rightCy, 3, 0, Math.PI * 2);
        ctx.fillStyle = mutedInk;
        ctx.fill();
      }

      // Compass top header (fits cleanly inside right pane width)
      ctx.fillStyle = mutedInk;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      const asymTitle =
        ctx.measureText(L.asym).width <= rightW - 14 ? L.asym : L.asymShort;
      ctx.fillText(asymTitle, rightCx, 17);

      // Compass bottom caption (zero clipping across separator!)
      ctx.fillStyle = calibrating ? mutedInk : brightInk;
      const bottomCaption = calibrating
        ? !sig.isSignalFresh
          ? 'Awaiting data'
          : 'Warming up'
        : plain
          ? narrow
            ? `Balance: ${v.porta.toFixed(0)}%`
            : `Speed vs Slow: ${v.porta.toFixed(0)}%`
          : narrow
            ? `P ${v.porta.toFixed(0)}% / G ${v.guzik.toFixed(0)}%`
            : `P ${v.porta.toFixed(1)}% · G ${v.guzik.toFixed(1)}%`;
      ctx.fillText(bottomCaption, rightCx, height - 10);
    },
    [isDarkMode, isStill, L, plain, readBreathPacing]
  );

  // ---- Stage 2: 60 fps Fluid Session Trend Strip (Pre-cached Gaussian + Monotone Spline) ----
  const drawTrend = useCallback(
    ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
      const dark = isDarkMode;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = dark ? '#070a10' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      const cache = trendCacheRef.current;
      const pts = trendRef.current;
      const padL = 32;
      const padR = 34;
      const padT = 12;
      const padB = 18;
      const w = Math.max(20, width - padL - padR);
      const h = Math.max(16, height - padT - padB);
      trendRectRef.current = { padL, padR, width };

      const axisInk = dark ? '#64748b' : '#475569';
      const synHex = dark ? '#22d3ee' : '#0891b2';
      const synRgb = dark ? '34, 211, 238' : '8, 145, 178';
      const netStroke = dark ? 'rgba(251, 191, 36, 0.80)' : 'rgba(217, 119, 6, 0.85)';

      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = axisInk;
      ctx.textAlign = 'right';
      ctx.fillText('100', padL - 4, padT + 6);
      ctx.fillText('0', padL - 4, padT + h);
      ctx.textAlign = 'left';
      ctx.fillText('+100', width - padR + 4, padT + 6);
      ctx.fillText('-100', width - padR + 4, padT + h);

      if (cache.count < 2) {
        ctx.textAlign = 'center';
        ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const emptyMsg = !signalStateRef.current.isSignalFresh
          ? plain
            ? 'Session trend starts once heartbeats arrive'
            : 'Session trend initializes on live RR telemetry'
          : plain
            ? 'Your session wave appears in a few seconds'
            : 'Session trend populates after two 2 s samples';
        ctx.fillText(emptyMsg, width / 2, height / 2 + 2);
        return;
      }

      const n = Math.min(cache.count, TREND_MAX_POINTS);
      const t0 = cache.tMin;
      const tSpan = Math.max(1, cache.tMax - t0);
      const xOf = (t: number) => padL + ((t - t0) / tSpan) * w;

      // Subtle regime background ribbons
      for (let i = 0; i < pts.length - 1; i++) {
        const col = regimePalette[pts[i].regime] ?? '#94a3b8';
        ctx.fillStyle = `${col}${dark ? '16' : '14'}`;
        const x0 = xOf(pts[i].t);
        const x1 = xOf(pts[i + 1].t);
        ctx.fillRect(x0, padT, Math.max(1, x1 - x0 + 0.5), h);
      }

      // Midline (Net = 0, Syntropy = 50%)
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT + h * 0.5);
      ctx.lineTo(padL + w, padT + h * 0.5);
      ctx.stroke();

      // Populate pre-allocated screen-space arrays (zero GC)
      const xs = trendXsRef.current;
      const synYs = trendSynYsRef.current;
      const netYs = trendNetYsRef.current;
      const baseYs = trendBaseYsRef.current;
      const baseLineY = padT + h;
      for (let i = 0; i < n; i++) {
        xs[i] = xOf(cache.times[i]);
        synYs[i] = padT + h * (1 - cache.synSmooth[i] / 100);
        netYs[i] = padT + h * (1 - (cache.netSmooth[i] + 100) / 200);
        baseYs[i] = baseLineY;
      }

      // Soft Syntropy area fill bounded by monotone spline
      const areaGrad = ctx.createLinearGradient(0, padT, 0, baseLineY);
      areaGrad.addColorStop(0, `rgba(${synRgb}, ${dark ? '0.24' : '0.18'})`);
      areaGrad.addColorStop(1, `rgba(${synRgb}, 0.01)`);
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, synYs, n);
      traceMonotoneSplineReverse(ctx, xs, baseYs, n, true);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();

      // Net negentropy monotone spline
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, netYs, n);
      ctx.strokeStyle = netStroke;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Syntropy index monotone spline
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, synYs, n);
      ctx.strokeStyle = synHex;
      ctx.lineWidth = 1.85;
      ctx.stroke();

      // Snapshot vertical markers inside current session window
      for (let i = 0; i < snapshots.length; i++) {
        const sn = snapshots[i];
        if (sn.timestamp < t0 || sn.timestamp > cache.tMax) continue;
        const x = xOf(sn.timestamp);
        ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.45)' : 'rgba(15, 23, 42, 0.35)';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, baseLineY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Live head beacon (pulsing subtly at 60 fps when active)
      const headX = xs[n - 1];
      const headY = synYs[n - 1];
      const pulse = isStill ? 0 : 0.5 + 0.5 * Math.sin(elapsed * 3.2);
      ctx.beginPath();
      ctx.arc(headX, headY, 3.2 + pulse * 2.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${synRgb}, ${(0.22 + pulse * 0.2).toFixed(2)})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(headX, headY, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = synHex;
      ctx.fill();

      // Optional hover inspection crosshair
      if (hoverXRef.current !== null) {
        const hx = Math.max(padL, Math.min(padL + w, hoverXRef.current));
        ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.30)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, baseLineY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Bottom axis labels with collision guard
      const mins = Math.max(1, Math.round(tSpan / 60000));
      const leftLabel = `${mins} min`;
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = axisInk;
      ctx.textAlign = 'left';
      ctx.fillText(leftLabel, padL, height - 4);

      const leftEnd = padL + ctx.measureText(leftLabel).width + 12;
      const synLabelW = ctx.measureText(L.syn).width;
      const netLabel = `${L.net} ·`;
      const netLabelW = ctx.measureText(netLabel).width;

      ctx.textAlign = 'right';
      ctx.fillStyle = synHex;
      ctx.fillText(L.syn, padL + w, height - 4);
      if (padL + w - synLabelW - 8 - netLabelW > leftEnd) {
        ctx.fillStyle = netStroke;
        ctx.fillText(netLabel, padL + w - synLabelW - 6, height - 4);
      }
    },
    [isDarkMode, isStill, snapshots, L, plain, regimePalette]
  );

  const handleTrendPointerMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const cache = trendCacheRef.current;
    const pts = trendRef.current;
    if (cache.count < 2 || pts.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const { padL, padR } = trendRectRef.current;
    const plotW = Math.max(1, rect.width - padL - padR);
    const frac = Math.max(0, Math.min(1, (x - padL) / plotW));
    hoverXRef.current = padL + frac * plotW;
    const targetT = cache.tMin + frac * (cache.tMax - cache.tMin);
    setHoveredPoint(findNearestTrendPoint(pts, targetT));
  }, []);

  const handleTrendPointerLeave = useCallback(() => {
    hoverXRef.current = null;
    setHoveredPoint(null);
  }, []);

  const notReady = (flag: boolean | undefined) => ready !== undefined && !flag;
  const measuredProv = resolveMetricProvenance(
    'MEASURED',
    isSimulating,
    signalState.isHardwareLive
  );
  const breathDirLive =
    Boolean(syntropy.breathHeartDirection) && syntropy.breathHeartDirection !== 'CALIBRATING';
  const breathDirProv = breathDirLive ? measuredProv : 'MODEL';

  const coaching = buildCoachingCopy(
    globalLens,
    display.regime,
    signalState,
    beatCount,
    display.net
  );

  const trendStats = trendCacheRef.current.stats;

  // Theme-aware helper classes (full Dark + Light parity)
  const cardBorder = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
  const subtleBg = isDarkMode ? 'bg-slate-900/60' : 'bg-slate-50';
  const btnNeutral = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
    : 'bg-white border-slate-200 text-slate-700 hover:text-slate-950 hover:border-slate-300';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const primaryText = isDarkMode ? 'text-slate-200' : 'text-slate-900';

  const warmupMilestones = [
    { label: plain ? 'Core' : 'Core', min: CORE_MIN_BEATS, met: beatCount >= CORE_MIN_BEATS },
    { label: plain ? 'Randomness' : 'SampEn', min: SAMPEN_MIN_BEATS, met: beatCount >= SAMPEN_MIN_BEATS },
    { label: plain ? 'Time-Test' : 'IAAFT', min: SURROGATE_MIN_BEATS, met: beatCount >= SURROGATE_MIN_BEATS },
    { label: plain ? 'Short' : 'DFA a1', min: ALPHA1_MIN_BEATS, met: beatCount >= ALPHA1_MIN_BEATS },
    { label: plain ? 'Long' : 'DFA a2', min: ALPHA2_MIN_BEATS, met: beatCount >= ALPHA2_MIN_BEATS }
  ];

  const persistenceHint = (() => {
    switch (persistenceGuard.reason) {
      case 'SIMULATING':
        return plain
          ? 'Demo mode: saved moments stay in this session only (not written to device history).'
          : 'Simulator active: snapshots remain in session memory only (hardware-only localStorage).';
      case 'DISCONNECTED':
        return plain
          ? 'Connect your heart sensor to save moments to device history.'
          : 'Hardware disconnected: persistence requires a live sensor connection.';
      case 'STALE_SIGNAL':
        return plain
          ? 'Waiting for fresh heartbeats before recording.'
          : 'Signal stale (> 8 s): awaiting live RR intervals.';
      case 'NOISY_SQI':
        return plain
          ? 'Recording paused while signal noise clears.'
          : 'SQI gate active (> 20% artifacts): recording paused until clean NN intervals return.';
      case 'CALIBRATING':
        return plain
          ? `Collect at least ${CORE_MIN_BEATS} beats before saving.`
          : `Warmup requires >= ${CORE_MIN_BEATS} beats before recording.`;
      default:
        return null;
    }
  })();

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={L.title}
      subtitle={L.subtitle}
      icon={<Waves size={16} />}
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
      coachingPrefix={coaching.prefix}
      coachingCue={coaching.text}
      coachingAccentColor={signalState.signalNoisy ? (isDarkMode ? '#fbbf24' : '#d97706') : regimeColor}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => syntropyWaveAudio.stop(),
        onPreempt: () => syntropyWaveAudio.stop(),
        profileLabel: plain
          ? 'Syntropy Calm Field (174 Hz)'
          : 'Syntropy Converging Phi-Field (174 Hz)',
        tuningSummary:
          display.regime === 'CALIBRATING'
            ? 'Calibrating'
            : `${L.syn} ${display.syn}% · Net ${fmtNet(display.net)}`
      }}
      headerContent={
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono">
          {signalState.signalNoisy ? (
            <HeaderStatusReadout
              label="SQI"
              value="Paused"
              accentColor={isDarkMode ? '#fbbf24' : '#d97706'}
            />
          ) : display.regime === 'CALIBRATING' ? (
            <HeaderStatusReadout
              label={plain ? 'Warmup' : 'Cal'}
              value={`${Math.min(beatCount, CORE_MIN_BEATS)}/${CORE_MIN_BEATS}`}
              accentColor={isDarkMode ? '#94a3b8' : '#64748b'}
            />
          ) : (
            <>
              <HeaderStatusReadout
                label={plain ? 'Balance' : 'Net'}
                value={fmtNet(display.net)}
                accentColor={regimeColor}
              />
              <span className={isDarkMode ? 'text-slate-600' : 'text-slate-400'} aria-hidden="true">
                ·
              </span>
              <span style={{ color: regimeColor }} className="font-semibold whitespace-nowrap">
                {regimeLabels[display.regime]}
              </span>
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Protection Banner (pauses EMA, streaks, and snapshot recording on >20% artifacts) */}
        {signalState.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="font-medium leading-snug break-words">
                {plain
                  ? 'Signal noise detected — adjust your chest strap and stay still briefly. Tracking and saving are paused until clean heartbeats return.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejection) — EMA smoothing, attractor streaks, and snapshot persistence paused until clean NN intervals return.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {signalState.artifactPct > 0 ? `${signalState.artifactPct}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Master-Mute Feedback Notice (prevents UI desync when global audio is muted) */}
        {audioNotice && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-[min(210px,100%)] flex-1">
              <VolumeX size={13} className="shrink-0" />
              <span className="leading-snug break-words">{audioNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="p-0.5 rounded opacity-75 hover:opacity-100 shrink-0"
              aria-label="Dismiss audio notice"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Layer 2 Canonical Tactile Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionToggleButton
                active={isStill}
                onClick={() => setIsStill(v => !v)}
                icon={isStill ? <Play size={11} /> : <Pause size={11} />}
                label={isStill ? 'Resume' : plain ? 'Freeze' : 'Still'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  isStill
                    ? 'Resume 60 fps field animation'
                    : 'Hold the wave field still for closer inspection'
                }
              />
              {hasPacerControl && (
                <ActionToggleButton
                  active={pacerActive}
                  onClick={handleToggleLinkedPacer}
                  icon={<Wind size={11} />}
                  label={
                    pacerActive
                      ? plain
                        ? `Pacer On (${breathPacing.bpm.toFixed(1)}/m)`
                        : `Pacer ${breathPacing.bpm.toFixed(1)}/m`
                      : plain
                        ? 'Guide Breath (6/m)'
                        : 'Link Pacer 6.0/m'
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title="Links directly to the central Breath Pacer (zero duplicate internal pacer)"
                />
              )}
              <ActionToggleButton
                active={false}
                onClick={() => resetSessionCaches(false)}
                disabled={trendRef.current.length === 0 && trailRef.current.length === 0}
                icon={<RotateCcw size={11} />}
                label={plain ? 'Clear Session' : 'Reset Trend'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Clear the current session trend and compass trail"
              />
            </>
          }
          right={
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              {isSimulating && (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] ${
                    isDarkMode
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-amber-300 bg-amber-50 text-amber-800'
                  }`}
                >
                  {plain ? 'Demo Signal · Model' : 'Simulated · Model Provenance'}
                </span>
              )}
              {!isSimulating && signalState.isHardwareLive && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] ${
                    isDarkMode
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  <ShieldCheck size={11} />
                  <span>{plain ? 'Live Sensor' : 'Hardware Live'}</span>
                </span>
              )}
              {display.longestStreakSec >= 5 && (
                <span className={`tabular-nums text-[10px] ${mutedText}`}>
                  {plain ? 'Flow streak' : 'Attractor'}{' '}
                  <strong className={primaryText}>{fmtDuration(display.currentStreakSec)}</strong>
                  {' · '}
                  {plain ? 'best' : 'peak'}{' '}
                  <strong className={primaryText}>{fmtDuration(display.longestStreakSec)}</strong>
                </span>
              )}
            </div>
          }
        />

        {/* Progressive Warmup Strip (explicit milestones instead of misleading zeros) */}
        {warmingUp && !signalState.signalNoisy && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 text-[11px] ${cardBorder} ${subtleBg}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
              <span className={mutedText}>
                {signalState.warmupStage === 'WAITING'
                  ? plain
                    ? 'Waiting for heartbeat telemetry'
                    : 'Awaiting live RR interval buffer'
                  : signalState.warmupStage === 'CALIBRATING'
                    ? plain
                      ? `Warming up (${Math.min(beatCount, CORE_MIN_BEATS)}/${CORE_MIN_BEATS} beats for first score)`
                      : `Core warmup (${Math.min(beatCount, CORE_MIN_BEATS)}/${CORE_MIN_BEATS} beats)`
                    : plain
                      ? `Live early reading · Full long-term accuracy at ${ALPHA2_MIN_BEATS} beats (${beatCount}/${ALPHA2_MIN_BEATS})`
                      : `Preliminary horizon · DFA alpha2 stabilizes at ${ALPHA2_MIN_BEATS} beats (${beatCount}/${ALPHA2_MIN_BEATS})`}
              </span>
              <span className={`tabular-nums font-semibold ${primaryText}`}>
                {signalState.warmupPct}%
              </span>
            </div>
            <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${signalState.warmupPct}%`,
                  backgroundColor: isDarkMode ? '#22d3ee' : '#0891b2'
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {warmupMilestones.map(m => (
                <span
                  key={m.label}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                    m.met
                      ? isDarkMode
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : isDarkMode
                        ? 'border-slate-800 bg-slate-900/70 text-slate-500'
                        : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  {m.label} {m.min}b
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Stage 1: 60 fps Dual-Wave Interference Field + Time-Asymmetry Compass */}
        <div className={`relative w-full h-64 sm:h-72 rounded-xl overflow-hidden border ${cardBorder}`}>
          <CanvasStage
            onDraw={drawInterference}
            mode={isStill ? 'ondemand' : 'continuous'}
            redrawKey={isStill ? `${trendVersion}-${isDarkMode}-${globalLens}-${signalState.signalNoisy}` : undefined}
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Syntropy converging wave versus entropy diverging wave interference field and Porta-Guzik time asymmetry compass"
          />
        </div>

        {/* Stage 2: 60 fps Fluid Session Trend Strip with Hover Inspector */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
            <span className={mutedText}>
              {hoveredPoint
                ? `${new Date(hoveredPoint.t).toLocaleTimeString()} · ${L.syn} ${hoveredPoint.syn.toFixed(0)}% · ${plain ? 'Balance' : 'Net'} ${fmtNet(Math.round(hoveredPoint.net))} · ${regimeLabels[hoveredPoint.regime]}`
                : plain
                  ? 'Session Wave History (hover to inspect)'
                  : '30-Min Smoothed Session Trend (hover to inspect)'}
            </span>
            {trendStats.sampleCount >= 2 && trendStats.meanSyn !== null && (
              <span className={`tabular-nums ${mutedText}`}>
                {plain ? 'Avg' : 'Mean'}{' '}
                <strong className={primaryText}>{trendStats.meanSyn.toFixed(0)}%</strong>
                {' · '}
                {plain ? 'Peak' : 'Max'}{' '}
                <strong className={primaryText}>{trendStats.peakSyn?.toFixed(0)}%</strong>
                {' · '}
                {plain ? 'In Flow' : 'Attractor'}{' '}
                <strong className={primaryText}>{trendStats.timeInAttractorPct}%</strong>
              </span>
            )}
          </div>
          <div
            className={`w-full h-28 sm:h-32 rounded-xl overflow-hidden border ${cardBorder}`}
            onMouseMove={handleTrendPointerMove}
            onMouseLeave={handleTrendPointerLeave}
          >
            <CanvasStage
              onDraw={drawTrend}
              mode={isStill ? 'ondemand' : 'continuous'}
              redrawKey={`${trendVersion}-${snapshots.length}-${globalLens}-${isDarkMode}-${hoveredPoint?.t ?? ''}`}
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Session trend of syntropy index and net negentropy"
            />
          </div>
        </div>

        {/* Primary Telemetry Grid (Honest Provenance + Tri-Lens Parity) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label={L.syn}
            value={display.regime === 'CALIBRATING' ? '--' : display.syn}
            unit="%"
            sublabel={L.synSub}
            provenance="EXPLORATORY"
            accentColor={regimeColor}
            tooltip={
              plain
                ? 'Smoothly averaged over about 15 seconds. Exploratory composite index.'
                : 'Time-invariant 15 s EMA of converging vs retarded composite index (exploratory frontier construct).'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.net}
            value={display.regime === 'CALIBRATING' ? '--' : fmtNet(display.net)}
            unit={plain ? '' : 'Delta'}
            sublabel={L.netSub}
            provenance="EXPLORATORY"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.mi}
            value={display.regime === 'CALIBRATING' ? '--' : display.mi.toFixed(2)}
            unit={plain ? '' : 'nats'}
            sublabel={
              syntropy.surrogateCount && syntropy.surrogateCount > 0
                ? `${L.miSub} · z ${(syntropy.miZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.miZScore ?? 0).toFixed(1)}`
                : L.miSub
            }
            provenance={measuredProv}
            accentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
            tooltip={
              plain
                ? 'Measures how predictably each heartbeat follows the previous one.'
                : 'Gaussian lag-1 mutual information I(X_t; X_{t+1}) computed on beat-to-beat RR intervals.'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.se}
            value={
              display.regime === 'CALIBRATING' || notReady(ready?.sampEn) || !(sampEn > 0)
                ? '--'
                : sampEn.toFixed(2)
            }
            unit={plain ? '' : 'nats'}
            sublabel={
              notReady(ready?.sampEn)
                ? `needs ${SAMPEN_MIN_BEATS} beats`
                : plain
                  ? 'lower = more predictable'
                  : `Dispersion ${syntropy.entropyDispersion.toFixed(0)}%`
            }
            provenance={measuredProv}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.a1}
            value={
              display.regime === 'CALIBRATING' || notReady(ready?.alpha1) || !(alpha1 > 0)
                ? '--'
                : alpha1.toFixed(2)
            }
            unit={plain ? '' : 'slope'}
            sublabel={
              notReady(ready?.alpha1)
                ? `needs ${ALPHA1_MIN_BEATS} beats`
                : signalState.dfaArtifactCaution
                  ? `caution (${signalState.artifactPct}% artifacts)`
                  : plain
                    ? 'near 1.0 is flexible'
                    : readiness && Number.isFinite(readiness.readinessScore) && readiness.readinessScore > 0
                      ? `Readiness ${readiness.readinessScore.toFixed(0)}%`
                      : '1/f ideal near 1.00'
            }
            provenance={measuredProv}
            accentColor={isDarkMode ? '#34d399' : '#059669'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.a2}
            value={
              display.regime === 'CALIBRATING' || notReady(ready?.alpha2) || !(alpha2 > 0)
                ? '--'
                : alpha2.toFixed(2)
            }
            unit={plain ? '' : 'slope'}
            sublabel={
              notReady(ready?.alpha2)
                ? `needs ${ALPHA2_MIN_BEATS} beats (${beatCount}/${ALPHA2_MIN_BEATS})`
                : plain
                  ? 'long-horizon rhythm'
                  : `Asym ${syntropy.timeAsymmetryBias.toFixed(1)}%`
            }
            provenance={measuredProv}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Surrogate Nonlinear Irreversibility Test + Directional Breath <-> Heart Coupling */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <MetricReadout
            label={L.iaaftLabel}
            value={
              !syntropy.surrogateCount || display.regime === 'CALIBRATING'
                ? '--'
                : plain
                  ? syntropy.asymSignificant
                    ? 'Yes (p<0.05)'
                    : 'Not clear'
                  : `${(syntropy.asymZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.asymZScore ?? 0).toFixed(2)} sigma`
            }
            sublabel={
              !syntropy.surrogateCount || display.regime === 'CALIBRATING'
                ? plain
                  ? `needs ${SURROGATE_MIN_BEATS} beats to test`
                  : `needs ${SURROGATE_MIN_BEATS} beats (99x IAAFT null)`
                : plain
                  ? syntropy.asymSignificant
                    ? `Confirmed above chance (p = ${(syntropy.asymPValue ?? 1).toFixed(2)})`
                    : `Could be chance (p = ${(syntropy.asymPValue ?? 1).toFixed(2)})`
                  : `p = ${(syntropy.asymPValue ?? 1).toFixed(2)} · ${
                      syntropy.asymSignificant
                        ? 'nonlinear asymmetry confirmed'
                        : 'within linear IAAFT null'
                    }`
            }
            tooltip={
              plain
                ? 'Checks whether speeding up and slowing down truly differ, compared against 99 randomized test waves.'
                : 'Compares detrended live Porta/Guzik time-asymmetry against 99 rank-preserving IAAFT surrogates matching both amplitude distribution and linear power spectrum.'
            }
            provenance="MODEL"
            accentColor={
              syntropy.asymSignificant
                ? isDarkMode
                  ? '#34d399'
                  : '#059669'
                : isDarkMode
                  ? '#94a3b8'
                  : '#64748b'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.breathDirLabel}
            value={
              display.regime === 'CALIBRATING'
                ? '--'
                : syntropy.breathHeartDirection === 'BREATH_TO_HEART'
                  ? plain
                    ? 'Breath -> Heart'
                    : 'BREATH -> HEART'
                  : syntropy.breathHeartDirection === 'HEART_TO_BREATH'
                    ? plain
                      ? 'Heart -> Breath'
                      : 'HEART -> BREATH'
                    : syntropy.breathHeartDirection === 'BALANCED'
                      ? plain
                        ? 'Two-way balance'
                        : 'BALANCED'
                      : '-- / Calibrating'
            }
            sublabel={
              breathDirLive && display.regime !== 'CALIBRATING'
                ? plain
                  ? `Coupling strength ${syntropy.breathHeartStrength ?? 0}%`
                  : `Phase-slope ${syntropy.breathHeartStrength ?? 0}% (${isSimulating ? 'Sim' : 'ACC/EDR'} x RR)`
                : plain
                  ? 'waiting for breath and heart coupling'
                  : 'awaiting live causality (ACC/EDR x RR)'
            }
            tooltip={
              plain
                ? 'Shows whether your breathing rhythm is guiding your heart rate or responding to it.'
                : 'Directional phase-slope coupling between respiratory wave (ACC/EDR) and beat-to-beat RR intervals.'
            }
            provenance={breathDirProv}
            accentColor={
              syntropy.breathHeartDirection === 'BREATH_TO_HEART'
                ? isDarkMode
                  ? '#22d3ee'
                  : '#0891b2'
                : syntropy.breathHeartDirection === 'HEART_TO_BREATH'
                  ? isDarkMode
                    ? '#f59e0b'
                    : '#d97706'
                  : syntropy.breathHeartDirection === 'BALANCED'
                    ? isDarkMode
                      ? '#34d399'
                      : '#059669'
                    : isDarkMode
                      ? '#94a3b8'
                      : '#64748b'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.shuffleLabel}
            value={
              !syntropy.surrogateCount || display.regime === 'CALIBRATING'
                ? '--'
                : plain
                  ? (syntropy.miZScore ?? 0) >= 2
                    ? 'Yes (strong)'
                    : 'Weak'
                  : `${(syntropy.miZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.miZScore ?? 0).toFixed(1)} sigma`
            }
            sublabel={
              !syntropy.surrogateCount || display.regime === 'CALIBRATING'
                ? plain
                  ? `needs ${SURROGATE_MIN_BEATS} beats to test`
                  : `needs ${SURROGATE_MIN_BEATS} beats (99x shuffled)`
                : (syntropy.miZScore ?? 0) >= 2
                  ? plain
                    ? `Clear step-to-step pattern (z ${(syntropy.miZScore ?? 0).toFixed(1)})`
                    : 'linear lag-1 RSA memory above white noise'
                  : plain
                    ? 'beats look close to shuffled order'
                    : 'weak beat-to-beat linear memory'
            }
            tooltip={
              plain
                ? 'Tests whether the order of your heartbeats has real rhythm compared against 99 randomly shuffled copies.'
                : 'Compares live lag-1 Gaussian RSA autocorrelation (MI) against 99 Fisher-Yates shuffled RR surrogates.'
            }
            provenance="MODEL"
            accentColor={
              (syntropy.miZScore ?? 0) >= 2
                ? isDarkMode
                  ? '#22d3ee'
                  : '#0891b2'
                : isDarkMode
                  ? '#94a3b8'
                  : '#64748b'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* 3D Markov Net Information Flow (Creation vs Dissipation) */}
        {takensInfoFlow?.ready && display.regime !== 'CALIBRATING' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <MetricReadout
              label={L.markovNet}
              value={`${takensInfoFlow.netInfoFlow >= 0 ? '+' : ''}${takensInfoFlow.netInfoFlow.toFixed(2)}`}
              unit="bits"
              sublabel={
                takensInfoFlow.netInfoFlow >= 0
                  ? plain
                    ? 'active change leading'
                    : 'perturbation dominant'
                  : plain
                    ? 'calming settle leading'
                    : 'relaxation dominant'
              }
              provenance="MODEL"
              accentColor={
                takensInfoFlow.netInfoFlow >= 0
                  ? isDarkMode
                    ? '#fb7185'
                    : '#e11d48'
                  : isDarkMode
                    ? '#2dd4bf'
                    : '#0d9488'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.markovCreate}
              value={`+${takensInfoFlow.creationFlow.toFixed(2)}`}
              unit="bits"
              sublabel={plain ? 'outward variability' : 'active divergence'}
              provenance="MODEL"
              accentColor={isDarkMode ? '#fb7185' : '#e11d48'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.markovDiss}
              value={`-${takensInfoFlow.dissipationFlow.toFixed(2)}`}
              unit="bits"
              sublabel={plain ? 'returning to calm' : 'return-to-attractor'}
              provenance="MODEL"
              accentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.markovSpread}
              value={takensInfoFlow.deltaAlpha.toFixed(2)}
              sublabel={
                plain
                  ? `mean ${takensInfoFlow.meanAlpha.toFixed(2)} · ${takensInfoFlow.occupiedCells} zones`
                  : `mean alpha ${takensInfoFlow.meanAlpha.toFixed(2)} · ${takensInfoFlow.occupiedCells} cells`
              }
              provenance="MODEL"
              accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Snapshot Capture (Strictly hardware-only localStorage persistence) */}
        <div className="flex flex-col gap-2 pt-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={`text-[11px] font-mono ${mutedText}`}>
              {plain ? 'Saved moments' : 'Horizon Snapshots'} ({snapshots.length}{' '}
              {plain ? 'recorded' : 'entries'})
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label
                className={`flex items-center gap-1.5 text-[11px] font-mono cursor-pointer select-none ${mutedText}`}
              >
                <input
                  type="checkbox"
                  checked={settledCapture}
                  onChange={e => setSettledCapture(e.target.checked)}
                  className="accent-cyan-500"
                />
                {plain ? 'Average last 15 s' : '15 s average'}
              </label>
              <button
                type="button"
                onClick={saveSnapshot}
                disabled={!canCaptureSnapshot}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  isDarkMode
                    ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/25'
                    : 'bg-cyan-50 border-cyan-400 text-cyan-800 hover:bg-cyan-100'
                }`}
              >
                <BookmarkPlus size={12} />
                <span>
                  {isSimulating
                    ? plain
                      ? 'Pin Demo Moment'
                      : 'Pin Session Note'
                    : plain
                      ? 'Save this moment'
                      : 'Record Snapshot'}
                </span>
              </button>
            </div>
          </div>

          {persistenceHint && (
            <div className={`text-[10px] font-mono leading-snug break-words ${mutedText}`}>
              {persistenceHint}
            </div>
          )}

          <input
            type="text"
            value={noteDraft}
            onChange={e => setNoteDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && canCaptureSnapshot) saveSnapshot();
            }}
            maxLength={120}
            placeholder={
              plain
                ? 'Add a note if you like (e.g. after breathing practice)'
                : 'Optional note for the next snapshot (e.g. after breathwork)'
            }
            className={`w-full px-2.5 py-1.5 rounded-lg border text-[11px] font-mono focus:outline-none ${
              isDarkMode
                ? 'bg-slate-900/60 border-slate-800 text-slate-200 placeholder:text-slate-600 focus:border-cyan-500/50'
                : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-cyan-500'
            }`}
          />
        </div>

        {/* Snapshot Ledger */}
        {snapshots.length > 0 && (
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setLedgerOpen(v => !v)}
                className={`flex items-center gap-1 text-[11px] font-mono ${
                  isDarkMode
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
                aria-expanded={ledgerOpen}
              >
                {ledgerOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                {ledgerOpen
                  ? plain
                    ? 'Show fewer'
                    : 'Hide all snapshots'
                  : plain
                    ? `Show all ${snapshots.length} saved`
                    : `Show all ${snapshots.length} snapshots`}
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportSnapshotsCsv}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors ${btnNeutral}`}
                >
                  <Download size={12} />
                  <span>{plain ? 'Spreadsheet' : 'CSV'}</span>
                </button>
                <button
                  type="button"
                  onClick={exportSnapshotsJson}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors ${btnNeutral}`}
                >
                  <FileJson size={12} />
                  <span>{plain ? 'File' : 'JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={clearSnapshots}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors ${
                    confirmClear
                      ? isDarkMode
                        ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                        : 'bg-rose-50 border-rose-400 text-rose-700'
                      : `${btnNeutral} hover:text-rose-500`
                  }`}
                  title="Clear all snapshots"
                >
                  <Trash2 size={12} />
                  {confirmClear && <span>Confirm clear all</span>}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              {(ledgerOpen ? snapshots : snapshots.slice(0, 3)).map(s => (
                <div
                  key={s.id}
                  className={`px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${subtleBg} ${cardBorder}`}
                >
                  <div className="min-w-[min(210px,100%)] flex-1">
                    <div className={`font-semibold tabular-nums leading-snug break-words ${primaryText}`}>
                      {plain
                        ? `${L.syn} ${s.syntropyIndex}%`
                        : `${L.syn} ${s.syntropyIndex}% · a1 ${s.alpha1} / a2 ${s.alpha2} · SampEn ${s.sampEn}`}
                      {s.ephemeral && (
                        <span
                          className={`ml-2 px-1.5 py-0.5 rounded text-[9px] font-normal border ${
                            isDarkMode
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                              : 'border-amber-300 bg-amber-50 text-amber-800'
                          }`}
                        >
                          Demo · Unsaved
                        </span>
                      )}
                    </div>
                    <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
                      {new Date(s.timestamp).toLocaleString()} ·{' '}
                      {regimeLabels[s.regime] ?? s.regime.replace(/_/g, ' ')}
                      {s.windowSec ? ` · ${s.windowSec}s avg` : ''}
                      {s.note ? ` · ${s.note}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`tabular-nums font-semibold ${
                        isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                      }`}
                    >
                      {fmtNet(s.netNegentropy)}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteSnapshot(s.id)}
                      className={`p-1 rounded transition-colors ${
                        isDarkMode
                          ? 'text-slate-500 hover:text-rose-400'
                          : 'text-slate-400 hover:text-rose-600'
                      }`}
                      title={plain ? 'Delete this moment' : 'Delete this snapshot'}
                      aria-label={plain ? 'Delete this moment' : 'Delete this snapshot'}
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <DualLensPanel
          laymanTitle="Healthy Complexity vs. Stressful Rigidity or Chaos"
          laymanBody="A healthy heart is neither a stiff metronome nor frantic static — it sits in a lively, organized sweet spot. This instrument compares how smoothly your heartbeats organize into natural rhythm against how scattered or rigid they feel, and checks those patterns against 99 randomized shuffles so you know real order is present."
          laymanTakeaway="Intuitive cue: Positive balance and smooth converging waves mean your rhythm is flexible, alive, and well-organized."
          classicalTitle="Empirical Nonlinear HRV & Temporal Irreversibility"
          classicalBody="Quantifies physiological complexity across four validated estimators: (1) Lag-1 Gaussian mutual information measuring short-term linear beat-to-beat predictability, (2) Detrended Fluctuation Analysis (DFA alpha1 >= 64 beats and alpha2 >= 400 beats targeting 1/f criticality near 1.0), (3) Sample Entropy measuring stochastic dispersion, and (4) Porta and Guzik time-irreversibility tested against 99 linearly detrended IAAFT surrogates. Estimators below minimum beat thresholds are excluded and weights renormalized; noisy epochs (>20% artifacts) pause EMA smoothing, streaks, and persistence."
          classicalFormula="I(X_t; X_{t+1}) = -0.5 ln(1 - r1^2)  |  1/f Optimal Criticality: alpha1 ~ 1.00  |  Time Symmetry Center: Porta = Guzik = 50%"
          frontierTitle="Fantappie & Szent-Gyorgyi Dual-Wave Syntropy Model"
          frontierBody="Luigi Fantappie noted that the relativistic wave equation yields both retarded (diverging, entropic) and advanced (converging, syntropic) solutions. Albert Szent-Gyorgyi and Oschman (2015) proposed that living systems maintain negentropic organization by coupling biological order to converging syntropic attractors — mapped here as an exploratory balance between coherent fractal order and entropic dispersion."
          frontierCitation="Fantappie L (1941) · Di Corpo U & Vannini A · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
