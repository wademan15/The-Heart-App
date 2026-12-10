import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Activity,
  Box,
  Camera,
  Orbit,
  RotateCw,
  Snowflake,
  Spline,
  Square,
  Wind
} from 'lucide-react';
import { BreathPhase, LorenzMetrics, TakensInfoFlowMetrics } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { ThreeSceneHandles, ThreeStage } from '../shared/ThreeStage';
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
  SpectrumFluid,
  glide,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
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
  LORENZ_PALETTE_DARK,
  LORENZ_PALETTE_LIGHT,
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

const STATE_ACCENT_DARK: Record<TakensState, string> = {
  ORBIT: '#22d3ee',
  STRUCTURED: '#34d399',
  DIFFUSE: '#a78bfa',
  CALIBRATING: '#94a3b8'
};

const STATE_ACCENT_LIGHT: Record<TakensState, string> = {
  ORBIT: '#0891b2',
  STRUCTURED: '#059669',
  DIFFUSE: '#7c3aed',
  CALIBRATING: '#64748b'
};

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

const VERDICT_TOOLTIP =
  'Compares how predictable your real beats are against 19 look-alike series with the same spectrum and value distribution but no other structure. A pass means "not just filtered noise". A steady breathing rhythm passes too, so it is not proof of chaos. Shown as confirmed only after two passes in a row.';

const hexColor = (hex: string) => new THREE.Color(hex);

function niceStep(span: number): number {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500];
  for (const s of steps) if (span / s <= 5) return s;
  return 1000;
}

function downloadSnapshot(source: HTMLCanvasElement, lines: string[], isDarkMode: boolean) {
  const pad = Math.round(source.width * 0.02);
  const lineH = Math.max(18, Math.round(source.width * 0.022));
  const footer = lineH * lines.length + pad * 2;
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height + footer;
  const ctx = out.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = isDarkMode ? '#07090e' : '#f8fafc';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0);
  ctx.font = `${Math.round(lineH * 0.72)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    ctx.fillStyle = isDarkMode
      ? i === 0
        ? '#e2e8f0'
        : '#94a3b8'
      : i === 0
        ? '#0f172a'
        : '#475569';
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
    : typeof tauSetting === 'number'
      ? tauSetting
      : 1;
  const currentVectors = Math.max(0, Math.min(rr.length, windowBeats) - 2 * displayTau);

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
    const settingsKey = `${windowBeats}|${tauSetting}`;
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

    let a = analyzeTakens(rr, windowBeats, tauSetting);
    if (!a.ready) {
      c.analysed = false;
      curveFluidRef.current.reset();
      setCurves(EMPTY_CURVES);
      setSummary({
        ...EMPTY_SUMMARY,
        beatsAvailable: rr.length,
        tau: typeof tauSetting === 'number' ? tauSetting : a.tau,
        sdRR: a.sdRR
      });
      return;
    }

    if (tauSetting === 'auto') {
      const gated = tauGate.current.update(a.autoTau, !c.analysed);
      if (gated !== a.tau) a = analyzeTakens(rr, windowBeats, tauSetting, gated);
    }
    c.analysed = true;

    const nextState = a.d2.valid ? stateGate.current.update(a.d2.d2) : stateGate.current.state;
    setSummary({
      ready: true,
      beatsAvailable: a.beatsAvailable,
      beatsUsed: a.beatsUsed,
      tau: a.tau,
      tauMethod: tauSetting === 'auto' ? a.tauMethod : 'manual',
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
    windowBeats,
    tauSetting,
    isHidden,
    isPowered,
    quality.sqiGated,
    cancelSurrogate,
    resetLiveState
  ]);

  // ── Per-beat cached view data, Markov Info Flow, and precomputed point cloud ──
  const viewData = useMemo(() => {
    const slice = rr.length > windowBeats ? rr.slice(-windowBeats) : rr;
    if (slice.length < 2) frameRef.current = null;
    const frame = updateViewFrame(frameRef.current, slice);
    frameRef.current = slice.length >= 2 ? frame : null;
    return { slice, frame };
  }, [rr, windowBeats]);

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

  const version = `${signature}|${windowBeats}|${displayTau}|${colorMode}|${ghost?.id ?? 0}|${localInfoFlow.occupiedCells}`;
  const liveRef = useRef<LiveView>(null as unknown as LiveView);
  liveRef.current = {
    version,
    settingsKey: `${windowBeats}|${displayTau}`,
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
    view
  };

  const curvesLiveRef = useRef({ curves, curveTab, isDarkMode, lens, hasSignal: quality.hasSignal });
  curvesLiveRef.current = { curves, curveTab, isDarkMode, lens, hasSignal: quality.hasSignal };

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<((canvas: HTMLCanvasElement) => void) | null>(null);

  // ── 3D WebGL scene (precomputed point cloud, zero per-frame DSP) ──────────
  const handleInit = useCallback(({ scene, controls, isSoftwareGl }: ThreeSceneHandles) => {
    const cage = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(LORENZ_CAGE * 2, LORENZ_CAGE * 2, LORENZ_CAGE * 2)),
      new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.45 })
    );
    scene.add(cage);
    const diag = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-LORENZ_CAGE, -LORENZ_CAGE, -LORENZ_CAGE),
        new THREE.Vector3(LORENZ_CAGE, LORENZ_CAGE, LORENZ_CAGE)
      ]),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 })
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
    const trajGeo = makeGeo();
    const traj = new THREE.Line(
      trajGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 })
    );
    traj.frustumCulled = false;
    root.add(traj);

    const cloudGeo = makeGeo();
    const cloudPoints = new THREE.Points(
      cloudGeo,
      new THREE.PointsMaterial({
        size: 0.075,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        sizeAttenuation: true
      })
    );
    cloudPoints.frustumCulled = false;
    root.add(cloudPoints);

    const ghostGeo = new THREE.BufferGeometry();
    ghostGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(LORENZ_MAX_POINTS * 3), 3)
    );
    ghostGeo.setDrawRange(0, 0);
    const ghostCloud = new THREE.Points(
      ghostGeo,
      new THREE.PointsMaterial({
        size: 0.055,
        color: hexColor(LORENZ_PALETTE_DARK.ghost),
        transparent: true,
        opacity: 0.42,
        sizeAttenuation: true
      })
    );
    ghostCloud.frustumCulled = false;
    root.add(ghostCloud);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 20, 20),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.7,
        roughness: 0.3,
        metalness: 0.3
      })
    );
    head.visible = false;
    root.add(head);

    const tmp = new THREE.Color();
    let lastVersion = '';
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

    const rewrite = (L: LiveView) => {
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
      const rgb = cloud.rgbDark;

      for (let i = 0; i < n; i++) {
        const x = cloud.xs[i];
        const y = cloud.ys[i];
        const z = cloud.zs[i];
        tp.setXYZ(i, x, y, z);
        cp.setXYZ(i, x, y, z);
        const off = i * 3;
        tmp.setRGB(rgb[off] / 255, rgb[off + 1] / 255, rgb[off + 2] / 255, THREE.SRGBColorSpace);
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
        cage.visible = L.showGrid;
        diag.visible = L.showGrid;
        traj.visible = L.showRibbon;
        controls.autoRotate = L.autoOrbit && !isSoftwareGl;
        controls.autoRotateSpeed = 0.25;

        if (L.version !== lastVersion) {
          lastVersion = L.version;
          rewrite(L);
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

  // ── 60 fps 2D Phase-Slice Canvas (smooth frame & head glide + hover probe + Dark/Light) ──
  const draw2D = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const L = liveRef.current;
    const dark = L.isDarkMode;
    const lagMul: 1 | 2 = L.view === 'xz' ? 2 : 1;
    const pal = dark ? LORENZ_PALETTE_DARK : LORENZ_PALETTE_LIGHT;

    ctx.fillStyle = dark ? '#07090e' : '#f8fafc';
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

    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.lineWidth = 1;

    if (L.showGrid) {
      const step = niceStep(2 * scale);
      ctx.strokeStyle = dark ? 'rgba(51,65,85,0.55)' : 'rgba(148,163,184,0.38)';
      ctx.fillStyle = dark ? '#64748b' : '#475569';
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
      ctx.strokeStyle = dark ? 'rgba(100,116,139,0.6)' : 'rgba(100,116,139,0.5)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, y0 + size);
      ctx.lineTo(x0 + size, y0);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = dark ? 'rgba(71,85,105,0.9)' : 'rgba(148,163,184,0.85)';
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, size - 1, size - 1);

    ctx.fillStyle = dark ? '#94a3b8' : '#334155';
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
      ctx.fillStyle = dark ? 'rgba(167,139,250,0.40)' : 'rgba(124,58,237,0.28)';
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
      ctx.fillStyle = dark ? '#64748b' : '#475569';
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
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
      ctx.strokeStyle = dark ? 'rgba(34,211,238,0.24)' : 'rgba(2,132,199,0.22)';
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

    const rgb = dark ? cloud.rgbDark : cloud.rgbLight;
    for (let i = 0; i < n; i++) {
      const vx = i === hi ? anim.headX : cloud.rawX[i];
      const vy = i === hi ? anim.headY : lagMul === 2 ? cloud.rawZ[i] : cloud.rawY[i];
      const off = i * 3;
      ctx.fillStyle = `rgb(${rgb[off]},${rgb[off + 1]},${rgb[off + 2]})`;
      ctx.beginPath();
      ctx.arc(px(vx), py(vy), i === hi ? 3.2 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active head ring with gentle beat-arrival pulse
    const headPx = px(anim.headX);
    const headPy = py(anim.headY);
    if (anim.pulse > 0.01) {
      ctx.strokeStyle = pal.fresh;
      ctx.globalAlpha = anim.pulse * 0.5;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(headPx, headPy, 5.5 + (1 - anim.pulse) * 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = pal.fresh;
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
        ctx.strokeStyle = dark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hit.px, y0);
        ctx.lineTo(hit.px, y0 + size);
        ctx.moveTo(x0, hit.py);
        ctx.lineTo(x0 + size, hit.py);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = dark ? '#f8fafc' : '#0f172a';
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

        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const w1 = ctx.measureText(line1).width;
        const w2 = line2 ? ctx.measureText(line2).width : 0;
        const boxW = Math.max(w1, w2) + 14;
        const boxH = line2 ? 34 : 20;
        const bx = Math.max(6, Math.min(width - boxW - 6, hit.px + 10));
        const by = Math.max(6, Math.min(height - boxH - 6, hit.py - boxH - 8));

        ctx.fillStyle = dark ? 'rgba(11,14,23,0.94)' : 'rgba(255,255,255,0.96)';
        ctx.strokeStyle = dark ? 'rgba(148,163,184,0.45)' : 'rgba(15,23,42,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
        ctx.fillText(line1, bx + 7, by + 5);
        if (line2) {
          ctx.fillStyle = dark ? '#94a3b8' : '#475569';
          ctx.fillText(line2, bx + 7, by + 19);
        }
      }
    }
  }, []);

  // ── 60 fps Diagnostic Curve Canvas (SpectrumFluid + traceMonotoneSpline on real Takens curves) ──
  const drawCurves = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { curves: c, curveTab: tab, isDarkMode: dark, lens: curLens, hasSignal } =
      curvesLiveRef.current;
    const plain = curLens === 'INTUITIVE';

    ctx.fillStyle = dark ? '#070a10' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const padL = 42;
    const padR = 14;
    const padT = 18;
    const padB = 22;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);

    let rawX: number[] = [];
    let rawY: number[] = [];
    let accent = dark ? '#22d3ee' : '#0891b2';
    let xCaption = '';
    let yCaption = '';
    let slopeBadge = '';

    if (c.ready) {
      if (tab === 'gp' && c.gpLogR.length >= 2) {
        rawX = c.gpLogR;
        rawY = c.gpLogC;
        accent = dark ? '#22d3ee' : '#0891b2';
        xCaption = plain ? 'neighborhood size (log scale)' : 'ln r (pair radius)';
        yCaption = plain ? 'density' : 'ln C(r)';
        slopeBadge =
          c.d2Slope !== null
            ? plain
              ? `complexity slope ${c.d2Slope.toFixed(1)} · fit ${Math.round(c.d2R2 * 100)}%`
              : `slope D₂ = ${c.d2Slope.toFixed(2)} · R² = ${c.d2R2.toFixed(2)}`
            : '';
      } else if (tab === 'ami' && c.amiLags.length >= 2) {
        rawX = c.amiLags;
        rawY = c.amiValues;
        accent = dark ? '#34d399' : '#059669';
        xCaption = plain ? 'beat gap (beats)' : 'lag τ (beats)';
        yCaption = plain ? 'overlap' : 'AMI (nats)';
        slopeBadge = plain
          ? `selected gap ${c.chosenTau} ${c.chosenTau === 1 ? 'beat' : 'beats'}`
          : `selected τ = ${c.chosenTau} ${c.chosenTau === 1 ? 'beat' : 'beats'}`;
      } else if (tab === 'lle' && c.lleSteps.length >= 2) {
        rawX = c.lleSteps;
        rawY = c.lleCurve;
        accent = dark ? '#a78bfa' : '#7c3aed';
        xCaption = plain ? 'beats ahead' : 'steps k (beats)';
        yCaption = plain ? 'spread' : '⟨ln d(k)⟩';
        slopeBadge =
          c.lleSlope !== null
            ? plain
              ? `drift rate ${c.lleSlope.toFixed(2)} / beat`
              : `initial slope λ₁ = ${c.lleSlope.toFixed(2)} / beat`
            : '';
      }
    }

    const fluid = curveFluidRef.current;
    fluid.floor = tab === 'ami' ? 0 : undefined;

    if (!c.ready || rawX.length < 2) {
      fluid.reset();
      ctx.strokeStyle = dark ? 'rgba(51,65,85,0.45)' : 'rgba(148,163,184,0.4)';
      ctx.strokeRect(padL + 0.5, padT + 0.5, plotW - 1, plotH - 1);
      ctx.fillStyle = dark ? '#64748b' : '#475569';
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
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
    ctx.strokeStyle = dark ? 'rgba(51,65,85,0.42)' : 'rgba(148,163,184,0.34)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 2; g++) {
      const gy = Math.round(padT + (plotH * g) / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = dark ? 'rgba(71,85,105,0.75)' : 'rgba(148,163,184,0.75)';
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
    grad.addColorStop(0, `${accent}33`);
    grad.addColorStop(1, `${accent}04`);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // Linear fit overlay for G-P scaling and initial Rosenstein divergence
    if (tab === 'gp' && c.d2Slope !== null && n >= 2) {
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
      const b0 = my - c.d2Slope * mx;
      ctx.strokeStyle = dark ? 'rgba(251,191,36,0.75)' : 'rgba(217,119,6,0.85)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mapX(x0), mapY(c.d2Slope * x0 + b0));
      ctx.lineTo(mapX(x1), mapY(c.d2Slope * x1 + b0));
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (tab === 'ami') {
      const tx = mapX(Math.max(minX, Math.min(maxX, c.chosenTau)));
      ctx.strokeStyle = dark ? 'rgba(251,191,36,0.8)' : 'rgba(217,119,6,0.85)';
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
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(yHi.toFixed(1), padL - 5, padT + 4);
    ctx.fillText(yLo.toFixed(1), padL - 5, padT + plotH - 2);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = dark ? '#cbd5e1' : '#334155';
    ctx.fillText(yCaption, padL + 4, 3);

    if (slopeBadge) {
      ctx.textAlign = 'right';
      ctx.fillStyle = accent;
      ctx.fillText(slopeBadge, padL + plotW, 3);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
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
  const accent = isDarkMode ? STATE_ACCENT_DARK[state] : STATE_ACCENT_LIGHT[state];
  const pal = isDarkMode ? LORENZ_PALETTE_DARK : LORENZ_PALETTE_LIGHT;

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
      ? isDarkMode
        ? '#34d399'
        : '#059669'
      : verdict === 'POSSIBLE'
        ? isDarkMode
          ? '#fbbf24'
          : '#d97706'
        : isDarkMode
          ? '#94a3b8'
          : '#64748b';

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
    ? isDarkMode
      ? '#94a3b8'
      : '#64748b'
    : quality.sqiGated
      ? isDarkMode
        ? '#fbbf24'
        : '#d97706'
      : accent;

  const legendMuted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const swatch = (hex: string) => (
    <span
      className="inline-block w-2 h-2 rounded-full align-middle mr-1 shrink-0"
      style={{ backgroundColor: hex }}
      aria-hidden="true"
    />
  );

  const infoAccentViolet = isDarkMode ? '#a78bfa' : '#7c3aed';
  const infoAccentCyan = isDarkMode ? '#22d3ee' : '#0891b2';
  const infoAccentRose = isDarkMode ? '#fb7185' : '#e11d48';
  const infoAccentTeal = isDarkMode ? '#2dd4bf' : '#0d9488';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Heart Rhythm Shape',
        empirical: 'Takens Phase-Space Attractor'
      }}
      subtitle={subtitle}
      icon={<Orbit className="w-4 h-4 text-cyan-400" />}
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
      headerContent={<HeaderStatusReadout value={headerStatusText} accentColor={headerAccent} />}
      coachingPrefix={isIntuitive ? 'Heart Shape' : 'Phase Portrait'}
      coachingAccentColor={accent}
      coachingCue={COACHING[lens][state]}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => lorenzHarmonicAudio.stop(),
        onPreempt: () => lorenzHarmonicAudio.stop(),
        profileLabel: isIntuitive
          ? 'Heart Shape Calm Chord (162 Hz)'
          : 'Takens Attractor Convergent Chord (162 Hz)',
        tuningSummary: summary.ready && summary.d2 !== null
          ? `D₂ ${summary.d2.toFixed(2)} · ${STATE_LABEL[lens][state]}`
          : isIntuitive
            ? 'Warming up'
            : 'Calibrating'
      }}
    >
      <div className="flex flex-col gap-3 min-w-0">
        {/* Signal Quality Gate Notice (connected hardware strap only) */}
        {quality.sqiGated && isConnected && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words">
              {isIntuitive
                ? 'Signal noise detected — adjust your sensor and stay still briefly. Shape updates and saved outlines are paused until beats settle.'
                : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — state transitions, IAAFT surrogate checks, and hardware baseline saves are paused until clean NN returns.'}
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {quality.effectiveArtifactRate > 0
                ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts`
                : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Stale Signal Notice (>8 s since last beat) */}
        {quality.isStale && !quality.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/75 text-slate-300'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            <span className="leading-snug break-words">
              {isIntuitive
                ? 'Heartbeat stream paused — check strap contact or restart the feed to resume tracking.'
                : 'Heartbeat feed stalled (>8 s without new RR interval) — state transitions and baseline saves paused.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">Stale stream</span>
          </div>
        )}

        {/* Transient status notice (mute warning, baseline persistence status, pacer hint) */}
        {statusNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 text-[11px] leading-snug break-words ${
              statusNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-400 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-950/25 text-cyan-200'
                  : 'border-cyan-400 bg-cyan-50 text-cyan-900'
            }`}
          >
            {statusNotice.text}
          </div>
        )}

        {/* Explicit Warmup Progress Strip (never display misleading zeros before 64 clean beats) */}
        {quality.hasSignal && !summary.ready && !quality.sqiGated && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${
              isDarkMode
                ? 'border-slate-800 bg-slate-900/50'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {isIntuitive
                  ? `Gathering heartbeats — ${quality.beatsRemaining} more until the full shape score unlocks`
                  : `Calibrating Takens embedding — ${quality.beatsRemaining} beats remaining for D₂, auto-τ, λ₁ & IAAFT test`}
              </span>
              <span
                className={`font-mono tabular-nums text-[10px] shrink-0 ${
                  isDarkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                {Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)} / {MIN_ANALYSIS_BEATS} beats
              </span>
            </div>
            <div
              className={`h-1.5 w-full rounded-full overflow-hidden ${
                isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
              }`}
            >
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, quality.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Linked Central Breath Pacer Status Strip (visible only when unified pacer is running) */}
        {linkedPacerRunning && (
          <div
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-200'
                : 'border-emerald-400/70 bg-emerald-50 text-emerald-900'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <Wind size={12} className="shrink-0" />
              <span className="font-semibold">
                {isIntuitive ? 'Breathing Guide Active' : 'Linked Breath Pacer'}
              </span>
              {linkedPhaseLabel && (
                <>
                  <span className="opacity-50" aria-hidden="true">·</span>
                  <span className="font-mono">{linkedPhaseLabel}</span>
                </>
              )}
              {linkedRateBpm !== null && (
                <>
                  <span className="opacity-50" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{linkedRateBpm.toFixed(1)} /min</span>
                </>
              )}
            </div>
            <span className="text-[10px] opacity-80">
              {isIntuitive
                ? 'Watch the cloud fold into a smooth loop'
                : 'Driving respiratory entrainment toward a 1D limit cycle'}
            </span>
          </div>
        )}

        {/* Primary 3D / 60 fps 2D Viewport (Focus Theater visibility-aware: isMinimized={isHidden}) */}
        <div ref={stageWrapRef} className="min-w-0">
          {view === '3d' ? (
            <ThreeStage
              onInit={handleInit}
              cameraPosition={[3.4, 2.5, 3.8]}
              cameraTarget={[0, 0, 0]}
              autoRotate={false}
              autoRotateSpeed={0.25}
              isMinimized={isHidden}
              isPowered={isPowered}
              heightClass="h-80"
              specLabel={specLabel}
            />
          ) : (
            <div
              className={`rounded-xl overflow-hidden border ${
                isDarkMode
                  ? 'border-slate-800/80 bg-[#07090e]'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              {/* Non-overlapping 2D header strip so spec never covers upper-right high-RR points */}
              <div
                className={`px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
                  isDarkMode
                    ? 'border-slate-800/80 bg-[#0b0e17] text-slate-300'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <span className="leading-snug break-words">
                  {view === 'xz'
                    ? isIntuitive
                      ? 'Flat slice: this gap vs two gaps later'
                      : '2D Delay Slice · RRₙ × RRₙ₊₂τ'
                    : isIntuitive
                      ? 'Flat slice: this gap vs next gap'
                      : '2D Delay Slice · RRₙ × RRₙ₊τ'}
                </span>
                <span
                  className={`tabular-nums leading-snug break-words ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  {specLabel} · {isIntuitive ? 'Hover a dot to inspect' : 'Hover vector to inspect'}
                </span>
              </div>
              <div
                className="relative w-full h-72 cursor-crosshair"
                onPointerMove={handle2DPointerMove}
                onPointerLeave={handle2DPointerLeave}
              >
                <CanvasStage
                  onDraw={draw2D}
                  mode="continuous"
                  maxFps={60}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel={
                    isIntuitive
                      ? 'Flat view of the heart rhythm shape'
                      : 'Two-dimensional slice of the Takens delay embedding'
                  }
                />
              </div>
            </div>
          )}
        </div>

        {/* Interactive Controls Strip (below viewport so 3D shape stays above the fold on mobile) */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<LorenzViewMode>
                options={[
                  { value: '3d', label: '3D' },
                  { value: 'xy', label: isIntuitive ? 'Flat: next' : 'RRₙ × RRₙ₊τ' },
                  { value: 'xz', label: isIntuitive ? 'Flat: two on' : 'RRₙ × RRₙ₊₂τ' }
                ]}
                value={view}
                onChange={setView}
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'How to view the shape' : 'Phase-space projection'}
              />
              <ActionSegmentedControl<TakensWindow>
                options={[
                  { value: 64, label: '64' },
                  { value: 128, label: '128' },
                  { value: 256, label: isIntuitive ? '256 beats' : '256 beats' }
                ]}
                value={windowBeats}
                onChange={setWindowBeats}
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'How many heartbeats to show' : 'Window length in beats'}
              />
              <ActionSegmentedControl<TauSetting>
                options={[
                  { value: 'auto', label: isIntuitive ? 'Gap: auto' : 'τ auto' },
                  { value: 1, label: '1' },
                  { value: 2, label: '2' },
                  { value: 3, label: '3' }
                ]}
                value={tauSetting}
                onChange={setTauSetting}
                isDarkMode={isDarkMode}
                ariaLabel={
                  isIntuitive
                    ? 'How many beats apart each corner of a dot is'
                    : 'Embedding delay in beats'
                }
              />
              <ActionSegmentedControl<LorenzColorMode>
                options={[
                  { value: 'infoFlow', label: isIntuitive ? 'Flow' : 'Markov Δᵢ' },
                  { value: 'scalingAlpha', label: isIntuitive ? 'Density' : 'Scaling αᵢ' },
                  { value: 'age', label: isIntuitive ? 'Time' : 'Age' },
                  { value: 'accel', label: isIntuitive ? 'Speed' : 'Accel' }
                ]}
                value={colorMode}
                onChange={setColorMode}
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'How dots are coloured' : 'Point colouring'}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={linkedPacerRunning}
                onClick={handleToggleLinkedPacer}
                icon={linkedPacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                label={
                  linkedPacerRunning
                    ? isIntuitive
                      ? 'Stop Guide'
                      : 'Stop Pacer'
                    : isIntuitive
                      ? 'Slow Breath 6/m'
                      : '6/m Pacer'
                }
                accent="emerald"
                title={
                  linkedPacerRunning
                    ? 'Stop the unified Breath Pacer'
                    : 'Start the unified Breath Pacer at 6.0 breaths/min to draw the cloud into a limit cycle'
                }
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showRibbon}
                onClick={() => setShowRibbon(v => !v)}
                icon={<Spline size={12} />}
                label="Path"
                title="Connect the beats in order"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showGrid}
                onClick={() => setShowGrid(v => !v)}
                icon={<Box size={12} />}
                label={isIntuitive ? 'Guide' : 'Frame'}
                title={
                  isIntuitive
                    ? 'Show a box and a line where neighbouring beats are equal'
                    : 'Reference frame and identity line'
                }
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showCurves}
                onClick={() => setShowCurves(v => !v)}
                icon={<Activity size={12} />}
                label={isIntuitive ? 'Curves' : 'Diagnostics'}
                accent="cyan"
                title={
                  isIntuitive
                    ? 'Show or hide live shape curves'
                    : 'Toggle Grassberger-Procaccia scaling, AMI delay, and Rosenstein divergence curves'
                }
                isDarkMode={isDarkMode}
              />
              {view === '3d' && (
                <ActionToggleButton
                  active={autoOrbit}
                  onClick={() => setAutoOrbit(v => !v)}
                  icon={<RotateCw size={12} />}
                  label="Slow orbit"
                  accent="amber"
                  title="Slowly rotate the 3D view (off by default)"
                  isDarkMode={isDarkMode}
                />
              )}
              <ActionToggleButton
                active={!!ghost}
                onClick={handleFreeze}
                icon={<Snowflake size={12} />}
                label={
                  ghost
                    ? isIntuitive
                      ? 'Clear outline'
                      : 'Clear baseline'
                    : isIntuitive
                      ? 'Keep outline'
                      : 'Freeze baseline'
                }
                accent="violet"
                title={
                  isIntuitive
                    ? 'Keep the current shape as a faint outline to compare against'
                    : 'Freeze current attractor as a ghost overlay (persists on real connected hardware only)'
                }
                disabled={!ghost && !quality.canFreezeBaseline}
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                onClick={handleSnapshot}
                icon={<Camera size={12} />}
                label="PNG"
                title={isIntuitive ? 'Save a picture of this view' : 'Save a snapshot of the current view'}
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Tri-Lens Legend */}
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${legendMuted}`}>
          {colorMode === 'infoFlow' ? (
            isIntuitive ? (
              <>
                <span>{swatch(pal.creationHi)}pushing outward (stirring)</span>
                <span>{swatch(pal.dissipHi)}settling back (calming)</span>
                <span>{swatch(pal.neutralHi)}neutral</span>
              </>
            ) : (
              <>
                <span>{swatch(pal.creationHi)}creation (+Δᵢ perturbation)</span>
                <span>{swatch(pal.dissipHi)}dissipation (−Δᵢ relaxation)</span>
                <span>{swatch(pal.neutralHi)}neutral</span>
              </>
            )
          ) : colorMode === 'scalingAlpha' ? (
            isIntuitive ? (
              <>
                <span>{swatch(pal.alphaCore)}tight main core</span>
                <span>{swatch(pal.alphaEdge)}outer edge</span>
                <span>{swatch(pal.alphaEctopicLo)}isolated outlier beats</span>
              </>
            ) : (
              <>
                <span>{swatch(pal.alphaCore)}sinus core (high αᵢ)</span>
                <span>{swatch(pal.alphaEdge)}edge manifold</span>
                <span>{swatch(pal.alphaEctopicLo)}ectopic / sparse cluster (αᵢ &lt; 0.85)</span>
              </>
            )
          ) : colorMode === 'age' ? (
            <>
              <span>{swatch(pal.old)}older</span>
              <span>{swatch(pal.mid)}recent</span>
              <span>{swatch(pal.fresh)}newest</span>
            </>
          ) : (
            <>
              <span>{swatch(pal.accel)}heart speeding up</span>
              <span>{swatch(pal.decel)}heart slowing down</span>
              <span>{swatch(pal.steady)}steady</span>
            </>
          )}
          {ghost && (
            <span>
              {swatch(pal.ghost)}
              {isIntuitive ? 'kept outline' : ghost.persisted ? 'saved baseline' : 'session baseline'}
              {ghost.d2 !== null && !isIntuitive ? ` (D₂ ${ghost.d2.toFixed(2)})` : ''}
            </span>
          )}
          {pointCloud.outlierCount > 0 && (
            <span>
              {swatch(pal.outlier)}
              {pointCloud.outlierCount} far-out {pointCloud.outlierCount === 1 ? 'point' : 'points'} drawn closer in
            </span>
          )}
        </div>

        {/* Optional 60 fps Phase Diagnostic Curve Strip (SpectrumFluid + traceMonotoneSpline) */}
        {showCurves && (
          <div
            className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${
              isDarkMode
                ? 'border-slate-800/80 bg-[#070a10]'
                : 'border-slate-200 bg-slate-50/90'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <span
                className={`text-[11px] font-semibold leading-snug break-words ${
                  isDarkMode ? 'text-slate-200' : 'text-slate-800'
                }`}
              >
                {isIntuitive
                  ? 'Live Shape Curves'
                  : 'Takens Embedding Diagnostic Curves'}
              </span>
              <ActionSegmentedControl<LorenzCurveTab>
                options={[
                  { value: 'gp', label: isIntuitive ? 'Complexity fit' : 'G-P Scaling D₂' },
                  { value: 'ami', label: isIntuitive ? 'Best gap' : 'AMI Delay τ' },
                  { value: 'lle', label: isIntuitive ? 'Path drift' : 'Divergence λ₁' }
                ]}
                value={curveTab}
                onChange={setCurveTab}
                isDarkMode={isDarkMode}
                ariaLabel="Diagnostic curve selector"
              />
            </div>
            <div className="h-28 w-full rounded-lg overflow-hidden">
              <CanvasStage
                onDraw={drawCurves}
                mode="continuous"
                maxFps={60}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Live phase-space diagnostic curve"
              />
            </div>
          </div>
        )}

        {/* Primary Telemetry Grid with Honest Provenance & Dual-Lens Parity */}
        <div
          className={`grid grid-cols-2 gap-2 sm:gap-2.5 min-w-0 ${
            isIntuitive ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
          }`}
        >
          <MetricReadout
            label={isIntuitive ? 'Shape complexity' : 'Correlation dim D₂'}
            value={d2Text}
            provenance={empiricalProv}
            sublabel={
              isIntuitive
                ? '1 = clean loop · 3 = cloud'
                : summary.ready
                  ? `G-P fit R² ${summary.d2R2.toFixed(2)} · N = ${summary.beatsUsed}`
                  : `Grassberger-Procaccia · min ${MIN_ANALYSIS_BEATS} beats`
            }
            tooltip={
              isIntuitive
                ? 'How tangled the shape is. A clean loop is near 1; a fuzzy cloud is near 3. Random noise sits around 2.6.'
                : 'Correlation dimension of the 3-dimensional delay embedding, a finite-sample estimate. It cannot exceed 3, and pure noise reads about 2.6 to 2.7.'
            }
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Echo gap' : 'Delay τ'}
            value={tauDisplayVal}
            unit={tauUnit}
            provenance={tauSetting === 'auto' ? empiricalProv : modelProv}
            sublabel={
              isIntuitive
                ? summary.ready || typeof tauSetting === 'number'
                  ? 'spacing that best unfolds the shape'
                  : `finding best spacing (${Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS})`
                : tauMethodLabel
            }
            tooltip={
              isIntuitive
                ? 'Each dot uses three heartbeats. This is how many beats apart they are. Auto picks the spacing that spreads the shape out best.'
                : 'How many beats apart the three coordinates of each point are. Auto picks the first minimum of the average mutual information.'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Predictability' : 'Prediction error'}
            value={
              summary.ready
                ? isIntuitive
                  ? Math.round(summary.predictability * 100)
                  : summary.npe.toFixed(2)
                : '--'
            }
            unit={summary.ready ? (isIntuitive ? '%' : '÷ SD') : undefined}
            provenance={modelProv}
            sublabel={
              isIntuitive ? 'how well three beats foretell the next' : 'k-NN · 1 beat ahead'
            }
            tooltip={
              isIntuitive
                ? 'We guess your next beat from what happened after similar moments earlier. Higher means your rhythm is easier to foresee.'
                : 'The next interval is predicted from what followed the most similar moments earlier in the window. 0 is perfect; 1 is no better than guessing the average.'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Hidden order' : 'Surrogate test'}
            value={verdictValue}
            provenance={modelProv}
            sublabel={verdictSub}
            tooltip={
              isIntuitive
                ? 'Checks whether your rhythm has real order beyond random wobble, by comparing it with 19 scrambled copies. Steady slow breathing can pass too.'
                : VERDICT_TOOLTIP
            }
            accentColor={verdictAccent}
            isDarkMode={isDarkMode}
          />
          {!isIntuitive && (
            <>
              <MetricReadout
                label="Divergence λ₁"
                value={summary.ready && summary.lle !== null ? summary.lle.toFixed(2) : '--'}
                unit={summary.ready && summary.lle !== null ? '/ beat' : undefined}
                provenance={exploratoryProv}
                sublabel="Rosenstein · noise also reads > 0"
                tooltip="Initial slope of the mean log distance between neighbouring trajectories. Only a Lyapunov exponent if the surrogate test supports deterministic structure."
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Surrogate D₂"
                value={
                  summary.ready && surrogate && surrogate.surrogateD2Mean > 0
                    ? surrogate.surrogateD2Mean.toFixed(2)
                    : '--'
                }
                provenance={modelProv}
                sublabel={
                  summary.ready && surrogate && surrogate.surrogateD2Mean > 0
                    ? `± ${surrogate.surrogateD2Sd.toFixed(2)} · real ${surrogate.realD2.toFixed(2)}`
                    : 'mean of look-alike series'
                }
                tooltip="D₂ of the linear look-alike series. If your D₂ is not clearly below this, the shape is explained by the spectrum alone."
                isDarkMode={isDarkMode}
              />
            </>
          )}
        </div>

        {/* Pillar 3: Pointwise Scaling Index & 3D Markov Information Flow (Dual-Lens Parity) */}
        {localInfoFlow.ready && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 min-w-0">
            <MetricReadout
              label={isIntuitive ? 'Pattern tightness' : 'Scaling Index αᵢ · Δα'}
              value={localInfoFlow.meanAlpha.toFixed(2)}
              provenance={modelProv}
              sublabel={
                isIntuitive
                  ? `spread ${localInfoFlow.deltaAlpha.toFixed(2)} · ${localInfoFlow.ectopicClusterCount} isolated`
                  : `Δα spread ${localInfoFlow.deltaAlpha.toFixed(2)} · ${localInfoFlow.ectopicClusterCount} sparse`
              }
              tooltip={
                isIntuitive
                  ? 'Measures how tightly packed your normal beats are compared to stray outlier beats.'
                  : 'Schmidt & Morfill pointwise scaling index αᵢ estimating local crowd density around every delay vector; Δα separates the sinus core from sparse ectopic clusters.'
              }
              accentColor={infoAccentViolet}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={isIntuitive ? 'Push vs settle' : 'Net Info Flow Δᵢ'}
              value={`${localInfoFlow.netInfoFlow >= 0 ? '+' : ''}${localInfoFlow.netInfoFlow.toFixed(2)}`}
              unit={isIntuitive ? undefined : 'bits'}
              provenance={exploratoryProv}
              sublabel={
                isIntuitive
                  ? localInfoFlow.netInfoFlow >= 0
                    ? 'rhythm stirring outward'
                    : 'rhythm settling inward'
                  : localInfoFlow.netInfoFlow >= 0
                    ? 'net perturbation'
                    : 'net attractor relaxation'
              }
              tooltip={
                isIntuitive
                  ? 'Positive means heartbeats are moving into rarer patterns; negative means they are relaxing back toward a steady core.'
                  : 'Mean 40 ms coarse-grained 3D Markov transition irreversibility Δᵢ (bits). Positive values mark entropy creation (perturbation); negative values mark relaxation toward denser attractor states.'
              }
              accentColor={localInfoFlow.netInfoFlow >= 0 ? infoAccentRose : infoAccentTeal}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={isIntuitive ? 'Stir / settle flow' : 'Creation / Dissipation'}
              value={`+${localInfoFlow.creationFlow.toFixed(1)} / −${localInfoFlow.dissipationFlow.toFixed(1)}`}
              unit={isIntuitive ? undefined : 'bits'}
              provenance={exploratoryProv}
              sublabel={isIntuitive ? 'outward vs inward steps' : '3D Markov transitions'}
              tooltip={
                isIntuitive
                  ? 'Compares how strongly your rhythm branches outward versus settles back in.'
                  : 'Decomposition of 3D Markov transition flow into positive entropy creation (+Δᵢ) and negative attractor relaxation (−Δᵢ).'
              }
              accentColor={infoAccentCyan}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={isIntuitive ? 'Visited zones' : '40 ms State Cells'}
              value={localInfoFlow.occupiedCells}
              provenance={empiricalProv}
              sublabel={
                isIntuitive
                  ? 'distinct 3D rhythm regions'
                  : `${localInfoFlow.cellSizeMs} ms coarse-grained cube`
              }
              tooltip={
                isIntuitive
                  ? 'How many separate 3D grid boxes your heartbeat pattern visited in this window.'
                  : 'Number of occupied 40 ms cubic voxels in the 3D Takens delay space.'
              }
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        <DualLensPanel
          classicalTitle="3D Takens Embedding, Schmidt-Morfill αᵢ & Markov Net Info Flow Δᵢ"
          classicalBody="Delay vectors (RRₙ, RRₙ₊τ, RRₙ₊₂τ) reconstruct cardiac phase space from Kamath-sanitized NN intervals. Pointwise Scaling Index αᵢ (Schmidt & Morfill) estimates local crowd density around every vector, using Δα to separate healthy sinus cores from isolated ectopic clusters. Coarse-graining the 3D space into 40 ms cells computes Markov transition irreversibility Δᵢ = Σ P(j|i) log₂((P(j|i)+ε)/(P(i|j)+ε)): amber/coral (+Δᵢ) marks forward entropy creation (perturbation), while cyan/teal (−Δᵢ) marks reverse attractor relaxation (dissipation)."
          classicalFormula="X(n)=[RRₙ, RRₙ₊τ, RRₙ₊₂τ] · αᵢ = d ln Nᵢ(r)/d ln r · 40 ms Markov Δᵢ (+ creation / − dissipation)"
          frontierTitle="Attractor Geometry & Thermodynamic Information Flow"
          frontierBody="Read as a nonlinear dynamical system, the heartbeat traces an attractor shaped by breath, baroreflex, and vagal control. Slow paced breathing near 6 breaths/min collapses the diffuse resting cloud toward a low-dimensional limit cycle, while positive creation versus negative dissipation on the 3D manifold shows where perturbations inject entropy and where vagal feedback dissipates it back toward equilibrium."
          frontierCitation="Takens (1981) · Schmidt & Morfill (1995) · Grassberger & Procaccia (1983) · Schreiber & Schmitz (1996)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
