import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Waves,
  Play,
  Square,
  ShieldAlert,
  Radio,
  Box,
  Activity,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  SlidersHorizontal,
  ChevronDown
} from 'lucide-react';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SuperfluidSpectrumCanvas } from '../shared/SuperfluidSpectrumCanvas';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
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
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { BioSimEngine } from '../../services/simulationEngine';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';

type ProtocolStage = 'IDLE' | 'BASELINE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN' | 'COMPLETE';
type ViewTab = 'STANDING_WAVE' | 'LV_VORTEX_3D';

interface ProtocolSummary {
  baselineAmp: number;
  pauseAmp: number;
  gainRatio: number | null;
  sustainPurityPeak: number;
  meanPeakFreqHz: number;
  pauseDurationSec: number;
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

/**
 * Isolated 150ms protocol timer & visual stepper.
 * Keeps high-frequency countdown ticks out of the parent module so the Recharts SVG
 * spectrum never re-renders on timer ticks.
 */
const ProtocolStepperBar: React.FC<{
  stage: ProtocolStage;
  pauseDurationCap: 10 | 15 | 20;
  stageStartedAt: number;
  isDarkMode: boolean;
  isIntuitive: boolean;
  onStageComplete: (completedStage: Exclude<ProtocolStage, 'IDLE' | 'COMPLETE'>) => void;
}> = React.memo(({ stage, pauseDurationCap, stageStartedAt, isDarkMode, isIntuitive, onStageComplete }) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const lastCountdownTickRef = useRef<number>(-1);
  const onCompleteRef = useRef(onStageComplete);
  onCompleteRef.current = onStageComplete;

  const limitSec =
    stage === 'BASELINE'
      ? 15
      : stage === 'EXHALE_PAUSE'
        ? pauseDurationCap
        : stage === 'MEDITATIVE_SUSTAIN'
          ? 45
          : 0;

  useEffect(() => {
    setElapsedSec(0);
    lastCountdownTickRef.current = -1;
    if (stage === 'IDLE' || stage === 'COMPLETE' || limitSec <= 0) return;

    const timer = window.setInterval(() => {
      const sec = Math.max(0, (performance.now() - stageStartedAt) / 1000);
      setElapsedSec(sec);

      // Gentle eyes-closed countdown ticks during the final 3 seconds of EXHALE_PAUSE
      if (stage === 'EXHALE_PAUSE') {
        const remCeil = Math.ceil(limitSec - sec);
        if (remCeil >= 1 && remCeil <= 3 && remCeil !== lastCountdownTickRef.current) {
          lastCountdownTickRef.current = remCeil;
          sensoryCueEngine.playChime('tick', { freqHz: 480 + (4 - remCeil) * 32, gainScale: 0.4 });
        }
      }

      if (sec >= limitSec) {
        window.clearInterval(timer);
        onCompleteRef.current(stage);
      }
    }, 150);

    return () => window.clearInterval(timer);
  }, [stage, limitSec, stageStartedAt]);

  if (stage === 'IDLE' || stage === 'COMPLETE') return null;

  const progressPct = Math.min(100, (elapsedSec / Math.max(1, limitSec)) * 100);
  const remainingSec = Math.max(0, limitSec - elapsedSec);
  const activeStepIdx = STAGE_STEPS.findIndex(s => s.id === stage);

  return (
    <div
      className={`rounded-lg border px-3 py-2.5 flex flex-col gap-2 ${
        isDarkMode ? 'bg-slate-900/65 border-amber-500/30' : 'bg-amber-50/70 border-amber-300'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {STAGE_STEPS.map((step, idx) => {
            const isCurrent = idx === activeStepIdx;
            const isDone = idx < activeStepIdx;
            return (
              <span
                key={step.id}
                className={`px-2 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                  isCurrent
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-semibold'
                    : isDone
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-500'
                        : 'border-slate-200 text-slate-500'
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
        <span className="font-mono text-xs font-semibold text-amber-400">
          {remainingSec.toFixed(1)}s left
        </span>
      </div>

      <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
        <div
          className={`h-full rounded-full transition-[width] duration-150 ${
            stage === 'EXHALE_PAUSE'
              ? 'bg-amber-400'
              : stage === 'MEDITATIVE_SUSTAIN'
                ? 'bg-emerald-400'
                : 'bg-cyan-400'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {stage === 'EXHALE_PAUSE' && (
        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
          <span>
            {elapsedSec < 2.2
              ? isIntuitive
                ? 'Letting your chest settle into stillness...'
                : 'Settling 2.0s narrowband window (excluding pre-pause breath)...'
              : isIntuitive
                ? 'Measuring your pulse echo while still...'
                : 'Sampling clean standing-wave amplification...'}
          </span>
          <span className="text-emerald-400">
            {isIntuitive ? 'Press Spacebar anytime to breathe' : 'Press Spacebar anytime to release'}
          </span>
        </div>
      )}
    </div>
  );
});
ProtocolStepperBar.displayName = 'ProtocolStepperBar';

/**
 * 60 FPS Zero-Crossing Phase-Locked Standing-Wave Oscilloscope.
 * Locks the incoming zero-phase filtered thoracic waveform to its most recent clean
 * rising zero-crossing over a 4-cycle window so the wave stays anchored horizontally
 * (zero sideways scrolling / zero motion sickness) while breathing fluidly up and down
 * via critically-damped springs—mirroring the true stationary physics of a standing wave.
 */
const LOCKED_CYCLES = 4;
const PHASE_GRID_POINTS = 112;

function extractPhaseLockedWindow(
  trace: number[],
  traceTimes: number[],
  peakFreqHz: number,
  outTarget: Float32Array
): boolean {
  const n = trace.length;
  if (n < 12 || traceTimes.length !== n) return false;

  const firstT = traceTimes[0];
  const lastT = traceTimes[n - 1];
  const totalSpan = lastT - firstT;
  if (totalSpan < 80) return false;

  const f0 = Math.max(4.5, Math.min(9.5, peakFreqHz || 7.0));
  const desiredSpanMs = (LOCKED_CYCLES / f0) * 1000;
  const spanMs = Math.min(desiredSpanMs, totalSpan * 0.92);
  const maxStartT = lastT - spanMs;
  const minSearchT = Math.max(firstT, maxStartT - (1500 / f0));

  // Estimate trace RMS for rising-edge trigger hysteresis
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += trace[i] * trace[i];
  const rms = Math.sqrt(sumSq / n);
  const minSlope = rms * 0.18;

  // Find the most recent clean rising zero-crossing that still leaves `spanMs` ahead
  let bestIdx = -1;
  let fallbackIdx = -1;
  let fallbackSlope = -1;

  for (let i = n - 2; i >= 0; i--) {
    const t0 = traceTimes[i];
    if (t0 > maxStartT) continue;
    if (t0 < minSearchT) break;
    const v0 = trace[i];
    const v1 = trace[i + 1];
    if (v0 <= 0 && v1 > 0) {
      const slope = v1 - v0;
      if (slope >= minSlope) {
        bestIdx = i;
        break;
      }
      if (slope > fallbackSlope) {
        fallbackSlope = slope;
        fallbackIdx = i;
      }
    }
  }

  const trigIdx = bestIdx >= 0 ? bestIdx : fallbackIdx;
  let triggerT = maxStartT;
  if (trigIdx >= 0) {
    const v0 = trace[trigIdx];
    const v1 = trace[trigIdx + 1];
    const frac = -v0 / Math.max(1e-6, v1 - v0);
    triggerT = traceTimes[trigIdx] + frac * (traceTimes[trigIdx + 1] - traceTimes[trigIdx]);
  }

  // Resample [triggerT, triggerT + spanMs] onto the fixed normalized phase grid
  let src = 0;
  for (let k = 0; k < PHASE_GRID_POINTS; k++) {
    const targetT = triggerT + (k / (PHASE_GRID_POINTS - 1)) * spanMs;
    while (src < n - 2 && traceTimes[src + 1] < targetT) src++;
    const tA = traceTimes[src];
    const tB = traceTimes[src + 1];
    const denom = Math.max(1e-6, tB - tA);
    const alpha = Math.max(0, Math.min(1, (targetT - tA) / denom));
    outTarget[k] = trace[src] + (trace[src + 1] - trace[src]) * alpha;
  }

  return true;
}

const StandingWaveOscilloscope: React.FC<{
  trace: number[];
  traceTimes: number[];
  peakFreqHz: number;
  restPointsPerSec: number;
  inZone: boolean;
  isIntuitive: boolean;
  isMinimized: boolean;
  isPowered: boolean;
  isDarkMode: boolean;
}> = React.memo(
  ({
    trace,
    traceTimes,
    peakFreqHz,
    restPointsPerSec,
    inZone,
    isIntuitive,
    isMinimized,
    isPowered,
    isDarkMode
  }) => {
    const latestScopeRef = useRef({
      inZone,
      isIntuitive,
      isDarkMode
    });
    latestScopeRef.current = { inZone, isIntuitive, isDarkMode };

    const waveRef = useRef<{
      initialized: boolean;
      current: Float32Array;
      velocity: Float32Array;
      target: Float32Array;
      smoothMaxAbs: number;
      zoneBlend: number;
      // Pre-allocated screen-space draw buffers (zero GC per frame)
      px: Float32Array;
      py: Float32Array;
      pyMirror: Float32Array;
    }>({
      initialized: false,
      current: new Float32Array(PHASE_GRID_POINTS),
      velocity: new Float32Array(PHASE_GRID_POINTS),
      target: new Float32Array(PHASE_GRID_POINTS),
      smoothMaxAbs: 2.5,
      zoneBlend: 0,
      px: new Float32Array(PHASE_GRID_POINTS),
      py: new Float32Array(PHASE_GRID_POINTS),
      pyMirror: new Float32Array(PHASE_GRID_POINTS)
    });

    // Phase-lock incoming filtered slice onto the stationary 4-cycle standing-wave target
    useEffect(() => {
      if (!trace || trace.length < 12 || !traceTimes || traceTimes.length !== trace.length) return;
      const st = waveRef.current;
      const locked = extractPhaseLockedWindow(trace, traceTimes, peakFreqHz, st.target);
      if (!locked) return;

      if (!st.initialized) {
        st.current.set(st.target);
        st.velocity.fill(0);
        let peakAbs = 2.0;
        for (let i = 0; i < PHASE_GRID_POINTS; i++) {
          const a = Math.abs(st.target[i]);
          if (a > peakAbs) peakAbs = a;
        }
        st.smoothMaxAbs = peakAbs;
        st.initialized = true;
      }
    }, [trace, traceTimes, peakFreqHz]);

    const drawOscilloscope = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
      const { inZone: zone, isIntuitive: intuitive, isDarkMode: dark } = latestScopeRef.current;
      const st = waveRef.current;
      const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

      ctx.clearRect(0, 0, width, height);

      // Background
      ctx.fillStyle = dark ? '#05080f' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      // Center zero-acceleration line
      const midY = height * 0.52;
      const padX = 12;
      const usableW = Math.max(1, width - padX * 2);

      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.2)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padX, midY);
      ctx.lineTo(width - padX, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle stationary node ticks along the zero line (4 cycles = 5 anchor nodes)
      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(100, 116, 139, 0.34)';
      for (let c = 0; c <= LOCKED_CYCLES; c++) {
        const nx = padX + (c / LOCKED_CYCLES) * usableW;
        ctx.beginPath();
        ctx.arc(nx, midY, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!st.initialized) {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '10px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(intuitive ? 'Waiting for your chest motion signal…' : 'Awaiting 3.0–10.5 Hz filtered thoracic waveform...', width / 2, midY + 4);
        return;
      }

      // Critically-damped spring integration (smooth water-in-a-bowl breathing, zero overshoot)
      const omega = 5.2;
      const omega2 = omega * omega;
      const damp = 2 * omega;
      let frameMaxAbs = 1.6;
      for (let i = 0; i < PHASE_GRID_POINTS; i++) {
        const disp = st.target[i] - st.current[i];
        const acc = omega2 * disp - damp * st.velocity[i];
        st.velocity[i] += acc * safeDt;
        st.current[i] += st.velocity[i] * safeDt;
        const absV = Math.abs(st.current[i]);
        if (absV > frameMaxAbs) frameMaxAbs = absV;
      }

      // Smoothly crossfade color/echo intensity when entering or leaving the 7 Hz zone
      const targetZone = zone ? 1 : 0;
      st.zoneBlend += (targetZone - st.zoneBlend) * (1 - Math.exp(-3.5 * safeDt));

      // Smoothly breathe vertical scale so wave swells organically without jumps
      const yRate = frameMaxAbs > st.smoothMaxAbs ? 4.5 : 1.6;
      st.smoothMaxAbs += (frameMaxAbs - st.smoothMaxAbs) * (1 - Math.exp(-yRate * safeDt));
      const scaleY = (height * 0.36) / Math.max(1.5, st.smoothMaxAbs);

      for (let i = 0; i < PHASE_GRID_POINTS; i++) {
        const u = i / (PHASE_GRID_POINTS - 1);
        st.px[i] = padX + u * usableW;
        const dy = st.current[i] * scaleY;
        st.py[i] = midY - dy;
        st.pyMirror[i] = midY + dy * 0.92;
      }

      const traceSpline = (yArr: Float32Array) => {
        ctx.moveTo(st.px[0], yArr[0]);
        for (let i = 0; i < PHASE_GRID_POINTS - 1; i++) {
          const mx = (st.px[i] + st.px[i + 1]) * 0.5;
          const my = (yArr[i] + yArr[i + 1]) * 0.5;
          ctx.quadraticCurveTo(st.px[i], yArr[i], mx, my);
        }
        ctx.lineTo(st.px[PHASE_GRID_POINTS - 1], yArr[PHASE_GRID_POINTS - 1]);
      };

      // Blend cyan (#38bdf8) -> amber-gold (#fbbf24) smoothly with resonance
      const zb = st.zoneBlend;
      const rCore = Math.round(56 + (251 - 56) * zb);
      const gCore = Math.round(189 + (191 - 189) * zb);
      const bCore = Math.round(248 + (36 - 248) * zb);

      // Subtle inverted harmonic reflection (evokes incident + reflected aortic standing wave)
      const mirrorAlpha = 0.14 + zb * 0.14;
      ctx.beginPath();
      traceSpline(st.pyMirror);
      ctx.strokeStyle = `rgba(${rCore}, ${gCore}, ${bCore}, ${mirrorAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Liquid gradient envelope under the anchored standing wave
      ctx.beginPath();
      ctx.moveTo(st.px[0], midY);
      ctx.lineTo(st.px[0], st.py[0]);
      for (let i = 0; i < PHASE_GRID_POINTS - 1; i++) {
        const mx = (st.px[i] + st.px[i + 1]) * 0.5;
        const my = (st.py[i] + st.py[i + 1]) * 0.5;
        ctx.quadraticCurveTo(st.px[i], st.py[i], mx, my);
      }
      ctx.lineTo(st.px[PHASE_GRID_POINTS - 1], st.py[PHASE_GRID_POINTS - 1]);
      ctx.lineTo(st.px[PHASE_GRID_POINTS - 1], midY);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, `rgba(${rCore}, ${gCore}, ${bCore}, ${(0.20 + zb * 0.08).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${rCore}, ${gCore}, ${bCore}, 0.02)`);
      grad.addColorStop(1, `rgba(${rCore}, ${gCore}, ${bCore}, ${(0.20 + zb * 0.08).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fill();

      // Luminous outer water glow + crisp foreground spline
      ctx.beginPath();
      traceSpline(st.py);
      ctx.strokeStyle = `rgba(${rCore}, ${gCore}, ${bCore}, ${(0.26 + zb * 0.1).toFixed(3)})`;
      ctx.lineWidth = 4.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      traceSpline(st.py);
      ctx.strokeStyle = `rgb(${rCore}, ${gCore}, ${bCore})`;
      ctx.lineWidth = 1.85;
      ctx.stroke();

      // Calm anchored rest-point beads breathing gently at local crests & troughs
      const minProm = st.smoothMaxAbs * 0.24;
      let lastDotX = -999;
      for (let i = 2; i < PHASE_GRID_POINTS - 2; i++) {
        const vPrev = st.current[i - 1];
        const vCur = st.current[i];
        const vNext = st.current[i + 1];
        const isPeak = vCur >= vPrev && vCur > vNext && vCur > minProm;
        const isTrough = vCur <= vPrev && vCur < vNext && vCur < -minProm;
        const x = st.px[i];
        if ((isPeak || isTrough) && x - lastDotX >= 22) {
          lastDotX = x;
          const y = st.py[i];
          // Soft halo around rest point
          ctx.fillStyle = `rgba(245, 158, 11, ${(0.22 + zb * 0.22).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, 5.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#fef3c7';
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(x, y, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Crisp micro-badges (left lock indicator + right vertical scale)
      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.72)' : 'rgba(71, 85, 105, 0.8)';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        intuitive ? 'Standing Wave · Locked in Place' : `Phase-Locked · ${LOCKED_CYCLES} Cycles`,
        8,
        13
      );
      ctx.textAlign = 'right';
      ctx.fillText(intuitive ? `size ±${st.smoothMaxAbs.toFixed(1)}` : `±${st.smoothMaxAbs.toFixed(1)} mG`, width - 8, 13);
    }, []);

    return (
      <div
        className={`mt-3 pt-3 border-t ${
          isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-[10px] font-mono">
          <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
            {isIntuitive
              ? 'Standing Chest Wave (Locked in Place) · Dots mark calm turn-around peaks'
              : 'Phase-Locked Thoracic Standing Wave (3.0–10.5 Hz · 4 Cycles) · Dots = Mechanical Rest Points'}
          </span>
          <span className="text-amber-400">
            {isIntuitive
              ? `${peakFreqHz.toFixed(2)} Hz · ${restPointsPerSec.toFixed(1)} pauses/s`
              : `${peakFreqHz.toFixed(2)} Hz · ${restPointsPerSec.toFixed(1)} rest pts/s`}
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
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Live picture of the tiny wave your heartbeat sends through your chest' : 'Zero-crossing phase-locked thoracic standing-wave oscilloscope with anchored mechanical rest-point markers'}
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
  rmssd = 45,
  coherenceScore,
  syntropyIndex = 50,
  breathCadenceBpm = 6.0,
  isSimulating,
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
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  const [viewTab, setViewTab] = useState<ViewTab>('STANDING_WAVE');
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
  const [completedSummary, setCompletedSummary] = useState<ProtocolSummary | null>(null);
  const [loggedToMemory, setLoggedToMemory] = useState<boolean>(false);

  // Binaural auto-lock to live parabolic-interpolated aortic standing-wave peak
  const [binauralLocked, setBinauralLocked] = useState(false);
  const [carrierBaseHz, setCarrierBaseHz] = useState<number>(136.1); // Om / Earth year carrier
  const [slowMoScale, setSlowMoScale] = useState<0.1 | 0.25 | 0.5>(0.25);

  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useVisibilityPause(containerRef, isMinimized, isPowered, '180px 0px');
  const protocolRunning = stage !== 'IDLE' && stage !== 'COMPLETE';
  const useFallbackPoll =
    !bentovMetrics && isPowered && !isMinimized && (isVisible || protocolRunning || binauralLocked);

  // Fallback main-thread poll only when shared worker bentovMetrics is not supplied
  useEffect(() => {
    if (!useFallbackPoll) return;
    const timer = window.setInterval(() => {
      setFallbackAnalysis(analyzeBentovStandingWave(accBuffer.current, 4.0));
    }, 380);
    return () => window.clearInterval(timer);
  }, [accBuffer, useFallbackPoll]);

  const analysis = bentovMetrics ?? fallbackAnalysis;

  const baselineSamplesRef = useRef<number[]>([]);
  const pauseSamplesRef = useRef<number[]>([]);
  const peakFreqSamplesRef = useRef<number[]>([]);
  const baselineAmpRef = useRef<number | null>(baselineAmp);
  baselineAmpRef.current = baselineAmp;
  const pauseAmpRef = useRef<number | null>(pauseAmp);
  pauseAmpRef.current = pauseAmp;
  const sustainPurityPeakRef = useRef<number>(sustainPurityPeak);
  sustainPurityPeakRef.current = sustainPurityPeak;
  const stageStartedAtRef = useRef<number>(stageStartedAt);
  stageStartedAtRef.current = stageStartedAt;
  const smoothedBeatHzRef = useRef<number>(7.12);
  const latestAnalysisRef = useRef<BentovAnalysisResult>(analysis);
  latestAnalysisRef.current = analysis;

  // Accumulate protocol statistics cleanly whenever a fresh worker/DSP frame arrives
  useEffect(() => {
    if (!analysis.hasData) return;
    if (stage === 'BASELINE') {
      baselineSamplesRef.current.push(analysis.bandAmplitudeMg);
      peakFreqSamplesRef.current.push(analysis.peakFreqHz);
    } else if (stage === 'EXHALE_PAUSE') {
      // Wait 2.2s for the fast 2.0s narrowband window to clear pre-pause breathing completely
      const pauseElapsedSec = (performance.now() - stageStartedAtRef.current) / 1000;
      if (pauseElapsedSec >= 2.2) {
        pauseSamplesRef.current.push(analysis.fastBandAmplitudeMg);
      }
      peakFreqSamplesRef.current.push(analysis.peakFreqHz);
    } else if (stage === 'MEDITATIVE_SUSTAIN') {
      setSustainPurityPeak(prev => Math.max(prev, analysis.spectralPurity));
      peakFreqSamplesRef.current.push(analysis.peakFreqHz);
    }
  }, [analysis, stage]);

  // Subscribe to sensoryCueEngine so external audioArbiter preemption cleanly syncs binauralLocked
  // without ever hijacking the DRONE channel back.
  useEffect(() => {
    return sensoryCueEngine.subscribe(() => {
      const stillOwner = sensoryCueEngine.isBinauralActive('bentov-aortic');
      setBinauralLocked(prev => (prev && !stillOwner ? false : prev));
    });
  }, []);

  // Smoothly retune binaural beat via EMA on parabolic peakFreqHz only while we still own the channel
  useEffect(() => {
    if (!binauralLocked) return;
    if (!sensoryCueEngine.isBinauralActive('bentov-aortic')) return;
    const rawTarget = Math.max(5.5, Math.min(8.5, analysis.hasData ? analysis.peakFreqHz : 7.12));
    // Smooth EMA prevents abrupt audible pitch jumps while tracking live aortic drift
    smoothedBeatHzRef.current = smoothedBeatHzRef.current * 0.72 + rawTarget * 0.28;
    sensoryCueEngine.startOrUpdateBinaural(
      'bentov-aortic',
      carrierBaseHz,
      +smoothedBeatHzRef.current.toFixed(2)
    );
  }, [binauralLocked, carrierBaseHz, analysis.peakFreqHz, analysis.hasData]);

  // Synchronize physiologically smooth simulator pause mode with protocol stage
  useEffect(() => {
    if (!isPowered || stage === 'IDLE' || stage === 'COMPLETE') {
      BioSimEngine.setBreathPauseMode('NONE');
    } else if (stage === 'EXHALE_PAUSE') {
      BioSimEngine.setBreathPauseMode('EXHALE_PAUSE');
    } else if (stage === 'MEDITATIVE_SUSTAIN') {
      BioSimEngine.setBreathPauseMode('MEDITATIVE_SUSTAIN');
    } else {
      BioSimEngine.setBreathPauseMode('NONE');
    }
  }, [stage, isPowered]);

  // Clean up simulator hook and binaural audio on unmount or power off
  useEffect(() => {
    if (!isPowered) {
      BioSimEngine.setBreathPauseMode('NONE');
      if (sensoryCueEngine.isBinauralActive('bentov-aortic')) {
        sensoryCueEngine.stopBinaural('bentov-aortic');
      }
      setBinauralLocked(false);
    }
    return () => {
      BioSimEngine.setBreathPauseMode('NONE');
      sensoryCueEngine.stopBinaural('bentov-aortic');
    };
  }, [isPowered]);

  const finishPauseAndEnterSustain = useCallback(
    (releasedEarly: boolean) => {
      const latest = latestAnalysisRef.current;
      const avgPause =
        pauseSamplesRef.current.length > 0
          ? pauseSamplesRef.current.reduce((a, b) => a + b, 0) / pauseSamplesRef.current.length
          : Math.max(0.5, latest.fastBandAmplitudeMg || latest.bandAmplitudeMg);
      setPauseAmp(+avgPause.toFixed(2));
      setStage('MEDITATIVE_SUSTAIN');
      setStageStartedAt(performance.now());
      sensoryCueEngine.playChime('release', { freqHz: 432 });
      sensoryCueEngine.speak(
        releasedEarly
          ? 'Released safely. Continue with calm, shallow breathing to sustain the standing wave.'
          : 'Release smoothly. Resume effortless, shallow breathing to sustain the standing wave.',
        { interrupt: true }
      );
    },
    []
  );

  const handleStageComplete = useCallback(
    (completedStage: Exclude<ProtocolStage, 'IDLE' | 'COMPLETE'>) => {
      const latest = latestAnalysisRef.current;
      if (completedStage === 'BASELINE') {
        const avgBase =
          baselineSamplesRef.current.length > 0
            ? baselineSamplesRef.current.reduce((a, b) => a + b, 0) /
              baselineSamplesRef.current.length
            : Math.max(0.5, latest.bandAmplitudeMg);
        setBaselineAmp(+avgBase.toFixed(2));
        pauseSamplesRef.current = [];
        setStage('EXHALE_PAUSE');
        setStageStartedAt(performance.now());
        sensoryCueEngine.playChime('bowl', { freqHz: 256 });
        sensoryCueEngine.speak(
          `Gently exhale and pause comfortably for up to ${pauseDurationCap} seconds. Press spacebar anytime to release early.`,
          { interrupt: true }
        );
      } else if (completedStage === 'EXHALE_PAUSE') {
        finishPauseAndEnterSustain(false);
      } else if (completedStage === 'MEDITATIVE_SUSTAIN') {
        BioSimEngine.setBreathPauseMode('NONE');
        const meanFreq =
          peakFreqSamplesRef.current.length > 0
            ? peakFreqSamplesRef.current.reduce((a, b) => a + b, 0) /
              peakFreqSamplesRef.current.length
            : latest.peakFreqHz;
        const safeBase = baselineAmpRef.current ?? Math.max(0.5, latest.bandAmplitudeMg);
        const safePause = pauseAmpRef.current ?? Math.max(0.5, latest.fastBandAmplitudeMg);
        setCompletedSummary({
          baselineAmp: safeBase,
          pauseAmp: safePause,
          gainRatio: safeBase > 0.05 ? +(safePause / safeBase).toFixed(2) : null,
          sustainPurityPeak: sustainPurityPeakRef.current,
          meanPeakFreqHz: +meanFreq.toFixed(2),
          pauseDurationSec: pauseDurationCap
        });
        setLoggedToMemory(false);
        setStage('COMPLETE');
        sensoryCueEngine.playChime('lock', { freqHz: 396 });
        sensoryCueEngine.speak('Protocol complete. Gently return attention to the room.', {
          interrupt: true
        });
      }
    },
    [pauseDurationCap, finishPauseAndEnterSustain]
  );

  // Eyes-closed Spacebar safety shortcut: immediately release breath during EXHALE_PAUSE
  useEffect(() => {
    if (stage !== 'EXHALE_PAUSE') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      e.preventDefault();
      finishPauseAndEnterSustain(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, finishPauseAndEnterSustain]);

  const startProtocol = (e?: React.MouseEvent<HTMLButtonElement>) => {
    // Blur clicked button so Spacebar never re-triggers a focused control during eyes-closed pause
    e?.currentTarget?.blur();
    baselineSamplesRef.current = [];
    pauseSamplesRef.current = [];
    peakFreqSamplesRef.current = [];
    setBaselineAmp(null);
    setPauseAmp(null);
    setSustainPurityPeak(0);
    setCompletedSummary(null);
    setLoggedToMemory(false);
    setStageStartedAt(performance.now());
    setStage('BASELINE');
    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
    sensoryCueEngine.speak(
      'Close your eyes and sit tall. Stage one: natural baseline breathing for fifteen seconds.',
      { interrupt: true }
    );
  };

  const stopProtocol = () => {
    BioSimEngine.setBreathPauseMode('NONE');
    setStage('IDLE');
    sensoryCueEngine.cancelSpeech();
    sensoryCueEngine.playChime('release', { freqHz: 396 });
  };

  const toggleBinaural = () => {
    if (binauralLocked) {
      sensoryCueEngine.stopBinaural('bentov-aortic');
      setBinauralLocked(false);
    } else {
      const beatHz = Math.max(5.5, Math.min(8.5, analysis.hasData ? analysis.peakFreqHz : 7.12));
      smoothedBeatHzRef.current = beatHz;
      sensoryCueEngine.startOrUpdateBinaural('bentov-aortic', carrierBaseHz, +beatHz.toFixed(2));
      setBinauralLocked(true);
      sensoryCueEngine.speak(`Binaural beat locked to ${beatHz.toFixed(1)} hertz`, {
        interrupt: true
      });
    }
  };

  const handleLogToMemory = () => {
    if (!completedSummary || loggedToMemory) return;
    appendCoherenceSession({
      bpm: bpm || 64,
      rmssd: Math.round(rmssd || 45),
      coherenceScore: Math.round(coherenceScore),
      syntropyIndex: Math.round(syntropyIndex),
      breathCadenceBpm: breathCadenceBpm || 6.0,
      note: `Bentov 7Hz Lab · Peak ${completedSummary.meanPeakFreqHz} Hz · Gain ${
        completedSummary.gainRatio !== null ? `${completedSummary.gainRatio}x` : 'n/a'
      } · Sustain Purity ${completedSummary.sustainPurityPeak}%`
    });
    setLoggedToMemory(true);
    sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.7 });
  };

  const gainRatio = useMemo(() => {
    if (baselineAmp && baselineAmp > 0.05 && pauseAmp && pauseAmp > 0) {
      return +(pauseAmp / baselineAmp).toFixed(2);
    }
    if (stage === 'EXHALE_PAUSE' && baselineAmp && baselineAmp > 0.05) {
      const livePauseAmp = analysis.fastBandAmplitudeMg || analysis.bandAmplitudeMg;
      if (livePauseAmp > 0) {
        return +(livePauseAmp / baselineAmp).toFixed(2);
      }
    }
    return null;
  }, [baselineAmp, pauseAmp, stage, analysis.fastBandAmplitudeMg, analysis.bandAmplitudeMg]);

  // Live 3D refs for LV 60° Oblique Vortex & Thoracic-Iliac Aortic Half-Wavelength Resonator
  const live3DRef = useRef({
    bpm: bpm || 64,
    peakFreq: analysis.peakFreqHz,
    purity: analysis.spectralPurity,
    amp: analysis.bandAmplitudeMg,
    fastAmp: analysis.fastBandAmplitudeMg,
    stage,
    slowMoScale
  });
  live3DRef.current = {
    bpm: bpm || 64,
    peakFreq: analysis.peakFreqHz,
    purity: analysis.spectralPurity,
    amp: analysis.bandAmplitudeMg,
    fastAmp: analysis.fastBandAmplitudeMg,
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
      // Emerges directly from LV outflow tract at aortic valve root
      new THREE.Vector3(0.08, 0.78, 0.08),
      new THREE.Vector3(-0.04, 1.15, 0.04),
      new THREE.Vector3(-0.34, 1.38, -0.02),
      new THREE.Vector3(-0.68, 1.24, -0.08),
      new THREE.Vector3(-0.82, 0.82, -0.12),
      new THREE.Vector3(-0.86, 0.12, -0.14),
      new THREE.Vector3(-0.84, -0.62, -0.14),
      new THREE.Vector3(-0.80, -1.28, -0.12) // Iliac bifurcation node
    ];
    const aortaCurve = new THREE.CatmullRomCurve3(aortaCtrl);
    const aortaGeo = new THREE.TubeGeometry(aortaCurve, tubularSegs, baseRadius, radialSegs, false);

    // Precompute rest positions, spine centers, radial outward vectors, and longitudinal u in [0,1]
    // for zero-allocation per-vertex half-wavelength standing-wave displacement.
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
      // Half-wavelength envelope sin(pi * u): pinned nodes at valve (u=0) and iliac fork (u=1), max antinode at u=0.5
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

    // 4. 60° Oblique LV Apical Loop Shell & Outflow Collar (Kilner / Buckberg Geometry)
    const lvGroup = new THREE.Group();
    lvGroup.position.set(0.36, 0.05, 0.1);
    lvGroup.rotation.z = -Math.PI / 6; // 60° oblique ventricular axis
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

    // Helical Counterclockwise Mitral Diastolic Vortex Streamline inside LV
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

    // 5. Dual-Path Instanced Flow Tracers: 44 inside LV Vortex + 36 ejecting along Aorta -> Iliac Fork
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

    // Pre-allocated animation helpers (zero GC inside onFrame)
    const dummy = new THREE.Object3D();
    const pt = new THREE.Vector3();
    let smoothAmp = 0.2;
    let smoothPurity = 0.4;
    let wavePhase = 0;

    return {
      onFrame: (dt, elapsed) => {
        const {
          bpm: liveBpm,
          peakFreq,
          purity,
          amp,
          fastAmp,
          stage: curStage,
          slowMoScale: timeScale
        } = live3DRef.current;

        const beatHz = Math.max(0.7, Math.min(2.6, liveBpm / 60));
        const pulse = Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * beatHz)), 3);

        // Smoothly damp live standing-wave amplitude and spectral purity
        const activeAmpMg = curStage === 'EXHALE_PAUSE' ? Math.max(amp, fastAmp) : amp;
        const targetAmpNorm = Math.min(1.8, Math.max(0.18, activeAmpMg / 8.5));
        const targetPurityNorm = Math.min(1.0, Math.max(0.15, purity / 100));
        smoothAmp = THREE.MathUtils.damp(smoothAmp, targetAmpNorm, 4.5, dt);
        smoothPurity = THREE.MathUtils.damp(smoothPurity, targetPurityNorm, 4.0, dt);

        // Advance standing-wave phase at explicit slow-motion time scale
        wavePhase += dt * Math.PI * 2 * Math.max(4.5, Math.min(9.5, peakFreq)) * timeScale;
        const waveOsc = Math.sin(wavePhase);

        // True per-vertex half-wavelength standing-wave radial wall displacement on the aorta
        // (valve & iliac nodes stay pinned; mid-thorax antinode expands/contracts with live mG amplitude)
        const radialDispMax = (0.016 + smoothAmp * 0.036) * (0.55 + smoothPurity * 0.65);
        const arr = posAttr.array as Float32Array;
        for (let idx = 0; idx < vCount; idx++) {
          const disp = uWeight[idx] * waveOsc * radialDispMax + pulse * 0.008;
          const b = idx * 3;
          arr[b] = restPos[b] + radialDir[b] * disp;
          arr[b + 1] = restPos[b + 1] + radialDir[b + 1] * disp;
          arr[b + 2] = restPos[b + 2] + radialDir[b + 2] * disp;
        }
        posAttr.needsUpdate = true;

        // Modulate aortic glow and central antinode ring cleanly with live amplitude & purity
        aortaMat.emissiveIntensity = 0.18 + smoothAmp * 0.32 * (0.4 + smoothPurity * 0.6);
        const antinodeRing = nodeMeshes[1];
        antinodeRing.scale.setScalar(1 + waveOsc * (0.12 + smoothAmp * 0.16) * (0.5 + smoothPurity * 0.6));
        (antinodeRing.material as THREE.MeshStandardMaterial).emissiveIntensity =
          0.45 + smoothAmp * 0.45;

        // Counterclockwise LV vortex twist & systolic contraction
        vortexMesh.rotation.y = elapsed * (1.1 + smoothPurity * 1.4);
        lvShell.scale.set(1 + pulse * 0.065, 1 - pulse * 0.03, 1 + pulse * 0.065);

        // Update LV vortex tracers
        for (let i = 0; i < lvParticleCount; i++) {
          const u = (i / lvParticleCount + elapsed * (0.26 + beatHz * 0.13)) % 1;
          vortexCurve.getPointAt(u, pt);
          dummy.position.copy(pt);
          dummy.scale.setScalar(0.68 + Math.sin(u * Math.PI) * 0.55);
          dummy.updateMatrix();
          lvParticles.setMatrixAt(i, dummy.matrix);
        }
        lvParticles.instanceMatrix.needsUpdate = true;

        // Update aortic ejection & standing-wave tracers (arch -> descending -> iliac fork)
        for (let i = 0; i < aortaParticleCount; i++) {
          const baseU = (i / aortaParticleCount + elapsed * (0.22 + beatHz * 0.11)) % 1;
          // Standing-wave longitudinal oscillation overlaid on forward systolic flow
          const standingOffset = Math.sin(Math.PI * baseU) * waveOsc * 0.022 * smoothAmp;
          const u = Math.max(0.01, Math.min(0.99, baseU + standingOffset));
          aortaCurve.getPointAt(u, pt);
          dummy.position.copy(pt);
          dummy.scale.setScalar(0.75 + Math.sin(Math.PI * u) * 0.45 * smoothAmp);
          dummy.updateMatrix();
          aortaParticles.setMatrixAt(i, dummy.matrix);
        }
        aortaParticles.instanceMatrix.needsUpdate = true;
      }
    };
  }, []);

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

  // Single unmistakable live state cue ("Am I doing it right?")
  const liveState: { label: string; dotCls: string; pillCls: string } = !analysis.hasData
    ? {
        label: isIntuitive ? 'Waiting for Signal' : 'Awaiting ACC',
        dotCls: 'bg-slate-400',
        pillCls: isDarkMode
          ? 'border-slate-800 bg-slate-900/70 text-slate-400'
          : 'border-slate-200 bg-white text-slate-600'
      }
    : analysis.inStandingWaveZone && analysis.spectralPurity >= 48
      ? {
          label: isIntuitive ? 'Ringing Clearly' : '7 Hz Standing-Wave Lock',
          dotCls: 'bg-emerald-400',
          pillCls: isDarkMode
            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
            : 'border-emerald-400 bg-emerald-50 text-emerald-800'
        }
      : analysis.inStandingWaveZone || analysis.spectralPurity >= 32
        ? {
            label: isIntuitive ? 'Echo Building' : 'Resonance Forming',
            dotCls: 'bg-amber-400',
            pillCls: isDarkMode
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              : 'border-amber-400 bg-amber-50 text-amber-800'
          }
        : {
            label: isIntuitive ? 'Settling' : 'Monitoring',
            dotCls: 'bg-cyan-400',
            pillCls: isDarkMode
              ? 'border-slate-700 bg-slate-900/80 text-slate-300'
              : 'border-slate-300 bg-white text-slate-700'
          };

  const pulseIntensity =
    stage === 'EXHALE_PAUSE'
      ? 0.85
      : stage === 'MEDITATIVE_SUSTAIN'
        ? Math.max(0.35, analysis.spectralPurity / 100)
        : analysis.inStandingWaveZone
          ? 0.6
          : 0.15;

  const showCoupledChain = isFrontier || showDeepPhysics;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Bentov Pulse Echo & Heart Wave' : 'Bentov Aortic Standing-Wave & LV Vortex Lab'}
      subtitle={
        isIntuitive
          ? `7-Pulse Chest Echo · ${stageSubtitle}`
          : `${BENTOV_TARGET_MIN_HZ}–${BENTOV_TARGET_MAX_HZ} Hz Thoracic ACC Narrowband FFT · ${stageSubtitle}`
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
      headerContent={
        <HeaderStatusReadout
          value={analysis.hasData ? analysis.peakFreqHz.toFixed(2) : '--'}
          unit="Hz"
          accentColor={analysis.inStandingWaveZone ? '#fbbf24' : '#38bdf8'}
        />
      }
      haloAccentHex={analysis.inStandingWaveZone ? '#fbbf24' : '#06b6d4'}
      haloIntensity={pulseIntensity}
      coachingPrefix={
        isIntuitive
          ? liveState.label
          : analysis.inStandingWaveZone
            ? '7 Hz Lock'
            : 'Standing Wave'
      }
      coachingAccentColor={analysis.inStandingWaveZone ? '#fbbf24' : '#38bdf8'}
      coachingCue={
        isIntuitive
          ? analysis.inStandingWaveZone
            ? `Your chest pulse echo is ringing smoothly at ${analysis.peakFreqHz.toFixed(2)} Hz (${analysis.spectralPurity}% clarity). Stay softly still to let the wave hold steady.`
            : 'Relax your shoulders and let a gentle, effortless pause follow your exhale so your natural ~7 Hz chest pulse echo can rise clearly.'
          : analysis.inStandingWaveZone
            ? `Thoracic resonance is centered at ${analysis.peakFreqHz.toFixed(2)} Hz (${analysis.spectralPurity}% purity · Q=${analysis.qFactor}); gentle exhale pauses lower vascular damping and deepen aortic standing-wave stability.`
            : 'Soften the ribcage and allow a brief, effortless post-exhale stillness to let the ~7 Hz aortic pressure reflection emerge above thoracic motion noise.'
      }
    >
      <div ref={containerRef} className="flex flex-col gap-4">
        {/* Eyes-Closed Sensory Cue Bar */}
        <SensoryCueControls
          isDarkMode={isDarkMode}
          onToggleBinaural={toggleBinaural}
          binauralActive={binauralLocked}
          binauralLabel={
            binauralLocked
              ? `Locked ${smoothedBeatHzRef.current.toFixed(2)} Hz`
              : isIntuitive
                ? 'Audio Lock'
                : 'Lock Binaural'
          }
        />

        {/* Primary Action Bar: View Switcher + Collapsible Audio/Pause Tune + Start Protocol */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center p-1 rounded-lg border ${
                isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => setViewTab('STANDING_WAVE')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewTab === 'STANDING_WAVE'
                    ? isDarkMode
                      ? 'bg-slate-800 text-amber-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Activity size={13} />
                <span>{isIntuitive ? 'Echo Graph' : 'Standing-Wave FFT'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewTab('LV_VORTEX_3D')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewTab === 'LV_VORTEX_3D'
                    ? isDarkMode
                      ? 'bg-slate-800 text-amber-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Box size={13} />
                <span>{isIntuitive ? '3D Heart & Artery' : '3D LV Vortex & Aorta'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowTuneDrawer(v => !v)}
              aria-expanded={showTuneDrawer}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showTuneDrawer
                  ? isDarkMode
                    ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                    : 'border-amber-400 bg-amber-50 text-amber-800'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
              }`}
              title={isIntuitive ? 'Change how long you pause your breath and the headphone tone' : 'Adjust breath pause length and headphone carrier tone'}
            >
              <SlidersHorizontal size={12} />
              <span>{isIntuitive ? 'Sound & pause' : 'Audio & Pause'}</span>
              <span className="text-[10px] font-mono opacity-75">· {pauseDurationCap}s</span>
              <ChevronDown
                size={12}
                className={`transition-transform ${showTuneDrawer ? 'rotate-180' : ''}`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!protocolRunning ? (
              <button
                type="button"
                onClick={startProtocol}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={13} fill="currentColor" />
                <span>{isIntuitive ? 'Start Guided Practice' : 'Start Eyes-Closed Protocol'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                {stage === 'EXHALE_PAUSE' && (
                  <button
                    type="button"
                    onClick={() => finishPauseAndEnterSustain(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-medium hover:bg-emerald-500/30 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{isIntuitive ? 'Breathe Now' : 'Release Breath Now'}</span>
                    <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-200">
                      Space
                    </kbd>
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopProtocol}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-medium hover:bg-rose-500/30 transition-colors whitespace-nowrap shrink-0"
                >
                  <Square size={12} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Progressive-Disclosure Drawer: Carrier Base & Safe Pause Cap */}
        {showTuneDrawer && (
          <div
            className={`rounded-lg border px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
              isDarkMode
                ? 'bg-slate-900/60 border-slate-800/90 text-slate-300'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-400">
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
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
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
              <span className="text-[11px] font-medium text-slate-400">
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
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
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
          </div>
        )}

        {/* Isolated 3-Stage Visual Progress & Countdown Bar */}
        <ProtocolStepperBar
          stage={stage}
          pauseDurationCap={pauseDurationCap}
          stageStartedAt={stageStartedAt}
          isDarkMode={isDarkMode}
          isIntuitive={isIntuitive}
          onStageComplete={handleStageComplete}
        />

        {/* Post-Protocol Summary & Coherence Memory Logger */}
        {stage === 'COMPLETE' && completedSummary && (
          <div
            className={`rounded-lg border px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 ${
              isDarkMode
                ? 'bg-emerald-950/25 border-emerald-500/35 text-slate-200'
                : 'bg-emerald-50 border-emerald-200 text-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                <CheckCircle2 size={14} />
                <span>{isIntuitive ? 'Practice Summary' : 'Protocol Summary'}</span>
              </span>
              {!isIntuitive && (
                <span className="font-mono text-xs">
                  Base <strong className="text-slate-100">{completedSummary.baselineAmp} mG</strong> → Pause{' '}
                  <strong className="text-amber-300">{completedSummary.pauseAmp} mG</strong>
                </span>
              )}
              <span className="font-mono text-xs">
                {isIntuitive ? 'Stillness Boost ' : 'Gain '}
                <strong className="text-amber-300">
                  {completedSummary.gainRatio !== null ? `${completedSummary.gainRatio.toFixed(2)}×` : '--'}
                </strong>
              </span>
              <span className="font-mono text-xs">
                {isIntuitive ? 'Best Clarity ' : 'Sustain Peak '}
                <strong className="text-emerald-300">{completedSummary.sustainPurityPeak}%</strong>
              </span>
              <span className="font-mono text-xs text-slate-400">
                {isIntuitive ? 'Echo ' : 'Mean '}
                {completedSummary.meanPeakFreqHz.toFixed(2)} Hz
              </span>
            </div>

            <button
              type="button"
              onClick={handleLogToMemory}
              disabled={loggedToMemory}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                loggedToMemory
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 cursor-default'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
              }`}
            >
              {loggedToMemory ? <BookmarkCheck size={13} /> : <BookmarkPlus size={13} />}
              <span>{loggedToMemory ? 'Saved to Memory' : 'Save to Coherence Memory'}</span>
            </button>
          </div>
        )}

        {/* Main Viewport inside Eyes-Closed Peripheral Luminance Frame */}
        <EyesClosedPulseFrame
          intensity={pulseIntensity}
          accentHex={stage === 'EXHALE_PAUSE' ? '#f59e0b' : '#06b6d4'}
          active={protocolRunning || analysis.inStandingWaveZone}
          isDarkMode={isDarkMode}
        >
          {viewTab === 'STANDING_WAVE' ? (
            <div className={`p-4 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 ${liveState.pillCls}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${liveState.dotCls}`} />
                    <span>{liveState.label}</span>
                  </span>
                  <span className={`text-[11px] truncate ${isIntuitive ? '' : 'font-mono text-[10px]'} ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    {isIntuitive
                      ? 'Aim for a tall amber peak inside the shaded sweet spot (6.8–7.5 Hz)'
                      : `Zero-Phase Butterworth + Goertzel (4.5–9.5 Hz) · ${analysis.sampleRateHz || 0} Hz fs · ĝ=${analysis.gravityAlignedAxis}${isSimulating ? ' · Simulator' : ' · Live Sensor'}`}
                  </span>
                </div>
                {!isIntuitive && (
                  <span className="text-[10px] font-mono text-amber-400">
                    Target: {BENTOV_TARGET_MIN_HZ}–{BENTOV_TARGET_MAX_HZ} Hz · Band: {BENTOV_BAND_MIN_HZ}–{BENTOV_BAND_MAX_HZ} Hz · Schumann: {SCHUMANN_FUNDAMENTAL_HZ} Hz
                  </span>
                )}
              </div>

              <div className="w-full h-56">
                {analysis.hasData ? (
                  <SuperfluidSpectrumCanvas
                    spectrum={analysis.spectrum}
                    domainMin={4.5}
                    domainMax={9.5}
                    targetBand={[BENTOV_TARGET_MIN_HZ, BENTOV_TARGET_MAX_HZ]}
                    referenceLine={{
                      hz: SCHUMANN_FUNDAMENTAL_HZ,
                      label: isIntuitive ? 'Earth 7.83 Hz' : '7.83 Hz',
                      color: '#06b6d4'
                    }}
                    peakFreqHz={analysis.peakFreqHz}
                    inTargetZone={analysis.inStandingWaveZone}
                    accentHex="#f59e0b"
                    valueLabel={isIntuitive ? 'Echo Strength' : 'Compensated Peak'}
                    unit={isIntuitive ? undefined : 'mG'}
                    minYCeiling={2.4}
                    isDarkMode={isDarkMode}
                    isMinimized={isMinimized}
                    isPowered={isPowered}
                    heightClass="h-56"
                    ariaLabel={isIntuitive ? 'How strong your chest pulse echo is at each speed' : 'Superfluid 4.5 to 9.5 Hz aortic standing-wave resonance spectrum'}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-center gap-1.5">
                    <Radio size={20} className="text-slate-500" />
                    <p className={`text-xs ${isIntuitive ? '' : 'font-mono'} ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {isIntuitive
                        ? 'Turn on the Simulator or connect your Polar H10 chest strap to watch your live ~7 Hz pulse echo.'
                        : `Start Simulator or connect Polar H10 (200 Hz ACC) to sample the ${BENTOV_TARGET_MIN_HZ}–${BENTOV_TARGET_MAX_HZ} Hz aortic band.`}
                    </p>
                  </div>
                )}
              </div>

              {/* Live Time-Domain Continuous Scrolling Oscilloscope with Rest-Point Beads */}
              <StandingWaveOscilloscope
                trace={analysis.verticalTrace}
                traceTimes={analysis.verticalTraceTimes}
                peakFreqHz={analysis.peakFreqHz}
                restPointsPerSec={analysis.restPointsPerSec}
                inZone={analysis.inStandingWaveZone}
                isIntuitive={isIntuitive}
                isMinimized={isMinimized}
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
                isIntuitive
                  ? `3D Heart Whirl & Artery Pulse Echo · ${liveState.label} · ${analysis.peakFreqHz.toFixed(2)} Hz`
                  : `LV 60° Oblique Vortex · Aortic ½λ Standing Wave · ${analysis.peakFreqHz.toFixed(2)} Hz (${slowMoScale}× view)`
              }
              heightClass="h-80"
              isMinimized={isMinimized}
              isPowered={isPowered}
              controlsDock={
                <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-slate-300">
                  <div className="flex items-center gap-1.5">
                    <span>{isIntuitive ? 'Slow-Mo:' : 'Wave View Speed:'}</span>
                    {SLOW_MO_OPTIONS.map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSlowMoScale(s)}
                        className={`px-2 py-0.5 rounded border ${
                          slowMoScale === s
                            ? 'bg-amber-500/25 text-amber-300 border-amber-500/50'
                            : 'border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        {s}×
                      </button>
                    ))}
                  </div>
                  <span className="text-slate-500">|</span>
                  <span className="text-cyan-300">
                    {isIntuitive
                      ? 'Amber ring = strongest artery pulse echo · Drag to rotate'
                      : `Nodes: Valve & Iliac Fork · Antinode: ${analysis.bandAmplitudeMg.toFixed(2)} mG RMS`}
                  </span>
                </div>
              }
            />
          )}
        </EyesClosedPulseFrame>

        {/* Lens-Adaptive Telemetry Grid: 3 calm essentials in Intuitive vs 4 full DSP cards in Empirical/Frontier */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricReadout
              label="Pulse Echo"
              value={analysis.hasData ? analysis.peakFreqHz.toFixed(2) : '--'}
              unit="Hz"
              sublabel={
                analysis.inStandingWaveZone
                  ? 'In the sweet spot (6.8–7.5 Hz)'
                  : 'Settling toward ~7 Hz'
              }
              tooltip="How many times per second your chest's natural blood-pressure echo bounces—the calm sweet spot sits near 6.8–7.5 Hz."
              accentColor={analysis.inStandingWaveZone ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Echo Clarity"
              value={analysis.hasData ? analysis.spectralPurity : '--'}
              unit="%"
              sublabel={
                analysis.spectralPurity >= 50
                  ? 'Clean, steady ring'
                  : analysis.spectralPurity >= 32
                    ? 'Building clarity'
                    : 'Soften chest movement'
              }
              tooltip="How cleanly your ~7 Hz pulse echo stands out above everyday breathing and torso movement."
              accentColor={analysis.spectralPurity >= 50 ? '#10b981' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Stillness Boost"
              value={gainRatio !== null ? `${gainRatio.toFixed(2)}×` : '--'}
              sublabel={
                gainRatio !== null
                  ? gainRatio >= 1.8
                    ? 'Stronger echo during pause'
                    : 'Compare pause vs. baseline'
                  : 'Run guided practice'
              }
              tooltip="How much stronger your chest pulse echo became during the gentle exhale pause compared to normal breathing."
              accentColor={gainRatio && gainRatio >= 1.8 ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <MetricReadout
              label="Aortic Peak"
              value={analysis.hasData ? analysis.peakFreqHz.toFixed(2) : '--'}
              unit="Hz"
              sublabel={
                analysis.inStandingWaveZone
                  ? `Standing-Wave Lock (${BENTOV_BAND_MIN_HZ}–${BENTOV_BAND_MAX_HZ} Hz)`
                  : 'Monitoring 5.5–8.5 Hz'
              }
              tooltip="Parabolic-interpolated peak frequency of the aortic pressure reflection inside the 4.5–9.5 Hz band."
              accentColor={analysis.inStandingWaveZone ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Spectral Purity"
              value={analysis.hasData ? analysis.spectralPurity : '--'}
              unit="%"
              sublabel={
                sustainPurityPeak > 0
                  ? `Sustain Peak ${sustainPurityPeak}% · Q=${analysis.qFactor}`
                  : `Resonator Q ≈ ${analysis.qFactor}`
              }
              tooltip="Share of narrowband power focused around the peak frequency; higher Q means a sharper, cleaner resonant ring."
              accentColor={analysis.spectralPurity >= 50 ? '#10b981' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Pause Gain Ratio"
              value={gainRatio !== null ? `${gainRatio.toFixed(2)}×` : '--'}
              sublabel={
                baselineAmp !== null
                  ? `Base ${baselineAmp} mG · Target ~3×`
                  : 'Run Exhale-Pause'
              }
              tooltip="Settled 6.5–7.8 Hz RMS amplitude during the exhale-pause divided by your normal breathing baseline."
              accentColor={gainRatio && gainRatio >= 1.8 ? '#f59e0b' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Rest Points / Sec"
              value={analysis.hasData ? analysis.restPointsPerSec.toFixed(1) : '--'}
              unit="/s"
              sublabel={`Cranial Est ~${analysis.brainMicroAccelMm.toFixed(4)} mm`}
              tooltip="Zero-velocity turning points per second on the filtered thoracic wave (~14/s for a clean 7 Hz oscillation)."
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* 4-Stage Coupled Oscillator Chain: Always visible in Frontier; 1-click expandable in Intuitive & Empirical */}
        {!isFrontier && (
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
                  ? 'Show deep physics readouts (Heart → Brain → Earth)'
                  : 'Show 4-Stage Coupled Oscillator Chain'}
            </span>
          </button>
        )}

        {showCoupledChain && (
          <div
            className={`grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 rounded-lg border text-xs ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div>
              <div className="text-[10px] font-mono text-slate-400">01. Heart–Aorta ½λ</div>
              <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {analysis.hasData
                  ? `${analysis.peakFreqHz.toFixed(2)} Hz · ${analysis.bandAmplitudeMg.toFixed(2)} mG`
                  : '6.8–7.5 Hz'}
              </div>
              <div className="text-[10px] text-slate-500">Valve to iliac bifurcation RMS</div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-slate-400">02. Cranial Micro-Motion</div>
              <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {analysis.hasData ? `~${analysis.brainMicroAccelMm.toFixed(4)} mm` : '0.005–0.010 mm'}
              </div>
              <div className="text-[10px] text-slate-500">Scaled d = a/ω² (0.22 coupling)</div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-slate-400">03. Earth–Ionosphere</div>
              <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                Δ {analysis.schumannOffsetHz.toFixed(2)} Hz
              </div>
              <div className="text-[10px] text-slate-500">7.83 Hz · ~200 V/m gradient</div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-slate-400">04. Resonator Q & Coupling</div>
              <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {analysis.hasData
                  ? `Q ${analysis.qFactor.toFixed(1)} · Coh ${Math.round(coherenceScore)}%`
                  : `Coh ${Math.round(coherenceScore)}%`}
              </div>
              <div className="text-[10px] text-slate-500">Bentov 10 cm (4 in) near-field knee</div>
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
          <ShieldAlert size={14} className="text-amber-400 shrink-0 mt-0.5" />
          <span>
            {isIntuitive
              ? 'Keep every breath pause soft and effortless (capped at 10–20 seconds). Press Spacebar or tap Breathe Now the moment you want air. For wellness exploration—not a medical device.'
              : 'Safety guardrail: Exhale-pauses are strictly capped at 10–20 seconds and should remain effortless and unstrained. Press Spacebar or tap Release immediately at any sign of air hunger or lightheadedness. Experimental biofeedback model—not a medical diagnostic tool.'}
          </span>
        </div>

        <DualLensPanel
          classicalTitle="Ballistocardiography (BCG) & Zero-Phase Narrowband Accelerometry"
          classicalBody="Every left-ventricular ejection launches a pressure pulse down the thoracic aorta that reflects off the iliac bifurcation. Gravity-aligned axis projection and a zero-phase 2nd-order Butterworth bandpass (3.0–10.5 Hz) followed by a Hann-windowed Goertzel DFT with 3-point parabolic peak interpolation isolate this mechanical resonance without passband bias."
          classicalFormula="X(f) = (2 / (W·|H(f)|²)) |Σ w[n] · a_bp[n] · e^(−i2πfn/fs)| · Gain = A_pause / A_baseline"
          frontierTitle="Bentov Micromotion & Helical LV Vortex Coupling"
          frontierBody="Itzhak Bentov hypothesized that when breath interference subsides during meditation or gentle exhale-pause, the aorta behaves as a half-wavelength ~7 Hz standing-wave resonator (~3× amplitude buildup) coupling subtle cranial micromotion (0.005–0.010 mm) toward the Earth–ionosphere 7.83 Hz cavity; Kilner & Buckberg highlight the heart's 60° oblique counterclockwise LV vortex minimizing systolic inertia."
          frontierCitation="Bentov (1977) Stalking the Wild Pendulum pp. 26–44 · Burleson & Schwartz (2005) · Kilner (Nature 2000)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
