import { fillWrappedCentered } from '../../services/canvasText';
import React, { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import {
  Globe
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout
} from '../shared/ModuleTemplatePrimitives';
import { AlphaMetrics, BreathPhase } from '../../types';
import { audioArbiter } from '../../services/audioArbiter';
import { getPhoneHeartLabel } from '../../services/phoneHeartSource';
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
  KickConfig,
  KickPreset,
  LATTICE_CHANNELS,
  LATTICE_META,
  CHANNELS_BY_TYPE,
  LatticeType,
  PlanetaryPreset,
  ReverbConfig,
  ReverbPreset,
  DEFAULT_KICK_CONFIG,
  DEFAULT_KICK_PRESETS,
  DEFAULT_REVERB_CONFIG,
  DEFAULT_REVERB_PRESETS,
  GENTLE_EARTH_PRESET,
  HarmonicChannel
} from './planetary/planetaryTypes';
import {
  buildPlanetaryIntuitiveCoaching,
  computePlanetaryIntuitiveSummary,
  friendlyMoodLabel,
  type PlanetaryMoodFamily
} from './planetary/planetaryIntuitiveCanvas';
import { PlanetaryIntuitiveBento } from './planetary/PlanetaryIntuitiveBento';
import { PlanetaryEmpiricalBento } from './planetary/PlanetaryEmpiricalBento';
import { EarthFieldStrip } from './planetary/EarthFieldStrip';
import { useEarthField } from '../../hooks/useEarthField';
import { earthDroneLevel } from '../../services/earthField';
import { PlanetaryAudioEngine } from './planetary/planetaryAudioEngine';
import {
  ConductorInput,
  ConductorSummary,
  findNearestLock,
  lockDeviation,
  PlanetaryConductor
} from './planetary/planetaryConductor';
import { useCalmReadout } from '../../hooks/useCalmReadout';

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
      const mName = friendlyMoodLabel(winner.type);
      return compact ? `In tune · ${mName}` : `In tune with ${mName}`;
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

  // Earth's field, measured now. Polled only while this instrument is open.
  const earthField = useEarthField(!isHidden && isPowered);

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
    isSimulating,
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
    kickMuted,
    earthLevel: earthDroneLevel(earthField)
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
  // Every number and match below follows from this one, so they all turn over together
  const exciterBpm = useCalmReadout(showLiveNumbers && rawSmoothBpm > TUNER_MIN_VALID_BPM ? rawSmoothBpm : 0);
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
  const drawLattice = useCallback(({ ctx, width, height, dt, elapsed, calm }: CanvasDrawContext) => {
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

    if (v.lens === 'INTUITIVE') {
      ctx.clearRect(0, 0, width, height);
    } else {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, width, height);
    }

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

    if (width >= 260 && v.lens !== 'INTUITIVE') {
      ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = p.text;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.globalAlpha = 0.65;
      let lastRight = -Infinity;
      [7.83, 14.3, 27.3, 53.7].forEach((refHz) => {
        const label = refHz < 10 ? refHz.toFixed(2) : refHz.toFixed(1);
        const x = cx + ringRadiusLog(refHz, minR, maxR, LATTICE_F_MIN, LATTICE_F_MAX) + 2;
        const right = x + ctx.measureText(label).width;
        if (right > width - 4 || x < lastRight + 4) return;
        ctx.fillText(label, x, cy - 3);
        lastRight = right;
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
      let lastLabelR = -Infinity;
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
        // Higher harmonics bunch up on the log scale, so a label shows only where it has room
        if (width >= 300 && v.lens !== 'INTUITIVE' && r - lastLabelR >= 16) {
          lastLabelR = r;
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
        const pct = Math.round(lockQualityFromDeviation(dev) * 100);
        const text =
          v.lens === 'INTUITIVE'
            ? smoothHz > 0.3 && order >= 1 && order <= MAX_LOCK_HARMONIC
              ? `${friendlyMoodLabel(hc.type)} · ${pct}% match`
              : `${friendlyMoodLabel(hc.type)} ring`
            : smoothHz > 0.3 && order >= 1 && order <= MAX_LOCK_HARMONIC
              ? `${hc.name} · ${hc.freq.toFixed(2)} Hz · n=${order} · ${pct}%`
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
    ctx.fillText(calm('caption', caption), cx, height - 5, width - 16);
    ctx.restore();
  }, []);

  // =========================================================================
  // CANVAS 2 (FOCUS): 60 fps Real-Data Cardiac Exciter & Harmonic Lock Corridors
  // Uses WaveformFluid + traceMonotoneSpline on real beat-to-beat RR data
  // =========================================================================
  const drawExciterTrace = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const v = viewRef.current;
    const p = v.pal;

    if (v.lens === 'INTUITIVE') {
      ctx.clearRect(0, 0, width, height);
    } else {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, width, height);
    }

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

      ctx.restore();
    }

    // Drawn last, on a small plate, so the live trace never runs through the words
    const drawCorridorLabels = () => {
      const rows: number[] = [];
      ctx.save();
      ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      const winnerFirst = [...visibleCorridors].sort(
        (a, b) => Number(b.channel.id === v.activeChannelId) - Number(a.channel.id === v.activeChannelId)
      );
      for (const cor of winnerFirst) {
        const isWinner = cor.channel.id === v.activeChannelId;
        const y = Math.max(padT + 10, yOf(cor.targetBpm) - 2);
        if (rows.some((r) => Math.abs(r - y) < 12)) continue;
        rows.push(y);
        const text =
          v.lens === 'INTUITIVE'
            ? `${friendlyMoodLabel(cor.channel.type)} · ${cor.targetBpm.toFixed(0)} bpm`
            : `${cor.channel.name} (${cor.harmonic}x · ${cor.targetBpm.toFixed(1)})`;
        const tw = ctx.measureText(text).width;
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.probeBg;
        ctx.fillRect(padL + w - tw - 7, y - 11, tw + 6, 12);
        ctx.fillStyle = LATTICE_META[cor.channel.type as Exclude<LatticeType, 'HEART'>]?.color || '#38bdf8';
        ctx.globalAlpha = isWinner ? 1 : 0.85;
        ctx.fillText(text, padL + w - 4, y);
      }
      ctx.restore();
    };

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
      drawCorridorLabels();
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
      fillWrappedCentered(ctx, msg, padL + w / 2, padT + h / 2, w - 12);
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
    drawCorridorLabels();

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

    if (v.lens === 'INTUITIVE') {
      ctx.clearRect(0, 0, width, height);
    } else {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, width, height);
    }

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
      fillWrappedCentered(
        ctx,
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
          label: isIntuitive ? 'Live Sensor' : getPhoneHeartLabel(true) ?? 'Polar H10 Live',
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

  const handleSelectIntuitiveMood = useCallback(
    (mood: PlanetaryMoodFamily) => {
      setSelectedLattice(mood);
      setStackMutes({
        EARTH: mood !== 'EARTH',
        COSMIC: mood !== 'COSMIC',
        FLOW: mood !== 'FLOW',
        INSIGHT: mood !== 'INSIGHT',
        HEART: kickMuted
      });
      setMutes((prev) => {
        const next = { ...prev };
        for (const ch of CHANNELS_BY_TYPE[mood]) {
          next[ch.id] = false;
        }
        return next;
      });
    },
    [kickMuted]
  );

  // Auto-clear offline manual preview when live hardware or global Demo Mode starts streaming in Intuitive mode
  useEffect(() => {
    if (isIntuitive && isSimulatingBpm && (isConnected === true || isSimulating === true)) {
      setIsSimulatingBpm(false);
    }
  }, [isIntuitive, isSimulatingBpm, isConnected, isSimulating]);

  const activeMoodFamily: PlanetaryMoodFamily | null =
    activeChannel && activeChannel.type !== 'HEART' ? activeChannel.type : null;

  const intuitiveSummary = useMemo(
    () =>
      computePlanetaryIntuitiveSummary({
        opEval,
        exciterBpm,
        lockQualityPct,
        referenceScore: schumannRef ? schumannRef.score : null,
        coherence,
        hasActiveLock: Boolean(activeChannel),
        activeFamily: activeMoodFamily,
        selectedMood: selectedLattice,
        lockStreakSec,
        sessionBestStreakSec,
        isPreviewActive: isSimulatingBpm
      }),
    [
      opEval,
      exciterBpm,
      lockQualityPct,
      schumannRef,
      coherence,
      activeChannel,
      activeMoodFamily,
      selectedLattice,
      lockStreakSec,
      sessionBestStreakSec,
      isSimulatingBpm
    ]
  );

  const intuitiveCoaching = useMemo(
    () =>
      buildPlanetaryIntuitiveCoaching({
        audioNotice,
        masterMuted,
        audioEnabled,
        opEval,
        validRrCount: summary.validRrCount,
        exciterBpm,
        selectedMood: selectedLattice,
        activeFamily: activeMoodFamily,
        isPreviewActive: isSimulatingBpm,
        nearestTargetBpm: nearest ? nearest.targetBpm : null,
        nearestDeltaBpm: nearest ? nearest.deltaBpm : null
      }),
    [
      audioNotice,
      masterMuted,
      audioEnabled,
      opEval,
      summary.validRrCount,
      exciterBpm,
      selectedLattice,
      activeMoodFamily,
      isSimulatingBpm,
      nearest
    ]
  );

  const handleToggleUnifiedPacer = useCallback(() => {
    if (linkedPacerRunning) {
      handleStopUnifiedPacer();
    } else {
      handleStartUnifiedPacer();
    }
  }, [linkedPacerRunning]);

  const handleTogglePreview = useCallback(() => {
    setIsSimulatingBpm((prev) => {
      const next = !prev;
      if (next) setLocalBpm(60);
      return next;
    });
  }, []);

  const handleToggleHeartPulse = useCallback(() => {
    setKickMuted((v) => {
      const next = !v;
      setStackMutes((prev) => ({ ...prev, HEART: next }));
      return next;
    });
  }, []);

  const showOfflinePreviewToggle =
    isConnected === false && isSimulating !== true && (!summary.hasSignal || isSimulatingBpm);

  const earthStrip = (
    <EarthFieldStrip
      field={earthField}
      lens={lens}
      isDarkMode={isDarkMode}
      isHidden={isHidden}
      isPowered={isPowered}
      heart={isSimulating ? 'demo' : isConnected ? 'live' : 'none'}
    />
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Harmonic Drone',
        empirical: 'Planetary & Schumann Harmonic Tuner',
        frontier: 'Earth-Ionosphere Cavity Harmonic Tuner'
      }}
      subtitle={{
        intuitive: 'Soft mood-tuned soundscapes paced gently by your heartbeat',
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
          value={
            opEval.state === 'SQI_GATED' && isIntuitive
              ? 'Noisy'
              : opEval.state === 'STALE' && isIntuitive
                ? 'Paused'
                : activeChannel && isIntuitive
                  ? friendlyMoodLabel(activeChannel.type)
                  : headerValue
          }
          unit={headerUnit}
          accentColor={statusAccent}
        />
      }
      coachingPrefix={
        isIntuitive
          ? undefined
          : activeChannel
            ? lens === 'CLASSICAL'
              ? 'Harmonic Lock'
              : 'Cavity Coupled'
            : opEval.state === 'SQI_GATED'
              ? 'SQI Gate'
              : opEval.state === 'WARMUP'
                ? 'Calibrating'
                : 'Harmonic Tuner'
      }
      coachingCue={isIntuitive ? undefined : coachText}
      coachingAccentColor={statusAccent}
      haloAccentHex={statusAccent}
      haloIntensity={activeChannel ? 0.45 + 0.55 * lockQuality : 0.15}
      audioOverride={{
        active: audioEnabled && !masterMuted,
        onToggle: toggleAudio,
        onStop: disableAudio,
        onPreempt: disableAudio,
        profileLabel: isIntuitive ? 'Harmonic Drone Sound Bath' : 'Planetary Binaural Lattice Synth',
        tuningSummary: activeChannel
          ? isIntuitive
            ? `${friendlyMoodLabel(activeChannel.type)} · ${Math.round(exciterBpm)} beats/min`
            : `${activeChannel.name} (${activeChannel.freq.toFixed(2)} Hz) · ${exciterBpm.toFixed(1)} BPM`
          : exciterBpm > 0
            ? isIntuitive
              ? `${Math.round(exciterBpm)} beats/min`
              : `Exciter ${exciterBpm.toFixed(1)} BPM · Aperture ${isApertureActive ? 'Auto' : 'Bypass'}`
            : 'Standby · Opt-in audio off'
      }}
    >
      {isIntuitive ? (
        <PlanetaryIntuitiveBento
          earthStrip={earthStrip}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          audioEnabled={audioEnabled}
          masterMuted={masterMuted}
          audioNotice={audioNotice}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onToggleAudio={toggleAudio}
          pacerRunning={linkedPacerRunning}
          canControlPacer={canControlUnifiedPacer}
          onTogglePacer={handleToggleUnifiedPacer}
          selectedMood={selectedLattice}
          onSelectMood={handleSelectIntuitiveMood}
          heartPulseEnabled={!kickMuted}
          onToggleHeartPulse={handleToggleHeartPulse}
          fadeMinutes={fadeMinutes}
          fadeRemainingMin={fadeRemainingMin}
          onSelectFadeMinutes={setFadeMinutes}
          showOfflinePreviewToggle={showOfflinePreviewToggle}
          isPreviewActive={isSimulatingBpm}
          onTogglePreview={handleTogglePreview}
          summary={intuitiveSummary}
          coaching={intuitiveCoaching}
          drawLattice={drawLattice}
          drawExciterTrace={drawExciterTrace}
          onStageClick={handleStageClick}
          onStageMove={handleStageMove}
          onStageLeave={() => {
            latticeHoverRingRef.current = null;
          }}
          onTraceMove={handleTraceMove}
          onTraceLeave={() => {
            traceHoverXRef.current = null;
          }}
        />
      ) : (
        <PlanetaryEmpiricalBento
          earthStrip={earthStrip}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          lens={lens}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          activeTab={activeTab}
          onChangeActiveTab={setActiveTab}
          opEval={opEval}
          provenance={provenance}
          audioEnabled={audioEnabled}
          masterMuted={masterMuted}
          audioNotice={audioNotice}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onToggleAudio={toggleAudio}
          droneMuted={droneMuted}
          onToggleDroneMuted={() => setDroneMuted((v) => !v)}
          kickMuted={kickMuted}
          onToggleKickMuted={() => setKickMuted((v) => !v)}
          fadeMinutes={fadeMinutes}
          fadeRemainingMin={fadeRemainingMin}
          onChangeFadeMinutes={setFadeMinutes}
          presets={presets}
          activePresetId={activePresetId}
          onApplyPreset={applyMasterPreset}
          showPresetSave={showPresetSave}
          onTogglePresetSave={() => setShowPresetSave((s) => !s)}
          presetDraftName={presetDraftName}
          onChangePresetDraftName={setPresetDraftName}
          onSaveMasterPreset={saveMasterPreset}
          onDeleteMasterPreset={deleteMasterPreset}
          isSimulatingBpm={isSimulatingBpm}
          onToggleSimulatingBpm={() => setIsSimulatingBpm((v) => !v)}
          localBpm={localBpm}
          onChangeLocalBpm={setLocalBpm}
          exciterBpm={exciterBpm}
          exciterHz={exciterHz}
          rrDriven={summary.rrDriven}
          validRrCount={summary.validRrCount}
          cleanRrCount={exciterModelRef.current.count}
          sourceBadge={sourceBadge}
          lockQualityPct={lockQualityPct}
          activeChannel={activeChannel}
          qualityChannel={qualityChannel}
          selectedRing={selectedRing}
          schumannRef={schumannRef}
          coachText={coachText}
          labChannelRows={labChannelRows}
          linkedPacerRunning={linkedPacerRunning}
          linkedPacerRateBpm={linkedPacerRateBpm}
          linkedPacerPhaseLabel={linkedPacerPhaseLabel}
          validChestRespBpm={validChestRespBpm}
          canControlUnifiedPacer={canControlUnifiedPacer}
          onStartUnifiedPacer={handleStartUnifiedPacer}
          onStopUnifiedPacer={handleStopUnifiedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          lockStreakSec={lockStreakSec}
          sessionBestStreakSec={sessionBestStreakSec}
          records={records}
          mostLockedChannel={mostLockedChannel}
          onResetRecords={() => {
            clearTunerLockRecords();
            recordsRef.current = { ...EMPTY_TUNER_LOCK_RECORDS, modeLockedSec: {} };
            setRecords({ ...EMPTY_TUNER_LOCK_RECORDS, modeLockedSec: {} });
          }}
          drawLattice={drawLattice}
          drawExciterTrace={drawExciterTrace}
          drawLabSpectrum={drawLabSpectrum}
          handleStageClick={handleStageClick}
          handleStageMove={handleStageMove}
          handleStageLeave={() => {
            latticeHoverRingRef.current = null;
          }}
          handleTraceMove={handleTraceMove}
          handleTraceLeave={() => {
            traceHoverXRef.current = null;
          }}
          handleSpecMove={handleSpecMove}
          handleSpecLeave={() => {
            specHoverXRef.current = null;
          }}
          selectedLattice={selectedLattice}
          onSelectLattice={setSelectedLattice}
          stackMutes={stackMutes}
          onToggleStackMute={(t) => setStackMutes((prev) => ({ ...prev, [t]: !prev[t] }))}
          volumes={volumes}
          mutes={mutes}
          binauralFreqs={binauralFreqs}
          binauralLocks={binauralLocks}
          onVolumeChange={(chId, val) => setVolumes((prev) => ({ ...prev, [chId]: val }))}
          onMuteToggle={(chId) => setMutes((prev) => ({ ...prev, [chId]: !prev[chId] }))}
          onBinauralChange={(t, val) => setBinauralFreqs((prev) => ({ ...prev, [t]: val }))}
          onToggleBinauralLock={(t) => setBinauralLocks((prev) => ({ ...prev, [t]: !prev[t] }))}
          kickConfig={kickConfig}
          onChangeKickConfig={setKickConfig}
          onTestKick={() => {
            const played = engineRef.current?.playTestKick(kickConfig, volumes['HEART_KICK'] ?? 0.8);
            if (!played) {
              flashAudioNotice('Global master mute is active — kick preview blocked.');
            }
          }}
          kickPresets={kickPresets}
          activeKickPresetId={activeKickPresetId}
          onSelectKickPreset={(p) => {
            setKickConfig(p.config);
            setActiveKickPresetId(p.id);
          }}
          onSaveKickPreset={(name) => {
            const created: KickPreset = { id: `kick_${Date.now()}`, name, config: { ...kickConfig } };
            const next = [...kickPresets, created];
            setKickPresets(next);
            setActiveKickPresetId(created.id);
            safeStore('ppl_kick_presets', next);
          }}
          onDeleteKickPreset={(pid) => {
            const next = kickPresets.filter((p) => p.id !== pid);
            setKickPresets(next);
            safeStore('ppl_kick_presets', next);
            const fallback = next[0] || DEFAULT_KICK_PRESETS[0];
            setActiveKickPresetId(fallback.id);
            setKickConfig(fallback.config);
          }}
          onToggleKickMuteFromPanel={() => {
            const currentlyMuted = !!mutes['HEART_KICK'] || !!stackMutes['HEART'];
            setMutes((prev) => ({ ...prev, HEART_KICK: !currentlyMuted }));
            if (currentlyMuted) setStackMutes((prev) => ({ ...prev, HEART: false }));
          }}
          reverbConfig={reverbConfig}
          onChangeReverbConfig={setReverbConfig}
          reverbPresets={reverbPresets}
          activeReverbPresetId={activeReverbPresetId}
          onSelectReverbPreset={(p) => {
            setReverbConfig(p.config);
            setActiveReverbPresetId(p.id);
          }}
          onSaveReverbPreset={(name) => {
            const created: ReverbPreset = { id: `rev_${Date.now()}`, name, config: { ...reverbConfig } };
            const next = [...reverbPresets, created];
            setReverbPresets(next);
            setActiveReverbPresetId(created.id);
            safeStore('ppl_reverb_presets', next);
          }}
          onDeleteReverbPreset={(pid) => {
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
          fmtDuration={fmtDuration}
        />
      )}
    </ModuleWrapper>
  );
};
