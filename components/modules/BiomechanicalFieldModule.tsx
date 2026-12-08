import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Move,
  Compass,
  Volume2,
  VolumeX,
  RotateCcw,
  Play,
  Square,
  Wind,
  AlertTriangle,
  Award
} from 'lucide-react';
import { BreathPhase, GaitMetrics, SomaticMetrics } from '../../types';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import {
  SpectrumFluid,
  WaveformFluid,
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  BiomechanicsTracker,
  BiomechSnapshot,
  RawAccSample,
  StillnessSessionRecord,
  appendStillnessSession,
  loadStillnessSessions
} from '../../services/biomechanicsTracker';
import {
  BIOMECH_BREATH_WARMUP_SEC,
  BIOMECH_DRIFT_COOLDOWN_MS,
  BIOMECH_DRIFT_HOLD_MS,
  BIOMECH_SWAY_FS,
  BIOMECH_SWAY_WARMUP_SEC,
  EMPTY_SWAY_SPECTRUM,
  PersistBlockReason,
  SwaySpectrumResult,
  canPersistStillnessSession,
  computePacedBreathSignedLevel,
  computeStillnessHalo,
  computeStillnessSessionScore,
  computeSwaySpectrum,
  describeAccSource,
  detectAccBufferTransition,
  evaluateBiomechanicalQuality,
  resolveAccProvenance,
  resolveHardwareConnected,
  sampleTimestampedSeriesAtAge,
  stepEllipseAngle,
  summarizeStillnessLedger
} from '../../services/biomechanicalDsp';
import { biomechanicalAudio } from '../../services/biomechanicalAudio';

interface AccSummary {
  total: number;
  x: number;
  y: number;
  z: number;
  swayFreq: number;
  mechResp: number;
  contractility: number;
}

interface BiomechanicalFieldModuleProps {
  id: string;
  index: number;
  /** Raw chest ACC stream (preferred). */
  accBuffer?: React.MutableRefObject<RawAccSample[]>;
  gait?: GaitMetrics;
  postureAngle: number;
  microTremor?: number;
  somaticMetrics?: SomaticMetrics;
  accData?: AccSummary;
  isSimulating?: boolean;
  isConnected?: boolean;
  /** Optional Gold Standard SQI, chest respiration & unified Breath Pacer linkage props. */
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

type FieldView = 'POSTURE' | 'BREATH' | 'SWAY';

interface SessionAccumulator {
  targetSec: number;
  activeSec: number;
  validTicks: number;
  rejectedTicks: number;
  stillTicks: number;
  holdTicks: number;
  contaminated: boolean;
  areas: number[];
  rates: number[];
  regs: number[];
  tremors: number[];
}

interface LastSessionView {
  record: StillnessSessionRecord;
  persisted: boolean;
  blockReason: PersistBlockReason;
}

interface VisualCache {
  packetId: number;
  lastPacketWallMs: number;
  latestT: number;
  breathTimes: Float64Array;
  breathSmoothed: Float64Array;
  breathMaxAbs: number;
  breathPeaks: number[];
  trailRoll: Float64Array;
  trailPitch: Float64Array;
  swayRoll: Float64Array;
  swayPitch: Float64Array;
  /** 60 s (300-sample @ 5 Hz) history for respiration-orthogonalized Hann slow-sway PSD. */
  swayLongRoll: number[];
  swayLongPitch: number[];
  swayLongBreath: number[];
  swayBrLp1: number;
  swayBrLp2: number;
  swaySpectrum: SwaySpectrumResult;
}

const EMPTY_VISUAL_CACHE = (): VisualCache => ({
  packetId: 0,
  lastPacketWallMs: 0,
  latestT: 0,
  breathTimes: new Float64Array(0),
  breathSmoothed: new Float64Array(0),
  breathMaxAbs: 0.002,
  breathPeaks: [],
  trailRoll: new Float64Array(0),
  trailPitch: new Float64Array(0),
  swayRoll: new Float64Array(0),
  swayPitch: new Float64Array(0),
  swayLongRoll: [],
  swayLongPitch: [],
  swayLongBreath: [],
  swayBrLp1: 0,
  swayBrLp2: 0,
  swaySpectrum: EMPTY_SWAY_SPECTRUM
});

const BREATH_WINDOW_SEC = 30;
const BREATH_FLUID_COLS = 181; // 6 cols/sec over 30 s for silky 60 fps scrolling
const BREATH_CONVEYOR_LAG_SEC = 0.2; // 200 ms real-data buffer so 10 Hz ingest scrolls with exact C0 continuity
const SWAY_LONG_CAP = BIOMECH_SWAY_FS * 60; // 60 s @ 5 Hz = 300 samples
const RESONANCE_PACE_BPM = 6.0;
const RESONANCE_INHALE_FRAC = 0.42;

const fmtSigned = (v: number, d = 1): string => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;

const fmtCountdown = (sec: number): string => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const LENS_COPY: Record<
  'INTUITIVE' | 'CLASSICAL',
  {
    tilt: string;
    breath: string;
    sway: string;
    tremor: string;
    tabPosture: string;
    tabBreath: string;
    tabSway: string;
    settling: string;
    moving: string;
    stillnessTitle: string;
  }
> = {
  INTUITIVE: {
    tilt: 'Posture',
    breath: 'Breathing',
    sway: 'Body Sway',
    tremor: 'Micro-shake',
    tabPosture: 'Posture',
    tabBreath: 'Breathing',
    tabSway: 'Sway',
    settling: 'Getting a read...',
    moving: 'You moved, so breathing and sway are paused until you settle.',
    stillnessTitle: 'Quiet stillness hold'
  },
  CLASSICAL: {
    tilt: 'Tilt Delta',
    breath: 'Chest-Wall Resp',
    sway: 'Sway Area (95%)',
    tremor: 'Tremor 4-12 Hz',
    tabPosture: 'Posture',
    tabBreath: 'Breath Tide',
    tabSway: 'Sway Map',
    settling: 'Settling (low confidence)',
    moving: 'Gross motion > 40 mG: breath and sway estimates gated.',
    stillnessTitle: 'Stillness session'
  }
};

/**
 * Draw a smooth quadratic curve through pre-smoothed 2D coordinates so
 * 5 Hz posture trails and slow sway paths never look polygonal at 60 fps.
 */
function traceSmooth2DPath(
  ctx: CanvasRenderingContext2D,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  count: number,
  mapX: (v: number) => number,
  mapY: (v: number) => number
): void {
  if (count <= 0) return;
  const x0 = mapX(xs[0]);
  const y0 = mapY(ys[0]);
  ctx.moveTo(x0, y0);
  if (count === 1) return;
  if (count === 2) {
    ctx.lineTo(mapX(xs[1]), mapY(ys[1]));
    return;
  }
  for (let i = 1; i < count - 1; i++) {
    const cx = mapX(xs[i]);
    const cy = mapY(ys[i]);
    const nx = mapX(xs[i + 1]);
    const ny = mapY(ys[i + 1]);
    ctx.quadraticCurveTo(cx, cy, (cx + nx) * 0.5, (cy + ny) * 0.5);
  }
  ctx.lineTo(mapX(xs[count - 1]), mapY(ys[count - 1]));
}

/**
 * Thoracic Biomechanics, Posture & Sway.
 * 9-Pillar Gold Standard implementation:
 * - Focus Theater visibility gating (`isHidden`) pausing intervals, rAF & audio
 * - 60 fps fluid CanvasStage visuals (WaveformFluid, SpectrumFluid, smoothGaussian1D,
 *   traceMonotoneSpline, frame-rate independent glide & pi-wrapped ellipse orientation)
 * - Empty-buffer / mode-switch / staleness reset + explicit warmup & SQI protection
 * - Real-hardware-only stillness ledger persistence (demo/disconnected sessions never saved)
 * - Single unified Breath Pacer linkage via breathSessionBridge + optional props
 * - Opt-in native Posture Horizon Drone & Chimes with strict AudioArbiter mute hygiene
 * - Honest ACC provenance & full Intuitive / Empirical / Frontier tri-lens parity
 */
export const BiomechanicalFieldModule: React.FC<BiomechanicalFieldModuleProps> = ({
  accBuffer,
  gait: _gait,
  postureAngle: _postureAngle,
  microTremor: _microTremor,
  somaticMetrics: _somaticMetrics,
  accData: _accData,
  isSimulating = false,
  isConnected,
  epochRejected = false,
  artifactRate = 0,
  chestRespBpm,
  pacerState,
  isPacerRunning,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;

  const isIntuitive = globalLens === 'INTUITIVE';
  const lens: 'INTUITIVE' | 'CLASSICAL' = isIntuitive ? 'INTUITIVE' : 'CLASSICAL';
  const copy = LENS_COPY[lens];

  const dockedPacer = useDockedBreathSnapshot();
  const pacerActive = Boolean(isPacerRunning ?? dockedPacer?.isRunning);
  const pacerRateBpm =
    dockedPacer?.rateBpm && Number.isFinite(dockedPacer.rateBpm)
      ? dockedPacer.rateBpm
      : RESONANCE_PACE_BPM;
  const pacerPhaseLabel = pacerState?.phase ?? dockedPacer?.phaseLabel ?? '';

  const [view, setView] = useState<FieldView>('POSTURE');
  const [toleranceDeg, setToleranceDeg] = useState<number>(8);
  const [droneActive, setDroneActive] = useState<boolean>(() => biomechanicalAudio.isDroneActive());
  const [cuesArmed, setCuesArmed] = useState<boolean>(() => biomechanicalAudio.isCuesArmed());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [snap, setSnap] = useState<BiomechSnapshot | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [swaySpecMeta, setSwaySpecMeta] = useState<{
    peakHz: number | null;
    mayerBandFraction: number;
    confident: boolean;
  }>({ peakHz: null, mayerBandFraction: 0, confident: false });
  const [sessionLenMin, setSessionLenMin] = useState<number>(2);
  const [sessionRemaining, setSessionRemaining] = useState<number | null>(null);
  const [sessionPausedBySqi, setSessionPausedBySqi] = useState<boolean>(false);
  const [ledger, setLedger] = useState<StillnessSessionRecord[]>(() => loadStillnessSessions());
  const [lastResult, setLastResult] = useState<LastSessionView | null>(null);

  const ledgerSummary = useMemo(() => summarizeStillnessLedger(ledger), [ledger]);
  const baseline = ledgerSummary.baselineSwayDeg2;

  // Refs synced cleanly for 60 fps canvas & interval loop without tearing down callbacks
  const trackerRef = useRef<BiomechanicsTracker>(new BiomechanicsTracker());
  const visualCacheRef = useRef<VisualCache>(EMPTY_VISUAL_CACHE());
  const breathFluidRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: BREATH_FLUID_COLS, windowSec: BREATH_WINDOW_SEC, omega: 12 })
  );
  const swaySpecFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 6.5, floor: 0 }));
  const pacerHistoryRef = useRef<{ tWall: number; v: number }[]>([]);

  const lastSampleTRef = useRef<number | null>(null);
  const hadSamplesRef = useRef<boolean>(false);
  const lastSampleWallMsRef = useRef<number>(0);
  const prevStreamModeRef = useRef<string>(`${Boolean(isSimulating)}:${String(isConnected)}`);

  const sessionRef = useRef<SessionAccumulator | null>(null);
  const baselineRef = useRef<number | null>(baseline);
  baselineRef.current = baseline;
  const toleranceRef = useRef<number>(toleranceDeg);
  toleranceRef.current = toleranceDeg;
  const isSimulatingRef = useRef<boolean>(isSimulating);
  isSimulatingRef.current = isSimulating;
  const isConnectedRef = useRef<boolean | undefined>(isConnected);
  isConnectedRef.current = isConnected;
  const epochRejectedRef = useRef<boolean>(epochRejected);
  epochRejectedRef.current = epochRejected;
  const artifactRateRef = useRef<number>(artifactRate);
  artifactRateRef.current = artifactRate;
  const pacerActiveRef = useRef<boolean>(pacerActive);
  pacerActiveRef.current = pacerActive;
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const dockedPacerRef = useRef(dockedPacer);
  dockedPacerRef.current = dockedPacer;
  const driftStartRef = useRef<number | null>(null);
  const lastDriftCueRef = useRef<number>(0);
  const audioNoticeTimerRef = useRef<number | null>(null);
  const lastScrollWallMsRef = useRef<number>(0);

  // Smooth 60 fps spring-glided animation state (zero frame-rate dependence)
  const animRef = useRef({
    pitch: 0,
    roll: 0,
    tilt: 0,
    breathScale: 0.002,
    swayScale: 1.0,
    ellipseA: 0,
    ellipseB: 0,
    ellipseAngle: 0,
    ellipseCx: 0,
    ellipseCy: 0,
    baseR: 0,
    pulsePhase: 0,
    posePrimed: false,
    ellipsePrimed: false
  });

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => {
      setAudioNotice(null);
      audioNoticeTimerRef.current = null;
    }, 4500);
  }, []);

  const resetAllCaches = useCallback((clearReference: boolean) => {
    if (clearReference) {
      trackerRef.current.clearReference();
    }
    trackerRef.current.reset();
    visualCacheRef.current = EMPTY_VISUAL_CACHE();
    breathFluidRef.current.reset();
    swaySpecFluidRef.current.reset();
    pacerHistoryRef.current = [];
    lastSampleTRef.current = null;
    hadSamplesRef.current = false;
    lastSampleWallMsRef.current = 0;
    lastScrollWallMsRef.current = 0;
    driftStartRef.current = null;
    animRef.current = {
      pitch: 0,
      roll: 0,
      tilt: 0,
      breathScale: 0.002,
      swayScale: 1.0,
      ellipseA: 0,
      ellipseB: 0,
      ellipseAngle: 0,
      ellipseCx: 0,
      ellipseCy: 0,
      baseR: 0,
      pulsePhase: 0,
      posePrimed: false,
      ellipsePrimed: false
    };
    setSnap(null);
    setIsStale(false);
    setSwaySpecMeta({ peakHz: null, mayerBandFraction: 0, confident: false });
  }, []);

  // Subscribe to opt-in audio engine (zero UI desync when global mute or arbiter preempts)
  useEffect(() => {
    const unsubDrone = biomechanicalAudio.subscribeDrone(setDroneActive);
    const unsubCues = biomechanicalAudio.subscribeCues(setCuesArmed);
    return () => {
      unsubDrone();
      unsubCues();
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
      }
      biomechanicalAudio.pauseForVisibility();
    };
  }, []);

  // Pause audio cleanly whenever hidden (minimized outside Focus Theater) or powered off
  useEffect(() => {
    if (isHidden || !props.isPowered) {
      biomechanicalAudio.pauseForVisibility();
    }
  }, [isHidden, props.isPowered]);

  // Cancel active stillness session if powered off so no orphaned timer persists
  useEffect(() => {
    if (!props.isPowered && sessionRef.current) {
      sessionRef.current = null;
      setSessionRemaining(null);
      setSessionPausedBySqi(false);
    }
  }, [props.isPowered]);

  // Reset cached stream state immediately on disconnect or simulator <-> hardware transition
  useEffect(() => {
    const modeSig = `${Boolean(isSimulating)}:${String(isConnected)}`;
    const modeChanged = modeSig !== prevStreamModeRef.current;
    prevStreamModeRef.current = modeSig;

    if (sessionRef.current && (!resolveHardwareConnected(isConnected, isSimulating) || modeChanged)) {
      sessionRef.current.contaminated = true;
    }

    if ((isConnected === false && !isSimulating) || modeChanged) {
      resetAllCaches(true);
    }
  }, [isConnected, isSimulating, resetAllCaches]);

  const finishSession = useCallback((acc: SessionAccumulator, completed: boolean) => {
    sessionRef.current = null;
    setSessionRemaining(null);
    setSessionPausedBySqi(false);

    const computed = computeStillnessSessionScore({
      activeDurationSec: acc.activeSec,
      validTicks: acc.validTicks,
      stillTicks: acc.stillTicks,
      holdTicks: acc.holdTicks,
      areas: acc.areas,
      rates: acc.rates,
      regs: acc.regs,
      tremors: acc.tremors,
      baselineSwayDeg2: baselineRef.current
    });
    if (!computed) return;

    const totalTicks = acc.validTicks + acc.rejectedTicks;
    const rejectedTickFrac = totalTicks > 0 ? acc.rejectedTicks / totalTicks : 0;
    const gate = canPersistStillnessSession({
      isConnected: isConnectedRef.current,
      isSimulating: isSimulatingRef.current,
      contaminated: acc.contaminated,
      validTicks: acc.validTicks,
      rejectedTickFrac
    });

    if (gate.allowed) {
      const next = appendStillnessSession(computed);
      setLedger(next);
      setLastResult({
        record: next[0],
        persisted: true,
        blockReason: 'REAL_HARDWARE'
      });
    } else {
      setLastResult({
        record: {
          ...computed,
          id: `ephemeral-${Date.now()}`,
          timestamp: Date.now()
        },
        persisted: false,
        blockReason: gate.reason
      });
    }

    if (completed) {
      biomechanicalAudio.playCue('crystal', 528, 0.42);
    }
  }, []);

  // Ingest + pre-cached DSP analysis loop (strictly paused when isHidden || !isPowered)
  useEffect(() => {
    if (isHidden || !props.isPowered) return;
    const tracker = trackerRef.current;
    let ticks = 0;

    const refreshBreathCache = (nowWallMs: number) => {
      const cache = visualCacheRef.current;
      const nB = tracker.breathScalar.length;
      if (nB >= 2) {
        const rawB = new Float64Array(nB);
        const rawT = new Float64Array(nB);
        let mx = 0.0004;
        for (let i = 0; i < nB; i++) {
          const v = tracker.breathScalar.get(i);
          rawB[i] = v;
          rawT[i] = tracker.breathTime.get(i);
          const av = Math.abs(v);
          if (av > mx) mx = av;
        }
        cache.breathSmoothed = smoothGaussian1D(rawB, 2.2);
        cache.breathTimes = rawT;
        cache.breathMaxAbs = mx;
      } else {
        cache.breathSmoothed = new Float64Array(0);
        cache.breathTimes = new Float64Array(0);
        cache.breathMaxAbs = 0.002;
      }
      cache.latestT = tracker.latestT;
      cache.packetId += 1;
      cache.lastPacketWallMs = nowWallMs;
    };

    const appendSwayLongSample = () => {
      const cache = visualCacheRef.current;
      const nSw = tracker.swayPathRoll.length;
      if (nSw === 0) return;
      const rVal = tracker.swayPathRoll.get(nSw - 1);
      const pVal = tracker.swayPathPitch.get(nSw - 1);
      const nB = tracker.breathScalar.length;
      const bInst = nB > 0 ? tracker.breathScalar.get(nB - 1) : 0;
      // 2-pole 0.15 Hz low-pass at 5 Hz (dt = 0.2 s) matching slow-sway filter
      const alphaS = 1 - Math.exp(-2 * Math.PI * 0.15 * 0.2);
      cache.swayBrLp1 += alphaS * (bInst - cache.swayBrLp1);
      cache.swayBrLp2 += alphaS * (cache.swayBrLp1 - cache.swayBrLp2);

      cache.swayLongRoll.push(rVal);
      cache.swayLongPitch.push(pVal);
      cache.swayLongBreath.push(cache.swayBrLp2);
      if (cache.swayLongRoll.length > SWAY_LONG_CAP) {
        cache.swayLongRoll.shift();
        cache.swayLongPitch.shift();
        cache.swayLongBreath.shift();
      }
    };

    const rebuildPostureAndSwayCache = (s: BiomechSnapshot) => {
      const cache = visualCacheRef.current;
      cache.breathPeaks = tracker.breathPeakTimes.slice();

      const nTr = tracker.trailRoll.length;
      if (nTr >= 2) {
        const rArr = new Float64Array(nTr);
        const pArr = new Float64Array(nTr);
        for (let i = 0; i < nTr; i++) {
          rArr[i] = tracker.trailRoll.get(i);
          pArr[i] = tracker.trailPitch.get(i);
        }
        cache.trailRoll = smoothGaussian1D(rArr, 1.1);
        cache.trailPitch = smoothGaussian1D(pArr, 1.1);
      } else {
        cache.trailRoll = new Float64Array(0);
        cache.trailPitch = new Float64Array(0);
      }

      const nSw = tracker.swayPathRoll.length;
      if (nSw >= 2) {
        const sr = new Float64Array(nSw);
        const sp = new Float64Array(nSw);
        for (let i = 0; i < nSw; i++) {
          sr[i] = tracker.swayPathRoll.get(i);
          sp[i] = tracker.swayPathPitch.get(i);
        }
        cache.swayRoll = smoothGaussian1D(sr, 1.2);
        cache.swayPitch = smoothGaussian1D(sp, 1.2);
        const spec = computeSwaySpectrum(
          cache.swayLongPitch.length >= nSw ? cache.swayLongPitch : sp,
          cache.swayLongRoll.length >= nSw ? cache.swayLongRoll : sr,
          BIOMECH_SWAY_FS,
          s.sway.ellipse?.angle ?? 0,
          cache.swayLongBreath.length >= nSw ? cache.swayLongBreath : null
        );
        cache.swaySpectrum = spec;
        setSwaySpecMeta(prev =>
          prev.peakHz === spec.peakHz &&
          Math.abs(prev.mayerBandFraction - spec.mayerBandFraction) < 0.01 &&
          prev.confident === spec.confident
            ? prev
            : {
                peakHz: spec.peakHz,
                mayerBandFraction: spec.mayerBandFraction,
                confident: spec.confident
              }
        );
      } else {
        cache.swayRoll = new Float64Array(0);
        cache.swayPitch = new Float64Array(0);
        cache.swaySpectrum = EMPTY_SWAY_SPECTRUM;
      }
    };

    const iv = window.setInterval(() => {
      const nowWall = Date.now();
      const buf = accBuffer?.current;

      // Record unified Breath Pacer visual reference level when pacer is active
      if (pacerActiveRef.current) {
        const ps = pacerStateRef.current;
        const dp = dockedPacerRef.current;
        const signed = ps
          ? computePacedBreathSignedLevel(ps.phase, ps.progress)
          : dp
            ? computePacedBreathSignedLevel(dp.phaseLabel, dp.progress)
            : 0;
        const hist = pacerHistoryRef.current;
        hist.push({ tWall: nowWall, v: signed });
        const cutoff = nowWall - (BREATH_WINDOW_SEC + 2) * 1000;
        while (hist.length > 0 && hist[0].tWall < cutoff) hist.shift();
      } else if (pacerHistoryRef.current.length > 0) {
        pacerHistoryRef.current = [];
      }

      const transition = detectAccBufferTransition({
        buffer: buf,
        prevLastT: lastSampleTRef.current,
        hadSamples: hadSamplesRef.current,
        lastSampleWallMs: lastSampleWallMsRef.current,
        nowWallMs: nowWall,
        modeChanged: false
      });

      if (
        transition === 'EMPTY_RESET' ||
        transition === 'BACKWARDS_RESET' ||
        transition === 'GAP_RESET'
      ) {
        resetAllCaches(false);
        if (sessionRef.current && transition === 'EMPTY_RESET') {
          sessionRef.current.contaminated = true;
        }
        return;
      }

      if (transition === 'STALE') {
        setIsStale(true);
        return;
      }

      let ingested = 0;
      if (transition === 'NEW_SAMPLES' && buf && buf.length > 0) {
        ingested = tracker.ingest(buf);
        const newestT = buf[buf.length - 1].t;
        if (Number.isFinite(newestT)) lastSampleTRef.current = newestT;
        if (ingested > 0) {
          hadSamplesRef.current = true;
          lastSampleWallMsRef.current = nowWall;
          setIsStale(false);
          refreshBreathCache(nowWall);
        }
      }

      ticks += 1;
      if (ingested > 0 && ticks % 2 === 0) {
        appendSwayLongSample();
      }
      if (ticks % 5 !== 0) return; // Analyze & refresh posture/sway UI at 2 Hz

      const s = tracker.analyze();
      setSnap(s);
      rebuildPostureAndSwayCache(s);

      const qualityNow = evaluateBiomechanicalQuality({
        epochRejected: epochRejectedRef.current,
        artifactRate: artifactRateRef.current,
        hasData: s.hasData,
        isStale: false,
        seconds: s.seconds,
        moving: s.moving,
        motionMg: s.motionMg,
        fsRaw: s.fsRaw,
        referenced: s.referenced,
        breathRateBpm: s.breath.rateBpm,
        breathConfidence: s.breath.confidence,
        swayAreaDeg2: s.sway.areaDeg2,
        swayConfidence: s.sway.confidence,
        tremorMg: s.tremorMg,
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current
      });

      // Update continuous Horizon Drone smoothly
      biomechanicalAudio.update({
        postureReady: qualityNow.postureReady,
        tiltDeg: s.tiltDeg,
        rollDeg: s.rollDeg,
        toleranceDeg: toleranceRef.current,
        moving: s.moving,
        sqiDegraded: qualityNow.sqiDegraded
      });

      // Posture drift chime (>= 3 s sustained lean beyond tolerance while still & clean)
      const drifting =
        qualityNow.postureReady &&
        !s.moving &&
        !qualityNow.sqiDegraded &&
        s.tiltDeg > toleranceRef.current;
      if (drifting) {
        if (driftStartRef.current === null) {
          driftStartRef.current = nowWall;
        } else if (
          nowWall - driftStartRef.current >= BIOMECH_DRIFT_HOLD_MS &&
          nowWall - lastDriftCueRef.current >= BIOMECH_DRIFT_COOLDOWN_MS
        ) {
          lastDriftCueRef.current = nowWall;
          biomechanicalAudio.playCue('release', 396, 0.48);
        }
      } else {
        driftStartRef.current = null;
      }

      // Stillness session accumulation (2 Hz = 0.5 s active ticks; pauses on SQI rejection)
      const acc = sessionRef.current;
      if (acc) {
        if (!resolveHardwareConnected(isConnectedRef.current, isSimulatingRef.current)) {
          acc.contaminated = true;
        }
        if (qualityNow.sqiDegraded) {
          acc.rejectedTicks += 1;
          setSessionPausedBySqi(true);
        } else if (qualityNow.postureReady) {
          setSessionPausedBySqi(false);
          acc.validTicks += 1;
          acc.activeSec += 0.5;
          if (!s.moving) acc.stillTicks += 1;
          if (s.tiltDeg <= toleranceRef.current) acc.holdTicks += 1;
          if (qualityNow.swayReady && s.sway.areaDeg2 !== null) acc.areas.push(s.sway.areaDeg2);
          if (qualityNow.breathReady && s.breath.rateBpm !== null) {
            acc.rates.push(s.breath.rateBpm);
            if (s.breath.regularity !== null) acc.regs.push(s.breath.regularity);
          }
          if (qualityNow.tremorReady && s.tremorMg !== null && !s.moving) {
            acc.tremors.push(s.tremorMg);
          }
          const remaining = Math.max(0, acc.targetSec - acc.activeSec);
          setSessionRemaining(Math.ceil(remaining));
          if (remaining <= 0) finishSession(acc, true);
        }
      }
    }, 100);

    return () => window.clearInterval(iv);
  }, [isHidden, props.isPowered, accBuffer, finishSession, resetAllCaches]);

  // Derived quality & honest provenance state
  const isOffline = isConnected === false && !isSimulating;
  const effectiveSnap = isOffline ? null : snap;
  const quality = useMemo(
    () =>
      evaluateBiomechanicalQuality({
        epochRejected,
        artifactRate,
        hasData: Boolean(effectiveSnap?.hasData),
        isStale,
        seconds: effectiveSnap?.seconds ?? 0,
        moving: Boolean(effectiveSnap?.moving),
        motionMg: effectiveSnap?.motionMg ?? 0,
        fsRaw: effectiveSnap?.fsRaw ?? 0,
        referenced: Boolean(effectiveSnap?.referenced),
        breathRateBpm: effectiveSnap?.breath.rateBpm ?? null,
        breathConfidence: effectiveSnap?.breath.confidence ?? 0,
        swayAreaDeg2: effectiveSnap?.sway.areaDeg2 ?? null,
        swayConfidence: effectiveSnap?.sway.confidence ?? 0,
        tremorMg: effectiveSnap?.tremorMg ?? null,
        isConnected,
        isSimulating
      }),
    [effectiveSnap, epochRejected, artifactRate, isStale, isConnected, isSimulating]
  );

  const sourceDesc = useMemo(
    () =>
      describeAccSource({
        isConnected,
        isSimulating,
        hasLiveAcc: quality.streamActive,
        isStale,
        fsRaw: effectiveSnap?.fsRaw ?? 0,
        lens
      }),
    [isConnected, isSimulating, quality.streamActive, isStale, effectiveSnap?.fsRaw, lens]
  );

  const referenced = quality.streamActive && Boolean(effectiveSnap?.referenced);
  const tilt = quality.postureReady && effectiveSnap ? effectiveSnap.tiltDeg : null;
  const pitch = quality.postureReady && effectiveSnap ? effectiveSnap.pitchDeg : null;
  const roll = quality.postureReady && effectiveSnap ? effectiveSnap.rollDeg : null;
  const isDrifting = tilt !== null && tilt > toleranceDeg;
  const moving = quality.motionGated;
  const breath = quality.streamActive ? effectiveSnap?.breath : undefined;
  const sway = quality.streamActive ? effectiveSnap?.sway : undefined;

  // Theme-aware color palette (high contrast in both Dark and Light mode)
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            bg: '#070a11',
            grid: 'rgba(148,163,184,0.14)',
            gridStrong: 'rgba(148,163,184,0.28)',
            muted: '#94a3b8',
            textStrong: '#e2e8f0',
            teal: '#2dd4bf',
            tealSoft: 'rgba(45,212,191,0.14)',
            emerald: '#10b981',
            cyan: '#22d3ee',
            cyanSoft: 'rgba(34,211,238,0.16)',
            sky: '#38bdf8',
            amber: '#fbbf24',
            amberSoft: 'rgba(245,158,11,0.14)',
            violet: '#a78bfa',
            violetSoft: 'rgba(167,139,250,0.18)',
            slate: '#64748b',
            pacer: 'rgba(52,211,153,0.55)'
          }
        : {
            bg: '#f8fafc',
            grid: 'rgba(15,23,42,0.10)',
            gridStrong: 'rgba(15,23,42,0.22)',
            muted: '#475569',
            textStrong: '#0f172a',
            teal: '#0d9488',
            tealSoft: 'rgba(13,148,136,0.12)',
            emerald: '#059669',
            cyan: '#0891b2',
            cyanSoft: 'rgba(8,145,178,0.12)',
            sky: '#0284c7',
            amber: '#d97706',
            amberSoft: 'rgba(217,119,6,0.12)',
            violet: '#7c3aed',
            violetSoft: 'rgba(124,58,237,0.13)',
            slate: '#64748b',
            pacer: 'rgba(5,150,105,0.55)'
          },
    [isDarkMode]
  );

  // Action handlers
  const handleToggleDrone = useCallback(() => {
    if (biomechanicalAudio.isDroneActive()) {
      biomechanicalAudio.stopDrone();
    } else {
      const ok = biomechanicalAudio.startDrone();
      if (!ok) {
        flashAudioNotice(
          isIntuitive
            ? 'App audio is muted. Unmute master audio to start the posture hum.'
            : 'Master audio is muted. Unmute global app audio to start Posture Horizon Drone.'
        );
      }
    }
  }, [flashAudioNotice, isIntuitive]);

  const handleToggleCues = useCallback(() => {
    const next = !biomechanicalAudio.isCuesArmed();
    const ok = biomechanicalAudio.setCuesArmed(next);
    if (next && !ok) {
      flashAudioNotice(
        isIntuitive
          ? 'App audio is muted. Unmute master audio to enable posture chimes.'
          : 'Master audio is muted. Unmute global app audio to arm posture chimes.'
      );
    } else if (next && ok) {
      biomechanicalAudio.playCue('crystal', 528, 0.25);
    }
  }, [flashAudioNotice, isIntuitive]);

  const handleCalibrate = useCallback(() => {
    if (!quality.streamActive) return;
    if (trackerRef.current.calibrate()) {
      const nextSnap = trackerRef.current.analyze();
      setSnap(nextSnap);
      visualCacheRef.current.trailRoll = new Float64Array(0);
      visualCacheRef.current.trailPitch = new Float64Array(0);
      visualCacheRef.current.swayRoll = new Float64Array(0);
      visualCacheRef.current.swayPitch = new Float64Array(0);
      visualCacheRef.current.swayLongRoll = [];
      visualCacheRef.current.swayLongPitch = [];
      visualCacheRef.current.swayLongBreath = [];
      visualCacheRef.current.swayBrLp1 = 0;
      visualCacheRef.current.swayBrLp2 = 0;
      visualCacheRef.current.swaySpectrum = EMPTY_SWAY_SPECTRUM;
      swaySpecFluidRef.current.reset();
      animRef.current.ellipsePrimed = false;
      setSwaySpecMeta({ peakHz: null, mayerBandFraction: 0, confident: false });
      biomechanicalAudio.playCue('lock', 432, 0.36);
    }
  }, [quality.streamActive]);

  const handleClearRef = useCallback(() => {
    trackerRef.current.clearReference();
    setSnap(trackerRef.current.analyze());
    visualCacheRef.current.trailRoll = new Float64Array(0);
    visualCacheRef.current.trailPitch = new Float64Array(0);
    visualCacheRef.current.swayRoll = new Float64Array(0);
    visualCacheRef.current.swayPitch = new Float64Array(0);
    visualCacheRef.current.swayLongRoll = [];
    visualCacheRef.current.swayLongPitch = [];
    visualCacheRef.current.swayLongBreath = [];
    visualCacheRef.current.swayBrLp1 = 0;
    visualCacheRef.current.swayBrLp2 = 0;
    visualCacheRef.current.swaySpectrum = EMPTY_SWAY_SPECTRUM;
    swaySpecFluidRef.current.reset();
    animRef.current.ellipsePrimed = false;
    setSwaySpecMeta({ peakHz: null, mayerBandFraction: 0, confident: false });
  }, []);

  const startSession = useCallback(() => {
    if (!quality.streamActive) return;
    const tracker = trackerRef.current;
    if (!tracker.analyze().referenced) tracker.calibrate();
    sessionRef.current = {
      targetSec: sessionLenMin * 60,
      activeSec: 0,
      validTicks: 0,
      rejectedTicks: 0,
      stillTicks: 0,
      holdTicks: 0,
      contaminated: !resolveHardwareConnected(isConnectedRef.current, isSimulatingRef.current),
      areas: [],
      rates: [],
      regs: [],
      tremors: []
    };
    setLastResult(null);
    setSessionPausedBySqi(false);
    setSessionRemaining(sessionLenMin * 60);
    biomechanicalAudio.playCue('lock', 432, 0.35);
  }, [quality.streamActive, sessionLenMin]);

  const stopSession = useCallback(() => {
    const acc = sessionRef.current;
    if (acc) finishSession(acc, false);
  }, [finishSession]);

  const handleToggleUnifiedPacer = useCallback(() => {
    const bridgeSnap = breathSessionBridge.getSnapshot();
    if (pacerActive) {
      if (onStopPacer) onStopPacer();
      else if (bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
      else if (onOpenBreathPacer) onOpenBreathPacer();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    } else if (bridgeSnap?.onToggleRun) {
      bridgeSnap.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [pacerActive, onSetPacerRate, onStopPacer, onOpenBreathPacer]);

  const canControlPacer = Boolean(
    onSetPacerRate ||
      onStopPacer ||
      onOpenBreathPacer ||
      dockedPacer?.onSetRateBpm ||
      dockedPacer?.onToggleRun
  );

  // ------------------------------------------------------------------ 60 FPS Canvas
  const liveRef = useRef({
    view,
    toleranceDeg,
    isDarkMode,
    pal,
    baseline,
    referenced,
    snap: effectiveSnap,
    quality,
    isIntuitive,
    isStale,
    pacerActive,
    hasAccProp: Boolean(accBuffer)
  });
  liveRef.current = {
    view,
    toleranceDeg,
    isDarkMode,
    pal,
    baseline,
    referenced,
    snap: effectiveSnap,
    quality,
    isIntuitive,
    isStale,
    pacerActive,
    hasAccProp: Boolean(accBuffer)
  };

  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const L = liveRef.current;
    const P = L.pal;
    const a = animRef.current;
    const cache = visualCacheRef.current;
    const snapNow = L.snap;
    const q = L.quality;
    const compact = width < 400;

    ctx.clearRect(0, 0, width, height);
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'alphabetic';

    // Empty / offline / stalled state
    if (!q.streamActive || !snapNow?.hasData) {
      ctx.fillStyle = P.muted;
      ctx.textAlign = 'center';
      const msg = L.isStale
        ? L.isIntuitive
          ? 'Motion signal paused - waiting for new samples...'
          : 'ACC stream stalled - awaiting fresh packets...'
        : L.isIntuitive
          ? L.hasAccProp
            ? 'Connect your chest strap or start Demo Mode for posture and breathing'
            : 'No chest strap motion signal connected'
          : L.hasAccProp
            ? 'Awaiting raw chest accelerometer stream (Polar H10 ACC or Simulator)'
            : 'No raw ACC buffer connected';
      ctx.fillText(msg, width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    const pose = trackerRef.current.livePose;
    a.pulsePhase = (a.pulsePhase + dt * 1.4) % (Math.PI * 2);

    // Frame-rate independent smooth posture kinematics
    if (!a.posePrimed) {
      a.pitch = pose.pitch;
      a.roll = pose.roll;
      a.tilt = pose.tilt;
      a.posePrimed = true;
    } else {
      a.pitch = glide(a.pitch, pose.pitch, 9.0, dt);
      a.roll = glide(a.roll, pose.roll, 9.0, dt);
      a.tilt = glide(a.tilt, pose.tilt, 9.0, dt);
    }

    if (L.view === 'POSTURE') {
      const cx = width / 2;
      const cy = height / 2 + 2;
      const R = Math.max(40, Math.min(width * 0.42, height * 0.39));
      const fullDeg = Math.max(15, L.toleranceDeg * 1.6);
      const k = R / fullDeg;
      const tolR = L.toleranceDeg * k;

      // Soft safe-zone interior fill
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, tolR, 0, Math.PI * 2);
      ctx.fillStyle =
        !q.postureReady || pose.moving
          ? P.amberSoft
          : a.tilt <= L.toleranceDeg
            ? P.tealSoft
            : P.amberSoft;
      ctx.fill();
      ctx.restore();

      // Concentric reticle rings & cardinal crosshairs
      ctx.strokeStyle = P.grid;
      ctx.lineWidth = 1;
      [0.35, 0.68, 1.0].forEach(frac => {
        ctx.beginPath();
        ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.stroke();

      // Tolerance gate dashed ring
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = P.amber;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, tolR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Pre-smoothed 30 s posture trail (faded segments, zero jagged polygons)
      const nTr = Math.min(cache.trailRoll.length, cache.trailPitch.length);
      if (nTr >= 2 && q.postureReady) {
        const clampR = (v: number) => Math.max(-R, Math.min(R, v));
        const chunks = Math.min(8, nTr - 1);
        const segLen = Math.max(1, Math.floor((nTr - 1) / chunks));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let c = 0; c < chunks; c++) {
          const i0 = c * segLen;
          const i1 = c === chunks - 1 ? nTr - 1 : Math.min(nTr - 1, (c + 1) * segLen);
          if (i1 <= i0) continue;
          const alpha = 0.08 + ((c + 1) / chunks) * 0.48;
          ctx.beginPath();
          ctx.strokeStyle = P.sky;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = 1.6;
          ctx.moveTo(cx + clampR(cache.trailRoll[i0] * k), cy + clampR(cache.trailPitch[i0] * k));
          for (let i = i0 + 1; i <= i1; i++) {
            ctx.lineTo(cx + clampR(cache.trailRoll[i] * k), cy + clampR(cache.trailPitch[i] * k));
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      if (q.postureReady) {
        const clampR = (v: number) => Math.max(-R, Math.min(R, v));
        const dx = clampR(a.roll * k);
        const dy = clampR(a.pitch * k);
        const aligned = a.tilt <= L.toleranceDeg && !pose.moving;
        const dotColor = aligned ? P.teal : P.amber;

        // Subtle alignment vector from neutral center
        if (Math.hypot(dx, dy) > 4) {
          ctx.beginPath();
          ctx.strokeStyle = dotColor;
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = 1.25;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + dx, cy + dy);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Calm breathing beacon halo
        const haloR = 11 + Math.sin(a.pulsePhase) * 2.2;
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy, haloR, 0, Math.PI * 2);
        ctx.fillStyle = aligned ? P.tealSoft : P.amberSoft;
        ctx.fill();

        // Live posture beacon
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy, 5.8, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.fill();
        ctx.strokeStyle = L.isDarkMode ? '#0f172a' : '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = P.muted;
        ctx.textAlign = 'center';
        ctx.fillText(
          `Settling gravity vector (${Math.round(q.postureWarmupPct)}%)`,
          cx,
          cy + 4
        );
      }

      // Clean non-overlapping corner & cardinal annotations
      ctx.fillStyle = P.muted;
      ctx.textAlign = 'left';
      ctx.fillText(
        compact
          ? L.isIntuitive
            ? 'Lean map'
            : 'Pitch / Roll'
          : L.isIntuitive
            ? 'Forward/back & side lean'
            : 'Pitch (Y) / Roll (X)',
        10,
        15
      );
      ctx.textAlign = 'right';
      ctx.fillText(`+/-${fullDeg.toFixed(0)} deg`, width - 10, 15);
    } else if (L.view === 'BREATH') {
      const padL = 12;
      const padR = 12;
      const plotW = Math.max(40, width - padL - padR);
      const mid = height / 2 + 2;
      const ampPx = height * 0.34;

      // Baseline & 10 s grid ticks
      ctx.strokeStyle = P.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, mid);
      ctx.lineTo(width - padR, mid);
      for (let s = 0; s <= 30; s += 10) {
        const x = width - padR - (s / BREATH_WINDOW_SEC) * plotW;
        ctx.moveTo(x, mid - 5);
        ctx.lineTo(x, mid + 5);
      }
      ctx.stroke();

      // Advance WaveformFluid smoothly at 60 fps using continuous wall-clock scrolling
      const fluid = breathFluidRef.current;
      const nowWall = Date.now();
      const prevWall = lastScrollWallMsRef.current || nowWall;
      const advanceSec = Math.max(0, Math.min(0.15, (nowWall - prevWall) / 1000));
      lastScrollWallMsRef.current = nowWall;

      const lagSincePacketSec =
        cache.lastPacketWallMs > 0
          ? Math.max(0, Math.min(BREATH_CONVEYOR_LAG_SEC, (nowWall - cache.lastPacketWallMs) / 1000))
          : 0;

      if (cache.breathTimes.length >= 2) {
        const times = cache.breathTimes;
        const vals = cache.breathSmoothed;
        const latestT = cache.latestT;
        fluid.step(
          ageSec =>
            sampleTimestampedSeriesAtAge(
              times,
              vals,
              latestT,
              ageSec + BREATH_CONVEYOR_LAG_SEC - lagSincePacketSec
            ),
          dt,
          advanceSec,
          cache.packetId
        );
      }

      // Frame-rate independent smooth Y auto-scale
      a.breathScale = glide(a.breathScale, Math.max(0.0004, cache.breathMaxAbs), 2.4, dt);
      const ky = ampPx / Math.max(0.0004, a.breathScale);

      // Optional linked Breath Pacer ghost overlay (ONLY when central Breath Pacer is active)
      const pHist = pacerHistoryRef.current;
      if (L.pacerActive && pHist.length >= 2) {
        const pxs: number[] = [];
        const pys: number[] = [];
        for (let i = 0; i < pHist.length; i++) {
          const age = (nowWall - pHist[i].tWall) / 1000;
          if (age < 0 || age > BREATH_WINDOW_SEC) continue;
          pxs.push(width - padR - (age / BREATH_WINDOW_SEC) * plotW);
          pys.push(mid - pHist[i].v * (ampPx * 0.78));
        }
        if (pxs.length >= 2) {
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          traceMonotoneSpline(ctx, pxs, pys, pxs.length);
          ctx.strokeStyle = P.pacer;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Smooth 60 fps chest-wall breathing spline + subtle ribbon fill
      if (fluid.ready) {
        const count = fluid.columns - fluid.validStart;
        const xs = new Float32Array(count);
        const ys = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          const col = fluid.validStart + i;
          xs[i] = padL + (col / (fluid.columns - 1)) * plotW;
          ys[i] = mid - fluid.values[col] * ky;
        }

        // Translucent ribbon to midline
        ctx.save();
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, count);
        ctx.lineTo(xs[count - 1], mid);
        ctx.lineTo(xs[0], mid);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, mid - ampPx, 0, mid + ampPx);
        grad.addColorStop(0, P.cyanSoft);
        grad.addColorStop(0.5, 'rgba(0,0,0,0)');
        grad.addColorStop(1, P.cyanSoft);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();

        // Main breathing spline
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, count);
        ctx.strokeStyle = P.cyan;
        ctx.lineWidth = 2.1;
        ctx.stroke();

        // Glowing live lead point at right edge
        const lx = xs[count - 1];
        const ly = ys[count - 1];
        ctx.beginPath();
        ctx.arc(lx, ly, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = P.cyanSoft;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(lx, ly, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = P.cyan;
        ctx.fill();
      }

      // Detected breath peak markers (gliding smoothly with exact conveyor continuity)
      ctx.fillStyle = P.violet;
      for (let i = 0; i < cache.breathPeaks.length; i++) {
        const ageSec =
          (cache.latestT - cache.breathPeaks[i]) / 1000 -
          BREATH_CONVEYOR_LAG_SEC +
          lagSincePacketSec;
        if (ageSec < 0 || ageSec > BREATH_WINDOW_SEC) continue;
        const x = width - padR - (ageSec / BREATH_WINDOW_SEC) * plotW;
        ctx.beginPath();
        ctx.arc(x, mid - ampPx - 5, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Clean corner labels
      ctx.fillStyle = P.muted;
      ctx.textAlign = 'left';
      ctx.fillText(
        L.isIntuitive ? 'Chest rise & fall (30 s)' : 'Thoracic ACC tide (30 s)',
        10,
        15
      );
      if (L.pacerActive) {
        ctx.textAlign = 'right';
        ctx.fillStyle = P.emerald;
        ctx.fillText(compact ? '- - Pacer' : '- - Linked Pacer', width - 10, 15);
      } else if (!q.breathReady) {
        ctx.textAlign = 'right';
        ctx.fillStyle = P.muted;
        ctx.fillText(`Warming ${Math.round(q.breathWarmupPct)}%`, width - 10, 15);
      }
    } else {
      // SWAY view: 2D 95% confidence ellipse + integrated slow-sway spectrum when width >= 440
      const showSplitSpec = width >= 440;
      const mapW = showSplitSpec ? Math.round(width * 0.58) : width;
      const cx = mapW / 2;
      const cy = height / 2 + 4;
      const R = Math.max(38, Math.min(mapW * 0.42, height * 0.38));
      const e = snapNow.sway.ellipse;
      const targetBaseR = L.baseline ? Math.sqrt(L.baseline / Math.PI) : 0;
      const wantScale = Math.max(0.22, (e ? e.a : 0) * 1.35, targetBaseR * 1.35);

      a.swayScale = glide(a.swayScale, wantScale, 3.2, dt);
      a.baseR = glide(a.baseR, targetBaseR, 3.2, dt);
      if (e) {
        if (!a.ellipsePrimed) {
          a.ellipseA = e.a;
          a.ellipseB = e.b;
          a.ellipseAngle = e.angle;
          a.ellipseCx = e.cx;
          a.ellipseCy = e.cy;
          a.ellipsePrimed = true;
        } else {
          a.ellipseA = glide(a.ellipseA, e.a, 5.0, dt);
          a.ellipseB = glide(a.ellipseB, e.b, 5.0, dt);
          a.ellipseAngle = stepEllipseAngle(a.ellipseAngle, e.angle, 5.0, dt);
          a.ellipseCx = glide(a.ellipseCx, e.cx, 5.0, dt);
          a.ellipseCy = glide(a.ellipseCy, e.cy, 5.0, dt);
        }
      }

      const k = R / Math.max(0.1, a.swayScale);
      const ox = a.ellipsePrimed ? a.ellipseCx : 0;
      const oy = a.ellipsePrimed ? a.ellipseCy : 0;

      // Crosshairs & outer scale ring
      ctx.strokeStyle = P.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.stroke();

      // Personal real-hardware baseline circle
      if (a.baseR > 0.01) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = P.amber;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.min(R * 1.05, a.baseR * k), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Smooth 30 s slow-sway path
      const nSw = Math.min(cache.swayRoll.length, cache.swayPitch.length);
      if (nSw >= 2) {
        ctx.beginPath();
        traceSmooth2DPath(
          ctx,
          cache.swayRoll,
          cache.swayPitch,
          nSw,
          v => cx + (v - ox) * k,
          v => cy + (v - oy) * k
        );
        ctx.strokeStyle = P.violet;
        ctx.globalAlpha = 0.82;
        ctx.lineWidth = 1.7;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Current sway marker
        const lx = cx + (cache.swayRoll[nSw - 1] - ox) * k;
        const ly = cy + (cache.swayPitch[nSw - 1] - oy) * k;
        ctx.beginPath();
        ctx.arc(lx, ly, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = P.violet;
        ctx.fill();
      }

      // Spring-glided 95% confidence ellipse (zero 180-deg flip artifacts)
      if (a.ellipsePrimed && a.ellipseA > 0.005) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(a.ellipseAngle);
        ctx.beginPath();
        ctx.ellipse(
          0,
          0,
          Math.max(1.5, a.ellipseA * k),
          Math.max(1.5, a.ellipseB * k),
          0,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = P.tealSoft;
        ctx.fill();
        ctx.strokeStyle = P.teal;
        ctx.lineWidth = 1.75;
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = P.muted;
      ctx.textAlign = 'left';
      ctx.fillText(
        L.isIntuitive ? '30 s sway map' : '95% sway ellipse (30 s)',
        10,
        15
      );
      if (a.baseR > 0.01 && !showSplitSpec) {
        ctx.textAlign = 'right';
        ctx.fillStyle = P.amber;
        ctx.fillText(L.isIntuitive ? '- - Usual' : '- - Baseline', width - 10, 15);
      }

      // Integrated right-hand Slow-Sway Spectrum bay (0.02 - 0.15 Hz) via SpectrumFluid
      if (showSplitSpec) {
        const sx0 = mapW + 10;
        const sw = width - sx0 - 12;
        const syTop = 26;
        const syBot = height - 22;
        const sh = Math.max(40, syBot - syTop);

        // Divider line
        ctx.strokeStyle = P.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(mapW, 12);
        ctx.lineTo(mapW, height - 12);
        ctx.stroke();

        // 0.08 - 0.12 Hz Mayer corridor highlight
        const fMin = 0.02;
        const fMax = 0.15;
        const xForHz = (f: number) => sx0 + ((f - fMin) / (fMax - fMin)) * sw;
        const mx0 = xForHz(0.08);
        const mx1 = xForHz(0.12);
        ctx.fillStyle = P.tealSoft;
        ctx.fillRect(mx0, syTop, mx1 - mx0, sh);

        // Baseline axis
        ctx.strokeStyle = P.gridStrong;
        ctx.beginPath();
        ctx.moveTo(sx0, syBot);
        ctx.lineTo(sx0 + sw, syBot);
        ctx.stroke();

        const spec = cache.swaySpectrum;
        const specFluid = swaySpecFluidRef.current;
        if (spec.ready && spec.freqs.length >= 2) {
          specFluid.step(spec.freqs, spec.psd, dt);
          const peakPow = Math.max(1e-6, specFluid.maxIn(fMin, fMax));
          const ceil = specFluid.stepCeiling(peakPow * 1.18, dt, 5.5, 1.4);

          const m = specFluid.values.length;
          const xs = new Float32Array(m);
          const ys = new Float32Array(m);
          for (let i = 0; i < m; i++) {
            xs[i] = xForHz(specFluid.freqs[i]);
            const norm = Math.max(0, Math.min(1, specFluid.values[i] / ceil));
            ys[i] = syBot - norm * sh;
          }

          ctx.save();
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ys, m);
          ctx.lineTo(xs[m - 1], syBot);
          ctx.lineTo(xs[0], syBot);
          ctx.closePath();
          ctx.fillStyle = P.violetSoft;
          ctx.fill();
          ctx.restore();

          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ys, m);
          ctx.strokeStyle = P.violet;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          if (spec.peakHz !== null) {
            const px = xForHz(spec.peakHz);
            const py = syBot - Math.min(1, specFluid.sampleAt(spec.peakHz) / ceil) * sh;
            ctx.beginPath();
            ctx.arc(px, py, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = P.teal;
            ctx.fill();
          }
        } else {
          ctx.fillStyle = P.muted;
          ctx.textAlign = 'center';
          ctx.fillText(
            L.isIntuitive ? 'Settling rhythm...' : 'Spectrum settling...',
            sx0 + sw / 2,
            syTop + sh / 2
          );
        }

        // Spectrum header & axis ticks
        ctx.fillStyle = P.muted;
        ctx.textAlign = 'left';
        ctx.fillText(L.isIntuitive ? 'Slow sway rhythm' : 'Sway PSD (Hann)', sx0, 15);
        ctx.fillText('0.02', sx0, height - 8);
        ctx.textAlign = 'center';
        ctx.fillStyle = P.teal;
        ctx.fillText('0.10 Hz', xForHz(0.1), height - 8);
        ctx.textAlign = 'right';
        ctx.fillStyle = P.muted;
        ctx.fillText('0.15', sx0 + sw, height - 8);
      }
    }

    // Non-overlapping movement status chip on canvas
    if (pose.moving) {
      const chipText = L.isIntuitive ? 'MOVING - PAUSED' : 'MOTION > 40 mG';
      ctx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(chipText).width + 14;
      const bx = width / 2 - tw / 2;
      const by = 4;
      ctx.fillStyle = L.isDarkMode ? 'rgba(120,53,15,0.78)' : 'rgba(254,243,199,0.95)';
      ctx.strokeStyle = P.amber;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, tw, 17, 6);
      } else {
        ctx.rect(bx, by, tw, 17);
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = L.isDarkMode ? '#fde68a' : '#92400e';
      ctx.textAlign = 'center';
      ctx.fillText(chipText, width / 2, by + 11.5);
    }

    ctx.textAlign = 'left';
  }, []);

  // ------------------------------------------------------------------ Copy & Provenance
  const accent = !quality.streamActive
    ? pal.slate
    : quality.sqiDegraded || moving || isDrifting
      ? pal.amber
      : quality.postureReady
        ? pal.emerald
        : pal.cyan;

  const tiltLabel = referenced ? copy.tilt : isIntuitive ? copy.tilt : `${copy.tilt} (abs)`;

  const haloIntensity = useMemo(
    () =>
      computeStillnessHalo({
        streamActive: quality.streamActive,
        postureReady: quality.postureReady,
        tiltDeg: tilt ?? 0,
        toleranceDeg,
        moving,
        sqiDegraded: quality.sqiDegraded
      }),
    [quality.streamActive, quality.postureReady, tilt, toleranceDeg, moving, quality.sqiDegraded]
  );

  const coachingCue = (() => {
    if (!quality.streamActive) {
      if (isStale) {
        return isIntuitive
          ? 'The chest strap motion signal stopped updating. Check strap contact or restart Demo Mode.'
          : 'ACC stream stalled (>4.5 s without new samples). Verify Polar H10 PMD link or simulator.';
      }
      return isIntuitive
        ? 'Offline - connect your Polar H10 chest strap or start Demo Mode for posture, breathing and sway.'
        : 'Offline / No ACC stream. Connect a Polar H10 (200 Hz ACC) or enable the simulator.';
    }
    if (quality.sqiDegraded) {
      return isIntuitive
        ? 'Sensor contact looks noisy right now. Stillness scoring is paused until the signal clears.'
        : `SQI gate active (${Math.round(quality.effectiveArtifactRate * 100)}% artifacts / rejected epoch). Stillness scoring and baseline persistence paused.`;
    }
    if (moving) return copy.moving;
    if (!quality.postureReady) {
      return isIntuitive
        ? 'Hold steady for a couple seconds while the posture level settles.'
        : `Settling gravity reference and 0.3 Hz low-pass filter (${Math.round(quality.postureWarmupPct)}%).`;
    }
    if (sessionRemaining !== null) {
      return isIntuitive
        ? `Stillness hold: ${fmtCountdown(sessionRemaining)} left. Sit tall and soft, and let the breath move on its own.`
        : `Stillness session active: ${fmtCountdown(sessionRemaining)} remaining · tilt ${tilt!.toFixed(1)} deg (gate +/-${toleranceDeg} deg).`;
    }
    if (!referenced) {
      return isIntuitive
        ? 'Sit the way you want to hold yourself, then tap Set my upright so the level knows your neutral.'
        : 'Tilt is referenced to the sensor vertical axis. Calibrate Upright to measure drift from your neutral.';
    }
    if (isDrifting) {
      return isIntuitive
        ? `You have leaned ${tilt!.toFixed(0)} deg from your upright. Gently re-stack your spine.`
        : `Drift ${tilt!.toFixed(1)} deg exceeds the +/-${toleranceDeg} deg gate.`;
    }
    return isIntuitive
      ? 'Steady and upright. Let your shoulders drop and keep breathing smooth.'
      : `Within gate · tilt ${tilt!.toFixed(1)} deg${quality.breathReady ? ` · resp ${breath!.rateBpm!.toFixed(1)} br/m` : ''}${quality.swayReady ? ` · sway ${sway!.areaDeg2!.toFixed(2)} deg^2` : ''}.`;
  })();

  const swaySub = (() => {
    if (!quality.streamActive) return isStale ? 'ACC stalled' : 'Offline / No ACC';
    if (!quality.swayReady) {
      const s = Math.min(BIOMECH_SWAY_WARMUP_SEC, Math.round(effectiveSnap?.seconds ?? 0));
      return isIntuitive
        ? `Warming up (${s}s / ${BIOMECH_SWAY_WARMUP_SEC}s)`
        : `Settling ${s}/${BIOMECH_SWAY_WARMUP_SEC}s`;
    }
    if (baseline) {
      const ratio = sway!.areaDeg2! / baseline;
      return isIntuitive
        ? ratio < 0.9
          ? 'Calmer than usual'
          : ratio > 1.2
            ? 'More sway than usual'
            : 'About your usual'
        : `${Math.round(ratio * 100)}% of hardware baseline`;
    }
    if (isIntuitive) return sway!.mayerLocked ? 'Slow, even rocking' : 'Smaller means stiller';
    return sway!.mayerLocked
      ? 'Peak near 0.10 Hz'
      : `${sway!.pathDegPerSec!.toFixed(2)} deg/s path`;
  })();

  const breathSub = (() => {
    if (!quality.streamActive) return isStale ? 'ACC stalled' : 'Offline / No ACC';
    if (quality.breathReady) {
      return isIntuitive
        ? breath!.regularity! > 0.8
          ? 'Smooth and even'
          : 'A bit uneven'
        : `Reg ${Math.round(breath!.regularity! * 100)}% · ${breath!.depthMg!.toFixed(1)} mG`;
    }
    const s = Math.min(BIOMECH_BREATH_WARMUP_SEC, Math.round(effectiveSnap?.seconds ?? 0));
    if (typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 2) {
      return isIntuitive
        ? `Warming up (${s}s/${BIOMECH_BREATH_WARMUP_SEC}s)`
        : `Settling ${s}/${BIOMECH_BREATH_WARMUP_SEC}s · est ${chestRespBpm.toFixed(1)}`;
    }
    return isIntuitive
      ? `Warming up (${s}s / ${BIOMECH_BREATH_WARMUP_SEC}s)`
      : `Settling ${s}/${BIOMECH_BREATH_WARMUP_SEC}s`;
  })();

  const tremorSub = (() => {
    if (!quality.streamActive) return isStale ? 'ACC stalled' : 'Offline / No ACC';
    if (!quality.tremorSupported) {
      return isIntuitive ? 'Needs faster strap signal' : 'Needs >=30 Hz ACC';
    }
    if (quality.tremorReady && effectiveSnap?.tremorMg != null) {
      return isIntuitive
        ? effectiveSnap.tremorMg < 3
          ? 'Very still'
          : 'Some fidgeting'
        : 'P15 diastolic 200 ms (SCG floor possible)';
    }
    return copy.settling;
  })();

  const postureProvenance = resolveAccProvenance({
    isConnected,
    isSimulating,
    hasLiveAcc: quality.streamActive,
    kind: 'POSTURE'
  });
  const breathProvenance = resolveAccProvenance({
    isConnected,
    isSimulating,
    hasLiveAcc: quality.streamActive,
    kind: 'BREATH'
  });
  const swayProvenance = resolveAccProvenance({
    isConnected,
    isSimulating,
    hasLiveAcc: quality.streamActive,
    kind: 'SWAY'
  });
  const tremorProvenance = resolveAccProvenance({
    isConnected,
    isSimulating,
    hasLiveAcc: quality.streamActive && quality.tremorSupported,
    kind: 'TREMOR'
  });

  const sourceBadgeCls =
    sourceDesc.badgeTone === 'emerald'
      ? isDarkMode
        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
        : 'border-emerald-300 bg-emerald-50 text-emerald-800'
      : sourceDesc.badgeTone === 'cyan'
        ? isDarkMode
          ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
          : 'border-cyan-300 bg-cyan-50 text-cyan-800'
        : sourceDesc.badgeTone === 'amber'
          ? isDarkMode
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            : 'border-amber-300 bg-amber-50 text-amber-800'
          : isDarkMode
            ? 'border-slate-700 bg-slate-900/70 text-slate-400'
            : 'border-slate-200 bg-slate-100 text-slate-600';

  const sourceDotCls =
    sourceDesc.badgeTone === 'emerald'
      ? 'bg-emerald-400'
      : sourceDesc.badgeTone === 'cyan'
        ? 'bg-cyan-400'
        : sourceDesc.badgeTone === 'amber'
          ? 'bg-amber-400'
          : 'bg-slate-400';

  const blockReasonText = (reason: PersistBlockReason): string => {
    switch (reason) {
      case 'SIMULATING':
        return isIntuitive
          ? 'Demo mode session (not saved to your device baseline)'
          : 'Simulated ACC session - excluded from localStorage baseline';
      case 'DISCONNECTED':
        return isIntuitive
          ? 'Chest strap not connected (not saved to device baseline)'
          : 'Hardware disconnected - excluded from localStorage baseline';
      case 'CONTAMINATED':
        return isIntuitive
          ? 'Sensor switched during hold (not saved to device baseline)'
          : 'Session crossed demo/disconnect boundary - not persisted';
      case 'SQI_REJECTED':
        return isIntuitive
          ? 'Too much sensor noise during hold (not saved)'
          : 'High SQI artifact rate (>25% ticks) - excluded from baseline';
      default:
        return 'Session not persisted';
    }
  };

  return (
    <ModuleWrapper
      {...props}
      isDarkMode={isDarkMode}
      title={{
        intuitive: 'Posture, Breathing & Stillness',
        empirical: 'Thoracic Biomechanics, Posture & Sway'
      }}
      subtitle={{
        intuitive: 'How upright you sit, how your chest moves as you breathe, and how still you are',
        empirical: 'Posture level · Chest-wall respiration · Slow sway & Hann PSD'
      }}
      icon={<Move className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label={
            !quality.streamActive
              ? 'STATUS'
              : !quality.postureReady
                ? 'CAL'
                : isIntuitive
                  ? 'Lean'
                  : referenced
                    ? 'Delta Tilt'
                    : 'Tilt'
          }
          value={
            !quality.streamActive
              ? isStale
                ? 'Stalled'
                : 'Offline'
              : !quality.postureReady
                ? `${Math.round(quality.postureWarmupPct)}%`
                : `${tilt!.toFixed(1)} deg`
          }
          accentColor={accent}
        />
      }
      audioOverride={{
        active: droneActive,
        onToggle: handleToggleDrone,
        onStop: () => biomechanicalAudio.stopDrone(),
        onPreempt: () => biomechanicalAudio.stopDrone(),
        profileLabel: isIntuitive
          ? 'Posture Horizon Hum (128 Hz)'
          : 'Thoracic Posture Horizon Drone (128 Hz)',
        tuningSummary:
          quality.postureReady && tilt !== null
            ? `Tilt ${tilt.toFixed(1)} deg · Gate +/-${toleranceDeg} deg`
            : `Gate +/-${toleranceDeg} deg`
      }}
      haloAccentHex={accent}
      haloIntensity={haloIntensity}
      coachingPrefix={
        !quality.streamActive
          ? isStale
            ? 'ACC Stalled'
            : 'Offline / No ACC'
          : quality.sqiDegraded
            ? 'SQI Gate'
            : isIntuitive
              ? 'Posture'
              : 'Thoracic Kinematics'
      }
      coachingAccentColor={accent}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Honest ACC Provenance & Unified Pacer Context Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono leading-snug break-words ${sourceBadgeCls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${sourceDotCls}`} aria-hidden="true" />
              <span>{sourceDesc.label}</span>
            </span>

            {pacerActive && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono leading-snug ${
                  isDarkMode
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                }`}
              >
                <Wind size={11} className="shrink-0" />
                <span>
                  {isIntuitive
                    ? `Pacer on (${pacerRateBpm.toFixed(1)}/min${pacerPhaseLabel ? ` · ${pacerPhaseLabel}` : ''})`
                    : `Unified Pacer ${pacerRateBpm.toFixed(1)} br/m${pacerPhaseLabel ? ` · ${pacerPhaseLabel}` : ''}`}
                </span>
              </span>
            )}
          </div>

          {canControlPacer && (
            <ActionToggleButton
              active={pacerActive}
              accent="emerald"
              isDarkMode={isDarkMode}
              onClick={handleToggleUnifiedPacer}
              icon={<Wind size={12} />}
              label={
                pacerActive
                  ? isIntuitive
                    ? 'Stop Pacer'
                    : 'Stop Unified Pacer'
                  : isIntuitive
                    ? `Guide Breath (${RESONANCE_PACE_BPM.toFixed(0)}/m)`
                    : `Link Pacer (${RESONANCE_PACE_BPM.toFixed(1)} br/m)`
              }
              title={
                isIntuitive
                  ? 'Uses the app’s single Breath Pacer so you can match your chest breathing to a smooth 6 breaths/min pace.'
                  : 'Starts or stops the single central Breath Pacer at 6.0 br/m (42/58 ratio) and overlays it on the Breath Tide canvas.'
              }
            />
          )}
        </div>

        {/* SQI Protection Banner (pauses stillness scoring & baseline persistence on >20% artifact / rejected epoch) */}
        {quality.sqiDegraded && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-500" />
              <span className="break-words">
                {isIntuitive
                  ? 'Signal quality dipped (strap noise or movement). Stillness scoring and saved baselines are paused until contact settles.'
                  : `SQI gate active (${Math.round(quality.effectiveArtifactRate * 100)}% artifacts${epochRejected ? ' · epoch rejected' : ''}). Stillness session scoring and baseline writes are paused.`}
              </span>
            </div>
          </div>
        )}

        {/* Audio mute notice (prevents silent UI desync when master mute is active) */}
        {audioNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 text-[11px] leading-snug ${
              isDarkMode
                ? 'border-amber-500/35 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            {audioNotice}
          </div>
        )}

        {/* Primary Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl
                value={view}
                onChange={v => setView(v as FieldView)}
                options={[
                  { value: 'POSTURE' as const, label: copy.tabPosture },
                  { value: 'BREATH' as const, label: copy.tabBreath },
                  { value: 'SWAY' as const, label: copy.tabSway }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'View' : 'Biomechanical view'}
              />
              <ActionToggleButton
                active={referenced}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!quality.streamActive}
                onClick={handleCalibrate}
                icon={<Compass size={12} />}
                label={
                  referenced
                    ? isIntuitive
                      ? 'Reset upright'
                      : 'Recalibrate'
                    : isIntuitive
                      ? 'Set my upright'
                      : 'Calibrate Upright'
                }
                title={
                  isIntuitive
                    ? 'Sit how you want to sit, then tap to save it as your upright center'
                    : 'Capture current chest gravity vector as neutral upright reference'
                }
              />
              {referenced && (
                <ActionToggleButton
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={handleClearRef}
                  icon={<RotateCcw size={11} />}
                  label={isIntuitive ? 'Forget upright' : 'Clear Ref'}
                />
              )}
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={cuesArmed}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={handleToggleCues}
                icon={cuesArmed ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={cuesArmed ? 'Cues On' : 'Cues Off'}
                title={
                  isIntuitive
                    ? 'Soft chimes when you set your upright, slouch for 3+ seconds, or finish a hold. Off by default.'
                    : 'Opt-in chimes for neutral lock, sustained posture drift (3 s+), and stillness completion. Off by default.'
                }
              />
              <ActionRangeControl
                label={isIntuitive ? 'Allowed lean' : 'Gate'}
                value={toleranceDeg}
                min={3}
                max={20}
                step={1}
                valueLabel={`+/-${toleranceDeg} deg`}
                onChange={setToleranceDeg}
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Primary 60 FPS Fluid CanvasStage + Non-Overlapping Live Context Footer */}
        <div
          className={`w-full rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="w-full h-56 sm:h-64">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDraw}
              isMinimized={isHidden}
              isPowered={props.isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Live posture balance, chest breathing tide, and slow body sway'
                  : 'Real-time posture level, chest-wall breathing spline, and 95% slow sway map with Hann PSD'
              }
            />
          </div>

          {/* Responsive DOM Telemetry Caption Bar (zero canvas text collision on narrow mobile widths) */}
          <div
            className={`px-3 py-1.5 border-t flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono leading-snug ${
              isDarkMode
                ? 'border-slate-800/80 bg-slate-950/60 text-slate-400'
                : 'border-slate-200 bg-white/80 text-slate-600'
            }`}
          >
            {view === 'POSTURE' ? (
              <>
                <span className="break-words">
                  {quality.postureReady && pitch !== null && roll !== null
                    ? isIntuitive
                      ? `${referenced ? 'vs. your upright' : 'vs. vertical'} · forward ${fmtSigned(pitch)} deg · side ${fmtSigned(roll)} deg`
                      : `${referenced ? 'Ref: Neutral' : 'Ref: Sensor vertical'} · pitch ${fmtSigned(pitch)} deg · roll ${fmtSigned(roll)} deg`
                    : quality.streamActive
                      ? `Settling posture level (${Math.round(quality.postureWarmupPct)}%)`
                      : 'Awaiting ACC stream'}
                </span>
                {quality.streamActive && effectiveSnap && (
                  <span className="tabular-nums shrink-0">
                    {isIntuitive
                      ? `Motion ${effectiveSnap.motionMg.toFixed(0)} mG`
                      : `|a-g| ${effectiveSnap.motionMg.toFixed(1)} mG`}
                  </span>
                )}
              </>
            ) : view === 'BREATH' ? (
              <>
                <span className="break-words">
                  {quality.breathReady && breath
                    ? isIntuitive
                      ? `${breath.rateBpm!.toFixed(1)} breaths/min · ${Math.round(breath.regularity! * 100)}% even`
                      : `${breath.rateBpm!.toFixed(1)} br/m · depth ${breath.depthMg!.toFixed(1)} mG · regularity ${Math.round(breath.regularity! * 100)}%`
                    : quality.streamActive
                      ? isIntuitive
                        ? 'Breathe quietly for ~20 seconds to lock chest breathing rate'
                        : 'Settling: requires ~20 s of quiet breathing (0.08-0.60 Hz)'
                      : 'Awaiting ACC stream'}
                </span>
                {pacerActive && (
                  <span className={`tabular-nums shrink-0 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
                    Pacer {pacerRateBpm.toFixed(1)} br/m
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="break-words">
                  {quality.swayReady && sway
                    ? isIntuitive
                      ? `Sway area ${sway.areaDeg2!.toFixed(2)} · path ${sway.pathDegPerSec!.toFixed(2)} deg/s`
                      : `Area ${sway.areaDeg2!.toFixed(2)} deg^2 · path ${sway.pathDegPerSec!.toFixed(2)} deg/s${swaySpecMeta.peakHz ? ` · PSD peak ${swaySpecMeta.peakHz.toFixed(3)} Hz` : ''}`
                    : quality.streamActive
                      ? isIntuitive
                        ? 'Stay still for ~30 seconds to map your sway ellipse'
                        : 'Settling: requires ~30 s stillness (<0.15 Hz slow sway)'
                      : 'Awaiting ACC stream'}
                </span>
                {swaySpecMeta.confident && (
                  <span className="tabular-nums shrink-0">
                    0.08-0.12 Hz: {Math.round(swaySpecMeta.mayerBandFraction * 100)}%
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {/* 4 Precision Telemetry Readouts with Honest Provenance */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label={tiltLabel}
            value={quality.postureReady && tilt !== null ? tilt.toFixed(1) : '--'}
            unit={quality.postureReady ? 'deg' : undefined}
            provenance={postureProvenance}
            sublabel={
              !quality.streamActive
                ? isStale
                  ? 'ACC stalled'
                  : 'Offline / No ACC'
                : !quality.postureReady
                  ? `Warming ${Math.round(quality.postureWarmupPct)}%`
                  : moving
                    ? 'Moving'
                    : isIntuitive
                      ? isDrifting
                        ? 'Leaning past gate'
                        : 'Nicely upright'
                      : isDrifting
                        ? `Beyond +/-${toleranceDeg} deg`
                        : `Within +/-${toleranceDeg} deg`
            }
            tooltip={
              isIntuitive
                ? 'How far you are leaning compared with your saved upright center.'
                : 'Angle between current low-passed (0.3 Hz) chest gravity vector and your calibrated neutral (or sensor vertical).'
            }
            accentColor={
              !quality.streamActive || !quality.postureReady
                ? pal.slate
                : isDrifting
                  ? pal.amber
                  : pal.teal
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.breath}
            value={quality.breathReady && breath?.rateBpm != null ? breath.rateBpm.toFixed(1) : '--'}
            unit={quality.breathReady ? (isIntuitive ? 'per min' : 'br/m') : undefined}
            provenance={breathProvenance}
            sublabel={breathSub}
            tooltip={
              isIntuitive
                ? 'Breaths per minute read directly from your chest rising and falling.'
                : 'Chest-wall respiration rate from the principal axis of 0.08-0.60 Hz ACC motion (median peak interval over 30 s).'
            }
            accentColor={quality.breathReady ? pal.cyan : pal.slate}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.sway}
            value={quality.swayReady && sway?.areaDeg2 != null ? sway.areaDeg2.toFixed(2) : '--'}
            unit={quality.swayReady && !isIntuitive ? 'deg^2' : undefined}
            provenance={swayProvenance}
            sublabel={swaySub}
            tooltip={
              isIntuitive
                ? 'How much your torso slowly drifts around over 30 seconds. Smaller means stiller.'
                : '95% confidence-ellipse area of slow (<0.15 Hz) respiration-orthogonalized chest sway over 30 s. Smaller means stiller.'
            }
            accentColor={quality.swayReady ? pal.violet : pal.slate}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.tremor}
            value={
              quality.tremorReady && effectiveSnap?.tremorMg != null
                ? effectiveSnap.tremorMg.toFixed(1)
                : '--'
            }
            unit={quality.tremorReady && !isIntuitive ? 'mG' : undefined}
            provenance={tremorProvenance}
            sublabel={tremorSub}
            tooltip={
              isIntuitive
                ? 'Tiny shakes and fidgets. Short pauses between heartbeats help keep heartbeat thumps separate.'
                : '4-12 Hz acceleration floor (15th percentile of 200 ms diastolic-resolving RMS bins; requires >=30 Hz ACC). Cardiac SCG harmonics can still elevate the floor at high heart rates.'
            }
            accentColor={quality.tremorReady ? pal.sky : pal.slate}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Stillness Session Panel (Real-Hardware-Only Persistence) */}
        <div
          className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${
            isDarkMode ? 'border-slate-800/80 bg-slate-900/40' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className={`text-[11px] font-semibold uppercase tracking-wider ${
                  isDarkMode ? 'text-slate-300' : 'text-slate-700'
                }`}
              >
                {copy.stillnessTitle}
              </span>
              {!quality.canPersistHardware && (
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-400'
                      : 'border-slate-200 bg-slate-100 text-slate-600'
                  }`}
                >
                  {isSimulating
                    ? isIntuitive
                      ? 'Demo · unsaved'
                      : 'Demo mode · no localStorage write'
                    : isIntuitive
                      ? 'Strap offline · unsaved'
                      : 'Hardware required to save'}
                </span>
              )}
              {sessionPausedBySqi && sessionRemaining !== null && (
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                    isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                      : 'border-amber-300 bg-amber-50 text-amber-800'
                  }`}
                >
                  SQI paused
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ActionSegmentedControl
                value={sessionLenMin}
                onChange={v => sessionRemaining === null && setSessionLenMin(v)}
                options={[1, 2, 3, 5].map(m => ({
                  value: m,
                  label: isIntuitive ? `${m} min` : `${m}m`
                }))}
                accent="violet"
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'Hold length' : 'Stillness session length'}
              />
              {sessionRemaining === null ? (
                <ActionToggleButton
                  accent="violet"
                  isDarkMode={isDarkMode}
                  disabled={!quality.streamActive}
                  onClick={startSession}
                  icon={<Play size={11} />}
                  label="Start"
                  title={
                    isIntuitive
                      ? 'Sets your upright if needed, then scores how still and upright you stay'
                      : 'Calibrates neutral if needed, then scores stillness, posture hold, and sway area'
                  }
                />
              ) : (
                <ActionToggleButton
                  active
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={stopSession}
                  icon={<Square size={11} />}
                  label={`Stop · ${fmtCountdown(sessionRemaining)}`}
                />
              )}
            </div>
          </div>

          {lastResult && (
            <div className="flex flex-col gap-1.5">
              <div
                className={`grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] ${
                  isDarkMode ? 'text-slate-300' : 'text-slate-700'
                }`}
              >
                <div className="min-w-0">
                  <span className="opacity-65">Score </span>
                  <span className="font-mono font-semibold">{lastResult.record.score}</span>
                </div>
                <div className="min-w-0">
                  <span className="opacity-65">
                    {isIntuitive ? 'Held upright ' : 'Posture hold '}
                  </span>
                  <span className="font-mono font-semibold">{lastResult.record.postureHoldPct}%</span>
                </div>
                <div className="min-w-0">
                  <span className="opacity-65">{isIntuitive ? 'Stayed still ' : 'Still '}</span>
                  <span className="font-mono font-semibold">{lastResult.record.stillPct}%</span>
                </div>
                <div className="min-w-0">
                  <span className="opacity-65">Sway </span>
                  <span className="font-mono font-semibold">
                    {lastResult.record.swayAreaDeg2 !== null
                      ? `${lastResult.record.swayAreaDeg2.toFixed(2)}${isIntuitive ? '' : ' deg^2'}`
                      : '--'}
                  </span>
                </div>
              </div>
              {!lastResult.persisted && (
                <div
                  className={`text-[10px] font-mono leading-snug ${
                    isDarkMode ? 'text-amber-300/90' : 'text-amber-700'
                  }`}
                >
                  {blockReasonText(lastResult.blockReason)}
                </div>
              )}
            </div>
          )}

          {/* Real-Hardware Personal Baseline & Best Summary */}
          <div
            className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] leading-snug ${
              isDarkMode ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            <span className="break-words">
              {ledgerSummary.count > 0
                ? isIntuitive
                  ? `${ledgerSummary.count} real-strap session${ledgerSummary.count === 1 ? '' : 's'} saved${baseline ? ` · your usual sway ${baseline.toFixed(2)}` : ' · usual sway unlocks after 2 sessions'}`
                  : `${ledgerSummary.count} hardware session${ledgerSummary.count === 1 ? '' : 's'} saved${baseline ? ` · sway baseline ${baseline.toFixed(2)} deg^2` : ' · baseline after 2 hardware sessions'}`
                : isIntuitive
                  ? 'Real chest-strap sessions are saved on this device to learn your usual sway (Demo Mode is never saved).'
                  : 'Verified Polar H10 sessions save locally to build your personal sway baseline (Demo/disconnected sessions are blocked).'}
            </span>
            {ledgerSummary.bestScore !== null && (
              <span className="inline-flex items-center gap-1.5 font-mono shrink-0">
                <Award size={11} className={isDarkMode ? 'text-amber-400' : 'text-amber-600'} />
                <span>
                  Best {ledgerSummary.bestScore}
                  {ledgerSummary.calmestSwayDeg2 !== null
                    ? ` · Min sway ${ledgerSummary.calmestSwayDeg2.toFixed(2)}`
                    : ''}
                </span>
              </span>
            )}
          </div>
        </div>

        <DualLensPanel
          laymanTitle="Posture Balance, Chest Breathing & Quiet Stillness"
          laymanBody="Your chest strap doubles as a gentle carpenter's level. It tracks leaning forward or sideways from your saved upright, traces the rise and fall of your ribs as you breathe, and maps how much your torso slowly sways over 30 seconds. Keeping your spine tall and shoulders soft calms the body and improves heart-signal quality."
          laymanTakeaway="Intuitive cue: Tap Set my upright when sitting comfortably, soften your shoulders, and let the breathing curve move smoothly."
          classicalTitle="Chest Accelerometry: Posture, Respiration, Slow Sway & Diastolic Tremor"
          classicalBody="The raw chest ACC stream is bin-averaged to 25 Hz. Cascaded 0.3 Hz low-pass poles extract gravity for signed pitch and roll relative to your calibrated neutral. A 0.08-0.60 Hz band projected onto its principal covariance axis yields the chest-wall respiratory waveform and median peak-interval rate. Slow sway (<0.15 Hz) has synchronous chest-wall respiration orthogonalized out before estimating the 95% confidence-ellipse area and Hann-windowed 0.02-0.15 Hz PSD. Micro-tremor uses the 15th percentile of 200 ms diastolic-resolving 4-12 Hz RMS windows (requiring >=30 Hz ACC) to minimize heartbeat SCG bleed. Breath and sway estimates are gated above 40 mG gross motion."
          classicalFormula="tilt = acos(g_hat · g_ref)  |  A_95 = pi · chi^2_0.95(2) · sqrt(det Sigma)  |  PSD(f) = Hann-windowed DFT (0.02-0.15 Hz)"
          frontierTitle="Somatic Tensegrity & Slow Postural Rhythms"
          frontierBody="Quiet axial alignment reduces tonic postural effort and myofascial micro-noise. Slow postural sway occasionally exhibits a narrow peak near 0.10 Hz in the cardiovascular Mayer-wave corridor; because paced slow breathing can mechanically enter the same band, respiration is regressed out before flagging exploratory 0.10 Hz alignment. This is an observational hypothesis, not a clinical finding."
          frontierCitation="Oschman (2015), Connective Tissue Tensegrity & Mechanotransduction; Prieto et al. (1996), Stabilogram Measures"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
