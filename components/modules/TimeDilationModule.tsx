import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Play,
  Square,
  RotateCcw,
  Keyboard,
  SlidersHorizontal,
  Download,
  Sparkles
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import {
  analyzeBentovStandingWave,
  AccSamplePoint,
  BentovAnalysisResult
} from '../../services/bentovDsp';

type DrillMode = 'BLIND_INTERVAL' | 'ANALOG_ABSORPTION';

export interface TimeDilationTrial {
  id: number;
  mode: DrillMode;
  targetSec: number;
  objectiveSec: number;
  ratio: number;        // t_subj / t_obj (>1 means subjective expansion: time felt slower/wider)
  psiDeg: number;       // signed arccos(min(1, t_obj / t_subj)) in degrees
  meanCoherence: number;
  meanPurity: number;
  timestamp: number;
}

interface TimeDilationModuleProps {
  id: string;
  index: number;
  coherenceScore: number;
  bpm?: number;
  lastBeatTime?: number;
  accBuffer: React.MutableRefObject<AccSamplePoint[]>;
  bentovMetrics?: BentovAnalysisResult;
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

const STORAGE_KEY = 'bio_time_dilation_trials_v1';
const MAX_TRIALS = 30;
const MIN_MARK_GUARD_MS = 1500;
const CALM_COHERENCE_THRESHOLD = 65;

function loadStoredTrials(): TimeDilationTrial[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is TimeDilationTrial =>
          t &&
          typeof t.id === 'number' &&
          typeof t.targetSec === 'number' &&
          typeof t.objectiveSec === 'number' &&
          typeof t.ratio === 'number' &&
          typeof t.psiDeg === 'number'
      )
      .slice(0, MAX_TRIALS);
  } catch {
    return [];
  }
}

function saveStoredTrials(trials: TimeDilationTrial[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trials.slice(0, MAX_TRIALS)));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

function computePearsonR(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom < 1e-6) return null;
  return Math.max(-1, Math.min(1, num / denom));
}

function describeTrialPlain(t: TimeDilationTrial, isIntuitive: boolean): string {
  if (t.ratio >= 1.04) {
    return isIntuitive
      ? `${t.targetSec}s felt complete in ${t.objectiveSec.toFixed(1)} real seconds — time stretched ${t.ratio.toFixed(2)}× wider inside (Calm ${t.meanCoherence}%).`
      : `${t.objectiveSec.toFixed(1)}s elapsed for ${t.targetSec}s target (${t.ratio.toFixed(2)}× expansion, ψ = +${t.psiDeg.toFixed(1)}°) · Coh ${t.meanCoherence}% · 7 Hz ${t.meanPurity}%.`;
  }
  if (t.ratio <= 0.96) {
    return isIntuitive
      ? `${t.objectiveSec.toFixed(1)} real seconds passed while ${t.targetSec}s felt done — clock time flew by (${t.ratio.toFixed(2)}×, Calm ${t.meanCoherence}%).`
      : `${t.objectiveSec.toFixed(1)}s elapsed for ${t.targetSec}s target (${t.ratio.toFixed(2)}× compression, ψ = ${t.psiDeg.toFixed(1)}°) · Coh ${t.meanCoherence}% · 7 Hz ${t.meanPurity}%.`;
  }
  return isIntuitive
    ? `Right on the clock — ${t.objectiveSec.toFixed(1)} real seconds for a ${t.targetSec}s goal (Calm ${t.meanCoherence}%).`
    : `Near-unity calibration: ${t.objectiveSec.toFixed(1)}s vs ${t.targetSec}s (${t.ratio.toFixed(2)}×, ψ = ${t.psiDeg >= 0 ? '+' : ''}${t.psiDeg.toFixed(1)}°) · Coh ${t.meanCoherence}%.`;
}

export const TimeDilationModule: React.FC<TimeDilationModuleProps> = ({
  id,
  index,
  coherenceScore,
  bpm = 0,
  lastBeatTime = 0,
  accBuffer,
  bentovMetrics,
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

  const [drillMode, setDrillMode] = useState<DrillMode>('BLIND_INTERVAL');
  const [targetSec, setTargetSec] = useState<15 | 30 | 60>(30);
  const [isRunning, setIsRunning] = useState(false);
  const [trials, setTrials] = useState<TimeDilationTrial[]>(() => loadStoredTrials());
  const [binauralOn, setBinauralOn] = useState(false);
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [analogDimAfter10s, setAnalogDimAfter10s] = useState(true);

  // Intra-beat cardiac-phase timing state (ec-Systole R+180..320 ms vs ec-Diastole)
  const [phaseTrialActive, setPhaseTrialActive] = useState(false);
  const phaseStartRef = useRef<{ tPerf: number; phase: 'SYSTOLE' | 'DIASTOLE'; ibiMs: number } | null>(null);
  const [phaseTrials, setPhaseTrials] = useState<
    { id: number; phase: 'SYSTOLE' | 'DIASTOLE'; elapsedMs: number; ibiMs: number; ratio: number }[]
  >([]);

  const handleCardiacPhaseTap = () => {
    const ibiMs = bpm > 25 ? Math.round(60000 / bpm) : 850;
    if (!phaseTrialActive) {
      const rOffset = lastBeatTime > 0 ? Math.max(0, (Date.now() - lastBeatTime) % ibiMs) : 0;
      const phase: 'SYSTOLE' | 'DIASTOLE' = rOffset >= 180 && rOffset <= 320 ? 'SYSTOLE' : 'DIASTOLE';
      phaseStartRef.current = { tPerf: performance.now(), phase, ibiMs };
      setPhaseTrialActive(true);
    } else if (phaseStartRef.current) {
      const elapsedMs = Math.max(120, Math.round(performance.now() - phaseStartRef.current.tPerf));
      const ratio = 1000 / elapsedMs; // >1 means 1.0s felt complete sooner (subjective expansion)
      const { phase, ibiMs: trialIbi } = phaseStartRef.current;
      setPhaseTrials(prev => [{ id: Date.now(), phase, elapsedMs, ibiMs: trialIbi, ratio }, ...prev].slice(0, 24));
      phaseStartRef.current = null;
      setPhaseTrialActive(false);
    }
  };

  const startTimeRef = useRef<number>(0);
  const lastAnalogMarkRef = useRef<number>(0);
  const coherenceSamplesRef = useRef<number[]>([]);
  const puritySamplesRef = useRef<number[]>([]);
  const latestCoherenceRef = useRef<number>(coherenceScore);
  latestCoherenceRef.current = coherenceScore;
  const latestBentovRef = useRef<BentovAnalysisResult | undefined>(bentovMetrics);
  latestBentovRef.current = bentovMetrics;

  // Persist trials safely to localStorage
  useEffect(() => {
    saveStoredTrials(trials);
  }, [trials]);

  // Ref-based 500 ms physiological sampler (never tears down when coherence updates)
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      coherenceSamplesRef.current.push(latestCoherenceRef.current);
      const shared = latestBentovRef.current;
      const res =
        shared && shared.hasData ? shared : analyzeBentovStandingWave(accBuffer.current, 3.0);
      if (res.hasData) puritySamplesRef.current.push(res.spectralPurity);
    }, 500);
    return () => window.clearInterval(timer);
  }, [isRunning, accBuffer]);

  useEffect(() => {
    if (!isPowered && binauralOn) {
      sensoryCueEngine.stopBinaural('time-dilation');
      setBinauralOn(false);
    }
  }, [isPowered, binauralOn]);

  useEffect(() => {
    return () => {
      sensoryCueEngine.stopBinaural('time-dilation');
    };
  }, []);

  const beginTrial = useCallback(() => {
    const now = performance.now();
    coherenceSamplesRef.current = [latestCoherenceRef.current];
    const shared = latestBentovRef.current;
    puritySamplesRef.current =
      shared && shared.hasData ? [shared.spectralPurity] : [];
    startTimeRef.current = now;
    lastAnalogMarkRef.current = now;
    setIsRunning(true);

    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
    if (drillMode === 'BLIND_INTERVAL') {
      sensoryCueEngine.speak(
        `Close your eyes. Press spacebar or tap mark when ${targetSec} seconds feel complete.`,
        { interrupt: true }
      );
    } else {
      sensoryCueEngine.speak(
        'Watch the sweep hand smoothly for ten seconds, then close your eyes and press spacebar each time ten seconds feel complete.',
        { interrupt: true }
      );
    }
  }, [drillMode, targetSec]);

  const recordMark = useCallback(() => {
    if (!isRunning) return;
    const now = performance.now();

    if (drillMode === 'BLIND_INTERVAL') {
      const elapsedMs = now - startTimeRef.current;
      if (elapsedMs < MIN_MARK_GUARD_MS) return; // Guard against accidental double-press
      const objectiveSec = elapsedMs / 1000;
      const ratio = targetSec / objectiveSec;
      const clampedCos = Math.min(1, ratio >= 1 ? 1 / ratio : ratio);
      const psiDeg = ((Math.acos(clampedCos) * 180) / Math.PI) * (ratio >= 1 ? 1 : -1);

      const meanCoh =
        coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
        Math.max(1, coherenceSamplesRef.current.length);
      const meanPur =
        puritySamplesRef.current.length > 0
          ? puritySamplesRef.current.reduce((a, b) => a + b, 0) / puritySamplesRef.current.length
          : 0;

      const entry: TimeDilationTrial = {
        id: Date.now(),
        mode: 'BLIND_INTERVAL',
        targetSec,
        objectiveSec: +objectiveSec.toFixed(2),
        ratio: +ratio.toFixed(3),
        psiDeg: +psiDeg.toFixed(1),
        meanCoherence: Math.round(meanCoh),
        meanPurity: Math.round(meanPur),
        timestamp: Date.now()
      };

      setTrials(prev => [entry, ...prev].slice(0, MAX_TRIALS));
      setIsRunning(false);
      sensoryCueEngine.playChime('lock', { freqHz: 396 });
      const dirWord =
        ratio >= 1.04
          ? 'time stretched wider'
          : ratio <= 0.96
            ? 'time felt faster'
            : 'right on the clock';
      sensoryCueEngine.speak(
        `Recorded ${objectiveSec.toFixed(1)} real seconds. ${dirWord}.`,
        { interrupt: true }
      );
    } else {
      // Analog Absorption Drill: marks every perceived 10-second lap with per-lap buffer reset
      const elapsedMs = now - lastAnalogMarkRef.current;
      if (elapsedMs < MIN_MARK_GUARD_MS) return;
      const objectiveSec = elapsedMs / 1000;
      lastAnalogMarkRef.current = now;

      const ratio = 10 / objectiveSec;
      const clampedCos = Math.min(1, ratio >= 1 ? 1 / ratio : ratio);
      const psiDeg = ((Math.acos(clampedCos) * 180) / Math.PI) * (ratio >= 1 ? 1 : -1);

      const meanCoh =
        coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
        Math.max(1, coherenceSamplesRef.current.length);
      const meanPur =
        puritySamplesRef.current.length > 0
          ? puritySamplesRef.current.reduce((a, b) => a + b, 0) / puritySamplesRef.current.length
          : 0;

      // Reset physiology accumulators cleanly for the next 10-second lap
      coherenceSamplesRef.current = [latestCoherenceRef.current];
      const shared = latestBentovRef.current;
      puritySamplesRef.current =
        shared && shared.hasData ? [shared.spectralPurity] : [];

      const entry: TimeDilationTrial = {
        id: Date.now(),
        mode: 'ANALOG_ABSORPTION',
        targetSec: 10,
        objectiveSec: +objectiveSec.toFixed(2),
        ratio: +ratio.toFixed(3),
        psiDeg: +psiDeg.toFixed(1),
        meanCoherence: Math.round(meanCoh),
        meanPurity: Math.round(meanPur),
        timestamp: Date.now()
      };

      setTrials(prev => [entry, ...prev].slice(0, MAX_TRIALS));
      sensoryCueEngine.playChime('tick', { freqHz: 528 });
    }
  }, [isRunning, drillMode, targetSec]);

  const stopDrill = useCallback(() => {
    setIsRunning(false);
    sensoryCueEngine.cancelSpeech();
    sensoryCueEngine.playChime('release', { freqHz: 432 });
  }, []);

  // Eyes-closed Spacebar hotkey handler while active
  useEffect(() => {
    if (!isRunning) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        recordMark();
      } else if (e.code === 'Escape') {
        stopDrill();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRunning, recordMark, stopDrill]);

  const toggleBinaural = () => {
    if (binauralOn) {
      sensoryCueEngine.stopBinaural('time-dilation');
      setBinauralOn(false);
    } else {
      sensoryCueEngine.startOrUpdateBinaural('time-dilation', 144, 7.1);
      setBinauralOn(true);
    }
  };

  const exportTrialsCsv = useCallback(() => {
    if (trials.length === 0) return;
    const header =
      'trial_num,iso_time,mode,target_sec,objective_sec,ratio,psi_deg,mean_coherence_pct,mean_7hz_purity_pct';
    const rows = trials
      .slice()
      .reverse()
      .map((t, idx) =>
        [
          idx + 1,
          new Date(t.timestamp).toISOString(),
          t.mode,
          t.targetSec,
          t.objectiveSec.toFixed(2),
          t.ratio.toFixed(3),
          t.psiDeg.toFixed(1),
          t.meanCoherence,
          t.meanPurity
        ].join(',')
      );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `time-dilation-trials-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [trials]);

  const latest = trials[0] || null;
  const avgPsi: number | null =
    trials.length > 0
      ? trials.reduce((acc, t) => acc + t.psiDeg, 0) / trials.length
      : null;
  const avgRatio: number | null =
    trials.length > 0
      ? trials.reduce((acc, t) => acc + t.ratio, 0) / trials.length
      : null;

  // Session Physiology <-> Time-Feel insights
  const sessionInsights = useMemo(() => {
    const calmTrials = trials.filter(t => t.meanCoherence >= CALM_COHERENCE_THRESHOLD);
    const baseTrials = trials.filter(t => t.meanCoherence < CALM_COHERENCE_THRESHOLD);
    const calmMeanPsi =
      calmTrials.length > 0
        ? calmTrials.reduce((s, t) => s + t.psiDeg, 0) / calmTrials.length
        : null;
    const baseMeanPsi =
      baseTrials.length > 0
        ? baseTrials.reduce((s, t) => s + t.psiDeg, 0) / baseTrials.length
        : null;
    const deltaPsi =
      calmMeanPsi !== null && baseMeanPsi !== null ? calmMeanPsi - baseMeanPsi : null;
    const cohPsiR = computePearsonR(
      trials.map(t => t.meanCoherence),
      trials.map(t => t.psiDeg)
    );
    return {
      calmCount: calmTrials.length,
      baseCount: baseTrials.length,
      calmMeanPsi,
      baseMeanPsi,
      deltaPsi,
      cohPsiR
    };
  }, [trials]);

  // Live status badge
  const statusBadge = useMemo(() => {
    if (isRunning) {
      return {
        label: isIntuitive ? 'Sensing Time…' : 'Blind Run Active',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35'
      };
    }
    if (!latest) {
      return {
        label: isIntuitive ? 'Ready to Test' : 'Awaiting Trial',
        cls: isDarkMode
          ? 'bg-slate-800/80 text-slate-300 border-slate-700'
          : 'bg-slate-100 text-slate-600 border-slate-200'
      };
    }
    if (latest.ratio >= 1.04) {
      return {
        label: isIntuitive ? 'Time Stretched' : 'Subjective Expansion',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35'
      };
    }
    if (latest.ratio <= 0.96) {
      return {
        label: isIntuitive ? 'Time Flew By' : 'Time Compression',
        cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35'
      };
    }
    return {
      label: isIntuitive ? 'Matched Clock' : 'Clock-Aligned',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
    };
  }, [isRunning, latest, isIntuitive, isDarkMode]);

  const livePurity = bentovMetrics?.hasData ? bentovMetrics.spectralPurity : null;

  // Superfluid 60 FPS spring state for smooth bipolar ψ needle + analog dial dim fade
  const animRef = useRef({
    psiRad: 0,
    psiVel: 0,
    analogAlpha: 1,
    runBlend: 0
  });

  const drawRef = useRef({
    drillMode,
    isRunning,
    latest,
    trials,
    isDarkMode,
    isIntuitive,
    analogDimAfter10s
  });
  drawRef.current = {
    drillMode,
    isRunning,
    latest,
    trials,
    isDarkMode,
    isIntuitive,
    analogDimAfter10s
  };

  const handleDraw = useCallback(({ ctx, width, height, elapsed, dt }: CanvasDrawContext) => {
    const {
      drillMode: dMode,
      isRunning: running,
      latest: last,
      trials: hist,
      isDarkMode: dark,
      isIntuitive: intuitive,
      analogDimAfter10s: dimAfter10
    } = drawRef.current;

    const anim = animRef.current;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

    // Critically-damped spring toward latest trial's ψ angle (in radians, clamped to [-60°, +75°])
    const targetDeg = last ? Math.max(-60, Math.min(75, last.psiDeg)) : 0;
    const targetRad = (targetDeg * Math.PI) / 180;
    const omega = 6.2;
    const disp = targetRad - anim.psiRad;
    const acc = omega * omega * disp - 2 * omega * anim.psiVel;
    anim.psiVel += acc * safeDt;
    anim.psiRad += anim.psiVel * safeDt;

    // Smooth blend for running state
    const targetRun = running ? 1 : 0;
    anim.runBlend += (targetRun - anim.runBlend) * (1 - Math.exp(-4.0 * safeDt));

    ctx.clearRect(0, 0, width, height);

    const fg = dark ? '#e2e8f0' : '#0f172a';
    const muted = dark ? '#94a3b8' : '#64748b';
    const grid = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
    const expColor = '#f59e0b';  // Warm amber for subjective expansion (+ψ)
    const compColor = '#818cf8'; // Calm indigo for compression (-ψ)
    const activeColor = anim.psiRad >= -0.02 ? expColor : compColor;

    // Helper: draw bipolar spacetime horizon cone (-60° to +75°)
    const drawBipolarCone = (
      ox: number,
      oy: number,
      axisLen: number,
      compact: boolean
    ) => {
      const maxPosRad = (75 * Math.PI) / 180;
      const maxNegRad = (-55 * Math.PI) / 180;

      // Concentric range rings spanning [-55°, +75°]
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      const rings = compact ? [0.5, 1] : [0.33, 0.66, 1];
      for (const frac of rings) {
        ctx.beginPath();
        ctx.arc(ox, oy, axisLen * frac, -maxPosRad, -maxNegRad);
        ctx.stroke();
      }

      // Degree spokes
      const degSpokes = compact ? [-45, -30, 30, 45, 60] : [-45, -30, -15, 15, 30, 45, 60, 75];
      ctx.font = '10px JetBrains Mono, monospace';
      for (const deg of degSpokes) {
        const r = (deg * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(r) * axisLen, oy - Math.sin(r) * axisLen);
        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.stroke();

        if (!compact || deg === 45 || deg === -30) {
          ctx.fillStyle = muted;
          ctx.textAlign = 'left';
          ctx.fillText(
            `${deg > 0 ? '+' : ''}${deg}°`,
            ox + Math.cos(r) * (axisLen + 6),
            oy - Math.sin(r) * (axisLen + 5) + 3
          );
        }
      }

      // Clock Horizon (0° Neutral Equator)
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + axisLen, oy);
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.55)' : 'rgba(15, 23, 42, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Vertical reference limit
      ctx.beginPath();
      ctx.moveTo(ox, oy - axisLen * 0.96);
      ctx.lineTo(ox, oy + axisLen * 0.72);
      ctx.strokeStyle = dark ? 'rgba(71, 85, 105, 0.45)' : 'rgba(148, 163, 184, 0.45)';
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      // Luminous swept dilation wedge between 0° horizon and spring-smoothed ψ
      if (Math.abs(anim.psiRad) > 0.015) {
        const wedgeMag = axisLen * 0.88;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        if (anim.psiRad > 0) {
          ctx.arc(ox, oy, wedgeMag, -anim.psiRad, 0);
        } else {
          ctx.arc(ox, oy, wedgeMag, 0, -anim.psiRad);
        }
        ctx.closePath();
        const grad = ctx.createRadialGradient(ox, oy, 4, ox, oy, wedgeMag);
        if (anim.psiRad >= 0) {
          grad.addColorStop(0, 'rgba(245, 158, 11, 0.04)');
          grad.addColorStop(1, 'rgba(245, 158, 11, 0.22)');
        } else {
          grad.addColorStop(0, 'rgba(129, 140, 248, 0.04)');
          grad.addColorStop(1, 'rgba(129, 140, 248, 0.22)');
        }
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Historical trial vectors (skip index 0 because spring needle draws latest smoothly)
      const histSlice = hist.slice(1, compact ? 6 : 10);
      histSlice.forEach((t, idx) => {
        const rad = (Math.max(-55, Math.min(75, t.psiDeg)) * Math.PI) / 180;
        const mag = axisLen * (0.42 + Math.min(0.54, (t.meanCoherence / 100) * 0.54));
        const ex = ox + Math.cos(rad) * mag;
        const ey = oy - Math.sin(rad) * mag;
        const alpha = Math.max(0.14, 0.52 - idx * 0.05);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle =
          t.psiDeg >= 0
            ? `rgba(245, 158, 11, ${alpha.toFixed(2)})`
            : `rgba(129, 140, 248, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(ex, ey, 2.5, 0, Math.PI * 2);
        ctx.fillStyle =
          t.psiDeg >= 0
            ? `rgba(245, 158, 11, ${(alpha + 0.18).toFixed(2)})`
            : `rgba(129, 140, 248, ${(alpha + 0.18).toFixed(2)})`;
        ctx.fill();
      });

      // Active spring-gliding ψ needle
      if (last) {
        const activeMag = axisLen * (0.46 + Math.min(0.50, (last.meanCoherence / 100) * 0.50));
        const ex = ox + Math.cos(anim.psiRad) * activeMag;
        const ey = oy - Math.sin(anim.psiRad) * activeMag;

        // Soft outer glow
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle =
          anim.psiRad >= -0.02 ? 'rgba(245, 158, 11, 0.30)' : 'rgba(129, 140, 248, 0.30)';
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Crisp core needle
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = activeColor;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Tip bead + soft halo
        ctx.beginPath();
        ctx.arc(ex, ey, 7.5, 0, Math.PI * 2);
        ctx.fillStyle =
          anim.psiRad >= -0.02 ? 'rgba(245, 158, 11, 0.24)' : 'rgba(129, 140, 248, 0.24)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = activeColor;
        ctx.fill();
      }

      // Origin anchor dot
      ctx.beginPath();
      ctx.arc(ox, oy, 3, 0, Math.PI * 2);
      ctx.fillStyle = fg;
      ctx.fill();
    };

    if (dMode === 'ANALOG_ABSORPTION') {
      // Elapsed since trial started (starts cleanly at 12 o'clock when running!)
      const activeRunSec = running ? (performance.now() - startTimeRef.current) / 1000 : elapsed;
      const shouldDim = running && dimAfter10 && activeRunSec >= 10;
      const targetAlpha = shouldDim ? 0.22 : 1.0;
      anim.analogAlpha += (targetAlpha - anim.analogAlpha) * (1 - Math.exp(-2.8 * safeDt));

      const cx = width * 0.28;
      const cy = height * 0.53;
      const r = Math.min(width * 0.21, height * 0.37);

      ctx.save();
      ctx.globalAlpha = anim.analogAlpha;

      // Dial ring
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? '#334155' : '#cbd5e1';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // 60 ticks with highlighted 10-second markers
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
        const isTenSec = i % 10 === 0;
        const isFiveSec = i % 5 === 0;
        const len = isTenSec ? 10 : isFiveSec ? 6 : 3.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (r - len), cy + Math.sin(a) * (r - len));
        ctx.lineTo(cx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1));
        ctx.strokeStyle = isTenSec ? '#06b6d4' : isFiveSec ? fg : muted;
        ctx.lineWidth = isTenSec ? 2.0 : isFiveSec ? 1.4 : 0.9;
        ctx.stroke();
      }

      // Smooth 60 FPS sweep hand + phosphor trailing wedge
      const secAngle = ((activeRunSec % 60) / 60) * Math.PI * 2 - Math.PI / 2;
      const trailArc = 0.42;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r - 11, secAngle - trailArc, secAngle);
      ctx.closePath();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(secAngle) * (r - 11), cy + Math.sin(secAngle) * (r - 11));
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();

      ctx.restore();

      // Calm status label above dial
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = shouldDim ? '#f59e0b' : muted;
      ctx.fillText(
        running
          ? shouldDim
            ? 'EYES-CLOSED PHASE · TAP SPACE EVERY 10s'
            : 'ABSORB THE SWEEP (10s) · THEN CLOSE EYES'
          : intuitive
            ? 'SMOOTH SECOND-HAND DRILL (10s LAPS)'
            : 'ANALOG ABSORPTION CLOCK (10s LAPS)',
        12,
        16
      );

      // Right side: Bipolar ψ Horizon
      const ox = width * 0.57;
      const oy = height * 0.56;
      const axisLen = Math.min(width * 0.34, height * 0.40);
      drawBipolarCone(ox, oy, axisLen, true);

      ctx.fillStyle = muted;
      ctx.textAlign = 'left';
      ctx.fillText(
        intuitive ? 'Time Stretched (+)' : 'Expansion (+ψ)',
        ox + 6,
        oy - axisLen * 0.88
      );
      ctx.fillText(
        intuitive ? 'Time Flew (−)' : 'Compression (−ψ)',
        ox + 6,
        oy + axisLen * 0.68
      );
      return;
    }

    // BLIND INTERVAL MODE: Full Bipolar Spacetime Horizon (-55° to +75°)
    const axisLen = Math.min(width * 0.56, height * 0.44);
    const hasSidePanel = width >= 460;
    const ox = hasSidePanel ? Math.max(28, width * 0.10) : Math.max(24, width * 0.14);
    const oy = height * 0.56;

    drawBipolarCone(ox, oy, axisLen, false);

    // Clear horizon & zone labels
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = dark ? 'rgba(251, 191, 36, 0.85)' : '#b45309';
    ctx.fillText(
      intuitive ? '▲ Time Stretched (Felt Slower)' : '▲ Subjective Expansion (+ψ)',
      ox + 8,
      Math.max(30, oy - axisLen * 0.90)
    );

    ctx.fillStyle = dark ? 'rgba(165, 180, 252, 0.85)' : '#4f46e5';
    ctx.fillText(
      intuitive ? '▼ Time Flew By (Felt Faster)' : '▼ Time Compression (−ψ)',
      ox + 8,
      Math.min(height - 10, oy + axisLen * 0.72)
    );

    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText(
      intuitive ? 'Real Clock (1.0×)' : 'Clock Horizon (t_obj · 0°)',
      ox + axisLen,
      oy + 14
    );

    // Right-side architectural callout on wider screens so the plot feels balanced
    if (hasSidePanel) {
      const rx = Math.max(ox + axisLen + 56, width * 0.62);
      const ry = height * 0.46;
      ctx.textAlign = 'left';
      if (running) {
        ctx.fillStyle = '#fbbf24';
        ctx.font = '600 13px Space Grotesk, system-ui, sans-serif';
        ctx.fillText(intuitive ? 'Eyes Closed…' : 'Blind Capture Active', rx, ry - 4);
        ctx.fillStyle = muted;
        ctx.font = '10px JetBrains Mono, monospace';
        ctx.fillText('Tap Spacebar when ready', rx, ry + 14);
        ctx.fillText('Clock intentionally hidden', rx, ry + 29);
      } else if (last) {
        ctx.fillStyle = activeColor;
        ctx.font = '600 22px JetBrains Mono, monospace';
        ctx.fillText(
          intuitive
            ? `${last.ratio.toFixed(2)}×`
            : `${last.psiDeg >= 0 ? '+' : ''}${last.psiDeg.toFixed(1)}°`,
          rx,
          ry
        );
        ctx.fillStyle = fg;
        ctx.font = '500 11px Space Grotesk, system-ui, sans-serif';
        ctx.fillText(
          last.ratio >= 1.04
            ? intuitive
              ? 'Time stretched wider'
              : 'Subjective Expansion'
            : last.ratio <= 0.96
              ? intuitive
                ? 'Clock flew faster'
                : 'Time Compression'
              : 'Aligned with Clock',
          rx,
          ry + 18
        );
        ctx.fillStyle = muted;
        ctx.font = '10px JetBrains Mono, monospace';
        ctx.fillText(
          `${last.objectiveSec.toFixed(1)}s real / ${last.targetSec}s goal · ${intuitive ? 'Calm' : 'Coh'} ${last.meanCoherence}%`,
          rx,
          ry + 35
        );
      } else {
        ctx.fillStyle = muted;
        ctx.font = '500 12px Space Grotesk, system-ui, sans-serif';
        ctx.fillText(
          intuitive ? 'No test logged yet' : 'Awaiting first trial',
          rx,
          ry
        );
        ctx.font = '10px JetBrains Mono, monospace';
        ctx.fillText('Press Start · Close eyes · Tap Space', rx, ry + 17);
      }
    }

    // Top banner + non-metronomic aperiodic drifting aura while blind run is active
    ctx.textAlign = 'left';
    if (running) {
      // Incommensurate golden-ratio sum: strictly aperiodic so it can NEVER cue timing!
      const drift =
        0.5 +
        0.28 * Math.sin(elapsed * 0.41) +
        0.22 * Math.sin(elapsed * 0.663 + 1.3);
      const ax = width - 34;
      const ay = 26;
      ctx.beginPath();
      ctx.arc(ax, ay, 7 + drift * 6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(245, 158, 11, ${(0.18 + drift * 0.24).toFixed(2)})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ax, ay, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fill();

      ctx.fillStyle = '#fbbf24';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(
        intuitive
          ? 'EYES CLOSED · PRESS SPACE WHEN IT FEELS COMPLETE'
          : 'BLIND INTERVAL ACTIVE · PRESS SPACE WHEN READY',
        ox,
        16
      );
    } else {
      ctx.fillStyle = muted;
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(
        intuitive
          ? 'INNER CLOCK HORIZON · ABOVE = TIME STRETCHED · BELOW = TIME FLEW'
          : 'BENTOV SPACETIME AXIS ROTATION · t_subj / t_obj = 1 / cos(ψ)',
        ox,
        16
      );
    }
  }, []);

  // Formatted Intuitive summary strings
  const intuitiveTimeFeel = !latest
    ? 'Ready'
    : latest.ratio >= 1.04
      ? `Stretched ${latest.ratio.toFixed(2)}×`
      : latest.ratio <= 0.96
        ? `Flew ${latest.ratio.toFixed(2)}×`
        : 'Matched Clock';

  const intuitiveAvgDeltaPct =
    avgRatio !== null ? Math.round((avgRatio - 1) * 100) : null;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Inner Clock & Time-Feel Lab' : 'Subjective Time-Dilation & ψ-Angle Lab'}
      subtitle={
        isIntuitive
          ? 'Close your eyes and test whether deep calm stretches your sense of time'
          : 'Bentov Ch. 4 Spacetime Axis Rotation · Blind Interval & Analog Drills'
      }
      icon={<Clock className="w-4 h-4 text-cyan-400" />}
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
          label={isIntuitive ? 'Feel' : 'ψ'}
          value={
            avgPsi !== null
              ? isIntuitive && intuitiveAvgDeltaPct !== null
                ? `${intuitiveAvgDeltaPct >= 0 ? '+' : ''}${intuitiveAvgDeltaPct}%`
                : `${avgPsi >= 0 ? '+' : ''}${avgPsi.toFixed(1)}°`
              : '--'
          }
          accentColor="#22d3ee"
        />
      }
      coachingPrefix={isIntuitive ? 'Inner Clock' : 'Temporal Axis'}
      coachingAccentColor="#22d3ee"
      coachingCue={
        avgPsi !== null
          ? isIntuitive
            ? `Across ${trials.length} trial${trials.length === 1 ? '' : 's'}, your inner clock averaged ${
                intuitiveAvgDeltaPct !== null && intuitiveAvgDeltaPct > 3
                  ? `${intuitiveAvgDeltaPct}% wider (slower-feeling time)`
                  : intuitiveAvgDeltaPct !== null && intuitiveAvgDeltaPct < -3
                    ? `${Math.abs(intuitiveAvgDeltaPct)}% faster-feeling time`
                    : 'right alongside the real clock'
              }. Try comparing a busy baseline trial against a slow-breathing trial.`
            : `Mean subjective axis rotation is ${avgPsi >= 0 ? '+' : ''}${avgPsi.toFixed(1)}° across ${trials.length} trial${trials.length === 1 ? '' : 's'}${
                sessionInsights.cohPsiR !== null
                  ? ` (Coh↔ψ r = ${sessionInsights.cohPsiR >= 0 ? '+' : ''}${sessionInsights.cohPsiR.toFixed(2)})`
                  : ''
              }; deeper calm often rotates subjective time above the clock horizon.`
          : isIntuitive
            ? 'Pick 30s, press Start, close your eyes, and tap Spacebar when it feels done—no counting in your head.'
            : 'Run a 30s blind interval with eyes closed—rely on somatic stillness rather than mental counting to sample true subjective time dilation.'
      }
    >
      <div className="flex flex-col gap-3.5">
        {/* Primary Action Bar: Mode Switcher + Status + Collapsible Audio Drawer + Start/Mark */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center p-1 rounded-lg border ${
                isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
            >
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setDrillMode('BLIND_INTERVAL')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  drillMode === 'BLIND_INTERVAL'
                    ? isDarkMode
                      ? 'bg-slate-800 text-cyan-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-50`}
              >
                {isIntuitive ? 'Eyes-Closed Timer' : 'Blind Interval Test'}
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setDrillMode('ANALOG_ABSORPTION')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  drillMode === 'ANALOG_ABSORPTION'
                    ? isDarkMode
                      ? 'bg-slate-800 text-cyan-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-50`}
              >
                {isIntuitive ? 'Watch-Hand Drill' : 'Analog Second-Hand'}
              </button>
            </div>

            <span
              className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                isDarkMode
                  ? 'bg-slate-900/50 border-slate-800 text-slate-400'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
              title={isIntuitive ? 'How calm your body is right now, saved with each test' : 'Live physiological state sampled automatically during each trial'}
            >
              <span>{isIntuitive ? 'Calm' : 'Coh'} {Math.round(coherenceScore)}%</span>
              {livePurity !== null && (
                <>
                  <span className="opacity-40">·</span>
                  <span>{isIntuitive ? 'Chest echo' : '7Hz'} {livePurity}%</span>
                </>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {drillMode === 'BLIND_INTERVAL' ? (
              <div className="flex items-center gap-1 text-xs font-mono text-slate-400">
                <span className="text-[10px] uppercase tracking-wider">
                  {isIntuitive ? 'Goal:' : 'Target:'}
                </span>
                {([15, 30, 60] as const).map(sec => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setTargetSec(sec)}
                    className={`px-2 py-1 rounded border text-xs tabular-nums transition-colors ${
                      targetSec === sec
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 text-slate-600 hover:text-slate-900'
                    } disabled:opacity-40`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setAnalogDimAfter10s(v => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono transition-colors ${
                  analogDimAfter10s
                    ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300'
                    : isDarkMode
                      ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 text-slate-600'
                } disabled:opacity-40`}
                title={isIntuitive ? 'Gently dims the clock after 10 seconds as a cue to close your eyes' : 'Softly dims the analog dial after 10 seconds to cue eyes-closed 10s interval marking'}
              >
                {analogDimAfter10s ? (isIntuitive ? 'Dims after 10s' : 'Auto-Dim @ 10s') : isIntuitive ? 'Stays bright' : 'Keep Dial Bright'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAudioDrawer(v => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showAudioDrawer || binauralOn
                  ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300'
                  : isDarkMode
                    ? 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white'
                    : 'bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-900'
              }`}
              aria-expanded={showAudioDrawer}
            >
              <SlidersHorizontal size={12} />
              <span>{isIntuitive ? 'Voice & Sound' : 'Audio & Voice'}</span>
            </button>

            {!isRunning ? (
              <button
                type="button"
                onClick={beginTrial}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={13} fill="currentColor" />
                <span>{isIntuitive ? 'Start Test' : 'Start Trial'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={recordMark}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Keyboard size={13} />
                  <span>
                    {drillMode === 'BLIND_INTERVAL'
                      ? isIntuitive
                        ? 'Feels Done (Space)'
                        : 'Mark Elapsed (Space)'
                      : 'Mark 10s Lap (Space)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={stopDrill}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-medium"
                >
                  <Square size={11} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Audio & Voice Controls Drawer */}
        {showAudioDrawer && (
          <div
            className={`p-3 rounded-lg border flex flex-col gap-2 ${
              isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <SensoryCueControls
              isDarkMode={isDarkMode}
              onToggleBinaural={toggleBinaural}
              binauralActive={binauralOn}
              binauralLabel={isIntuitive ? (binauralOn ? 'Calm tone on' : 'Calm tone') : binauralOn ? '7.1 Hz Theta Bed On' : '7.1 Hz Theta Bed'}
            />
            {!isIntuitive && (
              <p className="text-[10px] font-mono text-slate-400">
                Note: For pure unassisted psychophysics, keep the binaural bed off during blind trials so rhythmic beats do not act as a subconscious pacer.
              </p>
            )}
          </div>
        )}

        {/* Instant Plain-English Latest Trial Interpretation Banner */}
        {latest && !isRunning && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
              latest.ratio >= 1.04
                ? isDarkMode
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
                : latest.ratio <= 0.96
                  ? isDarkMode
                    ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200'
                    : 'bg-indigo-50 border-indigo-200 text-indigo-900'
                  : isDarkMode
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <Sparkles size={13} className="shrink-0 opacity-80" />
            <span>{describeTrialPlain(latest, isIntuitive)}</span>
          </div>
        )}

        {/* Superfluid 60 FPS Bipolar Spacetime Canvas Stage */}
        <EyesClosedPulseFrame
          intensity={isRunning ? 0.65 : latest ? Math.min(1, Math.abs(latest.psiDeg) / 60) : 0.14}
          accentHex="#06b6d4"
          active={isRunning}
          isDarkMode={isDarkMode}
        >
          <div className={`w-full h-64 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={handleDraw}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Picture of whether time felt stretched or rushed' : 'Bipolar subjective time-dilation horizon plot'}
            />
          </div>
        </EyesClosedPulseFrame>

        {/* Lens-Adaptive Readouts: 3 clean tiles in Intuitive, 4 precision tiles with tooltips in Empirical/Frontier */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricReadout
              label="Time Feel"
              value={intuitiveTimeFeel}
              sublabel={
                latest
                  ? latest.ratio >= 1.04
                    ? 'Felt wider / slower inside'
                    : latest.ratio <= 0.96
                      ? 'Clock moved faster than you felt'
                      : 'Inner clock matched real time'
                  : 'Run your first eyes-closed test'
              }
              accentColor={
                latest && latest.ratio >= 1.04
                  ? '#f59e0b'
                  : latest && latest.ratio <= 0.96
                    ? '#818cf8'
                    : '#06b6d4'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Real Clock"
              value={latest ? latest.objectiveSec.toFixed(1) : '--'}
              unit="s"
              sublabel={latest ? `vs ${latest.targetSec}s goal` : 'Hidden while eyes are closed'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Your Average"
              value={
                intuitiveAvgDeltaPct !== null
                  ? `${intuitiveAvgDeltaPct >= 0 ? '+' : ''}${intuitiveAvgDeltaPct}`
                  : '--'
              }
              unit="%"
              sublabel={
                trials.length > 0
                  ? `Across ${trials.length} saved trial${trials.length === 1 ? '' : 's'}`
                  : 'No trials yet'
              }
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <MetricReadout
              label="Latest ψ-Angle"
              value={latest ? `${latest.psiDeg > 0 ? '+' : ''}${latest.psiDeg.toFixed(1)}` : '--'}
              unit="°"
              tooltip="Bentov spacetime axis rotation angle ψ = ±arccos(min(1, t_obj / t_subj)). Positive (+ψ) = subjective expansion; negative (−ψ) = time compression."
              sublabel={
                latest
                  ? latest.ratio >= 1.04
                    ? 'Subjective Expansion'
                    : latest.ratio <= 0.96
                      ? 'Time Compression'
                      : 'Aligned with Clock'
                  : 'No trial yet'
              }
              accentColor={
                latest && latest.ratio >= 1.04
                  ? '#f59e0b'
                  : latest && latest.ratio <= 0.96
                    ? '#818cf8'
                    : '#06b6d4'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Dilation Ratio"
              value={latest ? latest.ratio.toFixed(2) : '--'}
              unit="×"
              tooltip="Ratio of perceived duration (target) to actual stopwatch duration (t_target / t_objective). Values > 1.0× indicate time felt wider/slower internally."
              sublabel="t_subj / t_obj"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Objective Span"
              value={latest ? latest.objectiveSec.toFixed(1) : '--'}
              unit="s"
              tooltip="Exact stopwatch time elapsed before you tapped Spacebar. Kept hidden during blind runs to preserve psychophysical validity."
              sublabel={latest ? `Target ${latest.targetSec}s` : 'Hidden during run'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Session Mean ψ"
              value={avgPsi !== null ? `${avgPsi >= 0 ? '+' : ''}${avgPsi.toFixed(1)}` : '--'}
              unit="°"
              tooltip="Mean rotation angle across your saved trials, paired with the Pearson correlation (r) between live HRV coherence and ψ once 3+ trials exist."
              sublabel={
                sessionInsights.cohPsiR !== null
                  ? `${trials.length} trials · r=${sessionInsights.cohPsiR >= 0 ? '+' : ''}${sessionInsights.cohPsiR.toFixed(2)}`
                  : `${trials.length} trial${trials.length === 1 ? '' : 's'} logged`
              }
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Calm vs. Baseline Comparison Strip (appears once both calm & baseline trials exist) */}
        {sessionInsights.deltaPsi !== null &&
          sessionInsights.calmMeanPsi !== null &&
          sessionInsights.baseMeanPsi !== null && (
            <div
              className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                isDarkMode
                  ? 'bg-slate-900/50 border-slate-800/80 text-slate-300'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {isIntuitive ? (
                <span>
                  <strong className="text-cyan-400 font-medium">Calm vs. Busy Comparison:</strong>{' '}
                  During calmer runs (≥65% calm), time felt{' '}
                  <strong className="text-amber-400">
                    {sessionInsights.deltaPsi >= 3
                      ? 'noticeably wider'
                      : sessionInsights.deltaPsi <= -3
                        ? 'slightly faster'
                        : 'about the same'}
                  </strong>{' '}
                  compared to busier baseline runs ({sessionInsights.calmCount} calm /{' '}
                  {sessionInsights.baseCount} baseline).
                </span>
              ) : (
                <>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    Coh ≥ {CALM_COHERENCE_THRESHOLD}% vs Baseline
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                    <span className="text-amber-400">
                      Calm ({sessionInsights.calmCount}): {sessionInsights.calmMeanPsi >= 0 ? '+' : ''}
                      {sessionInsights.calmMeanPsi.toFixed(1)}°
                    </span>
                    <span className="text-slate-400">
                      Base ({sessionInsights.baseCount}): {sessionInsights.baseMeanPsi >= 0 ? '+' : ''}
                      {sessionInsights.baseMeanPsi.toFixed(1)}°
                    </span>
                    <span className="text-cyan-400 font-semibold">
                      Δψ {sessionInsights.deltaPsi >= 0 ? '+' : ''}
                      {sessionInsights.deltaPsi.toFixed(1)}°
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

        {/* Persisted Trial Log Table */}
        {trials.length > 0 && (
          <div
            className={`rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/40 text-[10px] font-mono text-slate-400">
              <span>
                {isIntuitive
                  ? `Saved Tests (${trials.length})`
                  : `Saved Interval Trials (${trials.length})`}
              </span>
              <div className="flex items-center gap-3">
                {!isIntuitive && (
                  <button
                    type="button"
                    onClick={exportTrialsCsv}
                    className="inline-flex items-center gap-1 hover:text-cyan-300 transition-colors"
                  >
                    <Download size={11} /> Export CSV
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTrials([])}
                  className="inline-flex items-center gap-1 hover:text-slate-200 transition-colors"
                >
                  <RotateCcw size={11} /> Clear
                </button>
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto overflow-x-auto divide-y divide-slate-800/40">
              {trials.slice(0, 10).map((t, i) =>
                isIntuitive ? (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs tabular-nums"
                  >
                    <span className="text-slate-400 font-mono text-[10px]">
                      #{trials.length - i}
                    </span>
                    <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                      {t.targetSec}s goal → <strong>{t.objectiveSec.toFixed(1)}s</strong> real
                    </span>
                    <span
                      className={`font-medium ${
                        t.ratio >= 1.04
                          ? 'text-amber-400'
                          : t.ratio <= 0.96
                            ? 'text-indigo-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {t.ratio >= 1.04
                        ? `Stretched ${t.ratio.toFixed(2)}×`
                        : t.ratio <= 0.96
                          ? `Flew ${t.ratio.toFixed(2)}×`
                          : 'On Clock'}
                    </span>
                    <span className="text-cyan-400 font-mono text-[10px]">
                      Calm {t.meanCoherence}%
                    </span>
                  </div>
                ) : (
                  <div
                    key={t.id}
                    className="grid grid-cols-6 gap-2 px-3 py-1.5 text-xs font-mono tabular-nums min-w-[420px]"
                  >
                    <span className="text-slate-400">#{trials.length - i}</span>
                    <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                      {t.objectiveSec.toFixed(1)}s / {t.targetSec}s
                    </span>
                    <span className="text-slate-300">{t.ratio.toFixed(2)}×</span>
                    <span className={t.psiDeg >= 0 ? 'text-amber-400' : 'text-indigo-400'}>
                      ψ {t.psiDeg >= 0 ? '+' : ''}
                      {t.psiDeg.toFixed(1)}°
                    </span>
                    <span className="text-cyan-400">Coh {t.meanCoherence}%</span>
                    <span className="text-slate-400 text-right">7Hz {t.meanPurity}%</span>
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {/* Intra-Beat Cardiac-Phase Timing Mode (ec-Systole vs ec-Diastole + Live IBI) */}
        {(() => {
          const liveIbiMs = bpm > 25 ? Math.round(60000 / bpm) : 0;
          const sys = phaseTrials.filter(t => t.phase === 'SYSTOLE');
          const dia = phaseTrials.filter(t => t.phase === 'DIASTOLE');
          const sysMean = sys.length ? sys.reduce((s, t) => s + t.ratio, 0) / sys.length : null;
          const diaMean = dia.length ? dia.reduce((s, t) => s + t.ratio, 0) / dia.length : null;
          return (
            <div
              className={`rounded-xl border p-3.5 space-y-2.5 ${
                isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    Intra-Beat Cardiac-Phase Timing (ec-Systole R+180–320 ms vs. ec-Diastole)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Tap once to start a 1.0 s estimate and tap again when 1 second feels complete. Onset is auto-tagged to live cardiac phase &amp; instantaneous IBI.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCardiacPhaseTap}
                    className={`px-3 py-1.5 rounded-md text-xs font-mono font-semibold border transition-colors ${
                      phaseTrialActive
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                        : 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300 hover:bg-cyan-500/25'
                    }`}
                  >
                    {phaseTrialActive ? 'Tap at 1.0 s' : 'Start 1.0 s Cardiac-Phase Trial'}
                  </button>
                  {phaseTrials.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPhaseTrials([])}
                      className="text-[11px] font-mono text-slate-500 hover:text-slate-300"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">Instantaneous IBI</div>
                  <div className="font-semibold text-slate-200">{liveIbiMs > 0 ? `${liveIbiMs} ms` : '—'}</div>
                </div>
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">ec-Systole Ratio (n={sys.length})</div>
                  <div className="font-semibold text-rose-400">{sysMean !== null ? `${sysMean.toFixed(2)}×` : '—'}</div>
                </div>
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">ec-Diastole Ratio (n={dia.length})</div>
                  <div className="font-semibold text-cyan-400">{diaMean !== null ? `${diaMean.toFixed(2)}×` : '—'}</div>
                </div>
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">Systole − Diastole Δ</div>
                  <div className="font-semibold text-amber-400">
                    {sysMean !== null && diaMean !== null
                      ? `${sysMean - diaMean >= 0 ? '+' : ''}${(sysMean - diaMean).toFixed(2)}×`
                      : 'Need both'}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        <DualLensPanel
          classicalTitle="Internal Clock Psychophysics & Autonomic Time Perception"
          classicalBody="Blind interval production measures how accurately your internal pacemaker estimates objective clock durations (15s / 30s / 60s) without visual counters. Heartbeat salience, parasympathetic vagal tone, and meditative absorption reproducibly shift subjective duration perception."
          classicalFormula="Ratio = t_target / t_objective · ψ = ±arccos(min(1, t_obj / t_subj))"
          frontierTitle="Bentov Ch. 4 Subjective Spacetime Axis Rotation"
          frontierBody="In Stalking the Wild Pendulum (Ch. 4), Bentov modeled altered time perception as a geometric rotation of the subjective time vector by angle ψ away from the objective clock axis (t_subj / t_obj = 1 / cos ψ). Comparing ψ across baseline and high-coherence trials lets you test whether deeper stillness rotates subjective time above the clock horizon."
          frontierCitation="Bentov (1977) Ch. 4 Figs. 24–25 · Craig (2009) Interoceptive Time Perception"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
