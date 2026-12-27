import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  Expand,
  Heart,
  HeartPulse,
  Info,
  Play,
  ShieldAlert,
  Sparkles,
  Square,
  Waves,
  Wind
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { GlobalLensContext } from '../shared/DualLensCard';
import { ModuleAudioPopover } from '../shared/ModuleAudioPopover';
import { ModuleHowToDrawer } from '../shared/ModuleHowToDrawer';
import { CoachingCueBar } from '../shared/ModuleTemplatePrimitives';
import { getModuleHowToGuide } from '../../data/moduleHowToGuides';
import {
  detectSampleShift,
  glide,
  sampleMonotoneCubic,
  smoothGaussian1D,
  traceMonotoneSplineReverse,
  WaveformFluid
} from '../../services/superfluidSpectrum';
import { SteadyFrame } from '../../services/steadyFrame';
import { useShownHeartRate } from '../../hooks/useSettled';
import { useCalmReadout, useCalmSnapshot } from '../../hooks/useCalmReadout';
import { getPhoneHeartLabel } from '../../services/phoneHeartSource';
import { resolveHomeSourceLabel } from '../../services/signalLabels';
import { formatStaleHeartRateAriaLabel } from '../../services/heartRateStaleness';
import { pacedBreathVolume } from '../../services/mayerDsp';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { computeOptimalResonance, loadCoherenceSessions } from '../../services/coherenceMemory';
import { getPersonalResonanceProfile, subscribePersonalResonanceProfile } from '../../services/resonanceProfileStore';
import { synthesizeHolisticState } from '../../services/holisticDashboardDsp';
import { loadVagalLog, savedVagalAge } from '../../services/vagalAgeNorms';
import { MODULE_MAP } from '../../config/moduleCatalog';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { wrapCanvasText } from '../../services/canvasText';
import { getActiveHeartTheme, getActiveThemeCanvasPalette, subscribeActiveTheme, readableInk } from '../../services/themeRuntime';
import { SculptedBalanceDial } from '../shared/SculptedBalanceDial';
import { PulseTapDetector, type PulseTapReading } from '../../services/pulseTapDetector';
import {
  type ExperienceDoor,
  type QuickBreathProtocolId
} from '../../services/workspacePrefs';
import type {
  CalmPracticeEntry,
  HowIFeelTag,
  PracticeContextTag,
  SessionDurationSec
} from '../../services/calmSessionJournal';
import type { AlienChamberId, AlienLookIndex } from '../alien/alienTypes';
import { swingLine } from '../../services/coherenceTraining';
import { useGuideLock } from '../../hooks/useTraining';
import { TodayCard } from './home/TodayCard';
import { TrainingMeter } from './home/TrainingMeter';
import {
  SessionCompleteCard
} from './CalmRetentionWidgets';
import type { ConsolidatedSuiteId } from '../../services/engineCapabilities';
import type {
  BreathPhase,
  DiagnosticsMetrics,
  MayerWaveMetrics,
  SpectralMetrics,
  SyntropyMetrics,
  VagalMetrics
} from '../../types';

const QUICK_CADENCES = [4.5, 5.0, 5.5, 6.0, 6.5, 7.0];
const WAVE_WINDOW_SEC = 54;
const HEART_FS = 4;
const BREATH_FS = 35;
const CONVEYOR_LAG_SEC = 1.15;

export interface PrimaryBiofeedbackDashboardProps {
  id: string;
  index: number;
  bpm: number;
  heartRateOnly?: boolean;
  waveform: { i: number; v: number }[];
  spectrum: { f: number; p: number }[];
  diagnostics: DiagnosticsMetrics;
  vagal: VagalMetrics;
  spectral: SpectralMetrics;
  mayer: MayerWaveMetrics;
  syntropy: SyntropyMetrics;
  resonantFreq: number;
  pacerState: { phase: BreathPhase; progress: number; timeLeft: number; totalProgress: number };
  breathConfig: { inhale: number; holdIn: number; exhale: number; holdOut: number };
  isPacerRunning: boolean;
  onTogglePacer: () => void;
  onSetPacerRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer: () => void;
  onOpenSuite: (suiteId: ConsolidatedSuiteId, tabId?: string) => void;
  isConnected: boolean;
  isSimulating: boolean;
  isReplaying?: boolean;
  isHrStale?: boolean;
  epochRejected: boolean;
  artifactRate: number;
  // Front-Door Calm Sanctuary Controls
  experienceDoor?: ExperienceDoor;
  onSelectDoor?: (door: ExperienceDoor) => void;
  welcomed?: boolean;
  onDismissWelcome?: () => void;
  activeProtocol?: QuickBreathProtocolId;
  protocolRemainingSec?: number | null;
  onSelectProtocol?: (id: QuickBreathProtocolId) => void;
  showDeepMetrics?: boolean;
  onToggleDeepMetrics?: () => void;
  isCameraActive?: boolean;
  onToggleCamera?: () => void;
  onConnectBluetooth?: () => void;
  onCancelConnect?: () => void;
  isConnecting?: boolean;
  btError?: string | null;
  onToggleSim?: () => void;
  isPulseTapMode?: boolean;
  onTogglePulseTap?: () => void;
  onPulseTapBpmChange?: (bpm: number | null) => void;
  wakeLockActive?: boolean;
  // Stage 2 Closed-Loop Retention, Timers, Haptics & Sweet-Spot Finder
  calmJournal?: CalmPracticeEntry[];
  completedEntry?: CalmPracticeEntry | null;
  sessionDurationSec?: SessionDurationSec;
  onSelectSessionDuration?: (sec: SessionDurationSec) => void;
  sessionElapsedSec?: number;
  onFinishSession?: () => void;
  onUpdateEntryMeta?: (id: string, patch: { feeling?: HowIFeelTag; contextTag?: PracticeContextTag }) => void;
  onUndoEntry?: (id: string) => void;
  onDismissCompletedEntry?: () => void;
  onEnterSpotlight?: (chamberId: AlienChamberId, lookIndex: AlienLookIndex) => void;
  palmHapticsEnabled?: boolean;
  onTogglePalmHaptics?: () => void;
  onExportSessionPng?: () => void;
  onStartProgramSession?: () => void;
  onOpenSweetSpot?: () => void;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart?: (e: React.DragEvent, index: number) => void;
  onDragOver?: (e: React.DragEvent, index: number) => void;
  onDrop?: (e: React.DragEvent, index: number) => void;
  isDragOver?: boolean;
  mode: any;
  theme?: any;
  isDarkMode: boolean;
  /** Frameless 2-card Home view (no outer ModuleWrapper box, no duplicate pacer strip, no bottom lab grid). */
  framelessHome?: boolean;
}

/**
 * Primary Holistic Biofeedback Console (Module #0 / Default Landing Instrument).
 *
 * Operates as one unified biofeedback device combining:
 *  - 60 fps PLL-locked Mayer/RSA liquid wave surfer + 5-layer heart-breath coupling glow
 *  - Inline 1-click resonance breath pacer + Empirical-Bayes personal cadence lock
 *  - Global C-GRASP + Kamath SQI + Costa HRF Paradox clinical safety strip
 *  - 6 Core Autonomic Pillars (HR/cRMSSD, Mayer/CGSA, DDFA HRVT1/HRVT2 Gauge,
 *    Berntson + HDIG BAND Drive, PRSA DC/AC + HRF + PB-RSA, O-Info/PID + DistEn + Syntropy)
 *  - 10-Suite Live Observatory quick-launch dock
 */
export const PrimaryBiofeedbackDashboard: React.FC<PrimaryBiofeedbackDashboardProps> = ({
  id,
  index,
  bpm,
  heartRateOnly = false,
  waveform,
  spectrum,
  diagnostics: liveDiagnostics,
  vagal: liveVagal,
  spectral: liveSpectral,
  mayer: liveMayer,
  syntropy: liveSyntropy,
  resonantFreq,
  pacerState,
  breathConfig,
  isPacerRunning,
  onTogglePacer,
  onSetPacerRate,
  onStopPacer,
  onOpenSuite,
  isConnected,
  isSimulating,
  isReplaying = false,
  isHrStale = false,
  epochRejected,
  artifactRate,
  experienceDoor = 'calm',
  onSelectDoor,
  welcomed = true,
  onDismissWelcome,
  activeProtocol = 'heart_resonance',
  protocolRemainingSec = null,
  onSelectProtocol,
  showDeepMetrics = true,
  onToggleDeepMetrics,
  isCameraActive = false,
  onToggleCamera,
  onConnectBluetooth,
  onCancelConnect,
  isConnecting = false,
  btError = null,
  onToggleSim,
  isPulseTapMode = false,
  onTogglePulseTap,
  onPulseTapBpmChange,
  wakeLockActive = false,
  calmJournal = [],
  completedEntry = null,
  sessionDurationSec = 120,
  onSelectSessionDuration,
  sessionElapsedSec = 0,
  onFinishSession,
  onUpdateEntryMeta,
  onUndoEntry,
  onDismissCompletedEntry,
  onEnterSpotlight,
  palmHapticsEnabled = false,
  onTogglePalmHaptics,
  onExportSessionPng,
  onStartProgramSession,
  onOpenSweetSpot,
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
  isDarkMode,
  framelessHome = false
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId, setFocusedModuleId } = useContext(ModuleFocusContext);
  const isIntuitive = globalLens === 'INTUITIVE';
  const isHidden = isMinimized && focusedModuleId !== id;

  // Everything printed here follows one set of measurements that turns over on the calm tick
  // (services/calmReadout.ts). The wave and the spectrum are drawn from the live data.
  const diagnostics = useCalmSnapshot(liveDiagnostics);
  const vagal = useCalmSnapshot(liveVagal);
  const spectral = useCalmSnapshot(liveSpectral);
  const mayer = useCalmSnapshot(liveMayer);
  const syntropy = useCalmSnapshot(liveSyntropy);

  const [useHrCorrected, setUseHrCorrected] = useState(false);
  const [showHomeHowTo, setShowHomeHowTo] = useState(false);
  const [selectedCadence, setSelectedCadence] = useState<number>(() =>
    resonantFreq >= 4 && resonantFreq <= 8 ? Number(resonantFreq.toFixed(1)) : 5.5
  );
  const [themeVersion, setThemeVersion] = useState(0);
  const [personalProfile, setPersonalProfile] = useState(() => getPersonalResonanceProfile());
  useEffect(() => subscribePersonalResonanceProfile(setPersonalProfile), []);
  const tapDetectorRef = useRef<PulseTapDetector>(new PulseTapDetector());
  const [tapReading, setTapReading] = useState<PulseTapReading>(() => tapDetectorRef.current.getState());

  const handlePulseTap = React.useCallback(() => {
    const next = tapDetectorRef.current.tap(Date.now());
    setTapReading(next);
    onPulseTapBpmChange?.(next.bpm);
  }, [onPulseTapBpmChange]);

  const handleResetPulseTap = React.useCallback(() => {
    tapDetectorRef.current.reset();
    setTapReading(tapDetectorRef.current.getState());
    onPulseTapBpmChange?.(null);
  }, [onPulseTapBpmChange]);

  useEffect(() => {
    const cyc = breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
    if (cyc > 1) {
      setSelectedCadence(Number((60 / cyc).toFixed(1)));
    }
  }, [breathConfig]);

  useEffect(() => {
    if (!isPulseTapMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      handlePulseTap();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPulseTapMode, handlePulseTap]);

  useEffect(() => {
    return subscribeActiveTheme(() => setThemeVersion(v => v + 1));
  }, []);

  const dockedBreath = useDockedBreathSnapshot();
  const pacerActive = Boolean(isPacerRunning || dockedBreath?.isRunning);
  const activeBreathBpm = useMemo(() => {
    if (dockedBreath?.isRunning && dockedBreath.rateBpm && dockedBreath.rateBpm > 2) {
      return dockedBreath.rateBpm;
    }
    const cyc = breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
    if (isPacerRunning && cyc > 1) return 60 / cyc;
    return selectedCadence;
  }, [dockedBreath, isPacerRunning, breathConfig, selectedCadence]);

  // Personal Empirical-Bayes cadence recommendation from Coherence Memory, overridden immediately when Sweet-Spot Finder locks a profile
  const optimalRec = useMemo(() => {
    let baseRec: ReturnType<typeof computeOptimalResonance> | null = null;
    try {
      const records = loadCoherenceSessions();
      baseRec = computeOptimalResonance(records);
    } catch {
      baseRec = null;
    }
    if (personalProfile && personalProfile.rateBpm > 0) {
      const cycleSec = 60 / personalProfile.rateBpm;
      const exhRatio = personalProfile.exhaleRatio > 0 && personalProfile.exhaleRatio < 0.85 ? personalProfile.exhaleRatio : 0.58;
      const inhSec = Math.round(cycleSec * (1 - exhRatio) * 10) / 10;
      const exhSec = Math.round(cycleSec * exhRatio * 10) / 10;
      if (baseRec) {
        return {
          ...baseRec,
          hasEnoughData: true,
          recommendedCadenceBpm: personalProfile.rateBpm,
          recommendedInhaleSec: inhSec,
          recommendedExhaleSec: exhSec
        };
      }
      return {
        hasEnoughData: true,
        confidence: 'HIGH' as const,
        recommendedCadenceBpm: personalProfile.rateBpm,
        recommendedInhaleSec: inhSec,
        recommendedExhaleSec: exhSec,
        expectedCoherenceGain: 0,
        bestCircadianWindow: null,
        windowRecommendedCadenceBpm: null,
        trendDeltaCoherence: null,
        trendDeltaRmssd: null,
        cadenceBins: [],
        rationale: 'Locked from personal Sweet-Spot Finder.',
        intuitiveRationale: 'Locked from your Sweet-Spot Finder.'
      };
    }
    return baseRec;
  }, [isConnected, isSimulating, personalProfile]);

  const hasLiveSignal = bpm > 0 && waveform.length > 0;
  const shownBpm = useShownHeartRate(bpm);
  // Slow breathing makes a heart read younger, so Home shows only the last saved natural reading
  const [heartAge] = useState(() => savedVagalAge(loadVagalLog()));

  const guideLock = useGuideLock();
  const holisticNow = useMemo(
    () =>
      synthesizeHolisticState({
        bpm,
        diagnostics,
        vagal,
        spectral,
        mayer,
        syntropy,
        targetBreathBpm: activeBreathBpm,
        pacerActive,
        guideLock,
        epochRejected,
        artifactRate,
        hasLiveSignal,
        heartRateOnly
      }),
    [
      bpm,
      diagnostics,
      vagal,
      spectral,
      mayer,
      syntropy,
      activeBreathBpm,
      pacerActive,
      guideLock,
      epochRejected,
      artifactRate,
      hasLiveSignal,
      heartRateOnly
    ]
  );
  const holistic = useCalmReadout(holisticNow);

  // --- 60 fps PLL-locked Liquid Heart-Breath Wave Surfer ---
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fluidRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: 216, windowSec: WAVE_WINDOW_SEC, omega: 5.0 })
  );
  const prevRawRef = useRef<number[]>([]);
  const smoothedRef = useRef<Float64Array>(new Float64Array(0));
  const packetIdRef = useRef<number>(0);
  const lastPacketMsRef = useRef<number>(0);
  const anchorTimeMsRef = useRef<number>(0);
  const waveFrameRef = useRef<SteadyFrame>(new SteadyFrame(10, 45));
  const breathBufRef = useRef<Float32Array>(new Float32Array(Math.ceil(WAVE_WINDOW_SEC * BREATH_FS) + 32));
  const breathCountRef = useRef<number>(0);
  const lastBreathSampleMsRef = useRef<number>(0);
  const breathPhaseCyclesRef = useRef<number>(0);
  const smoothBreathRateRef = useRef<number>(6.0);

  const liveRef = useRef({
    bpm,
    mayerLockPct: holisticNow.mayerLockPct,
    pacerActive,
    activeBreathBpm,
    pacerState,
    breathConfig,
    isDarkMode,
    hasLiveSignal,
    hasFeed: isConnected || isSimulating,
    ownBreathBpm: liveDiagnostics.ownBreathBpm ?? 0
  });
  liveRef.current = {
    bpm,
    mayerLockPct: holisticNow.mayerLockPct,
    pacerActive,
    activeBreathBpm,
    pacerState,
    breathConfig,
    isDarkMode,
    hasLiveSignal,
    hasFeed: isConnected || isSimulating,
    ownBreathBpm: liveDiagnostics.ownBreathBpm ?? 0
  };

  // Ingest incoming 4 Hz HR waveform into PLL-locked fluid buffer
  useEffect(() => {
    if (!waveform || waveform.length < 4) {
      prevRawRef.current = [];
      smoothedRef.current = new Float64Array(0);
      fluidRef.current.reset();
      return;
    }
    const raw = waveform.map(p => (p.v > 220 ? 60000 / Math.max(250, Math.min(2500, p.v)) : p.v));
    const prev = prevRawRef.current;
    const shift = prev.length >= 4 ? detectSampleShift(prev, raw, 24) : 0;
    const now = performance.now();

    if (prev.length === 0) {
      smoothedRef.current = smoothGaussian1D(raw, 1.35);
      fluidRef.current.reset();
      waveFrameRef.current.reset();
      anchorTimeMsRef.current = now;
      lastPacketMsRef.current = now;
      packetIdRef.current += 1;
    } else if (shift > 0) {
      smoothedRef.current = smoothGaussian1D(raw, 1.35);
      const advancedAnchor = anchorTimeMsRef.current + (shift / HEART_FS) * 1000;
      anchorTimeMsRef.current = advancedAnchor + 0.04 * (now - advancedAnchor);
      lastPacketMsRef.current = now;
      packetIdRef.current += 1;
    } else if (now - lastPacketMsRef.current > 3000) {
      smoothedRef.current = smoothGaussian1D(raw, 1.35);
      anchorTimeMsRef.current = now;
      lastPacketMsRef.current = now;
      packetIdRef.current += 1;
    }
    prevRawRef.current = raw;
  }, [waveform]);

  // 60 fps canvas render loop (paused automatically when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    let rafId = 0;
    let lastFrameMs = performance.now();

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
      lastFrameMs = now;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.round(rect.width * dpr);
      const ch = Math.round(rect.height * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);

      const W = rect.width;
      const H = rect.height;
      const st = liveRef.current;
      const cp = getActiveThemeCanvasPalette();

      // Clear background with subtle physical well finish
      ctx.fillStyle = cp.canvasBg;
      ctx.fillRect(0, 0, W, H);
      if (cp.wellStyle === 'leather') {
        const lGrad = ctx.createRadialGradient(W * 0.5, H * 0.25, H * 0.1, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
        lGrad.addColorStop(0, 'rgba(255, 214, 158, 0.045)');
        lGrad.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
        ctx.fillStyle = lGrad;
        ctx.fillRect(0, 0, W, H);
      } else if (cp.wellStyle === 'oled' || cp.wellStyle === 'sapphire') {
        const gSheen = ctx.createLinearGradient(0, 0, W * 0.72, H * 0.85);
        gSheen.addColorStop(0, cp.wellStyle === 'oled' ? 'rgba(255, 255, 255, 0.055)' : 'rgba(220, 232, 250, 0.045)');
        gSheen.addColorStop(0.38, 'rgba(255, 255, 255, 0.0)');
        ctx.fillStyle = gSheen;
        ctx.fillRect(0, 0, W, H);
      }

      // Subtle clinical grid
      ctx.strokeStyle = cp.gridLine;
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const gy = (H * i) / 4;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
        ctx.stroke();
      }

      // Advance 35 Hz visual breath buffer (snap clock if resumed after >1s tab hide)
      const breathStepMs = 1000 / BREATH_FS;
      if (lastBreathSampleMsRef.current === 0 || now - lastBreathSampleMsRef.current > 1000) {
        lastBreathSampleMsRef.current = now - breathStepMs;
      }
      const bBuf = breathBufRef.current;
      const maxSteps = Math.min(6, Math.floor((now - lastBreathSampleMsRef.current) / breathStepMs));
      const breathStepSec = breathStepMs / 1000;
      for (let s = 0; s < maxSteps; s++) {
        lastBreathSampleMsRef.current += breathStepMs;
        const targetRate = Math.max(
          3.5,
          Math.min(18, st.pacerActive ? st.activeBreathBpm : st.ownBreathBpm > 3 ? st.ownBreathBpm : st.activeBreathBpm)
        );
        smoothBreathRateRef.current = glide(smoothBreathRateRef.current, targetRate, 0.8, breathStepSec);
        breathPhaseCyclesRef.current =
          (breathPhaseCyclesRef.current + (smoothBreathRateRef.current / 60) * breathStepSec) % 1;
        let breathVal = 0.5;
        const snap = breathSessionBridge.getSnapshot();
        if (snap?.isRunning) {
          breathVal = Math.max(0, Math.min(1, (snap.orbScale - 0.28) / 0.72));
        } else if (st.pacerActive) {
          const cyc = Math.max(1, st.breathConfig.inhale + st.breathConfig.holdIn + st.breathConfig.exhale + st.breathConfig.holdOut);
          const inhFrac = Math.max(0.25, Math.min(0.65, st.breathConfig.inhale / cyc));
          const cycProg = ((st.pacerState.totalProgress % 1) + 1) % 1;
          breathPhaseCyclesRef.current = cycProg;
          breathVal = pacedBreathVolume(cycProg, 60, inhFrac).volume;
        } else {
          // Integrate smoothed rate -> continuous phase (eliminates FM phase-teleport jump cuts)
          breathVal = pacedBreathVolume(breathPhaseCyclesRef.current, 60, 0.42).volume;
        }
        if (breathCountRef.current < bBuf.length) {
          bBuf[breathCountRef.current++] = breathVal;
        } else {
          bBuf.copyWithin(0, 1);
          bBuf[bBuf.length - 1] = breathVal;
        }
      }

      const padL = 12;
      const padR = 64; // 1-beat Breath Lead Preview horizon on right
      const padT = 18;
      const padB = 18;
      const plotW = Math.max(40, W - padL - padR);
      const plotH = Math.max(30, H - padT - padB);
      const nowX = padL + plotW;

      // Draw 1-beat Breath Lead Preview Surfing Horizon
      const previewGrad = ctx.createLinearGradient(nowX, 0, W, 0);
      previewGrad.addColorStop(0, `rgba(${cp.breathLineRgb}, ${cp.isDark ? 0.1 : 0.1})`);
      previewGrad.addColorStop(1, `rgba(${cp.breathLineRgb}, 0.0)`);
      ctx.fillStyle = previewGrad;
      ctx.fillRect(nowX, padT, padR - 4, plotH);

      // Vertical "NOW" cursor line
      ctx.strokeStyle = cp.cursorLine;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(nowX, padT);
      ctx.lineTo(nowX, H - padB);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw Breath guide curve (history + 1-beat future preview)
      const bCount = breathCountRef.current;
      const coupling = Math.max(0, Math.min(1, st.mayerLockPct / 100));
      if (bCount >= 4) {
        const bXs: number[] = [];
        const bYs: number[] = [];
        const samplesInWin = Math.min(bCount, Math.floor(WAVE_WINDOW_SEC * BREATH_FS));
        const stride = Math.max(1, Math.floor(samplesInWin / 140));
        for (let k = 0; k < samplesInWin; k += stride) {
          const idx = bCount - 1 - k;
          const ageSec = k / BREATH_FS;
          const x = nowX - (ageSec / WAVE_WINDOW_SEC) * plotW;
          const y = padT + (1 - bBuf[idx]) * plotH;
          bXs.push(x);
          bYs.push(y);
        }
        if (bXs.length >= 2) {
          ctx.save();
          ctx.beginPath();
          traceMonotoneSplineReverse(ctx, bXs, bYs, bXs.length);
          ctx.strokeStyle = st.pacerActive
            ? `rgba(${cp.breathLineRgb}, ${(0.5 + 0.35 * coupling).toFixed(2)})`
            : cp.cursorLine;
          ctx.lineWidth = st.pacerActive ? 1.8 : 1.25;
          ctx.setLineDash(st.pacerActive ? [] : [4, 4]);
          ctx.stroke();
          ctx.restore();
        }

        // Project upcoming +1-beat (~1.6 s) Breath Lead Preview curve into the right Surfing Horizon
        const previewSec = Math.max(1.2, 60 / Math.max(40, st.bpm || 60) * 1.6);
        const cycSec = st.pacerActive
          ? Math.max(1, st.breathConfig.inhale + st.breathConfig.holdIn + st.breathConfig.exhale + st.breathConfig.holdOut)
          : 60 / smoothBreathRateRef.current;
        const previewRateBpm = 60 / Math.max(1, cycSec);
        const inhFrac = st.pacerActive
          ? Math.max(0.25, Math.min(0.65, st.breathConfig.inhale / cycSec))
          : 0.42;
        const basePhaseCycles = st.pacerActive
          ? ((st.pacerState.totalProgress % 1) + 1) % 1
          : breathPhaseCyclesRef.current;

        ctx.save();
        ctx.beginPath();
        const nPrevPts = 20;
        for (let p = 0; p <= nPrevPts; p++) {
          const frac = p / nPrevPts;
          const fx = nowX + frac * (padR - 8);
          const fVol =
            p === 0
              ? bBuf[bCount - 1]
              : pacedBreathVolume(basePhaseCycles + (frac * previewSec * previewRateBpm) / 60, 60, inhFrac).volume;
          const fy = padT + (1 - fVol) * plotH;
          if (p === 0) ctx.moveTo(fx, fy);
          else ctx.lineTo(fx, fy);
        }
        ctx.strokeStyle = st.pacerActive ? `rgba(${cp.breathLineRgb}, 0.78)` : cp.cursorLine;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Live breath marker orb at NOW cursor
        const curBreathY = padT + (1 - bBuf[bCount - 1]) * plotH;
        ctx.fillStyle = st.pacerActive ? cp.breathLine : cp.cursorLine;
        ctx.beginPath();
        ctx.arc(nowX, curBreathY, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Draw 60 fps PLL-locked Heart Rate Fluid Wave + Coupling Glow
      const fluid = fluidRef.current;
      const smArr = smoothedRef.current;
      if (st.hasLiveSignal && smArr.length >= 4) {
        const elapsedSinceAnchor = Math.max(0, Math.min(CONVEYOR_LAG_SEC, (now - anchorTimeMsRef.current) / 1000));
        const nSm = smArr.length;
        const targetAtAge = (ageSec: number): number | null => {
          // Real-data conveyor shifted by CONVEYOR_LAG_SEC so the right tip never extrapolates
          const sampleAgeSec = ageSec + CONVEYOR_LAG_SEC - elapsedSinceAnchor;
          if (sampleAgeSec < 0) return null;
          const pos = nSm - 1 - sampleAgeSec * HEART_FS;
          if (pos < 0 || pos > nSm - 1) return null;
          return sampleMonotoneCubic(smArr, pos);
        };
        fluid.step(targetAtAge, dt, dt, packetIdRef.current);

        if (fluid.ready) {
          const vals = fluid.values;
          const cols = fluid.columns;
          const vStart = fluid.validStart;

          let lowest = Infinity;
          let highest = -Infinity;
          for (let k = vStart; k < cols; k++) {
            if (vals[k] < lowest) lowest = vals[k];
            if (vals[k] > highest) highest = vals[k];
          }
          const frame = waveFrameRef.current;
          frame.fit(lowest, highest, dt);

          const xs: number[] = [];
          const ys: number[] = [];
          for (let k = cols - 1; k >= vStart; k--) {
            const ageSec = fluid.ageOf(k);
            const x = nowX - (ageSec / WAVE_WINDOW_SEC) * plotW;
            const y = padT + (0.5 - 0.45 * frame.place(vals[k])) * plotH;
            xs.push(x);
            ys.push(y);
          }

          if (xs.length >= 3) {
            // 3-stop polychromatic horizontal gradient matching the active theme's approved palette
            const strokeGrad = ctx.createLinearGradient(padL, 0, nowX, 0);
            strokeGrad.addColorStop(0, cp.waveStops[0]);
            strokeGrad.addColorStop(0.55, cp.waveStops[1]);
            strokeGrad.addColorStop(1, cp.waveStops[2]);

            // Layer 1: Bioluminescent ribbon fill under curve
            ctx.save();
            ctx.beginPath();
            traceMonotoneSplineReverse(ctx, xs, ys, xs.length);
            ctx.lineTo(xs[0], H - padB);
            ctx.lineTo(xs[xs.length - 1], H - padB);
            ctx.closePath();
            const fillGrad = ctx.createLinearGradient(0, padT, 0, H - padB);
            fillGrad.addColorStop(0, cp.fillTopRgba);
            fillGrad.addColorStop(0.52, cp.fillMidRgba);
            fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
            ctx.fillStyle = fillGrad;
            ctx.fill();
            ctx.restore();

            // Layer 2: Soft coupling halo bloom
            ctx.save();
            ctx.beginPath();
            traceMonotoneSplineReverse(ctx, xs, ys, xs.length);
            ctx.strokeStyle = strokeGrad;
            ctx.globalAlpha = 0.24 + 0.28 * coupling;
            ctx.lineWidth = 5.0 + 3.2 * coupling;
            ctx.lineCap = 'round';
            ctx.stroke();
            ctx.restore();

            // Layer 3: Crisp polychromatic core filament
            ctx.save();
            ctx.beginPath();
            traceMonotoneSplineReverse(ctx, xs, ys, xs.length);
            ctx.strokeStyle = strokeGrad;
            ctx.lineWidth = 2.25;
            ctx.lineCap = 'round';
            ctx.stroke();
            ctx.restore();

            // Layer 4: Leading-edge convergence spark
            const headX = xs[0];
            const headY = ys[0];
            const glowR = 5 + 4 * coupling;
            const rad = ctx.createRadialGradient(headX, headY, 0, headX, headY, glowR * 2.1);
            rad.addColorStop(0, cp.isDark ? '#ffffff' : cp.waveSparkHex);
            rad.addColorStop(0.4, `rgba(${cp.waveSparkRgb}, 0.85)`);
            rad.addColorStop(1, `rgba(${cp.waveSparkRgb}, 0)`);
            ctx.fillStyle = rad;
            ctx.beginPath();
            ctx.arc(headX, headY, glowR * 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.fillStyle = cp.axisText;
        ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        const message = st.hasFeed
          ? 'Listening for your first heartbeats...'
          : 'Connect your sensor or tap Demo to see your live heart & breath wave';
        // Stay left of the NOW cursor and its breath preview, wrapping on narrow phones
        const maxTextW = plotW - 24;
        const lines = wrapCanvasText(s => ctx.measureText(s).width, message, maxTextW);
        lines.forEach((line, i) => {
          ctx.fillText(line, padL + plotW / 2, padT + plotH / 2 + (i - (lines.length - 1) / 2) * 17, maxTextW);
        });
      }

      // Labels
      ctx.fillStyle = cp.axisText;
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`-${WAVE_WINDOW_SEC}s`, padL, H - 5);
      ctx.textAlign = 'right';
      ctx.fillText('NOW', W - 8, H - 5);

      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isHidden, isPowered]);

  // --- 2nd Real-Time Canvas: Live Heart Rhythm Spectrum (0.02–0.40 Hz) ---
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (isHidden || !isPowered) return;
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(rect.width * dpr);
    const ch = Math.round(rect.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    const fMin = 0.02;
    const fMax = 0.40;
    const padL = 10;
    const padR = 10;
    const padT = 14;
    const padB = 20;
    const plotW = Math.max(40, W - padL - padR);
    const plotH = Math.max(30, H - padT - padB);
    const xOf = (f: number) => padL + ((f - fMin) / (fMax - fMin)) * plotW;

    const cp = getActiveThemeCanvasPalette();
    ctx.fillStyle = cp.canvasBg;
    ctx.fillRect(0, 0, W, H);
    if (cp.wellStyle === 'leather') {
      const lGrad = ctx.createRadialGradient(W * 0.5, H * 0.25, H * 0.1, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      lGrad.addColorStop(0, 'rgba(255, 214, 158, 0.04)');
      lGrad.addColorStop(1, 'rgba(0, 0, 0, 0.26)');
      ctx.fillStyle = lGrad;
      ctx.fillRect(0, 0, W, H);
    }

    // Highlighted resonance sweet-spot band (0.08-0.12 Hz = ~4.8-7.2 breaths/min)
    const bandX0 = xOf(0.08);
    const bandX1 = xOf(0.12);
    const bandGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    bandGrad.addColorStop(0, cp.calmZoneStartRgba);
    bandGrad.addColorStop(1, cp.calmZoneEndRgba);
    ctx.fillStyle = bandGrad;
    ctx.fillRect(bandX0, padT, bandX1 - bandX0, plotH);

    // Sweet-spot label
    ctx.fillStyle = cp.calmZoneText;
    ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isIntuitive ? 'CALM ZONE' : '0.10 Hz', (bandX0 + bandX1) / 2, padT + 9);

    // Subtle horizontal grid
    ctx.strokeStyle = cp.gridLine;
    ctx.lineWidth = 1;
    for (let i = 1; i <= 2; i++) {
      const gy = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(W - padR, gy);
      ctx.stroke();
    }

    const pts = (spectrum || []).filter(p => p.f >= fMin && p.f <= fMax && Number.isFinite(p.p) && p.p >= 0);
    if (hasLiveSignal && pts.length >= 4) {
      let maxP = 1e-6;
      let peakPt = pts[0];
      for (const p of pts) {
        if (p.p > maxP) {
          maxP = p.p;
          peakPt = p;
        }
      }

      const xs = pts.map(p => xOf(p.f));
      const ys = pts.map(p => padT + plotH - Math.min(1, p.p / (maxP * 1.12)) * (plotH - 8));

      // Glowing filled spectrum area
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(xs[0], padT + plotH);
      for (let i = 0; i < xs.length; i++) {
        if (i === 0) {
          ctx.lineTo(xs[i], ys[i]);
        } else {
          const mx = (xs[i - 1] + xs[i]) / 2;
          const my = (ys[i - 1] + ys[i]) / 2;
          ctx.quadraticCurveTo(xs[i - 1], ys[i - 1], mx, my);
        }
      }
      ctx.lineTo(xs[xs.length - 1], ys[ys.length - 1]);
      ctx.lineTo(xs[xs.length - 1], padT + plotH);
      ctx.closePath();
      const ridgeGrad = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
      ridgeGrad.addColorStop(0, cp.waveStops[0]);
      ridgeGrad.addColorStop(0.5, cp.waveStops[1]);
      ridgeGrad.addColorStop(1, cp.waveStops[2]);

      const areaGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      areaGrad.addColorStop(0, cp.fillTopRgba);
      areaGrad.addColorStop(0.55, cp.fillMidRgba);
      areaGrad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
      ctx.fillStyle = areaGrad;
      ctx.fill();

      // Soft outer spectrum glow
      ctx.beginPath();
      ctx.moveTo(xs[0], ys[0]);
      for (let i = 1; i < xs.length; i++) {
        const mx = (xs[i - 1] + xs[i]) / 2;
        const my = (ys[i - 1] + ys[i]) / 2;
        ctx.quadraticCurveTo(xs[i - 1], ys[i - 1], mx, my);
      }
      ctx.lineTo(xs[xs.length - 1], ys[ys.length - 1]);
      ctx.strokeStyle = ridgeGrad;
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 5;
      ctx.stroke();

      // Crisp polychromatic ridge line
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(xs[0], ys[0]);
      for (let i = 1; i < xs.length; i++) {
        const mx = (xs[i - 1] + xs[i]) / 2;
        const my = (ys[i - 1] + ys[i]) / 2;
        ctx.quadraticCurveTo(xs[i - 1], ys[i - 1], mx, my);
      }
      ctx.lineTo(xs[xs.length - 1], ys[ys.length - 1]);
      ctx.strokeStyle = ridgeGrad;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();

      // Peak glow dot
      const px = xOf(peakPt.f);
      const py = padT + plotH - Math.min(1, peakPt.p / (maxP * 1.12)) * (plotH - 8);
      const rad = ctx.createRadialGradient(px, py, 0, px, py, 10);
      rad.addColorStop(0, cp.isDark ? '#ffffff' : cp.waveSparkHex);
      rad.addColorStop(0.45, `rgba(${cp.waveSparkRgb}, 0.85)`);
      rad.addColorStop(1, `rgba(${cp.waveSparkRgb}, 0)`);
      ctx.fillStyle = rad;
      ctx.beginPath();
      ctx.arc(px, py, 10, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = cp.axisText;
      ctx.font = '11px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        isIntuitive ? 'Gathering rhythm waves...' : 'Waiting for HRV spectrum...',
        W / 2,
        padT + plotH / 2
      );
    }

    // Clean frequency / breath-rate axis ticks
    ctx.fillStyle = cp.axisText;
    ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    const ticks = isIntuitive
      ? [
          { f: 0.05, label: '3/m' },
          { f: 0.10, label: '6/m' },
          { f: 0.20, label: '12/m' },
          { f: 0.33, label: '20/m' }
        ]
      : [
          { f: 0.04, label: '0.04' },
          { f: 0.10, label: '0.10' },
          { f: 0.20, label: '0.20' },
          { f: 0.35, label: '0.35 Hz' }
        ];
    for (const tk of ticks) {
      ctx.fillText(tk.label, xOf(tk.f), H - 5);
    }
    ctx.restore();
  }, [spectrum, hasLiveSignal, isDarkMode, isIntuitive, isHidden, isPowered, themeVersion]);

  const activeTheme = getActiveHeartTheme();
  const activeCanvasPalette = getActiveThemeCanvasPalette();
  const displayAccentHex = holistic.irregularRhythmFlag
    ? holistic.accentHex
    : holistic.ready
      ? holistic.accentHex === '#2dd4bf' || holistic.accentHex === '#14b8a6' || holistic.accentHex === '#10b981'
        ? activeCanvasPalette.waveCore
        : holistic.accentHex === '#38bdf8' || holistic.accentHex === '#0ea5e9'
          ? activeCanvasPalette.primaryHex
          : holistic.accentHex === '#f59e0b'
            ? activeCanvasPalette.warmthHex
            : holistic.accentHex
      : activeCanvasPalette.primaryHex;

  // DDFA / Recovery Effort circular gauge geometry
  const ddfa = diagnostics.ddfa;
  const ddfaVal = ddfa?.ready ? ddfa.alphaT : diagnostics.alpha1Ready ? diagnostics.alpha1 : null;
  const ddfaNorm = ddfaVal !== null ? Math.max(0, Math.min(1, (ddfaVal - 0.3) / 1.1)) : 0;
  const ddfaStroke =
    ddfa?.hrvtZone === 'AEROBIC_BELOW_VT1' || ddfa?.hrvtZone === 'RESTING'
      ? '#2dd4bf'
      : ddfa?.hrvtZone === 'ANAEROBIC_ABOVE_VT2'
        ? '#fb7185'
        : ddfa?.hrvtZone === 'TRANSITION_VT1_VT2' || ddfa?.hrvtZone === 'RIGID_OVERLOAD'
          ? '#f59e0b'
          : '#64748b';
  const isAtRest = ddfa?.hrvtZone === 'RESTING';
  const effortPct = Math.round(diagnostics.effortPct ?? 0);
  const plainEffortLabel = !ddfa?.ready
    ? 'Measuring...'
    : isAtRest
      ? 'At Rest'
      : ddfa.hrvtZone === 'AEROBIC_BELOW_VT1'
        ? 'Easy Effort'
        : ddfa.hrvtZone === 'TRANSITION_VT1_VT2'
          ? 'Moderate Effort'
          : ddfa.hrvtZone === 'ANAEROBIC_ABOVE_VT2'
            ? 'High Strain'
            : 'Tight Control';
  const plainEffortSub = !ddfa?.ready
    ? 'Needs ~30s of beats'
    : isAtRest
      ? `${effortPct}% of your top heart rate`
      : ddfa.hrvtZone === 'AEROBIC_BELOW_VT1'
        ? 'You can keep this up'
        : ddfa.hrvtZone === 'TRANSITION_VT1_VT2'
          ? 'Active body load'
          : ddfa.hrvtZone === 'ANAEROBIC_ABOVE_VT2'
            ? 'Ease up to recover'
            : 'Soften your breathing';

  // LF/HF needs two minutes of beats and breathing above 9 a minute, or the breath sits in the slow band
  const isLfHfReadable =
    spectral.lfHfRatio > 0 &&
    !diagnostics.dynamicHrvGuardrails?.rsaInLfContaminated &&
    (diagnostics.sanitizerReport?.validNnBeats ?? 0) * diagnostics.meanRr >= 120_000;

  const hrc = diagnostics.hrCorrectedHrv;
  const shownRmssd = useHrCorrected && hrc?.ready ? hrc.correctedRmssd : vagal.rmssd;
  // The header's variation covers up to the last 360 beats
  const rmssdMinutes = Math.round(
    (Math.min(360, diagnostics.sanitizerReport?.validNnBeats ?? 0) * diagnostics.meanRr) / 60_000
  );
  const rmssdUnit = isIntuitive || rmssdMinutes < 1 ? 'ms' : `ms, ${rmssdMinutes} min`;
  const bivar = diagnostics.bivariateAutonomic;
  const hdig = diagnostics.hdigPointProcess;
  const prsa = diagnostics.shortTermPrsa;
  const hrf = diagnostics.costaHrf;
  const oInfo = diagnostics.highOrderInfo;
  const distEn = diagnostics.distEntropy;
  const cgsa = diagnostics.cgsa;

  // Derived visual percentages for clean intuitive bars
  const calmDrivePct = Math.round(
    Math.min(100, Math.max(0, hdig?.ready ? hdig.bandVagal : bivar?.parasympatheticAxis ?? 0))
  );
  const alertDrivePct = hdig?.sympatheticGatedSlowBreath
    ? 12
    : Math.round(Math.min(100, Math.max(0, hdig?.ready ? hdig.bandSympathetic : bivar?.sympatheticAxis ?? 0)));
  const smoothnessPct = hrf?.ready
    ? Math.round(Math.max(0, Math.min(100, 100 - Math.max(0, hrf.pip - 34) * 2.4)))
    : 0;
  const vagalBrakePct = prsa?.ready
    ? Math.round(Math.max(0, Math.min(100, ((prsa.dcMs - 2) / 20) * 100)))
    : shownRmssd > 0
      ? Math.round(Math.max(0, Math.min(100, (shownRmssd / 80) * 100)))
      : 0;
  const syncPct = Math.round(
    Math.max(
      0,
      Math.min(
        100,
        oInfo?.ready && !oInfo.isSurrogateProxy
          ? Math.min(100, Math.abs(oInfo.oInfoNats) * 180)
          : oInfo?.bivariateRespReady
            ? Math.min(100, (oInfo.bivariateRespMiNats ?? 0) * 180)
            : spectral.coherenceScore || 0
      )
    )
  );
  // The person's own breathing, never the guide's pace
  const breathRateDisplay = diagnostics.ownBreathBpm ?? 0;
  const swing = holistic.guideSwingBpm ? swingLine(holistic.guideSwingBpm) : null;

  const balanceRingR = 44;
  const balanceRingCirc = 2 * Math.PI * balanceRingR;
  const balanceRingFill = holistic.ready ? (holistic.holisticScore / 100) * balanceRingCirc : 0;
  const activePhaseText = pacerActive
    ? dockedBreath?.isRunning
      ? dockedBreath.phaseLabel
      : pacerState.phase === 'Inhale'
        ? 'Breathe In'
        : pacerState.phase === 'Exhale'
          ? 'Breathe Out'
          : 'Hold Softly'
    : null;

  const cardBg = 'heart-bento-card border-[rgb(var(--ht-border-rgb)/0.75)]';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  const launcherTitle = (suiteId: ConsolidatedSuiteId) =>
    isIntuitive
      ? getModuleIntuitiveCopy(suiteId)?.title ?? MODULE_MAP[suiteId]?.shortTitle ?? suiteId
      : MODULE_MAP[suiteId]?.shortTitle ?? suiteId;

  const suiteLaunchers: {
    suiteId: ConsolidatedSuiteId;
    title: string;
    metric: string;
    sub: string;
    accent: string;
  }[] = [
    {
      suiteId: 'master_vagal_hub',
      title: launcherTitle('master_vagal_hub'),
      metric: isIntuitive
        ? shownRmssd > 0
          ? `${shownRmssd.toFixed(0)} ms HRV`
          : 'Open'
        : prsa?.ready
          ? `DC ${prsa.dcMs.toFixed(1)} ms`
          : `RMSSD ${vagal.rmssd > 0 ? vagal.rmssd.toFixed(0) : '--'}`,
      sub: isIntuitive ? 'Heart calm, autonomic balance & stress tests' : '7 Vagal Labs · PRSA · HRF · Reflex Battery',
      accent: 'text-cyan-700 dark:text-cyan-400'
    },
    {
      suiteId: 'resonance_suite',
      title: launcherTitle('resonance_suite'),
      metric: isIntuitive
        ? `${Math.round(holistic.mayerLockPct)}% match`
        : `Lock ${holistic.mayerLockPct.toFixed(0)}%`,
      sub: isIntuitive ? 'Guided breathing pacer & sweet-spot finder' : 'Mayer, Sweeper, MBD/ICI, ARX, Breath Studio',
      accent: 'text-teal-700 dark:text-teal-400'
    },
    {
      suiteId: 'clinical_ecg_suite',
      title: launcherTitle('clinical_ecg_suite'),
      metric: isIntuitive
        ? `${shownBpm ?? '--'} bpm`
        : diagnostics.qtc > 0
          ? `QTc ${Math.round(diagnostics.qtc)} ms`
          : `${shownBpm ?? '--'} bpm`,
      sub: isIntuitive ? 'Live heartbeat trace, pulse wave & rhythm check' : 'ECG, Pulse, TWA, Phase Portrait, Carrier, 24h',
      accent: 'text-emerald-700 dark:text-emerald-400'
    },
    {
      suiteId: 'nonlinear_suite',
      title: launcherTitle('nonlinear_suite'),
      metric: isIntuitive
        ? plainEffortLabel
        : ddfaVal !== null
          ? `a(t) ${ddfaVal.toFixed(2)}`
          : `CI ${diagnostics.mse?.complexityIndex ? diagnostics.mse.complexityIndex.toFixed(1) : '--'}`,
      sub: isIntuitive ? 'Deep rhythm adaptability & recovery patterns' : 'DDFA-2, DistEn, Takens, RQA, Symbolic',
      accent: 'text-violet-700 dark:text-violet-400'
    },
    {
      suiteId: 'mechanics_somatic_suite',
      title: launcherTitle('mechanics_somatic_suite'),
      metric: isIntuitive
        ? `${Math.round(diagnostics.postureAngle || 0)}° tilt`
        : diagnostics.pepLatency > 0
          ? `PEP ${Math.round(diagnostics.pepLatency)} ms`
          : `Posture ${Math.round(diagnostics.postureAngle || 0)}°`,
      sub: isIntuitive ? 'Fingertip camera pulse, chest motion & stillness' : 'SCG, Spark-Thud, PPG/ΔPAT, Gait, Zero-Point',
      accent: 'text-amber-700 dark:text-amber-400'
    },
    {
      suiteId: 'acoustic_harmonic_suite',
      title: launcherTitle('acoustic_harmonic_suite'),
      metric: isIntuitive ? 'Audio' : diagnostics.harmonicInterval || 'Harmonics',
      sub: isIntuitive ? 'Voice mirror, harmonic tones & calming soundscapes' : 'Sonic Mirror, Planetary Tuner, Harmonics',
      accent: 'text-sky-700 dark:text-sky-400'
    },
    {
      suiteId: 'contemplative_lab_suite',
      title: launcherTitle('contemplative_lab_suite'),
      metric: isIntuitive ? 'Guided' : 'Exhale-HEP',
      sub: isIntuitive ? 'Heartbeat awareness, focus & time perception' : 'Bentov 7Hz, Interoception, Time, Oracle',
      accent: 'text-indigo-700 dark:text-indigo-400'
    },
    {
      suiteId: 'frontier_3d_suite',
      title: launcherTitle('frontier_3d_suite'),
      metric: isIntuitive ? '3D View' : `Twist ${diagnostics.hvmb?.apicalTwistDeg ? diagnostics.hvmb.apicalTwistDeg.toFixed(0) : '--'}°`,
      sub: isIntuitive ? 'Interactive 3D beating heart & dipole views' : 'HVMB 3D, Dipole Model, Heart-DNA, 4-Ch',
      accent: 'text-fuchsia-700 dark:text-fuchsia-400'
    },
    {
      suiteId: 'dyadic_memory_suite',
      title: launcherTitle('dyadic_memory_suite'),
      metric: optimalRec ? `${optimalRec.recommendedCadenceBpm.toFixed(1)}/m` : isIntuitive ? 'Journal' : 'Baselines',
      sub: isIntuitive ? 'Session history, two-person sync & solar weather' : 'Two-Heart Sync, NOAA Kp, Coherence Memory',
      accent: 'text-rose-700 dark:text-rose-400'
    },
    {
      suiteId: 'diagnostics_telemetry_suite',
      title: launcherTitle('diagnostics_telemetry_suite'),
      metric: !hasLiveSignal || !holistic.ready
        ? isIntuitive
          ? 'Warming up'
          : 'Calibrating'
        : isIntuitive
          ? `${holistic.sqiValidPct.toFixed(0)}% clean`
          : `SQI ${holistic.sqiValidPct.toFixed(0)}%`,
      sub: isIntuitive ? 'Strap connection, signal quality & data export' : 'Kamath Sanitizer, HRT, Raw DSP & CSV/JSON',
      accent: isDarkMode ? 'text-slate-300' : 'text-slate-700'
    }
  ];

  const headerStateLabel = isIntuitive ? holistic.plainStateLabel : holistic.stateLabel;
  const homeHowToGuide = useMemo(() => {
    const base = getModuleHowToGuide(id);
    const intuitiveCopy = getModuleIntuitiveCopy(id);
    if (!isIntuitive || !intuitiveCopy) return base;
    return {
      ...base,
      ...intuitiveCopy.howTo,
      sensorNote: intuitiveCopy.howTo.sensorNote ?? 'Heart strap or demo mode',
      tips: intuitiveCopy.howTo.tips,
      shortcuts: undefined
    };
  }, [id, isIntuitive]);

  const waveHeaderSubtitle = (
    <>
      {!isIntuitive && (
        <span className="text-[11px] font-mono text-teal-700 dark:text-teal-400 tabular-nums shrink-0">
          {`Mayer ${holistic.mayerLockPct.toFixed(0)}%`}
        </span>
      )}
      {!isIntuitive && holistic.mayerPeakHz > 0 && (
        <span className="hidden md:inline text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
          · {(holistic.mayerPeakHz * 60).toFixed(1)}/m ({holistic.detuningMHz >= 0 ? '+' : ''}
          {holistic.detuningMHz.toFixed(0)} mHz)
        </span>
      )}
    </>
  );

  const autonomicDetailRow = (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
      {/* Live Heart Rhythm Spectrum */}
      <div className={`lg:col-span-5 rounded-xl border overflow-hidden flex flex-col ${cardBg}`}>
        <div
          className={`px-3 py-2 flex items-center justify-between gap-2 border-b ${
            isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
          }`}
        >
          <span className="text-xs font-semibold flex items-center gap-1.5">
            <Waves size={13} className="text-teal-700 dark:text-teal-400" />
            {isIntuitive ? 'Heart Rhythm Spectrum' : 'HRV Spectrum · CGSA'}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-teal-700 dark:text-teal-400">
            {isIntuitive
                ? holistic.mayerPeakHz > 0
                  ? `${(holistic.mayerPeakHz * 60).toFixed(1)} waves/min`
                  : ''
                : spectral.coherenceScore > 0
                  ? `Coh ${Math.round(spectral.coherenceScore)}%`
                  : '--'}
          </span>
        </div>
        <div className={`h-32 w-full ${activeTheme.oledCharts ? 'heart-oled-well' : 'heart-chart-well'}`}>
          <canvas ref={spectrumCanvasRef} className="w-full h-full block" />
        </div>
        <div
          className={`px-3 py-1.5 border-t text-[10px] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 ${
            isDarkMode ? 'border-slate-800/60 text-slate-400' : 'border-slate-200 text-slate-600'
          }`}
        >
          <span>
            {cgsa?.ready
              ? isIntuitive
                ? `Smooth wave ${cgsa.harmonicPowerPct.toFixed(0)}% · Natural scatter ${cgsa.fractalPowerPct.toFixed(0)}%`
                : `Harmonic ${cgsa.harmonicPowerPct.toFixed(0)}% · 1/f Fractal ${cgsa.fractalPowerPct.toFixed(0)}% (b=${cgsa.spectralBeta.toFixed(2)})`
              : isIntuitive
                ? 'Tall peak in the Calm Zone = deep heart-breath sync'
                : `LF/HF ${isLfHfReadable ? spectral.lfHfRatio.toFixed(2) : '--'}`}
          </span>
          {heartAge && (
            <span className="shrink-0 ml-2">
              {isIntuitive ? `Heart age ${heartAge}` : `Age ${heartAge}`}
            </span>
          )}
        </div>
      </div>

      {/* 3 Visual Biofeedback Cards */}
      <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Visual Card 1: Nervous System Balance (Calm Brake vs Alertness Gas) */}
        <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 ${cardBg}`}>
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <Compass size={12} className="text-sky-700 dark:text-sky-400" />
              {isIntuitive ? 'Nervous System' : 'Autonomic Drive'}
            </span>
          </div>
          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-cyan-700 dark:text-cyan-400 font-medium">{isIntuitive ? 'Calm & Rest' : 'Vagal (BAND)'}</span>
                <span className="font-mono tabular-nums text-[11px]">{hasLiveSignal ? `${calmDrivePct}%` : '--'}</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full rounded-full heart-wave-bar transition-all duration-300"
                  style={{ width: `${hasLiveSignal ? calmDrivePct : 0}%` }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-amber-700 dark:text-amber-400 font-medium">{isIntuitive ? 'Alert & Drive' : 'Sympathetic'}</span>
                <span className="font-mono tabular-nums text-[11px]">
                  {!hasLiveSignal
                    ? '--'
                    : hdig?.sympatheticGatedSlowBreath
                      ? isIntuitive
                        ? 'Low'
                        : 'Slow-Breath'
                      : `${alertDrivePct}%`}
                </span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-300"
                  style={{ width: `${hasLiveSignal ? alertDrivePct : 0}%` }}
                />
              </div>
            </div>
          </div>
          <div className={`text-[10px] leading-snug ${mutedText}`}>
            {isIntuitive
              ? hdig?.sympatheticGatedSlowBreath || calmDrivePct >= alertDrivePct + 12
                ? 'Rest-and-digest mode is leading'
                : alertDrivePct >= calmDrivePct + 12
                  ? 'Body is alert and energized'
                  : 'Balanced calm and alertness'
              : bivar?.ready
                ? `${bivar.quadrant.replace(/_/g, ' ')} · V=${bivar.vIndex.toFixed(2)}`
                : 'Calibrating Berntson plane...'}
          </div>
        </div>

        {/* Visual Card 2: Body Recovery & Strain Arc Gauge */}
        <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${cardBg}`}>
          <div className="text-xs font-semibold">
            {isIntuitive ? 'Recovery & Effort' : 'Effort Zone (DDFA-2)'}
          </div>
          <div className="flex items-center justify-between gap-2 my-auto">
            <div className="space-y-1 min-w-0">
              <div className="text-sm font-semibold leading-tight" style={{ color: readableInk(ddfaStroke) }}>
                {isIntuitive
                  ? plainEffortLabel
                  : ddfa?.ready
                    ? ddfa.hrvtZone.replace(/_/g, ' ')
                    : 'CALIBRATING'}
              </div>
              <div className={`text-[10px] leading-snug ${mutedText}`}>
                {isIntuitive
                  ? plainEffortSub
                  : ddfa?.ready
                    ? `Slope ${ddfa.alphaSlopePerMin >= 0 ? '+' : ''}${ddfa.alphaSlopePerMin.toFixed(2)}/m`
                    : 'VT1=0.75 · VT2=0.50'}
              </div>
            </div>
            <svg width={58} height={58} viewBox="0 0 58 58" className="shrink-0" aria-label="Recovery and effort gauge">
              <circle cx="29" cy="29" r="22" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="5.5" />
              <circle
                cx="29"
                cy="29"
                r="22"
                fill="none"
                stroke={ddfaStroke}
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={`${((isIntuitive ? effortPct / 100 : ddfaNorm) * 138.2).toFixed(1)} 138.2`}
                transform="rotate(-90 29 29)"
              />
              <text
                x="29"
                y="33"
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fontFamily="monospace"
                fill={ddfaStroke}
              >
                {isIntuitive ? (effortPct > 0 ? `${effortPct}%` : '--') : ddfaVal !== null ? ddfaVal.toFixed(2) : '--'}
              </text>
            </svg>
          </div>
          <div className={`text-[10px] ${mutedText}`}>
            {isIntuitive
              ? ddfa?.pemOverexertionRisk
                ? 'Take a slow breath break'
                : isAtRest
                  ? 'Fills up as you move'
                  : 'Sustainable pace'
              : `Order DFA-2 · <VT1 ${ddfa?.ready ? `${ddfa.belowVt1Pct.toFixed(0)}%` : '--'}`}
          </div>
        </div>

        {/* Visual Card 3: Rhythm Smoothness, Vagal Brake & Sync */}
        <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${cardBg}`}>
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold">
              {isIntuitive ? 'Wave Quality' : 'PRSA · HRF · Sync'}
            </span>
            {!isIntuitive && prsa?.dcClinicalAlert && (
              <span className="text-[9px] font-mono text-rose-700 dark:text-rose-400">DC &lt;= 4.5</span>
            )}
          </div>
          <div className="space-y-2">
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className={mutedText}>{isIntuitive ? 'Smoothness' : 'HRF PIP / PAS'}</span>
                <span className={`font-mono tabular-nums ${hrf?.paradoxFlag ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {hrf?.ready
                    ? isIntuitive
                      ? `${smoothnessPct}%`
                      : `${hrf.pip.toFixed(0)}/${hrf.pas.toFixed(0)}%`
                    : '--'}
                </span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full ${hrf?.paradoxFlag ? 'bg-rose-400' : 'bg-emerald-400'}`}
                  style={{ width: `${hrf?.ready ? smoothnessPct : 0}%` }}
                />
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className={mutedText}>{isIntuitive ? 'Calm Reflex' : 'PRSA DC / PB-RSA'}</span>
                <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-400">
                  {isIntuitive
                    ? vagalBrakePct > 0
                      ? `${vagalBrakePct}%`
                      : '--'
                    : prsa?.ready
                      ? `${prsa.dcMs.toFixed(1)} ms`
                      : '--'}
                </span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full rounded-full bg-cyan-400"
                  style={{ width: `${vagalBrakePct}%` }}
                />
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className={mutedText}>
                  {isIntuitive
                    ? 'Heart-Breath Sync'
                    : oInfo?.ready && !oInfo.isSurrogateProxy
                      ? '3-Ch O-Info'
                      : 'I(RR; ACC)'}
                </span>
                <span className="font-mono tabular-nums text-violet-700 dark:text-violet-400">
                  {isIntuitive
                    ? syncPct > 0
                      ? `${syncPct}%`
                      : '--'
                    : oInfo?.ready && !oInfo.isSurrogateProxy
                      ? `${oInfo.oInfoNats >= 0 ? '+' : ''}${oInfo.oInfoNats.toFixed(2)}`
                      : oInfo?.bivariateRespReady
                        ? `${(oInfo.bivariateRespMiNats ?? 0).toFixed(2)} nats`
                        : '--'}
                </span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full rounded-full bg-violet-400"
                  style={{ width: `${syncPct}%` }}
                />
              </div>
            </div>
          </div>
          <div className={`text-[10px] flex justify-between ${mutedText}`}>
            <span>
              {isIntuitive
                ? holistic.ready
                  ? `Signal ${holistic.sqiValidPct.toFixed(0)}% clean`
                  : 'Signal warming up'
                : `DistEn ${distEn?.ready ? distEn.distEn.toFixed(2) : '--'}`}
            </span>
            <span>
              {isIntuitive
                ? `Order ${syntropy.syntropyIndex > 0 ? `${Math.round(syntropy.syntropyIndex)}%` : '--'}`
                : `PB ${diagnostics.porgesBohrerRsa?.ready ? diagnostics.porgesBohrerRsa.pbRsaLnMs2.toFixed(1) : '--'}`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  const inlineAlertsAndStatus = (
    <>
      {isConnecting && (
        <div
          role="status"
          className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            isDarkMode
              ? 'border-amber-400/45 bg-amber-950/35 text-amber-100'
              : 'border-amber-400 bg-amber-50 text-amber-950'
          }`}
        >
          <span className="leading-snug">
            Opening browser Bluetooth chooser — pick Polar H10, or tap Cancel if blocked.
          </span>
          {onCancelConnect && (
            <button
              type="button"
              onClick={onCancelConnect}
              className="min-h-[34px] px-2.5 rounded-md border border-amber-300/50 text-[11px] font-medium shrink-0"
            >
              Cancel
            </button>
          )}
        </div>
      )}

      {isPulseTapMode && (
        <div
          className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDarkMode ? 'border-cyan-500/35 bg-cyan-950/20' : 'border-cyan-300 bg-cyan-50/70'
          }`}
        >
          <div className="space-y-1 min-w-0">
            <div className={`text-xs font-semibold ${isDarkMode ? 'text-cyan-100' : 'text-cyan-950'}`}>
              Place two fingers on your wrist or neck and tap on each heartbeat (or press Space).
            </div>
            <div className={`text-xs font-mono tabular-nums ${mutedText}`}>
              {tapReading.bpm !== null
                ? `${tapReading.bpm} BPM · ${tapReading.steadinessPct ?? 0}% steady · ${tapReading.intervalCount} intervals`
                : `Taps: ${tapReading.tapCount}/4 needed for live estimate`}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePulseTap}
              className={`min-h-[44px] px-5 rounded-xl text-sm font-semibold transition-transform active:scale-95 ${
                isDarkMode
                  ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
                  : 'bg-cyan-700 text-white hover:bg-cyan-800'
              }`}
            >
              Tap Beat
            </button>
            <button
              type="button"
              onClick={handleResetPulseTap}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950'
              }`}
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {completedEntry && onUpdateEntryMeta && onUndoEntry && onDismissCompletedEntry && (
        <SessionCompleteCard
          entry={completedEntry}
          journal={calmJournal}
          isDarkMode={isDarkMode}
          isReplaying={isReplaying}
          onUpdateMeta={onUpdateEntryMeta}
          onUndo={onUndoEntry}
          onClose={onDismissCompletedEntry}
          onExportShareCard={() => onExportSessionPng?.()}
        />
      )}

      {hasLiveSignal && !isSimulating && (holistic.irregularRhythmFlag || holistic.sqiGated) && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
            holistic.irregularRhythmFlag
              ? isDarkMode
                ? 'border-rose-500/45 bg-rose-950/25 text-rose-300'
                : 'border-rose-300 bg-rose-50 text-rose-800'
              : isDarkMode
                ? 'border-amber-500/40 bg-amber-950/20 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <ShieldAlert size={14} className="shrink-0" />
          <span>{isIntuitive ? holistic.plainGuidance : holistic.empiricalGuidance}</span>
        </div>
      )}
    </>
  );

  if (framelessHome) {
    return (
      <div className="max-w-[1060px] w-full mx-auto flex flex-col gap-4 min-w-0">
        <h1 className="sr-only">Home</h1>
        {inlineAlertsAndStatus}

        {/* CARD 1: Hero Heart & Breath Wave */}
        <div
          id="home-heart-wave"
          style={{ scrollMarginTop: 'calc(var(--shell-header-h, 58px) + 12px)' }}
          className={`rounded-2xl border overflow-hidden flex flex-col ${cardBg}`}
        >
          <div
            className={`px-3 sm:px-4 py-2.5 sm:py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 border-b ${
              isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <Activity size={14} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <h2 className={`text-[13px] sm:text-sm font-semibold truncate ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {isIntuitive ? 'Heart & Breath Wave' : 'Heart-Breath RSA Wave Surfer'}
              </h2>
              {waveHeaderSubtitle}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <ModuleAudioPopover
                mode="sound_studio"
                isDarkMode={isDarkMode}
                globalLens={globalLens}
              />
              <button
                type="button"
                onClick={() => setShowHomeHowTo(v => !v)}
                aria-expanded={showHomeHowTo}
                aria-controls={`howto-${id}`}
                title={showHomeHowTo ? 'Hide How to Use Guide' : 'Show Quick-Start How to Use Guide'}
                className={`h-8 sm:h-7 px-2 inline-flex items-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showHomeHowTo
                    ? isDarkMode
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                <BookOpen size={12} />
                <span className="md:hidden">Guide</span>
                <span className="hidden md:inline">How to Use</span>
              </button>
              <button
                type="button"
                onClick={onOpenInfo}
                aria-label="Full Physics and Theory Documentation"
                title="Full Physics & Theory Documentation"
                className={`h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                  isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white hover:border-slate-700'
                    : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                <Info size={13} />
              </button>
              <button
                type="button"
                onClick={() => setFocusedModuleId(id)}
                aria-label="Expand Heart & Breath Wave"
                title="Open in Focus Theater"
                className={`hidden sm:inline-flex h-7 w-7 rounded-lg border items-center justify-center transition-colors shrink-0 ${
                  isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white hover:border-slate-700'
                    : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                <Expand size={12} />
              </button>
            </div>
          </div>

          {showHomeHowTo && (
            <ModuleHowToDrawer
              id={id}
              title={isIntuitive ? 'Holistic Biofeedback Console' : 'Holistic Biofeedback Console'}
              guide={homeHowToGuide}
              isDarkMode={isDarkMode}
              accentColor={displayAccentHex}
              onClose={() => setShowHomeHowTo(false)}
              onOpenFullInfo={onOpenInfo}
            />
          )}

          <div className={`relative h-52 sm:h-60 w-full shrink-0 ${activeTheme.oledCharts ? 'heart-oled-well' : 'heart-chart-well'}`}>
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>
        </div>

        {/* One suggestion for today. It steps aside while a breath session runs or its ending is on screen. */}
        {!pacerActive && !completedEntry && onStartProgramSession && onOpenSweetSpot && (
          <TodayCard
            isDarkMode={isDarkMode}
            isDemo={isSimulating}
            isReplaying={isReplaying}
            journal={calmJournal}
            onStartProgramSession={onStartProgramSession}
            onOpenSweetSpot={onOpenSweetSpot}
            onStartAtPace={rate => onSetPacerRate(rate, true, 0.42)}
          />
        )}

        {/* CARD 2: Full-Width Overall Balance Card */}
        <div className={`rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold flex items-center gap-1.5">
              <Sparkles size={13} style={{ color: displayAccentHex }} />
              {isIntuitive ? 'Overall Balance' : 'Holistic Balance Index'}
            </span>
            <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
              <span
                className="px-2 py-0.5 rounded-md border font-semibold"
                style={{
                  borderColor: `${displayAccentHex}66`,
                  backgroundColor: `${displayAccentHex}18`,
                  color: readableInk(displayAccentHex)
                }}
              >
                {headerStateLabel}
              </span>
              <span className={mutedText}>
                {resolveHomeSourceLabel({
                  isConnected,
                  isReplaying,
                  isSimulating,
                  isIntuitive,
                  phoneHeartLabel: isConnected ? getPhoneHeartLabel(!isIntuitive) : null
                })}
              </span>
              <span className={`hidden sm:inline ${mutedText}`}>
                {`· ${
                  pacerActive
                    ? isIntuitive
                      ? 'Guided Breathing'
                      : 'PACING'
                    : isIntuitive
                      ? 'Natural Rhythm'
                      : 'REST'
                }`}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-8">
            <div className="flex justify-center sm:justify-start shrink-0">
              <SculptedBalanceDial
                score={holistic.ready ? holistic.holisticScore : null}
                stateLabel={activePhaseText ?? headerStateLabel}
                accentHex={displayAccentHex}
                dialStyle={activeTheme.dialStyle}
                waveStops={activeCanvasPalette.waveStops}
                metallicTrimHex={activeTheme.atmosphere.metallicTrimHex}
                ringTrack={activeCanvasPalette.ringTrack}
                isDarkMode={isDarkMode}
                oledCharts={activeTheme.oledCharts}
              />
            </div>

            <div className="flex-1 min-w-0 space-y-3">
              <div className="grid grid-cols-3 gap-3 sm:gap-6 font-mono tabular-nums">
                <div>
                  <div className="font-sans text-[11px] text-slate-500 flex items-center gap-1">
                    <Heart size={10} className="text-rose-700 dark:text-rose-400" />
                    <span>{isIntuitive ? 'Heart' : 'HR'}</span>
                  </div>
                  {(() => {
                    const homeBpm = (isPulseTapMode ? tapReading.bpm : null) ?? shownBpm ?? null;
                    const dimmed = Boolean(isHrStale && !isPulseTapMode && homeBpm !== null);
                    return (
                      <div
                        aria-label={dimmed ? formatStaleHeartRateAriaLabel(homeBpm!) : undefined}
                        title={dimmed ? 'Last reading before the strap dropped out' : undefined}
                        className={`text-lg sm:text-xl font-bold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}${dimmed ? ' opacity-45' : ''}`}
                      >
                        {homeBpm ?? '--'}
                        <span className="text-xs font-normal text-slate-500 ml-0.5">bpm</span>
                      </div>
                    );
                  })()}
                </div>

                <div className={`border-l pl-3 sm:pl-6 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
                  <div className="font-sans text-[11px] text-slate-500 flex items-center justify-between gap-1">
                    <span>{isIntuitive ? 'Calm HRV' : useHrCorrected ? 'cRMSSD' : 'RMSSD'}</span>
                    {!isIntuitive && hrc?.ready && (
                      <button
                        type="button"
                        onClick={() => setUseHrCorrected(v => !v)}
                        className="text-[9px] text-cyan-700 dark:text-cyan-400 hover:underline"
                        title="Toggle Raw RMSSD vs Sacha HR-corrected cRMSSD"
                      >
                        {useHrCorrected ? 'raw' : 'c-hr'}
                      </button>
                    )}
                  </div>
                  <div className="text-lg sm:text-xl font-bold text-cyan-700 dark:text-cyan-400 mt-0.5">
                    {shownRmssd > 0 ? shownRmssd.toFixed(0) : '--'}
                    <span className="text-xs font-normal text-slate-500 ml-0.5">{rmssdUnit}</span>
                  </div>
                </div>

                <div className={`border-l pl-3 sm:pl-6 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
                  <div className="font-sans text-[11px] text-slate-500">{isIntuitive ? (pacerActive ? 'You breathe' : 'Breaths') : 'Resp'}</div>
                  <div className="text-lg sm:text-xl font-bold text-teal-700 dark:text-teal-400 mt-0.5">
                    {breathRateDisplay > 0 ? breathRateDisplay.toFixed(1) : '--'}
                    <span className="text-xs font-normal text-slate-500 ml-0.5">/m</span>
                  </div>
                  {pacerActive && (
                    <div className="text-[11px] text-slate-500 whitespace-nowrap">{`${isIntuitive ? 'guide' : 'pacer'} ${activeBreathBpm.toFixed(1)}`}</div>
                  )}
                </div>
              </div>

              <p className={`text-xs leading-relaxed text-center sm:text-left ${mutedText}`}>
                {isIntuitive ? holistic.plainGuidance : holistic.empiricalGuidance}
                {isIntuitive && swing && <span className="block mt-1 font-medium">{`${swing}.`}</span>}
              </p>
            </div>
          </div>
          <TrainingMeter isDarkMode={isDarkMode} isIntuitive={isIntuitive} isReplaying={isReplaying} />
        </div>

        {/* Always show live Spectrum + 3 Autonomic Feedback Cards in both Intuitive & Empirical */}
        {autonomicDetailRow}

        {/* Live Coaching Feedback & Tips Strip */}
        <div className={`rounded-2xl border px-4 pb-3 pt-1 ${cardBg}`}>
          <CoachingCueBar
            prefix={isIntuitive ? 'Live Feedback:' : 'Autonomic Cue:'}
            text={isIntuitive ? holistic.plainGuidance : holistic.empiricalGuidance}
            accentColor={displayAccentHex}
            isDarkMode={isDarkMode}
          />
        </div>
      </div>
    );
  }

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Holistic Biofeedback Console',
        empirical: 'Holistic Biofeedback Console'
      }}
      subtitle={{
        intuitive: 'Watch your heart and breath sync in real time',
        empirical:
          !hasLiveSignal || !holistic.ready
            ? isSimulating || isConnected
              ? 'Calibrating live signal — gathering initial heartbeats...'
              : 'Standby — connect sensor or start demo'
            : `${holistic.stateLabel} · Balance ${holistic.holisticScore}/100 · Mayer ${holistic.mayerLockPct.toFixed(0)}% · SQI ${holistic.sqiValidPct.toFixed(0)}%`
      }}
      icon={<HeartPulse size={16} />}
      headerContent={
        <div className="flex items-center gap-2 text-xs tabular-nums">
          <span
            className="px-2 py-0.5 rounded-md border text-[11px] font-semibold"
            style={{
              borderColor: `${displayAccentHex}66`,
              backgroundColor: `${displayAccentHex}18`,
              color: displayAccentHex
            }}
          >
            {headerStateLabel}
          </span>
          <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
            {resolveHomeSourceLabel({
              isConnected,
              isReplaying,
              isSimulating,
              isIntuitive,
              phoneHeartLabel: isConnected ? getPhoneHeartLabel(!isIntuitive) : null
            })}
          </span>
        </div>
      }
      coachingCue={{
        intuitive: holistic.plainGuidance,
        empirical: holistic.empiricalGuidance
      }}
      coachingPrefix={{
        intuitive: 'Live Feedback:',
        empirical: 'Autonomic Cue:'
      }}
      coachingAccentColor={displayAccentHex}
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
      hideMobileWindowControls
    >
      <div className="flex flex-col gap-3 min-w-0">
        {/* Inline Bluetooth status ONLY while actively scanning (errors display once in top banner) */}
        {isConnecting && (
          <div
            role="status"
            className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
              isDarkMode
                ? 'border-amber-400/45 bg-amber-950/35 text-amber-100'
                : 'border-amber-400 bg-amber-50 text-amber-950'
            }`}
          >
            <span className="leading-snug">
              Opening browser Bluetooth chooser — pick Polar H10, or tap Cancel if blocked.
            </span>
            {onCancelConnect && (
              <button
                type="button"
                onClick={onCancelConnect}
                className="min-h-[34px] px-2.5 rounded-md border border-amber-300/50 text-[11px] font-medium shrink-0"
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {/* Inline Zero-Hardware Pulse Tap Panel (only visible when actively in Pulse Tap mode) */}
        {isPulseTapMode && (
          <div
            className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isDarkMode ? 'border-cyan-500/35 bg-cyan-950/20' : 'border-cyan-300 bg-cyan-50/70'
            }`}
          >
            <div className="space-y-1 min-w-0">
              <div className={`text-xs font-semibold ${isDarkMode ? 'text-cyan-100' : 'text-cyan-950'}`}>
                Place two fingers on your wrist or neck and tap on each heartbeat (or press Space).
              </div>
              <div className={`text-xs font-mono tabular-nums ${mutedText}`}>
                {tapReading.bpm !== null
                  ? `${tapReading.bpm} BPM · ${tapReading.steadinessPct ?? 0}% steady · ${tapReading.intervalCount} intervals`
                  : `Taps: ${tapReading.tapCount}/4 needed for live estimate`}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handlePulseTap}
                className={`min-h-[44px] px-5 rounded-xl text-sm font-semibold transition-transform active:scale-95 ${
                  isDarkMode
                    ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
                    : 'bg-cyan-700 text-white hover:bg-cyan-800'
                }`}
              >
                Tap Beat
              </button>
              <button
                type="button"
                onClick={handleResetPulseTap}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950'
                }`}
              >
                Reset
              </button>
            </div>
          </div>
        )}

        {/* Session Complete Before -> After Card */}
        {completedEntry && onUpdateEntryMeta && onUndoEntry && onDismissCompletedEntry && (
          <SessionCompleteCard
            entry={completedEntry}
            journal={calmJournal}
            isDarkMode={isDarkMode}
            onUpdateMeta={onUpdateEntryMeta}
            onUndo={onUndoEntry}
            onClose={onDismissCompletedEntry}
            onExportShareCard={() => onExportSessionPng?.()}
          />
        )}

        {/* Quiet single alert ONLY on real connected sensor noise or irregular rhythm (never during Demo Explorer) */}
        {hasLiveSignal && !isSimulating && (holistic.irregularRhythmFlag || holistic.sqiGated) && (
          <div
            className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
              holistic.irregularRhythmFlag
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-950/25 text-rose-300'
                  : 'border-rose-300 bg-rose-50 text-rose-800'
                : isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/20 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <ShieldAlert size={14} className="shrink-0" />
            <span>{isIntuitive ? holistic.plainGuidance : holistic.empiricalGuidance}</span>
          </div>
        )}

        {/* ROW 1: Hero Biofeedback Stage — Live Heart-Breath Wave + Balance Ring & Breathing Guide */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
          {/* Left 8 cols: 60 fps Heart & Breath Wave Surfer */}
          <div
            id="home-heart-wave"
            style={{ scrollMarginTop: 'calc(var(--shell-header-h, 58px) + 12px)' }}
            className={`lg:col-span-8 rounded-xl border overflow-hidden flex flex-col ${cardBg}`}
          >
            <div
              className={`px-3 sm:px-3.5 py-2 sm:py-2.5 flex flex-wrap items-center justify-between gap-2 border-b ${
                isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Activity size={14} className="text-teal-700 dark:text-teal-400 shrink-0" />
                <span className="text-xs font-semibold">
                  {isIntuitive ? 'Heart & Breath Wave' : 'Heart-Breath RSA Wave Surfer'}
                </span>
                {!isIntuitive && (
                  <span className="text-[11px] font-mono text-teal-700 dark:text-teal-400 tabular-nums">
                    {`Mayer ${holistic.mayerLockPct.toFixed(0)}%`}
                  </span>
                )}
                {!isIntuitive && holistic.mayerPeakHz > 0 && (
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                    · {(holistic.mayerPeakHz * 60).toFixed(1)}/m ({holistic.detuningMHz >= 0 ? '+' : ''}
                    {holistic.detuningMHz.toFixed(0)} mHz)
                  </span>
                )}
              </div>

              <div className="w-full sm:w-auto flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (pacerActive) {
                      if (dockedBreath?.isRunning && dockedBreath.onToggleRun) {
                        dockedBreath.onToggleRun();
                      }
                      if (isPacerRunning) {
                        onStopPacer();
                      }
                    } else {
                      onSetPacerRate(selectedCadence, true, 0.42);
                    }
                  }}
                  className={`min-h-[36px] px-2.5 sm:px-3 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    pacerActive
                      ? isDarkMode
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                        : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : isDarkMode
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                        : 'border-cyan-400 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                  }`}
                >
                  {pacerActive ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                  {pacerActive ? (
                    <span>{`${activePhaseText} · ${activeBreathBpm.toFixed(1)}/m`}</span>
                  ) : isIntuitive ? (
                    <>
                      <span className="sm:hidden">Start Guide</span>
                      <span className="hidden sm:inline">Start Breathing Guide</span>
                    </>
                  ) : (
                    <span>Pace Breath</span>
                  )}
                </button>

                {optimalRec && optimalRec.recommendedCadenceBpm > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const c = Number(optimalRec.recommendedCadenceBpm.toFixed(1));
                      setSelectedCadence(c);
                      onSetPacerRate(c, true, 0.42);
                    }}
                    title="Use your personal best breathing pace from saved sessions"
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] whitespace-nowrap inline-flex items-center transition-colors ${
                      isDarkMode
                        ? 'border-teal-500/40 bg-teal-500/10 text-teal-300 hover:bg-teal-500/20'
                        : 'border-teal-400 bg-teal-50 text-teal-800 hover:bg-teal-100'
                    }`}
                  >
                    {isIntuitive ? (
                      <>
                        <span className="sm:hidden">{`Best ${optimalRec.recommendedCadenceBpm.toFixed(1)}/m`}</span>
                        <span className="hidden sm:inline">{`My Best (${optimalRec.recommendedCadenceBpm.toFixed(1)}/m)`}</span>
                      </>
                    ) : (
                      `Optimal (${optimalRec.recommendedCadenceBpm.toFixed(1)})`
                    )}
                  </button>
                )}

                <div className="hidden sm:inline-flex items-center gap-1">
                  {QUICK_CADENCES.map(rate => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => {
                        setSelectedCadence(rate);
                        onSetPacerRate(rate, true, 0.42);
                      }}
                      className={`min-h-[32px] px-2 py-1 rounded border text-[10px] font-mono tabular-nums transition-colors ${
                        Math.abs(activeBreathBpm - rate) < 0.15
                          ? pacerActive
                            ? isDarkMode
                              ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100 font-semibold'
                              : 'border-cyan-600 bg-cyan-100 text-cyan-950 font-semibold'
                            : isDarkMode
                              ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-200'
                              : 'border-cyan-500/70 bg-cyan-50 text-cyan-900'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                            : 'border-slate-200 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {rate.toFixed(1)}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenSuite('resonance_suite', 'pacer')}
                  className={`ml-auto sm:ml-0 min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Wind size={11} />
                  <span>Studio</span>
                </button>
              </div>
            </div>

            <div className={`relative h-48 sm:h-56 w-full shrink-0 ${activeTheme.oledCharts ? 'heart-oled-well' : 'heart-chart-well'}`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
            </div>
          </div>

          {/* Right 4 cols: Live Overall Balance Ring + Vitals */}
          <div className={`lg:col-span-4 rounded-xl border p-3 sm:p-4 flex flex-col justify-between gap-2.5 sm:gap-3 ${cardBg}`}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold flex items-center gap-1.5">
                <Sparkles size={13} style={{ color: displayAccentHex }} />
                {isIntuitive ? 'Overall Balance' : 'Holistic Balance Index'}
              </span>
              <span className={`text-[10px] ${mutedText}`}>
                {pacerActive
                  ? isIntuitive
                    ? 'Guided Breathing'
                    : 'PACING'
                  : isIntuitive
                    ? 'Natural Rhythm'
                    : 'REST'}
              </span>
            </div>

            {/* Sculpted Theme-Matched Balance Dial */}
            <div className="flex flex-col items-center justify-center py-1">
              <SculptedBalanceDial
                score={holistic.ready ? holistic.holisticScore : null}
                stateLabel={activePhaseText ?? headerStateLabel}
                accentHex={displayAccentHex}
                dialStyle={activeTheme.dialStyle}
                waveStops={activeCanvasPalette.waveStops}
                metallicTrimHex={activeTheme.atmosphere.metallicTrimHex}
                ringTrack={activeCanvasPalette.ringTrack}
                isDarkMode={isDarkMode}
                oledCharts={activeTheme.oledCharts}
              />
              <p className={`text-[11px] text-center leading-snug mt-1 px-1 ${mutedText}`}>
                {isIntuitive ? holistic.plainGuidance : holistic.empiricalGuidance}
                {isIntuitive && swing && <span className="block mt-1 font-medium">{`${swing}.`}</span>}
              </p>
            </div>

            {/* Core 3 Vitals Strip: Heart Rate · HRV · Breath */}
            <div
              className={`grid grid-cols-3 gap-2 pt-2.5 border-t font-mono tabular-nums ${
                isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
              }`}
            >
              <div>
                <div className="text-[10px] text-slate-500 flex items-center gap-1">
                  <Heart size={10} className="text-rose-700 dark:text-rose-400" />
                  <span>{isIntuitive ? 'Heart' : 'HR'}</span>
                </div>
                {(() => {
                  const homeBpm = (isPulseTapMode ? tapReading.bpm : null) ?? shownBpm ?? null;
                  const dimmed = Boolean(isHrStale && !isPulseTapMode && homeBpm !== null);
                  return (
                    <div
                      aria-label={dimmed ? formatStaleHeartRateAriaLabel(homeBpm!) : undefined}
                      title={dimmed ? 'Last reading before the strap dropped out' : undefined}
                      className={`text-base font-bold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}${dimmed ? ' opacity-45' : ''}`}
                    >
                      {homeBpm ?? '--'}
                      <span className="text-[10px] font-normal text-slate-500 ml-0.5">bpm</span>
                    </div>
                  );
                })()}
              </div>
              <div>
                <div className="text-[10px] text-slate-500 flex items-center justify-between">
                  <span>{isIntuitive ? 'Calm HRV' : useHrCorrected ? 'cRMSSD' : 'RMSSD'}</span>
                  {!isIntuitive && hrc?.ready && (
                    <button
                      type="button"
                      onClick={() => setUseHrCorrected(v => !v)}
                      className="text-[9px] text-cyan-700 dark:text-cyan-400 hover:underline"
                      title="Toggle Raw RMSSD vs Sacha HR-corrected cRMSSD"
                    >
                      {useHrCorrected ? 'raw' : 'c-hr'}
                    </button>
                  )}
                </div>
                <div className="text-base font-bold text-cyan-700 dark:text-cyan-400">
                  {shownRmssd > 0 ? shownRmssd.toFixed(0) : '--'}
                  <span className="text-[10px] font-normal text-slate-500 ml-0.5">{rmssdUnit}</span>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">{isIntuitive ? (pacerActive ? 'You breathe' : 'Breaths') : 'Resp'}</div>
                <div className="text-base font-bold text-teal-700 dark:text-teal-400">
                  {breathRateDisplay > 0 ? breathRateDisplay.toFixed(1) : '--'}
                  <span className="text-[10px] font-normal text-slate-500 ml-0.5">/m</span>
                </div>
                {pacerActive && (
                  <div className="text-[11px] text-slate-500 whitespace-nowrap">{`${isIntuitive ? 'guide' : 'pacer'} ${activeBreathBpm.toFixed(1)}`}</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Expandable Deeper Metrics & 10 Specialized Suites (collapsed by default in Calm Sanctuary) */}
        {onToggleDeepMetrics && (
          <button
            type="button"
            onClick={onToggleDeepMetrics}
            aria-expanded={showDeepMetrics}
            className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs font-medium transition-colors ${
              isDarkMode
                ? 'border-slate-800/80 bg-slate-900/45 text-slate-200 hover:border-cyan-500/40 hover:text-cyan-100'
                : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-cyan-500/50 hover:bg-white'
            }`}
          >
            <span>Explore Deeper Metrics &amp; 10 Specialized Suites (44 Instruments)</span>
            {showDeepMetrics ? <ChevronUp size={15} className="shrink-0" /> : <ChevronDown size={15} className="shrink-0" />}
          </button>
        )}

        {showDeepMetrics && (
          <div className="flex flex-col gap-3.5 min-w-0">
            {/* ROW 2: Live Heart Rhythm Spectrum (2nd Visual) + 3 Visual Nervous-System Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
          {/* Live Heart Rhythm Spectrum */}
          <div className={`lg:col-span-5 rounded-xl border overflow-hidden flex flex-col ${cardBg}`}>
            <div
              className={`px-3 py-2 flex items-center justify-between gap-2 border-b ${
                isDarkMode ? 'border-slate-800/60' : 'border-slate-200'
              }`}
            >
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Waves size={13} className="text-teal-700 dark:text-teal-400" />
                {isIntuitive ? 'Heart Rhythm Spectrum' : 'HRV Spectrum · CGSA'}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {isIntuitive
                ? holistic.mayerPeakHz > 0
                  ? `${(holistic.mayerPeakHz * 60).toFixed(1)} waves/min`
                  : ''
                : spectral.coherenceScore > 0
                  ? `Coh ${Math.round(spectral.coherenceScore)}%`
                  : '--'}
              </span>
            </div>
            <div className={`h-32 w-full ${activeTheme.oledCharts ? 'heart-oled-well' : 'heart-chart-well'}`}>
              <canvas ref={spectrumCanvasRef} className="w-full h-full block" />
            </div>
            <div
              className={`px-3 py-1.5 border-t text-[10px] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 ${
                isDarkMode ? 'border-slate-800/60 text-slate-400' : 'border-slate-200 text-slate-600'
              }`}
            >
              <span>
                {cgsa?.ready
                  ? isIntuitive
                    ? `Smooth wave ${cgsa.harmonicPowerPct.toFixed(0)}% · Natural scatter ${cgsa.fractalPowerPct.toFixed(0)}%`
                    : `Harmonic ${cgsa.harmonicPowerPct.toFixed(0)}% · 1/f Fractal ${cgsa.fractalPowerPct.toFixed(0)}% (b=${cgsa.spectralBeta.toFixed(2)})`
                  : isIntuitive
                    ? 'Tall peak in the Calm Zone = deep heart-breath sync'
                    : `LF/HF ${isLfHfReadable ? spectral.lfHfRatio.toFixed(2) : '--'}`}
              </span>
              {heartAge && (
                <span className="shrink-0 ml-2">
                  {isIntuitive ? `Heart age ${heartAge}` : `Age ${heartAge}`}
                </span>
              )}
            </div>
          </div>

          {/* 3 Visual Biofeedback Cards */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Visual Card 1: Nervous System Balance (Calm Brake vs Alertness Gas) */}
            <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 ${cardBg}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Compass size={12} className="text-sky-700 dark:text-sky-400" />
                  {isIntuitive ? 'Nervous System' : 'Autonomic Drive'}
                </span>
              </div>
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-cyan-700 dark:text-cyan-400 font-medium">{isIntuitive ? 'Calm & Rest' : 'Vagal (BAND)'}</span>
                    <span className="font-mono tabular-nums text-[11px]">{hasLiveSignal ? `${calmDrivePct}%` : '--'}</span>
                  </div>
                  <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full heart-wave-bar transition-all duration-300"
                      style={{ width: `${hasLiveSignal ? calmDrivePct : 0}%` }}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-amber-700 dark:text-amber-400 font-medium">{isIntuitive ? 'Alert & Drive' : 'Sympathetic'}</span>
                    <span className="font-mono tabular-nums text-[11px]">
                      {!hasLiveSignal
                        ? '--'
                        : hdig?.sympatheticGatedSlowBreath
                          ? isIntuitive
                            ? 'Low'
                            : 'Slow-Breath'
                          : `${alertDrivePct}%`}
                    </span>
                  </div>
                  <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-300"
                      style={{ width: `${hasLiveSignal ? alertDrivePct : 0}%` }}
                    />
                  </div>
                </div>
              </div>
              <div className={`text-[10px] leading-snug ${mutedText}`}>
                {isIntuitive
                  ? hdig?.sympatheticGatedSlowBreath || calmDrivePct >= alertDrivePct + 12
                    ? 'Rest-and-digest mode is leading'
                    : alertDrivePct >= calmDrivePct + 12
                      ? 'Body is alert and energized'
                      : 'Balanced calm and alertness'
                  : bivar?.ready
                    ? `${bivar.quadrant.replace(/_/g, ' ')} · V=${bivar.vIndex.toFixed(2)}`
                    : 'Calibrating Berntson plane...'}
              </div>
            </div>

            {/* Visual Card 2: Body Recovery & Strain Arc Gauge */}
            <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${cardBg}`}>
              <div className="text-xs font-semibold">
                {isIntuitive ? 'Recovery & Effort' : 'Effort Zone (DDFA-2)'}
              </div>
              <div className="flex items-center justify-between gap-2 my-auto">
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-semibold leading-tight" style={{ color: readableInk(ddfaStroke) }}>
                    {isIntuitive
                      ? plainEffortLabel
                      : ddfa?.ready
                        ? ddfa.hrvtZone.replace(/_/g, ' ')
                        : 'CALIBRATING'}
                  </div>
                  <div className={`text-[10px] leading-snug ${mutedText}`}>
                    {isIntuitive
                      ? plainEffortSub
                      : ddfa?.ready
                        ? `Slope ${ddfa.alphaSlopePerMin >= 0 ? '+' : ''}${ddfa.alphaSlopePerMin.toFixed(2)}/m`
                        : 'VT1=0.75 · VT2=0.50'}
                  </div>
                </div>
                <svg width={58} height={58} viewBox="0 0 58 58" className="shrink-0" aria-label="Recovery and effort gauge">
                  <circle cx="29" cy="29" r="22" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="5.5" />
                  <circle
                    cx="29"
                    cy="29"
                    r="22"
                    fill="none"
                    stroke={ddfaStroke}
                    strokeWidth="5.5"
                    strokeLinecap="round"
                    strokeDasharray={`${((isIntuitive ? effortPct / 100 : ddfaNorm) * 138.2).toFixed(1)} 138.2`}
                    transform="rotate(-90 29 29)"
                  />
                  <text
                    x="29"
                    y="33"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="monospace"
                    fill={ddfaStroke}
                  >
                    {isIntuitive ? (effortPct > 0 ? `${effortPct}%` : '--') : ddfaVal !== null ? ddfaVal.toFixed(2) : '--'}
                  </text>
                </svg>
              </div>
              <div className={`text-[10px] ${mutedText}`}>
                {isIntuitive
                  ? ddfa?.pemOverexertionRisk
                    ? 'Take a slow breath break'
                    : isAtRest
                      ? 'Fills up as you move'
                      : 'Sustainable pace'
                  : `Order DFA-2 · <VT1 ${ddfa?.ready ? `${ddfa.belowVt1Pct.toFixed(0)}%` : '--'}`}
              </div>
            </div>

            {/* Visual Card 3: Rhythm Smoothness, Vagal Brake & Sync */}
            <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${cardBg}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold">
                  {isIntuitive ? 'Wave Quality' : 'PRSA · HRF · Sync'}
                </span>
                {!isIntuitive && prsa?.dcClinicalAlert && (
                  <span className="text-[9px] font-mono text-rose-700 dark:text-rose-400">DC &lt;= 4.5</span>
                )}
              </div>
              <div className="space-y-2">
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className={mutedText}>{isIntuitive ? 'Smoothness' : 'HRF PIP / PAS'}</span>
                    <span className={`font-mono tabular-nums ${hrf?.paradoxFlag ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {hrf?.ready
                        ? isIntuitive
                          ? `${smoothnessPct}%`
                          : `${hrf.pip.toFixed(0)}/${hrf.pas.toFixed(0)}%`
                        : '--'}
                    </span>
                  </div>
                  <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className={`h-full rounded-full ${hrf?.paradoxFlag ? 'bg-rose-400' : 'bg-emerald-400'}`}
                      style={{ width: `${hrf?.ready ? smoothnessPct : 0}%` }}
                    />
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className={mutedText}>{isIntuitive ? 'Calm Reflex' : 'PRSA DC / PB-RSA'}</span>
                    <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-400">
                      {isIntuitive
                        ? vagalBrakePct > 0
                          ? `${vagalBrakePct}%`
                          : '--'
                        : prsa?.ready
                          ? `${prsa.dcMs.toFixed(1)} ms`
                          : '--'}
                    </span>
                  </div>
                  <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full bg-cyan-400"
                      style={{ width: `${vagalBrakePct}%` }}
                    />
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className={mutedText}>
                      {isIntuitive
                        ? 'Heart-Breath Sync'
                        : oInfo?.ready && !oInfo.isSurrogateProxy
                          ? '3-Ch O-Info'
                          : 'I(RR; ACC)'}
                    </span>
                    <span className="font-mono tabular-nums text-violet-700 dark:text-violet-400">
                      {isIntuitive
                        ? syncPct > 0
                          ? `${syncPct}%`
                          : '--'
                        : oInfo?.ready && !oInfo.isSurrogateProxy
                          ? `${oInfo.oInfoNats >= 0 ? '+' : ''}${oInfo.oInfoNats.toFixed(2)}`
                          : oInfo?.bivariateRespReady
                            ? `${(oInfo.bivariateRespMiNats ?? 0).toFixed(2)} nats`
                            : '--'}
                    </span>
                  </div>
                  <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full bg-violet-400"
                      style={{ width: `${syncPct}%` }}
                    />
                  </div>
                </div>
              </div>
              <div className={`text-[10px] flex justify-between ${mutedText}`}>
                <span>
                  {isIntuitive
                    ? holistic.ready
                      ? `Signal ${holistic.sqiValidPct.toFixed(0)}% clean`
                      : 'Signal warming up'
                    : `DistEn ${distEn?.ready ? distEn.distEn.toFixed(2) : '--'}`}
                </span>
                <span>
                  {isIntuitive
                    ? `Order ${syntropy.syntropyIndex > 0 ? `${Math.round(syntropy.syntropyIndex)}%` : '--'}`
                    : `PB ${diagnostics.porgesBohrerRsa?.ready ? diagnostics.porgesBohrerRsa.pbRsaLnMs2.toFixed(1) : '--'}`}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ROW 3: Clean 10-Lab Instrument Dock (Always Visible) */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 px-0.5">
            <span>{isIntuitive ? 'Explore Biofeedback Labs' : 'Instrument Suites'}</span>
            <span className="text-[10px]">{isIntuitive ? 'Tap any card to open' : 'Click to open suite'}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {suiteLaunchers.map(item => (
              <button
                key={item.suiteId}
                type="button"
                onClick={() => onOpenSuite(item.suiteId)}
                className="text-left p-2.5 rounded-xl border group heart-lab-tile"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-xs font-mono font-semibold tabular-nums ${item.accent}`}>
                    {item.metric}
                  </span>
                  <ArrowUpRight
                    size={12}
                    className="text-slate-500 group-hover:text-cyan-400 transition-colors shrink-0"
                  />
                </div>
                <div className={`text-xs font-medium mt-0.5 leading-snug ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  {item.title}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 leading-snug line-clamp-2">
                  {item.sub}
                </div>
              </button>
            ))}
          </div>
        </div>
          </div>
        )}
      </div>
    </ModuleWrapper>
  );
};
