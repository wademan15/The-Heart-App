import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Brain } from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import type { BreathPhase } from '../../types';
import type { CanvasDrawContext } from '../shared/CanvasStage';
import {
  MetricProvenance,
  ScienceLens,
  useLens
} from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { CoherenceMemoryIntuitiveBento } from './coherenceMemory/CoherenceMemoryIntuitiveBento';
import { CoherenceMemoryEmpiricalBento } from './coherenceMemory/CoherenceMemoryEmpiricalBento';
import {
  buildCalmJournalIntuitiveCoaching,
  computeCalmJournalIntuitiveSummary
} from './coherenceMemory/coherenceMemoryIntuitiveCanvas';
import {
  appendCoherenceSession,
  buildCoherenceCsv,
  CIRCADIAN_BUCKET_META,
  CIRCADIAN_BUCKETS,
  CircadianBucket,
  CoherenceSessionRecord,
  computeCircadianBaselines,
  computeOptimalResonance,
  deleteCoherenceSession,
  getCircadianBucket,
  loadCoherenceSessions,
  saveCoherenceSessions,
  SESSION_CONTEXT_TAGS,
  SessionContextTag,
  subscribeCoherenceSessions,
  updateCoherenceSessionNote
} from '../../services/coherenceMemory';
import {
  getPersonalResonanceProfile,
  savePersonalResonanceProfile,
  subscribePersonalResonanceProfile,
  type PersonalResonanceProfile
} from '../../services/resonanceProfileStore';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { useCoarsePointer } from '../../hooks/useCoarsePointer';
import { exportSessionSummaryPng } from '../../services/sessionCardExporter';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { audioArbiter } from '../../services/audioArbiter';
import { coherenceMemoryAudio } from '../../services/coherence_memoryAudio';
import {
  aggregateRollingWindow,
  buildResonanceProfileFromMemory,
  buildTrendPlotCache,
  computeArchiveHighlights,
  computeCadenceSplitWithRatio,
  computeGuardedPersonalZScores,
  evaluateLoggingGuard,
  LiveTelemetrySample,
  MIN_SETTLED_SAMPLES,
  parseAndMergeCoherenceImport,
  reconcileResonanceGuidance,
  resolveActivePacedCadence,
  ROLLING_WINDOW_SEC,
  SIGNAL_STALE_MS
} from '../../services/coherence_memoryDsp';

interface CoherenceMemoryModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  syntropyIndex: number;
  currentCadenceBpm: number | null;
  onApplyRecommendedCadence: (cadenceBpm: number, inhaleSec: number, exhaleSec: number) => void;
  isConnected?: boolean;
  isSimulating?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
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
  chestRespBpm?: number;
  rrIntervals?: number[];
  lastBeatTime?: number;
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

type StageView = 'TREND' | 'CIRCADIAN' | 'CADENCE';
type AutoIntervalMin = 0 | 3 | 5 | 10;

interface HoverSelection {
  view: StageView;
  trendIdx: number;
  circadianBucket: CircadianBucket | null;
  cadenceBinIdx: number;
}

const EMPTY_HOVER: HoverSelection = {
  view: 'TREND',
  trendIdx: -1,
  circadianBucket: null,
  cadenceBinIdx: -1
};

const BUCKET_FILTERS: { value: 'ALL' | CircadianBucket; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'MORNING', label: 'Morn' },
  { value: 'AFTERNOON', label: 'Aftn' },
  { value: 'EVENING', label: 'Eve' },
  { value: 'NIGHT', label: 'Night' }
];

const AUTO_INTERVAL_OPTIONS: { value: AutoIntervalMin; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 3, label: '3m' },
  { value: 5, label: '5m' },
  { value: 10, label: '10m' }
];

interface MemoryLensCopy {
  title: string;
  unitBpm: string;
  recordBtn: string;
  applyPrefix: string;
  tryStarterPrefix: string;
  chimeOn: string;
  chimeOff: string;
  autoLabel: string;
  historyLabel: string;
  tagLabel: string;
  notePlaceholder: string;
  tabTrend: string;
  tabCircadian: string;
  tabCadence: string;
  legendCoh: string;
  legendRmssd: string;
  legendSyn: string;
  legendCircMean: string;
  legendCircLive: string;
  legendCadPeak: string;
  legendCadObs: string;
  legendCadPacer: string;
  legendCadRf: string;
  headerLearned: string;
  headerCalibrated: string;
  headerWarmup: string;
  zCardLabel: (bucket: string) => string;
  cadenceCardLabel: string;
  momentumLabel: string;
  peakWindowLabel: string;
  ledgerCardLabel: string;
  ledgerUnit: string | undefined;
  sqiBannerTitle: string;
  sqiBannerBody: (pct: number) => string;
  simBannerTitle: string;
  simBannerBody: string;
  syncRfBtn: string;
  pictureBtn: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', MemoryLensCopy> = {
  INTUITIVE: {
    title: 'Calm Journal',
    unitBpm: 'breaths/min',
    recordBtn: 'Save now',
    applyPrefix: 'Use',
    tryStarterPrefix: 'Try',
    chimeOn: 'Chime on',
    chimeOff: 'Chime off',
    autoLabel: 'Auto-save',
    historyLabel: 'History',
    tagLabel: 'Label',
    notePlaceholder: 'Add a note if you like (e.g. after a walk, quiet room)...',
    tabTrend: 'Progress Curve',
    tabCircadian: 'Time of Day',
    tabCadence: 'Best Pace Map',
    legendCoh: 'Calm %',
    legendRmssd: 'Heart flex',
    legendSyn: 'Order',
    legendCircMean: 'Usual calm',
    legendCircLive: 'Now',
    legendCadPeak: 'Best pace',
    legendCadObs: 'Your results',
    legendCadPacer: 'Current pace',
    legendCadRf: 'Saved RF',
    headerLearned: 'Sweet Spot',
    headerCalibrated: 'Your Pace',
    headerWarmup: 'Learning',
    zCardLabel: bucket => `vs. ${bucket} Normal`,
    cadenceCardLabel: 'Best Breathing Pace',
    momentumLabel: 'Recent Trend',
    peakWindowLabel: 'Best Time of Day',
    ledgerCardLabel: 'Saved',
    ledgerUnit: undefined,
    sqiBannerTitle: 'Paused for noisy signal',
    sqiBannerBody: pct =>
      `Heart sensor signal is noisy right now (${pct}% glitches). Hold still or moisten the strap before saving.`,
    simBannerTitle: 'Demo mode active',
    simBannerBody:
      'Your saved history and personal baselines stay protected while demo mode is running.',
    syncRfBtn: 'Save as My Pace',
    pictureBtn: 'Picture'
  },
  CLASSICAL: {
    title: 'Adaptive Coherence Memory & Circadian Baseline',
    unitBpm: 'BPM',
    recordBtn: 'Record Snapshot',
    applyPrefix: 'Apply',
    tryStarterPrefix: 'Test',
    chimeOn: 'Chime On',
    chimeOff: 'Muted',
    autoLabel: 'Auto',
    historyLabel: 'Ledger',
    tagLabel: 'Tag',
    notePlaceholder: 'Optional session note (e.g. post-walk, quiet room)...',
    tabTrend: 'Longitudinal Trend',
    tabCircadian: 'Circadian 24h',
    tabCadence: 'Cadence Landscape',
    legendCoh: 'Coh %',
    legendRmssd: 'RMSSD',
    legendSyn: 'Syntropy',
    legendCircMean: 'Mean Coh (±1σ)',
    legendCircLive: 'Live Now',
    legendCadPeak: 'Learned Peak',
    legendCadObs: 'Observed Bin',
    legendCadPacer: 'Active Pacer',
    legendCadRf: 'Profile RF',
    headerLearned: 'Learned',
    headerCalibrated: 'Calibrated RF',
    headerWarmup: 'Warmup',
    zCardLabel: bucket => `${bucket} Z-Score`,
    cadenceCardLabel: 'Optimal Cadence',
    momentumLabel: 'Momentum Δ',
    peakWindowLabel: 'Peak Window',
    ledgerCardLabel: 'Stored Ledger',
    ledgerUnit: 'runs',
    sqiBannerTitle: 'SQI Guard Active — Logging Paused',
    sqiBannerBody: pct =>
      `Epoch rejected or artifact rate elevated (${pct}% > 20%). Rolling buffer and snapshot logging are paused to protect baselines.`,
    simBannerTitle: 'Simulation Mode — Local Baselines Read-Only',
    simBannerBody:
      'Synthetic telemetry is excluded from localStorage archives and personal RF profile sync.',
    syncRfBtn: 'Sync to RF Profile',
    pictureBtn: 'PNG Card'
  }
};

function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function confidenceLabel(conf: 'LOW' | 'BUILDING' | 'HIGH', lens: ScienceLens): string {
  if (lens === 'INTUITIVE') {
    return conf === 'HIGH' ? 'strong' : conf === 'BUILDING' ? 'growing' : 'early';
  }
  return conf.toLowerCase();
}

export const CoherenceMemoryModule: React.FC<CoherenceMemoryModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
  coherenceScore,
  syntropyIndex,
  currentCadenceBpm,
  onApplyRecommendedCadence,
  isConnected = false,
  isSimulating = false,
  epochRejected = false,
  artifactRate = 0,
  pacerState: _pacerState,
  isPacerRunning,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  chestRespBpm: _chestRespBpm,
  rrIntervals,
  lastBeatTime,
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
  const { lens, isIntuitive } = useLens();
  const isTouch = useCoarsePointer();
  const copy = isIntuitive ? LENS_COPY.INTUITIVE : LENS_COPY.CLASSICAL;
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const [records, setRecords] = useState<CoherenceSessionRecord[]>(() => loadCoherenceSessions());
  const [sharedProfile, setSharedProfile] = useState<PersonalResonanceProfile | null>(() =>
    getPersonalResonanceProfile()
  );
  const [stageView, setStageView] = useState<StageView>('TREND');
  const [filterBucket, setFilterBucket] = useState<'ALL' | CircadianBucket>('ALL');
  const [currentBucket, setCurrentBucket] = useState<CircadianBucket>(() => getCircadianBucket());

  // Capture & sanctuary controls
  const [captureSettled, setCaptureSettled] = useState<boolean>(true);
  const [selectedTag, setSelectedTag] = useState<SessionContextTag | undefined>(undefined);
  const [draftNote, setDraftNote] = useState<string>('');
  const [autoIntervalMin, setAutoIntervalMin] = useState<AutoIntervalMin>(0);
  const [autoRemainingSec, setAutoRemainingSec] = useState<number>(0);
  const [audioCuesEnabled, setAudioCuesEnabled] = useState<boolean>(false);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [bufferCount, setBufferCount] = useState<number>(0);
  const [isFeedStale, setIsFeedStale] = useState<boolean>(false);
  const [hoverSel, setHoverSel] = useState<HoverSelection>(EMPTY_HOVER);

  // Ledger & safety states
  const [showLedger, setShowLedger] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState<string>('');
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pointerRef = useRef<{ x: number; y: number; inside: boolean }>({
    x: 0,
    y: 0,
    inside: false
  });
  const cadenceHitBoxesRef = useRef<{ x: number; w: number; cadenceBpm: number; count: number }[]>(
    []
  );
  const lastHoverKeyRef = useRef<string>('');

  // Unified breath pacer linkage (single source of truth; never spawns an internal pacer)
  const dockedBreath = useDockedBreathSnapshot();
  const pacerActive = Boolean(dockedBreath?.isRunning || isPacerRunning);
  const activePacedCadenceBpm = useMemo(
    () =>
      resolveActivePacedCadence({
        dockedBreathPresent: dockedBreath !== null,
        dockedBreathRunning: Boolean(dockedBreath?.isRunning),
        dockedBreathRateBpm: dockedBreath?.rateBpm ?? null,
        isPacerRunning,
        currentCadenceBpm
      }),
    [dockedBreath, isPacerRunning, currentCadenceBpm]
  );

  // Strict real-hardware-only logging & SQI guard
  const guard = useMemo(
    () =>
      evaluateLoggingGuard({
        isConnected,
        isSimulating,
        bpm,
        epochRejected,
        artifactRate,
        isFeedStale,
        captureSettled,
        bufferCount
      }),
    [
      isConnected,
      isSimulating,
      bpm,
      epochRejected,
      artifactRate,
      isFeedStale,
      captureSettled,
      bufferCount
    ]
  );

  // Latest live metrics ref (prevents tearing down intervals or 60 fps canvas loop on beat ticks)
  const liveRef = useRef<LiveTelemetrySample>({
    bpm: bpm || 0,
    rmssd: rmssd || 0,
    coherenceScore: coherenceScore || 0,
    syntropyIndex: syntropyIndex || 0,
    cadenceBpm: activePacedCadenceBpm,
    ts: Date.now()
  });
  liveRef.current = {
    bpm: bpm || 0,
    rmssd: rmssd || 0,
    coherenceScore: coherenceScore || 0,
    syntropyIndex: syntropyIndex || 0,
    cadenceBpm: activePacedCadenceBpm,
    ts: Date.now()
  };

  const guardRef = useRef(guard);
  guardRef.current = guard;

  const rollingBufferRef = useRef<LiveTelemetrySample[]>([]);

  // 60 fps visual glide state & preallocated scratch buffers (zero GC churn per frame)
  const animRef = useRef({
    livePrimed: false,
    liveCoh: 0,
    liveRmssd: 0,
    maxRmssd: 100,
    barsPrimed: false,
    circadianBars: new Float32Array(4),
    binsPrimed: false,
    cadenceBars: new Float32Array(9),
    pacerPrimed: false,
    pacerBpm: 6.0
  });

  const scratchRef = useRef({
    xs: new Float32Array(64),
    cohYs: new Float32Array(64),
    rmssdYs: new Float32Array(64),
    synXs: new Float32Array(64),
    synYs: new Float32Array(64),
    envXs: new Float32Array(12),
    envYs: new Float32Array(12)
  });

  // Subscribe to cross-module coherence sessions & shared PersonalResonanceProfile store
  useEffect(() => subscribeCoherenceSessions(setRecords), []);
  useEffect(() => subscribePersonalResonanceProfile(setSharedProfile), []);

  // Sync opt-in audio cue state & global master mute (zero UI desync)
  useEffect(() => coherenceMemoryAudio.subscribe(setAudioCuesEnabled), []);
  useEffect(() => audioArbiter.subscribeMute(setMasterMuted), []);

  // Pause/suspend native audio when hidden, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      coherenceMemoryAudio.disable();
    }
    return () => {
      coherenceMemoryAudio.disable();
    };
  }, [isHidden, isPowered]);

  // Keep circadian bucket fresh across hour boundaries (paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const syncBucket = () => {
      const next = getCircadianBucket();
      setCurrentBucket(prev => (prev === next ? prev : next));
    };
    syncBucket();
    const timer = window.setInterval(syncBucket, 60_000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered]);

  // Track heartbeat freshness when optional lastBeatTime prop is wired
  const lastBeatTimeRef = useRef(lastBeatTime);
  lastBeatTimeRef.current = lastBeatTime;

  useEffect(() => {
    if (isHidden || !isPowered || !isConnected || isSimulating || typeof lastBeatTime !== 'number') {
      setIsFeedStale(false);
      return;
    }
    const checkFresh = () => {
      const t = lastBeatTimeRef.current;
      const stale = typeof t === 'number' && t > 0 && Date.now() - t > SIGNAL_STALE_MS;
      setIsFeedStale(prev => (prev === stale ? prev : stale));
    };
    checkFresh();
    const timer = window.setInterval(checkFresh, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, isConnected, isSimulating, typeof lastBeatTime]);

  // Empty-buffer reset when rrIntervals clears to []
  useEffect(() => {
    if (rrIntervals !== undefined && rrIntervals.length === 0) {
      rollingBufferRef.current = [];
      setBufferCount(0);
      animRef.current.livePrimed = false;
    }
  }, [rrIntervals]);

  // Reset bar/bin animation caches when local records clear
  useEffect(() => {
    if (records.length === 0) {
      animRef.current.barsPrimed = false;
      animRef.current.binsPrimed = false;
    }
  }, [records.length]);

  // Reset hover readout when view or filter changes
  useEffect(() => {
    lastHoverKeyRef.current = `${stageView}|-1||-1`;
    setHoverSel({ ...EMPTY_HOVER, view: stageView });
  }, [stageView, filterBucket]);

  // Immediately clear rolling buffer on disconnect, simulation, SQI rejection, stale feed, hidden, or power-off
  useEffect(() => {
    if (isHidden || !isPowered || !guard.canSampleRolling) {
      rollingBufferRef.current = [];
      setBufferCount(0);
      if (!isConnected || isSimulating || bpm <= 0) {
        animRef.current.livePrimed = false;
      }
    }
  }, [isHidden, isPowered, guard.canSampleRolling, isConnected, isSimulating, bpm]);

  // 15-second rolling telemetry sampler for clean settled snapshots (strictly real hardware + SQI clean + visible)
  useEffect(() => {
    if (isHidden || !isPowered || !guard.canSampleRolling) {
      return;
    }
    const timer = window.setInterval(() => {
      const g = guardRef.current;
      const snap = liveRef.current;
      if (!g.canSampleRolling || snap.bpm <= 0) return;
      const buf = rollingBufferRef.current;
      buf.push({ ...snap, ts: Date.now() });
      if (buf.length > ROLLING_WINDOW_SEC) {
        buf.shift();
      }
      setBufferCount(prev => (prev === buf.length ? prev : buf.length));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, guard.canSampleRolling]);

  // Auto-dismiss destructive clear confirmation after 4.5s
  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  // Auto-clear transient status message after 6s
  useEffect(() => {
    if (!statusMessage) return;
    const t = window.setTimeout(() => setStatusMessage(null), 6000);
    return () => window.clearTimeout(t);
  }, [statusMessage]);

  const baselines = useMemo(() => computeCircadianBaselines(records), [records]);
  const recommendation = useMemo(
    () => computeOptimalResonance(records, currentBucket),
    [records, currentBucket]
  );
  const guidance = useMemo(
    () => reconcileResonanceGuidance(recommendation, sharedProfile, records),
    [recommendation, sharedProfile, records]
  );
  const archiveHighlights = useMemo(() => computeArchiveHighlights(records), [records]);

  const currentBucketStats = baselines[currentBucket];
  const personalZ = useMemo(
    () => computeGuardedPersonalZScores({ coherenceScore, rmssd }, currentBucketStats, guard),
    [coherenceScore, rmssd, currentBucketStats, guard]
  );

  const filteredRecordsChrono = useMemo(() => {
    const list =
      filterBucket === 'ALL' ? records : records.filter(r => r.circadianBucket === filterBucket);
    return list.slice(0, 40).reverse();
  }, [records, filterBucket]);

  const filteredLedgerNewest = useMemo(() => {
    return filterBucket === 'ALL'
      ? records
      : records.filter(r => r.circadianBucket === filterBucket);
  }, [records, filterBucket]);

  // Precomputed typed-array plot geometry outside the 60 fps canvas draw loop
  const trendCache = useMemo(
    () => buildTrendPlotCache(filteredRecordsChrono),
    [filteredRecordsChrono]
  );

  const recordSnapshotInternal = useCallback(
    (modeKind: 'manual' | 'auto') => {
      const g = guardRef.current;
      if (g.reason === 'SIMULATION_ACTIVE') {
        if (modeKind === 'manual') {
          setStatusMessage(
            'Simulation active — snapshots are disabled to keep your personal history clean.'
          );
        }
        return;
      }
      if (g.reason === 'SENSOR_OFFLINE') {
        if (modeKind === 'manual') {
          setStatusMessage('Sensor offline — connect a live heart sensor before recording a snapshot.');
        }
        return;
      }
      if (g.reason === 'SQI_REJECTED') {
        if (modeKind === 'manual') {
          setStatusMessage(
            'Signal quality too noisy (epoch rejected or >20% artifacts) — wait for clean sinus rhythm.'
          );
        }
        return;
      }
      if (g.reason === 'FEED_STALE') {
        if (modeKind === 'manual') {
          setStatusMessage('Live heartbeat stream stalled — waiting for fresh R-R intervals.');
        }
        return;
      }
      if (!g.canPersistSnapshot) return;

      const wantSettled = modeKind === 'auto' ? true : captureSettled;
      const agg = aggregateRollingWindow(
        rollingBufferRef.current,
        liveRef.current,
        wantSettled,
        Date.now()
      );

      if (modeKind === 'auto' && !agg.usedSettled) {
        // Auto-checkpoints wait for at least MIN_SETTLED_SAMPLES clean ticks
        return;
      }
      if (agg.stale || agg.sample.bpm <= 0) {
        if (modeKind === 'manual') {
          setStatusMessage('Telemetry buffer is stale or empty — waiting for live heartbeats.');
        }
        return;
      }

      const bucketNow = getCircadianBucket();
      setCurrentBucket(bucketNow);

      const trimmedNote = modeKind === 'manual' ? draftNote.trim().slice(0, 200) : undefined;
      const tagToSave: SessionContextTag | undefined =
        modeKind === 'auto' ? 'Auto' : selectedTag;

      const updated = appendCoherenceSession({
        bpm: Math.round(agg.sample.bpm || 0),
        rmssd: +(agg.sample.rmssd || 0).toFixed(1),
        coherenceScore: Math.round(agg.sample.coherenceScore || 0),
        syntropyIndex: Math.round(agg.sample.syntropyIndex || 0),
        breathCadenceBpm:
          agg.sample.cadenceBpm !== null ? +agg.sample.cadenceBpm.toFixed(1) : null,
        sourceMetricType: 'SPECTRAL',
        tag: tagToSave,
        captureMode: modeKind === 'auto' ? 'auto' : agg.usedSettled ? 'settled' : 'instant',
        note: trimmedNote || undefined
      });

      if (modeKind === 'manual') {
        setDraftNote('');
      }

      const modeLabel =
        modeKind === 'auto'
          ? 'auto-checkpoint'
          : agg.usedSettled
            ? `${Math.min(ROLLING_WINDOW_SEC, agg.sampleCount)}s settled`
            : 'instant';

      setStatusMessage(
        `Saved ${CIRCADIAN_BUCKET_META[bucketNow].label.toLowerCase()} ${modeLabel} snapshot (${Math.round(agg.sample.coherenceScore)}% coh · ${updated.length} stored).`
      );

      coherenceMemoryAudio.playCue('snapshot');
    },
    [captureSettled, draftNote, selectedTag]
  );

  // Eyes-closed Auto-Checkpoint countdown loop (strictly paused when hidden, powered off, noisy, simulating, or offline)
  const autoSaveRef = useRef(recordSnapshotInternal);
  autoSaveRef.current = recordSnapshotInternal;

  useEffect(() => {
    if (isHidden || !isPowered || autoIntervalMin === 0 || !guard.canPersistSnapshot) {
      setAutoRemainingSec(0);
      return;
    }
    const intervalSec = autoIntervalMin * 60;
    setAutoRemainingSec(intervalSec);

    const timer = window.setInterval(() => {
      setAutoRemainingSec(prev => {
        if (prev <= 1) {
          autoSaveRef.current('auto');
          return intervalSec;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, autoIntervalMin, guard.canPersistSnapshot]);

  const handleToggleAudioCues = useCallback(() => {
    if (coherenceMemoryAudio.isEnabled()) {
      coherenceMemoryAudio.disable();
      return;
    }
    const ok = coherenceMemoryAudio.enable();
    if (!ok) {
      setStatusMessage('Master audio is muted — unmute global app audio to enable chimes.');
      return;
    }
    coherenceMemoryAudio.playCue('cadence');
  }, []);

  const handleApplyCadence = useCallback(
    (cadenceBpm: number, inhaleSec?: number, exhaleSec?: number, exhaleRatio?: number) => {
      const split =
        inhaleSec && exhaleSec
          ? {
              inhaleSec,
              exhaleSec,
              inhaleFrac: +(inhaleSec / Math.max(0.5, inhaleSec + exhaleSec)).toFixed(3)
            }
          : computeCadenceSplitWithRatio(cadenceBpm, exhaleRatio);

      onApplyRecommendedCadence(cadenceBpm, split.inhaleSec, split.exhaleSec);
      if (onSetPacerRate) {
        onSetPacerRate(cadenceBpm, true, split.inhaleFrac);
      } else if (dockedBreath?.onSetRateBpm) {
        dockedBreath.onSetRateBpm(cadenceBpm, false, split.inhaleFrac);
      }

      setStatusMessage(
        isIntuitive
          ? `Set breathing guide to ${cadenceBpm.toFixed(1)} breaths/min (${split.inhaleSec}s in, ${split.exhaleSec}s out).`
          : `Applied ${cadenceBpm.toFixed(1)} BPM (${split.inhaleSec}s in / ${split.exhaleSec}s out) to Breath Pacer.`
      );
      coherenceMemoryAudio.playCue('cadence');
    },
    [dockedBreath, isIntuitive, onApplyRecommendedCadence, onSetPacerRate]
  );

  const handleStopLinkedPacer = useCallback(() => {
    if (onStopPacer) {
      onStopPacer();
    } else if (dockedBreath?.isRunning && dockedBreath.onToggleRun) {
      dockedBreath.onToggleRun();
    }
  }, [dockedBreath, onStopPacer]);

  const handleSyncToResonanceProfile = useCallback(() => {
    if (!guard.canSyncResonanceProfile) {
      setStatusMessage(
        isSimulating
          ? 'Profile sync is disabled during simulation.'
          : !isConnected
            ? 'Connect live hardware before updating your Personal RF profile.'
            : 'Wait for clean sinus signal quality before syncing your Personal RF profile.'
      );
      return;
    }
    const payload = buildResonanceProfileFromMemory(recommendation);
    if (!payload) {
      setStatusMessage('Record at least 3 paced snapshots before publishing a Personal RF profile.');
      return;
    }
    const saved = savePersonalResonanceProfile(payload);
    if (saved) {
      setStatusMessage(
        isIntuitive
          ? `Saved ${saved.rateBpm.toFixed(1)} breaths/min as your shared personal pace across the app.`
          : `Synced ${saved.rateBpm.toFixed(1)} BPM to shared Personal RF profile (Mayer Wave & Breath Pacer).`
      );
      coherenceMemoryAudio.playCue('sync');
    }
  }, [guard.canSyncResonanceProfile, isConnected, isIntuitive, isSimulating, recommendation]);

  const handleExportJson = () => {
    const blob = new Blob(
      [JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), records }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heart-coherence-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${records.length} session records to JSON.`);
    coherenceMemoryAudio.playCue('export');
  };

  const handleExportCsv = () => {
    const csv = buildCoherenceCsv(records);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heart-coherence-memory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${records.length} session records to CSV.`);
    coherenceMemoryAudio.playCue('export');
  };

  const handleExportPngCard = () => {
    const filename = exportSessionSummaryPng({
      bpm: guard.isHardwareLive ? bpm : 0,
      rmssd: guard.isHardwareLive ? rmssd : 0,
      coherenceScore: guard.isHardwareLive ? coherenceScore : 0,
      syntropyIndex: guard.isHardwareLive ? syntropyIndex : 0,
      optimalCadenceBpm: guidance.actionCadenceBpm,
      recommendedInhaleSec: guidance.inhaleSec,
      recommendedExhaleSec: guidance.exhaleSec,
      circadianBucket: currentBucket,
      bucketMeanCoherence:
        currentBucketStats.count >= 2 ? currentBucketStats.meanCoherence : undefined,
      bucketSdCoherence:
        currentBucketStats.count >= 2 ? currentBucketStats.sdCoherence : undefined,
      personalZScore: personalZ.coherenceZ,
      sourceLabel: 'Adaptive Coherence Memory',
      note: draftNote.trim() || records[0]?.note,
      records
    });
    if (filename) {
      setStatusMessage(`Saved visual PNG session summary card (${filename}).`);
      coherenceMemoryAudio.playCue('export');
    }
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = parseAndMergeCoherenceImport(String(reader.result), records);
      if (!result.ok) {
        setStatusMessage(
          result.error === 'PARSE_ERROR'
            ? 'Failed to parse JSON archive.'
            : 'No valid session records found in file.'
        );
        return;
      }
      saveCoherenceSessions(result.merged);
      setStatusMessage(
        `Imported ${result.importedCount} validated record${result.importedCount === 1 ? '' : 's'} into local memory.`
      );
      coherenceMemoryAudio.playCue('snapshot');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmClearAll = () => {
    saveCoherenceSessions([]);
    setConfirmClear(false);
    setEditingId(null);
    setStatusMessage('Cleared local coherence memory.');
  };

  const handleDeleteRow = (recId: string) => {
    deleteCoherenceSession(recId);
    if (editingId === recId) setEditingId(null);
    setStatusMessage('Removed snapshot from local memory.');
  };

  const handleSaveEditedNote = (recId: string) => {
    updateCoherenceSessionNote(recId, editingNoteText);
    setEditingId(null);
    setEditingNoteText('');
    setStatusMessage('Updated snapshot note.');
  };

  // Throttled hover state updater (only triggers React state update when hovered item index changes)
  const syncHoverSelection = useCallback((next: HoverSelection) => {
    const key = `${next.view}|${next.trendIdx}|${next.circadianBucket ?? ''}|${next.cadenceBinIdx}`;
    if (key === lastHoverKeyRef.current) return;
    lastHoverKeyRef.current = key;
    setHoverSel(next);
  }, []);

  // Pack canvas render dependencies into a ref so 60 fps CanvasStage rAF never restarts on state ticks
  const drawStateRef = useRef({
    stageView,
    filterBucket,
    currentBucket,
    filteredRecordsChrono,
    trendCache,
    baselines,
    recommendation,
    guidance,
    isDarkMode,
    lens,
    copy,
    guard,
    isSimulating,
    syncHoverSelection
  });
  drawStateRef.current = {
    stageView,
    filterBucket,
    currentBucket,
    filteredRecordsChrono,
    trendCache,
    baselines,
    recommendation,
    guidance,
    isDarkMode,
    lens,
    copy,
    guard,
    isSimulating,
    syncHoverSelection
  };

  const drawStage = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const st = drawStateRef.current;
    const live = liveRef.current;
    const ptr = pointerRef.current;
    const anim = animRef.current;
    const scratch = scratchRef.current;
    const dark = st.isDarkMode;
    const safeDt = Math.min(0.1, Math.max(0.001, dt));

    // Verified Dark + Light mode contrast palette
    const pal = dark
      ? {
          bg: '#060911',
          grid: 'rgba(148, 163, 184, 0.09)',
          axis: '#94a3b8',
          strong: '#e2e8f0',
          muted: '#94a3b8',
          emerald: '#10b981',
          emeraldBright: '#34d399',
          emeraldText: '#34d399',
          emeraldFillTop: 'rgba(16, 185, 129, 0.24)',
          emeraldBand: 'rgba(16, 185, 129, 0.09)',
          emeraldDash: 'rgba(16, 185, 129, 0.52)',
          cyan: '#06b6d4',
          cyanText: '#22d3ee',
          amber: '#f59e0b',
          amberText: '#fbbf24',
          violet: '#a78bfa',
          violetText: '#c4b5fd',
          whisker: 'rgba(226, 232, 240, 0.68)',
          crosshair: 'rgba(226, 232, 240, 0.36)',
          emptyTick: 'rgba(148, 163, 184, 0.14)'
        }
      : {
          bg: '#f8fafc',
          grid: 'rgba(15, 23, 42, 0.08)',
          axis: '#475569',
          strong: '#0f172a',
          muted: '#475569',
          emerald: '#059669',
          emeraldBright: '#047857',
          emeraldText: '#047857',
          emeraldFillTop: 'rgba(5, 150, 105, 0.17)',
          emeraldBand: 'rgba(5, 150, 105, 0.10)',
          emeraldDash: 'rgba(4, 120, 87, 0.55)',
          cyan: '#0284c7',
          cyanText: '#0369a1',
          amber: '#d97706',
          amberText: '#b45309',
          violet: '#7c3aed',
          violetText: '#6d28d9',
          whisker: 'rgba(15, 23, 42, 0.58)',
          crosshair: 'rgba(15, 23, 42, 0.30)',
          emptyTick: 'rgba(15, 23, 42, 0.08)'
        };

    // Background (transparent in Intuitive mode so Day/Night card surface shows cleanly)
    ctx.clearRect(0, 0, width, height);
    if (st.lens !== 'INTUITIVE') {
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, width, height);
    }

    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.6);
    const hasLiveFeed = st.guard.isHardwareLive && !st.guard.signalNoisy && st.guard.canSampleRolling;
    const hasSimFeed = st.isSimulating && live.bpm > 0;
    const showLiveMarker = hasLiveFeed || hasSimFeed;

    // Glide live marker scalars smoothly at 60 fps
    if (showLiveMarker) {
      const targetCoh = Math.max(0, Math.min(100, live.coherenceScore));
      const targetRmssd = Math.max(0, live.rmssd);
      if (!anim.livePrimed) {
        anim.liveCoh = targetCoh;
        anim.liveRmssd = targetRmssd;
        anim.livePrimed = true;
      } else {
        anim.liveCoh = glide(anim.liveCoh, targetCoh, 7.5, safeDt);
        anim.liveRmssd = glide(anim.liveRmssd, targetRmssd, 7.5, safeDt);
      }
    } else {
      anim.livePrimed = false;
    }

    const padL = 42;
    const padR = st.stageView === 'TREND' ? 46 : 18;
    const padT = 30;
    const padB = 28;
    const plotW = Math.max(40, width - padL - padR);
    const plotH = Math.max(40, height - padT - padB);

    // Compact status tag in top-right (only if canvas wide enough not to crowd legend)
    const drawLiveBadge = (minLegendRight: number) => {
      const badgeText = hasLiveFeed
        ? st.lens === 'INTUITIVE'
          ? 'LIVE SENSOR'
          : 'LIVE'
        : hasSimFeed
          ? 'SIMULATION'
          : st.guard.signalNoisy
            ? 'SQI PAUSED'
            : 'OFFLINE';
      ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
      const bw = ctx.measureText(badgeText).width;
      if (width - 12 - bw <= minLegendRight + 10) return;
      ctx.textAlign = 'right';
      ctx.fillStyle = hasLiveFeed
        ? pal.emeraldText
        : hasSimFeed || st.guard.signalNoisy
          ? pal.amberText
          : pal.muted;
      ctx.fillText(badgeText, width - 12, 17);
    };

    // --- VIEW 1: LONGITUDINAL DUAL-AXIS TREND ---
    if (st.stageView === 'TREND') {
      const cache = st.trendCache;
      const n = cache.count;
      const baselineKey: CircadianBucket =
        st.filterBucket === 'ALL' ? st.currentBucket : st.filterBucket;
      const activeBaseline = st.baselines[baselineKey];

      // Breathing RMSSD Y ceiling (rises fast, relaxes slowly)
      const desiredMaxRmssd = Math.max(
        100,
        Math.ceil((Math.max(showLiveMarker ? anim.liveRmssd : 0, cache.seriesMaxRmssd) + 15) / 20) * 20
      );
      const ceilRate = desiredMaxRmssd > anim.maxRmssd ? 6.0 : 1.5;
      anim.maxRmssd = glide(anim.maxRmssd, desiredMaxRmssd, ceilRate, safeDt);
      const maxRmssd = Math.max(100, anim.maxRmssd);

      // Horizontal 0..100% grid lines
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      for (let i = 0; i <= 4; i++) {
        const pct = 100 - i * 25;
        const y = padT + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = pal.axis;
        ctx.textAlign = 'right';
        ctx.fillText(`${pct}%`, padL - 6, y + 3);
      }

      // Right axis ticks (RMSSD ms)
      ctx.textAlign = 'left';
      for (let i = 0; i <= 4; i++) {
        const val = Math.round(maxRmssd * (1 - i / 4));
        const y = padT + (plotH * i) / 4;
        ctx.fillStyle = pal.cyanText;
        ctx.fillText(`${val}ms`, padL + plotW + 5, y + 3);
      }

      // Personal +/- 1 SD baseline band for active circadian window
      if (activeBaseline && activeBaseline.count >= 2) {
        const topPct = Math.min(100, activeBaseline.meanCoherence + activeBaseline.sdCoherence);
        const botPct = Math.max(0, activeBaseline.meanCoherence - activeBaseline.sdCoherence);
        const yTop = padT + plotH * (1 - topPct / 100);
        const yBot = padT + plotH * (1 - botPct / 100);
        const yMean = padT + plotH * (1 - activeBaseline.meanCoherence / 100);

        ctx.fillStyle = pal.emeraldBand;
        ctx.fillRect(padL, yTop, plotW, Math.max(2, yBot - yTop));

        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = pal.emeraldDash;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, yMean);
        ctx.lineTo(padL + plotW, yMean);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = pal.emeraldText;
        ctx.textAlign = 'left';
        ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
        const bandLabel =
          st.lens === 'INTUITIVE'
            ? `${CIRCADIAN_BUCKET_META[baselineKey].shortLabel} usual ${Math.round(activeBaseline.meanCoherence)}%`
            : `${CIRCADIAN_BUCKET_META[baselineKey].shortLabel} μ ${Math.round(activeBaseline.meanCoherence)}% ±${Math.round(activeBaseline.sdCoherence)}`;
        ctx.fillText(bandLabel, padL + 6, Math.max(padT + 10, yTop - 3));
      }

      // Compact non-overlapping top-left legend
      ctx.textAlign = 'left';
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      let lx = padL;
      const items: [string, string][] = [
        [pal.emeraldText, `— ${st.copy.legendCoh}`],
        [pal.cyanText, `— ${st.copy.legendRmssd}`],
        [pal.amberText, `┄ ${st.copy.legendSyn}`]
      ];
      for (const [col, lbl] of items) {
        ctx.fillStyle = col;
        ctx.fillText(lbl, lx, 17);
        lx += ctx.measureText(lbl).width + 12;
      }
      drawLiveBadge(lx);

      const liveMarkerX = padL + plotW - 4;
      const chartW = Math.max(24, plotW - 18);

      if (n >= 2) {
        // Ensure scratch buffers fit without per-frame allocation
        if (scratch.xs.length < n) {
          scratch.xs = new Float32Array(n);
          scratch.cohYs = new Float32Array(n);
          scratch.rmssdYs = new Float32Array(n);
          scratch.synXs = new Float32Array(n);
          scratch.synYs = new Float32Array(n);
        }
        const { xs, cohYs, rmssdYs, synXs, synYs } = scratch;
        let synCount = 0;
        for (let i = 0; i < n; i++) {
          xs[i] = padL + cache.xNorm[i] * chartW;
          cohYs[i] = padT + plotH * (1 - cache.cohPct[i] / 100);
          rmssdYs[i] = padT + plotH * (1 - Math.min(maxRmssd, cache.rmssdMs[i]) / maxRmssd);
          if (cache.synPct[i] > 0) {
            synXs[synCount] = xs[i];
            synYs[synCount++] = padT + plotH * (1 - cache.synPct[i] / 100);
          }
        }

        // Syntropy dashed monotone cubic spline, through the sessions that measured it
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        traceMonotoneSpline(ctx, synXs, synYs, synCount);
        ctx.strokeStyle = dark ? 'rgba(245, 158, 11, 0.72)' : 'rgba(217, 119, 6, 0.78)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();

        // RMSSD monotone cubic spline (right axis)
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, rmssdYs, n);
        ctx.strokeStyle = pal.cyan;
        ctx.lineWidth = 1.7;
        ctx.stroke();

        // Coherence monotone spline area fill
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, cohYs, n);
        ctx.lineTo(xs[n - 1], padT + plotH);
        ctx.lineTo(xs[0], padT + plotH);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, pal.emeraldFillTop);
        grad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
        ctx.fillStyle = grad;
        ctx.fill();

        // Coherence monotone main curve
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, cohYs, n);
        ctx.strokeStyle = pal.emerald;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Exact data point anchors
        const nodeRadius = n > 24 ? 2.1 : 3;
        ctx.fillStyle = pal.emerald;
        for (let i = 0; i < n; i++) {
          ctx.beginPath();
          ctx.arc(xs[i], cohYs[i], nodeRadius, 0, Math.PI * 2);
          ctx.fill();
        }

        // X-axis sparse labels
        ctx.fillStyle = pal.axis;
        ctx.textAlign = 'center';
        ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
        const labelW = ctx.measureText(cache.shortTimeLabels[0]).width;
        // Keep the newest label clear of the SIM / LIVE tag that shares this row
        const labelRight = padL + plotW - (showLiveMarker ? 34 : 0);
        const lastX = Math.min(labelRight - labelW / 2, xs[n - 1]);
        let prevRight = -Infinity;
        for (let k = 0; k < cache.labelIndices.length; k++) {
          const idx = cache.labelIndices[k];
          const isLast = idx === n - 1;
          const x = isLast ? lastX : Math.max(padL + 18, xs[idx]);
          const leftLimit = prevRight + 8;
          const rightLimit = isLast ? Infinity : lastX - labelW / 2 - 8;
          if (x - labelW / 2 < leftLimit || x + labelW / 2 > rightLimit) continue;
          ctx.fillText(cache.shortTimeLabels[idx], x, height - 9);
          prevRight = x + labelW / 2;
        }

        // Crosshair hover probe (DOM inspector bar renders full details with zero overlap)
        let nearest = -1;
        if (ptr.inside && ptr.x >= padL - 6 && ptr.x <= padL + chartW + 8) {
          let minDist = Infinity;
          for (let i = 0; i < n; i++) {
            const d = Math.abs(xs[i] - ptr.x);
            if (d < minDist) {
              minDist = d;
              nearest = i;
            }
          }
        }
        st.syncHoverSelection({
          view: 'TREND',
          trendIdx: nearest,
          circadianBucket: null,
          cadenceBinIdx: -1
        });

        if (nearest >= 0) {
          const hx = xs[nearest];
          const hyCoh = cohYs[nearest];
          const hyRmssd = rmssdYs[nearest];

          ctx.save();
          ctx.setLineDash([2, 2]);
          ctx.strokeStyle = pal.crosshair;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, padT);
          ctx.lineTo(hx, padT + plotH);
          ctx.stroke();
          ctx.restore();

          ctx.beginPath();
          ctx.arc(hx, hyCoh, 5.5, 0, Math.PI * 2);
          ctx.strokeStyle = pal.emeraldBright;
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(hx, hyRmssd, 4.5, 0, Math.PI * 2);
          ctx.strokeStyle = pal.cyan;
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      } else {
        st.syncHoverSelection({
          view: 'TREND',
          trendIdx: -1,
          circadianBucket: null,
          cadenceBinIdx: -1
        });

        // 0 or 1 snapshot: show live reference horizon ONLY when live/sim feed exists
        if (showLiveMarker) {
          const liveY = padT + plotH * (1 - anim.liveCoh / 100);
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = hasLiveFeed
            ? 'rgba(16, 185, 129, 0.45)'
            : 'rgba(245, 158, 11, 0.42)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(padL, liveY);
          ctx.lineTo(padL + plotW, liveY);
          ctx.stroke();
          ctx.restore();
        }

        if (n === 1) {
          const sx = padL + plotW * 0.5;
          const sy = padT + plotH * (1 - cache.cohPct[0] / 100);
          ctx.beginPath();
          ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = pal.emerald;
          ctx.fill();
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = pal.muted;
        ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
        const promptText =
          n === 1
            ? st.lens === 'INTUITIVE'
              ? '1 saved — record 1 more to plot your calm curve'
              : '1 snapshot stored — record 1 more to plot trend'
            : hasLiveFeed
              ? st.lens === 'INTUITIVE'
                ? 'Live sensor ready — save 2+ snapshots for your curve'
                : 'Live horizon active — record 2+ snapshots for trend'
              : hasSimFeed
                ? 'Simulation active — connect sensor to record history'
                : 'Connect heart sensor & record 2+ snapshots to plot';
        fillWrappedCentered(ctx, promptText, padL + plotW * 0.5, padT + plotH * 0.5 + 4, plotW - 16);
      }

      // Live right-edge telemetry marker ONLY when real hardware or simulation feed is active
      if (showLiveMarker) {
        const liveCohY = padT + plotH * (1 - anim.liveCoh / 100);
        const liveRmssdY = padT + plotH * (1 - Math.min(maxRmssd, anim.liveRmssd) / maxRmssd);
        const markerColor = hasLiveFeed ? pal.emerald : pal.amber;

        ctx.beginPath();
        ctx.arc(liveMarkerX, liveCohY, 5 + pulse * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = hasLiveFeed
          ? `rgba(16, 185, 129, ${0.14 + pulse * 0.14})`
          : `rgba(245, 158, 11, ${0.14 + pulse * 0.14})`;
        ctx.fill();

        ctx.save();
        ctx.translate(liveMarkerX, liveCohY);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = markerColor;
        ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
        ctx.restore();

        ctx.beginPath();
        ctx.arc(liveMarkerX, liveRmssdY, 3, 0, Math.PI * 2);
        ctx.fillStyle = pal.cyan;
        ctx.fill();

        ctx.textAlign = 'right';
        ctx.fillStyle = hasLiveFeed ? pal.emeraldText : pal.amberText;
        ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(
          hasLiveFeed ? (st.lens === 'INTUITIVE' ? 'NOW' : 'LIVE') : 'SIM',
          liveMarkerX + 2,
          height - 9
        );
      }
      return;
    }

    // --- VIEW 2: CIRCADIAN 24H PROFILE ---
    if (st.stageView === 'CIRCADIAN') {
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      for (let i = 0; i <= 4; i++) {
        const pct = 100 - i * 25;
        const y = padT + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = pal.axis;
        ctx.textAlign = 'right';
        ctx.fillText(`${pct}%`, padL - 6, y + 3);
      }

      ctx.textAlign = 'left';
      let lx = padL;
      const meanLbl = `■ ${st.copy.legendCircMean}`;
      ctx.fillStyle = pal.emeraldText;
      ctx.fillText(meanLbl, lx, 17);
      lx += ctx.measureText(meanLbl).width + 14;
      if (showLiveMarker) {
        const liveLbl = `◆ ${hasLiveFeed ? st.copy.legendCircLive : 'Sim'}`;
        ctx.fillStyle = pal.amberText;
        ctx.fillText(liveLbl, lx, 17);
        lx += ctx.measureText(liveLbl).width + 12;
      }
      drawLiveBadge(lx);

      const colW = plotW / 4;
      let hoveredBucket: CircadianBucket | null = null;

      CIRCADIAN_BUCKETS.forEach((b, idx) => {
        const bx = padL + idx * colW;
        const cx = bx + colW * 0.5;
        const stats = st.baselines[b];
        const isNow = b === st.currentBucket;
        const isHover = ptr.inside && ptr.x >= bx && ptr.x < bx + colW;
        if (isHover) hoveredBucket = b;

        const targetBar = stats.count > 0 ? stats.meanCoherence : 0;
        if (!anim.barsPrimed) {
          anim.circadianBars[idx] = targetBar;
        } else {
          anim.circadianBars[idx] = glide(anim.circadianBars[idx], targetBar, 8.0, safeDt);
        }

        if (isNow || isHover) {
          ctx.fillStyle = isNow
            ? dark
              ? 'rgba(16, 185, 129, 0.08)'
              : 'rgba(5, 150, 105, 0.08)'
            : dark
              ? 'rgba(148, 163, 184, 0.06)'
              : 'rgba(15, 23, 42, 0.04)';
          ctx.fillRect(bx + 4, padT, colW - 8, plotH);
        }

        if (idx > 0) {
          ctx.strokeStyle = pal.grid;
          ctx.beginPath();
          ctx.moveTo(bx, padT);
          ctx.lineTo(bx, padT + plotH);
          ctx.stroke();
        }

        const barW = Math.min(44, colW * 0.38);

        if (stats.count > 0) {
          const dispMean = anim.circadianBars[idx];
          const meanY = padT + plotH * (1 - dispMean / 100);
          const hiPct = Math.min(100, dispMean + stats.sdCoherence);
          const loPct = Math.max(0, dispMean - stats.sdCoherence);
          const hiY = padT + plotH * (1 - hiPct / 100);
          const loY = padT + plotH * (1 - loPct / 100);

          const grad = ctx.createLinearGradient(0, meanY, 0, padT + plotH);
          grad.addColorStop(
            0,
            isNow ? 'rgba(16, 185, 129, 0.54)' : 'rgba(16, 185, 129, 0.30)'
          );
          grad.addColorStop(1, 'rgba(16, 185, 129, 0.06)');
          ctx.fillStyle = grad;
          ctx.fillRect(cx - barW * 0.5, meanY, barW, padT + plotH - meanY);

          ctx.strokeStyle = isNow ? pal.emeraldBright : pal.emerald;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx - barW * 0.5, meanY);
          ctx.lineTo(cx + barW * 0.5, meanY);
          ctx.stroke();

          if (stats.count >= 2) {
            ctx.strokeStyle = pal.whisker;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(cx, hiY);
            ctx.lineTo(cx, loY);
            ctx.moveTo(cx - 6, hiY);
            ctx.lineTo(cx + 6, hiY);
            ctx.moveTo(cx - 6, loY);
            ctx.lineTo(cx + 6, loY);
            ctx.stroke();
          }

          ctx.textAlign = 'center';
          ctx.fillStyle = pal.strong;
          ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillText(`${Math.round(stats.meanCoherence)}%`, cx, Math.max(padT + 12, hiY - 5));

          ctx.fillStyle = pal.muted;
          ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillText(
            st.lens === 'INTUITIVE' ? `${stats.count} saved` : `n=${stats.count}`,
            cx,
            padT + plotH - 5
          );
        } else {
          ctx.textAlign = 'center';
          ctx.fillStyle = pal.muted;
          ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillText('--', cx, padT + plotH * 0.54);
        }

        // Live marker inside active window ONLY when hardware live or simulating
        if (isNow && showLiveMarker) {
          const liveY = padT + plotH * (1 - anim.liveCoh / 100);
          ctx.save();
          if (!hasLiveFeed) ctx.setLineDash([3, 3]);
          ctx.strokeStyle = pal.amber;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(bx + 10, liveY);
          ctx.lineTo(bx + colW - 10, liveY);
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.translate(cx, liveY);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = pal.amber;
          ctx.fillRect(-3.8, -3.8, 7.6, 7.6);
          ctx.restore();
        }

        // Adaptive bottom window label (prevents collision on narrow viewports)
        const meta = CIRCADIAN_BUCKET_META[b];
        const compactLabel = colW < 92 ? meta.shortLabel : meta.label;
        ctx.textAlign = 'center';
        ctx.fillStyle = isNow ? pal.emeraldText : pal.axis;
        ctx.font = isNow
          ? '600 10px "JetBrains Mono", ui-monospace, monospace'
          : '500 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(isNow && colW >= 82 ? `${compactLabel} · Now` : compactLabel, cx, height - 9);
      });
      anim.barsPrimed = true;

      st.syncHoverSelection({
        view: 'CIRCADIAN',
        trendIdx: -1,
        circadianBucket: hoveredBucket,
        cadenceBinIdx: -1
      });
      return;
    }

    // --- VIEW 3: CADENCE REWARD LANDSCAPE ---
    const bins = st.recommendation.cadenceBins;
    cadenceHitBoxesRef.current = [];

    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    for (let i = 0; i <= 4; i++) {
      const score = 100 - i * 25;
      const y = padT + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();

      ctx.fillStyle = pal.axis;
      ctx.textAlign = 'right';
      ctx.fillText(`${score}`, padL - 6, y + 3);
    }

    // Compact responsive top legend
    ctx.textAlign = 'left';
    let lx = padL;
    const cadLegend: [string, string][] = [
      [pal.amberText, `■ ${st.copy.legendCadPeak}`],
      [pal.emeraldText, `■ ${st.copy.legendCadObs}`],
      [pal.cyanText, `▲ ${st.copy.legendCadPacer}`]
    ];
    if (st.guidance.profileRateBpm !== null) {
      cadLegend.push([pal.violetText, `┆ ${st.copy.legendCadRf}`]);
    }
    for (const [col, lbl] of cadLegend) {
      const w = ctx.measureText(lbl).width;
      if (lx + w > width - 14) break;
      ctx.fillStyle = col;
      ctx.fillText(lbl, lx, 17);
      lx += w + 10;
    }

    const binCount = Math.max(1, bins.length);
    const slotW = plotW / binCount;
    const barW = Math.min(34, slotW * 0.62);
    let hoveredBinIdx = -1;
    let envCount = 0;

    bins.forEach((bin, i) => {
      const bx = padL + i * slotW;
      const cx = bx + slotW * 0.5;
      cadenceHitBoxesRef.current.push({
        x: bx,
        w: slotW,
        cadenceBpm: bin.cadenceBpm,
        count: bin.count
      });

      const isHover = ptr.inside && ptr.x >= bx && ptr.x < bx + slotW;
      if (isHover) hoveredBinIdx = i;

      const targetScore = bin.count > 0 ? Math.max(0, Math.min(100, bin.shrunkReward)) : 0;
      if (i < anim.cadenceBars.length) {
        if (!anim.binsPrimed) {
          anim.cadenceBars[i] = targetScore;
        } else {
          anim.cadenceBars[i] = glide(anim.cadenceBars[i], targetScore, 8.0, safeDt);
        }
      }
      const dispScore = i < anim.cadenceBars.length ? anim.cadenceBars[i] : targetScore;

      if (bin.count > 0) {
        const yVal = padT + plotH * (1 - dispScore / 100);
        const isPeak = bin.isRecommended && st.recommendation.hasEnoughData;

        if (envCount < scratch.envXs.length) {
          scratch.envXs[envCount] = cx;
          scratch.envYs[envCount] = yVal;
          envCount++;
        }

        ctx.fillStyle = isPeak
          ? isHover
            ? 'rgba(245, 158, 11, 0.72)'
            : 'rgba(245, 158, 11, 0.48)'
          : isHover
            ? 'rgba(16, 185, 129, 0.54)'
            : 'rgba(16, 185, 129, 0.28)';
        ctx.fillRect(cx - barW * 0.5, yVal, barW, padT + plotH - yVal);

        ctx.strokeStyle = isPeak ? pal.amberText : pal.emerald;
        ctx.lineWidth = isPeak ? 2 : 1.5;
        ctx.beginPath();
        ctx.moveTo(cx - barW * 0.5, yVal);
        ctx.lineTo(cx + barW * 0.5, yVal);
        ctx.stroke();

        // Raw mean dot
        const yRaw = padT + plotH * (1 - Math.max(0, Math.min(100, bin.rawMeanReward)) / 100);
        ctx.beginPath();
        ctx.arc(cx, yRaw, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = pal.strong;
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = isPeak ? pal.amberText : pal.strong;
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(`${Math.round(bin.shrunkReward)}`, cx, Math.max(padT + 11, yVal - 5));

        ctx.fillStyle = pal.muted;
        ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(
          st.lens === 'INTUITIVE' ? `${bin.count}` : `n=${bin.count}`,
          cx,
          padT + plotH - 5
        );
      } else {
        ctx.fillStyle = pal.emptyTick;
        ctx.fillRect(cx - barW * 0.5, padT + plotH - 4, barW, 4);
      }

      // Adaptive X-axis BPM label (skip half-steps on narrow canvases unless it is the peak)
      const isPeakBin = bin.isRecommended && st.recommendation.hasEnoughData;
      const showLabel = slotW >= 30 || i % 2 === 0 || isPeakBin;
      if (showLabel) {
        ctx.textAlign = 'center';
        ctx.fillStyle = isPeakBin ? pal.amberText : pal.axis;
        ctx.font = isPeakBin
          ? '600 10px "JetBrains Mono", ui-monospace, monospace'
          : '500 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(bin.cadenceBpm.toFixed(1), cx, height - 9);
      }
    });
    anim.binsPrimed = true;

    // Smooth monotone cubic reward envelope spline across observed cadence bins
    if (envCount >= 2) {
      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, scratch.envXs, scratch.envYs, envCount);
      ctx.strokeStyle = dark ? 'rgba(52, 211, 153, 0.55)' : 'rgba(4, 120, 87, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Synced PersonalResonanceProfile vertical indicator line (from Mayer Wave / Resonance Tuner)
    if (st.guidance.profileRateBpm !== null) {
      const clampedRf = Math.max(4.0, Math.min(8.0, st.guidance.profileRateBpm));
      const rfNorm = (clampedRf - 4.0) / 4.0;
      const rfX = padL + slotW * 0.5 + rfNorm * (plotW - slotW);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = pal.violet;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rfX, padT + 2);
      ctx.lineTo(rfX, padT + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = pal.violetText;
      ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = rfX > padL + plotW - 44 ? 'right' : 'left';
      const labelX = rfX > padL + plotW - 44 ? rfX - 4 : rfX + 4;
      ctx.fillText(`RF ${clampedRf.toFixed(1)}`, labelX, padT + 11);
    }

    // Current Breath Pacer cadence triangle marker along bottom axis (glided smoothly at 60 fps)
    if (live.cadenceBpm !== null && Number.isFinite(live.cadenceBpm)) {
      const clampedCurrent = Math.max(4.0, Math.min(8.0, live.cadenceBpm));
      if (!anim.pacerPrimed) {
        anim.pacerBpm = clampedCurrent;
        anim.pacerPrimed = true;
      } else {
        anim.pacerBpm = glide(anim.pacerBpm, clampedCurrent, 9.0, safeDt);
      }
      const currentNorm = (anim.pacerBpm - 4.0) / 4.0;
      const markerX = padL + slotW * 0.5 + currentNorm * (plotW - slotW);
      const markerY = padT + plotH;
      ctx.beginPath();
      ctx.moveTo(markerX, markerY - 6);
      ctx.lineTo(markerX - 5, markerY + 2);
      ctx.lineTo(markerX + 5, markerY + 2);
      ctx.closePath();
      ctx.fillStyle = pal.cyan;
      ctx.fill();
    } else {
      anim.pacerPrimed = false;
    }

    st.syncHoverSelection({
      view: 'CADENCE',
      trendIdx: -1,
      circadianBucket: null,
      cadenceBinIdx: hoveredBinIdx
    });
  }, []);

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    pointerRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      inside: true
    };
  };

  const handleStagePointerLeave = () => {
    pointerRef.current.inside = false;
    lastHoverKeyRef.current = `${stageView}|-1||-1`;
    setHoverSel({ ...EMPTY_HOVER, view: stageView });
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (stageView !== 'CADENCE') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const hit = cadenceHitBoxesRef.current.find(b => clickX >= b.x && clickX <= b.x + b.w);
    if (hit) {
      handleApplyCadence(hit.cadenceBpm);
    }
  };

  const currentBucketLabel = CIRCADIAN_BUCKET_META[currentBucket].label;

  // Responsive, zero-overlap Stage Inspector summary bar beneath the canvas
  const inspectorText = useMemo(() => {
    if (stageView === 'TREND') {
      if (hoverSel.trendIdx >= 0 && hoverSel.trendIdx < filteredRecordsChrono.length) {
        const rec = filteredRecordsChrono[hoverSel.trendIdx];
        const tagPart = rec.tag ? ` · ${rec.tag}` : '';
        const cadText =
          rec.breathCadenceBpm !== null
            ? `${rec.breathCadenceBpm.toFixed(1)} ${copy.unitBpm}`
            : isIntuitive
              ? 'natural breath'
              : 'unpaced';
        return isIntuitive
          ? `${formatShortDateTime(rec.timestamp)} · calm ${Math.round(rec.coherenceScore)}% · heart flex ${rec.rmssd.toFixed(0)} · ${cadText}${tagPart}`
          : `${formatShortDateTime(rec.timestamp)} · Coh ${Math.round(rec.coherenceScore)}% · RMSSD ${rec.rmssd.toFixed(1)}ms · Syn ${rec.syntropyIndex > 0 ? Math.round(rec.syntropyIndex) : '--'} · ${cadText}${tagPart}`;
      }
      if (filteredRecordsChrono.length >= 2) {
        return isIntuitive
          ? `Showing ${filteredRecordsChrono.length} saved sessions · ${isTouch ? 'Touch' : 'Hover or tap'} the curve to inspect any point`
          : `Showing ${filteredRecordsChrono.length} snapshots (60 fps monotone spline) · ${isTouch ? 'Touch' : 'Hover'} curve for per-session telemetry`;
      }
      return isIntuitive
        ? 'Save 2 or more real-sensor sessions to unlock your personal calm curve.'
        : 'Archive 2+ real-hardware snapshots to plot longitudinal coherence, RMSSD, and syntropy.';
    }

    if (stageView === 'CIRCADIAN') {
      const inspectKey = hoverSel.circadianBucket ?? currentBucket;
      const insp = baselines[inspectKey];
      const meta = CIRCADIAN_BUCKET_META[inspectKey];
      if (insp.count > 0) {
        const bestStr = insp.bestCadenceBpm
          ? ` · Best ${insp.bestCadenceBpm.toFixed(1)} ${copy.unitBpm}`
          : '';
        return isIntuitive
          ? `${meta.label} (${meta.hoursLabel}) · usual calm ${insp.meanCoherence}% across ${insp.count} saved${bestStr}`
          : `${meta.label} (${meta.hoursLabel}) · Coh ${insp.meanCoherence}% ±${insp.sdCoherence} · RMSSD ${insp.meanRmssd}ms (n=${insp.count})${bestStr}`;
      }
      return `${meta.label} (${meta.hoursLabel}) · ${isIntuitive ? 'No sessions saved in this time window yet.' : 'No real-hardware snapshots in this circadian window yet.'}`;
    }

    // CADENCE view
    const bins = recommendation.cadenceBins;
    if (hoverSel.cadenceBinIdx >= 0 && hoverSel.cadenceBinIdx < bins.length) {
      const hb = bins[hoverSel.cadenceBinIdx];
      if (hb.count > 0) {
        return isIntuitive
          ? `${hb.cadenceBpm.toFixed(1)} ${copy.unitBpm} · ${hb.count} saved · calm ${hb.meanCoherence}% · Click bar to use this pace`
          : `${hb.cadenceBpm.toFixed(1)} BPM (n=${hb.count}) · Shrunk ${hb.shrunkReward} (Raw ${hb.rawMeanReward}) · Coh ${hb.meanCoherence}% · RMSSD ${hb.meanRmssd}ms · Click to apply`;
      }
      return isIntuitive
        ? `${hb.cadenceBpm.toFixed(1)} ${copy.unitBpm} · Nothing saved yet · Click bar to try this pace`
        : `${hb.cadenceBpm.toFixed(1)} BPM · No paced runs yet · Click bin to test cadence`;
    }

    if (guidance.source === 'LEARNED') {
      const syncNote =
        guidance.profileRateBpm !== null
          ? guidance.profileAgreementDeltaBpm !== null && guidance.profileAgreementDeltaBpm <= 0.25
            ? ` · Confirms ${guidance.profileSourceLabel} RF (${guidance.profileRateBpm.toFixed(1)})`
            : ` · ${guidance.profileSourceLabel} RF is ${guidance.profileRateBpm.toFixed(1)}`
          : '';
      return isIntuitive
        ? `Learned sweet spot: ${guidance.actionCadenceBpm.toFixed(1)} ${copy.unitBpm} (${guidance.inhaleSec}s in, ${guidance.exhaleSec}s out)${syncNote} · Click any bar to try it`
        : `Empirical-Bayes peak: ${guidance.actionCadenceBpm.toFixed(1)} BPM (${guidance.inhaleSec}s/${guidance.exhaleSec}s · ${confidenceLabel(recommendation.confidence, lens)})${syncNote} · Click any bin to apply`;
    }

    if (guidance.source === 'CALIBRATED_PROFILE') {
      return isIntuitive
        ? `Using your ${guidance.profileSourceLabel} pace (${guidance.actionCadenceBpm.toFixed(1)} ${copy.unitBpm}) · Save ${guidance.pacedNeeded} more guided runs to refine it here`
        : `Calibrated RF synced from ${guidance.profileSourceLabel} (${guidance.actionCadenceBpm.toFixed(1)} BPM) · Record ${guidance.pacedNeeded} more paced runs for Empirical-Bayes overlay`;
    }

    return isIntuitive
      ? `Warming up (${guidance.pacedCount}/3 guided runs saved) · Try different breathing paces or run a Mayer Wave sweep`
      : `Warmup (${guidance.pacedCount}/3 paced snapshots) · Record paced runs (4.0-8.0 BPM) or complete a Mayer Wave sweep`;
  }, [
    stageView,
    hoverSel,
    filteredRecordsChrono,
    copy.unitBpm,
    isIntuitive,
    isTouch,
    currentBucket,
    baselines,
    recommendation,
    guidance,
    lens
  ]);

  const coachingText = useMemo(() => {
    if (guard.signalNoisy && isConnected && !isSimulating) {
      return isIntuitive
        ? 'Your heart signal has extra noise right now. Settle comfortably for a few breaths before saving a snapshot.'
        : 'SQI guard active (epoch rejected or >20% artifacts). Baseline logging pauses automatically until clean R-R intervals resume.';
    }
    if (isSimulating) {
      return isIntuitive
        ? 'Demo mode lets you explore charts freely without mixing pretend numbers into your real personal journal.'
        : 'Simulation mode active. Personal localStorage baselines, circadian Z-scores, and RF profiles are strictly protected from synthetic data.';
    }
    if (records.length === 0) {
      return isIntuitive
        ? 'Connect your heart sensor and press Save now when you feel settled to begin your private calm baseline—or enable Auto-save for eyes-closed sessions.'
        : 'No real-hardware snapshots archived yet. Capture a 15s settled snapshot or enable timed auto-checkpoints to establish your circadian z-score baseline.';
    }
    if (personalZ.coherenceZ !== null) {
      const z = personalZ.coherenceZ;
      const paceLabel =
        guidance.verifiedCadenceBpm !== null
          ? `${guidance.verifiedCadenceBpm.toFixed(1)} ${copy.unitBpm}`
          : `${guidance.actionCadenceBpm.toFixed(1)} ${copy.unitBpm} (starter pace)`;
      if (isIntuitive) {
        if (z >= 0.75) {
          return `You are noticeably calmer than your usual ${currentBucketLabel.toLowerCase()} baseline. Save a snapshot to remember this state.`;
        }
        if (z <= -0.75) {
          return `You are slightly below your typical ${currentBucketLabel.toLowerCase()} calm. Try breathing smoothly near ${paceLabel}.`;
        }
        return `Right on your personal ${currentBucketLabel.toLowerCase()} normal. Your target breathing rhythm is ${paceLabel}.`;
      }
      return `Live coherence is ${z >= 0 ? '+' : ''}${z.toFixed(2)}σ vs. your ${currentBucketLabel} baseline (μ=${currentBucketStats.meanCoherence}% ± ${currentBucketStats.sdCoherence}%, n=${currentBucketStats.count}); target cadence is ${paceLabel}.`;
    }
    if (!isConnected) {
      return isIntuitive
        ? `Showing your ${records.length} saved sessions. Connect your heart sensor whenever you are ready to compare today or save a new snapshot.`
        : `Displaying ${records.length} archived real-hardware sessions across ${archiveHighlights.coveredWindows}/4 circadian windows. Connect a live sensor to compute real-time Z-scores or log new states.`;
    }
    return isIntuitive ? recommendation.intuitiveRationale : recommendation.rationale;
  }, [
    guard.signalNoisy,
    isConnected,
    isSimulating,
    records.length,
    personalZ.coherenceZ,
    guidance,
    copy.unitBpm,
    isIntuitive,
    currentBucketLabel,
    currentBucketStats.meanCoherence,
    currentBucketStats.sdCoherence,
    currentBucketStats.count,
    archiveHighlights.coveredWindows,
    recommendation
  ]);

  const zScoreDisplay = useMemo(() => {
    if (personalZ.coherenceZ === null) return '--';
    return `${personalZ.coherenceZ >= 0 ? '+' : ''}${personalZ.coherenceZ.toFixed(2)}`;
  }, [personalZ.coherenceZ]);

  const zCardSublabel = useMemo(() => {
    if (isSimulating) {
      return isIntuitive ? 'Protected in demo mode' : 'Baseline protected (sim)';
    }
    if (guard.signalNoisy && isConnected) {
      return isIntuitive ? 'Paused — noisy signal' : 'Paused — SQI rejected';
    }
    if (!guard.isHardwareLive) {
      return currentBucketStats.count >= 2
        ? isIntuitive
          ? `Usual: ${currentBucketStats.meanCoherence}% · sensor offline`
          : `Mean ${currentBucketStats.meanCoherence}% · sensor offline`
        : isIntuitive
          ? 'Connect sensor · save 2 in window'
          : 'Sensor offline · need ≥2 in window';
    }
    if (currentBucketStats.count >= 2) {
      return isIntuitive
        ? `your usual is ${currentBucketStats.meanCoherence}% calm`
        : `Mean ${currentBucketStats.meanCoherence}% · RMSSD ${personalZ.rmssdZ !== null ? `${personalZ.rmssdZ >= 0 ? '+' : ''}${personalZ.rmssdZ.toFixed(1)}σ` : '--'}`;
    }
    return isIntuitive
      ? `Save ${2 - currentBucketStats.count} more at this time of day`
      : `Need ≥2 in ${currentBucketLabel} (${currentBucketStats.count}/2)`;
  }, [
    isSimulating,
    guard.signalNoisy,
    guard.isHardwareLive,
    isConnected,
    currentBucketStats.count,
    currentBucketStats.meanCoherence,
    personalZ.rmssdZ,
    isIntuitive,
    currentBucketLabel
  ]);

  const cadenceCardSublabel = useMemo(() => {
    if (guidance.source === 'LEARNED') {
      const base = `${guidance.inhaleSec}s in / ${guidance.exhaleSec}s out`;
      if (guidance.profileRateBpm !== null && guidance.profileSourceLabel) {
        return `${base} · RF ${guidance.profileRateBpm.toFixed(1)} (${guidance.profileSourceLabel})`;
      }
      return `${base} · ${confidenceLabel(recommendation.confidence, lens)}`;
    }
    if (guidance.source === 'CALIBRATED_PROFILE') {
      return `${guidance.inhaleSec}s in / ${guidance.exhaleSec}s out · ${guidance.profileSourceLabel}`;
    }
    return isIntuitive
      ? `Warming up (${guidance.pacedCount}/3 guided runs · try 6.0)`
      : `Warmup (${guidance.pacedCount}/3 paced · default 6.0 BPM)`;
  }, [guidance, recommendation.confidence, lens, isIntuitive]);

  const momentumLabel = useMemo(() => {
    if (recommendation.trendDeltaCoherence !== null) {
      const d = recommendation.trendDeltaCoherence;
      return {
        label: copy.momentumLabel,
        value: `${d >= 0 ? '+' : ''}${d.toFixed(1)}`,
        unit: '%',
        sub: recommendation.bestCircadianWindow
          ? `${isIntuitive ? 'Best time' : 'Peak'}: ${CIRCADIAN_BUCKET_META[recommendation.bestCircadianWindow].label}`
          : isIntuitive
            ? 'Recent vs. earlier'
            : 'Recent vs. prior runs',
        color: d >= 2 ? '#10b981' : d <= -2 ? '#f59e0b' : undefined
      };
    }
    return {
      label: copy.peakWindowLabel,
      value: recommendation.bestCircadianWindow
        ? CIRCADIAN_BUCKET_META[recommendation.bestCircadianWindow].label
        : '--',
      unit: undefined,
      sub:
        archiveHighlights.coveredWindows > 0
          ? isIntuitive
            ? `${archiveHighlights.coveredWindows} of 4 times of day mapped`
            : `${archiveHighlights.coveredWindows}/4 circadian windows mapped`
          : isIntuitive
            ? 'When you are calmest'
            : 'Highest mean coherence',
      color: undefined
    };
  }, [recommendation, copy.momentumLabel, copy.peakWindowLabel, isIntuitive, archiveHighlights.coveredWindows]);

  // Explicit scientific provenance (NEVER label simulated telemetry as Polar H10 MEASURED)
  const zProvenance: MetricProvenance =
    guard.isHardwareLive && !guard.signalNoisy && !isFeedStale && personalZ.coherenceZ !== null
      ? 'MEASURED'
      : 'MODEL';
  const cadenceProvenance: MetricProvenance = 'MODEL';
  const momentumProvenance: MetricProvenance =
    !isSimulating && records.length > 0 ? 'MEASURED' : 'MODEL';
  const ledgerProvenance: MetricProvenance =
    !isSimulating && records.length > 0 ? 'MEASURED' : 'MODEL';

  const settledToggleLabel = useMemo(() => {
    if (!captureSettled) {
      return isIntuitive ? 'This moment' : 'Instant';
    }
    const clampedBuf = Math.min(ROLLING_WINDOW_SEC, bufferCount);
    if (!guard.canSampleRolling) {
      return isIntuitive ? '15s Smoothed' : '15s Avg';
    }
    if (clampedBuf < MIN_SETTLED_SAMPLES) {
      return isIntuitive
        ? `Warming ${clampedBuf}/${ROLLING_WINDOW_SEC}s`
        : `Warmup ${clampedBuf}/${ROLLING_WINDOW_SEC}s`;
    }
    if (clampedBuf < ROLLING_WINDOW_SEC) {
      return isIntuitive
        ? `Settling ${clampedBuf}/${ROLLING_WINDOW_SEC}s`
        : `Settling ${clampedBuf}/${ROLLING_WINDOW_SEC}s`;
    }
    return isIntuitive
      ? `Settled (${ROLLING_WINDOW_SEC}s)`
      : `15s Settled`;
  }, [captureSettled, bufferCount, guard.canSampleRolling, isIntuitive]);

  const recordDisabledTitle = useMemo(() => {
    switch (guard.reason) {
      case 'SIMULATION_ACTIVE':
        return 'Disabled during simulation to protect personal baselines';
      case 'SENSOR_OFFLINE':
        return 'Connect a live heart sensor to record a snapshot';
      case 'SQI_REJECTED':
        return 'Paused while signal quality is noisy (>20% artifacts or epoch rejected)';
      case 'FEED_STALE':
        return 'Waiting for fresh heartbeat packets from sensor';
      default:
        return undefined;
    }
  }, [guard.reason]);

  const headerValue =
    guidance.verifiedCadenceBpm !== null
      ? guidance.verifiedCadenceBpm.toFixed(1)
      : `${guidance.pacedCount}/3`;
  const headerUnit =
    guidance.verifiedCadenceBpm !== null ? copy.unitBpm : isIntuitive ? 'runs' : 'paced';
  const headerLabel =
    guidance.source === 'LEARNED'
      ? copy.headerLearned
      : guidance.source === 'CALIBRATED_PROFILE'
        ? copy.headerCalibrated
        : copy.headerWarmup;

  const artifactPct = Math.round(Math.max(0, Math.min(1, artifactRate)) * 100);

  const cmSummary = useMemo(
    () =>
      computeCalmJournalIntuitiveSummary({
        isHardwareLive: guard.isHardwareLive,
        isSimulating,
        signalNoisy: guard.signalNoisy,
        isFeedStale,
        liveBpm: bpm,
        effectiveCoherence: coherenceScore,
        latestSavedCoherence: records.length > 0 ? records[0].coherenceScore : null,
        coherenceZ: personalZ.coherenceZ,
        bucketLabel: currentBucketLabel,
        bucketCount: currentBucketStats.count,
        bucketMeanCoherence: currentBucketStats.meanCoherence,
        confidence: recommendation.confidence,
        guidanceSource: guidance.source,
        verifiedCadenceBpm: guidance.verifiedCadenceBpm,
        inhaleSec: guidance.inhaleSec,
        exhaleSec: guidance.exhaleSec,
        pacedCount: guidance.pacedCount,
        profileSourceLabel: guidance.profileSourceLabel,
        totalRuns: records.length,
        bestCoherence: archiveHighlights.bestCoherence,
        bestWindowLabel: recommendation.bestCircadianWindow
          ? CIRCADIAN_BUCKET_META[recommendation.bestCircadianWindow].label
          : null
      }),
    [
      guard.isHardwareLive,
      guard.signalNoisy,
      isSimulating,
      isFeedStale,
      bpm,
      coherenceScore,
      records,
      personalZ.coherenceZ,
      currentBucketLabel,
      currentBucketStats.count,
      currentBucketStats.meanCoherence,
      recommendation.confidence,
      recommendation.bestCircadianWindow,
      guidance,
      archiveHighlights.bestCoherence
    ]
  );

  const cmCoaching = useMemo(
    () =>
      buildCalmJournalIntuitiveCoaching({
        reason: guard.reason,
        bucketLabel: currentBucketLabel,
        coherenceZ: personalZ.coherenceZ,
        verifiedCadenceBpm: guidance.verifiedCadenceBpm,
        pacedCount: guidance.pacedCount,
        totalRuns: records.length,
        bufferCount,
        captureSettled,
        rollingWindowSec: ROLLING_WINDOW_SEC
      }),
    [
      guard.reason,
      currentBucketLabel,
      personalZ.coherenceZ,
      guidance.verifiedCadenceBpm,
      guidance.pacedCount,
      records.length,
      bufferCount,
      captureSettled
    ]
  );

  const handleCycleAutoInterval = useCallback(() => {
    const order: AutoIntervalMin[] = [0, 3, 5, 10];
    setAutoIntervalMin(prev => order[(order.indexOf(prev) + 1) % order.length]);
  }, []);

  const stageRedrawKey = `${stageView}-${filterBucket}-${records.length}-${isDarkMode ? 1 : 0}-${isIntuitive ? 1 : 0}`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: LENS_COPY.INTUITIVE.title,
        empirical: LENS_COPY.CLASSICAL.title
      }}
      subtitle={{
        intuitive: `Saved only on this device · ${records.length} saved · ${currentBucketLabel}${autoIntervalMin > 0 && autoRemainingSec > 0 ? ` · next auto-save ${formatCountdown(autoRemainingSec)}` : ''}`,
        empirical: `Private Local Storage · ${records.length} Snapshot${records.length === 1 ? '' : 's'} · Window: ${currentBucketLabel}${autoIntervalMin > 0 && autoRemainingSec > 0 ? ` · Auto ${formatCountdown(autoRemainingSec)}` : ''}`
      }}
      icon={<Brain className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />}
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
          label={headerLabel}
          value={headerValue}
          unit={headerUnit}
          accentColor={guidance.source === 'CALIBRATED_PROFILE' ? '#a78bfa' : '#10b981'}
        />
      }
      coachingPrefix={
        isIntuitive
          ? undefined
          : {
              intuitive: `Your ${currentBucketLabel.toLowerCase()} normal`,
              empirical: `${currentBucketLabel} Baseline`
            }
      }
      coachingAccentColor="#10b981"
      coachingCue={isIntuitive ? undefined : coachingText}
    >
      {isIntuitive ? (
        <CoherenceMemoryIntuitiveBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          stageView={stageView}
          setStageView={setStageView}
          filterBucket={filterBucket}
          setFilterBucket={setFilterBucket}
          currentBucketLabel={currentBucketLabel}
          captureSettled={captureSettled}
          onToggleCaptureSettled={() => setCaptureSettled(v => !v)}
          autoIntervalMin={autoIntervalMin}
          onCycleAutoInterval={handleCycleAutoInterval}
          audioCuesEnabled={audioCuesEnabled}
          masterMuted={masterMuted}
          onToggleAudioCues={handleToggleAudioCues}
          canPersistSnapshot={guard.canPersistSnapshot}
          recordDisabledTitle={recordDisabledTitle}
          onRecordSnapshot={() => recordSnapshotInternal('manual')}
          actionCadenceBpm={guidance.actionCadenceBpm}
          inhaleSec={guidance.inhaleSec}
          exhaleSec={guidance.exhaleSec}
          onApplyCadence={handleApplyCadence}
          selectedTag={selectedTag}
          setSelectedTag={setSelectedTag}
          draftNote={draftNote}
          setDraftNote={setDraftNote}
          statusMessage={statusMessage}
          inspectorText={inspectorText}
          records={records}
          filteredLedgerNewest={filteredLedgerNewest}
          editingId={editingId}
          setEditingId={setEditingId}
          editingNoteText={editingNoteText}
          setEditingNoteText={setEditingNoteText}
          confirmClear={confirmClear}
          setConfirmClear={setConfirmClear}
          fileInputRef={fileInputRef}
          onExportPngCard={handleExportPngCard}
          onExportCsv={handleExportCsv}
          onExportJson={handleExportJson}
          onImportJson={handleImportJson}
          onSaveEditedNote={handleSaveEditedNote}
          onDeleteRow={handleDeleteRow}
          onConfirmClearAll={handleConfirmClearAll}
          onStagePointerMove={handleStagePointerMove}
          onStagePointerLeave={handleStagePointerLeave}
          onStageClick={handleStageClick}
          drawStage={drawStage}
          stageRedrawKey={stageRedrawKey}
          summary={cmSummary}
          coaching={cmCoaching}
        />
      ) : (
        <CoherenceMemoryEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          isIntuitive={isIntuitive}
          isSimulating={isSimulating}
          isConnected={isConnected}
          lens={lens}
          copy={copy}
          guard={guard}
          artifactPct={artifactPct}
          records={records}
          filteredLedgerNewest={filteredLedgerNewest}
          currentBucketLabel={currentBucketLabel}
          currentBucket={currentBucket}
          stageView={stageView}
          setStageView={setStageView}
          filterBucket={filterBucket}
          setFilterBucket={setFilterBucket}
          captureSettled={captureSettled}
          setCaptureSettled={setCaptureSettled}
          settledToggleLabel={settledToggleLabel}
          recordDisabledTitle={recordDisabledTitle}
          guidance={guidance}
          recommendation={recommendation}
          audioCuesEnabled={audioCuesEnabled}
          masterMuted={masterMuted}
          pacerActive={pacerActive}
          activePacedCadenceBpm={activePacedCadenceBpm}
          hasStopPacer={Boolean(onStopPacer || dockedBreath?.onToggleRun)}
          onOpenBreathPacer={onOpenBreathPacer}
          autoIntervalMin={autoIntervalMin}
          setAutoIntervalMin={setAutoIntervalMin}
          autoRemainingSec={autoRemainingSec}
          showLedger={showLedger}
          setShowLedger={setShowLedger}
          selectedTag={selectedTag}
          setSelectedTag={setSelectedTag}
          draftNote={draftNote}
          setDraftNote={setDraftNote}
          statusMessage={statusMessage}
          inspectorText={inspectorText}
          personalZ={personalZ}
          zScoreDisplay={zScoreDisplay}
          zCardSublabel={zCardSublabel}
          zProvenance={zProvenance}
          cadenceCardSublabel={cadenceCardSublabel}
          cadenceProvenance={cadenceProvenance}
          momentumLabel={momentumLabel}
          momentumProvenance={momentumProvenance}
          ledgerProvenance={ledgerProvenance}
          archiveHighlights={archiveHighlights}
          editingId={editingId}
          setEditingId={setEditingId}
          editingNoteText={editingNoteText}
          setEditingNoteText={setEditingNoteText}
          confirmClear={confirmClear}
          setConfirmClear={setConfirmClear}
          fileInputRef={fileInputRef}
          BUCKET_FILTERS={BUCKET_FILTERS}
          AUTO_INTERVAL_OPTIONS={AUTO_INTERVAL_OPTIONS}
          confidenceLabel={confidenceLabel}
          formatCountdown={formatCountdown}
          formatShortDateTime={formatShortDateTime}
          recordSnapshotInternal={recordSnapshotInternal}
          handleApplyCadence={handleApplyCadence}
          handleSyncToResonanceProfile={handleSyncToResonanceProfile}
          handleToggleAudioCues={handleToggleAudioCues}
          handleStopLinkedPacer={handleStopLinkedPacer}
          handleStagePointerMove={handleStagePointerMove}
          handleStagePointerLeave={handleStagePointerLeave}
          handleStageClick={handleStageClick}
          handleDeleteRow={handleDeleteRow}
          handleSaveEditedNote={handleSaveEditedNote}
          handleExportPngCard={handleExportPngCard}
          handleExportCsv={handleExportCsv}
          handleExportJson={handleExportJson}
          handleImportJson={handleImportJson}
          handleConfirmClearAll={handleConfirmClearAll}
          drawStage={drawStage}
        />
      )}
        </ModuleWrapper>
  );
};
