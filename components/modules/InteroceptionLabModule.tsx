import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { HeartPulse } from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import type { CanvasDrawContext } from '../shared/CanvasStage';
import {
  MetricProvenance,
  ScienceLens,
  useLens
} from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { InteroceptionIntuitiveBento } from './interoception/InteroceptionIntuitiveBento';
import { InteroceptionEmpiricalBento } from './interoception/InteroceptionEmpiricalBento';
import {
  buildInteroIntuitiveCoaching,
  computeInteroIntuitiveSummary
} from './interoception/interoceptionIntuitiveCanvas';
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
    title: 'Heartbeat Sense',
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
  const drawInteroCanvas = useCallback(({ ctx, width, height, elapsed, dt, calm }: CanvasDrawContext) => {
    const st = visualStateRef.current;
    const dark = st.isDarkMode;
    const intuitive = st.isIntuitive;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

    ctx.clearRect(0, 0, width, height);
    if (!intuitive) {
      ctx.fillStyle = dark ? '#060910' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);
    }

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
      // The dot says where in the beat we are; the middle says how long one turn takes
      ctx.fillText(intuitive ? 'ONE BEAT' : calm('turn', `RR ${Math.round(targetRrMs)} ms`), cx, cy + 4);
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
    if (!intuitive) {
      ctx.fillStyle = dark ? '#070b13' : '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }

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

  const handleClearActiveTrials = useCallback(() => {
    if (isDemoSession) {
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
  }, [isDemoSession, tab]);

  const handleTogglePacer = useCallback(() => {
    if (isPacerRunning) {
      handleStopLinkedPacer();
    } else {
      handleStartLinkedPacer();
    }
  }, [isPacerRunning, handleStartLinkedPacer, handleStopLinkedPacer]);

  const interoSummary = useMemo(
    () =>
      computeInteroIntuitiveSummary({
        tab,
        isBlinded,
        hasLiveSignal,
        isLiveWarm,
        countMeanAccPct: schandrySummary.meanAccPct,
        countRuns: schandrySummary.count,
        syncAccPct: whAccuracyPct,
        syncRuns: activeWhTrials.length,
        lastCountTrial: lastSchandryFeedback
          ? {
              countedBeats: lastSchandryFeedback.countedBeats,
              actualBeats: lastSchandryFeedback.actualBeats,
              accuracy: lastSchandryFeedback.accuracy,
              biasBeats: lastSchandryFeedback.biasBeats,
              durationSec: lastSchandryFeedback.durationSec
            }
          : null,
        lastSyncTrial: lastWhFeedback
          ? { condition: lastWhFeedback.condition, correct: lastWhFeedback.correct }
          : null,
        exhaleSchAcc: exhaleStats.exhaleSchAcc,
        inhaleSchAcc: exhaleStats.inhaleSchAcc,
        exhaleWhAcc: exhaleStats.exhaleWhAcc,
        inhaleWhAcc: exhaleStats.inhaleWhAcc,
        coherenceScore
      }),
    [
      tab,
      isBlinded,
      hasLiveSignal,
      isLiveWarm,
      schandrySummary,
      whAccuracyPct,
      activeWhTrials.length,
      lastSchandryFeedback,
      lastWhFeedback,
      exhaleStats,
      coherenceScore
    ]
  );

  const interoCoaching = useMemo(
    () =>
      buildInteroIntuitiveCoaching({
        tab,
        schandryPhase,
        whPhase,
        whTonesPlayed,
        waitingExhaleGate,
        hasLiveSignal,
        sqiDegraded: sqi.isDegraded,
        isMasterMuted,
        whiteheadTimingValid,
        lastCountTrial: lastSchandryFeedback
          ? {
              countedBeats: lastSchandryFeedback.countedBeats,
              actualBeats: lastSchandryFeedback.actualBeats,
              accuracy: lastSchandryFeedback.accuracy
            }
          : null,
        lastSyncTrial: lastWhFeedback
          ? { condition: lastWhFeedback.condition, correct: lastWhFeedback.correct }
          : null
      }),
    [
      tab,
      schandryPhase,
      whPhase,
      whTonesPlayed,
      waitingExhaleGate,
      hasLiveSignal,
      sqi.isDegraded,
      isMasterMuted,
      whiteheadTimingValid,
      lastSchandryFeedback,
      lastWhFeedback
    ]
  );

  const mfPowerText = diagnostics?.porgesBohrerRsa?.ready
    ? `${diagnostics.porgesBohrerRsa.mfAttentionPower.toFixed(1)}%`
    : '--';
  const mfWorkloadState = diagnostics?.porgesBohrerRsa?.ready
    ? diagnostics.porgesBohrerRsa.mfWorkloadState.replace(/_/g, ' ')
    : 'CALIBRATING';

  const coachingCueText = useMemo(() => {
    if (sqi.isDegraded && hasLiveSignal) {
      return `Signal quality degraded (${sqi.artifactPct}% artifacts) - baseline persistence is paused until clean NN intervals resume.`;
    }
    if (schandrySummary.meanAccPct !== null) {
      return `Average Schandry IAcc is ${schandrySummary.meanAccPct}% (mean bias ${
        schandrySummary.meanBiasBeats !== null && schandrySummary.meanBiasBeats > 0 ? '+' : ''
      }${schandrySummary.meanBiasBeats ?? 0} beats); quiet exhalations amplify arterial baroreceptor afferents reaching insular cortex.`;
    }
    return 'Rest attention gently on the sternum without taking a manual pulse; subtle systolic recoil and vagal-afferent HEP gain peak near the end of an exhale.';
  }, [sqi.isDegraded, sqi.artifactPct, hasLiveSignal, schandrySummary]);

  const redrawKey = `${tab}-${schandryPhase}-${whPhase}-${whTonesPlayed}-${waitingExhaleGate ? 1 : 0}-${isDarkMode ? 1 : 0}-${isIntuitive ? 1 : 0}-${hasLiveSignal ? 1 : 0}`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={copy.title}
      subtitle={copy.subtitle}
      icon={<HeartPulse className="w-4 h-4 text-rose-700 dark:text-rose-400" />}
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
      journeyValue={schandrySummary.meanAccPct}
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
        buttonLabel: isMasterMuted ? 'Muted' : hasAnyAudioEnabled ? 'Audio On' : 'Audio',
        profileLabel: isIntuitive
          ? 'Heartbeat Test Tones & Cues'
          : 'Interoception HEP Audio (R-Peak Synth)',
        tuningSummary: isMasterMuted
          ? 'Master Muted'
          : hasAnyAudioEnabled
            ? `${activeAudioCount} cue layer${activeAudioCount === 1 ? '' : 's'} armed`
            : 'Audio Off'
      }}
      coachingPrefix={isIntuitive ? undefined : copy.coachingPrefix}
      coachingAccentColor={isDarkMode ? '#fb7185' : '#e11d48'}
      coachingCue={isIntuitive ? undefined : coachingCueText}
    >
      {isIntuitive ? (
        <InteroceptionIntuitiveBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          tab={tab}
          setTab={setTab}
          windowSec={windowSec}
          setWindowSec={setWindowSec}
          schandryPhase={schandryPhase}
          whPhase={whPhase}
          whTonesPlayed={whTonesPlayed}
          countedInput={countedInput}
          setCountedInput={setCountedInput}
          bpm={bpm}
          hasLiveSignal={hasLiveSignal}
          isBlinded={isBlinded}
          isRunningActive={isRunningActive}
          whiteheadTimingValid={whiteheadTimingValid}
          exhaleGatedFocus={exhaleGatedFocus}
          onToggleExhaleGate={() => setExhaleGatedFocus(v => !v)}
          pacerActive={Boolean(isPacerRunning)}
          onTogglePacer={handleTogglePacer}
          isMasterMuted={isMasterMuted}
          audioPrefs={audioPrefs}
          onUpdateAudioPrefs={updateAudioPrefs}
          onMuteAllLocalAudio={muteAllLocalAudio}
          audioNotice={protocolNotice?.text ?? null}
          onDismissAudioNotice={() => setProtocolNotice(null)}
          canStartSchandry={canStartSchandry}
          canStartWhitehead={canStartWhitehead}
          onStartSchandry={startSchandry}
          onSubmitSchandryCount={submitSchandryCount}
          onStartWhitehead={startWhiteheadTrial}
          onSubmitWhiteheadJudgment={submitWhiteheadJudgment}
          onCancelActiveProtocol={cancelActiveProtocol}
          onClearActiveTrials={handleClearActiveTrials}
          activeSchandryTrials={activeSchandryTrials}
          activeWhTrials={activeWhTrials}
          trendPointsCount={trendCache.points.length}
          maiaScores={maiaScores}
          maiaCalib={maiaCalib}
          onUpdateMaia={updateMaia}
          summary={interoSummary}
          coaching={interoCoaching}
          drawInteroCanvas={drawInteroCanvas}
          drawTrendCanvas={drawTrendCanvas}
          redrawKey={redrawKey}
        />
      ) : (
        <InteroceptionEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          tab={tab}
          setTab={setTab}
          windowSec={windowSec}
          setWindowSec={setWindowSec}
          schandryPhase={schandryPhase}
          whPhase={whPhase}
          whTonesPlayed={whTonesPlayed}
          whAwaitingSpeech={whAwaitingSpeech}
          waitingExhaleGate={waitingExhaleGate}
          countedInput={countedInput}
          setCountedInput={setCountedInput}
          bpm={bpm}
          coherenceScore={coherenceScore}
          hasLiveSignal={hasLiveSignal}
          isLiveWarm={isLiveWarm}
          warmupBeats={warmupBeats}
          warmupRequired={WARMUP_BEATS_REQUIRED}
          isBlinded={isBlinded}
          isRunningActive={isRunningActive}
          isDemoSession={isDemoSession}
          whiteheadTimingValid={whiteheadTimingValid}
          hasHighHrWarning={hasHighHrWarning}
          delayPlan={delayPlan}
          sqi={sqi}
          exhaleGatedFocus={exhaleGatedFocus}
          setExhaleGatedFocus={setExhaleGatedFocus}
          exhaleGateBlocked={exhaleGateBlocked}
          respGate={respGate}
          liveRespRateLabel={liveRespRateLabel}
          exhaleStats={exhaleStats}
          isMasterMuted={isMasterMuted}
          audioPrefs={audioPrefs}
          activeAudioCount={activeAudioCount}
          hasAnyAudioEnabled={hasAnyAudioEnabled}
          showAudioDrawer={showAudioDrawer}
          setShowAudioDrawer={setShowAudioDrawer}
          showVoiceStudio={showVoiceStudio}
          setShowVoiceStudio={setShowVoiceStudio}
          sensoryCfg={sensoryCfg}
          onUpdateSensoryConfig={patch => sensoryCueEngine.updateConfig(patch)}
          protocolNotice={protocolNotice}
          statusBadge={statusBadge}
          copy={copy}
          lastSchandryFeedback={lastSchandryFeedback}
          lastWhFeedback={lastWhFeedback}
          activeSchandryTrials={activeSchandryTrials}
          activeWhTrials={activeWhTrials}
          realTrialsTotal={realSchandryTrials.length + realWhTrials.length}
          schandrySummary={schandrySummary}
          whCorrectCount={whCorrectCount}
          whAccuracyPct={whAccuracyPct}
          sdtStats={sdtStats}
          hardwareLiveProvenance={hardwareLiveProvenance}
          schandryProvenance={schandryProvenance}
          whiteheadProvenance={whiteheadProvenance}
          trendPointsCount={trendCache.points.length}
          maiaScores={maiaScores}
          maiaCalib={maiaCalib}
          maiaSessionOnlyNote={maiaSessionOnlyNote}
          mfPowerText={mfPowerText}
          mfWorkloadState={mfWorkloadState}
          onUpdateMaia={updateMaia}
          canStartSchandry={canStartSchandry}
          canStartWhitehead={canStartWhitehead}
          onStartSchandry={startSchandry}
          onSubmitSchandryCount={submitSchandryCount}
          onStartWhitehead={startWhiteheadTrial}
          onSubmitWhiteheadJudgment={submitWhiteheadJudgment}
          onCancelActiveProtocol={cancelActiveProtocol}
          onUpdateAudioPrefs={updateAudioPrefs}
          onMuteAllLocalAudio={muteAllLocalAudio}
          onPreviewTone={() => interoceptionAudio.scheduleWhiteheadTone(20, 587.33, 60, 0)}
          onPreviewChime={() => interoceptionAudio.playChime('open')}
          onPreviewVoice={() =>
            sensoryCueEngine.speak('Close your eyes and rest attention on your chest.', {
              interrupt: true,
              force: true
            })
          }
          onStartLinkedPacer={handleStartLinkedPacer}
          onStopLinkedPacer={handleStopLinkedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onExportCsv={exportCsv}
          onClearActiveTrials={handleClearActiveTrials}
          drawInteroCanvas={drawInteroCanvas}
          drawTrendCanvas={drawTrendCanvas}
        />
      )}
    </ModuleWrapper>
  );
};
