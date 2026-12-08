import React, { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import {
  AlertTriangle,
  Drum,
  Globe,
  Headphones,
  Power,
  RotateCcw,
  Save,
  Square,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  Waves,
  Wind
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { AlphaMetrics, BreathPhase } from '../../types';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge, DockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  SpectrumFluid,
  WaveformFluid,
  glide,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import {
  BINAURAL_MAX_BEAT_HZ,
  EMPTY_TUNER_LOCK_RECORDS,
  LATTICE_F_MAX,
  LATTICE_F_MIN,
  MAX_LOCK_HARMONIC,
  TUNER_MIN_VALID_BPM,
  TUNER_WARMUP_BEATS,
  TunerLockRecords,
  TunerOperationalState,
  clearTunerLockRecords,
  computeHarmonicProximitySpectrum,
  computeHarmonicTargetsInBpmRange,
  computeSchumannReferenceScore,
  evaluateTunerOperationalState,
  harmonicOrder,
  loadTunerLockRecords,
  lockQualityFromDeviation,
  mergeTunerLockRecord,
  octaveFoldCarrier,
  prepareExciterWaveModel,
  resolveTunerProvenance,
  ringRadiusLog,
  sampleExciterWaveAtAge,
  saveTunerLockRecords
} from '../../services/tunerDsp';
import {
  DEFAULT_KICK_CONFIG,
  DEFAULT_KICK_PRESETS,
  DEFAULT_REVERB_CONFIG,
  DEFAULT_REVERB_PRESETS,
  GENTLE_EARTH_PRESET,
  HarmonicChannel,
  KickConfig,
  KickPreset,
  LATTICE_CHANNELS,
  LATTICE_META,
  LatticeType,
  PlanetaryPreset,
  ReverbConfig,
  ReverbPreset
} from './planetary/planetaryTypes';
import { PlanetaryAudioEngine } from './planetary/planetaryAudioEngine';
import {
  ConductorInput,
  ConductorSummary,
  findNearestLock,
  lockDeviation,
  PlanetaryConductor
} from './planetary/planetaryConductor';
import {
  KickDesignerPanel,
  LatticeStackPanel,
  PrecisionSlider,
  ReverbDesignerPanel
} from './planetary/PlanetarySubPanels';

interface Props {
  metrics: AlphaMetrics;
  bpm: number;
  /** Beat-to-beat RR intervals in ms. When present, the cardiac kick replays your real rhythm. */
  rrIntervals?: number[];
  coherence: number;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
  id: string;
  index: number;
  isMinimized: boolean;
  isDragOver?: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
  /** Optional SQI / hardware / cross-channel / unified Breath Pacer props from App.tsx */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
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
}

type ViewMode = 'FOCUS' | 'LAB';
type ConsoleTab = 'LATTICE' | 'KICK' | 'SPACE';
type FadeMinutes = 0 | 5 | 10 | 20;

const TRACE_WINDOW_SEC = 60;
const TRACE_COLUMNS = 181; // 0.33 s grid across 60 s window
const SPEC_BINS = 128;

const EMPTY_ALPHA: AlphaMetrics = {
  schumannScore: 0,
  isLocked: false,
  brainState: 'CALIBRATING',
  voiceMessage: 'Waiting...',
  bestLockType: 'NONE',
  bestLockHarmonic: 0,
  targetFreq: 7.83,
  currentFreq: 0,
  schumannTarget: 7.83,
  schumannDeviation: 999
};

const INITIAL_SUMMARY: ConductorSummary = {
  hasSignal: false,
  smoothBpm: 0,
  rrDriven: false,
  validRrCount: 0,
  lastSignalWallMs: 0,
  isStale: false
};

// ---------- Safe persistence for user-authored synth sound patches ----------
const safeLoad = <T,>(key: string, isValid: (v: unknown) => v is T): T | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValid(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const safeStore = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: synth patches stay in memory for this session.
  }
};

const isPresetArray = <T,>(field: string) => (v: unknown): v is T[] =>
  Array.isArray(v) &&
  v.every((p) => p && typeof p === 'object' && typeof (p as any).id === 'string' && field in (p as any));

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const lensLabel = (lens: ScienceLens) =>
  lens === 'INTUITIVE' ? 'Intuitive' : lens === 'CLASSICAL' ? 'Empirical' : 'Frontier';

const formatCanvasCaption = (
  lens: ScienceLens,
  opState: TunerOperationalState,
  winner: HarmonicChannel | null | undefined,
  exciterHz: number,
  validRrCount: number,
  compact: boolean
): string => {
  if (opState === 'DISCONNECTED') {
    return lens === 'INTUITIVE'
      ? 'Waiting for your heartbeat'
      : lens === 'CLASSICAL'
        ? 'STANDBY · NO CARDIAC EXCITER'
        : 'AWAITING CARDIAC OSCILLATOR';
  }
  if (opState === 'WARMUP') {
    const clamped = Math.min(TUNER_WARMUP_BEATS, validRrCount);
    return lens === 'INTUITIVE'
      ? `Settling rhythm (${clamped}/${TUNER_WARMUP_BEATS} beats)`
      : `CALIBRATING EXCITER (${clamped}/${TUNER_WARMUP_BEATS} NN)`;
  }
  if (opState === 'SQI_GATED') {
    return lens === 'INTUITIVE'
      ? 'Signal noise · lock paused'
      : 'SQI GATE ACTIVE · LOCK PAUSED';
  }
  if (opState === 'STALE') {
    return lens === 'INTUITIVE'
      ? 'Heartbeat paused · waiting for beats'
      : 'STREAM STALLED (>8 s) · LOCK PAUSED';
  }
  if (winner) {
    const n = Math.max(1, harmonicOrder(winner.freq, exciterHz));
    if (lens === 'INTUITIVE') {
      return compact
        ? `In tune · ${winner.name}`
        : `In tune with ${LATTICE_META[winner.type as Exclude<LatticeType, 'HEART'>].label} (${winner.name})`;
    }
    if (lens === 'CLASSICAL') {
      return compact
        ? `LOCK · ${winner.name} (${n}x)`
        : `LOCKED · ${winner.name} ${winner.freq.toFixed(2)} Hz · n = ${n}`;
    }
    return compact
      ? `COUPLED · ${winner.name} (${n}x)`
      : `CAVITY COUPLING · ${winner.name} ~ ${n}x cardiac f0`;
  }
  if (opState === 'MANUAL') {
    return lens === 'INTUITIVE'
      ? `Manual preview · ${(exciterHz * 60).toFixed(1)} beats/min`
      : `MANUAL MODEL · ${exciterHz.toFixed(3)} Hz · OFF-LOCK`;
  }
  if (lens === 'INTUITIVE') return 'Between reference notes, drifting gently';
  if (lens === 'CLASSICAL') return `EXCITER ${exciterHz.toFixed(3)} Hz · NO LOCK (n <= ${MAX_LOCK_HARMONIC})`;
  return `FREE-RUNNING ${exciterHz.toFixed(3)} Hz · OFF-RESONANCE`;
};

export const PlanetaryTunerModule: React.FC<Props> = ({
  metrics,
  bpm: externalBpm,
  rrIntervals,
  coherence,
  mode,
  theme,
  isDarkMode = true,
  id,
  index,
  isMinimized,
  isDragOver,
  onToggleMinimize,
  onDragStart,
  onDragOver,
  onDrop,
  onOpenInfo,
  onTogglePower,
  isPowered = true,
  epochRejected = false,
  artifactRate = 0,
  isConnected,
  isSimulating,
  chestRespBpm,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;
  const lens = globalLens;
  const isIntuitive = lens === 'INTUITIVE';

  // View & Console state
  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [activeTab, setActiveTab] = useState<ConsoleTab>('LATTICE');
  const [selectedLattice, setSelectedLattice] = useState<Exclude<LatticeType, 'HEART'>>('EARTH');
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [selectedRingId, setSelectedRingId] = useState<string | null>(null);

  // Audio state: strictly OFF on mount, synced to global audioArbiter mute
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [droneMuted, setDroneMuted] = useState(false);
  const [kickMuted, setKickMuted] = useState(false);
  const [fadeMinutes, setFadeMinutes] = useState<FadeMinutes>(0);
  const [fadeRemainingMin, setFadeRemainingMin] = useState<number | null>(null);

  // Exciter source state
  const [isSimulatingBpm, setIsSimulatingBpm] = useState(false);
  const [localBpm, setLocalBpm] = useState(58.7);
  const [summary, setSummary] = useState<ConductorSummary>(INITIAL_SUMMARY);
  const [analyzerSnap, setAnalyzerSnap] = useState<AlphaMetrics>(metrics);
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());

  // Hardware-only lock streak & records state
  const [lockStreakSec, setLockStreakSec] = useState(0);
  const [sessionBestStreakSec, setSessionBestStreakSec] = useState(0);
  const [records, setRecords] = useState<TunerLockRecords>(() => loadTunerLockRecords());

  // Unified Breath Pacer bridge mirror (never spawns an internal breath pacer)
  const [bridgeSnap, setBridgeSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );

  // Synth voice parameters & patches
  const [volumes, setVolumes] = useState<Record<string, number>>(GENTLE_EARTH_PRESET.volumes);
  const [mutes, setMutes] = useState<Record<string, boolean>>(GENTLE_EARTH_PRESET.mutes);
  const [stackMutes, setStackMutes] = useState<Record<string, boolean>>(
    GENTLE_EARTH_PRESET.stackMutes || { EARTH: false, HEART: false, COSMIC: true, FLOW: true, INSIGHT: true }
  );
  const [binauralFreqs, setBinauralFreqs] = useState<Record<string, number>>(GENTLE_EARTH_PRESET.binauralFreqs);
  const [binauralLocks, setBinauralLocks] = useState<Record<string, boolean>>({
    EARTH: true,
    COSMIC: true,
    FLOW: true,
    INSIGHT: true,
    HEART: true
  });
  const [attackTime, setAttackTime] = useState(GENTLE_EARTH_PRESET.attackTime);
  const [releaseTime, setReleaseTime] = useState(GENTLE_EARTH_PRESET.releaseTime);
  const [isApertureActive, setIsApertureActive] = useState(true);

  const [kickConfig, setKickConfig] = useState<KickConfig>(DEFAULT_KICK_CONFIG);
  const [kickPresets, setKickPresets] = useState<KickPreset[]>(DEFAULT_KICK_PRESETS);
  const [activeKickPresetId, setActiveKickPresetId] = useState<string>('default_kick');

  const [reverbConfig, setReverbConfig] = useState<ReverbConfig>(DEFAULT_REVERB_CONFIG);
  const [reverbPresets, setReverbPresets] = useState<ReverbPreset[]>(DEFAULT_REVERB_PRESETS);
  const [activeReverbPresetId, setActiveReverbPresetId] = useState<string>('deep_space');

  const [presets, setPresets] = useState<PlanetaryPreset[]>([GENTLE_EARTH_PRESET]);
  const [activePresetId, setActivePresetId] = useState<string>(GENTLE_EARTH_PRESET.id);
  const [showPresetSave, setShowPresetSave] = useState(false);
  const [presetDraftName, setPresetDraftName] = useState('');

  // Engine & Conductor singletons scoped to this module instance
  const engineRef = useRef<PlanetaryAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PlanetaryAudioEngine();
  }

  const audioNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = setTimeout(() => setAudioNotice(null), 5000);
  }, []);

  const sqiGatedLive = !isSimulatingBpm && (Boolean(epochRejected) || artifactRate > 0.2);

  // Live inputs ref for the conductor clock
  const inputRef = useRef<ConductorInput>(null as unknown as ConductorInput);
  inputRef.current = {
    externalBpm,
    rrIntervals,
    isSimulatingBpm,
    localBpm,
    isConnected,
    sqiGated: sqiGatedLive,
    volumes,
    mutes,
    stackMutes,
    attackTime,
    releaseTime,
    coherence,
    isApertureActive,
    kickConfig,
    audioEnabled,
    droneMuted,
    kickMuted
  };
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;

  const conductorRef = useRef<PlanetaryConductor | null>(null);
  if (!conductorRef.current) {
    conductorRef.current = new PlanetaryConductor(
      engineRef.current,
      () => inputRef.current,
      (winner) => setActiveChannelId(winner),
      (s) => {
        setSummary((prev) =>
          prev.hasSignal === s.hasSignal &&
          prev.smoothBpm === s.smoothBpm &&
          prev.rrDriven === s.rrDriven &&
          prev.validRrCount === s.validRrCount &&
          prev.isStale === s.isStale &&
          prev.lastSignalWallMs === s.lastSignalWallMs
            ? prev
            : s
        );
        setAnalyzerSnap(metricsRef.current);
      }
    );
  }

  // Fluid visual caches (all heavy transforms run on data arrival, never per rAF)
  const exciterModelRef = useRef(prepareExciterWaveModel(rrIntervals, 90));
  const exciterPacketSeqRef = useRef(0);
  const exciterUpdatedMsRef = useRef(0);
  const exciterFluidRef = useRef(
    new WaveformFluid({ columns: TRACE_COLUMNS, windowSec: TRACE_WINDOW_SEC, omega: 7.5 })
  );
  const exciterXsRef = useRef(new Float32Array(TRACE_COLUMNS));
  const exciterYsRef = useRef(new Float32Array(TRACE_COLUMNS));

  const specFluidRef = useRef(new SpectrumFluid({ omega: 7.0, floor: 0 }));
  const specXsRef = useRef(new Float32Array(SPEC_BINS));
  const specYsRef = useRef(new Float32Array(SPEC_BINS));
  const specCacheRef = useRef(computeHarmonicProximitySpectrum(0, LATTICE_F_MIN, LATTICE_F_MAX, SPEC_BINS));

  const ringAlphaRef = useRef<Map<string, number>>(new Map());
  const lockGlideRef = useRef(0);
  const exciterHzGlideRef = useRef(0);

  // Interactive hover refs (never trigger React re-renders on pointermove)
  const latticeHoverRingRef = useRef<string | null>(null);
  const traceHoverXRef = useRef<number | null>(null);
  const specHoverXRef = useRef<number | null>(null);

  // Clean cached DSP reset whenever rrIntervals clears to []
  useEffect(() => {
    if (!rrIntervals || rrIntervals.length === 0) {
      exciterModelRef.current = prepareExciterWaveModel([]);
      exciterPacketSeqRef.current = 0;
      exciterUpdatedMsRef.current = 0;
      exciterFluidRef.current.reset();
      if (!isSimulatingBpm) {
        specFluidRef.current.reset();
        ringAlphaRef.current.clear();
        lockGlideRef.current = 0;
        exciterHzGlideRef.current = 0;
        setAnalyzerSnap(EMPTY_ALPHA);
        conductorRef.current?.reset();
      }
      return;
    }
    exciterModelRef.current = prepareExciterWaveModel(rrIntervals, 90);
    exciterPacketSeqRef.current += 1;
    exciterUpdatedMsRef.current = performance.now();
  }, [rrIntervals, isSimulatingBpm]);

  // Clear visual/lock caches on disconnect (unless user explicitly selected Manual BPM)
  useEffect(() => {
    if (isConnected === false && !isSimulatingBpm) {
      exciterModelRef.current = prepareExciterWaveModel([]);
      exciterFluidRef.current.reset();
      specFluidRef.current.reset();
      ringAlphaRef.current.clear();
      lockGlideRef.current = 0;
      exciterHzGlideRef.current = 0;
      setAnalyzerSnap(EMPTY_ALPHA);
      setLockStreakSec(0);
      conductorRef.current?.reset();
    }
  }, [isConnected, isSimulatingBpm]);

  // Load saved user synth sound patches once (validated; malformed storage ignored)
  useEffect(() => {
    const saved = safeLoad('ppl_presets', isPresetArray<PlanetaryPreset>('volumes'));
    if (saved) setPresets([GENTLE_EARTH_PRESET, ...saved.filter((p) => p.id !== GENTLE_EARTH_PRESET.id)]);
    const savedKicks = safeLoad('ppl_kick_presets', isPresetArray<KickPreset>('config'));
    if (savedKicks && savedKicks.length) setKickPresets(savedKicks);
    const savedReverbs = safeLoad('ppl_reverb_presets', isPresetArray<ReverbPreset>('config'));
    if (savedReverbs && savedReverbs.length) setReverbPresets(savedReverbs);
  }, []);

  // Subscribe to unified BreathSessionBridge (zero duplicate internal breath pacer)
  useEffect(() => {
    return breathSessionBridge.subscribe(setBridgeSnap);
  }, []);

  // Guarded opt-in audio controls (always synced with audioArbiter.isMuted())
  const disableAudio = useCallback(() => {
    engineRef.current?.stop();
    setAudioEnabled(false);
  }, []);

  const enableAudio = useCallback((): boolean => {
    if (!isPowered || isHidden) return false;
    if (audioArbiter.isMuted()) {
      setAudioEnabled(false);
      flashAudioNotice(
        isIntuitive
          ? 'App sound is muted — unmute master audio in the top bar first.'
          : 'Global master mute is active — unmute app audio to enable tuner synthesis.'
      );
      return false;
    }
    const eng = engineRef.current;
    if (!eng) return false;
    const started = eng.start(reverbConfig, binauralFreqs);
    if (!started) {
      setAudioEnabled(false);
      flashAudioNotice('Web Audio context unavailable or muted.');
      return false;
    }
    eng.setMasterLevel(1, 0.05);
    conductorRef.current?.invalidateAudio();
    setAudioNotice(null);
    setAudioEnabled(true);
    return true;
  }, [isPowered, isHidden, reverbConfig, binauralFreqs, isIntuitive, flashAudioNotice]);

  const toggleAudio = useCallback(() => {
    if (audioEnabled) disableAudio();
    else enableAudio();
  }, [audioEnabled, disableAudio, enableAudio]);

  // Register cleanly with AudioArbiter + subscribe to global master mute + dispose on unmount
  useEffect(() => {
    const unregister = audioArbiter.register('planetary_tuner', 'SYNTH', () => {
      engineRef.current?.stop();
      setAudioEnabled(false);
    });
    const unsubMute = audioArbiter.subscribeMute((muted) => {
      setMasterMuted(muted);
      if (muted) {
        engineRef.current?.stop();
        setAudioEnabled(false);
      }
    });
    return () => {
      unregister();
      unsubMute();
      if (audioNoticeTimerRef.current) clearTimeout(audioNoticeTimerRef.current);
      conductorRef.current?.stop();
      engineRef.current?.dispose();
    };
  }, []);

  // Pillar 1: Pause conductor + audio cleanly whenever hidden (minimized & unfocused) or powered off
  useEffect(() => {
    const c = conductorRef.current;
    if (!c) return;
    if (!isHidden && isPowered) {
      c.start();
    } else {
      c.stop();
      engineRef.current?.stop();
      setAudioEnabled(false);
    }
    return () => {
      c.stop();
    };
  }, [isHidden, isPowered]);

  useEffect(() => {
    engineRef.current?.updateReverb(reverbConfig);
  }, [reverbConfig]);

  useEffect(() => {
    engineRef.current?.updateBinauralBeats(binauralFreqs);
  }, [binauralFreqs]);

  // Session fade-out timer (paused whenever hidden, powered off, or audio off)
  useEffect(() => {
    if (!audioEnabled || fadeMinutes === 0 || isHidden || !isPowered) {
      setFadeRemainingMin(null);
      return;
    }
    const endsAt = Date.now() + fadeMinutes * 60_000;
    let fading = false;
    const check = () => {
      const left = endsAt - Date.now();
      setFadeRemainingMin(Math.max(0, Math.ceil(left / 60_000)));
      if (!fading && left <= 30_000) {
        fading = true;
        engineRef.current?.setMasterLevel(0, 8);
      }
      if (left <= 0) {
        disableAudio();
      }
    };
    check();
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
  }, [audioEnabled, fadeMinutes, isHidden, isPowered, disableAudio]);

  // Derived provenance, operational state, exciter metrics, and corridors
  const rawSmoothBpm = isSimulatingBpm ? localBpm : summary.smoothBpm;
  const hasActiveSignal = isSimulatingBpm ? localBpm > TUNER_MIN_VALID_BPM : summary.hasSignal;
  const warmedUpLive = isSimulatingBpm || !summary.rrDriven || summary.validRrCount >= TUNER_WARMUP_BEATS;

  const provenance = useMemo(
    () =>
      resolveTunerProvenance({
        isManualBpm: isSimulatingBpm,
        isConnected,
        isSimulating,
        hasLiveSignal: summary.hasSignal,
        warmedUp: warmedUpLive,
        epochRejected,
        artifactRate,
        lastSignalWallMs: summary.lastSignalWallMs,
        nowWallMs: clockNowMs
      }),
    [
      isSimulatingBpm,
      isConnected,
      isSimulating,
      summary.hasSignal,
      warmedUpLive,
      epochRejected,
      artifactRate,
      summary.lastSignalWallMs,
      clockNowMs
    ]
  );

  const opEval = useMemo(
    () =>
      evaluateTunerOperationalState({
        provenance,
        hasSignal: hasActiveSignal,
        rrDriven: summary.rrDriven,
        validRrCount: summary.validRrCount,
        hasActiveLock: Boolean(activeChannelId)
      }),
    [provenance, hasActiveSignal, summary.rrDriven, summary.validRrCount, activeChannelId]
  );

  const showLiveNumbers =
    opEval.state === 'LOCKED' ||
    opEval.state === 'SEEKING' ||
    opEval.state === 'MANUAL' ||
    opEval.state === 'SQI_GATED';
  const exciterBpm = showLiveNumbers && rawSmoothBpm > TUNER_MIN_VALID_BPM ? rawSmoothBpm : 0;
  const exciterHz = exciterBpm / 60;

  const activeChannel =
    opEval.canLock && activeChannelId
      ? LATTICE_CHANNELS.find((c) => c.id === activeChannelId) ?? null
      : null;
  const selectedRing = selectedRingId
    ? LATTICE_CHANNELS.find((c) => c.id === selectedRingId) ?? null
    : null;

  const nearest = useMemo(
    () => (activeChannel || !opEval.canLock ? null : findNearestLock(exciterBpm, mutes, stackMutes)),
    [activeChannel, opEval.canLock, exciterBpm, mutes, stackMutes]
  );

  const corridors = useMemo(
    () => computeHarmonicTargetsInBpmRange(LATTICE_CHANNELS, mutes, stackMutes, 40, 100),
    [mutes, stackMutes]
  );

  // Cache Lab harmonic proximity spectrum outside 60 fps draw loop
  useEffect(() => {
    specCacheRef.current = computeHarmonicProximitySpectrum(
      opEval.canLock ? exciterHz : 0,
      LATTICE_F_MIN,
      LATTICE_F_MAX,
      SPEC_BINS
    );
  }, [exciterHz, opEval.canLock]);

  const qualityChannel = activeChannel ?? nearest?.channel ?? null;
  const lockQuality =
    opEval.canLock && qualityChannel && exciterHz > 0
      ? lockQualityFromDeviation(lockDeviation(qualityChannel, exciterHz))
      : 0;
  const lockQualityPct = Math.round(lockQuality * 100);

  // Consistent Schumann Reference Score (always matches active Manual or Live exciter)
  const schumannRef = useMemo(() => {
    if (!opEval.canLock || !(exciterBpm > TUNER_MIN_VALID_BPM)) return null;
    if (!isSimulatingBpm && analyzerSnap.currentFreq > 0 && analyzerSnap.schumannDeviation < 900) {
      return {
        score: analyzerSnap.schumannScore,
        bestLockType: analyzerSnap.bestLockType,
        targetFreq: analyzerSnap.targetFreq,
        deviationHz: analyzerSnap.schumannDeviation
      };
    }
    return computeSchumannReferenceScore(exciterBpm);
  }, [opEval.canLock, exciterBpm, isSimulatingBpm, analyzerSnap]);

  // 1 Hz streak tracker + strictly hardware-only PR persistence + staleness clock
  const streakRef = useRef(0);
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const statsRef = useRef({
    opState: opEval.state,
    streakEligible: opEval.streakEligible,
    canPersistRecords: provenance.canPersistRecords,
    lockQualityPct,
    activeChannelId: activeChannel?.id ?? null
  });
  statsRef.current = {
    opState: opEval.state,
    streakEligible: opEval.streakEligible,
    canPersistRecords: provenance.canPersistRecords,
    lockQualityPct,
    activeChannelId: activeChannel?.id ?? null
  };

  useEffect(() => {
    if (isHidden || !isPowered) return;
    const t = setInterval(() => {
      const nowMs = Date.now();
      setClockNowMs(nowMs);
      const st = statsRef.current;

      if (st.streakEligible && st.activeChannelId) {
        const nextStreak = streakRef.current + 1;
        streakRef.current = nextStreak;
        setLockStreakSec(nextStreak);
        setSessionBestStreakSec((prev) => Math.max(prev, nextStreak));

        // Pillar 4: NEVER persist while simulating, manual BPM, disconnected, unverified, SQI-gated, or stale
        if (st.canPersistRecords) {
          const merged = mergeTunerLockRecord(
            recordsRef.current,
            {
              streakSec: nextStreak,
              lockedDeltaSec: 1,
              lockQualityPct: st.lockQualityPct,
              modeId: st.activeChannelId,
              nowMs
            },
            true
          );
          if (merged.changed) {
            recordsRef.current = merged.next;
            setRecords(merged.next);
            if (nextStreak % 5 === 0 || nextStreak === 1 || merged.next.bestLockStreakSec === nextStreak) {
              saveTunerLockRecords(merged.next, true);
            }
          }
        }
      } else if (st.opState !== 'SQI_GATED' && st.opState !== 'STALE') {
        // SQI noise / transient stall pauses streaks cleanly; real off-lock or disconnect resets streak
        if (streakRef.current !== 0) {
          streakRef.current = 0;
          setLockStreakSec(0);
        }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [isHidden, isPowered]);

  // Preset handlers (user-authored synth patches)
  const applyMasterPreset = (p: PlanetaryPreset) => {
    setVolumes({ ...p.volumes });
    setMutes({ ...p.mutes });
    if (p.stackMutes) setStackMutes({ ...p.stackMutes });
    if (p.reverbConfig) setReverbConfig({ ...p.reverbConfig });
    if (p.attackTime !== undefined) setAttackTime(p.attackTime);
    if (p.releaseTime !== undefined) setReleaseTime(p.releaseTime);
    if (p.binauralFreqs) setBinauralFreqs({ ...p.binauralFreqs });
    if (p.kickConfig) setKickConfig({ ...p.kickConfig });
    setActivePresetId(p.id);
  };

  const saveMasterPreset = () => {
    if (!presetDraftName.trim()) return;
    const created: PlanetaryPreset = {
      id: `ppl_${Date.now()}`,
      name: presetDraftName.trim(),
      volumes: { ...volumes },
      mutes: { ...mutes },
      stackMutes: { ...stackMutes },
      reverbConfig: { ...reverbConfig },
      attackTime,
      releaseTime,
      binauralFreqs: { ...binauralFreqs },
      kickConfig: { ...kickConfig },
      timestamp: Date.now()
    };
    const next = [...presets, created];
    setPresets(next);
    setActivePresetId(created.id);
    safeStore('ppl_presets', next);
    setPresetDraftName('');
    setShowPresetSave(false);
  };

  const deleteMasterPreset = (presetId: string) => {
    if (presetId === GENTLE_EARTH_PRESET.id) return;
    const next = presets.filter((p) => p.id !== presetId);
    setPresets(next);
    safeStore('ppl_presets', next);
    if (activePresetId === presetId) applyMasterPreset(GENTLE_EARTH_PRESET);
  };

  // Visual state ref shared by all 60 fps CanvasStages (never re-binds rAF)
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            bg: '#050811',
            grid: 'rgba(148,163,184,0.14)',
            gridStrong: 'rgba(148,163,184,0.28)',
            text: '#94a3b8',
            textStrong: '#e2e8f0',
            heart: '#34d399',
            locked: '#22d3ee',
            manual: '#fb7185',
            amber: '#fbbf24',
            specStroke: '#38bdf8',
            specFill: 'rgba(56,189,248,0.18)',
            probeBg: 'rgba(15,23,42,0.95)',
            probeBorder: 'rgba(148,163,184,0.35)'
          }
        : {
            bg: '#f8fafc',
            grid: 'rgba(15,23,42,0.10)',
            gridStrong: 'rgba(15,23,42,0.22)',
            text: '#475569',
            textStrong: '#0f172a',
            heart: '#059669',
            locked: '#0284c7',
            manual: '#e11d48',
            amber: '#d97706',
            specStroke: '#0284c7',
            specFill: 'rgba(2,132,199,0.14)',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(15,23,42,0.22)'
          },
    [isDarkMode]
  );

  const viewRef = useRef({
    isDarkMode,
    pal,
    stackMutes,
    mutes,
    selectedRingId,
    lens,
    opState: opEval.state,
    canLock: opEval.canLock,
    validRrCount: summary.validRrCount,
    exciterBpm,
    exciterHz,
    isSimulatingBpm,
    localBpm,
    activeChannelId: activeChannel?.id ?? null,
    lockQuality,
    corridors
  });
  viewRef.current = {
    isDarkMode,
    pal,
    stackMutes,
    mutes,
    selectedRingId,
    lens,
    opState: opEval.state,
    canLock: opEval.canLock,
    validRrCount: summary.validRrCount,
    exciterBpm,
    exciterHz,
    isSimulatingBpm,
    localBpm,
    activeChannelId: activeChannel?.id ?? null,
    lockQuality,
    corridors
  };

  // =========================================================================
  // CANVAS 1: 60 fps Concentric Harmonic Lattice with Cardiac Harmonics (n=1..8)
  // =========================================================================
  const drawLattice = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
    const v = viewRef.current;
    const p = v.pal;
    const c = conductorRef.current;

    const winnerId = v.canLock ? c?.winner ?? v.activeChannelId : null;
    const liveBpm = v.isSimulatingBpm ? v.localBpm : c?.bpm ?? v.exciterBpm;
    const hasSignal = v.canLock && liveBpm > TUNER_MIN_VALID_BPM;
    const targetHz = hasSignal ? liveBpm / 60 : 0;

    exciterHzGlideRef.current =
      targetHz > 0
        ? exciterHzGlideRef.current > 0
          ? glide(exciterHzGlideRef.current, targetHz, 6.5, dt)
          : targetHz
        : 0;
    lockGlideRef.current = glide(lockGlideRef.current, hasSignal ? v.lockQuality : 0, 5.0, dt);

    const smoothHz = exciterHzGlideRef.current;
    const phase = hasSignal && c ? c.beatPhase() : -1;

    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = (height - 22) / 2;
    const maxR = Math.max(28, Math.min(width * 0.46, (height - 26) * 0.46));
    const minR = Math.min(22, maxR * 0.24);

    // Subtle radial log-frequency crosshair & Schumann reference ticks
    ctx.save();
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - maxR - 6, cy);
    ctx.lineTo(cx + maxR + 6, cy);
    ctx.moveTo(cx, cy - maxR - 4);
    ctx.lineTo(cx, cy + maxR + 4);
    ctx.stroke();

    if (width >= 260) {
      ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = p.text;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      [7.83, 14.3, 27.3, 53.7].forEach((refHz) => {
        const rr = ringRadiusLog(refHz, minR, maxR, LATTICE_F_MIN, LATTICE_F_MAX);
        if (cx + rr + 24 < width) {
          ctx.globalAlpha = 0.65;
          ctx.fillText(`${refHz < 10 ? refHz.toFixed(2) : refHz.toFixed(1)}`, cx + rr + 2, cy - 3);
        }
      });
    }
    ctx.restore();

    // Calm beat-synchronized core halo (raised cosine, zero strobe)
    if (hasSignal && phase >= 0 && !v.stackMutes['HEART']) {
      const env = 0.5 * (1 + Math.cos(2 * Math.PI * phase));
      const glow = ctx.createRadialGradient(cx, cy, minR * 0.5, cx, cy, maxR);
      const rgb = v.isSimulatingBpm ? '244,63,94' : winnerId ? '34,211,238' : '16,185,129';
      glow.addColorStop(0, `rgba(${rgb},${(0.03 + env * 0.09).toFixed(3)})`);
      glow.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Harmonic cavity rings with frame-rate-independent glide crossfade
    const hoverId = latticeHoverRingRef.current;
    for (const ch of LATTICE_CHANNELS) {
      const hidden = v.stackMutes[ch.type] || v.mutes[ch.id];
      const isWinner = ch.id === winnerId;
      const targetA = isWinner ? 1 : 0;
      const prevA = ringAlphaRef.current.get(ch.id) ?? 0;
      const a = glide(prevA, targetA, 2.2, dt);
      ringAlphaRef.current.set(ch.id, a);
      if (hidden && a < 0.02) continue;

      const r = ringRadiusLog(ch.freq, minR, maxR, LATTICE_F_MIN, LATTICE_F_MAX);
      const color = LATTICE_META[ch.type as Exclude<LatticeType, 'HEART'>]?.color || '#38bdf8';
      const baseAlpha = hidden ? 0 : v.isDarkMode ? 0.22 : 0.3;

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 + a * 1.85;
      ctx.globalAlpha = baseAlpha + (0.94 - baseAlpha) * a;

      if (a > 0.35 && hasSignal) {
        // Gentle standing-wave radial shimmer along the locked cavity ring
        const order = Math.max(2, Math.min(MAX_LOCK_HARMONIC, harmonicOrder(ch.freq, smoothHz || 1)));
        const amp = 1.6 * a * (0.4 + 0.6 * lockGlideRef.current);
        ctx.beginPath();
        const steps = 96;
        for (let s = 0; s <= steps; s++) {
          const theta = (s / steps) * Math.PI * 2;
          const dr = amp * Math.sin(order * theta - elapsed * 2.2);
          const px = cx + (r + dr) * Math.cos(theta);
          const py = cy + (r + dr) * Math.sin(theta);
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        if (a < 0.5) {
          if (ch.type === 'EARTH') ctx.setLineDash([4, 4]);
          else if (ch.type === 'COSMIC') ctx.setLineDash([2, 6]);
          else if (ch.type === 'FLOW') ctx.setLineDash([1, 4]);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (ch.id === v.selectedRingId || ch.id === hoverId) {
        ctx.globalAlpha = ch.id === v.selectedRingId ? 0.92 : 0.55;
        ctx.strokeStyle = p.textStrong;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // Live cardiac integer harmonic ticks (n = 1..8) sweeping radially across the lattice
    if (hasSignal && smoothHz > 0.35) {
      ctx.save();
      const tickColor = v.isSimulatingBpm ? p.manual : winnerId ? p.locked : p.heart;
      for (let n = 1; n <= MAX_LOCK_HARMONIC; n++) {
        const fh = n * smoothHz;
        if (fh < LATTICE_F_MIN || fh > LATTICE_F_MAX) continue;
        const r = ringRadiusLog(fh, minR, maxR, LATTICE_F_MIN, LATTICE_F_MAX);
        // Symmetric subtle harmonic arcs on left & right of horizontal meridian
        ctx.strokeStyle = tickColor;
        ctx.lineWidth = 1.8;
        ctx.globalAlpha = 0.78;
        ctx.beginPath();
        ctx.arc(cx, cy, r, -0.14, 0.14);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI - 0.14, Math.PI + 0.14);
        ctx.stroke();

        // Crisp node dot on right meridian + compact order label
        ctx.fillStyle = tickColor;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(cx + r, cy, 2.3, 0, Math.PI * 2);
        ctx.fill();
        if (width >= 300) {
          ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = tickColor;
          ctx.globalAlpha = 0.85;
          ctx.fillText(`${n}x`, cx - r, cy + 4);
        }
      }
      ctx.restore();
    }

    // Core cavity sphere
    const coreR = Math.min(13, minR * 0.62);
    const coreGrad = ctx.createRadialGradient(cx - 3, cy - 3, 2, cx, cy, coreR);
    if (v.opState === 'SQI_GATED' || v.opState === 'STALE') {
      coreGrad.addColorStop(0, '#fbbf24');
      coreGrad.addColorStop(0.6, '#d97706');
      coreGrad.addColorStop(1, '#78350f');
    } else if (!hasSignal) {
      coreGrad.addColorStop(0, '#64748b');
      coreGrad.addColorStop(0.6, '#334155');
      coreGrad.addColorStop(1, '#0f172a');
    } else {
      coreGrad.addColorStop(0, '#38bdf8');
      coreGrad.addColorStop(0.55, '#0284c7');
      coreGrad.addColorStop(1, '#1e3a8a');
    }
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fillStyle = coreGrad;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy, coreR, coreR * 0.35, 0.2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.38)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Hover callout pill when pointing at a ring
    if (hoverId) {
      const hc = LATTICE_CHANNELS.find((ch) => ch.id === hoverId);
      if (hc) {
        const order = smoothHz > 0.3 ? harmonicOrder(hc.freq, smoothHz) : 0;
        const dev = smoothHz > 0.3 ? lockDeviation(hc, smoothHz) : 1;
        const text =
          smoothHz > 0.3 && order >= 1 && order <= MAX_LOCK_HARMONIC
            ? `${hc.name} · ${hc.freq.toFixed(2)} Hz · n=${order} · ${Math.round(lockQualityFromDeviation(dev) * 100)}%`
            : `${hc.name} · ${hc.freq.toFixed(2)} Hz · carrier ${octaveFoldCarrier(hc.freq).toFixed(0)} Hz`;
        ctx.save();
        ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
        const tw = Math.min(width - 16, ctx.measureText(text).width + 12);
        const bx = Math.max(8, (width - tw) / 2);
        const by = 8;
        ctx.fillStyle = p.probeBg;
        ctx.strokeStyle = p.probeBorder;
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeRect(bx, by, tw, 18);
        ctx.fillStyle = p.textStrong;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, width / 2, by + 9, tw - 8);
        ctx.restore();
      }
    }

    // Width-safe HUD caption (never overflows narrow cards)
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle =
      v.opState === 'SQI_GATED' || v.opState === 'STALE'
        ? p.amber
        : winnerId
          ? p.locked
          : p.text;
    ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
    const winnerObj = winnerId ? LATTICE_CHANNELS.find((ch) => ch.id === winnerId) : null;
    const caption = formatCanvasCaption(
      v.lens,
      v.opState,
      winnerObj,
      smoothHz > 0 ? smoothHz : v.exciterHz,
      v.validRrCount,
      width < 340
    );
    ctx.fillText(caption, cx, height - 5, width - 16);
    ctx.restore();
  }, []);

  // =========================================================================
  // CANVAS 2 (FOCUS): 60 fps Real-Data Cardiac Exciter & Harmonic Lock Corridors
  // Uses WaveformFluid + traceMonotoneSpline on real beat-to-beat RR data
  // =========================================================================
  const drawExciterTrace = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const v = viewRef.current;
    const p = v.pal;

    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 34;
    const padR = 14;
    const padT = 14;
    const padB = 20;
    const w = Math.max(40, width - padL - padR);
    const h = Math.max(30, height - padT - padB);

    const model = exciterModelRef.current;
    const fluid = exciterFluidRef.current;

    // Determine vertical BPM range centered gracefully around active exciter
    const centerBpm =
      v.isSimulatingBpm
        ? v.localBpm
        : model.count >= 2 && model.medianBpm > TUNER_MIN_VALID_BPM
          ? model.medianBpm
          : v.exciterBpm > TUNER_MIN_VALID_BPM
            ? v.exciterBpm
            : 60;
    const halfSpan = Math.max(
      9,
      !v.isSimulatingBpm && model.count >= 4
        ? Math.min(22, Math.max(Math.abs(model.maxBpm - centerBpm), Math.abs(centerBpm - model.minBpm)) + 4)
        : 10
    );
    const yMin = Math.max(36, centerBpm - halfSpan);
    const yMax = Math.min(115, centerBpm + halfSpan);
    const yOf = (bpmVal: number) =>
      padT + h - Math.max(0, Math.min(1, (bpmVal - yMin) / Math.max(1, yMax - yMin))) * h;

    // Horizontal BPM gridlines
    ctx.save();
    ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
    ctx.strokeStyle = p.grid;
    ctx.fillStyle = p.text;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const stepBpm = yMax - yMin > 24 ? 10 : 5;
    const firstTick = Math.ceil(yMin / stepBpm) * stepBpm;
    for (let b = firstTick; b <= yMax; b += stepBpm) {
      const py = yOf(b);
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + w, py);
      ctx.stroke();
      ctx.fillText(`${b}`, padL - 5, py);
    }

    // Time axis labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    [60, 45, 30, 15, 0].forEach((ago) => {
      const px = padL + (1 - ago / TRACE_WINDOW_SEC) * w;
      if (px >= padL && px <= padL + w) {
        ctx.fillText(ago === 0 ? 'now' : `-${ago}s`, px, height - 4);
      }
    });
    ctx.restore();

    // Draw audible harmonic lock target corridors inside visible BPM window
    const visibleCorridors = v.corridors
      .filter((cor) => cor.targetBpm >= yMin + 0.5 && cor.targetBpm <= yMax - 0.5)
      .sort((a, b) => Math.abs(a.targetBpm - centerBpm) - Math.abs(b.targetBpm - centerBpm))
      .slice(0, 5);

    for (const cor of visibleCorridors) {
      const py = yOf(cor.targetBpm);
      const pyTop = yOf(cor.targetBpm + cor.bandHalfBpm);
      const pyBot = yOf(cor.targetBpm - cor.bandHalfBpm);
      const isWinner = cor.channel.id === v.activeChannelId;
      const color = LATTICE_META[cor.channel.type as Exclude<LatticeType, 'HEART'>]?.color || '#38bdf8';

      ctx.save();
      ctx.fillStyle = color;
      ctx.globalAlpha = isWinner ? (v.isDarkMode ? 0.2 : 0.16) : v.isDarkMode ? 0.08 : 0.07;
      ctx.fillRect(padL, pyTop, w, Math.max(2, pyBot - pyTop));

      ctx.strokeStyle = color;
      ctx.lineWidth = isWinner ? 1.4 : 0.9;
      ctx.globalAlpha = isWinner ? 0.85 : 0.42;
      if (!isWinner) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + w, py);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = color;
      ctx.globalAlpha = isWinner ? 0.95 : 0.72;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        `${cor.channel.name} (${cor.harmonic}x · ${cor.targetBpm.toFixed(1)})`,
        padL + w - 4,
        Math.max(padT + 10, py - 2)
      );
      ctx.restore();
    }

    // Manual BPM mode: render flat model line clearly tagged
    if (v.isSimulatingBpm) {
      const py = yOf(v.localBpm);
      ctx.save();
      ctx.strokeStyle = p.manual;
      ctx.lineWidth = 2.0;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + w, py);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = p.manual;
      ctx.beginPath();
      ctx.arc(padL + w, py, 3.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        v.lens === 'INTUITIVE'
          ? `Manual heart rate: ${v.localBpm.toFixed(1)} beats/min (preview)`
          : `MANUAL MODEL EXCITER · ${v.localBpm.toFixed(1)} BPM`,
        padL + 6,
        padT + 2
      );
      ctx.restore();
      return;
    }

    // Empty / Disconnected / Warmup state on live trace
    if (v.opState === 'DISCONNECTED' || model.count < 2) {
      ctx.save();
      ctx.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = p.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const msg =
        v.opState === 'DISCONNECTED'
          ? v.lens === 'INTUITIVE'
            ? 'Waiting for live heartbeats (or switch to Manual BPM)'
            : 'No live RR stream · connect sensor or enable Manual BPM'
          : v.lens === 'INTUITIVE'
            ? `Collecting heartbeats (${Math.min(TUNER_WARMUP_BEATS, v.validRrCount)}/${TUNER_WARMUP_BEATS})...`
            : `Buffering beat-to-beat NN intervals (${model.count} beats)...`;
      ctx.fillText(msg, padL + w / 2, padT + h / 2, w - 12);
      ctx.restore();
      return;
    }

    // Advance continuous 60 fps WaveformFluid on real beat-to-beat RR model
    const sinceUpdateSec =
      exciterUpdatedMsRef.current > 0
        ? Math.max(0, Math.min(2.5, (performance.now() - exciterUpdatedMsRef.current) / 1000))
        : 0;
    const isFrozenTrace = v.opState === 'STALE' || v.opState === 'SQI_GATED';
    fluid.step(
      (ageSec) => {
        const beatAge = ageSec - (isFrozenTrace ? 0 : sinceUpdateSec);
        if (beatAge < 0) return model.smoothHrBpm[model.count - 1];
        return sampleExciterWaveAtAge(model, beatAge);
      },
      dt,
      isFrozenTrace ? 0 : dt,
      exciterPacketSeqRef.current
    );

    if (fluid.ready) {
      const xs = exciterXsRef.current;
      const ys = exciterYsRef.current;
      let cnt = 0;
      for (let k = fluid.validStart; k < fluid.columns; k++) {
        const age = fluid.ageOf(k);
        xs[cnt] = padL + (1 - age / TRACE_WINDOW_SEC) * w;
        ys[cnt] = yOf(fluid.values[k]);
        cnt++;
      }

      if (cnt >= 2) {
        const traceColor =
          v.opState === 'SQI_GATED' || v.opState === 'STALE'
            ? p.amber
            : v.activeChannelId
              ? p.locked
              : p.heart;

        ctx.save();
        ctx.strokeStyle = traceColor;
        ctx.lineWidth = 2.0;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, cnt);
        ctx.stroke();

        // Leading head dot
        const headX = xs[cnt - 1];
        const headY = ys[cnt - 1];
        ctx.fillStyle = traceColor;
        ctx.beginPath();
        ctx.arc(headX, headY, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Subtle linked Breath Pacer phase bar on far right when global Breath Pacer is running
    const bSnap = breathSessionBridge.getSnapshot();
    if (bSnap && bSnap.isRunning && Number.isFinite(bSnap.orbScale)) {
      const vol = Math.max(0, Math.min(1, (bSnap.orbScale - 0.3) / 0.7));
      const bx = padL + w + 5;
      const barH = Math.max(4, vol * h);
      ctx.save();
      ctx.fillStyle = v.isDarkMode ? 'rgba(167,139,250,0.22)' : 'rgba(124,58,237,0.16)';
      ctx.fillRect(bx, padT, 4, h);
      ctx.fillStyle = v.isDarkMode ? '#a78bfa' : '#7c3aed';
      ctx.fillRect(bx, padT + h - barH, 4, barH);
      ctx.restore();
    }

    // Interactive hover crosshair probe
    const hx = traceHoverXRef.current;
    if (hx !== null && hx >= 0 && hx <= 1 && fluid.ready) {
      const ageSec = (1 - hx) * TRACE_WINDOW_SEC;
      const val = fluid.sampleAtAge(ageSec);
      if (val !== null) {
        const px = padL + hx * w;
        const py = yOf(val);
        ctx.save();
        ctx.strokeStyle = p.gridStrong;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = p.textStrong;
        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        ctx.fill();

        const hint = findNearestLock(val, v.mutes, v.stackMutes);
        const label = hint
          ? `-${ageSec.toFixed(0)}s · ${val.toFixed(1)} BPM · ${hint.channel.name} (${hint.deltaBpm >= 0 ? '+' : ''}${hint.deltaBpm.toFixed(1)})`
          : `-${ageSec.toFixed(0)}s · ${val.toFixed(1)} BPM`;
        ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
        const tw = Math.min(w - 8, ctx.measureText(label).width + 12);
        const bx = Math.min(padL + w - tw - 2, Math.max(padL + 2, px + 8));
        const by = padT + 2;
        ctx.fillStyle = p.probeBg;
        ctx.strokeStyle = p.probeBorder;
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeRect(bx, by, tw, 18);
        ctx.fillStyle = p.textStrong;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 6, by + 9, tw - 10);
        ctx.restore();
      }
    }
  }, []);

  // =========================================================================
  // CANVAS 3 (LAB VIEW): 60 fps Harmonic Alignment Spectrum (SpectrumFluid)
  // =========================================================================
  const drawLabSpectrum = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const v = viewRef.current;
    const p = v.pal;

    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 12;
    const padR = 12;
    const padT = 22;
    const padB = 22;
    const w = Math.max(40, width - padL - padR);
    const h = Math.max(30, height - padT - padB);

    const logMin = Math.log(LATTICE_F_MIN);
    const logSpan = Math.log(LATTICE_F_MAX / LATTICE_F_MIN);
    const xOfFreq = (f: number) =>
      padL + (Math.log(Math.max(LATTICE_F_MIN, Math.min(LATTICE_F_MAX, f))) - logMin) / logSpan * w;
    const freqOfNorm = (u: number) => Math.exp(logMin + Math.max(0, Math.min(1, u)) * logSpan);

    // Log-frequency axis ticks
    ctx.save();
    ctx.font = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.strokeStyle = p.grid;
    ctx.fillStyle = p.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    [7.83, 14.3, 20.8, 27.3, 33.8, 45, 55].forEach((f) => {
      const px = xOfFreq(f);
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + h);
      ctx.stroke();
      ctx.fillText(`${f < 10 ? f.toFixed(2) : f.toFixed(1)}`, px, height - 4);
    });
    ctx.restore();

    // Advance 60 fps SpectrumFluid toward cached cardiac harmonic comb
    const spec = specCacheRef.current;
    const fluid = specFluidRef.current;
    fluid.step(spec.freqs, spec.values, dt);
    const ceil = fluid.stepCeiling(1.08, dt, 4.5, 1.5);
    const yOf = (val: number) => padT + h - Math.max(0, Math.min(1, val / Math.max(0.5, ceil))) * h;

    if (fluid.ready) {
      const n = fluid.freqs.length;
      const xs = specXsRef.current.length >= n ? specXsRef.current : (specXsRef.current = new Float32Array(n));
      const ys = specYsRef.current.length >= n ? specYsRef.current : (specYsRef.current = new Float32Array(n));
      for (let i = 0; i < n; i++) {
        xs[i] = xOfFreq(fluid.freqs[i]);
        ys[i] = yOf(fluid.values[i]);
      }

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(xs[0], padT + h);
      traceMonotoneSpline(ctx, xs, ys, n, true);
      ctx.lineTo(xs[n - 1], padT + h);
      ctx.closePath();
      ctx.fillStyle = p.specFill;
      ctx.fill();

      ctx.strokeStyle = v.isSimulatingBpm ? p.manual : p.specStroke;
      ctx.lineWidth = 1.85;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.stroke();
      ctx.restore();
    }

    // Overlay audible cavity mode stems
    for (const ch of LATTICE_CHANNELS) {
      if (v.stackMutes[ch.type] || v.mutes[ch.id]) continue;
      const px = xOfFreq(ch.freq);
      const isWinner = ch.id === v.activeChannelId;
      const color = LATTICE_META[ch.type as Exclude<LatticeType, 'HEART'>]?.color || '#38bdf8';

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = isWinner ? 2.2 : 1.0;
      ctx.globalAlpha = isWinner ? 0.95 : 0.45;
      ctx.beginPath();
      ctx.moveTo(px, padT + h);
      ctx.lineTo(px, padT + (isWinner ? 4 : 18));
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, padT + (isWinner ? 4 : 18), isWinner ? 3.5 : 2.1, 0, Math.PI * 2);
      ctx.fill();

      if (isWinner) {
        ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = px > width * 0.72 ? 'right' : 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`${ch.name} (${ch.freq.toFixed(2)} Hz)`, px + (px > width * 0.72 ? -6 : 6), padT);
      }
      ctx.restore();
    }

    // Interactive frequency probe
    const hx = specHoverXRef.current;
    if (hx !== null && hx >= 0 && hx <= 1) {
      const f = freqOfNorm(hx);
      const px = xOfFreq(f);
      const amp = fluid.ready ? fluid.sampleAt(f) : 0;
      const py = yOf(amp);

      let nearestCh: HarmonicChannel | null = null;
      let bestGap = Infinity;
      for (const ch of LATTICE_CHANNELS) {
        if (v.stackMutes[ch.type] || v.mutes[ch.id]) continue;
        const g = Math.abs(ch.freq - f);
        if (g < bestGap) {
          bestGap = g;
          nearestCh = ch;
        }
      }

      ctx.save();
      ctx.strokeStyle = p.gridStrong;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = p.textStrong;
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();

      const ratioTxt =
        v.exciterHz > 0.3 ? ` · ${(f / v.exciterHz).toFixed(2)}x HR` : '';
      const modeTxt = nearestCh && bestGap < 2.5 ? ` · near ${nearestCh.name}` : '';
      const label = `${f.toFixed(2)} Hz${ratioTxt}${modeTxt}`;
      ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
      const tw = Math.min(w - 6, ctx.measureText(label).width + 12);
      const bx = Math.min(padL + w - tw - 2, Math.max(padL + 2, px + 8));
      const by = 2;
      ctx.fillStyle = p.probeBg;
      ctx.strokeStyle = p.probeBorder;
      ctx.fillRect(bx, by, tw, 17);
      ctx.strokeRect(bx, by, tw, 17);
      ctx.fillStyle = p.textStrong;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 6, by + 8.5, tw - 10);
      ctx.restore();
    } else if (!v.canLock) {
      ctx.save();
      ctx.font = '500 10.5px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = p.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        v.opState === 'SQI_GATED'
          ? 'Harmonic comb paused during SQI gate'
          : 'Waiting for settled cardiac exciter (n <= 8)',
        padL + w / 2,
        padT + h / 2,
        w - 12
      );
      ctx.restore();
    }
  }, []);

  // Lattice ring hit-testing (shared by hover & click)
  const hitTestRing = useCallback(
    (clientX: number, clientY: number, rect: DOMRect): string | null => {
      const cx = rect.width / 2;
      const cy = (rect.height - 22) / 2;
      const maxR = Math.max(28, Math.min(rect.width * 0.46, (rect.height - 26) * 0.46));
      const minR = Math.min(22, maxR * 0.24);
      const d = Math.hypot(clientX - rect.left - cx, clientY - rect.top - cy);
      let best: { id: string; gap: number } | null = null;
      for (const ch of LATTICE_CHANNELS) {
        if (stackMutes[ch.type] || mutes[ch.id]) continue;
        const gap = Math.abs(ringRadiusLog(ch.freq, minR, maxR, LATTICE_F_MIN, LATTICE_F_MAX) - d);
        if (!best || gap < best.gap) best = { id: ch.id, gap };
      }
      return best && best.gap <= 11 ? best.id : null;
    },
    [stackMutes, mutes]
  );

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = hitTestRing(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    setSelectedRingId(hit ? (hit === selectedRingId ? null : hit) : null);
  };

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    latticeHoverRingRef.current = hitTestRing(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
  };

  const handleTraceMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 34;
    const padR = 14;
    const w = Math.max(1, rect.width - padL - padR);
    traceHoverXRef.current = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / w));
  };

  const handleSpecMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 12;
    const padR = 12;
    const w = Math.max(1, rect.width - padL - padR);
    specHoverXRef.current = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / w));
  };

  // Unified Breath Pacer actions (never spawns a duplicate pacer)
  const linkedPacerRunning = Boolean(bridgeSnap?.isRunning || isPacerRunning);
  const linkedPacerRateBpm =
    bridgeSnap?.isRunning && typeof bridgeSnap.rateBpm === 'number' && bridgeSnap.rateBpm > 0
      ? bridgeSnap.rateBpm
      : null;
  const linkedPacerPhaseLabel = bridgeSnap?.isRunning
    ? bridgeSnap.phaseLabel
    : isPacerRunning && pacerState
      ? pacerState.phase
      : null;
  const validChestRespBpm =
    typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm >= 3 && chestRespBpm <= 30
      ? chestRespBpm
      : null;

  const handleStartUnifiedPacer = () => {
    if (onSetPacerRate) {
      onSetPacerRate(6.0, true, 0.42);
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.onSetRateBpm) {
      snap.onSetRateBpm(6.0, true, 0.42);
    } else if (snap?.onToggleRun && !snap.isRunning) {
      snap.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };

  const handleStopUnifiedPacer = () => {
    if (onStopPacer) {
      onStopPacer();
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.isRunning && snap.onToggleRun) {
      snap.onToggleRun();
    }
  };

  const canControlUnifiedPacer = Boolean(
    onSetPacerRate || bridgeSnap?.onSetRateBpm || bridgeSnap?.onToggleRun || onOpenBreathPacer
  );

  // Tri-lens coaching copy
  const coachText = useMemo(() => {
    if (opEval.state === 'DISCONNECTED') {
      return lens === 'INTUITIVE'
        ? 'Connect a heart sensor, or switch to Manual BPM to explore the tones.'
        : lens === 'CLASSICAL'
          ? 'No cardiac exciter signal. Connect a Polar H10 / BLE HRM or enable Manual BPM.'
          : 'Cardiac oscillator idle. Connect live telemetry or switch to Manual BPM model.';
    }
    if (opEval.state === 'WARMUP') {
      const done = Math.min(TUNER_WARMUP_BEATS, summary.validRrCount);
      return lens === 'INTUITIVE'
        ? `Getting to know your beat rhythm (${done} of ${TUNER_WARMUP_BEATS} beats).`
        : `Calibrating median RR exciter (${done}/${TUNER_WARMUP_BEATS} clean NN intervals before lock evaluation).`;
    }
    if (opEval.state === 'SQI_GATED') {
      return lens === 'INTUITIVE'
        ? 'Sensor noise detected — hold still briefly while your beats settle. Lock tracking is paused.'
        : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — harmonic lock and record tracking paused.';
    }
    if (opEval.state === 'STALE') {
      return lens === 'INTUITIVE'
        ? 'Heartbeat feed paused — checking sensor contact.'
        : 'Heartbeat stream stalled (>8 s without fresh RR). Harmonic lock and streaks paused.';
    }
    if (activeChannel) {
      const n = Math.max(1, harmonicOrder(activeChannel.freq, exciterHz));
      if (lens === 'INTUITIVE') {
        return `Holding ${LATTICE_META[activeChannel.type as Exclude<LatticeType, 'HEART'>].label}. Keep breathing slowly to stay in tune.`;
      }
      if (lens === 'CLASSICAL') {
        return `Locked ${activeChannel.name}: ${activeChannel.freq.toFixed(2)} Hz ~ ${n} x ${exciterHz.toFixed(3)} Hz (carrier ${octaveFoldCarrier(activeChannel.freq).toFixed(0)} Hz).`;
      }
      return `Integer coupling to cavity reference ${activeChannel.name} at harmonic n = ${n} (${activeChannel.freq.toFixed(2)} Hz).`;
    }
    if (nearest) {
      if (lens === 'INTUITIVE') {
        return `A ${nearest.deltaBpm > 0 ? 'slightly faster' : 'slightly slower'} heart rate (${nearest.targetBpm.toFixed(1)} beats/min) would tune you to ${nearest.channel.name}.`;
      }
      return `${nearest.deltaBpm >= 0 ? '+' : '-'}${Math.abs(nearest.deltaBpm).toFixed(1)} BPM to lock ${nearest.channel.name} (n=${nearest.harmonic} -> ${nearest.targetBpm.toFixed(1)} BPM).`;
    }
    return lens === 'INTUITIVE' ? 'All the reference notes are turned off.' : 'All lattice modes muted.';
  }, [opEval.state, lens, summary.validRrCount, activeChannel, exciterHz, nearest]);

  const sourceBadge = useMemo(() => {
    switch (provenance.sourceMode) {
      case 'LIVE_HARDWARE':
        return {
          label: isIntuitive ? 'Live Sensor' : 'Polar H10 Live',
          cls: isDarkMode
            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            : 'border-emerald-400 bg-emerald-50 text-emerald-800'
        };
      case 'DEMO_SIMULATOR':
        return {
          label: isIntuitive ? 'Demo Mode' : 'Demo Simulator (Model)',
          cls: isDarkMode
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            : 'border-amber-400 bg-amber-50 text-amber-800'
        };
      case 'MANUAL_EXCITER':
        return {
          label: isIntuitive ? 'Manual Preview' : 'Manual Exciter (Model)',
          cls: isDarkMode
            ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
            : 'border-rose-400 bg-rose-50 text-rose-800'
        };
      case 'UNVERIFIED_STREAM':
        return {
          label: isIntuitive ? 'Live Feed' : 'HR Feed (Unverified)',
          cls: isDarkMode
            ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
            : 'border-cyan-400 bg-cyan-50 text-cyan-800'
        };
      default:
        return {
          label: isIntuitive ? 'Waiting' : 'Standby',
          cls: isDarkMode
            ? 'border-slate-700 bg-slate-900/60 text-slate-400'
            : 'border-slate-300 bg-slate-100 text-slate-600'
        };
    }
  }, [provenance.sourceMode, isIntuitive, isDarkMode]);

  const statusAccent =
    opEval.state === 'SQI_GATED' || opEval.state === 'STALE'
      ? '#f59e0b'
      : activeChannel
        ? '#22d3ee'
        : opEval.state === 'MANUAL'
          ? '#fb7185'
          : opEval.state === 'SEEKING'
            ? '#10b981'
            : '#94a3b8';

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  const headerValue =
    opEval.state === 'DISCONNECTED'
      ? '--'
      : opEval.state === 'WARMUP'
        ? `${Math.min(TUNER_WARMUP_BEATS, summary.validRrCount)}/${TUNER_WARMUP_BEATS}`
        : opEval.state === 'SQI_GATED'
          ? 'SQI'
          : opEval.state === 'STALE'
            ? 'STALE'
            : activeChannel
              ? isIntuitive
                ? activeChannel.name
                : activeChannel.freq.toFixed(2)
              : exciterBpm > 0
                ? exciterBpm.toFixed(isIntuitive ? 0 : 1)
                : '--';

  const headerUnit =
    opEval.state === 'DISCONNECTED'
      ? undefined
      : opEval.state === 'WARMUP'
        ? 'beats'
        : opEval.state === 'SQI_GATED' || opEval.state === 'STALE'
          ? 'paused'
          : activeChannel
            ? isIntuitive
              ? 'in tune'
              : 'Hz Lock'
            : isIntuitive
              ? 'beats/min'
              : `BPM${summary.rrDriven && !isSimulatingBpm ? ' · RR' : ''}`;

  // Audible channel rows for Lab Inspector routing table
  const labChannelRows = useMemo(() => {
    return LATTICE_CHANNELS.filter((ch) => !stackMutes[ch.type] && !mutes[ch.id]).map((ch) => {
      const carrierHz = octaveFoldCarrier(ch.freq);
      const beatHz = binauralFreqs[ch.type] ?? ch.binauralBeat;
      const routing = beatHz > BINAURAL_MAX_BEAT_HZ ? 'Isochronic AM' : 'Binaural L/R';
      const order = exciterHz > 0.3 ? harmonicOrder(ch.freq, exciterHz) : 0;
      const dev = exciterHz > 0.3 ? lockDeviation(ch, exciterHz) : 1;
      const qualPct = Math.round(lockQualityFromDeviation(dev) * 100);
      return {
        ch,
        carrierHz,
        beatHz,
        routing,
        order,
        dev,
        qualPct,
        isWinner: ch.id === activeChannel?.id
      };
    });
  }, [stackMutes, mutes, binauralFreqs, exciterHz, activeChannel?.id]);

  const mostLockedChannel = records.mostLockedModeId
    ? LATTICE_CHANNELS.find((c) => c.id === records.mostLockedModeId) ?? null
    : null;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Earth Hum Tuner',
        empirical: 'Planetary & Schumann Harmonic Tuner',
        frontier: 'Earth-Ionosphere Cavity Harmonic Tuner'
      }}
      subtitle={{
        intuitive: 'Soft tones paced by your heartbeat against textbook Earth-cavity reference frequencies',
        empirical: 'Binaural/AM Schumann reference lattice driven by your heartbeat (n <= 8)',
        frontier: 'Low-order integer harmonic coupling against textbook Schumann eigenmode constants'
      }}
      icon={<Globe className="text-cyan-400" size={18} />}
      isMinimized={isMinimized}
      isDragOver={isDragOver}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      theme={theme}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          value={headerValue}
          unit={headerUnit}
          accentColor={statusAccent}
        />
      }
      coachingPrefix={
        activeChannel
          ? isIntuitive
            ? 'In Tune'
            : lens === 'CLASSICAL'
              ? 'Harmonic Lock'
              : 'Cavity Coupled'
          : opEval.state === 'SQI_GATED'
            ? 'SQI Gate'
            : opEval.state === 'WARMUP'
              ? 'Calibrating'
              : isIntuitive
                ? 'Earth Hum'
                : 'Harmonic Tuner'
      }
      coachingCue={coachText}
      coachingAccentColor={statusAccent}
      haloAccentHex={statusAccent}
      haloIntensity={activeChannel ? 0.45 + 0.55 * lockQuality : 0.15}
      audioOverride={{
        active: audioEnabled && !masterMuted,
        onToggle: toggleAudio,
        onStop: disableAudio,
        onPreempt: disableAudio,
        profileLabel: isIntuitive ? 'Earth Hum Sound Bath' : 'Planetary Binaural Lattice Synth',
        tuningSummary: activeChannel
          ? `${activeChannel.name} (${activeChannel.freq.toFixed(2)} Hz) · ${exciterBpm.toFixed(1)} BPM`
          : exciterBpm > 0
            ? `Exciter ${exciterBpm.toFixed(1)} BPM · Aperture ${isApertureActive ? 'Auto' : 'Bypass'}`
            : 'Standby · Opt-in audio off'
      }}
    >
      <div className="space-y-3.5 min-w-0">
        {/* Signal Quality Gate Notice (pauses lock tracking & PRs on >20% artifacts or rejected epochs) */}
        {opEval.state === 'SQI_GATED' && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="inline-flex items-start gap-1.5 font-medium min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={13} className="shrink-0 mt-0.5" />
              <span className="leading-snug break-words">
                {isIntuitive
                  ? 'Signal noise detected — adjust your chest strap and stay still briefly. Harmonic locks and records are paused until beats settle.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejected) — harmonic lock acquisition, voice gates, and PR recording paused until clean NN returns.'}
              </span>
            </span>
            <span className="font-mono text-[10px] shrink-0">
              {provenance.artifactPct > 0 ? `${provenance.artifactPct}% artifacts` : 'Epoch rejected'}
            </span>
          </div>
        )}

        {/* Stale Stream Notice */}
        {opEval.state === 'STALE' && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words">
              {isIntuitive
                ? 'No new heartbeats received for over 8 seconds. Check sensor contact or switch to Manual BPM.'
                : 'Heartbeat feed stalled (>8 s without fresh RR intervals). Harmonic lock and records paused.'}
            </span>
          </div>
        )}

        {/* Warmup Progress Bar (first 4 live NN beats) */}
        {opEval.state === 'WARMUP' && (
          <div
            className={`rounded-lg border px-3 py-2 space-y-1.5 ${
              isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium ${heading}`}>
                {isIntuitive
                  ? 'Settling onto your live heartbeat rhythm...'
                  : `Calibrating median NN exciter (${Math.min(TUNER_WARMUP_BEATS, summary.validRrCount)}/${TUNER_WARMUP_BEATS} clean beats)`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
                {Math.round(opEval.warmupProgress * 100)}%
              </span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500 transition-all duration-300"
                style={{ width: `${Math.max(8, Math.round(opEval.warmupProgress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {/* Top Action Strip: Focus/Lab switch + Opt-in Audio controls + Fade timer */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Planetary tuner view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'FOCUS', label: isIntuitive ? 'Focus View' : 'Focus' },
                { value: 'LAB', label: isIntuitive ? 'Full Science' : 'Lab Inspector' }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <ActionToggleButton
                active={audioEnabled && !masterMuted}
                onClick={toggleAudio}
                icon={audioEnabled && !masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={
                  masterMuted
                    ? 'Master Muted'
                    : audioEnabled
                      ? 'Sound On'
                      : 'Sound Off'
                }
                accent={masterMuted ? 'rose' : 'cyan'}
                isDarkMode={isDarkMode}
                title={
                  masterMuted
                    ? 'Global app master mute is active — unmute app audio to enable sound'
                    : audioEnabled
                      ? isIntuitive
                        ? 'Turn all sound off'
                        : 'Stop tuner synth and suspend AudioContext'
                      : isIntuitive
                        ? 'Turn sound on (opt-in)'
                        : 'Start opt-in planetary lattice synth'
                }
              />
              <ActionToggleButton
                active={!droneMuted}
                onClick={() => setDroneMuted((v) => !v)}
                icon={<Waves size={12} />}
                label={
                  droneMuted
                    ? isIntuitive
                      ? 'Hum off'
                      : 'Drone Muted'
                    : isIntuitive
                      ? 'Hum'
                      : 'Drone'
                }
                accent={droneMuted ? 'rose' : 'cyan'}
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Toggle background hum' : 'Toggle binaural/AM lattice drone'}
              />
              <ActionToggleButton
                active={!kickMuted}
                onClick={() => setKickMuted((v) => !v)}
                icon={<Drum size={12} />}
                label={
                  kickMuted
                    ? isIntuitive
                      ? 'Thump off'
                      : 'Kick Muted'
                    : isIntuitive
                      ? 'Thump'
                      : 'Kick'
                }
                accent={kickMuted ? 'rose' : 'cyan'}
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Toggle heartbeat thump' : 'Toggle cardiac kick trigger'}
              />
              <label className={`inline-flex items-center gap-1.5 text-xs shrink-0 ${subtle}`}>
                <Timer size={12} className="shrink-0" />
                <select
                  value={fadeMinutes}
                  onChange={(e) => setFadeMinutes(Number(e.target.value) as FadeMinutes)}
                  className={`h-8 sm:h-7 rounded-lg border px-1.5 text-[11px] font-mono ${
                    isDarkMode
                      ? 'bg-slate-900 border-slate-800 text-slate-200'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                  aria-label={isIntuitive ? 'Fade sound out after' : 'Session fade-out timer'}
                >
                  <option value={0}>No fade</option>
                  <option value={5}>Fade 5m</option>
                  <option value={10}>Fade 10m</option>
                  <option value={20}>Fade 20m</option>
                </select>
                {fadeRemainingMin !== null && (
                  <span className="font-mono text-[11px] tabular-nums">{fadeRemainingMin}m</span>
                )}
              </label>
            </div>
          }
        />

        {/* Global Mute / Audio Notice Banner (zero UI desync) */}
        {(masterMuted || audioNotice) && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/35 bg-amber-950/25 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">
              {audioNotice ||
                (isIntuitive
                  ? 'Global app sound is muted. Unmute master audio in the header bar when you want to listen.'
                  : 'Global AudioArbiter master mute is active — all oscillators stay stopped and AudioContext suspended.')}
            </span>
            {audioNotice && (
              <button
                type="button"
                onClick={() => setAudioNotice(null)}
                className="text-[10px] font-mono underline shrink-0"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {/* Synth Sound Patch & Exciter Source Strip */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 min-w-0">
          <div className="md:col-span-6 flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
            <select
              value={activePresetId}
              onChange={(e) => {
                const found = presets.find((p) => p.id === e.target.value);
                if (found) applyMasterPreset(found);
              }}
              aria-label={isIntuitive ? 'Sound patch' : 'Master synth sound patch'}
              className={`flex-1 min-w-[140px] rounded-lg border px-2.5 py-1.5 text-xs font-mono ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowPresetSave((s) => !s)}
              className={`p-1.5 rounded-lg border shrink-0 ${
                isDarkMode
                  ? 'border-slate-700 text-slate-300 hover:border-cyan-500/50'
                  : 'border-slate-300 text-slate-700 hover:border-slate-400'
              }`}
              title={isIntuitive ? 'Save sound patch' : 'Save synth sound patch'}
              aria-label="Save synth sound patch"
            >
              <Save size={13} />
            </button>
            {activePresetId !== GENTLE_EARTH_PRESET.id && (
              <button
                type="button"
                onClick={() => deleteMasterPreset(activePresetId)}
                className={`p-1.5 rounded-lg border shrink-0 ${
                  isDarkMode
                    ? 'border-rose-500/30 text-rose-400 hover:bg-rose-500/10'
                    : 'border-rose-300 text-rose-700 hover:bg-rose-50'
                }`}
                title={isIntuitive ? 'Delete saved sound patch' : 'Delete synth sound patch'}
                aria-label="Delete synth sound patch"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>

          <div className="md:col-span-6 flex flex-wrap sm:flex-nowrap items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsSimulatingBpm((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isSimulatingBpm
                  ? isDarkMode
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-rose-400 bg-rose-50 text-rose-800'
                  : isDarkMode
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-emerald-400 bg-emerald-50 text-emerald-800'
              }`}
              title={
                isIntuitive
                  ? isSimulatingBpm
                    ? 'You set the preview heart rate by hand'
                    : 'Follows your live heartbeat signal'
                  : isSimulatingBpm
                    ? 'Manual model exciter active (does not record hardware PRs)'
                    : summary.rrDriven
                      ? 'Replaying live beat-to-beat NN intervals'
                      : 'Tracking live HR feed'
              }
            >
              <Power size={12} />
              {isIntuitive
                ? isSimulatingBpm
                  ? 'Set by hand'
                  : 'Live heartbeat'
                : isSimulatingBpm
                  ? 'Manual BPM'
                  : summary.rrDriven
                    ? 'Live RR Beats'
                    : 'Live HR Feed'}
            </button>
            <div className="flex-1 min-w-[140px]">
              <PrecisionSlider
                label={isIntuitive ? 'Heart rate' : 'Exciter'}
                valueLabel={
                  exciterBpm > 0
                    ? isIntuitive
                      ? `${exciterBpm.toFixed(1)} beats/min`
                      : `${exciterBpm.toFixed(1)} BPM`
                    : '--'
                }
                value={isSimulatingBpm ? localBpm : Math.max(40, Math.min(100, exciterBpm || 60))}
                min={40}
                max={100}
                step={0.1}
                accentColor={isSimulatingBpm ? '#fb7185' : '#10b981'}
                disabled={!isSimulatingBpm}
                isDarkMode={isDarkMode}
                onChange={setLocalBpm}
              />
            </div>
          </div>
        </div>

        {/* Source Provenance & Headphone Notice Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-mono text-[10px] ${sourceBadge.cls}`}
          >
            {sourceBadge.label}
          </span>
          <span className={`inline-flex items-center gap-1.5 leading-snug break-words ${subtle}`}>
            <Headphones size={12} className="shrink-0" />
            <span>
              {isIntuitive
                ? 'Use stereo headphones for the full ear-to-ear hum'
                : 'Stereo headphones required for binaural beats (<=30 Hz); >30 Hz uses isochronic AM'}
            </span>
          </span>
        </div>

        {showPresetSave && (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input
              type="text"
              value={presetDraftName}
              onChange={(e) => setPresetDraftName(e.target.value)}
              placeholder={
                isIntuitive ? 'Name this sound patch (e.g. Evening calm)...' : 'Synth patch name (e.g. Deep Schumann)...'
              }
              className={`flex-1 min-w-[160px] rounded-lg border px-3 py-1.5 text-xs ${
                isDarkMode
                  ? 'bg-slate-950 border-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
            <button
              type="button"
              onClick={saveMasterPreset}
              className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold shrink-0"
            >
              {isIntuitive ? 'Save Patch' : 'Save Sound Patch'}
            </button>
          </div>
        )}

        {/* FOCUS VIEW: 60 fps Concentric Harmonic Lattice + 60 fps Real-Data Exciter Corridor Trace */}
        {viewMode === 'FOCUS' && (
          <div className="space-y-3 min-w-0">
            <div
              className={`h-64 w-full rounded-lg border overflow-hidden cursor-pointer ${
                isDarkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
              }`}
              onClick={handleStageClick}
              onPointerMove={handleStageMove}
              onPointerLeave={() => {
                latticeHoverRingRef.current = null;
              }}
            >
              <CanvasStage
                onDraw={drawLattice}
                isMinimized={isHidden}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel={
                  isIntuitive
                    ? 'Rings for Earth reference frequencies with your live heartbeat harmonics'
                    : 'Concentric log-frequency harmonic lattice with cardiac integer harmonics n=1 to 8'
                }
              />
            </div>

            {/* Real-Data 60 fps Cardiac Exciter & Harmonic Lock Corridor Trace */}
            <div
              className={`rounded-lg border p-2.5 space-y-1.5 min-w-0 ${
                isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-0.5">
                <span className={`font-semibold leading-snug break-words ${heading}`}>
                  {isIntuitive
                    ? 'Your Heartbeat Path & Reference Note Corridors · last 60 s'
                    : lens === 'CLASSICAL'
                      ? 'Beat-to-Beat Cardiac Exciter vs. Harmonic Lock Corridors · 60 s'
                      : 'Cardiac Oscillator Trajectory Across Cavity Lock Bands · 60 s'}
                </span>
                <span className={`text-[10px] font-mono ${subtle}`}>
                  {isSimulatingBpm
                    ? 'Manual model line'
                    : summary.rrDriven
                      ? `${exciterModelRef.current.count} clean NN beats`
                      : 'Live HR feed'}
                </span>
              </div>
              <div
                className="h-36 w-full rounded-md overflow-hidden cursor-crosshair"
                onPointerMove={handleTraceMove}
                onPointerLeave={() => {
                  traceHoverXRef.current = null;
                }}
              >
                <CanvasStage
                  onDraw={drawExciterTrace}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  maxFps={60}
                  ariaLabel="Live beat-to-beat heart rate gliding across harmonic lock corridors over 60 seconds"
                />
              </div>
            </div>
          </div>
        )}

        {/* LAB VIEW: 60 fps Harmonic Alignment Spectrum (SpectrumFluid) + Routing Inspector */}
        {viewMode === 'LAB' && (
          <div className="space-y-3 min-w-0">
            <div
              className={`rounded-lg border p-2.5 space-y-1.5 min-w-0 ${
                isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-0.5">
                <span className={`font-semibold leading-snug break-words ${heading}`}>
                  {isIntuitive
                    ? 'Heartbeat Overtones Against Earth Reference Notes (6.5 to 60 Hz)'
                    : 'Cardiac Harmonic Comb (n = 1..8) vs. Log-Frequency Cavity Lattice (6.5–60 Hz)'}
                </span>
                <span className={`text-[10px] font-mono ${subtle}`}>
                  EXPLORATORY · Hover to probe
                </span>
              </div>
              <div
                className="h-52 w-full rounded-md overflow-hidden cursor-crosshair"
                onPointerMove={handleSpecMove}
                onPointerLeave={() => {
                  specHoverXRef.current = null;
                }}
              >
                <CanvasStage
                  onDraw={drawLabSpectrum}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  maxFps={60}
                  ariaLabel="Log-frequency harmonic alignment spectrum from 6.5 to 60 Hz"
                />
              </div>
            </div>

            {/* Active Carrier & Entrainment Routing Table (Zero truncation) */}
            <div
              className={`rounded-lg border p-3 space-y-2 min-w-0 ${
                isDarkMode ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={`font-semibold ${heading}`}>
                  {isIntuitive ? 'Active Reference Notes & Ear Routing' : 'Audible Modes · Carrier Folding & Entrainment Routing'}
                </span>
                <span className={`text-[10px] font-mono ${subtle}`}>
                  {labChannelRows.length} active · carrier cap &lt;= 440 Hz
                </span>
              </div>
              {labChannelRows.length === 0 ? (
                <p className={`text-xs ${subtle}`}>All lattice modes are currently muted.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {labChannelRows.map((row) => {
                    const color = LATTICE_META[row.ch.type as Exclude<LatticeType, 'HEART'>]?.color || '#38bdf8';
                    return (
                      <div
                        key={row.ch.id}
                        className={`rounded-md border px-2.5 py-1.5 text-[11px] font-mono flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 min-w-0 ${
                          row.isWinner
                            ? isDarkMode
                              ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                              : 'border-cyan-400 bg-cyan-50 text-cyan-900'
                            : isDarkMode
                              ? 'border-slate-800 bg-slate-950/50 text-slate-300'
                              : 'border-slate-200 bg-slate-50 text-slate-800'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                            aria-hidden="true"
                          />
                          <span className="font-semibold">{row.ch.name}</span>
                          <span className={subtle}>{row.ch.freq.toFixed(2)} Hz</span>
                        </span>
                        <span className="text-[10px] tabular-nums shrink-0">
                          fc {row.carrierHz.toFixed(0)} Hz · {row.routing} ({row.beatHz.toFixed(1)} Hz)
                          {opEval.canLock && row.order >= 1 && row.order <= MAX_LOCK_HARMONIC
                            ? ` · n=${row.order} (${row.qualPct}%)`
                            : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3 Honest Provenance MetricReadouts */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Heart rhythm' : 'Cardiac Exciter'}
            value={exciterBpm > 0 ? exciterBpm.toFixed(1) : '--'}
            unit={exciterBpm > 0 ? 'BPM' : undefined}
            sublabel={
              exciterBpm > 0
                ? `${exciterHz.toFixed(3)} Hz · ${
                    provenance.sourceMode === 'LIVE_HARDWARE'
                      ? summary.rrDriven
                        ? 'Live NN'
                        : 'Live HR'
                      : provenance.sourceMode === 'MANUAL_EXCITER'
                        ? 'Manual model'
                        : provenance.sourceMode === 'DEMO_SIMULATOR'
                          ? 'Demo simulator'
                          : 'Unverified stream'
                  }`
                : opEval.state === 'WARMUP'
                  ? `Warming up (${Math.min(TUNER_WARMUP_BEATS, summary.validRrCount)}/${TUNER_WARMUP_BEATS})`
                  : 'No active exciter'
            }
            provenance={provenance.exciterProvenance}
            accentColor={isSimulatingBpm ? '#fb7185' : '#10b981'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Reference-note match' : 'Harmonic Lock (n <= 8)'}
            value={opEval.canLock ? `${lockQualityPct}` : '--'}
            unit={opEval.canLock ? '%' : undefined}
            sublabel={
              opEval.state === 'SQI_GATED'
                ? 'Paused by SQI gate'
                : opEval.state === 'WARMUP'
                  ? 'Waiting for 4 clean beats'
                  : activeChannel
                    ? `${activeChannel.name} (${activeChannel.freq.toFixed(2)} Hz · n=${harmonicOrder(activeChannel.freq, exciterHz)})`
                    : qualityChannel
                      ? `Nearest: ${qualityChannel.name}`
                      : 'No low-order lock (n <= 8)'
            }
            provenance="EXPLORATORY"
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Schumann reference score' : 'Schumann Lock Score'}
            value={schumannRef ? Math.round(schumannRef.score) : '--'}
            unit={schumannRef ? '/100' : undefined}
            sublabel={
              schumannRef
                ? `${schumannRef.bestLockType} ${schumannRef.targetFreq.toFixed(2)} Hz · d=${schumannRef.deviationHz.toFixed(3)} Hz`
                : 'Textbook cavity constants (7.83 Hz base)'
            }
            provenance="EXPLORATORY"
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Lock Quality, Unified Breath Pacer Linkage & Hardware-Only Records Card */}
        <div
          className={`rounded-lg border p-3 space-y-2.5 min-w-0 ${
            isDarkMode ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs min-w-0">
            <span className={`font-medium leading-snug break-words ${heading}`}>
              {isIntuitive ? 'How close to the reference note' : 'Low-order harmonic lock quality'}
              {opEval.canLock && qualityChannel ? ` · ${qualityChannel.name}` : ''}
            </span>
            <span className={`font-mono tabular-nums shrink-0 ${subtle}`}>
              {opEval.canLock ? `${lockQualityPct}%` : '--'}
            </span>
          </div>
          <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-cyan-500 transition-[width] duration-500 ease-out"
              style={{ width: `${opEval.canLock ? lockQualityPct : 0}%` }}
            />
          </div>

          <p className={`text-xs leading-relaxed break-words ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
            {coachText}
          </p>

          {selectedRing && (
            <p className={`text-[11px] font-mono leading-snug break-words ${heading}`}>
              {selectedRing.name}
              {isIntuitive ? '' : ` · ${selectedRing.freq.toFixed(2)} Hz`} ·{' '}
              {LATTICE_META[selectedRing.type as Exclude<LatticeType, 'HEART'>].label}
              {opEval.canLock &&
              exciterHz > 0.3 &&
              harmonicOrder(selectedRing.freq, exciterHz) >= 1 &&
              harmonicOrder(selectedRing.freq, exciterHz) <= MAX_LOCK_HARMONIC
                ? isIntuitive
                  ? ` · reference multiple at ~${((selectedRing.freq * 60) / Math.max(1, harmonicOrder(selectedRing.freq, exciterHz))).toFixed(0)} beats/min`
                  : ` · ratio ${(selectedRing.freq / exciterHz).toFixed(2)} · nearest lock at ${(
                      (selectedRing.freq * 60) /
                      Math.max(1, harmonicOrder(selectedRing.freq, exciterHz))
                    ).toFixed(1)} BPM · carrier ${octaveFoldCarrier(selectedRing.freq).toFixed(0)} Hz`
                : opEval.canLock && exciterHz > 0.3
                  ? ` · harmonic order n=${harmonicOrder(selectedRing.freq, exciterHz)} exceeds cap (n <= ${MAX_LOCK_HARMONIC})`
                  : ` · carrier ${octaveFoldCarrier(selectedRing.freq).toFixed(0)} Hz`}
            </p>
          )}

          {/* Pillar 5: Single Unified Breath Pacer Linkage (zero duplicate internal pacer) */}
          <div
            className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <Wind
                size={12}
                className={`shrink-0 ${linkedPacerRunning ? 'text-violet-400' : subtle}`}
              />
              {linkedPacerRunning ? (
                <span className={`font-mono leading-snug break-words ${isDarkMode ? 'text-violet-300' : 'text-violet-800'}`}>
                  {isIntuitive ? 'Breath Pacer guiding you' : 'Linked Breath Pacer'}
                  {linkedPacerRateBpm ? ` · ${linkedPacerRateBpm.toFixed(1)}/min` : ''}
                  {linkedPacerPhaseLabel ? ` · ${linkedPacerPhaseLabel}` : ''}
                </span>
              ) : (
                <span className={`leading-snug break-words ${subtle}`}>
                  {validChestRespBpm
                    ? isIntuitive
                      ? `Measured breathing ~${validChestRespBpm.toFixed(1)}/min · slow breathing helps steer your heart rate`
                      : `Chest ACC resp ${validChestRespBpm.toFixed(1)}/min · link unified Breath Pacer to steer HR`
                    : isIntuitive
                      ? 'Slow breathing gently guides your heart rate toward a reference note.'
                      : 'Unified Breath Pacer idle — pace at 6.0 /min to modulate RSA toward harmonic lock.'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {linkedPacerRunning ? (
                <button
                  type="button"
                  onClick={handleStopUnifiedPacer}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <Square size={10} />
                  Stop Pacer
                </button>
              ) : (
                canControlUnifiedPacer && (
                  <button
                    type="button"
                    onClick={handleStartUnifiedPacer}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                      isDarkMode
                        ? 'border-violet-500/45 bg-violet-500/15 text-violet-300 hover:border-violet-400'
                        : 'border-violet-400 bg-violet-50 text-violet-800 hover:bg-violet-100'
                    }`}
                  >
                    <Wind size={11} />
                    {isIntuitive ? 'Guide Slow Breath (6/m)' : 'Start Pacer 6.0/m'}
                  </button>
                )
              )}
              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`text-[10px] font-mono underline whitespace-nowrap ${subtle}`}
                >
                  Breath Studio
                </button>
              )}
            </div>
          </div>

          {/* Pillar 4: Hardware-Only Lock Streak & Records Summary */}
          <div
            className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums min-w-0 ${
              isDarkMode ? 'border-slate-800/80 text-slate-400' : 'border-slate-200 text-slate-600'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
              <span>
                Streak <strong className={heading}>{fmtDuration(lockStreakSec)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Session Best <strong className={heading}>{fmtDuration(sessionBestStreakSec)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                HW Best{' '}
                <strong className={heading}>
                  {records.bestLockStreakSec > 0 ? fmtDuration(records.bestLockStreakSec) : '--'}
                </strong>
              </span>
              {records.totalLockedSec > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    HW Total <strong className={heading}>{(records.totalLockedSec / 60).toFixed(1)}m</strong>
                    {mostLockedChannel ? ` (${mostLockedChannel.name})` : ''}
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!provenance.canPersistRecords && (
                <span className={isDarkMode ? 'text-amber-400/90' : 'text-amber-700'}>
                  {provenance.sourceMode === 'LIVE_HARDWARE'
                    ? 'Waiting for clean settled lock'
                    : 'Hardware-only PRs (not saving in Demo/Manual/Standby)'}
                </span>
              )}
              {records.totalLockedSec > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearTunerLockRecords();
                    recordsRef.current = { ...EMPTY_TUNER_LOCK_RECORDS, modeLockedSec: {} };
                    setRecords({ ...EMPTY_TUNER_LOCK_RECORDS, modeLockedSec: {} });
                  }}
                  className="inline-flex items-center gap-1 hover:underline"
                  title="Clear saved hardware lock records"
                >
                  <RotateCcw size={10} />
                  Reset HW PRs
                </button>
              )}
            </div>
          </div>

          <p className={`text-[10px] leading-snug break-words ${subtle}`}>
            {isIntuitive
              ? 'Schumann frequencies (7.83 Hz, 14.3 Hz, etc.) are fixed textbook atmospheric constants, not a live reading of Earth right now.'
              : `${lensLabel(lens)} lens · Schumann modes are textbook cavity constants; lock capped at n <= ${MAX_LOCK_HARMONIC}; carriers <= 440 Hz with hard L/R stereo isolation (<= 30 Hz binaural, > 30 Hz isochronic AM).`}
          </p>
        </div>

        {/* Modular Console Tabs (Zero truncation, wrapping on narrow viewports) */}
        <ActionSegmentedControl
          ariaLabel="Synthesizer console section"
          value={activeTab}
          onChange={setActiveTab}
          accent="cyan"
          isDarkMode={isDarkMode}
          options={[
            { id: 'LATTICE' as ConsoleTab, label: isIntuitive ? 'Notes' : 'Harmonic Lattice' },
            { id: 'KICK' as ConsoleTab, label: isIntuitive ? 'Heartbeat thump' : 'Cardiac Kick' },
            { id: 'SPACE' as ConsoleTab, label: isIntuitive ? 'Room & echo' : 'Aperture & Reverb' }
          ].map((t) => ({ value: t.id, label: t.label }))}
        />

        {/* Active Sub-Panel */}
        {activeTab === 'LATTICE' && (
          <LatticeStackPanel
            selectedLattice={selectedLattice}
            onSelectLattice={setSelectedLattice}
            stackMutes={stackMutes}
            onToggleStackMute={(t) => setStackMutes((prev) => ({ ...prev, [t]: !prev[t] }))}
            volumes={volumes}
            mutes={mutes}
            activeChannelId={activeChannel?.id ?? null}
            binauralFreqs={binauralFreqs}
            binauralLocks={binauralLocks}
            onVolumeChange={(chId, val) => setVolumes((prev) => ({ ...prev, [chId]: val }))}
            onMuteToggle={(chId) => setMutes((prev) => ({ ...prev, [chId]: !prev[chId] }))}
            onBinauralChange={(t, val) => setBinauralFreqs((prev) => ({ ...prev, [t]: val }))}
            onToggleBinauralLock={(t) => setBinauralLocks((prev) => ({ ...prev, [t]: !prev[t] }))}
            isDarkMode={isDarkMode}
            lens={lens}
          />
        )}

        {activeTab === 'KICK' && (
          <KickDesignerPanel
            config={kickConfig}
            onChange={setKickConfig}
            volume={volumes['HEART_KICK'] ?? 0.8}
            onVolumeChange={(val) => setVolumes((prev) => ({ ...prev, HEART_KICK: val }))}
            isMuted={!!mutes['HEART_KICK'] || !!stackMutes['HEART']}
            onMuteToggle={() => {
              const currentlyMuted = !!mutes['HEART_KICK'] || !!stackMutes['HEART'];
              setMutes((prev) => ({ ...prev, HEART_KICK: !currentlyMuted }));
              if (currentlyMuted) setStackMutes((prev) => ({ ...prev, HEART: false }));
            }}
            onTestKick={() => {
              const played = engineRef.current?.playTestKick(kickConfig, volumes['HEART_KICK'] ?? 0.8);
              if (!played) {
                flashAudioNotice(
                  isIntuitive
                    ? 'App sound is muted — unmute master audio in the top bar to preview.'
                    : 'Global master mute is active — kick preview blocked.'
                );
              }
            }}
            masterMuted={masterMuted}
            presets={kickPresets}
            activePresetId={activeKickPresetId}
            onSelectPreset={(p) => {
              setKickConfig(p.config);
              setActiveKickPresetId(p.id);
            }}
            onSavePreset={(name) => {
              const created: KickPreset = { id: `kick_${Date.now()}`, name, config: { ...kickConfig } };
              const next = [...kickPresets, created];
              setKickPresets(next);
              setActiveKickPresetId(created.id);
              safeStore('ppl_kick_presets', next);
            }}
            onDeletePreset={(pid) => {
              const next = kickPresets.filter((p) => p.id !== pid);
              setKickPresets(next);
              safeStore('ppl_kick_presets', next);
              const fallback = next[0] || DEFAULT_KICK_PRESETS[0];
              setActiveKickPresetId(fallback.id);
              setKickConfig(fallback.config);
            }}
            isDarkMode={isDarkMode}
            lens={lens}
          />
        )}

        {activeTab === 'SPACE' && (
          <ReverbDesignerPanel
            config={reverbConfig}
            onChange={setReverbConfig}
            presets={reverbPresets}
            activePresetId={activeReverbPresetId}
            onSelectPreset={(p) => {
              setReverbConfig(p.config);
              setActiveReverbPresetId(p.id);
            }}
            onSavePreset={(name) => {
              const created: ReverbPreset = { id: `rev_${Date.now()}`, name, config: { ...reverbConfig } };
              const next = [...reverbPresets, created];
              setReverbPresets(next);
              setActiveReverbPresetId(created.id);
              safeStore('ppl_reverb_presets', next);
            }}
            onDeletePreset={(pid) => {
              const next = reverbPresets.filter((p) => p.id !== pid);
              setReverbPresets(next);
              safeStore('ppl_reverb_presets', next);
              const fallback = next[0] || DEFAULT_REVERB_PRESETS[0];
              setActiveReverbPresetId(fallback.id);
              setReverbConfig(fallback.config);
            }}
            attackTime={attackTime}
            releaseTime={releaseTime}
            onAttackChange={setAttackTime}
            onReleaseChange={setReleaseTime}
            isApertureActive={isApertureActive}
            onToggleAperture={() => setIsApertureActive((v) => !v)}
            coherence={coherence}
            isDarkMode={isDarkMode}
            lens={lens}
          />
        )}

        <DualLensPanel
          laymanTitle="Heart-paced tones against Earth's textbook cavity notes"
          laymanBody="Earth's atmosphere has well-known textbook electromagnetic resonance constants (the Schumann frequencies, starting near 7.83 Hz). These numbers are fixed reference constants here, not a live antenna reading. This tuner listens to your heart rate and plays a soft drone when a low whole-number multiple (up to 8x) lines up with one of those reference frequencies. With headphones, beats up to 30 Hz use separated left/right ear tones; higher Gamma presets use gentle volume pulsing."
          laymanTakeaway="Slow, steady breathing gently guides your heart rate; treat the lock bar as an exploratory acoustic exercise."
          classicalTitle="Coherence-Gated Binaural & Isochronic Synthesis"
          classicalBody="Maps smoothed cardiac frequency (median NN or HR/60 Hz) onto low-order integer-harmonic oscillator banks (n <= 8) with octave-folded carriers capped at <= 440 Hz. Beats <= 30 Hz use hard stereo separation (-1/+1 pan) bypassing shared convolver reverb to prevent L-R crosstalk; beats > 30 Hz switch to monaural/isochronic amplitude modulation because human superior olivary phase locking rolls off above ~30 Hz. Audio stays strictly opt-in, syncs to global master volume/mute, and suspends its AudioContext when idle."
          classicalFormula="Lock: n <= 8 & |f_mode / f_HR - n| < 0.045 · Carrier <= 440 Hz · f_c = 300 + C^2.5 * 14.7 kHz"
          frontierTitle="Earth-Ionosphere Cavity Resonance (Exploratory)"
          frontierBody="Explores low-order harmonic alignment between human cardiac rates and textbook Schumann cavity eigenmode constants (7.83, 14.3, 20.8, 27.3, 33.8 Hz) discussed in geomagnetic-cardiac synchronization hypotheses. Mode frequencies here are textbook constants; actual cavity modes vary modestly with ionospheric conditions."
          frontierCitation="Oschman & Oschman (2015) · McCraty et al. (2017) · Geomagnetic Resonance"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
