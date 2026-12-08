import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Download,
  Droplet,
  Lock,
  Pause,
  Play,
  Save,
  Sliders,
  Trash2,
  Vibrate,
  VibrateOff,
  Wind,
  X
} from 'lucide-react';
import type {
  BreathPhase,
  DiagnosticsMetrics,
  HemodynamicMetrics,
  SanitizerReport
} from '../../types';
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
import { PpgWindow, readPpgWindow } from '../../services/ppgBus';
import { breathSessionBridge, DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { vascularTransitAudio } from '../../services/vascularAudio';
import {
  ARTERIAL_PATH_M,
  ARTIFACT_GATE_RATE,
  BASELINE_WARMUP_BEATS,
  BEAT_STALE_MS,
  BeatMarks,
  CAL_SETTLE_SEC,
  CAL_STALE_HOURS,
  CuffAnchor,
  MIN_PPG_SQI,
  PPG_FRESH_WINDOW_MS,
  PpgMorphologySummary,
  VascularReading,
  computePpgMorphologySummary,
  computePttTrendStats,
  computePulseWaveVelocity,
  computeTrendBounds,
  countNewPttBeats,
  detectPpgBeatMarks,
  evaluateVascularGate,
  finiteNum,
  formatVascularCsv,
  isCuffAnchorValid,
  resolveLinkedPacerInfo
} from '../../services/vascularDsp';
import { BaselliClosedLoopPanel } from './research/ResearchTelemetryStrips';

export interface VascularTransitModuleProps {
  id: string;
  index: number;
  metrics: HemodynamicMetrics;
  diagnostics?: DiagnosticsMetrics;
  sanitizerReport?: SanitizerReport;
  isCameraActive?: boolean;
  mlConfidence?: number;
  /** sys <= 0 clears the anchor; anchorPtt pins the reference PTT. */
  onCalibrate?: (sys: number, dia: number, anchorPtt?: number) => void;
  onToggleCamera?: () => void;
  /** Optional Gold-Standard SQI, hardware provenance, and unified Breath Pacer props. */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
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

type ViewMode = 'FOCUS' | 'LAB';

const SCOPE_WINDOW_MS = 5000;
const ANCHOR_KEY = 'heart.vascular.cuffAnchor.v1';
const LOG_KEY = 'heart.vascular.readings.v1';
const MAX_LOG = 50;
const RESONANT_PACER_BPM = 6.0;
const RESONANT_INHALE_FRAC = 0.42;

const readJson = <T,>(key: string, fb: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fb;
  } catch {
    return fb;
  }
};

const writeJson = (key: string, val: unknown): void => {
  try {
    if (val === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Storage unavailable; retain in-memory only
  }
};

const pwvBandLabel = (pwv: number, lens: ScienceLens): string => {
  if (pwv <= 0) {
    return lens === 'INTUITIVE' ? 'Waiting for pulse' : 'Awaiting PTT';
  }
  if (pwv < 7) {
    return lens === 'INTUITIVE' ? 'Flexible vessels' : 'Compliant range';
  }
  if (pwv < 10) {
    return lens === 'INTUITIVE' ? 'Typical flexibility' : 'Typical range';
  }
  return lens === 'INTUITIVE' ? 'Stiffer than usual' : 'Elevated wave speed';
};

// --- Dual-Lens Copy Dictionary ----------------------------------------------

interface VascularLensCopy {
  title: string;
  subtitleCal: string;
  subtitleUncal: string;
  scopeHeading: string;
  trendHeading: string;
  shiftLabelPat: string;
  shiftLabelPtt: string;
  transitLabelPat: string;
  transitLabelPtt: string;
  pwvLabel: string;
  pwvUnit: string;
  bpLabel: string;
  sqiLabel: string;
  perfusionLabel: string;
  coachingPrefix: string;
  steps: [string, string, string];
  legend: [string, string, string, string];
  audioProfileLabel: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', VascularLensCopy> = {
  INTUITIVE: {
    title: 'Pulse Travel Time',
    subtitleCal: 'How fast your pulse travels · Matched to your cuff',
    subtitleUncal: 'How fast your pulse travels · Relative transit mode',
    scopeHeading: 'Pulse wave at your fingertip',
    trendHeading: 'Pulse travel time, last 60 beats',
    shiftLabelPat: 'Pulse speed shift',
    shiftLabelPtt: 'Pulse speed shift',
    transitLabelPat: 'Pulse arrival time (PAT)',
    transitLabelPtt: 'Pulse travel time (PTT)',
    pwvLabel: 'Vessel stiffness trend',
    pwvUnit: 'm/s',
    bpLabel: 'Cuff-matched BP',
    sqiLabel: 'Signal clarity',
    perfusionLabel: 'Blood flow strength',
    coachingPrefix: 'Pulse Travel',
    steps: ['Cover lens & flash', 'Hold still', 'Reading your pulse'],
    legend: ['start', 'top', 'bounce', 'beat'],
    audioProfileLabel: 'Pulse Travel Soft Tone'
  },
  CLASSICAL: {
    title: 'Vascular Transit & Optical PPG',
    subtitleCal: 'Pulse Transit Time (PTT/PAT) · CUFF-ANCHORED MODEL',
    subtitleUncal: 'Pulse Transit Time (PTT/PAT) · UNCALIBRATED (NO mmHg)',
    scopeHeading: 'Optical PPG volume pulse',
    trendHeading: 'Beat-to-beat PTT/PAT (last 60 beats, ms)',
    shiftLabelPat: 'Relative Shift (ΔPAT)',
    shiftLabelPtt: 'Relative Shift (ΔPTT)',
    transitLabelPat: 'Transit Proxy (PAT)',
    transitLabelPtt: 'Pulse Transit (PTT)',
    pwvLabel: 'Pulse Wave Velocity',
    pwvUnit: 'm/s',
    bpLabel: 'Cuff-Anchored BP',
    sqiLabel: 'PPG Quality (SQI)',
    perfusionLabel: 'Perfusion Index',
    coachingPrefix: 'Vascular Transit',
    steps: ['Cover lens', 'Acquiring (hold still)', 'Measuring'],
    legend: ['foot', 'peak', 'notch', 'R'],
    audioProfileLabel: 'Optical Pulse-Transit Sonification'
  }
};

interface FrozenSnapshot {
  scope: PpgWindow;
  beats: number[];
  pat: number;
  ptt: number;
  pep: number;
  sqi: number;
  perfusion: number;
  deltaMs: number | null;
  sys: number;
  dia: number;
}

export const VascularTransitModule: React.FC<VascularTransitModuleProps> = ({
  id,
  index,
  metrics,
  diagnostics,
  sanitizerReport,
  isCameraActive = false,
  mlConfidence = 0,
  onCalibrate,
  onToggleCamera,
  epochRejected,
  artifactRate,
  isConnected,
  isSimulating,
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

  // Derive hardware vs simulator provenance safely even before App.tsx passes explicit flags
  const telemetrySource = diagnostics?.telemetry?.source;
  const effectiveSimulating = Boolean(isSimulating) || telemetrySource === 'SIMULATOR';
  const effectiveConnected =
    isConnected !== undefined
      ? isConnected
      : telemetrySource === 'POLAR_H10_PMD' || telemetrySource === 'BLE_HRM';

  const effectiveEpochRejected =
    Boolean(epochRejected) || Boolean(sanitizerReport?.epochRejected);
  const sanitizerArtifactRate = sanitizerReport
    ? Math.max(0, 1 - finiteNum(sanitizerReport.validEpochPct, 100) / 100)
    : 0;
  const effectiveArtifactRateProp = Math.max(finiteNum(artifactRate), sanitizerArtifactRate);

  // --- UI & Session State --------------------------------------------------
  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [calSys, setCalSys] = useState(120);
  const [calDia, setCalDia] = useState(80);
  const [nowClockMs, setNowClockMs] = useState<number>(() => Date.now());

  // Separate real-hardware persisted state from ephemeral demo/disconnected state
  const [storedAnchor, setStoredAnchor] = useState<CuffAnchor | null>(() => {
    const loaded = readJson<CuffAnchor | null>(ANCHOR_KEY, null);
    if (
      loaded &&
      typeof loaded.sys === 'number' &&
      typeof loaded.dia === 'number' &&
      typeof loaded.ptt === 'number' &&
      typeof loaded.ts === 'number'
    ) {
      return loaded;
    }
    return null;
  });
  const [expiredAnchorHours, setExpiredAnchorHours] = useState<number | null>(null);
  const [demoAnchor, setDemoAnchor] = useState<CuffAnchor | null>(null);
  const [storedReadings, setStoredReadings] = useState<VascularReading[]>(() => {
    const loaded = readJson<unknown>(LOG_KEY, []);
    return Array.isArray(loaded) ? (loaded as VascularReading[]) : [];
  });
  const [demoReadings, setDemoReadings] = useState<VascularReading[]>([]);

  // Strictly OFF by default on mount: no surprise haptics or audio
  const [hapticsOn, setHapticsOn] = useState(false);
  const [audioActive, setAudioActive] = useState<boolean>(() => vascularTransitAudio.isActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [confirmClearLog, setConfirmClearLog] = useState(false);
  const [goodSignalSec, setGoodSignalSec] = useState(0);
  const [frozen, setFrozen] = useState<FrozenSnapshot | null>(null);
  const [isPpgFresh, setIsPpgFresh] = useState<boolean>(() => {
    const w = readPpgWindow(1000);
    return w.t.length > 10 && performance.now() - w.latestPerf < PPG_FRESH_WINDOW_MS;
  });
  const [isBeatStreamFresh, setIsBeatStreamFresh] = useState<boolean>(
    () => (metrics.pttBeats?.length ?? 0) > 0
  );
  const [morphology, setMorphology] = useState<PpgMorphologySummary>({
    beatCount: 0,
    medianRiseTimeMs: null,
    medianNotchDelayMs: null,
    latestPatBracket: null
  });
  const [bridgeSnap, setBridgeSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );

  const isFrozen = frozen !== null;

  // Subscribe to unified central Breath Pacer bridge (zero duplicate internal pacer)
  useEffect(() => {
    return breathSessionBridge.subscribe(setBridgeSnap);
  }, []);

  const linkedPacer = useMemo(
    () =>
      resolveLinkedPacerInfo({
        bridgeSnap,
        pacerState,
        breathConfig,
        isPacerRunning
      }),
    [bridgeSnap, pacerState, breathConfig, isPacerRunning]
  );
  const linkedPacerRef = useRef(linkedPacer);
  linkedPacerRef.current = linkedPacer;

  // Subscribe to opt-in native audio engine (stays in sync on mute or arbiter preemption)
  const audioNoticeTimerRef = useRef<number | null>(null);
  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4200);
  }, []);

  useEffect(() => {
    return vascularTransitAudio.subscribe(setAudioActive);
  }, []);

  useEffect(() => {
    if (isHidden || !isPowered) {
      vascularTransitAudio.stop();
    }
    return () => {
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    };
  }, [isHidden, isPowered]);

  useEffect(() => {
    return () => {
      vascularTransitAudio.stop();
    };
  }, []);

  // --- Metrics Normalization -----------------------------------------------
  const rawPat = finiteNum(metrics.patMs);
  const rawPtt = finiteNum(metrics.pttMs);
  const rawPep = finiteNum(metrics.pepMs);
  const pepMeasured = metrics.pepMeasured === true;
  const rawSys = finiteNum(metrics.estSys);
  const rawDia = finiteNum(metrics.estDia);
  const rawSqi = finiteNum(metrics.ppgSignalQuality);
  const rawPerfusion = finiteNum(metrics.perfusionIndex);
  const rejectedPct = finiteNum(metrics.rejectedBeatPct);
  const conf = finiteNum(mlConfidence);
  const liveBeats = metrics.pttBeats || [];
  const cameraState = metrics.cameraState || 'OFF';
  const thermalState = metrics.thermalState || 'NORMAL';

  const pat = frozen ? frozen.pat : rawPat;
  const ptt = frozen ? frozen.ptt : rawPtt;
  const pep = frozen ? frozen.pep : rawPep;
  const sqi = frozen ? frozen.sqi : rawSqi;
  const perfusion = frozen ? frozen.perfusion : rawPerfusion;
  const sys = frozen ? frozen.sys : rawSys;
  const dia = frozen ? frozen.dia : rawDia;
  const displayBeats = frozen ? frozen.beats : liveBeats;

  const isHardwareMode = effectiveConnected && !effectiveSimulating;
  const activeAnchor = isHardwareMode ? storedAnchor : demoAnchor;
  const activeReadings = isHardwareMode ? storedReadings : demoReadings;

  // Authoritative gate (strict uncalibrated vs calibrated provenance, SQI, freshness, persistence)
  const gate = useMemo(
    () =>
      evaluateVascularGate({
        patMs: pat,
        pttMs: ptt,
        sqi,
        beatCount: displayBeats.length,
        cameraState,
        thermalState,
        calibrationStatus: metrics.calibrationStatus,
        estSys: sys,
        estDia: dia,
        anchor: activeAnchor,
        nowMs: nowClockMs,
        isCameraActive,
        isConnected: effectiveConnected,
        isSimulating: effectiveSimulating,
        epochRejected: effectiveEpochRejected,
        artifactRate: effectiveArtifactRateProp,
        rejectedBeatPct: rejectedPct,
        isPpgFresh,
        isBeatStreamFresh,
        isFrozen,
        goodSignalSec,
        calSys,
        calDia
      }),
    [
      pat,
      ptt,
      sqi,
      displayBeats.length,
      cameraState,
      thermalState,
      metrics.calibrationStatus,
      sys,
      dia,
      activeAnchor,
      nowClockMs,
      isCameraActive,
      effectiveConnected,
      effectiveSimulating,
      effectiveEpochRejected,
      effectiveArtifactRateProp,
      rejectedPct,
      isPpgFresh,
      isBeatStreamFresh,
      isFrozen,
      goodSignalSec,
      calSys,
      calDia
    ]
  );

  // Cached per-beat PTT trend statistics (strictly outside 60 fps canvas loop)
  const trendStats = useMemo(() => computePttTrendStats(displayBeats), [displayBeats]);

  // Only surface delta transit shift once 8-beat baseline has settled (never misleading +0.0 ms during warmup)
  const backendDeltaPat =
    typeof metrics.deltaPatMs === 'number' && Number.isFinite(metrics.deltaPatMs)
      ? metrics.deltaPatMs
      : null;
  const backendDeltaPtt =
    typeof metrics.deltaPttMs === 'number' && Number.isFinite(metrics.deltaPttMs)
      ? metrics.deltaPttMs
      : null;
  const primaryTransitMs = pepMeasured ? ptt : pat;
  const fallbackDeltaMs =
    trendStats.baselineSeedMs !== null && primaryTransitMs > 0
      ? primaryTransitMs - trendStats.baselineSeedMs
      : null;
  const liveDeltaMs = gate.baselineReady
    ? pepMeasured
      ? (backendDeltaPtt ?? backendDeltaPat ?? fallbackDeltaMs)
      : (backendDeltaPat ?? backendDeltaPtt ?? fallbackDeltaMs)
    : null;
  const primaryDeltaMs = frozen ? frozen.deltaMs : liveDeltaMs;

  const pwv = gate.signalOk ? computePulseWaveVelocity(ptt, ARTERIAL_PATH_M) : 0;

  // --- Cuff Anchor Sync & Strict Hardware Separation -----------------------
  const lastSyncedAnchorSigRef = useRef<string>('');
  useEffect(() => {
    const now = Date.now();
    if (isHardwareMode) {
      if (storedAnchor) {
        if (!isCuffAnchorValid(storedAnchor, now)) {
          const ageHrs = Math.max(CAL_STALE_HOURS, (now - storedAnchor.ts) / 3_600_000);
          setExpiredAnchorHours(ageHrs);
          onCalibrate?.(0, 0);
          writeJson(ANCHOR_KEY, null);
          setStoredAnchor(null);
          lastSyncedAnchorSigRef.current = 'HW:NONE';
        } else {
          setExpiredAnchorHours(null);
          const sig = `HW:${storedAnchor.sys}:${storedAnchor.dia}:${storedAnchor.ptt}:${storedAnchor.ts}`;
          if (lastSyncedAnchorSigRef.current !== sig || metrics.calibrationStatus !== 'CALIBRATED') {
            lastSyncedAnchorSigRef.current = sig;
            onCalibrate?.(storedAnchor.sys, storedAnchor.dia, storedAnchor.ptt);
          }
        }
      } else if (lastSyncedAnchorSigRef.current !== 'HW:NONE') {
        lastSyncedAnchorSigRef.current = 'HW:NONE';
        if (metrics.calibrationStatus === 'CALIBRATED') {
          onCalibrate?.(0, 0);
        }
      }
    } else {
      // Simulator or disconnected: NEVER restore persisted hardware cuff anchor into demo data
      if (demoAnchor && isCuffAnchorValid(demoAnchor, now)) {
        setExpiredAnchorHours(null);
        const sig = `DEMO:${demoAnchor.sys}:${demoAnchor.dia}:${demoAnchor.ptt}:${demoAnchor.ts}`;
        if (lastSyncedAnchorSigRef.current !== sig || metrics.calibrationStatus !== 'CALIBRATED') {
          lastSyncedAnchorSigRef.current = sig;
          onCalibrate?.(demoAnchor.sys, demoAnchor.dia, demoAnchor.ptt);
        }
      } else {
        if (demoAnchor) {
          setExpiredAnchorHours(Math.max(CAL_STALE_HOURS, (now - demoAnchor.ts) / 3_600_000));
          setDemoAnchor(null);
        }
        if (lastSyncedAnchorSigRef.current !== 'DEMO:NONE' || metrics.calibrationStatus === 'CALIBRATED') {
          lastSyncedAnchorSigRef.current = 'DEMO:NONE';
          onCalibrate?.(0, 0);
        }
      }
    }
  }, [isHardwareMode, storedAnchor, demoAnchor, metrics.calibrationStatus, onCalibrate]);

  // Expire active anchor dynamically during long sessions
  useEffect(() => {
    if (gate.anchorExpired && activeAnchor) {
      setExpiredAnchorHours(Math.max(CAL_STALE_HOURS, gate.anchorAgeHours));
      onCalibrate?.(0, 0);
      if (isHardwareMode) {
        writeJson(ANCHOR_KEY, null);
        setStoredAnchor(null);
      } else {
        setDemoAnchor(null);
      }
    }
  }, [gate.anchorExpired, gate.anchorAgeHours, activeAnchor, isHardwareMode, onCalibrate]);

  // --- Refs for 60 fps Canvases & Empty-Buffer Reset -----------------------
  const scopeScaleRef = useRef<{ lo: number; hi: number } | null>(null);
  const trendScaleRef = useRef<{ lo: number; hi: number } | null>(null);
  const marksCacheRef = useRef<{ key: string; marks: BeatMarks[]; summary: PpgMorphologySummary }>({
    key: '',
    marks: [],
    summary: { beatCount: 0, medianRiseTimeMs: null, medianNotchDelayMs: null, latestPatBracket: null }
  });
  const scopeXsRef = useRef<Float32Array>(new Float32Array(512));
  const scopeYsRef = useRef<Float32Array>(new Float32Array(512));
  const trendXsRef = useRef<Float32Array>(new Float32Array(64));
  const trendYsRef = useRef<Float32Array>(new Float32Array(64));
  const scopeHoverFracRef = useRef<number | null>(null);
  const trendHoverFracRef = useRef<number | null>(null);
  const breathByBeatRef = useRef<number[]>([]); // 0..1 breath volume aligned to recent PTT beats
  const prevBeatsRef = useRef<readonly number[]>(liveBeats);
  const lastBeatPerfRef = useRef<number>(liveBeats.length > 0 ? performance.now() : 0);
  const beatFlashRef = useRef<number>(0);

  // Clear stale caches whenever source mode switches or optical buffer resets to empty
  const prevSourceKeyRef = useRef<string>(`${effectiveConnected}:${effectiveSimulating}`);
  useEffect(() => {
    const key = `${effectiveConnected}:${effectiveSimulating}`;
    if (prevSourceKeyRef.current !== key) {
      prevSourceKeyRef.current = key;
      scopeScaleRef.current = null;
      trendScaleRef.current = null;
      marksCacheRef.current = {
        key: '',
        marks: [],
        summary: { beatCount: 0, medianRiseTimeMs: null, medianNotchDelayMs: null, latestPatBracket: null }
      };
      breathByBeatRef.current = [];
      lastBeatPerfRef.current = 0;
      setGoodSignalSec(0);
      setFrozen(null);
      setIsBeatStreamFresh(false);
      setMorphology({
        beatCount: 0,
        medianRiseTimeMs: null,
        medianNotchDelayMs: null,
        latestPatBracket: null
      });
    }
  }, [effectiveConnected, effectiveSimulating]);

  // Track real beat arrivals, empty-buffer resets, opt-in audio, and opt-in haptics
  const signalMetaRef = useRef({
    signalOk: gate.signalOk,
    signalNoisy: gate.signalNoisy,
    isHidden,
    isPowered,
    isFrozen,
    hapticsOn,
    isCameraActive,
    ptt,
    sqi,
    primaryDeltaMs
  });
  signalMetaRef.current = {
    signalOk: gate.signalOk,
    signalNoisy: gate.signalNoisy,
    isHidden,
    isPowered,
    isFrozen,
    hapticsOn,
    isCameraActive,
    ptt,
    sqi,
    primaryDeltaMs
  };

  useEffect(() => {
    const prev = prevBeatsRef.current;
    prevBeatsRef.current = liveBeats;

    if (liveBeats.length === 0) {
      // Empty-buffer reset: clear all stale trend/fiducial caches immediately
      trendScaleRef.current = null;
      breathByBeatRef.current = [];
      lastBeatPerfRef.current = 0;
      setIsBeatStreamFresh(false);
      setGoodSignalSec(0);
      if (cameraState === 'OFF' && !isCameraActive) {
        scopeScaleRef.current = null;
        marksCacheRef.current = {
          key: '',
          marks: [],
          summary: { beatCount: 0, medianRiseTimeMs: null, medianNotchDelayMs: null, latestPatBracket: null }
        };
        setMorphology({
          beatCount: 0,
          medianRiseTimeMs: null,
          medianNotchDelayMs: null,
          latestPatBracket: null
        });
      }
      return;
    }

    const arrived = countNewPttBeats(prev, liveBeats);
    if (arrived > 0) {
      lastBeatPerfRef.current = performance.now();
      setIsBeatStreamFresh(true);
      beatFlashRef.current = 1;

      const pacerVol = linkedPacerRef.current?.running ? linkedPacerRef.current.volume01 : NaN;
      for (let i = 0; i < arrived; i++) {
        breathByBeatRef.current.push(pacerVol);
      }
      if (breathByBeatRef.current.length > 60) {
        breathByBeatRef.current = breathByBeatRef.current.slice(-60);
      }

      const meta = signalMetaRef.current;
      if (!meta.isHidden && meta.isPowered && !meta.isFrozen && meta.signalOk && !meta.signalNoisy) {
        if (vascularTransitAudio.isActive()) {
          vascularTransitAudio.triggerPulseArrival(meta.ptt, meta.primaryDeltaMs, meta.sqi);
        }
        if (meta.hapticsOn && meta.isCameraActive && typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(5);
        }
      }
    }
  }, [liveBeats, cameraState, isCameraActive]);

  // Unified 500 ms freshness watchdog + calibration settle timer (strictly paused when isHidden || !isPowered)
  const goodSignalTickAccRef = useRef(0);
  const clockTickCountRef = useRef(0);
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const iv = window.setInterval(() => {
      const now = performance.now();
      const win = readPpgWindow(1200);
      const nextPpgFresh = win.t.length > 10 && now - win.latestPerf < PPG_FRESH_WINDOW_MS;
      setIsPpgFresh(prev => (prev === nextPpgFresh ? prev : nextPpgFresh));

      const nextBeatFresh =
        lastBeatPerfRef.current > 0 && now - lastBeatPerfRef.current < BEAT_STALE_MS;
      setIsBeatStreamFresh(prev => (prev === nextBeatFresh ? prev : nextBeatFresh));

      const meta = signalMetaRef.current;
      if (meta.signalOk && !meta.signalNoisy && !meta.isFrozen) {
        goodSignalTickAccRef.current += 0.5;
        if (goodSignalTickAccRef.current >= 1) {
          goodSignalTickAccRef.current -= 1;
          setGoodSignalSec(s => Math.min(s + 1, 999));
        }
      } else {
        goodSignalTickAccRef.current = 0;
        setGoodSignalSec(s => (s === 0 ? 0 : 0));
      }

      clockTickCountRef.current += 1;
      if (clockTickCountRef.current % 30 === 0) {
        setNowClockMs(Date.now());
      }
    }, 500);
    return () => window.clearInterval(iv);
  }, [isHidden, isPowered]);

  // --- Actions -------------------------------------------------------------
  const handleToggleAudio = useCallback(() => {
    if (vascularTransitAudio.isActive()) {
      vascularTransitAudio.stop();
      return;
    }
    const started = vascularTransitAudio.start();
    if (!started) {
      flashAudioNotice(
        isIntuitive
          ? 'App audio is muted. Unmute the master sound control to hear pulse tones.'
          : 'Master audio is muted in AudioArbiter. Unmute app audio to enable pulse sonification.'
      );
    }
  }, [flashAudioNotice, isIntuitive]);

  const handleToggleFreeze = useCallback(() => {
    setFrozen(prev => {
      if (prev) return null;
      return {
        scope: readPpgWindow(SCOPE_WINDOW_MS + 500),
        beats: [...liveBeats],
        pat: rawPat,
        ptt: rawPtt,
        pep: rawPep,
        sqi: rawSqi,
        perfusion: rawPerfusion,
        deltaMs: liveDeltaMs,
        sys: rawSys,
        dia: rawDia
      };
    });
  }, [liveBeats, rawPat, rawPtt, rawPep, rawSqi, rawPerfusion, liveDeltaMs, rawSys, rawDia]);

  const handleLinkedPacerAction = useCallback(() => {
    if (linkedPacer?.running) {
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
      onSetPacerRate(RESONANT_PACER_BPM, true, RESONANT_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RESONANT_PACER_BPM, true, RESONANT_INHALE_FRAC);
    } else if (bridgeSnap?.onToggleRun) {
      bridgeSnap.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [linkedPacer, onStopPacer, onSetPacerRate, bridgeSnap, onOpenBreathPacer]);

  const canControlLinkedPacer = Boolean(
    onSetPacerRate || onStopPacer || onOpenBreathPacer || bridgeSnap?.onSetRateBpm || bridgeSnap?.onToggleRun
  );

  const lockAnchor = () => {
    if (!gate.canLockCuff) return;
    const next: CuffAnchor = { sys: calSys, dia: calDia, ptt, ts: Date.now() };
    setExpiredAnchorHours(null);
    onCalibrate?.(next.sys, next.dia, next.ptt);
    if (gate.canPersistHardware) {
      writeJson(ANCHOR_KEY, next);
      setStoredAnchor(next);
    } else {
      // Demo / simulator or disconnected: session-only in memory, NEVER localStorage
      setDemoAnchor(next);
    }
    setNowClockMs(next.ts);
    setShowCalibrate(false);
  };

  const clearAnchor = () => {
    setExpiredAnchorHours(null);
    onCalibrate?.(0, 0);
    if (isHardwareMode) {
      writeJson(ANCHOR_KEY, null);
      setStoredAnchor(null);
    } else {
      setDemoAnchor(null);
    }
  };

  const canSaveAnyReading =
    gate.canPersistHardware || (effectiveSimulating && gate.signalOk && !isFrozen);

  const saveReading = () => {
    if (!canSaveAnyReading) return;
    const r: VascularReading = {
      ts: Date.now(),
      ptt: Math.round(ptt),
      pat: Math.round(pat),
      pwv: Math.round(pwv * 10) / 10,
      // Strict uncalibrated provenance: never store fabricated mmHg
      sys: gate.canShowMmHg ? Math.round(sys) : 0,
      dia: gate.canShowMmHg ? Math.round(dia) : 0,
      sqi: Math.round(sqi),
      calibrated: gate.canShowMmHg,
      pepMeasured,
      source: gate.canPersistHardware ? 'HARDWARE' : 'DEMO'
    };
    if (gate.canPersistHardware) {
      const next = [r, ...storedReadings].slice(0, MAX_LOG);
      writeJson(LOG_KEY, next);
      setStoredReadings(next);
    } else {
      setDemoReadings(prev => [r, ...prev].slice(0, MAX_LOG));
    }
  };

  const deleteReading = (ts: number) => {
    if (isHardwareMode) {
      const next = storedReadings.filter(r => r.ts !== ts);
      writeJson(LOG_KEY, next);
      setStoredReadings(next);
    } else {
      setDemoReadings(prev => prev.filter(r => r.ts !== ts));
    }
  };

  const clearLog = () => {
    if (!confirmClearLog) {
      setConfirmClearLog(true);
      window.setTimeout(() => setConfirmClearLog(false), 4000);
      return;
    }
    if (isHardwareMode) {
      writeJson(LOG_KEY, null);
      setStoredReadings([]);
    } else {
      setDemoReadings([]);
    }
    setConfirmClearLog(false);
  };

  const exportCsv = () => {
    if (activeReadings.length === 0) return;
    const csv = formatVascularCsv(activeReadings);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vascular-transit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // --- 60 fps Live PPG Scope Renderer --------------------------------------
  const scopeDrawStateRef = useRef({
    isCameraActive,
    isDarkMode,
    cameraState,
    lens,
    copy,
    frozenScope: frozen?.scope ?? null,
    stage: gate.stage,
    effectiveSimulating
  });
  scopeDrawStateRef.current = {
    isCameraActive,
    isDarkMode,
    cameraState,
    lens,
    copy,
    frozenScope: frozen?.scope ?? null,
    stage: gate.stage,
    effectiveSimulating
  };

  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  useEffect(() => {
    if (viewMode === 'LAB') {
      setMorphology(marksCacheRef.current.summary);
    }
  }, [viewMode]);

  const lastMorphCommitRef = useRef<string>('');

  const handleScopeDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      isCameraActive: camOn,
      isDarkMode: dark,
      cameraState: camState,
      lens: curLens,
      copy: curCopy,
      frozenScope,
      stage,
      effectiveSimulating: sim
    } = scopeDrawStateRef.current;

    ctx.clearRect(0, 0, width, height);
    const padX = 12;
    const padTop = 24;
    const padBot = 18;
    const plotW = Math.max(10, width - padX * 2);
    const plotH = Math.max(10, height - padTop - padBot);
    const muted = dark ? '#94a3b8' : '#475569';
    const gridStroke = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.08)';

    // Subtle 1-second vertical grid
    ctx.strokeStyle = gridStroke;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const x = padX + (plotW * i) / 5;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();
    }

    const win = frozenScope ?? readPpgWindow(SCOPE_WINDOW_MS + 500);
    const now = performance.now();
    const fresh = frozenScope
      ? win.t.length > 10
      : win.t.length > 10 && now - win.latestPerf < PPG_FRESH_WINDOW_MS;

    if (!fresh) {
      scopeScaleRef.current = null;
      const cx = width / 2;
      const cy = padTop + plotH / 2;
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.18)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy - 4, 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = muted;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      const emptyMsg =
        stage === 'COOLING'
          ? curLens === 'INTUITIVE'
            ? 'Camera flash cooling down (45 s safety limit)'
            : 'Torch thermal cooldown active (45 s limit)'
          : camOn
            ? curLens === 'INTUITIVE'
              ? 'Cover the back camera and flash gently with one fingertip'
              : 'Cover rear camera and LED gently with fingertip (do not press hard)'
            : curLens === 'INTUITIVE'
              ? 'Turn on the camera or run demo mode to view your live pulse wave'
              : 'Start Camera PPG (or Demo Mode) to stream optical PPG waveform';
      ctx.fillText(emptyMsg, cx, height - 10, Math.max(40, width - 20));
      ctx.textAlign = 'left';
      return;
    }

    // Smooth 60 fps right edge extrapolation (clamped when live; static when frozen)
    const extrapMs = frozenScope ? 0 : Math.min(160, Math.max(0, now - win.latestPerf));
    const rightT = win.latestT + extrapMs;
    const leftT = rightT - SCOPE_WINDOW_MS;

    // Eased autoscale via glide (frame-rate independent, zero jump)
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < win.v.length; i++) {
      if (win.t[i] < leftT) continue;
      const vi = win.v[i];
      if (vi < lo) lo = vi;
      if (vi > hi) hi = vi;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = 0;
      hi = 1;
    }
    const span = Math.max(0.01, hi - lo);
    const tLo = lo - span * 0.14;
    const tHi = hi + span * 0.14;
    if (!scopeScaleRef.current) {
      scopeScaleRef.current = { lo: tLo, hi: tHi };
    } else {
      scopeScaleRef.current.lo = glide(scopeScaleRef.current.lo, tLo, 1.4, dt);
      scopeScaleRef.current.hi = glide(scopeScaleRef.current.hi, tHi, 1.4, dt);
    }

    const sLo = scopeScaleRef.current.lo;
    const sHi = Math.max(sLo + 0.01, scopeScaleRef.current.hi);
    const xOf = (t: number) => padX + ((t - leftT) / SCOPE_WINDOW_MS) * plotW;
    const yOf = (v: number) => padTop + plotH - ((v - sLo) / (sHi - sLo)) * plotH;

    // Collect strictly visible monotonic points into pre-allocated typed buffers
    const totalPts = win.t.length;
    if (scopeXsRef.current.length < totalPts) {
      scopeXsRef.current = new Float32Array(Math.max(totalPts * 2, 512));
      scopeYsRef.current = new Float32Array(Math.max(totalPts * 2, 512));
    }
    const xs = scopeXsRef.current;
    const ys = scopeYsRef.current;
    let nPts = 0;
    for (let i = 0; i < totalPts; i++) {
      const ti = win.t[i];
      if (ti < leftT - 120) continue;
      const x = xOf(ti);
      if (nPts > 0 && x <= xs[nPts - 1] + 0.1) continue;
      xs[nPts] = x;
      ys[nPts] = yOf(win.v[i]);
      nPts += 1;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padX, padTop - 4, plotW, plotH + 18);
    ctx.clip();

    const traceColor = dark ? '#fb7185' : '#e11d48';
    const footColor = dark ? '#2dd4bf' : '#0d9488';
    const peakColor = dark ? '#fda4af' : '#be123c';
    const notchColor = dark ? '#fbbf24' : '#d97706';
    const rPeakColor = dark ? '#38bdf8' : '#0284c7';

    if (nPts >= 2) {
      // Under-curve vertical gradient fill bounded by monotone cubic spline
      const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      grad.addColorStop(0, dark ? 'rgba(244, 63, 94, 0.22)' : 'rgba(225, 29, 72, 0.14)');
      grad.addColorStop(1, 'rgba(244, 63, 94, 0)');

      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, nPts, false);
      ctx.lineTo(xs[nPts - 1], padTop + plotH);
      ctx.lineTo(xs[0], padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Primary smooth C1 monotone spline trace
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, nPts, false);
      ctx.strokeStyle = traceColor;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Live leading tip glow
      const tipX = xs[nPts - 1];
      const tipY = ys[nPts - 1];
      ctx.fillStyle = traceColor;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fiducial detection cached per sample arrival (zero redundant work between 60 fps frames)
    const cacheKey = `${win.latestT}:${win.t.length}:${win.rPeaks.length}`;
    if (marksCacheRef.current.key !== cacheKey) {
      const marks = detectPpgBeatMarks(win.t, win.v);
      const summary = computePpgMorphologySummary(marks, win.rPeaks, leftT, rightT);
      marksCacheRef.current = { key: cacheKey, marks, summary };

      const commitKey = `${summary.beatCount}:${summary.medianRiseTimeMs !== null ? Math.round(summary.medianRiseTimeMs) : -1}:${summary.medianNotchDelayMs !== null ? Math.round(summary.medianNotchDelayMs) : -1}`;
      if (viewModeRef.current === 'LAB' && commitKey !== lastMorphCommitRef.current) {
        lastMorphCommitRef.current = commitKey;
        setMorphology(summary);
      }
    }
    const { marks, summary } = marksCacheRef.current;

    // ECG R-peak vertical reference markers
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.38)' : 'rgba(2, 132, 199, 0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i < win.rPeaks.length; i++) {
      const r = win.rPeaks[i];
      if (r < leftT || r > rightT) continue;
      const rx = xOf(r);
      ctx.beginPath();
      ctx.moveTo(rx, padTop);
      ctx.lineTo(rx, padTop + plotH);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Beat fiducials: foot, peak, dicrotic notch
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      if (m.foot) {
        ctx.fillStyle = footColor;
        ctx.beginPath();
        ctx.arc(xOf(m.foot.t), yOf(m.foot.v), 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = peakColor;
      ctx.beginPath();
      ctx.arc(xOf(m.peak.t), yOf(m.peak.v), 2.6, 0, Math.PI * 2);
      ctx.fill();
      if (m.notch) {
        ctx.fillStyle = notchColor;
        ctx.beginPath();
        ctx.arc(xOf(m.notch.t), yOf(m.notch.v), 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Latest PAT bracket (R-peak -> intersecting-tangent PPG foot)
    if (summary.latestPatBracket) {
      const bx0 = xOf(summary.latestPatBracket.rTime);
      const bx1 = xOf(summary.latestPatBracket.footTime);
      if (bx1 > padX && bx0 < padX + plotW) {
        const y = padTop + plotH + 9;
        ctx.strokeStyle = rPeakColor;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(bx0, y - 5);
        ctx.lineTo(bx0, y);
        ctx.lineTo(bx1, y);
        ctx.lineTo(bx1, y - 5);
        ctx.stroke();

        ctx.fillStyle = rPeakColor;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        const patLabel =
          curLens === 'INTUITIVE'
            ? `${Math.round(summary.latestPatBracket.ms)} ms`
            : `PAT ${Math.round(summary.latestPatBracket.ms)} ms`;
        ctx.fillText(patLabel, (bx0 + bx1) * 0.5, y - 7);
        ctx.textAlign = 'left';
      }
    }

    // Optional hover crosshair readout (ref-based, zero React re-renders)
    const hoverFrac = scopeHoverFracRef.current;
    if (hoverFrac !== null && hoverFrac >= 0 && hoverFrac <= 1) {
      const hx = padX + hoverFrac * plotW;
      const hoverT = leftT + hoverFrac * SCOPE_WINDOW_MS;
      const ageSec = Math.max(0, (rightT - hoverT) / 1000);
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.3)' : 'rgba(15, 23, 42, 0.25)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      ctx.font = '10px monospace';
      ctx.textAlign = hoverFrac > 0.78 ? 'right' : 'left';
      ctx.fillText(`-${ageSec.toFixed(2)} s`, hoverFrac > 0.78 ? hx - 5 : hx + 5, padTop + 11);
      ctx.textAlign = 'left';
    }

    ctx.restore();

    // Header label + fiducial legend + source tag
    ctx.font = '10px monospace';
    ctx.fillStyle = muted;
    ctx.fillText(curCopy.scopeHeading, padX + 2, 14);

    const legendEntries: [string, string][] = [
      [footColor, curCopy.legend[0]],
      [peakColor, curCopy.legend[1]],
      [notchColor, curCopy.legend[2]],
      [rPeakColor, curCopy.legend[3]]
    ];
    ctx.textAlign = 'right';
    let lx = width - padX;
    const srcTag = frozenScope
      ? 'FROZEN'
      : sim
        ? curLens === 'INTUITIVE'
          ? 'DEMO'
          : 'SIM'
        : camOn
          ? curLens === 'INTUITIVE'
            ? 'CAMERA'
            : `CAM · ${camState}`
          : 'IDLE';
    ctx.fillStyle = frozenScope ? notchColor : muted;
    ctx.fillText(srcTag, lx, 14);
    lx -= ctx.measureText(srcTag).width + 10;

    if (width >= 340) {
      for (let i = legendEntries.length - 1; i >= 0; i--) {
        const [color, label] = legendEntries[i];
        ctx.fillStyle = muted;
        ctx.fillText(label, lx, 14);
        lx -= ctx.measureText(label).width + 4;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(lx - 2, 10.5, 2.6, 0, Math.PI * 2);
        ctx.fill();
        lx -= 11;
      }
    }
    ctx.textAlign = 'left';
  }, []);

  // --- 60 fps Fluid Beat-to-Beat PTT Trend Renderer ------------------------
  const calRefMs = gate.isCalibrated ? finiteNum(metrics.calibrationPttMs || activeAnchor?.ptt) : 0;
  const baselineRefMs = gate.baselineReady && trendStats.baselineSeedMs !== null ? trendStats.baselineSeedMs : 0;
  const targetTrendBounds = useMemo(
    () => computeTrendBounds(displayBeats, [calRefMs, baselineRefMs]),
    [displayBeats, calRefMs, baselineRefMs]
  );

  const trendDrawStateRef = useRef({
    beats: displayBeats,
    bounds: targetTrendBounds,
    calRefMs,
    baselineRefMs,
    isDarkMode,
    lens,
    pepMeasured,
    isFrozen
  });
  trendDrawStateRef.current = {
    beats: displayBeats,
    bounds: targetTrendBounds,
    calRefMs,
    baselineRefMs,
    isDarkMode,
    lens,
    pepMeasured,
    isFrozen
  };

  const handleTrendDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      beats,
      bounds,
      calRefMs: calRef,
      baselineRefMs: baseRef,
      isDarkMode: dark,
      lens: curLens,
      pepMeasured: hasPep
    } = trendDrawStateRef.current;

    ctx.clearRect(0, 0, width, height);
    const padL = 38;
    const padR = 10;
    const padTop = 12;
    const padBot = 14;
    const w = Math.max(10, width - padL - padR);
    const h = Math.max(10, height - padTop - padBot);
    const muted = dark ? '#94a3b8' : '#475569';
    const gridStroke = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.08)';
    const lineColor = dark ? '#2dd4bf' : '#0d9488';

    ctx.font = '10px monospace';
    if (beats.length < 2) {
      trendScaleRef.current = null;
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(
        curLens === 'INTUITIVE'
          ? 'Your beat-by-beat pulse travel time appears after a few clean beats'
          : `Beat-to-beat ${hasPep ? 'PTT' : 'PAT'} trend appears after 2+ accepted beats`,
        width / 2,
        height / 2 + 3
      );
      ctx.textAlign = 'left';
      return;
    }

    if (!trendScaleRef.current) {
      trendScaleRef.current = { lo: bounds.lo, hi: bounds.hi };
    } else {
      trendScaleRef.current.lo = glide(trendScaleRef.current.lo, bounds.lo, 4.2, dt);
      trendScaleRef.current.hi = glide(trendScaleRef.current.hi, bounds.hi, 4.2, dt);
    }

    const lo = trendScaleRef.current.lo;
    const hi = Math.max(lo + 5, trendScaleRef.current.hi);
    const maxSlots = 60;
    const offset = Math.max(0, maxSlots - beats.length);
    const xOfSlot = (slot: number) => padL + (slot / (maxSlots - 1)) * w;
    const yOf = (v: number) => padTop + h - ((v - lo) / (hi - lo)) * h;

    // Horizontal reference guides
    ctx.strokeStyle = gridStroke;
    ctx.lineWidth = 1;
    [padTop, padTop + h * 0.5, padTop + h].forEach(gy => {
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + w, gy);
      ctx.stroke();
    });

    // Optional unified Breath Pacer phase ribbon (softly marks exhale intervals)
    const breathVals = breathByBeatRef.current;
    if (breathVals.length >= 2) {
      const bCount = Math.min(beats.length, breathVals.length);
      const bStart = breathVals.length - bCount;
      ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(2, 132, 199, 0.07)';
      for (let i = 0; i < bCount; i++) {
        const bv = breathVals[bStart + i];
        if (!Number.isFinite(bv)) continue;
        const slot = offset + (beats.length - bCount) + i;
        const x = xOfSlot(slot);
        const colW = w / (maxSlots - 1);
        const bh = Math.max(2, bv * h * 0.35);
        ctx.fillRect(x - colW * 0.45, padTop + h - bh, colW * 0.9, bh);
      }
    }

    // Y-axis bounds labels
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(hi)}`, padL - 5, padTop + 4);
    ctx.fillText(`${Math.round(lo)}`, padL - 5, padTop + h + 2);
    ctx.textAlign = 'left';

    // Session baseline reference line
    if (baseRef > 0) {
      const by = Math.max(padTop, Math.min(padTop + h, yOf(baseRef)));
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.42)' : 'rgba(71, 85, 105, 0.38)';
      ctx.beginPath();
      ctx.moveTo(padL, by);
      ctx.lineTo(padL + w, by);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = muted;
      ctx.fillText(
        curLens === 'INTUITIVE' ? `start ${Math.round(baseRef)} ms` : `base ${Math.round(baseRef)} ms`,
        padL + 4,
        Math.max(padTop + 9, by - 3)
      );
    }

    // Cuff anchor reference line (only when validly calibrated)
    if (calRef > 0) {
      const cy = Math.max(padTop, Math.min(padTop + h, yOf(calRef)));
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = dark ? 'rgba(16, 185, 129, 0.72)' : 'rgba(5, 150, 105, 0.72)';
      ctx.beginPath();
      ctx.moveTo(padL, cy);
      ctx.lineTo(padL + w, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = dark ? '#34d399' : '#047857';
      ctx.textAlign = 'right';
      ctx.fillText(
        curLens === 'INTUITIVE' ? `cuff ${Math.round(calRef)} ms` : `cuff ref ${Math.round(calRef)}`,
        padL + w - 4,
        Math.max(padTop + 9, cy - 3)
      );
      ctx.textAlign = 'left';
    }

    // Monotone cubic spline over real beat-to-beat PTT/PAT values
    const n = beats.length;
    if (trendXsRef.current.length < n) {
      trendXsRef.current = new Float32Array(Math.max(n, 64));
      trendYsRef.current = new Float32Array(Math.max(n, 64));
    }
    const xs = trendXsRef.current;
    const ys = trendYsRef.current;
    for (let i = 0; i < n; i++) {
      xs[i] = xOfSlot(offset + i);
      ys[i] = yOf(beats[i]);
    }

    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + h);
    grad.addColorStop(0, dark ? 'rgba(45, 212, 191, 0.20)' : 'rgba(13, 148, 136, 0.14)');
    grad.addColorStop(1, 'rgba(45, 212, 191, 0)');
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n, false);
    ctx.lineTo(xs[n - 1], padTop + h);
    ctx.lineTo(xs[0], padTop + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n, false);
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Decay subtle arrival pulse ring on the newest beat dot
    beatFlashRef.current = Math.max(0, beatFlashRef.current - dt * 2.4);
    const lastX = xs[n - 1];
    const lastY = ys[n - 1];
    if (beatFlashRef.current > 0.02) {
      ctx.strokeStyle = dark
        ? `rgba(45, 212, 191, ${(beatFlashRef.current * 0.55).toFixed(2)})`
        : `rgba(13, 148, 136, ${(beatFlashRef.current * 0.5).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 3 + (1 - beatFlashRef.current) * 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = lineColor;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Pointer hover inspection on PTT trend
    const hoverFrac = trendHoverFracRef.current;
    if (hoverFrac !== null && hoverFrac >= 0 && hoverFrac <= 1) {
      const hx = padL + hoverFrac * w;
      let nearestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(xs[i] - hx);
        if (d < bestDist) {
          bestDist = d;
          nearestIdx = i;
        }
      }
      const px = xs[nearestIdx];
      const py = ys[nearestIdx];
      const val = beats[nearestIdx];
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.25)';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(px, padTop);
      ctx.lineTo(px, padTop + h);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();

      const beatsAgo = n - 1 - nearestIdx;
      const tip = `${Math.round(val)} ms (${beatsAgo === 0 ? 'latest' : `-${beatsAgo}b`})`;
      ctx.textAlign = px > padL + w * 0.65 ? 'right' : 'left';
      ctx.fillText(tip, px > padL + w * 0.65 ? px - 6 : px + 6, padTop + 10);
      ctx.textAlign = 'left';
    }
  }, []);

  // --- Derived Display Values & Coaching Copy ------------------------------
  const pttColor = !gate.signalOk
    ? isDarkMode
      ? '#94a3b8'
      : '#64748b'
    : ptt < 140
      ? isDarkMode
        ? '#fbbf24'
        : '#b45309'
      : isDarkMode
        ? '#2dd4bf'
        : '#0f766e';

  const sqiColor =
    sqi >= 70
      ? isDarkMode
        ? '#2dd4bf'
        : '#0f766e'
      : sqi >= MIN_PPG_SQI
        ? isDarkMode
          ? '#fbbf24'
          : '#b45309'
        : isDarkMode
          ? '#f87171'
          : '#dc2626';

  const placementStep = !isCameraActive
    ? -1
    : cameraState === 'COVER_LENS'
      ? 0
      : cameraState === 'MEASURING' && sqi >= MIN_PPG_SQI
        ? 2
        : 1;

  const statusLine = useMemo(() => {
    if (gate.thermalCooling) {
      return isIntuitive
        ? 'Camera flash cooling down (45 s heat limit)'
        : 'Torch Thermal Cooldown (45 s auto-stop)';
    }
    if (gate.stage === 'STALE') {
      return isIntuitive
        ? 'Pulse feed paused — waiting for fresh optical signal'
        : 'Optical/beat stream stale — readouts & persistence paused';
    }
    if (gate.stage === 'NOISY') {
      return isIntuitive
        ? `Signal noisy (clarity ${Math.round(sqi)}%) — hold fingertip still`
        : `SQI gate active · SQI ${Math.round(sqi)}% · Artifacts ${Math.round(gate.effectiveArtifactRate * 100)}%`;
    }
    if (gate.stage === 'WARMUP') {
      return isIntuitive
        ? `Building your starting baseline (${gate.warmupBeats} of ${BASELINE_WARMUP_BEATS} clean beats)`
        : `Warming up baseline (${gate.warmupBeats}/${BASELINE_WARMUP_BEATS} beats) · SQI ${Math.round(sqi)}% · ${pepMeasured ? `PEP ${Math.round(pep)} ms (SCG)` : 'PAT Proxy'}`;
    }
    if (isIntuitive) {
      return gate.signalOk
        ? `Clear pulse signal${gate.isCalibrated ? ' · matched to your cuff' : ' · tracking relative speed shift'}${effectiveSimulating ? ' · Demo' : ''}`
        : 'Waiting for a clear fingertip pulse';
    }
    return `SQI ${Math.round(sqi)}% · PI ${perfusion.toFixed(1)}% · ${
      pepMeasured ? `PEP ${Math.round(pep)} ms (SCG)` : 'PEP Unmeasured (PAT Proxy)'
    } · ${effectiveSimulating ? 'SIMULATED MODEL' : effectiveConnected ? 'LIVE HARDWARE' : 'NO STRAP'}${
      conf > 0 ? ` · Model ${Math.round(conf)}%` : ''
    }${rejectedPct > 0 ? ` · ${Math.round(rejectedPct)}% beats rejected` : ''}`;
  }, [
    gate,
    isIntuitive,
    sqi,
    pepMeasured,
    pep,
    perfusion,
    effectiveSimulating,
    effectiveConnected,
    conf,
    rejectedPct
  ]);

  const coachingCue = useMemo(() => {
    if (gate.thermalCooling) {
      return isIntuitive
        ? 'Let the camera flash cool for a moment before starting another reading.'
        : 'Camera torch reached the 45-second thermal guard; allow LED cooldown before restarting optical PPG.';
    }
    if (gate.stage === 'STANDBY' || gate.stage === 'ACQUIRING') {
      return isIntuitive
        ? 'Rest a fingertip lightly over the rear camera and flash without pressing hard so capillary blood flow stays strong.'
        : 'Place a fingertip lightly over the optical sensor without blanching capillaries to capture a crisp systolic foot and dicrotic notch.';
    }
    if (gate.stage === 'STALE') {
      return isIntuitive
        ? 'No fresh pulse frames arrived recently. Check your finger placement or sensor connection.'
        : 'PPG or ECG beat feed stalled past freshness threshold; baseline updates and logging are paused until live beats resume.';
    }
    if (gate.stage === 'NOISY') {
      return isIntuitive
        ? 'Hold your hand relaxed and still until signal clarity climbs above 50%.'
        : `High optical noise or beat artifact rate (${Math.round(gate.effectiveArtifactRate * 100)}%) — hold steady until SQI >= ${MIN_PPG_SQI}% and artifacts <= ${Math.round(ARTIFACT_GATE_RATE * 100)}%.`;
    }
    if (gate.stage === 'WARMUP') {
      return isIntuitive
        ? `Settling your starting baseline (${gate.warmupBeats}/${BASELINE_WARMUP_BEATS} beats). Breathe gently and keep your finger steady.`
        : `Acquiring ${BASELINE_WARMUP_BEATS}-beat baseline reference (${gate.warmupBeats}/${BASELINE_WARMUP_BEATS}) before computing relative transit shift.`;
    }
    if (primaryDeltaMs !== null && primaryDeltaMs >= 3) {
      return isIntuitive
        ? `Pulse travel slowed by +${primaryDeltaMs.toFixed(1)} ms from your starting baseline — a sign of softer, more relaxed blood vessels.`
        : `${pepMeasured ? 'PTT' : 'PAT'} lengthened by +${primaryDeltaMs.toFixed(1)} ms vs session baseline, consistent with peripheral vasodilation / lower sympathetic vascular tone.`;
    }
    if (primaryDeltaMs !== null && primaryDeltaMs <= -3) {
      return isIntuitive
        ? `Pulse travel sped up by ${primaryDeltaMs.toFixed(1)} ms from your start. Try a few slow, easy exhales to let vessels soften.`
        : `${pepMeasured ? 'PTT' : 'PAT'} shortened by ${primaryDeltaMs.toFixed(1)} ms vs baseline (higher transient arterial tone). Slow paced breathing can probe compliance reserve.`;
    }
    return isIntuitive
      ? 'Your pulse speed is steady near your starting baseline. Slow, longer exhales gently relax arterial tone.'
      : `Relative ${pepMeasured ? 'PTT' : 'PAT'} is stable near baseline. Without a same-session cuff anchor, track relative ms shift rather than mmHg.`;
  }, [gate, isIntuitive, primaryDeltaMs, pepMeasured]);

  const headerValue = gate.thermalCooling
    ? 'Cooldown'
    : gate.stage === 'STANDBY'
      ? isIntuitive
        ? 'Off'
        : 'Standby'
      : gate.stage === 'ACQUIRING'
        ? 'Acquiring'
        : gate.stage === 'STALE'
          ? 'Stale'
          : gate.stage === 'NOISY'
            ? isIntuitive
              ? 'Weak signal'
              : 'SQI Gate'
            : gate.stage === 'WARMUP'
              ? `${gate.warmupBeats}/${BASELINE_WARMUP_BEATS} b`
              : primaryDeltaMs !== null
                ? `${primaryDeltaMs >= 0 ? '+' : ''}${primaryDeltaMs.toFixed(0)}`
                : `${Math.round(primaryTransitMs)}`;

  const headerLabel =
    gate.stage === 'TRACKING'
      ? primaryDeltaMs !== null
        ? `Δ${pepMeasured ? 'PTT' : 'PAT'}`
        : pepMeasured
          ? 'PTT'
          : 'PAT'
      : undefined;

  const headerUnit = gate.stage === 'TRACKING' ? 'ms' : undefined;

  const audioTuningSummary = gate.signalOk
    ? `${pepMeasured ? 'PTT' : 'PAT'} ${Math.round(primaryTransitMs)} ms · SQI ${Math.round(sqi)}%`
    : 'Standby';

  const haloIntensity = gate.signalOk ? Math.max(0.25, Math.min(1, sqi / 100)) : 0.15;

  // High-contrast theme-aware helpers
  const panelSurface = isDarkMode
    ? 'bg-slate-900/60 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: LENS_COPY.INTUITIVE.title,
        empirical: LENS_COPY.CLASSICAL.title
      }}
      subtitle={{
        intuitive: gate.isCalibrated ? LENS_COPY.INTUITIVE.subtitleCal : LENS_COPY.INTUITIVE.subtitleUncal,
        empirical: gate.isCalibrated ? LENS_COPY.CLASSICAL.subtitleCal : LENS_COPY.CLASSICAL.subtitleUncal
      }}
      icon={<Droplet className="w-4 h-4 text-rose-500 dark:text-rose-400" />}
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
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => vascularTransitAudio.stop(),
        onPreempt: () => vascularTransitAudio.stop(),
        profileLabel: copy.audioProfileLabel,
        tuningSummary: audioTuningSummary
      }}
      coachingCue={coachingCue}
      coachingPrefix={copy.coachingPrefix}
      coachingAccentColor={gate.thermalCooling ? '#f59e0b' : '#f43f5e'}
      haloAccentHex={gate.signalOk ? '#2dd4bf' : '#f43f5e'}
      haloIntensity={haloIntensity}
      headerContent={
        <HeaderStatusReadout
          label={headerLabel}
          value={headerValue}
          unit={headerUnit}
          accentColor={gate.thermalCooling ? '#f59e0b' : pttColor}
        />
      }
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Layer 2 Canonical Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<ViewMode>
                value={viewMode}
                onChange={setViewMode}
                accent="rose"
                isDarkMode={isDarkMode}
                ariaLabel="Vascular view mode"
                options={[
                  { value: 'FOCUS', label: 'Focus' },
                  { value: 'LAB', label: 'Lab' }
                ]}
              />
              {onToggleCamera && (
                <ActionToggleButton
                  active={isCameraActive}
                  onClick={onToggleCamera}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  icon={isCameraActive ? <CameraOff size={12} /> : <Camera size={12} />}
                  label={
                    isCameraActive
                      ? isIntuitive
                        ? 'Stop camera'
                        : 'Stop Camera PPG'
                      : isIntuitive
                        ? 'Use camera'
                        : 'Start Camera PPG'
                  }
                />
              )}
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                accent="amber"
                isDarkMode={isDarkMode}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : 'Freeze'}
                title={
                  isFrozen
                    ? 'Resume live optical PPG & PTT stream'
                    : 'Freeze waveform and trend to inspect fiducials'
                }
              />
            </>
          }
          right={
            <>
              {canControlLinkedPacer && (
                <ActionToggleButton
                  active={Boolean(linkedPacer?.running)}
                  onClick={handleLinkedPacerAction}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  icon={<Wind size={12} />}
                  label={
                    linkedPacer?.running
                      ? `${linkedPacer.phaseLabel} · ${linkedPacer.rateBpm > 0 ? `${linkedPacer.rateBpm.toFixed(1)}/m` : 'Pacer On'}`
                      : isIntuitive
                        ? 'Slow breath (6/m)'
                        : 'Pace 6.0/m'
                  }
                  title="Links to the single unified Breath Pacer to observe slow-breathing vasodilation"
                />
              )}
              <ActionToggleButton
                active={hapticsOn}
                onClick={() => setHapticsOn(h => !h)}
                accent="cyan"
                isDarkMode={isDarkMode}
                icon={hapticsOn ? <Vibrate size={12} /> : <VibrateOff size={12} />}
                label={hapticsOn ? (isIntuitive ? 'Buzz on' : 'Haptics') : isIntuitive ? 'Buzz off' : 'Haptics'}
                title={
                  hapticsOn
                    ? 'Beat haptics active for this session (tap to turn off)'
                    : 'Opt-in gentle vibration tick on clean detected pulse arrivals'
                }
              />
              <ActionToggleButton
                active={showCalibrate || gate.isCalibrated}
                onClick={() => setShowCalibrate(s => !s)}
                accent={gate.isCalibrated ? 'emerald' : 'amber'}
                isDarkMode={isDarkMode}
                icon={gate.isCalibrated ? <Lock size={11} /> : <Sliders size={11} />}
                label={
                  gate.isCalibrated
                    ? isIntuitive
                      ? 'Redo cuff match'
                      : 'Recalibrate Cuff'
                    : isIntuitive
                      ? 'Match to a cuff'
                      : 'Calibrate Cuff'
                }
              />
            </>
          }
        />

        {/* Status & Provenance Strip */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums min-w-0">
          <span className={`${subtleText} break-words min-w-0`}>{statusLine}</span>
          <span className="flex flex-wrap items-center gap-2 shrink-0">
            {effectiveSimulating && (
              <span
                className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                  isDarkMode
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-amber-400 bg-amber-50 text-amber-800'
                }`}
              >
                {isIntuitive ? 'Demo mode (not saved)' : 'SIMULATED · UNSAVED'}
              </span>
            )}
            {!effectiveConnected && !effectiveSimulating && (
              <span
                className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                    : 'border-slate-300 bg-slate-100 text-slate-700'
                }`}
              >
                {isIntuitive ? 'No heart strap connected' : 'DISCONNECTED · NO STORAGE'}
              </span>
            )}
            {chestRespBpm !== undefined && Number.isFinite(chestRespBpm) && chestRespBpm > 0 && !linkedPacer?.running && (
              <span className={subtleText}>Resp {chestRespBpm.toFixed(1)}/m</span>
            )}
          </span>
        </div>

        {/* Audio mute hygiene notice (no UI toggle desync) */}
        {audioNotice && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-amber-950/35 border-amber-500/45 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="break-words min-w-0">{audioNotice}</span>
          </div>
        )}

        {/* Camera placement guide + SQI bar */}
        {isCameraActive && (
          <div className={`rounded-lg border p-3 flex flex-col gap-2.5 ${panelSurface}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              {copy.steps.map((label, i) => (
                <span
                  key={label}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium border ${
                    i === placementStep
                      ? isDarkMode
                        ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                        : 'border-rose-400 bg-rose-50 text-rose-800'
                      : i < placementStep
                        ? isDarkMode
                          ? 'border-emerald-500/40 text-emerald-400'
                          : 'border-emerald-400 text-emerald-700'
                        : isDarkMode
                          ? 'border-slate-700 text-slate-500'
                          : 'border-slate-300 text-slate-500'
                  }`}
                >
                  {i + 1}. {label}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className={`text-[11px] font-mono shrink-0 ${subtleText}`}>
                {copy.sqiLabel}
              </span>
              <div
                className={`flex-1 min-w-[120px] h-1.5 rounded-full overflow-hidden ${
                  isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
                }`}
              >
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(2, Math.min(100, sqi))}%`,
                    background: sqiColor
                  }}
                />
              </div>
              <span
                className="text-[11px] font-mono tabular-nums text-right shrink-0"
                style={{ color: sqiColor }}
              >
                {Math.round(sqi)}%
              </span>
            </div>
          </div>
        )}

        {/* Explicit Warmup Progress Banner (never displays misleading +0.0 ms baseline shift) */}
        {gate.stage === 'WARMUP' && (
          <div
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
              isDarkMode
                ? 'bg-cyan-950/25 border-cyan-500/35 text-cyan-300'
                : 'bg-cyan-50 border-cyan-300 text-cyan-900'
            }`}
          >
            <span className="break-words min-w-0">
              {isIntuitive
                ? `Establishing your starting pulse baseline (${gate.warmupBeats} of ${BASELINE_WARMUP_BEATS} clean beats)`
                : `Baseline warmup: ${gate.warmupBeats}/${BASELINE_WARMUP_BEATS} accepted beats (${gate.warmupPct}%) — relative Δ${pepMeasured ? 'PTT' : 'PAT'} unlocks once settled`}
            </span>
            <div
              className={`w-24 h-1.5 rounded-full overflow-hidden shrink-0 ${
                isDarkMode ? 'bg-slate-800' : 'bg-cyan-200'
              }`}
            >
              <div
                className="h-full rounded-full bg-cyan-500 transition-all duration-300"
                style={{ width: `${gate.warmupPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Torch thermal cooldown auto-stop banner */}
        {gate.thermalCooling && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-amber-950/35 border-amber-500/50 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="break-words min-w-0">
              {isIntuitive
                ? 'Camera flash reached its 45-second heat guard and paused automatically. Let the lens cool for a moment before restarting.'
                : 'Torch Thermal Guard (45 s auto-stop): camera LED is in COOLDOWN to protect fingertip skin and sensor drift. Wait before restarting optical PPG.'}
            </span>
          </div>
        )}

        {/* SQI / Epoch Rejected / Artifact Rate > 20% Protection Banner */}
        {(effectiveEpochRejected || gate.effectiveArtifactRate > ARTIFACT_GATE_RATE) && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-rose-950/35 border-rose-500/45 text-rose-300'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="break-words min-w-0">
              {isIntuitive
                ? `Signal quality dropped (${Math.round(gate.effectiveArtifactRate * 100)}% irregular beats). Cuff calibration and saving are paused until your pulse settles.`
                : `SQI Guardrail Active (${effectiveEpochRejected ? 'epoch rejected · ' : ''}${Math.round(gate.effectiveArtifactRate * 100)}% artifact/rejected rate > ${Math.round(ARTIFACT_GATE_RATE * 100)}% limit): cuff anchor locking, baseline settling, and hardware persistence are paused.`}
            </span>
          </div>
        )}

        {/* Expired 4-hour cuff anchor warning */}
        {(gate.anchorExpired || expiredAnchorHours !== null) && (
          <div
            className={`flex items-start justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle size={13} className="shrink-0 mt-0.5" />
              <span className="break-words min-w-0">
                {isIntuitive
                  ? `Your cuff match is over ${CAL_STALE_HOURS} hours old and expired. Take a fresh cuff reading to show mmHg again.`
                  : `Same-session cuff anchor expired (${(expiredAnchorHours ?? gate.anchorAgeHours).toFixed(1)} h > ${CAL_STALE_HOURS} h limit). Numeric mmHg disabled until recalibrated with a cuff.`}
              </span>
            </div>
            {expiredAnchorHours !== null && (
              <button
                type="button"
                onClick={() => setExpiredAnchorHours(null)}
                className="shrink-0 opacity-75 hover:opacity-100"
                aria-label="Dismiss expired cuff anchor notice"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}

        {/* Schafer & Vagedes Optical PRV vs. ECG HRV Divergence Guardrail */}
        {sanitizerReport?.prvDivergenceFlag && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              isDarkMode
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="break-words min-w-0">
              {isIntuitive
                ? `Fingertip pulse timing is drifting from chest ECG (${sanitizerReport.prvDivergenceRatio.toFixed(2)}x). Stress or motion changes artery travel time, so rely on the chest strap for HRV.`
                : `Schafer-Vagedes PRV/HRV Divergence Guardrail (${sanitizerReport.prvDivergenceRatio.toFixed(2)}x): peripheral PTT jitter is inflating optical pulse-rate variability relative to chest ECG RR. Prefer chest ECG for HF/RMSSD under stress or movement.`}
            </span>
          </div>
        )}

        {/* Reference Cuff Calibration Drawer */}
        {showCalibrate && (
          <div
            className={`rounded-lg border p-3.5 flex flex-col gap-3 ${
              isDarkMode
                ? 'bg-slate-900/90 border-amber-500/40'
                : 'bg-amber-50/80 border-amber-300'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  isDarkMode ? 'text-amber-300' : 'text-amber-900'
                }`}
              >
                {isIntuitive
                  ? 'Match to a blood pressure cuff'
                  : 'Same-session reference cuff calibration (4 h limit)'}
              </span>
              <button
                type="button"
                onClick={() => setShowCalibrate(false)}
                className={`p-1 rounded transition-colors ${
                  isDarkMode
                    ? 'text-slate-400 hover:text-slate-100'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
                aria-label={isIntuitive ? 'Close' : 'Close calibration'}
              >
                <X size={13} />
              </button>
            </div>
            <p className={`text-[11px] leading-relaxed ${subtleText}`}>
              {isIntuitive
                ? `Measure your blood pressure with a normal cuff, type in the two numbers, then press Save while your finger is on the camera. It needs ${CAL_SETTLE_SEC} seconds of clear signal first.`
                : `Take a brachial cuff reading, enter it, and lock while optical PPG is clean (SQI >= ${MIN_PPG_SQI}%, artifacts <= 20%) for ${CAL_SETTLE_SEC} s so the reference PTT is stable. Uncalibrated sessions never display mmHg.`}
            </p>
            {!isHardwareMode && (
              <div
                className={`text-[11px] font-mono px-2.5 py-1.5 rounded border ${
                  isDarkMode
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                    : 'border-amber-300 bg-amber-100/70 text-amber-900'
                }`}
              >
                {effectiveSimulating
                  ? 'Demo mode active: cuff lock stays in session memory only and is never written to hardware storage.'
                  : 'Hardware strap disconnected: cuff anchor will not be persisted until live ECG + camera hardware are connected.'}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  [isIntuitive ? 'Top number (Systolic)' : 'Systolic (mmHg)', calSys, setCalSys, 70, 220],
                  [isIntuitive ? 'Bottom number (Diastolic)' : 'Diastolic (mmHg)', calDia, setCalDia, 40, 140]
                ] as const
              ).map(([label, val, set, min, max]) => (
                <label key={label} className={`text-[11px] font-mono flex flex-col gap-1 ${subtleText}`}>
                  <span>{label}</span>
                  <input
                    type="number"
                    min={min}
                    max={max}
                    value={val}
                    onChange={e => set(parseInt(e.target.value, 10) || 0)}
                    className={`px-2.5 py-1.5 rounded border font-mono text-sm ${
                      isDarkMode
                        ? 'bg-slate-950 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </label>
              ))}
            </div>
            <div
              className="text-[11px] font-mono tabular-nums"
              style={{
                color:
                  goodSignalSec >= CAL_SETTLE_SEC && gate.signalOk
                    ? isDarkMode
                      ? '#34d399'
                      : '#047857'
                    : isDarkMode
                      ? '#94a3b8'
                      : '#475569'
              }}
            >
              {isIntuitive
                ? `Clear signal ${Math.min(goodSignalSec, CAL_SETTLE_SEC)} of ${CAL_SETTLE_SEC} seconds`
                : `Clean settled signal ${Math.min(goodSignalSec, CAL_SETTLE_SEC)}/${CAL_SETTLE_SEC} s${ptt > 0 ? ` · ref PTT ${Math.round(ptt)} ms` : ''}`}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={lockAnchor}
                disabled={!gate.canLockCuff}
                className="flex-1 min-w-[160px] py-1.5 px-3 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isIntuitive ? 'Save cuff match' : 'Lock reference anchor'}
              </button>
              {(activeAnchor || gate.isCalibrated) && (
                <ActionToggleButton
                  onClick={clearAnchor}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  icon={<Trash2 size={11} />}
                  label={isIntuitive ? 'Remove' : 'Clear Anchor'}
                />
              )}
            </div>
            {activeAnchor && (
              <div className={`text-[11px] font-mono ${subtleText}`}>
                {isIntuitive
                  ? `Active cuff match ${activeAnchor.sys}/${activeAnchor.dia} · ${new Date(activeAnchor.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${!isHardwareMode ? ' (demo session only)' : ''}`
                  : `Active anchor ${activeAnchor.sys}/${activeAnchor.dia} mmHg at PTT ${Math.round(activeAnchor.ptt)} ms · ${new Date(activeAnchor.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${!isHardwareMode ? ' · UNSAVED DEMO' : ''}`}
              </div>
            )}
          </div>
        )}

        {/* Canvas 1: Live 60 fps Optical PPG Scope */}
        <div
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
          }`}
          onPointerMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = (e.clientX - rect.left - 12) / Math.max(1, rect.width - 24);
            scopeHoverFracRef.current = Math.max(0, Math.min(1, frac));
          }}
          onPointerLeave={() => {
            scopeHoverFracRef.current = null;
          }}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleScopeDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              isIntuitive
                ? 'Your live pulse wave'
                : 'Live 60 fps optical photoplethysmogram with intersecting-tangent foot, systolic peak, dicrotic notch, and ECG R-peak markers'
            }
          />
        </div>

        {/* Core Scientific Telemetry Readouts (Explicit Provenance + Strict Uncalibrated mmHg Gate) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
          <MetricReadout
            label={pepMeasured ? copy.shiftLabelPtt : copy.shiftLabelPat}
            value={
              gate.baselineReady && primaryDeltaMs !== null
                ? `${primaryDeltaMs >= 0 ? '+' : ''}${primaryDeltaMs.toFixed(1)}`
                : gate.stage === 'WARMUP'
                  ? `${gate.warmupBeats}/${BASELINE_WARMUP_BEATS}`
                  : '--'
            }
            unit={
              gate.baselineReady && primaryDeltaMs !== null
                ? 'ms'
                : gate.stage === 'WARMUP'
                  ? 'beats'
                  : undefined
            }
            sublabel={
              gate.stage === 'WARMUP'
                ? isIntuitive
                  ? 'Warming up baseline'
                  : 'Baseline warmup'
                : !gate.signalOk
                  ? isIntuitive
                    ? 'Waiting for clear signal'
                    : 'Gated by SQI/freshness'
                  : primaryDeltaMs !== null
                    ? primaryDeltaMs >= 3
                      ? isIntuitive
                        ? 'Slower wave (more relaxed)'
                        : 'Vasodilation / lower tone'
                      : primaryDeltaMs <= -3
                        ? isIntuitive
                          ? 'Faster wave (more tense)'
                          : 'Vasoconstriction / stiffer'
                        : isIntuitive
                          ? 'Near session start'
                          : 'Near session baseline'
                    : 'Primary uncalibrated trend'
            }
            provenance={gate.directProvenance}
            accentColor={isDarkMode ? '#2dd4bf' : '#0f766e'}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={pepMeasured ? copy.transitLabelPtt : copy.transitLabelPat}
            value={gate.signalOk && primaryTransitMs > 0 ? Math.round(primaryTransitMs) : '--'}
            unit={gate.signalOk && primaryTransitMs > 0 ? 'ms' : undefined}
            sublabel={
              gate.isIdle
                ? isIntuitive
                  ? 'Waiting for your pulse'
                  : 'Awaiting PPG'
                : !gate.signalOk
                  ? isIntuitive
                    ? 'Signal paused or weak'
                    : 'SQI / freshness gated'
                  : pepMeasured
                    ? isIntuitive
                      ? 'Heart to fingertip (SCG PEP)'
                      : `PAT ${Math.round(pat)} - PEP ${Math.round(pep)} ms`
                    : isIntuitive
                      ? 'Total arrival time (PAT proxy)'
                      : 'PEP Unmeasured (PAT Proxy)'
            }
            provenance={gate.directProvenance}
            accentColor={pttColor}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={
              gate.isCalibrated
                ? copy.pwvLabel
                : pepMeasured
                  ? copy.shiftLabelPtt
                  : copy.shiftLabelPat
            }
            value={
              gate.signalOk
                ? gate.isCalibrated && pwv > 0
                  ? pwv.toFixed(1)
                  : Number.isFinite(primaryDeltaMs)
                    ? `${primaryDeltaMs >= 0 ? '+' : ''}${Math.round(primaryDeltaMs)}`
                    : '--'
                : '--'
            }
            unit={
              gate.signalOk
                ? gate.isCalibrated && pwv > 0
                  ? copy.pwvUnit
                  : 'ms'
                : undefined
            }
            sublabel={
              !gate.signalOk
                ? isIntuitive
                  ? 'Signal too weak'
                  : 'Insufficient signal'
                : gate.isCalibrated && pwv > 0
                  ? pwvBandLabel(pwv, lens)
                  : isIntuitive
                    ? 'Within-session shift (clock uncalibrated)'
                    : 'Relative ΔPAT trend · clock offset uncalibrated'
            }
            tooltip={
              gate.isCalibrated
                ? isIntuitive
                  ? 'Cuff-anchored pulse wave speed estimate along an assumed 0.9 m arm path.'
                  : `Cuff-anchored relative stiffness model (${ARTERIAL_PATH_M.toFixed(1)} m / PTT).`
                : isIntuitive
                  ? 'Tracks how much faster or slower your pulse travels within this session. Absolute m/s stiffness labels are suppressed until BLE-vs-camera latency is cuff-anchored.'
                  : 'BLE-to-camera clock latency offset is uncalibrated, so absolute PWV (m/s) stiffness bands are suppressed in favor of unbiased within-session ΔPAT/ΔPTT (ms).'
            }
            provenance={gate.isCalibrated ? gate.pwvProvenance : gate.directProvenance}
            accentColor={isDarkMode ? '#a78bfa' : '#6d28d9'}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.bpLabel}
            value={
              gate.canShowMmHg
                ? `${Math.round(sys)}/${Math.round(dia)}`
                : gate.isCalibrated
                  ? '-- / --'
                  : isIntuitive
                    ? 'Cuff needed'
                    : 'Uncalibrated'
            }
            unit={gate.canShowMmHg ? 'mmHg' : undefined}
            sublabel={
              !gate.isCalibrated
                ? gate.anchorExpired
                  ? `${CAL_STALE_HOURS} h cuff anchor expired`
                  : isIntuitive
                    ? 'Match with a cuff to view mmHg'
                    : 'No mmHg without cuff anchor'
                : !gate.signalOk
                  ? isIntuitive
                    ? 'Signal paused or weak'
                    : 'Gated by SQI/freshness'
                  : `Moens-Korteweg model (${Math.max(0, Math.ceil(CAL_STALE_HOURS - gate.anchorAgeHours))} h left)`
            }
            tooltip={
              isIntuitive
                ? 'Numeric blood pressure is never guessed without a same-session cuff match (4-hour limit). Use relative speed shift when uncalibrated.'
                : 'Uncalibrated PTT cannot output valid mmHg. Requires a same-session cuff anchor (4-hour expiry); Moens-Korteweg trend model only.'
            }
            provenance={gate.bpProvenance}
            accentColor={
              gate.canShowMmHg
                ? isDarkMode
                  ? '#38bdf8'
                  : '#0369a1'
                : isDarkMode
                  ? '#94a3b8'
                  : '#64748b'
            }
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.sqiLabel}
            value={gate.isIdle && sqi <= 0 ? '--' : Math.round(sqi)}
            unit={gate.isIdle && sqi <= 0 ? undefined : '%'}
            sublabel={
              isIntuitive
                ? sqi >= MIN_PPG_SQI
                  ? 'Clear'
                  : 'Noisy — hold still'
                : `Gate >= ${MIN_PPG_SQI}%`
            }
            provenance={gate.directProvenance}
            accentColor={sqiColor}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.perfusionLabel}
            value={perfusion > 0 && !gate.isIdle ? perfusion.toFixed(1) : '--'}
            unit={perfusion > 0 && !gate.isIdle ? '%' : undefined}
            sublabel={isIntuitive ? 'Warm fingers read stronger' : 'AC/DC optical ratio'}
            provenance={gate.directProvenance}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Canvas 2: 60 fps Fluid Beat-to-Beat PTT/PAT Trend */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
              <span className={`text-[11px] font-medium ${subtleText}`}>{copy.trendHeading}</span>
              {trendStats.count >= 4 && gate.signalOk && (
                <span className={`text-[10px] font-mono tabular-nums ${subtleText}`}>
                  {isIntuitive
                    ? `avg ${Math.round(trendStats.meanMs)} ms · spread ±${Math.round(trendStats.sdMs)} ms`
                    : `mean ${trendStats.meanMs.toFixed(0)} ms · SD ${trendStats.sdMs.toFixed(1)} ms · slope ${trendStats.slopeMsPer10Beats >= 0 ? '+' : ''}${trendStats.slopeMsPer10Beats.toFixed(1)} ms/10b`}
                </span>
              )}
            </div>
            <ActionToggleButton
              onClick={saveReading}
              disabled={!canSaveAnyReading}
              accent="emerald"
              isDarkMode={isDarkMode}
              icon={<Save size={11} />}
              label={
                gate.canPersistHardware
                  ? 'Save reading'
                  : effectiveSimulating
                    ? 'Log demo reading'
                    : 'Save (Hardware Only)'
              }
              title={
                gate.canPersistHardware
                  ? 'Persist clean hardware vascular reading to local journal'
                  : effectiveSimulating
                    ? 'Logs to temporary demo session list (never persisted to disk)'
                    : 'Connect live ECG strap and active camera PPG to persist readings'
              }
            />
          </div>
          <div
            className={`w-full h-24 rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
            }`}
            onPointerMove={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = (e.clientX - rect.left - 38) / Math.max(1, rect.width - 48);
              trendHoverFracRef.current = Math.max(0, Math.min(1, frac));
            }}
            onPointerLeave={() => {
              trendHoverFracRef.current = null;
            }}
          >
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleTrendDraw}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Pulse travel time over the last 60 beats'
                  : 'Fluid 60 fps beat-to-beat pulse transit time trend'
              }
            />
          </div>
        </div>

        {/* Lab Mode: Deep Optical Morphology & Closed-Loop Hemodynamics */}
        {viewMode === 'LAB' && (
          <div className="flex flex-col gap-3 min-w-0">
            <div className={`rounded-lg border p-3 flex flex-col gap-2 ${panelSurface}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`text-xs font-semibold ${strongText}`}>
                  {isIntuitive
                    ? 'Pulse Wave Shape Details'
                    : 'Optical PPG Morphology & Beat Jitter'}
                </span>
                <span className={`text-[10px] font-mono ${subtleText}`}>
                  {gate.isRealHardware ? 'MEASURED OPTICAL' : 'MODELED / STANDBY'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
                <div
                  className={`p-2 rounded border ${
                    isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className={`text-[10px] ${subtleText}`}>
                    {isIntuitive ? 'Upstroke time' : 'Systolic Rise (Foot->Peak)'}
                  </div>
                  <div className={`font-semibold mt-0.5 ${strongText}`}>
                    {gate.signalOk && morphology.medianRiseTimeMs !== null
                      ? `${Math.round(morphology.medianRiseTimeMs)} ms`
                      : '--'}
                  </div>
                </div>
                <div
                  className={`p-2 rounded border ${
                    isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className={`text-[10px] ${subtleText}`}>
                    {isIntuitive ? 'Bounce delay' : 'Dicrotic Notch Lag'}
                  </div>
                  <div className={`font-semibold mt-0.5 ${strongText}`}>
                    {gate.signalOk && morphology.medianNotchDelayMs !== null
                      ? `${Math.round(morphology.medianNotchDelayMs)} ms`
                      : '--'}
                  </div>
                </div>
                <div
                  className={`p-2 rounded border ${
                    isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className={`text-[10px] ${subtleText}`}>
                    {isIntuitive ? 'Beat-to-beat spread' : 'PTT Jitter (SD)'}
                  </div>
                  <div className={`font-semibold mt-0.5 ${strongText}`}>
                    {gate.signalOk && trendStats.count >= 3 ? `${trendStats.sdMs.toFixed(1)} ms` : '--'}
                  </div>
                </div>
                <div
                  className={`p-2 rounded border ${
                    isDarkMode ? 'bg-slate-950/50 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className={`text-[10px] ${subtleText}`}>
                    {isIntuitive ? 'Rejected beats' : 'Outlier Rejection'}
                  </div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      rejectedPct > 20
                        ? isDarkMode
                          ? 'text-rose-400'
                          : 'text-rose-700'
                        : strongText
                    }`}
                  >
                    {displayBeats.length > 0 ? `${Math.round(rejectedPct)}%` : '--'}
                  </div>
                </div>
              </div>
            </div>

            {diagnostics && cameraState === 'MEASURING' ? (
              <BaselliClosedLoopPanel metrics={diagnostics} />
            ) : (
              <div
                className={`p-3 rounded-lg border font-mono text-xs ${
                  isDarkMode
                    ? 'border-slate-800 bg-[#0c1119] text-slate-400'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                <div className="text-[10px] uppercase text-slate-500">
                  {isIntuitive
                    ? 'Heart-Vessel Closed Loop'
                    : 'Baselli 4-Pole Closed-Loop & Pagani End-Diastolic Foot'}
                </div>
                <div className="mt-0.5 text-[11px]">
                  {isIntuitive
                    ? 'Standby — turns on automatically when Camera PPG is actively measuring.'
                    : 'Standby — activates when Camera PPG enters live MEASURING state.'}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Saved Readings Journal (Strict Real-Hardware Persistence vs Ephemeral Demo Log) */}
        {activeReadings.length > 0 && (
          <div className={`rounded-lg border ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className={`text-[11px] font-medium ${subtleText}`}>
                {isHardwareMode
                  ? isIntuitive
                    ? 'Your saved readings'
                    : 'Saved hardware readings'
                  : 'Demo session readings (unsaved)'}{' '}
                ({activeReadings.length})
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={exportCsv}
                  className={`inline-flex items-center gap-1 text-[11px] transition-colors ${
                    isDarkMode
                      ? 'text-cyan-400 hover:text-cyan-300'
                      : 'text-cyan-700 hover:text-cyan-900'
                  }`}
                >
                  <Download size={11} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={clearLog}
                  className={`text-[11px] transition-colors ${
                    confirmClearLog
                      ? isDarkMode
                        ? 'text-rose-400 font-semibold'
                        : 'text-rose-700 font-semibold'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {confirmClearLog
                    ? isIntuitive
                      ? 'Tap again to delete all'
                      : 'Tap again to clear all'
                    : isIntuitive
                      ? 'Delete all'
                      : 'Clear all'}
                </button>
              </div>
            </div>
            <div className="max-h-40 overflow-y-auto">
              {activeReadings.slice(0, 20).map(r => (
                <div
                  key={r.ts}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5 text-[11px] font-mono tabular-nums border-t ${
                    isDarkMode
                      ? 'border-slate-800/70 text-slate-300'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <span className="text-slate-500 whitespace-nowrap shrink-0">
                    {new Date(r.ts).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                  <span>{isIntuitive ? `travel ${r.ptt} ms` : `${r.pepMeasured ? 'PTT' : 'PAT'} ${r.ptt} ms`}</span>
                  <span>{isIntuitive ? `speed ${r.pwv} m/s` : `PWV ${r.pwv}`}</span>
                  <span>
                    {r.calibrated && r.sys > 0 && r.dia > 0
                      ? `${r.sys}/${r.dia} mmHg (model)`
                      : 'PAT/PTT only'}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteReading(r.ts)}
                    className={`ml-auto transition-colors ${
                      isDarkMode
                        ? 'text-slate-500 hover:text-rose-400'
                        : 'text-slate-500 hover:text-rose-700'
                    }`}
                    aria-label="Delete reading"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
            <div className={`px-3 py-1.5 text-[10px] border-t ${isDarkMode ? 'border-slate-800/60 text-slate-500' : 'border-slate-200 text-slate-600'}`}>
              {isIntuitive
                ? `mmHg is only recorded with an active same-session cuff match (${CAL_STALE_HOURS} h limit).`
                : `Uncalibrated readings log PAT/PTT only; mmHg requires a valid ${CAL_STALE_HOURS} h cuff anchor and is tagged as a forward model.`}
            </div>
          </div>
        )}

        <DualLensPanel
          laymanTitle="How fast your pulse travels"
          laymanBody="Each heartbeat sends a pressure wave down your arteries. The camera sees it arrive at your fingertip as a tiny change in skin color. The quicker it arrives, the stiffer or more tense your vessels are in that moment. Relaxed, flexible vessels slow the wave down."
          laymanTakeaway="Slower travel time usually means calmer, more flexible vessels. Watch the relative shift, not single numbers."
          classicalTitle="Moens-Korteweg Pulse Wave Velocity & PTT"
          classicalBody="PAT is measured from the ECG R-peak to the PPG intersecting-tangent foot, then SCG PEP is subtracted when available to isolate arterial PTT (otherwise reported explicitly as a PAT proxy). Outlier beats are rejected against a running median, and readouts pause below 50% SQI or above 20% artifact rate. Uncalibrated PTT never fabricates mmHg; cuff-anchored pressure values remain forward model trend proxies valid within a 4-hour same-session window."
          classicalFormula="PTT = PAT - PEP   |   PWV = L / PTT = sqrt(E * h / (2 * rho * r))"
          frontierTitle="Hydrodynamic Arterial Resonance"
          frontierBody="Arterial compliance sets the reflection timing of every systolic pressure wave. The dicrotic notch marks the returning reflected wave, so shifts in its position relative to the systolic foot track how vessel elasticity and 0.10 Hz vagal baroreflex feedback tune the arterial tree beat by beat."
          frontierCitation="Mukkamala et al. (2015) IEEE TBME — Cuffless BP Monitoring via PTT"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
