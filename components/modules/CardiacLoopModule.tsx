import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Check,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  Trash2,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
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
  StoredTemplate,
  clearTemplate,
  loadTemplate,
  saveTemplate
} from '../../services/cardiacLoop';
import {
  AdaptiveLoopTracker,
  EMPTY_LOOP_STATS,
  GRID_STEP_MS,
  LOOP_OVERLAY_BEATS,
  LOOP_QRS_END_INDEX,
  LOOP_QRS_START_INDEX,
  LOOP_STALE_MS,
  LOOP_SWEEP_WINDOW_MS,
  LOOP_T_START_INDEX,
  LOOP_TEMPLATE_MIN_BEATS,
  LOOP_WARMUP_MIN_BEATS,
  LoopPlayheadState,
  LoopStatsSummary,
  R_INDEX,
  TrackedLoopBeat,
  buildLoopCsvExport,
  createLoopPlayheadState,
  evaluateLoopTelemetryStatus,
  extractSweepTrajectory,
  medianBeat,
  normalizePolarity,
  recordLoopPacketArrival,
  resolveLoopTauSteps,
  stepLoopPlayhead,
  summarizeLoopStats
} from '../../services/loopDsp';
import { loopDipoleAudio } from '../../services/loopAudio';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import type { DiagnosticsMetrics } from '../../types';
import { BaselliClosedLoopPanel } from './research/ResearchTelemetryStrips';
import { LoopEmpiricalBento } from './loop/LoopEmpiricalBento';
import { LoopIntuitiveBento } from './loop/LoopIntuitiveBento';
import { CalmText } from '../shared/CalmText';
import { readableInk } from '../../services/themeRuntime';

interface CardiacLoopModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>;
  diagnostics?: DiagnosticsMetrics;
  /** Optional App.tsx hardware/SQI/breath props with safe fallbacks. */
  isConnected?: boolean;
  isSimulating?: boolean;
  isPolar?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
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

type PanelMode = 'FOCUS' | 'LAB';
type LoopViewMode = 'beat' | 'sweep';
type TauOption = 'auto' | 10 | 20 | 40; // ms

interface FrozenLoopSnapshot {
  beats: TrackedLoopBeat[];
  sweepT: number[];
  sweepAna: number[];
  sweepPlayheadT: number;
  fs: number;
  tauSteps: number;
  isSimulating: boolean;
  sourceLabel: string;
}

interface LoopLensCopy {
  title: string;
  subtitlePrefix: string;
  beatModeLabel: string;
  sweepModeLabel: string;
  tauAutoLabel: string;
  saveLabel: string;
  updateLabel: string;
  demoSaveLabel: string;
  demoUpdateLabel: string;
  clearLabel: string;
  confirmClearLabel: string;
  freezeLabel: string;
  headerMetricLabel: string;
  matchLabel: string;
  areaLabel: string;
  opennessLabel: string;
  outliersLabel: string;
  areaSub: string;
  opennessSub: string;
  axisXLabel: string;
  axisYLabel: string;
  waitingBeatMsg: string;
  waitingSweepMsg: string;
  bleHrmMsg: string;
  staleBanner: string;
  sqiBanner: string;
  warmupLabel: string;
  trendTitle: string;
  baselliInactiveTitle: string;
  baselliInactiveBody: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', LoopLensCopy> = {
  INTUITIVE: {
    title: 'Heartbeat Loop Shape',
    subtitlePrefix: 'Each heartbeat folded into a loop',
    beatModeLabel: 'One per beat',
    sweepModeLabel: 'Live trace',
    tauAutoLabel: 'Width: auto',
    saveLabel: 'Save my normal',
    updateLabel: 'Update my normal',
    demoSaveLabel: 'Pin demo shape',
    demoUpdateLabel: 'Update demo shape',
    clearLabel: 'Delete normal',
    confirmClearLabel: 'Yes, delete',
    freezeLabel: 'Pause',
    headerMetricLabel: 'Beat Match',
    matchLabel: 'Beat Match',
    areaLabel: 'Loop Size',
    opennessLabel: 'Loop Openness',
    outliersLabel: 'Odd Beats',
    areaSub: 'size of the main loop',
    opennessSub: 'rounder = more open',
    axisXLabel: 'signal now ->',
    axisYLabel: '^ a moment earlier',
    waitingBeatMsg: 'Waiting for a few clean heartbeats...',
    waitingSweepMsg: 'Waiting for live heartbeat signal...',
    bleHrmMsg: 'Connected strap sends pulse rate only — connect Polar H10 ECG or Demo to draw loops.',
    staleBanner: 'Heartbeat signal paused — waiting for fresh samples from your strap or demo mode.',
    sqiBanner: 'Strap movement or noise detected — saving your normal shape is paused until loops settle.',
    warmupLabel: 'Collecting your first clean heartbeat loops...',
    trendTitle: 'Beat-to-Beat Loop Steadiness & Size',
    baselliInactiveTitle: 'Heart-Vessel Closed Loop (Optical PPG)',
    baselliInactiveBody: 'Inactive — start fingertip Camera PPG in Pulse Travel Time to activate vessel loop coupling.'
  },
  CLASSICAL: {
    title: 'Vectorcardiogram Phase Loop',
    subtitlePrefix: 'Takens Phase Portrait V(t) x V(t - tau)',
    beatModeLabel: 'Beat-locked',
    sweepModeLabel: 'Live sweep',
    tauAutoLabel: 'tau Auto',
    saveLabel: 'Save Template',
    updateLabel: 'Update Template',
    demoSaveLabel: 'Set Demo Ref',
    demoUpdateLabel: 'Update Demo Ref',
    clearLabel: 'Clear Template',
    confirmClearLabel: 'Confirm Clear',
    freezeLabel: 'Freeze',
    headerMetricLabel: 'Template rho',
    matchLabel: 'Morphology rho',
    areaLabel: 'QRS Loop Area',
    opennessLabel: 'Minor/Major Axis',
    outliersLabel: 'Outlier Beats',
    areaSub: '+/-60 ms around R (VCG proxy)',
    opennessSub: 'QRS eigen-ratio sqrt(l2/l1)',
    axisXLabel: 'V(t) ->',
    axisYLabel: '^ V(t - tau)',
    waitingBeatMsg: 'Waiting for clean R-peaks from the ECG stream...',
    waitingSweepMsg: 'Awaiting 130 Hz ECG stream for V(t) x V(t - tau)...',
    bleHrmMsg: 'BLE HRM active (RR intervals only) — raw 130 Hz Polar H10 PMD ECG required for phase loops.',
    staleBanner: 'ECG stream stalled (> 4.5 s without new packets) — live loop comparison paused.',
    sqiBanner: 'SQI gate active — template capture paused while artifact burden or electrode noise exceeds threshold.',
    warmupLabel: 'Calibrating Pan-Tompkins detector & initial beat reference...',
    trendTitle: 'Beat-to-Beat Morphology rho & QRS Loop Area (last 30 beats)',
    baselliInactiveTitle: 'Baselli 4-Pole Closed-Loop & Pagani End-Diastolic Foot',
    baselliInactiveBody: 'Inactive — requires live optical PPG measurement (start Camera PPG in Vascular Transit).'
  }
};

const QUALITY_BADGE: Record<
  'GOOD' | 'FAIR' | 'POOR' | 'WARMING_UP' | 'STALE' | 'NO_SIGNAL',
  { label: string; dark: string; light: string }
> = {
  GOOD: { label: 'Good', dark: '#34d399', light: '#059669' },
  FAIR: { label: 'Fair', dark: '#fbbf24', light: '#b45309' },
  POOR: { label: 'Poor', dark: '#fb7185', light: '#e11d48' },
  WARMING_UP: { label: 'Acquiring', dark: '#38bdf8', light: '#0284c7' },
  STALE: { label: 'Stale', dark: '#94a3b8', light: '#64748b' },
  NO_SIGNAL: { label: 'Standby', dark: '#64748b', light: '#64748b' }
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

/**
 * Trace a smooth C1 Catmull-Rom cubic Bezier spline through 2D phase points
 * `(xs[i], ys[i])` for `i in [startIdx, endIdx]`. Passes directly through every
 * measured sample so R-peak apex amplitude is preserved without corner-cutting.
 */
function traceCatmullRom2D(
  ctx: CanvasRenderingContext2D,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  startIdx: number,
  endIdx: number,
  tension = 0.45
): void {
  const count = endIdx - startIdx + 1;
  if (count < 2) return;
  ctx.beginPath();
  ctx.moveTo(xs[startIdx], ys[startIdx]);
  if (count === 2) {
    ctx.lineTo(xs[endIdx], ys[endIdx]);
    return;
  }
  const s = tension / 3;
  for (let i = startIdx; i < endIdx; i++) {
    const i0 = i > startIdx ? i - 1 : i;
    const i1 = i;
    const i2 = i + 1;
    const i3 = i + 2 <= endIdx ? i + 2 : i2;

    const c1x = xs[i1] + (xs[i2] - xs[i0]) * s;
    const c1y = ys[i1] + (ys[i2] - ys[i0]) * s;
    const c2x = xs[i2] - (xs[i3] - xs[i1]) * s;
    const c2y = ys[i2] - (ys[i3] - ys[i1]) * s;
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, xs[i2], ys[i2]);
  }
}

/** Pick a clean calibrated reticle ring step in mV (e.g., 0.25, 0.5, 1.0, 2.0 mV). */
function niceRingMv(radiusPx: number, pxPerMv: number): number {
  if (!(pxPerMv > 1)) return 0.5;
  const maxMv = radiusPx / pxPerMv;
  const targetHalf = maxMv * 0.52;
  const candidates = [0.1, 0.2, 0.25, 0.5, 1.0, 1.5, 2.0, 3.0, 5.0];
  let best = candidates[0];
  let bestErr = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const err = Math.abs(candidates[i] - targetHalf);
    if (err < bestErr) {
      bestErr = err;
      best = candidates[i];
    }
  }
  return best;
}

function makeCanvasPalette(dark: boolean) {
  return dark
    ? {
        bg: '#070a11',
        grid: 'rgba(148, 163, 184, 0.14)',
        gridStrong: 'rgba(148, 163, 184, 0.26)',
        diag: 'rgba(148, 163, 184, 0.18)',
        text: '#94a3b8',
        textStrong: '#e2e8f0',
        dim: '#64748b',
        qrs: '#2dd4bf',
        qrsRgb: '45, 212, 191',
        tWave: '#38bdf8',
        tWaveRgb: '56, 189, 248',
        prBase: 'rgba(148, 163, 184, 0.42)',
        odd: '#fb7185',
        oddRgb: '251, 113, 133',
        tpl: 'rgba(251, 191, 36, 0.72)',
        comet: '#fbbf24',
        cometCore: '#fef9c3',
        axisLine: 'rgba(251, 191, 36, 0.35)',
        pillBg: 'rgba(15, 23, 42, 0.88)',
        pillBorder: 'rgba(148, 163, 184, 0.30)',
        areaLine: '#fbbf24',
        areaFillTop: 'rgba(251, 191, 36, 0.20)',
        areaFillBot: 'rgba(251, 191, 36, 0.0)',
        corrFillTop: 'rgba(45, 212, 191, 0.20)',
        corrFillBot: 'rgba(45, 212, 191, 0.0)'
      }
    : {
        bg: '#fafbfd',
        grid: 'rgba(15, 23, 42, 0.09)',
        gridStrong: 'rgba(15, 23, 42, 0.22)',
        diag: 'rgba(15, 23, 42, 0.15)',
        text: '#475569',
        textStrong: '#0f172a',
        dim: '#64748b',
        qrs: '#0f766e',
        qrsRgb: '15, 118, 110',
        tWave: '#0369a1',
        tWaveRgb: '3, 105, 161',
        prBase: 'rgba(71, 85, 105, 0.36)',
        odd: '#e11d48',
        oddRgb: '225, 29, 72',
        tpl: 'rgba(180, 83, 9, 0.72)',
        comet: '#b45309',
        cometCore: '#ffffff',
        axisLine: 'rgba(180, 83, 9, 0.36)',
        pillBg: 'rgba(255, 255, 255, 0.94)',
        pillBorder: 'rgba(15, 23, 42, 0.18)',
        areaLine: '#b45309',
        areaFillTop: 'rgba(180, 83, 9, 0.14)',
        areaFillBot: 'rgba(180, 83, 9, 0.0)',
        corrFillTop: 'rgba(15, 118, 110, 0.14)',
        corrFillBot: 'rgba(15, 118, 110, 0.0)'
      };
}

export const CardiacLoopModule: React.FC<CardiacLoopModuleProps> = ({
  id,
  index,
  ecgBuffer,
  diagnostics,
  isConnected,
  isSimulating,
  isPolar,
  epochRejected,
  artifactRate,
  chestRespBpm,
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

  const isIntuitive = globalLens === 'INTUITIVE';
  const L = isIntuitive ? LENS_COPY.INTUITIVE : LENS_COPY.CLASSICAL;

  const [panelMode, setPanelMode] = useState<PanelMode>('FOCUS');
  const [view, setView] = useState<LoopViewMode>('beat');
  const [tauOption, setTauOption] = useState<TauOption>('auto');
  const [phaseColorOn, setPhaseColorOn] = useState<boolean>(true);
  const [frozenSnap, setFrozenSnap] = useState<FrozenLoopSnapshot | null>(null);
  const isFrozen = frozenSnap !== null;

  // Separate real-hardware persisted template vs ephemeral Simulator session ref
  const [savedTemplate, setSavedTemplate] = useState<StoredTemplate | null>(() => {
    const loaded = loadTemplate();
    if (!loaded) return null;
    const norm = normalizePolarity(Float32Array.from(loaded.pts));
    return { ...loaded, pts: Array.from(norm) };
  });
  const [demoRefTemplate, setDemoRefTemplate] = useState<StoredTemplate | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const [stats, setStats] = useState<LoopStatsSummary>(EMPTY_LOOP_STATS);
  const [fs, setFs] = useState(130);
  const [tauStepsState, setTauStepsState] = useState(4);
  const [streamMeta, setStreamMeta] = useState({ sampleCount: 0, streamSpanSec: 0 });
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [frozenHoverTick, setFrozenHoverTick] = useState<number>(0);

  // Opt-in dipole beat audio state (strictly OFF on mount)
  const [audioOn, setAudioOn] = useState<boolean>(() => loopDipoleAudio.isActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  // Read-only link to unified Breath Pacer bridge (never spawns a duplicate pacer)
  const [linkedPacer, setLinkedPacer] = useState<{ running: boolean; rateBpm: number | null }>(() => {
    const snap0 = breathSessionBridge.getSnapshot();
    return {
      running: Boolean(snap0?.isRunning),
      rateBpm: snap0?.isRunning && snap0?.rateBpm ? Math.round(snap0.rateBpm * 10) / 10 : null
    };
  });

  useEffect(() => {
    return breathSessionBridge.subscribe(snap0 => {
      const running = Boolean(snap0?.isRunning);
      const rateBpm = running && snap0?.rateBpm ? Math.round(snap0.rateBpm * 10) / 10 : null;
      setLinkedPacer(prev =>
        prev.running === running && prev.rateBpm === rateBpm ? prev : { running, rateBpm }
      );
    });
  }, []);

  // Derive effective optional props with safe fallbacks from `diagnostics`
  const diagnosticsSource = diagnostics?.telemetry?.source;
  const effectiveSim =
    isSimulating !== undefined ? Boolean(isSimulating) : diagnosticsSource === 'SIMULATOR';
  const effectiveConnected =
    isConnected !== undefined
      ? Boolean(isConnected)
      : diagnosticsSource === 'POLAR_H10_PMD' || diagnosticsSource === 'BLE_HRM';
  const effectivePmdEcg = Boolean(diagnostics?.pmdEcgActive);
  const effectiveEpochRejected =
    epochRejected ?? Boolean(diagnostics?.sanitizerReport?.epochRejected);
  const effectiveArtifactRate =
    artifactRate ??
    (diagnostics?.sanitizerReport
      ? Math.max(0, 1 - diagnostics.sanitizerReport.validEpochPct / 100)
      : 0);
  const effectiveChestRespBpm =
    chestRespBpm ??
    (diagnostics?.mechRespRate && diagnostics.mechRespRate > 0 ? diagnostics.mechRespRate : undefined);

  // Use real persisted template ONLY on non-simulated sessions; demo uses ephemeral memory ref
  const activeTemplate = effectiveSim ? demoRefTemplate : savedTemplate;
  const isDemoRefActive = effectiveSim && demoRefTemplate !== null;

  // Live DSP / rendering refs (zero heavy React rerenders inside 60 fps canvas loop)
  const trackerRef = useRef(new AdaptiveLoopTracker(30));
  const playheadRef = useRef<LoopPlayheadState>(createLoopPlayheadState());
  const templatePtsRef = useRef<Float32Array | null>(
    activeTemplate ? normalizePolarity(Float32Array.from(activeTemplate.pts)) : null
  );
  const scaleRef = useRef<number>(0);
  const tauStepsRef = useRef<number>(4);
  const hoverPxRef = useRef<{ x: number; y: number } | null>(null);
  const scratchXsRef = useRef<Float32Array>(new Float32Array(256));
  const scratchYsRef = useRef<Float32Array>(new Float32Array(256));
  const trendScratchXsRef = useRef<Float32Array>(new Float32Array(64));
  const trendScratchYsRef = useRef<Float32Array>(new Float32Array(64));

  useEffect(() => {
    const nextPts = activeTemplate
      ? normalizePolarity(Float32Array.from(activeTemplate.pts))
      : null;
    templatePtsRef.current = nextPts;
    const tracker = trackerRef.current;
    if (tracker.beats.length > 0) {
      tracker.rescoreBeats(nextPts, tauStepsRef.current);
      if (!liveRef.current.frozenSnap) {
        setStats(summarizeLoopStats(tracker.beats, tauStepsRef.current));
      }
    }
  }, [activeTemplate]);

  // Evaluate telemetry provenance, warmup, freshness & SQI gate
  const status = useMemo(
    () =>
      evaluateLoopTelemetryStatus({
        sampleCount: streamMeta.sampleCount,
        streamSpanSec: streamMeta.streamSpanSec,
        beatCount: stats.beats,
        cleanBeatCount: stats.cleanBeats,
        hasTemplate: activeTemplate !== null,
        lastArrivalWallMs: trackerRef.current.lastArrivalWallMs,
        wallNowMs: clockTick,
        ecgQuality: trackerRef.current.lastQuality,
        recentOddRate: stats.recentOddRate,
        isSimulating: effectiveSim,
        isConnected: effectiveConnected,
        isPolar,
        pmdEcgActive: effectivePmdEcg,
        diagnosticsSource,
        epochRejected: effectiveEpochRejected,
        artifactRate: effectiveArtifactRate
      }),
    [
      streamMeta.sampleCount,
      streamMeta.streamSpanSec,
      stats.beats,
      stats.cleanBeats,
      stats.recentOddRate,
      activeTemplate,
      clockTick,
      effectiveSim,
      effectiveConnected,
      isPolar,
      effectivePmdEcg,
      diagnosticsSource,
      effectiveEpochRejected,
      effectiveArtifactRate
    ]
  );

  const effectiveTauOption: TauOption = isIntuitive ? 'auto' : tauOption;
  const liveRef = useRef({
    view,
    tauOption: effectiveTauOption,
    phaseColorOn,
    frozenSnap,
    isDarkMode,
    globalLens,
    isHidden,
    isPowered,
    pmdHint: effectivePmdEcg || effectiveSim,
    status
  });
  liveRef.current = {
    view,
    tauOption: effectiveTauOption,
    phaseColorOn,
    frozenSnap,
    isDarkMode,
    globalLens,
    isHidden,
    isPowered,
    pmdHint: effectivePmdEcg || effectiveSim,
    status
  };

  // Clear caches cleanly on source switch (Simulator <-> Polar H10 <-> Standby)
  const sourceSwitchKey = `${effectiveSim ? 'SIM' : effectiveConnected ? (effectivePmdEcg ? 'PMD' : 'HRM') : 'IDLE'}`;
  const prevSourceKeyRef = useRef(sourceSwitchKey);
  const clearLiveCaches = useCallback(
    (fsHint = 130) => {
      const buf = ecgBuffer.current || [];
      const tail = buf.length > 0 ? buf[buf.length - 1] : null;
      trackerRef.current.reset(fsHint, tail);
      playheadRef.current = createLoopPlayheadState();
      scaleRef.current = 0;
      setStats(EMPTY_LOOP_STATS);
      setStreamMeta({ sampleCount: 0, streamSpanSec: 0 });
      setConfirmClear(false);
    },
    [ecgBuffer]
  );

  useEffect(() => {
    if (prevSourceKeyRef.current !== sourceSwitchKey) {
      prevSourceKeyRef.current = sourceSwitchKey;
      clearLiveCaches(effectiveSim || effectivePmdEcg ? 130 : 50);
    }
  }, [sourceSwitchKey, effectiveSim, effectivePmdEcg, clearLiveCaches]);

  // Auto-cancel two-step template clear after 4 s
  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  // Opt-in dipole audio lifecycle & mute hygiene
  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4000);
  }, []);

  useEffect(() => {
    const unsub = loopDipoleAudio.subscribe(active => setAudioOn(active));
    return () => {
      unsub();
      loopDipoleAudio.stop();
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isHidden || !isPowered) {
      loopDipoleAudio.stop();
    }
  }, [isHidden, isPowered]);

  const handleToggleAudio = useCallback(() => {
    if (loopDipoleAudio.isActive()) {
      loopDipoleAudio.stop();
      return;
    }
    const started = loopDipoleAudio.start();
    if (!started) {
      flashAudioNotice(
        isIntuitive
          ? 'Master audio is muted — unmute app audio in the top bar to hear heartbeat loop tones.'
          : 'Master audio muted — unmute global app audio to enable Dipole Beat Ping.'
      );
    }
  }, [flashAudioNotice, isIntuitive]);

  const handleStopAudio = useCallback(() => {
    loopDipoleAudio.stop();
  }, []);

  // Recompute cached beat shapes & summary immediately when user changes tauOption
  useEffect(() => {
    const tracker = trackerRef.current;
    const ref = templatePtsRef.current ?? tracker.rollingReference();
    const steps = resolveLoopTauSteps(effectiveTauOption, ref);
    tauStepsRef.current = steps;
    setTauStepsState(steps);
    tracker.recomputeBeatShapes(steps);
    if (frozenSnap) {
      const nextSummary = summarizeLoopStats(frozenSnap.beats, steps);
      setStats(nextSummary);
    } else if (tracker.beats.length > 0) {
      setStats(summarizeLoopStats(tracker.beats, steps));
    }
  }, [effectiveTauOption, frozenSnap]);

  // 4 Hz cached DSP ingestion, beat extraction & quality tick (strictly paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;

    let tickCount = 0;
    const runTick = () => {
      const now = Date.now();
      const s = liveRef.current;
      const tracker = trackerRef.current;

      if (s.frozenSnap) {
        setClockTick(now);
        return;
      }

      const ingest = tracker.ingestSamples(ecgBuffer.current, now, s.pmdHint);
      if (ingest.cleared) {
        playheadRef.current = createLoopPlayheadState();
        scaleRef.current = 0;
        setStats(EMPTY_LOOP_STATS);
        setStreamMeta({ sampleCount: 0, streamSpanSec: 0 });
        setClockTick(now);
        return;
      }

      if (ingest.hasNewSamples && ingest.newestSampleT > 0) {
        playheadRef.current = recordLoopPacketArrival(
          playheadRef.current,
          ingest.newestSampleT,
          now
        );
      }

      const tpl = templatePtsRef.current;
      const refBefore = tpl ?? tracker.rollingReference();
      const steps = resolveLoopTauSteps(s.tauOption, refBefore);
      const stepsChanged = steps !== tauStepsRef.current;
      tauStepsRef.current = steps;

      const added = tracker.extractNewBeats(tpl, steps, now);
      if (stepsChanged && tracker.beats.length > 0) {
        tracker.recomputeBeatShapes(steps);
      }

      // Refresh local ECG signal quality at ~1 Hz (every 4th tick)
      tickCount++;
      if (tickCount % 4 === 1 || added.length > 0) {
        tracker.refreshQuality();
      }

      // Trigger opt-in dipole audio on newest accepted beat
      if (added.length > 0 && loopDipoleAudio.isActive() && !s.isHidden && s.isPowered) {
        const newest = added[added.length - 1];
        loopDipoleAudio.triggerBeat(newest.corr, newest.odd);
      }

      if (added.length > 0 || stepsChanged) {
        setStats(summarizeLoopStats(tracker.beats, steps));
        setTauStepsState(steps);
        setFs(Math.round(tracker.fs));
      }

      if (tickCount % 2 === 1 || added.length > 0) {
        setStreamMeta({
          sampleCount: tracker.sampleCount,
          streamSpanSec: tracker.streamSpanSec
        });
        setClockTick(now);
      }
    };

    runTick();
    const intervalId = window.setInterval(runTick, 250);
    return () => window.clearInterval(intervalId);
  }, [isHidden, isPowered, ecgBuffer]);

  // Honest source label for provenance badge, subtitle & exports
  const sourceLabel = useMemo(() => {
    if (status.sourceMode === 'SIMULATOR') {
      return isIntuitive ? 'Demo simulator (130 Hz)' : 'Simulator · 130 Hz (Synthetic)';
    }
    if (status.sourceMode === 'POLAR_PMD') {
      return isIntuitive ? 'Polar H10 chest strap' : 'Polar H10 PMD · 130 Hz';
    }
    if (status.sourceMode === 'BLE_HRM') {
      return isIntuitive ? 'BLE strap (pulse only)' : 'BLE HRM (RR Only · No Raw ECG)';
    }
    return isIntuitive ? 'Waiting for a sensor' : 'Standby';
  }, [status.sourceMode, isIntuitive]);

  // Freeze / Resume
  const handleToggleFreeze = useCallback(() => {
    if (frozenSnap) {
      setFrozenSnap(null);
      playheadRef.current = createLoopPlayheadState();
      const tracker = trackerRef.current;
      setStats(summarizeLoopStats(tracker.beats, tauStepsRef.current));
      return;
    }
    const tracker = trackerRef.current;
    const snap = tracker.snapshotSweep();
    const playheadT =
      playheadRef.current.primed && playheadRef.current.playheadT > 0
        ? playheadRef.current.playheadT
        : snap.t.length > 0
          ? snap.t[snap.t.length - 1]
          : 0;
    setFrozenSnap({
      beats: tracker.beats.slice(),
      sweepT: snap.t,
      sweepAna: snap.ana,
      sweepPlayheadT: playheadT,
      fs: snap.fs,
      tauSteps: tauStepsRef.current,
      isSimulating: effectiveSim,
      sourceLabel
    });
  }, [frozenSnap, effectiveSim, sourceLabel]);

  // Template / Demo Reference actions (strict real-hardware-only persistence)
  const canCaptureRef = status.canPersistTemplate || status.canSetDemoRef;

  const handleSetTemplate = useCallback(() => {
    if (!status.canPersistTemplate && !status.canSetDemoRef) return;
    const clean = trackerRef.current.beats.filter(b => !b.odd).slice(-12);
    if (clean.length < LOOP_TEMPLATE_MIN_BEATS) return;
    const med = medianBeat(clean.map(b => b.pts));
    if (!med) return;
    const normalized = normalizePolarity(med);

    if (status.canPersistTemplate) {
      // Real connected Polar H10 PMD hardware, fresh & clean SQI -> persist to localStorage
      setSavedTemplate(saveTemplate(normalized, clean.length));
    } else if (status.canSetDemoRef) {
      // Simulator / Demo -> in-memory session ref ONLY (never writes to localStorage)
      setDemoRefTemplate({
        version: 1,
        createdAt: Date.now(),
        beatCount: clean.length,
        pts: Array.from(normalized)
      });
    }
    setConfirmClear(false);
  }, [status.canPersistTemplate, status.canSetDemoRef]);

  const handleClearTemplate = useCallback(() => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    if (effectiveSim) {
      // Never delete persisted hardware baseline while in Demo mode
      setDemoRefTemplate(null);
    } else {
      clearTemplate();
      setSavedTemplate(null);
    }
    setConfirmClear(false);
  }, [confirmClear, effectiveSim]);

  // ---------------------------------------------------------------------------
  // 60 fps VCG Phase Loop Renderer (shared by live CanvasStage & PNG Export)
  // ---------------------------------------------------------------------------
  const renderPhasePortrait = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      dt: number,
      wallNowMs: number,
      opts?: { exportMode?: boolean }
    ) => {
      const s = liveRef.current;
      const dark = s.isDarkMode;
      const plain = s.globalLens === 'INTUITIVE';
      const pal = makeCanvasPalette(dark);
      const copy = plain ? LENS_COPY.INTUITIVE : LENS_COPY.CLASSICAL;
      const tracker = trackerRef.current;
      const tpl = templatePtsRef.current;
      const tau = tauStepsRef.current;
      const tauMs = tau * GRID_STEP_MS;
      const frozen = s.frozenSnap;

      // Background
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.max(36, Math.min(width, height) * 0.43);

      // Update live 60 fps conveyor playhead in Sweep mode (fast O(delta) sample pull only)
      let sweepTraj = null;
      if (s.view === 'sweep') {
        if (frozen) {
          sweepTraj = extractSweepTrajectory(
            frozen.sweepT,
            frozen.sweepAna,
            frozen.sweepPlayheadT,
            LOOP_SWEEP_WINDOW_MS,
            tauMs,
            5
          );
        } else {
          const ingest = tracker.ingestSamples(ecgBuffer.current, wallNowMs, s.pmdHint);
          if (ingest.cleared) {
            playheadRef.current = createLoopPlayheadState();
            scaleRef.current = 0;
          } else if (ingest.hasNewSamples && ingest.newestSampleT > 0) {
            playheadRef.current = recordLoopPacketArrival(
              playheadRef.current,
              ingest.newestSampleT,
              wallNowMs
            );
          }

          const tArr = tracker.t;
          const anaArr = tracker.ana;
          if (tArr.length >= 16) {
            const isFreshNow =
              tracker.lastArrivalWallMs > 0 && wallNowMs - tracker.lastArrivalWallMs <= LOOP_STALE_MS;
            playheadRef.current = stepLoopPlayhead(
              playheadRef.current,
              tArr[tArr.length - 1],
              tArr[0],
              isFreshNow ? dt : 0,
              false
            );
            sweepTraj = extractSweepTrajectory(
              tArr,
              anaArr,
              playheadRef.current.playheadT,
              LOOP_SWEEP_WINDOW_MS,
              tauMs,
              5
            );
          }
        }
      }

      const beats = frozen ? frozen.beats : tracker.beats;
      const overlay = beats.slice(-LOOP_OVERLAY_BEATS);

      // Compute target extent & frame-rate-independent scale glide (no per-frame pulsing)
      let extent = 0;
      if (s.view === 'sweep' && sweepTraj && sweepTraj.count > 0) {
        extent = sweepTraj.maxAbs;
      } else {
        for (let i = 0; i < overlay.length; i++) {
          const pts = overlay[i].pts;
          for (let k = 0; k < pts.length; k++) {
            const av = Math.abs(pts[k]);
            if (av > extent) extent = av;
          }
        }
      }
      if (tpl) {
        for (let k = 0; k < tpl.length; k++) {
          const av = Math.abs(tpl[k]);
          if (av > extent) extent = av;
        }
      }

      if (extent > 0.02) {
        const targetScale = (radius * 0.9) / extent;
        scaleRef.current =
          scaleRef.current <= 0 || opts?.exportMode
            ? targetScale
            : glide(scaleRef.current, targetScale, 1.35, dt);
      }
      const scale = scaleRef.current;

      // Calibrated polar reticle + axes + identity diagonal V(t) = V(t - tau)
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
      ctx.moveTo(cx + radius, cy);
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx + radius, cy);
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.stroke();

      // Identity diagonal
      ctx.save();
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = pal.diag;
      ctx.beginPath();
      ctx.moveTo(cx - radius * 0.72, cy + radius * 0.72);
      ctx.lineTo(cx + radius * 0.72, cy - radius * 0.72);
      ctx.stroke();
      ctx.restore();

      // Calibrated mV ring marker when scale is established
      if (scale > 1) {
        const ringMv = niceRingMv(radius, scale);
        const rCal = ringMv * scale;
        if (rCal > 18 && rCal <= radius * 1.02) {
          ctx.save();
          ctx.strokeStyle = pal.gridStrong;
          ctx.setLineDash([1.5, 3]);
          ctx.beginPath();
          ctx.arc(cx, cy, rCal, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = pal.dim;
          ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'left';
          const lbl = `${ringMv >= 1 ? ringMv.toFixed(1) : ringMv.toFixed(2)} mV`;
          const lx = cx + rCal * 0.71 + 3;
          const ly = cy + rCal * 0.71 + 3;
          if (lx + 38 < width && ly < height - 8) {
            ctx.fillText(lbl, lx, ly);
          }
          ctx.restore();
        }
      }

      const hasData =
        s.view === 'sweep'
          ? Boolean(sweepTraj && sweepTraj.count >= 6)
          : overlay.length > 0;

      if (!hasData || scale <= 0) {
        ctx.fillStyle = pal.dim;
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        const emptyText =
          s.status.sourceMode === 'BLE_HRM'
            ? copy.bleHrmMsg
            : s.view === 'beat'
              ? copy.waitingBeatMsg
              : copy.waitingSweepMsg;
        // Wrap long empty message cleanly on narrow viewports
        if (ctx.measureText(emptyText).width > width - 28) {
          const words = emptyText.split(' ');
          const mid = Math.ceil(words.length / 2);
          ctx.fillText(words.slice(0, mid).join(' '), cx, cy - 8);
          ctx.fillText(words.slice(mid).join(' '), cx, cy + 8);
        } else {
          ctx.fillText(emptyText, cx, cy - 6);
        }
        ctx.textAlign = 'left';
        return;
      }

      // Reusable screen-coord helper for beat loops
      const projectBeat = (pts: Float32Array) => {
        const len = pts.length - tau;
        if (scratchXsRef.current.length < len) {
          scratchXsRef.current = new Float32Array(len);
          scratchYsRef.current = new Float32Array(len);
        }
        const xs = scratchXsRef.current;
        const ys = scratchYsRef.current;
        for (let k = tau; k < pts.length; k++) {
          const idx = k - tau;
          xs[idx] = cx + pts[k] * scale;
          ys[idx] = cy - pts[k - tau] * scale;
        }
        return { xs, ys, len };
      };

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 1. Saved Template / Demo Ref overlay (amber dashed smooth spline)
      if (tpl) {
        const { xs, ys, len } = projectBeat(tpl);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = pal.tpl;
        ctx.lineWidth = 1.6;
        traceCatmullRom2D(ctx, xs, ys, 0, len - 1);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Principal QRS Dipole Axis guide line (subtle indicator for newest clean beat)
      if (s.view === 'beat' && overlay.length > 0) {
        const newest = overlay[overlay.length - 1];
        if (!newest.odd && Number.isFinite(newest.axisAngleDeg)) {
          const rad = (newest.axisAngleDeg * Math.PI) / 180;
          const axLen = radius * 0.88;
          ctx.save();
          ctx.strokeStyle = pal.axisLine;
          ctx.setLineDash([2, 5]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx - Math.cos(rad) * axLen, cy + Math.sin(rad) * axLen);
          ctx.lineTo(cx + Math.cos(rad) * axLen, cy - Math.sin(rad) * axLen);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 3. Draw primary orbits (Beat-Locked or 60 fps Live Sweep)
      if (s.view === 'beat') {
        for (let idx = 0; idx < overlay.length; idx++) {
          const b = overlay[idx];
          const isNewest = idx === overlay.length - 1;
          const ageNorm = (idx + 1) / overlay.length; // 1 = newest
          const { xs, ys, len } = projectBeat(b.pts);

          if (!isNewest || b.odd || !s.phaseColorOn) {
            const alpha = isNewest ? 0.96 : 0.14 + ageNorm * 0.34;
            const rgb = b.odd ? pal.oddRgb : pal.qrsRgb;
            ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(2)})`;
            ctx.lineWidth = isNewest ? 2.15 : 1.1;
            traceCatmullRom2D(ctx, xs, ys, 0, len - 1);
            ctx.stroke();
          } else {
            // Newest clean beat with subtle arrival bloom + P/QRS/T segment coloring
            const sinceArriveMs = frozen ? 9999 : Math.max(0, wallNowMs - b.arrivedWallMs);
            const bloom = sinceArriveMs < 420 ? Math.exp(-sinceArriveMs / 180) : 0;

            const qrsStart = clamp(LOOP_QRS_START_INDEX - tau, 0, len - 2);
            const qrsEnd = clamp(LOOP_QRS_END_INDEX - tau, qrsStart + 1, len - 1);
            const tStart = clamp(LOOP_T_START_INDEX - tau, qrsEnd, len - 2);

            // PR baseline & ST link
            ctx.strokeStyle = pal.prBase;
            ctx.lineWidth = 1.45;
            if (qrsStart > 0) {
              traceCatmullRom2D(ctx, xs, ys, 0, qrsStart);
              ctx.stroke();
            }
            if (tStart > qrsEnd) {
              traceCatmullRom2D(ctx, xs, ys, qrsEnd, tStart);
              ctx.stroke();
            }

            // Inner T-wave repolarization loop
            if (len - 1 > tStart) {
              ctx.strokeStyle = pal.tWave;
              ctx.lineWidth = 1.9;
              traceCatmullRom2D(ctx, xs, ys, tStart, len - 1);
              ctx.stroke();
            }

            // Outer QRS depolarization orbit with soft phosphor bloom
            if (dark) {
              ctx.save();
              ctx.strokeStyle = `rgba(${pal.qrsRgb}, ${(0.24 + 0.24 * bloom).toFixed(2)})`;
              ctx.lineWidth = 5.0 + 2.5 * bloom;
              traceCatmullRom2D(ctx, xs, ys, qrsStart, qrsEnd);
              ctx.stroke();
              ctx.restore();
            }
            ctx.strokeStyle = pal.qrs;
            ctx.lineWidth = 2.25 + 0.4 * bloom;
            traceCatmullRom2D(ctx, xs, ys, qrsStart, qrsEnd);
            ctx.stroke();

            // Orbit direction arrowhead at the R-peak apex
            const rIdx = clamp(R_INDEX - tau, 1, len - 2);
            const dx = xs[rIdx + 1] - xs[rIdx - 1];
            const dy = ys[rIdx + 1] - ys[rIdx - 1];
            const mag = Math.hypot(dx, dy);
            if (mag > 1.5) {
              const ux = dx / mag;
              const uy = dy / mag;
              const px = xs[rIdx];
              const py = ys[rIdx];
              const sz = 4.6;
              ctx.fillStyle = pal.qrs;
              ctx.beginPath();
              ctx.moveTo(px + ux * sz, py + uy * sz);
              ctx.lineTo(px - ux * sz * 0.7 - uy * sz * 0.65, py - uy * sz * 0.7 + ux * sz * 0.65);
              ctx.lineTo(px - ux * sz * 0.7 + uy * sz * 0.65, py - uy * sz * 0.7 - ux * sz * 0.65);
              ctx.closePath();
              ctx.fill();
            }
          }
        }
      } else if (sweepTraj && sweepTraj.count >= 4) {
        const n = sweepTraj.count;
        if (scratchXsRef.current.length < n) {
          scratchXsRef.current = new Float32Array(n);
          scratchYsRef.current = new Float32Array(n);
        }
        const xs = scratchXsRef.current;
        const ys = scratchYsRef.current;
        for (let k = 0; k < n; k++) {
          xs[k] = cx + sweepTraj.xs[k] * scale;
          ys[k] = cy - sweepTraj.ys[k] * scale;
        }

        const bands = 6;
        const span = (n - 1) / bands;
        for (let bnd = 0; bnd < bands; bnd++) {
          const a = Math.floor(bnd * span);
          const b = Math.min(n - 1, Math.floor((bnd + 1) * span) + 1);
          if (b <= a) continue;
          const age = (bnd + 1) / bands;
          if (dark && bnd === bands - 1) {
            ctx.strokeStyle = `rgba(${pal.qrsRgb}, 0.25)`;
            ctx.lineWidth = 4.8;
            traceCatmullRom2D(ctx, xs, ys, a, b);
            ctx.stroke();
          }
          ctx.strokeStyle = `rgba(${pal.qrsRgb}, ${(0.14 + age * 0.82).toFixed(2)})`;
          ctx.lineWidth = 1.05 + age * 1.25;
          traceCatmullRom2D(ctx, xs, ys, a, b);
          ctx.stroke();
        }

        // Luminous leading 60 fps comet head
        const hx = xs[n - 1];
        const hy = ys[n - 1];
        const halo = ctx.createRadialGradient(hx, hy, 0.5, hx, hy, 9);
        halo.addColorStop(0, pal.comet);
        halo.addColorStop(0.55, dark ? 'rgba(251, 191, 36, 0.28)' : 'rgba(180, 83, 9, 0.22)');
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(hx, hy, 9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pal.comet;
        ctx.beginPath();
        ctx.arc(hx, hy, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.cometCore;
        ctx.beginPath();
        ctx.arc(hx, hy, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Axis labels (edge-safe)
      ctx.fillStyle = pal.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(copy.axisXLabel, width - 10, cy - 6);
      ctx.textAlign = 'left';
      ctx.fillText(copy.axisYLabel, clamp(cx + 6, 8, width - 115), 14);

      // 5. Compact corner legend (bottom-left, non-overlapping)
      if (width >= 260) {
        ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
        let lx = 10;
        const ly = height - 9;
        const drawDotItem = (color: string, text: string) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(lx + 3, ly - 3, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = pal.text;
          ctx.fillText(text, lx + 9, ly);
          lx += ctx.measureText(text).width + 18;
        };
        if (s.view === 'beat' && s.phaseColorOn) {
          drawDotItem(pal.qrs, 'QRS');
          drawDotItem(pal.tWave, 'T');
          drawDotItem(pal.odd, plain ? 'Odd' : 'Outlier');
        } else {
          drawDotItem(pal.qrs, plain ? 'Live' : 'Orbit');
          if (s.view === 'beat') drawDotItem(pal.odd, plain ? 'Odd' : 'Outlier');
        }
        if (tpl && lx + 56 < width) {
          drawDotItem(pal.comet, plain ? 'Normal' : 'Template');
        }
      }

      // 6. Optional Status Pill (top-left, never overlaps Y-axis label)
      let statusPill: { label: string; color: string } | null = null;
      if (frozen) {
        statusPill = { label: 'FROZEN', color: pal.comet };
      } else if (s.status.isStale) {
        statusPill = { label: 'STALE', color: pal.comet };
      } else if (s.status.sqiGated) {
        statusPill = { label: 'SQI GATE', color: pal.odd };
      } else if (s.status.isWarmingUp) {
        statusPill = { label: `WARMUP ${s.status.warmupPct}%`, color: pal.tWave };
      }
      if (statusPill && !opts?.exportMode) {
        ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(statusPill.label).width + 12;
        ctx.fillStyle = pal.pillBg;
        ctx.strokeStyle = pal.pillBorder;
        ctx.lineWidth = 1;
        ctx.fillRect(8, 8, tw, 17);
        ctx.strokeRect(8, 8, tw, 17);
        ctx.fillStyle = statusPill.color;
        ctx.fillText(statusPill.label, 14, 19.5);
      }

      // 7. Interactive Hover Coordinate Probe (exact mV coordinates in phase space)
      const hover = hoverPxRef.current;
      if (hover && !opts?.exportMode && scale > 1) {
        const vx = (hover.x - cx) / scale;
        const vy = (cy - hover.y) / scale;
        const mag = Math.hypot(vx, vy);
        ctx.save();
        ctx.strokeStyle = pal.gridStrong;
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hover.x, 0);
        ctx.lineTo(hover.x, height);
        ctx.moveTo(0, hover.y);
        ctx.lineTo(width, hover.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const txt = `V(t) ${vx >= 0 ? '+' : ''}${vx.toFixed(2)} · V(t-${tauMs}) ${vy >= 0 ? '+' : ''}${vy.toFixed(2)} mV · |P| ${mag.toFixed(2)}`;
        const tw = ctx.measureText(txt).width + 12;
        const bx = clamp(hover.x + 10, 8, width - tw - 8);
        const by = clamp(hover.y - 24, 8, height - 26);
        ctx.fillStyle = pal.pillBg;
        ctx.strokeStyle = pal.pillBorder;
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeRect(bx, by, tw, 18);
        ctx.fillStyle = pal.textStrong;
        ctx.fillText(txt, bx + 6, by + 12.5);
        ctx.restore();
      }
    },
    [ecgBuffer]
  );

  const handleDrawLoop = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      renderPhasePortrait(ctx, width, height, dt, Date.now());
    },
    [renderPhasePortrait]
  );

  // ---------------------------------------------------------------------------
  // Lab Inspector Trend Spline Renderer (uses superfluidSpectrum traceMonotoneSpline)
  // ---------------------------------------------------------------------------
  const handleDrawTrend = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const dark = liveRef.current.isDarkMode;
      const pal = makeCanvasPalette(dark);
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, width, height);

      const trend = stats.trend;
      const padL = 34;
      const padR = 12;
      const padT = 18;
      const padB = 18;
      const plotW = Math.max(20, width - padL - padR);
      const plotH = Math.max(20, height - padT - padB);

      // Reference 80% outlier threshold line
      const y80 = padT + (1 - (80 - 50) / 50) * plotH;
      ctx.strokeStyle = pal.grid;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y80);
      ctx.lineTo(padL + plotW, y80);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.dim;
      ctx.textAlign = 'right';
      ctx.fillText('100%', padL - 4, padT + 4);
      ctx.fillText('80%', padL - 4, y80 + 3);
      ctx.fillText('50%', padL - 4, padT + plotH + 3);
      ctx.textAlign = 'left';

      const compared = trend.filter(p => p.corrPct !== null);
      if (compared.length < 2) {
        ctx.fillStyle = pal.dim;
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          isIntuitive ? 'Collecting beats for loop trend...' : 'Buffering >= 2 compared beats for trend...',
          width / 2,
          padT + plotH / 2 + 4
        );
        ctx.textAlign = 'left';
        return;
      }

      const n = compared.length;
      if (trendScratchXsRef.current.length < n) {
        trendScratchXsRef.current = new Float32Array(n);
        trendScratchYsRef.current = new Float32Array(n);
      }
      const xs = trendScratchXsRef.current;
      const ys = trendScratchYsRef.current;

      // Secondary QRS Area spline (normalized to local max)
      let maxArea = 0.05;
      for (let i = 0; i < n; i++) {
        if (compared[i].area > maxArea) maxArea = compared[i].area;
      }
      for (let i = 0; i < n; i++) {
        xs[i] = padL + (i / Math.max(1, n - 1)) * plotW;
        ys[i] = padT + plotH - clamp(compared[i].area / (maxArea * 1.15), 0, 1) * plotH;
      }
      ctx.strokeStyle = pal.areaLine;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Primary Morphology Consistency (%) monotone spline
      for (let i = 0; i < n; i++) {
        const c = clamp(compared[i].corrPct ?? 50, 50, 100);
        ys[i] = padT + (1 - (c - 50) / 50) * plotH;
      }

      const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      fillGrad.addColorStop(0, pal.corrFillTop);
      fillGrad.addColorStop(1, pal.corrFillBot);
      ctx.fillStyle = fillGrad;
      ctx.beginPath();
      ctx.moveTo(xs[0], padT + plotH);
      traceMonotoneSpline(ctx, xs, ys, n, true);
      ctx.lineTo(xs[n - 1], padT + plotH);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = pal.qrs;
      ctx.lineWidth = 1.85;
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.stroke();

      // Highlight outlier beats directly on the trend curve
      for (let i = 0; i < n; i++) {
        if (!compared[i].odd) continue;
        ctx.fillStyle = pal.odd;
        ctx.beginPath();
        ctx.arc(xs[i], ys[i], 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Legend header
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.qrs;
      ctx.fillText(isIntuitive ? 'Beat Match %' : 'Morphology rho %', padL, 11);
      ctx.fillStyle = pal.areaLine;
      ctx.textAlign = 'right';
      ctx.fillText(
        `QRS Area (max ${maxArea.toFixed(2)} mV²) · ${n} beats`,
        width - padR,
        11
      );
      ctx.textAlign = 'left';
    },
    [stats.trend, isIntuitive]
  );

  // ---------------------------------------------------------------------------
  // Provenance-Stamped Exports (PNG Portrait + CSV Beat Metrics)
  // ---------------------------------------------------------------------------
  const exportBeats = frozenSnap ? frozenSnap.beats : trackerRef.current.beats;
  const hasExportData = exportBeats.length > 0;

  const handleExportPng = useCallback(() => {
    if (!hasExportData) return;
    const W = 900;
    const headerH = 64;
    const stageH = 660;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = headerH + stageH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const exportSim = frozenSnap ? frozenSnap.isSimulating : effectiveSim;
    const exportSrc = frozenSnap ? frozenSnap.sourceLabel : sourceLabel;
    const tauMs = tauStepsState * GRID_STEP_MS;

    ctx.fillStyle = isDarkMode ? '#05080f' : '#ffffff';
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = isDarkMode ? '#e2e8f0' : '#0f172a';
    ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      exportSim
        ? 'Cardiac Phase Loop VCG Proxy [SIMULATED — NOT LIVE HARDWARE]'
        : 'Cardiac Phase Loop VCG Proxy [LIVE POLAR H10 PMD]',
      16,
      25
    );
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
    ctx.fillText(
      `${new Date().toLocaleString()} | ${exportSrc} | tau ${tauMs} ms | Match ${stats.consistency !== null ? `${Math.round(stats.consistency)}%` : '--'} | Area ${stats.area !== null ? stats.area.toFixed(3) : '--'} mV² | Openness ${stats.openness !== null ? `${Math.round(stats.openness)}%` : '--'}`,
      16,
      47
    );

    ctx.save();
    ctx.translate(0, headerH);
    renderPhasePortrait(ctx, W, stageH, 0.016, Date.now(), { exportMode: true });
    ctx.restore();

    canvas.toBlob(blob => {
      if (blob) {
        const tag = exportSim ? 'vcg-loop-sim' : 'vcg-loop';
        downloadBlob(blob, `${tag}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
      }
    }, 'image/png');
  }, [hasExportData, frozenSnap, effectiveSim, sourceLabel, tauStepsState, isDarkMode, stats, renderPhasePortrait]);

  const handleExportCsv = useCallback(() => {
    const beats = frozenSnap ? frozenSnap.beats : trackerRef.current.beats;
    if (!beats.length) return;
    const exportSim = frozenSnap ? frozenSnap.isSimulating : effectiveSim;
    const exportSrc = frozenSnap ? frozenSnap.sourceLabel : sourceLabel;
    const csv = buildLoopCsvExport(beats, tauStepsState, {
      sourceLabel: exportSrc,
      isSimulating: exportSim,
      fs: frozenSnap ? frozenSnap.fs : trackerRef.current.fs,
      tauMs: tauStepsState * GRID_STEP_MS
    });
    if (!csv) return;
    const tag = exportSim ? 'vcg-loop-sim' : 'vcg-loop';
    downloadBlob(
      new Blob([csv], { type: 'text/csv' }),
      `${tag}-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`
    );
  }, [frozenSnap, effectiveSim, sourceLabel, tauStepsState]);

  // ---------------------------------------------------------------------------
  // Derived Tri-Lens Display & Provenance
  // ---------------------------------------------------------------------------
  const tauMs = tauStepsState * GRID_STEP_MS;
  const showLiveMetrics = isFrozen ? stats.beats > 0 : status.isFresh && stats.beats > 0;
  const cons = showLiveMetrics ? stats.consistency : null;
  const headerValue =
    status.isWarmingUp && !isFrozen
      ? `${status.warmupPct}`
      : cons === null
        ? '--'
        : isIntuitive
          ? `${Math.round(cons)}`
          : (cons / 100).toFixed(2);
  const headerUnit =
    status.isWarmingUp && !isFrozen
      ? '% cal'
      : cons === null
        ? ''
        : isIntuitive
          ? '%'
          : '';

  const qBadge = QUALITY_BADGE[isFrozen ? 'GOOD' : status.effectiveQuality];
  const qBadgeColor = isDarkMode ? qBadge.dark : qBadge.light;

  const primaryProvenance: MetricProvenance = isFrozen
    ? frozenSnap.isSimulating
      ? 'MODEL'
      : status.primaryProvenance
    : status.primaryProvenance;
  const proxyProvenance: MetricProvenance = status.proxyProvenance; // Always 'MODEL' (single-lead VCG proxy)

  const tplAge = activeTemplate ? new Date(activeTemplate.createdAt).toLocaleDateString() : null;

  const accentTeal = isDarkMode ? '#2dd4bf' : '#0f766e';
  const accentAmber = isDarkMode ? '#fbbf24' : '#b45309';
  const accentRose = isDarkMode ? '#fb7185' : '#e11d48';
  const accentSky = isDarkMode ? '#38bdf8' : '#0369a1';

  // Dual-lens Coaching Cue
  let coachingPrefix = isIntuitive ? 'Beat Loop' : 'Phase Loop';
  let coachingColor = accentTeal;
  let coachingCue: string;

  if (status.sourceMode === 'BLE_HRM' && !isFrozen) {
    coachingPrefix = isIntuitive ? 'Pulse Only' : 'PMD ECG Required';
    coachingColor = accentAmber;
    coachingCue = L.bleHrmMsg;
  } else if (status.isStale && !isFrozen) {
    coachingPrefix = isIntuitive ? 'Signal Paused' : 'Stream Stale';
    coachingColor = accentAmber;
    coachingCue = L.staleBanner;
  } else if (status.sqiGated && !isFrozen) {
    coachingPrefix = isIntuitive ? 'Signal Noise' : 'SQI Gate Active';
    coachingColor = accentRose;
    coachingCue = L.sqiBanner;
  } else if (stats.beats === 0 || (status.isWarmingUp && !isFrozen)) {
    coachingPrefix = isIntuitive ? 'Warming Up' : 'Acquiring Beats';
    coachingColor = accentSky;
    coachingCue = isIntuitive
      ? 'Sit still for a few seconds. Loops stack cleanly once the first few heartbeats arrive.'
      : 'Waiting for initial R-peaks (-250..+450 ms beat segmentation) before scoring rolling template correlation.';
  } else if (cons !== null && cons < 85) {
    coachingPrefix = isIntuitive ? 'Loops Scattered' : 'Low Morphology Match';
    coachingColor = accentRose;
    coachingCue = isIntuitive
      ? 'Your loops are not lining up. Check strap contact, moisten the electrodes, and stay still.'
      : `Mean template correlation ${(cons / 100).toFixed(2)} over the last ${LOOP_OVERLAY_BEATS} beats. Likely motion artifact, electrode noise, or ectopy (rose loops).`;
  } else if (!activeTemplate) {
    coachingPrefix = isIntuitive ? 'Steady Loops' : 'Ready for Template';
    coachingCue = isIntuitive
      ? effectiveSim
        ? 'Demo loops look steady. Pin a demo reference shape to test overlap comparison, or connect Polar H10 to save your own normal.'
        : 'Beats look consistent. Tap "Save my normal" at rest so future loops compare against your personal baseline.'
      : effectiveSim
        ? 'Rolling median reference active on synthetic ECG. Set an in-memory Demo Ref to test comparison (localStorage stays untouched).'
        : `Rolling median reference in use. Save a median template from ${LOOP_TEMPLATE_MIN_BEATS}+ clean Polar H10 beats to score drift against a fixed baseline.`;
  } else {
    coachingPrefix = isIntuitive
      ? isDemoRefActive
        ? 'Demo Comparison'
        : 'Matching Your Normal'
      : isDemoRefActive
        ? 'Demo Ref Active'
        : 'Template Comparison';
    coachingColor = accentAmber;
    coachingCue = isIntuitive
      ? 'Teal loops landing on the amber outline mean each beat fires the same way as your reference shape.'
      : 'Amber dashed = median reference template. Outlier beats (rho < 0.80 or amplitude outside 0.6-1.6x) are drawn in rose.';
  }

  const headingCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const subtleCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const panelCls = isDarkMode
    ? 'border-slate-800/90 bg-slate-950/60'
    : 'border-slate-200 bg-slate-50/80';
  const cardCls = isDarkMode
    ? 'border-slate-800 bg-[#0c1119]'
    : 'border-slate-200 bg-white';

  const baselliActive = Boolean(
    diagnostics?.baselliClosedLoop?.ready && diagnostics?.hemo?.cameraState === 'MEASURING'
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Heart Loop' : L.title}
      subtitle={isIntuitive ? 'Each heartbeat folded into a live shape.' : `${L.subtitlePrefix} · tau ${tauMs} ms · ${fs} Hz`}
      icon={<Activity className={`w-4 h-4 ${isDarkMode ? 'text-teal-400' : 'text-teal-700'}`} />}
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
      journeyValue={status.isWarmingUp || isFrozen ? null : cons}
      headerContent={
        <div className="flex items-center gap-2">
          {effectiveSim && (
            <span
              className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono uppercase tracking-wider border ${
                isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/40 text-amber-300'
                  : 'border-amber-400 bg-amber-50 text-amber-800'
              }`}
            >
              Demo
            </span>
          )}
          <span
            className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono"
            style={{ color: readableInk(qBadgeColor) }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: qBadgeColor }} />
            {qBadge.label}
          </span>
          <HeaderStatusReadout
            label={L.headerMetricLabel}
            value={headerValue}
            unit={headerUnit}
            accentColor={status.isWarmingUp && !isFrozen ? accentSky : accentTeal}
          />
        </div>
      }
      audioOverride={{
        active: audioOn,
        onToggle: handleToggleAudio,
        onStop: handleStopAudio,
        onPreempt: handleStopAudio,
        reportInRail: audioOn,
        buttonLabel: audioOn
          ? isIntuitive
            ? 'Mute Tone'
            : 'Mute Ping'
          : isIntuitive
            ? 'Loop Tone'
            : 'Dipole Ping',
        profileLabel: isIntuitive ? 'Heartbeat Loop Tone' : 'Dipole Beat Ping (432-528 Hz)',
        tuningSummary: isIntuitive
          ? 'Clear tone on steady beats, low tap on odd beats'
          : 'Pitch tracks morphology rho; low pulse flags outlier beats'
      }}
      coachingPrefix={isIntuitive ? undefined : coachingPrefix}
      coachingAccentColor={coachingColor}
      coachingCue={isIntuitive ? undefined : coachingCue}
      howToUse={
        isIntuitive
          ? undefined
          : {
              summary:
                'Single-lead Takens delay-embedding phase portrait V(t) x V(t - tau) at 60 fps with QRS/T segment coloring, SQI-protected median templates, and beat-to-beat morphology trend.',
              target: 'Morphology rho >= 0.90 · Clean overlapping teal QRS orbits',
              steps: [
                'Verify Polar H10 PMD 130 Hz ECG (or Demo Simulator) is active and wait for the initial 3-beat warmup to finish.',
                'Use Beat-locked mode to overlay the last 8 beats, or switch to Live sweep for a smooth 60 fps phase trajectory.',
                'At rest with clean Polar H10 ECG, click Save Template to store a personal median baseline on this device (Demo mode keeps references in memory only).'
              ],
              tips: [
                'A single chest lead builds a 2D VCG proxy rather than a clinical 3-lead Frank vectorcardiogram.',
                'Open Lab Inspector for Beat-to-Beat Morphology Trend, principal dipole axis rotation, PNG/CSV export, and Baselli closed-loop telemetry.'
              ],
              sensorNote: 'Polar H10 PMD (130 Hz raw ECG) or 130 Hz Demo Simulator'
            }
      }
    >
      {isIntuitive ? (
        <LoopIntuitiveBento
          sourceMode={status.sourceMode}
          isFresh={status.isFresh}
          isWarmingUp={status.isWarmingUp}
          warmupPct={status.warmupPct}
          sqiGated={status.sqiGated}
          isStale={status.isStale}
          isFrozen={isFrozen}
          consistency={cons}
          openness={showLiveMetrics ? stats.openness : null}
          beats={showLiveMetrics ? stats.beats : 0}
          oddCount={showLiveMetrics ? stats.oddCount : 0}
          view={view}
          phaseColorOn={phaseColorOn}
          hasSavedTemplate={Boolean(activeTemplate)}
          isDemoRefActive={isDemoRefActive}
          canCaptureRef={canCaptureRef}
          confirmClear={confirmClear}
          audioOn={audioOn}
          audioNotice={audioNotice}
          onChangeView={setView}
          onTogglePhaseColor={() => setPhaseColorOn(v => !v)}
          onSetTemplate={handleSetTemplate}
          onClearTemplate={handleClearTemplate}
          onToggleFreeze={handleToggleFreeze}
          onToggleAudio={handleToggleAudio}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onDrawLoop={handleDrawLoop}
          onOpenPulse={onOpenPulse}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <LoopEmpiricalBento>
          <div className="flex flex-col gap-3.5 min-w-0">
        {/* Global Mute / Audio Notice */}
        {audioNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="font-mono text-[10px] underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* SQI Gate / Stale Feed / BLE HRM Notice Banner */}
        {(status.sqiGated || status.isStale || status.sourceMode === 'BLE_HRM') && !isFrozen && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              status.sqiGateKind === 'ECG_POOR' || status.sqiGateKind === 'HIGH_OUTLIER_BURDEN'
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-950/30 text-rose-200'
                  : 'border-rose-400 bg-rose-50 text-rose-900'
                : isDarkMode
                  ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                  : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="font-medium leading-snug break-words">
                {status.sourceMode === 'BLE_HRM'
                  ? L.bleHrmMsg
                  : status.isStale
                    ? L.staleBanner
                    : L.sqiBanner}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {status.sourceMode === 'BLE_HRM'
                ? 'RR Only'
                : status.isStale
                  ? 'Feed stalled'
                  : status.sqiGateKind === 'HIGH_ARTIFACT' || status.sqiGateKind === 'EPOCH_REJECTED'
                    ? status.artifactPct > 0
                      ? `${status.artifactPct}% artifacts`
                      : 'Epoch rejected'
                    : status.sqiGateKind === 'HIGH_OUTLIER_BURDEN'
                      ? `${Math.round(stats.recentOddRate * 100)}% outliers`
                      : 'SQI gated'}
            </span>
          </div>
        )}

        {/* Primary Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl
                ariaLabel="Cardiac Loop panel mode"
                value={panelMode}
                onChange={setPanelMode}
                accent="emerald"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'FOCUS' as PanelMode, label: isIntuitive ? 'Focus View' : 'Focus' },
                  { value: 'LAB' as PanelMode, label: isIntuitive ? 'Full Science' : 'Lab Inspector' }
                ]}
              />
              <ActionSegmentedControl
                ariaLabel="Loop view"
                value={view}
                onChange={setView}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'beat' as LoopViewMode, label: L.beatModeLabel },
                  { value: 'sweep' as LoopViewMode, label: L.sweepModeLabel }
                ]}
              />
              <ActionSegmentedControl
                ariaLabel="Embedding delay tau"
                value={tauOption}
                onChange={setTauOption}
                accent="emerald"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'auto' as TauOption, label: L.tauAutoLabel },
                  { value: 10 as TauOption, label: '10' },
                  { value: 20 as TauOption, label: '20' },
                  { value: 40 as TauOption, label: '40 ms' }
                ]}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={audioOn}
                onClick={handleToggleAudio}
                icon={audioOn ? <Volume2 size={11} /> : <VolumeX size={11} />}
                label={audioOn ? (isIntuitive ? 'Tone On' : 'Ping On') : 'Muted'}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={
                  audioOn
                    ? 'Silence dipole beat ping'
                    : 'Play a soft morphology-tuned ping on each beat (off by default)'
                }
              />
              {activeTemplate ? (
                <ActionToggleButton
                  active={confirmClear}
                  onClick={handleClearTemplate}
                  icon={confirmClear ? <Check size={11} /> : <Trash2 size={11} />}
                  label={confirmClear ? L.confirmClearLabel : L.clearLabel}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Tap again within 4 seconds to delete this reference shape'
                      : 'Two-step: click again within 4 s to clear the active reference template'
                  }
                />
              ) : null}
              {confirmClear ? (
                <ActionToggleButton
                  onClick={() => setConfirmClear(false)}
                  icon={<X size={11} />}
                  label="Keep"
                  isDarkMode={isDarkMode}
                />
              ) : (
                <ActionToggleButton
                  active={Boolean(activeTemplate)}
                  onClick={handleSetTemplate}
                  disabled={!canCaptureRef}
                  icon={<Bookmark size={11} />}
                  label={
                    effectiveSim
                      ? activeTemplate
                        ? L.demoUpdateLabel
                        : L.demoSaveLabel
                      : activeTemplate
                        ? L.updateLabel
                        : L.saveLabel
                  }
                  accent="amber"
                  isDarkMode={isDarkMode}
                  title={
                    effectiveSim
                      ? 'Pins an in-memory session reference for Demo exploration (never overwrites your saved Polar H10 baseline)'
                      : status.sqiGated
                        ? 'Disabled while SQI gate is active'
                        : !status.isPolarPmd
                          ? 'Requires live Polar H10 130 Hz PMD ECG to persist a personal baseline'
                          : `Saves median of ${LOOP_TEMPLATE_MIN_BEATS}-12 clean Polar H10 beats on this device`
                  }
                />
              )}
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : L.freezeLabel}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Primary 60 fps VCG Phase Portrait Stage */}
        <div className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${panelCls}`}>
          {/* Stage Header: Provenance Badge & Phase-Color Control */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className={`text-[11px] font-semibold leading-snug ${headingCls}`}>
                {view === 'beat'
                  ? isIntuitive
                    ? `Last ${LOOP_OVERLAY_BEATS} Heartbeats Stacked`
                    : `Beat-Locked VCG Proxy Overlay (last ${LOOP_OVERLAY_BEATS} · 60 fps)`
                  : isIntuitive
                    ? 'Live Phase Loop Trace (60 fps)'
                    : 'Live Conveyor Phase Sweep V(t) x V(t - tau) · 60 fps'}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                  status.sourceMode === 'SIMULATOR'
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/35 text-amber-300'
                      : 'border-amber-400 bg-amber-50 text-amber-800'
                    : status.sourceMode === 'POLAR_PMD'
                      ? isDarkMode
                        ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                        : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-900 text-slate-400'
                        : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {sourceLabel}
              </span>
              {isDemoRefActive && (
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                    isDarkMode
                      ? 'border-amber-500/35 bg-amber-950/25 text-amber-300'
                      : 'border-amber-300 bg-amber-50 text-amber-800'
                  }`}
                >
                  Demo Ref (unsaved)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {view === 'beat' && (
                <ActionToggleButton
                  active={phaseColorOn}
                  onClick={() => setPhaseColorOn(v => !v)}
                  label={isIntuitive ? 'QRS / T Color' : 'QRS/T Split'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title="Color-code QRS depolarization (teal) and T-wave repolarization (blue) on the newest beat"
                />
              )}
            </div>
          </div>

          {/* Explicit Warmup Progress Strip */}
          {status.isWarmingUp && !isFrozen && (
            <div className="flex flex-col gap-1 px-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className={`font-medium ${headingCls}`}>{L.warmupLabel}</span>
                <span className={`font-mono tabular-nums text-[10px] ${subtleCls}`}>
                  {Math.min(LOOP_WARMUP_MIN_BEATS, stats.beats)} / {LOOP_WARMUP_MIN_BEATS} beats · {status.warmupPct}%
                </span>
              </div>
              <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full bg-sky-500 transition-all duration-500"
                  style={{ width: `${Math.max(8, status.warmupPct)}%` }}
                />
              </div>
            </div>
          )}

          {/* 60 fps VCG Canvas */}
          <div
            className={`w-full h-72 sm:h-80 rounded-lg border overflow-hidden cursor-crosshair ${
              isFrozen
                ? 'border-amber-500/60'
                : isDarkMode
                  ? 'border-slate-800/90'
                  : 'border-slate-200'
            }`}
            onPointerMove={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              hoverPxRef.current = {
                x: e.clientX - rect.left,
                y: e.clientY - rect.top
              };
              if (isFrozen) setFrozenHoverTick(t => t + 1);
            }}
            onPointerLeave={() => {
              hoverPxRef.current = null;
              if (isFrozen) setFrozenHoverTick(t => t + 1);
            }}
          >
            <CanvasStage
              mode={isFrozen ? 'ondemand' : 'continuous'}
              redrawKey={`${isFrozen}-${view}-${tauStepsState}-${phaseColorOn}-${isDarkMode}-${globalLens}-${activeTemplate?.createdAt ?? 0}-${focusedModuleId}-${frozenHoverTick}`}
              maxFps={60}
              onDraw={handleDrawLoop}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="ECG delay-embedding phase loop showing V(t) versus V(t minus tau)"
            />
          </div>
        </div>

        {/* 4 Core Provenance-Tagged Telemetry Readouts (Zero Truncation) */}
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={L.matchLabel}
            value={
              cons === null
                ? '--'
                : isIntuitive
                  ? Math.round(cons)
                  : (cons / 100).toFixed(2)
            }
            unit={cons === null || !isIntuitive ? '' : '%'}
            provenance={primaryProvenance}
            sublabel={
              status.isWarmingUp && !isFrozen
                ? isIntuitive
                  ? `collecting (${stats.beats}/${LOOP_WARMUP_MIN_BEATS})`
                  : `warmup (${stats.beats}/${LOOP_WARMUP_MIN_BEATS} beats)`
                : !showLiveMetrics
                  ? isIntuitive
                    ? 'waiting for beats'
                    : 'awaiting clean ECG'
                  : isDemoRefActive
                    ? 'vs demo ref (unsaved)'
                    : activeTemplate
                      ? isIntuitive
                        ? `vs your normal (${tplAge})`
                        : `vs template (${tplAge})`
                      : isIntuitive
                        ? 'vs recent beats'
                        : 'vs rolling median'
            }
            tooltip="Pearson correlation across the QRS +/-100 ms window against your reference template (or rolling median). Beat #1 without a saved template is excluded so warmup never reports a false 100%."
            accentColor={cons !== null && cons < 85 ? accentRose : accentTeal}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.areaLabel}
            value={showLiveMetrics && stats.area !== null ? stats.area.toFixed(3) : '--'}
            unit={isIntuitive ? '' : 'mV²'}
            provenance={proxyProvenance}
            sublabel={L.areaSub}
            tooltip="Shoelace enclosed area of the single-lead delay portrait V(t) x V(t - tau) across +/-60 ms around R. Single-lead VCG proxy (not a 3-lead Frank VCG)."
            accentColor={accentAmber}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.opennessLabel}
            value={showLiveMetrics && stats.openness !== null ? Math.round(stats.openness) : '--'}
            unit="%"
            provenance={proxyProvenance}
            sublabel={
              showLiveMetrics && stats.axisAngleDeg !== null && !isIntuitive
                ? `axis ${stats.axisAngleDeg >= 0 ? '+' : ''}${Math.round(stats.axisAngleDeg)}° · ${L.opennessSub}`
                : L.opennessSub
            }
            tooltip="Ratio of minor to major principal axis (sqrt(lambda2 / lambda1)) of the QRS delay portrait. Quantifies phase-orbit openness at delay tau."
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.outliersLabel}
            value={showLiveMetrics ? `${stats.oddCount}/${stats.beats}` : '--'}
            provenance={primaryProvenance}
            sublabel={
              showLiveMetrics
                ? isIntuitive
                  ? stats.hr
                    ? `${Math.round(stats.hr)} beats a minute`
                    : 'beats that look different'
                  : stats.hr
                    ? `${Math.round(stats.hr)} bpm · ${fs} Hz`
                    : `${fs} Hz · tau ${tauMs} ms`
                : `${fs} Hz · tau ${tauMs} ms`
            }
            tooltip="Beats deviating in QRS shape (rho < 0.80) or amplitude (< 0.6x or > 1.6x reference) within the rolling 30-beat window."
            accentColor={showLiveMetrics && stats.oddCount > 2 ? accentRose : undefined}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Quiet Focus Mode Footer Action to Lab Inspector */}
        {panelMode === 'FOCUS' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]">
            <span className={`font-mono text-[10px] ${subtleCls}`}>
              tau {tauMs} ms · {fs} Hz
              <CalmText>
                {`${
                  showLiveMetrics && stats.axisAngleDeg !== null
                    ? ` · QRS axis ${stats.axisAngleDeg >= 0 ? '+' : ''}${Math.round(stats.axisAngleDeg)}°`
                    : ''
                }${showLiveMetrics && stats.axisSpreadDeg !== null ? ` (+/-${stats.axisSpreadDeg.toFixed(1)}°)` : ''}`}
              </CalmText>
            </span>
            <button
              type="button"
              onClick={() => setPanelMode('LAB')}
              className={`font-medium hover:underline ${
                isDarkMode ? 'text-teal-400' : 'text-teal-700'
              }`}
            >
              {isIntuitive
                ? 'Open Full Science (Trend, Breathing Link, Export) ->'
                : 'Open Lab Inspector (30-Beat Trend, Dipole Axis, Baselli, Export) ->'}
            </button>
          </div>
        )}

        {/* Active Optical PPG Baselli Closed-Loop (Always surfaced when measuring) */}
        {baselliActive && diagnostics && <BaselliClosedLoopPanel metrics={diagnostics} />}

        {/* LAB INSPECTOR — Temporal Trend Spline, Axis Rotation, Linked Breath & Exports */}
        {panelMode === 'LAB' && (
          <div className="flex flex-col gap-3 min-w-0">
            {/* Beat-to-Beat Morphology Consistency & QRS Area Trend (Monotone Spline) */}
            <div className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${panelCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className={`text-[11px] font-semibold leading-snug ${headingCls}`}>
                    {L.trendTitle}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider ${
                      primaryProvenance === 'MEASURED'
                        ? isDarkMode
                          ? 'text-emerald-400/90'
                          : 'text-emerald-700'
                        : isDarkMode
                          ? 'text-cyan-400/90'
                          : 'text-cyan-700'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        primaryProvenance === 'MEASURED' ? 'bg-emerald-400' : 'bg-cyan-400'
                      }`}
                      aria-hidden="true"
                    />
                    {primaryProvenance === 'MEASURED' ? 'Measured' : 'Model'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <ActionToggleButton
                    onClick={handleExportPng}
                    disabled={!hasExportData}
                    icon={<Download size={11} />}
                    label={isIntuitive ? 'Save Picture' : 'Export PNG'}
                    accent="cyan"
                    isDarkMode={isDarkMode}
                    title="Download provenance-stamped VCG Phase Loop snapshot as PNG"
                  />
                  <ActionToggleButton
                    onClick={handleExportCsv}
                    disabled={!hasExportData}
                    icon={<FileSpreadsheet size={11} />}
                    label={isIntuitive ? 'Save CSV' : 'Export CSV'}
                    accent="cyan"
                    isDarkMode={isDarkMode}
                    title="Download beat-by-beat loop correlation, QRS area, openness, and dipole axis angle"
                  />
                </div>
              </div>

              <div
                className={`w-full h-36 rounded-lg border overflow-hidden ${
                  isDarkMode ? 'border-slate-800/90' : 'border-slate-200'
                }`}
              >
                <CanvasStage
                  mode="ondemand"
                  redrawKey={`${stats.beats}-${stats.consistency}-${stats.area}-${tauStepsState}-${isDarkMode}-${globalLens}-${focusedModuleId}`}
                  onDraw={handleDrawTrend}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Beat-to-beat morphology match percentage and QRS loop area trend"
                />
              </div>

              {/* Dipole Axis & Respiratory Modulation Strip (read-only link to central Breath Pacer) */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t text-[11px] font-mono tabular-nums ${
                  isDarkMode ? 'border-slate-800/70' : 'border-slate-200/80'
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                  <span className={subtleCls}>
                    {isIntuitive ? 'Main Angle' : 'QRS Axis'}:{' '}
                    <strong className={headingCls}>
                      {showLiveMetrics && stats.axisAngleDeg !== null
                        ? `${stats.axisAngleDeg >= 0 ? '+' : ''}${stats.axisAngleDeg.toFixed(1)}°`
                        : '--'}
                    </strong>
                  </span>
                  <span className={subtleCls}>
                    {isIntuitive ? 'Breath Drift' : 'Axis Swing'}:{' '}
                    <strong className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                      {showLiveMetrics && stats.axisSpreadDeg !== null
                        ? `+/-${stats.axisSpreadDeg.toFixed(1)}°`
                        : '--'}
                    </strong>
                  </span>
                  <span className={subtleCls}>
                    QRS p-p:{' '}
                    <strong className={headingCls}>
                      {showLiveMetrics && stats.p2pMv !== null ? `${stats.p2pMv.toFixed(2)} mV` : '--'}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  {effectiveChestRespBpm !== undefined && effectiveChestRespBpm > 0 && (
                    <span className={subtleCls}>
                      Chest ACC {effectiveChestRespBpm.toFixed(1)}/m
                    </span>
                  )}
                  {linkedPacer.running && linkedPacer.rateBpm !== null && (
                    <span className={isDarkMode ? 'text-violet-300' : 'text-violet-700'}>
                      Pacer {linkedPacer.rateBpm.toFixed(1)}/m
                    </span>
                  )}
                  {onOpenBreathPacer && (
                    <button
                      type="button"
                      onClick={onOpenBreathPacer}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-500'
                      }`}
                    >
                      <Wind size={10} />
                      <span>Breath Pacer</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Baselli Closed-Loop Inactive Notice (when optical PPG is off) */}
            {!baselliActive && (
              <div className={`p-3 rounded-xl border font-mono text-xs min-w-0 ${cardCls}`}>
                <div className={`text-[10px] uppercase tracking-wide ${subtleCls}`}>
                  {L.baselliInactiveTitle}
                </div>
                <div className={`mt-1 text-[11px] leading-snug break-words ${subtleCls}`}>
                  {L.baselliInactiveBody}
                </div>
              </div>
            )}
          </div>
        )}

        <DualLensPanel
          laymanTitle="The Electrical Loop Shape of Every Single Heartbeat"
          laymanBody="Instead of drawing your ECG as a flat scrolling line, this folds each heartbeat into a loop by plotting the signal against itself a few milliseconds earlier. Healthy, steady beats trace nearly identical loops right on top of each other. The large outer loop is the main ventricular spark (QRS) and the smaller inner loop is the recovery wave (T)."
          laymanTakeaway="Intuitive cue: Clean, overlapping teal loops confirm a steady heart spark and good chest-strap contact. Rose loops mark beats that look different."
          classicalTitle="Single-Lead Delay Embedding (VCG Proxy)"
          classicalBody="A true vectorcardiogram requires orthogonal leads (e.g., Frank X/Y/Z); with one chest lead (Polar H10 PMD at 130 Hz) we reconstruct a 2D Takens phase portrait by plotting V(t) against V(t - tau). Each beat is high-pass filtered at 0.5 Hz, segmented -250..+450 ms around its Pan-Tompkins R peak, PR-baseline corrected, resampled onto a uniform 200 Hz grid, polarity-normalized, and aligned (+/-20 ms) to a median template; morphology is scored over QRS +/-100 ms so rate-dependent T-wave shifts do not trigger false outliers. tau Auto selects the first 1/e crossing of the beat autocorrelation."
          classicalFormula="P(t) = [V(t), V(t - tau)]   ·   A = 1/2 |sum(x_k y_{k+1} - x_{k+1} y_k)|   ·   rho = corr(beat, template)"
          frontierTitle="Rotational Dipole Orbit"
          frontierBody="Takens delay embedding unfolds the rhythmic sweep of ventricular excitation into a closed planar attractor. Tight orbit superposition across consecutive beats reflects a repeatable myocardial depolarization sequence, while gentle beat-to-beat oscillation in the principal QRS axis angle (theta) reveals respiratory rotation of the cardiac electric dipole inside the thorax."
          frontierCitation="Richter & Schreiber (1998), Phys. Rev. E 58: Phase space embedding of electrocardiograms"
          isDarkMode={isDarkMode}
        />
      </div>
        </LoopEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
