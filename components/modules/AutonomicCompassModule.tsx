import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import {
  AutonomicState,
  AutonomicThresholds,
  PersonalBaseline,
  expectedRmssdForAge,
  personalThresholds,
  populationThresholds
} from '../../hooks/usePolyvagalLogic';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout,
  ScienceLens
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { polyvagalHarmonicAudio } from '../../services/polyvagalAudio';
import {
  ACTIVE_BERNTSON_QUADRANTS,
  ACTIVE_CLASSIC_STATES,
  CompassViewMode,
  POLYVAGAL_CAPTURE_SECONDS,
  POLYVAGAL_DWELL_SECONDS,
  POLYVAGAL_MODE_KEY,
  POLYVAGAL_WARMUP_SECONDS,
  PolyvagalBreathConfigInput,
  PolyvagalPacerStateInput,
  PolyvagalTickSnapshot,
  RrBufferFingerprint,
  ThresholdMode,
  buildPolyvagalSnapshot,
  clearLivePolyvagalState,
  clearPersonalBaseline,
  computeMedian,
  createInitialPolyvagalEngineState,
  detectRrBufferTransition,
  emptyBerntsonTis,
  emptyClassicTis,
  evaluatePolyvagalQuality,
  invertBerntsonPlot,
  invertClassicPlot,
  loadPersonalBaseline,
  normBerntsonX,
  normBerntsonY,
  normHrX,
  normRmssdY,
  persistPersonalBaseline,
  recommendPolyvagalBreathProtocol,
  resolvePolyvagalPacerState,
  resolvePolyvagalProvenance,
  stepPolyvagalEngine
} from '../../services/polyvagalDsp';
import type {
  BerntsonAutonomicMetrics,
  BerntsonQuadrant,
  DynamicHrvGuardrailMetrics,
  HighOrderInfoMetrics
} from '../../types';
import { HighOrderNetworkStrip } from './research/Frontier2026Strips';

interface AutonomicCompassModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
  rmssd30s?: number;
  isSimulating?: boolean;
  userAge?: number;
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  highOrderInfo?: HighOrderInfoMetrics;
  guardrails?: DynamicHrvGuardrailMetrics;
  onJumpToModule?: (id: string) => void;
  /** Optional Gold Standard telemetry, SQI, hardware & unified Breath Pacer props */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  rrIntervals?: number[];
  lastBeatTime?: number;
  chestRespBpm?: number;
  pacerState?: PolyvagalPacerStateInput;
  breathConfig?: PolyvagalBreathConfigInput;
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

// ---------- High-Contrast Theme Palettes (Dark & Light) ----------

const CLASSIC_COLORS_DARK: Record<AutonomicState, string> = {
  VENTRAL: '#2dd4bf',
  PLAY: '#38bdf8',
  SYMPATHETIC: '#fbbf24',
  DORSAL: '#f43f5e',
  CALIBRATING: '#94a3b8'
};

const CLASSIC_COLORS_LIGHT: Record<AutonomicState, string> = {
  VENTRAL: '#0d9488',
  PLAY: '#0284c7',
  SYMPATHETIC: '#d97706',
  DORSAL: '#e11d48',
  CALIBRATING: '#64748b'
};

const BERNTSON_COLORS_DARK: Record<BerntsonQuadrant, string> = {
  RECIPROCAL_VAGAL: '#2dd4bf',
  COACTIVATION: '#38bdf8',
  RECIPROCAL_SYMPATHETIC: '#fbbf24',
  COINHIBITION: '#f43f5e',
  CALIBRATING: '#94a3b8'
};

const BERNTSON_COLORS_LIGHT: Record<BerntsonQuadrant, string> = {
  RECIPROCAL_VAGAL: '#0d9488',
  COACTIVATION: '#0284c7',
  RECIPROCAL_SYMPATHETIC: '#d97706',
  COINHIBITION: '#e11d48',
  CALIBRATING: '#64748b'
};

// ---------- Tri-Lens Copy Dictionaries (Intuitive / Classical / Frontier) ----------

interface StateCopy {
  label: string;
  shortLabel: string;
  description: string;
  cue: string;
}

const BERNTSON_TEXT: Record<'INTUITIVE' | 'CLASSICAL', Record<BerntsonQuadrant, StateCopy>> = {
  INTUITIVE: {
    RECIPROCAL_VAGAL: {
      label: 'Calm & Restorative',
      shortLabel: 'Calm & Restorative',
      description: 'Your calming brake is strong while stress drive stays quiet.',
      cue: 'Calm, restorative balance. Keep your breathing smooth and effortless.'
    },
    COACTIVATION: {
      label: 'Dual Brake + Gas',
      shortLabel: 'Brake + Gas',
      description: 'Both energy drive and your calming brake are active at the same time.',
      cue: 'Both energy and calm brake are active together. Soften your jaw and lengthen the out-breath.'
    },
    COINHIBITION: {
      label: 'Low Overall Tone',
      shortLabel: 'Low Tone',
      description: 'Both energy drive and calming flexibility are running quiet right now.',
      cue: 'Low overall autonomic energy. A brief stretch or steady, even breathing can gently wake your rhythm.'
    },
    RECIPROCAL_SYMPATHETIC: {
      label: 'Revved Up (Stress Drive)',
      shortLabel: 'Stress Drive',
      description: 'High energy drive paired with a lighter calming brake.',
      cue: 'Revved up with less calming brake. Try slower, longer out-breaths to settle.'
    },
    CALIBRATING: {
      label: 'Learning Your Balance',
      shortLabel: 'Calibrating',
      description: 'Gathering enough heartbeats to separate stress drive from your calming brake.',
      cue: 'Sit comfortably while enough clean heartbeats arrive to map your stress and calm balance.'
    }
  },
  CLASSICAL: {
    RECIPROCAL_VAGAL: {
      label: 'Reciprocal Vagal',
      shortLabel: 'Recip. Vagal',
      description: 'High parasympathetic V_index paired with low orthogonal sympathetic drive.',
      cue: 'Reciprocal vagal dominance held. Resonant (~6/min) breathing sustains cardiac vagal tone.'
    },
    COACTIVATION: {
      label: 'Coactivation',
      shortLabel: 'Coactivation',
      description: 'Simultaneous sympathetic and vagal activation (vigilance, cold/dive reflex, or dual load).',
      cue: 'Dual sympathetic + vagal coactivation. Ease arousal with unforced nasal exhales to restore reciprocal calm.'
    },
    COINHIBITION: {
      label: 'Coinhibition',
      shortLabel: 'Coinhibition',
      description: 'Both sympathetic and parasympathetic branches suppressed (low autonomic reserve or fatigue).',
      cue: 'Both branches suppressed. Gentle movement or rhythmic 4/4 breathing helps re-engage autonomic tone.'
    },
    RECIPROCAL_SYMPATHETIC: {
      label: 'Reciprocal Sympathetic',
      shortLabel: 'Recip. Sympathetic',
      description: 'Elevated sympathetic drive paired with parasympathetic withdrawal.',
      cue: 'Reciprocal sympathetic mobilization. Extended exhalations (5.5/min, 38/62) re-engage the vagal brake.'
    },
    CALIBRATING: {
      label: 'Calibrating Plane',
      shortLabel: 'Calibrating',
      description: 'Collecting clean beats for Berntson 2D sympathetic x parasympathetic mapping.',
      cue: 'Collecting clean beats (>=24 NN intervals) for Berntson 2D bivariate autonomic mapping.'
    }
  }
};

const CLASSIC_TEXT: Record<'INTUITIVE' | 'CLASSICAL', Record<AutonomicState, StateCopy>> = {
  INTUITIVE: {
    VENTRAL: {
      label: 'Calm & Connected',
      shortLabel: 'Calm',
      description: 'Steady, unhurried heart with plenty of calming flexibility in reserve.',
      cue: 'You are in the safe zone. Keep your breath soft and easy.'
    },
    PLAY: {
      label: 'Energized & Steady',
      shortLabel: 'Energized',
      description: 'Heart is up, yet your calming brake is still working. Good, safe energy.',
      cue: 'Balanced energy and calm. Enjoy the momentum, and let it settle when you finish.'
    },
    SYMPATHETIC: {
      label: 'Revved Up',
      shortLabel: 'Revved Up',
      description: 'Heart is faster and the calming brake has eased off. Stress or effort mode.',
      cue: 'Try longer, slower out-breaths (about 5.5 breaths per minute) to engage your brake.'
    },
    DORSAL: {
      label: 'Low Battery',
      shortLabel: 'Low Battery',
      description: 'Heart is slow yet stiff. Tired, flat, or conserving energy.',
      cue: 'Gently wake up your rhythm: sit tall, stretch, or try an even 4-in, 4-out breath.'
    },
    CALIBRATING: {
      label: 'Settling Signal',
      shortLabel: 'Calibrating',
      description: 'Collecting clean heartbeats so your compass settles smoothly.',
      cue: 'Waiting for steady heart rate and calm reserve readings.'
    }
  },
  CLASSICAL: {
    VENTRAL: {
      label: 'Ventral Vagal',
      shortLabel: 'Ventral Vagal',
      description: 'Low HR with preserved RMSSD: dominant cardiac vagal tone.',
      cue: 'Ventral regime held. Resonant (~6/min) breathing maintains vagal tone.'
    },
    PLAY: {
      label: 'Co-activation (Play)',
      shortLabel: 'Co-activation',
      description: 'Elevated HR with preserved RMSSD: sympathetic drive with intact vagal brake.',
      cue: 'Co-activated autonomic space. Vagal brake remains intact despite elevated HR.'
    },
    SYMPATHETIC: {
      label: 'Sympathetic Mobilization',
      shortLabel: 'Sympathetic',
      description: 'Elevated HR with reduced RMSSD: vagal withdrawal and/or sympathetic activation.',
      cue: 'Vagal withdrawal. Extended exhalation (5.5/min, 38/62) re-engages the vagal brake.'
    },
    DORSAL: {
      label: 'Dorsal Conservation',
      shortLabel: 'Dorsal',
      description: 'Low HR with reduced RMSSD: low reserve (fatigue, withdrawal, or flat vagal tone).',
      cue: 'Low-reserve regime. Light mobilization or paced 4/4 breathing raises RMSSD.'
    },
    CALIBRATING: {
      label: 'Calibrating',
      shortLabel: 'Calibrating',
      description: 'Stabilizing 6 s EMA heart rate and RMSSD telemetry.',
      cue: 'Awaiting stabilized HR and RMSSD telemetry.'
    }
  }
};

const SYMP_SOURCE_TEXT: Record<
  'INTUITIVE' | 'CLASSICAL',
  Record<BerntsonAutonomicMetrics['sympatheticSource'], string>
> = {
  INTUITIVE: {
    PEP_RPI: 'Chest + Pulse Fusion',
    PEP: 'Chest Tap Timing',
    RPI: 'Fingertip Pulse',
    PULSE_INTERVAL: 'Beat-Timing Estimate'
  },
  CLASSICAL: {
    PEP_RPI: 'PEP + RPI Fusion',
    PEP: 'Acoustic PEP',
    RPI: 'Optical RPI',
    PULSE_INTERVAL: 'Pulse-Interval Proxy'
  }
};

const VIEW_LABELS: Record<'INTUITIVE' | 'CLASSICAL', { berntson: string; classic: string }> = {
  INTUITIVE: { berntson: 'Stress & Calm Map', classic: 'Heart Rate & Reserve' },
  CLASSICAL: { berntson: 'Berntson 2D Plane', classic: 'Classic HR x RMSSD' }
};

// ---------- Helpers ----------

const getBrowserStorage = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

const loadMode = (): ThresholdMode => {
  try {
    return getBrowserStorage()?.getItem(POLYVAGAL_MODE_KEY) === 'PERSONAL'
      ? 'PERSONAL'
      : 'POPULATION';
  } catch {
    return 'POPULATION';
  }
};

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

const clampBox = (x: number, y: number, w: number, h: number, maxW: number, maxH: number) => ({
  x: Math.max(4, Math.min(maxW - w - 4, x)),
  y: Math.max(4, Math.min(maxH - h - 4, y))
});

/**
 * Draws a smooth quadratic-Bezier ribbon through trail points with progressive
 * fade and stroke width (zero jagged polyline corners at 60 fps).
 */
function drawSmoothTrail(
  ctx: CanvasRenderingContext2D,
  pts: readonly { x: number; y: number }[],
  px: (nx: number) => number,
  py: (ny: number) => number,
  color: string,
  maxAlpha = 0.62
): void {
  const n = pts.length;
  if (n < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;

  for (let i = 1; i < n; i++) {
    const fade = i / n;
    const pPrev = pts[i - 1];
    const pCurr = pts[i];
    const x0 = px(pPrev.x);
    const y0 = py(pPrev.y);
    const x1 = px(pCurr.x);
    const y1 = py(pCurr.y);

    ctx.globalAlpha = fade * fade * maxAlpha;
    ctx.lineWidth = 1.0 + fade * 1.9;
    ctx.beginPath();
    if (i > 1 && i < n - 1) {
      const pPrev2 = pts[i - 2];
      const mx0 = (px(pPrev2.x) + x0) * 0.5;
      const my0 = (py(pPrev2.y) + y0) * 0.5;
      const mx1 = (x0 + x1) * 0.5;
      const my1 = (y0 + y1) * 0.5;
      ctx.moveTo(mx0, my0);
      ctx.quadraticCurveTo(x0, y0, mx1, my1);
    } else {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- Component ----------

export const AutonomicCompassModule: React.FC<AutonomicCompassModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
  rmssd30s,
  isSimulating = false,
  userAge = 30,
  bivariateAutonomic,
  highOrderInfo,
  guardrails,
  onJumpToModule,
  epochRejected = false,
  artifactRate = 0,
  isConnected,
  rrIntervals,
  lastBeatTime,
  chestRespBpm,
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

  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';
  const classicText = CLASSIC_TEXT[lens];
  const berntsonText = BERNTSON_TEXT[lens];
  const sympSourceLabels = SYMP_SOURCE_TEXT[lens];
  const viewLabels = VIEW_LABELS[lens];

  const classicColors = isDarkMode ? CLASSIC_COLORS_DARK : CLASSIC_COLORS_LIGHT;
  const berntsonColors = isDarkMode ? BERNTSON_COLORS_DARK : BERNTSON_COLORS_LIGHT;

  const [viewMode, setViewMode] = useState<CompassViewMode>('BERNTSON');
  const [baseline, setBaseline] = useState<PersonalBaseline | null>(() =>
    loadPersonalBaseline(getBrowserStorage())
  );
  const [thresholdMode, setThresholdMode] = useState<ThresholdMode>(() => loadMode());
  const [isFrozen, setIsFrozen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    text: string;
    tone: 'amber' | 'teal';
  } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const flashNotice = useCallback((text: string, tone: 'amber' | 'teal' = 'amber') => {
    setStatusNotice({ text, tone });
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setStatusNotice(null);
    }, 5500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const effectiveMode: ThresholdMode =
    thresholdMode === 'PERSONAL' && baseline ? 'PERSONAL' : 'POPULATION';

  const thresholds: AutonomicThresholds = useMemo(
    () =>
      effectiveMode === 'PERSONAL' && baseline
        ? personalThresholds(baseline)
        : populationThresholds(userAge),
    [effectiveMode, baseline, userAge]
  );

  const handleSelectThresholdMode = useCallback((next: ThresholdMode) => {
    setThresholdMode(next);
    try {
      getBrowserStorage()?.setItem(POLYVAGAL_MODE_KEY, next);
    } catch {
      // storage unavailable
    }
  }, []);

  // ---- Single Unified Breath Pacer Linkage (zero duplicate internal pacer) ----
  const bridgeSnap = useDockedBreathSnapshot();
  const linkedPacer = useMemo(
    () =>
      resolvePolyvagalPacerState({
        bridgeSnap,
        isPacerRunning,
        pacerState,
        breathConfig
      }),
    [bridgeSnap, isPacerRunning, pacerState, breathConfig]
  );
  const linkedPacerRef = useRef(linkedPacer);
  linkedPacerRef.current = linkedPacer;

  // ---- Opt-In Native Audio (OFF on mount, AudioArbiter + Master Mute safe) ----
  const [audioActive, setAudioActive] = useState<boolean>(() => polyvagalHarmonicAudio.isActive());
  useEffect(() => polyvagalHarmonicAudio.subscribe(setAudioActive), []);

  useEffect(() => {
    if (!isPowered) {
      polyvagalHarmonicAudio.stop();
    } else if (isHidden) {
      polyvagalHarmonicAudio.onUnmount();
    }
    return () => {
      polyvagalHarmonicAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  const handleToggleAudio = useCallback(() => {
    if (polyvagalHarmonicAudio.isActive()) {
      polyvagalHarmonicAudio.stop();
      return;
    }
    const started = polyvagalHarmonicAudio.start();
    if (!started) {
      flashNotice(
        isIntuitive
          ? 'App sound is muted — unmute global audio to hear the compass tone.'
          : 'Master audio muted — unmute global AudioArbiter to enable Polyvagal harmonic audio.',
        'amber'
      );
    }
  }, [flashNotice, isIntuitive]);

  // ---- Freshness, Empty-Buffer Reset & Simulation Switch Hygiene ----
  const activeRmssd = rmssd30s && rmssd30s > 0 ? rmssd30s : rmssd;
  const lastFreshAtRef = useRef<number>(bpm > 0 && activeRmssd > 0 ? Date.now() : 0);
  const lastTelemetrySigRef = useRef<string>('');
  const prevRrFingerprintRef = useRef<RrBufferFingerprint | null>(null);
  const prevSimulatingRef = useRef<boolean>(isSimulating);

  const engineRef = useRef(createInitialPolyvagalEngineState());
  const physicsRef = useRef({
    x: 0.35,
    y: 0.4,
    init: false,
    trail: [] as { x: number; y: number }[],
    bx: 0.35,
    by: 0.35,
    bInit: false,
    bTrail: [] as { x: number; y: number }[],
    breathGlow: 0.5
  });

  // Precomputed smoothed timeline arrays cached OUTSIDE the 60 fps draw loop (zero per-frame alloc)
  const timelineCacheRef = useRef<{
    version: number;
    viewMode: CompassViewMode;
    n: number;
    xs: Float32Array;
    yPrimary: Float32Array;
    ySecondary: Float32Array;
    yPPlot: Float32Array;
    ySPlot: Float32Array;
    states: string[];
    timesMs: Float64Array;
    rawPrimary: Float32Array;
    rawSecondary: Float32Array;
  }>({
    version: -1,
    viewMode: 'BERNTSON',
    n: 0,
    xs: new Float32Array(0),
    yPrimary: new Float32Array(0),
    ySecondary: new Float32Array(0),
    yPPlot: new Float32Array(0),
    ySPlot: new Float32Array(0),
    states: [],
    timesMs: new Float64Array(0),
    rawPrimary: new Float32Array(0),
    rawSecondary: new Float32Array(0)
  });

  const [snap, setSnap] = useState<PolyvagalTickSnapshot>(() =>
    buildPolyvagalSnapshot(engineRef.current, Date.now())
  );
  const [elapsedSinceFreshMs, setElapsedSinceFreshMs] = useState<number>(0);

  const resetVisualCaches = useCallback(() => {
    const p = physicsRef.current;
    p.init = false;
    p.bInit = false;
    p.trail = [];
    p.bTrail = [];
    timelineCacheRef.current = {
      version: -1,
      viewMode,
      n: 0,
      xs: new Float32Array(0),
      yPrimary: new Float32Array(0),
      ySecondary: new Float32Array(0),
      yPPlot: new Float32Array(0),
      ySPlot: new Float32Array(0),
      states: [],
      timesMs: new Float64Array(0),
      rawPrimary: new Float32Array(0),
      rawSecondary: new Float32Array(0)
    };
  }, [viewMode]);

  // Immediate reset if simulation mode toggles (never mix simulated & hardware session state)
  useEffect(() => {
    if (prevSimulatingRef.current !== isSimulating) {
      prevSimulatingRef.current = isSimulating;
      clearLivePolyvagalState(engineRef.current, true);
      resetVisualCaches();
      lastFreshAtRef.current = bpm > 0 && activeRmssd > 0 ? Date.now() : 0;
      setElapsedSinceFreshMs(0);
      setSnap(buildPolyvagalSnapshot(engineRef.current, Date.now()));
    }
  }, [isSimulating, bpm, activeRmssd, resetVisualCaches]);

  // Immediate empty-buffer reset & beat freshness tracking when rrIntervals is provided
  useEffect(() => {
    if (rrIntervals === undefined) return;
    const { transition, next } = detectRrBufferTransition(prevRrFingerprintRef.current, rrIntervals);
    prevRrFingerprintRef.current = next;
    if (transition === 'EMPTY') {
      clearLivePolyvagalState(engineRef.current, false);
      resetVisualCaches();
      lastFreshAtRef.current = 0;
      setElapsedSinceFreshMs(0);
      setSnap(buildPolyvagalSnapshot(engineRef.current, Date.now()));
    } else if (transition === 'RESET') {
      clearLivePolyvagalState(engineRef.current, false);
      resetVisualCaches();
      lastFreshAtRef.current = Date.now();
      setElapsedSinceFreshMs(0);
      setSnap(buildPolyvagalSnapshot(engineRef.current, Date.now()));
    } else if (transition === 'NEW_BEAT') {
      lastFreshAtRef.current = Date.now();
      setElapsedSinceFreshMs(0);
    }
  }, [rrIntervals, resetVisualCaches]);

  // Beat-clock freshness update if App passes lastBeatTime
  useEffect(() => {
    if (typeof lastBeatTime === 'number' && lastBeatTime > 0) {
      lastFreshAtRef.current = Date.now();
      setElapsedSinceFreshMs(0);
    }
  }, [lastBeatTime]);

  // Telemetry delta fallback freshness tracker (covers when rrIntervals/lastBeatTime are not yet wired)
  useEffect(() => {
    if (isConnected === false && !isSimulating) {
      clearLivePolyvagalState(engineRef.current, false);
      resetVisualCaches();
      lastFreshAtRef.current = 0;
      setElapsedSinceFreshMs(0);
      setSnap(buildPolyvagalSnapshot(engineRef.current, Date.now()));
      return;
    }
    if (bpm > 0 && activeRmssd > 0) {
      const sig = [
        bpm.toFixed(2),
        activeRmssd.toFixed(3),
        bivariateAutonomic?.meanPulseIntervalMs?.toFixed(2) ?? '',
        bivariateAutonomic?.vIndex?.toFixed(4) ?? '',
        bivariateAutonomic?.sympatheticAxis?.toFixed(2) ?? ''
      ].join('|');
      if (sig !== lastTelemetrySigRef.current) {
        lastTelemetrySigRef.current = sig;
        if (rrIntervals === undefined && lastBeatTime === undefined) {
          lastFreshAtRef.current = Date.now();
          setElapsedSinceFreshMs(0);
        } else if (lastFreshAtRef.current === 0) {
          lastFreshAtRef.current = Date.now();
          setElapsedSinceFreshMs(0);
        }
      }
    }
  }, [
    bpm,
    activeRmssd,
    bivariateAutonomic?.meanPulseIntervalMs,
    bivariateAutonomic?.vIndex,
    bivariateAutonomic?.sympatheticAxis,
    isConnected,
    isSimulating,
    rrIntervals,
    lastBeatTime,
    resetVisualCaches
  ]);

  const inputRef = useRef({
    bpm,
    rmssd: activeRmssd,
    bivariateAutonomic,
    isSimulating,
    isConnected,
    epochRejected,
    artifactRate,
    isFrozen,
    rrLength: rrIntervals?.length
  });
  inputRef.current = {
    bpm,
    rmssd: activeRmssd,
    bivariateAutonomic,
    isSimulating,
    isConnected,
    epochRejected,
    artifactRate,
    isFrozen,
    rrLength: rrIntervals?.length
  };
  const thresholdsRef = useRef(thresholds);
  thresholdsRef.current = thresholds;

  // ---- 1 Hz Engine Loop (strictly paused when isHidden || !isPowered) ----
  const lastTickMsRef = useRef<number>(0);

  useEffect(() => {
    if (!isPowered || isHidden) {
      lastTickMsRef.current = 0;
      return;
    }
    lastTickMsRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dtSec =
        lastTickMsRef.current > 0
          ? Math.max(0.5, Math.min(2.5, (now - lastTickMsRef.current) / 1000))
          : 1;
      lastTickMsRef.current = now;

      const inp = inputRef.current;
      const freshGapMs =
        lastFreshAtRef.current > 0 ? Math.max(0, now - lastFreshAtRef.current) : 0;
      setElapsedSinceFreshMs(freshGapMs);

      const q = evaluatePolyvagalQuality({
        bpm: inp.bpm,
        rmssd: inp.rmssd,
        bivariateReady: Boolean(inp.bivariateAutonomic?.ready),
        rrLength: inp.rrLength,
        epochRejected: inp.epochRejected,
        artifactRate: inp.artifactRate,
        isConnected: inp.isConnected,
        isSimulating: inp.isSimulating,
        isFrozen: inp.isFrozen,
        elapsedSinceFreshMs: freshGapMs,
        warmupSecs: engineRef.current.warmupSecs
      });

      const res = stepPolyvagalEngine(engineRef.current, {
        bpm: inp.bpm,
        rmssd: inp.rmssd,
        bivariateAutonomic: inp.bivariateAutonomic,
        thresholds: thresholdsRef.current,
        nowMs: now,
        dtSec,
        isSimulating: inp.isSimulating,
        isConnected: inp.isConnected,
        signalNoisy: q.signalNoisy,
        isStale: q.isStale,
        isFrozen: inp.isFrozen,
        bufferCleared: inp.rrLength === 0
      });

      if (res.signalReset) {
        const p = physicsRef.current;
        p.init = false;
        p.bInit = false;
        p.trail = [];
        p.bTrail = [];
      }

      if (res.captureBlockedReason === 'SIMULATING') {
        flashNotice('Simulation active — personal baseline capture was not saved.', 'amber');
      } else if (res.captureBlockedReason === 'DISCONNECTED') {
        flashNotice('Hardware disconnected — personal baseline capture was not saved.', 'amber');
      } else if (res.completedBaseline) {
        const saveRes = persistPersonalBaseline(res.completedBaseline, {
          isConnected: inp.isConnected,
          isSimulating: inp.isSimulating,
          signalNoisy: q.signalNoisy,
          storage: getBrowserStorage()
        });
        if (saveRes.persisted) {
          setBaseline(res.completedBaseline);
          handleSelectThresholdMode('PERSONAL');
          flashNotice(
            'Personal resting baseline saved from live hardware.',
            'teal'
          );
        } else {
          flashNotice(
            saveRes.reason === 'SIMULATING'
              ? 'Simulation active — baseline not persisted.'
              : saveRes.reason === 'DISCONNECTED'
                ? 'Hardware disconnected — baseline not persisted.'
                : 'Baseline could not be persisted under current signal quality.',
            'amber'
          );
        }
      }

      // Modulate native harmonic audio smoothly when opted in
      if (polyvagalHarmonicAudio.isActive()) {
        const biv = inp.bivariateAutonomic;
        const paraNorm = biv?.ready
          ? biv.parasympatheticAxis / 100
          : res.snapshot.smoothRmssd > 0
            ? Math.max(0, Math.min(1, (Math.log(res.snapshot.smoothRmssd) - Math.log(12)) / (Math.log(90) - Math.log(12))))
            : 0.45;
        const sympNorm = biv?.ready
          ? biv.sympatheticAxis / 100
          : res.snapshot.smoothBpm > 0
            ? Math.max(0, Math.min(1, (res.snapshot.smoothBpm - 55) / 55))
            : 0.35;
        polyvagalHarmonicAudio.update({
          paraNorm,
          sympNorm,
          ready: q.canAdvanceEngine && res.snapshot.smoothBpm > 0,
          breathVol: linkedPacerRef.current?.volume01 ?? null
        });
      }

      setSnap(res.snapshot);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPowered, isHidden, flashNotice, handleSelectThresholdMode]);

  // Sync smooth breath envelope into native audio when linked pacer is active (4 Hz, paused when hidden)
  useEffect(() => {
    if (!audioActive || !linkedPacer || isHidden || !isPowered) return;
    const idTimer = window.setInterval(() => {
      const lp = linkedPacerRef.current;
      if (!lp || !polyvagalHarmonicAudio.isActive()) return;
      const e = engineRef.current;
      const biv = inputRef.current.bivariateAutonomic;
      const paraNorm = biv?.ready
        ? biv.parasympatheticAxis / 100
        : e.smoothRmssd > 0
          ? Math.max(0, Math.min(1, (Math.log(e.smoothRmssd) - Math.log(12)) / (Math.log(90) - Math.log(12))))
          : 0.45;
      const sympNorm = biv?.ready
        ? biv.sympatheticAxis / 100
        : e.smoothBpm > 0
          ? Math.max(0, Math.min(1, (e.smoothBpm - 55) / 55))
          : 0.35;
      polyvagalHarmonicAudio.update({
        paraNorm,
        sympNorm,
        ready: e.smoothBpm > 0,
        breathVol: lp.volume01
      });
    }, 250);
    return () => window.clearInterval(idTimer);
  }, [audioActive, Boolean(linkedPacer), isHidden, isPowered]);

  // ---- Quality State ----
  const quality = useMemo(
    () =>
      evaluatePolyvagalQuality({
        bpm,
        rmssd: activeRmssd,
        bivariateReady: Boolean(bivariateAutonomic?.ready),
        rrLength: rrIntervals?.length,
        epochRejected,
        artifactRate,
        isConnected,
        isSimulating,
        isFrozen,
        elapsedSinceFreshMs,
        warmupSecs: snap.warmupSecs
      }),
    [
      bpm,
      activeRmssd,
      bivariateAutonomic?.ready,
      rrIntervals?.length,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      isFrozen,
      elapsedSinceFreshMs,
      snap.warmupSecs
    ]
  );

  // ---- Actions ----
  const startCapture = () => {
    if (isSimulating) {
      flashNotice(
        isIntuitive
          ? 'Demo mode is running — connect your real heart strap to learn your personal normal.'
          : 'Simulation active — personal baseline capture is disabled to protect resting norms.',
        'amber'
      );
      return;
    }
    if (isConnected === false) {
      flashNotice(
        isIntuitive
          ? 'Connect your heart sensor first to save your personal normal.'
          : 'Hardware disconnected — connect Polar H10 to capture and persist a resting baseline.',
        'amber'
      );
      return;
    }
    if (quality.signalNoisy) {
      flashNotice(
        isIntuitive
          ? 'Signal is noisy right now — wait for steady beats before learning your normal.'
          : 'SQI gate active (>20% artifacts) — baseline capture paused until clean NN returns.',
        'amber'
      );
      return;
    }
    if (!quality.hasRawSignal || quality.isStale) {
      flashNotice(
        isIntuitive
          ? 'Waiting for a fresh heartbeat signal before starting.'
          : 'No fresh heartbeat telemetry available for baseline capture.',
        'amber'
      );
      return;
    }
    setStatusNotice(null);
    engineRef.current.capture = { bpm: [], lnRmssd: [] };
    setSnap(s => ({ ...s, captureProgress: 0, captureSamples: 0 }));
  };

  const cancelCapture = () => {
    engineRef.current.capture = null;
    setSnap(s => ({ ...s, captureProgress: null, captureSamples: 0 }));
  };

  const clearBaseline = () => {
    clearPersonalBaseline(getBrowserStorage());
    setBaseline(null);
    handleSelectThresholdMode('POPULATION');
  };

  const handleToggleFreeze = useCallback(() => {
    setIsFrozen(prev => {
      if (prev && bpm > 0 && activeRmssd > 0) {
        lastFreshAtRef.current = Date.now();
        setElapsedSinceFreshMs(0);
      }
      return !prev;
    });
  }, [bpm, activeRmssd]);

  const resetSession = () => {
    const e = engineRef.current;
    e.tis = emptyClassicTis();
    e.recoveries = [];
    e.excursionStart = null;
    e.bivTis = emptyBerntsonTis();
    e.bivRecoveries = [];
    e.bivExcursionStart = null;
    e.timeline = [];
    e.timelineSeq += 1;
    resetVisualCaches();
    setSnap(s => ({
      ...s,
      tis: emptyClassicTis(),
      recoveries: [],
      inExcursionSecs: null,
      bivTis: emptyBerntsonTis(),
      bivRecoveries: [],
      bivInExcursionSecs: null,
      timelineLen: 0,
      timelineSeq: e.timelineSeq
    }));
  };

  // ---- Precompute Smoothed Timeline Cache OUTSIDE 60 fps Draw Loop ----
  useEffect(() => {
    const tl = engineRef.current.timeline;
    const n = tl.length;
    if (n < 2) {
      timelineCacheRef.current = {
        version: snap.timelineSeq,
        viewMode,
        n: 0,
        xs: new Float32Array(0),
        yPrimary: new Float32Array(0),
        ySecondary: new Float32Array(0),
        yPPlot: new Float32Array(0),
        ySPlot: new Float32Array(0),
        states: [],
        timesMs: new Float64Array(0),
        rawPrimary: new Float32Array(0),
        rawSecondary: new Float32Array(0)
      };
      return;
    }

    const rawP = new Float32Array(n);
    const rawS = new Float32Array(n);
    const normP = new Float64Array(n);
    const normS = new Float64Array(n);
    const times = new Float64Array(n);
    const states: string[] = new Array(n);

    for (let i = 0; i < n; i++) {
      const pt = tl[i];
      times[i] = pt.tMs;
      if (viewMode === 'BERNTSON') {
        const para = pt.para ?? 50;
        const symp = pt.symp ?? 50;
        rawP[i] = para;
        rawS[i] = symp;
        normP[i] = Math.max(0, Math.min(1, para / 100));
        normS[i] = Math.max(0, Math.min(1, symp / 100));
        states[i] = pt.bivState;
      } else {
        rawP[i] = pt.rmssd;
        rawS[i] = pt.bpm;
        // Map log RMSSD and linear HR onto 0..1 vertical scale (1 = high)
        normP[i] = 1 - normRmssdY(pt.rmssd);
        normS[i] = normHrX(pt.bpm);
        states[i] = pt.classicState;
      }
    }

    const smoothP = smoothGaussian1D(normP, 1.3);
    const smoothS = smoothGaussian1D(normS, 1.3);
    const yP = new Float32Array(n);
    const yS = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      yP[i] = Math.max(0.02, Math.min(0.98, smoothP[i]));
      yS[i] = Math.max(0.02, Math.min(0.98, smoothS[i]));
    }

    timelineCacheRef.current = {
      version: snap.timelineSeq,
      viewMode,
      n,
      xs: new Float32Array(n),
      yPrimary: yP,
      ySecondary: yS,
      yPPlot: new Float32Array(n),
      ySPlot: new Float32Array(n),
      states,
      timesMs: times,
      rawPrimary: rawP,
      rawSecondary: rawS
    };
  }, [snap.timelineSeq, viewMode]);

  // ---- Canvas Palette & Interactive Hover Refs ----
  const canvasPal = useMemo(
    () =>
      isDarkMode
        ? {
            frame: 'rgba(148, 163, 184, 0.24)',
            divider: 'rgba(148, 163, 184, 0.28)',
            diag: 'rgba(148, 163, 184, 0.14)',
            zoneMuted: 'rgba(203, 213, 225, 0.62)',
            tick: '#94a3b8',
            axisLabel: '#94a3b8',
            homeStroke: 'rgba(226, 232, 240, 0.48)',
            homeFill: 'rgba(226, 232, 240, 0.05)',
            homeText: '#cbd5e1',
            puckRing: '#ffffff',
            waitText: '#94a3b8',
            probeBg: 'rgba(15, 23, 42, 0.94)',
            probeBorder: 'rgba(148, 163, 184, 0.38)',
            probeText: '#f1f5f9',
            probeSub: '#94a3b8',
            crosshair: 'rgba(226, 232, 240, 0.42)',
            quadFillActive: '24',
            quadFillIdle: '10',
            sqiAmber: '#fbbf24'
          }
        : {
            frame: 'rgba(15, 23, 42, 0.20)',
            divider: 'rgba(15, 23, 42, 0.24)',
            diag: 'rgba(15, 23, 42, 0.10)',
            zoneMuted: 'rgba(30, 41, 59, 0.68)',
            tick: '#475569',
            axisLabel: '#334155',
            homeStroke: 'rgba(15, 23, 42, 0.45)',
            homeFill: 'rgba(15, 23, 42, 0.05)',
            homeText: '#1e293b',
            puckRing: '#0f172a',
            waitText: '#64748b',
            probeBg: 'rgba(255, 255, 255, 0.96)',
            probeBorder: 'rgba(15, 23, 42, 0.22)',
            probeText: '#0f172a',
            probeSub: '#475569',
            crosshair: 'rgba(15, 23, 42, 0.35)',
            quadFillActive: '26',
            quadFillIdle: '12',
            sqiAmber: '#d97706'
          },
    [isDarkMode]
  );

  const compassHoverRef = useRef<{ x: number; y: number } | null>(null);
  const timelineHoverRef = useRef<{ x: number } | null>(null);

  const liveRef = useRef({
    snap,
    thresholds,
    baseline,
    isDarkMode,
    lens,
    classicText,
    berntsonText,
    sympSourceLabels,
    classicColors,
    berntsonColors,
    canvasPal,
    viewMode,
    bivariateAutonomic,
    quality,
    isFrozen
  });
  liveRef.current = {
    snap,
    thresholds,
    baseline,
    isDarkMode,
    lens,
    classicText,
    berntsonText,
    sympSourceLabels,
    classicColors,
    berntsonColors,
    canvasPal,
    viewMode,
    bivariateAutonomic,
    quality,
    isFrozen
  };

  // ---- 60 fps Autonomic Compass Plane Renderer ----
  const handleDrawCompass = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const {
      snap: s,
      thresholds: t,
      baseline: base,
      lens: activeLens,
      classicText: ct,
      berntsonText: bt,
      sympSourceLabels: srcLabels,
      classicColors: cColors,
      berntsonColors: bColors,
      canvasPal: pal,
      viewMode: vm,
      bivariateAutonomic: biv,
      quality: q,
      isFrozen: frozen
    } = liveRef.current;

    const pl = activeLens === 'INTUITIVE';
    const phys = physicsRef.current;
    const lp = linkedPacerRef.current;

    ctx.clearRect(0, 0, width, height);

    const padL = 42;
    const padR = 14;
    const padT = 14;
    const padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    if (plotW <= 10 || plotH <= 10) return;

    const px = (nx: number) => padL + nx * plotW;
    const py = (ny: number) => padT + ny * plotH;
    const right = padL + plotW;
    const bottom = padT + plotH;

    // Smooth linked breath ring envelope
    if (lp) {
      phys.breathGlow = glide(phys.breathGlow, lp.volume01, 7.5, dt);
    }

    const drawCornerBadge = (text: string, color: string) => {
      ctx.save();
      ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(text).width + 12;
      const bx = right - tw - 6;
      const by = padT + 6;
      ctx.fillStyle = pal.probeBg;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.fillRect(bx, by, tw, 17);
      ctx.strokeRect(bx, by, tw, 17);
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.fillText(text, bx + 6, by + 11.5);
      ctx.restore();
    };

    const drawPuck = (
      cx: number,
      cy: number,
      color: string,
      pendingRatio: number,
      pendingColor: string | null,
      dimmed: boolean
    ) => {
      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.58;

      // Subtle linked Breath Pacer halo (zero internal pacer — mirrors central pacer only)
      if (lp && !frozen && !dimmed) {
        const breathR = 11 + phys.breathGlow * 10;
        ctx.beginPath();
        ctx.arc(cx, cy, breathR, 0, Math.PI * 2);
        ctx.strokeStyle = lp.isExhale ? '#2dd4bf' : '#38bdf8';
        ctx.globalAlpha = 0.34;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Soft breathing glow halo
      const haloR = 10 + (frozen ? 0 : 1.5 * Math.sin(elapsed * 2.6));
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fillStyle = `${color}30`;
      ctx.fill();

      // 8 s Dwell-Hysteresis progress arc when drifting into a new zone
      if (pendingRatio > 0.02 && pendingColor) {
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          13,
          -Math.PI / 2,
          -Math.PI / 2 + Math.min(1, pendingRatio) * Math.PI * 2
        );
        ctx.strokeStyle = pendingColor;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // SQI noise dashed warning ring
      if (q.signalNoisy) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, 14, 0, Math.PI * 2);
        ctx.strokeStyle = pal.sqiAmber;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // Core puck
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = pal.puckRing;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    };

    if (vm === 'BERNTSON') {
      const ready = Boolean(q.berntsonReady && biv?.ready);
      const midX = px(0.5);
      const midY = py(0.5);
      const activeQ: BerntsonQuadrant =
        s.bivState !== 'CALIBRATING'
          ? s.bivState
          : ready && biv
            ? biv.quadrant
            : 'CALIBRATING';

      const drawBQuad = (
        x: number,
        y: number,
        w: number,
        h: number,
        quad: BerntsonQuadrant,
        alignRight: boolean,
        top: boolean
      ) => {
        const active = activeQ === quad;
        const qColor = bColors[quad];
        ctx.fillStyle = `${qColor}${active ? pal.quadFillActive : pal.quadFillIdle}`;
        ctx.fillRect(x, y, w, h);
        if (w < 54 || h < 18) return;
        const maxLabelW = Math.max(20, w - 14);
        ctx.fillStyle = active ? qColor : pal.zoneMuted;
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = alignRight ? 'right' : 'left';
        const txt = (w < 135 ? bt[quad].shortLabel : bt[quad].label).toUpperCase();
        ctx.fillText(
          txt,
          alignRight ? x + w - 7 : x + 7,
          top ? y + 14 : y + h - 7,
          maxLabelW
        );
      };

      drawBQuad(padL, padT, midX - padL, midY - padT, 'RECIPROCAL_VAGAL', false, true);
      drawBQuad(midX, padT, right - midX, midY - padT, 'COACTIVATION', true, true);
      drawBQuad(padL, midY, midX - padL, bottom - midY, 'COINHIBITION', false, false);
      drawBQuad(midX, midY, right - midX, bottom - midY, 'RECIPROCAL_SYMPATHETIC', true, false);

      // Diagonal reciprocal & coactivity axes
      ctx.save();
      ctx.strokeStyle = pal.diag;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(right, bottom);
      ctx.moveTo(padL, bottom);
      ctx.lineTo(right, padT);
      ctx.stroke();
      ctx.restore();

      // Frame & orthogonal 50/50 dividers
      ctx.strokeStyle = pal.frame;
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, padT, plotW, plotH);
      ctx.save();
      ctx.strokeStyle = pal.divider;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(midX, padT);
      ctx.lineTo(midX, bottom);
      ctx.moveTo(padL, midY);
      ctx.lineTo(right, midY);
      ctx.stroke();
      ctx.restore();

      // Numeric ticks
      ctx.fillStyle = pal.tick;
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      [0, 25, 50, 75, 100].forEach(v => ctx.fillText(String(v), px(v / 100), bottom + 11));
      ctx.textAlign = 'right';
      [0, 25, 50, 75, 100].forEach(v => ctx.fillText(String(v), padL - 5, py(1 - v / 100) + 3));

      if (ready && biv) {
        const tx = normBerntsonX(biv.sympatheticAxis);
        const ty = normBerntsonY(biv.parasympatheticAxis);
        if (!phys.bInit) {
          phys.bx = tx;
          phys.by = ty;
          phys.bInit = true;
        }
        if (!frozen && !q.signalNoisy && !q.isStale) {
          phys.bx = glide(phys.bx, tx, 2.2, dt);
          phys.by = glide(phys.by, ty, 2.2, dt);
          const last = phys.bTrail[phys.bTrail.length - 1];
          if (!last || Math.hypot(last.x - phys.bx, last.y - phys.by) > 0.005) {
            phys.bTrail.push({ x: phys.bx, y: phys.by });
            if (phys.bTrail.length > 100) phys.bTrail.shift();
          }
        }
        const color = bColors[activeQ];
        drawSmoothTrail(ctx, phys.bTrail, px, py, color);
        drawPuck(
          px(phys.bx),
          py(phys.by),
          color,
          s.bivPending && s.bivPending !== activeQ ? s.bivPendingSecs / POLYVAGAL_DWELL_SECONDS : 0,
          s.bivPending ? bColors[s.bivPending] : null,
          q.signalNoisy || q.isStale
        );
      } else {
        phys.bInit = false;
        ctx.fillStyle = pal.waitText;
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        const waitMsg = q.isDisconnected
          ? pl
            ? 'Connect a heart sensor to map your stress and calm balance'
            : 'Sensor disconnected — connect Polar H10 or start Simulator'
          : q.hasRawSignal
            ? pl
              ? 'Learning your stress and calm balance…'
              : 'Collecting beats (>=24 NN) for Berntson 2D Plane…'
            : pl
              ? 'Waiting for your heartbeat…'
              : 'Waiting for HR + HRV telemetry…';
        ctx.fillText(waitMsg, padL + plotW / 2, padT + plotH / 2, plotW - 24);
      }

      if (frozen) drawCornerBadge('FROZEN', pal.sqiAmber);
      else if (q.signalNoisy) drawCornerBadge('SQI PAUSED', pal.sqiAmber);
      else if (q.isStale) drawCornerBadge('STALE', pal.tick);

      // Axis labels (Dual-Lens)
      const srcLabel = biv ? srcLabels[biv.sympatheticSource] : srcLabels.PULSE_INTERVAL;
      ctx.fillStyle = pal.axisLabel;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        pl
          ? `Stress / Energy Drive (${srcLabel}) ->`
          : `Sympathetic Axis (${srcLabel}) ->`,
        padL + plotW / 2,
        height - 5,
        plotW
      );
      ctx.save();
      ctx.translate(11, padT + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(
        pl
          ? 'Calming Brake Strength ->'
          : 'Parasympathetic (V_index) ->',
        0,
        0,
        plotH
      );
      ctx.restore();

      // Interactive Hover Crosshair Probe
      const hover = compassHoverRef.current;
      if (hover && hover.x >= padL && hover.x <= right && hover.y >= padT && hover.y <= bottom) {
        const nx = (hover.x - padL) / plotW;
        const ny = (hover.y - padT) / plotH;
        const inv = invertBerntsonPlot(nx, ny);

        ctx.save();
        ctx.strokeStyle = pal.crosshair;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hover.x, padT);
        ctx.lineTo(hover.x, bottom);
        ctx.moveTo(padL, hover.y);
        ctx.lineTo(right, hover.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const l1 = pl
          ? `Energy ${Math.round(inv.sympathetic)} · Calm ${Math.round(inv.parasympathetic)}`
          : `Symp ${Math.round(inv.sympathetic)} · Para ${Math.round(inv.parasympathetic)}`;
        const l2 = bt[inv.quadrant].label;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const boxW = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width) + 14;
        const boxH = 30;
        const box = clampBox(hover.x + 10, hover.y - boxH - 8, boxW, boxH, width, height);
        ctx.fillStyle = pal.probeBg;
        ctx.strokeStyle = pal.probeBorder;
        ctx.fillRect(box.x, box.y, boxW, boxH);
        ctx.strokeRect(box.x, box.y, boxW, boxH);
        ctx.textAlign = 'left';
        ctx.fillStyle = pal.probeText;
        ctx.fillText(l1, box.x + 7, box.y + 12);
        ctx.fillStyle = bColors[inv.quadrant];
        ctx.fillText(l2, box.x + 7, box.y + 24);
        ctx.restore();
      }
      ctx.textAlign = 'left';
      return;
    }

    // ---- CLASSIC HR x RMSSD VIEW ----
    const hasSignal = q.hasRawSignal && s.smoothBpm > 0;
    if (hasSignal) {
      const tx = normHrX(s.smoothBpm);
      const ty = normRmssdY(s.smoothRmssd);
      if (!phys.init) {
        phys.x = tx;
        phys.y = ty;
        phys.init = true;
      }
      if (!frozen && !q.signalNoisy && !q.isStale) {
        phys.x = glide(phys.x, tx, 1.8, dt);
        phys.y = glide(phys.y, ty, 1.8, dt);
        if (!q.isWarmingUpClassic) {
          const last = phys.trail[phys.trail.length - 1];
          if (!last || Math.hypot(last.x - phys.x, last.y - phys.y) > 0.005) {
            phys.trail.push({ x: phys.x, y: phys.y });
            if (phys.trail.length > 100) phys.trail.shift();
          }
        }
      }
    } else {
      phys.init = false;
    }

    const midX = px(normHrX(t.hrSplit));
    const midY = py(normRmssdY(t.rmssdSplit));

    const drawQuad = (
      x: number,
      y: number,
      w: number,
      h: number,
      st: AutonomicState,
      alignRight: boolean,
      top: boolean
    ) => {
      const active = s.state === st;
      const col = cColors[st];
      ctx.fillStyle = `${col}${active ? pal.quadFillActive : pal.quadFillIdle}`;
      ctx.fillRect(x, y, w, h);
      if (w < 54 || h < 18) return;
      const maxLabelW = Math.max(20, w - 14);
      ctx.fillStyle = active ? col : pal.zoneMuted;
      ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = alignRight ? 'right' : 'left';
      const txt = (w < 135 ? ct[st].shortLabel : ct[st].label).toUpperCase();
      ctx.fillText(
        txt,
        alignRight ? x + w - 7 : x + 7,
        top ? y + 14 : y + h - 7,
        maxLabelW
      );
    };

    drawQuad(padL, padT, midX - padL, midY - padT, 'VENTRAL', false, true);
    drawQuad(midX, padT, right - midX, midY - padT, 'PLAY', true, true);
    drawQuad(padL, midY, midX - padL, bottom - midY, 'DORSAL', false, false);
    drawQuad(midX, midY, right - midX, bottom - midY, 'SYMPATHETIC', true, false);

    // Frame + dividers
    ctx.strokeStyle = pal.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    ctx.save();
    ctx.strokeStyle = pal.divider;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(midX, padT);
    ctx.lineTo(midX, bottom);
    ctx.moveTo(padL, midY);
    ctx.lineTo(right, midY);
    ctx.stroke();
    ctx.restore();

    // Axis ticks
    ctx.fillStyle = pal.tick;
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    [60, 80, 100, 120].forEach(hr => ctx.fillText(String(hr), px(normHrX(hr)), bottom + 11));
    ctx.textAlign = 'right';
    [10, 20, 40, 80].forEach(rv => ctx.fillText(String(rv), padL - 5, py(normRmssdY(rv)) + 3));

    // Personal "HOME" ellipse (+/-1 sigma) with non-clipping label
    if (base) {
      const cx = px(normHrX(base.bpm));
      const cy = py(normRmssdY(base.rmssd));
      const sdHr = Math.max(3, base.bpmSd);
      const sdRvLn =
        typeof base.lnRmssdSd === 'number' && base.lnRmssdSd > 0
          ? Math.max(0.1, base.lnRmssdSd)
          : Math.max(0.1, base.rmssdSd / Math.max(1, base.rmssd));
      const rx = Math.max(4, Math.abs(px(normHrX(base.bpm + sdHr)) - px(normHrX(base.bpm - sdHr))) / 2);
      const ry = Math.max(
        4,
        Math.abs(
          py(normRmssdY(base.rmssd * Math.exp(sdRvLn))) -
            py(normRmssdY(base.rmssd * Math.exp(-sdRvLn)))
        ) / 2
      );
      ctx.save();
      ctx.strokeStyle = pal.homeStroke;
      ctx.fillStyle = pal.homeFill;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = pal.homeText;
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      const homeLabel = pl ? 'YOUR NORMAL' : 'HOME';
      const labelW = ctx.measureText(homeLabel).width;
      const placeLeft = cx + rx + 4 + labelW > right - 4;
      ctx.textAlign = placeLeft ? 'right' : 'left';
      const ly = Math.max(padT + 10, Math.min(bottom - 4, cy + 3));
      ctx.fillText(homeLabel, placeLeft ? cx - rx - 4 : cx + rx + 4, ly);
      ctx.restore();
    }

    const color = cColors[s.state];
    drawSmoothTrail(ctx, phys.trail, px, py, color);

    if (hasSignal) {
      drawPuck(
        px(phys.x),
        py(phys.y),
        color,
        s.pending && s.pending !== s.state ? s.pendingSecs / POLYVAGAL_DWELL_SECONDS : 0,
        s.pending ? cColors[s.pending] : null,
        q.signalNoisy || q.isStale || q.isWarmingUpClassic
      );
      if (q.isWarmingUpClassic) {
        drawCornerBadge(
          pl
            ? `SETTLING ${q.classicWarmupLeftSec}s`
            : `WARMUP ${Math.floor(s.warmupSecs)}/${POLYVAGAL_WARMUP_SECONDS}s`,
          pal.tick
        );
      }
    } else {
      ctx.fillStyle = pal.waitText;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        q.isDisconnected
          ? pl
            ? 'Connect a heart sensor to see your compass'
            : 'Sensor disconnected — awaiting live telemetry'
          : pl
            ? 'Waiting for your heartbeat…'
            : 'Waiting for HR + HRV…',
        padL + plotW / 2,
        padT + plotH / 2,
        plotW - 24
      );
    }

    if (frozen) drawCornerBadge('FROZEN', pal.sqiAmber);
    else if (q.signalNoisy) drawCornerBadge('SQI PAUSED', pal.sqiAmber);
    else if (q.isStale) drawCornerBadge('STALE', pal.tick);

    // Axis labels
    ctx.fillStyle = pal.axisLabel;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      pl
        ? 'Faster heart ->'
        : 'Heart rate (BPM) ->',
      padL + plotW / 2,
      height - 5,
      plotW
    );
    ctx.save();
    ctx.translate(11, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(
      pl
        ? 'More calm reserve ->'
        : 'RMSSD (ms, log) ->',
      0,
      0,
      plotH
    );
    ctx.restore();

    // Interactive Hover Crosshair Probe
    const hover = compassHoverRef.current;
    if (hover && hover.x >= padL && hover.x <= right && hover.y >= padT && hover.y <= bottom) {
      const nx = (hover.x - padL) / plotW;
      const ny = (hover.y - padT) / plotH;
      const inv = invertClassicPlot(nx, ny, t);

      ctx.save();
      ctx.strokeStyle = pal.crosshair;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(hover.x, padT);
      ctx.lineTo(hover.x, bottom);
      ctx.moveTo(padL, hover.y);
      ctx.lineTo(right, hover.y);
      ctx.stroke();
      ctx.setLineDash([]);

      const l1 = `${Math.round(inv.bpm)} ${pl ? 'beats/min' : 'BPM'} · ${Math.round(inv.rmssd)} ms`;
      const l2 = ct[inv.state].label;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const boxW = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width) + 14;
      const boxH = 30;
      const box = clampBox(hover.x + 10, hover.y - boxH - 8, boxW, boxH, width, height);
      ctx.fillStyle = pal.probeBg;
      ctx.strokeStyle = pal.probeBorder;
      ctx.fillRect(box.x, box.y, boxW, boxH);
      ctx.strokeRect(box.x, box.y, boxW, boxH);
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.probeText;
      ctx.fillText(l1, box.x + 7, box.y + 12);
      ctx.fillStyle = cColors[inv.state];
      ctx.fillText(l2, box.x + 7, box.y + 24);
      ctx.restore();
    }
    ctx.textAlign = 'left';
  }, []);

  // ---- 60 fps Compact Balance Trajectory Strip (Gaussian-smoothed monotone splines) ----
  const handleDrawTimeline = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const {
      canvasPal: pal,
      classicColors: cColors,
      berntsonColors: bColors,
      viewMode: vm,
      lens: activeLens
    } = liveRef.current;
    const pl = activeLens === 'INTUITIVE';
    const cache = timelineCacheRef.current;

    ctx.clearRect(0, 0, width, height);

    const padL = 8;
    const padR = 8;
    const padT = 17;
    const padB = 6;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    if (plotW <= 10 || plotH <= 10) return;

    const n = cache.n;
    if (n < 2) {
      ctx.fillStyle = pal.waitText;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        pl
          ? 'Your calm vs energy timeline appears as beats settle…'
          : 'Autonomic branch trajectory (last 3 min) populates once clean beats settle…',
        width / 2,
        height / 2 + 3,
        width - 16
      );
      ctx.textAlign = 'left';
      return;
    }

    const xs = cache.xs;
    const yP = cache.yPPlot;
    const yS = cache.ySPlot;
    for (let i = 0; i < n; i++) {
      xs[i] = padL + (i / (n - 1)) * plotW;
      yP[i] = padT + (1 - cache.yPrimary[i]) * plotH;
      yS[i] = padT + (1 - cache.ySecondary[i]) * plotH;
    }

    // Subtle state background bands
    const bandW = plotW / Math.max(1, n - 1);
    for (let i = 0; i < n; i++) {
      const stKey = cache.states[i];
      const stCol =
        vm === 'BERNTSON'
          ? bColors[stKey as BerntsonQuadrant] ?? bColors.CALIBRATING
          : cColors[stKey as AutonomicState] ?? cColors.CALIBRATING;
      ctx.fillStyle = `${stCol}14`;
      ctx.fillRect(xs[i], padT, Math.ceil(bandW) + 1, plotH);
    }

    // Midline guide
    ctx.save();
    ctx.strokeStyle = pal.diag;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH * 0.5);
    ctx.lineTo(padL + plotW, padT + plotH * 0.5);
    ctx.stroke();
    ctx.restore();

    const colPrimary = vm === 'BERNTSON' ? bColors.RECIPROCAL_VAGAL : cColors.VENTRAL;
    const colSecondary = vm === 'BERNTSON' ? bColors.RECIPROCAL_SYMPATHETIC : cColors.SYMPATHETIC;

    // Secondary spline (Sympathetic or HR)
    ctx.save();
    ctx.strokeStyle = colSecondary;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, yS, n);
    ctx.stroke();

    // Primary spline (Parasympathetic or RMSSD)
    ctx.strokeStyle = colPrimary;
    ctx.lineWidth = 1.85;
    ctx.globalAlpha = 0.96;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, yP, n);
    ctx.stroke();
    ctx.restore();

    // Hover probe inspection
    let inspectIdx = n - 1;
    let ageLabel = '';
    const hover = timelineHoverRef.current;
    if (hover && hover.x >= padL && hover.x <= padL + plotW) {
      const frac = Math.max(0, Math.min(1, (hover.x - padL) / plotW));
      inspectIdx = Math.round(frac * (n - 1));
      const secAgo = Math.max(
        0,
        Math.round((cache.timesMs[n - 1] - cache.timesMs[inspectIdx]) / 1000)
      );
      ageLabel = secAgo > 0 ? ` (-${secAgo}s)` : ' (now)';

      ctx.save();
      ctx.strokeStyle = pal.crosshair;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(xs[inspectIdx], padT);
      ctx.lineTo(xs[inspectIdx], padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = colPrimary;
      ctx.beginPath();
      ctx.arc(xs[inspectIdx], yP[inspectIdx], 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colSecondary;
      ctx.beginPath();
      ctx.arc(xs[inspectIdx], yS[inspectIdx], 2.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Header readout strictly above plotT (zero overlap with curves)
    const pVal = cache.rawPrimary[inspectIdx];
    const sVal = cache.rawSecondary[inspectIdx];
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = colPrimary;
    ctx.fillText(
      vm === 'BERNTSON'
        ? `${pl ? 'Calm' : 'Para'} ${Math.round(pVal)}${ageLabel}`
        : `${pl ? 'Reserve' : 'RMSSD'} ${Math.round(pVal)} ms${ageLabel}`,
      padL,
      11
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = colSecondary;
    ctx.fillText(
      vm === 'BERNTSON'
        ? `${pl ? 'Energy' : 'Symp'} ${Math.round(sVal)}`
        : `${pl ? 'Heart' : 'HR'} ${Math.round(sVal)} ${pl ? 'bpm' : 'BPM'}`,
      width - padR,
      11
    );
    ctx.textAlign = 'left';
  }, []);

  const handleCompassPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    compassHoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const handleCompassPointerLeave = () => {
    compassHoverRef.current = null;
  };
  const handleTimelinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    timelineHoverRef.current = { x: e.clientX - r.left };
  };
  const handleTimelinePointerLeave = () => {
    timelineHoverRef.current = null;
  };

  // ---- Derived Display Values & Provenance ----
  const st = snap.state;
  const classicMeta = classicText[st];
  const bivQ: BerntsonQuadrant =
    snap.bivState !== 'CALIBRATING'
      ? snap.bivState
      : quality.berntsonReady && bivariateAutonomic
        ? bivariateAutonomic.quadrant
        : 'CALIBRATING';
  const bivMeta = berntsonText[bivQ];

  const isPulseIntervalProxy =
    !bivariateAutonomic || bivariateAutonomic.sympatheticSource === 'PULSE_INTERVAL';
  const isLowConfBivState =
    viewMode === 'BERNTSON' &&
    isPulseIntervalProxy &&
    (bivQ === 'COACTIVATION' || bivQ === 'COINHIBITION');

  const classicTisTotal = ACTIVE_CLASSIC_STATES.reduce((a, k) => a + snap.tis[k], 0);
  const bivTisTotal = ACTIVE_BERNTSON_QUADRANTS.reduce((a, k) => a + snap.bivTis[k], 0);
  const tisTotal = viewMode === 'BERNTSON' ? bivTisTotal : classicTisTotal;
  const calmPct =
    viewMode === 'BERNTSON'
      ? bivTisTotal > 0
        ? Math.round((snap.bivTis.RECIPROCAL_VAGAL / bivTisTotal) * 100)
        : 0
      : classicTisTotal > 0
        ? Math.round((snap.tis.VENTRAL / classicTisTotal) * 100)
        : 0;

  const activeRecoveries = viewMode === 'BERNTSON' ? snap.bivRecoveries : snap.recoveries;
  const lastRecovery = activeRecoveries.length
    ? activeRecoveries[activeRecoveries.length - 1]
    : null;
  const medianRecovery = useMemo(() => computeMedian(activeRecoveries), [activeRecoveries]);

  const zHr =
    baseline && baseline.bpmSd > 0 && snap.smoothBpm > 0
      ? (snap.smoothBpm - baseline.bpm) / Math.max(1, baseline.bpmSd)
      : null;
  const zRv =
    baseline && snap.smoothRmssd > 0
      ? typeof baseline.lnRmssd === 'number' && typeof baseline.lnRmssdSd === 'number'
        ? (Math.log(snap.smoothRmssd) - baseline.lnRmssd) / Math.max(0.1, baseline.lnRmssdSd)
        : (Math.log(snap.smoothRmssd) - Math.log(baseline.rmssd)) /
          Math.max(0.1, baseline.rmssdSd / baseline.rmssd)
      : null;
  const ageNorm = expectedRmssdForAge(userAge);

  const telemetryProv = resolvePolyvagalProvenance('TELEMETRY', { isConnected, isSimulating });
  const coumelProv = resolvePolyvagalProvenance('COUMEL', { isConnected, isSimulating });
  const bivParaProv = resolvePolyvagalProvenance('BIVARIATE_PARA', { isConnected, isSimulating });
  const bivSympProv = resolvePolyvagalProvenance('BIVARIATE_SYMP', {
    isConnected,
    isSimulating,
    sympatheticSource: bivariateAutonomic?.sympatheticSource
  });
  const stateModelProv = resolvePolyvagalProvenance('STATE_MODEL', { isConnected, isSimulating });

  // Unified Breath Pacer Protocol Recommendation
  const breathProtocol = useMemo(
    () => recommendPolyvagalBreathProtocol(viewMode, st, bivQ),
    [viewMode, st, bivQ]
  );
  const canStartLinkedPacer = Boolean(
    onSetPacerRate || bridgeSnap?.onSetRateBpm || onOpenBreathPacer || onJumpToModule
  );
  const handleStartRecommendedPace = () => {
    if (onSetPacerRate) {
      onSetPacerRate(breathProtocol.rateBpm, true, breathProtocol.inhaleFrac);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(breathProtocol.rateBpm, true, breathProtocol.inhaleFrac);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    } else {
      onJumpToModule?.('pacer');
    }
  };
  const handleStopLinkedPacer = () => {
    if (onStopPacer) onStopPacer();
    else if (bridgeSnap?.isRunning && bridgeSnap.onToggleRun) bridgeSnap.onToggleRun();
  };
  const handleOpenBreathStudio = () => {
    if (onOpenBreathPacer) onOpenBreathPacer();
    else onJumpToModule?.('pacer');
  };

  // Primary status label, accent & description
  const primaryLabel =
    viewMode === 'BERNTSON'
      ? `${bivMeta.label}${isLowConfBivState ? (isIntuitive ? ' (Estimate)' : ' (Proxy)') : ''}`
      : classicMeta.label;
  const primaryAccent =
    quality.signalNoisy
      ? canvasPal.sqiAmber
      : viewMode === 'BERNTSON'
        ? berntsonColors[bivQ]
        : classicColors[st];
  const primaryDesc =
    viewMode === 'BERNTSON'
      ? isLowConfBivState
        ? isIntuitive
          ? `${bivMeta.description} Based on beat timing alone — pair chest motion or fingertip pulse for full separation.`
          : `${bivMeta.description} Low-confidence estimate under Pulse-Interval proxy (pair ECG+SCG PEP or optical RPI for orthogonal resolution).`
        : bivMeta.description
      : classicMeta.description;

  const coachingCue = (() => {
    if (snap.captureProgress !== null) {
      const done = snap.captureSamples;
      return isIntuitive
        ? `Learning your normal… sit still and breathe easy (${done} of ${POLYVAGAL_CAPTURE_SECONDS} seconds).`
        : `Capturing resting ln(RMSSD) baseline… sit still and breathe normally (${done}/${POLYVAGAL_CAPTURE_SECONDS}s).`;
    }
    if (quality.signalNoisy) {
      return isIntuitive
        ? 'Noisy heartbeat signal — sit still and check strap contact while zone tracking pauses.'
        : 'SQI protection active (>20% artifacts or epoch rejected) — dwell transitions, time-in-state, and baseline capture paused.';
    }
    if (quality.isStale) {
      return isIntuitive
        ? 'Heartbeat feed paused — holding last compass position until fresh beats arrive.'
        : 'Telemetry stale (>8 s without fresh beats) — holding last autonomic state.';
    }
    if (viewMode === 'BERNTSON') {
      const excSuffix =
        bivQ !== 'CALIBRATING' && snap.bivInExcursionSecs !== null
          ? ` (${fmtDuration(snap.bivInExcursionSecs)} away from ${berntsonText.RECIPROCAL_VAGAL.label})`
          : '';
      const proxyCaveat = isLowConfBivState
        ? isIntuitive
          ? ' [Beat-timing estimate only]'
          : ' [Pulse-Interval proxy: pair PEP/RPI to confirm orthogonal coactivation/coinhibition]'
        : '';
      return `${bivMeta.cue}${excSuffix}${proxyCaveat}`;
    }
    if (quality.isWarmingUpClassic) {
      return isIntuitive
        ? `Settling your compass (${quality.classicWarmupLeftSec}s left)… breathe normally.`
        : `Stabilizing 6 s EMA HR and RMSSD (${Math.floor(snap.warmupSecs)}/${POLYVAGAL_WARMUP_SECONDS}s) before zone logging.`;
    }
    return st !== 'CALIBRATING' && snap.inExcursionSecs !== null
      ? `${classicMeta.cue} (${fmtDuration(snap.inExcursionSecs)} away from ${classicText.VENTRAL.label})`
      : classicMeta.cue;
  })();

  const headerValue = quality.signalNoisy
    ? 'SQI'
    : quality.isStale
      ? 'Stale'
      : viewMode === 'CLASSIC' && quality.isWarmingUpClassic
        ? `${quality.classicWarmupPct}% cal`
        : primaryLabel;

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const muted = isDarkMode ? 'text-slate-500' : 'text-slate-500';
  const btn = `h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'bg-slate-900/80 border-slate-700 text-slate-200 hover:border-teal-500/60'
      : 'bg-white border-slate-300 text-slate-800 hover:border-teal-500/60'
  }`;

  const showWarmupStrip =
    quality.hasRawSignal &&
    !quality.signalNoisy &&
    !quality.isStale &&
    ((viewMode === 'CLASSIC' && quality.isWarmingUpClassic) ||
      (viewMode === 'BERNTSON' && !quality.berntsonReady));

  const showBreathBar =
    canStartLinkedPacer &&
    (Boolean(linkedPacer) ||
      (breathProtocol.shouldNudge && quality.hasRawSignal && !quality.signalNoisy));

  const subtitleText = (() => {
    const modeTag = isSimulating ? (isIntuitive ? ' · Demo' : ' · Simulator Model') : '';
    const frozenTag = isFrozen ? (isIntuitive ? ' · Paused' : ' · Frozen') : '';
    if (viewMode === 'BERNTSON') {
      const src = bivariateAutonomic
        ? sympSourceLabels[bivariateAutonomic.sympatheticSource]
        : sympSourceLabels.PULSE_INTERVAL;
      if (isIntuitive) return `Stress vs calm balance (${src}) · ${primaryLabel}${modeTag}${frozenTag}`;
      return `Berntson 2D Plane (${src}) · ${primaryLabel}${modeTag}${frozenTag}`;
    }
    if (isIntuitive) return `Where your body sits between calm and revved up · ${classicMeta.label}${modeTag}${frozenTag}`;
    return `HR x RMSSD State Space · ${classicMeta.label}${modeTag}${frozenTag}`;
  })();

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Stress & Calm Compass',
        empirical: 'Autonomic Space & Berntson Plane'
      }}
      subtitle={subtitleText}
      icon={<Compass className="w-4 h-4 text-teal-400" />}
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
      headerContent={<HeaderStatusReadout value={headerValue} accentColor={primaryAccent} />}
      coachingPrefix={{
        intuitive: 'Right now',
        empirical: 'Autonomic State'
      }}
      coachingAccentColor={primaryAccent}
      coachingCue={coachingCue}
      haloAccentHex={primaryAccent}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => polyvagalHarmonicAudio.stop(),
        onPreempt: () => polyvagalHarmonicAudio.stop(),
        profileLabel: isIntuitive
          ? 'Calm Grounding Tone (136.1 Hz)'
          : 'Ventral Vagal Harmonic Triad (136.1 Hz)',
        tuningSummary:
          quality.hasRawSignal && !quality.signalNoisy
            ? `${primaryLabel}${linkedPacer ? ` · ${linkedPacer.rateBpm.toFixed(1)}/m` : ''}`
            : 'Standby'
      }}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Protection Banner */}
        {quality.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words min-w-0">
              {isIntuitive
                ? 'Signal noise detected — adjust your chest strap and sit still briefly. Zone tracking and baseline saving are paused.'
                : 'SQI protection gate active (>20% beat artifacts or epoch rejected) — dwell transitions, time-in-state, and baseline capture paused until clean NN returns.'}
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {quality.effectiveArtifactRate > 0
                ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts`
                : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Signal Freshness Stale Notice */}
        {quality.isStale && !quality.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            <span className="leading-snug break-words min-w-0">
              {isIntuitive
                ? 'No fresh heartbeat received for over 8 seconds — holding your last compass position.'
                : 'Telemetry stale (>8 s without fresh beats) — holding last plane coordinates and pausing session tallies.'}
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {Math.round(elapsedSinceFreshMs / 1000)}s stale
            </span>
          </div>
        )}

        {/* Top Action Strip (Zero Overlap / Zero Truncation) */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Autonomic compass plane view"
              value={viewMode}
              onChange={setViewMode}
              accent="emerald"
              isDarkMode={isDarkMode}
              options={[
                { value: 'BERNTSON', label: viewLabels.berntson },
                { value: 'CLASSIC', label: viewLabels.classic }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionToggleButton
                active={audioActive}
                onClick={handleToggleAudio}
                icon={audioActive ? <Volume2 size={11} /> : <VolumeX size={11} />}
                label={audioActive ? (isIntuitive ? 'Sound On' : 'Audio On') : isIntuitive ? 'Sound Off' : 'Audio'}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={
                  audioActive
                    ? 'Stop Polyvagal grounding tone'
                    : 'Start optional 136.1 Hz ventral grounding tone (off by default)'
                }
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              {snap.captureProgress !== null ? (
                <button type="button" onClick={cancelCapture} className={btn}>
                  {isIntuitive ? 'Cancel' : 'Cancel capture'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isPowered || !quality.canPersistBaseline}
                  onClick={startCapture}
                  className={btn}
                  title={
                    isSimulating
                      ? 'Disabled during simulation to protect your personal resting baseline'
                      : isConnected === false
                        ? 'Connect Polar H10 hardware to capture and save a personal baseline'
                        : quality.signalNoisy
                          ? 'Paused while signal artifacts exceed 20%'
                          : isIntuitive
                            ? 'Sit still for 1 minute so the compass learns your personal normal'
                            : 'Average 60 s of resting HR and ln(RMSSD) from live hardware'
                  }
                >
                  <Crosshair size={11} />
                  <span>
                    {baseline
                      ? isIntuitive
                        ? 'Relearn Normal'
                        : 'Recapture (60s)'
                      : isIntuitive
                        ? 'Learn Normal (1m)'
                        : 'Baseline (60s)'}
                  </span>
                </button>
              )}
              {baseline && (
                <button
                  type="button"
                  onClick={clearBaseline}
                  className={`h-8 sm:h-7 w-8 sm:w-7 inline-flex items-center justify-center rounded-lg border shrink-0 ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-400 hover:text-white'
                      : 'border-slate-300 text-slate-500 hover:text-slate-900'
                  }`}
                  title={isIntuitive ? 'Forget my saved normal' : 'Clear saved baseline'}
                  aria-label="Clear saved personal baseline"
                >
                  <RotateCcw size={12} />
                </button>
              )}
            </div>
          }
        />

        {/* Active State Headline & Provenance Strip */}
        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
          <div className="min-w-[min(210px,100%)] flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="text-sm font-semibold leading-snug break-words transition-colors duration-500"
                style={{ color: primaryAccent }}
              >
                {primaryLabel}
              </span>
              {isSimulating && (
                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-mono uppercase tracking-wider shrink-0 ${
                    isDarkMode
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-amber-400 bg-amber-50 text-amber-800'
                  }`}
                >
                  {isIntuitive ? 'Demo Data' : 'Simulator · Model'}
                </span>
              )}
              {typeof chestRespBpm === 'number' && chestRespBpm >= 3 && chestRespBpm <= 30 && (
                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-mono tabular-nums shrink-0 ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                      : 'border-slate-300 bg-slate-100 text-slate-700'
                  }`}
                >
                  {isIntuitive ? 'Breath' : 'ACC Resp'} {chestRespBpm.toFixed(1)}/m
                </span>
              )}
            </div>
            <div className={`text-xs mt-0.5 leading-snug break-words ${subtle}`}>{primaryDesc}</div>
            {viewMode === 'CLASSIC' &&
              snap.pending &&
              snap.pending !== st &&
              st !== 'CALIBRATING' && (
                <div className={`text-[10px] mt-1 font-mono tabular-nums ${muted}`}>
                  {isIntuitive ? 'Heading toward' : 'Dwell shifting toward'}{' '}
                  {classicText[snap.pending].label} · {Math.round(snap.pendingSecs)}/{POLYVAGAL_DWELL_SECONDS}s
                </div>
              )}
            {viewMode === 'BERNTSON' &&
              snap.bivPending &&
              snap.bivPending !== bivQ &&
              bivQ !== 'CALIBRATING' && (
                <div className={`text-[10px] mt-1 font-mono tabular-nums ${muted}`}>
                  {isIntuitive ? 'Heading toward' : 'Dwell shifting toward'}{' '}
                  {berntsonText[snap.bivPending].label} · {Math.round(snap.bivPendingSecs)}/{POLYVAGAL_DWELL_SECONDS}s
                </div>
              )}
            {statusNotice && (
              <div
                role="status"
                className={`text-[11px] mt-1 font-mono leading-snug break-words ${
                  statusNotice.tone === 'teal'
                    ? isDarkMode
                      ? 'text-teal-300'
                      : 'text-teal-700'
                    : isDarkMode
                      ? 'text-amber-300'
                      : 'text-amber-700'
                }`}
              >
                {statusNotice.text}
              </div>
            )}
          </div>
        </div>

        {/* Baseline Capture Progress Bar */}
        {snap.captureProgress !== null && (
          <div className="space-y-1">
            <div className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${subtle}`}>
              <span>
                {isIntuitive ? 'Learning your resting normal…' : 'Resting ln(RMSSD) baseline capture'}
              </span>
              <span>
                {snap.captureSamples} / {POLYVAGAL_CAPTURE_SECONDS}s
              </span>
            </div>
            <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-teal-400/90 transition-[width] duration-700 ease-linear"
                style={{ width: `${Math.min(100, Math.round(snap.captureProgress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {/* Warmup Progress Strip (prevents misleading beat-1 snaps or uncalibrated zeros) */}
        {showWarmupStrip && (
          <div className="space-y-1">
            <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${subtle}`}>
              <span>
                {viewMode === 'BERNTSON'
                  ? isIntuitive
                    ? 'Collecting clean heartbeats to separate stress and calm…'
                    : 'Calibrating Berntson 2D Plane (waiting for >=24 clean NN beats)…'
                  : isIntuitive
                    ? `Settling your compass · ${quality.classicWarmupLeftSec}s left`
                    : `EMA warmup · ${Math.floor(snap.warmupSecs)}/${POLYVAGAL_WARMUP_SECONDS}s before zone logging`}
              </span>
              {viewMode === 'CLASSIC' && <span>{quality.classicWarmupPct}%</span>}
            </div>
            <div className={`h-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-sky-500 transition-all duration-500"
                style={{
                  width: `${
                    viewMode === 'CLASSIC'
                      ? Math.max(8, quality.classicWarmupPct)
                      : Math.max(12, Math.min(92, quality.classicWarmupPct))
                  }%`
                }}
              />
            </div>
          </div>
        )}

        {/* Threshold Selector (shown in Classic view, or compact note in Berntson) */}
        {viewMode === 'CLASSIC' && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className={muted}>{isIntuitive ? 'Compare me to' : 'Thresholds'}</span>
            <ActionSegmentedControl
              ariaLabel="Autonomic threshold reference"
              value={effectiveMode}
              onChange={val => {
                if (val === 'PERSONAL' && !baseline) return;
                handleSelectThresholdMode(val);
              }}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                {
                  value: 'POPULATION',
                  label: isIntuitive ? `People my age (${userAge})` : `Age norm (${userAge}y)`
                },
                {
                  value: 'PERSONAL',
                  label: baseline
                    ? isIntuitive
                      ? 'My own normal'
                      : 'Personal baseline'
                    : isIntuitive
                      ? 'My normal (capture first)'
                      : 'Personal (capture first)'
                }
              ]}
            />
            <span className={`font-mono tabular-nums leading-snug break-words ${muted}`}>
              {isIntuitive
                ? `fast above ${Math.round(thresholds.hrSplit)} beats/min · calm reserve above ${Math.round(thresholds.rmssdSplit)} ms`
                : `HR >= ${Math.round(thresholds.hrSplit)} BPM · RMSSD >= ${Math.round(thresholds.rmssdSplit)} ms`}
            </span>
          </div>
        )}

        {/* Tulppo alpha1 Coactivation Alert (Dual-Lens) */}
        {bivariateAutonomic?.coactivationAlpha1Alert && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs leading-snug break-words ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            {isIntuitive ? (
              <>
                <strong>Brake & Gas Active Together:</strong> Your heart shows both high drive and strong calming pull at once (common with cold exposure, strain, or breath holding). Smooth, easy out-breaths help restore balance.
              </>
            ) : (
              <>
                <strong>Tulppo alpha1 Coactivation Alert:</strong> High sympathetic + vagal coactivation detected with depressed short-term fractal scaling (DFA alpha1 &lt; 0.75) — characteristic of cold/dive reflex or autonomic conflict.
              </>
            )}
          </div>
        )}

        {/* Primary 60 fps Autonomic Compass Plane */}
        <div
          className={`w-full h-64 sm:h-72 rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={handleCompassPointerMove}
          onPointerLeave={handleCompassPointerLeave}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDrawCompass}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              viewMode === 'BERNTSON'
                ? `${viewLabels.berntson}. Current zone: ${primaryLabel}.`
                : `${viewLabels.classic}. Current state: ${classicMeta.label}.`
            }
          />
        </div>

        {/* Compact 60 fps 3-Min Autonomic Balance Trajectory (cached Gaussian spline, zero duplication) */}
        <div
          className={`rounded-xl border px-2.5 py-2 flex flex-col gap-1 ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
            <span className={subtle}>
              {viewMode === 'BERNTSON'
                ? isIntuitive
                  ? 'Calm vs Energy · last 3 min'
                  : 'Parasympathetic vs Sympathetic Trajectory · last 3 min'
                : isIntuitive
                  ? 'Calm Reserve vs Heart Rate · last 3 min'
                  : 'RMSSD & HR Trajectory · last 3 min'}
            </span>
            <span className={muted}>
              {snap.timelineLen > 1 ? `n=${snap.timelineLen}s · hover to inspect` : 'collecting'}
            </span>
          </div>
          <div
            className="w-full h-20 cursor-crosshair"
            onPointerMove={handleTimelinePointerMove}
            onPointerLeave={handleTimelinePointerLeave}
          >
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawTimeline}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Autonomic branch trajectory over the last 3 minutes"
            />
          </div>
        </div>

        {/* Berntson Bivariate Readouts (Dual-Lens + Explicit Provenance) */}
        {viewMode === 'BERNTSON' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
            <MetricReadout
              label={isIntuitive ? 'Stress / Energy Drive' : 'Sympathetic Axis'}
              value={quality.berntsonReady && bivariateAutonomic ? Math.round(bivariateAutonomic.sympatheticAxis) : '--'}
              unit="/100"
              provenance={bivSympProv}
              sublabel={
                bivariateAutonomic
                  ? sympSourceLabels[bivariateAutonomic.sympatheticSource]
                  : isIntuitive
                    ? 'waiting for signal'
                    : 'awaiting signal'
              }
              tooltip={
                bivSympProv === 'EXPLORATORY'
                  ? 'Estimated from pulse-interval dynamics alone; pair SCG PEP or optical RPI for orthogonal sympathetic separation.'
                  : 'Normalized orthogonal sympathetic drive axis (0-100) from fused physiological timing.'
              }
              accentColor={berntsonColors.RECIPROCAL_SYMPATHETIC}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={isIntuitive ? 'Calming Brake' : 'Parasympathetic Axis'}
              value={quality.berntsonReady && bivariateAutonomic ? Math.round(bivariateAutonomic.parasympatheticAxis) : '--'}
              unit="/100"
              provenance={bivParaProv}
              sublabel={
                quality.berntsonReady && bivariateAutonomic
                  ? isIntuitive
                    ? bivariateAutonomic.vagalSaturationRatio > 0.7
                      ? 'deep resting plateau'
                      : 'saturation-corrected calm'
                    : `V_index ${bivariateAutonomic.vIndex.toFixed(2)}${
                        bivariateAutonomic.vagalSaturationRatio > 0.7 ? ' · sat plateau' : ''
                      }`
                  : isIntuitive
                    ? 'calming reserve score'
                    : 'Kiviniemi V_index'
              }
              tooltip="Kiviniemi saturation-free parasympathetic V_index evaluated inside the linear unsaturated RR window."
              accentColor={berntsonColors.RECIPROCAL_VAGAL}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={isIntuitive ? 'Rate-Reserve Sync' : 'Coumel Harmony'}
              value={quality.berntsonReady && bivariateAutonomic ? bivariateAutonomic.coumelHarmonyR.toFixed(2) : '--'}
              unit={isIntuitive ? '' : 'r'}
              provenance={coumelProv}
              sublabel={
                quality.berntsonReady && bivariateAutonomic
                  ? isIntuitive
                    ? `spread ${bivariateAutonomic.coumelCvPct.toFixed(1)}%`
                    : `slope ${bivariateAutonomic.coumelHarmonySlope.toFixed(2)} · CV ${bivariateAutonomic.coumelCvPct.toFixed(1)}%`
                  : isIntuitive
                    ? 'beat timing harmony'
                    : 'pulse-interval space'
              }
              tooltip="Linear correlation between local mean pulse interval (ms) and beat-to-beat RMSSD without hyperbolic HR distortion."
              accentColor={berntsonColors.COACTIVATION}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={isIntuitive ? 'Time Between Beats' : 'Mean Pulse Interval'}
              value={quality.berntsonReady && bivariateAutonomic ? Math.round(bivariateAutonomic.meanPulseIntervalMs) : '--'}
              unit="ms"
              provenance={telemetryProv}
              sublabel={
                quality.berntsonReady && bivariateAutonomic
                  ? isIntuitive
                    ? `slow wave ${(1 / Math.max(0.02, bivariateAutonomic.plfHz)).toFixed(1)}s`
                    : `PLF ${bivariateAutonomic.plfHz.toFixed(2)} Hz`
                  : isIntuitive
                    ? 'milliseconds per beat'
                    : 'ms-space (non-inverted)'
              }
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* C-GRASP Guardrails & High-Order Network Physiology Strip */}
        {(highOrderInfo || guardrails) && (
          <div className="space-y-2">
            {guardrails &&
              (guardrails.zScorePriorityActive ||
                guardrails.rsaInLfContaminated ||
                guardrails.lowBurdenEctopyAlert) && (
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                  {guardrails.zScorePriorityActive && guardrails.personalDeltaZRmssd !== null && (
                    <span
                      className={`px-2 py-0.5 rounded border leading-snug break-words ${
                        isDarkMode
                          ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                          : 'border-cyan-400 bg-cyan-50 text-cyan-800'
                      }`}
                    >
                      {isIntuitive ? 'Shift vs your normal' : 'Personal Baseline dZ'}:{' '}
                      {guardrails.personalDeltaZRmssd >= 0 ? '+' : ''}
                      {guardrails.personalDeltaZRmssd.toFixed(2)} SD
                    </span>
                  )}
                  {guardrails.rsaInLfContaminated && (
                    <span
                      className={`px-2 py-0.5 rounded border leading-snug break-words ${
                        isDarkMode
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : 'border-amber-400 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {isIntuitive
                        ? 'Slow breathing (<9/min): calm wave shifts into lower band (not stress)'
                        : 'RSA-in-LF active (<9 bpm): LF/HF reflects breath shift, not sympathetic surge'}
                    </span>
                  )}
                  {guardrails.lowBurdenEctopyAlert && (
                    <span
                      className={`px-2 py-0.5 rounded border leading-snug break-words ${
                        isDarkMode
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                          : 'border-rose-400 bg-rose-50 text-rose-800'
                      }`}
                    >
                      {isIntuitive
                        ? 'Occasional extra beats filtered out'
                        : 'Low-burden ectopy detected (repaired beats guarded)'}
                    </span>
                  )}
                </div>
              )}
            {highOrderInfo && <HighOrderNetworkStrip info={highOrderInfo} isDarkMode={isDarkMode} />}
          </div>
        )}

        {/* Session Time-in-State Distribution */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] mb-1">
            <span className={subtle}>
              {isIntuitive ? 'Time spent in each zone this session' : 'Session time-in-state'}
              {tisTotal > 0 && <span className="font-mono tabular-nums"> · {fmtDuration(tisTotal)}</span>}
            </span>
            {tisTotal > 0 && (
              <button
                type="button"
                onClick={resetSession}
                className={`underline-offset-2 hover:underline ${subtle}`}
              >
                Reset
              </button>
            )}
          </div>
          <div className={`flex h-2.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            {tisTotal > 0 &&
              (viewMode === 'BERNTSON'
                ? ACTIVE_BERNTSON_QUADRANTS.map(q => (
                    <div
                      key={q}
                      className="h-full transition-[width] duration-700 ease-linear"
                      style={{
                        width: `${(snap.bivTis[q] / tisTotal) * 100}%`,
                        backgroundColor: berntsonColors[q],
                        opacity: 0.82
                      }}
                      title={`${berntsonText[q].label}: ${fmtDuration(snap.bivTis[q])}`}
                    />
                  ))
                : ACTIVE_CLASSIC_STATES.map(k => (
                    <div
                      key={k}
                      className="h-full transition-[width] duration-700 ease-linear"
                      style={{
                        width: `${(snap.tis[k] / tisTotal) * 100}%`,
                        backgroundColor: classicColors[k],
                        opacity: 0.82
                      }}
                      title={`${classicText[k].label}: ${fmtDuration(snap.tis[k])}`}
                    />
                  )))}
          </div>
          <div className={`flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[10px] ${subtle}`}>
            {viewMode === 'BERNTSON'
              ? ACTIVE_BERNTSON_QUADRANTS.map(q => (
                  <span key={q} className="inline-flex items-center gap-1">
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: berntsonColors[q] }}
                    />
                    <span>
                      {berntsonText[q].label}
                      {isPulseIntervalProxy && (q === 'COACTIVATION' || q === 'COINHIBITION')
                        ? isIntuitive
                          ? ' (est.)'
                          : ' (proxy)'
                        : ''}
                    </span>
                    {tisTotal > 0 && (
                      <span className="font-mono tabular-nums">
                        {Math.round((snap.bivTis[q] / tisTotal) * 100)}%
                      </span>
                    )}
                  </span>
                ))
              : ACTIVE_CLASSIC_STATES.map(k => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: classicColors[k] }}
                    />
                    <span>{classicText[k].label}</span>
                    {tisTotal > 0 && (
                      <span className="font-mono tabular-nums">
                        {Math.round((snap.tis[k] / tisTotal) * 100)}%
                      </span>
                    )}
                  </span>
                ))}
          </div>
        </div>

        {/* Single Unified Breath Pacer Linkage Bar (Zero Duplicate Internal Pacer) */}
        {showBreathBar && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              linkedPacer
                ? isDarkMode
                  ? 'border-teal-500/40 bg-teal-950/25 text-slate-200'
                  : 'border-teal-400 bg-teal-50/70 text-slate-800'
                : isDarkMode
                  ? 'border-slate-800 bg-slate-900/60 text-slate-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <div className="min-w-0 flex-1 leading-snug break-words">
              {linkedPacer ? (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-teal-400">
                    {isIntuitive ? 'Breathing Guide Active' : 'Linked · Unified Breath Pacer'}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {linkedPacer.rateBpm.toFixed(1)}/m · {linkedPacer.phaseLabel}
                  </span>
                </div>
              ) : (
                <span>
                  {isIntuitive ? breathProtocol.promptIntuitive : breathProtocol.promptEmpirical}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {linkedPacer ? (
                <>
                  {(onStopPacer || bridgeSnap?.onToggleRun) && (
                    <button type="button" onClick={handleStopLinkedPacer} className={btn}>
                      <Square size={10} />
                      <span>{isIntuitive ? 'Stop Guide' : 'Stop Pacer'}</span>
                    </button>
                  )}
                  {(onOpenBreathPacer || onJumpToModule) && (
                    <button type="button" onClick={handleOpenBreathStudio} className={btn}>
                      <Wind size={11} />
                      <span>{isIntuitive ? 'Open Breathing Guide' : 'Breath Studio'}</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleStartRecommendedPace}
                    className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isDarkMode
                        ? 'border-teal-500/50 bg-teal-950/60 text-teal-300 hover:border-teal-400'
                        : 'border-teal-600/50 bg-teal-50 text-teal-800 hover:bg-teal-100/70'
                    }`}
                  >
                    <Wind size={11} />
                    <span>
                      {isIntuitive ? breathProtocol.labelIntuitive : breathProtocol.labelEmpirical}
                    </span>
                  </button>
                  {(onOpenBreathPacer || onJumpToModule) && (
                    <button type="button" onClick={handleOpenBreathStudio} className={btn}>
                      <span>{isIntuitive ? 'Studio' : 'Open Studio'}</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Core 4 Telemetry & Session Readouts (Dual-Lens + Explicit Provenance) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Heart rate' : 'HR (smoothed)'}
            value={quality.hasRawSignal && snap.smoothBpm > 0 ? Math.round(snap.smoothBpm) : '--'}
            unit={isIntuitive ? 'beats/min' : 'BPM'}
            provenance={telemetryProv}
            sublabel={
              !isIntuitive && zHr !== null
                ? `z ${zHr >= 0 ? '+' : ''}${zHr.toFixed(1)} vs base`
                : isIntuitive
                  ? `right now ${quality.hasRawSignal && bpm > 0 ? Math.round(bpm) : '--'}`
                  : `live ${quality.hasRawSignal && bpm > 0 ? Math.round(bpm) : '--'}`
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Calm reserve' : 'RMSSD (smoothed)'}
            value={quality.hasRawSignal && snap.smoothRmssd > 0 ? snap.smoothRmssd.toFixed(0) : '--'}
            unit="ms"
            provenance={telemetryProv}
            sublabel={
              !isIntuitive && zRv !== null
                ? `z ${zRv >= 0 ? '+' : ''}${zRv.toFixed(1)} (ln) vs base`
                : isIntuitive
                  ? `typical for age ~${Math.round(ageNorm)} ms`
                  : `age median ~${Math.round(ageNorm)} ms`
            }
            accentColor={primaryAccent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={
              isIntuitive
                ? 'Time calm'
                : viewMode === 'BERNTSON'
                  ? 'Recip. Vagal share'
                  : 'Ventral share'
            }
            value={tisTotal > 0 ? calmPct : '--'}
            unit="%"
            provenance={stateModelProv}
            sublabel={
              tisTotal > 0
                ? isIntuitive
                  ? `this session (${fmtDuration(tisTotal)})`
                  : `dwell-filtered (${fmtDuration(tisTotal)})`
                : isIntuitive
                  ? 'after compass settles'
                  : 'post-warmup TIS'
            }
            accentColor={classicColors.VENTRAL}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={
              isIntuitive
                ? 'Bounce-back time'
                : viewMode === 'BERNTSON'
                  ? 'Vagal recovery'
                  : 'Ventral recovery'
            }
            value={lastRecovery !== null ? fmtDuration(lastRecovery) : '--'}
            provenance={stateModelProv}
            sublabel={
              medianRecovery !== null
                ? isIntuitive
                  ? `usually ${fmtDuration(medianRecovery)} · ${activeRecoveries.length}x`
                  : `median ${fmtDuration(medianRecovery)} · n=${activeRecoveries.length}`
                : isIntuitive
                  ? 'time to return to calm'
                  : viewMode === 'BERNTSON'
                    ? 'excursion -> recip. vagal'
                    : 'excursion -> ventral'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Berntson & Cacioppo 2D Bivariate Autonomic Plane"
          classicalBody="Replacing one-dimensional LF/HF heuristics, Berntson & Cacioppo map orthogonal Sympathetic drive (PEP + optical RPI when paired, or pulse-interval ms-space proxy) against Parasympathetic outflow (Kiviniemi saturation-free V_index). This distinguishes Reciprocal Vagal, Reciprocal Sympathetic, Coinhibition, and Coactivation — flagging Tulppo alpha1 coactivation collapse when both branches fire simultaneously. Switch to Classic HR x RMSSD anytime for age-normed or hardware-captured 60 s personal baseline zones."
          classicalFormula="Plane = (Symp_PEP/RPI, Para_V_index)  ·  Pulse-interval space dRR = RR_i - RR_{i-1} (avoids hyperbolic HR distortion)  ·  Dwell = 8 s"
          frontierTitle="Neuroception & Autonomic Field Readiness"
          frontierBody="Reciprocal ventral vagal dominance holds an open, low-noise somatic baseline in which heart-brain afferent signalling supports intuitive perception and rapid emotional recovery. Separating coactivation from coinhibition reveals whether mobilized energy still retains an active vagal brake."
          frontierCitation="Berntson et al. (1991) · Kiviniemi et al. (2004) · Tulppo et al. (1998) · Porges (2011)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
