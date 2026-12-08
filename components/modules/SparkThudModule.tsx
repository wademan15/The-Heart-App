import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Pause,
  Play,
  Square,
  Target,
  Volume2,
  VolumeX,
  Wind,
  Zap
} from 'lucide-react';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  breathSessionBridge,
  useDockedBreathSnapshot
} from '../../services/breathSessionBridge';
import {
  SpectrumFluid,
  glide,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { sparkAudio } from '../../services/sparkAudio';
import {
  SPARK_CALIBRATION_MIN_QUALITY,
  SPARK_EPOCH_LEN,
  SPARK_EPOCH_POST_MS,
  SPARK_EPOCH_PRE_MS,
  SPARK_GRID_MS,
  SPARK_LOW_QUALITY_HINT,
  SPARK_MIN_BEATS,
  SPARK_MIN_QUALITY,
  SPARK_STREAM_FRESH_MS,
  SparkDriveKey,
  SparkRawAccSample,
  classifyPepDrive,
  clearSparkHardwareBaseline,
  computePepTrendSlopePerMin,
  computeRollingMedianTrend,
  computeSparkBaseline,
  computeWeisslerContractility,
  evaluateSparkGate,
  isBufferClearedOrReset,
  readSparkHardwareBaseline,
  refineEnsembleFiducials,
  resolveSparkProvenance,
  safeNum,
  saveSparkHardwareBaseline,
  selectSyncTimelineSamples
} from '../../services/sparkDsp';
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
  EnsembleResult,
  PepBaseline,
  SparkPepEngine,
  TrendPoint
} from './spark/sparkPepEngine';

import type { BreathPhase, DiagnosticsMetrics } from '../../types';

interface SparkThudModuleProps {
  id: string;
  index: number;
  /** Legacy worker field kept for prop compatibility; PEP is strictly measured from live dual ECG+SCG ensembles (never fabricated). */
  pepLatency?: number;
  diagnostics?: DiagnosticsMetrics;
  ecgBuffer: React.MutableRefObject<{ i: number; v: number; hwT?: number }[]>;
  accBuffer: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  bpm?: number;
  rmssd?: number;
  coherenceScore?: number;
  syntropyIndex?: number;
  breathCadenceBpm?: number;
  isSimulating?: boolean;
  /** Optional Gold Standard App.tsx props with safe fallbacks. */
  isConnected?: boolean;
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

type ViewMode = 'ENSEMBLE' | 'LIVE';
type EnsembleN = 8 | 12 | 16;

interface FrozenSnapshot {
  ensemble: EnsembleResult | null;
  trend: TrendPoint[];
  now: number;
  ecg: { i: number; v: number; hwT?: number }[];
  acc: { t: number; x: number; y: number; z: number }[];
}

interface SparkPalette {
  canvasBg: string;
  amber: string;
  amberFill: string;
  amberLine: string;
  sky: string;
  skyFill: string;
  skyGhost: string;
  skyLine: string;
  teal: string;
  tealBand: string;
  tealLine: string;
  slate: string;
  text: string;
  muted: string;
  grid: string;
  divider: string;
  sqiBand: string;
  tooltipBg: string;
  tooltipBorder: string;
  markerRing: string;
}

const CALIBRATION_MS = 60_000;
const CALM_BREATH_BPM = 6.0;
const CALM_INHALE_FRAC = 0.42;
const EXAMPLE_PREVIEW_PEP_MS = 95;

// Precomputed 2 ms epoch time axis [-120 .. +420 ms] (strictly outside 60 fps canvas loop)
const EPOCH_TIMES_MS = (() => {
  const arr = new Float32Array(SPARK_EPOCH_LEN);
  for (let i = 0; i < SPARK_EPOCH_LEN; i++) {
    arr[i] = i * SPARK_GRID_MS - SPARK_EPOCH_PRE_MS;
  }
  return arr;
})();

function getSparkPalette(isDarkMode: boolean): SparkPalette {
  return isDarkMode
    ? {
        canvasBg: '#070a11',
        amber: '#fbbf24',
        amberFill: 'rgba(251,191,36,0.16)',
        amberLine: 'rgba(251,191,36,0.72)',
        sky: '#38bdf8',
        skyFill: 'rgba(56,189,248,0.16)',
        skyGhost: 'rgba(56,189,248,0.15)',
        skyLine: 'rgba(56,189,248,0.72)',
        teal: '#2dd4bf',
        tealBand: 'rgba(45,212,191,0.12)',
        tealLine: 'rgba(45,212,191,0.52)',
        slate: '#94a3b8',
        text: '#e2e8f0',
        muted: '#94a3b8',
        grid: 'rgba(148,163,184,0.12)',
        divider: 'rgba(148,163,184,0.18)',
        sqiBand: 'rgba(245,158,11,0.10)',
        tooltipBg: 'rgba(10,15,26,0.94)',
        tooltipBorder: 'rgba(148,163,184,0.34)',
        markerRing: '#070a11'
      }
    : {
        canvasBg: '#f8fafc',
        amber: '#b45309',
        amberFill: 'rgba(217,119,6,0.14)',
        amberLine: 'rgba(180,83,9,0.68)',
        sky: '#0284c7',
        skyFill: 'rgba(2,132,199,0.14)',
        skyGhost: 'rgba(2,132,199,0.16)',
        skyLine: 'rgba(2,132,199,0.68)',
        teal: '#0d9488',
        tealBand: 'rgba(13,148,136,0.12)',
        tealLine: 'rgba(13,148,136,0.55)',
        slate: '#475569',
        text: '#0f172a',
        muted: '#475569',
        grid: 'rgba(15,23,42,0.09)',
        divider: 'rgba(15,23,42,0.14)',
        sqiBand: 'rgba(180,83,9,0.09)',
        tooltipBg: 'rgba(255,255,255,0.96)',
        tooltipBorder: 'rgba(15,23,42,0.20)',
        markerRing: '#ffffff'
      };
}

function driveColorFor(key: SparkDriveKey, P: SparkPalette): string {
  switch (key) {
    case 'UP':
      return P.amber;
    case 'DEEP':
      return P.sky;
    case 'REST':
      return P.teal;
    default:
      return P.slate;
  }
}

function fillStrokeRoundedBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.fill();
  ctx.stroke();
}

export const SparkThudModule: React.FC<SparkThudModuleProps> = ({
  id,
  index,
  pepLatency: _legacyPepLatency,
  diagnostics,
  ecgBuffer,
  accBuffer,
  bpm,
  rmssd,
  coherenceScore,
  syntropyIndex,
  breathCadenceBpm,
  isSimulating = false,
  isConnected,
  epochRejected,
  artifactRate,
  chestRespBpm,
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
  const palette = useMemo(() => getSparkPalette(isDarkMode), [isDarkMode]);

  // Single unified Breath Pacer linkage (never spawns a duplicate internal pacer)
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

  const [view, setView] = useState<ViewMode>('ENSEMBLE');
  const [ensembleN, setEnsembleN] = useState<EnsembleN>(12);
  const [frozen, setFrozen] = useState<FrozenSnapshot | null>(null);
  const [ensemble, setEnsemble] = useState<EnsembleResult | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [ecgFlowing, setEcgFlowing] = useState(false);
  const [accFlowing, setAccFlowing] = useState(false);
  const [hwClockLocked, setHwClockLocked] = useState(false);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());

  // Hardware-only persisted baseline (read-only on mount; never mutated during demo/offline)
  const [hardwareBaseline, setHardwareBaseline] = useState<PepBaseline | null>(() =>
    readSparkHardwareBaseline()
  );
  // In-memory demo baseline (strictly never written to localStorage)
  const [demoBaseline, setDemoBaseline] = useState<PepBaseline | null>(null);

  const [calibActive, setCalibActive] = useState(false);
  const [calibElapsedMs, setCalibElapsedMs] = useState(0);
  const [calibSampleCount, setCalibSampleCount] = useState(0);

  const [beatCueActive, setBeatCueActive] = useState<boolean>(() => sparkAudio.isActive());
  const [logged, setLogged] = useState(false);
  const [hoverTick, setHoverTick] = useState(0);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(
    null
  );

  // ---- Engine & DSP State Refs ----
  const engineRef = useRef<SparkPepEngine | null>(null);
  if (!engineRef.current) engineRef.current = new SparkPepEngine();
  const refinedTrendRef = useRef<TrendPoint[]>([]);
  const lastIngestEcgTRef = useRef<number>(-Infinity);
  const lastIngestAccTRef = useRef<number>(-Infinity);
  const prevTimelineKeyRef = useRef<'HW_CRYSTAL' | 'HOST_EPOCH' | null>(null);
  const prevSourceModeRef = useRef<string>('');
  const calibActiveRef = useRef(false);
  calibActiveRef.current = calibActive;
  const calibValuesRef = useRef<number[]>([]);
  const calibElapsedMsRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);
  const loggedTimerRef = useRef<number | null>(null);

  // ---- 60 fps Fluid Spring & Hover Refs ----
  const ecgFluidRef = useRef(new SpectrumFluid({ omega: 9.5 }));
  const scgFluidRef = useRef(new SpectrumFluid({ omega: 9.0 }));
  const ecgCeilRef = useRef<number>(NaN);
  const scgCeilRef = useRef<number>(NaN);
  const qGlideRef = useRef<number>(NaN);
  const aoGlideRef = useRef<number>(NaN);
  const acqProgRef = useRef<number>(0);
  const scopeGainRef = useRef({ ecg: 0.8, scg: 0.05 });
  const trendLoRef = useRef<number>(NaN);
  const trendHiRef = useRef<number>(NaN);
  const ensembleHoverRef = useRef<{ x: number; y: number } | null>(null);
  const trendHoverRef = useRef<{ x: number; y: number } | null>(null);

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
      if (loggedTimerRef.current !== null) window.clearTimeout(loggedTimerRef.current);
    };
  }, []);

  const resetAllBuffersAndVisuals = useCallback(() => {
    engineRef.current!.reset();
    refinedTrendRef.current = [];
    lastIngestEcgTRef.current = -Infinity;
    lastIngestAccTRef.current = -Infinity;
    prevTimelineKeyRef.current = null;
    ecgFluidRef.current.reset();
    scgFluidRef.current.reset();
    ecgCeilRef.current = NaN;
    scgCeilRef.current = NaN;
    qGlideRef.current = NaN;
    aoGlideRef.current = NaN;
    acqProgRef.current = 0;
    scopeGainRef.current = { ecg: 0.8, scg: 0.05 };
    trendLoRef.current = NaN;
    trendHiRef.current = NaN;
    ensembleHoverRef.current = null;
    trendHoverRef.current = null;
    calibValuesRef.current = [];
    calibElapsedMsRef.current = 0;
    setCalibActive(false);
    setCalibElapsedMs(0);
    setCalibSampleCount(0);
    setEnsemble(null);
    setTrend([]);
  }, []);

  // ---- Derived Gate State ----
  const shownEnsemble = frozen ? frozen.ensemble : ensemble;
  const shownTrend = frozen ? frozen.trend : trend;

  const gate = useMemo(
    () =>
      evaluateSparkGate({
        diagnostics,
        isConnected,
        isSimulating,
        ecgFlowing,
        accFlowing,
        hwClockLocked,
        ensemble: shownEnsemble,
        epochRejected,
        artifactRate,
        wallNowMs: frozen ? frozen.now : clockTick,
        isFrozen: Boolean(frozen)
      }),
    [
      diagnostics,
      isConnected,
      isSimulating,
      ecgFlowing,
      accFlowing,
      hwClockLocked,
      shownEnsemble,
      epochRejected,
      artifactRate,
      frozen,
      clockTick
    ]
  );

  const gateRef = useRef(gate);
  gateRef.current = gate;
  const isHiddenRef = useRef(isHidden);
  isHiddenRef.current = isHidden;
  const isPoweredRef = useRef(isPowered);
  isPoweredRef.current = isPowered;
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;

  // Clear stale buffers & fluid caches cleanly when switching between Hardware / Demo / Disconnected
  useEffect(() => {
    const prev = prevSourceModeRef.current;
    prevSourceModeRef.current = gate.sourceMode;
    if (prev !== '' && prev !== gate.sourceMode) {
      const switchedDomain =
        (prev === 'SIMULATOR_DUAL' && gate.sourceMode !== 'SIMULATOR_DUAL') ||
        (prev !== 'SIMULATOR_DUAL' && gate.sourceMode === 'SIMULATOR_DUAL') ||
        gate.sourceMode === 'DISCONNECTED' ||
        gate.sourceMode === 'BLE_HRM_RR_ONLY';

      if (switchedDomain) {
        resetAllBuffersAndVisuals();
        if (frozenRef.current) setFrozen(null);
        if (!gate.isSimulating) setDemoBaseline(null);
      }
    }
  }, [gate.sourceMode, gate.isSimulating, resetAllBuffersAndVisuals]);

  // ---- SparkPepEngine wiring (per-beat DSP cached outside 60 fps canvas loop) ----
  useEffect(() => {
    engineRef.current!.ensembleSize = ensembleN;
    engineRef.current!.recompute();
    if (engineRef.current!.latest) {
      setEnsemble(refineEnsembleFiducials(engineRef.current!.latest));
    }
  }, [ensembleN]);

  useEffect(() => {
    const engine = engineRef.current!;
    engine.onBeat = rawRes => {
      const refined = refineEnsembleFiducials(rawRes);
      setEnsemble(refined);

      // Honor SQI gate before appending trend points, calibration samples, or playing beat cues
      const gNow = gateRef.current;
      const beatClean =
        refined.pepMs !== null &&
        refined.quality >= SPARK_MIN_QUALITY &&
        !gNow.sqiGated &&
        !gNow.isStale;

      if (beatClean && refined.pepMs !== null) {
        const now = Date.now();
        const cut = now - 5 * 60 * 1000;
        const tr = refinedTrendRef.current;
        tr.push({ t: now, pep: refined.pepMs });
        while (tr.length && tr[0].t < cut) tr.shift();
        setTrend([...tr]);
      }

      if (
        calibActiveRef.current &&
        beatClean &&
        refined.pepMs !== null &&
        refined.quality >= SPARK_CALIBRATION_MIN_QUALITY
      ) {
        calibValuesRef.current.push(refined.pepMs);
        setCalibSampleCount(calibValuesRef.current.length);
      }

      if (
        beatClean &&
        refined.pepMs !== null &&
        !isHiddenRef.current &&
        isPoweredRef.current &&
        !frozenRef.current
      ) {
        sparkAudio.triggerBeatPair(refined.pepMs);
      }
    };
    return () => {
      engine.onBeat = null;
    };
  }, []);

  // ---- Active 100 ms Ingest & Empty-Buffer / Freshness Watchdog (paused when hidden / off / frozen) ----
  const active = isPowered && !isHidden && !frozen;

  useEffect(() => {
    if (!active) return;

    const tick = () => {
      const now = Date.now();
      const ecgRaw = ecgBuffer.current || [];
      const accRaw = accBuffer.current || [];

      const latestHostEcgT = ecgRaw.length > 0 ? ecgRaw[ecgRaw.length - 1].i : -Infinity;
      const latestHostAccT = accRaw.length > 0 ? accRaw[accRaw.length - 1].t : -Infinity;
      const nextEcgFlow = Number.isFinite(latestHostEcgT) && now - latestHostEcgT < SPARK_STREAM_FRESH_MS;
      const nextAccFlow = Number.isFinite(latestHostAccT) && now - latestHostAccT < SPARK_STREAM_FRESH_MS;

      setEcgFlowing(prev => (prev === nextEcgFlow ? prev : nextEcgFlow));
      setAccFlowing(prev => (prev === nextAccFlow ? prev : nextAccFlow));

      const aligned = selectSyncTimelineSamples(ecgRaw, accRaw as SparkRawAccSample[]);
      setHwClockLocked(prev => (prev === aligned.hwClockLocked ? prev : aligned.hwClockLocked));

      const nextEcgT = aligned.ecg.length > 0 ? aligned.ecg[aligned.ecg.length - 1].i : -Infinity;
      const nextAccT = aligned.acc.length > 0 ? aligned.acc[aligned.acc.length - 1].t : -Infinity;

      const timelineSwitched =
        prevTimelineKeyRef.current !== null &&
        aligned.ecg.length > 0 &&
        aligned.acc.length > 0 &&
        prevTimelineKeyRef.current !== aligned.timelineKey;

      const clearedOrReset = isBufferClearedOrReset(
        lastIngestEcgTRef.current,
        lastIngestAccTRef.current,
        aligned.ecg.length,
        aligned.acc.length,
        nextEcgT,
        nextAccT
      );

      if (clearedOrReset || timelineSwitched) {
        resetAllBuffersAndVisuals();
      }

      if (aligned.ecg.length > 0 && aligned.acc.length > 0) {
        prevTimelineKeyRef.current = aligned.timelineKey;
        if (Number.isFinite(nextEcgT)) lastIngestEcgTRef.current = nextEcgT;
        if (Number.isFinite(nextAccT)) lastIngestAccTRef.current = nextAccT;
        engineRef.current!.ingest(aligned.ecg, aligned.acc);
      }
    };

    tick();
    const h = window.setInterval(tick, 100);
    return () => window.clearInterval(h);
  }, [active, ecgBuffer, accBuffer, resetAllBuffersAndVisuals]);

  // 1 Hz Freshness Watchdog (paused strictly when hidden, powered off, or frozen)
  useEffect(() => {
    if (!active) return;
    setClockTick(Date.now());
    const h = window.setInterval(() => setClockTick(Date.now()), 1000);
    return () => window.clearInterval(h);
  }, [active]);

  // ---- SQI-Aware Resting Baseline Calibration Timer (hardware-only localStorage persistence) ----
  useEffect(() => {
    if (!calibActive) return;
    if (isHidden || !isPowered || frozen) return;

    let lastMs = Date.now();
    const h = window.setInterval(() => {
      const now = Date.now();
      const dt = Math.max(0, Math.min(1000, now - lastMs));
      lastMs = now;
      const gNow = gateRef.current;

      // Abort calibration cleanly if streams disappear
      if (!gNow.hasBothRawStreams) {
        calibValuesRef.current = [];
        calibElapsedMsRef.current = 0;
        setCalibActive(false);
        setCalibElapsedMs(0);
        setCalibSampleCount(0);
        return;
      }

      // Pause calibration clock while SQI gate or stale feed is active (never commit noisy averages)
      if (gNow.sqiGated || gNow.isStale) return;

      calibElapsedMsRef.current += dt;
      setCalibElapsedMs(calibElapsedMsRef.current);

      if (calibElapsedMsRef.current >= CALIBRATION_MS) {
        const computed = computeSparkBaseline(calibValuesRef.current, now);
        calibValuesRef.current = [];
        calibElapsedMsRef.current = 0;
        setCalibActive(false);
        setCalibElapsedMs(0);
        setCalibSampleCount(0);

        if (!computed) {
          flashNotice(
            isIntuitive
              ? 'Not enough clean heartbeats during the minute to save your rest baseline. Try sitting still and calibrating again.'
              : 'Calibration ended with fewer than 8 clean ensembles (Q >= 50%). Re-run while seated and still.',
            'amber'
          );
          return;
        }

        if (gNow.isSimulating) {
          setDemoBaseline(computed);
          flashNotice(
            isIntuitive
              ? `Demo reference set (${Math.round(computed.mean)} ms) for this session only — never saved to your Polar H10 baseline.`
              : `Captured in-memory demo baseline (${Math.round(computed.mean)} ± ${Math.round(computed.sd)} ms; localStorage untouched during simulation).`,
            'cyan'
          );
          return;
        }

        const res = saveSparkHardwareBaseline(computed, gNow);
        if (res.persisted && res.baseline) {
          setHardwareBaseline(res.baseline);
          flashNotice(
            isIntuitive
              ? `Saved your resting Polar H10 baseline (${Math.round(res.baseline.mean)} ms).`
              : `Persisted Polar H10 resting PEP baseline (${Math.round(res.baseline.mean)} ± ${Math.round(res.baseline.sd)} ms, n=${res.baseline.n}).`,
            'cyan'
          );
        } else {
          flashNotice(
            res.reason === 'SQI_GATED'
              ? 'Calibration save blocked by SQI gate.'
              : res.reason === 'STALE'
                ? 'Calibration save blocked — ECG/ACC stream is stale.'
                : 'Hardware-only persistence requires live connected Polar H10 ECG + ACC.',
            'amber'
          );
        }
      }
    }, 250);

    return () => window.clearInterval(h);
  }, [calibActive, isHidden, isPowered, frozen, flashNotice, isIntuitive]);

  // ---- Opt-In Audio Hygiene (OFF by default, arbiter + mute synced, stops on hide/power-off) ----
  useEffect(() => sparkAudio.subscribe(setBeatCueActive), []);

  useEffect(() => {
    if (isHidden || !isPowered) {
      sparkAudio.stop();
    }
    return () => {
      sparkAudio.stop();
    };
  }, [isHidden, isPowered]);

  const handleToggleBeatCue = useCallback(() => {
    if (sparkAudio.isActive()) {
      sparkAudio.stop();
      return;
    }
    const started = sparkAudio.start();
    if (!started) {
      flashNotice(
        isIntuitive
          ? 'App audio is muted — unmute global audio first to enable beat sounds.'
          : 'Master audio is muted — unmute global app audio to enable Spark-Thud beat cues.',
        'amber'
      );
    }
  }, [flashNotice, isIntuitive]);

  const handleHearSparkThud = useCallback(() => {
    const delayMs = gate.pepAvailable && gate.pepMs !== null ? Math.round(gate.pepMs) : EXAMPLE_PREVIEW_PEP_MS;
    const ok = sparkAudio.previewPair(delayMs);
    if (!ok) {
      flashNotice(
        isIntuitive
          ? 'App audio is muted — unmute global audio first to preview the sound.'
          : 'Master audio is muted — unmute global app audio to audition the Spark-Thud delay.',
        'amber'
      );
    }
  }, [gate.pepAvailable, gate.pepMs, flashNotice, isIntuitive]);

  // ---- Cached Per-Beat DSP & Derived Metrics (strictly outside 60 fps canvas loop) ----
  const activeBaseline = gate.isSimulating ? demoBaseline : hardwareBaseline;
  const zScore =
    activeBaseline && gate.pepAvailable && gate.pepMs !== null
      ? (gate.pepMs - activeBaseline.mean) / activeBaseline.sd
      : null;

  const driveKey = useMemo(
    () => classifyPepDrive(gate.pepMs, zScore),
    [gate.pepMs, zScore]
  );
  const driveColor = useMemo(() => driveColorFor(driveKey, palette), [driveKey, palette]);

  const smoothedTrend = useMemo(() => computeRollingMedianTrend(shownTrend, 5), [shownTrend]);

  const slope = useMemo(() => {
    const cut = (frozen ? frozen.now : clockTick) - 120_000;
    return computePepTrendSlopePerMin(smoothedTrend.filter(p => p.t >= cut));
  }, [smoothedTrend, frozen, clockTick]);

  const effectiveHr =
    gate.meanRrMs > 0 ? 60000 / gate.meanRrMs : safeNum(bpm, safeNum(diagnostics?.meanHr, 0));

  const weissler = useMemo(
    () => computeWeisslerContractility(gate.pepMs, effectiveHr),
    [gate.pepMs, effectiveHr]
  );

  // Cached per-ensemble normalization stats (outside 60 fps draw loop)
  const ensembleStats = useMemo(() => {
    if (!shownEnsemble || shownEnsemble.beats < SPARK_MIN_BEATS) {
      return { maxEcg: 1, maxScg: 1 };
    }
    let maxEcg = 1e-6;
    let maxScg = 1e-6;
    const e = shownEnsemble.ecg;
    const s = shownEnsemble.scg;
    for (let i = 0; i < e.length; i++) {
      const ae = Math.abs(e[i]);
      if (ae > maxEcg) maxEcg = ae;
    }
    for (let i = 0; i < s.length; i++) {
      const as = Math.abs(s[i]);
      if (as > maxScg) maxScg = as;
    }
    return { maxEcg, maxScg: maxScg * 1.15 };
  }, [shownEnsemble]);

  const effectiveRespBpm = useMemo(() => {
    if (typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 0) {
      return chestRespBpm;
    }
    if (linkedRateBpm && linkedRateBpm > 0) return linkedRateBpm;
    if (diagnostics?.mechRespRate && diagnostics.mechRespRate > 0) return diagnostics.mechRespRate;
    if (diagnostics?.respRate && diagnostics.respRate > 0) return diagnostics.respRate;
    return null;
  }, [chestRespBpm, linkedRateBpm, diagnostics?.mechRespRate, diagnostics?.respRate]);

  // ---- Provenance Tags ----
  const directProv = resolveSparkProvenance('DIRECT_PEP', gate.isRealHardware);
  const modelProv = resolveSparkProvenance('ESTIMATOR_MODEL', gate.isRealHardware);
  const cycleProv = directProv;

  // ---- Unified Breath Pacer Handlers ----
  const handleStartCalmBreath = useCallback(() => {
    if (onSetPacerRate) {
      onSetPacerRate(CALM_BREATH_BPM, true, CALM_INHALE_FRAC);
      return;
    }
    const bridgeSet = breathSessionBridge.getSnapshot()?.onSetRateBpm;
    if (bridgeSet) {
      bridgeSet(CALM_BREATH_BPM, true, CALM_INHALE_FRAC);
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

  // ---- Action Handlers ----
  const toggleFreeze = useCallback(() => {
    setFrozen(prev =>
      prev
        ? null
        : {
            ensemble,
            trend: [...trend],
            now: Date.now(),
            ecg: (ecgBuffer.current || []).slice(-650),
            acc: (accBuffer.current || []).slice(-900)
          }
    );
  }, [ensemble, trend, ecgBuffer, accBuffer]);

  const toggleCalibration = useCallback(() => {
    if (calibActive) {
      setCalibActive(false);
      calibValuesRef.current = [];
      calibElapsedMsRef.current = 0;
      setCalibElapsedMs(0);
      setCalibSampleCount(0);
      return;
    }
    if (!gate.canCalibrate) {
      flashNotice(
        gate.sqiGated
          ? isIntuitive
            ? 'Wait until the signal settles before learning your rest baseline.'
            : 'Calibration blocked while SQI gate is active.'
          : isIntuitive
            ? 'Connect a Polar H10 strap (or Demo Mode) with both heart and motion streams active.'
            : 'Calibration requires live synchronized ECG + ACC streams.',
        'amber'
      );
      return;
    }
    calibValuesRef.current = [];
    calibElapsedMsRef.current = 0;
    setCalibElapsedMs(0);
    setCalibSampleCount(0);
    setCalibActive(true);
  }, [calibActive, gate.canCalibrate, gate.sqiGated, flashNotice, isIntuitive]);

  const handleClearBaseline = useCallback(() => {
    if (gate.isSimulating) {
      setDemoBaseline(null);
      flashNotice('Cleared in-memory demo reference (saved Polar H10 baseline preserved).', 'cyan');
      return;
    }
    const res = clearSparkHardwareBaseline(false);
    if (res.cleared) {
      setHardwareBaseline(null);
      flashNotice(
        isIntuitive ? 'Cleared your saved resting reference.' : 'Cleared persisted Polar H10 PEP baseline.',
        'cyan'
      );
    }
  }, [gate.isSimulating, flashNotice, isIntuitive]);

  const logToMemory = useCallback(() => {
    if (!gate.canLogToMemory || gate.pepMs === null) {
      flashNotice(
        gate.isSimulating
          ? 'Simulator readings are never saved to Coherence Memory.'
          : gate.sqiGated
            ? 'Logging paused while SQI gate is active.'
            : 'Coherence Memory logging requires a clean live Polar H10 ECG + ACC reading.',
        'amber'
      );
      return;
    }
    const parts = [
      `Spark-Thud · PEP ${Math.round(gate.pepMs)} ms`,
      gate.rAoMs !== null ? `R→AO ${Math.round(gate.rAoMs)} ms` : null,
      gate.pepRrPct !== null ? `PEP/RR ${gate.pepRrPct.toFixed(1)}%` : null,
      zScore !== null ? `z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs rest` : null,
      `Q ${gate.quality}%`,
      `${gate.beatsUsed} beats`
    ].filter(Boolean);

    appendCoherenceSession({
      bpm: Math.round(safeNum(bpm, gate.meanRrMs > 0 ? 60000 / gate.meanRrMs : 0)),
      rmssd: Math.round(safeNum(rmssd)),
      coherenceScore: Math.round(safeNum(coherenceScore)),
      syntropyIndex: Math.round(safeNum(syntropyIndex)),
      breathCadenceBpm: linkedPacerRunning ? safeNum(linkedRateBpm ?? breathCadenceBpm, 6) : null,
      captureMode: 'instant',
      note: parts.join(' · ')
    });
    setLogged(true);
    if (loggedTimerRef.current !== null) window.clearTimeout(loggedTimerRef.current);
    loggedTimerRef.current = window.setTimeout(() => {
      loggedTimerRef.current = null;
      setLogged(false);
    }, 2500);
  }, [
    gate.canLogToMemory,
    gate.pepMs,
    gate.rAoMs,
    gate.pepRrPct,
    gate.quality,
    gate.beatsUsed,
    gate.meanRrMs,
    gate.isSimulating,
    gate.sqiGated,
    zScore,
    bpm,
    rmssd,
    coherenceScore,
    syntropyIndex,
    breathCadenceBpm,
    linkedPacerRunning,
    linkedRateBpm,
    flashNotice
  ]);

  // ---- Stable Draw State Ref for 60 fps Canvas Callbacks ----
  const drawStateRef = useRef({
    ensemble: shownEnsemble,
    ensembleStats,
    smoothedTrend,
    baseline: activeBaseline,
    frozen,
    gate,
    palette,
    lens,
    isDarkMode
  });
  drawStateRef.current = {
    ensemble: shownEnsemble,
    ensembleStats,
    smoothedTrend,
    baseline: activeBaseline,
    frozen,
    gate,
    palette,
    lens,
    isDarkMode
  };

  // ---- 60 fps Fluid Ensemble Canvas (Beat-Locked ECG + Bandpassed SCG) ----
  const drawEnsemble = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const {
      ensemble: ens,
      ensembleStats: stats,
      gate: g,
      palette: P,
      lens: activeLens,
      frozen: snap
    } = drawStateRef.current;

    const intuitive = activeLens === 'INTUITIVE';
    const isFrozenNow = Boolean(snap);

    ctx.fillStyle = P.canvasBg;
    ctx.fillRect(0, 0, width, height);

    const padL = 10;
    const padR = 10;
    const padT = 22;
    const padB = 18;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);
    const spanMs = SPARK_EPOCH_PRE_MS + SPARK_EPOCH_POST_MS;
    const xOf = (ms: number) => padL + ((ms + SPARK_EPOCH_PRE_MS) / spanMs) * plotW;

    const ecgMid = padT + plotH * 0.27;
    const scgMid = padT + plotH * 0.75;
    const laneDivY = padT + plotH * 0.51;
    const chH = plotH * 0.19;

    // Time grid every 100 ms
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    for (let ms = -100; ms <= SPARK_EPOCH_POST_MS; ms += 100) {
      const x = xOf(ms);
      ctx.strokeStyle = ms === 0 ? P.divider : P.grid;
      ctx.lineWidth = ms === 0 ? 1.1 : 1;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, height - padB);
      ctx.stroke();
      ctx.fillStyle = P.muted;
      ctx.fillText(
        ms === 0 ? (intuitive ? 'beat' : 'R') : `${ms > 0 ? '+' : ''}${ms}`,
        x,
        height - 5
      );
    }
    ctx.textAlign = 'left';

    // Subtle channel divider
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, laneDivY);
    ctx.lineTo(width - padR, laneDivY);
    ctx.stroke();

    // UNAVAILABLE state (honest standby — zero fabricated waveforms or fake 50 ms fallbacks)
    if (g.phase === 'UNAVAILABLE' || (!ens && !g.hasBothRawStreams)) {
      ctx.textAlign = 'center';
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = P.text;
      const headline =
        g.sourceMode === 'BLE_HRM_RR_ONLY'
          ? intuitive
            ? 'This strap only sends beat timing, not raw electrical + chest motion'
            : 'BLE HRM (RR-only) — PEP unavailable without raw ECG + chest ACC'
          : g.sourceMode === 'ECG_ONLY'
            ? intuitive
              ? 'Electrical signal active — waiting for chest motion sensor'
              : 'Raw ECG active — awaiting 200 Hz chest ACC/SCG for aortic opening'
            : g.sourceMode === 'ACC_ONLY'
              ? intuitive
                ? 'Chest motion active — waiting for electrical heartbeat signal'
                : 'Chest ACC active — awaiting raw ECG for Q-onset anchor'
              : intuitive
                ? 'Connect a Polar H10 chest strap or start Demo Mode'
                : 'Awaiting synchronized Polar H10 ECG + ACC (or Demo Mode)';
      ctx.fillText(headline, width / 2, padT + plotH * 0.44);

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = P.muted;
      ctx.fillText(
        intuitive
          ? 'Both signals are needed to measure the real spark-to-thud gap'
          : 'No fallback PEP is fabricated when raw ECG or SCG is absent',
        width / 2,
        padT + plotH * 0.62
      );
      ctx.textAlign = 'left';
      return;
    }

    // WARMUP / ACQUIRING state (< 3 clean beats averaged)
    if (!ens || ens.beats < SPARK_MIN_BEATS) {
      const targetProg = Math.min(1, (ens?.beats ?? 0) / SPARK_MIN_BEATS);
      acqProgRef.current = isFrozenNow ? targetProg : glide(acqProgRef.current, targetProg, 6.0, dt);

      const cx = width / 2;
      const cy = padT + plotH * 0.36;
      const pulse = isFrozenNow ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 2.8);

      ctx.beginPath();
      ctx.arc(cx, cy, 15 + pulse * 5, 0, Math.PI * 2);
      ctx.strokeStyle = P.amberLine;
      ctx.globalAlpha = 0.25 + 0.25 * pulse;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = P.amber;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = P.text;
      ctx.fillText(
        intuitive
          ? 'Gathering your first calm heartbeats...'
          : `Building beat-locked ECG + SCG ensemble (${ens?.beats ?? 0}/${SPARK_MIN_BEATS} beats)`,
        cx,
        cy + 30
      );

      const barW = Math.min(220, plotW * 0.65);
      const barX = cx - barW / 2;
      const barY = cy + 40;
      ctx.fillStyle = P.grid;
      ctx.fillRect(barX, barY, barW, 4);
      ctx.fillStyle = g.sqiGated ? P.amber : P.teal;
      ctx.fillRect(barX, barY, barW * acqProgRef.current, 4);
      ctx.textAlign = 'left';
      return;
    }

    // Advance 60 fps critically damped SpectrumFluid springs for ECG & SCG
    const ecgFluid = ecgFluidRef.current;
    const scgFluid = scgFluidRef.current;
    if (isFrozenNow || !ecgFluid.ready || !scgFluid.ready) {
      ecgFluid.snap(EPOCH_TIMES_MS, ens.ecg);
      scgFluid.snap(EPOCH_TIMES_MS, ens.scg);
    } else {
      ecgFluid.step(EPOCH_TIMES_MS, ens.ecg, dt);
      scgFluid.step(EPOCH_TIMES_MS, ens.scg, dt);
    }

    if (!Number.isFinite(ecgCeilRef.current) || isFrozenNow) {
      ecgCeilRef.current = stats.maxEcg;
    } else {
      ecgCeilRef.current = glide(ecgCeilRef.current, stats.maxEcg, 5.0, dt);
    }
    if (!Number.isFinite(scgCeilRef.current) || isFrozenNow) {
      scgCeilRef.current = stats.maxScg;
    } else {
      scgCeilRef.current = glide(scgCeilRef.current, stats.maxScg, 5.0, dt);
    }

    const maxE = Math.max(1e-6, ecgCeilRef.current);
    const maxS = Math.max(1e-6, scgCeilRef.current);
    const n = Math.min(SPARK_EPOCH_LEN, ecgFluid.values.length, scgFluid.values.length);

    const xs = new Float32Array(n);
    const ecgYs = new Float32Array(n);
    const scgYs = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = xOf(EPOCH_TIMES_MS[i]);
      ecgYs[i] = ecgMid - (ecgFluid.values[i] / maxE) * chH;
      scgYs[i] = scgMid - (scgFluid.values[i] / maxS) * chH;
    }

    // Smoothly glide Q-onset & AO marker coordinates
    const hasMarkers = ens.qOnsetMs !== null && ens.aoMs !== null && ens.pepMs !== null;
    if (hasMarkers && ens.qOnsetMs !== null && ens.aoMs !== null) {
      if (!Number.isFinite(qGlideRef.current) || isFrozenNow) qGlideRef.current = ens.qOnsetMs;
      else qGlideRef.current = glide(qGlideRef.current, ens.qOnsetMs, 9.0, dt);
      if (!Number.isFinite(aoGlideRef.current) || isFrozenNow) aoGlideRef.current = ens.aoMs;
      else aoGlideRef.current = glide(aoGlideRef.current, ens.aoMs, 9.0, dt);
    } else {
      qGlideRef.current = NaN;
      aoGlideRef.current = NaN;
    }

    // PEP Electromechanical Band (Q-onset -> AO)
    if (hasMarkers && Number.isFinite(qGlideRef.current) && Number.isFinite(aoGlideRef.current)) {
      const x1 = xOf(qGlideRef.current);
      const x2 = xOf(aoGlideRef.current);
      if (g.sqiGated) {
        ctx.fillStyle = P.sqiBand;
      } else {
        const grad = ctx.createLinearGradient(x1, 0, x2, 0);
        grad.addColorStop(0, P.amberFill);
        grad.addColorStop(1, P.skyFill);
        ctx.fillStyle = grad;
      }
      ctx.fillRect(x1, padT, Math.max(1, x2 - x1), plotH);

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = P.amberLine;
      ctx.beginPath();
      ctx.moveTo(x1, padT);
      ctx.lineTo(x1, padT + plotH);
      ctx.stroke();

      ctx.strokeStyle = P.skyLine;
      ctx.beginPath();
      ctx.moveTo(x2, padT);
      ctx.lineTo(x2, padT + plotH);
      ctx.stroke();
      ctx.restore();

      const pepLabel = g.sqiGated
        ? intuitive
          ? 'Paused (noisy)'
          : 'SQI gated'
        : `${intuitive ? 'Gap' : 'PEP'} ${Math.round(ens.aoMs! - ens.qOnsetMs!)} ms`;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const lw = ctx.measureText(pepLabel).width;
      const rightReserve = 82;
      const maxBadgeX = Math.max(padL + 4, width - padR - rightReserve - lw);
      const badgeX = Math.min(maxBadgeX, Math.max(padL + 4, (x1 + x2) / 2 - lw / 2));
      ctx.fillStyle = g.sqiGated ? P.amber : P.text;
      ctx.fillText(pepLabel, badgeX, padT - 7);
    }

    // Faint individual bandpassed SCG beats (clipped to SCG lane)
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, laneDivY + 2, plotW, padT + plotH - laneDivY - 2);
    ctx.clip();
    ctx.lineWidth = 1;
    ctx.strokeStyle = P.skyGhost;
    for (let bIdx = 0; bIdx < ens.recentScg.length; bIdx++) {
      const b = ens.recentScg[bIdx];
      ctx.beginPath();
      for (let i = 0; i < n && i < b.length; i++) {
        const y = scgMid - (b[i] / maxS) * chH;
        if (i === 0) ctx.moveTo(xs[i], y);
        else ctx.lineTo(xs[i], y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Smooth Monotone Spline: ECG ensemble
    ctx.save();
    ctx.globalAlpha = g.sqiGated || g.isStale ? 0.58 : 0.96;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ecgYs, n, false);
    ctx.strokeStyle = P.amber;
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // Smooth Monotone Spline: SCG ensemble
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, scgYs, n, false);
    ctx.strokeStyle = P.sky;
    ctx.lineWidth = 1.95;
    ctx.stroke();
    ctx.restore();

    // Fiducial dots (Q-onset & AO) with crisp contrast ring
    const drawDot = (x: number, y: number, fill: string) => {
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = P.markerRing;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };
    if (ens.qOnsetMs !== null && Number.isFinite(qGlideRef.current)) {
      const qi = Math.max(0, Math.min(n - 1, Math.round((qGlideRef.current + SPARK_EPOCH_PRE_MS) / SPARK_GRID_MS)));
      drawDot(xOf(qGlideRef.current), ecgYs[qi], P.amber);
    }
    if (ens.aoMs !== null && Number.isFinite(aoGlideRef.current)) {
      const ai = Math.max(0, Math.min(n - 1, Math.round((aoGlideRef.current + SPARK_EPOCH_PRE_MS) / SPARK_GRID_MS)));
      drawDot(xOf(aoGlideRef.current), scgYs[ai], P.sky);
    }

    // Non-overlapping lane legends & right-side mode tag
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = P.amber;
    ctx.fillText(
      intuitive ? 'SPARK · electrical' : `ECG · ${ens.beats}-beat avg${ens.qOnsetMs !== null ? ' · Q' : ''}`,
      padL + 2,
      padT + 11
    );
    ctx.fillStyle = P.sky;
    ctx.fillText(
      intuitive ? 'THUD · valve opening' : `SCG Z (5-35 Hz) · ${ens.beats}-beat avg · AO`,
      padL + 2,
      laneDivY + 13
    );

    const statusTag = isFrozenNow
      ? intuitive
        ? 'Paused'
        : 'FROZEN'
      : g.sqiGated
        ? 'SQI GATED'
        : g.isStale
          ? 'STALE'
          : g.hwClockLocked
            ? 'H10 CRYSTAL'
            : g.isSimulating
              ? 'SIM MODEL'
              : '';
    if (statusTag) {
      ctx.textAlign = 'right';
      ctx.fillStyle = g.sqiGated ? P.amber : g.hwClockLocked ? P.teal : P.muted;
      ctx.fillText(statusTag, width - padR - 2, padT - 7);
      ctx.textAlign = 'left';
    }

    // Interactive Hover Crosshair Inspection
    const hover = ensembleHoverRef.current;
    if (hover && hover.x >= padL && hover.x <= width - padR && hover.y >= padT && hover.y <= padT + plotH) {
      const hoverMs = ((hover.x - padL) / plotW) * spanMs - SPARK_EPOCH_PRE_MS;
      const idx = Math.max(0, Math.min(n - 1, Math.round((hoverMs + SPARK_EPOCH_PRE_MS) / SPARK_GRID_MS)));
      const hx = xs[idx];
      const tMs = EPOCH_TIMES_MS[idx];

      ctx.save();
      ctx.strokeStyle = P.muted;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      drawDot(hx, ecgYs[idx], P.amber);
      drawDot(hx, scgYs[idx], P.sky);

      const inPep =
        ens.qOnsetMs !== null && ens.aoMs !== null && tMs >= ens.qOnsetMs && tMs <= ens.aoMs;
      const line1 = `t ${tMs >= 0 ? '+' : ''}${Math.round(tMs)} ms${inPep ? (intuitive ? ' · inside gap' : ' · inside PEP') : ''}`;
      const line2 = `ECG ${ecgFluid.values[idx].toFixed(2)} mV · SCG ${(scgFluid.values[idx] * 1000).toFixed(1)} mG`;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 14;
      const th = 32;
      const tx = hx + tw + 10 > width - padR ? hx - tw - 8 : hx + 8;
      const ty = Math.max(padT + 14, Math.min(padT + plotH - th - 4, hover.y - th / 2));

      ctx.fillStyle = P.tooltipBg;
      ctx.strokeStyle = P.tooltipBorder;
      ctx.lineWidth = 1;
      fillStrokeRoundedBox(ctx, tx, ty, tw, th, 6);

      ctx.fillStyle = P.text;
      ctx.fillText(line1, tx + 7, ty + 13);
      ctx.fillStyle = P.muted;
      ctx.fillText(line2, tx + 7, ty + 25);
      ctx.restore();
    }
  }, []);

  // ---- 60 fps Live Dual-Channel Wipe Scope ----
  const drawLive = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { frozen: snap, palette: P, lens: activeLens } = drawStateRef.current;
    const intuitive = activeLens === 'INTUITIVE';
    const isFrozenNow = Boolean(snap);

    ctx.fillStyle = P.canvasBg;
    ctx.fillRect(0, 0, width, height);

    const sweepMs = 4000;
    const now = snap ? snap.now : Date.now();
    const midY = height / 2;
    const ecgMid = height * 0.27;
    const scgMid = height * 0.75;

    ctx.strokeStyle = P.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    const ecgRaw = snap ? snap.ecg : ecgBuffer.current || [];
    const accRaw = snap ? snap.acc : accBuffer.current || [];
    const start = now - sweepMs;

    // Single-pass stats for ECG and SCG Z (zero duplicate loops)
    let peakEcg = 0.25;
    for (let i = 0; i < ecgRaw.length; i++) {
      const p = ecgRaw[i];
      if (p.i >= start && p.i <= now) {
        const av = Math.abs(p.v);
        if (av > peakEcg) peakEcg = av;
      }
    }

    let zSum = 0;
    let zCnt = 0;
    for (let i = 0; i < accRaw.length; i++) {
      const p = accRaw[i];
      if (p.t >= start && p.t <= now && Number.isFinite(p.z)) {
        zSum += p.z;
        zCnt++;
      }
    }
    const zMean = zCnt > 0 ? zSum / zCnt : 0;
    const unit = Math.abs(zMean) > 20 ? 1 / 1000 : 1;
    let peakScg = 0.02;
    for (let i = 0; i < accRaw.length; i++) {
      const p = accRaw[i];
      if (p.t >= start && p.t <= now && Number.isFinite(p.z)) {
        const av = Math.abs((p.z - zMean) * unit);
        if (av > peakScg) peakScg = av;
      }
    }

    // Smooth breathing gains (fast rise to prevent clipping, calm fall)
    const g = scopeGainRef.current;
    if (isFrozenNow) {
      g.ecg = peakEcg;
      g.scg = peakScg;
    } else {
      g.ecg = glide(g.ecg, peakEcg, peakEcg > g.ecg ? 6.0 : 1.5, dt);
      g.scg = glide(g.scg, peakScg, peakScg > g.scg ? 6.0 : 1.5, dt);
    }

    const cursorX = ((now % sweepMs) / sweepMs) * width;
    const xOfT = (t: number) => ((t % sweepMs) / sweepMs) * width;

    const drawWipe = (pts: { t: number; y: number }[], color: string) => {
      ctx.beginPath();
      let prevX = -1;
      for (let i = 0; i < pts.length; i++) {
        const x = xOfT(pts[i].t);
        if (prevX < 0 || x < prevX) ctx.moveTo(x, pts[i].y);
        else ctx.lineTo(x, pts[i].y);
        prevX = x;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.7;
      ctx.stroke();
    };

    const ecgPts: { t: number; y: number }[] = [];
    for (let i = 0; i < ecgRaw.length; i++) {
      const p = ecgRaw[i];
      if (p.i >= start && p.i <= now) {
        ecgPts.push({ t: p.i, y: ecgMid - (p.v / Math.max(0.1, g.ecg)) * height * 0.19 });
      }
    }
    if (ecgPts.length >= 2) {
      drawWipe(ecgPts, P.amber);
    } else {
      ctx.fillStyle = P.muted;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        intuitive ? 'Waiting for the electrical signal...' : 'Awaiting raw ECG...',
        width / 2,
        ecgMid + 4
      );
      ctx.textAlign = 'left';
    }

    const accPts: { t: number; y: number }[] = [];
    for (let i = 0; i < accRaw.length; i++) {
      const p = accRaw[i];
      if (p.t >= start && p.t <= now && Number.isFinite(p.z)) {
        accPts.push({
          t: p.t,
          y: scgMid - (((p.z - zMean) * unit) / Math.max(0.01, g.scg)) * height * 0.19
        });
      }
    }
    if (accPts.length >= 2) {
      drawWipe(accPts, P.sky);
    } else {
      ctx.fillStyle = P.muted;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        intuitive ? 'Waiting for the chest motion signal...' : 'Awaiting chest accelerometer (SCG Z)...',
        width / 2,
        scgMid + 4
      );
      ctx.textAlign = 'left';
    }

    // Wipe erase bar + subtle cursor line
    ctx.fillStyle = P.canvasBg;
    ctx.fillRect(cursorX + 1, 0, Math.min(16, Math.max(0, width - cursorX)), height);
    if (!isFrozenNow && (ecgPts.length >= 2 || accPts.length >= 2)) {
      ctx.strokeStyle = P.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cursorX, 0);
      ctx.lineTo(cursorX, height);
      ctx.stroke();
    }

    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = P.amber;
    ctx.fillText(
      intuitive
        ? `Spark · electrical signal${snap ? ' · paused' : ''}`
        : `CH1 · ECG (mV) · 4.0 s${snap ? ' · FROZEN' : ''}`,
      10,
      14
    );
    ctx.fillStyle = P.sky;
    ctx.fillText(intuitive ? 'Thud · chest motion' : 'CH2 · SCG Z (g)', 10, midY + 14);
  }, [ecgBuffer, accBuffer]);

  // ---- 60 fps Fluid 5-Minute Trend Canvas ----
  const drawTrend = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      smoothedTrend: pts,
      baseline: base,
      frozen: snap,
      palette: P,
      lens: activeLens
    } = drawStateRef.current;

    const intuitive = activeLens === 'INTUITIVE';
    const isFrozenNow = Boolean(snap);

    ctx.fillStyle = P.canvasBg;
    ctx.fillRect(0, 0, width, height);

    const now = snap ? snap.now : Date.now();
    const spanMs = 5 * 60 * 1000;
    const t0 = now - spanMs;
    const padL = 8;
    const padR = 46;
    const padT = 8;
    const padB = 10;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(12, height - padT - padB);

    const visible: TrendPoint[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].t >= t0) visible.push(pts[i]);
    }

    if (visible.length < 2) {
      ctx.fillStyle = P.muted;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        intuitive
          ? 'Your 5-minute trend builds as clean heartbeats arrive'
          : 'Five-minute PEP trend builds as clean ensembles accumulate',
        width / 2,
        height / 2 + 3
      );
      ctx.textAlign = 'left';
      return;
    }

    let rawLo = Infinity;
    let rawHi = -Infinity;
    for (let i = 0; i < visible.length; i++) {
      const v = visible[i].pep;
      if (v < rawLo) rawLo = v;
      if (v > rawHi) rawHi = v;
    }
    if (base) {
      rawLo = Math.min(rawLo, base.mean - base.sd * 1.5);
      rawHi = Math.max(rawHi, base.mean + base.sd * 1.5);
    }
    if (rawHi - rawLo < 20) {
      const c = (rawHi + rawLo) / 2;
      rawLo = c - 10;
      rawHi = c + 10;
    }

    if (!Number.isFinite(trendLoRef.current) || !Number.isFinite(trendHiRef.current) || isFrozenNow) {
      trendLoRef.current = rawLo;
      trendHiRef.current = rawHi;
    } else {
      trendLoRef.current = glide(trendLoRef.current, rawLo, 4.5, dt);
      trendHiRef.current = glide(trendHiRef.current, rawHi, 4.5, dt);
    }

    const lo = trendLoRef.current;
    const hi = Math.max(lo + 16, trendHiRef.current);
    const yOf = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * plotH;
    const xOf = (t: number) => padL + ((t - t0) / spanMs) * plotW;

    // Personal / Demo resting corridor (±1 SD)
    if (base) {
      const yTop = Math.max(padT, yOf(base.mean + base.sd));
      const yBot = Math.min(padT + plotH, yOf(base.mean - base.sd));
      if (yBot > yTop) {
        ctx.fillStyle = P.tealBand;
        ctx.fillRect(padL, yTop, plotW, yBot - yTop);
      }
      const yMean = yOf(base.mean);
      if (yMean >= padT && yMean <= padT + plotH) {
        ctx.save();
        ctx.strokeStyle = P.tealLine;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, yMean);
        ctx.lineTo(padL + plotW, yMean);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Build ascending screen-space coordinates for monotone spline
    const n = visible.length;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = xOf(visible[i].t);
      ys[i] = yOf(visible[i].pep);
    }

    // Subtle shaded area under trend spline
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n, false);
    ctx.lineTo(xs[n - 1], padT + plotH);
    ctx.lineTo(xs[0], padT + plotH);
    ctx.closePath();
    ctx.fillStyle = P.amberFill;
    ctx.fill();

    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n, false);
    ctx.strokeStyle = P.amber;
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Right margin Y scale labels
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(hi)} ms`, width - 4, padT + 7);
    ctx.fillText(`${Math.round(lo)} ms`, width - 4, height - 4);
    ctx.textAlign = 'left';
    ctx.fillText('5 min', padL, height - 3);

    // Hover crosshair inspection on 5-minute trend
    const hover = trendHoverRef.current;
    if (hover && hover.x >= padL && hover.x <= padL + plotW && hover.y >= 0 && hover.y <= height) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(xs[i] - hover.x);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const pt = visible[bestIdx];
      const hx = xs[bestIdx];
      const hy = ys[bestIdx];
      const agoSec = Math.max(0, Math.round((now - pt.t) / 1000));
      const agoLabel = agoSec < 60 ? `-${agoSec}s` : `-${Math.floor(agoSec / 60)}m${agoSec % 60}s`;
      const deltaTxt = base
        ? ` (${pt.pep - base.mean >= 0 ? '+' : ''}${Math.round(pt.pep - base.mean)} ms)`
        : '';
      const label = `${Math.round(pt.pep)} ms${deltaTxt} · ${agoLabel}`;

      ctx.save();
      ctx.strokeStyle = P.muted;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = P.amber;
      ctx.fill();

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(label).width + 12;
      const tx = hx + tw + 8 > padL + plotW ? Math.max(padL, hx - tw - 6) : hx + 6;
      const ty = 4;
      ctx.fillStyle = P.tooltipBg;
      ctx.strokeStyle = P.tooltipBorder;
      fillStrokeRoundedBox(ctx, tx, ty, tw, 18, 5);
      ctx.fillStyle = P.text;
      ctx.fillText(label, tx + 6, ty + 12);
      ctx.restore();
    }
  }, []);

  // ---- Tri-Lens Copy ----
  const calibRemainingSec = calibActive
    ? Math.max(0, Math.ceil((CALIBRATION_MS - calibElapsedMs) / 1000))
    : 0;

  const driveLabel = (() => {
    if (gate.phase === 'UNAVAILABLE') {
      if (gate.sourceMode === 'BLE_HRM_RR_ONLY') {
        return isIntuitive ? 'RR-only strap' : 'BLE HRM (No ECG/ACC)';
      }
      if (gate.sourceMode === 'ECG_ONLY') {
        return isIntuitive ? 'Needs chest motion' : 'Awaiting SCG ACC';
      }
      if (gate.sourceMode === 'ACC_ONLY') {
        return isIntuitive ? 'Needs ECG signal' : 'Awaiting Raw ECG';
      }
      return isIntuitive ? 'Waiting for strap' : 'Standby';
    }
    if (gate.phase === 'SQI_GATED') {
      return isIntuitive ? 'Noisy signal (paused)' : 'SQI Gated';
    }
    if (gate.phase === 'STALE') {
      return isIntuitive ? 'Signal paused' : 'Stream Stale';
    }
    if (gate.phase === 'WARMUP') {
      return isIntuitive
        ? `Warming up (${gate.warmupBeats}/${SPARK_MIN_BEATS})`
        : `Acquiring (${gate.warmupBeats}/${SPARK_MIN_BEATS})`;
    }
    const rel = zScore !== null;
    if (isIntuitive) {
      return driveKey === 'UP'
        ? 'Revved up'
        : driveKey === 'DEEP'
          ? 'Calm and unhurried'
          : 'Steady';
    }
    if (rel) {
      return driveKey === 'UP'
        ? 'Sympathetic up-shift'
        : driveKey === 'DEEP'
          ? 'Longer than your rest'
          : 'Near your rest';
    }
    return driveKey === 'UP'
      ? 'Short PEP (high drive)'
      : driveKey === 'DEEP'
        ? 'Long PEP (low drive)'
        : 'Typical resting range';
  })();

  const sqiReasonTitle = (() => {
    if (isIntuitive) return 'Noisy signal — gap updates and calibration paused';
    switch (gate.sqiReason) {
      case 'EPOCH_REJECTED':
        return 'SQI Gate Active — Epoch Rejected';
      case 'RR_ARTIFACT_RATE':
        return 'SQI Gate Active — RR Artifact Rate > 20%';
      case 'BEAT_REJECTION':
        return 'SQI Gate Active — Beat / Motion Rejection > 20%';
      case 'LOW_ENSEMBLE_QUALITY':
        return `SQI Gate Active — Ensemble Morphology Quality < ${SPARK_MIN_QUALITY}%`;
      default:
        return 'SQI Gate Active';
    }
  })();

  const qualityHint =
    gate.pepAvailable && gate.quality < SPARK_LOW_QUALITY_HINT
      ? isIntuitive
        ? 'Signal is slightly noisy. Sit still, breathe softly, and check that the chest strap is snug.'
        : 'Ensemble morphology clarity is moderate (< 55%). Remain still and confirm snug sternum strap contact.'
      : null;

  const coachingCue = (() => {
    if (calibActive) {
      if (gate.sqiGated) {
        return isIntuitive
          ? 'Calibration timer paused while signal is noisy. Sit still and breathe gently to resume.'
          : 'Rest calibration paused by SQI gate until clean beats return.';
      }
      return isIntuitive
        ? `Learning your resting rhythm (${calibSampleCount} clean averages). Sit still and breathe gently for about ${calibRemainingSec}s more.`
        : `Recording rest baseline · ${calibSampleCount} clean ensembles (Q >= ${SPARK_CALIBRATION_MIN_QUALITY}%) · ~${calibRemainingSec}s remaining.${gate.isSimulating ? ' (Demo mode: in-memory only.)' : ''}`;
    }
    if (gate.phase === 'UNAVAILABLE') {
      if (gate.sourceMode === 'BLE_HRM_RR_ONLY') {
        return isIntuitive
          ? 'Your connected strap only sends beat timing, not the raw spark and chest thud signals. Connect a Polar H10 chest strap to measure real PEP.'
          : 'Standard BLE HRM (RR-only) detected. True PEP requires synchronized raw ECG and 200 Hz chest ACC (Polar H10 PMD); no fallback PEP is fabricated.';
      }
      if (gate.sourceMode === 'ECG_ONLY') {
        return isIntuitive
          ? 'Electrical heartbeats are flowing, but the chest motion signal is missing. Both are needed to time the valve thud.'
          : 'Raw ECG stream is active without thoracic ACC/SCG. PEP stays gated until aortic opening can be detected on chest accelerometer data.';
      }
      if (gate.sourceMode === 'ACC_ONLY') {
        return isIntuitive
          ? 'Chest motion is flowing, but the electrical heartbeat signal is missing. Both are needed to time the spark.'
          : 'Chest ACC is active without raw ECG. PEP stays gated until Q-onset can be anchored on raw ECG.';
      }
      return isIntuitive
        ? 'Wear a Polar H10 chest strap snugly (or start Demo Mode) and sit still. We line up each electrical spark with the chest thud that follows it.'
        : 'Connect a Polar H10 chest strap streaming synchronized ECG + ACC (or start Demo Mode). PEP is never estimated from BLE beat-arrival clocks.';
    }
    if (gate.phase === 'SQI_GATED') {
      const pct = Math.round(gate.effectiveArtifactRate * 100);
      return isIntuitive
        ? `Too much movement or strap noise (${pct}% affected). Sit still and check strap contact while updates pause.`
        : `SQI protection active (${pct}% artifact/rejection load, Q ${gate.quality}%). Trend logging, calibration, and persistence are paused until clean beats resume.`;
    }
    if (gate.phase === 'STALE') {
      return isIntuitive
        ? 'No new heartbeat frames arrived in the last 5 seconds. Holding last view until the strap resumes.'
        : 'ECG + ACC ensemble stream stalled (> 5 s without fresh beats). Baseline saving and memory logging are suspended.';
    }
    if (gate.phase === 'WARMUP') {
      return isIntuitive
        ? `Collecting clean heartbeats (${gate.warmupBeats} of ${SPARK_MIN_BEATS}) so one wobble cannot fool the gap reading.`
        : `Warming up beat-locked ECG + SCG ensemble (${gate.warmupBeats}/${SPARK_MIN_BEATS} clean beats required before reporting PEP).`;
    }
    if (qualityHint) return qualityHint;

    const r = Math.round(gate.pepMs!);
    if (isIntuitive) {
      if (driveKey === 'UP') {
        return `Your heart is launching blood quickly (${r} ms gap). That usually reflects higher adrenaline; a few slow 6/min exhales can soften it.`;
      }
      if (driveKey === 'DEEP') {
        return `A long, unhurried ${r} ms gap. Your heart is pumping gently with low sympathetic push right now.`;
      }
      return `A steady ${r} ms gap between spark and thud. Nothing is pushing your heart hard right now.`;
    }
    const zTxt =
      zScore !== null
        ? ` (z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} vs ${gate.isSimulating ? 'demo ref' : 'rest'})`
        : ' (population range; calibrate for a personal baseline)';
    return `PEP ${r} ms${zTxt}. Shorter PEP tracks β-adrenergic inotropy and also shifts with preload and afterload, so compare against your posture-matched baseline.`;
  })();

  const headerLabel = isIntuitive ? 'Gap' : 'PEP';
  const pepDisplay = gate.pepAvailable && gate.pepMs !== null ? Math.round(gate.pepMs) : '--';
  const effectiveArtifactPct = Math.round(gate.effectiveArtifactRate * 100);

  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const subtleCardBg = isDarkMode
    ? 'bg-slate-950/55 border-slate-800/80 text-slate-300'
    : 'bg-slate-50 border-slate-200 text-slate-700';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Spark to Thud',
        empirical: 'Electromechanical Coupling (PEP)'
      }}
      subtitle={`${
        isIntuitive
          ? 'The gap between each heartbeat spark and valve thud'
          : 'ECG Q-onset -> SCG aortic opening'
      } · ${driveLabel}${gate.isSimulating && gate.hasBothRawStreams ? ' · Demo Model' : ''}${
        gate.hwClockLocked ? ' · H10 Crystal' : ''
      }${frozen ? (isIntuitive ? ' · Paused' : ' · Frozen') : ''}`}
      icon={<Zap className="w-4 h-4 text-amber-400" />}
      headerContent={
        <HeaderStatusReadout label={headerLabel} value={pepDisplay} unit="ms" accentColor={driveColor} />
      }
      audioOverride={{
        active: beatCueActive,
        onToggle: handleToggleBeatCue,
        onStop: () => sparkAudio.stop(),
        onPreempt: () => sparkAudio.stop(),
        buttonLabel: beatCueActive ? (isIntuitive ? 'Beat On' : 'Cue On') : isIntuitive ? 'Beat Audio' : 'Beat Cue',
        profileLabel: isIntuitive ? 'Spark-Thud Beat Sound' : 'Spark-Thud Beat Cue',
        tuningSummary:
          gate.pepAvailable && gate.pepMs !== null
            ? `PEP ${Math.round(gate.pepMs)} ms · L spark / R thud`
            : gate.sqiGated
              ? 'SQI Gated'
              : gate.phase === 'WARMUP'
                ? 'Warming up'
                : 'Standby'
      }}
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Feel' : 'Coupling'}
      coachingAccentColor={driveColor}
      haloAccentHex={driveColor}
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
        {/* SQI Protection Notice Banner */}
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
                <div className="font-semibold">{sqiReasonTitle}</div>
                <div className="mt-0.5 opacity-90">
                  {isIntuitive
                    ? 'Sit still, relax your shoulders, and confirm snug chest strap contact until clean beats return.'
                    : 'PEP readouts, 5-minute trend updates, baseline calibration, and persistence are suspended until signal quality recovers.'}
                </div>
              </div>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {effectiveArtifactPct > 0 ? `${effectiveArtifactPct}% artifact` : `Q ${gate.quality}%`}
            </span>
          </div>
        )}

        {/* Stale Stream Banner */}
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
                ? 'No new heartbeat data arrived in the last 5 seconds — holding last reading until the strap resumes.'
                : 'ECG + ACC stream stalled (> 5 s without fresh beats) — calibration and persistence paused.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">Stale</span>
          </div>
        )}

        {/* Honest Dual-Stream Availability Banner (BLE HRM RR-only / partial stream) */}
        {gate.phase === 'UNAVAILABLE' &&
          (gate.sourceMode === 'BLE_HRM_RR_ONLY' ||
            gate.sourceMode === 'ECG_ONLY' ||
            gate.sourceMode === 'ACC_ONLY') && (
            <div
              role="status"
              className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-950/20 text-cyan-200'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-900'
              }`}
            >
              <span className="leading-snug break-words min-w-[min(210px,100%)] flex-1">
                {gate.sourceMode === 'BLE_HRM_RR_ONLY'
                  ? isIntuitive
                    ? `${gate.deviceName} only sends beat intervals. Measuring spark-to-thud requires both raw ECG and chest motion (Polar H10).`
                    : `${gate.deviceName} (BLE HRM RR-only): PEP requires synchronized raw ECG + 200 Hz chest ACC (Polar H10 PMD). No placeholder or BLE-clock estimate is substituted.`
                  : gate.sourceMode === 'ECG_ONLY'
                    ? isIntuitive
                      ? 'Electrical ECG is active, but chest motion (SCG) is inactive. Both are required to locate the valve thud.'
                      : 'Raw ECG is streaming without chest ACC/SCG. PEP stays unavailable until SCG aortic opening is present.'
                    : isIntuitive
                      ? 'Chest motion is active, but raw ECG is inactive. Both are required to anchor the electrical spark.'
                      : 'Chest ACC is streaming without raw ECG. PEP stays unavailable until ECG Q-onset is present.'}
              </span>
              <span className="font-mono text-[10px] shrink-0 uppercase">PEP Gated</span>
            </div>
          )}

        {/* Transient Notice Banner (Mute guard / Calibration / Persistence status) */}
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

        {/* Action Strip 1: View Switch, Ensemble Size, Audio & Freeze */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<ViewMode>
                ariaLabel={isIntuitive ? 'View' : 'Spark-Thud view'}
                options={[
                  { value: 'ENSEMBLE', label: isIntuitive ? 'Averaged beat' : 'Ensemble' },
                  { value: 'LIVE', label: isIntuitive ? 'Live signal' : 'Live scope' }
                ]}
                value={view}
                onChange={setView}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<EnsembleN>
                ariaLabel={isIntuitive ? 'How many beats to average' : 'Beats averaged'}
                options={[
                  { value: 8, label: '8' },
                  { value: 12, label: '12' },
                  { value: 16, label: '16' }
                ]}
                value={ensembleN}
                onChange={setEnsembleN}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={beatCueActive}
                onClick={handleToggleBeatCue}
                icon={beatCueActive ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                label={
                  beatCueActive
                    ? isIntuitive
                      ? 'Beat sound on'
                      : 'Beat cue on'
                    : isIntuitive
                      ? 'Beat sound off'
                      : 'Beat cue off'
                }
                accent="violet"
                isDarkMode={isDarkMode}
                title={
                  isIntuitive
                    ? 'Soft spark-to-thud sound on every clean beat (off by default, respects app mute)'
                    : 'Opt-in stereo spark->thud pair on each clean beat (off by default; respects master mute)'
                }
              />
              <ActionToggleButton
                onClick={handleHearSparkThud}
                icon={<Volume2 className="w-3.5 h-3.5" />}
                label={
                  gate.pepAvailable && gate.pepMs !== null
                    ? `Hear ${Math.round(gate.pepMs)}ms`
                    : isIntuitive
                      ? 'Hear 95ms example'
                      : 'Preview 95ms'
                }
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  gate.pepAvailable
                    ? isIntuitive
                      ? 'Play your measured spark-to-thud delay once'
                      : 'Audition your measured Q->AO delay once'
                    : isIntuitive
                      ? 'Audition an example 95 ms resting spark-to-thud interval'
                      : 'Audition a reference 95 ms example interval (live PEP unavailable)'
                }
              />
              <ActionToggleButton
                active={Boolean(frozen)}
                onClick={toggleFreeze}
                icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Action Strip 2: Stream Telemetry Status + Unified Breath Pacer Linkage */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className={`text-[11px] font-mono leading-snug break-words min-w-0 ${mutedText}`}>
            {gate.isRealHardware
              ? isIntuitive
                ? `Polar H10 live · ${gate.beatsUsed} beats averaged${gate.hwClockLocked ? ' · crystal synced' : ''}`
                : `Polar H10 PMD · ECG ${gate.ecgSampleRateHz || 130} Hz + ACC ${gate.accSampleRateHz || 200} Hz${
                    gate.hwClockLocked ? ' · hwT locked' : ''
                  }`
              : gate.isSimulating && gate.hasBothRawStreams
                ? isIntuitive
                  ? `Demo model active · ${gate.beatsUsed} simulated beats (not saved)`
                  : `Simulated ECG + SCG model · ${gate.beatsUsed} beats · persistence locked`
                : `${gate.deviceName} · ${driveLabel}`}
            {effectiveRespBpm !== null && (
              <span className="ml-2 tabular-nums">
                · {isIntuitive ? 'Breath' : 'Resp'} {effectiveRespBpm.toFixed(1)}/min
              </span>
            )}
          </div>

          {hasPacerControl && (
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {linkedPacerRunning ? (
                <>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
                      isDarkMode
                        ? 'border-teal-500/35 bg-teal-950/25 text-teal-300'
                        : 'border-teal-400 bg-teal-50 text-teal-800'
                    }`}
                  >
                    {isIntuitive ? 'Breath guide' : 'Pacer'}
                    {linkedPhaseLabel ? ` · ${linkedPhaseLabel}` : ''}
                    {linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''}
                  </span>
                  <ActionToggleButton
                    active
                    onClick={handleStopLinkedPacer}
                    icon={<Square className="w-3 h-3" />}
                    label={isIntuitive ? 'Stop guide' : 'Stop Pacer'}
                    accent="rose"
                    isDarkMode={isDarkMode}
                  />
                </>
              ) : (
                <ActionToggleButton
                  onClick={handleStartCalmBreath}
                  icon={<Wind className="w-3.5 h-3.5" />}
                  label={isIntuitive ? 'Slow 6/min breath' : 'Pace 6.0/min'}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Start the main breathing guide at 6 slow breaths per minute to watch your gap lengthen'
                      : 'Link to the unified Breath Pacer at 6.0 breaths/min (42/58 exhale bias) to probe sympathetic PEP lengthening'
                  }
                />
              )}
            </div>
          )}
        </div>

        {/* Primary 60 fps Fluid Canvas Stage (Ensemble or Live Scope) */}
        <div
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onMouseMove={e => {
            if (view !== 'ENSEMBLE') return;
            const rect = e.currentTarget.getBoundingClientRect();
            ensembleHoverRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
            if (frozen) setHoverTick(t => t + 1);
          }}
          onMouseLeave={() => {
            ensembleHoverRef.current = null;
            if (frozen) setHoverTick(t => t + 1);
          }}
        >
          {view === 'ENSEMBLE' ? (
            <CanvasStage
              mode={frozen ? 'ondemand' : 'continuous'}
              maxFps={60}
              redrawKey={`${shownEnsemble?.version ?? 0}-${gate.phase}-${gate.sqiGated}-${isDarkMode}-${lens}-${Boolean(frozen)}-${frozen ? hoverTick : 0}`}
              onDraw={drawEnsemble}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Your averaged heartbeat showing electrical spark and chest thud after it'
                  : 'Beat-locked averaged ECG and zero-phase bandpassed SCG with Q-onset and aortic-opening markers'
              }
            />
          ) : (
            <CanvasStage
              mode={frozen ? 'ondemand' : 'continuous'}
              maxFps={60}
              redrawKey={`${Boolean(frozen)}-${isDarkMode}-${lens}`}
              onDraw={drawLive}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Live electrical and chest motion signals'
                  : 'Live 60 fps ECG and seismocardiogram Z-axis wipe oscilloscope'
              }
            />
          )}
        </div>

        {/* Telemetry Metric Grid with Explicit Provenance Tags */}
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label={isIntuitive ? 'Spark -> Thud gap' : 'PEP (Q -> AO)'}
            value={pepDisplay}
            unit="ms"
            provenance={directProv}
            tooltip={
              gate.isRealHardware
                ? 'Measured directly from beat-locked Polar H10 ECG Q-onset to SCG Z aortic opening.'
                : 'Model / simulator telemetry or unavailable stream; real Polar H10 ECG + ACC required for MEASURED provenance.'
            }
            sublabel={
              gate.phase === 'UNAVAILABLE'
                ? isIntuitive
                  ? 'Needs ECG + motion'
                  : 'Dual ECG + ACC required'
                : gate.phase === 'SQI_GATED'
                  ? isIntuitive
                    ? 'Paused (noisy)'
                    : 'Paused by SQI gate'
                  : gate.phase === 'STALE'
                    ? 'Stream stale'
                    : gate.phase === 'WARMUP'
                      ? isIntuitive
                        ? `Warming up (${gate.warmupBeats}/${SPARK_MIN_BEATS})`
                        : `Warmup ${gate.warmupBeats}/${SPARK_MIN_BEATS} beats`
                      : gate.isSimulating
                        ? isIntuitive
                          ? 'Simulated beat gap'
                          : 'Simulator Q-onset -> AO'
                        : isIntuitive
                          ? 'Electrical spark to valve open'
                          : 'Q-onset to aortic opening'
            }
            accentColor={driveColor}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={
              isIntuitive
                ? 'Compared with rest'
                : zScore !== null
                  ? gate.isSimulating
                    ? 'vs. Demo Ref (z)'
                    : 'vs. Rest (z)'
                  : 'R -> AO'
            }
            value={
              zScore !== null
                ? isIntuitive
                  ? zScore <= -1.5
                    ? 'Quicker'
                    : zScore >= 1.5
                      ? 'Slower'
                      : 'Usual'
                  : `${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}`
                : isIntuitive
                  ? activeBaseline
                    ? '--'
                    : 'Not set'
                  : gate.rAoMs !== null
                    ? Math.round(gate.rAoMs)
                    : '--'
            }
            unit={zScore === null && !isIntuitive && gate.rAoMs !== null ? 'ms' : undefined}
            provenance={directProv}
            sublabel={
              activeBaseline
                ? isIntuitive
                  ? `${gate.isSimulating ? 'Demo ref' : 'Your rest'}: ~${Math.round(activeBaseline.mean)} ms`
                  : `${gate.isSimulating ? 'Demo' : 'Rest'} ${Math.round(activeBaseline.mean)} ± ${Math.round(activeBaseline.sd)} ms`
                : isIntuitive
                  ? 'Tap "Learn my rest"'
                  : 'Reads ~20–40 ms below Q->AO PEP'
            }
            accentColor={driveColor}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={isIntuitive ? 'Share of each beat' : 'PEP / RR'}
            value={gate.pepRrPct !== null ? gate.pepRrPct.toFixed(1) : '--'}
            unit="%"
            provenance={cycleProv}
            sublabel={
              gate.meanRrMs > 0
                ? isIntuitive
                  ? `Beat lasts ${Math.round(gate.meanRrMs)} ms`
                  : `Mean RR ${Math.round(gate.meanRrMs)} ms`
                : isIntuitive
                  ? 'Waiting for beats'
                  : 'Awaiting beat window'
            }
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={isIntuitive ? 'Signal clarity' : 'Ensemble quality'}
            value={gate.hasBothRawStreams && gate.beatsUsed > 0 ? gate.quality : '--'}
            unit="%"
            provenance={directProv}
            sublabel={
              gate.hasBothRawStreams
                ? `${gate.beatsUsed} beats${gate.rejectedRecent > 0 ? ` · ${gate.rejectedRecent} skipped` : ''}`
                : isIntuitive
                  ? 'Awaiting sensors'
                  : 'No active ensemble'
            }
            accentColor={
              gate.sqiGated
                ? palette.amber
                : gate.quality >= 70
                  ? palette.teal
                  : gate.quality >= 50
                    ? palette.amber
                    : palette.slate
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Five-Minute PEP Trend + Calibration & Hardware-Only Logging Controls */}
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className={`text-[11px] font-medium leading-snug break-words min-w-0 ${mutedText}`}>
              {isIntuitive ? 'Last 5 minutes' : 'PEP trend · rolling median'}
              {slope !== null && (
                <span className="ml-2 tabular-nums font-mono" style={{ color: palette.slate }}>
                  {isIntuitive
                    ? Math.abs(slope) < 1
                      ? '· holding steady'
                      : slope > 0
                        ? '· settling down'
                        : '· speeding up'
                    : `· ${slope >= 0 ? '+' : ''}${slope.toFixed(1)} ms/min`}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <ActionToggleButton
                active={calibActive}
                onClick={toggleCalibration}
                icon={<Target className="w-3.5 h-3.5" />}
                label={
                  calibActive
                    ? isIntuitive
                      ? `Learning ${calibRemainingSec}s · Cancel`
                      : `Calibrating ${calibRemainingSec}s · Cancel`
                    : gate.isSimulating
                      ? demoBaseline
                        ? 'Recalibrate demo ref'
                        : 'Demo ref (60s, unsaved)'
                      : hardwareBaseline
                        ? isIntuitive
                          ? 'Relearn my rest'
                          : 'Recalibrate rest'
                        : isIntuitive
                          ? 'Learn my rest (1 min)'
                          : 'Calibrate rest (60s)'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                disabled={!calibActive && !gate.canCalibrate}
                title={
                  gate.isSimulating
                    ? 'Captures an in-memory session reference only — never writes to localStorage during Demo Mode'
                    : isIntuitive
                      ? 'Sit still for a minute so readings compare with your own normal Polar H10 baseline'
                      : 'Record a 60 s clean resting baseline (persisted to localStorage only on live Polar H10 hardware)'
                }
              />

              {activeBaseline && !calibActive && (
                <ActionToggleButton
                  onClick={handleClearBaseline}
                  label={
                    gate.isSimulating
                      ? 'Clear demo ref'
                      : isIntuitive
                        ? 'Forget my rest'
                        : 'Clear baseline'
                  }
                  accent="rose"
                  isDarkMode={isDarkMode}
                />
              )}

              <ActionToggleButton
                onClick={logToMemory}
                icon={logged ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                label={
                  logged
                    ? 'Saved'
                    : gate.isSimulating
                      ? 'Demo (not saved)'
                      : isIntuitive
                        ? 'Save to history'
                        : 'Log to Memory'
                }
                accent="cyan"
                isDarkMode={isDarkMode}
                disabled={!gate.canLogToMemory}
                title={
                  gate.isSimulating
                    ? 'Simulator sessions are never saved to real Coherence Memory'
                    : !gate.isRealHardware
                      ? 'Connect a Polar H10 chest strap streaming ECG + ACC to log real PEP snapshots'
                      : gate.sqiGated
                        ? 'Logging is paused while SQI gate is active'
                        : isIntuitive
                          ? 'Save this resting spark-to-thud reading to your history'
                          : 'Save this clean Polar H10 PEP snapshot to Coherence Memory'
                }
              />
            </div>
          </div>

          <div
            className={`w-full h-20 rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
            onMouseMove={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              trendHoverRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
              if (frozen) setHoverTick(t => t + 1);
            }}
            onMouseLeave={() => {
              trendHoverRef.current = null;
              if (frozen) setHoverTick(t => t + 1);
            }}
          >
            <CanvasStage
              mode={frozen ? 'ondemand' : 'continuous'}
              maxFps={60}
              redrawKey={`${smoothedTrend.length}-${smoothedTrend[smoothedTrend.length - 1]?.t ?? 0}-${activeBaseline?.timestamp ?? 0}-${isDarkMode}-${lens}-${Boolean(frozen)}-${frozen ? hoverTick : 0}`}
              onDraw={drawTrend}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Your spark-to-thud gap over the last 5 minutes'
                  : 'Five-minute PEP trend with resting baseline corridor'
              }
            />
          </div>
        </div>

        {/* Weissler Systolic Contractility Model Strip (Explicit MODEL Provenance + Dual-Lens Parity) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border px-3 py-2 text-xs font-mono tabular-nums min-w-0 ${subtleCardBg}`}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <span className={`text-[10px] uppercase tracking-wider font-semibold ${mutedText}`}>
              {isIntuitive ? 'Pump Strength Estimate' : 'Systolic Contractility Index'}
            </span>
            <span
              title="LVET is estimated from heart rate using the Weissler regression (413 - 1.7 * HR), not directly measured."
              className={`inline-flex items-center gap-1 text-[9px] uppercase tracking-wider ${
                isDarkMode ? 'text-cyan-400/90' : 'text-cyan-700'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 opacity-85" aria-hidden="true" />
              {modelProv}
            </span>
            <span className={`leading-snug break-words ${mutedText}`}>
              {isIntuitive ? 'Gap' : 'PEP'}{' '}
              {gate.pepAvailable && gate.pepMs !== null ? `${Math.round(gate.pepMs)} ms` : '--'} ·{' '}
              {isIntuitive ? 'Est. push' : 'Est. LVET (Weissler)'}{' '}
              {weissler.lvetEstMs !== null ? `${Math.round(weissler.lvetEstMs)} ms` : '--'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <span className={`text-[10px] uppercase ${mutedText}`}>
              {isIntuitive ? 'Gap / Est. Push' : 'PEP / Est. LVET'}
            </span>
            <span
              className={`font-semibold ${
                weissler.pepLvetRatio === null
                  ? mutedText
                  : weissler.state === 'PROLONGED'
                    ? isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                    : isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
              }`}
            >
              {weissler.pepLvetRatio !== null ? weissler.pepLvetRatio.toFixed(2) : '--'}
            </span>
            <span className={`text-[10px] ${mutedText}`}>
              {isIntuitive
                ? '(typical rest 0.28–0.40)'
                : '(HR-regressed LVET · ref 0.28–0.40)'}
            </span>
          </div>
        </div>

        {/* Tri-Lens Scientific Panel */}
        <DualLensPanel
          laymanTitle="The split-second gap between spark and thud"
          laymanBody="Each beat starts with an electrical 'go' signal (the spark). A moment later the aortic valve snaps open and blood launches out (the thud). Adrenaline shortens that gap; calm lengthens it. We average clean heartbeats from both the electrical and chest-motion signals so one wobble cannot fool the reading."
          laymanTakeaway="Calibrate once while relaxed on a real Polar H10 chest strap, then watch whether slow exhales lengthen your gap relative to your own normal."
          classicalTitle="Pre-Ejection Period (Sympathetic Inotropy)"
          classicalBody="R-peaks are detected on raw ECG and aligned with thoracic SCG Z-axis epochs (-120 to +420 ms) on a 2 ms grid using the Polar H10 shared onboard crystal clock when available. Ectopic (ΔRR > 25%) and motion-corrupted beats are rejected, then remaining beats are ensemble-averaged and zero-phase 5–35 Hz Butterworth bandpassed. Q-onset is found via slope-threshold walk-back before R; aortic opening (AO) is the dominant systolic SCG peak 40–210 ms after R. PEP is strictly gated whenever either raw stream is missing or SQI fails—never substituted with a 50 ms fallback."
          classicalFormula="PEP = t(SCG_AO) − t(ECG_Q-onset)   ·   R→AO ≈ PEP − QR   ·   Est. LVET = 413 − 1.7·HR   [typical rest PEP: 80–120 ms]"
          frontierTitle="Electromechanical Transduction Bridge"
          frontierBody="The spark-to-thud interval measures the time required for myocardial depolarization to become helical ventricular torsion and chamber pressure exceeding aortic diastolic pressure. Normalized by cycle length (PEP/RR) and tracked alongside slow-exhale vagal pacing, it captures moment-to-moment excitation-contraction coupling without fabricating readings when mechanical or electrical channels drop."
          frontierCitation="Cacioppo et al. (1994) Psychophysiology; Inan et al. (2015) IEEE JBHI — SCG ensemble averaging; Weissler et al. (1968)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
