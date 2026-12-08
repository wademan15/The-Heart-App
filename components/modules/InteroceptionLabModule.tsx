import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  HeartPulse,
  Play,
  Square,
  Check,
  Keyboard,
  RotateCcw,
  Download,
  Sparkles,
  AlertTriangle,
  Volume2,
  VolumeX,
  Wind,
  ExternalLink,
  Eye,
  EyeOff,
  ChevronDown
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import {
  DualLensPanel,
  MetricReadout,
  MetricProvenance,
  ScienceLens,
  useLens
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { audioArbiter } from '../../services/audioArbiter';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { interoceptionAudio } from '../../services/interoception_labAudio';
import {
  InteroTab,
  MaiaScores,
  SchandryPhase,
  SchandryTrial,
  TrialTrendPoint,
  WhiteheadPhase,
  WhiteheadTrial,
  buildTrialTrendPoints,
  computeExhaleVsInhaleComparison,
  computeMaiaCalibration,
  computeSchandryAccuracy,
  computeCompensatedWhiteheadSchedule,
  computeWhiteheadDelayPlan,
  computeWhiteheadSdt,
  countNewRrAdditions,
  evaluateInteroPersistenceGuard,
  evaluateInteroSqi,
  evaluateRespiratoryGate,
  filterPersistableTrials,
  summarizeSchandryTrials
} from '../../services/interoception_labDsp';
import type { BreathPhase, DiagnosticsMetrics } from '../../types';

export type { SchandryTrial, WhiteheadTrial };

interface StoredInteroData {
  schandry: SchandryTrial[];
  whitehead: WhiteheadTrial[];
}

/** Opt-in local audio layers — ALL start OFF on mount so zero sound ever plays unexpectedly. */
interface InteroAudioPrefs {
  whiteheadTones: boolean;
  protocolChimes: boolean;
  spokenGuide: boolean;
}

const DEFAULT_AUDIO_PREFS: InteroAudioPrefs = {
  whiteheadTones: false,
  protocolChimes: false,
  spokenGuide: false
};

interface ProtocolNotice {
  text: string;
  tone: 'amber' | 'rose' | 'emerald' | 'cyan';
}

interface InteroceptionLabModuleProps {
  id: string;
  index: number;
  bpm: number;
  lastBeatTime: number;
  coherenceScore: number;
  diagnostics?: DiagnosticsMetrics;
  isSimulating?: boolean;
  isConnected?: boolean;
  pmdEcgActive?: boolean;
  rrIntervals?: number[];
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

const STORAGE_KEY = 'bio_interoception_trials_v1';
const MAIA_STORAGE_KEY = 'bio_maia_lite_v1';
const MAX_SCHANDRY = 20;
const MAX_WHITEHEAD = 30;
const SCHANDRY_PREP_MS = 3000;
const EXHALE_GATE_TIMEOUT_MS = 16000;
const WHITEHEAD_SPEAK_BUFFER_MS = 2500;
const SIGNAL_STALE_MS = 8000;
const WARMUP_BEATS_REQUIRED = 5;

/** Unbiased independent binary draw via Web Crypto (no forced alternation that leaks trial order). */
function cryptoCoin(): boolean {
  try {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return (buf[0] & 1) === 1;
    }
  } catch {
    // Fallback below
  }
  return Math.random() < 0.5;
}

function loadStoredIntero(): StoredInteroData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { schandry: [], whitehead: [] };
    const parsed = JSON.parse(raw);
    const schandry: SchandryTrial[] = Array.isArray(parsed?.schandry)
      ? filterPersistableTrials<SchandryTrial>(
          parsed.schandry
            .filter(
              (t: any): t is SchandryTrial =>
                t &&
                typeof t.id === 'number' &&
                typeof t.actualBeats === 'number' &&
                typeof t.countedBeats === 'number' &&
                typeof t.accuracy === 'number'
            )
            .map(
              (t: SchandryTrial): SchandryTrial => ({
                ...t,
                biasBeats:
                  typeof t.biasBeats === 'number' ? t.biasBeats : t.countedBeats - t.actualBeats,
                meanCoherence: typeof t.meanCoherence === 'number' ? t.meanCoherence : 0,
                timestamp: typeof t.timestamp === 'number' ? t.timestamp : t.id,
                origin: 'HARDWARE'
              })
            )
        ).slice(0, MAX_SCHANDRY)
      : [];
    const whitehead: WhiteheadTrial[] = Array.isArray(parsed?.whitehead)
      ? filterPersistableTrials<WhiteheadTrial>(
          parsed.whitehead
            .filter(
              (t: any): t is WhiteheadTrial =>
                t &&
                typeof t.id === 'number' &&
                (t.condition === 'SYNC_200' || t.condition === 'DELAY_500') &&
                (t.response === 'SYNC_200' || t.response === 'DELAY_500')
            )
            .map(
              (t: WhiteheadTrial): WhiteheadTrial => ({
                ...t,
                delayMs:
                  typeof t.delayMs === 'number'
                    ? t.delayMs
                    : t.condition === 'SYNC_200'
                      ? 200
                      : 500,
                meanCoherence: typeof t.meanCoherence === 'number' ? t.meanCoherence : 0,
                timestamp: typeof t.timestamp === 'number' ? t.timestamp : t.id,
                origin: 'HARDWARE'
              })
            )
        ).slice(0, MAX_WHITEHEAD)
      : [];
    return { schandry, whitehead };
  } catch {
    return { schandry: [], whitehead: [] };
  }
}

function saveStoredIntero(data: StoredInteroData): void {
  try {
    const cleanSchandry = filterPersistableTrials(data.schandry).slice(0, MAX_SCHANDRY);
    const cleanWhitehead = filterPersistableTrials(data.whitehead).slice(0, MAX_WHITEHEAD);
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schandry: cleanSchandry,
        whitehead: cleanWhitehead
      })
    );
  } catch {
    // Ignore storage quota / private mode
  }
}

function loadStoredMaia(): MaiaScores {
  try {
    const raw = window.localStorage.getItem(MAIA_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        noticing: Math.max(1, Math.min(5, Number(p.noticing) || 3)),
        attention: Math.max(1, Math.min(5, Number(p.attention) || 3)),
        trusting: Math.max(1, Math.min(5, Number(p.trusting) || 3))
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { noticing: 3, attention: 3, trusting: 3 };
}

function saveStoredMaia(scores: MaiaScores): void {
  try {
    window.localStorage.setItem(MAIA_STORAGE_KEY, JSON.stringify(scores));
  } catch {
    // Ignore storage errors
  }
}

interface LensCopy {
  title: string;
  subtitle: string;
  schandryTab: string;
  whiteheadTab: string;
  coachingPrefix: string;
  exhaleToggle: string;
  schandryMetric: string;
  whiteheadMetric: string;
  sdtMetric: string;
  coherenceMetric: string;
  maiaHeading: string;
  maiaSubtitle: string;
  maiaMfLabel: string;
  maiaCompareLabel: string;
  headerSchLabel: string;
  headerWhLabel: string;
}

const LENS_COPY: Record<ScienceLens, LensCopy> = {
  INTUITIVE: {
    title: 'Can You Feel Your Own Heartbeat?',
    subtitle: 'Train how clearly you sense your pulse from the inside without checking your wrist',
    schandryTab: 'Silent Beat Count',
    whiteheadTab: 'Sync or Delayed?',
    coachingPrefix: 'Inner Radar',
    exhaleToggle: 'Exhale Focus',
    schandryMetric: 'Pulse Accuracy',
    whiteheadMetric: 'Sync Score',
    sdtMetric: 'Clarity Score',
    coherenceMetric: 'Calm Level',
    maiaHeading: 'Mental Quietness & Body Confidence',
    maiaSubtitle:
      'Rate how clearly you feel your body today and compare your confidence with your actual pulse-counting score.',
    maiaMfLabel: 'Quiet Focus',
    maiaCompareLabel: 'Confidence vs. Actual',
    headerSchLabel: 'Pulse',
    headerWhLabel: 'Sync'
  },
  CLASSICAL: {
    title: 'Interoception & Heartbeat-Evoked Potential (HEP) Lab',
    subtitle: 'Schandry Counting Task · Whitehead R+200 ms vs. R+500 ms Discrimination',
    schandryTab: 'Schandry Counting',
    whiteheadTab: 'Whitehead Sync / Delay',
    coachingPrefix: 'Interoceptive Signal',
    exhaleToggle: 'Exhale-Gated HEP',
    schandryMetric: 'Schandry IAcc',
    whiteheadMetric: 'Whitehead Acc',
    sdtMetric: "Sensitivity d'",
    coherenceMetric: 'Context Coherence',
    maiaHeading: 'Mid-Frequency Attentional Effort (0.08-0.15 Hz) & MAIA-Lite Sensibility',
    maiaSubtitle:
      'MF band power drops inversely with mental workload; compare subjective MAIA-lite sensibility against empirical Schandry IAcc.',
    maiaMfLabel: 'MF Share',
    maiaCompareLabel: 'Sensibility vs. IAcc',
    headerSchLabel: 'IAcc',
    headerWhLabel: "d'"
  },
  FRONTIER: {
    title: 'Cardio-Insular Afferent & HEP Gating Lab',
    subtitle: 'Vagal-Afferent Predictive Precision · Exhalation-Gated Cortical HEP Channel',
    schandryTab: 'Afferent Count Window',
    whiteheadTab: 'Systolic-Phase Lock',
    coachingPrefix: 'Afferent Channel',
    exhaleToggle: 'Exhale HEP Gate',
    schandryMetric: 'Cardio-Insular IAcc',
    whiteheadMetric: 'Phase Discrimination',
    sdtMetric: "Afferent Precision d'",
    coherenceMetric: 'Channel Quietness',
    maiaHeading: 'Attentional Bandwidth (0.08-0.15 Hz) & Metacognitive Calibration',
    maiaSubtitle:
      'Compares top-down interoceptive prior confidence (MAIA-lite) against bottom-up systolic afferent reception (IAcc).',
    maiaMfLabel: 'MF Bandwidth',
    maiaCompareLabel: 'Prior vs. Afferent',
    headerSchLabel: 'IAcc',
    headerWhLabel: "d'"
  }
};

export const InteroceptionLabModule: React.FC<InteroceptionLabModuleProps> = ({
  id,
  index,
  bpm,
  lastBeatTime,
  coherenceScore,
  diagnostics,
  isSimulating = false,
  isConnected,
  pmdEcgActive,
  rrIntervals,
  epochRejected,
  artifactRate,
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
  const { lens, isIntuitive } = useLens();
  const copy = LENS_COPY[lens] ?? LENS_COPY.CLASSICAL;
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  // --- LIVE SIGNAL FRESHNESS, WARMUP, SQI & HARDWARE CONNECTION ---
  const [warmupBeats, setWarmupBeats] = useState<number>(0);
  const [isSignalFresh, setIsSignalFresh] = useState<boolean>(false);
  const warmupBeatsRef = useRef<number>(0);
  const lastSignalMsRef = useRef<number>(0);
  const lastBeatPerfRef = useRef<number>(0);

  const effectivePmdEcgActive = Boolean(pmdEcgActive ?? diagnostics?.pmdEcgActive);
  const whiteheadTimingValid = Boolean(effectivePmdEcgActive || isSimulating);

  const effectiveIsConnected = useMemo(() => {
    if (typeof isConnected === 'boolean') return isConnected;
    const src = diagnostics?.telemetry?.source;
    if (src === 'POLAR_H10_PMD' || src === 'BLE_HRM') return true;
    if (src === 'IDLE' || src === 'SIMULATOR') return false;
    return !isSimulating && (effectivePmdEcgActive || (bpm > 0 && isSignalFresh));
  }, [isConnected, diagnostics?.telemetry?.source, isSimulating, effectivePmdEcgActive, bpm, isSignalFresh]);

  const sqi = useMemo(
    () =>
      evaluateInteroSqi({
        epochRejected,
        artifactRate,
        sanitizerReport: diagnostics?.sanitizerReport
      }),
    [epochRejected, artifactRate, diagnostics?.sanitizerReport]
  );

  const hasLiveSignal = Boolean(isSignalFresh && bpm > 0);
  const isLiveWarm = hasLiveSignal && warmupBeats >= WARMUP_BEATS_REQUIRED;
  const delayPlan = useMemo(() => computeWhiteheadDelayPlan(bpm), [bpm]);

  // --- UNIFIED BREATH PACER LINKAGE & AUTHORITATIVE EXHALE GATE ---
  const [exhaleGatedFocus, setExhaleGatedFocus] = useState<boolean>(false);
  const dockedBreath = useDockedBreathSnapshot();

  const respGate = useMemo(
    () =>
      evaluateRespiratoryGate({
        exhaleGatedEnabled: exhaleGatedFocus,
        dockedBreath,
        isPacerRunning,
        pacerPhase: pacerState?.phase ?? null,
        arxRespSplit: diagnostics?.arxRespSplit ?? null
      }),
    [exhaleGatedFocus, dockedBreath, isPacerRunning, pacerState?.phase, diagnostics?.arxRespSplit]
  );

  const liveRespRateLabel = useMemo(() => {
    if (dockedBreath?.isRunning && typeof dockedBreath.rateBpm === 'number' && dockedBreath.rateBpm > 0) {
      return `${dockedBreath.rateBpm.toFixed(1)} /min (Pacer)`;
    }
    if (typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 0) {
      return `${chestRespBpm.toFixed(1)} /min (Chest ACC)`;
    }
    if (typeof diagnostics?.mechRespRate === 'number' && diagnostics.mechRespRate > 0) {
      return `${diagnostics.mechRespRate.toFixed(1)} /min (ACC)`;
    }
    return null;
  }, [dockedBreath?.isRunning, dockedBreath?.rateBpm, chestRespBpm, diagnostics?.mechRespRate]);

  // --- OPT-IN AUDIO STATE & AUDIO ARBITER MUTE SYNC ---
  const [audioPrefs, setAudioPrefs] = useState<InteroAudioPrefs>({ ...DEFAULT_AUDIO_PREFS });
  const [showAudioDrawer, setShowAudioDrawer] = useState<boolean>(false);
  const [showVoiceStudio, setShowVoiceStudio] = useState<boolean>(false);
  const [sensoryCfg, setSensoryCfg] = useState<SensoryCueConfig>(() =>
    sensoryCueEngine.getConfig()
  );
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [protocolNotice, setProtocolNotice] = useState<ProtocolNotice | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => sensoryCueEngine.subscribe(setSensoryCfg), []);

  const flashNotice = useCallback((text: string, tone: ProtocolNotice['tone'] = 'amber') => {
    setProtocolNotice({ text, tone });
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setProtocolNotice(null);
    }, 6500);
  }, []);

  // --- PROTOCOL STATE ---
  const [tab, setTab] = useState<InteroTab>('SCHANDRY');
  const [windowSec, setWindowSec] = useState<25 | 35 | 45>(25);
  const [schandryPhase, setSchandryPhase] = useState<SchandryPhase>('IDLE');
  const [countedInput, setCountedInput] = useState<string>('');
  const [lastSchandryFeedback, setLastSchandryFeedback] = useState<SchandryTrial | null>(null);
  const [waitingExhaleGate, setWaitingExhaleGate] = useState<boolean>(false);

  const [whPhase, setWhPhase] = useState<WhiteheadPhase>('IDLE');
  const [whTonesPlayed, setWhTonesPlayed] = useState<number>(0);
  const [whAwaitingSpeech, setWhAwaitingSpeech] = useState<boolean>(false);
  const [lastWhFeedback, setLastWhFeedback] = useState<WhiteheadTrial | null>(null);

  // --- REAL-HARDWARE PERSISTED HISTORY VS ISOLATED SESSION/DEMO HISTORY ---
  const initialStored = useMemo(() => loadStoredIntero(), []);
  const [realSchandryTrials, setRealSchandryTrials] = useState<SchandryTrial[]>(
    initialStored.schandry
  );
  const [realWhTrials, setRealWhTrials] = useState<WhiteheadTrial[]>(initialStored.whitehead);
  const [demoSchandryTrials, setDemoSchandryTrials] = useState<SchandryTrial[]>([]);
  const [demoWhTrials, setDemoWhTrials] = useState<WhiteheadTrial[]>([]);

  // Active trial view strictly isolates Simulator/Disconnected runs from persisted real baselines
  const isDemoSession = isSimulating || !effectiveIsConnected;
  const activeSchandryTrials = isDemoSession ? demoSchandryTrials : realSchandryTrials;
  const activeWhTrials = isDemoSession ? demoWhTrials : realWhTrials;

  // --- MAIA-LITE SENSIBILITY (REAL-HARDWARE-ONLY PERSISTENCE) ---
  const [maiaScores, setMaiaScores] = useState<MaiaScores>(() => loadStoredMaia());
  const [maiaSessionOnlyNote, setMaiaSessionOnlyNote] = useState<boolean>(false);

  const canPersistBaseline = !isSimulating && effectiveIsConnected;
  useEffect(() => {
    if (canPersistBaseline && maiaSessionOnlyNote) {
      setMaiaSessionOnlyNote(false);
    }
  }, [canPersistBaseline, maiaSessionOnlyNote]);

  const updateMaia = useCallback(
    (field: keyof MaiaScores, val: number) => {
      const clamped = Math.max(1, Math.min(5, Math.round(val)));
      setMaiaScores(prev => {
        const next = { ...prev, [field]: clamped };
        if (!isSimulating && effectiveIsConnected) {
          saveStoredMaia(next);
          setMaiaSessionOnlyNote(false);
        } else {
          setMaiaSessionOnlyNote(true);
        }
        return next;
      });
    },
    [isSimulating, effectiveIsConnected]
  );

  // --- REFS FOR LEAK-FREE TIMING & ZERO-ALLOC 60 FPS DRAW ---
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const effectiveIsConnectedRef = useRef(effectiveIsConnected);
  effectiveIsConnectedRef.current = effectiveIsConnected;
  const isHiddenRef = useRef(isHidden);
  isHiddenRef.current = isHidden;
  const isPoweredRef = useRef(isPowered);
  isPoweredRef.current = isPowered;
  const sqiDegradedRef = useRef(sqi.isDegraded);
  sqiDegradedRef.current = sqi.isDegraded;
  const hasLiveSignalRef = useRef(hasLiveSignal);
  hasLiveSignalRef.current = hasLiveSignal;

  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const exhaleGatedFocusRef = useRef(exhaleGatedFocus);
  exhaleGatedFocusRef.current = exhaleGatedFocus;
  const respGateRef = useRef(respGate);
  respGateRef.current = respGate;
  const latestBpmRef = useRef(bpm);
  latestBpmRef.current = bpm;
  const latestCoherenceRef = useRef(coherenceScore);
  latestCoherenceRef.current = coherenceScore;
  const rrIntervalsRef = useRef<number[] | undefined>(rrIntervals);
  rrIntervalsRef.current = rrIntervals;
  const diagnosticsRef = useRef<DiagnosticsMetrics | undefined>(diagnostics);
  diagnosticsRef.current = diagnostics;
  const lastBeatTimeRef = useRef(lastBeatTime);
  lastBeatTimeRef.current = lastBeatTime;

  const schandryPhaseRef = useRef<SchandryPhase>(schandryPhase);
  schandryPhaseRef.current = schandryPhase;
  const whPhaseRef = useRef<WhiteheadPhase>(whPhase);
  whPhaseRef.current = whPhase;
  const realSchandryRef = useRef(realSchandryTrials);
  realSchandryRef.current = realSchandryTrials;
  const realWhRef = useRef(realWhTrials);
  realWhRef.current = realWhTrials;

  const actualBeatsRef = useRef<number>(0);
  const rrBeatCountRef = useRef<number>(0);
  const pmdBeatCountRef = useRef<number>(0);
  const packetBeatCountRef = useRef<number>(0);
  const prevRrTailRef = useRef<number[]>([]);
  const prevRrLenRef = useRef<number>(0);
  const prevRrSnapshotMsRef = useRef<number>(0);
  const lastPmdRPeakMsRef = useRef<number>(0);
  const lastRecordedBeatTsRef = useRef<number>(0);
  const coherenceSamplesRef = useRef<number[]>([]);
  const exhaleBeatsRef = useRef<number>(0);
  const totalPhaseBeatsRef = useRef<number>(0);
  const trialExhaleGateRequiredRef = useRef<boolean>(false);
  const trialActuallyExhaleGatedRef = useRef<boolean>(false);
  const sqiDegradedDuringTrialRef = useRef<boolean>(false);

  const schandryPrepTimeoutRef = useRef<number | null>(null);
  const schandryExhalePollRef = useRef<number | null>(null);
  const whConditionRef = useRef<'SYNC_200' | 'DELAY_500'>('SYNC_200');
  const whDelayMsRef = useRef<number>(200);
  const whTonesRef = useRef<number>(0);
  const whReadyToFireRef = useRef<boolean>(false);
  const whPromptTimeoutRef = useRef<number | null>(null);
  const whSpeechTimerRef = useRef<number | null>(null);
  const whSpeechUnsubRef = useRef<(() => void) | null>(null);

  const clearPendingTimeouts = useCallback(() => {
    if (schandryPrepTimeoutRef.current !== null) {
      window.clearTimeout(schandryPrepTimeoutRef.current);
      schandryPrepTimeoutRef.current = null;
    }
    if (schandryExhalePollRef.current !== null) {
      window.clearInterval(schandryExhalePollRef.current);
      schandryExhalePollRef.current = null;
    }
    if (whPromptTimeoutRef.current !== null) {
      window.clearTimeout(whPromptTimeoutRef.current);
      whPromptTimeoutRef.current = null;
    }
    if (whSpeechTimerRef.current !== null) {
      window.clearTimeout(whSpeechTimerRef.current);
      whSpeechTimerRef.current = null;
    }
    if (whSpeechUnsubRef.current !== null) {
      whSpeechUnsubRef.current();
      whSpeechUnsubRef.current = null;
    }
    whReadyToFireRef.current = false;
    setWhAwaitingSpeech(false);
    setWaitingExhaleGate(false);
  }, []);

  const cancelActiveProtocol = useCallback(() => {
    clearPendingTimeouts();
    trialExhaleGateRequiredRef.current = false;
    trialActuallyExhaleGatedRef.current = false;
    sqiDegradedDuringTrialRef.current = false;
    setSchandryPhase('IDLE');
    setWhPhase('IDLE');
    setWhTonesPlayed(0);
    sensoryCueEngine.cancelSpeech();
    interoceptionAudio.stop();
  }, [clearPendingTimeouts]);

  // --- AUDIO HELPERS (OPT-IN, MUTE-SAFE, VISIBILITY-SAFE) ---
  const speakIfOptedIn = useCallback((text: string) => {
    if (
      !audioPrefsRef.current.spokenGuide ||
      audioArbiter.isMuted() ||
      isHiddenRef.current ||
      !isPoweredRef.current
    ) {
      return false;
    }
    sensoryCueEngine.speak(text, { interrupt: true, force: true });
    return true;
  }, []);

  const playChimeIfOptedIn = useCallback((kind: 'open' | 'close' | 'hit' | 'miss' | 'lock') => {
    if (
      !audioPrefsRef.current.protocolChimes ||
      audioArbiter.isMuted() ||
      isHiddenRef.current ||
      !isPoweredRef.current
    ) {
      return false;
    }
    return interoceptionAudio.playChime(kind);
  }, []);

  const updateAudioPrefs = useCallback(
    (patch: Partial<InteroAudioPrefs>) => {
      const enablingAny =
        patch.whiteheadTones === true ||
        patch.protocolChimes === true ||
        patch.spokenGuide === true;
      if (enablingAny && audioArbiter.isMuted()) {
        flashNotice(
          'Global app audio is muted — unmute app audio in the top bar before enabling Interoception audio.',
          'amber'
        );
        return;
      }
      setAudioPrefs(prev => {
        const next = { ...prev, ...patch };
        audioPrefsRef.current = next;
        if (!next.spokenGuide) {
          sensoryCueEngine.cancelSpeech();
        }
        if (!next.whiteheadTones && !next.protocolChimes) {
          interoceptionAudio.stop();
        }
        return next;
      });
    },
    [flashNotice]
  );

  const muteAllLocalAudio = useCallback(() => {
    sensoryCueEngine.cancelSpeech();
    interoceptionAudio.stop();
    setAudioPrefs({ ...DEFAULT_AUDIO_PREFS });
    audioPrefsRef.current = { ...DEFAULT_AUDIO_PREFS };
    if (whPhaseRef.current === 'LISTENING') {
      cancelActiveProtocol();
      flashNotice('Whitehead listening trial stopped because local audio was turned off.', 'amber');
    }
  }, [cancelActiveProtocol, flashNotice]);

  // Sync with AudioArbiter global master mute & preemption (zero UI desync)
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setIsMasterMuted(muted);
      if (muted) {
        sensoryCueEngine.cancelSpeech();
        interoceptionAudio.stop();
        if (whPhaseRef.current === 'LISTENING') {
          cancelActiveProtocol();
          flashNotice(
            'Whitehead trial cancelled — global master audio was muted.',
            'amber'
          );
        }
      }
    });

    const unsubPreempt = interoceptionAudio.subscribePreempt(reason => {
      if (reason === 'PREEMPTED' && whPhaseRef.current === 'LISTENING') {
        cancelActiveProtocol();
        flashNotice(
          'Whitehead trial paused — another instrument claimed the audio synth channel.',
          'amber'
        );
      }
    });

    return () => {
      unsubMute();
      unsubPreempt();
    };
  }, [cancelActiveProtocol, flashNotice]);

  // Pause / clean up when hidden (minimized outside Focus Theater), powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      clearPendingTimeouts();
      if (schandryPhaseRef.current !== 'IDLE') setSchandryPhase('IDLE');
      if (whPhaseRef.current !== 'IDLE') {
        setWhPhase('IDLE');
        setWhTonesPlayed(0);
      }
      sensoryCueEngine.cancelSpeech();
      interoceptionAudio.stop();
    }
  }, [isHidden, isPowered, clearPendingTimeouts]);

  useEffect(() => {
    return () => {
      clearPendingTimeouts();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      sensoryCueEngine.cancelSpeech();
      interoceptionAudio.stop();
    };
  }, [clearPendingTimeouts]);

  // Track SQI degradation occurring during any active trial
  useEffect(() => {
    if (
      sqi.isDegraded &&
      (schandryPhase === 'COUNTING' || whPhase === 'LISTENING')
    ) {
      sqiDegradedDuringTrialRef.current = true;
    }
  }, [sqi.isDegraded, schandryPhase, whPhase]);

  // 1 Hz signal freshness monitor (strictly paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const checkFreshness = () => {
      const now = performance.now();
      const fresh = lastSignalMsRef.current > 0 && now - lastSignalMsRef.current < SIGNAL_STALE_MS;
      setIsSignalFresh(prev => (prev === fresh ? prev : fresh));
      if (!fresh && warmupBeatsRef.current > 0) {
        warmupBeatsRef.current = 0;
        setWarmupBeats(0);
      }
    };
    checkFreshness();
    const timer = window.setInterval(checkFreshness, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered]);

  // Empty-buffer reset & cumulative RR beat counter during Schandry COUNTING
  useEffect(() => {
    if (!rrIntervals || rrIntervals.length === 0) {
      prevRrTailRef.current = [];
      prevRrLenRef.current = 0;
      prevRrSnapshotMsRef.current = 0;
      if (bpm <= 0) {
        lastBeatPerfRef.current = 0;
        lastRecordedBeatTsRef.current = 0;
        lastPmdRPeakMsRef.current = 0;
        lastSignalMsRef.current = 0;
        warmupBeatsRef.current = 0;
        setWarmupBeats(0);
        setIsSignalFresh(false);
      }
      return;
    }
    if (isHidden || !isPowered) return;

    const now = performance.now();
    const { added, reset } = countNewRrAdditions(
      prevRrTailRef.current,
      prevRrLenRef.current,
      rrIntervals,
      Math.max(0, now - prevRrSnapshotMsRef.current)
    );

    if (reset) {
      warmupBeatsRef.current = Math.min(WARMUP_BEATS_REQUIRED, rrIntervals.length);
      setWarmupBeats(warmupBeatsRef.current);
    } else if (added > 0) {
      lastSignalMsRef.current = now;
      setIsSignalFresh(true);
      const nextWarm = Math.min(WARMUP_BEATS_REQUIRED, warmupBeatsRef.current + added);
      if (nextWarm !== warmupBeatsRef.current) {
        warmupBeatsRef.current = nextWarm;
        setWarmupBeats(nextWarm);
      }
    } else if (prevRrLenRef.current === 0 && rrIntervals.length > 0 && bpm > 0) {
      lastSignalMsRef.current = now;
      setIsSignalFresh(true);
      const initialWarm = Math.min(WARMUP_BEATS_REQUIRED, rrIntervals.length);
      warmupBeatsRef.current = initialWarm;
      setWarmupBeats(initialWarm);
    }

    if (schandryPhaseRef.current === 'COUNTING' && added > 0) {
      rrBeatCountRef.current += added;
      if (respGateRef.current.hasBreathSource) {
        totalPhaseBeatsRef.current += added;
        if (respGateRef.current.isExhaleWindow) exhaleBeatsRef.current += added;
      }
    }

    prevRrTailRef.current = rrIntervals.slice(-16);
    prevRrLenRef.current = rrIntervals.length;
    prevRrSnapshotMsRef.current = now;
  }, [rrIntervals, bpm, isHidden, isPowered]);

  // Secondary exact R-peak beat counter when PMD hardware ECG R-peak timestamps advance
  const pmdRPeakMs = diagnostics?.pmdEcgRPeakMs;
  useEffect(() => {
    if (isHidden || !isPowered || typeof pmdRPeakMs !== 'number' || pmdRPeakMs <= 0) return;
    if (pmdRPeakMs === lastPmdRPeakMsRef.current) return;
    lastPmdRPeakMsRef.current = pmdRPeakMs;
    if (schandryPhaseRef.current === 'COUNTING') {
      pmdBeatCountRef.current += 1;
    }
  }, [pmdRPeakMs, isHidden, isPowered]);

  // Track live R-peak events for phase ring animation, fallback beat counting, and Exhale-Gated Whitehead tone scheduling
  useEffect(() => {
    if (
      isHidden ||
      !isPowered ||
      lastBeatTime <= 0 ||
      lastBeatTime === lastRecordedBeatTsRef.current
    ) {
      return;
    }
    const nowPerf = performance.now();
    lastRecordedBeatTsRef.current = lastBeatTime;
    lastBeatPerfRef.current = nowPerf;
    lastSignalMsRef.current = nowPerf;
    setIsSignalFresh(true);
    if (warmupBeatsRef.current < WARMUP_BEATS_REQUIRED) {
      warmupBeatsRef.current += 1;
      setWarmupBeats(warmupBeatsRef.current);
    }

    if (schandryPhaseRef.current === 'COUNTING') {
      packetBeatCountRef.current += 1;
      if (
        (!rrIntervalsRef.current || rrIntervalsRef.current.length === 0) &&
        respGateRef.current.hasBreathSource
      ) {
        totalPhaseBeatsRef.current += 1;
        if (respGateRef.current.isExhaleWindow) exhaleBeatsRef.current += 1;
      }
    }

    if (
      whPhaseRef.current === 'LISTENING' &&
      whReadyToFireRef.current &&
      whTonesRef.current < 8
    ) {
      // Strictly enforce Exhale-Gated HEP whenever required for this trial — NEVER fall through ungated
      if (trialExhaleGateRequiredRef.current) {
        const gate = respGateRef.current;
        if (!gate.hasBreathSource || !gate.isExhaleWindow) {
          setWaitingExhaleGate(true);
          return;
        }
        setWaitingExhaleGate(false);
        trialActuallyExhaleGatedRef.current = true;
      }

      if (audioArbiter.isMuted() || !audioPrefsRef.current.whiteheadTones) {
        cancelActiveProtocol();
        flashNotice('Whitehead listening stopped — enable trial tones and unmute app audio.', 'amber');
        return;
      }

      const pmdTs = diagnosticsRef.current?.pmdEcgRPeakMs;
      const rPeakHostMs =
        typeof pmdTs === 'number' && pmdTs > 0 && Math.abs(Date.now() - pmdTs) < 2200
          ? pmdTs
          : lastBeatTimeRef.current;
      const sched = computeCompensatedWhiteheadSchedule(
        whDelayMsRef.current,
        rPeakHostMs,
        Date.now(),
        rrIntervalsRef.current
      );
      if (sched.skippedUnsteady) return;
      const offsetMs = sched.fireInMs;
      const scheduled = interoceptionAudio.scheduleWhiteheadTone(offsetMs, 587.33, 60, 0);
      if (!scheduled) {
        cancelActiveProtocol();
        flashNotice('Whitehead tone blocked by master mute.', 'amber');
        return;
      }

      coherenceSamplesRef.current.push(latestCoherenceRef.current);
      if (respGateRef.current.hasBreathSource) {
        totalPhaseBeatsRef.current += 1;
        if (respGateRef.current.isExhaleWindow) exhaleBeatsRef.current += 1;
      }
      whTonesRef.current += 1;
      setWhTonesPlayed(whTonesRef.current);

      if (whTonesRef.current >= 8) {
        if (whPromptTimeoutRef.current !== null) {
          window.clearTimeout(whPromptTimeoutRef.current);
        }
        whPromptTimeoutRef.current = window.setTimeout(() => {
          whPromptTimeoutRef.current = null;
          if (whPhaseRef.current === 'LISTENING' && !isHiddenRef.current && isPoweredRef.current) {
            setWhPhase('JUDGING');
            speakIfOptedIn(
              'Were the tones in sync with your heartbeat, or delayed? Press S for sync, or D for delayed.'
            );
          }
        }, offsetMs + 240);
      }
    }
  }, [lastBeatTime, isHidden, isPowered, cancelActiveProtocol, flashNotice, speakIfOptedIn]);

  // Schandry Counting Timer — strictly depends on [schandryPhase, windowSec, isHidden, isPowered]
  useEffect(() => {
    if (schandryPhase !== 'COUNTING' || isHidden || !isPowered) return;
    const startTs = performance.now();
    const timer = window.setInterval(() => {
      coherenceSamplesRef.current.push(latestCoherenceRef.current);
      if (sqiDegradedRef.current) {
        sqiDegradedDuringTrialRef.current = true;
      }
      const elapsedSec = (performance.now() - startTs) / 1000;
      if (elapsedSec >= windowSec) {
        window.clearInterval(timer);
        const countedTrue =
          rrBeatCountRef.current > 0
            ? rrBeatCountRef.current
            : pmdBeatCountRef.current > 0
              ? pmdBeatCountRef.current
              : packetBeatCountRef.current;
        if (countedTrue > 0) {
          actualBeatsRef.current = countedTrue;
        } else if (latestBpmRef.current > 0) {
          actualBeatsRef.current = Math.round((latestBpmRef.current / 60) * windowSec);
        }
        setSchandryPhase('INPUT');
        playChimeIfOptedIn('close');
        speakIfOptedIn(
          'Stop counting. Open your eyes and enter the number of heartbeats you felt.'
        );
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [schandryPhase, windowSec, isHidden, isPowered, playChimeIfOptedIn, speakIfOptedIn]);

  // --- UNIFIED BREATH PACER LINKAGE HANDLERS ---
  const handleStartLinkedPacer = useCallback(() => {
    if (onSetPacerRate) {
      onSetPacerRate(6.0, true, 0.42);
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.onSetRateBpm) {
      snap.onSetRateBpm(6.0, true, 0.42);
      return;
    }
    if (snap && !snap.isRunning && snap.onToggleRun) {
      snap.onToggleRun();
      return;
    }
    if (onOpenBreathPacer) {
      onOpenBreathPacer();
      return;
    }
    flashNotice('Open the Breath Pacer module to start paced exhalation gating.', 'cyan');
  }, [onSetPacerRate, onOpenBreathPacer, flashNotice]);

  const handleStopLinkedPacer = useCallback(() => {
    if (onStopPacer) {
      onStopPacer();
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.isRunning && snap.onToggleRun) {
      snap.onToggleRun();
    }
  }, [onStopPacer]);

  // --- PROTOCOL ACTIONS ---
  const startSchandry = useCallback(() => {
    if (!hasLiveSignalRef.current) {
      flashNotice('Waiting for a fresh heartbeat signal before starting a blind count.', 'amber');
      return;
    }
    const gateNow = respGateRef.current;
    if (exhaleGatedFocusRef.current && !gateNow.canStartTrial) {
      flashNotice(
        'Exhale-Gated HEP is on: start the Breath Pacer or connect Polar ACC before firing a trial.',
        'amber'
      );
      return;
    }

    clearPendingTimeouts();
    // Preempt competing heartbeat click synths so blind counting never leaks pulse audio
    interoceptionAudio.claimForTrial();

    actualBeatsRef.current = 0;
    rrBeatCountRef.current = 0;
    pmdBeatCountRef.current = 0;
    packetBeatCountRef.current = 0;
    exhaleBeatsRef.current = 0;
    totalPhaseBeatsRef.current = 0;
    trialExhaleGateRequiredRef.current = exhaleGatedFocusRef.current;
    trialActuallyExhaleGatedRef.current = false;
    sqiDegradedDuringTrialRef.current = sqiDegradedRef.current;
    coherenceSamplesRef.current = [latestCoherenceRef.current];
    setCountedInput('');
    setLastSchandryFeedback(null);
    setProtocolNotice(null);
    setSchandryPhase('PREP');

    speakIfOptedIn(
      'Close your eyes and rest attention on your chest. Begin counting at the chime.'
    );

    const beginCountingWindow = (exhaleAnchored: boolean) => {
      if (schandryPhaseRef.current !== 'PREP' || isHiddenRef.current || !isPoweredRef.current) {
        return;
      }
      actualBeatsRef.current = 0;
      rrBeatCountRef.current = 0;
      pmdBeatCountRef.current = 0;
      packetBeatCountRef.current = 0;
      exhaleBeatsRef.current = 0;
      totalPhaseBeatsRef.current = 0;
      trialActuallyExhaleGatedRef.current = exhaleAnchored;
      sqiDegradedDuringTrialRef.current = sqiDegradedRef.current;
      const snap = rrIntervalsRef.current;
      prevRrTailRef.current = snap ? snap.slice(-16) : [];
      prevRrLenRef.current = snap ? snap.length : 0;
      prevRrSnapshotMsRef.current = performance.now();
      coherenceSamplesRef.current = [latestCoherenceRef.current];
      setWaitingExhaleGate(false);
      setSchandryPhase('COUNTING');
      playChimeIfOptedIn('open');
    };

    schandryPrepTimeoutRef.current = window.setTimeout(() => {
      schandryPrepTimeoutRef.current = null;
      if (schandryPhaseRef.current !== 'PREP') return;

      // STRICT EXHALE GATE: never silently fall back to ungated when Exhale-Gated HEP is active
      if (trialExhaleGateRequiredRef.current) {
        const g = respGateRef.current;
        if (!g.hasBreathSource) {
          cancelActiveProtocol();
          flashNotice(
            'Exhale-gated onset cancelled — breath source stopped during lead-in.',
            'amber'
          );
          return;
        }
        if (g.canFireNow) {
          beginCountingWindow(true);
          return;
        }
        setWaitingExhaleGate(true);
        const waitStart = performance.now();
        schandryExhalePollRef.current = window.setInterval(() => {
          if (schandryPhaseRef.current !== 'PREP') {
            if (schandryExhalePollRef.current !== null) {
              window.clearInterval(schandryExhalePollRef.current);
              schandryExhalePollRef.current = null;
            }
            return;
          }
          const curGate = respGateRef.current;
          if (!curGate.hasBreathSource) {
            cancelActiveProtocol();
            flashNotice(
              'Exhale-gated onset cancelled — Breath Pacer or Polar ACC stopped.',
              'amber'
            );
            return;
          }
          if (curGate.canFireNow) {
            if (schandryExhalePollRef.current !== null) {
              window.clearInterval(schandryExhalePollRef.current);
              schandryExhalePollRef.current = null;
            }
            beginCountingWindow(true);
          } else if (performance.now() - waitStart >= EXHALE_GATE_TIMEOUT_MS) {
            cancelActiveProtocol();
            flashNotice(
              'Exhale gate timed out after 16 s without detecting an exhalation phase. Trial was not started ungated.',
              'amber'
            );
          }
        }, 100);
      } else {
        beginCountingWindow(false);
      }
    }, SCHANDRY_PREP_MS);
  }, [
    clearPendingTimeouts,
    cancelActiveProtocol,
    flashNotice,
    playChimeIfOptedIn,
    speakIfOptedIn
  ]);

  const submitSchandryCount = (e: React.FormEvent) => {
    e.preventDefault();
    const counted = Math.max(0, parseInt(countedInput, 10));
    if (Number.isNaN(counted)) return;
    const actual = Math.max(1, actualBeatsRef.current);
    const { accuracy, biasBeats } = computeSchandryAccuracy(actual, counted);
    const meanCoh =
      coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
      Math.max(1, coherenceSamplesRef.current.length);
    const exhaleBeatRatio =
      respGateRef.current.hasBreathSource && totalPhaseBeatsRef.current > 0
        ? +(exhaleBeatsRef.current / totalPhaseBeatsRef.current).toFixed(2)
        : undefined;

    const sqiFlagged = sqiDegradedDuringTrialRef.current || sqiDegradedRef.current;
    const guard = evaluateInteroPersistenceGuard({
      isSimulating: isSimulatingRef.current,
      isConnected: effectiveIsConnectedRef.current,
      hasLiveSignal: hasLiveSignalRef.current,
      sqiDegraded: sqiFlagged
    });
    const isDemo = isSimulatingRef.current || !effectiveIsConnectedRef.current;
    const origin = guard.allowed ? 'HARDWARE' : isDemo ? 'DEMO' : 'SQI_UNSAVED';

    const trial: SchandryTrial = {
      id: Date.now(),
      durationSec: windowSec,
      actualBeats: actual,
      countedBeats: counted,
      accuracy,
      biasBeats,
      meanCoherence: Math.round(meanCoh),
      timestamp: Date.now(),
      exhaleGated: trialActuallyExhaleGatedRef.current,
      exhaleBeatRatio,
      origin,
      isDemo,
      sqiFlagged
    };

    if (isDemo) {
      setDemoSchandryTrials(prev => [trial, ...prev].slice(0, MAX_SCHANDRY));
    } else {
      const nextReal = [trial, ...realSchandryRef.current].slice(0, MAX_SCHANDRY);
      setRealSchandryTrials(nextReal);
      if (guard.allowed) {
        saveStoredIntero({ schandry: nextReal, whitehead: realWhRef.current });
      } else if (sqiFlagged) {
        flashNotice(
          'Signal quality degraded (>20% artifacts) during this window — trial scored in session view but excluded from saved real baselines.',
          'amber'
        );
      }
    }

    setLastSchandryFeedback(trial);
    setSchandryPhase('IDLE');
    playChimeIfOptedIn('lock');
    speakIfOptedIn(
      `Actual beats ${actual}. You counted ${counted}. Accuracy ${Math.round(accuracy * 100)} percent.`
    );
    interoceptionAudio.suspendIfIdle();
  };

  const startWhiteheadTrial = useCallback(() => {
    if (!whiteheadTimingValid) return;
    if (!hasLiveSignalRef.current) {
      flashNotice('Waiting for live heartbeats before starting Whitehead tones.', 'amber');
      return;
    }
    if (audioArbiter.isMuted()) {
      flashNotice(
        'Global app audio is muted — unmute app audio to hear Whitehead R-peak tones.',
        'amber'
      );
      return;
    }
    if (exhaleGatedFocusRef.current && !respGateRef.current.canStartTrial) {
      flashNotice(
        'Exhale-Gated HEP is on: start the Breath Pacer or connect Polar ACC before firing Whitehead tones.',
        'amber'
      );
      return;
    }

    // Explicit opt-in on user click for Whitehead acoustic tones if currently disarmed
    if (!audioPrefsRef.current.whiteheadTones) {
      const nextPrefs = { ...audioPrefsRef.current, whiteheadTones: true };
      audioPrefsRef.current = nextPrefs;
      setAudioPrefs(nextPrefs);
    }

    clearPendingTimeouts();
    interoceptionAudio.claimForTrial();

    const cond: 'SYNC_200' | 'DELAY_500' = cryptoCoin() ? 'SYNC_200' : 'DELAY_500';
    const plan = computeWhiteheadDelayPlan(latestBpmRef.current);

    whConditionRef.current = cond;
    whDelayMsRef.current = cond === 'SYNC_200' ? plan.syncDelayMs : plan.delayedMs;
    whTonesRef.current = 0;
    whReadyToFireRef.current = false;
    trialExhaleGateRequiredRef.current = exhaleGatedFocusRef.current;
    trialActuallyExhaleGatedRef.current = false;
    sqiDegradedDuringTrialRef.current = sqiDegradedRef.current;
    exhaleBeatsRef.current = 0;
    totalPhaseBeatsRef.current = 0;
    coherenceSamplesRef.current = [latestCoherenceRef.current];
    setWhTonesPlayed(0);
    setLastWhFeedback(null);
    setProtocolNotice(null);
    setWhAwaitingSpeech(true);
    setWhPhase('LISTENING');

    const armToneScheduler = () => {
      if (whSpeechTimerRef.current !== null) {
        window.clearTimeout(whSpeechTimerRef.current);
        whSpeechTimerRef.current = null;
      }
      if (whSpeechUnsubRef.current !== null) {
        whSpeechUnsubRef.current();
        whSpeechUnsubRef.current = null;
      }
      if (whPhaseRef.current === 'LISTENING' && !isHiddenRef.current && isPoweredRef.current) {
        whReadyToFireRef.current = true;
        setWhAwaitingSpeech(false);
        if (trialExhaleGateRequiredRef.current && !respGateRef.current.canFireNow) {
          setWaitingExhaleGate(true);
        }
      }
    };

    const voiceActive = audioPrefsRef.current.spokenGuide && !audioArbiter.isMuted();
    if (voiceActive) {
      let sawSpeaking = false;
      whSpeechUnsubRef.current = sensoryCueEngine.subscribeSpeaking(speaking => {
        if (speaking) {
          sawSpeaking = true;
        } else if (sawSpeaking) {
          if (whSpeechTimerRef.current !== null) {
            window.clearTimeout(whSpeechTimerRef.current);
          }
          whSpeechTimerRef.current = window.setTimeout(armToneScheduler, 250);
        }
      });

      sensoryCueEngine.speak('Close your eyes and listen to eight heartbeat tones.', {
        interrupt: true,
        force: true
      });

      whSpeechTimerRef.current = window.setTimeout(() => {
        if (!sensoryCueEngine.isSpeaking()) {
          armToneScheduler();
        } else {
          whSpeechTimerRef.current = window.setTimeout(armToneScheduler, 3500);
        }
      }, WHITEHEAD_SPEAK_BUFFER_MS);
    } else {
      whSpeechTimerRef.current = window.setTimeout(armToneScheduler, 450);
    }
  }, [clearPendingTimeouts, whiteheadTimingValid, flashNotice]);

  const submitWhiteheadJudgment = useCallback(
    (choice: 'SYNC_200' | 'DELAY_500') => {
      if (whPhaseRef.current !== 'JUDGING') return;
      const actual = whConditionRef.current;
      const correct = choice === actual;
      const meanCoh =
        coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
        Math.max(1, coherenceSamplesRef.current.length);
      const exhaleFrac =
        totalPhaseBeatsRef.current > 0 ? exhaleBeatsRef.current / totalPhaseBeatsRef.current : 0;
      const trialRespPhase: 'INHALE' | 'EXHALE' | 'OTHER' =
        respGateRef.current.hasBreathSource && totalPhaseBeatsRef.current > 0
          ? exhaleFrac >= 0.55
            ? 'EXHALE'
            : exhaleFrac <= 0.35
              ? 'INHALE'
              : 'OTHER'
          : 'OTHER';

      const sqiFlagged = sqiDegradedDuringTrialRef.current || sqiDegradedRef.current;
      const guard = evaluateInteroPersistenceGuard({
        isSimulating: isSimulatingRef.current,
        isConnected: effectiveIsConnectedRef.current,
        hasLiveSignal: hasLiveSignalRef.current,
        sqiDegraded: sqiFlagged
      });
      const isDemo = isSimulatingRef.current || !effectiveIsConnectedRef.current;
      const origin = guard.allowed ? 'HARDWARE' : isDemo ? 'DEMO' : 'SQI_UNSAVED';

      const trial: WhiteheadTrial = {
        id: Date.now(),
        condition: actual,
        response: choice,
        correct,
        delayMs: whDelayMsRef.current,
        meanCoherence: Math.round(meanCoh),
        timestamp: Date.now(),
        exhaleGated: trialActuallyExhaleGatedRef.current,
        respPhase: trialRespPhase,
        origin,
        isDemo,
        sqiFlagged
      };

      if (isDemo) {
        setDemoWhTrials(prev => [trial, ...prev].slice(0, MAX_WHITEHEAD));
      } else {
        const nextReal = [trial, ...realWhRef.current].slice(0, MAX_WHITEHEAD);
        setRealWhTrials(nextReal);
        if (guard.allowed) {
          saveStoredIntero({ schandry: realSchandryRef.current, whitehead: nextReal });
        } else if (sqiFlagged) {
          flashNotice(
            'Signal quality degraded during listening — trial scored in session view but excluded from saved real baselines.',
            'amber'
          );
        }
      }

      setLastWhFeedback(trial);
      setWhPhase('IDLE');
      playChimeIfOptedIn(correct ? 'hit' : 'miss');
      speakIfOptedIn(
        correct
          ? `Correct. Those tones were ${actual === 'SYNC_200' ? 'in sync' : 'delayed'}.`
          : `Missed. Those tones were actually ${actual === 'SYNC_200' ? 'in sync' : 'delayed'}.`
      );
      interoceptionAudio.suspendIfIdle();
    },
    [flashNotice, playChimeIfOptedIn, speakIfOptedIn]
  );

  // Eyes-closed S / D keyboard shortcuts for Whitehead + Escape cancel
  useEffect(() => {
    const active =
      !isHidden &&
      isPowered &&
      (schandryPhase === 'PREP' || schandryPhase === 'COUNTING' || whPhase !== 'IDLE');
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        cancelActiveProtocol();
        return;
      }
      if (tab === 'WHITEHEAD' && whPhase === 'JUDGING') {
        if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          submitWhiteheadJudgment('SYNC_200');
        } else if (e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          submitWhiteheadJudgment('DELAY_500');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, schandryPhase, whPhase, isHidden, isPowered, submitWhiteheadJudgment, cancelActiveProtocol]);

  const exportCsv = useCallback(() => {
    if (activeSchandryTrials.length === 0 && activeWhTrials.length === 0) return;
    const header =
      'protocol,origin,sqi_flagged,exhale_gated,iso_time,duration_sec,actual_beats,counted_beats,bias_beats,iacc_pct,wh_condition,wh_response,wh_correct,wh_delay_ms,mean_coherence_pct';
    const sRows = activeSchandryTrials
      .slice()
      .reverse()
      .map(t =>
        [
          'SCHANDRY',
          t.origin ?? (t.isDemo ? 'DEMO' : 'HARDWARE'),
          t.sqiFlagged ? 1 : 0,
          t.exhaleGated ? 1 : 0,
          new Date(t.timestamp).toISOString(),
          t.durationSec,
          t.actualBeats,
          t.countedBeats,
          t.biasBeats,
          Math.round(t.accuracy * 100),
          '',
          '',
          '',
          '',
          t.meanCoherence
        ].join(',')
      );
    const wRows = activeWhTrials
      .slice()
      .reverse()
      .map(t =>
        [
          'WHITEHEAD',
          t.origin ?? (t.isDemo ? 'DEMO' : 'HARDWARE'),
          t.sqiFlagged ? 1 : 0,
          t.exhaleGated ? 1 : 0,
          new Date(t.timestamp).toISOString(),
          '',
          '',
          '',
          '',
          '',
          t.condition,
          t.response,
          t.correct ? 1 : 0,
          t.delayMs,
          t.meanCoherence
        ].join(',')
      );
    const blob = new Blob([[header, ...sRows, ...wRows].join('\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `interoception-hep-trials-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeSchandryTrials, activeWhTrials]);

  // --- PURE SUMMARY METRICS (CACHED VIA useMemo OUTSIDE 60 FPS DRAW LOOP) ---
  const schandrySummary = useMemo(
    () => summarizeSchandryTrials(activeSchandryTrials),
    [activeSchandryTrials]
  );
  const sdtStats = useMemo(() => computeWhiteheadSdt(activeWhTrials), [activeWhTrials]);
  const whCorrectCount = useMemo(
    () => activeWhTrials.filter(t => t.correct).length,
    [activeWhTrials]
  );
  const whAccuracyPct =
    activeWhTrials.length > 0 ? Math.round((whCorrectCount / activeWhTrials.length) * 100) : null;

  const exhaleStats = useMemo(
    () => computeExhaleVsInhaleComparison(activeSchandryTrials, activeWhTrials),
    [activeSchandryTrials, activeWhTrials]
  );

  const maiaCalib = useMemo(
    () => computeMaiaCalibration(maiaScores, activeSchandryTrials),
    [maiaScores, activeSchandryTrials]
  );

  // Precomputed smoothed trend spline cache for secondary Calibration Trajectory CanvasStage
  const trendCache = useMemo(() => {
    const points = buildTrialTrendPoints(activeSchandryTrials, activeWhTrials, tab);
    if (points.length < 2) {
      return { points, smoothVals: new Float64Array(0) };
    }
    const raw = new Float64Array(points.length);
    for (let i = 0; i < points.length; i++) raw[i] = points[i].valuePct;
    const smoothVals = points.length >= 4 ? smoothGaussian1D(raw, 0.85) : raw;
    return { points, smoothVals };
  }, [activeSchandryTrials, activeWhTrials, tab]);

  const trendCacheRef = useRef<{
    points: TrialTrendPoint[];
    smoothVals: Float64Array;
    tab: InteroTab;
    isDarkMode: boolean;
    isIntuitive: boolean;
  }>({
    points: trendCache.points,
    smoothVals: trendCache.smoothVals,
    tab,
    isDarkMode,
    isIntuitive
  });
  trendCacheRef.current = {
    points: trendCache.points,
    smoothVals: trendCache.smoothVals,
    tab,
    isDarkMode,
    isIntuitive
  };

  // --- PROVENANCE TAGS (NEVER LABEL SIMULATED OR DISCONNECTED DATA AS MEASURED) ---
  const hardwareLiveProvenance: MetricProvenance =
    !isSimulating && effectiveIsConnected && isLiveWarm ? 'MEASURED' : 'MODEL';
  const schandryProvenance: MetricProvenance =
    !isDemoSession && activeSchandryTrials.some(t => !t.isDemo && !t.sqiFlagged)
      ? 'MEASURED'
      : 'MODEL';
  const whiteheadProvenance: MetricProvenance =
    !isDemoSession && activeWhTrials.some(t => !t.isDemo && !t.sqiFlagged)
      ? 'MEASURED'
      : 'MODEL';

  // --- BLINDING & STATUS FLAGS ---
  const isBlinded =
    schandryPhase === 'PREP' ||
    schandryPhase === 'COUNTING' ||
    schandryPhase === 'INPUT' ||
    whPhase === 'LISTENING' ||
    whPhase === 'JUDGING';

  const isRunningActive =
    schandryPhase === 'PREP' || schandryPhase === 'COUNTING' || whPhase === 'LISTENING';

  const activeAudioCount =
    (audioPrefs.whiteheadTones ? 1 : 0) +
    (audioPrefs.protocolChimes ? 1 : 0) +
    (audioPrefs.spokenGuide ? 1 : 0);
  const hasAnyAudioEnabled = activeAudioCount > 0;

  const handleHeaderAudioToggle = useCallback(() => {
    if (audioArbiter.isMuted()) {
      flashNotice('Global app audio is muted — unmute app audio to enable sound cues.', 'amber');
      return;
    }
    if (hasAnyAudioEnabled) {
      muteAllLocalAudio();
    } else {
      updateAudioPrefs({ whiteheadTones: true, protocolChimes: true });
    }
  }, [hasAnyAudioEnabled, muteAllLocalAudio, updateAudioPrefs, flashNotice]);

  const statusBadge = useMemo(() => {
    if (schandryPhase === 'PREP') {
      return {
        label: waitingExhaleGate
          ? isIntuitive
            ? 'Waiting for Out-Breath'
            : 'Holding for Exhale Gate'
          : isIntuitive
            ? 'Settle & Close Eyes'
            : 'Lead-In (3s)',
        cls: isDarkMode
          ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
          : 'bg-amber-50 text-amber-800 border-amber-300'
      };
    }
    if (schandryPhase === 'COUNTING') {
      return {
        label: isIntuitive ? 'Counting Quietly' : 'Blind Window Active',
        cls: isDarkMode
          ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
          : 'bg-rose-50 text-rose-800 border-rose-300'
      };
    }
    if (schandryPhase === 'INPUT') {
      return {
        label: isIntuitive ? 'Enter Beats Felt' : 'Awaiting Count',
        cls: isDarkMode
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          : 'bg-emerald-50 text-emerald-800 border-emerald-300'
      };
    }
    if (whPhase === 'LISTENING') {
      return {
        label: waitingExhaleGate
          ? `Exhale Gate · ${whTonesPlayed}/8`
          : isIntuitive
            ? `Tone ${whTonesPlayed} of 8`
            : `Listening ${whTonesPlayed}/8`,
        cls: isDarkMode
          ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
          : 'bg-amber-50 text-amber-800 border-amber-300'
      };
    }
    if (whPhase === 'JUDGING') {
      return {
        label: isIntuitive ? 'Sync or Delayed?' : 'Judgment Ready (S/D)',
        cls: isDarkMode
          ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
          : 'bg-cyan-50 text-cyan-800 border-cyan-300'
      };
    }
    if (!hasLiveSignal) {
      return {
        label: isIntuitive ? 'Waiting for Sensor' : 'Awaiting Signal',
        cls: isDarkMode
          ? 'bg-slate-800/80 text-slate-400 border-slate-700'
          : 'bg-slate-100 text-slate-600 border-slate-300'
      };
    }
    if (!isLiveWarm) {
      return {
        label: isIntuitive
          ? `Settling (${warmupBeats}/${WARMUP_BEATS_REQUIRED})`
          : `Warmup ${warmupBeats}/${WARMUP_BEATS_REQUIRED} bts`,
        cls: isDarkMode
          ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
          : 'bg-cyan-50 text-cyan-800 border-cyan-300'
      };
    }
    return {
      label: isIntuitive ? 'Ready' : 'Idle · Monitoring',
      cls: isDarkMode
        ? 'bg-slate-800/80 text-slate-300 border-slate-700'
        : 'bg-slate-100 text-slate-700 border-slate-300'
    };
  }, [
    schandryPhase,
    whPhase,
    whTonesPlayed,
    waitingExhaleGate,
    hasLiveSignal,
    isLiveWarm,
    warmupBeats,
    isIntuitive,
    isDarkMode
  ]);

  // --- 60 FPS SMOOTH ANIMATION REFS ---
  const ringAnimRef = useRef({
    smoothRrMs: 920,
    exhaleGlow: 0,
    auraLevel: 0.5
  });

  const visualStateRef = useRef({
    bpm,
    tab,
    schandryPhase,
    whPhase,
    whTonesPlayed,
    waitingExhaleGate,
    hasLiveSignal,
    isLiveWarm,
    warmupBeats,
    hasBreathSource: respGate.hasBreathSource,
    isExhaleWindow: respGate.isExhaleWindow,
    delayedMs: delayPlan.delayedMs,
    isDarkMode,
    isIntuitive
  });
  visualStateRef.current = {
    bpm,
    tab,
    schandryPhase,
    whPhase,
    whTonesPlayed,
    waitingExhaleGate,
    hasLiveSignal,
    isLiveWarm,
    warmupBeats,
    hasBreathSource: respGate.hasBreathSource,
    isExhaleWindow: respGate.isExhaleWindow,
    delayedMs: delayPlan.delayedMs,
    isDarkMode,
    isIntuitive
  };

  // Primary 60 FPS Cardiac-Respiratory Interoception Phase Ring (strictly blinded during active & judging states)
  const drawInteroCanvas = useCallback(({ ctx, width, height, elapsed, dt }: CanvasDrawContext) => {
    const st = visualStateRef.current;
    const dark = st.isDarkMode;
    const intuitive = st.isIntuitive;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = dark ? '#060910' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const hasSideLegend = width >= 430;
    const cx = hasSideLegend ? width * 0.28 : width * 0.5;
    const cy = height * 0.5;
    const radius = Math.min(hasSideLegend ? width * 0.21 : width * 0.32, height * 0.35);
    const startAngle = -Math.PI * 0.5;

    const pal = dark
      ? {
          fg: '#e2e8f0',
          muted: '#94a3b8',
          track: 'rgba(148, 163, 184, 0.16)',
          rose: '#fb7185',
          cyan: '#22d3ee',
          amber: '#fbbf24',
          emerald: '#34d399',
          prepText: '#fcd34d',
          inputText: '#34d399',
          countText: '#fda4af',
          judgeText: '#22d3ee',
          listenText: '#fcd34d'
        }
      : {
          fg: '#0f172a',
          muted: '#475569',
          track: 'rgba(15, 23, 42, 0.12)',
          rose: '#e11d48',
          cyan: '#0284c7',
          amber: '#b45309',
          emerald: '#047857',
          prepText: '#b45309',
          inputText: '#047857',
          countText: '#be123c',
          judgeText: '#0369a1',
          listenText: '#b45309'
        };

    // 1. STRICT BLINDING — Schandry Prep, Counting, AND Input (aperiodic aura, zero BPM/timing leak)
    if (
      st.tab === 'SCHANDRY' &&
      (st.schandryPhase === 'PREP' ||
        st.schandryPhase === 'COUNTING' ||
        st.schandryPhase === 'INPUT')
    ) {
      const centerX = width * 0.5;
      // Incommensurate frequencies: strictly non-metronomic
      const rawAura =
        0.5 + 0.28 * Math.sin(elapsed * 0.39) + 0.22 * Math.sin(elapsed * 0.631 + 1.1);
      ringAnimRef.current.auraLevel = glide(ringAnimRef.current.auraLevel, rawAura, 4.5, safeDt);
      const aura = ringAnimRef.current.auraLevel;

      const col =
        st.schandryPhase === 'PREP'
          ? st.waitingExhaleGate
            ? '16, 185, 129'
            : '245, 158, 11'
          : st.schandryPhase === 'INPUT'
            ? '16, 185, 129'
            : '244, 63, 94';

      const grad = ctx.createRadialGradient(centerX, cy, 4, centerX, cy, radius * 1.55);
      grad.addColorStop(0, `rgba(${col}, ${(0.18 + aura * 0.14).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${col}, 0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.beginPath();
      ctx.arc(centerX, cy, radius * (0.86 + aura * 0.14), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${col}, 0.55)`;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle =
        st.schandryPhase === 'PREP'
          ? st.waitingExhaleGate
            ? pal.emerald
            : pal.prepText
          : st.schandryPhase === 'INPUT'
            ? pal.inputText
            : pal.countText;
      ctx.font = '600 10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        st.schandryPhase === 'PREP'
          ? st.waitingExhaleGate
            ? 'EXHALE GATE ARMED · WAITING FOR EXPIRATION ONSET'
            : 'CLOSE YOUR EYES · OPENING WINDOW IN A MOMENT'
          : st.schandryPhase === 'INPUT'
            ? intuitive
              ? 'ENTER YOUR COUNT · HEART RATE STAYS HIDDEN UNTIL SCORED'
              : 'BLINDED INPUT · BPM & PHASE RING MASKED UNTIL SUBMITTED'
            : intuitive
              ? 'COUNTING QUIETLY · WAIT FOR WINDOW TO END'
              : 'BLINDED WINDOW · R-PEAKS & TIMER MASKED',
        centerX,
        height - 10
      );
      ctx.textAlign = 'left';
      return;
    }

    // 2. STRICT BLINDING — Whitehead Listening AND Judging (never leaks 200 ms vs 500 ms)
    if (st.tab === 'WHITEHEAD' && (st.whPhase === 'LISTENING' || st.whPhase === 'JUDGING')) {
      const centerX = width * 0.5;
      ctx.beginPath();
      ctx.arc(centerX, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = pal.track;
      ctx.lineWidth = 2;
      ctx.stroke();

      for (let i = 0; i < 8; i++) {
        const ang = startAngle + (i / 8) * Math.PI * 2;
        const px = centerX + Math.cos(ang) * radius;
        const py = cy + Math.sin(ang) * radius;
        const lit = i < st.whTonesPlayed;
        if (lit) {
          ctx.beginPath();
          ctx.arc(px, py, 9.5, 0, Math.PI * 2);
          ctx.fillStyle =
            st.whPhase === 'JUDGING'
              ? dark
                ? 'rgba(34, 211, 238, 0.24)'
                : 'rgba(2, 132, 199, 0.2)'
              : dark
                ? 'rgba(251, 191, 36, 0.24)'
                : 'rgba(180, 83, 9, 0.18)';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(px, py, lit ? 5 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = lit
          ? st.whPhase === 'JUDGING'
            ? pal.cyan
            : pal.amber
          : dark
            ? 'rgba(148,163,184,0.32)'
            : 'rgba(71,85,105,0.28)';
        ctx.fill();
      }

      ctx.fillStyle =
        st.whPhase === 'JUDGING'
          ? pal.judgeText
          : st.waitingExhaleGate
            ? pal.emerald
            : pal.listenText;
      ctx.font = '600 10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        st.whPhase === 'JUDGING'
          ? intuitive
            ? 'WAS IT WITH YOUR PULSE? PRESS S (WITH) OR D (DELAYED)'
            : 'BLINDED · PRESS S (IN-SYNC) OR D (DELAYED)'
          : st.waitingExhaleGate
            ? `EXHALE GATE HOLDING · TONE ${st.whTonesPlayed} / 8`
            : intuitive
              ? `LISTEN · TONE ${st.whTonesPlayed} OF 8`
              : `BLINDED TONE SEQUENCE · ${st.whTonesPlayed} / 8`,
        centerX,
        height - 10
      );
      ctx.textAlign = 'left';
      return;
    }

    // 3. UNBLINDED IDLE: Smooth 60 FPS Cardiac-Respiratory Interoception Phase Ring
    const targetRrMs = st.bpm > 35 ? 60000 / st.bpm : 920;
    ringAnimRef.current.smoothRrMs = glide(ringAnimRef.current.smoothRrMs, targetRrMs, 3.8, safeDt);
    ringAnimRef.current.exhaleGlow = glide(
      ringAnimRef.current.exhaleGlow,
      st.hasBreathSource && st.isExhaleWindow ? 1 : 0,
      5.5,
      safeDt
    );
    const rrMs = ringAnimRef.current.smoothRrMs;

    // Outer respiratory HEP gain halo ring when a live breath source is linked
    if (st.hasBreathSource) {
      const exGlow = ringAnimRef.current.exhaleGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 9, 0, Math.PI * 2);
      ctx.strokeStyle =
        exGlow > 0.15
          ? `rgba(16, 185, 129, ${(0.22 + exGlow * 0.55).toFixed(2)})`
          : dark
            ? 'rgba(148, 163, 184, 0.16)'
            : 'rgba(15, 23, 42, 0.12)';
      ctx.lineWidth = 2.2 + exGlow * 1.4;
      ctx.stroke();
    }

    // Base cardiac ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = pal.track;
    ctx.lineWidth = 6.5;
    ctx.stroke();

    // Systolic window arc (R+150 ms .. R+280 ms)
    const sysStart = startAngle + Math.min(0.92, 150 / rrMs) * Math.PI * 2;
    const sysEnd = startAngle + Math.min(0.96, 280 / rrMs) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, sysStart, sysEnd);
    ctx.strokeStyle = dark ? 'rgba(34, 211, 238, 0.22)' : 'rgba(2, 132, 199, 0.18)';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, sysStart, sysEnd);
    ctx.strokeStyle = pal.cyan;
    ctx.lineWidth = 6;
    ctx.stroke();

    // Diastolic window arc (centered on adaptive delayedMs)
    const diaStartMs = Math.max(295, st.delayedMs - 65);
    const diaEndMs = Math.min(rrMs * 0.92, st.delayedMs + 85);
    const diaStart = startAngle + Math.min(0.94, diaStartMs / rrMs) * Math.PI * 2;
    const diaEnd = startAngle + Math.min(0.98, Math.max(diaStartMs + 30, diaEndMs) / rrMs) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, diaStart, diaEnd);
    ctx.strokeStyle = dark ? 'rgba(245, 158, 11, 0.22)' : 'rgba(180, 83, 9, 0.18)';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, diaStart, diaEnd);
    ctx.strokeStyle = pal.amber;
    ctx.lineWidth = 6;
    ctx.stroke();

    // R-Peak marker at 12 o'clock
    const rx = cx + Math.cos(startAngle) * radius;
    const ry = cy + Math.sin(startAngle) * radius;
    ctx.beginPath();
    ctx.arc(rx, ry, 4, 0, Math.PI * 2);
    ctx.fillStyle = pal.rose;
    ctx.fill();

    // Live beat cursor ONLY when genuine fresh heartbeats are arriving (zero synthetic phantom spin!)
    const nowPerf = performance.now();
    const hasFreshBeat =
      st.hasLiveSignal &&
      lastBeatPerfRef.current > 0 &&
      nowPerf - lastBeatPerfRef.current < SIGNAL_STALE_MS;

    if (hasFreshBeat) {
      const rawSinceR = Math.max(0, nowPerf - lastBeatPerfRef.current);
      // Clamp cleanly at 1 full cycle if next beat is momentarily delayed (no fake synthetic wrap)
      const msSinceR = Math.min(rrMs, rawSinceR);
      const phaseFrac = Math.max(0, Math.min(1, msSinceR / rrMs));

      if (rawSinceR < 420) {
        const p = rawSinceR / 420;
        ctx.beginPath();
        ctx.arc(rx, ry, 4 + p * 16, 0, Math.PI * 2);
        ctx.strokeStyle = dark
          ? `rgba(251, 113, 133, ${((1 - p) * 0.55).toFixed(2)})`
          : `rgba(225, 29, 72, ${((1 - p) * 0.45).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      const curAng = startAngle + phaseFrac * Math.PI * 2;
      const bx = cx + Math.cos(curAng) * radius;
      const by = cy + Math.sin(curAng) * radius;
      const inSystole = msSinceR >= 150 && msSinceR <= 280;
      const inDiastole = msSinceR >= diaStartMs && msSinceR <= diaEndMs;
      const cursorHex = inSystole ? pal.cyan : inDiastole ? pal.amber : pal.rose;

      ctx.beginPath();
      ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fillStyle = inSystole
        ? dark
          ? 'rgba(34, 211, 238, 0.25)'
          : 'rgba(2, 132, 199, 0.22)'
        : inDiastole
          ? dark
            ? 'rgba(251, 191, 36, 0.25)'
            : 'rgba(180, 83, 9, 0.2)'
          : dark
            ? 'rgba(244, 63, 94, 0.25)'
            : 'rgba(225, 29, 72, 0.2)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(bx, by, 4.6, 0, Math.PI * 2);
      ctx.fillStyle = cursorHex;
      ctx.fill();
      ctx.strokeStyle = dark ? '#ffffff' : '#f8fafc';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = pal.fg;
      ctx.font = '600 11px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        intuitive
          ? inSystole
            ? 'PULSE'
            : inDiastole
              ? 'PAUSE'
              : 'BEAT'
          : `R + ${Math.round(msSinceR)} ms`,
        cx,
        cy + 4
      );
    } else {
      ctx.fillStyle = pal.muted;
      ctx.font = '600 10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(intuitive ? 'AWAITING' : 'NO SIGNAL', cx, cy - 1);
      ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
      ctx.fillText(intuitive ? 'PULSE' : 'CONNECT SENSOR', cx, cy + 12);
    }

    // Crisp geometric canvas legend (high contrast in Dark & Light modes)
    if (hasSideLegend) {
      const lx = Math.max(cx + radius + 30, width * 0.52);
      const ly = height * 0.24;
      ctx.textAlign = 'left';
      ctx.font = '600 10px JetBrains Mono, ui-monospace, monospace';

      // R-peak dot
      ctx.beginPath();
      ctx.arc(lx + 4, ly - 3.5, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = pal.rose;
      ctx.fill();
      ctx.fillStyle = pal.rose;
      ctx.fillText(
        intuitive ? 'Heartbeat Start (12 o-clock)' : 'R-Peak Electrical Trigger (0 ms)',
        lx + 13,
        ly
      );

      // Systole square
      ctx.fillStyle = pal.cyan;
      ctx.fillRect(lx + 0.5, ly + 17, 7, 7);
      ctx.fillText(
        intuitive ? 'Pulse Wave (Feels In-Sync)' : 'Systole · R+200 ms (In-Sync Tone)',
        lx + 13,
        ly + 24
      );

      // Diastole square
      ctx.fillStyle = pal.amber;
      ctx.fillRect(lx + 0.5, ly + 41, 7, 7);
      ctx.fillText(
        intuitive
          ? 'Quiet Pause (Feels Delayed)'
          : `Diastole · R+${st.delayedMs} ms (Delayed Tone)`,
        lx + 13,
        ly + 48
      );

      // Exhale halo indicator or blind note
      if (st.hasBreathSource) {
        ctx.beginPath();
        ctx.arc(lx + 4, ly + 68.5, 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = st.isExhaleWindow ? pal.emerald : pal.muted;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = st.isExhaleWindow ? pal.emerald : pal.muted;
        ctx.fillText(
          st.isExhaleWindow
            ? intuitive
              ? 'Outer ring: Out-breath (clearest pulse)'
              : 'Outer ring: Exhale Peak HEP Gain'
            : intuitive
              ? 'Outer ring: Breath synced (awaiting exhale)'
              : 'Outer ring: Linked Breath (inhale/hold)',
          lx + 13,
          ly + 72
        );
      } else {
        ctx.fillStyle = pal.muted;
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.fillText(
          intuitive
            ? 'Auto-hidden during blind tests'
            : 'Ring & BPM auto-mask during active trials',
          lx,
          ly + 72
        );
      }
    } else {
      ctx.font = '600 9.5px JetBrains Mono, ui-monospace, monospace';
      ctx.fillStyle = pal.cyan;
      ctx.textAlign = 'left';
      ctx.fillText(intuitive ? 'Pulse Wave' : 'R+200ms Systole', 10, height - 9);
      ctx.fillStyle = pal.amber;
      ctx.textAlign = 'right';
      ctx.fillText(intuitive ? 'Quiet Pause' : `R+${st.delayedMs}ms Diastole`, width - 10, height - 9);
      ctx.textAlign = 'left';
    }
  }, []);

  // Secondary 60 FPS Smooth Monotone-Spline Calibration Trajectory (cached points & scratch buffers outside draw loop)
  const trendAnimRef = useRef({
    reveal: 0
  });
  const trendXsRef = useRef<Float32Array>(new Float32Array(MAX_WHITEHEAD));
  const trendYsRef = useRef<Float32Array>(new Float32Array(MAX_WHITEHEAD));

  useEffect(() => {
    trendAnimRef.current.reveal = 0;
  }, [tab]);

  const drawTrendCanvas = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { points, smoothVals, tab: curTab, isDarkMode: dark, isIntuitive: intuitive } =
      trendCacheRef.current;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));
    trendAnimRef.current.reveal = glide(trendAnimRef.current.reveal, 1, 6, safeDt);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = dark ? '#070b13' : '#ffffff';
    ctx.fillRect(0, 0, width, height);

    if (points.length < 2) return;

    const padL = 32;
    const padR = 14;
    const padT = 14;
    const padB = 18;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);

    const gridColor = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
    const labelColor = dark ? '#94a3b8' : '#475569';
    const refColor = dark ? 'rgba(16,185,129,0.45)' : 'rgba(4,120,87,0.4)';
    const chanceColor = dark ? 'rgba(245,158,11,0.42)' : 'rgba(180,83,9,0.38)';
    const lineColor = curTab === 'SCHANDRY' ? (dark ? '#fb7185' : '#e11d48') : dark ? '#22d3ee' : '#0284c7';
    const fillTop =
      curTab === 'SCHANDRY'
        ? dark
          ? 'rgba(251, 113, 133, 0.22)'
          : 'rgba(225, 29, 72, 0.14)'
        : dark
          ? 'rgba(34, 211, 238, 0.22)'
          : 'rgba(2, 132, 199, 0.14)';

    const yForPct = (pct: number) => padT + plotH * (1 - Math.max(0, Math.min(100, pct)) / 100);

    // Horizontal guide lines (50%, 75%, 100%)
    ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = 'right';
    [50, 75, 100].forEach(pct => {
      const y = yForPct(pct);
      ctx.strokeStyle =
        pct === 75 && curTab === 'SCHANDRY'
          ? refColor
          : pct === 50 && curTab === 'WHITEHEAD'
            ? chanceColor
            : gridColor;
      ctx.setLineDash(pct === 75 || pct === 50 ? [3, 3] : []);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = labelColor;
      ctx.fillText(`${pct}%`, padL - 5, y + 3);
    });

    const n = points.length;
    if (trendXsRef.current.length < n) {
      trendXsRef.current = new Float32Array(n);
      trendYsRef.current = new Float32Array(n);
    }
    const xs = trendXsRef.current;
    const ys = trendYsRef.current;
    for (let i = 0; i < n; i++) {
      xs[i] = padL + (i / Math.max(1, n - 1)) * plotW;
      const v = smoothVals.length === n ? smoothVals[i] : points[i].valuePct;
      ys[i] = yForPct(v * trendAnimRef.current.reveal);
    }

    // Area fill under monotone cubic spline
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, fillTop);
    grad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.lineTo(xs[n - 1], padT + plotH);
    ctx.lineTo(xs[0], padT + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Smooth spline stroke
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Individual measured nodes (emerald halo on exhale-gated trials, dashed ring on SQI-flagged)
    for (let i = 0; i < n; i++) {
      const pt = points[i];
      const px = xs[i];
      const py = yForPct(pt.valuePct * trendAnimRef.current.reveal);
      if (pt.exhaleGated) {
        ctx.beginPath();
        ctx.arc(px, py, 5.2, 0, Math.PI * 2);
        ctx.strokeStyle = dark ? '#34d399' : '#047857';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = pt.sqiFlagged
        ? dark
          ? '#fbbf24'
          : '#b45309'
        : lineColor;
      ctx.fill();
    }

    // Bottom caption
    ctx.textAlign = 'left';
    ctx.fillStyle = labelColor;
    ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
    ctx.fillText(
      curTab === 'SCHANDRY'
        ? intuitive
          ? `Beat-count accuracy across ${n} rounds (dashed line = 75%)`
          : `Schandry IAcc trajectory (${n} runs · emerald ring = exhale-gated)`
        : intuitive
          ? `Rolling sync score across ${n} rounds (50% = guessing)`
          : `5-trial rolling Whitehead accuracy (${n} runs · 50% chance line)`,
      padL,
      height - 4
    );
  }, []);

  const hasHighHrWarning = delayPlan.isHighHrClamped && tab === 'WHITEHEAD';
  const exhaleGateBlocked = exhaleGatedFocus && !respGate.canStartTrial;
  const trialControlsLocked = isRunningActive;

  const canStartSchandry = hasLiveSignal && !exhaleGateBlocked;
  const canStartWhitehead =
    hasLiveSignal && whiteheadTimingValid && !isMasterMuted && !exhaleGateBlocked;

  const coachingCueText = useMemo(() => {
    if (sqi.isDegraded && hasLiveSignal) {
      return isIntuitive
        ? 'Your strap signal is noisy right now — pause briefly, wet or snug the strap, and wait for steady beats before scoring.'
        : `Signal quality degraded (${sqi.artifactPct}% artifacts) — baseline persistence is paused until clean NN intervals resume.`;
    }
    if (schandrySummary.meanAccPct !== null) {
      if (lens === 'INTUITIVE') {
        return `Your average pulse accuracy is ${schandrySummary.meanAccPct}% across ${schandrySummary.count} round${schandrySummary.count === 1 ? '' : 's'}. Soft, unhurried out-breaths quiet chest muscles so each beat feels clearer.`;
      }
      return `Average Schandry IAcc is ${schandrySummary.meanAccPct}% (mean bias ${
        schandrySummary.meanBiasBeats !== null && schandrySummary.meanBiasBeats > 0 ? '+' : ''
      }${schandrySummary.meanBiasBeats ?? 0} beats); quiet exhalations amplify arterial baroreceptor afferents reaching insular cortex.`;
    }
    if (lens === 'INTUITIVE') {
      return 'Keep your hands off your wrist and neck — rest quiet attention in your chest. The gentle thump is easiest to notice near the end of an out-breath.';
    }
    return 'Rest attention gently on the sternum without taking a manual pulse; subtle systolic recoil and vagal-afferent HEP gain peak near the end of an exhale.';
  }, [sqi.isDegraded, sqi.artifactPct, hasLiveSignal, schandrySummary, lens, isIntuitive]);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={copy.title}
      subtitle={copy.subtitle}
      icon={<HeartPulse className="w-4 h-4 text-rose-400" />}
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
          label={tab === 'SCHANDRY' ? copy.headerSchLabel : copy.headerWhLabel}
          value={
            tab === 'SCHANDRY'
              ? schandrySummary.meanAccPct !== null
                ? `${schandrySummary.meanAccPct}%`
                : '--'
              : isIntuitive
                ? whAccuracyPct !== null
                  ? `${whAccuracyPct}%`
                  : '--'
                : sdtStats !== null
                  ? sdtStats.dPrime.toFixed(2)
                  : '--'
          }
          accentColor={isDarkMode ? '#fb7185' : '#e11d48'}
        />
      }
      audioOverride={{
        active: hasAnyAudioEnabled && !isMasterMuted,
        onToggle: handleHeaderAudioToggle,
        onStop: muteAllLocalAudio,
        onPreempt: () => {
          interoceptionAudio.stop();
          sensoryCueEngine.cancelSpeech();
        },
        reportInRail: hasAnyAudioEnabled && !isMasterMuted && isRunningActive,
        profileLabel: isIntuitive
          ? 'Heartbeat Test Tones & Cues'
          : 'Interoception HEP Audio (R-Peak Synth)',
        tuningSummary: isMasterMuted
          ? 'Master Muted'
          : hasAnyAudioEnabled
            ? `${activeAudioCount} cue layer${activeAudioCount === 1 ? '' : 's'} armed`
            : 'Audio Off'
      }}
      coachingPrefix={copy.coachingPrefix}
      coachingAccentColor={isDarkMode ? '#fb7185' : '#e11d48'}
      coachingCue={coachingCueText}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Demo / Session-Only Hardware Guard Notice */}
        {isDemoSession && (
          <div
            role="status"
            className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
              isDarkMode
                ? 'bg-cyan-950/30 border-cyan-500/35 text-cyan-200'
                : 'bg-cyan-50 border-cyan-300 text-cyan-900'
            }`}
          >
            <span>
              {isSimulating
                ? isIntuitive
                  ? 'Practice Demo Mode — your rounds stay temporary and will never overwrite your real heartbeat history.'
                  : 'Simulator Mode — trial logs and MAIA ratings remain session-only and never persist to real hardware baselines.'
                : isIntuitive
                  ? 'No heart sensor connected — connect your chest strap to save real progress.'
                  : 'Hardware disconnected — session view only; real localStorage baselines are locked until a live sensor connects.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">
              {realSchandryTrials.length + realWhTrials.length} real saved
            </span>
          </div>
        )}

        {/* SQI Protection Banner (epochRejected or artifactRate > 20%) */}
        {sqi.isDegraded && hasLiveSignal && (
          <div
            role="status"
            className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
              isDarkMode
                ? 'bg-amber-950/35 border-amber-500/45 text-amber-200'
                : 'bg-amber-50 border-amber-400 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>
                {isIntuitive
                  ? 'Signal noise detected — sit still and check strap contact. Saving to your real history is paused until beats settle.'
                  : 'Signal Quality Gate active (>20% beat artifacts or epoch rejected) — real baseline persistence is paused until clean NN beats return.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0 tabular-nums">
              {sqi.artifactPct > 0 ? `${sqi.artifactPct}% artifacts` : 'Epoch rejected'}
            </span>
          </div>
        )}

        {/* Transient Protocol / Audio / Exhale-Gate Notice */}
        {protocolNotice && (
          <div
            role="status"
            className={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 ${
              protocolNotice.tone === 'rose'
                ? isDarkMode
                  ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
                : protocolNotice.tone === 'emerald'
                  ? isDarkMode
                    ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : protocolNotice.tone === 'cyan'
                    ? isDarkMode
                      ? 'bg-cyan-950/35 border-cyan-500/40 text-cyan-200'
                      : 'bg-cyan-50 border-cyan-300 text-cyan-900'
                    : isDarkMode
                      ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                      : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{protocolNotice.text}</span>
          </div>
        )}

        {/* Primary Action Strip: Protocol Switcher + Status + Blinded Sensor + Exhale Gate + Opt-In Audio */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl
                ariaLabel="Interoception protocol selector"
                value={tab}
                onChange={nextTab => {
                  setTab(nextTab);
                  if (schandryPhase !== 'IDLE' || whPhase !== 'IDLE') cancelActiveProtocol();
                }}
                accent="rose"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'SCHANDRY', label: copy.schandryTab },
                  { value: 'WHITEHEAD', label: copy.whiteheadTab }
                ]}
              />

              <span
                className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${statusBadge.cls}`}
              >
                {statusBadge.label}
              </span>
            </>
          }
          right={
            <>
              <span
                className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums whitespace-nowrap ${
                  isBlinded
                    ? isDarkMode
                      ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                      : 'bg-rose-50 border-rose-300 text-rose-800'
                    : isDarkMode
                      ? 'bg-slate-900/60 border-slate-800 text-slate-300'
                      : 'bg-slate-100 border-slate-300 text-slate-700'
                }`}
                title={
                  isIntuitive
                    ? 'Your heart rate is hidden during a test so it cannot give you hints'
                    : 'Heart rate is automatically hidden during active trials to preserve true blind testing'
                }
              >
                {isBlinded
                  ? isIntuitive
                    ? 'Heart rate hidden'
                    : 'BPM Blinded'
                  : hasLiveSignal
                    ? `${Math.round(bpm)} ${isIntuitive ? 'beats/min' : 'BPM'}`
                    : isIntuitive
                      ? 'Awaiting sensor'
                      : 'No Signal'}
              </span>

              <ActionToggleButton
                active={exhaleGatedFocus}
                disabled={trialControlsLocked}
                onClick={() => setExhaleGatedFocus(v => !v)}
                icon={<Wind size={11} />}
                label={copy.exhaleToggle}
                accent="emerald"
                isDarkMode={isDarkMode}
                title="PMC11016802: Strictly gate trial onset and Whitehead tones to exhalation when cortical HEP gain peaks"
              />

              <ActionToggleButton
                active={showAudioDrawer || (hasAnyAudioEnabled && !isMasterMuted)}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={
                  hasAnyAudioEnabled && !isMasterMuted ? (
                    <Volume2 size={11} />
                  ) : (
                    <VolumeX size={11} />
                  )
                }
                label={
                  isMasterMuted
                    ? 'Muted'
                    : hasAnyAudioEnabled
                      ? `Audio (${activeAudioCount})`
                      : 'Audio Off'
                }
                accent="rose"
                isDarkMode={isDarkMode}
                title="Opt-in trial tones, chimes, and eyes-closed spoken guidance (all OFF by default on mount)"
              />
            </>
          }
        />

        {/* Collapsible Opt-In Audio & Voice Drawer (strictly OFF by default, synced to AudioArbiter) */}
        {showAudioDrawer && (
          <div
            className={`p-3 rounded-lg border space-y-2.5 ${
              isDarkMode ? 'bg-slate-900/55 border-slate-800/90' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span
                className={`font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}
              >
                {isIntuitive
                  ? 'Optional Test Sounds (all start muted)'
                  : 'Opt-In Interoception Audio Layers (Synced to AudioArbiter)'}
              </span>
              {isMasterMuted ? (
                <span
                  className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                    isDarkMode
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                  }`}
                >
                  Global App Mute Active
                </span>
              ) : (
                hasAnyAudioEnabled && (
                  <button
                    type="button"
                    onClick={muteAllLocalAudio}
                    className={`text-[10px] font-mono underline ${
                      isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Turn All Off
                  </button>
                )
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {(
                [
                  {
                    key: 'whiteheadTones' as const,
                    title: isIntuitive ? '8 Pulse Beeps' : 'Whitehead R-Peak Tones',
                    desc: isIntuitive
                      ? 'Short beeps for Sync vs. Delayed test'
                      : '587 Hz sine scheduled at R+200 / R+500 ms',
                    preview: () => interoceptionAudio.scheduleWhiteheadTone(20, 587.33, 60, 0)
                  },
                  {
                    key: 'protocolChimes' as const,
                    title: isIntuitive ? 'Start & End Chimes' : 'Protocol Chimes',
                    desc: isIntuitive
                      ? 'Soft chimes to begin and finish counting'
                      : 'Crystal open, singing bowl close, hit/miss',
                    preview: () => interoceptionAudio.playChime('open')
                  },
                  {
                    key: 'spokenGuide' as const,
                    title: isIntuitive ? 'Spoken Instructions' : 'Spoken Eyes-Closed Guide',
                    desc: isIntuitive
                      ? 'Calm voice prompts while eyes stay closed'
                      : 'Web Speech cues for blind trial transitions',
                    preview: () =>
                      sensoryCueEngine.speak('Close your eyes and rest attention on your chest.', {
                        interrupt: true,
                        force: true
                      })
                  }
                ] as const
              ).map(layer => {
                const active = audioPrefs[layer.key] && !isMasterMuted;
                return (
                  <div
                    key={layer.key}
                    className={`flex flex-col justify-between gap-2 p-2.5 rounded-lg border ${
                      active
                        ? isDarkMode
                          ? 'bg-rose-950/25 border-rose-500/40'
                          : 'bg-rose-50 border-rose-300'
                        : isDarkMode
                          ? 'bg-slate-950/50 border-slate-800'
                          : 'bg-white border-slate-200'
                    }`}
                  >
                    <label className="flex items-start gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={active}
                        disabled={isMasterMuted}
                        onChange={e => updateAudioPrefs({ [layer.key]: e.target.checked })}
                        className="mt-0.5 accent-rose-500"
                      />
                      <span className="min-w-0">
                        <span
                          className={`block font-medium text-[11px] leading-snug ${
                            isDarkMode ? 'text-slate-100' : 'text-slate-900'
                          }`}
                        >
                          {layer.title}
                        </span>
                        <span
                          className={`block text-[10px] leading-snug ${
                            isDarkMode ? 'text-slate-400' : 'text-slate-600'
                          }`}
                        >
                          {layer.desc}
                        </span>
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={isMasterMuted}
                      onClick={layer.preview}
                      className={`self-start px-2 py-0.5 rounded border text-[10px] font-mono transition-colors disabled:opacity-40 ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                          : 'border-slate-300 text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      Hear Preview
                    </button>
                  </div>
                );
              })}
            </div>

            <div
              className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${
                isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    sensoryCueEngine.updateConfig({
                      visualPulseEnabled: !sensoryCfg.visualPulseEnabled
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    sensoryCfg.visualPulseEnabled
                      ? isDarkMode
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-amber-50 text-amber-800 border-amber-300'
                      : isDarkMode
                        ? 'bg-slate-900/60 text-slate-400 border-slate-800'
                        : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {sensoryCfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
                  <span>Visual Halo {sensoryCfg.visualPulseEnabled ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowVoiceStudio(v => !v)}
                  aria-expanded={showVoiceStudio}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    showVoiceStudio
                      ? isDarkMode
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-amber-50 text-amber-800 border-amber-300'
                      : isDarkMode
                        ? 'bg-slate-900/60 text-slate-300 border-slate-800 hover:border-slate-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span>Voice Style</span>
                  <ChevronDown
                    size={11}
                    className={`transition-transform ${showVoiceStudio ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  Master Vol {Math.round(sensoryCfg.masterVolume * 100)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={sensoryCfg.masterVolume}
                  onChange={e =>
                    sensoryCueEngine.updateConfig({ masterVolume: parseFloat(e.target.value) })
                  }
                  aria-label="Interoception master audio volume"
                  className="w-24 accent-rose-500 cursor-pointer"
                />
              </div>
            </div>

            {showVoiceStudio && (
              <div
                className={`p-2.5 rounded-lg border ${
                  isDarkMode
                    ? 'bg-slate-950/60 border-slate-800/80'
                    : 'bg-white border-slate-200'
                }`}
              >
                <VoiceCustomizerPanel isDarkMode={isDarkMode} compact />
              </div>
            )}
          </div>
        )}

        {/* Instant Post-Trial Feedback Banners */}
        {tab === 'SCHANDRY' && lastSchandryFeedback && schandryPhase === 'IDLE' && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center gap-2 ${
              lastSchandryFeedback.accuracy >= 0.75
                ? isDarkMode
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : isDarkMode
                  ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <Sparkles size={13} className="shrink-0 opacity-80" />
            <span className="min-w-0 break-words">
              You felt <strong>{lastSchandryFeedback.countedBeats}</strong> of{' '}
              <strong>{lastSchandryFeedback.actualBeats}</strong> real heartbeats —{' '}
              <strong>{Math.round(lastSchandryFeedback.accuracy * 100)}%</strong> accuracy (
              {lastSchandryFeedback.biasBeats === 0
                ? 'exact match'
                : lastSchandryFeedback.biasBeats < 0
                  ? `undercounted by ${Math.abs(lastSchandryFeedback.biasBeats)}`
                  : `overcounted by ${lastSchandryFeedback.biasBeats}`}
              )
              {lastSchandryFeedback.exhaleGated ? ' · Exhale-gated onset' : ''}
              {lastSchandryFeedback.sqiFlagged
                ? ' · SQI noisy (not saved to baseline)'
                : lastSchandryFeedback.isDemo
                  ? ' · Demo (not saved)'
                  : ''}
              .
            </span>
          </div>
        )}

        {tab === 'WHITEHEAD' && lastWhFeedback && whPhase === 'IDLE' && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center gap-2 ${
              lastWhFeedback.correct
                ? isDarkMode
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : isDarkMode
                  ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <Sparkles size={13} className="shrink-0 opacity-80" />
            <span className="min-w-0 break-words">
              {lastWhFeedback.correct ? 'Spot on — ' : 'Missed — '}
              those 8 tones were{' '}
              <strong>
                {lastWhFeedback.condition === 'SYNC_200'
                  ? isIntuitive
                    ? 'In-Sync with your pulse'
                    : 'In-Sync (R + 200 ms systole)'
                  : isIntuitive
                    ? 'Delayed in the quiet pause'
                    : `Delayed (R + ${lastWhFeedback.delayMs} ms diastole)`}
              </strong>
              {lastWhFeedback.exhaleGated ? ' · Exhale-gated HEP' : ''}
              {lastWhFeedback.sqiFlagged
                ? ' · SQI noisy (not saved)'
                : lastWhFeedback.isDemo
                  ? ' · Demo (not saved)'
                  : ''}
              .
            </span>
          </div>
        )}

        {/* Exhale-Gated HEP Linkage Strip & Phase Split Comparison (PMC11016802) */}
        {(exhaleGatedFocus || exhaleStats.exhaleCount > 0 || respGate.hasBreathSource) && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono ${
              isDarkMode
                ? 'bg-slate-900/55 border-slate-800 text-slate-300'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className={
                  exhaleGateBlocked
                    ? isDarkMode
                      ? 'text-amber-300 font-semibold'
                      : 'text-amber-800 font-semibold'
                    : respGate.isExhaleWindow && exhaleGatedFocus
                      ? isDarkMode
                        ? 'text-emerald-300 font-semibold'
                        : 'text-emerald-700 font-semibold'
                      : isDarkMode
                        ? 'text-slate-300'
                        : 'text-slate-700'
                }
              >
                {exhaleGatedFocus
                  ? !respGate.hasBreathSource
                    ? isIntuitive
                      ? 'Exhale Focus needs the Breathing Guide or chest strap breathing active'
                      : 'Exhale Gate Armed: start Breath Pacer or Polar ACC to fire trials'
                    : respGate.isExhaleWindow
                      ? isIntuitive
                        ? 'Out-Breath Active (Clearest Pulse Window)'
                        : 'EXHALE GATE OPEN (PEAK HEP GAIN)'
                      : isIntuitive
                        ? 'Waiting for Out-Breath (gating trials to expiration)'
                        : `Exhale Gate Holding (${respGate.respPhase} · awaiting expiration)`
                  : isIntuitive
                    ? 'Out-Breath vs. In-Breath Split'
                    : 'Exhale vs. Inhale HEP Split'}
              </span>

              {liveRespRateLabel && (
                <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
                  · {liveRespRateLabel}
                </span>
              )}

              {/* Unified Breath Pacer Linkage Actions (never duplicates pacer) */}
              {exhaleGatedFocus && !respGate.hasBreathSource && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleStartLinkedPacer}
                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
                      isDarkMode
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                        : 'bg-emerald-50 border-emerald-400 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    Start Breath Pacer (6.0/m)
                  </button>
                  {onOpenBreathPacer && (
                    <button
                      type="button"
                      onClick={onOpenBreathPacer}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-300 hover:text-white'
                          : 'border-slate-300 text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <ExternalLink size={10} />
                      <span>Open Pacer</span>
                    </button>
                  )}
                </div>
              )}

              {respGate.breathSourceKind === 'PACER' && (onStopPacer || dockedBreath?.onToggleRun) && (
                <button
                  type="button"
                  onClick={handleStopLinkedPacer}
                  className={`px-2 py-0.5 rounded border text-[10px] transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-400 hover:text-slate-200'
                      : 'border-slate-300 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Stop Pacer
                </button>
              )}
            </div>

            <span className={`tabular-nums shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              Exhale:{' '}
              <strong className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>
                {tab === 'SCHANDRY'
                  ? exhaleStats.exhaleSchAcc !== null
                    ? `${exhaleStats.exhaleSchAcc}%`
                    : '--'
                  : exhaleStats.exhaleWhAcc !== null
                    ? `${exhaleStats.exhaleWhAcc}%`
                    : '--'}
              </strong>{' '}
              | Inhale:{' '}
              <strong className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                {tab === 'SCHANDRY'
                  ? exhaleStats.inhaleSchAcc !== null
                    ? `${exhaleStats.inhaleSchAcc}%`
                    : '--'
                  : exhaleStats.inhaleWhAcc !== null
                    ? `${exhaleStats.inhaleWhAcc}%`
                    : '--'}
              </strong>
            </span>
          </div>
        )}

        {/* Active Protocol Stage */}
        <EyesClosedPulseFrame
          intensity={isRunningActive ? 0.72 : 0.14}
          accentHex="#f43f5e"
          active={isRunningActive}
          isDarkMode={isDarkMode}
        >
          <div
            className={`p-4 sm:p-5 flex flex-col gap-4 ${
              isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'
            }`}
          >
            <div
              className={`w-full h-40 sm:h-44 rounded-lg border overflow-hidden ${
                isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
              }`}
            >
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={drawInteroCanvas}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Ring showing the pulse part and the quiet pause of each heartbeat'
                    : 'Cardiac systolic R+200ms vs diastolic R+500ms interoception phase ring'
                }
              />
            </div>

            {tab === 'SCHANDRY' ? (
              <div className="flex flex-col items-center text-center gap-3.5">
                <div
                  className={`flex flex-wrap items-center justify-center gap-2 text-xs font-mono ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  <span className="text-[10px] uppercase tracking-wider">
                    {isIntuitive ? 'Length:' : 'Window:'}
                  </span>
                  {([25, 35, 45] as const).map(sec => (
                    <button
                      key={sec}
                      type="button"
                      disabled={schandryPhase === 'PREP' || schandryPhase === 'COUNTING'}
                      onClick={() => setWindowSec(sec)}
                      className={`px-2.5 py-1 rounded border text-xs tabular-nums transition-colors ${
                        windowSec === sec
                          ? isDarkMode
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : 'bg-rose-50 text-rose-800 border-rose-400'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                            : 'border-slate-300 text-slate-700 hover:text-slate-950'
                      } disabled:opacity-40`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>

                {schandryPhase === 'IDLE' && (
                  <>
                    <p
                      className={`text-xs max-w-md leading-relaxed ${
                        isDarkMode ? 'text-slate-300' : 'text-slate-700'
                      }`}
                    >
                      {isIntuitive
                        ? 'Keep your hands off your pulse and close your eyes. After a 3-second settle, silently count every heartbeat you feel inside your chest until the window ends.'
                        : 'Close your eyes without taking a manual pulse. After a 3 s eyes-closed lead-in, silently count every heartbeat felt across the blinded window (BPM & timer stay masked).'}
                    </p>
                    <button
                      type="button"
                      disabled={!canStartSchandry}
                      onClick={startSchandry}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Play size={14} fill="currentColor" />
                      <span>
                        {!hasLiveSignal
                          ? isIntuitive
                            ? 'Waiting for Heartbeat Signal'
                            : 'Awaiting Live Heartbeats'
                          : exhaleGateBlocked
                            ? 'Start Breath Pacer for Exhale Gate'
                            : `Begin ${windowSec}s Blind Count`}
                      </span>
                    </button>
                  </>
                )}

                {schandryPhase === 'PREP' && (
                  <div className="flex flex-col items-center gap-2.5 py-1">
                    <div
                      className={`text-sm font-semibold ${
                        waitingExhaleGate
                          ? isDarkMode
                            ? 'text-emerald-300'
                            : 'text-emerald-700'
                          : isDarkMode
                            ? 'text-amber-300'
                            : 'text-amber-700'
                      }`}
                    >
                      {waitingExhaleGate
                        ? 'Holding for Exhale onset...'
                        : 'Close your eyes and settle into your chest...'}
                    </div>
                    <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {waitingExhaleGate
                        ? 'Exhale-Gated HEP active — the blind counting window opens strictly as your next exhalation begins.'
                        : audioPrefs.protocolChimes && !isMasterMuted
                          ? 'Counting begins automatically on the opening crystal chime.'
                          : 'Counting begins automatically in 3 seconds (enable Audio for chimes or voice cues).'}
                    </p>
                    <button
                      type="button"
                      onClick={cancelActiveProtocol}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-300 hover:text-white'
                          : 'border-slate-300 text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <Square size={11} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  </div>
                )}

                {schandryPhase === 'COUNTING' && (
                  <div className="flex flex-col items-center gap-2.5 py-1">
                    <div
                      className={`text-sm font-semibold ${
                        isDarkMode ? 'text-rose-300' : 'text-rose-700'
                      }`}
                    >
                      {isIntuitive
                        ? 'Feel every heartbeat quietly...'
                        : 'Blind Counting Window Active'}
                    </div>
                    <p
                      className={`text-xs font-mono ${
                        isDarkMode ? 'text-slate-400' : 'text-slate-600'
                      }`}
                    >
                      {isIntuitive
                        ? 'Keep your eyes closed until the counting window finishes.'
                        : 'Countdown & BPM hidden to prevent time-estimation confounds.'}
                    </p>
                    <button
                      type="button"
                      onClick={cancelActiveProtocol}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-300 hover:text-white'
                          : 'border-slate-300 text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <Square size={11} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  </div>
                )}

                {schandryPhase === 'INPUT' && (
                  <form
                    onSubmit={submitSchandryCount}
                    className="flex flex-col sm:flex-row items-center justify-center gap-2.5 w-full"
                  >
                    <input
                      type="number"
                      min={0}
                      max={200}
                      autoFocus
                      value={countedInput}
                      onChange={e => setCountedInput(e.target.value)}
                      placeholder="Beats felt (e.g. 26)"
                      className={`px-3.5 py-2 rounded-lg border font-mono text-sm w-full sm:w-48 max-w-xs ${
                        isDarkMode
                          ? 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-500'
                          : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400'
                      }`}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                      >
                        <Check size={14} />
                        <span>Score Trial</span>
                      </button>
                      <button
                        type="button"
                        onClick={cancelActiveProtocol}
                        className={`px-3 py-2 rounded-lg border text-xs transition-colors ${
                          isDarkMode
                            ? 'border-slate-700 text-slate-300 hover:text-white'
                            : 'border-slate-300 text-slate-700 hover:text-slate-950'
                        }`}
                      >
                        Discard
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center text-center gap-3.5">
                {!whiteheadTimingValid && (
                  <div
                    className={`inline-flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono text-left max-w-lg ${
                      isDarkMode
                        ? 'bg-rose-500/10 border-rose-500/35 text-rose-300'
                        : 'bg-rose-50 border-rose-300 text-rose-800'
                    }`}
                  >
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <span>
                      Polar H10 raw PMD ECG (or Simulator) is required for Whitehead R+200 ms vs.
                      R+500 ms discrimination. Standard BLE HRM (0x2A37) packets have 0-1000 ms
                      notification jitter, which randomizes systole vs. diastole.
                    </span>
                  </div>
                )}

                {isMasterMuted && (
                  <div
                    className={`inline-flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono text-left max-w-lg ${
                      isDarkMode
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                        : 'bg-amber-50 border-amber-400 text-amber-900'
                    }`}
                  >
                    <VolumeX size={14} className="shrink-0 mt-0.5" />
                    <span>
                      Global master audio is muted — unmute app audio to hear the 8 R-peak-locked
                      Whitehead discrimination tones.
                    </span>
                  </div>
                )}

                <div
                  className={`inline-flex items-start gap-2 px-3 py-1.5 rounded-lg border text-[10px] font-mono text-left max-w-lg ${
                    isDarkMode
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-300/90'
                      : 'bg-amber-50 border-amber-300 text-amber-900'
                  }`}
                >
                  <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                  <span>
                    Use wired headphones or built-in speakers — Bluetooth audio adds 150-250 ms
                    output latency and shifts R+200 ms tones into diastole.
                  </span>
                </div>

                {hasHighHrWarning && (
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-mono ${
                      isDarkMode
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}
                  >
                    <AlertTriangle size={12} />
                    <span>
                      {delayPlan.isOverlapRisk
                        ? `Very high HR (${Math.round(bpm)} BPM) — RR cycle (${Math.round(delayPlan.rrMs)} ms) narrows systole/diastole separation; rest before scoring.`
                        : isIntuitive
                          ? `Your heart is fast (${Math.round(bpm)} beats/min), so the delayed tone is shifted to R+${delayPlan.delayedMs} ms to stay clear.`
                          : `Elevated HR (${Math.round(bpm)} BPM) — delayed tone auto-clamped to R+${delayPlan.delayedMs} ms mid-diastole.`}
                    </span>
                  </div>
                )}

                {whPhase === 'IDLE' && (
                  <>
                    <p
                      className={`text-xs max-w-md leading-relaxed ${
                        isDarkMode ? 'text-slate-300' : 'text-slate-700'
                      }`}
                    >
                      {isIntuitive ? (
                        <>
                          You will hear 8 short tones linked to your real heartbeats — either{' '}
                          <span
                            className={`font-medium ${
                              isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                            }`}
                          >
                            in sync
                          </span>{' '}
                          with each pulse or{' '}
                          <span
                            className={`font-medium ${
                              isDarkMode ? 'text-amber-400' : 'text-amber-700'
                            }`}
                          >
                            delayed
                          </span>{' '}
                          in the quiet pause between beats. Close your eyes and feel which one it
                          is.
                        </>
                      ) : (
                        <>
                          Eight short tones fire directly from your live R-peaks — either
                          synchronously at{' '}
                          <span
                            className={`font-mono ${
                              isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                            }`}
                          >
                            R + 200 ms
                          </span>{' '}
                          (systole) or delayed at{' '}
                          <span
                            className={`font-mono ${
                              isDarkMode ? 'text-amber-400' : 'text-amber-700'
                            }`}
                          >
                            R + {delayPlan.delayedMs} ms
                          </span>{' '}
                          (diastole). The phase ring stays blinded until you judge.
                        </>
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={!canStartWhitehead}
                      onClick={startWhiteheadTrial}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Play size={14} fill="currentColor" />
                      <span>
                        {!whiteheadTimingValid
                          ? 'Requires Polar H10 PMD ECG'
                          : isMasterMuted
                            ? 'Unmute App Audio for Whitehead Tones'
                            : !hasLiveSignal
                              ? 'Awaiting Live Heartbeats'
                              : exhaleGateBlocked
                                ? 'Start Breath Pacer for Exhale Gate'
                                : !audioPrefs.whiteheadTones
                                  ? isIntuitive
                                    ? 'Enable Beeps & Start 8-Tone Test'
                                    : 'Arm R-Peak Tones & Start Trial (8 Tones)'
                                  : isIntuitive
                                    ? 'Start 8-Tone Listening Test'
                                    : 'Start Whitehead Trial (8 Tones)'}
                      </span>
                    </button>
                  </>
                )}

                {whPhase === 'LISTENING' && (
                  <div className="flex flex-col items-center gap-2.5 py-1">
                    <div
                      className={`text-xl font-mono font-semibold tabular-nums ${
                        waitingExhaleGate
                          ? isDarkMode
                            ? 'text-emerald-400'
                            : 'text-emerald-700'
                          : isDarkMode
                            ? 'text-amber-400'
                            : 'text-amber-700'
                      }`}
                    >
                      {whAwaitingSpeech
                        ? 'Preparing tones...'
                        : waitingExhaleGate
                          ? `Tone ${whTonesPlayed} / 8 · Waiting for Exhale`
                          : `Tone ${whTonesPlayed} / 8`}
                    </div>
                    <p className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {whAwaitingSpeech
                        ? 'Waiting for spoken instructions to finish before Tone 1.'
                        : waitingExhaleGate
                          ? !respGate.hasBreathSource
                            ? 'Breath source paused — resume Breath Pacer or Polar ACC to fire remaining exhale-gated tones.'
                            : 'Exhale-Gated HEP active — next tone fires strictly on your next expiratory heartbeat.'
                          : isIntuitive
                            ? 'Listen with eyes closed... feel whether the beeps land on your pulse or between beats.'
                            : 'Listening blinded... sensing systolic alignment vs. diastolic delay.'}
                    </p>
                    <button
                      type="button"
                      onClick={cancelActiveProtocol}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-300 hover:text-white'
                          : 'border-slate-300 text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <Square size={11} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  </div>
                )}

                {whPhase === 'JUDGING' && (
                  <div className="flex flex-col items-center gap-3">
                    <div
                      className={`flex items-center gap-1.5 text-xs font-mono ${
                        isDarkMode ? 'text-slate-400' : 'text-slate-600'
                      }`}
                    >
                      <Keyboard size={13} />
                      <span>
                        {isIntuitive
                          ? 'Press S if it was with your pulse, D if delayed'
                          : 'Press S (In-Sync) or D (Delayed)'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => submitWhiteheadJudgment('SYNC_200')}
                        className="px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
                      >
                        {isIntuitive ? 'In-Sync with Pulse (S)' : 'In-Sync · R+200ms (S)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => submitWhiteheadJudgment('DELAY_500')}
                        className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
                      >
                        {isIntuitive ? 'Delayed / Off-Beat (D)' : 'Delayed · Diastole (D)'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </EyesClosedPulseFrame>

        {/* Provenance-Tagged Tri-Lens Metric Readouts */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricReadout
              label={copy.schandryMetric}
              value={schandrySummary.meanAccPct !== null ? schandrySummary.meanAccPct : '--'}
              unit={schandrySummary.meanAccPct !== null ? '%' : undefined}
              provenance={schandryProvenance}
              sublabel={
                schandrySummary.count > 0
                  ? schandrySummary.meanAccPct !== null && schandrySummary.meanAccPct >= 75
                    ? `Strong inner radar (${schandrySummary.count} runs)`
                    : `Building sensitivity (${schandrySummary.count} runs)`
                  : 'Run a silent beat count'
              }
              accentColor={
                schandrySummary.meanAccPct !== null && schandrySummary.meanAccPct >= 75
                  ? isDarkMode
                    ? '#10b981'
                    : '#047857'
                  : isDarkMode
                    ? '#fb7185'
                    : '#e11d48'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.whiteheadMetric}
              value={whAccuracyPct !== null ? whAccuracyPct : '--'}
              unit={whAccuracyPct !== null ? '%' : undefined}
              provenance={whiteheadProvenance}
              sublabel={
                activeWhTrials.length > 0
                  ? `${whCorrectCount} of ${activeWhTrials.length} calls right`
                  : 'Try Sync or Delayed?'
              }
              accentColor={
                whAccuracyPct !== null && whAccuracyPct >= 70
                  ? isDarkMode
                    ? '#10b981'
                    : '#047857'
                  : undefined
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.coherenceMetric}
              value={isLiveWarm ? Math.round(coherenceScore) : '--'}
              unit={isLiveWarm ? '%' : undefined}
              provenance={hardwareLiveProvenance}
              sublabel={
                !hasLiveSignal
                  ? 'Connect heart sensor'
                  : !isLiveWarm
                    ? `Warming up (${warmupBeats}/${WARMUP_BEATS_REQUIRED} beats)`
                    : 'Quieter body = clearer pulse'
              }
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
            <MetricReadout
              label={copy.schandryMetric}
              value={schandrySummary.meanAccPct !== null ? schandrySummary.meanAccPct : '--'}
              unit={schandrySummary.meanAccPct !== null ? '%' : undefined}
              provenance={schandryProvenance}
              tooltip="Schandry (1981) Interoceptive Accuracy: 1 - |N_actual - N_counted| / N_actual. Mean bias shows systematic undercounting (-) or overcounting (+)."
              sublabel={
                schandrySummary.count > 0
                  ? `${schandrySummary.count} runs · bias ${
                      schandrySummary.meanBiasBeats !== null && schandrySummary.meanBiasBeats > 0
                        ? '+'
                        : ''
                    }${schandrySummary.meanBiasBeats ?? 0}`
                  : '0 windows'
              }
              accentColor={
                schandrySummary.meanAccPct !== null && schandrySummary.meanAccPct >= 75
                  ? isDarkMode
                    ? '#10b981'
                    : '#047857'
                  : isDarkMode
                    ? '#fb7185'
                    : '#e11d48'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.whiteheadMetric}
              value={whAccuracyPct !== null ? whAccuracyPct : '--'}
              unit={whAccuracyPct !== null ? '%' : undefined}
              provenance={whiteheadProvenance}
              tooltip="Percent of Whitehead 8-tone R-peak discrimination trials correctly classified as systolic (R+200 ms) vs. diastolic (R+500 ms)."
              sublabel={`${whCorrectCount}/${activeWhTrials.length} correct`}
              accentColor={
                whAccuracyPct !== null && whAccuracyPct >= 70
                  ? isDarkMode
                    ? '#10b981'
                    : '#047857'
                  : undefined
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.sdtMetric}
              value={sdtStats !== null ? sdtStats.dPrime.toFixed(2) : '--'}
              provenance="MODEL"
              tooltip="Signal Detection Theory sensitivity d' = Z(Hit) - Z(FalseAlarm) with Hautus log-linear correction. Criterion c < 0 leans Sync; c > 0 leans Delayed."
              sublabel={
                sdtStats !== null
                  ? `c = ${sdtStats.criterionC >= 0 ? '+' : ''}${sdtStats.criterionC.toFixed(2)} · p=${sdtStats.aboveChanceP < 0.001 ? '<.001' : sdtStats.aboveChanceP.toFixed(2)}`
                  : 'Need >=4 balanced trials'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.coherenceMetric}
              value={isLiveWarm ? Math.round(coherenceScore) : '--'}
              unit={isLiveWarm ? '%' : undefined}
              provenance={hardwareLiveProvenance}
              tooltip="Live HRV coherence context logged automatically during every Schandry and Whitehead trial."
              sublabel={
                !hasLiveSignal
                  ? 'Awaiting sensor'
                  : !isLiveWarm
                    ? `Warming up (${warmupBeats}/${WARMUP_BEATS_REQUIRED} bts)`
                    : 'Autonomic Quietness'
              }
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Trial History Log + Smooth 60 FPS Monotone-Spline Calibration Trajectory */}
        {((tab === 'SCHANDRY' && activeSchandryTrials.length > 0) ||
          (tab === 'WHITEHEAD' && activeWhTrials.length > 0)) && (
          <div
            className={`rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b text-[10px] font-mono ${
                isDarkMode
                  ? 'border-slate-800/60 text-slate-400'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              <span>
                {tab === 'SCHANDRY'
                  ? `Beat-Count Trials (${activeSchandryTrials.length})${isDemoSession ? ' · Session-only (not saved)' : ''}`
                  : `Sync/Delay Trials (${activeWhTrials.length})${isDemoSession ? ' · Session-only (not saved)' : ''}`}
              </span>
              <div className="flex flex-wrap items-center gap-3">
                {!isIntuitive && (
                  <button
                    type="button"
                    onClick={exportCsv}
                    className={`inline-flex items-center gap-1 transition-colors ${
                      isDarkMode ? 'hover:text-rose-300' : 'hover:text-rose-700'
                    }`}
                  >
                    <Download size={11} /> Export CSV
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (isDemoSession) {
                      // Clearing demo trials NEVER touches persisted real hardware baselines
                      if (tab === 'SCHANDRY') {
                        setDemoSchandryTrials([]);
                        setLastSchandryFeedback(null);
                      } else {
                        setDemoWhTrials([]);
                        setLastWhFeedback(null);
                      }
                      return;
                    }
                    if (tab === 'SCHANDRY') {
                      setRealSchandryTrials([]);
                      setLastSchandryFeedback(null);
                      saveStoredIntero({ schandry: [], whitehead: realWhRef.current });
                    } else {
                      setRealWhTrials([]);
                      setLastWhFeedback(null);
                      saveStoredIntero({ schandry: realSchandryRef.current, whitehead: [] });
                    }
                  }}
                  className={`inline-flex items-center gap-1 transition-colors ${
                    isDarkMode ? 'hover:text-slate-200' : 'hover:text-slate-900'
                  }`}
                >
                  <RotateCcw size={11} /> {isDemoSession ? 'Clear Demo' : 'Clear'}
                </button>
              </div>
            </div>

            {/* Smooth Monotone-Spline Calibration Trajectory (60 fps CanvasStage, cached outside draw loop) */}
            {trendCache.points.length >= 2 && (
              <div
                className={`w-full h-24 border-b ${
                  isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
                }`}
              >
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={drawTrendCanvas}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Interoceptive accuracy calibration trajectory across trials"
                />
              </div>
            )}

            <div
              className={`max-h-44 overflow-y-auto divide-y ${
                isDarkMode ? 'divide-slate-800/40' : 'divide-slate-200/80'
              }`}
            >
              {tab === 'SCHANDRY'
                ? activeSchandryTrials.slice(0, 10).map((t, i) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 text-xs tabular-nums"
                    >
                      <span
                        className={`font-mono text-[10px] ${
                          isDarkMode ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        #{activeSchandryTrials.length - i} · {t.durationSec}s
                        {t.exhaleGated ? ' · EXH' : ''}
                        {t.sqiFlagged ? ' · SQI' : ''}
                      </span>
                      <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                        {isIntuitive ? (
                          <>
                            Felt <strong>{t.countedBeats}</strong> of{' '}
                            <strong>{t.actualBeats}</strong> beats
                          </>
                        ) : (
                          <span className="font-mono">
                            {t.countedBeats} / {t.actualBeats} ({t.biasBeats > 0 ? `+${t.biasBeats}` : t.biasBeats})
                          </span>
                        )}
                      </span>
                      <span
                        className={`font-mono font-medium ${
                          t.accuracy >= 0.75
                            ? isDarkMode
                              ? 'text-emerald-400'
                              : 'text-emerald-700'
                            : isDarkMode
                              ? 'text-rose-400'
                              : 'text-rose-700'
                        }`}
                      >
                        {Math.round(t.accuracy * 100)}%{isIntuitive ? ' match' : ''}
                      </span>
                      <span
                        className={`font-mono text-[10px] ${
                          isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                        }`}
                      >
                        {isIntuitive ? `Calm ${t.meanCoherence}%` : `Coh ${t.meanCoherence}%`}
                      </span>
                      {!isIntuitive && (
                        <span
                          className={`font-mono text-[10px] ${
                            isDarkMode ? 'text-slate-500' : 'text-slate-500'
                          }`}
                        >
                          {new Date(t.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                      )}
                    </div>
                  ))
                : activeWhTrials.slice(0, 12).map((t, i) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 text-xs tabular-nums"
                    >
                      <span
                        className={`font-mono text-[10px] ${
                          isDarkMode ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        #{activeWhTrials.length - i}
                        {t.exhaleGated ? ' · EXH' : ''}
                        {t.sqiFlagged ? ' · SQI' : ''}
                      </span>
                      <span
                        className={`font-mono ${
                          t.condition === 'SYNC_200'
                            ? isDarkMode
                              ? 'text-cyan-400'
                              : 'text-cyan-700'
                            : isDarkMode
                              ? 'text-amber-400'
                              : 'text-amber-700'
                        }`}
                      >
                        {isIntuitive
                          ? t.condition === 'SYNC_200'
                            ? 'In-Sync'
                            : 'Delayed'
                          : t.condition === 'SYNC_200'
                            ? 'R+200ms'
                            : `R+${t.delayMs}ms`}
                      </span>
                      {!isIntuitive && (
                        <span className={`font-mono ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                          Call: {t.response === 'SYNC_200' ? 'Sync' : 'Delay'}
                        </span>
                      )}
                      <span
                        className={`font-mono font-medium ${
                          t.correct
                            ? isDarkMode
                              ? 'text-emerald-400'
                              : 'text-emerald-700'
                            : isDarkMode
                              ? 'text-rose-400'
                              : 'text-rose-700'
                        }`}
                      >
                        {isIntuitive ? (t.correct ? 'Correct' : 'Missed') : t.correct ? 'HIT' : 'MISS'}
                      </span>
                      <span
                        className={`font-mono text-[10px] ${
                          isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                        }`}
                      >
                        {isIntuitive ? `Calm ${t.meanCoherence}%` : `Coh ${t.meanCoherence}%`}
                      </span>
                    </div>
                  ))}
            </div>
          </div>
        )}

        {/* Mid-Frequency Attentional Effort (0.08-0.15 Hz) & MAIA-Lite Interoceptive Sensibility */}
        <div
          className={`rounded-xl border p-3.5 space-y-3 ${
            isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div
                className={`text-xs font-semibold ${
                  isDarkMode ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                {copy.maiaHeading}
              </div>
              <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {copy.maiaSubtitle}
              </div>
            </div>
            <div className="font-mono tabular-nums text-xs flex flex-wrap items-center gap-3 shrink-0">
              <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                {copy.maiaMfLabel}:{' '}
                {diagnostics?.porgesBohrerRsa?.ready
                  ? `${diagnostics.porgesBohrerRsa.mfAttentionPower.toFixed(1)}%`
                  : '--'}
              </span>
              <span
                className={
                  diagnostics?.porgesBohrerRsa?.mfWorkloadState === 'HIGH_COGNITIVE_LOAD'
                    ? isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                    : diagnostics?.porgesBohrerRsa?.mfWorkloadState === 'LOW_LOAD'
                      ? isDarkMode
                        ? 'text-emerald-400'
                        : 'text-emerald-700'
                      : isDarkMode
                        ? 'text-slate-400'
                        : 'text-slate-600'
                }
              >
                {diagnostics?.porgesBohrerRsa?.ready
                  ? isIntuitive
                    ? diagnostics.porgesBohrerRsa.mfWorkloadState === 'HIGH_COGNITIVE_LOAD'
                      ? 'BUSY MIND'
                      : diagnostics.porgesBohrerRsa.mfWorkloadState === 'LOW_LOAD'
                        ? 'RELAXED MIND'
                        : 'MODERATE FOCUS'
                    : diagnostics.porgesBohrerRsa.mfWorkloadState.replace(/_/g, ' ')
                  : isIntuitive
                    ? 'SETTLING'
                    : 'CALIBRATING'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 items-stretch text-xs font-mono tabular-nums">
            {(
              [
                ['noticing', isIntuitive ? 'Body Noticing' : 'MAIA Noticing'],
                ['attention', isIntuitive ? 'Steady Focus' : 'Attention Reg.'],
                ['trusting', isIntuitive ? 'Body Trust' : 'Body Trusting']
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className={`p-2.5 rounded-lg border flex flex-col justify-between gap-1.5 min-w-0 ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div
                  className={`flex justify-between gap-1 text-[10px] ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`font-semibold ${
                      isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                    }`}
                  >
                    {maiaScores[key]}/5
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={maiaScores[key]}
                  onChange={e => updateMaia(key, Number(e.target.value))}
                  className="w-full accent-cyan-500 cursor-pointer"
                />
              </label>
            ))}

            <div
              className={`p-2.5 rounded-lg border flex flex-col justify-between min-w-0 ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {copy.maiaCompareLabel}
              </div>
              <div
                className={`text-sm font-semibold ${
                  isDarkMode ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                {maiaCalib.sensibilityPct}%
                <span
                  className={`text-[11px] ml-1.5 font-normal ${
                    isDarkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  vs {maiaCalib.empiricalIaccPct !== null ? `${maiaCalib.empiricalIaccPct}%` : '--'}
                </span>
              </div>
              <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {maiaCalib.alignment === 'UNSCORED'
                  ? isIntuitive
                    ? 'Run a count to compare'
                    : 'MAIA mean / Schandry IAcc'
                  : maiaCalib.alignment === 'CALIBRATED'
                    ? 'Well calibrated'
                    : maiaCalib.alignment === 'OVERCONFIDENT'
                      ? `+${maiaCalib.gapPct}% above IAcc`
                      : `${maiaCalib.gapPct}% below IAcc`}
              </div>
            </div>
          </div>

          {maiaSessionOnlyNote && (
            <div
              className={`text-[10px] font-mono ${
                isDarkMode ? 'text-amber-300/90' : 'text-amber-800'
              }`}
            >
              Session preview only — connect real heart hardware to save your MAIA-lite baseline.
            </div>
          )}
        </div>

        <DualLensPanel
          laymanTitle="Feeling Your Heartbeat from the Inside"
          laymanBody="This lab measures how clearly your brain hears your own pulse without touching your wrist or neck. Silent counting tests how many real beats you feel; Sync vs. Delayed tests whether you can tell a beep lined up with your heartbeat apart from one placed in the quiet pause between beats."
          laymanTakeaway="Gentle out-breaths relax your chest wall and make your heartbeat much easier to notice."
          classicalTitle="Empirical Cardiac Interoception (Schandry & Whitehead Paradigms)"
          classicalBody="Quantifies interoceptive accuracy using the two gold-standard psychophysiological protocols: silent heartbeat counting (Schandry 1981) and R-peak-locked 200 ms vs. 500 ms tone discrimination (Whitehead 1977). Higher accuracy correlates with stronger cortical Heartbeat-Evoked Potential (HEP) amplitude in insular and somatosensory cortex, which peaks during exhalation (PMC11016802)."
          classicalFormula="IAcc = 1 - |N_real - N_counted| / N_real · d' = Z(Hit) - Z(FA) · c = -0.5*(Z(Hit) + Z(FA))"
          frontierTitle="Heart-Brain Afferent Channel Calibration"
          frontierBody="Burleson & Schwartz (2005) and Garfinkel et al. (2015) frame cardiac interoception across three dissociable dimensions: objective accuracy (IAcc / d'), subjective sensibility (MAIA), and metacognitive insight. Gating perception to quiet expiration reduces respiratory motor gating and sharpens arterial baroreceptor afferent precision."
          frontierCitation="Schandry (1981) Psychophysiology · Whitehead (1977) · Garfinkel et al. (2015) · PMC11016802"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
