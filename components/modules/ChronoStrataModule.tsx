import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  WaveformFluid,
  glide,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import {
  breathSessionBridge,
  useDockedBreathSnapshot
} from '../../services/breathSessionBridge';
import { strataAudio } from '../../services/strataAudio';
import {
  STRATA_HISTORY_SEC,
  STRATA_STALE_MS,
  STRATA_SURFACE_MIN_FS_HZ,
  STRATA_TARGET_SEC,
  STRATUM_ORDER,
  StrataBufferWarmup,
  StrataEcgPoint,
  StrataFrame,
  StrataGateState,
  StrataHardwareBaseline,
  StrataHistorySample,
  StrataQuality,
  StrataShares,
  StratumKey,
  analyzeStrataFrame,
  buildStrataCsvExport,
  clearStrataBaseline,
  computeBufferWarmup,
  computeCardiacSnrDb,
  computeEmgIndex,
  computeStrataBaselineDelta,
  evaluateStrataGate,
  formatBandHz,
  readStrataBaseline,
  reconstructAllStrata,
  resolveStrataProvenance,
  sampleHistoryAtAge,
  saveStrataHardwareBaseline,
  smoothStrataShares
} from '../../services/strataDsp';
import type { BreathPhase, DiagnosticsMetrics } from '../../types';
import { ChronobiologySuitePanel } from './research/ChronobiologySuitePanel';
import { StrataEmpiricalBento } from './strata/StrataEmpiricalBento';
import { StrataIntuitiveBento } from './strata/StrataIntuitiveBento';
import { CalmText } from '../shared/CalmText';

interface ChronoStrataModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<StrataEcgPoint[]>;
  metrics?: DiagnosticsMetrics;
  isSimulating?: boolean;
  /** Optional Gold Standard App.tsx props with safe fallbacks. */
  isConnected?: boolean;
  pmdEcgActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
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
  onOpenPulse?: () => void;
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

type SuiteTab = 'HAAR' | 'CHRONO_24H';
type ViewMode = 'STACK' | 'SCALOGRAM';
type Focus = 'ALL' | StratumKey;

const ANALYSIS_TICK_MS = 250; // 4 Hz wavelet update cadence while 60 fps CanvasStage glides continuously
const CHRONO_TAB_TICK_MS = 1000;
const UI_COMMIT_MS = 450; // calm React numeric readout cadence
const STACK_COLUMNS = 121; // 60 s @ 0.5 s spacing
const CALM_BREATH_BPM = 6.0;
const CALM_INHALE_FRAC = 0.42;

const EMPTY_WARMUP: StrataBufferWarmup = {
  hasFreshSamples: false,
  isStale: false,
  sampleCount: 0,
  estimatedSec: 0,
  targetSec: STRATA_TARGET_SEC,
  progress: 0,
  fs: 0
};

interface StratumPalette {
  strokeDark: string;
  strokeLight: string;
  fillDarkTop: string;
  fillDarkBottom: string;
  fillLightTop: string;
  fillLightBottom: string;
  heatDark: [number, number, number];
  heatLight: [number, number, number];
}

const STRATUM_COLORS: Record<StratumKey, StratumPalette> = {
  SURFACE: {
    strokeDark: '#94a3b8',
    strokeLight: '#475569',
    fillDarkTop: 'rgba(148,163,184,0.62)',
    fillDarkBottom: 'rgba(148,163,184,0.34)',
    fillLightTop: 'rgba(71,85,105,0.52)',
    fillLightBottom: 'rgba(100,116,139,0.28)',
    heatDark: [148, 163, 184],
    heatLight: [71, 85, 105]
  },
  QRS: {
    strokeDark: '#fb923c',
    strokeLight: '#ea580c',
    fillDarkTop: 'rgba(251,146,60,0.68)',
    fillDarkBottom: 'rgba(251,146,60,0.38)',
    fillLightTop: 'rgba(234,88,12,0.58)',
    fillLightBottom: 'rgba(234,88,12,0.32)',
    heatDark: [251, 146, 60],
    heatLight: [234, 88, 12]
  },
  SLOPE: {
    strokeDark: '#a78bfa',
    strokeLight: '#7c3aed',
    fillDarkTop: 'rgba(167,139,250,0.62)',
    fillDarkBottom: 'rgba(167,139,250,0.34)',
    fillLightTop: 'rgba(124,58,237,0.52)',
    fillLightBottom: 'rgba(124,58,237,0.28)',
    heatDark: [167, 139, 250],
    heatLight: [124, 58, 237]
  },
  SLOW: {
    strokeDark: '#38bdf8',
    strokeLight: '#0284c7',
    fillDarkTop: 'rgba(56,189,248,0.60)',
    fillDarkBottom: 'rgba(56,189,248,0.32)',
    fillLightTop: 'rgba(2,132,199,0.52)',
    fillLightBottom: 'rgba(2,132,199,0.26)',
    heatDark: [56, 189, 248],
    heatLight: [2, 132, 199]
  }
};

const STRATUM_LABELS: Record<'INTUITIVE' | 'CLASSICAL', Record<StratumKey, string>> = {
  INTUITIVE: {
    SURFACE: 'Muscle buzz',
    QRS: 'Heartbeat spike',
    SLOPE: 'Beat shape',
    SLOW: 'Slow drift'
  },
  CLASSICAL: {
    SURFACE: 'Surface / EMG',
    QRS: 'QRS core',
    SLOPE: 'QRS-T slope',
    SLOW: 'T/P + baseline'
  }
};

interface StrataLensCopy {
  title: string;
  subtitleBase: string;
  headerLabel: string;
  haarTab: string;
  chronoTab: string;
  stackLabel: string;
  scalogramLabel: string;
  emgLabel: string;
  emgSub: string;
  entropyLabel: string;
  entropySub: string;
  purityLabel: string;
  streakLabel: string;
  windowLabel: string;
  sqiPrefix: string;
  qualityLabels: Record<StrataQuality, string>;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', StrataLensCopy> = {
  INTUITIVE: {
    title: 'Heartbeat Layers',
    subtitleBase: 'Your heartbeat split into fast and slow layers',
    headerLabel: 'Beat spike',
    haarTab: 'Live Layers (4 s)',
    chronoTab: '24-Hour Daily Rhythm',
    stackLabel: 'Layers over time',
    scalogramLabel: 'Detail heat map',
    emgLabel: 'Muscle noise',
    emgSub: 'Lower means softer chest muscles',
    entropyLabel: 'Signal scatter',
    entropySub: 'Lower means cleaner focus',
    purityLabel: 'Clean heart share',
    streakLabel: 'Clean streak',
    windowLabel: 'Looking at',
    sqiPrefix: 'Signal quality paused',
    qualityLabels: {
      NO_ECG: 'Waiting',
      STALE: 'Feed paused',
      WARMUP: 'Warming up',
      FLAT: 'No contact',
      CLEAN: 'Clean',
      MUSCLE: 'Tense',
      MOTION: 'Moving'
    }
  },
  CLASSICAL: {
    title: 'Chrono-Strata (Haar DWT)',
    subtitleBase: 'Orthonormal Haar multiresolution ECG decomposition',
    headerLabel: 'QRS core',
    haarTab: 'ECG Haar Strata (4 s)',
    chronoTab: '24h Chronobiology (Cosinor · CUSUM · CSA · CWT)',
    stackLabel: 'Strata Stack',
    scalogramLabel: 'Scalogram',
    emgLabel: 'EMG index',
    emgSub: 'Surface / (Surface + QRS)',
    entropyLabel: 'Wavelet entropy',
    entropySub: 'Normalized Shannon H (0-1)',
    purityLabel: 'Cardiac purity',
    streakLabel: 'Clean epoch',
    windowLabel: 'DWT window',
    sqiPrefix: 'SQI gate active',
    qualityLabels: {
      NO_ECG: 'No ECG',
      STALE: 'Stale ECG',
      WARMUP: 'Calibrating',
      FLAT: 'Flatline',
      CLEAN: 'Clean',
      MUSCLE: 'EMG noise',
      MOTION: 'Baseline wander'
    }
  }
};

const pct = (x: number): string => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(0)}`;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
};

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function coachingFor(
  gate: StrataGateState,
  lens: 'INTUITIVE' | 'CLASSICAL',
  shares: StrataShares | null,
  focus: Focus,
  labels: Record<StratumKey, string>
): string {
  const q = gate.quality;
  if (q === 'NO_ECG') {
    if (gate.sourceMode === 'BLE_HRM_RR_ONLY') {
      return lens === 'INTUITIVE'
        ? 'Your strap only sends beat timing, not the full heartbeat trace. Connect a Polar H10 strap or turn on demo mode to see layers.'
        : 'Connected BLE HRM strap sends RR intervals only (no raw PMD ECG waveform to decompose). Use Polar H10 PMD or ODE simulator.';
    }
    return lens === 'INTUITIVE'
      ? 'Waiting for your heartbeat trace. Connect a Polar H10 chest strap or turn on demo mode.'
      : 'Awaiting raw ECG samples (Polar H10 PMD stream or simulator). HR-only BLE profiles carry no waveform to decompose.';
  }
  if (q === 'STALE') {
    return lens === 'INTUITIVE'
      ? 'The heartbeat stream paused for a moment. Check your strap connection or restart demo mode.'
      : 'ECG stream stalled (> 3 s without fresh timestamps). Buffers cleared cleanly until live packets resume.';
  }
  if (q === 'FLAT') {
    return lens === 'INTUITIVE'
      ? 'The line is flat. Wet the chest strap electrodes and check snug skin contact.'
      : 'ECG voltage is flat (RMS <= 1e-6). Moisten Polar H10 strap electrodes and verify skin contact.';
  }
  if (q === 'WARMUP') {
    const pctDone = Math.round(gate.warmupProgress * 100);
    return lens === 'INTUITIVE'
      ? `Gathering a full 4-second snapshot of your heartbeat (${pctDone}%). Sit still and breathe easily.`
      : `Acquiring full dyadic Haar window (${pctDone}% of 4 s target). Baseline recording unlocks once the 512-sample frame completes.`;
  }
  if (!shares) return '';
  if (gate.sqiGated) {
    return lens === 'INTUITIVE'
      ? `Signal interference detected (${Math.round(gate.effectiveArtifactRate * 100)}%). Relax your shoulders and stay still — layers stay live so you can spot the noise.`
      : `SQI gate active (${gate.sqiReason === 'ECG_DROPOUT' ? 'BLE packet dropouts' : `${Math.round(gate.effectiveArtifactRate * 100)}% beat artifacts`}). Clean streaks and hardware baseline saves are paused while wavelet bands remain visible for diagnostics.`;
  }
  if (focus !== 'ALL') {
    return lens === 'INTUITIVE'
      ? `Highlighting only the ${labels[focus].toLowerCase()} layer (${pct(shares[focus])}% of the signal).`
      : `Isolating ${labels[focus]} (${pct(shares[focus])}% of signal energy). The scalogram trace rebuilds this band directly from its orthonormal Haar coefficients.`;
  }
  if (q === 'MUSCLE') {
    return lens === 'INTUITIVE'
      ? `Muscle buzz is high (${pct(shares.SURFACE)}%). Drop your shoulders, unclench your jaw, and let your chest soften.`
      : `Surface band carries ${pct(shares.SURFACE)}% of energy (>= 30 Hz), consistent with pectoral EMG tension. Relax the chest wall to sharpen the QRS core.`;
  }
  if (q === 'MOTION') {
    return lens === 'INTUITIVE'
      ? `Slow drift is strong (${pct(shares.SLOW)}%). Sit still and check that the strap is snug so movement does not rock the line.`
      : `Low-frequency stratum holds ${pct(shares.SLOW)}% of energy (< 2.5 Hz), typical of electrode shift or respiratory motion wander.`;
  }
  return lens === 'INTUITIVE'
    ? `Clean signal. Your heartbeat spike (${pct(shares.QRS)}%) stands out clearly over quiet muscle buzz (${pct(shares.SURFACE)}%).`
    : `Clean multiresolution profile: QRS core ${pct(shares.QRS)}%, slope ${pct(shares.SLOPE)}%, baseline ${pct(shares.SLOW)}%, surface ${pct(shares.SURFACE)}%.`;
}

export const ChronoStrataModule: React.FC<ChronoStrataModuleProps> = ({
  id,
  index,
  ecgBuffer,
  metrics,
  isSimulating = false,
  isConnected,
  pmdEcgActive,
  epochRejected,
  artifactRate,
  chestRespBpm,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  onOpenPulse,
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

  const plain = globalLens === 'INTUITIVE';
  const lens: 'INTUITIVE' | 'CLASSICAL' = plain ? 'INTUITIVE' : 'CLASSICAL';
  const copy = LENS_COPY[lens];
  const labels = STRATUM_LABELS[lens];

  // Single unified Breath Pacer bridge (zero duplicate internal pacer)
  const bridgeSnap = useDockedBreathSnapshot();
  const linkedPacerRunning = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const linkedRateBpm =
    bridgeSnap?.isRunning && bridgeSnap.rateBpm && Number.isFinite(bridgeSnap.rateBpm)
      ? bridgeSnap.rateBpm
      : null;
  const linkedPhaseLabel =
    isPacerRunning && pacerState
      ? pacerState.phase
      : bridgeSnap?.isRunning
        ? bridgeSnap.phaseLabel
        : null;

  const [suiteTab, setSuiteTab] = useState<SuiteTab>('HAAR');
  const [view, setView] = useState<ViewMode>('STACK');
  const [focus, setFocus] = useState<Focus>('ALL');
  const [frozen, setFrozen] = useState(false);
  const [frame, setFrame] = useState<StrataFrame | null>(null);
  const [shares, setShares] = useState<StrataShares | null>(null);
  const [bufferWarmup, setBufferWarmup] = useState<StrataBufferWarmup>(EMPTY_WARMUP);
  const [cleanStreakSec, setCleanStreakSec] = useState(0);
  const [audioActive, setAudioActive] = useState<boolean>(() => strataAudio.isActive());

  // Hardware-only persisted baseline (read-only on mount; never writes during simulation/offline/SQI)
  const [hardwareBaseline, setHardwareBaseline] = useState<StrataHardwareBaseline | null>(() =>
    readStrataBaseline()
  );
  // In-memory demo reference only (cleared on reload/source switch; never persisted)
  const [demoRef, setDemoRef] = useState<StrataHardwareBaseline | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(
    null
  );

  // Refs for zero-allocation 60 fps canvas rendering & cached DSP transforms
  const historyRef = useRef<StrataHistorySample[]>([]);
  const sharesRef = useRef<StrataShares | null>(null);
  const frameRef = useRef<StrataFrame | null>(null);
  const cachedReconRef = useRef<Record<StratumKey, Float32Array> | null>(null);
  const lastAnalysisMsRef = useRef<number>(0);
  const lastUiCommitMsRef = useRef<number>(0);
  const cleanStreakRef = useRef<number>(0);
  const prevBufLenRef = useRef<number>(0);
  const prevSourceKeyRef = useRef<string>('');
  const packetSeqRef = useRef<number>(0);
  const frozenWallMsRef = useRef<number | null>(null);
  const lastDrawWallMsRef = useRef<number>(0);

  // 3 WaveformFluids for the 3 interior cumulative stack boundaries (SLOW, SLOW+SLOPE, SLOW+SLOPE+QRS)
  const fluidSlowRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: STACK_COLUMNS, windowSec: STRATA_HISTORY_SEC, omega: 10 })
  );
  const fluidSlopeRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: STACK_COLUMNS, windowSec: STRATA_HISTORY_SEC, omega: 10 })
  );
  const fluidQrsRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: STACK_COLUMNS, windowSec: STRATA_HISTORY_SEC, omega: 10 })
  );

  // Pre-allocated scratch buffers for zero-GC 60 fps stack rendering
  const stackScratchRef = useRef({
    xs: new Float32Array(STACK_COLUMNS),
    y0: new Float32Array(STACK_COLUMNS),
    ySlow: new Float32Array(STACK_COLUMNS),
    ySlope: new Float32Array(STACK_COLUMNS),
    yQrs: new Float32Array(STACK_COLUMNS),
    yTop: new Float32Array(STACK_COLUMNS),
    tSlow: new Float32Array(STACK_COLUMNS),
    tSlope: new Float32Array(STACK_COLUMNS),
    tQrs: new Float32Array(STACK_COLUMNS),
    tValid: new Uint8Array(STACK_COLUMNS),
    tSqi: new Uint8Array(STACK_COLUMNS)
  });

  // Smooth 60 fps scalogram normalization & cell glide buffers (pre-allocated per level)
  const heatMaxRef = useRef<number[]>([]);
  const scalogramCellsRef = useRef<Float32Array[]>([]);
  const traceAmpRef = useRef<number>(0);
  const focusAlphaRef = useRef<Record<StratumKey, number>>({
    SURFACE: 1,
    QRS: 1,
    SLOPE: 1,
    SLOW: 1
  });

  // Pointer hover state for interactive canvas probing
  const hoverPosRef = useRef<{ relX: number; relY: number } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  // Keep latest prop inputs in a ref so the 4 Hz analysis loop never tears down on every beat prop update
  const propsRef = useRef({
    metrics,
    isSimulating,
    isConnected,
    pmdEcgActive,
    epochRejected,
    artifactRate,
    audioActive
  });
  propsRef.current = {
    metrics,
    isSimulating,
    isConnected,
    pmdEcgActive,
    epochRejected,
    artifactRate,
    audioActive
  };

  const flashNotice = useCallback((text: string, tone: 'cyan' | 'amber' = 'cyan') => {
    setStatusNotice({ text, tone });
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setStatusNotice(null);
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const resetVisualCaches = useCallback(() => {
    historyRef.current = [];
    sharesRef.current = null;
    frameRef.current = null;
    cachedReconRef.current = null;
    heatMaxRef.current = [];
    scalogramCellsRef.current = [];
    traceAmpRef.current = 0;
    cleanStreakRef.current = 0;
    packetSeqRef.current = 0;
    lastAnalysisMsRef.current = 0;
    fluidSlowRef.current.reset();
    fluidSlopeRef.current.reset();
    fluidQrsRef.current.reset();
  }, []);

  // Subscribe to native audio engine so master mute or preemption never desyncs UI
  useEffect(() => strataAudio.subscribe(setAudioActive), []);

  // Stop & suspend AudioContext whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      strataAudio.stop();
    } else if (isHidden) {
      strataAudio.onUnmount();
    }
    return () => {
      strataAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  const handleToggleAudio = useCallback(() => {
    if (strataAudio.isActive()) {
      strataAudio.stop();
      return;
    }
    const started = strataAudio.start();
    if (!started) {
      flashNotice(
        plain
          ? 'App sound is muted — unmute master audio to turn on Strata sound.'
          : 'Master audio is muted — unmute global app audio to enable the Strata monitor.',
        'amber'
      );
    }
  }, [flashNotice, plain]);

  const handleStopAudio = useCallback(() => {
    strataAudio.stop();
  }, []);

  // Reset commit & draw clocks when becoming visible so Focus Theater / expand updates immediately
  useEffect(() => {
    if (!isHidden && isPowered) {
      lastUiCommitMsRef.current = 0;
      lastDrawWallMsRef.current = 0;
    }
  }, [isHidden, isPowered]);

  const handleToggleFreeze = useCallback(() => {
    setFrozen(prev => {
      const next = !prev;
      frozenWallMsRef.current = next ? Date.now() : null;
      if (!next) {
        lastUiCommitMsRef.current = 0;
        lastDrawWallMsRef.current = 0;
      }
      return next;
    });
  }, []);

  // 4 Hz wavelet DSP analysis loop (strictly paused when isHidden, powered off, or frozen)
  useEffect(() => {
    if (isHidden || !isPowered || frozen) return;

    const tickMs = suiteTab === 'HAAR' ? ANALYSIS_TICK_MS : CHRONO_TAB_TICK_MS;

    const runAnalysis = () => {
      const wallNow = Date.now();
      const perfNow = performance.now();
      const dtSec =
        lastAnalysisMsRef.current > 0
          ? Math.min(2, Math.max(0.05, (perfNow - lastAnalysisMsRef.current) / 1000))
          : tickMs / 1000;
      lastAnalysisMsRef.current = perfNow;

      const p = propsRef.current;
      const buf = ecgBuffer.current || [];
      const sourceKey = p.isSimulating
        ? 'SIM'
        : p.isConnected === false
          ? 'OFF'
          : p.metrics?.telemetry?.source || 'LIVE';

      // Clear stale caches immediately on source switch, buffer clear, or major buffer reset
      const sourceChanged = prevSourceKeyRef.current !== '' && prevSourceKeyRef.current !== sourceKey;
      const bufferCleared = buf.length === 0 && prevBufLenRef.current > 0;
      const bufferRestarted = prevBufLenRef.current > 100 && buf.length < prevBufLenRef.current - 350;
      prevSourceKeyRef.current = sourceKey;
      prevBufLenRef.current = buf.length;

      if (sourceChanged || bufferCleared || bufferRestarted) {
        resetVisualCaches();
        setDemoRef(null);
        setFrame(null);
        setShares(null);
        setCleanStreakSec(0);
      }

      const warmup = computeBufferWarmup(buf, STRATA_TARGET_SEC, wallNow, STRATA_STALE_MS);

      if (warmup.isStale || buf.length === 0) {
        if (frameRef.current !== null || sharesRef.current !== null || historyRef.current.length > 0) {
          resetVisualCaches();
        }
        setBufferWarmup(warmup);
        setFrame(null);
        setShares(null);
        setCleanStreakSec(0);
        if (p.audioActive) {
          strataAudio.update({
            hasLiveSignal: false,
            isWarmingUp: false,
            sqiGated: false,
            isStale: warmup.isStale,
            quality: warmup.isStale ? 'STALE' : 'NO_ECG',
            shares: null,
            waveletEntropy: 0
          });
        }
        return;
      }

      const nextFrame = analyzeStrataFrame(buf, {
        targetSec: STRATA_TARGET_SEC,
        nowMs: wallNow,
        staleMs: STRATA_STALE_MS
      });

      if (!nextFrame) {
        // Fresh samples streaming, still under minimum ~1 s Haar block -> explicit warmup state
        setBufferWarmup(warmup);
        setFrame(null);
        setShares(null);
        if (p.audioActive) {
          strataAudio.update({
            hasLiveSignal: false,
            isWarmingUp: true,
            sqiGated: false,
            isStale: false,
            quality: 'WARMUP',
            shares: null,
            waveletEntropy: 0
          });
        }
        return;
      }

      // Flatline / electrode disconnect reset
      if (!(nextFrame.totalRms > 1e-6)) {
        resetVisualCaches();
        frameRef.current = nextFrame;
        setBufferWarmup(warmup);
        setFrame(nextFrame);
        setShares(null);
        setCleanStreakSec(0);
        if (p.audioActive) {
          strataAudio.update({
            hasLiveSignal: false,
            isWarmingUp: false,
            sqiGated: true,
            isStale: false,
            quality: 'FLAT',
            shares: null,
            waveletEntropy: 0
          });
        }
        return;
      }

      const smoothed = smoothStrataShares(sharesRef.current, nextFrame.share, dtSec, 3.5);
      sharesRef.current = smoothed;
      frameRef.current = nextFrame;
      // Cache all 4 orthonormal stratum reconstructions ONCE outside the 60 fps canvas loop
      cachedReconRef.current = reconstructAllStrata(nextFrame);

      const liveGate = evaluateStrataGate({
        frame: nextFrame,
        shares: smoothed,
        bufferWarmup: warmup,
        diagnostics: p.metrics,
        isConnected: p.isConnected,
        isSimulating: p.isSimulating,
        pmdEcgActive: p.pmdEcgActive,
        epochRejected: p.epochRejected,
        artifactRate: p.artifactRate,
        isFrozen: false
      });

      const emgVal = computeEmgIndex(smoothed, nextFrame.surfaceObservable);
      const hist = historyRef.current;
      hist.push({
        tMs: wallNow,
        SURFACE: smoothed.SURFACE,
        QRS: smoothed.QRS,
        SLOPE: smoothed.SLOPE,
        SLOW: smoothed.SLOW,
        emgIndex: emgVal,
        waveletEntropy: nextFrame.waveletEntropy,
        sqiGated: liveGate.sqiGated
      });
      const cutoffMs = wallNow - (STRATA_HISTORY_SEC + 6) * 1000;
      let pruneIdx = 0;
      while (pruneIdx < hist.length && hist[pruneIdx].tMs < cutoffMs) pruneIdx++;
      if (pruneIdx > 0) hist.splice(0, pruneIdx);

      packetSeqRef.current += 1;

      // Clean streak pauses cleanly during warmup, SQI gating, or EMG/motion contamination
      if (!liveGate.isWarmingUp && !liveGate.sqiGated && liveGate.quality === 'CLEAN') {
        cleanStreakRef.current += dtSec;
      } else if (liveGate.quality === 'MUSCLE' || liveGate.quality === 'MOTION') {
        cleanStreakRef.current = 0;
      }

      if (p.audioActive) {
        strataAudio.update({
          hasLiveSignal: liveGate.hasLiveSignal,
          isWarmingUp: liveGate.isWarmingUp,
          sqiGated: liveGate.sqiGated,
          isStale: liveGate.isStale,
          quality: liveGate.quality,
          shares: smoothed,
          waveletEntropy: nextFrame.waveletEntropy
        });
      }

      // Commit React UI state calmly (~450 ms) or immediately on first valid frame
      if (
        lastUiCommitMsRef.current === 0 ||
        perfNow - lastUiCommitMsRef.current >= UI_COMMIT_MS ||
        !nextFrame.isFullWindow
      ) {
        lastUiCommitMsRef.current = perfNow;
        setBufferWarmup(warmup);
        setFrame(nextFrame);
        setShares(smoothed);
        setCleanStreakSec(cleanStreakRef.current);
      }
    };

    runAnalysis();
    const iv = window.setInterval(runAnalysis, tickMs);
    return () => window.clearInterval(iv);
  }, [isHidden, isPowered, frozen, suiteTab, ecgBuffer, resetVisualCaches]);

  // Derived Gate, Provenance, and Baseline State
  const gate = useMemo(
    () =>
      evaluateStrataGate({
        frame,
        shares,
        bufferWarmup,
        diagnostics: metrics,
        isConnected,
        isSimulating,
        pmdEcgActive,
        epochRejected,
        artifactRate,
        isFrozen: frozen
      }),
    [
      frame,
      shares,
      bufferWarmup,
      metrics,
      isConnected,
      isSimulating,
      pmdEcgActive,
      epochRejected,
      artifactRate,
      frozen
    ]
  );

  const emg = computeEmgIndex(shares, Boolean(frame?.surfaceObservable));
  const snrDb = computeCardiacSnrDb(shares);
  const directProvenance = resolveStrataProvenance(gate, 'DIRECT');

  const activeReference = gate.isSimulating ? demoRef : hardwareBaseline;
  const baselineDelta = useMemo(
    () =>
      computeStrataBaselineDelta(
        shares,
        frame ? frame.waveletEntropy : null,
        Boolean(frame?.surfaceObservable),
        activeReference
      ),
    [shares, frame, activeReference]
  );

  const handleSaveBaseline = useCallback(() => {
    if (gate.isSimulating) {
      if (!frame || !shares || gate.isWarmingUp || gate.sqiGated) {
        flashNotice('Wait for a clean 4 s demo frame before setting a session reference.', 'amber');
        return;
      }
      const inMemoryRef: StrataHardwareBaseline = {
        shares: { ...shares },
        emgIndex: computeEmgIndex(shares, frame.surfaceObservable),
        waveletEntropy: frame.waveletEntropy,
        cardiacPurityPct: (shares.QRS + shares.SLOPE) * 100,
        sampleRateHz: Math.round(frame.fs),
        windowSec: frame.windowSec,
        savedAt: Date.now()
      };
      setDemoRef(inMemoryRef);
      flashNotice('Demo session reference set (in memory only — never saved to device storage).', 'cyan');
      return;
    }

    const res = saveStrataHardwareBaseline(gate, frame, shares);
    if (res.saved && res.baseline) {
      setHardwareBaseline(res.baseline);
      flashNotice('Clean Polar H10 resting strata baseline saved.', 'cyan');
    } else {
      const msg =
        res.reason === 'SQI_GATED'
          ? 'Baseline save blocked while SQI gate is active.'
          : res.reason === 'WARMUP'
            ? 'Wait for the full 4 s wavelet window before saving a hardware baseline.'
            : res.reason === 'NOT_CLEAN'
              ? 'Relax shoulders and sit still until signal status is Clean before saving baseline.'
              : 'Live Polar H10 130 Hz PMD ECG required to persist a hardware baseline.';
      flashNotice(msg, 'amber');
    }
  }, [gate, frame, shares, flashNotice]);

  const handleClearBaseline = useCallback(() => {
    if (gate.isSimulating) {
      setDemoRef(null);
      flashNotice('Demo session reference cleared.', 'cyan');
      return;
    }
    clearStrataBaseline();
    setHardwareBaseline(null);
    flashNotice('Saved hardware strata baseline cleared.', 'cyan');
  }, [gate.isSimulating, flashNotice]);

  const handleExportCsv = useCallback(() => {
    const csv = buildStrataCsvExport(historyRef.current, frameRef.current, gate);
    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const tag = gate.isHardwarePolarPmd && !gate.isSimulating ? 'polar-h10' : 'demo';
      a.download = `chrono-strata-${tag}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      flashNotice('Exported 60 s wavelet strata CSV.', 'cyan');
    } catch {
      flashNotice('Unable to export CSV in this environment.', 'amber');
    }
  }, [gate, flashNotice]);

  const handleStartCalmPacer = useCallback(() => {
    if (onSetPacerRate) {
      onSetPacerRate(CALM_BREATH_BPM, true, CALM_INHALE_FRAC);
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.onSetRateBpm) {
      snap.onSetRateBpm(CALM_BREATH_BPM, true, CALM_INHALE_FRAC);
      return;
    }
    if (snap?.onToggleRun && !snap.isRunning) {
      snap.onToggleRun();
      return;
    }
    if (onOpenBreathPacer) onOpenBreathPacer();
  }, [onSetPacerRate, onOpenBreathPacer]);

  const handleStopLinkedPacer = useCallback(() => {
    if (onStopPacer) {
      onStopPacer();
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.isRunning && snap.onToggleRun) {
      snap.onToggleRun();
    }
  }, [onStopPacer]);

  // Ref snapshot for the 60 fps canvas loop (zero callback churn)
  const drawCfgRef = useRef({
    view,
    focus,
    frozen,
    isDarkMode,
    labels,
    plain,
    lens,
    sqiGated: gate.sqiGated
  });
  drawCfgRef.current = {
    view,
    focus,
    frozen,
    isDarkMode,
    labels,
    plain,
    lens,
    sqiGated: gate.sqiGated
  };

  // =========================================================================
  // 60 FPS CONTINUOUS CANVAS RENDERER (STACK RIVER + WAVELET SCALOGRAM)
  // =========================================================================
  const drawStack = (ctx: CanvasRenderingContext2D, width: number, height: number, dt: number) => {
    const cfg = drawCfgRef.current;
    const dark = cfg.isDarkMode;
    const fc = cfg.focus;
    const hist = historyRef.current;

    const padL = 8;
    const padR = width >= 380 ? 44 : 8;
    const padT = 12;
    const padB = 20;
    const w = Math.max(10, width - padL - padR);
    const h = Math.max(10, height - padT - padB);

    // Smooth per-stratum focus alpha
    const fa = focusAlphaRef.current;
    for (const k of STRATUM_ORDER) {
      const targetA = fc === 'ALL' || fc === k ? 1 : 0.16;
      fa[k] = glide(fa[k], targetA, 10, dt);
    }

    // Horizontal reference grid
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.09)';
    ctx.lineWidth = 1;
    for (const g of [0.25, 0.5, 0.75]) {
      const y = padT + h * g;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + w, y);
      ctx.stroke();
    }

    // Time axis labels
    ctx.fillStyle = dark ? '#64748b' : '#64748b';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(cfg.plain ? '1 min ago' : '-60 s', padL, height - 5);
    if (width >= 260) {
      ctx.textAlign = 'center';
      ctx.fillText(cfg.plain ? '30 s ago' : '-30 s', padL + w * 0.5, height - 5);
    }
    ctx.textAlign = 'right';
    ctx.fillText(cfg.frozen ? 'frozen' : 'now', padL + w, height - 5);
    ctx.textAlign = 'left';

    if (hist.length < 2) return;

    const anchorWallMs =
      cfg.frozen && frozenWallMsRef.current !== null
        ? frozenWallMsRef.current
        : Math.max(Date.now(), hist[hist.length - 1].tMs);

    const prevWall = lastDrawWallMsRef.current;
    const advanceSec =
      cfg.frozen || prevWall <= 0
        ? 0
        : Math.max(0, Math.min(0.25, (anchorWallMs - prevWall) / 1000));
    lastDrawWallMsRef.current = anchorWallMs;

    const seq = packetSeqRef.current;
    const sc = stackScratchRef.current;

    // Sample 60 s history ONCE per frame across all STACK_COLUMNS (zero per-frame heap allocation)
    for (let col = 0; col < STACK_COLUMNS; col++) {
      const age = ((STACK_COLUMNS - 1 - col) * STRATA_HISTORY_SEC) / (STACK_COLUMNS - 1);
      const s = sampleHistoryAtAge(hist, anchorWallMs, age);
      if (s) {
        sc.tValid[col] = 1;
        sc.tSlow[col] = s.SLOW;
        sc.tSlope[col] = s.SLOW + s.SLOPE;
        sc.tQrs[col] = s.SLOW + s.SLOPE + s.QRS;
        sc.tSqi[col] = s.sqiGated ? 1 : 0;
      } else {
        sc.tValid[col] = 0;
        sc.tSqi[col] = 0;
      }
    }

    const colFromAge = (age: number) =>
      Math.max(
        0,
        Math.min(
          STACK_COLUMNS - 1,
          Math.round(STACK_COLUMNS - 1 - (age / STRATA_HISTORY_SEC) * (STACK_COLUMNS - 1))
        )
      );

    // Step the 3 interior cumulative WaveformFluid boundaries at 60 fps
    fluidSlowRef.current.step(
      age => {
        const col = colFromAge(age);
        return sc.tValid[col] ? sc.tSlow[col] : null;
      },
      dt,
      advanceSec,
      seq
    );
    fluidSlopeRef.current.step(
      age => {
        const col = colFromAge(age);
        return sc.tValid[col] ? sc.tSlope[col] : null;
      },
      dt,
      advanceSec,
      seq
    );
    fluidQrsRef.current.step(
      age => {
        const col = colFromAge(age);
        return sc.tValid[col] ? sc.tQrs[col] : null;
      },
      dt,
      advanceSec,
      seq
    );

    const fSlow = fluidSlowRef.current;
    const fSlope = fluidSlopeRef.current;
    const fQrs = fluidQrsRef.current;
    if (!fSlow.ready || !fSlope.ready || !fQrs.ready) return;

    const validStart = Math.max(fSlow.validStart, fSlope.validStart, fQrs.validStart);
    const count = STACK_COLUMNS - validStart;
    if (count < 2) return;

    const { xs, y0, ySlow, ySlope, yQrs, yTop } = sc;

    for (let j = 0; j < count; j++) {
      const col = validStart + j;
      xs[j] = padL + (w * col) / (STACK_COLUMNS - 1);
      const b1 = Math.max(0, Math.min(1, fSlow.values[col]));
      const b2 = Math.max(b1, Math.min(1, fSlope.values[col]));
      const b3 = Math.max(b2, Math.min(1, fQrs.values[col]));
      y0[j] = padT + h;
      ySlow[j] = padT + h * (1 - b1);
      ySlope[j] = padT + h * (1 - b2);
      yQrs[j] = padT + h * (1 - b3);
      yTop[j] = padT;
    }

    // Draw stacked bands bottom -> top: SLOW, SLOPE, QRS, SURFACE with monotone cubic splines
    const bands: { key: StratumKey; bot: Float32Array; top: Float32Array }[] = [
      { key: 'SLOW', bot: y0, top: ySlow },
      { key: 'SLOPE', bot: ySlow, top: ySlope },
      { key: 'QRS', bot: ySlope, top: yQrs },
      { key: 'SURFACE', bot: yQrs, top: yTop }
    ];

    for (const band of bands) {
      const pal = STRATUM_COLORS[band.key];
      const alpha = fa[band.key];
      const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
      grad.addColorStop(0, dark ? pal.fillDarkTop : pal.fillLightTop);
      grad.addColorStop(1, dark ? pal.fillDarkBottom : pal.fillLightBottom);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, band.top, count, false);
      traceMonotoneSplineReverse(ctx, xs, band.bot, count, true);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle upper crest line for crisp visual separation
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, band.top, count, false);
      ctx.strokeStyle = dark ? pal.strokeDark : pal.strokeLight;
      ctx.lineWidth = fc === band.key ? 1.8 : 0.9;
      ctx.globalAlpha = fc === band.key ? 1 : alpha * 0.65;
      ctx.stroke();
      ctx.restore();
    }

    // Mark SQI-gated history segments along top edge in amber so noise epochs are transparent
    ctx.save();
    ctx.fillStyle = dark ? 'rgba(251,191,36,0.55)' : 'rgba(217,119,6,0.6)';
    const colW = w / (STACK_COLUMNS - 1) + 0.8;
    for (let j = 0; j < count; j++) {
      if (sc.tSqi[validStart + j]) {
        ctx.fillRect(xs[j] - colW * 0.5, padT - 4, colW, 3);
      }
    }
    ctx.restore();

    // Right-edge live stratum share labels (zero-overlap minimum vertical spacing)
    if (width >= 380) {
      const lastIdx = count - 1;
      const centers: { key: StratumKey; y: number; share: number }[] = [
        { key: 'SURFACE', y: (yTop[lastIdx] + yQrs[lastIdx]) * 0.5, share: 1 - Math.max(0, Math.min(1, fQrs.values[STACK_COLUMNS - 1])) },
        { key: 'QRS', y: (yQrs[lastIdx] + ySlope[lastIdx]) * 0.5, share: Math.max(0, fQrs.values[STACK_COLUMNS - 1] - fSlope.values[STACK_COLUMNS - 1]) },
        { key: 'SLOPE', y: (ySlope[lastIdx] + ySlow[lastIdx]) * 0.5, share: Math.max(0, fSlope.values[STACK_COLUMNS - 1] - fSlow.values[STACK_COLUMNS - 1]) },
        { key: 'SLOW', y: (ySlow[lastIdx] + y0[lastIdx]) * 0.5, share: Math.max(0, fSlow.values[STACK_COLUMNS - 1]) }
      ];
      // Prevent vertical text collision by enforcing >= 13 px spacing top-to-bottom
      let prevY = padT - 4;
      ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      for (const item of centers) {
        const y = Math.max(prevY + 13, Math.min(padT + h - 2, item.y + 3));
        if (y > padT + h + 2) continue;
        prevY = y;
        const pal = STRATUM_COLORS[item.key];
        ctx.fillStyle = dark ? pal.strokeDark : pal.strokeLight;
        ctx.globalAlpha = fa[item.key];
        ctx.fillText(`${pct(item.share)}%`, padL + w + 6, y);
      }
      ctx.globalAlpha = 1;
    }

    // Interactive hover probe crosshair & floating readout tooltip
    const hover = hoverPosRef.current;
    if (hover !== null) {
      const hoverX = padL + Math.max(0, Math.min(1, hover.relX)) * w;
      const ageSec = Math.max(0, Math.min(STRATA_HISTORY_SEC, (1 - hover.relX) * STRATA_HISTORY_SEC));
      const probed = sampleHistoryAtAge(hist, anchorWallMs, ageSec);

      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.38)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverX, padT);
      ctx.lineTo(hoverX, padT + h);
      ctx.stroke();
      ctx.restore();

      if (probed) {
        const tipLines = [
          `-${ageSec.toFixed(1)} s${probed.sqiGated ? ' · SQI' : ''}`,
          `${cfg.labels.SURFACE}: ${pct(probed.SURFACE)}%`,
          `${cfg.labels.QRS}: ${pct(probed.QRS)}%`,
          `${cfg.labels.SLOPE}: ${pct(probed.SLOPE)}%`,
          `${cfg.labels.SLOW}: ${pct(probed.SLOW)}%`
        ];
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        let maxW = 0;
        for (const line of tipLines) maxW = Math.max(maxW, ctx.measureText(line).width);
        const boxW = maxW + 14;
        const boxH = tipLines.length * 13 + 8;
        const boxX = hoverX + 10 + boxW > padL + w ? Math.max(padL + 2, hoverX - 10 - boxW) : hoverX + 10;
        const boxY = padT + 4;

        ctx.fillStyle = dark ? 'rgba(7,10,17,0.92)' : 'rgba(255,255,255,0.95)';
        ctx.strokeStyle = dark ? 'rgba(148,163,184,0.35)' : 'rgba(15,23,42,0.22)';
        ctx.lineWidth = 1;
        drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        tipLines.forEach((line, i) => {
          if (i === 0) {
            ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
          } else {
            const key = STRATUM_ORDER[i - 1];
            ctx.fillStyle = dark ? STRATUM_COLORS[key].strokeDark : STRATUM_COLORS[key].strokeLight;
          }
          ctx.fillText(line, boxX + 7, boxY + 14 + i * 13);
        });
      }
    }
  };

  const drawScalogram = (ctx: CanvasRenderingContext2D, width: number, height: number, dt: number) => {
    const f = frameRef.current;
    const reconMap = cachedReconRef.current;
    if (!f) return;

    const cfg = drawCfgRef.current;
    const dark = cfg.isDarkMode;
    const fc = cfg.focus;
    const levels = f.levels;

    const heatH = Math.max(56, Math.round(height * 0.56));
    const traceTop = heatH + 10;
    const traceH = Math.max(36, height - traceTop - 6);
    const rowH = heatH / Math.max(1, levels.length);

    // Smooth per-stratum focus alpha
    const fa = focusAlphaRef.current;
    for (const k of STRATUM_ORDER) {
      const targetA = fc === 'ALL' || fc === k ? 1 : 0.18;
      fa[k] = glide(fa[k], targetA, 10, dt);
    }

    // Reallocate smooth cell cache only when level count or coefficient lengths change
    if (
      scalogramCellsRef.current.length !== levels.length ||
      levels.some((lv, idx) => scalogramCellsRef.current[idx]?.length !== lv.coeffs.length)
    ) {
      scalogramCellsRef.current = levels.map(lv => new Float32Array(lv.coeffs.length));
      heatMaxRef.current = levels.map(() => 0);
    }

    const hover = hoverPosRef.current;
    const hoverX = hover !== null ? Math.max(0, Math.min(width, hover.relX * width)) : null;
    const hoverY = hover !== null ? Math.max(0, Math.min(height, hover.relY * height)) : null;

    // 1. Time-Frequency Wavelet Scalogram Rows
    for (let r = 0; r < levels.length; r++) {
      const lv = levels[r];
      const c = lv.coeffs;
      const smoothRow = scalogramCellsRef.current[r];

      let mx = 0;
      for (let k = 0; k < c.length; k++) {
        const av = Math.abs(c[k]);
        if (av > mx) mx = av;
      }

      // Frame-rate-independent breathing ceiling (rises quickly, falls calmly)
      const prevMax = heatMaxRef.current[r];
      const nextMax =
        prevMax > 0
          ? glide(prevMax, mx, mx > prevMax ? 7.0 : 1.8, dt)
          : mx;
      heatMaxRef.current[r] = nextMax;
      const norm = nextMax > 1e-9 ? nextMax : 1;

      const pal = STRATUM_COLORS[lv.stratum];
      const [cr, cg, cb] = dark ? pal.heatDark : pal.heatLight;
      const dim = fa[lv.stratum];
      const cellW = width / Math.max(1, c.length);
      const yRow = r * rowH;

      for (let k = 0; k < c.length; k++) {
        const targetNorm = Math.min(1, Math.abs(c[k]) / norm);
        const cur = glide(smoothRow[k], targetNorm, 12, dt);
        smoothRow[k] = cur;
        const intensity = (dark ? 0.06 + 0.86 * Math.sqrt(cur) : 0.07 + 0.78 * Math.sqrt(cur)) * dim;
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${intensity.toFixed(3)})`;
        ctx.fillRect(k * cellW, yRow, Math.ceil(cellW) + 0.5, Math.max(1, rowH - 1));
      }

      // Legible left-side band badge backed by a subtle contrast plate
      const rowLabel = cfg.plain
        ? cfg.labels[lv.stratum]
        : `${lv.name} ${formatBandHz([lv.loHz, lv.hiHz])}`;
      ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      const labelW = ctx.measureText(rowLabel).width + 8;
      ctx.fillStyle = dark ? 'rgba(7,10,17,0.72)' : 'rgba(248,250,252,0.82)';
      ctx.fillRect(3, yRow + 1, Math.min(width * 0.65, labelW), Math.min(rowH - 2, 13));
      ctx.fillStyle = dark ? 'rgba(226,232,240,0.92)' : 'rgba(15,23,42,0.88)';
      ctx.textAlign = 'left';
      ctx.fillText(rowLabel, 7, yRow + Math.min(rowH - 3, 10.5));
    }

    // Divider line between scalogram and waveform strip
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, heatH + 4);
    ctx.lineTo(width, heatH + 4);
    ctx.stroke();

    // 2. Raw ECG window + Pre-cached Isolated Stratum Reconstruction (zero DWT inside draw loop)
    const sig = f.signal;
    let rawAmp = 0;
    for (let k = 0; k < sig.length; k++) {
      const av = Math.abs(sig[k]);
      if (av > rawAmp) rawAmp = av;
    }
    rawAmp = Math.max(rawAmp, 1e-4);
    traceAmpRef.current =
      traceAmpRef.current > 0
        ? glide(traceAmpRef.current, rawAmp, rawAmp > traceAmpRef.current ? 10 : 2.5, dt)
        : rawAmp;
    const amp = Math.max(traceAmpRef.current, 1e-4);

    const mid = traceTop + traceH * 0.5;

    // Zero baseline
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(width, mid);
    ctx.stroke();

    const plotSeries = (arr: Float32Array, color: string, lw: number, useSpline: boolean) => {
      const n = arr.length;
      if (n < 2) return;
      ctx.beginPath();
      if (useSpline && n <= 256) {
        const xs = new Float32Array(n);
        const ys = new Float32Array(n);
        for (let k = 0; k < n; k++) {
          xs[k] = (k / (n - 1)) * width;
          ys[k] = mid - (arr[k] / amp) * (traceH * 0.45);
        }
        traceMonotoneSpline(ctx, xs, ys, n, false);
      } else {
        for (let k = 0; k < n; k++) {
          const x = (k / (n - 1)) * width;
          const y = mid - (arr[k] / amp) * (traceH * 0.45);
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    plotSeries(
      sig,
      dark ? 'rgba(148,163,184,0.38)' : 'rgba(71,85,105,0.42)',
      fc === 'ALL' ? 1.35 : 1.0,
      false
    );

    const isolated = fc !== 'ALL' && reconMap ? reconMap[fc] : null;
    if (fc !== 'ALL' && isolated) {
      const strokeColor = dark ? STRATUM_COLORS[fc].strokeDark : STRATUM_COLORS[fc].strokeLight;
      plotSeries(isolated, strokeColor, 1.8, fc === 'SLOW' || fc === 'SLOPE');
      ctx.fillStyle = strokeColor;
      ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(
        cfg.plain ? `${cfg.labels[fc]} on its own` : `${cfg.labels[fc]} inverse Haar trace`,
        6,
        traceTop + 11
      );
    } else {
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(
        cfg.plain
          ? `Last ${f.windowSec.toFixed(1)} s of heartbeat trace`
          : `ECG window · ${f.windowSec.toFixed(1)} s · ${f.sampleCount} samples`,
        6,
        traceTop + 11
      );
    }

    // 3. Interactive Hover Probe on Scalogram + Waveform
    if (hoverX !== null && hoverY !== null) {
      const fracX = Math.max(0, Math.min(1, hoverX / Math.max(1, width)));
      const ageSec = (1 - fracX) * f.windowSec;
      const sigIdx = Math.min(sig.length - 1, Math.round(fracX * (sig.length - 1)));
      const rawMv = sig[sigIdx];
      const isoMv = isolated ? isolated[sigIdx] : null;
      const hoveredRowIdx =
        hoverY <= heatH
          ? Math.max(0, Math.min(levels.length - 1, Math.floor(hoverY / Math.max(1, rowH))))
          : -1;

      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.4)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverX, 0);
      ctx.lineTo(hoverX, height - 4);
      ctx.stroke();
      ctx.restore();

      const lines: string[] = [`-${ageSec.toFixed(2)} s`];
      if (hoveredRowIdx >= 0) {
        const lv = levels[hoveredRowIdx];
        const cellIdx = Math.min(lv.coeffs.length - 1, Math.floor(fracX * lv.coeffs.length));
        const normVal = scalogramCellsRef.current[hoveredRowIdx]?.[cellIdx] ?? 0;
        lines.push(`${lv.name} (${formatBandHz([lv.loHz, lv.hiHz])})`);
        lines.push(`Local mag: ${Math.round(normVal * 100)}%`);
      }
      lines.push(`ECG: ${rawMv >= 0 ? '+' : ''}${rawMv.toFixed(3)} mV`);
      if (isoMv !== null && fc !== 'ALL') {
        lines.push(`${cfg.labels[fc]}: ${isoMv >= 0 ? '+' : ''}${isoMv.toFixed(3)} mV`);
      }

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      let maxW = 0;
      for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
      const boxW = maxW + 14;
      const boxH = lines.length * 13 + 8;
      const boxX = hoverX + 10 + boxW > width - 4 ? Math.max(4, hoverX - 10 - boxW) : hoverX + 10;
      const boxY = Math.min(height - boxH - 4, Math.max(4, hoverY < heatH ? 6 : traceTop + 4));

      ctx.fillStyle = dark ? 'rgba(7,10,17,0.92)' : 'rgba(255,255,255,0.95)';
      ctx.strokeStyle = dark ? 'rgba(148,163,184,0.35)' : 'rgba(15,23,42,0.22)';
      ctx.lineWidth = 1;
      drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      lines.forEach((ln, i) => {
        ctx.fillText(ln, boxX + 7, boxY + 14 + i * 13);
      });
    }
  };

  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    ctx.clearRect(0, 0, width, height);
    if (drawCfgRef.current.view === 'STACK') {
      drawStack(ctx, width, height, dt);
    } else {
      drawScalogram(ctx, width, height, dt);
    }
  }, []);

  const handleCanvasPointer = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    hoverPosRef.current = { relX, relY };
  }, []);

  const coachingCue = coachingFor(gate, lens, shares, focus, labels);
  const headerValue =
    gate.isWarmingUp
      ? `${Math.round(gate.warmupProgress * 100)}`
      : shares && gate.hasLiveSignal
        ? pct(shares.QRS)
        : '--';
  const headerUnit = gate.isWarmingUp ? '% cal' : '%';
  const headerAccent = gate.sqiGated
    ? '#f59e0b'
    : gate.isWarmingUp
      ? '#94a3b8'
      : isDarkMode
        ? '#fb923c'
        : '#ea580c';

  // Honest source provenance badge copy
  const sourceBadge = useMemo(() => {
    if (gate.sourceMode === 'POLAR_PMD_130HZ' && !gate.isSimulating) {
      return {
        label: `${gate.deviceName} · ${gate.sampleRateHz || 130} Hz PMD ECG`,
        tag: 'Measured',
        dot: 'bg-emerald-400',
        cls: isDarkMode
          ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-300'
          : 'border-emerald-500/50 bg-emerald-50 text-emerald-800'
      };
    }
    if (gate.sourceMode === 'SIMULATOR_130HZ' || gate.isSimulating) {
      return {
        label: plain
          ? `Demo heartbeat (${gate.sampleRateHz || 130} Hz model — not a live strap)`
          : `Simulated ODE ECG · ${gate.sampleRateHz || 130} Hz (Demo Model — not hardware)`,
        tag: 'Demo Model',
        dot: 'bg-cyan-400',
        cls: isDarkMode
          ? 'border-cyan-500/35 bg-cyan-950/25 text-cyan-300'
          : 'border-cyan-500/50 bg-cyan-50 text-cyan-800'
      };
    }
    if (gate.sourceMode === 'BLE_HRM_RR_ONLY') {
      return {
        label: plain
          ? 'Heart-rate strap connected (no raw trace available)'
          : 'BLE HRM (RR-only) · No raw PMD ECG stream',
        tag: 'No ECG',
        dot: 'bg-amber-400',
        cls: isDarkMode
          ? 'border-amber-500/35 bg-amber-950/25 text-amber-300'
          : 'border-amber-500/50 bg-amber-50 text-amber-800'
      };
    }
    if (gate.sourceMode === 'LOW_RATE_ECG') {
      return {
        label: `Low-Rate ECG · ${gate.sampleRateHz} Hz (Surface EMG needs >= ${STRATA_SURFACE_MIN_FS_HZ} Hz)`,
        tag: 'Limited Band',
        dot: 'bg-amber-400',
        cls: isDarkMode
          ? 'border-amber-500/35 bg-amber-950/25 text-amber-300'
          : 'border-amber-500/50 bg-amber-50 text-amber-800'
      };
    }
    return {
      label: plain ? 'Standby · Connect Polar H10 or start demo' : 'Standby · No raw ECG stream',
      tag: 'Idle',
      dot: 'bg-slate-400',
      cls: isDarkMode
        ? 'border-slate-800 bg-slate-900/60 text-slate-400'
        : 'border-slate-200 bg-slate-100 text-slate-600'
    };
  }, [gate, isDarkMode, plain]);

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const heading = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const panelClass = isDarkMode
    ? 'border-slate-800/80 bg-slate-950/60'
    : 'border-slate-200 bg-slate-50';
  const btnClass = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;

  const subtitleText = `${copy.subtitleBase}${
    frame ? ` · ${frame.fs.toFixed(0)} Hz` : ''
  }${frozen ? (plain ? ' · Paused' : ' · Frozen') : ''}`;

  const showLiveCanvas = gate.hasLiveSignal && frame !== null && shares !== null;
  const hasPacerControl = Boolean(
    onSetPacerRate ||
      onOpenBreathPacer ||
      breathSessionBridge.getSnapshot()?.onSetRateBpm ||
      breathSessionBridge.getSnapshot()?.onToggleRun
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Signal Layers & Body Clock' : copy.title}
      subtitle={plain ? 'Your heartbeat peeled into calm layers and daily rhythm.' : subtitleText}
      icon={<Layers className="w-4 h-4 text-sky-700 dark:text-sky-400" />}
      headerContent={
        <HeaderStatusReadout
          label={plain ? 'PURE' : copy.headerLabel}
          value={
            plain
              ? shares && gate.hasLiveSignal && !gate.isWarmingUp
                ? `${Math.round((shares.QRS + shares.SLOPE) * 100)}`
                : '--'
              : headerValue
          }
          unit={plain ? (shares && gate.hasLiveSignal && !gate.isWarmingUp ? '%' : undefined) : headerUnit}
          accentColor={headerAccent}
        />
      }
      coachingCue={plain ? undefined : coachingCue}
      coachingPrefix={plain ? undefined : copy.qualityLabels[gate.quality]}
      coachingAccentColor={gate.sqiGated ? '#f59e0b' : '#38bdf8'}
      haloAccentHex={gate.sqiGated ? '#f59e0b' : '#38bdf8'}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: handleStopAudio,
        onPreempt: handleStopAudio,
        profileLabel: plain ? 'Heartbeat Layer Hum (165 Hz)' : 'Chrono-Strata Harmonic Monitor (165 Hz)',
        tuningSummary:
          shares && gate.hasLiveSignal
            ? plain
              ? `Purity ${Math.round((shares.QRS + shares.SLOPE) * 100)}%`
              : `QRS ${pct(shares.QRS)}% · EMG ${pct(shares.SURFACE)}%`
            : copy.qualityLabels[gate.quality]
      }}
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
      {plain ? (
        <StrataIntuitiveBento
          suiteTab={suiteTab}
          onChangeSuiteTab={setSuiteTab}
          sourceMode={gate.sourceMode}
          hasLiveSignal={gate.hasLiveSignal}
          isWarmingUp={gate.isWarmingUp}
          warmupProgress={gate.warmupProgress}
          sqiGated={gate.sqiGated}
          isStale={gate.isStale}
          shares={shares}
          emgIndex={emg}
          cleanStreakSec={cleanStreakSec}
          reconRef={cachedReconRef}
          focus={focus}
          onChangeFocus={setFocus}
          hasActiveBaseline={Boolean(activeReference)}
          baselineQrsDeltaPct={baselineDelta ? baselineDelta.qrsDeltaPct : null}
          linkedPacerRunning={linkedPacerRunning}
          linkedRateBpm={linkedRateBpm}
          hasPacerControl={hasPacerControl}
          frozen={frozen}
          audioActive={audioActive}
          statusNotice={statusNotice ? statusNotice.text : null}
          diagnostics={metrics}
          isConnected={isConnected}
          isSimulating={isSimulating}
          onStartCalmPacer={handleStartCalmPacer}
          onStopLinkedPacer={handleStopLinkedPacer}
          onSaveBaseline={handleSaveBaseline}
          onClearBaseline={handleClearBaseline}
          onToggleFreeze={() => setFrozen(v => !v)}
          onToggleAudio={handleToggleAudio}
          onDismissNotice={() => setStatusNotice(null)}
          onOpenPulse={onOpenPulse}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <StrataEmpiricalBento>
          <div className="flex flex-col gap-3.5 min-w-0">
        {/* Top Suite Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <ActionSegmentedControl<SuiteTab>
            ariaLabel="Chrono-Strata analysis mode"
            options={[
              { value: 'HAAR', label: copy.haarTab },
              { value: 'CHRONO_24H', label: copy.chronoTab }
            ]}
            value={suiteTab}
            onChange={setSuiteTab}
            accent="cyan"
            isDarkMode={isDarkMode}
          />
        </div>

        {suiteTab === 'CHRONO_24H' ? (
          <ChronobiologySuitePanel
            metrics={metrics ?? ({} as DiagnosticsMetrics)}
            isSimulating={Boolean(isSimulating || isConnected === false)}
          />
        ) : (
          <>
            {/* Honest Source Provenance Strip */}
            <div
              className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${sourceBadge.cls}`}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${sourceBadge.dot}`} aria-hidden="true" />
                <span className="font-mono text-[10px] uppercase tracking-wider font-semibold shrink-0">
                  {sourceBadge.tag}
                </span>
                <span className="leading-snug break-words">{sourceBadge.label}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono tabular-nums shrink-0 opacity-90">
                {frame && (
                  <span>
                    {frame.windowSec.toFixed(1)} s · {frame.levels.length - 1}D+1A · {frame.fs.toFixed(0)} Hz
                    {frame.usesHwClock ? ' · H10 clk' : ''}
                  </span>
                )}
                {gate.dropoutRate > 0.01 && (
                  <span>drop {Math.round(gate.dropoutRate * 100)}%</span>
                )}
              </div>
            </div>

            {/* SQI Gate Notice Banner (pauses clean streaks & baseline saves; keeps wavelet bands live for diagnosis) */}
            {gate.sqiGated && (
              <div
                role="status"
                className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                  isDarkMode
                    ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                    : 'border-amber-400 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-500" />
                  <span className="leading-snug break-words">
                    <strong className="font-semibold">{copy.sqiPrefix}: </strong>
                    {plain
                      ? 'Signal noise or strap shift detected — adjust your chest strap and stay still briefly. Clean streaks and baseline saves are paused.'
                      : 'Signal quality gate triggered (> 20% RR artifacts, epoch rejected, or ECG dropouts) — clean streaks and hardware baseline saves paused while bands remain live.'}
                  </span>
                </div>
                <span className="font-mono text-[10px] shrink-0">
                  {gate.sqiReason === 'FLATLINE'
                    ? 'Flatline'
                    : gate.sqiReason === 'ECG_DROPOUT'
                      ? `${Math.round(gate.dropoutRate * 100)}% BLE drops`
                      : gate.effectiveArtifactRate > 0
                        ? `${Math.round(gate.effectiveArtifactRate * 100)}% artifacts`
                        : 'Epoch gated'}
                </span>
              </div>
            )}

            {/* Explicit Warmup Progress Strip (never misleads with fake zeros during initial 4 s build) */}
            {gate.isWarmingUp && (
              <div className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${panelClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className={`font-medium leading-snug ${heading}`}>
                    {plain
                      ? `Calibrating your 4-second heartbeat layers · ${Math.round(gate.warmupProgress * 100)}%`
                      : `Acquiring full dyadic Haar window · ${bufferWarmup.estimatedSec.toFixed(1)} / ${STRATA_TARGET_SEC.toFixed(1)} s`}
                  </span>
                  <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
                    {bufferWarmup.sampleCount} samples
                  </span>
                </div>
                <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-full bg-sky-500 transition-all duration-300"
                    style={{ width: `${Math.max(5, Math.round(gate.warmupProgress * 100))}%` }}
                  />
                </div>
              </div>
            )}

            {/* Inline status notice (audio mute warning, baseline save confirmation, CSV export) */}
            {statusNotice && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                  statusNotice.tone === 'amber'
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                      : 'border-amber-400 bg-amber-50 text-amber-900'
                    : isDarkMode
                      ? 'border-cyan-500/35 bg-cyan-950/25 text-cyan-200'
                      : 'border-cyan-400 bg-cyan-50 text-cyan-900'
                }`}
              >
                <span className="leading-snug break-words">{statusNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setStatusNotice(null)}
                  className="text-[10px] font-mono underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Primary Action Strip: View Switch + Opt-In Native Audio + Freeze */}
            <ModuleActionStrip
              left={
                <ActionSegmentedControl<ViewMode>
                  ariaLabel="Strata view"
                  options={[
                    { value: 'STACK', label: copy.stackLabel },
                    { value: 'SCALOGRAM', label: copy.scalogramLabel }
                  ]}
                  value={view}
                  onChange={setView}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              }
              right={
                <div className="flex flex-wrap items-center gap-1.5">
                  <ActionToggleButton
                    active={audioActive}
                    onClick={handleToggleAudio}
                    icon={audioActive ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    label={audioActive ? (plain ? 'Sound On' : 'Monitor On') : (plain ? 'Sound Off' : 'Monitor Off')}
                    accent="emerald"
                    isDarkMode={isDarkMode}
                    title="Opt-in harmonic audio monitor: off by default, softens surface buzz as chest relaxes"
                  />
                  <ActionToggleButton
                    active={frozen}
                    onClick={handleToggleFreeze}
                    icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    label={frozen ? 'Resume' : plain ? 'Pause' : 'Freeze'}
                    accent="amber"
                    isDarkMode={isDarkMode}
                  />
                </div>
              }
            />

            {/* Stratum Isolation Selector (wrapping, zero truncation) */}
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <ActionSegmentedControl<Focus>
                ariaLabel="Isolate a stratum"
                options={[
                  { value: 'ALL', label: 'All' },
                  ...STRATUM_ORDER.map(k => ({ value: k as Focus, label: labels[k] }))
                ]}
                value={focus}
                onChange={setFocus}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </div>

            {/* Single 60 FPS Fluid Multi-Band Viewport (Zero Duplicate Charts) */}
            <div
              className={`relative w-full h-56 sm:h-60 rounded-xl border overflow-hidden cursor-crosshair ${
                isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
              }`}
              onPointerMove={handleCanvasPointer}
              onPointerLeave={() => {
                hoverPosRef.current = null;
              }}
            >
              {showLiveCanvas ? (
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={handleDraw}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    view === 'STACK'
                      ? '60 second continuous wavelet stratum energy shares'
                      : 'Time-frequency wavelet scalogram and reconstructed ECG band'
                  }
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-6 text-center">
                  <span className={`text-xs font-mono ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    {gate.quality === 'FLAT'
                      ? plain
                        ? 'The line is flat. Check that the strap touches your skin.'
                        : 'ECG flatline detected — check Polar H10 electrode moisture and contact.'
                      : gate.quality === 'STALE'
                        ? plain
                          ? 'Heartbeat stream paused — waiting for fresh samples.'
                          : 'ECG buffer stale (> 3 s without fresh packets) — caches reset cleanly.'
                        : gate.quality === 'WARMUP'
                          ? plain
                            ? `Warming up your heartbeat trace (${Math.round(gate.warmupProgress * 100)}%)...`
                            : `Buffering initial dyadic ECG block (${bufferWarmup.sampleCount} samples)...`
                          : gate.sourceMode === 'BLE_HRM_RR_ONLY'
                            ? plain
                              ? 'Your current strap sends beat timing only, not a raw ECG trace.'
                              : 'BLE HRM strap reports RR intervals only; raw 130 Hz PMD ECG required.'
                            : plain
                              ? 'Waiting for a heartbeat trace from a Polar H10 chest strap or demo mode.'
                              : 'Awaiting raw ECG stream (Polar H10 PMD 130 Hz or ODE simulator).'}
                  </span>
                  <span className={`text-[10px] font-mono ${subtle}`}>
                    {plain ? 'Point at or touch the live chart to inspect each layer' : '60 fps Haar multiresolution stage'}
                  </span>
                </div>
              )}
            </div>

            {/* Interactive Click-to-Focus Live Band Proportion Bar */}
            <div
              className={`w-full h-2.5 rounded-full overflow-hidden flex ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}
              role="group"
              aria-label="Live stratum proportion bar"
            >
              {STRATUM_ORDER.map(k => {
                const pal = STRATUM_COLORS[k];
                const bg = isDarkMode ? pal.strokeDark : pal.strokeLight;
                const widthPct = shares && gate.hasLiveSignal ? shares[k] * 100 : 0;
                const dimmed = focus !== 'ALL' && focus !== k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFocus(prev => (prev === k ? 'ALL' : k))}
                    title={`${labels[k]}: ${shares ? pct(shares[k]) : '0'}% (click to isolate)`}
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: bg,
                      opacity: dimmed ? 0.25 : 1
                    }}
                    className="h-full transition-all duration-300 cursor-pointer focus:outline-none"
                  />
                );
              })}
            </div>

            {/* Unboxed Session & Linkage Strip (Clean Streak, Cardiac Purity, Linked Breath Pacer, Baseline & CSV) */}
            <div
              className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-[11px] min-w-0 ${panelClass}`}
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono tabular-nums min-w-0">
                <div className="flex items-baseline gap-1.5">
                  <span className={`text-[10px] font-sans ${subtle}`}>{copy.purityLabel}</span>
                  <span className={`font-semibold ${heading}`}>
                    <CalmText>{shares && gate.hasLiveSignal ? `${pct(shares.QRS + shares.SLOPE)}%` : '--'}</CalmText>
                  </span>
                  {snrDb !== null && gate.hasLiveSignal && !plain && (
                    <span className={`text-[10px] ${subtle}`}>
                      <CalmText>{`(${snrDb >= 0 ? '+' : ''}${snrDb.toFixed(1)} dB)`}</CalmText>
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className={`text-[10px] font-sans ${subtle}`}>{copy.streakLabel}</span>
                  <span
                    className={`font-semibold ${
                      gate.sqiGated
                        ? 'text-amber-700 dark:text-amber-500'
                        : cleanStreakSec >= 30
                          ? 'text-emerald-700 dark:text-emerald-500'
                          : heading
                    }`}
                  >
                    {fmtDuration(cleanStreakSec)}
                  </span>
                </div>
                {typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 0 && (
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-[10px] font-sans ${subtle}`}>
                      {plain ? 'Chest breath' : 'ACC resp'}
                    </span>
                    <span className={`font-semibold ${isDarkMode ? 'text-violet-300' : 'text-violet-700'}`}>
                      {chestRespBpm.toFixed(1)}/m
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {/* Single Unified Breath Pacer Linkage (zero duplicate internal pacer) */}
                {linkedPacerRunning ? (
                  <>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono ${
                        isDarkMode
                          ? 'border-violet-500/40 bg-violet-950/30 text-violet-300'
                          : 'border-violet-400 bg-violet-50 text-violet-800'
                      }`}
                    >
                      <Wind size={11} />
                      {linkedPhaseLabel || 'Pacer'}
                      {linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''}
                    </span>
                    {(onStopPacer || bridgeSnap?.onToggleRun) && (
                      <button type="button" onClick={handleStopLinkedPacer} className={btnClass}>
                        <Square size={10} /> Stop Pacer
                      </button>
                    )}
                  </>
                ) : (onSetPacerRate || bridgeSnap?.onSetRateBpm || onOpenBreathPacer) ? (
                  <button
                    type="button"
                    onClick={handleStartCalmPacer}
                    className={btnClass}
                    title="Starts the unified app Breath Pacer at 6.0 breaths/min to quiet pectoral tension and baseline drift"
                  >
                    <Wind size={11} />
                    {plain ? 'Calm Breath Guide' : 'Calm 6.0/m Pacer'}
                  </button>
                ) : null}

                {/* Hardware-Only Baseline Capture (Demo uses in-memory session ref only) */}
                <button
                  type="button"
                  onClick={handleSaveBaseline}
                  disabled={
                    gate.isSimulating
                      ? !gate.hasLiveSignal || gate.isWarmingUp || gate.sqiGated
                      : !gate.canPersistBaseline
                  }
                  className={btnClass}
                  title={
                    gate.isSimulating
                      ? 'Set temporary in-memory demo reference (never writes to device storage)'
                      : gate.canPersistBaseline
                        ? 'Save current clean Polar H10 strata profile as your personal resting hardware baseline'
                        : 'Requires live, clean, warmed-up Polar H10 130 Hz ECG without SQI gating'
                  }
                >
                  <Bookmark size={11} />
                  {gate.isSimulating
                    ? demoRef
                      ? 'Update Demo Ref'
                      : 'Set Demo Ref'
                    : hardwareBaseline
                      ? 'Update Baseline'
                      : 'Save Baseline'}
                </button>

                {activeReference && (
                  <button
                    type="button"
                    onClick={handleClearBaseline}
                    className={btnClass}
                    title={gate.isSimulating ? 'Clear demo session reference' : 'Clear saved hardware baseline'}
                  >
                    <RotateCcw size={10} /> Clear
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={!gate.hasLiveSignal && historyRef.current.length === 0}
                  className={btnClass}
                  title="Export 60-second wavelet strata history as CSV with source provenance"
                >
                  <Download size={11} /> CSV
                </button>
              </div>
            </div>

            {/* Active Reference Delta Strip (Hardware Saved vs Demo Unsaved) */}
            {activeReference && baselineDelta && gate.hasLiveSignal && (
              <div
                className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${
                  isDarkMode
                    ? 'border-slate-800/70 bg-slate-900/40 text-slate-300'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <span className={subtle}>
                  {gate.isSimulating
                    ? 'vs Demo Ref (unsaved)'
                    : `vs Saved Polar H10 Baseline (${new Date(activeReference.savedAt).toLocaleDateString()})`}
                </span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className={baselineDelta.qrsDeltaPct >= 0 ? 'text-emerald-700 dark:text-emerald-500' : 'text-amber-700 dark:text-amber-500'}>
                    {labels.QRS} {baselineDelta.qrsDeltaPct >= 0 ? '+' : ''}
                    {baselineDelta.qrsDeltaPct.toFixed(1)}%
                  </span>
                  <span className={baselineDelta.surfaceDeltaPct <= 0 ? 'text-emerald-700 dark:text-emerald-500' : 'text-amber-700 dark:text-amber-500'}>
                    {labels.SURFACE} {baselineDelta.surfaceDeltaPct >= 0 ? '+' : ''}
                    {baselineDelta.surfaceDeltaPct.toFixed(1)}%
                  </span>
                  {baselineDelta.emgDelta !== null && (
                    <span className={baselineDelta.emgDelta <= 0 ? 'text-emerald-700 dark:text-emerald-500' : 'text-amber-700 dark:text-amber-500'}>
                      EMG {baselineDelta.emgDelta >= 0 ? '+' : ''}
                      {baselineDelta.emgDelta.toFixed(0)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* 6-Card Precision Telemetry Grid with Explicit Provenance (MEASURED / MODEL / EXPLORATORY) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
              {STRATUM_ORDER.map(k => {
                const unobservable = k === 'SURFACE' && frame !== null && !frame.surfaceObservable;
                const pal = STRATUM_COLORS[k];
                const accent = isDarkMode ? pal.strokeDark : pal.strokeLight;
                const valueStr =
                  !shares || !gate.hasLiveSignal || unobservable
                    ? '--'
                    : pct(shares[k]);
                const subText = plain
                  ? unobservable
                    ? 'Not visible with this sensor'
                    : focus === k
                      ? 'Isolated on chart (tap to show all)'
                      : 'share of your signal'
                  : unobservable
                    ? `Needs >= ${STRATA_SURFACE_MIN_FS_HZ} Hz sampling`
                    : `${formatBandHz(frame?.bandHz[k] ?? null)}${focus === k ? ' · isolated' : ''}`;

                return (
                  <MetricReadout
                    key={k}
                    label={labels[k]}
                    value={valueStr}
                    unit={!shares || !gate.hasLiveSignal || unobservable ? undefined : '%'}
                    provenance={directProvenance}
                    sublabel={subText}
                    tooltip={
                      k === 'SURFACE'
                        ? 'High-frequency D1 stratum (>= 30 Hz center) capturing pectoral EMG muscle noise.'
                        : k === 'QRS'
                          ? 'Primary ventricular depolarization core (7-30 Hz, including D2 16.25-32.5 Hz at 130 Hz).'
                          : k === 'SLOPE'
                            ? 'Mid-band QRS-T slope and repolarization arc (2.5-7 Hz).'
                            : 'Final Haar approximation (< 2.5 Hz) capturing T/P waves, respiration, and electrode drift.'
                    }
                    accentColor={accent}
                    isDarkMode={isDarkMode}
                    onClick={() => setFocus(prev => (prev === k ? 'ALL' : k))}
                  />
                );
              })}

              <MetricReadout
                label={copy.emgLabel}
                value={emg === null || !gate.hasLiveSignal ? '--' : emg.toFixed(0)}
                unit={emg === null || !gate.hasLiveSignal ? undefined : '/100'}
                provenance="MODEL"
                sublabel={copy.emgSub}
                tooltip="Derived index: Surface EMG energy divided by (Surface + QRS core). Lower values indicate relaxed chest musculature and crisp QRS definition."
                accentColor={
                  emg !== null && emg > 25
                    ? isDarkMode
                      ? '#fbbf24'
                      : '#b45309'
                    : isDarkMode
                      ? '#94a3b8'
                      : '#475569'
                }
                isDarkMode={isDarkMode}
              />

              <MetricReadout
                label={copy.entropyLabel}
                value={
                  frame && gate.hasLiveSignal
                    ? plain
                      ? `${Math.round(frame.waveletEntropy * 100)}`
                      : frame.waveletEntropy.toFixed(2)
                    : '--'
                }
                unit={frame && gate.hasLiveSignal && plain ? '%' : undefined}
                provenance="EXPLORATORY"
                sublabel={copy.entropySub}
                tooltip="Normalized Shannon wavelet entropy across all dyadic levels: 0 = energy focused into one clean band; 1 = energy spread evenly across every band (broadband noise)."
                accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
                isDarkMode={isDarkMode}
              />
            </div>

            {/* Tri-Lens Scientific Explanation Panel */}
            <DualLensPanel
              laymanTitle="Peeling Your Heartbeat Signal into Layers"
              laymanBody="Your heartbeat signal carries several speeds at once: sharp electrical sparks from each beat, softer recovery waves, slow drift from breathing or movement, and fast static from tense chest muscles. Splitting them into separate layers lets you see immediately when relaxing your shoulders makes your heart signal clearer."
              laymanTakeaway="Intuitive cue: A tall orange heartbeat layer over a thin grey muscle layer means a calm, clean reading."
              classicalTitle="Haar Discrete Wavelet Transform: Multiresolution Filter Bank"
              classicalBody="The most recent power-of-two ECG window (~4 s, 512 samples at 130 Hz) is mean-removed and decomposed by an orthonormal Haar DWT whose dyadic edges follow the median inter-sample rate (using the onboard Polar H10 crystal clock when available, immune to BLE packet gaps). Levels are grouped by center frequency: Surface/EMG >= 30 Hz (D1 32.5-65 Hz at 130 Hz), QRS/Cardiac core 7-30 Hz (including D2 16.25-32.5 Hz), QRS-T slope 2.5-7 Hz, and the final approximation (< 2.5 Hz). Parseval energy fractions are time-invariant EMA smoothed (tau = 3.5 s), pre-reconstructed per band outside the 60 fps canvas loop, and gated cleanly on flatline, stale buffers, or > 20% beat artifacts."
              classicalFormula="E_j = sum_k d_j[k]^2  |  share_s = E_s / E_total  |  H_w = -sum_l p_l ln(p_l) / ln(M)"
              frontierTitle="Nested Dyadic Clocks & Multiscale Stratification"
              frontierBody="A single thoracic biopotential channel superposes multiple coupled biological clocks: millisecond ventricular depolarization fronts, tens-of-milliseconds repolarization gradients, and multi-second respiratory-vascular tides. Tracking normalized wavelet entropy alongside Parseval band shares exposes how somatic relaxation strips high-frequency surface static and concentrates signal order into coherent cardiac strata."
              frontierCitation="Mallat (1989) IEEE Trans. PAMI · Rosso et al. (2001) Wavelet Entropy · Addison (2005) Physiol. Meas."
              isDarkMode={isDarkMode}
            />
          </>
        )}
      </div>
        </StrataEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
