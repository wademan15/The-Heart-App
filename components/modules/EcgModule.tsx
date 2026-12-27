import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Crosshair,
  Download,
  FileSpreadsheet,
  Magnet,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
  MetricReadout,
  ScienceLens
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { getPhoneHeartKind } from '../../services/phoneHeartSource';
import { ecgBeatAudio } from '../../services/ecgAudio';
import { describeQtSteadiness } from '../../services/qtSteadiness';
import {
  EcgAnalysis,
  EcgFilterMode,
  EcgProcessor,
  EcgStripData,
  NotchHz,
  defaultNotchForLocale
} from '../../services/ecgDsp';
import {
  BeatTemplateStats,
  CaliperPoint,
  ECG_STALE_MS,
  EcgEffectiveQuality,
  EcgPlayheadState,
  EdrCurvePoint,
  RrTachogramSummary,
  buildEcgCsvExport,
  computeBeatTemplateStats,
  computeCaliperMeasurements,
  computeCameraEcgBeatMetrics,
  createEcgPlayheadState,
  evaluateEcgTelemetryStatus,
  extractEdrCurve,
  extractRrTachogram,
  interpSeriesAt,
  recordEcgPacketArrival,
  stepEcgPlayhead
} from '../../services/ecgStripDsp';
import {
  GainMmPerMv,
  drawFluidBeatTemplate,
  drawFluidEcgStrip,
  gainThatFits,
  drawFluidOverview,
  drawRhythmEdrStrip
} from './ecg/ecgFluidRender';
import { EcgEmpiricalBento } from './ecg/EcgEmpiricalBento';
import { EcgIntuitiveBento } from './ecg/EcgIntuitiveBento';
import type { DiagnosticsMetrics } from '../../types';
import { readableInk } from '../../services/themeRuntime';

interface EcgSample {
  i: number;
  v: number;
  hwT?: number;
}

interface EcgModuleProps {
  id: string;
  index: number;
  ecgBuffer: React.MutableRefObject<EcgSample[]>;
  isPolar: boolean;
  isSimulating: boolean;
  bpm: number;
  rrIntervals?: number[];
  isCameraActive?: boolean;
  diagnostics?: DiagnosticsMetrics;
  /** Optional App.tsx hardware/SQI/breath props with safe fallbacks. */
  isConnected?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
  onOpenBreathPacer?: () => void;
  onOpenPulse?: () => void;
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

type SweepMode = 'ERASE' | 'SCROLL';
type ViewMode = 'FOCUS' | 'LAB';

interface FrozenSnapshot {
  data: EcgStripData;
  isSimulating: boolean;
  isHardwareLive: boolean;
  sourceLabel: string;
}

const WINDOW_MS = 4000; // 4 s across the strip = 100 mm at 25 mm/s
const SNAP_MS = 60;

interface EcgLensCopy {
  title: string;
  subtitlePrefix: string;
  livePrefix: string;
  frozenPrefix: string;
  hr: string;
  rr: string;
  qrs: string;
  pr: string;
  qtc: string;
  quality: string;
  qrsHint: string;
  prHint: string;
  qtcHint: string;
  cue: string;
  templateTitle: string;
  tpl: { pr: string; qrs: string; qt: string };
  qtviTitle: string;
  edrTitle: string;
  tachogramTitle: string;
  phaseTitle: string;
  sqiBanner: string;
  staleBanner: string;
  warmupLabel: string;
}

const LENS_TEXT: Record<ScienceLens, EcgLensCopy> = {
  INTUITIVE: {
    title: 'Live Heartbeat Trace',
    subtitlePrefix: 'Your heart electrical signal',
    livePrefix: 'Live Heartbeat',
    frozenPrefix: 'Paused',
    hr: 'Heart Rate',
    rr: 'Beat Spacing',
    qrs: 'Spark Width',
    pr: 'Top-to-Bottom Delay',
    qtc: 'Recharge Time',
    quality: 'Signal',
    qrsHint: 'usually under 120 ms',
    prHint: 'usually 120-200 ms',
    qtcHint: 'usually 350-450 ms',
    cue: 'Sit still and breathe easy. Your averaged beat sharpens as beats arrive; pause anytime to measure between two points.',
    templateTitle: 'Your Typical Beat',
    tpl: { pr: 'Delay', qrs: 'Spark', qt: 'Recharge' },
    qtviTitle: 'Recharge Steadiness',
    edrTitle: 'Breathing Wave from Heart Signal (EDR)',
    tachogramTitle: 'Beat-to-Beat Heart Rate',
    phaseTitle: 'Next Beat Timing Window',
    sqiBanner: 'Signal noise or strap movement detected — beat shape timings are paused until the line settles.',
    staleBanner: 'Heartbeat feed paused — waiting for fresh samples from your strap or demo mode.',
    warmupLabel: 'Locking onto your heartbeat rhythm...'
  },
  CLASSICAL: {
    title: 'Lead-I Biopotential Oscilloscope',
    subtitlePrefix: 'Calibrated ECG',
    livePrefix: 'Lead-I Trace',
    frozenPrefix: 'Frozen Inspection',
    hr: 'Heart Rate',
    rr: 'R-R Interval',
    qrs: 'QRS Duration',
    pr: 'PR Interval',
    qtc: 'QTc (Bazett)',
    quality: 'Signal Quality',
    qrsHint: 'ref < 120 ms',
    prHint: 'ref 120-200 ms',
    qtcHint: 'ref 350-450 ms',
    cue: 'Intervals derive from a 10-beat median template (tangent T-end). Freeze and place calipers to verify manually or toggle March-Out to check R-R regularity.',
    templateTitle: 'Median Beat Template',
    tpl: { pr: 'PR', qrs: 'QRS', qt: 'QT' },
    qtviTitle: 'Raw-ECG Beat-to-Beat QT Variability Index (Berger QTVI)',
    edrTitle: 'Single-Lead QRS Slope-Range EDR',
    tachogramTitle: 'Instantaneous HR Tachogram (30 s)',
    phaseTitle: 'Predictive ec-Systole / ec-Diastole Gating',
    sqiBanner: 'Signal quality gate active — morphological intervals (QRS, PR, QTc, QTVI) suppressed until clean ECG returns.',
    staleBanner: 'ECG stream stalled (> 4 s without new packets) — awaiting live sensor continuity.',
    warmupLabel: 'Calibrating Pan-Tompkins detector & median beat template...'
  },
  FRONTIER: {
    title: 'Cardiac Electric Dipole Oscilloscope',
    subtitlePrefix: 'Lead-I Dipole Field',
    livePrefix: 'Dipole Field',
    frozenPrefix: 'Frozen Field',
    hr: 'Dipole Rate',
    rr: 'Dipole Cycle',
    qrs: 'Depolarization Front',
    pr: 'Atrial-Ventricular Relay',
    qtc: 'Repolarization Window',
    quality: 'Field Coherence',
    qrsHint: 'wavefront sweep time',
    prHint: 'AV-node hold',
    qtcHint: 'rate-corrected recovery',
    cue: 'Each QRS is the strongest rhythmic electric dipole in the body. Observe how the averaged dipole signature stays invariant as respiration modulates its amplitude.',
    templateTitle: 'Averaged Dipole Signature',
    tpl: { pr: 'PR', qrs: 'QRS', qt: 'QT' },
    qtviTitle: 'Repolarization Lability Index (QTVI)',
    edrTitle: 'Thoracic Dipole-Axis Respiratory Envelope (EDR)',
    tachogramTitle: 'Dipole Inter-Beat Cadence (30 s)',
    phaseTitle: 'Predictive Baroreceptor Systolic / Diastolic Gate',
    sqiBanner: 'Field coherence gate active — electrode noise or beat artifacts exceed threshold; dipole interval lock paused.',
    staleBanner: 'Dipole telemetry idle (> 4 s without packets) — reconnect sensor or start simulator.',
    warmupLabel: 'Synchronizing dipole phase & averaged beat signature...'
  }
};

const QT_TONE = {
  dark: { teal: 'text-emerald-400', amber: 'text-amber-400', rose: 'text-rose-700 dark:text-rose-400' },
  light: { teal: 'text-emerald-700', amber: 'text-amber-700', rose: 'text-rose-700' }
};

const QUALITY_META: Record<
  EcgEffectiveQuality,
  { label: string; darkColor: string; lightColor: string }
> = {
  GOOD: { label: 'Good', darkColor: '#34d399', lightColor: '#059669' },
  FAIR: { label: 'Fair', darkColor: '#fbbf24', lightColor: '#b45309' },
  POOR: { label: 'Poor', darkColor: '#fb7185', lightColor: '#e11d48' },
  WARMING_UP: { label: 'Acquiring', darkColor: '#38bdf8', lightColor: '#0284c7' },
  STALE: { label: 'Stale', darkColor: '#94a3b8', lightColor: '#64748b' },
  NO_SIGNAL: { label: 'Standby', darkColor: '#64748b', lightColor: '#64748b' }
};

const EMPTY_TACHOGRAM: RrTachogramSummary = {
  points: [],
  minHr: 50,
  maxHr: 100,
  meanRr: null,
  rmssdMs: null
};

const EMPTY_TPL_STATS: BeatTemplateStats = {
  rAmpMv: null,
  tAmpMv: null,
  trRatio: null,
  nBeats: 0
};

const fmt = (v: number | null | undefined): string | number =>
  v === null || v === undefined || !Number.isFinite(v) ? '--' : Math.round(v);

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

export const EcgModule: React.FC<EcgModuleProps> = ({
  ecgBuffer,
  isPolar,
  isSimulating,
  bpm,
  rrIntervals,
  isCameraActive = false,
  diagnostics,
  isConnected,
  epochRejected,
  artifactRate,
  chestRespBpm,
  onOpenBreathPacer,
  onOpenPulse,
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;

  const L = LENS_TEXT[globalLens] ?? LENS_TEXT.CLASSICAL;
  const plain = globalLens === 'INTUITIVE';

  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  /** The gain picked by hand, or null to let the strip fit the beat. */
  const [chosenGain, setGain] = useState<GainMmPerMv | null>(null);
  const [fittedGain, setFittedGain] = useState<GainMmPerMv>(10);
  const gain = chosenGain ?? fittedGain;
  const stripSizeRef = useRef({ w: 0, h: 0 });
  const [filterMode, setFilterMode] = useState<EcgFilterMode>('MONITOR');
  const [notch, setNotch] = useState<NotchHz>(() => defaultNotchForLocale());
  const [sweepMode, setSweepMode] = useState<SweepMode>('ERASE');
  const [frozenSnap, setFrozenSnap] = useState<FrozenSnapshot | null>(null);
  const frozen = frozenSnap?.data ?? null;
  const [viewEndT, setViewEndT] = useState(0);
  const [caliperA, setCaliperA] = useState<CaliperPoint | null>(null);
  const [caliperB, setCaliperB] = useState<CaliperPoint | null>(null);
  const [snap, setSnap] = useState(true);
  const [marchOut, setMarchOut] = useState(false);

  const [clickOn, setClickOn] = useState<boolean>(() => ecgBeatAudio.isActive());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const [analysis, setAnalysis] = useState<EcgAnalysis | null>(null);
  const [tachogram, setTachogram] = useState<RrTachogramSummary>(EMPTY_TACHOGRAM);
  const [edrCurve, setEdrCurve] = useState<EdrCurvePoint[]>([]);
  const [tplStats, setTplStats] = useState<BeatTemplateStats>(EMPTY_TPL_STATS);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [streamMeta, setStreamMeta] = useState({ sampleCount: 0, streamSpanSec: 0, peakCount: 0 });

  // Unified breath pacer bridge metadata (updates state ONLY when running or cadence changes)
  const [linkedPacer, setLinkedPacer] = useState<{ running: boolean; rateBpm: number | null }>(() => {
    const snap0 = breathSessionBridge.getSnapshot();
    return {
      running: Boolean(snap0?.isRunning),
      rateBpm: snap0?.isRunning && snap0?.rateBpm ? Math.round(snap0.rateBpm * 10) / 10 : null
    };
  });

  useEffect(() => {
    return breathSessionBridge.subscribe(snap0 => {
      const running = Boolean(snap0?.isRunning);
      const rateBpm = running && snap0?.rateBpm ? Math.round(snap0.rateBpm * 10) / 10 : null;
      setLinkedPacer(prev =>
        prev.running === running && prev.rateBpm === rateBpm ? prev : { running, rateBpm }
      );
    });
  }, []);

  const effectivePmdActive = Boolean(diagnostics?.pmdEcgActive ?? (isPolar && !isSimulating));
  const effectiveEpochRejected =
    epochRejected ?? Boolean(diagnostics?.sanitizerReport?.epochRejected);
  const effectiveArtifactRate =
    artifactRate ??
    (diagnostics?.sanitizerReport
      ? Math.max(0, 1 - diagnostics.sanitizerReport.validEpochPct / 100)
      : 0);
  const effectiveChestRespBpm =
    chestRespBpm ??
    (diagnostics?.mechRespRate && diagnostics.mechRespRate > 0 ? diagnostics.mechRespRate : undefined);

  const isFrozen = frozen !== null;
  const procRef = useRef<EcgProcessor>(
    new EcgProcessor(effectivePmdActive || isSimulating ? 130 : 50)
  );
  const playheadRef = useRef<EcgPlayheadState>(createEcgPlayheadState());
  const lastArrivalWallMsRef = useRef<number>(0);
  const lastIngestedSampleTRef = useRef<number>(0);
  const ignoredTailRef = useRef<EcgSample | null>(null);
  const fsCheckCounterRef = useRef<number>(0);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<'A' | 'B' | null>(null);
  const overviewWrapRef = useRef<HTMLDivElement>(null);
  const overviewDragRef = useRef(false);

  const isHiddenRef = useRef(isHidden);
  isHiddenRef.current = isHidden;
  const isPoweredRef = useRef(props.isPowered);
  isPoweredRef.current = props.isPowered;
  const isFrozenRef = useRef(isFrozen);
  isFrozenRef.current = isFrozen;
  const pmdHintRef = useRef(effectivePmdActive || isSimulating);
  pmdHintRef.current = effectivePmdActive || isSimulating;

  const tachogramRef = useRef(tachogram);
  tachogramRef.current = tachogram;
  const edrCurveRef = useRef(edrCurve);
  edrCurveRef.current = edrCurve;

  const effectiveCameraActive = Boolean(
    !isSimulating && (isCameraActive || (isConnected && getPhoneHeartKind() === 'camera'))
  );

  // Derived telemetry status (SQI, freshness, warmup, hardware vs demo provenance)
  const status = useMemo(
    () =>
      evaluateEcgTelemetryStatus({
        sampleCount: streamMeta.sampleCount,
        streamSpanSec: streamMeta.streamSpanSec,
        peakCount: streamMeta.peakCount,
        lastArrivalWallMs: lastArrivalWallMsRef.current,
        wallNowMs: clockTick,
        quality: analysis?.quality ?? null,
        isSimulating,
        isConnected,
        isPolar,
        isCameraActive: effectiveCameraActive,
        pmdEcgActive: diagnostics?.pmdEcgActive,
        epochRejected: effectiveEpochRejected,
        artifactRate: effectiveArtifactRate
      }),
    [
      streamMeta.sampleCount,
      streamMeta.streamSpanSec,
      streamMeta.peakCount,
      clockTick,
      analysis?.quality,
      isSimulating,
      isConnected,
      isPolar,
      effectiveCameraActive,
      diagnostics?.pmdEcgActive,
      effectiveEpochRejected,
      effectiveArtifactRate
    ]
  );

  const statusRef = useRef(status);
  statusRef.current = status;

  const stateRef = useRef({
    gain,
    templateGain: chosenGain ?? 10,
    sweepMode,
    frozen,
    viewEndT,
    caliperA,
    caliperB,
    marchOut,
    isDarkMode
  });
  stateRef.current = {
    gain,
    templateGain: chosenGain ?? 10,
    sweepMode,
    frozen,
    viewEndT,
    caliperA,
    caliperB,
    marchOut,
    isDarkMode
  };

  // ----------------------------------------------------------------------------
  // Clean reset helper (empty buffer / sensor switch / disconnect)
  // ----------------------------------------------------------------------------
  const clearLiveCaches = useCallback(
    (fsHint?: number) => {
      const buf = ecgBuffer.current || [];
      ignoredTailRef.current = buf.length > 0 ? buf[buf.length - 1] : null;
      procRef.current.reset(fsHint);
      playheadRef.current = createEcgPlayheadState();
      lastArrivalWallMsRef.current = 0;
      lastIngestedSampleTRef.current = 0;
      fsCheckCounterRef.current = 0;
      setAnalysis(null);
      setTachogram(EMPTY_TACHOGRAM);
      setEdrCurve([]);
      setTplStats(EMPTY_TPL_STATS);
      setStreamMeta({ sampleCount: 0, streamSpanSec: 0, peakCount: 0 });
    },
    [ecgBuffer]
  );

  // Reset live ECG caches cleanly when switching between Simulator, Polar H10, and Standby
  const sourceSwitchKey = `${isSimulating ? 'SIM' : isConnected === false ? 'DISC' : isPolar ? 'POLAR' : 'IDLE'}`;
  const prevSourceKeyRef = useRef(sourceSwitchKey);
  useEffect(() => {
    if (prevSourceKeyRef.current !== sourceSwitchKey) {
      prevSourceKeyRef.current = sourceSwitchKey;
      clearLiveCaches(isSimulating || effectivePmdActive ? 130 : 50);
    }
  }, [sourceSwitchKey, isSimulating, effectivePmdActive, clearLiveCaches]);

  // ----------------------------------------------------------------------------
  // Opt-In QRS Click Audio (OFF by default, arbiter-synced, mute-safe)
  // ----------------------------------------------------------------------------
  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4000);
  }, []);

  useEffect(() => {
    const unsub = ecgBeatAudio.subscribe(active => {
      setClickOn(active);
    });
    return () => {
      unsub();
      ecgBeatAudio.stop();
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isHidden || !props.isPowered) {
      ecgBeatAudio.stop();
    }
  }, [isHidden, props.isPowered]);

  const toggleClick = useCallback(() => {
    if (ecgBeatAudio.isActive()) {
      ecgBeatAudio.stop();
      return;
    }
    const started = ecgBeatAudio.start();
    if (!started) {
      flashAudioNotice(
        plain
          ? 'Master audio is muted — unmute app audio in the top bar to hear heartbeat clicks.'
          : 'Master audio muted — unmute global app audio to enable QRS Beat Click.'
      );
    }
  }, [flashAudioNotice, plain]);

  const silenceClick = useCallback(() => {
    ecgBeatAudio.stop();
  }, []);

  useEffect(() => {
    procRef.current.onBeat = () => {
      if (
        ecgBeatAudio.isActive() &&
        !isFrozenRef.current &&
        !isHiddenRef.current &&
        isPoweredRef.current
      ) {
        ecgBeatAudio.triggerBeat();
      }
    };
  }, []);

  // ----------------------------------------------------------------------------
  // Filter chain updates
  // ----------------------------------------------------------------------------
  useEffect(() => {
    procRef.current.setFilter(filterMode, notch);
  }, [filterMode, notch]);

  // ----------------------------------------------------------------------------
  // Lightweight sample ingestion (called at 60 fps in draw loop & at 1 Hz timer)
  // ----------------------------------------------------------------------------
  const ingestLatest = useCallback((wallNow: number): boolean => {
    const proc = procRef.current;
    const buf = ecgBuffer.current || [];

    // Empty-buffer reset: clear stale trace & caches immediately when upstream clears
    if (buf.length === 0) {
      ignoredTailRef.current = null;
      if (proc.t.length > 0 || lastArrivalWallMsRef.current > 0) {
        proc.reset(pmdHintRef.current ? 130 : 50);
        playheadRef.current = createEcgPlayheadState();
        lastArrivalWallMsRef.current = 0;
        lastIngestedSampleTRef.current = 0;
        return true; // buffer was cleared
      }
      return false;
    }

    // Ghost-buffer guard: after stopping Simulator or disconnecting Polar H10,
    // ignore leftover samples in ecgBuffer until a genuinely new sample object arrives.
    const tailSample = buf[buf.length - 1];
    if (ignoredTailRef.current !== null) {
      if (tailSample === ignoredTailRef.current) {
        return false;
      }
      ignoredTailRef.current = null;
    }

    fsCheckCounterRef.current++;
    if (fsCheckCounterRef.current % 60 === 1) {
      if (pmdHintRef.current) {
        proc.setFsHint(130);
      } else if (buf.length > 60) {
        const n = buf.length;
        const span = buf[n - 1].i - buf[n - 60].i;
        if (span > 0) proc.setFsHint((59 * 1000) / span);
      }
    }

    const prevLastT = proc.t.length > 0 ? proc.t[proc.t.length - 1] : 0;
    const prevLen = proc.t.length;
    proc.ingest(buf);
    const nextLastT = proc.t.length > 0 ? proc.t[proc.t.length - 1] : 0;

    if (proc.t.length > 0 && (nextLastT > prevLastT || proc.t.length !== prevLen)) {
      if (nextLastT !== lastIngestedSampleTRef.current) {
        lastIngestedSampleTRef.current = nextLastT;
        lastArrivalWallMsRef.current = wallNow;
        playheadRef.current = recordEcgPacketArrival(playheadRef.current, nextLastT, wallNow);
      }
    }
    return false;
  }, [ecgBuffer]);

  // 1 Hz cached DSP analysis loop (strictly paused when isHidden || !props.isPowered)
  useEffect(() => {
    if (isHidden || !props.isPowered) return;

    const runAnalysis = () => {
      const now = Date.now();
      const wasCleared = ingestLatest(now);
      const proc = procRef.current;

      if (wasCleared || proc.t.length === 0) {
        setAnalysis(null);
        setTachogram(EMPTY_TACHOGRAM);
        setEdrCurve([]);
        setTplStats(EMPTY_TPL_STATS);
        setStreamMeta({ sampleCount: 0, streamSpanSec: 0, peakCount: 0 });
        setClockTick(now);
        return;
      }

      const nextAnalysis = proc.analyze();
      const spanSec =
        proc.t.length >= 2 ? Math.max(0, (proc.t[proc.t.length - 1] - proc.t[0]) / 1000) : 0;

      setAnalysis(nextAnalysis);
      const { w, h } = stripSizeRef.current;
      const beat = nextAnalysis.template;
      if (w > 0 && beat) {
        setFittedGain(current => gainThatFits(w, h, WINDOW_MS, beat.values.map(v => v - beat.iso), current));
      }
      setTachogram(extractRrTachogram(proc.peaks, 40));
      setEdrCurve(extractEdrCurve(nextAnalysis.edr?.samples, 48));
      setTplStats(computeBeatTemplateStats(nextAnalysis.template));
      setStreamMeta({
        sampleCount: proc.t.length,
        streamSpanSec: spanSec,
        peakCount: proc.peaks.length
      });
      setClockTick(now);
    };

    runAnalysis();
    const timerId = window.setInterval(runAnalysis, 1000);
    return () => window.clearInterval(timerId);
  }, [isHidden, props.isPowered, ingestLatest]);

  // ----------------------------------------------------------------------------
  // Freeze / Scrollback
  // ----------------------------------------------------------------------------
  const toggleFreeze = useCallback(() => {
    setCaliperA(null);
    setCaliperB(null);
    if (frozenSnap) {
      setFrozenSnap(null);
      // Re-anchor playhead cleanly upon resuming live
      playheadRef.current = createEcgPlayheadState();
      return;
    }
    ingestLatest(Date.now());
    const snapData = procRef.current.snapshot();
    const st = statusRef.current;
    const snapSourceLabel =
      st.sourceMode === 'SIMULATOR'
        ? 'Simulator · 130 Hz (Synthetic)'
        : st.sourceMode === 'POLAR_PMD'
          ? 'Polar H10 PMD · 130 Hz'
          : st.sourceMode === 'POLAR_HRM'
            ? 'Polar BLE HRM (PMD inactive)'
            : 'Standby';
    setFrozenSnap({
      data: snapData,
      isSimulating,
      isHardwareLive: st.isHardwareLive,
      sourceLabel: snapSourceLabel
    });
    setViewEndT(snapData.t.length ? snapData.t[snapData.t.length - 1] : 0);
  }, [frozenSnap, ingestLatest, isSimulating]);

  const frozenRange = useMemo(() => {
    if (!frozen || frozen.t.length < 2) return null;
    const first = frozen.t[0];
    const last = frozen.t[frozen.t.length - 1];
    return { min: Math.min(last, first + WINDOW_MS), max: last, first, last };
  }, [frozen]);

  // ----------------------------------------------------------------------------
  // Calipers (drag, snap-to-R, march-out)
  // ----------------------------------------------------------------------------
  const pointToCaliper = useCallback(
    (clientX: number): CaliperPoint | null => {
      if (!frozen || frozen.t.length < 4 || !stageWrapRef.current) return null;
      const rect = stageWrapRef.current.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const xNorm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      let t = viewEndT - WINDOW_MS + xNorm * WINDOW_MS;
      if (snap && frozen.peaks.length) {
        let best = Infinity;
        let bestT = t;
        for (const p of frozen.peaks) {
          const d = Math.abs(p.t - t);
          if (d < best) {
            best = d;
            bestT = p.t;
          }
        }
        if (best <= SNAP_MS) t = bestT;
      }
      return { t, v: interpSeriesAt(frozen.t, frozen.disp, t) };
    },
    [frozen, viewEndT, snap]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!frozen || !stageWrapRef.current) return;
    const rect = stageWrapRef.current.getBoundingClientRect();
    const toX = (t: number) => ((t - (viewEndT - WINDOW_MS)) / WINDOW_MS) * rect.width + rect.left;
    const hit = (c: CaliperPoint | null) => c && Math.abs(toX(c.t) - e.clientX) < 14;
    const pt = pointToCaliper(e.clientX);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit(caliperB)) {
      dragRef.current = 'B';
      setCaliperB(pt);
    } else if (hit(caliperA)) {
      dragRef.current = 'A';
      setCaliperA(pt);
    } else if (!caliperA || caliperB) {
      dragRef.current = 'A';
      setCaliperA(pt);
      setCaliperB(null);
    } else {
      dragRef.current = 'B';
      setCaliperB(pt);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const pt = pointToCaliper(e.clientX);
    if (!pt) return;
    if (dragRef.current === 'A') setCaliperA(pt);
    else setCaliperB(pt);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const seekOverview = (clientX: number) => {
    if (!frozenRange || !overviewWrapRef.current) return;
    const rect = overviewWrapRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const xNorm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const center = frozenRange.first + xNorm * (frozenRange.last - frozenRange.first);
    setViewEndT(Math.max(frozenRange.min, Math.min(frozenRange.max, center + WINDOW_MS / 2)));
  };

  // ----------------------------------------------------------------------------
  // 60 fps Strip & On-Demand Template / Overview / Lab Rhythm-EDR Drawing
  // ----------------------------------------------------------------------------
  const handleDrawStrip = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const s = stateRef.current;
      const proc = procRef.current;
      stripSizeRef.current = { w: width, h: height };

      if (s.frozen) {
        drawFluidEcgStrip(ctx, width, height, {
          t: s.frozen.t,
          v: s.frozen.disp,
          peaks: s.frozen.peaks,
          windowMs: WINDOW_MS,
          gain: s.gain,
          dark: s.isDarkMode,
          sweep: false,
          viewEndT: s.viewEndT,
          liveHead: false,
          caliperA: s.caliperA,
          caliperB: s.caliperB,
          marchOut: s.marchOut
        });
        return;
      }

      const wallNow = Date.now();
      ingestLatest(wallNow);

      const hasSamples = proc.t.length >= 3;
      const earliestT = hasSamples ? proc.t[0] : 0;
      const latestT = hasSamples ? proc.t[proc.t.length - 1] : 0;
      const isFreshNow =
        hasSamples &&
        lastArrivalWallMsRef.current > 0 &&
        wallNow - lastArrivalWallMsRef.current <= ECG_STALE_MS;

      if (hasSamples) {
        playheadRef.current = stepEcgPlayhead(
          playheadRef.current,
          latestT,
          earliestT,
          isFreshNow ? dt : 0,
          false
        );
      } else {
        playheadRef.current = createEcgPlayheadState();
      }

      const st = statusRef.current;
      let statusTag: { label: string; color: string } | null = null;
      if (hasSamples && !isFreshNow) {
        statusTag = {
          label: 'STALE — AWAITING PACKETS',
          color: s.isDarkMode ? '#fbbf24' : '#b45309'
        };
      } else if (st.isWarmingUp) {
        statusTag = {
          label: `ACQUIRING R-PEAKS (${st.warmupPct}%)`,
          color: s.isDarkMode ? '#38bdf8' : '#0284c7'
        };
      } else if (st.sqiGated) {
        statusTag = {
          label: 'SQI GATE ACTIVE',
          color: s.isDarkMode ? '#fb7185' : '#e11d48'
        };
      }

      drawFluidEcgStrip(ctx, width, height, {
        t: proc.t,
        v: proc.disp,
        peaks: proc.peaks,
        windowMs: WINDOW_MS,
        gain: s.gain,
        dark: s.isDarkMode,
        sweep: s.sweepMode === 'ERASE',
        viewEndT: hasSamples ? playheadRef.current.playheadT : 0,
        liveHead: isFreshNow,
        statusTag,
        emptyMessage:
          st.sourceMode === 'CAMERA_PPG'
            ? plain
              ? 'Camera gives heart speed and steadiness below. Only the trace needs a chest strap.'
              : 'Camera PPG gives HR and RR intervals. Connect a Polar H10 chest strap for the Lead-I ECG trace.'
            : 'Awaiting single-lead ECG (connect Polar H10 PMD or start Demo Simulator)'
      });
    },
    [ingestLatest, plain]
  );

  const handleDrawTemplate = useCallback(
    ({ ctx, width, height, calm }: CanvasDrawContext) => {
      const st = statusRef.current;
      const gatedLabel = st.sqiGated
        ? plain
          ? 'Paused - Signal Noise'
          : 'Intervals SQI Gated'
        : st.isStale
          ? 'Stale Signal'
          : null;
      const emptyMessage =
        st.sourceMode === 'CAMERA_PPG'
          ? plain
            ? 'Beat shape needs a chest strap.'
            : 'Median ECG beat requires Polar H10 chest strap.'
          : st.isWarmingUp
            ? plain
              ? `Collecting first beats (${streamMeta.peakCount}/4)...`
              : `Building median template (${streamMeta.peakCount}/4 beats)...`
            : st.isStale
              ? 'Signal paused - awaiting live beats'
              : plain
                ? 'Waiting for heartbeats...'
                : 'Awaiting 4 clean beats for median template...';

      drawFluidBeatTemplate(
        ctx,
        width,
        height,
        st.isStale ? null : (analysis?.template ?? null),
        stateRef.current.templateGain,
        stateRef.current.isDarkMode,
        L.tpl,
        { emptyMessage, gatedLabel, calm }
      );
    },
    [analysis?.template, L.tpl, plain, streamMeta.peakCount]
  );

  const handleDrawOverview = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const f = stateRef.current.frozen;
    if (!f) return;
    drawFluidOverview(
      ctx,
      width,
      height,
      f.t,
      f.disp,
      f.peaks,
      stateRef.current.viewEndT - WINDOW_MS,
      stateRef.current.viewEndT,
      stateRef.current.isDarkMode
    );
  }, []);

  const edrBpm = status.isFresh && !status.sqiGated ? (diagnostics?.ecgBreathBpm ?? null) : null;

  const edrPhaseLabel =
    edrBpm !== null && analysis?.edr && analysis.edr.isExhaling !== null
      ? analysis.edr.isExhaling
        ? 'Exhale'
        : 'Inhale'
      : null;

  const handleDrawRhythmEdr = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const rateLabel =
        edrBpm !== null && edrBpm > 0
          ? `${edrBpm.toFixed(1)} /min${edrPhaseLabel ? ` · ${edrPhaseLabel}` : ''}`
          : statusRef.current.isFresh
            ? plain
              ? 'Listening for your breath'
              : 'No clear rate yet'
            : '--';

      drawRhythmEdrStrip(
        ctx,
        width,
        height,
        statusRef.current.isFresh ? tachogramRef.current : EMPTY_TACHOGRAM,
        statusRef.current.isFresh ? edrCurveRef.current : [],
        stateRef.current.isDarkMode,
        {
          topTitle: L.tachogramTitle,
          bottomTitle: plain ? 'Breathing Wave (EDR)' : 'QRS Slope-Range EDR',
          edrRateLabel: rateLabel,
          emptyTop: plain ? 'Collecting beats...' : 'Awaiting >= 2 detected R peaks...',
          emptyBottom: plain
            ? 'Collecting breathing rhythm...'
            : 'Buffering QRS upward/downward slope envelope...'
        }
      );
    },
    [edrBpm, edrPhaseLabel, L.tachogramTitle, plain]
  );

  // ----------------------------------------------------------------------------
  // Honest Source Labels & Provenance (Zero Demo / Hardware Mislabeling)
  // ----------------------------------------------------------------------------
  const sourceLabel = useMemo(() => {
    if (status.sourceMode === 'SIMULATOR') {
      return plain ? 'Demo simulator (130 Hz)' : 'Simulator · 130 Hz (Synthetic)';
    }
    if (status.sourceMode === 'POLAR_PMD') {
      return plain ? 'Polar H10 chest strap' : 'Polar H10 PMD · 130 Hz';
    }
    if (status.sourceMode === 'CAMERA_PPG') {
      return plain ? 'Fingertip camera' : 'Camera PPG (HR & RR only)';
    }
    if (status.sourceMode === 'POLAR_HRM') {
      return plain ? 'Polar strap (raw ECG inactive)' : 'Polar BLE HRM (PMD inactive)';
    }
    return plain ? 'Waiting for a sensor' : 'Standby';
  }, [status.sourceMode, plain]);

  const filterLabel =
    filterMode === 'MONITOR'
      ? 'Monitor 0.5-40 Hz'
      : filterMode === 'DIAGNOSTIC'
        ? 'Diagnostic 0.05-40 Hz (strap high-pass undone)'
        : 'Raw (unfiltered)';
  const notchLabel = notch ? `${notch} Hz notch` : 'no notch';

  // ----------------------------------------------------------------------------
  // Provenance-Stamped Exports (PNG Strip + 30 s CSV)
  // ----------------------------------------------------------------------------
  const hasExportData = Boolean((frozen && frozen.t.length >= 3) || streamMeta.sampleCount >= 3);

  const exportPng = () => {
    const data = frozen ?? procRef.current.snapshot();
    if (data.t.length < 3) return;
    const exportSim = frozenSnap ? frozenSnap.isSimulating : isSimulating;
    const exportSource = frozenSnap ? frozenSnap.sourceLabel : sourceLabel;
    const end = frozen ? viewEndT : data.t[data.t.length - 1];
    const W = 1600;
    const headerH = 68;
    const stripH = 520;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = headerH + stripH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = isDarkMode ? '#05080f' : '#ffffff';
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = isDarkMode ? '#e2e8f0' : '#0f172a';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    const titleStamp = exportSim
      ? 'Lead-I Rhythm Strip [SIMULATED — NOT LIVE HARDWARE]'
      : 'Lead-I Rhythm Strip [LIVE SENSOR]';
    ctx.fillText(titleStamp, 16, 26);

    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
    const a = analysis;
    const sup = status.suppressMorphology;
    ctx.fillText(
      `${new Date(end).toLocaleString()} | ${exportSource} | ${filterLabel} | ${notchLabel} | HR ${status.isFresh ? fmt(a?.hrBpm) : '--'} bpm | RR ${status.isFresh ? fmt(a?.rrMs) : '--'} | QRS ${sup ? '--' : fmt(a?.qrsMs)} | PR ${sup ? '--' : fmt(a?.prMs)} | QT ${sup ? '--' : fmt(a?.qtMs)} | QTcB ${sup ? '--' : fmt(a?.qtcBazett)} | QTcF ${sup ? '--' : fmt(a?.qtcFridericia)} ms`,
      16,
      50
    );

    ctx.save();
    ctx.translate(0, headerH);
    drawFluidEcgStrip(ctx, W, stripH, {
      t: data.t,
      v: data.disp,
      peaks: data.peaks,
      windowMs: WINDOW_MS,
      gain,
      dark: isDarkMode,
      sweep: false,
      viewEndT: end,
      liveHead: false,
      caliperA: frozen ? caliperA : null,
      caliperB: frozen ? caliperB : null,
      marchOut
    });
    ctx.restore();
    canvas.toBlob(blob => {
      if (blob) {
        const tag = exportSim ? 'ecg-sim-strip' : 'ecg-strip';
        downloadBlob(blob, `${tag}-${new Date(end).toISOString().replace(/[:.]/g, '-')}.png`);
      }
    }, 'image/png');
  };

  const exportCsv = () => {
    const data = frozen ?? procRef.current.snapshot();
    if (data.t.length < 3) return;
    const exportSim = frozenSnap ? frozenSnap.isSimulating : isSimulating;
    const exportSource = frozenSnap ? frozenSnap.sourceLabel : sourceLabel;
    const csv = buildEcgCsvExport(data, {
      sourceLabel: exportSource,
      isSimulating: exportSim,
      fs: procRef.current.fs,
      filterLabel,
      notchLabel
    });
    if (!csv) return;
    const tag = exportSim ? 'ecg-sim' : 'ecg';
    downloadBlob(
      new Blob([csv], { type: 'text/csv' }),
      `${tag}-${new Date(data.t[data.t.length - 1]).toISOString().replace(/[:.]/g, '-')}.csv`
    );
  };

  // ----------------------------------------------------------------------------
  // Derived Readouts & Honest Provenance
  // ----------------------------------------------------------------------------
  const { dtMs, dvMv, rateBpm: caliperRate } = useMemo(
    () => computeCaliperMeasurements(caliperA, caliperB),
    [caliperA, caliperB]
  );

  const isCameraMode = status.sourceMode === 'CAMERA_PPG';
  const cameraBeats = useMemo(
    () =>
      isCameraMode && isConnected && !isSimulating
        ? computeCameraEcgBeatMetrics(rrIntervals, bpm)
        : null,
    [isCameraMode, isConnected, isSimulating, rrIntervals, bpm]
  );
  const hasCameraBeats = Boolean(cameraBeats && cameraBeats.hrBpm !== null);

  // Never show stale/disconnected bpm as a fresh live reading; camera beats still provide live HR and RR
  const liveHr = status.isFresh
    ? (analysis?.hrBpm ?? (bpm > 0 && (isSimulating || status.isHardwareLive) ? bpm : null))
    : hasCameraBeats
      ? cameraBeats!.hrBpm
      : null;

  const displayRrMs = status.isFresh
    ? (analysis?.rrMs ?? null)
    : hasCameraBeats
      ? cameraBeats!.rrMs
      : null;

  const quality = analysis?.quality;
  const qMeta = QUALITY_META[status.effectiveQualityLevel];
  const qColor = isDarkMode ? qMeta.darkColor : qMeta.lightColor;

  const qtvi = status.suppressMorphology ? null : (diagnostics?.qtvi ?? null);
  const qtSteady = describeQtSteadiness(qtvi, plain);

  const phasePred =
    status.isFresh && !status.sqiGated ? (analysis?.phasePrediction ?? null) : null;

  const primaryProvenance: MetricProvenance = status.primaryProvenance;
  const beatRateProvenance: MetricProvenance =
    hasCameraBeats ? 'MEASURED' : primaryProvenance;
  const caliperProvenance: MetricProvenance = frozenSnap
    ? frozenSnap.isHardwareLive && !frozenSnap.isSimulating
      ? 'MEASURED'
      : 'MODEL'
    : status.isHardwareLive
      ? 'MEASURED'
      : 'MODEL';

  const hrSublabel = useMemo(() => {
    if (hasCameraBeats) return plain ? 'from fingertip camera' : 'camera PPG HR';
    if (!status.isFresh) return plain ? 'waiting for signal' : 'awaiting fresh stream';
    if (analysis?.hrBpm) {
      return isSimulating
        ? plain
          ? 'demo R-peak rate'
          : 'simulated R peaks'
        : plain
          ? 'from live heartbeats'
          : 'from detected R peaks';
    }
    if (isSimulating) return plain ? 'demo estimate' : 'simulator HR';
    return status.isHardwareLive ? (plain ? 'from chest strap' : 'BLE strap HR') : 'standby';
  }, [hasCameraBeats, status.isFresh, status.isHardwareLive, analysis?.hrBpm, isSimulating, plain]);

  const qualitySublabel = useMemo(() => {
    if (isCameraMode) {
      return plain ? 'trace needs a chest strap' : 'Lead-I trace requires Polar H10 strap';
    }
    if (status.effectiveQualityLevel === 'STALE') {
      return plain ? 'signal paused (> 4 s)' : 'no new packets > 4 s';
    }
    if (status.effectiveQualityLevel === 'WARMING_UP') {
      return plain
        ? `locking beats (${streamMeta.peakCount}/4)`
        : `${quality?.fsMeasured ? `${quality.fsMeasured.toFixed(0)} Hz · ` : ''}${streamMeta.peakCount}/4 beats`;
    }
    if (status.effectiveQualityLevel === 'NO_SIGNAL' || !quality) {
      return quality?.issue ?? (plain ? 'No heartbeat signal yet' : 'No ECG stream');
    }
    if (plain) {
      return quality.dropouts ? `${quality.dropouts} short gaps` : 'how clean the line is';
    }
    return `${quality.fsMeasured.toFixed(0)} Hz · noise ${(quality.noiseMv * 1000).toFixed(0)} µV${quality.dropouts ? ` · ${quality.dropouts} gaps` : ''}`;
  }, [isCameraMode, status.effectiveQualityLevel, quality, plain, streamMeta.peakCount]);

  const coachingCue = useMemo(() => {
    if (dtMs !== null) {
      if (plain) {
        return `Your two points are ${Math.round(dtMs)} ms apart${caliperRate ? `, like a heart rate of ${caliperRate} beats a minute` : ''}.`;
      }
      return `Caliper span ${Math.round(dtMs)} ms${caliperRate ? ` (~${caliperRate} BPM)` : ''}, ${dvMv !== null ? `${dvMv >= 0 ? '+' : ''}${dvMv.toFixed(2)} mV` : ''}.${marchOut ? ' March-out ticks project evenly spaced beats across the strip.' : ''}`;
    }
    if (isCameraMode) {
      return hasCameraBeats
        ? 'Camera PPG provides live heart rate and RR intervals. Connect a Polar H10 chest strap for the 130 Hz Lead-I electrical trace.'
        : 'Camera PPG will show live heart rate and RR intervals once beats lock in. Connect a Polar H10 chest strap for the Lead-I electrical trace.';
    }
    if (status.isStale) return L.staleBanner;
    if (status.sqiGated) return quality?.issue ?? L.sqiBanner;
    if (status.isWarmingUp) return L.warmupLabel;
    if (quality?.issue && quality.level === 'FAIR') return quality.issue;
    return L.cue;
  }, [dtMs, dvMv, caliperRate, marchOut, plain, isCameraMode, hasCameraBeats, status, quality, L]);

  // High-contrast Dark + Light styling tokens
  const headingCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const subtleCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const panelCls = isDarkMode
    ? 'border-slate-800/90 bg-slate-950/60'
    : 'border-slate-200 bg-slate-50/80';
  const cardCls = isDarkMode
    ? 'border-slate-800 bg-[#0c1119]'
    : 'border-slate-200 bg-white';

  const accentHr = isDarkMode ? '#34d399' : '#059669';
  const accentQrs = isDarkMode ? '#38bdf8' : '#0284c7';
  const accentPr = isDarkMode ? '#a78bfa' : '#7c3aed';
  const accentQtc = isDarkMode ? '#fb7185' : '#e11d48';
  const accentAmber = isDarkMode ? '#fbbf24' : '#b45309';
  const ecgRrIntervalsMs = useMemo(
    () => tachogram.points.map(p => p.rrMs).filter(v => Number.isFinite(v) && v > 0),
    [tachogram.points]
  );
  const displayRrIntervalsMs = status.isFresh
    ? ecgRrIntervalsMs
    : hasCameraBeats
      ? cameraBeats!.validRrMs
      : [];
  const stripRedrawKey = `${isDarkMode ? 'd' : 'l'}-${isFrozen ? 'f' : 'r'}-${gain}-${sweepMode}-${snap ? 1 : 0}-${marchOut ? 1 : 0}-${Math.round(viewEndT)}-${caliperA?.t ?? ''}-${caliperB?.t ?? ''}-${streamMeta.sampleCount}`;
  const templateRedrawKey = `${isDarkMode ? 'd' : 'l'}-${status.sourceMode}-${streamMeta.sampleCount}-${streamMeta.peakCount}-${analysis?.hrBpm ?? ''}`;
  const overviewRedrawKey = `${isDarkMode ? 'd' : 'l'}-${isFrozen ? Math.round(viewEndT) : 0}-${frozenRange?.first ?? 0}-${frozenRange?.last ?? 0}`;

  return (
    <ModuleWrapper
      {...props}
      isDarkMode={isDarkMode}
      title={plain ? 'Heartbeat Trace' : L.title}
      subtitle={plain ? 'Each heartbeat spark drawn live.' : `${L.subtitlePrefix} · ${sourceLabel}`}
      icon={<Activity className={`w-4 h-4 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-600'}`} />}
      headerContent={
        <div className="flex items-center gap-2">
          {isSimulating && (
            <span
              className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono uppercase tracking-wider border ${
                isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/40 text-amber-300'
                  : 'border-amber-400 bg-amber-50 text-amber-800'
              }`}
            >
              Demo
            </span>
          )}
          <span
            className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono"
            style={{ color: readableInk(qColor) }}
            title={quality?.issue ?? 'Signal quality'}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: qColor }} />
            {qMeta.label}
          </span>
          <HeaderStatusReadout
            value={liveHr ? Math.round(liveHr) : '--'}
            unit={plain ? 'beats/min' : 'BPM'}
            accentColor={accentHr}
          />
        </div>
      }
      audioOverride={{
        active: clickOn,
        onToggle: toggleClick,
        onStop: silenceClick,
        onPreempt: silenceClick,
        reportInRail: clickOn,
        buttonLabel: clickOn
          ? plain
            ? 'Mute Click'
            : 'Mute QRS'
          : plain
            ? 'Beat Click'
            : 'QRS Click',
        profileLabel: plain ? 'Heartbeat Click' : 'QRS Beat Click',
        tuningSummary: plain
          ? 'Soft tick on each heartbeat'
          : 'Soft 660 Hz pulse on each detected R peak'
      }}
      coachingPrefix={plain ? undefined : isFrozen ? L.frozenPrefix : L.livePrefix}
      coachingAccentColor={accentHr}
      coachingCue={plain ? undefined : coachingCue}
      howToUse={
        plain
          ? undefined
          : {
              summary:
                'Calibrated 25 mm/s single-lead ECG oscilloscope with 60 fps real-data sweep, automatic median-beat fiducials, freeze-and-measure calipers, and rhythm-strip export.',
              target: 'Signal quality: Good',
              steps: [
                'Moisten the Polar H10 electrodes and sit still until the warmup completes and the quality badge reads Good.',
                'Use Focus View for clean live rhythm monitoring, or open Lab Inspector for Filter Bank, Mains Notch, QTVI, EDR, and PNG/CSV export.',
                'Press Freeze & Calipers to scroll back up to 30 s, then tap or drag M1/M2 calipers with Snap-R and March-Out.'
              ],
              tips: [
                'Monitor filter (0.5-40 Hz) holds the baseline still while you breathe; Diagnostic (0.05-40 Hz) also undoes the high-pass inside the strap, so the T wave stands at its full height.'
              ],
              sensorNote: 'Polar H10 PMD (130 Hz) or built-in 130 Hz Demo Simulator'
            }
      }
    >
      {plain ? (
        <EcgIntuitiveBento
          hasFreshEcg={status.isFresh}
          isWarmingUp={status.isWarmingUp}
          warmupPct={status.warmupPct}
          peakCount={streamMeta.peakCount}
          sqiGated={status.sqiGated}
          isStale={status.isStale}
          isRrOnlyStrap={status.sourceMode === 'POLAR_HRM'}
          isCameraMode={isCameraMode}
          qualityLevel={status.effectiveQualityLevel}
          noiseUv={quality ? Math.round(quality.noiseMv * 1000) : 0}
          liveHr={liveHr}
          rrMs={displayRrMs}
          rrIntervalsMs={displayRrIntervalsMs}
          isFrozen={isFrozen}
          gain={gain}
          sweepMode={sweepMode}
          snap={snap}
          marchOut={marchOut}
          caliperA={caliperA}
          caliperB={caliperB}
          dtMs={dtMs}
          caliperRate={caliperRate}
          frozenRange={frozenRange ? { first: frozenRange.first, last: frozenRange.last } : null}
          viewEndT={viewEndT}
          clickOn={clickOn}
          audioNotice={audioNotice}
          hasExportData={hasExportData}
          stripRedrawKey={stripRedrawKey}
          templateRedrawKey={templateRedrawKey}
          overviewRedrawKey={overviewRedrawKey}
          stageWrapRef={stageWrapRef}
          overviewWrapRef={overviewWrapRef}
          onDrawStrip={handleDrawStrip}
          onDrawTemplate={handleDrawTemplate}
          onDrawOverview={handleDrawOverview}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onSeekOverview={seekOverview}
          onToggleFreeze={toggleFreeze}
          onChangeSweepMode={setSweepMode}
          onChangeGain={setGain}
          onToggleSnap={() => setSnap(v => !v)}
          onToggleMarchOut={() => setMarchOut(v => !v)}
          onClearCalipers={() => {
            setCaliperA(null);
            setCaliperB(null);
          }}
          onToggleClick={toggleClick}
          onExportPng={exportPng}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onOpenPulse={onOpenPulse}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={props.isPowered}
        />
      ) : (
        <EcgEmpiricalBento>
          <div className="flex flex-col gap-3.5 min-w-0">
        {/* Global Mute / Audio Feedback Notice */}
        {audioNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="font-mono text-[10px] underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* SQI Gate / Stale Feed Banner */}
        {(status.sqiGated || status.isStale) && !isFrozen && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              status.sqiGateKind === 'ECG_POOR'
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-950/30 text-rose-200'
                  : 'border-rose-400 bg-rose-50 text-rose-900'
                : isDarkMode
                  ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                  : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="font-medium leading-snug break-words">
                {status.isStale
                  ? L.staleBanner
                  : status.sqiGateKind === 'ECG_POOR' && quality?.issue
                    ? `${quality.issue} — ${plain ? 'beat timings paused.' : 'morphological intervals suppressed.'}`
                    : L.sqiBanner}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {status.isStale
                ? 'Feed stalled'
                : status.sqiGateKind === 'HIGH_ARTIFACT' || status.sqiGateKind === 'EPOCH_REJECTED'
                  ? status.artifactPct > 0
                    ? `${status.artifactPct}% artifacts`
                    : 'Epoch rejected'
                  : quality
                    ? `Noise ${(quality.noiseMv * 1000).toFixed(0)} µV`
                    : 'SQI gated'}
            </span>
          </div>
        )}

        {/* Top Action Strip: View Mode (Focus / Lab) + Primary Quick Controls */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="ECG view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="emerald"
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
                ariaLabel="ECG vertical gain"
                value={gain}
                onChange={setGain}
                accent="emerald"
                isDarkMode={isDarkMode}
                options={[
                  { value: 5 as GainMmPerMv, label: plain ? 'Small' : '5 mm/mV' },
                  { value: 10 as GainMmPerMv, label: plain ? 'Normal' : '10 mm/mV' },
                  { value: 20 as GainMmPerMv, label: plain ? 'Big' : '20 mm/mV' }
                ]}
              />
              <ActionToggleButton
                active={clickOn}
                onClick={toggleClick}
                icon={clickOn ? <Volume2 size={11} /> : <VolumeX size={11} />}
                label={clickOn ? (plain ? 'Click On' : 'QRS On') : 'Muted'}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={
                  clickOn
                    ? plain
                      ? 'Mute beat click'
                      : 'Mute QRS beat click'
                    : 'Play a soft 660 Hz tick on each detected heartbeat'
                }
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={toggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={
                  isFrozen
                    ? 'Resume Live'
                    : plain
                      ? 'Pause & Measure'
                      : 'Freeze & Calipers'
                }
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </div>
          }
        />

        {/* Lab Controls Bar: Filter Bank + Mains Notch + Provenance Exports */}
        {viewMode === 'LAB' && (
          <div className={`rounded-xl border p-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0 ${panelCls}`}>
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <ActionSegmentedControl
                ariaLabel="ECG passband filter"
                value={filterMode}
                onChange={setFilterMode}
                accent="cyan"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'MONITOR' as EcgFilterMode, label: plain ? 'Smooth' : 'Monitor 0.5-40 Hz' },
                  { value: 'DIAGNOSTIC' as EcgFilterMode, label: plain ? 'Detailed' : 'Diagnostic 0.05-40 Hz' },
                  { value: 'RAW' as EcgFilterMode, label: 'Raw' }
                ]}
              />
              <select
                value={notch}
                onChange={e => setNotch(Number(e.target.value) as NotchHz)}
                aria-label="Mains notch filter"
                className={`h-8 sm:h-7 px-2 rounded-lg text-[11px] font-mono border transition-colors ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-800 text-slate-200'
                    : 'bg-white border-slate-200 text-slate-800'
                }`}
              >
                <option value={0}>{plain ? 'Hum filter off' : 'Notch off'}</option>
                <option value={50}>{plain ? '50 Hz hum filter' : '50 Hz notch'}</option>
                <option value={60}>{plain ? '60 Hz hum filter' : '60 Hz notch'}</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionToggleButton
                onClick={exportPng}
                disabled={!hasExportData}
                icon={<Download size={11} />}
                label={plain ? 'Save Picture' : 'Export PNG'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Download calibrated 4 s rhythm strip as PNG"
              />
              <ActionToggleButton
                onClick={exportCsv}
                disabled={!hasExportData}
                icon={<FileSpreadsheet size={11} />}
                label={plain ? 'Save CSV' : 'Export CSV (30 s)'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Download up to 30 s of raw and filtered samples with R-peak markers"
              />
            </div>
          </div>
        )}

        {filterMode === 'DIAGNOSTIC' && (
          <div className={`px-0.5 text-[11px] leading-snug break-words ${subtleCls}`}>
            {plain
              ? 'The strap flattens the slow part of each beat. This view gives it back, so the recovery wave shows its full height.'
              : "The strap's own 0.5 Hz high-pass is undone here, down to 0.05 Hz: T waves stand about a third taller and end about 20 ms later than in the raw stream."}
          </div>
        )}

        {/* Primary 60 fps Calibrated Lead-I ECG Strip Stage */}
        <div className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 max-sm:order-[-20] ${panelCls}`}>
          {/* Strip Header: Source Provenance + Sweep / Caliper Tools */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className={`text-[11px] font-semibold leading-snug ${headingCls}`}>
                {isFrozen
                  ? plain
                    ? 'Paused Strip · Tap Two Points to Measure'
                    : 'Frozen 4 s Inspection Window'
                  : plain
                    ? 'Live Electrical Heartbeat Strip (25 mm/s)'
                    : 'Calibrated Lead-I Strip · 25 mm/s · 60 fps'}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                  isSimulating
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/35 text-amber-300'
                      : 'border-amber-400 bg-amber-50 text-amber-800'
                    : status.isPolarPmd
                      ? isDarkMode
                        ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                        : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-900 text-slate-400'
                        : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {sourceLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!isFrozen ? (
                <ActionSegmentedControl
                  ariaLabel="ECG sweep style"
                  value={sweepMode}
                  onChange={setSweepMode}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'ERASE' as SweepMode, label: plain ? 'Still Bar' : 'Still Sweep' },
                    { value: 'SCROLL' as SweepMode, label: 'Scroll' }
                  ]}
                />
              ) : (
                <>
                  <ActionToggleButton
                    active={snap}
                    onClick={() => setSnap(v => !v)}
                    icon={<Magnet size={11} />}
                    label={plain ? 'Snap to Beats' : 'Snap R'}
                    accent="cyan"
                    isDarkMode={isDarkMode}
                  />
                  <ActionToggleButton
                    active={marchOut}
                    onClick={() => setMarchOut(v => !v)}
                    icon={<Ruler size={11} />}
                    label={plain ? 'Repeat Gap' : 'March-Out'}
                    accent="cyan"
                    isDarkMode={isDarkMode}
                  />
                  {(caliperA || caliperB) && (
                    <ActionToggleButton
                      onClick={() => {
                        setCaliperA(null);
                        setCaliperB(null);
                      }}
                      icon={<RotateCcw size={11} />}
                      label="Clear"
                      accent="amber"
                      isDarkMode={isDarkMode}
                    />
                  )}
                </>
              )}
            </div>
          </div>

          {/* Warmup Progress Bar (explicit acquisition state instead of false POOR alarm) */}
          {status.isWarmingUp && !isFrozen && (
            <div className="flex flex-col gap-1 px-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className={`font-medium ${headingCls}`}>{L.warmupLabel}</span>
                <span className={`font-mono tabular-nums text-[10px] ${subtleCls}`}>
                  {streamMeta.peakCount} / 4 beats · {status.warmupPct}%
                </span>
              </div>
              <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full bg-sky-500 transition-all duration-500"
                  style={{ width: `${Math.max(8, status.warmupPct)}%` }}
                />
              </div>
            </div>
          )}

          {/* 60 fps Calibrated Strip Canvas */}
          <div
            ref={stageWrapRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`w-full h-56 rounded-lg border overflow-hidden max-sm:order-[-20] ${
              isFrozen
                ? 'cursor-crosshair border-amber-500/60 touch-none'
                : isDarkMode
                  ? 'border-slate-800/90'
                  : 'border-slate-200'
            }`}
            title={
              isFrozen
                ? plain
                  ? 'Tap two points to measure the time between them'
                  : 'Tap two points to measure; drag M1 or M2 to adjust'
                : undefined
            }
          >
            <CanvasStage
              mode={isFrozen ? 'ondemand' : 'continuous'}
              redrawKey={`${isFrozen}-${gain}-${viewEndT}-${caliperA?.t}-${caliperB?.t}-${marchOut}-${isDarkMode}-${focusedModuleId}`}
              maxFps={60}
              onDraw={handleDrawStrip}
              isMinimized={isHidden}
              isPowered={props.isPowered}
              ariaLabel="Calibrated 25 mm/s Lead-I ECG trace"
            />
          </div>

          {/* Frozen 30 s Overview Scrubber */}
          {isFrozen && frozenRange && (
            <div className="flex flex-col gap-1.5 min-w-0">
              <div
                ref={overviewWrapRef}
                className={`w-full h-9 rounded-md border overflow-hidden cursor-pointer touch-none ${
                  isDarkMode ? 'border-slate-800' : 'border-slate-300'
                }`}
                onPointerDown={e => {
                  overviewDragRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  seekOverview(e.clientX);
                }}
                onPointerMove={e => overviewDragRef.current && seekOverview(e.clientX)}
                onPointerUp={e => {
                  overviewDragRef.current = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                title={plain ? 'Tap or drag to scrub back in time' : 'Tap or drag to scroll through the 30 s buffer'}
              >
                <CanvasStage
                  mode="ondemand"
                  redrawKey={`${viewEndT}-${isDarkMode}-${frozen?.t.length}-${focusedModuleId}`}
                  onDraw={handleDrawOverview}
                  isMinimized={isHidden}
                  isPowered={props.isPowered}
                  ariaLabel="Frozen 30-second strip overview"
                />
              </div>
              <div
                className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono min-w-0 ${
                  isDarkMode ? 'text-amber-300' : 'text-amber-800'
                }`}
              >
                <div className="flex items-start gap-1.5 min-w-[min(210px,100%)] flex-1">
                  <Crosshair size={13} className="shrink-0 mt-0.5" />
                  <span className="leading-snug break-words">
                    {plain
                      ? !caliperA
                        ? 'Tap the trace to place your first point. Drag the bar above to go back in time.'
                        : !caliperB
                          ? 'Tap a second point.'
                          : 'Drag either point to adjust. Tap elsewhere to start over.'
                      : !caliperA
                        ? 'Tap the strip to place M1. Drag the bar above to scroll back.'
                        : !caliperB
                          ? 'Tap a second point for M2.'
                          : 'Drag M1 or M2 to adjust. Tap elsewhere to start over.'}
                  </span>
                </div>
                <span className={`shrink-0 tabular-nums ${subtleCls}`}>
                  -{((frozenRange.last - viewEndT) / 1000).toFixed(1)} s /{' '}
                  {((frozenRange.last - frozenRange.first) / 1000).toFixed(0)} s
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Caliper Readouts (Frozen Mode — Responsive Zero-Overlap Grid) */}
        {isFrozen && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
            <MetricReadout
              label={plain ? 'Time Between' : 'Caliper Δt'}
              value={dtMs !== null ? Math.round(dtMs) : '--'}
              unit="ms"
              provenance={caliperProvenance}
              sublabel={plain ? 'your two points' : 'M2 - M1'}
              accentColor={accentQrs}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={plain ? 'Height Difference' : 'Caliper ΔV'}
              value={dvMv !== null ? `${dvMv >= 0 ? '+' : ''}${dvMv.toFixed(2)}` : '--'}
              unit="mV"
              provenance={caliperProvenance}
              sublabel={plain ? 'between your two points' : filterLabel}
              accentColor={accentAmber}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={plain ? 'As a Heart Rate' : 'Rate Equivalent'}
              value={caliperRate ?? '--'}
              unit={plain ? 'beats/min' : 'BPM'}
              provenance="MODEL"
              sublabel={plain ? 'if beats were this far apart' : '60 000 / Δt'}
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Core Beat Analysis + Smooth Monotone-Spline Median Beat Template */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
          <div
            className={`lg:col-span-3 grid gap-2 sm:gap-2.5 ${
              viewMode === 'FOCUS'
                ? 'grid-cols-1 min-[420px]:grid-cols-2'
                : 'grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3'
            }`}
          >
            <MetricReadout
              label={L.hr}
              value={fmt(liveHr)}
              unit={plain ? 'beats/min' : 'BPM'}
              provenance={beatRateProvenance}
              sublabel={hrSublabel}
              accentColor={accentHr}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.rr}
              value={fmt(displayRrMs)}
              unit="ms"
              provenance={beatRateProvenance}
              sublabel={
                hasCameraBeats
                  ? plain
                    ? 'from fingertip camera'
                    : 'camera PPG median RR'
                  : !status.isFresh
                    ? plain
                      ? 'waiting for beats'
                      : 'awaiting fresh beats'
                    : plain
                      ? 'time between beats'
                      : 'median of 10 beats'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={L.qrs}
              value={status.suppressMorphology ? '--' : fmt(analysis?.qrsMs)}
              unit="ms"
              provenance={primaryProvenance}
              sublabel={
                status.isWarmingUp
                  ? plain
                    ? `warming up (${streamMeta.peakCount}/4)`
                    : `acquiring (${streamMeta.peakCount}/4 beats)`
                  : status.sqiGated
                    ? 'SQI Gated'
                    : status.isStale
                      ? 'Stale Signal'
                      : L.qrsHint
              }
              accentColor={status.sqiGated ? accentQtc : accentQrs}
              isDarkMode={isDarkMode}
            />

            {viewMode === 'LAB' && (
              <>
                <MetricReadout
                  label={L.pr}
                  value={status.suppressMorphology ? '--' : fmt(analysis?.prMs)}
                  unit="ms"
                  provenance={primaryProvenance}
                  sublabel={
                    status.isWarmingUp
                      ? 'acquiring template'
                      : status.sqiGated
                        ? 'SQI Gated'
                        : status.isStale
                          ? 'Stale Signal'
                          : analysis?.template && analysis.prMs === null
                            ? plain
                              ? 'not clear yet'
                              : 'P wave not resolved'
                            : L.prHint
                  }
                  accentColor={status.sqiGated ? accentQtc : accentPr}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={L.qtc}
                  value={status.suppressMorphology ? '--' : fmt(analysis?.qtcBazett)}
                  unit="ms"
                  provenance={primaryProvenance}
                  sublabel={
                    status.isWarmingUp
                      ? 'acquiring template'
                      : status.sqiGated
                        ? 'SQI Gated'
                        : status.isStale
                          ? 'Stale Signal'
                          : plain
                            ? L.qtcHint
                            : analysis?.qtcFridericia
                              ? `QTcF ${Math.round(analysis.qtcFridericia)} · QT ${fmt(analysis.qtMs)}`
                              : L.qtcHint
                  }
                  accentColor={accentQtc}
                  isDarkMode={isDarkMode}
                />
              </>
            )}

            <MetricReadout
              label={L.quality}
              value={qMeta.label}
              provenance={primaryProvenance}
              sublabel={qualitySublabel}
              tooltip={quality?.issue ?? undefined}
              accentColor={qColor}
              isDarkMode={isDarkMode}
            />
          </div>

          <div className="lg:col-span-2 flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <span className={`text-[11px] font-medium tracking-wide ${subtleCls}`}>
                {L.templateTitle}
              </span>
              {!status.suppressMorphology && tplStats.rAmpMv !== null && (
                <span className={`text-[10px] font-mono tabular-nums ${subtleCls}`}>
                  R {tplStats.rAmpMv.toFixed(2)} mV
                  {tplStats.trRatio !== null ? ` · T/R ${tplStats.trRatio.toFixed(2)}` : ''}
                </span>
              )}
            </div>
            <div
              className={`w-full h-44 lg:h-full min-h-[11rem] rounded-lg border overflow-hidden ${
                isDarkMode ? 'border-slate-800/90' : 'border-slate-200'
              }`}
            >
              <CanvasStage
                mode="ondemand"
                redrawKey={`${analysis?.template?.values.length}-${analysis?.template?.nBeats}-${analysis?.qtMs}-${analysis?.qrsMs}-${gain}-${isDarkMode}-${globalLens}-${status.sourceMode}-${status.effectiveQualityLevel}-${status.sqiGated}-${streamMeta.peakCount}-${focusedModuleId}`}
                onDraw={handleDrawTemplate}
                isMinimized={isHidden}
                isPowered={props.isPowered}
                ariaLabel="Median beat template with P, QRS and T fiducial markers"
              />
            </div>
          </div>
        </div>

        {/* Quiet Focus Mode Footer Action to Lab Inspector */}
        {viewMode === 'FOCUS' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]">
            <span className={`font-mono text-[10px] ${subtleCls}`}>
              {filterLabel} · {notchLabel}
              {!status.suppressMorphology && analysis?.qtcBazett
                ? ` · QTcB ${Math.round(analysis.qtcBazett)} ms`
                : ''}
            </span>
            <button
              type="button"
              onClick={() => setViewMode('LAB')}
              className={`font-medium hover:underline ${
                isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
              }`}
            >
              {plain
                ? 'Open Full Science (Filters, Recharge, Breathing Wave, Export) ->'
                : 'Open Lab Inspector (Filters, Notch, PR/QTc, QTVI, EDR, Export) ->'}
            </button>
          </div>
        )}

        {/* LAB INSPECTOR — Dual-Lane Rhythm & EDR, Berger QTVI, and Cardiac Phase Gating */}
        {viewMode === 'LAB' && (
          <div className="flex flex-col gap-3 min-w-0">
            {/* Dual-Lane Beat-to-Beat HR Tachogram + Single-Lead Slope-Range EDR */}
            <div className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${panelCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className={`text-[11px] font-semibold ${headingCls}`}>{L.edrTitle}</span>
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider ${
                      isDarkMode ? 'text-cyan-400/90' : 'text-cyan-700'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" aria-hidden="true" />
                    Model
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums">
                  {effectiveChestRespBpm !== undefined && effectiveChestRespBpm > 0 && (
                    <span className={subtleCls}>
                      Chest ACC {effectiveChestRespBpm.toFixed(1)}/m
                    </span>
                  )}
                  {linkedPacer.running && linkedPacer.rateBpm !== null && (
                    <span className={isDarkMode ? 'text-violet-300' : 'text-violet-700'}>
                      Pacer {linkedPacer.rateBpm.toFixed(1)}/m
                    </span>
                  )}
                  {onOpenBreathPacer && (
                    <button
                      type="button"
                      onClick={onOpenBreathPacer}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-500'
                      }`}
                    >
                      <Wind size={10} />
                      <span>Breath Pacer</span>
                    </button>
                  )}
                </div>
              </div>
              <div
                className={`w-full h-40 rounded-lg border overflow-hidden ${
                  isDarkMode ? 'border-slate-800/90' : 'border-slate-200'
                }`}
              >
                <CanvasStage
                  mode="ondemand"
                  redrawKey={`${tachogram.points.length}-${edrCurve.length}-${edrBpm}-${edrPhaseLabel}-${isDarkMode}-${globalLens}-${status.isFresh}-${focusedModuleId}`}
                  onDraw={handleDrawRhythmEdr}
                  isMinimized={isHidden}
                  isPowered={props.isPowered}
                  ariaLabel="Beat-to-beat heart rate tachogram and ECG-derived respiration wave"
                />
              </div>
            </div>

            {/* Lab Research Telemetry Cards: QT Variability + Cardiac Phase Gating */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {/* QT Variability */}
              <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2 min-w-0 font-mono tabular-nums text-xs ${cardCls}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`text-[10px] uppercase tracking-wide leading-snug break-words ${subtleCls}`}>
                    {L.qtviTitle}
                  </span>
                </div>

                <div className={`text-sm font-semibold ${headingCls}`}>
                  {status.sqiGated ? (
                    <span className={isDarkMode ? 'text-rose-400' : 'text-rose-700'}>
                      Suppressed — SQI Gate Active
                    </span>
                  ) : status.isStale ? (
                    <span className={subtleCls}>Paused — Awaiting Fresh ECG</span>
                  ) : !status.isPolarPmd && !isSimulating ? (
                    <span className={subtleCls}>Requires 130 Hz raw ECG stream</span>
                  ) : (
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      {qtvi?.ready && (
                        <span>{plain ? `Spread ${Math.sqrt(qtvi.qtVarMs2).toFixed(1)} ms` : `QTVI ${qtvi.qtvi.toFixed(2)}`}</span>
                      )}
                      <span className={qtSteady.tone === 'none' ? subtleCls : `text-xs ${QT_TONE[isDarkMode ? 'dark' : 'light'][qtSteady.tone]}`}>
                        {qtSteady.text}
                      </span>
                    </span>
                  )}
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] ${subtleCls}`}>
                  <span>
                    {qtvi && qtvi.qtMeanMs > 0
                      ? `QT ${fmt(qtvi.qtMeanMs)} ms · RR ${fmt(qtvi.rrMeanMs)} ms`
                      : plain
                        ? 'Needs about a minute of clean beats'
                        : 'Needs 60 clean paired beats'}
                  </span>
                  <span className="leading-snug break-words">
                    {isSimulating
                      ? plain
                        ? 'Demo heart'
                        : 'Simulated Lead-I'
                      : plain
                        ? 'Sensor noise is taken off'
                        : `Noise per QT reading ${(qtvi?.qtNoiseMs ?? 0).toFixed(1)} ms, taken off`}
                  </span>
                </div>
              </div>

              {/* Predictive Cardiac Phase Window (ec-Systole / ec-Diastole) */}
              <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2 min-w-0 font-mono tabular-nums text-xs ${cardCls}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`text-[10px] uppercase tracking-wide leading-snug break-words ${subtleCls}`}>
                    {L.phaseTitle}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] uppercase tracking-wider shrink-0 ${
                      isDarkMode ? 'text-cyan-400/90' : 'text-cyan-700'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" aria-hidden="true" />
                    Model
                  </span>
                </div>

                <div className={`text-sm font-semibold ${headingCls}`}>
                  {phasePred ? (
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span>Expected R-R {Math.round(phasePred.expectedRrMs)} ms</span>
                      <span className={`text-xs ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                        {Math.round(phasePred.confidence * 100)}% stability
                      </span>
                    </span>
                  ) : (
                    <span className={subtleCls}>
                      {status.sqiGated
                        ? 'Paused — SQI Gate Active'
                        : status.isFresh
                          ? `Calibrating phase gate (${streamMeta.peakCount}/4 beats)...`
                          : 'Awaiting live ECG beats'}
                    </span>
                  )}
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] ${subtleCls}`}>
                  <span>
                    {phasePred
                      ? `Systole R+180..320 ms · Diastole R+450..${Math.max(490, Math.round(phasePred.expectedRrMs - 50))} ms`
                      : 'Baroreceptor active vs quiet gating'}
                  </span>
                  {analysis?.filterGroupDelayMs !== undefined && status.isFresh && (
                    <span>Group delay -{analysis.filterGroupDelayMs.toFixed(1)} ms</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <DualLensPanel
          laymanTitle="A Live Picture of Each Heartbeat's Electrical Spark"
          laymanBody="Every heartbeat starts with a tiny electrical wave. This strip draws that signal on standard graph paper so timing and heights stay honest. Your last ten beats are also averaged into one typical beat shape. A chest strap reads one angle only, so treat it as a personal rhythm and biofeedback view, not a medical diagnosis."
          laymanTakeaway="Green badge = clean signal. Your typical beat shape should look steady from minute to minute."
          classicalTitle="Calibrated Single-Lead Surface ECG"
          classicalBody="Square 1 mm boxes at 25 mm/s (40 ms) and 5/10/20 mm/mV, baseline on a major line, with a 1 mV x 200 ms calibration pulse. Monitor mode applies a 0.5-40 Hz biquad filter plus optional 50/60 Hz mains notch; Diagnostic mode widens it to 0.05-40 Hz and undoes the strap's own 0.5 Hz high-pass (its corner was read off real recordings: the T-to-P line is flat once it is undone). R peaks use a Pan-Tompkins detector with 3-point parabolic sub-sample refinement and analytical filter group-delay compensation; PR, QRS and QT derive from the 10-beat median template, QTVI from each beat's ST-T stretched onto one reference wave with the noise variance taken off; all are gated during poor SQI or high artifact burden."
          classicalFormula="QTcB = QT / sqrt(RR)  |  QTcF = QT / cbrt(RR)  |  1 small box = 40 ms x (1/gain) mV"
          frontierTitle="Cardiac Electric Dipole & Tissue Matrix"
          frontierBody="Each ventricular depolarization generates the body's strongest rhythmic electric dipole (~1-2 mV at the chest surface), conducted through hydrated collagen networks. The averaged beat is a stable fingerprint of that dipole; respiratory modulation of its QRS slope envelope reveals thoracic field coupling while shifts in the repolarization window track slower autonomic tone."
          frontierCitation="Oschman & Oschman (2015) — The Living Matrix Dipole · Berger et al. (1997) QTVI"
          isDarkMode={isDarkMode}
        />
      </div>
        </EcgEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
