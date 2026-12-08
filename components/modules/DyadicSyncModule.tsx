import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Users,
  Bluetooth,
  Headphones,
  Unplug,
  Wind,
  Save,
  RotateCcw,
  RefreshCw,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  Square,
  AlertTriangle
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout,
  MetricProvenance,
  ScienceLens
} from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';
import { EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import {
  WaveformFluid,
  detectSampleShift,
  glide,
  sampleMonotoneCubic,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import {
  computeDyadicSync,
  parseBleHeartRatePacket,
  rmssdOf,
  DyadicMetrics,
  DyadicState,
  EMPTY_DYADIC_METRICS,
  SimPartnerRegime,
  DYADIC_FS_HZ
} from '../../services/dyadicSync';
import {
  accumulateDyadicTick,
  canPersistDyadicData,
  computeRrArtifactRate,
  computeSimulatedPartnerRr,
  computeUpdatedDyadicRecords,
  createFreshDyadicSession,
  DYADIC_ARTIFACT_LIMIT,
  DYADIC_MIN_OVERLAP_SEC,
  DYADIC_STALE_MS,
  DyadicBleStatus,
  DyadicDisplayTrace,
  DyadicPartnerSource,
  DyadicPersonalRecords,
  DyadicSessionStats,
  EMPTY_DYADIC_RECORDS,
  evaluateDyadicReadiness,
  isRealHardwareDyad,
  prepareDyadicWaveDisplay
} from '../../services/dyadic_syncDsp';
import { dyadicSyncAudio } from '../../services/dyadic_syncAudio';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { breathSessionBridge, DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { loadContextTags, saveContextTags } from '../../services/chronobiologyStore';
import type { BreathPhase, DyadicContextTag } from '../../types';
import { useHysteresisLabel, useMasterMute, useSettledNumber } from '../../hooks/useSettled';

interface DyadicSyncModuleProps {
  id: string;
  index: number;
  subjectABpm: number;
  /** Subject A beat-to-beat RR intervals (ms), one value per beat */
  subjectARr: number[];
  /** Wall-clock time (ms) Subject A's latest beat arrived */
  lastBeatTimeA: number;
  /** Subject A's own HRV metrics, used when a real dual-BLE session is saved to Coherence Memory */
  rmssd?: number;
  coherenceScore?: number;
  syntropyIndex?: number;
  /** Personal resonance cadence (breaths/min) forwarded when triggering the unified central Breath Pacer */
  breathCadenceBpm?: number;
  isSimulating?: boolean;
  /** Optional hardware connection & SQI props from App.tsx */
  isConnected?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  /** Optional unified central Breath Pacer state & controls (never spawns a duplicate internal pacer) */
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

interface HistoryPoint {
  t: number;
  plv: number;
  coh: number;
}

interface DyadicAudioPrefs {
  stereoBed: boolean;
  stereoHeartChimes: boolean;
  syncAlerts: boolean;
  pacerChime: boolean;
}

interface CueNotice {
  label: string;
  detail: string;
  tone: 'emerald' | 'amber' | 'violet';
}

interface LinkedPacerSnapshot {
  orbScale: number;
  volume: number;
  exhale: boolean;
  label: string;
  rateBpm: number;
  metaText: string;
}

const PARTNER_BUFFER = 160;
const HISTORY_TICK_MS = 2000;
const HISTORY_POINTS = 60; // 2 minutes
const TRACE_WINDOW_SEC = 28;
const TRACE_COLS = 113; // 0.25 s screen-space columns over 28 s (always full width within 31.5 s buffer)
const TRACE_CONVEYOR_LAG_SEC = 0.75;
const INHALE_FRAC = 0.42;
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];
const DYADIC_RECORDS_KEY = 'heart.dyadic.records.v1';

const DEFAULT_AUDIO_PREFS: DyadicAudioPrefs = {
  stereoBed: false,
  stereoHeartChimes: false,
  syncAlerts: false,
  pacerChime: false
};

const REGIME_OPTIONS_BY_LENS: Record<'INTUITIVE' | 'CLASSICAL', { value: SimPartnerRegime; label: string }[]> = {
  INTUITIVE: [
    { value: 'COUPLED_MIRROR', label: 'In step' },
    { value: 'LEAD_LAG', label: 'Follows you' },
    { value: 'INDEPENDENT', label: 'On their own' },
    { value: 'ANTI_PHASE', label: 'Opposite' }
  ],
  CLASSICAL: [
    { value: 'COUPLED_MIRROR', label: 'Phase Mirror' },
    { value: 'LEAD_LAG', label: 'A -> B Follow' },
    { value: 'INDEPENDENT', label: 'Independent' },
    { value: 'ANTI_PHASE', label: 'Anti-Phase' }
  ]
};

const CONTEXT_OPTIONS_BY_LENS: Record<'INTUITIVE' | 'CLASSICAL', { value: DyadicContextTag; label: string }[]> = {
  INTUITIVE: [
    { value: 'CO_BREATHING', label: 'Breathing together' },
    { value: 'CONVERSATION', label: 'Talking' },
    { value: 'NOVEL_TASK', label: 'Shared focus' },
    { value: 'HIGH_SOCIAL_LOAD', label: 'High tension' }
  ],
  CLASSICAL: [
    { value: 'CO_BREATHING', label: 'Co-Breathing' },
    { value: 'CONVERSATION', label: 'Conversation' },
    { value: 'NOVEL_TASK', label: 'Novel Task' },
    { value: 'HIGH_SOCIAL_LOAD', label: 'High Social Load' }
  ]
};

const CONTEXT_DESC_BY_LENS: Record<'INTUITIVE' | 'CLASSICAL', Record<DyadicContextTag, string>> = {
  INTUITIVE: {
    CO_BREATHING: 'Slow shared breathing — moving in step reflects calm, relaxed connection.',
    CONVERSATION: 'Back-and-forth talking — opposite waves are normal as you take turns speaking and listening.',
    NOVEL_TASK: 'Working on something together — moderate linking tracks shared attention.',
    HIGH_SOCIAL_LOAD: 'Tense or intense moment — matching heart rates can come from shared stress, not just calm.'
  },
  CLASSICAL: {
    CO_BREATHING: 'Paced respiratory co-regulation — high PLV reflects shared vagal RSA entrainment.',
    CONVERSATION: 'Turn-taking dialogue — anti-phase shifts often reflect alternating speech and listening breath cycles.',
    NOVEL_TASK: 'Joint problem-solving — moderate coupling tracks shared attentional orienting.',
    HIGH_SOCIAL_LOAD: 'High social load / tension — elevated synchrony can reflect mutual sympathetic co-arousal rather than calm rapport.'
  }
};

const PLV_TIERS = [
  { min: 0, label: 'LOW' as const },
  { min: 0.55, label: 'MID' as const },
  { min: 0.72, label: 'HIGH' as const }
];

const STATE_TEXT: Record<DyadicState, Record<'INTUITIVE' | 'CLASSICAL', string>> = {
  CALIBRATING: { INTUITIVE: 'Listening...', CLASSICAL: 'Calibrating' },
  DEEP_SYNC: { INTUITIVE: 'Hearts in step', CLASSICAL: 'Deep Sync' },
  ENTRAINING: { INTUITIVE: 'Finding each other', CLASSICAL: 'Entraining' },
  PARTIAL: { INTUITIVE: 'Loosely linked', CLASSICAL: 'Partial Coupling' },
  INDEPENDENT: { INTUITIVE: 'Own rhythms', CLASSICAL: 'Independent' },
  ANTI_PHASE: { INTUITIVE: 'Mirror opposite', CLASSICAL: 'Anti-Phase Lock' }
};

const LABELS: Record<'INTUITIVE' | 'CLASSICAL', { coh: string; plv: string; lag: string; hr: string }> = {
  INTUITIVE: { coh: 'Heart Sync', plv: 'In Step', lag: "Who's Leading", hr: 'Heart Rates' },
  CLASSICAL: { coh: 'Cross Coherence', plv: 'Phase-Lock (PLV)', lag: 'Lead / Lag', hr: 'Dyad Heart Rates' }
};

const fmtMmSs = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const loadDyadicRecords = (): DyadicPersonalRecords => {
  try {
    const raw = window.localStorage.getItem(DYADIC_RECORDS_KEY);
    if (!raw) return { ...EMPTY_DYADIC_RECORDS };
    const r = JSON.parse(raw);
    return {
      bestDeepStreakSec: Number.isFinite(r?.bestDeepStreakSec) ? r.bestDeepStreakSec : 0,
      bestMeanPlv: Number.isFinite(r?.bestMeanPlv) ? r.bestMeanPlv : 0,
      totalDeepSyncSec: Number.isFinite(r?.totalDeepSyncSec) ? r.totalDeepSyncSec : 0,
      sessionsLogged: Number.isFinite(r?.sessionsLogged) ? r.sessionsLogged : 0
    };
  } catch {
    return { ...EMPTY_DYADIC_RECORDS };
  }
};

const saveDyadicRecords = (r: DyadicPersonalRecords): void => {
  try {
    window.localStorage.setItem(DYADIC_RECORDS_KEY, JSON.stringify(r));
  } catch {
    // Storage unavailable
  }
};

/** Holds a discrete value until it has been stable for `dwellMs` (prevents label flicker). */
function useDwellValue<T>(value: T, dwellMs: number): T {
  const [shown, setShown] = useState<T>(value);
  useEffect(() => {
    if (value === shown) return;
    const t = window.setTimeout(() => setShown(value), dwellMs);
    return () => window.clearTimeout(t);
  }, [value, shown, dwellMs]);
  return shown;
}

export const DyadicSyncModule: React.FC<DyadicSyncModuleProps> = ({
  subjectABpm,
  subjectARr,
  lastBeatTimeA,
  rmssd,
  coherenceScore,
  syntropyIndex,
  breathCadenceBpm = 6,
  isSimulating = false,
  isConnected,
  epochRejected = false,
  artifactRate = 0,
  pacerState,
  breathConfig,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;
  const isActive = props.isPowered && !isHidden;

  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';

  // ---- Partner source, BLE & buffers ---------------------------------------------------
  const [partnerSource, setPartnerSource] = useState<DyadicPartnerSource>('SIM_COUPLED');
  const [simRegime, setSimRegime] = useState<SimPartnerRegime>('COUPLED_MIRROR');
  const [couplingStrength, setCouplingStrength] = useState<number>(78);
  const [partnerBpm, setPartnerBpm] = useState<number>(0);
  const [partnerRr, setPartnerRr] = useState<number[]>([]);
  const partnerLastBeatAtRef = useRef<number>(0);

  const [bleStatus, setBleStatus] = useState<DyadicBleStatus>('IDLE');
  const [bleAttempt, setBleAttempt] = useState<number>(0);
  const [partnerDeviceName, setPartnerDeviceName] = useState<string>('');
  const [bleError, setBleError] = useState<string | null>(null);
  const [dyadicContext, setDyadicContext] = useState<DyadicContextTag>(() => loadContextTags().dyadicContext);

  // ---- Opt-in Audio & Master Mute Hygiene (ALL OFF by default on mount) ----------------
  const [masterMuted] = useMasterMute();
  const [audioPrefs, setAudioPrefs] = useState<DyadicAudioPrefs>(DEFAULT_AUDIO_PREFS);
  const [showAudioDrawer, setShowAudioDrawer] = useState<boolean>(false);
  const [cueNotice, setCueNotice] = useState<CueNotice | null>(null);
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const cueNoticeTimerRef = useRef<number>(0);
  const exhaleChimeTimerRef = useRef<number>(0);

  // ---- Real-hardware-only Personal Records ---------------------------------------------
  const [records, setRecords] = useState<DyadicPersonalRecords>(() => loadDyadicRecords());
  const recordsRef = useRef<DyadicPersonalRecords>(records);
  recordsRef.current = records;

  // ---- Freshness clock (1 Hz tick when active) -----------------------------------------
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());

  // ---- Stable refs for callbacks & 60 fps canvas loops ---------------------------------
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const masterMutedRef = useRef<boolean>(masterMuted);
  masterMutedRef.current = masterMuted;
  const audioPrefsRef = useRef<DyadicAudioPrefs>(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const subjectARrRef = useRef<number[]>(subjectARr);
  subjectARrRef.current = subjectARr;
  const lastBeatTimeARef = useRef<number>(lastBeatTimeA);
  lastBeatTimeARef.current = lastBeatTimeA;
  const couplingRef = useRef<number>(couplingStrength);
  couplingRef.current = couplingStrength;
  const partnerBpmRef = useRef<number>(partnerBpm);
  partnerBpmRef.current = partnerBpm;
  const lensRef = useRef<'INTUITIVE' | 'CLASSICAL'>(lens);
  lensRef.current = lens;
  const cadenceRef = useRef<number>(Math.max(3.5, Math.min(10, breathCadenceBpm || 6)));
  cadenceRef.current = Math.max(3.5, Math.min(10, breathCadenceBpm || 6));

  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const breathConfigRef = useRef(breathConfig);
  breathConfigRef.current = breathConfig;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;

  const bleDeviceRef = useRef<any>(null);
  const bleCharRef = useRef<any>(null);
  const bleNotifyHandlerRef = useRef<((ev: any) => void) | null>(null);
  const bleDisconnectHandlerRef = useRef<(() => void) | null>(null);
  const reconnectTimerRef = useRef<number>(0);
  const userDisconnectRef = useRef<boolean>(false);
  const bleTokenRef = useRef<number>(0);
  const bleInFlightRef = useRef<boolean>(false);
  const hasNativeRrBRef = useRef<boolean>(false);
  const simPhaseRef = useRef<number>(0);
  const lastLockSpokenRef = useRef<number>(0);

  // ---- 60 fps Superfluid Canvas Refs & Caches (cached outside draw loop) ---------------
  const fluidARef = useRef(new WaveformFluid({ columns: TRACE_COLS, windowSec: TRACE_WINDOW_SEC, omega: 8.5 }));
  const fluidBRef = useRef(new WaveformFluid({ columns: TRACE_COLS, windowSec: TRACE_WINDOW_SEC, omega: 8.5 }));
  const prevRawARef = useRef<number[]>([]);
  const traceAnchorMsRef = useRef<number>(0);
  const traceEdgeMsRef = useRef<number>(0);
  const tracePacketSeqRef = useRef<number>(0);
  const waveScaleRef = useRef<number>(0);
  const displayTraceRef = useRef<DyadicDisplayTrace>({
    smoothedA: new Float64Array(0),
    smoothedB: new Float64Array(0),
    maxAbs: 0.5,
    meanAlignment: 0
  });
  const xsBufRef = useRef(new Float32Array(TRACE_COLS));
  const ysABufRef = useRef(new Float32Array(TRACE_COLS));
  const ysBBufRef = useRef(new Float32Array(TRACE_COLS));
  const histXsBufRef = useRef(new Float32Array(HISTORY_POINTS));
  const histPlvBufRef = useRef(new Float32Array(HISTORY_POINTS));
  const histCohBufRef = useRef(new Float32Array(HISTORY_POINTS));
  const waveHoverRef = useRef<{ relX: number; zone: 'WAVE' | 'HIST' } | null>(null);
  const dialDrawStateRef = useRef({ needleX: 0, needleY: 0, aura: 0 });

  // ---- Session & history refs ----------------------------------------------------------
  const historyRef = useRef<HistoryPoint[]>([]);
  const sessionRef = useRef<DyadicSessionStats>(createFreshDyadicSession());
  const [sessionView, setSessionView] = useState({
    readySec: 0,
    deepSec: 0,
    samples: 0,
    meanPlv: 0,
    bestDeepStreakSec: 0
  });
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const flashCueNotice = useCallback((label: string, detail: string, tone: CueNotice['tone'] = 'emerald') => {
    setCueNotice({ label, detail, tone });
    if (cueNoticeTimerRef.current) window.clearTimeout(cueNoticeTimerRef.current);
    cueNoticeTimerRef.current = window.setTimeout(() => setCueNotice(null), 5000);
  }, []);

  // Subscribe to sensoryCueEngine config (masterVolume & visualPulseEnabled sync)
  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);

  // Keep native stereoBed toggle strictly synced with dyadicSyncAudio / AudioArbiter preemption & mute
  useEffect(() => {
    return dyadicSyncAudio.subscribe(active => {
      setAudioPrefs(prev => {
        if (prev.stereoBed === active) return prev;
        const next = { ...prev, stereoBed: active };
        audioPrefsRef.current = next;
        return next;
      });
    });
  }, []);

  // Stop all audio, clear opt-in layers & timers immediately on Master Mute (zero UI desync or surprise sound on unmute)
  useEffect(() => {
    if (!masterMuted) return;
    dyadicSyncAudio.stop();
    sensoryCueEngine.cancelSpeech();
    if (exhaleChimeTimerRef.current) {
      window.clearTimeout(exhaleChimeTimerRef.current);
      exhaleChimeTimerRef.current = 0;
    }
    setAudioPrefs(DEFAULT_AUDIO_PREFS);
    audioPrefsRef.current = DEFAULT_AUDIO_PREFS;
  }, [masterMuted]);

  // Pause audio & speech immediately when hidden or powered off, and clean up on unmount
  useEffect(() => {
    if (!isActive) {
      dyadicSyncAudio.stop();
      sensoryCueEngine.cancelSpeech();
      if (exhaleChimeTimerRef.current) {
        window.clearTimeout(exhaleChimeTimerRef.current);
        exhaleChimeTimerRef.current = 0;
      }
    }
    return () => {
      dyadicSyncAudio.stop();
      if (exhaleChimeTimerRef.current) {
        window.clearTimeout(exhaleChimeTimerRef.current);
        exhaleChimeTimerRef.current = 0;
      }
      if (cueNoticeTimerRef.current) {
        window.clearTimeout(cueNoticeTimerRef.current);
        cueNoticeTimerRef.current = 0;
      }
    };
  }, [isActive]);

  // 1 Hz freshness clock while visible and powered
  useEffect(() => {
    if (!isActive) return;
    setClockNowMs(Date.now());
    const id = window.setInterval(() => setClockNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isActive]);

  const updateAudioPrefs = useCallback(
    (patch: Partial<DyadicAudioPrefs>) => {
      const enablingAny = Object.values(patch).some(v => v === true);
      if (enablingAny && masterMutedRef.current) {
        flashCueNotice(
          'Master audio muted',
          'Unmute global app audio in the top bar to enable dyadic sound cues.',
          'amber'
        );
        return;
      }
      if (patch.stereoBed === true) {
        const started = dyadicSyncAudio.start();
        if (!started) {
          flashCueNotice(
            'Master audio muted',
            'Unmute global app audio to start the Stereo Twin-Heart Hum.',
            'amber'
          );
          return;
        }
      } else if (patch.stereoBed === false) {
        dyadicSyncAudio.stop();
      }
      setAudioPrefs(prev => {
        const next = { ...prev, ...patch };
        audioPrefsRef.current = next;
        return next;
      });
    },
    [flashCueNotice]
  );

  const silenceAllAudio = useCallback(() => {
    dyadicSyncAudio.stop();
    sensoryCueEngine.cancelSpeech();
    if (exhaleChimeTimerRef.current) {
      window.clearTimeout(exhaleChimeTimerRef.current);
      exhaleChimeTimerRef.current = 0;
    }
    setAudioPrefs(DEFAULT_AUDIO_PREFS);
    audioPrefsRef.current = DEFAULT_AUDIO_PREFS;
  }, []);

  // ---- Unified Central Breath Pacer Linkage (ZERO duplicate internal pacer) ------------
  const dockRef = useRef<DockedBreathSnapshot | null>(breathSessionBridge.getSnapshot());
  const [bridgeSnap, setBridgeSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );

  useEffect(() => {
    return breathSessionBridge.subscribe(snap => {
      dockRef.current = snap;
      setBridgeSnap(snap);
    });
  }, []);

  const readLinkedPacer = useCallback((): LinkedPacerSnapshot | null => {
    const dock = dockRef.current;
    if (dock && dock.isRunning && Number.isFinite(dock.orbScale)) {
      const exhale = /exhal|out|empty/i.test(dock.phaseLabel || '');
      const volume = Math.max(0, Math.min(1, (dock.orbScale - 0.28) / 0.72));
      let rateBpm = 0;
      if (typeof dock.rateBpm === 'number' && Number.isFinite(dock.rateBpm) && dock.rateBpm > 0) {
        rateBpm = dock.rateBpm;
      } else {
        const m = /([\d.]+)\s*\/m/.exec(dock.metaText || '');
        rateBpm = m ? parseFloat(m[1]) : 0;
      }
      return {
        orbScale: dock.orbScale,
        volume,
        exhale,
        label: dock.phaseLabel || (exhale ? 'Exhale' : 'Inhale'),
        rateBpm,
        metaText: dock.metaText || (rateBpm > 0 ? `${rateBpm.toFixed(1)}/m` : 'Breath Studio')
      };
    }
    const cfg = breathConfigRef.current;
    const pst = pacerStateRef.current;
    if (isPacerRunningRef.current && cfg && pst) {
      const p = Math.max(0, Math.min(1, pst.progress));
      let volume = 0.5;
      if (pst.phase === 'Inhale') volume = 0.5 - 0.5 * Math.cos(Math.PI * p);
      else if (pst.phase === 'Hold (Full)') volume = 1.0;
      else if (pst.phase === 'Exhale') volume = 0.5 + 0.5 * Math.cos(Math.PI * p);
      else volume = 0.0;
      const cycleSec = cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut;
      const rateBpm = cycleSec > 0 ? 60 / cycleSec : cadenceRef.current;
      const exhale = pst.phase === 'Exhale' || pst.phase === 'Hold (Empty)';
      return {
        orbScale: 0.28 + 0.72 * volume,
        volume,
        exhale,
        label: pst.phase,
        rateBpm,
        metaText: `${rateBpm.toFixed(1)}/m`
      };
    }
    return null;
  }, []);

  const linkedPacerUi = useMemo<LinkedPacerSnapshot | null>(() => {
    if (bridgeSnap && bridgeSnap.isRunning && Number.isFinite(bridgeSnap.orbScale)) {
      return readLinkedPacer();
    }
    if (isPacerRunning && pacerState && breathConfig) {
      return readLinkedPacer();
    }
    return null;
  }, [bridgeSnap, isPacerRunning, pacerState, breathConfig, readLinkedPacer]);

  const isUnifiedPacerRunning = linkedPacerUi !== null;

  const handleToggleSharedPace = useCallback(() => {
    const dock = dockRef.current;
    if (isUnifiedPacerRunning) {
      if (onStopPacer) {
        onStopPacer();
      } else if (dock?.isRunning && dock.onToggleRun) {
        dock.onToggleRun();
      }
      return;
    }
    const targetCadence = cadenceRef.current;
    if (onSetPacerRate) {
      onSetPacerRate(targetCadence, true, INHALE_FRAC);
    } else if (dock?.onSetRateBpm) {
      dock.onSetRateBpm(targetCadence, true, INHALE_FRAC);
    } else if (dock?.onToggleRun) {
      dock.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    } else {
      flashCueNotice(
        'Breath Pacer Studio required',
        'Open Breath Pacer Studio to drive shared breathing across both hearts.',
        'amber'
      );
    }
  }, [isUnifiedPacerRunning, onStopPacer, onSetPacerRate, onOpenBreathPacer, flashCueNotice]);

  // Opt-in Exhale Chime + stereo drone breath swell strictly linked to the unified Breath Pacer
  useEffect(() => {
    if (!isActive || !isUnifiedPacerRunning) return;
    let wasExhale = readLinkedPacer()?.exhale ?? false;
    const timer = window.setInterval(() => {
      const p = readLinkedPacer();
      if (!p) return;
      if (dyadicSyncAudio.isActive()) {
        const d = dyadicRef.current;
        dyadicSyncAudio.update(d.ready ? d.plv : 0, d.ready ? d.crossCoherence : 0, d.antiPhase, p.volume);
      }
      if (p.exhale && !wasExhale) {
        const prefs = audioPrefsRef.current;
        if (prefs.pacerChime && !masterMutedRef.current) {
          sensoryCueEngine.playChime('bowl', { freqHz: 174, pan: -0.62, gainScale: 0.34, force: true });
          if (exhaleChimeTimerRef.current) window.clearTimeout(exhaleChimeTimerRef.current);
          exhaleChimeTimerRef.current = window.setTimeout(() => {
            exhaleChimeTimerRef.current = 0;
            if (!isActiveRef.current || masterMutedRef.current || !audioPrefsRef.current.pacerChime) return;
            sensoryCueEngine.playChime('bowl', { freqHz: 174, pan: 0.62, gainScale: 0.34, force: true });
          }, 90);
        }
      }
      wasExhale = p.exhale;
    }, 200);
    return () => {
      window.clearInterval(timer);
      if (exhaleChimeTimerRef.current) {
        window.clearTimeout(exhaleChimeTimerRef.current);
        exhaleChimeTimerRef.current = 0;
      }
    };
  }, [isActive, isUnifiedPacerRunning, readLinkedPacer]);

  // ---- Beat chimes & partner buffer helpers --------------------------------------------
  const playPartnerChime = useCallback(() => {
    if (!isActiveRef.current || masterMutedRef.current) return;
    if (audioPrefsRef.current.stereoHeartChimes) {
      sensoryCueEngine.playChime('heartbeat', { freqHz: 246.94, pan: 0.78, gainScale: 0.68, force: true });
    }
  }, []);

  const pushPartnerBeats = useCallback((rrs: number[]) => {
    if (rrs.length === 0) return;
    partnerLastBeatAtRef.current = Date.now();
    setPartnerRr(prev => [...prev.slice(-(PARTNER_BUFFER - rrs.length)), ...rrs]);
  }, []);

  const resetVisualCaches = useCallback(() => {
    fluidARef.current.reset();
    fluidBRef.current.reset();
    prevRawARef.current = [];
    traceAnchorMsRef.current = 0;
    traceEdgeMsRef.current = 0;
    waveScaleRef.current = 0;
    displayTraceRef.current = {
      smoothedA: new Float64Array(0),
      smoothedB: new Float64Array(0),
      maxAbs: 0.5,
      meanAlignment: 0
    };
    dialDrawStateRef.current = { needleX: 0, needleY: 0, aura: 0 };
  }, []);

  const clearPartnerData = useCallback(() => {
    setPartnerRr([]);
    setPartnerBpm(0);
    partnerLastBeatAtRef.current = 0;
    resetVisualCaches();
  }, [resetVisualCaches]);

  // Empty-buffer reset: clear all stale caches, refs, history & session stats when subjectARr clears to []
  const hadSubjectADataRef = useRef<boolean>(subjectARr.length > 0);
  useEffect(() => {
    if (subjectARr.length === 0) {
      resetVisualCaches();
      if (hadSubjectADataRef.current) {
        hadSubjectADataRef.current = false;
        historyRef.current = [];
        sessionRef.current = createFreshDyadicSession();
        setSessionView({ readySec: 0, deepSec: 0, samples: 0, meanPlv: 0, bestDeepStreakSec: 0 });
        setSavedAt(null);
        if (partnerSource === 'SIM_COUPLED') {
          setPartnerRr([]);
          setPartnerBpm(0);
          partnerLastBeatAtRef.current = 0;
        }
      }
    } else {
      hadSubjectADataRef.current = true;
    }
  }, [subjectARr.length, partnerSource, resetVisualCaches]);

  // Subject A stereo-left heartbeat chime (gated on isActive & master mute)
  useEffect(() => {
    if (!audioPrefs.stereoHeartChimes || masterMuted || !isActive || lastBeatTimeA <= 0) return;
    sensoryCueEngine.playChime('heartbeat', { freqHz: 196, pan: -0.78, gainScale: 0.68, force: true });
  }, [lastBeatTimeA, audioPrefs.stereoHeartChimes, masterMuted, isActive]);

  const selectRegime = (next: SimPartnerRegime) => {
    if (next === simRegime) return;
    setSimRegime(next);
    clearPartnerData();
  };

  // ---- Simulated Partner B (paused when hidden/off or while Subject A has no fresh stream)
  useEffect(() => {
    if (!isActive || partnerSource !== 'SIM_COUPLED') return;

    // If simulated partner was paused while hidden for > 6 s, clear stale pre-pause beats to avoid skew artifacts
    if (partnerLastBeatAtRef.current > 0 && Date.now() - partnerLastBeatAtRef.current > 6000) {
      clearPartnerData();
    }

    let timerId = 0;
    const scheduleNextBeat = () => {
      const rrA = subjectARrRef.current;
      const lastA = lastBeatTimeARef.current;
      const now = Date.now();
      // Do not fabricate orphaned beats when Subject A is empty or stalled
      if (rrA.length === 0 || lastA <= 0 || now - lastA > DYADIC_STALE_MS) {
        timerId = window.setTimeout(scheduleNextBeat, 500);
        return;
      }

      const step = computeSimulatedPartnerRr({
        subjectARr: rrA,
        regime: simRegime,
        couplingPct: couplingRef.current,
        simPhaseRad: simPhaseRef.current
      });
      simPhaseRef.current = step.nextPhaseRad;
      setPartnerBpm(step.bpm);
      pushPartnerBeats([step.rrMs]);
      playPartnerChime();
      timerId = window.setTimeout(scheduleNextBeat, step.rrMs);
    };

    timerId = window.setTimeout(scheduleNextBeat, 550);
    return () => window.clearTimeout(timerId);
  }, [partnerSource, simRegime, isActive, pushPartnerBeats, playPartnerChime, clearPartnerData]);

  // ---- Real Partner B BLE strap with auto-reconnect -----------------------------------
  const detachBleListeners = () => {
    const char = bleCharRef.current;
    if (char && bleNotifyHandlerRef.current) {
      try {
        char.removeEventListener('characteristicvaluechanged', bleNotifyHandlerRef.current);
      } catch {
        // Ignore
      }
    }
    bleCharRef.current = null;
    bleNotifyHandlerRef.current = null;
  };

  const subscribeToDevice = async (device: any, token: number) => {
    const withTimeout = <T,>(p: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const t = window.setTimeout(() => reject(new Error(`Partner strap timed out during ${label}.`)), ms);
        p.then(
          val => {
            window.clearTimeout(t);
            resolve(val);
          },
          err => {
            window.clearTimeout(t);
            reject(err);
          }
        );
      });

    const server = await withTimeout<any>(device.gatt.connect(), 15000, 'connect');
    if (token !== bleTokenRef.current) return;
    const service = await withTimeout<any>(server.getPrimaryService('heart_rate'), 10000, 'service discovery');
    if (token !== bleTokenRef.current) return;
    const char = await withTimeout<any>(service.getCharacteristic('heart_rate_measurement'), 10000, 'characteristic discovery');
    if (token !== bleTokenRef.current) return;
    detachBleListeners();
    const onValue = (ev: any) => {
      const parsed = parseBleHeartRatePacket(ev.target.value);
      if (parsed.bpm > 0) setPartnerBpm(parsed.bpm);
      if (parsed.rrs.length > 0) {
        hasNativeRrBRef.current = true;
      }
      const added =
        parsed.rrs.length > 0
          ? parsed.rrs
          : !hasNativeRrBRef.current && parsed.bpm > 0
            ? [Math.round(60000 / parsed.bpm)]
            : [];
      if (added.length > 0) {
        pushPartnerBeats(added);
        playPartnerChime();
      }
    };
    char.addEventListener('characteristicvaluechanged', onValue);
    bleCharRef.current = char;
    bleNotifyHandlerRef.current = onValue;
    await withTimeout(char.startNotifications(), 10000, 'notifications');
  };

  const teardownBle = () => {
    bleTokenRef.current++;
    bleInFlightRef.current = false;
    hasNativeRrBRef.current = false;
    userDisconnectRef.current = true;
    window.clearTimeout(reconnectTimerRef.current);
    detachBleListeners();
    const device = bleDeviceRef.current;
    if (device) {
      if (bleDisconnectHandlerRef.current) {
        try {
          device.removeEventListener('gattserverdisconnected', bleDisconnectHandlerRef.current);
        } catch {
          // Ignore
        }
      }
      try {
        if (device.gatt?.connected) device.gatt.disconnect();
      } catch {
        // Ignore
      }
    }
    bleDeviceRef.current = null;
    bleDisconnectHandlerRef.current = null;
  };

  const attemptReconnect = (attempt: number, token = bleTokenRef.current) => {
    const device = bleDeviceRef.current;
    if (!device || userDisconnectRef.current || token !== bleTokenRef.current) return;
    if (attempt >= RECONNECT_DELAYS_MS.length) {
      bleInFlightRef.current = false;
      setBleStatus('LOST');
      return;
    }
    bleInFlightRef.current = true;
    setBleStatus('RECONNECTING');
    setBleAttempt(attempt + 1);
    window.clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = window.setTimeout(async () => {
      if (token !== bleTokenRef.current || userDisconnectRef.current) {
        bleInFlightRef.current = false;
        return;
      }
      try {
        await subscribeToDevice(device, token);
        if (token !== bleTokenRef.current) return;
        bleInFlightRef.current = false;
        setBleStatus('CONNECTED');
        setBleError(null);
      } catch {
        if (token !== bleTokenRef.current) return;
        attemptReconnect(attempt + 1, token);
      }
    }, RECONNECT_DELAYS_MS[attempt]);
  };

  const connectPartnerBle = async () => {
    setBleError(null);
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setBleError('Web Bluetooth requires a secure HTTPS connection.');
      return;
    }
    const nav = navigator as any;
    if (!nav.bluetooth) {
      setBleError(
        isIntuitive
          ? "This browser can't connect to a second heart strap. Try Chrome or Edge, or keep using the simulated partner."
          : 'Web Bluetooth is unavailable in this browser. Use Simulated Partner mode.'
      );
      return;
    }
    try {
      setBleStatus('CONNECTING');
      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: ['heart_rate'] }, { namePrefix: 'Polar' }],
        optionalServices: ['heart_rate']
      });
      teardownBle();
      const token = ++bleTokenRef.current;
      userDisconnectRef.current = false;
      bleInFlightRef.current = true;
      bleDeviceRef.current = device;
      const onDisconnect = () => {
        if (token !== bleTokenRef.current || device !== bleDeviceRef.current) return;
        detachBleListeners();
        if (!userDisconnectRef.current && !bleInFlightRef.current) {
          attemptReconnect(0, token);
        }
      };
      device.addEventListener('gattserverdisconnected', onDisconnect);
      bleDisconnectHandlerRef.current = onDisconnect;

      await subscribeToDevice(device, token);
      if (token !== bleTokenRef.current) return;
      bleInFlightRef.current = false;
      clearPartnerData();
      setPartnerDeviceName(device.name || 'Partner strap');
      setPartnerSource('BLE_HRM_B');
      setBleStatus('CONNECTED');
      if (!masterMutedRef.current && audioPrefsRef.current.syncAlerts) {
        sensoryCueEngine.playChime('lock', { freqHz: 440, gainScale: 0.5, force: true });
      }
    } catch (err: any) {
      bleInFlightRef.current = false;
      setBleStatus(bleDeviceRef.current?.gatt?.connected ? 'CONNECTED' : 'IDLE');
      if (err?.name === 'NotFoundError') return;
      if (err?.name === 'SecurityError' || /permissions policy|disallowed/i.test(err?.message || '')) {
        setBleError('Bluetooth is blocked in this embedded preview. Open the app in its own Chrome or Edge tab.');
      } else {
        setBleError(err?.message || 'Could not pair the Partner B heart strap.');
      }
    }
  };

  const useSimulatedPartner = () => {
    teardownBle();
    setPartnerDeviceName('');
    setBleStatus('IDLE');
    clearPartnerData();
    setPartnerSource('SIM_COUPLED');
  };

  const retryReconnectNow = () => {
    userDisconnectRef.current = false;
    window.clearTimeout(reconnectTimerRef.current);
    attemptReconnect(0);
  };

  useEffect(() => () => teardownBle(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- DSP + Readiness + SQI Gate -----------------------------------------------------
  const dyadic: DyadicMetrics = useMemo(() => {
    if (!isActive) return EMPTY_DYADIC_METRICS;
    return computeDyadicSync(subjectARr, partnerRr, {
      endTimeA: lastBeatTimeA || undefined,
      endTimeB: partnerLastBeatAtRef.current || undefined
    });
  }, [subjectARr, partnerRr, lastBeatTimeA, isActive]);

  const readiness = useMemo(
    () =>
      evaluateDyadicReadiness({
        rrA: subjectARr,
        rrB: partnerRr,
        lastBeatTimeA,
        lastBeatTimeB: partnerLastBeatAtRef.current,
        nowMs: clockNowMs,
        dspReady: dyadic.ready,
        dspStaleStream: dyadic.staleStream,
        dspSkewSec: dyadic.skewSec
      }),
    [subjectARr, partnerRr, lastBeatTimeA, clockNowMs, dyadic.ready, dyadic.staleStream, dyadic.skewSec]
  );

  const partnerArtifactRate = useMemo(
    () => (partnerSource === 'BLE_HRM_B' ? computeRrArtifactRate(partnerRr, 32) : 0),
    [partnerSource, partnerRr]
  );

  const subjectAArtifactRate = Number.isFinite(artifactRate) ? Math.max(0, Math.min(1, artifactRate)) : 0;
  const combinedArtifactRate = Math.max(subjectAArtifactRate, partnerArtifactRate);
  const signalNoisy = Boolean(epochRejected) || combinedArtifactRate > DYADIC_ARTIFACT_LIMIT;
  const isLiveReady = dyadic.ready && !readiness.isStale;

  // Cache per-beat wave display transform OUTSIDE the 60 fps canvas draw loop
  useEffect(() => {
    if (!dyadic.ready || dyadic.traceA.length < 2 || dyadic.traceB.length < 2) {
      displayTraceRef.current = {
        smoothedA: new Float64Array(0),
        smoothedB: new Float64Array(0),
        maxAbs: 0.5,
        meanAlignment: 0
      };
      return;
    }
    const nowPerf = performance.now();
    const prevRaw = prevRawARef.current;
    if (prevRaw.length >= 8 && traceAnchorMsRef.current > 0) {
      const shift = detectSampleShift(prevRaw, dyadic.traceA, 8);
      let nextAnchor = traceAnchorMsRef.current + (shift / DYADIC_FS_HZ) * 1000;
      const drift = nowPerf - nextAnchor;
      nextAnchor = Math.abs(drift) > 3500 ? nowPerf : nextAnchor + drift * 0.04;
      traceAnchorMsRef.current = nextAnchor;
    } else {
      traceAnchorMsRef.current = nowPerf;
    }
    prevRawARef.current = dyadic.traceA;
    displayTraceRef.current = prepareDyadicWaveDisplay(dyadic.traceA, dyadic.traceB, 0.75);
    tracePacketSeqRef.current += 1;
  }, [dyadic]);

  const dyadicRef = useRef(dyadic);
  dyadicRef.current = dyadic;
  const readinessRef = useRef(readiness);
  readinessRef.current = readiness;
  const signalNoisyRef = useRef(signalNoisy);
  signalNoisyRef.current = signalNoisy;

  // Real-hardware provenance & persistence flags
  const realHardwareDyad = isRealHardwareDyad({
    isConnected,
    isSimulating,
    partnerSource,
    bleStatus,
    subjectABeatCount: subjectARr.length
  });
  const allowPersistNow = canPersistDyadicData({
    isConnected,
    isSimulating,
    partnerSource,
    bleStatus,
    subjectABeatCount: subjectARr.length,
    isStale: readiness.isStale,
    signalNoisy,
    ready: dyadic.ready
  });
  const allowPersistRef = useRef<boolean>(allowPersistNow);
  allowPersistRef.current = allowPersistNow;

  const isSubjectALive = !isSimulating && (isConnected ?? subjectARr.length > 0);
  const metricProvenance: MetricProvenance = realHardwareDyad ? 'MEASURED' : 'MODEL';

  // Calm settled numeric readouts
  const plvShown = useSettledNumber(isLiveReady ? dyadic.plv : 0, { tauSec: 3, minIntervalMs: 1000, step: 0.01 });
  const cohShown = useSettledNumber(isLiveReady ? dyadic.crossCoherence : 0, { tauSec: 3, minIntervalMs: 1000, step: 1 });
  const lagShown = useSettledNumber(isLiveReady ? dyadic.leadLagSec : 0, { tauSec: 4, minIntervalMs: 1500, step: 0.2 });
  const plvTier = useHysteresisLabel(isLiveReady ? plvShown : 0, PLV_TIERS, { margin: 0.04, dwellMs: 3000 });
  const stateShown = useDwellValue<DyadicState>(isLiveReady ? dyadic.state : 'CALIBRATING', 3000);

  const accentHex = !isLiveReady
    ? '#64748b'
    : stateShown === 'ANTI_PHASE'
      ? '#a78bfa'
      : plvTier === 'HIGH'
        ? '#10b981'
        : plvTier === 'MID'
          ? '#38bdf8'
          : '#64748b';

  const stateText = STATE_TEXT[stateShown][lens];
  const labels = LABELS[lens];

  // Update native stereo twin-heart audio engine on live metrics
  useEffect(() => {
    if (!isActive || !dyadicSyncAudio.isActive()) return;
    dyadicSyncAudio.update(
      isLiveReady && !signalNoisy ? dyadic.plv : 0,
      isLiveReady && !signalNoisy ? dyadic.crossCoherence : 0,
      isLiveReady && dyadic.antiPhase,
      null
    );
  }, [isActive, isLiveReady, signalNoisy, dyadic.plv, dyadic.crossCoherence, dyadic.antiPhase]);

  // Opt-in Deep Sync milestone alert (gated on active, clean SQI, fresh stream, master mute)
  useEffect(() => {
    if (!isActive || !audioPrefs.syncAlerts || masterMuted || !isLiveReady || signalNoisy) return;
    const now = Date.now();
    if (stateShown === 'DEEP_SYNC' && now - lastLockSpokenRef.current > 45000) {
      lastLockSpokenRef.current = now;
      sensoryCueEngine.playChime('lock', { freqHz: 396, gainScale: 0.55, force: true });
      sensoryCueEngine.speak(
        isIntuitive ? 'Your hearts are in step.' : 'Deep dyadic phase lock.',
        { interrupt: false, force: true }
      );
      flashCueNotice(
        isIntuitive ? 'In-step chime' : 'Deep Sync alert',
        isIntuitive
          ? 'Both heart rhythms are moving closely together.'
          : `PLV ${plvShown.toFixed(2)} and cross-coherence ${Math.round(cohShown)}% reached Deep Sync.`,
        'emerald'
      );
    }
  }, [stateShown, isActive, audioPrefs.syncAlerts, masterMuted, isLiveReady, signalNoisy, isIntuitive, plvShown, cohShown, flashCueNotice]);

  // ---- History, Session Accumulation & Real-Hardware-Only Personal Records (every 2 s) -
  useEffect(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => {
      const d = dyadicRef.current;
      const r = readinessRef.current;
      const noisy = signalNoisyRef.current;
      if (!d.ready || r.isStale || noisy) return;

      const dt = HISTORY_TICK_MS / 1000;
      historyRef.current = [
        ...historyRef.current.slice(-(HISTORY_POINTS - 1)),
        {
          t: Date.now(),
          plv: d.plv,
          coh: d.crossCoherence / 100
        }
      ];

      const nextStats = accumulateDyadicTick(sessionRef.current, {
        ready: d.ready,
        stale: r.isStale,
        signalNoisy: noisy,
        plv: d.plv,
        crossCoherence: d.crossCoherence,
        state: d.state,
        partnerBpm: partnerBpmRef.current,
        dtSec: dt
      });
      sessionRef.current = nextStats;
      setSessionView({
        readySec: nextStats.readySec,
        deepSec: nextStats.deepSec,
        samples: nextStats.samples,
        meanPlv: nextStats.samples > 0 ? nextStats.sumPlv / nextStats.samples : 0,
        bestDeepStreakSec: nextStats.bestDeepStreakSec
      });

      // Strictly real-hardware-only PR persistence
      const { next: nextRec, changed, earnedNewBest } = computeUpdatedDyadicRecords(
        recordsRef.current,
        nextStats,
        dt,
        d.state === 'DEEP_SYNC',
        allowPersistRef.current
      );
      if (changed && allowPersistRef.current) {
        recordsRef.current = nextRec;
        if (nextStats.samples % 5 === 0 || earnedNewBest) {
          saveDyadicRecords(nextRec);
          setRecords(nextRec);
        }
      }
    }, HISTORY_TICK_MS);
    return () => window.clearInterval(timer);
  }, [isActive]);

  const resetSession = () => {
    sessionRef.current = createFreshDyadicSession();
    historyRef.current = [];
    setSessionView({ readySec: 0, deepSec: 0, samples: 0, meanPlv: 0, bestDeepStreakSec: 0 });
    setSavedAt(null);
  };

  const handleSetDyadicContext = (ctxTag: DyadicContextTag) => {
    setDyadicContext(ctxTag);
    // Avoid writing localStorage tags during simulator/disconnected demo sessions
    if (!isSimulating && isConnected !== false) {
      saveContextTags({ ...loadContextTags(), dyadicContext: ctxTag });
    }
  };

  const canSave = sessionView.readySec >= 60 && realHardwareDyad && !signalNoisy && !readiness.isStale;
  const saveSession = () => {
    if (!canSave || !realHardwareDyad) return;
    const s = sessionRef.current;
    const n = Math.max(1, s.samples);
    const partnerLabel = partnerDeviceName || 'Partner BLE strap';
    const linked = readLinkedPacer();
    const pacedRate = linked && linked.rateBpm > 0 ? linked.rateBpm : null;

    appendCoherenceSession({
      bpm: Math.round(subjectABpm || 0),
      rmssd: Math.round(rmssd || rmssdOf(subjectARr)),
      coherenceScore: Math.round(coherenceScore ?? s.sumCoh / n),
      syntropyIndex: Math.round(syntropyIndex ?? 0),
      breathCadenceBpm: pacedRate,
      sourceMetricType: 'DYADIC',
      tag: 'Dyadic',
      captureMode: 'settled',
      note:
        `Dyadic Sync with ${partnerLabel} · ${fmtMmSs(s.readySec)} · mean PLV ${(s.sumPlv / n).toFixed(2)}` +
        ` · cross coherence ${Math.round(s.sumCoh / n)}% · Deep Sync ${fmtMmSs(s.deepSec)}` +
        ` (best streak ${fmtMmSs(s.bestDeepStreakSec)})` +
        (s.antiSec > 0 ? ` · anti-phase ${fmtMmSs(s.antiSec)}` : '') +
        ` · partner ~${Math.round(s.sumPartnerBpm / n)} BPM` +
        ` · context ${dyadicContext}` +
        (pacedRate ? ` · shared pace ${pacedRate.toFixed(1)}/min` : '')
    });

    const nextRec: DyadicPersonalRecords = {
      ...recordsRef.current,
      sessionsLogged: recordsRef.current.sessionsLogged + 1
    };
    recordsRef.current = nextRec;
    saveDyadicRecords(nextRec);
    setRecords(nextRec);
    setSavedAt(Date.now());

    if (!masterMutedRef.current && audioPrefsRef.current.syncAlerts) {
      sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.45, force: true });
    }
  };

  // ---- High-contrast Dark + Light Canvas Palette ---------------------------------------
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.14)',
            gridStrong: 'rgba(148,163,184,0.26)',
            text: '#94a3b8',
            textStrong: '#e2e8f0',
            waveA: '#22d3ee',
            waveB: '#fbbf24',
            plv: '#10b981',
            coh: '#38bdf8',
            anti: '#a78bfa',
            pacerIn: 'rgba(56,189,248,0.22)',
            pacerEx: 'rgba(16,185,129,0.22)',
            pacerRingIn: '#38bdf8',
            pacerRingEx: '#10b981',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.35)'
          }
        : {
            grid: 'rgba(100,116,139,0.16)',
            gridStrong: 'rgba(71,85,105,0.30)',
            text: '#475569',
            textStrong: '#0f172a',
            waveA: '#0891b2',
            waveB: '#d97706',
            plv: '#059669',
            coh: '#0284c7',
            anti: '#7c3aed',
            pacerIn: 'rgba(2,132,199,0.14)',
            pacerEx: 'rgba(5,150,105,0.16)',
            pacerRingIn: '#0284c7',
            pacerRingEx: '#059669',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(100,116,139,0.35)'
          },
    [isDarkMode]
  );

  // ---- 60 fps Superfluid Observatory Canvas (Overlaid A/B Waves + 2-min History) -------
  const drawWaveObservatory = useCallback(
    ({ ctx, width: W, height: H, dt, elapsed }: CanvasDrawContext) => {
      const d = dyadicRef.current;
      const r = readinessRef.current;
      const cache = displayTraceRef.current;
      const activeLens = lensRef.current;
      const il = activeLens === 'INTUITIVE';

      ctx.clearRect(0, 0, W, H);
      ctx.font = '10px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'top';

      const pad = 8;
      const gap = 8;
      const innerW = Math.max(40, W - 2 * pad);
      const traceH = Math.max(60, Math.round((H - 2 * pad - gap) * 0.61));
      const histH = Math.max(44, H - 2 * pad - gap - traceH);
      const tx = pad;
      const ty = pad;
      const hy = ty + traceH + gap;
      const plotTop = ty + 20;
      const plotH = Math.max(24, traceH - 26);

      // 1) Dual-Heart Superfluid Wave Panel
      ctx.save();
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(tx, ty, innerW, traceH);

      // Clip inside panel so labels/splines never bleed out
      ctx.beginPath();
      ctx.rect(tx + 1, ty + 1, innerW - 2, traceH - 2);
      ctx.clip();

      // Zero centerline
      const midY = plotTop + plotH / 2;
      ctx.beginPath();
      ctx.moveTo(tx, midY);
      ctx.lineTo(tx + innerW, midY);
      ctx.stroke();

      // Header + A/B Legend
      ctx.fillStyle = pal.text;
      ctx.textAlign = 'left';
      const headerLabel =
        W < 340
          ? il
            ? 'Heart waves · 28 s'
            : 'HR waves · 28 s'
          : il
            ? 'Your heart wave (A) and partner (B) · 28 s'
            : 'Band-passed HR (0.04-0.26 Hz) · A vs B · 28 s';
      ctx.fillText(headerLabel, tx + 7, ty + 5);

      ctx.textAlign = 'right';
      ctx.fillStyle = pal.waveB;
      ctx.fillText(il ? 'Partner' : 'B', tx + innerW - 7, ty + 5);
      const bWidth = ctx.measureText(il ? 'Partner' : 'B').width;
      ctx.fillStyle = pal.waveA;
      ctx.fillText(il ? 'You' : 'A', tx + innerW - 14 - bWidth, ty + 5);
      ctx.textAlign = 'left';

      const liveWaveReady = d.ready && !r.isStale && cache.smoothedA.length >= 2 && cache.smoothedB.length >= 2;
      if (liveWaveReady) {
        const wallNow = performance.now();
        const anchorMs = traceAnchorMsRef.current || wallNow;
        const desiredEdgeMs = wallNow - TRACE_CONVEYOR_LAG_SEC * 1000;
        const targetEdgeMs = Math.min(desiredEdgeMs, anchorMs);
        const prevEdgeMs = traceEdgeMsRef.current;

        let edgeMs: number;
        if (prevEdgeMs <= 0 || Math.abs(targetEdgeMs - prevEdgeMs) > 3500) {
          edgeMs = targetEdgeMs;
        } else if (targetEdgeMs >= prevEdgeMs) {
          const diff = targetEdgeMs - prevEdgeMs;
          edgeMs = diff <= dt * 1000 * 1.45 ? targetEdgeMs : glide(prevEdgeMs, targetEdgeMs, 4.5, dt);
        } else {
          edgeMs = prevEdgeMs;
        }
        traceEdgeMsRef.current = edgeMs;

        const advanceSec =
          prevEdgeMs > 0 ? Math.max(0, Math.min(0.25, (edgeMs - prevEdgeMs) / 1000)) : 0;
        const endIdx = cache.smoothedA.length - 1;
        const packetSeq = tracePacketSeqRef.current;

        const stepSeries = (fluid: WaveformFluid, smoothed: Float64Array) => {
          fluid.step(
            ageSec => {
              const tAtSample = edgeMs - ageSec * 1000;
              const samplesBeforeAnchor = (anchorMs - tAtSample) * (DYADIC_FS_HZ / 1000);
              const pos = endIdx - samplesBeforeAnchor;
              if (pos < 0 || pos > endIdx + 1e-4) return null;
              return sampleMonotoneCubic(smoothed, Math.min(endIdx, pos));
            },
            dt,
            advanceSec,
            packetSeq
          );
        };

        const fluidA = fluidARef.current;
        const fluidB = fluidBRef.current;
        stepSeries(fluidA, cache.smoothedA);
        stepSeries(fluidB, cache.smoothedB);

        if (fluidA.ready && fluidB.ready) {
          const desiredScale = Math.max(0.6, cache.maxAbs * 1.18);
          const prevScale = waveScaleRef.current;
          const scale =
            prevScale <= 0
              ? desiredScale
              : glide(prevScale, desiredScale, desiredScale > prevScale ? 5.5 : 1.2, dt);
          waveScaleRef.current = scale;

          const startCol = Math.max(fluidA.validStart, fluidB.validStart);
          const xs = xsBufRef.current;
          const ysA = ysABufRef.current;
          const ysB = ysBBufRef.current;
          const xPadL = tx + 6;
          const xSpan = innerW - 14;
          const yOf = (v: number) => midY - (v / scale) * (plotH * 0.44);

          let cnt = 0;
          for (let k = startCol; k < TRACE_COLS; k++) {
            const frac = k / (TRACE_COLS - 1);
            xs[cnt] = xPadL + frac * xSpan;
            ysA[cnt] = yOf(fluidA.values[k]);
            ysB[cnt] = yOf(fluidB.values[k]);
            cnt++;
          }

          if (cnt >= 2) {
            // Subtle coupling ribbon between A and B waves
            const syncPower = Math.max(0, Math.min(1, d.plv));
            const ribbonAlpha = (isDarkMode ? 0.06 : 0.05) + (isDarkMode ? 0.16 : 0.11) * syncPower;
            ctx.save();
            ctx.fillStyle = d.antiPhase
              ? `rgba(167,139,250,${ribbonAlpha.toFixed(3)})`
              : syncPower >= 0.6
                ? `rgba(16,185,129,${ribbonAlpha.toFixed(3)})`
                : `rgba(56,189,248,${(ribbonAlpha * 0.75).toFixed(3)})`;
            ctx.beginPath();
            traceMonotoneSpline(ctx, xs, ysA, cnt);
            traceMonotoneSplineReverse(ctx, xs, ysB, cnt, true);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            // Subtle glow pass when strongly coupled
            if (syncPower >= 0.55) {
              const drawGlow = (ys: Float32Array, color: string) => {
                ctx.save();
                ctx.strokeStyle = color;
                ctx.shadowColor = color;
                ctx.shadowBlur = 6 + 8 * syncPower;
                ctx.globalAlpha = 0.16 + 0.16 * syncPower;
                ctx.lineWidth = 3.8;
                ctx.lineJoin = 'round';
                ctx.beginPath();
                traceMonotoneSpline(ctx, xs, ys, cnt);
                ctx.stroke();
                ctx.restore();
              };
              drawGlow(ysA, pal.waveA);
              drawGlow(ysB, pal.waveB);
            }

            // Primary superfluid monotone cubic splines
            const drawWave = (ys: Float32Array, color: string) => {
              ctx.save();
              ctx.strokeStyle = color;
              ctx.lineWidth = 2.0;
              ctx.lineJoin = 'round';
              ctx.beginPath();
              traceMonotoneSpline(ctx, xs, ys, cnt);
              ctx.stroke();
              ctx.restore();
            };
            drawWave(ysA, pal.waveA);
            drawWave(ysB, pal.waveB);

            // Leading-edge pulse dots
            const tipX = xs[cnt - 1];
            const tipYA = ysA[cnt - 1];
            const tipYB = ysB[cnt - 1];
            const pulseR = 4.6 + 1.2 * Math.sin(elapsed * 3.4);
            const drawTip = (y: number, color: string) => {
              ctx.save();
              ctx.fillStyle = color;
              ctx.globalAlpha = 0.25;
              ctx.beginPath();
              ctx.arc(tipX, y, pulseR, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = 1;
              ctx.beginPath();
              ctx.arc(tipX, y, 2.8, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            };
            drawTip(tipYA, pal.waveA);
            drawTip(tipYB, pal.waveB);

            // Hover crosshair probe on Wave panel
            const hover = waveHoverRef.current;
            if (hover && hover.zone === 'WAVE') {
              const px = xPadL + hover.relX * xSpan;
              const ageSec = (1 - hover.relX) * TRACE_WINDOW_SEC;
              const vA = fluidA.sampleAtAge(ageSec);
              const vB = fluidB.sampleAtAge(ageSec);
              if (vA !== null && vB !== null) {
                ctx.save();
                ctx.strokeStyle = pal.gridStrong;
                ctx.setLineDash([2, 2]);
                ctx.beginPath();
                ctx.moveTo(px, plotTop);
                ctx.lineTo(px, ty + traceH - 4);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.fillStyle = pal.waveA;
                ctx.beginPath();
                ctx.arc(px, yOf(vA), 3.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = pal.waveB;
                ctx.beginPath();
                ctx.arc(px, yOf(vB), 3.2, 0, Math.PI * 2);
                ctx.fill();

                const lbl = `-${ageSec.toFixed(0)}s · A ${vA >= 0 ? '+' : ''}${vA.toFixed(1)} · B ${vB >= 0 ? '+' : ''}${vB.toFixed(1)} bpm`;
                const tw = ctx.measureText(lbl).width + 12;
                const bx = Math.min(tx + innerW - tw - 4, Math.max(tx + 4, px + 8));
                const by = plotTop + 2;
                ctx.fillStyle = pal.probeBg;
                ctx.strokeStyle = pal.probeBorder;
                ctx.fillRect(bx, by, tw, 17);
                ctx.strokeRect(bx, by, tw, 17);
                ctx.fillStyle = pal.textStrong;
                ctx.fillText(lbl, bx + 6, by + 3);
                ctx.restore();
              }
            }
          }
        }
      } else {
        ctx.fillStyle = pal.text;
        ctx.textAlign = 'center';
        const msg = r.isStale
          ? il
            ? 'Heartbeat paused — waiting for both streams to resume...'
            : 'Stream stale or skewed (>6 s) — synchrony paused'
          : r.status === 'WAITING_A'
            ? il
              ? 'Waiting for your heartbeats...'
              : 'Awaiting Subject A RR intervals...'
            : r.status === 'WAITING_B'
              ? il
                ? 'Waiting for partner heartbeats...'
                : 'Awaiting Partner B RR intervals...'
              : il
                ? `Gathering heartbeats from both of you (~${r.warmupRemainingSec} s left)...`
                : `Warming up dual-heart buffer: ${r.overlapSec.toFixed(0)} / ${DYADIC_MIN_OVERLAP_SEC} s`;
        ctx.fillText(msg, tx + innerW / 2, midY - 5, Math.max(40, innerW - 12));
        ctx.textAlign = 'left';
      }
      ctx.restore();

      // 2) 2-Minute Sync History Panel (Monotone Cubic Splines + Area Fill)
      ctx.save();
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(tx, hy, innerW, histH);

      ctx.beginPath();
      ctx.rect(tx + 1, hy + 1, innerW - 2, histH - 2);
      ctx.clip();

      const histTop = hy + 18;
      const histPlotH = Math.max(20, histH - 22);
      const thrY = histTop + histPlotH - 0.72 * histPlotH;

      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = pal.gridStrong;
      ctx.beginPath();
      ctx.moveTo(tx, thrY);
      ctx.lineTo(tx + innerW, thrY);
      ctx.stroke();
      ctx.setLineDash([]);

      const hist = historyRef.current;
      const nowMs = Date.now();
      const spanMs = HISTORY_POINTS * HISTORY_TICK_MS;
      const hXs = histXsBufRef.current;
      const hPlv = histPlvBufRef.current;
      const hCoh = histCohBufRef.current;

      let hCnt = 0;
      for (let i = 0; i < hist.length && hCnt < HISTORY_POINTS; i++) {
        const p = hist[i];
        const ageMs = nowMs - p.t;
        if (ageMs > spanMs) continue;
        hXs[hCnt] = tx + innerW - (ageMs / spanMs) * innerW;
        hPlv[hCnt] = histTop + histPlotH - Math.max(0, Math.min(1, p.plv)) * histPlotH;
        hCoh[hCnt] = histTop + histPlotH - Math.max(0, Math.min(1, p.coh)) * histPlotH;
        hCnt++;
      }

      if (hCnt >= 2) {
        // Subtle PLV fill
        const grad = ctx.createLinearGradient(0, histTop, 0, histTop + histPlotH);
        grad.addColorStop(0, isDarkMode ? 'rgba(16,185,129,0.20)' : 'rgba(5,150,105,0.14)');
        grad.addColorStop(1, 'rgba(16,185,129,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(hXs[0], histTop + histPlotH);
        traceMonotoneSpline(ctx, hXs, hPlv, hCnt, true);
        ctx.lineTo(hXs[hCnt - 1], histTop + histPlotH);
        ctx.closePath();
        ctx.fill();

        // Coherence curve
        ctx.strokeStyle = pal.coh;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, hXs, hCoh, hCnt);
        ctx.stroke();

        // PLV curve
        ctx.strokeStyle = pal.plv;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        traceMonotoneSpline(ctx, hXs, hPlv, hCnt);
        ctx.stroke();

        // Hover probe on History strip
        const hover = waveHoverRef.current;
        if (hover && hover.zone === 'HIST') {
          const px = tx + hover.relX * innerW;
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let i = 0; i < hCnt; i++) {
            const dist = Math.abs(hXs[i] - px);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = i;
            }
          }
          const pt = hist[hist.length - hCnt + bestIdx];
          if (pt && bestDist < 28) {
            const xPt = hXs[bestIdx];
            ctx.strokeStyle = pal.gridStrong;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(xPt, histTop);
            ctx.lineTo(xPt, hy + histH - 2);
            ctx.stroke();
            ctx.setLineDash([]);

            const secAgo = Math.max(0, Math.round((nowMs - pt.t) / 1000));
            const lbl = il
              ? `-${secAgo}s · Step ${pt.plv.toFixed(2)} · Sync ${Math.round(pt.coh * 100)}%`
              : `-${secAgo}s · PLV ${pt.plv.toFixed(2)} · Coh ${Math.round(pt.coh * 100)}%`;
            const tw = ctx.measureText(lbl).width + 12;
            const bx = Math.min(tx + innerW - tw - 4, Math.max(tx + 4, xPt + 6));
            const by = histTop + 1;
            ctx.fillStyle = pal.probeBg;
            ctx.strokeStyle = pal.probeBorder;
            ctx.fillRect(bx, by, tw, 17);
            ctx.strokeRect(bx, by, tw, 17);
            ctx.fillStyle = pal.textStrong;
            ctx.fillText(lbl, bx + 6, by + 3);
          }
        }
      } else {
        ctx.fillStyle = pal.text;
        ctx.textAlign = 'center';
        ctx.fillText(
          il ? 'Sync history will trace here once ready' : '2-min PLV & coherence trace starts after warmup',
          tx + innerW / 2,
          histTop + histPlotH / 2 - 5
        );
        ctx.textAlign = 'left';
      }

      ctx.fillStyle = pal.text;
      ctx.fillText(
        il ? 'In step (green) · Sync (blue) · 2 min' : 'PLV (green) · Coherence (blue) · 2 min',
        tx + 7,
        hy + 4
      );
      ctx.restore();
    },
    [pal, isDarkMode]
  );

  // ---- 60 fps Phase Vector & Unified Breath Pacer Dial Canvas --------------------------
  const drawPhaseDial = useCallback(
    ({ ctx, width: W, height: H, dt }: CanvasDrawContext) => {
      const d = dyadicRef.current;
      const rState = readinessRef.current;
      const il = lensRef.current === 'INTUITIVE';
      const liveReady = d.ready && !rState.isStale;

      ctx.clearRect(0, 0, W, H);
      ctx.font = '10px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

      const cx = W / 2;
      const cy = H / 2;
      const marginX = 36;
      const marginY = 24;
      const rad = Math.max(28, Math.min(W / 2 - marginX, H / 2 - marginY));

      // Anti-phase sector tint (120..240 deg)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      // Canvas angles: 0 is +X, -PI/2 is top (0 deg phase diff). +120 deg -> +PI/6, +240 deg -> +5PI/6
      ctx.arc(cx, cy, rad, Math.PI / 6, (5 * Math.PI) / 6);
      ctx.closePath();
      ctx.fillStyle = liveReady && d.antiPhase
        ? isDarkMode
          ? 'rgba(167,139,250,0.16)'
          : 'rgba(124,58,237,0.12)'
        : isDarkMode
          ? 'rgba(167,139,250,0.04)'
          : 'rgba(124,58,237,0.03)';
      ctx.fill();
      ctx.restore();

      // Concentric rings (1.00, 0.72 Deep Sync threshold, 0.50)
      ctx.strokeStyle = pal.gridStrong;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = isDarkMode ? 'rgba(16,185,129,0.35)' : 'rgba(5,150,105,0.35)';
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Crosshairs
      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(cx - rad, cy);
      ctx.lineTo(cx + rad, cy);
      ctx.moveTo(cx, cy - rad);
      ctx.lineTo(cx, cy + rad);
      ctx.stroke();

      // Non-overlapping cardinal labels
      ctx.fillStyle = pal.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(il ? 'together' : '0°', cx, cy - rad - 5);
      ctx.textBaseline = 'top';
      ctx.fillText(il ? 'opposite' : '180°', cx, cy + rad + 5);

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(il ? 'A' : '+90°', cx + rad + 5, cy);
      ctx.textAlign = 'right';
      ctx.fillText(il ? 'B' : '-90°', cx - rad - 5, cy);

      // Unified Breath Pacer mirror orb in center (ONLY when central Breath Pacer is running)
      const linked = readLinkedPacer();
      if (linked) {
        const orbR = rad * 0.46 * linked.orbScale;
        ctx.fillStyle = linked.exhale ? pal.pacerEx : pal.pacerIn;
        ctx.strokeStyle = linked.exhale ? pal.pacerRingEx : pal.pacerRingIn;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Smoothly damped phase vector needle
      const ang = (d.phaseDiffDeg * Math.PI) / 180;
      const targetLen = liveReady ? d.plv : 0;
      const tgtX = Math.sin(ang) * targetLen;
      const tgtY = -Math.cos(ang) * targetLen;
      const st = dialDrawStateRef.current;
      st.needleX = glide(st.needleX, tgtX, 2.8, dt);
      st.needleY = glide(st.needleY, tgtY, 2.8, dt);
      st.aura = glide(st.aura, liveReady && d.plv >= 0.72 ? 1 : 0, 2.2, dt);

      const needleColor = d.antiPhase ? pal.anti : targetLen >= 0.72 ? pal.plv : pal.coh;
      const tipX = cx + st.needleX * rad;
      const tipY = cy + st.needleY * rad;

      if (st.aura > 0.05) {
        ctx.save();
        const ag = ctx.createRadialGradient(tipX, tipY, 1, tipX, tipY, 12);
        ag.addColorStop(
          0,
          d.antiPhase
            ? `rgba(167,139,250,${(0.42 * st.aura).toFixed(3)})`
            : `rgba(16,185,129,${(0.45 * st.aura).toFixed(3)})`
        );
        ag.addColorStop(1, 'rgba(16,185,129,0)');
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.strokeStyle = needleColor;
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      ctx.fillStyle = needleColor;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.textStrong;
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    },
    [pal, isDarkMode, readLinkedPacer]
  );

  const handleWavePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pad = 8;
    const innerW = rect.width - 2 * pad;
    if (innerW <= 0 || rect.height <= 0) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left - pad) / innerW));
    const relY = (e.clientY - rect.top) / rect.height;
    waveHoverRef.current = { relX, zone: relY < 0.62 ? 'WAVE' : 'HIST' };
  };

  // ---- 3D Twin-Torus Scene -------------------------------------------------------------
  const live3DRef = useRef({
    ready: false,
    coherence: 0,
    plv: 0,
    bpmA: 0,
    bpmB: 0,
    leadLag: 0,
    antiPhase: false
  });
  live3DRef.current = {
    ready: isLiveReady,
    coherence: isLiveReady ? dyadic.crossCoherence : 0,
    plv: isLiveReady ? dyadic.plv : 0,
    bpmA: subjectABpm > 0 ? subjectABpm : 0,
    bpmB: partnerBpm > 0 ? partnerBpm : 0,
    leadLag: isLiveReady ? dyadic.leadLagSec : 0,
    antiPhase: isLiveReady && dyadic.antiPhase
  };

  const handleInit3D = ({ scene }: ThreeSceneHandles) => {
    const group = new THREE.Group();
    scene.add(group);

    const makeTorus = (core: number, emissive: number, shell: number) => {
      const g = new THREE.Group();
      const coreMat = new THREE.MeshPhysicalMaterial({
        color: core,
        emissive,
        emissiveIntensity: 0.7,
        roughness: 0.25,
        metalness: 0.4
      });
      const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 24), coreMat);
      const shellMesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.28, 24, 64),
        new THREE.MeshPhysicalMaterial({
          color: shell,
          roughness: 0.22,
          metalness: 0.25,
          transparent: true,
          opacity: 0.34,
          depthWrite: false
        })
      );
      const wire = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.29, 16, 48),
        new THREE.MeshBasicMaterial({ color: core, wireframe: true, transparent: true, opacity: 0.22 })
      );
      g.add(coreMesh, shellMesh, wire);
      g.rotation.x = Math.PI / 2.2;
      return { g, coreMesh, coreMat };
    };
    const A = makeTorus(0x06b6d4, 0x0891b2, 0x22d3ee);
    const B = makeTorus(0xf59e0b, 0xd97706, 0xfbbf24);
    group.add(A.g, B.g);

    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.6,
      transparent: true,
      opacity: 0.25
    });
    const bridgeRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.032, 14, 48), bridgeMat);
    bridgeRing.rotation.y = Math.PI / 2;
    group.add(bridgeRing);
    const syncColor = new THREE.Color(0x10b981);
    const antiColor = new THREE.Color(0xa78bfa);
    const tmpColor = new THREE.Color();

    const count = 72;
    const pGeo = new THREE.SphereGeometry(0.032, 8, 8);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xecfeff,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.65,
      roughness: 0.3
    });
    const particles = new THREE.InstancedMesh(pGeo, pMat, count);
    particles.frustumCulled = false;
    group.add(particles);

    const dummy = new THREE.Object3D();
    let smoothSep = 1.65;
    let smoothLean = 0;
    let smoothAnti = 0;
    let phaseA = 0;
    let phaseB = 0;

    return {
      onFrame: (dt: number, elapsed: number) => {
        const { ready, plv, coherence, bpmA, bpmB, leadLag, antiPhase } = live3DRef.current;
        const targetSep = ready ? 1.85 - plv * 0.92 : 1.72;
        smoothSep = THREE.MathUtils.damp(smoothSep, targetSep, 3.2, dt);
        const leanTarget = ready ? THREE.MathUtils.clamp(leadLag / 4, -1, 1) * 0.28 : 0;
        smoothLean = THREE.MathUtils.damp(smoothLean, leanTarget, 1.5, dt);
        smoothAnti = THREE.MathUtils.damp(smoothAnti, antiPhase ? 1 : 0, 1.5, dt);

        A.g.position.x = -smoothSep;
        B.g.position.x = smoothSep;
        group.rotation.z = smoothLean;
        A.coreMat.emissiveIntensity = (bpmA > 0 ? 0.7 : 0.35) + Math.max(0, smoothLean) * 1.6;
        B.coreMat.emissiveIntensity = (bpmB > 0 ? 0.7 : 0.35) + Math.max(0, -smoothLean) * 1.6;

        if (bpmA > 0) phaseA = (phaseA + dt * (bpmA / 60)) % 1;
        if (bpmB > 0) phaseB = (phaseB + dt * (bpmB / 60)) % 1;
        const beatA =
          bpmA > 0 ? 1 + Math.pow(Math.max(0, Math.sin(phaseA * Math.PI)), 4) * 0.16 : 1;
        const beatB =
          bpmB > 0 ? 1 + Math.pow(Math.max(0, Math.sin(phaseB * Math.PI)), 4) * 0.16 : 1;
        A.coreMesh.scale.setScalar(beatA);
        B.coreMesh.scale.setScalar(beatB);
        A.g.rotation.z = elapsed * 0.35;
        B.g.rotation.z = -elapsed * 0.35;

        tmpColor.copy(syncColor).lerp(antiColor, smoothAnti);
        bridgeMat.color.copy(tmpColor);
        bridgeMat.emissive.copy(tmpColor);
        bridgeMat.opacity = ready ? 0.08 + (coherence / 100) * 0.78 : 0.08;
        bridgeRing.scale.setScalar(0.65 + plv * 0.65);
        bridgeRing.rotation.x = elapsed * 0.6;

        for (let i = 0; i < count; i++) {
          const u = (i / count) * Math.PI * 2 + elapsed * (0.4 + plv * 0.55);
          const denom = 1 + Math.sin(u) * Math.sin(u);
          dummy.position.set(
            (smoothSep * 1.45 * Math.cos(u)) / denom,
            (smoothSep * 1.15 * Math.sin(u) * Math.cos(u)) / denom,
            Math.sin(u * 3 + elapsed) * 0.28
          );
          dummy.scale.setScalar(0.5 + plv * 0.6);
          dummy.updateMatrix();
          particles.setMatrixAt(i, dummy.matrix);
        }
        particles.instanceMatrix.needsUpdate = true;
      }
    };
  };

  // ---- Tri-Lens Copy -------------------------------------------------------------------
  const leadLabel = (() => {
    if (signalNoisy) {
      return isIntuitive ? 'Signal noisy' : 'SQI gate active';
    }
    if (readiness.status === 'SKEW_EXCEEDED') {
      return isIntuitive ? 'One strap paused' : `Stream skew (${readiness.skewSec} s)`;
    }
    if (readiness.status === 'STALE_A') {
      return isIntuitive ? 'Your strap paused' : 'Subject A stream stale';
    }
    if (readiness.status === 'STALE_B') {
      return isIntuitive ? 'Partner strap paused' : 'Partner B stream stale';
    }
    if (!isLiveReady) {
      return isIntuitive ? 'Listening...' : 'Warming up';
    }
    if (dyadic.antiPhase) {
      return isIntuitive ? 'Moving opposite' : 'Inverted (anti-phase)';
    }
    if (Math.abs(lagShown) < 0.5) {
      return isIntuitive ? 'Side by side' : 'Zero-lag mirror';
    }
    if (lagShown > 0) {
      return isIntuitive
        ? `You lead by ${lagShown.toFixed(1)} s`
        : `A leads by ${lagShown.toFixed(1)} s`;
    }
    return isIntuitive
      ? `Partner leads by ${Math.abs(lagShown).toFixed(1)} s`
      : `B leads by ${Math.abs(lagShown).toFixed(1)} s`;
  })();

  const coachingCue = (() => {
    if (signalNoisy) {
      return isIntuitive
        ? 'Extra movement or strap slip is adding noise. Settle both straps briefly — streaks and session logs are paused until heartbeats clear.'
        : 'Signal quality gate active (>20% beat artifacts or rejected epoch). Synchrony streaks and persistence are paused until clean NN intervals return.';
    }
    if (readiness.isStale) {
      return isIntuitive
        ? 'One heart strap paused sending beats. Sync is held until both heart streams are live together again.'
        : `Wall-clock freshness/skew gate triggered (${readiness.skewSec > 0 ? `${readiness.skewSec} s skew` : '>8 s silence'}). Synchrony resumes once both straps stream concurrently.`;
    }
    if (!isLiveReady) {
      return isIntuitive
        ? `Sit comfortably near each other and breathe gently. Gathering ~${readiness.warmupRemainingSec} more seconds of heartbeats from both of you.`
        : `Accumulating >=${DYADIC_MIN_OVERLAP_SEC} s of overlapping RR intervals from Subject A and Partner B (${readiness.overlapSec.toFixed(0)} s ready) before PLV and Welch coherence unlock.`;
    }
    if (stateShown === 'ANTI_PHASE') {
      return isIntuitive
        ? 'Your hearts are linked but moving opposite: one speeds up as the other slows. Try starting your exhale at the same moment.'
        : 'Phase-locked near 180° (negative lag correlation). Aligning exhale onset with Shared Pace typically rotates Δφ toward 0°.';
    }
    if (plvTier === 'HIGH') {
      return isIntuitive
        ? 'Your hearts are moving together smoothly. Keep the same slow, unforced breathing rhythm.'
        : `PLV ${plvShown.toFixed(2)} and ${Math.round(cohShown)}% Welch coherence indicate strong inter-heart phase alignment; a shared ~0.10 Hz cadence preserves it.`;
    }
    return isIntuitive
      ? 'Use Shared Pace to breathe out together. Matching your breathing pulls both heart rhythms into step.'
      : 'Shared paced breathing aligns respiratory sinus arrhythmia in both people, raising band-limited PLV and cross-spectral coherence.';
  })();

  const sourcePairLabel = realHardwareDyad
    ? isIntuitive
      ? 'Two live heart straps'
      : 'Dual Live BLE'
    : isSubjectALive
      ? isIntuitive
        ? 'Your strap + simulated partner'
        : 'Live A + Sim Partner'
      : partnerSource === 'BLE_HRM_B' && bleStatus === 'CONNECTED'
        ? isIntuitive
          ? 'Simulator + partner strap'
          : 'Sim A + Live BLE B'
        : isIntuitive
          ? 'Simulator + simulated partner'
          : 'Simulated Dyad';

  const subtitle = isIntuitive
    ? `${sourcePairLabel} · ${isLiveReady ? stateText : `Warming up (${readiness.warmupPct}%)`}`
    : `${sourcePairLabel} · ${isLiveReady ? `PLV ${plvShown.toFixed(2)} · ${stateText}` : `Warming up ${readiness.warmupPct}%`}`;

  const activeAudioCount = masterMuted
    ? 0
    : (audioPrefs.stereoBed ? 1 : 0) +
      (audioPrefs.stereoHeartChimes ? 1 : 0) +
      (audioPrefs.syncAlerts ? 1 : 0) +
      (audioPrefs.pacerChime ? 1 : 0);

  const audioButtonLabel = masterMuted
    ? 'Audio: Master Muted'
    : activeAudioCount === 0
      ? 'Audio: Silent'
      : activeAudioCount === 1
        ? audioPrefs.stereoBed
          ? 'Audio: Hum'
          : audioPrefs.stereoHeartChimes
            ? 'Audio: L/R Beats'
            : audioPrefs.syncAlerts
              ? 'Audio: Alert'
              : 'Audio: Exhale'
        : `Audio: ${activeAudioCount} on`;

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const panelClass = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';
  const btnClass = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
  }`;

  const bleBanner =
    partnerSource === 'BLE_HRM_B' && (bleStatus === 'RECONNECTING' || bleStatus === 'LOST') ? (
      <div
        role="status"
        className={`flex flex-wrap items-center justify-between gap-2 text-xs rounded-xl px-3 py-2 border ${
          bleStatus === 'LOST'
            ? isDarkMode
              ? 'text-rose-200 bg-rose-950/35 border-rose-500/35'
              : 'text-rose-900 bg-rose-50 border-rose-300'
            : isDarkMode
              ? 'text-amber-200 bg-amber-950/35 border-amber-500/35'
              : 'text-amber-900 bg-amber-50 border-amber-300'
        }`}
      >
        <span className="min-w-0">
          {bleStatus === 'RECONNECTING'
            ? `Partner strap signal lost. Reconnecting (try ${bleAttempt} of ${RECONNECT_DELAYS_MS.length})...`
            : 'Partner strap is out of reach. Synchrony readings are paused until it reconnects.'}
        </span>
        <span className="flex flex-wrap items-center gap-2 shrink-0">
          {bleStatus === 'LOST' && (
            <button type="button" onClick={retryReconnectNow} className="inline-flex items-center gap-1 underline font-medium">
              <RefreshCw size={12} /> Reconnect
            </button>
          )}
          <button type="button" onClick={useSimulatedPartner} className="underline font-medium">
            Use simulated partner
          </button>
        </span>
      </div>
    ) : null;

  const specLabel3D = `${isIntuitive ? 'You' : 'A'} ${subjectABpm > 0 ? Math.round(subjectABpm) : '--'} · ${
    isIntuitive ? 'Partner' : 'B'
  } ${partnerBpm > 0 ? Math.round(partnerBpm) : '--'} ${isIntuitive ? 'bpm' : 'BPM'}`;

  return (
    <ModuleWrapper
      title={{
        intuitive: 'Two Hearts in Step',
        empirical: 'Dyadic Two-Heart Synchronization Lab'
      }}
      subtitle={subtitle}
      icon={<Users className="w-4 h-4 text-emerald-400" />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'In step' : 'PLV'}
          value={isLiveReady ? plvShown.toFixed(2) : `${readiness.warmupPct}%`}
          unit={isLiveReady ? undefined : 'cal'}
          accentColor={accentHex}
        />
      }
      audioOverride={{
        active: audioPrefs.stereoBed && !masterMuted,
        onToggle: () => updateAudioPrefs({ stereoBed: !audioPrefs.stereoBed }),
        onStop: () => updateAudioPrefs({ stereoBed: false }),
        onPreempt: () => updateAudioPrefs({ stereoBed: false }),
        profileLabel: isIntuitive
          ? 'Twin-Heart Stereo Hum (144 Hz)'
          : 'Dyadic Stereo Twin-Heart Harmonic Bed (144/216 Hz)',
        tuningSummary: isLiveReady
          ? `PLV ${plvShown.toFixed(2)} · Coh ${Math.round(cohShown)}%`
          : `Warmup ${readiness.warmupPct}%`
      }}
      haloAccentHex={stateShown === 'ANTI_PHASE' ? '#a78bfa' : plvTier === 'HIGH' ? '#10b981' : '#06b6d4'}
      haloIntensity={isLiveReady ? plvShown : 0}
      coachingPrefix={leadLabel}
      coachingAccentColor={accentHex}
      coachingCue={coachingCue}
      {...props}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate Notice (shown only when connected hardware strap is noisy) */}
        {signalNoisy && isConnected && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/35 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-500" />
              <span className="font-medium leading-snug">
                {isIntuitive
                  ? 'Signal noise detected — adjust your chest straps and stay still briefly. Sync streaks and logs are paused until beats settle.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — dyadic PLV streaks, history, and persistence paused until clean NN returns.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0">
              {combinedArtifactRate > 0 ? `${Math.round(combinedArtifactRate * 100)}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Warmup Progress Strip (honest progress instead of misleading zeros) */}
        {!isLiveReady && !signalNoisy && !readiness.isStale && (
          <div className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${panelClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${heading}`}>
                {readiness.status === 'WAITING_A'
                  ? isIntuitive
                    ? 'Waiting for your heartbeat signal...'
                    : 'Waiting for Subject A RR intervals...'
                  : readiness.status === 'WAITING_B'
                    ? isIntuitive
                      ? 'Waiting for partner heartbeat signal...'
                      : 'Waiting for Partner B RR intervals...'
                    : isIntuitive
                      ? `Listening to both hearts · about ${readiness.warmupRemainingSec} s until first sync reading`
                      : `Warming up dual-heart overlap · ~${readiness.warmupRemainingSec} s until first PLV & Welch coherence`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] shrink-0 ${subtle}`}>
                A {readiness.durationASec.toFixed(0)}s · B {readiness.durationBSec.toFixed(0)}s / {DYADIC_MIN_OVERLAP_SEC}s
              </span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, readiness.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Primary Action Strip: Partner Pairing, Unified Breath Pacer & Opt-In Audio Drawer */}
        <ModuleActionStrip
          left={
            <>
              {partnerSource === 'BLE_HRM_B' ? (
                <ActionToggleButton
                  active
                  onClick={useSimulatedPartner}
                  icon={<Unplug size={13} />}
                  label={`Disconnect ${partnerDeviceName || (isIntuitive ? 'partner' : 'Partner B')}`}
                  accent="rose"
                  isDarkMode={isDarkMode}
                />
              ) : (
                <ActionToggleButton
                  onClick={connectPartnerBle}
                  icon={<Bluetooth size={13} />}
                  label={
                    bleStatus === 'CONNECTING'
                      ? isIntuitive
                        ? 'Connecting...'
                        : 'Pairing...'
                      : isIntuitive
                        ? "Connect partner's strap"
                        : 'Pair Partner B Strap'
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  disabled={bleStatus === 'CONNECTING'}
                />
              )}
              <ActionToggleButton
                active={isUnifiedPacerRunning}
                onClick={handleToggleSharedPace}
                icon={isUnifiedPacerRunning ? <Square size={11} /> : <Wind size={13} />}
                label={
                  isUnifiedPacerRunning
                    ? isIntuitive
                      ? `Stop breathing guide · ${linkedPacerUi?.label ?? ''}`
                      : `Shared Pace · ${linkedPacerUi?.label ?? 'Active'}`
                    : isIntuitive
                      ? `Breathe together (${cadenceRef.current.toFixed(1)}/m)`
                      : `Shared Pace (${cadenceRef.current.toFixed(1)}/m)`
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                title="Links directly to the app's unified central Breath Pacer (zero duplicate clocks)"
              />
            </>
          }
          right={
            <ActionToggleButton
              active={showAudioDrawer || activeAudioCount > 0}
              onClick={() => setShowAudioDrawer(v => !v)}
              icon={activeAudioCount > 0 && !masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
              label={audioButtonLabel}
              accent={masterMuted ? 'amber' : 'emerald'}
              isDarkMode={isDarkMode}
              title="Opt-in stereo audio layers — all sounds stay silent until enabled and follow Master Mute"
            />
          }
        />

        {/* Inline Cue / Audio Status Notice */}
        {cueNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              cueNotice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : isDarkMode
                  ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            }`}
          >
            <span className="leading-snug min-w-0">
              <strong className="font-semibold">{cueNotice.label}</strong>
              <span> · {cueNotice.detail}</span>
            </span>
            <button
              type="button"
              onClick={() => setCueNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Opt-In Audio Drawer (Zero surprise sounds; synced to AudioArbiter Master Mute & Master Volume) */}
        {showAudioDrawer && (
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${
              isDarkMode ? 'border-slate-800 bg-slate-900/75' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold ${heading}`}>
                  {isIntuitive ? 'Optional Sound Feedback' : 'Opt-In Dyadic Audio & Master Volume'}
                </span>
                <span className={`text-[10px] ${subtle}`}>
                  {masterMuted
                    ? 'Global Master Mute is active. Unmute the app header audio icon to play sounds.'
                    : 'All layers start silent on load and suspend cleanly when minimized or powered off.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeAudioCount > 0 && (
                  <button type="button" onClick={silenceAllAudio} className={btnClass}>
                    <VolumeX size={11} /> Silence All
                  </button>
                )}
                <button type="button" onClick={() => setShowAudioDrawer(false)} className={btnClass}>
                  Done
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  key: 'stereoBed' as const,
                  title: isIntuitive ? 'Twin-Heart Stereo Hum' : 'Stereo Harmonic Bed',
                  sound: 'Left 144 Hz · Right 216 Hz',
                  when: isIntuitive
                    ? 'Soft continuous hum that settles into pure harmony as your hearts move in step.'
                    : 'Continuous L/R sine fifth converging as PLV rises, shifting to a fourth on anti-phase.',
                  preview: () => updateAudioPrefs({ stereoBed: !audioPrefs.stereoBed }),
                  previewLabel: audioPrefs.stereoBed && !masterMuted ? 'Stop' : 'Start'
                },
                {
                  key: 'stereoHeartChimes' as const,
                  title: isIntuitive ? 'Hear Both Heartbeats' : 'L/R Heartbeat Chimes',
                  sound: 'Left ear A · Right ear B',
                  when: isIntuitive
                    ? 'Gentle heartbeat tap in your left ear and partner beat in the right.'
                    : 'Stereo-panned pulse markers (-0.78 left Subject A, +0.78 right Partner B).',
                  preview: () => {
                    if (masterMuted) {
                      flashCueNotice('Master audio muted', 'Unmute global app audio to preview chimes.', 'amber');
                      return;
                    }
                    sensoryCueEngine.playChime('heartbeat', { freqHz: 196, pan: -0.78, gainScale: 0.68, force: true });
                    window.setTimeout(() => {
                      if (!masterMutedRef.current) {
                        sensoryCueEngine.playChime('heartbeat', { freqHz: 246.94, pan: 0.78, gainScale: 0.68, force: true });
                      }
                    }, 220);
                  },
                  previewLabel: 'Hear'
                },
                {
                  key: 'syncAlerts' as const,
                  title: isIntuitive ? 'In-Step Milestone Alert' : 'Deep Sync Lock Alert',
                  sound: 'Soft chord + calm voice',
                  when: isIntuitive
                    ? 'Plays once when your hearts lock in step (at most every 45 s).'
                    : 'Triggers on settled Deep Sync (PLV >= 0.75, Coh >= 70%), rate-limited to 45 s.',
                  preview: () => {
                    if (masterMuted) {
                      flashCueNotice('Master audio muted', 'Unmute global app audio to preview alerts.', 'amber');
                      return;
                    }
                    sensoryCueEngine.playChime('lock', { freqHz: 396, gainScale: 0.55, force: true });
                    sensoryCueEngine.speak(
                      isIntuitive ? 'Your hearts are in step.' : 'Deep dyadic phase lock.',
                      { interrupt: true, force: true }
                    );
                  },
                  previewLabel: 'Hear'
                },
                {
                  key: 'pacerChime' as const,
                  title: isIntuitive ? 'Shared Exhale Bowl' : 'Unified Pacer Exhale Chime',
                  sound: 'Soft L/R singing bowl',
                  when: isIntuitive
                    ? 'Gentle cue on each shared exhale when Breath Pacer is running.'
                    : 'Fires strictly on exhale onset of the unified central Breath Pacer.',
                  preview: () => {
                    if (masterMuted) {
                      flashCueNotice('Master audio muted', 'Unmute global app audio to preview bowl.', 'amber');
                      return;
                    }
                    sensoryCueEngine.playChime('bowl', { freqHz: 174, pan: -0.62, gainScale: 0.34, force: true });
                    window.setTimeout(() => {
                      if (!masterMutedRef.current) {
                        sensoryCueEngine.playChime('bowl', { freqHz: 174, pan: 0.62, gainScale: 0.34, force: true });
                      }
                    }, 90);
                  },
                  previewLabel: 'Hear'
                }
              ].map(item => {
                const isOn = audioPrefs[item.key] && !masterMuted;
                return (
                  <div
                    key={item.key}
                    className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                      isOn
                        ? isDarkMode
                          ? 'border-emerald-500/40 bg-emerald-950/25'
                          : 'border-emerald-500/45 bg-emerald-50/60'
                        : isDarkMode
                          ? 'border-slate-800 bg-slate-950/50'
                          : 'border-slate-200 bg-slate-50/80'
                    }`}
                  >
                    <label className="flex items-start gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={isOn}
                        disabled={masterMuted}
                        onChange={e => updateAudioPrefs({ [item.key]: e.target.checked })}
                        className="mt-0.5 accent-emerald-500 disabled:opacity-40"
                      />
                      <span className="flex flex-col min-w-0">
                        <span className={`font-semibold leading-snug ${heading}`}>
                          {item.title} <span className={`font-normal ${subtle}`}>· {item.sound}</span>
                        </span>
                        <span className={`text-[10px] leading-snug ${subtle}`}>{item.when}</span>
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={item.preview}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                          : 'border-slate-300 text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <Headphones size={10} /> {item.previewLabel}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Synced Master Volume + Eyes-Closed Peripheral Halo */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${
                isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
              }`}
            >
              <ActionToggleButton
                active={cueCfg.visualPulseEnabled}
                onClick={() => sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })}
                icon={cueCfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
                label={`Visual Halo ${cueCfg.visualPulseEnabled ? 'On' : 'Off'}`}
                accent="amber"
                isDarkMode={isDarkMode}
                title="Toggle soft peripheral glow for eyes-closed practice"
              />
              <ActionRangeControl
                label="Master Volume"
                value={Math.round(cueCfg.masterVolume * 100)}
                min={0}
                max={100}
                step={5}
                valueLabel={`${Math.round(cueCfg.masterVolume * 100)}%`}
                onChange={v => sensoryCueEngine.updateConfig({ masterVolume: v / 100 })}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
            </div>
          </div>
        )}

        {/* Simulated Partner Regime Selector (only when Partner B is simulated) */}
        {partnerSource === 'SIM_COUPLED' && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
            <ActionSegmentedControl
              value={simRegime}
              onChange={selectRegime}
              options={REGIME_OPTIONS_BY_LENS[lens]}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel={isIntuitive ? 'How the simulated partner behaves' : 'Simulated partner pattern'}
            />
            <ActionRangeControl
              label={isIntuitive ? 'Pull' : 'Coupling'}
              value={couplingStrength}
              min={0}
              max={100}
              step={1}
              valueLabel={`${couplingStrength}%`}
              onChange={setCouplingStrength}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {bleBanner}
        {bleError && (
          <div
            role="alert"
            className={`text-xs font-mono border rounded-xl px-3 py-2 ${
              isDarkMode
                ? 'text-rose-200 bg-rose-950/35 border-rose-500/35'
                : 'text-rose-900 bg-rose-50 border-rose-300'
            }`}
          >
            {bleError}
          </div>
        )}

        {/* 3D Twin-Torus Field Visualization (Exploratory geometric metaphor driven by live PLV) */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[10px] font-mono">
            <span className={subtle}>
              {isIntuitive
                ? 'Live 3D visual of both heart rhythms'
                : '3D Twin-Torus Coupling Visual · Driven by Live PLV & Lead/Lag'}
            </span>
            <span className={isDarkMode ? 'text-amber-400/85' : 'text-amber-700'}>
              {isIntuitive ? 'Visual model' : 'Exploratory 3D Model'}
            </span>
          </div>
          <EyesClosedPulseFrame
            intensity={isLiveReady ? plvShown : 0}
            accentHex={stateShown === 'ANTI_PHASE' ? '#a78bfa' : '#10b981'}
            active={isLiveReady && plvShown >= 0.55}
            isDarkMode={isDarkMode}
          >
            <ThreeStage
              onInit={handleInit3D}
              cameraPosition={[0, 1.35, 5.4]}
              specLabel={specLabel3D}
              heightClass="h-60 sm:h-64"
              isMinimized={isHidden}
              isPowered={props.isPowered}
            />
          </EyesClosedPulseFrame>
        </div>

        {/* Responsive 60 fps Observatory Deck: Superfluid Dual Waves + History (left) | Phase Vector & Unified Breath Dial (right) */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_228px] gap-3 items-stretch min-w-0">
          <div
            className={`relative h-60 rounded-2xl border overflow-hidden cursor-crosshair min-w-0 ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-slate-200'
            }`}
            onPointerMove={handleWavePointer}
            onPointerLeave={() => {
              waveHoverRef.current = null;
            }}
          >
            <CanvasStage
              onDraw={drawWaveObservatory}
              maxFps={60}
              isMinimized={isHidden}
              isPowered={props.isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Both heart waves over 28 seconds and how in step you have been over 2 minutes'
                  : 'Superfluid dual-heart band-passed waves and 2-minute PLV and cross-coherence history'
              }
            />
          </div>

          <div
            className={`rounded-2xl border p-2.5 flex flex-col items-center justify-between gap-2 min-w-0 ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="w-full flex items-center justify-between gap-2 px-1 text-[10px] font-mono">
              <span className={subtle}>{isIntuitive ? 'Phase Compass' : 'Phase Vector'}</span>
              <span className={isLiveReady ? heading : subtle}>
                {isLiveReady ? `Δφ ${Math.round(dyadic.phaseDiffDeg)}°` : '--'}
              </span>
            </div>

            <div className="w-full h-40 min-w-0">
              <CanvasStage
                onDraw={drawPhaseDial}
                maxFps={60}
                isMinimized={isHidden}
                isPowered={props.isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Phase compass showing whether hearts move together or opposite, with shared breathing guide'
                    : 'Dyadic phase difference vector dial with linked unified breath pacer orb'
                }
              />
            </div>

            <div
              className={`w-full flex flex-col items-center gap-1 pt-1.5 border-t ${
                isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
              }`}
            >
              <span className={`text-[10px] font-mono text-center leading-snug ${subtle}`}>
                {isUnifiedPacerRunning
                  ? `Breath Pacer · ${linkedPacerUi?.label ?? 'Running'} (${linkedPacerUi?.metaText ?? ''})`
                  : isIntuitive
                    ? 'Breath guide off'
                    : 'Unified Breath Pacer idle'}
              </span>
              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`text-[10px] font-medium hover:underline ${
                    isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                  }`}
                >
                  {isIntuitive ? 'Open Breathing Studio' : 'Open Breath Pacer Studio'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 4 Telemetry Metrics with Explicit Provenance (NEVER labels simulated data as MEASURED) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={labels.coh}
            value={isLiveReady ? Math.round(cohShown) : '--'}
            unit={isLiveReady ? '%' : undefined}
            provenance={metricProvenance}
            sublabel={isLiveReady ? stateText : `Warmup ${readiness.warmupPct}%`}
            tooltip={
              isIntuitive
                ? 'How closely both heart-rate waves share the same rhythm over the last minute.'
                : 'Bias-corrected Welch magnitude-squared cross-spectral coherence (0.04-0.26 Hz, 3x 50%-overlap Hann segments).'
            }
            accentColor={isLiveReady && cohShown >= 70 ? '#10b981' : isDarkMode ? '#22d3ee' : '#0891b2'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.plv}
            value={isLiveReady ? plvShown.toFixed(2) : '--'}
            provenance={metricProvenance}
            sublabel={
              !isLiveReady
                ? isIntuitive
                  ? 'waiting for overlap'
                  : `need ${DYADIC_MIN_OVERLAP_SEC} s overlap`
                : isIntuitive
                  ? dyadic.antiPhase
                    ? 'opposite rhythm'
                    : 'out of 1.00'
                  : `Δφ ${Math.round(dyadic.phaseDiffDeg)}°`
            }
            tooltip={
              isIntuitive
                ? 'Measures how steadily the timing between your two heart waves stays locked (0.00 to 1.00).'
                : 'Band-limited analytic (Hilbert) Phase-Locking Value across the interior of the 64 s shared-clock window.'
            }
            accentColor={
              !isLiveReady
                ? undefined
                : dyadic.antiPhase
                  ? '#a78bfa'
                  : plvTier === 'HIGH'
                    ? '#f59e0b'
                    : undefined
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.lag}
            value={isLiveReady ? `${lagShown > 0 ? '+' : ''}${lagShown.toFixed(1)}` : '--'}
            unit={isLiveReady ? 's' : undefined}
            provenance={metricProvenance}
            sublabel={leadLabel}
            tooltip={
              isIntuitive
                ? 'Shows whose heart rhythm shifts first when both waves move together.'
                : 'Peak normalized cross-correlation lag within +/-4 s (+ means Subject A leads Partner B).'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.hr}
            value={`${subjectABpm > 0 ? Math.round(subjectABpm) : '--'} / ${partnerBpm > 0 ? Math.round(partnerBpm) : '--'}`}
            unit={isIntuitive ? 'beats/min' : 'BPM'}
            provenance={metricProvenance}
            sublabel={sourcePairLabel}
            tooltip={
              isIntuitive
                ? 'Live heart rate for you (left) and your partner (right).'
                : 'Instantaneous heart rate for Subject A / Partner B. Marked Measured only when both straps are live hardware.'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Inline Interaction Context Tagging (Tri-Lens Parity) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
            isDarkMode ? 'bg-slate-950/50 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="space-y-0.5 min-w-[min(210px,100%)] flex-1">
            <div className={`text-[10px] font-mono uppercase tracking-wider ${subtle}`}>
              {isIntuitive ? 'What are you doing together?' : 'Interaction Context Tag'}
            </div>
            <div className={`text-[11px] leading-snug ${subtle}`}>
              {CONTEXT_DESC_BY_LENS[lens][dyadicContext]}
            </div>
          </div>
          <ActionSegmentedControl<DyadicContextTag>
            ariaLabel="Interaction context tag"
            value={dyadicContext}
            onChange={handleSetDyadicContext}
            accent="cyan"
            isDarkMode={isDarkMode}
            options={CONTEXT_OPTIONS_BY_LENS[lens]}
          />
        </div>

        {/* Session Summary & Real-Hardware-Only Persistence Footer */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
            isDarkMode ? 'border-slate-800 text-slate-300 bg-slate-950/35' : 'border-slate-200 text-slate-700 bg-white'
          }`}
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-mono tabular-nums leading-snug">
              {isIntuitive ? 'Together' : 'Session'} {fmtMmSs(sessionView.readySec)} ·{' '}
              {isIntuitive ? 'in step' : 'Deep Sync'} {fmtMmSs(sessionView.deepSec)} ·{' '}
              {isIntuitive ? 'average' : 'mean PLV'}{' '}
              {sessionView.samples > 0 ? sessionView.meanPlv.toFixed(2) : '--'}
            </span>
            {records.bestDeepStreakSec > 0 && (
              <span className={`text-[10px] font-mono tabular-nums ${subtle}`}>
                {isIntuitive ? 'Live dual-strap bests' : 'Real Dual-BLE Records'}: streak{' '}
                {fmtMmSs(records.bestDeepStreakSec)} · mean PLV {records.bestMeanPlv.toFixed(2)} · total{' '}
                {fmtMmSs(records.totalDeepSyncSec)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <ActionToggleButton
              onClick={saveSession}
              icon={<Save size={13} />}
              label={
                savedAt
                  ? isIntuitive
                    ? 'Saved'
                    : 'Saved to Memory'
                  : !realHardwareDyad
                    ? isIntuitive
                      ? 'Two Live Straps Only'
                      : 'Dual Live BLE Only'
                    : isIntuitive
                      ? 'Save this session'
                      : 'Save to Coherence Memory'
              }
              accent="emerald"
              active={Boolean(savedAt)}
              disabled={!canSave}
              isDarkMode={isDarkMode}
              title={
                !realHardwareDyad
                  ? 'Persistence is strictly blocked for simulated partners, simulator runs, or disconnected straps. Connect two live BLE heart straps to log.'
                  : signalNoisy
                    ? 'Wait for beat artifacts to settle below 20% before logging.'
                    : canSave
                      ? isIntuitive
                        ? 'Save this dual-strap session to your local log'
                        : 'Log this verified dual-BLE dyad session (tagged Dyadic)'
                      : 'Available after 1 minute of clean dual-strap readings'
              }
            />
            <ActionToggleButton
              onClick={resetSession}
              icon={<RotateCcw size={13} />}
              label={isIntuitive ? 'Reset' : 'New Session'}
              isDarkMode={isDarkMode}
            />
          </div>
        </div>

        <DualLensPanel
          laymanTitle="Are our hearts in step?"
          laymanBody="When two people sit close and breathe together, their heart rhythms can start rising and falling at the same time. This lab reads both heartbeats and shows how closely they move together, who is leading, and when they move in opposite directions."
          laymanTakeaway="Breathing out together with the shared pacer is the simplest way to bring two heart rhythms into step."
          classicalTitle="Interpersonal Cross-Spectral HRV & Phase-Locking Value (PLV)"
          classicalBody="Both RR tachograms are placed on a shared wall-clock time base and resampled to 2 Hz over a 64 s window, linearly detrended and band-limited to 0.04-0.26 Hz. PLV is computed from the band-limited analytic (Hilbert) phases; coherence is Welch-averaged magnitude-squared coherence (3 x 50%-overlap Hann segments, bias-corrected); lead/lag is the peak of the normalized cross-correlation (+/-4 s), with inverted coupling reported as anti-phase. Freshness (>8 s), skew (>6 s), and SQI (>20% beat artifacts) gate streaks and real-hardware-only persistence."
          classicalFormula="PLV = (1/N) |Σ exp(i(φ_A[n] − φ_B[n]))| · C_AB(f) = |⟨S_AB⟩|² / (⟨S_AA⟩⟨S_BB⟩)"
          frontierTitle="Interpersonal Toroidal Field Interference & Bio-Entrainment"
          frontierBody="HeartMath and Palantzas & Anagnostouli (2026) investigate how two nearby hearts' electromagnetic and acoustic rhythms interact during empathetic connection, visualized here as an exploratory twin-torus field merging into a vesica bridge as PLV approaches 1.0, tilting toward whichever heart leads, and shifting violet under anti-phase (destructive) locking."
          frontierCitation="McCraty (HeartMath) The Energetic Heart · Palantzas & Anagnostouli (Sensors 2026, PMC12986840)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
