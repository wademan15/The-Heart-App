import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  Grid,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  Wind
} from 'lucide-react';
import type { BreathPhase, RQAMetrics } from '../../types';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionRangeControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import {
  CELL,
  RQA_KUBIOS_DEFAULTS,
  RqaResult,
  RqaSettings,
  RQA_SURROGATE_COUNT,
  classifyRqa,
  computeRqa,
  computeSurrogates,
  rqaMinBeats,
  rqaStateBeats,
  sanitizeSettings
} from '../../services/rqaEngine';
import { reconstructBeatsKamath } from '../../services/beatReconstruction';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { recurrenceAudio } from '../../services/recurrenceAudio';
import {
  RECURRENCE_REFRESH_MS,
  RECURRENCE_SETTINGS_STORAGE_KEY,
  RECURRENCE_SIGNAL_STALE_MS,
  RECURRENCE_TRAPPING_THRESHOLD,
  RECURRENCE_TREND_MAX_POINTS,
  RECURRENCE_TREND_SPAN_MS,
  RECURRENCE_WARMUP_POLL_MS,
  buildRecurrenceCsv,
  clampCanvasBox,
  clearRecurrenceBaseline,
  computeMatrixViewport,
  computeRecurrenceBaselineDelta,
  computeRecurrenceEnrichment,
  detectRrSeriesTransition,
  evaluateRecurrenceQuality,
  formatRqaState,
  persistRecurrenceBaseline,
  readRecurrenceBaseline,
  resolveEffectiveRqaState,
  resolveRecurrenceProvenance,
  settingsSignature
} from '../../services/recurrenceDsp';
import type {
  RecurrenceHardwareBaseline,
  RecurrenceTrendPoint,
  RrBufferFingerprint
} from '../../services/recurrenceDsp';
import { RecurrenceIntuitiveBento } from './recurrence/RecurrenceIntuitiveBento';
import { RecurrenceEmpiricalBento } from './recurrence/RecurrenceEmpiricalBento';
import { computeRecurrenceIntuitiveSummary } from './recurrence/recurrenceIntuitiveCanvas';

interface RecurrenceModuleProps {
  id: string;
  index: number;
  metrics: RQAMetrics;
  /** Optional Gold Standard telemetry & hardware status props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  hasNativeRr?: boolean;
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

type RqaFilter = 'ALL' | 'DET' | 'LAM';

const EMPTY_SERIES: number[] = [];
const RESONANCE_PACE_BPM = 6.0;
const RESONANCE_INHALE_FRAC = 0.42;

const BITMAP_PALETTE = {
  dark: {
    diag: [34, 211, 238] as const,
    vert: [251, 191, 36] as const,
    both: [74, 222, 128] as const,
    iso: [100, 116, 139] as const,
    excl: [26, 36, 54] as const,
    bg: [5, 8, 15] as const
  },
  light: {
    diag: [8, 145, 178] as const,
    vert: [217, 119, 6] as const,
    both: [5, 150, 105] as const,
    iso: [148, 163, 184] as const,
    excl: [226, 232, 240] as const,
    bg: [248, 250, 252] as const
  }
};

const loadSettings = (): RqaSettings => {
  try {
    const raw = window.localStorage.getItem(RECURRENCE_SETTINGS_STORAGE_KEY);
    if (raw) return sanitizeSettings(JSON.parse(raw));
  } catch {
    /* storage unavailable */
  }
  return { ...RQA_KUBIOS_DEFAULTS };
};

const saveSettings = (s: RqaSettings) => {
  try {
    window.localStorage.setItem(RECURRENCE_SETTINGS_STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
};

const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const keyOf = (x: number[]) =>
  `${x.length}:${x[0] ?? 0}:${x[x.length >> 1] ?? 0}:${x[x.length - 3] ?? 0}:${x[x.length - 2] ?? 0}:${x[x.length - 1] ?? 0}`;

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

const fmtDeltaPp = (d: number) => `${d >= 0 ? '+' : ''}${d.toFixed(1)} pp vs rest`;

/** Build an n x n offscreen bitmap of the classified matrix (origin bottom-left, Eckmann convention). */
function buildMatrixBitmap(
  r: RqaResult,
  filter: RqaFilter,
  dark: boolean
): HTMLCanvasElement | null {
  if (!r.ok || !r.cells || typeof document === 'undefined') return null;
  const n = r.n;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(n, n);
  const pal = dark ? BITMAP_PALETTE.dark : BITMAP_PALETTE.light;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const cls = r.cells[i * n + j];
      let col: readonly number[] = pal.bg;
      if (cls === CELL.EXCLUDED) col = pal.excl;
      else if (cls === CELL.DIAGONAL) col = filter === 'LAM' ? pal.bg : pal.diag;
      else if (cls === CELL.VERTICAL) col = filter === 'DET' ? pal.bg : pal.vert;
      else if (cls === CELL.BOTH) {
        col = filter === 'DET' ? pal.diag : filter === 'LAM' ? pal.vert : pal.both;
      } else if (cls === CELL.ISOLATED) col = filter === 'ALL' ? pal.iso : pal.bg;

      const px = i;
      const py = n - 1 - j;
      const o = (py * n + px) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Recurrence Quantification Analysis (RQA).
 * Time-delay embedded RR recurrence plot with diagonal (DET) and vertical (LAM)
 * line classification, shuffle-surrogate significance, 60 fps fluid rendering,
 * warmup/SQI gating, unified breath pacer linkage, opt-in native harmonic audio,
 * hardware-only baseline persistence, provenance badges, and Tri-Lens parity.
 */
export const RecurrenceModule: React.FC<RecurrenceModuleProps> = ({
  id,
  index,
  metrics,
  epochRejected = false,
  artifactRate = 0,
  isConnected = false,
  isSimulating = false,
  hasNativeRr,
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

  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';

  // Single unified central Breath Pacer linkage (never runs an internal duplicate clock)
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
  const canStartLinkedPacer = Boolean(onSetPacerRate || bridgeSnap?.onSetRateBpm);
  const hasChestResp =
    typeof chestRespBpm === 'number' &&
    Number.isFinite(chestRespBpm) &&
    chestRespBpm >= 3 &&
    chestRespBpm <= 30;

  const [filterMode, setFilterMode] = useState<RqaFilter>('ALL');
  const [settings, setSettingsState] = useState<RqaSettings>(loadSettings);
  const effectiveSettings: RqaSettings = isIntuitive ? RQA_KUBIOS_DEFAULTS : settings;
  const isDerivedRr = Boolean(isConnected && !isSimulating && hasNativeRr === false);
  const [showSettings, setShowSettings] = useState(false);
  const [frozenSeries, setFrozenSeries] = useState<number[] | null>(null);
  const [hover, setHover] = useState<{ i: number; j: number } | null>(null);
  const [trend, setTrend] = useState<RecurrenceTrendPoint[]>([]);
  const [isSignalStale, setIsSignalStale] = useState(false);

  // Saved resting baseline (read-only load on mount; writes strictly gated to real connected hardware)
  const [savedBaseline, setSavedBaseline] = useState<RecurrenceHardwareBaseline | null>(() =>
    readRecurrenceBaseline()
  );
  // Temporary in-memory reference when simulating or disconnected (never touches localStorage)
  const [sessionBaseline, setSessionBaseline] = useState<RecurrenceHardwareBaseline | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'cyan' | 'amber' } | null>(
    null
  );
  const [audioActive, setAudioActive] = useState<boolean>(() => recurrenceAudio.isActive());

  const noticeTimerRef = useRef<number | null>(null);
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

  const setSettings = useCallback((patch: Partial<RqaSettings>) => {
    setSettingsState(prev => {
      const next = sanitizeSettings({ ...prev, ...patch });
      saveSettings(next);
      return next;
    });
  }, []);

  const resetSettings = () => {
    const d = { ...RQA_KUBIOS_DEFAULTS };
    saveSettings(d);
    setSettingsState(d);
  };

  // Keep native audio UI strictly synced with AudioArbiter & Master Mute
  useEffect(() => recurrenceAudio.subscribe(setAudioActive), []);

  // Pause & suspend native audio whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      recurrenceAudio.stop();
    } else if (isHidden) {
      recurrenceAudio.onUnmount();
    }
    return () => {
      recurrenceAudio.onUnmount();
    };
  }, [isHidden, isPowered]);

  // --- Series tracking: immediate empty/reset cleanup + calm 5 s live refresh ---
  const incomingSeries = metrics?.series ?? EMPTY_SERIES;
  const liveRef = useRef<number[]>(incomingSeries);
  liveRef.current = incomingSeries;

  const [sampledSeries, setSampledSeries] = useState<number[]>(() => incomingSeries);
  const sampledSeriesRef = useRef(sampledSeries);
  sampledSeriesRef.current = sampledSeries;

  // Canvas & hover refs declared early so buffer-reset effect can clear stale bitmap caches
  const hoverCellRef = useRef<{ i: number; j: number } | null>(null);
  const trendHoverXRef = useRef<number | null>(null);
  const curBitmapRef = useRef<HTMLCanvasElement | null>(null);
  const prevBitmapRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapFadeRef = useRef<number>(1);

  // Ensure a temporary demo/offline in-memory reference never carries over onto live sensor hardware
  useEffect(() => {
    if (isConnected && !isSimulating) {
      setSessionBaseline(null);
    }
  }, [isConnected, isSimulating]);

  useEffect(() => {
    const { transition, fingerprint } = detectRrSeriesTransition(
      prevFingerprintRef.current,
      incomingSeries
    );
    prevFingerprintRef.current = fingerprint;

    if (transition === 'EMPTY') {
      lastBeatAtRef.current = 0;
      setIsSignalStale(false);
      setSampledSeries(EMPTY_SERIES);
      setFrozenSeries(null);
      setSessionBaseline(null);
      setTrend([]);
      setHover(null);
      hoverCellRef.current = null;
      trendHoverXRef.current = null;
      curBitmapRef.current = null;
      prevBitmapRef.current = null;
      bitmapFadeRef.current = 1;
      return;
    }

    if (transition === 'RESET') {
      lastBeatAtRef.current = Date.now();
      setIsSignalStale(false);
      setSampledSeries(incomingSeries.slice());
      setFrozenSeries(null);
      setSessionBaseline(null);
      setTrend([]);
      setHover(null);
      hoverCellRef.current = null;
      trendHoverXRef.current = null;
      curBitmapRef.current = null;
      prevBitmapRef.current = null;
      bitmapFadeRef.current = 1;
      return;
    }

    if (transition === 'NEW_BEAT') {
      lastBeatAtRef.current = Date.now();
      setIsSignalStale(false);
      if (sampledSeriesRef.current.length === 0) {
        setSampledSeries(incomingSeries.slice());
      }
    }
  }, [incomingSeries]);

  const series = frozenSeries || sampledSeries;
  const seriesKey = keyOf(series);
  const activeSettingsSig = useMemo(() => settingsSignature(effectiveSettings), [effectiveSettings]);
  const seriesRef = useRef(series);
  seriesRef.current = series;

  // Cached per-snapshot RQA & Kamath sanitation (NEVER executed inside 60 fps draw loops)
  const analysis = useMemo(() => {
    const raw = seriesRef.current;
    if (raw.length === 0) {
      return {
        result: computeRqa(EMPTY_SERIES, effectiveSettings, { withCells: true }),
        localEpochRejected: false,
        localValidEpochPct: 100
      };
    }
    const rec = raw.length >= 5 ? reconstructBeatsKamath(raw) : null;
    const clean = rec ? rec.nnIntervals : raw;
    return {
      result: computeRqa(clean, effectiveSettings, { withCells: true }),
      localEpochRejected: rec ? rec.epochRejected : false,
      localValidEpochPct: rec ? rec.validEpochPct : 100
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesKey, activeSettingsSig]);

  const result = analysis.result;
  const surrogate = useMemo(() => computeSurrogates(result, effectiveSettings), [result, effectiveSettings]);
  const rawState = useMemo(() => classifyRqa(result, surrogate), [result, surrogate]);
  const enrichment = useMemo(() => computeRecurrenceEnrichment(result, surrogate), [result, surrogate]);

  const minBeats = rqaMinBeats(effectiveSettings);
  const stateBeats = rqaStateBeats(effectiveSettings);

  const quality = useMemo(
    () =>
      evaluateRecurrenceQuality({
        rawLength: series.length,
        cleanBeats: result.beats,
        minBeats,
        stateBeats,
        windowBeats: effectiveSettings.window,
        resultOk: result.ok,
        surrogateOk: surrogate.ok,
        vectors: result.n,
        localEpochRejected: analysis.localEpochRejected,
        localValidEpochPct: analysis.localValidEpochPct,
        externalEpochRejected: epochRejected,
        externalArtifactRate: artifactRate,
        isConnected,
        isSimulating,
        isFrozen: Boolean(frozenSeries),
        lastBeatAtMs: lastBeatAtRef.current,
        nowMs: isSignalStale
          ? lastBeatAtRef.current + RECURRENCE_SIGNAL_STALE_MS + 1
          : Date.now()
      }),
    [
      series.length,
      result.beats,
      result.ok,
      result.n,
      minBeats,
      stateBeats,
      settings.window,
      surrogate.ok,
      analysis.localEpochRejected,
      analysis.localValidEpochPct,
      epochRejected,
      artifactRate,
      isConnected,
      isSimulating,
      frozenSeries,
      isSignalStale
    ]
  );

  // Pull live stream every 1 s during warmup, then calm 5 s cadence once matrix is live; pause when hidden/off/frozen
  const pollIntervalMs = result.ok ? RECURRENCE_REFRESH_MS : RECURRENCE_WARMUP_POLL_MS;
  useEffect(() => {
    if (!isPowered || isHidden || frozenSeries) return;
    const pull = () => {
      const next = liveRef.current;
      setSampledSeries(prev => (keyOf(prev) === keyOf(next) ? prev : next));
    };
    pull();
    const timer = window.setInterval(pull, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [isPowered, isHidden, frozenSeries, pollIntervalMs]);

  // Signal freshness watchdog (paused when hidden, powered off, or frozen)
  useEffect(() => {
    if (!isPowered || isHidden || frozenSeries) return;
    const timer = window.setInterval(() => {
      const stale =
        liveRef.current.length > 0 &&
        lastBeatAtRef.current > 0 &&
        Date.now() - lastBeatAtRef.current > RECURRENCE_SIGNAL_STALE_MS;
      setIsSignalStale(prev => (prev === stale ? prev : stale));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPowered, isHidden, frozenSeries]);

  const effectiveState = resolveEffectiveRqaState(rawState, quality.sqiGated, result.ok);
  const stateVisual = formatRqaState(effectiveState, lens, isDarkMode);
  const accent = stateVisual.accent;
  const stateLabel = stateVisual.label;

  // Feed live RQA telemetry into opt-in native audio engine when active
  useEffect(() => {
    if (!audioActive) return;
    recurrenceAudio.update({
      state: effectiveState,
      det: result.det,
      lam: result.lam,
      trapping: enrichment.trappingIndex,
      surrogateSignificant: enrichment.surrogateSignificant,
      ready: result.ok,
      sqiGated: quality.sqiGated,
      stale: quality.isStale
    });
  }, [
    audioActive,
    effectiveState,
    result.det,
    result.lam,
    result.ok,
    enrichment.trappingIndex,
    enrichment.surrogateSignificant,
    quality.sqiGated,
    quality.isStale
  ]);

  // Clear trend when settings change, since values are not comparable across settings
  useEffect(() => {
    setTrend([]);
  }, [activeSettingsSig]);

  // Sample the 5-minute trend only on clean, fresh, unfrozen, visible updates
  useEffect(() => {
    if (!quality.canRecordTrend || !isPowered || isHidden) return;
    const now = Date.now();
    setTrend(prev => {
      const last = prev[prev.length - 1];
      if (last && now - last.t < RECURRENCE_REFRESH_MS * 0.8) return prev;
      const next = [...prev, { t: now, det: result.det, lam: result.lam, rec: result.rec }].filter(
        p => now - p.t <= RECURRENCE_TREND_SPAN_MS
      );
      return next.length > RECURRENCE_TREND_MAX_POINTS
        ? next.slice(-RECURRENCE_TREND_MAX_POINTS)
        : next;
    });
  }, [result, quality.canRecordTrend, isPowered, isHidden]);

  // Precompute n x n matrix bitmap outside the 60 fps draw loop
  const bitmap = useMemo(
    () => buildMatrixBitmap(result, filterMode, isDarkMode),
    [result, filterMode, isDarkMode]
  );

  // Smooth crossfade bookkeeping whenever a new offscreen bitmap arrives
  useEffect(() => {
    if (!bitmap) {
      curBitmapRef.current = null;
      prevBitmapRef.current = null;
      bitmapFadeRef.current = 1;
      return;
    }
    if (curBitmapRef.current && curBitmapRef.current !== bitmap) {
      prevBitmapRef.current = curBitmapRef.current;
      bitmapFadeRef.current = 0;
    } else {
      bitmapFadeRef.current = 1;
    }
    curBitmapRef.current = bitmap;
  }, [bitmap]);

  // Resting baseline comparison (session reference overrides saved baseline in memory only)
  const activeBaseline = sessionBaseline ?? savedBaseline;
  const baselineMatchesSettings =
    activeBaseline !== null && activeBaseline.settingsSig === activeSettingsSig;
  const detDeltaRest =
    result.ok && baselineMatchesSettings && activeBaseline
      ? computeRecurrenceBaselineDelta(result.det, activeBaseline.det)
      : null;
  const lamDeltaRest =
    result.ok && baselineMatchesSettings && activeBaseline
      ? computeRecurrenceBaselineDelta(result.lam, activeBaseline.lam)
      : null;
  const recDeltaRest =
    result.ok && baselineMatchesSettings && activeBaseline
      ? computeRecurrenceBaselineDelta(result.rec, activeBaseline.rec)
      : null;

  // --- 60 fps Matrix Canvas Drawing ---
  const layoutRef = useRef({ ox: 0, oy: 0, size: 0, n: 0 });
  const matrixDrawRef = useRef({
    result,
    isDarkMode,
    minBeats,
    lens,
    sqiGated: quality.sqiGated,
    warmupMatrixPct: quality.warmupMatrixPct,
    hasSignal: quality.hasSignal,
    linkedPhaseLabel,
    accent
  });
  matrixDrawRef.current = {
    result,
    isDarkMode,
    minBeats,
    lens,
    sqiGated: quality.sqiGated,
    warmupMatrixPct: quality.warmupMatrixPct,
    hasSignal: quality.hasSignal,
    linkedPhaseLabel,
    accent
  };

  const handleMatrixDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      result: r,
      isDarkMode: dark,
      minBeats: need,
      lens: activeLens,
      sqiGated,
      warmupMatrixPct,
      hasSignal,
      linkedPhaseLabel: phaseTag,
      accent: stateHex
    } = matrixDrawRef.current;
    const plain = activeLens === 'INTUITIVE';

    ctx.clearRect(0, 0, width, height);
    const vp = computeMatrixViewport(width, height);
    const { ox, oy, size } = vp;
    layoutRef.current = { ox, oy, size, n: r.ok ? r.n : 0 };

    const bgHex = dark ? '#05080f' : '#f8fafc';
    const frameStroke = dark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(15, 23, 42, 0.18)';
    const textMuted = dark ? '#94a3b8' : '#475569';
    const textStrong = dark ? '#f8fafc' : '#0f172a';
    const probeBg = dark ? 'rgba(7, 10, 17, 0.92)' : 'rgba(255, 255, 255, 0.94)';
    const probeBorder = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.2)';

    ctx.fillStyle = bgHex;
    ctx.fillRect(ox, oy, size, size);

    const curBmp = curBitmapRef.current;
    const prevBmp = prevBitmapRef.current;

    if (!r.ok || !curBmp) {
      // Calm static calibration guide: no invented motion or synthetic dots
      const cx = ox + size / 2;
      const cy = oy + size / 2;
      ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(2, 132, 199, 0.18)';
      ctx.lineWidth = 1;
      [0.14, 0.28, 0.42].forEach(f => {
        ctx.beginPath();
        ctx.arc(cx, cy, size * f, 0, Math.PI * 2);
        ctx.stroke();
      });

      ctx.fillStyle = textMuted;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      const msg = !hasSignal
        ? plain
          ? 'Waiting for heartbeats...'
          : 'Awaiting RR stream...'
        : `${plain ? 'Gathering heartbeats' : 'Collecting beats'} ${Math.min(r.beats, need)} / ${need}`;
      ctx.fillText(msg, cx, cy - 2);

      if (hasSignal) {
        const barW = Math.min(size * 0.56, 150);
        const barH = 4;
        const bx = cx - barW / 2;
        const by = cy + 10;
        ctx.fillStyle = dark ? 'rgba(30, 41, 59, 0.9)' : 'rgba(203, 213, 225, 0.9)';
        ctx.fillRect(bx, by, barW, barH);
        ctx.fillStyle = dark ? '#22d3ee' : '#0891b2';
        ctx.fillRect(bx, by, barW * Math.max(0.04, warmupMatrixPct / 100), barH);
      }
      ctx.textAlign = 'left';
    } else {
      if (bitmapFadeRef.current < 0.995) {
        bitmapFadeRef.current = dt > 0 ? glide(bitmapFadeRef.current, 1, 9.5, dt) : 1;
        if (bitmapFadeRef.current >= 0.995) {
          bitmapFadeRef.current = 1;
          prevBitmapRef.current = null;
        }
      }

      const fade = bitmapFadeRef.current;
      const sqiAlpha = sqiGated ? 0.52 : 1;

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (prevBmp && fade < 1) {
        ctx.globalAlpha = sqiAlpha;
        ctx.drawImage(prevBmp, ox, oy, size, size);
        ctx.globalAlpha = fade * sqiAlpha;
        ctx.drawImage(curBmp, ox, oy, size, size);
      } else {
        ctx.globalAlpha = sqiAlpha;
        ctx.drawImage(curBmp, ox, oy, size, size);
      }
      ctx.restore();

      // Subtle identity diagonal guide (bottom-left to top-right)
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox, oy + size);
      ctx.lineTo(ox + size, oy);
      ctx.stroke();
      ctx.restore();

      // Interactive 60 fps crosshair
      const hv = hoverCellRef.current;
      if (hv && hv.i >= 0 && hv.j >= 0 && hv.i < r.n && hv.j < r.n) {
        const cell = size / r.n;
        const px = ox + hv.i * cell;
        const py = oy + (r.n - 1 - hv.j) * cell;
        ctx.strokeStyle = dark ? 'rgba(248, 250, 252, 0.28)' : 'rgba(15, 23, 42, 0.26)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + cell / 2, oy);
        ctx.lineTo(px + cell / 2, oy + size);
        ctx.moveTo(ox, py + cell / 2);
        ctx.lineTo(ox + size, py + cell / 2);
        ctx.stroke();

        ctx.strokeStyle = textStrong;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px - 1, py - 1, Math.max(3, cell) + 2, Math.max(3, cell) + 2);
      }

      // Clamped SQI badge on matrix when gated
      if (sqiGated) {
        const badge = plain ? 'Noise gate active' : 'SQI GATED';
        ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(badge).width + 12;
        const box = clampCanvasBox(ox + 6, oy + 6, tw, 17, width, height);
        ctx.fillStyle = probeBg;
        ctx.strokeStyle = dark ? 'rgba(245, 158, 11, 0.65)' : 'rgba(180, 83, 9, 0.55)';
        ctx.lineWidth = 1;
        ctx.fillRect(box.x, box.y, tw, 17);
        ctx.strokeRect(box.x, box.y, tw, 17);
        ctx.fillStyle = dark ? '#fbbf24' : '#b45309';
        ctx.textAlign = 'left';
        ctx.fillText(badge, box.x + 6, box.y + 11.5);
      }
    }

    // Linked central Breath Pacer status tag (clamped top-right inside frame)
    if (phaseTag) {
      const pacerText = plain ? `Breath: ${phaseTag}` : `Pacer: ${phaseTag}`;
      ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(pacerText).width + 12;
      const box = clampCanvasBox(ox + size - tw - 6, oy + 6, tw, 17, width, height);
      ctx.fillStyle = probeBg;
      ctx.strokeStyle = probeBorder;
      ctx.lineWidth = 1;
      ctx.fillRect(box.x, box.y, tw, 17);
      ctx.strokeRect(box.x, box.y, tw, 17);
      ctx.fillStyle = stateHex;
      ctx.textAlign = 'left';
      ctx.fillText(pacerText, box.x + 6, box.y + 11.5);
    }

    // Matrix border
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, size, size);

    // Non-overlapping axis ticks & labels
    ctx.fillStyle = textMuted;
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    const nLabel = r.ok ? r.n : 0;
    if (nLabel > 0) {
      const mid = Math.round(nLabel / 2);
      ctx.textAlign = 'left';
      ctx.fillText('1', ox, oy + size + 11);
      ctx.textAlign = 'center';
      ctx.fillText(`${mid}`, ox + size / 2, oy + size + 11);
      ctx.textAlign = 'right';
      ctx.fillText(`${nLabel}`, ox + size, oy + size + 11);

      ctx.textAlign = 'right';
      ctx.fillText('1', ox - 5, oy + size);
      ctx.fillText(`${mid}`, ox - 5, oy + size / 2 + 3);
      ctx.fillText(`${nLabel}`, ox - 5, oy + 8);
    }
    ctx.textAlign = 'center';
    ctx.fillText(
      plain ? 'Time (beats)' : 'Vector index i',
      ox + size / 2,
      Math.min(height - 3, oy + size + 22)
    );
    ctx.textAlign = 'left';
  }, []);

  const pickCell = (e: React.PointerEvent<HTMLDivElement>) => {
    const { ox, oy, size, n } = layoutRef.current;
    if (!n) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - ox;
    const y = e.clientY - rect.top - oy;
    if (x < 0 || y < 0 || x >= size || y >= size) {
      hoverCellRef.current = null;
      if (hover) setHover(null);
      return;
    }
    const cell = size / n;
    const i = Math.min(n - 1, Math.max(0, Math.floor(x / cell)));
    const j = Math.min(n - 1, Math.max(0, n - 1 - Math.floor(y / cell)));
    hoverCellRef.current = { i, j };
    if (!hover || hover.i !== i || hover.j !== j) setHover({ i, j });
  };

  // --- 60 fps Superfluid Trend Canvas Drawing (Monotone Splines + Hover Probe) ---
  const trendDrawBufRef = useRef({
    xs: new Float32Array(RECURRENCE_TREND_MAX_POINTS),
    yDet: new Float32Array(RECURRENCE_TREND_MAX_POINTS),
    yLam: new Float32Array(RECURRENCE_TREND_MAX_POINTS),
    yRec: new Float32Array(RECURRENCE_TREND_MAX_POINTS)
  });

  const trendDrawRef = useRef({
    trend,
    isDarkMode,
    lens,
    sqiGated: quality.sqiGated,
    isStale: quality.isStale,
    baselineDet: baselineMatchesSettings && activeBaseline ? activeBaseline.det : null
  });
  trendDrawRef.current = {
    trend,
    isDarkMode,
    lens,
    sqiGated: quality.sqiGated,
    isStale: quality.isStale,
    baselineDet: baselineMatchesSettings && activeBaseline ? activeBaseline.det : null
  };

  const handleTrendDraw = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const {
      trend: pts,
      isDarkMode: dark,
      lens: activeLens,
      sqiGated,
      isStale,
      baselineDet
    } = trendDrawRef.current;
    const plain = activeLens === 'INTUITIVE';

    ctx.clearRect(0, 0, width, height);
    const padL = 30;
    const padR = 10;
    const padT = 10;
    const padB = 18;
    const w = Math.max(20, width - padL - padR);
    const h = Math.max(20, height - padT - padB);

    const gridColor = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.09)';
    const labelColor = dark ? '#94a3b8' : '#64748b';
    const detColor = dark ? '#22d3ee' : '#0891b2';
    const lamColor = dark ? '#fbbf24' : '#d97706';
    const recColor = dark ? '#94a3b8' : '#64748b';
    const textStrong = dark ? '#f8fafc' : '#0f172a';
    const probeBg = dark ? 'rgba(7, 10, 17, 0.94)' : 'rgba(255, 255, 255, 0.96)';
    const probeBorder = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.22)';

    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = labelColor;
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    [0, 25, 50, 75, 100].forEach(v => {
      const y = padT + h - (v / 100) * h;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + w, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(`${v}`, padL - 5, y + 3);
    });

    ctx.textAlign = 'left';
    ctx.fillText(plain ? '5 min ago' : '-5 min', padL, height - 4);
    ctx.textAlign = 'right';
    ctx.fillText('now', padL + w, height - 4);
    ctx.textAlign = 'left';

    const yOf = (v: number) => padT + h - (Math.max(0, Math.min(100, v)) / 100) * h;

    // Optional resting DET reference guide
    if (baselineDet !== null) {
      const by = yOf(baselineDet);
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(34, 211, 238, 0.35)' : 'rgba(8, 145, 178, 0.35)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, by);
      ctx.lineTo(padL + w, by);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = detColor;
      ctx.fillText('rest', padL + 4, Math.max(padT + 8, by - 3));
      ctx.restore();
    }

    if (pts.length < 2) {
      ctx.fillStyle = labelColor;
      ctx.textAlign = 'center';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const emptyMsg = sqiGated
        ? plain
          ? 'Timeline paused while signal is noisy'
          : 'Trend paused (SQI gate active)'
        : isStale
          ? plain
            ? 'Timeline paused while waiting for new beats'
            : 'Trend paused (stale stream)'
          : plain
            ? 'Adds a point every 5 seconds once the map is ready'
            : 'Trend samples every 5 s once matrix is ready';
      ctx.fillText(emptyMsg, padL + w / 2, padT + h / 2 + 3);
      ctx.textAlign = 'left';
      return;
    }

    const n = Math.min(pts.length, RECURRENCE_TREND_MAX_POINTS);
    const startIdx = pts.length - n;
    const now = pts[pts.length - 1].t;
    const xOf = (t: number) => padL + w - ((now - t) / RECURRENCE_TREND_SPAN_MS) * w;

    const bufs = trendDrawBufRef.current;
    for (let k = 0; k < n; k++) {
      const p = pts[startIdx + k];
      bufs.xs[k] = xOf(p.t);
      bufs.yDet[k] = yOf(p.det);
      bufs.yLam[k] = yOf(p.lam);
      bufs.yRec[k] = yOf(p.rec);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, w, h);
    ctx.clip();

    // Soft translucent fill under DET monotone spline
    const detGrad = ctx.createLinearGradient(0, padT, 0, padT + h);
    detGrad.addColorStop(0, dark ? 'rgba(34, 211, 238, 0.16)' : 'rgba(8, 145, 178, 0.14)');
    detGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = detGrad;
    ctx.beginPath();
    ctx.moveTo(bufs.xs[0], padT + h);
    traceMonotoneSpline(ctx, bufs.xs, bufs.yDet, n, true);
    ctx.lineTo(bufs.xs[n - 1], padT + h);
    ctx.closePath();
    ctx.fill();

    // REC dashed monotone spline
    ctx.save();
    ctx.strokeStyle = recColor;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    traceMonotoneSpline(ctx, bufs.xs, bufs.yRec, n);
    ctx.stroke();
    ctx.restore();

    // LAM solid amber monotone spline
    ctx.strokeStyle = lamColor;
    ctx.lineWidth = 1.65;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    traceMonotoneSpline(ctx, bufs.xs, bufs.yLam, n);
    ctx.stroke();

    // DET solid cyan monotone spline
    ctx.strokeStyle = detColor;
    ctx.lineWidth = 1.85;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    traceMonotoneSpline(ctx, bufs.xs, bufs.yDet, n);
    ctx.stroke();

    ctx.restore(); // clip

    // Interactive hover probe across the 5-minute trend
    const hx = trendHoverXRef.current;
    if (hx !== null && hx >= padL && hx <= padL + w) {
      let bestK = 0;
      let bestDist = Infinity;
      for (let k = 0; k < n; k++) {
        const d = Math.abs(bufs.xs[k] - hx);
        if (d < bestDist) {
          bestDist = d;
          bestK = k;
        }
      }
      const p = pts[startIdx + bestK];
      const px = bufs.xs[bestK];

      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(248, 250, 252, 0.3)' : 'rgba(15, 23, 42, 0.25)';
      ctx.setLineDash([2, 2]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + h);
      ctx.stroke();
      ctx.restore();

      const drawDot = (y: number, color: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, y, 3, 0, Math.PI * 2);
        ctx.fill();
      };
      drawDot(bufs.yRec[bestK], recColor);
      drawDot(bufs.yLam[bestK], lamColor);
      drawDot(bufs.yDet[bestK], detColor);

      const ageSec = Math.max(0, Math.round((now - p.t) / 1000));
      const ageStr =
        ageSec === 0
          ? 'now'
          : ageSec < 60
            ? `-${ageSec}s`
            : `-${Math.floor(ageSec / 60)}m${String(ageSec % 60).padStart(2, '0')}s`;
      const probeText = plain
        ? `${ageStr} · Order ${p.det.toFixed(0)}% · Stuck ${p.lam.toFixed(0)}% · Repeat ${p.rec.toFixed(0)}%`
        : `${ageStr} · DET ${p.det.toFixed(1)}% · LAM ${p.lam.toFixed(1)}% · REC ${p.rec.toFixed(1)}%`;

      ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(probeText).width + 12;
      const box = clampCanvasBox(px - tw / 2, padT + 2, tw, 17, width, height);
      ctx.fillStyle = probeBg;
      ctx.strokeStyle = probeBorder;
      ctx.lineWidth = 1;
      ctx.fillRect(box.x, box.y, tw, 17);
      ctx.strokeRect(box.x, box.y, tw, 17);
      ctx.fillStyle = textStrong;
      ctx.textAlign = 'left';
      ctx.fillText(probeText, box.x + 6, box.y + 11.5);
    }
  }, []);

  // --- Hover cell readout ---
  const hoverInfo = useMemo(() => {
    if (!hover || !result.ok || !result.cells) return null;
    const { i, j } = hover;
    const n = result.n;
    if (i < 0 || j < 0 || i >= n || j >= n) return null;
    const idx = i * n + j;
    const cls = result.cells[idx];
    let d = 0;
    for (let k = 0; k < settings.m; k++) {
      const diff = result.rr[i + k * settings.tau] - result.rr[j + k * settings.tau];
      d += diff * diff;
    }
    d = Math.sqrt(d);
    const clsName = isIntuitive
      ? cls === CELL.EXCLUDED
        ? 'Too close in time to compare'
        : cls === CELL.DIAGONAL
          ? `Part of a stripe · ${result.diagLen![idx]} beats long`
          : cls === CELL.VERTICAL
            ? `Part of a block · ${result.vertLen![idx]} beats long`
            : cls === CELL.BOTH
              ? 'Part of a stripe and a block'
              : cls === CELL.ISOLATED
                ? 'Look alike, but no pattern'
                : 'Not alike'
      : cls === CELL.EXCLUDED
        ? 'Theiler band (excluded)'
        : cls === CELL.DIAGONAL
          ? `Diagonal line · ${result.diagLen![idx]} beats`
          : cls === CELL.VERTICAL
            ? `Vertical line · ${result.vertLen![idx]} beats`
            : cls === CELL.BOTH
              ? `Diagonal ${result.diagLen![idx]} + vertical ${result.vertLen![idx]}`
              : cls === CELL.ISOLATED
                ? 'Isolated recurrence'
                : 'Not recurrent';
    return {
      i,
      j,
      rrI: result.rr[i],
      rrJ: result.rr[j],
      d,
      clsName,
      lagBeats: Math.abs(i - j)
    };
  }, [hover, result, settings.m, settings.tau, isIntuitive]);

  // --- Actions: Freeze, Breath Pacer Link, Resting Baseline, Audio, Export ---
  const matrixWrapRef = useRef<HTMLDivElement>(null);

  const toggleFreeze = () => setFrozenSeries(prev => (prev ? null : sampledSeries.slice()));

  const handleBreathLinkToggle = () => {
    if (linkedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else bridgeSnap?.onToggleRun?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(RESONANCE_PACE_BPM, true, RESONANCE_INHALE_FRAC);
    }
  };

  const handleSaveRestBaseline = () => {
    if (!quality.canSaveBaseline) return;
    const nextBaseline: RecurrenceHardwareBaseline = {
      det: result.det,
      lam: result.lam,
      rec: result.rec,
      lMean: result.lMean,
      tt: result.tt,
      entr: result.entr,
      trappingIndex: enrichment.trappingIndex,
      state: rawState,
      settingsSig: activeSettingsSig,
      beats: result.beats,
      savedAt: Date.now()
    };

    const res = persistRecurrenceBaseline(nextBaseline, {
      isConnected,
      isSimulating,
      sqiGated: quality.sqiGated,
      isStale: quality.isStale,
      stateReady: quality.stateReady
    });

    if (res.persisted) {
      setSessionBaseline(null);
      setSavedBaseline(nextBaseline);
      flashNotice(
        isIntuitive
          ? 'Saved your calm pattern reference on this device.'
          : 'Resting RQA hardware baseline saved to device.',
        'cyan'
      );
    } else if (res.reason === 'SIMULATING' || res.reason === 'DISCONNECTED') {
      // Never write simulator/offline baselines to localStorage; keep temporary session ref in memory
      setSessionBaseline(nextBaseline);
      flashNotice(
        isIntuitive
          ? 'Demo / offline mode — set a temporary reference for this session only (not saved to device).'
          : 'Demo / disconnected stream — temporary in-memory reference set (hardware baselines never persist off-sensor).',
        'amber'
      );
    } else {
      flashNotice(
        isIntuitive
          ? 'Cannot save reference right now — wait for clean heartbeats.'
          : `Baseline save blocked (${res.reason ?? 'UNAVAILABLE'}).`,
        'amber'
      );
    }
  };

  const handleClearBaseline = () => {
    setSessionBaseline(null);
    if (savedBaseline) {
      clearRecurrenceBaseline();
      setSavedBaseline(null);
    }
    flashNotice(
      isIntuitive ? 'Cleared calm pattern reference.' : 'Cleared resting RQA baseline.',
      'cyan'
    );
  };

  const handleAudioToggle = () => {
    if (audioActive) {
      recurrenceAudio.stop();
      return;
    }
    const ok = recurrenceAudio.start();
    if (!ok) {
      flashNotice(
        isIntuitive
          ? 'App audio is muted — unmute master sound to listen to your rhythm tone.'
          : 'Master audio is muted — unmute global app audio to enable RQA harmonic feedback.',
        'amber'
      );
    }
  };

  const exportCsv = () => {
    const csv = buildRecurrenceCsv({
      settings,
      result,
      surrogate,
      enrichment,
      effectiveState,
      trend,
      isConnected,
      isSimulating,
      sqiGated: quality.sqiGated,
      artifactRate: quality.effectiveArtifactRate
    });
    downloadBlob(new Blob([csv], { type: 'text/csv' }), `rqa-${stamp()}.csv`);
  };

  const exportPng = () => {
    const canvas = matrixWrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    canvas.toBlob(b => b && downloadBlob(b, `rqa-matrix-${stamp()}.png`), 'image/png');
  };

  // --- Provenance resolution (NEVER labels simulator or disconnected data as MEASURED) ---
  const directProv = resolveRecurrenceProvenance('DIRECT_RQA', isConnected, isSimulating);
  const modelProv = resolveRecurrenceProvenance('MODEL', isConnected, isSimulating);
  const exploratoryProv = resolveRecurrenceProvenance('EXPLORATORY', isConnected, isSimulating);

  // --- Dual-Lens Copy ---
  const trapText = enrichment.trappingIndex.toFixed(2);
  const zText = surrogate.ok ? `${surrogate.detZ >= 0 ? '+' : ''}${surrogate.detZ.toFixed(1)}` : '—';

  const coachingCue = quality.sqiGated
    ? isIntuitive
      ? 'Signal noise is high right now — adjust your chest strap and stay still briefly. Trend and reference saves are paused.'
      : 'Signal quality gate active (>20% artifacts or rejected epoch) — state classification, trend sampling, and baseline saves are paused.'
    : !result.ok
      ? isIntuitive
        ? `Sit still and breathe normally. The map appears after about ${minBeats} clean heartbeats.`
        : `Accumulating ${minBeats} clean RR intervals (m=${settings.m}, τ=${settings.tau} embedding needs ${(settings.m - 1) * settings.tau} extra beats).`
      : effectiveState === 'CALIBRATING'
        ? isIntuitive
          ? `The map is live. A reliable pattern label needs about ${Math.max(1, stateBeats - result.beats)} more heartbeats.`
          : quality.windowTooSmallForState
            ? `Metrics are live, but a surrogate state label needs ${stateBeats} beats and the window is ${settings.window}. Widen the window or lower m·τ.`
            : `Metrics are live (${result.n} vectors). The shuffle-surrogate rank test needs ${stateBeats} beats for a reliable state; ${Math.max(1, stateBeats - result.beats)} to go.`
        : effectiveState === 'PERIODIC'
          ? isIntuitive
            ? 'Your heart is cycling through a steady, repeating pattern, far more orderly than chance. Keep the same easy breathing.'
            : `DET ${result.det.toFixed(0)}% is ${zText}σ above shuffled surrogates and diagonals dominate verticals (trapping index ${trapText}): oscillatory structure.`
          : effectiveState === 'LAMINAR'
            ? isIntuitive
              ? 'Your rhythm is lingering at one level and drifting slowly instead of cycling. A slow, even breath usually brings the stripes back.'
              : `LAM ${result.lam.toFixed(0)}% with TT ${result.tt.toFixed(1)} beats against L̄ ${result.lMean.toFixed(1)} (trapping index ${trapText} ≥ ${RECURRENCE_TRAPPING_THRESHOLD}): laminar, slowly varying states.`
            : isIntuitive
              ? 'Your beats are not following a repeating pattern right now; their order looks like chance. Slow exhales usually bring the stripes back.'
              : `DET ${result.det.toFixed(0)}% did not beat all ${surrogate.count} shuffled surrogates (p=${surrogate.detP.toFixed(2)}, robust z=${zText}): beat order adds no structure beyond chance.`;

  const L = isIntuitive
    ? {
        rec: ['Repeat rate', result.ok ? 'How often moments look alike' : `Collecting ${result.beats}/${minBeats} beats`],
        det: ['Rhythm order', result.ok ? 'Repeats that form stripes' : 'Awaiting pattern map'],
        lam: ['Stuck-ness', result.ok ? 'Repeats that form flat blocks' : 'Awaiting pattern map'],
        sig: [
          'Beyond chance',
          result.ok && surrogate.ok ? 'Order vs a shuffled copy' : 'Needs full pattern window'
        ],
        lmax: ['Longest echo', result.ok ? 'Longest repeated run' : 'Warming up'],
        lMean: ['Typical echo', result.ok ? 'Average run length' : 'Warming up'],
        tt: ['Pause length', result.ok ? 'How long it stays stuck' : 'Warming up'],
        entr: ['Pattern variety', result.ok ? 'Mix of run lengths' : 'Warming up'],
        filter: { ALL: 'Everything', DET: 'Stripes', LAM: 'Blocks' } as Record<RqaFilter, string>,
        legend: ['Stripes', 'Blocks', 'Both', 'Loose dots']
      }
    : {
        rec: ['Recurrence (REC)', result.ok ? `ε ${result.eps.toFixed(0)} ms` : `Collecting ${result.beats}/${minBeats} beats`],
        det: ['Determinism (DET)', result.ok ? `Diagonal lines ≥ ${settings.lmin}` : 'Awaiting matrix'],
        lam: ['Laminarity (LAM)', result.ok ? `Vertical lines ≥ ${settings.vmin}` : 'Awaiting matrix'],
        sig: [
          'DET vs Surrogate',
          result.ok && surrogate.ok
            ? `p=${surrogate.detP.toFixed(2)} · mean ${surrogate.detMean.toFixed(0)}%`
            : `Shuffle test (${Math.min(result.beats, stateBeats)}/${stateBeats})`
        ],
        lmax: ['Max line (Lmax)', result.ok ? `DIV ${enrichment.divergence.toFixed(3)}` : 'Warming up'],
        lMean: ['Mean line (L̄)', result.ok ? 'Diagonal length' : 'Warming up'],
        tt: ['Trapping time (TT)', result.ok ? `Vmax ${result.vmax} · trap ${trapText}` : 'Warming up'],
        entr: ['Line entropy (ENTR)', result.ok ? 'Shannon, diagonal' : 'Warming up'],
        filter: { ALL: 'All Points', DET: 'Diagonals', LAM: 'Verticals' } as Record<RqaFilter, string>,
        legend: [`Diagonal ≥${settings.lmin}`, `Vertical ≥${settings.vmin}`, 'Both', 'Isolated']
      };

  const fmt = (v: number, d = 1) => (result.ok ? v.toFixed(d) : '—');

  const panelCls = isDarkMode
    ? 'bg-[#070a11] border-slate-800/80'
    : 'bg-slate-50 border-slate-200';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const detAccent = isDarkMode ? '#22d3ee' : '#0e7490';
  const lamAccent = isDarkMode ? '#fbbf24' : '#b45309';
  const detTextCls = isDarkMode ? 'text-cyan-400' : 'text-cyan-700';
  const lamTextCls = isDarkMode ? 'text-amber-400' : 'text-amber-700';
  const bothTextCls = isDarkMode ? 'text-emerald-300' : 'text-emerald-700';
  const diagDotCls = isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600';
  const vertDotCls = isDarkMode ? 'bg-amber-400' : 'bg-amber-600';
  const bothDotCls = isDarkMode ? 'bg-emerald-400' : 'bg-emerald-600';

  const showWarmupStrip =
    quality.hasSignal && !quality.sqiGated && (!quality.matrixReady || !quality.stateReady);
  const warmupStripPct = !quality.matrixReady ? quality.warmupMatrixPct : quality.warmupStatePct;

  const headerValue = !quality.hasSignal
    ? '—'
    : !result.ok
      ? `${Math.round(quality.warmupMatrixPct)}`
      : result.det.toFixed(0);
  const headerUnit = !quality.hasSignal ? undefined : !result.ok ? '% cal' : '%';
  const headerAccent = !result.ok ? (isDarkMode ? '#94a3b8' : '#64748b') : accent;

  const audioProfileLabel = isIntuitive
    ? 'Rhythm Pattern Tone (162 Hz)'
    : 'RQA Recurrence Harmonic (162 Hz)';
  const audioTuningSummary = result.ok
    ? `${isIntuitive ? 'Order' : 'DET'} ${result.det.toFixed(0)}% · ${stateVisual.shortLabel}`
    : 'Warming up';

  const intuitiveSummary = useMemo(
    () =>
      computeRecurrenceIntuitiveSummary({
        result,
        enrichment,
        quality,
        isDerivedRr
      }),
    [result, enrichment, quality, isDerivedRr]
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Pattern Echoes',
        empirical: 'Recurrence Quantification (RQA)'
      }}
      subtitle={{
        intuitive: `Smooth repeating breath stripes woven from your heartbeat${frozenSeries ? ' · Paused' : ''}`,
        empirical: `Embedded RR Recurrence Plot · ${stateLabel}${frozenSeries ? ' · Frozen' : ''}${hasChestResp ? ` · Chest ${chestRespBpm!.toFixed(1)}/m` : ''}`
      }}
      icon={<Grid className={`w-4 h-4 ${detTextCls}`} />}
      headerContent={
        isIntuitive ? (
          <HeaderStatusReadout
            label="Harmony"
            value={intuitiveSummary.echoHarmonyPct !== null ? `${intuitiveSummary.echoHarmonyPct}%` : '--'}
            accentColor={headerAccent}
          />
        ) : (
          <HeaderStatusReadout
            label="DET"
            value={headerValue}
            unit={headerUnit}
            accentColor={headerAccent}
          />
        )
      }
      audioOverride={{
        active: audioActive,
        onToggle: handleAudioToggle,
        onStop: () => recurrenceAudio.stop(),
        onPreempt: () => recurrenceAudio.stop(),
        profileLabel: audioProfileLabel,
        tuningSummary: audioTuningSummary
      }}
      coachingCue={isIntuitive ? undefined : coachingCue}
      coachingPrefix={isIntuitive ? undefined : stateLabel}
      coachingAccentColor={accent}
      haloAccentHex={accent}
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
        <RecurrenceIntuitiveBento
          result={result}
          enrichment={enrichment}
          quality={quality}
          trend={trend}
          minBeats={minBeats}
          filterMode={filterMode}
          onChangeFilterMode={setFilterMode}
          hasBaseline={Boolean(activeBaseline)}
          onSaveBaseline={handleSaveRestBaseline}
          onClearBaseline={handleClearBaseline}
          isDerivedRr={isDerivedRr}
          isFrozen={Boolean(frozenSeries)}
          onToggleFreeze={toggleFreeze}
          pacerRunning={linkedPacerRunning}
          onTogglePacer={handleBreathLinkToggle}
          audioActive={audioActive}
          onToggleAudio={handleAudioToggle}
          onExportPng={exportPng}
          weaveWrapRef={matrixWrapRef}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <RecurrenceEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          quality={quality}
          statusNotice={statusNotice}
          onDismissStatusNotice={() => setStatusNotice(null)}
          filterMode={filterMode}
          onChangeFilterMode={setFilterMode}
          canStartLinkedPacer={canStartLinkedPacer}
          linkedPacerRunning={linkedPacerRunning}
          linkedPhaseLabel={linkedPhaseLabel}
          linkedRateBpm={linkedRateBpm}
          onBreathLinkToggle={handleBreathLinkToggle}
          onOpenBreathPacer={onOpenBreathPacer}
          activeBaseline={activeBaseline}
          sessionBaseline={sessionBaseline}
          onSaveRestBaseline={handleSaveRestBaseline}
          onClearBaseline={handleClearBaseline}
          frozenSeries={frozenSeries}
          sampledSeriesLen={sampledSeries.length}
          onToggleFreeze={toggleFreeze}
          showSettings={showSettings}
          onToggleSettings={() => setShowSettings(v => !v)}
          onExportCsv={exportCsv}
          onExportPng={exportPng}
          seriesLen={series.length}
          result={result}
          minBeats={minBeats}
          stateBeats={stateBeats}
          settings={settings}
          onUpdateSettings={setSettings}
          onResetSettings={resetSettings}
          showWarmupStrip={showWarmupStrip}
          warmupStripPct={warmupStripPct}
          stateLabel={stateLabel}
          accent={accent}
          matrixWrapRef={matrixWrapRef}
          onPickCell={pickCell}
          onClearHover={() => {
            hoverCellRef.current = null;
            setHover(null);
          }}
          onMatrixDraw={handleMatrixDraw}
          hoverInfo={hoverInfo}
          baselineMatchesSettings={baselineMatchesSettings}
          directProv={directProv}
          modelProv={modelProv}
          exploratoryProv={exploratoryProv}
          surrogate={surrogate}
          enrichment={enrichment}
          recDeltaRest={recDeltaRest}
          detDeltaRest={detDeltaRest}
          lamDeltaRest={lamDeltaRest}
          zText={zText}
          trapText={trapText}
          onTrendPointerMove={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            trendHoverXRef.current = e.clientX - rect.left;
          }}
          onTrendPointerLeave={() => {
            trendHoverXRef.current = null;
          }}
          onTrendDraw={handleTrendDraw}
        />
      )}
    </ModuleWrapper>
  );
};
