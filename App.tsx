
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { 
  ChakraType, HRMData, TuningSystem, VoiceMetrics, 
  BreathPhase, BellType, SimPreset, BreathAudioConfig
} from './types';
import { BioSimEngine } from './services/simulationEngine';
import { OpticalGate } from './services/opticalGate';
import { sanitizeHeartRate } from './services/dataSanitizer';
import {
  PolarPmdStats,
  POLAR_PMD_SERVICE,
  BLE_BATTERY_SERVICE
} from './services/polarPmd';
import { HeartLink, HeartLinkState } from './services/heartLink';
import {
  computeCircadianBaselines,
  computeOptimalResonance,
  getCircadianBucket,
  loadCoherenceSessions
} from './services/coherenceMemory';
import { exportSessionSummaryPng } from './services/sessionCardExporter';
import { sensoryCueEngine, SensoryCueConfig } from './services/sensoryCueEngine';
import { heartbeatAudioEngine } from './services/heartbeatAudioEngine';
import { moduleAudioEngine } from './services/moduleAudioEngine';
import { breathAudioEngine } from './services/breathAudioEngine';
import { createAudioContext } from './services/audioArbiter';

// THE NEW ENGINE
import { useBioEngine } from './hooks/useBioEngine';
import { ModuleShield } from './components/system/ModuleShield';
import { StyleEditor, UIConfig, DEFAULT_UI_CONFIG, DAY_UI_CONFIG, StyleContext, UIPreset, FACTORY_PRESETS } from './components/system/StyleEditor';
import { GlobalLensContext, ScienceLens } from './components/shared/DualLensCard';
import { ModuleFocusContext } from './components/ModuleWrapper';
import { MODULE_MAP, WORKSPACE_PRESETS } from './config/moduleCatalog';
import { WorkspaceHeader } from './components/shell/WorkspaceHeader';
import { InstrumentRail } from './components/shell/InstrumentRail';
import { CommandPalette } from './components/shell/CommandPalette';
import { FocusTheaterOverlay } from './components/shell/FocusTheaterOverlay';
import { BreathPacerDockPill } from './components/shared/BreathPacerDockPill';

// Frontier Flagships (Batch 2 — Oschman 2015 Dual-Lens + 3D WebGL)
import { HvmbHeartModule } from './components/modules/HvmbHeartModule';
import { PreStimulusLabModule } from './components/modules/PreStimulusLabModule';
import { SyntropyWaveModule } from './components/modules/SyntropyWaveModule';
import { HeartDnaCouplerModule } from './components/modules/HeartDnaCouplerModule';

// Phase 2 Frontier & Eyes-Closed Modules (Batches 7–10)
import { BentovStandingWaveModule } from './components/modules/BentovStandingWaveModule';
import { TimeDilationModule } from './components/modules/TimeDilationModule';
import { DyadicSyncModule } from './components/modules/DyadicSyncModule';
import { BioinfoCarrierModule } from './components/modules/BioinfoCarrierModule';
import { InteroceptionLabModule } from './components/modules/InteroceptionLabModule';
import { SpaceWeatherModule } from './components/modules/SpaceWeatherModule';
import { McgDipoleModule } from './components/modules/McgDipoleModule';
import { CoherenceMemoryModule } from './components/modules/CoherenceMemoryModule';

// Core & Clinical Modules
import { EcgModule } from './components/modules/EcgModule';
import { PulseModule } from './components/modules/PulseModule';
import { PlanetaryTunerModule } from './components/modules/PlanetaryTunerModule';
import { SpectralCoherenceModule } from './components/modules/SpectralCoherenceModule';
import { MayerModule } from './components/modules/MayerModule';
import { VagalAgeModule } from './components/modules/VagalAgeModule'; 
import { VagalDynamicsModule } from './components/modules/VagalDynamicsModule'; 
import { BreathStudioModule } from './components/modules/BreathStudioModule';
import { CarrierWaveModule } from './components/modules/CarrierWaveModule';
import { ZeroPointModule } from './components/modules/ZeroPointModule';
import { DistributionTopologyModule } from './components/modules/DistributionTopologyModule';
import { DiagnosticsModule } from './components/modules/DiagnosticsModule';
import { LorenzModule } from './components/modules/LorenzModule'; 
import { HarmonicsModule } from './components/modules/HarmonicsModule';
import { PoincareModule } from './components/modules/PoincareModule'; 
import { ResonanceTunerModule } from './components/modules/ResonanceTunerModule';
import { AutonomicCompassModule } from './components/modules/AutonomicCompassModule'; 
import { VascularTransitModule } from './components/modules/VascularTransitModule';
import { ResilienceModule } from './components/modules/ResilienceModule'; 

// Kinetic & Biomechanical Modules
import { SparkThudModule } from './components/modules/SparkThudModule';
import { BiomechanicalFieldModule } from './components/modules/BiomechanicalFieldModule';

// Electrophysiology & Hemodynamics
import { SeismicModule } from './components/modules/SeismicModule';
import { CardioPulmonaryLockModule } from './components/modules/CardioPulmonaryLockModule';
import { AlternansModule } from './components/modules/AlternansModule';
import { HysteresisModule } from './components/modules/HysteresisModule';
import { SonicMirrorModule } from './components/modules/SonicMirrorModule';
import { TelemetryModule } from './components/modules/TelemetryModule';

// Complexity & Phase Topology
import { ChronoStrataModule } from './components/modules/ChronoStrataModule';
import { NeuroCapacitanceModule } from './components/modules/NeuroCapacitanceModule';
import { FragmentationLensModule } from './components/modules/FragmentationLensModule';
import { CardiacLoopModule } from './components/modules/CardiacLoopModule';
import { RecurrenceModule } from './components/modules/RecurrenceModule';

import { ModuleInfo } from './components/info/ModuleInfo';

import {
  ShieldAlert, Play, Square, Maximize2, X, Headphones, Search, Moon, Sun, MessageSquare, Volume2, VolumeX
} from 'lucide-react';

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
  // UI State
  const [userAge, setUserAge] = useState(30);
  const [tuningSystem, setTuningSystem] = useState<TuningSystem>('JUST_INTONATION');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [btState, setBtState] = useState<HeartLinkState>('idle');
  const [btNeedsNewTab, setBtNeedsNewTab] = useState(false);
  const [isPolar, setIsPolar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // UI Config (Style Editor)
  // --- PERSISTENCE LOGIC START ---
  const [uiConfig, setUiConfig] = useState<UIConfig>(() => {
    try {
        const defaultId = localStorage.getItem('ui_default_id');
        if (defaultId) {
             // 1. Check Custom
             const savedPresets = localStorage.getItem('ui_presets');
             if (savedPresets) {
                 const parsed = JSON.parse(savedPresets) as UIPreset[];
                 const found = parsed.find(p => p.id === defaultId);
                 if (found) return found.config;
             }
             // 2. Check Factory
             const factory = FACTORY_PRESETS.find(p => p.id === defaultId);
             if (factory) return factory.config;
        }
        const savedTheme = localStorage.getItem('heart_theme_mode');
        if (savedTheme === 'day') return DAY_UI_CONFIG;
        if (savedTheme === 'night') return DEFAULT_UI_CONFIG;
    } catch (e) {
        console.error("Failed to load UI Config", e);
    }
    return DEFAULT_UI_CONFIG;
  });
  // --- PERSISTENCE LOGIC END ---

  const lastDarkConfigRef = useRef<UIConfig>(
    getLuminance(uiConfig.appBgColor) < 0.5 ? uiConfig : DEFAULT_UI_CONFIG
  );
  const lastLightConfigRef = useRef<UIConfig>(
    getLuminance(uiConfig.appBgColor) >= 0.5 ? uiConfig : DAY_UI_CONFIG
  );

  // Day/Night Mode derived from active theme canvas luminance
  const isDarkMode = useMemo(() => {
      return getLuminance(uiConfig.appBgColor) < 0.5;
  }, [uiConfig.appBgColor]);

  const themeMode: 'day' | 'night' = isDarkMode ? 'night' : 'day';

  const handleSetThemeMode = useCallback((nextMode: 'day' | 'night') => {
    try {
      localStorage.setItem('heart_theme_mode', nextMode);
    } catch { /* ignore */ }
    setUiConfig(prev => {
      const prevIsDark = getLuminance(prev.appBgColor) < 0.5;
      if (prevIsDark) {
        lastDarkConfigRef.current = prev;
      } else {
        lastLightConfigRef.current = prev;
      }
      const target = nextMode === 'day' ? lastLightConfigRef.current : lastDarkConfigRef.current;
      return {
        ...target,
        borderRadius: prev.borderRadius,
        padding: prev.padding,
        gap: prev.gap,
        fontTheme: prev.fontTheme,
        zenMode: prev.zenMode,
        texture: prev.texture,
        textureOpacity: prev.textureOpacity,
        animationSpeed: prev.animationSpeed
      };
    });
  }, []);

  const handleToggleDayNight = useCallback(() => {
    handleSetThemeMode(themeMode === 'night' ? 'day' : 'night');
  }, [handleSetThemeMode, themeMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.backgroundColor = uiConfig.appBgColor;
    document.documentElement.style.color = uiConfig.textColor;
    document.documentElement.style.colorScheme = isDarkMode ? 'dark' : 'light';
    document.body.style.backgroundColor = uiConfig.appBgColor;
    document.body.style.color = uiConfig.textColor;
  }, [isDarkMode, uiConfig.appBgColor, uiConfig.textColor]);

  const [showStyleEditor, setShowStyleEditor] = useState(false);

  // Simulation State — auto-starts in gentle Resonance Flow so instruments are alive on frame 1
  const [isSimulating, setIsSimulating] = useState(true);
  const [simPreset, setSimPreset] = useState<SimPreset>('RESONANCE_FLOW');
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
  const [breathConfig, setBreathConfig] = useState({ inhale: 5.0, holdIn: 0.0, exhale: 5.0, holdOut: 0.0 });
  const [pacerState, setPacerState] = useState({ phase: 'Inhale' as BreathPhase, progress: 0, timeLeft: 5.0, totalProgress: 0 });
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [isPacerDocked, setIsPacerDocked] = useState(false);
  const [showAudioSettings, setShowAudioSettings] = useState(false);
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

  // Workspace Shell & Layout State (Phase A + B)
  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [activeLayoutId, setActiveLayoutId] = useState<string>('flagship_showcase');
  const [poweredModules, setPoweredModules] = useState<Record<string, boolean>>({});
  const [minimizedModules, setMinimizedModules] = useState<Record<string, boolean>>({});
  const [moduleOrder, setModuleOrder] = useState<string[]>([]);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [globalLens, setGlobalLensState] = useState<ScienceLens>('CLASSICAL');
  const [lensVersion, setLensVersion] = useState<number>(0);
  const [gridMode, setGridMode] = useState<'bento' | 'stack'>('stack');
  const [railOpen, setRailOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [focusedModuleId, setFocusedModuleId] = useState<string | null>(null);
  const [showIntroBanner, setShowIntroBanner] = useState<boolean>(true);
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);

  const handleChangeGlobalLens = useCallback((lens: ScienceLens) => {
    setGlobalLensState(lens);
    setLensVersion(v => v + 1);
  }, []);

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
      somaticMetrics,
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
      mlConfidence,
      oracleMetrics,
      hysteresisHistory,
      
      rrBufferRef,
      rawEcgBufferRef,
      ecgBufferRef,
      accBufferRef,
      
      resetEngine,
      processOpticalSample,
      processEcgBatch,
      notifyBeat,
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
      voiceMetrics,
      poweredModules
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

  const mode = useMemo(() => ({
      card: isDarkMode ? 'bg-[#0b0e14]/80' : 'bg-white/95',
      text: isDarkMode ? 'text-slate-100' : 'text-slate-900',
      heading: isDarkMode ? 'text-slate-100' : 'text-slate-900',
      subtext: isDarkMode ? 'text-slate-400' : 'text-slate-600',
      muted: isDarkMode ? 'text-slate-500' : 'text-slate-500',
      iconBg: isDarkMode ? 'bg-white/5' : 'bg-slate-100',
      modalBg: isDarkMode ? 'bg-slate-950' : 'bg-white',
      modalBorder: isDarkMode ? 'border-white/10' : 'border-slate-200',
      dockBar: isDarkMode ? 'bg-slate-900/90 border-t border-slate-800' : 'bg-white/95 border-t border-slate-200',
      bg: isDarkMode ? 'bg-[#020617]' : 'bg-slate-50'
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

  const handleJumpToModule = useCallback((id: string) => {
      setFocusedModuleId(null);
      setPoweredModules(prev => ({ ...prev, [id]: true }));
      setMinimizedModules(prev => ({ ...prev, [id]: false }));
      setModuleOrder(prev => (prev.includes(id) ? prev : [id, ...prev]));
      window.requestAnimationFrame(() => {
          window.setTimeout(() => {
              const el = document.getElementById(`module-${id}`);
              el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 40);
      });
  }, []);

  const handleFocusModule = useCallback((id: string) => {
      setPoweredModules(prev => ({ ...prev, [id]: true }));
      setMinimizedModules(prev => ({ ...prev, [id]: false }));
      setFocusedModuleId(id);
  }, []);

  const toggleMinimize = useCallback((id: string) => {
      setMinimizedModules(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const togglePower = useCallback((id: string) => {
      setPoweredModules(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const isModulePowered = useCallback((id: string) => {
      return poweredModules[id] !== false; 
  }, [poweredModules]);

  const openModuleInfo = useCallback((id: string) => {
      setActiveModal(id);
  }, []);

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

  // --- SIMULATOR (True R-Peak Detection @ ~1Hz beat emission, 50Hz waveform sampling) ---
  useEffect(() => {
      if (!isSimulating) {
          simulatorRef.current = null;
          return;
      }

      if (!simulatorRef.current) simulatorRef.current = new BioSimEngine(130, simPreset);
      let prevPhase = -Math.PI;
      let lastBeatMs = 0;
      let ecgPendingBatch: { v: number; t: number }[] = [];

      const interval = setInterval(() => {
          const packet = simulatorRef.current?.nextSample(0.02);
          if (!packet) return;

          const now = Date.now();

          // Stream high-rate ECG, ACC, and PPG into buffers/worker (amortized chunk trim avoids O(N) shift per tick)
          rawEcgBufferRef.current.push(packet.voltage);
          if (rawEcgBufferRef.current.length > 600) {
              rawEcgBufferRef.current.splice(0, rawEcgBufferRef.current.length - 500);
          }

          ecgBufferRef.current.push({ i: now, v: packet.voltage });
          if (ecgBufferRef.current.length > 600) {
              ecgBufferRef.current.splice(0, ecgBufferRef.current.length - 500);
          }

          ecgPendingBatch.push({ v: packet.voltage, t: now });
          if (ecgPendingBatch.length >= 5) {
              processEcgBatch(ecgPendingBatch);
              ecgPendingBatch = [];
          }

          accBufferRef.current.push({ t: now, x: packet.acc.x, y: packet.acc.y, z: packet.acc.z });
          if (accBufferRef.current.length > 600) {
              accBufferRef.current.splice(0, accBufferRef.current.length - 500);
          }

          processOpticalSample(packet.ppg.val, now, packet.ppg.redness);

          // Detect genuine McSharry-Clifford R-peak crossing at theta = 0 (excluding -PI wrap)
          const crossedRPeak = prevPhase <= 0 && prevPhase > -1.5 && packet.phase > 0;
          prevPhase = packet.phase;

          if (crossedRPeak) {
              if (ecgPendingBatch.length > 0) {
                  processEcgBatch(ecgPendingBatch);
                  ecgPendingBatch = [];
              }
              const rrMs = lastBeatMs > 0 ? Math.max(300, Math.min(2000, now - lastBeatMs)) : 60000 / packet.bpm;
              lastBeatMs = now;

              const liveBpm = Math.round(60000 / rrMs);
              notifyBeat(now, packet.voltage);
              heartbeatAudioEngine.triggerLiveBeats([rrMs], liveBpm);

              setHrmData(prev => {
                  const nextRRs = [...prev.rrIntervals, rrMs].slice(-500);
                  rrBufferRef.current = nextRRs;
                  return {
                      bpm: liveBpm,
                      rrIntervals: nextRRs,
                      timestamp: now
                  };
              });
          }
      }, 20);

      return () => {
          clearInterval(interval);
          if (ecgPendingBatch.length > 0) processEcgBatch(ecgPendingBatch);
      };
  }, [isSimulating, processOpticalSample, processEcgBatch, notifyBeat, rawEcgBufferRef, ecgBufferRef, accBufferRef, rrBufferRef]);

  // --- BLUETOOTH ---
  const hasNativeRrRef = useRef(false);
  const bleSessionStartedRef = useRef(false);

  const handleHrUpdate = useCallback((event: any) => {
      const value = event.target.value;
      const now = Date.now();
      const cleanData = sanitizeHeartRate(value, now);
      if (cleanData) {
          if (cleanData.rrFlagPresent) hasNativeRrRef.current = true;
          const addedRRs =
              cleanData.rrIntervals.length > 0
                  ? cleanData.rrIntervals
                  : !hasNativeRrRef.current && cleanData.bpm > 0
                    ? [Math.round(60000 / cleanData.bpm)]
                    : [];
          notifyBeat(cleanData.timestamp, 1.0);
          if (addedRRs.length > 0) {
              heartbeatAudioEngine.triggerLiveBeats(addedRRs, cleanData.bpm);
          }
          setHrmData(prev => {
              const newRRs = addedRRs.length > 0
                  ? [...prev.rrIntervals, ...addedRRs].slice(-500)
                  : prev.rrIntervals;
              rrBufferRef.current = newRRs;
              return {
                  bpm: cleanData.bpm,
                  rrIntervals: newRRs,
                  timestamp: cleanData.timestamp
              };
          });
      }
  }, [notifyBeat, rrBufferRef]);

  // One HeartLink owns the strap for the life of the app. It runs a single
  // connection loop, serializes every GATT operation and attaches the
  // disconnect listener once, so retries can never overlap. Callbacks go
  // through a ref because their identities change when the bio engine
  // switches worker -> main-thread mode.
  const linkHandlersRef = useRef({ handleHrUpdate, processEcgBatch, resetEngine });
  linkHandlersRef.current = { handleHrUpdate, processEcgBatch, resetEngine };
  const heartLinkRef = useRef<HeartLink | null>(null);
  const connectingRef = useRef(false);

  const getHeartLink = useCallback((): HeartLink => {
      if (heartLinkRef.current) return heartLinkRef.current;
      heartLinkRef.current = new HeartLink({
          onHeartRate: event => linkHandlersRef.current.handleHrUpdate(event),
          // Polar H10 PMD: 130 Hz raw ECG
          onEcgBatch: samples => {
              for (let i = 0; i < samples.length; i++) {
                  const s = samples[i];
                  rawEcgBufferRef.current.push(s.v);
                  ecgBufferRef.current.push({ i: s.t, v: s.v });
              }
              if (rawEcgBufferRef.current.length > 650) {
                  rawEcgBufferRef.current.splice(0, rawEcgBufferRef.current.length - 650);
              }
              if (ecgBufferRef.current.length > 650) {
                  ecgBufferRef.current.splice(0, ecgBufferRef.current.length - 650);
              }
              linkHandlersRef.current.processEcgBatch(samples);
          },
          // Polar H10 PMD: 200 Hz 3-axis ACC
          onAccBatch: samples => {
              for (let i = 0; i < samples.length; i++) {
                  accBufferRef.current.push(samples[i]);
              }
              // Keep 900 samples (4.5s @ 200 Hz Polar H10) so Bentov 4.0s narrowband DFT has full resolution
              if (accBufferRef.current.length > 900) {
                  accBufferRef.current.splice(0, accBufferRef.current.length - 900);
              }
          },
          onPmdStats: stats => {
              setPmdStats(stats);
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
                  if (/polar/i.test(status.deviceName)) setIsPolar(true);
              } else {
                  setIsPolar(false);
                  if (status.state === 'idle') {
                      bleSessionStartedRef.current = false;
                      hasNativeRrRef.current = false;
                  }
              }
              setError(status.message);
          }
      });
      return heartLinkRef.current;
  }, [rawEcgBufferRef, ecgBufferRef, accBufferRef]);

  const disconnectBluetooth = useCallback(() => {
      heartLinkRef.current?.disconnect();
      deviceRef.current = null;
      bleSessionStartedRef.current = false;
      hasNativeRrRef.current = false;
      setPmdStats(null);
      setIsConnected(false);
      setBtState('idle');
      setBtNeedsNewTab(false);
      setIsPolar(false);
      setError(null);
  }, []);

  // Unmount only (disconnectBluetooth is stable).
  useEffect(() => {
      return () => {
          disconnectBluetooth();
          if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
              audioCtxRef.current.close().catch(() => {});
          }
      };
  }, [disconnectBluetooth]);

  const connectBluetooth = async () => {
      if (connectingRef.current) return;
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
              throw new Error("Web Bluetooth is not supported in this browser. Open this app in Chrome or Edge on desktop or Android.");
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
              // Closing the device chooser throws NotFoundError (localized across browser languages).
              if (pickErr?.name === 'NotFoundError') {
                  console.info('[Bluetooth] Device chooser cancelled');
                  return;
              }
              if (pickErr?.name === 'SecurityError' || /permissions policy|disallowed/i.test(pickErr?.message || '')) {
                  setBtNeedsNewTab(true);
                  throw new Error("Bluetooth is blocked inside this embedded preview. Open the app in its own Chrome or Edge tab to connect your strap.");
              }
              throw pickErr;
          }

          deviceRef.current = device;
          bleSessionStartedRef.current = false;
          hasNativeRrRef.current = false;
          // Resolves once the strap is connected or the attempts are used up;
          // HeartLink reports the outcome through onStatus.
          await getHeartLink().connect(device);
      } catch (err: any) {
          console.error('[Bluetooth]', err);
          setError(err?.message || "Bluetooth connection failed. Check the strap is worn and moist, then try again.");
      } finally {
          connectingRef.current = false;
          setIsConnecting(false);
      }
  };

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

  // --- PACER LOOP (Throttled to ~20fps so root doesn't re-render 49 modules at 60fps) ---
  useEffect(() => {
      if (!isPacerRunning) return;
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

          const elapsed = (now - cycleStartRef.current) % cycleDur;
          let phase: BreathPhase = 'Inhale';
          let phaseDur = inhale * 1000;
          let phaseProgress = 0;
          let timeLeft = 0;

          if (elapsed < inhale * 1000) {
              phase = 'Inhale';
              phaseDur = inhale * 1000;
              phaseProgress = phaseDur > 0 ? elapsed / phaseDur : 0;
              timeLeft = (phaseDur - elapsed) / 1000;
          } else if (elapsed < (inhale + holdIn) * 1000) {
              phase = 'Hold (Full)';
              phaseDur = holdIn * 1000;
              phaseProgress = phaseDur > 0 ? (elapsed - inhale * 1000) / phaseDur : 0;
              timeLeft = (phaseDur - (elapsed - inhale * 1000)) / 1000;
          } else if (elapsed < (inhale + holdIn + exhale) * 1000) {
              phase = 'Exhale';
              phaseDur = exhale * 1000;
              phaseProgress = phaseDur > 0 ? (elapsed - (inhale + holdIn) * 1000) / phaseDur : 0;
              timeLeft = (phaseDur - (elapsed - (inhale + holdIn) * 1000)) / 1000;
          } else {
              phase = 'Hold (Empty)';
              phaseDur = holdOut * 1000;
              phaseProgress = phaseDur > 0 ? (elapsed - (inhale + holdIn + exhale) * 1000) / phaseDur : 0;
              timeLeft = (phaseDur - (elapsed - (inhale + holdIn + exhale) * 1000)) / 1000;
          }

          if (audioEnabledRef.current) {
              breathAudioEngine.update(phase, phaseProgress, audioConfigRef.current);
          }
          setPacerState({ phase, progress: phaseProgress, timeLeft, totalProgress: elapsed / cycleDur });
      };
      frameId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(frameId);
  }, [isPacerRunning, breathConfig]);

  const togglePacer = () => {
      if (isPacerRunning) {
          setIsPacerRunning(false);
      } else {
          if (audioEnabledRef.current) {
              breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
              wasStdPacerAudioRef.current = true;
          }
          setIsPacerRunning(true);
          cycleStartRef.current = Date.now();
      }
  };

  const startGoldenSequence = (baseDuration: number, direction: 'UP' | 'DOWN') => {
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
      src.onended = () => {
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

  // Apply Workspace Preset Modules
  useEffect(() => {
      if (activeLayout) {
          setModuleOrder(activeLayout.modules);
          const minSet = new Set(activeLayout.minimized || []);
          const newPowered: Record<string, boolean> = {};
          const newMinimized: Record<string, boolean> = {};
          activeLayout.modules.forEach(m => {
              newPowered[m] = true;
              newMinimized[m] = minSet.has(m);
          });
          setPoweredModules(newPowered);
          setMinimizedModules(newMinimized);
      }
  }, [activeLayout]);

  const resetSession = useCallback(() => {
      disconnectBluetooth();
      resetEngine();
      setIsOpticalGateActive(false);
      setHrmData({ bpm: 0, rrIntervals: [], timestamp: Date.now() });
      opticalGateRef.current?.stop();
  }, [disconnectBluetooth, resetEngine]);

  useEffect(() => {
      const gate = new OpticalGate((val, time, redness) => {
          processOpticalSample(val, time, redness);
      });
      opticalGateRef.current = gate;
      return () => {
          gate.destroy();
          opticalGateRef.current = null;
      };
  }, [processOpticalSample]);

  const toggleOpticalGate = async () => {
      if (isOpticalGateActive) {
          await opticalGateRef.current?.stop();
          setIsOpticalGateActive(false);
      } else {
          try {
              await opticalGateRef.current?.start();
              setIsOpticalGateActive(true);
          } catch (e) {
              console.error("Camera failed", e);
              setError("Camera access denied or hardware not found.");
          }
      }
  };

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
      const sourceLabel = isConnected
          ? `${pmdStats?.deviceName || 'Polar H10'} · ${pmdStats?.ecgActive ? `${pmdStats.ecgSampleRate || 130} Hz ECG` : 'BLE RR'}`
          : isSimulating
            ? `ODE Simulator · ${simPreset.replace(/_/g, ' ')}`
            : 'Standby Session';

      exportSessionSummaryPng({
          bpm: hrmData.bpm,
          rmssd: vagalMetrics.rmssd,
          coherenceScore: spectralMetrics.coherenceScore,
          syntropyIndex: syntropyMetrics.syntropyIndex,
          optimalCadenceBpm: rec.recommendedCadenceBpm,
          circadianBucket: bucket,
          personalZScore: zScore,
          sourceLabel,
          records
      });
      sensoryCueEngine.playChime('crystal', { freqHz: 528 });
  }, [
      hrmData.bpm,
      vagalMetrics.rmssd,
      spectralMetrics.coherenceScore,
      syntropyMetrics.syntropyIndex,
      isConnected,
      pmdStats,
      isSimulating,
      simPreset
  ]);

  const renderModule = (id: string, idx: number) => {
    return (
        <ModuleShield id={id}>
             {renderModuleContent(id, idx)}
        </ModuleShield>
    );
  };

  const renderModuleContent = (id: string, idx: number) => {
    const isDragOver = dragOverIndex === idx;
    const safeDiagnostics = diagnosticsMetrics; 
    
    // NOTE: uiConfig is now handled via Context in ModuleWrapper, so we don't pass it here.
    const commonProps = {
        id, index: idx,
        isMinimized: !!minimizedModules[id],
        isPowered: isModulePowered(id),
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
      // --- FRONTIER FLAGSHIPS (BATCH 2) ---
      case 'hvmb_heart':
        return (
          <HvmbHeartModule
            key={id}
            hvmb={hvmbMetrics}
            bpm={hrmData.bpm}
            lastBeatTime={hrmData.timestamp}
            coherenceScore={spectralMetrics.coherenceScore}
            accBuffer={accBufferRef}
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
            lastBeatTime={hrmData.timestamp}
            oracle={oracleMetrics}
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
            {...commonProps}
          />
        );

      case 'vascular': return <VascularTransitModule key={id} metrics={hemoMetrics} diagnostics={safeDiagnostics} sanitizerReport={safeDiagnostics.sanitizerReport} isCameraActive={isOpticalGateActive} mlConfidence={mlConfidence} onCalibrate={calibrateBP} onToggleCamera={toggleOpticalGate} {...commonProps} />;
      case 'loop': return <CardiacLoopModule key={id} ecgBuffer={ecgBufferRef} diagnostics={safeDiagnostics} {...commonProps} />; 
      case 'recurrence': return <RecurrenceModule key={id} metrics={safeDiagnostics.rqa!} {...commonProps} />;
      case 'lens': return <FragmentationLensModule key={id} rrIntervals={hrmData.rrIntervals} pas={safeDiagnostics.pas} diagnostics={safeDiagnostics} {...commonProps} />;
      case 'strata': return <ChronoStrataModule key={id} ecgBuffer={ecgBufferRef} metrics={safeDiagnostics} {...commonProps} />;
      case 'neuro': return <NeuroCapacitanceModule key={id} capacitance={safeDiagnostics.cognitive?.capacitance || 0} state={safeDiagnostics.cognitive?.state || 'OK'} rmssd={vagalMetrics.rmssd} hfNu={safeDiagnostics.hfNu} coherenceScore={spectralMetrics.coherenceScore} motion={safeDiagnostics.accTotalPower} respRate={safeDiagnostics.respRate || safeDiagnostics.mechRespRate} postureAngle={safeDiagnostics.postureAngle} {...commonProps} />;
      case 'distribution': return <DistributionTopologyModule key={id} rrIntervals={hrmData.rrIntervals} baevsky={baevskyMetrics} hti={safeDiagnostics.hti} tinn={safeDiagnostics.tinn} skewness={safeDiagnostics.skewness} kurtosis={safeDiagnostics.kurtosis} sanitizerReport={safeDiagnostics.sanitizerReport} {...commonProps} />;
      case 'seismic': return <SeismicModule key={id} metrics={safeDiagnostics.seismic || { zAxisBuffer: [], valveCrispness: 0, murmurIndex: 0 }} pepLatency={safeDiagnostics.pepLatency || 0} accBuffer={accBufferRef} {...commonProps} />;
      case 'cardiopulmonary': return <CardioPulmonaryLockModule key={id} accBuffer={accBufferRef} rr={hrmData.rrIntervals[hrmData.rrIntervals.length-1] || 800} rrIntervals={hrmData.rrIntervals} cpcCoherence={safeDiagnostics.cpcCoherence} cpcSpectrum={safeDiagnostics.cpcSpectrum || []} arxRespSplit={safeDiagnostics.arxRespSplit} diagnostics={safeDiagnostics} {...commonProps} />;
      case 'alternans': return <AlternansModule key={id} metrics={safeDiagnostics.twa || { alternansVolts: 0, riskScore: 0, beatParity: 'ODD' }} diagnostics={safeDiagnostics} isSimulating={isSimulating} {...commonProps} />;
      case 'hysteresis': return <HysteresisModule key={id} history={hysteresisHistory} area={safeDiagnostics.hysteresisArea} elasticity={safeDiagnostics.recoveryElasticity} cimvaCsd={safeDiagnostics.cimvaCsd} diagnostics={safeDiagnostics} {...commonProps} />;
      case 'biomechanical': return <BiomechanicalFieldModule key={id} accBuffer={accBufferRef} gait={safeDiagnostics.gait || { symmetryIndex: 100, leftImpact: 0, rightImpact: 0, cadence: 0, harmonicRatio: 0 }} postureAngle={safeDiagnostics.postureAngle} microTremor={safeDiagnostics.microTremor} somaticMetrics={somaticMetrics} accData={{ total: safeDiagnostics.accTotalPower, x: safeDiagnostics.accX, y: safeDiagnostics.accY, z: safeDiagnostics.accZ, swayFreq: safeDiagnostics.swayFreq, mechResp: safeDiagnostics.mechRespRate, contractility: safeDiagnostics.contractility }} {...commonProps} />;
      case 'telemetry': return <TelemetryModule key={id} metrics={safeDiagnostics.telemetry || { batteryLevel: 0, temperature: 0, rssi: 0 }} pmdStats={pmdStats} isConnected={isConnected} isSimulating={isSimulating} simPreset={simPreset} sqi={safeDiagnostics.signalQualityIndex} artifactPct={safeDiagnostics.readinessArtifacts} rrCount={hrmData.rrIntervals.length} bpm={hrmData.bpm} isOpticalGateActive={isOpticalGateActive} sanitizerReport={safeDiagnostics.sanitizerReport} {...commonProps} />;
      case 'sonic': return <SonicMirrorModule key={id} onAnalysis={setVoiceMetrics} diagnostics={safeDiagnostics} {...commonProps} />;
      case 'diagnostics': return <DiagnosticsModule key={id} metrics={safeDiagnostics} visualizerData={visualizerSpectrum} onSetTuningSystem={setTuningSystem} hvmb={hvmbMetrics} syntropy={syntropyMetrics} heartDna={heartDnaMetrics} pmdStats={pmdStats} isSimulating={isSimulating} simPreset={simPreset} rrCount={hrmData.rrIntervals.length} rrIntervals={hrmData.rrIntervals} bpm={hrmData.bpm} {...commonProps} />;
      case 'spark': return <SparkThudModule key={id} pepLatency={safeDiagnostics.pepLatency || 0} diagnostics={safeDiagnostics} ecgBuffer={ecgBufferRef} accBuffer={accBufferRef} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} breathCadenceBpm={resonantFreq} {...commonProps} />;
      case 'ecg': return <EcgModule key={id} ecgBuffer={ecgBufferRef} isPolar={isPolar} isSimulating={isSimulating} bpm={hrmData.bpm} diagnostics={safeDiagnostics} {...commonProps} />;
      case 'lorenz': return <LorenzModule key={id} metrics={lorenzMetrics} takensInfoFlow={safeDiagnostics.takensInfoFlow} {...commonProps} />;
      case 'harmonics': return <HarmonicsModule key={id} metrics={harmonicMetrics} diagnostics={safeDiagnostics} onSetTuningSystem={setTuningSystem} {...commonProps} />;
      case 'pulse': return <PulseModule key={id} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} {...commonProps} />;
      case 'pacer': return <BreathStudioModule key={id} pacerState={pacerState} breathConfig={breathConfig} setBreathConfig={setBreathConfig} audioConfig={audioConfig} setAudioConfig={setAudioConfig} resonantFreq={resonantFreq} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} spectrum={visualizerSpectrum} coherenceScore={spectralMetrics.coherenceScore} isPacerRunning={isPacerRunning} togglePacer={togglePacer} audioEnabled={audioEnabled} toggleAudio={toggleAudio} showAudioSettings={showAudioSettings} setShowAudioSettings={setShowAudioSettings} isPacerDocked={isPacerDocked} setIsPacerDocked={setIsPacerDocked} stopPacer={() => setIsPacerRunning(false)} {...commonProps} />;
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
            breathCadenceBpm={resonantFreq}
            isSimulating={isSimulating}
            {...commonProps}
          />
        );
      case 'time_dilation':
        return (
          <TimeDilationModule
            key={id}
            coherenceScore={spectralMetrics.coherenceScore}
            bpm={hrmData.bpm}
            lastBeatTime={hrmData.timestamp}
            accBuffer={accBufferRef}
            bentovMetrics={bentovMetrics}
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
            breathCadenceBpm={resonantFreq}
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
            lastBeatTime={hrmData.timestamp}
            {...commonProps}
          />
        );
      case 'interoception_lab':
        return (
          <InteroceptionLabModule
            key={id}
            bpm={hrmData.bpm}
            lastBeatTime={hrmData.timestamp}
            coherenceScore={spectralMetrics.coherenceScore}
            diagnostics={safeDiagnostics}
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
            currentCadenceBpm={resonantFreq}
            onApplyRecommendedCadence={(cadence, inhale, exhale) => {
              setResonantFreq(cadence);
              setBreathConfig({ inhale, holdIn: 0, exhale, holdOut: 0 });
            }}
            {...commonProps}
          />
        );
      case 'carrier': return <CarrierWaveModule key={id} metrics={carrierWaveMetrics} {...commonProps} />;
      case 'zeropoint': return <ZeroPointModule key={id} metrics={zeroPointMetrics} accBuffer={accBufferRef} bentovMetrics={bentovMetrics} {...commonProps} />;
      case 'tuner': return <PlanetaryTunerModule key={id} metrics={alphaMetrics} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} coherence={spectralMetrics.coherenceScore} {...commonProps} />;
      case 'spectral': return <SpectralCoherenceModule key={id} rrIntervals={hrmData.rrIntervals} metrics={spectralMetrics} recursion={recursionMetrics} visualizerData={visualizerSpectrum} mbdCpl={safeDiagnostics.mbdCpl} tvArPoles={safeDiagnostics.tvArPoles} diagnostics={safeDiagnostics} phiColors={['#ff00ff', '#ffae00', '#0077ff']} {...commonProps} />;
      case 'mayer': return <MayerModule key={id} metrics={mayerMetrics} spectrum={spectrum} waveform={waveform} tvArPoles={safeDiagnostics.tvArPoles} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} {...commonProps} />;
      case 'vagal_age': return <VagalAgeModule key={id} metrics={vagalMetrics} visuals={vagalVisuals} userAge={userAge} setUserAge={setUserAge} sdnn={safeDiagnostics.sdnn} alpha1={safeDiagnostics.alpha1} sampEn={safeDiagnostics.sampEn} {...commonProps} />;
      case 'vagal_dynamics': return <VagalDynamicsModule key={id} rrHistory={hrmData.rrIntervals} lastBeatTime={hrmData.timestamp} resonantFreq={resonantFreq} rmssd={vagalMetrics.rmssd} brake={{ dc: safeDiagnostics.decelerationCapacity, ac: safeDiagnostics.accelerationCapacity }} prsaCurve={safeDiagnostics.prsaCurve || []} vagalEfficiency={safeDiagnostics.vagalEfficiency} bivariateAutonomic={safeDiagnostics.bivariateAutonomic} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} {...commonProps} />;
      case 'resonance': return <ResonanceTunerModule key={id} bpm={hrmData.bpm} rrIntervals={hrmData.rrIntervals} diagnostics={safeDiagnostics} onLockFrequency={(freq, exhaleRatio = 0.5) => { setResonantFreq(freq); const cycle = 60 / Math.max(4, Math.min(8, freq)); const exhale = Math.round(cycle * exhaleRatio * 10) / 10; setBreathConfig({ inhale: Math.round((cycle - exhale) * 10) / 10, holdIn: 0, exhale, holdOut: 0 }); }} audioConfig={audioConfig} setAudioConfig={setAudioConfig} audioEnabled={audioEnabled} toggleAudio={toggleAudio} playChime={playChime} playOceanWave={playOceanWave} {...commonProps} />;
      case 'poincare': return <PoincareModule key={id} rrIntervals={hrmData.rrIntervals} sd1={vagalMetrics.sd1} sd2={vagalMetrics.sd2} poincareExtended={safeDiagnostics.poincareExtended} {...commonProps} />;
      case 'polyvagal': return <AutonomicCompassModule key={id} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} userAge={userAge} bivariateAutonomic={safeDiagnostics.bivariateAutonomic} onJumpToModule={handleJumpToModule} {...commonProps} />;
      case 'resilience': return <ResilienceModule key={id} mse={safeDiagnostics.mse} advancedComplexity={safeDiagnostics.advancedComplexity} cimvaCsd={safeDiagnostics.cimvaCsd} cimvaBaseline={cimvaBaseline} onCaptureCimvaBaseline={captureCimvaBaseline} onClearCimvaBaseline={clearCimvaBaseline} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} coherenceScore={spectralMetrics.coherenceScore} syntropyIndex={syntropyMetrics.syntropyIndex} breathCadenceBpm={resonantFreq} {...commonProps} />;
      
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
            className="min-h-screen flex flex-col transition-colors duration-300"
            style={{
              backgroundColor: uiConfig.appBgColor,
              color: uiConfig.textColor
            }}
          >
            {/* MODULE DOCUMENTATION MODAL */}
            {activeModal && (
              <div
                className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/80"
                onClick={() => setActiveModal(null)}
              >
                <div
                  className={`relative w-full max-w-3xl max-h-[85vh] ${mode.modalBg} border ${mode.modalBorder} rounded-2xl overflow-y-auto flex flex-col shadow-2xl`}
                  onClick={e => e.stopPropagation()}
                >
                  <ModuleInfo moduleId={activeModal} onClose={() => setActiveModal(null)} theme={theme} mode={mode} />
                </div>
              </div>
            )}

            {/* COMMAND PALETTE (Cmd+K) */}
            <CommandPalette
              isOpen={searchOpen}
              onClose={() => setSearchOpen(false)}
              onSelectWorkspace={id => {
                setActiveLayoutId(id);
                setFocusedModuleId(null);
              }}
              onJumpToModule={handleJumpToModule}
              onFocusModule={handleFocusModule}
              themeMode={themeMode}
              onToggleDayNight={handleToggleDayNight}
              globalLens={globalLens}
              onChangeGlobalLens={handleChangeGlobalLens}
              onConnectBluetooth={connectBluetooth}
              onToggleSim={() => setIsSimulating(s => !s)}
              onExportSessionPng={handleExportSessionPng}
              isSimulating={isSimulating}
              isDarkMode={isDarkMode}
            />

            {/* SINGLE-LAB FOCUS THEATER */}
            <FocusTheaterOverlay
              moduleId={focusedModuleId}
              bpm={hrmData.bpm}
              coherenceScore={spectralMetrics.coherenceScore}
              rmssd={vagalMetrics.rmssd}
              themeMode={themeMode}
              onToggleDayNight={handleToggleDayNight}
              onClose={() => setFocusedModuleId(null)}
              isDarkMode={isDarkMode}
            >
              {focusedModuleId ? renderModule(focusedModuleId, 0) : null}
            </FocusTheaterOverlay>

            {/* STYLE CONSOLE */}
            {showStyleEditor && (
              <StyleEditor
                config={uiConfig}
                onChange={setUiConfig}
                onClose={() => setShowStyleEditor(false)}
                onReset={() => setUiConfig(themeMode === 'day' ? DAY_UI_CONFIG : DEFAULT_UI_CONFIG)}
                isDarkMode={isDarkMode}
                themeMode={themeMode}
                onSetThemeMode={handleSetThemeMode}
              />
            )}

            {/* FLOATING DOCKED BREATH PACER PILL */}
            {isPacerDocked && (
              <BreathPacerDockPill
                pacerState={pacerState}
                breathConfig={breathConfig}
                audioConfig={audioConfig}
                setAudioConfig={setAudioConfig}
                isPacerRunning={isPacerRunning}
                togglePacer={togglePacer}
                audioEnabled={audioEnabled}
                toggleAudio={toggleAudio}
                onRestore={() => setIsPacerDocked(false)}
                isDarkMode={isDarkMode}
              />
            )}

            {/* STICKY MISSION-CONTROL HEADER & TELEMETRY RIBBON */}
            <WorkspaceHeader
              activeLayoutId={activeLayoutId}
              onSelectLayout={id => {
                setActiveLayoutId(id);
                setFocusedModuleId(null);
              }}
              isConnected={isConnected}
              isConnecting={isConnecting}
              btState={btState}
              isSimulating={isSimulating}
              simPreset={simPreset}
              onSelectSimPreset={setSimPreset}
              onConnectBluetooth={connectBluetooth}
              onDisconnect={() => {
                setIsConnected(false);
                setIsSimulating(false);
                resetSession();
              }}
              onToggleSim={() => setIsSimulating(s => !s)}
              pmdStats={pmdStats}
              bpm={hrmData.bpm}
              coherenceScore={spectralMetrics.coherenceScore}
              rmssd={vagalMetrics.rmssd}
              globalLens={globalLens}
              onChangeGlobalLens={handleChangeGlobalLens}
              gridMode={gridMode}
              onToggleGridMode={() => setGridMode(m => (m === 'bento' ? 'stack' : 'bento'))}
              themeMode={themeMode}
              onToggleDayNight={handleToggleDayNight}
              railOpen={railOpen}
              onToggleRail={() => setRailOpen(o => !o)}
              onOpenSearch={() => setSearchOpen(true)}
              onExportSessionPng={handleExportSessionPng}
              onToggleStyleEditor={() => setShowStyleEditor(s => !s)}
              showStyleEditor={showStyleEditor}
              onOpenGuide={() => setActiveModal('info')}
              primaryColor={uiConfig.primaryColor}
              isDarkMode={isDarkMode}
            />

            {/* SPLIT WORKSPACE SHELL: COLLAPSIBLE 5-CHAPTER RAIL + ADAPTIVE BENTO DECK */}
            <div className="w-full max-w-[1600px] mx-auto flex flex-1 min-h-0">
              <InstrumentRail
                isOpen={railOpen}
                onCloseMobile={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setRailOpen(false);
                  }
                }}
                activeModuleIds={moduleOrder}
                poweredModules={poweredModules}
                onJumpToModule={handleJumpToModule}
                onFocusModule={handleFocusModule}
                activeLayoutId={activeLayoutId}
                onSelectLayout={id => {
                  setActiveLayoutId(id);
                  setFocusedModuleId(null);
                }}
                isConnected={isConnected}
                isSimulating={isSimulating}
                simPreset={simPreset}
                onSelectSimPreset={setSimPreset}
                onToggleSim={() => setIsSimulating(s => !s)}
                globalLens={globalLens}
                onChangeGlobalLens={handleChangeGlobalLens}
                themeMode={themeMode}
                onToggleDayNight={handleToggleDayNight}
                onExportSessionPng={handleExportSessionPng}
                onToggleStyleEditor={() => setShowStyleEditor(s => !s)}
                onOpenGuide={() => setActiveModal('info')}
                primaryColor={uiConfig.primaryColor}
                isDarkMode={isDarkMode}
              />

              <div className="flex-1 min-w-0 px-3 sm:px-4 lg:px-8 py-3.5 sm:py-5 pb-24 sm:pb-28">
                {/* RAZOR-CLEAN DISMISSIBLE ORIENTATION STRIP (Zero duplicate CTA, keeps instruments above the fold) */}
                {showIntroBanner && !isConnected && (
                  <div
                    className={`mb-3.5 sm:mb-4 rounded-lg border px-3 sm:px-4 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                      isDarkMode
                        ? 'bg-[#0b0f17] border-slate-800/80 text-slate-300'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate">
                        Streaming{' '}
                        <span className={`font-mono ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700 font-medium'}`}>
                          {simPreset.replace(/_/g, ' ').toLowerCase()}
                        </span>{' '}
                        demo.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveLayoutId('eyes_closed_sanctuary');
                          setShowIntroBanner(false);
                        }}
                        className={`inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0 ${
                          isDarkMode ? 'text-amber-400 hover:text-amber-300' : 'text-amber-700 hover:text-amber-800'
                        }`}
                      >
                        <Headphones size={12} />
                        <span>Sanctuary</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowIntroBanner(false)}
                      className={`p-1 rounded shrink-0 ${isDarkMode ? 'text-slate-500 hover:text-slate-300' : 'text-slate-400 hover:text-slate-700'}`}
                      title="Dismiss notice"
                      aria-label="Dismiss notice"
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

                {/* WORKSPACE CHAPTER SUB-HEADER (Compact & calm with 1-tap Voice / Cues / Day-Night / Dim on mobile) */}
                <div className="mb-3.5 sm:mb-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h1 className={`text-base sm:text-lg font-semibold tracking-tight truncate ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                          {activeLayout.name}
                        </h1>
                        <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                          {moduleOrder.length} instruments · {globalLens === 'INTUITIVE' ? 'Intuitive' : globalLens === 'CLASSICAL' ? 'Empirical' : 'Frontier'}
                        </span>
                      </div>
                      <p className={`hidden sm:block text-xs mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>{activeLayout.description}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSearchOpen(true)}
                      aria-label="Search 44 instruments"
                      className={`md:hidden h-8 w-8 inline-flex items-center justify-center rounded-lg border shrink-0 ${
                        isDarkMode
                          ? 'border-slate-800 bg-slate-900/70 text-slate-300'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <Search size={14} />
                    </button>
                  </div>

                  {/* Mobile-Only Clean 1-Tap Quick Bar: Voice · Cues · Day/Night */}
                  <div className="md:hidden grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !cueCfg.voiceEnabled;
                        sensoryCueEngine.updateConfig({ voiceEnabled: next });
                        if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                      }}
                      aria-pressed={cueCfg.voiceEnabled}
                      className={`h-9 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        cueCfg.voiceEnabled
                          ? isDarkMode
                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                            : 'border-amber-500/60 bg-amber-50 text-amber-800'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-900/70 text-slate-400'
                            : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <MessageSquare size={12} />
                      <span>Voice {cueCfg.voiceEnabled ? 'On' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const next = !cueCfg.chimesEnabled;
                        sensoryCueEngine.updateConfig({ chimesEnabled: next });
                        if (next) sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
                      }}
                      aria-pressed={cueCfg.chimesEnabled}
                      className={`h-9 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        cueCfg.chimesEnabled
                          ? isDarkMode
                            ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                            : 'border-cyan-600/50 bg-cyan-50 text-cyan-800'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-900/70 text-slate-400'
                            : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {cueCfg.chimesEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                      <span>Cues {cueCfg.chimesEnabled ? 'On' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleDayNight}
                      className={`h-9 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        isDarkMode
                          ? 'border-slate-800 bg-slate-900/70 text-slate-300'
                          : 'border-amber-400/70 bg-amber-50 text-amber-800'
                      }`}
                      title={themeMode === 'night' ? 'Switch to Day Mode' : 'Switch to Night Mode'}
                    >
                      {themeMode === 'night' ? <Sun size={12} /> : <Moon size={12} />}
                      <span>{themeMode === 'night' ? 'Day Mode' : 'Night Mode'}</span>
                    </button>
                  </div>
                </div>

                {/* BLUETOOTH / SYSTEM NOTIFICATION */}
                {error && (() => {
                  const isNotice = isConnected || btState === 'reconnecting';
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
                          className={
                            isNotice
                              ? isDarkMode ? 'text-amber-400 hover:text-amber-200' : 'text-amber-700 hover:text-amber-900'
                              : isDarkMode ? 'text-rose-400 hover:text-rose-200' : 'text-rose-700 hover:text-rose-900'
                          }
                          aria-label="Dismiss notice"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* INSTRUMENT DECK (Full-Width Stack by default; optional 2-Column Bento toggle in header) */}
                <main
                  className={
                    gridMode === 'bento'
                      ? 'grid grid-cols-1 xl:grid-cols-2 items-stretch'
                      : 'flex flex-col w-full'
                  }
                  style={{ gap: `${uiConfig.gap}px` }}
                >
                  {moduleOrder.map((id, idx) => {
                    if (focusedModuleId === id) return null;
                    const meta = MODULE_MAP[id];
                    const isWide = !meta || meta.span === 'wide';

                    return (
                      <div
                        key={id}
                        className={`relative min-w-0 ${
                          gridMode === 'bento' && isWide ? 'xl:col-span-2' : ''
                        }`}
                      >
                        <div
                          className={`absolute -top-2.5 left-0 right-0 h-1 rounded-full z-30 pointer-events-none transition-opacity duration-200 ${
                            dragOverIndex === idx ? 'opacity-100 bg-cyan-400' : 'opacity-0'
                          }`}
                        />
                        {renderModule(id, idx)}
                      </div>
                    );
                  })}
                </main>

                {/* CREDIBLE SCIENTIFIC DISCLOSURE FOOTER */}
                <footer className={`mt-16 pt-6 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
                  <div className="font-mono">
                    The HeART App · Polar H10 (130 Hz ECG / 200 Hz ACC) & BLE HRM · 100% Local Private Storage
                  </div>
                  <div>
                    Experimental biofeedback and biophysics research instrument — not a medical diagnostic device.
                  </div>
                </footer>
              </div>
            </div>
          </div>
        </ModuleFocusContext.Provider>
      </GlobalLensContext.Provider>
    </StyleContext.Provider>
  );
};
