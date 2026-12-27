import { wrapCanvasText } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Infinity as InfinityIcon,
  Gauge,
  Activity,
  Pause,
  Play,
  Bell,
  BellOff,
  BookmarkPlus,
  Check,
  Wind,
  Square
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import {
  SpectrumFluid,
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout
} from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  breathSessionBridge,
  useDockedBreathSnapshot
} from '../../services/breathSessionBridge';
import {
  buildPacedRespReference,
  computeBaselliArxSplit
} from '../../services/nonStationaryDsp';
import {
  CPC_ACC_FRESH_MS,
  CPC_DT_MS,
  CPC_F_MAX,
  CPC_F_SPLIT,
  CPC_FS,
  CPC_MIN_SAMPLES,
  CPC_SIGNAL_STALE_MS,
  CPC_TREND_LEN,
  CPC_WINDOW_SAMPLES,
  CPC_BREATH_MIN_SD_G,
  analyzeCoupling,
  bandpassRespBand,
  buildOrbitFrame,
  computePacerPhaseRad,
  createAccIngestState,
  describeRespSource,
  detectRrBufferChange,
  evaluateCpcQuality,
  fingerprintRrBuffer,
  ingestAccSamples,
  resampleRrOntoGrid,
  resetAccIngestState,
  resolveCpcProvenance,
  resolveHardwareConnected,
  safeFinite,
  selectBestBreathAxis,
  stepLockHysteresis,
  summarizeRecentRr
} from '../../services/cardiopulmonaryDsp';
import type {
  AccIngestState,
  CpcConfidence,
  CpcRespSource,
  LockHysteresisState,
  OrbitFrameCache,
  RrBufferFingerprint,
  SpectralCouplingResult
} from '../../services/cardiopulmonaryDsp';
import { cardiopulmonaryAudio } from '../../services/cardiopulmonaryAudio';
import { CardiopulmonaryIntuitiveBento } from './cardiopulmonary/CardiopulmonaryIntuitiveBento';
import { CardiopulmonaryEmpiricalBento } from './cardiopulmonary/CardiopulmonaryEmpiricalBento';
import type { ArxRespSplitMetrics, BreathPhase, DiagnosticsMetrics } from '../../types';

interface CardioPulmonaryLockModuleProps {
  id: string;
  index: number;
  accBuffer: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  /** Latest beat RR (ms). Used only when the full RR series prop is omitted. */
  rr: number;
  /** Beat-to-beat RR series (ms), oldest first. */
  rrIntervals?: number[];
  /** Global analyzer CPC (ECG-derived respiration or ACC proxy). Fallback only. */
  cpcCoherence: number;
  /** Global analyzer coherence spectrum, 32 bins over 0-0.4 Hz. Fallback only. */
  cpcSpectrum: number[];
  /** Worker-level Baselli ARX respiratory partial spectrum (optional fallback). */
  arxRespSplit?: ArxRespSplitMetrics;
  diagnostics?: DiagnosticsMetrics;
  /** Optional Gold Standard SQI, hardware, & unified Breath Pacer linkage props. */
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
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type LockView = 'ARX' | 'ORBIT' | 'SPECTRUM' | 'GAUGE';

const RESONANCE_PACE_BPM = 6.0;
const RESONANCE_INHALE_FRAC = 0.42;

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

const mixRgb = (a: [number, number, number], b: [number, number, number], t: number): string =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)}, ${Math.round(
    a[1] + (b[1] - a[1]) * t
  )}, ${Math.round(a[2] + (b[2] - a[2]) * t)})`;

const DARK_CYAN_RGB: [number, number, number] = [34, 211, 238];
const DARK_AMBER_RGB: [number, number, number] = [251, 191, 36];
const LIGHT_CYAN_RGB: [number, number, number] = [8, 145, 178];
const LIGHT_AMBER_RGB: [number, number, number] = [217, 119, 6];

/** Lens-specific copy so labels and coaching follow the global Intuitive / Empirical lens. */
const LENS_COPY: Record<
  'INTUITIVE' | 'CLASSICAL',
  {
    cpc: string;
    cpcSub: string;
    stability: string;
    stabilitySub: string;
    phase: string;
    rate: string;
    tabArx: string;
    tabOrbit: string;
    tabSpectrum: string;
    tabGauge: string;
  }
> = {
  INTUITIVE: {
    cpc: 'Heart-Breath Sync',
    cpcSub: 'How closely your heart follows your breath',
    stability: 'Rhythm Steadiness',
    stabilitySub: 'Same timing breath after breath',
    phase: 'Timing Offset',
    rate: 'Breathing Pace',
    tabArx: 'Breath Split',
    tabOrbit: 'Loop',
    tabSpectrum: 'Sync Chart',
    tabGauge: 'Timing Dial'
  },
  CLASSICAL: {
    cpc: 'CPC @ f_resp',
    cpcSub: 'Welch MSC (bias-adjusted), RR x resp',
    stability: 'Phase Consistency',
    stabilitySub: 'Mean resultant length R',
    phase: 'HR-Resp Phase',
    rate: 'Resp Rate',
    tabArx: 'Baselli ARX Split',
    tabOrbit: 'Phase Orbit',
    tabSpectrum: 'CPC Spectrum',
    tabGauge: 'Phase Gauge'
  }
};

interface UiSnapshot {
  cpc: number | null;
  source: CpcRespSource;
  confidence: CpcConfidence;
  segments: number;
  breathBpm: number | null;
  breathIsPreliminary: boolean;
  phaseDeg: number | null;
  stability: number | null;
  hfcLfc: number | null;
  locked: boolean;
  bpm: number;
  rmssd: number;
  meanRrMs: number;
  rrFresh: boolean;
  accFresh: boolean;
  validSamples: number;
  signalNoisy: boolean;
  effectiveArtifactRate: number;
  warmupSec: number;
  warmupPct: number;
  isWarmingUp: boolean;
  canLogToMemory: boolean;
}

const INITIAL_UI: UiSnapshot = {
  cpc: null,
  source: 'NONE',
  confidence: 'NONE',
  segments: 0,
  breathBpm: null,
  breathIsPreliminary: false,
  phaseDeg: null,
  stability: null,
  hfcLfc: null,
  locked: false,
  bpm: 0,
  rmssd: 0,
  meanRrMs: 0,
  rrFresh: false,
  accFresh: false,
  validSamples: 0,
  signalNoisy: false,
  effectiveArtifactRate: 0,
  warmupSec: 0,
  warmupPct: 0,
  isWarmingUp: false,
  canLogToMemory: false
};

const EMPTY_ORBIT: OrbitFrameCache = {
  ready: false,
  xNorm: new Float32Array(0),
  yNorm: new Float32Array(0),
  count: 0,
  source: 'NONE'
};

/**
 * Cardio-Pulmonary Phase Lock.
 * Resamples chest-wall respiration (or linked Breath Pacer target when ACC is absent)
 * and beat-to-beat RR onto a shared 4 Hz grid, zero-phase bandpasses (0.05-0.5 Hz),
 * and runs Welch MSC + circular phase consistency + Baselli ARX decomposition with
 * strict provenance, SQI protection, and 60 fps SpectrumFluid rendering.
 */
export const CardioPulmonaryLockModule: React.FC<CardioPulmonaryLockModuleProps> = ({
  id,
  index,
  accBuffer,
  rr,
  rrIntervals,
  cpcCoherence,
  cpcSpectrum,
  arxRespSplit,
  diagnostics,
  epochRejected = false,
  artifactRate = 0,
  isConnected,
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

  // Unified central Breath Pacer linkage (read-only snapshot + hooks; never spawns duplicate pacer)
  const bridgeSnap = useDockedBreathSnapshot();
  const linkedPacerRunning = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const linkedRateBpm =
    bridgeSnap?.isRunning &&
    typeof bridgeSnap.rateBpm === 'number' &&
    Number.isFinite(bridgeSnap.rateBpm) &&
    bridgeSnap.rateBpm > 0
      ? bridgeSnap.rateBpm
      : null;

  const hardwareConnected = resolveHardwareConnected(
    isConnected,
    diagnostics?.telemetry?.source,
    isSimulating
  );

  const [view, setView] = useState<LockView>('ARX');
  const [lockThreshold, setLockThreshold] = useState(60);
  const [isFrozen, setIsFrozen] = useState(false);
  const [droneActive, setDroneActive] = useState<boolean>(() => cardiopulmonaryAudio.isActive());
  const [chimeOn, setChimeOn] = useState<boolean>(() => cardiopulmonaryAudio.isChimeArmed());
  const [ui, setUi] = useState<UiSnapshot>(INITIAL_UI);
  const [localArx, setLocalArx] = useState<ArxRespSplitMetrics | null>(null);
  const [loggedAt, setLoggedAt] = useState<number | null>(null);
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

  // Keep UI audio switches strictly synced with cardiopulmonaryAudio / audioArbiter mute state
  useEffect(() => cardiopulmonaryAudio.subscribe(setDroneActive), []);
  useEffect(() => cardiopulmonaryAudio.subscribeChime(setChimeOn), []);

  // Pause/suspend native audio whenever hidden, minimized, or powered off
  useEffect(() => {
    if (isHidden || !isPowered) {
      cardiopulmonaryAudio.pauseForVisibility();
    }
    return () => {
      cardiopulmonaryAudio.pauseForVisibility();
    };
  }, [isHidden, isPowered]);

  // -------------------------------------------------------------------------
  // Engine refs, fluid buffers, and cached orbit geometry
  // -------------------------------------------------------------------------
  const rrAnchorRef = useRef<{ arr: number[]; ts: number }>({ arr: [], ts: 0 });
  const rrFallbackRef = useRef<number[]>([]);
  const rrFingerprintRef = useRef<RrBufferFingerprint | null>(null);
  const accStateRef = useRef<AccIngestState>(createAccIngestState());
  const orbitCacheRef = useRef<OrbitFrameCache>(EMPTY_ORBIT);
  const hoverRelRef = useRef<number | null>(null);

  const specFluidRef = useRef({
    coupling: new SpectrumFluid({ omega: 4.8, floor: 0 }),
    coherence: new SpectrumFluid({ omega: 4.8, floor: 0 }),
    fallback: new SpectrumFluid({ omega: 4.8, floor: 0 }),
    arxTotal: new SpectrumFluid({ omega: 5.0, floor: 0 }),
    arxResp: new SpectrumFluid({ omega: 5.0, floor: 0 }),
    arxNonCoh: new SpectrumFluid({ omega: 5.0, floor: 0 }),
    breathHz: 0,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    tmpF: new Float32Array(0),
    tmpV: new Float32Array(0)
  });

  const engineRef = useRef({
    fBreath: [] as number[],
    fRr: [] as number[],
    breathValid: false,
    validSamples: 0,
    lastAnalysis: 0,
    spectral: null as SpectralCouplingResult | null,
    spectralSource: 'NONE' as CpcRespSource,
    arxSplit: null as ArxRespSplitMetrics | null,
    trend: [] as number[],
    lockState: { locked: false, enterCount: 0, exitCount: 0 } as LockHysteresisState,
    // 60 fps display easing
    lockBlend: 0,
    needleDeg: 0,
    needlePrimed: false,
    spreadDeg: 35,
    headX: 0,
    headY: 0,
    headPrimed: false
  });

  const resetFluids = useCallback(() => {
    const sf = specFluidRef.current;
    sf.coupling.reset();
    sf.coherence.reset();
    sf.fallback.reset();
    sf.arxTotal.reset();
    sf.arxResp.reset();
    sf.arxNonCoh.reset();
    sf.breathHz = 0;
  }, []);

  const resetAllEngineState = useCallback(() => {
    rrAnchorRef.current = { arr: [], ts: 0 };
    rrFallbackRef.current = [];
    rrFingerprintRef.current = null;
    resetAccIngestState(accStateRef.current);
    orbitCacheRef.current = EMPTY_ORBIT;
    const e = engineRef.current;
    e.fBreath = [];
    e.fRr = [];
    e.breathValid = false;
    e.validSamples = 0;
    e.lastAnalysis = 0;
    e.spectral = null;
    e.spectralSource = 'NONE';
    e.arxSplit = null;
    e.trend = [];
    e.lockState = { locked: false, enterCount: 0, exitCount: 0 };
    e.lockBlend = 0;
    e.needleDeg = 0;
    e.needlePrimed = false;
    e.spreadDeg = 35;
    e.headX = 0;
    e.headY = 0;
    e.headPrimed = false;
    resetFluids();
    setLocalArx(null);
    setLoggedAt(null);
    setUi(INITIAL_UI);
  }, [resetFluids]);

  // Reset buffers cleanly on simulator <-> live hardware mode switches
  const prevModeKeyRef = useRef(`${isSimulating ? 'S' : 'L'}-${hardwareConnected ? '1' : '0'}`);
  useEffect(() => {
    const nextKey = `${isSimulating ? 'S' : 'L'}-${hardwareConnected ? '1' : '0'}`;
    if (nextKey !== prevModeKeyRef.current) {
      prevModeKeyRef.current = nextKey;
      resetAllEngineState();
    }
  }, [isSimulating, hardwareConnected, resetAllEngineState]);

  // RR series ingestion + strict empty-buffer / reset detection
  useEffect(() => {
    if (rrIntervals === undefined) return;
    const nextFp = fingerprintRrBuffer(rrIntervals);
    const transition = detectRrBufferChange(rrFingerprintRef.current, nextFp);
    rrFingerprintRef.current = nextFp;

    if (transition === 'EMPTY') {
      resetAllEngineState();
      return;
    }
    if (transition === 'RESET') {
      resetAllEngineState();
      rrFingerprintRef.current = nextFp;
      if (rrIntervals.length > 0) {
        rrAnchorRef.current = { arr: rrIntervals, ts: Date.now() };
      }
      return;
    }
    if (transition === 'NEW_BEAT' && rrIntervals.length > 0) {
      rrAnchorRef.current = { arr: rrIntervals, ts: Date.now() };
    }
  }, [rrIntervals, resetAllEngineState]);

  // Legacy single-beat RR fallback ONLY when `rrIntervals` prop is omitted completely
  useEffect(() => {
    if (rrIntervals !== undefined) return;
    if (Number.isFinite(rr) && rr > 300 && rr < 2000) {
      const next = [...rrFallbackRef.current, rr].slice(-200);
      rrFallbackRef.current = next;
      rrAnchorRef.current = { arr: next, ts: Date.now() };
    }
  }, [rr, rrIntervals]);

  const liveRef = useRef({
    view,
    lockThreshold,
    isFrozen,
    isDarkMode,
    cpcCoherence,
    cpcSpectrum,
    arxRespSplit,
    diagnostics,
    epochRejected,
    artifactRate,
    isConnected,
    isSimulating,
    hardwareConnected,
    chestRespBpm,
    pacerState,
    isPacerRunning,
    plain,
    lens
  });
  liveRef.current = {
    view,
    lockThreshold,
    isFrozen,
    isDarkMode,
    cpcCoherence,
    cpcSpectrum,
    arxRespSplit,
    diagnostics,
    epochRejected,
    artifactRate,
    isConnected,
    isSimulating,
    hardwareConnected,
    chestRespBpm,
    pacerState,
    isPacerRunning,
    plain,
    lens
  };

  // -------------------------------------------------------------------------
  // Signal engine (runs on 150 ms timer ONLY when visible & powered)
  // -------------------------------------------------------------------------
  const refilterAcc = () => {
    const acc = accStateRef.current;
    const e = engineRef.current;
    if (!acc.dirty && e.fBreath.length === acc.t.length && acc.t.length > 0) return;
    acc.dirty = false;

    const win = Math.min(acc.t.length, CPC_WINDOW_SAMPLES);
    if (win < 24) {
      e.fBreath = [];
      e.fRr = [];
      e.breathValid = false;
      e.validSamples = 0;
      if (orbitCacheRef.current.source === 'CHEST_ACC') {
        orbitCacheRef.current = EMPTY_ORBIT;
      }
      return;
    }

    const start = acc.t.length - win;
    const grid = acc.t.slice(start);
    const fAxes = acc.raw.map(axis => bandpassRespBand(axis.slice(start), CPC_FS));
    const best = selectBestBreathAxis(fAxes, acc.axis);
    acc.axis = best.axis;

    const fBreathWin = fAxes[best.axis];
    const rrg = resampleRrOntoGrid(rrAnchorRef.current.arr, rrAnchorRef.current.ts, grid);
    // Convert RR intervals (ms) to instantaneous HR (BPM) so phaseDeg reflects HR-to-lung-volume (+deg = HR leads volume)
    const hrg = rrg.map(v => (v > 200 ? 60000 / v : 70));
    const fRrWin = hrg.length === grid.length ? bandpassRespBand(hrg, CPC_FS) : [];

    e.breathValid = best.sd > CPC_BREATH_MIN_SD_G && fRrWin.length === fBreathWin.length;
    e.validSamples = e.breathValid ? fBreathWin.length : 0;

    if (e.breathValid) {
      // Display-only visual smoothing cached once per 4 Hz refilter (never alters DSP arrays)
      const smoothB = smoothGaussian1D(fBreathWin, 0.85);
      const smoothR = smoothGaussian1D(fRrWin, 0.85);
      orbitCacheRef.current = buildOrbitFrame(
        smoothB,
        smoothR,
        e.spectral?.breathHz ?? null,
        'CHEST_ACC',
        CPC_FS,
        CPC_WINDOW_SAMPLES
      );
    } else if (orbitCacheRef.current.source === 'CHEST_ACC') {
      orbitCacheRef.current = EMPTY_ORBIT;
    }

    // Align stored filtered buffers with acc.t length
    if (fBreathWin.length < acc.t.length) {
      const padN = acc.t.length - fBreathWin.length;
      e.fBreath = new Array<number>(padN).fill(0).concat(fBreathWin);
      e.fRr = fRrWin.length ? new Array<number>(padN).fill(0).concat(fRrWin) : [];
    } else {
      e.fBreath = fBreathWin;
      e.fRr = fRrWin;
    }
  };

  const analyzeStep = (nowWall: number) => {
    const acc = accStateRef.current;
    const e = engineRef.current;
    const live = liveRef.current;

    const rrArr = rrAnchorRef.current.arr;
    const rrFresh =
      rrArr.length >= 4 &&
      rrAnchorRef.current.ts > 0 &&
      nowWall - rrAnchorRef.current.ts < CPC_SIGNAL_STALE_MS;
    const accFresh = acc.lastAccWall > 0 && nowWall - acc.lastAccWall < CPC_ACC_FRESH_MS;
    const accValid =
      accFresh && rrFresh && e.breathValid && e.fRr.length === e.fBreath.length && e.validSamples >= 24;

    // Unified Breath Pacer snapshot (never synthesizes an unprompted 12 BPM sine)
    const pacerSnap = breathSessionBridge.getSnapshot();
    const pacerRateBpm =
      pacerSnap &&
      pacerSnap.isRunning &&
      typeof pacerSnap.rateBpm === 'number' &&
      Number.isFinite(pacerSnap.rateBpm) &&
      pacerSnap.rateBpm > 0
        ? pacerSnap.rateBpm
        : null;
    const pacerPhaseLabel =
      live.isPacerRunning && live.pacerState
        ? live.pacerState.phase
        : pacerSnap?.isRunning
          ? pacerSnap.phaseLabel
          : null;
    const pacerProgress =
      live.isPacerRunning && live.pacerState
        ? live.pacerState.progress
        : pacerSnap?.isRunning
          ? pacerSnap.progress
          : null;
    const pacerRunningWithRate = Boolean(pacerRateBpm !== null);
    const pacerPhaseRad = pacerRunningWithRate
      ? computePacerPhaseRad(pacerPhaseLabel, pacerProgress)
      : undefined;

    let spec: SpectralCouplingResult | null = null;
    let spectralSource: CpcRespSource = 'NONE';
    let arxSplit: ArxRespSplitMetrics | null = null;
    let activeValidSamples = 0;

    if (accValid) {
      const win = Math.min(e.validSamples, CPC_WINDOW_SAMPLES);
      activeValidSamples = win;
      const rrWin = e.fRr.slice(-win);
      const brWin = e.fBreath.slice(-win);
      spec = analyzeCoupling(rrWin, brWin, CPC_FS);
      if (spec) spectralSource = 'CHEST_ACC';
      if (win >= 128) {
        arxSplit = computeBaselliArxSplit(rrWin, brWin, CPC_FS, 'CHEST_ACC', pacerPhaseRad);
      }
    } else if (pacerRunningWithRate && pacerRateBpm !== null && rrFresh && rrArr.length >= 24) {
      const rrTail = rrArr.slice(-140);
      const meanRrSec =
        rrTail.reduce((a, b) => a + clamp(safeFinite(b, 850), 280, 2200), 0) /
        Math.max(1, rrTail.length) /
        1000;
      const totalSec = Math.min(60, Math.max(8, rrTail.length * meanRrSec));
      const nGrid = Math.max(24, Math.round(totalSec * CPC_FS));
      activeValidSamples = nGrid;

      const tEnd = rrAnchorRef.current.ts || nowWall;
      const grid = new Array<number>(nGrid);
      for (let i = 0; i < nGrid; i++) grid[i] = tEnd - (nGrid - 1 - i) * CPC_DT_MS;
      const rrGrid = resampleRrOntoGrid(rrArr, tEnd, grid);
      const hrGrid = rrGrid.map(v => (v > 200 ? 60000 / v : 70));
      const fRrPaced = bandpassRespBand(hrGrid, CPC_FS);
      const refWave = buildPacedRespReference(
        fRrPaced.length,
        CPC_FS,
        pacerRateBpm,
        pacerPhaseRad ?? 0
      );

      if (fRrPaced.length >= 24) {
        const smoothR = smoothGaussian1D(fRrPaced, 0.85);
        orbitCacheRef.current = buildOrbitFrame(
          refWave,
          smoothR,
          pacerRateBpm / 60,
          'PACER',
          CPC_FS,
          CPC_WINDOW_SAMPLES
        );
      }

      if (fRrPaced.length >= CPC_MIN_SAMPLES) {
        spec = analyzeCoupling(fRrPaced, refWave, CPC_FS);
        if (spec) spectralSource = 'PACER';
      }
      if (fRrPaced.length >= 128) {
        arxSplit = computeBaselliArxSplit(
          fRrPaced,
          refWave,
          CPC_FS,
          'PACER',
          pacerPhaseRad
        );
      }
    } else {
      orbitCacheRef.current = EMPTY_ORBIT;
      if (
        rrFresh &&
        live.arxRespSplit?.ready &&
        live.arxRespSplit.source !== 'NONE' &&
        live.arxRespSplit.freqs.length >= 4
      ) {
        arxSplit = live.arxRespSplit;
      }
    }

    e.spectral = spec;
    e.spectralSource = spectralSource;
    e.arxSplit = arxSplit;
    setLocalArx(arxSplit);

    let cpc: number | null = null;
    let source: CpcRespSource = 'NONE';
    let confidence: CpcConfidence = 'NONE';

    if (spec && (spectralSource === 'CHEST_ACC' || spectralSource === 'PACER')) {
      cpc = spec.cpcAtBreath;
      source = spectralSource;
      confidence =
        spec.segments >= 5 && spec.breathProminence > 3
          ? 'HIGH'
          : spec.segments >= 4
            ? 'MEDIUM'
            : 'LOW';
    } else if (rrFresh && live.cpcCoherence > 0) {
      cpc = clamp(safeFinite(live.cpcCoherence, 0), 0, 100);
      source = 'GLOBAL';
      confidence = 'LOW';
    }

    const quality = evaluateCpcQuality({
      epochRejected: live.epochRejected,
      artifactRate: live.artifactRate,
      diagnostics: live.diagnostics,
      rrFresh,
      accFresh,
      pacerActive: pacerRunningWithRate,
      validSamples: activeValidSamples,
      source,
      confidence,
      cpc,
      isConnected: live.isConnected,
      isSimulating: live.isSimulating
    });

    // Only append to trend when signal is fresh (push NaN gap during stalls)
    e.trend.push(rrFresh && cpc !== null ? cpc : NaN);
    if (e.trend.length > CPC_TREND_LEN) e.trend.shift();

    // Lock hysteresis (pauses cleanly on SQI noise; never fires chimes when noisy)
    const lockStep = stepLockHysteresis(e.lockState, {
      cpc,
      phaseStability: spec ? spec.phaseStability : null,
      confidence,
      hasSpectral: spec !== null,
      threshold: live.lockThreshold,
      signalNoisy: quality.signalNoisy,
      rrFresh
    });
    e.lockState = lockStep.state;
    if (lockStep.justLocked && !quality.signalNoisy) {
      cardiopulmonaryAudio.playLockChime();
    }

    // Update opt-in entrainment drone smoothly if active
    cardiopulmonaryAudio.update({
      cpcPct: cpc,
      stabilityPct: spec ? spec.phaseStability : null,
      breathHz: spec ? spec.breathHz : pacerRateBpm ? pacerRateBpm / 60 : null,
      locked: e.lockState.locked,
      signalNoisy: quality.signalNoisy
    });

    const rrSummary = rrFresh ? summarizeRecentRr(rrArr) : { bpm: 0, rmssd: 0, meanRrMs: 0 };

    // Preliminary respiratory rate during <32 s warmup if chestRespBpm is live & ACC is fresh
    let breathBpm: number | null = spec ? Math.round(spec.breathHz * 60 * 10) / 10 : null;
    let breathIsPreliminary = false;
    if (
      breathBpm === null &&
      accFresh &&
      typeof live.chestRespBpm === 'number' &&
      Number.isFinite(live.chestRespBpm) &&
      live.chestRespBpm >= 3 &&
      live.chestRespBpm <= 35
    ) {
      breathBpm = Math.round(live.chestRespBpm * 10) / 10;
      breathIsPreliminary = true;
    } else if (breathBpm === null && pacerRunningWithRate && pacerRateBpm !== null) {
      breathBpm = Math.round(pacerRateBpm * 10) / 10;
      breathIsPreliminary = true;
    }

    setUi({
      cpc: cpc === null ? null : Math.round(cpc),
      source,
      confidence,
      segments: spec?.segments ?? 0,
      breathBpm,
      breathIsPreliminary,
      phaseDeg: spec ? Math.round(spec.phaseDeg) : null,
      stability: spec ? Math.round(spec.phaseStability) : null,
      hfcLfc: spec ? Math.round(spec.hfcLfcRatio * 100) / 100 : null,
      locked: e.lockState.locked,
      bpm: rrSummary.bpm,
      rmssd: rrSummary.rmssd,
      meanRrMs: rrSummary.meanRrMs,
      rrFresh,
      accFresh,
      validSamples: activeValidSamples,
      signalNoisy: quality.signalNoisy,
      effectiveArtifactRate: quality.effectiveArtifactRate,
      warmupSec: quality.warmupSec,
      warmupPct: quality.warmupPct,
      isWarmingUp: quality.isWarmingUp,
      canLogToMemory: quality.canLogToMemory
    });
  };

  const stepFnsRef = useRef({ refilterAcc, analyzeStep });
  stepFnsRef.current = { refilterAcc, analyzeStep };

  // Pause background timer completely when hidden/minimized or powered off
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const iv = window.setInterval(() => {
      if (liveRef.current.isFrozen) return;
      const nowWall = Date.now();
      const { resetDetected } = ingestAccSamples(accStateRef.current, accBuffer.current, nowWall);
      if (resetDetected) {
        const e = engineRef.current;
        e.fBreath = [];
        e.fRr = [];
        e.breathValid = false;
        e.validSamples = 0;
        e.spectral = null;
        e.spectralSource = 'NONE';
        e.arxSplit = null;
        e.lockState = { locked: false, enterCount: 0, exitCount: 0 };
        e.headPrimed = false;
        e.needlePrimed = false;
        e.lastAnalysis = 0;
        orbitCacheRef.current = EMPTY_ORBIT;
        resetFluids();
      }
      stepFnsRef.current.refilterAcc();
      const e = engineRef.current;
      if (nowWall - e.lastAnalysis >= 1000) {
        e.lastAnalysis = nowWall;
        stepFnsRef.current.analyzeStep(nowWall);
      }
    }, 150);
    return () => window.clearInterval(iv);
  }, [isHidden, isPowered, accBuffer, resetFluids]);

  // -------------------------------------------------------------------------
  // Dark / Light Canvas Palette
  // -------------------------------------------------------------------------
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            muted: '#94a3b8',
            textStrong: '#e2e8f0',
            grid: 'rgba(148, 163, 184, 0.14)',
            gridStrong: 'rgba(148, 163, 184, 0.28)',
            cyan: '#22d3ee',
            cyanFillTop: 'rgba(34, 211, 238, 0.40)',
            cyanFillBot: 'rgba(34, 211, 238, 0.04)',
            teal: '#2dd4bf',
            tealFillTop: 'rgba(45, 212, 191, 0.42)',
            tealFillBot: 'rgba(45, 212, 191, 0.04)',
            amber: '#fbbf24',
            amberFillTop: 'rgba(251, 191, 36, 0.36)',
            amberFillBot: 'rgba(251, 191, 36, 0.04)',
            violet: '#a78bfa',
            envelope: 'rgba(226, 232, 240, 0.68)',
            cohStroke: 'rgba(226, 232, 240, 0.86)',
            fallbackStroke: 'rgba(148, 163, 184, 0.78)',
            fallbackTop: 'rgba(148, 163, 184, 0.36)',
            fallbackBot: 'rgba(148, 163, 184, 0.04)',
            lfShade: 'rgba(251, 191, 36, 0.07)',
            hfShade: 'rgba(45, 212, 191, 0.07)',
            probeBg: 'rgba(15, 23, 42, 0.94)',
            probeBorder: 'rgba(148, 163, 184, 0.32)'
          }
        : {
            muted: '#475569',
            textStrong: '#0f172a',
            grid: 'rgba(15, 23, 42, 0.10)',
            gridStrong: 'rgba(15, 23, 42, 0.22)',
            cyan: '#0891b2',
            cyanFillTop: 'rgba(8, 145, 178, 0.30)',
            cyanFillBot: 'rgba(8, 145, 178, 0.03)',
            teal: '#0d9488',
            tealFillTop: 'rgba(13, 148, 136, 0.30)',
            tealFillBot: 'rgba(13, 148, 136, 0.03)',
            amber: '#d97706',
            amberFillTop: 'rgba(217, 119, 6, 0.28)',
            amberFillBot: 'rgba(217, 119, 6, 0.03)',
            violet: '#7c3aed',
            envelope: 'rgba(15, 23, 42, 0.58)',
            cohStroke: 'rgba(15, 23, 42, 0.78)',
            fallbackStroke: 'rgba(100, 116, 139, 0.78)',
            fallbackTop: 'rgba(100, 116, 139, 0.28)',
            fallbackBot: 'rgba(100, 116, 139, 0.03)',
            lfShade: 'rgba(217, 119, 6, 0.07)',
            hfShade: 'rgba(13, 148, 136, 0.07)',
            probeBg: 'rgba(255, 255, 255, 0.96)',
            probeBorder: 'rgba(100, 116, 139, 0.32)'
          },
    [isDarkMode]
  );

  // -------------------------------------------------------------------------
  // 60 fps Superfluid Canvas Renderer (zero DSP allocations inside loop)
  // -------------------------------------------------------------------------
  const drawMessage = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    lines: string[]
  ) => {
    ctx.fillStyle = pal.muted;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    const fitted = lines.flatMap(l => wrapCanvasText(s => ctx.measureText(s).width, l, w - 16));
    fitted.forEach((l, i) =>
      ctx.fillText(l, w / 2, h / 2 + (i - (fitted.length - 1) / 2) * 16)
    );
    ctx.textAlign = 'left';
  };

  const handleDraw = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const live = liveRef.current;
      const e = engineRef.current;
      const sf = specFluidRef.current;

      const ensureBuf = (n: number) => {
        if (sf.xs.length < n) {
          sf.xs = new Float32Array(n);
          sf.ys = new Float32Array(n);
        }
        if (sf.tmpF.length < n) {
          sf.tmpF = new Float32Array(n);
          sf.tmpV = new Float32Array(n);
        }
      };

      // Smooth colour easing (~2 s) so lock state never flashes
      e.lockBlend = glide(e.lockBlend, e.lockState.locked ? 1 : 0, 1.4, dt);
      const accent = live.isDarkMode
        ? mixRgb(DARK_CYAN_RGB, DARK_AMBER_RGB, e.lockBlend)
        : mixRgb(LIGHT_CYAN_RGB, LIGHT_AMBER_RGB, e.lockBlend);

      ctx.clearRect(0, 0, width, height);

      const compact = width < 380;

      // =====================================================================
      // VIEW 1: BASELLI ARX SPLIT (60 fps SpectrumFluid + Hover Probe)
      // =====================================================================
      if (live.view === 'ARX') {
        const split = e.arxSplit;
        const padL = 32;
        const padR = 14;
        const padT = 24;
        const padB = 26;
        const plotW = Math.max(10, width - padL - padR);
        const plotH = Math.max(10, height - padT - padB);
        const fx = (f: number) => padL + (clamp(f, 0, CPC_F_MAX) / CPC_F_MAX) * plotW;

        // Subtle LF (0.04-0.15) & HF (0.15-0.40) band shading
        ctx.fillStyle = pal.lfShade;
        ctx.fillRect(fx(0.04), padT, fx(0.15) - fx(0.04), plotH);
        ctx.fillStyle = pal.hfShade;
        ctx.fillRect(fx(0.15), padT, fx(0.4) - fx(0.15), plotH);

        // Band boundary guide at 0.15 Hz
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(fx(0.15), padT);
        ctx.lineTo(fx(0.15), padT + plotH);
        ctx.stroke();

        if (!split || !split.ready || split.freqs.length < 4) {
          sf.arxTotal.reset();
          sf.arxResp.reset();
          sf.arxNonCoh.reset();
          drawMessage(ctx, width, height, [
            live.plain
              ? 'Waiting for chest breathing or Breath Pacer'
              : 'Connect Polar H10 ACC or start Breath Pacer',
            live.plain
              ? 'Needs ~32 seconds of breathing and heartbeats'
              : 'Baselli ARX split needs >= 32 s uniform 4 Hz breath + RR'
          ]);
        } else {
          if (live.isFrozen) {
            sf.arxTotal.snap(split.freqs, split.totalPsd);
            sf.arxResp.snap(split.freqs, split.respCoherentPsd);
            sf.arxNonCoh.snap(split.freqs, split.nonCoherentPsd);
          } else {
            sf.arxTotal.step(split.freqs, split.totalPsd, dt);
            sf.arxResp.step(split.freqs, split.respCoherentPsd, dt);
            sf.arxNonCoh.step(split.freqs, split.nonCoherentPsd, dt);
          }

          const n = sf.arxTotal.freqs.length;
          ensureBuf(n);
          const rawPeak = Math.max(1e-6, sf.arxTotal.maxIn(0, CPC_F_MAX));
          const ceil = sf.arxTotal.stepCeiling(rawPeak * 1.12, dt, 6.0, 1.4);
          const yOf = (v: number) => padT + plotH - clamp(v / ceil, 0, 1) * plotH;

          // 1. Non-coherent cardiovascular control partial spectrum S_{t/wt}(f)
          for (let i = 0; i < n; i++) {
            sf.xs[i] = fx(sf.arxNonCoh.freqs[i]);
            sf.ys[i] = yOf(sf.arxNonCoh.values[i]);
          }
          ctx.beginPath();
          ctx.moveTo(sf.xs[0], padT + plotH);
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n, true);
          ctx.lineTo(sf.xs[n - 1], padT + plotH);
          ctx.closePath();
          const nonCohGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          nonCohGrad.addColorStop(0, pal.amberFillTop);
          nonCohGrad.addColorStop(1, pal.amberFillBot);
          ctx.fillStyle = nonCohGrad;
          ctx.fill();
          ctx.strokeStyle = pal.amber;
          ctx.lineWidth = 1.5;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
          ctx.stroke();

          // 2. Respiration-coherent partial spectrum S_{t/r}(f)
          for (let i = 0; i < n; i++) {
            sf.xs[i] = fx(sf.arxResp.freqs[i]);
            sf.ys[i] = yOf(sf.arxResp.values[i]);
          }
          ctx.beginPath();
          ctx.moveTo(sf.xs[0], padT + plotH);
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n, true);
          ctx.lineTo(sf.xs[n - 1], padT + plotH);
          ctx.closePath();
          const respGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          respGrad.addColorStop(0, pal.cyanFillTop);
          respGrad.addColorStop(1, pal.cyanFillBot);
          ctx.fillStyle = respGrad;
          ctx.fill();

          ctx.save();
          ctx.strokeStyle = pal.cyan;
          ctx.globalAlpha = 0.24;
          ctx.lineWidth = 4.2;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
          ctx.stroke();
          ctx.globalAlpha = 0.96;
          ctx.lineWidth = 1.85;
          ctx.stroke();
          ctx.restore();

          // 3. Total RR spectrum envelope S_tt(f)
          for (let i = 0; i < n; i++) {
            sf.xs[i] = fx(sf.arxTotal.freqs[i]);
            sf.ys[i] = yOf(sf.arxTotal.values[i]);
          }
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = pal.envelope;
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
          ctx.stroke();
          ctx.restore();

          // Collision-free top legend (left & right aligned with colored swatches)
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          const respPct = Math.round(split.respSharePct);
          const nonPct = Math.round(100 - split.respSharePct);
          const leftLabel = compact
            ? `S_t/r ${respPct}%`
            : live.plain
              ? `Breath-linked ${respPct}%`
              : `S_t/r(f) Resp-Coherent ${respPct}%`;
          const rightLabel = compact
            ? `S_t/wt ${nonPct}%`
            : live.plain
              ? `Other rhythm ${nonPct}%`
              : `S_t/wt(f) Non-Coherent ${nonPct}%`;

          ctx.fillStyle = pal.cyan;
          ctx.fillRect(padL, 6, 7, 7);
          ctx.textAlign = 'left';
          ctx.fillText(leftLabel, padL + 11, 13);

          const rightW = ctx.measureText(rightLabel).width;
          ctx.fillStyle = pal.amber;
          ctx.fillRect(width - padR - rightW - 11, 6, 7, 7);
          ctx.textAlign = 'right';
          ctx.fillText(rightLabel, width - padR, 13);
          ctx.textAlign = 'left';

          // Provenance badge inside plot when using synthetic / pacer model
          if (live.isSimulating || split.source === 'PACER') {
            const tag = live.isSimulating
              ? 'Simulated Model'
              : 'Pacer Reference (Model)';
            ctx.fillStyle = pal.muted;
            ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'right';
            ctx.fillText(tag, width - padR - 2, padT + 12);
            ctx.textAlign = 'left';
          }

          // Interactive hover crosshair probe
          const hx = hoverRelRef.current;
          if (hx !== null && hx * width >= padL && hx * width <= padL + plotW) {
            const freq = clamp(((hx * width - padL) / plotW) * CPC_F_MAX, 0.02, CPC_F_MAX);
            const px = fx(freq);
            const totV = sf.arxTotal.sampleAt(freq);
            const respV = sf.arxResp.sampleAt(freq);
            const k2 = totV > 1e-9 ? clamp(respV / totV, 0, 1) : 0;

            ctx.save();
            ctx.strokeStyle = pal.gridStrong;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(px, padT);
            ctx.lineTo(px, padT + plotH);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = pal.cyan;
            ctx.beginPath();
            ctx.arc(px, yOf(respV), 3.4, 0, Math.PI * 2);
            ctx.fill();

            const probeTxt = live.plain
              ? `${(freq * 60).toFixed(1)}/min · ${Math.round(k2 * 100)}% breath-linked`
              : `${freq.toFixed(3)} Hz (${(freq * 60).toFixed(1)}/m) · K^2=${Math.round(k2 * 100)}%`;
            ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
            const tw = ctx.measureText(probeTxt).width + 12;
            const bx = clamp(px + 8, padL + 2, padL + plotW - tw - 2);
            const by = padT + 4;
            ctx.fillStyle = pal.probeBg;
            ctx.strokeStyle = pal.probeBorder;
            ctx.fillRect(bx, by, tw, 18);
            ctx.strokeRect(bx, by, tw, 18);
            ctx.fillStyle = pal.textStrong;
            ctx.fillText(probeTxt, bx + 6, by + 12);
            ctx.restore();
          }
        }

        // Frequency axis ticks
        ctx.fillStyle = pal.muted;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        [0.04, 0.1, 0.15, 0.25, 0.4].forEach(f =>
          ctx.fillText(live.plain ? `${Math.round(f * 60)}/m` : `${f.toFixed(2)}`, fx(f), height - 8)
        );
        ctx.textAlign = 'left';

      // =====================================================================
      // VIEW 2: PHASE ORBIT (Cached Per-Update Geometry + Smooth Comet Trail)
      // =====================================================================
      } else if (live.view === 'ORBIT') {
        const cx = width / 2;
        const cy = height / 2 - 6;
        const radius = Math.min(width, height) * 0.37;

        // Concentric reticle rings & cardinal crosshairs
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        [0.5, 1.0].forEach(frac => {
          ctx.beginPath();
          ctx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
          ctx.stroke();
        });
        ctx.beginPath();
        ctx.moveTo(cx - radius * 1.15, cy);
        ctx.lineTo(cx + radius * 1.15, cy);
        ctx.moveTo(cx, cy - radius * 1.15);
        ctx.lineTo(cx, cy + radius * 1.15);
        ctx.stroke();

        const orbit = orbitCacheRef.current;
        if (!orbit.ready || orbit.count < 4) {
          e.headPrimed = false;
          drawMessage(ctx, width, height, [
            live.plain ? 'Waiting for your breathing signal' : 'No live breath-to-RR orbit yet',
            live.plain
              ? 'Wear the chest strap or start the Breath Pacer'
              : 'Requires Polar H10 chest ACC or active Breath Pacer + RR'
          ]);
        } else {
          // Subtle lock aura behind orbit when phase-locked
          if (e.lockBlend > 0.08) {
            const aura = ctx.createRadialGradient(cx, cy, radius * 0.15, cx, cy, radius * 1.08);
            aura.addColorStop(
              0,
              live.isDarkMode
                ? `rgba(251, 191, 36, ${(0.12 * e.lockBlend).toFixed(3)})`
                : `rgba(217, 119, 6, ${(0.09 * e.lockBlend).toFixed(3)})`
            );
            aura.addColorStop(1, 'rgba(251, 191, 36, 0)');
            ctx.fillStyle = aura;
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 1.08, 0, Math.PI * 2);
            ctx.fill();
          }

          const orbitColor =
            orbit.source === 'PACER' && !e.lockState.locked ? pal.violet : accent;
          const cnt = orbit.count;
          const px = (v: number) => cx + v * radius;
          const py = (v: number) => cy - v * radius;

          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (let i = 1; i < cnt; i++) {
            const prog = i / cnt;
            const x0 = px(orbit.xNorm[i - 1]);
            const y0 = py(orbit.yNorm[i - 1]);
            const x1 = px(orbit.xNorm[i]);
            const y1 = py(orbit.yNorm[i]);
            // Quadratic midpoint smoothing between adjacent 4 Hz orbit samples
            const mx = (x0 + x1) * 0.5;
            const my = (y0 + y1) * 0.5;
            const prevX = i > 1 ? (px(orbit.xNorm[i - 2]) + x0) * 0.5 : x0;
            const prevY = i > 1 ? (py(orbit.yNorm[i - 2]) + y0) * 0.5 : y0;

            ctx.globalAlpha = 0.08 + prog * prog * 0.84;
            ctx.strokeStyle = orbitColor;
            ctx.lineWidth = 1.15 + prog * 1.85;
            ctx.beginPath();
            ctx.moveTo(prevX, prevY);
            ctx.quadraticCurveTo(x0, y0, mx, my);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;

          const tx = px(orbit.xNorm[cnt - 1]);
          const ty = py(orbit.yNorm[cnt - 1]);
          if (!e.headPrimed) {
            e.headX = tx;
            e.headY = ty;
            e.headPrimed = true;
          } else if (!live.isFrozen) {
            e.headX = glide(e.headX, tx, 6.5, dt);
            e.headY = glide(e.headY, ty, 6.5, dt);
          }

          // Connect final midpoint smoothly into the glided comet head
          if (cnt >= 2) {
            const lastMidX = (px(orbit.xNorm[cnt - 2]) + tx) * 0.5;
            const lastMidY = (py(orbit.yNorm[cnt - 2]) + ty) * 0.5;
            ctx.strokeStyle = orbitColor;
            ctx.globalAlpha = 0.92;
            ctx.lineWidth = 2.9;
            ctx.beginPath();
            ctx.moveTo(lastMidX, lastMidY);
            ctx.lineTo(e.headX, e.headY);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }

          // Pulsing comet head
          ctx.save();
          ctx.fillStyle = orbitColor;
          ctx.globalAlpha = 0.22 + 0.14 * e.lockBlend;
          ctx.beginPath();
          ctx.arc(e.headX, e.headY, 7.5 + 1.4 * Math.sin(elapsed * 3.2), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(e.headX, e.headY, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Provenance badge in top-right corner
          ctx.fillStyle = pal.muted;
          ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'right';
          const badge = live.isSimulating
            ? orbit.source === 'PACER'
              ? 'Simulated RR x Pacer (Model)'
              : 'Simulated ACC (Model)'
            : orbit.source === 'PACER'
              ? 'Pacer Reference (Model)'
              : live.hardwareConnected
                ? 'Polar H10 ACC (Measured)'
                : 'ACC Buffer (Offline)';
          ctx.fillText(badge, width - 12, 15);
          ctx.textAlign = 'left';
        }

        ctx.fillStyle = pal.muted;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        const axisText = compact
          ? live.plain
            ? 'Breath (X) vs Heartbeat (Y)'
            : 'Resp (X) vs RR (Y)'
          : live.plain
            ? 'Breathing wave (side to side) vs heartbeat timing (up & down)'
            : orbit.source === 'PACER'
              ? 'Pacer breath wave (X, model) vs RR period (Y, 0.05-0.5 Hz)'
              : 'Chest respiration (X, 0.05-0.5 Hz) vs RR period (Y, filtered)';
        ctx.fillText(axisText, cx, height - 8);
        ctx.textAlign = 'left';

      // =====================================================================
      // VIEW 3: CPC SPECTRUM (60 fps SpectrumFluid + Collision-Free Labels)
      // =====================================================================
      } else if (live.view === 'SPECTRUM') {
        const padL = 30;
        const padR = 14;
        const padT = 22;
        const padB = 26;
        const plotW = Math.max(10, width - padL - padR);
        const plotH = Math.max(10, height - padT - padB);
        const fx = (f: number) => padL + (clamp(f, 0, CPC_F_MAX) / CPC_F_MAX) * plotW;
        const splitX = fx(CPC_F_SPLIT);

        ctx.fillStyle = pal.lfShade;
        ctx.fillRect(padL, padT, splitX - padL, plotH);
        ctx.fillStyle = pal.hfShade;
        ctx.fillRect(splitX, padT, padL + plotW - splitX, plotH);

        // Band divider line at 0.10 Hz
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(splitX, padT);
        ctx.lineTo(splitX, padT + plotH);
        ctx.stroke();

        const spec = e.spectral;
        if (spec) {
          if (live.isFrozen) {
            sf.coupling.snap(spec.freqs, spec.coupling);
            sf.coherence.snap(spec.freqs, spec.coherence);
            sf.breathHz = spec.breathHz;
          } else {
            sf.coupling.step(spec.freqs, spec.coupling, dt);
            sf.coherence.step(spec.freqs, spec.coherence, dt);
            sf.breathHz =
              sf.breathHz > 0 ? glide(sf.breathHz, spec.breathHz, 5, dt) : spec.breathHz;
          }

          const n = sf.coupling.freqs.length;
          ensureBuf(n);
          const yCoupling = (v: number) => padT + plotH - clamp(v, 0, 1) * plotH * 0.92;
          for (let i = 0; i < n; i++) {
            sf.xs[i] = fx(sf.coupling.freqs[i]);
            sf.ys[i] = yCoupling(sf.coupling.values[i]);
          }

          const drawBandSlice = (
            clipX: number,
            clipW: number,
            strokeHex: string,
            fillTop: string,
            fillBot: string
          ) => {
            if (clipW <= 0 || n < 2) return;
            ctx.save();
            ctx.beginPath();
            ctx.rect(clipX, padT, clipW, plotH + 1);
            ctx.clip();

            ctx.beginPath();
            ctx.moveTo(sf.xs[0], padT + plotH);
            traceMonotoneSpline(ctx, sf.xs, sf.ys, n, true);
            ctx.lineTo(sf.xs[n - 1], padT + plotH);
            ctx.closePath();
            const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
            grad.addColorStop(0, fillTop);
            grad.addColorStop(1, fillBot);
            ctx.fillStyle = grad;
            ctx.fill();

            ctx.beginPath();
            traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
            ctx.strokeStyle = strokeHex;
            ctx.globalAlpha = 0.25;
            ctx.lineWidth = 4.4;
            ctx.lineJoin = 'round';
            ctx.stroke();

            ctx.globalAlpha = 0.95;
            ctx.lineWidth = 1.85;
            ctx.stroke();
            ctx.restore();
          };

          drawBandSlice(padL, splitX - padL, pal.amber, pal.amberFillTop, pal.amberFillBot);
          drawBandSlice(
            splitX,
            padL + plotW - splitX,
            pal.teal,
            pal.tealFillTop,
            pal.tealFillBot
          );

          // Bias-adjusted Welch MSC curve overlay
          if (n >= 2) {
            for (let i = 0; i < n; i++) {
              sf.xs[i] = fx(sf.coherence.freqs[i]);
              sf.ys[i] = padT + plotH - clamp(sf.coherence.values[i], 0, 1) * plotH;
            }
            ctx.strokeStyle = pal.cohStroke;
            ctx.lineWidth = 1.5;
            ctx.lineJoin = 'round';
            ctx.beginPath();
            traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
            ctx.stroke();
          }

          // Gliding breath peak marker + crest dot
          const bHz = sf.breathHz || spec.breathHz;
          const bx = fx(bHz);
          const by = yCoupling(sf.coupling.sampleAt(bHz));
          ctx.save();
          ctx.setLineDash([3, 4]);
          ctx.strokeStyle = accent;
          ctx.beginPath();
          ctx.moveTo(bx, padT);
          ctx.lineTo(bx, padT + plotH);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(bx, by, 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          ctx.fillStyle = accent;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          const alignRight = bx > width - 105;
          ctx.textAlign = alignRight ? 'right' : 'left';
          ctx.fillText(
            `${live.plain ? 'breath' : 'f_resp'} ${(spec.breathHz * 60).toFixed(1)}/min`,
            bx + (alignRight ? -5 : 5),
            padT + plotH - 6
          );
          ctx.textAlign = 'left';

          // Interactive hover crosshair probe
          const hx = hoverRelRef.current;
          if (hx !== null && hx * width >= padL && hx * width <= padL + plotW) {
            const freq = clamp(((hx * width - padL) / plotW) * CPC_F_MAX, 0.015, CPC_F_MAX);
            const px = fx(freq);
            const coh = sf.coherence.sampleAt(freq);
            const coup = sf.coupling.sampleAt(freq);

            ctx.save();
            ctx.strokeStyle = pal.gridStrong;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(px, padT);
            ctx.lineTo(px, padT + plotH);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = pal.cohStroke;
            ctx.beginPath();
            ctx.arc(px, padT + plotH - clamp(coh, 0, 1) * plotH, 3.2, 0, Math.PI * 2);
            ctx.fill();

            const probeTxt = live.plain
              ? `${(freq * 60).toFixed(1)}/min · sync ${Math.round(coh * 100)}%`
              : `${freq.toFixed(3)} Hz · MSC ${Math.round(coh * 100)}% · CPC ${Math.round(coup * 100)}%`;
            const tw = ctx.measureText(probeTxt).width + 12;
            const boxX = clamp(px + 8, padL + 2, padL + plotW - tw - 2);
            const boxY = padT + 4;
            ctx.fillStyle = pal.probeBg;
            ctx.strokeStyle = pal.probeBorder;
            ctx.fillRect(boxX, boxY, tw, 18);
            ctx.strokeRect(boxX, boxY, tw, 18);
            ctx.fillStyle = pal.textStrong;
            ctx.fillText(probeTxt, boxX + 6, boxY + 12);
            ctx.restore();
          }
        } else if (
          rrAnchorRef.current.arr.length >= 4 &&
          rrAnchorRef.current.ts > 0 &&
          Date.now() - rrAnchorRef.current.ts < CPC_SIGNAL_STALE_MS &&
          live.cpcSpectrum &&
          live.cpcSpectrum.length > 2 &&
          live.cpcCoherence > 0
        ) {
          const bins = live.cpcSpectrum;
          ensureBuf(bins.length);
          for (let i = 0; i < bins.length; i++) {
            sf.tmpF[i] = ((i + 0.5) / bins.length) * CPC_F_MAX;
            sf.tmpV[i] = clamp(bins[i], 0, 1);
          }
          if (live.isFrozen) {
            sf.fallback.snap(sf.tmpF.subarray(0, bins.length), sf.tmpV.subarray(0, bins.length));
          } else {
            sf.fallback.step(
              sf.tmpF.subarray(0, bins.length),
              sf.tmpV.subarray(0, bins.length),
              dt
            );
          }
          const n = sf.fallback.freqs.length;
          for (let i = 0; i < n; i++) {
            sf.xs[i] = fx(sf.fallback.freqs[i]);
            sf.ys[i] = padT + plotH - clamp(sf.fallback.values[i], 0, 1) * plotH * 0.92;
          }
          ctx.beginPath();
          ctx.moveTo(sf.xs[0], padT + plotH);
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n, true);
          ctx.lineTo(sf.xs[n - 1], padT + plotH);
          ctx.closePath();
          const fg = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          fg.addColorStop(0, pal.fallbackTop);
          fg.addColorStop(1, pal.fallbackBot);
          ctx.fillStyle = fg;
          ctx.fill();
          ctx.strokeStyle = pal.fallbackStroke;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          traceMonotoneSpline(ctx, sf.xs, sf.ys, n);
          ctx.stroke();

          ctx.fillStyle = pal.muted;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(
            live.isSimulating
              ? 'Simulated analyzer proxy (model)'
              : live.plain
                ? 'Rough estimate (no live chest breathing yet)'
                : 'Global analyzer proxy (Model · source unverified)',
            width / 2,
            padT + 22
          );
          ctx.textAlign = 'left';
        } else {
          sf.coupling.reset();
          sf.coherence.reset();
          sf.fallback.reset();
          sf.breathHz = 0;
          drawMessage(
            ctx,
            width,
            height,
            live.plain
              ? ['Collecting ~32 seconds of breathing and beats...', 'Keep breathing slowly and evenly']
              : ['Collecting >= 32 s of breath + RR...', 'Needs >= 3 Welch segments before reporting CPC']
          );
        }

        // Collision-free LFC / HFC headers
        const lfcWidth = splitX - padL;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = pal.amber;
        ctx.fillText(
          lfcWidth < 96
            ? live.plain
              ? 'Slow'
              : 'LFC'
            : live.plain
              ? 'Slow drifts'
              : 'LFC 0.01-0.1 Hz',
          padL + 4,
          padT - 7
        );
        ctx.fillStyle = pal.teal;
        ctx.fillText(
          compact
            ? live.plain
              ? 'Breath zone'
              : 'HFC 0.1-0.4'
            : live.plain
              ? 'Breathing zone'
              : 'HFC 0.1-0.4 Hz',
          splitX + 6,
          padT - 7
        );

        ctx.fillStyle = pal.muted;
        ctx.textAlign = 'center';
        [0, 0.1, 0.2, 0.3, 0.4].forEach(f =>
          ctx.fillText(live.plain ? `${Math.round(f * 60)}/m` : f.toFixed(1), fx(f), height - 8)
        );
        ctx.textAlign = 'left';

      // =====================================================================
      // VIEW 4: PHASE GAUGE & 2-MIN SUPERFLUID CPC TREND
      // =====================================================================
      } else {
        const dialH = height * 0.56;
        const cx = width / 2;
        const cy = dialH - 4;
        const r = Math.max(24, Math.min(width * 0.31, dialH - 26));
        const angOf = (deg: number) => Math.PI + ((deg + 180) / 360) * Math.PI;

        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 8;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = pal.muted;
        ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        [-180, -90, 0, 90, 180].forEach(d => {
          const a = angOf(d);
          const lx = clamp(cx + Math.cos(a) * (r + 14), 18, width - 18);
          const ly = Math.max(11, cy + Math.sin(a) * (r + 14) + 3);
          ctx.fillText(`${d}°`, lx, ly);
        });

        const spec = e.spectral;
        if (spec) {
          if (!e.needlePrimed) {
            e.needleDeg = spec.phaseDeg;
            e.needlePrimed = true;
          } else if (!live.isFrozen) {
            let diff = spec.phaseDeg - e.needleDeg;
            while (diff > 180) diff -= 360;
            while (diff < -180) diff += 360;
            e.needleDeg += diff * (1 - Math.exp(-3.2 * Math.max(0, dt)));
            if (e.needleDeg > 180) e.needleDeg -= 360;
            if (e.needleDeg < -180) e.needleDeg += 360;
          }

          const R = clamp(spec.phaseStability / 100, 0.01, 0.999);
          const targetSd = clamp((Math.sqrt(-2 * Math.log(R)) * 180) / Math.PI, 4, 90);
          e.spreadDeg = live.isFrozen ? targetSd : glide(e.spreadDeg, targetSd, 3.2, dt);

          ctx.strokeStyle = accent;
          ctx.globalAlpha = 0.34;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.arc(
            cx,
            cy,
            r,
            angOf(clamp(e.needleDeg - e.spreadDeg, -180, 180)),
            angOf(clamp(e.needleDeg + e.spreadDeg, -180, 180))
          );
          ctx.stroke();
          ctx.globalAlpha = 1;

          const a = angOf(e.needleDeg);
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, cy, 4, 0, Math.PI * 2);
          ctx.fillStyle = accent;
          ctx.fill();

          ctx.fillStyle = pal.textStrong;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(
            live.plain
              ? `Timing offset ${Math.round(spec.phaseDeg)}°`
              : `RR-resp phase ${Math.round(spec.phaseDeg)}° (+/-${Math.round(targetSd)}°)`,
            cx,
            cy - r * 0.34
          );
        } else {
          ctx.fillStyle = pal.muted;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(
            live.plain
              ? 'Appears after ~32 s of breathing'
              : 'Phase dial appears after >= 32 s breath + RR',
            cx,
            cy - r * 0.34
          );
        }
        ctx.textAlign = 'left';

        // 2-minute CPC trend with monotone spline segments & gradient fill
        const tTop = dialH + 14;
        const tH = Math.max(24, height - tTop - 18);
        const tL = 30;
        const tW = Math.max(20, width - tL - 14);

        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        ctx.strokeRect(tL, tTop, tW, tH);

        const thrY = tTop + tH - (live.lockThreshold / 100) * tH;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = pal.amber;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(tL, thrY);
        ctx.lineTo(tL + tW, thrY);
        ctx.stroke();
        ctx.restore();

        // Draw contiguous finite trend segments via traceMonotoneSpline
        const tr = e.trend;
        const tLen = tr.length;
        let segStart = -1;
        const flushRun = (startIdx: number, endIdx: number) => {
          const count = endIdx - startIdx + 1;
          if (count < 2) return;
          ensureBuf(count);
          for (let k = 0; k < count; k++) {
            const idx = startIdx + k;
            sf.xs[k] = tL + tW - (tLen - 1 - idx) * (tW / (CPC_TREND_LEN - 1));
            sf.ys[k] = tTop + tH - (clamp(tr[idx], 0, 100) / 100) * tH;
          }
          ctx.beginPath();
          ctx.moveTo(sf.xs[0], tTop + tH);
          traceMonotoneSpline(ctx, sf.xs, sf.ys, count, true);
          ctx.lineTo(sf.xs[count - 1], tTop + tH);
          ctx.closePath();
          const tg = ctx.createLinearGradient(0, tTop, 0, tTop + tH);
          tg.addColorStop(0, e.lockState.locked ? pal.amberFillTop : pal.cyanFillTop);
          tg.addColorStop(1, e.lockState.locked ? pal.amberFillBot : pal.cyanFillBot);
          ctx.fillStyle = tg;
          ctx.fill();

          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.75;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, sf.xs, sf.ys, count);
          ctx.stroke();
        };

        for (let i = 0; i <= tLen; i++) {
          const ok = i < tLen && Number.isFinite(tr[i]);
          if (ok && segStart < 0) segStart = i;
          if (!ok && segStart >= 0) {
            flushRun(segStart, i - 1);
            segStart = -1;
          }
        }

        // Hover crosshair probe on 2-min trend
        const hx = hoverRelRef.current;
        if (hx !== null && tLen > 0) {
          const pxRaw = hx * width;
          if (pxRaw >= tL && pxRaw <= tL + tW) {
            const fracFromRight = clamp((tL + tW - pxRaw) / tW, 0, 1);
            const secAgo = Math.round(fracFromRight * (CPC_TREND_LEN - 1));
            const idx = tLen - 1 - secAgo;
            if (idx >= 0 && idx < tLen && Number.isFinite(tr[idx])) {
              const v = tr[idx];
              const px = tL + tW - secAgo * (tW / (CPC_TREND_LEN - 1));
              const py = tTop + tH - (clamp(v, 0, 100) / 100) * tH;
              ctx.save();
              ctx.strokeStyle = pal.gridStrong;
              ctx.setLineDash([2, 2]);
              ctx.beginPath();
              ctx.moveTo(px, tTop);
              ctx.lineTo(px, tTop + tH);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.fillStyle = accent;
              ctx.beginPath();
              ctx.arc(px, py, 3.2, 0, Math.PI * 2);
              ctx.fill();

              const lbl = `-${secAgo}s · ${Math.round(v)}%`;
              ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
              const tw = ctx.measureText(lbl).width + 10;
              const bx = clamp(px + 6, tL + 2, tL + tW - tw - 2);
              const by = tTop + 3;
              ctx.fillStyle = pal.probeBg;
              ctx.strokeStyle = pal.probeBorder;
              ctx.fillRect(bx, by, tw, 15);
              ctx.strokeRect(bx, by, tw, 15);
              ctx.fillStyle = pal.textStrong;
              ctx.fillText(lbl, bx + 5, by + 10);
              ctx.restore();
            }
          }
        }

        ctx.fillStyle = pal.muted;
        ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText('100', 4, tTop + 8);
        ctx.fillText('0', 14, tTop + tH);
        ctx.textAlign = 'center';
        ctx.fillText(
          live.plain ? 'Sync · last 2 minutes' : `CPC · last 2 min (lock >= ${live.lockThreshold}%)`,
          tL + tW / 2,
          height - 5
        );
        ctx.textAlign = 'left';
      }
    },
    [pal]
  );

  // -------------------------------------------------------------------------
  // Audio & Unified Breath Pacer Handlers
  // -------------------------------------------------------------------------
  const handleToggleDrone = useCallback(() => {
    if (droneActive) {
      cardiopulmonaryAudio.stop();
      return;
    }
    const started = cardiopulmonaryAudio.start();
    if (!started) {
      flashNotice(
        'Master audio is muted — unmute global app audio to start Cardiopulmonary Audio.',
        'amber'
      );
    }
  }, [droneActive, flashNotice]);

  const handleToggleChime = useCallback(() => {
    if (chimeOn) {
      cardiopulmonaryAudio.setChimeArmed(false);
      return;
    }
    const ok = cardiopulmonaryAudio.setChimeArmed(true);
    if (!ok) {
      flashNotice(
        'Master audio is muted — unmute global app audio to arm the lock chime.',
        'amber'
      );
    }
  }, [chimeOn, flashNotice]);

  const handleToggleUnifiedPacer = useCallback(() => {
    if (linkedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else bridgeSnap?.onToggleRun?.();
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
    if (bridgeSnap?.onToggleRun) {
      bridgeSnap.onToggleRun();
      return;
    }
    if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [linkedPacerRunning, onStopPacer, onSetPacerRate, bridgeSnap, onOpenBreathPacer]);

  const canControlPacer = Boolean(
    onSetPacerRate ||
      onStopPacer ||
      onOpenBreathPacer ||
      bridgeSnap?.onSetRateBpm ||
      bridgeSnap?.onToggleRun
  );

  // -------------------------------------------------------------------------
  // Derived Telemetry, Honest Provenance, & Tri-Lens Copy
  // -------------------------------------------------------------------------
  const arx =
    localArx ??
    (ui.rrFresh && arxRespSplit?.ready && arxRespSplit.source !== 'NONE'
      ? arxRespSplit
      : null);

  const locked = ui.locked;
  const accent = locked
    ? isDarkMode
      ? '#fbbf24'
      : '#d97706'
    : isDarkMode
      ? '#22d3ee'
      : '#0891b2';
  const cpcText = ui.cpc === null ? '--' : ui.cpc;

  const primaryProvenance =
    ui.source !== 'NONE'
      ? resolveCpcProvenance(
          ui.source,
          hardwareConnected,
          isSimulating,
          'PRIMARY'
        )
      : undefined;

  const rateProvenance =
    ui.breathBpm !== null
      ? ui.breathIsPreliminary
        ? 'MODEL'
        : resolveCpcProvenance(ui.source, hardwareConnected, isSimulating, 'PRIMARY')
      : undefined;

  const sourceLabel = describeRespSource(ui.source, hardwareConnected, isSimulating, lens);

  const confTextClass =
    ui.confidence === 'HIGH'
      ? isDarkMode
        ? 'text-emerald-400'
        : 'text-emerald-700'
      : ui.confidence === 'MEDIUM'
        ? isDarkMode
          ? 'text-amber-300'
          : 'text-amber-700'
        : isDarkMode
          ? 'text-slate-400'
          : 'text-slate-600';

  const phaseText =
    ui.phaseDeg === null ? '--' : `${ui.phaseDeg > 0 ? '+' : ''}${ui.phaseDeg}`;
  const phaseSub =
    ui.phaseDeg === null
      ? plain
        ? 'Needs ~32 s breathing signal'
        : 'Needs >= 32 s breath + RR'
      : lens === 'INTUITIVE'
        ? ui.phaseDeg > 0
          ? 'Heart rhythm runs ahead of breath'
          : 'Heart rhythm follows breath'
        : ui.phaseDeg > 0
          ? 'RR leads respiration'
          : 'RR lags respiration';

  let coachingCue: string;
  if (ui.signalNoisy) {
    coachingCue = plain
      ? 'Beat noise is high right now. Adjust your chest strap and stay still for a few breaths while readings stabilize.'
      : 'Signal quality gate active (>20% beat artifacts or rejected epoch). Lock progression, chimes, and journal logging are paused until clean NN beats return.';
  } else if (ui.source === 'NONE') {
    coachingCue = plain
      ? 'Wear the chest strap or start the 6/min Breath Guide. Your heart-breath sync appears after about 32 seconds.'
      : 'No active respiratory reference found. Connect Polar H10 ACC or start the unified Breath Pacer (>= 32 s uniform 4 Hz overlap required).';
  } else if (ui.source === 'GLOBAL') {
    coachingCue = plain
      ? 'Showing a rough heartbeat estimate. Wear the Polar H10 chest strap or start the Breath Guide for a true heart-breath sync reading.'
      : 'Global analyzer proxy active (model estimate). Stream Polar H10 ACC or start the unified Breath Pacer for direct Welch MSC and phase consistency.';
  } else if (locked) {
    coachingCue = plain
      ? 'Your heart and breath are moving in step. Keep this same unforced pace.'
      : `Welch CPC >= ${lockThreshold}% with phase consistency R >= 50% sustained for 5 s. Maintain the current respiratory cadence.`;
  } else {
    coachingCue = plain
      ? `Breathe slowly and evenly, around 6 breaths a minute, until the loop repeats in the same path (goal ${lockThreshold}%).`
      : `Slow, regular breathing near 0.10 Hz elevates Welch coherence at f_resp (target >= ${lockThreshold}%). Phase repeatability matters more than loop orientation.`;
  }

  const logDisabledReason = isSimulating
    ? plain
      ? 'Demo mode active — saving disabled'
      : 'Simulated stream — hardware required to save'
    : !hardwareConnected
      ? plain
        ? 'Connect chest strap to save'
        : 'Hardware disconnected — Polar H10 required'
      : ui.signalNoisy
        ? plain
          ? 'Wait for steady beats before saving'
          : 'SQI gate active — wait for clean NN beats'
        : ui.source !== 'CHEST_ACC' || ui.cpc === null || ui.confidence === 'LOW'
          ? plain
            ? 'Needs a steady chest-strap breathing reading first'
            : 'Requires measured Polar H10 chest-ACC CPC with medium or high confidence'
          : plain
            ? 'Save your last 15 seconds to Calm Journal'
            : 'Save a 15 s settled hardware snapshot to Coherence Memory';

  const logToMemory = () => {
    if (!ui.canLogToMemory || isSimulating || !hardwareConnected || ui.signalNoisy) {
      flashNotice(logDisabledReason, 'amber');
      return;
    }
    const tr = engineRef.current.trend.slice(-15).filter(Number.isFinite);
    if (tr.length === 0) return;
    const settled = tr.reduce((s, v) => s + v, 0) / tr.length;
    const pacedCadence =
      ui.breathBpm !== null && ui.breathBpm >= 3.5 && ui.breathBpm <= 8.5 ? ui.breathBpm : null;
    appendCoherenceSession({
      bpm: ui.bpm || 0,
      rmssd: ui.rmssd || 0,
      coherenceScore: Math.round(settled),
      syntropyIndex: 0,
      breathCadenceBpm: pacedCadence,
      sourceMetricType: 'CPC',
      captureMode: 'settled',
      note: `Cardiopulmonary · CPC ${Math.round(settled)}% (15 s avg) · phase ${
        ui.phaseDeg ?? '--'
      }° · consistency ${ui.stability ?? '--'}% · ${ui.confidence.toLowerCase()} confidence`
    });
    setLoggedAt(Date.now());
    flashNotice(
      plain ? 'Saved snapshot to Calm Journal.' : 'Logged 15 s settled CPC snapshot to Coherence Memory.',
      'cyan'
    );
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    hoverRelRef.current = clamp((e.clientX - rect.left) / rect.width, 0, 1);
  };

  const handleCanvasPointerLeave = () => {
    hoverRelRef.current = null;
  };

  const cpTrack4 = ui.rrFresh ? diagnostics?.cardioPulmonary : undefined;
  const hasRealRespForTrack4 =
    Boolean(cpTrack4?.ready) &&
    cpTrack4!.dornhorstLagBeats > 0 &&
    (ui.accFresh || linkedPacerRunning || ui.source === 'CHEST_ACC');

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Breath & Heart Lock',
        empirical: 'Cardio-Pulmonary Phase Lock'
      }}
      subtitle={{
        intuitive: `Does your heartbeat follow your breathing? · ${locked ? 'In sync' : 'Settling in'}`,
        empirical: `Baselli ARX · Welch CPC · Phase Gauge · ${locked ? 'Locked' : 'Aligning'}`
      }}
      icon={<InfinityIcon className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />}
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
      audioOverride={{
        active: droneActive,
        onToggle: handleToggleDrone,
        onStop: () => cardiopulmonaryAudio.stop(),
        onPreempt: () => cardiopulmonaryAudio.stop(),
        profileLabel: plain
          ? 'Heart-Breath Calm Swell (144 Hz)'
          : 'Cardiopulmonary RSA Harmonic Swell (144 Hz)',
        tuningSummary:
          ui.breathBpm !== null
            ? `${(ui.breathBpm / 60).toFixed(2)} Hz · CPC ${cpcText}${ui.cpc === null ? '' : '%'}`
            : `0.10 Hz · CPC ${cpcText}${ui.cpc === null ? '' : '%'}`
      }}
      journeyValue={ui.isWarmingUp ? null : ui.cpc}
      headerContent={
        <HeaderStatusReadout
          label={plain ? 'Sync' : 'CPC'}
          value={ui.isWarmingUp ? `${Math.round(ui.warmupPct)}` : cpcText}
          unit={ui.isWarmingUp ? '% cal' : ui.cpc === null ? '' : '%'}
          accentColor={ui.isWarmingUp ? '#94a3b8' : accent}
        />
      }
      coachingPrefix={
        plain
          ? undefined
          : ui.signalNoisy
            ? 'SQI Gated'
            : locked
              ? 'Phase locked'
              : 'Aligning'
      }
      coachingAccentColor={ui.signalNoisy ? (isDarkMode ? '#fbbf24' : '#d97706') : accent}
      coachingCue={plain ? undefined : coachingCue}
    >
      {plain ? (
        <CardiopulmonaryIntuitiveBento
          cpc={ui.cpc}
          stability={ui.stability}
          phaseDeg={ui.phaseDeg}
          breathBpm={ui.breathBpm}
          locked={locked}
          lockThreshold={lockThreshold}
          isWarmingUp={ui.isWarmingUp}
          warmupSec={ui.warmupSec}
          warmupPct={ui.warmupPct}
          signalNoisy={ui.signalNoisy}
          rrFresh={ui.rrFresh}
          sourceLabel={sourceLabel}
          beatsPerBreath={cpTrack4?.ready ? cpTrack4.integerN : null}
          canControlPacer={canControlPacer}
          linkedPacerRunning={linkedPacerRunning}
          linkedRateBpm={linkedRateBpm}
          chimeOn={chimeOn}
          isFrozen={isFrozen}
          loggedAt={loggedAt}
          canLogToMemory={ui.canLogToMemory}
          statusNotice={statusNotice?.text ?? null}
          orbitCacheRef={orbitCacheRef}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onToggleUnifiedPacer={handleToggleUnifiedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onChangeLockThreshold={setLockThreshold}
          onToggleChime={handleToggleChime}
          onToggleFreeze={() => setIsFrozen(v => !v)}
          onLogToMemory={logToMemory}
          onDismissNotice={() => setStatusNotice(null)}
        />
      ) : (
        <CardiopulmonaryEmpiricalBento>
        <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Gate Banner (>20% beat artifacts or rejected epoch) */}
        {ui.signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words">
              {plain
                ? 'Beat noise detected — adjust your chest strap and stay still briefly. Phase-lock streaks and saving are paused.'
                : 'Signal quality gate active (>20% beat artifacts or rejected epoch) — lock entry, chimes, and journal logging paused until clean NN returns.'}
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {ui.effectiveArtifactRate > 0
                ? `${Math.round(ui.effectiveArtifactRate * 100)}% artifacts`
                : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Inline Status Notice (mute feedback / hardware persistence notice) */}
        {statusNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 text-[11px] font-medium leading-snug break-words ${
              statusNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-cyan-500/40 bg-cyan-950/25 text-cyan-200'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-900'
            }`}
          >
            {statusNotice.text}
          </div>
        )}

        {/* Layer 2 Action Strip: View Tabs + Lock Threshold + Unified Breath Pacer + Chime + Freeze */}
        <ModuleActionStrip
          left={
            <div
              role="tablist"
              aria-label="Cardiopulmonary visualization view"
              className={`inline-flex flex-wrap items-center p-0.5 rounded-lg border max-w-full ${
                isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
            >
              {(
                [
                  { key: 'ARX' as const, label: copy.tabArx, icon: Activity },
                  { key: 'ORBIT' as const, label: copy.tabOrbit, icon: InfinityIcon },
                  { key: 'SPECTRUM' as const, label: copy.tabSpectrum, icon: Activity },
                  { key: 'GAUGE' as const, label: copy.tabGauge, icon: Gauge }
                ] as const
              ).map(tab => {
                const Icon = tab.icon;
                const active = view === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setView(tab.key)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 text-amber-300'
                          : 'bg-white text-slate-900 shadow-sm'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon size={11} />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {canControlPacer && (
                <ActionToggleButton
                  active={linkedPacerRunning}
                  onClick={handleToggleUnifiedPacer}
                  icon={linkedPacerRunning ? <Square size={10} /> : <Wind size={11} />}
                  label={
                    linkedPacerRunning
                      ? linkedRateBpm
                        ? `${plain ? 'Guide' : 'Pacer'} ${linkedRateBpm.toFixed(1)}/m`
                        : plain
                          ? 'Stop Guide'
                          : 'Stop Pacer'
                      : plain
                        ? '6/m Guide'
                        : 'Pace 6.0/m'
                  }
                  title={
                    linkedPacerRunning
                      ? 'Stop the unified central Breath Pacer'
                      : 'Start the unified central Breath Pacer at 6.0 breaths/min (0.10 Hz)'
                  }
                  accent="emerald"
                  isDarkMode={isDarkMode}
                />
              )}
              <ActionRangeControl
                label={plain ? 'Sync goal' : 'Lock'}
                value={lockThreshold}
                min={45}
                max={85}
                step={5}
                valueLabel={`${lockThreshold}%`}
                onChange={setLockThreshold}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={chimeOn}
                onClick={handleToggleChime}
                icon={chimeOn ? <Bell size={11} /> : <BellOff size={11} />}
                label={chimeOn ? 'Chime on' : 'Chime off'}
                title={
                  plain
                    ? 'Soft chime when you get in sync (off by default)'
                    : 'Soft harmonic chime on 5 s confirmed lock (off by default)'
                }
                accent="violet"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={() => setIsFrozen(v => !v)}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : plain ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </div>
          }
        />

        {/* Provenance, Confidence, & ARX Status Strip (Zero Truncation) */}
        <div
          className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums min-w-0 ${
            isDarkMode ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          <span className={confTextClass}>
            {plain
              ? ui.confidence === 'NONE'
                ? 'Warming up'
                : `Reading is ${
                    ui.confidence === 'HIGH'
                      ? 'solid'
                      : ui.confidence === 'MEDIUM'
                        ? 'fair'
                        : 'preliminary'
                  }`
              : ui.confidence === 'NONE'
                ? 'AWAITING 32 s'
                : `${ui.confidence} CONFIDENCE`}
            {!plain && ui.segments > 0 ? ` · ${ui.segments} seg` : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span className="break-words">
            {plain ? 'Breathing from' : 'Source'}: {sourceLabel}
          </span>
          {isSimulating && (
            <>
              <span aria-hidden="true">·</span>
              <span className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}>
                {plain ? 'Demo mode (not saved)' : 'SIMULATED MODEL'}
              </span>
            </>
          )}
          {arx?.ready && (
            <>
              <span aria-hidden="true">·</span>
              <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                {plain ? 'Breath-linked' : 'Resp-Coherent'} {Math.round(arx.respSharePct)}% (LF{' '}
                {Math.round(arx.lfRespSharePct)}%)
              </span>
              {arx.slowBreathMasqueradeFlag && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}>
                    {plain
                      ? 'Slow breathing creating calm low waves (not stress)'
                      : 'Slow-Breath LF Entrainment (not sympathetic stress)'}
                  </span>
                </>
              )}
              {arx.gatingWindow === 'EARLY_EXPIRATION_PEAK' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>
                    {plain ? 'Exhale calming peak' : 'Early-Expiration Baroreflex Peak'}
                  </span>
                </>
              )}
            </>
          )}
        </div>

        {/* Explicit Warmup Strip during first 32 s Welch buffer fill */}
        {ui.isWarmingUp && (
          <div className="flex flex-col gap-1 min-w-0">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
                isDarkMode ? 'text-slate-400' : 'text-slate-600'
              }`}
            >
              <span>
                {plain
                  ? `Gathering smooth breathing cycles (${Math.round(ui.warmupSec)}s of 32s)...`
                  : `Welch MSC warmup: ${Math.round(ui.warmupSec)} / 32 s (requires >= 3 segments)`}
              </span>
              <span>{Math.round(ui.warmupPct)}%</span>
            </div>
            <div
              className={`w-full h-1.5 rounded-full overflow-hidden ${
                isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
              }`}
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600'
                }`}
                style={{ width: `${Math.round(ui.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Single Unified 60 fps Superfluid Canvas Stage */}
        <div
          onPointerMove={handleCanvasPointerMove}
          onPointerLeave={handleCanvasPointerLeave}
          className={`w-full h-60 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Cardio-pulmonary ARX respiratory split, breath and RR phase orbit, coupling spectrum and phase gauge"
          />
        </div>

        {/* Primary Telemetry Readouts with Honest Provenance */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 min-w-0">
          <MetricReadout
            label={copy.cpc}
            value={cpcText}
            unit={ui.cpc === null ? undefined : '%'}
            provenance={primaryProvenance}
            sublabel={
              ui.isWarmingUp
                ? plain
                  ? `Ready in ${Math.max(1, Math.ceil(32 - ui.warmupSec))}s`
                  : `Warming up (${Math.max(1, Math.ceil(32 - ui.warmupSec))} s)`
                : copy.cpcSub
            }
            accentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.stability}
            value={ui.stability === null ? '--' : ui.stability}
            unit={ui.stability === null ? undefined : '%'}
            provenance={ui.stability !== null ? primaryProvenance : undefined}
            sublabel={copy.stabilitySub}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.phase}
            value={phaseText}
            unit={ui.phaseDeg === null ? undefined : '°'}
            provenance={ui.phaseDeg !== null ? primaryProvenance : undefined}
            sublabel={phaseSub}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.rate}
            value={ui.breathBpm === null ? '--' : ui.breathBpm}
            unit={ui.breathBpm === null ? undefined : '/min'}
            provenance={rateProvenance}
            sublabel={
              ui.breathIsPreliminary
                ? plain
                  ? 'early estimate (settling)'
                  : ui.source === 'PACER' || linkedPacerRunning
                    ? 'pacer target · warming up'
                    : 'preliminary · warming up'
                : ui.hfcLfc !== null
                  ? plain
                    ? 'breaths a minute'
                    : `HFC/LFC ${ui.hfcLfc}`
                  : ui.rrFresh && ui.meanRrMs > 0
                    ? plain
                      ? 'breaths a minute'
                      : `RR ${ui.meanRrMs} ms`
                    : plain
                      ? 'waiting for heartbeats'
                      : 'Awaiting live RR'
            }
            accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Track 4: Galletly-Larsen n:1 Locking + Dornhorst Pulmonary Hydraulic Capacitance Lag */}
        {cpTrack4 && (
          <div
            className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums min-w-0 ${
              isDarkMode
                ? 'bg-slate-900/45 border-slate-800 text-slate-300'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <span className="break-words">
              <strong className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                {plain
                  ? 'Heartbeats per breath'
                  : `Galletly-Larsen ${cpTrack4.lockingRatioLabel} Lock`}
                :
              </strong>{' '}
              {cpTrack4.ready
                ? plain
                  ? `${cpTrack4.integerN} beats per breath (${Math.round(cpTrack4.phaseLockIndex * 100)}% steady)`
                  : `${Math.round(cpTrack4.phaseLockIndex * 100)}% (n = ${cpTrack4.integerN}:1)`
                : 'Warming up...'}{' '}
              <span
                className={`text-[9px] uppercase tracking-wider ${
                  isDarkMode ? 'text-amber-400/80' : 'text-amber-700'
                }`}
              >
                [Exploratory]
              </span>
            </span>
            <span className={`break-words ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              {plain ? 'Breath-to-heart delay' : 'Dornhorst Hydraulic Lag'}:{' '}
              {hasRealRespForTrack4 ? (
                <>
                  <strong
                    className={
                      cpTrack4.dornhorstLagBeats >= 1.8 && cpTrack4.dornhorstLagBeats <= 3.5
                        ? isDarkMode
                          ? 'text-emerald-400'
                          : 'text-emerald-700'
                        : isDarkMode
                          ? 'text-amber-400'
                          : 'text-amber-700'
                    }
                  >
                    {cpTrack4.dornhorstLagBeats.toFixed(1)} beats (
                    {cpTrack4.dornhorstLagSec.toFixed(1)} s)
                  </strong>{' '}
                  (
                  {cpTrack4.dornhorstLagBeats >= 1.8 && cpTrack4.dornhorstLagBeats <= 3.5
                    ? plain
                      ? 'typical 2-3 beat range'
                      : '2-3 beat pulmonary capacitance normal'
                    : plain
                      ? 'shifted response timing'
                      : 'shifted transit lag'}
                  ){' '}
                  <span
                    className={`text-[9px] uppercase tracking-wider ${
                      isDarkMode ? 'text-cyan-400/80' : 'text-cyan-700'
                    }`}
                  >
                    [{isSimulating ? 'Sim Model' : 'Model'}]
                  </span>
                </>
              ) : (
                <>
                  <strong className={isDarkMode ? 'text-slate-500' : 'text-slate-500'}>--</strong> (
                  {plain ? 'Needs live breathing input' : 'No live breath sensor'})
                </>
              )}
            </span>
          </div>
        )}

        {/* Hardware-Only Coherence Memory Logging Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <span
            className={`text-[10px] font-mono leading-snug break-words ${
              isDarkMode ? 'text-slate-500' : 'text-slate-600'
            }`}
          >
            {isSimulating
              ? plain
                ? 'Demo mode active — snapshots only save from a connected Polar H10 strap.'
                : 'Simulated stream — Coherence Memory persistence disabled (real hardware only).'
              : !hardwareConnected
                ? plain
                  ? 'Connect your Polar H10 chest strap to save snapshots.'
                  : 'Hardware offline — connect Polar H10 ACC to record settled CPC snapshots.'
                : ui.source === 'PACER'
                  ? plain
                    ? 'Using Breath Pacer reference (model) — chest strap ACC needed to save.'
                    : 'Pacer-referenced CPC (Model) — measured chest ACC required for journal capture.'
                  : ''}
          </span>
          <ActionToggleButton
            active={loggedAt !== null}
            onClick={logToMemory}
            disabled={!ui.canLogToMemory}
            icon={loggedAt !== null ? <Check size={11} /> : <BookmarkPlus size={11} />}
            label={
              loggedAt !== null
                ? plain
                  ? 'Saved · save again'
                  : 'Logged · log again'
                : plain
                  ? 'Save to Calm Journal'
                  : 'Log to Coherence Memory'
            }
            title={logDisabledReason}
            accent="emerald"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          laymanTitle="Do your heart and breath move together?"
          laymanBody="Each breath in gently speeds your heart up, and each breath out slows it down. This instrument watches your chest rise and fall (or your guided breathing pace) and checks how closely your heartbeat follows. Slow, even breathing around 6 breaths a minute usually brings them into step."
          laymanTakeaway="Look for a smooth loop that repeats in the same path and a sync score that holds steady above your goal."
          classicalTitle="Cardiopulmonary Coupling (Welch MSC & Baselli ARX Split)"
          classicalBody="Chest accelerometer respiration (or an actively running Breath Pacer target when ACC is absent) and beat-to-beat RR are resampled onto a uniform 4 Hz grid, zero-phase bandpassed (0.05-0.50 Hz), and analyzed over a 60 s Welch window (16 s Hann segments, 50% overlap, >= 3 segments). CPC applies Benignus finite-sample bias adjustment to MSC at f_resp; phase consistency R is the circular mean resultant length across segments. Only live connected Polar H10 chest-ACC readings are tagged Measured; simulated and pacer-referenced waves are explicitly tagged Model."
          classicalFormula="C_xy(f) = |S_xy(f)|^2 / (S_xx(f) * S_yy(f)) - (1 - C_raw)^2 / K_eff,   R = |<e^{i phi_k}>|"
          frontierTitle="Cardiorespiratory Phase Entrainment"
          frontierBody="Persistent phase-locking between respiratory drive and sinoatrial timing reflects coupling onto a shared low-dimensional cardiorespiratory attractor. Stability of the phase offset across cycles (R -> 1) and high respiration-coherent partial power S_t/r(f) mark coherent autonomic entrainment."
          frontierCitation="Thomas et al. (2005) Sleep; Baselli et al. (1994) Med Biol Eng Comput — Cardiopulmonary Coupling & ARX Decomposition"
          isDarkMode={isDarkMode}
        />
      </div>
        </CardiopulmonaryEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
