import React, { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import {
  Radio,
  Sliders,
  Square,
  Play,
  RotateCcw,
  CheckCircle2,
  Volume2,
  VolumeX,
  Bell,
  BellOff,
  History,
  Trash2,
  Download,
  AlertTriangle,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import {
  useResonanceScan,
  RESONANCE_STEPS,
  PROTOCOL_PRESETS,
  ProtocolPreset,
  StepResult,
  settleMsFor
} from '../../hooks/useResonanceScan';
import { QUALITY_THRESHOLD } from '../../services/resonanceAnalysis';
import {
  ResonanceSweepRecord,
  appendResonanceSweep,
  buildResonanceCsv,
  clearResonanceSweeps,
  deleteResonanceSweep,
  downloadText,
  loadResonanceSweeps,
  subscribeResonanceSweeps
} from '../../services/resonanceHistory';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { audioArbiter } from '../../services/audioArbiter';
import { BellType, DiagnosticsMetrics, NoiseColor } from '../../types';
import { SpectrumFluid, traceMonotoneSpline } from '../../services/superfluidSpectrum';

interface Props {
  bpm: number;
  rrIntervals: number[];
  diagnostics?: DiagnosticsMetrics;
  /** exhaleRatio: fraction of the cycle spent exhaling (0.5 = even, 0.6 = longer exhale). */
  onLockFrequency: (freq: number, exhaleRatio?: number) => void;
  audioConfig: {
    waveVolume: number;
    toneVolume?: number;
    chimeVolume: number;
    inhalePitch: number;
    exhalePitch: number;
    noiseType: NoiseColor;
    bellType: BellType;
  };
  setAudioConfig: React.Dispatch<React.SetStateAction<any>>;
  audioEnabled: boolean;
  toggleAudio: () => void;
  playChime: (pitch: number) => void;
  playOceanWave: (direction: 'In' | 'Out', duration: number) => void;
  mode: any;
  theme: any;
  isDarkMode: boolean;
  id: string;
  index: number;
  isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

const PREFS_KEY = 'heart_resonance_prefs_v1';
interface Prefs {
  presetId: ProtocolPreset['id'];
  refine: boolean;
  cuesMuted: boolean;
  chimeOn: boolean;
  exhaleRatio: 0.5 | 0.6;
}
const DEFAULT_PREFS: Prefs = { presetId: 'standard', refine: true, cuesMuted: false, chimeOn: false, exhaleRatio: 0.5 };

const loadPrefs = (): Prefs => {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
};

const fmtMin = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
};

export const ResonanceTunerModule: React.FC<Props> = ({
  bpm,
  rrIntervals,
  diagnostics,
  onLockFrequency,
  audioConfig,
  setAudioConfig,
  audioEnabled,
  toggleAudio,
  playChime,
  playOceanWave,
  mode,
  isDarkMode,
  id,
  index,
  isMinimized,
  onToggleMinimize,
  onDragStart,
  onDragOver,
  onDrop,
  onOpenInfo,
  onTogglePower,
  isPowered = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const intuitive = globalLens === 'INTUITIVE';
  const frontier = globalLens === 'FRONTIER';

  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const updatePrefs = (patch: Partial<Prefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });

  const preset = PROTOCOL_PRESETS.find((p) => p.id === prefs.presetId) || PROTOCOL_PRESETS[1];
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [lockedBanner, setLockedBanner] = useState<string | null>(null);
  const [history, setHistory] = useState<ResonanceSweepRecord[]>(loadResonanceSweeps);

  useEffect(() => subscribeResonanceSweeps(setHistory), []);

  const scan = useResonanceScan(rrIntervals, { stepSec: preset.stepSec, refine: prefs.refine });
  const {
    status,
    currentFreq,
    currentPass,
    isRetry,
    elapsedSec,
    stepSec,
    settling,
    stepNumber,
    plannedSteps,
    results,
    outcome,
    liveAnalysis,
    startScan,
    stopScan,
    beatsRef,
    stepStartRef
  } = scan;

  // Refs read by rAF canvases (no React re-render per frame).
  const statusRef = useRef(status);
  statusRef.current = status;
  const freqRef = useRef(currentFreq);
  freqRef.current = currentFreq;
  const resultsRef = useRef(results);
  resultsRef.current = results;
  const outcomeRef = useRef(outcome);
  outcomeRef.current = outcome;
  const stepSecRef = useRef(stepSec);
  stepSecRef.current = stepSec;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;

  const [curveGliding, setCurveGliding] = useState(false);
  const curveGlidingRef = useRef(false);
  curveGlidingRef.current = curveGliding;
  useEffect(() => {
    if (results.length === 0 && status === 'IDLE') {
      setCurveGliding(false);
      return;
    }
    setCurveGliding(true);
    const t = window.setTimeout(() => setCurveGliding(false), 1500);
    return () => window.clearTimeout(t);
  }, [results.length, status]);

  const curveFluidRef = useRef({
    scores: new SpectrumFluid({ omega: 5.5, floor: 0 }),
    grid: new Float32Array(0),
    target: new Float32Array(0),
    xs: new Float32Array(0),
    ys: new Float32Array(0)
  });

  // ---- Audio arbitration ----------------------------------------------------
  useEffect(() => {
    const unregister = audioArbiter.register('resonance_tuner', 'PACER', () => {
      stopScan();
    });
    return () => {
      unregister();
      audioArbiter.release('resonance_tuner');
    };
  }, [stopScan]);

  const handleStart = () => {
    audioArbiter.claim('resonance_tuner', 'PACER');
    setLockedBanner(null);
    startScan();
  };

  const handleStop = () => {
    stopScan();
    audioArbiter.release('resonance_tuner');
  };

  // Soft breath cues: ocean wave each half-cycle; chime only when opted in.
  useEffect(() => {
    if (status !== 'SCANNING' || !audioEnabled || !isPowered || prefs.cuesMuted) return;
    const halfMs = (60 / currentFreq / 2) * 1000;
    const origin = stepStartRef.current;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const t = performance.now() - origin;
      const idx = Math.floor(t / halfMs);
      const isInhale = idx % 2 === 0;
      if (prefs.chimeOn) playChime(isInhale ? audioConfig.inhalePitch : audioConfig.exhalePitch);
      playOceanWave(isInhale ? 'In' : 'Out', halfMs / 1000);
      timer = setTimeout(schedule, (idx + 1) * halfMs - t + 5);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [
    status,
    currentFreq,
    stepNumber,
    audioEnabled,
    isPowered,
    prefs.cuesMuted,
    prefs.chimeOn,
    audioConfig.inhalePitch,
    audioConfig.exhalePitch,
    playChime,
    playOceanWave,
    stepStartRef
  ]);

  // ---- Persist completed sweeps --------------------------------------------
  const savedRunRef = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'COMPLETE' || !outcome) return;
    const key = `${stepNumber}_${outcome.best}_${results.length}`;
    if (savedRunRef.current === key) return;
    savedRunRef.current = key;
    audioArbiter.release('resonance_tuner');
    const valid = results.filter((r) => r.valid);
    const meanHr = valid.length ? valid.reduce((a, r) => a + r.analysis.meanHr, 0) / valid.length : bpm;
    const bestStep = results.find((r) => r.frequency === outcome.best);
    appendResonanceSweep({
      protocol: preset.id,
      stepSec,
      bestFreq: outcome.best,
      refinedFreq: outcome.refined,
      confidence: outcome.confidence,
      meanHr,
      steps: results.map((r) => ({
        frequency: r.frequency,
        pass: r.pass,
        rsaAmplitude: r.analysis.rsaAmplitude,
        lfPower: r.analysis.lfPower,
        phaseDeg: r.analysis.phaseDeg,
        rmssd: r.analysis.rmssd,
        quality: r.analysis.quality,
        score: r.score,
        valid: r.valid
      }))
    });
    try {
      appendCoherenceSession({
        bpm: Math.round(meanHr),
        rmssd: Math.round(bestStep?.analysis.rmssd || 0),
        coherenceScore: Math.round((bestStep?.score || 0) * 100),
        syntropyIndex: Math.round(outcome.confidence * 100),
        breathCadenceBpm: outcome.refined,
        tag: 'Breathwork',
        captureMode: 'auto',
        note: `Resonance sweep · peak ${outcome.best.toFixed(2)} BPM (refined ${outcome.refined.toFixed(2)}) · confidence ${Math.round(outcome.confidence * 100)}%`
      });
    } catch {
      /* memory ledger optional */
    }
  }, [status, outcome, results, stepNumber, preset.id, stepSec, bpm]);

  // ---- Canvas: breathing guide ---------------------------------------------
  const plainRef = useRef(intuitive);
  plainRef.current = intuitive;
  const drawPacer = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    const pl = plainRef.current;
    ctx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const maxR = Math.min(width, height) * 0.36;
    const minR = maxR * 0.32;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.12)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const st = statusRef.current;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (st === 'SCANNING') {
      const freq = freqRef.current;
      const cycleMs = (60 / freq) * 1000;
      const t = performance.now() - stepStartRef.current;
      const tInCycle = (((t % cycleMs) + cycleMs) % cycleMs) / cycleMs;
      const isInhale = tInCycle < 0.5;
      const pp = isInhale ? tInCycle * 2 : (tInCycle - 0.5) * 2;
      const smooth = 0.5 - 0.5 * Math.cos(pp * Math.PI);
      const scale = isInhale ? smooth : 1 - smooth;
      const r = minR + scale * (maxR - minR);
      const accent = isInhale ? '#ec4899' : '#10b981';

      const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      grad.addColorStop(0, `${accent}44`);
      grad.addColorStop(1, `${accent}0d`);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Step progress ring (slow, continuous)
      const prog = Math.min(1, t / (stepSecRef.current * 1000));
      ctx.beginPath();
      ctx.arc(cx, cy, maxR + 6, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      ctx.strokeStyle = dark ? 'rgba(236,72,153,0.5)' : 'rgba(219,39,119,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
      ctx.font = '600 20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`${freq.toFixed(2).replace(/0$/, '')}${pl ? '/min' : ' BPM'}`, cx, cy - 8);
      ctx.fillStyle = accent;
      ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(isInhale ? (pl ? 'BREATHE IN' : 'INHALE') : pl ? 'BREATHE OUT' : 'EXHALE', cx, cy + 13);
    } else {
      const out = outcomeRef.current;
      const dimText = dark ? '#94a3b8' : '#64748b';
      if (st === 'COMPLETE' && out) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(16,185,129,0.12)';
        ctx.fill();
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
        ctx.font = '600 22px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillText(`${out.refined.toFixed(2)}${pl ? '/min' : ' BPM'}`, cx, cy - 8);
        ctx.fillStyle = '#10b981';
        ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillText(pl ? `${(60 / out.refined).toFixed(1)}s PER BREATH` : `${(60 / out.refined).toFixed(1)}s CYCLE`, cx, cy + 14);
      } else if (st === 'NO_SIGNAL') {
        ctx.fillStyle = '#f59e0b';
        ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText('Not enough clean beats', cx, cy - 6);
        ctx.fillStyle = dimText;
        ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(pl ? 'Check the strap is snug and try again' : 'Check strap contact and retry', cx, cy + 12);
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * 0.52, 0, Math.PI * 2);
        ctx.strokeStyle = dark ? 'rgba(236,72,153,0.4)' : 'rgba(219,39,119,0.4)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = dimText;
        ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillText(pl ? '7 → 4.5 breaths/min' : '7.0 → 4.5 BPM', cx, cy - 6);
        ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(pl ? `tries ${RESONANCE_STEPS.length} paces` : `${RESONANCE_STEPS.length}-step sweep`, cx, cy + 12);
      }
    }
  }, [stepStartRef]);

  // ---- Canvas: live HR vs breath trace (45 s window, slow scroll) ----------
  const drawTrace = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const dark = isDarkModeRef.current;
      ctx.clearRect(0, 0, width, height);
      const now = performance.now();
      const windowMs = 45000;
      const beats = beatsRef.current.filter((b) => b.t >= now - windowMs && b.rr > 300 && b.rr < 2000);
      const padT = 6;
      const padB = 6;
      const h = height - padT - padB;
      const xOf = (t: number) => ((t - (now - windowMs)) / windowMs) * width;

      // Target breath wave (lung volume) while scanning
      if (statusRef.current === 'SCANNING') {
        const periodMs = (60 / freqRef.current) * 1000;
        const origin = stepStartRef.current;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 3) {
          const t = now - windowMs + (x / width) * windowMs;
          const lung = t < origin ? 0.5 : (1 - Math.cos((2 * Math.PI * (t - origin)) / periodMs)) / 2;
          const y = padT + h - lung * h;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = dark ? 'rgba(236,72,153,0.35)' : 'rgba(219,39,119,0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      if (beats.length < 2) {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Waiting for beats…', width / 2, height / 2);
        return;
      }
      const hrs = beats.map((b) => 60000 / b.rr);
      let lo = Math.min(...hrs);
      let hi = Math.max(...hrs);
      if (hi - lo < 8) {
        const mid = (hi + lo) / 2;
        lo = mid - 4;
        hi = mid + 4;
      }
      ctx.beginPath();
      beats.forEach((b, i) => {
        const x = xOf(b.t);
        const y = padT + h - ((hrs[i] - lo) / (hi - lo)) * h;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = dark ? '#38bdf8' : '#0284c7';
      ctx.lineWidth = 1.75;
      ctx.stroke();

      ctx.fillStyle = dark ? '#64748b' : '#64748b';
      ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${hi.toFixed(0)}`, 4, padT);
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${lo.toFixed(0)}${plainRef.current ? ' beats/min' : ' BPM'}`, 4, height - padB);
    },
    [beatsRef, stepStartRef]
  );

  // ---- Canvas: resonance curve (superfluid monotone spline) ---------------
  const drawCurve = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    const fl = curveFluidRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 30;
    const padR = 12;
    const padT = 16;
    const padB = 24;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);
    const baseY = padT + plotH;
    const fMin = 4.25;
    const fMax = 7.25;
    const xOf = (f: number) => padL + ((fMax - f) / (fMax - fMin)) * plotW; // high → low, left → right
    const yOf = (s: number) => baseY - Math.min(1, Math.max(0, s)) * plotH;

    // Grid
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.1)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const y = yOf(i / 4);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(`${i * 25}`, padL - 5, y);
    }

    const recorded = resultsRef.current;
    const best = new Map<number, StepResult>();
    recorded.forEach((r) => {
      const ex = best.get(r.frequency);
      if (!ex || r.score > ex.score) best.set(r.frequency, r);
    });
    const freqs = Array.from(new Set([...RESONANCE_STEPS, ...recorded.map((r) => r.frequency)])).sort((a, b) => b - a);
    const st = statusRef.current;
    const out = outcomeRef.current;

    // Step fluid scores on an ascending grid (fMax - f matches left→right x-order)
    const nFreqs = freqs.length;
    if (recorded.length === 0) {
      fl.scores.reset();
    } else if (nFreqs >= 2) {
      if (fl.grid.length < nFreqs) {
        fl.grid = new Float32Array(nFreqs);
        fl.target = new Float32Array(nFreqs);
        fl.xs = new Float32Array(nFreqs);
        fl.ys = new Float32Array(nFreqs);
      }
      for (let i = 0; i < nFreqs; i++) {
        fl.grid[i] = fMax - freqs[i];
        const r = best.get(freqs[i]);
        fl.target[i] = r && r.valid ? r.score : 0;
      }
      const gridView = fl.grid.subarray(0, nFreqs);
      const targetView = fl.target.subarray(0, nFreqs);
      if (st === 'SCANNING' || curveGlidingRef.current) {
        fl.scores.step(gridView, targetView, dt);
      } else {
        fl.scores.snap(gridView, targetView);
      }
    }

    // Confidence band around the refined peak
    if (st === 'COMPLETE' && out) {
      const half = 0.15 + (1 - out.confidence) * 0.5;
      const x0 = xOf(Math.min(fMax, out.refined + half));
      const x1 = xOf(Math.max(fMin, out.refined - half));
      ctx.fillStyle = 'rgba(16,185,129,0.10)';
      ctx.fillRect(x0, padT, x1 - x0, plotH);
      ctx.strokeStyle = 'rgba(16,185,129,0.7)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xOf(out.refined), padT);
      ctx.lineTo(xOf(out.refined), baseY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const barW = Math.min(18, plotW / 16);
    const useFluid = fl.scores.values.length === nFreqs;
    let ptCount = 0;
    freqs.forEach((f, idx) => {
      const x = xOf(f);
      const r = best.get(f);
      const isLive = st === 'SCANNING' && freqRef.current === f;
      const isBest = st === 'COMPLETE' && out?.best === f;
      if (r) {
        if (r.valid) {
          const score = useFluid ? fl.scores.values[idx] : r.score;
          const y = yOf(score);
          ctx.fillStyle = isBest ? 'rgba(16,185,129,0.28)' : r.pass === 'refine' ? 'rgba(168,85,247,0.20)' : 'rgba(6,182,212,0.18)';
          ctx.fillRect(x - barW / 2, y, barW, baseY - y);
          ctx.strokeStyle = isBest ? '#10b981' : r.pass === 'refine' ? '#a855f7' : '#06b6d4';
          ctx.lineWidth = 1.25;
          ctx.strokeRect(x - barW / 2, y, barW, baseY - y);
          fl.xs[ptCount] = x;
          fl.ys[ptCount] = y;
          ptCount++;
        } else {
          ctx.strokeStyle = '#f59e0b';
          ctx.setLineDash([2, 2]);
          ctx.strokeRect(x - barW / 2, baseY - 10, barW, 10);
          ctx.setLineDash([]);
        }
      } else if (isLive) {
        ctx.strokeStyle = '#ec4899';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - barW / 2, baseY - 6, barW, 6);
      } else {
        ctx.fillStyle = dark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.06)';
        ctx.fillRect(x - barW / 2, baseY - 3, barW, 3);
      }
      if (RESONANCE_STEPS.includes(f) || r) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = isBest ? '#10b981' : isLive ? '#ec4899' : dark ? '#94a3b8' : '#475569';
        ctx.font = `${isBest || isLive ? '700' : '500'} 9px "IBM Plex Mono", ui-monospace, monospace`;
        if (RESONANCE_STEPS.includes(f)) ctx.fillText(f.toFixed(1), x, baseY + 6);
      }
    });

    // Zero-overshoot monotone cubic spline through valid steps with translucent fill & crest glow
    if (ptCount >= 2) {
      const crestColor = st === 'COMPLETE' ? '#10b981' : dark ? '#38bdf8' : '#0284c7';
      const grad = ctx.createLinearGradient(0, padT, 0, baseY);
      grad.addColorStop(0, `${crestColor}${dark ? '34' : '24'}`);
      grad.addColorStop(0.75, `${crestColor}${dark ? '10' : '0a'}`);
      grad.addColorStop(1, `${crestColor}02`);
      ctx.beginPath();
      ctx.moveTo(fl.xs[0], baseY);
      traceMonotoneSpline(ctx, fl.xs, fl.ys, ptCount, true);
      ctx.lineTo(fl.xs[ptCount - 1], baseY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, ptCount);
      ctx.strokeStyle = crestColor;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = dark ? 0.18 : 0.11;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.15;
      ctx.stroke();
      ctx.restore();

      for (let i = 0; i < ptCount; i++) {
        ctx.beginPath();
        ctx.arc(fl.xs[i], fl.ys[i], 3, 0, Math.PI * 2);
        ctx.fillStyle = crestColor;
        ctx.fill();
        ctx.strokeStyle = dark ? '#020617' : '#f8fafc';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }
  }, []);

  // ---- Canvas: peak-frequency trend across past sweeps ---------------------
  const historyRef = useRef(history);
  historyRef.current = history;
  const drawTrend = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    ctx.clearRect(0, 0, width, height);
    const recs = [...historyRef.current].reverse().slice(-30);
    const pad = 8;
    const yOf = (f: number) => pad + ((7.25 - f) / 3) * (height - pad * 2);
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.1)';
    [7, 6, 5].forEach((f) => {
      ctx.beginPath();
      ctx.moveTo(24, yOf(f));
      ctx.lineTo(width - pad, yOf(f));
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.toFixed(0), 18, yOf(f));
    });
    if (!recs.length) return;
    const xOf = (i: number) => (recs.length === 1 ? width / 2 : 24 + (i / (recs.length - 1)) * (width - 24 - pad));
    ctx.beginPath();
    recs.forEach((r, i) => (i ? ctx.lineTo(xOf(i), yOf(r.refinedFreq)) : ctx.moveTo(xOf(i), yOf(r.refinedFreq))));
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    recs.forEach((r, i) => {
      ctx.beginPath();
      ctx.arc(xOf(i), yOf(r.refinedFreq), 2.5 + r.confidence * 1.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(16,185,129,${0.35 + r.confidence * 0.6})`;
      ctx.fill();
    });
  }, []);

  // ---- Derived display ------------------------------------------------------
  const bestResult = outcome ? results.find((r) => r.frequency === outcome.best) : undefined;
  const shown = status === 'SCANNING' ? liveAnalysis : bestResult?.analysis ?? null;
  const totalSec = useMemo(
    () => RESONANCE_STEPS.length * preset.stepSec + (prefs.refine ? 2 * preset.stepSec : 0),
    [preset.stepSec, prefs.refine]
  );
  const remainingInStep = Math.max(0, stepSec - elapsedSec);
  const settleLeft = Math.max(0, settleMsFor(stepSec) / 1000 - elapsedSec);

  const lockLabel = (f: number) =>
    intuitive
      ? `${f.toFixed(2)} breaths/min · ${prefs.exhaleRatio === 0.5 ? 'even' : 'long out-breath'}`
      : `${f.toFixed(2)} BPM · ${prefs.exhaleRatio === 0.5 ? '50/50' : '40/60'}`;
  const handleApply = () => {
    if (!outcome) return;
    onLockFrequency(outcome.refined, prefs.exhaleRatio);
    setLockedBanner(lockLabel(outcome.refined));
  };

  const statusText = (() => {
    if (status === 'SCANNING') {
      const passLabel = currentPass === 'refine' ? (intuitive ? 'fine-tune' : 'refine') : isRetry ? (intuitive ? 'trying again' : 'retry') : '';
      return `${intuitive ? 'Pace' : 'Step'} ${stepNumber}/${plannedSteps}${passLabel ? ` · ${passLabel}` : ''} · ${
        settling ? (intuitive ? `settling in ${Math.ceil(settleLeft)}s` : `settle ${Math.ceil(settleLeft)}s`) : `${Math.ceil(remainingInStep)}s left`
      }`;
    }
    if (status === 'COMPLETE' && outcome)
      return intuitive ? `Your best pace: ${outcome.refined.toFixed(2)} breaths/min` : `Peak ${outcome.refined.toFixed(2)} BPM · conf ${Math.round(outcome.confidence * 100)}%`;
    if (status === 'NO_SIGNAL') return intuitive ? 'Signal too noisy — try again' : 'No valid steps (quality gate)';
    return intuitive ? 'Ready' : 'Idle';
  })();

  const coaching = (() => {
    if (status !== 'SCANNING') return null;
    if (settling)
      return intuitive
        ? 'Ease into the new pace. Measuring starts after a few breaths.'
        : frontier
          ? 'Transient phase: baroreflex loop re-entraining to the new drive frequency.'
          : 'Settle window: beats discarded while the cardiorespiratory loop adapts.';
    if (shown && shown.quality < QUALITY_THRESHOLD)
      return intuitive ? 'Signal is patchy — stay still and check the strap.' : `Low signal quality (${Math.round(shown.quality * 100)}%). Step will be re-queued if it stays below ${Math.round(QUALITY_THRESHOLD * 100)}%.`;
    return intuitive
      ? 'Breathe smoothly with the circle. Relaxed belly, no forcing.'
      : frontier
        ? 'Watch the blue heart trace line up with the pink breath wave — that alignment is the resonance lock.'
        : 'Recording: per-breath ΔHR, LF power and HR–breath phase.';
  })();

  const exportJson = () => downloadText(`resonance-sweeps-${Date.now()}.json`, JSON.stringify(history, null, 2), 'application/json');
  const exportCsv = () => downloadText(`resonance-sweeps-${Date.now()}.csv`, buildResonanceCsv(history), 'text/csv');

  const seg = (active: boolean) =>
    `px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
      active ? (isDarkMode ? 'bg-slate-800 text-pink-300' : 'bg-white text-slate-900 shadow-sm') : 'text-slate-400 hover:text-slate-200'
    }`;
  const chip = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
      active
        ? 'border-pink-500/50 bg-pink-500/15 text-pink-300'
        : isDarkMode
          ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
    }`;
  const panel = isDarkMode ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200';
  const cuesAudible = audioEnabled && !prefs.cuesMuted;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Best Breathing Pace Finder', empirical: 'Resonance Frequency Tuner' }}
      subtitle={intuitive ? 'Find your best breathing pace' : 'Lehrer–Vaschillo Baroreflex Sweep'}
      icon={<Radio className="text-pink-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <span className={`text-[11px] font-mono ${status === 'SCANNING' ? 'text-pink-400 font-semibold' : 'text-slate-400'}`}>
          {status === 'SCANNING' ? `${currentFreq.toFixed(2)}${intuitive ? ' breaths/min' : ' BPM'} · ${statusText}` : statusText}
        </span>
      }
      audioOverride={{
        active: audioEnabled,
        onToggle: toggleAudio,
        reportInRail: cuesAudible && status === 'SCANNING',
        profileLabel: prefs.chimeOn ? 'Resonance Sweep Ocean Wave + Chime' : 'Resonance Sweep Ocean Wave',
        tuningSummary:
          status === 'SCANNING'
            ? `${currentFreq.toFixed(2)} BPM · ${Math.ceil(remainingInStep)}s left`
            : 'Armed · Start Sweep to hear breath cues'
      }}
    >
      <div className="space-y-4">
        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className={`inline-flex p-0.5 rounded-lg border ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
              {PROTOCOL_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={status === 'SCANNING'}
                  onClick={() => updatePrefs({ presetId: p.id })}
                  className={seg(prefs.presetId === p.id)}
                  aria-pressed={prefs.presetId === p.id}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-400 select-none">
              <input
                type="checkbox"
                checked={prefs.refine}
                disabled={status === 'SCANNING'}
                onChange={(e) => updatePrefs({ refine: e.target.checked })}
                className="accent-pink-500"
              />
              {intuitive ? 'Fine-tune ±0.25' : 'Refine ±0.25 BPM'}
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => updatePrefs({ cuesMuted: !prefs.cuesMuted })}
              className={chip(!prefs.cuesMuted && audioEnabled)}
              title={prefs.cuesMuted ? (intuitive ? 'Turn breathing sounds on' : 'Unmute breath cues') : intuitive ? 'Turn breathing sounds off' : 'Mute breath cues'}
              aria-pressed={!prefs.cuesMuted}
            >
              {prefs.cuesMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              <span>{intuitive ? (prefs.cuesMuted ? 'Sounds off' : audioEnabled ? 'Sounds on' : 'Sounds (audio off)') : prefs.cuesMuted ? 'Cues muted' : audioEnabled ? 'Cues on' : 'Cues (audio off)'}</span>
            </button>
            <button
              type="button"
              onClick={() => updatePrefs({ chimeOn: !prefs.chimeOn })}
              className={chip(prefs.chimeOn)}
              title="Add a soft chime at each breath turn"
              aria-pressed={prefs.chimeOn}
            >
              {prefs.chimeOn ? <Bell size={12} /> : <BellOff size={12} />}
              <span>Chime</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={chip(showSettings)}
              title={intuitive ? 'Sound settings' : 'Sweep audio mixer'}
              aria-pressed={showSettings}
            >
              <Sliders size={12} />
              <span>{intuitive ? 'Sound settings' : 'Mixer'}</span>
            </button>
            {status === 'SCANNING' ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Square size={12} fill="currentColor" /> Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStart}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {status === 'IDLE' ? <Play size={12} fill="currentColor" /> : <RotateCcw size={12} />}
                {status === 'IDLE' ? `${intuitive ? 'Start' : 'Start Sweep'} · ~${fmtMin(totalSec)}` : intuitive ? 'Try again' : 'Run New Sweep'}
              </button>
            )}
          </div>
        </div>

        {showSettings && (
          <div className={`rounded-lg border p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            {(
              [
                [intuitive ? 'Wave volume' : 'Wave', 'waveVolume', 0, 1, 0.05, (v: number) => `${Math.round(v * 100)}%`],
                [intuitive ? 'Chime volume' : 'Chime', 'chimeVolume', 0, 1, 0.05, (v: number) => `${Math.round(v * 100)}%`],
                [intuitive ? 'Breath-in tone' : 'In Pitch', 'inhalePitch', 110, 520, 5, (v: number) => `${v} Hz`],
                [intuitive ? 'Breath-out tone' : 'Out Pitch', 'exhalePitch', 110, 520, 5, (v: number) => `${v} Hz`]
              ] as const
            ).map(([label, key, min, max, step, fmt]) => (
              <div key={key}>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">{label}</span>
                  <span className="font-mono tabular-nums">{fmt(audioConfig[key] as number)}</span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={audioConfig[key] as number}
                  onChange={(e) => setAudioConfig((p: any) => ({ ...p, [key]: parseFloat(e.target.value) }))}
                  className="w-full h-1.5 accent-pink-500"
                />
              </div>
            ))}
          </div>
        )}

        {coaching && <div className="text-[11px] text-slate-400 px-1">{coaching}</div>}

        {/* Viewports */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
          <div className={`md:col-span-5 rounded-lg border overflow-hidden flex flex-col ${panel}`}>
            <div className="relative min-h-[200px] flex-1">
              <CanvasStage
                onDraw={drawPacer}
                isMinimized={isMinimized}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel={intuitive ? 'Breathing guide circle' : 'Resonance sweep breathing guide'}
              />
            </div>
            <div className={`border-t px-2 pt-1 ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>{intuitive ? 'Heart (blue) vs breath (pink)' : 'HR (blue) vs lung volume (pink) · 45 s'}</span>
              </div>
              <div className="h-[64px]">
                <CanvasStage
                  onDraw={drawTrace}
                  isMinimized={isMinimized}
                  isPowered={isPowered}
                  maxFps={30}
                  ariaLabel={intuitive ? 'Your heart rate moving with your breath' : 'Live heart rate trace against breathing guide'}
                />
              </div>
            </div>
          </div>

          <div className={`md:col-span-7 rounded-lg border p-2.5 flex flex-col min-h-[210px] ${panel}`}>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-1 mb-1">
              <span>{intuitive ? 'How strongly your heart responded at each pace' : 'Composite resonance score (RSA · LF · phase)'}</span>
              <span>{intuitive ? 'breaths/min' : 'BPM'}</span>
            </div>
            <div className="flex-1 min-h-[170px]">
              <CanvasStage
                onDraw={drawCurve}
                mode={status === 'SCANNING' || curveGliding ? 'continuous' : 'ondemand'}
                maxFps={60}
                redrawKey={`${status}_${results.length}_${currentFreq}_${outcome?.refined ?? 0}_${isDarkMode}_${intuitive}_${curveGliding}`}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel={intuitive ? 'How well each breathing pace worked' : 'Resonance score across breathing frequencies'}
              />
            </div>
            <div className="flex flex-wrap gap-3 text-[10px] text-slate-500 px-1 pt-1">
              <span><span className="inline-block w-2 h-2 rounded-sm bg-cyan-500/60 mr-1" />{intuitive ? 'paces tried' : 'sweep'}</span>
              <span><span className="inline-block w-2 h-2 rounded-sm bg-purple-500/60 mr-1" />{intuitive ? 'fine-tune' : 'refine'}</span>
              <span><span className="inline-block w-2 h-2 rounded-sm border border-amber-500 border-dashed mr-1" />{intuitive ? 'too noisy' : 'below quality gate'}</span>
              <span><span className="inline-block w-2 h-2 rounded-sm bg-emerald-500/60 mr-1" />{intuitive ? 'best pace' : 'peak ± confidence'}</span>
            </div>
          </div>
        </div>

        {/* Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label={intuitive ? 'Pace' : 'Active / Peak Rate'}
            value={status === 'COMPLETE' && outcome ? outcome.refined.toFixed(2) : status === 'SCANNING' ? currentFreq.toFixed(2) : '--'}
            unit={intuitive ? 'breaths/min' : 'BPM'}
            sublabel={outcome ? (intuitive ? `${(60 / outcome.refined).toFixed(1)}s per breath` : `${(60 / outcome.refined).toFixed(1)}s cycle`) : `~${fmtMin(totalSec)} total`}
            accentColor={status === 'COMPLETE' ? '#10b981' : '#ec4899'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Heart Wave' : 'RSA Amplitude'}
            value={shown ? shown.rsaAmplitude.toFixed(1) : '--'}
            unit={intuitive ? 'beats/min' : 'BPM'}
            sublabel={intuitive ? 'bigger is calmer' : 'mean per-breath ΔHR'}
            tooltip={intuitive ? 'How much your heart rate rises and falls with each breath.' : 'Average difference between highest and lowest heart rate within each breath.'}
            accentColor="#06b6d4"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Rhythm Power' : 'LF Power'}
            value={shown ? Math.round(shown.lfPower).toString() : '--'}
            unit={intuitive ? undefined : 'ms²'}
            sublabel={intuitive ? 'strength of the slow heart wave' : '0.04–0.15 Hz'}
            tooltip={intuitive ? 'How strong the slow, calming wave in your heartbeat is. Bigger is better.' : 'Lomb–Scargle power of RR intervals in the baroreflex band.'}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'In Sync' : frontier ? 'Phase Lock' : 'HR–Breath Phase'}
            value={shown ? (intuitive ? `${Math.round(100 - (Math.abs(shown.phaseDeg) / 180) * 100)}` : shown.phaseDeg.toFixed(0)) : '--'}
            unit={intuitive ? '%' : '°'}
            sublabel={intuitive ? 'heart follows breath' : 'individual (180° is HR–BP)'}
            accentColor="#a855f7"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Signal' : 'Step Quality'}
            value={shown ? Math.round(shown.quality * 100).toString() : '--'}
            unit="%"
            sublabel={shown ? `${shown.beats} beats · ${shown.cycles} breaths` : intuitive ? `needs ${Math.round(QUALITY_THRESHOLD * 100)}%` : `gate ${Math.round(QUALITY_THRESHOLD * 100)}%`}
            accentColor={shown && shown.quality < QUALITY_THRESHOLD ? '#f59e0b' : '#10b981'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={intuitive ? 'Sureness' : 'Confidence'}
            value={outcome ? Math.round(outcome.confidence * 100).toString() : '--'}
            unit="%"
            sublabel={outcome ? (intuitive ? `best pace tried ${outcome.best.toFixed(2)}` : `best step ${outcome.best.toFixed(2)}`) : intuitive ? 'shows when done' : 'after sweep'}
            accentColor="#10b981"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Track 5: Sinusoidal Smoothness R², 180° HR–BP vs HR–Breath Phase Callout, Porges-Bohrer RSA & Single-Lead Slope-Range EDR */}
        <div
          className={`rounded-lg border px-3 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums ${
            isDarkMode ? 'bg-slate-900/45 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div>
            <span className="text-slate-400">Sinusoidal Smoothness R²: </span>
            <strong className="text-emerald-400">
              {shown ? `${Math.round((shown.smoothness ?? 0) * 100)}%` : '—'}
            </strong>
            <div className="text-[10px] text-slate-500">50% LF · 30% RSA · 20% R² (no forced 0° penalty)</div>
          </div>
          <div>
            <span className="text-slate-400">Porges–Bohrer RSA: </span>
            <strong className="text-cyan-400">
              {diagnostics?.porgesBohrerRsa?.ready ? `${diagnostics.porgesBohrerRsa.pbRsaLnMs2.toFixed(2)} ln(ms²)` : '—'}
            </strong>
            <div className="text-[10px] text-slate-500">
              vs P2T {diagnostics?.porgesBohrerRsa?.ready ? `${diagnostics.porgesBohrerRsa.p2tRsaMs.toFixed(1)} ms` : '—'} · drift removed{' '}
              {diagnostics?.porgesBohrerRsa?.ready ? `${Math.round(diagnostics.porgesBohrerRsa.driftRemovedPct)}%` : '—'}
            </div>
          </div>
          <div>
            <span className="text-slate-400">Single-Lead QRS EDR: </span>
            <strong className="text-violet-400">
              {diagnostics?.porgesBohrerRsa?.slopeRangeEdrBpm ? `${diagnostics.porgesBohrerRsa.slopeRangeEdrBpm.toFixed(1)} BPM` : '—'}
            </strong>
            <div className="text-[10px] text-slate-500">
              HR–BP baroreflex ≈180° · HR–breath phase varies individually
            </div>
          </div>
        </div>

        {/* Apply */}
        <div className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 ${isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <div className="text-[11px] text-slate-400">
            {status === 'NO_SIGNAL' ? (
              <span className="inline-flex items-center gap-1.5 text-amber-400">
                <AlertTriangle size={12} /> {intuitive ? 'The signal was too noisy at every pace, so there is nothing to use yet.' : 'No step passed the quality gate. Nothing to apply.'}
              </span>
            ) : outcome ? (
              intuitive ? 'Send this pace to Breath Studio.' : 'Lock refined resonance into Breath Studio.'
            ) : (
              intuitive ? 'Finish a run to send your best pace to Breath Studio.' : 'Complete a sweep to lock your personal frequency into Breath Studio.'
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className={`inline-flex p-0.5 rounded-lg border ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
              {([0.5, 0.6] as const).map((r) => (
                <button key={r} type="button" onClick={() => updatePrefs({ exhaleRatio: r })} className={seg(prefs.exhaleRatio === r)} aria-pressed={prefs.exhaleRatio === r}>
                  {r === 0.5 ? (intuitive ? 'Even in and out' : 'Even 50/50') : intuitive ? 'Longer breath out' : 'Long exhale 40/60'}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={!outcome}
              onClick={handleApply}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600 text-white text-xs font-semibold transition-colors"
            >
              <CheckCircle2 size={13} />
              {outcome && lockedBanner === lockLabel(outcome.refined)
                ? `${intuitive ? 'Sent' : 'Locked'} ${lockedBanner}`
                : outcome
                  ? `${intuitive ? 'Use' : 'Apply'} ${lockLabel(outcome.refined)}`
                  : intuitive ? 'Use' : 'Apply'}
            </button>
          </div>
        </div>

        {/* History */}
        <div className={`rounded-lg border ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className="w-full flex items-center justify-between px-3 py-2 text-xs text-slate-400"
            aria-expanded={showHistory}
          >
            <span className="inline-flex items-center gap-1.5">
              <History size={13} /> {intuitive ? 'Past runs' : 'Sweep history'} ({history.length})
            </span>
            {showHistory ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          {showHistory && (
            <div className="px-3 pb-3 space-y-2">
              <div className="h-[70px]">
                <CanvasStage
                  onDraw={drawTrend}
                  mode="ondemand"
                  redrawKey={`${history.length}_${history[0]?.id ?? ''}_${isDarkMode}`}
                  isMinimized={isMinimized}
                  isPowered={isPowered}
                  ariaLabel={intuitive ? 'Your best pace over past runs' : 'Peak resonance frequency across past sweeps'}
                />
              </div>
              {history.length === 0 ? (
                <div className="text-[11px] text-slate-500">{intuitive ? 'No finished runs yet.' : 'No completed sweeps yet.'}</div>
              ) : (
                <div className="max-h-48 overflow-y-auto">
                  <table className="w-full text-[11px] font-mono tabular-nums">
                    <thead className="text-slate-500">
                      <tr className="text-left">
                        <th className="py-1 font-medium">Date</th>
                        <th className="font-medium">{intuitive ? 'Best pace' : 'Peak'}</th>
                        <th className="font-medium">{intuitive ? 'Sureness' : 'Conf'}</th>
                        <th className="font-medium">{intuitive ? 'Length' : 'Protocol'}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody className="text-slate-300">
                      {history.map((r) => (
                        <tr key={r.id} className={`border-t ${isDarkMode ? 'border-slate-800' : 'border-slate-200 text-slate-700'}`}>
                          <td className="py-1">{new Date(r.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                          <td>{r.refinedFreq.toFixed(2)}</td>
                          <td>{Math.round(r.confidence * 100)}%</td>
                          <td>{r.protocol}</td>
                          <td className="text-right">
                            <button type="button" onClick={() => deleteResonanceSweep(r.id)} className="text-slate-500 hover:text-rose-400 p-1" title={intuitive ? 'Delete this run' : 'Delete this sweep'} aria-label={intuitive ? 'Delete this run' : 'Delete this sweep'}>
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="button" onClick={exportJson} disabled={!history.length} className={chip(false)}>
                  <Download size={12} /> {intuitive ? 'Data file' : 'JSON'}
                </button>
                <button type="button" onClick={exportCsv} disabled={!history.length} className={chip(false)}>
                  <Download size={12} /> {intuitive ? 'Spreadsheet' : 'CSV'}
                </button>
                {confirmClear ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        clearResonanceSweeps();
                        setConfirmClear(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                    >
                      <Trash2 size={12} /> {intuitive ? 'Yes, delete all' : 'Confirm clear all'}
                    </button>
                    <button type="button" onClick={() => setConfirmClear(false)} className={chip(false)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmClear(true)} disabled={!history.length} className={chip(false)}>
                    <Trash2 size={12} /> {intuitive ? 'Delete all…' : 'Clear…'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <DualLensPanel
          classicalTitle="Lehrer–Vaschillo & Vaschillo-Modified Resonance Protocol"
          classicalBody="Paced breathing at 7.0 → 4.5 breaths/min (1–3 min each, 20 s settle discarded). Each step is scored from Lomb–Scargle LF power (50%), mean per-breath peak-to-trough RSA (30%), and sinusoidal smoothness R² (20%) — without penalizing individual HR–breath phase angle, since resonance produces a 180° HR-to-BP baroreflex phase while HR-to-breath phase varies individually."
          classicalFormula="Score = 0.50·LF/LFmax + 0.30·RSA/RSAmax + 0.20·R²_sin · PB-RSA = ln(Var(bandpass(RR − poly_trend)))"
          frontierTitle="0.1 Hz Cardiorespiratory Standing Wave"
          frontierBody="At resonance the ~5 s arterial baroreflex delay aligns with breathing to drive HR and blood pressure ~180° out of phase while maximizing oscillatory smoothness and amplitude."
          frontierCitation="Vaschillo et al. (2006) · Lehrer et al. (2000, 2020) · Porges & Bohrer (1990) · Shaffer & Meehan (2020)"
          laymanTitle="A Personal Speed Test for Your Best Breathing Pace"
          laymanBody="Your heart naturally speeds up a little when you breathe in and slows when you breathe out. At one special slow pace, those waves get as big and smooth as they can. This sweep tries several slow paces, measures how strongly your heart rides each one, and picks the winner."
          laymanTakeaway="Intuitive cue: Run a Standard sweep once a week or so, then apply the result to Breath Studio."
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
