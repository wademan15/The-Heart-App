import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Droplet } from 'lucide-react';
import type {
  BreathPhase,
  DiagnosticsMetrics,
  HemodynamicMetrics,
  SanitizerReport
} from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { PpgWindow, readPpgWindow } from '../../services/ppgBus';
import { getPhoneHeartKind } from '../../services/phoneHeartSource';
import { breathSessionBridge, DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { vascularTransitAudio } from '../../services/vascularAudio';
import {
  ARTERIAL_PATH_M,
  ARTIFACT_GATE_RATE,
  BASELINE_WARMUP_BEATS,
  BEAT_STALE_MS,
  BeatMarks,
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
import { VascularIntuitiveBento } from './vascular/VascularIntuitiveBento';
import { VascularEmpiricalBento, VascularViewMode } from './vascular/VascularEmpiricalBento';
import { computeVascularIntuitiveSummary } from './vascular/vascularIntuitiveCanvas';

export interface VascularTransitModuleProps {
  id: string;
  index: number;
  metrics: HemodynamicMetrics;
  diagnostics?: DiagnosticsMetrics;
  sanitizerReport?: SanitizerReport;
  isCameraActive?: boolean;
  /** sys <= 0 clears the anchor; anchorPat pins the reference pulse arrival time. */
  onCalibrate?: (sys: number, dia: number, anchorPat?: number) => void;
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

type ViewMode = VascularViewMode;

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
    legend: ['Wave Foot', 'Peak', 'Soft Rebound Notch', 'Heart Spark'],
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

  // Derive hardware vs simulator provenance safely even before App.tsx passes explicit flags.
  // Camera-only beats set isConnected=true with getPhoneHeartKind()==='camera', so check strap explicitly.
  const telemetrySource = diagnostics?.telemetry?.source;
  const effectiveSimulating = Boolean(isSimulating) || telemetrySource === 'SIMULATOR';
  const effectiveConnected =
    isConnected !== undefined
      ? isConnected
      : telemetrySource === 'POLAR_H10_PMD' || telemetrySource === 'BLE_HRM';
  const hasStrap = Boolean(
    !effectiveSimulating && effectiveConnected && getPhoneHeartKind() !== 'camera'
  );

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
      typeof loaded.pat === 'number' &&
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
  const rawPep = finiteNum(metrics.valveDelayMs);
  const pepMeasured = metrics.pepMeasured === true;
  const rawSys = finiteNum(metrics.estSys);
  const rawDia = finiteNum(metrics.estDia);
  const rawSqi = finiteNum(metrics.ppgSignalQuality);
  const rawPerfusion = finiteNum(metrics.perfusionIndex);
  const rejectedPct = finiteNum(metrics.rejectedBeatPct);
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

  const isHardwareMode = hasStrap && !effectiveSimulating;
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
        isConnected: hasStrap,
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
      hasStrap,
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
          const sig = `HW:${storedAnchor.sys}:${storedAnchor.dia}:${storedAnchor.pat}:${storedAnchor.ts}`;
          if (lastSyncedAnchorSigRef.current !== sig || metrics.calibrationStatus !== 'CALIBRATED') {
            lastSyncedAnchorSigRef.current = sig;
            onCalibrate?.(storedAnchor.sys, storedAnchor.dia, storedAnchor.pat);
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
        const sig = `DEMO:${demoAnchor.sys}:${demoAnchor.dia}:${demoAnchor.pat}:${demoAnchor.ts}`;
        if (lastSyncedAnchorSigRef.current !== sig || metrics.calibrationStatus !== 'CALIBRATED') {
          lastSyncedAnchorSigRef.current = sig;
          onCalibrate?.(demoAnchor.sys, demoAnchor.dia, demoAnchor.pat);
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
    const next: CuffAnchor = { sys: calSys, dia: calDia, pat, ts: Date.now() };
    setExpiredAnchorHours(null);
    onCalibrate?.(next.sys, next.dia, next.pat);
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
    hasStrap,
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
    hasStrap,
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
      hasStrap: strapOn,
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
          : camOn && !strapOn && !sim
            ? curLens === 'INTUITIVE'
              ? 'Camera is on. Connect your chest strap too and rest a fingertip lightly on the lens'
              : 'Camera active. Connect Polar H10 chest strap for R-peak timing and cover lens lightly'
            : camOn
              ? curLens === 'INTUITIVE'
                ? 'Cover the back camera and flash gently with one fingertip'
                : 'Cover rear camera and LED gently with fingertip (do not press hard)'
              : strapOn
                ? curLens === 'INTUITIVE'
                  ? 'Chest strap is live. Tap Use Fingertip Camera to view your fingertip pulse wave'
                  : 'Chest strap live. Start Camera PPG to stream optical PPG waveform'
                : curLens === 'INTUITIVE'
                  ? 'Connect your chest strap and tap Use Fingertip Camera (or Demo) to measure pulse travel'
                  : 'Connect chest strap and start Camera PPG (or Demo Mode) to stream optical PPG';
      fillWrappedCentered(ctx, emptyMsg, cx, height - 16, Math.max(40, width - 20));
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

    if (width >= 460) {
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
  // The cuff is locked to arrival time; the chart shows transit time once a PEP is known
  const calPatMs = gate.isCalibrated ? finiteNum(metrics.calibrationPatMs || activeAnchor?.pat) : 0;
  const calRefMs = calPatMs > 0 && pepMeasured ? Math.max(40, calPatMs - pep) : calPatMs;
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
      fillWrappedCentered(
        ctx,
        curLens === 'INTUITIVE'
          ? 'Your beat-by-beat pulse travel time appears after a few clean beats'
          : `Beat-to-beat ${hasPep ? 'PTT' : 'PAT'} trend appears after 2+ accepted beats`,
        width / 2,
        height / 2 + 3,
        width - 16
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
    if (!effectiveSimulating && isCameraActive && !hasStrap) {
      return isIntuitive
        ? 'Camera active. Connect chest strap to time pulse travel'
        : 'Camera PPG active · Connect chest strap for ECG R-peak timing';
    }
    if (!effectiveSimulating && !isCameraActive && !hasStrap && gate.stage === 'STANDBY') {
      return isIntuitive
        ? 'Connect chest strap and tap Use Fingertip Camera'
        : 'Awaiting chest strap and optical PPG camera';
    }
    if (!effectiveSimulating && !isCameraActive && hasStrap && gate.stage === 'STANDBY') {
      return isIntuitive
        ? 'Chest strap live. Tap Use Fingertip Camera to measure'
        : 'Chest strap live · Start Camera PPG to measure PAT/PTT';
    }
    if (gate.stage === 'STALE') {
      return isIntuitive
        ? 'Pulse feed paused. Waiting for fresh optical signal'
        : 'Optical/beat stream stale · readouts & persistence paused';
    }
    if (gate.stage === 'NOISY') {
      return isIntuitive
        ? `Signal noisy (clarity ${Math.round(sqi)}%). Hold fingertip still`
        : `SQI gate active · SQI ${Math.round(sqi)}% · Artifacts ${Math.round(gate.effectiveArtifactRate * 100)}%`;
    }
    if (gate.stage === 'WARMUP') {
      return isIntuitive
        ? `Building your starting baseline (${gate.warmupBeats} of ${BASELINE_WARMUP_BEATS} clean beats)`
        : `Warming up baseline (${gate.warmupBeats}/${BASELINE_WARMUP_BEATS} beats) · SQI ${Math.round(sqi)}% · ${pepMeasured ? `R-AO ${Math.round(pep)} ms (SCG)` : 'PAT Proxy'}`;
    }
    if (isIntuitive) {
      return gate.signalOk
        ? `Clear pulse signal${gate.isCalibrated ? ' · matched to your cuff' : ' · tracking relative speed shift'}${effectiveSimulating ? ' · Demo' : ''}`
        : 'Waiting for a clear fingertip pulse';
    }
    return `SQI ${Math.round(sqi)}% · PI ${perfusion.toFixed(1)}% · ${
      pepMeasured ? `R-AO ${Math.round(pep)} ms (SCG)` : 'R-AO Unmeasured (PAT Proxy)'
    } · ${effectiveSimulating ? 'SIMULATED MODEL' : hasStrap ? 'LIVE HARDWARE' : 'NO STRAP'}${rejectedPct > 0 ? ` · ${Math.round(rejectedPct)}% beats rejected` : ''}`;
  }, [
    gate,
    isIntuitive,
    isCameraActive,
    hasStrap,
    sqi,
    pepMeasured,
    pep,
    perfusion,
    effectiveSimulating,
    rejectedPct
  ]);

  const coachingCue = useMemo(() => {
    if (gate.thermalCooling) {
      return isIntuitive
        ? 'Let the camera flash cool for a moment before starting another reading.'
        : 'Camera torch reached the 45-second thermal guard; allow LED cooldown before restarting optical PPG.';
    }
    if (!effectiveSimulating && isCameraActive && !hasStrap) {
      return isIntuitive
        ? 'Camera is on. Connect your chest strap too so we can time each pulse from your heart to your fingertip.'
        : 'Camera PPG is active, but a chest strap is also needed to mark ECG R-peaks and time pulse travel.';
    }
    if (gate.stage === 'STANDBY') {
      if (!effectiveSimulating && !hasStrap) {
        return isIntuitive
          ? 'Connect a chest strap and tap Use Fingertip Camera to measure pulse travel.'
          : 'Connect a Polar H10 chest strap and start Camera PPG to time pulse travel from your heart to your fingertip.';
      }
      if (!effectiveSimulating && hasStrap) {
        return isIntuitive
          ? 'Chest strap is live. Tap Use Fingertip Camera and rest one fingertip lightly over the rear lens and flash.'
          : 'Chest strap connected. Start Camera PPG and place one fingertip lightly over the rear lens and flash.';
      }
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
  }, [gate, isIntuitive, effectiveSimulating, isCameraActive, hasStrap, primaryDeltaMs, pepMeasured]);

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

  const intuitiveSummary = useMemo(
    () =>
      computeVascularIntuitiveSummary({
        gate,
        sqi,
        perfusion,
        primaryTransitMs,
        primaryDeltaMs,
        pwv,
        sys,
        dia,
        isCameraActive,
        hasStrap,
        isSimulating: effectiveSimulating
      }),
    [gate, sqi, perfusion, primaryTransitMs, primaryDeltaMs, pwv, sys, dia, isCameraActive, hasStrap, effectiveSimulating]
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Pulse Travel',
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
      coachingCue={isIntuitive ? undefined : coachingCue}
      coachingPrefix={isIntuitive ? undefined : copy.coachingPrefix}
      coachingAccentColor={gate.thermalCooling ? '#f59e0b' : '#f43f5e'}
      haloAccentHex={gate.signalOk ? '#2dd4bf' : '#f43f5e'}
      haloIntensity={haloIntensity}
      journeyValue={gate.signalOk && ptt > 0 ? ptt : null}
      headerContent={
        isIntuitive ? (
          <HeaderStatusReadout
            label="Ease"
            value={intuitiveSummary.vesselEasePct !== null ? `${intuitiveSummary.vesselEasePct}%` : '--'}
            accentColor={gate.thermalCooling ? '#f59e0b' : pttColor}
          />
        ) : (
          <HeaderStatusReadout
            label={headerLabel}
            value={headerValue}
            unit={headerUnit}
            accentColor={gate.thermalCooling ? '#f59e0b' : pttColor}
          />
        )
      }
    >
      {isIntuitive ? (
        <VascularIntuitiveBento
          gate={gate}
          sqi={sqi}
          perfusion={perfusion}
          primaryTransitMs={primaryTransitMs}
          primaryDeltaMs={primaryDeltaMs}
          pwv={pwv}
          sys={sys}
          dia={dia}
          isCameraActive={isCameraActive}
          hasStrap={hasStrap}
          effectiveSimulating={effectiveSimulating}
          isFrozen={isFrozen}
          pacerRunning={Boolean(linkedPacer?.running)}
          canDrivePacer={canControlLinkedPacer}
          hapticsOn={hapticsOn}
          audioActive={audioActive}
          audioNotice={audioNotice}
          showCalibrate={showCalibrate}
          calSys={calSys}
          calDia={calDia}
          goodSignalSec={goodSignalSec}
          activeAnchor={activeAnchor}
          activeReadings={activeReadings}
          canSaveAnyReading={canSaveAnyReading}
          onToggleCamera={onToggleCamera}
          onTogglePacer={handleLinkedPacerAction}
          onToggleCalibrate={() => setShowCalibrate(s => !s)}
          onSetCalSys={setCalSys}
          onSetCalDia={setCalDia}
          onLockAnchor={lockAnchor}
          onClearAnchor={clearAnchor}
          onSaveReading={saveReading}
          onDeleteReading={deleteReading}
          onToggleHaptics={() => setHapticsOn(h => !h)}
          onToggleAudio={handleToggleAudio}
          onToggleFreeze={handleToggleFreeze}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onDrawScope={handleScopeDraw}
          onDrawTrend={handleTrendDraw}
          onScopePointerMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = (e.clientX - rect.left - 12) / Math.max(1, rect.width - 24);
            scopeHoverFracRef.current = Math.max(0, Math.min(1, frac));
          }}
          onScopePointerLeave={() => {
            scopeHoverFracRef.current = null;
          }}
          onTrendPointerMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = (e.clientX - rect.left - 38) / Math.max(1, rect.width - 48);
            trendHoverFracRef.current = Math.max(0, Math.min(1, frac));
          }}
          onTrendPointerLeave={() => {
            trendHoverFracRef.current = null;
          }}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <VascularEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          isCameraActive={isCameraActive}
          onToggleCamera={onToggleCamera}
          isFrozen={isFrozen}
          onToggleFreeze={handleToggleFreeze}
          canControlLinkedPacer={canControlLinkedPacer}
          linkedPacer={linkedPacer}
          onLinkedPacerAction={handleLinkedPacerAction}
          hapticsOn={hapticsOn}
          onToggleHaptics={() => setHapticsOn(h => !h)}
          showCalibrate={showCalibrate}
          onToggleCalibrate={() => setShowCalibrate(s => !s)}
          gate={gate}
          statusLine={statusLine}
          effectiveSimulating={effectiveSimulating}
          effectiveConnected={hasStrap}
          chestRespBpm={chestRespBpm}
          audioNotice={audioNotice}
          steps={copy.steps}
          placementStep={placementStep}
          sqi={sqi}
          sqiColor={sqiColor}
          pepMeasured={pepMeasured}
          effectiveEpochRejected={effectiveEpochRejected}
          expiredAnchorHours={expiredAnchorHours}
          onDismissExpiredAnchor={() => setExpiredAnchorHours(null)}
          sanitizerReport={sanitizerReport}
          isHardwareMode={isHardwareMode}
          calSys={calSys}
          calDia={calDia}
          onSetCalSys={setCalSys}
          onSetCalDia={setCalDia}
          goodSignalSec={goodSignalSec}
          ptt={ptt}
          pat={pat}
          pep={pep}
          pwv={pwv}
          sys={sys}
          dia={dia}
          perfusion={perfusion}
          primaryDeltaMs={primaryDeltaMs}
          primaryTransitMs={primaryTransitMs}
          pttColor={pttColor}
          pwvBandLabel={pwvBandLabel(pwv, 'CLASSICAL')}
          activeAnchor={activeAnchor}
          onLockAnchor={lockAnchor}
          onClearAnchor={clearAnchor}
          onScopePointerMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = (e.clientX - rect.left - 12) / Math.max(1, rect.width - 24);
            scopeHoverFracRef.current = Math.max(0, Math.min(1, frac));
          }}
          onScopePointerLeave={() => {
            scopeHoverFracRef.current = null;
          }}
          onDrawScope={handleScopeDraw}
          trendStats={trendStats}
          canSaveAnyReading={canSaveAnyReading}
          onSaveReading={saveReading}
          onTrendPointerMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = (e.clientX - rect.left - 38) / Math.max(1, rect.width - 48);
            trendHoverFracRef.current = Math.max(0, Math.min(1, frac));
          }}
          onTrendPointerLeave={() => {
            trendHoverFracRef.current = null;
          }}
          onDrawTrend={handleTrendDraw}
          morphology={morphology}
          displayBeats={displayBeats}
          rejectedPct={rejectedPct}
          diagnostics={diagnostics}
          cameraState={cameraState}
          activeReadings={activeReadings}
          confirmClearLog={confirmClearLog}
          onExportCsv={exportCsv}
          onClearLog={clearLog}
          onDeleteReading={deleteReading}
        />
      )}
    </ModuleWrapper>
  );
};
