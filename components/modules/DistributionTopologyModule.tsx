import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Triangle,
  Wind,
  X
} from 'lucide-react';
import type { BaevskyMetrics, BreathPhase, SanitizerReport } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  binsToCsv,
  computeDistribution,
  DistributionStats,
  DistributionWindow,
  GEOMETRIC_MIN_MINUTES
} from '../../services/distributionTopology';
import {
  classifyBaevskyZone,
  clearHardwareBaseline,
  computeBaselineDelta,
  computeDistributionEnrichment,
  detectRrBufferChange,
  DISTRIBUTION_MIN_BEATS,
  DISTRIBUTION_SIGNAL_STALE_MS,
  DistributionBaselineSnapshot,
  DistributionTrendPoint,
  evaluateDistributionQuality,
  persistHardwareBaseline,
  prepareDistributionRenderData,
  readDistributionBaseline,
  resolveDistributionProvenance,
  RrBufferFingerprint,
  SiMode,
  summarizeTrend
} from '../../services/distributionDsp';
import { distributionHarmonicAudio } from '../../services/distributionAudio';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { DistributionIntuitiveBento } from './distribution/DistributionIntuitiveBento';
import { DistributionEmpiricalBento } from './distribution/DistributionEmpiricalBento';
import { computeDistributionIntuitiveSummary } from './distribution/distributionIntuitiveCanvas';
import {
  glide,
  smoothGaussian1D,
  SpectrumFluid,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';

interface DistributionTopologyModuleProps {
  id: string;
  index: number;
  rrIntervals: number[];
  /** Legacy worker metrics; the module recomputes everything from one windowed series. */
  baevsky?: BaevskyMetrics;
  hti?: number;
  tinn?: number;
  skewness?: number;
  kurtosis?: number;
  sanitizerReport?: SanitizerReport;
  /** Optional Gold Standard telemetry & hardware status props (safe fallbacks when omitted). */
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

type BinWidthMs = 20 | 35 | 50;

const TREND_MAX_POINTS = 900;
const TREND_INTERVAL_MS = 1000;
const FRESHNESS_CHECK_MS = 1000;
const RESONANCE_PACE_BPM = 6.0;
const RESONANCE_INHALE_FRAC = 0.42;

const ZONE_META: Record<
  BaevskyMetrics['zone'],
  {
    intuitive: string;
    empirical: string;
    darkColor: string;
    lightColor: string;
  }
> = {
  ATHLETE: {
    intuitive: 'Relaxed & Flexible',
    empirical: 'Low SI (<50)',
    darkColor: '#38bdf8',
    lightColor: '#0284c7'
  },
  READY: {
    intuitive: 'Balanced',
    empirical: 'Normal SI (50-100)',
    darkColor: '#34d399',
    lightColor: '#059669'
  },
  LOAD: {
    intuitive: 'Working Hard',
    empirical: 'Elevated SI (100-150)',
    darkColor: '#fbbf24',
    lightColor: '#b45309'
  },
  STRESS: {
    intuitive: 'Stressed & Tight',
    empirical: 'High SI (>150)',
    darkColor: '#f43f5e',
    lightColor: '#be123c'
  }
};

interface LensLabels {
  headerSi: (robust: boolean) => string;
  siCaption: (robust: boolean) => string;
  hti: string;
  tinn: string;
  tau: string;
  skew: string;
  kurt: string;
  kdeLegend: string;
  tinnLegend: (valid: boolean) => string;
  outlierLegend: string;
  deltaMo: string;
  deltaSi: string;
  deltaWidth: string;
}

const LENS_LABELS: Record<'INTUITIVE' | 'CLASSICAL', LensLabels> = {
  INTUITIVE: {
    headerSi: () => 'Stress',
    siCaption: () => 'stress score',
    hti: 'Spread Score',
    tinn: 'Base Width',
    tau: 'Tail Smoothness',
    skew: 'Lean',
    kurt: 'Peakiness',
    kdeLegend: 'your shape now',
    tinnLegend: valid => (valid ? 'triangle fit' : 'triangle fit (early)'),
    outlierLegend: 'unusual beats',
    deltaMo: 'Typical beat shift',
    deltaSi: 'Stress change',
    deltaWidth: 'Spread change'
  },
  CLASSICAL: {
    headerSi: robust => (robust ? 'rSI' : 'SI'),
    siCaption: robust => `${robust ? 'robust ' : ''}SI (s^-2)`,
    hti: 'Triangular Index (HTI)',
    tinn: 'TINN Base',
    tau: 'Neg-Exp Decay tau',
    skew: 'Skewness (g1)',
    kurt: 'Excess Kurtosis (g2)',
    kdeLegend: 'KDE (live)',
    tinnLegend: valid => (valid ? 'TINN N-M' : 'TINN N-M (provisional)'),
    outlierLegend: 'outside 2.5-97.5%',
    deltaMo: 'Delta Mo vs baseline',
    deltaSi: 'Delta SI vs baseline',
    deltaWidth: 'Delta 95% width'
  }
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const formatSiDisplay = (si: number): string => (si >= 999 ? '>999' : String(Math.round(si)));

const PAD = { l: 38, r: 16, t: 22, b: 28 };
const TREND_PAD = { l: 34, r: 12, t: 8, b: 16 };

/**
 * RR Distribution Topology & Baevsky Stress.
 * One artifact-cleaned, windowed RR series drives the 60 fps histogram, KDE, Task Force TINN
 * triangle (true N-Mo-M fit), Baevsky SI (classic + robust), HTI, and higher moments.
 */
export const DistributionTopologyModule: React.FC<DistributionTopologyModuleProps> = ({
  id,
  index,
  rrIntervals,
  sanitizerReport,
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
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;
  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';
  const L = LENS_LABELS[lens];

  // Unified central Breath Pacer linkage (never spawns a duplicate internal pacer)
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

  const [binSize, setBinSize] = useState<BinWidthMs>(50);
  const [windowSel, setWindowSel] = useState<DistributionWindow>(2);
  const [siMode, setSiMode] = useState<SiMode>('robust');
  const [showTinn, setShowTinn] = useState<boolean>(true);
  // Persisted hardware baseline (read-only load on mount) + ephemeral session baseline for demo/offline
  const [savedBaseline, setSavedBaseline] = useState<DistributionBaselineSnapshot | null>(() =>
    readDistributionBaseline()
  );
  const [sessionBaseline, setSessionBaseline] = useState<DistributionBaselineSnapshot | null>(null);
  const [frozenRr, setFrozenRr] = useState<number[] | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState<number>(0);
  const [isSignalStale, setIsSignalStale] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(null);
  const [audioActive, setAudioActive] = useState<boolean>(() => distributionHarmonicAudio.isActive());

  const noticeTimerRef = useRef<number | null>(null);
  const prevFingerprintRef = useRef<RrBufferFingerprint | null>(null);
  const lastBeatAtRef = useRef<number>(0);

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

  // Keep native audio UI strictly synced with AudioArbiter & Master Mute
  useEffect(() => distributionHarmonicAudio.subscribe(setAudioActive), []);

  // Pause & suspend native audio whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      distributionHarmonicAudio.stop();
    } else if (isHidden) {
      distributionHarmonicAudio.onUnmount();
    }
    return () => {
      distributionHarmonicAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  // ---------- Per-beat cached DSP (NEVER inside 60 fps canvas draw loops) ----------
  const effectiveBinSize: BinWidthMs = isIntuitive ? 35 : binSize;
  const effectiveSiMode: SiMode = isIntuitive ? 'robust' : siMode;
  const effectiveShowTinn = isIntuitive ? false : showTinn;
  const isDerivedRr = Boolean(isConnected && !isSimulating && hasNativeRr === false);
  const sourceRr = frozenRr ?? rrIntervals;
  const stats: DistributionStats = useMemo(
    () => computeDistribution(sourceRr, windowSel, effectiveBinSize),
    [sourceRr, windowSel, effectiveBinSize]
  );

  const quality = useMemo(
    () =>
      evaluateDistributionQuality({
        stats,
        rawRr: sourceRr,
        windowSel,
        sanitizerReport,
        externalEpochRejected: epochRejected,
        externalArtifactRate: artifactRate,
        isConnected,
        isSimulating,
        isFrozen: Boolean(frozenRr),
        lastBeatAtMs: lastBeatAtRef.current,
        nowMs: isSignalStale ? lastBeatAtRef.current + DISTRIBUTION_SIGNAL_STALE_MS + 1 : Date.now()
      }),
    [
      stats,
      sourceRr,
      windowSel,
      sanitizerReport,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      frozenRr,
      isSignalStale
    ]
  );

  const activeBaseline = sessionBaseline ?? savedBaseline;
  const isSessionBaseline = sessionBaseline !== null;

  const renderCache = useMemo(
    () => prepareDistributionRenderData(stats, effectiveBinSize, activeBaseline),
    [stats, effectiveBinSize, activeBaseline]
  );

  const enrichment = useMemo(() => computeDistributionEnrichment(stats), [stats]);

  const hasData = quality.hasData;
  const displaySi = effectiveSiMode === 'robust' ? stats.robustSi : stats.baevsky.si;
  const zoneKey = classifyBaevskyZone(displaySi, hasData);
  const zone = ZONE_META[zoneKey];
  const zoneLabel = isIntuitive ? zone.intuitive : zone.empirical;
  const zoneColor = hasData
    ? isDarkMode
      ? zone.darkColor
      : zone.lightColor
    : isDarkMode
      ? '#64748b'
      : '#64748b';
  const moMs = stats.baevsky.mo * 1000;

  // Honest provenance badges (simulated / disconnected never labeled MEASURED)
  const directProvenance = resolveDistributionProvenance('DIRECT', isConnected, isSimulating);
  const modelProvenance = resolveDistributionProvenance('MODEL', isConnected, isSimulating);
  const exploratoryProvenance = resolveDistributionProvenance('EXPLORATORY', isConnected, isSimulating);

  // Feed live distribution state into opt-in native audio engine when active
  useEffect(() => {
    if (!audioActive) return;
    distributionHarmonicAudio.update({
      si: displaySi,
      robustRangeMs: stats.robustRangeMs,
      ready: hasData && !quality.sqiGated && !quality.isStale
    });
  }, [audioActive, displaySi, stats.robustRangeMs, hasData, quality.sqiGated, quality.isStale]);

  // ---------- Fluid visual caches & session SI trend ----------
  const fluidRef = useRef({
    kde: new SpectrumFluid({ omega: 5.2, floor: 0 }),
    bins: new SpectrumFluid({ omega: 6.2, floor: 0 }),
    minX: NaN,
    maxX: NaN,
    moMs: NaN,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    baseXs: new Float32Array(0),
    baseYs: new Float32Array(0)
  });

  const trendRef = useRef<DistributionTrendPoint[]>([]);
  const lastTrendAtRef = useRef(0);
  const [trendVersion, setTrendVersion] = useState(0);
  const [trendHoverVer, setTrendHoverVer] = useState(0);
  const trendHoverRef = useRef<{ x: number; y: number } | null>(null);
  const trendDrawRef = useRef({
    ceiling: 200,
    xs: new Float32Array(TREND_MAX_POINTS),
    ys: new Float32Array(TREND_MAX_POINTS)
  });

  const resetVisualCaches = useCallback(() => {
    const fl = fluidRef.current;
    fl.kde.reset();
    fl.bins.reset();
    fl.minX = NaN;
    fl.maxX = NaN;
    fl.moMs = NaN;
    trendRef.current = [];
    lastTrendAtRef.current = 0;
    trendDrawRef.current.ceiling = 200;
    setTrendVersion(v => v + 1);
  }, []);

  // Empty-buffer & session-reset protection + live beat freshness tracking
  useEffect(() => {
    const { transition, fingerprint } = detectRrBufferChange(prevFingerprintRef.current, rrIntervals);
    prevFingerprintRef.current = fingerprint;

    if (transition === 'EMPTY' || transition === 'RESET') {
      resetVisualCaches();
      setFrozenRr(null);
      setSessionBaseline(null);
      setHoverIdx(null);
      lastBeatAtRef.current = transition === 'RESET' && rrIntervals.length > 0 ? Date.now() : 0;
      setIsSignalStale(false);
    } else if (transition === 'NEW_BEAT') {
      lastBeatAtRef.current = Date.now();
      setIsSignalStale(false);
    }
  }, [rrIntervals, resetVisualCaches]);

  const latestRef = useRef({
    stats,
    quality,
    frozen: Boolean(frozenRr),
    rrLength: rrIntervals.length
  });
  latestRef.current = {
    stats,
    quality,
    frozen: Boolean(frozenRr),
    rrLength: rrIntervals.length
  };

  // Freshness stall detector (paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const h = window.setInterval(() => {
      const { frozen, rrLength } = latestRef.current;
      if (frozen || rrLength === 0 || lastBeatAtRef.current <= 0) {
        setIsSignalStale(prev => (prev ? false : prev));
        return;
      }
      const stale = Date.now() - lastBeatAtRef.current > DISTRIBUTION_SIGNAL_STALE_MS;
      setIsSignalStale(prev => (prev === stale ? prev : stale));
    }, FRESHNESS_CHECK_MS);
    return () => window.clearInterval(h);
  }, [isHidden, isPowered]);

  // Slow SI trend sampling (<=1 Hz, paused when hidden, powered off, frozen, stale, or SQI gated)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const h = window.setInterval(() => {
      const { stats: s, quality: q } = latestRef.current;
      if (!q.canRecordTrend) return;
      const now = Date.now();
      if (now - lastTrendAtRef.current < TREND_INTERVAL_MS - 50) return;
      lastTrendAtRef.current = now;
      trendRef.current.push({
        t: now,
        si: s.baevsky.si,
        robustSi: s.robustSi
      });
      if (trendRef.current.length > TREND_MAX_POINTS) trendRef.current.shift();
      setTrendVersion(v => v + 1);
    }, TREND_INTERVAL_MS);
    return () => window.clearInterval(h);
  }, [isHidden, isPowered]);

  // Precompute smoothed trend values & session summary at <=1 Hz (outside 60 fps canvas draw loop)
  const trendCache = useMemo(() => {
    const pts = trendRef.current;
    const n = pts.length;
    const raw = new Float64Array(n);
    let peakSi = 200;
    for (let i = 0; i < n; i++) {
      const v = Math.min(600, Math.max(0, siMode === 'robust' ? pts[i].robustSi : pts[i].si));
      raw[i] = v;
      if (v > peakSi) peakSi = v;
    }
    const smoothed = n >= 6 ? smoothGaussian1D(raw, 1.2) : raw;
    return {
      smoothed,
      peakSi,
      summary: summarizeTrend(pts, siMode)
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trendVersion, siMode]);
  const trendSummary = trendCache.summary;

  // ---------- High-contrast Dark + Light canvas palette ----------
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.12)',
            text: '#94a3b8',
            textMuted: '#64748b',
            textStrong: '#e2e8f0',
            barFill: 'rgba(56,189,248,0.16)',
            barHover: 'rgba(56,189,248,0.40)',
            barStroke: 'rgba(56,189,248,0.36)',
            robustBand: 'rgba(148,163,184,0.05)',
            outlier: 'rgba(244,63,94,0.52)',
            baselineStroke: 'rgba(226,232,240,0.44)',
            baselineMo: 'rgba(226,232,240,0.34)',
            tinnValid: 'rgba(251,191,36,0.84)',
            tinnProvisional: 'rgba(251,191,36,0.44)',
            tinnApex: '#fbbf24',
            moLine: 'rgba(255,255,255,0.45)',
            dotStroke: '#070a11',
            hoverLine: 'rgba(226,232,240,0.28)',
            trendLine: '#e2e8f0',
            trendFillTop: 'rgba(226,232,240,0.14)',
            trendFillBot: 'rgba(226,232,240,0.01)',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.35)',
            bandAlpha: 0.08
          }
        : {
            grid: 'rgba(15,23,42,0.09)',
            text: '#475569',
            textMuted: '#64748b',
            textStrong: '#0f172a',
            barFill: 'rgba(2,132,199,0.14)',
            barHover: 'rgba(2,132,199,0.32)',
            barStroke: 'rgba(2,132,199,0.40)',
            robustBand: 'rgba(15,23,42,0.04)',
            outlier: 'rgba(190,18,60,0.55)',
            baselineStroke: 'rgba(30,41,59,0.42)',
            baselineMo: 'rgba(30,41,59,0.32)',
            tinnValid: 'rgba(180,83,9,0.84)',
            tinnProvisional: 'rgba(180,83,9,0.44)',
            tinnApex: '#b45309',
            moLine: 'rgba(15,23,42,0.42)',
            dotStroke: '#f8fafc',
            hoverLine: 'rgba(15,23,42,0.22)',
            trendLine: '#1e293b',
            trendFillTop: 'rgba(30,41,59,0.12)',
            trendFillBot: 'rgba(30,41,59,0.01)',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(15,23,42,0.22)',
            bandAlpha: 0.09
          },
    [isDarkMode]
  );

  // ---------- 60 fps Primary Histogram + KDE + TINN + Baseline Draw ----------
  const layoutRef = useRef({ minX: 600, spanX: 500, plotW: 1 });
  const drawRef = useRef({
    stats,
    renderCache,
    trendCache,
    binSize,
    showTinn,
    activeBaseline,
    isDarkMode,
    zoneColor,
    hoverIdx,
    isIntuitive,
    isFrozen: Boolean(frozenRr),
    siMode,
    pal,
    hasSignal: quality.hasSignal
  });
  drawRef.current = {
    stats,
    renderCache,
    trendCache,
    binSize,
    showTinn,
    activeBaseline,
    isDarkMode,
    zoneColor,
    hoverIdx,
    isIntuitive,
    isFrozen: Boolean(frozenRr),
    siMode,
    pal,
    hasSignal: quality.hasSignal
  };

  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      stats: s,
      renderCache: rc,
      binSize: bw,
      showTinn: drawTinn,
      activeBaseline: base,
      isDarkMode: dark,
      zoneColor: zc,
      hoverIdx: hi,
      isIntuitive: intu,
      isFrozen,
      pal: p,
      hasSignal
    } = drawRef.current;
    const fl = fluidRef.current;

    ctx.clearRect(0, 0, width, height);
    const plotW = Math.max(1, width - PAD.l - PAD.r);
    const plotH = Math.max(1, height - PAD.t - PAD.b);
    const baseY = PAD.t + plotH;

    // Horizontal reference grid
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = PAD.t + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(PAD.l, y);
      ctx.lineTo(width - PAD.r, y);
      ctx.stroke();
    }

    if (!rc.hasData) {
      fl.kde.reset();
      fl.bins.reset();
      fl.minX = NaN;
      fl.maxX = NaN;
      fl.moMs = NaN;
      ctx.fillStyle = p.textMuted;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      const emptyMsg = !hasSignal
        ? intu
          ? 'Waiting for heartbeats...'
          : 'Awaiting live RR intervals...'
        : intu
          ? `Listening to your heartbeat... (${s.sampleCount}/${DISTRIBUTION_MIN_BEATS} beats)`
          : `Collecting clean RR intervals (${s.sampleCount}/${DISTRIBUTION_MIN_BEATS})...`;
      ctx.fillText(emptyMsg, width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    const nBins = rc.binCenters.length;

    if (isFrozen) {
      fl.kde.snap(rc.kdeX, rc.kdePct);
      if (nBins >= 2) fl.bins.snap(rc.binCenters, rc.binPcts);
      fl.minX = rc.targetMinX;
      fl.maxX = rc.targetMaxX;
      fl.moMs = rc.targetMoMs;
      fl.kde.ceiling = rc.peakVal * 1.12;
    } else {
      fl.kde.step(rc.kdeX, rc.kdePct, dt);
      if (nBins >= 2) fl.bins.step(rc.binCenters, rc.binPcts, dt);
      fl.minX = glide(fl.minX, rc.targetMinX, 4.5, dt);
      fl.maxX = glide(fl.maxX, rc.targetMaxX, 4.5, dt);
      fl.moMs = glide(fl.moMs, rc.targetMoMs, 5.5, dt);
      const drawnPeak = Math.max(
        rc.peakVal,
        fl.kde.maxIn(-Infinity, Infinity),
        fl.bins.maxIn(-Infinity, Infinity)
      );
      fl.kde.stepCeiling(drawnPeak * 1.12, dt, 5.5, 1.4);
    }

    const minX = Number.isFinite(fl.minX) ? fl.minX : rc.targetMinX;
    const maxX = Number.isFinite(fl.maxX) ? fl.maxX : rc.targetMaxX;
    const spanX = Math.max(100, maxX - minX);
    layoutRef.current = { minX, spanX, plotW };
    const mapX = (rr: number) => PAD.l + ((rr - minX) / spanX) * plotW;

    const yMax = Math.max(5.6, fl.kde.ceiling || rc.peakVal * 1.12);
    const mapY = (pct: number) => baseY - (Math.max(0, pct) / yMax) * plotH;

    // 1. Robust range shading (2.5-97.5 percentile) + outlier rug ticks (precomputed)
    const xP025 = Math.max(PAD.l, Math.min(width - PAD.r, mapX(s.p025)));
    const xP975 = Math.max(PAD.l, Math.min(width - PAD.r, mapX(s.p975)));
    if (xP975 > xP025) {
      ctx.fillStyle = p.robustBand;
      ctx.fillRect(xP025, PAD.t, xP975 - xP025, plotH);
    }
    if (rc.outliers.length > 0) {
      ctx.strokeStyle = p.outlier;
      ctx.lineWidth = 1;
      for (let i = 0; i < rc.outliers.length; i++) {
        const x = mapX(rc.outliers[i]);
        if (x < PAD.l || x > width - PAD.r) continue;
        ctx.beginPath();
        ctx.moveTo(x, baseY + 2);
        ctx.lineTo(x, baseY + 7);
        ctx.stroke();
      }
    }

    // 2. Smoothed histogram bars
    const barW = Math.max(2, (bw / spanX) * plotW - 2);
    const useFluidBins = fl.bins.values.length === nBins;
    for (let i = 0; i < nBins; i++) {
      const cx = mapX(rc.binCenters[i]);
      const pct = useFluidBins ? fl.bins.values[i] : rc.binPcts[i];
      const topY = mapY(pct);
      const isHover = hi === i;
      ctx.fillStyle = isHover ? p.barHover : p.barFill;
      ctx.strokeStyle = p.barStroke;
      ctx.lineWidth = 1;
      ctx.fillRect(cx - barW / 2, topY, barW, baseY - topY);
      ctx.strokeRect(cx - barW / 2, topY, barW, baseY - topY);
    }

    // 3. Baseline ghost curve (monotone spline, precomputed typed arrays)
    const nb = rc.baseKdeX.length;
    if (base && nb > 1) {
      if (fl.baseXs.length < nb) {
        fl.baseXs = new Float32Array(nb);
        fl.baseYs = new Float32Array(nb);
      }
      for (let i = 0; i < nb; i++) {
        fl.baseXs[i] = mapX(rc.baseKdeX[i]);
        fl.baseYs[i] = mapY(rc.baseKdePct[i]);
      }
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = p.baselineStroke;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.baseXs, fl.baseYs, nb);
      ctx.stroke();
      ctx.restore();
    }

    // 4. True Task Force TINN triangle: N -> exact 7.8125 ms modal peak (tinnModeMs) -> M
    if (drawTinn && s.tinn > 0 && rc.modalBinIdx >= 0 && rc.modalBinIdx < nBins) {
      const modalPct = useFluidBins ? fl.bins.values[rc.modalBinIdx] : rc.binPcts[rc.modalBinIdx];
      const xN = mapX(s.tinnN);
      const xM = mapX(s.tinnM);
      const apexMs = s.tinnModeMs > 0 ? s.tinnModeMs : rc.binCenters[rc.modalBinIdx];
      const xPk = mapX(apexMs);
      const yPk = mapY(modalPct);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = s.geometricValid ? p.tinnValid : p.tinnProvisional;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(xN, baseY);
      ctx.lineTo(xPk, yPk);
      ctx.lineTo(xM, baseY);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = p.tinnApex;
      ctx.beginPath();
      ctx.arc(xPk, yPk, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Superfluid KDE curve (monotone spline + translucent under-fill + luminous crest)
    const drawnN = fl.kde.values.length;
    if (drawnN >= 2) {
      if (fl.xs.length < drawnN) {
        fl.xs = new Float32Array(drawnN);
        fl.ys = new Float32Array(drawnN);
      }
      for (let i = 0; i < drawnN; i++) {
        fl.xs[i] = mapX(fl.kde.freqs[i]);
        fl.ys[i] = mapY(fl.kde.values[i]);
      }

      const grad = ctx.createLinearGradient(0, PAD.t, 0, baseY);
      grad.addColorStop(0, `${zc}${dark ? '38' : '28'}`);
      grad.addColorStop(0.75, `${zc}${dark ? '12' : '0c'}`);
      grad.addColorStop(1, `${zc}02`);
      ctx.beginPath();
      ctx.moveTo(fl.xs[0], baseY);
      traceMonotoneSpline(ctx, fl.xs, fl.ys, drawnN, true);
      ctx.lineTo(fl.xs[drawnN - 1], baseY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, drawnN);
      ctx.strokeStyle = zc;
      ctx.globalAlpha = dark ? 0.18 : 0.12;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.25;
      ctx.stroke();
      ctx.restore();
    }

    // 6. Hover vertical guide line
    if (hi !== null && hi >= 0 && hi < nBins) {
      const hx = mapX(rc.binCenters[hi]);
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = p.hoverLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, PAD.t);
      ctx.lineTo(hx, baseY);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Gliding Mo marker (Baevsky 50 ms modal bin centre)
    const moDraw = Number.isFinite(fl.moMs) ? fl.moMs : rc.targetMoMs;
    const moX = mapX(moDraw);
    ctx.strokeStyle = p.moLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(moX, PAD.t);
    ctx.lineTo(moX, baseY);
    ctx.stroke();
    if (fl.kde.ready) {
      const moY = mapY(fl.kde.sampleAt(moDraw));
      ctx.beginPath();
      ctx.arc(moX, moY, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = zc;
      ctx.fill();
      ctx.strokeStyle = p.dotStroke;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    if (base) {
      const bx = mapX(base.moMs);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = p.baselineMo;
      ctx.beginPath();
      ctx.moveTo(bx, PAD.t);
      ctx.lineTo(bx, baseY);
      ctx.stroke();
      ctx.restore();
    }

    // Axis labels (clamped Mo header so it never clips at edges; accurate Y ceiling labels)
    ctx.fillStyle = p.text;
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(minX)} ms`, PAD.l, height - 7);
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(minX + spanX / 2)} ms`, PAD.l + plotW / 2, height - 7);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(minX + spanX)} ms`, width - PAD.r, height - 7);

    const moText = `${intu ? 'Typical' : 'Mo'} ${Math.round(moDraw)} ms`;
    const moLabelX = Math.max(PAD.l + 48, Math.min(width - PAD.r - 48, moX));
    ctx.textAlign = 'center';
    ctx.fillStyle = p.textStrong;
    ctx.fillText(moText, moLabelX, PAD.t - 7);

    ctx.fillStyle = p.text;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(yMax)}%`, PAD.l - 5, PAD.t + 8);
    ctx.fillText(`${Math.round(yMax / 2)}%`, PAD.l - 5, PAD.t + plotH / 2 + 3);
    ctx.fillText('0%', PAD.l - 5, baseY);
    ctx.textAlign = 'left';
  }, []);

  // ---------- 60 fps Superfluid SI Trend Strip with Interactive Hover Probe ----------
  const handleTrendDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const pts = trendRef.current;
    const {
      trendCache: tc,
      isDarkMode: dark,
      isIntuitive: intu,
      siMode: modeKey,
      pal: p,
      isFrozen
    } = drawRef.current;
    const td = trendDrawRef.current;

    ctx.clearRect(0, 0, width, height);
    const pl = TREND_PAD.l;
    const pr = TREND_PAD.r;
    const pt = TREND_PAD.t;
    const pb = TREND_PAD.b;
    const w = Math.max(1, width - pl - pr);
    const h = Math.max(1, height - pt - pb);

    const n = Math.min(pts.length, tc.smoothed.length, td.xs.length);
    const desiredCeiling = tc.peakSi * 1.08;
    td.ceiling = isFrozen ? desiredCeiling : glide(td.ceiling, desiredCeiling, 4.0, dt);
    const yMax = Math.max(200, td.ceiling);
    const mapY = (v: number) => pt + h - (Math.min(Math.max(0, v), yMax) / yMax) * h;

    const a = p.bandAlpha;
    const bands: [number, number, string][] = [
      [0, 50, `rgba(56,189,248,${a})`],
      [50, 100, `rgba(52,211,153,${a})`],
      [100, 150, `rgba(251,191,36,${a})`],
      [150, yMax, `rgba(244,63,94,${a})`]
    ];
    for (let i = 0; i < bands.length; i++) {
      const [lo, hiV, col] = bands[i];
      ctx.fillStyle = col;
      ctx.fillRect(pl, mapY(hiV), w, Math.max(0, mapY(lo) - mapY(hiV)));
    }

    // Subtle zone threshold dividers
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    for (const threshold of [50, 100, 150]) {
      const ty = mapY(threshold);
      ctx.beginPath();
      ctx.moveTo(pl, ty);
      ctx.lineTo(pl + w, ty);
      ctx.stroke();
    }

    ctx.fillStyle = p.textMuted;
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    for (const v of [50, 100, 150]) {
      ctx.fillText(String(v), pl - 4, mapY(v) + 3);
    }

    if (n < 2) {
      ctx.textAlign = 'center';
      ctx.fillText(
        intu ? 'Your stress score over time builds here...' : 'SI session trend builds at 1 Hz (paused on SQI gate)...',
        pl + w / 2,
        pt + h / 2 + 3
      );
      ctx.textAlign = 'left';
      return;
    }

    const t0 = pts[0].t;
    const tLast = pts[n - 1].t;
    const tSpan = Math.max(60000, tLast - t0);
    const dispVals = tc.smoothed;

    for (let i = 0; i < n; i++) {
      td.xs[i] = pl + ((pts[i].t - t0) / tSpan) * w;
      td.ys[i] = mapY(dispVals[i]);
    }

    // Under-curve subtle gradient fill
    const grad = ctx.createLinearGradient(0, pt, 0, pt + h);
    grad.addColorStop(0, p.trendFillTop);
    grad.addColorStop(1, p.trendFillBot);
    ctx.beginPath();
    ctx.moveTo(td.xs[0], pt + h);
    traceMonotoneSpline(ctx, td.xs, td.ys, n, true);
    ctx.lineTo(td.xs[n - 1], pt + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Smooth monotone spline stroke
    ctx.beginPath();
    traceMonotoneSpline(ctx, td.xs, td.ys, n);
    ctx.strokeStyle = p.trendLine;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Live endpoint dot colored by current zone
    const lastRaw = modeKey === 'robust' ? pts[n - 1].robustSi : pts[n - 1].si;
    const endZone = ZONE_META[classifyBaevskyZone(lastRaw, true)];
    const endColor = dark ? endZone.darkColor : endZone.lightColor;
    ctx.beginPath();
    ctx.arc(td.xs[n - 1], td.ys[n - 1], 3, 0, Math.PI * 2);
    ctx.fillStyle = endColor;
    ctx.fill();
    ctx.strokeStyle = p.dotStroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Interactive hover probe
    const hover = trendHoverRef.current;
    if (hover && hover.x >= pl && hover.x <= pl + w) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(td.xs[i] - hover.x);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const px = td.xs[bestIdx];
      const py = td.ys[bestIdx];
      const ptSi = modeKey === 'robust' ? pts[bestIdx].robustSi : pts[bestIdx].si;
      const ptZone = ZONE_META[classifyBaevskyZone(ptSi, true)];
      const ptTime = new Date(pts[bestIdx].t).toLocaleTimeString([], {
        minute: '2-digit',
        second: '2-digit'
      });

      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = p.hoverLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, pt);
      ctx.lineTo(px, pt + h);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = dark ? ptZone.darkColor : ptZone.lightColor;
      ctx.fill();

      const label = `${ptTime} · ${intu ? 'Stress' : modeKey === 'robust' ? 'rSI' : 'SI'} ${formatSiDisplay(ptSi)}`;
      ctx.font = '10px monospace';
      const tw = ctx.measureText(label).width + 12;
      const bx = Math.max(pl + 2, Math.min(pl + w - tw - 2, px - tw / 2));
      const by = pt + 2;
      ctx.fillStyle = p.probeBg;
      ctx.strokeStyle = p.probeBorder;
      ctx.lineWidth = 1;
      ctx.fillRect(bx, by, tw, 17);
      ctx.strokeRect(bx, by, tw, 17);
      ctx.fillStyle = p.textStrong;
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 6, by + 12);
    }

    // Time axis footer labels
    ctx.fillStyle = p.textMuted;
    ctx.font = '9px monospace';
    ctx.textAlign = 'left';
    const spanMin = tSpan / 60000;
    ctx.fillText(spanMin >= 1 ? `${spanMin.toFixed(1)} min` : `${Math.round(tSpan / 1000)} s`, pl, height - 3);
    ctx.textAlign = 'right';
    ctx.fillText('now', width - pr, height - 3);
    ctx.textAlign = 'left';
  }, []);

  // ---------- Interactions ----------
  const chartBoxRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasData) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const { minX, spanX, plotW } = layoutRef.current;
    const rr = minX + ((px - PAD.l) / plotW) * spanX;
    const idx = stats.bins.findIndex(b => rr >= b.start && rr < b.end);
    setHoverIdx(idx >= 0 ? idx : null);
    setHoverX(px);
  };

  const handleTrendPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    trendHoverRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (frozenRr) setTrendHoverVer(v => v + 1);
  };

  const handleTrendPointerLeave = () => {
    trendHoverRef.current = null;
    if (frozenRr) setTrendHoverVer(v => v + 1);
  };

  const markOrClearBaseline = () => {
    if (activeBaseline) {
      if (isSessionBaseline) {
        setSessionBaseline(null);
        flashNotice(
          isIntuitive ? 'Cleared temporary demo reference.' : 'Cleared ephemeral session baseline.',
          'cyan'
        );
      } else {
        setSavedBaseline(null);
        clearHardwareBaseline();
        flashNotice(
          isIntuitive ? 'Cleared saved baseline from device.' : 'Cleared hardware baseline from local storage.',
          'cyan'
        );
      }
      return;
    }

    if (!quality.canSaveBaseline) return;

    const snap: DistributionBaselineSnapshot = {
      savedAt: Date.now(),
      binWidth: binSize,
      kde: stats.kde,
      moMs,
      si: stats.baevsky.si,
      robustSi: stats.robustSi,
      widthMs: stats.robustRangeMs
    };

    const res = persistHardwareBaseline(snap, {
      isConnected,
      isSimulating,
      sqiGated: quality.sqiGated,
      hasData,
      isStale: quality.isStale
    });

    if (res.persisted) {
      setSessionBaseline(null);
      setSavedBaseline(snap);
      flashNotice(
        isIntuitive
          ? 'Saved as your baseline on this device.'
          : 'Hardware distribution baseline persisted locally.',
        'cyan'
      );
    } else {
      // Demo / disconnected: keep strictly in memory (zero localStorage write)
      setSessionBaseline(snap);
      flashNotice(
        isIntuitive
          ? 'Demo reference set for this view only (connect chest strap to save permanently).'
          : 'Temporary session baseline set in memory only (live hardware required to persist).',
        'amber'
      );
    }
  };

  const toggleFreeze = () => setFrozenRr(prev => (prev ? null : rrIntervals.slice()));

  const handleToggleAudio = useCallback(() => {
    if (distributionHarmonicAudio.isActive()) {
      distributionHarmonicAudio.stop();
      return;
    }
    const started = distributionHarmonicAudio.start();
    if (!started) {
      flashNotice(
        isIntuitive
          ? 'Global audio is muted — unmute app audio to enable the calm tone.'
          : 'Master audio is muted — unmute global app audio to enable the distribution harmonic mirror.',
        'amber'
      );
    }
  }, [flashNotice, isIntuitive]);

  // Unified central Breath Pacer trigger (never spawns a duplicate internal clock)
  const canStartLinkedPacer = Boolean(onSetPacerRate || bridgeSnap?.onSetRateBpm || onOpenBreathPacer);
  const handleBreathLinkToggle = () => {
    if (linkedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else if (bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };

  const exportPng = () => {
    const canvas = chartBoxRef.current?.querySelector('canvas');
    if (!canvas) return;
    canvas.toBlob(blob => {
      if (blob) downloadBlob(blob, `rr-distribution-${Date.now()}.png`);
    }, 'image/png');
  };

  const exportCsv = () => {
    if (!hasData) return;
    downloadBlob(
      new Blob([binsToCsv(stats, binSize)], { type: 'text/csv' }),
      `rr-distribution-${Date.now()}.csv`
    );
  };

  // ---------- Labels, Deltas & Tri-Lens Coaching ----------
  const skewLabel = !hasData
    ? 'Warming up'
    : Math.abs(stats.skewness) < 0.35
      ? isIntuitive
        ? 'Even on both sides'
        : 'Symmetric'
      : stats.skewness > 0
        ? isIntuitive
          ? 'More slow beats'
          : 'Right-skewed (long-RR tail)'
        : isIntuitive
          ? 'More quick beats'
          : 'Left-skewed (short-RR tail)';

  const kurtLabel = !hasData
    ? 'Warming up'
    : stats.kurtosis > 0.75
      ? isIntuitive
        ? 'Tightly bunched'
        : 'Leptokurtic (peaked)'
      : stats.kurtosis < -0.5
        ? isIntuitive
          ? 'Widely spread'
          : 'Platykurtic (flat)'
        : isIntuitive
          ? 'Normal spread'
          : 'Mesokurtic';

  const confMeta = {
    NONE: {
      label: isIntuitive ? 'Warming up' : 'Warming up',
      color: '#64748b'
    },
    LOW: {
      label: isIntuitive ? 'Early read' : 'Early window',
      color: isDarkMode ? '#fb7185' : '#be123c'
    },
    FAIR: {
      label: isIntuitive ? 'Fair read' : 'Short-term',
      color: isDarkMode ? '#fbbf24' : '#b45309'
    },
    GOOD: {
      label: isIntuitive ? 'Solid read' : 'Task Force valid',
      color: isDarkMode ? '#34d399' : '#059669'
    }
  }[stats.confidence];

  const geoNote = !hasData
    ? `Collecting ${stats.sampleCount}/${DISTRIBUTION_MIN_BEATS} beats`
    : stats.geometricValid
      ? undefined
      : isIntuitive
        ? `Needs ${GEOMETRIC_MIN_MINUTES} min (${stats.durationMin.toFixed(1)} so far)`
        : `Provisional until ${GEOMETRIC_MIN_MINUTES} min (${stats.durationMin.toFixed(1)})`;

  const baseDelta = useMemo(
    () => computeBaselineDelta(stats, activeBaseline, siMode),
    [stats, activeBaseline, siMode]
  );

  const coachingCue = (() => {
    if (quality.sqiGated) {
      return isIntuitive
        ? 'Too many beat glitches right now — sit still and check strap contact while trend & baseline saving pause.'
        : `SQI gate active (${Math.round(quality.effectiveArtifactRate * 100)}% artifacts / epoch rejected); trend logging and baseline persistence paused.`;
    }
    if (quality.isStale) {
      return isIntuitive
        ? 'No new heartbeats have arrived recently — holding your last chart until the stream resumes.'
        : 'RR interval stream stalled (>8 s without a new beat); holding distribution and pausing trend updates.';
    }
    if (!hasData) {
      if (!quality.hasSignal) {
        return isIntuitive
          ? 'Connect your strap or start demo mode to see how widely your heartbeats vary.'
          : 'Waiting for incoming RR intervals to construct the geometric histogram and KDE.';
      }
      return isIntuitive
        ? `Sit still and breathe normally while your heartbeat shape fills in (${stats.sampleCount}/${DISTRIBUTION_MIN_BEATS} beats).`
        : `Collecting artifact-cleaned RR intervals (${stats.sampleCount}/${DISTRIBUTION_MIN_BEATS}) for the geometric histogram.`;
    }
    if (baseDelta) {
      const sign = (v: number) => (v >= 0 ? `+${v}` : `${v}`);
      if (isIntuitive) {
        return baseDelta.widthMs >= 15
          ? 'Your beat spacing is spreading out compared with your baseline — a clear sign of easing tension.'
          : baseDelta.widthMs <= -15
            ? 'Your beat spacing is tighter than your baseline. Slower, longer out-breaths can help widen it.'
            : 'Your heartbeat spread is holding close to your baseline.';
      }
      return `vs baseline: Mo ${sign(baseDelta.moMs)} ms · SI ${sign(baseDelta.si)} · 95% width ${sign(baseDelta.widthMs)} ms.`;
    }
    if (isIntuitive) {
      return displaySi < 100
        ? 'Your heartbeat spacing is nicely varied — a healthy sign of a relaxed, flexible nervous system.'
        : displaySi < 150
          ? 'Your heartbeat spacing is narrowing slightly. Try slower, longer breaths out.'
          : 'Your heartbeat spacing is tightly bunched, a common sign of stress. Slow exhales help loosen it.';
    }
    return `${siMode === 'robust' ? 'Robust' : 'Classic'} SI ${formatSiDisplay(displaySi)} over ${stats.durationMin.toFixed(1)} min (${stats.sampleCount} beats, ${stats.corrections} corrected).${stats.geometricValid ? '' : ` HTI/TINN provisional until ${GEOMETRIC_MIN_MINUTES} min.`}`;
  })();

  const coachingPrefix = quality.sqiGated
    ? isIntuitive
      ? 'NOISY SIGNAL'
      : 'SQI GATE'
    : quality.isStale
      ? isIntuitive
        ? 'WAITING'
        : 'STALLED'
      : hasData
        ? zoneLabel.toUpperCase()
        : !quality.hasSignal
          ? 'STANDBY'
          : isIntuitive
            ? 'WARMING UP'
            : 'CALIBRATING';

  const headerValue = !quality.hasSignal
    ? '--'
    : quality.sqiGated
      ? isIntuitive
        ? 'Noisy'
        : 'SQI'
      : !hasData
        ? `${Math.round(quality.warmupBeatsPct)}`
        : formatSiDisplay(displaySi);

  const headerUnit = !quality.hasSignal
    ? undefined
    : quality.sqiGated
      ? undefined
      : !hasData
        ? '% cal'
        : isIntuitive
          ? undefined
          : 's^-2';

  const headerAccent = quality.sqiGated
    ? isDarkMode
      ? '#fbbf24'
      : '#b45309'
    : !hasData
      ? '#64748b'
      : zoneColor;

  const hoverBin = hoverIdx !== null ? stats.bins[hoverIdx] : null;
  const chartBoxW = chartBoxRef.current?.clientWidth ?? 320;
  const tooltipOnLeft = hoverX > chartBoxW * 0.56;
  const showWarmupStrip = quality.hasSignal && !hasData && !quality.sqiGated;

  const panelBg = isDarkMode
    ? 'bg-slate-900/50 border-slate-800/90'
    : 'bg-slate-50 border-slate-200';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongText = isDarkMode ? 'text-slate-200' : 'text-slate-800';

  const subtitleText = (() => {
    const modeTag = isSimulating ? ' · Demo' : '';
    const frozenTag = frozenRr ? (isIntuitive ? ' · Paused' : ' · Frozen') : '';
    const winTag =
      windowSel === 'all'
        ? isIntuitive
          ? 'whole session'
          : 'all'
        : isIntuitive
          ? `last ${windowSel} min`
          : `${windowSel} min`;
    if (isIntuitive) {
      return `How evenly spaced your heartbeats are · ${winTag} · ${stats.sampleCount} beats${modeTag}${frozenTag}`;
    }
    return `Baevsky SI · HTI/TINN · ${winTag} · ${binSize} ms bins (${stats.sampleCount} beats)${modeTag}${frozenTag}`;
  })();

  const trendDirLabel =
    trendSummary.direction === 'WIDENING'
      ? isIntuitive
        ? 'loosening'
        : 'widening (SI falling)'
      : trendSummary.direction === 'TIGHTENING'
        ? isIntuitive
          ? 'tightening'
          : 'tightening (SI rising)'
        : trendSummary.direction === 'STEADY'
          ? 'steady'
          : null;

  const intuitiveSummary = useMemo(
    () =>
      computeDistributionIntuitiveSummary({
        stats,
        quality,
        trendSummary,
        isDerivedRr,
        baselineWidthDeltaMs: baseDelta ? baseDelta.widthMs : null
      }),
    [stats, quality, trendSummary, isDerivedRr, baseDelta]
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Beat Spread & Calm',
        empirical: 'RR Distribution & Baevsky Stress'
      }}
      subtitle={
        isIntuitive
          ? `Wide gentle hills mean relaxed room between heartbeats${frozenRr ? ' · Paused' : ''}`
          : subtitleText
      }
      icon={<BarChart3 className="w-4 h-4 text-amber-700 dark:text-amber-400" />}
      headerContent={
        isIntuitive ? (
          <HeaderStatusReadout
            label="Calm"
            value={intuitiveSummary.calmComfortPct !== null ? `${intuitiveSummary.calmComfortPct}%` : '--'}
            accentColor={headerAccent}
          />
        ) : (
          <HeaderStatusReadout
            label={L.headerSi(siMode === 'robust')}
            value={headerValue}
            unit={headerUnit}
            accentColor={headerAccent}
          />
        )
      }
      coachingCue={isIntuitive ? undefined : coachingCue}
      coachingPrefix={isIntuitive ? undefined : coachingPrefix}
      coachingAccentColor={headerAccent}
      haloAccentHex={zoneColor}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => distributionHarmonicAudio.stop(),
        onPreempt: () => distributionHarmonicAudio.stop(),
        profileLabel: isIntuitive
          ? 'Calm Spread Tone (136 Hz)'
          : 'Distribution Harmonic Mirror (136.1 Hz)',
        tuningSummary: hasData
          ? isIntuitive
            ? `Calm ${intuitiveSummary.calmComfortPct ?? '--'}% · spread ${Math.round(stats.robustRangeMs)} ms`
            : `${L.headerSi(siMode === 'robust')} ${formatSiDisplay(displaySi)} · 95% span ${Math.round(stats.robustRangeMs)} ms`
          : 'Warming up'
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
      {isIntuitive ? (
        <DistributionIntuitiveBento
          stats={stats}
          quality={quality}
          trendSummary={trendSummary}
          baselineWidthDeltaMs={baseDelta ? baseDelta.widthMs : null}
          windowSel={windowSel}
          onChangeWindow={setWindowSel}
          hasBaseline={Boolean(activeBaseline)}
          onToggleBaseline={markOrClearBaseline}
          isDerivedRr={isDerivedRr}
          isFrozen={Boolean(frozenRr)}
          onToggleFreeze={toggleFreeze}
          pacerRunning={linkedPacerRunning}
          onTogglePacer={handleBreathLinkToggle}
          audioActive={audioActive}
          onToggleAudio={handleToggleAudio}
          onExportPng={exportPng}
          onDrawHill={handleDraw}
          onHillPointerMove={handlePointerMove}
          onHillPointerLeave={() => setHoverIdx(null)}
          chartBoxRef={chartBoxRef}
          hoverBin={hoverBin}
          hoverX={hoverX}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <DistributionEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          quality={quality}
          stats={stats}
          hasData={hasData}
          displaySi={displaySi}
          moMs={moMs}
          zoneLabel={zoneLabel}
          zoneColor={zoneColor}
          confMeta={confMeta}
          geoNote={geoNote}
          skewLabel={skewLabel}
          kurtLabel={kurtLabel}
          siMode={siMode}
          onToggleSiMode={() => setSiMode(m => (m === 'robust' ? 'classic' : 'robust'))}
          windowSel={windowSel}
          onChangeWindow={setWindowSel}
          binSize={binSize}
          onChangeBinSize={setBinSize}
          showTinn={effectiveShowTinn}
          onToggleTinn={() => setShowTinn(v => !v)}
          canStartLinkedPacer={canStartLinkedPacer}
          linkedPacerRunning={linkedPacerRunning}
          linkedPhaseLabel={linkedPhaseLabel}
          linkedRateBpm={linkedRateBpm}
          onBreathLinkToggle={handleBreathLinkToggle}
          onOpenBreathPacer={onOpenBreathPacer}
          activeBaseline={activeBaseline}
          isSessionBaseline={isSessionBaseline}
          onToggleBaseline={markOrClearBaseline}
          frozenRr={frozenRr}
          onToggleFreeze={toggleFreeze}
          statusNotice={statusNotice}
          onDismissStatusNotice={() => setStatusNotice(null)}
          showWarmupStrip={showWarmupStrip}
          chartBoxRef={chartBoxRef}
          onDrawHill={handleDraw}
          onHillPointerMove={handlePointerMove}
          onHillPointerLeave={() => setHoverIdx(null)}
          hoverBin={hoverBin}
          hoverX={hoverX}
          onExportPng={exportPng}
          onExportCsv={exportCsv}
          trendSummary={trendSummary}
          trendDirLabel={trendDirLabel}
          trendVersion={trendVersion}
          trendHoverVer={trendHoverVer}
          onTrendDraw={handleTrendDraw}
          onTrendPointerMove={handleTrendPointerMove}
          onTrendPointerLeave={handleTrendPointerLeave}
          baseDelta={baseDelta}
          enrichment={enrichment}
          directProvenance={directProvenance}
          modelProvenance={modelProvenance}
          exploratoryProvenance={exploratoryProvenance}
        />
      )}
    </ModuleWrapper>
  );
};
