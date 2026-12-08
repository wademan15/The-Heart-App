import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  Headphones,
  Layers,
  Pause,
  Play,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import {
  BreathPhase,
  CarrierWaveMetrics,
  HemodynamicMetrics,
  HvmbMetrics,
  SeismicMetrics
} from '../../types';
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
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  WaveformFluid,
  detectSampleShift,
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { breathSessionBridge, DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { readPpgWindow } from '../../services/ppgBus';
import { bioinfoCarrierAudio } from '../../services/bioinfo_carrierAudio';
import {
  BEAT_STALE_MS,
  BeatRecord,
  CarrierBaselineSnapshot,
  ChannelId,
  ChannelProvenance,
  ECG_STALE_MS,
  MAX_BEATS,
  MIN_BEATS_FOR_STATS,
  PPG_STALE_MS,
  PlayheadState,
  SCG_STALE_MS,
  SCOPE_WINDOW_MS,
  SourceMode,
  TimelineMarkInput,
  buildBioinfoCarrierCsv,
  canPersistHardwareBaseline,
  clamp,
  computeOverallCouplingStability,
  computeRobustBounds,
  computeStabilityMatrix,
  computeTimingStats,
  createPlayheadState,
  evalModeledTorsionAt,
  evalSchematicEcgAt,
  evaluateChannelStates,
  evaluateSqiGate,
  findWeakestChannel,
  finiteNum,
  highPassScg,
  layoutTimelineMarks,
  resolveLinkedBreathPacer,
  resolveSourceMode,
  stepPlayhead
} from '../../services/bioinfo_carrierDsp';

export interface BioinfoCarrierModuleProps {
  id: string;
  index: number;
  hvmb: HvmbMetrics;
  carrier: CarrierWaveMetrics;
  seismic: SeismicMetrics;
  hemo: HemodynamicMetrics;
  bpm: number;
  coherenceScore: number;
  /** Timestamp of the most recent detected R-peak (same clock across beats). */
  lastBeatTime?: number;
  /** Optional raw 130 Hz ECG sample buffer for plotting measured ECG on Lane 1. */
  ecgBuffer?: React.MutableRefObject<{ i: number; v: number; hwT?: number }[]>;
  /** Optional raw 130/200 Hz 3-axis ACC sample buffer for shared-timebase 60 fps SCG on Lane 2. */
  accBuffer?: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  /** Optional Gold-Standard SQI, hardware provenance, and unified Breath Pacer props. */
  isConnected?: boolean;
  isSimulating?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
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
  chestRespBpm?: number;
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

interface ChannelMeta {
  id: ChannelId;
  short: string;
  intuitive: string;
  darkColor: string;
  lightColor: string;
}

const CHANNELS: ChannelMeta[] = [
  {
    id: 'ecg',
    short: 'ECG',
    intuitive: 'Electrical spark',
    darkColor: '#22d3ee',
    lightColor: '#0891b2'
  },
  {
    id: 'scg',
    short: 'SCG',
    intuitive: 'Chest thump',
    darkColor: '#34d399',
    lightColor: '#059669'
  },
  {
    id: 'torsion',
    short: 'TORSION',
    intuitive: 'Heart twist',
    darkColor: '#fbbf24',
    lightColor: '#d97706'
  },
  {
    id: 'ppg',
    short: 'PPG',
    intuitive: 'Fingertip pulse',
    darkColor: '#f472b6',
    lightColor: '#db2777'
  }
];

const ALL_ON: Record<ChannelId, boolean> = {
  ecg: true,
  scg: true,
  torsion: true,
  ppg: true
};

const BASELINE_STORAGE_KEY = 'heart.bioinfo_carrier.baseline.v1';
const RESONANT_PACER_BPM = 6.0;
const RESONANT_INHALE_FRAC = 0.42;
const SPLINE_COLS = 180;
const NATIVE_FLUID_COLS = 220;

interface FrozenScopeSnapshot {
  capturedAtPerf: number;
  beats: BeatRecord[];
  ecgSamples: { i: number; v: number }[];
  ecgDisplayT: number;
  accZ: number[];
  accT: number[];
  accDisplayT: number;
  scgNative: number[];
  ppgT: number[];
  ppgV: number[];
  ppgDisplayT: number;
  ppgNative: number[];
}

interface LensCopy {
  title: string;
  subtitle: string;
  headerLabel: string;
  coachingPrefix: string;
  sqiBanner: string;
  simNotice: string;
  timelineHeading: string;
  matrixHeading: string;
  matrixFormula: string;
  compositeLabel: string;
  pttLabel: string;
  couplingLabel: string;
  weakestPrefix: string;
  audioProfileLabel: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', LensCopy> = {
  INTUITIVE: {
    title: 'Four Views of One Heartbeat',
    subtitle: 'Spark, chest thump, modeled twist, and fingertip pulse side by side',
    headerLabel: 'Signal',
    coachingPrefix: 'Four Signals',
    sqiBanner:
      'Signal noise or movement detected — timing averages and baselines are paused until beats settle.',
    simNotice:
      'Demo mode active — traces are simulated by the built-in heart model (not live sensor readings).',
    timelineHeading: 'What happens inside one heartbeat',
    matrixHeading: 'How steadily each pair keeps time together',
    matrixFormula: 'higher = steadier',
    compositeLabel: 'Signal Clarity',
    pttLabel: 'Heart to Finger',
    couplingLabel: 'Timing Lock',
    weakestPrefix: 'Weakest signal',
    audioProfileLabel: 'Four-Channel Carrier Tone (128 Hz)'
  },
  CLASSICAL: {
    title: '4-Channel Bioinformation Reference Carrier',
    subtitle: 'Burleson & Schwartz (2005) Fig. 2 · ECG · SCG · LV Torsion Model · PPG',
    headerLabel: 'Carrier',
    coachingPrefix: '4-Channel Synthesis',
    sqiBanner:
      'Signal quality gate active (>20% beat artifacts or rejected epoch) — beat ledger updates and baseline persistence paused until clean NN returns.',
    simNotice:
      'ODE simulator active — sensor lanes reflect synthetic McSharry-Clifford waveforms; hardware baselines are disabled.',
    timelineHeading: 'Electromechanical sequence (ms after R-peak)',
    matrixHeading: 'Pairwise timing stability (%) · mean lag (ms)',
    matrixFormula: '100 * exp(-sigma_lag / 20 ms)',
    compositeLabel: 'Composite Quality',
    pttLabel: 'PTT (PAT - PEP)',
    couplingLabel: 'Pairwise Coupling',
    weakestPrefix: 'Weakest link',
    audioProfileLabel: 'Bioinfo Carrier Stereo Bed (128 Hz)'
  }
};

function loadHardwareBaseline(): CarrierBaselineSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<CarrierBaselineSnapshot>;
    if (typeof p?.capturedAt !== 'number' || !Number.isFinite(p.capturedAt)) return null;
    return {
      capturedAt: p.capturedAt,
      pepMs: typeof p.pepMs === 'number' && Number.isFinite(p.pepMs) ? p.pepMs : null,
      patMs: typeof p.patMs === 'number' && Number.isFinite(p.patMs) ? p.patMs : null,
      pttMs: typeof p.pttMs === 'number' && Number.isFinite(p.pttMs) ? p.pttMs : null,
      compositeQuality:
        typeof p.compositeQuality === 'number' && Number.isFinite(p.compositeQuality)
          ? p.compositeQuality
          : null,
      couplingStability:
        typeof p.couplingStability === 'number' && Number.isFinite(p.couplingStability)
          ? p.couplingStability
          : null,
      beatCount: typeof p.beatCount === 'number' && Number.isFinite(p.beatCount) ? p.beatCount : 0
    };
  } catch {
    return null;
  }
}

function saveHardwareBaseline(snap: CarrierBaselineSnapshot | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (snap === null) window.localStorage.removeItem(BASELINE_STORAGE_KEY);
    else window.localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // Storage unavailable
  }
}

function downloadCsvFile(csvText: string, filename: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export const BioinfoCarrierModule: React.FC<BioinfoCarrierModuleProps> = ({
  id,
  index,
  hvmb,
  carrier,
  seismic,
  hemo,
  bpm,
  coherenceScore: _coherenceScore,
  lastBeatTime = 0,
  ecgBuffer,
  accBuffer,
  isConnected,
  isSimulating,
  epochRejected = false,
  artifactRate = 0,
  pacerState,
  breathConfig,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  chestRespBpm,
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
  const copy = LENS_COPY[lens];

  // --- UI & Session State --------------------------------------------------
  const [enabled, setEnabled] = useState<Record<ChannelId, boolean>>(ALL_ON);
  const [audioOn, setAudioOn] = useState<boolean>(() => bioinfoCarrierAudio.isActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [beats, setBeats] = useState<BeatRecord[]>([]);
  const [frozenSnap, setFrozenSnap] = useState<FrozenScopeSnapshot | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => performance.now());
  const [freshFlags, setFreshFlags] = useState({
    ecgFresh: false,
    accFresh: false,
    ppgFresh: false,
    hasHwTimestamp: false
  });
  const [bridgeSnap, setBridgeSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );

  // Separate real-hardware persisted baseline from ephemeral simulator/session baseline
  const [hwBaseline, setHwBaseline] = useState<CarrierBaselineSnapshot | null>(() =>
    loadHardwareBaseline()
  );
  const [sessionBaseline, setSessionBaseline] = useState<CarrierBaselineSnapshot | null>(null);
  const [baselineNotice, setBaselineNotice] = useState<string | null>(null);

  const audioNoticeTimerRef = useRef<number | null>(null);
  const baselineNoticeTimerRef = useRef<number | null>(null);
  const isFrozen = frozenSnap !== null;

  // --- Source Provenance & SQI Gate ----------------------------------------
  const sourceMode: SourceMode = resolveSourceMode(
    isConnected,
    isSimulating,
    freshFlags.hasHwTimestamp
  );
  const isHardwareMode = isConnected === true && isSimulating !== true;
  const activeBaseline = isHardwareMode ? hwBaseline : sessionBaseline;

  const sqiGate = useMemo(
    () =>
      evaluateSqiGate({
        epochRejected,
        artifactRate,
        carrierStatus: carrier.status
      }),
    [epochRejected, artifactRate, carrier.status]
  );

  // --- Unified Breath Pacer Linkage (zero duplicate internal pacer) --------
  useEffect(() => breathSessionBridge.subscribe(setBridgeSnap), []);

  const linkedPacer = useMemo(
    () =>
      resolveLinkedBreathPacer({
        bridgeSnap,
        pacerState,
        breathConfig,
        isPacerRunning
      }),
    [bridgeSnap, pacerState, breathConfig, isPacerRunning]
  );
  const linkedPacerRef = useRef(linkedPacer);
  linkedPacerRef.current = linkedPacer;

  // --- Opt-in Native Audio Lifecycle (OFF by default, arbiter + mute safe) -
  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4200);
  }, []);

  const flashBaselineNotice = useCallback((msg: string) => {
    setBaselineNotice(msg);
    if (baselineNoticeTimerRef.current) window.clearTimeout(baselineNoticeTimerRef.current);
    baselineNoticeTimerRef.current = window.setTimeout(() => setBaselineNotice(null), 3800);
  }, []);

  useEffect(() => bioinfoCarrierAudio.subscribe(setAudioOn), []);

  useEffect(() => {
    if (isHidden || !isPowered) {
      bioinfoCarrierAudio.stop();
    }
    return () => {
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
      if (baselineNoticeTimerRef.current) window.clearTimeout(baselineNoticeTimerRef.current);
    };
  }, [isHidden, isPowered]);

  useEffect(() => () => bioinfoCarrierAudio.stop(), []);

  // --- Signal Arrival / Freshness Tracking Refs ----------------------------
  const arrivalRef = useRef({
    ecgLastT: 0,
    ecgArrivalPerf: 0,
    accLastT: 0,
    accArrivalPerf: 0,
    ppgLastT: 0,
    ppgArrivalPerf: 0
  });
  const ecgPlayheadRef = useRef<PlayheadState>(createPlayheadState());
  const accPlayheadRef = useRef<PlayheadState>(createPlayheadState());
  const ppgPlayheadRef = useRef<PlayheadState>(createPlayheadState());
  const scaleRef = useRef<Record<string, { lo: number; hi: number; primed: boolean }>>({});
  const scgFluidRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: NATIVE_FLUID_COLS, windowSec: 2.0, omega: 10.0 })
  );
  const scgPacketRef = useRef<{ prev: number[]; seq: number }>({ prev: [], seq: 0 });
  const ppgFluidRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: NATIVE_FLUID_COLS, windowSec: 5.0, omega: 9.0 })
  );
  const ppgPacketRef = useRef<{ prev: number[]; seq: number }>({ prev: [], seq: 0 });
  const breathTraceRef = useRef<{ t: number; v: number }[]>([]);
  const hoverXRef = useRef<number | null>(null);

  // Per-update DSP caches (computed ONLY on buffer change, strictly outside 60 fps draw loop)
  const ecgBoundsCacheRef = useRef<{
    len: number;
    lastT: number;
    frozen: boolean;
    lo: number;
    hi: number;
  }>({
    len: 0,
    lastT: 0,
    frozen: false,
    lo: -1,
    hi: 1
  });
  const accCacheRef = useRef<{
    len: number;
    lastT: number;
    frozen: boolean;
    t: Float64Array;
    hp: Float64Array;
    lo: number;
    hi: number;
    rateHz: number;
  }>({
    len: 0,
    lastT: 0,
    frozen: false,
    t: new Float64Array(0),
    hp: new Float64Array(0),
    lo: -0.05,
    hi: 0.05,
    rateHz: 200
  });
  const ppgBusCacheRef = useRef<{
    len: number;
    latestT: number;
    frozen: boolean;
    t: Float64Array;
    v: Float64Array;
    lo: number;
    hi: number;
  }>({
    len: 0,
    latestT: 0,
    frozen: false,
    t: new Float64Array(0),
    v: new Float64Array(0),
    lo: 0,
    hi: 1
  });

  // Pre-allocated spline scratch arrays for zero-GC 60 fps canvas strokes
  const splineXsRef = useRef<Float32Array>(new Float32Array(512));
  const splineYsRef = useRef<Float32Array>(new Float32Array(512));

  const prevBeatSrcRef = useRef(0);
  const prevSourceKeyRef = useRef(`${isConnected}:${isSimulating}`);

  const clearAllVisualCaches = useCallback(() => {
    prevBeatSrcRef.current = 0;
    arrivalRef.current = {
      ecgLastT: 0,
      ecgArrivalPerf: 0,
      accLastT: 0,
      accArrivalPerf: 0,
      ppgLastT: 0,
      ppgArrivalPerf: 0
    };
    ecgPlayheadRef.current = createPlayheadState();
    accPlayheadRef.current = createPlayheadState();
    ppgPlayheadRef.current = createPlayheadState();
    scaleRef.current = {};
    scgFluidRef.current.reset();
    scgPacketRef.current = { prev: [], seq: 0 };
    ppgFluidRef.current.reset();
    ppgPacketRef.current = { prev: [], seq: 0 };
    breathTraceRef.current = [];
    ecgBoundsCacheRef.current = { len: 0, lastT: 0, frozen: false, lo: -1, hi: 1 };
    accCacheRef.current = {
      len: 0,
      lastT: 0,
      frozen: false,
      t: new Float64Array(0),
      hp: new Float64Array(0),
      lo: -0.05,
      hi: 0.05,
      rateHz: 200
    };
    ppgBusCacheRef.current = {
      len: 0,
      latestT: 0,
      frozen: false,
      t: new Float64Array(0),
      v: new Float64Array(0),
      lo: 0,
      hi: 1
    };
  }, []);

  // Reset stale session state immediately when switching between hardware / simulator / disconnect
  useEffect(() => {
    const key = `${isConnected}:${isSimulating}`;
    if (prevSourceKeyRef.current !== key) {
      prevSourceKeyRef.current = key;
      clearAllVisualCaches();
      setBeats([]);
      setFrozenSnap(null);
      setSessionBaseline(null);
      setFreshFlags({
        ecgFresh: false,
        accFresh: false,
        ppgFresh: false,
        hasHwTimestamp: false
      });
    }
  }, [isConnected, isSimulating, clearAllVisualCaches]);

  // Precompute conditioned native SCG & PPG buffers whenever React props update (outside 60 fps loop)
  const scgNativeCache = useMemo(() => {
    const buf = seismic.zAxisBuffer || [];
    if (buf.length === 0) {
      scgFluidRef.current.reset();
      scgPacketRef.current = { prev: [], seq: 0 };
      delete scaleRef.current.scg_native;
      return { smoothed: new Float64Array(0), lo: -0.05, hi: 0.05, seq: 0 };
    }
    const shift = detectSampleShift(scgPacketRef.current.prev, buf, 80);
    if (shift > 0 || scgPacketRef.current.prev.length !== buf.length) {
      scgPacketRef.current = { prev: buf.slice(), seq: scgPacketRef.current.seq + 1 };
    }
    const hp = highPassScg(buf, 25);
    const smoothed = smoothGaussian1D(hp, 0.75);
    const bounds = computeRobustBounds(smoothed, 0.02, 0.98, 0.002);
    return { smoothed, lo: bounds.lo, hi: bounds.hi, seq: scgPacketRef.current.seq };
  }, [seismic.zAxisBuffer]);

  const ppgNativeCache = useMemo(() => {
    const buf = hemo.ppgBuffer || [];
    if (buf.length === 0) {
      ppgFluidRef.current.reset();
      ppgPacketRef.current = { prev: [], seq: 0 };
      delete scaleRef.current.ppg_native;
      return { smoothed: new Float64Array(0), lo: 0, hi: 1, seq: 0 };
    }
    const shift = detectSampleShift(ppgPacketRef.current.prev, buf, 40);
    if (shift > 0 || ppgPacketRef.current.prev.length !== buf.length) {
      ppgPacketRef.current = { prev: buf.slice(), seq: ppgPacketRef.current.seq + 1 };
    }
    const smoothed = smoothGaussian1D(buf, 0.9);
    const bounds = computeRobustBounds(smoothed, 0.02, 0.98, 0.5);
    return { smoothed, lo: bounds.lo, hi: bounds.hi, seq: ppgPacketRef.current.seq };
  }, [hemo.ppgBuffer]);

  // Empty-buffer reset for beat stream when lastBeatTime resets to 0
  useEffect(() => {
    if (lastBeatTime === 0 && prevBeatSrcRef.current !== 0) {
      prevBeatSrcRef.current = 0;
      setBeats([]);
      setFrozenSnap(null);
    }
  }, [lastBeatTime]);

  // Freshness watchdog (500 ms) — strictly paused when isHidden || !isPowered
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const poll = () => {
      const now = performance.now();
      const arr = arrivalRef.current;

      const rawEcg = ecgBuffer?.current;
      let hasHwTs = false;
      if (rawEcg && rawEcg.length > 10) {
        const last = rawEcg[rawEcg.length - 1];
        hasHwTs = typeof last.hwT === 'number' && Number.isFinite(last.hwT);
        if (last.i !== arr.ecgLastT) {
          if (arr.ecgLastT > 0 && last.i < arr.ecgLastT - 2000) {
            ecgPlayheadRef.current = createPlayheadState();
            delete scaleRef.current.ecg_raw;
          }
          arr.ecgLastT = last.i;
          arr.ecgArrivalPerf = now;
        }
      } else {
        arr.ecgLastT = 0;
        arr.ecgArrivalPerf = 0;
        ecgPlayheadRef.current = createPlayheadState();
        delete scaleRef.current.ecg_raw;
      }

      const rawAcc = accBuffer?.current;
      if (rawAcc && rawAcc.length > 16) {
        const lastA = rawAcc[rawAcc.length - 1];
        if (lastA.t !== arr.accLastT) {
          if (arr.accLastT > 0 && lastA.t < arr.accLastT - 2000) {
            accPlayheadRef.current = createPlayheadState();
            delete scaleRef.current.scg_acc;
          }
          arr.accLastT = lastA.t;
          arr.accArrivalPerf = now;
        }
      } else {
        arr.accLastT = 0;
        arr.accArrivalPerf = 0;
        accPlayheadRef.current = createPlayheadState();
        delete scaleRef.current.scg_acc;
      }

      const ppgWin = readPpgWindow(1500);
      const ppgFresh = ppgWin.t.length > 10 && now - ppgWin.latestPerf < PPG_STALE_MS;
      if (!ppgFresh) {
        ppgPlayheadRef.current = createPlayheadState();
        delete scaleRef.current.ppg_bus;
      }

      const ecgFresh = arr.ecgArrivalPerf > 0 && now - arr.ecgArrivalPerf < ECG_STALE_MS;
      const accFresh = arr.accArrivalPerf > 0 && now - arr.accArrivalPerf < SCG_STALE_MS;

      setNowTick(now);
      setFreshFlags(prev =>
        prev.ecgFresh === ecgFresh &&
        prev.accFresh === accFresh &&
        prev.ppgFresh === ppgFresh &&
        prev.hasHwTimestamp === hasHwTs
          ? prev
          : { ecgFresh, accFresh, ppgFresh, hasHwTimestamp: hasHwTs }
      );
    };

    poll();
    const timer = window.setInterval(poll, 500);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, ecgBuffer, accBuffer]);

  // --- Beat Ledger (one clean entry per real/sim R-peak; gated by SQI) -----
  const liveBeatInputsRef = useRef({
    hvmb,
    hemo,
    ppgFresh: freshFlags.ppgFresh,
    signalNoisy: sqiGate.signalNoisy,
    beatArtifact: sqiGate.beatArtifact,
    isFrozen
  });
  liveBeatInputsRef.current = {
    hvmb,
    hemo,
    ppgFresh: freshFlags.ppgFresh,
    signalNoisy: sqiGate.signalNoisy,
    beatArtifact: sqiGate.beatArtifact,
    isFrozen
  };

  useEffect(() => {
    if (!isPowered || isHidden || !lastBeatTime || lastBeatTime === prevBeatSrcRef.current) return;
    const prevSrc = prevBeatSrcRef.current;

    // Handle backward timestamp jump (sensor reconnect or engine reset)
    if (prevSrc > 0 && lastBeatTime < prevSrc - 2000) {
      prevBeatSrcRef.current = lastBeatTime;
      setBeats([]);
      return;
    }
    prevBeatSrcRef.current = lastBeatTime;

    const { hvmb: h, hemo: hm, ppgFresh: pFresh, signalNoisy, beatArtifact } =
      liveBeatInputsRef.current;

    // SQI gate: never pollute timing ledger or stability matrix with noisy/ectopic beats
    if (signalNoisy || beatArtifact) return;

    const rawRr = prevSrc > 0 ? lastBeatTime - prevSrc : null;
    const pep = hm.pepMeasured && hm.pepMs > 0 ? hm.pepMs : null;
    const lvet = hm.pepMeasured && h.lvetMs && h.lvetMs > 0 ? h.lvetMs : null;
    const ppgLiveForBeat =
      hm.cameraState === 'MEASURING' &&
      (pFresh || (hm.ppgBuffer?.length || 0) >= 30) &&
      hm.ppgSignalQuality > 0;
    const pat = ppgLiveForBeat && hm.patMs > 0 ? hm.patMs : null;
    const ptt = pat !== null && pep !== null && pat - pep > 20 ? pat - pep : null;

    const rec: BeatRecord = {
      at: performance.now(),
      srcT: lastBeatTime,
      rr: rawRr !== null && rawRr > 250 && rawRr < 2500 ? rawRr : null,
      pep,
      lvet,
      pat,
      ptt,
      qt: h.rawQtMs > 0 ? h.rawQtMs : null,
      qrs: h.qrsDuration > 0 ? h.qrsDuration : null,
      twist: Math.max(0, finiteNum(h.apicalTwistDeg))
    };

    setBeats(prev => {
      const next = [...prev, rec];
      return next.length > MAX_BEATS ? next.slice(next.length - MAX_BEATS) : next;
    });
  }, [lastBeatTime, isPowered, isHidden]);

  const displayBeats = frozenSnap ? frozenSnap.beats : beats;
  const lastBeatAt = displayBeats.length ? displayBeats[displayBeats.length - 1].at : 0;
  const beatsLive = isFrozen
    ? displayBeats.length > 0
    : lastBeatAt > 0 && nowTick - lastBeatAt < BEAT_STALE_MS;

  // --- Per-Channel Provenance & Quality Summary ----------------------------
  const hasRawEcg = Boolean(ecgBuffer?.current && ecgBuffer.current.length > 10);
  const hasLiveAcc = Boolean(accBuffer?.current && accBuffer.current.length > 16);
  const inferredScgRateHz = sourceMode === 'SIMULATOR' ? 130 : 200;

  const summary = useMemo(
    () =>
      evaluateChannelStates({
        sourceMode,
        beatsLive,
        beatCount: displayBeats.length,
        hasRawEcg,
        ecgFresh: isFrozen ? Boolean(frozenSnap?.ecgSamples.length) : freshFlags.ecgFresh,
        carrierStatus: carrier.status,
        carrierIntegrity: finiteNum(carrier.integrity_score),
        hasLiveAcc,
        accFresh: isFrozen ? Boolean(frozenSnap?.accZ.length) : freshFlags.accFresh,
        scgBuffer: seismic.zAxisBuffer || [],
        valveCrispness: finiteNum(seismic.valveCrispness),
        scgRateHz: inferredScgRateHz,
        ppgCameraState: hemo.cameraState,
        ppgFresh: isFrozen ? Boolean(frozenSnap?.ppgV.length) : freshFlags.ppgFresh,
        ppgBufferLen: hemo.ppgBuffer?.length || 0,
        ppgSignalQuality: finiteNum(hemo.ppgSignalQuality),
        scalarCancellationIndex: finiteNum(hvmb.scalarCancellationIndex),
        apicalTwistDeg: finiteNum(hvmb.apicalTwistDeg),
        enabled
      }),
    [
      sourceMode,
      beatsLive,
      displayBeats.length,
      hasRawEcg,
      isFrozen,
      frozenSnap,
      freshFlags.ecgFresh,
      freshFlags.accFresh,
      freshFlags.ppgFresh,
      carrier.status,
      carrier.integrity_score,
      hasLiveAcc,
      seismic.zAxisBuffer,
      seismic.valveCrispness,
      inferredScgRateHz,
      hemo.cameraState,
      hemo.ppgBuffer,
      hemo.ppgSignalQuality,
      hvmb.scalarCancellationIndex,
      hvmb.apicalTwistDeg,
      enabled
    ]
  );

  // --- Timing Statistics & Stability Matrix --------------------------------
  const timing = useMemo(() => computeTimingStats(displayBeats), [displayBeats]);
  const matrix = useMemo(
    () => computeStabilityMatrix(displayBeats, enabled, summary.channels),
    [displayBeats, enabled, summary.channels]
  );
  const couplingStability = useMemo(() => computeOverallCouplingStability(matrix), [matrix]);
  const weakest = useMemo(
    () => findWeakestChannel(summary.activeIds, summary.channels),
    [summary.activeIds, summary.channels]
  );

  // Feed live telemetry into opt-in native audio engine (only when active & visible)
  useEffect(() => {
    if (!audioOn || isHidden || !isPowered) return;
    bioinfoCarrierAudio.update(summary.compositeQuality, couplingStability, sqiGate.signalNoisy);
  }, [audioOn, isHidden, isPowered, summary.compositeQuality, couplingStability, sqiGate.signalNoisy]);

  // --- User Actions --------------------------------------------------------
  const handleToggleAudio = useCallback(() => {
    if (bioinfoCarrierAudio.isActive()) {
      bioinfoCarrierAudio.stop();
      return;
    }
    const started = bioinfoCarrierAudio.start(summary.compositeQuality ?? 50);
    if (!started) {
      flashAudioNotice(
        isIntuitive
          ? 'App audio is muted. Unmute the master sound button to hear the carrier tone.'
          : 'Master audio is muted in AudioArbiter. Unmute app audio to enable the carrier bed.'
      );
    }
  }, [summary.compositeQuality, flashAudioNotice, isIntuitive]);

  const handleToggleFreeze = useCallback(() => {
    setFrozenSnap(prev => {
      if (prev) return null;
      const now = performance.now();
      const rawEcg = ecgBuffer?.current ? ecgBuffer.current.slice(-900) : [];
      const rawAcc = accBuffer?.current ? accBuffer.current.slice(-1300) : [];
      const accT = rawAcc.map(s => s.t);
      const accZ = rawAcc.map(s => {
        const mag = Math.hypot(s.x, s.y, s.z);
        return mag > 16 ? s.z / 1000 : s.z;
      });
      const ppgWin = readPpgWindow(SCOPE_WINDOW_MS + 1000);
      return {
        capturedAtPerf: now,
        beats: beats.slice(),
        ecgSamples: rawEcg.map(s => ({ i: s.i, v: s.v })),
        ecgDisplayT:
          ecgPlayheadRef.current.displayT ||
          (rawEcg.length ? rawEcg[rawEcg.length - 1].i : 0),
        accZ,
        accT,
        accDisplayT:
          accPlayheadRef.current.displayT || (accT.length ? accT[accT.length - 1] : 0),
        scgNative: (seismic.zAxisBuffer || []).slice(),
        ppgT: ppgWin.t.slice(),
        ppgV: ppgWin.v.slice(),
        ppgDisplayT: ppgPlayheadRef.current.displayT || ppgWin.latestT,
        ppgNative: (hemo.ppgBuffer || []).slice()
      };
    });
  }, [beats, ecgBuffer, accBuffer, seismic.zAxisBuffer, hemo.ppgBuffer]);

  const handleLinkedPacerToggle = useCallback(() => {
    if (linkedPacer?.running) {
      if (onStopPacer) onStopPacer();
      else if (bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
      else if (onOpenBreathPacer) onOpenBreathPacer();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RESONANT_PACER_BPM, true, RESONANT_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RESONANT_PACER_BPM, true, RESONANT_INHALE_FRAC);
    } else if (bridgeSnap?.onToggleRun) {
      bridgeSnap.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [linkedPacer, onStopPacer, onSetPacerRate, bridgeSnap, onOpenBreathPacer]);

  const canControlPacer = Boolean(
    onSetPacerRate || onStopPacer || onOpenBreathPacer || bridgeSnap?.onSetRateBpm || bridgeSnap?.onToggleRun
  );

  const handleCaptureBaseline = useCallback(() => {
    if (sqiGate.signalNoisy) {
      flashBaselineNotice(
        isIntuitive
          ? 'Wait for signal noise to settle before setting a baseline.'
          : 'SQI gate active — baseline capture disabled while signal is noisy.'
      );
      return;
    }
    if (displayBeats.length < MIN_BEATS_FOR_STATS) {
      flashBaselineNotice(
        isIntuitive
          ? `Need ${MIN_BEATS_FOR_STATS} steady heartbeats before saving a baseline.`
          : `Warming up (${displayBeats.length}/${MIN_BEATS_FOR_STATS} beats) — collect clean beats first.`
      );
      return;
    }
    const snap: CarrierBaselineSnapshot = {
      capturedAt: Date.now(),
      pepMs: timing.pep ? Math.round(timing.pep.m) : null,
      patMs: timing.pat ? Math.round(timing.pat.m) : null,
      pttMs: timing.ptt ? Math.round(timing.ptt.m) : null,
      compositeQuality: summary.compositeQuality,
      couplingStability,
      beatCount: displayBeats.length
    };
    if (canPersistHardwareBaseline(isConnected, isSimulating, sqiGate.signalNoisy, displayBeats.length)) {
      setHwBaseline(snap);
      saveHardwareBaseline(snap);
      flashBaselineNotice(
        isIntuitive ? 'Resting baseline saved on this device.' : 'Hardware resting baseline persisted locally.'
      );
    } else {
      setSessionBaseline(snap);
      flashBaselineNotice(
        isSimulating
          ? 'Demo mode active — baseline kept for this session only (not saved).'
          : 'Sensor not verified — baseline kept in session memory only.'
      );
    }
  }, [
    sqiGate.signalNoisy,
    displayBeats.length,
    timing.pep,
    timing.pat,
    timing.ptt,
    summary.compositeQuality,
    couplingStability,
    isConnected,
    isSimulating,
    isIntuitive,
    flashBaselineNotice
  ]);

  const handleClearBaseline = useCallback(() => {
    if (isHardwareMode) {
      setHwBaseline(null);
      saveHardwareBaseline(null);
    } else {
      setSessionBaseline(null);
    }
  }, [isHardwareMode]);

  const handleExportCsv = useCallback(() => {
    if (displayBeats.length === 0) return;
    const csv = buildBioinfoCarrierCsv(displayBeats, sourceMode);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    downloadCsvFile(csv, `bioinfo-carrier-${stamp}.csv`);
  }, [displayBeats, sourceMode]);

  // --- Palette (Dark + Light High-Contrast Parity) -------------------------
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.10)',
            gridStrong: 'rgba(148,163,184,0.20)',
            dimText: '#94a3b8',
            mutedText: '#64748b',
            strongText: '#f1f5f9',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.34)',
            breathFill: 'rgba(167,139,250,0.065)',
            rTick: 'rgba(34,211,238,0.18)',
            sqiTint: 'rgba(245,158,11,0.07)'
          }
        : {
            grid: 'rgba(15,23,42,0.08)',
            gridStrong: 'rgba(15,23,42,0.18)',
            dimText: '#475569',
            mutedText: '#64748b',
            strongText: '#0f172a',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(100,116,139,0.35)',
            breathFill: 'rgba(124,58,237,0.055)',
            rTick: 'rgba(8,145,178,0.18)',
            sqiTint: 'rgba(217,119,6,0.06)'
          },
    [isDarkMode]
  );

  const channelColor = useCallback(
    (ch: ChannelMeta) => (isDarkMode ? ch.darkColor : ch.lightColor),
    [isDarkMode]
  );

  // --- 60 fps Synchronized 4-Lane Oscilloscope -----------------------------
  const drawStateRef = useRef({
    enabled,
    channels: summary.channels,
    beats: displayBeats,
    ecgBuffer,
    accBuffer,
    scgNativeCache,
    ppgNativeCache,
    frozenSnap,
    isDarkMode,
    lens,
    sourceMode,
    signalNoisy: sqiGate.signalNoisy,
    pal
  });
  drawStateRef.current = {
    enabled,
    channels: summary.channels,
    beats: displayBeats,
    ecgBuffer,
    accBuffer,
    scgNativeCache,
    ppgNativeCache,
    frozenSnap,
    isDarkMode,
    lens,
    sourceMode,
    signalNoisy: sqiGate.signalNoisy,
    pal
  };

  const glideBounds = (key: string, lo: number, hi: number, dt: number, frozen: boolean) => {
    const prev = scaleRef.current[key];
    if (!prev || !prev.primed || !Number.isFinite(prev.lo) || !Number.isFinite(prev.hi)) {
      scaleRef.current[key] = { lo, hi, primed: true };
      return scaleRef.current[key];
    }
    if (frozen) return prev;
    // Rise quickly when amplitude expands; relax slowly when amplitude shrinks
    const rateLo = lo < prev.lo ? 5.5 : 1.2;
    const rateHi = hi > prev.hi ? 5.5 : 1.2;
    prev.lo = glide(prev.lo, lo, rateLo, dt);
    prev.hi = glide(prev.hi, hi, rateHi, dt);
    return prev;
  };

  const handleDraw = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const {
        enabled: en,
        channels: cs,
        beats: bs,
        ecgBuffer: ecgRef,
        accBuffer: accRef,
        scgNativeCache: scgNative,
        ppgNativeCache: ppgNative,
        frozenSnap: fSnap,
        isDarkMode: dark,
        lens: curLens,
        signalNoisy,
        pal: p
      } = drawStateRef.current;

      ctx.clearRect(0, 0, width, height);
      const frozen = fSnap !== null;
      const nowPerf = frozen ? fSnap.capturedAtPerf : performance.now();
      const laneH = height / CHANNELS.length;
      const intuitive = curLens === 'INTUITIVE';

      // Subtle amber tint across scope when SQI gate is active
      if (signalNoisy) {
        ctx.fillStyle = p.sqiTint;
        ctx.fillRect(0, 0, width, height);
      }

      // Optional linked Breath Pacer visual tide behind the 4 lanes
      const linked = !frozen ? linkedPacerRef.current : null;
      const bBuf = breathTraceRef.current;
      if (linked && linked.running) {
        const lastPt = bBuf.length > 0 ? bBuf[bBuf.length - 1] : null;
        if (!lastPt || nowPerf - lastPt.t >= 32) {
          bBuf.push({ t: nowPerf, v: linked.volume01 });
          const cut = nowPerf - (SCOPE_WINDOW_MS + 1000);
          while (bBuf.length > 0 && bBuf[0].t < cut) bBuf.shift();
        }
      } else if (!frozen && bBuf.length > 0 && nowPerf - bBuf[bBuf.length - 1].t > 5000) {
        breathTraceRef.current = [];
      }

      if (bBuf.length >= 3) {
        ctx.save();
        ctx.fillStyle = p.breathFill;
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let i = 0; i < bBuf.length; i++) {
          const age = nowPerf - bBuf[i].t;
          const x = width - (age / SCOPE_WINDOW_MS) * width;
          const y = height - bBuf[i].v * height * 0.85;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Update live timestamped caches once per frame (recomputed only when packet tail or frozen state changes)
      const rawEcg = frozen ? fSnap.ecgSamples : ecgRef?.current;
      const rawEcgAvailable = Boolean(rawEcg && rawEcg.length > 10);
      let ecgDisplayT = 0;
      if (rawEcgAvailable && rawEcg) {
        const lastSample = rawEcg[rawEcg.length - 1];
        ecgDisplayT = frozen
          ? fSnap.ecgDisplayT
          : stepPlayhead(ecgPlayheadRef.current, lastSample.i, nowPerf, dt, false);
        const ecgCache = ecgBoundsCacheRef.current;
        if (
          ecgCache.len !== rawEcg.length ||
          ecgCache.lastT !== lastSample.i ||
          ecgCache.frozen !== frozen
        ) {
          const start = Math.max(0, rawEcg.length - 850);
          const vals = new Float64Array(rawEcg.length - start);
          for (let i = start; i < rawEcg.length; i++) vals[i - start] = rawEcg[i].v;
          const b = computeRobustBounds(vals, 0.01, 0.99, 0.15);
          ecgCache.len = rawEcg.length;
          ecgCache.lastT = lastSample.i;
          ecgCache.frozen = frozen;
          ecgCache.lo = b.lo;
          ecgCache.hi = b.hi;
        }
      }

      const rawAcc = frozen ? null : accRef?.current;
      const hasTimestampedAcc = frozen
        ? fSnap.accZ.length > 16
        : Boolean(rawAcc && rawAcc.length > 16);
      let accDisplayT = 0;
      if (hasTimestampedAcc) {
        if (frozen) {
          accDisplayT = fSnap.accDisplayT;
          const ac = accCacheRef.current;
          const lastFrozenT = fSnap.accT[fSnap.accT.length - 1] ?? 0;
          if (ac.len !== fSnap.accZ.length || ac.lastT !== lastFrozenT || !ac.frozen) {
            const hp = highPassScg(fSnap.accZ, 25);
            const b = computeRobustBounds(hp, 0.02, 0.98, 0.002);
            ac.len = fSnap.accZ.length;
            ac.lastT = lastFrozenT;
            ac.frozen = true;
            ac.t = Float64Array.from(fSnap.accT);
            ac.hp = hp;
            ac.lo = b.lo;
            ac.hi = b.hi;
          }
        } else if (rawAcc && rawAcc.length > 16) {
          const lastA = rawAcc[rawAcc.length - 1];
          accDisplayT = stepPlayhead(accPlayheadRef.current, lastA.t, nowPerf, dt, false);
          const ac = accCacheRef.current;
          if (ac.len !== rawAcc.length || ac.lastT !== lastA.t || ac.frozen) {
            const cutT = lastA.t - (SCOPE_WINDOW_MS + 1000);
            let startIdx = 0;
            while (startIdx < rawAcc.length - 1 && rawAcc[startIdx].t < cutT) startIdx++;
            const count = rawAcc.length - startIdx;
            const ts = new Float64Array(count);
            const zs = new Float64Array(count);
            for (let i = 0; i < count; i++) {
              const s = rawAcc[startIdx + i];
              ts[i] = s.t;
              const mag = Math.hypot(s.x, s.y, s.z);
              zs[i] = mag > 16 ? s.z / 1000 : s.z;
            }
            const spanSec = count > 2 ? (ts[count - 1] - ts[0]) / 1000 : 1;
            const estFs = spanSec > 0.2 ? Math.round((count - 1) / spanSec) : 130;
            const hpWin = Math.max(9, Math.round(estFs * 0.16));
            const hp = highPassScg(zs, hpWin);
            const b = computeRobustBounds(hp, 0.02, 0.98, 0.002);
            ac.len = rawAcc.length;
            ac.lastT = lastA.t;
            ac.frozen = false;
            ac.t = ts;
            ac.hp = hp;
            ac.lo = b.lo;
            ac.hi = b.hi;
            ac.rateHz = estFs;
          }
        }
      }

      const ppgWin = frozen
        ? {
            t: fSnap.ppgT,
            v: fSnap.ppgV,
            latestT: fSnap.ppgT.length ? fSnap.ppgT[fSnap.ppgT.length - 1] : 0,
            latestPerf: nowPerf
          }
        : readPpgWindow(SCOPE_WINDOW_MS + 1000);
      const hasBusPpg =
        ppgWin.t.length > 10 && (frozen || nowPerf - ppgWin.latestPerf < PPG_STALE_MS);
      let ppgDisplayT = 0;
      if (hasBusPpg) {
        ppgDisplayT = frozen
          ? fSnap.ppgDisplayT
          : stepPlayhead(ppgPlayheadRef.current, ppgWin.latestT, nowPerf, dt, false, 90);
        const pc = ppgBusCacheRef.current;
        if (pc.len !== ppgWin.t.length || pc.latestT !== ppgWin.latestT || pc.frozen !== frozen) {
          const sm = smoothGaussian1D(ppgWin.v, 0.85);
          const b = computeRobustBounds(sm, 0.02, 0.98, 0.5);
          pc.len = ppgWin.t.length;
          pc.latestT = ppgWin.latestT;
          pc.frozen = frozen;
          pc.t = Float64Array.from(ppgWin.t);
          pc.v = sm;
          pc.lo = b.lo;
          pc.hi = b.hi;
        }
      }

      // Lock all shared-clock lanes + R-peak hairlines to ecgDisplayT whenever raw ECG is active
      const useSrcClock = rawEcgAvailable && ecgDisplayT > 0;
      const effAccDisplayT =
        useSrcClock && accDisplayT > 0 && Math.abs(accDisplayT - ecgDisplayT) < 2000
          ? ecgDisplayT
          : accDisplayT;
      const effPpgDisplayT =
        useSrcClock && ppgDisplayT > 0 && Math.abs(ppgDisplayT - ecgDisplayT) < 2000
          ? ecgDisplayT
          : ppgDisplayT;

      // Shared visible beats in active scope clock
      const visibleBeats = useSrcClock
        ? bs.filter(b => b.srcT > 0 && ecgDisplayT - b.srcT < SCOPE_WINDOW_MS + 1500)
        : bs.filter(b => nowPerf - b.at < SCOPE_WINDOW_MS + 1500);

      // R-peak vertical sync hairlines spanning the scope (pixel-locked to ECG R-peaks when raw ECG is active)
      if (visibleBeats.length > 0) {
        ctx.save();
        ctx.strokeStyle = p.rTick;
        ctx.setLineDash([2, 4]);
        ctx.lineWidth = 1;
        for (let i = 0; i < visibleBeats.length; i++) {
          const age = useSrcClock
            ? ecgDisplayT - visibleBeats[i].srcT
            : nowPerf - visibleBeats[i].at;
          if (age < 0 || age > SCOPE_WINDOW_MS) continue;
          const rx = width - (age / SCOPE_WINDOW_MS) * width;
          ctx.beginPath();
          ctx.moveTo(rx, 0);
          ctx.lineTo(rx, height);
          ctx.stroke();
        }
        ctx.restore();
      }

      const ensureScratch = (need: number) => {
        if (splineXsRef.current.length < need) {
          splineXsRef.current = new Float32Array(need);
          splineYsRef.current = new Float32Array(need);
        }
        return { xs: splineXsRef.current, ys: splineYsRef.current };
      };

      const provLabel = (prov: ChannelProvenance): string => {
        if (prov === 'MEASURED') return intuitive ? 'measured' : 'MEASURED';
        if (prov === 'SIMULATED') return intuitive ? 'simulated' : 'SIMULATED';
        if (prov === 'SCHEMATIC') return intuitive ? 'beat timing only' : 'SCHEMATIC';
        if (prov === 'MODEL') return intuitive ? 'modeled' : 'MODEL';
        if (prov === 'WARMING_UP') return intuitive ? 'warming up' : 'WARMING UP';
        return intuitive ? 'no signal' : 'UNAVAILABLE';
      };

      // Draw each of the 4 lanes
      CHANNELS.forEach((ch, idx) => {
        const top = idx * laneH;
        const mid = top + laneH * 0.58;
        const amp = laneH * 0.32;
        const state = cs[ch.id];
        const strokeCol = dark ? ch.darkColor : ch.lightColor;
        const label = intuitive ? ch.intuitive : ch.short;

        const usesSharedClock =
          ch.id === 'ecg' ||
          ch.id === 'torsion' ||
          (ch.id === 'scg' && hasTimestampedAcc) ||
          (ch.id === 'ppg' && hasBusPpg);

        // Per-lane vertical graticule matching true lane duration
        ctx.strokeStyle = p.grid;
        ctx.lineWidth = 1;
        if (usesSharedClock) {
          const secs = SCOPE_WINDOW_MS / 1000;
          for (let s = 0; s <= secs; s++) {
            const gx = width - (s / secs) * width;
            ctx.beginPath();
            ctx.moveTo(gx, top);
            ctx.lineTo(gx, top + laneH);
            ctx.stroke();
          }
        } else {
          const nLen = ch.id === 'scg' ? scgNative.smoothed.length : ppgNative.smoothed.length;
          const rateHz = ch.id === 'scg' ? Math.max(50, state.rateHz || 200) : 30;
          const durSec = Math.max(0.25, nLen / rateHz);
          const stepSec = durSec <= 1.5 ? 0.25 : 1.0;
          for (let tk = 0; tk <= durSec + 1e-6; tk += stepSec) {
            const gx = width - (tk / durSec) * width;
            ctx.beginPath();
            ctx.moveTo(gx, top);
            ctx.lineTo(gx, top + laneH);
            ctx.stroke();
          }
        }

        // Lane divider
        if (idx < CHANNELS.length - 1) {
          ctx.strokeStyle = p.gridStrong;
          ctx.beginPath();
          ctx.moveTo(0, top + laneH);
          ctx.lineTo(width, top + laneH);
          ctx.stroke();
        }

        if (!en[ch.id]) {
          ctx.fillStyle = p.mutedText;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(`${label} · hidden`, 10, top + 14);
          return;
        }

        if (state.prov === 'UNAVAILABLE') {
          ctx.save();
          ctx.setLineDash([4, 6]);
          ctx.strokeStyle = p.mutedText;
          ctx.globalAlpha = 0.5;
          ctx.beginPath();
          ctx.moveTo(0, mid);
          ctx.lineTo(width, mid);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = p.mutedText;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(`${label} · ${provLabel(state.prov)}`, 10, top + 14);
          ctx.textAlign = 'right';
          ctx.fillText(state.detail, width - 10, top + 14);
          ctx.textAlign = 'left';
          return;
        }

        const pText = provLabel(state.prov);
        let rightTimebaseLabel = `${pText} · ${(SCOPE_WINDOW_MS / 1000).toFixed(0)}s`;

        ctx.save();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = ch.id === 'ecg' ? 1.65 : 1.7;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        if (state.prov === 'MODEL') {
          ctx.globalAlpha = 0.78;
          ctx.setLineDash([6, 4]);
        } else if (state.prov === 'WARMING_UP') {
          ctx.globalAlpha = 0.72;
        }

        if (ch.id === 'ecg' && rawEcgAvailable && rawEcg && ecgDisplayT > 0) {
          // 60 fps wall-clock scrolling raw 130 Hz ECG (preserves sharp clinical QRS spikes)
          const b = glideBounds(
            'ecg_raw',
            ecgBoundsCacheRef.current.lo,
            ecgBoundsCacheRef.current.hi,
            dt,
            frozen
          );
          const span = Math.max(1e-4, b.hi - b.lo);
          const tMin = ecgDisplayT - SCOPE_WINDOW_MS;
          ctx.beginPath();
          let started = false;
          let plotted = 0;
          for (let i = 0; i < rawEcg.length; i++) {
            const s = rawEcg[i];
            if (s.i < tMin || s.i > ecgDisplayT) continue;
            const x = width - ((ecgDisplayT - s.i) / SCOPE_WINDOW_MS) * width;
            const norm = clamp(((s.v - b.lo) / span) * 2 - 1, -1.25, 1.25);
            const py = mid - norm * amp * 0.88;
            if (!started) {
              ctx.moveTo(x, py);
              started = true;
            } else {
              ctx.lineTo(x, py);
            }
            plotted++;
          }
          if (plotted >= 2) ctx.stroke();
          rightTimebaseLabel = `${pText} · 130 Hz · 6s`;
        } else if (ch.id === 'ecg' || ch.id === 'torsion') {
          // Beat-locked spline evaluation (schematic ECG fallback OR forward-modeled LV torsion)
          const { xs, ys } = ensureScratch(SPLINE_COLS);
          const refClock = useSrcClock ? ecgDisplayT : nowPerf;
          for (let k = 0; k < SPLINE_COLS; k++) {
            const frac = k / (SPLINE_COLS - 1);
            const x = frac * width;
            const t = refClock - (1 - frac) * SCOPE_WINDOW_MS;
            let yVal = 0;
            let beat: BeatRecord | null = null;
            for (let bi = visibleBeats.length - 1; bi >= 0; bi--) {
              const bt = useSrcClock ? visibleBeats[bi].srcT : visibleBeats[bi].at;
              if (bt <= t) {
                beat = visibleBeats[bi];
                break;
              }
            }
            if (beat) {
              const dtMs = t - (useSrcClock ? beat.srcT : beat.at);
              yVal =
                ch.id === 'ecg'
                  ? evalSchematicEcgAt(dtMs, beat.qrs ?? 95, beat.qt ?? 380)
                  : evalModeledTorsionAt(dtMs, beat.pep, beat.lvet, beat.qt, beat.twist);
            }
            xs[k] = x;
            ys[k] = mid - yVal * amp;
          }
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ys, SPLINE_COLS);
          ctx.stroke();
          rightTimebaseLabel = `${pText} · 6s`;
        } else if (ch.id === 'scg' && hasTimestampedAcc && effAccDisplayT > 0) {
          // 60 fps shared-clock high-pass SCG directly from timestamped ACC buffer
          const ac = accCacheRef.current;
          const b = glideBounds('scg_acc', ac.lo, ac.hi, dt, frozen);
          const span = Math.max(1e-4, b.hi - b.lo);
          const tMin = effAccDisplayT - SCOPE_WINDOW_MS;
          ctx.beginPath();
          let started = false;
          let plotted = 0;
          for (let i = 0; i < ac.hp.length; i++) {
            const t = ac.t[i];
            if (t < tMin || t > effAccDisplayT) continue;
            const x = width - ((effAccDisplayT - t) / SCOPE_WINDOW_MS) * width;
            const norm = clamp(((ac.hp[i] - b.lo) / span) * 2 - 1, -1.25, 1.25);
            const py = mid - norm * amp * 0.85;
            if (!started) {
              ctx.moveTo(x, py);
              started = true;
            } else {
              ctx.lineTo(x, py);
            }
            plotted++;
          }
          if (plotted >= 2) ctx.stroke();
          rightTimebaseLabel = `${pText} · ${ac.rateHz} Hz · 6s`;
        } else if (ch.id === 'ppg' && hasBusPpg && effPpgDisplayT > 0) {
          // 60 fps shared-clock smooth spline optical PPG (already Beer-Lambert inverted -> systolic UP)
          const pc = ppgBusCacheRef.current;
          const b = glideBounds('ppg_bus', pc.lo, pc.hi, dt, frozen);
          const span = Math.max(1e-4, b.hi - b.lo);
          const tMin = effPpgDisplayT - SCOPE_WINDOW_MS;
          const { xs, ys } = ensureScratch(pc.v.length + 2);
          let cnt = 0;
          for (let i = 0; i < pc.v.length; i++) {
            const t = pc.t[i];
            if (t < tMin || t > effPpgDisplayT) continue;
            xs[cnt] = width - ((effPpgDisplayT - t) / SCOPE_WINDOW_MS) * width;
            const norm = clamp(((pc.v[i] - b.lo) / span) * 2 - 1, -1.2, 1.2);
            ys[cnt] = mid - norm * amp * 0.84;
            cnt++;
          }
          if (cnt >= 2) {
            ctx.beginPath();
            traceMonotoneSpline(ctx, xs, ys, cnt);
            ctx.stroke();
          }
          rightTimebaseLabel = `${pText} · 6s`;
        } else {
          // Native-timebase smooth WaveformFluid fallback (when accBuffer / ppgBus unavailable)
          const cache = ch.id === 'scg' ? scgNative : ppgNative;
          const fluid = ch.id === 'scg' ? scgFluidRef.current : ppgFluidRef.current;
          const arr = cache.smoothed;
          const rateHz = ch.id === 'scg' ? Math.max(50, state.rateHz || 200) : 30;
          const n = arr.length;
          if (n >= 4 || (frozen && fluid.ready)) {
            const b = glideBounds(`${ch.id}_native`, cache.lo, cache.hi, dt, frozen);
            const span = Math.max(1e-4, b.hi - b.lo);
            if (!frozen && n >= 4) {
              fluid.step(
                ageSec => {
                  const frac = 1 - clamp(ageSec / fluid.windowSec, 0, 1);
                  const pos = frac * (n - 1);
                  const i0 = Math.floor(pos);
                  const i1 = Math.min(n - 1, i0 + 1);
                  const f = pos - i0;
                  return arr[i0] + (arr[i1] - arr[i0]) * f;
                },
                dt,
                0,
                cache.seq
              );
            }
            if (fluid.ready) {
              const cols = fluid.columns;
              const { xs, ys } = ensureScratch(cols);
              let cnt = 0;
              for (let k = fluid.validStart; k < cols; k++) {
                xs[cnt] = (k / (cols - 1)) * width;
                const norm = clamp(((fluid.values[k] - b.lo) / span) * 2 - 1, -1.2, 1.2);
                ys[cnt] = mid - norm * amp * 0.82;
                cnt++;
              }
              if (cnt >= 2) {
                ctx.beginPath();
                traceMonotoneSpline(ctx, xs, ys, cnt);
                ctx.stroke();
              }
            }
            const durSec = n / rateHz;
            rightTimebaseLabel = intuitive
              ? `${pText} · ${durSec.toFixed(1)}s window`
              : `${pText} · ${durSec.toFixed(1)}s native (${rateHz} Hz)`;
          }
        }

        ctx.restore();

        // Crisp lane header labels
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = strokeCol;
        const qBadge =
          state.prov === 'WARMING_UP'
            ? intuitive
              ? 'warming up'
              : 'calibrating'
            : `${state.quality}%`;
        ctx.fillText(`${label} · ${qBadge}`, 10, top + 14);
        ctx.fillStyle = p.dimText;
        ctx.textAlign = 'right';
        ctx.fillText(rightTimebaseLabel, width - 10, top + 14);
        ctx.textAlign = 'left';
      });

      // Interactive pointer hover crosshair probe
      const hx = hoverXRef.current;
      if (hx !== null && hx >= 0 && hx <= 1) {
        const px = hx * width;
        const secAgo = (1 - hx) * (SCOPE_WINDOW_MS / 1000);
        const probeT = (useSrcClock ? ecgDisplayT : nowPerf) - secAgo * 1000;

        // Find nearest beat to probe cursor (within 400 ms)
        let nearest: BeatRecord | null = null;
        let bestDist = 400;
        for (let i = 0; i < visibleBeats.length; i++) {
          const bt = useSrcClock ? visibleBeats[i].srcT : visibleBeats[i].at;
          const d = Math.abs(bt - probeT);
          if (d < bestDist) {
            bestDist = d;
            nearest = visibleBeats[i];
          }
        }

        ctx.save();
        ctx.strokeStyle = p.strongText;
        ctx.globalAlpha = 0.45;
        ctx.setLineDash([2, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        const parts = [`-${secAgo.toFixed(2)}s`];
        if (nearest) {
          if (nearest.rr !== null) parts.push(`RR ${Math.round(nearest.rr)} ms`);
          if (nearest.pep !== null) parts.push(`PEP ${Math.round(nearest.pep)} ms`);
          if (nearest.pat !== null) parts.push(`PAT ${Math.round(nearest.pat)} ms`);
        }
        const tip = parts.join(' · ');
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(tip).width + 12;
        const bx = clamp(px + 8, 6, Math.max(6, width - tw - 6));
        const by = height - 24;
        ctx.fillStyle = p.probeBg;
        ctx.strokeStyle = p.probeBorder;
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeRect(bx, by, tw, 18);
        ctx.fillStyle = p.strongText;
        ctx.fillText(tip, bx + 6, by + 12);
        ctx.restore();
      }
    },
    []
  );

  const handleScopePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    hoverXRef.current = clamp((e.clientX - rect.left) / rect.width, 0, 1);
  };

  // --- Collision-Free Electromechanical Timeline ---------------------------
  const timelineEndMs = Math.max(
    450,
    (timing.qt?.m ?? 0) + 60,
    (timing.pat?.m ?? 0) + 60,
    (timing.torsion?.m ?? 0) + 60
  );

  const laidOutMarks = useMemo(() => {
    const raw: TimelineMarkInput[] = [
      {
        key: 'r',
        label: 'R-peak',
        intuitive: 'Spark',
        frontier: 'Dipole R',
        ms: 0,
        spread: 0,
        color: channelColor(CHANNELS[0])
      }
    ];
    if (timing.qrs) {
      raw.push({
        key: 'qrs',
        label: 'QRS end',
        intuitive: 'Spark done',
        frontier: 'Wavefront end',
        ms: timing.qrs.m,
        spread: timing.qrs.s,
        color: isDarkMode ? '#38bdf8' : '#0284c7'
      });
    }
    if (timing.pep && enabled.scg) {
      raw.push({
        key: 'pep',
        label: 'Valve (PEP)',
        intuitive: 'Valve opens',
        frontier: 'AO Recoil (PEP)',
        ms: timing.pep.m,
        spread: timing.pep.s,
        color: channelColor(CHANNELS[1])
      });
    }
    if (timing.pat && enabled.ppg) {
      raw.push({
        key: 'pat',
        label: 'Pulse (PAT)',
        intuitive: 'Finger pulse',
        frontier: 'Wave arrival (PAT)',
        ms: timing.pat.m,
        spread: timing.pat.s,
        color: channelColor(CHANNELS[3])
      });
    }
    if (timing.torsion && enabled.torsion) {
      raw.push({
        key: 'torsion',
        label: 'Twist* (model)',
        intuitive: 'Peak twist*',
        frontier: 'Helical apex*',
        ms: timing.torsion.m,
        spread: timing.torsion.s,
        color: channelColor(CHANNELS[2]),
        isModel: true
      });
    }
    if (timing.qt) {
      raw.push({
        key: 'qt',
        label: 'T end (QT)',
        intuitive: 'Reset',
        frontier: 'Repolarized (QT)',
        ms: timing.qt.m,
        spread: timing.qt.s,
        color: isDarkMode ? '#94a3b8' : '#475569'
      });
    }
    return layoutTimelineMarks(raw, timelineEndMs);
  }, [timing, enabled.scg, enabled.ppg, enabled.torsion, timelineEndMs, channelColor, isDarkMode]);

  // --- Provenance Badges & Coaching Copy -----------------------------------
  const renderProvBadge = (p: ChannelProvenance) => {
    const map: Record<ChannelProvenance, { text: string; cls: string }> = {
      MEASURED: {
        text: isIntuitive ? 'real' : 'measured',
        cls: isDarkMode
          ? 'text-emerald-300 border-emerald-700/80 bg-emerald-950/30'
          : 'text-emerald-800 border-emerald-300 bg-emerald-50'
      },
      SIMULATED: {
        text: isIntuitive ? 'demo' : 'simulated',
        cls: isDarkMode
          ? 'text-sky-300 border-sky-700/80 bg-sky-950/30'
          : 'text-sky-800 border-sky-300 bg-sky-50'
      },
      SCHEMATIC: {
        text: isIntuitive ? 'timing' : 'schematic',
        cls: isDarkMode
          ? 'text-cyan-300 border-cyan-700/80 bg-cyan-950/30'
          : 'text-cyan-800 border-cyan-300 bg-cyan-50'
      },
      MODEL: {
        text: isIntuitive ? 'modeled' : 'model',
        cls: isDarkMode
          ? 'text-amber-300 border-amber-700/80 bg-amber-950/30'
          : 'text-amber-800 border-amber-300 bg-amber-50'
      },
      WARMING_UP: {
        text: isIntuitive ? 'warming' : 'warmup',
        cls: isDarkMode
          ? 'text-violet-300 border-violet-700/80 bg-violet-950/30'
          : 'text-violet-800 border-violet-300 bg-violet-50'
      },
      UNAVAILABLE: {
        text: isIntuitive ? 'off' : 'unavailable',
        cls: isDarkMode
          ? 'text-slate-400 border-slate-700 bg-slate-900/50'
          : 'text-slate-500 border-slate-300 bg-slate-100'
      }
    };
    const item = map[p];
    return (
      <span className={`px-1.5 py-0.5 rounded border text-[9px] leading-none font-mono ${item.cls}`}>
        {item.text}
      </span>
    );
  };

  const coachingCue = useMemo(() => {
    if (sqiGate.signalNoisy) {
      return isIntuitive
        ? 'Pause and sit still briefly until the signal settles — noisy beats are held out so your timing averages stay honest.'
        : 'SQI gate engaged: beat ledger updates and baseline saving are paused until artifact rate drops below 20%.';
    }
    if (summary.liveCount === 0) {
      return isIntuitive
        ? 'Waiting for a heartbeat signal. Connect a chest strap, start demo mode, or activate the fingertip camera pulse.'
        : 'No live carrier channels. Connect Polar H10 (ECG + SCG) or start demo mode; enable Optical Gate for PPG.';
    }
    if (summary.warmingUp || summary.compositeQuality === null) {
      return isIntuitive
        ? `Collecting clean heartbeats (${displayBeats.length}/${MIN_BEATS_FOR_STATS}) to lock in timing averages.`
        : `Calibrating multi-channel carrier (${displayBeats.length}/${MIN_BEATS_FOR_STATS} clean beats) before scoring pairwise lag stability.`;
    }
    const weakMeta = weakest ? CHANNELS.find(c => c.id === weakest.id) : null;
    const weakLabel = weakMeta ? (isIntuitive ? weakMeta.intuitive : weakMeta.short) : null;
    const weakReason = weakest
      ? weakest.prov === 'UNAVAILABLE'
        ? isIntuitive
          ? 'off'
          : 'unavailable'
        : weakest.prov === 'WARMING_UP'
          ? 'warming up'
          : `${weakest.quality}%`
      : '';
    const sourceTag = sourceMode === 'SIMULATOR' ? (isIntuitive ? ' (demo)' : ' [SIM]') : '';

    if (isIntuitive) {
      return `${summary.liveCount} of 4 tracks active${sourceTag}, clarity ${summary.compositeQuality}%.${
        weakLabel ? ` Weakest track: ${weakLabel} (${weakReason}).` : ''
      } Slow, steady breathing helps the views line up smoothly.`;
    }
    const transitStr =
      timing.pep && timing.pat
        ? ` PEP ${Math.round(timing.pep.m)} ms, PAT ${Math.round(timing.pat.m)} ms, PTT ${Math.round(
            timing.ptt ? timing.ptt.m : timing.pat.m - timing.pep.m
          )} ms.`
        : '';
    return `Composite sensor quality ${summary.compositeQuality}% (${summary.sensorLiveCount} sensor channel(s)${sourceTag}, torsion model excluded).${transitStr}${
      weakLabel ? ` Weakest link: ${weakLabel} (${weakReason}).` : ''
    }`;
  }, [
    sqiGate.signalNoisy,
    summary.liveCount,
    summary.warmingUp,
    summary.compositeQuality,
    summary.sensorLiveCount,
    displayBeats.length,
    weakest,
    sourceMode,
    isIntuitive,
    timing.pep,
    timing.pat,
    timing.ptt
  ]);

  const panelCls = isDarkMode
    ? 'bg-slate-900/45 border-slate-800/85'
    : 'bg-slate-50 border-slate-200';
  const mutedTextCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const subtleTextCls = isDarkMode ? 'text-slate-500' : 'text-slate-500';

  const headerValue: string | number = sqiGate.signalNoisy
    ? 'SQI'
    : summary.compositeQuality !== null
      ? summary.compositeQuality
      : summary.warmingUp
        ? `${Math.min(displayBeats.length, MIN_BEATS_FOR_STATS)}/${MIN_BEATS_FOR_STATS}`
        : '--';
  const headerUnit = sqiGate.signalNoisy
    ? 'gate'
    : summary.compositeQuality !== null
      ? '%'
      : summary.warmingUp
        ? 'cal'
        : '';
  const headerAccent = sqiGate.signalNoisy
    ? '#f59e0b'
    : summary.compositeQuality !== null
      ? summary.compositeQuality >= 70
        ? '#10b981'
        : '#22d3ee'
      : '#94a3b8';

  const pttMeanMs = timing.ptt
    ? Math.round(timing.ptt.m)
    : timing.pep && timing.pat && timing.pat.m - timing.pep.m > 20
      ? Math.round(timing.pat.m - timing.pep.m)
      : null;

  const deltaPepMs =
    activeBaseline?.pepMs !== null && activeBaseline?.pepMs !== undefined && timing.pep
      ? Math.round(timing.pep.m - activeBaseline.pepMs)
      : null;
  const deltaPttMs =
    activeBaseline?.pttMs !== null && activeBaseline?.pttMs !== undefined && pttMeanMs !== null
      ? Math.round(pttMeanMs - activeBaseline.pttMs)
      : null;

  const pttProvenance: MetricProvenance =
    summary.kpiProvenance === 'MEASURED' &&
    summary.channels.scg.prov === 'MEASURED' &&
    summary.channels.ppg.prov === 'MEASURED'
      ? 'MEASURED'
      : 'MODEL';

  const warmupPct = Math.min(100, Math.round((displayBeats.length / MIN_BEATS_FOR_STATS) * 100));
  const scgLiveForNote =
    summary.channels.scg.prov === 'MEASURED' || summary.channels.scg.prov === 'SIMULATED';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={copy.title}
      subtitle={copy.subtitle}
      icon={<Layers className="w-4 h-4 text-cyan-400" />}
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
          label={copy.headerLabel}
          value={headerValue}
          unit={headerUnit}
          accentColor={headerAccent}
        />
      }
      haloAccentHex={sqiGate.signalNoisy ? '#f59e0b' : '#06b6d4'}
      haloIntensity={
        summary.compositeQuality !== null ? summary.compositeQuality / 100 : 0.15
      }
      coachingPrefix={copy.coachingPrefix}
      coachingAccentColor={headerAccent}
      coachingCue={coachingCue}
      audioOverride={{
        active: audioOn,
        onToggle: handleToggleAudio,
        onStop: () => bioinfoCarrierAudio.stop(),
        onPreempt: () => bioinfoCarrierAudio.stop(),
        profileLabel: copy.audioProfileLabel,
        tuningSummary: `128 Hz · ${bioinfoCarrierAudio.getBeatHz().toFixed(1)} Hz beat`
      }}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Protection Gate Banner */}
        {sqiGate.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-400" />
              <span className="font-medium leading-snug break-words">{copy.sqiBanner}</span>
            </div>
            <span className="font-mono text-[10px] shrink-0">
              {sqiGate.artifactPct > 0 ? `${sqiGate.artifactPct}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Honest Simulator Provenance Notice */}
        {sourceMode === 'SIMULATOR' && (
          <div
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-sky-500/35 bg-sky-950/25 text-sky-200'
                : 'border-sky-300 bg-sky-50 text-sky-900'
            }`}
          >
            <span className="leading-snug break-words">{copy.simNotice}</span>
            <span className="font-mono text-[10px] uppercase tracking-wider shrink-0 opacity-85">
              SIMULATED
            </span>
          </div>
        )}

        {/* Master-Mute or Baseline Action Notice */}
        {(audioNotice || baselineNotice) && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-cyan-500/35 bg-cyan-950/25 text-cyan-200'
                : 'border-cyan-300 bg-cyan-50 text-cyan-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice || baselineNotice}</span>
            <button
              type="button"
              onClick={() => {
                setAudioNotice(null);
                setBaselineNotice(null);
              }}
              aria-label="Dismiss notice"
              className="p-0.5 rounded opacity-75 hover:opacity-100 shrink-0"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Layer 2: Channel Toggles + Unified Breath Pacer + Opt-in Audio + Freeze + CSV */}
        <ModuleActionStrip
          left={
            <>
              {CHANNELS.map(ch => {
                const on = enabled[ch.id];
                const col = channelColor(ch);
                const chLabel = isIntuitive ? ch.intuitive : ch.short;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setEnabled(prev => ({ ...prev, [ch.id]: !prev[ch.id] }))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                      on
                        ? isDarkMode
                          ? 'bg-slate-800/90 text-slate-100 border-slate-700'
                          : 'bg-white text-slate-900 border-slate-300 shadow-sm'
                        : isDarkMode
                          ? 'bg-slate-900/40 text-slate-500 border-slate-800/70'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: on ? col : '#64748b' }}
                    />
                    <span>{chLabel}</span>
                    {renderProvBadge(summary.channels[ch.id].prov)}
                  </button>
                );
              })}
              {summary.activeIds.length < 4 && (
                <button
                  type="button"
                  onClick={() => setEnabled(ALL_ON)}
                  className={`text-[11px] font-mono px-2 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                      : 'border-slate-200 text-slate-700 hover:text-slate-950 hover:border-slate-300'
                  }`}
                >
                  Show all 4
                </button>
              )}
            </>
          }
          right={
            <>
              {canControlPacer ? (
                <ActionToggleButton
                  active={Boolean(linkedPacer?.running)}
                  onClick={handleLinkedPacerToggle}
                  icon={<Wind size={11} />}
                  label={
                    linkedPacer?.running
                      ? `${linkedPacer.phaseLabel}${
                          linkedPacer.rateBpm ? ` · ${linkedPacer.rateBpm.toFixed(1)}/m` : ''
                        }`
                      : isIntuitive
                        ? 'Slow Breath 6/m'
                        : 'Pace 6.0/m'
                  }
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title="Link to the app's unified Breath Pacer (never starts a duplicate pacer)"
                />
              ) : chestRespBpm && chestRespBpm >= 3 && chestRespBpm <= 30 ? (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono whitespace-nowrap shrink-0 ${panelCls} ${mutedTextCls}`}
                >
                  <Wind size={11} />
                  Chest {chestRespBpm.toFixed(1)}/m
                </span>
              ) : null}

              <ActionToggleButton
                active={audioOn}
                onClick={handleToggleAudio}
                icon={audioOn ? <Headphones size={11} /> : <VolumeX size={11} />}
                label={
                  isIntuitive
                    ? audioOn
                      ? 'Sound On'
                      : 'Sound Off'
                    : audioOn
                      ? 'Carrier Audio On'
                      : 'Carrier Audio'
                }
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Opt-in stereo 128 Hz carrier bed synced to master volume and mute"
              />

              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="amber"
                isDarkMode={isDarkMode}
              />

              <ActionToggleButton
                active={false}
                onClick={handleExportCsv}
                disabled={displayBeats.length === 0}
                icon={<Download size={11} />}
                label="CSV"
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Export multi-channel beat timing ledger to CSV"
              />
            </>
          }
        />

        {/* Layer 3: 60 fps Synchronized 4-Lane Oscilloscope */}
        <div
          onPointerMove={handleScopePointer}
          onPointerLeave={() => {
            hoverXRef.current = null;
          }}
          className={`w-full h-72 rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/85' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Four-lane 60 fps cardiac signal scope: ECG, thoracic SCG, modeled LV torsion, and optical PPG"
          />
        </div>

        {/* Layer 4: Collision-Free Electromechanical Sequence Timeline + Resting Baseline */}
        <div className={`rounded-lg border p-3 min-w-0 ${panelCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 text-[11px] font-mono">
            <span className={mutedTextCls}>{copy.timelineHeading}</span>
            <div className="flex flex-wrap items-center gap-2">
              <span className={subtleTextCls}>
                {displayBeats.length} beats
                {timing.rr
                  ? isIntuitive
                    ? ` · ${Math.round(timing.rr.m)} ms apart`
                    : ` · RR ${Math.round(timing.rr.m)}±${Math.round(timing.rr.s)} ms`
                  : bpm > 0
                    ? ` · ${Math.round(bpm)} bpm`
                    : ''}
              </span>

              <button
                type="button"
                onClick={handleCaptureBaseline}
                disabled={sqiGate.signalNoisy || displayBeats.length < MIN_BEATS_FOR_STATS}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-900/70 text-slate-200 hover:border-cyan-500/60'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-500'
                }`}
                title={
                  isHardwareMode
                    ? 'Save current resting intervals to local hardware baseline'
                    : 'Capture session-only baseline (never persisted in demo mode)'
                }
              >
                <Bookmark size={10} />
                <span>{activeBaseline ? 'Update Baseline' : 'Set Baseline'}</span>
              </button>

              {activeBaseline && (
                <button
                  type="button"
                  onClick={handleClearBaseline}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap ${
                    isDarkMode
                      ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Explicit Warmup Strip during first 4 clean beats */}
          {displayBeats.length < MIN_BEATS_FOR_STATS ? (
            <div className="py-2 space-y-1.5">
              <div className={`flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono ${mutedTextCls}`}>
                <span>
                  {displayBeats.length === 0
                    ? isIntuitive
                      ? 'Waiting for heartbeats to map the cycle...'
                      : 'Awaiting clean beats with QRS / PEP / PAT timing...'
                    : isIntuitive
                      ? `Warming up (${displayBeats.length} of ${MIN_BEATS_FOR_STATS} steady heartbeats)...`
                      : `Warming up beat ledger (${displayBeats.length}/${MIN_BEATS_FOR_STATS} clean beats)...`}
                </span>
                <span className="tabular-nums">{warmupPct}%</span>
              </div>
              <div
                className={`h-1.5 w-full rounded-full overflow-hidden ${
                  isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
                }`}
              >
                <div
                  className="h-full rounded-full bg-cyan-500 transition-all duration-300"
                  style={{ width: `${warmupPct}%` }}
                />
              </div>
            </div>
          ) : laidOutMarks.length <= 1 ? (
            <div className={`text-[11px] font-mono py-2 ${subtleTextCls}`}>
              {isIntuitive
                ? 'Beats arriving — waiting for timing markers from active sensors.'
                : 'Beats detected — awaiting QRS/QT, SCG PEP, or optical PAT fiducials.'}
            </div>
          ) : (
            <div className="relative h-16 mx-1">
              <div
                className={`absolute left-0 right-0 top-7 h-px ${
                  isDarkMode ? 'bg-slate-700' : 'bg-slate-300'
                }`}
              />
              {laidOutMarks.map(m => {
                const transformCls =
                  m.align === 'left'
                    ? 'translate-x-0'
                    : m.align === 'right'
                      ? '-translate-x-full'
                      : '-translate-x-1/2';
                const markTitle = isIntuitive ? m.intuitive : m.label;
                return (
                  <React.Fragment key={m.key}>
                    {m.bandWidthPct > 0 && (
                      <div
                        className="absolute top-[22px] h-3 rounded-sm"
                        style={{
                          left: `${m.bandLeftPct}%`,
                          width: `${m.bandWidthPct}%`,
                          backgroundColor: m.color,
                          opacity: 0.2,
                          transition: 'left 0.6s ease, width 0.6s ease'
                        }}
                      />
                    )}
                    <div
                      className="absolute top-[23px] w-2.5 h-2.5 -ml-[5px] rounded-full border"
                      style={{
                        left: `${m.pctPos}%`,
                        backgroundColor: m.isModel ? 'transparent' : m.color,
                        borderColor: m.color,
                        transition: 'left 0.6s ease'
                      }}
                    />
                    <div
                      className={`absolute text-[10px] font-mono whitespace-nowrap ${transformCls} ${
                        m.row === 'top' ? 'top-0' : 'top-10'
                      }`}
                      style={{
                        left: `${m.pctPos}%`,
                        color: m.color,
                        transition: 'left 0.6s ease'
                      }}
                    >
                      {markTitle}
                      {!isIntuitive && m.ms > 0 ? ` ${Math.round(m.ms)}` : ''}
                      {!isIntuitive && m.spread > 0 ? `±${Math.round(m.spread)}` : ''}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          )}

          {/* Baseline Delta Summary Strip */}
          {activeBaseline && (
            <div
              className={`mt-2 pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono ${
                isDarkMode ? 'border-slate-800/80 text-slate-300' : 'border-slate-200 text-slate-700'
              }`}
            >
              <span className={subtleTextCls}>
                {isHardwareMode ? 'Hardware baseline' : 'Session baseline (unsaved)'}:
                {activeBaseline.pepMs !== null ? ` PEP ${activeBaseline.pepMs} ms` : ''}
                {activeBaseline.pttMs !== null ? ` · PTT ${activeBaseline.pttMs} ms` : ''}
                {activeBaseline.compositeQuality !== null
                  ? ` · Clarity ${activeBaseline.compositeQuality}%`
                  : ''}
              </span>
              {(deltaPepMs !== null || deltaPttMs !== null) && (
                <span className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                  {deltaPepMs !== null ? `dPEP ${deltaPepMs >= 0 ? '+' : ''}${deltaPepMs} ms` : ''}
                  {deltaPepMs !== null && deltaPttMs !== null ? ' · ' : ''}
                  {deltaPttMs !== null ? `dPTT ${deltaPttMs >= 0 ? '+' : ''}${deltaPttMs} ms` : ''}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Layer 5: KPI Readouts + Pairwise Timing-Stability Matrix */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 min-w-0">
          <div className="grid grid-cols-2 md:grid-cols-1 gap-2.5 min-w-0">
            <MetricReadout
              label={copy.compositeLabel}
              value={
                summary.compositeQuality !== null
                  ? summary.compositeQuality
                  : summary.warmingUp
                    ? 'Warmup'
                    : '--'
              }
              unit={summary.compositeQuality !== null ? '%' : ''}
              sublabel={
                summary.warmingUp && summary.compositeQuality === null
                  ? `${displayBeats.length}/${MIN_BEATS_FOR_STATS} beats · torsion excluded`
                  : sourceMode === 'SIMULATOR'
                    ? `${summary.sensorLiveCount} sim channel(s) · torsion excluded`
                    : `${summary.sensorLiveCount} sensor channel(s) · torsion excluded`
              }
              tooltip={
                isIntuitive
                  ? 'Average clarity of active sensor tracks. The modeled heart twist is excluded so it never inflates the score.'
                  : 'Mean signal quality across enabled measured/simulated sensor channels (ECG, SCG, PPG). Forward HVMB torsion model is excluded.'
              }
              provenance={summary.kpiProvenance}
              accentColor={
                summary.compositeQuality !== null && summary.compositeQuality >= 70
                  ? isDarkMode
                    ? '#34d399'
                    : '#059669'
                  : undefined
              }
              isDarkMode={isDarkMode}
            />

            <MetricReadout
              label={copy.pttLabel}
              value={pttMeanMs !== null ? pttMeanMs : '--'}
              unit={pttMeanMs !== null ? 'ms' : ''}
              sublabel={
                pttMeanMs !== null
                  ? timing.ptt && timing.ptt.n >= 2
                    ? `±${Math.round(timing.ptt.s)} ms across ${timing.ptt.n} paired beats`
                    : isIntuitive
                      ? 'pulse travel time'
                      : 'paired PAT - PEP'
                  : isIntuitive
                    ? 'needs chest motion + fingertip pulse'
                    : 'requires live SCG + optical PPG'
              }
              tooltip="Per-beat arterial Pulse Transit Time (PAT - PEP) isolating vascular wave transit from pre-ejection delay."
              provenance={pttProvenance}
              isDarkMode={isDarkMode}
            />

            <MetricReadout
              label={copy.couplingLabel}
              value={couplingStability !== null ? couplingStability : '--'}
              unit={couplingStability !== null ? '%' : ''}
              sublabel={
                weakest
                  ? `${copy.weakestPrefix}: ${
                      isIntuitive
                        ? CHANNELS.find(c => c.id === weakest.id)!.intuitive
                        : CHANNELS.find(c => c.id === weakest.id)!.short
                    } (${
                      weakest.prov === 'UNAVAILABLE'
                        ? isIntuitive
                          ? 'off'
                          : 'unavailable'
                        : weakest.prov === 'WARMING_UP'
                          ? 'warmup'
                          : `${weakest.quality}%`
                    })`
                  : isIntuitive
                    ? 'steady sensor pair timing'
                    : 'mean non-model sensor pair stability'
              }
              tooltip="Mean beat-to-beat lag stability across active non-model sensor pairs (ECG-SCG, ECG-PPG, SCG-PPG)."
              provenance={summary.kpiProvenance}
              isDarkMode={isDarkMode}
            />
          </div>

          <div className={`md:col-span-2 rounded-lg border p-3 min-w-0 ${panelCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px] font-mono">
              <span className={mutedTextCls}>{copy.matrixHeading}</span>
              <span className={subtleTextCls}>{copy.matrixFormula}</span>
            </div>

            <div className="grid grid-cols-5 gap-1 text-[10px] font-mono tabular-nums text-center min-w-0">
              <div />
              {CHANNELS.map(c => (
                <div
                  key={c.id}
                  className="leading-tight break-words py-1 font-medium"
                  style={{ color: enabled[c.id] ? channelColor(c) : '#64748b' }}
                >
                  {isIntuitive ? c.intuitive.split(' ').pop() : c.short}
                </div>
              ))}
              {CHANNELS.map((rowCh, rIdx) => (
                <React.Fragment key={rowCh.id}>
                  <div
                    className="text-left py-1.5 leading-tight break-words font-medium"
                    style={{ color: enabled[rowCh.id] ? channelColor(rowCh) : '#64748b' }}
                  >
                    {isIntuitive ? rowCh.intuitive.split(' ').pop() : rowCh.short}
                  </div>
                  {matrix[rIdx].map((cell, cIdx) => {
                    const base = `py-1 px-0.5 rounded border min-h-[2.5rem] flex flex-col items-center justify-center min-w-0 ${
                      isDarkMode
                        ? 'border-slate-800/80 text-slate-100'
                        : 'border-slate-200 text-slate-900'
                    }`;
                    if (cell.kind === 'diag') {
                      return (
                        <div
                          key={cIdx}
                          className={base}
                          style={{
                            backgroundColor: isDarkMode
                              ? 'rgba(148,163,184,0.08)'
                              : 'rgba(15,23,42,0.05)'
                          }}
                        />
                      );
                    }
                    if (cell.kind === 'off') {
                      return (
                        <div
                          key={cIdx}
                          className={`${base} ${subtleTextCls}`}
                          title={isIntuitive ? 'Signal hidden' : 'Channel disabled'}
                        >
                          ·
                        </div>
                      );
                    }
                    if (cell.kind === 'warming') {
                      return (
                        <div
                          key={cIdx}
                          className={`${base} ${isDarkMode ? 'text-violet-300' : 'text-violet-700'}`}
                          title={`Warming up: ${cell.have} of ${cell.need} clean beats`}
                        >
                          <span className="text-[9px]">
                            {cell.have}/{cell.need}
                          </span>
                        </div>
                      );
                    }
                    if (cell.kind === 'na') {
                      return (
                        <div
                          key={cIdx}
                          className={`${base} ${subtleTextCls}`}
                          title={
                            isIntuitive
                              ? 'Channel unavailable or waiting for signal'
                              : 'Channel unavailable or insufficient paired beats'
                          }
                        >
                          --
                        </div>
                      );
                    }
                    const op = Math.max(0.08, (cell.stability / 100) * (isDarkMode ? 0.36 : 0.24));
                    return (
                      <div
                        key={cIdx}
                        className={base}
                        title={
                          isIntuitive
                            ? `${Math.abs(cell.lagMs)} ms apart, varies by about ${cell.jitterMs} ms${
                                cell.model ? ' (includes modeled heart twist)' : ''
                              }`
                            : `Lag ${cell.lagMs} ms, SD ±${cell.jitterMs} ms across ${cell.n} beats${
                                cell.model ? ' (includes HVMB torsion model)' : ''
                              }`
                        }
                        style={{
                          backgroundColor: isDarkMode
                            ? `rgba(6, 182, 212, ${op.toFixed(2)})`
                            : `rgba(8, 145, 178, ${op.toFixed(2)})`,
                          transition: 'background-color 0.6s ease'
                        }}
                      >
                        <span className="font-semibold">
                          {cell.stability}
                          {cell.model ? '*' : ''}
                        </span>
                        <span className={`text-[9px] ${mutedTextCls}`}>
                          {cell.lagMs > 0 ? '+' : ''}
                          {cell.lagMs}ms
                        </span>
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>

            <div className={`mt-2.5 text-[10px] font-mono leading-relaxed break-words ${subtleTextCls}`}>
              {isIntuitive
                ? '* includes the modeled heart twist (synced to chest-motion timing when active). Fractions show warmup progress; dashes mean a track is off.'
                : `* torsion lag is ${
                    scgLiveForNote ? 'SCG-anchored (PEP + 0.78*LVET)' : 'QT-modeled (0.9*QT)'
                  }. Lag = column event - row event. Requires >=${MIN_BEATS_FOR_STATS} clean beats with both channels; SQI-rejected beats are excluded.`}
            </div>
          </div>
        </div>

        {/* Layer 6: Tri-Lens Scientific Panel */}
        <DualLensPanel
          laymanTitle="Four Live Tracks of One Heartbeat"
          laymanBody="Every heartbeat fires an electrical spark, makes a physical thump in your chest, twists the heart muscle like wringing a towel, and sends a pulse wave to your fingertip. Stacking all four tracks side by side shows which sensors are truly measuring you right now, which one is a computer model, and how steadily they stay in step."
          laymanTakeaway="Intuitive cue: Keep still and breathe smoothly around 6 breaths per minute; watch real sensor clarity stay high and pairwise lag numbers settle steadily."
          classicalTitle="Multi-Modal Cardiac Electromechanical Coupling"
          classicalBody="Each cardiac cycle generates phase-locked signatures in strict physiological order: electrical depolarization (ECG R-peak), aortic valve opening after the pre-ejection period (SCG PEP), and peripheral pulse foot arrival (optical PPG PAT). True per-beat PTT = PAT - PEP isolates arterial transit from electromechanical delay. Beat-to-beat lag SD quantifies coupling steadiness, while LV apical torsion is rendered explicitly as an HVMB forward model excluded from composite sensor quality."
          classicalFormula="PTT = PAT - PEP · Stability = 100 * exp(-sigma_lag / 20 ms)"
          frontierTitle="Cardiac Bioinformation Reference Carrier Hypothesis"
          frontierBody="Burleson & Schwartz (2005, Fig. 2) proposed that helical myocardial torsion, electromagnetic dipole radiation, acoustic valve recoil, and arterial pressure waves act together as a synchronized systemic reference carrier providing a coherent timing scaffold across peripheral tissues. The heuristic dB carrier index in this lens is an exploratory transform of composite sensor quality rather than a calibrated physical SNR."
          frontierCitation="Burleson & Schwartz (2005) Medical Hypotheses 64:1109-1116, Fig. 2"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
