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
  const sourceRr = frozenRr ?? rrIntervals;
  const stats: DistributionStats = useMemo(
    () => computeDistribution(sourceRr, windowSel, binSize),
    [sourceRr, windowSel, binSize]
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
    () => prepareDistributionRenderData(stats, binSize, activeBaseline),
    [stats, binSize, activeBaseline]
  );

  const enrichment = useMemo(() => computeDistributionEnrichment(stats), [stats]);

  const hasData = quality.hasData;
  const displaySi = siMode === 'robust' ? stats.robustSi : stats.baevsky.si;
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

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Heartbeat Spread & Stress',
        empirical: 'RR Distribution & Baevsky Stress'
      }}
      subtitle={subtitleText}
      icon={<BarChart3 className="w-4 h-4 text-amber-400" />}
      headerContent={
        <HeaderStatusReadout
          label={L.headerSi(siMode === 'robust')}
          value={headerValue}
          unit={headerUnit}
          accentColor={headerAccent}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={coachingPrefix}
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
            ? `Stress ${formatSiDisplay(displaySi)} · spread ${Math.round(stats.robustRangeMs)} ms`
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
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Protection Banner (independent of bimodality so neither can hide the other) */}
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
                  ? 'Signal noise detected — sit still and check strap fit. Stress trend & baseline saving are paused until beats settle.'
                  : 'SQI gate active (>20% beat artifacts or 5-min epoch <80% valid NN) — trend logging & baseline persistence paused; geometric indices are provisional.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {quality.effectiveArtifactRate > 0
                ? `${Math.round(quality.effectiveArtifactRate * 100)}% ${isIntuitive ? 'glitches' : 'artifacts'}`
                : isIntuitive
                  ? 'Noisy signal'
                  : 'Epoch rejected'}
            </span>
          </div>
        )}

        {/* Signal Freshness Notice (beats stalled > 8 s while unfrozen) */}
        {quality.isStale && !quality.sqiGated && (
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
                ? 'No new heartbeat received recently — holding last distribution and pausing trend updates.'
                : 'Beat stream stalled (>8 s since last RR interval) — trend logging & baseline saving suspended.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">{isIntuitive ? 'Waiting' : 'Stale'}</span>
          </div>
        )}

        {/* Bimodality Caveat Banner (Malik & Camm geometric caveat — rendered independently of SQI gate) */}
        {hasData && stats.bimodalFlag && (
          <div
            role="status"
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-amber-950/25 border-amber-500/35 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="leading-snug break-words min-w-0">
              {isIntuitive
                ? 'Two separate heartbeat clusters appeared (such as a mix of rest and movement). Geometric scores work best during one steady state.'
                : 'Bimodal RR distribution detected (multi-state / circadian shift). Single-triangle TINN/HTI assumes a unimodal epoch; interpret geometric indices with caution.'}
            </span>
          </div>
        )}

        {/* Transient status notice (audio mute guard or hardware/demo baseline save feedback) */}
        {statusNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              statusNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-950/20 text-cyan-200'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-900'
            }`}
          >
            <span className="leading-snug break-words min-w-0">{statusNotice.text}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Layer 2 Action Strip 1: Analysis Window, Bin Width & Core Controls */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<DistributionWindow>
                ariaLabel={isIntuitive ? 'How much time to look at' : 'Analysis window'}
                options={[
                  { value: 1, label: isIntuitive ? '1 min' : '1m' },
                  { value: 2, label: isIntuitive ? '2 min' : '2m' },
                  { value: 5, label: isIntuitive ? '5 min' : '5m' },
                  { value: 'all', label: 'All' }
                ]}
                value={windowSel}
                onChange={setWindowSel}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<BinWidthMs>
                ariaLabel={isIntuitive ? 'Bar width' : 'Histogram bin width'}
                options={[
                  { value: 20, label: isIntuitive ? 'Fine' : '20' },
                  { value: 35, label: isIntuitive ? 'Medium' : '35' },
                  { value: 50, label: isIntuitive ? 'Coarse' : '50 ms' }
                ]}
                value={binSize}
                onChange={setBinSize}
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={siMode === 'robust'}
                onClick={() => setSiMode(m => (m === 'robust' ? 'classic' : 'robust'))}
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                label={
                  siMode === 'robust'
                    ? isIntuitive
                      ? 'Ignore odd beats'
                      : 'Robust SI'
                    : isIntuitive
                      ? 'Count every beat'
                      : 'Classic SI'
                }
                title={
                  isIntuitive
                    ? 'Ignore extreme outlier beats so one glitch cannot skew your stress score'
                    : 'Robust SI uses the 2.5-97.5 percentile range so a single ectopic beat cannot spike SI'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showTinn}
                onClick={() => setShowTinn(v => !v)}
                icon={<Triangle className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Triangle' : 'TINN'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              {(canStartLinkedPacer || linkedPacerRunning) && (
                <ActionToggleButton
                  active={linkedPacerRunning}
                  onClick={handleBreathLinkToggle}
                  icon={
                    linkedPacerRunning ? (
                      <Square className="w-3 h-3" />
                    ) : (
                      <Wind className="w-3.5 h-3.5" />
                    )
                  }
                  label={
                    linkedPacerRunning
                      ? `${linkedPhaseLabel ?? 'Pacer'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''} · Stop`
                      : isIntuitive
                        ? 'Slow Breath 6/m'
                        : 'Pace 6.0/m'
                  }
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  title={
                    linkedPacerRunning
                      ? 'Stop the unified central Breath Pacer'
                      : 'Start the unified central Breath Pacer at 6.0 breaths/min (42/58 exhale bias) to widen RR spread and lower SI'
                  }
                />
              )}
              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`text-[11px] font-medium px-1.5 py-1 hover:underline shrink-0 ${subtleText}`}
                >
                  {isIntuitive ? 'Breath Guide ->' : 'Breath Studio ->'}
                </button>
              )}
              <ActionToggleButton
                active={Boolean(activeBaseline)}
                onClick={markOrClearBaseline}
                icon={activeBaseline ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={
                  activeBaseline
                    ? isSessionBaseline
                      ? isIntuitive
                        ? 'Clear demo ref'
                        : 'Clear Session Ref'
                      : isIntuitive
                        ? 'Forget baseline'
                        : 'Clear Baseline'
                    : isIntuitive
                      ? 'Mark as normal'
                      : 'Mark Baseline'
                }
                title={
                  activeBaseline
                    ? isSessionBaseline
                      ? 'Remove temporary in-memory demo reference'
                      : 'Remove saved hardware baseline from this device'
                    : quality.sqiGated
                      ? 'Disabled while SQI artifact gate is active'
                      : !hasData
                        ? `Collect at least ${DISTRIBUTION_MIN_BEATS} clean beats first`
                        : quality.canPersistHardware
                          ? 'Save current distribution as your resting baseline on this device'
                          : 'Demo / offline: sets a temporary in-memory comparison only (never saved to device)'
                }
                accent="violet"
                isDarkMode={isDarkMode}
                disabled={!activeBaseline && !quality.canSaveBaseline}
              />
              <ActionToggleButton
                active={Boolean(frozenRr)}
                onClick={toggleFreeze}
                icon={frozenRr ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenRr ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Warmup Progress Strip (zero misleading zeros during initial 20-beat collection) */}
        {showWarmupStrip && (
          <div className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${panelBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${strongText}`}>
                {isIntuitive
                  ? `Collecting clean heartbeats (${stats.sampleCount}/${DISTRIBUTION_MIN_BEATS})`
                  : `Warming up RR distribution & Baevsky SI (${stats.sampleCount}/${DISTRIBUTION_MIN_BEATS} clean beats)`}
              </span>
              <span className={`font-mono text-[10px] tabular-nums ${subtleText}`}>
                {Math.round(quality.warmupBeatsPct)}%
              </span>
            </div>
            <div
              className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}
            >
              <div
                className="h-full bg-amber-500 transition-all duration-500"
                style={{ width: `${Math.max(4, quality.warmupBeatsPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Primary Status Row */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
            <span
              className="text-3xl font-mono font-semibold tabular-nums leading-none"
              style={{ color: zoneColor }}
            >
              {hasData ? formatSiDisplay(displaySi) : '--'}
            </span>
            <span className={`text-xs font-mono ${subtleText}`}>
              {L.siCaption(siMode === 'robust')}
            </span>
            {hasData && (
              <span className={`text-xs font-medium ${strongText}`}>{zoneLabel}</span>
            )}
          </div>
          <div
            className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono tabular-nums min-w-0 ${subtleText}`}
          >
            <span
              className="px-2 py-0.5 rounded-md border shrink-0"
              style={{ color: confMeta.color, borderColor: `${confMeta.color}55` }}
              title={`${stats.sampleCount} clean beats · ${stats.durationMin.toFixed(1)} min · ${stats.corrections} ${isIntuitive ? 'glitches cleaned up' : 'artifact corrections'}`}
            >
              {confMeta.label} · {stats.durationMin.toFixed(1)} min
            </span>
            {hasData && !isIntuitive && (
              <span className="leading-snug break-words">
                AMo {stats.baevsky.amo}% · Mo {Math.round(moMs)} ms ·{' '}
                {siMode === 'robust'
                  ? `95% span ${Math.round(stats.robustRangeMs)}`
                  : `MxDM ${Math.round(stats.baevsky.mxdm * 1000)}`}{' '}
                ms
              </span>
            )}
          </div>
        </div>

        {/* 60 fps Superfluid Histogram + KDE + TINN + Baseline Ghost */}
        <div
          ref={chartBoxRef}
          className={`relative w-full h-56 rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <CanvasStage
            mode={frozenRr ? 'ondemand' : 'continuous'}
            maxFps={60}
            redrawKey={`${stats.sampleCount}-${stats.rr[stats.rr.length - 1] ?? 0}-${binSize}-${windowSel}-${showTinn}-${activeBaseline?.savedAt ?? 0}-${hoverIdx}-${zoneColor}-${isDarkMode}-${lens}-${Boolean(frozenRr)}`}
            onDraw={handleDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              isIntuitive
                ? 'Bar chart and smooth curve of how widely your heartbeats vary'
                : 'RR interval histogram with 60 fps kernel density curve, TINN triangle, and baseline comparison'
            }
          />
          {hoverBin && (
            <div
              className={`pointer-events-none absolute top-2 px-2 py-1 rounded-md text-[10px] font-mono tabular-nums border max-w-[calc(100%-16px)] ${
                isDarkMode
                  ? 'bg-slate-900/95 border-slate-700 text-slate-200'
                  : 'bg-white/95 border-slate-300 text-slate-800 shadow-sm'
              }`}
              style={
                tooltipOnLeft
                  ? { right: Math.max(8, chartBoxW - hoverX + 10) }
                  : { left: Math.max(8, Math.min(hoverX + 10, chartBoxW - 180)) }
              }
            >
              {Math.round(hoverBin.start)}-{Math.round(hoverBin.end)} ms{isIntuitive ? ' apart' : ''} ·{' '}
              {hoverBin.count} beats · {hoverBin.pct.toFixed(1)}%
            </div>
          )}
        </div>

        {/* Legend + Non-Overlapping Export Actions */}
        <div
          className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[10px] ${isIntuitive ? '' : 'font-mono'} ${subtleText} -mt-1.5`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
            <span>
              <span style={{ color: zoneColor }}>━</span> {L.kdeLegend}
            </span>
            {showTinn && (
              <span>
                <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>┄</span>{' '}
                {L.tinnLegend(stats.geometricValid)}
              </span>
            )}
            {activeBaseline && (
              <span>
                <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>┄</span>{' '}
                {isSessionBaseline
                  ? isIntuitive
                    ? 'demo reference (not saved)'
                    : 'session ref (demo)'
                  : isIntuitive
                    ? 'saved baseline'
                    : `baseline ${new Date(activeBaseline.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
              </span>
            )}
            <span>
              <span className={isDarkMode ? 'text-rose-400' : 'text-rose-700'}>╷</span> {L.outlierLegend}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={exportPng}
              title={isIntuitive ? 'Save the chart as a picture' : 'Download chart as PNG'}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors ${
                isDarkMode
                  ? 'border-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                  : 'border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
              }`}
            >
              <Download className="w-3 h-3" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              onClick={exportCsv}
              title={isIntuitive ? 'Save the numbers as a spreadsheet' : 'Download histogram bins as CSV'}
              disabled={!hasData}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors disabled:opacity-40 ${
                isDarkMode
                  ? 'border-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                  : 'border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
              }`}
            >
              <FileSpreadsheet className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* 60 fps Smooth SI Session Trend Strip with Hover Probe & Summary Header */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${subtleText}`}>
            <span>
              {isIntuitive
                ? 'Stress score over this session'
                : `Session ${siMode === 'robust' ? 'Robust SI' : 'SI'} Trend (1 Hz)`}
            </span>
            {trendSummary.count >= 2 && (
              <span className="leading-snug break-words">
                {isIntuitive
                  ? `Calm zone ${trendSummary.calmPct}% · avg ${trendSummary.meanSi}${trendDirLabel ? ` · ${trendDirLabel}` : ''}`
                  : `min ${trendSummary.minSi} · mean ${trendSummary.meanSi} · max ${trendSummary.maxSi} · <=100 ${trendSummary.calmPct}%${trendDirLabel ? ` · ${trendDirLabel}` : ''}`}
              </span>
            )}
          </div>
          <div
            className={`w-full h-20 rounded-lg border overflow-hidden cursor-crosshair ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
            onPointerMove={handleTrendPointerMove}
            onPointerLeave={handleTrendPointerLeave}
          >
            <CanvasStage
              mode={frozenRr ? 'ondemand' : 'continuous'}
              maxFps={60}
              redrawKey={`${trendVersion}-${trendHoverVer}-${siMode}-${isDarkMode}-${lens}-${Boolean(frozenRr)}`}
              onDraw={handleTrendDraw}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Your stress score over this session'
                  : 'Baevsky stress index smooth trend over this session'
              }
            />
          </div>
        </div>

        {/* Core Geometric & Moment Readouts (Zero-Overlap Responsive Grid + Honest Provenance) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 min-w-0">
          <MetricReadout
            label={L.hti}
            value={hasData ? stats.hti.toFixed(1) : '--'}
            provenance={directProvenance}
            sublabel={
              geoNote ??
              (stats.hti >= 15
                ? isIntuitive
                  ? 'Wide spread'
                  : 'High dispersion'
                : isIntuitive
                  ? 'Narrow spread'
                  : 'Low dispersion')
            }
            tooltip={
              isIntuitive
                ? 'How spread out your heartbeat spacing is. Higher usually means more relaxed. Reliable after 5 minutes.'
                : 'Total NN beats divided by count in the modal 7.8125 ms (1/128 s) bin. Task Force valid on >=5 min recordings.'
            }
            accentColor={
              stats.geometricValid
                ? isDarkMode
                  ? '#38bdf8'
                  : '#0284c7'
                : '#64748b'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.tinn}
            value={hasData ? Math.round(stats.tinn) : '--'}
            unit={hasData ? 'ms' : undefined}
            provenance={modelProvenance}
            sublabel={
              geoNote ??
              (isIntuitive
                ? 'wider = more relaxed'
                : `N ${Math.round(stats.tinnN)} -> M ${Math.round(stats.tinnM)}`)
            }
            tooltip={
              isIntuitive
                ? 'Width of a triangle fitted to the bar chart. Wider means your heartbeats vary more freely.'
                : 'Base width (M - N) of the least-squares triangle fitted to the 1/128 s NN histogram (Task Force 1996).'
            }
            accentColor={
              stats.geometricValid
                ? isDarkMode
                  ? '#fbbf24'
                  : '#b45309'
                : '#64748b'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.tau}
            value={hasData && stats.negExpDecayTauMs > 0 ? Math.round(stats.negExpDecayTauMs) : '--'}
            unit={hasData && stats.negExpDecayTauMs > 0 ? 'ms' : undefined}
            provenance={modelProvenance}
            sublabel={
              !hasData
                ? 'Warming up'
                : stats.bimodalFlag
                  ? isIntuitive
                    ? '2 peaks seen'
                    : 'Bimodal flag'
                  : isIntuitive
                    ? 'Glitch-safe tail'
                    : 'Log-linear |dRR| fit'
            }
            tooltip={
              isIntuitive
                ? 'Measures how smoothly your heartbeat timing changes from beat to beat while ignoring sudden glitches.'
                : 'Artifact-immune negative-exponential decay constant (tau) fitted to successive-difference |dRR| histogram flanks below the 90th percentile.'
            }
            accentColor={
              stats.bimodalFlag
                ? isDarkMode
                  ? '#f59e0b'
                  : '#b45309'
                : isDarkMode
                  ? '#34d399'
                  : '#059669'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.skew}
            value={hasData ? `${stats.skewness >= 0 ? '+' : ''}${stats.skewness.toFixed(2)}` : '--'}
            provenance={directProvenance}
            sublabel={skewLabel}
            tooltip={
              isIntuitive
                ? 'Shows whether you had more slower beats or more quicker beats than usual.'
                : 'Third standardized sample moment measuring asymmetry between short-RR and long-RR tails.'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.kurt}
            value={hasData ? `${stats.kurtosis >= 0 ? '+' : ''}${stats.kurtosis.toFixed(2)}` : '--'}
            provenance={directProvenance}
            sublabel={kurtLabel}
            tooltip={
              isIntuitive
                ? 'Shows whether your beats are tightly bunched in one narrow peak or gently spread out.'
                : 'Excess fourth sample moment relative to a Gaussian distribution (>0 peaked/leptokurtic, <0 broad/platykurtic).'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Baseline Comparison Deltas (Visible across all lenses with plain/technical parity) */}
        {baseDelta && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
            <MetricReadout
              label={L.deltaMo}
              value={`${baseDelta.moMs >= 0 ? '+' : ''}${baseDelta.moMs}`}
              unit="ms"
              provenance={directProvenance}
              sublabel={
                isSessionBaseline
                  ? isIntuitive
                    ? 'vs demo reference'
                    : 'vs demo session ref'
                  : isIntuitive
                    ? 'vs saved baseline'
                    : 'vs hardware baseline'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.deltaSi}
              value={`${baseDelta.si >= 0 ? '+' : ''}${baseDelta.si}`}
              unit={isIntuitive ? undefined : 's^-2'}
              provenance={directProvenance}
              accentColor={
                baseDelta.si <= -10
                  ? isDarkMode
                    ? '#34d399'
                    : '#059669'
                  : baseDelta.si >= 10
                    ? isDarkMode
                      ? '#fbbf24'
                      : '#b45309'
                    : undefined
              }
              sublabel={
                baseDelta.si <= -10
                  ? isIntuitive
                    ? 'More relaxed than baseline'
                    : 'Reduced sympathetic tension'
                  : baseDelta.si >= 10
                    ? isIntuitive
                      ? 'Tighter than baseline'
                      : 'Elevated sympathetic tension'
                    : 'Near baseline'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.deltaWidth}
              value={`${baseDelta.widthMs >= 0 ? '+' : ''}${baseDelta.widthMs}`}
              unit="ms"
              provenance={directProvenance}
              sublabel={
                baseDelta.widthPct !== null
                  ? `${baseDelta.widthPct >= 0 ? '+' : ''}${baseDelta.widthPct}% ${isIntuitive ? 'overall spread' : '95% spread'}`
                  : isIntuitive
                    ? 'overall beat spread'
                    : '95% distribution width'
              }
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Empirical + Frontier State-Space Topology Enrichment Strip (Zero Chart Duplication) */}
        {!isIntuitive && (
          <div className={`rounded-lg border p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0 ${panelBg}`}>
            <MetricReadout
              label="Shannon Bin Entropy (H)"
              value={enrichment.shannonEntropyBits !== null ? enrichment.shannonEntropyBits.toFixed(2) : '--'}
              unit={enrichment.shannonEntropyBits !== null ? 'bits' : undefined}
              provenance={exploratoryProvenance}
              sublabel={
                enrichment.occupiedBins > 0
                  ? `${enrichment.occupiedBins} active ${binSize} ms bins`
                  : 'Awaiting distribution density'
              }
              tooltip="Empirical Shannon entropy -sum(p_i * log2 p_i) of the active RR histogram reflecting state-space occupancy."
              accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="State-Space Evenness"
              value={enrichment.evennessPct !== null ? enrichment.evennessPct.toFixed(0) : '--'}
              unit={enrichment.evennessPct !== null ? '%' : undefined}
              provenance={exploratoryProvenance}
              sublabel="H / log2(occupied bins)"
              tooltip="Normalized Pielou evenness across occupied RR bins; lower values indicate sharp concentration around one modal attractor."
              accentColor={isDarkMode ? '#a78bfa' : '#6d28d9'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="HR-Normalized Bandwidth"
              value={
                enrichment.relativeBandwidthPct !== null
                  ? enrichment.relativeBandwidthPct.toFixed(1)
                  : '--'
              }
              unit={enrichment.relativeBandwidthPct !== null ? '% Mo' : undefined}
              provenance={exploratoryProvenance}
              sublabel="95% span / modal RR"
              tooltip="Robust 2.5-97.5 percentile RR span normalized by modal beat period Mo, enabling cross-heart-rate plasticity comparison."
              accentColor={isDarkMode ? '#34d399' : '#059669'}
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        <DualLensPanel
          classicalTitle="Task Force Geometric HRV & Baevsky Stress Index"
          classicalBody="All values are derived from one Kamath-sanitized RR window. Baevsky SI uses 50 ms bins (AMo, Mo) and MxDM; the robust variant replaces max-min with the 2.5-97.5 percentile span so isolated ectopic or missed beats cannot spike SI. HTI and TINN use 1/128 s (7.8125 ms) bins with a least-squares triangle fit (true N and M bases) and are Task Force valid on recordings of 5 minutes or longer."
          classicalFormula="SI = AMo / (2 * Mo * MxDM)   |   HTI = N / N_modal   |   TINN = M - N"
          frontierTitle="Phase-Distribution Plasticity"
          frontierBody="Treat the RR density curve as the probability footprint of the autonomic state space. A broad, high-entropy footprint indicates many accessible rhythms; a tall narrow peak indicates confinement to a rigid sympathetic attractor. Comparing live density against a resting hardware baseline tracks whether slow breathing or recovery is expanding that manifold. This is an exploratory framing rather than a clinical diagnostic."
          frontierCitation="Baevsky & Chernikova (2017); Task Force ESC/NASPE (1996); Malik & Camm"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
