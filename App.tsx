
import React, { useState, useEffect, useCallback, useRef, useMemo, Suspense } from 'react';
import { lazyWithReload } from './utils/lazyWithReload';
import { 
  ChakraType, HRMData, TuningSystem, VoiceMetrics, 
  BreathPhase, BellType, NoiseColor, SimPreset, BreathAudioConfig
} from './types';
import { BioSimEngine } from './services/simulationEngine';
import { OpticalGate } from './services/opticalGate';
import { usePhoneHeartSource } from './hooks/usePhoneHeartSource';
import { getPhoneHeartKind, getPhoneHeartLabel } from './services/phoneHeartSource';
import { openCameraCard } from './services/phoneSensorStore';
import { CameraSensorCard } from './components/shared/CameraSensorCard';
import { sanitizeHeartRate } from './services/dataSanitizer';
import { telemetryHealth } from './services/telemetryHealth';
import {
  PolarAccSample,
  PolarEcgSample,
  PolarPmdStats,
  POLAR_PMD_SERVICE,
  BLE_BATTERY_SERVICE,
  resetSharedHwTime
} from './services/polarPmd';
import { resetBentovCache } from './services/bentovDsp';
import {
  BEAT_GAP_MS,
  FlightReplayController,
  HeartFlightRecordingV1,
  FlightRecordingSource,
  buildRecordingFilename,
  downloadFile,
  downloadRecording,
  parseFlightRecordingJson
} from './services/sessionRecorder';
import { recordingKeeper, recordingVault, type StoredRecording } from './services/recordingVault';
import { appendAcc, appendEcg } from './services/rawSampleBuffers';
import { formatLength } from './utils/formatLength';
import { HeartLink, HeartLinkState } from './services/heartLink';
import {
  computeCircadianBaselines,
  computeOptimalResonance,
  getCircadianBucket,
  loadCoherenceSessions
} from './services/coherenceMemory';
import { synthesizeHolisticState } from './services/holisticDashboardDsp';
import { guideLog, lungAngle } from './services/guideLock';
import { KEEP_BEATS_MS, noteSilence, timedBeats } from './services/timedBeats';
import { exportSessionSummaryPng } from './services/sessionCardExporter';
import { sensoryCueEngine, SensoryCueConfig } from './services/sensoryCueEngine';
import { heartbeatAudioEngine } from './services/heartbeatAudioEngine';
import { moduleAudioEngine } from './services/moduleAudioEngine';
import { moduleAudioFocus } from './services/moduleAudioFocus';
import { alienAudioEngine, computePacerBreathPhaseRad, type AlienNoiseModel } from './services/alienAudioEngine';
import { breathAudioEngine } from './services/breathAudioEngine';
import { instrumentJourney } from './services/instrumentJourney';
import { breathVolumeAtPhase, createLivePacerState, orbScaleFromBreathVolume, pacerStateAt } from './services/pacerClock';
import { breathSessionBridge } from './services/breathSessionBridge';
import { createAudioContext } from './services/audioArbiter';
import { useMasterMute } from './hooks/useSettled';
import { useDialogFocus } from './hooks/useDialogFocus';
import {
  appendCalmEntry,
  isMeasuredSource,
  makeCalmEntry,
  loadCalmJournal,
  subscribeCalmJournal,
  toDateKey,
  undoCalmEntry,
  updateCalmEntryMeta,
  type CalmPracticeEntry,
  type HowIFeelTag,
  type PracticeContextTag,
  type SessionDurationSec
} from './services/calmSessionJournal';
import {
  countsForProgram,
  programConfig,
  programStep,
  trainingProgram
} from './services/trainingProgram';
import { getPersonalPace } from './services/todaySuggestion';
import {
  DEFAULT_OPENING,
  DEFAULT_TIPS,
  numberToWords,
  sessionVoice
} from './services/sessionVoice';
import { useSessionVoice, useSessionVoiceFeed } from './hooks/useSessionVoice';
import { publishLiveHeart } from './services/liveHeart';
import { MIN_REPLAY_SEC, sessionBeats } from './services/sessionReplay';
import { sessionEnding } from './services/sessionEnding';
import { SessionEndingSheet, endingName, useSessionEnding } from './components/journey/SessionEndingSheet';
import {
  HEART_RATE_STALE_MS,
  isHeartRateStale,
  nextDropoutBeatMark
} from './services/heartRateStaleness';
import { StrapHeartRate } from './services/strapHeartRate';
import { noteBeat } from './services/beatGlow';
import { trainingEngine } from './services/coherenceTraining';
import { useTrainingFeed } from './hooks/useTraining';
import { captureCosmicContext, keepSpaceWeatherFresh } from './services/cosmicContext';
import { SweetSpotWizardModal } from './components/modules/CalmRetentionWidgets';
import { palmHaptics } from './services/palmHaptics';
import {
  loadWorkspacePrefs,
  saveWorkspacePrefs,
  resolveDoorTransition,
  wakeLockManager,
  QUICK_BREATH_PROTOCOLS,
  type ExperienceDoor,
  type QuickBreathProtocolId
} from './services/workspacePrefs';
import { liveSessionGate } from './services/liveSessionGate';
import { CircleBridge } from './components/modules/dyadicSync/CircleBridge';
import { getCircleSyncForVisuals } from './services/circleLink';

// THE NEW ENGINE
import { useBioEngine } from './hooks/useBioEngine';
import { ModuleShield } from './components/system/ModuleShield';
import { StyleEditor, UIConfig, DEFAULT_UI_CONFIG, DAY_UI_CONFIG, StyleContext, UIPreset, FACTORY_PRESETS } from './components/system/StyleEditor';
import { ThemeGalleryModal } from './components/system/ThemeGalleryModal';
import { SessionStrip, type SessionStripProps } from './components/shell/SessionStrip';
import {
  formatCompletedSessionMessage,
  formatSessionDurationWords,
  nextCompletedBannerIdOnFinish,
  scrollElementBelowHeader,
  shouldShowCompletedSessionStrip
} from './services/guidedSessionUi';
import { isMotionCalm } from './services/motionPreference';
import { formatShellRoute, isShellHash, parseShellRoute, shellRoutePageKey, type ShellRoute } from './services/shellRoute';
import { doorOf, INSTRUMENT_MAP } from './config/instrumentMap';
import { DoorViewSwitch } from './components/shell/DoorViewSwitch';
import { getHeartThemeById, DEFAULT_DARK_THEME_ID, DEFAULT_LIGHT_THEME_ID } from './config/themes';
import {
  applyHeartThemeToDocument,
  loadSavedThemeId,
  saveSelectedThemeId,
  loadLastModeThemeId,
  saveLastModeThemeId
} from './services/themeRuntime';
import { GlobalLensContext, ScienceLens } from './components/shared/DualLensCard';
import { ModuleFocusContext } from './components/ModuleWrapper';
import { CHAPTER_META, MODULE_MAP, WORKSPACE_PRESETS } from './config/moduleCatalog';
import {
  ConsolidatedSuiteId,
  getParentSuiteId,
  isConsolidatedSuiteId
} from './services/engineCapabilities';
import { PrimaryBiofeedbackDashboard } from './components/modules/PrimaryBiofeedbackDashboard';
import type { TabbedSuiteId } from './components/modules/ConsolidatedSuites';
import { WorkspaceHeader } from './components/shell/WorkspaceHeader';
import { InstrumentRail } from './components/shell/InstrumentRail';
import { CommandPalette } from './components/shell/CommandPalette';
import { FocusTheaterOverlay } from './components/shell/FocusTheaterOverlay';
import { AppFooterNav, type FooterTabId } from './components/shell/AppFooterNav';
import { LabHubView, type LabSubView } from './components/shell/LabHubView';
import { JourneyHubView, type JourneySubTab } from './components/shell/JourneyHubView';
import { YouHubView, type YouSubTab } from './components/shell/YouHubView';
import { ALIEN_CHAMBERS, type AlienChamberId } from './components/alien/alienTypes';

const EMPTY_WAVEFORM: { i: number; v: number }[] = [];
const EMPTY_RAW_ECG: number[] = [];

// Lazy-loaded Alien Temple Stage, Suites, Documentation Modal & 44 Specialized Labs (P1-5 Code-Splitting)
const AlienTempleStage = lazyWithReload(() =>
  import('./components/alien/AlienTempleStage').then(m => ({ default: m.AlienTempleStage }))
);
const ConsolidatedSuiteRenderer = lazyWithReload(() =>
  import('./components/modules/ConsolidatedSuites').then(m => ({ default: m.ConsolidatedSuiteRenderer }))
);
const ModuleInfo = lazyWithReload(() =>
  import('./components/info/ModuleInfo').then(m => ({ default: m.ModuleInfo }))
);

const HvmbHeartModule = lazyWithReload(() => import('./components/modules/HvmbHeartModule').then(m => ({ default: m.HvmbHeartModule })));
const PreStimulusLabModule = lazyWithReload(() => import('./components/modules/PreStimulusLabModule').then(m => ({ default: m.PreStimulusLabModule })));
const SyntropyWaveModule = lazyWithReload(() => import('./components/modules/SyntropyWaveModule').then(m => ({ default: m.SyntropyWaveModule })));
const HeartDnaCouplerModule = lazyWithReload(() => import('./components/modules/HeartDnaCouplerModule').then(m => ({ default: m.HeartDnaCouplerModule })));
const BentovStandingWaveModule = lazyWithReload(() => import('./components/modules/BentovStandingWaveModule').then(m => ({ default: m.BentovStandingWaveModule })));
const TimeDilationModule = lazyWithReload(() => import('./components/modules/TimeDilationModule').then(m => ({ default: m.TimeDilationModule })));
const DyadicSyncModule = lazyWithReload(() => import('./components/modules/DyadicSyncModule').then(m => ({ default: m.DyadicSyncModule })));
const BioinfoCarrierModule = lazyWithReload(() => import('./components/modules/BioinfoCarrierModule').then(m => ({ default: m.BioinfoCarrierModule })));
const InteroceptionLabModule = lazyWithReload(() => import('./components/modules/InteroceptionLabModule').then(m => ({ default: m.InteroceptionLabModule })));
const SpaceWeatherModule = lazyWithReload(() => import('./components/modules/SpaceWeatherModule').then(m => ({ default: m.SpaceWeatherModule })));
const McgDipoleModule = lazyWithReload(() => import('./components/modules/McgDipoleModule').then(m => ({ default: m.McgDipoleModule })));
const CoherenceMemoryModule = lazyWithReload(() => import('./components/modules/CoherenceMemoryModule').then(m => ({ default: m.CoherenceMemoryModule })));
const EcgModule = lazyWithReload(() => import('./components/modules/EcgModule').then(m => ({ default: m.EcgModule })));
const PulseModule = lazyWithReload(() => import('./components/modules/PulseModule').then(m => ({ default: m.PulseModule })));
const PlanetaryTunerModule = lazyWithReload(() => import('./components/modules/PlanetaryTunerModule').then(m => ({ default: m.PlanetaryTunerModule })));
const SpectralCoherenceModule = lazyWithReload(() => import('./components/modules/SpectralCoherenceModule').then(m => ({ default: m.SpectralCoherenceModule })));
const MayerModule = lazyWithReload(() => import('./components/modules/MayerModule').then(m => ({ default: m.MayerModule })));
const VagalAgeModule = lazyWithReload(() => import('./components/modules/VagalAgeModule').then(m => ({ default: m.VagalAgeModule })));
const VagalDynamicsModule = lazyWithReload(() => import('./components/modules/VagalDynamicsModule').then(m => ({ default: m.VagalDynamicsModule })));
const BreathStudioModule = lazyWithReload(() => import('./components/modules/BreathStudioModule').then(m => ({ default: m.BreathStudioModule })));
const CarrierWaveModule = lazyWithReload(() => import('./components/modules/CarrierWaveModule').then(m => ({ default: m.CarrierWaveModule })));
const ZeroPointModule = lazyWithReload(() => import('./components/modules/ZeroPointModule').then(m => ({ default: m.ZeroPointModule })));
const DistributionTopologyModule = lazyWithReload(() => import('./components/modules/DistributionTopologyModule').then(m => ({ default: m.DistributionTopologyModule })));
const DiagnosticsModule = lazyWithReload(() => import('./components/modules/DiagnosticsModule').then(m => ({ default: m.DiagnosticsModule })));
const LorenzModule = lazyWithReload(() => import('./components/modules/LorenzModule').then(m => ({ default: m.LorenzModule })));
const HarmonicsModule = lazyWithReload(() => import('./components/modules/HarmonicsModule').then(m => ({ default: m.HarmonicsModule })));
const PoincareModule = lazyWithReload(() => import('./components/modules/PoincareModule').then(m => ({ default: m.PoincareModule })));
const ResonanceTunerModule = lazyWithReload(() => import('./components/modules/ResonanceTunerModule').then(m => ({ default: m.ResonanceTunerModule })));
const AutonomicCompassModule = lazyWithReload(() => import('./components/modules/AutonomicCompassModule').then(m => ({ default: m.AutonomicCompassModule })));
const VascularTransitModule = lazyWithReload(() => import('./components/modules/VascularTransitModule').then(m => ({ default: m.VascularTransitModule })));
const ResilienceModule = lazyWithReload(() => import('./components/modules/ResilienceModule').then(m => ({ default: m.ResilienceModule })));
const SparkThudModule = lazyWithReload(() => import('./components/modules/SparkThudModule').then(m => ({ default: m.SparkThudModule })));
const BiomechanicalFieldModule = lazyWithReload(() => import('./components/modules/BiomechanicalFieldModule').then(m => ({ default: m.BiomechanicalFieldModule })));
const SeismicModule = lazyWithReload(() => import('./components/modules/SeismicModule').then(m => ({ default: m.SeismicModule })));
const CardioPulmonaryLockModule = lazyWithReload(() => import('./components/modules/CardioPulmonaryLockModule').then(m => ({ default: m.CardioPulmonaryLockModule })));
const AlternansModule = lazyWithReload(() => import('./components/modules/AlternansModule').then(m => ({ default: m.AlternansModule })));
const HysteresisModule = lazyWithReload(() => import('./components/modules/HysteresisModule').then(m => ({ default: m.HysteresisModule })));
const SonicMirrorModule = lazyWithReload(() => import('./components/modules/SonicMirrorModule').then(m => ({ default: m.SonicMirrorModule })));
const TelemetryModule = lazyWithReload(() => import('./components/modules/TelemetryModule').then(m => ({ default: m.TelemetryModule })));
const ChronoStrataModule = lazyWithReload(() => import('./components/modules/ChronoStrataModule').then(m => ({ default: m.ChronoStrataModule })));
const NeuroCapacitanceModule = lazyWithReload(() => import('./components/modules/NeuroCapacitanceModule').then(m => ({ default: m.NeuroCapacitanceModule })));
const FragmentationLensModule = lazyWithReload(() => import('./components/modules/FragmentationLensModule').then(m => ({ default: m.FragmentationLensModule })));
const CardiacLoopModule = lazyWithReload(() => import('./components/modules/CardiacLoopModule').then(m => ({ default: m.CardiacLoopModule })));
const RecurrenceModule = lazyWithReload(() => import('./components/modules/RecurrenceModule').then(m => ({ default: m.RecurrenceModule })));

import {
  ShieldAlert, Play, Square, Maximize2, X, Headphones, Search, Moon, Sun, MessageSquare, Volume2, VolumeX
} from 'lucide-react';

/** Lets the demo person fidget, in the private dial-in copy only. */
let movementAt: typeof import('./services/dialIn').movementAt | null = null;
if (import.meta.env.VITE_DIAL_IN === '1') void import('./services/dialIn').then(m => (movementAt = m.movementAt));

const HR_SERVICE = "heart_rate";

// Helper to determine text contrast (YIQ)
const getLuminance = (hex: string) => {
    const rgb = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!rgb) return 0;
    const r = parseInt(rgb[1], 16);
    const g = parseInt(rgb[2], 16);
    const b = parseInt(rgb[3], 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

export const App: React.FC = () => {
  const initialPrefsRef = useRef<ReturnType<typeof loadWorkspacePrefs> | null>(null);
  if (initialPrefsRef.current === null) {
    initialPrefsRef.current = loadWorkspacePrefs();
  }
  const initialPrefs = initialPrefsRef.current;

  // UI State (persisted via workspacePrefs)
  const [userAge, setUserAge] = useState(initialPrefs.userAge);
  const [tuningSystem, setTuningSystem] = useState<TuningSystem>(initialPrefs.tuningSystem);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [btState, setBtState] = useState<HeartLinkState>('idle');
  const [btNeedsNewTab, setBtNeedsNewTab] = useState(false);
  const [isPolar, setIsPolar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // --- 20-THEME LUXURY SYSTEM & STYLE EDITOR PERSISTENCE ---
  const [activeThemeId, setActiveThemeId] = useState<string>(() => loadSavedThemeId());
  const [showThemeGallery, setShowThemeGallery] = useState(false);

  const [uiConfig, setUiConfig] = useState<UIConfig>(() => {
    try {
        const defaultId = localStorage.getItem('ui_default_id');
        if (defaultId) {
             // 1. Check Custom
             const savedPresets = localStorage.getItem('ui_presets');
             if (savedPresets) {
                 const parsed = JSON.parse(savedPresets) as UIPreset[];
                 const found = Array.isArray(parsed) ? parsed.find(p => p && p.id === defaultId) : undefined;
                 if (found && found.config && typeof found.config === 'object' && typeof found.config.appBgColor === 'string') {
                   return found.config;
                 }
             }
             // 2. Check Factory (20 Heart Themes)
             const factory = FACTORY_PRESETS.find(p => p.id === defaultId);
             if (factory) return factory.config;
        }
        const savedThemeId = loadSavedThemeId();
        return { ...getHeartThemeById(savedThemeId).uiConfig };
    } catch (e) {
        console.error("Failed to load UI Config", e);
    }
    return DEFAULT_UI_CONFIG;
  });
  // --- PERSISTENCE LOGIC END ---

  const lastDarkThemeIdRef = useRef<string>(loadLastModeThemeId('dark'));
  const lastLightThemeIdRef = useRef<string>(loadLastModeThemeId('light'));
  const lastDarkConfigRef = useRef<UIConfig>(
    getLuminance(uiConfig.appBgColor) < 0.5 ? uiConfig : { ...getHeartThemeById(DEFAULT_DARK_THEME_ID).uiConfig }
  );
  const lastLightConfigRef = useRef<UIConfig>(
    getLuminance(uiConfig.appBgColor) >= 0.5 ? uiConfig : { ...getHeartThemeById(DEFAULT_LIGHT_THEME_ID).uiConfig }
  );

  // Day/Night Mode derived from active theme canvas luminance
  const isDarkMode = useMemo(() => {
      return getLuminance(uiConfig.appBgColor) < 0.5;
  }, [uiConfig.appBgColor]);

  const themeMode: 'day' | 'night' = isDarkMode ? 'night' : 'day';

  const handleSelectTheme = useCallback((themeId: string) => {
    const theme = getHeartThemeById(themeId);
    setActiveThemeId(theme.id);
    saveSelectedThemeId(theme.id);
    saveLastModeThemeId(theme.mode, theme.id);
    if (theme.mode === 'dark') {
      lastDarkThemeIdRef.current = theme.id;
    } else {
      lastLightThemeIdRef.current = theme.id;
    }
    setUiConfig(prev => {
      const nextCfg: UIConfig = {
        ...theme.uiConfig,
        padding: prev.padding,
        gap: prev.gap,
        zenMode: prev.zenMode
      };
      if (theme.mode === 'dark') {
        lastDarkConfigRef.current = nextCfg;
      } else {
        lastLightConfigRef.current = nextCfg;
      }
      return nextCfg;
    });
  }, []);

  const handleSetThemeMode = useCallback((nextMode: 'day' | 'night') => {
    try {
      localStorage.setItem('heart_theme_mode', nextMode);
    } catch { /* ignore */ }
    const targetId = nextMode === 'day' ? lastLightThemeIdRef.current : lastDarkThemeIdRef.current;
    const targetTheme = getHeartThemeById(targetId);
    setActiveThemeId(targetTheme.id);
    saveSelectedThemeId(targetTheme.id);
    setUiConfig(prev => {
      const prevIsDark = getLuminance(prev.appBgColor) < 0.5;
      if (prevIsDark) {
        lastDarkConfigRef.current = prev;
      } else {
        lastLightConfigRef.current = prev;
      }
      const nextCfg: UIConfig = {
        ...targetTheme.uiConfig,
        borderRadius: prev.borderRadius,
        padding: prev.padding,
        gap: prev.gap,
        zenMode: prev.zenMode,
        texture: prev.texture,
        textureOpacity: prev.textureOpacity,
        animationSpeed: prev.animationSpeed
      };
      return nextCfg;
    });
  }, []);

  const handleToggleDayNight = useCallback(() => {
    handleSetThemeMode(themeMode === 'night' ? 'day' : 'night');
  }, [handleSetThemeMode, themeMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    applyHeartThemeToDocument(getHeartThemeById(activeThemeId), uiConfig);
  }, [activeThemeId, uiConfig]);

  const [showStyleEditor, setShowStyleEditor] = useState(false);

  // Simulation State — auto-starts in gentle Resonance Flow so instruments are alive on frame 1
  const [isSimulating, setIsSimulating] = useState(true);
  const [simPreset, setSimPreset] = useState<SimPreset>(initialPrefs.simPreset);
  const simulatorRef = useRef<BioSimEngine | null>(null);
  
  // Hardware & I/O State
  const [hrmData, setHrmData] = useState<HRMData>({ bpm: 0, rrIntervals: [], timestamp: 0 });
  const [pmdStats, setPmdStats] = useState<PolarPmdStats | null>(null);
  const [voiceMetrics, setVoiceMetrics] = useState<VoiceMetrics>({ formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 });
  const [isOpticalGateActive, setIsOpticalGateActive] = useState(false);
  const opticalGateRef = useRef<OpticalGate | null>(null);
  const deviceRef = useRef<any>(null);

  // Audio/Pacer State
  const [isPacerRunning, setIsPacerRunning] = useState(false);
  const isPacerRunningRef = useRef(false);
  isPacerRunningRef.current = isPacerRunning;
  const [breathConfig, setBreathConfig] = useState(initialPrefs.breathConfig);
  const prevCycleDurRef = useRef<number>(
    Math.max(1000, (initialPrefs.breathConfig.inhale + initialPrefs.breathConfig.holdIn + initialPrefs.breathConfig.exhale + initialPrefs.breathConfig.holdOut) * 1000)
  );
  const activeOceanNodesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const [pacerState, setPacerState] = useState({ phase: 'Inhale' as BreathPhase, progress: 0, timeLeft: 5.0, totalProgress: 0 });
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [isPacerDocked, setIsPacerDocked] = useState(false);
  const [showAudioSettings, setShowAudioSettings] = useState(false);

  // Raw Session Flight Recorder & Playback State
  const sessionRecorderRef = useRef(recordingKeeper.recorder);
  const replayCtrlRef = useRef<FlightReplayController | null>(null);
  const [isRecordingSession, setIsRecordingSession] = useState(false);
  const isRecordingSessionRef = useRef(false);
  isRecordingSessionRef.current = isRecordingSession;
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);
  const [loadedRecording, setLoadedRecording] = useState<HeartFlightRecordingV1 | null>(null);
  const [isReplaying, setIsReplaying] = useState(false);
  const isReplayingRef = useRef(false);
  isReplayingRef.current = isReplaying;
  const [isReplayPaused, setIsReplayPaused] = useState(false);
  const [replayProgressMs, setReplayProgressMs] = useState(0);
  const [replayDurationMs, setReplayDurationMs] = useState(0);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2>(1);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const sessionNoticeTimerRef = useRef<number | null>(null);
  const [audioConfig, setAudioConfig] = useState<BreathAudioConfig>({
    waveVolume: 0.75,
    toneVolume: 0,
    chimeVolume: 0.6,
    inhalePitch: 220,
    exhalePitch: 330,
    noiseType: 'brown',
    bellType: 'bowl'
  });
  const [resonantFreq, setResonantFreq] = useState<number>(6.0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const noiseBufferRef = useRef<AudioBuffer | null>(null);
  const cycleStartRef = useRef<number>(Date.now());
  const audioConfigRef = useRef<BreathAudioConfig>(audioConfig);
  audioConfigRef.current = audioConfig;
  const audioEnabledRef = useRef<boolean>(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const wasStdPacerAudioRef = useRef<boolean>(false);

  // Workspace Shell & Layout State (Calm Sanctuary default; persisted in workspacePrefs)
  const [activeModal, setActiveModal] = useState<string | null>(null);
  const guidePopup = useDialogFocus();
  const [activeLayoutId, setActiveLayoutId] = useState<string>(initialPrefs.activeLayoutId);
  const [footerTab, setFooterTab] = useState<FooterTabId>(() =>
    initialPrefs.activeLayoutId === 'alien_temple' ? 'alien' : 'home'
  );
  const lastNonAlienTabRef = useRef<Exclude<FooterTabId, 'alien'>>('home');
  const footerTabRef = useRef<FooterTabId>(footerTab);
  footerTabRef.current = footerTab;
  const [routeHydrated, setRouteHydrated] = useState<boolean>(false);
  const [selectedLabSuiteId, setSelectedLabSuiteId] = useState<ConsolidatedSuiteId | null>(null);
  const [labSubView, setLabSubView] = useState<LabSubView>('suites');
  const [journeySection, setJourneySection] = useState<JourneySubTab>('progress');
  const [youSection, setYouSection] = useState<YouSubTab>('sound');
  const [experienceDoor, setExperienceDoor] = useState<ExperienceDoor>(initialPrefs.door);
  const [activeProtocol, setActiveProtocol] = useState<QuickBreathProtocolId>(initialPrefs.activeProtocol);
  const [showDeepMetrics, setShowDeepMetrics] = useState<boolean>(initialPrefs.showDeepMetrics);
  const [welcomed, setWelcomed] = useState<boolean>(initialPrefs.welcomed);
  const [isPulseTapMode, setIsPulseTapMode] = useState<boolean>(false);
  const [pulseTapBpm, setPulseTapBpm] = useState<number | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(() => wakeLockManager.isActive());
  const [calmJournal, setCalmJournal] = useState<CalmPracticeEntry[]>(() => loadCalmJournal());
  const [completedEntry, setCompletedEntry] = useState<CalmPracticeEntry | null>(null);
  const [completedBannerId, setCompletedBannerId] = useState<string | null>(null);
  const summaryScrollRafRef = useRef<number | null>(null);
  const [sessionDurationSec, setSessionDurationSec] = useState<SessionDurationSec>(120);
  const sessionDurationSecRef = useRef<SessionDurationSec>(sessionDurationSec);
  sessionDurationSecRef.current = sessionDurationSec;
  const [showSweetSpotWizard, setShowSweetSpotWizard] = useState<boolean>(false);
  const [sessionElapsedSec, setSessionElapsedSec] = useState<number>(0);
  const [palmHapticsEnabled, setPalmHapticsEnabled] = useState<boolean>(() => palmHaptics.isEnabled());
  const [masterMuted, setMasterMuted] = useMasterMute();
  const sessionStartMsRef = useRef<number | null>(null);
  const beforeSnapshotRef = useRef<{
    bpm: number;
    balance: number;
    rmssd: number;
    protocolId: string;
    protocolLabel: string;
    cadenceBpm: number;
    programStep?: number;
  } | null>(null);
  const showSessionNoticeRef = useRef<(msg: string, showMs?: number) => void>(() => {});
  const [protocolRemainingSec, setProtocolRemainingSec] = useState<number | null>(null);
  const protocolEndsAtRef = useRef<number | null>(null);
  const [activeAlienChamber, setActiveAlienChamber] = useState<AlienChamberId>('horizon');
  const [suiteActiveTabs, setSuiteActiveTabs] = useState<Record<TabbedSuiteId, string>>({
    master_vagal_hub: 'vagal_dynamics',
    resonance_suite: 'mayer',
    clinical_ecg_suite: 'ecg',
    nonlinear_suite: 'resilience',
    mechanics_somatic_suite: 'seismic',
    acoustic_harmonic_suite: 'sonic',
    contemplative_lab_suite: 'bentov_wave',
    frontier_3d_suite: 'hvmb_heart',
    dyadic_memory_suite: 'coherence_memory',
    diagnostics_telemetry_suite: 'telemetry'
  });
  // On the page of all instruments: the view each shared door shows
  const [doorViews, setDoorViews] = useState<Record<string, string>>({});
  const [poweredModules, setPoweredModules] = useState<Record<string, boolean>>({});
  const [minimizedModules, setMinimizedModules] = useState<Record<string, boolean>>({});
  const [moduleOrder, setModuleOrder] = useState<string[]>([]);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Default to plain-language Intuitive lens; Empirical (full DSP equations/acronyms) is one click away.
  const [globalLens, setGlobalLensState] = useState<ScienceLens>(initialPrefs.globalLens);
  const [lensVersion, setLensVersion] = useState<number>(0);
  const [gridMode, setGridMode] = useState<'bento' | 'stack'>(initialPrefs.gridMode);
  const [railOpen, setRailOpen] = useState<boolean>(false);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [focusedModuleId, setFocusedModuleId] = useState<string | null>(null);
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [soundActive, setSoundActive] = useState<boolean>(() => alienAudioEngine.isActive());

  const moduleOrderRef = useRef(moduleOrder);
  moduleOrderRef.current = moduleOrder;
  const minimizedModulesRef = useRef(minimizedModules);
  minimizedModulesRef.current = minimizedModules;
  const suiteActiveTabsRef = useRef(suiteActiveTabs);
  suiteActiveTabsRef.current = suiteActiveTabs;
  const focusedModuleIdRef = useRef(focusedModuleId);
  focusedModuleIdRef.current = focusedModuleId;
  const lastPacerPhaseRef = useRef<BreathPhase>('Inhale');

  // Active visual tabs requiring heavy 2D/3D worker arrays across postMessage (P1-5)
  const activeVisualTabs = useMemo(() => {
    const tabs: string[] = [];
    if (activeLayoutId === 'alien_temple') {
      tabs.push('lorenz');
    }
    for (const id of moduleOrder) {
      if (minimizedModules[id]) continue;
      if (id === 'alien_temple') continue;
      if (isConsolidatedSuiteId(id)) {
        if (id === 'holistic_dashboard') {
          tabs.push('holistic_dashboard');
        } else {
          const activeTab = suiteActiveTabs[id as TabbedSuiteId];
          if (activeTab) tabs.push(activeTab);
        }
      } else {
        tabs.push(id);
      }
    }
    if (focusedModuleId) {
      if (focusedModuleId === 'holistic_dashboard') {
        tabs.push('holistic_dashboard');
      } else if (isConsolidatedSuiteId(focusedModuleId)) {
        const activeTab = suiteActiveTabs[focusedModuleId as TabbedSuiteId];
        if (activeTab) tabs.push(activeTab);
      } else {
        tabs.push(focusedModuleId);
      }
    }
    return tabs;
  }, [activeLayoutId, moduleOrder, minimizedModules, suiteActiveTabs, focusedModuleId]);

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);
  useEffect(() => alienAudioEngine.subscribeConfig((_cfg, active) => setSoundActive(active)), []);
  useEffect(() => wakeLockManager.subscribe(setWakeLockActive), []);
  useEffect(() => subscribeCalmJournal(setCalmJournal), []);
  useEffect(() => palmHaptics.subscribe(setPalmHapticsEnabled), []);

  // Persist user workspace preferences across reloads
  useEffect(() => {
    saveWorkspacePrefs({
      welcomed,
      door: experienceDoor,
      activeLayoutId,
      globalLens,
      breathConfig,
      activeProtocol,
      simPreset,
      userAge,
      tuningSystem,
      gridMode,
      showDeepMetrics
    });
  }, [
    welcomed,
    experienceDoor,
    activeLayoutId,
    globalLens,
    breathConfig,
    activeProtocol,
    simPreset,
    userAge,
    tuningSystem,
    gridMode,
    showDeepMetrics
  ]);

  // Keep screen awake during active sessions (breath pacer, live strap, recording, or pulse tap)
  useEffect(() => {
    // A phone that falls asleep while the strap is being looked for would never find it
    const isLookingForStrap = btState === 'reconnecting';
    wakeLockManager.setActive(isPacerRunning || isConnected || isLookingForStrap || isRecordingSession || isPulseTapMode);
    liveSessionGate.set('app', isPacerRunning || isConnected || isRecordingSession || isPulseTapMode); // holds reloads and updates
  }, [isPacerRunning, isConnected, isRecordingSession, isPulseTapMode, btState]);

  // A camera reading, a replay, or a strap that is still (re)connecting also counts as a live session
  useEffect(() => {
    liveSessionGate.set('sources', isOpticalGateActive || isReplaying || (btState !== 'idle' && btState !== 'failed'));
  }, [isOpticalGateActive, isReplaying, btState]);

  // Real sensors only: keep live NOAA values at hand for the stamp on each finished session
  const wantsSkyStamp = isConnected || isOpticalGateActive || isPulseTapMode;
  useEffect(() => (wantsSkyStamp ? keepSpaceWeatherFresh() : undefined), [wantsSkyStamp]);

  const finishCurrentSession = useCallback(() => {
    const snap = beforeSnapshotRef.current;
    const startedAt = sessionStartMsRef.current;
    const elapsedSec = startedAt ? Math.max(1, Math.round((Date.now() - startedAt) / 1000)) : sessionElapsedSec || 1;
    const curBpm = pulseTapBpm !== null && isPulseTapMode ? pulseTapBpm : hrmBpmRef.current;
    const cyc = breathConfigRef.current.inhale + breathConfigRef.current.holdIn + breathConfigRef.current.exhale + breathConfigRef.current.holdOut;
    const fallbackRate = cyc > 1 ? Number((60 / cyc).toFixed(1)) : 6.0;
    const curBal = getRestingBalance(curBpm, snap?.cadenceBpm || fallbackRate);
    const curRmssd = Math.round(vagalMetricsRef.current.rmssd || 0);
    const source: CalmPracticeEntry['source'] = isConnectedRef.current && !isSimulatingRef.current && !isReplayingRef.current
      ? getPhoneHeartKind() ?? 'hardware'
      : isPulseTapMode
        ? 'pulse_tap'
        : 'demo';

    const endedAt = Date.now();
    const replay = sessionBeats.replay(startedAt ?? endedAt - elapsedSec * 1000, endedAt) ?? undefined;
    const result: Parameters<typeof makeCalmEntry>[0] = {
      durationSec: elapsedSec,
      protocolId: snap?.protocolId || activeProtocol,
      protocolLabel: snap?.protocolLabel || 'Guided Breath',
      cadenceBpm: snap?.cadenceBpm || fallbackRate,
      source,
      beforeBpm: replay?.before.bpm ?? (snap?.bpm || curBpm),
      afterBpm: replay?.after.bpm ?? curBpm,
      beforeBalance: snap?.balance ?? 0,
      afterBalance: curBal,
      restBalance: true,
      beforeHrvMs: snap?.rmssd || curRmssd,
      afterHrvMs: curRmssd,
      context: source === 'demo' ? undefined : captureCosmicContext(), // sky and Earth stamp, real sessions only
      ...trainingEngine.finish(source), // training zone times, real sessions only
      replay
    };
    // A demo gets the same ending, and is never saved
    const entry = source === 'demo' ? makeCalmEntry(result) : appendCalmEntry(result).entry;
    trainingEngine.commit(entry);
    const summary = trainingEngine.summaryFor(entry.id);
    const realSummary = summary && !summary.isDemo ? summary : undefined;
    const measured = isMeasuredSource(source) && Boolean(realSummary);
    if (typeof snap?.programStep === 'number') {
      const step = programStep(snap.programStep);
      if (step) {
        if (isSimulatingRef.current || isReplayingRef.current) {
          showSessionNoticeRef.current('This ran on the demo heart, so it does not count toward the program.');
        } else if (countsForProgram({ durationSec: elapsedSec, stepSec: step.durationSec })) {
          const countedSec = realSummary
            ? realSummary.zoneSec.low + realSummary.zoneSec.mid + realSummary.zoneSec.high
            : null;
          trainingProgram.complete({
            entryId: entry.id,
            dateKey: entry.dateKey,
            step: step.index,
            durationSec: elapsedSec,
            measured,
            highSec: measured && realSummary ? realSummary.zoneSec.high : null,
            countedSec: measured ? countedSec : null,
            score: measured && realSummary ? realSummary.averageScore : null
          });
        } else {
          showSessionNoticeRef.current('Ended early. A program session counts once it runs to its end.');
        }
      }
    }
    sessionVoice.finish({
      durationSec: elapsedSec,
      highSec: measured && realSummary ? realSummary.zoneSec.high : null
    });
    if (source === 'hardware' || source === 'camera') instrumentJourney.noteSession(entry.id);
    setCompletedEntry(entry);
    const isOnHome = footerTabRef.current === 'home' && (focusedModuleIdRef.current ?? 'holistic_dashboard') === 'holistic_dashboard';
    if (replay && !isOnHome) {
      sessionEnding.open({ kind: 'breath', id: entry.id, label: entry.protocolLabel, durationSec: elapsedSec, replay, source });
      setCompletedBannerId(null);
    } else {
      setCompletedBannerId(nextCompletedBannerIdOnFinish(entry.id, footerTabRef.current));
    }
    beforeSnapshotRef.current = null;
    sessionStartMsRef.current = null;
    setSessionElapsedSec(0);
    protocolEndsAtRef.current = null;
    setProtocolRemainingSec(null);
    setIsPacerRunning(false);
    if (typeof (alienAudioEngine as { setSessionFade?: (v: number) => void }).setSessionFade === 'function') {
      (alienAudioEngine as { setSessionFade: (v: number) => void }).setSessionFade(1);
    }
    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
  }, [activeProtocol, isPulseTapMode, pulseTapBpm, sessionElapsedSec]);
  const finishCurrentSessionRef = useRef(finishCurrentSession);
  finishCurrentSessionRef.current = finishCurrentSession;

  /** The person's own Stop. After a minute of breathing it is a finished session, not a cancelled one. */
  const stopOrFinishSession = useCallback(() => {
    const startedAt = sessionStartMsRef.current;
    if (startedAt !== null && Date.now() - startedAt >= MIN_REPLAY_SEC * 1000 && !isReplayingRef.current) finishCurrentSessionRef.current();
    else setIsPacerRunning(false);
  }, []);

  // Trigger optional palm haptics on discrete breath phase transitions
  const lastHapticPhaseRef = useRef<BreathPhase | null>(null);
  useEffect(() => {
    if (!isPacerRunning) {
      lastHapticPhaseRef.current = null;
      return;
    }
    if (lastHapticPhaseRef.current !== pacerState.phase) {
      lastHapticPhaseRef.current = pacerState.phase;
      palmHaptics.onBreathPhase(pacerState.phase);
    }
  }, [isPacerRunning, pacerState.phase]);

  // Track active session elapsed seconds, countdown, and optional final-60s sleep fade
  useEffect(() => {
    if (!isPacerRunning) {
      sessionStartMsRef.current = null;
      beforeSnapshotRef.current = null;
      setSessionElapsedSec(prev => (prev === 0 ? prev : 0));
      if (protocolRemainingSec !== null) {
        protocolEndsAtRef.current = null;
        setProtocolRemainingSec(null);
      }
      return;
    }
    if (sessionStartMsRef.current === null) {
      sessionStartMsRef.current = Date.now();
    }
    const id = window.setInterval(() => {
      if (sessionStartMsRef.current !== null) {
        setSessionElapsedSec(Math.floor((Date.now() - sessionStartMsRef.current) / 1000));
      }
      const endsAt = protocolEndsAtRef.current;
      if (endsAt === null) return;
      const remSec = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setProtocolRemainingSec(remSec);
      const isProgram = beforeSnapshotRef.current?.protocolId === 'program';
      const spec = isProgram ? undefined : QUICK_BREATH_PROTOCOLS.find(p => p.id === activeProtocol);
      if (spec && spec.fadeOutLastSec > 0 && remSec <= spec.fadeOutLastSec && typeof (alienAudioEngine as { setSessionFade?: (v: number) => void }).setSessionFade === 'function') {
        (alienAudioEngine as { setSessionFade: (v: number) => void }).setSessionFade(
          Math.max(0, Math.min(1, remSec / spec.fadeOutLastSec))
        );
      }
      if (remSec <= 0) {
        finishCurrentSession();
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [isPacerRunning, activeProtocol, finishCurrentSession, protocolRemainingSec]);

  const handleChangeGlobalLens = useCallback((lens: ScienceLens) => {
    const nextLens: ScienceLens = lens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
    setGlobalLensState(nextLens);
    if (nextLens === 'CLASSICAL') {
      setShowDeepMetrics(true);
    }
    setLensVersion(v => v + 1);
  }, []);

  const handleSelectDoor = useCallback((door: ExperienceDoor) => {
    const resolved = resolveDoorTransition(door, activeLayoutId);
    setExperienceDoor(resolved.door);
    setActiveLayoutId(resolved.activeLayoutId);
    setGlobalLensState(resolved.globalLens);
    setShowDeepMetrics(resolved.showDeepMetrics);
    setFocusedModuleId(null);
    setLensVersion(v => v + 1);
  }, [activeLayoutId]);

  const handleSelectFooterTab = useCallback((tab: FooterTabId) => {
    setFocusedModuleId(null);
    if (tab === 'alien') {
      setFooterTab(prev => {
        if (prev !== 'alien') lastNonAlienTabRef.current = prev;
        return 'alien';
      });
      setActiveLayoutId('alien_temple');
      setExperienceDoor('immerse');
    } else if (tab === 'home') {
      lastNonAlienTabRef.current = 'home';
      setFooterTab('home');
      setSelectedLabSuiteId(null);
      setActiveLayoutId('holistic_biofeedback');
      setExperienceDoor(globalLens === 'INTUITIVE' ? 'calm' : 'science');
    } else if (tab === 'lab') {
      // Tapping Lab while already in Lab returns to the suites, like any tab bar.
      if (footerTabRef.current === 'lab') setSelectedLabSuiteId(null);
      lastNonAlienTabRef.current = 'lab';
      setFooterTab('lab');
      setActiveLayoutId(prev =>
        prev === 'alien_temple' || prev === 'holistic_biofeedback'
          ? labSubView === 'all44'
            ? 'grand_unification'
            : 'consolidated_observatory'
          : prev
      );
      setExperienceDoor('science');
    } else {
      lastNonAlienTabRef.current = tab;
      setFooterTab(tab);
      setActiveLayoutId(prev => (prev === 'alien_temple' ? 'holistic_biofeedback' : prev));
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [globalLens, labSubView]);

  const handleSelectProtocol = useCallback((protocolId: QuickBreathProtocolId) => {
    const spec = QUICK_BREATH_PROTOCOLS.find(p => p.id === protocolId);
    if (!spec) return;
    setActiveProtocol(spec.id);
    const openSnap = breathSessionBridge.getSnapshot();
    if (openSnap && openSnap.mode !== 'STANDARD') openSnap.onSetRateBpm?.(spec.rateBpm, false);
    setBreathConfig({ ...spec.config });
    const cycleSec = spec.config.inhale + spec.config.holdIn + spec.config.exhale + spec.config.holdOut;
    const rateBpm = cycleSec > 0 ? Number((60 / cycleSec).toFixed(1)) : spec.rateBpm;
    if (cycleSec > 0) setResonantFreq(rateBpm);
    const chosenDur = sessionDurationSec > 0 ? sessionDurationSec : spec.durationSec;
    cycleStartRef.current = Date.now();
    sessionStartMsRef.current = Date.now();
    setSessionElapsedSec(0);
    beforeSnapshotRef.current = {
      bpm: hrmBpmRef.current,
      balance: getRestingBalance(hrmBpmRef.current, rateBpm),
      rmssd: Math.round(vagalMetricsRef.current.rmssd || 0),
      protocolId: spec.id,
      protocolLabel: spec.shortLabel,
      cadenceBpm: rateBpm
    };
    if (sessionDurationSec === 0) {
      protocolEndsAtRef.current = null;
      setProtocolRemainingSec(null);
    } else {
      protocolEndsAtRef.current = Date.now() + chosenDur * 1000;
      setProtocolRemainingSec(chosenDur);
    }
    if (typeof (alienAudioEngine as { setSessionFade?: (v: number) => void }).setSessionFade === 'function') {
      (alienAudioEngine as { setSessionFade: (v: number) => void }).setSessionFade(1);
    }
    if (audioEnabledRef.current) {
      breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
      wasStdPacerAudioRef.current = true;
    }
    if (isPacerRunningRef.current) {
      // Switching over from a running session, perhaps a program one
      sessionVoice.begin({ title: null, voice: 'some', tips: DEFAULT_TIPS, opening: DEFAULT_OPENING });
    }
    setIsPacerRunning(true);
  }, [sessionDurationSec]);

  const handleEnterSpotlightChamber = useCallback((chamberId: AlienChamberId, lookIndex: number) => {
    try {
      const key = 'heartapp_alien_temple_state_v2';
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : {};
      const next = {
        ...parsed,
        chamber: chamberId,
        looks: {
          ...(parsed?.looks || {}),
          [chamberId]: lookIndex
        }
      };
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
    setActiveAlienChamber(chamberId);
    setExperienceDoor('immerse');
    setFooterTab(prev => {
      if (prev !== 'alien') lastNonAlienTabRef.current = prev;
      return 'alien';
    });
    setActiveLayoutId('alien_temple');
    setFocusedModuleId(null);
  }, []);

  // The off-Home completion strip goes away when a new guided session starts, or once Home has shown the summary
  useEffect(() => {
    if (isPacerRunning || footerTab === 'home') setCompletedBannerId(null);
  }, [isPacerRunning, footerTab]);

  useEffect(() => {
    let prevRunning = Boolean(breathSessionBridge.getSnapshot()?.isRunning);
    return breathSessionBridge.subscribe(snap => {
      const running = Boolean(snap?.isRunning);
      if (running && !prevRunning) {
        setCompletedBannerId(null);
      }
      prevRunning = running;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (summaryScrollRafRef.current !== null) {
        window.cancelAnimationFrame(summaryScrollRafRef.current);
      }
    };
  }, []);

  const handleUpdateEntryMeta = useCallback((id: string, patch: { feeling?: HowIFeelTag; contextTag?: PracticeContextTag }) => {
    updateCalmEntryMeta(id, patch);
    setCompletedEntry(prev => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  }, []);

  const handleUndoEntry = useCallback((id: string) => {
    undoCalmEntry(id);
    trainingProgram.removeEntry(id);
    setCompletedEntry(prev => (prev && prev.id === id ? null : prev));
    setCompletedBannerId(prev => (prev === id ? null : prev));
  }, []);

  const handleDismissCompletedBanner = useCallback(() => {
    setCompletedBannerId(null);
  }, []);

  const handleSeeCompletedSummary = useCallback(() => {
    setCompletedBannerId(null);
    handleSelectFooterTab('home');
    if (typeof window === 'undefined') return;
    if (summaryScrollRafRef.current !== null) {
      window.cancelAnimationFrame(summaryScrollRafRef.current);
    }
    summaryScrollRafRef.current = window.requestAnimationFrame(() => {
      summaryScrollRafRef.current = null;
      const headerEl = document.querySelector<HTMLElement>('[data-shell-header="true"]');
      scrollElementBelowHeader('session-complete-card', headerEl, isMotionCalm());
    });
  }, [handleSelectFooterTab]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(open => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --- THE BIO ENGINE HOOK ---
  const {
      metrics: diagnosticsMetrics,
      chakras,
      spectrum,
      cepstrumMetrics,
      mayerMetrics,
      recursionMetrics,
      vagalMetrics,
      vagalVisuals,
      readinessMetrics,
      spectralMetrics,
      alphaMetrics,
      baevskyMetrics,
      carrierWaveMetrics,
      zeroPointMetrics,
      lorenzMetrics,
      harmonicMetrics,
      hemoMetrics,
      syntropyMetrics,
      hvmbMetrics,
      heartDnaMetrics,
      bentovMetrics,
      signalHistory,
      waveform,
      oracleMetrics,
      hysteresisHistory,
      
      rrBufferRef,
      rawEcgBufferRef,
      ecgBufferRef,
      accBufferRef,
      
      resetEngine,
      processOpticalSample,
      setOpticalState,
      processAccBatch,
      processEcgBatch,
      notifyBeat,
      lastPmdRPeakMsRef,
      latestRPeak,
      calibrateBP,
      cimvaBaseline,
      captureCimvaBaseline,
      clearCimvaBaseline
  } = useBioEngine({
      hrmData,
      userAge,
      tuningSystem,
      isSimulating,
      simPreset,
      pmdStats,
      isConnected,
      isReplaying,
      voiceMetrics,
      poweredModules,
      activeVisualTabs
  });

  // Feed live physiological telemetry into the universal 44-module Audio Mode engine
  useEffect(() => {
      moduleAudioEngine.updateTelemetry({
          bpm: hrmData.bpm,
          coherenceScore: spectralMetrics.coherenceScore,
          rmssd: vagalMetrics.rmssd,
          syntropyIndex: syntropyMetrics.syntropyIndex
      });
  }, [hrmData.bpm, spectralMetrics.coherenceScore, vagalMetrics.rmssd, syntropyMetrics.syntropyIndex]);

  const diagnosticsMetricsRef = useRef(diagnosticsMetrics);
  diagnosticsMetricsRef.current = diagnosticsMetrics;
  const spectralMetricsRef = useRef(spectralMetrics);
  spectralMetricsRef.current = spectralMetrics;
  const vagalMetricsRef = useRef(vagalMetrics);
  vagalMetricsRef.current = vagalMetrics;
  const mayerMetricsRef = useRef(mayerMetrics);
  mayerMetricsRef.current = mayerMetrics;
  const syntropyMetricsRef = useRef(syntropyMetrics);
  syntropyMetricsRef.current = syntropyMetrics;
  const waveformLenRef = useRef(waveform.length);
  waveformLenRef.current = waveform.length;
  /** The resting balance, also at the end of a guided session, so before and after are the same measure. */
  const getRestingBalance = (curBpm: number, cadenceBpm: number): number => {
      const diag = diagnosticsMetricsRef.current;
      const epochRej = Boolean(diag.sanitizerReport?.epochRejected);
      const artRate = diag.sanitizerReport ? Math.max(0, 1 - diag.sanitizerReport.validEpochPct / 100) : 0;
      const summary = synthesizeHolisticState({
          bpm: curBpm,
          diagnostics: diag,
          vagal: vagalMetricsRef.current,
          spectral: spectralMetricsRef.current,
          mayer: mayerMetricsRef.current,
          syntropy: syntropyMetricsRef.current,
          targetBreathBpm: cadenceBpm,
          epochRejected: epochRej,
          artifactRate: artRate,
          hasLiveSignal: curBpm > 0 && waveformLenRef.current > 0
      });
      return Math.round(summary.holisticScore || 0);
  };
  // Live beats for the daily reading. Demo and replay publish no source.
  const liveHeartSource = isConnected && !isSimulating && !isReplaying && hrmData.rrFlagPresent ? getPhoneHeartKind() ?? 'hardware' : null;
  useEffect(() => publishLiveHeart({ source: liveHeartSource, bpm: hrmData.bpm, rrIntervals: hrmData.rrIntervals, rrAt: hrmData.timestamp, isPaced: isPacerRunning, getBalance: () => getRestingBalance(hrmBpmRef.current, 6) }), [liveHeartSource, hrmData, isPacerRunning]);
  // Training levels: how the heart follows the guide, once a second while a guided breath runs. Replay counts as demo.
  const trainingSource = isPulseTapMode ? null : isSimulating || isReplaying ? 'demo' : isConnected ? getPhoneHeartKind() ?? 'hardware' : null;
  useTrainingFeed(() => ({ running: isPacerRunning, startedAtMs: sessionStartMsRef.current, source: trainingSource, lastBeatAtMs: hrmData.timestamp, diagnostics: diagnosticsMetrics, getBeats: () => (isReplaying && replaySpeed !== 1 ? null : timedBeats(hrmData.rrIntervals, hrmData.timestamp, hrmData.silences)) }));

  // Spoken guide lifecycle: begin at the start of every standard session, then feed at 10 Hz
  const beginSessionVoice = useCallback(() => {
    const stepIndex = beforeSnapshotRef.current?.programStep;
    const step = typeof stepIndex === 'number' ? programStep(stepIndex) : null;
    if (step) {
      sessionVoice.begin({
        title: `Week ${step.week}, session ${step.session}: ${step.title}`,
        voice: step.voice,
        tips: step.tips,
        opening: `Week ${numberToWords(step.week)}, session ${numberToWords(step.session)}. ${step.title}.`
      });
    } else {
      sessionVoice.begin({
        title: null,
        voice: 'some',
        tips: DEFAULT_TIPS,
        opening: DEFAULT_OPENING
      });
    }
  }, []);
  useEffect(() => {
    if (isPacerRunning) beginSessionVoice();
  }, [isPacerRunning, beginSessionVoice]);

  useSessionVoiceFeed(
    () => ({
      cycleStartMs: cycleStartRef.current,
      sessionStartMs: sessionStartMsRef.current,
      protocolEndsAtMs: protocolEndsAtRef.current,
      breathConfig: breathConfigRef.current,
      measured: trainingSource !== null && isMeasuredSource(trainingSource)
    }),
    isPacerRunning
  );
  const sessionVoiceState = useSessionVoice();
  // Beats for the replay at the end of a session. A replayed recording is not this session's heart.
  const replayBeatOrigin = trainingSource === null || isReplaying || !hrmData.rrFlagPresent ? null : trainingSource;
  useEffect(
    () => sessionBeats.note(hrmData.rrIntervals, hrmData.timestamp, hrmData.silences, replayBeatOrigin),
    [hrmData, replayBeatOrigin]
  );
  // On Home the summary card is the ending, so it comes into view by itself
  useEffect(() => {
    if (!completedEntry || footerTabRef.current !== 'home') return;
    const frame = window.requestAnimationFrame(() =>
      scrollElementBelowHeader('session-complete-card', document.querySelector<HTMLElement>('[data-shell-header="true"]'), isMotionCalm())
    );
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedEntry?.id]);

  // Stale heart-rate dimming after strap dropout or prolonged beat silence (never during demo, replay, or cleared values)
  const [hrDropoutBeatAtMs, setHrDropoutBeatAtMs] = useState<number | null>(null);
  const [hrTimedOut, setHrTimedOut] = useState(false);
  useEffect(() => {
    setHrDropoutBeatAtMs(prev =>
      nextDropoutBeatMark(prev, {
        bpm: hrmData.bpm,
        lastBeatAtMs: hrmData.timestamp,
        isConnected,
        btState,
        isSimulating,
        isReplaying,
        isPulseTapMode
      })
    );
  }, [hrmData.bpm, hrmData.timestamp, isConnected, btState, isSimulating, isReplaying, isPulseTapMode]);
  useEffect(() => {
    setHrTimedOut(false);
    if (hrmData.bpm <= 0 || hrmData.timestamp <= 0 || isSimulating || isReplaying || isPulseTapMode) return;
    const remainingMs = Math.max(0, HEART_RATE_STALE_MS - (Date.now() - hrmData.timestamp)) + 50;
    const id = window.setTimeout(() => setHrTimedOut(true), remainingMs);
    return () => window.clearTimeout(id);
  }, [hrmData.bpm, hrmData.timestamp, isSimulating, isReplaying, isPulseTapMode]);
  const isHrStale = isHeartRateStale({
    bpm: hrmData.bpm,
    lastBeatAtMs: hrmData.timestamp,
    nowMs: hrTimedOut ? Date.now() : hrmData.timestamp,
    isConnected,
    btState,
    isSimulating,
    isReplaying,
    isPulseTapMode,
    dropoutBeatAtMs: hrDropoutBeatAtMs
  });
  const harmonicMetricsRef = useRef(harmonicMetrics);
  harmonicMetricsRef.current = harmonicMetrics;
  const carrierWaveMetricsRef = useRef(carrierWaveMetrics);
  carrierWaveMetricsRef.current = carrierWaveMetrics;
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const activeLayoutIdRef = useRef(activeLayoutId);
  activeLayoutIdRef.current = activeLayoutId;
  const spontaneousPhaseRef = useRef(0);

  // Sync breath noise color changes from BreathPacerDockPill / BreathStudio into Sound Studio when active
  const prevSyncedNoiseTypeRef = useRef(audioConfig.noiseType);
  useEffect(() => {
      const next = audioConfig.noiseType;
      if (next === prevSyncedNoiseTypeRef.current) return;
      prevSyncedNoiseTypeRef.current = next;
      if (!alienAudioEngine.isActive()) return;
      const valid: AlienNoiseModel[] = ['brown', 'pink', 'green', 'white', 'blue', 'violet', 'off'];
      if (next && (valid as string[]).includes(next)) {
          alienAudioEngine.updateConfig({ noiseModel: next as AlienNoiseModel });
      }
  }, [audioConfig.noiseType]);

  // Ref-only 20 Hz Sound Studio telemetry feed for all main workspace chambers (Alien Temple feeds directly)
  useEffect(() => {
      let lastTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const id = window.setInterval(() => {
          const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const dtSec = Math.min(0.2, Math.max(0.005, (nowMs - lastTickMs) / 1000));
          lastTickMs = nowMs;

          if (activeLayoutIdRef.current === 'alien_temple' || !alienAudioEngine.isActive()) return;

          const cfg = alienAudioEngine.getConfig();
          const diag = diagnosticsMetricsRef.current;
          const spec = spectralMetricsRef.current;
          const vagal = vagalMetricsRef.current;
          const harm = harmonicMetricsRef.current;
          const curBpm = hrmBpmRef.current;

          const dockSnap = breathSessionBridge.getSnapshot();
          let guidedRad: number | null = null;
          let guidedActive = false;
          if (dockSnap?.isRunning) {
              guidedActive = true;
              guidedRad = computePacerBreathPhaseRad(dockSnap.phaseLabel, dockSnap.progress, dockSnap.orbScale);
          } else if (isPacerRunningRef.current) {
              guidedActive = true;
              const p = pacerStateRef.current;
              guidedRad = computePacerBreathPhaseRad(p.phase, p.progress);
          }

          const cw = carrierWaveMetricsRef.current;
          const rawEdrBpm =
              cw?.edrBpm && cw.edrBpm > 3
                  ? cw.edrBpm
                  : diag.mechRespRate && diag.mechRespRate > 3
                    ? diag.mechRespRate
                    : diag.respRate || 0;
          const h10BreathValid = Number.isFinite(rawEdrBpm) && rawEdrBpm > 3 && rawEdrBpm < 36;

          let breathPhaseRad: number;
          let pacerActive = false;
          if (cfg.breathSource === 'match_h10' && h10BreathValid) {
              spontaneousPhaseRef.current =
                  (spontaneousPhaseRef.current + 2 * Math.PI * (rawEdrBpm / 60) * dtSec) % (2 * Math.PI);
              breathPhaseRad = spontaneousPhaseRef.current;
              pacerActive = true;
          } else if (guidedActive && guidedRad !== null) {
              // Slew-blend spontaneous phase toward guided pacer so losing H10 EDR never snaps turnarounds
              let phaseErr = (guidedRad - spontaneousPhaseRef.current) % (2 * Math.PI);
              if (phaseErr > Math.PI) phaseErr -= 2 * Math.PI;
              if (phaseErr < -Math.PI) phaseErr += 2 * Math.PI;
              const blendAlpha = Math.min(1, dtSec / 0.35);
              spontaneousPhaseRef.current =
                  (spontaneousPhaseRef.current + phaseErr * blendAlpha + 2 * Math.PI) % (2 * Math.PI);
              breathPhaseRad = Math.abs(phaseErr) < 0.04 ? guidedRad : spontaneousPhaseRef.current;
              pacerActive = true;
          } else {
              spontaneousPhaseRef.current =
                  (spontaneousPhaseRef.current + 2 * Math.PI * (5.5 / 60) * dtSec) % (2 * Math.PI);
              breathPhaseRad = spontaneousPhaseRef.current;
              pacerActive = false;
          }

          const breathVal = Math.max(0, Math.min(1, 0.5 - 0.5 * Math.cos(breathPhaseRad)));
          const vec = moduleAudioFocus.resolveCurrentVector(diag, curBpm);
          // An instrument's sound follows that instrument first; Home keeps the even blend
          const focusWeight = moduleAudioFocus.getFocusId() ? 0.8 : 0.5;
          const coh01 = Math.max(
              0,
              Math.min(1, (spec.coherenceScore / 100) * (1 - focusWeight) + vec.coherence * focusWeight),
          );
          const neuroCap = Number.isFinite(vagal.rmssd) ? Math.min(1, vagal.rmssd / 80) : 0.45;

          alienAudioEngine.update({
              chamber: 'horizon',
              bpm: curBpm,
              breathVal,
              breathPhaseRad,
              coherence: coh01,
              mayerLock: vec.mayerLock,
              alphaT: vec.alphaT,
              distEn: vec.distEn,
              pip: vec.pip,
              stillness: vec.stillness,
              consonance: harm.consonanceScore > 0 ? Math.min(1, harm.consonanceScore / 100) : vec.consonance,
              harmonicRatio: harm.currentInterval?.ratio && harm.currentInterval.ratio > 0 ? harm.currentInterval.ratio : 1.0 + vec.consonance * 0.5,
              dyadicPlv: getCircleSyncForVisuals().pairPlv,
              neuroCap,
              pacerActive,
              cardioRespPhaseLock: vec.cardioRespPhaseLock,
              vagalAirRatio: vec.vagalAirRatio,
              rrIntervalMs: vec.rrIntervalMs,
              vascularPttMs: vec.vascularPttMs,
              postureTiltBias: vec.postureTiltBias,
              geomagneticKpNorm: vec.geomagneticKpNorm,
              signalQualityGate: vec.signalQualityGate,
          });
      }, 50);
      return () => window.clearInterval(id);
  }, []);

  // The open instrument's journey follows its own number once a second
  useEffect(() => {
      instrumentJourney.setSignalReader(() => ({
          diagnostics: diagnosticsMetricsRef.current,
          noisy: Boolean(diagnosticsMetricsRef.current.sanitizerReport?.epochRejected)
      }));
      moduleAudioFocus.setGoalProgressSource(id => instrumentJourney.goalProgress(id));
      instrumentJourney.setReplayReader((from, to) => sessionBeats.replay(from, to));
      const stopEndings = instrumentJourney.onVisitEnd(ended => {
          if (!ended) sessionEnding.dropOffer();
          else if (!isPacerRunningRef.current) {
              const { sec, replay } = ended.visit;
              sessionEnding.offer({ kind: 'visit', id: ended.id, label: '', durationSec: sec, replay, source: 'hardware' });
          }
      });
      const id = window.setInterval(() => instrumentJourney.tick(), 1000);
      return () => {
          window.clearInterval(id);
          stopEndings();
      };
  }, []);

  const lastAudioRPeakSeqRef = useRef<number>(0);
  const lastAudioBeatWallMsRef = useRef<number>(0);
  const hrmBpmRef = useRef<number>(hrmData.bpm);
  hrmBpmRef.current = hrmData.bpm;

  // Trigger heartbeat audio directly from low-latency live PMD ECG R-peaks when available (at most once per seq)
  useEffect(() => {
      if (isSimulating || (!isConnected && !isReplaying) || !latestRPeak || latestRPeak.time <= 0) return;
      if (latestRPeak.seq === lastAudioRPeakSeqRef.current) return;
      const nowWall = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowWall - lastAudioBeatWallMsRef.current < 220) return;
      lastAudioBeatWallMsRef.current = nowWall;
      lastAudioRPeakSeqRef.current = latestRPeak.seq;
      const curBpm = hrmBpmRef.current;
      const rrs = rrBufferRef.current;
      const fallbackRr = curBpm > 24 ? 60000 / curBpm : 850;
      const recentRr = rrs.length > 0 ? rrs[rrs.length - 1] : fallbackRr;
      heartbeatAudioEngine.triggerLiveBeats([recentRr], curBpm);
      if (activeLayoutIdRef.current !== 'alien_temple' && alienAudioEngine.isActive()) {
          const coh01 = Math.max(0, Math.min(1, spectralMetricsRef.current.coherenceScore / 100));
          const still01 = Math.max(0, Math.min(1, 1 - (diagnosticsMetricsRef.current.somaticJerk || 0) * 0.5));
          alienAudioEngine.onHeartbeat('horizon', 1.0, coh01, still01);
      }
  }, [latestRPeak, isSimulating, isConnected, isReplaying, rrBufferRef]);

  // Rings and halos across the app beat when this heart does
  const lastHeardBeat =
      !isSimulating && diagnosticsMetrics.pmdEcgActive && latestRPeak
          ? latestRPeak.time
          : hrmData.heartRateOnly ? 0 : hrmData.timestamp;
  useEffect(() => {
      if (lastHeardBeat > 0) noteBeat();
  }, [lastHeardBeat]);

  const mode = useMemo(() => ({
      card: isDarkMode ? 'bg-[rgb(var(--ht-card-rgb)/0.92)]' : 'bg-[rgb(var(--ht-card-rgb)/0.98)]',
      text: isDarkMode ? 'text-slate-100' : 'text-slate-900',
      heading: isDarkMode ? 'text-slate-100' : 'text-slate-900',
      subtext: isDarkMode ? 'text-slate-400' : 'text-slate-600',
      muted: isDarkMode ? 'text-slate-500' : 'text-slate-500',
      iconBg: isDarkMode ? 'bg-white/5' : 'bg-slate-100',
      modalBg: isDarkMode ? 'bg-[rgb(var(--ht-bg-elevated-rgb))]' : 'bg-[rgb(var(--ht-card-rgb))]',
      modalBorder: isDarkMode ? 'border-slate-700/80' : 'border-slate-200',
      dockBar: isDarkMode ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.94)] border-t border-slate-800' : 'bg-[rgb(var(--ht-card-rgb)/0.96)] border-t border-slate-200',
      bg: isDarkMode ? 'bg-[rgb(var(--ht-bg-rgb))]' : 'bg-[rgb(var(--ht-bg-rgb))]'
  }), [isDarkMode]);

  const theme = useMemo(() => ({
      primary: `text-[${uiConfig.primaryColor}]`,
      bg: `bg-[${uiConfig.primaryColor}]`,
      border: `border-[${uiConfig.primaryColor}]`,
      glow: `shadow-[${uiConfig.primaryColor}]`,
      btn: '',
      hex: uiConfig.primaryColor
  }), [uiConfig.primaryColor]);

  const visualizerSpectrum = useMemo(
      () => spectrum.map(p => ({ ...p, pLog: Math.max(0.0001, p.p) })),
      [spectrum]
  );

  // Active Workspace Preset
  const activeLayout = useMemo(() => {
      return WORKSPACE_PRESETS.find(l => l.id === activeLayoutId) || WORKSPACE_PRESETS[0];
  }, [activeLayoutId]);

  const handleOpenSuite = useCallback((suiteId: ConsolidatedSuiteId, tabId?: string) => {
      setFocusedModuleId(null);
      if (suiteId === 'holistic_dashboard') {
          setSelectedLabSuiteId(null);
          setFooterTab('home');
          lastNonAlienTabRef.current = 'home';
          setActiveLayoutId('holistic_biofeedback');
          if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
          return;
      }
      if (tabId) {
          setSuiteActiveTabs(prev => ({ ...prev, [suiteId]: tabId }));
      }
      setPoweredModules(prev => ({ ...prev, [suiteId]: true }));
      setMinimizedModules(prev => ({ ...prev, [suiteId]: false }));
      setModuleOrder(prev => (prev.includes(suiteId) ? prev : [suiteId, ...prev]));
      setSelectedLabSuiteId(suiteId);
      setLabSubView(prev => (prev === 'all44' ? 'suites' : prev));
      setFooterTab('lab');
      lastNonAlienTabRef.current = 'lab';
      setActiveLayoutId(prev => (prev === 'alien_temple' || prev === 'holistic_biofeedback' ? 'consolidated_observatory' : prev));
      if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'auto' });
      }
  }, []);

  const handleJumpToModule = useCallback((id: string) => {
      setFocusedModuleId(null);
      if (isConsolidatedSuiteId(id)) {
          handleOpenSuite(id);
          return;
      }
      // Deep-link legacy module clicks directly to their consolidated suite tab unless in All-44 standalone mode
      if (activeLayoutId !== 'grand_unification') {
          const parentSuite = getParentSuiteId(id);
          if (parentSuite) {
              handleOpenSuite(parentSuite, id);
              return;
          }
      }
      setPoweredModules(prev => ({ ...prev, [id]: true }));
      setMinimizedModules(prev => ({ ...prev, [id]: false }));
      setModuleOrder(prev => (prev.includes(id) ? prev : [id, ...prev]));
      const door = doorOf(id);
      if (door) setDoorViews(prev => ({ ...prev, [door.id]: id }));
      window.requestAnimationFrame(() => {
          window.setTimeout(() => {
              const el =
                  document.getElementById(`module-${id}`) ||
                  document.getElementById(`module-slot-${id}`);
              el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 50);
      });
  }, [activeLayoutId, handleOpenSuite]);

  // ---- Shell routes: every screen has an address, so Back works and screens can be linked ----
  const applyShellRoute = useCallback((route: ShellRoute) => {
      if (route.tab === 'lab') {
          const suite = route.suiteId ? INSTRUMENT_MAP.find(sm => sm.id === route.suiteId) : undefined;
          if (suite) {
              const tabId = suite.instruments.some(inst => inst.id === route.instrumentId) ? route.instrumentId : undefined;
              handleOpenSuite(suite.id, tabId);
              return;
          }
          setFocusedModuleId(null);
          setSelectedLabSuiteId(null);
          setLabSubView(route.view === 'all' ? 'all44' : 'suites');
          setFooterTab('lab');
          lastNonAlienTabRef.current = 'lab';
          if (route.view === 'all') {
              setActiveLayoutId('grand_unification');
          } else {
              setActiveLayoutId('consolidated_observatory');
          }
          setExperienceDoor('science');
          return;
      }
      handleSelectFooterTab(route.tab);
      if (route.tab === 'journey') setJourneySection(route.section);
      if (route.tab === 'you') setYouSection(route.section);
  }, [handleOpenSuite, handleSelectFooterTab]);
  const applyShellRouteRef = useRef(applyShellRoute);
  applyShellRouteRef.current = applyShellRoute;

  const currentShellRoute: ShellRoute =
      footerTab === 'home'
          ? { tab: 'home' }
          : footerTab === 'alien'
            ? { tab: 'alien' }
            : footerTab === 'lab'
              ? selectedLabSuiteId && selectedLabSuiteId !== 'holistic_dashboard'
                  ? { tab: 'lab', view: 'suites', suiteId: selectedLabSuiteId, instrumentId: suiteActiveTabs[selectedLabSuiteId] }
                  : { tab: 'lab', view: labSubView === 'all44' ? 'all' : 'suites' }
              : footerTab === 'journey'
                ? { tab: 'journey', section: journeySection }
                : { tab: 'you', section: youSection };
  const currentShellHash = formatShellRoute(currentShellRoute);
  const currentShellPageKey = shellRoutePageKey(currentShellRoute);
  const currentShellHashRef = useRef(currentShellHash);
  currentShellHashRef.current = currentShellHash;
  const lastShellPageKeyRef = useRef<string | null>(null);

  const handleNavigateRoute = useCallback((hash: string) => {
      const route = parseShellRoute(hash);
      if (route) applyShellRouteRef.current(route);
  }, []);

  // Address bar -> screen: once on load, then on Back, Forward and pasted links.
  useEffect(() => {
      if (typeof window === 'undefined') return;
      const syncFromAddress = () => {
          const route = parseShellRoute(window.location.hash);
          // An instrument that moved suites: rewrite its old address so Back does not stop on it
          if (route?.tab === 'lab' && route.instrumentId) {
              const homeId = getParentSuiteId(route.instrumentId);
              if (homeId && homeId !== route.suiteId) {
                  route.suiteId = homeId;
                  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + formatShellRoute(route));
                  lastShellPageKeyRef.current = shellRoutePageKey(route);
              }
          }
          if (route && formatShellRoute(route) !== currentShellHashRef.current) {
              applyShellRouteRef.current(route);
          }
      };
      syncFromAddress();
      setRouteHydrated(true);
      window.addEventListener('popstate', syncFromAddress);
      window.addEventListener('hashchange', syncFromAddress);
      return () => {
          window.removeEventListener('popstate', syncFromAddress);
          window.removeEventListener('hashchange', syncFromAddress);
      };
  }, []);

  // Screen -> address bar: a new page adds a Back step, a change inside a page replaces it.
  useEffect(() => {
      if (!routeHydrated || typeof window === 'undefined') return;
      const here = window.location.hash;
      // A hash that is not a shell route (an invite link, for example) belongs to its owner.
      if (here && !isShellHash(here)) return;
      if (here !== currentShellHash) {
          const url = window.location.pathname + window.location.search + currentShellHash;
          if (lastShellPageKeyRef.current !== null && lastShellPageKeyRef.current !== currentShellPageKey) {
              window.history.pushState(window.history.state, '', url);
          } else {
              window.history.replaceState(window.history.state, '', url);
          }
      }
      lastShellPageKeyRef.current = currentShellPageKey;
  }, [routeHydrated, currentShellHash, currentShellPageKey]);

  const handleOpenBreathPacer = useCallback(() => {
      handleJumpToModule('pacer');
  }, [handleJumpToModule]);

  const handleOpenPulse = useCallback(() => {
      handleJumpToModule('pulse');
  }, [handleJumpToModule]);

  const handleFocusModule = useCallback((id: string) => {
      setPoweredModules(prev => ({ ...prev, [id]: true }));
      setMinimizedModules(prev => ({ ...prev, [id]: false }));
      setFocusedModuleId(id);
  }, []);

  const toggleMinimize = useCallback((id: string) => {
      setMinimizedModules(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const togglePower = useCallback((id: string) => {
      setPoweredModules(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));
  }, []);

  const isModulePowered = useCallback((id: string) => {
      if (poweredModules[id] === true) return true;
      const parent = getParentSuiteId(id);
      if (parent && poweredModules[parent] === true) return true;
      return poweredModules[id] !== false;
  }, [poweredModules]);

  const openModuleInfo = useCallback((id: string) => {
      setShowStyleEditor(false);
      setActiveModal(id);
  }, []);

  const toggleStyleEditor = useCallback(() => {
      if (!showStyleEditor) {
          setActiveModal(null);
      }
      setShowStyleEditor(s => !s);
  }, [showStyleEditor]);

  // Global Escape key coordination (capture phase so top-most modal/console closes first without dismissing lower popovers)
  useEffect(() => {
      if (!activeModal && !showStyleEditor) return;
      const onKeyDown = (e: KeyboardEvent) => {
          if (e.key !== 'Escape' || searchOpen) return;
          if (activeModal) {
              e.preventDefault();
              e.stopPropagation();
              setActiveModal(null);
          } else if (!focusedModuleId && showStyleEditor) {
              e.preventDefault();
              e.stopPropagation();
              setShowStyleEditor(false);
          }
      };
      window.addEventListener('keydown', onKeyDown, true);
      return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeModal, showStyleEditor, searchOpen, focusedModuleId]);

  // --- DRAG AND DROP ---
  const handleDragStart = useCallback((e: React.DragEvent, index: number) => {
      setDraggedIndex(index);
      e.dataTransfer.effectAllowed = "move";
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, index: number) => {
      e.preventDefault();
      if (draggedIndex === null || draggedIndex === index) return;
      setDragOverIndex(index);
  }, [draggedIndex]);

  const handleDrop = useCallback((e: React.DragEvent, index: number) => {
      e.preventDefault();
      if (draggedIndex === null) return;
      const newOrder = [...moduleOrder];
      const [movedItem] = newOrder.splice(draggedIndex, 1);
      newOrder.splice(index, 0, movedItem);
      setModuleOrder(newOrder);
      setDraggedIndex(null);
      setDragOverIndex(null);
  }, [draggedIndex, moduleOrder]);

  // Keep active simulator preset synced smoothly without resetting buffers
  useEffect(() => {
      if (simulatorRef.current) {
          simulatorRef.current.setPreset(simPreset);
      }
  }, [simPreset]);

  // --- SIMULATOR (True 130 Hz sub-stepped ODE with sub-sample R-peak timestamps) ---
  const simStrapHrRef = useRef(new StrapHeartRate());
  useEffect(() => {
      if (!isSimulating) {
          simulatorRef.current = null;
          return;
      }

      const SIM_FS = 130;
      const DT_SEC = 1 / SIM_FS;
      const DT_MS = 1000 / SIM_FS;
      const DT_ACC_MS = 5.0; // 200 Hz ACC stream matching Polar H10 PMD rate
      if (!simulatorRef.current) {
          simulatorRef.current = new BioSimEngine(SIM_FS, simPreset);
          if (rrBufferRef.current.length === 0) {
              // The demo opens with two minutes behind it, so its scores are there from the first beat
              const rrIntervals = simulatorRef.current.warmUp(120);
              rrBufferRef.current = rrIntervals;
              simStrapHrRef.current = new StrapHeartRate();
              let bpm = 0;
              for (const rr of rrIntervals) bpm = simStrapHrRef.current.push(rr);
              setHrmData({
                  bpm,
                  rrIntervals,
                  timestamp: Date.now(),
                  rrFlagPresent: true
              });
          }
      }
      let prevPhase = -Math.PI;
      let lastBeatMs = 0;
      let simClockMs = Date.now();
      let simAccClockMs = simClockMs;
      let prevAcc = { x: 0, y: 0, z: 1 };
      let hasPrevAcc = false;
      let ecgPendingBatch: { v: number; t: number }[] = [];
      let accPendingBatch: { t: number; x: number; y: number; z: number }[] = [];

      const interval = setInterval(() => {
          const sim = simulatorRef.current;
          if (!sim) return;

          const wallNow = Date.now();
          // Catch up every 130 Hz sample since the last tick, so a slow screen never thins the signal.
          // After a longer pause the clocks jump instead (10 samples on tab wake).
          const behindMs = Math.max(0, wallNow - simClockMs);
          const paused = behindMs > 2000;
          const steps = paused ? 10 : Math.max(1, Math.round(behindMs / DT_MS));
          if (paused) {
              // Long browser background pause: shift clocks and lastBeatMs together so no fake RR spike occurs
              const targetClockMs = wallNow - steps * DT_MS;
              const jumpMs = targetClockMs - simClockMs;
              simClockMs += jumpMs;
              simAccClockMs += jumpMs;
              if (lastBeatMs > 0) lastBeatMs += jumpMs;
          }

          for (let s = 0; s < steps; s++) {
              const prevSampleT = simClockMs;
              simClockMs += DT_MS;
              const sampleT = simClockMs;
              sim.followGuide(guideLog.startedAtMs === null ? null : lungAngle(guideLog.phaseAt(sampleT), breathConfigRef.current));
              const packet = sim.nextSample(DT_SEC);
              if (import.meta.env.VITE_DIAL_IN === '1' && movementAt) {
                  const m = movementAt(sampleT);
                  packet.acc = { x: packet.acc.x + m.x, y: packet.acc.y + m.y, z: packet.acc.z + m.z };
              }

              rawEcgBufferRef.current.push(packet.voltage);
              ecgBufferRef.current.push({ i: sampleT, v: packet.voltage });
              ecgPendingBatch.push({ v: packet.voltage, t: sampleT });

              // Sub-sample ACC linearly at 200 Hz (5.0 ms) to match Polar H10 hardware rate
              if (!hasPrevAcc) {
                  prevAcc = { x: packet.acc.x, y: packet.acc.y, z: packet.acc.z };
                  hasPrevAcc = true;
              }
              while (simAccClockMs <= sampleT) {
                  const alpha = Math.max(0, Math.min(1, (simAccClockMs - prevSampleT) / DT_MS));
                  const accSample = {
                      t: simAccClockMs,
                      x: prevAcc.x + (packet.acc.x - prevAcc.x) * alpha,
                      y: prevAcc.y + (packet.acc.y - prevAcc.y) * alpha,
                      z: prevAcc.z + (packet.acc.z - prevAcc.z) * alpha
                  };
                  accBufferRef.current.push(accSample);
                  accPendingBatch.push(accSample);
                  simAccClockMs += DT_ACC_MS;
              }
              prevAcc = { x: packet.acc.x, y: packet.acc.y, z: packet.acc.z };

              // Never feed synthetic PPG when Optical Gate is active (camera stays honest).

              // Detect McSharry-Clifford R-peak crossing at theta = 0 with linear sub-sample interpolation
              const crossedRPeak = prevPhase <= 0 && prevPhase > -1.5 && packet.phase > 0;
              if (crossedRPeak) {
                  const dPhase = packet.phase - prevPhase;
                  const backFrac = dPhase > 1e-6 ? Math.max(0, Math.min(1, packet.phase / dPhase)) : 0;
                  const exactRPeakMs = sampleT - backFrac * DT_MS;

                  if (ecgPendingBatch.length > 0) {
                      sessionRecorderRef.current.recordEcgBatch(ecgPendingBatch);
                      processEcgBatch(ecgPendingBatch);
                      ecgPendingBatch = [];
                  }
                  if (accPendingBatch.length > 0) {
                      sessionRecorderRef.current.recordAccBatch(accPendingBatch);
                      processAccBatch(accPendingBatch);
                      accPendingBatch = [];
                  }

                  const rrMs =
                      lastBeatMs > 0
                          ? Math.max(300, Math.min(2000, exactRPeakMs - lastBeatMs))
                          : 60000 / packet.bpm;
                  lastBeatMs = exactRPeakMs;

                  const liveBpm = simStrapHrRef.current.push(rrMs);
                  sessionRecorderRef.current.recordHr({
                      timestampMs: exactRPeakMs,
                      bpm: liveBpm,
                      rrMs: [rrMs],
                      rrFlagPresent: true
                  });
                  notifyBeat(exactRPeakMs, packet.voltage, 'SIM_ECG');
                  heartbeatAudioEngine.triggerLiveBeats([rrMs], liveBpm);
                  if (activeLayoutIdRef.current !== 'alien_temple' && alienAudioEngine.isActive()) {
                      const coh01 = Math.max(0, Math.min(1, spectralMetricsRef.current.coherenceScore / 100));
                      const still01 = Math.max(0, Math.min(1, 1 - (diagnosticsMetricsRef.current.somaticJerk || 0) * 0.5));
                      alienAudioEngine.onHeartbeat('horizon', 1.0, coh01, still01);
                  }

                  setHrmData(prev => {
                      const nextRRs = [...prev.rrIntervals, rrMs].slice(-1500);
                      rrBufferRef.current = nextRRs;
                      return {
                          bpm: liveBpm,
                          rrIntervals: nextRRs,
                          timestamp: exactRPeakMs,
                          rrFlagPresent: true
                      };
                  });
              }
              prevPhase = packet.phase;
          }

          // Flush continuous ECG & ACC streams every 20 ms tick so SCG PEP & EcgProcessor stay ahead
          if (ecgPendingBatch.length > 0) {
              sessionRecorderRef.current.recordEcgBatch(ecgPendingBatch);
              processEcgBatch(ecgPendingBatch);
              ecgPendingBatch = [];
          }
          if (accPendingBatch.length > 0) {
              sessionRecorderRef.current.recordAccBatch(accPendingBatch);
              processAccBatch(accPendingBatch);
              accPendingBatch = [];
          }

          if (rawEcgBufferRef.current.length > 1400) {
              rawEcgBufferRef.current.splice(0, rawEcgBufferRef.current.length - 1300);
          }
          if (ecgBufferRef.current.length > 1400) {
              ecgBufferRef.current.splice(0, ecgBufferRef.current.length - 1300);
          }
          if (accBufferRef.current.length > 1400) {
              accBufferRef.current.splice(0, accBufferRef.current.length - 1200);
          }
      }, 20);

      return () => {
          clearInterval(interval);
          if (ecgPendingBatch.length > 0) processEcgBatch(ecgPendingBatch);
          if (accPendingBatch.length > 0) processAccBatch(accPendingBatch);
      };
  }, [isSimulating, processOpticalSample, processAccBatch, processEcgBatch, notifyBeat, rawEcgBufferRef, ecgBufferRef, accBufferRef, rrBufferRef]);

  // --- BLUETOOTH ---
  const hasNativeRrRef = useRef(false);
  const zeroRrWarmupCountRef = useRef(0);
  const lastBleRrArrivalMsRef = useRef(0);
  const bleSessionStartedRef = useRef(false);
  const pmdStatsRef = useRef(pmdStats);
  pmdStatsRef.current = pmdStats;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;

  /** One heart-rate update, from the strap or a recording: the pulse, its sound and the beat history. */
  const applyHeartRate = useCallback((update: {
      bpm: number;
      rrMs: number[];
      timestampMs: number;
      rrFlagPresent: boolean;
      heartRateOnly: boolean;
      startOver?: boolean;
  }) => {
      const { bpm, rrMs, timestampMs, rrFlagPresent, heartRateOnly, startOver } = update;
      // Some sensors send heart rate without the time between beats. The pulse keeps that pace, but no
      // interval is made up, so nothing is measured from it.
      const beats = rrMs.length > 0 ? rrMs : heartRateOnly && bpm > 0 ? [60000 / bpm] : [];
      if (beats.length > 0) {
          // Back-step per-beat timestamps when a single BLE notification bursts multiple RRs
          let cursorT = timestampMs;
          for (let r = 1; r < beats.length; r++) cursorT -= beats[r];
          for (let r = 0; r < beats.length; r++) {
              if (r > 0) cursorT += beats[r];
              notifyBeat(cursorT, 1.0, 'BLE_HRS');
          }
          const nowWall = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const pmdAudioFresh =
              (lastPmdRPeakMsRef.current > 0 &&
                  timestampMs - lastPmdRPeakMsRef.current < (pmdStatsRef.current?.ecgActive ? 3800 : 2000)) ||
              nowWall - lastAudioBeatWallMsRef.current < 220;
          if (!pmdAudioFresh) {
              lastAudioBeatWallMsRef.current = nowWall;
              heartbeatAudioEngine.triggerLiveBeats(beats, bpm);
              if (activeLayoutIdRef.current !== 'alien_temple' && alienAudioEngine.isActive()) {
                  const coh01 = Math.max(0, Math.min(1, spectralMetricsRef.current.coherenceScore / 100));
                  const still01 = Math.max(0, Math.min(1, 1 - (diagnosticsMetricsRef.current.somaticJerk || 0) * 0.5));
                  alienAudioEngine.onHeartbeat('horizon', 1.0, coh01, still01);
              }
          }
      }
      setHrmData(prev => {
          const rrIntervals = rrMs.length > 0 ? (startOver ? rrMs : [...prev.rrIntervals, ...rrMs]).slice(-1500) : prev.rrIntervals;
          rrBufferRef.current = rrIntervals;
          const silences =
              rrMs.length === 0 || startOver || prev.rrIntervals.length === 0
                  ? rrMs.length === 0 ? prev.silences : undefined
                  : noteSilence(prev.silences ?? [], timestampMs - prev.timestamp, rrMs);
          return {
              bpm,
              rrIntervals,
              silences,
              timestamp: beats.length > 0 ? Math.min(timestampMs, Date.now()) : prev.timestamp, // a 2x replay runs ahead
              rrFlagPresent,
              heartRateOnly
          };
      });
  }, [notifyBeat, rrBufferRef]);

  const handleHrUpdate = useCallback((event: any) => {
      const cleanData = sanitizeHeartRate(event.target.value, Date.now());
      if (!cleanData) return;
      const { bpm, rrIntervals: rrMs, timestamp: timestampMs } = cleanData;
      if (cleanData.rrFlagPresent) {
          hasNativeRrRef.current = true;
          zeroRrWarmupCountRef.current = 0;
      } else {
          zeroRrWarmupCountRef.current += 1;
      }
      const heartRateOnly = !hasNativeRrRef.current && zeroRrWarmupCountRef.current >= 8;
      const gapMs = rrMs.length > 0 && lastBleRrArrivalMsRef.current > 0 ? timestampMs - lastBleRrArrivalMsRef.current : 0;
      const startOver = gapMs > KEEP_BEATS_MS;
      if (gapMs > BEAT_GAP_MS) {
          // Wipe stale Worker/Main caches and ECG/ACC rings before pushing post-gap intervals
          linkHandlersRef.current.resetEngine({ keepReadings: !startOver });
      }
      if (rrMs.length > 0) lastBleRrArrivalMsRef.current = timestampMs;
      if (rrMs.length > 0 || heartRateOnly) {
          sessionRecorderRef.current.recordHr({ timestampMs, bpm, rrMs, rrFlagPresent: cleanData.rrFlagPresent });
      }
      applyHeartRate({
          bpm,
          rrMs,
          timestampMs,
          rrFlagPresent: hasNativeRrRef.current,
          heartRateOnly,
          startOver
      });
  }, [applyHeartRate]);

  // Raw samples reach the instruments' buffers and the engine the same way from a strap and from a replay
  const feedEcg = useCallback((samples: PolarEcgSample[]) => {
      appendEcg(samples, ecgBufferRef.current, rawEcgBufferRef.current);
      linkHandlersRef.current.processEcgBatch(samples);
  }, [ecgBufferRef, rawEcgBufferRef]);
  const feedAcc = useCallback((samples: PolarAccSample[]) => {
      appendAcc(samples, accBufferRef.current);
      linkHandlersRef.current.processAccBatch(samples);
  }, [accBufferRef]);

  // One HeartLink owns the strap for the life of the app. It runs a single
  // connection loop, serializes every GATT operation and attaches the
  // disconnect listener once, so retries can never overlap. Callbacks go
  // through a ref because their identities change when the bio engine
  // switches worker -> main-thread mode.
  const linkHandlersRef = useRef({ handleHrUpdate, processEcgBatch, processAccBatch, resetEngine });
  linkHandlersRef.current = { handleHrUpdate, processEcgBatch, processAccBatch, resetEngine };
  const heartLinkRef = useRef<HeartLink | null>(null);
  const connectingRef = useRef(false);
  const btConnectGenRef = useRef(0);
  const btChooserTimerRef = useRef<number | null>(null);

  const clearBtChooserTimer = useCallback(() => {
      if (btChooserTimerRef.current !== null) {
          window.clearTimeout(btChooserTimerRef.current);
          btChooserTimerRef.current = null;
      }
  }, []);

  const cancelBluetoothConnect = useCallback(() => {
      btConnectGenRef.current += 1;
      clearBtChooserTimer();
      connectingRef.current = false;
      setIsConnecting(false);
      setBtState('idle');
      setError(null);
  }, [clearBtChooserTimer]);

  const getHeartLink = useCallback((): HeartLink => {
      if (heartLinkRef.current) return heartLinkRef.current;
      heartLinkRef.current = new HeartLink({
          onHeartRate: event => linkHandlersRef.current.handleHrUpdate(event),
          // Polar H10 PMD: 130 Hz raw ECG (preserve hwT for SparkThud & retain 10 s for Slope-Range EDR)
          onEcgBatch: samples => {
              sessionRecorderRef.current.recordEcgBatch(samples);
              feedEcg(samples);
          },
          // Polar H10 PMD: 200 Hz 3-axis ACC (stream continuously to worker ahead of beat eval)
          onAccBatch: samples => {
              sessionRecorderRef.current.recordAccBatch(samples);
              feedAcc(samples);
          },
          onPmdStats: stats => {
              setPmdStats(stats);
              sessionRecorderRef.current.updatePmdStats(stats);
              if (stats?.ecgActive) setIsPolar(true);
          },
          onStatus: status => {
              const connected = status.state === 'connected';
              setBtState(status.state);
              setIsConnected(connected);
              if (connected) {
                  setBtNeedsNewTab(false);
                  if (!bleSessionStartedRef.current) {
                      // Clear synthetic simulator buffers once when entering a fresh hardware session,
                      // without wiping real HRV history on a silent auto-reconnect.
                      bleSessionStartedRef.current = true;
                      setIsSimulating(false);
                      linkHandlersRef.current.resetEngine();
                      setHrmData({ bpm: 0, rrIntervals: [], timestamp: 0 });
                  } else {
                      setIsSimulating(false);
                  }
                  if (/polar/i.test(status.deviceName) && !/polar\s+(h9|h7|oh1|verity)/i.test(status.deviceName)) {
                      setIsPolar(true);
                  }
              } else {
                  setIsPolar(false);
                  if (status.state === 'idle' || status.state === 'failed') {
                      bleSessionStartedRef.current = false;
                      hasNativeRrRef.current = false;
                      zeroRrWarmupCountRef.current = 0;
                      lastBleRrArrivalMsRef.current = 0;
                      telemetryHealth.reset();
                  }
              }
              setError(status.message);
          }
      }, { mustKeepLooking: () => isRecordingSessionRef.current });
      return heartLinkRef.current;
  }, [feedEcg, feedAcc]);

  const disconnectBluetooth = useCallback(() => {
      heartLinkRef.current?.disconnect();
      deviceRef.current = null;
      bleSessionStartedRef.current = false;
      hasNativeRrRef.current = false;
      zeroRrWarmupCountRef.current = 0;
      lastBleRrArrivalMsRef.current = 0;
      telemetryHealth.reset();
      setPmdStats(null);
      setIsConnected(false);
      setBtState('idle');
      setBtNeedsNewTab(false);
      setIsPolar(false);
      setError(null);
  }, []);

  const breathConfigRef = useRef(breathConfig);
  breathConfigRef.current = breathConfig;
  const simPresetRef = useRef(simPreset);
  simPresetRef.current = simPreset;
  const replaySpeedRef = useRef<1 | 2>(replaySpeed);
  replaySpeedRef.current = replaySpeed;

  const showSessionNotice = useCallback((msg: string, showMs = 5200) => {
      setSessionNotice(msg);
      if (sessionNoticeTimerRef.current !== null) {
          window.clearTimeout(sessionNoticeTimerRef.current);
      }
      sessionNoticeTimerRef.current = window.setTimeout(() => {
          setSessionNotice(null);
          sessionNoticeTimerRef.current = null;
      }, showMs);
  }, []);
  showSessionNoticeRef.current = showSessionNotice;

  const dismissSessionNotice = useCallback(() => {
      if (sessionNoticeTimerRef.current !== null) {
          window.clearTimeout(sessionNoticeTimerRef.current);
          sessionNoticeTimerRef.current = null;
      }
      setSessionNotice(null);
  }, []);

  const stopReplay = useCallback((keepLoaded = true, skipEngineReset = false) => {
      if (replayCtrlRef.current) {
          replayCtrlRef.current.pause();
          replayCtrlRef.current = null;
      }
      setIsReplaying(false);
      setIsReplayPaused(false);
      setReplayProgressMs(0);
      if (!keepLoaded) {
          setLoadedRecording(null);
          setReplayDurationMs(0);
      }
      setPmdStats(null);
      if (!skipEngineReset) {
          resetSharedHwTime();
          resetBentovCache();
          linkHandlersRef.current.resetEngine();
          setHrmData({ bpm: 0, rrIntervals: [], timestamp: Date.now() });
      }
  }, []);

  /** Ends the recording and saves its file. The copy on this device stays under Journey, Recordings. */
  const finishRecording = useCallback(async () => {
      const ending = recordingKeeper.stop();
      setIsRecordingSession(false);
      setRecordingElapsedSec(0);
      const done = await ending;
      if (!done) return;
      const { rec, parts } = done;
      if (rec.summary.hrPackets + rec.summary.ecgSamples + rec.summary.accSamples === 0) {
          await recordingVault.remove(rec.id);
          if (parts === 1) showSessionNotice('No signal arrived, so there was nothing to save.');
          return;
      }
      const filename = downloadRecording(rec, await recordingVault.pieces(rec.id));
      showSessionNotice(
          parts > 1
              ? `Saved. A long recording is kept in parts: all ${parts} are under Journey, Recordings.`
              : `Saved ${filename}, ${rec.summary.rrBeats} beats. A copy stays under Journey, Recordings.`
      );
  }, [showSessionNotice]);

  /** Leaves the replay and brings the demo heart back if it was running before. */
  const demoBeforeReplayRef = useRef(false);
  const exitReplay = useCallback(() => {
      stopReplay(true);
      if (demoBeforeReplayRef.current) setIsSimulating(true);
  }, [stopReplay]);

  const startReplay = useCallback((rec: HeartFlightRecordingV1) => {
      if (isRecordingSessionRef.current) void finishRecording();
      if (!isReplayingRef.current) demoBeforeReplayRef.current = isSimulatingRef.current;
      if (isConnectedRef.current) {
          disconnectBluetooth();
      }
      if (isSimulatingRef.current) {
          setIsSimulating(false);
      }

      replayCtrlRef.current?.pause();
      resetSharedHwTime();
      resetBentovCache();
      linkHandlersRef.current.resetEngine();
      setHrmData({ bpm: 0, rrIntervals: [], timestamp: Date.now() });

      const replayPmdStats: PolarPmdStats | null =
          rec.pmdStats ??
          (rec.summary.ecgSamples > 0 || rec.summary.accSamples > 0
              ? {
                    ecgActive: rec.summary.ecgSamples > 0,
                    accActive: rec.summary.accSamples > 0,
                    batteryLevel: null,
                    ecgSampleRate: rec.summary.ecgSamples > 0 ? 130 : 0,
                    accSampleRate: rec.summary.accSamples > 0 ? 200 : 0,
                    packetsPerSec: rec.summary.ecgSamples > 0 ? 25 : 1,
                    deviceName: rec.deviceName || 'Polar H10'
                }
              : null);
      setPmdStats(replayPmdStats);

      const ctrl = new FlightReplayController(rec, {
          onEcgBatch: feedEcg,
          onAccBatch: feedAcc,
          onHrEvent: ({ afterGap, gapMs, ...ev }) => {
              const startOver = gapMs > KEEP_BEATS_MS;
              if (afterGap) linkHandlersRef.current.resetEngine({ keepReadings: !startOver });
              // Recordings from heart-rate-only straps made before December 2026 hold made-up intervals
              applyHeartRate({
                  ...ev,
                  rrMs: ev.rrFlagPresent ? ev.rrMs : [],
                  heartRateOnly: !ev.rrFlagPresent,
                  startOver
              });
          },
          onPacerEvent: ev => {
              setResonantFreq(ev.rateBpm);
              setBreathConfig({ inhale: ev.inhale, holdIn: ev.holdIn, exhale: ev.exhale, holdOut: ev.holdOut });
              if (ev.running && !isPacerRunningRef.current) {
                  cycleStartRef.current = Date.now();
              }
              setIsPacerRunning(ev.running);
          },
          onResetAnchor: () => {
              resetSharedHwTime();
              resetBentovCache();
              linkHandlersRef.current.resetEngine();
              setHrmData({ bpm: 0, rrIntervals: [], timestamp: Date.now() });
          },
          onComplete: () => {
              setIsReplayPaused(true);
              showSessionNotice('The replay is over. Press play to start again, or drag the timeline.');
          }
      });

      ctrl.setSpeed(replaySpeedRef.current);
      ctrl.play(Date.now());
      replayCtrlRef.current = ctrl;
      setLoadedRecording(rec);
      setReplayDurationMs(rec.durationMs);
      setReplayProgressMs(0);
      setIsReplayPaused(false);
      setIsReplaying(true);
  }, [disconnectBluetooth, applyHeartRate, finishRecording, showSessionNotice, feedEcg, feedAcc]);

  const handleToggleRecordSession = useCallback(() => {
      if (isRecordingSessionRef.current) {
          void finishRecording();
          return;
      }

      if (isReplayingRef.current) {
          stopReplay(true);
      }

      const source: FlightRecordingSource = isConnectedRef.current
          ? (pmdStatsRef.current?.ecgActive || pmdStatsRef.current?.accActive ? 'POLAR_H10_PMD' : 'BLE_HRM')
          : isSimulatingRef.current
            ? 'SIMULATOR'
            : 'BLE_HRM';
      const deviceName = isConnectedRef.current
          ? (getPhoneHeartLabel() ?? pmdStatsRef.current?.deviceName ?? 'Polar H10')
          : isSimulatingRef.current
            ? `Simulator (${simPresetRef.current})`
            : 'Standby';
      const pmdStatsSnapshot: PolarPmdStats | null = isConnectedRef.current
          ? pmdStatsRef.current
          : isSimulatingRef.current
            ? {
                  ecgActive: true,
                  accActive: true,
                  batteryLevel: null,
                  ecgSampleRate: 130,
                  accSampleRate: 200,
                  packetsPerSec: 50,
                  deviceName
              }
            : null;

      recordingKeeper.start({ deviceName, source, pmdStats: pmdStatsSnapshot });
      const cfg = breathConfigRef.current;
      const curRate = 60 / Math.max(1, cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut);
      recordingKeeper.recordPacer({
          running: isPacerRunningRef.current,
          rateBpm: curRate,
          phase: pacerStateRef.current.phase,
          inhale: cfg.inhale,
          holdIn: cfg.holdIn,
          exhale: cfg.exhale,
          holdOut: cfg.holdOut
      });
      setIsRecordingSession(true);
      setRecordingElapsedSec(0);
      showSessionNotice(
          isConnectedRef.current || isSimulatingRef.current
              ? 'Recording. It is saved on this device as it runs.'
              : 'Ready to record. It begins with the first heartbeat, so choose a signal.'
      );
  }, [finishRecording, showSessionNotice, stopReplay]);

  const handleToggleReplay = useCallback(() => {
      if (!isReplayingRef.current) {
          if (loadedRecording) {
              startReplay(loadedRecording);
          }
          return;
      }
      const ctrl = replayCtrlRef.current;
      if (!ctrl) return;
      if (isReplayPaused) {
          ctrl.play(Date.now());
          setIsReplayPaused(false);
      } else {
          ctrl.pause();
          setIsReplayPaused(true);
      }
  }, [loadedRecording, isReplayPaused, startReplay]);

  const handleSeekReplay = useCallback((targetMs: number) => {
      replayCtrlRef.current?.seek(targetMs, Date.now());
      setReplayProgressMs(targetMs);
  }, []);

  const handleToggleReplaySpeed = useCallback(() => {
      const next: 1 | 2 = replaySpeedRef.current === 1 ? 2 : 1;
      setReplaySpeed(next);
      replayCtrlRef.current?.setSpeed(next);
  }, []);

  const handleLoadRecordingFile = useCallback(async (file: File) => {
      try {
          const raw = await file.text();
          const rec = parseFlightRecordingJson(raw);
          startReplay(rec);
          showSessionNotice(`Replaying ${file.name}, ${rec.summary.rrBeats} beats.`);
      } catch (err: any) {
          showSessionNotice(`This file could not be replayed. ${err?.message || ''}`);
      }
  }, [startReplay, showSessionNotice]);

  const handleReplayStored = useCallback(async (rec: StoredRecording) => {
      try {
          startReplay(await recordingVault.load(rec));
      } catch (err) {
          console.error('Could not open the recording', err);
          showSessionNotice('This recording could not be opened.');
      }
  }, [startReplay, showSessionNotice]);

  const handleSaveStoredFile = useCallback(async (rec: StoredRecording) => {
      try {
          showSessionNotice(`Saved ${downloadRecording(rec, await recordingVault.pieces(rec.id))}.`);
      } catch (err) {
          console.error('Could not save the recording file', err);
          showSessionNotice('This recording could not be saved as a file.');
      }
  }, [showSessionNotice]);

  const handleSaveStoredReport = useCallback(async (rec: StoredRecording) => {
      try {
          const [{ buildEcgReport }, full] = await Promise.all([
              import('./services/ecgReport'),
              recordingVault.load(rec)
          ]);
          const pdf = buildEcgReport(full);
          if (!pdf) {
              showSessionNotice('This recording has no ECG trace for a report.');
              return;
          }
          const filename = downloadFile([pdf], 'application/pdf', buildRecordingFilename(rec, 'pdf'));
          showSessionNotice(`Saved ${filename}.`);
      } catch (err) {
          console.error('Could not save the ECG report', err);
          showSessionNotice('This recording could not be saved as a report.');
      }
  }, [showSessionNotice]);

  const handleSaveStoredEdf = useCallback(async (rec: StoredRecording) => {
      try {
          const [{ buildEdf }, full] = await Promise.all([
              import('./services/edfExport'),
              recordingVault.load(rec)
          ]);
          const edf = buildEdf(full);
          if (!edf) {
              showSessionNotice('This recording has no ECG trace to export.');
              return;
          }
          const filename = downloadFile([edf], 'application/octet-stream', buildRecordingFilename(rec, 'edf'));
          showSessionNotice(`Saved ${filename}.`);
      } catch (err) {
          console.error('Could not save the EDF+ file', err);
          showSessionNotice('This recording could not be saved as an EDF+ file.');
      }
  }, [showSessionNotice]);

  useEffect(() => {
      if (!isRecordingSession) return;
      const id = window.setInterval(() => setRecordingElapsedSec(Math.floor(recordingKeeper.elapsedMs() / 1000)), 500);
      const flush = () => recordingKeeper.flush();
      const askBeforeClosing = (e: BeforeUnloadEvent) => e.preventDefault();
      document.addEventListener('visibilitychange', flush);
      window.addEventListener('pagehide', flush);
      window.addEventListener('beforeunload', askBeforeClosing);
      return () => {
          window.clearInterval(id);
          document.removeEventListener('visibilitychange', flush);
          window.removeEventListener('pagehide', flush);
          window.removeEventListener('beforeunload', askBeforeClosing);
      };
  }, [isRecordingSession]);

  // A recording whose page was closed, crashed or ran out of battery is still here: say so once
  useEffect(() => {
      recordingVault
          .findCutShort()
          .then(([latest]) => {
              if (!latest) return;
              showSessionNotice(
                  `Your last recording was cut short. ${formatLength(latest.durationMs)} of it is safe under Journey, Recordings.`,
                  20_000
              );
          })
          .catch(err => console.error('Could not check for unfinished recordings', err));
  }, [showSessionNotice]);

  // Drive FlightReplayController in real time while Replay is active & unpaused
  useEffect(() => {
      if (!isReplaying || isReplayPaused) return;
      let lastUiSyncMs = 0;
      const id = window.setInterval(() => {
          const ctrl = replayCtrlRef.current;
          if (!ctrl) return;
          const now = Date.now();
          const pos = ctrl.step(now);
          if (now - lastUiSyncMs >= 160 || pos >= ctrl.recording.durationMs) {
              lastUiSyncMs = now;
              setReplayProgressMs(pos);
          }
      }, 20);
      return () => window.clearInterval(id);
  }, [isReplaying, isReplayPaused]);

  // Unmount only (disconnectBluetooth is stable).
  useEffect(() => {
      return () => {
          replayCtrlRef.current?.pause();
          if (sessionNoticeTimerRef.current !== null) {
              window.clearTimeout(sessionNoticeTimerRef.current);
          }
          disconnectBluetooth();
          if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
              audioCtxRef.current.close().catch(() => {});
          }
      };
  }, [disconnectBluetooth]);

  const connectBluetooth = async () => {
      if (connectingRef.current) return;
      if (isReplayingRef.current) stopReplay(true);
      const gen = ++btConnectGenRef.current;
      clearBtChooserTimer();
      connectingRef.current = true;
      setIsConnecting(true);
      setError(null);
      setBtNeedsNewTab(false);
      try {
          if (typeof window !== 'undefined' && !window.isSecureContext) {
              throw new Error("Web Bluetooth requires a secure HTTPS connection.");
          }
          const nav = navigator as any;
          if (!nav.bluetooth) {
              if (nav.mediaDevices?.getUserMedia) {
                  openCameraCard(); // no strap possible in this browser: offer the fingertip camera instead of an error
                  return;
              }
              throw new Error("Web Bluetooth is not supported in this browser. Open this app in Chrome or Edge on desktop or Android (or Bluefy on iOS).");
          }
          if (typeof nav.bluetooth.getAvailability === 'function') {
              try {
                  const available = await nav.bluetooth.getAvailability();
                  if (!available) {
                      throw new Error("Bluetooth is turned off or unavailable on this device. Enable Bluetooth and try again.");
                  }
              } catch (availErr: any) {
                  if (availErr?.message?.includes('Bluetooth is turned off')) throw availErr;
                  // Ignore browsers where getAvailability itself rejects under policy; requestDevice will give exact cause.
              }
          }

          let device: any;
          try {
              // The browser's list is still open, so this helps with the choice and changes nothing else
              btChooserTimerRef.current = window.setTimeout(() => {
                  if (gen !== btConnectGenRef.current) return;
                  setError('A strap shows up in the browser\'s list once it is worn and its pads are moist. If no list opened, tap Cancel and open the app in Chrome or Edge, or in Bluefy on iPhone.');
              }, 12_000);
              device = await nav.bluetooth.requestDevice({
                  filters: [
                      { services: [HR_SERVICE] },
                      { namePrefix: 'Polar' },
                      { namePrefix: 'H10' },
                      { namePrefix: 'H9' },
                      { namePrefix: 'Wahoo' },
                      { namePrefix: 'TICKR' },
                      { namePrefix: 'Garmin' },
                      { namePrefix: 'Coospo' }
                  ],
                  optionalServices: [HR_SERVICE, BLE_BATTERY_SERVICE, POLAR_PMD_SERVICE, 'device_information']
              });
          } catch (pickErr: any) {
              clearBtChooserTimer();
              if (gen !== btConnectGenRef.current) return;
              // Closing the device chooser throws NotFoundError (localized across browser languages).
              if (pickErr?.name === 'NotFoundError') {
                  console.info('[Bluetooth] Device chooser cancelled');
                  setBtState('idle');
                  return;
              }
              if (pickErr?.name === 'SecurityError' || /permissions policy|disallowed/i.test(pickErr?.message || '')) {
                  setBtNeedsNewTab(true);
                  throw new Error("Bluetooth is blocked inside this embedded preview. Open the app in its own Chrome or Edge tab to connect your strap.");
              }
              throw pickErr;
          }
          clearBtChooserTimer();
          if (gen !== btConnectGenRef.current) return;

          deviceRef.current = device;
          bleSessionStartedRef.current = false;
          hasNativeRrRef.current = false;
          zeroRrWarmupCountRef.current = 0;
          lastBleRrArrivalMsRef.current = 0;
          telemetryHealth.reset();
          // Resolves once the strap is connected or the attempts are used up;
          // HeartLink reports the outcome through onStatus.
          await getHeartLink().connect(device);
      } catch (err: any) {
          clearBtChooserTimer();
          if (gen !== btConnectGenRef.current) return;
          console.error('[Bluetooth]', err);
          if (!isConnectedRef.current) {
              setBtState('idle');
          }
          setError(err?.message || "Bluetooth connection failed. Check the strap is worn and moist, then try again.");
      } finally {
          clearBtChooserTimer();
          if (gen === btConnectGenRef.current) {
              connectingRef.current = false;
              setIsConnecting(false);
          }
      }
  };
  const connectBluetoothRef = useRef(connectBluetooth);
  connectBluetoothRef.current = connectBluetooth;
  const handleConnectBluetooth = useCallback(() => {
      void connectBluetoothRef.current();
  }, []);
  const handleToggleSim = useCallback(() => {
      const next = !isSimulatingRef.current;
      if (isReplayingRef.current) {
          stopReplay(true, true);
      }
      if (next && isConnectedRef.current) {
          disconnectBluetooth();
      }
      linkHandlersRef.current.resetEngine();
      setHrmData({ bpm: 0, rrIntervals: [], timestamp: 0 });
      setIsSimulating(next);
  }, [disconnectBluetooth, stopReplay]);
  const handleSwitchToLabWorkspace = useCallback(() => {
      const returnTab = lastNonAlienTabRef.current || 'home';
      setFooterTab(returnTab);
      setExperienceDoor(returnTab === 'home' && globalLens === 'INTUITIVE' ? 'calm' : 'science');
      setActiveLayoutId(returnTab === 'lab' ? (labSubView === 'all44' ? 'grand_unification' : 'consolidated_observatory') : 'holistic_biofeedback');
      setShowDeepMetrics(false);
      setFocusedModuleId(null);
      setLensVersion(v => v + 1);
  }, [globalLens, labSubView]);

  const retryLastBluetoothDevice = async () => {
      const device = deviceRef.current || heartLinkRef.current?.getDevice();
      if (!device || connectingRef.current) {
          await connectBluetooth();
          return;
      }
      connectingRef.current = true;
      setIsConnecting(true);
      setError(null);
      try {
          await getHeartLink().connect(device);
      } catch (err: any) {
          console.error('[Bluetooth] Retry failed:', err);
          setError(err?.message || "Reconnect failed. Tap Connect Polar H10 to choose your strap again.");
      } finally {
          connectingRef.current = false;
          setIsConnecting(false);
      }
  };

  // --- STANDARD PACER AUDIO LIFECYCLE (keeps ocean-wave colored noise running when docked) ---
  useEffect(() => {
      if (isPacerRunning && audioEnabled) {
          breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
          wasStdPacerAudioRef.current = true;
      } else if (wasStdPacerAudioRef.current) {
          breathAudioEngine.stop();
          wasStdPacerAudioRef.current = false;
      }
  }, [isPacerRunning, audioEnabled]);

  useEffect(() => {
      return () => {
          breathAudioEngine.stop();
      };
  }, []);

  const readPacerNow = useCallback(
      () => pacerStateAt(Date.now() - cycleStartRef.current, breathConfigRef.current),
      []
  );

  // Breath Studio's own modes (Composer, Caduceus, Retention) hand over before the central pacer
  // starts, so there are never two pacers breathing at different times.
  const handOverToCentralPacer = useCallback((rateBpm: number, inhaleFrac: number) => {
      const snap = breathSessionBridge.getSnapshot();
      if (snap && snap.mode !== 'STANDARD') snap.onSetRateBpm?.(rateBpm, false, inhaleFrac);
  }, []);

  // Preserve normalized cycle phase whenever breathConfig changes so HRV Auto-Pace never snaps back to Exhale
  useEffect(() => {
      const newDur = (breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut) * 1000;
      const oldDur = prevCycleDurRef.current;
      if (isPacerRunningRef.current && oldDur > 0 && newDur > 0 && Math.abs(newDur - oldDur) > 1) {
          const now = Date.now();
          const oldElapsed = (((now - cycleStartRef.current) % oldDur) + oldDur) % oldDur;
          const frac = oldElapsed / oldDur;
          cycleStartRef.current = now - frac * newDur;
      }
      if (newDur > 0) prevCycleDurRef.current = newDur;
  }, [breathConfig]);

  // --- PACER LOOP (Publishes 20 Hz directly to breathSessionBridge; eliminates 20 Hz root <App /> re-renders!) ---
  useEffect(() => {
      const isBreathStudioMounted = () =>
          moduleOrderRef.current.includes('pacer') ||
          focusedModuleIdRef.current === 'pacer' ||
          (moduleOrderRef.current.includes('resonance_suite') &&
              !minimizedModulesRef.current['resonance_suite'] &&
              suiteActiveTabsRef.current.resonance_suite === 'pacer');

      if (!isPacerRunning) {
          guideLog.stop(Date.now());
          const curSnap = breathSessionBridge.getSnapshot();
          if (curSnap?.mode === 'STANDARD' && !isBreathStudioMounted()) {
              breathSessionBridge.publish(null);
          }
          return;
      }

      let frameId: number;
      let lastCommit = 0;
      const loop = (perfNow: number) => {
          frameId = requestAnimationFrame(loop);
          if (perfNow - lastCommit < 50) return;
          lastCommit = perfNow;

          const now = Date.now();
          const { inhale, holdIn, exhale, holdOut } = breathConfig;
          const cycleDur = (inhale + holdIn + exhale + holdOut) * 1000;
          if (cycleDur <= 0) return;

          const elapsed = (((now - cycleStartRef.current) % cycleDur) + cycleDur) % cycleDur;
          const { phase, progress: phaseProgress, timeLeft } = pacerStateAt(elapsed, breathConfig);
          const orbScale = orbScaleFromBreathVolume(breathVolumeAtPhase(phase, phaseProgress));
          guideLog.note(now, elapsed / cycleDur, cycleDur);

          if (audioEnabledRef.current) {
              breathAudioEngine.update(phase, phaseProgress, audioConfigRef.current);
          }

          const studioOpen = isBreathStudioMounted();
          if (!studioOpen) {
              const curSnap = breathSessionBridge.getSnapshot();
              if (!curSnap || curSnap.mode === 'STANDARD') {
                  const rateBpm = 60000 / cycleDur;
                  breathSessionBridge.publish({
                      mode: 'STANDARD',
                      modeLabel: 'Resonance Pacer',
                      isRunning: true,
                      phaseLabel: phase,
                      orbScale,
                      progress: phaseProgress,
                      timeText: `${timeLeft.toFixed(1)}s`,
                      metaText: `${rateBpm.toFixed(1)} bpm`,
                      rateBpm,
                      accentHex: phase === 'Inhale' ? '#06b6d4' : phase === 'Exhale' ? '#10b981' : '#f59e0b',
                      sessionRemainingSec: null,
                      fadeFactor: 1,
                      onToggleRun: stopOrFinishSession,
                      onSetRateBpm: null,
                      secondaryAction: null
                  });
              }
          }

          // Only update root React state at 20 Hz if BreathStudioModule is mounted;
          // otherwise only update on discrete phase transitions (~0.2 Hz). The state reads the breath
          // clock itself, so an instrument's drawing loop never sees a progress stuck at the turn.
          if (studioOpen || phase !== lastPacerPhaseRef.current) {
              lastPacerPhaseRef.current = phase;
              setPacerState(createLivePacerState(readPacerNow));
          }
      };
      frameId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(frameId);
  }, [isPacerRunning, breathConfig]);

  // Memoized togglePacer so 20 Hz pacerState updates do not tear down BreathStudio's rAF loop
  const togglePacer = useCallback(() => {
      const cfg = breathConfigRef.current;
      const curRate = 60 / Math.max(1, cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut);
      if (isPacerRunningRef.current) {
          stopOrFinishSession();
          protocolEndsAtRef.current = null;
          setProtocolRemainingSec(null);
          recordingKeeper.recordPacer({
              running: false,
              rateBpm: curRate,
              phase: pacerStateRef.current.phase,
              inhale: cfg.inhale,
              holdIn: cfg.holdIn,
              exhale: cfg.exhale,
              holdOut: cfg.holdOut
          });
      } else {
          if (audioEnabledRef.current) {
              breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
              wasStdPacerAudioRef.current = true;
          }
          const nowMs = Date.now();
          cycleStartRef.current = nowMs;
          sessionStartMsRef.current = nowMs;
          setSessionElapsedSec(0);
          const rateRounded = Number(curRate.toFixed(1));
          beforeSnapshotRef.current = {
              bpm: hrmBpmRef.current,
              balance: getRestingBalance(hrmBpmRef.current, rateRounded),
              rmssd: Math.round(vagalMetricsRef.current.rmssd || 0),
              protocolId: activeProtocol,
              protocolLabel: 'Guided Breath',
              cadenceBpm: rateRounded
          };
          const dur = sessionDurationSecRef.current;
          if (dur > 0) {
              protocolEndsAtRef.current = nowMs + dur * 1000;
              setProtocolRemainingSec(dur);
          } else {
              protocolEndsAtRef.current = null;
              setProtocolRemainingSec(null);
          }
          setIsPacerRunning(true);
          recordingKeeper.recordPacer({
              running: true,
              rateBpm: curRate,
              phase: 'Inhale',
              inhale: cfg.inhale,
              holdIn: cfg.holdIn,
              exhale: cfg.exhale,
              holdOut: cfg.holdOut
          });
      }
  }, [activeProtocol]);

  const startProgramSession = useCallback(() => {
      const snap = breathSessionBridge.getSnapshot();
      const otherPacerRunning = Boolean(snap && snap.mode !== 'STANDARD' && snap.isRunning);
      if (isPacerRunningRef.current || otherPacerRunning) return;
      const currentState = trainingProgram.getState();
      if (currentState.startedKey === null) {
          trainingProgram.start(toDateKey(Date.now()));
      }
      const step = programStep(trainingProgram.getState().done.length);
      if (!step) return;
      const cfg = programConfig(step, getPersonalPace());
      const cyc = cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut;
      const rateBpm = cyc > 0 ? Number((60 / cyc).toFixed(1)) : 6.0;
      const nowMs = Date.now();
      setBreathConfig({ ...cfg });
      setResonantFreq(rateBpm);
      cycleStartRef.current = nowMs;
      sessionStartMsRef.current = nowMs;
      setSessionElapsedSec(0);
      beforeSnapshotRef.current = {
          bpm: hrmBpmRef.current,
          balance: getRestingBalance(hrmBpmRef.current, rateBpm),
          rmssd: Math.round(vagalMetricsRef.current.rmssd || 0),
          protocolId: 'program',
          protocolLabel: `Week ${step.week}, session ${step.session}: ${step.title}`,
          cadenceBpm: rateBpm,
          programStep: step.index
      };
      protocolEndsAtRef.current = nowMs + step.durationSec * 1000;
      setProtocolRemainingSec(step.durationSec);
      if (typeof (alienAudioEngine as { setSessionFade?: (v: number) => void }).setSessionFade === 'function') {
          (alienAudioEngine as { setSessionFade: (v: number) => void }).setSessionFade(1);
      }
      if (audioEnabledRef.current) {
          breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
          wasStdPacerAudioRef.current = true;
      }
      setIsPacerRunning(true);
      recordingKeeper.recordPacer({
          running: true,
          rateBpm,
          phase: 'Inhale',
          inhale: cfg.inhale,
          holdIn: cfg.holdIn,
          exhale: cfg.exhale,
          holdOut: cfg.holdOut
      });
  }, []);

  const handleStartProgramFromJourney = useCallback(() => {
      const snap = breathSessionBridge.getSnapshot();
      const otherPacerRunning = Boolean(snap && snap.mode !== 'STANDARD' && snap.isRunning);
      if (isPacerRunningRef.current || otherPacerRunning) return;
      startProgramSession();
      handleSelectFooterTab('home');
  }, [startProgramSession, handleSelectFooterTab]);

  const handleUpdateBreathConfig = useCallback(
      (
          next: { inhale: number; holdIn: number; exhale: number; holdOut: number },
          startIfStopped = false
      ) => {
          const cyc = next.inhale + next.holdIn + next.exhale + next.holdOut;
          const rateBpm = cyc > 0 ? Number((60 / cyc).toFixed(1)) : 6.0;
          handOverToCentralPacer(rateBpm, cyc > 0 ? next.inhale / cyc : 0.42);
          setBreathConfig({ ...next });
          if (cyc > 0) setResonantFreq(rateBpm);
          const nowMs = Date.now();
          cycleStartRef.current = nowMs;
          if (startIfStopped && !isPacerRunningRef.current) {
              sessionStartMsRef.current = nowMs;
              setSessionElapsedSec(0);
              beforeSnapshotRef.current = {
                  bpm: hrmBpmRef.current,
                  balance: getRestingBalance(hrmBpmRef.current, rateBpm),
                  rmssd: Math.round(vagalMetricsRef.current.rmssd || 0),
                  protocolId: 'custom_header',
                  protocolLabel: `${next.inhale}-${next.holdIn}-${next.exhale}-${next.holdOut}`,
                  cadenceBpm: rateBpm
              };
              const dur = sessionDurationSecRef.current;
              if (dur > 0) {
                  protocolEndsAtRef.current = nowMs + dur * 1000;
                  setProtocolRemainingSec(dur);
              } else {
                  protocolEndsAtRef.current = null;
                  setProtocolRemainingSec(null);
              }
              if (audioEnabledRef.current) {
                  breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
                  wasStdPacerAudioRef.current = true;
              }
              setIsPacerRunning(true);
          }
          recordingKeeper.recordPacer({
              running: startIfStopped ? true : isPacerRunningRef.current,
              rateBpm,
              phase: startIfStopped && !isPacerRunningRef.current ? 'Inhale' : pacerStateRef.current.phase,
              inhale: next.inhale,
              holdIn: next.holdIn,
              exhale: next.exhale,
              holdOut: next.holdOut
          });
      },
      [handOverToCentralPacer]
  );

  const handleSelectSessionDuration = useCallback((sec: SessionDurationSec) => {
      setSessionDurationSec(sec);
      if (isPacerRunningRef.current) {
          if (sec === 0) {
              protocolEndsAtRef.current = null;
              setProtocolRemainingSec(null);
          } else {
              protocolEndsAtRef.current = Date.now() + sec * 1000;
              setProtocolRemainingSec(sec);
          }
      }
  }, []);

  const handleEnableBreathAudio = useCallback((noiseType?: NoiseColor) => {
      if (!audioCtxRef.current) {
          audioCtxRef.current = createAudioContext();
      }
      audioCtxRef.current?.resume();
      setAudioEnabled(true);
      if (isPacerRunningRef.current) {
          breathAudioEngine.ensureStarted(noiseType || audioConfigRef.current.noiseType || 'brown');
          wasStdPacerAudioRef.current = true;
      }
  }, []);

  // Unified central Breath Pacer controller for linked modules (Mayer Wave, Resonance Tuner, etc.)
  const setGlobalPacerRate = useCallback((rateBpm: number, startIfStopped = false, inhaleFrac = 0.42) => {
      const clampedRate = Math.max(3.5, Math.min(12, rateBpm));
      setResonantFreq(clampedRate);
      const snap = breathSessionBridge.getSnapshot();
      if (snap?.onSetRateBpm) {
          snap.onSetRateBpm(clampedRate, startIfStopped, inhaleFrac);
          const cycle = 60 / clampedRate;
          const inh = Math.max(1.5, Math.round(cycle * inhaleFrac * 10) / 10);
          const exh = Math.max(1.5, Math.round((cycle - inh) * 10) / 10);
          recordingKeeper.recordPacer({
              running: startIfStopped ? true : Boolean(snap.isRunning),
              rateBpm: clampedRate,
              phase: pacerStateRef.current.phase,
              inhale: inh,
              holdIn: 0,
              exhale: exh,
              holdOut: 0
          });
          return;
      }
      const cycle = 60 / clampedRate;
      const inh = Math.max(1.5, Math.round(cycle * inhaleFrac * 10) / 10);
      const exh = Math.max(1.5, Math.round((cycle - inh) * 10) / 10);
      setBreathConfig({ inhale: inh, holdIn: 0, exhale: exh, holdOut: 0 });
      const willRun = startIfStopped || isPacerRunningRef.current;
      if (startIfStopped && !isPacerRunningRef.current) {
          if (audioEnabledRef.current) {
              breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
              wasStdPacerAudioRef.current = true;
          }
          cycleStartRef.current = Date.now();
          setIsPacerRunning(true);
      }
      recordingKeeper.recordPacer({
          running: willRun,
          rateBpm: clampedRate,
          phase: willRun && startIfStopped ? 'Inhale' : pacerStateRef.current.phase,
          inhale: inh,
          holdIn: 0,
          exhale: exh,
          holdOut: 0
      });
  }, []);

  const stopGlobalPacer = useCallback(() => {
      const cfg = breathConfigRef.current;
      const curRate = 60 / Math.max(1, cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut);
      const snap = breathSessionBridge.getSnapshot();
      // Instruments also stop the guide themselves, at the end of a sweep. That is not the end of a session.
      if (snap && snap.mode !== 'STANDARD' && snap.isRunning && snap.onToggleRun) {
          snap.onToggleRun();
      } else if (isPacerRunningRef.current) {
          setIsPacerRunning(false);
      }
      recordingKeeper.recordPacer({
          running: false,
          rateBpm: curRate,
          phase: pacerStateRef.current.phase,
          inhale: cfg.inhale,
          holdIn: cfg.holdIn,
          exhale: cfg.exhale,
          holdOut: cfg.holdOut
      });
  }, []);

  // Instruments without pacer props (the reflex check) steer the same central pacer
  useEffect(
      () => breathSessionBridge.setController({ setRate: setGlobalPacerRate, stop: stopGlobalPacer }),
      [setGlobalPacerRate, stopGlobalPacer]
  );

  const stopOceanWaves = useCallback(() => {
      activeOceanNodesRef.current.forEach(src => {
          try {
              src.stop();
              src.disconnect();
          } catch {
              // Already stopped
          }
      });
      activeOceanNodesRef.current.clear();
  }, []);

  const startGoldenSequence = (baseDuration: number, _direction: 'UP' | 'DOWN') => {
      setBreathConfig({
          inhale: baseDuration,
          holdIn: 0,
          exhale: baseDuration,
          holdOut: 0
      });
      setIsPacerRunning(true);
  };

  const toggleAudio = () => {
      if (!audioCtxRef.current) {
          audioCtxRef.current = createAudioContext();
      }
      
      if (audioEnabled) {
          stopOceanWaves();
          audioCtxRef.current?.suspend();
          breathAudioEngine.stop();
          wasStdPacerAudioRef.current = false;
          setAudioEnabled(false);
      } else {
          audioCtxRef.current?.resume();
          if (isPacerRunning) {
              breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
              wasStdPacerAudioRef.current = true;
          }
          setAudioEnabled(true);
      }
  };

  const playChime = useCallback((pitch: number) => {
      if (!audioCtxRef.current || !audioEnabled) return;
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pitch, ctx.currentTime);
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(audioConfig.chimeVolume, ctx.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.5);
      osc.onended = () => {
          try {
              osc.disconnect();
              gain.disconnect();
          } catch {
              // Already disconnected
          }
      };
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 2.0);
  }, [audioEnabled, audioConfig.chimeVolume]);

  const playOceanWave = useCallback((dir: 'In' | 'Out', dur: number) => {
      if (!audioCtxRef.current || !audioEnabled) return;
      const ctx = audioCtxRef.current;
      if (!noiseBufferRef.current) {
          const bufferSize = ctx.sampleRate * 2;
          const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
          const data = buffer.getChannelData(0);
          for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
          noiseBufferRef.current = buffer;
      }
      const src = ctx.createBufferSource();
      src.buffer = noiseBufferRef.current;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 400;
      filter.Q.setValueAtTime(-3.0103, ctx.currentTime);
      const gain = ctx.createGain();
      src.connect(filter).connect(gain).connect(ctx.destination);
      const t = ctx.currentTime;
      if (dir === 'In') {
          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(audioConfig.waveVolume, t + dur);
      } else {
          gain.gain.setValueAtTime(audioConfig.waveVolume, t);
          gain.gain.linearRampToValueAtTime(0, t + dur);
      }
      activeOceanNodesRef.current.add(src);
      src.onended = () => {
          activeOceanNodesRef.current.delete(src);
          try {
              src.disconnect();
              filter.disconnect();
              gain.disconnect();
          } catch {
              // Already disconnected
          }
      };
      src.start(t);
      src.stop(t + dur + 0.1);
  }, [audioEnabled, audioConfig.waveVolume]);

  // Apply Workspace Preset Modules — explicitly set false for omitted modules so inactive DSP engines stay off
  useEffect(() => {
      if (activeLayout) {
          setModuleOrder(activeLayout.modules);
          const activeSet = new Set(activeLayout.modules);
          const minSet = new Set(activeLayout.minimized || []);
          const newPowered: Record<string, boolean> = {};
          const newMinimized: Record<string, boolean> = {};
          Object.keys(MODULE_MAP).forEach(m => {
              newPowered[m] = activeSet.has(m);
          });
          if (activeLayout.id === 'alien_temple') {
              // Power only the active Alien Chamber's underlying DSP modules in the Web Worker
              const chamberSpec = ALIEN_CHAMBERS.find(c => c.id === activeAlienChamber);
              const focused = focusedModuleIdRef.current;
              (chamberSpec?.underlyingModules ?? []).forEach(modId => {
                  if (modId === 'bentov_wave' && focused !== 'bentov_wave') return;
                  newPowered[modId] = true;
              });
              if (focused) {
                  newPowered[focused] = true;
              }
              setRailOpen(false);
          }
          activeLayout.modules.forEach(m => {
              newPowered[m] = true;
              newMinimized[m] = minSet.has(m);
          });
          setPoweredModules(newPowered);
          setMinimizedModules(newMinimized);
      }
  }, [activeLayout, activeAlienChamber]);

  const resetSession = useCallback(() => {
      if (isReplayingRef.current) {
          stopReplay(true, true);
      }
      disconnectBluetooth();
      resetSharedHwTime();
      resetBentovCache();
      resetEngine();
      setIsOpticalGateActive(false);
      setOpticalState('NORMAL', 'OFF');
      setHrmData({ bpm: 0, rrIntervals: [], timestamp: Date.now() });
      opticalGateRef.current?.stop();
  }, [disconnectBluetooth, resetEngine, setOpticalState, stopReplay]);

  useEffect(() => {
      const gate = new OpticalGate(
          (val, time, redness) => {
              processOpticalSample(val, time, redness);
          },
          () => {
              setIsOpticalGateActive(false);
              setOpticalState('COOLING', 'COOLDOWN');
          }
      );
      opticalGateRef.current = gate;
      return () => {
          gate.destroy();
          opticalGateRef.current = null;
      };
  }, [processOpticalSample, setOpticalState]);

  const toggleOpticalGate = async () => {
      if (isOpticalGateActive) {
          await opticalGateRef.current?.stop();
          setIsOpticalGateActive(false);
          setOpticalState('NORMAL', 'OFF');
      } else {
          try {
              setOpticalState('NORMAL', 'SEARCHING');
              await opticalGateRef.current?.start();
              setIsOpticalGateActive(true);
          } catch (e) {
              console.error("Camera failed", e);
              setIsOpticalGateActive(false);
              setOpticalState('NORMAL', 'OFF');
              showSessionNotice('No camera found or permission declined — try Pulse Tap (no gear) or continue in Demo Mode.');
              setError('No camera found or permission declined — try Pulse Tap (no gear) or continue in Demo Mode.');
          }
      }
  };

  // Fingertip camera beats enter through the strap's own heart-rate door
  usePhoneHeartSource({
      cameraOn: isOpticalGateActive,
      strapState: btState,
      connected: isConnected,
      strapRr: hrmData.rrIntervals,
      deliverPacket: event => linkHandlersRef.current.handleHrUpdate(event),
      goLive: () => {
          if (isReplayingRef.current) stopReplay(true, true);
          setIsSimulating(false);
          setIsPulseTapMode(false);
          setPulseTapBpm(null);
          linkHandlersRef.current.resetEngine();
          setHrmData({ bpm: 0, rrIntervals: [], timestamp: 0 });
          setIsConnected(true);
      },
      goIdle: () => {
          disconnectBluetooth();
          setHrmData(prev => ({ ...prev, bpm: 0 })); // no finger, no heart rate
      },
      stopCamera: () => void toggleOpticalGate()
  });

  const handleExportSessionPng = useCallback(() => {
      const records = loadCoherenceSessions();
      const bucket = getCircadianBucket();
      const baselines = computeCircadianBaselines(records);
      const rec = computeOptimalResonance(records);
      const bucketStats = baselines[bucket];
      const zScore =
          bucketStats.count >= 2
              ? +((spectralMetrics.coherenceScore - bucketStats.meanCoherence) / Math.max(4, bucketStats.sdCoherence)).toFixed(2)
              : null;
      const sourceLabel = isReplaying
          ? `${loadedRecording?.deviceName || pmdStats?.deviceName || 'Recorded Session'} · Replay`
          : isConnected
            ? getPhoneHeartLabel() ?? `${pmdStats?.deviceName || 'Polar H10'} · ${pmdStats?.ecgActive ? `${pmdStats.ecgSampleRate || 130} Hz ECG` : 'BLE RR'}`
            : isSimulating
              ? `ODE Simulator · ${simPreset.replace(/_/g, ' ')}`
              : 'Standby Session';

      const activeTheme = getHeartThemeById(activeThemeId);
      const filename = exportSessionSummaryPng({
          bpm: hrmData.bpm,
          rmssd: vagalMetrics.rmssd,
          coherenceScore: spectralMetrics.coherenceScore,
          syntropyIndex: syntropyMetrics.syntropyIndex,
          optimalCadenceBpm: rec.recommendedCadenceBpm,
          circadianBucket: bucket,
          personalZScore: zScore,
          sourceLabel,
          records,
          training: trainingEngine.summaryFor(completedEntry?.id),
          isDarkMode,
          isIntuitive: globalLens === 'INTUITIVE',
          themeName: activeTheme.name,
          themePalette: {
              bg: uiConfig.appBgColor,
              card: `rgb(${uiConfig.cardRgb})`,
              primary: uiConfig.primaryColor,
              secondary: activeTheme.accents.harmony
          }
      });
      if (filename) {
          showSessionNotice(`Downloaded ${filename} (${activeTheme.name})`);
      }
      sensoryCueEngine.playChime('crystal', { freqHz: 528 });
  }, [
      hrmData.bpm,
      vagalMetrics.rmssd,
      spectralMetrics.coherenceScore,
      syntropyMetrics.syntropyIndex,
      isReplaying,
      loadedRecording,
      isConnected,
      pmdStats,
      isSimulating,
      simPreset,
      activeThemeId,
      isDarkMode,
      globalLens,
      uiConfig.appBgColor,
      uiConfig.cardRgb,
      uiConfig.primaryColor,
      showSessionNotice,
      completedEntry
  ]);

  const moduleFallback = (
    <div
      className={`p-6 rounded-2xl border text-xs font-mono text-slate-500 animate-pulse ${
        isDarkMode ? 'bg-slate-900/40 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      Loading instrument suite...
    </div>
  );

  const handleTogglePulseTap = useCallback(() => {
      setIsPulseTapMode(v => {
          const next = !v;
          if (!next) setPulseTapBpm(null);
          return next;
      });
  }, []);

  const showCompletedStrip = shouldShowCompletedSessionStrip({
      completedEntryId: completedEntry?.id ?? null,
      bannerEntryId: completedBannerId,
      activeTab: footerTab
  });
  const completedSessionMessage =
      showCompletedStrip && completedEntry
          ? formatCompletedSessionMessage({
                durationSec: completedEntry.durationSec,
                highZoneSec: trainingEngine.summaryFor(completedEntry.id)?.zoneSec.high,
                isIntuitive: globalLens === 'INTUITIVE'
            })
          : null;
  // An instrument that was just left offers its replay in the same line
  const { offered: offeredEnding } = useSessionEnding();
  const visitEndingMessage =
      offeredEnding && !completedSessionMessage
          ? `${endingName(offeredEnding, globalLens === 'INTUITIVE')}: ${formatSessionDurationWords(offeredEnding.durationSec)} saved.`
          : null;

  // One strip for everything live and global: recording, replay, finished sessions and short notices.
  const sessionStripProps: SessionStripProps = {
      isDarkMode,
      isRecordingSession,
      recordingElapsedSec,
      onToggleRecordSession: handleToggleRecordSession,
      isReplaying,
      isReplayPaused,
      replayProgressMs,
      replayDurationMs,
      replaySpeed,
      onToggleReplay: handleToggleReplay,
      onStopReplay: exitReplay,
      onSeekReplay: handleSeekReplay,
      onToggleReplaySpeed: handleToggleReplaySpeed,
      completedSessionMessage: completedSessionMessage ?? visitEndingMessage,
      onSeeCompletedSummary: visitEndingMessage ? sessionEnding.openOffer : handleSeeCompletedSummary,
      seeCompletedLabel: visitEndingMessage ? 'See replay' : 'See summary',
      onDismissCompletedSession: visitEndingMessage ? sessionEnding.dropOffer : handleDismissCompletedBanner,
      notice: sessionNotice,
      onDismissNotice: dismissSessionNotice,
      voiceActive: sessionVoiceState.active,
      voiceOn: sessionVoiceState.on,
      voiceAvailable: sessionVoiceState.available,
      voiceTitle: sessionVoiceState.title,
      voiceCaption: sessionVoiceState.caption,
      onToggleVoice: () => sessionVoice.setOn(!sessionVoice.isOn()),
      onEndVoiceSession: stopOrFinishSession
  };

  const renderModule = (id: string, idx: number) => {
    return (
        <ModuleShield id={id}>
          <Suspense fallback={moduleFallback}>
            {renderModuleContent(id, idx)}
          </Suspense>
        </ModuleShield>
    );
  };

  const renderModuleContent = (id: string, idx: number, embeddedInSuite = false) => {
    const isDragOver = !embeddedInSuite && dragOverIndex === idx;
    const safeDiagnostics = diagnosticsMetrics;
    const effectiveBeatTime =
      safeDiagnostics.pmdEcgActive && (latestRPeak?.time || lastPmdRPeakMsRef.current) > 0
        ? (latestRPeak?.time || lastPmdRPeakMsRef.current)
        : hrmData.timestamp;
    const activeBreathSnap = breathSessionBridge.getSnapshot();
    const activePacerCadenceBpm =
      activeBreathSnap && activeBreathSnap.isRunning && activeBreathSnap.rateBpm
        ? activeBreathSnap.rateBpm
        : isPacerRunning
          ? 60 / Math.max(1, breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut)
          : null;
    const epochRejected = Boolean(safeDiagnostics.sanitizerReport?.epochRejected);
    const artifactRate = safeDiagnostics.sanitizerReport
      ? Math.max(0, 1 - safeDiagnostics.sanitizerReport.validEpochPct / 100)
      : 0;
    const isAccActive = Boolean(pmdStats?.accActive || isSimulating);
    const chestRespBpm = safeDiagnostics.mechRespRate;
    
    // NOTE: uiConfig is now handled via Context in ModuleWrapper, so we don't pass it here.
    const commonProps = {
        id, index: idx,
        isMinimized: embeddedInSuite ? false : !!minimizedModules[id],
        isPowered: embeddedInSuite ? true : isModulePowered(id),
        onToggleMinimize: toggleMinimize,
        onTogglePower: togglePower,
        onOpenInfo: () => openModuleInfo(id),
        onDragStart: handleDragStart,
        onDragOver: handleDragOver,
        onDrop: handleDrop,
        isDragOver,
        mode, theme, isDarkMode
    };

    switch(id) {
      // --- CONSOLIDATED SUPER-INSTRUMENTS (Holistic Console + Master Vagal Hub + 9 Suites) ---
      case 'holistic_dashboard':
        return (
          <PrimaryBiofeedbackDashboard
            key={id}
            bpm={hrmData.bpm}
            heartRateOnly={hrmData.heartRateOnly}
            waveform={waveform}
            spectrum={spectrum}
            diagnostics={safeDiagnostics}
            vagal={vagalMetrics}
            spectral={spectralMetrics}
            mayer={mayerMetrics}
            syntropy={syntropyMetrics}
            resonantFreq={resonantFreq}
            pacerState={pacerState}
            breathConfig={breathConfig}
            isPacerRunning={isPacerRunning}
            onTogglePacer={togglePacer}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenSuite={handleOpenSuite}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            isReplaying={isReplaying}
            isHrStale={isHrStale}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            experienceDoor={experienceDoor}
            onSelectDoor={handleSelectDoor}
            welcomed={welcomed}
            onDismissWelcome={() => setWelcomed(true)}
            activeProtocol={activeProtocol}
            protocolRemainingSec={protocolRemainingSec}
            onSelectProtocol={handleSelectProtocol}
            showDeepMetrics={showDeepMetrics}
            onToggleDeepMetrics={() => setShowDeepMetrics(v => !v)}
            isCameraActive={isOpticalGateActive}
            onToggleCamera={toggleOpticalGate}
            onConnectBluetooth={handleConnectBluetooth}
            onCancelConnect={cancelBluetoothConnect}
            isConnecting={isConnecting}
            btError={error}
            onToggleSim={handleToggleSim}
            isPulseTapMode={isPulseTapMode}
            onTogglePulseTap={() => setIsPulseTapMode(v => {
              const next = !v;
              if (!next) setPulseTapBpm(null);
              return next;
            })}
            onPulseTapBpmChange={setPulseTapBpm}
            wakeLockActive={wakeLockActive}
            calmJournal={calmJournal}
            completedEntry={completedEntry}
            sessionDurationSec={sessionDurationSec}
            onSelectSessionDuration={setSessionDurationSec}
            sessionElapsedSec={sessionElapsedSec}
            onFinishSession={finishCurrentSession}
            onUpdateEntryMeta={handleUpdateEntryMeta}
            onUndoEntry={handleUndoEntry}
            onDismissCompletedEntry={() => {
              setCompletedEntry(null);
              setCompletedBannerId(null);
            }}
            onEnterSpotlight={handleEnterSpotlightChamber}
            palmHapticsEnabled={palmHapticsEnabled}
            onTogglePalmHaptics={() => palmHaptics.setEnabled(!palmHapticsEnabled)}
            onExportSessionPng={handleExportSessionPng}
            onStartProgramSession={startProgramSession}
            onOpenSweetSpot={() => setShowSweetSpotWizard(true)}
            framelessHome={footerTab === 'home' && focusedModuleId !== 'holistic_dashboard'}
            {...commonProps}
          />
        );
      case 'master_vagal_hub':
      case 'resonance_suite':
      case 'clinical_ecg_suite':
      case 'nonlinear_suite':
      case 'mechanics_somatic_suite':
      case 'acoustic_harmonic_suite':
      case 'contemplative_lab_suite':
      case 'frontier_3d_suite':
      case 'dyadic_memory_suite':
      case 'diagnostics_telemetry_suite':
        return (
          <ConsolidatedSuiteRenderer
            key={id}
            suiteId={id}
            activeTabId={suiteActiveTabs[id]}
            onSelectTab={tabId => setSuiteActiveTabs(prev => ({ ...prev, [id]: tabId }))}
            renderLegacyModule={legacyId => (
              <Suspense fallback={moduleFallback}>
                {renderModuleContent(legacyId, 0, true)}
              </Suspense>
            )}
            diagnostics={safeDiagnostics}
            oracle={oracleMetrics}
            bpm={hrmData.bpm}
            rrIntervals={hrmData.rrIntervals}
            lastBeatTime={effectiveBeatTime}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            holisticConsoleActive={moduleOrder.includes('holistic_dashboard') && !minimizedModules['holistic_dashboard']}
            {...commonProps}
          />
        );

      // --- FRONTIER FLAGSHIPS (BATCH 2) ---
      case 'hvmb_heart':
        return (
          <HvmbHeartModule
            key={id}
            hvmb={hvmbMetrics}
            bpm={hrmData.bpm}
            lastBeatTime={effectiveBeatTime}
            coherenceScore={spectralMetrics.coherenceScore}
            accBuffer={accBufferRef}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            isAccActive={isAccActive}
            chestRespBpm={chestRespBpm}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );
      case 'prestimulus_lab':
        return (
          <PreStimulusLabModule
            key={id}
            bpm={hrmData.bpm}
            rmssd={vagalMetrics.rmssd}
            rrIntervals={hrmData.rrIntervals}
            lastBeatTime={effectiveBeatTime}
            oracle={oracleMetrics}
            pmdEcgActive={safeDiagnostics.pmdEcgActive}
            isSimulating={isSimulating || isReplaying}
            isConnected={isConnected}
            epochRejected={epochRejected}
            coherenceScore={spectralMetrics.coherenceScore}
            artifactRate={artifactRate}
            {...commonProps}
          />
        );
      case 'syntropy_wave':
        return (
          <SyntropyWaveModule
            key={id}
            syntropy={syntropyMetrics}
            readiness={readinessMetrics}
            alpha1={safeDiagnostics.alpha1}
            alpha2={safeDiagnostics.alpha2}
            sampEn={safeDiagnostics.sampEn}
            portaIndex={safeDiagnostics.portaIndex}
            guzikIndex={safeDiagnostics.guzikIndex}
            takensInfoFlow={safeDiagnostics.takensInfoFlow}
            respRate={safeDiagnostics.respRate || safeDiagnostics.mechRespRate}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            hasNativeRr={!hrmData.heartRateOnly}
            lastBeatTime={effectiveBeatTime}
            chestRespBpm={chestRespBpm}
            pacerState={pacerState}
            breathConfig={breathConfig}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );
      case 'heart_dna':
        return (
          <HeartDnaCouplerModule
            key={id}
            heartDna={heartDnaMetrics}
            spectrum={spectrum}
            cepstrum={cepstrumMetrics}
            chakras={chakras}
            voiceMetrics={voiceMetrics}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            chestRespBpm={chestRespBpm}
            pacerState={pacerState}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );

      case 'vascular': return <VascularTransitModule key={id} metrics={hemoMetrics} diagnostics={safeDiagnostics} sanitizerReport={safeDiagnostics.sanitizerReport} isCameraActive={isOpticalGateActive} onCalibrate={calibrateBP} onToggleCamera={toggleOpticalGate} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} chestRespBpm={chestRespBpm} {...commonProps} />;
      case 'loop': return <CardiacLoopModule key={id} ecgBuffer={ecgBufferRef} diagnostics={safeDiagnostics} isConnected={isConnected} isSimulating={isSimulating || isReplaying} isPolar={isPolar} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} onOpenBreathPacer={handleOpenBreathPacer} onOpenPulse={handleOpenPulse} {...commonProps} />; 
      case 'recurrence': return <RecurrenceModule key={id} metrics={safeDiagnostics.rqa!} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} hasNativeRr={!hrmData.heartRateOnly} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'lens': return <FragmentationLensModule key={id} rrIntervals={hrmData.rrIntervals} pas={safeDiagnostics.pas} diagnostics={safeDiagnostics} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'strata': return <ChronoStrataModule key={id} ecgBuffer={ecgBufferRef} metrics={safeDiagnostics} isSimulating={isSimulating || isReplaying} isConnected={isConnected} pmdEcgActive={safeDiagnostics.pmdEcgActive} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} onOpenPulse={handleOpenPulse} {...commonProps} />;
      case 'neuro': return <NeuroCapacitanceModule key={id} capacitance={safeDiagnostics.cognitive?.capacitance || 0} state={safeDiagnostics.cognitive?.state || 'OK'} rmssd={vagalMetrics.rmssd} hfNu={safeDiagnostics.hfNu} coherenceScore={spectralMetrics.coherenceScore} motion={safeDiagnostics.accTotalPower} respRate={safeDiagnostics.respRate || safeDiagnostics.mechRespRate} postureAngle={safeDiagnostics.postureAngle} diagnostics={safeDiagnostics} isSimulating={isSimulating || isReplaying} isConnected={isConnected} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} isAccActive={isAccActive} rrIntervals={hrmData.rrIntervals} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'distribution': return <DistributionTopologyModule key={id} rrIntervals={hrmData.rrIntervals} baevsky={baevskyMetrics} hti={safeDiagnostics.hti} tinn={safeDiagnostics.tinn} skewness={safeDiagnostics.skewness} kurtosis={safeDiagnostics.kurtosis} sanitizerReport={safeDiagnostics.sanitizerReport} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} hasNativeRr={!hrmData.heartRateOnly} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'seismic': return <SeismicModule key={id} metrics={safeDiagnostics.seismic || { zAxisBuffer: [], valveCrispness: 0, murmurIndex: 0 }} pepLatency={safeDiagnostics.pepLatency || 0} accBuffer={accBufferRef} ecgBuffer={ecgBufferRef} isConnected={isConnected} isSimulating={isSimulating || isReplaying} isAccActive={isAccActive} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'cardiopulmonary': return <CardioPulmonaryLockModule key={id} accBuffer={accBufferRef} rr={hrmData.rrIntervals[hrmData.rrIntervals.length-1] || 800} rrIntervals={hrmData.rrIntervals} cpcCoherence={safeDiagnostics.cpcCoherence} cpcSpectrum={safeDiagnostics.cpcSpectrum || []} arxRespSplit={safeDiagnostics.arxRespSplit} diagnostics={safeDiagnostics} isSimulating={isSimulating || isReplaying} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'alternans': return <AlternansModule key={id} metrics={safeDiagnostics.twa || { alternansVolts: 0, riskScore: 0, beatParity: 'ODD' }} diagnostics={safeDiagnostics} isSimulating={isSimulating || isReplaying} isConnected={isConnected} pmdEcgActive={safeDiagnostics.pmdEcgActive} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} onOpenPulse={handleOpenPulse} {...commonProps} />;
      case 'hysteresis': return <HysteresisModule key={id} history={hysteresisHistory} area={safeDiagnostics.hysteresisArea} elasticity={safeDiagnostics.recoveryElasticity} cimvaCsd={safeDiagnostics.cimvaCsd} diagnostics={safeDiagnostics} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'biomechanical': return <BiomechanicalFieldModule key={id} accBuffer={accBufferRef} postureAngle={safeDiagnostics.postureAngle} microTremor={safeDiagnostics.microTremor} accData={{ total: safeDiagnostics.accTotalPower, x: safeDiagnostics.accX, y: safeDiagnostics.accY, z: safeDiagnostics.accZ, swayFreq: safeDiagnostics.swayFreq, mechResp: safeDiagnostics.mechRespRate, contractility: safeDiagnostics.contractility }} isSimulating={isSimulating || isReplaying} isConnected={isConnected} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'telemetry': return <TelemetryModule key={id} metrics={safeDiagnostics.telemetry || { batteryLevel: 0, temperature: 0, rssi: 0 }} pmdStats={pmdStats} isConnected={isConnected} isSimulating={isSimulating || isReplaying} simPreset={simPreset} sqi={safeDiagnostics.signalQualityIndex} artifactPct={safeDiagnostics.readinessArtifacts} rrCount={hrmData.rrIntervals.length} bpm={hrmData.bpm} isOpticalGateActive={isOpticalGateActive} sanitizerReport={safeDiagnostics.sanitizerReport} epochRejected={epochRejected} artifactRate={artifactRate} {...commonProps} />;
      case 'sonic': return <SonicMirrorModule key={id} onAnalysis={setVoiceMetrics} diagnostics={safeDiagnostics} isConnected={isConnected} isSimulating={isSimulating || isReplaying} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'diagnostics': return <DiagnosticsModule key={id} metrics={safeDiagnostics} visualizerData={visualizerSpectrum} onSetTuningSystem={setTuningSystem} hvmb={hvmbMetrics} syntropy={syntropyMetrics} heartDna={heartDnaMetrics} pmdStats={pmdStats} isSimulating={isSimulating || isReplaying} simPreset={simPreset} rrCount={hrmData.rrIntervals.length} rrIntervals={hrmData.rrIntervals} bpm={hrmData.bpm} isConnected={isConnected} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'spark': return <SparkThudModule key={id} pepLatency={safeDiagnostics.pepLatency || 0} diagnostics={safeDiagnostics} ecgBuffer={ecgBufferRef} accBuffer={accBufferRef} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} breathCadenceBpm={isPacerRunning ? resonantFreq : undefined} isSimulating={isSimulating || isReplaying} isConnected={isConnected} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'ecg': return <EcgModule key={id} ecgBuffer={ecgBufferRef} isPolar={isPolar} isSimulating={isSimulating || isReplaying} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} isCameraActive={isOpticalGateActive} diagnostics={safeDiagnostics} isConnected={isConnected} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} onOpenBreathPacer={handleOpenBreathPacer} onOpenPulse={handleOpenPulse} {...commonProps} />;
      case 'lorenz': return <LorenzModule key={id} metrics={lorenzMetrics} takensInfoFlow={safeDiagnostics.takensInfoFlow} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} hasNativeRr={!hrmData.heartRateOnly} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'harmonics': return <HarmonicsModule key={id} metrics={harmonicMetrics} diagnostics={safeDiagnostics} rrIntervals={hrmData.rrIntervals} onSetTuningSystem={setTuningSystem} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} chestRespBpm={chestRespBpm} {...commonProps} />;
      case 'pulse': return <PulseModule key={id} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} isSimulating={isSimulating || isReplaying} isConnected={isConnected} hasNativeRr={!hrmData.heartRateOnly} epochRejected={epochRejected} artifactRate={artifactRate} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onOpenBreathPacer={handleOpenBreathPacer} chestRespBpm={chestRespBpm} {...commonProps} />;
      case 'pacer': return <BreathStudioModule key={id} pacerState={pacerState} breathConfig={breathConfig} setBreathConfig={setBreathConfig} audioConfig={audioConfig} setAudioConfig={setAudioConfig} resonantFreq={resonantFreq} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} spectrum={visualizerSpectrum} coherenceScore={spectralMetrics.coherenceScore} isPacerRunning={isPacerRunning} togglePacer={togglePacer} audioEnabled={audioEnabled} toggleAudio={toggleAudio} showAudioSettings={showAudioSettings} setShowAudioSettings={setShowAudioSettings} isPacerDocked={isPacerDocked} setIsPacerDocked={setIsPacerDocked} stopPacer={() => setIsPacerRunning(false)} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} chestRespBpm={chestRespBpm} {...commonProps} />;
      case 'bentov_wave':
        return (
          <BentovStandingWaveModule
            key={id}
            accBuffer={accBufferRef}
            bentovMetrics={bentovMetrics}
            bpm={hrmData.bpm}
            rmssd={vagalMetrics.rmssd}
            coherenceScore={spectralMetrics.coherenceScore}
            syntropyIndex={syntropyMetrics.syntropyIndex}
            breathCadenceBpm={isPacerRunning ? resonantFreq : undefined}
            isSimulating={isSimulating || isReplaying}
            isConnected={isConnected}
            isAccActive={isAccActive}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            chestRespBpm={chestRespBpm}
            isPacerRunning={isPacerRunning}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );
      case 'time_dilation':
        return (
          <TimeDilationModule
            key={id}
            coherenceScore={spectralMetrics.coherenceScore}
            bpm={hrmData.bpm}
            lastBeatTime={effectiveBeatTime}
            rrIntervals={hrmData.rrIntervals}
            diagnostics={safeDiagnostics}
            accBuffer={accBufferRef}
            bentovMetrics={bentovMetrics}
            pmdEcgActive={safeDiagnostics.pmdEcgActive}
            isSimulating={isSimulating || isReplaying}
            isConnected={isConnected}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            chestRespBpm={chestRespBpm}
            {...commonProps}
          />
        );
      case 'dyadic_sync':
        return (
          <DyadicSyncModule
            key={id}
            subjectABpm={hrmData.bpm}
            subjectARr={hrmData.rrIntervals}
            lastBeatTimeA={hrmData.timestamp}
            rmssd={vagalMetrics.rmssd}
            coherenceScore={spectralMetrics.coherenceScore}
            syntropyIndex={syntropyMetrics.syntropyIndex}
            breathCadenceBpm={isPacerRunning ? resonantFreq : undefined}
            isSimulating={isSimulating || isReplaying}
            isConnected={isConnected}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            pacerState={pacerState}
            breathConfig={breathConfig}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );
      case 'bioinfo_carrier':
        return (
          <BioinfoCarrierModule
            key={id}
            hvmb={hvmbMetrics}
            carrier={carrierWaveMetrics}
            seismic={safeDiagnostics.seismic || { zAxisBuffer: [], valveCrispness: 0, murmurIndex: 0 }}
            hemo={hemoMetrics}
            bpm={hrmData.bpm}
            coherenceScore={spectralMetrics.coherenceScore}
            lastBeatTime={effectiveBeatTime}
            ecgBuffer={ecgBufferRef}
            accBuffer={accBufferRef}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            pacerState={pacerState}
            breathConfig={breathConfig}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            chestRespBpm={chestRespBpm}
            {...commonProps}
          />
        );
      case 'interoception_lab':
        return (
          <InteroceptionLabModule
            key={id}
            bpm={hrmData.bpm}
            lastBeatTime={effectiveBeatTime}
            coherenceScore={spectralMetrics.coherenceScore}
            diagnostics={safeDiagnostics}
            isSimulating={isSimulating || isReplaying}
            pmdEcgActive={safeDiagnostics.pmdEcgActive}
            rrIntervals={hrmData.rrIntervals}
            isConnected={isConnected}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            chestRespBpm={chestRespBpm}
            pacerState={pacerState}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );
      case 'space_weather':
        return (
          <SpaceWeatherModule
            key={id}
            spectral={spectralMetrics}
            alpha={alphaMetrics}
            rmssd={vagalMetrics.rmssd}
            isSimulating={isSimulating || isReplaying}
            isConnected={isConnected}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            rrIntervals={hrmData.rrIntervals}
            lastBeatTime={effectiveBeatTime}
            pacerState={pacerState}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );
      case 'mcg_dipole':
        return (
          <McgDipoleModule
            key={id}
            bpm={hrmData.bpm}
            carrierAmpMv={safeDiagnostics.carrierAmp || carrierWaveMetrics.amplitude_mv || 1.15}
            coherenceScore={spectralMetrics.coherenceScore}
            ecgBuffer={ecgBufferRef}
            accBuffer={accBufferRef}
            respRate={safeDiagnostics.respRate || safeDiagnostics.mechRespRate}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            chestRespBpm={chestRespBpm}
            isAccActive={isAccActive}
            pacerState={pacerState}
            isPacerRunning={isPacerRunning}
            onOpenBreathPacer={handleOpenBreathPacer}
            {...commonProps}
          />
        );
      case 'coherence_memory':
        return (
          <CoherenceMemoryModule
            key={id}
            bpm={hrmData.bpm}
            rmssd={vagalMetrics.rmssd}
            coherenceScore={spectralMetrics.coherenceScore}
            syntropyIndex={syntropyMetrics.syntropyIndex}
            currentCadenceBpm={activePacerCadenceBpm}
            isConnected={isConnected}
            isSimulating={isSimulating || isReplaying}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            pacerState={pacerState}
            isPacerRunning={isPacerRunning}
            onSetPacerRate={setGlobalPacerRate}
            onStopPacer={stopGlobalPacer}
            onOpenBreathPacer={handleOpenBreathPacer}
            chestRespBpm={chestRespBpm}
            rrIntervals={hrmData.rrIntervals}
            lastBeatTime={effectiveBeatTime}
            onApplyRecommendedCadence={(cadence, inhale, exhale) => {
              setResonantFreq(cadence);
              setBreathConfig({ inhale, holdIn: 0, exhale, holdOut: 0 });
            }}
            {...commonProps}
          />
        );
      case 'carrier': return <CarrierWaveModule key={id} metrics={carrierWaveMetrics} pmdEcgActive={safeDiagnostics.pmdEcgActive} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} chestRespBpm={chestRespBpm} isAccActive={isAccActive} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} onOpenPulse={handleOpenPulse} {...commonProps} />;
      case 'zeropoint': return <ZeroPointModule key={id} metrics={zeroPointMetrics} accBuffer={accBufferRef} bentovMetrics={bentovMetrics} pmdEcgActive={safeDiagnostics.pmdEcgActive} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} isAccActive={isAccActive} ecgBuffer={ecgBufferRef} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'tuner': return <PlanetaryTunerModule key={id} metrics={alphaMetrics} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} coherence={spectralMetrics.coherenceScore} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} chestRespBpm={chestRespBpm} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'spectral': return <SpectralCoherenceModule key={id} rrIntervals={hrmData.rrIntervals} metrics={spectralMetrics} recursion={recursionMetrics} visualizerData={visualizerSpectrum} mbdCpl={safeDiagnostics.mbdCpl} tvArPoles={safeDiagnostics.tvArPoles} diagnostics={safeDiagnostics} phiColors={['#ff00ff', '#ffae00', '#0077ff']} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} chestRespBpm={chestRespBpm} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'mayer': return <MayerModule key={id} metrics={mayerMetrics} spectrum={spectrum} waveform={waveform} tvArPoles={safeDiagnostics.tvArPoles} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} chestRespBpm={chestRespBpm} isAccActive={isAccActive} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'vagal_age': return <VagalAgeModule key={id} metrics={vagalMetrics} visuals={vagalVisuals} userAge={userAge} setUserAge={setUserAge} sdnn={safeDiagnostics.sdnn} alpha1={safeDiagnostics.alpha1} alpha1Ready={safeDiagnostics.alpha1Ready} sampEn={safeDiagnostics.sampEn} rrIntervals={hrmData.rrIntervals} respRate={safeDiagnostics.respRate || safeDiagnostics.mechRespRate} hrCorrectedHrv={safeDiagnostics.hrCorrectedHrv} isSimulating={isSimulating || isReplaying} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} chestRespBpm={chestRespBpm} isPacerRunning={isPacerRunning} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'vagal_dynamics': return <VagalDynamicsModule key={id} bpm={hrmData.bpm} rrHistory={hrmData.rrIntervals} lastBeatTime={effectiveBeatTime} resonantFreq={resonantFreq} rmssd={vagalMetrics.rmssd} rmssd30s={safeDiagnostics.rmssd30s} brake={{ dc: safeDiagnostics.decelerationCapacity, ac: safeDiagnostics.accelerationCapacity }} prsaCurve={safeDiagnostics.prsaCurve || []} vagalEfficiency={safeDiagnostics.vagalEfficiency} bivariateAutonomic={safeDiagnostics.bivariateAutonomic} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} isSimulating={isSimulating || isReplaying} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} chestRespBpm={chestRespBpm} isAccActive={isAccActive} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'resonance': return <ResonanceTunerModule key={id} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} diagnostics={safeDiagnostics} onLockFrequency={(freq, exhaleRatio = 0.5) => { setGlobalPacerRate(freq, false, 1 - exhaleRatio); }} audioConfig={audioConfig} setAudioConfig={setAudioConfig} audioEnabled={audioEnabled} toggleAudio={toggleAudio} playChime={playChime} playOceanWave={playOceanWave} stopOceanWaves={stopOceanWaves} isSimulating={isSimulating || isReplaying} isConnected={isConnected} epochRejected={epochRejected} artifactRate={artifactRate} chestRespBpm={chestRespBpm} isAccActive={isAccActive} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'poincare': return <PoincareModule key={id} rrIntervals={hrmData.rrIntervals} sd1={vagalMetrics.sd1} sd2={vagalMetrics.sd2} poincareExtended={safeDiagnostics.poincareExtended} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} isSimulating={isSimulating || isReplaying} pacerState={pacerState} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'polyvagal': return <AutonomicCompassModule key={id} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} rmssd30s={safeDiagnostics.rmssd30s} userAge={userAge} bivariateAutonomic={safeDiagnostics.bivariateAutonomic} highOrderInfo={safeDiagnostics.highOrderInfo} guardrails={safeDiagnostics.dynamicHrvGuardrails} isSimulating={isSimulating || isReplaying} onJumpToModule={handleJumpToModule} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} rrIntervals={hrmData.rrIntervals} lastBeatTime={effectiveBeatTime} chestRespBpm={chestRespBpm} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      case 'resilience': return <ResilienceModule key={id} mse={safeDiagnostics.mse} advancedComplexity={safeDiagnostics.advancedComplexity} cimvaCsd={safeDiagnostics.cimvaCsd} ddfa={safeDiagnostics.ddfa} distEntropy={safeDiagnostics.distEntropy} sampEn={safeDiagnostics.sampEn} cimvaBaseline={cimvaBaseline} onCaptureCimvaBaseline={captureCimvaBaseline} onClearCimvaBaseline={clearCimvaBaseline} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} breathCadenceBpm={resonantFreq} isSimulating={isSimulating || isReplaying} epochRejected={epochRejected} artifactRate={artifactRate} isConnected={isConnected} hasNativeRr={!hrmData.heartRateOnly} lastBeatTime={effectiveBeatTime} rrIntervals={hrmData.rrIntervals} chestRespBpm={chestRespBpm} pacerState={pacerState} breathConfig={breathConfig} isPacerRunning={isPacerRunning} onSetPacerRate={setGlobalPacerRate} onStopPacer={stopGlobalPacer} onOpenBreathPacer={handleOpenBreathPacer} {...commonProps} />;
      
      default: return null;
    }
  };

  const globalLensCtxValue = useMemo(
    () => ({ globalLens, lensVersion, setGlobalLens: handleChangeGlobalLens }),
    [globalLens, lensVersion, handleChangeGlobalLens]
  );

  const focusCtxValue = useMemo(
    () => ({ focusedModuleId, setFocusedModuleId, isDarkMode }),
    [focusedModuleId, isDarkMode]
  );

  return (
    <StyleContext.Provider value={uiConfig}>
      <GlobalLensContext.Provider value={globalLensCtxValue}>
        <ModuleFocusContext.Provider value={focusCtxValue}>
          <div
            data-heart-workspace={activeLayoutId === 'alien_temple' ? undefined : 'true'}
            className={
              activeLayoutId === 'alien_temple'
                ? 'h-[100dvh] w-full overflow-hidden flex flex-col bg-[#02040a]'
                : 'min-h-screen flex flex-col transition-colors duration-300 heart-workspace-shell'
            }
            style={
              activeLayoutId === 'alien_temple'
                ? { backgroundColor: '#02040a', color: uiConfig.textColor }
                : { color: uiConfig.textColor }
            }
          >
            {/* MODULE DOCUMENTATION MODAL */}
            {activeModal && (
              <div
                className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/80"
                onClick={() => setActiveModal(null)}
                ref={guidePopup}
                role="dialog"
                aria-modal="true"
                aria-label="How this works"
              >
                <div
                  data-heart-chrome="true"
                  className={`relative w-full max-w-3xl max-h-[85vh] ${mode.modalBg} border ${mode.modalBorder} rounded-2xl overflow-y-auto flex flex-col shadow-2xl heart-card-elevated`}
                  onClick={e => e.stopPropagation()}
                >
                  <Suspense fallback={<div className="p-8 text-xs font-mono text-slate-400">Loading documentation...</div>}>
                    <ModuleInfo moduleId={activeModal} onClose={() => setActiveModal(null)} theme={theme} mode={mode} />
                  </Suspense>
                </div>
              </div>
            )}

            <CameraSensorCard
              isDarkMode={isDarkMode}
              isIntuitive={globalLens === 'INTUITIVE'}
              onToggleCamera={toggleOpticalGate}
            />

            {/* COMMAND PALETTE (Cmd+K) */}
            <CommandPalette
              isOpen={searchOpen}
              onClose={() => setSearchOpen(false)}
              onNavigate={handleNavigateRoute}
              onToggleCamera={toggleOpticalGate}
              onTogglePulseTap={handleTogglePulseTap}
              onToggleRecordSession={handleToggleRecordSession}
              isRecordingSession={isRecordingSession}
              onJumpToModule={handleJumpToModule}
              onFocusModule={handleFocusModule}
              themeMode={themeMode}
              onToggleDayNight={handleToggleDayNight}
              globalLens={globalLens}
              onChangeGlobalLens={handleChangeGlobalLens}
              onConnectBluetooth={connectBluetooth}
              onToggleSim={handleToggleSim}
              onExportSessionPng={handleExportSessionPng}
              onSelectTheme={handleSelectTheme}
              onOpenThemeGallery={() => {
                setShowStyleEditor(false);
                setShowThemeGallery(true);
              }}
              isSimulating={isSimulating}
              isDarkMode={isDarkMode}
            />

            {/* SINGLE-LAB FOCUS THEATER */}
            <FocusTheaterOverlay
              moduleId={focusedModuleId}
              bpm={hrmData.bpm}
              coherenceScore={spectralMetrics.coherenceScore}
              coherenceReady={
                diagnosticsMetrics.readinessContract
                  ? diagnosticsMetrics.readinessContract.spectralReady
                  : spectralMetrics.totalPower > 0
              }
              rmssd={vagalMetrics.rmssd}
              vagalReady={
                diagnosticsMetrics.readinessContract
                  ? diagnosticsMetrics.readinessContract.cardiacReady
                  : vagalMetrics.state !== 'CALIBRATING'
              }
              themeMode={themeMode}
              onToggleDayNight={handleToggleDayNight}
              onClose={() => setFocusedModuleId(null)}
              isDarkMode={isDarkMode}
            >
              {focusedModuleId ? renderModule(focusedModuleId, 0) : null}
            </FocusTheaterOverlay>

            {/* 20-THEME GALLERY MODAL */}
            <ThemeGalleryModal
              isOpen={showThemeGallery}
              activeThemeId={activeThemeId}
              onSelectTheme={handleSelectTheme}
              onClose={() => setShowThemeGallery(false)}
              onOpenFineTune={() => {
                setShowThemeGallery(false);
                setShowStyleEditor(true);
              }}
              isDarkMode={isDarkMode}
            />

            {/* GLOBAL SWEET-SPOT FINDER WIZARD (Accessible from any tab via Header Breath Pacer) */}
            <SweetSpotWizardModal
              isOpen={showSweetSpotWizard}
              onClose={() => setShowSweetSpotWizard(false)}
              isConnected={isConnected}
              isDarkMode={isDarkMode}
              onSetPacerRate={setGlobalPacerRate}
              onLockWinner={rate => setResonantFreq(rate)}
            />

            {/* STYLE CONSOLE */}
            {showStyleEditor && (
              <StyleEditor
                config={uiConfig}
                onChange={setUiConfig}
                onClose={() => setShowStyleEditor(false)}
                onReset={() => handleSelectTheme(themeMode === 'day' ? DEFAULT_LIGHT_THEME_ID : DEFAULT_DARK_THEME_ID)}
                isDarkMode={isDarkMode}
                themeMode={themeMode}
                onSetThemeMode={handleSetThemeMode}
                activeThemeId={activeThemeId}
                onSelectTheme={handleSelectTheme}
                onOpenThemeGallery={() => {
                  setShowStyleEditor(false);
                  setShowThemeGallery(true);
                }}
              />
            )}

            {/* STICKY MISSION-CONTROL HEADER (hidden in full-bleed Alien Temple void) */}
            {footerTab !== 'alien' && (
            <WorkspaceHeader
              activeTab={footerTab}
              onSelectTab={handleSelectFooterTab}
              isConnected={isConnected}
              isConnecting={isConnecting}
              btState={btState}
              onConnectBluetooth={connectBluetooth}
              onCancelConnect={cancelBluetoothConnect}
              onDisconnect={() => {
                setIsConnected(false);
                setIsSimulating(false);
                resetSession();
              }}
              isCameraActive={isOpticalGateActive}
              onToggleCamera={toggleOpticalGate}
              isPulseTapMode={isPulseTapMode}
              onTogglePulseTap={handleTogglePulseTap}
              pulseTapBpm={isPulseTapMode ? pulseTapBpm : null}
              isSimulating={isSimulating}
              isReplaying={isReplaying}
              isHrStale={isHrStale}
              simPreset={simPreset}
              onSelectSimPreset={setSimPreset}
              onToggleSim={handleToggleSim}
              bpm={hrmData.bpm}
              coherenceScore={spectralMetrics.coherenceScore}
              coherenceReady={
                diagnosticsMetrics.readinessContract
                  ? diagnosticsMetrics.readinessContract.spectralReady
                  : spectralMetrics.totalPower > 0
              }
              globalLens={globalLens}
              onChangeGlobalLens={handleChangeGlobalLens}
              themeMode={themeMode}
              onToggleDayNight={handleToggleDayNight}
              railOpen={railOpen}
              onToggleRail={() => setRailOpen(o => !o)}
              onCloseStyleEditor={() => setShowStyleEditor(false)}
              activeThemeId={activeThemeId}
              primaryColor={uiConfig.primaryColor}
              isDarkMode={isDarkMode}
              breathConfig={breathConfig}
              isPacerRunning={isPacerRunning}
              cycleStartMsRef={cycleStartRef}
              onTogglePacer={togglePacer}
              onSetPacerRate={setGlobalPacerRate}
              onUpdateBreathConfig={handleUpdateBreathConfig}
              audioEnabled={audioEnabled}
              onToggleAudio={toggleAudio}
              onEnableAudio={handleEnableBreathAudio}
              audioConfig={audioConfig}
              onUpdateAudioConfig={patch => setAudioConfig(prev => ({ ...prev, ...patch }))}
              sessionDurationSec={sessionDurationSec}
              onSelectSessionDuration={handleSelectSessionDuration}
              protocolRemainingSec={protocolRemainingSec}
              sessionElapsedSec={sessionElapsedSec}
              onFinishSession={finishCurrentSession}
              palmHapticsEnabled={palmHapticsEnabled}
              onTogglePalmHaptics={() => palmHaptics.setEnabled(!palmHapticsEnabled)}
              onOpenSweetSpot={() => setShowSweetSpotWizard(true)}
              onOpenBreathStudio={() => handleOpenSuite('resonance_suite', 'pacer')}
              onStartProgramSession={startProgramSession}
              sessionStrip={<SessionStrip {...sessionStripProps} />}
            />
            )}

            {/* Full-bleed worlds have no header, so the same strip floats as a compact pill. */}
            {footerTab === 'alien' && (
              <div
                className="fixed left-1/2 -translate-x-1/2 z-[40] pointer-events-none"
                style={{ top: 'calc(env(safe-area-inset-top, 0px) + 60px)' }}
              >
                <SessionStrip {...sessionStripProps} variant="floating" />
              </div>
            )}

            {/* SPLIT WORKSPACE SHELL: FULL-BLEED ALIEN TEMPLE OR 5-TAB APP SHELL */}
            <div className={footerTab === 'alien' ? 'fixed inset-0 z-30 w-full h-[100dvh] overflow-hidden flex bg-[#02040a]' : 'w-full max-w-[1600px] mx-auto flex flex-1 min-h-0'}>
              {footerTab !== 'alien' && (
              <InstrumentRail
                isOpen={railOpen}
                onCloseMobile={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setRailOpen(false);
                  }
                }}
                onJumpToModule={handleJumpToModule}
                currentSuiteId={footerTab === 'lab' ? selectedLabSuiteId : null}
                currentInstrumentId={
                  footerTab === 'lab' && selectedLabSuiteId && selectedLabSuiteId !== 'holistic_dashboard'
                    ? suiteActiveTabs[selectedLabSuiteId]
                    : null
                }
                globalLens={globalLens}
                primaryColor={uiConfig.primaryColor}
                isDarkMode={isDarkMode}
              />
              )}

              {footerTab === 'alien' ? (
                <div className="flex-1 min-w-0 h-[100dvh] overflow-hidden bg-[#02040a]">
                  <Suspense
                    fallback={
                      <div className="w-full h-[100dvh] bg-[#02040a] flex items-center justify-center">
                        <div className="w-8 h-8 rounded-full border border-amber-300/35 border-t-amber-300 animate-spin" />
                      </div>
                    }
                  >
                    <AlienTempleStage
                      bpm={hrmData.bpm}
                      rrIntervals={hrmData.rrIntervals}
                      lastBeatTime={
                        diagnosticsMetrics.pmdEcgActive && (latestRPeak?.time || lastPmdRPeakMsRef.current) > 0
                          ? (latestRPeak?.time || lastPmdRPeakMsRef.current)
                          : hrmData.timestamp
                      }
                      waveform={EMPTY_WAVEFORM}
                      spectrum={spectrum}
                      rawEcg={EMPTY_RAW_ECG}
                      diagnostics={diagnosticsMetrics}
                      vagal={vagalMetrics}
                      spectral={spectralMetrics}
                      mayer={mayerMetrics}
                      syntropy={syntropyMetrics}
                      lorenz={lorenzMetrics}
                      harmonics={harmonicMetrics}
                      voiceMetrics={voiceMetrics}
                      resonantFreq={resonantFreq}
                      pacerState={pacerState}
                      breathConfig={breathConfig}
                      isPacerRunning={isPacerRunning}
                      onSetPacerRate={setGlobalPacerRate}
                      onStopPacer={stopGlobalPacer}
                      onOpenModuleInTheater={handleFocusModule}
                      onSwitchToLabWorkspace={handleSwitchToLabWorkspace}
                      onActiveChamberChange={setActiveAlienChamber}
                      chestRespBpm={diagnosticsMetrics.respRate}
                      isConnected={isConnected}
                      isSimulating={isSimulating || isReplaying}
                      onToggleSim={handleToggleSim}
                      onConnectBluetooth={handleConnectBluetooth}
                      onCancelConnect={cancelBluetoothConnect}
                      btError={error}
                      isConnecting={isConnecting}
                      onDismissBtError={() => {
                        setError(null);
                        setBtNeedsNewTab(false);
                      }}
                    />
                  </Suspense>
                </div>
              ) : (
              <div className="flex-1 min-w-0 px-3 sm:px-4 lg:px-8 py-3 sm:py-5 pb-24">
                {/* BLUETOOTH / SYSTEM NOTIFICATION */}
                {error && (() => {
                  const isNotice = isConnected || isConnecting || btState === 'reconnecting';
                  return (
                    <div
                      className={`mb-5 px-4 py-3 rounded-xl text-xs flex flex-wrap items-center justify-between gap-3 border ${
                        isNotice
                          ? isDarkMode
                            ? 'bg-amber-950/30 border-amber-500/35 text-amber-200'
                            : 'bg-amber-50 border-amber-300 text-amber-900'
                          : isDarkMode
                            ? 'bg-rose-950/30 border-rose-500/35 text-rose-200'
                            : 'bg-rose-50 border-rose-300 text-rose-900'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <ShieldAlert
                          size={16}
                          className={`${
                            isNotice
                              ? isDarkMode ? 'text-amber-400' : 'text-amber-600'
                              : isDarkMode ? 'text-rose-400' : 'text-rose-600'
                          } shrink-0`}
                        />
                        <span>{error}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {btNeedsNewTab && typeof window !== 'undefined' && (
                          <a
                            href={window.location.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                              isDarkMode
                                ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                                : 'border-cyan-600/40 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                            }`}
                          >
                            Open in New Tab
                          </a>
                        )}
                        {btState === 'failed' && deviceRef.current && !isConnecting && (
                          <button
                            type="button"
                            onClick={retryLastBluetoothDevice}
                            className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                              isDarkMode
                                ? 'border-rose-400/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25'
                                : 'border-rose-400/60 bg-rose-100 text-rose-900 hover:bg-rose-200'
                            }`}
                          >
                            Retry Strap
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setBtNeedsNewTab(false);
                          }}
                          className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg ${
                            isNotice
                              ? isDarkMode ? 'text-amber-400 hover:text-amber-200' : 'text-amber-700 hover:text-amber-900'
                              : isDarkMode ? 'text-rose-400 hover:text-rose-200' : 'text-rose-700 hover:text-rose-900'
                          }`}
                          aria-label="Dismiss notice"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* ACTIVE 5-TAB DESTINATION VIEW */}
                <main className="w-full min-w-0">
                  {footerTab === 'home' && focusedModuleId !== 'holistic_dashboard' && (
                    renderModule('holistic_dashboard', 0)
                  )}

                  {footerTab === 'lab' && (
                    <LabHubView
                      selectedSuiteId={selectedLabSuiteId}
                      onSelectSuite={(suiteId) => {
                        setSelectedLabSuiteId(suiteId);
                        if (suiteId) {
                          setPoweredModules(prev => ({ ...prev, [suiteId]: true }));
                          setMinimizedModules(prev => ({ ...prev, [suiteId]: false }));
                          setModuleOrder(prev => (prev.includes(suiteId) ? prev : [suiteId, ...prev]));
                        }
                        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
                      }}
                      labSubView={labSubView}
                      onChangeLabSubView={(v) => {
                        setSelectedLabSuiteId(null);
                        setLabSubView(v);
                        if (v === 'all44') {
                          setActiveLayoutId('grand_unification');
                        } else {
                          setActiveLayoutId('consolidated_observatory');
                        }
                      }}
                      globalLens={globalLens}
                      isDarkMode={isDarkMode}
                      primaryColor={uiConfig.primaryColor}
                      onOpenSearch={() => setSearchOpen(true)}
                      gridMode={gridMode}
                      onToggleGridMode={() => setGridMode(m => (m === 'bento' ? 'stack' : 'bento'))}
                      activeModuleIds={moduleOrder}
                      suiteMetrics={{
                        master_vagal_hub: vagalMetrics.rmssd > 0 ? `${Math.round(vagalMetrics.rmssd)} ms` : undefined,
                        resonance_suite: `${Math.round(spectralMetrics.coherenceScore || 0)}%`,
                        clinical_ecg_suite: hrmData.bpm > 0 ? `${Math.round(hrmData.bpm)} bpm` : undefined
                      }}
                      renderSuite={(suiteId) =>
                        focusedModuleId === suiteId ? null : renderModule(suiteId, 0)
                      }
                      renderAll44={() => (
                        <div
                          className={
                            gridMode === 'bento'
                              ? 'grid grid-cols-1 xl:grid-cols-2 items-stretch'
                              : 'flex flex-col w-full'
                          }
                          style={{ gap: `${uiConfig.gap}px` }}
                        >
                          {moduleOrder.map((slotId, idx) => {
                            // A shared door keeps one place on the page, whichever view it shows
                            const door = doorOf(slotId);
                            if (door && door.id !== slotId) return null;
                            const id = door ? doorViews[door.id] ?? door.id : slotId;
                            if (focusedModuleId === id) return null;
                            const meta = MODULE_MAP[id];
                            const isWide = !meta || meta.span === 'wide';
                            return (
                              <div
                                key={slotId}
                                id={`module-slot-${id}`}
                                style={{ scrollMarginTop: 'calc(var(--shell-header-h, 58px) + 68px)' }}
                                className={`relative min-w-0 ${gridMode === 'bento' && isWide ? 'xl:col-span-2' : ''}`}
                              >
                                {door && (
                                  <DoorViewSwitch
                                    door={door}
                                    activeId={id}
                                    onSelect={viewId => setDoorViews(prev => ({ ...prev, [door.id]: viewId }))}
                                    isDarkMode={isDarkMode}
                                    className="mb-2"
                                  />
                                )}
                                {renderModule(id, idx)}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      onJumpToChapterModule={(firstId) => {
                        const door = doorOf(firstId);
                        const shownId = door ? doorViews[door.id] ?? door.id : firstId;
                        setMinimizedModules(prev => ({ ...prev, [shownId]: false }));
                        setPoweredModules(prev => ({ ...prev, [shownId]: true }));
                        window.requestAnimationFrame(() => {
                          const el = document.getElementById(`module-slot-${shownId}`);
                          el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        });
                      }}
                    />
                  )}

                  {footerTab === 'journey' && (
                    <JourneyHubView
                      section={journeySection}
                      onChangeSection={setJourneySection}
                      calmJournal={calmJournal}
                      onUndoEntry={handleUndoEntry}
                      onOpenSweetSpot={() => setShowSweetSpotWizard(true)}
                      onOpenCoherenceMemory={() => handleOpenSuite('dyadic_memory_suite', 'coherence_memory')}
                      onOpenInstrument={handleJumpToModule}
                      onExportSessionPng={handleExportSessionPng}
                      isPacerRunning={isPacerRunning}
                      onStartProgramSession={handleStartProgramFromJourney}
                      isConnected={isConnected}
                      isSimulating={isSimulating}
                      isRecordingSession={isRecordingSession}
                      recordingElapsedSec={recordingElapsedSec}
                      onToggleRecordSession={handleToggleRecordSession}
                      hasLoadedRecording={Boolean(loadedRecording)}
                      isReplaying={isReplaying}
                      onToggleReplay={handleToggleReplay}
                      onLoadRecordingFile={handleLoadRecordingFile}
                      onReplayRecording={handleReplayStored}
                      onSaveRecordingReport={handleSaveStoredReport}
                      onSaveRecordingEdf={handleSaveStoredEdf}
                      onSaveRecordingFile={handleSaveStoredFile}
                      globalLens={globalLens}
                      primaryColor={uiConfig.primaryColor}
                      isDarkMode={isDarkMode}
                    />
                  )}

                  {footerTab === 'you' && (
                    <YouHubView
                      section={youSection}
                      onChangeSection={setYouSection}
                      activeThemeId={activeThemeId}
                      onSelectTheme={handleSelectTheme}
                      onOpenThemeGallery={() => {
                        setShowStyleEditor(false);
                        setShowThemeGallery(true);
                      }}
                      onToggleStyleEditor={toggleStyleEditor}
                      globalLens={globalLens}
                      palmHapticsEnabled={palmHapticsEnabled}
                      onTogglePalmHaptics={() => palmHaptics.setEnabled(!palmHapticsEnabled)}
                      onOpenGuide={() => openModuleInfo('info')}
                      primaryColor={uiConfig.primaryColor}
                      isDarkMode={isDarkMode}
                    />
                  )}
                </main>

                {/* CREDIBLE SCIENTIFIC DISCLOSURE FOOTER */}
                <footer className={`mt-8 sm:mt-14 pt-5 sm:pt-6 border-t flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-500 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
                  <div className="font-mono">
                    The HeART App · Polar H10 (130 Hz ECG / 200 Hz ACC) & BLE HRM · 100% Local Private Storage · {typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : 'local'}
                  </div>
                </footer>
              </div>
              )}
            </div>

            {footerTab !== 'alien' && (
              <AppFooterNav
                activeTab={footerTab}
                onSelectTab={handleSelectFooterTab}
                primaryColor={uiConfig.primaryColor}
                isDarkMode={isDarkMode}
              />
            )}
            <SessionEndingSheet isDarkMode={isDarkMode} isAlien={footerTab === 'alien'} onOpenSummary={handleSeeCompletedSummary} onUndoEntry={handleUndoEntry} />
            {/* Heart circle: shares this device's beats once a circle is joined, and answers invite links */}
            <CircleBridge hrmData={hrmData} coherenceScore={spectralMetrics.coherenceScore} isDemo={isSimulating || isReplaying} isConnected={isConnected} isDarkMode={isDarkMode} onOpenTwoHeartSync={() => handleOpenSuite('dyadic_memory_suite', 'dyadic_sync')} />
          </div>
        </ModuleFocusContext.Provider>
      </GlobalLensContext.Provider>
    </StyleContext.Provider>
  );
};
