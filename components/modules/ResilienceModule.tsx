import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sprout,
  Bookmark,
  Pause,
  Play,
  X,
  Wind,
  NotebookPen,
  Trash2,
  Check,
  Download,
  Square,
  AlertTriangle,
  ShieldCheck
} from 'lucide-react';
import {
  MSEMetrics,
  AdvancedComplexityMetrics,
  CimvaCsdMetrics,
  DdfaMetrics,
  DistEntropyMetrics,
  BreathPhase
} from '../../types';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { DdfaThresholdStrip, DistEntropyComplexityStrip } from './research/Frontier2026Strips';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  RESILIENCE_MIN_BEATS,
  RESILIENCE_MIN_MATCHES,
  RESILIENCE_SURROGATES
} from '../../services/complexity';
import {
  SpectrumFluid,
  glide,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  RESILIENCE_AUTO_LOG_MIN_BEATS,
  RESILIENCE_AUTO_LOG_MS,
  RESILIENCE_FUZZY_MAX_SCALE,
  RESILIENCE_MIN_BAND_N,
  RESILIENCE_SCALE_GRID,
  RESILIENCE_SCALES,
  RESILIENCE_TREND_POINTS,
  canPersistResilienceHardware,
  clearStoredResilienceAnchor,
  clearStoredResilienceLog,
  computePersonalBand,
  computeResilienceStageLayout,
  computeResilienceZScore,
  createInitialFlipCounters,
  createInitialResilienceDisplay,
  evaluateResiliencePersistenceGuard,
  evaluateResilienceQuality,
  formatCimvaRisk,
  formatCriticalityRegime,
  formatResilienceLogCsv,
  loadStoredResilience,
  persistResilienceAnchor,
  persistResilienceSnapshot,
  prepareCimvaSeries,
  prepareFuzzySeries,
  resolveResilienceBreathContext,
  resolveResilienceProvenance,
  shouldResetResilienceState,
  stepResilienceDisplay,
  type ResilienceAnchorRecord,
  type ResilienceDisplayState,
  type ResilienceLogRecord,
  type ResilienceViewMode,
  type StoredResilience
} from '../../services/resilienceDsp';
import { resilienceCanopyAudio } from '../../services/resilienceAudio';
import type { CimvaPersonalBaseline } from '../../services/criticalityCimva';

interface ResilienceModuleProps {
  id: string;
  index: number;
  mse?: MSEMetrics;
  advancedComplexity?: AdvancedComplexityMetrics;
  cimvaCsd?: CimvaCsdMetrics;
  ddfa?: DdfaMetrics;
  distEntropy?: DistEntropyMetrics;
  sampEn?: number;
  cimvaBaseline?: CimvaPersonalBaseline | null;
  onCaptureCimvaBaseline?: () => void;
  onClearCimvaBaseline?: () => void;
  bpm?: number;
  rmssd?: number;
  coherenceScore?: number;
  syntropyIndex?: number;
  breathCadenceBpm?: number;
  /** Optional Gold Standard telemetry, SQI, and hardware provenance props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  lastBeatTime?: number;
  rrIntervals?: number[];
  chestRespBpm?: number;
  /** Linked single central Breath Pacer state & controls (never spawns a duplicate internal pacer). */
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
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

const STATUS_COLORS_DARK: readonly string[] = ['#94a3b8', '#fbbf24', '#38bdf8', '#2dd4bf', '#a78bfa'];
const STATUS_COLORS_LIGHT: readonly string[] = ['#64748b', '#b45309', '#0284c7', '#0f766e', '#7c3aed'];
const RECOVERY_PACE_BPM = 6.0;
const RECOVERY_INHALE_FRAC = 0.42;

interface ResilienceLensCopy {
  header: string;
  coachingPrefix: string;
  status: [string, string, string, string, string];
  ci: string;
  ciSub: string;
  fine: string;
  fineSub: string;
  coarse: string;
  coarseSub: string;
  margin: string;
  marginSub: string;
  curveTitle: string;
  canopyTitle: string;
  fuzzyTitle: string;
  cimvaTitle: string;
  viewSplit: string;
  viewFuzzy: string;
  viewCurve: string;
  viewCanopy: string;
  fuzzyCard: string;
  fuzzySub: string;
  pd2Card: string;
  pd2Sub: string;
  lambdaCard: string;
  lambdaSubCalm: string;
  lambdaSubBurst: string;
  betaCard: string;
  cimvaPanelTitle: string;
  lag1Label: string;
  varSkewLabel: string;
  flickerLabel: string;
  weberLabel: string;
  weberFast: string;
  weberSlow: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', ResilienceLensCopy> = {
  INTUITIVE: {
    header: 'Resilience',
    coachingPrefix: 'Adaptability',
    status: ['Warming up', 'Very regular', 'Flexible', 'Richly adaptable', 'Scattered, no clear pattern'],
    ci: 'Resilience Score',
    ciSub: 'Richness across all zoom levels',
    fine: 'Up Close',
    fineSub: 'Beat-to-beat richness',
    coarse: 'Big Picture',
    coarseSub: '5-beat averages',
    margin: 'Holds Up Zoomed Out',
    marginSub: 'vs. shuffled beats',
    curveTitle: 'Richness at each zoom level',
    canopyTitle: 'Resilience tree',
    fuzzyTitle: '20-step zoom richness',
    cimvaTitle: 'Stability memory trend',
    viewSplit: 'Classic Split',
    viewFuzzy: 'Long-Scale & Stability',
    viewCurve: 'Curve',
    viewCanopy: 'Tree',
    fuzzyCard: 'Short vs. Long Richness',
    fuzzySub: 'Near (1-5) vs far (6-20) zoom',
    pd2Card: 'Pattern Depth',
    pd2Sub: 'live rhythm dimensionality',
    lambdaCard: 'Sudden Surge Index',
    lambdaSubCalm: 'smooth, even rhythm',
    lambdaSubBurst: 'sharp surges active',
    betaCard: 'Rhythm Balance Slope',
    cimvaPanelTitle: 'Rolling Recovery & Early-Warning Stability',
    lag1Label: 'Step-to-Step Carry',
    varSkewLabel: 'Spread & Tilt Shift',
    flickerLabel: 'State Switching',
    weberLabel: 'Bounce-Back Speed',
    weberFast: 'Fast Recovery',
    weberSlow: 'Slower Recovery'
  },
  CLASSICAL: {
    header: 'RCMSE CI',
    coachingPrefix: 'RCMSE Resilience',
    status: [
      'Collecting Beats',
      'Low Complexity (Regular)',
      'Moderate Complexity',
      'High Multi-Scale Complexity',
      'Unstructured (Noise-Like)'
    ],
    ci: 'Complexity Index',
    ciSub: 'Σ SampEn τ1..τ5',
    fine: 'SampEn τ1',
    fineSub: 'Beat-to-beat',
    coarse: 'SampEn τ5',
    coarseSub: 'τ5 coarse-grained',
    margin: 'Slope vs Surrogate',
    marginSub: 'Δ SampEn per scale',
    curveTitle: 'RCMSE curve (m=2, r=0.15σ)',
    canopyTitle: 'Canopy',
    fuzzyTitle: 'RC-FuzzyEn (τ1..20)',
    cimvaTitle: 'CIMVA Lag-1 AC',
    viewSplit: 'Classic RCMSE',
    viewFuzzy: 'FuzzyEn 20 & CSD',
    viewCurve: 'Curve',
    viewCanopy: 'Canopy',
    fuzzyCard: 'FuzzyEn Area 1-5 / 6-20',
    fuzzySub: 'RC-FuzzyEn (N/τ ≥ 16)',
    pd2Card: 'Skinner-Vybiral PD2',
    pd2Sub: 'point correlation dim',
    lambdaCard: 'Hayano λ25s',
    lambdaSubCalm: 'Gaussian / smooth',
    lambdaSubBurst: 'fat-tail bursts active',
    betaCard: '1/f Slope β (Criticality)',
    cimvaPanelTitle: 'CIMVA Rolling Engine (10m / 2m) & Critical Slowing Down',
    lag1Label: 'Lag-1 AC',
    varSkewLabel: 'Var / Skew Shift',
    flickerLabel: 'Flickering',
    weberLabel: 'Weber RMSSD 35.5ms',
    weberFast: 'Fast Recovery',
    weberSlow: 'Slow Recovery'
  }
};

interface StageHoverInfo {
  panel: 'RCMSE' | 'FUZZY' | 'CIMVA';
  index: number;
  label: string;
}

/**
 * Multi-Scale Entropy & Resilience (Mayer Wave Gold Standard).
 * Artifact-cleaned Refined Composite MSE (τ1..τ5) with shuffled-surrogate rank test,
 * 20-scale RC-FuzzyEn, CIMVA Critical Slowing Down, 60 fps superfluid spline rendering,
 * SQI & warmup gating, real-hardware-only persistence, unified central Breath Pacer linkage,
 * opt-in audioArbiter-governed native soundscape, and full tri-lens provenance parity.
 */
export const ResilienceModule: React.FC<ResilienceModuleProps> = ({
  id,
  index,
  mse,
  advancedComplexity,
  cimvaCsd,
  ddfa,
  distEntropy,
  sampEn = 0,
  cimvaBaseline,
  onCaptureCimvaBaseline,
  onClearCimvaBaseline,
  bpm,
  rmssd,
  coherenceScore,
  syntropyIndex,
  breathCadenceBpm,
  epochRejected = false,
  artifactRate = 0,
  isConnected = false,
  isSimulating = false,
  lastBeatTime,
  rrIntervals,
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
  const isIntuitive = globalLens === 'INTUITIVE';
  const lens: 'INTUITIVE' | 'CLASSICAL' = isIntuitive ? 'INTUITIVE' : 'CLASSICAL';
  const copy = LENS_COPY[lens];

  // Linked single central Breath Pacer snapshot (never spawns a duplicate internal pacer)
  const bridgeSnap = useDockedBreathSnapshot();
  const breathCtx = useMemo(
    () =>
      resolveResilienceBreathContext({
        bridgeRunning: bridgeSnap?.isRunning,
        bridgeRateBpm: bridgeSnap?.rateBpm,
        bridgeMetaText: bridgeSnap?.metaText,
        bridgePhaseLabel: bridgeSnap?.phaseLabel,
        bridgeOrbScale: bridgeSnap?.orbScale,
        isPacerRunning,
        pacerPhase: pacerState?.phase,
        pacerProgress: pacerState?.progress,
        breathConfig,
        chestRespBpm
      }),
    [
      bridgeSnap?.isRunning,
      bridgeSnap?.rateBpm,
      bridgeSnap?.metaText,
      bridgeSnap?.phaseLabel,
      bridgeSnap?.orbScale,
      isPacerRunning,
      pacerState?.phase,
      pacerState?.progress,
      breathConfig,
      chestRespBpm
    ]
  );

  const [viewMode, setViewMode] = useState<ResilienceViewMode>('SPLIT');
  const [stored, setStored] = useState<StoredResilience>(() => loadStoredResilience());
  const [ephemeralAnchor, setEphemeralAnchor] = useState<ResilienceAnchorRecord | null>(null);
  const [isFrozen, setIsFrozen] = useState(false);
  const [swayOn, setSwayOn] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [justLogged, setJustLogged] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'emerald' | 'amber' } | null>(null);
  const [audioActive, setAudioActive] = useState<boolean>(() => resilienceCanopyAudio.isActive());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [stageHover, setStageHover] = useState<StageHoverInfo | null>(null);
  const [trendHover, setTrendHover] = useState<ResilienceLogRecord | null>(null);

  const [display, setDisplay] = useState<ResilienceDisplayState>(() => createInitialResilienceDisplay());

  // Fluid 60 fps springs + pre-allocated scratch buffers (zero per-frame allocations)
  const fluidRef = useRef({
    ent: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    sur: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    surLo: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    surHi: new SpectrumFluid({ omega: 4.5, floor: 0 }),
    fuzzy: new SpectrumFluid({ omega: 5.0, floor: 0 }),
    canopyMeanSe: 0,
    cimvaLatestAc: 0,
    cimvaPrimed: false,
    xs5: new Float32Array(RESILIENCE_SCALES),
    ys5: new Float32Array(RESILIENCE_SCALES),
    hiYs5: new Float32Array(RESILIENCE_SCALES),
    loYs5: new Float32Array(RESILIENCE_SCALES),
    xs20: new Float32Array(RESILIENCE_FUZZY_MAX_SCALE),
    ys20: new Float32Array(RESILIENCE_FUZZY_MAX_SCALE),
    cimvaXs: new Float32Array(64),
    cimvaYs: new Float32Array(64),
    trendXs: new Float32Array(RESILIENCE_TREND_POINTS),
    trendYs: new Float32Array(RESILIENCE_TREND_POINTS)
  });

  const flipRef = useRef(createInitialFlipCounters());
  const lastSeenAtRef = useRef<number>(0);
  const lastUpdateWallRef = useRef<number>(0);
  const prevBeatsRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);
  const stageSizeRef = useRef<{ width: number; height: number }>({ width: 640, height: 224 });
  const trendSizeRef = useRef<{ width: number; height: number }>({ width: 640, height: 64 });
  const stageHoverRef = useRef<StageHoverInfo | null>(null);
  stageHoverRef.current = stageHover;
  const trendHoverRef = useRef<ResilienceLogRecord | null>(null);
  trendHoverRef.current = trendHover;

  const flashNotice = useCallback((text: string, tone: 'emerald' | 'amber' = 'amber') => {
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

  // Pre-cache Pillar 3 & CIMVA series outside the 60 fps draw loop
  const preparedFuzzy = useMemo(() => prepareFuzzySeries(advancedComplexity), [advancedComplexity]);
  const preparedCimva = useMemo(() => prepareCimvaSeries(cimvaCsd), [cimvaCsd]);

  // Empty-buffer reset + live RCMSE ingestion (SQI-protected)
  useEffect(() => {
    if (isFrozen) return;

    if (shouldResetResilienceState(prevBeatsRef.current, mse, rrIntervals?.length)) {
      prevBeatsRef.current = 0;
      lastSeenAtRef.current = 0;
      lastUpdateWallRef.current = 0;
      flipRef.current = createInitialFlipCounters();
      const fl = fluidRef.current;
      fl.ent.reset();
      fl.sur.reset();
      fl.surLo.reset();
      fl.surHi.reset();
      fl.fuzzy.reset();
      fl.canopyMeanSe = 0;
      fl.cimvaPrimed = false;
      setDisplay(createInitialResilienceDisplay());
      return;
    }

    if (!mse) return;
    const now = Date.now();
    const at = mse.computedAt ?? 0;
    const nextBeats = mse.beatsUsed ?? 0;

    // Accept when engine computedAt changed, beat count progressed during warmup, or legacy 5 s fallback
    const changed = at
      ? at !== lastSeenAtRef.current || nextBeats !== prevBeatsRef.current
      : now - lastSeenAtRef.current >= 5000 || nextBeats !== prevBeatsRef.current;

    if (!changed) return;

    lastSeenAtRef.current = at || now;
    lastUpdateWallRef.current = now;
    prevBeatsRef.current = nextBeats;
    setNowMs(now);

    const internalRate = Number.isFinite(mse.artifactPct ?? NaN) ? (mse.artifactPct as number) / 100 : 0;
    const extRate = Number.isFinite(artifactRate) ? artifactRate : 0;
    const incomingSqiGated = Boolean(epochRejected) || Math.max(extRate, internalRate) > 0.2;

    setDisplay(prev => {
      const next = stepResilienceDisplay(prev, flipRef.current, mse, {
        nowMs: now,
        sqiGated: incomingSqiGated
      });
      flipRef.current = next.flips;
      return next.display;
    });
  }, [mse, rrIntervals?.length, isFrozen, epochRejected, artifactRate]);

  // Reset fuzzy/CIMVA fluid caches when buffers clear
  useEffect(() => {
    if (isFrozen) return;
    if (!preparedFuzzy.ready) {
      fluidRef.current.fuzzy.reset();
    }
    if (preparedCimva.count === 0) {
      fluidRef.current.cimvaPrimed = false;
    }
  }, [preparedFuzzy.ready, preparedCimva.count, isFrozen]);

  // Lightweight 1 Hz freshness clock (paused when hidden, powered off, or frozen)
  useEffect(() => {
    if (isHidden || !isPowered || isFrozen) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, isFrozen]);

  // Timers for confirmClear & justLogged badges
  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => {
    if (!justLogged) return;
    const t = window.setTimeout(() => setJustLogged(false), 2500);
    return () => window.clearTimeout(t);
  }, [justLogged]);

  // Native audio lifecycle: subscribe to arbiter preemptions / master mute & stop when hidden/off
  useEffect(() => {
    return resilienceCanopyAudio.subscribe(setAudioActive);
  }, []);

  useEffect(() => {
    if (!isPowered) {
      resilienceCanopyAudio.stop();
    } else if (isHidden) {
      resilienceCanopyAudio.onUnmount();
    }
  }, [isHidden, isPowered]);

  useEffect(() => {
    return () => {
      resilienceCanopyAudio.onUnmount();
    };
  }, []);

  // Quality, Warmup, SQI & Persistence Guards
  const quality = useMemo(
    () =>
      evaluateResilienceQuality({
        beats: display.beats,
        valid: display.valid,
        lastUpdateWallMs: lastUpdateWallRef.current,
        nowMs,
        lastBeatTime,
        epochRejected,
        artifactRate,
        internalArtifactPct: display.artifactPct,
        isConnected,
        isSimulating,
        isFrozen
      }),
    [
      display.beats,
      display.valid,
      display.artifactPct,
      nowMs,
      lastBeatTime,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      isFrozen
    ]
  );

  // Feed live telemetry to opt-in native audio engine when active
  useEffect(() => {
    if (!audioActive) return;
    resilienceCanopyAudio.update({
      meanSe: display.meanSe,
      persistence: display.persistence,
      ready: display.ci !== null,
      unstructured: display.level === 4,
      sqiGated: quality.sqiGated
    });
  }, [audioActive, display.meanSe, display.persistence, display.ci, display.level, quality.sqiGated]);

  const hardwarePersistable = canPersistResilienceHardware(isConnected, isSimulating);
  const persistenceGuard = useMemo(
    () =>
      evaluateResiliencePersistenceGuard({
        isConnected,
        isSimulating,
        isSignalFresh: quality.isSignalFresh,
        sqiGated: quality.sqiGated,
        ciDefined: display.ci !== null,
        unstructured: display.level === 4
      }),
    [isConnected, isSimulating, quality.isSignalFresh, quality.sqiGated, display.ci, display.level]
  );

  // Active anchor: persisted hardware anchor OR in-memory session-only reference during demo/offline
  const activeAnchor = stored.anchor ?? ephemeralAnchor;
  const personalBand = useMemo(() => computePersonalBand(stored.log), [stored.log]);

  const calibrating = display.level === 0 || !quality.isSignalFresh;
  const palette = isDarkMode ? STATUS_COLORS_DARK : STATUS_COLORS_LIGHT;
  const statusColor = calibrating ? palette[0] : palette[display.level];
  const statusLabel = calibrating
    ? quality.warmupStage === 'WAITING'
      ? isIntuitive
        ? 'Waiting for beats'
        : 'Awaiting Signal'
      : copy.status[0]
    : copy.status[display.level];

  const validCount = quality.validScales;
  const scale1 = display.entropy[0] || 0;
  const scale5 = display.entropy[4] || 0;
  const ciText = display.ci !== null && quality.isSignalFresh ? display.ci.toFixed(2) : '--';
  const deltaCi =
    activeAnchor && display.ci !== null && quality.isSignalFresh
      ? display.ci - activeAnchor.ci
      : null;
  const zScore = computeResilienceZScore(quality.isSignalFresh ? display.ci : null, personalBand);
  const persistenceText =
    display.persistence === null || !quality.isSignalFresh
      ? '--'
      : `${display.persistence >= 0 ? '+' : ''}${display.persistence.toFixed(2)}`;

  const logChrono = useMemo(() => stored.log.slice(0, RESILIENCE_TREND_POINTS).reverse(), [stored.log]);
  const canLogToMemory = coherenceScore !== undefined;

  // Provenance tags (never label simulated or disconnected data as MEASURED)
  const directProvenance = resolveResilienceProvenance('DIRECT_SIGNAL', isConnected, isSimulating);
  const modelProvenance = resolveResilienceProvenance('MODEL', isConnected, isSimulating);

  // Refs synced for 60 fps CanvasStage draw callback
  const drawRef = useRef({
    display,
    anchor: activeAnchor,
    viewMode,
    isFrozen,
    swayOn,
    isDarkMode,
    statusColor,
    copy,
    lens,
    preparedFuzzy,
    preparedCimva,
    quality,
    cimvaCsd
  });
  drawRef.current = {
    display,
    anchor: activeAnchor,
    viewMode,
    isFrozen,
    swayOn,
    isDarkMode,
    statusColor,
    copy,
    lens,
    preparedFuzzy,
    preparedCimva,
    quality,
    cimvaCsd
  };

  const handleDraw = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    stageSizeRef.current = { width, height };
    const {
      display: d,
      anchor: base,
      viewMode: vm,
      isFrozen: frz,
      swayOn: sw,
      isDarkMode: dark,
      statusColor: color,
      copy: cp,
      lens: activeLens,
      preparedFuzzy: fz,
      preparedCimva: cm,
      quality: q,
      cimvaCsd: csd
    } = drawRef.current;
    const fl = fluidRef.current;
    const hover = stageHoverRef.current;

    ctx.clearRect(0, 0, width, height);

    const layout = computeResilienceStageLayout(width, height, vm);
    const muted = dark ? '#94a3b8' : '#475569';
    const grid = dark ? 'rgba(148, 163, 184, 0.13)' : 'rgba(15, 23, 42, 0.09)';
    const dividerStroke = dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.14)';
    const teal = dark ? '#2dd4bf' : '#0f766e';
    const sky = dark ? '#38bdf8' : '#0284c7';
    const amber = dark ? '#fbbf24' : '#b45309';
    const rose = dark ? '#fb7185' : '#e11d48';

    // ------------------------------------------------------------------
    // VIEW: FUZZY_CSD (20-Scale RC-FuzzyEn + CIMVA Rolling Lag-1 AC)
    // ------------------------------------------------------------------
    if (vm === 'FUZZY_CSD') {
      const p1 = layout.primary;
      const p2 = layout.secondary;

      // Update 20-scale FuzzyEn fluid spring
      if (!fz.ready) {
        fl.fuzzy.reset();
      } else if (frz || dt <= 0) {
        fl.fuzzy.snap(fz.scales, fz.values);
      } else {
        fl.fuzzy.step(fz.scales, fz.values, dt);
      }
      const fVals: ArrayLike<number> = fl.fuzzy.ready ? fl.fuzzy.values : fz.values;

      // --- PANEL 1: 20-Scale RC-FuzzyEn ---
      const maxY = 2.6;
      const mapFx = (scale: number) => p1.x + ((scale - 1) / 19) * p1.w;
      const mapFy = (val: number) => p1.y + p1.h - (Math.min(maxY, Math.max(0, val)) / maxY) * p1.h;

      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(p1.x, p1.y, p1.w, p1.h);

      // Horizontal reference lines
      [1.3, 2.0].forEach(gv => {
        const gy = mapFy(gv);
        ctx.beginPath();
        ctx.moveTo(p1.x, gy);
        ctx.lineTo(p1.x + p1.w, gy);
        ctx.stroke();
      });

      // Shade Area 1-5 vs Area 6-20 split at scale 5
      const x5 = mapFx(5);
      ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.065)' : 'rgba(15, 118, 110, 0.065)';
      ctx.fillRect(p1.x, p1.y, x5 - p1.x, p1.h);
      ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.055)' : 'rgba(2, 132, 199, 0.055)';
      ctx.fillRect(x5, p1.y, p1.x + p1.w - x5, p1.h);

      if (fz.ready) {
        // Stroke contiguous valid runs via zero-overshoot monotone cubic splines
        let i = 0;
        while (i < RESILIENCE_FUZZY_MAX_SCALE) {
          if (!fz.valid[i]) {
            i++;
            continue;
          }
          let count = 0;
          while (i < RESILIENCE_FUZZY_MAX_SCALE && fz.valid[i]) {
            fl.xs20[count] = mapFx(fz.scales[i]);
            fl.ys20[count] = mapFy(fVals[i]);
            count++;
            i++;
          }
          if (count >= 2) {
            // Subtle area fill under spline
            const grad = ctx.createLinearGradient(0, p1.y, 0, p1.y + p1.h);
            grad.addColorStop(0, dark ? 'rgba(45, 212, 191, 0.22)' : 'rgba(15, 118, 110, 0.16)');
            grad.addColorStop(1, 'rgba(45, 212, 191, 0.01)');
            ctx.beginPath();
            ctx.moveTo(fl.xs20[0], p1.y + p1.h);
            traceMonotoneSpline(ctx, fl.xs20, fl.ys20, count, true);
            ctx.lineTo(fl.xs20[count - 1], p1.y + p1.h);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            // Outer glow + crisp curve
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = teal;
            ctx.globalAlpha = dark ? 0.2 : 0.12;
            ctx.lineWidth = 5;
            ctx.beginPath();
            traceMonotoneSpline(ctx, fl.xs20, fl.ys20, count);
            ctx.stroke();

            ctx.globalAlpha = 1;
            ctx.lineWidth = 2;
            ctx.beginPath();
            traceMonotoneSpline(ctx, fl.xs20, fl.ys20, count);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Scale points + hover highlight
        for (let idx = 0; idx < RESILIENCE_FUZZY_MAX_SCALE; idx++) {
          if (!fz.valid[idx]) continue;
          const x = mapFx(fz.scales[idx]);
          const y = mapFy(fVals[idx]);
          const isHovered = hover?.panel === 'FUZZY' && hover.index === idx;
          ctx.beginPath();
          ctx.arc(x, y, isHovered ? 4.2 : 2.3, 0, Math.PI * 2);
          ctx.fillStyle = idx < 5 ? teal : sky;
          ctx.fill();
          if (isHovered) {
            ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        }
      } else {
        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          activeLens === 'INTUITIVE'
            ? 'Collecting beats for 20-step zoom richness...'
            : 'Collecting beats for 20-scale RC-FuzzyEn...',
          p1.x + p1.w / 2,
          p1.y + p1.h / 2 + 3
        );
      }

      // Panel 1 axis labels
      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('2.6', p1.x - 4, mapFy(2.6) + 4);
      ctx.fillText('1.3', p1.x - 4, mapFy(1.3) + 3);
      ctx.fillText('0.0', p1.x - 4, p1.y + p1.h);
      ctx.textAlign = 'center';
      [1, 5, 10, 15, 20].forEach(sc => {
        ctx.fillText(activeLens === 'INTUITIVE' ? `${sc}x` : `τ${sc}`, mapFx(sc), p1.footerY);
      });
      ctx.textAlign = 'left';
      const fuzzyHeader = fz.ready
        ? p1.w < 270
          ? `FuzzyEn · A1-5 ${fz.area1to5.toFixed(1)} · A6-20 ${fz.hasScale6Plus ? fz.area6to20.toFixed(1) : '--'}`
          : `${cp.fuzzyTitle} · A1-5 ${fz.area1to5.toFixed(1)} · A6-20 ${fz.hasScale6Plus ? fz.area6to20.toFixed(1) : '--'}`
        : cp.fuzzyTitle;
      ctx.fillText(fuzzyHeader, p1.x + 2, p1.headerY, Math.max(40, p1.w - 4));

      // Divider
      if (layout.divider) {
        ctx.strokeStyle = dividerStroke;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(layout.divider.x1, layout.divider.y1);
        ctx.lineTo(layout.divider.x2, layout.divider.y2);
        ctx.stroke();
      }

      // --- PANEL 2: CIMVA Rolling Lag-1 AC & Critical Slowing Down ---
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(p2.x, p2.y, p2.w, p2.h);

      const mapAcY = (ac: number) =>
        p2.y + p2.h - ((Math.max(-0.5, Math.min(1, ac)) + 0.5) / 1.5) * p2.h;

      // Critical Slowing Down threshold at Lag-1 AC = 0.85
      const yWarn = mapAcY(0.85);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.55)' : 'rgba(180, 83, 9, 0.5)';
      ctx.beginPath();
      ctx.moveTo(p2.x, yWarn);
      ctx.lineTo(p2.x + p2.w, yWarn);
      ctx.stroke();
      ctx.restore();

      const targetAc = cm.latestAc;
      if (!fl.cimvaPrimed || frz || dt <= 0) {
        fl.cimvaLatestAc = targetAc;
        fl.cimvaPrimed = cm.ready;
      } else {
        fl.cimvaLatestAc = glide(fl.cimvaLatestAc, targetAc, 6.0, dt);
      }

      if (cm.count >= 2) {
        const count = Math.min(cm.count, fl.cimvaXs.length);
        const startIdx = cm.count - count;
        for (let i = 0; i < count; i++) {
          fl.cimvaXs[i] = p2.x + (i / Math.max(1, count - 1)) * p2.w;
          const val = i === count - 1 ? fl.cimvaLatestAc : cm.lag1Ac[startIdx + i];
          fl.cimvaYs[i] = mapAcY(val);
        }

        const csdColor =
          cm.riskLevel === 'TIPPING_RISK'
            ? rose
            : cm.riskLevel === 'EARLY_WARNING'
              ? amber
              : sky;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = csdColor;
        ctx.globalAlpha = dark ? 0.2 : 0.12;
        ctx.lineWidth = 5;
        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.cimvaXs, fl.cimvaYs, count);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.lineWidth = 2;
        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.cimvaXs, fl.cimvaYs, count);
        ctx.stroke();
        ctx.restore();

        // Live endpoint dot
        const lastX = fl.cimvaXs[count - 1];
        const lastY = fl.cimvaYs[count - 1];
        ctx.beginPath();
        ctx.arc(lastX, lastY, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = csdColor;
        ctx.fill();
        ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        if (hover?.panel === 'CIMVA' && hover.index >= 0 && hover.index < count) {
          const hx = fl.cimvaXs[hover.index];
          const hy = fl.cimvaYs[hover.index];
          ctx.beginPath();
          ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = csdColor;
          ctx.fill();
          ctx.strokeStyle = dark ? '#ffffff' : '#0f172a';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          activeLens === 'INTUITIVE' ? 'Building stability memory...' : 'Collecting CIMVA rolling lag-1 AC...',
          p2.x + p2.w / 2,
          p2.y + p2.h / 2 + 3
        );
      }

      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('1.0', p2.x - 4, mapAcY(1) + 4);
      ctx.fillText('0.0', p2.x - 4, mapAcY(0) + 3);
      ctx.textAlign = 'left';
      ctx.fillText(
        `${cp.cimvaTitle} · ${cm.ready ? fl.cimvaLatestAc.toFixed(2) : '--'}`,
        p2.x + 2,
        p2.headerY,
        Math.max(40, p2.w - 4)
      );
      ctx.fillText(
        activeLens === 'INTUITIVE'
          ? `${csd?.windowsCount ?? 0} rolling checks`
          : `${csd?.windowsCount ?? 0} windows (10m/2m)`,
        p2.x + 2,
        p2.footerY,
        Math.max(40, p2.w - 4)
      );
      return;
    }

    // ------------------------------------------------------------------
    // VIEWS: SPLIT / CURVE / CANOPY (60 fps Fluid RCMSE + Fractal Canopy)
    // ------------------------------------------------------------------
    const hasAnyEnt = q.isSignalFresh && d.valid.some(Boolean);
    const hasAnySur = q.isSignalFresh && d.surValid.some(Boolean);

    if (!hasAnyEnt) {
      fl.ent.reset();
    } else if (frz || dt <= 0) {
      fl.ent.snap(RESILIENCE_SCALE_GRID, d.entropy);
    } else {
      fl.ent.step(RESILIENCE_SCALE_GRID, d.entropy, dt);
    }

    if (!hasAnySur) {
      fl.sur.reset();
      fl.surLo.reset();
      fl.surHi.reset();
    } else if (frz || dt <= 0) {
      fl.sur.snap(RESILIENCE_SCALE_GRID, d.surrogate);
      fl.surLo.snap(RESILIENCE_SCALE_GRID, d.surLo);
      fl.surHi.snap(RESILIENCE_SCALE_GRID, d.surHi);
    } else {
      fl.sur.step(RESILIENCE_SCALE_GRID, d.surrogate, dt);
      fl.surLo.step(RESILIENCE_SCALE_GRID, d.surLo, dt);
      fl.surHi.step(RESILIENCE_SCALE_GRID, d.surHi, dt);
    }

    const ent: ArrayLike<number> = fl.ent.ready ? fl.ent.values : d.entropy;
    const surVals: ArrayLike<number> = fl.sur.ready ? fl.sur.values : d.surrogate;
    const surLoVals: ArrayLike<number> = fl.surLo.ready ? fl.surLo.values : d.surLo;
    const surHiVals: ArrayLike<number> = fl.surHi.ready ? fl.surHi.values : d.surHi;

    // --- PANEL 1: 5-Scale RCMSE Curve ---
    if (vm !== 'CANOPY') {
      const p1 = layout.primary;
      const maxY = 3.0;
      const n = RESILIENCE_SCALES;
      const mapX = (idx: number) => p1.x + (idx / Math.max(1, n - 1)) * p1.w;
      const mapY = (val: number) => p1.y + p1.h - (Math.min(maxY, Math.max(0, val)) / maxY) * p1.h;

      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      [1, 2, 3].forEach(v => {
        const y = mapY(v);
        ctx.beginPath();
        ctx.moveTo(p1.x, y);
        ctx.lineTo(p1.x + p1.w, y);
        ctx.stroke();
      });

      const strokeDefinedSpline = (vals: ArrayLike<number>, ok: boolean[] | null) => {
        let i = 0;
        while (i < n) {
          if (ok && !ok[i]) {
            i++;
            continue;
          }
          let count = 0;
          while (i < n && (!ok || ok[i])) {
            fl.xs5[count] = mapX(i);
            fl.ys5[count] = mapY(vals[i]);
            count++;
            i++;
          }
          if (count >= 2) {
            ctx.beginPath();
            traceMonotoneSpline(ctx, fl.xs5, fl.ys5, count);
            ctx.stroke();
          }
        }
      };

      // Shuffled-surrogate ensemble: monotone-spline min-max ribbon + dashed mean
      if (hasAnyEnt && hasAnySur) {
        let idx = 0;
        while (idx < n) {
          if (!d.surValid[idx]) {
            idx++;
            continue;
          }
          let count = 0;
          while (idx < n && d.surValid[idx]) {
            fl.xs5[count] = mapX(idx);
            fl.hiYs5[count] = mapY(surHiVals[idx]);
            fl.loYs5[count] = mapY(surLoVals[idx]);
            count++;
            idx++;
          }
          if (count >= 2) {
            ctx.beginPath();
            traceMonotoneSpline(ctx, fl.xs5, fl.hiYs5, count);
            traceMonotoneSplineReverse(ctx, fl.xs5, fl.loYs5, count, true);
            ctx.closePath();
            ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.13)' : 'rgba(71, 85, 105, 0.11)';
            ctx.fill();
          }
        }

        ctx.save();
        ctx.setLineDash([2, 4]);
        ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(71, 85, 105, 0.68)';
        ctx.lineWidth = 1.4;
        strokeDefinedSpline(surVals, d.surValid);
        ctx.restore();
      }

      // Anchor / reference curve (amber dashed monotone spline)
      if (base && base.entropy.length === n) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.82)' : 'rgba(180, 83, 9, 0.82)';
        ctx.lineWidth = 1.6;
        strokeDefinedSpline(base.entropy, null);
        ctx.restore();
      }

      if (hasAnyEnt) {
        // Area under curve shaded only when all 5 scales are defined (area = Complexity Index)
        if (q.validScales === n) {
          for (let i = 0; i < n; i++) {
            fl.xs5[i] = mapX(i);
            fl.ys5[i] = mapY(ent[i]);
          }
          const grad = ctx.createLinearGradient(0, p1.y, 0, p1.y + p1.h);
          grad.addColorStop(0, `${color}${dark ? '3d' : '2c'}`);
          grad.addColorStop(0.75, `${color}${dark ? '12' : '0c'}`);
          grad.addColorStop(1, `${color}03`);
          ctx.beginPath();
          ctx.moveTo(fl.xs5[0], p1.y + p1.h);
          traceMonotoneSpline(ctx, fl.xs5, fl.ys5, n, true);
          ctx.lineTo(fl.xs5[n - 1], p1.y + p1.h);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }

        // Soft outer luminous glow + crisp inner spline
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = dark ? 0.18 : 0.12;
        ctx.lineWidth = 6;
        strokeDefinedSpline(ent, d.valid);
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2.25;
        strokeDefinedSpline(ent, d.valid);
        ctx.restore();

        // Scale markers + hover guide
        for (let i = 0; i < n; i++) {
          const x = mapX(i);
          const isHovered = hover?.panel === 'RCMSE' && hover.index === i;
          if (isHovered) {
            ctx.save();
            ctx.setLineDash([2, 3]);
            ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(51, 65, 85, 0.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, p1.y);
            ctx.lineTo(x, p1.y + p1.h);
            ctx.stroke();
            ctx.restore();
          }

          if (d.valid[i]) {
            ctx.beginPath();
            ctx.arc(x, mapY(ent[i]), isHovered ? 5 : 3.5, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
            ctx.lineWidth = 1.3;
            ctx.stroke();
          } else {
            const y = p1.y + p1.h - 9;
            ctx.beginPath();
            ctx.arc(x, y, 3.5, 0, Math.PI * 2);
            ctx.strokeStyle = muted;
            ctx.lineWidth = 1.25;
            ctx.stroke();
            ctx.fillStyle = muted;
            ctx.font = '9px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(activeLens === 'INTUITIVE' ? 'soon' : 'n/a', x, y - 7);
          }
        }
      } else {
        ctx.fillStyle = muted;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        const waitText =
          q.warmupStage === 'WAITING'
            ? activeLens === 'INTUITIVE'
              ? 'Waiting for live heartbeats...'
              : 'Waiting for RR stream...'
            : d.beats < RESILIENCE_MIN_BEATS
              ? `Collecting clean beats (${d.beats}/${RESILIENCE_MIN_BEATS})`
              : `Collecting more beats (${d.beats} so far)`;
        ctx.fillText(waitText, p1.x + p1.w / 2, p1.y + p1.h / 2 + 3);
      }

      // Axis ticks & title
      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('3.0', p1.x - 5, mapY(3) + 3);
      ctx.fillText('1.5', p1.x - 5, mapY(1.5) + 3);
      ctx.fillText('0.0', p1.x - 5, p1.y + p1.h);
      ctx.textAlign = 'center';
      for (let i = 0; i < n; i++) {
        ctx.fillText(activeLens === 'INTUITIVE' ? `${i + 1}x` : `τ${i + 1}`, mapX(i), p1.footerY);
      }
      ctx.textAlign = 'left';
      ctx.fillText(cp.curveTitle, p1.x + 2, p1.headerY, Math.max(40, p1.w - 4));
    }

    if (vm === 'SPLIT' && layout.divider) {
      ctx.strokeStyle = dividerStroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(layout.divider.x1, layout.divider.y1);
      ctx.lineTo(layout.divider.x2, layout.divider.y2);
      ctx.stroke();
    }

    // --- PANEL 2: Fractal Resilience Canopy ---
    if (vm !== 'CURVE') {
      const p2 = vm === 'CANOPY' ? layout.primary : layout.secondary;
      const cx = p2.x + p2.w / 2;
      const baseY = p2.y + p2.h + 4;
      const defined = q.isSignalFresh && d.ci !== null;

      // Noise-like rhythms (level 4) have high entropy without structure, so they do not grow the canopy.
      let entSum = 0;
      for (let i = 0; i < RESILIENCE_SCALES; i++) entSum += ent[i];
      const targetMeanSe = defined && d.level !== 4 ? entSum / RESILIENCE_SCALES : 0;
      if (frz || dt <= 0) {
        fl.canopyMeanSe = targetMeanSe;
      } else {
        fl.canopyMeanSe = glide(fl.canopyMeanSe, targetMeanSe, 3.8, dt);
      }

      const normCi = Math.max(0.18, Math.min(1, fl.canopyMeanSe / 1.8));
      const depthF = 2 + normCi * 4;
      const fullDepth = Math.floor(depthF);
      const frac = depthF - fullDepth;
      const trunkLen = Math.min(p2.h * 0.34, p2.w * 0.25) * (0.75 + normCi * 0.3);
      const sway = sw && !frz ? Math.sin(elapsed * 0.6) * 0.032 : 0;
      const spread = 0.34 + normCi * 0.18;
      const branchColor = dark ? 'rgba(203, 213, 225, 0.72)' : 'rgba(51, 65, 85, 0.72)';
      const totalLevels = fullDepth + 1;

      const drawBranch = (x: number, y: number, len: number, angle: number, level: number) => {
        if (level > totalLevels || len < 3) return;
        const alpha = level === totalLevels ? frac : 1;
        if (alpha <= 0.02) return;
        const nx = x + Math.sin(angle) * len;
        const ny = y - Math.cos(angle) * len;
        const remaining = totalLevels - level + 1;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = remaining <= 2 ? color : branchColor;
        ctx.lineWidth = Math.max(0.9, remaining * 0.75);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        ctx.globalAlpha = 1;
        drawBranch(nx, ny, len * 0.72, angle - spread + sway, level + 1);
        drawBranch(nx, ny, len * 0.72, angle + spread + sway, level + 1);
      };
      drawBranch(cx, baseY, trunkLen, sway * 0.5, 1);

      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        defined
          ? d.level === 4
            ? `${cp.canopyTitle} · unstructured`
            : `${cp.canopyTitle} · depth ${depthF.toFixed(1)}`
          : p2.w < 210
            ? `${cp.canopyTitle} · ${q.validScales}/5`
            : `${cp.canopyTitle} · ${activeLens === 'INTUITIVE' ? 'waiting for 5 zooms' : 'waiting for 5 scales'}`,
        cx,
        p2.headerY,
        Math.max(40, p2.w - 4)
      );
      ctx.textAlign = 'left';
    }
  }, []);

  // Pointer inspection on main stage canvas
  const handleStagePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { width, height } = stageSizeRef.current;
    const { viewMode: vm, display: d, anchor: base, preparedFuzzy: fz, preparedCimva: cm, lens: activeLens } =
      drawRef.current;
    const layout = computeResilienceStageLayout(width || rect.width, height || rect.height, vm);

    if (vm === 'FUZZY_CSD') {
      const p1 = layout.primary;
      const p2 = layout.secondary;
      if (px >= p1.x - 8 && px <= p1.x + p1.w + 8 && py >= p1.y && py <= p1.y + p1.h && fz.ready) {
        const idx = Math.max(
          0,
          Math.min(RESILIENCE_FUZZY_MAX_SCALE - 1, Math.round(((px - p1.x) / Math.max(1, p1.w)) * 19))
        );
        const sc = fz.scales[idx];
        const label = fz.valid[idx]
          ? `${activeLens === 'INTUITIVE' ? `${sc}x zoom` : `FuzzyEn τ${sc}`}: ${fz.values[idx].toFixed(2)}`
          : `${activeLens === 'INTUITIVE' ? `${sc}x zoom` : `FuzzyEn τ${sc}`}: needs more beats`;
        setStageHover({ panel: 'FUZZY', index: idx, label });
        return;
      }
      if (px >= p2.x - 8 && px <= p2.x + p2.w + 8 && py >= p2.y && py <= p2.y + p2.h && cm.count >= 2) {
        const count = Math.min(cm.count, 64);
        const startIdx = cm.count - count;
        const idx = Math.max(0, Math.min(count - 1, Math.round(((px - p2.x) / Math.max(1, p2.w)) * (count - 1))));
        const acVal = cm.lag1Ac[startIdx + idx];
        const timeStr = new Date(cm.ts[startIdx + idx]).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit'
        });
        setStageHover({
          panel: 'CIMVA',
          index: idx,
          label: `${activeLens === 'INTUITIVE' ? 'Stability check' : 'CIMVA window'} ${timeStr} · AC1 ${acVal.toFixed(2)}`
        });
        return;
      }
      setStageHover(null);
      return;
    }

    if (vm !== 'CANOPY') {
      const p1 = layout.primary;
      if (px >= p1.x - 10 && px <= p1.x + p1.w + 10 && py >= p1.y && py <= p1.y + p1.h) {
        const idx = Math.max(
          0,
          Math.min(RESILIENCE_SCALES - 1, Math.round(((px - p1.x) / Math.max(1, p1.w)) * (RESILIENCE_SCALES - 1)))
        );
        const scaleLabel = activeLens === 'INTUITIVE' ? `${idx + 1}x zoom` : `τ${idx + 1}`;
        const liveStr = d.valid[idx] ? d.entropy[idx].toFixed(2) : 'n/a';
        const surStr = d.surValid[idx]
          ? ` · ${activeLens === 'INTUITIVE' ? 'shuffled' : 'surr'} ${d.surLo[idx].toFixed(2)}-${d.surHi[idx].toFixed(2)}`
          : '';
        const ancStr =
          base && base.entropy.length === RESILIENCE_SCALES
            ? ` · ${activeLens === 'INTUITIVE' ? 'ref' : 'anchor'} ${base.entropy[idx].toFixed(2)}`
            : '';
        setStageHover({ panel: 'RCMSE', index: idx, label: `${scaleLabel}: ${liveStr}${surStr}${ancStr}` });
        return;
      }
    }
    setStageHover(null);
  }, []);

  // Saved CI Trend Canvas (monotone spline + hover readout)
  const trendDrawRef = useRef({
    log: logChrono,
    live: quality.isSignalFresh ? display.ci : null,
    band: personalBand,
    anchor: activeAnchor,
    isDarkMode,
    statusColor
  });
  trendDrawRef.current = {
    log: logChrono,
    live: quality.isSignalFresh ? display.ci : null,
    band: personalBand,
    anchor: activeAnchor,
    isDarkMode,
    statusColor
  };

  const handleTrendDraw = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    trendSizeRef.current = { width, height };
    const { log, live, band, anchor: base, isDarkMode: dark, statusColor: color } = trendDrawRef.current;
    const fl = fluidRef.current;
    const hovered = trendHoverRef.current;

    ctx.clearRect(0, 0, width, height);
    const padL = 34;
    const padR = 14;
    const padT = 8;
    const padB = 8;
    const plotW = Math.max(40, width - padL - padR);
    const plotH = Math.max(24, height - padT - padB);

    const vals: number[] = [];
    for (let i = 0; i < log.length; i++) vals.push(log[i].ci);
    if (live !== null) vals.push(live);
    if (band) vals.push(band.mean - band.sd, band.mean + band.sd);
    if (base) vals.push(base.ci);

    const lo = vals.length ? Math.max(0, Math.min(...vals) - 0.5) : 0;
    const hi = vals.length ? Math.max(...vals) + 0.5 : 10;
    const mapY = (v: number) => padT + plotH - ((v - lo) / Math.max(0.1, hi - lo)) * plotH;
    const mapX = (i: number) => padL + (i / RESILIENCE_TREND_POINTS) * plotW;
    const muted = dark ? '#94a3b8' : '#64748b';

    if (band) {
      ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.11)' : 'rgba(15, 118, 110, 0.11)';
      const yTop = mapY(band.mean + band.sd);
      ctx.fillRect(padL, yTop, plotW, Math.max(1, mapY(band.mean - band.sd) - yTop));
      ctx.strokeStyle = dark ? 'rgba(45, 212, 191, 0.4)' : 'rgba(15, 118, 110, 0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, mapY(band.mean));
      ctx.lineTo(padL + plotW, mapY(band.mean));
      ctx.stroke();
    }

    if (base) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(180, 83, 9, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, mapY(base.ci));
      ctx.lineTo(padL + plotW, mapY(base.ci));
      ctx.stroke();
      ctx.restore();
    }

    if (log.length > 0) {
      const count = Math.min(log.length, fl.trendXs.length);
      for (let i = 0; i < count; i++) {
        fl.trendXs[i] = mapX(i);
        fl.trendYs[i] = mapY(log[i].ci);
      }

      const lineColor = dark ? 'rgba(203, 213, 225, 0.78)' : 'rgba(51, 65, 85, 0.8)';
      if (count >= 2) {
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.trendXs, fl.trendYs, count);
        ctx.stroke();
      }
      for (let i = 0; i < count; i++) {
        const isHov = hovered?.ts === log[i].ts;
        ctx.beginPath();
        ctx.arc(fl.trendXs[i], fl.trendYs[i], isHov ? 4 : 2.3, 0, Math.PI * 2);
        ctx.fillStyle = isHov ? color : lineColor;
        ctx.fill();
      }
    } else if (live === null) {
      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Saved hardware snapshots will appear here', padL + plotW / 2, padT + plotH / 2 + 3);
    }

    if (live !== null) {
      const x = padL + plotW;
      ctx.beginPath();
      ctx.arc(x, mapY(live), 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    ctx.fillStyle = muted;
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(hi.toFixed(1), padL - 6, padT + 6);
    ctx.fillText(lo.toFixed(1), padL - 6, padT + plotH);
    ctx.textAlign = 'left';
  }, []);

  const handleTrendPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (logChrono.length === 0) {
        setTrendHover(null);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const width = trendSizeRef.current.width || rect.width;
      const padL = 34;
      const padR = 14;
      const plotW = Math.max(40, width - padL - padR);
      const fracIdx = ((px - padL) / plotW) * RESILIENCE_TREND_POINTS;
      const idx = Math.round(fracIdx);
      if (idx >= 0 && idx < logChrono.length) {
        setTrendHover(logChrono[idx]);
      } else {
        setTrendHover(null);
      }
    },
    [logChrono]
  );

  // Actions: Anchor (real hardware persisted vs demo session-only in memory)
  const toggleAnchor = () => {
    if (stored.anchor) {
      setStored(prev => clearStoredResilienceAnchor(prev));
      setEphemeralAnchor(null);
      return;
    }
    if (ephemeralAnchor) {
      setEphemeralAnchor(null);
      return;
    }
    if (display.ci === null || display.level === 4 || quality.sqiGated || !quality.isSignalFresh) return;

    const candidate: ResilienceAnchorRecord = {
      entropy: display.entropy.slice(),
      ci: display.ci,
      ts: Date.now()
    };

    if (persistenceGuard.allowed) {
      const res = persistResilienceAnchor(stored, candidate, {
        isConnected,
        isSimulating,
        isSignalFresh: quality.isSignalFresh,
        sqiGated: quality.sqiGated,
        ciDefined: display.ci !== null,
        unstructured: false
      });
      if (res.persisted) {
        setStored(res.stored);
        setEphemeralAnchor(null);
        flashNotice(
          isIntuitive ? 'Reference saved to your device.' : 'Hardware anchor saved to local storage.',
          'emerald'
        );
      }
    } else {
      // Safe session-only visual overlay; strictly ZERO localStorage writes while simulating or disconnected
      setEphemeralAnchor({ ...candidate, ephemeral: true });
      flashNotice(
        isSimulating
          ? 'Demo reference pinned for this session only (not saved to hardware history).'
          : 'Offline reference pinned for this session only (connect live sensor to persist).',
        'amber'
      );
    }
  };

  const makeRecord = useCallback(
    (auto: boolean): ResilienceLogRecord => ({
      ts: Date.now(),
      ci: +(display.ci as number).toFixed(3),
      meanSe: +display.meanSe.toFixed(3),
      persistence: display.persistence !== null ? +display.persistence.toFixed(3) : null,
      beats: display.beats,
      ...(auto ? { auto: true } : {})
    }),
    [display.ci, display.meanSe, display.persistence, display.beats]
  );

  const logSnapshot = () => {
    if (!persistenceGuard.allowed) {
      const msg =
        persistenceGuard.reason === 'SIMULATING'
          ? 'Demo mode active — connect a live sensor to save snapshots.'
          : persistenceGuard.reason === 'DISCONNECTED'
            ? 'Sensor disconnected — live hardware required to save snapshots.'
            : persistenceGuard.reason === 'SQI_GATED'
              ? 'Signal noise detected — wait for clean beats before saving.'
              : persistenceGuard.reason === 'UNSTRUCTURED'
                ? 'Rhythm looks unstructured — settle beats before saving.'
                : 'Wait until all 5 scales are ready before saving.';
      flashNotice(msg, 'amber');
      return;
    }

    const rec = makeRecord(false);
    const res = persistResilienceSnapshot(stored, rec, {
      isConnected,
      isSimulating,
      isSignalFresh: quality.isSignalFresh,
      sqiGated: quality.sqiGated,
      ciDefined: display.ci !== null,
      unstructured: display.level === 4
    });

    if (!res.persisted) return;
    setStored(res.stored);

    if (canLogToMemory) {
      try {
        // Log actual paced cadence only when central Breath Pacer is running; never fabricate 6.0 for free breathing
        const loggedCadence =
          breathCtx.isPaced && breathCtx.rateBpm !== null
            ? breathCtx.rateBpm
            : isPacerRunning && breathCadenceBpm
              ? breathCadenceBpm
              : null;
        appendCoherenceSession({
          bpm: Math.round(bpm || 0),
          rmssd: Math.round(rmssd || 0),
          coherenceScore: Math.round(coherenceScore || 0),
          syntropyIndex: Math.round(syntropyIndex || 0),
          breathCadenceBpm: loggedCadence,
          note: `MSE Resilience · CI ${ciText} · slope vs surrogate ${persistenceText}${
            display.persistenceSig ? ' (p<=0.05)' : ''
          } · ${display.beats} beats`
        });
      } catch {
        // Coherence memory unavailable
      }
    }
    setJustLogged(true);
  };

  // Silent background trend: strictly gated on connected live hardware, clean SQI, fresh signal, visible & powered
  useEffect(() => {
    if (
      !persistenceGuard.allowed ||
      isFrozen ||
      isHidden ||
      !isPowered ||
      display.beats < RESILIENCE_AUTO_LOG_MIN_BEATS
    ) {
      return;
    }
    const lastTs = stored.log[0]?.ts ?? 0;
    if (Date.now() - lastTs < RESILIENCE_AUTO_LOG_MS) return;

    const res = persistResilienceSnapshot(stored, makeRecord(true), {
      isConnected,
      isSimulating,
      isSignalFresh: quality.isSignalFresh,
      sqiGated: quality.sqiGated,
      ciDefined: display.ci !== null,
      unstructured: display.level === 4
    });
    if (res.persisted) {
      setStored(res.stored);
    }
  }, [
    display.computedAt,
    display.beats,
    display.ci,
    display.level,
    persistenceGuard.allowed,
    isFrozen,
    isHidden,
    isPowered,
    isConnected,
    isSimulating,
    quality.isSignalFresh,
    quality.sqiGated,
    stored,
    makeRecord
  ]);

  const clearLog = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setStored(prev => clearStoredResilienceLog(prev));
    setConfirmClear(false);
    setTrendHover(null);
  };

  const exportCsv = () => {
    if (stored.log.length === 0) return;
    try {
      const csv = formatResilienceLogCsv(stored.log);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resilience-mse-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Download unsupported
    }
  };

  // Unified central Breath Pacer trigger (never spawns a duplicate internal pacer)
  const canDrivePacer = Boolean(onSetPacerRate || bridgeSnap?.onSetRateBpm);
  const handleToggleRecoveryPacer = () => {
    if (breathCtx.isPaced) {
      if (onStopPacer) onStopPacer();
      else bridgeSnap?.onToggleRun?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RECOVERY_PACE_BPM, true, RECOVERY_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RECOVERY_PACE_BPM, true, RECOVERY_INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };

  // Native audio toggle (strictly opt-in, respects AudioArbiter master mute)
  const handleToggleAudio = useCallback(() => {
    if (resilienceCanopyAudio.isActive()) {
      resilienceCanopyAudio.stop();
      return;
    }
    const started = resilienceCanopyAudio.start();
    if (!started) {
      flashNotice('Global audio is muted — unmute app audio to start Resilience Canopy sound.', 'amber');
    } else {
      resilienceCanopyAudio.update({
        meanSe: display.meanSe,
        persistence: display.persistence,
        ready: display.ci !== null,
        unstructured: display.level === 4,
        sqiGated: quality.sqiGated
      });
    }
  }, [display.meanSe, display.persistence, display.ci, display.level, quality.sqiGated, flashNotice]);

  // Quality summary line
  const qualityLine = isIntuitive
    ? `${display.beats} clean beats · ${validCount} of 5 zoom levels ready`
    : `${display.beats} clean beats · ${quality.effectiveArtifactPct.toFixed(1)}% artifacts · ${validCount}/5 scales`;

  // Dual-lens coaching cue (SQI-aware, warmup-aware, paced-breathing-aware)
  const coachingCue = (() => {
    if (quality.sqiGated) {
      return isIntuitive
        ? 'Extra movement or strap noise is active right now. Stay still briefly; saving and baseline updates are paused until beats settle.'
        : 'Signal quality gate active (>20% beat artifacts or epoch rejected). RCMSE display smoothing and baseline persistence are paused until clean NN beats return.';
    }
    if (calibrating) {
      if (quality.warmupStage === 'WAITING') {
        return isIntuitive
          ? 'Connect your heart sensor or start demo mode and sit comfortably. Resilience readings begin once steady beats flow.'
          : 'Awaiting fresh RR stream. Connect a live sensor or enable simulation to populate the 500-beat RCMSE buffer.';
      }
      if (isIntuitive) {
        return display.beats < RESILIENCE_MIN_BEATS
          ? `Sit comfortably and breathe normally (${display.beats}/${RESILIENCE_MIN_BEATS} beats). This reading needs a couple of minutes of clean heartbeats.`
          : `${validCount} of 5 zoom levels are ready. The wider views need more heartbeats, so keep going; no score is shown until all five are solid.`;
      }
      return display.beats < RESILIENCE_MIN_BEATS
        ? `Collecting artifact-free beats for RCMSE (${display.beats}/${RESILIENCE_MIN_BEATS} minimum; window is 500).`
        : `${validCount}/5 scales have enough template matches (≥ ${RESILIENCE_MIN_MATCHES}). CI is withheld until all five are defined; undefined scales are not counted as zero.`;
    }
    if (display.level === 4) {
      return isIntuitive
        ? 'Your beats look scattered, with no pattern from one to the next. That usually means a loose sensor or movement. Sit still and check the strap.'
        : `τ1 SampEn is not below the ${display.surrogateCount} shuffled surrogates (p > 0.05): variability is indistinguishable from uncorrelated noise, so CI ${ciText} is not interpreted as complexity. Check signal quality.`;
    }
    if (isIntuitive) {
      const vsNormal =
        zScore === null
          ? ''
          : zScore >= 0.5
            ? ' That is above your usual.'
            : zScore <= -0.5
              ? ' That is below your usual.'
              : ' That is right around your usual.';
      const pacerNote =
        display.level === 1 && breathCtx.isPaced
          ? ' Your breathing guide is active, which naturally makes your rhythm smooth and regular.'
          : '';
      return display.level === 3
        ? `Your heartbeat stays rich whether we zoom in or out.${vsNormal}`
        : display.level === 2
          ? `Healthy flexibility across zoom levels.${vsNormal}`
          : `Your rhythm is very regular right now.${pacerNote || ' That is expected during slow paced breathing and deep relaxation.'}${vsNormal}`;
    }
    const sigTxt = display.persistenceSig ? 'p ≤ 0.05' : 'n.s.';
    const anchorTxt = deltaCi !== null ? ` Δ ${deltaCi >= 0 ? '+' : ''}${deltaCi.toFixed(2)} vs anchor.` : '';
    const zTxt =
      zScore !== null
        ? ` z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs personal log (n=${personalBand!.n}).`
        : '';
    const pacerNote =
      display.level === 1 && breathCtx.isPaced && breathCtx.rateBpm
        ? ` Paced RSA (${breathCtx.rateBpm.toFixed(1)}/min) lowers short-scale SampEn by design.`
        : '';
    return `RCMSE CI ${ciText} (mean SampEn ${display.meanSe.toFixed(2)}/scale); slope vs surrogate ${persistenceText}/scale (${sigTxt}).${anchorTxt}${zTxt}${pacerNote}`;
  })();

  // Clean dark/light theme helpers
  const headingCls = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const subtleCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const mutedCls = isDarkMode ? 'text-slate-500' : 'text-slate-500';
  const cardSurfaceCls = isDarkMode
    ? 'bg-slate-900/50 border-slate-800/90'
    : 'bg-slate-50 border-slate-200';
  const stageContainerHeight = viewMode === 'SPLIT' || viewMode === 'FUZZY_CSD' ? 'h-80 sm:h-56' : 'h-56';

  const anchorCanSet =
    display.ci !== null && display.level !== 4 && !quality.sqiGated && quality.isSignalFresh;

  const cimvaCaptureAllowed =
    hardwarePersistable &&
    Boolean(cimvaCsd?.ready) &&
    !quality.sqiGated &&
    quality.isSignalFresh;

  const cimvaRiskColorCls =
    cimvaCsd?.csdRiskLevel === 'TIPPING_RISK'
      ? isDarkMode
        ? 'text-rose-400'
        : 'text-rose-700'
      : cimvaCsd?.csdRiskLevel === 'EARLY_WARNING'
        ? isDarkMode
          ? 'text-amber-400'
          : 'text-amber-700'
        : cimvaCsd?.csdRiskLevel === 'STABLE'
          ? isDarkMode
            ? 'text-teal-400'
            : 'text-teal-700'
          : subtleCls;

  const pd2Valid = Boolean(advancedComplexity?.ready && advancedComplexity.pd2Median > 0);
  const betaValid = Boolean(
    advancedComplexity?.ready && advancedComplexity.criticalityRegime !== 'CALIBRATING'
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Heart Rhythm Resilience',
        empirical: 'Multi-Scale Entropy & Resilience'
      }}
      subtitle={{
        intuitive: `How rich your rhythm is, up close and zoomed out · ${statusLabel}${isFrozen ? ' · Paused' : ''}`,
        empirical: `Refined Composite MSE (τ1–τ5) · ${statusLabel}${isFrozen ? ' · Frozen' : ''}`
      }}
      icon={<Sprout className={`w-4 h-4 ${isDarkMode ? 'text-teal-400' : 'text-teal-600'}`} />}
      headerContent={<HeaderStatusReadout label={copy.header} value={ciText} accentColor={statusColor} />}
      coachingCue={coachingCue}
      coachingPrefix={copy.coachingPrefix}
      coachingAccentColor={statusColor}
      haloAccentHex={statusColor}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => resilienceCanopyAudio.stop(),
        onPreempt: () => resilienceCanopyAudio.stop(),
        profileLabel: isIntuitive ? 'Calm Canopy Hum (160 Hz)' : 'Resilience Canopy Harmonics (160 Hz)',
        tuningSummary: display.ci !== null ? `CI ${ciText} · ${statusLabel}` : statusLabel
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
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate Banner (>20% beat artifacts or epoch rejected) */}
        {quality.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="font-medium leading-snug break-words">
                {isIntuitive
                  ? 'Signal noise detected — adjust your strap and stay still briefly. Saving and baseline updates are paused until beats settle.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — RCMSE smoothing, auto-logging, and baseline capture paused until clean NN intervals return.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {quality.effectiveArtifactPct > 0 ? `${quality.effectiveArtifactPct.toFixed(0)}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Warmup Progress Strip (explicit warmup states instead of misleading zeros) */}
        {quality.warmupStage !== 'READY' && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${
              isDarkMode ? 'bg-slate-900/45 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium leading-snug break-words ${headingCls}`}>
                {quality.warmupStage === 'WAITING'
                  ? isIntuitive
                    ? 'Waiting for heartbeats to start measuring adaptability...'
                    : 'Waiting for fresh RR intervals...'
                  : quality.warmupStage === 'COLLECTING'
                    ? isIntuitive
                      ? `Collecting clean heartbeats (${display.beats}/${RESILIENCE_MIN_BEATS}) before scoring`
                      : `Warming up RCMSE window (${display.beats}/${RESILIENCE_MIN_BEATS} clean beats needed)`
                    : isIntuitive
                      ? `Building all 5 zoom levels (${validCount}/5 ready) — full score appears once all 5 lock`
                      : `Defining coarse-grained scales (${validCount}/5 valid; CI withheld until all 5 pass ≥ ${RESILIENCE_MIN_MATCHES} matches)`}
              </span>
              <span className={`font-mono text-[10px] tabular-nums shrink-0 ${subtleCls}`}>
                {quality.warmupPct}%
              </span>
            </div>
            <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-teal-500 transition-all duration-500"
                style={{ width: `${Math.max(quality.warmupStage === 'WAITING' ? 0 : 4, quality.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Hardware / Simulation Provenance + Linked Breath Pacer Context Strip */}
        <div
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${cardSurfaceCls}`}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] shrink-0">
              <ShieldCheck
                className={`w-3.5 h-3.5 ${
                  hardwarePersistable
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                }`}
              />
              <span className={headingCls}>
                {hardwarePersistable
                  ? isIntuitive
                    ? 'Live Sensor · History Saved'
                    : 'Live Hardware · Persistence Active'
                  : isSimulating
                    ? isIntuitive
                      ? 'Demo Mode · Session Only'
                      : 'Simulator Model · Storage Protected'
                    : isIntuitive
                      ? 'No Live Sensor · Read-Only History'
                      : 'Standby · Connect Hardware to Persist'}
              </span>
            </span>

            {breathCtx.source !== 'NONE' && (
              <span className={`font-mono text-[10px] leading-snug break-words ${subtleCls}`}>
                ·{' '}
                {breathCtx.isPaced
                  ? isIntuitive
                    ? `Breathing Guide: ${breathCtx.phaseLabel ?? 'Active'}${breathCtx.rateBpm ? ` (${breathCtx.rateBpm.toFixed(1)}/min)` : ''}`
                    : `Central Pacer: ${breathCtx.phaseLabel ?? 'Active'}${breathCtx.rateBpm ? ` · ${breathCtx.rateBpm.toFixed(1)}/min` : ''}`
                  : `Chest ACC Resp: ${breathCtx.rateBpm?.toFixed(1) ?? '--'}/min`}
              </span>
            )}
          </div>

          {(canDrivePacer || onOpenBreathPacer) && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {canDrivePacer && (
                <button
                  type="button"
                  onClick={handleToggleRecoveryPacer}
                  className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    breathCtx.isPaced
                      ? isDarkMode
                        ? 'border-violet-500/50 bg-violet-500/15 text-violet-300'
                        : 'border-violet-400 bg-violet-50 text-violet-800'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                  title={
                    breathCtx.isPaced
                      ? 'Stop the linked central Breath Pacer'
                      : 'Start the linked central Breath Pacer at 6.0 breaths/min to compare paced vs spontaneous complexity'
                  }
                >
                  {breathCtx.isPaced ? <Square className="w-2.5 h-2.5" /> : <Wind className="w-3 h-3" />}
                  <span>
                    {breathCtx.isPaced
                      ? isIntuitive
                        ? 'Stop Guide'
                        : 'Stop Pacer'
                      : isIntuitive
                        ? 'Try 6/m Pacer'
                        : 'Pace 6.0/m'}
                  </span>
                </button>
              )}
              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`text-[10px] font-medium hover:underline whitespace-nowrap shrink-0 ${subtleCls}`}
                >
                  {isIntuitive ? 'Breathing Guide' : 'Breath Studio'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Transient status notice (mute warning, demo-only anchor feedback, save feedback) */}
        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              statusNotice.tone === 'emerald'
                ? isDarkMode
                  ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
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

        {/* Primary Action Strip */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl<ResilienceViewMode>
              ariaLabel={isIntuitive ? 'What to show' : 'Resilience stage layout'}
              options={[
                { value: 'SPLIT', label: copy.viewSplit },
                { value: 'FUZZY_CSD', label: copy.viewFuzzy },
                { value: 'CURVE', label: copy.viewCurve },
                { value: 'CANOPY', label: copy.viewCanopy }
              ]}
              value={viewMode}
              onChange={vm => {
                setViewMode(vm);
                setStageHover(null);
              }}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionToggleButton
                active={Boolean(activeAnchor)}
                onClick={toggleAnchor}
                icon={activeAnchor ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={
                  activeAnchor
                    ? activeAnchor.ephemeral
                      ? isIntuitive
                        ? 'Clear session ref'
                        : 'Clear Session Ref'
                      : isIntuitive
                        ? 'Clear reference'
                        : 'Clear Anchor'
                    : hardwarePersistable
                      ? isIntuitive
                        ? 'Keep as reference'
                        : 'Anchor'
                      : isIntuitive
                        ? 'Pin for session'
                        : 'Session Ref'
                }
                title={
                  hardwarePersistable
                    ? 'Save the current curve as a persistent hardware reference'
                    : 'Pin the current curve in memory for this session only (not written to localStorage)'
                }
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!activeAnchor && !anchorCanSet}
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={() => setIsFrozen(f => !f)}
                icon={isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={swayOn}
                onClick={() => setSwayOn(v => !v)}
                icon={<Wind className="w-3.5 h-3.5" />}
                label="Sway"
                title="Gentle canopy sway (off by default)"
                accent="emerald"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Fluid 60 FPS Main Stage Canvas */}
        <div
          className={`w-full ${stageContainerHeight} rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={handleStagePointerMove}
          onPointerLeave={() => setStageHover(null)}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              isIntuitive
                ? 'Curve of how rich your rhythm is at each zoom level, and a tree that grows with it'
                : 'Multiscale Fuzzy Entropy, CIMVA Critical Slowing Down, and RCMSE resilience canopy'
            }
          />
        </div>

        {/* Stage Legend + Interactive Hover Readout */}
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono min-w-0 ${subtleCls}`}>
          {stageHover ? (
            <span className={`font-semibold leading-snug break-words ${headingCls}`}>
              {stageHover.label}
            </span>
          ) : viewMode === 'FUZZY_CSD' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-0.5 bg-teal-400" />
                {isIntuitive ? 'Near zoom (1-5)' : 'Short scales (τ1-5)'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-0.5 bg-sky-400" />
                {isIntuitive ? 'Far zoom (6-20)' : 'Long scales (τ6-20)'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 border-t border-dashed border-amber-400" />
                {isIntuitive ? 'Slowing threshold' : 'CSD warn (AC1 0.85)'}
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-0.5" style={{ background: statusColor }} /> Live
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 border-t border-dashed border-slate-400" />
                {isIntuitive
                  ? 'Same beats, shuffled'
                  : `Shuffled surrogates (n=${display.surrogateCount || RESILIENCE_SURROGATES}, min-max)`}
              </span>
              {activeAnchor && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-3 border-t border-dashed border-amber-400" />
                  {activeAnchor.ephemeral
                    ? isIntuitive
                      ? 'Session ref (unsaved)'
                      : 'Session ref (in-memory)'
                    : isIntuitive
                      ? 'Reference'
                      : 'Anchor'}
                </span>
              )}
            </>
          )}
          <span className="ml-auto tabular-nums break-words">{qualityLine}</span>
        </div>

        {/* Core 4 RCMSE Readouts with Explicit Provenance */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={copy.ci}
            value={ciText}
            provenance={directProvenance}
            sublabel={
              display.ci === null || !quality.isSignalFresh
                ? `${validCount}/5 ${isIntuitive ? 'zoom levels ready' : 'scales defined'}`
                : deltaCi !== null
                  ? isIntuitive
                    ? `${deltaCi >= 0 ? 'up' : 'down'} ${Math.abs(deltaCi).toFixed(2)} from reference`
                    : `Δ ${deltaCi >= 0 ? '+' : ''}${deltaCi.toFixed(2)} vs anchor`
                  : zScore !== null
                    ? isIntuitive
                      ? zScore >= 0.5
                        ? 'Above your usual'
                        : zScore <= -0.5
                          ? 'Below your usual'
                          : 'Around your usual'
                      : `z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs your log`
                    : copy.ciSub
            }
            tooltip={
              isIntuitive
                ? 'One score for how rich and varied your rhythm is at all five zoom levels. Shown once every level has enough beats.'
                : 'Sum of Refined Composite Sample Entropy across scales τ1..τ5. Shown only when every scale meets minimum match counts.'
            }
            accentColor={statusColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.fine}
            value={quality.isSignalFresh && display.valid[0] ? scale1.toFixed(2) : '--'}
            provenance={directProvenance}
            sublabel={
              quality.isSignalFresh && display.valid[0]
                ? copy.fineSub
                : isIntuitive
                  ? 'Needs more heartbeats'
                  : 'Needs more beats'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.coarse}
            value={quality.isSignalFresh && display.valid[4] ? scale5.toFixed(2) : '--'}
            provenance={directProvenance}
            sublabel={
              quality.isSignalFresh && display.valid[4]
                ? copy.coarseSub
                : isIntuitive
                  ? 'Needs more heartbeats'
                  : 'Needs more beats'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.margin}
            value={persistenceText}
            provenance={modelProvenance}
            sublabel={
              display.persistence === null || !quality.isSignalFresh
                ? display.ci === null
                  ? isIntuitive
                    ? 'Needs all 5 zoom levels'
                    : 'Needs all 5 scales'
                  : 'Needs more beats'
                : isIntuitive
                  ? display.persistenceSig
                    ? 'Clearly better than shuffled'
                    : 'About the same as shuffled'
                  : `${copy.marginSub} · ${display.persistenceSig ? 'p ≤ 0.05' : 'n.s.'}`
            }
            tooltip={
              isIntuitive
                ? 'Compares how well your rhythm stays rich when zoomed out against the same beats in random order. Higher means real structure.'
                : 'Least-squares slope advantage of RCMSE across scales 1 to 5 vs the shuffled surrogate ensemble. Positive and significant indicates true cross-scale memory.'
            }
            accentColor={
              display.persistenceSig && (display.persistence ?? 0) > 0 && quality.isSignalFresh
                ? isDarkMode
                  ? '#2dd4bf'
                  : '#0f766e'
                : undefined
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Pillar 3: Multiscale FuzzyEn, PD2, Hayano λ25s, 1/f β & CIMVA Critical Slowing Down */}
        {(advancedComplexity?.ready || cimvaCsd?.ready) && (
          <div className="flex flex-col gap-2.5 min-w-0">
            {advancedComplexity?.fatTailBurstFlag && (
              <div
                className={`rounded-lg border px-3 py-1.5 text-[11px] leading-snug break-words ${
                  isDarkMode
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <strong>
                  {isIntuitive
                    ? `Sudden Heart-Rate Surges Detected (${advancedComplexity.nonGaussianityLambda25.toFixed(2)}):`
                    : `Hayano Fat-Tail Burst Detected (λ25s = ${advancedComplexity.nonGaussianityLambda25.toFixed(2)}):`}
                </strong>{' '}
                {isIntuitive
                  ? 'Sharp, uneven spikes appeared in your rhythm — brief bursts like these often reflect sympathetic tension or movement.'
                  : 'Leptokurtic intermittent heart-rate surges detected — non-Gaussian bursts increase sympathetic stress load.'}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
              <MetricReadout
                label={copy.fuzzyCard}
                value={
                  preparedFuzzy.ready
                    ? `${preparedFuzzy.area1to5.toFixed(1)} / ${
                        preparedFuzzy.hasScale6Plus ? preparedFuzzy.area6to20.toFixed(1) : '--'
                      }`
                    : '--'
                }
                provenance={directProvenance}
                sublabel={copy.fuzzySub}
                accentColor={isDarkMode ? '#2dd4bf' : '#0f766e'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.pd2Card}
                value={pd2Valid ? advancedComplexity!.pd2Median.toFixed(2) : '--'}
                provenance={modelProvenance}
                sublabel={
                  pd2Valid
                    ? `range ${advancedComplexity!.pd2Min.toFixed(1)}-${advancedComplexity!.pd2Max.toFixed(1)}`
                    : copy.pd2Sub
                }
                accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.lambdaCard}
                value={advancedComplexity?.ready ? advancedComplexity.nonGaussianityLambda25.toFixed(2) : '--'}
                provenance={modelProvenance}
                sublabel={
                  advancedComplexity?.ready
                    ? advancedComplexity.fatTailBurstFlag
                      ? copy.lambdaSubBurst
                      : copy.lambdaSubCalm
                    : isIntuitive
                      ? 'warming up'
                      : 'calibrating'
                }
                accentColor={
                  advancedComplexity?.fatTailBurstFlag
                    ? isDarkMode
                      ? '#fbbf24'
                      : '#b45309'
                    : isDarkMode
                      ? '#94a3b8'
                      : '#64748b'
                }
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.betaCard}
                value={betaValid ? advancedComplexity!.spectralSlopeBeta.toFixed(2) : '--'}
                provenance={modelProvenance}
                sublabel={formatCriticalityRegime(advancedComplexity?.criticalityRegime, lens)}
                accentColor={
                  advancedComplexity?.criticalityRegime === 'PINK_CRITICAL'
                    ? isDarkMode
                      ? '#2dd4bf'
                      : '#0f766e'
                    : advancedComplexity?.criticalityRegime === 'BROWN_RIGID'
                      ? isDarkMode
                        ? '#fbbf24'
                        : '#b45309'
                      : isDarkMode
                        ? '#a78bfa'
                        : '#7c3aed'
                }
                isDarkMode={isDarkMode}
              />
            </div>

            {cimvaCsd && (
              <div className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${cardSurfaceCls}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
                  <span className={`font-semibold leading-snug break-words min-w-0 ${headingCls}`}>
                    {copy.cimvaPanelTitle} ·{' '}
                    <span className={cimvaRiskColorCls}>{formatCimvaRisk(cimvaCsd.csdRiskLevel, lens)}</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onCaptureCimvaBaseline && (
                      <button
                        type="button"
                        disabled={!cimvaCaptureAllowed}
                        title={
                          isSimulating
                            ? 'Disabled during simulation to protect personal CIMVA baseline'
                            : !isConnected
                              ? 'Connect live hardware sensor to capture personal CIMVA baseline'
                              : quality.sqiGated
                                ? 'Paused while signal noise is elevated'
                                : 'Capture current clean live session as personal CIMVA baseline'
                        }
                        onClick={() => {
                          if (cimvaCaptureAllowed) onCaptureCimvaBaseline();
                        }}
                        className={`px-2 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                          isDarkMode
                            ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-teal-500/60'
                            : 'bg-white border-slate-300 text-slate-700 hover:border-teal-500'
                        }`}
                      >
                        {!hardwarePersistable
                          ? isIntuitive
                            ? 'Live Sensor Needed'
                            : 'Live Sensor Required'
                          : cimvaBaseline
                            ? isIntuitive
                              ? 'Update Baseline'
                              : 'Update CIMVA Baseline'
                            : isIntuitive
                              ? 'Save Baseline'
                              : 'Capture CIMVA Baseline'}
                      </button>
                    )}
                    {cimvaBaseline && onClearCimvaBaseline && (
                      <button
                        type="button"
                        onClick={onClearCimvaBaseline}
                        className={`px-2 py-0.5 rounded border text-[10px] whitespace-nowrap shrink-0 transition-colors ${
                          isDarkMode
                            ? 'border-slate-700 text-slate-400 hover:text-rose-400'
                            : 'border-slate-300 text-slate-600 hover:text-rose-700'
                        }`}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums min-w-0">
                  <div className="min-w-0">
                    <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>
                      {copy.lag1Label}
                    </span>
                    <span className={`font-semibold break-words ${headingCls}`}>
                      {cimvaCsd.ready ? cimvaCsd.lag1Autocorr.toFixed(2) : '--'}
                      {cimvaCsd.personalAcDeltaPct !== null
                        ? ` (${cimvaCsd.personalAcDeltaPct >= 0 ? '+' : ''}${cimvaCsd.personalAcDeltaPct.toFixed(0)}%)`
                        : ''}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>
                      {copy.varSkewLabel}
                    </span>
                    <span className={`font-semibold break-words ${headingCls}`}>
                      {cimvaCsd.ready
                        ? `${cimvaCsd.varianceShiftPct >= 0 ? '+' : ''}${cimvaCsd.varianceShiftPct.toFixed(0)}% · ${cimvaCsd.skewnessShift.toFixed(2)}`
                        : '--'}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>
                      {copy.flickerLabel}
                    </span>
                    <span className={`font-semibold break-words ${headingCls}`}>
                      {cimvaCsd.ready ? cimvaCsd.flickeringIndex.toFixed(2) : '--'}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className={`block text-[10px] leading-snug break-words ${mutedCls}`}>
                      {copy.weberLabel}
                    </span>
                    <span
                      className={`font-semibold break-words ${
                        cimvaCsd.ready
                          ? cimvaCsd.weberFastRecovery
                            ? isDarkMode
                              ? 'text-teal-400'
                              : 'text-teal-700'
                            : isDarkMode
                              ? 'text-amber-400'
                              : 'text-amber-700'
                          : subtleCls
                      }`}
                    >
                      {cimvaCsd.ready ? (cimvaCsd.weberFastRecovery ? copy.weberFast : copy.weberSlow) : '--'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2024-2026 Frontier Strips: DDFA & DistEn */}
        {(ddfa || distEntropy) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 min-w-0">
            <DdfaThresholdStrip ddfa={ddfa} isDarkMode={isDarkMode} />
            <DistEntropyComplexityStrip
              distEntropy={distEntropy}
              sampEn={
                Number.isFinite(sampEn) && sampEn > 0
                  ? sampEn
                  : display.valid[0] && Number.isFinite(display.entropy[0]) && display.entropy[0] > 0
                    ? display.entropy[0]
                    : 0
              }
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Saved Hardware CI Trend & Export */}
        <div
          className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${
            isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 justify-between min-w-0">
            <div className={`text-[11px] font-medium min-w-0 leading-snug break-words ${headingCls}`}>
              {isIntuitive ? 'Your history' : 'Saved CI trend'}
              <span className={`ml-2 font-mono text-[10px] ${subtleCls}`}>
                {trendHover
                  ? `${new Date(trendHover.ts).toLocaleDateString()} ${new Date(trendHover.ts).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })} · CI ${trendHover.ci.toFixed(2)}${
                      trendHover.persistence !== null
                        ? ` · slope ${trendHover.persistence >= 0 ? '+' : ''}${trendHover.persistence.toFixed(2)}`
                        : ''
                    } · ${trendHover.beats} beats`
                  : personalBand
                    ? isIntuitive
                      ? `shaded = your usual range (${personalBand.n} snapshots)`
                      : `band = mean ±1σ (${personalBand.mean.toFixed(2)} ± ${personalBand.sd.toFixed(2)}, n=${personalBand.n})`
                    : isIntuitive
                      ? `your usual range shows after ${RESILIENCE_MIN_BAND_N} saves (${stored.log.length} so far)`
                      : `usual-range band appears after ${RESILIENCE_MIN_BAND_N} snapshots (${stored.log.length} so far)`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <ActionToggleButton
                active={justLogged}
                onClick={logSnapshot}
                icon={justLogged ? <Check className="w-3.5 h-3.5" /> : <NotebookPen className="w-3.5 h-3.5" />}
                label={
                  justLogged
                    ? isIntuitive
                      ? 'Saved'
                      : 'Logged'
                    : isIntuitive
                      ? 'Save now'
                      : canLogToMemory
                        ? 'Log to Memory'
                        : 'Log Snapshot'
                }
                title={
                  !persistenceGuard.allowed
                    ? persistenceGuard.reason === 'SIMULATING'
                      ? 'Disabled in demo mode — live hardware required'
                      : persistenceGuard.reason === 'DISCONNECTED'
                        ? 'Connect live hardware sensor to log snapshots'
                        : persistenceGuard.reason === 'SQI_GATED'
                          ? 'Paused while signal artifacts exceed 20%'
                          : 'Available once all 5 clean scales are ready'
                    : canLogToMemory
                      ? 'Save to your resilience trend and to Coherence Memory'
                      : 'Save to your resilience trend'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                disabled={!persistenceGuard.allowed}
              />
              {stored.log.length > 0 && (
                <ActionToggleButton
                  active={false}
                  onClick={exportCsv}
                  icon={<Download className="w-3.5 h-3.5" />}
                  label="CSV"
                  title="Export saved hardware resilience log as CSV"
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              )}
              <ActionToggleButton
                active={confirmClear}
                onClick={clearLog}
                icon={<Trash2 className="w-3.5 h-3.5" />}
                label={
                  confirmClear
                    ? isIntuitive
                      ? 'Tap again to clear'
                      : 'Confirm Clear'
                    : isIntuitive
                      ? `Clear history (${stored.log.length})`
                      : `Clear Log (${stored.log.length})`
                }
                accent="rose"
                isDarkMode={isDarkMode}
                disabled={stored.log.length === 0}
              />
            </div>
          </div>
          <div
            className="w-full h-16 cursor-crosshair"
            onPointerMove={handleTrendPointerMove}
            onPointerLeave={() => setTrendHover(null)}
          >
            <CanvasStage
              mode="ondemand"
              redrawKey={`${stored.log.length}-${stored.log[0]?.ts ?? 0}-${display.computedAt}-${
                activeAnchor ? `${activeAnchor.ts}-${activeAnchor.ephemeral ? 'e' : 'p'}` : 'none'
              }-${isDarkMode}-${statusColor}-${quality.isSignalFresh}-${trendHover?.ts ?? 0}`}
              onDraw={handleTrendDraw}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Your saved resilience scores with your usual range'
                  : 'Saved complexity index snapshots with personal baseline band and live value'
              }
            />
          </div>
        </div>

        {/* Tri-Lens Scientific Panel */}
        <DualLensPanel
          laymanTitle="Measuring Deep Adaptability Across Short & Long Time Scales"
          laymanBody="True heart resilience is not a rigid metronome and not random static — it is the ability to stay rich and adaptable whether you look beat-by-beat or zoom out across longer stretches. Comparing your live curve against scrambled copies of your own beats confirms that the richness is real living structure rather than sensor noise, while rolling stability checks spot fatigue or strain early."
          laymanTakeaway="Intuitive cue: A curve that stays elevated above the dashed shuffled band across all 5 zoom levels signals deep, flexible adaptability."
          classicalTitle="Refined Composite MSE (τ1-5), 20-Scale RC-FuzzyEn, PD2, Hayano λ25s & CIMVA CSD"
          classicalBody="Refined Composite Multiscale Entropy (RCMSE) pools template matches across all τ start offsets (m=2, r=0.15σ) and tests against 19 shuffled surrogates to separate true multiscale complexity from uncorrelated noise. Continuous exponential fuzzy membership (RC-FuzzyEn across 20 scales, Area 1-5 vs Area 6-20) stabilizes short recordings. Skinner-Vybiral PD2 tracks non-stationary dimensionality, Hayano λ25s detects leptokurtic fat-tail bursts, 1/f slope β monitors pink criticality (~ -1), and Ahmad & Seely's rolling CIMVA engine (10m window, 2m step) tracks Critical Slowing Down alongside Weber's 35.5 ms RMSSD recovery split."
          classicalFormula="RCMSE(τ) = -ln(ΣA_k / ΣB_k) · FuzzyEn(τ1..20) · PD2 · λ25s · 1/f β ≈ -1.0 · CIMVA CSD (Lag-1 AC, Var, Skew, Weber 35.5ms)"
          frontierTitle="Edge-of-Chaos Pink Criticality & Adaptive Fractal Branching"
          frontierBody="Healthy living systems operate near a 1/f pink critical boundary — neither frozen into brown rigidity nor dissolved into white noise. Persistent information across nested temporal horizons reflects multi-loop autonomic memory, while Critical Slowing Down reveals shrinking basin elasticity before a physiological state transition occurs."
          frontierCitation="Costa (2002) · Wu (2014) · Chen (2007) · Skinner & Vybiral · Hayano (2011) · Ahmad & Seely (2009) · Weber (2010)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
