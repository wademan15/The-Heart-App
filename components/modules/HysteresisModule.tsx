import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCcw } from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { HysteresisIntuitiveBento } from './hysteresis/HysteresisIntuitiveBento';
import { HysteresisEmpiricalBento } from './hysteresis/HysteresisEmpiricalBento';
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
  const handleDraw = useCallback(({ ctx, width, height, dt, elapsed, calm }: CanvasDrawContext) => {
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
      fillWrappedCentered(ctx, emptyMsg, padL + plotW / 2, padT + plotH / 2, Math.max(40, plotW - 16));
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
    ctx.fillText(calm('minHr', `${Math.round(vb.minHr)}`), padL, padT + plotH + 12);
    ctx.textAlign = 'right';
    ctx.fillText(calm('maxHr', `${Math.round(vb.maxHr)}`), padL + plotW, padT + plotH + 12);
    ctx.textAlign = 'center';
    ctx.fillText(
      plain ? 'heart speed ->' : 'HR (bpm) ->',
      padL + plotW / 2,
      padT + plotH + 25
    );
    ctx.textAlign = 'right';
    ctx.fillText(calm('maxHrv', `${Math.round(vb.maxHrv)}`), padL - 6, padT + 9);
    ctx.fillText(calm('minHrv', `${Math.round(vb.minHrv)}`), padL - 6, padT + plotH);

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

    // Dynamic zero-overlap top legend using painted dots/dashes and measured widths
    ctx.textAlign = 'left';
    ctx.font = '10px monospace';
    const legendItems: { label: string; color: string; dashed?: boolean }[] = [
      { label: plain ? 'effort' : 'load', color: rgba(pal.load, 1) },
      { label: plain ? 'bounce-back' : 'recovery', color: rgba(pal.recovery, 1) }
    ];
    if (sc.ghostSpline.length >= 3) {
      legendItems.push({
        label: plain ? 'earlier' : 'ghost',
        color: rgba(pal.ghost, 1),
        dashed: true
      });
    }

    let lxCursor = padL + 2;
    for (const item of legendItems) {
      const markerW = 10;
      const w = markerW + ctx.measureText(item.label).width;
      if (lxCursor + w > padL + plotW) break;
      ctx.save();
      if (item.dashed) {
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(lxCursor, padT - 11);
        ctx.lineTo(lxCursor + 7, padT - 11);
        ctx.stroke();
      } else {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(lxCursor + 3.5, padT - 11.5, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = item.color;
      ctx.fillText(item.label, lxCursor + markerW, padT - 8);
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

  const trend = episodes.slice().reverse();

  const headerValue = quality.isCalibrating
    ? `${quality.warmupPct}`
    : hasEpisodeNow && m?.elasticity != null
      ? isIntuitive
        ? `${Math.round(m.elasticity * 100)}`
        : m.elasticity.toFixed(2)
      : '--';

  const headerUnit = quality.isCalibrating
    ? '% cal'
    : isIntuitive && hasEpisodeNow && m?.elasticity != null
      ? '%'
      : undefined;

  return (
    <ModuleWrapper
      {...wrapperProps}
      title={{
        intuitive: 'Bounce-Back Loop',
        empirical: 'Autonomic Hysteresis Loop'
      }}
      subtitle={subtitle}
      icon={<RefreshCcw className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />}
      journeyValue={hasEpisodeNow && m?.elasticity != null && !quality.isCalibrating ? m.elasticity * 100 : null}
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
      coachingCue={isIntuitive ? undefined : coachingCue}
      coachingPrefix={isIntuitive ? undefined : 'Hysteresis'}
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
      {isIntuitive ? (
        <HysteresisIntuitiveBento
          hasSignal={quality.hasSignal}
          sqiGated={quality.sqiGated}
          isCalibrating={quality.isCalibrating}
          warmupPct={quality.warmupPct}
          warmupRemainingSec={quality.warmupRemainingSec}
          phase={phase}
          viewPhase={view.phase}
          elasticityLabel={elast.label}
          elasticityColor={elast.color}
          shownMetrics={shownMetrics}
          baseline={eng.baseline}
          isFrozen={Boolean(frozen)}
          showArrows={showArrows}
          canPhaseAction={!frozen && eng.traj.length >= 3 && !quality.sqiGated}
          audioActive={audioActive}
          statusNotice={statusNotice}
          canControlPacer={canControlPacer}
          linkedPacerRunning={linkedPacerRunning}
          linkedPhaseLabel={linkedPhaseLabel}
          linkedRateBpm={linkedRateBpm}
          episodes={episodes}
          ghostId={ghostId}
          hardwarePersistAllowed={hardwarePersistAllowed}
          isSimulating={isSimulating}
          confirmClear={confirmClear}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onDrawLoop={handleDraw}
          onCanvasPointerMove={handleCanvasPointerMove}
          onCanvasPointerLeave={handleCanvasPointerLeave}
          onPhaseAction={onPhaseAction}
          onTogglePacer={handleToggleRecoveryPacer}
          onToggleArrows={() => setShowArrows(v => !v)}
          onToggleFreeze={toggleFreeze}
          onToggleAudio={handleToggleAudio}
          onToggleGhost={toggleGhost}
          onDeleteEpisode={deleteEpisode}
          onClearEpisodes={onClear}
          onDismissNotice={() => setStatusNotice(null)}
          formatTime={timeLabel}
        />
      ) : (
        <HysteresisEmpiricalBento
          quality={quality}
          isConnected={isConnected}
          isSimulating={isSimulating}
          hardwarePersistAllowed={hardwarePersistAllowed}
          statusNotice={statusNotice}
          phase={phase}
          viewPhase={view.phase}
          frozen={Boolean(frozen)}
          trajLen={eng.traj.length}
          restPoolLen={eng.restPool.length}
          showArrows={showArrows}
          canControlPacer={canControlPacer}
          linkedPacerRunning={linkedPacerRunning}
          linkedPhaseLabel={linkedPhaseLabel}
          linkedRateBpm={linkedRateBpm}
          shownMetrics={shownMetrics}
          baseline={eng.baseline}
          metricSrcLabel={metricSrcLabel}
          chestRespBpm={chestRespBpm}
          cimvaCsd={cimvaCsd}
          diagnostics={diagnostics}
          episodes={episodes}
          sessionEpisodeCount={sessionEpisodes.length}
          trend={trend}
          ghostId={ghostId}
          confirmClear={confirmClear}
          directProvenance={directProvenance}
          modelProvenance={modelProvenance}
          exploratoryProvenance={exploratoryProvenance}
          elasticityStateFor={e => elasticityState(e, lens)}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onPhaseAction={onPhaseAction}
          onTogglePacer={handleToggleRecoveryPacer}
          onToggleArrows={() => setShowArrows(v => !v)}
          onToggleFreeze={toggleFreeze}
          onDrawLoop={handleDraw}
          onCanvasPointerMove={handleCanvasPointerMove}
          onCanvasPointerLeave={handleCanvasPointerLeave}
          onToggleGhost={toggleGhost}
          onDeleteEpisode={deleteEpisode}
          onExportCsv={exportCsv}
          onExportJson={exportJson}
          onClearEpisodes={onClear}
          formatTime={timeLabel}
        />
      )}
    </ModuleWrapper>
  );
};
