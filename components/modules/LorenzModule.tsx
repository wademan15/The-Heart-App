import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Orbit } from 'lucide-react';
import { BreathPhase, LorenzMetrics, TakensInfoFlowMetrics } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import {
  SpectrumFluid,
  glide,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { fade, getChartColors, setChartFont, type ChartColors } from '../../services/chartColors';
import { useChartColors } from '../../hooks/useChartColors';
import {
  analyzeTakens,
  computeTakensInfoFlow,
  createSurrogateJob,
  DwellGate,
  MIN_ANALYSIS_BEATS,
  softCompress,
  StateGate,
  SURROGATE_COUNT,
  SurrogateResult,
  TakensState,
  TakensWindow,
  TauSetting,
  updateViewFrame,
  ViewFrame
} from '../../services/takensAnalytics';
import {
  buildLorenzDiagnosticCurves,
  buildLorenzPointCloud,
  clearSavedLorenzBaseline,
  detectLorenzBufferChange,
  evaluateLorenzQuality,
  extractLorenzRrSeries,
  findNearestProjectedPoint,
  fingerprintRrSeries,
  LORENZ_CAGE,
  LORENZ_KNEE,
  LORENZ_MAX_POINTS,
  LORENZ_SIGNAL_STALE_MS,
  LORENZ_SOFT_LIMIT,
  persistLorenzHardwareBaseline,
  readSavedLorenzBaseline,
  resolveLorenzProvenance,
  type LorenzBufferFingerprint,
  type LorenzColorMode,
  type LorenzCurveTab,
  type LorenzDiagnosticCurves,
  type LorenzGhostBaseline,
  type LorenzPointCloud,
  type LorenzVerdict,
  type LorenzViewMode
} from '../../services/lorenzDsp';
import { lorenzHarmonicAudio } from '../../services/lorenzAudio';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { LorenzIntuitiveBento } from './lorenz/LorenzIntuitiveBento';
import { LorenzEmpiricalBento } from './lorenz/LorenzEmpiricalBento';
import { computeLorenzIntuitiveSummary } from './lorenz/lorenzIntuitiveCanvas';

interface LorenzModuleProps {
  id: string;
  index: number;
  metrics: LorenzMetrics;
  takensInfoFlow?: TakensInfoFlowMetrics;
  /** Optional Gold Standard telemetry, SQI, and hardware status props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  hasNativeRr?: boolean;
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

interface LiveView {
  version: string;
  settingsKey: string;
  cloud: LorenzPointCloud;
  frame: ViewFrame;
  colorMode: LorenzColorMode;
  showRibbon: boolean;
  showGrid: boolean;
  autoOrbit: boolean;
  ghost: LorenzGhostBaseline | null;
  infoFlow: TakensInfoFlowMetrics;
  isDarkMode: boolean;
  lens: ScienceLens;
  view: LorenzViewMode;
}

interface Summary {
  ready: boolean;
  beatsAvailable: number;
  beatsUsed: number;
  tau: number;
  tauMethod: string;
  d2: number | null;
  d2R2: number;
  npe: number;
  predictability: number;
  lle: number | null;
  sdRR: number;
  state: TakensState;
}

const EMPTY_SUMMARY: Summary = {
  ready: false,
  beatsAvailable: 0,
  beatsUsed: 0,
  tau: 1,
  tauMethod: '',
  d2: null,
  d2R2: 0,
  npe: 1,
  predictability: 0,
  lle: null,
  sdRR: 0,
  state: 'CALIBRATING'
};

const EMPTY_CURVES: LorenzDiagnosticCurves = {
  ready: false,
  gpLogR: [],
  gpLogC: [],
  d2Slope: null,
  d2R2: 0,
  amiLags: [],
  amiValues: [],
  chosenTau: 1,
  lleSteps: [],
  lleCurve: [],
  lleSlope: null
};

const ANALYSIS_EVERY_BEATS = 4;
const SURROGATE_EVERY_BEATS = 16;
const FRESHNESS_CHECK_MS = 1000;
const RESONANCE_PACE_BPM = 6.0;
const RESONANCE_INHALE_FRAC = 0.42;

function stateAccent(state: TakensState, c: ChartColors): string {
  switch (state) {
    case 'ORBIT':
    case 'STRUCTURED':
      return c.heart;
    case 'DIFFUSE':
      return c.heartSoft;
    case 'CALIBRATING':
    default:
      return c.muted;
  }
}

function buildLorenzLegendPalette(c: ChartColors): Record<string, string> {
  return {
    creationHi: c.heartSoft,
    dissipHi: c.heart,
    neutralHi: c.neutral,
    alphaCore: c.heart,
    alphaEdge: c.heartSoft,
    alphaEctopicLo: c.attention,
    old: c.neutral,
    mid: c.heartSoft,
    fresh: c.heart,
    accel: c.heartSoft,
    decel: c.heart,
    steady: c.neutral,
    ghost: c.neutral,
    outlier: c.attention
  };
}

function parseThemeRgb(color: string): [number, number, number] {
  if (color.startsWith('#') && color.length === 7) {
    const n = parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return [128, 128, 128];
}

function setThreeColor(target: THREE.Color, color: string): THREE.Color {
  const [r, g, b] = parseThemeRgb(color);
  return target.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}

function pointColorHex(
  cloud: LorenzPointCloud,
  i: number,
  colorMode: LorenzColorMode,
  infoFlow: TakensInfoFlowMetrics,
  c: ChartColors
): string {
  if (cloud.outlierFlags[i]) return c.attention;
  const n = cloud.n;
  if (colorMode === 'infoFlow' && infoFlow.ready && infoFlow.pointDeltaI.length > 0) {
    const idx =
      infoFlow.pointDeltaI.length === n
        ? i
        : Math.min(
            infoFlow.pointDeltaI.length - 1,
            Math.round((i / Math.max(1, n - 1)) * (infoFlow.pointDeltaI.length - 1))
          );
    const dI = infoFlow.pointDeltaI[idx] ?? 0;
    if (dI > 0.05) return c.heartSoft;
    if (dI < -0.05) return c.heart;
    return c.neutral;
  }
  if (colorMode === 'scalingAlpha' && infoFlow.ready && infoFlow.pointAlphas.length > 0) {
    const idx =
      infoFlow.pointAlphas.length === n
        ? i
        : Math.min(
            infoFlow.pointAlphas.length - 1,
            Math.round((i / Math.max(1, n - 1)) * (infoFlow.pointAlphas.length - 1))
          );
    const a = infoFlow.pointAlphas[idx] ?? 1.5;
    if (a < 0.85) return c.attention;
    return a < 1.35 ? c.heartSoft : c.heart;
  }
  if (colorMode === 'accel') {
    const nextX = i + 1 < n ? cloud.rawX[i + 1] : cloud.rawY[i];
    const delta = nextX - cloud.rawX[i];
    if (delta > 2) return c.heart;
    if (delta < -2) return c.heartSoft;
    return c.neutral;
  }
  return c.heart;
}

const STATE_LABEL: Record<'INTUITIVE' | 'CLASSICAL', Record<TakensState, string>> = {
  INTUITIVE: {
    ORBIT: 'Flowing loop',
    STRUCTURED: 'Patterned weave',
    DIFFUSE: 'Open cloud',
    CALIBRATING: 'Settling in'
  },
  CLASSICAL: {
    ORBIT: 'LOW-DIM ORBIT',
    STRUCTURED: 'STRUCTURED',
    DIFFUSE: 'DIFFUSE',
    CALIBRATING: 'CALIBRATING'
  }
};

const COACHING: Record<'INTUITIVE' | 'CLASSICAL', Record<TakensState, string>> = {
  INTUITIVE: {
    CALIBRATING:
      'Sit still and breathe normally. The shape needs about 64 heartbeats, roughly a minute, before it can be read.',
    ORBIT:
      'Your beats are tracing a clean loop. That is your breathing rhythm steering your heart. Keep the same slow, even pace.',
    STRUCTURED:
      'The shape has a clear pattern with some natural wander. Slowing your breath to about six per minute usually draws it into a loop.',
    DIFFUSE:
      'The beats fill the space like a cloud, which is normal at rest. Try slow, even breathing and watch whether a loop starts to form.'
  },
  CLASSICAL: {
    CALIBRATING:
      'Collecting beats. Delay, correlation dimension and the surrogate test start at 64 artifact-corrected RR intervals.',
    ORBIT:
      'D₂ below 1.6: the delay vectors lie close to a one-dimensional closed orbit, the signature of a single dominant oscillation such as paced respiratory sinus arrhythmia.',
    STRUCTURED:
      'D₂ between 1.6 and 2.3: the cloud is thinner than its three-dimensional embedding, so a few coupled rhythms are shaping the beat series.',
    DIFFUSE:
      'D₂ above 2.3: the vectors fill the embedding space much as coloured noise would. Read the surrogate test before calling it structure.'
  }
};

function niceStep(span: number): number {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500];
  for (const s of steps) if (span / s <= 5) return s;
  return 1000;
}

function downloadSnapshot(source: HTMLCanvasElement, lines: string[], _isDarkMode: boolean) {
  const c = getChartColors();
  const pad = Math.round(source.width * 0.02);
  const lineH = Math.max(18, Math.round(source.width * 0.022));
  const footer = lineH * lines.length + pad * 2;
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height + footer;
  const ctx = out.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = c.surface;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0);
  setChartFont(ctx, Math.max(10, Math.round(lineH * 0.72)), 'number', 500);
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? c.ink : c.muted;
    ctx.fillText(line, pad, source.height + pad + i * lineH);
  });
  const a = document.createElement('a');
  a.href = out.toDataURL('image/png');
  a.download = `takens-attractor-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  a.click();
}

/**
 * Takens Phase-Space Attractor (module id `lorenz`).
 * Delay embedding (RR_n, RR_{n+tau}, RR_{n+2*tau}) of the Kamath-sanitized beat series.
 *
 * Gold Standard architecture:
 * - Focus Theater visibility-aware lifecycle (`isHidden` pauses 3D, 2D, curve springs,
 *   surrogate workers, freshness timers, and native harmonic audio).
 * - Per-beat cached point cloud & DSP outside 60 fps canvas draw loops.
 * - Explicit warmup, freshness, empty/reset buffer flush, and >20% SQI gating.
 * - Strictly hardware-only localStorage baseline persistence.
 * - Single unified Breath Pacer linkage (zero duplicate pacer).
 * - Opt-in native harmonic audio registered with AudioArbiter & Master Mute.
 * - Transparent MEASURED / MODEL / EXPLORATORY provenance & Dual-Lens parity.
 */
export const LorenzModule: React.FC<LorenzModuleProps> = ({
  id,
  index,
  metrics,
  takensInfoFlow: _workerTakensInfoFlow,
  epochRejected = false,
  artifactRate = 0,
  isConnected = false,
  isSimulating = false,
  hasNativeRr,
  pacerState,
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
  const chart = useChartColors();
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;
  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';

  // Single unified Breath Pacer linkage (read-only snapshot + hooks; never spawns internal pacer)
  const bridgeSnap = useDockedBreathSnapshot();
  const linkedPacerRunning = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const linkedPhaseLabel =
    isPacerRunning && pacerState
      ? pacerState.phase
      : bridgeSnap?.isRunning
        ? bridgeSnap.phaseLabel
        : null;
  const linkedRateBpm =
    bridgeSnap?.isRunning && bridgeSnap.rateBpm && Number.isFinite(bridgeSnap.rateBpm)
      ? bridgeSnap.rateBpm
      : null;

  const [view, setView] = useState<LorenzViewMode>('3d');
  const [windowBeats, setWindowBeats] = useState<TakensWindow>(128);
  const [tauSetting, setTauSetting] = useState<TauSetting>('auto');
  const effectiveView: LorenzViewMode = isIntuitive && view === 'xz' ? 'xy' : view;
  const effectiveWindowBeats: TakensWindow = isIntuitive ? 128 : windowBeats;
  const effectiveTauSetting: TauSetting = isIntuitive ? 'auto' : tauSetting;
  const isDerivedRr = Boolean(isConnected && !isSimulating && hasNativeRr === false);
  const [colorMode, setColorMode] = useState<LorenzColorMode>('infoFlow');
  const [showRibbon, setShowRibbon] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [showCurves, setShowCurves] = useState<boolean>(() => globalLens !== 'INTUITIVE');
  const [curveTab, setCurveTab] = useState<LorenzCurveTab>('gp');

  // Saved hardware baseline loaded read-only on mount (never writes while simulating/disconnected)
  const [ghost, setGhost] = useState<LorenzGhostBaseline | null>(() => readSavedLorenzBaseline());
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [surrogate, setSurrogate] = useState<SurrogateResult | null>(null);
  const [verdict, setVerdict] = useState<LorenzVerdict>('PENDING');
  const [curves, setCurves] = useState<LorenzDiagnosticCurves>(EMPTY_CURVES);
  const [isSignalStale, setIsSignalStale] = useState(false);
  const [audioActive, setAudioActive] = useState<boolean>(() => lorenzHarmonicAudio.isActive());
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(
    null
  );

  const noticeTimerRef = useRef<number | null>(null);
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

  // Keep native audio toggle strictly synced with AudioArbiter & Master Mute
  useEffect(() => lorenzHarmonicAudio.subscribe(setAudioActive), []);

  // Stop & suspend native audio whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      lorenzHarmonicAudio.stop();
    } else if (isHidden) {
      lorenzHarmonicAudio.onUnmount();
    }
    return () => {
      lorenzHarmonicAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  // ── Beat series extraction + Kamath sanitization (preserving artifact diagnostics) ──
  const pts = metrics.points || [];
  const firstPt = pts.length ? pts[0] : null;
  const lastPt = pts.length ? pts[pts.length - 1] : null;
  const signature = lastPt
    ? `${pts.length}:${firstPt?.x ?? 0}:${lastPt.x}:${lastPt.y}:${lastPt.z}`
    : '';

  const extracted = useMemo(
    () => extractLorenzRrSeries(pts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature]
  );
  const rr = extracted.rr;

  // ── Analysis cadence, hysteresis gates, and buffer transition tracking ──
  const stateGate = useRef(new StateGate(3, 0.12));
  const tauGate = useRef(new DwellGate<number>(1, 5));
  const prevFingerprintRef = useRef<LorenzBufferFingerprint | null>(null);
  const lastBeatAtRef = useRef<number>(0);
  const pendingResumeRefreshRef = useRef<boolean>(false);
  const cadence = useRef({
    settingsKey: '',
    beatsSinceAnalysis: 0,
    beatsSinceSurrogate: 0,
    analysed: false,
    surrogateTau: 0,
    lastSignificant: false,
    haveSurrogate: false
  });
  const surrogateTimer = useRef(0);

  const cancelSurrogate = useCallback(() => {
    if (surrogateTimer.current) {
      window.clearTimeout(surrogateTimer.current);
      surrogateTimer.current = 0;
    }
  }, []);

  useEffect(() => cancelSurrogate, [cancelSurrogate]);

  // Pre-allocated animation refs & SpectrumFluid for diagnostic curve canvas
  const frameRef = useRef<ViewFrame | null>(null);
  const view2dAnimRef = useRef({
    cDisp: 850,
    sDisp: 60,
    headX: 850,
    headY: 850,
    pulse: 0,
    lastKey: '',
    init: false
  });
  const hover2dRef = useRef<{ x: number; y: number } | null>(null);
  const curveFluidRef = useRef(new SpectrumFluid({ omega: 7.0 }));
  const curveDrawBufRef = useRef({
    xs: new Float32Array(32),
    ys: new Float32Array(32)
  });

  const resetLiveState = useCallback(
    (settingsKey: string, preserveLastBeat = false) => {
      cancelSurrogate();
      stateGate.current.reset();
      tauGate.current = new DwellGate<number>(1, 5);
      const c = cadence.current;
      c.settingsKey = settingsKey;
      c.beatsSinceAnalysis = 0;
      c.beatsSinceSurrogate = 0;
      c.analysed = false;
      c.surrogateTau = 0;
      c.lastSignificant = false;
      c.haveSurrogate = false;
      frameRef.current = null;
      view2dAnimRef.current.init = false;
      view2dAnimRef.current.lastKey = '';
      curveFluidRef.current.reset();
      if (!preserveLastBeat) {
        lastBeatAtRef.current = 0;
        setIsSignalStale(false);
      }
      setSummary(EMPTY_SUMMARY);
      setSurrogate(null);
      setVerdict('PENDING');
      setCurves(EMPTY_CURVES);
    },
    [cancelSurrogate]
  );

  // Compute current SQI state early so analysis effect can gate corrupted epochs cleanly
  const displayTau = summary.ready
    ? summary.tau
    : typeof effectiveTauSetting === 'number'
      ? effectiveTauSetting
      : 1;
  const currentVectors = Math.max(0, Math.min(rr.length, effectiveWindowBeats) - 2 * displayTau);

  const quality = useMemo(
    () =>
      evaluateLorenzQuality({
        beatsAvailable: rr.length,
        rawCount: extracted.rawCount,
        vectorsAvailable: currentVectors,
        analysisReady: summary.ready,
        localArtifactRate: extracted.localArtifactRate,
        localEpochRejected: extracted.localEpochRejected,
        externalEpochRejected: epochRejected,
        externalArtifactRate: artifactRate,
        isConnected,
        isSimulating,
        lastBeatAtMs: lastBeatAtRef.current,
        nowMs: isSignalStale ? lastBeatAtRef.current + LORENZ_SIGNAL_STALE_MS + 1 : Date.now()
      }),
    [
      rr.length,
      extracted.rawCount,
      extracted.localArtifactRate,
      extracted.localEpochRejected,
      currentVectors,
      summary.ready,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      isSignalStale
    ]
  );

  // Freshness watchdog (strictly paused when hidden, powered off, or no signal)
  useEffect(() => {
    if (isHidden || !isPowered || rr.length === 0) {
      if (rr.length === 0 && isSignalStale) setIsSignalStale(false);
      return;
    }
    const timer = window.setInterval(() => {
      const last = lastBeatAtRef.current;
      if (last > 0 && Date.now() - last > LORENZ_SIGNAL_STALE_MS) {
        setIsSignalStale(true);
      }
    }, FRESHNESS_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, rr.length, isSignalStale]);

  // Reset curve fluid on tab switch so cross-domain axes (ln C(r) vs AMI nats vs ln d) snap cleanly
  useEffect(() => {
    curveFluidRef.current.reset();
  }, [curveTab]);

  // Main Takens analysis & incremental surrogate job effect (paused on isHidden || !isPowered)
  useEffect(() => {
    const settingsKey = `${effectiveWindowBeats}|${effectiveTauSetting}`;
    const fp = fingerprintRrSeries(rr);
    const transition = detectLorenzBufferChange(prevFingerprintRef.current, fp);

    if (transition === 'EMPTY') {
      prevFingerprintRef.current = null;
      pendingResumeRefreshRef.current = false;
      resetLiveState(settingsKey, false);
      return;
    }

    if (transition === 'NEW_BEAT' || transition === 'RESET') {
      lastBeatAtRef.current = Date.now();
      setIsSignalStale(false);
    }

    // Pause heavy analysis & background surrogate timers while hidden or powered off
    if (isHidden || !isPowered) {
      cancelSurrogate();
      if (transition === 'RESET') {
        prevFingerprintRef.current = fp;
        resetLiveState(settingsKey, true);
      } else if (transition === 'NEW_BEAT') {
        prevFingerprintRef.current = fp;
        pendingResumeRefreshRef.current = true;
      }
      return;
    }

    prevFingerprintRef.current = fp;
    const c = cadence.current;
    const settingsChanged = settingsKey !== c.settingsKey;

    if (transition === 'RESET') {
      resetLiveState(settingsKey, true);
    } else if (settingsChanged) {
      cancelSurrogate();
      stateGate.current.reset();
      tauGate.current = new DwellGate<number>(1, 5);
      c.settingsKey = settingsKey;
      c.analysed = false;
      c.haveSurrogate = false;
      c.lastSignificant = false;
      curveFluidRef.current.reset();
      setSurrogate(null);
      setVerdict('PENDING');
    }

    // SQI gate: cancel pending surrogate work & pause state/verdict transitions on >20% artifacts
    if (quality.sqiGated) {
      cancelSurrogate();
      pendingResumeRefreshRef.current = true;
      if (!c.analysed) {
        setSummary(prev =>
          prev.beatsAvailable === rr.length ? prev : { ...prev, beatsAvailable: rr.length }
        );
      }
      return;
    }

    if (rr.length < 3) {
      if (c.analysed) {
        resetLiveState(settingsKey, true);
      }
      setSummary(prev =>
        prev.ready || prev.beatsAvailable !== rr.length
          ? { ...EMPTY_SUMMARY, beatsAvailable: rr.length }
          : prev
      );
      return;
    }

    const forceResume = pendingResumeRefreshRef.current;
    pendingResumeRefreshRef.current = false;

    if (transition === 'NEW_BEAT' || transition === 'RESET' || settingsChanged || forceResume) {
      c.beatsSinceAnalysis++;
      c.beatsSinceSurrogate++;
    } else if (c.analysed) {
      return;
    }

    if (c.analysed && !settingsChanged && !forceResume && c.beatsSinceAnalysis < ANALYSIS_EVERY_BEATS) {
      return;
    }
    c.beatsSinceAnalysis = 0;

    let a = analyzeTakens(rr, effectiveWindowBeats, effectiveTauSetting);
    if (!a.ready) {
      c.analysed = false;
      curveFluidRef.current.reset();
      setCurves(EMPTY_CURVES);
      setSummary({
        ...EMPTY_SUMMARY,
        beatsAvailable: rr.length,
        tau: typeof effectiveTauSetting === 'number' ? effectiveTauSetting : a.tau,
        sdRR: a.sdRR
      });
      return;
    }

    if (effectiveTauSetting === 'auto') {
      const gated = tauGate.current.update(a.autoTau, !c.analysed);
      if (gated !== a.tau) a = analyzeTakens(rr, effectiveWindowBeats, effectiveTauSetting, gated);
    }
    c.analysed = true;

    const nextState = a.d2.valid ? stateGate.current.update(a.d2.d2) : stateGate.current.state;
    setSummary({
      ready: true,
      beatsAvailable: a.beatsAvailable,
      beatsUsed: a.beatsUsed,
      tau: a.tau,
      tauMethod: effectiveTauSetting === 'auto' ? a.tauMethod : 'manual',
      d2: a.d2.valid ? a.d2.d2 : null,
      d2R2: a.d2.r2,
      npe: a.npe,
      predictability: a.predictability,
      lle: a.lyapunov.valid ? a.lyapunov.perBeat : null,
      sdRR: a.sdRR,
      state: nextState
    });
    setCurves(buildLorenzDiagnosticCurves(a));

    const due =
      !c.haveSurrogate ||
      c.beatsSinceSurrogate >= SURROGATE_EVERY_BEATS ||
      c.surrogateTau !== a.tau;
    if (due && !surrogateTimer.current && a.series) {
      c.beatsSinceSurrogate = 0;
      c.surrogateTau = a.tau;
      const job = createSurrogateJob(a.series, a.tau, a.theiler, SURROGATE_COUNT);
      const pump = () => {
        surrogateTimer.current = 0;
        if (job.step()) {
          surrogateTimer.current = window.setTimeout(pump, 30);
          return;
        }
        const res = job.result();
        if (!res) return;
        const cc = cadence.current;
        setSurrogate(res);
        setVerdict(
          res.significant ? (cc.lastSignificant ? 'DETECTED' : 'POSSIBLE') : 'NOT_DETECTED'
        );
        cc.lastSignificant = res.significant;
        cc.haveSurrogate = true;
      };
      surrogateTimer.current = window.setTimeout(pump, 30);
    }
  }, [
    rr,
    effectiveWindowBeats,
    effectiveTauSetting,
    isHidden,
    isPowered,
    quality.sqiGated,
    cancelSurrogate,
    resetLiveState
  ]);

  // ── Per-beat cached view data, Markov Info Flow, and precomputed point cloud ──
  const viewData = useMemo(() => {
    const slice = rr.length > effectiveWindowBeats ? rr.slice(-effectiveWindowBeats) : rr;
    if (slice.length < 2) frameRef.current = null;
    const frame = updateViewFrame(frameRef.current, slice);
    frameRef.current = slice.length >= 2 ? frame : null;
    return { slice, frame };
  }, [rr, effectiveWindowBeats]);

  // Compute Markov Info Flow & Scaling Index locally on the exact displayed slice & displayTau
  // (skipped while hidden or powered off; cached per beat outside 60 fps canvas draw loops)
  const localInfoFlow = useMemo<TakensInfoFlowMetrics>(() => {
    if (isHidden || !isPowered || viewData.slice.length < 36) {
      return {
        ready: false,
        pointAlphas: [],
        meanAlpha: 0,
        deltaAlpha: 0,
        ectopicClusterCount: 0,
        pointDeltaI: [],
        netInfoFlow: 0,
        creationFlow: 0,
        dissipationFlow: 0,
        occupiedCells: 0,
        cellSizeMs: 40
      };
    }
    return computeTakensInfoFlow(viewData.slice, displayTau, 40);
  }, [viewData.slice, displayTau, isHidden, isPowered]);

  const pointCloud = useMemo(
    () => buildLorenzPointCloud(viewData.slice, displayTau, viewData.frame, colorMode, localInfoFlow),
    [viewData.slice, displayTau, viewData.frame, colorMode, localInfoFlow]
  );

  // Feed live attractor geometry into opt-in native harmonic audio when active
  useEffect(() => {
    if (!audioActive) return;
    lorenzHarmonicAudio.update({
      d2: summary.d2,
      predictability: summary.predictability,
      netInfoFlow: localInfoFlow.ready ? localInfoFlow.netInfoFlow : 0,
      state: summary.state,
      ready: summary.ready && !quality.isStale,
      sqiGated: quality.sqiGated
    });
  }, [
    audioActive,
    summary.d2,
    summary.predictability,
    summary.state,
    summary.ready,
    localInfoFlow.ready,
    localInfoFlow.netInfoFlow,
    quality.sqiGated,
    quality.isStale
  ]);

  const version = `${signature}|${effectiveWindowBeats}|${displayTau}|${colorMode}|${ghost?.id ?? 0}|${localInfoFlow.occupiedCells}`;
  const liveRef = useRef<LiveView>(null as unknown as LiveView);
  liveRef.current = {
    version,
    settingsKey: `${effectiveWindowBeats}|${displayTau}`,
    cloud: pointCloud,
    frame: viewData.frame,
    colorMode,
    showRibbon,
    showGrid,
    autoOrbit,
    ghost,
    infoFlow: localInfoFlow,
    isDarkMode,
    lens,
    view: effectiveView
  };

  const curvesLiveRef = useRef({ curves, curveTab, isDarkMode, lens, hasSignal: quality.hasSignal });
  curvesLiveRef.current = { curves, curveTab, isDarkMode, lens, hasSignal: quality.hasSignal };

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<((canvas: HTMLCanvasElement) => void) | null>(null);

  // ── 3D WebGL scene (precomputed point cloud, zero per-frame DSP) ──────────
  const handleInit = useCallback(({ scene, controls, isSoftwareGl }: ThreeSceneHandles) => {
    const initC = getChartColors();
    const bgTarget = setThreeColor(new THREE.Color(), initC.surface);
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(bgTarget);
    } else {
      scene.background = bgTarget.clone();
    }
    if (scene.fog && 'color' in scene.fog) {
      (scene.fog as THREE.FogExp2).color.copy(bgTarget);
    }

    const cageMat = new THREE.LineBasicMaterial({
      color: setThreeColor(new THREE.Color(), initC.gridStrong),
      transparent: true,
      opacity: 0.45
    });
    const cage = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(LORENZ_CAGE * 2, LORENZ_CAGE * 2, LORENZ_CAGE * 2)),
      cageMat
    );
    scene.add(cage);

    const diagMat = new THREE.LineBasicMaterial({
      color: setThreeColor(new THREE.Color(), initC.gridStrong),
      transparent: true,
      opacity: 0.45
    });
    const diag = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-LORENZ_CAGE, -LORENZ_CAGE, -LORENZ_CAGE),
        new THREE.Vector3(LORENZ_CAGE, LORENZ_CAGE, LORENZ_CAGE)
      ]),
      diagMat
    );
    scene.add(diag);

    const root = new THREE.Group();
    scene.add(root);

    const makeGeo = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LORENZ_MAX_POINTS * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(LORENZ_MAX_POINTS * 3), 3));
      g.setDrawRange(0, 0);
      return g;
    };
    const initBlending = initC.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
    const trajGeo = makeGeo();
    const trajMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: initC.isDark ? 0.55 : 0.85,
      blending: initBlending
    });
    const traj = new THREE.Line(trajGeo, trajMat);
    traj.frustumCulled = false;
    root.add(traj);

    const cloudGeo = makeGeo();
    const cloudMat = new THREE.PointsMaterial({
      size: 0.11,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      sizeAttenuation: true,
      blending: initBlending
    });
    const cloudPoints = new THREE.Points(cloudGeo, cloudMat);
    cloudPoints.frustumCulled = false;
    root.add(cloudPoints);

    const ghostGeo = new THREE.BufferGeometry();
    ghostGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(LORENZ_MAX_POINTS * 3), 3)
    );
    ghostGeo.setDrawRange(0, 0);
    const ghostMat = new THREE.PointsMaterial({
      size: 0.055,
      color: setThreeColor(new THREE.Color(), initC.neutral),
      transparent: true,
      opacity: 0.42,
      sizeAttenuation: true
    });
    const ghostCloud = new THREE.Points(ghostGeo, ghostMat);
    ghostCloud.frustumCulled = false;
    root.add(ghostCloud);

    const headMat = new THREE.MeshStandardMaterial({
      color: setThreeColor(new THREE.Color(), initC.ink),
      emissive: setThreeColor(new THREE.Color(), initC.heart),
      emissiveIntensity: initC.isDark ? 0.55 : 0.2,
      roughness: 0.3,
      metalness: 0.25
    });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 20), headMat);
    head.visible = false;
    root.add(head);

    const tmp = new THREE.Color();
    let lastVersion = '';
    let lastThemeKey = '';
    let lastSettingsKey = '';
    let count = 0;
    let cBuf = 850;
    let sBuf = 60;
    let cDisp = 850;
    let sDisp = 60;
    let dispInit = false;
    let prevHeadRaw: [number, number, number] | null = null;
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const cur = new THREE.Vector3();
    let glideT = 1;

    const applyTheme = (c: ChartColors, handles: ThreeSceneHandles) => {
      setThreeColor(bgTarget, c.surface);
      if (handles.scene.background instanceof THREE.Color) {
        handles.scene.background.copy(bgTarget);
      } else {
        handles.scene.background = bgTarget.clone();
      }
      if (handles.scene.fog && 'color' in handles.scene.fog) {
        (handles.scene.fog as THREE.FogExp2).color.copy(bgTarget);
      }
      setThreeColor(cageMat.color, c.gridStrong);
      setThreeColor(diagMat.color, c.gridStrong);
      setThreeColor(ghostMat.color, c.neutral);
      setThreeColor(headMat.color, c.ink);
      setThreeColor(headMat.emissive, c.heart);
      headMat.emissiveIntensity = c.isDark ? 0.55 : 0.2;
      trajMat.opacity = c.isDark ? 0.55 : 0.85;
      const blending = c.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
      if (trajMat.blending !== blending) {
        trajMat.blending = blending;
        trajMat.needsUpdate = true;
      }
      if (cloudMat.blending !== blending) {
        cloudMat.blending = blending;
        cloudMat.needsUpdate = true;
      }
    };

    const setHead = (v: THREE.Vector3) => {
      if (!count) return;
      const tp = trajGeo.attributes.position as THREE.BufferAttribute;
      const cp = cloudGeo.attributes.position as THREE.BufferAttribute;
      tp.setXYZ(count - 1, v.x, v.y, v.z);
      cp.setXYZ(count - 1, v.x, v.y, v.z);
      tp.needsUpdate = true;
      cp.needsUpdate = true;
      head.position.copy(v);
    };

    const rewrite = (L: LiveView, c: ChartColors) => {
      const { cloud, frame } = L;
      const n = cloud.n;
      cBuf = frame.centre;
      sBuf = frame.scale > 1e-6 ? frame.scale : 60;
      if (!dispInit && n > 0) {
        cDisp = cBuf;
        sDisp = sBuf;
        dispInit = true;
      }
      const mapCoord = (v: number) =>
        softCompress(((v - cBuf) / sBuf) * LORENZ_KNEE, LORENZ_KNEE, LORENZ_SOFT_LIMIT);

      const tp = trajGeo.attributes.position as THREE.BufferAttribute;
      const tc = trajGeo.attributes.color as THREE.BufferAttribute;
      const cp = cloudGeo.attributes.position as THREE.BufferAttribute;
      const cc = cloudGeo.attributes.color as THREE.BufferAttribute;
      const [sr, sg, sb] = parseThemeRgb(c.surface);

      for (let i = 0; i < n; i++) {
        const x = cloud.xs[i];
        const y = cloud.ys[i];
        const z = cloud.zs[i];
        tp.setXYZ(i, x, y, z);
        cp.setXYZ(i, x, y, z);
        const age = n > 1 ? i / (n - 1) : 1;
        const mix = 0.35 + 0.65 * age;
        const [tr, tg, tb] = parseThemeRgb(pointColorHex(cloud, i, L.colorMode, L.infoFlow, c));
        const r = (sr + (tr - sr) * mix) / 255;
        const g = (sg + (tg - sg) * mix) / 255;
        const b = (sb + (tb - sb) * mix) / 255;
        tmp.setRGB(r, g, b, THREE.SRGBColorSpace);
        tc.setXYZ(i, tmp.r, tmp.g, tmp.b);
        cc.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      tp.needsUpdate = true;
      tc.needsUpdate = true;
      cp.needsUpdate = true;
      cc.needsUpdate = true;
      trajGeo.setDrawRange(0, n);
      cloudGeo.setDrawRange(0, n);
      count = n;

      const g = L.ghost;
      if (g) {
        const gp = ghostGeo.attributes.position as THREE.BufferAttribute;
        const gTotal = Math.max(0, g.rr.length - 2 * g.tau);
        const gn = Math.min(LORENZ_MAX_POINTS, gTotal);
        const gs = gTotal - gn;
        for (let i = 0; i < gn; i++) {
          gp.setXYZ(
            i,
            mapCoord(g.rr[gs + i]),
            mapCoord(g.rr[gs + i + g.tau]),
            mapCoord(g.rr[gs + i + 2 * g.tau])
          );
        }
        gp.needsUpdate = true;
        ghostGeo.setDrawRange(0, gn);
      } else {
        ghostGeo.setDrawRange(0, 0);
      }

      head.visible = n > 0;
      if (n > 0) {
        const hi = n - 1;
        to.set(cloud.xs[hi], cloud.ys[hi], cloud.zs[hi]);
        const sameSettings = L.settingsKey === lastSettingsKey;
        if (prevHeadRaw && sameSettings) {
          from.set(mapCoord(prevHeadRaw[0]), mapCoord(prevHeadRaw[1]), mapCoord(prevHeadRaw[2]));
          glideT = from.distanceToSquared(to) > 1e-8 ? 0 : 1;
        } else {
          glideT = 1;
        }
        setHead(glideT < 1 ? from : to);
        head.scale.setScalar(1);
        prevHeadRaw = [cloud.rawX[hi], cloud.rawY[hi], cloud.rawZ[hi]];
      } else {
        prevHeadRaw = null;
        dispInit = false;
        glideT = 1;
        root.scale.setScalar(1);
        root.position.set(0, 0, 0);
      }
      lastSettingsKey = L.settingsKey;
    };

    return {
      onFrame: (dt: number, _elapsed: number, handles: ThreeSceneHandles) => {
        const L = liveRef.current;
        const c = getChartColors();
        const themeKey = `${c.heart}|${c.surface}|${c.heartSoft}|${c.attention}|${c.neutral}|${c.ink}|${c.gridStrong}|${c.isDark}`;
        const themeChanged = themeKey !== lastThemeKey;
        if (themeChanged) {
          lastThemeKey = themeKey;
          applyTheme(c, handles);
        } else if (
          handles.scene.background instanceof THREE.Color &&
          !handles.scene.background.equals(bgTarget)
        ) {
          handles.scene.background.copy(bgTarget);
          if (handles.scene.fog && 'color' in handles.scene.fog) {
            (handles.scene.fog as THREE.FogExp2).color.copy(bgTarget);
          }
        }

        cage.visible = L.showGrid;
        diag.visible = L.showGrid;
        traj.visible = L.showRibbon;
        controls.autoRotate = L.autoOrbit && !isSoftwareGl;
        controls.autoRotateSpeed = 0.25;

        if (L.version !== lastVersion || themeChanged) {
          lastVersion = L.version;
          rewrite(L, c);
        }

        if (glideT < 1 && count > 0) {
          glideT = Math.min(1, glideT + dt / 0.5);
          const e = glideT * glideT * (3 - 2 * glideT);
          cur.lerpVectors(from, to, e);
          setHead(cur);
          head.scale.setScalar(1 + 0.12 * Math.sin(Math.PI * glideT));
        }

        if (dispInit) {
          const a = 1 - Math.exp(-dt / 0.7);
          cDisp += (cBuf - cDisp) * a;
          sDisp += (sBuf - sDisp) * a;
          const off = ((cBuf - cDisp) / sDisp) * LORENZ_KNEE;
          root.scale.setScalar(sBuf / sDisp);
          root.position.set(off, off, off);
        }

        if (snapshotRef.current) {
          const cb = snapshotRef.current;
          snapshotRef.current = null;
          handles.renderer.render(handles.scene, handles.camera);
          cb(handles.renderer.domElement);
        }
      }
    };
  }, []);

  // ── 60 fps 2D Phase-Slice Canvas (smooth frame & head glide + hover probe + Theme-aware) ──
  const draw2D = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const L = liveRef.current;
    const c = getChartColors();
    const lagMul: 1 | 2 = L.view === 'xz' ? 2 : 1;

    ctx.fillStyle = c.surface;
    ctx.fillRect(0, 0, width, height);

    const padL = 48;
    const padB = 30;
    const padT = 12;
    const padR = 14;
    const size = Math.max(48, Math.min(width - padL - padR, height - padT - padB));
    const x0 = padL + (width - padL - padR - size) / 2;
    const y0 = padT + (height - padT - padB - size) / 2;

    const anim = view2dAnimRef.current;
    const targetCentre = L.frame.centre;
    const targetScale = L.frame.scale > 1e-6 ? L.frame.scale : 60;

    if (!anim.init || L.cloud.n === 0) {
      anim.cDisp = targetCentre;
      anim.sDisp = targetScale;
      if (L.cloud.n > 0) {
        const hi = L.cloud.n - 1;
        anim.headX = L.cloud.rawX[hi];
        anim.headY = lagMul === 2 ? L.cloud.rawZ[hi] : L.cloud.rawY[hi];
        anim.init = true;
      } else {
        anim.init = false;
        anim.pulse = 0;
        anim.lastKey = '';
      }
    } else {
      anim.cDisp = glide(anim.cDisp, targetCentre, 2.6, dt);
      anim.sDisp = glide(anim.sDisp, targetScale, 2.6, dt);
    }

    const centre = anim.cDisp;
    const scale = anim.sDisp > 1e-6 ? anim.sDisp : 60;
    const toU = (v: number) =>
      softCompress(((v - centre) / scale) * LORENZ_KNEE, LORENZ_KNEE, LORENZ_SOFT_LIMIT);
    const px = (v: number) => x0 + ((toU(v) + LORENZ_CAGE) / (2 * LORENZ_CAGE)) * size;
    const py = (v: number) =>
      y0 + size - ((toU(v) + LORENZ_CAGE) / (2 * LORENZ_CAGE)) * size;

    setChartFont(ctx, 10, 'number', 500);
    ctx.lineWidth = 1;

    if (L.showGrid) {
      const step = niceStep(2 * scale);
      ctx.strokeStyle = c.grid;
      ctx.fillStyle = c.muted;
      const first = Math.ceil((centre - scale) / step) * step;
      for (let v = first; v <= centre + scale; v += step) {
        const gx = Math.round(px(v)) + 0.5;
        const gy = Math.round(py(v)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(gx, y0);
        ctx.lineTo(gx, y0 + size);
        ctx.moveTo(x0, gy);
        ctx.lineTo(x0 + size, gy);
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(String(v), gx, y0 + size + 4);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(v), x0 - 6, gy);
      }
      ctx.strokeStyle = c.neutral;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, y0 + size);
      ctx.lineTo(x0 + size, y0);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = c.gridStrong;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, size - 1, size - 1);

    setChartFont(ctx, 10, 'body', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const plain = L.lens === 'INTUITIVE';
    ctx.fillText(plain ? 'this beat gap (ms)' : 'RRₙ (ms)', x0 + size / 2, height - 2);
    ctx.save();
    ctx.translate(12, y0 + size / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'middle';
    ctx.fillText(
      plain
        ? `${lagMul === 2 ? 'two gaps' : 'one gap'} later (ms)`
        : `RRₙ₊${lagMul === 2 ? '₂' : ''}τ (ms)`,
      0,
      0
    );
    ctx.restore();

    // Ghost comparison baseline
    const g = L.ghost;
    if (g) {
      ctx.fillStyle = fade(c.neutral, 0.4);
      const gn = Math.max(0, g.rr.length - 2 * g.tau);
      for (let i = 0; i < gn; i++) {
        ctx.beginPath();
        ctx.arc(px(g.rr[i]), py(g.rr[i + lagMul * g.tau]), 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const cloud = L.cloud;
    const n = cloud.n;
    if (n === 0) {
      ctx.fillStyle = c.muted;
      setChartFont(ctx, 11, 'body', 500);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        plain ? 'Waiting for heartbeats...' : 'Awaiting RR delay vectors...',
        x0 + size / 2,
        y0 + size / 2
      );
      return;
    }

    // Smooth head glide on beat arrival (suppress beat pulse on view-tab / settings change)
    const hi = n - 1;
    const targetHeadX = cloud.rawX[hi];
    const targetHeadY = lagMul === 2 ? cloud.rawZ[hi] : cloud.rawY[hi];
    const scopeKey = `${L.settingsKey}|${lagMul}`;
    const headKey = `${scopeKey}|${n}|${targetHeadX}|${targetHeadY}`;
    if (anim.lastKey !== headKey) {
      if (anim.lastKey !== '' && anim.lastKey.startsWith(`${scopeKey}|`)) {
        anim.pulse = 1;
      }
      anim.lastKey = headKey;
    }
    anim.headX = glide(anim.headX, targetHeadX, 9.5, dt);
    anim.headY = glide(anim.headY, targetHeadY, 9.5, dt);
    if (anim.pulse > 0.005) {
      anim.pulse = Math.max(0, anim.pulse - dt * 2.2);
    }

    if (L.showRibbon && n > 1) {
      ctx.strokeStyle = fade(c.heart, 0.25);
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const vx = i === hi ? anim.headX : cloud.rawX[i];
        const vy = i === hi ? anim.headY : lagMul === 2 ? cloud.rawZ[i] : cloud.rawY[i];
        const cx = px(vx);
        const cy = py(vy);
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    for (let i = 0; i < n; i++) {
      const vx = i === hi ? anim.headX : cloud.rawX[i];
      const vy = i === hi ? anim.headY : lagMul === 2 ? cloud.rawZ[i] : cloud.rawY[i];
      const age = n > 1 ? i / (n - 1) : 1;
      const baseHex = pointColorHex(cloud, i, L.colorMode, L.infoFlow, c);
      ctx.fillStyle = fade(baseHex, 0.35 + 0.65 * age);
      ctx.beginPath();
      ctx.arc(px(vx), py(vy), i === hi ? 3.2 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active head ring with gentle beat-arrival pulse
    const headPx = px(anim.headX);
    const headPy = py(anim.headY);
    if (anim.pulse > 0.01) {
      ctx.strokeStyle = fade(c.heart, anim.pulse * 0.5);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(headPx, headPy, 5.5 + (1 - anim.pulse) * 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = c.heart;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(headPx, headPy, 5.5, 0, Math.PI * 2);
    ctx.stroke();

    // Interactive hover probe
    const hover = hover2dRef.current;
    if (hover) {
      const hit = findNearestProjectedPoint(
        cloud,
        lagMul,
        { centre, scale },
        { x0, y0, size },
        hover.x,
        hover.y,
        20,
        L.infoFlow
      );
      if (hit) {
        ctx.strokeStyle = c.cursor;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hit.px, y0);
        ctx.lineTo(hit.px, y0 + size);
        ctx.moveTo(x0, hit.py);
        ctx.lineTo(x0 + size, hit.py);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = c.ink;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(hit.px, hit.py, 6, 0, Math.PI * 2);
        ctx.stroke();

        const line1 = plain
          ? `Gap ${Math.round(hit.rrA)} ms -> ${Math.round(hit.rrB)} ms`
          : `RRₙ ${Math.round(hit.rrA)} ms · RRₙ₊${lagMul === 2 ? '₂' : ''}τ ${Math.round(hit.rrB)} ms`;
        const parts: string[] = [];
        if (hit.alphaI !== null) {
          parts.push(plain ? `density ${hit.alphaI.toFixed(2)}` : `αᵢ ${hit.alphaI.toFixed(2)}`);
        }
        if (hit.deltaI !== null) {
          parts.push(
            plain
              ? hit.deltaI >= 0
                ? 'pushing out'
                : 'settling in'
              : `Δᵢ ${hit.deltaI >= 0 ? '+' : ''}${hit.deltaI.toFixed(2)} b`
          );
        }
        if (hit.isOutlier) parts.push(plain ? 'far-out beat' : 'compressed outlier');
        const line2 = parts.join(' · ');

        setChartFont(ctx, 10, 'number', 500);
        const w1 = ctx.measureText(line1).width;
        const w2 = line2 ? ctx.measureText(line2).width : 0;
        const boxW = Math.max(w1, w2) + 14;
        const boxH = line2 ? 34 : 20;
        const bx = Math.max(6, Math.min(width - boxW - 6, hit.px + 10));
        const by = Math.max(6, Math.min(height - boxH - 6, hit.py - boxH - 8));

        ctx.fillStyle = c.tipBg;
        ctx.strokeStyle = c.tipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = c.ink;
        ctx.fillText(line1, bx + 7, by + 5);
        if (line2) {
          ctx.fillStyle = c.muted;
          ctx.fillText(line2, bx + 7, by + 19);
        }
      }
    }
  }, []);

  // ── 60 fps Diagnostic Curve Canvas (SpectrumFluid + traceMonotoneSpline on real Takens curves) ──
  const drawCurves = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { curves: cur, curveTab: tab, lens: curLens, hasSignal } = curvesLiveRef.current;
    const c = getChartColors();
    const plain = curLens === 'INTUITIVE';

    ctx.fillStyle = c.surface;
    ctx.fillRect(0, 0, width, height);

    const padL = 42;
    const padR = 14;
    const padT = 18;
    const padB = 22;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);

    let rawX: number[] = [];
    let rawY: number[] = [];
    let accent = c.heart;
    let xCaption = '';
    let yCaption = '';
    let slopeBadge = '';

    if (cur.ready) {
      if (tab === 'gp' && cur.gpLogR.length >= 2) {
        rawX = cur.gpLogR;
        rawY = cur.gpLogC;
        accent = c.heart;
        xCaption = plain ? 'neighborhood size (log scale)' : 'ln r (pair radius)';
        yCaption = plain ? 'density' : 'ln C(r)';
        slopeBadge =
          cur.d2Slope !== null
            ? plain
              ? `complexity slope ${cur.d2Slope.toFixed(1)} · fit ${Math.round(cur.d2R2 * 100)}%`
              : `slope D₂ = ${cur.d2Slope.toFixed(2)} · R² = ${cur.d2R2.toFixed(2)}`
            : '';
      } else if (tab === 'ami' && cur.amiLags.length >= 2) {
        rawX = cur.amiLags;
        rawY = cur.amiValues;
        accent = c.heart;
        xCaption = plain ? 'beat gap (beats)' : 'lag τ (beats)';
        yCaption = plain ? 'overlap' : 'AMI (nats)';
        slopeBadge = plain
          ? `selected gap ${cur.chosenTau} ${cur.chosenTau === 1 ? 'beat' : 'beats'}`
          : `selected τ = ${cur.chosenTau} ${cur.chosenTau === 1 ? 'beat' : 'beats'}`;
      } else if (tab === 'lle' && cur.lleSteps.length >= 2) {
        rawX = cur.lleSteps;
        rawY = cur.lleCurve;
        accent = c.heartSoft;
        xCaption = plain ? 'beats ahead' : 'steps k (beats)';
        yCaption = plain ? 'spread' : '⟨ln d(k)⟩';
        slopeBadge =
          cur.lleSlope !== null
            ? plain
              ? `drift rate ${cur.lleSlope.toFixed(2)} / beat`
              : `initial slope λ₁ = ${cur.lleSlope.toFixed(2)} / beat`
            : '';
      }
    }

    const fluid = curveFluidRef.current;
    fluid.floor = tab === 'ami' ? 0 : undefined;

    if (!cur.ready || rawX.length < 2) {
      fluid.reset();
      ctx.strokeStyle = c.gridStrong;
      ctx.strokeRect(padL + 0.5, padT + 0.5, plotW - 1, plotH - 1);
      ctx.fillStyle = c.muted;
      setChartFont(ctx, 11, 'body', 500);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        hasSignal
          ? plain
            ? 'Gathering 64 heartbeats to draw this curve...'
            : 'Calibrating: scaling, AMI, and divergence curves appear at 64 clean beats.'
          : plain
            ? 'Waiting for heartbeats...'
            : 'Awaiting live RR intervals...',
        padL + plotW / 2,
        padT + plotH / 2
      );
      return;
    }

    fluid.step(rawX, rawY, dt);
    const n = Math.min(fluid.values.length, 32);
    if (n < 2) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const fx = fluid.freqs[i];
      const fy = fluid.values[i];
      if (fx < minX) minX = fx;
      if (fx > maxX) maxX = fx;
      if (fy < minY) minY = fy;
      if (fy > maxY) maxY = fy;
    }
    if (tab === 'ami') minY = 0;
    const spanX = Math.max(1e-6, maxX - minX);
    const spanY = Math.max(1e-4, (maxY - minY) * 1.15);
    const yLo = tab === 'ami' ? 0 : minY - spanY * 0.08;
    const yHi = yLo + spanY;

    const mapX = (v: number) => padL + ((v - minX) / spanX) * plotW;
    const mapY = (v: number) => padT + plotH - ((v - yLo) / Math.max(1e-6, yHi - yLo)) * plotH;

    // Subtle horizontal grid
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    for (let g = 0; g <= 2; g++) {
      const gy = Math.round(padT + (plotH * g) / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = c.gridStrong;
    ctx.strokeRect(padL + 0.5, padT + 0.5, plotW - 1, plotH - 1);

    const buf = curveDrawBufRef.current;
    for (let i = 0; i < n; i++) {
      buf.xs[i] = mapX(fluid.freqs[i]);
      buf.ys[i] = mapY(fluid.values[i]);
    }

    // Soft area fill under monotone spline
    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, buf.xs, buf.ys, n, false);
    ctx.lineTo(buf.xs[n - 1], padT + plotH);
    ctx.lineTo(buf.xs[0], padT + plotH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, fade(accent, 0.22));
    grad.addColorStop(1, fade(accent, 0));
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // Linear fit overlay for G-P scaling and selected lag marker for AMI
    if (tab === 'gp' && cur.d2Slope !== null && n >= 2) {
      const x0 = fluid.freqs[0];
      const x1 = fluid.freqs[n - 1];
      let mx = 0;
      let my = 0;
      for (let i = 0; i < n; i++) {
        mx += fluid.freqs[i];
        my += fluid.values[i];
      }
      mx /= n;
      my /= n;
      const b0 = my - cur.d2Slope * mx;
      ctx.strokeStyle = c.neutral;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mapX(x0), mapY(cur.d2Slope * x0 + b0));
      ctx.lineTo(mapX(x1), mapY(cur.d2Slope * x1 + b0));
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (tab === 'ami') {
      const tx = mapX(Math.max(minX, Math.min(maxX, cur.chosenTau)));
      ctx.strokeStyle = c.neutral;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(tx, padT);
      ctx.lineTo(tx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Smooth monotone cubic curve
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    traceMonotoneSpline(ctx, buf.xs, buf.ys, n, false);
    ctx.stroke();

    // Measured knot dots
    ctx.fillStyle = accent;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.arc(buf.xs[i], buf.ys[i], 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Labels
    setChartFont(ctx, 10, 'number', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(yHi.toFixed(1), padL - 5, padT + 4);
    ctx.fillText(yLo.toFixed(1), padL - 5, padT + plotH - 2);

    setChartFont(ctx, 10, 'body', 500);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = c.ink;
    ctx.fillText(yCaption, padL + 4, 3);

    if (slopeBadge) {
      setChartFont(ctx, 10, 'number', 600);
      ctx.textAlign = 'right';
      ctx.fillStyle = accent;
      ctx.fillText(slopeBadge, padL + plotW, 3);
    }

    setChartFont(ctx, 10, 'body', 500);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = c.muted;
    ctx.fillText(xCaption, padL + plotW / 2, height - 3);
  }, []);

  // ── Actions ───────────────────────────────────────────────────────────────
  const handleFreeze = () => {
    if (ghost) {
      if (ghost.persisted && quality.canPersistHardware) {
        clearSavedLorenzBaseline({ isConnected, isSimulating });
      }
      setGhost(null);
      flashNotice(
        isIntuitive ? 'Comparison outline cleared.' : 'Frozen phase-space baseline cleared.',
        'cyan'
      );
      return;
    }
    if (!quality.canFreezeBaseline) {
      flashNotice(
        quality.sqiGated
          ? isIntuitive
            ? 'Signal is noisy right now. Wait for steady beats before keeping an outline.'
            : 'SQI gate active: baseline capture paused until artifact rate drops below 20%.'
          : isIntuitive
            ? 'Collect at least 8 heartbeats before keeping an outline.'
            : 'Need at least 8 clean delay vectors to freeze a baseline.',
        'amber'
      );
      return;
    }

    const nowMs = Date.now();
    const sliceCopy = viewData.slice.slice();
    const saveRes = persistLorenzHardwareBaseline(
      { rr: sliceCopy, tau: displayTau, d2: summary.d2, savedAt: nowMs },
      {
        isConnected,
        isSimulating,
        sqiGated: quality.sqiGated,
        isStale: quality.isStale,
        ready: summary.ready
      }
    );

    setGhost({
      rr: sliceCopy,
      tau: displayTau,
      d2: summary.d2,
      savedAt: nowMs,
      persisted: saveRes.persisted,
      id: nowMs
    });

    if (saveRes.persisted) {
      flashNotice(
        isIntuitive
          ? 'Outline saved to this device for future sessions.'
          : 'Hardware attractor baseline persisted to local storage.',
        'cyan'
      );
    } else if (saveRes.reason === 'SIMULATING' || saveRes.reason === 'DISCONNECTED') {
      flashNotice(
        isIntuitive
          ? 'Outline kept for this session only (demo or offline mode does not save to disk).'
          : 'Session-only ghost captured (real connected hardware required to persist baselines).',
        'cyan'
      );
    } else if (saveRes.reason === 'WARMUP') {
      flashNotice(
        isIntuitive
          ? 'Outline kept for this session (saved automatically once 64 beats calibrate on live sensor).'
          : 'Session-only ghost captured during warmup (64 beats required for persistent hardware baseline).',
        'cyan'
      );
    }
  };

  const handleToggleLinkedPacer = () => {
    if (linkedPacerRunning) {
      if (onStopPacer) {
        onStopPacer();
      } else if (bridgeSnap?.onToggleRun) {
        bridgeSnap.onToggleRun();
      } else if (onOpenBreathPacer) {
        onOpenBreathPacer();
      }
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
      return;
    }
    if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
      return;
    }
    if (onOpenBreathPacer) {
      onOpenBreathPacer();
      return;
    }
    flashNotice(
      isIntuitive
        ? 'Open Breath Studio to start a 6 breaths/min pace guide.'
        : 'Unified Breath Pacer not mounted — open Breath Studio to pace at 6.0 breaths/min.',
      'cyan'
    );
  };

  const handleToggleAudio = useCallback(() => {
    if (lorenzHarmonicAudio.isActive()) {
      lorenzHarmonicAudio.stop();
      return;
    }
    const started = lorenzHarmonicAudio.start();
    if (!started) {
      flashNotice(
        isIntuitive
          ? 'Global app audio is muted. Unmute master audio first to hear the rhythm chord.'
          : 'Master audio is muted — unmute global app audio to start Takens Attractor Audio.',
        'amber'
      );
    }
  }, [flashNotice, isIntuitive]);

  const handleSnapshot = () => {
    const modeTag = isSimulating
      ? ' [Simulated]'
      : !isConnected
        ? ' [Offline]'
        : ' [Live Hardware]';
    const lines = isIntuitive
      ? [
          `Heart Rhythm Shape · ${pointCloud.n} points${modeTag}`,
          summary.ready
            ? `Shape complexity ${summary.d2 !== null ? summary.d2.toFixed(1) : 'n/a'} · predictability ${Math.round(summary.predictability * 100)}% · ${new Date().toLocaleString()}`
            : `Gathering heartbeats (${Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS}) · ${new Date().toLocaleString()}`
        ]
      : [
          `Takens Phase-Space Attractor · m = 3 · τ = ${displayTau} · ${pointCloud.n} vectors${modeTag}`,
          summary.ready
            ? `D₂ ${summary.d2 !== null ? summary.d2.toFixed(2) : 'n/a'} · NPE ${summary.npe.toFixed(2)} · ${
                surrogate ? `IAAFT p = ${surrogate.pValue.toFixed(2)}` : 'surrogate pending'
              } · ${new Date().toLocaleString()}`
            : `Calibrating (${Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS} beats) · ${new Date().toLocaleString()}`
        ];
    if (view === '3d') {
      snapshotRef.current = canvas => downloadSnapshot(canvas, lines, true);
    } else {
      const canvas = stageWrapRef.current?.querySelector('canvas');
      if (canvas) downloadSnapshot(canvas, lines, isDarkMode);
    }
  };

  const handle2DPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    hover2dRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handle2DPointerLeave = () => {
    hover2dRef.current = null;
  };

  // ── Provenance & theme-calibrated Tri-Lens readouts ───────────────────────
  const empiricalProv = resolveLorenzProvenance('EMPIRICAL', isConnected, isSimulating);
  const modelProv = resolveLorenzProvenance('MODEL', isConnected, isSimulating);
  const exploratoryProv = resolveLorenzProvenance('EXPLORATORY', isConnected, isSimulating);

  const state = summary.state;
  const accent = stateAccent(state, chart);
  const pal = useMemo(() => buildLorenzLegendPalette(chart), [chart]);

  const d2Text = summary.ready && summary.d2 !== null ? summary.d2.toFixed(isIntuitive ? 1 : 2) : '--';
  const tauDisplayVal =
    summary.ready || typeof tauSetting === 'number' ? displayTau : '--';
  const tauUnit =
    summary.ready || typeof tauSetting === 'number'
      ? displayTau === 1
        ? 'beat'
        : 'beats'
      : undefined;

  const tauMethodLabel =
    !summary.ready && tauSetting === 'auto'
      ? `warming up (${Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS})`
      : summary.tauMethod === 'ami-minimum'
        ? 'AMI first minimum'
        : summary.tauMethod === 'acf-1/e'
          ? 'ACF 1/e crossing'
          : summary.tauMethod === 'no-dependence'
            ? 'no serial dependence'
            : summary.tauMethod === 'manual'
              ? 'manual override'
              : 'pending';

  const verdictAccent =
    verdict === 'DETECTED'
      ? chart.heart
      : verdict === 'POSSIBLE'
        ? chart.attention
        : chart.muted;

  const verdictValue = !summary.ready
    ? '--'
    : isIntuitive
      ? verdict === 'DETECTED'
        ? 'Yes'
        : verdict === 'POSSIBLE'
          ? 'Maybe'
          : verdict === 'NOT_DETECTED'
            ? 'Not seen'
            : 'Checking'
      : surrogate
        ? `p = ${surrogate.pValue.toFixed(2)}`
        : '--';

  const verdictSub = !summary.ready
    ? isIntuitive
      ? `starts at ${MIN_ANALYSIS_BEATS} beats`
      : `requires ${MIN_ANALYSIS_BEATS} clean beats`
    : quality.sqiGated
      ? isIntuitive
        ? 'paused while signal settles'
        : 'surrogate test paused (SQI gate)'
      : isIntuitive
        ? `vs ${SURROGATE_COUNT} scrambled look-alikes`
        : `IAAFT x${SURROGATE_COUNT} · ${
            verdict === 'DETECTED'
              ? 'confirmed twice'
              : verdict === 'POSSIBLE'
                ? 'single pass'
                : verdict === 'NOT_DETECTED'
                  ? 'not significant'
                  : 'running'
          }`;

  const specLabel = !quality.hasSignal
    ? isIntuitive
      ? 'Waiting for heartbeats'
      : 'Awaiting RR stream'
    : isIntuitive
      ? summary.ready
        ? `${summary.beatsUsed} heartbeats`
        : `Gathering heartbeats · ${Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS}`
      : summary.ready
        ? `m = 3 · τ = ${displayTau} · ${summary.beatsUsed} beats`
        : `Warming up · ${Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS} beats (preview τ = ${displayTau})`;

  const subtitle = isIntuitive
    ? `Each dot is three heartbeats in a row · ${STATE_LABEL.INTUITIVE[state]}`
    : `Delay embedding (RRₙ, RRₙ₊τ, RRₙ₊₂τ) · τ = ${summary.ready || typeof tauSetting === 'number' ? displayTau : '--'}`;

  const headerStatusText = !quality.hasSignal
    ? isIntuitive
      ? 'Waiting'
      : 'STANDBY'
    : quality.sqiGated
      ? isIntuitive
        ? 'Noisy'
        : 'SQI GATE'
      : !summary.ready
        ? `${Math.round(quality.warmupPct)}% cal`
        : STATE_LABEL[lens][state];

  const headerAccent = !quality.hasSignal
    ? chart.muted
    : quality.sqiGated
      ? chart.attention
      : accent;

  const intuitiveSummary = useMemo(
    () =>
      computeLorenzIntuitiveSummary({
        ready: summary.ready,
        state: summary.state,
        d2: summary.d2,
        predictability: summary.predictability,
        lle: summary.lle,
        netInfoFlow: localInfoFlow.netInfoFlow,
        infoFlowReady: localInfoFlow.ready,
        sqiGated: quality.sqiGated,
        isStale: quality.isStale,
        isDerivedRr
      }),
    [summary, localInfoFlow.netInfoFlow, localInfoFlow.ready, quality.sqiGated, quality.isStale, isDerivedRr]
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: '3D Rhythm Shape',
        empirical: 'Takens Phase-Space Attractor'
      }}
      subtitle={
        isIntuitive
          ? `Three heartbeats in a row folded into a living shape`
          : subtitle
      }
      icon={<Orbit className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />}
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
      headerContent={
        isIntuitive ? (
          <HeaderStatusReadout
            label="Clarity"
            value={intuitiveSummary.loopClarityPct !== null ? `${intuitiveSummary.loopClarityPct}%` : '--'}
            accentColor={headerAccent}
          />
        ) : (
          <HeaderStatusReadout value={headerStatusText} accentColor={headerAccent} />
        )
      }
      coachingPrefix={isIntuitive ? undefined : 'Phase Portrait'}
      coachingAccentColor={accent}
      coachingCue={isIntuitive ? undefined : COACHING[lens][state]}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => lorenzHarmonicAudio.stop(),
        onPreempt: () => lorenzHarmonicAudio.stop(),
        profileLabel: isIntuitive
          ? 'Heart Shape Calm Chord (162 Hz)'
          : 'Takens Attractor Convergent Chord (162 Hz)',
        tuningSummary: summary.ready && summary.d2 !== null
          ? `D2 ${summary.d2.toFixed(2)} · ${STATE_LABEL[lens][state]}`
          : isIntuitive
            ? 'Warming up'
            : 'Calibrating'
      }}
    >
      {isIntuitive ? (
        <LorenzIntuitiveBento
          ready={summary.ready}
          state={summary.state}
          d2={summary.d2}
          predictability={summary.predictability}
          lle={summary.lle}
          netInfoFlow={localInfoFlow.netInfoFlow}
          infoFlowReady={localInfoFlow.ready}
          beatsAvailable={quality.beatsAvailable}
          minBeats={MIN_ANALYSIS_BEATS}
          warmupPct={quality.warmupPct}
          hasSignal={quality.hasSignal}
          sqiGated={quality.sqiGated}
          isStale={quality.isStale}
          isDerivedRr={isDerivedRr}
          view={effectiveView}
          onChangeView={setView}
          colorMode={colorMode}
          onChangeColorMode={setColorMode}
          autoOrbit={autoOrbit}
          onToggleAutoOrbit={() => setAutoOrbit(v => !v)}
          hasGhost={Boolean(ghost)}
          canFreezeBaseline={quality.canFreezeBaseline}
          onToggleGhost={handleFreeze}
          pacerRunning={linkedPacerRunning}
          onTogglePacer={handleToggleLinkedPacer}
          audioActive={audioActive}
          onToggleAudio={handleToggleAudio}
          onSnapshot={handleSnapshot}
          specLabel={specLabel}
          onInit3D={handleInit}
          onDraw2D={draw2D}
          on2DPointerMove={handle2DPointerMove}
          on2DPointerLeave={handle2DPointerLeave}
          stageWrapRef={stageWrapRef}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <LorenzEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          isConnected={isConnected}
          quality={quality}
          summary={summary}
          statusNotice={statusNotice}
          linkedPacerRunning={linkedPacerRunning}
          linkedPhaseLabel={linkedPhaseLabel}
          linkedRateBpm={linkedRateBpm}
          stageWrapRef={stageWrapRef}
          view={view}
          onChangeView={setView}
          windowBeats={windowBeats}
          onChangeWindowBeats={setWindowBeats}
          tauSetting={tauSetting}
          onChangeTauSetting={setTauSetting}
          colorMode={colorMode}
          onChangeColorMode={setColorMode}
          showRibbon={showRibbon}
          onToggleRibbon={() => setShowRibbon(v => !v)}
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid(v => !v)}
          showCurves={showCurves}
          onToggleCurves={() => setShowCurves(v => !v)}
          autoOrbit={autoOrbit}
          onToggleAutoOrbit={() => setAutoOrbit(v => !v)}
          ghost={ghost}
          onFreeze={handleFreeze}
          onSnapshot={handleSnapshot}
          onToggleLinkedPacer={handleToggleLinkedPacer}
          curveTab={curveTab}
          onChangeCurveTab={setCurveTab}
          onInit3D={handleInit}
          onDraw2D={draw2D}
          onDrawCurves={drawCurves}
          on2DPointerMove={handle2DPointerMove}
          on2DPointerLeave={handle2DPointerLeave}
          specLabel={specLabel}
          pal={pal as unknown as Record<string, string>}
          pointCloud={pointCloud}
          empiricalProv={empiricalProv}
          modelProv={modelProv}
          exploratoryProv={exploratoryProv}
          d2Text={d2Text}
          tauDisplayVal={tauDisplayVal}
          tauUnit={tauUnit}
          tauMethodLabel={tauMethodLabel}
          verdict={verdict}
          verdictValue={verdictValue}
          verdictSub={verdictSub}
          verdictAccent={verdictAccent}
          surrogate={surrogate}
          accent={accent}
          localInfoFlow={localInfoFlow}
        />
      )}
    </ModuleWrapper>
  );
};
