import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Pause,
  Play,
  RotateCcw,
  Square,
  Wind
} from 'lucide-react';
import type { BreathPhase, DiagnosticsMetrics, TWAMetrics } from '../../types';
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
  SpectrumFluid,
  glide,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import {
  breathSessionBridge,
  useDockedBreathSnapshot
} from '../../services/breathSessionBridge';
import { alternansAudio } from '../../services/alternansAudio';
import {
  ALTERNANS_MIN_ECG_HZ,
  AlternansEffectiveVerdict,
  AlternansHardwareBaseline,
  AlternansTemplateAnalysis,
  AlternansTrendSummary,
  analyzeAlternansTemplates,
  clearAlternansBaseline,
  computeAlternansFingerprint,
  computeBaselineDeltaUv,
  evaluateAlternansGate,
  evaluateRespAliasingRisk,
  readAlternansBaseline,
  resolveAlternansProvenance,
  saveAlternansHardwareBaseline,
  summarizeAlternansTrend
} from '../../services/alternansDsp';
import { AlternansEmpiricalBento } from './alternans/AlternansEmpiricalBento';
import { AlternansIntuitiveBento } from './alternans/AlternansIntuitiveBento';
import { computeAlternansSteadinessSummary } from './alternans/alternansIntuitiveCanvas';
import { PATTERN_HOLD_BEATS, PATTERN_K } from '../../services/twaAnalyzer';
import { describeQtSteadiness } from '../../services/qtSteadiness';
import { fade, getChartColors, setChartFont, type ChartColors } from '../../services/chartColors';
import { useChartColors } from '../../hooks/useChartColors';

interface AlternansModuleProps {
  id: string;
  index: number;
  metrics: TWAMetrics;
  diagnostics?: DiagnosticsMetrics;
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

type PrimaryViewMode = 'OVERLAY' | 'DIFF';

interface AlternansPalette {
  canvasBg: string;
  text: string;
  muted: string;
  grid: string;
  zeroLine: string;
  cursor: string;
  winFill: string;
  winFillSqi: string;
  evenStroke: string;
  evenText: string;
  oddStroke: string;
  oddText: string;
  accent: string;
  accentText: string;
  accentFill: string;
  steady: string;
  steadyText: string;
  attention: string;
  attentionText: string;
  waiting: string;
  noiseFill: string;
  noiseStroke: string;
  baselineStroke: string;
  tooltipBg: string;
  tooltipBorder: string;
}

/** Calm numeric cadence; 60 fps SpectrumFluid springs keep traces continuously fluid between updates. */
const SNAPSHOT_REFRESH_MS = 1200;
const FRESHNESS_TICK_MS = 1000;
const CALM_BREATH_BPM = 6.0;
const CALM_INHALE_FRAC = 0.42;

const fmt1 = (v: number | undefined | null): string =>
  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '--';

const fmt0 = (v: number | undefined | null): string =>
  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(0) : '--';

function buildAlternansPalette(c: ChartColors, verdict: AlternansEffectiveVerdict): AlternansPalette {
  const accent =
    verdict === 'SQI_GATED' || verdict === 'DETECTED'
      ? c.attention
      : verdict === 'BORDERLINE' || verdict === 'WHOLE_BEAT'
        ? c.heartSoft
        : verdict === 'BELOW_NOISE'
          ? c.heart
          : c.muted;

  const accentText =
    verdict === 'SQI_GATED' || verdict === 'DETECTED'
      ? c.attentionText
      : verdict === 'BORDERLINE' || verdict === 'WHOLE_BEAT'
        ? c.heartSoftText
        : verdict === 'BELOW_NOISE'
          ? c.heartText
          : c.muted;

  return {
    canvasBg: c.surface,
    text: c.ink,
    muted: c.muted,
    grid: c.grid,
    zeroLine: c.gridStrong,
    cursor: c.cursor,
    winFill: fade(c.muted, c.isDark ? 0.06 : 0.05),
    winFillSqi: fade(c.attention, c.isDark ? 0.1 : 0.08),
    evenStroke: c.heart,
    evenText: c.heartText,
    oddStroke: c.heartSoft,
    oddText: c.heartSoftText,
    accent,
    accentText,
    accentFill: fade(accent, c.isDark ? 0.24 : 0.2),
    steady: c.heart,
    steadyText: c.heartText,
    attention: c.attention,
    attentionText: c.attentionText,
    waiting: c.muted,
    noiseFill: fade(c.neutral, c.isDark ? 0.22 : 0.14),
    noiseStroke: fade(c.neutral, 0.55),
    baselineStroke: c.neutral,
    tooltipBg: c.tipBg,
    tooltipBorder: c.tipBorder
  };
}

function formatRejectCause(key: string, lens: ScienceLens): string {
  switch (key) {
    case 'rhythm':
      return lens === 'INTUITIVE' ? 'uneven beat spacing' : 'RR step >20% (ectopy)';
    case 'amplitude':
      return lens === 'INTUITIVE' ? 'signal size jump' : 'R-amplitude jump';
    case 'wander':
      return lens === 'INTUITIVE' ? 'baseline drift' : 'PR baseline wander';
    case 'artifact':
      return lens === 'INTUITIVE' ? 'contact glitch' : 'ST-T spike / clip';
    case 'morphology':
      return lens === 'INTUITIVE' ? 'beat shape shift' : 'ST-T shape outlier';
    default:
      return key;
  }
}

interface CompactTemplateVectors {
  times: Float32Array;
  even: Float32Array;
  odd: Float32Array;
  diff: Float32Array;
  winIndices: number[];
}

function buildCompactVectors(tpl: AlternansTemplateAnalysis): CompactTemplateVectors {
  const n = tpl.validCount;
  const times = new Float32Array(n);
  const even = new Float32Array(n);
  const odd = new Float32Array(n);
  const diff = new Float32Array(n);
  const winIndices: number[] = [];

  let k = 0;
  for (let i = 0; i < tpl.timesMs.length; i++) {
    if (!tpl.validMask[i]) continue;
    const ms = tpl.timesMs[i];
    times[k] = ms;
    even[k] = tpl.evenUv[i];
    odd[k] = tpl.oddUv[i];
    diff[k] = tpl.diffUv[i];
    if (ms >= tpl.winStartMs && ms <= tpl.winEndMs) {
      winIndices.push(k);
    }
    k++;
  }
  return { times, even, odd, diff, winIndices };
}

export const AlternansModule: React.FC<AlternansModuleProps> = ({
  id,
  index,
  metrics,
  diagnostics,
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
  const chart = useChartColors();
  const isHidden = isMinimized && focusedModuleId !== id;

  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';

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

  const [viewMode, setViewMode] = useState<PrimaryViewMode>('OVERLAY');
  const [isFrozen, setIsFrozen] = useState(false);
  const [shown, setShown] = useState<TWAMetrics>(metrics);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [audioActive, setAudioActive] = useState<boolean>(() => alternansAudio.isActive());

  // Hardware-only persisted baseline (read-only on mount; never writes while simulating/offline)
  const [hardwareBaseline, setHardwareBaseline] = useState<AlternansHardwareBaseline | null>(() =>
    readAlternansBaseline()
  );
  // In-memory demo reference only (never persisted to localStorage)
  const [demoRef, setDemoRef] = useState<AlternansHardwareBaseline | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(
    null
  );

  const latestRef = useRef(metrics);
  latestRef.current = metrics;
  const lastRefreshRef = useRef(0);
  const lastFingerprintRef = useRef<string>('NO_ECG');
  const lastArrivalWallRef = useRef<number>(0);
  const prevSourceModeRef = useRef<string>('');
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

  // Track genuine live TWA arrivals for freshness watchdog (even when frozen, track arrival on live stream)
  useEffect(() => {
    const fp = computeAlternansFingerprint(metrics);
    if (fp === 'NO_ECG') {
      lastFingerprintRef.current = 'NO_ECG';
      lastArrivalWallRef.current = 0;
      return;
    }
    if (fp !== lastFingerprintRef.current) {
      lastFingerprintRef.current = fp;
      lastArrivalWallRef.current = Date.now();
    }
  }, [metrics]);

  // Evaluate live gate state (for source transitions & freshness) and displayed gate state
  const liveGate = useMemo(
    () =>
      evaluateAlternansGate({
        metrics,
        diagnostics,
        isConnected,
        isSimulating,
        pmdEcgActive,
        epochRejected,
        artifactRate,
        lastUpdateWallMs: lastArrivalWallRef.current,
        wallNowMs: clockTick,
        isFrozen
      }),
    [
      metrics,
      diagnostics,
      isConnected,
      isSimulating,
      pmdEcgActive,
      epochRejected,
      artifactRate,
      clockTick,
      isFrozen
    ]
  );

  // Reset throttle timer when becoming visible so Focus Theater / expand shows live data immediately
  useEffect(() => {
    if (!isHidden && isPowered) {
      lastRefreshRef.current = 0;
    }
  }, [isHidden, isPowered]);

  // Calm snapshot refresh: paused when hidden, powered off, or frozen; immediate on status/source/empty reset
  useEffect(() => {
    if (isHidden || !isPowered || isFrozen) return;
    const now = Date.now();
    const trendCleared =
      (metrics.trend?.length ?? 0) === 0 && (shown.trend?.length ?? 0) > 0;
    const stateChanged =
      metrics.status !== shown.status ||
      metrics.verdict !== shown.verdict ||
      !liveGate.gateOpen ||
      trendCleared;
    if (stateChanged || now - lastRefreshRef.current >= SNAPSHOT_REFRESH_MS) {
      lastRefreshRef.current = now;
      setShown(metrics);
    }
  }, [
    metrics,
    isHidden,
    isPowered,
    isFrozen,
    shown.status,
    shown.verdict,
    shown.trend?.length,
    liveGate.gateOpen
  ]);

  // Displayed gate state bound to the currently inspected (frozen or calmly refreshed) snapshot
  const activeMetrics = shown;
  const gate = useMemo(
    () =>
      evaluateAlternansGate({
        metrics: activeMetrics,
        diagnostics,
        isConnected,
        isSimulating,
        pmdEcgActive,
        epochRejected,
        artifactRate,
        lastUpdateWallMs: lastArrivalWallRef.current,
        wallNowMs: clockTick,
        isFrozen
      }),
    [
      activeMetrics,
      diagnostics,
      isConnected,
      isSimulating,
      pmdEcgActive,
      epochRejected,
      artifactRate,
      clockTick,
      isFrozen
    ]
  );

  // Freshness watchdog interval: strictly paused when hidden, powered off, gated, or frozen
  useEffect(() => {
    if (isHidden || !isPowered || !gate.gateOpen || isFrozen) return;
    const timer = window.setInterval(() => {
      setClockTick(Date.now());
    }, FRESHNESS_TICK_MS);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, gate.gateOpen, isFrozen]);

  // Cached per-snapshot DSP transforms (strictly outside 60 fps canvas draw loops)
  const tpl = useMemo(() => analyzeAlternansTemplates(activeMetrics), [activeMetrics]);
  const compactVectors = useMemo(() => buildCompactVectors(tpl), [tpl]);
  const trendSummary = useMemo(
    () => summarizeAlternansTrend(gate.gateOpen ? activeMetrics.trend : []),
    [gate.gateOpen, activeMetrics.trend]
  );

  const effectiveRespBpm = useMemo(() => {
    if (typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 0) {
      return chestRespBpm;
    }
    if (linkedRateBpm && linkedRateBpm > 0) return linkedRateBpm;
    if (diagnostics?.mechRespRate && diagnostics.mechRespRate > 0) return diagnostics.mechRespRate;
    if (diagnostics?.respRate && diagnostics.respRate > 0) return diagnostics.respRate;
    return undefined;
  }, [chestRespBpm, linkedRateBpm, diagnostics?.mechRespRate, diagnostics?.respRate]);

  const respAliasing = useMemo(
    () => evaluateRespAliasingRisk(activeMetrics.heartRate ?? diagnostics?.meanHr, effectiveRespBpm),
    [activeMetrics.heartRate, diagnostics?.meanHr, effectiveRespBpm]
  );

  // Active comparison baseline (persisted hardware baseline on real Polar H10, or in-memory demo ref)
  const activeBaseline = gate.isSimulating ? demoRef : hardwareBaseline;
  const deltaUv = Number.isFinite(activeMetrics.deltaUv) ? (activeMetrics.deltaUv as number) : 0;
  const noiseUv = Number.isFinite(activeMetrics.noiseUv) ? (activeMetrics.noiseUv as number) : 0;
  const kScore = Number.isFinite(activeMetrics.kScore) ? (activeMetrics.kScore as number) : 0;
  const mmaUv = Number.isFinite(activeMetrics.mmaUv) ? (activeMetrics.mmaUv as number) : 0;
  const validBeats = activeMetrics.validBeats ?? 0;
  const heldBeats = activeMetrics.heldBeats ?? 0;
  const rejectPct = Math.round(gate.twaRejectRate * 100);
  const effectiveArtifactPct = Math.round(gate.effectiveArtifactRate * 100);
  const tracking = gate.phase === 'TRACKING';
  const cleanTracking = tracking && !gate.sqiGated && !gate.isStale;
  const baselineDiffUv = cleanTracking ? computeBaselineDeltaUv(deltaUv, activeBaseline) : null;

  // ---- 60 fps Fluid Spring & Scale Refs (strictly cleared on source change / disconnect / reset) ----
  const evenFluidRef = useRef(new SpectrumFluid({ omega: 8.2 }));
  const oddFluidRef = useRef(new SpectrumFluid({ omega: 8.2 }));
  const diffFluidRef = useRef(new SpectrumFluid({ omega: 8.2 }));
  const overlayLoRef = useRef<number>(NaN);
  const overlayHiRef = useRef<number>(NaN);
  const diffAbsMaxRef = useRef<number>(NaN);
  const acqProgRef = useRef<number>(0);
  const trendCeilRef = useRef<number>(0);
  const primaryHoverRef = useRef<{ x: number; y: number } | null>(null);
  const trendHoverRef = useRef<{ x: number; y: number } | null>(null);

  const resetFluidCaches = useCallback(() => {
    evenFluidRef.current.reset();
    oddFluidRef.current.reset();
    diffFluidRef.current.reset();
    overlayLoRef.current = NaN;
    overlayHiRef.current = NaN;
    diffAbsMaxRef.current = NaN;
    acqProgRef.current = 0;
    trendCeilRef.current = 0;
    primaryHoverRef.current = null;
    trendHoverRef.current = null;
  }, []);

  // Clear stale caches whenever source changes, PMD gate closes, or templates empty out
  useEffect(() => {
    const sourceChanged =
      prevSourceModeRef.current !== '' && prevSourceModeRef.current !== liveGate.sourceMode;
    prevSourceModeRef.current = liveGate.sourceMode;

    if (sourceChanged || !liveGate.gateOpen) {
      resetFluidCaches();
      if (!isFrozen) {
        setShown(metrics);
      } else if (!liveGate.gateOpen) {
        // Never keep a stale frozen view alive across sensor disconnect or switch to BLE HRM
        setIsFrozen(false);
        setShown(metrics);
      }
      if (sourceChanged && !liveGate.isSimulating) {
        setDemoRef(null);
      }
    }
  }, [liveGate.sourceMode, liveGate.gateOpen, liveGate.isSimulating, isFrozen, metrics, resetFluidCaches]);

  useEffect(() => {
    if (!tpl.hasTemplates) {
      evenFluidRef.current.reset();
      oddFluidRef.current.reset();
      diffFluidRef.current.reset();
      overlayLoRef.current = NaN;
      overlayHiRef.current = NaN;
      diffAbsMaxRef.current = NaN;
    }
  }, [tpl.hasTemplates]);

  useEffect(() => {
    if (trendSummary.points.length === 0) {
      trendCeilRef.current = 0;
    }
  }, [trendSummary.points.length]);

  // ---- Opt-In Native Audio Hygiene ----
  useEffect(() => alternansAudio.subscribe(setAudioActive), []);

  useEffect(() => {
    if (!isPowered) {
      alternansAudio.stop();
    } else if (isHidden) {
      alternansAudio.onUnmount();
    }
    return () => {
      alternansAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  useEffect(() => {
    if (!audioActive || isHidden || !isPowered) return;
    alternansAudio.update({
      tracking,
      sqiGated: gate.sqiGated,
      stale: gate.isStale,
      deltaUv,
      noiseUv,
      kScore,
      verdict: gate.effectiveVerdict
    });
  }, [audioActive, isHidden, isPowered, tracking, gate.sqiGated, gate.isStale, gate.effectiveVerdict, deltaUv, noiseUv, kScore]);

  const handleToggleAudio = useCallback(() => {
    if (alternansAudio.isActive()) {
      alternansAudio.stop();
      return;
    }
    const started = alternansAudio.start();
    if (!started) {
      flashNotice(
        isIntuitive
          ? 'App audio is muted — unmute global audio first to turn on monitor sound.'
          : 'Master audio is muted — unmute global app audio to enable repolarization audio.',
        'amber'
      );
    }
  }, [flashNotice, isIntuitive]);

  // ---- Action Handlers ----
  const handleToggleFreeze = useCallback(() => {
    if (isFrozen) {
      lastRefreshRef.current = Date.now();
      setShown(latestRef.current);
    }
    setIsFrozen(v => !v);
  }, [isFrozen]);

  const handleSaveBaseline = useCallback(() => {
    const snap: AlternansHardwareBaseline = {
      deltaUv,
      noiseUv,
      kScore,
      tAmpUv: tpl.tAmpUv,
      heartRate: activeMetrics.heartRate ?? diagnostics?.meanHr ?? 0,
      validBeats,
      sampleRateHz: gate.sampleRateHz || 130,
      savedAt: Date.now()
    };

    if (gate.isSimulating) {
      if (gate.phase !== 'TRACKING' || gate.sqiGated) {
        flashNotice(
          isIntuitive
            ? 'Wait for a clean reading before setting a demo reference.'
            : 'Await clean tracking before capturing an in-memory demo reference.',
          'amber'
        );
        return;
      }
      setDemoRef(snap);
      flashNotice(
        isIntuitive
          ? 'Demo reference set for this session only (never saved to your personal Polar H10 baseline).'
          : 'Session demo reference captured in memory (localStorage untouched during simulation).',
        'cyan'
      );
      return;
    }

    const res = saveAlternansHardwareBaseline(snap, gate);
    if (res.persisted && res.baseline) {
      setHardwareBaseline(res.baseline);
      flashNotice(
        isIntuitive
          ? `Saved resting Polar H10 reference (${res.baseline.deltaUv.toFixed(1)} µV).`
          : `Persisted Polar H10 resting baseline (ΔV ${res.baseline.deltaUv.toFixed(1)} µV, noise ${res.baseline.noiseUv.toFixed(1)} µV).`,
        'cyan'
      );
      return;
    }

    const reasonText =
      res.reason === 'SQI_GATED'
        ? isIntuitive
          ? 'Cannot save while signal is noisy — sit still until beats settle.'
          : 'Baseline save blocked by SQI gate (>20% artifacts or rejected epoch).'
        : res.reason === 'STALE'
          ? 'Baseline save blocked — ECG stream is stale.'
          : res.reason === 'WARMUP'
            ? 'Baseline save requires a completed 24+ beat tracking window.'
            : isIntuitive
              ? 'Only live Polar H10 chest strap readings can be saved.'
              : 'Hardware-only persistence requires live connected Polar H10 130 Hz PMD ECG.';
    flashNotice(reasonText, 'amber');
  }, [deltaUv, noiseUv, kScore, tpl.tAmpUv, activeMetrics.heartRate, diagnostics?.meanHr, validBeats, gate, flashNotice, isIntuitive]);

  const handleClearBaseline = useCallback(() => {
    if (gate.isSimulating) {
      setDemoRef(null);
      flashNotice('Cleared in-memory demo reference.', 'cyan');
      return;
    }
    clearAlternansBaseline();
    setHardwareBaseline(null);
    flashNotice(
      isIntuitive ? 'Cleared saved resting reference.' : 'Cleared saved Polar H10 resting baseline.',
      'cyan'
    );
  }, [gate.isSimulating, flashNotice, isIntuitive]);

  const handleStartCalmBreath = useCallback(() => {
    const targetBpm = CALM_BREATH_BPM;
    if (onSetPacerRate) {
      onSetPacerRate(targetBpm, true, CALM_INHALE_FRAC);
      return;
    }
    const bridgeSet = breathSessionBridge.getSnapshot()?.onSetRateBpm;
    if (bridgeSet) {
      bridgeSet(targetBpm, true, CALM_INHALE_FRAC);
      return;
    }
    if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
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

  const hasPacerControl = Boolean(
    onSetPacerRate ||
      onOpenBreathPacer ||
      breathSessionBridge.getSnapshot()?.onSetRateBpm ||
      breathSessionBridge.getSnapshot()?.onToggleRun
  );

  // ---- Tri-Lens Copy, Palette & Provenance ----
  const uiPalette = buildAlternansPalette(chart, gate.effectiveVerdict);

  const directProv = resolveAlternansProvenance('DIRECT_ECG', gate.isHardwarePolarPmd);
  const modelProv = resolveAlternansProvenance('ESTIMATOR', gate.isHardwarePolarPmd);
  const exploratoryProv = resolveAlternansProvenance('EXPLORATORY', gate.isHardwarePolarPmd);

  const confidence = activeMetrics.confidence ?? 'NONE';
  const confidenceLabel = !tracking
    ? '--'
    : gate.sqiGated
      ? isIntuitive
        ? 'Paused'
        : 'Gated'
      : confidence === 'HIGH'
        ? 'High'
        : confidence === 'MEDIUM'
          ? 'Medium'
          : confidence === 'LOW'
            ? 'Low'
            : '--';

  const verdictLabel = (() => {
    if (!gate.gateOpen) {
      if (gate.sourceMode === 'BLE_HRM_RR_ONLY') {
        return isIntuitive ? 'RR-only strap' : 'BLE HRM RR-Only (Gated)';
      }
      if (gate.sourceMode === 'LOW_RATE_ECG') {
        return isIntuitive ? 'ECG too slow' : `ECG < ${ALTERNANS_MIN_ECG_HZ} Hz`;
      }
      return isIntuitive ? 'No ECG signal' : 'Awaiting 130 Hz ECG';
    }
    if (gate.phase === 'ACQUIRING') {
      return isIntuitive ? 'Collecting beats' : 'Acquiring 130 Hz Beats';
    }
    if (gate.sqiGated) {
      return isIntuitive ? 'Noisy signal (paused)' : 'SQI Gated';
    }
    if (gate.isStale) {
      return isIntuitive ? 'Feed paused' : 'ECG Stale';
    }
    if (gate.effectiveVerdict === 'DETECTED') {
      return isIntuitive ? 'Every-other-beat pattern' : 'Alternans Above Noise';
    }
    if (gate.effectiveVerdict === 'WHOLE_BEAT') {
      return isIntuitive ? 'Chest moving with the beat' : 'QRS Alternates Too';
    }
    if (gate.effectiveVerdict === 'BORDERLINE') {
      if (isIntuitive) return 'Too close to call';
      return heldBeats > 0 ? `Borderline (Held ${heldBeats}/${PATTERN_HOLD_BEATS} Beats)` : 'Borderline (K 3-4)';
    }
    return isIntuitive ? 'Steady' : 'Below Noise Floor';
  })();

  const coachingCue = (() => {
    if (!gate.gateOpen) {
      if (gate.sourceMode === 'BLE_HRM_RR_ONLY') {
        if (isIntuitive) {
          return 'Your connected heart strap only sends beat timing, not the electrical shape of each beat. Connect a Polar H10 chest strap to measure recovery steadiness.';
        }
        return 'Standard BLE HRM (RR-only) detected. T-wave alternans and QTVI require raw 130 Hz Polar H10 PMD ECG waveforms and stay strictly gated on RR-only straps.';
      }
      if (gate.sourceMode === 'LOW_RATE_ECG') {
        return isIntuitive
          ? `The current heartbeat trace (${gate.sampleRateHz} Hz) is too coarse to compare tiny beat-to-beat recovery differences. Connect a 130 Hz Polar H10 chest strap.`
          : `ECG sampling rate (${gate.sampleRateHz} Hz) is below the ${ALTERNANS_MIN_ECG_HZ} Hz minimum required for sub-sample R-peak alignment and microvolt TWA averaging (Polar H10 130 Hz PMD).`;
      }
      if (isIntuitive) {
        return 'Connect a Polar H10 chest strap (or turn on Demo Mode) to check whether every beat recovers evenly.';
      }
      return 'Connect a Polar H10 chest strap (130 Hz PMD ECG) or start Demo Mode. Standard optical and RR-only heart-rate straps cannot resolve T-wave morphology.';
    }

    if (gate.sqiGated) {
      const topCause = tpl.topRejectCauses[0]
        ? formatRejectCause(tpl.topRejectCauses[0].key, lens)
        : null;
      if (isIntuitive) {
        return `Too many noisy beats (${effectiveArtifactPct}% skipped${topCause ? `, mostly ${topCause}` : ''}). Sit still, relax your shoulders, and check strap moisture while verdict updates pause.`;
      }
      return `SQI gate active (${effectiveArtifactPct}% artifact/rejection load${topCause ? `; top cause: ${topCause}` : ''}). Re-seat or moisten electrodes and sit still; verdict and baseline recording are paused.`;
    }

    if (gate.isStale) {
      return isIntuitive
        ? 'No new ECG samples arrived in the last 8 seconds. Holding the previous view until the chest strap resumes.'
        : 'ECG telemetry stalled (> 8 s without fresh TWA updates). Holding last snapshot and suspending baseline persistence.';
    }

    if (gate.phase === 'ACQUIRING') {
      const pct = Math.round((activeMetrics.progress ?? 0) * 100);
      if (isIntuitive) {
        return `Collecting clean heartbeats (${pct}% ready). Sit still and breathe gently for about 30 seconds.`;
      }
      return `Collecting clean 130 Hz beats (${validBeats} accepted, ${pct}% toward 12 even + 12 odd minimum). Keep torso still and breathing smooth.`;
    }

    if (gate.effectiveVerdict === 'DETECTED') {
      if (isIntuitive) {
        return `Every other heartbeat recovers a little differently, by about ${deltaUv.toFixed(0)} µV, and it has held for ${heldBeats} beats. The background wobble is ${noiseUv.toFixed(0)} µV.`;
      }
      return `ΔV ${deltaUv.toFixed(1)} µV clears the ${noiseUv.toFixed(1)} µV surrogate floor (K = ${kScore.toFixed(1)}) and has held for ${heldBeats} beats while R-wave height stayed even: period-2 repolarization.`;
    }

    if (gate.effectiveVerdict === 'WHOLE_BEAT') {
      if (isIntuitive) {
        return 'Every other beat is bigger all over, the spike as well as the recovery wave. That is your chest moving with a quick breath or a small motion. Slow your breathing to see the recovery itself.';
      }
      return `R-wave height alternates along with the T wave (ΔV ${deltaUv.toFixed(1)} µV, K = ${kScore.toFixed(1)}): breathing or motion at half the heart rate, not repolarization. Slow the breath to separate them.`;
    }

    if (gate.effectiveVerdict === 'BORDERLINE') {
      if (heldBeats > 0) {
        return isIntuitive
          ? `A small every-other-beat difference has shown for ${heldBeats} beats. It counts once it holds for ${PATTERN_HOLD_BEATS}.`
          : `ΔV ${deltaUv.toFixed(1)} µV clears the ${noiseUv.toFixed(1)} µV surrogate floor (K = ${kScore.toFixed(1)}), held for ${heldBeats} of the ${PATTERN_HOLD_BEATS} beats it takes to rule out chance.`;
      }
      if (isIntuitive) {
        return `Beat-to-beat difference (${deltaUv.toFixed(0)} µV) is only slightly above background wobble (${noiseUv.toFixed(0)} µV). Stay still and breathe smoothly as more beats average in.`;
      }
      return `ΔV ${deltaUv.toFixed(1)} µV is marginally above the ${noiseUv.toFixed(1)} µV surrogate floor (K = ${kScore.toFixed(1)}). Remain still for additional beats to sharpen the noise floor.`;
    }

    if (isIntuitive) {
      return `Even and odd beats recover the same within background wobble (${noiseUv.toFixed(0)} µV). Nothing alternating is visible.`;
    }
    return `ΔV ${deltaUv.toFixed(1)} µV stays within the ${noiseUv.toFixed(1)} µV surrogate noise floor (K = ${kScore.toFixed(1)}). No resolvable alternans at current signal quality.`;
  })();

  // ---- 60 FPS Canvas Draw State Ref (stable callback, zero rAF churn) ----
  const drawStateRef = useRef({
    shown: activeMetrics,
    gate,
    tpl,
    compactVectors,
    trendSummary,
    lens,
    viewMode,
    isDarkMode,
    isFrozen,
    activeBaseline
  });
  drawStateRef.current = {
    shown: activeMetrics,
    gate,
    tpl,
    compactVectors,
    trendSummary,
    lens,
    viewMode,
    isDarkMode,
    isFrozen,
    activeBaseline
  };

  // ---- Primary 60 fps Canvas: Even/Odd ST-T Overlay OR Signed ΔV(t) Profile ----
  const handleDrawPrimary = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const {
      shown: s,
      gate: g,
      tpl: t,
      compactVectors: cv,
      lens: activeLens,
      viewMode: modeView,
      isFrozen: frozen
    } = drawStateRef.current;

    const P = buildAlternansPalette(getChartColors(), g.effectiveVerdict);
    const plain = activeLens === 'INTUITIVE';

    ctx.fillStyle = P.canvasBg;
    ctx.fillRect(0, 0, width, height);

    const padL = 46;
    const padR = 14;
    const padT = 26;
    const padB = 24;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);

    // ACQUIRING / WARMUP VIEW (honest 60 fps acquisition stage, zero fake waveform)
    if (g.phase !== 'TRACKING' || !t.hasTemplates || cv.times.length < 2) {
      const targetProg = Math.max(0, Math.min(1, s.progress ?? 0));
      acqProgRef.current = frozen ? targetProg : glide(acqProgRef.current, targetProg, 6.0, dt);

      // Subtle calibration grid
      ctx.strokeStyle = P.grid;
      ctx.lineWidth = 1;
      for (let r = 1; r <= 3; r++) {
        const gy = padT + (plotH * r) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, gy);
        ctx.lineTo(width - padR, gy);
        ctx.stroke();
      }

      const cx = width / 2;
      const cy = height / 2 - 14;
      const pulse = frozen ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 2.6);
      const parityColor = s.beatParity === 'EVEN' ? P.evenStroke : P.oddStroke;

      // Soft breathing acquisition ring
      ctx.beginPath();
      ctx.arc(cx, cy, 18 + pulse * 5, 0, Math.PI * 2);
      ctx.strokeStyle = fade(parityColor, 0.24 + 0.22 * pulse);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fillStyle = parityColor;
      ctx.fill();

      setChartFont(ctx, 11, 'body');
      ctx.fillStyle = P.text;
      ctx.textAlign = 'center';
      ctx.fillText(
        plain
          ? 'Collecting clean heartbeats to compare...'
          : 'Averaging even & odd T-wave templates...',
        cx,
        cy + 36
      );

      // Clean inline progress bar on canvas
      const barW = Math.min(260, plotW * 0.72);
      const barH = 5;
      const barX = cx - barW / 2;
      const barY = cy + 48;
      ctx.fillStyle = P.grid;
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = g.sqiGated ? P.attention : P.steady;
      ctx.fillRect(barX, barY, barW * acqProgRef.current, barH);

      setChartFont(ctx, 10, 'number');
      ctx.fillStyle = P.muted;
      ctx.fillText(
        `${Math.round(acqProgRef.current * 100)}% · ${s.validBeats ?? 0} clean beats · ${
          g.sampleRateHz || '--'
        } Hz`,
        cx,
        barY + 18
      );
      ctx.textAlign = 'left';
      return;
    }

    // Advance 60 fps critically damped SpectrumFluid springs (snaps cleanly when frozen)
    const evenFluid = evenFluidRef.current;
    const oddFluid = oddFluidRef.current;
    const diffFluid = diffFluidRef.current;

    if (frozen || !evenFluid.ready) {
      evenFluid.snap(cv.times, cv.even);
      oddFluid.snap(cv.times, cv.odd);
      diffFluid.snap(cv.times, cv.diff);
    } else {
      evenFluid.step(cv.times, cv.even, dt);
      oddFluid.step(cv.times, cv.odd, dt);
      diffFluid.step(cv.times, cv.diff, dt);
    }

    const n = evenFluid.values.length;
    if (n < 2) return;
    const times = evenFluid.freqs;
    const xSpan = Math.max(1, t.endMs - t.startMs);
    const xOf = (ms: number) => padL + ((ms - t.startMs) / xSpan) * plotW;

    const xs = new Float32Array(n);
    for (let i = 0; i < n; i++) xs[i] = xOf(times[i]);

    // ST-T analysis window highlight (subtle attention tint when SQI-gated)
    const winX0 = Math.max(padL, xOf(t.winStartMs));
    const winX1 = Math.min(width - padR, xOf(t.winEndMs));
    if (winX1 > winX0) {
      ctx.fillStyle = g.sqiGated ? P.winFillSqi : P.winFill;
      ctx.fillRect(winX0, padT, winX1 - winX0, plotH);
    }

    setChartFont(ctx, 10, 'number');

    if (modeView === 'OVERLAY') {
      if (!Number.isFinite(overlayLoRef.current) || !Number.isFinite(overlayHiRef.current) || frozen) {
        overlayLoRef.current = t.overlayMinUv;
        overlayHiRef.current = t.overlayMaxUv;
      } else {
        overlayLoRef.current = glide(overlayLoRef.current, t.overlayMinUv, 4.5, dt);
        overlayHiRef.current = glide(overlayHiRef.current, t.overlayMaxUv, 4.5, dt);
      }
      const lo = overlayLoRef.current;
      const hi = Math.max(lo + 40, overlayHiRef.current);
      const yOf = (uv: number) => padT + (1 - (uv - lo) / (hi - lo)) * plotH;

      // Horizontal µV grid
      const span = hi - lo;
      const step = span > 600 ? 200 : span > 300 ? 100 : span > 120 ? 50 : 20;
      ctx.textAlign = 'right';
      for (let gv = Math.ceil(lo / step) * step; gv <= hi; gv += step) {
        const y = yOf(gv);
        if (y < padT - 2 || y > padT + plotH + 2) continue;
        ctx.strokeStyle = gv === 0 ? P.zeroLine : P.grid;
        ctx.lineWidth = gv === 0 ? 1.1 : 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(width - padR, y);
        ctx.stroke();
        ctx.fillStyle = P.muted;
        ctx.fillText(`${gv}`, padL - 6, y + 3);
      }

      const evenYs = new Float32Array(n);
      const oddYs = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        evenYs[i] = yOf(evenFluid.values[i]);
        oddYs[i] = yOf(oddFluid.values[i]);
      }

      // Smooth spline-bounded shaded even-odd gap inside the ST-T analysis window
      if (cv.winIndices.length >= 2) {
        const wxsArr: number[] = [];
        const weyArr: number[] = [];
        const woyArr: number[] = [];
        for (let j = 0; j < cv.winIndices.length; j++) {
          const idx = cv.winIndices[j];
          if (idx >= n) continue;
          wxsArr.push(xs[idx]);
          weyArr.push(evenYs[idx]);
          woyArr.push(oddYs[idx]);
        }
        const wn = wxsArr.length;
        if (wn >= 2) {
          ctx.beginPath();
          traceMonotoneSpline(ctx, wxsArr, weyArr, wn, false);
          traceMonotoneSplineReverse(ctx, wxsArr, woyArr, wn, true);
          ctx.closePath();
          ctx.fillStyle = P.accentFill;
          ctx.fill();
        }
      }

      // Even template spline
      ctx.save();
      ctx.globalAlpha = g.sqiGated ? 0.55 : 0.95;
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, evenYs, n, false);
      ctx.strokeStyle = P.evenStroke;
      ctx.lineWidth = 1.9;
      ctx.stroke();

      // Odd template spline
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, oddYs, n, false);
      ctx.strokeStyle = P.oddStroke;
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.restore();

      // Peak ΔV vertical marker
      if (Number.isFinite(s.deltaAtMs) && !g.sqiGated) {
        const peakMs = s.deltaAtMs as number;
        const px = xOf(peakMs);
        if (px >= padL && px <= width - padR) {
          ctx.save();
          ctx.strokeStyle = P.accent;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(px, padT);
          ctx.lineTo(px, padT + plotH);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = P.accentText;
          const peakLabel = `${plain ? 'Peak gap' : 'ΔV'} ${(s.deltaUv ?? 0).toFixed(1)} µV`;
          const lblW = ctx.measureText(peakLabel).width;
          const flipLeft = px + lblW + 10 > width - padR;
          ctx.textAlign = flipLeft ? 'right' : 'left';
          ctx.fillText(peakLabel, px + (flipLeft ? -5 : 5), padT + 11);
          ctx.restore();
        }
      }

      // Dynamic non-overlapping top legend measured via ctx.measureText
      ctx.textAlign = 'left';
      ctx.fillStyle = P.muted;
      ctx.fillText('µV', 6, padT - 10);

      setChartFont(ctx, 10, 'body');
      const legEven = `— ${plain ? 'Every 2nd beat' : 'Even'} (${t.nEven})`;
      const legOdd = `— ${plain ? 'Beats between' : 'Odd'} (${t.nOdd})`;
      let legX = padL + 2;
      ctx.fillStyle = P.evenText;
      ctx.fillText(legEven, legX, padT - 10);
      legX += ctx.measureText(legEven).width + 12;
      if (legX + ctx.measureText(legOdd).width <= width - padR) {
        ctx.fillStyle = P.oddText;
        ctx.fillText(legOdd, legX, padT - 10);
      }

      // Hover crosshair inspection
      const hover = primaryHoverRef.current;
      if (hover && hover.x >= padL && hover.x <= width - padR && hover.y >= padT && hover.y <= padT + plotH) {
        const hoverMs = t.startMs + ((hover.x - padL) / plotW) * xSpan;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < n; i++) {
          const d = Math.abs(times[i] - hoverMs);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const hx = xs[bestIdx];
        const evVal = evenFluid.values[bestIdx];
        const odVal = oddFluid.values[bestIdx];
        const dv = evVal - odVal;

        ctx.strokeStyle = P.cursor;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = P.evenStroke;
        ctx.beginPath();
        ctx.arc(hx, evenYs[bestIdx], 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = P.oddStroke;
        ctx.beginPath();
        ctx.arc(hx, oddYs[bestIdx], 3.2, 0, Math.PI * 2);
        ctx.fill();

        setChartFont(ctx, 10, 'number');
        const tip1 = `R + ${Math.round(times[bestIdx])} ms`;
        const tip2 = `${plain ? 'Even' : 'E'} ${evVal.toFixed(1)} · ${plain ? 'Odd' : 'O'} ${odVal.toFixed(1)} µV`;
        const tip3 = `${plain ? 'Gap' : 'ΔV'} ${Math.abs(dv).toFixed(1)} µV`;
        const boxW = Math.max(ctx.measureText(tip1).width, ctx.measureText(tip2).width, ctx.measureText(tip3).width) + 14;
        const boxH = 44;
        const bx = hx + boxW + 10 > width - padR ? Math.max(padL + 2, hx - boxW - 8) : hx + 8;
        const by = Math.max(padT + 2, Math.min(padT + plotH - boxH - 2, hover.y - boxH / 2));

        ctx.fillStyle = P.tooltipBg;
        ctx.strokeStyle = P.tooltipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = P.text;
        ctx.fillText(tip1, bx + 7, by + 13);
        ctx.fillStyle = P.muted;
        ctx.fillText(tip2, bx + 7, by + 26);
        ctx.fillStyle = P.accentText;
        ctx.fillText(tip3, bx + 7, by + 39);
      }
    } else {
      // DIFF MODE: Signed Even(t) - Odd(t) against ± Noise Floor corridor
      if (!Number.isFinite(diffAbsMaxRef.current) || frozen) {
        diffAbsMaxRef.current = t.diffAbsMaxUv;
      } else {
        diffAbsMaxRef.current = glide(diffAbsMaxRef.current, t.diffAbsMaxUv, 4.5, dt);
      }
      const maxAbs = Math.max(12, diffAbsMaxRef.current);
      const yOf = (uv: number) => padT + (0.5 - uv / (2 * maxAbs)) * plotH;
      const noise = Number.isFinite(s.noiseUv) ? Math.max(0, s.noiseUv as number) : 0;

      // Grid ticks
      const step = maxAbs > 100 ? 50 : maxAbs > 45 ? 20 : maxAbs > 20 ? 10 : 5;
      ctx.textAlign = 'right';
      for (let gv = -Math.floor(maxAbs / step) * step; gv <= maxAbs; gv += step) {
        const y = yOf(gv);
        if (y < padT - 2 || y > padT + plotH + 2) continue;
        ctx.strokeStyle = gv === 0 ? P.zeroLine : P.grid;
        ctx.lineWidth = gv === 0 ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(width - padR, y);
        ctx.stroke();
        ctx.fillStyle = P.muted;
        ctx.fillText(`${gv > 0 ? '+' : ''}${gv}`, padL - 6, y + 3);
      }

      // Shaded ± Noise Floor band
      if (noise > 0) {
        const yTop = Math.max(padT, yOf(noise));
        const yBot = Math.min(padT + plotH, yOf(-noise));
        ctx.fillStyle = P.noiseFill;
        ctx.fillRect(padL, yTop, plotW, Math.max(1, yBot - yTop));

        ctx.strokeStyle = P.noiseStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, yTop);
        ctx.lineTo(width - padR, yTop);
        ctx.moveTo(padL, yBot);
        ctx.lineTo(width - padR, yBot);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const diffYs = new Float32Array(n);
      for (let i = 0; i < n; i++) diffYs[i] = yOf(diffFluid.values[i]);

      // Shaded area from zero line
      const yZero = yOf(0);
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, diffYs, n, false);
      ctx.lineTo(xs[n - 1], yZero);
      ctx.lineTo(xs[0], yZero);
      ctx.closePath();
      ctx.fillStyle = P.accentFill;
      ctx.fill();

      // Signed ΔV(t) spline
      ctx.save();
      ctx.globalAlpha = g.sqiGated ? 0.55 : 0.96;
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, diffYs, n, false);
      ctx.strokeStyle = P.accent;
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.restore();

      // Dynamic non-overlapping top legend
      ctx.textAlign = 'left';
      ctx.fillStyle = P.muted;
      ctx.fillText('µV', 6, padT - 10);

      setChartFont(ctx, 10, 'body');
      const legDiff = `— ${plain ? 'Even minus Odd' : 'Even - Odd ΔV(t)'}`;
      const legNoise = `± ${plain ? 'Wobble band' : 'Noise floor'} (${noise.toFixed(1)} µV)`;
      let legX = padL + 2;
      ctx.fillStyle = P.accentText;
      ctx.fillText(legDiff, legX, padT - 10);
      legX += ctx.measureText(legDiff).width + 12;
      if (legX + ctx.measureText(legNoise).width <= width - padR) {
        ctx.fillStyle = P.muted;
        ctx.fillText(legNoise, legX, padT - 10);
      }

      // Hover inspection in Diff mode
      const hover = primaryHoverRef.current;
      if (hover && hover.x >= padL && hover.x <= width - padR && hover.y >= padT && hover.y <= padT + plotH) {
        const hoverMs = t.startMs + ((hover.x - padL) / plotW) * xSpan;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < n; i++) {
          const d = Math.abs(times[i] - hoverMs);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const hx = xs[bestIdx];
        const dv = diffFluid.values[bestIdx];

        ctx.strokeStyle = P.cursor;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = P.accent;
        ctx.beginPath();
        ctx.arc(hx, diffYs[bestIdx], 3.4, 0, Math.PI * 2);
        ctx.fill();

        setChartFont(ctx, 10, 'number');
        const tip1 = `R + ${Math.round(times[bestIdx])} ms`;
        const tip2 = `ΔV(t) ${dv >= 0 ? '+' : ''}${dv.toFixed(1)} µV`;
        const tip3 = `Noise ±${noise.toFixed(1)} µV`;
        const boxW = Math.max(ctx.measureText(tip1).width, ctx.measureText(tip2).width, ctx.measureText(tip3).width) + 14;
        const boxH = 44;
        const bx = hx + boxW + 10 > width - padR ? Math.max(padL + 2, hx - boxW - 8) : hx + 8;
        const by = Math.max(padT + 2, Math.min(padT + plotH - boxH - 2, hover.y - boxH / 2));

        ctx.fillStyle = P.tooltipBg;
        ctx.strokeStyle = P.tooltipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = P.text;
        ctx.fillText(tip1, bx + 7, by + 13);
        ctx.fillStyle = P.accentText;
        ctx.fillText(tip2, bx + 7, by + 26);
        ctx.fillStyle = P.muted;
        ctx.fillText(tip3, bx + 7, by + 39);
      }
    }

    // SQI / Stale subtle top-right overlay tag inside plot
    if (g.sqiGated || g.isStale) {
      setChartFont(ctx, 10, 'body', 600);
      const badge = g.sqiGated ? 'SQI GATED' : 'STALE';
      const bw = ctx.measureText(badge).width + 12;
      ctx.fillStyle = P.tooltipBg;
      ctx.strokeStyle = g.sqiGated ? P.attention : P.muted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(width - padR - bw - 4, padT + 4, bw, 17, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = g.sqiGated ? P.attentionText : P.muted;
      ctx.textAlign = 'center';
      ctx.fillText(badge, width - padR - bw / 2 - 4, padT + 16);
    }

    // X-axis ms labels (non-overlapping with right unit caption)
    const xCaption = plain ? 'ms after beat' : 'ms after R';
    setChartFont(ctx, 10, 'body');
    const captionW = ctx.measureText(xCaption).width + 12;
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'center';
    setChartFont(ctx, 10, 'number');
    for (let ms = 100; ms <= t.endMs; ms += 100) {
      const lx = xOf(ms);
      if (lx > padL + 8 && lx < width - padR - captionW) {
        ctx.fillText(`${ms}`, lx, height - 7);
      }
    }
    setChartFont(ctx, 10, 'body');
    ctx.textAlign = 'right';
    ctx.fillText(xCaption, width - padR, height - 7);
    ctx.textAlign = 'left';
  }, []);

  // ---- Secondary 60 fps Canvas: 6-Minute ΔV vs Surrogate Noise Floor Trend ----
  const handleDrawTrend = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const {
      gate: g,
      trendSummary: tr,
      lens: activeLens,
      isFrozen: frozen,
      activeBaseline: base
    } = drawStateRef.current;

    const P = buildAlternansPalette(getChartColors(), g.effectiveVerdict);
    const plain = activeLens === 'INTUITIVE';
    ctx.fillStyle = P.canvasBg;
    ctx.fillRect(0, 0, width, height);

    const pts = tr.points;
    if (pts.length < 2) {
      setChartFont(ctx, 10, 'body');
      ctx.fillStyle = P.muted;
      fillWrappedCentered(
        ctx,
        plain
          ? 'History builds after the first few readings'
          : '6-minute ΔV vs noise floor trend populates every 5 s once tracking',
        width / 2,
        height / 2 + 3,
        width - 16
      );
      ctx.textAlign = 'left';
      return;
    }

    const padL = 46;
    const padR = 14;
    const padT = 18;
    const padB = 8;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(16, height - padT - padB);

    const desiredTop = Math.max(tr.topUv, base ? base.deltaUv * 1.25 : 0, 12);
    if (!(trendCeilRef.current > 0) || frozen) {
      trendCeilRef.current = desiredTop;
    } else {
      const rate = desiredTop > trendCeilRef.current ? 5.0 : 1.5;
      trendCeilRef.current = glide(trendCeilRef.current, desiredTop, rate, dt);
    }
    const top = Math.max(10, trendCeilRef.current);

    const n = pts.length;
    const slots = tr.slots;
    const xs = new Float32Array(n);
    const dys = new Float32Array(n);
    const nys = new Float32Array(n);
    const xOf = (i: number) => padL + ((slots - n + i) / Math.max(1, slots - 1)) * plotW;
    const yOf = (v: number) => padT + (1 - Math.max(0, Math.min(top, v)) / top) * plotH;

    for (let i = 0; i < n; i++) {
      xs[i] = xOf(i);
      dys[i] = yOf(pts[i].d);
      nys[i] = yOf(pts[i].n);
    }

    // Subtle mid gridline
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH * 0.5);
    ctx.lineTo(width - padR, padT + plotH * 0.5);
    ctx.stroke();

    // Optional persisted Polar H10 resting baseline reference line
    if (base && base.deltaUv > 0 && base.deltaUv < top) {
      const by = yOf(base.deltaUv);
      ctx.save();
      ctx.strokeStyle = P.baselineStroke;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, by);
      ctx.lineTo(width - padR, by);
      ctx.stroke();
      ctx.restore();
    }

    // Surrogate noise floor filled spline area
    const yZero = padT + plotH;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, nys, n, false);
    ctx.lineTo(xs[n - 1], yZero);
    ctx.lineTo(xs[0], yZero);
    ctx.closePath();
    ctx.fillStyle = P.noiseFill;
    ctx.fill();

    // ΔV smooth spline trace
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, dys, n, false);
    ctx.strokeStyle = P.accent;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Live breathing head beacon on latest reading
    const lx = xs[n - 1];
    const ly = dys[n - 1];
    if (!frozen && !g.isStale && !g.sqiGated) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.0);
      ctx.beginPath();
      ctx.arc(lx, ly, 4 + pulse * 3, 0, Math.PI * 2);
      ctx.fillStyle = fade(P.accent, 0.22 * (1 - pulse * 0.5));
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(lx, ly, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = P.accent;
    ctx.fill();

    // Y-axis limits
    setChartFont(ctx, 10, 'number');
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(top)}`, padL - 6, padT + 5);
    ctx.fillText('0', padL - 6, padT + plotH);

    // Non-overlapping top legend measured with ctx.measureText
    setChartFont(ctx, 10, 'body');
    const rightTag = 'last 6 min';
    const rightTagW = ctx.measureText(rightTag).width + 10;
    const maxLegendX = width - padR - rightTagW;

    ctx.textAlign = 'left';
    const l1 = plain ? '— Beat gap' : '— ΔV';
    const l2 = plain ? '■ Wobble' : '■ Noise';
    let curX = padL + 2;
    ctx.fillStyle = P.accentText;
    ctx.fillText(l1, curX, 11);
    curX += ctx.measureText(l1).width + 10;
    if (curX + ctx.measureText(l2).width <= maxLegendX) {
      ctx.fillStyle = P.muted;
      ctx.fillText(l2, curX, 11);
      curX += ctx.measureText(l2).width + 10;
    }
    if (base && curX + 46 <= maxLegendX) {
      const l3 = `--- Ref ${base.deltaUv.toFixed(1)}`;
      if (curX + ctx.measureText(l3).width <= maxLegendX) {
        ctx.fillStyle = P.muted;
        ctx.fillText(l3, curX, 11);
      }
    }

    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.fillText(rightTag, width - padR, 11);

    // Trend hover inspection
    const hover = trendHoverRef.current;
    if (hover && hover.x >= padL && hover.x <= width - padR) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(xs[i] - hover.x);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const pt = pts[bestIdx];
      const hx = xs[bestIdx];
      ctx.strokeStyle = P.cursor;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      setChartFont(ctx, 10, 'number');
      const ageTxt = pt.minutesAgo < 0.05 ? 'now' : `-${pt.minutesAgo.toFixed(1)}m`;
      const tip = `${ageTxt} · ΔV ${pt.d.toFixed(1)} · N ${pt.n.toFixed(1)} µV`;
      const bw = ctx.measureText(tip).width + 12;
      const bx = Math.max(padL + 2, Math.min(width - padR - bw - 2, hx - bw / 2));
      const by = padT + 2;

      ctx.fillStyle = P.tooltipBg;
      ctx.strokeStyle = P.tooltipBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 18, 4);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = P.text;
      ctx.fillText(tip, bx + 6, by + 12);
    }
    ctx.textAlign = 'left';
  }, []);

  const onPrimaryPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    primaryHoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPrimaryPointerLeave = () => {
    primaryHoverRef.current = null;
  };
  const onTrendPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    trendHoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onTrendPointerLeave = () => {
    trendHoverRef.current = null;
  };

  // ---- Header & Styling ----
  const panelClass = `w-full rounded-xl border overflow-hidden heart-bento-card ${
    isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
  }`;
  const canvasWellClass = `w-full rounded-xl border overflow-hidden ${
    isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
  }`;
  const cardClass = `rounded-xl border heart-bento-card ${
    isDarkMode ? 'border-slate-800/90' : 'border-slate-200'
  }`;
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const headingText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  const headerValue = !gate.gateOpen
    ? '--'
    : gate.sqiGated
      ? 'SQI'
      : gate.phase === 'ACQUIRING'
        ? `${Math.round((activeMetrics.progress ?? 0) * 100)}`
        : deltaUv.toFixed(1);
  const headerUnit = !gate.gateOpen
    ? undefined
    : gate.sqiGated
      ? undefined
      : gate.phase === 'ACQUIRING'
        ? '% cal'
        : 'µV';

  const moduleTitle = isIntuitive ? 'Heartbeat Recovery Steadiness' : 'T-Wave Alternans (TWA)';

  const moduleSubtitle = (() => {
    const frozenTag = isFrozen ? (isIntuitive ? ' · Paused' : ' · Frozen') : '';
    const simTag = gate.isSimulating ? ' · Demo' : '';
    if (isIntuitive) {
      return `Do your beats recover the same way each time? · ${verdictLabel}${simTag}${frozenTag}`;
    }
    return `Even vs Odd ST-T Repolarization · ${verdictLabel}${simTag}${frozenTag}`;
  })();

  const qtvi = diagnostics?.qtvi;
  const qtSteady = describeQtSteadiness(qtvi, isIntuitive);
  const qtToneColor =
    qtSteady.tone === 'teal'
      ? uiPalette.steadyText
      : qtSteady.tone === 'amber' || qtSteady.tone === 'rose'
        ? uiPalette.attentionText
        : undefined;
  const intuitiveSummary = computeAlternansSteadinessSummary({
    gateOpen: gate.gateOpen,
    sourceMode: gate.sourceMode,
    phase: gate.phase,
    sqiGated: gate.sqiGated,
    isStale: gate.isStale,
    cleanTracking,
    deltaUv,
    noiseUv,
    tAmpUv: activeMetrics.tAmpUv ?? 0,
    verdict: gate.effectiveVerdict,
    heldBeats,
    progress: activeMetrics.progress ?? 0,
    validBeats,
    respAliasingAtRisk: respAliasing.atRisk,
    respBpm: respAliasing.respBpm ?? undefined,
    isSimulating: gate.isSimulating
  });
  const intuitiveTrendPoints = useMemo(() => {
    const raw = gate.gateOpen && Array.isArray(activeMetrics.trend) ? activeMetrics.trend : [];
    const total = raw.length;
    return raw.map((pt, idx) => ({
      ageSec: (total - 1 - idx) * 5,
      deltaUv: pt.d,
      noiseUv: pt.n,
      tAmpUv: pt.t ?? 0
    }));
  }, [gate.gateOpen, activeMetrics.trend]);

  const effectiveHeaderLabel = isIntuitive ? 'Steady' : 'ΔV';
  const effectiveHeaderValue = isIntuitive
    ? intuitiveSummary.steadinessPct !== null
      ? `${intuitiveSummary.steadinessPct}`
      : gate.phase === 'ACQUIRING'
        ? `${Math.round((activeMetrics.progress ?? 0) * 100)}`
        : '--'
    : headerValue;
  const effectiveHeaderUnit = isIntuitive
    ? intuitiveSummary.steadinessPct !== null
      ? '%'
      : gate.phase === 'ACQUIRING'
        ? '% cal'
        : undefined
    : headerUnit;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Beat Steadiness' : moduleTitle}
      subtitle={isIntuitive ? 'Do your heartbeats recover the same way each time?' : moduleSubtitle}
      icon={<Activity className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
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
        <HeaderStatusReadout
          label={effectiveHeaderLabel}
          value={effectiveHeaderValue}
          unit={effectiveHeaderUnit}
          accentColor={uiPalette.accent}
        />
      }
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => alternansAudio.stop(),
        onPreempt: () => alternansAudio.stop(),
        profileLabel: isIntuitive
          ? 'Recovery Steadiness Tone (172 Hz)'
          : 'Repolarization Alternans Monitor (172 Hz)',
        tuningSummary: cleanTracking
          ? isIntuitive
            ? `Steady ${intuitiveSummary.steadinessPct ?? '--'}%`
            : `ΔV ${deltaUv.toFixed(1)} µV · K ${kScore.toFixed(1)}`
          : gate.sqiGated
            ? isIntuitive
              ? 'Paused'
              : 'SQI Gated'
            : gate.gateOpen
              ? 'Warming up'
              : 'Standby'
      }}
      coachingPrefix={isIntuitive ? undefined : verdictLabel}
      coachingAccentColor={uiPalette.accent}
      coachingCue={isIntuitive ? undefined : coachingCue}
      haloAccentHex={uiPalette.accent}
    >
      {isIntuitive ? (
        <AlternansIntuitiveBento
          gateOpen={gate.gateOpen}
          sourceMode={gate.sourceMode}
          phase={gate.phase}
          sqiGated={gate.sqiGated}
          isStale={gate.isStale}
          cleanTracking={cleanTracking}
          deltaUv={deltaUv}
          noiseUv={noiseUv}
          tAmpUv={activeMetrics.tAmpUv ?? 0}
          verdict={gate.effectiveVerdict}
          heldBeats={heldBeats}
          progress={activeMetrics.progress ?? 0}
          validBeats={validBeats}
          respAliasingAtRisk={respAliasing.atRisk}
          respBpm={respAliasing.respBpm ?? undefined}
          isSimulating={gate.isSimulating}
          hasTemplates={tpl.hasTemplates}
          times={compactVectors.times}
          evenVals={compactVectors.even}
          oddVals={compactVectors.odd}
          winIndices={compactVectors.winIndices}
          trendPoints={intuitiveTrendPoints}
          qtSteadiness={gate.qtviAllowed && qtvi ? qtvi : null}
          hasActiveBaseline={Boolean(activeBaseline)}
          baselineDeltaUv={baselineDiffUv}
          linkedPacerRunning={linkedPacerRunning}
          linkedRateBpm={linkedRateBpm ?? null}
          hasPacerControl={hasPacerControl}
          audioActive={audioActive}
          isFrozen={isFrozen}
          statusNotice={statusNotice ? statusNotice.text : null}
          onStartCalmBreath={handleStartCalmBreath}
          onStopLinkedPacer={handleStopLinkedPacer}
          onSaveBaseline={handleSaveBaseline}
          onClearBaseline={handleClearBaseline}
          onToggleFreeze={handleToggleFreeze}
          onToggleAudio={handleToggleAudio}
          onDismissNotice={() => setStatusNotice(null)}
          onOpenPulse={onOpenPulse}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <AlternansEmpiricalBento>
          <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Protection Banner (epochRejected or >20% artifact / beat rejection) */}
        {gate.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-start justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 leading-snug break-words">
                <div className="font-semibold">
                  {isIntuitive
                    ? 'Noisy heartbeat signal — verdict and reference saving paused'
                    : gate.sqiReason === 'EPOCH_REJECTED'
                      ? 'SQI Gate Active — Epoch Rejected'
                      : gate.sqiReason === 'RR_ARTIFACT_RATE'
                        ? 'SQI Gate Active — RR Artifact Load > 20%'
                        : 'SQI Gate Active — ECG Beat Rejection > 20%'}
                </div>
                <div className="mt-0.5 opacity-90">
                  {isIntuitive
                    ? 'Sit still, relax your shoulders, and moisten the chest strap until clean beats return.'
                    : 'Microvolt alternans claims, QTVI readouts, and baseline saves are suspended until clean ECG beats return.'}
                  {tpl.topRejectCauses.length > 0 && (
                    <span className="ml-1 text-[10px]">
                      (Top causes:{' '}
                      {tpl.topRejectCauses
                        .slice(0, 2)
                        .map(c => `${formatRejectCause(c.key, lens)} ${c.count}`)
                        .join(', ')}
                      )
                    </span>
                  )}
                </div>
              </div>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {effectiveArtifactPct}% gated
            </span>
          </div>
        )}

        {/* Signal Freshness Notice (> 8 s without fresh TWA update) */}
        {gate.isStale && !gate.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/75 text-slate-300'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            <span className="leading-snug break-words min-w-0">
              {isIntuitive
                ? 'No new ECG data received in the last 8 seconds — holding last view until the strap resumes.'
                : 'ECG stream stalled (> 8 s since last TWA update) — baseline saving suspended.'}
            </span>
            <span className="text-[10px] shrink-0">Stale</span>
          </div>
        )}

        {/* Respiratory 1:2 Aliasing Caution (resp rate near HR / 2 -> 0.5 cycles/beat confounder) */}
        {respAliasing.atRisk && cleanTracking && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-cyan-500/40 bg-cyan-950/25 text-cyan-200'
                : 'border-cyan-400 bg-cyan-50 text-cyan-900'
            }`}
          >
            <span className="leading-snug break-words min-w-[min(210px,100%)] flex-1">
              {isIntuitive
                ? `Your breathing pace (${respAliasing.respBpm?.toFixed(1)}/min) is close to half your heart rate, which can mimic an every-other-beat wobble. Try a calmer 6/min pace.`
                : `Respiratory aliasing caution: breath rate (${respAliasing.respBpm?.toFixed(1)}/min) is near HR/2 (${respAliasing.halfHrBpm?.toFixed(1)}/min, ${(respAliasing.cyclesPerBeat ?? 0).toFixed(2)} cyc/beat), which can inject false 0.5 cyc/beat modulation.`}
            </span>
            {hasPacerControl && (
              <button
                type="button"
                onClick={handleStartCalmBreath}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium shrink-0 inline-flex items-center gap-1 transition-colors ${
                  isDarkMode
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                    : 'border-cyan-500 bg-white text-cyan-800 hover:bg-cyan-100'
                }`}
              >
                <Wind className="w-3 h-3" />
                <span>{isIntuitive ? 'Guide 6/min Breath' : 'Set Pacer 6.0/m'}</span>
              </button>
            )}
          </div>
        )}

        {/* Transient status notice (audio mute guard or baseline save feedback) */}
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
              className="text-[10px] underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Layer 2 Action Strip 1: Stream Telemetry Status, View Switch & Freeze */}
        <ModuleActionStrip
          left={
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {gate.gateOpen && (
                <ActionSegmentedControl<PrimaryViewMode>
                  ariaLabel="T-wave plot mode"
                  options={[
                    { value: 'OVERLAY', label: isIntuitive ? 'Even vs Odd' : 'Overlay' },
                    { value: 'DIFF', label: isIntuitive ? 'Difference' : 'Diff ΔV(t)' }
                  ]}
                  value={viewMode}
                  onChange={setViewMode}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              )}
              <span className={`text-[11px] leading-snug break-words ${mutedText}`}>
                {!gate.gateOpen
                  ? gate.sourceMode === 'BLE_HRM_RR_ONLY'
                    ? isIntuitive
                      ? `${gate.deviceName} (RR-only · no ECG trace)`
                      : `${gate.deviceName} · BLE HRM RR-Only (130 Hz PMD ECG required)`
                    : gate.sourceMode === 'LOW_RATE_ECG'
                      ? `${gate.sampleRateHz} Hz ECG (requires >= ${ALTERNANS_MIN_ECG_HZ} Hz)`
                      : isIntuitive
                        ? 'Needs a Polar H10 chest strap trace'
                        : 'Needs raw 130 Hz PMD ECG (Polar H10)'
                  : isIntuitive
                    ? `${gate.isSimulating ? 'Demo trace' : 'Polar H10 live'} · ${validBeats} of 64 beats · ${rejectPct}% skipped`
                    : `${gate.isSimulating ? 'Simulated 130 Hz ECG' : 'Polar H10 PMD ECG'} · ${
                        gate.sampleRateHz || '--'
                      } Hz · ${validBeats}/64 beats · ${rejectPct}% rejected`}
              </span>
            </div>
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {gate.gateOpen && (
                <ActionToggleButton
                  active={isFrozen}
                  onClick={handleToggleFreeze}
                  icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                  label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Pause the trace and numbers so you can inspect closely'
                      : 'Freeze templates, trend, and readouts for inspection'
                  }
                />
              )}
            </div>
          }
        />

        {/* Layer 2 Action Strip 2: Hardware-Only Baseline & Unified Breath Pacer Linkage */}
        {gate.gateOpen && (
          <ModuleActionStrip
            left={
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <ActionToggleButton
                  active={Boolean(activeBaseline)}
                  onClick={handleSaveBaseline}
                  disabled={!cleanTracking}
                  icon={<Bookmark size={11} />}
                  label={
                    gate.isSimulating
                      ? demoRef
                        ? isIntuitive
                          ? 'Update Demo Ref'
                          : 'Update Demo Ref (Unsaved)'
                        : isIntuitive
                          ? 'Set Demo Ref'
                          : 'Session Ref (Demo)'
                      : hardwareBaseline
                        ? isIntuitive
                          ? 'Update Rest Ref'
                          : 'Update Rest Baseline'
                        : isIntuitive
                          ? 'Save Rest Ref'
                          : 'Save Rest Baseline'
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={
                    gate.isSimulating
                      ? 'Captures an in-memory session reference only — never writes to localStorage in Demo Mode'
                      : 'Persists clean resting Polar H10 130 Hz PMD baseline to localStorage'
                  }
                />
                {activeBaseline && (
                  <>
                    <span className={`text-[10px] font-mono tabular-nums ${mutedText}`}>
                      {gate.isSimulating ? 'Demo ref' : 'Rest ref'} {activeBaseline.deltaUv.toFixed(1)} µV
                      {baselineDiffUv !== null
                        ? ` (${baselineDiffUv >= 0 ? '+' : ''}${baselineDiffUv.toFixed(1)} µV)`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearBaseline}
                      className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
                        isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          : 'border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300'
                      }`}
                      title="Clear reference baseline"
                    >
                      <RotateCcw size={10} />
                      <span>Clear</span>
                    </button>
                  </>
                )}
              </div>
            }
            right={
              hasPacerControl || linkedPacerRunning ? (
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {linkedPacerRunning ? (
                    <>
                      <span
                        className={`text-[10px] tabular-nums px-2 py-1 rounded-md border ${
                          isDarkMode
                            ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                            : 'border-sky-300 bg-sky-50 text-sky-800'
                        }`}
                      >
                        Pacer{linkedRateBpm ? ` ${linkedRateBpm.toFixed(1)}/m` : ''}
                        {linkedPhaseLabel ? ` · ${linkedPhaseLabel}` : ''}
                      </span>
                      <ActionToggleButton
                        active={false}
                        onClick={handleStopLinkedPacer}
                        icon={<Square size={10} />}
                        label="Stop Pacer"
                        accent="cyan"
                        isDarkMode={isDarkMode}
                      />
                    </>
                  ) : (
                    <ActionToggleButton
                      active={false}
                      onClick={handleStartCalmBreath}
                      icon={<Wind size={11} />}
                      label={isIntuitive ? 'Calm 6/m Breath' : 'Pacer 6.0/m'}
                      accent="cyan"
                      isDarkMode={isDarkMode}
                      title={
                        isIntuitive
                          ? 'Starts the main Breath Pacer at a calm 6 breaths/min pace so breathing stays steady'
                          : 'Links to the unified Breath Pacer at 6.0 breaths/min (away from HR/2 aliasing)'
                      }
                    />
                  )}
                </div>
              ) : undefined
            }
          />
        )}

        {/* Strict PMD 130 Hz ECG Gate Notice OR Live 60 fps Canvases */}
        {!gate.gateOpen ? (
          <div
            className={`${panelClass} px-5 py-7 ${
              gate.sourceMode === 'BLE_HRM_RR_ONLY'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/15'
                  : 'border-amber-300 bg-amber-50/70'
                : ''
            }`}
          >
            <div className="max-w-lg mx-auto text-center space-y-2.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] uppercase tracking-wider border border-current opacity-85">
                {gate.sourceMode === 'BLE_HRM_RR_ONLY'
                  ? isIntuitive
                    ? 'RR-Only Strap Connected'
                    : 'PMD 130 Hz ECG Gate · BLE HRM RR-Only'
                  : gate.sourceMode === 'LOW_RATE_ECG'
                    ? `ECG Sample Rate Gate · ${gate.sampleRateHz} Hz`
                    : isIntuitive
                      ? 'Chest Strap Required'
                      : 'PMD 130 Hz ECG Gate · Standby'}
              </div>

              <div className={`text-sm font-semibold ${headingText}`}>
                {gate.sourceMode === 'BLE_HRM_RR_ONLY'
                  ? isIntuitive
                    ? 'Your connected strap only sends beat timing, not the heartbeat wave'
                    : 'Standard BLE HRM (RR-Only) Detected — 130 Hz Polar H10 PMD ECG Required'
                  : gate.sourceMode === 'LOW_RATE_ECG'
                    ? isIntuitive
                      ? 'Heartbeat trace sample rate is too low for recovery comparison'
                      : `ECG Sample Rate (${gate.sampleRateHz} Hz) Below ${ALTERNANS_MIN_ECG_HZ} Hz TWA Threshold`
                    : isIntuitive
                      ? 'Connect a Polar H10 chest strap to measure recovery steadiness'
                      : 'Requires Raw 130 Hz Polar H10 PMD ECG'}
              </div>

              <p className={`text-xs leading-relaxed ${mutedText}`}>
                {gate.sourceMode === 'BLE_HRM_RR_ONLY'
                  ? isIntuitive
                    ? `Connected sensor (${gate.deviceName}) transmits time between beats only. Checking beat-to-beat T-wave recovery requires the full 130 Hz electrical waveform from a Polar H10 chest strap, so this panel stays safely blank instead of guessing.`
                    : `Connected sensor (${gate.deviceName}) is streaming standard Bluetooth Heart Rate Service (RR intervals / BPM only) without raw Polar PMD 130 Hz ECG waveforms. Both T-Wave Alternans (TWA) and Berger QTVI are strictly gated on RR-only links.`
                  : gate.sourceMode === 'LOW_RATE_ECG'
                    ? `Sub-sample R-peak parabolic alignment and microvolt ST-T template averaging require at least ${ALTERNANS_MIN_ECG_HZ} Hz raw ECG (Polar H10 PMD streams at 130 Hz).`
                    : isIntuitive
                      ? 'This check reads the small electrical recovery wave after each heartbeat on a Polar H10 chest strap (or Demo Mode). Optical pulse sensors and basic heart-rate straps cannot see this wave, so no number is fabricated.'
                      : 'T-wave alternans is measured directly on the ST-T waveform. Connect a Polar H10 chest strap with 130 Hz PMD ECG streaming enabled (or launch Demo Mode). Camera PPG and standard BLE HRM RR-only straps do not carry a T-wave.'}
              </p>

              {hardwareBaseline && (
                <div
                  className={`pt-2 text-[11px] ${
                    isDarkMode ? 'text-cyan-300/90' : 'text-cyan-800'
                  }`}
                >
                  Last saved Polar H10 resting baseline: ΔV {hardwareBaseline.deltaUv.toFixed(1)} µV · Noise{' '}
                  {hardwareBaseline.noiseUv.toFixed(1)} µV ({hardwareBaseline.sampleRateHz} Hz)
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            <div
              className={`${canvasWellClass} h-60 cursor-crosshair`}
              onPointerMove={onPrimaryPointerMove}
              onPointerLeave={onPrimaryPointerLeave}
            >
              <CanvasStage
                themed
                mode="continuous"
                maxFps={60}
                onDraw={handleDrawPrimary}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  viewMode === 'OVERLAY'
                    ? 'Averaged even-beat and odd-beat T-waves overlaid at 60 fps with shaded difference ribbon'
                    : 'Signed even minus odd T-wave difference waveform plotted against the surrogate noise floor'
                }
              />
            </div>

            {gate.phase === 'ACQUIRING' && (
              <div className="min-w-0">
                <div className={`flex flex-wrap justify-between gap-2 text-[11px] mb-1 ${mutedText}`}>
                  <span>
                    {isIntuitive
                      ? 'Clean heartbeats collected'
                      : 'Clean 130 Hz beats collected (12 even + 12 odd min)'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {validBeats} beats · {Math.round((activeMetrics.progress ?? 0) * 100)}%
                  </span>
                </div>
                <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-1.5 rounded-full transition-[width] duration-700 ease-out"
                    style={{
                      width: `${Math.round((activeMetrics.progress ?? 0) * 100)}%`,
                      backgroundColor: gate.sqiGated ? uiPalette.attention : uiPalette.steady
                    }}
                  />
                </div>
              </div>
            )}

            <div
              className={`${canvasWellClass} h-24 cursor-crosshair`}
              onPointerMove={onTrendPointerMove}
              onPointerLeave={onTrendPointerLeave}
            >
              <CanvasStage
                themed
                mode="continuous"
                maxFps={60}
                onDraw={handleDrawTrend}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Six-minute trend of even-odd T-wave alternans difference against the surrogate noise floor"
              />
            </div>
          </>
        )}

        {/* Tri-Lens Provenance-Tagged Metric Cards */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
            <MetricReadout
              label="Beat-to-Beat Gap"
              value={cleanTracking ? fmt0(deltaUv) : gate.sqiGated ? 'Gated' : '--'}
              unit={cleanTracking ? 'µV' : undefined}
              sublabel={
                baselineDiffUv !== null
                  ? `${baselineDiffUv >= 0 ? '+' : ''}${baselineDiffUv.toFixed(1)} µV vs rest ref`
                  : verdictLabel
              }
              provenance={directProv}
              accentColor={uiPalette.accent}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Background Wobble"
              value={cleanTracking ? fmt0(noiseUv) : '--'}
              unit={cleanTracking ? 'µV' : undefined}
              sublabel="Gaps smaller than this do not count"
              provenance={directProv}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Reading Quality"
              value={tracking ? confidenceLabel : gate.phase === 'ACQUIRING' ? `${Math.round((activeMetrics.progress ?? 0) * 100)}%` : '--'}
              sublabel={
                gate.gateOpen
                  ? `${validBeats} good beats · ${rejectPct}% skipped`
                  : 'Waiting for Polar H10 trace'
              }
              provenance={directProv}
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
            <MetricReadout
              label="Alternans ΔV"
              value={cleanTracking ? fmt1(deltaUv) : gate.sqiGated ? 'Gated' : '--'}
              unit={cleanTracking ? 'µV' : undefined}
              provenance={directProv}
              tooltip="Largest difference between the averaged even-beat and odd-beat T-waves inside the ST-T window, referenced to each beat's PR isoelectric segment across the last 64 beat slots."
              sublabel={
                cleanTracking && Number.isFinite(activeMetrics.deltaAtMs)
                  ? `Peak at R + ${activeMetrics.deltaAtMs} ms${
                      baselineDiffUv !== null
                        ? ` · ${baselineDiffUv >= 0 ? '+' : ''}${baselineDiffUv.toFixed(1)} vs ref`
                        : ''
                    }`
                  : verdictLabel
              }
              accentColor={uiPalette.accent}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Noise Floor"
              value={cleanTracking ? fmt1(noiseUv) : '--'}
              unit={cleanTracking ? 'µV' : undefined}
              provenance={directProv}
              tooltip="Identical ΔV estimator run on the same beats weighted at 0.36-0.47 cycles/beat (orthogonal to 0.5 cycles/beat alternans), measuring the noise-only reading."
              sublabel={cleanTracking ? `K = ${kScore.toFixed(1)} (>= ${PATTERN_K} for ${PATTERN_HOLD_BEATS} beats counts)` : 'Surrogate split'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="MMA ΔV"
              value={cleanTracking ? fmt1(mmaUv) : '--'}
              unit={cleanTracking ? 'µV' : undefined}
              provenance={modelProv}
              tooltip="Modified Moving Average (Nearing & Verrier): beat-to-template deviation capped to +-32 µV before 1/8 recursive update (+-4 µV max step per beat)."
              sublabel={
                cleanTracking && tpl.netDeltaUv > 0
                  ? `Net ΔV ${tpl.netDeltaUv.toFixed(1)} µV (noise-adj)`
                  : '1/8 step-capped estimator'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Confidence"
              value={
                tracking
                  ? confidenceLabel
                  : gate.phase === 'ACQUIRING'
                    ? `${Math.round((activeMetrics.progress ?? 0) * 100)}%`
                    : '--'
              }
              provenance={directProv}
              tooltip="High requires >= 48 accepted beats in the 64-beat window, <= 20% rejected, and noise floor <= 10 µV. Automatically gated when SQI fails."
              sublabel={`${validBeats}/64 beats · ${rejectPct}% rejected`}
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Tri-Lens, PMD-130Hz-Gated & SQI-Gated Berger QTVI Card */}
        {diagnostics && (
          <div className={`${cardClass} p-3 flex flex-col gap-1.5 min-w-0 text-xs`}>
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <span className={`text-[10px] uppercase tracking-wide leading-snug break-words ${mutedText}`}>
                {isIntuitive
                  ? 'Beat-to-Beat Recharge Timing Spread'
                  : 'Beat-to-Beat QT Variability Index (Berger QTVI)'}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[9px] uppercase tracking-wider shrink-0 ${
                  isDarkMode ? 'text-amber-400/90' : 'text-amber-700'
                }`}
                title="Exploratory single-lead repolarization lability metric; not a clinical diagnostic standard."
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                {exploratoryProv === 'EXPLORATORY' ? 'Exploratory' : exploratoryProv}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
              <div className={`text-sm font-semibold leading-snug break-words ${headingText}`}>
                {!gate.gateOpen ? (
                  <span className={mutedText}>
                    {gate.sourceMode === 'BLE_HRM_RR_ONLY'
                      ? isIntuitive
                        ? 'Unavailable on RR-only strap — needs Polar H10 heartbeat trace'
                        : 'Gated — requires raw 130 Hz Polar H10 PMD ECG (unavailable on BLE HRM RR-only)'
                      : isIntuitive
                        ? 'Waiting for Polar H10 chest strap trace'
                        : 'Requires raw 130 Hz PMD ECG (Polar H10)'}
                  </span>
                ) : gate.sqiGated ? (
                  <span style={{ color: uiPalette.attentionText }}>
                    {isIntuitive ? 'Paused while signal is noisy' : 'Suppressed — SQI Gate Active'}
                  </span>
                ) : gate.isStale ? (
                  <span className={mutedText}>
                    {isIntuitive ? 'Paused — waiting for fresh trace' : 'Paused — Awaiting Fresh ECG'}
                  </span>
                ) : (
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    {qtvi?.ready && (
                      <span className="font-mono tabular-nums">
                        {isIntuitive ? `Spread ${Math.sqrt(qtvi.qtVarMs2).toFixed(1)} ms` : `QTVI ${qtvi.qtvi.toFixed(2)}`}
                      </span>
                    )}
                    <span
                      className={qtToneColor ? 'text-xs' : mutedText}
                      style={qtToneColor ? { color: qtToneColor } : undefined}
                    >
                      {qtSteady.text}
                    </span>
                  </span>
                )}
              </div>

              {gate.qtviAllowed && qtvi?.ready && (
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums ${mutedText}`}>
                  <span>{isIntuitive ? `Avg recharge ${qtvi.qtMeanMs.toFixed(0)} ms` : `QTm ${qtvi.qtMeanMs.toFixed(0)} ms`}</span>
                  {!isIntuitive && <span>QTv {qtvi.qtVarMs2.toFixed(1)} ms²</span>}
                  <span>{qtvi.beatCount} beats</span>
                </div>
              )}
            </div>

            <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
              {isIntuitive
                ? gate.isSimulating
                  ? 'Demo mode uses a simulated heartbeat wave; connect a Polar H10 chest strap for real measurements.'
                  : 'Measured beat by beat from the raw Polar H10 trace, with the sensor noise taken off.'
                : gate.isSimulating
                  ? 'Simulated 130 Hz McSharry-Clifford ECG, sent through the same high-pass a Polar H10 applies.'
                  : `Each beat's ST-T is stretched onto one reference wave after the strap's own high-pass is undone. Noise on one QT reading: ${(qtvi?.qtNoiseMs ?? 0).toFixed(1)} ms, taken off the variance.`}
            </div>
          </div>
        )}

        {/* Tri-Lens Scientific Panel */}
        <DualLensPanel
          laymanTitle="Checking Whether Every Heartbeat Recovers Evenly"
          laymanBody="After each beat squeezes, your heart muscle resets electrically — drawn as the smooth hill after every tall spike on a Polar H10 chest strap trace. This tool averages every second beat and compares them to the beats in between, while testing against background wobble so normal noise is never mistaken for a real pattern. Basic heart-rate straps only send beat timing and cannot see this wave."
          laymanTakeaway="Steady reading below background wobble means even and odd beats are recharging smoothly and evenly. Sit still and keep the strap moist for cleanest results."
          classicalTitle="Even vs Odd T-Wave Averaging with a Matched Surrogate Noise Test"
          classicalBody="R peaks are located directly in the 130 Hz PMD ECG with parabolic sub-sample refinement, and each beat's ST-T segment is referenced to the linear PR-to-PR isoelectric baseline to cancel respiratory wander. Beats around an abrupt RR step > 20% (ectopy), abnormal R amplitude, baseline jumps, or outlying ST-T shape are excluded while preserving absolute beat parity so the A/B phase never flips. ΔV is the maximum gap between median-clipped even and odd averages across the last 64 slots. The noise floor runs the identical estimator at 0.36-0.47 cycles/beat (orthogonal to 0.5 cycles/beat alternans). A pattern counts at K >= 4 and twice the floor once it has held for 16 beats, and only while the R waves stay even; if they alternate too, the chest is moving."
          classicalFormula="ΔV = max |T_even(t) - T_odd(t)|  |  K = (ΔV - mu_noise) / sigma_noise  |  SQI gate > 20% artifacts"
          frontierTitle="Period-Doubling Bifurcation in Ventricular Repolarization"
          frontierBody="In excitable cardiac tissue, steep action-potential duration restitution or unstable intracellular calcium cycling can undergo a period-doubling bifurcation into an ABAB alternating trajectory at exactly 0.5 cycles/beat. The alternans ratio normalizes this branch split against peak T-wave amplitude, and the integrated ST-T split area measures branch divergence across the repolarization window. Because broadband noise always yields a non-zero even-odd gap, only a split that clears the orthogonal spectral null (K >= 4) and holds for 16 beats indicates genuine period-2 dynamics."
          frontierCitation="Nearing & Verrier (2002) Modified Moving Average · Smith et al. (1988) Spectral TWA · Berger et al. (1997) QTVI"
          isDarkMode={isDarkMode}
        />
      </div>
        </AlternansEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
