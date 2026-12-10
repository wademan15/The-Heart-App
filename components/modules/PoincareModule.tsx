import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Pause, Play, Bookmark, Eye, EyeOff, Wind, Square } from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout, GlobalLensContext } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { analyzePoincare, PoincareBaseline, PoincareStats } from '../../services/poincareAnalysis';
import {
  POINCARE_ELLIPSE_SCALE,
  POINCARE_MIN_ELLIPSE_PAIRS,
  POINCARE_MIN_EXTENDED_PAIRS,
  POINCARE_SIGNAL_STALE_MS,
  clampClassicViewport,
  computeBaselineDeltaPct,
  computeClassicTargetBounds,
  computeMultilagLayout,
  computePoincareEnrichment,
  detectRrBufferChange,
  evaluatePoincareQuality,
  formatEspererMorphology,
  persistHardwareRestBaseline,
  persistHardwareSessionDraft,
  promoteHardwareDraft,
  readPoincareBaselines,
  resolvePoincareProvenance
} from '../../services/poincareDsp';
import type { RrBufferFingerprint } from '../../services/poincareDsp';
import { poincareHarmonicAudio } from '../../services/poincareAudio';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import type { BreathPhase, PoincareExtendedMetrics } from '../../types';

interface PoincareModuleProps {
  id: string;
  index: number;
  /** Beat-to-beat RR intervals (ms). */
  rrIntervals: number[];
  /** Engine SD1/SD2 retained for call-site compatibility. */
  sd1: number;
  sd2: number;
  poincareExtended?: PoincareExtendedMetrics;
  /** Optional Gold Standard telemetry & hardware status props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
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

type TrailWindow = 30 | 60 | 120;
type CompareMode = 'off' | 'rest' | 'last';
type PoincareViewMode = 'MULTILAG_HRVF' | 'CLASSIC';

interface TrendPoint {
  t: number;
  sd1: number;
  ratio: number;
}

const TREND_INTERVAL_MS = 5000;
const TREND_MAX_POINTS = 120; // 10 minutes
const DRAFT_INTERVAL_MS = 30000;
const FRESHNESS_CHECK_MS = 1000;
const RESONANCE_PACE_BPM = 6.0;
const RESONANCE_INHALE_FRAC = 0.42;

const LABELS: Record<
  'INTUITIVE' | 'CLASSICAL',
  {
    sd1: string;
    sd2: string;
    ratio: string;
    cvi: string;
    header: string;
    morph: string;
    hrvf: string;
    curve: string;
    sd12: string;
    viewMulti: string;
    viewClassic: string;
  }
> = {
  INTUITIVE: {
    sd1: 'Beat-to-beat flexibility',
    sd2: 'Slow rhythm range',
    ratio: 'Flex vs range',
    cvi: 'Calm index',
    header: 'Flex',
    morph: 'Cloud shape',
    hrvf: 'Pattern spread',
    curve: 'Multi-beat rhythm',
    sd12: 'Short to slow balance',
    viewMulti: 'Density & Rhythm',
    viewClassic: 'Beat Cloud'
  },
  CLASSICAL: {
    sd1: 'SD1 (Short-Term)',
    sd2: 'SD2 (Long-Term)',
    ratio: 'SD1 / SD2 Ratio',
    cvi: 'Toichi CVI / CSI',
    header: 'SD1',
    morph: 'Esperer Morphology',
    hrvf: 'Malik-Sosnowski HRVF',
    curve: 'Lag Curvilinearity',
    sd12: 'SD12 (m=1 -> m=8)',
    viewMulti: 'Multi-Lag & HRVF',
    viewClassic: 'Classic Lag-1'
  }
};

const fmtPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`;

const clampBox = (x: number, y: number, w: number, h: number, maxW: number, maxH: number) => ({
  x: Math.max(4, Math.min(maxW - w - 4, x)),
  y: Math.max(4, Math.min(maxH - h - 4, y))
});

export const PoincareModule: React.FC<PoincareModuleProps> = ({
  id,
  index,
  rrIntervals,
  sd1: _engineSd1,
  sd2: _engineSd2,
  poincareExtended: _poincareExtended,
  epochRejected = false,
  artifactRate = 0,
  isConnected = false,
  isSimulating = false,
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
  const L = LABELS[lens];

  // Unified central Breath Pacer linkage (read-only snapshot + control hooks; zero duplicate pacer)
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

  const [viewMode, setViewMode] = useState<PoincareViewMode>('MULTILAG_HRVF');
  const [trailWindow, setTrailWindow] = useState<TrailWindow>(120);
  const [frozenRr, setFrozenRr] = useState<number[] | null>(null);
  const [showArtifacts, setShowArtifacts] = useState(true);

  // Saved hardware baselines (read-only on mount — never mutates storage while offline/simulating)
  const [savedBaselines, setSavedBaselines] = useState<{ rest?: PoincareBaseline; last?: PoincareBaseline }>(() =>
    readPoincareBaselines()
  );
  // Temporary in-memory comparison reference when simulating or offline (never persisted to localStorage)
  const [sessionRest, setSessionRest] = useState<PoincareBaseline | null>(null);
  const [compare, setCompare] = useState<CompareMode>(() => (readPoincareBaselines().rest ? 'rest' : 'off'));
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [isSignalStale, setIsSignalStale] = useState(false);
  const [audioActive, setAudioActive] = useState<boolean>(() => poincareHarmonicAudio.isActive());

  const noticeTimerRef = useRef<number | null>(null);
  const draftPromotedRef = useRef(false);
  const prevFingerprintRef = useRef<RrBufferFingerprint | null>(null);
  const lastBeatAtRef = useRef<number>(0);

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

  // Promote prior hardware session draft only once real hardware is connected (zero writes while simulating/disconnected)
  useEffect(() => {
    if (draftPromotedRef.current) return;
    if (isConnected && !isSimulating) {
      draftPromotedRef.current = true;
      setSavedBaselines(promoteHardwareDraft({ isConnected, isSimulating }));
    }
  }, [isConnected, isSimulating]);

  // Keep native audio UI strictly synced with AudioArbiter & Master Mute
  useEffect(() => poincareHarmonicAudio.subscribe(setAudioActive), []);

  // Pause & suspend native audio whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      poincareHarmonicAudio.stop();
    } else if (isHidden) {
      poincareHarmonicAudio.onUnmount();
    }
    return () => {
      poincareHarmonicAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  // Per-beat cached DSP (NEVER executed inside 60 fps canvas draw loops)
  const activeRr = frozenRr ?? rrIntervals;
  const stats: PoincareStats = useMemo(
    () => analyzePoincare(activeRr, trailWindow + 1),
    [activeRr, trailWindow]
  );
  const ext: PoincareExtendedMetrics = stats.extended;
  const enrichment = useMemo(() => computePoincareEnrichment(stats), [stats]);

  const quality = useMemo(
    () =>
      evaluatePoincareQuality({
        stats,
        rrLength: activeRr.length,
        externalEpochRejected: epochRejected,
        externalArtifactRate: artifactRate,
        isConnected,
        isSimulating,
        isFrozen: Boolean(frozenRr),
        lastBeatAtMs: lastBeatAtRef.current,
        nowMs: isSignalStale ? lastBeatAtRef.current + POINCARE_SIGNAL_STALE_MS + 1 : Date.now()
      }),
    [stats, activeRr.length, epochRejected, artifactRate, isConnected, isSimulating, frozenRr, isSignalStale]
  );

  const hasLocal = quality.hasEllipse;
  const sd1 = hasLocal ? stats.sd1 : 0;
  const sd2 = hasLocal ? stats.sd2 : 0;
  const ratio = hasLocal ? stats.ratio : 0;
  const cvi = hasLocal ? stats.cvi : 0;
  const csi = hasLocal ? stats.csi : 0;

  // Feed live Poincare geometry into opt-in native audio engine when active
  useEffect(() => {
    if (!audioActive) return;
    poincareHarmonicAudio.update({
      sd1,
      ratio,
      ready: quality.hasEllipse && !quality.sqiGated && !quality.isStale
    });
  }, [audioActive, sd1, ratio, quality.hasEllipse, quality.sqiGated, quality.isStale]);

  const activeRestBaseline: PoincareBaseline | undefined = sessionRest ?? savedBaselines.rest;
  const reference: PoincareBaseline | undefined =
    compare === 'rest' ? activeRestBaseline : compare === 'last' ? savedBaselines.last : undefined;

  // ---- Canvas animation refs & pre-allocated buffers (zero GC churn at 60 fps) ----
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const trendHoverRef = useRef<{ x: number; y: number } | null>(null);
  const viewRef = useRef({ center: 850, half: 220, haloX: NaN, haloY: NaN, init: false });
  const ellipseAnimRef = useRef({ meanRr: 850, sd1: 0, sd2: 0, init: false });
  const smoothGridRef = useRef(new Float32Array(256));
  const lagSd1FluidRef = useRef(new SpectrumFluid({ omega: 6.5, floor: 0 }));
  const lagSd2FluidRef = useRef(new SpectrumFluid({ omega: 6.5, floor: 0 }));
  const lagTargetsRef = useRef({
    lags: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]),
    sd1: new Float32Array(8),
    sd2: new Float32Array(8),
    ready: false
  });
  const lagDrawBufRef = useRef({
    xs: new Float32Array(8),
    y1: new Float32Array(8),
    y2: new Float32Array(8)
  });
  const trendDrawBufRef = useRef({
    xs: new Float32Array(TREND_MAX_POINTS),
    ySd1: new Float32Array(TREND_MAX_POINTS),
    yRatio: new Float32Array(TREND_MAX_POINTS),
    ceiling: 0
  });

  // Update cached lag target arrays whenever per-beat stats update (outside 60 fps draw loop)
  useEffect(() => {
    const tgt = lagTargetsRef.current;
    if (ext.ready && ext.lags.length >= 2) {
      const n = Math.min(8, ext.lags.length);
      for (let i = 0; i < n; i++) {
        tgt.lags[i] = ext.lags[i].lag;
        tgt.sd1[i] = ext.lags[i].sd1;
        tgt.sd2[i] = ext.lags[i].sd2;
      }
      tgt.ready = true;
    } else {
      tgt.ready = false;
      smoothGridRef.current.fill(0);
      lagSd1FluidRef.current.reset();
      lagSd2FluidRef.current.reset();
    }
  }, [ext]);

  const resetVisualCaches = useCallback(() => {
    viewRef.current = { center: 850, half: 220, haloX: NaN, haloY: NaN, init: false };
    ellipseAnimRef.current = { meanRr: 850, sd1: 0, sd2: 0, init: false };
    smoothGridRef.current.fill(0);
    lagSd1FluidRef.current.reset();
    lagSd2FluidRef.current.reset();
    lagTargetsRef.current.ready = false;
    trendDrawBufRef.current.ceiling = 0;
  }, []);

  // Empty-buffer & session-reset protection + live beat freshness tracking
  useEffect(() => {
    const { transition, fingerprint } = detectRrBufferChange(prevFingerprintRef.current, rrIntervals);
    prevFingerprintRef.current = fingerprint;

    if (transition === 'EMPTY' || transition === 'RESET') {
      resetVisualCaches();
      setTrend([]);
      setFrozenRr(null);
      setSessionRest(null);
      lastBeatAtRef.current = transition === 'RESET' && rrIntervals.length > 0 ? Date.now() : 0;
      setIsSignalStale(false);
    } else if (transition === 'NEW_BEAT') {
      lastBeatAtRef.current = Date.now();
      setIsSignalStale(false);
    }
  }, [rrIntervals, resetVisualCaches]);

  // Latest state ref for paused background intervals
  const latestRef = useRef({
    stats,
    quality,
    frozen: Boolean(frozenRr),
    isConnected,
    isSimulating,
    rrLength: rrIntervals.length
  });
  latestRef.current = {
    stats,
    quality,
    frozen: Boolean(frozenRr),
    isConnected,
    isSimulating,
    rrLength: rrIntervals.length
  };

  // Freshness stall detector (paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const h = window.setInterval(() => {
      const { frozen, rrLength } = latestRef.current;
      if (frozen || rrLength === 0 || lastBeatAtRef.current <= 0) {
        setIsSignalStale(prev => (prev ? false : prev));
        return;
      }
      const stale = Date.now() - lastBeatAtRef.current > POINCARE_SIGNAL_STALE_MS;
      setIsSignalStale(prev => (prev === stale ? prev : stale));
    }, FRESHNESS_CHECK_MS);
    return () => window.clearInterval(h);
  }, [isHidden, isPowered]);

  // Slow trend sampling (every 5 s) — paused when hidden, powered off, frozen, stale, or SQI gated
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const tick = () => {
      const { stats: s, quality: q } = latestRef.current;
      if (!q.canRecordTrend) return;
      setTrend(prev => {
        const next = [...prev, { t: Date.now(), sd1: s.sd1, ratio: s.ratio }];
        return next.length > TREND_MAX_POINTS ? next.slice(-TREND_MAX_POINTS) : next;
      });
    };
    const h = window.setInterval(tick, TREND_INTERVAL_MS);
    return () => window.clearInterval(h);
  }, [isHidden, isPowered]);

  // Real-hardware-only session draft persistence (every 30 s) — paused when hidden or powered off
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const save = () => {
      const { stats: s, quality: q, frozen, isConnected: conn, isSimulating: sim } = latestRef.current;
      if (frozen || q.isStale) return;
      persistHardwareSessionDraft(
        {
          meanRr: s.meanRr,
          sd1: s.sd1,
          sd2: s.sd2,
          pairs: s.validCount,
          savedAt: Date.now()
        },
        {
          isConnected: conn,
          isSimulating: sim,
          sqiGated: q.sqiGated,
          validCount: s.validCount
        }
      );
    };
    const h = window.setInterval(save, DRAFT_INTERVAL_MS);
    return () => window.clearInterval(h);
  }, [isHidden, isPowered]);

  useEffect(() => {
    if (!confirmOverwrite) return;
    const h = window.setTimeout(() => setConfirmOverwrite(false), 4000);
    return () => window.clearTimeout(h);
  }, [confirmOverwrite]);

  const handleSaveRest = () => {
    if (!quality.canSaveBaseline) return;
    if (activeRestBaseline && !confirmOverwrite) {
      setConfirmOverwrite(true);
      return;
    }
    const b: PoincareBaseline = {
      meanRr: stats.meanRr,
      sd1: stats.sd1,
      sd2: stats.sd2,
      pairs: stats.validCount,
      savedAt: Date.now()
    };

    const result = persistHardwareRestBaseline(b, {
      isConnected,
      isSimulating,
      sqiGated: quality.sqiGated,
      hasEllipse: quality.hasEllipse
    });

    if (result.persisted) {
      setSessionRest(null);
      setSavedBaselines(prev => ({ ...prev, rest: b }));
      setCompare('rest');
      setConfirmOverwrite(false);
      flashNotice(plain ? 'Calm reference saved to device.' : 'Resting baseline saved to local hardware profile.', 'cyan');
    } else {
      // Demo / disconnected: keep strictly in memory (zero localStorage write)
      setSessionRest(b);
      setCompare('rest');
      setConfirmOverwrite(false);
      flashNotice(
        plain
          ? 'Demo reference set for this view only (connect chest strap to save permanently).'
          : 'Temporary session reference set in memory only (live sensor required to persist).',
        'amber'
      );
    }
  };

  const toggleFreeze = () => setFrozenRr(prev => (prev ? null : rrIntervals.slice(-160)));

  const handleToggleAudio = useCallback(() => {
    if (poincareHarmonicAudio.isActive()) {
      poincareHarmonicAudio.stop();
      return;
    }
    const started = poincareHarmonicAudio.start();
    if (!started) {
      flashNotice(
        plain
          ? 'Global audio is muted — unmute app audio to enable the flexibility tone.'
          : 'Master audio is muted — unmute global app audio to enable Poincare harmonic tone.',
        'amber'
      );
    }
  }, [flashNotice, plain]);

  // Linked Breath Pacer trigger (delegates to the single central pacer; never spawns a duplicate clock)
  const canStartLinkedPacer = Boolean(onSetPacerRate || bridgeSnap?.onSetRateBpm || onOpenBreathPacer);
  const handleBreathLinkToggle = () => {
    if (linkedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else if (bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };

  // ---- High-contrast Dark + Light canvas palette ----
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.13)',
            frame: 'rgba(148,163,184,0.22)',
            identity: 'rgba(148,163,184,0.42)',
            text: '#94a3b8',
            textMuted: '#64748b',
            textStrong: '#e2e8f0',
            sd1: '#2dd4bf',
            sd1Soft: 'rgba(45,212,191,0.16)',
            sd2: '#fbbf24',
            cyan: '#22d3ee',
            cyanFill: 'rgba(34,211,238,0.08)',
            ref: 'rgba(251,191,36,0.75)',
            artifact: 'rgba(244,114,182,0.52)',
            ratioLine: 'rgba(56,189,248,0.78)',
            crosshair: 'rgba(226,232,240,0.22)',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.34)',
            heatLightness: 56
          }
        : {
            grid: 'rgba(15,23,42,0.09)',
            frame: 'rgba(15,23,42,0.18)',
            identity: 'rgba(71,85,105,0.42)',
            text: '#475569',
            textMuted: '#64748b',
            textStrong: '#0f172a',
            sd1: '#0d9488',
            sd1Soft: 'rgba(13,148,136,0.13)',
            sd2: '#b45309',
            cyan: '#0284c7',
            cyanFill: 'rgba(2,132,199,0.08)',
            ref: 'rgba(180,83,9,0.72)',
            artifact: 'rgba(190,24,93,0.50)',
            ratioLine: 'rgba(2,132,199,0.78)',
            crosshair: 'rgba(15,23,42,0.18)',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(15,23,42,0.22)',
            heatLightness: 43
          },
    [isDarkMode]
  );

  const drawRef = useRef({
    stats,
    ext,
    viewMode,
    sd1,
    sd2,
    reference,
    isDarkMode,
    showArtifacts,
    hasLocal,
    plain,
    lens,
    frozen: Boolean(frozenRr),
    linkedPhaseLabel,
    pal
  });
  drawRef.current = {
    stats,
    ext,
    viewMode,
    sd1,
    sd2,
    reference,
    isDarkMode,
    showArtifacts,
    hasLocal,
    plain,
    lens,
    frozen: Boolean(frozenRr),
    linkedPhaseLabel,
    pal
  };

  // ---- Main 60 fps Canvas ----
  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      stats: g,
      ext: ex,
      viewMode: vm,
      sd1: s1,
      sd2: s2,
      reference: base,
      isDarkMode: dark,
      showArtifacts: showArt,
      hasLocal: local,
      plain: pl,
      frozen,
      linkedPhaseLabel: phaseTag,
      pal: P
    } = drawRef.current;

    const effDt = frozen ? 0 : dt;
    ctx.clearRect(0, 0, width, height);

    if (vm === 'MULTILAG_HRVF') {
      const lay = computeMultilagLayout(width, height);
      const { gridRect, lagRect, divider } = lay;
      const cell = gridRect.size / 16;

      // --- PANEL 1: Malik & Sosnowski 16x16 (0.1s) 3D HRVF Density Grid ---
      const gridTitle =
        lay.gridHeaderMaxW < 200
          ? pl
            ? `Spread · ${ex.ready ? `${(ex.hrvf * 100).toFixed(0)}%` : '--'}`
            : `16x16 HRVF · ${ex.ready ? `${(ex.hrvf * 100).toFixed(0)}%` : '--'}`
          : pl
            ? `Pattern Spread (16x16 grid) · ${ex.ready ? `${(ex.hrvf * 100).toFixed(0)}%` : `${g.validCount}/${POINCARE_MIN_EXTENDED_PAIRS}`}`
            : `16x16 HRVF Density · HRVF ${ex.ready ? `${(ex.hrvf * 100).toFixed(0)}%` : `${g.validCount}/${POINCARE_MIN_EXTENDED_PAIRS}`}`;

      ctx.save();
      ctx.beginPath();
      ctx.rect(lay.gridHeaderX - 2, 0, lay.gridHeaderMaxW + 4, lay.gridHeaderY + 6);
      ctx.clip();
      ctx.fillStyle = P.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(gridTitle, lay.gridHeaderX, lay.gridHeaderY);
      ctx.restore();

      const smoothGrid = smoothGridRef.current;
      if (ex.ready && ex.grid16x16.length === 256) {
        for (let i = 0; i < 256; i++) {
          smoothGrid[i] = effDt > 0 ? glide(smoothGrid[i], ex.grid16x16[i], 6.0, effDt) : ex.grid16x16[i];
        }
        for (let r = 0; r < 16; r++) {
          for (let c = 0; c < 16; c++) {
            const val = smoothGrid[r * 16 + c];
            const px = gridRect.x + c * cell;
            const py = gridRect.y + (15 - r) * cell;
            if (val > 0.008) {
              const alpha = Math.min(1, 0.14 + Math.pow(val, 0.65) * 0.86);
              const hue = 192 - val * 152; // cyan -> amber modal peak
              ctx.fillStyle = `hsla(${hue.toFixed(0)}, 84%, ${P.heatLightness}%, ${alpha.toFixed(2)})`;
              ctx.fillRect(px + 0.5, py + 0.5, Math.max(1, cell - 1), Math.max(1, cell - 1));
              if (val > 0.35) {
                ctx.fillStyle = dark
                  ? `rgba(255,255,255,${(val * 0.34).toFixed(2)})`
                  : `rgba(255,255,255,${(val * 0.45).toFixed(2)})`;
                ctx.fillRect(px + 1, py + 1, Math.max(1, cell - 2), 1.5);
              }
            }
          }
        }
      } else {
        ctx.fillStyle = P.textMuted;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          g.pairs.length === 0
            ? pl
              ? 'Waiting for heartbeats...'
              : 'Awaiting RR stream...'
            : pl
              ? `Collecting beats (${g.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})`
              : `Warmup ${g.validCount}/${POINCARE_MIN_EXTENDED_PAIRS} pairs`,
          gridRect.x + gridRect.size / 2,
          gridRect.y + gridRect.size / 2
        );
        ctx.textAlign = 'left';
      }

      // Grid border + identity diagonal
      ctx.strokeStyle = P.frame;
      ctx.lineWidth = 1;
      ctx.strokeRect(gridRect.x, gridRect.y, gridRect.size, gridRect.size);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = P.identity;
      ctx.beginPath();
      ctx.moveTo(gridRect.x, gridRect.y + gridRect.size);
      ctx.lineTo(gridRect.x + gridRect.size, gridRect.y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = P.text;
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        pl ? '0.2s -> beat time -> 1.8s' : '0.2s -> RR_n -> 1.8s',
        gridRect.x + gridRect.size / 2,
        lay.gridFooterY
      );

      // Divider
      ctx.strokeStyle = P.grid;
      ctx.beginPath();
      ctx.moveTo(divider.x1, divider.y1);
      ctx.lineTo(divider.x2, divider.y2);
      ctx.stroke();

      // --- PANEL 2: Multi-Lag (m = 1..8) SD1 / SD2 Superfluid Monotone Spline ---
      const lagTitle =
        lay.lagHeaderMaxW < 210
          ? pl
            ? `Multi-Beat · ${ex.ready ? ex.curvilinearitySlope.toFixed(2) : '--'}`
            : `Lag m=1..8 · ${ex.ready ? ex.curvilinearitySlope.toFixed(2) : '--'}`
          : pl
            ? `Multi-Beat Rhythm (1-8 beats) · curve ${ex.ready ? ex.curvilinearitySlope.toFixed(2) : '--'}`
            : `Multi-Lag SD1/SD2 (m=1..8) · curve ${ex.ready ? ex.curvilinearitySlope.toFixed(2) : '--'}`;

      ctx.save();
      ctx.beginPath();
      ctx.rect(lay.lagHeaderX - 2, lay.lagHeaderY - 12, lay.lagHeaderMaxW + 4, 18);
      ctx.clip();
      ctx.fillStyle = P.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(lagTitle, lay.lagHeaderX, lay.lagHeaderY);
      ctx.restore();

      ctx.strokeStyle = P.frame;
      ctx.strokeRect(lagRect.x, lagRect.y, lagRect.w, lagRect.h);

      const tgt = lagTargetsRef.current;
      const sd1Fluid = lagSd1FluidRef.current;
      const sd2Fluid = lagSd2FluidRef.current;

      if (tgt.ready) {
        if (effDt > 0) {
          sd1Fluid.step(tgt.lags, tgt.sd1, effDt);
          sd2Fluid.step(tgt.lags, tgt.sd2, effDt);
        } else if (!sd1Fluid.ready) {
          sd1Fluid.snap(tgt.lags, tgt.sd1);
          sd2Fluid.snap(tgt.lags, tgt.sd2);
        }

        const rawMax = Math.max(30, sd1Fluid.maxIn(1, 8), sd2Fluid.maxIn(1, 8)) * 1.15;
        const maxMs = sd2Fluid.stepCeiling(rawMax, effDt);
        const nLags = sd1Fluid.values.length;
        const bufs = lagDrawBufRef.current;

        const mapLx = (idx: number) => lagRect.x + (idx / Math.max(1, nLags - 1)) * lagRect.w;
        const mapLy = (v: number) =>
          lagRect.y + lagRect.h - (Math.min(maxMs, Math.max(0, v)) / Math.max(1, maxMs)) * lagRect.h;

        // Horizontal subtle midline grid
        ctx.strokeStyle = P.grid;
        ctx.beginPath();
        const midY = lagRect.y + lagRect.h * 0.5;
        ctx.moveTo(lagRect.x, midY);
        ctx.lineTo(lagRect.x + lagRect.w, midY);
        ctx.stroke();

        for (let i = 0; i < nLags; i++) {
          bufs.xs[i] = mapLx(i);
          bufs.y1[i] = mapLy(sd1Fluid.values[i]);
          bufs.y2[i] = mapLy(sd2Fluid.values[i]);
        }

        // Soft gradient fill beneath SD1 spline
        ctx.save();
        ctx.beginPath();
        ctx.rect(lagRect.x, lagRect.y, lagRect.w, lagRect.h);
        ctx.clip();

        const sd1Grad = ctx.createLinearGradient(0, lagRect.y, 0, lagRect.y + lagRect.h);
        sd1Grad.addColorStop(0, P.sd1Soft);
        sd1Grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sd1Grad;
        ctx.beginPath();
        ctx.moveTo(bufs.xs[0], lagRect.y + lagRect.h);
        traceMonotoneSpline(ctx, bufs.xs, bufs.y1, nLags, true);
        ctx.lineTo(bufs.xs[nLags - 1], lagRect.y + lagRect.h);
        ctx.closePath();
        ctx.fill();

        // SD2 dashed spline
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = P.sd2;
        ctx.lineWidth = 1.8;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, bufs.xs, bufs.y2, nLags);
        ctx.stroke();
        ctx.restore();

        // SD1 solid spline
        ctx.strokeStyle = P.sd1;
        ctx.lineWidth = 2.1;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, bufs.xs, bufs.y1, nLags);
        ctx.stroke();

        // Data nodes
        for (let i = 0; i < nLags; i++) {
          ctx.fillStyle = P.sd2;
          ctx.beginPath();
          ctx.arc(bufs.xs[i], bufs.y2[i], 2.4, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = P.sd1;
          ctx.beginPath();
          ctx.arc(bufs.xs[i], bufs.y1[i], 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Y-axis ticks & X-axis lag labels
        ctx.fillStyle = P.text;
        ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(maxMs)}`, lagRect.x - 5, lagRect.y + 8);
        ctx.fillText('ms', lagRect.x - 5, lagRect.y + lagRect.h * 0.5 + 3);
        ctx.fillText('0', lagRect.x - 5, lagRect.y + lagRect.h);

        ctx.textAlign = 'center';
        for (let i = 0; i < nLags; i++) {
          ctx.fillText(`m${i + 1}`, bufs.xs[i], lagRect.y + lagRect.h + 12);
        }
      } else {
        ctx.fillStyle = P.textMuted;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          g.pairs.length === 0
            ? pl
              ? 'Waiting for heartbeats...'
              : 'Awaiting RR stream...'
            : pl
              ? `Collecting beats (${g.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})`
              : `Awaiting m=1..8 (${g.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})`,
          lagRect.x + lagRect.w / 2,
          lagRect.y + lagRect.h / 2
        );
      }

      // Interactive hover probe for BOTH 16x16 HRVF grid and Multi-Lag splines
      const hover = hoverRef.current;
      if (hover && ex.ready) {
        if (
          hover.x >= gridRect.x &&
          hover.x <= gridRect.x + gridRect.size &&
          hover.y >= gridRect.y &&
          hover.y <= gridRect.y + gridRect.size
        ) {
          const col = Math.max(0, Math.min(15, Math.floor((hover.x - gridRect.x) / cell)));
          const row = Math.max(0, Math.min(15, 15 - Math.floor((hover.y - gridRect.y) / cell)));
          const val = smoothGrid[row * 16 + col];
          const xLo = 200 + col * 100;
          const yLo = 200 + row * 100;

          ctx.strokeStyle = P.textStrong;
          ctx.lineWidth = 1.25;
          ctx.strokeRect(
            gridRect.x + col * cell + 0.5,
            gridRect.y + (15 - row) * cell + 0.5,
            Math.max(1, cell - 1),
            Math.max(1, cell - 1)
          );

          const label = pl
            ? `${xLo}-${xLo + 100} -> ${yLo}-${yLo + 100} ms · ${Math.round(val * 100)}% peak`
            : `Bin ${xLo}-${xLo + 100} x ${yLo}-${yLo + 100} ms · ${(val * 100).toFixed(0)}% peak`;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tw = ctx.measureText(label).width + 12;
          const box = clampBox(hover.x - tw / 2, hover.y - 26, tw, 18, width, height);
          ctx.fillStyle = P.probeBg;
          ctx.fillRect(box.x, box.y, tw, 18);
          ctx.strokeStyle = P.probeBorder;
          ctx.lineWidth = 1;
          ctx.strokeRect(box.x, box.y, tw, 18);
          ctx.fillStyle = P.textStrong;
          ctx.textAlign = 'left';
          ctx.fillText(label, box.x + 6, box.y + 12);
        } else if (
          tgt.ready &&
          hover.x >= lagRect.x &&
          hover.x <= lagRect.x + lagRect.w &&
          hover.y >= lagRect.y &&
          hover.y <= lagRect.y + lagRect.h
        ) {
          const rel = (hover.x - lagRect.x) / Math.max(1, lagRect.w);
          const idx = Math.max(0, Math.min(ex.lags.length - 1, Math.round(rel * (ex.lags.length - 1))));
          const lagEntry = ex.lags[idx];
          const bufs = lagDrawBufRef.current;
          const px = bufs.xs[idx];

          ctx.save();
          ctx.setLineDash([2, 2]);
          ctx.strokeStyle = P.crosshair;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px, lagRect.y);
          ctx.lineTo(px, lagRect.y + lagRect.h);
          ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = P.textStrong;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(px, bufs.y1[idx], 4.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(px, bufs.y2[idx], 4.2, 0, Math.PI * 2);
          ctx.stroke();

          const label = pl
            ? `Lag ${lagEntry.lag} · Flex ${lagEntry.sd1.toFixed(1)} · Range ${lagEntry.sd2.toFixed(1)} ms`
            : `m=${lagEntry.lag} · SD1 ${lagEntry.sd1.toFixed(1)} · SD2 ${lagEntry.sd2.toFixed(1)} ms · SD12 ${lagEntry.sd12.toFixed(2)}`;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tw = ctx.measureText(label).width + 12;
          const box = clampBox(px - tw / 2, lagRect.y + 4, tw, 18, width, height);
          ctx.fillStyle = P.probeBg;
          ctx.fillRect(box.x, box.y, tw, 18);
          ctx.strokeStyle = P.probeBorder;
          ctx.lineWidth = 1;
          ctx.strokeRect(box.x, box.y, tw, 18);
          ctx.fillStyle = P.textStrong;
          ctx.textAlign = 'left';
          ctx.fillText(label, box.x + 6, box.y + 12);
        }
      }

      ctx.textAlign = 'left';
      return;
    }

    // --- CLASSIC LAG-1 RETURN MAP ---
    const view = viewRef.current;
    const ell = ellipseAnimRef.current;
    const padL = 52;
    const padR = 14;
    const padT = 12;
    const padB = 28;
    const size = Math.max(72, Math.min(width - padL - padR, height - padT - padB));
    const originX = Math.floor(padL + (width - padL - padR - size) / 2);
    const originY = Math.floor(padT + (height - padT - padB - size) / 2);

    const { targetCenter, targetHalf } = computeClassicTargetBounds(g.meanRr, s1, s2, base);
    if (!view.init && g.pairs.length >= 3) {
      view.center = targetCenter;
      view.half = targetHalf;
      view.init = true;
    } else if (view.init) {
      view.center = effDt > 0 ? glide(view.center, targetCenter, 1.4, effDt) : view.center;
      view.half = effDt > 0 ? glide(view.half, targetHalf, 1.4, effDt) : view.half;
    }

    const { minRr, maxRr, span, step } = clampClassicViewport(view.center, view.half);
    const mapX = (rr: number) => originX + ((rr - minRr) / span) * size;
    const mapY = (rr: number) => originY + size - ((rr - minRr) / span) * size;
    const inPlot = (px: number, py: number) =>
      px >= originX && px <= originX + size && py >= originY && py <= originY + size;

    // Frame
    ctx.strokeStyle = P.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(originX, originY, size, size);

    // Ticks & grid
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = P.text;
    for (let v = Math.ceil(minRr / step) * step; v <= maxRr; v += step) {
      const gx = mapX(v);
      const gy = mapY(v);
      ctx.strokeStyle = P.grid;
      ctx.beginPath();
      ctx.moveTo(gx, originY);
      ctx.lineTo(gx, originY + size);
      ctx.moveTo(originX, gy);
      ctx.lineTo(originX + size, gy);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillText(`${v}`, gx, originY + size + 12);
      ctx.textAlign = 'right';
      ctx.fillText(`${v}`, originX - 6, gy + 3);
    }

    ctx.textAlign = 'center';
    ctx.fillText(pl ? 'This beat (ms)' : 'RR_n (ms)', originX + size / 2, originY + size + 24);
    ctx.save();
    ctx.translate(12, originY + size / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(pl ? 'Next beat (ms)' : 'RR_{n+1} (ms)', 0, 0);
    ctx.restore();

    // Identity diagonal
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = P.identity;
    ctx.beginPath();
    ctx.moveTo(originX, originY + size);
    ctx.lineTo(originX + size, originY);
    ctx.stroke();
    ctx.restore();

    if (g.pairs.length < 3) {
      ctx.fillStyle = P.textMuted;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        pl ? 'Waiting for a few heartbeats...' : 'Awaiting beat pairs for Poincare return map...',
        originX + size / 2,
        originY + size / 2
      );
      ctx.textAlign = 'left';
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(originX, originY, size, size);
    ctx.clip();

    // Reference baseline ellipse (amber dashed)
    if (base) {
      ctx.save();
      ctx.translate(mapX(base.meanRr), mapY(base.meanRr));
      ctx.rotate(-Math.PI / 4);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = P.ref;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        Math.max(4, ((base.sd2 * POINCARE_ELLIPSE_SCALE) / span) * size),
        Math.max(4, ((base.sd1 * POINCARE_ELLIPSE_SCALE) / span) * size),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    // Smoothly glided live +/-2 SD ellipse
    if (local) {
      if (!ell.init) {
        ell.meanRr = g.meanRr;
        ell.sd1 = s1;
        ell.sd2 = s2;
        ell.init = true;
      } else if (effDt > 0) {
        ell.meanRr = glide(ell.meanRr, g.meanRr, 3.2, effDt);
        ell.sd1 = glide(ell.sd1, s1, 3.2, effDt);
        ell.sd2 = glide(ell.sd2, s2, 3.2, effDt);
      }

      const rx = Math.max(4, ((ell.sd2 * POINCARE_ELLIPSE_SCALE) / span) * size);
      const ry = Math.max(4, ((ell.sd1 * POINCARE_ELLIPSE_SCALE) / span) * size);
      ctx.save();
      ctx.translate(mapX(ell.meanRr), mapY(ell.meanRr));
      ctx.rotate(-Math.PI / 4);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = P.cyanFill;
      ctx.fill();
      ctx.strokeStyle = P.cyan;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Longitudinal SD2 axis
      ctx.strokeStyle = P.sd2;
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.lineTo(rx, 0);
      ctx.stroke();

      // Transverse SD1 axis
      ctx.strokeStyle = P.sd1;
      ctx.beginPath();
      ctx.moveTo(0, -ry);
      ctx.lineTo(0, ry);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle orbital comet filament connecting the last ~20 consecutive clean beats
    const total = g.pairs.length;
    const trailStart = Math.max(1, total - 20);
    for (let i = trailStart; i < total; i++) {
      const prevP = g.pairs[i - 1];
      const curP = g.pairs[i];
      if (!prevP.valid || !curP.valid) continue;
      const frac = (i - trailStart + 1) / Math.max(1, total - trailStart);
      ctx.strokeStyle = dark
        ? `rgba(34,211,238,${(0.05 + frac * 0.22).toFixed(2)})`
        : `rgba(2,132,199,${(0.06 + frac * 0.22).toFixed(2)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(mapX(prevP.x), mapY(prevP.y));
      ctx.lineTo(mapX(curP.x), mapY(curP.y));
      ctx.stroke();
    }

    // Recency-shaded beat cloud; rejected artifacts as faint hollow rings
    for (let i = 0; i < total; i++) {
      const p = g.pairs[i];
      const px = mapX(p.x);
      const py = mapY(p.y);
      if (!inPlot(px, py)) continue;
      if (!p.valid) {
        if (!showArt) continue;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.strokeStyle = P.artifact;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        continue;
      }
      const age = i / Math.max(1, total - 1);
      ctx.beginPath();
      ctx.arc(px, py, 2.35, 0, Math.PI * 2);
      ctx.fillStyle = dark
        ? `rgba(34,211,238,${(0.22 + age * 0.7).toFixed(2)})`
        : `rgba(2,132,199,${(0.24 + age * 0.68).toFixed(2)})`;
      ctx.fill();
    }

    // Latest beat soft gliding halo
    const last = g.pairs[total - 1];
    const tx = mapX(last.x);
    const ty = mapY(last.y);
    if (!Number.isFinite(view.haloX) || !Number.isFinite(view.haloY)) {
      view.haloX = tx;
      view.haloY = ty;
    } else if (effDt > 0) {
      view.haloX = glide(view.haloX, tx, 5.5, effDt);
      view.haloY = glide(view.haloY, ty, 5.5, effDt);
    }
    const grad = ctx.createRadialGradient(view.haloX, view.haloY, 0, view.haloX, view.haloY, 11);
    grad.addColorStop(0, dark ? 'rgba(251,191,36,0.82)' : 'rgba(217,119,6,0.78)');
    grad.addColorStop(0.45, dark ? 'rgba(251,191,36,0.26)' : 'rgba(217,119,6,0.22)');
    grad.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(view.haloX, view.haloY, 11, 0, Math.PI * 2);
    ctx.fill();

    // Linked Breath Pacer phase cue inside upper-left corner of plot
    if (phaseTag) {
      const isExhale = phaseTag.toLowerCase().includes('exhale');
      ctx.fillStyle = isExhale ? P.sd1 : P.sd2;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        pl
          ? `${phaseTag}${isExhale ? ' (slowing)' : ''}`
          : `Pacer: ${phaseTag}`,
        originX + 8,
        originY + 14
      );
    }

    ctx.restore(); // clip

    // Hover crosshair & clamped nearest-pair tooltip
    const hover = hoverRef.current;
    if (hover && inPlot(hover.x, hover.y)) {
      let best = -1;
      let bestD = 15 * 15;
      for (let i = 0; i < total; i++) {
        const p = g.pairs[i];
        if (!p.valid && !showArt) continue;
        const dx = mapX(p.x) - hover.x;
        const dy = mapY(p.y) - hover.y;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      ctx.strokeStyle = P.crosshair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hover.x, originY);
      ctx.lineTo(hover.x, originY + size);
      ctx.moveTo(originX, hover.y);
      ctx.lineTo(originX + size, hover.y);
      ctx.stroke();

      if (best >= 0) {
        const p = g.pairs[best];
        const px = mapX(p.x);
        const py = mapY(p.y);
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.strokeStyle = P.textStrong;
        ctx.stroke();
        const d = p.y - p.x;
        const compact = width < 420;
        const text = compact
          ? `${Math.round(p.x)}->${Math.round(p.y)} ms (${d >= 0 ? '+' : ''}${Math.round(d)})${p.valid ? '' : ' *'}`
          : pl
            ? `This ${Math.round(p.x)} ms · next ${Math.round(p.y)} ms · shift ${d >= 0 ? '+' : ''}${Math.round(d)} ms${p.valid ? '' : ' · glitch'}`
            : `RR_n ${Math.round(p.x)} · RR_{n+1} ${Math.round(p.y)} · dRR ${d >= 0 ? '+' : ''}${Math.round(d)} ms${p.valid ? '' : ' · artifact'}`;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(text).width + 12;
        const desiredY = py - 26 < originY ? py + 10 : py - 26;
        const box = clampBox(px - tw / 2, desiredY, tw, 18, width, height);
        ctx.fillStyle = P.probeBg;
        ctx.fillRect(box.x, box.y, tw, 18);
        ctx.strokeStyle = P.probeBorder;
        ctx.strokeRect(box.x, box.y, tw, 18);
        ctx.fillStyle = P.textStrong;
        ctx.textAlign = 'left';
        ctx.fillText(text, box.x + 6, box.y + 12);
      }
    }
    ctx.textAlign = 'left';
  }, []);

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    hoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerLeave = () => {
    hoverRef.current = null;
  };

  // ---- 60 fps Superfluid Session Trend Strip ----
  const trendRef = useRef({ trend, isDarkMode, plain, pal, sqiGated: quality.sqiGated });
  trendRef.current = { trend, isDarkMode, plain, pal, sqiGated: quality.sqiGated };

  const drawTrend = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { trend: tr, plain: pl, pal: P, sqiGated } = trendRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 8;
    const padR = 8;
    const padT = 20;
    const padB = 7;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(16, height - padT - padB);

    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';

    if (tr.length < 2) {
      ctx.fillStyle = P.textMuted;
      ctx.textAlign = 'center';
      ctx.fillText(
        sqiGated
          ? pl
            ? 'Trend paused while signal settles...'
            : 'Session trend paused during SQI gate...'
          : pl
            ? 'Your flexibility trend builds every 5 seconds...'
            : 'Session trend samples clean SD1 & ratio every 5 s...',
        width / 2,
        height / 2 + 3
      );
      ctx.textAlign = 'left';
      return;
    }

    const buf = trendDrawBufRef.current;
    let rawMax = 24;
    for (let i = 0; i < tr.length; i++) {
      if (tr[i].sd1 > rawMax) rawMax = tr[i].sd1;
    }
    const desiredCeil = rawMax * 1.16;
    if (!(buf.ceiling > 0)) {
      buf.ceiling = desiredCeil;
    } else {
      const rate = desiredCeil > buf.ceiling ? 5.0 : 1.4;
      buf.ceiling = glide(buf.ceiling, desiredCeil, rate, dt);
    }
    const maxSd1 = Math.max(20, buf.ceiling);

    const n = Math.min(TREND_MAX_POINTS, tr.length);
    const offset = TREND_MAX_POINTS - n;
    for (let i = 0; i < n; i++) {
      const pt = tr[tr.length - n + i];
      buf.xs[i] = padL + ((i + offset) / (TREND_MAX_POINTS - 1)) * plotW;
      buf.ySd1[i] = padT + plotH - (Math.min(pt.sd1, maxSd1) / maxSd1) * plotH;
      buf.yRatio[i] = padT + plotH - Math.min(1, Math.max(0, pt.ratio)) * plotH;
    }

    // Subtle baseline divider below top header
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(width - padR, padT);
    ctx.stroke();

    // Soft gradient fill under SD1 spline
    const areaGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    areaGrad.addColorStop(0, P.sd1Soft);
    areaGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = areaGrad;
    ctx.beginPath();
    ctx.moveTo(buf.xs[0], padT + plotH);
    traceMonotoneSpline(ctx, buf.xs, buf.ySd1, n, true);
    ctx.lineTo(buf.xs[n - 1], padT + plotH);
    ctx.closePath();
    ctx.fill();

    // SD1/SD2 ratio dashed spline
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = P.ratioLine;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    traceMonotoneSpline(ctx, buf.xs, buf.yRatio, n);
    ctx.stroke();
    ctx.restore();

    // SD1 solid spline
    ctx.strokeStyle = P.sd1;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    traceMonotoneSpline(ctx, buf.xs, buf.ySd1, n);
    ctx.stroke();

    // Optional hover probe
    const hover = trendHoverRef.current;
    let displayPt = tr[tr.length - 1];
    let ageLabel = '';
    if (hover && hover.x >= padL && hover.x <= width - padR) {
      let bestIdx = n - 1;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const dist = Math.abs(buf.xs[i] - hover.x);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      if (bestDist <= 28) {
        displayPt = tr[tr.length - n + bestIdx];
        const secAgo = Math.max(0, Math.round((tr[tr.length - 1].t - displayPt.t) / 1000));
        ageLabel = secAgo > 0 ? ` (-${secAgo}s)` : ' (now)';

        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = P.crosshair;
        ctx.beginPath();
        ctx.moveTo(buf.xs[bestIdx], padT);
        ctx.lineTo(buf.xs[bestIdx], padT + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = P.sd1;
        ctx.beginPath();
        ctx.arc(buf.xs[bestIdx], buf.ySd1[bestIdx], 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Header strip labels (strictly above padT so zero overlap with curves)
    ctx.fillStyle = P.sd1;
    ctx.textAlign = 'left';
    ctx.fillText(
      `${pl ? 'Flexibility' : 'SD1'} ${displayPt.sd1.toFixed(1)} ms${ageLabel}`,
      padL,
      13
    );
    ctx.fillStyle = P.text;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${pl ? 'flex vs range' : 'SD1/SD2'} ${displayPt.ratio.toFixed(2)}`,
      width - padR,
      13
    );
    ctx.textAlign = 'left';
  }, []);

  const onTrendPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    trendHoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onTrendPointerLeave = () => {
    trendHoverRef.current = null;
  };

  // ---- Derived metrics, provenance & tri-lens copy ----
  const geoProvenance = resolvePoincareProvenance('GEOMETRIC', isConnected, isSimulating);
  const modelProvenance = resolvePoincareProvenance('MODEL', isConnected, isSimulating);
  const exploratoryProvenance = resolvePoincareProvenance('EXPLORATORY', isConnected, isSimulating);

  const dSd1 = reference && hasLocal ? computeBaselineDeltaPct(sd1, reference.sd1) : null;
  const dSd2 = reference && hasLocal ? computeBaselineDeltaPct(sd2, reference.sd2) : null;
  const refName =
    compare === 'rest'
      ? sessionRest
        ? plain
          ? 'session calm ref'
          : 'session reference'
        : plain
          ? 'calm reference'
          : 'rest baseline'
      : plain
        ? 'last time'
        : 'last session';

  const morphInfo = useMemo(
    () => formatEspererMorphology(quality.hasExtended ? ext.espererClass : 'CALIBRATING', lens),
    [quality.hasExtended, ext.espererClass, lens]
  );

  const coachingCue = (() => {
    if (!quality.hasSignal) {
      if (plain) return 'Connect your heart strap or start demo mode to map your heartbeat pattern.';
      return 'Awaiting beat-to-beat RR intervals to plot the Poincare return map.';
    }
    if (quality.sqiGated) {
      if (plain) {
        return 'Noisy beats detected — sit still and check strap fit while recording pauses.';
      }
      return `Artifact rate (${Math.round(quality.effectiveArtifactRate * 100)}%) exceeds 20% clinical gate — trend and baseline recording paused.`;
    }
    if (!hasLocal) {
      if (plain) {
        return `Sit still and breathe normally while clean heartbeats collect (${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS}).`;
      }
      return `Collecting clean beat pairs (${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS}) before fitting the SD1/SD2 ellipse.`;
    }
    if (dSd1 !== null && reference) {
      if (plain) {
        return dSd1 >= 10
          ? `Your beat-to-beat flexibility is ${fmtPct(dSd1)} above your ${refName}. Your calming brake is more active.`
          : dSd1 <= -10
            ? `Flexibility is ${fmtPct(dSd1)} below your ${refName}. Try slower, longer exhales.`
            : `You are right around your ${refName}.`;
      }
      return `SD1 ${sd1.toFixed(1)} ms (${fmtPct(dSd1)}) and SD2 ${sd2.toFixed(1)} ms (${fmtPct(dSd2 ?? 0)}) vs ${refName} (${reference.sd1.toFixed(1)} / ${reference.sd2.toFixed(1)} ms).`;
    }
    if (plain) {
      return sd1 >= 40
        ? 'Wide cloud across the diagonal: your heart is shifting gears freely.'
        : sd1 >= 20
          ? 'Moderate spread. Long, unhurried exhales widen the cloud.'
          : 'Tight cluster. Save a calm reference, then slow your breath and watch it widen.';
    }
    return sd1 >= 40
      ? `Broad transverse SD1 (${sd1.toFixed(1)} ms) across ${stats.validCount} clean pairs indicates strong vagal modulation.`
      : sd1 >= 20
        ? `Moderate transverse dispersion (SD1 ${sd1.toFixed(1)} ms). Longer exhales widen the teal SD1 axis.`
        : `Compact cloud (SD1 ${sd1.toFixed(1)} ms). Save a rest baseline, then lengthen your exhale.`;
  })();

  const artifactPct = quality.localArtifactRate * 100;
  const panelBg = isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  const headerValue = !quality.hasSignal
    ? '--'
    : quality.sqiGated
      ? 'SQI'
      : !hasLocal
        ? `${Math.round(quality.warmupEllipsePct)}`
        : sd1.toFixed(1);
  const headerUnit = !quality.hasSignal
    ? undefined
    : quality.sqiGated
      ? undefined
      : !hasLocal
        ? '% cal'
        : 'ms';
  const headerAccent = quality.sqiGated
    ? '#f59e0b'
    : !hasLocal
      ? '#94a3b8'
      : isDarkMode
        ? '#2dd4bf'
        : '#0d9488';

  const subtitleText = (() => {
    const modeTag = isSimulating ? ' · Demo' : '';
    const frozenTag = frozenRr ? (plain ? ' · Paused' : ' · Frozen') : '';
    if (plain) {
      return `Each dot compares one heartbeat to the next · ${stats.validCount} clean beats${modeTag}${frozenTag}`;
    }
    return `RR_n vs RR_{n+1} · ${stats.validCount} clean pairs${stats.rejectedCount ? ` · ${stats.rejectedCount} rejected` : ''}${modeTag}${frozenTag}`;
  })();

  const targetWarmupCount = viewMode === 'MULTILAG_HRVF' ? POINCARE_MIN_EXTENDED_PAIRS : POINCARE_MIN_ELLIPSE_PAIRS;
  const showWarmupStrip = quality.hasSignal && stats.validCount < targetWarmupCount && !quality.sqiGated;
  const warmupStripPct =
    viewMode === 'MULTILAG_HRVF' ? quality.warmupExtendedPct : quality.warmupEllipsePct;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Heartbeat Pattern Map' : 'Poincare Return Map'}
      subtitle={subtitleText}
      icon={<Crosshair className="w-4 h-4 text-cyan-400" />}
      headerContent={
        <HeaderStatusReadout
          label={L.header}
          value={headerValue}
          unit={headerUnit}
          accentColor={headerAccent}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={plain ? 'Beat Map' : 'Poincare'}
      coachingAccentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
      haloAccentHex="#22d3ee"
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => poincareHarmonicAudio.stop(),
        onPreempt: () => poincareHarmonicAudio.stop(),
        profileLabel: plain
          ? 'Heartbeat Flexibility Tone (174 Hz)'
          : 'Poincare SD1/SD2 Convergent Triad (174 Hz)',
        tuningSummary: hasLocal
          ? `SD1 ${sd1.toFixed(1)} ms · Ratio ${ratio.toFixed(2)}`
          : 'Warming up'
      }}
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
        {/* SQI Protection Banner (pauses trend & baseline persistence on >20% artifacts or rejected epoch) */}
        {quality.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words min-w-0">
              {plain
                ? 'Signal noise detected — sit still and check strap fit. Trend & calm reference saving are paused until beats settle.'
                : 'SQI gate active (>20% beat artifacts or epoch rejected) — session trend & baseline persistence paused until clean NN intervals return.'}
            </span>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {quality.effectiveArtifactRate > 0
                ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts`
                : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Signal Freshness Notice (beats stalled > 8 s while unfrozen) */}
        {quality.isStale && !quality.sqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            <span className="leading-snug break-words min-w-0">
              {plain
                ? 'No new heartbeat received recently — holding last map and pausing trend updates.'
                : 'Beat stream paused (>8 s since last RR interval) — trend & baseline saving suspended.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">Stale</span>
          </div>
        )}

        {/* Transient status notice (audio mute guard or hardware/demo baseline save feedback) */}
        {statusNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              statusNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-950/20 text-cyan-200'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-900'
            }`}
          >
            <span className="leading-snug break-words min-w-0">{statusNotice.text}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Layer 2 Action Strip 1: View Mode, Beat Window, Artifacts & Freeze */}
        <ModuleActionStrip
          left={
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <ActionSegmentedControl<PoincareViewMode>
                ariaLabel="Poincare display mode"
                options={[
                  { value: 'MULTILAG_HRVF', label: L.viewMulti },
                  { value: 'CLASSIC', label: L.viewClassic }
                ]}
                value={viewMode}
                onChange={setViewMode}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<TrailWindow>
                ariaLabel="Poincare beat window"
                options={[
                  { value: 30, label: '30 beats' },
                  { value: 60, label: '60 beats' },
                  { value: 120, label: '120 beats' }
                ]}
                value={trailWindow}
                onChange={setTrailWindow}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </div>
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {viewMode === 'CLASSIC' && (
                <ActionToggleButton
                  active={showArtifacts}
                  onClick={() => setShowArtifacts(v => !v)}
                  icon={showArtifacts ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  label={plain ? 'Glitches' : 'Artifacts'}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  title={
                    plain
                      ? 'Show skipped glitchy beats as faint rings'
                      : 'Show rejected (ectopic / out-of-range) beat pairs as faint rings'
                  }
                />
              )}
              <ActionToggleButton
                active={Boolean(frozenRr)}
                onClick={toggleFreeze}
                icon={frozenRr ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenRr ? 'Resume' : plain ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </div>
          }
        />

        {/* Layer 2 Action Strip 2: Baseline Compare, Save Baseline & Single Unified Breath Pacer Link */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl<CompareMode>
              ariaLabel="Compare against baseline"
              options={[
                { value: 'off', label: 'No compare' },
                {
                  value: 'rest',
                  label: activeRestBaseline
                    ? sessionRest
                      ? plain
                        ? 'Calm ref (session)'
                        : 'Rest (session)'
                      : plain
                        ? 'Calm ref'
                        : 'Rest'
                    : plain
                      ? 'Calm ref (none)'
                      : 'Rest (none)'
                },
                {
                  value: 'last',
                  label: savedBaselines.last
                    ? plain
                      ? 'Last time'
                      : 'Last session'
                    : plain
                      ? 'Last (none)'
                      : 'Last (none)'
                }
              ]}
              value={compare}
              onChange={setCompare}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {(canStartLinkedPacer || linkedPacerRunning) && (
                <ActionToggleButton
                  active={linkedPacerRunning}
                  onClick={handleBreathLinkToggle}
                  icon={linkedPacerRunning ? <Square className="w-3 h-3" /> : <Wind className="w-3.5 h-3.5" />}
                  label={
                    linkedPacerRunning
                      ? `${linkedPhaseLabel ?? 'Pacer'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''} · Stop`
                      : plain
                        ? 'Pace 6/min'
                        : 'Pace 6.0/m'
                  }
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  title={
                    linkedPacerRunning
                      ? 'Stop the unified central Breath Pacer'
                      : 'Start the unified central Breath Pacer at 6.0 breaths/min (42/58 exhale bias) to widen SD1'
                  }
                />
              )}
              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`text-[11px] font-medium px-1.5 py-1 hover:underline shrink-0 ${subtleText}`}
                >
                  {plain ? 'Breath Guide ->' : 'Breath Studio ->'}
                </button>
              )}
              <ActionToggleButton
                active={confirmOverwrite}
                onClick={handleSaveRest}
                icon={<Bookmark className="w-3.5 h-3.5" />}
                label={
                  confirmOverwrite
                    ? 'Tap again to overwrite'
                    : activeRestBaseline
                      ? plain
                        ? 'Update calm ref'
                        : 'Update rest'
                      : plain
                        ? 'Save calm ref'
                        : 'Save rest baseline'
                }
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!quality.canSaveBaseline}
                title={
                  quality.sqiGated
                    ? 'Disabled while SQI artifact gate is active'
                    : !hasLocal
                      ? `Collect at least ${POINCARE_MIN_ELLIPSE_PAIRS} clean pairs first`
                      : quality.canPersistHardware
                        ? plain
                          ? 'Save this as your calm reference on this device'
                          : 'Save the current ellipse as your resting hardware baseline'
                        : 'Demo / offline: sets a temporary in-memory comparison only (never saved to device)'
                }
              />
            </div>
          }
        />

        {/* Warmup Progress Strip (no misleading zeros during initial beat collection) */}
        {showWarmupStrip && (
          <div className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${panelBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={isDarkMode ? 'text-slate-200 font-medium' : 'text-slate-800 font-medium'}>
                {!hasLocal
                  ? plain
                    ? `Collecting clean heartbeats (${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS})`
                    : `Warming up SD1/SD2 ellipse (${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS} clean pairs)`
                  : plain
                    ? `Refining full density & rhythm map (${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})`
                    : `Warming up 16x16 HRVF & Multi-Lag m=1..8 (${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS} clean pairs)`}
              </span>
              <span className={`font-mono text-[10px] tabular-nums ${subtleText}`}>
                {Math.round(warmupStripPct)}%
              </span>
            </div>
            <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, warmupStripPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Primary 60 fps Return Map / Multi-Lag & HRVF Canvas */}
        <div
          className={`w-full h-80 sm:h-72 rounded-xl border overflow-hidden cursor-crosshair ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              viewMode === 'MULTILAG_HRVF'
                ? '16x16 HRVF density heatmap and multi-lag m=1..8 SD1 and SD2 curves'
                : 'Poincare RR_n versus RR_n+1 return map with SD1 and SD2 ellipse'
            }
          />
        </div>

        {/* Context-Accurate Legend matching the Active View Mode */}
        <div
          className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] ${plain ? '' : 'font-mono'} ${subtleText} -mt-1.5`}
        >
          {viewMode === 'MULTILAG_HRVF' ? (
            <>
              <span>
                <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>●</span>{' '}
                {plain ? 'lower density' : 'low-density bin'}
              </span>
              <span>
                <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>●</span>{' '}
                {plain ? 'most common beats' : 'modal 3x3 peak'}
              </span>
              <span>
                <span className={isDarkMode ? 'text-teal-400' : 'text-teal-700'}>—</span>{' '}
                {plain ? 'Flexibility (SD1)' : 'SD1 (m=1..8)'}
              </span>
              <span>
                <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>- -</span>{' '}
                {plain ? 'Slow range (SD2)' : 'SD2 (m=1..8)'}
              </span>
            </>
          ) : (
            <>
              <span>
                <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>●</span>{' '}
                {plain ? 'heartbeats' : 'clean beats'}
              </span>
              {showArtifacts && (
                <span>
                  <span className={isDarkMode ? 'text-pink-400' : 'text-rose-700'}>○</span>{' '}
                  {plain ? 'glitches' : 'artifacts'} ({artifactPct.toFixed(0)}%)
                </span>
              )}
              <span>
                <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>●</span>{' '}
                {plain ? 'newest beat' : 'latest'}
              </span>
              {reference && (
                <span>
                  <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>- -</span> {refName}
                </span>
              )}
              <span>{plain ? 'oval = your usual spread' : 'ellipse +/-2 SD'}</span>
            </>
          )}
        </div>

        {/* 60 fps Superfluid Session Trend Strip with Interactive Hover Probe */}
        <div
          className={`w-full h-20 rounded-lg border overflow-hidden cursor-crosshair ${panelBg}`}
          onPointerMove={onTrendPointerMove}
          onPointerLeave={onTrendPointerLeave}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={drawTrend}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Session trend of SD1 and SD1/SD2 ratio over time"
          />
        </div>

        {/* Primary 4 Telemetry Cards with Honest Provenance Badges */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label={L.sd1}
            value={hasLocal ? sd1.toFixed(1) : '--'}
            unit={hasLocal ? 'ms' : undefined}
            provenance={geoProvenance}
            sublabel={
              !hasLocal
                ? `Collecting ${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS} pairs`
                : dSd1 !== null
                  ? `${fmtPct(dSd1)} vs ${refName}`
                  : plain
                    ? 'How easily your heart adjusts'
                    : 'Transverse · Vagal'
            }
            accentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.sd2}
            value={hasLocal ? sd2.toFixed(1) : '--'}
            unit={hasLocal ? 'ms' : undefined}
            provenance={geoProvenance}
            sublabel={
              !hasLocal
                ? `Collecting ${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS} pairs`
                : dSd2 !== null
                  ? `${fmtPct(dSd2)} vs ${refName}`
                  : plain
                    ? 'Overall swing range'
                    : 'Longitudinal · Overall'
            }
            accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.ratio}
            value={hasLocal ? ratio.toFixed(2) : '--'}
            provenance={geoProvenance}
            sublabel={plain ? 'Higher = more relaxed' : 'Autonomic balance'}
            accentColor={isDarkMode ? '#22d3ee' : '#0284c7'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.cvi}
            value={hasLocal && cvi > 0 ? cvi.toFixed(2) : '--'}
            provenance={modelProvenance}
            sublabel={
              plain
                ? `Stress index ${hasLocal && csi > 0 ? csi.toFixed(2) : '--'}`
                : `CSI ${hasLocal && csi > 0 ? csi.toFixed(2) : '--'}`
            }
            tooltip="Toichi Cardiac Vagal Index: log10(16 * SD1 * SD2), paired with Sympathetic Index CSI = SD2 / SD1."
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Multi-Lag Curvilinearity, 3D HRVF & Esperer 10-Class Morphology (Full Tri-Lens Parity) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label={L.morph}
            value={quality.hasExtended ? morphInfo.label : '--'}
            provenance={modelProvenance}
            sublabel={
              quality.hasExtended
                ? morphInfo.description
                : `Collecting ${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS} pairs`
            }
            accentColor={isDarkMode ? '#38bdf8' : '#0369a1'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.hrvf}
            value={quality.hasExtended ? (ext.hrvf * 100).toFixed(1) : '--'}
            unit={quality.hasExtended ? '%' : undefined}
            provenance={geoProvenance}
            sublabel={
              quality.hasExtended
                ? plain
                  ? 'Beats outside the tightest cluster'
                  : '16x16 (0.1s) 3D density'
                : `Warming up (${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})`
            }
            accentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.curve}
            value={quality.hasExtended ? ext.curvilinearitySlope.toFixed(2) : '--'}
            provenance={modelProvenance}
            sublabel={
              !quality.hasExtended
                ? `Warming up (${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})`
                : ext.curvilinearitySlope < 0.08
                  ? plain
                    ? 'Flat (stiff rhythm)'
                    : 'flattened (uncoupled)'
                  : plain
                    ? 'Curved (flexible rhythm)'
                    : 'healthy curved memory'
            }
            accentColor={
              !quality.hasExtended
                ? undefined
                : ext.curvilinearitySlope < 0.08
                  ? isDarkMode
                    ? '#fbbf24'
                    : '#b45309'
                  : isDarkMode
                    ? '#22d3ee'
                    : '#0284c7'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.sd12}
            value={
              quality.hasExtended && ext.lags.length >= 8
                ? `${ext.lags[0].sd12.toFixed(2)} -> ${ext.lags[7].sd12.toFixed(2)}`
                : '--'
            }
            provenance={geoProvenance}
            sublabel={plain ? 'Flexibility across 1 to 8 beats' : 'multi-lag aspect ratio'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Empirical + Frontier Heart-Rate Asymmetry & Phase-Space Area Panel (Zero Chart Duplication) */}
        {lens !== 'INTUITIVE' && (
          <div className={`rounded-lg border p-3 flex flex-col gap-3 min-w-0 ${panelBg}`}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
              <MetricReadout
                label="Guzik GI (HRA)"
                value={enrichment.guzikGi !== null ? enrichment.guzikGi.toFixed(0) : '--'}
                unit={enrichment.guzikGi !== null ? '%' : undefined}
                provenance={geoProvenance}
                sublabel={
                  enrichment.hraDefined
                    ? 'Deceleration share · ~50% symmetric'
                    : `Needs ${POINCARE_MIN_ELLIPSE_PAIRS}+ non-flat pairs`
                }
                tooltip="Share of off-identity squared distance from beats that lengthen (above the identity line). Healthy rest often exceeds 50%."
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Porta PI (HRA)"
                value={enrichment.portaPi !== null ? enrichment.portaPi.toFixed(0) : '--'}
                unit={enrichment.portaPi !== null ? '%' : undefined}
                provenance={geoProvenance}
                sublabel={
                  enrichment.hraDefined
                    ? 'Acceleration count share'
                    : `Needs ${POINCARE_MIN_ELLIPSE_PAIRS}+ non-flat pairs`
                }
                tooltip="Percentage of off-identity beat pairs below the identity line (beats that shorten)."
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Ehlers EI (Skew)"
                value={enrichment.ehlersEi !== null ? enrichment.ehlersEi.toFixed(2) : '--'}
                provenance={exploratoryProvenance}
                sublabel={
                  enrichment.asymmetryBias === 'DECELERATION'
                    ? 'Deceleration-dominant'
                    : enrichment.asymmetryBias === 'ACCELERATION'
                      ? 'Acceleration-dominant'
                      : enrichment.asymmetryBias === 'SYMMETRIC'
                        ? 'Near-symmetric delta-RR'
                        : 'Awaiting asymmetry spread'
                }
                tooltip="Third-moment skewness of beat-to-beat delta-RR intervals characterizing temporal irreversibility."
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Ellipse Area (S)"
                value={hasLocal && enrichment.ellipseAreaMs2 > 0 ? enrichment.ellipseAreaMs2.toFixed(0) : '--'}
                unit={hasLocal && enrichment.ellipseAreaMs2 > 0 ? 'ms^2' : undefined}
                provenance={geoProvenance}
                sublabel="pi * SD1 * SD2 phase footprint"
                isDarkMode={isDarkMode}
              />
            </div>

            {/* Compact HRA Symmetry Balance Bar (non-duplicated phase asymmetry gauge) */}
            <div className="flex flex-col gap-1 min-w-0">
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono ${subtleText}`}>
                <span>Acceleration (below line)</span>
                <span>
                  {enrichment.guzikGi !== null
                    ? `Guzik GI ${enrichment.guzikGi.toFixed(1)}% · ${enrichment.offIdentityCount} off-diagonal pairs`
                    : 'Collecting off-diagonal pairs for HRA balance'}
                </span>
                <span>Deceleration (above line)</span>
              </div>
              <div className={`relative h-2 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-400/70 z-10"
                  aria-hidden="true"
                />
                {enrichment.guzikGi !== null && (
                  <div
                    className={`h-full transition-all duration-500 ${isDarkMode ? 'bg-teal-400/75' : 'bg-teal-600/75'}`}
                    style={{ width: `${Math.max(2, Math.min(98, enrichment.guzikGi))}%` }}
                  />
                )}
              </div>
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Multi-Lag Poincare (m=1..8), 3D HRVF & Esperer Morphology"
          classicalBody="Extending lag-1 Brennan ellipses across lags m = 1..8 reveals autonomic curvilinearity — healthy vagal-baroreflex coupling curves SD1/SD2 across lags, whereas uncoupled rhythms flatten. The 16x16 (0.1 s) 3D density grid computes Malik & Sosnowski's HRV Fraction (HRVF), and Esperer's 10-class taxonomy classifies scatter geometry (Comet, Torpedo, Fan, Island, Side-Lobe, etc.) to distinguish healthy respiratory modulation from ectopy."
          classicalFormula="SD1(m) = SD((RR_{n+m} - RR_n)/sqrt(2)) · S = pi * SD1 * SD2 · HRVF = 1 - (3x3 modal peak / N)"
          frontierTitle="Phase-Space Elasticity & Heart-Rate Asymmetry"
          frontierBody="Accelerations and decelerations are not mirror images: Guzik's index measures how much of the off-diagonal variance comes from lengthening beats, Porta's index counts shortening beats, and Ehlers' skewness quantifies time-irreversibility. Multi-lag curvilinearity maps how beat-to-beat vagal memory unfolds into slower baroreflex orbital motion."
          frontierCitation="Brennan (2001) · Malik & Sosnowski · Esperer (2008) · Guzik (2006) · Porta (2008) · Ehlers (1998)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
