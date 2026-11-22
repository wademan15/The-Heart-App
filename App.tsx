
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { 
  ChakraType, HRMData, TuningSystem, VoiceMetrics, 
  BreathPhase, BellType
} from './types';
import { BioSimEngine } from './services/simulationEngine';
import { OpticalGate } from './services/opticalGate';
import { sanitizeHeartRate } from './services/dataSanitizer';

// THE NEW ENGINE
import { useBioEngine } from './hooks/useBioEngine';
import { ModuleShield } from './components/system/ModuleShield';
import { StyleEditor, UIConfig, DEFAULT_UI_CONFIG, StyleContext, UIPreset, FACTORY_PRESETS } from './components/system/StyleEditor'; 

// UI Components
import { CustomHeart } from './components/ui/CustomHeart'; 

// Modules
import { EcgModule } from './components/modules/EcgModule';
import { PulseModule } from './components/modules/PulseModule';
import { ReadinessModule } from './components/modules/ReadinessModule';
import { PlanetaryTunerModule } from './components/modules/PlanetaryTunerModule';
import { SpectralCoherenceModule } from './components/modules/SpectralCoherenceModule';
import { ChakraModule } from './components/modules/ChakraModule';
import { MayerModule } from './components/modules/MayerModule';
import { RecursionModule } from './components/modules/RecursionModule';
import { CepstrumModule } from './components/modules/CepstrumModule';
import { VagalAgeModule } from './components/modules/VagalAgeModule'; 
import { VagalDynamicsModule } from './components/modules/VagalDynamicsModule'; 
import { BreathPacerModule } from './components/modules/BreathPacerModule';
import { GoldenBreathModule } from './components/modules/GoldenBreathModule'; 
import { SomaticModule } from './components/modules/SomaticModule';
import { CarrierWaveModule } from './components/modules/CarrierWaveModule';
import { ZeroPointModule } from './components/modules/ZeroPointModule';
import { BaevskyModule } from './components/modules/BaevskyModule';
import { DiagnosticsModule } from './components/modules/DiagnosticsModule';
import { LorenzModule } from './components/modules/LorenzModule'; 
import { HarmonicsModule } from './components/modules/HarmonicsModule';
import { PoincareModule } from './components/modules/PoincareModule'; 
import { ResonanceTunerModule } from './components/modules/ResonanceTunerModule';
import { AutonomicCompassModule } from './components/modules/AutonomicCompassModule'; 
import { VascularTransitModule } from './components/modules/VascularTransitModule';
import { RepolarizationTimerModule } from './components/modules/RepolarizationTimerModule';
import { BreathComposerModule } from './components/modules/BreathComposerModule';
import { ResilienceModule } from './components/modules/ResilienceModule'; 
import { LivingStoneModule } from './components/modules/LivingStoneModule';
import { GhostBeatModule } from './components/modules/GhostBeatModule';

// Kinetic Modules
import { SparkThudModule } from './components/modules/SparkThudModule';
import { ThoracicTideModule } from './components/modules/ThoracicTideModule';
import { KundaliniModule } from './components/modules/KundaliniModule';
import { KinematicsModule } from './components/modules/KinematicsModule';

// The Seven Seals
import { SeismicModule } from './components/modules/SeismicModule';
import { LissajousModule } from './components/modules/LissajousModule';
import { AlternansModule } from './components/modules/AlternansModule';
import { HysteresisModule } from './components/modules/HysteresisModule';
import { SonicMirrorModule } from './components/modules/SonicMirrorModule';
import { TelemetryModule } from './components/modules/TelemetryModule';

// The Unseen
import { ChronoStrataModule } from './components/modules/ChronoStrataModule';
import { EntropyEngineModule } from './components/modules/EntropyEngineModule';
import { NeuroCapacitanceModule } from './components/modules/NeuroCapacitanceModule';
import { ResiliencePyramidModule } from './components/modules/ResiliencePyramidModule';
import { SkewnessTopologyModule } from './components/modules/SkewnessTopologyModule';

// The Deep Physics
import { AsymmetryCompassModule } from './components/modules/AsymmetryCompassModule';
import { FragmentationLensModule } from './components/modules/FragmentationLensModule';
import { MemoryHorizonModule } from './components/modules/MemoryHorizonModule';
import { CardiacLoopModule } from './components/modules/CardiacLoopModule';
import { RecurrenceModule } from './components/modules/RecurrenceModule';

// The Black Magic
import { PrsaModule } from './components/modules/PrsaModule';
import { CpcModule } from './components/modules/CpcModule';

import { ModuleInfo } from './components/info/ModuleInfo';

import { 
  Bluetooth, Zap, Activity, ShieldAlert, BookOpen, Sun, Moon, Layout, Check, Play, Square, Maximize2, Wind, Camera, Sliders, ChevronDown, Palette, Heart
} from 'lucide-react';

const POLAR_PMD_SERVICE = "fb005c80-02e7-f387-1cad-8acd2d8df0c8";
const HR_SERVICE = "heart_rate";
const BATTERY_SERVICE = "battery_service";

interface LayoutGroup {
  title: string;
  modules: string[];
  defaultPowered: boolean;
  defaultMinimized: boolean;
}

interface LayoutDefinition {
  id: string;
  name: string;
  type: 'PRESET' | 'USER';
  groups: LayoutGroup[];
}

const ALL_MODULES = [
    'alternans', 'baevsky', 'carrier', 'cepstrum', 'chakra', 'compass', 'cpc', 
    'ecg', 'entropy', 'kinematics', 'harmonics', 'horizon', 'hysteresis', 
    'kundalini', 'lens', 'lissajous', 'loop', 'lorenz', 'mayer', 'neuro', 
    'pacer', 'composer', 'poincare', 'polyvagal', 'prsa', 'pulse', 'pyramid', 'readiness', 'recurrence', 'recursion', 'resilience',
    'resonance', 'stone', 'oracle',
    'seismic', 'skew', 'somatic', 'sonic', 'spark', 'spectral', 'strata', 
    'telemetry', 'tide', 'timer', 'tuner', 'vagal_age', 'vagal_dynamics', 
    'zeropoint', 'diagnostics', 'vascular'
];

const PRESET_LAYOUTS: LayoutDefinition[] = [
    {
        id: 'grand_unification',
        name: 'The Grand Unification',
        type: 'PRESET',
        groups: [
            { 
                title: "The He'Art Modules", 
                modules: ALL_MODULES.filter(m => m !== 'diagnostics'),
                defaultPowered: true,
                defaultMinimized: false
            },
            { 
                title: "System Diagnostics", 
                modules: ['diagnostics'],
                defaultMinimized: true,
                defaultPowered: true
            }
        ]
    }
];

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
    } catch (e) {
        console.error("Failed to load UI Config", e);
    }
    return DEFAULT_UI_CONFIG;
  });
  // --- PERSISTENCE LOGIC END ---

  // Dynamic Dark Mode Calculation
  const isDarkMode = useMemo(() => {
      return getLuminance(uiConfig.appBgColor) < 0.5;
  }, [uiConfig.appBgColor]);

  const [showStyleEditor, setShowStyleEditor] = useState(false);
  const [isPresetMenuOpen, setIsPresetMenuOpen] = useState(false);

  // Simulation State
  const [isSimulating, setIsSimulating] = useState(false);
  const simulatorRef = useRef<BioSimEngine | null>(null);
  
  // Hardware & I/O State
  const [hrmData, setHrmData] = useState<HRMData>({ bpm: 0, rrIntervals: [], timestamp: 0 });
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
  const [audioConfig, setAudioConfig] = useState({ waveVolume: 0.75, chimeVolume: 0.6, inhalePitch: 220, exhalePitch: 330, noiseType: 'brown' as const, bellType: 'bell' as BellType });
  const [resonantFreq, setResonantFreq] = useState<number>(6.0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const noiseBufferRef = useRef<AudioBuffer | null>(null);
  const cycleStartRef = useRef<number>(Date.now());

  // Layout State
  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [activeLayoutId, setActiveLayoutId] = useState<string>('grand_unification');
  const [customLayouts, setCustomLayouts] = useState<LayoutDefinition[]>([]);
  const [isLayoutMenuOpen, setIsLayoutMenuOpen] = useState(false);
  const [poweredModules, setPoweredModules] = useState<Record<string, boolean>>({}); 
  const [minimizedModules, setMinimizedModules] = useState<Record<string, boolean>>({});
  const [moduleOrder, setModuleOrder] = useState<string[]>([]);
  const [dormantOrder, setDormantOrder] = useState<string[]>([]); 
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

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
      signalHistory,
      waveform,
      mlConfidence,
      livingStoneMesh,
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
      calibrateBP
  } = useBioEngine({
      hrmData,
      userAge,
      tuningSystem,
      isSimulating,
      voiceMetrics,
      poweredModules
  });

  const mode = useMemo(() => ({
      card: isDarkMode ? 'bg-[#0b0e14]/80' : 'bg-white/80',
      text: '', // INHERIT FROM ROOT
      heading: '', // INHERIT FROM ROOT
      subtext: isDarkMode ? 'text-slate-400' : 'text-slate-600',
      muted: isDarkMode ? 'text-slate-500' : 'text-slate-400',
      iconBg: isDarkMode ? 'bg-white/5' : 'bg-slate-100',
      modalBg: isDarkMode ? 'bg-slate-950' : 'bg-white',
      modalBorder: isDarkMode ? 'border-white/10' : 'border-slate-200',
      dockBar: isDarkMode ? 'bg-slate-900/90 border-t border-slate-800' : 'bg-white/90 border-t border-slate-200',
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

  // Layout Logic...
  const activeLayout = useMemo(() => {
      const all = [...PRESET_LAYOUTS, ...customLayouts];
      return all.find(l => l.id === activeLayoutId) || PRESET_LAYOUTS[0];
  }, [activeLayoutId, customLayouts]);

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

  // --- SIMULATOR (True R-Peak Detection @ ~1Hz beat emission, 50Hz waveform sampling) ---
  useEffect(() => {
      if (!isSimulating) {
          simulatorRef.current = null;
          return;
      }

      if (!simulatorRef.current) simulatorRef.current = new BioSimEngine();
      let prevPhase = -Math.PI;
      let lastBeatMs = 0;
      let ecgPendingBatch: { v: number; t: number }[] = [];

      const interval = setInterval(() => {
          const packet = simulatorRef.current?.nextSample(0.02);
          if (!packet) return;

          const now = Date.now();

          // Stream high-rate ECG, ACC, and PPG into buffers/worker
          rawEcgBufferRef.current.push(packet.voltage);
          if (rawEcgBufferRef.current.length > 500) rawEcgBufferRef.current.shift();

          ecgBufferRef.current.push({ i: now, v: packet.voltage });
          if (ecgBufferRef.current.length > 500) ecgBufferRef.current.shift();

          ecgPendingBatch.push({ v: packet.voltage, t: now });
          if (ecgPendingBatch.length >= 5) {
              processEcgBatch(ecgPendingBatch);
              ecgPendingBatch = [];
          }

          accBufferRef.current.push({ t: now, x: packet.acc.x, y: packet.acc.y, z: packet.acc.z });
          if (accBufferRef.current.length > 500) accBufferRef.current.shift();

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

              notifyBeat(now, packet.voltage);

              setHrmData(prev => {
                  const nextRRs = [...prev.rrIntervals, rrMs].slice(-500);
                  rrBufferRef.current = nextRRs;
                  return {
                      bpm: Math.round(60000 / rrMs),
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
  const hrCharRef = useRef<any>(null);

  const handleHrUpdate = useCallback((event: any) => {
      const value = event.target.value;
      const now = Date.now();
      const cleanData = sanitizeHeartRate(value, now);
      if (cleanData) {
          notifyBeat(cleanData.timestamp, 1.0);
          setHrmData(prev => {
              const newRRs = [...prev.rrIntervals, ...cleanData.rrIntervals].slice(-500);
              rrBufferRef.current = newRRs;
              return {
                  bpm: cleanData.bpm,
                  rrIntervals: newRRs,
                  timestamp: cleanData.timestamp
              };
          });
      }
  }, [notifyBeat, rrBufferRef]);

  const disconnectBluetooth = useCallback(() => {
      try {
          if (hrCharRef.current) {
              hrCharRef.current.removeEventListener('characteristicvaluechanged', handleHrUpdate);
              hrCharRef.current.stopNotifications?.().catch(() => {});
              hrCharRef.current = null;
          }
          if (deviceRef.current?.gatt?.connected) {
              deviceRef.current.gatt.disconnect();
          }
          deviceRef.current = null;
      } catch (e) {
          console.warn('[Bluetooth] Disconnect error:', e);
      }
      setIsConnected(false);
      setIsPolar(false);
  }, [handleHrUpdate]);

  useEffect(() => {
      return () => {
          disconnectBluetooth();
          if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
              audioCtxRef.current.close().catch(() => {});
          }
      };
  }, [disconnectBluetooth]);

  const connectBluetooth = async () => {
      setIsConnecting(true);
      setError(null);
      try {
          const nav = navigator as any;
          if (!nav.bluetooth) throw new Error("Web Bluetooth not supported");
          
          const device = await nav.bluetooth.requestDevice({
              filters: [{ services: [HR_SERVICE] }],
              optionalServices: [BATTERY_SERVICE, POLAR_PMD_SERVICE]
          });
          
          deviceRef.current = device;
          device.addEventListener('gattserverdisconnected', () => {
              setIsConnected(false);
              setError("Device Disconnected");
          });

          const server = await device.gatt.connect();
          const service = await server.getPrimaryService(HR_SERVICE);
          const char = await service.getCharacteristic('heart_rate_measurement');
          hrCharRef.current = char;
          await char.startNotifications();
          char.addEventListener('characteristicvaluechanged', handleHrUpdate);
          
          setIsPolar(device.name?.includes('Polar') || false);
          setIsConnected(true);
      } catch (err: any) {
          console.error(err);
          setError(err.message || "Connection Failed");
      } finally {
          setIsConnecting(false);
      }
  };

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

          setPacerState({ phase, progress: phaseProgress, timeLeft, totalProgress: elapsed / cycleDur });
      };
      frameId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(frameId);
  }, [isPacerRunning, breathConfig]);

  const togglePacer = () => {
      if (isPacerRunning) {
          setIsPacerRunning(false);
      } else {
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
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          audioCtxRef.current = new AudioContextClass();
      }
      
      if (audioEnabled) {
          audioCtxRef.current.suspend();
          setAudioEnabled(false);
      } else {
          audioCtxRef.current.resume();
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
      src.start(t);
      src.stop(t + dur + 0.1);
  }, [audioEnabled, audioConfig.waveVolume]);

  // Layout Effect
  useEffect(() => {
      if (activeLayout) {
          const allModules = activeLayout.groups.flatMap(g => g.modules);
          setModuleOrder(allModules);
          const newPowered: Record<string, boolean> = {};
          const newMinimized: Record<string, boolean> = {};
          activeLayout.groups.forEach(g => {
              g.modules.forEach(m => {
                  newPowered[m] = g.defaultPowered;
                  newMinimized[m] = g.defaultMinimized;
              });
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
      case 'stone': return <LivingStoneModule key={id} meshData={livingStoneMesh} {...commonProps} />;
      case 'oracle': return <GhostBeatModule key={id} lastBeatTime={hrmData.timestamp} predictedNextRR={oracleMetrics.nextBeatMs} {...commonProps} />;
      case 'vascular': return <VascularTransitModule key={id} metrics={hemoMetrics} isCameraActive={isOpticalGateActive} mlConfidence={mlConfidence} onCalibrate={calibrateBP} {...commonProps} customControls={<button onClick={(e) => { e.stopPropagation(); toggleOpticalGate(); }} className={`w-6 h-6 rounded-full border ${mode.modalBorder} flex items-center justify-center ${isOpticalGateActive ? 'bg-red-500 text-white animate-pulse' : 'text-slate-500 hover:text-white'}`} title="Toggle Camera PPG"><Camera size={12} /></button>} />;
      case 'loop': return <CardiacLoopModule key={id} ecgBuffer={ecgBufferRef} {...commonProps} />; 
      case 'recurrence': return <RecurrenceModule key={id} metrics={safeDiagnostics.rqa!} {...commonProps} />;
      case 'compass': return <AsymmetryCompassModule key={id} porta={safeDiagnostics.portaIndex} guzik={safeDiagnostics.guzikIndex} {...commonProps} />;
      case 'lens': return <FragmentationLensModule key={id} pas={safeDiagnostics.pas} {...commonProps} />;
      case 'horizon': return <MemoryHorizonModule key={id} alpha2={safeDiagnostics.alpha2} rawSignal={signalHistory} {...commonProps} />;
      case 'strata': return <ChronoStrataModule key={id} d3={safeDiagnostics.wavelet?.d3Energy || 0} d4={safeDiagnostics.wavelet?.d4Energy || 0} a4={safeDiagnostics.wavelet?.a4Energy || 0} {...commonProps} />;
      case 'entropy': return <EntropyEngineModule key={id} sampEn={safeDiagnostics.sampEn} {...commonProps} />;
      case 'neuro': return <NeuroCapacitanceModule key={id} capacitance={safeDiagnostics.cognitive?.capacitance || 0} state={safeDiagnostics.cognitive?.state || 'OK'} {...commonProps} />;
      case 'pyramid': return <ResiliencePyramidModule key={id} hti={safeDiagnostics.hti} tinn={safeDiagnostics.tinn} {...commonProps} />;
      case 'timer': return <RepolarizationTimerModule key={id} qtc={safeDiagnostics.qtc} qrs={safeDiagnostics.qrsDuration} lastBeatTime={hrmData.timestamp} bpm={hrmData.bpm} {...commonProps} />;
      case 'skew': return <SkewnessTopologyModule key={id} skew={safeDiagnostics.skewness} kurt={safeDiagnostics.kurtosis} {...commonProps} />;
      case 'seismic': return <SeismicModule key={id} metrics={safeDiagnostics.seismic || { zAxisBuffer: [], valveCrispness: 0, murmurIndex: 0 }} accBuffer={accBufferRef} {...commonProps} />;
      case 'lissajous': return <LissajousModule key={id} accBuffer={accBufferRef} rr={hrmData.rrIntervals[hrmData.rrIntervals.length-1] || 800} {...commonProps} />;
      case 'alternans': return <AlternansModule key={id} metrics={safeDiagnostics.twa || { alternansVolts: 0, riskScore: 0, beatParity: 'ODD' }} {...commonProps} />;
      case 'hysteresis': return <HysteresisModule key={id} history={hysteresisHistory} area={safeDiagnostics.hysteresisArea} elasticity={safeDiagnostics.recoveryElasticity} {...commonProps} />;
      case 'kinematics': return <KinematicsModule key={id} gait={safeDiagnostics.gait || { symmetryIndex: 100, leftImpact: 0, rightImpact: 0, cadence: 0, harmonicRatio: 0 }} postureAngle={safeDiagnostics.postureAngle} microTremor={safeDiagnostics.microTremor} {...commonProps} />;
      case 'telemetry': return <TelemetryModule key={id} metrics={safeDiagnostics.telemetry || { batteryLevel: 100, temperature: 37, rssi: -60 }} {...commonProps} />;
      case 'sonic': return <SonicMirrorModule key={id} onAnalysis={setVoiceMetrics} {...commonProps} />;
      case 'diagnostics': return <DiagnosticsModule key={id} metrics={safeDiagnostics} visualizerData={visualizerSpectrum} onSetTuningSystem={setTuningSystem} {...commonProps} />;
      case 'spark': return <SparkThudModule key={id} pepLatency={safeDiagnostics.pepLatency || 0} ecgBuffer={ecgBufferRef} accBuffer={accBufferRef} {...commonProps} />;
      case 'tide': return <ThoracicTideModule key={id} mechRespRate={safeDiagnostics.mechRespRate} accX={safeDiagnostics.accX} {...commonProps} />;
      case 'kundalini': return <KundaliniModule key={id} swayFreq={safeDiagnostics.swayFreq} accY={safeDiagnostics.accY} {...commonProps} />;
      case 'ecg': return <EcgModule key={id} ecgBuffer={ecgBufferRef} isPolar={isPolar} isSimulating={isSimulating} bpm={hrmData.bpm} {...commonProps} />;
      case 'lorenz': return <LorenzModule key={id} metrics={lorenzMetrics} {...commonProps} />;
      case 'harmonics': return <HarmonicsModule key={id} metrics={harmonicMetrics} onSetTuningSystem={setTuningSystem} {...commonProps} />;
      case 'pulse': return <PulseModule key={id} bpm={hrmData.bpm} {...commonProps} />;
      case 'pacer': return <BreathPacerModule key={id} pacerState={pacerState} breathConfig={breathConfig} setBreathConfig={setBreathConfig} audioConfig={audioConfig} setAudioConfig={setAudioConfig} isPacerRunning={isPacerRunning} togglePacer={togglePacer} audioEnabled={audioEnabled} toggleAudio={toggleAudio} showAudioSettings={showAudioSettings} setShowAudioSettings={setShowAudioSettings} isPacerDocked={isPacerDocked} setIsPacerDocked={setIsPacerDocked} startGoldenSequence={startGoldenSequence} stopPacer={() => setIsPacerRunning(false)} {...commonProps} />; 
      case 'composer': return <BreathComposerModule key={id} {...commonProps} />;
      case 'golden': return <GoldenBreathModule key={id} {...commonProps} />; 
      case 'readiness': return <ReadinessModule key={id} metrics={readinessMetrics} bpm={hrmData.bpm} {...commonProps} />;
      case 'baevsky': return <BaevskyModule key={id} latestRrIntervals={hrmData.rrIntervals} metrics={baevskyMetrics} {...commonProps} />;
      case 'somatic': return <SomaticModule key={id} latestRrIntervals={hrmData.rrIntervals} somaticMetrics={somaticMetrics} accData={{ total: safeDiagnostics.accTotalPower, x: safeDiagnostics.accX, y: safeDiagnostics.accY, z: safeDiagnostics.accZ, swayFreq: safeDiagnostics.swayFreq, mechResp: safeDiagnostics.mechRespRate, contractility: safeDiagnostics.contractility }} {...commonProps} />;
      case 'carrier': return <CarrierWaveModule key={id} metrics={carrierWaveMetrics} {...commonProps} />;
      case 'zeropoint': return <ZeroPointModule key={id} metrics={zeroPointMetrics} {...commonProps} />;
      case 'tuner': return <PlanetaryTunerModule key={id} metrics={alphaMetrics} bpm={hrmData.bpm} coherence={spectralMetrics.coherenceScore} {...commonProps} />;
      case 'spectral': return <SpectralCoherenceModule key={id} metrics={spectralMetrics} recursion={recursionMetrics} visualizerData={visualizerSpectrum} phiColors={['#ff00ff', '#ffae00', '#0077ff']} {...commonProps} />;
      case 'chakra': return <ChakraModule key={id} chakras={chakras} {...commonProps} />;
      case 'mayer': return <MayerModule key={id} metrics={mayerMetrics} spectrum={spectrum} waveform={waveform} {...commonProps} />;
      case 'recursion': return <RecursionModule key={id} metrics={recursionMetrics} {...commonProps} />;
      case 'cepstrum': return <CepstrumModule key={id} metrics={cepstrumMetrics} {...commonProps} />;
      case 'vagal_age': return <VagalAgeModule key={id} metrics={vagalMetrics} visuals={vagalVisuals} userAge={userAge} setUserAge={setUserAge} {...commonProps} />;
      case 'vagal_dynamics': return <VagalDynamicsModule key={id} rrHistory={signalHistory} resonantFreq={resonantFreq} rmssd={vagalMetrics.rmssd} brake={{ dc: safeDiagnostics.decelerationCapacity }} vagalEfficiency={safeDiagnostics.vagalEfficiency} {...commonProps} />;
      case 'resonance': return <ResonanceTunerModule key={id} bpm={hrmData.bpm} rrIntervals={signalHistory} onLockFrequency={setResonantFreq} audioConfig={audioConfig} setAudioConfig={setAudioConfig} audioEnabled={audioEnabled} toggleAudio={toggleAudio} playChime={playChime} playOceanWave={playOceanWave} {...commonProps} />;
      case 'poincare': return <PoincareModule key={id} rrIntervals={signalHistory} sd1={vagalMetrics.sd1} sd2={vagalMetrics.sd2} {...commonProps} />;
      case 'polyvagal': return <AutonomicCompassModule key={id} bpm={hrmData.bpm} rmssd={vagalMetrics.rmssd} {...commonProps} />;
      case 'prsa': return <PrsaModule key={id} dc={safeDiagnostics.decelerationCapacity} ac={safeDiagnostics.accelerationCapacity} curve={safeDiagnostics.prsaCurve || []} {...commonProps} />;
      case 'cpc': return <CpcModule key={id} coherence={safeDiagnostics.cpcCoherence} spectrum={safeDiagnostics.cpcSpectrum || []} {...commonProps} />;
      case 'resilience': return <ResilienceModule key={id} mse={safeDiagnostics.mse} {...commonProps} />;
      
      default: return null;
    }
  };

  // Font Theme Logic
  const getFontClass = () => {
      switch(uiConfig.fontTheme) {
          case 'SPIRITUAL': return 'spiritual-title';
          case 'CYBER': return 'font-mono';
          default: return 'font-sans';
      }
  };

  return (
    <StyleContext.Provider value={uiConfig}>
    <div 
        className={`min-h-screen p-4 lg:p-10 flex flex-col items-center transition-colors duration-500 pb-32`}
        style={{ 
            backgroundColor: uiConfig.appBgColor,
            color: uiConfig.textColor,
            gap: `${uiConfig.gap}px` 
        }}
    >
      
      {activeModal && <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md" onClick={() => setActiveModal(null)}><div className={`relative w-full max-w-3xl max-h-[85vh] ${mode.modalBg} border ${mode.modalBorder} rounded-3xl overflow-y-auto flex flex-col shadow-2xl`} onClick={e => e.stopPropagation()}><ModuleInfo moduleId={activeModal} onClose={() => setActiveModal(null)} theme={theme} mode={mode} /></div></div>}

      {/* STYLE EDITOR */}
      {showStyleEditor && (
          <StyleEditor 
              config={uiConfig} 
              onChange={setUiConfig} 
              onClose={() => setShowStyleEditor(false)}
              onReset={() => setUiConfig(DEFAULT_UI_CONFIG)}
          />
      )}
      
      {/* BREATH PACER DOCK */}
      {isPacerDocked && (
        <div className={`fixed bottom-0 left-0 right-0 z-[100] ${mode.dockBar} backdrop-blur-xl shadow-[0_-10px_40px_rgba(0,0,0,0.3)] animate-in slide-in-from-bottom-full duration-500`}>
             <div className="max-w-4xl mx-auto flex items-center justify-between px-6 py-3">
                <div className="flex items-center gap-6">
                    <div className="relative w-10 h-10 flex items-center justify-center">
                        <div className={`absolute inset-0 rounded-full border ${theme.border} opacity-30`} />
                        <div className={`w-full h-full bg-cyan-400 rounded-full transition-transform duration-100 ease-linear opacity-50`} style={{ transform: `scale(${0.3 + (pacerState.progress * 0.7)})` }} />
                    </div>
                    <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold uppercase tracking-widest ${theme.primary}`}>{pacerState.phase}</span>
                            <span className={`text-[10px] font-mono ${mode.muted}`}>{(60/(breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut)).toFixed(1)} BPM</span>
                        </div>
                        <span className={`text-2xl font-light tracking-tighter ${mode.text} tabular-nums leading-none`}>
                            {pacerState.timeLeft.toFixed(1)}<span className="text-[10px] text-slate-500 font-bold ml-1">s</span>
                        </span>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                     <button onClick={togglePacer} className={`w-10 h-10 flex items-center justify-center rounded-full ${isPacerRunning ? 'bg-cyan-500 text-white shadow-lg shadow-cyan-500/40' : `${mode.iconBg} ${mode.text} border ${mode.modalBorder}`} transition-all`}>
                        {isPacerRunning ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </button>
                    <button onClick={() => setIsPacerDocked(false)} className={`w-10 h-10 flex items-center justify-center rounded-full ${mode.iconBg} ${mode.muted} hover:${mode.text} border ${mode.modalBorder} transition-all`} title="Restore">
                        <Maximize2 size={16} />
                    </button>
                </div>
            </div>
        </div>
      )}

      <header className="w-full flex flex-col items-center mb-6 text-center relative z-10">
        
        {/* NEW COMPOSITE LOGO LAYOUT */}
        <div className="flex items-center justify-center gap-6 mb-8 select-none">
            {/* Left: Heart Graphic */}
            <div className="transform hover:scale-110 transition-transform duration-700 ease-out cursor-pointer">
                <CustomHeart 
                    style={{ 
                        height: 100, 
                        width: 'auto', 
                        color: uiConfig.primaryColor, 
                        filter: `drop-shadow(0 0 30px ${uiConfig.primaryColor}40)` 
                    }} 
                />
            </div>

            {/* Right: Typography Stack */}
            <div className="flex flex-col">
                {/* Top Row: "The" (Left aligned) */}
                <span className={`text-xs font-bold uppercase tracking-[0.3em] ${mode.muted} text-left ml-1 mb-[-4px]`}>
                    The
                </span>
                
                {/* Middle Row: "HeART" */}
                <h1 
                    className={`text-7xl md:text-8xl font-black tracking-tighter leading-[0.8] ${getFontClass()}`}
                >
                    <span 
                        style={{ 
                            color: uiConfig.primaryColor,
                            textShadow: `0 0 40px ${uiConfig.primaryColor}40`
                        }}
                    >
                        He
                    </span>
                    <span className="text-white drop-shadow-lg">ART</span>
                </h1>

                {/* Bottom Row: "App" (Right aligned) */}
                <span className={`text-xs font-bold uppercase tracking-[0.3em] ${mode.muted} text-right mr-1 mt-[-4px]`}>
                    App
                </span>
            </div>
        </div>

        <p className={`text-[10px] font-bold uppercase tracking-[0.5em] ${mode.subtext} mb-8 opacity-60`}>
            Art is Everything
        </p>
        
        <div className={`relative z-[60] flex items-center gap-6 px-8 py-3 rounded-full border ${mode.modalBorder} ${mode.iconBg} backdrop-blur-xl shadow-lg mb-4`}>
            {/* NEW PRESET SELECTOR */}
            <div className="relative">
                <button 
                  onClick={() => setIsPresetMenuOpen(!isPresetMenuOpen)}
                  className={`flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest ${mode.muted} hover:${mode.text} transition-colors pr-4 border-r border-slate-500/20`}
                >
                   <Palette size={14} />
                   <span>Preset</span>
                   <ChevronDown size={10} className={`transition-transform duration-200 ${isPresetMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                
                {isPresetMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setIsPresetMenuOpen(false)} />
                        <div className={`absolute left-0 top-full mt-2 w-48 ${mode.modalBg} border ${mode.modalBorder} rounded-xl shadow-2xl overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-200 flex flex-col p-1`}>
                            {FACTORY_PRESETS.map(p => (
                                <button
                                    key={p.id}
                                    onClick={() => {
                                        setUiConfig(p.config);
                                        setIsPresetMenuOpen(false);
                                    }}
                                    className={`text-left px-3 py-2 text-[9px] font-bold uppercase tracking-wider rounded-lg transition-colors hover:bg-white/10 ${mode.text}`}
                                >
                                    {p.name}
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </div>

            <button onClick={() => setShowStyleEditor(!showStyleEditor)} className={`text-slate-500 hover:${mode.text} transition-colors ${showStyleEditor ? 'text-cyan-400' : ''}`} title="UI Console"><Sliders size={14} /></button>
            <button onClick={() => setActiveModal('info')} className={`text-slate-500 hover:${mode.text} transition-colors`} title="User Guide"><BookOpen size={14} /></button>
        </div>

        <div className="relative z-50">
            <button onClick={() => setIsLayoutMenuOpen(!isLayoutMenuOpen)} className={`flex items-center gap-2 px-6 py-2 rounded-full border ${mode.modalBorder} ${mode.iconBg} backdrop-blur-xl shadow-lg text-[10px] font-bold uppercase tracking-widest ${mode.muted} hover:${mode.text} transition-all`}>
                <Layout size={14} />
                <span>{activeLayout.name}</span>
                <ChevronDown size={10} className={`transition-transform ${isLayoutMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            
            {isLayoutMenuOpen && (
                <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsLayoutMenuOpen(false)} />
                    <div className={`absolute left-1/2 -translate-x-1/2 top-full mt-2 w-64 ${mode.modalBg} border ${mode.modalBorder} rounded-xl shadow-2xl overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-200`}>
                        <div className="p-2 space-y-1">
                            <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2 block">Protocol Presets</span>
                            {PRESET_LAYOUTS.map(layout => (
                                <button key={layout.id} onClick={() => { setActiveLayoutId(layout.id); setIsLayoutMenuOpen(false); }} className={`w-full text-left px-3 py-2 text-[10px] font-bold uppercase tracking-wider rounded-lg flex items-center justify-between group transition-colors hover:bg-slate-800 ${activeLayoutId === layout.id ? 'bg-white/10' : ''}`}>
                                    <span>{layout.name}</span>
                                    {activeLayoutId === layout.id && <Check size={12} />}
                                </button>
                            ))}
                        </div>
                    </div>
                </>
            )}
        </div>
      </header>
      {isSimulating && (<div className="flex items-center gap-2 mb-8 bg-yellow-500/10 border border-yellow-500/30 text-yellow-500 px-4 py-2 rounded-full animate-pulse"><Zap size={14} /><span className="text-[10px] font-bold uppercase tracking-widest">Simulation Active</span></div>)}
      <div className="flex gap-4 mb-6">
        {(!isConnected && !isSimulating) ? (
          <>
            <button 
              onClick={connectBluetooth} 
              disabled={isConnecting} 
              className={`flex items-center gap-3 px-8 py-4 rounded-xl font-bold uppercase tracking-widest text-xs transition-all duration-300 hover:scale-105`}
              style={{
                backgroundColor: uiConfig.primaryColor,
                boxShadow: `0 0 20px ${uiConfig.primaryColor}40`,
                color: getLuminance(uiConfig.primaryColor) > 0.6 ? '#000' : '#fff'
              }}
            >
                {isConnecting ? 'Linking...' : 'Connect HR Monitor'}
            </button>
            <button onClick={() => setIsSimulating(true)} className={`flex items-center gap-3 px-8 py-4 ${mode.iconBg} border ${mode.modalBorder} ${mode.muted} rounded-xl font-bold uppercase tracking-widest text-xs`}>Simulator</button>
          </>
        ) : (
          <button onClick={() => { setIsConnected(false); setIsSimulating(false); resetSession(); }} className={`flex items-center gap-6 px-6 py-3 ${mode.iconBg} border ${theme.border}/30 rounded-2xl`}><div className={`flex items-center gap-3`} style={{ color: uiConfig.primaryColor }}><Activity size={18} className="animate-pulse" /><span className="font-bold uppercase text-[10px] tracking-widest">Active</span></div><span className="text-[10px] text-slate-500 font-bold uppercase">{isSimulating ? 'Stop Simulation' : 'End Session'}</span></button>
        )}
      </div>
      {error && <div className="w-full max-w-xl bg-red-950/20 border border-red-500/30 p-4 rounded-xl text-red-200 mb-8 flex items-center gap-4"><ShieldAlert size={20} className="text-red-500" />{error}</div>}
      
      <main 
          className="w-full max-w-4xl flex flex-col"
          style={{ gap: `${uiConfig.gap}px` }}
      >
          {moduleOrder.map((id, idx) => (
             <div key={id} className="relative group transition-all duration-500 ease-out">
                <div className={`absolute -top-4 left-0 right-0 h-1.5 bg-cyan-400 shadow-[0_0_20px_#22d3ee] rounded-full z-50 pointer-events-none transition-all duration-300 ${dragOverIndex === idx ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'}`} />
                <div className={`transition-all duration-300 ${dragOverIndex === idx ? 'translate-y-2' : ''}`}>
                    {renderModule(id, idx)}
                </div>
             </div>
          ))}
          
          {dormantOrder.length > 0 && (
              <div 
                  className="flex flex-col mt-12 opacity-60 grayscale transition-all hover:grayscale-0 hover:opacity-100"
              >
                  <div className="flex items-center gap-4 px-4"><div className="h-px bg-slate-800 flex-1" /><span className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-700">System Dormant</span><div className="h-px bg-slate-800 flex-1" /></div>
                  {dormantOrder.map((id, idx) => (
                      <div key={id}>
                          {renderModule(id, idx + moduleOrder.length)}
                      </div>
                  ))}
              </div>
          )}
      </main>
      <footer className="mt-20 text-center max-w-2xl px-4"><div className="h-px w-20 bg-slate-800 mx-auto mb-6" /><p className={`text-[10px] ${mode.muted} uppercase tracking-[0.2em]`}>Non-destructive charge compression and phase-conjugate optics.</p></footer>
    </div>
    </StyleContext.Provider>
  );
};
