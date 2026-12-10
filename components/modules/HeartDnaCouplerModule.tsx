import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  AlertTriangle,
  Award,
  Camera,
  Dna,
  Download,
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
  VolumeX,
  Waves,
  Wind
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { ThreeSceneHandles, ThreeStage } from '../shared/ThreeStage';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  SpectrumFluid,
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
  MetricReadout
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  BreathPhase,
  CepstrumMetrics,
  ChakraData,
  ChakraType,
  HeartDnaMetrics,
  VoiceMetrics
} from '../../types';
import {
  EMPTY_HEART_DNA_RECORDS,
  HEART_DNA_CONTROL_RATIOS,
  HEART_DNA_PSD_DB_MAX,
  HEART_DNA_PSD_DB_MIN,
  HEART_DNA_RUNG_COUNT,
  HEART_DNA_TREND_SAMPLE_MS,
  HEART_DNA_TREND_WINDOW_S,
  HeartDnaLockState,
  HeartDnaPersonalRecords,
  HeartDnaReadinessState,
  HeartDnaRungCategory,
  HeartDnaSnapshot,
  HeartDnaTrendSample,
  INITIAL_HEART_DNA_LOCK_STATE,
  appendHeartDnaTrendSample,
  canPersistHeartDnaData,
  computeHarmonicMarkers,
  computeMarkerRungMap,
  computeRungLevels,
  computeSpectralNoiseFloor,
  evaluateHeartDnaReadiness,
  evaluateHeartDnaSqiGate,
  foldVoiceIntoHrvBand,
  layoutNonOverlappingLabels,
  mergeHeartDnaRecords,
  prepareCepstrumPlotCache,
  prepareSpectralPlotCache,
  resolveHeartDnaProvenance,
  resolveHeartDnaSourceTag,
  sanitizeHeartDnaRecords,
  serializeSnapshotsToCsv,
  stepHeartDnaLockHysteresis
} from '../../services/heart_dnaDsp';
import { HeartDnaAudioState, heartDnaAudio } from '../../services/heart_dnaAudio';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge } from '../../services/breathSessionBridge';

interface HeartDnaCouplerModuleProps {
  id: string;
  index: number;
  heartDna: HeartDnaMetrics;
  spectrum: { f: number; p: number }[];
  cepstrum: CepstrumMetrics;
  chakras: ChakraData[];
  /** Optional live microphone voice metrics (from Sonic Mirror) for exploratory vocal sub-harmonic overlay. */
  voiceMetrics?: VoiceMetrics;
  /** Optional upstream SQI, hardware provenance, respiratory & unified breath pacer props. */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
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
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type SpectrumViewMode = 'SPECTRUM' | 'CEPSTRUM' | 'BANDS';

const RECORDS_STORAGE_KEY = 'heart.heart_dna.records.v1';
const PACER_TARGET_BPM = 6.0;
const PACER_INHALE_FRAC = 0.42;

const loadRecords = (): HeartDnaPersonalRecords => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...EMPTY_HEART_DNA_RECORDS };
  }
  try {
    const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_HEART_DNA_RECORDS };
    return sanitizeHeartDnaRecords(JSON.parse(raw));
  } catch {
    return { ...EMPTY_HEART_DNA_RECORDS };
  }
};

const saveRecords = (records: HeartDnaPersonalRecords): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Storage unavailable
  }
};

const clearSavedRecords = (): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(RECORDS_STORAGE_KEY);
  } catch {
    // Storage unavailable
  }
};

const fmt = (v: number | undefined, digits = 0, fallback = '--') =>
  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : fallback;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const downloadText = (filename: string, text: string, mime: string) => {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Download unavailable
  }
};

const RUNG_CATEGORY_HEX: Record<HeartDnaRungCategory, number> = {
  FUNDAMENTAL: 0x34d399,
  INTEGER: 0x38bdf8,
  PHI: 0xf59e0b
};

const BAND_LABELS: Record<'INTUITIVE' | 'CLASSICAL', Record<string, string>> = {
  INTUITIVE: {
    [ChakraType.CROWN]: 'Top',
    [ChakraType.THIRD_EYE]: 'Upper',
    [ChakraType.THROAT]: 'Mid-Hi',
    [ChakraType.HEART]: 'Heart',
    [ChakraType.SOLAR_PLEXUS]: 'Center',
    [ChakraType.SACRAL]: 'Low',
    [ChakraType.ROOT]: 'Deep'
  },
  CLASSICAL: {
    [ChakraType.CROWN]: 'B7',
    [ChakraType.THIRD_EYE]: 'B6',
    [ChakraType.THROAT]: 'B5',
    [ChakraType.HEART]: 'B4',
    [ChakraType.SOLAR_PLEXUS]: 'B3',
    [ChakraType.SACRAL]: 'B2',
    [ChakraType.ROOT]: 'B1'
  }
};

const MODE_LABELS: Record<'INTUITIVE' | 'CLASSICAL', Record<HeartDnaMetrics['dominantMode'], string>> = {
  INTUITIVE: {
    CALIBRATING: 'Listening',
    PHI_CASCADE: 'Golden harmony',
    INTEGER_HARMONIC: 'Clean musical overtones',
    MAYER_LOCK: 'Steady 10-second rhythm',
    INCOHERENT: 'Rhythm settling'
  },
  CLASSICAL: {
    CALIBRATING: 'WARMUP',
    PHI_CASCADE: 'PHI > CONTROL (EXPLORATORY)',
    INTEGER_HARMONIC: 'INTEGER OVERTONES',
    MAYER_LOCK: '0.10 Hz MAYER PEAK',
    INCOHERENT: 'BROADBAND / NO LOCK'
  }
};

const READINESS_LABELS: Record<'INTUITIVE' | 'CLASSICAL', Record<HeartDnaReadinessState, string>> = {
  INTUITIVE: {
    WAITING: 'Waiting for heartbeats',
    WARMUP: 'Warming up',
    STALE: 'Signal paused',
    SQI_GATED: 'Motion detected',
    READY: 'Live'
  },
  CLASSICAL: {
    WAITING: 'AWAITING SPECTRUM',
    WARMUP: 'BUFFERING FFT',
    STALE: 'FEED STALLED',
    SQI_GATED: 'SQI GATED',
    READY: 'TRACKING'
  }
};

interface HeartDnaLensCopy {
  title: string;
  subtitle: string;
  helixCaption: string;
  helixMetaphorTag: string;
  spectrumLegend: string;
  trendTitle: string;
  intLabel: string;
  phiLabel: string;
  ctrlLabel: string;
  tabSpectrum: string;
  tabCepstrum: string;
  tabBands: string;
  logOn: string;
  logOff: string;
  shellBtn: string;
  motionOn: string;
  motionOff: string;
  sqiTitle: string;
  sqiBody: (reason: 'EPOCH_REJECTED' | 'HIGH_ARTIFACT' | 'NONE', pct: number) => string;
  audioProfile: string;
  pacerStart: string;
  pacerStop: string;
  coachingPrefixReady: string;
  coachingPrefixWait: string;
  coachingPrefixGate: string;
  sourceLive: string;
  sourceSim: string;
  sourceUnverified: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', HeartDnaLensCopy> = {
  INTUITIVE: {
    title: 'Heart Rhythm Braid',
    subtitle: 'Exploratory 3D visual of repeating patterns in your heartbeat',
    helixCaption: 'Each rung is one rhythm speed (slow at bottom, fast at top). Brighter means stronger.',
    helixMetaphorTag: 'Exploratory 3D Metaphor',
    spectrumLegend: 'Blue: even echoes · Gold: golden echoes (exploratory) · Grey: random check',
    trendTitle: 'Last 5 minutes: which echoes are rising?',
    intLabel: 'Even',
    phiLabel: 'Golden',
    ctrlLabel: 'Random check',
    tabSpectrum: 'Echoes',
    tabCepstrum: 'Repeats',
    tabBands: '7 Zones',
    logOn: 'Show small peaks',
    logOff: 'Show big peaks',
    shellBtn: 'Glow shell',
    motionOn: 'Slow spin',
    motionOff: 'Still',
    sqiTitle: 'Signal noise detected -- tracking paused',
    sqiBody: (reason, pct) =>
      reason === 'EPOCH_REJECTED'
        ? 'Your strap signal had a bump or dropout. Sit still and check strap moisture; streaks and saved bests are paused until it clears.'
        : `About ${pct}% of recent beats looked noisy (above 20% limit). Sit softly still while the rhythm settles; trend and records are paused.`,
    audioProfile: 'Heart Braid Harmonic Tone',
    pacerStart: 'Pace 6/min',
    pacerStop: 'Stop Pace',
    coachingPrefixReady: 'Rhythm Braid',
    coachingPrefixWait: 'Warming Up',
    coachingPrefixGate: 'Signal Paused',
    sourceLive: 'Polar H10 Live',
    sourceSim: 'Demo Mode · Unsaved',
    sourceUnverified: 'Connect Sensor to Save'
  },
  CLASSICAL: {
    title: 'HRV Harmonic Overtone & Cepstrum Coupler',
    subtitle: 'Empirical 2f0/3f0 Fourier SNR vs. Exploratory Phi Ratios & 199-Draw Null Test',
    helixCaption: 'Helix rungs map live HRV PSD from 0.03 Hz (bottom) to 0.45 Hz (top); 3D DNA form is a visual metaphor.',
    helixMetaphorTag: 'EXPLORATORY 3D METAPHOR',
    spectrumLegend: 'Cyan: integer 2f0/3f0 · Amber: exploratory Phi · Grey dotted: control ratios (1.30, 1.85, 2.30x)',
    trendTitle: 'Harmonic Lock Trend (5 min rolling)',
    intLabel: 'Integer 2f/3f',
    phiLabel: 'Phi (Exploratory)',
    ctrlLabel: 'Control',
    tabSpectrum: 'Phi vs 2f/3f PSD',
    tabCepstrum: 'Cepstrum',
    tabBands: '7-Band PSD',
    logOn: 'Log (dB)',
    logOff: 'Linear',
    shellBtn: 'Standing Shell',
    motionOn: 'Slow motion',
    motionOff: 'Still',
    sqiTitle: 'SQI Gate Active -- Corrupted Epoch Excluded',
    sqiBody: (reason, pct) =>
      reason === 'EPOCH_REJECTED'
        ? 'Upstream sanitizer rejected the current HRV epoch. Trend logging, lock streaks, snapshots, and hardware records are paused.'
        : `Beat artifact rate is ${pct}% (>20% threshold). Trend updates, lock streaks, snapshots, and hardware records are paused until SQI recovers.`,
    audioProfile: 'Heart-DNA Harmonic Overtone Synth',
    pacerStart: 'Pace 0.10 Hz',
    pacerStop: 'Stop Pacer',
    coachingPrefixReady: 'Spectral Read',
    coachingPrefixWait: 'FFT Warmup',
    coachingPrefixGate: 'SQI Gated',
    sourceLive: 'Polar H10 Verified',
    sourceSim: 'Simulator · Model Only',
    sourceUnverified: 'Unverified · Unsaved'
  }
};

export const HeartDnaCouplerModule: React.FC<HeartDnaCouplerModuleProps> = ({
  id,
  index,
  heartDna,
  spectrum,
  cepstrum,
  chakras,
  voiceMetrics,
  epochRejected = false,
  artifactRate = 0,
  isConnected = false,
  isSimulating = false,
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

  const plain = globalLens === 'INTUITIVE';
  const lens: 'INTUITIVE' | 'CLASSICAL' = plain ? 'INTUITIVE' : 'CLASSICAL';
  const copy = LENS_COPY[lens];

  const [showFieldShell, setShowFieldShell] = useState(true);
  const [motionOn, setMotionOn] = useState(true);
  const [viewMode, setViewMode] = useState<SpectrumViewMode>('SPECTRUM');
  const [logScale, setLogScale] = useState(true);
  const [showVoiceOverlay, setShowVoiceOverlay] = useState(true);
  const [snapshots, setSnapshots] = useState<HeartDnaSnapshot[]>([]);
  const [trend, setTrend] = useState<HeartDnaTrendSample[]>([]);
  const [lockState, setLockState] = useState<HeartDnaLockState>(INITIAL_HEART_DNA_LOCK_STATE);
  const [records, setRecords] = useState<HeartDnaPersonalRecords>(() => loadRecords());
  const [audioState, setAudioState] = useState<HeartDnaAudioState>(() => heartDnaAudio.getState());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [bridgeSnap, setBridgeSnap] = useState(() => breathSessionBridge.getSnapshot());

  const audioNoticeTimerRef = useRef<number | null>(null);
  const lastFreshMsRef = useRef<number>(0);
  const hadSignalRef = useRef<boolean>(false);
  const lockStateRef = useRef<HeartDnaLockState>(INITIAL_HEART_DNA_LOCK_STATE);
  const spectrumLenRef = useRef<number>(spectrum.length);
  spectrumLenRef.current = spectrum.length;

  // Sync unified Breath Pacer bridge (never spawn a duplicate internal pacer)
  useEffect(() => {
    return breathSessionBridge.subscribe(setBridgeSnap);
  }, []);

  // Sync native audio state with audioArbiter preemption & global mute
  useEffect(() => {
    return heartDnaAudio.subscribe(setAudioState);
  }, []);

  // Pause/stop native audio immediately on hide, power-off, or unmount;
  // refresh clock when resuming visibility so re-expanding never falsely flashes STALE.
  useEffect(() => {
    if (!isPowered) {
      heartDnaAudio.stop();
    } else if (isHidden) {
      heartDnaAudio.onUnmount();
    } else if (spectrumLenRef.current > 0) {
      const now = Date.now();
      lastFreshMsRef.current = now;
      setNowTickMs(now);
    }
    return () => {
      heartDnaAudio.onUnmount();
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = null;
      }
    };
  }, [isHidden, isPowered]);

  // Precompute per-beat / per-spectrum DSP caches OUTSIDE the 60 fps canvas loop
  const voiceFold = useMemo(
    () => foldVoiceIntoHrvBand(voiceMetrics?.f0Hz ?? 0, heartDna.fundamentalHz),
    [voiceMetrics?.f0Hz, heartDna.fundamentalHz]
  );

  const noiseFloor = useMemo(
    () => computeSpectralNoiseFloor(spectrum, heartDna.noiseFloor),
    [spectrum, heartDna.noiseFloor]
  );

  const rungLevels = useMemo(
    () => computeRungLevels(spectrum, noiseFloor, HEART_DNA_RUNG_COUNT),
    [spectrum, noiseFloor]
  );

  const markerRungs = useMemo(
    () => computeMarkerRungMap(heartDna.fundamentalHz, HEART_DNA_RUNG_COUNT),
    [heartDna.fundamentalHz]
  );

  const spectralCache = useMemo(
    () => prepareSpectralPlotCache(spectrum, noiseFloor, HEART_DNA_PSD_DB_MIN, HEART_DNA_PSD_DB_MAX),
    [spectrum, noiseFloor]
  );

  const cepstrumCache = useMemo(
    () => prepareCepstrumPlotCache(cepstrum?.graphData),
    [cepstrum?.graphData]
  );

  const bandScoresCache = useMemo(() => {
    const n = chakras.length;
    const idx = new Float32Array(n);
    const vals = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      idx[i] = i;
      const s = chakras[i]?.score ?? 0;
      vals[i] = Number.isFinite(s) ? Math.max(0, Math.min(1, s)) : 0;
    }
    return { count: n, idx, vals };
  }, [chakras]);

  // Precompute visually smoothed 5-min trend buffers outside the 60 fps canvas loop
  const trendCache = useMemo(() => {
    const n = trend.length;
    if (n === 0) {
      return {
        count: 0,
        tEnd: 0,
        ts: new Float64Array(0),
        intSmooth: new Float64Array(0),
        phiSmooth: new Float64Array(0),
        ctrlSmooth: new Float64Array(0)
      };
    }
    const ts = new Float64Array(n);
    const intRaw = new Float64Array(n);
    const phiRaw = new Float64Array(n);
    const ctrlRaw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      ts[i] = trend[i].t;
      intRaw[i] = trend[i].integer;
      phiRaw[i] = trend[i].phi;
      ctrlRaw[i] = trend[i].control;
    }
    const sigma = n >= 6 ? 1.1 : 0;
    return {
      count: n,
      tEnd: ts[n - 1],
      ts,
      intSmooth: sigma > 0 ? smoothGaussian1D(intRaw, sigma) : intRaw,
      phiSmooth: sigma > 0 ? smoothGaussian1D(phiRaw, sigma) : phiRaw,
      ctrlSmooth: sigma > 0 ? smoothGaussian1D(ctrlRaw, sigma) : ctrlRaw
    };
  }, [trend]);

  // Track freshness timestamp whenever valid spectrum packets arrive
  useEffect(() => {
    if (spectrum.length > 0) {
      const now = Date.now();
      lastFreshMsRef.current = now;
      hadSignalRef.current = true;
      setNowTickMs(now);
    }
  }, [spectrum, heartDna.fundamentalHz, heartDna.conformationalCouplingIndex]);

  const sqiGate = useMemo(
    () => evaluateHeartDnaSqiGate({ epochRejected, artifactRate }),
    [epochRejected, artifactRate]
  );

  const readiness = useMemo(
    () =>
      evaluateHeartDnaReadiness({
        spectrumCount: spectralCache.count,
        fundamentalHz: heartDna.fundamentalHz,
        dominantMode: heartDna.dominantMode,
        lastFreshMs: lastFreshMsRef.current,
        nowMs: nowTickMs,
        sqiGated: sqiGate.gated
      }),
    [spectralCache.count, heartDna.fundamentalHz, heartDna.dominantMode, nowTickMs, sqiGate.gated]
  );

  const sourceTag = useMemo(
    () => resolveHeartDnaSourceTag({ isConnected, isSimulating }),
    [isConnected, isSimulating]
  );

  const canPersist = useMemo(
    () =>
      canPersistHeartDnaData({
        isConnected,
        isSimulating,
        isReady: readiness.isReady,
        sqiGated: sqiGate.gated
      }),
    [isConnected, isSimulating, readiness.isReady, sqiGate.gated]
  );

  const palette = useMemo(
    () =>
      isDarkMode
        ? {
            bg: '#070a10',
            grid: 'rgba(148,163,184,0.11)',
            axis: '#94a3b8',
            text: '#e2e8f0',
            muted: '#64748b',
            psdStroke: '#38bdf8',
            psdGlow: 'rgba(56, 189, 248, 0.25)',
            psdFillTop: 'rgba(34, 211, 238, 0.36)',
            psdFillBot: 'rgba(34, 211, 238, 0.02)',
            cepStroke: '#a78bfa',
            cepGlow: 'rgba(167, 139, 250, 0.25)',
            cepFillTop: 'rgba(167, 139, 250, 0.34)',
            cepFillBot: 'rgba(167, 139, 250, 0.02)',
            cepPeak: '#c4b5fd',
            f0: '#34d399',
            int: '#38bdf8',
            phi: '#f59e0b',
            voice: '#e879f9',
            mayerBand: 'rgba(52, 211, 153, 0.10)',
            intFillTop: 'rgba(56, 189, 248, 0.18)',
            phiFillTop: 'rgba(245, 158, 11, 0.16)'
          }
        : {
            bg: '#f8fafc',
            grid: 'rgba(15,23,42,0.09)',
            axis: '#475569',
            text: '#0f172a',
            muted: '#64748b',
            psdStroke: '#0284c7',
            psdGlow: 'rgba(2, 132, 199, 0.18)',
            psdFillTop: 'rgba(2, 132, 199, 0.22)',
            psdFillBot: 'rgba(2, 132, 199, 0.02)',
            cepStroke: '#7c3aed',
            cepGlow: 'rgba(124, 58, 237, 0.16)',
            cepFillTop: 'rgba(124, 58, 237, 0.22)',
            cepFillBot: 'rgba(124, 58, 237, 0.02)',
            cepPeak: '#6d28d9',
            f0: '#059669',
            int: '#0284c7',
            phi: '#d97706',
            voice: '#a21caf',
            mayerBand: 'rgba(5, 150, 105, 0.11)',
            intFillTop: 'rgba(2, 132, 199, 0.14)',
            phiFillTop: 'rgba(217, 119, 6, 0.13)'
          },
    [isDarkMode]
  );

  // Fluid state refs (all reset cleanly when buffers clear to [])
  const spectralFluidRef = useRef({
    psdLin: new SpectrumFluid({ omega: 4.8, floor: 0 }),
    psdLog: new SpectrumFluid({ omega: 4.8 }),
    cep: new SpectrumFluid({ omega: 4.8, floor: 0 }),
    bands: new SpectrumFluid({ omega: 5.5, floor: 0 }),
    f0: 0,
    domQ: 0,
    xs: new Float32Array(0),
    ys: new Float32Array(0)
  });

  const trendFluidRef = useRef({
    lastInt: 0,
    lastPhi: 0,
    lastCtrl: 0,
    primed: false,
    xs: new Float32Array(0),
    ys: new Float32Array(0)
  });

  // Explicit empty-buffer reset so stale caches & trends NEVER linger after disconnect/reset
  useEffect(() => {
    if (spectrum.length === 0) {
      const fl = spectralFluidRef.current;
      fl.psdLin.reset();
      fl.psdLog.reset();
      fl.f0 = 0;
      trendFluidRef.current.primed = false;
      trendFluidRef.current.lastInt = 0;
      trendFluidRef.current.lastPhi = 0;
      trendFluidRef.current.lastCtrl = 0;
      lastFreshMsRef.current = 0;
      if (hadSignalRef.current) {
        hadSignalRef.current = false;
        setTrend([]);
        lockStateRef.current = INITIAL_HEART_DNA_LOCK_STATE;
        setLockState(INITIAL_HEART_DNA_LOCK_STATE);
      }
    }
  }, [spectrum.length]);

  useEffect(() => {
    if (!cepstrum?.graphData || cepstrum.graphData.length === 0) {
      spectralFluidRef.current.cep.reset();
      spectralFluidRef.current.domQ = 0;
    }
  }, [cepstrum?.graphData?.length]);

  useEffect(() => {
    if (chakras.length === 0) {
      spectralFluidRef.current.bands.reset();
    }
  }, [chakras.length]);

  // Keep native audio smoothly modulated when active, visible, and powered
  const linkedOrbScale = bridgeSnap?.isRunning ? bridgeSnap.orbScale : null;
  useEffect(() => {
    if (!audioState.active || isHidden || !isPowered) return;
    heartDnaAudio.update({
      couplingIndex: heartDna.conformationalCouplingIndex,
      integerLock: heartDna.integerHarmonicLock,
      phiLock: heartDna.phiCascadeLock,
      sqiGated: sqiGate.gated,
      isReady: readiness.isReady,
      breathScale: linkedOrbScale
    });
  }, [
    audioState.active,
    isHidden,
    isPowered,
    heartDna.conformationalCouplingIndex,
    heartDna.integerHarmonicLock,
    heartDna.phiCascadeLock,
    sqiGate.gated,
    readiness.isReady,
    linkedOrbScale
  ]);

  // Refs for interval tick (avoids restarting interval on every heartbeat render)
  const tickInputRef = useRef({
    heartDna,
    spectralCount: spectralCache.count,
    sqiGated: sqiGate.gated,
    isConnected,
    isSimulating
  });
  tickInputRef.current = {
    heartDna,
    spectralCount: spectralCache.count,
    sqiGated: sqiGate.gated,
    isConnected,
    isSimulating
  };

  // Rolling 5-min trend, freshness clock, lock hysteresis & hardware-only PR persistence.
  // Completely paused when `isHidden || !isPowered`.
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      setNowTickMs(nowMs);

      const {
        heartDna: hd,
        spectralCount,
        sqiGated,
        isConnected: hwConn,
        isSimulating: simOn
      } = tickInputRef.current;

      const rd = evaluateHeartDnaReadiness({
        spectrumCount: spectralCount,
        fundamentalHz: hd.fundamentalHz,
        dominantMode: hd.dominantMode,
        lastFreshMs: lastFreshMsRef.current,
        nowMs,
        sqiGated
      });

      // Step lock hysteresis synchronously via ref (immediately pauses/unlocks on warmup, stale, or SQI gate)
      const nextLock = stepHeartDnaLockHysteresis(lockStateRef.current, {
        isReady: rd.isReady,
        sqiGated,
        couplingIndex: hd.conformationalCouplingIndex,
        fundamentalSnr: hd.fundamentalSnr ?? 0,
        dtSec: HEART_DNA_TREND_SAMPLE_MS / 1000
      });
      lockStateRef.current = nextLock;
      setLockState(nextLock);

      // Only append clean, ready samples to the rolling 5-minute trend
      if (!rd.isReady || sqiGated) return;

      const nowSec = nowMs / 1000;
      setTrend(prev =>
        appendHeartDnaTrendSample(
          prev,
          {
            t: nowSec,
            integer: hd.integerHarmonicLock,
            phi: hd.phiCascadeLock,
            control: hd.controlLock ?? 0,
            coupling: hd.conformationalCouplingIndex
          },
          HEART_DNA_TREND_WINDOW_S
        )
      );

      // Real-hardware-only persistence of personal bests
      const allowPersist = canPersistHeartDnaData({
        isConnected: hwConn,
        isSimulating: simOn,
        isReady: rd.isReady,
        sqiGated
      });
      if (allowPersist) {
        setRecords(prev => {
          const merged = mergeHeartDnaRecords(
            prev,
            {
              couplingIndex: hd.conformationalCouplingIndex,
              integerLock: hd.integerHarmonicLock,
              phiLock: hd.phiCascadeLock,
              streakSec: nextLock.streakSec,
              fundamentalSnr: hd.fundamentalSnr ?? 0,
              nowMs
            },
            true
          );
          if (merged.changed) {
            saveRecords(merged.records);
          }
          return merged.records;
        });
      }
    }, HEART_DNA_TREND_SAMPLE_MS);

    return () => window.clearInterval(timer);
  }, [isHidden, isPowered]);

  // Ref for Three.js 3D helix animation
  const liveRef = useRef({
    heartDna,
    showFieldShell,
    motionOn,
    rungLevels,
    markerRungs,
    isReady: readiness.isReady,
    sqiGated: sqiGate.gated
  });
  liveRef.current = {
    heartDna,
    showFieldShell,
    motionOn,
    rungLevels,
    markerRungs,
    isReady: readiness.isReady,
    sqiGated: sqiGate.gated
  };

  const handleInitHelix = useCallback((handles: ThreeSceneHandles) => {
    const { scene, isSoftwareGl } = handles;
    const root = new THREE.Group();
    scene.add(root);

    const helixGroup = new THREE.Group();
    root.add(helixGroup);

    const turns = 2.4;
    const heightSpan = 4.0;
    const baseRadius = 0.72;
    const curvePtsA: THREE.Vector3[] = [];
    const curvePtsB: THREE.Vector3[] = [];
    const samples = 80;

    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const y = (u - 0.5) * heightSpan;
      const ang = u * Math.PI * 2 * turns;
      curvePtsA.push(new THREE.Vector3(Math.cos(ang) * baseRadius, y, Math.sin(ang) * baseRadius));
      // Major/minor groove offset (~148 deg rather than 180 deg for B-DNA asymmetry)
      const angB = ang + Math.PI * 0.82;
      curvePtsB.push(new THREE.Vector3(Math.cos(angB) * baseRadius, y, Math.sin(angB) * baseRadius));
    }

    const tubeSeg = isSoftwareGl ? 64 : 110;
    const radSeg = isSoftwareGl ? 8 : 14;
    const backboneTubeA = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePtsA), tubeSeg, 0.065, radSeg, false);
    const backboneTubeB = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePtsB), tubeSeg, 0.065, radSeg, false);

    const matA = new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4,
      roughness: 0.25,
      metalness: 0.45,
      clearcoat: 0.7,
      emissive: 0x083344,
      emissiveIntensity: 0.35
    });
    const matB = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      roughness: 0.25,
      metalness: 0.45,
      clearcoat: 0.7,
      emissive: 0x451a03,
      emissiveIntensity: 0.35
    });

    helixGroup.add(new THREE.Mesh(backboneTubeA, matA));
    helixGroup.add(new THREE.Mesh(backboneTubeB, matB));

    const rungGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 8);
    const nodeGeo = new THREE.SphereGeometry(0.06, 10, 10);
    const neutral = new THREE.Color(0x64748b);
    const rungs: { mat: THREE.MeshStandardMaterial; level: number }[] = [];
    const upVec = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < HEART_DNA_RUNG_COUNT; i++) {
      const u = (i + 0.5) / HEART_DNA_RUNG_COUNT;
      const y = (u - 0.5) * heightSpan;
      const ang = u * Math.PI * 2 * turns;
      const angB = ang + Math.PI * 0.82;
      const pA = new THREE.Vector3(Math.cos(ang) * baseRadius, y, Math.sin(ang) * baseRadius);
      const pB = new THREE.Vector3(Math.cos(angB) * baseRadius, y, Math.sin(angB) * baseRadius);

      const dir = new THREE.Vector3().subVectors(pB, pA);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);

      const mat = new THREE.MeshStandardMaterial({
        color: neutral.clone(),
        roughness: 0.4,
        metalness: 0.25,
        emissive: neutral.clone(),
        emissiveIntensity: 0.05
      });
      const rungMesh = new THREE.Mesh(rungGeo, mat);
      rungMesh.position.copy(mid);
      rungMesh.scale.set(1, len, 1);
      rungMesh.quaternion.setFromUnitVectors(upVec, dir.clone().normalize());
      helixGroup.add(rungMesh);
      rungs.push({ mat, level: 0 });

      const beadA = new THREE.Mesh(nodeGeo, matA);
      beadA.position.copy(pA);
      helixGroup.add(beadA);
      const beadB = new THREE.Mesh(nodeGeo, matB);
      beadB.position.copy(pB);
      helixGroup.add(beadB);
    }

    const shellGroup = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide
    });
    for (let r = 0; r < 9; r++) {
      const y = (r / 8 - 0.5) * 3.6;
      const radius = 1.25 + Math.cos((r / 8 - 0.5) * Math.PI) * 0.55;
      const tMesh = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 8, 48), ringMat);
      tMesh.rotation.x = Math.PI / 2;
      tMesh.position.y = y;
      shellGroup.add(tMesh);
    }
    root.add(shellGroup);

    helixGroup.rotation.z = 0.16;

    const tmpColor = new THREE.Color();
    let smoothCoupling = 0;
    let phase = 0;

    return {
      onFrame: dt => {
        const live = liveRef.current;
        const hd = live.heartDna;
        const alpha = 1 - Math.exp(-Math.max(0, dt) / 1.5);
        const targetCoupling = live.isReady && !live.sqiGated
          ? Math.max(0.05, hd.conformationalCouplingIndex / 100)
          : 0;
        smoothCoupling += (targetCoupling - smoothCoupling) * alpha;

        const hasLiveF0 = live.isReady && !live.sqiGated && hd.fundamentalHz > 0.03;
        const f0 = hasLiveF0 ? Math.min(0.22, hd.fundamentalHz) : 0;

        if (live.motionOn) {
          helixGroup.rotation.y += dt * (live.isReady ? 0.12 : 0.05);
          if (f0 > 0) {
            phase += dt * Math.PI * 2 * f0;
          }
        }

        const breath = hasLiveF0 ? Math.sin(phase) : 0;
        const radial = 1 + breath * 0.03 * smoothCoupling;
        const axial = 1 - breath * 0.02 * smoothCoupling;
        helixGroup.scale.set(radial, axial, radial);

        for (let i = 0; i < rungs.length; i++) {
          const rung = rungs[i];
          const targetLvl = live.isReady && !live.sqiGated ? (live.rungLevels[i] ?? 0) : 0;
          rung.level += (targetLvl - rung.level) * alpha;
          const cat = live.isReady ? live.markerRungs.get(i) : undefined;
          const markerHex = cat ? RUNG_CATEGORY_HEX[cat] : undefined;
          tmpColor.set(markerHex ?? 0x64748b);
          if (markerHex === undefined) tmpColor.lerp(neutral, 0.4);
          rung.mat.color.copy(tmpColor);
          rung.mat.emissive.copy(tmpColor);
          rung.mat.emissiveIntensity = 0.04 + rung.level * (markerHex !== undefined ? 0.9 : 0.55);
        }

        shellGroup.visible = live.showFieldShell;
        if (live.showFieldShell) {
          ringMat.opacity = live.sqiGated ? 0.04 : 0.06 + smoothCoupling * 0.2;
          const s = 1 + breath * 0.025 * smoothCoupling;
          shellGroup.scale.set(s, 1, s);
        }
      }
    };
  }, []);

  // Refs for 60 fps 2D canvases
  const spectralDataRef = useRef({
    palette,
    spectralCache,
    cepstrumCache,
    bandScoresCache,
    chakras,
    cepstrum,
    fundamentalHz: heartDna.fundamentalHz,
    viewMode,
    logScale,
    lens,
    plain,
    readinessState: readiness.state,
    warmupPct: readiness.warmupPct,
    voiceFold: showVoiceOverlay ? voiceFold : null
  });
  spectralDataRef.current = {
    palette,
    spectralCache,
    cepstrumCache,
    bandScoresCache,
    chakras,
    cepstrum,
    fundamentalHz: heartDna.fundamentalHz,
    viewMode,
    logScale,
    lens,
    plain,
    readinessState: readiness.state,
    warmupPct: readiness.warmupPct,
    voiceFold: showVoiceOverlay ? voiceFold : null
  };

  // Spectrum / Cepstrum / 7-Band plot (superfluid 60 fps, cached per-beat DSP)
  const drawSpectralPlot = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      palette: pal,
      spectralCache: sCache,
      cepstrumCache: cCache,
      bandScoresCache: bCache,
      chakras: bands,
      cepstrum: cep,
      fundamentalHz,
      viewMode: vm,
      logScale: isLog,
      lens: activeLens,
      plain: isPlain,
      readinessState: rdState,
      warmupPct,
      voiceFold: vFold
    } = spectralDataRef.current;
    const fl = spectralFluidRef.current;

    const ensureScratch = (n: number) => {
      if (fl.xs.length < n) {
        fl.xs = new Float32Array(n);
        fl.ys = new Float32Array(n);
      }
    };

    const drawEmpty = (text: string) => {
      ctx.fillStyle = pal.axis;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(text, width * 0.5, height * 0.5);
      ctx.textAlign = 'left';
    };

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 42;
    const padR = 14;
    const padT = 26;
    const padB = 24;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);

    if (vm === 'BANDS') {
      if (bCache.count === 0) {
        fl.bands.reset();
        return drawEmpty(isPlain ? 'Waiting for your rhythm...' : 'Awaiting 7-band spectral power...');
      }
      fl.bands.step(bCache.idx, bCache.vals, dt);

      // Subtle exploratory tag top-right
      ctx.fillStyle = pal.phi;
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        isPlain ? 'EXPLORATORY BAND VIEW' : 'EXPLORATORY 7-BAND MAPPING',
        padL + plotW,
        13
      );
      ctx.textAlign = 'left';

      const barStep = plotW / bCache.count;
      const barW = Math.max(12, Math.min(44, barStep * 0.56));
      const labelMap = BAND_LABELS[activeLens];

      for (let i = 0; i < bands.length; i++) {
        const b = bands[i];
        const val = Math.max(0, Math.min(1, fl.bands.values[i] ?? b.score));
        const x = padL + i * barStep + (barStep - barW) * 0.5;
        const h = Math.max(3, val * plotH);
        const y = padT + plotH - h;
        const col = b.color || pal.psdStroke;
        const fadeCol = col.startsWith('#') && col.length === 7 ? `${col}33` : col;
        const g = ctx.createLinearGradient(0, y, 0, padT + plotH);
        g.addColorStop(0, col);
        g.addColorStop(1, fadeCol);
        ctx.fillStyle = g;
        ctx.fillRect(x, y, barW, h);
        ctx.fillStyle = col;
        ctx.fillRect(x, y, barW, 2);

        const shortName = labelMap[b.type] ?? b.type;
        ctx.fillStyle = pal.text;
        ctx.font = barStep < 42 ? '8px monospace' : '9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(shortName, x + barW * 0.5, height - 7);
        ctx.fillStyle = pal.axis;
        ctx.fillText(`${Math.round(val * 100)}%`, x + barW * 0.5, Math.max(padT + 8, y - 5));
      }
      ctx.textAlign = 'left';
      return;
    }

    if (vm === 'CEPSTRUM') {
      if (cCache.count < 3) {
        fl.cep.reset();
        fl.domQ = 0;
        return drawEmpty(isPlain ? 'Looking for repeating echoes...' : 'Buffering cepstral quefrency...');
      }

      fl.cep.step(cCache.quefrencies, cCache.amplitudes, dt);
      const maxQ = Math.max(1, cCache.maxQ);
      const rawMaxA = Math.max(1e-4, fl.cep.maxIn(0, maxQ));
      const maxA = fl.cep.stepCeiling(rawMaxA * 1.08, dt, 5.5, 1.4);
      const qToX = (q: number) => padL + (q / maxQ) * plotW;
      const aToY = (a: number) => padT + plotH - Math.min(1, Math.max(0, a / maxA)) * plotH;

      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      for (let g = 0; g <= 4; g++) {
        const y = padT + (plotH * g) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
      }

      const n = fl.cep.freqs.length;
      ensureScratch(n);
      for (let i = 0; i < n; i++) {
        fl.xs[i] = qToX(fl.cep.freqs[i]);
        fl.ys[i] = aToY(fl.cep.values[i]);
      }

      ctx.beginPath();
      ctx.moveTo(fl.xs[0], padT + plotH);
      traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
      ctx.lineTo(fl.xs[n - 1], padT + plotH);
      ctx.closePath();
      const cepGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      cepGrad.addColorStop(0, pal.cepFillTop);
      cepGrad.addColorStop(1, pal.cepFillBot);
      ctx.fillStyle = cepGrad;
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
      ctx.strokeStyle = pal.cepGlow;
      ctx.lineWidth = 4.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = pal.cepStroke;
      ctx.lineWidth = 1.75;
      ctx.stroke();
      ctx.restore();

      if (cep.dominantQuefrency > 0) {
        fl.domQ = fl.domQ > 0 ? glide(fl.domQ, cep.dominantQuefrency, 5.5, dt) : cep.dominantQuefrency;
        const x = qToX(fl.domQ);
        const yPeak = aToY(fl.cep.sampleAt(fl.domQ));
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = pal.cepPeak;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = pal.cepPeak;
        ctx.beginPath();
        ctx.arc(x, yPeak, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = pal.axis;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      const tickStep = maxQ > 20 ? 5 : maxQ > 8 ? 2 : 1;
      for (let q = 0; q <= maxQ + 1e-6; q += tickStep) {
        ctx.fillText(`${q}s`, qToX(q), height - 7);
      }
      ctx.textAlign = 'right';
      ctx.fillText(isPlain ? 'level' : 'amp', padL - 6, padT + 8);

      ctx.fillStyle = pal.cepStroke;
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      const compact = width < 340;
      const headerTxt = isPlain
        ? `Echo every ${cep.dominantQuefrency.toFixed(1)} s`
        : compact
          ? `PEAK ${cep.dominantQuefrency.toFixed(2)}s · GAM ${cep.gamitude.toFixed(2)}`
          : `QUEFRENCY (s) · PEAK ${cep.dominantQuefrency.toFixed(2)}s · GAMITUDE ${cep.gamitude.toFixed(2)}`;
      ctx.fillText(headerTxt, padL, 14);
      return;
    }

    // PSD 0.01-0.50 Hz: cached typed arrays stepped through SpectrumFluid
    if (sCache.count < 4) {
      fl.psdLin.reset();
      fl.psdLog.reset();
      fl.f0 = 0;
      const msg =
        rdState === 'WAITING'
          ? isPlain
            ? 'Waiting for heartbeats...'
            : 'Awaiting HRV spectrum (0.01-0.50 Hz)...'
          : isPlain
            ? `Warming up (${warmupPct}%) -- collecting heartbeats...`
            : `Buffering HRV FFT spectrum (${warmupPct}%)...`;
      return drawEmpty(msg);
    }

    const activeFluid = isLog ? fl.psdLog : fl.psdLin;
    const targetVals = isLog ? sCache.logVals : sCache.linVals;
    activeFluid.step(sCache.freqs, targetVals, dt);
    const maxP = isLog
      ? 1
      : activeFluid.stepCeiling(Math.max(1e-9, activeFluid.maxIn(0.01, 0.5)) * 1.08, dt, 5.5, 1.4);

    const yFor = (v: number) => {
      if (isLog) {
        const norm =
          (Math.max(HEART_DNA_PSD_DB_MIN, Math.min(HEART_DNA_PSD_DB_MAX, v)) - HEART_DNA_PSD_DB_MIN) /
          (HEART_DNA_PSD_DB_MAX - HEART_DNA_PSD_DB_MIN);
        return padT + plotH - norm * plotH;
      }
      return padT + plotH - Math.min(1, Math.max(0, v / maxP)) * plotH;
    };
    const freqToX = (f: number) => padL + (Math.min(0.5, Math.max(0, f)) / 0.5) * plotW;

    // Grid + Y ticks
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = pal.axis;
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    const yTicks = isLog ? [0, 10, 20] : [0, 0.5, 1];
    for (let ti = 0; ti < yTicks.length; ti++) {
      const v = yTicks[ti];
      const y = isLog
        ? padT + plotH - ((v - HEART_DNA_PSD_DB_MIN) / (HEART_DNA_PSD_DB_MAX - HEART_DNA_PSD_DB_MIN)) * plotH
        : padT + plotH - v * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(isLog ? `${v}dB` : v.toFixed(1), padL - 5, y + 3);
    }

    // 0.10 Hz Mayer reference corridor
    ctx.fillStyle = pal.mayerBand;
    ctx.fillRect(freqToX(0.085), padT, freqToX(0.115) - freqToX(0.085), plotH);

    // Median noise floor (log mode, 0 dB)
    if (isLog) {
      const y0 = yFor(0);
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = pal.muted;
      ctx.beginPath();
      ctx.moveTo(padL, y0);
      ctx.lineTo(padL + plotW, y0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = pal.axis;
      ctx.textAlign = 'right';
      ctx.fillText(isPlain ? 'background' : 'noise floor', padL + plotW, y0 - 3);
    }

    const n = activeFluid.freqs.length;
    ensureScratch(n);
    for (let i = 0; i < n; i++) {
      fl.xs[i] = freqToX(activeFluid.freqs[i]);
      fl.ys[i] = yFor(activeFluid.values[i]);
    }

    ctx.beginPath();
    ctx.moveTo(fl.xs[0], padT + plotH);
    traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
    ctx.lineTo(fl.xs[n - 1], padT + plotH);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    fillGrad.addColorStop(0, pal.psdFillTop);
    fillGrad.addColorStop(1, pal.psdFillBot);
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
    ctx.strokeStyle = pal.psdGlow;
    ctx.lineWidth = 4.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = pal.psdStroke;
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();

    // Non-overlapping harmonic markers (f0, integer 2f0/3f0, exploratory Phi, control ratios)
    if (fundamentalHz > 0.03) {
      fl.f0 = fl.f0 > 0.03 ? glide(fl.f0, fundamentalHz, 5.5, dt) : fundamentalHz;
      const markers = computeHarmonicMarkers(fl.f0);
      const labelInputs: { id: string; x: number; priority: number }[] = [];
      const markerLabelMap = new Map<string, { text: string; color: string }>();

      for (let i = 0; i < markers.length; i++) {
        const m = markers[i];
        const x = freqToX(m.f);
        const color =
          m.category === 'FUNDAMENTAL'
            ? pal.f0
            : m.category === 'INTEGER'
              ? pal.int
              : m.category === 'PHI'
                ? pal.phi
                : pal.muted;
        const dash =
          m.category === 'FUNDAMENTAL' ? [] : m.category === 'CONTROL' ? [1, 4] : [3, 3];

        ctx.beginPath();
        ctx.setLineDash(dash);
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.strokeStyle = color;
        ctx.lineWidth = m.category === 'FUNDAMENTAL' ? 1.4 : 1.1;
        ctx.stroke();
        ctx.setLineDash([]);

        if (m.category !== 'CONTROL') {
          const text =
            m.id === 'f0'
              ? isPlain ? 'main' : 'f0'
              : m.id === 'int2'
                ? isPlain ? '2x' : '2f0'
                : m.id === 'int3'
                  ? isPlain ? '3x' : '3f0'
                  : m.id === 'phi1'
                    ? isPlain ? 'gold' : 'Phi*f0'
                    : isPlain ? 'gold2' : 'Phi2*f0';
          labelInputs.push({ id: m.id, x, priority: m.priority });
          markerLabelMap.set(m.id, { text, color });
        }
      }

      const placements = layoutNonOverlappingLabels(labelInputs, 32);
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i];
        if (!p.visible) continue;
        const meta = markerLabelMap.get(p.id);
        if (!meta) continue;
        const clampedX = Math.max(padL + 14, Math.min(padL + plotW - 14, p.x));
        const labelY = p.tier === 0 ? 11 : 21;
        ctx.fillStyle = meta.color;
        ctx.fillText(meta.text, clampedX, labelY);
      }
    } else {
      fl.f0 = 0;
    }

    // Exploratory live vocal octave-fold overlay
    if (vFold && vFold.subHz >= 0.03 && vFold.subHz <= 0.49) {
      const voiceMarks = [
        { f: vFold.subHz, label: isPlain ? 'voice' : `V/2^${vFold.octaves}` },
        ...(vFold.sub2Hz <= 0.49
          ? [{ f: vFold.sub2Hz, label: isPlain ? 'voice2x' : `2V/2^${vFold.octaves}` }]
          : [])
      ];
      let lastVoiceX = -999;
      for (let idx = 0; idx < voiceMarks.length; idx++) {
        const item = voiceMarks[idx];
        const vx = freqToX(item.f);
        ctx.beginPath();
        ctx.setLineDash([4, 2]);
        ctx.moveTo(vx, padT);
        ctx.lineTo(vx, padT + plotH);
        ctx.strokeStyle = pal.voice;
        ctx.lineWidth = idx === 0 ? 1.5 : 1.0;
        ctx.stroke();
        ctx.setLineDash([]);
        if (Math.abs(vx - lastVoiceX) >= 38) {
          const cx = Math.max(padL + 18, Math.min(padL + plotW - 18, vx));
          ctx.fillStyle = pal.voice;
          ctx.font = '9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(item.label, cx, padT + 12);
          lastVoiceX = vx;
        }
      }
    }

    // X-axis ticks
    ctx.fillStyle = pal.axis;
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    const xTicks = width < 320 ? [0.1, 0.25, 0.4] : [0.05, 0.1, 0.2, 0.3, 0.4, 0.5];
    for (let i = 0; i < xTicks.length; i++) {
      const f = xTicks[i];
      ctx.fillText(isPlain ? `${Math.round(f * 60)}/m` : `${f.toFixed(2)}Hz`, freqToX(f), height - 7);
    }
    ctx.textAlign = 'left';
  }, []);

  // 60 fps fluid 5-minute trend strip (monotone spline + smooth gliding endpoints)
  const trendDataRef = useRef({
    palette,
    trendCache,
    plain,
    readinessState: readiness.state,
    sqiGated: sqiGate.gated
  });
  trendDataRef.current = {
    palette,
    trendCache,
    plain,
    readinessState: readiness.state,
    sqiGated: sqiGate.gated
  };

  const drawTrend = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      palette: pal,
      trendCache: tc,
      plain: isPlain,
      readinessState: rdState,
      sqiGated
    } = trendDataRef.current;
    const tf = trendFluidRef.current;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 34;
    const padR = 14;
    const padT = 12;
    const padB = 20;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);

    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = pal.axis;
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    [0, 50, 100].forEach(v => {
      const y = padT + plotH - (v / 100) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(`${v}`, padL - 5, y + 3);
    });

    ctx.textAlign = 'left';
    ctx.fillText(isPlain ? '5 min ago' : '-5 min', padL, height - 6);
    ctx.textAlign = 'right';
    ctx.fillText('now', padL + plotW, height - 6);

    if (tc.count < 2) {
      tf.primed = false;
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.axis;
      const msg = sqiGated
        ? isPlain
          ? 'Trend paused while signal clears...'
          : 'Trend paused (SQI gate active)'
        : rdState === 'WAITING'
          ? isPlain
            ? 'Waiting for heartbeats...'
            : 'Awaiting live HRV spectrum...'
          : rdState === 'WARMUP'
            ? isPlain
              ? 'Warming up before plotting trend...'
              : 'Warming up HRV FFT window...'
            : isPlain
              ? 'Your 5-minute trend begins shortly...'
              : 'Sampling 5-min trend (every 2 s)...';
      ctx.fillText(msg, padL + plotW * 0.5, padT + plotH * 0.52);
      ctx.textAlign = 'left';
      return;
    }

    const n = tc.count;
    if (tf.xs.length < n) {
      tf.xs = new Float32Array(n);
      tf.ys = new Float32Array(n);
    }

    const lastIdx = n - 1;
    if (!tf.primed) {
      tf.lastInt = tc.intSmooth[lastIdx];
      tf.lastPhi = tc.phiSmooth[lastIdx];
      tf.lastCtrl = tc.ctrlSmooth[lastIdx];
      tf.primed = true;
    } else {
      tf.lastInt = glide(tf.lastInt, tc.intSmooth[lastIdx], 4.5, dt);
      tf.lastPhi = glide(tf.lastPhi, tc.phiSmooth[lastIdx], 4.5, dt);
      tf.lastCtrl = glide(tf.lastCtrl, tc.ctrlSmooth[lastIdx], 4.5, dt);
    }

    const tx = (t: number) =>
      padL + plotW - Math.min(1, Math.max(0, (tc.tEnd - t) / HEART_DNA_TREND_WINDOW_S)) * plotW;
    const ty = (v: number) => padT + plotH - (Math.max(0, Math.min(100, v)) / 100) * plotH;

    for (let i = 0; i < n; i++) {
      tf.xs[i] = tx(tc.ts[i]);
    }

    const drawSeries = (
      arr: Float64Array,
      tailVal: number,
      strokeColor: string,
      fillTop: string | null,
      dash: number[],
      dot: boolean
    ) => {
      for (let i = 0; i < n; i++) {
        tf.ys[i] = ty(i === lastIdx ? tailVal : arr[i]);
      }

      if (fillTop) {
        ctx.beginPath();
        ctx.moveTo(tf.xs[0], padT + plotH);
        traceMonotoneSpline(ctx, tf.xs, tf.ys, n, true);
        ctx.lineTo(tf.xs[lastIdx], padT + plotH);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, fillTop);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fill();
      }

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash(dash);
      traceMonotoneSpline(ctx, tf.xs, tf.ys, n);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = dash.length ? 1.2 : 1.75;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.setLineDash([]);

      if (dot) {
        ctx.fillStyle = strokeColor;
        ctx.beginPath();
        ctx.arc(tf.xs[lastIdx], tf.ys[lastIdx], 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    drawSeries(tc.ctrlSmooth, tf.lastCtrl, pal.muted, null, [3, 3], false);
    drawSeries(tc.intSmooth, tf.lastInt, pal.int, pal.intFillTop, [], true);
    drawSeries(tc.phiSmooth, tf.lastPhi, pal.phi, pal.phiFillTop, [], true);

    if (sqiGated) {
      ctx.fillStyle = pal.phi;
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(isPlain ? 'PAUSED (NOISE)' : 'PAUSED (SQI GATE)', padL + plotW, padT + 8);
      ctx.textAlign = 'left';
    }
  }, []);

  // Audio controls (opt-in, strictly synced to audioArbiter mute state)
  const showAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) {
      window.clearTimeout(audioNoticeTimerRef.current);
    }
    audioNoticeTimerRef.current = window.setTimeout(() => {
      audioNoticeTimerRef.current = null;
      setAudioNotice(null);
    }, 4500);
  }, []);

  const handleStopAudio = useCallback(() => {
    heartDnaAudio.stop();
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (heartDnaAudio.isActive()) {
      heartDnaAudio.stop();
      return;
    }
    if (audioArbiter.isMuted()) {
      showAudioNotice(
        plain
          ? 'App audio is muted. Unmute master audio to hear the Heart Braid tone.'
          : 'Master audio is muted in AudioArbiter. Unmute app audio to enable Harmonic Braid synth.'
      );
      return;
    }
    const started = heartDnaAudio.start();
    if (!started) {
      showAudioNotice('Web Audio unavailable or globally muted.');
      return;
    }
    heartDnaAudio.update({
      couplingIndex: heartDna.conformationalCouplingIndex,
      integerLock: heartDna.integerHarmonicLock,
      phiLock: heartDna.phiCascadeLock,
      sqiGated: sqiGate.gated,
      isReady: readiness.isReady,
      breathScale: linkedOrbScale
    });
  }, [
    plain,
    showAudioNotice,
    heartDna.conformationalCouplingIndex,
    heartDna.integerHarmonicLock,
    heartDna.phiCascadeLock,
    sqiGate.gated,
    readiness.isReady,
    linkedOrbScale
  ]);

  // Unified Breath Pacer action (never spawns a duplicate internal pacer)
  const pacerActive = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const activePacerBpm =
    bridgeSnap?.isRunning && bridgeSnap.rateBpm
      ? bridgeSnap.rateBpm
      : pacerActive
        ? PACER_TARGET_BPM
        : null;
  const canControlPacer = Boolean(
    onSetPacerRate || bridgeSnap?.onSetRateBpm || onOpenBreathPacer || onStopPacer || bridgeSnap?.onToggleRun
  );

  const handleToggleUnifiedPacer = useCallback(() => {
    if (pacerActive) {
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
      onSetPacerRate(PACER_TARGET_BPM, true, PACER_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(PACER_TARGET_BPM, true, PACER_INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [pacerActive, onStopPacer, onSetPacerRate, onOpenBreathPacer, bridgeSnap]);

  // Snapshot & Export handlers
  const takeSnapshot = () => {
    if (!readiness.isReady || sqiGate.gated) return;
    const hd = heartDna;
    setSnapshots(prev => [
      ...prev,
      {
        timestamp: new Date().toISOString(),
        dataSource: sourceTag,
        sqiClean: !sqiGate.gated,
        fundamentalHz: hd.fundamentalHz,
        integerLock: hd.integerHarmonicLock,
        phiLock: hd.phiCascadeLock,
        controlLock: hd.controlLock ?? 0,
        phiAdvantage: hd.phiAdvantage ?? 0,
        phiZScore: hd.phiZScore ?? 0,
        phiPValue: hd.phiPValue ?? 1,
        couplingIndex: hd.conformationalCouplingIndex,
        fundamentalSnr: hd.fundamentalSnr ?? 0,
        peakPowerFraction: hd.peakPowerFraction ?? 0,
        measuredPhiRatio: hd.measuredPhiRatio,
        peakQuefrency: hd.peakQuefrency,
        coherence: hd.spectralCoherence,
        dominantMode: hd.dominantMode,
        confidence: hd.confidence ?? 'LOW'
      }
    ]);
  };

  const exportCsv = () => {
    if (snapshots.length === 0) return;
    const csv = serializeSnapshotsToCsv(snapshots);
    if (csv) {
      downloadText(`heart-dna-snapshots-${Date.now()}.csv`, csv, 'text/csv');
    }
  };

  const exportJson = () => {
    if (snapshots.length === 0) return;
    downloadText(
      `heart-dna-snapshots-${Date.now()}.json`,
      JSON.stringify(
        {
          module: 'heart_dna',
          dataSource: sourceTag,
          controlRatios: HEART_DNA_CONTROL_RATIOS,
          snapshots,
          trend
        },
        null,
        2
      ),
      'application/json'
    );
  };

  const handleResetSavedRecords = () => {
    clearSavedRecords();
    setRecords({ ...EMPTY_HEART_DNA_RECORDS });
  };

  // Visual theme colors for mode / confidence (dark + light contrast)
  const modeColor = useMemo(() => {
    if (!readiness.isReady) {
      return readiness.state === 'SQI_GATED'
        ? isDarkMode ? '#fbbf24' : '#b45309'
        : isDarkMode ? '#94a3b8' : '#64748b';
    }
    switch (heartDna.dominantMode) {
      case 'PHI_CASCADE':
        return isDarkMode ? '#f59e0b' : '#b45309';
      case 'INTEGER_HARMONIC':
        return isDarkMode ? '#22d3ee' : '#0284c7';
      case 'MAYER_LOCK':
        return isDarkMode ? '#34d399' : '#059669';
      default:
        return isDarkMode ? '#94a3b8' : '#475569';
    }
  }, [heartDna.dominantMode, readiness.isReady, readiness.state, isDarkMode]);

  const modeLabel = readiness.isReady
    ? MODE_LABELS[lens][heartDna.dominantMode]
    : READINESS_LABELS[lens][readiness.state];

  const confidence = heartDna.confidence ?? 'LOW';
  const confidenceColor =
    !readiness.isReady
      ? isDarkMode ? '#94a3b8' : '#64748b'
      : confidence === 'HIGH'
        ? isDarkMode ? '#34d399' : '#059669'
        : confidence === 'MODERATE'
          ? isDarkMode ? '#fbbf24' : '#b45309'
          : isDarkMode ? '#94a3b8' : '#475569';

  const phiAdv = heartDna.phiAdvantage ?? 0;
  const control = heartDna.controlLock ?? 0;
  const phiZ = heartDna.phiZScore ?? 0;
  const phiP = heartDna.phiPValue ?? 1;
  const surrSig = Boolean(heartDna.surrogateSignificant);

  // Honest provenance badges for all 6 telemetry tiles
  const directProv = useMemo(
    () => resolveHeartDnaProvenance('DIRECT_SPECTRAL', { isConnected, isSimulating }),
    [isConnected, isSimulating]
  );
  const modelProv = useMemo(
    () => resolveHeartDnaProvenance('STATISTICAL_MODEL', { isConnected, isSimulating }),
    [isConnected, isSimulating]
  );
  const exploratoryProv = useMemo(
    () => resolveHeartDnaProvenance('EXPLORATORY_CONSTRUCT', { isConnected, isSimulating }),
    [isConnected, isSimulating]
  );

  // 6 Tri-Lens Telemetry Tiles (zero misleading zeros during warmup/waiting/stale)
  const tiles = useMemo<
    {
      id: string;
      label: string;
      value: string;
      unit: string;
      sub: string;
      tooltip: string;
      color: string;
      prov: MetricProvenance;
    }[]
  >(() => {
    const ready = readiness.isReady;
    const waitSub =
      readiness.state === 'WAITING'
        ? plain ? 'Connect strap or demo' : 'Awaiting spectrum'
        : readiness.state === 'STALE'
          ? plain ? 'Waiting for fresh beats' : 'Signal feed paused'
          : readiness.state === 'SQI_GATED'
            ? plain ? 'Paused during motion' : 'SQI gate active'
            : plain ? `Warming up (${readiness.warmupPct}%)` : `Buffering FFT (${readiness.warmupPct}%)`;

    const coupling = ready ? fmt(heartDna.conformationalCouplingIndex) : '--';
    const f0 = ready && heartDna.fundamentalHz > 0 ? heartDna.fundamentalHz.toFixed(3) : '--';
    const bpmEq = ready && heartDna.fundamentalHz > 0 ? (heartDna.fundamentalHz * 60).toFixed(1) : '--';
    const intVal = ready ? fmt(heartDna.integerHarmonicLock) : '--';
    const phiVal = ready ? fmt(heartDna.phiCascadeLock) : '--';
    const zStr = ready ? `${phiZ >= 0 ? '+' : ''}${phiZ.toFixed(1)}σ` : '--';
    const pStr = !ready
      ? waitSub
      : phiP < 0.05
        ? `p=${phiP.toFixed(3)} · clears`
        : `p=${phiP.toFixed(2)} · chance`;

    const emColor = isDarkMode ? '#34d399' : '#059669';
    const skyColor = isDarkMode ? '#38bdf8' : '#0284c7';
    const ambColor = isDarkMode ? '#f59e0b' : '#b45309';
    const mutColor = isDarkMode ? '#94a3b8' : '#475569';

    if (lens === 'INTUITIVE') {
      return [
        {
          id: 'coupling',
          label: 'Harmony (Exploratory)',
          value: coupling,
          unit: ready ? '%' : '',
          sub: ready ? modeLabel : waitSub,
          tooltip: 'Exploratory composite blending rhythm smoothness, 10-second pacing, and overtone strength.',
          color: modeColor,
          prov: exploratoryProv
        },
        {
          id: 'pace',
          label: 'Rhythm pace',
          value: bpmEq,
          unit: ready ? '/min' : '',
          sub: ready ? 'Sweet spot near 6/min' : waitSub,
          tooltip: 'Main repeating pace of your heart-rate wave converted into cycles per minute.',
          color: ready ? emColor : mutColor,
          prov: directProv
        },
        {
          id: 'integer',
          label: 'Even overtones',
          value: intVal,
          unit: ready ? '%' : '',
          sub: ready ? '2x and 3x musical echoes' : waitSub,
          tooltip: 'Strength of standard 2x and 3x repeating harmonics above local background noise.',
          color: ready ? skyColor : mutColor,
          prov: directProv
        },
        {
          id: 'phi',
          label: 'Golden overtones',
          value: phiVal,
          unit: ready ? '%' : '',
          sub: ready ? '1.618x echoes (exploratory)' : waitSub,
          tooltip: 'Exploratory check for spectral peaks at 1.618x and 2.618x your main rhythm.',
          color: ready ? ambColor : mutColor,
          prov: exploratoryProv
        },
        {
          id: 'null',
          label: 'Clears chance?',
          value: !ready ? '--' : surrSig ? 'Yes' : phiAdv >= 10 ? 'Borderline' : 'No',
          unit: '',
          sub: ready
            ? `Null check ${zStr} (${phiP < 0.05 ? 'above random' : 'within random'})`
            : waitSub,
          tooltip: 'Compares golden-ratio peaks against 199 random frequency ratios from the same spectrum.',
          color: ready && surrSig ? emColor : mutColor,
          prov: modelProv
        },
        {
          id: 'clarity',
          label: 'Signal clarity',
          value: !ready ? '--' : confidence === 'HIGH' ? 'Clear' : confidence === 'MODERATE' ? 'Fair' : 'Faint',
          unit: '',
          sub: ready ? `Main peak ${fmt(heartDna.fundamentalSnr, 1)}x floor` : waitSub,
          tooltip: 'How cleanly your dominant rhythm peak stands above the local spectral noise floor.',
          color: confidenceColor,
          prov: directProv
        }
      ];
    }

    // CLASSICAL
    return [
      {
        id: 'coupling',
        label: 'Coupling Index (Heuristic)',
        value: coupling,
        unit: ready ? '%' : '',
        sub: ready ? modeLabel : waitSub,
        tooltip: 'Exploratory composite score (45% coherence + 30% 0.10 Hz proximity + 25% harmonic excess).',
        color: modeColor,
        prov: exploratoryProv
      },
      {
        id: 'pace',
        label: 'Fundamental f0',
        value: f0,
        unit: ready ? 'Hz' : '',
        sub: ready ? `SNR ${fmt(heartDna.fundamentalSnr, 1)}x · ${confidence}` : waitSub,
        tooltip: 'Primary spectral peak frequency of the resampled HRV tachogram.',
        color: confidenceColor,
        prov: directProv
      },
      {
        id: 'integer',
        label: 'Integer Lock (2f/3f)',
        value: intVal,
        unit: ready ? '%' : '',
        sub: ready ? `Local SNR · z ${fmt(heartDna.integerZScore, 1)}` : waitSub,
        tooltip: 'Mean log-SNR lock at 2f0 and 3f0 against flanking 1/f-detrended spectral bins.',
        color: ready ? skyColor : mutColor,
        prov: directProv
      },
      {
        id: 'phi',
        label: 'Phi Lock (Exploratory)',
        value: phiVal,
        unit: ready ? '%' : '',
        sub: ready
          ? `Ratio ${heartDna.measuredPhiRatio > 0 ? heartDna.measuredPhiRatio.toFixed(3) : '--'}`
          : waitSub,
        tooltip: 'Exploratory SNR lock at golden-ratio multiples (1.618f0, 2.618f0); non-clinical frontier ratio.',
        color: ready ? ambColor : mutColor,
        prov: exploratoryProv
      },
      {
        id: 'null',
        label: 'Phi vs Null (199x)',
        value: zStr,
        unit: '',
        sub: ready ? `${pStr} · ctrl ${control.toFixed(0)}%` : waitSub,
        tooltip: 'Empirical one-sided p-value and z-score from 199 random-ratio spectral null draws.',
        color: ready && surrSig ? emColor : mutColor,
        prov: modelProv
      },
      {
        id: 'peak',
        label: 'Peak Power Concentration',
        value: ready ? fmt(heartDna.peakPowerFraction) : '--',
        unit: ready ? '%' : '',
        sub: ready ? '+/-0.015 Hz of f0 / 0.04-0.40 Hz' : waitSub,
        tooltip: 'Fraction of total 0.04-0.40 Hz HRV spectral power concentrated inside +/-0.015 Hz of f0.',
        color: ready ? skyColor : mutColor,
        prov: directProv
      }
    ];
  }, [
    lens,
    plain,
    readiness.isReady,
    readiness.state,
    readiness.warmupPct,
    heartDna,
    modeLabel,
    modeColor,
    phiAdv,
    phiZ,
    phiP,
    surrSig,
    control,
    confidence,
    confidenceColor,
    isDarkMode,
    directProv,
    modelProv,
    exploratoryProv
  ]);

  // Mechanistic single-sentence coaching cue passed to ModuleWrapper
  const coaching = useMemo(() => {
    if (sqiGate.gated) {
      return copy.sqiBody(sqiGate.reason, sqiGate.artifactPct);
    }
    if (readiness.state === 'WAITING') {
      return lens === 'INTUITIVE'
        ? 'Connect your heart strap or start demo mode to watch your heartbeat echoes fill the 3D braid.'
        : 'Connect a Polar H10 stream or simulator feed to acquire the 0.01-0.50 Hz HRV spectrum.';
    }
    if (readiness.state === 'STALE') {
      return lens === 'INTUITIVE'
        ? 'Heartbeat updates paused. Check your strap connection to resume the live rhythm braid.'
        : 'HRV spectrum feed has been idle for >8 s; trend logging and lock streaks are paused until fresh beats arrive.';
    }
    if (readiness.state === 'WARMUP') {
      return lens === 'INTUITIVE'
        ? `Sit softly still and breathe near 6 breaths per minute -- warming up (${readiness.warmupPct}%) until enough beats settle.`
        : `Warming up (${readiness.warmupPct}%): awaiting >=10 spectral bins and a resolved fundamental peak above 0.02 Hz.`;
    }
    const f0 = heartDna.fundamentalHz;
    if (lens === 'INTUITIVE') {
      if (f0 > 0.12) return 'Slow your breathing slightly toward 6 breaths per minute (about 4 s in, 6 s out) to sharpen the main rhythm.';
      if (f0 > 0 && f0 < 0.08) return 'Your rhythm is slightly slower than the 10-second sweet spot; breathe a touch lighter and quicker.';
      if (surrSig) {
        return 'Exploratory check: golden-ratio peaks currently rise above the random baseline (continuous live watching still produces occasional chance crossings).';
      }
      return 'Steady pace near 6 per minute. Keep breathing smooth and effortless as the colored overtone rungs brighten.';
    }
    return `f0 ${f0.toFixed(3)} Hz · Integer ${heartDna.integerHarmonicLock.toFixed(0)}% · Exploratory Phi ${heartDna.phiCascadeLock.toFixed(0)}% (z = ${phiZ.toFixed(1)}, p = ${phiP.toFixed(3)} vs null ${fmt(heartDna.surrogateNullMean)}%) -- ${
      surrSig ? 'clears p < 0.05 (unadjusted live peek)' : 'within random spectral null'
    }.`;
  }, [lens, copy, sqiGate, readiness.state, readiness.warmupPct, heartDna, phiZ, phiP, surrSig]);

  const coachingPrefix = sqiGate.gated
    ? copy.coachingPrefixGate
    : readiness.isReady
      ? copy.coachingPrefixReady
      : copy.coachingPrefixWait;

  const specLabel = useMemo(() => {
    if (!readiness.isReady) {
      return `${READINESS_LABELS[lens][readiness.state].toUpperCase()}${
        readiness.state === 'WARMUP' ? ` · ${readiness.warmupPct}%` : ''
      }`;
    }
    return plain
      ? `HARMONY ${heartDna.conformationalCouplingIndex.toFixed(0)}% · EVEN ${heartDna.integerHarmonicLock.toFixed(0)}% · GOLD ${heartDna.phiCascadeLock.toFixed(0)}%`
      : `COUPLING ${heartDna.conformationalCouplingIndex.toFixed(0)}% · 2f/3f ${heartDna.integerHarmonicLock.toFixed(0)}% · PHI ${heartDna.phiCascadeLock.toFixed(0)}%`;
  }, [readiness.isReady, readiness.state, readiness.warmupPct, lens, plain, heartDna]);

  const sourceBadgeLabel =
    sourceTag === 'POLAR_H10_LIVE'
      ? copy.sourceLive
      : sourceTag === 'SIMULATOR'
        ? copy.sourceSim
        : copy.sourceUnverified;

  const hasSavedRecords =
    records.bestCoupling > 0 || records.bestIntegerLock > 0 || records.longestStreakSec > 0;

  const btnBase =
    'h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed';
  const btnIdle = isDarkMode
    ? 'bg-slate-900/70 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950 hover:border-slate-400';

  const audioTuningSummary = readiness.isReady
    ? `132 Hz · 2x ${heartDna.integerHarmonicLock.toFixed(0)}% · Phi ${heartDna.phiCascadeLock.toFixed(0)}%`
    : '132 Hz · Warmup';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: LENS_COPY.INTUITIVE.title,
        empirical: LENS_COPY.CLASSICAL.title
      }}
      subtitle={{
        intuitive: LENS_COPY.INTUITIVE.subtitle,
        empirical: LENS_COPY.CLASSICAL.subtitle
      }}
      icon={<Dna size={16} />}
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
      coachingCue={coaching}
      coachingPrefix={coachingPrefix}
      coachingAccentColor={modeColor}
      haloAccentHex={modeColor}
      haloIntensity={readiness.isReady ? heartDna.conformationalCouplingIndex / 100 : 0.1}
      audioOverride={{
        active: audioState.active,
        onToggle: handleToggleAudio,
        onStop: handleStopAudio,
        onPreempt: handleStopAudio,
        buttonLabel: audioState.active ? 'Audio On' : 'Audio',
        profileLabel: copy.audioProfile,
        tuningSummary: audioTuningSummary
      }}
      headerContent={
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <HeaderStatusReadout
            label={plain ? 'Pace' : 'f0'}
            value={
              readiness.isReady && heartDna.fundamentalHz > 0
                ? plain
                  ? (heartDna.fundamentalHz * 60).toFixed(1)
                  : heartDna.fundamentalHz.toFixed(3)
                : '--'
            }
            unit={readiness.isReady && heartDna.fundamentalHz > 0 ? (plain ? '/min' : 'Hz') : undefined}
            accentColor={isDarkMode ? '#34d399' : '#059669'}
          />
          <span className={isDarkMode ? 'text-slate-600' : 'text-slate-400'} aria-hidden="true">
            ·
          </span>
          <span style={{ color: modeColor }} className="font-semibold whitespace-nowrap">
            {modeLabel}
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Global Mute / Audio Notice */}
        {audioNotice && (
          <div
            role="status"
            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
              isDarkMode
                ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <VolumeX size={14} className="shrink-0" />
              <span className="leading-snug break-words">{audioNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="text-[11px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* SQI Protection Banner (epochRejected || artifactRate > 0.20) */}
        {sqiGate.gated && (
          <div
            role="alert"
            className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-xs ${
              isDarkMode
                ? 'bg-amber-950/40 border-amber-500/45 text-amber-200'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <AlertTriangle
              size={15}
              className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-semibold leading-snug break-words">{copy.sqiTitle}</div>
              <p className={`text-[11px] leading-relaxed break-words ${isDarkMode ? 'text-amber-200/85' : 'text-amber-900/90'}`}>
                {copy.sqiBody(sqiGate.reason, sqiGate.artifactPct)}
              </p>
            </div>
          </div>
        )}

        {/* 3D B-DNA Helix Stage first above the fold on mobile (pauses cleanly on isHidden || !isPowered) */}
        <ThreeStage
          onInit={handleInitHelix}
          cameraPosition={[0, 0.2, 5.2]}
          cameraTarget={[0, 0, 0]}
          backgroundHex={0x070a10}
          fogDensity={0.035}
          isMinimized={isHidden}
          isPowered={isPowered}
          heightClass="h-[300px] sm:h-[320px]"
          specLabel={specLabel}
          controlsDock={
            <>
              <button
                type="button"
                onClick={() => setShowFieldShell(v => !v)}
                className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[11px] font-mono border transition-colors ${
                  showFieldShell
                    ? isDarkMode
                      ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                      : 'bg-cyan-50 border-cyan-500 text-cyan-900 font-semibold'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      : 'bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <Waves size={12} />
                <span>{copy.shellBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setMotionOn(v => !v)}
                className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[11px] font-mono border transition-colors ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                    : 'bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
                title={plain ? 'Pause or resume gentle braid rotation' : 'Pause or resume 3D helix rotation'}
              >
                {motionOn ? <Pause size={12} /> : <Play size={12} />}
                <span>{motionOn ? copy.motionOn : copy.motionOff}</span>
              </button>
            </>
          }
        />

        {/* Layer 2 Action Strip: Provenance Badge, Lock Streak, Unified Breath Pacer Link */}
        <ModuleActionStrip
          left={
            <>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono uppercase tracking-wider ${
                  isDarkMode
                    ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                    : 'bg-amber-50 border-amber-300 text-amber-800'
                }`}
                title="3D B-DNA conformational helix, Phi cascade ratios, and 7-band chakra overlay are exploratory visualizations without clinical reference standards."
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
                <span>{copy.helixMetaphorTag}</span>
              </span>

              <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono ${
                  sourceTag === 'POLAR_H10_LIVE'
                    ? isDarkMode
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : isDarkMode
                      ? 'bg-slate-900/80 border-slate-700 text-slate-300'
                      : 'bg-slate-100 border-slate-300 text-slate-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    sourceTag === 'POLAR_H10_LIVE' ? 'bg-emerald-400' : 'bg-cyan-400'
                  }`}
                  aria-hidden="true"
                />
                <span>{sourceBadgeLabel}</span>
              </span>

              {lockState.locked && readiness.isReady && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                    isDarkMode
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  }`}
                >
                  <Award size={11} />
                  <span>
                    {plain ? 'Steady' : 'Lock'} {fmtDuration(lockState.streakSec)}
                  </span>
                </span>
              )}

              {typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 2 && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                    isDarkMode
                      ? 'bg-slate-900/80 border-slate-800 text-slate-300'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Wind size={11} />
                  <span>
                    {plain ? 'Breath' : 'ACC Resp'} {chestRespBpm.toFixed(1)}/m
                  </span>
                </span>
              )}
            </>
          }
          right={
            canControlPacer ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {pacerActive && activePacerBpm !== null && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                      isDarkMode
                        ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-300'
                        : 'bg-cyan-50 border-cyan-300 text-cyan-800'
                    }`}
                  >
                    <Wind size={11} />
                    <span>
                      Pacer {activePacerBpm.toFixed(1)}/m
                      {pacerState?.phase ? ` · ${pacerState.phase}` : ''}
                    </span>
                  </span>
                )}
                <ActionToggleButton
                  active={pacerActive}
                  onClick={handleToggleUnifiedPacer}
                  icon={pacerActive ? <Square size={10} /> : <Wind size={12} />}
                  label={pacerActive ? copy.pacerStop : copy.pacerStart}
                  accent={pacerActive ? 'rose' : 'emerald'}
                  isDarkMode={isDarkMode}
                  title="Links directly to the unified Breath Studio pacer (never creates a duplicate pacer)."
                />
              </div>
            ) : undefined
          }
        />

        {/* 3D Rung Legend (dark + light contrast, crisp CSS swatches, zero truncation) */}
        <div
          className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono -mt-1.5 ${
            isDarkMode ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          <span className="leading-snug break-words">{copy.helixCaption}</span>
          <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
            <span className="inline-block w-2 h-2 rounded-sm bg-emerald-500 shrink-0" aria-hidden="true" />
            <span>{plain ? 'main rhythm' : 'f0'}</span>
          </span>
          <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-sky-400' : 'text-sky-700'}`}>
            <span className="inline-block w-2 h-2 rounded-sm bg-sky-500 shrink-0" aria-hidden="true" />
            <span>{plain ? 'even echoes' : '2f0/3f0'}</span>
          </span>
          <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
            <span className="inline-block w-2 h-2 rounded-sm bg-amber-500 shrink-0" aria-hidden="true" />
            <span>{plain ? 'golden echoes' : 'Phi*f0 / Phi2*f0'}</span>
          </span>
        </div>

        {/* Spectrum / Cepstrum / 7-Band Action Strip */}
        <ModuleActionStrip
          left={
            <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono min-w-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              <span className="leading-snug break-words">{copy.spectrumLegend}</span>
              {voiceFold && showVoiceOverlay && (
                <span className={`inline-flex flex-wrap items-center gap-1.5 ${isDarkMode ? 'text-fuchsia-300' : 'text-fuchsia-700'}`}>
                  <span>
                    {plain
                      ? `Voice ${voiceFold.voiceF0Hz.toFixed(0)} Hz`
                      : `Voice ${voiceFold.voiceF0Hz.toFixed(1)} Hz / 2^${voiceFold.octaves} -> ${voiceFold.subHz.toFixed(3)} Hz`}
                    {voiceFold.matchPct !== null ? ` (${voiceFold.matchPct}% match)` : ''}
                  </span>
                  <span
                    title="Exploratory aesthetic octave-folding (10-octave pitch projection for harmonic play; not biophysical resonance)."
                    className={`px-1.5 py-0.5 rounded border text-[9px] uppercase tracking-wider ${
                      isDarkMode
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-amber-400 bg-amber-50 text-amber-800'
                    }`}
                  >
                    EXPLORATORY
                  </span>
                </span>
              )}
            </div>
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              {viewMode === 'SPECTRUM' && voiceFold && (
                <ActionToggleButton
                  active={showVoiceOverlay}
                  onClick={() => setShowVoiceOverlay(v => !v)}
                  icon={<Mic size={11} />}
                  label={plain ? 'Voice (Exploratory)' : 'Voice Fold (Exploratory)'}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title="Exploratory aesthetic overlay: folds live vocal pitch by ~10 octaves onto the HRV spectrum."
                />
              )}
              {viewMode === 'SPECTRUM' && (
                <ActionToggleButton
                  active={logScale}
                  onClick={() => setLogScale(v => !v)}
                  label={logScale ? copy.logOn : copy.logOff}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              )}
              <ActionSegmentedControl<SpectrumViewMode>
                value={viewMode}
                onChange={setViewMode}
                isDarkMode={isDarkMode}
                accent="cyan"
                ariaLabel="Spectral analysis view mode"
                options={[
                  { value: 'SPECTRUM', label: copy.tabSpectrum },
                  { value: 'CEPSTRUM', label: copy.tabCepstrum },
                  { value: 'BANDS', label: copy.tabBands }
                ]}
              />
            </div>
          }
        />

        {/* 60 fps Superfluid Spectral / Cepstrum / 7-Band Stage */}
        <div
          className={`w-full h-52 rounded-xl overflow-hidden border ${
            isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
          }`}
        >
          <CanvasStage
            onDraw={drawSpectralPlot}
            mode="continuous"
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Live HRV FFT harmonic spectrum comparing integer overtones, exploratory golden ratio cascade, and control ratios"
          />
        </div>

        {/* 60 fps Fluid 5-Minute Trend Strip */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div
            className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
              isDarkMode ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            <span>{copy.trendTitle}</span>
            <div className="flex flex-wrap items-center gap-3">
              <span className={`inline-flex items-center gap-1.5 ${isDarkMode ? 'text-sky-400' : 'text-sky-700'}`}>
                <span className="inline-block w-3 h-0.5 bg-current rounded-full" aria-hidden="true" />
                <span>{copy.intLabel}</span>
              </span>
              <span className={`inline-flex items-center gap-1.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                <span className="inline-block w-3 h-0.5 bg-current rounded-full" aria-hidden="true" />
                <span>{copy.phiLabel}</span>
              </span>
              <span className={`inline-flex items-center gap-1.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                <span className="inline-block w-3 border-t border-dashed border-current" aria-hidden="true" />
                <span>{copy.ctrlLabel}</span>
              </span>
            </div>
          </div>
          <div
            className={`w-full h-28 rounded-xl overflow-hidden border ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
            }`}
          >
            <CanvasStage
              onDraw={drawTrend}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Five minute rolling trend of integer, exploratory golden ratio, and control harmonic lock"
            />
          </div>
        </div>

        {/* Telemetry Readouts (3x2 responsive grid, zero truncation, honest provenance) */}
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 gap-2.5 min-w-0">
          {tiles.map(t => (
            <MetricReadout
              key={t.id}
              label={t.label}
              value={t.value}
              unit={t.unit}
              sublabel={t.sub}
              tooltip={t.tooltip}
              provenance={t.prov}
              accentColor={t.color}
              isDarkMode={isDarkMode}
            />
          ))}
        </div>

        {/* Real-Hardware Personal Records Strip (only persists on live connected hardware) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono ${
            isDarkMode
              ? 'bg-slate-900/50 border-slate-800/80 text-slate-300'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <span className={`inline-flex items-center gap-1 font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              <Award size={12} className={isDarkMode ? 'text-amber-400' : 'text-amber-600'} />
              <span>{plain ? 'Hardware Bests' : 'Polar H10 Bests'}</span>
            </span>
            {hasSavedRecords ? (
              <>
                <span className="tabular-nums">
                  {plain ? 'Best Harmony' : 'Peak Coupling'} {records.bestCoupling.toFixed(0)}%
                </span>
                <span className="tabular-nums">
                  {plain ? 'Best Even' : 'Peak 2f/3f'} {records.bestIntegerLock.toFixed(0)}%
                </span>
                <span className="tabular-nums">
                  {plain ? 'Longest Steady' : 'Best Streak'} {fmtDuration(records.longestStreakSec)}
                </span>
              </>
            ) : (
              <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>
                {canPersist
                  ? 'Recording verified hardware session bests...'
                  : isSimulating
                    ? 'Simulator active -- hardware records are never overwritten by demo data.'
                    : 'Connect live hardware to record persistent personal bests.'}
              </span>
            )}
          </div>
          {hasSavedRecords && (
            <button
              type="button"
              onClick={handleResetSavedRecords}
              className={`text-[10px] underline shrink-0 ${
                isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Reset Bests
            </button>
          )}
        </div>

        {/* Snapshot & Export Row */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={takeSnapshot}
            className={`${btnBase} ${btnIdle}`}
            disabled={!readiness.isReady || sqiGate.gated}
            title={
              sqiGate.gated
                ? 'Snapshot disabled while SQI artifact gate is active'
                : !readiness.isReady
                  ? 'Wait for warmup before capturing snapshot'
                  : 'Capture current spectral telemetry snapshot'
            }
          >
            <Camera size={12} />
            <span>Snapshot</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className={`${btnBase} ${btnIdle}`}
            disabled={snapshots.length === 0}
          >
            <Download size={12} />
            <span>{plain ? 'Spreadsheet (CSV)' : 'CSV'}</span>
          </button>
          <button
            type="button"
            onClick={exportJson}
            className={`${btnBase} ${btnIdle}`}
            disabled={snapshots.length === 0}
          >
            <Download size={12} />
            <span>{plain ? 'Data File (JSON)' : 'JSON'}</span>
          </button>
          {snapshots.length > 0 && (
            <button
              type="button"
              onClick={() => setSnapshots([])}
              className={`${btnBase} ${btnIdle}`}
              title="Clear this session's snapshots"
            >
              <Trash2 size={12} />
              <span>Clear</span>
            </button>
          )}
          <span className={`text-[11px] font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
            {snapshots.length} snapshot{snapshots.length === 1 ? '' : 's'} this session
          </span>
        </div>

        {/* Tri-Lens Scientific Panel (explicit Intuitive / Empirical / Frontier parity) */}
        <DualLensPanel
          laymanTitle="Seeing Your Heart's Repeating Echoes (Exploratory Visual)"
          laymanBody="When you breathe slowly and calmly near 6 breaths a minute, your heartbeat rhythm stops looking like flat noise and forms clean repeating echoes -- like harmonics on a guitar string. Each rung on the 3D braid shows one rhythm speed, and the app tests golden-ratio echoes against 199 random ratios so you can tell real structure from chance. The 3D DNA braid and golden-ratio score are exploratory visuals, not medical measurements."
          laymanTakeaway="Intuitive cue: Bright blue rungs mean clean even echoes; 'Yes' on Clears chance? means golden echoes currently rise above the random baseline."
          classicalTitle="Empirical Spectral Overtones vs. 1/f-Detrended Null Baseline"
          classicalBody="Each target frequency (2f0, 3f0, and exploratory Phi*f0, Phi^2*f0) is scored by its peak power above the local flanking-bin median background ([f - 0.045, f + 0.045] Hz excluding +/-0.012 Hz, with global 1/f^beta fallback) inside non-overlapping windows so pink-noise slope cannot bias lower frequencies. The same local-SNR score is evaluated across fixed control ratios (1.30, 1.85, 2.30 x f0) and a 199-draw spectral null ensemble (p resolution 0.005). Phi structure is flagged only as an exploratory candidate when p < 0.05, z >= 1.65, and Phi exceeds control by >= 15 points. Cepstral quefrency reveals hidden periodic echoes."
          classicalFormula="Lock(f) = clamp(log10(P_peak(f) / P_flank(f)), 0, 1) · Integer: 2f0, 3f0 · Exploratory Phi: Phi*f0, Phi^2*f0 · C(q) = |IFFT(log|FFT(RR)|)|"
          frontierTitle="Rein & McCraty Heart-DNA & Liquid-Crystalline Resonance (Exploratory)"
          frontierBody="Oschman & Oschman (2015) discuss Rein & McCraty's UV-spectroscopy experiments exploring whether coherent ~0.10 Hz cardiac rhythms correlate with conformational winding changes in DNA samples via liquid-crystalline or non-classical coupling hypotheses (Mae-Wan Ho). These remain unestablished exploratory hypotheses rather than validated human physiology. This instrument renders the B-DNA braid strictly as an exploratory visual metaphor alongside empirical Fourier overtone, cepstral, and 199-draw surrogate null checks."
          frontierCitation="Rein G & McCraty R (1993-2003), HeartMath Research · Ho MW (2008) · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
