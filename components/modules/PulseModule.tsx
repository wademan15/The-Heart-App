import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Heart, Pause, Play, RotateCcw, Wind } from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
  MetricReadout
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import type { BreathPhase } from '../../types';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { pulseCadenceAudio } from '../../services/pulseAudio';
import { PulseEmpiricalBento } from './pulse/PulseEmpiricalBento';
import { PulseIntuitiveBento } from './pulse/PulseIntuitiveBento';
import {
  ARTIFACT_GATE_RATE,
  BASELINE_WINDOW_MS,
  PulseBeat,
  PulsePlotView,
  RestingDay,
  StoredBaseline,
  buildBeats,
  canPersistRealHardwarePulse,
  computePulseStats,
  computeTachogramBounds,
  detectBeatShift,
  formatPulseCsv,
  summarizeRestingLog,
  updateRestingLog
} from '../../services/pulseDsp';
import { CalmText } from '../shared/CalmText';

export type { PulseBeat } from '../../services/pulseDsp';
export { buildBeats } from '../../services/pulseDsp';

interface PulseModuleProps {
  id: string;
  index: number;
  bpm: number;
  /** Beat-to-beat RR intervals in ms (one entry per detected heartbeat). */
  rrIntervals?: number[];
  isSimulating?: boolean;
  isConnected?: boolean;
  hasNativeRr?: boolean;
  /** Optional SQI & linked Breath Pacer props (safe fallbacks when omitted). */
  epochRejected?: boolean;
  artifactRate?: number;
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

const BASELINE_KEY = 'heart.pulse.baseline.v1';
const RESTING_KEY = 'heart.pulse.restingHr.v1';
const BASELINE_WINDOW_SEC = Math.round(BASELINE_WINDOW_MS / 1000);
const SIGNAL_STALE_MS = 8_000;
const WINDOW_OPTIONS = [30, 60, 120] as const;
type WindowBeats = (typeof WINDOW_OPTIONS)[number];

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: keep in-memory only
  }
};

const todayKey = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ------------------------------------------------------------------ */
/* Tri-Lens copy                                                       */
/* ------------------------------------------------------------------ */

interface PulseLensCopy {
  title: string;
  subtitle: string;
  heroLabel: string;
  lastRr: [string, string];
  mean: string;
  rsa: [string, string];
  rmssd: [string, string];
  sdnn: [string, string];
  clean: string;
  resting: string;
  vsBase: string;
  prefix: string;
  diffsLabel: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', PulseLensCopy> = {
  INTUITIVE: {
    title: 'Your Pulse, Beat by Beat',
    subtitle: 'How your heart rate rises and falls with each breath',
    heroLabel: 'Your heart rate right now',
    lastRr: ['Time between beats', 'Latest beat gap'],
    mean: 'Average pace',
    rsa: ['Breath swing', 'Rise & fall per breath'],
    rmssd: ['Beat-to-beat give', 'Higher = more relaxed'],
    sdnn: ['Overall sway', 'Total beat-gap spread'],
    clean: 'Clean beats',
    resting: 'Resting pace',
    vsBase: 'vs your normal',
    prefix: 'Your Pulse',
    diffsLabel: 'Beat-to-beat step change'
  },
  CLASSICAL: {
    title: 'Instantaneous Pulse & Tachogram',
    subtitle: 'Beat-to-Beat Rate, NN Cadence & Vagal Variability',
    heroLabel: 'Instantaneous Heart Rate',
    lastRr: ['Last NN Interval', 'Artifact-gated R-R'],
    mean: 'Window Mean HR',
    rsa: ['RSA Amplitude', 'Mean peak-trough ΔHR'],
    rmssd: ['RMSSD', 'Successive-diff RMS'],
    sdnn: ['SDNN', 'NN standard deviation'],
    clean: 'NN / RR',
    resting: 'Resting HR (daily min, 30 s)',
    vsBase: 'Δ vs baseline',
    prefix: 'RR Tachogram',
    diffsLabel: 'ΔNN successive differences'
  }
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export const PulseModule: React.FC<PulseModuleProps> = ({
  id,
  index,
  bpm,
  rrIntervals = [],
  isSimulating = false,
  isConnected,
  hasNativeRr,
  epochRejected = false,
  artifactRate = 0,
  pacerState,
  breathConfig,
  isPacerRunning = false,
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

  const plain = globalLens === 'INTUITIVE';
  const copy = LENS_COPY[plain ? 'INTUITIVE' : 'CLASSICAL'];

  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [windowBeats, setWindowBeats] = useState<WindowBeats>(60);
  const [view, setView] = useState<PlotViewState>('HR');
  const [showBreathOverlay, setShowBreathOverlay] = useState<boolean>(true);
  const [frozenSnapshot, setFrozenSnapshot] = useState<{ rr: number[]; bpm: number } | null>(null);
  const [storedBaseline, setStoredBaseline] = useState<StoredBaseline | null>(() =>
    readJson<StoredBaseline | null>(BASELINE_KEY, null)
  );
  const [sessionBaseline, setSessionBaseline] = useState<StoredBaseline | null>(null);
  const [restingLog, setRestingLog] = useState<RestingDay[]>(() =>
    readJson<RestingDay[]>(RESTING_KEY, [])
  );
  const [isSignalFresh, setIsSignalFresh] = useState<boolean>(() => rrIntervals.length > 0);
  const [audioActive, setAudioActive] = useState<boolean>(() => pulseCadenceAudio.isActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [linkedPacerMeta, setLinkedPacerMeta] = useState<{
    running: boolean;
    rateBpm: number;
    phaseLabel: string;
  }>({ running: false, rateBpm: 0, phaseLabel: '' });

  const isFrozen = frozenSnapshot !== null;
  const sourceRr = frozenSnapshot ? frozenSnapshot.rr : rrIntervals;
  const displayBpm = frozenSnapshot ? frozenSnapshot.bpm : bpm;
  const isDerivedRr = hasNativeRr === false && !isSimulating && isConnected === true;
  const isRealNativeHardware = isConnected === true && !isSimulating && !isDerivedRr;

  // Cached per-beat DSP (strictly outside 60 fps canvas loop)
  const allBeats = useMemo(() => buildBeats(sourceRr), [sourceRr]);
  const stats = useMemo(() => computePulseStats(allBeats, windowBeats), [allBeats, windowBeats]);

  const effectiveArtifactRate = Math.max(
    Number.isFinite(artifactRate) ? artifactRate : 0,
    stats.localArtifactRate
  );
  const signalNoisy = Boolean(epochRejected) || effectiveArtifactRate > ARTIFACT_GATE_RATE;

  const canPersistHardware = canPersistRealHardwarePulse({
    isConnected,
    isSimulating,
    isFrozen,
    isSignalFresh,
    signalNoisy,
    isDerivedRr
  });

  // Active baseline: real hardware uses stored baseline; demo/disconnected keeps session baseline separate
  const activeBaseline = canPersistHardware
    ? storedBaseline
    : (sessionBaseline ?? storedBaseline);
  const isShowingSessionOnlyBaseline = !canPersistHardware && sessionBaseline !== null;

  const liveHr = stats.meanHr > 0 ? stats.meanHr : displayBpm;
  const effectiveHeroBpm =
    isFrozen || isSignalFresh
      ? displayBpm > 0
        ? displayBpm
        : stats.lastHr > 0
        ? stats.lastHr
        : 0
      : 0;
  const delta = activeBaseline && effectiveHeroBpm > 0 ? effectiveHeroBpm - activeBaseline.meanHr : null;

  // Provenance tagging: NEVER label simulated or derived data as MEASURED
  const directProvenance: MetricProvenance = isRealNativeHardware ? 'MEASURED' : 'MODEL';
  const rsaProvenance: MetricProvenance = directProvenance;

  // Live conveyor & animation refs (zero React re-renders inside 60 fps rAF)
  const prevRrRef = useRef<readonly number[]>(rrIntervals);
  const anchorMsRef = useRef<number>(rrIntervals.length > 0 ? performance.now() : 0);
  const lastBeatMsRef = useRef<number>(rrIntervals.length > 0 ? performance.now() : 0);
  const beatFlashRef = useRef<number>(0);
  const frozenNowRef = useRef<number | null>(null);
  const rangeRef = useRef<{ lo: number; hi: number; view: PulsePlotView } | null>(null);
  const tSpanGlideRef = useRef<number>(0);
  const diffScaleRef = useRef<number>(40);
  const hoverFracRef = useRef<number | null>(null);
  const diffHoverFracRef = useRef<number | null>(null);

  // Pre-allocated typed buffers for zero-GC 60 fps spline rendering
  const xsRef = useRef<Float32Array>(new Float32Array(256));
  const ysRef = useRef<Float32Array>(new Float32Array(256));
  const breathXsRef = useRef<Float32Array>(new Float32Array(256));
  const breathYsRef = useRef<Float32Array>(new Float32Array(256));
  const breathBufRef = useRef<{ t: number; v: number }[]>([]);

  const pacerPropsRef = useRef({ pacerState, breathConfig, isPacerRunning });
  pacerPropsRef.current = { pacerState, breathConfig, isPacerRunning };
  const audioFlagsRef = useRef({ isHidden, isPowered, isFrozen, signalNoisy });
  audioFlagsRef.current = { isHidden, isPowered, isFrozen, signalNoisy };
  const statsRef = useRef(stats);
  statsRef.current = stats;

  const audioNoticeTimerRef = useRef<number | null>(null);
  const statusNoteTimerRef = useRef<number | null>(null);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4200);
  }, []);

  const flashStatusNote = useCallback((msg: string) => {
    setStatusNote(msg);
    if (statusNoteTimerRef.current) window.clearTimeout(statusNoteTimerRef.current);
    statusNoteTimerRef.current = window.setTimeout(() => setStatusNote(null), 3600);
  }, []);

  // Read unified central Breath Pacer without creating any duplicate clock
  const readLinkedPacer = useCallback((): {
    volume: number;
    rateBpm: number;
    phaseLabel: string;
  } | null => {
    const snap = breathSessionBridge.getSnapshot();
    if (snap && snap.isRunning && Number.isFinite(snap.orbScale)) {
      const volume = Math.max(0, Math.min(1, (snap.orbScale - 0.3) / 0.7));
      let rateBpm = 0;
      if (typeof snap.rateBpm === 'number' && Number.isFinite(snap.rateBpm) && snap.rateBpm > 0) {
        rateBpm = snap.rateBpm;
      } else {
        const m = /([\d.]+)\s*\/m/.exec(snap.metaText || '');
        rateBpm = m ? parseFloat(m[1]) : 0;
      }
      return {
        volume,
        rateBpm,
        phaseLabel: snap.phaseLabel || 'Breathing'
      };
    }
    const { pacerState: pst, breathConfig: cfg, isPacerRunning: running } = pacerPropsRef.current;
    if (running && pst && cfg) {
      const p = Math.max(0, Math.min(1, pst.progress));
      let volume = 0.5;
      if (pst.phase === 'Inhale') volume = 0.5 - 0.5 * Math.cos(Math.PI * p);
      else if (pst.phase === 'Hold (Full)') volume = 1.0;
      else if (pst.phase === 'Exhale') volume = 0.5 + 0.5 * Math.cos(Math.PI * p);
      else volume = 0.0;
      const cycleSec = cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut;
      return {
        volume,
        rateBpm: cycleSec > 0 ? 60 / cycleSec : 6.0,
        phaseLabel: pst.phase
      };
    }
    return null;
  }, []);

  // Keep linked pacer pill in sync via bridge subscription + prop updates
  useEffect(() => {
    const syncPacerMeta = () => {
      const linked = readLinkedPacer();
      setLinkedPacerMeta(prev => {
        const nextRunning = Boolean(linked);
        const nextRate = linked ? Math.round(linked.rateBpm * 10) / 10 : 0;
        const nextPhase = linked ? linked.phaseLabel : '';
        if (prev.running === nextRunning && prev.rateBpm === nextRate && prev.phaseLabel === nextPhase) {
          return prev;
        }
        return { running: nextRunning, rateBpm: nextRate, phaseLabel: nextPhase };
      });
    };
    syncPacerMeta();
    return breathSessionBridge.subscribe(syncPacerMeta);
  }, [readLinkedPacer, isPacerRunning, pacerState?.phase, breathConfig]);

  // Sync audio state with AudioArbiter preemptions / master mute
  useEffect(() => pulseCadenceAudio.subscribe(setAudioActive), []);

  // Stop audio & timers cleanly when hidden, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      pulseCadenceAudio.stop();
    }
    return () => {
      pulseCadenceAudio.stop();
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
      if (statusNoteTimerRef.current) window.clearTimeout(statusNoteTimerRef.current);
    };
  }, [isHidden, isPowered]);

  // Empty-buffer reset + exact beat-shift progression for zero-jerk 60 fps scrolling + beat audio pulse
  useEffect(() => {
    if (rrIntervals.length === 0) {
      prevRrRef.current = [];
      anchorMsRef.current = 0;
      lastBeatMsRef.current = 0;
      beatFlashRef.current = 0;
      rangeRef.current = null;
      tSpanGlideRef.current = 0;
      diffScaleRef.current = 40;
      breathBufRef.current = [];
      setIsSignalFresh(false);
      if (!isConnected) {
        setSessionBaseline(null);
      }
      return;
    }

    const now = performance.now();
    const { shift, reset, addedRrMs } = detectBeatShift(prevRrRef.current, rrIntervals);
    prevRrRef.current = rrIntervals;

    if (reset) {
      anchorMsRef.current = now;
      lastBeatMsRef.current = now;
      rangeRef.current = null;
      tSpanGlideRef.current = 0;
      setIsSignalFresh(true);
      return;
    }

    if (shift > 0) {
      const prevAnchor = anchorMsRef.current;
      if (prevAnchor > 0 && addedRrMs > 0) {
        let nextAnchor = prevAnchor + addedRrMs;
        const drift = now - nextAnchor;
        nextAnchor = Math.abs(drift) > 3500 ? now : nextAnchor + drift * 0.04;
        // Clamp slightly around wall-clock so multi-beat BLE bursts never outrun real time
        anchorMsRef.current = Math.max(now - 2200, Math.min(now + 150, nextAnchor));
      } else {
        anchorMsRef.current = now;
      }
      lastBeatMsRef.current = now;
      beatFlashRef.current = 1.0;
      setIsSignalFresh(true);

      // Trigger opt-in live beat tone strictly on clean real beat arrival
      const flags = audioFlagsRef.current;
      if (
        pulseCadenceAudio.isActive() &&
        !flags.isHidden &&
        flags.isPowered &&
        !flags.isFrozen &&
        !flags.signalNoisy
      ) {
        const latestRr = rrIntervals[rrIntervals.length - 1];
        if (Number.isFinite(latestRr) && latestRr >= 300 && latestRr <= 2000) {
          const latestHr = 60000 / latestRr;
          const refMean = statsRef.current.meanHr > 0 ? statsRef.current.meanHr : latestHr;
          if (Math.abs(latestHr - refMean) / Math.max(1, refMean) <= 0.3) {
            pulseCadenceAudio.triggerBeat(latestHr, refMean);
          }
        }
      }
    }
  }, [rrIntervals, isConnected]);

  // Signal freshness monitor (paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const idTimer = window.setInterval(() => {
      if (lastBeatMsRef.current <= 0) {
        setIsSignalFresh(false);
        return;
      }
      const fresh = performance.now() - lastBeatMsRef.current <= SIGNAL_STALE_MS;
      setIsSignalFresh(prev => (prev === fresh ? prev : fresh));
    }, 1000);
    return () => window.clearInterval(idTimer);
  }, [isHidden, isPowered]);

  // Resting HR persistence: STRICTLY real connected native-RR hardware, clean SQI, fresh, unfrozen
  const lastRestWriteRef = useRef(0);
  useEffect(() => {
    if (!canPersistHardware || stats.settled30 === null) return;
    const now = Date.now();
    if (now - lastRestWriteRef.current < 30_000) return;
    lastRestWriteRef.current = now;
    const day = todayKey();
    const settledValue = stats.settled30;
    setRestingLog(prev => {
      const next = updateRestingLog(prev, day, settledValue, 30);
      if (next.length === prev.length && next.every((item, i) => item.day === prev[i]?.day && item.hr === prev[i]?.hr)) {
        return prev;
      }
      writeJson(RESTING_KEY, next);
      return next;
    });
  }, [stats.settled30, canPersistHardware]);

  const resting = useMemo(() => summarizeRestingLog(restingLog, todayKey()), [restingLog]);

  const pinBaseline = () => {
    if (stats.settled30 === null || isFrozen || signalNoisy) return;
    const next: StoredBaseline = {
      meanHr: Math.round(stats.settled30 * 10) / 10,
      sdHr: Math.round(stats.settled30Sd * 10) / 10,
      beats: stats.settled30Beats,
      at: Date.now()
    };
    if (canPersistHardware) {
      setStoredBaseline(next);
      setSessionBaseline(null);
      writeJson(BASELINE_KEY, next);
      flashStatusNote(plain ? 'Normal pace saved on this device' : '30 s baseline saved to local storage');
    } else {
      setSessionBaseline(next);
      flashStatusNote(
        isSimulating
          ? plain
            ? 'Demo active: held for this session only (not saved)'
            : 'Demo mode: session-only baseline (hardware storage protected)'
          : plain
          ? 'Connect strap to save permanently (held for session)'
          : 'Disconnected: session-only baseline (connect Polar H10 to persist)'
      );
    }
  };

  const clearBaseline = () => {
    if (!canPersistHardware && sessionBaseline !== null) {
      setSessionBaseline(null);
      flashStatusNote(plain ? 'Session normal cleared' : 'Session baseline cleared');
      return;
    }
    setStoredBaseline(null);
    setSessionBaseline(null);
    writeJson(BASELINE_KEY, null);
    flashStatusNote(plain ? 'Saved normal cleared' : 'Saved baseline cleared');
  };

  const toggleFreeze = () => {
    setFrozenSnapshot(f => {
      if (f) {
        frozenNowRef.current = null;
        return null;
      }
      frozenNowRef.current = performance.now();
      return { rr: [...rrIntervals], bpm };
    });
  };

  const handleToggleAudio = useCallback(() => {
    if (pulseCadenceAudio.isActive()) {
      pulseCadenceAudio.stop();
      return;
    }
    const started = pulseCadenceAudio.start();
    if (!started) {
      flashAudioNotice(
        plain
          ? 'App audio is muted — unmute global audio to hear your heartbeat tone.'
          : 'Master audio is muted — unmute global app audio to enable beat-cadence sonification.'
      );
    }
  }, [flashAudioNotice, plain]);

  const handleToggleUnifiedPacer = useCallback(() => {
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.isRunning) {
      if (snap.onToggleRun) snap.onToggleRun();
      return;
    }
    if (snap?.onSetRateBpm) {
      snap.onSetRateBpm(6.0, true, 0.42);
      return;
    }
    if (snap?.onToggleRun) {
      snap.onToggleRun();
      return;
    }
    onOpenBreathPacer?.();
  }, [onOpenBreathPacer]);

  const canControlUnifiedPacer = Boolean(
    onOpenBreathPacer ||
      breathSessionBridge.getSnapshot()?.onSetRateBpm ||
      breathSessionBridge.getSnapshot()?.onToggleRun
  );

  const handleExportCsv = useCallback(() => {
    const sourceLabel = isRealNativeHardware
      ? 'Polar H10 / BLE Native RR'
      : isDerivedRr
      ? 'BLE heart rate only'
      : isSimulating
      ? 'ODE Simulator'
      : 'Standby';
    const csv = formatPulseCsv(stats.win, {
      source: sourceLabel,
      timestampIso: new Date().toISOString()
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulse-tachogram-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashStatusNote(plain ? 'Beat data downloaded (CSV)' : `Exported ${stats.win.length} beats to CSV`);
  }, [stats.win, isRealNativeHardware, isDerivedRr, isSimulating, flashStatusNote, plain]);

  /* ---------------- Palette (Dark & Light calibrated) ---------------- */

  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148, 163, 184, 0.11)',
            tick: '#94a3b8',
            hr: '#f43f5e',
            hrBright: '#fb7185',
            hrAreaTop: 'rgba(244, 63, 94, 0.24)',
            rr: '#22d3ee',
            rrBright: '#67e8f9',
            rrAreaTop: 'rgba(34, 211, 238, 0.22)',
            ectopic: '#fbbf24',
            baseBand: 'rgba(251, 191, 36, 0.09)',
            baseLine: 'rgba(251, 191, 36, 0.58)',
            breath: 'rgba(167, 139, 250, 0.58)',
            crosshair: 'rgba(226, 232, 240, 0.38)',
            tipBg: 'rgba(15, 23, 42, 0.94)',
            tipBorder: 'rgba(148, 163, 184, 0.28)',
            tipText: '#f1f5f9',
            diffPos: 'rgba(34, 211, 238, 0.68)',
            diffNeg: 'rgba(167, 139, 250, 0.68)',
            mutedText: '#94a3b8'
          }
        : {
            grid: 'rgba(15, 23, 42, 0.08)',
            tick: '#475569',
            hr: '#e11d48',
            hrBright: '#be123c',
            hrAreaTop: 'rgba(225, 29, 72, 0.18)',
            rr: '#0891b2',
            rrBright: '#0e7490',
            rrAreaTop: 'rgba(8, 145, 178, 0.16)',
            ectopic: '#b45309',
            baseBand: 'rgba(217, 119, 6, 0.10)',
            baseLine: 'rgba(180, 83, 9, 0.62)',
            breath: 'rgba(124, 58, 237, 0.52)',
            crosshair: 'rgba(15, 23, 42, 0.34)',
            tipBg: 'rgba(255, 255, 255, 0.96)',
            tipBorder: 'rgba(100, 116, 139, 0.32)',
            tipText: '#0f172a',
            diffPos: 'rgba(8, 145, 178, 0.75)',
            diffNeg: 'rgba(124, 58, 237, 0.72)',
            mutedText: '#64748b'
          },
    [isDarkMode]
  );

  // Ref snapshot read inside 60 fps canvas callbacks (zero rAF teardowns on beat arrival)
  const drawDataRef = useRef({
    stats,
    pal,
    baseline: activeBaseline,
    view,
    plain,
    isFrozen,
    isSignalFresh,
    showBreathOverlay
  });
  drawDataRef.current = {
    stats,
    pal,
    baseline: activeBaseline,
    view,
    plain,
    isFrozen,
    isSignalFresh,
    showBreathOverlay
  };

  /* ---------------- 60 fps Superfluid Tachogram Canvas ---------------- */

  const handleDrawTachogram = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const {
        stats: s,
        pal: p,
        baseline: base,
        view: v,
        plain: isPlain,
        isFrozen: frozen,
        isSignalFresh: fresh,
        showBreathOverlay: showBreath
      } = drawDataRef.current;

      ctx.clearRect(0, 0, width, height);

      const padL = 40;
      const padR = 42;
      const padT = 18;
      const padB = 20;
      const plotW = Math.max(10, width - padL - padR);
      const plotH = Math.max(10, height - padT - padB);

      const beats = s.win;
      if (beats.length < 2) {
        ctx.fillStyle = p.mutedText;
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          isPlain ? 'Waiting for your heartbeat...' : 'Awaiting beat-to-beat RR stream...',
          width / 2,
          height / 2 + 4
        );
        return;
      }

      const wallNow = frozen
        ? (frozenNowRef.current ?? (frozenNowRef.current = performance.now()))
        : performance.now();

      // Sample linked Breath Pacer at ~32 Hz for smooth optional overlay
      const linked = !frozen && showBreath ? readLinkedPacer() : null;
      const bBuf = breathBufRef.current;
      if (linked) {
        const lastPt = bBuf.length > 0 ? bBuf[bBuf.length - 1] : null;
        if (!lastPt || wallNow - lastPt.t >= 30) {
          bBuf.push({ t: wallNow, v: linked.volume });
          const cutoff = wallNow - 160_000;
          while (bBuf.length > 0 && bBuf[0].t < cutoff) bBuf.shift();
        }
      } else if (!frozen && bBuf.length > 0 && wallNow - bBuf[bBuf.length - 1].t > 4000) {
        breathBufRef.current = [];
      }

      const valOf = (b: PulseBeat) => (v === 'HR' ? b.hr : b.rr);
      const cleanVals: number[] = [];
      for (let i = 0; i < beats.length; i++) {
        if (!beats[i].ectopic) cleanVals.push(valOf(beats[i]));
      }
      const refVals = cleanVals.length > 0 ? cleanVals : beats.map(valOf);
      const targetBounds = computeTachogramBounds(refVals, v, base);

      // Frame-rate independent breathing Y-axis (fast expand, calm shrink)
      const safeDt = frozen ? 0 : dt;
      let r = rangeRef.current;
      if (!r || r.view !== v) {
        r = { lo: targetBounds.lo, hi: targetBounds.hi, view: v };
      } else {
        r = {
          lo: glide(r.lo, targetBounds.lo, targetBounds.lo < r.lo ? 10 : 2.0, safeDt),
          hi: glide(r.hi, targetBounds.hi, targetBounds.hi > r.hi ? 10 : 2.0, safeDt),
          view: v
        };
      }
      rangeRef.current = r;
      const lo = r.lo;
      const hi = r.hi;
      const span = Math.max(1e-6, hi - lo);

      // Smooth 1:1 inter-beat conveyor scroll between arrivals (zero horizontal jump on beat arrival)
      const anchorMs = anchorMsRef.current || wallNow;
      const rawDriftSec = Math.max(0, (wallNow - anchorMs) / 1000);
      const maxBridgeSec = Math.min(2.2, Math.max(1.1, (s.meanRr > 0 ? s.meanRr / 1000 : 0.9) * 1.45));
      const driftSec = Math.min(maxBridgeSec, rawDriftSec);

      const targetSpan = Math.max(10, s.windowSpanSec + 1.2);
      const tSpan =
        tSpanGlideRef.current > 0
          ? (tSpanGlideRef.current = glide(tSpanGlideRef.current, targetSpan, 3.2, safeDt))
          : (tSpanGlideRef.current = targetSpan);
      const tMin = -tSpan;

      const mapX = (tRel: number) => padL + ((tRel - tMin) / tSpan) * plotW;
      const mapY = (val: number) => padT + plotH - ((val - lo) / span) * plotH;

      // Horizontal grid + dual axis labels (HR left / RR right or vice versa)
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.lineWidth = 1;
      const yTicks = 4;
      for (let i = 0; i <= yTicks; i++) {
        const val = lo + (span * i) / yTicks;
        const y = mapY(val);
        ctx.strokeStyle = p.grid;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = v === 'HR' ? p.hrBright : p.rrBright;
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(val)}`, padL - 5, y + 3);

        ctx.fillStyle = v === 'HR' ? p.rrBright : p.hrBright;
        ctx.textAlign = 'left';
        ctx.fillText(`${Math.round(60000 / Math.max(1, val))}`, padL + plotW + 5, y + 3);
      }

      ctx.fillStyle = p.tick;
      ctx.textAlign = 'right';
      ctx.fillText(v === 'HR' ? 'bpm' : 'ms', padL - 5, 10);
      ctx.textAlign = 'left';
      ctx.fillText(v === 'HR' ? 'ms' : 'bpm', padL + plotW + 5, 10);

      // Vertical time ticks (seconds before now — spaced away from left/right Y axes)
      const tickStep = tSpan > 90 ? 30 : tSpan > 40 ? 10 : 5;
      for (let t = 0; t >= tMin; t -= tickStep) {
        const x = mapX(t);
        ctx.strokeStyle = p.grid;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        if (t !== 0 && (x - padL < 22 || padL + plotW - x < 24)) continue;
        ctx.fillStyle = p.tick;
        ctx.textAlign = t === 0 ? 'right' : 'center';
        const timeText = t === 0 ? 'now' : isPlain ? (width < 340 ? `-${-t}s` : `${-t}s ago`) : `${t}s`;
        ctx.fillText(timeText, t === 0 ? padL + plotW : x, padT + plotH + 14);
      }

      // Clip plotted waveforms cleanly to chart interior
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      // Baseline +/- 1 sigma band in HR mode
      if (base && v === 'HR') {
        const yTop = mapY(base.meanHr + base.sdHr);
        const yBot = mapY(base.meanHr - base.sdHr);
        ctx.fillStyle = p.baseBand;
        ctx.fillRect(padL, yTop, plotW, Math.max(1, yBot - yTop));
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = p.baseLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const by = mapY(base.meanHr);
        ctx.moveTo(padL, by);
        ctx.lineTo(padL + plotW, by);
        ctx.stroke();
        ctx.restore();
      }

      // Optional linked Breath Pacer overlay (polar-aligned: inhale rises in HR view, dips in RR view)
      if (showBreath && bBuf.length >= 2) {
        const bMaxPts = 220;
        const stride = Math.max(1, Math.ceil(bBuf.length / bMaxPts));
        if (breathXsRef.current.length < bMaxPts + 4) {
          breathXsRef.current = new Float32Array(bMaxPts + 8);
          breathYsRef.current = new Float32Array(bMaxPts + 8);
        }
        const bXs = breathXsRef.current;
        const bYs = breathYsRef.current;
        let bn = 0;
        const pushBreathPt = (pt: { t: number; v: number }) => {
          if (bn >= bXs.length) return;
          const tRel = (pt.t - wallNow) / 1000;
          if (tRel < tMin - 2) return;
          const norm = v === 'HR' ? pt.v : 1 - pt.v;
          bXs[bn] = mapX(tRel);
          bYs[bn] = padT + plotH * (0.86 - norm * 0.72);
          bn += 1;
        };
        for (let i = 0; i < bBuf.length; i += stride) {
          pushBreathPt(bBuf[i]);
        }
        if ((bBuf.length - 1) % stride !== 0) {
          pushBreathPt(bBuf[bBuf.length - 1]);
        }
        if (bn >= 2) {
          ctx.save();
          ctx.strokeStyle = p.breath;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          traceMonotoneSpline(ctx, bXs, bYs, bn);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Clean-beat monotone cubic spline (zero overshoot, bridged cleanly over ectopics)
      const cleanBeats = s.clean;
      const lineColor = v === 'HR' ? p.hr : p.rr;
      const brightColor = v === 'HR' ? p.hrBright : p.rrBright;

      if (cleanBeats.length >= 2) {
        if (xsRef.current.length < cleanBeats.length) {
          xsRef.current = new Float32Array(cleanBeats.length + 32);
          ysRef.current = new Float32Array(cleanBeats.length + 32);
        }
        const xs = xsRef.current;
        const ys = ysRef.current;
        let cnt = 0;
        for (let i = 0; i < cleanBeats.length; i++) {
          const b = cleanBeats[i];
          const tRel = b.t - driftSec;
          if (tRel < tMin - 5) continue;
          xs[cnt] = mapX(tRel);
          ys[cnt] = mapY(valOf(b));
          cnt += 1;
        }

        if (cnt >= 2) {
          // Soft gradient under-fill bounded by the monotone spline
          const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          grad.addColorStop(0, v === 'HR' ? p.hrAreaTop : p.rrAreaTop);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.beginPath();
          ctx.moveTo(xs[0], padT + plotH);
          traceMonotoneSpline(ctx, xs, ys, cnt, true);
          ctx.lineTo(xs[cnt - 1], padT + plotH);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();

          // Subtle bloom under-stroke
          ctx.save();
          ctx.strokeStyle = lineColor;
          ctx.globalAlpha = 0.22;
          ctx.lineWidth = 4.2;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ys, cnt);
          ctx.stroke();
          ctx.restore();

          // Crisp primary monotone spline
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1.9;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ys, cnt);
          ctx.stroke();

          // Leading clean beat dot + gentle arrival pulse halo
          const lx = xs[cnt - 1];
          const ly = ys[cnt - 1];
          if (!frozen && fresh) {
            beatFlashRef.current = Math.max(0, beatFlashRef.current - safeDt * 2.6);
            const flash = beatFlashRef.current;
            const haloR = 5.5 + flash * 6.5 + Math.sin(elapsed * 3.4) * 1.1;
            ctx.save();
            ctx.fillStyle = brightColor;
            ctx.globalAlpha = 0.14 + flash * 0.28;
            ctx.beginPath();
            ctx.arc(lx, ly, haloR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          ctx.fillStyle = brightColor;
          ctx.globalAlpha = fresh || frozen ? 1 : 0.45;
          ctx.beginPath();
          ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // Ectopic / artifact beats as hollow amber rings
      ctx.strokeStyle = p.ectopic;
      ctx.lineWidth = 1.3;
      for (let i = 0; i < beats.length; i++) {
        const b = beats[i];
        if (!b.ectopic) continue;
        const x = mapX(b.t - driftSec);
        if (x < padL - 4 || x > padL + plotW + 4) continue;
        const y = Math.min(padT + plotH - 3, Math.max(padT + 3, mapY(valOf(b))));
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();

      // Stale stream notice overlay (non-blocking)
      if (!fresh && !frozen) {
        const msg = isPlain ? 'Signal paused — waiting for next beat' : 'Stream stalled (>8 s since last beat)';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const mw = ctx.measureText(msg).width + 14;
        const mx = padL + (plotW - mw) / 2;
        const my = padT + 4;
        ctx.fillStyle = p.tipBg;
        ctx.strokeStyle = p.tipBorder;
        ctx.fillRect(mx, my, mw, 18);
        ctx.strokeRect(mx, my, mw, 18);
        ctx.fillStyle = p.ectopic;
        ctx.textAlign = 'center';
        ctx.fillText(msg, mx + mw / 2, my + 12);
      }

      // Interactive crosshair probe (reads live hoverFracRef without React state churn)
      const hf = hoverFracRef.current;
      if (hf !== null && hf >= 0 && hf <= 1) {
        const tHover = tMin + hf * tSpan;
        let nearest = beats[0];
        let bestDist = Infinity;
        for (let i = 0; i < beats.length; i++) {
          const dist = Math.abs(beats[i].t - driftSec - tHover);
          if (dist < bestDist) {
            bestDist = dist;
            nearest = beats[i];
          }
        }
        const nx = Math.max(padL, Math.min(padL + plotW, mapX(nearest.t - driftSec)));
        const ny = Math.max(padT, Math.min(padT + plotH, mapY(valOf(nearest))));

        ctx.save();
        ctx.strokeStyle = p.crosshair;
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(nx, padT);
        ctx.lineTo(nx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = nearest.ectopic ? p.ectopic : brightColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(nx, ny, 4.5, 0, Math.PI * 2);
        ctx.stroke();

        const label = isPlain
          ? `${nearest.hr.toFixed(0)} bpm · ${Math.round(nearest.rr)} ms gap${nearest.ectopic ? ' · skipped glitch' : ''}`
          : `${nearest.hr.toFixed(1)} bpm · ${Math.round(nearest.rr)} ms · ${nearest.t.toFixed(1)}s${nearest.ectopic ? ' · ectopic' : ''}`;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.min(padL + plotW - tw, Math.max(padL, nx - tw / 2));
        const by = padT + 2;
        ctx.fillStyle = p.tipBg;
        ctx.strokeStyle = p.tipBorder;
        ctx.fillRect(bx, by, tw, 17);
        ctx.strokeRect(bx, by, tw, 17);
        ctx.fillStyle = p.tipText;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, by + 12);
        ctx.restore();
      }
    },
    [readLinkedPacer]
  );

  /* ---------------- 60 fps Successive Differences Canvas (Lab) ---------------- */

  const handleDrawDiffs = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { stats: s, pal: p, isFrozen: frozen, plain: isPlain } = drawDataRef.current;
    ctx.clearRect(0, 0, width, height);

    const d = s.diffs;
    if (d.length < 2) {
      ctx.fillStyle = p.mutedText;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        isPlain ? 'Collecting beat-to-beat changes...' : 'Buffering adjacent clean NN pairs...',
        width / 2,
        height / 2 + 3
      );
      return;
    }

    const targetMax = Math.max(25, s.maxAbsDiff * 1.1);
    const scale = frozen
      ? diffScaleRef.current || targetMax
      : (diffScaleRef.current = glide(
          diffScaleRef.current || targetMax,
          targetMax,
          targetMax > diffScaleRef.current ? 8 : 1.8,
          dt
        ));

    const mid = height / 2;
    const barW = width / d.length;

    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(width, mid);
    ctx.stroke();

    for (let i = 0; i < d.length; i++) {
      const val = d[i];
      const h = Math.min(mid - 2, (Math.abs(val) / Math.max(1, scale)) * (mid - 3));
      ctx.fillStyle = val >= 0 ? p.diffPos : p.diffNeg;
      const x = i * barW + barW * 0.14;
      const bw = Math.max(1.2, barW * 0.72);
      ctx.fillRect(x, val >= 0 ? mid - h : mid, bw, h);
    }

    const dhf = diffHoverFracRef.current;
    if (dhf !== null && dhf >= 0 && dhf <= 1) {
      const idx = Math.min(d.length - 1, Math.max(0, Math.floor(dhf * d.length)));
      const val = d[idx];
      const x = (idx + 0.5) * barW;
      ctx.strokeStyle = p.crosshair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();

      const label = `${val >= 0 ? '+' : ''}${Math.round(val)} ms ${
        isPlain ? (val >= 0 ? '(slower)' : '(faster)') : val >= 0 ? '(vagal decel)' : '(accel)'
      }`;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(label).width + 10;
      const bx = Math.min(width - tw - 2, Math.max(2, x - tw / 2));
      ctx.fillStyle = p.tipBg;
      ctx.strokeStyle = p.tipBorder;
      ctx.fillRect(bx, 2, tw, 15);
      ctx.strokeRect(bx, 2, tw, 15);
      ctx.fillStyle = p.tipText;
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 5, 13);
    }
  }, []);

  const onPlotPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 40;
    const padR = 42;
    const frac = (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR);
    hoverFracRef.current = Math.min(1, Math.max(0, frac));
  };

  const onDiffPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = (e.clientX - rect.left) / Math.max(1, rect.width);
    diffHoverFracRef.current = Math.min(1, Math.max(0, frac));
  };

  /* ---------------- Copy & Derived UI State ---------------- */

  const deltaText =
    delta === null
      ? null
      : `${delta > 0 ? '+' : ''}${delta.toFixed(0)} ${copy.vsBase}`;
  const deltaWithinBand =
    delta !== null && activeBaseline ? Math.abs(delta) <= Math.max(1, activeBaseline.sdHr) : false;

  const sourceBadge = (() => {
    if (isRealNativeHardware) {
      return {
        label: plain ? 'Live Strap' : 'Polar H10 / Native RR',
        cls: isDarkMode
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          : 'border-emerald-500/50 bg-emerald-50 text-emerald-800'
      };
    }
    if (isDerivedRr) {
      return {
        label: plain ? 'Heart Rate Only' : 'No RR intervals',
        cls: isDarkMode
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          : 'border-amber-500/50 bg-amber-50 text-amber-800'
      };
    }
    if (isSimulating) {
      return {
        label: plain ? 'Demo Mode' : 'Demo ODE Model',
        cls: isDarkMode
          ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
          : 'border-cyan-500/50 bg-cyan-50 text-cyan-800'
      };
    }
    return {
      label: plain ? 'Standby' : 'No Sensor',
      cls: isDarkMode
        ? 'border-slate-700 bg-slate-900/60 text-slate-400'
        : 'border-slate-300 bg-slate-100 text-slate-600'
    };
  })();

  const coachingCue = (() => {
    if (signalNoisy) {
      return plain
        ? 'Beat glitches detected — settle still or moisten your chest strap so clean beats return.'
        : 'SQI gate active (>20% artifacts or rejected epoch) — baseline and resting HR recording paused until clean NN beats resume.';
    }
    if (effectiveHeroBpm <= 0 && stats.clean.length === 0) {
      return plain
        ? 'Connect your heart strap or start Demo mode to watch your heartbeat wave live.'
        : 'Connect a Polar H10 strap or run Demo mode to stream beat-to-beat heart rate cadence.';
    }
    if (!stats.isWarmupReady) {
      return plain
        ? `Collecting your first few beats (${stats.clean.length}/6) so your wave metrics settle cleanly.`
        : `Warming up beat buffer (${stats.clean.length}/6 clean NN intervals) before computing RSA and RMSSD.`;
    }
    const hr = Math.round(effectiveHeroBpm > 0 ? effectiveHeroBpm : liveHr);
    const rsa = stats.rsa;
    const chestNote =
      !linkedPacerMeta.running && typeof chestRespBpm === 'number' && chestRespBpm >= 3 && chestRespBpm <= 30
        ? plain
          ? ` Chest breathing near ${chestRespBpm.toFixed(1)}/min.`
          : ` Chest ACC resp ${chestRespBpm.toFixed(1)} /min.`
        : '';
    if (plain) {
      if (rsa >= 6) {
        return `About ${hr} beats a minute, rising and falling smoothly with your breath. That gentle wave signals a relaxed nervous system.${chestNote}`;
      }
      if (rsa >= 3) {
        return `About ${hr} beats a minute. Try slower, longer exhales and watch the curve swing wider with each breath.${chestNote}`;
      }
      return `About ${hr} beats a minute and fairly steady. Soft, slow breathing usually brings out a clear rise-and-fall wave.${chestNote}`;
    }
    return `HR ${hr} BPM, mean NN ${Math.round(stats.meanRr)} ms, RSA ${rsa.toFixed(1)} BPM, RMSSD ${stats.rmssd > 0 ? `${Math.round(stats.rmssd)} ms` : 'warming up'} over ${stats.win.length} beats (${Math.round(stats.cleanPct)}% NN).${chestNote}`;
  })();

  const restingSub = !canPersistHardware
    ? isSimulating
      ? plain
        ? 'Not saved in demo mode'
        : 'Demo active · 30 d hardware log paused'
      : isDerivedRr
      ? plain
        ? 'Needs a strap that times each beat'
        : 'Off: no RR intervals'
      : signalNoisy
      ? plain
        ? 'Paused until signal settles'
        : 'Paused during SQI artifact gate'
      : plain
      ? 'Connect strap to record daily best'
      : 'Connect real hardware to log daily min'
    : resting.priorAvg !== null && resting.today !== null
    ? `${resting.today - resting.priorAvg > 0 ? '+' : ''}${(resting.today - resting.priorAvg).toFixed(1)} vs ${resting.days}-day avg`
    : resting.priorAvg !== null
    ? `${resting.days}-day avg ${resting.priorAvg.toFixed(1)}`
    : plain
    ? 'Records after 30 calm seconds'
    : 'Logs after 30 s of clean native NN';

  const headingCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const subtleCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const panelCls = isDarkMode
    ? 'bg-[#070a11] border-slate-800/80'
    : 'bg-slate-50 border-slate-200';
  const subtleBtnCls = `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'bg-slate-900/80 border-slate-700/90 text-slate-200 hover:border-cyan-500/60 hover:text-white'
      : 'bg-white border-slate-300 text-slate-800 hover:border-cyan-600 hover:text-slate-950'
  }`;

  const showWarmupStrip =
    !isFrozen && isSignalFresh && stats.win.length > 0 && stats.settled30 === null;
  const warmupSec = Math.min(BASELINE_WINDOW_SEC, Math.floor(stats.settled30AccMs / 1000));

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={copy.title}
      subtitle={copy.subtitle}
      icon={<Heart className="w-4 h-4 text-rose-700 dark:text-rose-500" />}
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
      headerContent={
        <HeaderStatusReadout
          value={effectiveHeroBpm > 0 ? Math.round(effectiveHeroBpm) : '--'}
          unit={plain ? 'bpm' : 'BPM'}
          accentColor={isDarkMode ? '#fb7185' : '#e11d48'}
        />
      }
      coachingPrefix={plain ? undefined : copy.prefix}
      coachingAccentColor={isDarkMode ? '#fb7185' : '#e11d48'}
      coachingCue={plain ? undefined : coachingCue}
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleAudio,
        onStop: () => pulseCadenceAudio.stop(),
        onPreempt: () => pulseCadenceAudio.stop(),
        profileLabel: plain
          ? 'Soft Heartbeat Pitch Cadence'
          : 'Live Beat-Synced RSA Pitch Pulse (196 Hz)',
        tuningSummary:
          effectiveHeroBpm > 0
            ? `${Math.round(effectiveHeroBpm)} BPM · ${stats.lastRr > 0 ? `${Math.round(stats.lastRr)} ms` : 'waiting'}`
            : 'Awaiting clean beats'
      }}
    >
      {plain ? (
        <PulseIntuitiveBento
          bpm={effectiveHeroBpm}
          rsa={stats.rsa}
          cleanPct={stats.cleanPct}
          cleanCount={stats.clean.length}
          winLen={stats.win.length}
          isWarmupReady={stats.isWarmupReady}
          isSignalFresh={isSignalFresh}
          signalNoisy={signalNoisy}
          isDerivedRr={isDerivedRr}
          isFrozen={isFrozen}
          view={view}
          windowBeats={windowBeats}
          pacerRunning={linkedPacerMeta.running}
          pacerRateBpm={linkedPacerMeta.rateBpm > 0 ? linkedPacerMeta.rateBpm : null}
          canControlPacer={canControlUnifiedPacer}
          activeBaselineHr={activeBaseline ? activeBaseline.meanHr : null}
          deltaText={deltaText}
          canSaveBaseline={stats.settled30 !== null && !isFrozen && !signalNoisy}
          warmupSec={warmupSec}
          baselineWindowSec={BASELINE_WINDOW_SEC}
          warmupProgress={stats.warmupProgress}
          showWarmupStrip={showWarmupStrip}
          restingToday={resting.today}
          restingPriorAvg={resting.priorAvg}
          restingTrend={resting.recentTrend}
          canPersistHardware={canPersistHardware}
          isSimulating={isSimulating}
          audioActive={audioActive}
          audioNotice={audioNotice}
          statusNote={statusNote}
          onTogglePacer={handleToggleUnifiedPacer}
          onChangeView={setView}
          onChangeWindowBeats={setWindowBeats}
          onSaveBaseline={pinBaseline}
          onClearBaseline={clearBaseline}
          onToggleFreeze={toggleFreeze}
          onToggleAudio={handleToggleAudio}
          onDismissAudioNotice={() => {
            setAudioNotice(null);
            setStatusNote(null);
          }}
          onDrawTachogram={handleDrawTachogram}
          onPlotPointerMove={onPlotPointerMove}
          onPlotPointerLeave={() => {
            hoverFracRef.current = null;
          }}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <PulseEmpiricalBento>
          <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Artifact Gate Notice */}
        {signalNoisy && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words">
              {plain
                ? 'Signal noise detected — adjust your chest strap and stay still briefly. Normal-pace saving is paused until beats settle.'
                : 'Signal quality gate active (>20% beat artifacts or rejected epoch) — baseline pinning & resting HR logging paused until clean NN returns.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">
              {effectiveArtifactRate > 0 ? `${Math.round(effectiveArtifactRate * 100)}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Heart-rate-only notice */}
        {isDerivedRr && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 text-[11px] font-mono leading-snug break-words ${
              isDarkMode
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            {plain
              ? 'This sensor sends your heart rate but not the time between beats, so heart flexibility and the 30-day log stay off.'
              : 'Heart rate only: the sensor sends no RR intervals, so RMSSD, RSA and the 30-day resting HR log are off.'}
          </div>
        )}

        {/* Master Mute Audio Notice */}
        {audioNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Action Bar: Focus/Lab + Plot View + Beat Window + Freeze */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Pulse instrument view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="rose"
              isDarkMode={isDarkMode}
              options={[
                { value: 'FOCUS', label: plain ? 'Focus View' : 'Focus' },
                { value: 'LAB', label: plain ? 'Full Science' : 'Lab Inspector' }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionSegmentedControl
                ariaLabel="Tachogram vertical units"
                value={view}
                onChange={setView}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'HR', label: plain ? 'Heart rate' : 'HR' },
                  { value: 'RR', label: plain ? 'Beat gap' : 'RR' }
                ]}
              />
              <ActionSegmentedControl
                ariaLabel="Tachogram beat window"
                value={windowBeats}
                onChange={setWindowBeats}
                accent="rose"
                isDarkMode={isDarkMode}
                options={WINDOW_OPTIONS.map(w => ({ value: w, label: `${w}` }))}
              />
              {linkedPacerMeta.running && (
                <ActionToggleButton
                  active={showBreathOverlay}
                  onClick={() => setShowBreathOverlay(v => !v)}
                  icon={<Wind size={11} />}
                  label={plain ? 'Breath' : 'Pacer'}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title="Overlay the active Breath Pacer phase wave behind the tachogram"
                />
              )}
              <ActionToggleButton
                active={isFrozen}
                onClick={toggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : plain ? 'Pause' : 'Freeze'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </div>
          }
        />

        {/* Primary Hero + 60 fps Superfluid Tachogram Stage */}
        <div className={`rounded-xl border p-3.5 flex flex-col gap-3 min-w-0 max-sm:order-[-20] ${panelCls}`}>
          {/* Hero Row */}
          <div className="flex flex-wrap items-end justify-between gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[11px] font-medium tracking-wide ${subtleCls}`}>
                  {copy.heroLabel}
                  {isFrozen ? (plain ? ' · Paused' : ' · Frozen') : ''}
                </span>
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${sourceBadge.cls}`}>
                  {sourceBadge.label}
                </span>
                {linkedPacerMeta.running && (
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                      isDarkMode
                        ? 'border-violet-500/40 bg-violet-500/10 text-violet-300'
                        : 'border-violet-400 bg-violet-50 text-violet-800'
                    }`}
                  >
                    <Wind size={10} />
                    {linkedPacerMeta.phaseLabel}
                    {linkedPacerMeta.rateBpm > 0 ? ` · ${linkedPacerMeta.rateBpm.toFixed(1)}/m` : ''}
                  </span>
                )}
              </div>

              <div className="flex items-baseline mt-1 flex-wrap gap-x-2 gap-y-0.5">
                <span className={`text-4xl sm:text-5xl font-mono font-semibold tabular-nums tracking-tight ${headingCls}`}>
                  {effectiveHeroBpm > 0 ? Math.round(effectiveHeroBpm) : '--'}
                </span>
                <span className={`text-sm font-mono ${isDarkMode ? 'text-rose-400' : 'text-rose-600'}`}>
                  {plain ? 'beats a minute' : 'BPM'}
                </span>
                {deltaText && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      deltaWithinBand
                        ? subtleCls
                        : (delta ?? 0) < 0
                        ? isDarkMode
                          ? 'text-emerald-400'
                          : 'text-emerald-700'
                        : isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                    }`}
                    title={
                      activeBaseline
                        ? plain
                          ? `Your normal: about ${Math.round(activeBaseline.meanHr)} beats a minute`
                          : `Baseline ${activeBaseline.meanHr} ± ${activeBaseline.sdHr} BPM (${activeBaseline.beats} beats)`
                        : undefined
                    }
                  >
                    {deltaText}
                    {isShowingSessionOnlyBaseline ? ' (session)' : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[11px] font-mono tabular-nums px-2 py-1 rounded-lg border ${
                  stats.cleanPct >= 95 || stats.win.length === 0
                    ? isDarkMode
                      ? 'border-slate-700/80 text-slate-400'
                      : 'border-slate-300 text-slate-600'
                    : stats.cleanPct >= 80
                    ? isDarkMode
                      ? 'border-amber-500/45 text-amber-300'
                      : 'border-amber-400 text-amber-800'
                    : isDarkMode
                    ? 'border-rose-500/45 text-rose-300'
                    : 'border-rose-400 text-rose-800'
                }`}
                title={
                  plain
                    ? 'Glitchy beats that jump too far from their neighbours are skipped'
                    : 'Beats deviating >25% from a centered 5-beat rolling median are flagged and excluded from NN stats'
                }
              >
                {copy.clean} {stats.win.length > 0 ? `${Math.round(stats.cleanPct)}%` : '--'}
              </span>

              <button
                type="button"
                onClick={pinBaseline}
                disabled={stats.settled30 === null || isFrozen || signalNoisy}
                title={
                  canPersistHardware
                    ? plain
                      ? 'Saves your calm 30-second average on this device as your normal'
                      : 'Persists your 30-second settled clean-beat average to local hardware storage'
                    : plain
                    ? 'Holds a temporary 30-second normal for this session only (real hardware required to save)'
                    : 'Sets a session-only 30 s reference (localStorage persistence requires connected real hardware)'
                }
                className={subtleBtnCls}
              >
                {plain
                  ? activeBaseline
                    ? `Normal: ${activeBaseline.meanHr.toFixed(0)}${isShowingSessionOnlyBaseline ? ' (demo)' : ''}`
                    : stats.settled30 === null
                    ? `Settling (${warmupSec}/${BASELINE_WINDOW_SEC} s)`
                    : canPersistHardware
                    ? 'Save as my normal'
                    : 'Pin session normal'
                  : activeBaseline
                  ? `Base ${activeBaseline.meanHr.toFixed(0)} ± ${activeBaseline.sdHr.toFixed(0)}${isShowingSessionOnlyBaseline ? ' · sim' : ''}`
                  : stats.settled30 === null
                  ? `Settling (${warmupSec}/${BASELINE_WINDOW_SEC} s)`
                  : canPersistHardware
                  ? 'Pin 30 s Baseline'
                  : 'Pin Session Ref'}
              </button>

              {activeBaseline && (
                <button
                  type="button"
                  onClick={clearBaseline}
                  className={`p-1.5 rounded-lg border transition-colors ${
                    isDarkMode
                      ? 'border-slate-700/80 text-slate-400 hover:text-slate-100 hover:border-slate-500'
                      : 'border-slate-300 text-slate-600 hover:text-slate-900 hover:border-slate-400'
                  }`}
                  title={plain ? 'Forget normal pace' : 'Clear baseline'}
                  aria-label={plain ? 'Forget normal pace' : 'Clear baseline'}
                >
                  <RotateCcw size={13} />
                </button>
              )}
            </div>
          </div>

          {statusNote && (
            <div
              role="status"
              aria-live="polite"
              className={`text-[11px] font-mono ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}`}
            >
              {statusNote}
            </div>
          )}

          {/* Warmup Progress Strip (0 -> 30 s settled baseline) */}
          {showWarmupStrip && (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className={`font-medium ${headingCls}`}>
                  {plain
                    ? `Settling your ${BASELINE_WINDOW_SEC}-second baseline (${BASELINE_WINDOW_SEC - warmupSec} s left)`
                    : `Warming up ${BASELINE_WINDOW_SEC} s clean NN window · ${stats.settled30Beats} clean beats`}
                </span>
                <span className={`font-mono tabular-nums text-[10px] ${subtleCls}`}>
                  {warmupSec} / {BASELINE_WINDOW_SEC} s
                </span>
              </div>
              <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full transition-all duration-500 ${isDarkMode ? 'bg-rose-400' : 'bg-rose-500'}`}
                  style={{ width: `${Math.max(4, Math.round(stats.warmupProgress * 100))}%` }}
                />
              </div>
            </div>
          )}

          {/* 60 fps Superfluid Tachogram Canvas */}
          <div
            className={`w-full h-44 sm:h-48 rounded-xl border overflow-hidden cursor-crosshair max-sm:order-[-20] ${
              isDarkMode ? 'bg-[#05080f] border-slate-800/80' : 'bg-white border-slate-200/90'
            }`}
            onPointerMove={onPlotPointerMove}
            onPointerLeave={() => {
              hoverFracRef.current = null;
            }}
          >
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDrawTachogram}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={`${windowBeats}-beat ${view === 'HR' ? 'heart rate' : 'RR interval'} tachogram`}
            />
          </div>

          {/* Focus Mode Compact 3-Metric Summary Strip */}
          {viewMode === 'FOCUS' && (
            <div className={`pt-2.5 border-t flex flex-col gap-2.5 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200/90'}`}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="flex flex-col min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                    <span className={`font-medium ${subtleCls}`}>{copy.lastRr[0]}</span>
                    <span className={`font-mono uppercase tracking-wider text-[9px] ${isRealNativeHardware ? (isDarkMode ? 'text-emerald-400/85' : 'text-emerald-700') : (isDarkMode ? 'text-cyan-400/85' : 'text-cyan-700')}`}>
                      {directProvenance === 'MEASURED' ? 'Measured' : 'Model'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-1.5 font-mono tabular-nums">
                    <span className={`text-lg font-semibold ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}`}>
                      <CalmText>{stats.lastRr > 0 ? Math.round(stats.lastRr) : '--'}</CalmText>
                    </span>
                    <span className={`text-[10px] ${subtleCls}`}>
                      <CalmText>{`ms${stats.meanHr > 0 ? ` · avg ${stats.meanHr.toFixed(0)} bpm` : ''}`}</CalmText>
                    </span>
                  </div>
                </div>

                <div className="flex flex-col min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                    <span className={`font-medium ${subtleCls}`}>{copy.rsa[0]}</span>
                    <span className={`font-mono uppercase tracking-wider text-[9px] ${isRealNativeHardware ? (isDarkMode ? 'text-emerald-400/85' : 'text-emerald-700') : (isDarkMode ? 'text-cyan-400/85' : 'text-cyan-700')}`}>
                      {rsaProvenance === 'MEASURED' ? 'Measured' : 'Model'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-1.5 font-mono tabular-nums">
                    <span className={`text-lg font-semibold ${isDarkMode ? 'text-rose-400' : 'text-rose-600'}`}>
                      <CalmText>{stats.rsa > 0 ? stats.rsa.toFixed(1) : '--'}</CalmText>
                    </span>
                    <span className={`text-[10px] ${subtleCls}`}>
                      {stats.isWarmupReady ? (plain ? 'bpm swing' : 'BPM ΔHR') : 'warming up'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                    <span className={`font-medium ${subtleCls}`}>{copy.rmssd[0]}</span>
                    <span className={`font-mono uppercase tracking-wider text-[9px] ${isRealNativeHardware ? (isDarkMode ? 'text-emerald-400/85' : 'text-emerald-700') : (isDarkMode ? 'text-cyan-400/85' : 'text-cyan-700')}`}>
                      {directProvenance === 'MEASURED' ? 'Measured' : 'Model'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-1.5 font-mono tabular-nums">
                    <span className={`text-lg font-semibold ${isDarkMode ? 'text-violet-300' : 'text-violet-700'}`}>
                      <CalmText>{stats.rmssd > 0 ? Math.round(stats.rmssd) : '--'}</CalmText>
                    </span>
                    <span className={`text-[10px] ${subtleCls}`}>
                      <CalmText>
                        {stats.rmssd > 0
                          ? `ms · ${stats.win.length} beats (${Math.round(stats.windowSpanSec)} s)`
                          : 'warming up'}
                      </CalmText>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  {onOpenBreathPacer && (
                    <button
                      type="button"
                      onClick={onOpenBreathPacer}
                      className={`inline-flex items-center gap-1 font-medium hover:underline ${
                        isDarkMode ? 'text-violet-300' : 'text-violet-700'
                      }`}
                    >
                      <Wind size={11} />
                      {plain ? 'Open Breathing Guide' : 'Breath Pacer Studio'}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setViewMode('LAB')}
                  className={`font-medium hover:underline ${subtleCls}`}
                >
                  {plain
                    ? 'Show beat steps, resting pace & full details'
                    : 'Open Lab Inspector (ΔNN, 6-KPI, Resting Log, CSV)'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* LAB INSPECTOR — Progressive Scientific Workbench */}
        {viewMode === 'LAB' && (
          <div className="flex flex-col gap-3.5 min-w-0">
            {/* Successive Differences (delta NN) Impulse Strip */}
            <div className={`rounded-xl border p-3 flex flex-col gap-1.5 min-w-0 ${panelCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
                <span className={`font-semibold ${headingCls}`}>{copy.diffsLabel}</span>
                <span className={subtleCls}>
                  {stats.diffs.length >= 2
                    ? plain
                      ? `Largest beat step ±${Math.round(stats.maxAbsDiff)} ms · cyan = slower, violet = faster`
                      : `Peak ±${Math.round(stats.maxAbsDiff)} ms · ${stats.diffs.length} clean NN pairs`
                    : plain
                    ? 'Waiting for adjacent clean beats'
                    : 'Buffering adjacent NN pairs'}
                </span>
              </div>
              <div
                className={`w-full h-14 rounded-lg border overflow-hidden cursor-crosshair ${
                  isDarkMode ? 'bg-[#05080f] border-slate-800/80' : 'bg-white border-slate-200/90'
                }`}
                onPointerMove={onDiffPointerMove}
                onPointerLeave={() => {
                  diffHoverFracRef.current = null;
                }}
              >
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={handleDrawDiffs}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Successive clean NN interval differences"
                />
              </div>
            </div>

            {/* 6-KPI Precision Readouts with Explicit Provenance */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
              <MetricReadout
                label={copy.lastRr[0]}
                value={stats.lastRr > 0 ? Math.round(stats.lastRr) : '--'}
                unit="ms"
                provenance={directProvenance}
                sublabel={isDerivedRr ? 'No RR intervals from this sensor' : copy.lastRr[1]}
                accentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.mean}
                value={stats.clean.length > 0 ? stats.meanHr.toFixed(1) : '--'}
                unit={plain ? 'bpm' : 'BPM'}
                provenance={directProvenance}
                sublabel={
                  stats.clean.length > 1
                    ? `${plain ? 'Range' : 'Span'} ${Math.round(stats.minHr)}–${Math.round(stats.maxHr)} bpm`
                    : plain
                    ? 'Collecting beats'
                    : 'Buffering'
                }
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.rsa[0]}
                value={stats.rsa > 0 ? stats.rsa.toFixed(1) : '--'}
                unit={plain ? 'bpm' : 'BPM'}
                provenance={rsaProvenance}
                sublabel={stats.isWarmupReady ? copy.rsa[1] : plain ? 'Needs 6+ clean beats' : 'Warming up (>=6 NN)'}
                accentColor={isDarkMode ? '#fb7185' : '#e11d48'}
                tooltip={
                  plain
                    ? 'How much your heart rate rises and falls with each breath, on average.'
                    : 'Average heart-rate peak-to-trough swing across hysteresis turning points (1.0 BPM threshold).'
                }
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.rmssd[0]}
                value={stats.rmssd > 0 ? Math.round(stats.rmssd) : '--'}
                unit="ms"
                provenance={directProvenance}
                sublabel={
                  stats.rmssd > 0
                    ? `${copy.rmssd[1]} · pNN50 ${Math.round(stats.pnn50)}%`
                    : plain
                    ? 'Needs 6+ clean beats'
                    : 'Warming up (>=5 ΔNN)'
                }
                accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.sdnn[0]}
                value={stats.sdnn > 0 ? Math.round(stats.sdnn) : '--'}
                unit="ms"
                provenance={directProvenance}
                sublabel={
                  stats.sdnn > 0
                    ? `${stats.win.length} beats · ${Math.round(stats.windowSpanSec)} s`
                    : plain
                    ? 'Warming up window'
                    : 'Warming up (>=6 NN)'
                }
                accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.resting}
                value={resting.today !== null ? resting.today.toFixed(1) : '--'}
                unit={plain ? 'bpm' : 'BPM'}
                provenance={directProvenance}
                sublabel={restingSub}
                tooltip={
                  plain
                    ? 'Your calmest 30 seconds today on a connected heart strap. Saved locally for 30 days.'
                    : 'Lowest 30-second clean-beat average recorded on real connected native-RR hardware today (30-day local log).'
                }
                isDarkMode={isDarkMode}
              />
            </div>

            {/* 30-Day Resting HR Summary & Lab Utilities */}
            <div className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 ${panelCls}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums min-w-0">
                <span className={`font-semibold ${headingCls}`}>
                  {plain ? 'Daily Resting Log' : 'Resting HR History'}
                </span>
                <span className={subtleCls}>
                  {resting.recentTrend.length > 0
                    ? `${resting.recentTrend.length} recorded day${resting.recentTrend.length === 1 ? '' : 's'}${
                        resting.priorAvg !== null ? ` · 7d avg ${resting.priorAvg.toFixed(1)} bpm` : ''
                      }`
                    : plain
                    ? 'Saved only when your real heart strap is connected'
                    : 'Real-hardware-only log (never written during Demo)'}
                </span>
                {resting.recentTrend.length >= 2 && (() => {
                  const pts = resting.recentTrend;
                  const hrs = pts.map(d => d.hr);
                  const minH = Math.min(...hrs);
                  const maxH = Math.max(...hrs);
                  const spanH = Math.max(2, maxH - minH);
                  const wSvg = 72;
                  const hSvg = 18;
                  const poly = pts
                    .map((d, i) => {
                      const x = (i / Math.max(1, pts.length - 1)) * (wSvg - 4) + 2;
                      const y = hSvg - 2 - ((d.hr - minH) / spanH) * (hSvg - 4);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <svg
                      width={wSvg}
                      height={hSvg}
                      viewBox={`0 0 ${wSvg} ${hSvg}`}
                      className="shrink-0"
                      role="img"
                      aria-label={`Recent ${pts.length}-day resting heart rate trend`}
                    >
                      <polyline
                        fill="none"
                        stroke={isDarkMode ? '#34d399' : '#059669'}
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={poly}
                      />
                    </svg>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {onOpenBreathPacer && (
                  <button type="button" onClick={onOpenBreathPacer} className={subtleBtnCls}>
                    <Wind size={12} />
                    {plain ? 'Breathing Guide' : 'Breath Pacer'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={stats.win.length === 0}
                  className={subtleBtnCls}
                >
                  <Download size={12} />
                  {plain ? 'Download CSV' : 'Export Beats CSV'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tri-Lens Scientific Context */}
        <DualLensPanel
          classicalTitle="Empirical Sinoatrial Tachogram"
          classicalBody="Instantaneous heart rate is the reciprocal of each R-to-R interval (60,000 / RR ms), plotted against real beat time as a Fritsch-Carlson monotone cubic spline. Beats deviating more than 25% from a centered 5-beat rolling median are flagged as ectopic or artifact and excluded (NN series) without deadlocking across legitimate heart-rate shifts. Healthy resting physiology shows continuous rhythmic oscillation driven by vagal respiratory sinus arrhythmia rather than a flat metronomic pulse."
          classicalFormula="HR_i = 60,000 / RR_i   |   RMSSD = √mean(ΔNN²)   |   SDNN = SD(NN)   |   RSA = mean |peak − trough|"
          frontierTitle="Cardiac Pacemaker Carrier Frequency"
          frontierBody="In Oschman's bioelectromagnetic model, the sinoatrial cadence acts as the fundamental carrier frequency (~0.8–1.3 Hz) whose phase modulation encodes autonomic coherence across peripheral fascia and neural networks. The respiratory modulation depth is read here as the carrier's breath-locked swing."
          frontierCitation="Oschman & Oschman (2015) — Cardiac Electromechanical Carrier"
          isDarkMode={isDarkMode}
        />
      </div>
        </PulseEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};

type PlotViewState = PulsePlotView;
