import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  Pause,
  Play,
  ScanEye,
  ShieldCheck,
  Square,
  Wind,
  X
} from 'lucide-react';
import type { BreathPhase, DiagnosticsMetrics } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout,
  ScienceLens
} from '../shared/DualLensCard';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { HrCorrectionToggleStrip } from './research/ResearchTelemetryStrips';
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
      ctx.textAlign = 'center';
      ctx.fillText(
        s.isIntuitive
          ? 'Trend adds a point every 5 seconds once calibrated'
          : 'Trend fills in every 5 s once >=60 clean NN beats accumulate',
        padL + w / 2,
        padT + h / 2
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

  const fullHrfReady = quality.calibrated && !usingLegacy;
  const showPas = (v: number, digits = 1) => (quality.calibrated ? v.toFixed(digits) : '--');
  const showFullMetric = (v: number, digits = 1) => (fullHrfReady ? v.toFixed(digits) : '--');

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const cardBg = isDarkMode
    ? 'bg-[#070a11] border-slate-800/80'
    : 'bg-slate-50 border-slate-200';
  const stripBg = isDarkMode
    ? 'bg-slate-900/50 border-slate-800/90'
    : 'bg-slate-50 border-slate-200';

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

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Choppy Heartbeat Check',
        empirical: 'Heart Rate Fragmentation Lens'
      }}
      subtitle={{
        intuitive: `Smooth waves or flip-flopping beats? · ${status.label}${frozenSnapshot ? ' · Paused' : ''}`,
        empirical: `Costa HRF · Kamath SQI · ${status.label}${frozenSnapshot ? ' · Frozen' : ''}`
      }}
      icon={<ScanEye className="w-4 h-4 text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label={copy.headerLabel}
          value={quality.calibrated ? pasValue.toFixed(0) : '--'}
          unit={quality.calibrated ? '%' : ''}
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
          ? `PAS ${pasValue.toFixed(0)}% · PIP ${m.pip.toFixed(0)}%`
          : 'Warming up'
      }}
      coachingCue={coachingCue}
      coachingPrefix={copy.coachingPrefix}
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
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Pillar 3: Hard Kamath SQI Gate Banner (>20% artifact or rejected epoch) */}
        {quality.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-500" />
              <span className="leading-snug break-words font-medium">
                {isIntuitive
                  ? 'Signal noise detected — adjust your chest strap and stay still briefly. Trend recording and saved normal marks are paused until beats settle.'
                  : 'Kamath SQI gate active (>20% beat artifacts or epoch rejected) — HRF trend recording, paradox flags, and hardware reference saving paused until clean NN returns.'}
              </span>
            </div>
            <span className="font-mono text-[10px] tabular-nums shrink-0">
              {quality.artifactPct.toFixed(0)}% artifacts · A:{snapshot.typeACount} B:{snapshot.typeBCount} S:{snapshot.splineRepairedCount}
            </span>
          </div>
        )}

        {/* Pillar 3: Stale feed or flatline integrity notice */}
        {!quality.sqiGated && (quality.isStale || quality.isFlatline) && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-amber-500/35 bg-amber-950/20 text-amber-200'
                : 'border-amber-300 bg-amber-50/90 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">
              {quality.isStale
                ? isIntuitive
                  ? 'No new heartbeats received for over 8 seconds — readings are held until your strap reconnects.'
                  : 'Signal freshness gate: >8 s since last RR arrival. Trend and baseline writes paused.'
                : isIntuitive
                  ? 'Beats are identical with no natural variation — check sensor contact before reading choppiness.'
                  : `Flatline detected (${m.nonZeroCount} non-zero delta-NN across ${m.nBeats} beats) — HRF indices suppressed rather than reporting 0% fragmentation.`}
            </span>
          </div>
        )}

        {/* Pillar 3: Explicit Warmup Progress Bar (never shows misleading 0% before 60 clean NN) */}
        {!usingLegacy && quality.hasSignal && !quality.calibrated && !quality.isFlatline && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 min-w-0 ${stripBg}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {isIntuitive
                  ? `Warming up your smoothness check — ${quality.beatsRemaining} more beats needed`
                  : `Calibrating Costa HRF window · ${quality.beatsRemaining} Kamath-clean NN beats remaining`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] shrink-0 ${subtle}`}>
                {m.nBeats} / {LENS_MIN_BEATS} NN ({Math.round(quality.warmupPct)}%)
              </span>
            </div>
            <div
              className={`h-1.5 w-full rounded-full overflow-hidden ${
                isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
              }`}
            >
              <div
                className="h-full bg-teal-500 transition-all duration-500"
                style={{ width: `${Math.max(4, quality.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Action feedback toast (audio mute guard, hardware vs session baseline notice, CSV export) */}
        {statusNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2 min-w-0 ${
              statusNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-teal-500/40 bg-teal-950/25 text-teal-200'
                  : 'border-teal-300 bg-teal-50 text-teal-900'
            }`}
          >
            <span className="leading-snug break-words">{statusNotice.text}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss notice"
              className="opacity-70 hover:opacity-100 shrink-0"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Layer 2 Action Strip */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl<LensWindowMode>
              ariaLabel={isIntuitive ? 'How much time to look at' : 'Fragmentation analysis window'}
              options={[
                { value: '2M', label: '2 min' },
                { value: '5M', label: '5 min' },
                { value: 'ALL', label: copy.windowAll }
              ]}
              value={windowMode}
              onChange={setWindowMode}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionRangeControl
                label={copy.gateLabel}
                value={alertGate}
                min={10}
                max={50}
                step={5}
                valueLabel={`${alertGate}%`}
                onChange={setAlertGate}
                accent="rose"
                isDarkMode={isDarkMode}
              />
              {pacerLinkAvailable && (
                <ActionToggleButton
                  active={linkedPacerRunning}
                  onClick={handleToggleLinkedPacer}
                  icon={linkedPacerRunning ? <Square size={11} /> : <Wind size={12} />}
                  label={linkedPacerRunning ? copy.paceStop : copy.paceStart}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title="Link to the single central Breath Pacer at 6.0 breaths/min (42/58) to restore smooth multi-beat RSA waves"
                />
              )}
              <ActionToggleButton
                active={activeBaseline !== null}
                onClick={handleToggleBaseline}
                disabled={activeBaseline === null && !quality.canSaveBaseline}
                icon={
                  activeBaseline !== null ? (
                    <X className="w-3.5 h-3.5" />
                  ) : (
                    <Bookmark className="w-3.5 h-3.5" />
                  )
                }
                label={activeBaseline !== null ? copy.anchorClear : copy.anchorSet}
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  quality.canPersistHardware
                    ? 'Save current HRF reference to hardware baseline'
                    : 'Set session-only reference (hardware persistence requires connected non-simulated sensor)'
                }
              />
              <ActionToggleButton
                active={frozenSnapshot !== null}
                onClick={() =>
                  setFrozenSnapshot(prev => (prev !== null ? null : liveAnalysis))
                }
                icon={
                  frozenSnapshot !== null ? (
                    <Play className="w-3.5 h-3.5" />
                  ) : (
                    <Pause className="w-3.5 h-3.5" />
                  )
                }
                label={frozenSnapshot !== null ? 'Resume' : copy.freezeLabel}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={false}
                onClick={handleExportCsv}
                disabled={!quality.calibrated && trendRef.current.length === 0}
                icon={<Download className="w-3.5 h-3.5" />}
                label="CSV"
                accent="emerald"
                isDarkMode={isDarkMode}
                title="Download HRF summary and session trend as CSV"
              />
            </>
          }
        />

        {/* Pillar 5: Linked Breath Pacer Live Sync Strip (appears cleanly only when unified pacer is running) */}
        {linkedPacerRunning && (
          <div
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono min-w-0 ${
              isDarkMode
                ? 'border-violet-500/35 bg-violet-950/20 text-violet-200'
                : 'border-violet-300 bg-violet-50 text-violet-900'
            }`}
          >
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <Wind size={12} className="shrink-0 text-violet-400" />
              <span>
                {isIntuitive ? 'Synced with Breath Pacer' : 'Unified Breath Pacer Linked'}
                {linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/min` : ''}
                {linkedPhaseLabel ? ` · ${linkedPhaseLabel}` : ''}
              </span>
            </span>
            {onOpenBreathPacer && (
              <button
                type="button"
                onClick={onOpenBreathPacer}
                className="text-[10px] underline underline-offset-2 shrink-0 hover:opacity-80"
              >
                Open Breath Studio
              </button>
            )}
          </div>
        )}

        {/* Pillar 2 & 8: Dual 60 fps Fluid Canvas Stage (Zero Overlap Legends) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
          {/* Canvas 1: 60 fps Radial Beat Fragmentation Ring */}
          <div className={`w-full rounded-xl border overflow-hidden flex flex-col min-w-0 ${cardBg}`}>
            <div className="px-2.5 pt-2 pb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] font-mono min-w-0">
              <span className={subtle}>
                {isIntuitive
                  ? `Latest ${LENS_RING_BEATS} beats · outer ring = flips`
                  : `72-beat HRF ring · inner = dNN · outer = PIP (66.7% tick)`}
              </span>
              {hoveredBeatInfo && (
                <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                  -{hoveredBeatInfo.beatsAgo}b · {hoveredBeatInfo.deltaMs >= 0 ? '+' : ''}
                  {hoveredBeatInfo.deltaMs.toFixed(0)} ms ·{' '}
                  {hoveredBeatInfo.cls === SEG_ALT
                    ? copy.legendAlt
                    : hoveredBeatInfo.cls === SEG_DECEL
                      ? copy.legendDecel
                      : hoveredBeatInfo.cls === SEG_ACCEL
                        ? copy.legendAccel
                        : copy.legendFlat}
                </span>
              )}
            </div>
            <div
              className="h-48 w-full cursor-crosshair"
              onPointerMove={handleRingPointerMove}
              onPointerLeave={() => setHoveredSlot(null)}
            >
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={drawRing}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Live 60 fps ring of your latest 72 heartbeats coloured by slowing, speeding or flip-flopping'
                    : 'Live 60 fps radial ring of the 72 most recent beat transitions coloured by deceleration, acceleration or alternation'
                }
              />
            </div>
            <div
              className={`px-2.5 py-1.5 border-t flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] font-mono ${
                isDarkMode
                  ? 'border-slate-800/70 text-slate-400'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-sm bg-teal-400" aria-hidden="true" />
                {copy.legendDecel}
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-sm bg-sky-400" aria-hidden="true" />
                {copy.legendAccel}
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-sm bg-pink-400" aria-hidden="true" />
                {copy.legendAlt}
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-sm bg-slate-500" aria-hidden="true" />
                {copy.legendFlat}
              </span>
            </div>
          </div>

          {/* Canvas 2: 60 fps Superfluid PAS & PIP Trend Trajectory */}
          <div className={`w-full rounded-xl border overflow-hidden flex flex-col min-w-0 ${cardBg}`}>
            <div className="px-2.5 pt-2 pb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] font-mono min-w-0">
              <span className={subtle}>
                {hoveredTrendPoint ? (
                  <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                    {new Date(hoveredTrendPoint.t).toLocaleTimeString([], {
                      minute: '2-digit',
                      second: '2-digit'
                    })}{' '}
                    · PAS {hoveredTrendPoint.pas.toFixed(1)}% · PIP {hoveredTrendPoint.pip.toFixed(1)}% · PSS{' '}
                    {hoveredTrendPoint.pss.toFixed(0)}%
                  </span>
                ) : isIntuitive ? (
                  `Choppiness (pink) · flips (grey) · dashed = alert${baselinePas !== null ? ' · band = normal' : ''}`
                ) : (
                  `PAS (pink) · PIP (grey) · 30m max · gate dashed${baselinePas !== null ? ' · ref band' : ''}`
                )}
              </span>
              {trendSummary.count >= 2 && !hoveredTrendPoint && (
                <span className={`tabular-nums shrink-0 ${subtle}`}>
                  {trendSummary.smoothPct}% smooth
                  {trendSummary.direction === 'SMOOTHING'
                    ? ' · smoothing'
                    : trendSummary.direction === 'FRAGMENTING'
                      ? ' · rising'
                      : ''}
                </span>
              )}
            </div>
            <div
              className="flex-1 min-h-[192px] cursor-crosshair"
              onPointerMove={handleTrendPointerMove}
              onPointerLeave={() => setHoveredTrendIdx(null)}
            >
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={drawTrend}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Smooth choppiness trend over time'
                    : 'Superfluid PAS and PIP fragmentation trend over time'
                }
              />
            </div>
            <div
              className={`px-2.5 py-1.5 border-t flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono ${
                isDarkMode
                  ? 'border-slate-800/70 text-slate-400'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              <span>
                {trendSummary.count >= 2
                  ? `Mean ${trendSummary.meanPas.toFixed(1)}% · Range ${trendSummary.minPas.toFixed(0)}-${trendSummary.maxPas.toFixed(0)}%`
                  : '5 s trend sampling · 66.7% white-noise line'}
              </span>
              {activeBaseline && (
                <span className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}>
                  {isSessionBaseline ? 'Session ref' : 'Hardware ref'} {activeBaseline.pas.toFixed(1)}%
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Pillar 7 & 8: 4 Core HRF KPI Readouts with Honest Provenance & Tri-Lens Parity */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 min-w-0">
          <MetricReadout
            label={copy.pasLabel}
            value={showPas(pasValue, 1)}
            unit={quality.calibrated ? '%' : ''}
            provenance={directProvenance}
            tooltip={copy.pasTooltip}
            sublabel={
              deltaPas !== null
                ? isIntuitive
                  ? `${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} vs ${isSessionBaseline ? 'session mark' : 'your normal'}`
                  : `delta ${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)} pts vs ref`
                : copy.pasSubDefault
            }
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.pipLabel}
            value={showFullMetric(m.pip, 1)}
            unit={fullHrfReady ? '%' : ''}
            provenance={directProvenance}
            tooltip={copy.pipTooltip}
            sublabel={copy.pipSub}
            accentColor={isDarkMode ? '#cbd5e1' : '#334155'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.pssLabel}
            value={showFullMetric(m.pss, 0)}
            unit={fullHrfReady ? '%' : ''}
            provenance={directProvenance}
            tooltip={copy.pssTooltip}
            sublabel={copy.pssSub}
            accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.ialsLabel}
            value={showFullMetric(m.ials, 2)}
            provenance={directProvenance}
            tooltip={copy.ialsTooltip}
            sublabel={
              fullHrfReady
                ? isIntuitive
                  ? `avg ${m.meanRunLength.toFixed(1)} beats/wave · ${m.nBeats} beats`
                  : `mean run ${m.meanRunLength.toFixed(2)} b · ${m.nBeats} NN`
                : usingLegacy
                  ? 'Requires raw RR stream'
                  : `${m.nBeats}/${LENS_MIN_BEATS} Kamath NN`
            }
            accentColor={
              quality.sqiGated
                ? isDarkMode
                  ? '#f59e0b'
                  : '#b45309'
                : quality.artifactWarn
                  ? isDarkMode
                    ? '#a78bfa'
                    : '#7c3aed'
                  : isDarkMode
                    ? '#2dd4bf'
                    : '#0d9488'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Monotonic Run Breakdown + Kamath SQI + Frontier Wavefront Continuity Strip */}
        <div
          className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[11px] font-mono tabular-nums min-w-0 ${stripBg}`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <span className={`inline-flex items-center gap-1 font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              <ShieldCheck
                size={12}
                className={
                  quality.sqiGated
                    ? 'text-amber-500'
                    : quality.artifactWarn
                      ? 'text-violet-400'
                      : 'text-teal-500'
                }
              />
              {isIntuitive ? 'Signal Quality' : 'Kamath SQI'}{' '}
              {quality.hasSignal ? `${snapshot.validEpochPct.toFixed(0)}%` : '--'}
            </span>
            <span className={subtle}>
              Type A:{snapshot.typeACount} · B:{snapshot.typeBCount} · Spline:{snapshot.splineRepairedCount}
            </span>
            {hasChestResp && (
              <span className={isDarkMode ? 'text-sky-300' : 'text-sky-700'}>
                {isIntuitive ? 'Breath' : 'Chest Resp'} {chestRespBpm!.toFixed(1)}/min
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            {fullHrfReady ? (
              <>
                <span className={isDarkMode ? 'text-teal-300' : 'text-teal-700'}>
                  {isIntuitive ? 'Smooth (>=3b)' : 'Runs >=3'}{' '}
                  {m.runBreakdown.len3PlusPct.toFixed(0)}%
                </span>
                <span className={subtle}>
                  {isIntuitive ? 'Short (2b)' : 'Len 2'} {m.runBreakdown.len2Pct.toFixed(0)}%
                </span>
                <span className={isDarkMode ? 'text-pink-300' : 'text-pink-700'}>
                  {isIntuitive ? '1-beat flips' : 'Len 1'} {m.runBreakdown.len1Pct.toFixed(0)}%
                </span>
                {!isIntuitive && (
                  <span
                    className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}
                    title={`Exploratory provenance (${exploratoryProvenance}): fractional margin below 66.7% white-noise PIP limit.`}
                  >
                    Order {m.wavefrontOrderPct.toFixed(0)}% ({exploratoryProvenance.toLowerCase()})
                  </span>
                )}
              </>
            ) : (
              <span className={subtle}>
                {usingLegacy
                  ? 'Run-length spectrum requires raw RR stream'
                  : isIntuitive
                    ? 'Wave-length mix appears once calibrated'
                    : 'Run-length spectrum awaits >=60 clean NN'}
              </span>
            )}
          </div>
        </div>

        {/* HRF vs RMSSD Paradox Warning (strictly gated on clean SQI & calibration) */}
        {quality.paradoxFlag && (
          <div
            role="alert"
            className={`p-2.5 rounded-lg border text-xs font-mono leading-relaxed break-words ${
              isDarkMode
                ? 'border-rose-500/50 bg-rose-500/10 text-rose-300'
                : 'border-rose-300 bg-rose-50 text-rose-800'
            }`}
          >
            {isIntuitive
              ? `Heads up: Standard variability looks high (${snapshot.windowRmssd.toFixed(0)} ms), but beats are flip-flopping rapidly (Choppiness ${pasValue.toFixed(0)}%). That is jagged jitter rather than calm breathing waves.`
              : quality.paradoxReason}
          </div>
        )}

        {/* Preserved Sacha / de Geus HR-Corrected HRV Strip */}
        {diagnostics && <HrCorrectionToggleStrip metrics={diagnostics} compact />}

        <DualLensPanel
          laymanTitle="Smooth waves vs. flip-flopping"
          laymanBody="A healthy resting heartbeat speeds up and slows down in smooth waves that follow your breath. Fragmentation means the beat flips faster-slower-faster-slower from one beat to the next. That can look like high variability on other meters, but it is not the good kind."
          laymanTakeaway="Lower choppiness at rest is better. Noisy contact or movement can fake it, so check the Signal Quality bar first, and try slow 6/min nasal breathing to smooth the rhythm."
          classicalTitle="Costa Heart Rate Fragmentation (HRF)"
          classicalBody="HRF separates vagally mediated multi-beat respiratory oscillation from non-vagal beat-to-beat alternation downstream of Kamath Type A/B and bounded spline beat reconstruction. PIP is the share of inflection points, IALS the inverse mean length of acceleration/deceleration segments, PSS the share of delta-NN in short segments (<3 beats), and PAS the share in alternation runs of >=4. An uncorrelated white-noise series gives PIP = 66.7%. Fragmentation inflates RMSSD and HF power, so read those alongside it."
          classicalFormula="PAS = 100 * (delta-NN in alternation runs >= 4) / N(delta-NN != 0) · PIP_random = 66.7%"
          frontierTitle="Sinoatrial Wavefront Continuity"
          frontierBody="Fluent beat-to-beat continuity preserves clean phase propagation along the cardiac cycle. Beat-to-beat alternation acts like high-frequency phase noise that fractures lower-frequency cardiorespiratory coherence; the gap between live PIP and the 66.7% white-noise ceiling indexes how much structured, multi-beat order remains."
          frontierCitation="Costa, Davis & Goldberger (2017) Frontiers in Physiology 8:255 — Heart Rate Fragmentation"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
