import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Waves,
  Play,
  Square,
  ShieldAlert,
  Radio,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  SlidersHorizontal,
  ChevronDown,
  Volume2,
  VolumeX,
  Headphones,
  Eye,
  EyeOff,
  Wind,
  Award
} from 'lucide-react';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SuperfluidSpectrumCanvas } from '../shared/SuperfluidSpectrumCanvas';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricReadout,
  MetricProvenance
} from '../shared/DualLensCard';
import { EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import {
  analyzeBentovStandingWave,
  AccSamplePoint,
  BentovAnalysisResult,
  BENTOV_BAND_MAX_HZ,
  BENTOV_BAND_MIN_HZ,
  BENTOV_TARGET_MAX_HZ,
  BENTOV_TARGET_MIN_HZ,
  EMPTY_BENTOV_ANALYSIS,
  SCHUMANN_FUNDAMENTAL_HZ
} from '../../services/bentovDsp';
import {
  BENTOV_LOCKED_CYCLES,
  BENTOV_PHASE_GRID_POINTS,
  BENTOV_SIGNAL_STALE_MS,
  BENTOV_WARMUP_SEC,
  BentovLockState,
  BentovPersonalRecords,
  BentovProtocolSummary,
  EMPTY_BENTOV_RECORDS,
  INITIAL_BENTOV_LOCK_STATE,
  buildProtocolSummary,
  canPersistBentovData,
  computeAccWindowStats,
  computeBinauralTargetHz,
  computeProtocolGainRatio,
  detectStandingWaveRestPoints,
  evaluateBentovSqiGate,
  extractPhaseLockedWindow,
  mergeBentovRecords,
  sanitizeBentovRecords,
  stepBentovLockHysteresis
} from '../../services/bentov_waveDsp';
import { bentovWaveAudio } from '../../services/bentov_waveAudio';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { BioSimEngine } from '../../services/simulationEngine';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';

type ProtocolStage = 'IDLE' | 'BASELINE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN' | 'COMPLETE';
type ViewTab = 'STANDING_WAVE' | 'LV_VORTEX_3D';

interface BentovAudioPrefs {
  binauralLock: boolean;
  spokenGuide: boolean;
  protocolChimes: boolean;
}

const DEFAULT_AUDIO_PREFS: BentovAudioPrefs = {
  binauralLock: false,
  spokenGuide: false,
  protocolChimes: false
};

interface CueNotice {
  soundLabel: string;
  reason: string;
  tone: 'emerald' | 'amber';
}

interface BentovStandingWaveModuleProps {
  id: string;
  index: number;
  accBuffer: React.MutableRefObject<AccSamplePoint[]>;
  bentovMetrics?: BentovAnalysisResult;
  bpm: number;
  rmssd?: number;
  coherenceScore: number;
  syntropyIndex?: number;
  breathCadenceBpm?: number;
  isSimulating: boolean;
  isConnected?: boolean;
  isAccActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
  isPacerRunning?: boolean;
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

const RECORDS_STORAGE_KEY = 'heart.bentov_wave.records.v1';

const loadBentovRecords = (): BentovPersonalRecords => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...EMPTY_BENTOV_RECORDS };
  }
  try {
    const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_BENTOV_RECORDS };
    return sanitizeBentovRecords(JSON.parse(raw));
  } catch {
    return { ...EMPTY_BENTOV_RECORDS };
  }
};

const saveBentovRecords = (records: BentovPersonalRecords): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Storage unavailable
  }
};

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const STAGE_STEPS: {
  id: Exclude<ProtocolStage, 'IDLE' | 'COMPLETE'>;
  label: string;
  intuitiveLabel: string;
}[] = [
  { id: 'BASELINE', label: '1. Baseline (15s)', intuitiveLabel: '1. Settle (15s)' },
  { id: 'EXHALE_PAUSE', label: '2. Exhale-Pause', intuitiveLabel: '2. Gentle Pause' },
  { id: 'MEDITATIVE_SUSTAIN', label: '3. Shallow Sustain (45s)', intuitiveLabel: '3. Quiet Breathing (45s)' }
];

const CARRIER_OPTIONS: { hz: number; intuitiveLabel: string }[] = [
  { hz: 136.1, intuitiveLabel: 'Deep · 136 Hz' },
  { hz: 216, intuitiveLabel: 'Warm · 216 Hz' },
  { hz: 256, intuitiveLabel: 'Bright · 256 Hz' }
];
const SLOW_MO_OPTIONS = [0.1, 0.25, 0.5] as const;

interface BentovLensCopy {
  title: string;
  spectrumTab: string;
  vortexTab: string;
  peakLabel: string;
  purityLabel: string;
  gainLabel: string;
  restLabel: string;
  stateWaiting: string;
  stateWarmup: string;
  stateNoisy: string;
  stateLocked: string;
  stateBuilding: string;
  stateMonitoring: string;
  prefixLocked: string;
  prefixOpen: string;
  coachingLocked: (peakHz: number, purity: number, q: number) => string;
  coachingOpen: (isWarmup: boolean, warmupLeftSec: number) => string;
  coachingNoisy: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', BentovLensCopy> = {
  INTUITIVE: {
    title: 'Bentov Pulse Echo & Heart Wave',
    spectrumTab: 'Echo Graph',
    vortexTab: '3D Heart & Artery',
    peakLabel: 'Pulse Echo',
    purityLabel: 'Echo Clarity',
    gainLabel: 'Stillness Boost',
    restLabel: 'Calm Turn Points',
    stateWaiting: 'Waiting for Signal',
    stateWarmup: 'Warming Up',
    stateNoisy: 'Too Much Motion',
    stateLocked: 'Ringing Clearly',
    stateBuilding: 'Echo Building',
    stateMonitoring: 'Settling',
    prefixLocked: 'Ringing Clearly',
    prefixOpen: 'Pulse Echo',
    coachingLocked: (peakHz, purity) =>
      `Your chest pulse echo is ringing smoothly at ${peakHz.toFixed(2)} Hz (${purity}% clarity). Stay softly still to let the wave hold steady.`,
    coachingOpen: (isWarmup, left) =>
      isWarmup
        ? `Listening to your chest motion -- ${left.toFixed(1)}s left before the echo graph settles.`
        : 'Relax your shoulders and let a gentle, effortless pause follow your exhale so your natural ~7 Hz chest pulse echo can rise clearly.',
    coachingNoisy:
      'Movement or strap noise detected. Sit still and check strap contact -- streaks and records are paused until the signal settles.'
  },
  CLASSICAL: {
    title: 'Thoracic BCG / Aortic Standing-Wave Lab',
    spectrumTab: 'Standing-Wave FFT',
    vortexTab: '3D LV Vortex & Aorta',
    peakLabel: 'Aortic Peak',
    purityLabel: 'Spectral Purity',
    gainLabel: 'Band Amp / Pause Gain',
    restLabel: 'Rest Points & Cranial Est.',
    stateWaiting: 'Awaiting ACC',
    stateWarmup: 'Calibrating 4 s Window',
    stateNoisy: 'SQI Gated',
    stateLocked: '7 Hz Standing-Wave Lock',
    stateBuilding: 'Resonance Forming',
    stateMonitoring: 'Monitoring',
    prefixLocked: '7 Hz Lock',
    prefixOpen: 'Thoracic BCG',
    coachingLocked: (peakHz, purity, q) =>
      `Thoracic resonance is centered at ${peakHz.toFixed(2)} Hz (${purity}% purity · Q=${q.toFixed(1)}); gentle exhale pauses lower respiratory damping and stabilize the aortic pressure reflection.`,
    coachingOpen: (isWarmup, left) =>
      isWarmup
        ? `Filling 4.0 s zero-phase Butterworth + Goertzel window (${left.toFixed(1)}s remaining for full narrowband resolution).`
        : 'Soften the ribcage and allow a brief, effortless post-exhale stillness so the ~7 Hz aortic pressure reflection emerges above thoracic motion noise.',
    coachingNoisy:
      'Signal quality gate active (>20% beat artifacts, epoch rejection, or gross thoracic motion) -- lock streaks and record persistence paused.'
  }
};

/**
 * Isolated 150 ms protocol timer & visual stepper.
 * Pauses cleanly when `isPaused` (`isHidden || !isPowered`) is true so intervals
 * never fire in the background or skip ahead while minimized.
 */
const ProtocolStepperBar: React.FC<{
  stage: ProtocolStage;
  pauseDurationCap: 10 | 15 | 20;
  stageStartedAt: number;
  isPaused: boolean;
  isSqiGated: boolean;
  stageElapsedSecRef: React.MutableRefObject<number>;
  isDarkMode: boolean;
  isIntuitive: boolean;
  onCountdownTick: (remainingSecCeil: number) => void;
  onStageComplete: (completedStage: Exclude<ProtocolStage, 'IDLE' | 'COMPLETE'>) => void;
}> = React.memo(
  ({
    stage,
    pauseDurationCap,
    stageStartedAt,
    isPaused,
    isSqiGated,
    stageElapsedSecRef,
    isDarkMode,
    isIntuitive,
    onCountdownTick,
    onStageComplete
  }) => {
    const [elapsedSec, setElapsedSec] = useState(0);
    const elapsedAccRef = useRef<number>(0);
    const lastStageKeyRef = useRef<string>('');
    const lastCountdownTickRef = useRef<number>(-1);
    const onCompleteRef = useRef(onStageComplete);
    onCompleteRef.current = onStageComplete;
    const onTickRef = useRef(onCountdownTick);
    onTickRef.current = onCountdownTick;

    const limitSec =
      stage === 'BASELINE'
        ? 15
        : stage === 'EXHALE_PAUSE'
          ? pauseDurationCap
          : stage === 'MEDITATIVE_SUSTAIN'
            ? 45
            : 0;

    // Reset accumulated elapsed time whenever a new stage begins
    const stageKey = `${stage}:${stageStartedAt}`;
    useEffect(() => {
      if (lastStageKeyRef.current !== stageKey) {
        lastStageKeyRef.current = stageKey;
        elapsedAccRef.current = 0;
        stageElapsedSecRef.current = 0;
        lastCountdownTickRef.current = -1;
        setElapsedSec(0);
      }
    }, [stageKey, stageElapsedSecRef]);

    useEffect(() => {
      if (stage === 'IDLE' || stage === 'COMPLETE' || limitSec <= 0 || isPaused) return;

      let lastPerf = performance.now();
      const timer = window.setInterval(() => {
        const now = performance.now();
        const deltaSec = Math.min(0.5, Math.max(0, (now - lastPerf) / 1000));
        lastPerf = now;
        elapsedAccRef.current += deltaSec;
        const sec = elapsedAccRef.current;
        stageElapsedSecRef.current = sec;
        setElapsedSec(sec);

        if (stage === 'EXHALE_PAUSE') {
          const remCeil = Math.ceil(limitSec - sec);
          if (remCeil >= 1 && remCeil <= 3 && remCeil !== lastCountdownTickRef.current) {
            lastCountdownTickRef.current = remCeil;
            onTickRef.current(remCeil);
          }
        }

        if (sec >= limitSec) {
          window.clearInterval(timer);
          onCompleteRef.current(stage);
        }
      }, 150);

      return () => window.clearInterval(timer);
    }, [stage, limitSec, stageStartedAt, isPaused, stageElapsedSecRef]);

    if (stage === 'IDLE' || stage === 'COMPLETE') return null;

    const progressPct = Math.min(100, (elapsedSec / Math.max(1, limitSec)) * 100);
    const remainingSec = Math.max(0, limitSec - elapsedSec);
    const activeStepIdx = STAGE_STEPS.findIndex(s => s.id === stage);

    return (
      <div
        className={`rounded-lg border px-3 py-2.5 flex flex-col gap-2 ${
          isDarkMode ? 'bg-slate-900/65 border-amber-500/30' : 'bg-amber-50/80 border-amber-300'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {STAGE_STEPS.map((step, idx) => {
              const isCurrent = idx === activeStepIdx;
              const isDone = idx < activeStepIdx;
              return (
                <span
                  key={step.id}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                    isCurrent
                      ? isDarkMode
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-semibold'
                        : 'bg-amber-100 text-amber-900 border-amber-400 font-semibold'
                      : isDone
                        ? isDarkMode
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-400'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-500'
                          : 'border-slate-300 bg-white/60 text-slate-500'
                  }`}
                >
                  {step.id === 'EXHALE_PAUSE'
                    ? `${isIntuitive ? step.intuitiveLabel : step.label} (${pauseDurationCap}s max)`
                    : isIntuitive
                      ? step.intuitiveLabel
                      : step.label}
                </span>
              );
            })}
          </div>
          <span
            className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
              isDarkMode ? 'text-amber-400' : 'text-amber-800'
            }`}
          >
            {remainingSec.toFixed(1)}s left
          </span>
        </div>

        <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-amber-200/70'}`}>
          <div
            className={`h-full rounded-full transition-[width] duration-150 ${
              stage === 'EXHALE_PAUSE'
                ? 'bg-amber-500'
                : stage === 'MEDITATIVE_SUSTAIN'
                  ? 'bg-emerald-500'
                  : 'bg-cyan-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {stage === 'EXHALE_PAUSE' && (
          <div
            className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono ${
              isDarkMode ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            <span className="leading-snug break-words">
              {isSqiGated
                ? isIntuitive
                  ? 'Signal noisy -- pausing echo sampling until stillness returns...'
                  : 'SQI gated -- pausing clean standing-wave sampling until signal settles...'
                : elapsedSec < 2.2
                  ? isIntuitive
                    ? 'Letting your chest settle into stillness...'
                    : 'Settling 2.0s narrowband window (excluding pre-pause breath)...'
                  : isIntuitive
                    ? 'Measuring your pulse echo while still...'
                    : 'Sampling clean standing-wave amplification...'}
            </span>
            <span className={`shrink-0 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700 font-medium'}`}>
              {isIntuitive ? 'Press Spacebar anytime to breathe' : 'Press Spacebar anytime to release'}
            </span>
          </div>
        )}
      </div>
    );
  }
);
ProtocolStepperBar.displayName = 'ProtocolStepperBar';

/**
 * 60 FPS Zero-Crossing Phase-Locked Standing-Wave Oscilloscope.
 * Uses pure extractPhaseLockedWindow + monotone cubic splines (traceMonotoneSpline)
 * + critically-damped spring interpolation, with full empty-buffer cache reset and
 * Dark/Light contrast adaptation.
 */
const StandingWaveOscilloscope: React.FC<{
  trace: number[];
  traceTimes: number[];
  hasActiveSignal: boolean;
  isWarmedUp: boolean;
  peakFreqHz: number;
  restPointsPerSec: number;
  inZone: boolean;
  isIntuitive: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isDarkMode: boolean;
}> = React.memo(
  ({
    trace,
    traceTimes,
    hasActiveSignal,
    isWarmedUp,
    peakFreqHz,
    restPointsPerSec,
    inZone,
    isIntuitive,
    isHidden,
    isPowered,
    isDarkMode
  }) => {
    const latestScopeRef = useRef({
      inZone,
      isIntuitive,
      isDarkMode,
      hasActiveSignal
    });
    latestScopeRef.current = { inZone, isIntuitive, isDarkMode, hasActiveSignal };

    const waveRef = useRef<{
      initialized: boolean;
      current: Float32Array;
      velocity: Float32Array;
      target: Float32Array;
      smoothMaxAbs: number;
      zoneBlend: number;
      px: Float32Array;
      py: Float32Array;
      pyMirror: Float32Array;
    }>({
      initialized: false,
      current: new Float32Array(BENTOV_PHASE_GRID_POINTS),
      velocity: new Float32Array(BENTOV_PHASE_GRID_POINTS),
      target: new Float32Array(BENTOV_PHASE_GRID_POINTS),
      smoothMaxAbs: 2.5,
      zoneBlend: 0,
      px: new Float32Array(BENTOV_PHASE_GRID_POINTS),
      py: new Float32Array(BENTOV_PHASE_GRID_POINTS),
      pyMirror: new Float32Array(BENTOV_PHASE_GRID_POINTS)
    });

    // Extract phase-locked target outside the 60 fps draw loop; reset immediately when buffer clears
    useEffect(() => {
      const st = waveRef.current;
      if (
        !hasActiveSignal ||
        !trace ||
        trace.length < 12 ||
        !traceTimes ||
        traceTimes.length !== trace.length
      ) {
        st.initialized = false;
        st.current.fill(0);
        st.velocity.fill(0);
        st.target.fill(0);
        st.smoothMaxAbs = 2.5;
        st.zoneBlend = 0;
        return;
      }

      const res = extractPhaseLockedWindow(trace, traceTimes, peakFreqHz, st.target);
      if (!res.locked) return;

      if (!st.initialized) {
        st.current.set(st.target);
        st.velocity.fill(0);
        st.smoothMaxAbs = Math.max(2.0, res.peakAbs);
        st.initialized = true;
      }
    }, [hasActiveSignal, trace, traceTimes, peakFreqHz]);

    const drawOscilloscope = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
      const {
        inZone: zone,
        isIntuitive: intuitive,
        isDarkMode: dark,
        hasActiveSignal: activeSig
      } = latestScopeRef.current;
      const st = waveRef.current;
      const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

      ctx.clearRect(0, 0, width, height);

      ctx.fillStyle = dark ? '#05080f' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      const midY = height * 0.52;
      const padX = 12;
      const usableW = Math.max(1, width - padX * 2);

      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.24)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padX, midY);
      ctx.lineTo(width - padX, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.30)' : 'rgba(71, 85, 105, 0.38)';
      for (let c = 0; c <= BENTOV_LOCKED_CYCLES; c++) {
        const nx = padX + (c / BENTOV_LOCKED_CYCLES) * usableW;
        ctx.beginPath();
        ctx.arc(nx, midY, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!activeSig || !st.initialized) {
        ctx.fillStyle = dark ? '#64748b' : '#475569';
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          intuitive
            ? 'Waiting for your chest motion signal...'
            : 'Awaiting 3.0-10.5 Hz filtered thoracic waveform...',
          width / 2,
          midY + 4
        );
        return;
      }

      // Critically-damped spring integration (zero overshoot)
      const omega = 5.2;
      const omega2 = omega * omega;
      const damp = 2 * omega;
      let frameMaxAbs = 1.6;
      for (let i = 0; i < BENTOV_PHASE_GRID_POINTS; i++) {
        const disp = st.target[i] - st.current[i];
        const acc = omega2 * disp - damp * st.velocity[i];
        st.velocity[i] += acc * safeDt;
        st.current[i] += st.velocity[i] * safeDt;
        const absV = Math.abs(st.current[i]);
        if (absV > frameMaxAbs) frameMaxAbs = absV;
      }

      st.zoneBlend = glide(st.zoneBlend, zone ? 1 : 0, 3.5, safeDt);
      const yRate = frameMaxAbs > st.smoothMaxAbs ? 4.5 : 1.6;
      st.smoothMaxAbs = glide(st.smoothMaxAbs, frameMaxAbs, yRate, safeDt);
      const scaleY = (height * 0.36) / Math.max(1.5, st.smoothMaxAbs);

      for (let i = 0; i < BENTOV_PHASE_GRID_POINTS; i++) {
        const u = i / (BENTOV_PHASE_GRID_POINTS - 1);
        st.px[i] = padX + u * usableW;
        const dy = st.current[i] * scaleY;
        st.py[i] = midY - dy;
        st.pyMirror[i] = midY + dy * 0.92;
      }

      // High-contrast Dark vs Light mode wave palette
      const zb = st.zoneBlend;
      const rCore = dark
        ? Math.round(56 + (251 - 56) * zb)
        : Math.round(2 + (217 - 2) * zb);
      const gCore = dark
        ? Math.round(189 + (191 - 189) * zb)
        : Math.round(132 + (119 - 132) * zb);
      const bCore = dark
        ? Math.round(248 + (36 - 248) * zb)
        : Math.round(199 + (6 - 199) * zb);

      // Subtle inverted harmonic reflection (incident + reflected aortic standing wave)
      const mirrorAlpha = (dark ? 0.16 : 0.22) + zb * 0.14;
      ctx.beginPath();
      traceMonotoneSpline(ctx, st.px, st.pyMirror, BENTOV_PHASE_GRID_POINTS);
      ctx.strokeStyle = `rgba(${rCore}, ${gCore}, ${bCore}, ${mirrorAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Monotone spline liquid gradient envelope (zero overshoot)
      ctx.beginPath();
      ctx.moveTo(st.px[0], midY);
      traceMonotoneSpline(ctx, st.px, st.py, BENTOV_PHASE_GRID_POINTS, true);
      ctx.lineTo(st.px[BENTOV_PHASE_GRID_POINTS - 1], midY);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, `rgba(${rCore}, ${gCore}, ${bCore}, ${(dark ? 0.22 + zb * 0.08 : 0.18 + zb * 0.08).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${rCore}, ${gCore}, ${bCore}, 0.02)`);
      grad.addColorStop(1, `rgba(${rCore}, ${gCore}, ${bCore}, ${(dark ? 0.22 + zb * 0.08 : 0.18 + zb * 0.08).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fill();

      // Luminous outer glow + crisp monotone foreground spline
      ctx.beginPath();
      traceMonotoneSpline(ctx, st.px, st.py, BENTOV_PHASE_GRID_POINTS);
      ctx.strokeStyle = `rgba(${rCore}, ${gCore}, ${bCore}, ${(dark ? 0.26 + zb * 0.1 : 0.18 + zb * 0.08).toFixed(3)})`;
      ctx.lineWidth = 4.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      traceMonotoneSpline(ctx, st.px, st.py, BENTOV_PHASE_GRID_POINTS);
      ctx.strokeStyle = `rgb(${rCore}, ${gCore}, ${bCore})`;
      ctx.lineWidth = 1.9;
      ctx.stroke();

      // Rest-point turning beads sit directly on the monotone spline crests & troughs
      const minProm = st.smoothMaxAbs * 0.24;
      const minSepIdx = Math.max(4, Math.round((22 / Math.max(1, usableW)) * BENTOV_PHASE_GRID_POINTS));
      const restIndices = detectStandingWaveRestPoints(st.current, minProm, minSepIdx);
      for (let r = 0; r < restIndices.length; r++) {
        const idx = restIndices[r];
        const x = st.px[idx];
        const y = st.py[idx];
        ctx.fillStyle = dark
          ? `rgba(245, 158, 11, ${(0.22 + zb * 0.22).toFixed(3)})`
          : `rgba(217, 119, 6, ${(0.2 + zb * 0.18).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 5.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = dark ? '#fef3c7' : '#fffbeb';
        ctx.strokeStyle = dark ? '#f59e0b' : '#b45309';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Micro-badges (responsive shortening on narrow canvases to prevent overlap)
      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.78)' : 'rgba(51, 65, 85, 0.85)';
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'left';
      const leftBadge =
        width < 260
          ? intuitive
            ? 'Locked Wave'
            : `${BENTOV_LOCKED_CYCLES} Cycles`
          : intuitive
            ? 'Standing Wave · Locked in Place'
            : `Phase-Locked · ${BENTOV_LOCKED_CYCLES} Cycles`;
      ctx.fillText(leftBadge, 8, 13);
      ctx.textAlign = 'right';
      ctx.fillText(
        intuitive ? `size +/-${st.smoothMaxAbs.toFixed(1)}` : `+/-${st.smoothMaxAbs.toFixed(1)} mG`,
        width - 8,
        13
      );
    }, []);

    return (
      <div
        className={`mt-3 pt-3 border-t ${
          isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-[10px] font-mono">
          <span className={`leading-snug break-words ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
            {isIntuitive
              ? 'Standing Chest Wave (Locked in Place) · Dots mark calm turn-around peaks'
              : 'Phase-Locked Thoracic Standing Wave (3.0-10.5 Hz · 4 Cycles) · Dots = Mechanical Rest Points'}
          </span>
          <span className={`shrink-0 tabular-nums ${isDarkMode ? 'text-amber-400' : 'text-amber-700 font-medium'}`}>
            {hasActiveSignal && isWarmedUp
              ? isIntuitive
                ? `${peakFreqHz.toFixed(2)} Hz · ${restPointsPerSec.toFixed(1)} pauses/s`
                : `${peakFreqHz.toFixed(2)} Hz · ${restPointsPerSec.toFixed(1)} rest pts/s`
              : hasActiveSignal
                ? 'Calibrating...'
                : '--'}
          </span>
        </div>
        <div
          className={`w-full h-24 rounded-lg overflow-hidden border ${
            isDarkMode ? 'border-slate-800/90' : 'border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={drawOscilloscope}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={
              isIntuitive
                ? 'Live picture of the tiny wave your heartbeat sends through your chest'
                : 'Zero-crossing phase-locked thoracic standing-wave oscilloscope with anchored mechanical rest-point markers'
            }
          />
        </div>
      </div>
    );
  }
);
StandingWaveOscilloscope.displayName = 'StandingWaveOscilloscope';

export const BentovStandingWaveModule: React.FC<BentovStandingWaveModuleProps> = ({
  id,
  index,
  accBuffer,
  bentovMetrics,
  bpm,
  rmssd,
  coherenceScore,
  syntropyIndex = 0,
  breathCadenceBpm,
  isSimulating,
  isConnected = false,
  isAccActive,
  epochRejected = false,
  artifactRate = 0,
  chestRespBpm,
  isPacerRunning = false,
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

  const isIntuitive = globalLens === 'INTUITIVE';
  const copy = LENS_COPY[isIntuitive ? 'INTUITIVE' : 'CLASSICAL'];

  const [viewTab, setViewTab] = useState<ViewTab>('STANDING_WAVE');
  const [showAudioDrawer, setShowAudioDrawer] = useState<boolean>(false);
  const [showTuneDrawer, setShowTuneDrawer] = useState<boolean>(false);
  const [showDeepPhysics, setShowDeepPhysics] = useState<boolean>(false);
  const [fallbackAnalysis, setFallbackAnalysis] = useState<BentovAnalysisResult>(EMPTY_BENTOV_ANALYSIS);

  // 3-Stage Eyes-Closed Protocol State (Hard safety cap: 10s, 15s, or 20s max pause)
  const [pauseDurationCap, setPauseDurationCap] = useState<10 | 15 | 20>(15);
  const [stage, setStage] = useState<ProtocolStage>('IDLE');
  const [stageStartedAt, setStageStartedAt] = useState<number>(0);
  const [baselineAmp, setBaselineAmp] = useState<number | null>(null);
  const [pauseAmp, setPauseAmp] = useState<number | null>(null);
  const [sustainPurityPeak, setSustainPurityPeak] = useState<number>(0);
  const [completedSummary, setCompletedSummary] = useState<BentovProtocolSummary | null>(null);
  const [loggedToMemory, setLoggedToMemory] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Opt-in Audio State (strictly OFF by default on mount)
  const [audioPrefs, setAudioPrefs] = useState<BentovAudioPrefs>(DEFAULT_AUDIO_PREFS);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [cueNotice, setCueNotice] = useState<CueNotice | null>(null);
  const [carrierBaseHz, setCarrierBaseHz] = useState<number>(136.1);
  const [liveBeatHz, setLiveBeatHz] = useState<number>(7.12);
  const [slowMoScale, setSlowMoScale] = useState<0.1 | 0.25 | 0.5>(0.25);

  // Unified Breath Pacer bridge status
  const [bridgeSnap, setBridgeSnap] = useState(() => breathSessionBridge.getSnapshot());

  // Warmup, Freshness, SQI, Hysteresis Lock & Real-Hardware Personal Records
  const [records, setRecords] = useState<BentovPersonalRecords>(() => loadBentovRecords());
  const [telemetryStatus, setTelemetryStatus] = useState<{
    spanSec: number;
    warmupPct: number;
    isWarmedUp: boolean;
    isSignalStale: boolean;
    excessiveMotion: boolean;
    locked: boolean;
    currentStreakSec: number;
    longestSessionStreakSec: number;
  }>({
    spanSec: 0,
    warmupPct: 0,
    isWarmedUp: false,
    isSignalStale: false,
    excessiveMotion: false,
    locked: false,
    currentStreakSec: 0,
    longestSessionStreakSec: 0
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useVisibilityPause(containerRef, isHidden, isPowered, '180px 0px');
  const protocolRunning = stage !== 'IDLE' && stage !== 'COMPLETE';
  const useFallbackPoll =
    !bentovMetrics && isPowered && !isHidden && (isVisible || protocolRunning || audioPrefs.binauralLock);

  // Refs synced to latest props/state for timers & audio callbacks
  const isHiddenRef = useRef(isHidden);
  isHiddenRef.current = isHidden;
  const isPoweredRef = useRef(isPowered);
  isPoweredRef.current = isPowered;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const epochRejectedRef = useRef(epochRejected);
  epochRejectedRef.current = epochRejected;
  const artifactRateRef = useRef(artifactRate);
  artifactRateRef.current = Number.isFinite(artifactRate) ? artifactRate : 0;
  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const carrierBaseHzRef = useRef(carrierBaseHz);
  carrierBaseHzRef.current = carrierBaseHz;
  const recordsRef = useRef(records);
  recordsRef.current = records;

  const cueNoticeTimerRef = useRef<number | null>(null);
  const saveNoticeTimerRef = useRef<number | null>(null);
  const stageElapsedSecRef = useRef<number>(0);

  const baselineSamplesRef = useRef<number[]>([]);
  const pauseSamplesRef = useRef<number[]>([]);
  const peakFreqSamplesRef = useRef<number[]>([]);
  const noisySampleCountRef = useRef<number>(0);
  const baselineAmpRef = useRef<number | null>(baselineAmp);
  baselineAmpRef.current = baselineAmp;
  const pauseAmpRef = useRef<number | null>(pauseAmp);
  pauseAmpRef.current = pauseAmp;
  const sustainPurityPeakRef = useRef<number>(sustainPurityPeak);
  sustainPurityPeakRef.current = sustainPurityPeak;
  const smoothedBeatHzRef = useRef<number>(7.12);

  // Freshness & lock-streak state refs
  const lastSeenAccTRef = useRef<number>(0);
  const lastFreshWallMsRef = useRef<number>(0);
  const lockStateRef = useRef<BentovLockState>({ ...INITIAL_BENTOV_LOCK_STATE });
  const streakRef = useRef<{ current: number; longest: number; persistTicks: number }>({
    current: 0,
    longest: 0,
    persistTicks: 0
  });

  // Fallback main-thread poll only when shared worker bentovMetrics is not supplied
  useEffect(() => {
    if (!useFallbackPoll) return;
    const timer = window.setInterval(() => {
      const samples = accBuffer.current;
      if (!samples || samples.length < 40) {
        setFallbackAnalysis(prev => (prev.hasData ? EMPTY_BENTOV_ANALYSIS : prev));
        return;
      }
      setFallbackAnalysis(analyzeBentovStandingWave(samples, BENTOV_WARMUP_SEC));
    }, 380);
    return () => window.clearInterval(timer);
  }, [accBuffer, useFallbackPoll]);

  const analysis = bentovMetrics ?? fallbackAnalysis;
  const latestAnalysisRef = useRef<BentovAnalysisResult>(analysis);
  latestAnalysisRef.current = analysis;

  // Track ACC freshness whenever new analysis frames arrive
  useEffect(() => {
    const acc = accBuffer.current;
    const traceTimes = analysis.verticalTraceTimes;
    const tailT =
      acc && acc.length > 0
        ? acc[acc.length - 1].t
        : traceTimes && traceTimes.length > 0
          ? traceTimes[traceTimes.length - 1]
          : 0;

    if (!analysis.hasData && (!acc || acc.length < 2)) {
      lastSeenAccTRef.current = 0;
      lastFreshWallMsRef.current = 0;
      lockStateRef.current = { ...INITIAL_BENTOV_LOCK_STATE };
      streakRef.current = { current: 0, longest: 0, persistTicks: 0 };
      smoothedBeatHzRef.current = 7.12;
      setLiveBeatHz(7.12);
      setTelemetryStatus({
        spanSec: 0,
        warmupPct: 0,
        isWarmedUp: false,
        isSignalStale: false,
        excessiveMotion: false,
        locked: false,
        currentStreakSec: 0,
        longestSessionStreakSec: 0
      });
      return;
    }

    if (tailT > 0 && tailT !== lastSeenAccTRef.current) {
      lastSeenAccTRef.current = tailT;
      lastFreshWallMsRef.current = performance.now();
    } else if (analysis.hasData && lastFreshWallMsRef.current === 0) {
      lastFreshWallMsRef.current = performance.now();
    }
  }, [analysis, accBuffer]);

  // Reset staleness anchor cleanly upon waking from hidden/standby
  useEffect(() => {
    if (!isHidden && isPowered && latestAnalysisRef.current.hasData) {
      lastFreshWallMsRef.current = performance.now();
    }
  }, [isHidden, isPowered]);

  // Subscribe to global master mute, sensoryCueEngine config, native binaural engine, and unified breath bridge
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setMasterMuted(muted);
      if (muted) {
        setAudioPrefs(prev => {
          if (!prev.binauralLock) return prev;
          const next = { ...prev, binauralLock: false };
          audioPrefsRef.current = next;
          return next;
        });
      }
    });
    const unsubCue = sensoryCueEngine.subscribe(setCueCfg);
    const unsubAudio = bentovWaveAudio.subscribe(st => {
      setAudioPrefs(prev => {
        if (prev.binauralLock === st.active) return prev;
        const next = { ...prev, binauralLock: st.active };
        audioPrefsRef.current = next;
        return next;
      });
    });
    const unsubBridge = breathSessionBridge.subscribe(setBridgeSnap);

    return () => {
      unsubMute();
      unsubCue();
      unsubAudio();
      unsubBridge();
      if (cueNoticeTimerRef.current !== null) window.clearTimeout(cueNoticeTimerRef.current);
      if (saveNoticeTimerRef.current !== null) window.clearTimeout(saveNoticeTimerRef.current);
    };
  }, []);

  const flashCueNotice = useCallback((soundLabel: string, reason: string, tone: CueNotice['tone'] = 'amber') => {
    setCueNotice({ soundLabel, reason, tone });
    if (cueNoticeTimerRef.current !== null) window.clearTimeout(cueNoticeTimerRef.current);
    cueNoticeTimerRef.current = window.setTimeout(() => {
      cueNoticeTimerRef.current = null;
      setCueNotice(null);
    }, 4500);
  }, []);

  const flashSaveNotice = useCallback((msg: string) => {
    setSaveNotice(msg);
    if (saveNoticeTimerRef.current !== null) window.clearTimeout(saveNoticeTimerRef.current);
    saveNoticeTimerRef.current = window.setTimeout(() => {
      saveNoticeTimerRef.current = null;
      setSaveNotice(null);
    }, 4500);
  }, []);

  const playProtocolChime = useCallback(
    (kind: 'crystal' | 'bowl' | 'tick' | 'lock' | 'release', opts?: { freqHz?: number; gainScale?: number }) => {
      if (isHiddenRef.current || !isPoweredRef.current) return;
      if (audioArbiter.isMuted() || !audioPrefsRef.current.protocolChimes) return;
      sensoryCueEngine.playChime(kind, { ...opts, force: true });
    },
    []
  );

  const speakProtocolCue = useCallback((text: string) => {
    if (isHiddenRef.current || !isPoweredRef.current) return;
    if (audioArbiter.isMuted() || !audioPrefsRef.current.spokenGuide) return;
    sensoryCueEngine.speak(text, { interrupt: true, force: true });
  }, []);

  const updateAudioPrefs = useCallback(
    (patch: Partial<BentovAudioPrefs>) => {
      if (patch.binauralLock === true) {
        if (audioArbiter.isMuted()) {
          flashCueNotice(
            'Master audio muted',
            'Unmute global app audio to enable Binaural Lock',
            'amber'
          );
          return;
        }
        const curAnalysis = latestAnalysisRef.current;
        const beatHz = computeBinauralTargetHz(
          smoothedBeatHzRef.current,
          curAnalysis.peakFreqHz,
          curAnalysis.hasData,
          1.0
        );
        smoothedBeatHzRef.current = beatHz;
        setLiveBeatHz(beatHz);
        const started = bentovWaveAudio.start(carrierBaseHzRef.current, beatHz);
        if (!started) {
          flashCueNotice(
            'Audio unavailable',
            'Could not start stereo binaural engine while muted or blocked',
            'amber'
          );
          return;
        }
      } else if (patch.binauralLock === false) {
        bentovWaveAudio.stop();
      }

      if (patch.spokenGuide === false) {
        sensoryCueEngine.cancelSpeech();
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
    bentovWaveAudio.stop();
    sensoryCueEngine.cancelSpeech();
    setAudioPrefs(DEFAULT_AUDIO_PREFS);
    audioPrefsRef.current = DEFAULT_AUDIO_PREFS;
  }, []);

  // 1 Hz lifecycle-guarded telemetry, warmup, freshness, SQI & real-hardware-only PR tick
  useEffect(() => {
    if (isHidden || !isPowered) return;

    const evaluateTick = () => {
      const now = performance.now();
      const acc = accBuffer.current;
      const cur = latestAnalysisRef.current;

      let stats = computeAccWindowStats(acc, BENTOV_WARMUP_SEC);
      // Graceful fallback if an isolated host supplies bentovMetrics without populating accBuffer
      if (stats.sampleCount < 2 && cur.hasData && cur.verticalTraceTimes.length >= 2) {
        const t0 = cur.verticalTraceTimes[0];
        const t1 = cur.verticalTraceTimes[cur.verticalTraceTimes.length - 1];
        const span = Math.max(0, (t1 - t0) / 1000);
        stats = {
          sampleCount: cur.verticalTraceTimes.length,
          spanSec: +Math.min(BENTOV_WARMUP_SEC, Math.max(span, BENTOV_WARMUP_SEC)).toFixed(2),
          latestT: t1,
          warmupPct: 100,
          isWarmedUp: true,
          dynamicRmsG: 0,
          excessiveMotion: false
        };
      }

      if (stats.latestT > 0 && stats.latestT !== lastSeenAccTRef.current) {
        lastSeenAccTRef.current = stats.latestT;
        lastFreshWallMsRef.current = now;
      }

      const hasSamples = cur.hasData || stats.sampleCount >= 2;
      const isSignalStale =
        hasSamples &&
        lastFreshWallMsRef.current > 0 &&
        now - lastFreshWallMsRef.current > BENTOV_SIGNAL_STALE_MS;

      const hasFreshData = cur.hasData && !isSignalStale;
      const sqi = evaluateBentovSqiGate({
        epochRejected: epochRejectedRef.current,
        artifactRate: artifactRateRef.current,
        excessiveMotion: stats.excessiveMotion
      });

      const nextLock = stepBentovLockHysteresis(lockStateRef.current, {
        hasFreshData,
        isWarmedUp: stats.isWarmedUp,
        sqiGated: sqi.gated,
        peakFreqHz: cur.peakFreqHz,
        spectralPurity: cur.spectralPurity,
        bandAmplitudeMg: cur.bandAmplitudeMg
      });
      lockStateRef.current = nextLock;

      const allowPersist = canPersistBentovData({
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current,
        hasFreshData,
        isWarmedUp: stats.isWarmedUp,
        sqiGated: sqi.gated
      });

      if (nextLock.locked && !sqi.gated && hasFreshData && stats.isWarmedUp) {
        streakRef.current.current += 1;
        streakRef.current.longest = Math.max(streakRef.current.longest, streakRef.current.current);
        streakRef.current.persistTicks += 1;

        if (allowPersist) {
          const merged = mergeBentovRecords(recordsRef.current, {
            currentStreakSec: streakRef.current.current,
            lockedTickIncrement: 1,
            allowPersist: true
          });
          if (merged.changed) {
            recordsRef.current = merged.records;
            if (merged.newBestStreak || streakRef.current.persistTicks % 5 === 0) {
              saveBentovRecords(merged.records);
              setRecords(merged.records);
            }
          }
        }
      } else if (!hasFreshData || !stats.isWarmedUp || sqi.gated || !nextLock.locked) {
        streakRef.current.current = 0;
      }

      setTelemetryStatus({
        spanSec: hasFreshData ? stats.spanSec : 0,
        warmupPct: hasFreshData ? stats.warmupPct : 0,
        isWarmedUp: hasFreshData && stats.isWarmedUp,
        isSignalStale,
        excessiveMotion: stats.excessiveMotion,
        locked: nextLock.locked,
        currentStreakSec: streakRef.current.current,
        longestSessionStreakSec: streakRef.current.longest
      });
    };

    evaluateTick();
    const timer = window.setInterval(evaluateTick, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, accBuffer]);

  const sqiGate = useMemo(
    () =>
      evaluateBentovSqiGate({
        epochRejected,
        artifactRate,
        excessiveMotion: telemetryStatus.excessiveMotion
      }),
    [epochRejected, artifactRate, telemetryStatus.excessiveMotion]
  );

  const sqiGatedRef = useRef(sqiGate.gated);
  sqiGatedRef.current = sqiGate.gated;

  const hasActiveSignal = analysis.hasData && !telemetryStatus.isSignalStale;
  const isWarmedUp = hasActiveSignal && telemetryStatus.isWarmedUp;
  const warmupLeftSec = Math.max(0, BENTOV_WARMUP_SEC - telemetryStatus.spanSec);
  const hasActiveSignalRef = useRef(hasActiveSignal);
  hasActiveSignalRef.current = hasActiveSignal;
  const isWarmedUpRef = useRef(isWarmedUp);
  isWarmedUpRef.current = isWarmedUp;

  // Accumulate protocol statistics only on fresh, clean, non-SQI-gated frames while active
  useEffect(() => {
    if (!hasActiveSignal || isHidden || !isPowered) return;
    if (stage === 'IDLE' || stage === 'COMPLETE') return;

    if (sqiGate.gated) {
      noisySampleCountRef.current += 1;
      return;
    }

    if (stage === 'BASELINE') {
      baselineSamplesRef.current.push(analysis.bandAmplitudeMg);
      peakFreqSamplesRef.current.push(analysis.peakFreqHz);
    } else if (stage === 'EXHALE_PAUSE') {
      // Wait 2.2s of active pause time for the fast 2.0s window to clear pre-pause breath
      if (stageElapsedSecRef.current >= 2.2) {
        pauseSamplesRef.current.push(analysis.fastBandAmplitudeMg);
      }
      peakFreqSamplesRef.current.push(analysis.peakFreqHz);
    } else if (stage === 'MEDITATIVE_SUSTAIN') {
      setSustainPurityPeak(prev => Math.max(prev, analysis.spectralPurity));
      peakFreqSamplesRef.current.push(analysis.peakFreqHz);
    }
  }, [analysis, hasActiveSignal, isHidden, isPowered, stage, sqiGate.gated]);

  // Smoothly retune binaural engine via EMA while active, visible, powered, and unmuted
  useEffect(() => {
    if (!audioPrefs.binauralLock || isHidden || !isPowered || masterMuted) return;
    if (!bentovWaveAudio.isActive()) return;
    const nextBeat = computeBinauralTargetHz(
      smoothedBeatHzRef.current,
      analysis.peakFreqHz,
      hasActiveSignal && isWarmedUp && !sqiGate.gated
    );
    smoothedBeatHzRef.current = nextBeat;
    setLiveBeatHz(nextBeat);
    bentovWaveAudio.update(carrierBaseHz, nextBeat, analysis.spectralPurity);
  }, [
    audioPrefs.binauralLock,
    isHidden,
    isPowered,
    masterMuted,
    carrierBaseHz,
    analysis.peakFreqHz,
    analysis.spectralPurity,
    hasActiveSignal,
    isWarmedUp,
    sqiGate.gated
  ]);

  // Synchronize simulator pause mode cleanly (only when simulating, visible, and powered)
  useEffect(() => {
    if (!isSimulating || isHidden || !isPowered || stage === 'IDLE' || stage === 'COMPLETE') {
      BioSimEngine.setBreathPauseMode('NONE');
    } else if (stage === 'EXHALE_PAUSE') {
      BioSimEngine.setBreathPauseMode('EXHALE_PAUSE');
    } else if (stage === 'MEDITATIVE_SUSTAIN') {
      BioSimEngine.setBreathPauseMode('MEDITATIVE_SUSTAIN');
    } else {
      BioSimEngine.setBreathPauseMode('NONE');
    }
  }, [stage, isPowered, isHidden, isSimulating]);

  // Stop audio, speech, and simulator pause mode whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      BioSimEngine.setBreathPauseMode('NONE');
      bentovWaveAudio.stop();
      sensoryCueEngine.cancelSpeech();
    }
    if (!isPowered) {
      setStage(prev => (prev !== 'IDLE' && prev !== 'COMPLETE' ? 'IDLE' : prev));
    }
    return () => {
      BioSimEngine.setBreathPauseMode('NONE');
      bentovWaveAudio.stop();
      sensoryCueEngine.cancelSpeech();
    };
  }, [isHidden, isPowered]);

  const finishPauseAndEnterSustain = useCallback(
    (releasedEarly: boolean) => {
      const latest = latestAnalysisRef.current;
      const avgPause =
        pauseSamplesRef.current.length > 0
          ? pauseSamplesRef.current.reduce((a, b) => a + b, 0) / pauseSamplesRef.current.length
          : Math.max(0, latest.fastBandAmplitudeMg || latest.bandAmplitudeMg);
      setPauseAmp(+avgPause.toFixed(2));
      setStage('MEDITATIVE_SUSTAIN');
      setStageStartedAt(performance.now());
      stageElapsedSecRef.current = 0;
      playProtocolChime('release', { freqHz: 432 });
      speakProtocolCue(
        releasedEarly
          ? 'Released safely. Continue with calm, shallow breathing to sustain the standing wave.'
          : 'Release smoothly. Resume effortless, shallow breathing to sustain the standing wave.'
      );
    },
    [playProtocolChime, speakProtocolCue]
  );

  const handleStageComplete = useCallback(
    (completedStage: Exclude<ProtocolStage, 'IDLE' | 'COMPLETE'>) => {
      const latest = latestAnalysisRef.current;
      if (completedStage === 'BASELINE') {
        const avgBase =
          baselineSamplesRef.current.length > 0
            ? baselineSamplesRef.current.reduce((a, b) => a + b, 0) / baselineSamplesRef.current.length
            : Math.max(0, latest.bandAmplitudeMg);
        setBaselineAmp(+avgBase.toFixed(2));
        pauseSamplesRef.current = [];
        setStage('EXHALE_PAUSE');
        setStageStartedAt(performance.now());
        stageElapsedSecRef.current = 0;
        playProtocolChime('bowl', { freqHz: 256 });
        speakProtocolCue(
          `Gently exhale and pause comfortably for up to ${pauseDurationCap} seconds. Press spacebar anytime to release early.`
        );
      } else if (completedStage === 'EXHALE_PAUSE') {
        finishPauseAndEnterSustain(false);
      } else if (completedStage === 'MEDITATIVE_SUSTAIN') {
        BioSimEngine.setBreathPauseMode('NONE');
        const allowPersist = canPersistBentovData({
          isConnected: isConnectedRef.current,
          isSimulating: isSimulatingRef.current,
          hasFreshData: hasActiveSignalRef.current,
          isWarmedUp: isWarmedUpRef.current,
          sqiGated: sqiGatedRef.current
        });
        const summary = buildProtocolSummary({
          baselineSamples: baselineSamplesRef.current,
          pauseSamples: pauseSamplesRef.current,
          peakFreqSamples: peakFreqSamplesRef.current,
          sustainPurityPeak: sustainPurityPeakRef.current,
          baselineAmpFallback: baselineAmpRef.current,
          pauseAmpFallback: pauseAmpRef.current,
          liveBandAmplitudeMg: latest.bandAmplitudeMg,
          liveFastAmplitudeMg: latest.fastBandAmplitudeMg,
          livePeakFreqHz: latest.peakFreqHz,
          pauseDurationSec: pauseDurationCap,
          noisySampleCount: noisySampleCountRef.current,
          demoUnsaved: !isConnectedRef.current || isSimulatingRef.current
        });

        if (allowPersist && summary.sqiClean) {
          const merged = mergeBentovRecords(recordsRef.current, {
            gainRatio: summary.gainRatio,
            sustainPurityPct: summary.sustainPurityPeak,
            allowPersist: true
          });
          if (merged.changed) {
            recordsRef.current = merged.records;
            saveBentovRecords(merged.records);
            setRecords(merged.records);
          }
        }

        setCompletedSummary(summary);
        setLoggedToMemory(false);
        setStage('COMPLETE');
        playProtocolChime('lock', { freqHz: 396 });
        speakProtocolCue('Protocol complete. Gently return attention to the room.');
      }
    },
    [pauseDurationCap, finishPauseAndEnterSustain, playProtocolChime, speakProtocolCue]
  );

  const handleCountdownTick = useCallback(
    (remCeil: number) => {
      playProtocolChime('tick', { freqHz: 480 + (4 - remCeil) * 32, gainScale: 0.4 });
    },
    [playProtocolChime]
  );

  // Eyes-closed Spacebar safety shortcut: immediately release breath during EXHALE_PAUSE
  useEffect(() => {
    if (stage !== 'EXHALE_PAUSE' || isHidden || !isPowered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      e.preventDefault();
      finishPauseAndEnterSustain(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, isHidden, isPowered, finishPauseAndEnterSustain]);

  const linkedPacerRunning = Boolean(isPacerRunning || bridgeSnap?.isRunning);

  const pauseUnifiedPacerIfRunning = useCallback(() => {
    if (isPacerRunning && onStopPacer) {
      onStopPacer();
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.isRunning) {
      if (onStopPacer) onStopPacer();
      else snap.onToggleRun?.();
    }
  }, [isPacerRunning, onStopPacer]);

  const startProtocol = (e?: React.MouseEvent<HTMLButtonElement>) => {
    // Blur clicked button so Spacebar never re-triggers a focused control during eyes-closed pause
    e?.currentTarget?.blur();
    // Pause central Breath Pacer so periodic pacing never clashes with Bentov exhale-pause
    pauseUnifiedPacerIfRunning();
    baselineSamplesRef.current = [];
    pauseSamplesRef.current = [];
    peakFreqSamplesRef.current = [];
    noisySampleCountRef.current = 0;
    stageElapsedSecRef.current = 0;
    setBaselineAmp(null);
    setPauseAmp(null);
    setSustainPurityPeak(0);
    setCompletedSummary(null);
    setLoggedToMemory(false);
    setSaveNotice(null);
    setStageStartedAt(performance.now());
    setStage('BASELINE');
    playProtocolChime('crystal', { freqHz: 528 });
    speakProtocolCue(
      'Close your eyes and sit tall. Stage one: natural baseline breathing for fifteen seconds.'
    );
  };

  const stopProtocol = () => {
    BioSimEngine.setBreathPauseMode('NONE');
    setStage('IDLE');
    stageElapsedSecRef.current = 0;
    sensoryCueEngine.cancelSpeech();
    playProtocolChime('release', { freqHz: 396 });
  };

  const handleToggleBinaural = useCallback(() => {
    updateAudioPrefs({ binauralLock: !audioPrefsRef.current.binauralLock });
  }, [updateAudioPrefs]);

  const handleLogToMemory = () => {
    if (!completedSummary || loggedToMemory) return;

    if (isSimulating) {
      flashSaveNotice('Demo mode active -- simulated results are not saved to Coherence Memory');
      return;
    }
    if (!isConnected) {
      flashSaveNotice('Connect your Polar H10 chest strap to save to Coherence Memory');
      return;
    }
    if (sqiGate.gated || !completedSummary.sqiClean) {
      flashSaveNotice('Signal noise detected during protocol -- repeat with a clean signal to save');
      return;
    }

    const pacedCadence =
      linkedPacerRunning &&
      typeof breathCadenceBpm === 'number' &&
      Number.isFinite(breathCadenceBpm) &&
      breathCadenceBpm >= 3.5 &&
      breathCadenceBpm <= 8.5
        ? +breathCadenceBpm.toFixed(1)
        : null;

    appendCoherenceSession({
      bpm: bpm > 0 && Number.isFinite(bpm) ? Math.round(bpm) : 0,
      rmssd: typeof rmssd === 'number' && Number.isFinite(rmssd) && rmssd > 0 ? Math.round(rmssd) : 0,
      coherenceScore: Number.isFinite(coherenceScore) ? Math.round(coherenceScore) : 0,
      syntropyIndex: Number.isFinite(syntropyIndex) ? Math.round(syntropyIndex) : 0,
      breathCadenceBpm: pacedCadence,
      tag: 'Meditation',
      captureMode: 'settled',
      note: `Bentov 7Hz Lab · Peak ${completedSummary.meanPeakFreqHz} Hz · Gain ${
        completedSummary.gainRatio !== null ? `${completedSummary.gainRatio}x` : 'n/a'
      } · Sustain Purity ${completedSummary.sustainPurityPeak}%`
    });
    setLoggedToMemory(true);
    flashSaveNotice(isIntuitive ? 'Saved to Calm Journal' : 'Saved to Coherence Memory');
    playProtocolChime('crystal', { freqHz: 528, gainScale: 0.7 });
  };

  const gainRatio = useMemo(() => {
    const settled = computeProtocolGainRatio(baselineAmp, pauseAmp);
    if (settled !== null) return settled;
    if (stage === 'EXHALE_PAUSE' && baselineAmp !== null && hasActiveSignal && !sqiGate.gated) {
      const livePauseAmp = analysis.fastBandAmplitudeMg || analysis.bandAmplitudeMg;
      return computeProtocolGainRatio(baselineAmp, livePauseAmp);
    }
    return null;
  }, [
    baselineAmp,
    pauseAmp,
    stage,
    hasActiveSignal,
    sqiGate.gated,
    analysis.fastBandAmplitudeMg,
    analysis.bandAmplitudeMg
  ]);

  // Live 3D refs for LV 60 deg Oblique Vortex & Thoracic-Iliac Aortic Half-Wavelength Resonator
  const live3DRef = useRef({
    hasSignal: hasActiveSignal,
    bpm: bpm > 0 ? bpm : 60,
    peakFreq: analysis.peakFreqHz,
    purity: analysis.spectralPurity,
    amp: analysis.bandAmplitudeMg,
    fastAmp: analysis.fastBandAmplitudeMg,
    stage,
    slowMoScale
  });
  live3DRef.current = {
    hasSignal: hasActiveSignal,
    bpm: bpm > 0 ? bpm : 60,
    peakFreq: hasActiveSignal ? analysis.peakFreqHz : 7.0,
    purity: hasActiveSignal ? analysis.spectralPurity : 0,
    amp: hasActiveSignal ? analysis.bandAmplitudeMg : 0,
    fastAmp: hasActiveSignal ? analysis.fastBandAmplitudeMg : 0,
    stage,
    slowMoScale
  };

  const handleInit3D = useCallback(({ scene }: ThreeSceneHandles) => {
    const root = new THREE.Group();
    scene.add(root);

    // 1. Connected Aortic Outflow -> Ascending Arch -> Descending Thoracic Aorta (Valve to Iliac Bifurcation)
    const tubularSegs = 72;
    const radialSegs = 16;
    const baseRadius = 0.105;

    const aortaCtrl: THREE.Vector3[] = [
      new THREE.Vector3(0.08, 0.78, 0.08),
      new THREE.Vector3(-0.04, 1.15, 0.04),
      new THREE.Vector3(-0.34, 1.38, -0.02),
      new THREE.Vector3(-0.68, 1.24, -0.08),
      new THREE.Vector3(-0.82, 0.82, -0.12),
      new THREE.Vector3(-0.86, 0.12, -0.14),
      new THREE.Vector3(-0.84, -0.62, -0.14),
      new THREE.Vector3(-0.80, -1.28, -0.12)
    ];
    const aortaCurve = new THREE.CatmullRomCurve3(aortaCtrl);
    const aortaGeo = new THREE.TubeGeometry(aortaCurve, tubularSegs, baseRadius, radialSegs, false);

    const posAttr = aortaGeo.attributes.position as THREE.BufferAttribute;
    const vCount = posAttr.count;
    const restPos = new Float32Array(posAttr.array.length);
    restPos.set(posAttr.array as Float32Array);
    const radialDir = new Float32Array(vCount * 3);
    const uWeight = new Float32Array(vCount);
    const spinePt = new THREE.Vector3();
    const tmpDir = new THREE.Vector3();
    const ringVerts = radialSegs + 1;

    for (let i = 0; i <= tubularSegs; i++) {
      const u = i / tubularSegs;
      aortaCurve.getPointAt(u, spinePt);
      const env = Math.sin(Math.PI * u);
      for (let j = 0; j < ringVerts; j++) {
        const idx = i * ringVerts + j;
        if (idx >= vCount) continue;
        const rx = restPos[idx * 3] - spinePt.x;
        const ry = restPos[idx * 3 + 1] - spinePt.y;
        const rz = restPos[idx * 3 + 2] - spinePt.z;
        tmpDir.set(rx, ry, rz);
        if (tmpDir.lengthSq() > 1e-8) tmpDir.normalize();
        radialDir[idx * 3] = tmpDir.x;
        radialDir[idx * 3 + 1] = tmpDir.y;
        radialDir[idx * 3 + 2] = tmpDir.z;
        uWeight[idx] = env;
      }
    }

    const aortaMat = new THREE.MeshPhysicalMaterial({
      color: 0xe11d48,
      emissive: 0x4c0519,
      emissiveIntensity: 0.25,
      roughness: 0.26,
      metalness: 0.14,
      clearcoat: 0.85,
      clearcoatRoughness: 0.18,
      transparent: true,
      opacity: 0.86
    });
    const aortaMesh = new THREE.Mesh(aortaGeo, aortaMat);
    root.add(aortaMesh);

    // 2. Bilateral Common Iliac Bifurcation Y-Fork (reflection boundary at lower node)
    const forkOrigin = aortaCurve.getPointAt(1.0);
    const leftIliacCurve = new THREE.CatmullRomCurve3([
      forkOrigin.clone(),
      new THREE.Vector3(forkOrigin.x - 0.14, forkOrigin.y - 0.24, forkOrigin.z + 0.02),
      new THREE.Vector3(forkOrigin.x - 0.34, forkOrigin.y - 0.56, forkOrigin.z + 0.05)
    ]);
    const rightIliacCurve = new THREE.CatmullRomCurve3([
      forkOrigin.clone(),
      new THREE.Vector3(forkOrigin.x + 0.14, forkOrigin.y - 0.24, forkOrigin.z + 0.02),
      new THREE.Vector3(forkOrigin.x + 0.34, forkOrigin.y - 0.56, forkOrigin.z + 0.05)
    ]);
    const iliacMat = new THREE.MeshPhysicalMaterial({
      color: 0xbe123c,
      roughness: 0.38,
      metalness: 0.12,
      clearcoat: 0.65,
      transparent: true,
      opacity: 0.82
    });
    const leftIliacMesh = new THREE.Mesh(
      new THREE.TubeGeometry(leftIliacCurve, 20, 0.072, 12, false),
      iliacMat
    );
    const rightIliacMesh = new THREE.Mesh(
      new THREE.TubeGeometry(rightIliacCurve, 20, 0.072, 12, false),
      iliacMat
    );
    root.add(leftIliacMesh, rightIliacMesh);

    // 3. Standing-Wave Node & Antinode Rings oriented tangentially along the aorta
    const nodeFractions = [0.02, 0.5, 0.99];
    const nodeMeshes: THREE.Mesh[] = [];
    const tangent = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 0, 1);
    const ringQuat = new THREE.Quaternion();

    nodeFractions.forEach((u, idx) => {
      const isAntinode = idx === 1;
      const ringGeo = new THREE.TorusGeometry(isAntinode ? 0.22 : 0.155, 0.017, 12, 32);
      const ringMat = new THREE.MeshStandardMaterial({
        color: isAntinode ? 0xf59e0b : 0x06b6d4,
        emissive: isAntinode ? 0xf59e0b : 0x06b6d4,
        emissiveIntensity: isAntinode ? 0.6 : 0.45,
        roughness: 0.25,
        metalness: 0.72
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      aortaCurve.getPointAt(u, ring.position);
      aortaCurve.getTangentAt(u, tangent).normalize();
      ringQuat.setFromUnitVectors(upAxis, tangent);
      ring.quaternion.copy(ringQuat);
      root.add(ring);
      nodeMeshes.push(ring);
    });

    // 4. 60 deg Oblique LV Apical Loop Shell & Outflow Collar (Kilner / Buckberg Geometry)
    const lvGroup = new THREE.Group();
    lvGroup.position.set(0.36, 0.05, 0.1);
    lvGroup.rotation.z = -Math.PI / 6;
    root.add(lvGroup);

    const lvOuterGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.02, -0.92),
        new THREE.Vector2(0.38, -0.52),
        new THREE.Vector2(0.56, 0.05),
        new THREE.Vector2(0.49, 0.56),
        new THREE.Vector2(0.24, 0.84)
      ],
      32
    );
    const lvOuterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.22,
      metalness: 0.1,
      clearcoat: 0.7,
      transparent: true,
      opacity: 0.22,
      depthWrite: false
    });
    const lvShell = new THREE.Mesh(lvOuterGeo, lvOuterMat);
    lvShell.renderOrder = 2;
    lvGroup.add(lvShell);

    const vortexPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 90; i++) {
      const t = i / 90;
      const turns = 2.6;
      const angle = t * Math.PI * 2 * turns;
      const r = Math.sin(t * Math.PI) * 0.4 + 0.05;
      const y = 0.72 - t * 1.5;
      vortexPts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
    }
    const vortexCurve = new THREE.CatmullRomCurve3(vortexPts);
    const vortexGeo = new THREE.TubeGeometry(vortexCurve, 96, 0.02, 10, false);
    const vortexMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.65,
      roughness: 0.24,
      metalness: 0.75
    });
    const vortexMesh = new THREE.Mesh(vortexGeo, vortexMat);
    lvGroup.add(vortexMesh);

    // 5. Dual-Path Instanced Flow Tracers
    const lvParticleCount = 44;
    const aortaParticleCount = 36;
    const pGeo = new THREE.SphereGeometry(0.025, 8, 8);
    const lvPMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.75,
      roughness: 0.3,
      metalness: 0.4
    });
    const aortaPMat = new THREE.MeshStandardMaterial({
      color: 0xfecdd3,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.7,
      roughness: 0.28,
      metalness: 0.35
    });

    const lvParticles = new THREE.InstancedMesh(pGeo, lvPMat, lvParticleCount);
    lvParticles.frustumCulled = false;
    lvGroup.add(lvParticles);

    const aortaParticles = new THREE.InstancedMesh(pGeo, aortaPMat, aortaParticleCount);
    aortaParticles.frustumCulled = false;
    root.add(aortaParticles);

    const dummy = new THREE.Object3D();
    const pt = new THREE.Vector3();
    let smoothAmp = 0.1;
    let smoothPurity = 0.2;
    let wavePhase = 0;

    return {
      onFrame: (dt, elapsed) => {
        const {
          hasSignal,
          bpm: liveBpm,
          peakFreq,
          purity,
          amp,
          fastAmp,
          stage: curStage,
          slowMoScale: timeScale
        } = live3DRef.current;

        const beatHz = hasSignal ? Math.max(0.7, Math.min(2.6, liveBpm / 60)) : 0.8;
        const pulse = hasSignal ? Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * beatHz)), 3) : 0;

        const activeAmpMg = curStage === 'EXHALE_PAUSE' ? Math.max(amp, fastAmp) : amp;
        const targetAmpNorm = hasSignal ? Math.min(1.8, Math.max(0.18, activeAmpMg / 8.5)) : 0.08;
        const targetPurityNorm = hasSignal ? Math.min(1.0, Math.max(0.15, purity / 100)) : 0.12;
        smoothAmp = THREE.MathUtils.damp(smoothAmp, targetAmpNorm, 4.5, dt);
        smoothPurity = THREE.MathUtils.damp(smoothPurity, targetPurityNorm, 4.0, dt);

        wavePhase += dt * Math.PI * 2 * Math.max(4.5, Math.min(9.5, peakFreq)) * timeScale;
        const waveOsc = Math.sin(wavePhase);

        const radialDispMax = (0.012 + smoothAmp * 0.036) * (0.55 + smoothPurity * 0.65);
        const arr = posAttr.array as Float32Array;
        for (let idx = 0; idx < vCount; idx++) {
          const disp = uWeight[idx] * waveOsc * radialDispMax + pulse * 0.008;
          const b = idx * 3;
          arr[b] = restPos[b] + radialDir[b] * disp;
          arr[b + 1] = restPos[b + 1] + radialDir[b + 1] * disp;
          arr[b + 2] = restPos[b + 2] + radialDir[b + 2] * disp;
        }
        posAttr.needsUpdate = true;

        aortaMat.emissiveIntensity = 0.16 + smoothAmp * 0.32 * (0.4 + smoothPurity * 0.6);
        const antinodeRing = nodeMeshes[1];
        antinodeRing.scale.setScalar(1 + waveOsc * (0.1 + smoothAmp * 0.16) * (0.5 + smoothPurity * 0.6));
        (antinodeRing.material as THREE.MeshStandardMaterial).emissiveIntensity =
          0.4 + smoothAmp * 0.45;

        vortexMesh.rotation.y = elapsed * (0.8 + smoothPurity * 1.5);
        lvShell.scale.set(1 + pulse * 0.065, 1 - pulse * 0.03, 1 + pulse * 0.065);

        for (let i = 0; i < lvParticleCount; i++) {
          const u = (i / lvParticleCount + elapsed * (0.22 + beatHz * 0.13)) % 1;
          vortexCurve.getPointAt(u, pt);
          dummy.position.copy(pt);
          dummy.scale.setScalar(0.68 + Math.sin(u * Math.PI) * 0.55);
          dummy.updateMatrix();
          lvParticles.setMatrixAt(i, dummy.matrix);
        }
        lvParticles.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < aortaParticleCount; i++) {
          const baseU = (i / aortaParticleCount + elapsed * (0.18 + beatHz * 0.11)) % 1;
          const standingOffset = Math.sin(Math.PI * baseU) * waveOsc * 0.022 * smoothAmp;
          const u = Math.max(0.01, Math.min(0.99, baseU + standingOffset));
          aortaCurve.getPointAt(u, pt);
          dummy.position.copy(pt);
          dummy.scale.setScalar(0.72 + Math.sin(Math.PI * u) * 0.45 * smoothAmp);
          dummy.updateMatrix();
          aortaParticles.setMatrixAt(i, dummy.matrix);
        }
        aortaParticles.instanceMatrix.needsUpdate = true;
      }
    };
  }, []);

  // Provenance: NEVER label simulated or disconnected data as Polar H10 MEASURED
  const effectiveAccActive = isAccActive ?? (isConnected && !isSimulating && hasActiveSignal);
  const sensorProvenance: MetricProvenance =
    isConnected && !isSimulating && effectiveAccActive ? 'MEASURED' : 'MODEL';

  const stageSubtitle = isIntuitive
    ? stage === 'IDLE'
      ? 'Guided 3-Step Stillness Practice'
      : stage === 'BASELINE'
        ? 'Step 1/3 · Normal Breathing'
        : stage === 'EXHALE_PAUSE'
          ? `Step 2/3 · Gentle Pause (Space to breathe · ${pauseDurationCap}s max)`
          : stage === 'MEDITATIVE_SUSTAIN'
            ? 'Step 3/3 · Quiet Shallow Breathing'
            : 'Practice Complete'
    : stage === 'IDLE'
      ? 'Ready for 3-Stage Eyes-Closed Protocol'
      : stage === 'BASELINE'
        ? 'Stage 1/3 · Normal Baseline'
        : stage === 'EXHALE_PAUSE'
          ? `Stage 2/3 · Exhale-Pause (Spacebar to release · ${pauseDurationCap}s max)`
          : stage === 'MEDITATIVE_SUSTAIN'
            ? 'Stage 3/3 · Shallow Meditative Sustain'
            : 'Protocol Complete';

  const isLocked = telemetryStatus.locked && hasActiveSignal && isWarmedUp && !sqiGate.gated;

  // Single unmistakable live state cue
  const liveState: { label: string; dotCls: string; pillCls: string } = !hasActiveSignal
    ? {
        label: copy.stateWaiting,
        dotCls: 'bg-slate-400',
        pillCls: isDarkMode
          ? 'border-slate-800 bg-slate-900/70 text-slate-400'
          : 'border-slate-200 bg-white text-slate-600'
      }
    : sqiGate.gated
      ? {
          label: copy.stateNoisy,
          dotCls: 'bg-rose-400',
          pillCls: isDarkMode
            ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
            : 'border-rose-400 bg-rose-50 text-rose-800'
        }
      : !isWarmedUp
        ? {
            label: copy.stateWarmup,
            dotCls: 'bg-sky-400',
            pillCls: isDarkMode
              ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
              : 'border-sky-400 bg-sky-50 text-sky-800'
          }
        : isLocked
          ? {
              label: copy.stateLocked,
              dotCls: 'bg-emerald-400',
              pillCls: isDarkMode
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-emerald-400 bg-emerald-50 text-emerald-800'
            }
          : analysis.inStandingWaveZone || analysis.spectralPurity >= 32
            ? {
                label: copy.stateBuilding,
                dotCls: 'bg-amber-400',
                pillCls: isDarkMode
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-amber-400 bg-amber-50 text-amber-800'
              }
            : {
                label: copy.stateMonitoring,
                dotCls: 'bg-cyan-400',
                pillCls: isDarkMode
                  ? 'border-slate-700 bg-slate-900/80 text-slate-300'
                  : 'border-slate-300 bg-white text-slate-700'
              };

  const pulseIntensity =
    !hasActiveSignal || sqiGate.gated
      ? 0.08
      : stage === 'EXHALE_PAUSE'
        ? 0.85
        : stage === 'MEDITATIVE_SUSTAIN'
          ? Math.max(0.35, analysis.spectralPurity / 100)
          : isLocked
            ? 0.65
            : analysis.inStandingWaveZone
              ? 0.45
              : 0.15;

  const activeAudioCount =
    (audioPrefs.binauralLock ? 1 : 0) +
    (audioPrefs.spokenGuide ? 1 : 0) +
    (audioPrefs.protocolChimes ? 1 : 0);

  const audioButtonLabel = masterMuted
    ? 'Audio: Muted'
    : activeAudioCount === 0
      ? 'Audio: Silent'
      : activeAudioCount === 1
        ? audioPrefs.binauralLock
          ? `Audio: ${liveBeatHz.toFixed(1)} Hz`
          : audioPrefs.spokenGuide
            ? 'Audio: Voice'
            : 'Audio: Chimes'
        : `Audio: ${activeAudioCount} on`;

  const showCoupledChain = showDeepPhysics;
  const formatCranialMm = (mm: number) =>
    mm > 0 && Number.isFinite(mm) ? `~${Number(mm.toPrecision(2))} mm` : '--';

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  const coachingText = sqiGate.gated
    ? copy.coachingNoisy
    : isLocked
      ? copy.coachingLocked(analysis.peakFreqHz, analysis.spectralPurity, analysis.qFactor)
      : copy.coachingOpen(hasActiveSignal && !isWarmedUp, warmupLeftSec);

  const canSaveSummaryNow = Boolean(
    completedSummary &&
      !loggedToMemory &&
      isConnected &&
      !isSimulating &&
      !sqiGate.gated &&
      completedSummary.sqiClean
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={copy.title}
      subtitle={
        isIntuitive
          ? `7-Pulse Chest Echo · ${stageSubtitle}`
          : `${BENTOV_TARGET_MIN_HZ}-${BENTOV_TARGET_MAX_HZ} Hz Thoracic ACC Narrowband FFT · ${stageSubtitle}`
      }
      icon={<Waves className="w-4 h-4 text-amber-400" />}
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
          value={
            !hasActiveSignal
              ? '--'
              : !isWarmedUp
                ? `${telemetryStatus.warmupPct}`
                : analysis.peakFreqHz.toFixed(2)
          }
          unit={!hasActiveSignal ? 'Hz' : !isWarmedUp ? '% cal' : 'Hz'}
          accentColor={
            !hasActiveSignal || !isWarmedUp
              ? '#94a3b8'
              : isLocked
                ? '#10b981'
                : analysis.inStandingWaveZone
                  ? '#fbbf24'
                  : '#38bdf8'
          }
        />
      }
      audioOverride={{
        active: audioPrefs.binauralLock && !masterMuted,
        onToggle: handleToggleBinaural,
        onStop: () => updateAudioPrefs({ binauralLock: false }),
        onPreempt: () => updateAudioPrefs({ binauralLock: false }),
        buttonLabel: masterMuted
          ? 'Muted'
          : audioPrefs.binauralLock
            ? `${liveBeatHz.toFixed(1)} Hz`
            : 'Audio',
        profileLabel: isIntuitive
          ? `Bentov Pulse Echo Binaural (${carrierBaseHz} Hz)`
          : `Bentov Aortic Standing-Wave Binaural (${carrierBaseHz} Hz)`,
        tuningSummary: `${liveBeatHz.toFixed(2)} Hz beat · ${
          isWarmedUp ? `${analysis.spectralPurity}% purity` : 'calibrating'
        }`
      }}
      haloAccentHex={isLocked ? '#10b981' : analysis.inStandingWaveZone ? '#fbbf24' : '#06b6d4'}
      haloIntensity={pulseIntensity}
      coachingPrefix={
        sqiGate.gated
          ? copy.stateNoisy
          : isLocked
            ? copy.prefixLocked
            : copy.prefixOpen
      }
      coachingAccentColor={
        sqiGate.gated
          ? '#f43f5e'
          : isLocked
            ? '#10b981'
            : analysis.inStandingWaveZone
              ? '#fbbf24'
              : '#38bdf8'
      }
      coachingCue={coachingText}
    >
      <div ref={containerRef} className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate Notice (pauses streaks, PRs & protocol baseline sampling) */}
        {sqiGate.gated && hasActiveSignal && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="font-medium leading-snug break-words min-w-0">
              {sqiGate.reason === 'EXCESSIVE_MOTION'
                ? isIntuitive
                  ? 'Chest movement detected -- sit softly still so your pulse echo can be read cleanly. Streaks & records are paused.'
                  : 'Thoracic motion artifact (>0.45 G dynamic RMS) -- standing-wave lock streaks, protocol sampling & PR persistence paused.'
                : isIntuitive
                  ? 'Signal noise detected -- adjust your chest strap and stay still briefly. Streaks & bests are paused until beats settle.'
                  : 'Signal quality gate active (>20% beat artifacts or epoch rejection) -- standing-wave streaks & record persistence paused until clean signal returns.'}
            </span>
            <span className="font-mono text-[10px] shrink-0">
              {sqiGate.reason === 'EXCESSIVE_MOTION'
                ? 'Motion gated'
                : sqiGate.artifactPct > 0
                  ? `${sqiGate.artifactPct}% artifacts`
                  : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Primary Action Bar (Layer 2 Canonical Action Strip) */}
        <ModuleActionStrip
          left={
            <div className="flex flex-wrap items-center gap-2">
              <ActionSegmentedControl<ViewTab>
                ariaLabel="Bentov standing wave view mode"
                value={viewTab}
                onChange={setViewTab}
                accent="amber"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'STANDING_WAVE', label: copy.spectrumTab },
                  { value: 'LV_VORTEX_3D', label: copy.vortexTab }
                ]}
              />

              <ActionToggleButton
                active={showAudioDrawer || activeAudioCount > 0}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={
                  masterMuted || activeAudioCount === 0 ? (
                    <VolumeX size={12} />
                  ) : (
                    <Volume2 size={12} />
                  )
                }
                label={audioButtonLabel}
                accent={masterMuted ? 'rose' : 'emerald'}
                isDarkMode={isDarkMode}
                title="Choose optional audio layers -- all audio stays silent until explicitly enabled"
              />

              <ActionToggleButton
                active={showTuneDrawer}
                onClick={() => setShowTuneDrawer(v => !v)}
                icon={<SlidersHorizontal size={12} />}
                label={`${isIntuitive ? 'Pause' : 'Protocol'} · ${pauseDurationCap}s`}
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  isIntuitive
                    ? 'Change max exhale-pause length and headphone carrier tone'
                    : 'Adjust safe exhale-pause cap and binaural carrier tone'
                }
              />
            </div>
          }
          right={
            <div className="flex flex-wrap items-center gap-2">
              {linkedPacerRunning && !protocolRunning && (
                <button
                  type="button"
                  onClick={pauseUnifiedPacerIfRunning}
                  className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-violet-500/40 bg-violet-500/15 text-violet-300 hover:bg-violet-500/25'
                      : 'border-violet-400 bg-violet-50 text-violet-800 hover:bg-violet-100'
                  }`}
                  title="The unified Breath Pacer is running. Click to pause it before practicing exhale-pause stillness."
                >
                  <Wind size={12} />
                  <span>
                    Pacer On{bridgeSnap?.rateBpm ? ` (${bridgeSnap.rateBpm.toFixed(1)}/m)` : ''} · Pause
                  </span>
                </button>
              )}

              {!protocolRunning ? (
                <button
                  type="button"
                  onClick={startProtocol}
                  className="h-8 sm:h-7 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Play size={12} fill="currentColor" />
                  <span>{isIntuitive ? 'Start Guided Practice' : 'Start Eyes-Closed Protocol'}</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {stage === 'EXHALE_PAUSE' && (
                    <button
                      type="button"
                      onClick={() => finishPauseAndEnterSustain(true)}
                      className={`h-8 sm:h-7 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isDarkMode
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
                          : 'bg-emerald-100 border-emerald-400 text-emerald-900 hover:bg-emerald-200/80'
                      }`}
                    >
                      <span>{isIntuitive ? 'Breathe Now' : 'Release Breath Now'}</span>
                      <kbd
                        className={`px-1.5 py-0.5 text-[10px] font-mono rounded border ${
                          isDarkMode
                            ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
                            : 'bg-white border-emerald-400 text-emerald-800'
                        }`}
                      >
                        Space
                      </kbd>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={stopProtocol}
                    className={`h-8 sm:h-7 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isDarkMode
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-300 hover:bg-rose-500/30'
                        : 'bg-rose-100 border-rose-400 text-rose-800 hover:bg-rose-200/80'
                    }`}
                  >
                    <Square size={11} fill="currentColor" />
                    <span>Stop</span>
                  </button>
                </div>
              )}
            </div>
          }
        />

        {/* Unified Opt-In Audio Drawer (All Audio Starts Off on Mount; Synced to AudioArbiter & Master Mute) */}
        {showAudioDrawer && (
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${
              isDarkMode ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold ${heading}`}>
                  {isIntuitive ? 'Optional Sound & Eyes-Closed Cues' : 'Opt-In Biofeedback Audio & Halo'}
                </span>
                <span className={`text-[10px] leading-snug ${subtle}`}>
                  {masterMuted
                    ? 'Global app master mute is active -- unmute app audio to hear binaural, voice, or chimes.'
                    : 'All audio layers start silent on load. Enable only the cues you want for eyes-closed practice.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeAudioCount > 0 && (
                  <button
                    type="button"
                    onClick={silenceAllAudio}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                      isDarkMode
                        ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                        : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <VolumeX size={11} />
                    <span>Silence All</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAudioDrawer(false)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  Done
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                {
                  key: 'binauralLock' as const,
                  title: isIntuitive ? 'Pulse Echo Binaural' : 'Aortic Binaural Lock',
                  sound: `${carrierBaseHz} Hz + ${liveBeatHz.toFixed(2)} Hz`,
                  when: isIntuitive
                    ? 'Gentle stereo headphone tone tuned live to your chest echo.'
                    : 'Stereo beat tracks parabolic aortic peak (5.5-8.5 Hz, headphones recommended).',
                  preview: handleToggleBinaural,
                  previewLabel: audioPrefs.binauralLock ? 'Stop' : 'Start'
                },
                {
                  key: 'spokenGuide' as const,
                  title: isIntuitive ? 'Spoken Prompts' : 'Spoken Stage Guide',
                  sound: 'Calm voice transitions',
                  when: 'Announces Settle, Exhale-Pause, Shallow Sustain, and Complete.',
                  preview: () => {
                    if (audioArbiter.isMuted()) {
                      flashCueNotice('Master audio muted', 'Unmute global app audio to preview voice', 'amber');
                      return;
                    }
                    sensoryCueEngine.speak('Gently exhale and pause comfortably.', {
                      interrupt: true,
                      force: true
                    });
                    flashCueNotice('Spoken preview', 'Voice guidance for eyes-closed protocol transitions', 'emerald');
                  },
                  previewLabel: 'Hear'
                },
                {
                  key: 'protocolChimes' as const,
                  title: isIntuitive ? 'Pause Chimes & Ticks' : 'Protocol Chimes & 3-2-1 Ticks',
                  sound: 'Bowl · countdown · chord',
                  when: 'Soft bowl on pause start, final 3s ticks, and completion chime.',
                  preview: () => {
                    if (audioArbiter.isMuted()) {
                      flashCueNotice('Master audio muted', 'Unmute global app audio to preview chimes', 'amber');
                      return;
                    }
                    sensoryCueEngine.playChime('bowl', { freqHz: 256, gainScale: 0.65, force: true });
                    flashCueNotice('Bowl chime preview', 'Marks entry into the gentle exhale-pause stage', 'emerald');
                  },
                  previewLabel: 'Hear'
                }
              ].map(item => (
                <div
                  key={item.key}
                  className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                    audioPrefs[item.key] && !masterMuted
                      ? isDarkMode
                        ? 'border-emerald-500/40 bg-emerald-950/20'
                        : 'border-emerald-500/50 bg-emerald-50/50'
                      : isDarkMode
                        ? 'border-slate-800 bg-slate-950/50'
                        : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <label className="flex items-start gap-2 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={audioPrefs[item.key] && !(item.key === 'binauralLock' && masterMuted)}
                      onChange={e => updateAudioPrefs({ [item.key]: e.target.checked })}
                      className="mt-0.5 accent-emerald-500 shrink-0"
                    />
                    <span className="flex flex-col min-w-0">
                      <span className={`font-semibold leading-snug break-words ${heading}`}>
                        {item.title}
                      </span>
                      <span className={`text-[10px] font-mono ${subtle}`}>{item.sound}</span>
                      <span className={`text-[10px] leading-snug mt-0.5 ${subtle}`}>{item.when}</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={item.preview}
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                      isDarkMode
                        ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <Headphones size={10} />
                    <span>{item.previewLabel}</span>
                  </button>
                </div>
              ))}
            </div>

            {/* Eyes-Closed Peripheral Halo & Master Volume Sync */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${
                isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  cueCfg.visualPulseEnabled
                    ? isDarkMode
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      : 'bg-amber-50 text-amber-800 border-amber-400'
                    : isDarkMode
                      ? 'bg-slate-900/60 text-slate-400 border-slate-800'
                      : 'bg-white text-slate-600 border-slate-300'
                }`}
              >
                {cueCfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
                <span>Visual Halo {cueCfg.visualPulseEnabled ? 'On' : 'Off'}</span>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <span className={`text-[10px] font-mono ${subtle}`}>
                  Master Vol {Math.round(cueCfg.masterVolume * 100)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={cueCfg.masterVolume}
                  onChange={e =>
                    sensoryCueEngine.updateConfig({ masterVolume: parseFloat(e.target.value) })
                  }
                  aria-label="Bentov biofeedback master volume"
                  className="w-24 accent-amber-500 cursor-pointer"
                />
              </div>
            </div>

            {cueNotice && (
              <div
                role="status"
                aria-live="polite"
                className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px] ${
                  isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
                }`}
              >
                <span className="leading-snug break-words">
                  <strong className={heading}>{cueNotice.soundLabel}</strong>
                  <span className={subtle}> · {cueNotice.reason}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCueNotice(null)}
                  className={`text-[10px] font-mono hover:underline shrink-0 ${subtle}`}
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        {/* Progressive-Disclosure Drawer: Carrier Base, Safe Pause Cap & Unified Pacer Link */}
        {showTuneDrawer && (
          <div
            className={`rounded-lg border px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
              isDarkMode
                ? 'bg-slate-900/60 border-slate-800/90 text-slate-300'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[11px] font-medium ${subtle}`}>
                {isIntuitive ? 'Headphone Tone:' : 'Binaural Carrier:'}
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {CARRIER_OPTIONS.map(opt => (
                  <button
                    key={opt.hz}
                    type="button"
                    onClick={() => setCarrierBaseHz(opt.hz)}
                    className={`px-2 py-1 rounded border text-[11px] font-mono transition-colors ${
                      carrierBaseHz === opt.hz
                        ? isDarkMode
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-amber-100 text-amber-900 border-amber-400 font-semibold'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isIntuitive ? opt.intuitiveLabel : `${opt.hz} Hz`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[11px] font-medium ${subtle}`}>
                {isIntuitive ? 'Max Breath Pause:' : 'Safe Pause Cap:'}
              </span>
              <div className="flex items-center gap-1">
                {([10, 15, 20] as const).map(sec => (
                  <button
                    key={sec}
                    type="button"
                    disabled={protocolRunning}
                    onClick={() => setPauseDurationCap(sec)}
                    className={`px-2 py-1 rounded border text-[11px] font-mono transition-colors ${
                      pauseDurationCap === sec
                        ? isDarkMode
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-amber-100 text-amber-900 border-amber-400 font-semibold'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                    } disabled:opacity-40`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {onOpenBreathPacer && (
              <button
                type="button"
                onClick={onOpenBreathPacer}
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium hover:underline ${
                  isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                }`}
              >
                <Wind size={12} />
                <span>
                  {isIntuitive ? 'Open Breathing Guide' : 'Open Unified Breath Pacer'}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Inline Cue Notice when Audio Drawer is closed */}
        {!showAudioDrawer && cueNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/35 bg-amber-950/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">
              <strong>{cueNotice.soundLabel}</strong> · {cueNotice.reason}
            </span>
            <button
              type="button"
              onClick={() => setCueNotice(null)}
              className="text-[10px] font-mono hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Isolated 3-Stage Visual Progress & Countdown Bar (paused cleanly on isHidden || !isPowered) */}
        <ProtocolStepperBar
          stage={stage}
          pauseDurationCap={pauseDurationCap}
          stageStartedAt={stageStartedAt}
          isPaused={isHidden || !isPowered}
          isSqiGated={sqiGate.gated}
          stageElapsedSecRef={stageElapsedSecRef}
          isDarkMode={isDarkMode}
          isIntuitive={isIntuitive}
          onCountdownTick={handleCountdownTick}
          onStageComplete={handleStageComplete}
        />

        {/* Post-Protocol Summary & Real-Hardware-Only Coherence Memory Logger */}
        {stage === 'COMPLETE' && completedSummary && (
          <div
            className={`rounded-lg border px-3.5 py-3 flex flex-col gap-2 ${
              isDarkMode
                ? 'bg-emerald-950/25 border-emerald-500/35 text-slate-200'
                : 'bg-emerald-50 border-emerald-300 text-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs min-w-0">
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold ${
                    isDarkMode ? 'text-emerald-400' : 'text-emerald-800'
                  }`}
                >
                  <CheckCircle2 size={14} />
                  <span>{isIntuitive ? 'Practice Summary' : 'Protocol Summary'}</span>
                </span>
                {!isIntuitive && (
                  <span className="font-mono text-xs">
                    Base <strong className={heading}>{completedSummary.baselineAmp} mG</strong> to Pause{' '}
                    <strong className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>
                      {completedSummary.pauseAmp} mG
                    </strong>
                  </span>
                )}
                <span className="font-mono text-xs">
                  {isIntuitive ? 'Stillness Boost ' : 'Gain '}
                  <strong className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>
                    {completedSummary.gainRatio !== null ? `${completedSummary.gainRatio.toFixed(2)}x` : '--'}
                  </strong>
                </span>
                <span className="font-mono text-xs">
                  {isIntuitive ? 'Best Clarity ' : 'Sustain Peak '}
                  <strong className={isDarkMode ? 'text-emerald-300' : 'text-emerald-800'}>
                    {completedSummary.sustainPurityPeak}%
                  </strong>
                </span>
                <span className={`font-mono text-xs ${subtle}`}>
                  {isIntuitive ? 'Echo ' : 'Mean '}
                  {completedSummary.meanPeakFreqHz > 0 ? `${completedSummary.meanPeakFreqHz.toFixed(2)} Hz` : '--'}
                </span>
                {completedSummary.demoUnsaved && (
                  <span
                    className={`font-mono text-[11px] ${
                      isDarkMode ? 'text-amber-300' : 'text-amber-800'
                    }`}
                  >
                    {isSimulating ? '· Demo mode (not persisted)' : '· Sensor disconnected (not persisted)'}
                  </span>
                )}
                {!completedSummary.sqiClean && (
                  <span className={`font-mono text-[11px] ${isDarkMode ? 'text-rose-300' : 'text-rose-700'}`}>
                    · Signal noise during capture
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleLogToMemory}
                disabled={loggedToMemory}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  loggedToMemory
                    ? isDarkMode
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 cursor-default'
                      : 'bg-emerald-100 border-emerald-400 text-emerald-800 cursor-default'
                    : canSaveSummaryNow
                      ? isDarkMode
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
                        : 'bg-amber-100 border-amber-400 text-amber-900 hover:bg-amber-200/70'
                      : isDarkMode
                        ? 'bg-slate-900/60 border-slate-700 text-slate-400 hover:border-slate-600'
                        : 'bg-white border-slate-300 text-slate-600 hover:border-slate-400'
                }`}
              >
                {loggedToMemory ? <BookmarkCheck size={13} /> : <BookmarkPlus size={13} />}
                <span>
                  {loggedToMemory
                    ? 'Saved to Memory'
                    : isIntuitive
                      ? 'Save to Calm Journal'
                      : 'Save to Coherence Memory'}
                </span>
              </button>
            </div>
            {saveNotice && (
              <div
                role="status"
                className={`text-[11px] font-medium ${
                  loggedToMemory
                    ? isDarkMode
                      ? 'text-emerald-300'
                      : 'text-emerald-800'
                    : isDarkMode
                      ? 'text-amber-300'
                      : 'text-amber-800'
                }`}
              >
                {saveNotice}
              </div>
            )}
          </div>
        )}

        {/* Main Viewport inside Eyes-Closed Peripheral Luminance Frame */}
        <EyesClosedPulseFrame
          intensity={pulseIntensity}
          accentHex={stage === 'EXHALE_PAUSE' ? '#f59e0b' : isLocked ? '#10b981' : '#06b6d4'}
          active={hasActiveSignal && !sqiGate.gated && (protocolRunning || isLocked || analysis.inStandingWaveZone)}
          isDarkMode={isDarkMode}
        >
          {viewTab === 'STANDING_WAVE' ? (
            <div className={`p-3.5 sm:p-4 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
              {/* Warmup progress strip during first 4.0 s narrowband fill */}
              {hasActiveSignal && !isWarmedUp && (
                <div className="mb-3 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className={`font-medium ${heading}`}>
                      {isIntuitive
                        ? `Warming up chest echo sensor -- ${warmupLeftSec.toFixed(1)}s left`
                        : `Calibrating 4.0 s narrowband ACC window -- ${warmupLeftSec.toFixed(1)}s until lock metrics settle`}
                    </span>
                    <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
                      {telemetryStatus.spanSec.toFixed(1)} / {BENTOV_WARMUP_SEC.toFixed(1)} s
                    </span>
                  </div>
                  <div
                    className={`h-1 w-full rounded-full overflow-hidden ${
                      isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
                    }`}
                  >
                    <div
                      className="h-full bg-sky-500 transition-all duration-300"
                      style={{ width: `${Math.max(5, telemetryStatus.warmupPct)}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 ${liveState.pillCls}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${liveState.dotCls}`} />
                    <span>{liveState.label}</span>
                  </span>
                  {isSimulating && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono shrink-0 ${
                        isDarkMode
                          ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                          : 'border-amber-400 bg-amber-100 text-amber-900'
                      }`}
                    >
                      Simulated 2.75x pause gain active
                    </span>
                  )}
                  <span
                    className={`text-[11px] leading-snug break-words ${
                      isIntuitive ? '' : 'font-mono text-[10px]'
                    } ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}
                  >
                    {isIntuitive
                      ? 'Aim for a tall amber peak inside the shaded sweet spot (6.8-7.5 Hz)'
                      : `Zero-Phase Butterworth + Goertzel (4.5-9.5 Hz) · ${analysis.sampleRateHz || 0} Hz fs · g=${analysis.gravityAlignedAxis}${
                          isSimulating ? ' · Simulator' : isConnected ? ' · Live Polar H10' : ' · Standby'
                        }`}
                  </span>
                </div>
                {!isIntuitive && (
                  <span
                    className={`text-[10px] font-mono leading-snug ${
                      isDarkMode ? 'text-amber-400' : 'text-amber-700 font-medium'
                    }`}
                  >
                    Target: {BENTOV_TARGET_MIN_HZ}-{BENTOV_TARGET_MAX_HZ} Hz · Band: {BENTOV_BAND_MIN_HZ}-
                    {BENTOV_BAND_MAX_HZ} Hz · Schumann: {SCHUMANN_FUNDAMENTAL_HZ} Hz
                  </span>
                )}
              </div>

              <div className="w-full h-56">
                {hasActiveSignal ? (
                  <SuperfluidSpectrumCanvas
                    spectrum={analysis.spectrum}
                    domainMin={4.5}
                    domainMax={9.5}
                    targetBand={[BENTOV_TARGET_MIN_HZ, BENTOV_TARGET_MAX_HZ]}
                    referenceLine={{
                      hz: SCHUMANN_FUNDAMENTAL_HZ,
                      label: isIntuitive ? 'Earth 7.83 Hz' : '7.83 Hz',
                      color: isDarkMode ? '#06b6d4' : '#0e7490'
                    }}
                    peakFreqHz={analysis.peakFreqHz}
                    inTargetZone={isLocked || (isWarmedUp && analysis.inStandingWaveZone)}
                    accentHex="#f59e0b"
                    valueLabel={isIntuitive ? 'Echo Strength' : 'Compensated Peak'}
                    unit={isIntuitive ? undefined : 'mG'}
                    minYCeiling={2.4}
                    isDarkMode={isDarkMode}
                    isMinimized={isHidden}
                    isPowered={isPowered}
                    heightClass="h-56"
                    ariaLabel={
                      isIntuitive
                        ? 'How strong your chest pulse echo is at each speed'
                        : 'Superfluid 4.5 to 9.5 Hz aortic standing-wave resonance spectrum'
                    }
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-center gap-1.5 px-3">
                    <Radio size={20} className="text-slate-500" />
                    <p
                      className={`text-xs leading-relaxed ${
                        isIntuitive ? '' : 'font-mono'
                      } ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}
                    >
                      {telemetryStatus.isSignalStale
                        ? isIntuitive
                          ? 'Chest motion signal paused. Check your strap or resume the simulator to continue.'
                          : 'Thoracic ACC stream stalled (>6 s without samples). Reconnect Polar H10 PMD ACC or resume simulator.'
                        : isIntuitive
                          ? 'Turn on the Simulator or connect your Polar H10 chest strap to watch your live ~7 Hz pulse echo.'
                          : `Start Simulator or connect Polar H10 (200 Hz ACC) to sample the ${BENTOV_TARGET_MIN_HZ}-${BENTOV_TARGET_MAX_HZ} Hz aortic band.`}
                    </p>
                  </div>
                )}
              </div>

              {/* 60 FPS Phase-Locked Standing-Wave Oscilloscope */}
              <StandingWaveOscilloscope
                trace={analysis.verticalTrace}
                traceTimes={analysis.verticalTraceTimes}
                hasActiveSignal={hasActiveSignal}
                isWarmedUp={isWarmedUp}
                peakFreqHz={analysis.peakFreqHz}
                restPointsPerSec={analysis.restPointsPerSec}
                inZone={isLocked || (isWarmedUp && analysis.inStandingWaveZone)}
                isIntuitive={isIntuitive}
                isHidden={isHidden}
                isPowered={isPowered}
                isDarkMode={isDarkMode}
              />
            </div>
          ) : (
            <ThreeStage
              onInit={handleInit3D}
              cameraPosition={[0.15, -0.05, 4.55]}
              cameraTarget={[-0.12, -0.18, 0]}
              specLabel={
                !hasActiveSignal
                  ? isIntuitive
                    ? '3D Heart & Artery · Waiting for Signal'
                    : 'LV 60 deg Oblique Vortex · Awaiting Thoracic ACC'
                  : isIntuitive
                    ? `3D Heart Whirl & Artery Pulse Echo · ${liveState.label} · ${
                        isWarmedUp ? `${analysis.peakFreqHz.toFixed(2)} Hz` : 'Warming up'
                      }`
                    : `LV 60 deg Oblique Vortex · Aortic 1/2-lambda Standing Wave · ${
                        isWarmedUp ? `${analysis.peakFreqHz.toFixed(2)} Hz` : 'Calibrating'
                      } (${slowMoScale}x view)`
              }
              heightClass="h-80"
              isMinimized={isHidden}
              isPowered={isPowered}
              controlsDock={
                <div className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[10px] font-mono ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  <div className="flex items-center gap-1.5">
                    <span>{isIntuitive ? 'Slow-Mo:' : 'Wave View Speed:'}</span>
                    {SLOW_MO_OPTIONS.map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSlowMoScale(s)}
                        className={`px-2 py-0.5 rounded border ${
                          slowMoScale === s
                            ? isDarkMode
                              ? 'bg-amber-500/25 text-amber-300 border-amber-500/50'
                              : 'bg-amber-50 text-amber-800 border-amber-500 font-semibold'
                            : isDarkMode
                              ? 'border-slate-700 text-slate-400 hover:text-white'
                              : 'border-slate-300 bg-slate-100 text-slate-700 hover:text-slate-950'
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>
                  <span className="hidden sm:inline text-slate-500">|</span>
                  <span className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700 font-medium'}>
                    {isIntuitive
                      ? 'Amber ring = strongest artery pulse echo · Drag to rotate'
                      : `Nodes: Valve & Iliac Fork · Antinode: ${
                          hasActiveSignal ? `${analysis.bandAmplitudeMg.toFixed(2)} mG RMS` : '--'
                        }`}
                  </span>
                </div>
              }
            />
          )}
        </EyesClosedPulseFrame>

        {/* Session Lock Streak & Real-Hardware Personal Bests Strip */}
        <div
          className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
            isDarkMode
              ? 'bg-slate-900/45 border-slate-800/80 text-slate-300'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5">
              <Award
                size={12}
                className={isLocked ? 'text-emerald-500 shrink-0' : 'text-amber-500 shrink-0'}
              />
              <span className={isLocked ? (isDarkMode ? 'text-emerald-300 font-semibold' : 'text-emerald-700 font-semibold') : ''}>
                {isIntuitive ? 'Clear Echo Streak' : '7 Hz Lock Streak'}{' '}
                {fmtDuration(telemetryStatus.currentStreakSec)}
              </span>
            </span>
            {typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm >= 3 && chestRespBpm <= 35 && (
              <span className={subtle}>
                {isIntuitive ? 'Chest Breath' : 'ACC Resp'} {chestRespBpm.toFixed(1)}/min
              </span>
            )}
          </div>
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] ${subtle}`}>
            <span>
              Best Streak {records.longestLockStreakSec > 0 ? fmtDuration(records.longestLockStreakSec) : '--'}
            </span>
            <span>
              Best Gain {records.bestGainRatio > 0 ? `${records.bestGainRatio.toFixed(2)}x` : '--'}
            </span>
            <span>
              Best Purity {records.bestSustainPurity > 0 ? `${records.bestSustainPurity}%` : '--'}
            </span>
            {isSimulating && (
              <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                PRs paused in demo
              </span>
            )}
          </div>
        </div>

        {/* Lens-Adaptive Telemetry Grid with Explicit Provenance */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricReadout
              label={copy.peakLabel}
              value={isWarmedUp ? analysis.peakFreqHz.toFixed(2) : hasActiveSignal ? '...' : '--'}
              unit="Hz"
              sublabel={
                !hasActiveSignal
                  ? 'Waiting for chest motion'
                  : !isWarmedUp
                    ? `Warming up (${telemetryStatus.warmupPct}%)`
                    : isLocked
                      ? 'In the sweet spot (6.8-7.5 Hz)'
                      : 'Settling toward ~7 Hz'
              }
              tooltip="How many times per second your chest's natural blood-pressure echo bounces -- the calm sweet spot sits near 6.8-7.5 Hz."
              provenance={sensorProvenance}
              accentColor={isLocked ? '#10b981' : analysis.inStandingWaveZone && isWarmedUp ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.purityLabel}
              value={isWarmedUp ? analysis.spectralPurity : hasActiveSignal ? '...' : '--'}
              unit={isWarmedUp ? '%' : undefined}
              sublabel={
                !hasActiveSignal
                  ? 'Waiting for chest motion'
                  : !isWarmedUp
                    ? 'Collecting 4 s window'
                    : analysis.spectralPurity >= 50
                      ? 'Clean, steady ring'
                      : analysis.spectralPurity >= 32
                        ? 'Building clarity'
                        : 'Soften chest movement'
              }
              tooltip="How cleanly your ~7 Hz pulse echo stands out above everyday breathing and torso movement."
              provenance={sensorProvenance}
              accentColor={isWarmedUp && analysis.spectralPurity >= 50 ? '#10b981' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.gainLabel}
              value={gainRatio !== null ? `${gainRatio.toFixed(2)}x` : '--'}
              sublabel={
                isSimulating
                  ? 'Simulated 2.75x pause gain active'
                  : gainRatio !== null
                    ? gainRatio >= 1.8
                      ? 'Stronger echo during pause'
                      : 'Compare pause vs. baseline'
                    : 'Run guided practice'
              }
              tooltip="How much stronger your chest pulse echo became during the gentle exhale pause compared to normal breathing."
              provenance={sensorProvenance}
              accentColor={gainRatio !== null && gainRatio >= 1.8 ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <MetricReadout
              label={copy.peakLabel}
              value={isWarmedUp ? analysis.peakFreqHz.toFixed(2) : hasActiveSignal ? '...' : '--'}
              unit="Hz"
              sublabel={
                !hasActiveSignal
                  ? 'Awaiting 200 Hz ACC'
                  : !isWarmedUp
                    ? `Warming up (${telemetryStatus.spanSec.toFixed(1)}s / 4.0s)`
                    : isLocked
                      ? `Standing-Wave Lock (${BENTOV_BAND_MIN_HZ}-${BENTOV_BAND_MAX_HZ} Hz)`
                      : 'Monitoring 5.5-8.5 Hz'
              }
              tooltip="Parabolic-interpolated peak frequency of the aortic pressure reflection inside the 4.5-9.5 Hz band (orthogonal vertical + AP spectral power)."
              provenance={sensorProvenance}
              accentColor={isLocked ? '#10b981' : analysis.inStandingWaveZone && isWarmedUp ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.purityLabel}
              value={isWarmedUp ? analysis.spectralPurity : hasActiveSignal ? '...' : '--'}
              unit={isWarmedUp ? '%' : undefined}
              sublabel={
                !hasActiveSignal
                  ? 'Awaiting ACC spectrum'
                  : !isWarmedUp
                    ? 'Settling Hann ENBW'
                    : sustainPurityPeak > 0
                      ? `Sustain Peak ${sustainPurityPeak}% · Q=${analysis.qFactor.toFixed(1)}`
                      : `Resonator Q ~ ${analysis.qFactor.toFixed(1)}`
              }
              tooltip="Share of narrowband power focused around the peak frequency; higher Q means a sharper, cleaner resonant ring."
              provenance={sensorProvenance}
              accentColor={isWarmedUp && analysis.spectralPurity >= 50 ? '#10b981' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.gainLabel}
              value={
                gainRatio !== null
                  ? `${gainRatio.toFixed(2)}x`
                  : isWarmedUp
                    ? analysis.bandAmplitudeMg.toFixed(2)
                    : hasActiveSignal
                      ? '...'
                      : '--'
              }
              unit={gainRatio !== null || !isWarmedUp ? undefined : 'mG'}
              sublabel={
                isSimulating
                  ? 'Simulated 2.75x pause gain active'
                  : baselineAmp !== null
                    ? `Base ${baselineAmp} mG · Target ~3x`
                    : '6.5-7.8 Hz RMS · Run Exhale-Pause'
              }
              tooltip="Parseval-calibrated 6.5-7.8 Hz RMS amplitude (mG) and settled exhale-pause gain ratio vs normal breathing baseline."
              provenance={sensorProvenance}
              accentColor={gainRatio !== null && gainRatio >= 1.8 ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label={copy.restLabel}
              value={isWarmedUp ? analysis.restPointsPerSec.toFixed(1) : hasActiveSignal ? '...' : '--'}
              unit={isWarmedUp ? '/s' : undefined}
              sublabel={
                isWarmedUp
                  ? `Cranial Est ${formatCranialMm(analysis.brainMicroAccelMm)} (model)`
                  : 'Zero-velocity turning points'
              }
              tooltip="True zero-velocity turning points (v(t)=0 from integrated bandpass acceleration) paired with a 0.22-coupled cranial displacement model."
              provenance="MODEL"
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* 4-Stage Coupled Oscillator Chain: 1-click expandable in Intuitive & Empirical */}
        <button
          type="button"
          onClick={() => setShowDeepPhysics(v => !v)}
          aria-expanded={showDeepPhysics}
          className={`self-start inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors ${
            isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ChevronDown
            size={13}
            className={`transition-transform ${showDeepPhysics ? 'rotate-180' : ''}`}
          />
          <span>
            {showDeepPhysics
              ? 'Hide 4-Stage Deep Biophysics Chain'
              : isIntuitive
                ? 'Show deep physics readouts (Heart -> Brain -> Earth)'
                : 'Show 4-Stage Coupled Oscillator Chain'}
          </span>
        </button>

        {showCoupledChain && (
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3 rounded-lg border text-xs ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
                <span className={subtle}>01. Heart-Aorta 1/2-lambda</span>
                <span
                  className={`text-[9px] uppercase ${
                    sensorProvenance === 'MEASURED'
                      ? isDarkMode
                        ? 'text-emerald-400'
                        : 'text-emerald-700'
                      : isDarkMode
                        ? 'text-cyan-400'
                        : 'text-cyan-700'
                  }`}
                >
                  {sensorProvenance === 'MEASURED' ? 'Measured' : 'Model'}
                </span>
              </div>
              <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
                {isWarmedUp
                  ? `${analysis.peakFreqHz.toFixed(2)} Hz · ${analysis.bandAmplitudeMg.toFixed(2)} mG`
                  : hasActiveSignal
                    ? 'Calibrating...'
                    : '--'}
              </div>
              <div className={`text-[10px] ${subtle}`}>Valve to iliac bifurcation RMS</div>
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
                <span className={subtle}>02. Cranial Micro-Motion</span>
                <span className={`text-[9px] uppercase ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                  Model
                </span>
              </div>
              <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
                {isWarmedUp ? formatCranialMm(analysis.brainMicroAccelMm) : '--'}
              </div>
              <div className={`text-[10px] ${subtle}`}>Scaled d = a / omega^2 (0.22 coupling)</div>
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
                <span className={subtle}>03. Earth-Ionosphere</span>
                <span className={`text-[9px] uppercase ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                  Exploratory
                </span>
              </div>
              <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
                {isWarmedUp ? `Delta ${analysis.schumannOffsetHz.toFixed(2)} Hz` : '--'}
              </div>
              <div className={`text-[10px] ${subtle}`}>7.83 Hz textbook · ~200 V/m gradient</div>
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
                <span className={subtle}>04. Resonator Q & Coupling</span>
                <span className={`text-[9px] uppercase ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                  Exploratory
                </span>
              </div>
              <div className={`font-mono font-semibold mt-0.5 tabular-nums ${heading}`}>
                {isWarmedUp
                  ? `Q ${analysis.qFactor.toFixed(1)} · Coh ${Math.round(coherenceScore)}%`
                  : hasActiveSignal
                    ? `Coh ${Math.round(coherenceScore)}%`
                    : '--'}
              </div>
              <div className={`text-[10px] ${subtle}`}>Bentov 10 cm (4 in) near-field knee</div>
            </div>
          </div>
        )}

        {/* Non-diagnostic Safety Guardrail */}
        <div
          className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-xs leading-relaxed ${
            isDarkMode
              ? 'bg-slate-900/60 border-slate-800 text-slate-400'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          }`}
        >
          <ShieldAlert
            size={14}
            className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-600'}`}
          />
          <span className="min-w-0 break-words">
            {isIntuitive
              ? 'Keep every breath pause soft and effortless (capped at 10-20 seconds). Press Spacebar or tap Breathe Now the moment you want air. For wellness exploration -- not a medical device.'
              : 'Safety guardrail: Exhale-pauses are strictly capped at 10-20 seconds and should remain effortless and unstrained. Press Spacebar or tap Release immediately at any sign of air hunger or lightheadedness. Experimental biofeedback model -- not a medical diagnostic tool.'}
          </span>
        </div>

        <DualLensPanel
          classicalTitle="Ballistocardiography (BCG) & Zero-Phase Narrowband Accelerometry"
          classicalBody="Every left-ventricular ejection launches a pressure pulse down the thoracic aorta that reflects off the iliac bifurcation. Gravity-aligned axis projection and a zero-phase 2nd-order Butterworth bandpass (3.0-10.5 Hz) followed by a Hann-windowed Goertzel DFT with 3-point parabolic peak interpolation isolate this mechanical resonance without passband bias."
          classicalFormula="X(f) = (2 / (W * |H(f)|^2)) |Sum w[n] * a_bp[n] * e^(-i*2*pi*f*n/fs)| · Gain = A_pause / A_baseline"
          frontierTitle="Bentov Micromotion & Helical LV Vortex Coupling"
          frontierBody="Itzhak Bentov hypothesized that when breath interference subsides during meditation or gentle exhale-pause, the aorta behaves as a half-wavelength ~7 Hz standing-wave resonator (~3x amplitude buildup) coupling subtle cranial micromotion (0.005-0.010 mm) toward the Earth-ionosphere 7.83 Hz cavity; Kilner & Buckberg highlight the heart's 60 deg oblique counterclockwise LV vortex minimizing systolic inertia."
          frontierCitation="Bentov (1977) Stalking the Wild Pendulum pp. 26-44 · Burleson & Schwartz (2005) · Kilner (Nature 2000)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
