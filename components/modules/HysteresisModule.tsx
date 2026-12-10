import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCcw,
  Navigation,
  Pause,
  Play,
  Flag,
  TrendingDown,
  Square,
  ChevronDown,
  ChevronUp,
  Download,
  Trash2,
  Ghost,
  Wind,
  ShieldAlert
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { glide } from '../../services/superfluidSpectrum';
import {
  Baseline,
  EngineState,
  EpisodeMetrics,
  HysteresisEpisode,
  HysteresisPhase,
  MAX_EPISODES,
  TrajPoint,
  createEngineState,
  currentEpisodePoints,
  downloadText,
  endEpisode,
  episodesToCsv,
  liveEpisodeMetrics,
  manualStartLoad,
  manualStartRecovery,
  pushSample
} from '../../services/hysteresisEngine';
import {
  HYSTERESIS_CALIBRATE_MS,
  PhaseSplinePoint,
  PhaseViewportBounds,
  HistoryFingerprint,
  buildCentripetalPhaseSpline,
  canPersistHardware,
  computePhaseViewportBounds,
  detectHistoryTransition,
  evaluateHysteresisQuality,
  findNearestPhasePoint,
  mergeEpisodeLists,
  persistHardwareEpisodes,
  persistHardwareGhostId,
  readHardwareEpisodes,
  readHardwareGhostId,
  resolveHysteresisProvenance,
  sampleSplineArrows,
  smoothPhaseTrajectory,
  splitEpisodeSplines
} from '../../services/hysteresisDsp';
import { hysteresisHarmonicAudio } from '../../services/hysteresisAudio';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import type { BreathPhase, CimvaCsdMetrics, DiagnosticsMetrics } from '../../types';
import { HrCorrectionToggleStrip } from './research/ResearchTelemetryStrips';

interface HysteresisPoint {
  hr: number;
  hrv: number;
}

interface HysteresisModuleProps {
  id: string;
  index: number;
  history: HysteresisPoint[];
  area: number;
  elasticity: number;
  cimvaCsd?: CimvaCsdMetrics;
  diagnostics?: DiagnosticsMetrics;
  /** Optional Gold Standard telemetry & hardware status props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  chestRespBpm?: number;
  /** Linked single central Breath Pacer state & controls (never spawns a duplicate internal pacer). */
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

interface FrozenView {
  traj: TrajPoint[];
  episodePts: TrajPoint[];
  peakAt: number | null;
  baseline: Baseline | null;
  phase: HysteresisPhase;
  metrics: EpisodeMetrics | null;
}

const TRAIL_MS = 3 * 60 * 1000;
const RECENT_EPISODE_SHOW_MS = 2 * 60 * 1000;
const FRESHNESS_TICK_MS = 1000;
const RECOVERY_PACE_BPM = 6.0;
const RECOVERY_INHALE_FRAC = 0.38; // 38% inhale / 62% extended exhale for vagal reactivation

const PALETTE = {
  dark: {
    load: [251, 191, 36] as const,
    recovery: [45, 212, 191] as const,
    ghost: [167, 139, 250] as const,
    peak: '#f59e0b',
    liveDot: '#2dd4bf',
    liveStroke: '#ffffff',
    grid: 'rgba(148, 163, 184, 0.12)',
    axisText: '#94a3b8',
    trailStroke: 'rgba(148, 163, 184, 0.30)',
    baseFill: 'rgba(148, 163, 184, 0.08)',
    baseStroke: 'rgba(148, 163, 184, 0.45)',
    loopFillTop: 'rgba(251, 191, 36, 0.08)',
    loopFillBot: 'rgba(45, 212, 191, 0.10)',
    tooltipBg: 'rgba(15, 23, 42, 0.92)',
    tooltipBorder: 'rgba(148, 163, 184, 0.35)',
    tooltipText: '#f1f5f9',
    emptyText: '#94a3b8'
  },
  light: {
    load: [217, 119, 6] as const,
    recovery: [13, 148, 136] as const,
    ghost: [124, 58, 237] as const,
    peak: '#b45309',
    liveDot: '#0d9488',
    liveStroke: '#0f172a',
    grid: 'rgba(15, 23, 42, 0.09)',
    axisText: '#475569',
    trailStroke: 'rgba(71, 85, 105, 0.28)',
    baseFill: 'rgba(71, 85, 105, 0.07)',
    baseStroke: 'rgba(71, 85, 105, 0.42)',
    loopFillTop: 'rgba(217, 119, 6, 0.08)',
    loopFillBot: 'rgba(13, 148, 136, 0.10)',
    tooltipBg: 'rgba(255, 255, 255, 0.96)',
    tooltipBorder: 'rgba(100, 116, 139, 0.4)',
    tooltipText: '#0f172a',
    emptyText: '#475569'
  }
};

const rgba = (c: readonly [number, number, number], a: number) =>
  `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(2)})`;

const elasticityState = (e: number | null, lens: 'INTUITIVE' | 'CLASSICAL') =>
  e == null
    ? {
        label: lens === 'INTUITIVE' ? 'Resting steady' : 'Steady state',
        color: '#94a3b8'
      }
    : e >= 0.75
      ? {
          label: lens === 'INTUITIVE' ? 'Quick bounce-back' : 'Elastic rebound',
          color: '#2dd4bf'
        }
      : e >= 0.45
        ? {
            label: lens === 'INTUITIVE' ? 'Slowly settling' : 'Moderate lag',
            color: '#fbbf24'
          }
        : {
            label: lens === 'INTUITIVE' ? 'Still catching up' : 'Slow recovery',
            color: '#fb7185'
          };

const fmt = (v: number | null | undefined, d = 0) =>
  v == null || !Number.isFinite(v) ? '--' : v.toFixed(d);

const timeLabel = (t: number) =>
  new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

const traceSplinePoints = (
  ctx: CanvasRenderingContext2D,
  pts: readonly PhaseSplinePoint[],
  mapX: (hr: number) => number,
  mapY: (hrv: number) => number
) => {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(mapX(pts[0].hr), mapY(pts[0].hrv));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(mapX(pts[i].hr), mapY(pts[i].hrv));
  }
};

export const HysteresisModule: React.FC<HysteresisModuleProps> = ({
  history,
  area: _engineArea,
  elasticity: _engineElasticity,
  cimvaCsd,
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
  ...wrapperProps
}) => {
  const { id, isMinimized, isPowered, isDarkMode = true } = wrapperProps;
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';

  // Unified central Breath Pacer linkage (never spawns a duplicate internal pacer)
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

  // Core trajectory engine & UI state
  const engineRef = useRef<EngineState>(createEngineState());
  const [ver, setVer] = useState(0);
  const [clockTick, setClockTick] = useState(0);

  // Separate persisted real-hardware episodes from in-memory session/demo episodes
  const [hardwareEpisodes, setHardwareEpisodes] = useState<HysteresisEpisode[]>(() =>
    readHardwareEpisodes()
  );
  const [sessionEpisodes, setSessionEpisodes] = useState<HysteresisEpisode[]>([]);
  const [ghostId, setGhostId] = useState<string | null>(() => readHardwareGhostId());
  const [showArrows, setShowArrows] = useState(true);
  const [frozen, setFrozen] = useState<FrozenView | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [audioActive, setAudioActive] = useState<boolean>(() => hysteresisHarmonicAudio.isActive());
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(null);

  const noticeTimerRef = useRef<number | null>(null);
  const lastHistoryRef = useRef<HysteresisPoint[] | null>(null);
  const prevFingerprintRef = useRef<HistoryFingerprint | null>(null);
  const lastSampleAtRef = useRef<number>(0);

  // 60 fps canvas animation state refs (cleared on empty-buffer reset)
  const viewportRef = useRef<PhaseViewportBounds | null>(null);
  const livePosRef = useRef<{ hr: number; hrv: number } | null>(null);
  const hoverPointerRef = useRef<{ x: number; y: number } | null>(null);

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

  // Sync audioActive state with AudioArbiter preemptions & master mute (zero UI desync)
  useEffect(() => {
    return hysteresisHarmonicAudio.subscribe(setAudioActive);
  }, []);

  // Stop native audio immediately when minimized/hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      hysteresisHarmonicAudio.stop();
    } else if (isHidden) {
      hysteresisHarmonicAudio.onUnmount();
    }
    return () => {
      hysteresisHarmonicAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  // 1 Hz freshness & calibration-progress ticker (strictly paused when hidden, off, or frozen)
  useEffect(() => {
    if (isHidden || !isPowered || Boolean(frozen)) return;
    const timer = window.setInterval(() => {
      setClockTick(t => t + 1);
    }, FRESHNESS_TICK_MS);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, frozen]);

  const hardwarePersistAllowed = canPersistHardware(isConnected, isSimulating);

  const recordCompletedEpisode = useCallback(
    (ep: HysteresisEpisode, sqiBlocked: boolean) => {
      if (canPersistHardware(isConnected, isSimulating) && !sqiBlocked) {
        setHardwareEpisodes(prev => {
          const next = [ep, ...prev.filter(e => e.id !== ep.id)].slice(0, MAX_EPISODES);
          persistHardwareEpisodes(next, {
            isConnected,
            isSimulating,
            sqiGated: sqiBlocked
          });
          return next;
        });
      } else {
        setSessionEpisodes(prev =>
          [ep, ...prev.filter(e => e.id !== ep.id)].slice(0, MAX_EPISODES)
        );
        if (sqiBlocked) {
          flashNotice(
            isIntuitive
              ? 'Kept in this session only while signal noise is high.'
              : 'Episode held in session memory only while SQI gate is active.',
            'amber'
          );
        } else {
          flashNotice(
            isIntuitive
              ? 'Demo bounce-back kept for this session only (saved sensor history protected).'
              : 'Session-only episode recorded (hardware ledger writes require connected sensor).',
            'cyan'
          );
        }
      }
    },
    [isConnected, isSimulating, isIntuitive, flashNotice]
  );

  // Feed one sample per worker update; explicitly reset all engine & canvas caches on empty/reset buffer
  useEffect(() => {
    const { transition, fingerprint } = detectHistoryTransition(
      prevFingerprintRef.current,
      history,
      lastHistoryRef.current === history
    );

    if (transition === 'EMPTY') {
      const hadData =
        engineRef.current.traj.length > 0 ||
        prevFingerprintRef.current !== null ||
        viewportRef.current !== null ||
        livePosRef.current !== null;
      engineRef.current = createEngineState();
      prevFingerprintRef.current = null;
      lastHistoryRef.current = null;
      lastSampleAtRef.current = 0;
      viewportRef.current = null;
      livePosRef.current = null;
      hoverPointerRef.current = null;
      if (hadData) {
        setFrozen(null);
        setVer(v => v + 1);
      }
      return;
    }

    if (!isPowered) return;
    if (transition === 'UNCHANGED') return;

    if (transition === 'RESET') {
      engineRef.current = createEngineState();
      viewportRef.current = null;
      livePosRef.current = null;
      hoverPointerRef.current = null;
      setFrozen(null);
    }

    lastHistoryRef.current = history;
    prevFingerprintRef.current = fingerprint;

    const nowMs = Date.now();
    lastSampleAtRef.current = nowMs;

    const eng = engineRef.current;
    const sqiCheck = evaluateHysteresisQuality({
      hasSignal: true,
      phase: eng.phase,
      restSampleCount: eng.restPool.length,
      calibrateElapsedMs: nowMs - eng.phaseSince,
      diagnostics,
      externalEpochRejected: epochRejected,
      externalArtifactRate: artifactRate,
      isConnected,
      isSimulating,
      isFrozen: Boolean(frozen),
      lastSampleAtMs: nowMs,
      nowMs
    });

    if (sqiCheck.sqiGated) {
      // Do not feed artifact-corrupted samples into baseline or episode detection
      setVer(v => v + 1);
      return;
    }

    const last = history[history.length - 1];
    const done = pushSample(eng, last.hr, last.hrv, nowMs);
    if (done) {
      recordCompletedEpisode(done, false);
    }
    setVer(v => v + 1);
  }, [
    history,
    isPowered,
    diagnostics,
    epochRejected,
    artifactRate,
    isConnected,
    isSimulating,
    frozen,
    recordCompletedEpisode
  ]);

  const eng = engineRef.current;
  const now = Date.now();
  const hasSignal = eng.traj.length > 0 || (Array.isArray(history) && history.length > 0);

  const quality = useMemo(
    () =>
      evaluateHysteresisQuality({
        hasSignal,
        phase: eng.phase,
        restSampleCount: eng.restPool.length,
        calibrateElapsedMs: eng.traj.length > 0 ? Math.max(0, now - eng.phaseSince) : 0,
        diagnostics,
        externalEpochRejected: epochRejected,
        externalArtifactRate: artifactRate,
        isConnected,
        isSimulating,
        isFrozen: Boolean(frozen),
        lastSampleAtMs: lastSampleAtRef.current,
        nowMs: now
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      hasSignal,
      ver,
      clockTick,
      diagnostics,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      frozen
    ]
  );

  const episodes = useMemo(
    () => mergeEpisodeLists(hardwareEpisodes, sessionEpisodes, MAX_EPISODES),
    [hardwareEpisodes, sessionEpisodes]
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const liveMetrics = useMemo(() => liveEpisodeMetrics(eng, now), [ver, clockTick]);
  const lastEpisode = episodes[0] ?? null;
  const recentEpisode =
    lastEpisode && now - lastEpisode.endedAt < RECENT_EPISODE_SHOW_MS && eng.episodeStart == null
      ? lastEpisode
      : null;
  const ghostEpisode = episodes.find(e => e.id === ghostId) ?? null;

  const view: FrozenView = frozen ?? {
    traj: eng.traj,
    episodePts:
      eng.episodeStart != null
        ? currentEpisodePoints(eng)
        : recentEpisode
          ? recentEpisode.points
          : [],
    peakAt:
      eng.episodeStart != null
        ? eng.peakAt
        : recentEpisode
          ? recentEpisode.peakAt
          : null,
    baseline: eng.baseline,
    phase: eng.phase,
    metrics: liveMetrics ?? recentEpisode?.metrics ?? null
  };

  const shownMetrics = view.metrics ?? lastEpisode?.metrics ?? null;
  const hasEpisodeNow = view.metrics != null;
  const elast = elasticityState(hasEpisodeNow ? view.metrics!.elasticity : null, lens);

  // Sync live biophysical telemetry into opt-in native audio engine
  useEffect(() => {
    if (!audioActive || isHidden || !isPowered) return;
    hysteresisHarmonicAudio.update({
      phase: view.phase,
      elasticity: view.metrics?.elasticity ?? null,
      hrvRecovery: view.metrics?.hrvRecovery ?? null,
      riseBpm: view.metrics?.rise ?? 0,
      sqiGated: quality.sqiGated
    });
  }, [
    audioActive,
    isHidden,
    isPowered,
    view.phase,
    view.metrics?.elasticity,
    view.metrics?.hrvRecovery,
    view.metrics?.rise,
    quality.sqiGated
  ]);

  // --- Precomputed Per-Beat Spline & Viewport Cache (OUTSIDE 60 fps draw loop) ---
  const splineCache = useMemo(() => {
    const tCutoff = (frozen ? view.traj[view.traj.length - 1]?.t ?? now : now) - TRAIL_MS;
    const trailRaw = view.traj.filter(p => p.t >= tCutoff);
    const epRaw = view.episodePts;
    const ghostRaw = ghostEpisode ? ghostEpisode.points : [];

    const trailSpline =
      trailRaw.length >= 2
        ? buildCentripetalPhaseSpline(smoothPhaseTrajectory(trailRaw, 0.75), 5)
        : [];
    const episodeSplines = splitEpisodeSplines(epRaw, view.peakAt, 6);
    const ghostSpline =
      ghostRaw.length >= 3
        ? buildCentripetalPhaseSpline(smoothPhaseTrajectory(ghostRaw, 0.85), 5)
        : [];
    const targetBounds = computePhaseViewportBounds(trailRaw, epRaw, ghostRaw, view.baseline);
    const livePt = view.traj[view.traj.length - 1] ?? null;

    return {
      trailCount: trailRaw.length,
      epCount: epRaw.length,
      trailSpline,
      episodeSplines,
      ghostSpline,
      targetBounds,
      livePt
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, frozen, ghostEpisode]);

  const drawRef = useRef({
    view,
    splineCache,
    showArrows,
    isDarkMode,
    lens,
    quality,
    isFrozen: Boolean(frozen),
    isSimulating
  });
  drawRef.current = {
    view,
    splineCache,
    showArrows,
    isDarkMode,
    lens,
    quality,
    isFrozen: Boolean(frozen),
    isSimulating
  };

  // --- 60 fps Smooth Phase-Loop Canvas Renderer (Zero per-frame spline allocations) ---
  const handleDraw = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const {
      view: v,
      splineCache: sc,
      showArrows: arrows,
      isDarkMode: dark,
      lens: activeLens,
      quality: q,
      isFrozen,
      isSimulating: sim
    } = drawRef.current;

    const pal = dark ? PALETTE.dark : PALETTE.light;
    const plain = activeLens === 'INTUITIVE';

    ctx.clearRect(0, 0, width, height);

    const padL = 44;
    const padR = 14;
    const padT = 24;
    const padB = 32;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);

    // Grid frame
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    for (let i = 1; i < 4; i++) {
      const gx = padL + (plotW * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
    }
    for (let j = 1; j < 3; j++) {
      const gy = padT + (plotH * j) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    // Empty / initial waiting state
    if (sc.trailCount < 3 && sc.epCount < 3 && sc.ghostSpline.length < 3) {
      ctx.fillStyle = pal.emptyText;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      const emptyMsg = !q.hasSignal
        ? plain
          ? 'Waiting for heartbeat stream...'
          : 'Waiting for HR x RMSSD telemetry...'
        : plain
          ? `Learning your calm zone (${q.warmupPct}%) — sit still for ~${q.warmupRemainingSec}s`
          : `Calibrating resting HR x RMSSD baseline (${q.warmupPct}%) · ~${q.warmupRemainingSec}s`;
      ctx.fillText(emptyMsg, padL + plotW / 2, padT + plotH / 2, Math.max(40, plotW - 16));
      ctx.textAlign = 'left';
      return;
    }

    // Smooth 60 fps viewport breathing via superfluid glide (expands fast, relaxes gently)
    const tb = sc.targetBounds;
    if (!viewportRef.current || isFrozen) {
      viewportRef.current = { ...tb };
    } else {
      const cur = viewportRef.current;
      const rMinHr = tb.minHr < cur.minHr ? 6.0 : 1.6;
      const rMaxHr = tb.maxHr > cur.maxHr ? 6.0 : 1.6;
      const rMinHrv = tb.minHrv < cur.minHrv ? 6.0 : 1.6;
      const rMaxHrv = tb.maxHrv > cur.maxHrv ? 6.0 : 1.6;
      cur.minHr = glide(cur.minHr, tb.minHr, rMinHr, dt);
      cur.maxHr = glide(cur.maxHr, tb.maxHr, rMaxHr, dt);
      cur.minHrv = glide(cur.minHrv, tb.minHrv, rMinHrv, dt);
      cur.maxHrv = glide(cur.maxHrv, tb.maxHrv, rMaxHrv, dt);
      cur.spanHr = Math.max(15, cur.maxHr - cur.minHr);
      cur.spanHrv = Math.max(20, cur.maxHrv - cur.minHrv);
    }

    const vb = viewportRef.current;
    const mapX = (hr: number) => padL + ((hr - vb.minHr) / vb.spanHr) * plotW;
    const mapY = (hrv: number) => padT + plotH - ((hrv - vb.minHrv) / vb.spanHrv) * plotH;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    // Resting baseline ellipse (±2σ)
    const base = v.baseline;
    if (base) {
      const bx = mapX(base.hr);
      const by = mapY(base.hrv);
      const rx = (Math.max(2, 2 * base.hrSd) / vb.spanHr) * plotW;
      const ry = (Math.max(4, 2 * base.hrvSd) / vb.spanHrv) * plotH;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = pal.baseFill;
      ctx.fill();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = pal.baseStroke;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();

      const labelY = Math.max(padT + 11, Math.min(padT + plotH - 6, by - ry - 4));
      const labelX = Math.max(padL + 34, Math.min(padL + plotW - 34, bx));
      ctx.fillStyle = pal.axisText;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        plain ? 'your calm zone' : 'rest ±2σ',
        labelX,
        labelY
      );
      ctx.textAlign = 'left';
    }

    // Ghost reference episode (violet dashed smooth spline)
    if (sc.ghostSpline.length >= 3) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = rgba(pal.ghost, 0.65);
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      traceSplinePoints(ctx, sc.ghostSpline, mapX, mapY);
      ctx.stroke();
      ctx.restore();
    }

    // 3-minute context trail (smooth centripetal spline)
    if (sc.trailSpline.length >= 2) {
      ctx.save();
      ctx.strokeStyle = pal.trailStroke;
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      traceSplinePoints(ctx, sc.trailSpline, mapX, mapY);
      ctx.stroke();
      ctx.restore();
    }

    // Active / recent episode loop: translucent work-area fill + smooth load & recovery splines
    const { fullSpline, loadSpline, recoverySpline, peakPoint } = sc.episodeSplines;
    if (fullSpline.length >= 3) {
      // Shaded dissipation area inside the closed spline
      ctx.save();
      traceSplinePoints(ctx, fullSpline, mapX, mapY);
      ctx.closePath();
      const grad = ctx.createLinearGradient(padL, padT, padL + plotW, padT + plotH);
      grad.addColorStop(0, pal.loopFillTop);
      grad.addColorStop(1, pal.loopFillBot);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();

      const drawBranch = (
        pts: readonly PhaseSplinePoint[],
        colorRgb: readonly [number, number, number]
      ) => {
        if (pts.length < 2) return;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Soft outer luminance halo
        ctx.strokeStyle = rgba(colorRgb, dark ? 0.22 : 0.16);
        ctx.lineWidth = 5.5;
        traceSplinePoints(ctx, pts, mapX, mapY);
        ctx.stroke();

        // Crisp core spline
        ctx.strokeStyle = rgba(colorRgb, 0.94);
        ctx.lineWidth = 2.1;
        traceSplinePoints(ctx, pts, mapX, mapY);
        ctx.stroke();

        // Evenly-spaced directional chevrons
        if (arrows) {
          const chevrons = sampleSplineArrows(pts, mapX, mapY, 54);
          ctx.strokeStyle = rgba(colorRgb, 0.95);
          ctx.lineWidth = 1.6;
          const head = 5.5;
          for (let i = 0; i < chevrons.length; i++) {
            const c = chevrons[i];
            ctx.beginPath();
            ctx.moveTo(
              c.x - head * Math.cos(c.angle - Math.PI / 5.5),
              c.y - head * Math.sin(c.angle - Math.PI / 5.5)
            );
            ctx.lineTo(c.x, c.y);
            ctx.lineTo(
              c.x - head * Math.cos(c.angle + Math.PI / 5.5),
              c.y - head * Math.sin(c.angle + Math.PI / 5.5)
            );
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      drawBranch(loadSpline, pal.load);
      drawBranch(recoverySpline, pal.recovery);

      // Episode start anchor ring
      const startPt = fullSpline[0];
      ctx.beginPath();
      ctx.arc(mapX(startPt.hr), mapY(startPt.hrv), 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = pal.axisText;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Peak turnaround diamond marker when recovery branch exists
      if (peakPoint && recoverySpline.length >= 2) {
        const px = mapX(peakPoint.hr);
        const py = mapY(peakPoint.hrv);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = pal.peak;
        ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
        ctx.strokeStyle = pal.liveStroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(-3.2, -3.2, 6.4, 6.4);
        ctx.restore();
      }
    }

    // 60 fps smooth gliding live cursor
    if (sc.livePt) {
      if (!livePosRef.current || isFrozen) {
        livePosRef.current = { hr: sc.livePt.hr, hrv: sc.livePt.hrv };
      } else {
        livePosRef.current.hr = glide(livePosRef.current.hr, sc.livePt.hr, 9.5, dt);
        livePosRef.current.hrv = glide(livePosRef.current.hrv, sc.livePt.hrv, 9.5, dt);
      }

      const lx = mapX(livePosRef.current.hr);
      const ly = mapY(livePosRef.current.hrv);
      const dotColor =
        v.phase === 'LOAD'
          ? rgba(pal.load, 1)
          : q.sqiGated
            ? '#f59e0b'
            : pal.liveDot;

      // Subtle living ring when stream is active and clean
      if (!isFrozen && !q.isStale && !q.sqiGated) {
        const breath = 0.5 + 0.5 * Math.sin(elapsed * 2.6);
        ctx.beginPath();
        ctx.arc(lx, ly, 7 + breath * 3.5, 0, Math.PI * 2);
        ctx.fillStyle =
          v.phase === 'LOAD'
            ? rgba(pal.load, 0.14 + 0.08 * breath)
            : rgba(pal.recovery, 0.14 + 0.08 * breath);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.strokeStyle = pal.liveStroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Interactive hover crosshair & clamped telemetry tooltip
    const ptr = hoverPointerRef.current;
    if (ptr && ptr.x >= padL && ptr.x <= padL + plotW && ptr.y >= padT && ptr.y <= padT + plotH) {
      const searchPts = fullSpline.length >= 2 ? fullSpline : sc.trailSpline;
      const peakT = v.peakAt ?? Infinity;
      const hit = findNearestPhasePoint(
        searchPts,
        ptr.x,
        ptr.y,
        mapX,
        mapY,
        p => (fullSpline.length >= 2 ? (p.t <= peakT ? 'LOAD' : 'RECOVERY') : 'TRAIL'),
        24
      );
      if (hit) {
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = pal.axisText;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(hit.px, padT);
        ctx.lineTo(hit.px, padT + plotH);
        ctx.moveTo(padL, hit.py);
        ctx.lineTo(padL + plotW, hit.py);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(hit.px, hit.py, 4, 0, Math.PI * 2);
        ctx.fillStyle =
          hit.branch === 'LOAD'
            ? rgba(pal.load, 1)
            : hit.branch === 'RECOVERY'
              ? rgba(pal.recovery, 1)
              : pal.axisText;
        ctx.fill();
        ctx.strokeStyle = pal.liveStroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        const branchLabel =
          hit.branch === 'LOAD'
            ? plain
              ? 'Effort'
              : 'Load'
            : hit.branch === 'RECOVERY'
              ? plain
                ? 'Bounce-back'
                : 'Recovery'
              : plain
                ? 'Trail'
                : 'Context';
        const tipText = `${hit.point.hr.toFixed(0)} bpm · ${hit.point.hrv.toFixed(0)} ms · ${branchLabel}`;
        ctx.font = '10px monospace';
        const tw = ctx.measureText(tipText).width + 12;
        const th = 20;
        const tx = Math.max(padL + 4, Math.min(padL + plotW - tw - 4, hit.px + 10));
        const ty = Math.max(padT + 4, Math.min(padT + plotH - th - 4, hit.py - th - 8));

        ctx.fillStyle = pal.tooltipBg;
        ctx.strokeStyle = pal.tooltipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(tx, ty, tw, th, 4);
        } else {
          ctx.rect(tx, ty, tw, th);
        }
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = pal.tooltipText;
        ctx.textAlign = 'left';
        ctx.fillText(tipText, tx + 6, ty + 13);
        ctx.restore();
      }
    }

    ctx.restore(); // end plot clip

    // Axes tick values & labels
    ctx.fillStyle = pal.axisText;
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(vb.minHr)}`, padL, padT + plotH + 12);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(vb.maxHr)}`, padL + plotW, padT + plotH + 12);
    ctx.textAlign = 'center';
    ctx.fillText(
      plain ? 'heart speed ->' : 'HR (bpm) ->',
      padL + plotW / 2,
      padT + plotH + 25
    );
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(vb.maxHrv)}`, padL - 6, padT + 9);
    ctx.fillText(`${Math.round(vb.minHrv)}`, padL - 6, padT + plotH);

    ctx.save();
    ctx.translate(12, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText(
      plain ? 'calm signal ^' : 'RMSSD (ms) ^',
      0,
      0
    );
    ctx.restore();

    // Dynamic zero-overlap top legend using measured text widths
    ctx.textAlign = 'left';
    ctx.font = '10px monospace';
    const legendItems: { label: string; color: string }[] = [
      { label: plain ? '● effort' : '● load', color: rgba(pal.load, 1) },
      {
        label: plain ? '● bounce-back' : '● recovery',
        color: rgba(pal.recovery, 1)
      }
    ];
    if (sc.ghostSpline.length >= 3) {
      legendItems.push({
        label: plain ? '┄ earlier' : '┄ ghost',
        color: rgba(pal.ghost, 1)
      });
    }

    let lxCursor = padL + 2;
    for (const item of legendItems) {
      const w = ctx.measureText(item.label).width;
      if (lxCursor + w > padL + plotW) break;
      ctx.fillStyle = item.color;
      ctx.fillText(item.label, lxCursor, padT - 8);
      lxCursor += w + 12;
    }

    // Right-aligned state badge (only drawn when it fits cleanly without overlapping legend)
    const statusTag = isFrozen
      ? plain
        ? 'PAUSED'
        : 'FROZEN'
      : q.sqiGated
        ? 'SQI GATE'
        : q.isStale
          ? 'STALE'
          : sim
            ? 'DEMO'
            : null;
    if (statusTag) {
      const sw = ctx.measureText(statusTag).width;
      if (lxCursor + sw + 8 < padL + plotW) {
        ctx.textAlign = 'right';
        ctx.fillStyle = isFrozen
          ? '#38bdf8'
          : q.sqiGated || q.isStale
            ? '#f59e0b'
            : pal.axisText;
        ctx.fillText(statusTag, padL + plotW, padT - 8);
        ctx.textAlign = 'left';
      }
    }
  }, []);

  // --- Pointer Hover Handlers for Canvas ---
  const handleCanvasPointerMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    hoverPointerRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  const handleCanvasPointerLeave = useCallback(() => {
    hoverPointerRef.current = null;
  }, []);

  // --- Actions ---
  const phase = eng.phase;
  const onPhaseAction = () => {
    const e = engineRef.current;
    if (e.phase === 'LOAD') {
      manualStartRecovery(e);
    } else if (e.phase === 'RECOVERY') {
      const done = endEpisode(e);
      if (done) recordCompletedEpisode(done, quality.sqiGated);
    } else {
      manualStartLoad(e);
    }
    setVer(v => v + 1);
  };

  const phaseBtn =
    phase === 'LOAD'
      ? {
          label: isIntuitive ? 'Start Cool-down' : 'Start Recovery',
          icon: <TrendingDown className="w-3.5 h-3.5" />,
          accent: 'emerald' as const
        }
      : phase === 'RECOVERY'
        ? {
            label: isIntuitive ? 'Done' : 'End Episode',
            icon: <Square className="w-3.5 h-3.5" />,
            accent: 'cyan' as const
          }
        : {
            label: isIntuitive ? 'Start Effort' : 'Start Load',
            icon: <Flag className="w-3.5 h-3.5" />,
            accent: 'amber' as const
          };

  const toggleFreeze = () => {
    setFrozen(prev =>
      prev
        ? null
        : {
            traj: eng.traj.slice(),
            episodePts: view.episodePts.slice(),
            peakAt: view.peakAt,
            baseline: eng.baseline ? { ...eng.baseline } : null,
            phase: eng.phase,
            metrics: view.metrics
          }
    );
  };

  const toggleGhost = (epId: string) => {
    const next = ghostId === epId ? null : epId;
    setGhostId(next);
    if (hardwarePersistAllowed) {
      persistHardwareGhostId(next, { isConnected, isSimulating });
    }
  };

  const deleteEpisode = (epId: string, persisted: boolean) => {
    if (!persisted) {
      setSessionEpisodes(prev => prev.filter(e => e.id !== epId));
      if (ghostId === epId) setGhostId(null);
      return;
    }
    if (!hardwarePersistAllowed) {
      flashNotice(
        isIntuitive
          ? 'Connect your heart sensor to edit saved real-sensor bounce-backs.'
          : 'Hardware ledger is read-only while disconnected or simulating.',
        'amber'
      );
      return;
    }
    setHardwareEpisodes(prev => {
      const next = prev.filter(e => e.id !== epId);
      persistHardwareEpisodes(next, { isConnected, isSimulating, sqiGated: false });
      return next;
    });
    if (ghostId === epId) {
      setGhostId(null);
      persistHardwareGhostId(null, { isConnected, isSimulating });
    }
  };

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 5000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const onClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setSessionEpisodes([]);
    if (hardwarePersistAllowed) {
      setHardwareEpisodes([]);
      persistHardwareEpisodes([], { isConnected, isSimulating, sqiGated: false });
      setGhostId(null);
      persistHardwareGhostId(null, { isConnected, isSimulating });
    } else {
      if (ghostId && sessionEpisodes.some(e => e.id === ghostId)) {
        setGhostId(null);
      }
      if (hardwareEpisodes.length > 0) {
        flashNotice(
          isIntuitive
            ? 'Cleared demo episodes; saved sensor history stays protected.'
            : 'Cleared session episodes; persisted hardware ledger left untouched.',
          'cyan'
        );
      }
    }
    setConfirmClear(false);
  };

  // Single Unified Breath Pacer Linkage (6.0 breaths/min, 38/62 extended exhale for recovery)
  const canControlPacer = Boolean(
    onSetPacerRate ||
      onStopPacer ||
      onOpenBreathPacer ||
      bridgeSnap?.onSetRateBpm ||
      bridgeSnap?.onToggleRun
  );

  const handleToggleRecoveryPacer = () => {
    if (linkedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else if (bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
      else if (onOpenBreathPacer) onOpenBreathPacer();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RECOVERY_PACE_BPM, true, RECOVERY_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RECOVERY_PACE_BPM, true, RECOVERY_INHALE_FRAC);
    } else if (bridgeSnap?.onToggleRun) {
      bridgeSnap.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };

  const handleToggleAudio = () => {
    if (audioActive) {
      hysteresisHarmonicAudio.stop();
      return;
    }
    const ok = hysteresisHarmonicAudio.start();
    if (!ok) {
      flashNotice(
        isIntuitive
          ? 'App sound is muted — unmute global audio to hear bounce-back sound.'
          : 'Master audio muted — unmute global app audio to enable Hysteresis Audio.',
        'amber'
      );
    }
  };

  const stamp = new Date().toISOString().slice(0, 10);
  const exportCsv = () =>
    downloadText(`hysteresis-episodes-${stamp}.csv`, episodesToCsv(episodes), 'text/csv');
  const exportJson = () =>
    downloadText(
      `hysteresis-episodes-${stamp}.json`,
      JSON.stringify(episodes, null, 2),
      'application/json'
    );

  // --- Provenance Resolution (Simulated / disconnected NEVER labeled MEASURED) ---
  const directProvenance = resolveHysteresisProvenance('DIRECT', isConnected, isSimulating);
  const modelProvenance = resolveHysteresisProvenance('MODEL', isConnected, isSimulating);
  const exploratoryProvenance = resolveHysteresisProvenance(
    'EXPLORATORY',
    isConnected,
    isSimulating
  );

  // --- Dual-Lens Copy ---
  const phaseText: Record<HysteresisPhase, string> = isIntuitive
    ? {
        CALIBRATING: 'Learning your calm',
        REST: 'Resting',
        LOAD: 'Effort',
        RECOVERY: 'Bouncing back'
      }
    : {
        CALIBRATING: 'Calibrating baseline',
        REST: 'Rest',
        LOAD: 'Load',
        RECOVERY: 'Recovery'
      };

  const subtitle = !quality.hasSignal
    ? isIntuitive
      ? 'Waiting for heartbeats'
      : 'No telemetry stream'
    : `${phaseText[view.phase]} · ${
        hasEpisodeNow
          ? elast.label
          : view.phase === 'CALIBRATING'
            ? isIntuitive
              ? `${quality.warmupPct}% ready`
              : `${quality.warmupPct}% baseline`
            : isIntuitive
              ? 'no effort yet'
              : 'no load episode'
      }${frozen ? (isIntuitive ? ' · Paused' : ' · Frozen') : ''}${
        quality.sqiGated ? ' · SQI Gated' : ''
      }`;

  const m = view.metrics;
  const coachingCue = (() => {
    if (!quality.hasSignal) {
      return isIntuitive
        ? 'Connect your heart strap or start Demo mode to watch your heart bounce back after effort.'
        : 'Waiting for incoming HR and RMSSD samples to begin resting baseline calibration.';
    }
    if (quality.sqiGated) {
      return isIntuitive
        ? 'Signal is noisy right now — adjust your strap and stay still briefly while we pause tracking.'
        : 'Signal quality gate active (>20% beat artifacts or rejected epoch) — baseline updates and episode recording paused until clean NN returns.';
    }
    if (view.phase === 'CALIBRATING') {
      return isIntuitive
        ? `Sit comfortably for about ${quality.warmupRemainingSec} more seconds so the loop learns your calm zone.`
        : `Sampling resting HR and RMSSD (~${quality.warmupRemainingSec}s left) to lock the ±2σ baseline before episode detection starts.`;
    }
    if (view.phase === 'REST' && !m) {
      return isIntuitive
        ? 'You are at rest. Do a short effort (stairs, squats, brisk walk) or tap Start Effort, then rest to see how cleanly you bounce back.'
        : `Steady state near ${fmt(eng.baseline?.hr)} bpm / ${fmt(eng.baseline?.hrv)} ms. A sustained rise of +10 bpm opens a load episode automatically, or tap Start Load.`;
    }
    if (view.phase === 'LOAD') {
      return isIntuitive
        ? 'Effort in progress. When you stop, the line will curve back toward your calm zone.'
        : `Load branch: HR +${fmt(m?.rise)} bpm above baseline, RMSSD nadir ${fmt(m?.nadirHrv)} ms. Recovery is detected once HR falls 3 bpm below peak for 5 s.`;
    }
    if (m && m.elasticity !== null && m.elasticity >= 0.75) {
      return isIntuitive
        ? 'Nice clean bounce-back. Your heart is settling quickly and your calm signal is returning.'
        : `Elastic recovery: HRR60 ${fmt(m.hrr60)} bpm, RMSSD ${m.hrvRecovery != null ? `${fmt(m.hrvRecovery * 100)}%` : '--'} regained. Narrow loop (lag ${fmt(m.lagIndex)}).`;
    }
    if (m && m.elasticity !== null && m.elasticity >= 0.45) {
      return isIntuitive
        ? 'Recovering. Long, slow exhales through the nose help your calm signal catch up.'
        : `Vagal reactivation is lagging HR (RMSSD τ ${fmt(m.hrvTau)} s). Extended exhales (~6 breaths/min) can shorten the return arc.`;
    }
    if (m && m.elasticity === null) {
      return isIntuitive
        ? 'Tracking recovery once your calm signal dips and begins bouncing back.'
        : 'Recovery elasticity withheld until RMSSD deficit > 2 ms and recovery branch develops.';
    }
    return isIntuitive
      ? 'Your heart is still catching its breath. Sit or lie down and breathe slowly; it is normal after hard effort.'
      : `Slow recovery: HRR60 ${fmt(m?.hrr60)} bpm, RMSSD ${m?.hrvRecovery != null ? `${fmt(m.hrvRecovery * 100)}%` : '--'} regained. Compare against prior episodes before reading into it; fatigue, heat, and caffeine all widen the loop.`;
  })();

  const L = isIntuitive
    ? {
        hrr: 'Heart Slow-down (60 s)',
        rec: 'Calm Signal Back',
        el: 'Bounce-back Score',
        lag: 'Loop Width',
        tau: 'Calm Return Time',
        rise: 'Effort Size'
      }
    : {
        hrr: 'HRR60',
        rec: 'RMSSD Recovery',
        el: 'Elasticity',
        lag: 'Lag Index',
        tau: 'RMSSD τ63',
        rise: 'HR Rise'
      };

  const metricSrcLabel = hasEpisodeNow
    ? view.phase === 'LOAD' || view.phase === 'RECOVERY'
      ? isIntuitive
        ? 'happening now'
        : 'live episode'
      : 'just finished'
    : lastEpisode
      ? `last · ${timeLabel(lastEpisode.startedAt)}${lastEpisode.persisted ? '' : ' (session)'}`
      : isIntuitive
        ? 'no effort yet'
        : 'no episode yet';

  // Trend sparkline across episodes (oldest -> newest)
  const trend = episodes.slice().reverse();

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const panel = isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-white border-slate-200';
  const btn = `inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
      : 'border-slate-300 text-slate-700 hover:bg-slate-100'
  }`;

  const headerValue = quality.isCalibrating
    ? `${quality.warmupPct}`
    : hasEpisodeNow && m?.elasticity != null
      ? m.elasticity.toFixed(2)
      : '--';

  const headerUnit = quality.isCalibrating ? '% cal' : undefined;

  return (
    <ModuleWrapper
      {...wrapperProps}
      title={{
        intuitive: 'Bounce-Back Loop',
        empirical: 'Autonomic Hysteresis Loop'
      }}
      subtitle={subtitle}
      icon={<RefreshCcw className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label={
            quality.isCalibrating
              ? isIntuitive
                ? 'CAL'
                : 'BASE'
              : isIntuitive
                ? 'BOUNCE'
                : 'ELAST'
          }
          value={headerValue}
          unit={headerUnit}
          accentColor={quality.isCalibrating ? '#38bdf8' : elast.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Bounce-back' : 'Hysteresis'}
      coachingAccentColor={quality.sqiGated ? '#f59e0b' : elast.color}
      haloAccentHex={quality.sqiGated ? '#f59e0b' : elast.color}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => hysteresisHarmonicAudio.stop(),
        onPreempt: () => hysteresisHarmonicAudio.stop(),
        profileLabel: isIntuitive
          ? 'Bounce-Back Harmonic Hum (165 Hz)'
          : 'Hysteresis Recovery Harmonic Drone (165 Hz)',
        tuningSummary: `${phaseText[view.phase]}${
          m?.elasticity != null ? ` · Elast ${m.elasticity.toFixed(2)}` : ''
        }`
      }}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate Notice (shown only when connected hardware strap is noisy) */}
        {quality.sqiGated && isConnected && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 font-medium leading-snug">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isIntuitive
                  ? 'Signal noise detected — adjust your chest strap and stay still briefly. Bounce-back tracking is paused until beats settle.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — baseline calibration and episode persistence paused until clean NN returns.'}
              </span>
            </span>
            <span className="font-mono text-[10px] shrink-0">
              {quality.effectiveArtifactRate > 0
                ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts`
                : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Stale Signal Notice */}
        {quality.isStale && !quality.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            <span>
              {isIntuitive
                ? 'Heartbeat feed paused for more than 8 seconds — waiting for live beats to resume.'
                : 'Telemetry stale (>8 s since last HR/RMSSD sample) — episode persistence paused until stream resumes.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">STALE</span>
          </div>
        )}

        {/* Transient status notice (audio mute or hardware ledger protection) */}
        {statusNotice && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-1.5 text-[11px] ${
              statusNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-400 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-cyan-500/40 bg-cyan-950/25 text-cyan-200'
                  : 'border-cyan-400 bg-cyan-50 text-cyan-900'
            }`}
          >
            {statusNotice.text}
          </div>
        )}

        {/* Layer 2 Tactile Action Strip (including Single Unified Breath Pacer Linkage) */}
        <ModuleActionStrip
          left={
            <>
              <ActionToggleButton
                active={phase === 'LOAD' || phase === 'RECOVERY'}
                onClick={onPhaseAction}
                icon={phaseBtn.icon}
                label={phaseBtn.label}
                accent={phaseBtn.accent}
                isDarkMode={isDarkMode}
                disabled={Boolean(frozen) || eng.traj.length < 3 || quality.sqiGated}
                title={
                  isIntuitive
                    ? 'Tell it when you start and stop an effort (it also notices on its own)'
                    : 'Mark the episode phase manually (auto-detection also runs)'
                }
              />
              {canControlPacer && (
                <ActionToggleButton
                  active={linkedPacerRunning}
                  onClick={handleToggleRecoveryPacer}
                  icon={<Wind className="w-3.5 h-3.5" />}
                  label={
                    linkedPacerRunning
                      ? `${isIntuitive ? 'Pacer' : 'Pacer'}: ${linkedPhaseLabel ?? 'On'}${
                          linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''
                        }`
                      : isIntuitive
                        ? 'Slow Breath Guide'
                        : 'Recovery Pace (6/m)'
                  }
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title={
                    isIntuitive
                      ? 'Starts the shared slow breathing guide (longer exhales help your heart settle faster)'
                      : 'Links to the central Breath Pacer at 6.0 breaths/min (38/62 extended exhale) for vagal recovery'
                  }
                />
              )}
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={showArrows}
                onClick={() => setShowArrows(v => !v)}
                icon={<Navigation className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Arrows' : 'Vectors'}
                accent="emerald"
                isDarkMode={isDarkMode}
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

        {/* Explicit Warmup Progress Strip during 30 s Baseline Calibration */}
        {quality.isCalibrating && !frozen && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${
              isDarkMode
                ? 'border-slate-800/90 bg-slate-900/50'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${heading}`}>
                {isIntuitive
                  ? `Learning your calm zone · ~${quality.warmupRemainingSec}s left`
                  : `Calibrating resting HR x RMSSD baseline · ~${quality.warmupRemainingSec}s remaining`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
                {quality.warmupPct}% · {eng.restPool.length} pts / {Math.round(HYSTERESIS_CALIBRATE_MS / 1000)}s
              </span>
            </div>
            <div
              className={`h-1.5 w-full rounded-full overflow-hidden ${
                isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
              }`}
            >
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, quality.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Primary 60 fps Smooth Phase-Loop Stage */}
        <div
          onMouseMove={handleCanvasPointerMove}
          onMouseLeave={handleCanvasPointerLeave}
          className={`w-full h-64 rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              isIntuitive
                ? 'Smooth loop showing your heart going up with effort and coming back down'
                : '60 fps heart rate versus RMSSD hysteresis loop with resting baseline zone and smooth load and recovery splines'
            }
          />
        </div>

        {/* Context Telemetry Strip */}
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] ${subtle} -mt-1.5`}>
          <span className="leading-snug break-words">
            {isIntuitive ? 'Numbers from' : 'Metrics'}: {metricSrcLabel}
            {eng.baseline && (
              <>
                {' '}
                · {isIntuitive ? 'calm' : 'baseline'}{' '}
                {fmt(eng.baseline.hr)} bpm / {fmt(eng.baseline.hrv)} ms
              </>
            )}
            {chestRespBpm != null && Number.isFinite(chestRespBpm) && chestRespBpm > 0 && (
              <> · {isIntuitive ? 'breath' : 'chest resp'} {chestRespBpm.toFixed(1)}/m</>
            )}
          </span>
          {!hardwarePersistAllowed && (
            <span
              className={`font-mono text-[10px] ${
                isDarkMode ? 'text-amber-400/90' : 'text-amber-700'
              }`}
            >
              {isSimulating
                ? isIntuitive
                  ? 'Demo mode · sensor history protected'
                  : 'SIMULATION · hardware ledger read-only'
                : isIntuitive
                  ? 'Offline · sensor history protected'
                  : 'OFFLINE · hardware ledger read-only'}
            </span>
          )}
        </div>

        {/* 6-Card Provenance-Tagged Telemetry Readout Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={L.el}
            value={fmt(shownMetrics?.elasticity, 2)}
            provenance={modelProvenance}
            sublabel={
              shownMetrics?.elasticity != null
                ? elasticityState(shownMetrics.elasticity, lens).label
                : view.phase === 'LOAD'
                  ? isIntuitive
                    ? 'measured on recovery'
                    : 'withheld during load'
                  : quality.isCalibrating
                    ? isIntuitive
                      ? 'calibrating baseline'
                      : 'warming up baseline'
                    : isIntuitive
                      ? 'do an effort first'
                      : 'needs an episode'
            }
            tooltip={
              isIntuitive
                ? '0 to 1. How well your heart rate came back down and your calm signal came back after effort. Closer to 1 is better.'
                : '0-1. Half from how far HR fell in 60 s vs. how far it rose, half from how much RMSSD has returned to baseline.'
            }
            accentColor={
              shownMetrics?.elasticity != null
                ? elasticityState(shownMetrics.elasticity, lens).color
                : undefined
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.hrr}
            value={fmt(shownMetrics?.hrr60)}
            unit={shownMetrics?.hrr60 != null ? (isIntuitive ? 'beats/min' : 'bpm') : undefined}
            provenance={directProvenance}
            sublabel={
              isIntuitive
                ? `after 30 s: ${fmt(shownMetrics?.hrr30)}`
                : `30 s: ${fmt(shownMetrics?.hrr30)} bpm`
            }
            tooltip={
              isIntuitive
                ? 'How much your heart rate dropped in the minute after you stopped. Bigger is better.'
                : 'Heart-rate recovery: drop from peak HR 60 s after the peak (Cole et al. 1999).'
            }
            accentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.rec}
            value={shownMetrics?.hrvRecovery != null ? fmt(shownMetrics.hrvRecovery * 100) : '--'}
            unit={shownMetrics?.hrvRecovery != null ? '%' : undefined}
            provenance={directProvenance}
            sublabel={
              isIntuitive
                ? `lowest ${fmt(shownMetrics?.nadirHrv)} ms`
                : `nadir ${fmt(shownMetrics?.nadirHrv)} ms`
            }
            tooltip={
              isIntuitive
                ? 'How much of your calm signal has come back since the effort.'
                : 'Share of the RMSSD drop regained toward resting baseline (withheld during LOAD or deficit <= 2 ms).'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.tau}
            value={fmt(shownMetrics?.hrvTau)}
            unit={shownMetrics?.hrvTau != null ? (isIntuitive ? 'sec' : 's') : undefined}
            provenance={directProvenance}
            sublabel={
              isIntuitive
                ? `heart rate: ${fmt(shownMetrics?.hrTau)} sec`
                : `HR τ ${fmt(shownMetrics?.hrTau)} s`
            }
            tooltip={
              isIntuitive
                ? 'About how long it takes to get most of the way back to calm. Shorter is better.'
                : 'Time to regain 63% of the RMSSD deficit (and of the HR rise).'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.lag}
            value={fmt(shownMetrics?.lagIndex)}
            unit={shownMetrics?.lagIndex != null ? '/100' : undefined}
            provenance={exploratoryProvenance}
            sublabel={
              isIntuitive
                ? 'lower = cleaner return'
                : 'load-vs-recovery integral'
            }
            tooltip={
              isIntuitive
                ? 'How far apart the way up and the way back are. A thin loop means you returned along the same path.'
                : 'Interpolated integral between load and recovery branches in normalized HR x RMSSD space (withheld during unclosed LOAD).'
            }
            accentColor={isDarkMode ? '#fbbf24' : '#d97706'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.rise}
            value={fmt(shownMetrics?.rise)}
            unit={shownMetrics?.rise != null ? (isIntuitive ? 'beats/min' : 'bpm') : undefined}
            provenance={directProvenance}
            sublabel={
              isIntuitive
                ? `top ${fmt(shownMetrics?.peakHr)}`
                : `peak ${fmt(shownMetrics?.peakHr)} bpm`
            }
            tooltip={
              isIntuitive
                ? 'How many beats per minute your heart climbed above your calm zone during effort.'
                : 'Peak heart-rate elevation above the resting baseline during the loading branch.'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Weber RMSSD 35.5 ms Recovery Split & Critical Slowing Down Status */}
        {cimvaCsd?.ready && (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${panel}`}
          >
            <span className={subtle}>
              {isIntuitive ? 'Recovery speed group' : 'Weber Split (35.5 ms)'}:{' '}
              <strong
                className={
                  cimvaCsd.weberFastRecovery
                    ? isDarkMode
                      ? 'text-teal-400'
                      : 'text-teal-700'
                    : isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                }
              >
                {cimvaCsd.weberFastRecovery
                  ? isIntuitive
                    ? 'Fast Bounce-Back Profile'
                    : 'Fast Post-Stress Recovery'
                  : isIntuitive
                    ? 'Slower Settling Profile'
                    : 'Slow Recovery Cohort'}
              </strong>
            </span>
            <span className={subtle}>
              {isIntuitive ? 'Stability watch' : 'CSD State'}:{' '}
              <strong
                className={
                  cimvaCsd.csdRiskLevel === 'TIPPING_RISK'
                    ? isDarkMode
                      ? 'text-rose-400'
                      : 'text-rose-700'
                    : cimvaCsd.csdRiskLevel === 'EARLY_WARNING'
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : isDarkMode
                        ? 'text-teal-400'
                        : 'text-teal-700'
                }
              >
                {cimvaCsd.csdRiskLevel.replace(/_/g, ' ')}
              </strong>{' '}
              · Lag-1 AC {cimvaCsd.lag1Autocorr.toFixed(2)} · Rec Rate{' '}
              {cimvaCsd.postPerturbationRecoveryRate.toFixed(1)}%
            </span>
          </div>
        )}

        {/* Track 2: Multiscale Heart Rate Asymmetry (PI/GI/EI lags 1-4 & scales 1-4) + RR Decel/Accel Ramp Ratio */}
        {diagnostics?.multiscaleHra && (
          <div className={`rounded-xl border p-3 space-y-2.5 ${panel}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span
                className={`uppercase tracking-wider font-semibold ${
                  isDarkMode ? 'text-cyan-300' : 'text-cyan-700'
                }`}
              >
                {isIntuitive
                  ? 'Slowing vs. Speeding Asymmetry'
                  : 'Multiscale HRA (Porta PI · Guzik GI · Ehlers EI)'}
              </span>
              <span className={subtle}>
                {isIntuitive ? 'Slowing / Speeding Ratio' : 'RR Decel/Accel Ramp Ratio'}:{' '}
                <strong className={isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}>
                  {diagnostics.multiscaleHra.ready
                    ? diagnostics.multiscaleHra.baroreflexHysteresisRatio.toFixed(2)
                    : '--'}
                </strong>
                {diagnostics.multiscaleHra.ready && (
                  <>
                    {' '}
                    · Decel {diagnostics.multiscaleHra.pressorGainSlope.toFixed(1)} / Accel{' '}
                    {diagnostics.multiscaleHra.depressorGainSlope.toFixed(1)} ms
                  </>
                )}
              </span>
            </div>
            {diagnostics.multiscaleHra.ready ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px] font-mono tabular-nums">
                <div className="overflow-x-auto min-w-0">
                  <div className={`text-[10px] uppercase tracking-wider mb-1 ${subtle}`}>
                    {isIntuitive ? 'By Beat Step (1-4)' : 'By Beat Lag (m = 1..4)'}
                  </div>
                  <table className="w-full">
                    <thead className={subtle}>
                      <tr className="text-left">
                        <th className="py-0.5 pr-2 font-normal">Lag</th>
                        <th className="py-0.5 pr-2 font-normal">PI%</th>
                        <th className="py-0.5 pr-2 font-normal">GI%</th>
                        <th className="py-0.5 font-normal">EI</th>
                      </tr>
                    </thead>
                    <tbody className={isDarkMode ? 'text-slate-200' : 'text-slate-700'}>
                      {diagnostics.multiscaleHra.byLag.map(row => (
                        <tr
                          key={`lag-${row.lagOrScale}`}
                          className={
                            isDarkMode
                              ? 'border-t border-slate-800/70'
                              : 'border-t border-slate-200'
                          }
                        >
                          <td className={`py-0.5 pr-2 ${subtle}`}>m={row.lagOrScale}</td>
                          <td className="py-0.5 pr-2">{row.portaPi.toFixed(1)}%</td>
                          <td
                            className={`py-0.5 pr-2 ${
                              isDarkMode ? 'text-teal-400' : 'text-teal-700'
                            }`}
                          >
                            {row.guzikGi.toFixed(1)}%
                          </td>
                          <td
                            className={`py-0.5 ${
                              isDarkMode ? 'text-amber-400' : 'text-amber-700'
                            }`}
                          >
                            {row.ehlersEi >= 0 ? '+' : ''}
                            {row.ehlersEi.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="overflow-x-auto min-w-0">
                  <div className={`text-[10px] uppercase tracking-wider mb-1 ${subtle}`}>
                    {isIntuitive ? 'Multi-Beat Scales (1-4)' : 'Coarse-Grained Scales (τ = 1..4)'}
                  </div>
                  <table className="w-full">
                    <thead className={subtle}>
                      <tr className="text-left">
                        <th className="py-0.5 pr-2 font-normal">Scale</th>
                        <th className="py-0.5 pr-2 font-normal">PI%</th>
                        <th className="py-0.5 pr-2 font-normal">GI%</th>
                        <th className="py-0.5 font-normal">EI</th>
                      </tr>
                    </thead>
                    <tbody className={isDarkMode ? 'text-slate-200' : 'text-slate-700'}>
                      {diagnostics.multiscaleHra.byScale.map(row => (
                        <tr
                          key={`scale-${row.lagOrScale}`}
                          className={
                            isDarkMode
                              ? 'border-t border-slate-800/70'
                              : 'border-t border-slate-200'
                          }
                        >
                          <td className={`py-0.5 pr-2 ${subtle}`}>τ={row.lagOrScale}</td>
                          <td className="py-0.5 pr-2">{row.portaPi.toFixed(1)}%</td>
                          <td
                            className={`py-0.5 pr-2 ${
                              isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                            }`}
                          >
                            {row.guzikGi.toFixed(1)}%
                          </td>
                          <td
                            className={`py-0.5 ${
                              isDarkMode ? 'text-amber-400' : 'text-amber-700'
                            }`}
                          >
                            {row.ehlersEi >= 0 ? '+' : ''}
                            {row.ehlersEi.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className={`text-[11px] font-mono ${subtle}`}>
                {isIntuitive
                  ? 'Gathering beats to compare slowing vs. speeding heart rhythms...'
                  : 'Gathering beats for multiscale HRA & decel/accel ramp asymmetry...'}
              </div>
            )}
          </div>
        )}

        {/* Per-module Sacha/de Geus HR-Corrected HRV Toggle */}
        {diagnostics && <HrCorrectionToggleStrip metrics={diagnostics} compact />}

        {/* Episode Ledger (Hardware-persisted + Session-only demo entries clearly distinguished) */}
        <div className={`rounded-xl border ${panel}`}>
          <button
            type="button"
            onClick={() => setLedgerOpen(o => !o)}
            className={`w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px] font-medium ${heading}`}
          >
            <span>
              {isIntuitive ? 'Past bounce-backs' : 'Episode ledger'} ({episodes.length}/
              {MAX_EPISODES})
            </span>
            <span className="flex items-center gap-3 shrink-0">
              {(() => {
                const validTrend = trend.filter(e => e.metrics.elasticity != null);
                if (validTrend.length < 2) return null;
                return (
                  <svg
                    width="84"
                    height="20"
                    viewBox="0 0 84 20"
                    aria-label={
                      isIntuitive
                        ? 'Bounce-back score over time'
                        : 'Elasticity trend across episodes'
                    }
                  >
                    <polyline
                      fill="none"
                      stroke={isDarkMode ? '#2dd4bf' : '#0d9488'}
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={validTrend
                        .map(
                          (e, i) =>
                            `${(i / (validTrend.length - 1)) * 80 + 2},${
                              18 - (e.metrics.elasticity ?? 0) * 16
                            }`
                        )
                        .join(' ')}
                    />
                  </svg>
                );
              })()}
              {ledgerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {ledgerOpen && (
            <div className="px-3 pb-3 flex flex-col gap-2">
              {episodes.length === 0 ? (
                <div className={`text-[11px] ${subtle}`}>
                  {isIntuitive
                    ? 'Nothing saved yet. Real sensor bounce-backs are saved automatically when an effort and cool-down finish.'
                    : 'No episodes yet. Completed real-hardware load and recovery episodes are saved automatically.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] tabular-nums">
                    <thead className={subtle}>
                      <tr className="text-left">
                        <th className="py-1 pr-2 font-normal">When</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Top' : 'Peak'}</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Drop' : 'HRR60'}</th>
                        <th className="py-1 pr-2 font-normal">
                          {isIntuitive ? 'Calm back' : 'RMSSD'}
                        </th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Score' : 'Elast'}</th>
                        <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Loop' : 'Lag'}</th>
                        <th className="py-1 font-normal" />
                      </tr>
                    </thead>
                    <tbody className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
                      {episodes.map(e => (
                        <tr
                          key={e.id}
                          className={
                            isDarkMode
                              ? 'border-t border-slate-800'
                              : 'border-t border-slate-200'
                          }
                        >
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {timeLabel(e.startedAt)}
                            {e.manual ? (isIntuitive ? ' · by hand' : ' ·m') : ''}
                            {!e.persisted && (
                              <span
                                className={`ml-1.5 font-mono text-[9px] uppercase ${
                                  isDarkMode ? 'text-amber-400' : 'text-amber-700'
                                }`}
                              >
                                {isIntuitive ? 'demo' : 'session'}
                              </span>
                            )}
                          </td>
                          <td className="py-1 pr-2">{fmt(e.metrics.peakHr)}</td>
                          <td className="py-1 pr-2">{fmt(e.metrics.hrr60)}</td>
                          <td className="py-1 pr-2">
                            {e.metrics.hrvRecovery != null
                              ? `${fmt(e.metrics.hrvRecovery * 100)}%`
                              : '--'}
                          </td>
                          <td
                            className="py-1 pr-2 font-medium"
                            style={{ color: elasticityState(e.metrics.elasticity, lens).color }}
                          >
                            {fmt(e.metrics.elasticity, 2)}
                          </td>
                          <td className="py-1 pr-2">{fmt(e.metrics.lagIndex)}</td>
                          <td className="py-1 whitespace-nowrap text-right">
                            <button
                              type="button"
                              onClick={() => toggleGhost(e.id)}
                              title={
                                isIntuitive
                                  ? 'Show this one faintly on the chart to compare'
                                  : 'Overlay this episode as a ghost reference'
                              }
                              className={`p-1 rounded ${
                                ghostId === e.id
                                  ? isDarkMode
                                    ? 'text-violet-400'
                                    : 'text-violet-700'
                                  : subtle
                              }`}
                              aria-pressed={ghostId === e.id}
                            >
                              <Ghost className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteEpisode(e.id, e.persisted)}
                              title={
                                !e.persisted || hardwarePersistAllowed
                                  ? isIntuitive
                                    ? 'Delete this one'
                                    : 'Delete this episode'
                                  : 'Connect live hardware to edit saved ledger'
                              }
                              className={`p-1 rounded ${subtle} hover:text-rose-400`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={btn}
                    onClick={exportCsv}
                    disabled={!episodes.length}
                  >
                    <Download className="w-3.5 h-3.5" /> {isIntuitive ? 'Spreadsheet' : 'CSV'}
                  </button>
                  <button
                    type="button"
                    className={btn}
                    onClick={exportJson}
                    disabled={!episodes.length}
                  >
                    <Download className="w-3.5 h-3.5" /> {isIntuitive ? 'Data file' : 'JSON'}
                  </button>
                  <button
                    type="button"
                    className={`${btn} ${
                      confirmClear ? '!border-rose-500 !text-rose-400' : ''
                    }`}
                    onClick={onClear}
                    disabled={
                      hardwarePersistAllowed ? !episodes.length : !sessionEpisodes.length
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />{' '}
                    {confirmClear
                      ? isIntuitive
                        ? 'Tap again to clear'
                        : 'Tap again to confirm'
                      : hardwarePersistAllowed
                        ? isIntuitive
                          ? 'Delete all'
                          : 'Clear'
                        : isIntuitive
                          ? 'Clear demo items'
                          : 'Clear session'}
                  </button>
                </div>
                {!hardwarePersistAllowed && (
                  <span className={`text-[10px] font-mono ${subtle}`}>
                    Saved real-sensor episodes are never overwritten in demo or offline mode.
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <DualLensPanel
          laymanTitle="How Cleanly Does Your Heart Bounce Back?"
          laymanBody="Think of stretching a fresh rubber band versus a worn-out one: a fresh band snaps right back along the same path without sagging. This smooth loop watches your heart speed up during effort and slow back down during rest to see how quickly your calm signal catches up."
          laymanTakeaway="Intuitive cue: A tighter, narrower loop with a higher bounce-back score means faster, low-lag recovery back into your calm zone."
          classicalTitle="Heart-Rate Recovery & Vagal Reactivation Lag"
          classicalBody="Plots smoothed heart rate against RMSSD on a 60 fps centripetal phase spline. During load (amber) HR climbs while RMSSD falls; during recovery (teal) HR usually drops faster than vagal tone returns, so the return path sits below the outbound one and the two enclose a loop. The module detects episodes against your resting ±2σ baseline, gates out epochs exceeding 20% beat artifacts, and reports HRR30/60, 63% recovery time constants, RMSSD restoration share, and a normalized branch-separation integral."
          classicalFormula="Elasticity = 1/2 * min(1, HRR60 / ΔHR) + 1/2 * min(1, ΔRMSSD_regained / ΔRMSSD_lost) · Lag = 200 * ∫|y_load(x) - y_rec(x)| dx"
          frontierTitle="Autonomic Stress-Strain Work Loop"
          frontierBody="Read as a viscoelastic stress-strain curve, the loading and unloading branches enclose autonomic work dissipated rather than elastically returned. A narrow loop closing cleanly back into the ±2σ equilibrium manifold behaves like an elastic system; a wide loop stopping short suggests residual allostatic strain (fatigue, heat, or sleep debt). Longitudinal ghost overlays track recovery elasticity across days. This thermodynamic framing is a heuristic analogy rather than an established clinical metric."
          frontierCitation="Cole et al. (1999) NEJM HRR · Imai et al. (1994) JACC vagal reactivation · Stanley et al. (2013) Sports Med"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
