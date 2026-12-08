import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Download,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { BreathPhase, SeismicMetrics } from '../../types';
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
import {
  SpectrumFluid,
  glide,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import { EcgProcessor } from '../../services/ecgDsp';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { seismicAudio } from '../../services/seismicAudio';
import {
  AccSample,
  SEISMIC_ENS_POINTS,
  SEISMIC_ENS_PRE_MS,
  SEISMIC_ENS_STEP_MS,
  SEISMIC_HISTORY_COLS,
  SEISMIC_LIVE_TRACE_COLS,
  SEISMIC_LIVE_WINDOW_SEC,
  SEISMIC_MAX_BINS,
  SEISMIC_MIN_WARMUP_BEATS,
  SEISMIC_STILLNESS_GATE,
  SEISMIC_VALVE_HI_HZ,
  SEISMIC_VALVE_LO_HZ,
  ScgDetectionMode,
  SeismicAnalyzer,
  SeismicBaseline,
  SeismicHistoryPoint,
  SeismicOperationalState,
  SeismicPersonalRecords,
  SeismicRawSnapshot,
  buildSeismicLut,
  clearSeismicRecords,
  emptySeismicSnapshot,
  evaluateSeismicState,
  formatSeismicCsv,
  loadSeismicRecords,
  mergeSeismicRecord,
  resolveSeismicProvenance,
  saveSeismicRecords
} from '../../services/seismicDsp';

interface SeismicModuleProps {
  id: string;
  index: number;
  /** Legacy worker metrics (kept for API compatibility; module computes full valve-band & ensemble SCG). */
  metrics: SeismicMetrics;
  pepLatency?: number;
  accBuffer: React.MutableRefObject<AccSample[]>;
  ecgBuffer?: React.MutableRefObject<{ i: number; v: number; hwT?: number }[]>;
  /** Optional Gold-Standard provenance, SQI, respiratory & central Breath Pacer props from App.tsx */
  isConnected?: boolean;
  isSimulating?: boolean;
  isAccActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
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

type GainZoom = 1 | 2 | 4;
type ViewMode = 'FOCUS' | 'LAB';

interface NoticeBanner {
  title: string;
  detail: string;
  tone: 'amber' | 'cyan' | 'emerald';
}

const DARK_LUT = buildSeismicLut(true);
const LIGHT_LUT = buildSeismicLut(false);
const LIVE_CONVEYOR_LAG_MS = 280; // ~1 BLE packet buffer -> silky 60 fps real-data scroll with zero invented samples
const HISTORY_MAX_POINTS = 150;
const GUIDED_SCG_PACER_BPM = 6.0;
const GUIDED_SCG_INHALE_FRAC = 0.4; // 40% inhale / 60% slow exhale for calm chest stillness

const ENS_GRID_MS = Float32Array.from(
  { length: SEISMIC_ENS_POINTS },
  (_, k) => k * SEISMIC_ENS_STEP_MS - SEISMIC_ENS_PRE_MS
);

const niceFreqStep = (nyq: number): number => (nyq > 80 ? 25 : nyq > 40 ? 10 : nyq > 20 ? 5 : 2);

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

interface LensLabels {
  header: string;
  valve: string;
  valveSub: string;
  valveTip: string;
  still: string;
  stillSub: string;
  stillTip: string;
  cons: string;
  consSub: string;
  consTip: string;
  ivct: string;
  ivctSub: string;
  ivctTip: string;
  lvet: string;
  lvetSub: string;
  lvetTip: string;
  bpm: string;
  bpmSub: string;
  bpmTip: string;
  liveTitle: string;
  specTitle: string;
  ensTitle: string;
  markers: { mc: string; ao: string; ac: string };
  states: Record<SeismicOperationalState, string>;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', LensLabels> = {
  INTUITIVE: {
    header: 'CLARITY',
    valve: 'Valve Clarity',
    valveSub: 'How sharp the valve taps are',
    valveTip: 'Share of chest vibration coming from crisp heart valve closures versus slow breathing sway.',
    still: 'Stillness',
    stillSub: 'Less movement = clearer taps',
    stillTip: 'Chest motion steadiness. Keep above 35% so tiny heart valve taps stand out clearly.',
    cons: 'Beat Match',
    consSub: 'How alike each beat feels',
    consTip: 'How closely each individual heartbeat vibration matches your average beat shape.',
    ivct: 'Squeeze-Up Time',
    ivctSub: 'Valves shut to blood push-out',
    ivctTip: 'Short pressure-building pause between mitral closure and the aortic valve opening.',
    lvet: 'Lub-to-Dub Gap',
    lvetSub: 'Time blood is pushed out',
    lvetTip: 'Duration between aortic opening (lub) and aortic closure (dub).',
    bpm: 'Heart Rate',
    bpmSub: 'Counted from chest taps',
    bpmTip: 'Heart rate estimated directly from the spacing of your chest valve taps.',
    liveTitle: 'Live Chest Valve Vibrations',
    specTitle: 'Vibration Heat Map & Frequency Slice',
    ensTitle: 'Your Average Heartbeat Shape',
    markers: { mc: 'Shut', ao: 'Push', ac: 'Dub' },
    states: {
      DISCONNECTED: 'Waiting for chest sensor',
      STALE: 'Motion feed paused',
      LOW_RATE: 'Sensor too slow for valve detail',
      SQI_GATED: 'Signal quality pause',
      MOTION_ARTIFACT: 'Too much movement',
      WARMUP: 'Gathering heartbeats',
      CRISP_VALVES: 'Clear valve taps',
      TRACKING: 'Tracking chest taps'
    }
  },
  CLASSICAL: {
    header: 'VBR',
    valve: 'Valve-Band Ratio',
    valveSub: '15-45 Hz / (valve + 1-8 Hz)',
    valveTip: 'STFT power ratio of 15-45 Hz S1/S2 valvular transients against the 1-8 Hz thoracic floor.',
    still: 'Stillness',
    stillSub: 'Motion RMS (mG)',
    stillTip: 'Inverse log-scaled 1 s Z-axis motion RMS. Fiducials are gated below 35%.',
    cons: 'Ensemble r',
    consSub: 'Beat-to-template correlation',
    consTip: 'Mean Pearson correlation across aligned cardiac cycles in the active ensemble.',
    ivct: 'MC->AO (IVCT)',
    ivctSub: 'Isovolumic contraction proxy',
    ivctTip: 'Mechanical interval from mitral closure (MC) to aortic opening (AO) on the zero-phase ensemble.',
    lvet: 'AO->AC (LVET)',
    lvetSub: 'Systolic ejection proxy',
    lvetTip: 'Mechanical interval from aortic opening (AO) to aortic closure (AC), using HR-adaptive Weissler search bounds.',
    bpm: 'SCG Rate',
    bpmSub: 'Median beat spacing',
    bpmTip: 'Heart rate from median AO-to-AO (Template) or R-to-R (ECG-Gated) intervals.',
    liveTitle: 'Live Dorso-Ventral SCG (5-45 Hz Z-Axis)',
    specTitle: 'Z-Axis STFT Spectrogram & Live PSD',
    ensTitle: 'Beat-Averaged SCG Ensemble (Zero-Phase)',
    markers: { mc: 'MC', ao: 'AO', ac: 'AC' },
    states: {
      DISCONNECTED: 'Awaiting Z-Axis ACC',
      STALE: 'ACC Stream Stalled',
      LOW_RATE: 'Low ACC Rate (<100 Hz)',
      SQI_GATED: 'SQI Gate Active',
      MOTION_ARTIFACT: 'Motion Artifact',
      WARMUP: 'Acquiring Ensemble',
      CRISP_VALVES: 'Crisp Valve Transients',
      TRACKING: 'Broadband Chest Energy'
    }
  }
};

const STATE_ACCENT_DARK: Record<SeismicOperationalState, string> = {
  DISCONNECTED: '#94a3b8',
  STALE: '#f59e0b',
  LOW_RATE: '#fbbf24',
  SQI_GATED: '#f59e0b',
  MOTION_ARTIFACT: '#f87171',
  WARMUP: '#38bdf8',
  CRISP_VALVES: '#fb923c',
  TRACKING: '#fbbf24'
};

const STATE_ACCENT_LIGHT: Record<SeismicOperationalState, string> = {
  DISCONNECTED: '#64748b',
  STALE: '#d97706',
  LOW_RATE: '#b45309',
  SQI_GATED: '#d97706',
  MOTION_ARTIFACT: '#dc2626',
  WARMUP: '#0284c7',
  CRISP_VALVES: '#ea580c',
  TRACKING: '#b45309'
};

export const SeismicModule: React.FC<SeismicModuleProps> = ({
  id,
  index,
  pepLatency = 0,
  accBuffer,
  ecgBuffer,
  isConnected,
  isSimulating,
  isAccActive,
  epochRejected = false,
  artifactRate = 0,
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
  const L = LENS_COPY[lens];

  // Controls & view state
  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [gainZoom, setGainZoom] = useState<GainZoom>(1);
  const [scgMode, setScgMode] = useState<ScgDetectionMode>('TEMPLATE');
  const [highlightValveBand, setHighlightValveBand] = useState<boolean>(true);
  const [isFrozen, setIsFrozen] = useState<boolean>(false);

  // Audio state (strictly OFF by default on mount; synced with AudioArbiter & master mute)
  const [audioActive, setAudioActive] = useState<boolean>(() => seismicAudio.isActive());
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [notice, setNotice] = useState<NoticeBanner | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Live telemetry, records & central breath pacer sync
  const [snap, setSnap] = useState<SeismicRawSnapshot>(emptySeismicSnapshot);
  const [lastSampleWallMs, setLastSampleWallMs] = useState<number>(0);
  const [nowWallMs, setNowWallMs] = useState<number>(() => Date.now());
  const [streakSec, setStreakSec] = useState<number>(0);
  const [historyVersion, setHistoryVersion] = useState<number>(0);
  const [records, setRecords] = useState<SeismicPersonalRecords>(loadSeismicRecords);
  const [sessionBaseline, setSessionBaseline] = useState<SeismicBaseline | null>(null);
  const [bridgeSnap, setBridgeSnap] = useState(() => breathSessionBridge.getSnapshot());

  // DSP engines & zero-GC canvas buffers
  const analyzerRef = useRef<SeismicAnalyzer>(new SeismicAnalyzer());
  const ecgProcRef = useRef<EcgProcessor>(new EcgProcessor(130));
  const historyRef = useRef<SeismicHistoryPoint[]>([]);
  const lastHistoryPushMsRef = useRef<number>(0);
  const lastSampleWallRef = useRef<number>(0);
  const lastAoAudibleMsRef = useRef<number>(0);
  const lastStreakTickMsRef = useRef<number>(0);
  const streakSecRef = useRef<number>(0);
  const prevSourceSigRef = useRef<string>('');
  const recordsRef = useRef<SeismicPersonalRecords>(records);
  recordsRef.current = records;

  // 60 fps live SCG trace refs
  const liveCursorMsRef = useRef<number>(0);
  const liveScaleMgRef = useRef<number>(25);
  const liveScgBufRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveEnvBufRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveXsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveEnvTopYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveEnvBotYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveHoverXRef = useRef<number | null>(null);

  // 60 fps spectrogram offscreen cache & live SpectrumFluid PSD margin refs
  const specOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const specRenderedSeqRef = useRef<number>(-1);
  const specRenderedDarkRef = useRef<boolean>(isDarkMode);
  const specLastColWallMsRef = useRef<number>(0);
  const psdFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 8.5, floor: 0 }));
  const psdXsRef = useRef<Float32Array>(new Float32Array(SEISMIC_MAX_BINS));
  const psdYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_MAX_BINS));

  // 60 fps fluid ensemble refs
  const ensFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 8.2 }));
  const ensScaleRef = useRef<number>(0.02);
  const ensXsRef = useRef<Float32Array>(new Float32Array(SEISMIC_ENS_POINTS));
  const ensYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_ENS_POINTS));
  const ensGhostYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_ENS_POINTS));
  const ensHoverXRef = useRef<number | null>(null);
  const markerGlideRef = useRef<{ mc: number | null; ao: number | null; ac: number | null }>({
    mc: null,
    ao: null,
    ac: null
  });

  const flashNotice = useCallback(
    (title: string, detail: string, tone: NoticeBanner['tone'] = 'amber') => {
      setNotice({ title, detail, tone });
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setNotice(null), 4500);
    },
    []
  );

  // Subscribe to seismicAudio, AudioArbiter master mute, and central Breath Pacer bridge
  useEffect(() => {
    const unsubAudio = seismicAudio.subscribe(setAudioActive);
    const unsubMute = audioArbiter.subscribeMute(setIsMasterMuted);
    const unsubBridge = breathSessionBridge.subscribe(setBridgeSnap);
    return () => {
      unsubAudio();
      unsubMute();
      unsubBridge();
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Lifecycle hygiene: stop/suspend native audio whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      seismicAudio.stop();
    }
    return () => {
      seismicAudio.stop();
    };
  }, [isHidden, isPowered]);

  // Helper to clear all visual/DSP caches atomically on empty buffer or source switch
  const resetAllCaches = useCallback(() => {
    analyzerRef.current.reset();
    ecgProcRef.current.reset();
    ensFluidRef.current.reset();
    psdFluidRef.current.reset();
    historyRef.current = [];
    lastHistoryPushMsRef.current = 0;
    lastSampleWallRef.current = 0;
    lastAoAudibleMsRef.current = 0;
    lastStreakTickMsRef.current = 0;
    streakSecRef.current = 0;
    liveCursorMsRef.current = 0;
    liveScaleMgRef.current = 25;
    ensScaleRef.current = 0.02;
    specRenderedSeqRef.current = -1;
    specLastColWallMsRef.current = 0;
    markerGlideRef.current = { mc: null, ao: null, ac: null };
    setSnap(emptySeismicSnapshot());
    setLastSampleWallMs(0);
    setStreakSec(0);
    setHistoryVersion(v => v + 1);
  }, []);

  // Reset caches cleanly if hardware / simulator / disconnected source changes
  useEffect(() => {
    const sig = `${String(isSimulating)}-${String(isConnected)}`;
    if (prevSourceSigRef.current && prevSourceSigRef.current !== sig) {
      resetAllCaches();
      setSessionBaseline(null);
    }
    prevSourceSigRef.current = sig;
  }, [isSimulating, isConnected, resetAllCaches]);

  // Derived provenance & operational evaluation
  const provenance = useMemo(
    () =>
      resolveSeismicProvenance({
        hasAccData: snap.hasData,
        isConnected,
        isSimulating,
        isAccActive,
        epochRejected,
        artifactRate,
        lastSampleWallMs,
        nowWallMs
      }),
    [snap.hasData, isConnected, isSimulating, isAccActive, epochRejected, artifactRate, lastSampleWallMs, nowWallMs]
  );

  const evaluation = useMemo(() => evaluateSeismicState(snap, provenance), [snap, provenance]);
  const effectiveSnap = evaluation.snapshot;
  const opState = evaluation.opState;
  const statusColor = isDarkMode ? STATE_ACCENT_DARK[opState] : STATE_ACCENT_LIGHT[opState];

  // Keep latest reactive settings in a ref so 60 fps canvas draw loops & 10 Hz tick never tear down
  const liveCfgRef = useRef({
    isDarkMode,
    gainZoom,
    scgMode,
    pepLatency,
    highlightValveBand,
    isFrozen,
    lens,
    isIntuitive,
    isConnected,
    isSimulating,
    isAccActive,
    epochRejected,
    artifactRate,
    snap: effectiveSnap,
    opState,
    provenance
  });
  liveCfgRef.current = {
    isDarkMode,
    gainZoom,
    scgMode,
    pepLatency,
    highlightValveBand,
    isFrozen,
    lens,
    isIntuitive,
    isConnected,
    isSimulating,
    isAccActive,
    epochRejected,
    artifactRate,
    snap: effectiveSnap,
    opState,
    provenance
  };

  // --- Processing loop: 10 Hz ACC/ECG ingest + STFT, 2 Hz ensemble & state refresh ---
  // Pauses cleanly when hidden (minimized & not in Focus Theater), powered off, or frozen.
  useEffect(() => {
    if (!isPowered || isHidden || isFrozen) return;

    const an = analyzerRef.current;
    const ecgProc = ecgProcRef.current;
    let tick = 0;

    const runStep = (forceEnsemble: boolean) => {
      const cfg = liveCfgRef.current;
      const nowWall = Date.now();
      const accArr = accBuffer.current;
      const { added, wasReset } = an.ingest(accArr);

      if (wasReset) {
        ecgProc.reset();
        ensFluidRef.current.reset();
        psdFluidRef.current.reset();
        historyRef.current = [];
        lastHistoryPushMsRef.current = 0;
        lastAoAudibleMsRef.current = 0;
        lastStreakTickMsRef.current = 0;
        streakSecRef.current = 0;
        liveCursorMsRef.current = 0;
        specRenderedSeqRef.current = -1;
        markerGlideRef.current = { mc: null, ao: null, ac: null };
        setStreakSec(0);
        setHistoryVersion(v => v + 1);
        if (!accArr || accArr.length === 0) {
          lastSampleWallRef.current = 0;
          setLastSampleWallMs(0);
          setSnap(emptySeismicSnapshot());
          setNowWallMs(nowWall);
          return;
        }
      }

      if (added > 0) {
        lastSampleWallRef.current = nowWall;
        setLastSampleWallMs(nowWall);
      }

      const ecgArr = ecgBuffer?.current;
      if (ecgArr && ecgArr.length > 0) {
        if (tick % 40 === 0 && ecgArr.length > 60) {
          const span = ecgArr[ecgArr.length - 1].i - ecgArr[ecgArr.length - 60].i;
          if (span > 0) ecgProc.setFsHint((59 * 1000) / span);
        }
        ecgProc.ingest(ecgArr);
      } else if (ecgProc.t.length > 0) {
        ecgProc.reset();
      }

      const addedCols = an.updateSpectrogram(cfg.gainZoom);
      if (addedCols > 0) {
        specLastColWallMsRef.current = performance.now();
      }

      // Refresh ensemble & React state at 2 Hz (every 500 ms) or immediately on mount/unhide
      if (forceEnsemble || tick % 5 === 0) {
        const modeNow = cfg.scgMode;
        const rPeaks =
          modeNow === 'ECG_GATED' && ecgProc.peaks.length > 0
            ? ecgProc.peaks.map(p => p.trueT ?? p.t)
            : null;
        const nextSnap = an.updateEnsemble(modeNow, rPeaks);
        setSnap(nextSnap);
        setNowWallMs(nowWall);

        const nextProv = resolveSeismicProvenance({
          hasAccData: nextSnap.hasData,
          isConnected: cfg.isConnected,
          isSimulating: cfg.isSimulating,
          isAccActive: cfg.isAccActive,
          epochRejected: cfg.epochRejected,
          artifactRate: cfg.artifactRate,
          lastSampleWallMs: lastSampleWallRef.current,
          nowWallMs: nowWall
        });
        const nextEval = evaluateSeismicState(nextSnap, nextProv);

        // Live opt-in beat auscultation (fires only when user opted in AND signal is clean & still)
        if (
          seismicAudio.isActive() &&
          nextEval.fiducialsValid &&
          nextSnap.latestAoMs !== null &&
          nextSnap.latestAoMs > lastAoAudibleMsRef.current
        ) {
          lastAoAudibleMsRef.current = nextSnap.latestAoMs;
          seismicAudio.triggerLiveBeat(nextSnap.valveIndex, nextSnap.lvetMs);
        }

        // Streak & hardware-only PR accumulation (1 Hz cadence)
        const dtStreak = lastStreakTickMsRef.current > 0 ? (nowWall - lastStreakTickMsRef.current) / 1000 : 0;
        if (dtStreak >= 0.95) {
          lastStreakTickMsRef.current = nowWall;
          const incSec = Math.min(2, Math.max(1, Math.round(dtStreak)));
          if (nextEval.streakEligible) {
            const nextStreak = streakSecRef.current + incSec;
            streakSecRef.current = nextStreak;
            setStreakSec(nextStreak);

            if (nextEval.canPersistNow) {
              const merged = mergeSeismicRecord(
                recordsRef.current,
                {
                  valvePct: Math.round(nextSnap.valveIndex * 100),
                  consistency: nextSnap.consistency,
                  streakSec: nextStreak,
                  cleanTickDeltaSec: incSec
                },
                true
              );
              if (merged.changed) {
                recordsRef.current = merged.next;
                setRecords(merged.next);
                saveSeismicRecords(merged.next, true);
              }
            }
          } else if (
            nextEval.opState === 'MOTION_ARTIFACT' ||
            nextEval.opState === 'SQI_GATED' ||
            nextEval.opState === 'DISCONNECTED' ||
            nextEval.opState === 'STALE'
          ) {
            if (streakSecRef.current !== 0) {
              streakSecRef.current = 0;
              setStreakSec(0);
            }
          }
        } else if (lastStreakTickMsRef.current === 0) {
          lastStreakTickMsRef.current = nowWall;
        }

        // Append Lab trend history every 2 s while data is valid and clean
        if (
          nextSnap.hasData &&
          nextEval.opState !== 'SQI_GATED' &&
          nextEval.opState !== 'STALE' &&
          nowWall - lastHistoryPushMsRef.current >= 2000
        ) {
          lastHistoryPushMsRef.current = nowWall;
          historyRef.current.push({
            tMs: nowWall,
            valvePct: nextSnap.valveReady ? Math.round(nextSnap.valveIndex * 100) : 0,
            stillness: nextSnap.stillness,
            consistency: nextSnap.consistency,
            ivctMs: nextEval.fiducialsValid ? nextSnap.ivctMs : null,
            lvetMs: nextEval.fiducialsValid ? nextSnap.lvetMs : null,
            pepMs: nextEval.fiducialsValid ? nextSnap.pepMs : null,
            pepLvetRatio: nextEval.fiducialsValid ? nextSnap.pepLvetRatio : null,
            bpm: nextSnap.bpm
          });
          if (historyRef.current.length > HISTORY_MAX_POINTS) {
            historyRef.current.shift();
          }
          setHistoryVersion(v => v + 1);
        }
      }

      tick++;
    };

    runStep(true);
    const iv = window.setInterval(() => runStep(false), 100);
    return () => window.clearInterval(iv);
  }, [isPowered, isHidden, isFrozen, accBuffer, ecgBuffer]);

  // Immediate re-evaluation when user toggles gating mode while live
  useEffect(() => {
    if (!isPowered || isHidden || isFrozen) return;
    const an = analyzerRef.current;
    const ecgProc = ecgProcRef.current;
    const rPeaks =
      scgMode === 'ECG_GATED' && ecgProc.peaks.length > 0
        ? ecgProc.peaks.map(p => p.trueT ?? p.t)
        : null;
    setSnap(an.updateEnsemble(scgMode, rPeaks));
  }, [scgMode, isPowered, isHidden, isFrozen]);

  // --- Audio handlers (strictly opt-in, AudioArbiter-synced) ---
  const handleToggleLiveAudio = useCallback(() => {
    if (seismicAudio.isActive()) {
      seismicAudio.stop();
      return;
    }
    const ok = seismicAudio.start();
    if (!ok) {
      flashNotice(
        isIntuitive ? 'App sound is muted' : 'Global Master Mute Active',
        isIntuitive
          ? 'Unmute the main app audio button to listen to your valve taps.'
          : 'Unmute global app audio to enable live SCG S1/S2 auscultation.',
        'amber'
      );
    }
  }, [flashNotice, isIntuitive]);

  const handleHearPreview = useCallback(() => {
    const ok = seismicAudio.playPreviewPair(
      effectiveSnap.bpm,
      effectiveSnap.lvetMs,
      effectiveSnap.valveIndex
    );
    if (!ok) {
      flashNotice(
        isIntuitive ? 'App sound is muted' : 'Global Master Mute Active',
        isIntuitive
          ? 'Unmute the main app audio button to hear the lub-dub preview.'
          : 'Unmute global app audio to audition S1/S2 valve timing.',
        'amber'
      );
    }
  }, [effectiveSnap.bpm, effectiveSnap.lvetMs, effectiveSnap.valveIndex, flashNotice, isIntuitive]);

  // --- Hardware-only Baseline & Export handlers ---
  const activeBaseline = records.baseline ?? sessionBaseline;

  const handleCaptureBaseline = useCallback(() => {
    if (!evaluation.fiducialsValid) {
      flashNotice(
        isIntuitive ? 'Still settling' : 'Baseline Capture Unavailable',
        isIntuitive
          ? 'Sit still until at least 4 clean beats are collected before saving a baseline.'
          : 'Requires >= 4 aligned beats, stillness >= 35%, and clean SQI.',
        'amber'
      );
      return;
    }
    const nextBaseline: SeismicBaseline = {
      ivctMs: effectiveSnap.ivctMs,
      lvetMs: effectiveSnap.lvetMs,
      pepMs: effectiveSnap.pepMs,
      pepLvetRatio: effectiveSnap.pepLvetRatio,
      valvePct: Math.round(effectiveSnap.valveIndex * 100),
      consistency: effectiveSnap.consistency,
      bpm: effectiveSnap.bpm,
      detectionMode: effectiveSnap.detectionMode,
      capturedAt: Date.now()
    };

    if (provenance.canPersistRecords) {
      const updated: SeismicPersonalRecords = { ...recordsRef.current, baseline: nextBaseline };
      recordsRef.current = updated;
      setRecords(updated);
      saveSeismicRecords(updated, true);
      flashNotice(
        isIntuitive ? 'Resting baseline saved' : 'Hardware Resting Baseline Saved',
        `Polar H10 baseline recorded (${nextBaseline.valvePct}% clarity${nextBaseline.lvetMs ? `, LVET ${nextBaseline.lvetMs} ms` : ''}).`,
        'emerald'
      );
    } else {
      setSessionBaseline(nextBaseline);
      flashNotice(
        isIntuitive ? 'Temporary session baseline set' : 'Session-Only Baseline Captured',
        provenance.sourceMode === 'DEMO_SIMULATOR'
          ? 'Demo simulator active: baseline is kept in memory only and never written to hardware records.'
          : 'Unverified sensor stream: baseline is kept for this session only (hardware-only persistence enforced).',
        'cyan'
      );
    }
  }, [evaluation.fiducialsValid, effectiveSnap, provenance, flashNotice, isIntuitive]);

  const handleClearRecords = useCallback(() => {
    const cleared = clearSeismicRecords();
    recordsRef.current = cleared;
    setRecords(cleared);
    setSessionBaseline(null);
    flashNotice(
      isIntuitive ? 'Saved records cleared' : 'Hardware SCG Records Cleared',
      'Stored Polar H10 baseline and best-clarity records have been reset.',
      'cyan'
    );
  }, [flashNotice, isIntuitive]);

  const handleExportCsv = useCallback(() => {
    const pts = historyRef.current;
    if (pts.length === 0) {
      flashNotice(
        isIntuitive ? 'Nothing to export yet' : 'No SCG Samples Recorded',
        'Wait a few seconds for clean SCG history to accumulate before exporting CSV.',
        'amber'
      );
      return;
    }
    const csv = formatSeismicCsv(pts, provenance.sourceMode, effectiveSnap.detectionMode);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heart-scg-${provenance.sourceMode.toLowerCase()}-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [provenance.sourceMode, effectiveSnap.detectionMode, flashNotice, isIntuitive]);

  // --- Linked central Breath Pacer state (zero duplicate internal pacer) ---
  const linkedPacer = useMemo(() => {
    if (bridgeSnap?.isRunning) {
      return {
        running: true,
        phaseLabel: bridgeSnap.phaseLabel || 'Breathing',
        rateText:
          typeof bridgeSnap.rateBpm === 'number' && bridgeSnap.rateBpm > 0
            ? `${bridgeSnap.rateBpm.toFixed(1)}/min`
            : bridgeSnap.metaText || 'Active'
      };
    }
    if (isPacerRunning && pacerState) {
      return {
        running: true,
        phaseLabel: pacerState.phase,
        rateText: 'Active'
      };
    }
    return { running: false, phaseLabel: '', rateText: '' };
  }, [bridgeSnap, isPacerRunning, pacerState]);

  const handleToggleBreathGuide = useCallback(() => {
    if (linkedPacer.running) {
      if (onStopPacer) onStopPacer();
      else onOpenBreathPacer?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(GUIDED_SCG_PACER_BPM, true, GUIDED_SCG_INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [linkedPacer.running, onStopPacer, onSetPacerRate, onOpenBreathPacer]);

  // =========================================================================
  // CANVAS 1: Live 60 fps Dorso-Ventral SCG Waveform & Valve-Band Envelope
  // =========================================================================
  const drawLiveTrace = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const cfg = liveCfgRef.current;
    const dark = cfg.isDarkMode;
    const an = analyzerRef.current;
    const bg = dark ? '#05080f' : '#f8fafc';
    const gridClr = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.09)';
    const zeroClr = dark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(15, 23, 42, 0.18)';
    const textMuted = dark ? '#94a3b8' : '#475569';
    const waveClr = dark ? '#fb923c' : '#ea580c';
    const envFill = dark ? 'rgba(251, 146, 60, 0.14)' : 'rgba(234, 88, 12, 0.12)';
    const envStroke = dark ? 'rgba(251, 191, 36, 0.42)' : 'rgba(217, 119, 6, 0.45)';
    const aoClr = dark ? '#fbbf24' : '#b45309';
    const rPeakClr = dark ? '#38bdf8' : '#0284c7';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 40;
    const padR = 12;
    const padT = 14;
    const padB = 20;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const midY = padT + plotH / 2;

    const latestMs = an.getLatestStreamMs();
    if (!cfg.snap.hasData || latestMs <= 0) {
      ctx.font = '11px monospace';
      ctx.fillStyle = textMuted;
      ctx.textAlign = 'center';
      ctx.fillText(
        cfg.isIntuitive
          ? 'Waiting for chest strap motion signal...'
          : 'Awaiting dorso-ventral Z-axis accelerometer stream...',
        width / 2,
        height / 2 + 4
      );
      return;
    }

    // Smooth real-data conveyor cursor: stays ~1 BLE packet behind latestMs (zero stutter, zero fake extrapolation)
    const spanMs = latestMs - an.getEarliestStreamMs();
    const targetLag = Math.min(LIVE_CONVEYOR_LAG_MS, Math.max(0, spanMs * 0.25));
    const targetRightMs = latestMs - targetLag;
    let cursorMs = liveCursorMsRef.current;

    if (cfg.isFrozen && cursorMs > 0) {
      cursorMs = Math.min(cursorMs, latestMs);
    } else if (cursorMs <= 0 || Math.abs(targetRightMs - cursorMs) > 1500) {
      cursorMs = targetRightMs;
    } else if (cfg.opState === 'STALE') {
      cursorMs = glide(cursorMs, latestMs, 5.0, dt);
    } else {
      cursorMs += dt * 1000;
      const err = targetRightMs - cursorMs;
      cursorMs += err * (1 - Math.exp(-5.0 * Math.max(0.001, dt)));
      if (cursorMs > latestMs) cursorMs = latestMs;
    }
    liveCursorMsRef.current = cursorMs;

    const scgBuf = liveScgBufRef.current;
    const envBuf = liveEnvBufRef.current;
    const { validStart, maxAbsMg } = an.fillLiveWindow(
      cursorMs,
      SEISMIC_LIVE_WINDOW_SEC,
      scgBuf,
      envBuf
    );

    // Breathing Y scale (rises quickly, settles gently; scaled by gain zoom)
    const desiredScale = Math.max(8, (maxAbsMg * 1.18) / cfg.gainZoom);
    const riseRate = desiredScale > liveScaleMgRef.current ? 7.0 : 1.4;
    const scaleMg = glide(liveScaleMgRef.current, desiredScale, riseRate, dt || 0.016);
    liveScaleMgRef.current = Math.max(6, scaleMg);

    // Horizontal mG gridlines
    ctx.strokeStyle = gridClr;
    ctx.lineWidth = 1;
    ctx.font = '9px monospace';
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'right';
    const ticks = [-1, -0.5, 0, 0.5, 1];
    for (let ti = 0; ti < ticks.length; ti++) {
      const f = ticks[ti];
      const y = midY - f * (plotH * 0.44);
      ctx.strokeStyle = f === 0 ? zeroClr : gridClr;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      if (f === 0 || f === 1 || f === -1) {
        const mgLabel = f === 0 ? '0' : `${f > 0 ? '+' : ''}${Math.round(f * liveScaleMgRef.current)}`;
        ctx.fillText(mgLabel, padL - 5, y + 3);
      }
    }

    // Vertical time ticks (-4s .. 0s)
    ctx.strokeStyle = gridClr;
    ctx.textAlign = 'center';
    const secStep = width < 380 ? 2 : 1;
    for (let s = 0; s <= Math.floor(SEISMIC_LIVE_WINDOW_SEC); s += secStep) {
      const x = padL + plotW * (1 - s / SEISMIC_LIVE_WINDOW_SEC);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.fillText(s === 0 ? 'now' : `-${s}s`, Math.min(padL + plotW - 10, x), height - 5);
    }

    const validCount = SEISMIC_LIVE_TRACE_COLS - validStart;
    if (validCount >= 3) {
      const xs = liveXsRef.current;
      const ys = liveYsRef.current;
      const topYs = liveEnvTopYsRef.current;
      const botYs = liveEnvBotYsRef.current;
      const invCols = 1 / (SEISMIC_LIVE_TRACE_COLS - 1);
      const halfH = plotH * 0.44;
      const invScale = 1 / liveScaleMgRef.current;

      for (let i = 0; i < validCount; i++) {
        const idx = validStart + i;
        xs[i] = padL + idx * invCols * plotW;
        const normV = Math.max(-1.05, Math.min(1.05, scgBuf[idx] * invScale));
        ys[i] = midY - normV * halfH;
        const normEnv = Math.min(1.0, (envBuf[idx] * 1.45) * invScale);
        topYs[i] = midY - normEnv * halfH;
        botYs[i] = midY + normEnv * halfH;
      }

      // 15-45 Hz valve-band energy envelope ribbon (toggled by Valve Band button)
      if (cfg.highlightValveBand && cfg.snap.bandSupported) {
        ctx.save();
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, topYs, validCount, false);
        traceMonotoneSplineReverse(ctx, xs, botYs, validCount, true);
        ctx.closePath();
        ctx.fillStyle = envFill;
        ctx.fill();

        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, topYs, validCount, false);
        ctx.strokeStyle = envStroke;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // Crisp 60 fps dorso-ventral SCG trace
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, validCount, false);
      ctx.strokeStyle = cfg.opState === 'MOTION_ARTIFACT' || cfg.opState === 'SQI_GATED'
        ? (dark ? 'rgba(248, 113, 113, 0.72)' : 'rgba(220, 38, 38, 0.72)')
        : waveClr;
      ctx.lineWidth = 1.65;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Live AO beat ticks along top edge
      const leftEdgeMs = cursorMs - SEISMIC_LIVE_WINDOW_SEC * 1000;
      const aoList = an.getAoMarkersInRange(leftEdgeMs, cursorMs);
      if (cfg.opState !== 'MOTION_ARTIFACT' && cfg.opState !== 'SQI_GATED') {
        for (let i = 0; i < aoList.length; i++) {
          const frac = (aoList[i] - leftEdgeMs) / (SEISMIC_LIVE_WINDOW_SEC * 1000);
          const x = padL + frac * plotW;
          ctx.fillStyle = aoClr;
          ctx.beginPath();
          ctx.moveTo(x, padT + 7);
          ctx.lineTo(x - 3, padT + 1);
          ctx.lineTo(x + 3, padT + 1);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Live ECG R-peak ticks when ECG-Gated mode has live ECG
      if (cfg.scgMode === 'ECG_GATED' && ecgProcRef.current.peaks.length > 0) {
        const peaks = ecgProcRef.current.peaks;
        ctx.strokeStyle = rPeakClr;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        for (let i = peaks.length - 1; i >= 0; i--) {
          const rt = peaks[i].trueT ?? peaks[i].t;
          if (rt < leftEdgeMs) break;
          if (rt > cursorMs) continue;
          const frac = (rt - leftEdgeMs) / (SEISMIC_LIVE_WINDOW_SEC * 1000);
          const x = padL + frac * plotW;
          ctx.beginPath();
          ctx.moveTo(x, padT + 9);
          ctx.lineTo(x, padT + plotH);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();

      // Interactive hover readout
      const hx = liveHoverXRef.current;
      if (hx !== null && hx >= padL && hx <= padL + plotW) {
        const frac = (hx - padL) / plotW;
        const colIdx = Math.round(frac * (SEISMIC_LIVE_TRACE_COLS - 1));
        if (colIdx >= validStart && colIdx < SEISMIC_LIVE_TRACE_COLS) {
          const relSec = -(1 - frac) * SEISMIC_LIVE_WINDOW_SEC;
          const mg = scgBuf[colIdx];
          const envMg = envBuf[colIdx];
          ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.3)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, padT);
          ctx.lineTo(hx, padT + plotH);
          ctx.stroke();

          const label = `${relSec.toFixed(2)}s  ${mg >= 0 ? '+' : ''}${mg.toFixed(1)} mG  env ${envMg.toFixed(1)}`;
          ctx.font = '10px monospace';
          const tw = ctx.measureText(label).width + 10;
          const bx = Math.min(width - padR - tw, Math.max(padL + 2, hx - tw / 2));
          ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)';
          ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.2)';
          ctx.fillRect(bx, padT + 2, tw, 17);
          ctx.strokeRect(bx, padT + 2, tw, 17);
          ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
          ctx.textAlign = 'left';
          ctx.fillText(label, bx + 5, padT + 14);
        }
      }
    }

    // Y-axis unit tag
    ctx.font = '9px monospace';
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'left';
    ctx.fillText('mG', 4, padT + 8);
  }, []);

  // =========================================================================
  // CANVAS 2: 60 fps STFT Valve Spectrogram + SpectrumFluid Live PSD Margin
  // =========================================================================
  const drawSpectrogram = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const cfg = liveCfgRef.current;
    const dark = cfg.isDarkMode;
    const an = analyzerRef.current;
    const nyq = an.fs > 0 ? an.fs / 2 : 0;

    const bg = dark ? '#05080f' : '#f8fafc';
    const gridClr = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)';
    const textMuted = dark ? '#94a3b8' : '#475569';
    const bandClr = dark ? 'rgba(251, 146, 60, 0.72)' : 'rgba(234, 88, 12, 0.75)';
    const bandFill = dark ? 'rgba(251, 146, 60, 0.10)' : 'rgba(234, 88, 12, 0.08)';
    const dividerClr = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 36;
    const padR = 8;
    const padT = 10;
    const padB = 14;
    const psdW = Math.max(48, Math.min(82, Math.round(width * 0.22)));
    const gapW = 6;
    const plotW = Math.max(40, width - padL - padR - psdW - gapW);
    const plotH = Math.max(20, height - padT - padB);
    const psdX = padL + plotW + gapW;

    if (nyq <= 0 || an.colCount === 0) {
      ctx.font = '10px monospace';
      ctx.fillStyle = textMuted;
      ctx.textAlign = 'center';
      ctx.fillText(
        cfg.isIntuitive ? 'Waiting for valve heat map...' : 'Awaiting STFT frames...',
        width / 2,
        height / 2 + 3
      );
      return;
    }

    const bins = Math.max(2, an.colBins);

    // Update cached offscreen spectrogram canvas ONLY when new STFT columns arrive or theme changes
    if (
      !specOffscreenRef.current ||
      specOffscreenRef.current.width !== SEISMIC_HISTORY_COLS ||
      specOffscreenRef.current.height !== bins
    ) {
      const off = document.createElement('canvas');
      off.width = SEISMIC_HISTORY_COLS;
      off.height = bins;
      specOffscreenRef.current = off;
      specRenderedSeqRef.current = -1;
    }

    if (specRenderedSeqRef.current !== an.colSeq || specRenderedDarkRef.current !== dark) {
      const off = specOffscreenRef.current;
      const octx = off.getContext('2d');
      if (octx) {
        const lut = dark ? DARK_LUT : LIGHT_LUT;
        octx.fillStyle = bg;
        octx.fillRect(0, 0, off.width, off.height);
        an.forEachColumn((col, slot) => {
          for (let b = 1; b < bins; b++) {
            const v = col[b];
            if (v < 0.04) continue;
            octx.fillStyle = lut[Math.min(63, Math.round(v * 63))];
            octx.fillRect(slot, bins - 1 - b, 1, 1);
          }
        });
      }
      specRenderedSeqRef.current = an.colSeq;
      specRenderedDarkRef.current = dark;
    }

    // Smooth sub-column horizontal scroll offset at 60 fps
    const colPeriodMs = an.fs > 0 ? ((Math.max(4, an.winN >> 2) / an.fs) * 1000) : 80;
    const elapsedSinceCol =
      cfg.isFrozen || cfg.opState === 'STALE' || specLastColWallMsRef.current <= 0
        ? 0
        : Math.max(0, Math.min(colPeriodMs, performance.now() - specLastColWallMsRef.current));
    const subColPx = (elapsedSinceCol / Math.max(16, colPeriodMs)) * (plotW / SEISMIC_HISTORY_COLS);

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(specOffscreenRef.current, padL - subColPx, padT, plotW + plotW / SEISMIC_HISTORY_COLS, plotH);
    ctx.restore();

    const yOf = (hz: number) => padT + plotH - (Math.min(hz, nyq) / nyq) * plotH;
    const bandOk = an.fs >= 100;

    // 15-45 Hz Valve-Band dashed guide across spectrogram & PSD slice
    if (cfg.highlightValveBand && bandOk) {
      const yTop = yOf(SEISMIC_VALVE_HI_HZ);
      const yBot = yOf(SEISMIC_VALVE_LO_HZ);
      ctx.fillStyle = bandFill;
      ctx.fillRect(psdX, yTop, psdW, Math.max(1, yBot - yTop));

      ctx.strokeStyle = bandClr;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yTop);
      ctx.lineTo(psdX + psdW, yTop);
      ctx.moveTo(padL, yBot);
      ctx.lineTo(psdX + psdW, yBot);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Frequency gridlines
    ctx.strokeStyle = gridClr;
    ctx.lineWidth = 1;
    ctx.font = '9px monospace';
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'right';
    const step = niceFreqStep(nyq);
    for (let hz = 0; hz <= nyq + 0.01; hz += step) {
      const y = yOf(hz);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(`${hz}`, padL - 4, y + 3);
    }

    // Divider between spectrogram and right-margin SpectrumFluid PSD profile
    ctx.strokeStyle = dividerClr;
    ctx.beginPath();
    ctx.moveTo(psdX, padT);
    ctx.lineTo(psdX, padT + plotH);
    ctx.stroke();

    // Step 60 fps SpectrumFluid PSD profile (real STFT instantaneous column)
    const freqs = cfg.snap.livePsdFreqs;
    const psdNorm = cfg.snap.livePsdNorm;
    const fluid = psdFluidRef.current;
    if (freqs.length >= 2 && psdNorm.length === freqs.length) {
      if (cfg.isFrozen || !fluid.ready) {
        fluid.snap(freqs, psdNorm);
      } else {
        fluid.step(freqs, psdNorm, dt || 0.016);
      }
    }

    if (fluid.ready) {
      const nBins = Math.min(fluid.values.length, SEISMIC_MAX_BINS);
      const pxs = psdXsRef.current;
      const pys = psdYsRef.current;
      // Rotate: vertical axis is frequency (bottom->top), horizontal axis is normalized power
      // Note: traceMonotoneSpline expects ascending X, so draw clean vertical polyline/bezier or swap
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(psdX, yOf(fluid.freqs[0]));
      for (let b = 0; b < nBins; b++) {
        const py = yOf(fluid.freqs[b]);
        const px = psdX + Math.max(0, Math.min(1, fluid.values[b])) * (psdW - 4);
        pxs[b] = px;
        pys[b] = py;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(psdX, yOf(fluid.freqs[nBins - 1]));
      ctx.closePath();
      ctx.fillStyle = dark ? 'rgba(251, 146, 60, 0.22)' : 'rgba(234, 88, 12, 0.18)';
      ctx.fill();

      ctx.beginPath();
      for (let b = 0; b < nBins; b++) {
        if (b === 0) ctx.moveTo(pxs[b], pys[b]);
        else ctx.lineTo(pxs[b], pys[b]);
      }
      ctx.strokeStyle = dark ? '#fb923c' : '#ea580c';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Bottom axis footer
    ctx.font = '8.5px monospace';
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'left';
    const hopSec = an.fs > 0 ? Math.max(4, an.winN >> 2) / an.fs : 0.08;
    const spanS = Math.round(SEISMIC_HISTORY_COLS * hopSec);
    ctx.fillText(`Hz · ~${spanS}s`, 4, height - 3);
    ctx.textAlign = 'right';
    ctx.fillText('PSD', psdX + psdW - 2, height - 3);
  }, []);

  // =========================================================================
  // CANVAS 3: 60 fps Superfluid Beat-Averaged SCG Ensemble (MC / AO / AC)
  // =========================================================================
  const drawEnsemble = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const cfg = liveCfgRef.current;
    const dark = cfg.isDarkMode;
    const s = cfg.snap;
    const bg = dark ? '#05080f' : '#f8fafc';
    const gridClr = dark ? 'rgba(148, 163, 184, 0.13)' : 'rgba(15, 23, 42, 0.10)';
    const textMuted = dark ? '#94a3b8' : '#475569';
    const ghostClr = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(71, 85, 105, 0.16)';
    const meanClr = dark ? '#fb923c' : '#ea580c';
    const mcClr = dark ? '#38bdf8' : '#0284c7';
    const aoClr = dark ? '#fbbf24' : '#d97706';
    const acClr = dark ? '#f472b6' : '#db2777';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 12;
    const padR = 12;
    const padT = 18;
    const padB = 18;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);
    const midY = padT + plotH / 2;

    const ens = s.ensemble;
    if (!ens) {
      ctx.font = '10px monospace';
      ctx.fillStyle = textMuted;
      ctx.textAlign = 'center';
      const msg = !s.hasData
        ? cfg.isIntuitive
          ? 'Waiting for chest motion signal...'
          : 'Awaiting chest accelerometer stream...'
        : cfg.isIntuitive
          ? `Gathering heartbeats... (${s.beats} of ${SEISMIC_MIN_WARMUP_BEATS})`
          : `Aligning beats... (${s.beats}/${SEISMIC_MIN_WARMUP_BEATS})`;
      ctx.fillText(msg, width / 2, height / 2 + 3);
      return;
    }

    // Step 60 fps SpectrumFluid so ensemble shape morphs smoothly without snapping
    const fluid = ensFluidRef.current;
    if (cfg.isFrozen || !fluid.ready) {
      fluid.snap(ENS_GRID_MS, ens);
    } else {
      fluid.step(ENS_GRID_MS, ens, dt || 0.016);
    }

    const drawn = fluid.ready ? fluid.values : ens;

    let maxAmp = 1e-6;
    for (let k = 0; k < SEISMIC_ENS_POINTS; k++) {
      const av = Math.abs(drawn[k]);
      if (av > maxAmp) maxAmp = av;
    }
    for (let t = 0; t < s.traces.length; t++) {
      const tr = s.traces[t];
      for (let k = 0; k < SEISMIC_ENS_POINTS; k += 2) {
        const av = Math.abs(tr[k]) * 0.72;
        if (av > maxAmp) maxAmp = av;
      }
    }
    const amp = glide(
      ensScaleRef.current,
      maxAmp,
      maxAmp > ensScaleRef.current ? 7.0 : 1.6,
      dt || 0.016
    );
    ensScaleRef.current = Math.max(1e-6, amp);

    const xOf = (k: number) => padL + (k / (SEISMIC_ENS_POINTS - 1)) * plotW;
    const yOf = (v: number) => midY - (v / ensScaleRef.current) * (plotH / 2) * 0.88;

    // Horizontal zero line & time grid
    ctx.strokeStyle = gridClr;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, midY);
    ctx.lineTo(padL + plotW, midY);
    ctx.stroke();

    ctx.font = '9px monospace';
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'center';
    const msStep = width < 320 ? 200 : 100;
    for (let ms = -100; ms <= 600; ms += msStep) {
      const k = (ms + SEISMIC_ENS_PRE_MS) / SEISMIC_ENS_STEP_MS;
      const x = xOf(k);
      ctx.strokeStyle = gridClr;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.fillText(`${ms}`, x, height - 4);
    }

    // Shaded IVCT & LVET interval regions when fiducials are active
    const fidActive =
      cfg.opState !== 'MOTION_ARTIFACT' &&
      cfg.opState !== 'SQI_GATED' &&
      cfg.opState !== 'STALE' &&
      s.stillness >= SEISMIC_STILLNESS_GATE;

    const glideMark = (cur: number | null, tgt: number | null): number | null => {
      if (tgt === null) return null;
      if (cur === null || cfg.isFrozen) return tgt;
      return glide(cur, tgt, 10.0, dt || 0.016);
    };

    if (fidActive) {
      markerGlideRef.current = {
        mc: glideMark(markerGlideRef.current.mc, s.markers.mc),
        ao: glideMark(markerGlideRef.current.ao, s.markers.ao),
        ac: glideMark(markerGlideRef.current.ac, s.markers.ac)
      };
      const { mc, ao, ac } = markerGlideRef.current;
      if (mc !== null && ao !== null && ao > mc) {
        ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(2, 132, 199, 0.08)';
        ctx.fillRect(xOf(mc), padT, xOf(ao) - xOf(mc), plotH);
      }
      if (ao !== null && ac !== null && ac > ao) {
        ctx.fillStyle = dark ? 'rgba(244, 114, 182, 0.07)' : 'rgba(219, 39, 119, 0.07)';
        ctx.fillRect(xOf(ao), padT, xOf(ac) - xOf(ao), plotH);
      }
    } else {
      markerGlideRef.current = { mc: null, ao: null, ac: null };
    }

    // Individual beat ghost traces
    const xs = ensXsRef.current;
    const ys = ensYsRef.current;
    const gys = ensGhostYsRef.current;
    for (let k = 0; k < SEISMIC_ENS_POINTS; k++) xs[k] = xOf(k);

    ctx.strokeStyle = ghostClr;
    ctx.lineWidth = 1;
    for (let t = 0; t < s.traces.length; t++) {
      const tr = s.traces[t];
      for (let k = 0; k < SEISMIC_ENS_POINTS; k++) gys[k] = yOf(tr[k]);
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, gys, SEISMIC_ENS_POINTS, false);
      ctx.stroke();
    }

    // Fluid beat-averaged SCG ensemble spline
    for (let k = 0; k < SEISMIC_ENS_POINTS; k++) ys[k] = yOf(drawn[k]);
    ctx.strokeStyle = meanClr;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, SEISMIC_ENS_POINTS, false);
    ctx.stroke();

    // Fiducial needles & labels with anti-overlap spacing
    const labels = LENS_COPY[cfg.lens].markers;
    if (fidActive) {
      const marks: { k: number; label: string; color: string }[] = [];
      const mg = markerGlideRef.current;
      if (mg.mc !== null) marks.push({ k: mg.mc, label: labels.mc, color: mcClr });
      if (mg.ao !== null) marks.push({ k: mg.ao, label: labels.ao, color: aoClr });
      if (mg.ac !== null) marks.push({ k: mg.ac, label: labels.ac, color: acClr });

      let prevLabelRight = -Infinity;
      for (let i = 0; i < marks.length; i++) {
        const m = marks[i];
        const x = xOf(m.k);
        const kInt = Math.max(0, Math.min(SEISMIC_ENS_POINTS - 1, Math.round(m.k)));
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(x, yOf(drawn[kInt]), 3.2, 0, Math.PI * 2);
        ctx.fill();

        const lw = ctx.measureText(m.label).width;
        let lx = x;
        if (lx - lw / 2 < prevLabelRight + 6) {
          lx = prevLabelRight + 6 + lw / 2;
        }
        lx = Math.min(width - padR - lw / 2, Math.max(padL + lw / 2, lx));
        ctx.textAlign = 'center';
        ctx.fillText(m.label, lx, 12);
        prevLabelRight = lx + lw / 2;
      }
    } else {
      ctx.fillStyle = dark ? '#f87171' : '#dc2626';
      ctx.textAlign = 'center';
      ctx.fillText(
        cfg.opState === 'SQI_GATED'
          ? 'Fiducials paused (SQI gate active)'
          : cfg.opState === 'STALE'
            ? 'Fiducials paused (stream stalled)'
            : `Fiducials paused (stillness < ${SEISMIC_STILLNESS_GATE}%)`,
        width / 2,
        12
      );
    }

    // Hover crosshair inspection
    const hx = ensHoverXRef.current;
    if (hx !== null && hx >= padL && hx <= padL + plotW) {
      const frac = (hx - padL) / plotW;
      const k = Math.max(0, Math.min(SEISMIC_ENS_POINTS - 1, Math.round(frac * (SEISMIC_ENS_POINTS - 1))));
      const ms = k * SEISMIC_ENS_STEP_MS - SEISMIC_ENS_PRE_MS;
      const mgVal = drawn[k] * 1000;
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xOf(k), padT);
      ctx.lineTo(xOf(k), padT + plotH);
      ctx.stroke();

      const tip = `${ms >= 0 ? '+' : ''}${ms} ms  ${mgVal >= 0 ? '+' : ''}${mgVal.toFixed(1)} mG`;
      const tw = ctx.measureText(tip).width + 10;
      const bx = Math.min(width - padR - tw, Math.max(padL + 2, xOf(k) - tw / 2));
      ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.2)';
      ctx.fillRect(bx, padT + 2, tw, 16);
      ctx.strokeRect(bx, padT + 2, tw, 16);
      ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText(tip, bx + 5, padT + 13);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = textMuted;
    ctx.fillText(
      cfg.isIntuitive ? `${s.beats} beats averaged` : `${s.beats} beats · ms from AO`,
      padL + 2,
      padT + plotH - 4
    );
  }, []);

  // =========================================================================
  // CANVAS 4 (LAB ONLY): Rolling Valve Clarity & Stillness Trend
  // =========================================================================
  const drawLabTrend = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const dark = liveCfgRef.current.isDarkMode;
    const pts = historyRef.current;
    const bg = dark ? '#05080f' : '#f8fafc';
    const gridClr = dark ? 'rgba(148, 163, 184, 0.13)' : 'rgba(15, 23, 42, 0.10)';
    const textMuted = dark ? '#94a3b8' : '#475569';
    const valveClr = dark ? '#fb923c' : '#ea580c';
    const stillClr = dark ? '#34d399' : '#059669';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 32;
    const padR = 10;
    const padT = 12;
    const padB = 14;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(16, height - padT - padB);

    ctx.font = '9px monospace';
    if (pts.length < 2) {
      ctx.fillStyle = textMuted;
      ctx.textAlign = 'center';
      ctx.fillText('Recording rolling SCG clarity & stillness history...', width / 2, height / 2 + 3);
      return;
    }

    ctx.strokeStyle = gridClr;
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'right';
    for (const pct of [0, 50, 100]) {
      const y = padT + plotH * (1 - pct / 100);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(`${pct}%`, padL - 4, y + 3);
    }

    // 35% Stillness gate line
    const yGate = padT + plotH * (1 - SEISMIC_STILLNESS_GATE / 100);
    ctx.strokeStyle = dark ? 'rgba(248, 113, 113, 0.35)' : 'rgba(220, 38, 38, 0.35)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, yGate);
    ctx.lineTo(padL + plotW, yGate);
    ctx.stroke();
    ctx.setLineDash([]);

    const n = pts.length;
    const xs = new Float32Array(n);
    const yValve = new Float32Array(n);
    const yStill = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = padL + (i / (n - 1)) * plotW;
      yValve[i] = padT + plotH * (1 - Math.max(0, Math.min(100, pts[i].valvePct)) / 100);
      yStill[i] = padT + plotH * (1 - Math.max(0, Math.min(100, pts[i].stillness)) / 100);
    }

    ctx.strokeStyle = stillClr;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, yStill, n, false);
    ctx.stroke();

    ctx.strokeStyle = valveClr;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, yValve, n, false);
    ctx.stroke();
  }, []);

  // --- Derived display readouts ---
  const valvePct = Math.round(effectiveSnap.valveIndex * 100);
  const fiducialsValid = evaluation.fiducialsValid;
  const showValveValue = effectiveSnap.hasData && effectiveSnap.bandSupported && effectiveSnap.valveReady;
  const showStillValue = effectiveSnap.hasData && opState !== 'STALE';
  const showConsValue = Boolean(effectiveSnap.ensemble) && opState !== 'STALE';

  // Provenance badges per readout (NEVER stamp simulated/unverified data as MEASURED)
  const accProv: MetricProvenance = provenance.accProvenance;
  const fidProv: MetricProvenance = provenance.fiducialProvenance;
  const pepProv: MetricProvenance =
    effectiveSnap.detectionMode === 'ECG_GATED' && effectiveSnap.ecgGatedReady
      ? provenance.ecgGatedPepProvenance
      : provenance.templatePepProvenance;

  const sourceBadge = useMemo(() => {
    switch (provenance.sourceMode) {
      case 'LIVE_POLAR_H10_ACC':
        return {
          label:
            effectiveSnap.fs > 0
              ? `Polar H10 PMD ACC · ${Math.round(effectiveSnap.fs)} Hz`
              : 'Polar H10 PMD ACC',
          tag: 'Measured',
          cls: isDarkMode
            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
            : 'border-emerald-300 bg-emerald-50 text-emerald-800',
          dot: 'bg-emerald-400'
        };
      case 'DEMO_SIMULATOR':
        return {
          label:
            effectiveSnap.fs > 0
              ? `Demo Simulator (ODE SCG) · ${Math.round(effectiveSnap.fs)} Hz`
              : 'Demo Simulator (ODE SCG)',
          tag: 'Model',
          cls: isDarkMode
            ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
            : 'border-amber-300 bg-amber-50 text-amber-800',
          dot: 'bg-amber-400'
        };
      case 'UNVERIFIED_ACC':
        return {
          label:
            effectiveSnap.fs > 0
              ? `ACC Stream (Unverified Source) · ${Math.round(effectiveSnap.fs)} Hz`
              : 'ACC Stream (Unverified Source)',
          tag: 'Model',
          cls: isDarkMode
            ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
            : 'border-cyan-300 bg-cyan-50 text-cyan-800',
          dot: 'bg-cyan-400'
        };
      default:
        return {
          label: isIntuitive ? 'Chest sensor standby' : 'ACC Standby',
          tag: 'Idle',
          cls: isDarkMode
            ? 'border-slate-700 bg-slate-900/70 text-slate-400'
            : 'border-slate-300 bg-slate-100 text-slate-600',
          dot: 'bg-slate-400'
        };
    }
  }, [provenance.sourceMode, effectiveSnap.fs, isDarkMode, isIntuitive]);

  const coachingCue = useMemo(() => {
    const isDemo = provenance.sourceMode === 'DEMO_SIMULATOR';
    if (opState === 'DISCONNECTED') {
      return isIntuitive
        ? 'Wear the chest strap snugly on bare skin and sit still. Live valve vibrations appear as soon as the motion feed starts.'
        : 'Awaiting dorso-ventral Z-axis accelerometry (200 Hz Polar H10 PMD ACC or simulator) to resolve 15-45 Hz S1/S2 transients.';
    }
    if (opState === 'STALE') {
      return isIntuitive
        ? 'The motion signal paused. Check your strap connection or resume the demo to continue.'
        : 'Z-axis ACC stream stalled (> 5 s without fresh samples). Fiducials and streak tracking are paused.';
    }
    if (opState === 'SQI_GATED') {
      return isIntuitive
        ? `The signal has too much interference right now (${provenance.artifactPct}% noise). Sit still and keep the strap snug while readings pause.`
        : `SQI gate active (${provenance.artifactPct}% artifact rate${epochRejected ? ', epoch rejected' : ''}). MC/AO/AC fiducials, streaks, and record updates are paused.`;
    }
    if (opState === 'MOTION_ARTIFACT') {
      return isIntuitive
        ? 'You are moving too much for the tiny valve taps to show. Rest your back, soften your shoulders, and exhale gently.'
        : `Motion RMS ${effectiveSnap.motionRmsMg.toFixed(0)} mG swamps the 15-45 Hz valve band. Hold still or recline; SCG fiducials are gated below ${SEISMIC_STILLNESS_GATE}% stillness.`;
    }
    if (opState === 'LOW_RATE') {
      return isIntuitive
        ? `Your sensor samples ${Math.round(effectiveSnap.fs)} times per second, too slow to capture crisp valve taps. The beat shape still tracks overall movement.`
        : `ACC fs ${Math.round(effectiveSnap.fs)} Hz (Nyquist ${Math.round(effectiveSnap.nyquist)} Hz) is below the 100 Hz minimum required for the 15-45 Hz valve band.`;
    }
    if (opState === 'WARMUP') {
      return isIntuitive
        ? `Gathering clean heartbeats (${effectiveSnap.beats} of ${SEISMIC_MIN_WARMUP_BEATS}). Stay still and breathe gently while your average valve shape forms.`
        : `Warming up SCG ensemble (${effectiveSnap.beats}/${SEISMIC_MIN_WARMUP_BEATS} aligned beats). Stay still to lock zero-phase MC/AO/AC fiducials.`;
    }
    if (isIntuitive) {
      return effectiveSnap.consistency >= 60
        ? `Your heart valve taps look steady and alike (${effectiveSnap.consistency}% match). Slow, easy exhales keep the trace crisp.`
        : 'Taps look slightly uneven. Take a slow, gentle out-breath and rest still for 15 seconds while the average settles.';
    }
    return `${isDemo ? '[Demo Model] ' : ''}Valve-band (15-45 Hz) share ${valvePct}% vs 1-8 Hz floor; ensemble r ${(effectiveSnap.consistency / 100).toFixed(2)} across ${effectiveSnap.beats} beats${effectiveSnap.lvetMs ? `, AO->AC ${effectiveSnap.lvetMs} ms` : ''}.`;
  }, [opState, provenance, epochRejected, effectiveSnap, valvePct, isIntuitive]);

  const cardSurface = isDarkMode
    ? 'bg-slate-950/60 border-slate-800/80 text-slate-200'
    : 'bg-white border-slate-200 text-slate-800';
  const canvasFrame = isDarkMode
    ? 'rounded-xl border border-slate-800/80 overflow-hidden bg-[#05080f]'
    : 'rounded-xl border border-slate-200 overflow-hidden bg-[#f8fafc]';
  const subText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const faintText = isDarkMode ? 'text-slate-500' : 'text-slate-500';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Heart Valve Taps',
        empirical: 'Seismocardiogram (SCG) Valve Kinematics'
      }}
      subtitle={
        isIntuitive
          ? `Tiny chest vibrations from your heart valves · ${L.states[opState]}${isFrozen ? ' · Paused' : ''}`
          : `${effectiveSnap.fs > 0 ? `Z-Axis SCG · 0-${Math.round(effectiveSnap.nyquist)} Hz` : 'Z-Axis SCG'} · ${L.states[opState]}${isFrozen ? ' · Frozen' : ''}`
      }
      icon={<Activity className="w-4 h-4 text-orange-400" />}
      headerContent={
        <HeaderStatusReadout
          label={L.header}
          value={showValveValue ? `${valvePct}%` : '—'}
          accentColor={statusColor}
        />
      }
      audioOverride={{
        active: audioActive,
        onToggle: handleToggleLiveAudio,
        onStop: () => seismicAudio.stop(),
        onPreempt: () => seismicAudio.stop(),
        buttonLabel: audioActive ? (isIntuitive ? 'S1/S2 On' : 'Auscultation On') : 'Audio',
        profileLabel: isIntuitive ? 'Heart Valve Auscultation' : 'SCG S1/S2 Auscultation Synth',
        tuningSummary:
          effectiveSnap.bpm !== null
            ? `${effectiveSnap.bpm} bpm · ${effectiveSnap.lvetMs ?? 295} ms S1-S2`
            : 'Waiting for clean beats'
      }}
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Valves' : 'SCG'}
      coachingAccentColor={statusColor}
      haloAccentHex="#fb923c"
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
        {/* Layer 2: Tactile Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<ViewMode>
                ariaLabel="SCG view mode"
                options={[
                  { value: 'FOCUS', label: 'Focus' },
                  { value: 'LAB', label: 'Lab' }
                ]}
                value={viewMode}
                onChange={setViewMode}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<GainZoom>
                ariaLabel={isIntuitive ? 'Zoom' : 'SCG display gain'}
                options={[
                  { value: 1, label: isIntuitive ? '1x zoom' : '1x' },
                  { value: 2, label: isIntuitive ? '2x zoom' : '2x' },
                  { value: 4, label: isIntuitive ? '4x zoom' : '4x' }
                ]}
                value={gainZoom}
                onChange={setGainZoom}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<ScgDetectionMode>
                ariaLabel="SCG beat gating mode"
                options={[
                  { value: 'TEMPLATE', label: isIntuitive ? 'Motion Only' : 'Template' },
                  { value: 'ECG_GATED', label: 'ECG-Gated' }
                ]}
                value={scgMode}
                onChange={setScgMode}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={highlightValveBand}
                onClick={() => setHighlightValveBand(v => !v)}
                icon={<Sparkles className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Valve glow' : 'Valve Band'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                onClick={handleHearPreview}
                icon={<Volume2 className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Hear lub-dub' : 'Hear S1/S2'}
                accent="cyan"
                isDarkMode={isDarkMode}
                disabled={isMasterMuted}
                title={
                  isMasterMuted
                    ? 'Global master mute is active'
                    : isIntuitive
                      ? 'Play two soft lub-dubs at your measured heart rate'
                      : 'Audition two S1/S2 pairs using measured rate and AO->AC gap'
                }
              />
              <ActionToggleButton
                active={audioActive}
                onClick={handleToggleLiveAudio}
                icon={isMasterMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
                label={
                  isMasterMuted
                    ? 'Master Muted'
                    : audioActive
                      ? isIntuitive
                        ? 'Live sound on'
                        : 'Live S1/S2 On'
                      : isIntuitive
                        ? 'Live sound'
                        : 'Live S1/S2'
                }
                accent="amber"
                isDarkMode={isDarkMode}
                title="Opt-in real-time acoustic S1/S2 monitor synced to detected beats"
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={() => setIsFrozen(v => !v)}
                icon={isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Provenance, Operational Status & Central Breath Pacer Linkage Strip */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] min-w-0 ${cardSurface}`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] ${sourceBadge.cls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${sourceBadge.dot}`} aria-hidden="true" />
              <span className="break-words">{sourceBadge.label}</span>
              <span className="opacity-70 uppercase">({sourceBadge.tag})</span>
            </span>

            <span className={`font-mono text-[10px] ${subText}`}>
              {L.states[opState]}
            </span>

            {streakSec > 0 && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  isDarkMode ? 'text-emerald-300' : 'text-emerald-700'
                }`}
              >
                · {isIntuitive ? 'Still streak' : 'Clean streak'} {fmtDuration(streakSec)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm >= 3 && chestRespBpm <= 30 && (
              <span className={`font-mono text-[10px] tabular-nums ${subText}`}>
                {isIntuitive ? 'Breath' : 'Chest Resp'} {chestRespBpm.toFixed(1)}/min
              </span>
            )}
            {linkedPacer.running && (
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                  isDarkMode
                    ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
                    : 'border-cyan-300 bg-cyan-50 text-cyan-800'
                }`}
              >
                <Wind className="w-3 h-3 shrink-0" />
                <span>
                  {linkedPacer.phaseLabel} · {linkedPacer.rateText}
                </span>
              </span>
            )}
            {(onSetPacerRate || onOpenBreathPacer) && (
              <button
                type="button"
                onClick={handleToggleBreathGuide}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  linkedPacer.running
                    ? isDarkMode
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                      : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    : isDarkMode
                      ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-600'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:text-slate-950 hover:border-slate-400'
                }`}
                title="Uses the single unified app Breath Pacer (never spawns a duplicate pacer)"
              >
                {linkedPacer.running ? (
                  <>
                    <Square className="w-2.5 h-2.5 fill-current" />
                    <span>{onStopPacer ? 'Stop Pacer' : 'Breath Studio'}</span>
                  </>
                ) : (
                  <>
                    <Wind className="w-3 h-3" />
                    <span>{isIntuitive ? 'Calm breath guide (6/min)' : 'Guide 6.0/min Exhale'}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Transient Notice Banner (Master Mute, Baseline Saved, etc.) */}
        {notice && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-baseline justify-between gap-2 ${
              notice.tone === 'emerald'
                ? isDarkMode
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : notice.tone === 'cyan'
                  ? isDarkMode
                    ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                    : 'border-cyan-300 bg-cyan-50 text-cyan-900'
                  : isDarkMode
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="min-w-0 break-words">
              <span className="font-semibold mr-1.5">{notice.title}:</span>
              <span>{notice.detail}</span>
            </div>
          </div>
        )}

        {/* SQI Gate / Motion Artifact / Low-Rate / Warmup Explicit Notice Banner */}
        {(opState === 'WARMUP' ||
          (isConnected &&
            !isSimulating &&
            (opState === 'SQI_GATED' || opState === 'MOTION_ARTIFACT' || opState === 'LOW_RATE'))) && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs flex flex-col gap-1.5 ${
              opState === 'WARMUP'
                ? isDarkMode
                  ? 'border-sky-500/35 bg-sky-500/10 text-sky-200'
                  : 'border-sky-300 bg-sky-50 text-sky-900'
                : opState === 'MOTION_ARTIFACT'
                  ? isDarkMode
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    : 'border-rose-300 bg-rose-50 text-rose-900'
                  : isDarkMode
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="font-semibold">{L.states[opState]}</span>
              <span className="opacity-85 break-words">
                {opState === 'SQI_GATED'
                  ? isIntuitive
                    ? `Noisy signal (${provenance.artifactPct}% interference). Valve timing and personal records are paused until the signal cleans up.`
                    : `Artifact rate ${provenance.artifactPct}%${epochRejected ? ' (epoch rejected)' : ''}. Valve fiducials, streaks, and hardware record updates are paused.`
                  : opState === 'MOTION_ARTIFACT'
                    ? isIntuitive
                      ? `Chest movement is high (${effectiveSnap.motionRmsMg.toFixed(0)} mG). Sit back and exhale gently to reveal valve taps.`
                      : `Motion RMS ${effectiveSnap.motionRmsMg.toFixed(0)} mG (stillness ${effectiveSnap.stillness}% < ${SEISMIC_STILLNESS_GATE}%). Fiducials suppressed.`
                    : opState === 'LOW_RATE'
                      ? `Measured ACC rate ${Math.round(effectiveSnap.fs)} Hz (Nyquist ${Math.round(effectiveSnap.nyquist)} Hz) < 100 Hz minimum for 15-45 Hz valve band.`
                      : isIntuitive
                        ? `Collecting ${SEISMIC_MIN_WARMUP_BEATS} clean heartbeats (${effectiveSnap.beats}/${SEISMIC_MIN_WARMUP_BEATS}) before locking valve timings.`
                        : `Collecting >= ${SEISMIC_MIN_WARMUP_BEATS} aligned cardiac cycles (${effectiveSnap.beats}/${SEISMIC_MIN_WARMUP_BEATS}) and initial STFT frames.`}
              </span>
            </div>
            {opState === 'WARMUP' && (
              <div
                className={`w-full h-1.5 rounded-full overflow-hidden ${
                  isDarkMode ? 'bg-slate-800' : 'bg-sky-200/80'
                }`}
              >
                <div
                  className="h-full bg-sky-400 transition-all duration-300"
                  style={{ width: `${Math.round(evaluation.warmupProgress * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* HERO VISUAL 1: Live 60 fps Dorso-Ventral SCG Waveform & Valve-Band Envelope */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-1.5 min-w-0">
            <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
              {L.liveTitle}
            </span>
            <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono ${faintText}`}>
              <span>{SEISMIC_LIVE_WINDOW_SEC.toFixed(1)}s window · {gainZoom}x</span>
              {highlightValveBand && effectiveSnap.bandSupported && (
                <span className={isDarkMode ? 'text-amber-300/90' : 'text-amber-700'}>
                  {isIntuitive ? 'Glow = 15-45 Hz valve burst' : 'Ribbon: 15-45 Hz envelope'}
                </span>
              )}
              {scgMode === 'ECG_GATED' && (
                <span className={isDarkMode ? 'text-sky-300/90' : 'text-sky-700'}>
                  Dashed: ECG R-peaks
                </span>
              )}
            </div>
          </div>
          <div
            className={`w-full h-44 sm:h-48 ${canvasFrame}`}
            onMouseMove={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              liveHoverXRef.current = e.clientX - rect.left;
            }}
            onMouseLeave={() => {
              liveHoverXRef.current = null;
            }}
          >
            <CanvasStage
              mode={isFrozen ? 'ondemand' : 'continuous'}
              maxFps={60}
              redrawKey={`${effectiveSnap.version}-${gainZoom}-${highlightValveBand}-${scgMode}-${isFrozen}-${isDarkMode}-${lens}`}
              onDraw={drawLiveTrace}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Live scrolling waveform of your chest heart-valve vibrations'
                  : 'Live 60 fps dorso-ventral Z-axis seismocardiogram waveform with 15-45 Hz valve envelope'
              }
            />
          </div>
        </div>

        {/* SECONDARY ORTHOGONAL VISUALS (Zero Duplication): STFT Spectrogram + Live PSD & Beat-Averaged Ensemble */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 min-w-0">
          {/* VISUAL 2: Z-Axis STFT Spectrogram + 60 fps SpectrumFluid PSD Margin */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1.5 min-w-0">
              <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
                {L.specTitle}
              </span>
              <span className={`text-[10px] font-mono ${isDarkMode ? 'text-amber-300/85' : 'text-amber-700'}`}>
                {effectiveSnap.bandSupported
                  ? `${SEISMIC_VALVE_LO_HZ}-${Math.min(SEISMIC_VALVE_HI_HZ, Math.floor(effectiveSnap.nyquist))} Hz band`
                  : effectiveSnap.fs > 0
                    ? `${Math.round(effectiveSnap.fs)} Hz ACC`
                    : '0-100 Hz'}
              </span>
            </div>
            <div className={`w-full h-44 ${canvasFrame}`}>
              <CanvasStage
                mode={isFrozen ? 'ondemand' : 'continuous'}
                maxFps={60}
                redrawKey={`${effectiveSnap.version}-${gainZoom}-${highlightValveBand}-${isFrozen}-${isDarkMode}-${lens}`}
                onDraw={drawSpectrogram}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Heat map of heart vibration frequencies with valve band highlighted'
                    : 'Z-axis seismocardiogram STFT spectrogram with live frequency power slice'
                }
              />
            </div>
          </div>

          {/* VISUAL 3: 60 fps Superfluid Beat-Averaged SCG Ensemble */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1.5 min-w-0">
              <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
                {L.ensTitle}
              </span>
              <span className={`text-[10px] font-mono ${faintText}`}>
                {effectiveSnap.detectionMode === 'ECG_GATED' && effectiveSnap.ecgGatedReady
                  ? 'ECG R-locked -> AO'
                  : 'Self-gated AO'}
              </span>
            </div>
            <div
              className={`w-full h-44 ${canvasFrame}`}
              onMouseMove={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                ensHoverXRef.current = e.clientX - rect.left;
              }}
              onMouseLeave={() => {
                ensHoverXRef.current = null;
              }}
            >
              <CanvasStage
                mode={isFrozen ? 'ondemand' : 'continuous'}
                maxFps={60}
                redrawKey={`${effectiveSnap.version}-${isDarkMode}-${lens}-${opState}`}
                onDraw={drawEnsemble}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Average heartbeat vibration shape with valve closure and opening moments marked'
                    : 'Beat-averaged zero-phase seismocardiogram ensemble with MC, AO and AC markers'
                }
              />
            </div>
          </div>
        </div>

        {/* Layer 4: Precision Metric Readout Grid with Explicit Provenance */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
          <MetricReadout
            label={L.valve}
            value={showValveValue ? `${valvePct}` : '—'}
            unit={showValveValue ? '%' : undefined}
            sublabel={L.valveSub}
            tooltip={L.valveTip}
            provenance={accProv}
            accentColor={isDarkMode ? '#fb923c' : '#ea580c'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.still}
            value={showStillValue ? effectiveSnap.stillness : '—'}
            unit={showStillValue ? '%' : undefined}
            sublabel={
              !showStillValue
                ? L.stillSub
                : isIntuitive
                  ? L.stillSub
                  : `${L.stillSub}: ${effectiveSnap.motionRmsMg.toFixed(0)}`
            }
            tooltip={L.stillTip}
            provenance={accProv}
            accentColor={
              !showStillValue
                ? undefined
                : effectiveSnap.stillness < SEISMIC_STILLNESS_GATE
                  ? isDarkMode
                    ? '#f87171'
                    : '#dc2626'
                  : isDarkMode
                    ? '#34d399'
                    : '#059669'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.cons}
            value={
              showConsValue
                ? isIntuitive
                  ? `${effectiveSnap.consistency}%`
                  : (effectiveSnap.consistency / 100).toFixed(2)
                : '—'
            }
            sublabel={
              showConsValue
                ? isIntuitive
                  ? `${L.consSub} · quality ${evaluation.quality}`
                  : `${L.consSub} · Q ${evaluation.quality}`
                : L.consSub
            }
            tooltip={L.consTip}
            provenance={accProv}
            accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.ivct}
            value={fiducialsValid && effectiveSnap.ivctMs !== null ? effectiveSnap.ivctMs : '—'}
            unit={fiducialsValid && effectiveSnap.ivctMs !== null ? 'ms' : undefined}
            sublabel={L.ivctSub}
            tooltip={L.ivctTip}
            provenance={fidProv}
            accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.lvet}
            value={fiducialsValid && effectiveSnap.lvetMs !== null ? effectiveSnap.lvetMs : '—'}
            unit={fiducialsValid && effectiveSnap.lvetMs !== null ? 'ms' : undefined}
            sublabel={L.lvetSub}
            tooltip={L.lvetTip}
            provenance={fidProv}
            accentColor={isDarkMode ? '#f472b6' : '#db2777'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.bpm}
            value={effectiveSnap.bpm !== null && opState !== 'STALE' ? effectiveSnap.bpm : '—'}
            unit={
              effectiveSnap.bpm !== null && opState !== 'STALE'
                ? isIntuitive
                  ? 'beats/min'
                  : 'bpm'
                : undefined
            }
            sublabel={L.bpmSub}
            tooltip={L.bpmTip}
            provenance={accProv}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* PEP / LVET Systolic Contractility & Provenance Strip (Tri-Lens Parity) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-mono tabular-nums min-w-0 ${cardSurface}`}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <span className={`text-[10px] uppercase ${faintText}`}>
              {isIntuitive
                ? effectiveSnap.detectionMode === 'ECG_GATED'
                  ? 'Spark-to-Push Timing (ECG-Gated)'
                  : 'Estimated Spark-to-Push Timing (Motion Only)'
                : effectiveSnap.detectionMode === 'ECG_GATED'
                  ? 'ECG-Gated SCG (R-Peak -> AO)'
                  : 'Template SCG (+34 ms Modeled EMD)'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${
                pepProv === 'MEASURED'
                  ? isDarkMode
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-emerald-100 text-emerald-800'
                  : isDarkMode
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'bg-cyan-100 text-cyan-800'
              }`}
            >
              {pepProv === 'MEASURED' ? 'Measured' : 'Model'}
            </span>
            <span className={subText}>
              {effectiveSnap.detectionMode === 'ECG_GATED' && !ecgBuffer?.current?.length ? (
                isIntuitive
                  ? 'Waiting for live electrical heart trace'
                  : 'Awaiting raw ECG stream for R-peak gating'
              ) : effectiveSnap.detectionMode === 'ECG_GATED' && !effectiveSnap.ecgGatedReady ? (
                isIntuitive
                  ? 'Aligning electrical heartbeats with chest taps...'
                  : 'Acquiring ECG R-peaks for R->AO gating...'
              ) : (
                <>
                  {effectiveSnap.detectionMode === 'ECG_GATED'
                    ? isIntuitive
                      ? 'Spark->Push'
                      : 'R->AO'
                    : isIntuitive
                      ? 'Est. Spark->Push'
                      : 'Est. PEP'}{' '}
                  {fiducialsValid && effectiveSnap.pepMs !== null
                    ? `${Math.round(effectiveSnap.pepMs)} ms`
                    : '—'}{' '}
                  · {isIntuitive ? 'Push->Dub' : 'LVET'}{' '}
                  {fiducialsValid && effectiveSnap.lvetMs !== null
                    ? `${Math.round(effectiveSnap.lvetMs)} ms`
                    : '—'}
                </>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className={`text-[10px] uppercase ${faintText}`}>
              {isIntuitive ? 'Squeeze Efficiency' : 'PEP/LVET Ratio'}
            </span>
            <span
              className={`font-semibold ${
                !fiducialsValid || effectiveSnap.pepLvetRatio === null
                  ? faintText
                  : effectiveSnap.pepLvetRatio <= 0.42
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
              }`}
            >
              {fiducialsValid && effectiveSnap.pepLvetRatio !== null
                ? effectiveSnap.pepLvetRatio.toFixed(2)
                : '—'}
            </span>
            <span className={`text-[10px] ${faintText}`}>
              {isIntuitive ? '(typical 0.28-0.40)' : '(norm 0.28-0.40)'}
            </span>
          </div>
        </div>

        {/* LAB VIEW DECK: Rolling SCG Trend + Hardware-Only Resting Baseline & CSV Export */}
        {viewMode === 'LAB' && (
          <div className="flex flex-col gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 min-w-0">
                <span className={`text-[10px] font-mono uppercase tracking-wider ${subText}`}>
                  {isIntuitive
                    ? 'Clarity & Stillness Over Recent Minutes'
                    : 'Rolling Valve-Band Clarity & Stillness Trend'}
                </span>
                <div className={`flex flex-wrap items-center gap-3 text-[10px] font-mono ${faintText}`}>
                  <span className={isDarkMode ? 'text-orange-400' : 'text-orange-600'}>
                    Orange: {isIntuitive ? 'Valve clarity' : 'VBR %'}
                  </span>
                  <span className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>
                    Green: Stillness %
                  </span>
                </div>
              </div>
              <div className={`w-full h-32 ${canvasFrame}`}>
                <CanvasStage
                  mode="ondemand"
                  redrawKey={`${historyVersion}-${isDarkMode}`}
                  onDraw={drawLabTrend}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Rolling seismocardiogram valve clarity and stillness history"
                />
              </div>
            </div>

            <div className={`rounded-lg border p-3 flex flex-col gap-2.5 text-xs min-w-0 ${cardSurface}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-semibold">
                    {isIntuitive ? 'Resting Baseline & Hardware Records' : 'SCG Resting Baseline & Hardware PRs'}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                      provenance.canPersistRecords
                        ? isDarkMode
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                        : isDarkMode
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {provenance.canPersistRecords ? 'Polar H10 Storage Active' : 'Demo / Unverified — Storage Locked'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <ActionToggleButton
                    onClick={handleCaptureBaseline}
                    icon={<Bookmark className="w-3.5 h-3.5" />}
                    label={isIntuitive ? 'Save Baseline' : 'Capture Baseline'}
                    accent="emerald"
                    isDarkMode={isDarkMode}
                    disabled={!fiducialsValid}
                  />
                  <ActionToggleButton
                    onClick={handleExportCsv}
                    icon={<Download className="w-3.5 h-3.5" />}
                    label="Export CSV"
                    accent="cyan"
                    isDarkMode={isDarkMode}
                  />
                  {(records.bestValvePct > 0 || records.baseline || sessionBaseline) && (
                    <ActionToggleButton
                      onClick={handleClearRecords}
                      icon={<RotateCcw className="w-3.5 h-3.5" />}
                      label="Reset"
                      accent="rose"
                      isDarkMode={isDarkMode}
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                  <div className={`text-[10px] ${faintText}`}>Best H10 Clarity</div>
                  <div className="font-semibold mt-0.5">
                    {records.bestValvePct > 0 ? `${records.bestValvePct}%` : '—'}
                  </div>
                </div>
                <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                  <div className={`text-[10px] ${faintText}`}>Best H10 Match</div>
                  <div className="font-semibold mt-0.5">
                    {records.bestConsistency > 0 ? `${records.bestConsistency}%` : '—'}
                  </div>
                </div>
                <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                  <div className={`text-[10px] ${faintText}`}>Longest Still Streak</div>
                  <div className="font-semibold mt-0.5">
                    {records.longestStillStreakSec > 0 ? fmtDuration(records.longestStillStreakSec) : '—'}
                  </div>
                </div>
                <div className={`rounded border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'}`}>
                  <div className={`text-[10px] ${faintText}`}>
                    {records.baseline ? 'H10 Baseline LVET' : sessionBaseline ? 'Session Baseline LVET' : 'Baseline LVET'}
                  </div>
                  <div className="font-semibold mt-0.5">
                    {activeBaseline?.lvetMs !== null && activeBaseline?.lvetMs !== undefined
                      ? `${activeBaseline.lvetMs} ms`
                      : '—'}
                    {activeBaseline?.lvetMs && fiducialsValid && effectiveSnap.lvetMs !== null && (
                      <span className={`ml-1.5 text-[10px] ${subText}`}>
                        ({effectiveSnap.lvetMs - activeBaseline.lvetMs >= 0 ? '+' : ''}
                        {effectiveSnap.lvetMs - activeBaseline.lvetMs})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Complete Tri-Lens Scientific Panel */}
        <DualLensPanel
          laymanTitle="Listening to Your Heart's Tiny Valve Taps"
          laymanBody="Every time your heart valves snap shut and push blood into your body, they send a tiny vibration through your chest wall. When you sit still and breathe slowly, the motion sensor inside your chest strap can feel both taps of each heartbeat: the first valve closure (lub) and the second closure (dub), plus the short beat-by-beat pause in between."
          laymanTakeaway="Keep the chest strap snug, rest your back, and exhale slowly. Watch the orange wave settle into clean repeating pairs and the stillness meter stay well above 35%."
          classicalTitle="Chest-Wall Seismocardiography (SCG)"
          classicalBody="Continuous 5-45 Hz dorso-ventral (Z-axis) accelerometry paired with 75%-overlapping zero-padded Hann STFT (0-fs/2) and zero-phase Butterworth ensemble averaging. Valve-Band Ratio compares 15-45 Hz valvular energy against the 1-8 Hz respiratory/ballistic floor (requires ACC fs >= 100 Hz). Supports self-gated AO alignment (+34 ms modeled EMD) and raw ECG R-peak-locked gating (measured R->AO PEP), with HR-adaptive Weissler AC bounds and automatic stillness/SQI gating. Consumer accelerometer SCG is experimental and non-diagnostic."
          classicalFormula="S(t,f) = |FFT((z[n] - mu) * w_Hann[n])|^2  |  VBR = P(15-45 Hz) / (P(15-45) + P(1-8))  |  LVET_Weissler ~ 413 - 1.7 * HR"
          frontierTitle="Acoustic-Mechanical Cardiac Signature"
          frontierBody="Each cardiac contraction strikes the precordium like a resonant shell: mitral closure, aortic opening, and aortic closure launch crisp 15-45 Hz compression waves through bone and soft tissue while coupling mechanical ejection timing to the aortic pressure pulse."
          frontierCitation="Inan et al. (2015) IEEE JBHI - Ballistocardiography & Seismocardiography; Taebi et al. (2019) Vibration - SCG Review; Weissler et al. (1968) Circulation - Systolic Time Intervals"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
