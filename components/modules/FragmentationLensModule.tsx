import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ScanEye } from 'lucide-react';
import type { BreathPhase, DiagnosticsMetrics } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext, type ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { LensIntuitiveBento } from './lens/LensIntuitiveBento';
import { LensEmpiricalBento } from './lens/LensEmpiricalBento';
import { computeWaveSmoothnessPct } from './lens/lensIntuitiveCanvas';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { lensFluencyAudio } from '../../services/lensAudio';
import {
  LENS_ARTIFACT_GATE_RATE,
  LENS_ARTIFACT_WARN_RATE,
  LENS_MIN_BEATS,
  LENS_RANDOM_PIP,
  LENS_RING_BEATS,
  LENS_SIGNAL_STALE_MS,
  LENS_TREND_INTERVAL_MS,
  LENS_TREND_MAX,
  SEG_ACCEL,
  SEG_ALT,
  SEG_DECEL,
  SEG_FLAT,
  analyzeLensWindow,
  buildLensCsv,
  classifyLensStatus,
  clearLensBaseline,
  computeHrf,
  detectRrBufferChange,
  evaluateLensQuality,
  persistLensBaseline,
  prepareLensRingCache,
  prepareLensTrendCache,
  readLensBaseline,
  resolveLensProvenance,
  summarizeLensTrend
} from '../../services/lensDsp';
import type {
  HrfMetrics,
  LensBaselineSnapshot,
  LensStatusKey,
  LensTrendPoint,
  LensWindowAnalysis,
  LensWindowMode,
  RrBufferFingerprint
} from '../../services/lensDsp';

export { computeHrf };
export type { HrfMetrics };

interface FragmentationLensModuleProps {
  id: string;
  index: number;
  /** Raw beat-to-beat RR intervals (ms). */
  rrIntervals?: number[];
  /** Legacy pipeline PAS, used only when no RR stream is supplied. */
  pas?: number;
  diagnostics?: DiagnosticsMetrics;
  /** Optional Gold Standard telemetry, SQI & hardware status props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  chestRespBpm?: number;
  /** Linked single unified Breath Pacer state & controls (never spawns a duplicate internal pacer). */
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

const FRESHNESS_CHECK_MS = 1_000;
const RESONANCE_PACE_BPM = 6.0;
const RESONANCE_INHALE_FRAC = 0.42;
const TREND_PAD = { l: 32, r: 10, t: 10, b: 18 };
const EMPTY_RR: number[] = [];

interface LensTextPack {
  headerLabel: string;
  ringCenterLabel: string;
  pasLabel: string;
  pipLabel: string;
  pssLabel: string;
  ialsLabel: string;
  pasSubDefault: string;
  pipSub: string;
  pssSub: string;
  pasTooltip: string;
  pipTooltip: string;
  pssTooltip: string;
  ialsTooltip: string;
  legendDecel: string;
  legendAccel: string;
  legendAlt: string;
  legendFlat: string;
  paceStart: string;
  paceStop: string;
  audioProfile: string;
  coachingPrefix: string;
  windowAll: string;
  gateLabel: string;
  anchorSet: string;
  anchorClear: string;
  freezeLabel: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', LensTextPack> = {
  INTUITIVE: {
    headerLabel: 'Choppy',
    ringCenterLabel: 'CHOPPINESS',
    pasLabel: 'Choppiness',
    pipLabel: 'Direction Flips',
    pssLabel: 'Short Swings',
    ialsLabel: 'Swing Shortness',
    pasSubDefault: 'beats in flip-flop runs',
    pipSub: 'random noise is ~67%',
    pssSub: 'swings under 3 beats',
    pasTooltip:
      'Share of beats caught in fast faster-slower-faster-slower zig-zag runs (4+ flips in a row). Lower is smoother.',
    pipTooltip:
      'How often your heartbeat reverses direction from one beat to the next. Pure chance sits near 66.7%.',
    pssTooltip:
      'Share of beat changes belonging to very short 1- or 2-beat swings instead of smooth breathing waves.',
    ialsTooltip:
      'Inverse average length of smooth speeding or slowing runs. Lower values mean longer, calmer breathing waves.',
    legendDecel: 'slowing',
    legendAccel: 'speeding',
    legendAlt: 'flip-flop (4+)',
    legendFlat: 'flat',
    paceStart: 'Calm Breath 6/m',
    paceStop: 'Stop Breath',
    audioProfile: 'Heartbeat Smoothness Tone (174 Hz)',
    coachingPrefix: 'Rhythm',
    windowAll: 'Everything',
    gateLabel: 'Alert at',
    anchorSet: 'Mark my normal',
    anchorClear: 'Clear mark',
    freezeLabel: 'Pause'
  },
  CLASSICAL: {
    headerLabel: 'PAS',
    ringCenterLabel: 'PAS',
    pasLabel: 'PAS',
    pipLabel: 'PIP',
    pssLabel: 'PSS',
    ialsLabel: 'IALS',
    pasSubDefault: 'delta-NN in alt. runs >=4',
    pipSub: `inflections · random ${LENS_RANDOM_PIP}%`,
    pssSub: 'delta-NN in runs <3 beats',
    pasTooltip:
      'Percentage of Alternation Segments (Costa et al. 2017): share of non-zero delta-NN in maximal alternating runs of length >= 4.',
    pipTooltip:
      'Percentage of Inflection Points: consecutive non-zero delta-NN sign reversals divided by (m - 1). White-noise expectation is 66.7%.',
    pssTooltip:
      'Percentage of Short Segments: non-zero delta-NN inside monotonic acceleration/deceleration runs shorter than 3 beats.',
    ialsTooltip:
      'Inverse Average Length of Segments (1 / mean monotonic run length). Smooth respiratory sinus arrhythmia drives IALS lower.',
    legendDecel: 'decel (+dNN)',
    legendAccel: 'accel (-dNN)',
    legendAlt: 'alternation >=4',
    legendFlat: 'tie (0 ms)',
    paceStart: 'Pace 6.0/m',
    paceStop: 'Stop Pacer',
    audioProfile: 'HRF Fluency Mirror (174 Hz)',
    coachingPrefix: 'HRF',
    windowAll: 'Full',
    gateLabel: 'Gate',
    anchorSet: 'Anchor',
    anchorClear: 'Clear Ref',
    freezeLabel: 'Freeze'
  }
};

function getStatusMeta(
  key: LensStatusKey,
  lens: ScienceLens,
  nBeats: number,
  isDarkMode: boolean
): { label: string; color: string } {
  const intuitive = lens === 'INTUITIVE';
  switch (key) {
    case 'AWAITING':
      return {
        label: intuitive ? 'Waiting for beats' : 'Awaiting Signal',
        color: isDarkMode ? '#94a3b8' : '#64748b'
      };
    case 'STALE':
      return {
        label: intuitive ? 'Feed paused' : 'Signal Stale',
        color: isDarkMode ? '#f59e0b' : '#b45309'
      };
    case 'FLATLINE':
      return {
        label: intuitive ? 'Flatline signal' : 'Flatline (No dNN)',
        color: isDarkMode ? '#f59e0b' : '#b45309'
      };
    case 'CAL':
      return {
        label: intuitive
          ? `Listening (${nBeats}/${LENS_MIN_BEATS} beats)`
          : `Calibrating · ${nBeats}/${LENS_MIN_BEATS} NN`,
        color: isDarkMode ? '#94a3b8' : '#475569'
      };
    case 'SQI':
      return {
        label: intuitive ? 'Noisy contact (paused)' : 'SQI Gated (>20%)',
        color: isDarkMode ? '#f59e0b' : '#b45309'
      };
    case 'ART':
      return {
        label: intuitive ? 'Some strap noise' : 'Artifact Caution (>5%)',
        color: isDarkMode ? '#a78bfa' : '#7c3aed'
      };
    case 'LOW':
      return {
        label: intuitive ? 'Smooth rhythm' : 'Low Fragmentation',
        color: isDarkMode ? '#2dd4bf' : '#0d9488'
      };
    case 'MID':
      return {
        label: intuitive ? 'Some choppiness' : 'Moderate Fragmentation',
        color: isDarkMode ? '#fbbf24' : '#b45309'
      };
    case 'HIGH':
      return {
        label: intuitive ? 'Choppy rhythm' : 'High Fragmentation',
        color: isDarkMode ? '#f43f5e' : '#be123c'
      };
  }
}

function downloadTextFile(content: string, filename: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fmtSpanLabel(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec === 0) return 'Start';
  if (sec < 60) return `-${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem === 0 ? `-${min}m` : `-${min}m${String(rem).padStart(2, '0')}s`;
}

export const FragmentationLensModule: React.FC<FragmentationLensModuleProps> = ({
  id,
  index,
  rrIntervals,
  pas,
  diagnostics,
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
  // Pillar 1: Focus Theater visibility (isHidden = minimized AND not focused)
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';
  const copy = LENS_COPY[lens];

  // Pillar 5: Single unified central Breath Pacer linkage (never spawns a duplicate internal clock)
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
  const linkedOrbScale =
    bridgeSnap?.isRunning && Number.isFinite(bridgeSnap.orbScale)
      ? bridgeSnap.orbScale
      : isPacerRunning && pacerState
        ? pacerState.phase === 'Inhale'
          ? 0.35 + 0.65 * Math.max(0, Math.min(1, pacerState.progress))
          : pacerState.phase === 'Hold (Full)'
            ? 1.0
            : pacerState.phase === 'Exhale'
              ? 1.0 - 0.65 * Math.max(0, Math.min(1, pacerState.progress))
              : 0.35
        : null;

  // Interactive controls & state
  const [windowMode, setWindowMode] = useState<LensWindowMode>('5M');
  const [alertGate, setAlertGate] = useState<number>(25);
  // Read-only hardware baseline load on mount + ephemeral session baseline for demo/offline
  const [savedBaseline, setSavedBaseline] = useState<LensBaselineSnapshot | null>(() =>
    readLensBaseline()
  );
  const [sessionBaseline, setSessionBaseline] = useState<LensBaselineSnapshot | null>(null);
  const [frozenSnapshot, setFrozenSnapshot] = useState<LensWindowAnalysis | null>(null);
  const [isSignalStale, setIsSignalStale] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'teal' | 'amber' } | null>(
    null
  );
  const [audioActive, setAudioActive] = useState<boolean>(() => lensFluencyAudio.isActive());
  const [trendVersion, setTrendVersion] = useState<number>(0);
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  const noticeTimerRef = useRef<number | null>(null);
  const prevFingerprintRef = useRef<RrBufferFingerprint | null>(null);
  const lastBeatAtRef = useRef<number>(0);
  const trendRef = useRef<LensTrendPoint[]>([]);
  const lastTrendAtRef = useRef<number>(0);

  // Pre-allocated 60 fps canvas state (zero per-frame allocations)
  const ringVisualRef = useRef({
    slotRadii: new Float32Array(LENS_RING_BEATS),
    slotDelta: new Float32Array(LENS_RING_BEATS),
    pasGlide: 0,
    pipGlide: 0,
    warmupGlide: 0,
    beatPulse: 0,
    breathOrb: 0.5
  });
  const trendDrawRef = useRef({
    ceiling: 80,
    xs: new Float32Array(LENS_TREND_MAX),
    pasYs: new Float32Array(LENS_TREND_MAX),
    pipYs: new Float32Array(LENS_TREND_MAX)
  });

  const flashNotice = useCallback((text: string, tone: 'teal' | 'amber' = 'teal') => {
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

  // Pillar 6: Keep audio UI strictly synced with AudioArbiter & Master Mute
  useEffect(() => lensFluencyAudio.subscribe(setAudioActive), []);

  // Pillar 1 & 6: Stop & suspend audio whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      lensFluencyAudio.stop();
    } else if (isHidden) {
      lensFluencyAudio.onUnmount();
    }
    return () => {
      lensFluencyAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  // Pillar 2: Per-beat cached DSP (strictly outside 60 fps canvas loops)
  const usingLegacy = rrIntervals === undefined;
  const rr = rrIntervals ?? EMPTY_RR;

  const liveAnalysis = useMemo<LensWindowAnalysis>(
    () => analyzeLensWindow(rr, windowMode),
    [rr, windowMode]
  );

  const snapshot = frozenSnapshot ?? liveAnalysis;
  const m = snapshot.metrics;
  const pasValue = usingLegacy ? Math.max(0, Math.min(100, pas ?? 0)) : m.pas;

  const quality = useMemo(
    () =>
      evaluateLensQuality({
        analysis: snapshot,
        rawRrCount: rr.length,
        usingLegacy,
        legacyPas: pas,
        diagnostics,
        sanitizerReport: diagnostics?.sanitizerReport,
        externalEpochRejected: epochRejected,
        externalArtifactRate: artifactRate,
        isConnected,
        isSimulating,
        isFrozen: frozenSnapshot !== null,
        lastBeatAtMs: lastBeatAtRef.current,
        nowMs: isSignalStale ? lastBeatAtRef.current + LENS_SIGNAL_STALE_MS + 1 : Date.now()
      }),
    [
      snapshot,
      rr.length,
      usingLegacy,
      pas,
      diagnostics,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      frozenSnapshot,
      isSignalStale
    ]
  );

  const activeBaseline = sessionBaseline ?? savedBaseline;
  const isSessionBaseline = sessionBaseline !== null;
  const baselinePas = activeBaseline ? activeBaseline.pas : null;
  const deltaPas = baselinePas !== null && quality.calibrated ? pasValue - baselinePas : null;

  // Per-beat cached ring & trend arrays (never computed in rAF)
  const ringCache = useMemo(() => prepareLensRingCache(m), [m]);

  const trendCache = useMemo(
    () => prepareLensTrendCache(trendRef.current, alertGate, baselinePas),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trendVersion, alertGate, baselinePas]
  );

  const trendSummary = useMemo(
    () => summarizeLensTrend(trendRef.current, alertGate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trendVersion, alertGate]
  );

  // Pillar 7: Honest MetricReadout provenance (never MEASURED on simulator / disconnected / legacy)
  const directProvenance = resolveLensProvenance('DIRECT', isConnected, isSimulating, usingLegacy);
  const exploratoryProvenance = resolveLensProvenance(
    'EXPLORATORY',
    isConnected,
    isSimulating,
    usingLegacy
  );

  const statusKey = classifyLensStatus({
    hasSignal: quality.hasSignal,
    calibrated: quality.calibrated,
    isFlatline: quality.isFlatline,
    isStale: quality.isStale,
    sqiGated: quality.sqiGated,
    artifactWarn: quality.artifactWarn,
    pasValue,
    alertGate
  });
  const status = getStatusMeta(statusKey, lens, m.nBeats, isDarkMode);

  // Pillar 6: Feed live telemetry into opt-in Fluency Mirror audio engine
  useEffect(() => {
    if (!audioActive) return;
    lensFluencyAudio.update({
      pas: pasValue,
      pip: m.pip,
      ready: quality.calibrated && !quality.sqiGated && !quality.isStale && !quality.isFlatline
    });
  }, [
    audioActive,
    pasValue,
    m.pip,
    quality.calibrated,
    quality.sqiGated,
    quality.isStale,
    quality.isFlatline
  ]);

  // Pillar 3: Empty-buffer & session-reset visual cache cleanup + beat freshness pulse
  const resetVisualCaches = useCallback(() => {
    const rv = ringVisualRef.current;
    rv.slotRadii.fill(0);
    rv.slotDelta.fill(0);
    rv.pasGlide = 0;
    rv.pipGlide = 0;
    rv.warmupGlide = 0;
    rv.beatPulse = 0;
    trendRef.current = [];
    lastTrendAtRef.current = 0;
    trendDrawRef.current.ceiling = 80;
    setTrendVersion(v => v + 1);
  }, []);

  useEffect(() => {
    if (usingLegacy) return;
    const { transition, fingerprint } = detectRrBufferChange(prevFingerprintRef.current, rr);
    prevFingerprintRef.current = fingerprint;

    if (transition === 'EMPTY' || transition === 'RESET') {
      resetVisualCaches();
      setFrozenSnapshot(null);
      setSessionBaseline(null);
      setHoveredSlot(null);
      setHoveredTrendIdx(null);
      lastBeatAtRef.current = transition === 'RESET' && rr.length > 0 ? Date.now() : 0;
      setIsSignalStale(false);
    } else if (transition === 'NEW_BEAT') {
      lastBeatAtRef.current = Date.now();
      setIsSignalStale(false);
      ringVisualRef.current.beatPulse = 1;
    }
  }, [rr, usingLegacy, resetVisualCaches]);

  // Latest ref for intervals (prevents interval churn on every heartbeat)
  const latestRef = useRef({
    quality,
    pasValue,
    pip: m.pip,
    pss: m.pss,
    frozen: frozenSnapshot !== null,
    rrLength: rr.length,
    usingLegacy
  });
  latestRef.current = {
    quality,
    pasValue,
    pip: m.pip,
    pss: m.pss,
    frozen: frozenSnapshot !== null,
    rrLength: rr.length,
    usingLegacy
  };

  // Pillar 1 & 3: Freshness stall detector (paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered || usingLegacy) return;
    const timer = window.setInterval(() => {
      const { frozen, rrLength } = latestRef.current;
      if (frozen || rrLength === 0 || lastBeatAtRef.current <= 0) {
        setIsSignalStale(prev => (prev ? false : prev));
        return;
      }
      const stale = Date.now() - lastBeatAtRef.current > LENS_SIGNAL_STALE_MS;
      setIsSignalStale(prev => (prev === stale ? prev : stale));
    }, FRESHNESS_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, usingLegacy]);

  // Pillar 1 & 3: Slow trend recorder (5 s step, 30 min max; paused when hidden, off, frozen, stale, or SQI-gated)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const sample = () => {
      const { quality: q, pasValue: p, pip, pss } = latestRef.current;
      if (!q.canRecordTrend) return;
      const now = Date.now();
      if (now - lastTrendAtRef.current < LENS_TREND_INTERVAL_MS - 100) return;
      lastTrendAtRef.current = now;
      trendRef.current.push({ t: now, pas: p, pip, pss });
      if (trendRef.current.length > LENS_TREND_MAX) {
        trendRef.current.splice(0, trendRef.current.length - LENS_TREND_MAX);
      }
      setTrendVersion(v => v + 1);
    };
    sample();
    const timer = window.setInterval(sample, LENS_TREND_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered]);

  // ---------- Action handlers ----------
  const handleToggleBaseline = () => {
    if (activeBaseline) {
      if (isSessionBaseline) {
        setSessionBaseline(null);
        flashNotice(
          isIntuitive ? 'Session mark cleared.' : 'Cleared ephemeral session reference.',
          'teal'
        );
      } else {
        clearLensBaseline();
        setSavedBaseline(null);
        flashNotice(
          isIntuitive ? 'Saved normal cleared.' : 'Cleared saved hardware reference.',
          'teal'
        );
      }
      return;
    }

    if (!quality.canSaveBaseline) {
      flashNotice(
        quality.sqiGated
          ? 'Cannot anchor reference while signal quality gate is active.'
          : quality.isStale
            ? 'Cannot anchor reference while beat stream is stale.'
            : `Collect at least ${LENS_MIN_BEATS} clean beats before anchoring a reference.`,
        'amber'
      );
      return;
    }

    const nextSnap: LensBaselineSnapshot = {
      savedAt: Date.now(),
      pas: pasValue,
      pip: m.pip,
      pss: m.pss,
      ials: m.ials,
      windowMode,
      nBeats: m.nBeats,
      windowRmssd: snapshot.windowRmssd
    };

    const res = persistLensBaseline(nextSnap, {
      isConnected,
      isSimulating,
      sqiGated: quality.sqiGated,
      calibrated: quality.calibrated,
      isStale: quality.isStale,
      isFlatline: quality.isFlatline
    });

    if (res.persisted) {
      setSavedBaseline(nextSnap);
      setSessionBaseline(null);
      flashNotice(
        isIntuitive
          ? `Saved ${pasValue.toFixed(1)}% as your hardware normal.`
          : `Saved hardware HRF reference (PAS ${pasValue.toFixed(1)}%, PIP ${m.pip.toFixed(1)}%).`,
        'teal'
      );
    } else {
      setSessionBaseline(nextSnap);
      flashNotice(
        isIntuitive
          ? 'Marked for this session only (demo / offline — not saved permanently).'
          : `Session reference anchored (PAS ${pasValue.toFixed(1)}% · ${
              isSimulating ? 'simulator' : 'offline'
            }, not persisted to hardware baseline).`,
        'amber'
      );
    }
  };

  const handleToggleLinkedPacer = () => {
    if (linkedPacerRunning) {
      if (onStopPacer) {
        onStopPacer();
      } else {
        breathSessionBridge.getSnapshot()?.onToggleRun?.();
      }
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
      return;
    }
    const bridgeSetter = breathSessionBridge.getSnapshot()?.onSetRateBpm;
    if (bridgeSetter) {
      bridgeSetter(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
      return;
    }
    if (onOpenBreathPacer) {
      onOpenBreathPacer();
      return;
    }
    flashNotice(
      'Open the Breath Pacer module to start 6.0/min resonant nasal breathing.',
      'amber'
    );
  };

  const handleExportCsv = () => {
    const csv = buildLensCsv(trendRef.current, snapshot, windowMode);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadTextFile(csv, `hrf-fragmentation-${windowMode.toLowerCase()}-${stamp}.csv`);
    flashNotice('Exported HRF fragmentation CSV.', 'teal');
  };

  const handleAudioToggle = useCallback(() => {
    if (lensFluencyAudio.isActive()) {
      lensFluencyAudio.stop();
      return;
    }
    const ok = lensFluencyAudio.start();
    if (!ok) {
      flashNotice(
        'Master audio is muted — unmute global app audio to enable the Fluency Mirror.',
        'amber'
      );
    }
  }, [flashNotice]);

  // ---------- Dual-lens coaching cue ----------
  const coachingCue = useMemo(() => {
    if (!quality.hasSignal) {
      return isIntuitive
        ? 'Waiting for heartbeats from your strap or simulator.'
        : 'Awaiting live RR intervals to initialize Kamath sanitizer and Costa HRF indices.';
    }
    if (quality.isStale) {
      return isIntuitive
        ? 'No new heartbeats for several seconds — check your sensor connection.'
        : 'Beat stream stalled (>8 s without new NN arrival). Trend recording and baseline updates are paused.';
    }
    if (quality.isFlatline) {
      return isIntuitive
        ? 'Beats look frozen at the exact same spacing — check sensor contact before reading choppiness.'
        : `Degenerate flatline: only ${m.nonZeroCount} non-zero delta-NN transitions across ${m.nBeats} beats. HRF is undefined until natural beat variation returns.`;
    }
    if (!quality.calibrated) {
      return isIntuitive
        ? `Collecting heartbeats — about ${quality.beatsRemaining} more needed before this reading settles.`
        : `Costa HRF requires >=${LENS_MIN_BEATS} Kamath-cleaned NN intervals; ${m.nBeats} collected (${Math.round(quality.warmupPct)}%).`;
    }
    if (quality.sqiGated) {
      return isIntuitive
        ? `Signal is too noisy (${quality.artifactPct.toFixed(0)}% fixed) — settle the strap and hold still. Trends and normal marks are paused.`
        : `Kamath SQI gate engaged (${quality.artifactPct.toFixed(1)}% artifacts > ${Math.round(LENS_ARTIFACT_GATE_RATE * 100)}%). Interpolated beats corrupt alternation statistics; trend & baseline persistence paused.`;
    }
    if (quality.artifactWarn) {
      return isIntuitive
        ? `About ${quality.artifactPct.toFixed(0)}% of beats needed fixing — keep still briefly for a cleaner smoothness check.`
        : `Moderate artifact repair (${quality.artifactPct.toFixed(1)}% > ${Math.round(LENS_ARTIFACT_WARN_RATE * 100)}%). Linear spline bridges can bias PAS/PIP; verify strap contact.`;
    }
    if (deltaPas !== null) {
      const dir =
        deltaPas <= -3 ? 'smoother than' : deltaPas >= 3 ? 'choppier than' : 'about the same as';
      if (isIntuitive) {
        return `Your rhythm is ${dir} your ${isSessionBaseline ? 'session mark' : 'saved normal'} (${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} pts).`;
      }
      return `PAS ${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} pts vs ${baselinePas!.toFixed(1)}% ref · PIP ${m.pip.toFixed(1)}% · mean run ${m.meanRunLength.toFixed(2)} beats.`;
    }
    if (isIntuitive) {
      return statusKey === 'LOW'
        ? 'Your heartbeat speeds up and slows down in smooth breathing waves — that is a genuinely calm, well-regulated rhythm.'
        : statusKey === 'MID'
          ? 'Some beats flip back and forth quickly. Slow nasal breathing near 6 breaths/min usually smooths these waves.'
          : 'Many beats are flip-flopping quickly. Check strap fit first, or try a few slow 6/min breaths to restore smooth waves.';
    }
    return `PAS ${pasValue.toFixed(1)}% · PIP ${m.pip.toFixed(1)}% (random ${LENS_RANDOM_PIP}%) · PSS ${m.pss.toFixed(0)}% · IALS ${m.ials.toFixed(2)} (${m.nBeats} Kamath NN).`;
  }, [
    quality,
    isIntuitive,
    m,
    deltaPas,
    isSessionBaseline,
    baselinePas,
    statusKey,
    pasValue
  ]);

  // ---------- High-contrast Dark + Light canvas palette ----------
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            track: 'rgba(148,163,184,0.13)',
            pipTrack: 'rgba(148,163,184,0.16)',
            pipArc: 'rgba(56,189,248,0.55)',
            randomTick: 'rgba(248,113,113,0.75)',
            decel: 'rgba(45,212,191,0.9)',
            accel: 'rgba(56,189,248,0.82)',
            alt: 'rgba(244,114,182,0.96)',
            flat: 'rgba(100,116,139,0.55)',
            hoverHalo: 'rgba(248,250,252,0.85)',
            innerWavePos: 'rgba(45,212,191,0.45)',
            innerWaveNeg: 'rgba(56,189,248,0.42)',
            innerWaveStroke: 'rgba(148,163,184,0.42)',
            newestDot: 'rgba(248,250,252,0.85)',
            centerMuted: '#94a3b8',
            centerSub: '#94a3b8',
            grid: 'rgba(148,163,184,0.12)',
            axisText: '#94a3b8',
            refBand: 'rgba(251,191,36,0.14)',
            refLine: 'rgba(251,191,36,0.55)',
            gateLine: 'rgba(244,63,94,0.62)',
            randomLine: 'rgba(148,163,184,0.34)',
            pipLine: 'rgba(148,163,184,0.68)',
            pasLine: '#f472b6',
            pasGlow: 'rgba(244,114,182,0.22)',
            pasFillTop: 'rgba(244,114,182,0.24)',
            pasFillBot: 'rgba(244,114,182,0.01)',
            probeLine: 'rgba(226,232,240,0.42)',
            breathAura: 'rgba(167,139,250,0.14)'
          }
        : {
            track: 'rgba(15,23,42,0.10)',
            pipTrack: 'rgba(15,23,42,0.12)',
            pipArc: 'rgba(2,132,199,0.55)',
            randomTick: 'rgba(225,29,72,0.75)',
            decel: 'rgba(13,148,136,0.9)',
            accel: 'rgba(2,132,199,0.82)',
            alt: 'rgba(219,39,119,0.92)',
            flat: 'rgba(100,116,139,0.55)',
            hoverHalo: 'rgba(15,23,42,0.85)',
            innerWavePos: 'rgba(13,148,136,0.38)',
            innerWaveNeg: 'rgba(2,132,199,0.35)',
            innerWaveStroke: 'rgba(71,85,105,0.45)',
            newestDot: 'rgba(15,23,42,0.75)',
            centerMuted: '#475569',
            centerSub: '#475569',
            grid: 'rgba(15,23,42,0.08)',
            axisText: '#64748b',
            refBand: 'rgba(217,119,6,0.13)',
            refLine: 'rgba(217,119,6,0.55)',
            gateLine: 'rgba(225,29,72,0.58)',
            randomLine: 'rgba(100,116,139,0.36)',
            pipLine: 'rgba(71,85,105,0.62)',
            pasLine: '#db2777',
            pasGlow: 'rgba(219,39,119,0.18)',
            pasFillTop: 'rgba(219,39,119,0.20)',
            pasFillBot: 'rgba(219,39,119,0.01)',
            probeLine: 'rgba(15,23,42,0.35)',
            breathAura: 'rgba(124,58,237,0.10)'
          },
    [isDarkMode]
  );

  // ---------- 60 fps Ring Draw Ref & Callback ----------
  const ringDrawStateRef = useRef({
    ringCache,
    pasValue,
    pipValue: m.pip,
    calibrated: quality.calibrated,
    hasSignal: quality.hasSignal,
    isFlatline: quality.isFlatline,
    warmupPct: quality.warmupPct,
    statusColor: status.color,
    centerLabel: copy.ringCenterLabel,
    hoveredSlot,
    isFrozen: frozenSnapshot !== null,
    linkedOrbScale,
    pal
  });
  ringDrawStateRef.current = {
    ringCache,
    pasValue,
    pipValue: m.pip,
    calibrated: quality.calibrated,
    hasSignal: quality.hasSignal,
    isFlatline: quality.isFlatline,
    warmupPct: quality.warmupPct,
    statusColor: status.color,
    centerLabel: copy.ringCenterLabel,
    hoveredSlot,
    isFrozen: frozenSnapshot !== null,
    linkedOrbScale,
    pal
  };

  const drawRing = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const s = ringDrawStateRef.current;
    const rv = ringVisualRef.current;
    const p = s.pal;
    const rc = s.ringCache;

    ctx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const minDim = Math.min(width, height);
    const r = minDim * 0.345;
    const rOuter = r + 11;
    const rInnerBase = r * 0.68;
    const innerAmp = r * 0.14;

    // Advance smooth scalar glides
    const stepDt = s.isFrozen ? 0 : dt;
    rv.pasGlide = s.isFrozen ? s.pasValue : glide(rv.pasGlide, s.pasValue, 7.5, stepDt);
    rv.pipGlide = s.isFrozen ? s.pipValue : glide(rv.pipGlide, s.pipValue, 6.5, stepDt);
    rv.warmupGlide = s.isFrozen ? s.warmupPct : glide(rv.warmupGlide, s.warmupPct, 8.0, stepDt);
    rv.beatPulse = s.isFrozen ? 0 : rv.beatPulse * Math.exp(-4.5 * Math.max(0, stepDt));
    if (s.linkedOrbScale !== null) {
      rv.breathOrb = glide(rv.breathOrb, s.linkedOrbScale, 8.0, stepDt);
    }

    // Optional soft Breath Pacer mirror aura inside center when unified central pacer is active
    if (s.linkedOrbScale !== null) {
      const auraR = rInnerBase * (0.45 + 0.45 * rv.breathOrb);
      ctx.fillStyle = p.breathAura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer thin PIP reference gauge (or radial warmup progress when calibrating)
    ctx.strokeStyle = p.pipTrack;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.stroke();

    if (s.calibrated) {
      const pipAngle = (Math.max(0, Math.min(100, rv.pipGlide)) / 100) * Math.PI * 2;
      ctx.strokeStyle = p.pipArc;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + pipAngle);
      ctx.stroke();

      // 66.7% white-noise expectation tick on outer gauge
      const randA = -Math.PI / 2 + (LENS_RANDOM_PIP / 100) * Math.PI * 2;
      ctx.strokeStyle = p.randomTick;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(randA) * (rOuter - 3), cy + Math.sin(randA) * (rOuter - 3));
      ctx.lineTo(cx + Math.cos(randA) * (rOuter + 3), cy + Math.sin(randA) * (rOuter + 3));
      ctx.stroke();
    } else if (s.hasSignal && !s.isFlatline) {
      const warmA = (Math.max(0, Math.min(100, rv.warmupGlide)) / 100) * Math.PI * 2;
      ctx.strokeStyle = p.decel;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + warmA);
      ctx.stroke();
    }

    // Main beat-ring track
    ctx.strokeStyle = p.track;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Inner delta-NN radial waveform morphology ribbon (pre-normalized outside rAF)
    const step = (Math.PI * 2) / LENS_RING_BEATS;
    const offset = LENS_RING_BEATS - rc.count;
    if (rc.count >= 4) {
      ctx.beginPath();
      for (let i = 0; i < rc.count; i++) {
        const slot = offset + i;
        const targetD = rc.normDelta[i];
        rv.slotDelta[slot] = s.isFrozen
          ? targetD
          : glide(rv.slotDelta[slot], targetD, 9.0, stepDt);
        const midA = -Math.PI / 2 + (slot + 0.5) * step;
        const rad = rInnerBase + rv.slotDelta[slot] * innerAmp;
        const px = cx + Math.cos(midA) * rad;
        const py = cy + Math.sin(midA) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = p.innerWaveStroke;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Reference circle for zero delta-NN
      ctx.strokeStyle = p.track;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(cx, cy, rInnerBase, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 72 beat-transition arcs with smooth radial glide for alternation lifts
    for (let i = 0; i < rc.count; i++) {
      const slot = offset + i;
      const cls = rc.classes[i];
      const targetLift = cls === SEG_ALT ? 4.5 : 0;
      rv.slotRadii[slot] = s.isFrozen
        ? targetLift
        : glide(rv.slotRadii[slot], targetLift, 10.0, stepDt);
      const lift = rv.slotRadii[slot];

      const a0 = -Math.PI / 2 + slot * step + step * 0.12;
      const a1 = a0 + step * 0.76;
      const isHovered = s.hoveredSlot === i;

      let segColor = p.flat;
      if (cls === SEG_DECEL) segColor = p.decel;
      else if (cls === SEG_ACCEL) segColor = p.accel;
      else if (cls === SEG_ALT) segColor = p.alt;

      ctx.beginPath();
      ctx.arc(cx, cy, r + lift + (isHovered ? 2 : 0), a0, a1);
      ctx.strokeStyle = isHovered ? p.hoverHalo : segColor;
      ctx.lineWidth = cls === SEG_ALT ? (isHovered ? 7 : 5) : isHovered ? 5.5 : 3.2;
      ctx.lineCap = 'butt';
      ctx.stroke();
    }

    // Newest-beat marker at 12 o'clock with smooth beat-arrival pulse
    const pulseBoost = rv.beatPulse * 2.4;
    ctx.fillStyle = p.newestDot;
    ctx.beginPath();
    ctx.arc(cx, cy - rOuter - 5, 2.1 + pulseBoost * 0.45, 0, Math.PI * 2);
    ctx.fill();
    if (rv.beatPulse > 0.04) {
      ctx.save();
      ctx.strokeStyle = s.statusColor;
      ctx.globalAlpha = rv.beatPulse * 0.65;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy - rOuter - 5, 3 + pulseBoost * 2.1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Center PAS readout
    ctx.textAlign = 'center';
    ctx.fillStyle = s.calibrated ? s.statusColor : p.centerMuted;
    ctx.font = 'bold 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    const centerText = s.calibrated
      ? `${rv.pasGlide.toFixed(0)}%`
      : s.isFlatline
        ? 'FLAT'
        : s.hasSignal
          ? `${Math.round(rv.warmupGlide)}%`
          : '--';
    ctx.fillText(centerText, cx, cy + 4);

    ctx.fillStyle = p.centerSub;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const subText = s.calibrated
      ? s.centerLabel
      : s.isFlatline
        ? 'NO dNN'
        : s.hasSignal
          ? 'WARMUP'
          : 'STANDBY';
    ctx.fillText(subText, cx, cy + 19);
    ctx.textAlign = 'left';
  }, []);

  // ---------- 60 fps Superfluid Trend Draw Ref & Callback ----------
  const trendDrawStateRef = useRef({
    trendCache,
    alertGate,
    baselinePas,
    hoveredTrendIdx,
    isIntuitive,
    isFrozen: frozenSnapshot !== null,
    pal
  });
  trendDrawStateRef.current = {
    trendCache,
    alertGate,
    baselinePas,
    hoveredTrendIdx,
    isIntuitive,
    isFrozen: frozenSnapshot !== null,
    pal
  };

  const drawTrend = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const s = trendDrawStateRef.current;
    const td = trendDrawRef.current;
    const p = s.pal;
    const pts = trendRef.current;
    const tc = s.trendCache;

    ctx.clearRect(0, 0, width, height);
    const padL = TREND_PAD.l;
    const padR = TREND_PAD.r;
    const padT = TREND_PAD.t;
    const padB = TREND_PAD.b;
    const w = Math.max(1, width - padL - padR);
    const h = Math.max(1, height - padT - padB);

    // Breathing Y ceiling (smoothly expands to 100% if PIP > 80%, never clips)
    td.ceiling = s.isFrozen ? tc.peakY : glide(td.ceiling, tc.peakY, 4.5, dt);
    const yMax = Math.max(80, td.ceiling);
    const yOf = (v: number) => padT + h - (Math.min(yMax, Math.max(0, v)) / yMax) * h;

    // Horizontal grid & Y axis ticks
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = p.axisText;
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    const ticks = yMax > 88 ? [0, 25, 50, 75, 100] : [0, 20, 40, 60, 80];
    for (let i = 0; i < ticks.length; i++) {
      const v = ticks[i];
      if (v > yMax + 0.5) continue;
      const py = yOf(v);
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + w, py);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(`${v}`, padL - 5, py + 3);
    }
    ctx.textAlign = 'left';

    // 66.7% white-noise PIP reference hairline
    ctx.save();
    ctx.setLineDash([2, 4]);
    ctx.strokeStyle = p.randomLine;
    ctx.lineWidth = 1;
    const yRand = yOf(LENS_RANDOM_PIP);
    ctx.beginPath();
    ctx.moveTo(padL, yRand);
    ctx.lineTo(padL + w, yRand);
    ctx.stroke();
    ctx.restore();

    // Baseline +-3 pt reference band
    if (s.baselinePas !== null) {
      const yHi = yOf(s.baselinePas + 3);
      const yLo = yOf(s.baselinePas - 3);
      ctx.fillStyle = p.refBand;
      ctx.fillRect(padL, yHi, w, Math.max(2, yLo - yHi));
      ctx.strokeStyle = p.refLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, yOf(s.baselinePas));
      ctx.lineTo(padL + w, yOf(s.baselinePas));
      ctx.stroke();
    }

    // Alert gate dashed threshold line
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = p.gateLine;
    ctx.lineWidth = 1.2;
    const yGate = yOf(s.alertGate);
    ctx.beginPath();
    ctx.moveTo(padL, yGate);
    ctx.lineTo(padL + w, yGate);
    ctx.stroke();
    ctx.restore();

    const n = Math.min(pts.length, tc.count, LENS_TREND_MAX);
    if (n < 2) {
      ctx.fillStyle = p.axisText;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      fillWrappedCentered(
        ctx,
        s.isIntuitive
          ? 'Trend adds a point every 5 seconds once calibrated'
          : 'Trend fills in every 5 s once >=60 clean NN beats accumulate',
        padL + w / 2,
        padT + h / 2,
        w - 16
      );
      ctx.textAlign = 'left';
      return;
    }

    const denom = Math.max(1, n - 1);
    for (let i = 0; i < n; i++) {
      td.xs[i] = padL + (i / denom) * w;
      td.pipYs[i] = yOf(tc.pipSmooth[i]);
      td.pasYs[i] = yOf(tc.pasSmooth[i]);
    }

    // Secondary PIP monotone spline
    ctx.save();
    ctx.strokeStyle = p.pipLine;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    traceMonotoneSpline(ctx, td.xs, td.pipYs, n);
    ctx.stroke();
    ctx.restore();

    // Primary PAS gradient under-fill + glow + crisp monotone spline
    const baseY = padT + h;
    const fillGrad = ctx.createLinearGradient(0, padT, 0, baseY);
    fillGrad.addColorStop(0, p.pasFillTop);
    fillGrad.addColorStop(1, p.pasFillBot);
    ctx.beginPath();
    ctx.moveTo(td.xs[0], baseY);
    traceMonotoneSpline(ctx, td.xs, td.pasYs, n, true);
    ctx.lineTo(td.xs[n - 1], baseY);
    ctx.closePath();
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, td.xs, td.pasYs, n);
    ctx.strokeStyle = p.pasGlow;
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = p.pasLine;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Latest live PAS endpoint dot
    ctx.fillStyle = p.pasLine;
    ctx.beginPath();
    ctx.arc(td.xs[n - 1], td.pasYs[n - 1], 3, 0, Math.PI * 2);
    ctx.fill();

    // Interactive hover vertical probe
    const hi = s.hoveredTrendIdx;
    if (hi !== null && hi >= 0 && hi < n) {
      const hx = td.xs[hi];
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = p.probeLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, baseY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = p.pipLine;
      ctx.beginPath();
      ctx.arc(hx, td.pipYs[hi], 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.pasLine;
      ctx.beginPath();
      ctx.arc(hx, td.pasYs[hi], 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // X-axis time span labels
    const spanMs = Math.max(0, pts[n - 1].t - pts[0].t);
    ctx.fillStyle = p.axisText;
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(fmtSpanLabel(spanMs), padL, height - 4);
    ctx.textAlign = 'right';
    ctx.fillText('Now', padL + w, height - 4);
    ctx.textAlign = 'left';
  }, []);

  // ---------- Pointer hover handlers ----------
  const handleRingPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (ringCache.count === 0) {
      setHoveredSlot(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - rect.left - rect.width / 2;
    const dy = e.clientY - rect.top - rect.height / 2;
    const dist = Math.hypot(dx, dy);
    const r = Math.min(rect.width, rect.height) * 0.345;
    if (dist < r * 0.35 || dist > r + 20) {
      setHoveredSlot(null);
      return;
    }
    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    const slot = Math.min(LENS_RING_BEATS - 1, Math.floor((angle / (Math.PI * 2)) * LENS_RING_BEATS));
    const offset = LENS_RING_BEATS - ringCache.count;
    const idx = slot - offset;
    setHoveredSlot(idx >= 0 && idx < ringCache.count ? idx : null);
  };

  const handleTrendPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const n = trendRef.current.length;
    if (n < 2) {
      setHoveredTrendIdx(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const w = Math.max(1, rect.width - TREND_PAD.l - TREND_PAD.r);
    const rel = (e.clientX - rect.left - TREND_PAD.l) / w;
    if (rel < 0 || rel > 1) {
      setHoveredTrendIdx(null);
      return;
    }
    setHoveredTrendIdx(Math.min(n - 1, Math.max(0, Math.round(rel * (n - 1)))));
  };

  const hoveredBeatInfo =
    hoveredSlot !== null && hoveredSlot >= 0 && hoveredSlot < ringCache.count
      ? {
          cls: ringCache.classes[hoveredSlot],
          deltaMs: ringCache.rawDeltaMs[hoveredSlot],
          beatsAgo: ringCache.count - hoveredSlot
        }
      : null;

  const hoveredTrendPoint =
    hoveredTrendIdx !== null && hoveredTrendIdx >= 0 && hoveredTrendIdx < trendRef.current.length
      ? trendRef.current[hoveredTrendIdx]
      : null;

  const hasChestResp =
    typeof chestRespBpm === 'number' &&
    Number.isFinite(chestRespBpm) &&
    chestRespBpm >= 3 &&
    chestRespBpm <= 35;

  const pacerLinkAvailable = Boolean(
    onSetPacerRate ||
      onStopPacer ||
      onOpenBreathPacer ||
      bridgeSnap?.onSetRateBpm ||
      bridgeSnap?.onToggleRun
  );

  const smoothnessPct = computeWaveSmoothnessPct(
    m.pip,
    pasValue,
    quality.calibrated,
    quality.hasSignal,
    quality.isFlatline
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Rhythm Smoothness',
        empirical: 'Heart Rate Fragmentation Lens'
      }}
      subtitle={{
        intuitive: `Smooth breath waves vs choppy steps · ${status.label}${frozenSnapshot ? ' · Paused' : ''}`,
        empirical: `Costa HRF · Kamath SQI · ${status.label}${frozenSnapshot ? ' · Frozen' : ''}`
      }}
      icon={<ScanEye className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'SMOOTH' : copy.headerLabel}
          value={
            isIntuitive
              ? smoothnessPct !== null
                ? `${smoothnessPct}`
                : '--'
              : quality.calibrated
                ? pasValue.toFixed(0)
                : '--'
          }
          unit={
            isIntuitive
              ? smoothnessPct !== null
                ? '%'
                : ''
              : quality.calibrated
                ? '%'
                : ''
          }
          accentColor={status.color}
        />
      }
      audioOverride={{
        active: audioActive,
        onToggle: handleAudioToggle,
        onStop: () => lensFluencyAudio.stop(),
        onPreempt: () => lensFluencyAudio.stop(),
        profileLabel: copy.audioProfile,
        tuningSummary: quality.calibrated
          ? isIntuitive
            ? `Smoothness ${smoothnessPct ?? '--'}%`
            : `PAS ${pasValue.toFixed(0)}% · PIP ${m.pip.toFixed(0)}%`
          : 'Warming up'
      }}
      coachingCue={isIntuitive ? undefined : coachingCue}
      coachingPrefix={isIntuitive ? undefined : copy.coachingPrefix}
      coachingAccentColor={status.color}
      haloAccentHex={status.color}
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
      {isIntuitive ? (
        <LensIntuitiveBento
          quality={quality}
          pip={m.pip}
          pasValue={pasValue}
          meanRunLength={m.meanRunLength}
          windowRmssd={snapshot.windowRmssd}
          ringCount={ringCache.count}
          ringClasses={ringCache.classes}
          ringNormDelta={ringCache.normDelta}
          trendPoints={trendRef.current}
          baselinePas={baselinePas}
          baselinePip={activeBaseline?.pip ?? null}
          isSessionBaseline={isSessionBaseline}
          windowMode={windowMode}
          isFrozen={frozenSnapshot !== null}
          canSaveBaseline={quality.canSaveBaseline}
          hasActiveBaseline={activeBaseline !== null}
          pacerLinkAvailable={pacerLinkAvailable}
          linkedPacerRunning={linkedPacerRunning}
          linkedPhaseLabel={linkedPhaseLabel}
          linkedRateBpm={linkedRateBpm}
          linkedOrbScale={linkedOrbScale}
          audioActive={audioActive}
          statusNotice={statusNotice}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onChangeWindowMode={setWindowMode}
          onToggleBaseline={handleToggleBaseline}
          onToggleFreeze={() => setFrozenSnapshot(prev => (prev !== null ? null : liveAnalysis))}
          onTogglePacer={handleToggleLinkedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onToggleAudio={handleAudioToggle}
          onDismissNotice={() => setStatusNotice(null)}
        />
      ) : (
        <LensEmpiricalBento
          quality={quality}
          usingLegacy={usingLegacy}
          snapshot={snapshot}
          m={m}
          pasValue={pasValue}
          deltaPas={deltaPas}
          statusColor={status.color}
          statusNotice={statusNotice}
          windowMode={windowMode}
          alertGate={alertGate}
          activeBaseline={activeBaseline}
          baselinePas={baselinePas}
          isSessionBaseline={isSessionBaseline}
          frozen={frozenSnapshot !== null}
          trendCount={trendRef.current.length}
          pacerLinkAvailable={pacerLinkAvailable}
          linkedPacerRunning={linkedPacerRunning}
          linkedPhaseLabel={linkedPhaseLabel}
          linkedRateBpm={linkedRateBpm}
          chestRespBpm={chestRespBpm}
          hasChestResp={hasChestResp}
          hoveredBeatInfo={hoveredBeatInfo}
          hoveredTrendPoint={hoveredTrendPoint}
          trendSummary={trendSummary}
          directProvenance={directProvenance}
          exploratoryProvenance={exploratoryProvenance}
          diagnostics={diagnostics}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onDismissNotice={() => setStatusNotice(null)}
          onChangeWindowMode={setWindowMode}
          onChangeAlertGate={setAlertGate}
          onToggleLinkedPacer={handleToggleLinkedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onToggleBaseline={handleToggleBaseline}
          onToggleFreeze={() => setFrozenSnapshot(prev => (prev !== null ? null : liveAnalysis))}
          onExportCsv={handleExportCsv}
          onDrawRing={drawRing}
          onDrawTrend={drawTrend}
          onRingPointerMove={handleRingPointerMove}
          onRingPointerLeave={() => setHoveredSlot(null)}
          onTrendPointerMove={handleTrendPointerMove}
          onTrendPointerLeave={() => setHoveredTrendIdx(null)}
        />
      )}
    </ModuleWrapper>
  );
};
